// (0.113.0 c114i) What AlmostCAD does with a mesh body: its size, area and volume, whether it is closed, its holes and
// closing small ones, moving it, cutting it with a plane (Project), its outline seen along a direction, the flat
// regions Convert Mesh makes faces of, and the triangle nearest a point (Measure). Pure: Node-tested, run in the
// geometry engine's worker. A mesh is { pos: Float32Array | number[], idx: Uint32Array | number[] } (meshfiles.js).

const key2 = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);

/** Each edge (vertex pair, smaller first) -> the half-edges on it: [{ t: triangle, a, b }] (a -> b as the triangle runs). */
export function edgeUses(m) {
  const map = new Map();
  for (let t = 0; t < m.idx.length / 3; t++) {
    for (let k = 0; k < 3; k++) {
      const a = m.idx[t * 3 + k], b = m.idx[t * 3 + ((k + 1) % 3)];
      const key = key2(a, b);
      let l = map.get(key);
      if (!l) { l = []; map.set(key, l); }
      l.push({ t, a, b });
    }
  }
  return map;
}

/** The holes of a mesh: loops of the edges only one triangle uses, each [vertex numbers] in the order the hole runs. */
export function boundaryLoops(m, uses = edgeUses(m)) {
  const next = new Map();
  for (const l of uses.values()) if (l.length === 1) next.set(l[0].a, [...(next.get(l[0].a) || []), l[0].b]);
  const loops = [];
  const take = (a) => { const l = next.get(a); if (!l?.length) return null; const b = l.shift(); if (!l.length) next.delete(a); return b; };
  while (next.size) {
    const start = next.keys().next().value;
    const loop = [start];
    let cur = take(start);
    let guard = 0;
    while (cur !== null && cur !== start && guard++ < 1e7) { loop.push(cur); cur = take(cur); }
    loops.push({ verts: loop, closed: cur === start });
  }
  return loops;
}

/**
 * The edges one triangle uses (open) and those more than two use (nonManifold), counted by sorting the edges' numbers:
 * a closed mesh of a few hundred thousand triangles is told closed with no map and little garbage.
 */
export function edgeCounts(m) {
  const n = m.idx.length / 3, nv = m.pos.length / 3 + 1;
  const keys = new Float64Array(m.idx.length);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) { const a = m.idx[t * 3 + k], b = m.idx[t * 3 + ((k + 1) % 3)]; keys[t * 3 + k] = a < b ? a * nv + b : b * nv + a; }
  keys.sort();
  let open = 0, nonManifold = 0;
  for (let i = 0; i < keys.length;) { let j = i + 1; while (j < keys.length && keys[j] === keys[i]) j++; const c = j - i; if (c === 1) open++; else if (c > 2) nonManifold++; i = j; }
  return { open, nonManifold };
}

/** How a mesh stands: triangles, vertices, size, area, volume (closed meshes), holes, edges used by more than two. */
export function meshStats(m) {
  const n = m.idx.length / 3;
  const bbox = meshBox(m);
  let area = 0, vol = 0, cx = 0, cy = 0, cz = 0;
  for (let t = 0; t < n; t++) {
    const a = m.idx[t * 3] * 3, b = m.idx[t * 3 + 1] * 3, c = m.idx[t * 3 + 2] * 3;
    const ax = m.pos[a], ay = m.pos[a + 1], az = m.pos[a + 2];
    const bx = m.pos[b], by = m.pos[b + 1], bz = m.pos[b + 2];
    const qx = m.pos[c], qy = m.pos[c + 1], qz = m.pos[c + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = qx - ax, vy = qy - ay, vz = qz - az;
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    const v6 = ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx);
    vol += v6;
    cx += v6 * (ax + bx + qx); cy += v6 * (ay + by + qy); cz += v6 * (az + bz + qz);
  }
  const { open, nonManifold } = edgeCounts(m);
  const holes = open ? boundaryLoops(m).length : 0;
  const closed = open === 0 && nonManifold === 0 && n > 0;
  const volume = vol / 6;
  return {
    triangles: n, vertices: m.pos.length / 3, bbox, area,
    volume: closed ? Math.abs(volume) : null, inverted: closed && volume < 0,
    center: closed && Math.abs(vol) > 1e-30 ? [cx / (4 * vol), cy / (4 * vol), cz / (4 * vol)] : null,
    openEdges: open, holes, nonManifold, closed,
  };
}

export function meshBox(m) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  // only the vertices triangles use
  for (let i = 0; i < m.idx.length; i++) {
    const o = m.idx[i] * 3;
    for (let k = 0; k < 3; k++) { const v = m.pos[o + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  }
  return min[0] === Infinity ? { min: [0, 0, 0], max: [0, 0, 0] } : { min, max };
}

/** A mesh with its points multiplied by a 4x4 column-major matrix (a mirror turns its triangles round too). */
export function transformMesh(m, M) {
  const pos = new Float32Array(m.pos.length);
  for (let i = 0; i < m.pos.length; i += 3) {
    const x = m.pos[i], y = m.pos[i + 1], z = m.pos[i + 2];
    pos[i] = M[0] * x + M[4] * y + M[8] * z + M[12];
    pos[i + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
    pos[i + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
  }
  const det = M[0] * (M[5] * M[10] - M[9] * M[6]) - M[4] * (M[1] * M[10] - M[9] * M[2]) + M[8] * (M[1] * M[6] - M[5] * M[2]);
  let idx = m.idx;
  if (det < 0) { idx = new Uint32Array(m.idx); for (let t = 0; t < idx.length; t += 3) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; } }
  return { ...m, pos, idx };
}

export const scaleMatrix = (s) => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];

/**
 * Small holes closed: every hole of at most `maxEdges` edges filled with a fan from its middle (the new triangles run
 * against the hole's edges, so the mesh's sides stay as they were). -> { mesh, filled, left: holes still open }.
 */
export function closeHoles(m, maxEdges = 24) {
  const loops = boundaryLoops(m);
  const pos = Array.from(m.pos);
  const idx = Array.from(m.idx);
  let filled = 0, left = 0;
  for (const { verts, closed } of loops) {
    if (!closed || verts.length > maxEdges || verts.length < 3) { left++; continue; }
    if (verts.length === 3) {
      idx.push(verts[2], verts[1], verts[0]);
    } else {
      let cx = 0, cy = 0, cz = 0;
      for (const v of verts) { cx += pos[v * 3]; cy += pos[v * 3 + 1]; cz += pos[v * 3 + 2]; }
      const c = pos.length / 3;
      pos.push(cx / verts.length, cy / verts.length, cz / verts.length);
      // the hole's edges run a -> b in the triangles beside it: the fill runs b -> a
      for (let k = 0; k < verts.length; k++) idx.push(verts[(k + 1) % verts.length], verts[k], c);
    }
    filled++;
  }
  return { mesh: { ...m, pos: new Float32Array(pos), idx: new Uint32Array(idx) }, filled, left };
}

// ------------------------------------------------------------------ a plane through it (Project)
/**
 * Where a plane (point o, normal n) cuts the mesh, as polylines of 3D points (closed ones repeat their first point).
 * Points on the plane are nudged a hair to one side so every crossing is counted once.
 */
export function planeSection(m, o, n) {
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  const N = [n[0] / nl, n[1] / nl, n[2] / nl];
  const nv = m.pos.length / 3;
  const d = new Float64Array(nv);
  const box = meshBox(m);
  const eps = 1e-9 * Math.max(1, Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]));
  for (let v = 0; v < nv; v++) {
    let s = (m.pos[v * 3] - o[0]) * N[0] + (m.pos[v * 3 + 1] - o[1]) * N[1] + (m.pos[v * 3 + 2] - o[2]) * N[2];
    if (Math.abs(s) < eps) s = eps;
    d[v] = s;
  }
  // each crossed triangle gives a segment between two crossed edges; edges are named by their vertex pair
  const segs = [];
  for (let t = 0; t < m.idx.length; t += 3) {
    const v = [m.idx[t], m.idx[t + 1], m.idx[t + 2]];
    const hit = [];
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      if ((d[a] > 0) !== (d[b] > 0)) hit.push([a, b]);
    }
    if (hit.length === 2) segs.push([key2(...hit[0]), key2(...hit[1])]);
  }
  const point = (k) => {
    const [a, b] = k.split(',').map(Number);
    const s = d[a] / (d[a] - d[b]);
    return [m.pos[a * 3] + (m.pos[b * 3] - m.pos[a * 3]) * s, m.pos[a * 3 + 1] + (m.pos[b * 3 + 1] - m.pos[a * 3 + 1]) * s, m.pos[a * 3 + 2] + (m.pos[b * 3 + 2] - m.pos[a * 3 + 2]) * s];
  };
  return chainSegments(segs).map((keys) => keys.map(point));
}

/** Segments [[keyA, keyB]] joined end to end into chains of keys (a closed chain repeats its first key). */
export function chainSegments(segs) {
  const at = new Map();
  segs.forEach((s, i) => { for (const k of s) { if (!at.has(k)) at.set(k, []); at.get(k).push(i); } });
  const used = new Uint8Array(segs.length);
  const out = [];
  const walk = (chain, from) => {
    let cur = from;
    for (;;) {
      const next = (at.get(cur) || []).find((i) => !used[i]);
      if (next === undefined) return;
      used[next] = 1;
      const s = segs[next];
      cur = s[0] === cur ? s[1] : s[0];
      chain.push(cur);
    }
  };
  // open chains first start at an end (a key with one segment)
  const order = [...at.keys()].sort((a, b) => at.get(a).length - at.get(b).length);
  for (const k of order) {
    for (;;) {
      const i = (at.get(k) || []).find((j) => !used[j]);
      if (i === undefined) break;
      used[i] = 1;
      const s = segs[i];
      const chain = [k, s[0] === k ? s[1] : s[0]];
      walk(chain, chain[1]);
      out.push(chain);
    }
  }
  return out;
}

/**
 * The mesh's outline seen along `dir`: the edges between a triangle facing the eye and one facing away, and the edges
 * of its holes, as polylines of 3D points (Project on a mesh the sketch plane does not cut).
 */
export function silhouette(m, dir) {
  const facing = new Int8Array(m.idx.length / 3);
  for (let t = 0; t < facing.length; t++) {
    const a = m.idx[t * 3] * 3, b = m.idx[t * 3 + 1] * 3, c = m.idx[t * 3 + 2] * 3;
    const ux = m.pos[b] - m.pos[a], uy = m.pos[b + 1] - m.pos[a + 1], uz = m.pos[b + 2] - m.pos[a + 2];
    const vx = m.pos[c] - m.pos[a], vy = m.pos[c + 1] - m.pos[a + 1], vz = m.pos[c + 2] - m.pos[a + 2];
    const d = (uy * vz - uz * vy) * dir[0] + (uz * vx - ux * vz) * dir[1] + (ux * vy - uy * vx) * dir[2];
    facing[t] = d > 0 ? 1 : d < 0 ? -1 : 0;
  }
  const segs = [];
  for (const [k, l] of edgeUses(m)) {
    if (l.length === 1 || (l.length === 2 && facing[l[0].t] !== facing[l[1].t] && facing[l[0].t] * facing[l[1].t] <= 0 && (facing[l[0].t] || facing[l[1].t]))) segs.push(k.split(','));
  }
  const vpt = (v) => [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];
  return chainSegments(segs.map(([a, b]) => [a, b])).map((ks) => ks.map((k) => vpt(Number(k))));
}

/** A polyline with the points that lie within `tol` of the line through their neighbours taken out (Douglas-Peucker). */
export function simplifyPolyline(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const dist = (p, a, b) => {
    const ab = p.map((_, i) => b[i] - a[i]), ap = p.map((_, i) => p[i] - a[i]);
    const L = ab.reduce((s, x) => s + x * x, 0);
    const t = L ? Math.max(0, Math.min(1, ab.reduce((s, x, i) => s + x * ap[i], 0) / L)) : 0;
    return Math.hypot(...p.map((_, i) => ap[i] - ab[i] * t));
  };
  while (stack.length) {
    const [i, j] = stack.pop();
    let best = -1, bd = tol;
    for (let k = i + 1; k < j; k++) { const dd = dist(pts[k], pts[i], pts[j]); if (dd > bd) { bd = dd; best = k; } }
    if (best >= 0) { keep[best] = 1; stack.push([i, best], [best, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

// ------------------------------------------------------------------ flat regions (Convert Mesh)
/**
 * The mesh's triangles grouped into flat regions: neighbours (across an edge two triangles share) whose normals agree
 * within `angTol` radians and that lie on one plane within `distTol`. -> { region: Int32Array per triangle, count,
 * normals: [[x,y,z]] per triangle }.
 */
export function planarRegions(m, { angTol = 1e-4, distTol = 1e-6 } = {}) {
  const n = m.idx.length / 3;
  const normals = new Array(n);
  for (let t = 0; t < n; t++) normals[t] = triNormalOf(m, t);
  const uses = edgeUses(m);
  const nbrs = Array.from({ length: n }, () => []);
  for (const l of uses.values()) if (l.length === 2) { nbrs[l[0].t].push(l[1].t); nbrs[l[1].t].push(l[0].t); }
  const region = new Int32Array(n).fill(-1);
  const cosTol = Math.cos(angTol);
  let count = 0;
  for (let s = 0; s < n; s++) {
    if (region[s] >= 0) continue;
    const N = normals[s];
    const a = m.idx[s * 3] * 3;
    const off = N[0] * m.pos[a] + N[1] * m.pos[a + 1] + N[2] * m.pos[a + 2];
    region[s] = count;
    const stack = [s];
    while (stack.length) {
      const t = stack.pop();
      for (const u of nbrs[t]) {
        if (region[u] >= 0) continue;
        const M = normals[u];
        if (N[0] * M[0] + N[1] * M[1] + N[2] * M[2] < cosTol) continue;
        let flat = true;
        for (let k = 0; k < 3 && flat; k++) {
          const p = m.idx[u * 3 + k] * 3;
          if (Math.abs(N[0] * m.pos[p] + N[1] * m.pos[p + 1] + N[2] * m.pos[p + 2] - off) > distTol) flat = false;
        }
        if (!flat) continue;
        region[u] = count;
        stack.push(u);
      }
    }
    count++;
  }
  return { region, count, normals };
}

function triNormalOf(m, t) {
  const a = m.idx[t * 3] * 3, b = m.idx[t * 3 + 1] * 3, c = m.idx[t * 3 + 2] * 3;
  const ux = m.pos[b] - m.pos[a], uy = m.pos[b + 1] - m.pos[a + 1], uz = m.pos[b + 2] - m.pos[a + 2];
  const vx = m.pos[c] - m.pos[a], vy = m.pos[c + 1] - m.pos[a + 1], vz = m.pos[c + 2] - m.pos[a + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

/**
 * The faces Convert Mesh builds: each flat region's boundary loops as vertex numbers in the order the region runs
 * (outer loop first, then its holes), with the corners in the middle of a straight run between the same two regions
 * left out (a box's side is one face of four corners however many triangles drew it). -> [{ region, normal, loops }].
 */
export function regionFaces(m, regions) {
  const { region, count, normals } = regions;
  const uses = edgeUses(m);
  // the half-edges on a region's boundary: the edge's other side is another region (or nothing)
  const outEdges = Array.from({ length: count }, () => []);
  const other = new Map(); // "a,b" (as the region runs) -> region on the other side
  for (const l of uses.values()) {
    for (const h of l) {
      const r = region[h.t];
      const twin = l.find((x) => x !== h && region[x.t] === r);
      if (twin) continue;
      const opp = l.find((x) => x !== h);
      outEdges[r].push([h.a, h.b]);
      other.set(`${h.a},${h.b}`, opp ? region[opp.t] : -1);
    }
  }
  // a vertex can be dropped when exactly two boundary edges meet there (in every region around it), they go straight
  // on, and both sides of both edges are the same two regions
  const deg = new Map();
  for (const l of uses.values()) {
    const rs = new Set(l.map((h) => region[h.t]));
    if (rs.size < 2 && l.length > 1) continue;
    for (const v of key2(l[0].a, l[0].b).split(',').map(Number)) deg.set(v, (deg.get(v) || 0) + 1);
  }
  const straight = (a, v, b) => {
    const ax = m.pos[v * 3] - m.pos[a * 3], ay = m.pos[v * 3 + 1] - m.pos[a * 3 + 1], az = m.pos[v * 3 + 2] - m.pos[a * 3 + 2];
    const bx = m.pos[b * 3] - m.pos[v * 3], by = m.pos[b * 3 + 1] - m.pos[v * 3 + 1], bz = m.pos[b * 3 + 2] - m.pos[v * 3 + 2];
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz);
    return la > 0 && lb > 0 && Math.hypot(cx, cy, cz) <= 1e-9 * la * lb && ax * bx + ay * by + az * bz > 0;
  };
  const firstTri = new Int32Array(count).fill(-1);
  for (let t = 0; t < region.length; t++) if (firstTri[region[t]] < 0) firstTri[region[t]] = t;
  const faces = [];
  for (let r = 0; r < count; r++) {
    const next = new Map();
    for (const [a, b] of outEdges[r]) { if (!next.has(a)) next.set(a, []); next.get(a).push(b); }
    const loops = [];
    while (next.size) {
      const start = next.keys().next().value;
      const loop = [start];
      let cur = start;
      for (let guard = 0; guard < 1e7; guard++) {
        const l = next.get(cur);
        if (!l?.length) break;
        const b = l.shift();
        if (!l.length) next.delete(cur);
        if (b === start) break;
        loop.push(b);
        cur = b;
      }
      if (loop.length >= 3) loops.push(loop);
    }
    // corners dropped on straight runs between the same two regions
    const cleaned = loops.map((loop) => {
      if (loop.length <= 3) return loop;
      const keep = loop.filter((v, i) => {
        const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
        if (deg.get(v) !== 2) return true;
        if (other.get(`${a},${v}`) !== other.get(`${v},${b}`)) return true;
        return !straight(a, v, b);
      });
      return keep.length >= 3 ? keep : loop;
    });
    // the outer loop first: the one with the largest area in the region's plane
    const N = normals[firstTri[r]];
    const areaOf = (loop) => {
      let x = 0, y = 0, z = 0;
      for (let i = 0; i < loop.length; i++) {
        const p = loop[i] * 3, q = loop[(i + 1) % loop.length] * 3;
        x += m.pos[p + 1] * m.pos[q + 2] - m.pos[p + 2] * m.pos[q + 1];
        y += m.pos[p + 2] * m.pos[q] - m.pos[p] * m.pos[q + 2];
        z += m.pos[p] * m.pos[q + 1] - m.pos[p + 1] * m.pos[q];
      }
      return (x * N[0] + y * N[1] + z * N[2]) / 2;
    };
    cleaned.sort((a, b) => areaOf(b) - areaOf(a));
    faces.push({ region: r, normal: N, loops: cleaned });
  }
  // a corner is dropped only where both sides of the run are the same two regions, so the faces on both sides of an
  // edge leave out the same corners and still meet
  return faces;
}

// ------------------------------------------------------------------ the nearest triangle (Measure)
/** The triangle of the mesh nearest a point and the nearest point on it. -> { t, p, d, normal } */
export function nearestTriangle(m, p) {
  let best = null;
  for (let t = 0; t < m.idx.length / 3; t++) {
    const q = closestOnTri(p, vtx(m, m.idx[t * 3]), vtx(m, m.idx[t * 3 + 1]), vtx(m, m.idx[t * 3 + 2]));
    const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    if (!best || d < best.d) best = { t, p: q, d };
  }
  if (best) best.normal = triNormalOf(m, best.t);
  return best;
}
const vtx = (m, v) => [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];

/** The closest point to p on the triangle abc (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestOnTri(p, a, b, c) {
  const sub = (x, y) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const add = (x, y, s) => [x[0] + y[0] * s, x[1] + y[1] * s, x[2] + y[2] * s];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
  const den = 1 / (va + vb + vc);
  return add(add(a, ab, vb * den), ac, vc * den);
}
