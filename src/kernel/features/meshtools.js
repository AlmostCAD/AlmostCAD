// (c120m) The MESH tools as features of the geometry engine: Repair, Remesh, Reduce, Smooth, Plane Cut, Separate,
// Combine, Erase and Fill, Shell, Reverse Normal, Make Closed Mesh and Generate Face Groups. Each one changes mesh
// bodies (state.meshes, kernel/features/meshes.js) in one timeline step; the work itself is src/mesh (pure). A big mesh
// tells the page how far along it is (progress messages from the worker), and each step keeps what it found (Repair's
// report, how many triangles a Reduce left) for the dialog and the AI's answer (meshReport).
import { repairMesh, repairWords, smoothMesh, closeMesh, faceGroups, separateMesh, pickTriangles, eraseAndFill } from '../../mesh/tools.js';
import { reduceMesh, remeshMesh } from '../../mesh/remesh.js';
import { planeCut, shellMesh } from '../../mesh/cut.js';
import { reversed, mergeMeshes, triCount } from '../../mesh/core.js';
import { meshStats } from '../../io/meshops.js';

/** What each mesh step found, by feature id (the preview's under '__preview'). */
export const MESH_REPORTS = new Map();

let lastPost = 0;
/** Tell the page how far a long step is (only from the engine's worker; nothing in Node tests). */
export function progress(label, frac) {
  if (typeof self === 'undefined' || typeof self.postMessage !== 'function' || typeof window !== 'undefined') return;
  const now = Date.now();
  if (frac < 1 && now - lastPost < 150) return;
  lastPost = now;
  try { self.postMessage({ progress: { label, frac: Math.max(0, Math.min(1, frac)) } }); } catch { /* not a worker */ }
}

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** The picked mesh bodies of a step, refused in words when there are none. */
function meshesOf(ctx, what) {
  const ids = ctx.f.bodies || [];
  if (!ids.length) throw new Error(`Select a mesh body to ${what}`);
  const recs = ids.map((id) => ctx.state.meshes?.get(id)).filter(Boolean);
  if (!recs.length) {
    const solid = ids.find((id) => ctx.state.bodies?.has?.(id));
    throw new Error(solid ? 'Only mesh bodies take the MESH tools: a solid is not made of triangles' : 'The mesh bodies this step takes are gone');
  }
  return recs;
}
/** A mesh body given new triangles (its name, component and source kept). */
function put(ctx, rec, mesh, extra = {}) {
  // (a new array, so the display sees a change even when only the triangles' order or groups changed)
  const next = { ...rec, pos: mesh.pos === rec.pos ? mesh.pos.slice() : mesh.pos, idx: mesh.idx, ...extra };
  if (mesh.groups) next.groups = mesh.groups; else delete next.groups;
  ctx.state.meshes.set(rec.id, next);
  ctx.result.modified.push(rec.id);
}
function newMesh(ctx, id, name, mesh, comp) {
  ctx.state.meshes.set(id, { id, name, pos: mesh.pos, idx: mesh.idx, ...(mesh.groups ? { groups: mesh.groups } : {}), src: ctx.f.id, comp });
  ctx.result.created.push(id);
}
const big = (rec) => rec.idx.length / 3 > 50000;
const keep = (ctx, report) => { MESH_REPORTS.set(ctx.f.id, report); if (MESH_REPORTS.size > 400) MESH_REPORTS.delete(MESH_REPORTS.keys().next().value); };

export function meshRepair(ctx) {
  const f = ctx.f;
  const lines = [];
  const all = [];
  for (const rec of meshesOf(ctx, 'repair')) {
    const r = repairMesh(rec, {
      stitch: f.stitch !== false, stitchTol: f.stitchTol || 0, holes: f.holes !== false, maxHole: f.maxHole || 0,
      normals: f.normals !== false, intersections: f.intersections !== false, pieces: f.pieces !== false, pieceRatio: (f.piecePct ?? 1) / 100,
    }, big(rec) ? (x) => progress(`Repair ${rec.name}`, x) : null);
    if (!triCount(r.mesh)) throw new Error(`Repair would leave nothing of ${rec.name}: turn off Remove Small Pieces or Remove Crossing Triangles`);
    put(ctx, rec, r.mesh);
    lines.push(`${rec.name}: ${repairWords(r.report)}`);
    all.push({ body: rec.name, ...r.report });
    if (!r.report.closed) ctx.warnings.push(`${rec.name} is still open after Repair (${plural(r.report.holesLeft, 'hole')}): raise Largest Hole or use Make Closed Mesh`);
  }
  keep(ctx, { text: lines.join('\n'), bodies: all });
}

export function meshRemesh(ctx) {
  const f = ctx.f, lines = [];
  for (const rec of meshesOf(ctx, 'remesh')) {
    const r = remeshMesh(rec, { mode: f.mode === 'adaptive' ? 'adaptive' : 'uniform', edge: f.edge, iterations: f.iterations || 4, keepBoundary: f.keepBoundary !== false, keepGroups: f.keepGroups !== false, keepSharp: f.keepSharp !== false },
      (x) => progress(`Remesh ${rec.name}`, x));
    put(ctx, rec, r.mesh);
    lines.push(`${rec.name}: ${plural(r.before, 'triangle')} -> ${plural(r.after, 'triangle')}`);
  }
  keep(ctx, { text: lines.join('\n') });
}

export function meshReduce(ctx) {
  const f = ctx.f, lines = [], bodies = [];
  for (const rec of meshesOf(ctx, 'reduce')) {
    const r = reduceMesh(rec, { mode: f.mode, percent: f.percent, count: f.count, tolerance: f.tolerance, keepBoundary: f.keepBoundary !== false, keepGroups: !!f.keepGroups },
      big(rec) ? (x) => progress(`Reduce ${rec.name}`, x) : null);
    put(ctx, rec, r.mesh);
    lines.push(`${rec.name}: ${plural(r.before, 'triangle')} -> ${plural(r.after, 'triangle')} (${Math.round((100 * r.after) / Math.max(1, r.before))}%)`);
    bodies.push({ body: rec.name, before: r.before, after: r.after, deviation: r.deviation });
  }
  keep(ctx, { text: lines.join('\n'), bodies });
}

export function meshSmooth(ctx) {
  const f = ctx.f;
  for (const rec of meshesOf(ctx, 'smooth')) {
    put(ctx, rec, smoothMesh(rec, { iterations: f.iterations || 5, strength: f.strength ?? 0.5, keepBoundary: f.keepBoundary !== false, keepGroups: !!f.keepGroups }, big(rec) ? (x) => progress(`Smooth ${rec.name}`, x) : null));
  }
}

export function meshCut(ctx) {
  const f = ctx.f;
  if (!f.plane) throw new Error('Select the cutting plane');
  const fr = ctx.ref.plane(f.plane);
  const off = f.offset || 0;
  let n = fr.n.slice();
  const o = [fr.o[0] + n[0] * off, fr.o[1] + n[1] * off, fr.o[2] + n[2] * off];
  if (f.flip) n = n.map((x) => -x);
  const split = f.cutType === 'split';
  const pins = split && f.pins ? { count: Math.max(1, Math.round(f.pins)), diameter: f.pinDia || 0.25, depth: f.pinDepth || 0.5, clearance: f.pinGap ?? 0.006 } : null;
  if (pins && !(f.fill !== false)) throw new Error('Alignment pins sit in the cut faces: turn on Fill the Cut');
  const lines = [];
  let pinNo = 0;
  for (const rec of meshesOf(ctx, 'cut')) {
    const r = planeCut(rec, o, n, { keep: split ? 'both' : 'below', fill: f.fill !== false, pins });
    if (!r.loops && !r.open) { ctx.warnings.push(`${rec.name}: the plane does not cut it`); continue; }
    if (r.open) ctx.warnings.push(`${rec.name}: ${plural(r.open, 'cut edge')} did not close (the mesh is open there): those were not filled`);
    if (split) {
      if (!r.below || !r.above) { ctx.warnings.push(`${rec.name}: the plane does not cut it in two`); continue; }
      put(ctx, rec, r.below);
      newMesh(ctx, `${f.id}:${rec.id}`, `${rec.name} (2)`, r.above, rec.comp);
      for (const pin of r.pins) newMesh(ctx, `${f.id}:pin${++pinNo}`, `Dowel Pin ${pinNo}`, pin, rec.comp);
      if (pins && r.pockets < pins.count) ctx.warnings.push(`${rec.name}: room for ${plural(r.pockets, 'pin')} of ${pins.count} (a pin needs its diameter of wall round it)`);
    } else {
      if (!r.below) throw new Error(`Nothing of ${rec.name} is left on the kept side: Flip keeps the other side`);
      put(ctx, rec, r.below);
    }
    lines.push(`${rec.name}: cut along ${plural(r.loops, 'loop')}${r.pins.length ? `, ${plural(r.pins.length, 'dowel pin')}` : ''}`);
  }
  keep(ctx, { text: lines.join('\n') });
}

export function meshSeparate(ctx) {
  let made = 0;
  for (const rec of meshesOf(ctx, 'separate')) {
    const parts = separateMesh(rec);
    if (parts.length < 2) { ctx.warnings.push(`${rec.name} is one piece already`); continue; }
    put(ctx, rec, parts[0]);
    parts.slice(1).forEach((m, k) => newMesh(ctx, `${ctx.f.id}:${rec.id}~${k + 1}`, `${rec.name} (${k + 2})`, m, rec.comp));
    made += parts.length;
  }
  if (!made) throw new Error('Each mesh body picked is one piece already: nothing to separate');
  keep(ctx, { text: `${plural(made, 'piece')}` });
}

export function meshCombine(ctx) {
  const recs = meshesOf(ctx, 'combine');
  if (recs.length < 2) throw new Error('Select two or more mesh bodies to combine');
  const m = mergeMeshes(recs);
  put(ctx, recs[0], m);
  for (const r of recs.slice(1)) { ctx.state.meshes.delete(r.id); ctx.result.removed.push(r.id); }
}

export function meshErase(ctx) {
  const f = ctx.f;
  const [rec] = meshesOf(ctx, 'erase from');
  const pts = f.points || [];
  if (!pts.length) throw new Error('Pick the faces to erase on the mesh');
  const tris = new Set();
  for (const p of pts) for (const t of pickTriangles(rec, p, { mode: f.select || 'group', radius: f.radius || 0.25, angle: ((f.angle ?? 20) * Math.PI) / 180 })) tris.add(t);
  if (tris.size >= triCount(rec)) throw new Error('That would erase the whole mesh: pick less (a smaller radius, or Triangle)');
  const r = eraseAndFill(rec, [...tris], { fill: f.fill !== false });
  put(ctx, rec, r.mesh);
  keep(ctx, { text: `${rec.name}: ${plural(r.erased, 'triangle')} erased${f.fill !== false ? `, ${plural(r.filled, 'hole')} filled` : ''}` });
}

export function meshShell(ctx) {
  const f = ctx.f, lines = [];
  for (const rec of meshesOf(ctx, 'shell')) {
    const holes = (f.holes || []).map((p) => ({ p, diameter: f.holeDia || 0.25 }));
    const r = shellMesh(rec, { thickness: f.thickness, direction: f.direction === 'outside' ? 'outside' : 'inside', holes }, big(rec) ? (x) => progress(`Shell ${rec.name}`, x) : null);
    put(ctx, rec, r.mesh);
    if (r.crossing) ctx.warnings.push(`${rec.name}: ${plural(r.crossing, 'triangle')} of the new wall cross each other (the part is thinner than twice the wall there): use a thinner wall, or Repair after`);
    if (holes.length && r.holes < holes.length) ctx.warnings.push(`${rec.name}: ${plural(r.holes, 'drain hole')} of ${holes.length} made (holes picked on the same spot make one)`);
    lines.push(`${rec.name}: hollow${r.holes ? `, ${plural(r.holes, 'drain hole')}` : ''}`);
  }
  keep(ctx, { text: lines.join('\n') });
}

export function meshReverse(ctx) {
  for (const rec of meshesOf(ctx, 'reverse')) put(ctx, rec, reversed(rec));
}

export function meshClose(ctx) {
  const lines = [];
  for (const rec of meshesOf(ctx, 'close')) {
    const r = closeMesh(rec);
    put(ctx, rec, r.mesh);
    if (!r.closed) ctx.warnings.push(`${rec.name} is still open: ${r.nonManifold ? `${plural(r.nonManifold, 'edge')} on more than two triangles` : `${plural(r.left, 'hole')} could not be filled`} (Repair first)`);
    lines.push(`${rec.name}: ${plural(r.filled, 'hole')} filled`);
  }
  keep(ctx, { text: lines.join('\n') });
}

export function meshGroups(ctx) {
  const f = ctx.f, lines = [];
  for (const rec of meshesOf(ctx, 'group')) {
    const r = faceGroups(rec, { angle: ((f.angle ?? 20) * Math.PI) / 180, minSize: Math.max(1, Math.round(f.minSize ?? 3)) });
    put(ctx, rec, { pos: rec.pos, idx: rec.idx, groups: r.groups });
    lines.push(`${rec.name}: ${plural(r.count, 'face group')} (${r.kinds.filter((k) => k === 'flat').length} flat)`);
  }
  keep(ctx, { text: lines.join('\n') });
}

export const MESH_TOOL_FEATURES = {
  meshrepair: meshRepair, meshremesh: meshRemesh, meshreduce: meshReduce, meshsmooth: meshSmooth, meshcut: meshCut,
  meshseparate: meshSeparate, meshcombine: meshCombine, mesherase: meshErase, meshshell: meshShell, meshreverse: meshReverse,
  meshclose: meshClose, meshgroups: meshGroups,
};

/** A mesh body's numbers for a report (triangles, closed, holes, volume). */
export function meshNumbers(rec) {
  const s = meshStats(rec);
  return { triangles: s.triangles, closed: s.closed, holes: s.holes, nonManifold: s.nonManifold, volume: s.volume, area: s.area, bbox: s.bbox, groups: rec.groups ? new Set(rec.groups).size : 0 };
}
