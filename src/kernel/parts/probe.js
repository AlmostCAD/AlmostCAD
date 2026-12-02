// Fast line probes through solids (Fit to Hole measures the material a screw passes through). A boolean line ∩ solid
// per probe costs tens of milliseconds; here each body is triangulated once (cached per shape) and, per probe direction,
// its triangles are binned in a 2D grid across that direction, so a probe only tests the few triangles in its cell.
// Where the line enters and leaves the mesh gives the spans of material along it.
const meshes = new WeakMap(); // shape -> {pos: Float64Array, tri: Uint32Array, grids: Map(dirKey -> grid)}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Triangle mesh of a shape (fine enough for thickness probes: 0.001" chordal, 0.2 rad). */
function meshOf(shape) {
  let m = meshes.get(shape);
  if (!m) {
    const r = shape.mesh({ tolerance: 0.001, angularTolerance: 0.2 });
    m = { pos: Float64Array.from(r.vertices), tri: Uint32Array.from(r.triangles), grids: new Map() };
    meshes.set(shape, m);
  }
  return m;
}

/** Two unit axes across a direction. */
function across(d) {
  const u = norm(Math.abs(d[0]) < 0.9 ? cross(d, [1, 0, 0]) : cross(d, [0, 1, 0]));
  return [u, cross(d, u)];
}

/** The mesh's triangles binned by their shadow on the plane across direction d. */
function gridOf(m, d) {
  const key = d.map((x) => x.toFixed(6)).join(',');
  let g = m.grids.get(key);
  if (g) return g;
  const [u, v] = across(d);
  const n = m.tri.length / 3;
  const pu = new Float64Array(m.pos.length / 3), pv = new Float64Array(m.pos.length / 3);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < pu.length; i++) {
    const p = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
    pu[i] = dot(p, u); pv[i] = dot(p, v);
    u0 = Math.min(u0, pu[i]); u1 = Math.max(u1, pu[i]); v0 = Math.min(v0, pv[i]); v1 = Math.max(v1, pv[i]);
  }
  const N = Math.max(1, Math.min(256, Math.ceil(Math.sqrt(n / 3))));
  const su = (u1 - u0) / N || 1, sv = (v1 - v0) / N || 1;
  const cells = Array.from({ length: N * N }, () => []);
  const ci = (x, lo, s) => Math.max(0, Math.min(N - 1, Math.floor((x - lo) / s)));
  for (let t = 0; t < n; t++) {
    const a = m.tri[t * 3], b = m.tri[t * 3 + 1], c = m.tri[t * 3 + 2];
    const iu0 = ci(Math.min(pu[a], pu[b], pu[c]) - 1e-9, u0, su), iu1 = ci(Math.max(pu[a], pu[b], pu[c]) + 1e-9, u0, su);
    const iv0 = ci(Math.min(pv[a], pv[b], pv[c]) - 1e-9, v0, sv), iv1 = ci(Math.max(pv[a], pv[b], pv[c]) + 1e-9, v0, sv);
    for (let i = iu0; i <= iu1; i++) for (let j = iv0; j <= iv1; j++) cells[i * N + j].push(t);
  }
  g = { u, v, u0, v0, su, sv, N, cells };
  m.grids.set(key, g);
  return g;
}

/**
 * Spans [s0, s1] of material along the line o + s·d (d unit) for s in [0, len], from where the line enters and leaves
 * the shape's mesh. Hits on a shared triangle edge are merged; an unbalanced count closes at the last hit.
 */
export function lineSpans(shape, o, d, len) {
  const m = meshOf(shape);
  const g = gridOf(m, d);
  const qu = dot(o, g.u), qv = dot(o, g.v);
  const iu = Math.floor((qu - g.u0) / g.su), iv = Math.floor((qv - g.v0) / g.sv);
  if (iu < 0 || iv < 0 || iu >= g.N || iv >= g.N) return [];
  const hits = [];
  const P = (k) => [m.pos[k * 3], m.pos[k * 3 + 1], m.pos[k * 3 + 2]];
  for (const t of g.cells[iu * g.N + iv]) {
    const a = P(m.tri[t * 3]), b = P(m.tri[t * 3 + 1]), c = P(m.tri[t * 3 + 2]);
    // Möller–Trumbore against the infinite line
    const e1 = sub(b, a), e2 = sub(c, a);
    const pv = cross(d, e2);
    const det = dot(e1, pv);
    if (Math.abs(det) < 1e-14) continue; // the line runs along the triangle
    const inv = 1 / det;
    const tv = sub(o, a);
    const bu = dot(tv, pv) * inv;
    if (bu < -1e-9 || bu > 1 + 1e-9) continue;
    const qvec = cross(tv, e1);
    const bv = dot(d, qvec) * inv;
    if (bv < -1e-9 || bu + bv > 1 + 1e-9) continue;
    const s = dot(e2, qvec) * inv;
    hits.push({ s, enter: dot(cross(e1, e2), d) < 0 });
  }
  hits.sort((x, y) => x.s - y.s);
  // one crossing per surface: a hit on an edge shared by two triangles counts once
  const xs = [];
  for (const h of hits) { const last = xs[xs.length - 1]; if (!last || h.s - last.s > 1e-7 || h.enter !== last.enter) xs.push(h); }
  const spans = [];
  let depth = 0, start = 0;
  for (const h of xs) {
    if (h.enter) { if (depth === 0) start = h.s; depth++; } else if (depth > 0) { depth--; if (depth === 0) spans.push([start, h.s]); } else spans.push([-Infinity, h.s]); // the line started inside
  }
  return spans.map(([s0, s1]) => [Math.max(0, s0), Math.min(len, s1)]).filter(([s0, s1]) => s1 > s0);
}
