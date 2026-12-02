// Decals (RENDER > SETUP > Decal and DESIGN > INSERT > Decal): a picture laid on a face, or wrapped across faces, of a
// body. Pure (no DOM, no three.js): the decal's frame on the face it was put on, where each point of the body lands in
// the picture, the decal's own triangles (the body's, clipped to the picture's edges, lifted a hair off the face) and
// the faces a chain takes in. The viewport draws those triangles with the picture; the path tracer gets them as items.
//
// A decal sits at the point it was put on (`at`, on the face), moved by `u`, `v` (inches across and up the picture's
// frame), `w` x `h` inches, turned by `rot` radians, maybe mirrored (`flip`). On a flat face the frame is the face's
// plane: up is the world's Z laid on the face (Y on a face looking straight up or down), across is up x normal (what a
// person facing the face reads left to right). On a round face (a cylinder: round duct, a pipe, a tank) the picture
// wraps: its across and up run along the arc and the axis, so a label goes round the duct the way a sticker would.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const n = len(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

/** Faces a decal goes on: flat ones and round ones (cylinders). */
export const DECAL_SURFACES = new Set(['PLANE', 'CYLINDRE']);

/** The world's up laid on a plane of normal n (Y when the plane faces up or down). */
function upOn(n) {
  for (const w of [[0, 0, 1], [0, 1, 0]]) {
    const p = sub(w, mul(n, dot(w, n)));
    if (len(p) > 0.2) return norm(p);
  }
  return norm(cross(n, [1, 0, 0]));
}

/**
 * The decal's frame at the point it was put on. anchor: the face's signature (t, n; a cylinder's ax, ap, r).
 * -> {kind: 'plane' | 'wrap', p, n (outward at p), right, up, a?, e1?, e2?, ap?, r?, s0?}
 */
export function decalFrame(anchor, at) {
  if (anchor?.t === 'CYLINDRE' && Array.isArray(anchor.ax) && Array.isArray(anchor.ap) && anchor.r > 0) {
    const a = norm(anchor.ax), ap = anchor.ap;
    const d = sub(at, ap);
    const s0 = dot(d, a);
    const radial = sub(d, mul(a, s0));
    const e1 = len(radial) > 1e-9 ? norm(radial) : norm(cross(a, Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    const e2 = cross(a, e1);
    // the outward normal: away from the axis (an inner face of a hole would face in; the picture still reads from inside)
    const n = anchor.n && dot(anchor.n, e1) < 0 && anchor.inward ? mul(e1, -1) : e1;
    const up = upOn(n);
    const right = cross(up, n);
    const p = add(add(ap, mul(a, s0)), mul(e1, anchor.r));
    return { kind: 'wrap', p, n, right, up, a, e1, e2, ap, r: anchor.r, s0 };
  }
  const n = norm(anchor?.n || [0, 0, 1]);
  // the point on the face's plane (the click lies on it within the picking's tolerance)
  const c = anchor?.c || at;
  const p = sub(at, mul(n, dot(sub(at, c), n)));
  const up = upOn(n);
  return { kind: 'plane', p, n, right: cross(up, n), up };
}

/** A point of the body in the decal's frame before it is moved, sized or turned: [across, up] inches, and its θ (wrap). */
export function frameCoords(fr, q) {
  if (fr.kind === 'plane') { const d = sub(q, fr.p); return { x: dot(d, fr.right), y: dot(d, fr.up), th: 0 }; }
  const d = sub(q, fr.ap);
  const ax = dot(d, fr.a) - fr.s0;
  const th = Math.atan2(dot(d, fr.e2), dot(d, fr.e1));
  const arc = th * fr.r;
  // the arc runs along e2 at the point, the axis along a: the picture's across and up are made of those two
  return { x: dot(fr.right, fr.e2) * arc + dot(fr.right, fr.a) * ax, y: dot(fr.up, fr.e2) * arc + dot(fr.up, fr.a) * ax, th };
}

/** Where a point of the frame lands in the picture: [U, V], 0..1 inside it (V up). place: {u, v, w, h, rot, flip}. */
export function pictureUV(place, x, y) {
  const dx = x - (place.u || 0), dy = y - (place.v || 0);
  const c = Math.cos(place.rot || 0), s = Math.sin(place.rot || 0);
  const xr = dx * c + dy * s, yr = -dx * s + dy * c;
  let U = xr / Math.max(1e-6, place.w) + 0.5;
  const V = yr / Math.max(1e-6, place.h) + 0.5;
  if (place.flip) U = 1 - U;
  return [U, V];
}

/** The world point of a spot of the picture (U, V) on the decal's frame: its centre, corners, handles. */
export function framePoint(fr, place, U, V) {
  const uu = place.flip ? 1 - U : U;
  const xr = (uu - 0.5) * place.w, yr = (V - 0.5) * place.h;
  const c = Math.cos(place.rot || 0), s = Math.sin(place.rot || 0);
  const x = xr * c - yr * s + (place.u || 0), y = xr * s + yr * c + (place.v || 0);
  if (fr.kind === 'plane') return add(fr.p, add(mul(fr.right, x), mul(fr.up, y)));
  // across / up back to arc and axis (right and up are orthonormal combinations of e2 and a)
  const arc = x * dot(fr.right, fr.e2) + y * dot(fr.up, fr.e2);
  const ax = x * dot(fr.right, fr.a) + y * dot(fr.up, fr.a);
  const th = arc / fr.r;
  const radial = add(mul(fr.e1, Math.cos(th)), mul(fr.e2, Math.sin(th)));
  return add(add(fr.ap, mul(fr.a, fr.s0 + ax)), mul(radial, fr.r));
}

/**
 * Faces of the mesh smoothly joined to the seeds (Chain Faces: a decal running from a flat side over a rounded corner):
 * two faces are joined where they share a corner point with the same normal there.
 */
export function chainFaces(mesh, triFace, seeds, { tol = 1e-5, cosMin = 0.995 } = {}) {
  const P = mesh.positions, N = mesh.normals, I = mesh.indices;
  const key = (v) => `${Math.round(P[v * 3] / tol)},${Math.round(P[v * 3 + 1] / tol)},${Math.round(P[v * 3 + 2] / tol)}`;
  // corner point -> [{face, vertex}]
  const at = new Map();
  const faceVerts = new Map();
  for (let t = 0; t < triFace.length; t++) {
    const f = triFace[t];
    if (f < 0) continue;
    let vs = faceVerts.get(f);
    if (!vs) faceVerts.set(f, (vs = new Set()));
    for (let k = 0; k < 3; k++) vs.add(I[t * 3 + k]);
  }
  for (const [f, vs] of faceVerts) for (const v of vs) { const k = key(v); let l = at.get(k); if (!l) at.set(k, (l = [])); l.push({ f, v }); }
  const out = new Set(seeds);
  const todo = [...seeds];
  while (todo.length) {
    const f = todo.pop();
    for (const v of faceVerts.get(f) || []) {
      for (const o of at.get(key(v)) || []) {
        if (out.has(o.f)) continue;
        const c = N[v * 3] * N[o.v * 3] + N[v * 3 + 1] * N[o.v * 3 + 1] + N[v * 3 + 2] * N[o.v * 3 + 2];
        if (c >= cosMin) { out.add(o.f); todo.push(o.f); }
      }
    }
  }
  return out;
}

/** Clip a polygon of vertices {p, n, uv} to one side of a line in UV: keep where sign * (uv[k] - edge) >= 0. */
function clip(poly, k, edge, sign) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length];
    const da = sign * (A.uv[k] - edge), db = sign * (B.uv[k] - edge);
    if (da >= 0) out.push(A);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      out.push({ p: lerp3(A.p, B.p, t), n: lerp3(A.n, B.n, t), uv: [A.uv[0] + (B.uv[0] - A.uv[0]) * t, A.uv[1] + (B.uv[1] - A.uv[1]) * t] });
    }
  }
  return out;
}
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * The decal's triangles on a body's mesh: {positions, normals, uvs, indices, triangles} (Float32 / Uint32), empty
 * (triangles 0) when the picture lands on none of the faces.
 *   mesh      {positions, normals, indices} (the body's, as the viewport shows it, inches)
 *   triFace   face index per triangle;  faces: the faces it may lie on (a Set)
 *   fr        decalFrame(...);  place: {u, v, w, h, rot, flip};  lift: inches off the face
 */
export function decalMesh(mesh, triFace, faces, fr, place, { lift = 0.002 } = {}) {
  const P = mesh.positions, N = mesh.normals, I = mesh.indices;
  const pos = [], nrm = [], uvs = [], idx = [];
  const vtx = (v) => {
    const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
    const n = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
    const fc = frameCoords(fr, p);
    return { p, n, uv: pictureUV(place, fc.x, fc.y), th: fc.th };
  };
  for (let t = 0; t < triFace.length; t++) {
    if (!faces.has(triFace[t])) continue;
    const tri = [vtx(I[t * 3]), vtx(I[t * 3 + 1]), vtx(I[t * 3 + 2])];
    // a flat decal goes on what faces its way only (never through the part onto its back)
    if (fr.kind === 'plane') {
      const fn = cross(sub(tri[1].p, tri[0].p), sub(tri[2].p, tri[0].p));
      if (dot(fn, fr.n) <= 1e-9 * len(fn)) continue;
    } else if (Math.max(tri[0].th, tri[1].th, tri[2].th) - Math.min(tri[0].th, tri[1].th, tri[2].th) > Math.PI) continue; // across the seam
    // quick reject: all three past one edge of the picture
    let skip = false;
    for (const [k, e, s] of [[0, 0, 1], [0, 1, -1], [1, 0, 1], [1, 1, -1]]) if (tri.every((q) => s * (q.uv[k] - e) < 0)) skip = true;
    if (skip) continue;
    let poly = tri;
    for (const [k, e, s] of [[0, 0, 1], [0, 1, -1], [1, 0, 1], [1, 1, -1]]) { poly = clip(poly, k, e, s); if (poly.length < 3) break; }
    if (poly.length < 3) continue;
    const base = pos.length / 3;
    for (const q of poly) {
      const n = norm(q.n);
      pos.push(q.p[0] + n[0] * lift, q.p[1] + n[1] * lift, q.p[2] + n[2] * lift);
      nrm.push(n[0], n[1], n[2]);
      uvs.push(q.uv[0], q.uv[1]);
    }
    for (let k = 1; k < poly.length - 1; k++) idx.push(base, base + k, base + k + 1);
  }
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nrm), uvs: Float32Array.from(uvs), indices: Uint32Array.from(idx), triangles: idx.length / 3 };
}

/** The area the decal's triangles cover (square inches): what a test or a check compares with w x h. */
export function meshArea(m) {
  let a = 0;
  const P = m.positions, I = m.indices;
  for (let t = 0; t < I.length; t += 3) {
    const p = (k) => [P[I[t + k] * 3], P[I[t + k] * 3 + 1], P[I[t + k] * 3 + 2]];
    a += len(cross(sub(p(1), p(0)), sub(p(2), p(0)))) / 2;
  }
  return a;
}
