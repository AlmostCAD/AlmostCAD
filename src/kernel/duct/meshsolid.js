// A JDuctCAM fitting's own 3D (its /api/mesh: the sheet metal as thin triangles, piece by piece) as a JDCAD body: each
// piece's sheet is given its wall thickness (grown outward along the surface's normals, as JDCAD's own duct grows
// its walls outward from the inside sizes) and closed into a solid; the pieces make one body.
//
//   meshSolid({ vertices: [[x, y, z]], faces: [[i, j, k]], normals?: [[nx, ny, nz]] (per face, outward),
//               pieces?: [name per face] }, T) -> { shape, pieces, warnings }
//
// A piece made of flat panels (a rectangular duct's sides, a hood's faces) is one thin plate per panel: the panel's
// triangles that lie in one plane, joined into one face by their outline, grown along their normal - flat faces, no
// triangle lines across them. A curved piece (gores, cones) is grown as one closed sheet; one whose sheet does not
// close (a fold where three faces meet, a sheet that touches itself) is one thin prism per triangle: the same metal,
// more faces.
import { R, volumeOf } from '../occ.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 0]; };

/** The largest mesh JDCAD builds (triangles): past it the fitting is too fine to be a body. */
export const MAX_TRIANGLES = 12000;

function checkMesh(m) {
  if (!m || !Array.isArray(m.vertices) || !Array.isArray(m.faces)) throw new Error('AlmostCAM gave no 3D for this fitting');
  if (!m.faces.length) throw new Error('AlmostCAM\'s 3D of this fitting is empty');
  if (m.faces.length > MAX_TRIANGLES) throw new Error(`AlmostCAM's 3D of this fitting has ${m.faces.length} triangles (at most ${MAX_TRIANGLES})`);
  const n = m.vertices.length;
  for (const v of m.vertices) if (!Array.isArray(v) || v.length < 3 || !v.slice(0, 3).every(Number.isFinite)) throw new Error('AlmostCAM\'s 3D has a bad point');
  for (const f of m.faces) if (!Array.isArray(f) || f.length !== 3 || !f.every((i) => Number.isInteger(i) && i >= 0 && i < n)) throw new Error('AlmostCAM\'s 3D has a bad triangle');
}

/** One thin prism on a triangle (its face normal, outward by T). */
function prism(a, b, c, T) {
  const n = norm(cross(sub(b, a), sub(c, a)));
  if (dot(n, n) < 0.5) return null;
  const A = add(a, mul(n, T)), B = add(b, mul(n, T)), C = add(c, mul(n, T));
  return R.makeSolid([[a, c, b], [A, B, C], [a, b, B, A], [b, c, C, B], [c, a, A, C]].map((p) => R.makePolygon(p)));
}

/** A shape's solids (a compound from sewing several shells -> each shell closed). */
function solidsFrom(shape) {
  const t = shape?.constructor?.name;
  if (t === 'Solid') return [shape];
  return [];
}

/**
 * One piece: weld its points, grow the sheet outward by T along the averaged normals, close it round its free edges.
 * -> [solids] (empty when it does not close).
 */
/**
 * The triangles of a piece that lie in one plane and touch along their edges: [{ tris: [index], n }] (n the plane's
 * unit normal).
 */
function planarGroups(P, tris) {
  const nOf = tris.map(([a, b, c]) => norm(cross(sub(P[b], P[a]), sub(P[c], P[a]))));
  const byEdge = new Map();
  tris.forEach(([a, b, c], i) => { for (const [u, v] of [[a, b], [b, c], [c, a]]) { const k = u < v ? `${u},${v}` : `${v},${u}`; (byEdge.get(k) || byEdge.set(k, []).get(k)).push(i); } });
  const group = new Array(tris.length).fill(-1);
  const out = [];
  for (let i = 0; i < tris.length; i++) {
    if (group[i] >= 0) continue;
    const g = { tris: [], n: nOf[i] };
    const d0 = dot(nOf[i], P[tris[i][0]]);
    const stack = [i];
    group[i] = out.length;
    while (stack.length) {
      const t = stack.pop();
      g.tris.push(t);
      const [a, b, c] = tris[t];
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        for (const o of byEdge.get(u < v ? `${u},${v}` : `${v},${u}`) || []) {
          if (group[o] >= 0 || dot(nOf[o], g.n) < 1 - 1e-6 || Math.abs(dot(g.n, P[tris[o][2]]) - d0) > 1e-4 || Math.abs(dot(g.n, P[tris[o][0]]) - d0) > 1e-4 || Math.abs(dot(g.n, P[tris[o][1]]) - d0) > 1e-4) continue;
          group[o] = out.length;
          stack.push(o);
        }
      }
    }
    out.push(g);
  }
  return out;
}

/** Do the piece's flat bits turn gently into each other (a gored or rolled surface: under 30° at every edge)? */
function smooth(P, tris, groups) {
  const gOf = new Array(tris.length);
  groups.forEach((g, gi) => { for (const t of g.tris) gOf[t] = gi; });
  const byEdge = new Map();
  tris.forEach(([a, b, c], i) => { for (const [u, v] of [[a, b], [b, c], [c, a]]) { const k = u < v ? `${u},${v}` : `${v},${u}`; (byEdge.get(k) || byEdge.set(k, []).get(k)).push(i); } });
  for (const ts of byEdge.values()) {
    if (ts.length !== 2 || gOf[ts[0]] === gOf[ts[1]]) continue;
    if (dot(groups[gOf[ts[0]]].n, groups[gOf[ts[1]]].n) < Math.cos(Math.PI / 6)) return false;
  }
  return true;
}

/** A flat panel's outline (one loop, in its triangles' winding) or null (a panel with a hole, or folded on itself). */
function panelLoop(P, tris, idxs) {
  const count = new Map();
  for (const t of idxs) {
    const [a, b, c] = tris[t];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = u < v ? `${u},${v}` : `${v},${u}`;
      const e = count.get(k);
      if (e) e.n++; else count.set(k, { n: 1, u, v });
    }
  }
  const next = new Map();
  for (const e of count.values()) {
    if (e.n !== 1) continue;
    if (next.has(e.u)) return null;
    next.set(e.u, e.v);
  }
  if (next.size < 3) return null;
  const start = next.keys().next().value;
  const loop = [start];
  for (let v = next.get(start), n = 0; v !== start; v = next.get(v), n++) {
    if (v == null || n > next.size) return null;
    loop.push(v);
  }
  if (loop.length !== next.size) return null;
  // corners only (points along a straight edge dropped)
  const pts = loop.map((i) => P[i]);
  const keep = pts.filter((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
    return Math.hypot(...cross(sub(p, a), sub(b, p))) > 1e-9 * Math.max(1, Math.hypot(...sub(b, a)) ** 2);
  });
  return keep.length >= 3 ? keep : null;
}

/** One flat panel grown by T along its normal: a solid, or null. */
function plate(loop, n, T) {
  const Q = loop.map((p) => add(p, mul(n, T)));
  const faces = [loop.slice().reverse(), Q];
  for (let i = 0; i < loop.length; i++) { const j = (i + 1) % loop.length; faces.push([loop[i], loop[j], Q[j], Q[i]]); }
  try {
    const s = R.makeSolid(faces.map((f) => R.makePolygon(f)));
    return s?.constructor?.name === 'Solid' && volumeOf(s) > 0 ? s : null;
  } catch { return null; }
}

function closedPiece(P, tris, faceN, T) {
  // a fold (an edge three faces share) or a sheet folded onto itself cannot be grown this way
  const edges = new Map();
  for (const [a, b, c] of tris) {
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = u < v ? `${u},${v}` : `${v},${u}`;
      const e = edges.get(k);
      if (e) e.push([u, v]); else edges.set(k, [[u, v]]);
    }
  }
  for (const [, e] of edges) if (e.length > 2 || (e.length === 2 && e[0][0] === e[1][0])) return [];
  const N = P.map(() => [0, 0, 0]);
  tris.forEach(([a, b, c], i) => {
    const n = cross(sub(P[b], P[a]), sub(P[c], P[a]));
    for (const v of [a, b, c]) { N[v][0] += n[0]; N[v][1] += n[1]; N[v][2] += n[2]; }
    void faceN[i];
  });
  const nl = N.map(norm);
  // a point where the sheet turns too sharply for one offset (a crease): the prisms are surer
  for (let i = 0; i < tris.length; i++) {
    const [a, b, c] = tris[i];
    const n = norm(cross(sub(P[b], P[a]), sub(P[c], P[a])));
    for (const v of [a, b, c]) if (dot(nl[v], n) < 0.5) return [];
  }
  const Q = P.map((p, i) => add(p, mul(nl[i], T)));
  const polys = [];
  for (const [a, b, c] of tris) { polys.push([P[a], P[c], P[b]], [Q[a], Q[b], Q[c]]); }
  for (const [, e] of edges) {
    if (e.length !== 1) continue;
    const [u, v] = e[0];
    // the wall along a free edge, as two triangles (always flat)
    polys.push([P[u], P[v], Q[v]], [P[u], Q[v], Q[u]]);
  }
  let shape;
  try { shape = R.makeSolid(polys.map((p) => R.makePolygon(p))); } catch { return []; }
  const out = solidsFrom(shape);
  if (!out.length || out.some((s) => !(volumeOf(s) > 0))) return [];
  return out;
}

export function meshSolid(m, T) {
  checkMesh(m);
  if (!(T > 0)) throw new Error('A wall thickness is needed (the gauge)');
  const warnings = [];
  const byPiece = new Map();
  m.faces.forEach((f, i) => {
    const k = String(m.pieces?.[i] ?? 'PIECE');
    if (!byPiece.has(k)) byPiece.set(k, []);
    byPiece.get(k).push(i);
  });
  const solids = [];
  const pieces = [];
  for (const [name, idxs] of byPiece) {
    // weld the piece's points (JDuctCAM gives every triangle its own three)
    const key = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`;
    const at = new Map(), P = [];
    const tris = [];
    const fn = [];
    for (const i of idxs) {
      const t = m.faces[i].map((vi) => {
        const p = m.vertices[vi];
        const k = key(p);
        if (!at.has(k)) { at.set(k, P.length); P.push([+p[0], +p[1], +p[2]]); }
        return at.get(k);
      });
      if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
      // JDuctCAM's normal is outward: wind the triangle to it
      const n = m.normals?.[i];
      const g = cross(sub(P[t[1]], P[t[0]]), sub(P[t[2]], P[t[0]]));
      if (n && dot(g, n) < 0) t.reverse();
      tris.push(t);
      fn.push(n || null);
    }
    if (!tris.length) continue;
    // curved (gentle turns everywhere): one closed sheet; flat panels (or a sheet that would not close): one plate a
    // panel, a prism for each odd triangle
    const groups = planarGroups(P, tris);
    let got = smooth(P, tris, groups) ? closedPiece(P, tris, fn, T) : [];
    if (!got.length) {
      for (const g of groups) {
        const loop = g.tris.length > 1 ? panelLoop(P, tris, g.tris) : null;
        const s = loop ? plate(loop, g.n, T) : null;
        if (s) { got.push(s); continue; }
        for (const t of g.tris) { try { const q = prism(P[tris[t][0]], P[tris[t][1]], P[tris[t][2]], T); if (q) got.push(q); } catch { /* a sliver */ } }
      }
    }
    if (!got.length) {
      got = [];
      for (const [a, b, c] of tris) { try { const s = prism(P[a], P[b], P[c], T); if (s) got.push(s); } catch { /* a sliver */ } }
      if (!got.length) { warnings.push(`${name}: no metal could be made of it`); continue; }
    }
    solids.push(...got);
    pieces.push({ name, solids: got.length });
  }
  if (!solids.length) throw new Error('AlmostCAM\'s 3D of this fitting could not be made into a body');
  const shape = solids.length === 1 ? solids[0] : R.compoundShapes(solids);
  return { shape, pieces, warnings };
}
