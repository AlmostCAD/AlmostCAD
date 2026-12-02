// OpenCascade (via replicad) initialisation and geometry helpers used by the worker's feature builders.
import opencascade from 'replicad-opencascadejs';
import * as R from 'replicad';
import { installNaming, nameCopy } from './history.js';

export { R };
export let OC = null;

/**
 * Shapes a cache keeps between rebuilds (a library part's base, a STEP file read once): never freed with the model
 * states that used them (engine.js dropStates).
 */
export const keepShapes = new WeakSet();

/** The geometry engine's WASM heap in bytes (it grows, it never shrinks). */
export const heapBytes = () => OC?.wasmMemory?.buffer?.byteLength ?? 0;

/**
 * An error the geometry engine cannot carry on after: the stack ran out inside it, or a WebAssembly trap or abort (out
 * of memory). OpenCascade was stopped part way through, so its state may be half changed: nothing more is asked of it,
 * and the app starts a new one (worker.js, KernelClient).
 */
export function isFatal(e) {
  if (!e || typeof e !== 'object') return false;
  if (e instanceof RangeError && /call stack/i.test(e.message || '')) return true;
  return typeof WebAssembly !== 'undefined' && e instanceof WebAssembly.RuntimeError;
}

/**
 * A body OpenCascade can go on with. A fuse can leave a cylinder touching a flat face of its own body along a line (a post tangent to a
 * bed's face and cut by the wall beside it): the cylinder face then carries the contact line as an open INTERNAL wire, BRepCheck calls the
 * face invalid, and from there the hidden-line projection (HLRBRep_Algo.Update) and the STEP writer run into a null function pointer — a
 * WebAssembly trap, the engine stops — and the next boolean on the body returns a null shape. Returns a deep copy of an invalid shape with
 * its internal edges taken off (RemoveInternals works in place, hence the copy) when that makes it valid; null when the shape is valid or
 * cleaning does not help (use it as it is). A trap inside is rethrown (the engine stopped), any other failure gives null.
 */
export function cleanedCopy(shape) {
  const oc = R.getOC();
  const valid = (s) => isValidShape(s);
  let copy = null;
  try {
    if (valid(shape)) return null;
    copy = transformShape(shape, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    oc.BRepTools.RemoveInternals(copy.wrapped, true);
    if (valid(copy)) { const out = copy; copy = null; return out; }
  } catch (e) {
    if (isFatal(e)) throw e;
  }
  copy?.delete?.();
  return null;
}

/**
 * (0.113.0 round 1) A solid whose faces the kernel's check finds loosely joined (a shell of a filleted box: its wall
 * faces' edges not quite on their curves) put right by the kernel's own solid fixer: the fixed copy when it passes the
 * check and holds the same volume, else null. Its faces keep their names (by place).
 */
export function fixedSolid(shape) {
  const oc = R.getOC();
  try {
    const solids = shape.solids || [];
    if (!solids.length) return null;
    const fixed = solids.map((so) => {
      const fx = new oc.ShapeFix_Solid(so.wrapped);
      try { fx.Perform(); return R.cast(fx.Solid()); } finally { fx.delete(); }
    });
    const out = fixed.length === 1 ? fixed[0] : R.compoundShapes(fixed);
    const v0 = volumeOf(shape), v1 = volumeOf(out);
    if (!isValidShape(out) || !(Math.abs(v1 - v0) <= 1e-6 * Math.max(1, Math.abs(v0)))) return null;
    nameCopy(out, shape);
    return out;
  } catch (e) {
    if (isFatal(e)) throw e;
    return null;
  }
}

/**
 * The kernel's own check of a shape (BRepCheck: closed shells, wires that close, edges on their faces; `geom` adds
 * the geometric controls - curves on their surfaces, tolerances - which cost more). The validity gate (engine.js
 * evalOne) asks it of every body a feature made or changed, so a bad body is repaired or told at once instead of
 * stopping a later projection or STEP export. Only the kernel knows its own validity: another kernel behind this
 * interface answers the same question its own way.
 */
export function isValidShape(shape, { geom = false } = {}) {
  const oc = R.getOC();
  const a = new oc.BRepCheck_Analyzer(shape.wrapped, geom, false);
  try { return a.IsValid(); } finally { a.delete(); }
}

/** How many bodies the validity gate checked, repaired and found bad (stats). */
export const gateStats = { checked: 0, repaired: 0, bad: 0, ms: 0 };

/**
 * A feature's error text with OpenCascade's reason: an error of JDcad's own keeps its message; an exception OpenCascade threw
 * (C++: StdFail_NotDone "BRep_API: command not done" ...) is code, not words for the user, so only the console gets it.
 */
export function withReason(text, e) {
  if (typeof WebAssembly !== 'undefined' && WebAssembly.Exception && e instanceof WebAssembly.Exception) {
    try { console.warn('[occ]', text, R.getOC().getExceptionMessage(e)); } catch { /* no message */ }
    return text;
  }
  const r = e?.message || String(e ?? '');
  return r ? `${text}: ${r}` : text;
}

/** How many commons were worked out and how long they took (stats). */
export const opStats = { common: 0, commonMs: 0 };

/**
 * The common (overlap) of two shapes, or null when it cannot be worked out. The builder (all the boolean's working
 * data) and the handle Shape() hands over are freed at once: replicad's intersect leaves them to the garbage collector,
 * which a crash check's thousands of pairs outran by gigabytes. OCCT itself still keeps about a third of a megabyte of
 * every common or fuse for good (a distance test first would cost more time than it saves): KERNEL_HEAP_LIMIT.
 */
export function commonOf(a, b) {
  const oc = R.getOC();
  const t0 = performance.now();
  const bld = new oc.BRepAlgoAPI_Common(a.wrapped, b.wrapped);
  opStats.common++;
  try {
    bld.Build();
    if (!bld.IsDone()) return null;
    bld.SimplifyResult(true, true, 1e-3);
    const raw = bld.Shape();
    const out = R.cast(raw);
    raw.delete(); // cast took its own handle
    return out;
  } finally {
    bld.delete();
    opStats.commonMs += performance.now() - t0;
  }
}

export async function initOCC(wasmUrl) {
  if (OC) return OC;
  OC = await opencascade({ locateFile: () => wasmUrl });
  R.setOC(OC);
  // (0.103.0) replicad's booleans made the same way, but telling the step's journal which face came from which
  installNaming(R);
  return OC;
}

// ------------------------------------------------------------------ small vector math (arrays)
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};

/** Standard origin plane frames (Z-up world). */
export const ORIGIN_FRAMES = {
  XY: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] },
  XZ: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] },
  YZ: { o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] },
};

/** A shape moved by a rigid 4x4 transform (column-major, like three.js / xform.js); a new shape. */
export function transformShape(shape, m) {
  const oc = R.getOC();
  const tr = new oc.gp_Trsf();
  tr.SetValues(m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14]);
  const b = new oc.BRepBuilderAPI_Transform(shape.wrapped, tr, true, false);
  // cast takes its own handle on the result: the one Shape() handed over (and the builder) would keep the moved copy's
  // geometry alive until the garbage collector ran, which in the worker can be gigabytes later
  const raw = b.Shape();
  const out = R.cast(raw);
  raw.delete(); b.delete(); tr.delete();
  // (0.103.0) a moved copy: its faces keep their names, by place
  nameCopy(out, shape);
  return out;
}

/** Sketch-plane local 2D point -> world 3D. */
export function P(frame, uv) {
  return [
    frame.o[0] + frame.x[0] * uv[0] + frame.y[0] * uv[1],
    frame.o[1] + frame.x[1] * uv[0] + frame.y[1] * uv[1],
    frame.o[2] + frame.x[2] * uv[0] + frame.y[2] * uv[1],
  ];
}
/** World 3D -> sketch 2D (orthogonal projection). */
export function toUV(frame, p) {
  const d = V.sub(p, frame.o);
  return [V.dot(d, frame.x), V.dot(d, frame.y)];
}
/** Offset a frame along its normal. */
export function offsetFrame(frame, d) {
  return { ...frame, o: V.add(frame.o, V.mul(frame.n, d)) };
}
/** Frame from origin + normal, choosing x along a world axis. */
export function frameFromNormal(o, n) {
  n = V.norm(n);
  const cand = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let x = null;
  for (const c of cand) {
    const proj = V.sub(c, V.mul(n, V.dot(c, n)));
    if (V.len(proj) > 0.3) { x = V.norm(proj); break; }
  }
  const y = V.cross(n, x);
  return { o, x, y, n };
}

export const vec = (a) => new R.Vector(a);

// ------------------------------------------------------------------ 2D loops -> OCCT wires/faces
/** Segment start/end/mid in 2D for the shared Loop format. */
function segPts(seg) {
  if (seg.type === 'line') return { s: seg.a, e: seg.b, m: [(seg.a[0] + seg.b[0]) / 2, (seg.a[1] + seg.b[1]) / 2] };
  const sweep = arcSweepDir(seg);
  const am = seg.a0 + sweep / 2;
  const pt = (a) => [seg.c[0] + seg.r * Math.cos(a), seg.c[1] + seg.r * Math.sin(a)];
  return { s: pt(seg.a0), e: pt(seg.a0 + sweep), m: pt(am) };
}
/** Signed sweep from a0 following ccw flag to a1, magnitude in (0, 2π]. */
export function arcSweepDir(seg) {
  const TAU = Math.PI * 2;
  let d = seg.a1 - seg.a0;
  if (seg.ccw !== false) { while (d <= 1e-12) d += TAU; while (d > TAU + 1e-12) d -= TAU; }
  else { while (d >= -1e-12) d -= TAU; while (d < -TAU - 1e-12) d += TAU; }
  return d;
}

/** Build an OCCT wire from a 2D loop on a frame. */
export function loopToWire(loop, frame) {
  // a loop made only of co-circular arcs that close the circle -> one circular edge (clean topology)
  if (loop.length && loop.every((g) => g.type === 'arc')) {
    const c0 = loop[0].c, r0 = loop[0].r;
    const same = loop.every((g) => Math.hypot(g.c[0] - c0[0], g.c[1] - c0[1]) < 1e-9 && Math.abs(g.r - r0) < 1e-9);
    const total = loop.reduce((acc, g) => acc + Math.abs(arcSweepDir(g)), 0);
    if (same && Math.abs(total - Math.PI * 2) < 1e-6) return R.assembleWire([R.makeCircle(r0, P(frame, c0), frame.n)]);
  }
  const edges = [];
  // (0.113.0) a run of smooth line pieces from one sketch curve (an ellipse, a conic, a control point spline, a letter's
  // curve: profiles.js marks them) is one smooth edge through their points
  if (loop.some((g) => g.smooth)) return R.assembleWire(smoothLoopEdges(loop, frame));
  for (const seg of loop) {
    if (seg.type === 'polyline') {
      for (let i = 0; i + 1 < seg.pts.length; i++) {
        const a = P(frame, seg.pts[i]), b = P(frame, seg.pts[i + 1]);
        if (V.dist(a, b) > 1e-9) edges.push(R.makeLine(a, b));
      }
      continue;
    }
    const { s, e, m } = segPts(seg);
    const S = P(frame, s), E = P(frame, e), M = P(frame, m);
    if (seg.type === 'line') {
      if (V.dist(S, E) < 1e-9) continue;
      edges.push(R.makeLine(S, E));
    } else if (seg.type === 'arc') {
      const sweep = Math.abs(arcSweepDir(seg));
      if (seg.r < 1e-9 || sweep < 1e-9) continue;
      if (sweep > Math.PI * 2 - 1e-7) {
        edges.push(R.makeCircle(seg.r, P(frame, seg.c), frame.n));
      } else {
        edges.push(R.makeThreePointArc(S, M, E));
      }
    }
  }
  if (!edges.length) throw new Error('Empty profile');
  return R.assembleWire(edges);
}

/**
 * (0.113.0) The edges of a loop that holds smooth runs: each run of `smooth` line pieces from one source (consecutive,
 * the loop's end joined to its start) becomes one B-spline edge through its points; a run that is the whole loop is
 * made of two halves (a closed run would have no ends to meet the wire). Other pieces stay what loopToWire makes them.
 */
export function smoothRuns(loop) {
  const same = (a, b) => a.smooth && b.smooth && a.src === b.src;
  const n = loop.length;
  let start = 0;
  if (n && loop.every((g) => same(g, loop[0]))) {
    const half = Math.ceil(n / 2);
    return [{ run: loop.slice(0, half) }, { run: loop.slice(half) }].filter((r) => r.run.length);
  }
  while (start < n && same(loop[(start - 1 + n) % n], loop[start])) start++;
  const out = [];
  for (let k = 0; k < n; k++) {
    const g = loop[(start + k) % n];
    const last = out[out.length - 1];
    if (g.smooth && last?.run && same(last.run[last.run.length - 1], g)) last.run.push(g);
    else out.push(g.smooth ? { run: [g] } : { seg: g });
  }
  return out;
}
function smoothLoopEdges(loop, frame) {
  const edges = [];
  for (const it of smoothRuns(loop)) {
    if (it.seg) {
      const seg = it.seg;
      const { s, e, m } = segPts(seg);
      const S = P(frame, s), E = P(frame, e);
      if (seg.type === 'line') { if (V.dist(S, E) >= 1e-9) edges.push(R.makeLine(S, E)); continue; }
      const sweep = Math.abs(arcSweepDir(seg));
      if (seg.r < 1e-9 || sweep < 1e-9) continue;
      edges.push(sweep > Math.PI * 2 - 1e-7 ? R.makeCircle(seg.r, P(frame, seg.c), frame.n) : R.makeThreePointArc(S, P(frame, m), E));
      continue;
    }
    const pts = [it.run[0].a, ...it.run.map((g) => g.b)].map((q) => P(frame, q));
    const clean = pts.filter((q, i) => i === 0 || V.dist(q, pts[i - 1]) > 1e-9);
    if (clean.length < 2) continue;
    if (clean.length === 2) { edges.push(R.makeLine(clean[0], clean[1])); continue; }
    edges.push(R.makeBSplineApproximation(clean, { tolerance: 1e-6, degMin: 2, degMax: 3 }));
  }
  if (!edges.length) throw new Error('Empty profile');
  return edges;
}

/** Planar face from a region {outer, holes} on a frame. */
export function regionToFace(region, frame) {
  const outer = loopToWire(region.outer, frame);
  const face = R.makeFace(outer);
  const holes = (region.holes || []).map((h) => loopToWire(h, frame));
  if (!holes.length) return face;
  // ShapeFix_Face.FixOrientation makes inner wires run opposite to the outer one (real holes)
  return R.addHolesInFace(face, holes);
}

// ------------------------------------------------------------------ shapes
/** Solids contained in a shape (compound-safe). */
export function solidsOf(shape) {
  if (!shape) return [];
  try { return shape.solids; } catch { return []; }
}

/** Fuse a list of shapes (non-destructive). */
export function fuseAll(shapes) {
  let acc = null;
  for (const s of shapes) acc = acc ? acc.fuse(s) : s;
  return acc;
}

export function bboxOf(shape) {
  const bb = shape.boundingBox;
  const b = bb.bounds;
  bb.delete?.();
  return { min: b[0], max: b[1] };
}
export function bboxUnion(a, b) {
  if (!a) return b; if (!b) return a;
  return { min: [0, 1, 2].map((i) => Math.min(a.min[i], b.min[i])), max: [0, 1, 2].map((i) => Math.max(a.max[i], b.max[i])) };
}
export const bboxDiag = (b) => (b ? V.dist(b.min, b.max) : 1);
export function bboxOverlap(a, b, tol = 1e-6) {
  for (let i = 0; i < 3; i++) if (a.max[i] < b.min[i] - tol || b.max[i] < a.min[i] - tol) return false;
  return true;
}

export function volumeOf(shape) {
  try {
    const p = R.measureShapeVolumeProperties(shape);
    const v = p.volume;
    p.delete?.();
    return v;
  } catch { return 0; }
}
export function massProps(shape) {
  const p = R.measureShapeVolumeProperties(shape);
  const out = { volume: p.volume, center: p.centerOfMass };
  p.delete?.();
  return out;
}
export function areaOf(face) {
  try {
    const p = R.measureShapeSurfaceProperties(face);
    const a = p.area;
    p.delete?.();
    return a;
  } catch { return 0; }
}

/** Translate (clones first: replicad transforms consume their input). The copy's faces keep their names, by place. */
const copied = (out, s, prefix) => { nameCopy(out, s, prefix); return out; };
export const translated = (s, v, prefix = null) => copied(s.clone().translate(v[0], v[1], v[2]), s, prefix);
export const rotated = (s, angDeg, origin, dir, prefix = null) => copied(s.clone().rotate(angDeg, origin, dir), s, prefix);
export const mirrored = (s, normal, origin, prefix = null) => copied(s.clone().mirror(normal, origin), s, prefix);

/** Split a shape into its solids and return non-empty ones. */
export function explodeSolids(shape) {
  const s = solidsOf(shape);
  return s.filter((x) => volumeOf(x) > 1e-12);
}

/** Make a compound from shapes without consuming them. */
export function compound(shapes) {
  return R.compoundShapes(shapes.map((s) => s.clone()));
}
