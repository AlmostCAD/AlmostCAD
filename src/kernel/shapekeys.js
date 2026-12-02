// (0.118.0) What a body's shape is, whatever way it faces: the handler shapeKeys tells identical plain bodies apart from
// look-alikes for the parts list and the bill of materials (src/parts/groupBodies.js groups them). For each body: its
// volume and surface area (exact, from the geometry engine), its principal moments of inertia (from a mesh, unit
// density, about its centre), its sizes along its principal axes (its bounding sizes, turned with it) and a handedness
// (a left lug and its mirror-image right lug have the same volume, area and moments, but not the same handedness).
// The sizes and the handedness are only worked out when the three moments differ (a round or square part's axes are
// any way at all): null then.
import { R, V } from './occ.js';
import { meshInertia, eigSym3 } from './parts/mcmaster.js';

/** The key of one shape, or null when it has no closed volume. */
export function shapeKey(shape) {
  const p = R.measureShapeVolumeProperties(shape);
  const volume = Math.abs(p.volume);
  p.delete?.();
  let area = 0;
  try { const sp = R.measureShapeSurfaceProperties(shape); area = sp.area; sp.delete?.(); } catch { /* none */ }
  if (!(volume > 1e-9)) return null;
  const bb = shape.boundingBox;
  const size = Math.max(bb.width, bb.height, bb.depth, 1e-6);
  const m = shape.mesh({ tolerance: Math.max(size * 0.001, 0.0005), angularTolerance: 0.2 });
  const P = Float64Array.from(m.vertices), T = Uint32Array.from(m.triangles);
  const ref = [P[0] || 0, P[1] || 0, P[2] || 0];
  const mi = meshInertia(P, T, ref);
  if (!mi) return { volume, area, moments: null, extents: null, hand: null };
  const eig = eigSym3(mi.I);
  const moments = eig.map((e) => e.value);
  const top = Math.max(...moments.map(Math.abs), 1e-12);
  const distinct = Math.abs(moments[1] - moments[0]) > 1e-3 * top && Math.abs(moments[2] - moments[1]) > 1e-3 * top;
  if (!distinct) return { volume, area, moments, extents: null, hand: null };
  const axes = eig.map((e) => e.vec);
  // sizes along the principal axes (vertices), and the area-weighted third moments of the surface along them: their
  // product keeps its sign under a turn (an even number of axes flip) and changes it in a mirror
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) {
    const d = [P[i] - mi.c[0], P[i + 1] - mi.c[1], P[i + 2] - mi.c[2]];
    for (let k = 0; k < 3; k++) { const t = V.dot(d, axes[k]); if (t < lo[k]) lo[k] = t; if (t > hi[k]) hi[k] = t; }
  }
  const extents = [0, 1, 2].map((k) => hi[k] - lo[k]);
  const s3 = [0, 0, 0];
  let s2 = 0, A = 0;
  const pt = (j) => [P[j * 3], P[j * 3 + 1], P[j * 3 + 2]];
  for (let i = 0; i < T.length; i += 3) {
    const a = pt(T[i]), b = pt(T[i + 1]), c = pt(T[i + 2]);
    const ar = V.len(V.cross(V.sub(b, a), V.sub(c, a))) / 2;
    const g = V.sub(V.mul(V.add(V.add(a, b), c), 1 / 3), mi.c);
    for (let k = 0; k < 3; k++) s3[k] += ar * V.dot(g, axes[k]) ** 3;
    s2 += ar * V.dot(g, g);
    A += ar;
  }
  const scale = (s2 / Math.max(A, 1e-12)) ** 1.5 * A;
  const sk = s3.map((x) => x / Math.max(scale, 1e-12));
  const prod = sk[0] * sk[1] * sk[2];
  const hand = Math.abs(prod) > 1e-6 && sk.every((x) => Math.abs(x) > 1e-3) ? Math.sign(prod) : 0;
  return { volume, area, moments, extents, hand };
}

/** The handler: {keys: {bodyId: key | null}} for the bodies asked (bodies with no shape, a mesh body's: null). */
export function makeHandlers(stateAt) {
  return {
    shapeKeys({ index, ids = [] }) {
      const st = stateAt(index);
      const keys = {};
      for (const id of ids) {
        const rec = st.body(id);
        try { keys[id] = rec?.shape?.wrapped && !rec.gone ? shapeKey(rec.shape) : null; } catch { keys[id] = null; }
      }
      return { keys };
    },
  };
}
