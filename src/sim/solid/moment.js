// A moment (a twist, in·lbf) on faces of a solid as forces at the faces' nodes: they turn about the faces' middle and
// add up to no push or pull. GENERATIVE DESIGN's load cases and (0.116.0 m116) SIMULATION's solid studies share it.
import { faceIntegrals } from './fea.js';

/** The axes a moment turns about, in words and as vectors (right-hand rule: the thumb along the axis). */
export const MOMENT_AXES = Object.freeze({ '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] });
export const MOMENT_WORDS = 'A twist about the axis through the faces\' middle (right-hand rule: the thumb along the axis), spread over the faces by their area. It adds no push or pull of its own.';

/** A moment (in·lbf, a vector) on faces: forces at their nodes that turn about the faces' middle and add up to nothing. */
export function momentLoads(mesh, faces, M) {
  const w = new Map();
  // (c1181s) each node's share of the faces as they lie (curved on a round end's rim)
  for (const f of faces) { const fi = faceIntegrals(mesh.nodes, f); for (let a = 0; a < 6; a++) { const sh = fi.w[a]; if (sh) w.set(f.n[a], (w.get(f.n[a]) || 0) + sh); } }
  return momentAt(mesh, w, M);
}
/** A moment as node forces, each node's share by its weight (Map node -> weight). */
export function momentAt(mesh, w, M) {
  let W = 0;
  const c = [0, 0, 0];
  for (const [n, s] of w) { W += s; for (let k = 0; k < 3; k++) c[k] += s * mesh.nodes[3 * n + k]; }
  for (let k = 0; k < 3; k++) c[k] /= W || 1;
  const Ml = Math.hypot(...M) || 1, m = M.map((x) => x / Ml);
  let J = 0;
  const rp = new Map();
  for (const [n, s] of w) {
    const r = [0, 1, 2].map((k) => mesh.nodes[3 * n + k] - c[k]);
    const d = r[0] * m[0] + r[1] * m[1] + r[2] * m[2];
    const rr = r.map((x, k) => x - d * m[k]);
    rp.set(n, rr);
    J += s * (rr[0] ** 2 + rr[1] ** 2 + rr[2] ** 2);
  }
  if (!(J > 0)) throw new Error('A moment: its faces have no size to turn on');
  const out = [];
  for (const [n, s] of w) {
    const r = rp.get(n);
    const F = [M[1] * r[2] - M[2] * r[1], M[2] * r[0] - M[0] * r[2], M[0] * r[1] - M[1] * r[0]].map((x) => (x * s) / J);
    out.push({ node: n, F });
  }
  return out;
}

