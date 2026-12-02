// Turning automation references (see SERVER_INSTRUCTIONS in tools.js) into the selection items the command dialogs
// use, plus the lookups behind find_geometry. Everything resolves against the state the open command works on
// (the history marker), so references work the same for new features and for edits.
import { normalizeItem } from '../app/App.js';
import { findRegionAt, pointInLoop } from '../sketch/profiles.js';
import { ownPointIds } from '../sketch/model.js'; // 0.118.0 B8x
import { ductEnds, endItem, sameBody } from '../commands/duct.js';

export class RefError extends Error {}
const fail = (msg) => { throw new RefError(msg); };

const ORIGIN_PLANES = { XY: 'XY', XZ: 'XZ', YZ: 'YZ' };
const ORIGIN_AXES = { X: 'X', Y: 'Y', Z: 'Z' };
const lc = (s) => String(s ?? '').trim().toLowerCase();
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const vec3 = (v, what) => {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => Number.isFinite(Number(x)))) fail(`${what}: expected [x, y, z]`);
  return v.map(Number);
};

/** State index the open command (or a new feature) is evaluated against. */
export const stateIndex = (app) => app.doc.marker - 1;

// ------------------------------------------------------------------ named things
export function findFeature(app, ref) {
  const k = lc(ref);
  const f = app.doc.features.find((x) => x.id === ref) || app.doc.features.find((x) => lc(x.name) === k);
  if (!f) fail(`No feature named "${ref}" (get_state lists the timeline)`);
  return f;
}

export function findSketch(app, ref) {
  const f = findFeature(app, ref);
  if (f.type !== 'sketch') fail(`"${ref}" is a ${f.type} feature, not a sketch`);
  return f;
}

/**
 * (0.118.0 B8x) A body by its component and name, "<component>/<body>" ("Plate 2:1/Body1", the component as the browser
 * labels it, or by its name; a component inside another may be given with the ones above it, "Skid:1/Deck:1/Body1"):
 * the ids of the bodies that name holds in that component (none when it is not such a path). Names may hold "/" too
 * ("5/8-11 Heavy Hex Nut"): every split is tried.
 */
function bodiesByPath(app, ref, ids) {
  const t = String(ref ?? '');
  if (!t.includes('/') || !app.components) return [];
  const comps = app.components() || [];
  const compOf = (label) => {
    const k = lc(label.trim());
    const hit = comps.filter((c) => lc(app.compLabel(c.id)) === k);
    if (hit.length === 1) return hit[0].id;
    const byName = comps.filter((c) => lc(app.compName(c.id)) === k);
    return byName.length === 1 ? byName[0].id : null;
  };
  const out = new Set();
  for (let i = t.indexOf('/'); i > 0; i = t.indexOf('/', i + 1)) {
    const prefix = t.slice(0, i), name = lc(t.slice(i + 1).trim());
    if (!name) continue;
    // the component: the whole prefix, or its last part after a "/" (the ones above it given too)
    const starts = [0];
    for (let j = prefix.indexOf('/'); j >= 0; j = prefix.indexOf('/', j + 1)) starts.push(j + 1);
    for (const st of starts) {
      const c = compOf(prefix.slice(st));
      if (!c) continue;
      for (const id of ids) if (app.compOfBody?.(id) === c && lc(app.doc.bodyState(id).name) === name) out.add(id);
    }
  }
  return [...out];
}

/** "<component>/<body>": how a body is named where its name alone is not enough (the top level: just its name). */
export function bodyPath(app, id) {
  const c = app.compOfBody?.(id);
  const n = app.doc.bodyState(id).name || id;
  return c ? `${app.compLabel(c)}/${n}` : n;
}

/** Body id from a name or id (case-insensitive names), or "<component>/<body>". */
export function findBody(app, ref) {
  if (ref && typeof ref === 'object' && ref.body) ref = ref.body;
  const ids = [...app.vp.bodies.keys()];
  if (ids.includes(ref)) return ref;
  const k = lc(ref);
  const named = ids.filter((id) => lc(app.doc.bodyState(id).name) === k);
  if (named.length === 1) return named[0];
  // (0.118.0 B8x) a name more than one body has (a linked copy's or a pattern's bodies are called what the part is
  // called; two components may each hold a Body1): never one of them picked at random - refused, naming each by its
  // component path and its id
  if (named.length > 1) {
    const paths = named.map((id) => bodyPath(app, id));
    const unique = new Set(paths.map(lc)).size === paths.length;
    fail(`${named.length} bodies are named "${ref}": give the one you mean${unique ? ' as "<component>/<body>" or' : ''} by its id - ${named.map((id, i) => (unique ? `"${paths[i]}" (id ${id})` : `${id} (${paths[i].includes('/') ? `in ${paths[i].slice(0, paths[i].lastIndexOf('/'))}` : 'top level'})`)).join(', ')}`);
  }
  if (!named.length) {
    const byPath = bodiesByPath(app, ref, ids);
    if (byPath.length === 1) return byPath[0];
    if (byPath.length > 1) fail(`${byPath.length} bodies are "${ref}" (linked or pattern copies in one component): give the one you mean by its id - ${byPath.join(', ')}`);
  }
  const split = ids.find((id) => id.split('~')[0] === String(ref).split('~')[0]);
  if (split) return split;
  fail(`No body named "${ref}" (get_state lists the bodies)`);
  return null;
}

/**
 * (0.118.0 B8x) Body ids for one reference where a LIST of bodies is taken (bodies: [...], "these bodies"): a name
 * several bodies share (linked copies and pattern copies keep their part's name) is every one of them, as the GUI acts
 * on the part; said in the answer (Automation.call: name_matched). An id, or a name of one body, is that body.
 */
export function findBodies(app, ref) {
  if (ref && typeof ref === 'object' && ref.body) ref = ref.body;
  const ids = [...app.vp.bodies.keys()];
  if (ids.includes(ref)) return [ref];
  const k = lc(ref);
  let named = ids.filter((id) => lc(app.doc.bodyState(id).name) === k);
  if (!named.length) named = bodiesByPath(app, ref, ids);
  if (named.length > 1) {
    const log = app.automation?.matched;
    if (log && !log.some((m) => lc(m.name) === k)) log.push({ name: String(ref), bodies: named.length });
    return named;
  }
  return [findBody(app, ref)];
}

/** Body ids for a list of references (each a name or id; a shared name is every body with it), each once. */
export function findBodyList(app, list) {
  return [...new Set([].concat(list ?? []).flatMap((b) => findBodies(app, b)))];
}

function construction(app, type, ref) {
  const k = lc(ref);
  const f = app.doc.features.find((x) => x.type === type && (x.id === ref || lc(x.name) === k));
  if (!f) fail(`No construction ${type === 'cplane' ? 'plane' : 'axis'} named "${ref}"`);
  return f;
}

// ------------------------------------------------------------------ body topology (cached per call)
export class Topology {
  constructor(app) { this.app = app; this.cache = new Map(); }
  async sigs(bodyId) {
    if (!this.cache.has(bodyId)) this.cache.set(bodyId, await this.app.kernel.call('topoSigs', { index: stateIndex(this.app), bodyId }));
    return this.cache.get(bodyId);
  }
  async nearest(bodyId, kind, p, limit = 1) {
    return (await this.app.kernel.call('nearestTopo', { index: stateIndex(this.app), bodyId, kind, p, limit })).items;
  }
  async faceEdges(bodyId, i) {
    return (await this.app.kernel.call('faceEdges', { index: stateIndex(this.app), bodyId, i })).edges;
  }
}

// (0.86.0) the words an AI uses for a face's or edge's kind, to the names the geometry engine gives them
const FACE_TYPES = { CYLINDER: 'CYLINDRE', CYLINDRICAL: 'CYLINDRE', ROUND: 'CYLINDRE', PLANAR: 'PLANE', FLAT: 'PLANE', CONICAL: 'CONE', SPHERICAL: 'SPHERE', TOROIDAL: 'TORUS', BSPLINE: 'BSPLINE_SURFACE', SPLINE: 'BSPLINE_SURFACE', BEZIER: 'BEZIER_SURFACE' };
const EDGE_TYPES = { STRAIGHT: 'LINE', ARC: 'CIRCLE', CIRCULAR: 'CIRCLE', ROUND: 'CIRCLE', BSPLINE: 'BSPLINE_CURVE', SPLINE: 'BSPLINE_CURVE', BEZIER: 'BEZIER_CURVE' };
export function geomTypeOf(t, kind) {
  const u = String(t ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  return (kind === 'edge' ? EDGE_TYPES : FACE_TYPES)[u] || u;
}
const fmtIn = (v) => `${Math.round(v * 1000) / 1000}`;
const fmtPt = (p) => `[${p.map((x) => Math.round(x * 1000) / 1000).join(', ')}]`;

/**
 * (0.86.0) Which faces look out of their body along n. A face whose way out is covered by a wall of its own body (the
 * inside of a shelled box's far wall, under an overhang) does not: just past each face of the body that faces back
 * (-n) further out along n, over the face's centre, is metal. -> [true | false] a face.
 */
async function facesLookingOut(topo, bodyId, faces, n, all) {
  if (!faces.length) return [];
  const h = (c) => dot(c, n);
  const back = all.filter((g) => g.t === 'PLANE' && g.n && dot(norm(g.n), n) < -0.9998);
  const pts = [], owner = [];
  faces.forEach((f, j) => {
    for (const g of back) {
      const up = h(g.c) - h(f.c);
      if (!(up > 1e-6)) continue;
      const t = up + 1e-3; // a thousandth past the wall's inside face: in its metal when the wall is over the face
      pts.push([f.c[0] + n[0] * t, f.c[1] + n[1] * t, f.c[2] + n[2] * t]);
      owner.push(j);
    }
  });
  if (!pts.length) return faces.map(() => true);
  let inside;
  try { inside = (await topo.app.kernel.call('insidePoints', { index: stateIndex(topo.app), points: pts, ids: [bodyId] })).inside; } catch { return faces.map(() => true); }
  const covered = new Set(owner.filter((_, k) => inside[k]));
  return faces.map((_, j) => !covered.has(j));
}

async function faceIndex(topo, bodyId, spec, what) {
  const { faces } = await topo.sigs(bodyId);
  if (typeof spec === 'number' || /^\d+$/.test(String(spec))) {
    const i = Number(spec);
    if (!faces[i]) fail(`${what}: the body has faces 0..${faces.length - 1}`);
    return i;
  }
  if (!spec || typeof spec !== 'object') fail(`${what}: a face is an index or {near: [x,y,z]} / {normal: [x,y,z]}`);
  let cand = faces.map((f, i) => ({ f, i }));
  if (spec.normal) {
    const n = norm(vec3(spec.normal, what));
    cand = cand.filter(({ f }) => f.t === 'PLANE' && f.n && dot(norm(f.n), n) > 0.9998);
    if (!cand.length) fail(`${what}: no planar face points along [${n.map((x) => +x.toFixed(4))}]`);
    if (!spec.near) {
      // the outermost face along the normal; the biggest of several at the same height
      const h = (c) => dot(c.f.c, n);
      const top = Math.max(...cand.map(h));
      const tol = 1e-6 * Math.max(1, Math.abs(top));
      const outer = cand.filter((c) => h(c) >= top - tol).sort((a, b) => (b.f.a || 0) - (a.f.a || 0));
      // (0.86.0) faces facing that way at other heights too (an L clip's base top and leg top, a pocket's floor):
      // which one is meant is not clear, and the outermost is often not it
      // A duct is hollow: the inside of its far wall faces the same way as the outside face, and the outside is the
      // one meant (a tap goes on it), so a duct keeps the outermost.
      const hollow = (topo.app?.bodyList || []).find((b) => b.id === bodyId)?.kind === 'duct';
      if (!spec.outermost && !hollow && cand.length > outer.length) {
        // only the faces that look out of the part count: one whose line out runs into the part's own metal (the inside
        // of a shelled box's far wall) is not a face anyone means by "the face looking that way"
        const lower = cand.filter((c) => h(c) < top - tol);
        const open = await facesLookingOut(topo, bodyId, lower.map((c) => c.f), n, faces);
        const seen = [...outer, ...lower.filter((_, k) => open[k])];
        if (seen.length > outer.length) {
          const list = seen.slice().sort((a, b) => h(b) - h(a)).slice(0, 6).map((c) => `centre ${fmtPt(c.f.c)} (area ${fmtIn(c.f.a || 0)} sq in)`);
          fail(`${what}: ${seen.length} faces of the body face ${fmtPt(n)}: ${list.join('; ')}${seen.length > 6 ? '; ...' : ''}. Add "near" with a point on the one you mean, or "outermost": true for the one furthest out.`);
        }
      }
      return outer[0].i;
    }
  }
  if (spec.type) {
    const t = geomTypeOf(spec.type, 'face');
    const kinds = [...new Set(cand.map(({ f }) => f.t))];
    cand = cand.filter(({ f }) => f.t === t);
    if (!cand.length) fail(`${what}: no face of type ${spec.type} here (the faces are ${kinds.join(', ') || 'none'}; a round face is CYLINDRE)`);
  }
  if (spec.near) {
    const p = vec3(spec.near, what);
    const items = await topo.nearest(bodyId, 'face', p, faces.length);
    const ok = new Set(cand.map((c) => c.i));
    const close = items.filter((x) => ok.has(x.i));
    const best = close[0];
    if (!best) fail(`${what}: no matching face`);
    // (0.86.0) a point on the line between two faces (or a corner) tells neither: refused, not guessed
    const tie = close[1] && Math.abs(close[1].d - best.d) < 1e-4;
    if (tie) fail(`${what}: ${fmtPt(p)} is as near face ${best.i} (centre ${fmtPt(faces[best.i].c)}) as face ${close[1].i} (centre ${fmtPt(faces[close[1].i].c)}): move the point onto the face you mean, away from its edges`);
    return best.i;
  }
  if (cand.length === 1) return cand[0].i;
  fail(`${what}: the face spec matches ${cand.length} faces; add "near"`);
  return -1;
}

/** A seam edge: it borders one curved face on both sides (the line down a hole wall, a cylinder's join). */
// (0.116.0 m116: the kernel marks seams, used twice by their one face; an open edge of a surface - a tube's rim, a
// half-pipe's end - also has one face but is an edge to pick. Signatures without the mark keep the old rule)
export const isSeam = (e) => (e?.seam ? true : e?.open ? false : Array.isArray(e?.f) && e.f.length === 1 && e.f[0].t !== 'PLANE');

async function edgeIndices(topo, bodyId, spec, what, multi) {
  const { edges } = await topo.sigs(bodyId);
  if (typeof spec === 'number' || /^\d+$/.test(String(spec))) {
    const i = Number(spec);
    if (!edges[i]) fail(`${what}: the body has edges 0..${edges.length - 1}`);
    return [i];
  }
  if (Array.isArray(spec)) return spec.map((x) => { const i = Number(x); if (!edges[i]) fail(`${what}: no edge ${x}`); return i; });
  if (!spec || typeof spec !== 'object') fail(`${what}: an edge is an index or {near: [x,y,z]}; several edges: {parallel: [x,y,z]} / {on_face: ...}`);
  // a seam (where a round face closes on itself) is not an edge anyone can pick: never match one
  let cand = edges.map((e, i) => ({ e, i })).filter(({ e }) => !isSeam(e));
  if (spec.on_face !== undefined) {
    const fi = await faceIndex(topo, bodyId, spec.on_face, `${what}.on_face`);
    const keep = new Set(await topo.faceEdges(bodyId, fi));
    cand = cand.filter((c) => keep.has(c.i));
  }
  if (spec.parallel) {
    const d = norm(vec3(spec.parallel, what));
    cand = cand.filter(({ e }) => e.t === 'LINE' && e.d && Math.abs(dot(norm(e.d), d)) > 0.9998);
  }
  if (spec.type) {
    const t = geomTypeOf(spec.type, 'edge');
    const kinds = [...new Set(cand.map(({ e }) => e.t))];
    cand = cand.filter(({ e }) => e.t === t);
    if (!cand.length) fail(`${what}: no edge of type ${spec.type} here (the edges are ${kinds.join(', ') || 'none'}; an arc or a hole's rim is CIRCLE)`);
  }
  if (spec.radius !== undefined) cand = cand.filter(({ e }) => Math.abs((e.r ?? -1) - Number(spec.radius)) < 1e-4);
  if (spec.near) {
    const p = vec3(spec.near, what);
    const items = await topo.nearest(bodyId, 'edge', p, edges.length);
    const ok = new Set(cand.map((c) => c.i));
    const sorted = items.filter((x) => ok.has(x.i));
    if (!sorted.length) fail(`${what}: no matching edge`);
    if (multi && spec.count) return sorted.slice(0, Number(spec.count)).map((x) => x.i);
    // (0.86.0) a point far from every edge, or as near one edge as another, is a guess: refused with what is there
    const [a, b] = sorted;
    const desc = (x) => `edge ${x.i} (${edges[x.i].t === 'LINE' ? 'a line' : edges[x.i].t === 'CIRCLE' ? 'an arc' : 'a curve'} through ${fmtPt(edges[x.i].m)})`;
    if (a.d > 2) fail(`${what}: the nearest edge, ${desc(a)}, is ${fmtIn(a.d)} in from ${fmtPt(p)}: give a point on the edge you mean (find_geometry with kind "edge" and "near" lists the edges and their mid points)`);
    if (b && b.d - a.d < 1e-4) fail(`${what}: ${fmtPt(p)} is as near ${desc(a)} as ${desc(b)}: move the point toward the one you mean`);
    return [a.i];
  }
  if (!cand.length) fail(`${what}: no edge matches`);
  if (!multi && cand.length > 1) fail(`${what}: ${cand.length} edges match; add "near" or use "edges"`);
  // (0.86.0) a sheet's edges come in pairs, one on each face: "parallel" alone took both, and the flanges made from
  // them went the way of the bottom face's edge. The face says which one.
  if (spec.parallel && spec.on_face === undefined && cand.length > 1 && topo.app.bodyList?.find((b) => b.id === bodyId)?.kind === 'sheet') {
    const twin = cand.some((a) => cand.some((b) => {
      if (a === b) return false;
      const d = norm(a.e.d), w = sub(b.e.m, a.e.m);
      const off = sub(w, mul(d, dot(w, d)));
      return Math.hypot(...off) < 0.3;
    }));
    if (twin) fail(`${what}: the ${cand.length} edges parallel to ${fmtPt(spec.parallel)} are on both faces of the sheet (each side has one on the face looking up and one on the face looking down, and a flange goes the way of the face its edge is on). Add "on_face" with the face whose edges you mean: {"parallel": ${JSON.stringify(spec.parallel)}, "on_face": {"normal": [0, 0, 1]}} for the face looking up`);
  }
  return cand.map((c) => c.i);
}

function regionsOf(app, sketch, what) {
  const sd = app.regen.sketches.get(sketch.id);
  if (!sd) fail(`${what}: ${sketch.name} has not been evaluated (it may be after the timeline marker)`);
  return sd;
}

/** Regions that are not holes of a bigger region ("outer" profiles: a plate with its holes left open). */
export function outerRegions(regions) {
  return regions.filter((r) => !regions.some((o) => o !== r && (o.holes || []).some((h) => pointInLoop(h, r.sample))));
}

const toWorld = (fr, u, v) => [fr.o[0] + fr.x[0] * u + fr.y[0] * v, fr.o[1] + fr.x[1] * u + fr.y[1] * v, fr.o[2] + fr.x[2] * u + fr.y[2] * v];

/**
 * Selection items for one reference or a list. `accept` (Set of filter kinds) guides string references and checks
 * the kind; a single-item input keeps only one item.
 */
export async function resolveItems(app, value, { accept = null, what = 'input', topo = new Topology(app), multi = true } = {}) {
  const list = Array.isArray(value) && !(value.length === 3 && value.every((x) => typeof x === 'number')) ? value : [value];
  const out = [];
  for (const [k, v] of list.entries()) out.push(...(await resolveOne(app, v, { accept, what: list.length > 1 ? `${what}[${k}]` : what, topo, multi })));
  return out;
}

async function resolveOne(app, v, { accept, what, topo, multi = true }) {
  const wants = (kind) => !accept || accept.has(kind);
  // ---- strings: origin planes / axes, construction planes / axes, bodies, sketches
  if (typeof v === 'string') {
    const s = v.trim();
    if (ORIGIN_PLANES[s.toUpperCase()] && wants('plane')) return [normalizeItem({ kind: 'plane', ref: { kind: 'origin', name: s.toUpperCase() } })];
    if (ORIGIN_AXES[s.toUpperCase()] && (wants('axis') || wants('edge'))) return [normalizeItem({ kind: 'axis', ref: { kind: 'origin', name: s.toUpperCase() } })];
    const feat = app.doc.features.find((x) => x.id === s || lc(x.name) === lc(s));
    if (feat?.type === 'cplane') return [normalizeItem({ kind: 'plane', ref: { kind: 'cplane', id: feat.id } })];
    if (feat?.type === 'caxis') return [normalizeItem({ kind: 'axis', ref: { kind: 'caxis', id: feat.id } })];
    // 0.113.0 c113p: a construction point by its name (Point1), where it is now
    if (feat?.type === 'cpoint' && wants('point')) return [normalizeItem({ kind: 'point', ref: { kind: 'cpoint', id: feat.id }, p: (app.regen.points?.get(feat.id) || [0, 0, 0]).slice() })];
    if (feat?.type === 'sketch') return resolveOne(app, { sketch: feat.id }, { accept, what, topo, multi });
    // (0.118.0 B8x) a name several bodies share: every one of them where a list is taken, refused (with the ids) where
    // one body is
    let ids = null, why = null;
    try { ids = multi ? findBodies(app, s) : [findBody(app, s)]; } catch (e) { why = e.message; }
    if (ids) return ids.map((bodyId) => ({ kind: 'body', bodyId }));
    if (why && /bodies are named/.test(why)) fail(`${what}: ${why}`);
    fail(`${what}: "${s}" is not a plane, axis, sketch or body`);
  }
  if (!v || typeof v !== 'object') fail(`${what}: expected a reference`);
  // 0.113.0 c114j: a Joint Origin by its name ({"joint_origin": "JointOrigin1"}) for a joint's snap box
  if (v.joint_origin !== undefined) {
    const jo = app.doc.features.find((x) => x.type === 'jorigin' && (x.id === v.joint_origin || lc(x.name) === lc(v.joint_origin)));
    if (!jo) fail(`${what}: no joint origin "${v.joint_origin}" (there are: ${app.doc.features.filter((x) => x.type === 'jorigin').map((x) => x.name).join(', ') || 'none'})`);
    return [app.jointOriginItem(jo.id)];
  }
  // (0.113.0 round 1) a point given as its coordinates, [x, y, z] (inches), where a point is taken (Scale's point)
  if (Array.isArray(v) && v.length === 3 && wants('point') && v.every((x) => Number.isFinite(Number(x)))) return resolveOne(app, { point: v.map(Number) }, { accept, what, topo });
  // ---- planes / axes / 3D points
  // a component's origin: {"plane": "XY", "component": "Bracket"} (the top level's when the component is "top level")
  const comp = v.component !== undefined ? app.findComp(v.component) : null;
  if (v.plane !== undefined) {
    const s = String(v.plane);
    if (ORIGIN_PLANES[s.toUpperCase()]) return [normalizeItem({ kind: 'plane', ref: { kind: 'origin', name: s.toUpperCase(), ...(comp ? { comp } : {}) } })];
    if (comp) fail(`${what}: a component's origin planes are XY, XZ and YZ`);
    return [normalizeItem({ kind: 'plane', ref: { kind: 'cplane', id: construction(app, 'cplane', s).id } })];
  }
  if (v.axis !== undefined) {
    const s = String(v.axis);
    if (ORIGIN_AXES[s.toUpperCase()]) return [normalizeItem({ kind: 'axis', ref: { kind: 'origin', name: s.toUpperCase(), ...(comp ? { comp } : {}) } })];
    if (comp) fail(`${what}: a component's origin axes are X, Y and Z`);
    return [normalizeItem({ kind: 'axis', ref: { kind: 'caxis', id: construction(app, 'caxis', s).id } })];
  }
  if (v.point !== undefined && v.sketch === undefined) {
    const p = vec3(v.point, what);
    return [{ kind: 'point', p, ref: { kind: 'stored' }, key: `pt:${p.map((x) => x.toFixed(6)).join(',')}` }];
  }
  // ---- sketches: profiles, curves, points
  if (v.sketch !== undefined) {
    const sk = findSketch(app, v.sketch);
    const sd = regionsOf(app, sk, what);
    if (v.curve !== undefined || v.curves !== undefined) {
      const ids = v.curves === 'all'
        ? Object.entries(sk.sk.ents).filter(([, e]) => ['line', 'arc', 'circle', 'spline'].includes(e.t) && !e.cons).map(([id]) => id)
        : [].concat(v.curve ?? v.curves);
      return ids.map((given) => {
        // (round 1) an entity id only when it is a curve: a curve created as "p1" is found by its name, not taken for
        // the sketch's point p1
        const CURVE = ['line', 'arc', 'circle', 'spline'];
        const id = CURVE.includes(sk.sk.ents[given]?.t) ? given : (sk.sk.names || []).find(([n]) => n === given)?.[1] ?? given;
        const e = sk.sk.ents[id];
        if (!e || !CURVE.includes(e.t)) fail(`${what}: ${sk.name} has no curve "${given}"`);
        return { kind: 'sketchCurve', sketch: sk.id, id, t: e.t, key: `${sk.id}:${id}` };
      });
    }
    if (v.point !== undefined || v.points !== undefined) {
      let ids;
      if (v.points === 'all') {
        // (0.86.0) "all" is the sketch's own points: not the corners of its rectangles, the ends of its lines or the
        // centres of its circles (a hole at "all" points of a plate sketch drilled its four corners too)
        ids = ownPointIds(sk.sk);
        if (!ids.length) fail(`${what}: ${sk.name} has no points of its own (only the corners, ends and centres of its shapes): name the points, as "points": ["p1", "h2"] (get_sketch lists them)`);
        // (0.118.0 B8x) "all" stays all: a hole keeps every point of the sketch, ones added later too (HolePlusCmd)
        return ids.map((id) => { const e = sk.sk.ents[id]; return { kind: 'sketchPoint', sketch: sk.id, id, p: toWorld(sd.frame, e.x, e.y), key: `${sk.id}:${id}`, all: true }; });
      } else ids = [].concat(v.point ?? v.points);
      return ids.map((given) => {
        // a point by its entity id (p3), or by the name it was created under ("hole1", "plate.p1": 0.38, the brain names its points)
        const id = given === 'origin' ? '_o' : sk.sk.ents[given]?.t === 'point' ? given : (sk.sk.names || []).find(([n]) => n === given)?.[1] ?? given;
        const e = sk.sk.ents[id];
        if (!e || e.t !== 'point') fail(`${what}: ${sk.name} has no point "${given}"`);
        return { kind: 'sketchPoint', sketch: sk.id, id, p: toWorld(sd.frame, e.x, e.y), key: `${sk.id}:${id}` };
      });
    }
    const regions = sd.regions || [];
    if (!regions.length) fail(`${what}: ${sk.name} has no closed profile`);
    let pick;
    if (v.at !== undefined) {
      const at = Array.isArray(v.at) && v.at.length === 2 ? v.at.map(Number) : fail(`${what}: "at" is [u, v] in the sketch`);
      const r = findRegionAt(regions, at);
      if (!r) fail(`${what}: no closed region of ${sk.name} contains [${at}]`);
      pick = [r];
    } else if (v.region === 'all') pick = regions;
    else if (v.region === undefined || v.region === 'outer') pick = outerRegions(regions);
    else {
      const idx = [].concat(v.region).map(Number);
      pick = idx.map((i) => regions[i] || fail(`${what}: ${sk.name} has regions 0..${regions.length - 1}`));
    }
    return pick.map((r) => ({ kind: 'profile', sketch: sk.id, key: r.key, sample: r.sample, area: r.area }));
  }
  // ---- bodies: the body, faces, edges, vertices
  if (v.body !== undefined) {
    const bodyId = findBody(app, v.body);
    // (0.114.0) a mesh body has triangles, no faces or edges to pick: said, with the way to get them
    if ((v.face !== undefined || v.faces !== undefined || v.edge !== undefined || v.edges !== undefined || v.vertex !== undefined) && app.vp?.bodies?.get(bodyId)?.kind === 'mesh') {
      fail(`${what}: ${app.doc.bodyState?.(bodyId)?.name || v.body} is a mesh body (triangles): it has no faces or edges to pick. Convert Mesh (mesh.convert) makes a solid of it first`);
    }
    // a face picked "near" a point is picked AT that point, like a click (Insert Part seats a part there)
    const pickPoint = (spec, f) => (spec && typeof spec === 'object' && Array.isArray(spec.near) ? vec3(spec.near, what) : f.c);
    if (v.face !== undefined) {
      const i = await faceIndex(topo, bodyId, v.face, what);
      const f = (await topo.sigs(bodyId)).faces[i];
      return [{ kind: 'face', bodyId, i, p: pickPoint(v.face, f), faceType: f.t }];
    }
    if (v.faces !== undefined) {
      const specs = Array.isArray(v.faces) ? v.faces : [v.faces];
      const out = [];
      for (const s of specs) {
        const i = await faceIndex(topo, bodyId, s, what);
        const f = (await topo.sigs(bodyId)).faces[i];
        out.push({ kind: 'face', bodyId, i, p: pickPoint(s, f), faceType: f.t });
      }
      return out;
    }
    if (v.edge !== undefined || v.edges !== undefined) {
      const multi = v.edges !== undefined;
      const idx = await edgeIndices(topo, bodyId, multi ? v.edges : v.edge, what, multi);
      const { edges } = await topo.sigs(bodyId);
      return idx.map((i) => ({ kind: 'edge', bodyId, i, p: edges[i].m }));
    }
    if (v.end !== undefined) {
      // an opening of a duct fitting: its id ("a", "b", ...) or "open" (the outlet if free, else the first free one).
      // A fitting being edited keeps the opening it is on: that one counts as free for it.
      const ends = ductEnds(app).filter((e) => e.bodyId === bodyId);
      const name = app.doc.bodyState(bodyId).name || bodyId;
      if (!ends.length) fail(`${what}: ${name} is not a duct fitting`);
      const editing = app.command?.editing?.id;
      const free = (x) => x.open || (x.takenBy && sameBody(x.takenBy, editing));
      let e;
      if (String(v.end).toLowerCase() === 'open') e = ends.find((x) => free(x) && x.id === 'b') || ends.find(free);
      else e = ends.find((x) => String(x.id).toLowerCase() === String(v.end).toLowerCase());
      if (!e) {
        fail(String(v.end).toLowerCase() === 'open'
          ? `${what}: ${name} has no free opening (${ends.map((x) => x.id).join(', ')} all have fittings on them)`
          : `${what}: openings of that fitting: ${ends.map((x) => `${x.id}${free(x) ? ' (open)' : ''}`).join(', ')}`);
      }
      // 0.85.0: an opening that already has a fitting on it is refused: the new fitting would sit on top of that one
      if (!free(e) && e.takenBy) {
        const on = app.doc.bodyState(e.takenBy).name || e.takenBy;
        const others = ends.filter(free).map((x) => x.id);
        fail(`${what}: opening ${e.id} of ${name} already has ${on} on it. ${others.length ? `Free openings of ${name}: ${others.join(', ')}` : `${name} has no free opening`}`);
      }
      return [endItem(e)];
    }
    if (v.vertex !== undefined) {
      const b = app.vp.bodies.get(bodyId);
      const vs = b?.data?.vertices;
      if (!vs?.length) fail(`${what}: the body has no vertices`);
      // (0.86.0) a vertex by the index find_geometry lists it with
      if (typeof v.vertex === 'number' || /^\d+$/.test(String(v.vertex))) {
        const k = Number(v.vertex);
        if (!(k >= 0 && k * 3 + 2 < vs.length)) fail(`${what}: the body has vertices 0..${vs.length / 3 - 1} (find_geometry with kind "vertex" lists them)`);
        return [{ kind: 'vertex', bodyId, i: k, p: [vs[k * 3], vs[k * 3 + 1], vs[k * 3 + 2]] }];
      }
      const p = vec3(v.vertex?.near ?? v.vertex, what);
      let best = -1, bd = Infinity;
      for (let k = 0; k < vs.length; k += 3) {
        const d = Math.hypot(vs[k] - p[0], vs[k + 1] - p[1], vs[k + 2] - p[2]);
        if (d < bd) { bd = d; best = k / 3; }
      }
      return [{ kind: 'vertex', bodyId, i: best, p: [vs[best * 3], vs[best * 3 + 1], vs[best * 3 + 2]] }];
    }
    // (0.86.0) a body picked "near" a point is picked AT that point, like a click (a frame member's end for a plate or a
    // length change); it was dropped, so only the line's first point could be reached
    return [{ kind: 'body', bodyId, ...(Array.isArray(v.near) ? { p: vec3(v.near, what) } : {}) }];
  }
  fail(`${what}: unknown reference ${JSON.stringify(v).slice(0, 120)}`);
  return [];
}

/** find_geometry: faces / edges / vertices of a body with indices and geometry. */
export async function findGeometry(app, { body, kind, near, normal, direction, type, limit = 20 }) {
  const topo = new Topology(app);
  const bodyId = findBody(app, body);
  const r6 = (v) => (Array.isArray(v) ? v.map((x) => Math.round(x * 1e6) / 1e6) : Math.round(v * 1e6) / 1e6);
  const max = Math.max(1, Math.min(200, Number(limit) || 20));
  if (kind === 'vertex') {
    const b = app.vp.bodies.get(bodyId);
    const vs = b?.data?.vertices || [];
    let pts = [];
    for (let k = 0; k < vs.length; k += 3) pts.push({ index: k / 3, point: r6([vs[k], vs[k + 1], vs[k + 2]]) });
    if (near) { const p = vec3(near, 'near'); pts.forEach((x) => { x.distance = r6(Math.hypot(x.point[0] - p[0], x.point[1] - p[1], x.point[2] - p[2])); }); pts.sort((a, b) => a.distance - b.distance); }
    return { body: app.doc.bodyState(bodyId).name, bodyId, kind, total: pts.length, items: pts.slice(0, max) };
  }
  const sigs = await topo.sigs(bodyId);
  const list = kind === 'face' ? sigs.faces : sigs.edges;
  let items = list.map((s, i) => ({ s, i }));
  if (kind === 'edge') items = items.filter(({ s }) => !isSeam(s));
  if (type) items = items.filter(({ s }) => s.t === geomTypeOf(type, kind));
  if (kind === 'face' && normal) { const n = norm(vec3(normal, 'normal')); items = items.filter(({ s }) => s.n && dot(norm(s.n), n) > 0.9998); }
  if (kind === 'edge' && direction) { const d = norm(vec3(direction, 'direction')); items = items.filter(({ s }) => s.d && s.t === 'LINE' && Math.abs(dot(norm(s.d), d)) > 0.9998); }
  let dist = null;
  if (near) {
    const p = vec3(near, 'near');
    const all = await topo.nearest(bodyId, kind, p, list.length);
    dist = new Map(all.map((x) => [x.i, x.d]));
    items.sort((a, b) => (dist.get(a.i) ?? Infinity) - (dist.get(b.i) ?? Infinity));
  }
  const shaped = items.slice(0, max).map(({ s, i }) => {
    const o = { index: i, type: s.t };
    if (kind === 'face') {
      o.center = r6(s.c); o.area = r6(s.a || 0);
      if (s.n) o.normal = r6(s.n);
      if (s.ax) { o.axis = r6(s.ax); o.axis_point = r6(s.ap); }
      if (s.r !== undefined) o.radius = r6(s.r);
    } else {
      o.start = r6(s.s); o.end = r6(s.e); o.mid = r6(s.m); o.length = r6(s.l || 0);
      if (s.d) o.direction = r6(s.d);
      if (s.r !== undefined) { o.radius = r6(s.r); o.center = r6(s.cc); o.axis = r6(s.ax); }
    }
    if (dist) o.distance = r6(dist.get(i) ?? NaN);
    return o;
  });
  return { body: app.doc.bodyState(bodyId).name, bodyId, kind, total: list.length, matched: items.length, items: shaped };
}
