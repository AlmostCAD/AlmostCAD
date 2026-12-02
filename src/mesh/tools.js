// (c120m) MESH tools on a mesh body: Repair (with its report), Smooth, Make Closed Mesh, Generate Face Groups, Separate,
// Erase and Fill and the triangles a pick takes. Pure (Node-tested); the engine's features (kernel/features/meshtools.js)
// call them. Lengths are the mesh's own (inches in a design).
import {
  triCount, makeMesh, diagOf, subMesh, weld, cleanTriangles, edgeTris, neighbours, components, orient, fillHoles,
  fillLoop, selfIntersections, triNormal, triArea, triCentroid, vertexNormals, signedVolume,
} from './core.js';
import { boundaryLoops, meshStats } from '../io/meshops.js';
import { closestOnTri } from '../io/meshops.js';

export const REPAIR_DEFAULTS = Object.freeze({ stitch: true, stitchTol: 0, holes: true, maxHole: 0, normals: true, intersections: true, pieces: true, pieceRatio: 0.01 });

/**
 * Repair: what the mesh has wrong, fixed in order and counted: Stitch (vertices within the stitch tolerance made one,
 * default a millionth of its size), triangles of no area and second copies out, triangles that cross others out (and
 * their holes filled), small pieces out (less than pieceRatio of the biggest one's area), holes filled (all, or those
 * of at most maxHole edges), normals made to agree and face out. -> { mesh, report }.
 */
export function repairMesh(m0, opts = {}, onStep = null) {
  const o = { ...REPAIR_DEFAULTS, ...opts };
  const size = diagOf(m0) || 1;
  const before = meshStats(m0);
  const report = { trianglesBefore: triCount(m0), holesBefore: before.holes, openEdgesBefore: before.openEdges, nonManifoldBefore: before.nonManifold };
  let m = m0;
  const step = (f) => onStep?.(f);
  if (o.stitch) {
    const r = weld(m, o.stitchTol > 0 ? o.stitchTol : size * 1e-6);
    m = r.mesh; report.stitched = r.merged;
  }
  step(0.15);
  const c = cleanTriangles(m, (size * 1e-9) ** 2);
  m = c.mesh; report.degenerate = c.degenerate; report.duplicates = c.duplicates;
  step(0.25);
  report.intersecting = 0;
  if (o.intersections) {
    const bad = selfIntersections(m, { onStep: (f) => step(0.25 + 0.4 * f) });
    report.intersecting = bad.size;
    if (bad.size) {
      const keep = [];
      for (let t = 0; t < triCount(m); t++) if (!bad.has(t)) keep.push(t);
      m = subMesh(m, keep);
    }
  }
  step(0.65);
  report.piecesRemoved = 0;
  if (o.pieces && triCount(m)) {
    const { comp, count } = components(m);
    if (count > 1) {
      const area = new Float64Array(count);
      for (let t = 0; t < triCount(m); t++) area[comp[t]] += triArea(m, t);
      const big = Math.max(...area);
      const keep = [];
      const gone = new Set();
      for (let t = 0; t < triCount(m); t++) { if (area[comp[t]] >= big * o.pieceRatio) keep.push(t); else gone.add(comp[t]); }
      report.piecesRemoved = gone.size;
      if (gone.size) m = subMesh(m, keep);
    }
  }
  step(0.75);
  report.holesFilled = 0;
  if (o.holes) {
    const r = fillHoles(m, o.maxHole > 0 ? o.maxHole : Infinity);
    m = r.mesh; report.holesFilled = r.filled;
  }
  step(0.9);
  report.flipped = 0; report.inverted = 0;
  if (o.normals) { const r = orient(m); m = r.mesh; report.flipped = r.flipped; report.inverted = r.inverted; }
  const after = meshStats(m);
  Object.assign(report, { trianglesAfter: triCount(m), holesLeft: after.holes, nonManifold: after.nonManifold, closed: after.closed, volume: after.volume });
  step(1);
  return { mesh: m, report };
}

/** The report in words (the dialog, the timeline's tip, the AI's answer). */
export function repairWords(r) {
  const n = (v, one, many = `${one}s`) => `${v.toLocaleString('en-US')} ${v === 1 ? one : many}`;
  const found = [];
  if (r.stitched) found.push(`${n(r.stitched, 'loose vertex', 'loose vertices')} stitched`);
  if (r.degenerate) found.push(`${n(r.degenerate, 'triangle')} of no area removed`);
  if (r.duplicates) found.push(`${n(r.duplicates, 'doubled triangle')} removed`);
  if (r.intersecting) found.push(`${n(r.intersecting, 'crossing triangle')} removed`);
  if (r.piecesRemoved) found.push(`${n(r.piecesRemoved, 'small piece')} removed`);
  if (r.holesFilled) found.push(`${n(r.holesFilled, 'hole')} filled`);
  if (r.flipped) found.push(`${n(r.flipped, 'flipped triangle')} turned`);
  if (r.inverted) found.push(`${n(r.inverted, 'inside-out piece')} turned`);
  const head = found.length ? found.join(', ') : 'Nothing to fix';
  const tail = r.closed ? 'closed' : `still open: ${n(r.holesLeft, 'hole')}${r.nonManifold ? `, ${n(r.nonManifold, 'edge')} on more than two triangles` : ''}`;
  return `${head}; ${tail}`;
}

/**
 * Smooth: Taubin's two steps (in by `strength`, out a little more), so the shape smooths without shrinking. Edges of
 * holes stay put when keepBoundary; face group edges stay put when keepGroups.
 */
export function smoothMesh(m, { iterations = 5, strength = 0.5, keepBoundary = true, keepGroups = false } = {}, onStep = null) {
  const nv = m.pos.length / 3;
  const pos = Float64Array.from(m.pos);
  const ring = Array.from({ length: nv }, () => new Set());
  for (let t = 0; t < triCount(m); t++) for (let k = 0; k < 3; k++) { const a = m.idx[t * 3 + k], b = m.idx[t * 3 + ((k + 1) % 3)]; ring[a].add(b); ring[b].add(a); }
  const fixed = new Uint8Array(nv);
  if (keepBoundary) for (const { verts } of boundaryLoops(m)) for (const v of verts) fixed[v] = 1;
  if (keepGroups && m.groups) {
    const g = new Int32Array(nv).fill(-1);
    for (let t = 0; t < triCount(m); t++) for (let k = 0; k < 3; k++) { const v = m.idx[t * 3 + k]; if (g[v] === -1) g[v] = m.groups[t]; else if (g[v] !== m.groups[t]) fixed[v] = 1; }
  }
  const lambda = Math.max(0.01, Math.min(1, strength)), mu = -(lambda + 0.02);
  const pass = (f) => {
    const next = Float64Array.from(pos);
    for (let v = 0; v < nv; v++) {
      if (fixed[v] || !ring[v].size) continue;
      let x = 0, y = 0, z = 0;
      for (const u of ring[v]) { x += pos[u * 3]; y += pos[u * 3 + 1]; z += pos[u * 3 + 2]; }
      const k = ring[v].size;
      next[v * 3] += f * (x / k - pos[v * 3]); next[v * 3 + 1] += f * (y / k - pos[v * 3 + 1]); next[v * 3 + 2] += f * (z / k - pos[v * 3 + 2]);
    }
    pos.set(next);
  };
  const n = Math.max(1, Math.round(iterations));
  for (let i = 0; i < n; i++) { pass(lambda); pass(mu); onStep?.((i + 1) / n); }
  return makeMesh(pos, m.idx, m.groups ? m.groups.slice() : null);
}

/** Make Closed Mesh: every hole filled, whatever its size, and the triangles made to face out. -> { mesh, filled, left }. */
export function closeMesh(m) {
  const r = fillHoles(m, Infinity);
  const o = orient(r.mesh);
  const st = meshStats(o.mesh);
  return { mesh: o.mesh, filled: r.filled, left: st.holes, closed: st.closed, nonManifold: st.nonManifold };
}

/**
 * Generate Face Groups: flat areas first (neighbours facing within `flatTol` of where the area started), then the
 * rest grown across edges that turn less than `angle` (a round face is one group, a sharp edge splits). Groups with
 * fewer than minSize triangles join their biggest neighbour (a flat face never: a wall of two triangles stays its own). -> { groups: Int32Array, count, kinds: ['flat' | 'smooth'] }.
 */
export function faceGroups(m, { angle = 20 * Math.PI / 180, flatTol = 1 * Math.PI / 180, minSize = 1 } = {}) {
  const n = triCount(m);
  const nb = neighbours(m);
  const N = Array.from({ length: n }, (_, t) => triNormal(m, t));
  const groups = new Int32Array(n).fill(-1);
  const kinds = [];
  const cosFlat = Math.cos(flatTol), cosAng = Math.cos(angle);
  const dotN = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let total = 0;
  for (let t = 0; t < n; t++) total += triArea(m, t);
  const sharedLen = (t, u) => {
    const a = [m.idx[t * 3], m.idx[t * 3 + 1], m.idx[t * 3 + 2]].filter((v) => v === m.idx[u * 3] || v === m.idx[u * 3 + 1] || v === m.idx[u * 3 + 2]);
    return a.length === 2 ? Math.hypot(m.pos[a[0] * 3] - m.pos[a[1] * 3], m.pos[a[0] * 3 + 1] - m.pos[a[1] * 3 + 1], m.pos[a[0] * 3 + 2] - m.pos[a[1] * 3 + 2]) : 0;
  };
  // flat areas: a seed and every neighbour that faces as it does (only areas of 2+ triangles count as flat)
  const order = Array.from({ length: n }, (_, t) => t).sort((a, b) => triArea(m, b) - triArea(m, a));
  let g = 0;
  for (const s of order) {
    if (groups[s] >= 0) continue;
    const list = [s];
    groups[s] = g;
    for (let q = 0; q < list.length; q++) for (const u of nb[list[q]]) if (groups[u] < 0 && dotN(N[u], N[s]) >= cosFlat) { groups[u] = g; list.push(u); }
    // a flat area counts when it stands out: sharp edges round most of it, or big (a cylinder's facets pair up flat,
    // but meet their neighbours gently)
    let sharp = 0, edge = 0, ar = 0;
    for (const t of list) {
      ar += triArea(m, t);
      for (const u of nb[t]) if (groups[u] !== g) { const L = sharedLen(t, u); edge += L; if (dotN(N[u], N[t]) < cosAng) sharp += L; }
    }
    if (list.length < 2 || (sharp < 0.5 * edge && ar < 0.05 * total)) { for (const t of list) groups[t] = -1; continue; }
    kinds.push('flat');
    g++;
  }
  // the rest: grown across gentle edges
  for (let s = 0; s < n; s++) {
    if (groups[s] >= 0) continue;
    const list = [s];
    groups[s] = g;
    for (let q = 0; q < list.length; q++) { const t = list[q]; for (const u of nb[t]) if (groups[u] < 0 && dotN(N[u], N[t]) >= cosAng) { groups[u] = g; list.push(u); } }
    kinds.push('smooth');
    g++;
  }
  // tiny groups into their biggest neighbour
  if (minSize > 1) {
    const size = new Int32Array(g);
    for (let t = 0; t < n; t++) size[groups[t]]++;
    for (let t = 0; t < n; t++) {
      if (size[groups[t]] >= minSize || kinds[groups[t]] === 'flat') continue;
      let best = -1;
      for (const u of nb[t]) if (groups[u] !== groups[t] && (best < 0 || size[groups[u]] > size[best])) best = groups[u];
      if (best >= 0) { size[groups[t]]--; groups[t] = best; size[best]++; }
    }
  }
  // numbered again from 0 in order of first use
  const re = new Map();
  const outKinds = [];
  for (let t = 0; t < n; t++) { if (!re.has(groups[t])) { re.set(groups[t], re.size); outKinds.push(kinds[groups[t]]); } groups[t] = re.get(groups[t]); }
  return { groups, count: re.size, kinds: outKinds };
}

/** Separate: each connected piece a mesh of its own, biggest first. */
export function separateMesh(m) {
  const { comp, count } = components(m);
  const lists = Array.from({ length: count }, () => []);
  for (let t = 0; t < triCount(m); t++) lists[comp[t]].push(t);
  return lists.map((l) => subMesh(m, l)).sort((a, b) => triCount(b) - triCount(a));
}

/** The triangle nearest a point: { t, d, p }. */
export function nearestTri(m, p) {
  let best = { t: -1, d: Infinity, p: null };
  const pt = (v) => [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];
  for (let t = 0; t < triCount(m); t++) {
    const q = closestOnTri(p, pt(m.idx[t * 3]), pt(m.idx[t * 3 + 1]), pt(m.idx[t * 3 + 2]));
    const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    if (d < best.d) best = { t, d, p: q };
  }
  return best;
}

/**
 * The triangles a pick takes (Erase and Fill, a drain hole's spot): mode 'group' = the face group under the point
 * (without face groups: the flat or smooth area grown from it across edges turning less than `angle`), 'radius' = the
 * connected triangles with a corner within `radius` of the point, 'triangle' = the one triangle.
 */
export function pickTriangles(m, p, { mode = 'group', radius = 0.25, angle = 20 * Math.PI / 180 } = {}) {
  const start = nearestTri(m, p);
  if (start.t < 0) return [];
  if (mode === 'triangle') return [start.t];
  const nb = neighbours(m);
  const out = [start.t];
  const seen = new Uint8Array(triCount(m));
  seen[start.t] = 1;
  const inRadius = (t) => {
    for (let k = 0; k < 3; k++) { const v = m.idx[t * 3 + k] * 3; if (Math.hypot(m.pos[v] - p[0], m.pos[v + 1] - p[1], m.pos[v + 2] - p[2]) <= radius) return true; }
    const c = triCentroid(m, t);
    return Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) <= radius;
  };
  const cosA = Math.cos(angle);
  for (let q = 0; q < out.length; q++) {
    const t = out[q];
    for (const u of nb[t]) {
      if (seen[u]) continue;
      let take;
      if (mode === 'radius') take = inRadius(u);
      else if (m.groups) take = m.groups[u] === m.groups[start.t];
      else { const a = triNormal(m, t), b = triNormal(m, u); take = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] >= cosA; }
      if (take) { seen[u] = 1; out.push(u); }
    }
  }
  return out;
}

/**
 * Erase and Fill: the triangles taken out and each hole that leaves filled again (flat across, the way the hole lies).
 * -> { mesh, erased, filled }.
 */
export function eraseAndFill(m, tris, { fill = true } = {}) {
  const gone = new Set(tris);
  const keep = [];
  for (let t = 0; t < triCount(m); t++) if (!gone.has(t)) keep.push(t);
  let out = subMesh(m, keep);
  if (!fill) return { mesh: out, erased: gone.size, filled: 0 };
  // only the new holes are filled (holes the mesh had before stay)
  const before = new Set();
  for (const { verts } of boundaryLoops(m)) for (const v of verts) before.add(`${m.pos[v * 3]},${m.pos[v * 3 + 1]},${m.pos[v * 3 + 2]}`);
  const loops = boundaryLoops(out).filter((l) => l.closed && l.verts.some((v) => !before.has(`${out.pos[v * 3]},${out.pos[v * 3 + 1]},${out.pos[v * 3 + 2]}`)));
  const idx = Array.from(out.idx), groups = out.groups ? Array.from(out.groups) : null;
  let g = groups ? groups.reduce((a, b) => Math.max(a, b), -1) + 1 : 0;
  let filled = 0;
  const pos = Array.from(out.pos);
  for (const { verts } of loops) {
    let tri = fillLoop({ pos, idx }, verts);
    if (!tri) {
      const c = pos.length / 3;
      const cc = [0, 0, 0];
      for (const v of verts) for (let k = 0; k < 3; k++) cc[k] += pos[v * 3 + k] / verts.length;
      pos.push(...cc);
      tri = [];
      for (let k = 0; k < verts.length; k++) tri.push(verts[(k + 1) % verts.length], verts[k], c);
    }
    idx.push(...tri);
    if (groups) { for (let i = 0; i < tri.length / 3; i++) groups.push(g); g++; }
    filled++;
  }
  out = makeMesh(pos, idx, groups);
  return { mesh: out, erased: gone.size, filled };
}

export { vertexNormals, signedVolume, edgeTris };
