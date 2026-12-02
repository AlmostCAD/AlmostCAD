// Topological references ("naming"): geometric signatures for faces/edges/vertices so a feature can
// find "the same" face or edge again after upstream changes regenerate the B-rep.
// Signatures are plain JSON stored in the document. Matching picks the most similar candidate.

const v3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};
export { v3 };

const r6 = (x) => Math.round(x * 1e6) / 1e6;
const r6v = (a) => a.map(r6);

/**
 * A signature moved by the 4x4 matrix M (column-major): its points moved, its directions turned. Where a face or edge
 * of a part is after the part is moved (a machine axis, a component move). A sphere's axis is a fixed placeholder and
 * stays as it is.
 */
export function transformSig(sig, M) {
  if (!sig || !M) return sig;
  const pt = (p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
  const dir = (d) => [M[0] * d[0] + M[4] * d[1] + M[8] * d[2], M[1] * d[0] + M[5] * d[1] + M[9] * d[2], M[2] * d[0] + M[6] * d[1] + M[10] * d[2]];
  const out = { ...sig };
  for (const k of ['c', 'ap', 's', 'e', 'm', 'cc']) if (Array.isArray(sig[k])) out[k] = pt(sig[k]);
  for (const k of ['n', 'd']) if (Array.isArray(sig[k])) out[k] = dir(sig[k]);
  if (Array.isArray(sig.ax) && sig.t !== 'SPHERE') out.ax = dir(sig.ax);
  if (Array.isArray(sig.f)) out.f = sig.f.map((b) => (b && Array.isArray(b.n) ? { ...b, n: dir(b.n) } : b));
  return out;
}

/** Signature of an OCCT face (replicad Face). */
export function faceSignature(face, measureArea) {
  const type = face.geomType;
  const c = face.center;
  const center = [c.x, c.y, c.z];
  c.delete?.();
  let normal = null;
  try {
    const n = face.normalAt();
    normal = [n.x, n.y, n.z];
    n.delete?.();
  } catch { /* non-planar or degenerate */ }
  let area = 0;
  try { area = measureArea(face); } catch { /* ignore */ }
  const sig = { t: type, c: r6v(center), a: r6(area) };
  // a unit normal: OCCT gives curved faces an unnormalised one (a cylinder's is as long as its radius)
  if (normal && v3.len(normal) > 1e-12) sig.n = r6v(v3.norm(normal));
  const ax = surfaceAxis(face);
  if (ax) { sig.ax = r6v(ax.dir); sig.ap = r6v(ax.loc); if (ax.r !== undefined) sig.r = r6(ax.r); }
  return sig;
}

/** Axis/radius of cylindrical/conical/spherical faces via the OCCT adaptor. */
function surfaceAxis(face) {
  try {
    const t = face.geomType;
    if (t !== 'CYLINDRE' && t !== 'CONE' && t !== 'SPHERE' && t !== 'TORUS') return null;
    const ad = face._geomAdaptor();
    let out = null;
    if (t === 'CYLINDRE') {
      const cyl = ad.Cylinder();
      const ax = cyl.Axis();
      const d = ax.Direction(); const l = ax.Location();
      out = { dir: [d.X(), d.Y(), d.Z()], loc: [l.X(), l.Y(), l.Z()], r: cyl.Radius() };
    } else if (t === 'CONE') {
      const cone = ad.Cone();
      const ax = cone.Axis();
      const d = ax.Direction(); const l = ax.Location();
      out = { dir: [d.X(), d.Y(), d.Z()], loc: [l.X(), l.Y(), l.Z()], r: cone.RefRadius() };
    } else if (t === 'SPHERE') {
      const s = ad.Sphere();
      const l = s.Location();
      out = { dir: [0, 0, 1], loc: [l.X(), l.Y(), l.Z()], r: s.Radius() };
    } else if (t === 'TORUS') {
      const s = ad.Torus();
      const ax = s.Axis();
      const d = ax.Direction(); const l = ax.Location();
      out = { dir: [d.X(), d.Y(), d.Z()], loc: [l.X(), l.Y(), l.Z()], r: s.MajorRadius() };
    }
    ad.delete?.();
    return out;
  } catch { return null; }
}

/** Signature of an OCCT edge (replicad Edge). */
export function edgeSignature(edge) {
  const type = edge.geomType;
  const p0 = edge.startPoint, p1 = edge.endPoint, pm = edge.pointAt(0.5);
  const s = [p0.x, p0.y, p0.z], e = [p1.x, p1.y, p1.z], m = [pm.x, pm.y, pm.z];
  p0.delete?.(); p1.delete?.(); pm.delete?.();
  let len = 0;
  try { len = edge.length; } catch { /* ignore */ }
  const sig = { t: type, s: r6v(s), e: r6v(e), m: r6v(m), l: r6(len) };
  try {
    const tg = edge.tangentAt(0.5);
    sig.d = r6v(v3.norm([tg.x, tg.y, tg.z]));
    tg.delete?.();
  } catch { /* ignore */ }
  if (type === 'CIRCLE') {
    try {
      const ad = edge._geomAdaptor();
      const circ = ad.Circle();
      const l = circ.Location();
      sig.cc = r6v([l.X(), l.Y(), l.Z()]);
      sig.r = r6(circ.Radius());
      const ax = circ.Axis().Direction();
      sig.ax = r6v([ax.X(), ax.Y(), ax.Z()]);
      ad.delete?.();
    } catch { /* ignore */ }
  }
  return sig;
}

/** Score (lower is better) of a candidate face signature vs. a stored one. scale = model size. */
export function faceScore(want, have, scale) {
  if (want.t !== have.t) return Infinity;
  const L = Math.max(scale, 1e-6);
  let s = v3.dist(want.c, have.c) / L;
  if (want.n && have.n) {
    // normalised here too: references stored before signatures carried unit normals
    const d = v3.dot(v3.norm(want.n), v3.norm(have.n));
    if (want.t === 'PLANE' && d < 0.5) return Infinity; // planes must face the same way
    s += (1 - d) * 2;
  }
  if (want.ax && have.ax) s += (1 - Math.abs(v3.dot(want.ax, have.ax))) * 2;
  if (want.r !== undefined && have.r !== undefined) s += Math.abs(want.r - have.r) / L;
  const am = Math.max(want.a || 0, have.a || 0, 1e-9);
  s += 0.5 * Math.abs((want.a || 0) - (have.a || 0)) / am;
  return s;
}

/** Short description of a face for an edge's neighbourhood: its surface type, plus the normal of a plane. */
export function faceBrief(sig) {
  const b = { t: sig.t };
  if (sig.t === 'PLANE' && sig.n) b.n = sig.n;
  return b;
}

/**
 * How differently two edges sit between their faces (0 = the same kinds of faces, planes facing the same ways).
 * A box corner (two planes) never matches a hole seam (one cylinder) this way, however close they are.
 */
export function neighbourMismatch(a, b) {
  if (!a || !b) return 0; // signatures stored before neighbours were recorded
  const ta = a.map((x) => x.t).sort().join('|');
  const tb = b.map((x) => x.t).sort().join('|');
  if (ta !== tb) return 2;
  const na = a.filter((x) => x.n), nb = b.filter((x) => x.n);
  let miss = 0;
  const used = new Set();
  for (const x of na) {
    const k = nb.findIndex((y, i) => !used.has(i) && v3.dot(x.n, y.n) > 0.9999);
    if (k < 0) miss++; else used.add(k);
  }
  return miss;
}

/** Score for edges. */
export function edgeScore(want, have, scale) {
  if (want.t !== have.t) return Infinity;
  const L = Math.max(scale, 1e-6);
  let s = v3.dist(want.m, have.m) / L;
  // endpoints in either order
  const e1 = v3.dist(want.s, have.s) + v3.dist(want.e, have.e);
  const e2 = v3.dist(want.s, have.e) + v3.dist(want.e, have.s);
  s += 0.5 * Math.min(e1, e2) / L;
  if (want.d && have.d) s += (1 - Math.abs(v3.dot(want.d, have.d))) * 1.5;
  if (want.r !== undefined && have.r !== undefined) s += Math.abs(want.r - have.r) / L;
  const lm = Math.max(want.l || 0, have.l || 0, 1e-9);
  s += 0.3 * Math.abs((want.l || 0) - (have.l || 0)) / lm;
  // the faces it joins: a different kind of neighbourhood is a different edge
  s += 0.5 * neighbourMismatch(want.f, have.f);
  return s;
}

/** Same kind of edge in the same kind of place: type, direction (lines), radius (circles) and neighbourhood. */
function sameEdgeContext(want, have) {
  if (want.t !== have.t || !want.f || !have.f || neighbourMismatch(want.f, have.f) !== 0) return false;
  if (want.t === 'LINE' && want.d && have.d && Math.abs(v3.dot(want.d, have.d)) < 0.9999) return false;
  if (want.r !== undefined && have.r !== undefined && Math.abs(want.r - have.r) > 1e-6 * Math.max(1, want.r)) return false;
  return true;
}

/**
 * The same kind of face facing the same way: a plane with the same normal; a cylinder, cone or torus on a parallel
 * axis with the same radius. Other surfaces have no such context.
 */
function sameFaceContext(want, have) {
  if (want.t !== have.t) return false;
  if (want.t === 'PLANE') return !!(want.n && have.n) && v3.dot(v3.norm(want.n), v3.norm(have.n)) > 0.9999;
  if ((want.t === 'CYLINDRE' || want.t === 'CONE' || want.t === 'TORUS') && want.ax && have.ax) {
    if (Math.abs(v3.dot(v3.norm(want.ax), v3.norm(have.ax))) < 0.9999) return false;
    return want.r === undefined || have.r === undefined || Math.abs(want.r - have.r) <= 1e-6 * Math.max(1, Math.abs(want.r));
  }
  return false;
}

/**
 * Pick the best candidate index; returns {index, score} or null if nothing is close enough. An edge that moved far
 * (a big parameter change) is still found when exactly one candidate has its type, direction and neighbourhood.
 * faceTwins: a face that moved far is found the same way, when exactly one candidate is its kind of face facing its
 * way (the end of a plate made twice as long). Asked for by face appearances (a finish follows its face); features' face references do not ask yet.
 */
export function bestMatch(want, candidates, scoreFn, scale, maxScore = 0.6, { faceTwins = false } = {}) {
  let best = -1, bs = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const sc = scoreFn(want, candidates[i], scale);
    if (sc < bs) { bs = sc; best = i; }
  }
  if (best >= 0 && bs <= maxScore) return { index: best, score: bs };
  const same = scoreFn === edgeScore && want.f ? sameEdgeContext : scoreFn === faceScore && faceTwins ? sameFaceContext : null;
  if (same) {
    const twins = [];
    for (let i = 0; i < candidates.length; i++) if (same(want, candidates[i])) twins.push(i);
    if (twins.length === 1) return { index: twins[0], score: scoreFn(want, candidates[twins[0]], scale) };
  }
  return null;
}
