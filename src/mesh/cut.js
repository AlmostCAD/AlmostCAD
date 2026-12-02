// (c120m) Plane Cut (trim to one side, or split in two; the cut filled flat; dowel pin pockets on the cut for a part
// too big to print in one piece, and the pins) and Shell (hollow: a wall of a thickness inside or outside, with drain
// holes). Pure (Node-tested), run in the engine's worker.
import { Earcut } from 'three/src/extras/Earcut.js';
import { triCount, makeMesh, subMesh, planeAxes, vertexNormals, triNormal, selfIntersections, mergeMeshes, neighbours } from './core.js';
import { chainSegments, meshStats, boundaryLoops, closestOnTri } from '../io/meshops.js';
import { nearestTri } from './tools.js';

const unit = (n) => { const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };

/** A ring of `seg` points round (cx, cy) in the plane's (u, v), counter-clockwise. */
const ring = (cx, cy, r, seg) => Array.from({ length: seg }, (_, k) => [cx + r * Math.cos((k * 2 * Math.PI) / seg), cy + r * Math.sin((k * 2 * Math.PI) / seg)]);
const area2 = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
function inPoly(p, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
const polyDist = (p, pts) => { let d = Infinity; for (let i = 0; i < pts.length; i++) d = Math.min(d, segDist(p, pts[i], pts[(i + 1) % pts.length])); return d; };

/**
 * The cut's loops in the plane, as regions: each outer loop with the holes directly inside it. loops: [[u, v]...]
 * -> [{ outer, holes }] (outer counter-clockwise, holes clockwise).
 */
export function capRegions(loops) {
  const L = loops.filter((l) => l.length >= 3 && Math.abs(area2(l)) > 1e-14);
  const depth = L.map((l, i) => L.reduce((d, o, j) => d + (j !== i && Math.abs(area2(o)) > Math.abs(area2(l)) && inPoly(l[0], o) ? 1 : 0), 0));
  const out = [];
  L.forEach((l, i) => {
    if (depth[i] % 2) return;
    const outer = area2(l) > 0 ? l : l.slice().reverse();
    const holes = L.filter((h, j) => depth[j] === depth[i] + 1 && inPoly(h[0], l)).map((h) => (area2(h) < 0 ? h : h.slice().reverse()));
    out.push({ outer, holes });
  });
  return out;
}

/** The points deepest inside a region (the most room round them), for dowel pins: up to `count`, apart from each other. */
export function pinSpots(region, count, { r, wall }) {
  const all = [region.outer, ...region.holes];
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const p of region.outer) { lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[1])]; hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[1])]; }
  const step = Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 60 || 1;
  const cands = [];
  for (let x = lo[0] + step / 2; x < hi[0]; x += step) for (let y = lo[1] + step / 2; y < hi[1]; y += step) {
    const p = [x, y];
    if (!inPoly(p, region.outer) || region.holes.some((h) => inPoly(p, h))) continue;
    const d = Math.min(...all.map((l) => polyDist(p, l)));
    if (d >= r + wall) cands.push({ p, d });
  }
  cands.sort((a, b) => b.d - a.d);
  const out = [];
  // spread out: each next spot as far from the ones taken as it can be while it has room
  while (out.length < count && cands.length) {
    let best = null, bs = -Infinity;
    for (const c of cands) {
      const sep = out.length ? Math.min(...out.map((q) => Math.hypot(q[0] - c.p[0], q[1] - c.p[1]))) : c.d;
      if (out.length && sep < 2 * (r + wall)) continue;
      if (sep > bs) { bs = sep; best = c; }
    }
    if (!best) break;
    out.push(best.p);
  }
  return out;
}

/**
 * Plane Cut. o, n: the plane (n points to the side called "above"). keep: 'below' | 'above' | 'both' (split). fill:
 * the cut closed flat. pins: { count, diameter, depth, clearance } dowel pin pockets in both halves' cut faces (the
 * pins themselves returned as meshes, the pocket's clearance on its radius). -> { below, above (null when not kept),
 * pins: [mesh], loops, open: loops that did not close }.
 */
export function planeCut(m, o, n0, { keep = 'both', fill = true, pins = null, seg = 24 } = {}) {
  const n = unit(n0);
  const [U, V] = planeAxes(n);
  const nv = m.pos.length / 3;
  const pos = Array.from(m.pos);
  let size = 0;
  for (let i = 0; i < m.pos.length; i += 3) size = Math.max(size, Math.abs(m.pos[i] - o[0]) + Math.abs(m.pos[i + 1] - o[1]) + Math.abs(m.pos[i + 2] - o[2]));
  const eps = 1e-9 * Math.max(1, size);
  const d = new Float64Array(nv);
  for (let v = 0; v < nv; v++) { let s = (m.pos[v * 3] - o[0]) * n[0] + (m.pos[v * 3 + 1] - o[1]) * n[1] + (m.pos[v * 3 + 2] - o[2]) * n[2]; if (Math.abs(s) < eps) s = eps; d[v] = s; }
  const cutAt = new Map();
  const cutV = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    let v = cutAt.get(key);
    if (v === undefined) {
      const t = d[a] / (d[a] - d[b]);
      v = pos.length / 3;
      pos.push(pos[a * 3] + t * (pos[b * 3] - pos[a * 3]), pos[a * 3 + 1] + t * (pos[b * 3 + 1] - pos[a * 3 + 1]), pos[a * 3 + 2] + t * (pos[b * 3 + 2] - pos[a * 3 + 2]));
      cutAt.set(key, v);
    }
    return v;
  };
  const up = [], dn = [], gUp = [], gDn = [];
  const segs = [];
  const g = (t) => (m.groups ? m.groups[t] : 0);
  for (let t = 0; t < triCount(m); t++) {
    const v = [m.idx[t * 3], m.idx[t * 3 + 1], m.idx[t * 3 + 2]];
    const s = v.map((x) => d[x] > 0);
    if (s[0] === s[1] && s[1] === s[2]) { (s[0] ? up : dn).push(...v); (s[0] ? gUp : gDn).push(g(t)); continue; }
    // the corner alone on its side first
    const k = s[0] === s[1] ? 2 : s[0] === s[2] ? 1 : 0;
    const a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3];
    const pab = cutV(a, b), pac = cutV(a, c);
    const lone = s[k] ? up : dn, rest = s[k] ? dn : up;
    lone.push(a, pab, pac); (s[k] ? gUp : gDn).push(g(t));
    rest.push(pab, b, c, pab, c, pac); (s[k] ? gDn : gUp).push(g(t), g(t));
    segs.push([pab, pac]);
  }
  const chains = chainSegments(segs.map(([a, b]) => [String(a), String(b)])).map((ch) => ch.map(Number));
  const closedChains = chains.filter((c) => c.length > 3 && c[0] === c[c.length - 1]).map((c) => c.slice(0, -1));
  const open = chains.length - closedChains.length;
  const toUV = (p) => [(p[0] - o[0]) * U[0] + (p[1] - o[1]) * U[1] + (p[2] - o[2]) * U[2], (p[0] - o[0]) * V[0] + (p[1] - o[1]) * V[1] + (p[2] - o[2]) * V[2]];
  const fromUV = (u, w, h = 0) => [o[0] + u * U[0] + w * V[0] + h * n[0], o[1] + u * U[1] + w * V[1] + h * n[1], o[2] + u * U[2] + w * V[2] + h * n[2]];
  const loops = closedChains.map((c) => c.map((v) => ({ v, uv: toUV([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]) })));
  const pinMeshes = [];
  const pockets = []; // [{ c: [u, v], r }]
  let regions = [];
  if (fill && loops.length) {
    // regions keep the vertex numbers of their loops
    const byFirst = new Map(loops.map((l) => [l[0].uv, l]));
    regions = capRegions(loops.map((l) => l.map((x) => x.uv))).map((rg) => ({
      outer: rg.outer, holes: rg.holes,
      outerV: vertsOf(byFirst, rg.outer), holesV: rg.holes.map((h) => vertsOf(byFirst, h)),
    }));
    if (pins?.count > 0) {
      const r = pins.diameter / 2 + (pins.clearance || 0);
      for (const rg of regions) for (const c of pinSpots(rg, pins.count, { r, wall: Math.max(pins.diameter * 0.5, 0.04) })) pockets.push({ c, r, region: rg });
    }
    for (const side of ['dn', 'up']) {
      const list = side === 'dn' ? dn : up, gl = side === 'dn' ? gDn : gUp;
      if ((side === 'dn' && keep === 'above') || (side === 'up' && keep === 'below')) continue;
      const capGroup = Math.max(-1, ...gUp, ...gDn) + 1 + (side === 'up' ? 1 : 0);
      // the below half's cap faces +n (out of it), the above half's faces -n
      const face = side === 'dn' ? 1 : -1;
      const into = -face; // a pocket goes into the half
      for (const rg of regions) {
        const mine = pockets.filter((pk) => pk.region === rg);
        const flat = [], ids = [], holesAt = [];
        const addLoop = (uvs, vs) => { for (let i = 0; i < uvs.length; i++) { flat.push(uvs[i][0], uvs[i][1]); ids.push(vs ? vs[i] : null); } };
        addLoop(rg.outer, rg.outerV);
        rg.holes.forEach((h, i) => { holesAt.push(ids.length); addLoop(h, rg.holesV[i]); });
        const pocketRings = mine.map((pk) => {
          const pts = ring(pk.c[0], pk.c[1], pk.r, seg).reverse();
          holesAt.push(ids.length);
          const vs = pts.map((p) => { const q = fromUV(p[0], p[1]); const v = pos.length / 3; pos.push(...q); return v; });
          addLoop(pts, vs);
          return { pk, vs };
        });
        const tri = Earcut.triangulate(flat, holesAt, 2);
        for (let i = 0; i < tri.length; i += 3) {
          const a = ids[tri[i]], b = ids[tri[i + 1]], c = ids[tri[i + 2]];
          const ar = (flat[tri[i + 1] * 2] - flat[tri[i] * 2]) * (flat[tri[i + 2] * 2 + 1] - flat[tri[i] * 2 + 1]) - (flat[tri[i + 2] * 2] - flat[tri[i] * 2]) * (flat[tri[i + 1] * 2 + 1] - flat[tri[i] * 2 + 1]);
          // counter-clockwise in (U, V) faces +n (U x V = n)
          if ((ar > 0) === (face > 0)) list.push(a, b, c); else list.push(a, c, b);
          gl.push(capGroup);
        }
        // each pocket: its wall down into the half and its floor
        for (const { pk, vs } of pocketRings) {
          const depth = pins.depth;
          const floor = ring(pk.c[0], pk.c[1], pk.r, seg).reverse().map((p) => { const q = fromUV(p[0], p[1], into * depth); const v = pos.length / 3; pos.push(...q); return v; });
          const mid = pos.length / 3; pos.push(...fromUV(pk.c[0], pk.c[1], into * depth));
          for (let k = 0; k < seg; k++) {
            const a = vs[k], b = vs[(k + 1) % seg], a2 = floor[k], b2 = floor[(k + 1) % seg];
            const wall = [[a, a2, b2], [a, b2, b]];
            for (const w of wall) { pushFacing(list, pos, w, pk.c, fromUV, into, 'wall'); gl.push(capGroup + 2); }
            pushFacing(list, pos, [mid, b2, a2], pk.c, fromUV, into, 'floor', face);
            gl.push(capGroup + 2);
          }
        }
      }
    }
    if (pins?.count > 0) {
      const len = Math.max(pins.depth * 2 - 2 * (pins.clearance || 0), pins.depth);
      for (const pk of pockets) {
        const c = fromUV(pk.c[0], pk.c[1], -len / 2);
        pinMeshes.push(cylinderMesh(c, n, pins.diameter / 2, len, seg));
      }
    }
  }
  const P = Float32Array.from(pos);
  const half = (idx, gs) => (idx.length ? subMesh(makeMesh(P, idx, m.groups ? gs : null), Array.from({ length: idx.length / 3 }, (_, i) => i)) : null);
  return {
    below: keep === 'above' ? null : half(dn, gDn), above: keep === 'below' ? null : half(up, gUp),
    pins: pinMeshes, loops: closedChains.length, open, pockets: pockets.length,
  };
}
function vertsOf(byFirst, loopUv) {
  // the region's loop may be reversed: find the loop whose points it holds
  for (const l of byFirst.values()) {
    const i = l.findIndex((x) => x.uv === loopUv[0]);
    if (i < 0) continue;
    const same = l.length > 1 && l[(i + 1) % l.length].uv === loopUv[1 % loopUv.length];
    const out = [];
    for (let k = 0; k < l.length; k++) out.push(l[(i + (same ? k : l.length - k)) % l.length].v);
    return out;
  }
  return null;
}
/** A pocket's triangle put in facing into the pocket (the wall toward its axis, the floor back up the pocket). */
function pushFacing(list, pos, tri, c, fromUV, into, kind) {
  const [a, b, cc] = tri.map((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]);
  const nrm = [(b[1] - a[1]) * (cc[2] - a[2]) - (b[2] - a[2]) * (cc[1] - a[1]), (b[2] - a[2]) * (cc[0] - a[0]) - (b[0] - a[0]) * (cc[2] - a[2]), (b[0] - a[0]) * (cc[1] - a[1]) - (b[1] - a[1]) * (cc[0] - a[0])];
  const mid = [(a[0] + b[0] + cc[0]) / 3, (a[1] + b[1] + cc[1]) / 3, (a[2] + b[2] + cc[2]) / 3];
  let want;
  if (kind === 'wall') {
    // toward the pocket's axis at the triangle's height
    const axisPt = fromUV(c[0], c[1], 0);
    const nn = fromUV(0, 0, 1).map((x, i) => x - fromUV(0, 0, 0)[i]);
    const rel = mid.map((x, i) => x - axisPt[i]);
    const h = rel[0] * nn[0] + rel[1] * nn[1] + rel[2] * nn[2];
    want = rel.map((x, i) => -(x - h * nn[i]));
  } else {
    const nn = fromUV(0, 0, 1).map((x, i) => x - fromUV(0, 0, 0)[i]);
    want = nn.map((x) => -x * into);
  }
  if (nrm[0] * want[0] + nrm[1] * want[1] + nrm[2] * want[2] >= 0) list.push(...tri); else list.push(tri[0], tri[2], tri[1]);
}

/** A closed round pin (cylinder) from point c along n, radius r, length len. */
export function cylinderMesh(c, n0, r, len, seg = 24) {
  const n = unit(n0);
  const [U, V] = planeAxes(n);
  const pos = [], idx = [];
  const at = (k, h) => { const a = (k * 2 * Math.PI) / seg; return [0, 1, 2].map((i) => c[i] + r * Math.cos(a) * U[i] + r * Math.sin(a) * V[i] + h * n[i]); };
  for (let k = 0; k < seg; k++) pos.push(...at(k, 0));
  for (let k = 0; k < seg; k++) pos.push(...at(k, len));
  pos.push(...c, ...c.map((x, i) => x + len * n[i]));
  const b0 = seg * 2, t0 = seg * 2 + 1;
  for (let k = 0; k < seg; k++) {
    const a = k, b = (k + 1) % seg;
    idx.push(a, b, b + seg, a, b + seg, a + seg); // side, facing out
    idx.push(b0, b, a); // bottom faces -n
    idx.push(t0, a + seg, b + seg); // top faces +n
  }
  return makeMesh(pos, idx);
}

/**
 * Shell: the mesh made hollow, a wall `thickness` thick inside it (direction 'inside') or round it ('outside'); drain
 * holes [{ p (a point on the mesh), diameter }] through the wall. -> { mesh, crossing: triangles of the new wall that
 * cross others (a wall too thick for a thin part), holes: made }.
 */
/**
 * The mesh made fine round a spot: triangles that come within `reach` of p split across their longest edge (and the
 * triangle on the other side of that edge with it, so no corner is left hanging on an edge) until no edge there is
 * longer than L. Works on { pos: [], tri: [[a, b, c]], g: [] }.
 */
function refineAround(W, p, reach, L, cap = 200000) {
  const P = (v) => [W.pos[v * 3], W.pos[v * 3 + 1], W.pos[v * 3 + 2]];
  const len2 = (a, b) => { const x = P(a), y = P(b); return (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2; };
  const ek = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
  const edges = new Map();
  const link = (t) => { const [a, b, c] = W.tri[t]; for (const [x, y] of [[a, b], [b, c], [c, a]]) { const k = ek(x, y); const s = edges.get(k); if (s) s.add(t); else edges.set(k, new Set([t])); } };
  const unlink = (t) => { const [a, b, c] = W.tri[t]; for (const [x, y] of [[a, b], [b, c], [c, a]]) edges.get(ek(x, y))?.delete(t); };
  W.tri.forEach((_, t) => link(t));
  const near = (t) => { const [a, b, c] = W.tri[t]; const q = closestOnTri(p, P(a), P(b), P(c)); return Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < reach; };
  // the longest edge, ties settled by the corners' numbers so both triangles on an edge agree which is longest
  const longest = (t) => {
    const [a, b, c] = W.tri[t];
    let best = null, bl = -1, bk = '';
    for (const [x, y] of [[a, b], [b, c], [c, a]]) { const l = len2(x, y), k = ek(x, y); if (l > bl * (1 + 1e-9) || (Math.abs(l - bl) <= bl * 1e-9 && k > bk)) { bl = l; best = [x, y]; bk = k; } }
    return { e: best, l2: bl, k: bk };
  };
  let splits = 0;
  const splitEdge = (a, b) => {
    const m = W.pos.length / 3;
    const pa = P(a), pb = P(b);
    W.pos.push((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2);
    const made = [];
    for (const u of [...(edges.get(ek(a, b)) || [])]) {
      const tr = W.tri[u];
      const k = tr.findIndex((v, i) => (v === a && tr[(i + 1) % 3] === b) || (v === b && tr[(i + 1) % 3] === a));
      const x = tr[k], y = tr[(k + 1) % 3], z = tr[(k + 2) % 3];
      unlink(u);
      W.tri[u] = [x, m, z];
      const n = W.tri.length;
      W.tri.push([m, y, z]);
      W.g?.push(W.g[u]);
      link(u); link(n);
      made.push(u, n);
    }
    splits++;
    return made;
  };
  // longest-edge bisection: a triangle's longest edge is split only once it is the longest edge of the triangle on
  // its other side too (that one is split first), so the triangles keep their shape
  const queue = W.tri.map((_, t) => t).filter(near);
  while (queue.length && splits < cap) {
    const t = queue.pop();
    if (!near(t) || longest(t).l2 <= L * L) continue;
    let cur = t;
    for (let guard = 0; guard < 64; guard++) {
      const { e: [a, b], k } = longest(cur);
      const other = [...(edges.get(k) || [])].find((u) => u !== cur);
      if (other === undefined || longest(other).k === k) { queue.push(...splitEdge(a, b)); break; }
      cur = other;
    }
    queue.push(t);
  }
}

/** The 3 x 3 solve of A d = b (A symmetric, made firm by a little of the identity). */
function solve3(A, b) {
  const [a, bb, c, d, e, f, g, h, i] = A;
  const det = a * (e * i - f * h) - bb * (d * i - f * g) + c * (d * h - e * g);
  if (!(Math.abs(det) > 1e-300)) return null;
  return [
    (b[0] * (e * i - f * h) - bb * (b[1] * i - f * b[2]) + c * (b[1] * h - e * b[2])) / det,
    (a * (b[1] * i - f * b[2]) - b[0] * (d * i - f * g) + c * (d * b[2] - b[1] * g)) / det,
    (a * (e * b[2] - b[1] * h) - bb * (d * b[2] - b[1] * g) + b[0] * (d * h - e * g)) / det,
  ];
}

/**
 * How far each corner moves for a wall of `t` (signed): the point that lies `t` from the plane of every triangle at
 * the corner (least squares, weighted by the triangle's angle there), so flat faces stay flat and square corners stay
 * square; a corner whose triangles barely agree is held to 1 / 0.35 of the wall along its normal.
 */
export function offsetVectors(m, t) {
  const nv = m.pos.length / 3, A = new Float64Array(nv * 9), B = new Float64Array(nv * 3), p = m.pos;
  const N = vertexNormals(m);
  for (let tr = 0; tr < triCount(m); tr++) {
    const n = triNormal(m, tr);
    for (let k = 0; k < 3; k++) {
      const a = m.idx[tr * 3 + k], b = m.idx[tr * 3 + ((k + 1) % 3)], c = m.idx[tr * 3 + ((k + 2) % 3)];
      const u = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]];
      const w = [p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]];
      const lu = Math.hypot(...u), lw = Math.hypot(...w);
      const ang = lu && lw ? Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (lu * lw)))) : 0;
      if (!ang) continue;
      for (let i = 0; i < 3; i++) { B[a * 3 + i] += ang * t * n[i]; for (let j = 0; j < 3; j++) A[a * 9 + i * 3 + j] += ang * n[i] * n[j]; }
    }
  }
  const out = new Float64Array(nv * 3);
  for (let v = 0; v < nv; v++) {
    const M = Array.from(A.subarray(v * 9, v * 9 + 9));
    const lam = 1e-6 * (M[0] + M[4] + M[8] || 1);
    M[0] += lam; M[4] += lam; M[8] += lam;
    const nn = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
    let d = solve3(M, [B[v * 3] + lam * t * nn[0], B[v * 3 + 1] + lam * t * nn[1], B[v * 3 + 2] + lam * t * nn[2]]);
    const far = Math.abs(t) / 0.35;
    if (!d || !d.every(Number.isFinite)) d = nn.map((x) => x * t);
    else { const l = Math.hypot(...d); if (l > far) d = d.map((x) => (x * far) / l); }
    out[v * 3] = d[0]; out[v * 3 + 1] = d[1]; out[v * 3 + 2] = d[2];
  }
  keepClear(m, t, out);
  return out;
}

/**
 * The new wall kept `t` from every face nearer a corner than the wall is thick: near a sharp edge a corner of one face
 * would otherwise move straight across the wall of the face beside it and fold the new skin through itself (the
 * corner is moved onto that face's wall instead). Changes D (the corners' moves) in place.
 */
function keepClear(m, t, D) {
  const T = Math.abs(t), sg = Math.sign(t);
  const nt = triCount(m), p = m.pos;
  const lo = [Infinity, Infinity, Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) lo[k] = Math.min(lo[k], p[i + k]);
  const c = T, cell = (x, k) => Math.floor((x - lo[k]) / c);
  const grid = new Map();
  const N = [], O = [];
  for (let tr = 0; tr < nt; tr++) {
    const n = triNormal(m, tr);
    N.push(n); O.push(m.idx[tr * 3]);
    const a = [0, 1, 2].map((k) => Math.min(p[m.idx[tr * 3] * 3 + k], p[m.idx[tr * 3 + 1] * 3 + k], p[m.idx[tr * 3 + 2] * 3 + k]));
    const b = [0, 1, 2].map((k) => Math.max(p[m.idx[tr * 3] * 3 + k], p[m.idx[tr * 3 + 1] * 3 + k], p[m.idx[tr * 3 + 2] * 3 + k]));
    const c0 = a.map((x, k) => cell(x, k)), c1 = b.map((x, k) => cell(x, k));
    if ((c1[0] - c0[0] + 1) * (c1[1] - c0[1] + 1) * (c1[2] - c0[2] + 1) > 4096) continue; // a huge triangle: its own corners only
    for (let x = c0[0]; x <= c1[0]; x++) for (let y = c0[1]; y <= c1[1]; y++) for (let z = c0[2]; z <= c1[2]; z++) {
      const key = `${x},${y},${z}`; const l = grid.get(key); if (l) l.push(tr); else grid.set(key, [tr]);
    }
  }
  const P = (v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
  for (let v = 0; v < p.length / 3; v++) {
    const x = P(v), cv = x.map((q, k) => cell(q, k));
    const seen = new Set(), planes = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      for (const tr of grid.get(`${cv[0] + i},${cv[1] + j},${cv[2] + k}`) || []) {
        if (seen.has(tr)) continue;
        seen.add(tr);
        const q = closestOnTri(x, P(m.idx[tr * 3]), P(m.idx[tr * 3 + 1]), P(m.idx[tr * 3 + 2]));
        if (Math.hypot(q[0] - x[0], q[1] - x[1], q[2] - x[2]) < T * 0.999) planes.push(tr);
      }
    }
    if (planes.length < 2) continue;
    const q = [x[0] + D[v * 3], x[1] + D[v * 3 + 1], x[2] + D[v * 3 + 2]];
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const tr of planes) {
        const n = N[tr], o = P(O[tr]);
        // how far inside the face's wall (t from its plane, on the wall's side) the corner sits
        const short = T - sg * (n[0] * (q[0] - o[0]) + n[1] * (q[1] - o[1]) + n[2] * (q[2] - o[2]));
        if (short > T * 1e-6) { for (let k = 0; k < 3; k++) q[k] += sg * short * n[k]; moved = true; }
      }
      if (!moved) break;
    }
    D[v * 3] = q[0] - x[0]; D[v * 3 + 1] = q[1] - x[1]; D[v * 3 + 2] = q[2] - x[2];
  }
}

/**
 * A round hole of radius r through the surface at p: the triangles round p made fine, the ones within r (and a little)
 * taken out, and where the surface there is flat the ring between the hole and what is left filled again so the hole
 * is round (`seg` sides). -> { mesh (open where the hole is), made }.
 */
export function drainHole(m, p, r, seg = 32) {
  const W = { pos: Array.from(m.pos), tri: [], g: m.groups ? Array.from(m.groups) : null };
  for (let t = 0; t < triCount(m); t++) W.tri.push([m.idx[t * 3], m.idx[t * 3 + 1], m.idx[t * 3 + 2]]);
  const L = r / 3;
  refineAround(W, p, r + 4 * L, L);
  let mm = makeMesh(W.pos, W.tri.flat(), W.g);
  const start = nearestTri(mm, p);
  if (start.t < 0) return { mesh: m, made: 0 };
  const n0 = triNormal(mm, start.t);
  const reach = r + L;
  const P = (v) => [mm.pos[v * 3], mm.pos[v * 3 + 1], mm.pos[v * 3 + 2]];
  const dist = (t) => { const q = closestOnTri(p, P(mm.idx[t * 3]), P(mm.idx[t * 3 + 1]), P(mm.idx[t * 3 + 2])); return Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); };
  // the patch: triangles joined to the one under p that come within the hole and a little
  const nb = neighbours(mm);
  const take = new Set([start.t]);
  const q = [start.t];
  while (q.length) { const t = q.pop(); for (const u of nb[t]) if (!take.has(u) && dist(u) < reach) { take.add(u); q.push(u); } }
  const flat = [...take].every((t) => { const n = triNormal(mm, t); return n[0] * n0[0] + n[1] * n0[1] + n[2] * n0[2] > Math.cos((1 * Math.PI) / 180); });
  const keep = [];
  for (let t = 0; t < triCount(mm); t++) if (!take.has(t)) keep.push(t);
  const rest = subMesh(mm, keep);
  if (!flat) return { mesh: rest, made: 1 };
  // the patch's edge: the loop of the triangles left that bordered it
  const ek = (a, b) => `${a},${b}`;
  const inPatch = new Set();
  for (const t of take) for (let k = 0; k < 3; k++) inPatch.add(ek(mm.idx[t * 3 + k], mm.idx[t * 3 + (k + 1) % 3]));
  const next = new Map();
  for (const t of take) for (let k = 0; k < 3; k++) { const a = mm.idx[t * 3 + k], b = mm.idx[t * 3 + (k + 1) % 3]; if (!inPatch.has(ek(b, a))) next.set(a, b); }
  const loops = [];
  const seen = new Set();
  for (const s of next.keys()) {
    if (seen.has(s)) continue;
    const loop = []; let v = s;
    while (v !== undefined && !seen.has(v)) { seen.add(v); loop.push(v); v = next.get(v); }
    if (v === s) loops.push(loop);
  }
  if (loops.length !== 1) return { mesh: rest, made: 1 };
  const [U, V] = planeAxes(n0);
  const o = p;
  const uv = (x) => [(x[0] - o[0]) * U[0] + (x[1] - o[1]) * U[1] + (x[2] - o[2]) * U[2], (x[0] - o[0]) * V[0] + (x[1] - o[1]) * V[1] + (x[2] - o[2]) * V[2]];
  const outer = loops[0].map((v) => uv(P(v)));
  // the plane through the patch (p may sit a hair off it)
  const c0 = P(loops[0][0]);
  const h = (p[0] - c0[0]) * n0[0] + (p[1] - c0[1]) * n0[1] + (p[2] - c0[2]) * n0[2];
  const ctr = [p[0] - h * n0[0], p[1] - h * n0[1], p[2] - h * n0[2]];
  const circ = Array.from({ length: seg }, (_, k) => { const a = (-k * 2 * Math.PI) / seg; return [r * Math.cos(a), r * Math.sin(a)]; });
  const flatPts = [...outer, ...circ];
  const tris = Earcut.triangulate(flatPts.flat(), [outer.length], 2);
  const pos = Array.from(rest.pos);
  // the patch's corners are the mesh's own (rest keeps their order: find them by position)
  const vOf = new Map();
  for (let i = 0; i < rest.pos.length / 3; i++) vOf.set(`${rest.pos[i * 3]},${rest.pos[i * 3 + 1]},${rest.pos[i * 3 + 2]}`, i);
  const ids = loops[0].map((v) => vOf.get(`${mm.pos[v * 3]},${mm.pos[v * 3 + 1]},${mm.pos[v * 3 + 2]}`));
  if (ids.some((x) => x === undefined)) return { mesh: rest, made: 1 };
  for (const [a, b] of circ) { ids.push(pos.length / 3); pos.push(ctr[0] + a * U[0] + b * V[0], ctr[1] + a * U[1] + b * V[1], ctr[2] + a * U[2] + b * V[2]); }
  const idx = Array.from(rest.idx);
  const g = rest.groups ? Array.from(rest.groups) : null;
  const gStart = mm.groups ? mm.groups[start.t] : 0;
  for (let k = 0; k < tris.length; k += 3) {
    const [a, b, c] = [tris[k], tris[k + 1], tris[k + 2]];
    const A = flatPts[a], Bp = flatPts[b], C = flatPts[c];
    const ccw = (Bp[0] - A[0]) * (C[1] - A[1]) - (Bp[1] - A[1]) * (C[0] - A[0]) > 0;
    if (ccw) idx.push(ids[a], ids[b], ids[c]); else idx.push(ids[a], ids[c], ids[b]);
    g?.push(gStart);
  }
  return { mesh: makeMesh(pos, idx, g), made: 1 };
}

export function shellMesh(m0, { thickness, direction = 'inside', holes = [] } = {}, onStep = null) {
  const st = meshStats(m0);
  if (!st.closed) throw new Error(`Shell needs a closed mesh: this one has ${st.holes} hole${st.holes === 1 ? '' : 's'} (Repair or Make Closed Mesh first)`);
  if (!(thickness > 0)) throw new Error('Shell: the thickness must be more than 0');
  // the drain holes first, each one round however coarse the triangles there (holes on the same spot make one)
  let m = m0;
  const done = [];
  for (const hl of holes) {
    const r = (hl.diameter || 0.2) / 2;
    if (done.some((d) => Math.hypot(d.p[0] - hl.p[0], d.p[1] - hl.p[1], d.p[2] - hl.p[2]) < d.r + r)) continue;
    const h = drainHole(m, hl.p, r);
    if (!h.made) continue;
    m = h.mesh;
    done.push({ p: hl.p, r });
  }
  const nv = m.pos.length / 3;
  const dir = direction === 'outside' ? 1 : -1;
  // every corner moved the wall's thickness from each face round it (flat faces stay flat, corners square)
  const D = offsetVectors(m, dir * thickness);
  const pos = new Float32Array(nv * 6);
  pos.set(m.pos, 0);
  for (let i = 0; i < nv * 3; i++) pos[nv * 3 + i] = m.pos[i] + D[i];
  onStep?.(0.3);
  // the outer skin faces out, the inner one faces into the hollow; 'outside' grows the skin and the old one is the inside
  const nt = triCount(m);
  const idx = [];
  const groups = m.groups ? [] : null;
  const gTop = m.groups ? Math.max(-1, ...m.groups) + 1 : 0;
  for (let t = 0; t < nt; t++) {
    const a = m.idx[t * 3], b = m.idx[t * 3 + 1], c = m.idx[t * 3 + 2];
    if (dir < 0) { idx.push(a, b, c); idx.push(c + nv, b + nv, a + nv); } else { idx.push(a + nv, b + nv, c + nv); idx.push(c, b, a); }
    if (groups) groups.push(m.groups[t], gTop + m.groups[t]);
  }
  let out = makeMesh(pos, idx, groups);
  // bridge each hole's outer loop to its inner one (the same corners, offset)
  let made = 0;
  if (done.length) {
    const outer = dir < 0 ? (v) => v < nv : (v) => v >= nv;
    const add = [];
    for (const { verts, closed } of boundaryLoops(out)) {
      if (!closed || !verts.every(outer)) continue;
      const other = (v) => (v < nv ? v + nv : v - nv);
      for (let k = 0; k < verts.length; k++) {
        const a = verts[k], b = verts[(k + 1) % verts.length];
        add.push(b, a, other(a), b, other(a), other(b));
      }
      made++;
    }
    const idx2 = Array.from(out.idx).concat(add);
    const g2 = groups ? groups.concat(Array(add.length / 3).fill(gTop * 2 + 1)) : null;
    out = makeMesh(out.pos, idx2, g2);
  }
  onStep?.(0.6);
  const inner = subMesh(out, Array.from({ length: triCount(out) }, (_, i) => i).filter((t) => { const v = out.idx[t * 3]; return dir < 0 ? v >= nv : v < nv; }));
  const crossing = selfIntersections(inner, { limit: 5e6 }).size;
  onStep?.(1);
  return { mesh: out, crossing, holes: made };
}

export { mergeMeshes };
