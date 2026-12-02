// Made-up surface tessellations in the kernel's display form (positions, indices, faceRanges, faceTypes) for the
// SIMULATION mesher's tests: a block, a square plate with a round hole through its middle, and a round bar.
export function blockSurface([x0, y0, z0], [x1, y1, z1]) {
  const P = [], I = [], ranges = [], types = [];
  const quad = (a, b, c, d) => {
    const s = I.length, base = P.length / 3;
    P.push(...a, ...b, ...c, ...d);
    I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    ranges.push(s, 6); types.push('PLANE');
  };
  // each face counter-clockwise seen from outside
  quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]); // bottom
  quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); // top
  quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]); // front (-y)
  quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]); // back (+y)
  quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]); // left (-x)
  quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]); // right (+x)
  return { positions: Float32Array.from(P), indices: Uint32Array.from(I), faceRanges: Int32Array.from(ranges), faceTypes: types };
}

/** A square plate 2a x 2a, thickness t (z 0..t), a hole of radius r at the middle; faces: top, bottom, hole, -x, +x, -y, +y. */
export function holePlateSurface(a, r, t, n = 64) {
  const P = [], I = [];
  const ring = [], edge = [];
  for (let k = 0; k < n; k++) {
    const th = (2 * Math.PI * k) / n, c = Math.cos(th), s = Math.sin(th);
    ring.push([r * c, r * s]);
    const m = a / Math.max(Math.abs(c), Math.abs(s));
    edge.push([m * c, m * s]);
  }
  const pt = (xy, z) => { P.push(xy[0], xy[1], z); return P.length / 3 - 1; };
  const faces = [];
  const begin = () => I.length;
  const tri = (a1, b1, c1) => I.push(a1, b1, c1);
  // top (z = t, normal +z) and bottom
  for (const [z, up] of [[t, true], [0, false]]) {
    const s0 = begin();
    const ri = ring.map((p) => pt(p, z)), ei = edge.map((p) => pt(p, z));
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      if (up) { tri(ri[k], ei[k], ei[k2]); tri(ri[k], ei[k2], ri[k2]); } else { tri(ri[k], ei[k2], ei[k]); tri(ri[k], ri[k2], ei[k2]); }
    }
    faces.push([s0, I.length - s0, 'PLANE']);
  }
  // the hole (normal toward the axis)
  {
    const s0 = begin();
    const b0 = ring.map((p) => pt(p, 0)), b1 = ring.map((p) => pt(p, t));
    for (let k = 0; k < n; k++) { const k2 = (k + 1) % n; tri(b0[k], b1[k], b1[k2]); tri(b0[k], b1[k2], b0[k2]); }
    faces.push([s0, I.length - s0, 'CYLINDER']);
  }
  // the four sides: the edge points on each, in order
  const sides = [[(p) => p[0] < -a + 1e-9, [-1, 0]], [(p) => p[0] > a - 1e-9, [1, 0]], [(p) => p[1] < -a + 1e-9, [0, -1]], [(p) => p[1] > a - 1e-9, [0, 1]]];
  for (const [on, nrm] of sides) {
    const s0 = begin();
    const ks = [];
    for (let k = 0; k < n; k++) if (on(edge[k])) ks.push(k);
    // order along the side, counter-clockwise around the plate
    const ang = (p) => Math.atan2(p[1], p[0]);
    const pts = ks.map((k) => edge[k]).sort((p, q) => { let d = ang(p) - ang(q); if (nrm[0] < 0) { const w = (x) => (x < 0 ? x + 2 * Math.PI : x); d = w(ang(p)) - w(ang(q)); } return d; });
    for (let k = 0; k + 1 < pts.length; k++) {
      const a0 = pt(pts[k], 0), a1 = pt(pts[k + 1], 0), b0 = pt(pts[k], t), b1 = pt(pts[k + 1], t);
      tri(a0, a1, b1); tri(a0, b1, b0);
    }
    faces.push([s0, I.length - s0, 'PLANE']);
  }
  const ranges = [], types = [];
  for (const [s, c, ty] of faces) { ranges.push(s, c); types.push(ty); }
  return { positions: Float32Array.from(P), indices: Uint32Array.from(I), faceRanges: Int32Array.from(ranges), faceTypes: types };
}

/** A round bar (rod) of radius r along Z from 0 to L, n segments round; faces: 0 the end at z 0, 1 the end at z L, 2 the round side. */
export function rodSurface(r, L, n = 64) {
  const P = [], I = [], faces = [];
  const pt = (x, y, z) => { P.push(x, y, z); return P.length / 3 - 1; };
  const ring = (z) => Array.from({ length: n }, (_, k) => pt(r * Math.cos((2 * Math.PI * k) / n), r * Math.sin((2 * Math.PI * k) / n), z));
  let s = I.length;
  { const c = pt(0, 0, 0), R = ring(0); for (let k = 0; k < n; k++) I.push(c, R[(k + 1) % n], R[k]); }
  faces.push([s, I.length - s, 'PLANE']);
  s = I.length;
  { const c = pt(0, 0, L), R = ring(L); for (let k = 0; k < n; k++) I.push(c, R[k], R[(k + 1) % n]); }
  faces.push([s, I.length - s, 'PLANE']);
  s = I.length;
  { const A = ring(0), B = ring(L); for (let k = 0; k < n; k++) { const k2 = (k + 1) % n; I.push(A[k], A[k2], B[k2], A[k], B[k2], B[k]); } }
  faces.push([s, I.length - s, 'CYLINDER']);
  return { positions: Float32Array.from(P), indices: Uint32Array.from(I), faceRanges: Int32Array.from(faces.flatMap((f) => [f[0], f[1]])), faceTypes: faces.map((f) => f[2]) };
}
