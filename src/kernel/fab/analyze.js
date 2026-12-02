// Fab check, worker side: what the main thread's checks (src/fab/check.js) measure on.
//
//   analyzeBodies(state, ids)  -> [{id, kind, ...}] one record per body:
//     sheet  {sheet (the rule numbers), flat: {outer, holes, bends, size, warnings} | error}   flat pattern, 3D anchors kept
//     plate  {T, flat: {outer, holes, size}, frame}                                           a body cut from plate
//     part   {part (meta.part), axis: {o, z} | null, probe?}                                  library parts; screws probed
//     frame / duct / solid  {bbox}                                                            (other checks: cut list, JDuctCAM)
//   interference(state, ids, from, budgetMs) -> {pairs, next, hits: [{a, b, volume, at}]}     exact overlaps, a batch at a time
//   crashSample(state, ids, run, opts) -> {hits, near, moved, movers, checked}              one place of a motion study
//                                     (near: the pairs closer than opts.clearance, with their closest points)
//
// Results are cached per shape (a rebuild that leaves a body alone keeps its analysis), overlaps per pair of shapes.
import { R, V, bboxOf, bboxOverlap, volumeOf, areaOf, commonOf, isFatal } from '../occ.js';
import { faceGeom } from '../sheet/topo.js';
import { unfoldSheet, unfoldOpts } from '../sheet/unfold.js';
import { lineSpans } from '../parts/probe.js';
import { threadOf, threadBase } from '../../parts/catalog.js';

/** Threaded fasteners and the rest of the hardware: screws are probed, hardware never counts as "material". */
const THREADED = new Set(['hex_cap_screw', 'structural_bolt', 'socket_head_cap_screw', 'threaded_rod']);
const SELF_THREADING = new Set(['self_drilling_screw', 'sheet_metal_screw']);
const HARDWARE = new Set(['hex_cap_screw', 'structural_bolt', 'socket_head_cap_screw', 'threaded_rod', 'self_drilling_screw', 'sheet_metal_screw', 'blind_rivet', 'hex_nut', 'heavy_hex_nut', 'flat_washer_sae', 'flat_washer_uss', 'hardened_washer', 'lock_washer']);

const flatCache = new WeakMap(); // shape -> sheet / plate analysis
const boxCache = new WeakMap();  // shape -> bbox
const pairCache = new WeakMap(); // shape -> WeakMap(shape -> {volume, at})

const boxOf = (shape) => {
  let b = boxCache.get(shape);
  if (!b) { b = bboxOf(shape); boxCache.set(shape, b); }
  return b;
};
const r6 = (v) => Math.round(v * 1e6) / 1e6;

/** Stack group of a part body: `${featureId}~${k}` (screw, washers and nut of one placement share it). */
export const stackOf = (id) => {
  const m = /^(.*~\d+)(w|nw|lw|n)?$/.exec(String(id));
  return m ? m[1] : String(id);
};

/** Part axis from its placement matrix (seat point and the part's +Z), while the shape is still the placed one. */
export function partAxis(rec) {
  const x = rec.xform;
  if (!x || x.shape !== rec.shape || !x.m) return null;
  const m = x.m;
  return { o: [m[12], m[13], m[14]], z: V.norm([m[8], m[9], m[10]]) };
}

// ------------------------------------------------------------------ sheet metal
function sheetRecord(rec) {
  const sm = rec.meta?.sheet || {};
  let c = flatCache.get(rec.shape);
  if (c) return { ...c, id: rec.id };
  const out = { kind: 'sheet', sheet: { name: sm.name || '', material: sm.material || '', gauge: sm.gauge || null, T: sm.T, K: sm.K ?? 0.44, R: sm.R } };
  try {
    let r;
    if (rec.unfold) {
      // shown flat right now: the bends are the stored ones (in this flat's space)
      r = unfoldSheet(rec.shape, { ...unfoldOpts(rec), buildSolid: false });
      const fr = r.frame;
      const to2 = (p) => { const d = V.sub(p, fr.o); return [V.dot(d, fr.x), V.dot(d, fr.y)]; };
      r.bends = (rec.unfold.bends3d || []).map((b) => ({ ...b, start: b.start.map(to2), end: b.end.map(to2), center: b.center.map(to2), line3: b.center }));
    } else {
      r = unfoldSheet(rec.shape, { ...unfoldOpts(rec), buildSolid: false });
    }
    out.flat = {
      outer: r.outer, holes: r.holes, others: (r.others || []).length,
      bends: r.bends.map((b) => ({ angle: b.angle, radius: b.radius, ba: b.ba, up: b.up, start: b.start, end: b.end, center: b.center, length: b.length, line3: b.line3, ...(b.hem ? { hem: b.hem, hemFold: b.hemFold } : {}) })),
      size: r.size, warnings: r.warnings, frame: r.frame,
    };
  } catch (e) {
    out.error = e.message || String(e);
  }
  flatCache.set(rec.shape, out);
  return { ...out, id: rec.id };
}

// ------------------------------------------------------------------ plates
/**
 * A body cut from plate: a prism whose two biggest flat faces face each other a thickness T apart (volume = area x T)
 * and whose outline is at least twice as wide as it is thick. Its outline and holes come from the same flattening
 * code as a sheet (no bends).
 */
function plateRecord(rec) {
  let c = flatCache.get(rec.shape);
  if (c) return { ...c, id: rec.id };
  let out = { kind: 'solid' };
  try {
    const faces = rec.shape.faces;
    const planes = [];
    faces.forEach((f, i) => {
      if (f.geomType === 'PLANE') {
        const g = faceGeom(f);
        planes.push({ i, n: g.n, o: g.o, a: areaOf(f) });
      }
      f.delete?.();
    });
    planes.sort((p, q) => q.a - p.a);
    const F1 = planes[0];
    const F2 = F1 && planes.find((p) => p !== F1 && V.dot(p.n, F1.n) < -0.9999 && Math.abs(p.a - F1.a) <= 0.01 * F1.a);
    if (F1 && F2) {
      const T = Math.abs(V.dot(V.sub(F2.o, F1.o), F1.n));
      const vol = volumeOf(rec.shape);
      if (T > 1e-4 && Math.abs(vol - F1.a * T) <= 0.01 * vol) {
        const r = unfoldSheet(rec.shape, { T, K: 0.44, stationary: F1.i, buildSolid: false });
        const small = Math.min(r.size.w, r.size.h);
        if (!r.bends.length && small >= 2 * T) out = { kind: 'plate', T, flat: { outer: r.outer, holes: r.holes, bends: [], size: r.size, warnings: r.warnings, frame: r.frame } };
      }
    }
  } catch (e) {
    out = { kind: 'solid', error: e.message || String(e) };
  }
  flatCache.set(rec.shape, out);
  return { ...out, id: rec.id };
}

// ------------------------------------------------------------------ screws
/**
 * Where a screw's shank sits in material: along its axis (no hole there) and on four lines at 0.47 d around it (inside
 * the major diameter, outside a tap drill: material there means a tapped or tap-size hole). Per body: lengths of the
 * shank in material on the axis and the shortest of the four thread lines.
 */
function probeScrew(state, rec, axis, ids) {
  const p = rec.meta.part;
  const t = threadOf(p.size);
  const d = t?.d;
  const L = typeof p.length === 'number' ? p.length : null;
  if (!d || !L) return null;
  const down = V.mul(axis.z, -1);
  const a0 = axis.o, a1 = V.add(axis.o, V.mul(down, L));
  const seg = { min: [0, 1, 2].map((i) => Math.min(a0[i], a1[i]) - d), max: [0, 1, 2].map((i) => Math.max(a0[i], a1[i]) + d) };
  const fr = (() => { const x = V.norm(Math.abs(axis.z[0]) < 0.9 ? V.cross(axis.z, [1, 0, 0]) : V.cross(axis.z, [0, 1, 0])); return [x, V.cross(axis.z, x)]; })();
  const rho = 0.47 * d;
  const offs = [[0, 0], [rho, 0], [-rho, 0], [0, rho], [0, -rho]];
  const bodies = [];
  for (const id of ids) {
    const o = state.body(id);
    if (!o || o.id === rec.id || HARDWARE.has(o.meta?.part?.family)) continue;
    // a McMaster-Carr screw on this screw's axis is no material to tap (two screws in one hole is an overlap); a
    // McMaster-Carr nut on it holds the screw
    const mp = o.meta?.part;
    if (mp?.family === 'mcmaster' && mp.form === 'round' && mp.solid && sameAxis(rec, o)) continue;
    const isNut = mp?.family === 'mcmaster' && mp.form === 'round' && !mp.headed;
    let bb;
    try { bb = boxOf(o.shape); } catch { continue; }
    if (!bboxOverlap(bb, seg)) continue;
    const covered = offs.map(([u, v]) => {
      const start = V.add(V.add(a0, V.mul(fr[0], u)), V.mul(fr[1], v));
      let spans = [];
      try { spans = lineSpans(o.shape, start, down, L); } catch { spans = []; }
      return spans.reduce((acc, [s0, s1]) => acc + (s1 - s0), 0);
    });
    const axisLen = covered[0];
    const thread = Math.min(...covered.slice(1));
    if (axisLen > 1e-4 || thread > 1e-4) bodies.push({ id, axis: r6(axisLen), thread: r6(thread), ...(isNut ? { nut: true } : {}) });
  }
  return { d, L, tpi: t.tpi || null, bodies };
}

/**
 * The screws in their tapped (or tap-size) holes: "screw|body" pairs whose overlap is the thread's engagement, not an
 * interference (FAB CHECK gets them from analyzeBodies; the crash check works them out once, at its first place).
 */
export function engagedPairs(state, ids) {
  const list = ids && ids.length ? ids : [...state.bodies.keys()];
  const out = [];
  for (const id of list) {
    const rec = state.body(id);
    if (rec?.kind !== 'part' || !THREADED.has(rec.meta?.part?.family) || rec.meta.part.role !== 'part') continue;
    const axis = partAxis(rec);
    if (!axis) continue;
    let probe = null;
    try { probe = probeScrew(state, rec, axis, list); } catch (e) { if (isFatal(e)) throw e; probe = null; }
    for (const x of probe?.bodies || []) out.push(`${id}|${x.id}`);
  }
  return out;
}

// ------------------------------------------------------------------ all bodies
export function analyzeBodies(state, ids) {
  const list = ids && ids.length ? ids : [...state.bodies.keys()];
  const out = [];
  for (const id of list) {
    const rec = state.body(id);
    if (!rec) continue;
    let bbox = null;
    try { bbox = boxOf(rec.shape); } catch { bbox = null; }
    const base = { id, bbox, name: rec.nameHint || null };
    if (rec.kind === 'sheet' && rec.meta?.sheet?.T > 0) { out.push({ ...base, ...sheetRecord(rec) }); continue; }
    if (rec.kind === 'part' && rec.meta?.part) {
      const axis = partAxis(rec);
      const r = { ...base, kind: 'part', part: rec.meta.part, axis, stack: stackOf(id) };
      if (axis && THREADED.has(rec.meta.part.family) && rec.meta.part.role === 'part') r.probe = probeScrew(state, rec, axis, list);
      out.push(r);
      continue;
    }
    if (rec.kind === 'duct') { out.push({ ...base, kind: 'duct' }); continue; }
    if (rec.kind === 'frame' && rec.member) { out.push({ ...base, kind: 'frame' }); continue; }
    out.push({ ...base, ...plateRecord(rec), framePlate: rec.kind === 'frame' });
  }
  return out;
}

// ------------------------------------------------------------------ interference
/** Pairs that overlap on purpose: one fastener stack, a screw and the nut on it, a screw and its tapped hole, a
 * McMaster-Carr part in a hole (or on one axis with other hardware). */
function expected(a, b, engaged) {
  const pa = a.meta?.part, pb = b.meta?.part;
  if (pa && pb && stackOf(a.id) === stackOf(b.id)) return true;
  const threadKey = (p) => threadBase(p.size);
  if (pa && pb) {
    const nut = (p) => p.family === 'hex_nut' || p.family === 'heavy_hex_nut';
    if ((THREADED.has(pa.family) && nut(pb) && threadKey(pa) === threadKey(pb)) || (THREADED.has(pb.family) && nut(pa) && threadKey(pa) === threadKey(pb))) return true;
  }
  // a McMaster-Carr part is drawn as the catalog draws it (threads at full size, a press-fit pin): in a hole it fills
  // the hole (drawn at drill size); on one axis with other hardware it is a nut on its screw
  if (pa?.family === 'mcmaster' || pb?.family === 'mcmaster') {
    if (pa && pb && sameAxis(a, b) && !(screwLike(pa) && screwLike(pb))) return true;
    // in a hole of a plate, a block, a disc, a motor, a rivet nut or a standoff (another screw on its axis is solid
    // there: not a hole)
    if (pa?.family === 'mcmaster' && inHoleOf(a, b)) return true;
    if (pb?.family === 'mcmaster' && inHoleOf(b, a)) return true;
  }
  // sheet metal screws and tek screws make their own hole; rivets fill theirs
  if (pa && SELF_THREADING.has(pa.family) && !pb) return true;
  if (pb && SELF_THREADING.has(pb.family) && !pa) return true;
  if (engaged.has(`${a.id}|${b.id}`) || engaged.has(`${b.id}|${a.id}`)) return true;
  return false;
}

/** A screw, bolt, pin or rivet: solid where another screw would go (two of them in one hole is a mistake). */
const screwLike = (p) => (p.family === 'mcmaster' ? p.form === 'round' && !!p.solid : THREADED.has(p.family) || SELF_THREADING.has(p.family) || p.family === 'blind_rivet');

/** Two parts on one axis (a nut on its screw, a washer under a head). */
function sameAxis(a, b) {
  const A = partAxis(a), B = partAxis(b);
  if (!A || !B || Math.abs(V.dot(A.z, B.z)) < 0.9999) return false;
  const d = V.sub(B.o, A.o);
  return V.len(V.sub(d, V.mul(A.z, V.dot(d, A.z)))) < 0.01;
}

const holeCache = new WeakMap(); // part shape -> WeakMap(body shape -> its axis is clear of the body)
/**
 * A round McMaster-Carr part in a hole of the body: along its axis, over its length either way from its seat, it
 * meets no material of that body (a screw in a tapped hole drawn at drill size; not a screw driven into solid steel).
 */
function inHoleOf(part, body) {
  const p = part.meta.part;
  const ax = partAxis(part);
  if (p.form !== 'round' || !ax || !(p.length > 0)) return false;
  let m = holeCache.get(part.shape);
  if (!m) { m = new WeakMap(); holeCache.set(part.shape, m); }
  if (m.has(body.shape)) return m.get(body.shape);
  let clear = false;
  try {
    // only where the part is: from its top (local z hi) down to its bottom (local z lo) along its axis; and the body
    // must be round it there (a hole's wall), not just beside it (two parts whose axes are apart)
    const [lo, hi] = p.zr || [-p.length, p.length];
    const start = V.add(ax.o, V.mul(ax.z, hi - 0.002));
    clear = lineSpans(body.shape, start, V.mul(ax.z, -1), Math.max(0, hi - lo - 0.004)).length === 0 && surrounds(body, part, ax, lo, hi);
  } catch { clear = false; }
  m.set(body.shape, clear);
  return clear;
}

/**
 * The body is round the part's axis somewhere along the part: at one of five stations, of eight rays across the axis,
 * six or more meet its material within 1.5 x the part's radius (+ 0.03): a hole's wall. A body that does not reach
 * the part along its axis can only touch it.
 */
function surrounds(body, part, ax, lo, hi) {
  const p = part.meta.part;
  let rp = p.dia > 0 ? p.dia / 2 : 0;
  if (!(rp > 0)) { const pb = boxOf(part.shape); rp = 0.5 * Math.max(pb.max[0] - pb.min[0], pb.max[1] - pb.min[1], pb.max[2] - pb.min[2]); }
  const bb = boxOf(body.shape);
  let s0 = Infinity, s1 = -Infinity;
  for (const x of [bb.min[0], bb.max[0]]) for (const y of [bb.min[1], bb.max[1]]) for (const z of [bb.min[2], bb.max[2]]) {
    const s = V.dot(V.sub([x, y, z], ax.o), ax.z);
    s0 = Math.min(s0, s); s1 = Math.max(s1, s);
  }
  const a = Math.max(lo, s0), b = Math.min(hi, s1);
  if (!(b > a + 1e-6)) return true;
  const u = V.norm(Math.abs(ax.z[0]) < 0.9 ? V.cross(ax.z, [1, 0, 0]) : V.cross(ax.z, [0, 1, 0])), v = V.cross(ax.z, u);
  const dirs = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => { const t = (k * Math.PI) / 4; return V.add(V.mul(u, Math.cos(t)), V.mul(v, Math.sin(t))); });
  const reach = 1.5 * rp + 0.03;
  for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const c = V.add(ax.o, V.mul(ax.z, a + f * (b - a)));
    let n = 0;
    for (const d of dirs) {
      let hit = false;
      try { hit = lineSpans(body.shape, c, d, reach).length > 0; } catch { hit = false; }
      if (hit) n++;
    }
    if (n >= 6) return true;
  }
  return false;
}

function overlap(a, b) {
  let m = pairCache.get(a.shape);
  if (!m) { m = new WeakMap(); pairCache.set(a.shape, m); }
  let r = m.get(b.shape);
  if (r) return r;
  r = { volume: 0, at: null };
  try {
    const com = commonOf(a.shape, b.shape);
    if (com) {
      const v = volumeOf(com);
      if (v > 0) {
        let at = null;
        try { const p = R.measureShapeVolumeProperties(com); at = p.centerOfMass; p.delete?.(); } catch (e) { if (isFatal(e)) throw e; at = null; }
        r = { volume: v, at };
      }
      com.delete?.();
    } else r = { volume: 0, at: null, failed: true };
  } catch (e) {
    // the engine stopped part way (out of stack or memory): no answer from it can be trusted any more
    if (isFatal(e)) throw e;
    r = { volume: 0, at: null, failed: true };
  }
  m.set(b.shape, r);
  return r;
}

/**
 * Exact overlaps between the bodies, in a stable order of candidate pairs (boxes that touch), processing from pair
 * `from` until `budgetMs` is spent. engaged = ["screwId|bodyId"] pairs that are a screw in its tapped hole.
 */
export function interference(state, ids, { from = 0, budgetMs = 150, engaged = [], minVolume = 1e-6 } = {}) {
  const recs = (ids && ids.length ? ids : [...state.bodies.keys()]).map((id) => state.body(id)).filter(Boolean);
  const boxes = recs.map((r) => { try { return boxOf(r.shape); } catch { return null; } });
  const eng = new Set(engaged);
  const pairs = [];
  for (let i = 0; i < recs.length; i++) {
    if (!boxes[i]) continue;
    for (let j = i + 1; j < recs.length; j++) {
      if (!boxes[j] || !bboxOverlap(boxes[i], boxes[j], 1e-6)) continue;
      if (expected(recs[i], recs[j], eng)) continue;
      pairs.push([i, j]);
    }
  }
  const t0 = Date.now();
  const hits = [];
  let k = Math.max(0, from | 0);
  for (; k < pairs.length; k++) {
    if (k > from && Date.now() - t0 > budgetMs) break;
    const [i, j] = pairs[k];
    const r = overlap(recs[i], recs[j]);
    if (r.volume > minVolume) hits.push({ a: recs[i].id, b: recs[j].id, volume: r.volume, at: r.at });
  }
  return { pairs: pairs.length, next: k, hits };
}

// ------------------------------------------------------------------ crash check (a motion study run through)
let failPair = null; // tests: the next exact overlap of this "a|b" pair stops the engine the way running out of stack does
export const __failPairForTests = (key) => { failPair = key || null; };
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Where a body is: the shape it was moved from and the move (a body that only moved keeps that link). */
const placeOf = (rec) => (rec.xform && rec.xform.shape === rec.shape && rec.xform.base && rec.xform.m
  ? { base: rec.xform.base, m: rec.xform.m } : { base: rec.shape, m: IDENT });

/** Inverse of a rigid move (rotation + translation, column-major 4x4). */
function invRigid(m) {
  const r = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const t = [m[12], m[13], m[14]];
  // transpose of the rotation; -R^T t
  return [
    r[0], r[3], r[6], 0,
    r[1], r[4], r[7], 0,
    r[2], r[5], r[8], 0,
    -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]), -(r[3] * t[0] + r[4] * t[1] + r[5] * t[2]), -(r[6] * t[0] + r[7] * t[1] + r[8] * t[2]), 1,
  ];
}

function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}

/** The move that took a body from its first place to now (null when its shape changed: not a plain move). */
function moveSinceFirst(first, now) {
  if (!first || first.base !== now.base) return null;
  return mul(now.m, invRigid(first.m));
}

const sameMove = (a, b) => !!a && !!b && a.every((v, i) => Math.abs(v - b[i]) <= (i >= 12 ? 1e-6 : 1e-9));
const isStill = (d) => !!d && sameMove(d, IDENT);

/**
 * One place of a motion study for the crash check. `run` keeps what the first place found (each body's place and the
 * overlaps there): two bodies that sit the same way to each other as at the first place overlap exactly as much as
 * they did there, so only the pairs that moved against each other (or a body whose shape changed) are worked out
 * again, by boxes and then exactly. Returns every pair overlapping more than minVolume here ({a, b, volume, at,
 * moving}: moving = not as at the first place), the pairs that moved against each other at this place for the first
 * time (moved: ["a|b"]), the bodies away from their first place (movers) and how many pairs were worked out exactly.
 * risky: pairs that moved against each other since the place before by more than half the thinner one's thickness
 * while their boxes swept over each other ({a, b, step, thin}): a thin part could have passed through between the two
 * places, so the check looks in between (sub: a place in between, which leaves the place before as it was).
 */
/** How far apart two boxes are (0 when they touch or overlap). */
const boxGap = (a, b) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k])));

const gapCache = new WeakMap(); // shape -> WeakMap(shape -> {d, p1, p2})
/** The closest two points of two shapes and their distance (BRepExtrema), cached per pair of shapes. */
function gapOf(a, b) {
  let m = gapCache.get(a.shape);
  if (!m) { m = new WeakMap(); gapCache.set(a.shape, m); }
  let r = m.get(b.shape);
  if (r) return r;
  const oc = R.getOC();
  const ext = new oc.BRepExtrema_DistShapeShape(a.shape.wrapped, b.shape.wrapped);
  try {
    if (!ext.IsDone() || ext.NbSolution() < 1) r = { d: Infinity, p1: null, p2: null };
    else {
      const p1 = ext.PointOnShape1(1), p2 = ext.PointOnShape2(1);
      r = { d: ext.Value(), p1: [p1.X(), p1.Y(), p1.Z()].map(r6), p2: [p2.X(), p2.Y(), p2.Z()].map(r6) };
      p1.delete?.(); p2.delete?.();
    }
  } finally { ext.delete(); }
  m.set(b.shape, r);
  return r;
}

export function crashSample(state, ids, run, { minVolume = 1e-4, engaged = [], sub = false, skip = [], clearance = 0 } = {}) {
  const recs = (ids && ids.length ? ids : [...state.bodies.keys()]).map((id) => state.body(id)).filter(Boolean);
  const skipped = new Set(skip); // "a|b" pairs the engine could not work out before (it stopped on them): left out
  const first = !run.places;
  // a screw in its tapped hole overlaps by its thread: not a crash, and not an overlap to report (FAB CHECK's job)
  if (first) { run.places = new Map(); run.atFirst = new Map(); run.nearFirst = new Map(); run.moved = new Set(); run.engaged = new Set([...engaged, ...engagedPairs(state, ids)]); }
  const eng = run.engaged || new Set(engaged);
  const places = recs.map(placeOf);
  if (first) recs.forEach((r, i) => run.places.set(r.id, places[i]));
  const moves = recs.map((r, i) => (first ? IDENT : moveSinceFirst(run.places.get(r.id), places[i])));
  const hits = [];
  const near = [];   // pairs closer than the clearance asked (not overlapping): {a, b, d, p1, p2, moving}
  const newlyMoved = [];
  let checked = 0;
  // the clearance: how close two parts come (a pair inside its fasteners' stack, or a screw in its tapped hole, is not
  // asked); a pair whose boxes are further apart than the clearance is not worked out
  const gap = (a, b) => {
    if (!(clearance > 0) || expected(a, b, eng)) return null;
    if (boxGap(boxOf(a.shape), boxOf(b.shape)) > clearance) return null;
    try { const g = gapOf(a, b); return g.d <= clearance ? g : null; } catch (e) { if (isFatal(e)) throw e; return null; }
  };
  const exact = (a, b) => {
    if (!bboxOverlap(boxOf(a.shape), boxOf(b.shape), 1e-6) || expected(a, b, eng)) return { volume: 0, at: null };
    checked++;
    try {
      if (failPair && (failPair === `${a.id}|${b.id}` || failPair === `${b.id}|${a.id}`)) { failPair = null; throw new RangeError('Maximum call stack size exceeded (a test)'); }
      return overlap(a, b);
    } catch (e) { if (e && typeof e === 'object') e.pair = [a.id, b.id]; throw e; }
  };
  for (let i = 0; i < recs.length; i++) {
    for (let j = i + 1; j < recs.length; j++) {
      const a = recs[i], b = recs[j];
      const key = `${a.id}|${b.id}`;
      if (skipped.has(key)) continue;
      let r, moving = false;
      if (first) {
        r = exact(a, b);
        run.atFirst.set(key, r);
      } else if (sameMove(moves[i], moves[j])) {
        r = run.atFirst.get(key) || exact(a, b); // as at the first place (a body new since then is worked out)
      } else {
        moving = true;
        if (!run.moved.has(key)) { run.moved.add(key); newlyMoved.push(key); }
        r = exact(a, b);
      }
      if (r.volume > minVolume) hits.push({ a: a.id, b: b.id, volume: r.volume, at: r.at, moving });
      else if (clearance > 0) {
        // as at the first place when the two kept their places to each other
        let g;
        if (first) { g = gap(a, b); run.nearFirst.set(key, g); } else if (!moving) g = run.nearFirst.has(key) ? run.nearFirst.get(key) : gap(a, b);
        else g = gap(a, b);
        if (g) near.push({ a: a.id, b: b.id, d: r6(g.d), p1: g.p1, p2: g.p2, moving });
      }
    }
  }
  const movers = first ? [] : recs.filter((r, i) => !isStill(moves[i])).map((r) => r.id);
  // what moved against what since the place before, far enough to pass through it unseen
  const risky = [];
  const boxes = recs.map((r) => { try { return boxOf(r.shape); } catch { return null; } });
  if (!first && !sub && run.prev) {
    const hit = new Set(hits.map((x) => `${x.a}|${x.b}`));
    for (let i = 0; i < recs.length; i++) {
      const pa = run.prev.get(recs[i].id);
      if (!pa || !moves[i] || !pa.m || !boxes[i]) continue;
      const stepA = mul(moves[i], invRigid(pa.m));                       // a's move since the place before
      for (let j = 0; j < recs.length; j++) {
        if (j === i) continue;
        const pb = run.prev.get(recs[j].id);
        if (!pb || !moves[j] || !pb.m || !boxes[j]) continue;
        const key = i < j ? `${recs[i].id}|${recs[j].id}` : `${recs[j].id}|${recs[i].id}`;
        if (hit.has(key) || (j < i && risky.some((x) => x.key === key))) continue;
        const stepB = mul(moves[j], invRigid(pb.m));
        const rel = mul(invRigid(stepB), stepA);                          // a's move as seen from b
        if (isStill(rel)) continue;
        // the boxes swept over each other between the two places
        const sa = unionBox(pa.box, boxes[i]), sb = unionBox(pb.box, boxes[j]);
        if (!bboxOverlap(sa, sb, 1e-6)) continue;
        let step = 0;
        for (const c of corners(pa.box)) step = Math.max(step, dist(apply(rel, c), c));
        const thin = Math.min(minSide(boxes[i]), minSide(boxes[j]));
        if (step > 0.5 * thin) risky.push({ key, a: recs[i].id, b: recs[j].id, step, thin });
      }
    }
  }
  if (!sub) {
    run.prev = new Map();
    recs.forEach((r, i) => run.prev.set(r.id, { m: moves[i], box: boxes[i] }));
  }
  return { hits, near, moved: newlyMoved, movers, checked, bodies: recs.length, risky: risky.map(({ key, ...x }) => x) };
}

const unionBox = (a, b) => ({ min: a.min.map((v, k) => Math.min(v, b.min[k])), max: a.max.map((v, k) => Math.max(v, b.max[k])) });
const minSide = (b) => Math.min(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
const corners = (b) => {
  const out = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) out.push([x, y, z]);
  return out;
};
const apply = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
