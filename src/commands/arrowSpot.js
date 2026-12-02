// Where Extrude's and Press Pull's drag arrow sits (0.107.0): on the middle of the face or profile being extruded.
// Pure: no DOM, no three.js.
//
//   faceMiddle(data, i)            -> { p: [x,y,z], n: [x,y,z] } | null   a planar face's middle and outward normal
//   regionMiddle(region)           -> [u, v]                              a sketch profile's middle (its area centre when
//                                                                            that is inside the profile, else its sample)
//   profileMiddle(frame, region, off) -> { p, n }                         in the model, on the sketch plane moved by `off`
import { loopToPolyline, pointInRegion } from '../sketch/profiles.js';

/** Area centre of a polygon ring: [cx, cy, signed area]. */
function ringCentroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  return [cx, cy, a / 2];
}

export function regionMiddle(region) {
  let A = 0, X = 0, Y = 0;
  for (const loop of [region.outer, ...(region.holes || [])]) {
    const [cx, cy, a] = ringCentroid(loopToPolyline(loop));
    // an area-weighted centre: a ring's own centroid is its centre of mass, so weight by its signed area / 6a form
    if (Math.abs(a) < 1e-12) continue;
    A += a; X += (cx / (6 * a)) * a; Y += (cy / (6 * a)) * a;
  }
  if (Math.abs(A) > 1e-12) {
    const c = [X / A, Y / A];
    if (pointInRegion(region, c)) return c;
  }
  return [region.sample[0], region.sample[1]];
}

export function profileMiddle(frame, region, off = 0) {
  const s = regionMiddle(region);
  const f = frame;
  const p = [0, 1, 2].map((k) => f.o[k] + f.x[k] * s[0] + f.y[k] * s[1] + f.n[k] * off);
  return { p, n: [f.n[0], f.n[1], f.n[2]] };
}

/** A planar face of a body's display data: the point nearest its area centre that is on the face, and its outward normal. */
export function faceMiddle(data, i) {
  if (!data || data.faceTypes?.[i] !== 'PLANE') return null;
  const s = data.faceRanges[i * 2], c = data.faceRanges[i * 2 + 1];
  if (s < 0 || c < 3) return null;
  const P = data.positions, I = data.indices, N = data.normals;
  const v = (k) => [P[I[k] * 3], P[I[k] * 3 + 1], P[I[k] * 3 + 2]];
  let area = 0; const cen = [0, 0, 0]; const tris = [];
  for (let k = s; k < s + c; k += 3) {
    const a = v(k), b = v(k + 1), d = v(k + 2);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const ar = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    const g = [(a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, (a[2] + b[2] + d[2]) / 3];
    area += ar; for (let q = 0; q < 3; q++) cen[q] += g[q] * ar;
    tris.push({ a, b, d, g });
  }
  if (area < 1e-12) return null;
  for (let q = 0; q < 3; q++) cen[q] /= area;
  const n = [N[I[s] * 3], N[I[s] * 3 + 1], N[I[s] * 3 + 2]];
  const nl = Math.hypot(...n) || 1;
  const nn = n.map((x) => x / nl);
  // the area centre when it lies in one of the face's triangles, else the middle of the triangle nearest to it
  let best = null, bd = Infinity;
  for (const t of tris) {
    if (inTri(cen, t, nn)) return { p: cen, n: nn };
    const dd = Math.hypot(t.g[0] - cen[0], t.g[1] - cen[1], t.g[2] - cen[2]);
    if (dd < bd) { bd = dd; best = t; }
  }
  return { p: best.g, n: nn };
}

function inTri(p, t, n) {
  const side = (a, b) => {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], r = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const cr = [e[1] * r[2] - e[2] * r[1], e[2] * r[0] - e[0] * r[2], e[0] * r[1] - e[1] * r[0]];
    return cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2];
  };
  const s1 = side(t.a, t.b), s2 = side(t.b, t.d), s3 = side(t.d, t.a);
  return (s1 >= -1e-9 && s2 >= -1e-9 && s3 >= -1e-9) || (s1 <= 1e-9 && s2 <= 1e-9 && s3 <= 1e-9);
}
