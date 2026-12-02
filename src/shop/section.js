// SHOP workspace: sections of triangle meshes, for the BEND PROFILE panel's drawing. A mesh (a three.js geometry, or the
// folded part's triangle list) is cut by a plane into 2D line segments; the segments chain into outlines the panel
// draws; and the distance between two sets of segments says how far the part stays from the ram.
// Units: whatever the meshes are in (inches). Pure but for three.js's BufferGeometry on the way in.
//
//   planeAt(axis, at)                      -> plane { o, u, v, n }: x / y / z = at, its 2D axes (y, z) / (z, x) / (x, y)
//   slicePositions(positions, plane, opts) -> { segs: Float64Array [u0, v0, u1, v1, ...], tags: Int32Array }
//        positions: triangles, 9 numbers each (xyz xyz xyz); opts { matrix (16, column-major: the mesh's own space ->
//        the plane's), tag (tri) => integer, skip (tri) => true leaves a triangle out, from, count (triangle range) }
//   sliceGeometry(geometry, matrix, plane) -> { segs, tags }  (a BufferGeometry, indexed or not)
//   chainSegments(segs, tol)               -> [{ closed, pts: [[u, v], ...] }]
//   boundsOf(segs)                         -> { u0, v0, u1, v1 } | null
//   distance(a, b)                         -> { d, a: [u, v], b: [u, v] } | null: the closest two sets of segments come
//   shifted(segs, du, dv)                  -> a copy moved by (du, dv)
//   pick(segs, tags, want)                 -> the segments whose tag is wanted (want: integer or (tag) => boolean)

/** The plane x / y / z = at, with its 2D axes u, v (u x v = n, the plane's normal). */
export function planeAt(axis, at = 0) {
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  const [u, v, n] = axis === 'x' ? [Y, Z, X] : axis === 'y' ? [Z, X, Y] : [X, Y, Z];
  return { o: [X, Y, Z][['x', 'y', 'z'].indexOf(axis)].map((c) => c * at), u, v, n };
}

const SKIP = () => false;

/**
 * Cut triangles with a plane. A vertex exactly on the plane counts as on its positive side, so a cut through vertices
 * is still closed; the point where an edge crosses is worked out from the edge's lexicographically smaller end, so two
 * triangles that share the edge get the very same point.
 */
export function slicePositions(pos, plane, opts = {}) {
  const { matrix = null, tag = null, skip = SKIP } = opts;
  const from = opts.from || 0, count = opts.count ?? Math.floor(pos.length / 9) - from;
  const [ox, oy, oz] = plane.o, [ux, uy, uz] = plane.u, [vx, vy, vz] = plane.v, [nx, ny, nz] = plane.n;
  const M = matrix?.elements || matrix;
  const segs = [], tags = [];
  const X = new Float64Array(9), D = new Float64Array(3);
  const put = (a, b, out, at) => {                       // where the edge a -> b crosses the plane, as (u, v)
    let p = a, q = b;
    if (X[3 * q] < X[3 * p] || (X[3 * q] === X[3 * p] && (X[3 * q + 1] < X[3 * p + 1] || (X[3 * q + 1] === X[3 * p + 1] && X[3 * q + 2] < X[3 * p + 2])))) { p = b; q = a; }
    const k = D[p] / (D[p] - D[q]);
    const x = X[3 * p] + k * (X[3 * q] - X[3 * p]) - ox, y = X[3 * p + 1] + k * (X[3 * q + 1] - X[3 * p + 1]) - oy, z = X[3 * p + 2] + k * (X[3 * q + 2] - X[3 * p + 2]) - oz;
    out[at] = x * ux + y * uy + z * uz;
    out[at + 1] = x * vx + y * vy + z * vz;
  };
  const cross = new Float64Array(4);
  for (let t = 0; t < count; t++) {
    const tri = from + t;
    if (skip(tri)) continue;
    for (let k = 0; k < 3; k++) {
      const i = 9 * tri + 3 * k, x = pos[i], y = pos[i + 1], z = pos[i + 2];
      if (M) {
        X[3 * k] = M[0] * x + M[4] * y + M[8] * z + M[12];
        X[3 * k + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
        X[3 * k + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
      } else { X[3 * k] = x; X[3 * k + 1] = y; X[3 * k + 2] = z; }
      D[k] = (X[3 * k] - ox) * nx + (X[3 * k + 1] - oy) * ny + (X[3 * k + 2] - oz) * nz;
    }
    const s0 = D[0] >= 0, s1 = D[1] >= 0, s2 = D[2] >= 0;
    if (s0 === s1 && s1 === s2) continue;
    let n = 0;
    if (s0 !== s1) { put(0, 1, cross, 2 * n); n++; }
    if (s1 !== s2) { put(1, 2, cross, 2 * n); n++; }
    if (s2 !== s0 && n < 2) { put(2, 0, cross, 2 * n); n++; }
    segs.push(cross[0], cross[1], cross[2], cross[3]);
    tags.push(tag ? tag(tri) : 0);
  }
  return { segs: Float64Array.from(segs), tags: Int32Array.from(tags) };
}

/** Cut a three.js BufferGeometry (indexed or not) placed by `matrix` (a Matrix4 or its 16 numbers) with the plane. */
export function sliceGeometry(geometry, matrix, plane, opts = {}) {
  const pos = geometry.attributes.position, idx = geometry.index;
  const n = idx ? idx.count : pos.count, tris = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    const j = idx ? idx.getX(i) : i;
    tris[3 * i] = pos.getX(j); tris[3 * i + 1] = pos.getY(j); tris[3 * i + 2] = pos.getZ(j);
  }
  return slicePositions(tris, plane, { ...opts, matrix });
}

/** The segments (and their tags) whose tag is `want` (an integer, or a function of the tag). */
export function pick(segs, tags, want) {
  const ok = typeof want === 'function' ? want : (t) => t === want;
  const out = [];
  for (let i = 0; i < tags.length; i++) if (ok(tags[i])) out.push(segs[4 * i], segs[4 * i + 1], segs[4 * i + 2], segs[4 * i + 3]);
  return Float64Array.from(out);
}

/** A copy of the segments moved by (du, dv). */
export function shifted(segs, du, dv) {
  const out = new Float64Array(segs.length);
  for (let i = 0; i < segs.length; i += 2) { out[i] = segs[i] + du; out[i + 1] = segs[i + 1] + dv; }
  return out;
}

/** The box around the segments, or null when there are none. */
export function boundsOf(segs) {
  if (!segs || !segs.length) return null;
  const b = { u0: Infinity, v0: Infinity, u1: -Infinity, v1: -Infinity };
  for (let i = 0; i < segs.length; i += 2) {
    b.u0 = Math.min(b.u0, segs[i]); b.u1 = Math.max(b.u1, segs[i]);
    b.v0 = Math.min(b.v0, segs[i + 1]); b.v1 = Math.max(b.v1, segs[i + 1]);
  }
  return b;
}

/**
 * Join the segments end to end into outlines: [{ closed, pts }] (a closed outline does not repeat its first point).
 * End points closer than `tol` are the same point; a point where more than two segments meet is followed one way.
 */
export function chainSegments(segs, tol = 1e-6) {
  const n = segs.length / 4, grid = new Map(), pts = [], ends = new Int32Array(2 * n);
  const cell = (x) => Math.floor(x / tol);
  const point = (x, y) => {
    const cx = cell(x), cy = cell(y);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const id of grid.get(`${cx + dx},${cy + dy}`) || []) if (Math.abs(pts[id][0] - x) <= tol && Math.abs(pts[id][1] - y) <= tol) return id;
      }
    }
    const id = pts.length, key = `${cx},${cy}`;
    pts.push([x, y]);
    if (grid.has(key)) grid.get(key).push(id); else grid.set(key, [id]);
    return id;
  };
  for (let i = 0; i < n; i++) {
    ends[2 * i] = point(segs[4 * i], segs[4 * i + 1]);
    ends[2 * i + 1] = point(segs[4 * i + 2], segs[4 * i + 3]);
  }
  const at = pts.map(() => []);                           // the segments that meet at each point
  for (let i = 0; i < n; i++) if (ends[2 * i] !== ends[2 * i + 1]) { at[ends[2 * i]].push(i); at[ends[2 * i + 1]].push(i); }
  const used = new Uint8Array(n), out = [];
  const extend = (chain, front) => {
    for (;;) {
      const end = front ? chain[0] : chain[chain.length - 1];
      const j = at[end].find((s) => !used[s]);
      if (j === undefined) return;
      used[j] = 1;
      const next = ends[2 * j] === end ? ends[2 * j + 1] : ends[2 * j];
      if (front) chain.unshift(next); else chain.push(next);
    }
  };
  for (let i = 0; i < n; i++) {
    if (used[i] || ends[2 * i] === ends[2 * i + 1]) continue;
    used[i] = 1;
    const chain = [ends[2 * i], ends[2 * i + 1]];
    extend(chain, false);
    if (chain[0] !== chain[chain.length - 1]) extend(chain, true);
    const closed = chain.length > 2 && chain[0] === chain[chain.length - 1];
    if (closed) chain.pop();
    out.push({ closed, pts: chain.map((id) => pts[id].slice()) });
  }
  return out;
}

// ---- distances between segments ----

function pointSegment(px, py, ax, ay, bx, by) {            // closest point of segment ab to p -> [distance, x, y]
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  const x = ax + t * dx, y = ay + t * dy;
  return [Math.hypot(px - x, py - y), x, y];
}

/** [t, s] where segments a and b cross (both in 0..1), or null (parallel, or they do not meet). */
function crossAt(a, i, b, j) {
  const rx = a[i + 2] - a[i], ry = a[i + 3] - a[i + 1], sx = b[j + 2] - b[j], sy = b[j + 3] - b[j + 1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-14) return null;
  const qx = b[j] - a[i], qy = b[j + 1] - a[i + 1];
  const t = (qx * sy - qy * sx) / den, s = (qx * ry - qy * rx) / den;
  return t >= 0 && t <= 1 && s >= 0 && s <= 1 ? [t, s] : null;
}

/**
 * The closest two sets of segments (each [u0, v0, u1, v1, ...]) come: { d, a: [u, v], b: [u, v] } (the closest points,
 * one on each set); d = 0 where they cross. null when either set is empty.
 */
export function distance(A, B) {
  if (!A?.length || !B?.length) return null;
  let best = { d: Infinity, a: null, b: null };
  for (let i = 0; i < A.length; i += 4) {
    for (let j = 0; j < B.length; j += 4) {
      const hit = crossAt(A, i, B, j);
      if (hit) {
        const p = [A[i] + hit[0] * (A[i + 2] - A[i]), A[i + 1] + hit[0] * (A[i + 3] - A[i + 1])];
        return { d: 0, a: p, b: p.slice() };
      }
      for (const [e, f, g, h, from, to] of [[A[i], A[i + 1], B, j, 'a', 'b'], [A[i + 2], A[i + 3], B, j, 'a', 'b'], [B[j], B[j + 1], A, i, 'b', 'a'], [B[j + 2], B[j + 3], A, i, 'b', 'a']]) {
        const [d, x, y] = pointSegment(e, f, g[h], g[h + 1], g[h + 2], g[h + 3]);
        if (d < best.d) best = { d, [from]: [e, f], [to]: [x, y] };
      }
    }
  }
  return best;
}
