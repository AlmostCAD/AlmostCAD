// MANUFACTURE (CAM): a setup's machining context. Pure (no DOM): from the kernel's camModel bodies (world inches) and the
// setup (doc.data.cam), the work coordinate system, the model and fixtures in it, the stock, and what the toolpaths are
// worked out on - the grid down the tool axis with the model's, the fixtures' and the stock's top at each cell, the
// holes and bosses (round faces along the tool axis), and for a lathe the turned profile (the model's radius along Z).
//
//   wcsOf(setup, bodies)       -> { O, X, Y, Z, box (model box in the WCS), stock }   (no grid: quick, for the canvas)
//   buildContext(setup, bodies, { pad }) -> ctx (see below)
import { makeGrid, heightMap, NONE, cx, cy } from './grid.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => a.map((v) => v * s);

export const AXES = { '+Z': [0, 0, 1], '-Z': [0, 0, -1], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+X': [1, 0, 0], '-X': [-1, 0, 0] };
export const AXIS_WORDS = { '+Z': 'Z up (+Z)', '-Z': 'Z down (-Z)', '+Y': 'Along +Y', '-Y': 'Along -Y', '+X': 'Along +X', '-X': 'Along -X' };
// the box points the origin can sit on: top / center / bottom of the box, and where on that level
export const BOX_LEVELS = { top: 'Top', middle: 'Middle', bottom: 'Bottom' };
export const BOX_SPOTS = { 'front-left': 'Front left', 'front': 'Front', 'front-right': 'Front right', 'left': 'Left', 'center': 'Center', 'right': 'Right', 'back-left': 'Back left', 'back': 'Back', 'back-right': 'Back right' };
export const TURN_ORIGINS = { 'model-front': 'Model front face', 'stock-front': 'Stock front face', 'model-back': 'Model back face' };

/** The WCS axes before the origin: Z the tool axis (a mill: up out of the part; a lathe: the spindle, + toward the tailstock). */
export function axesOf(wcs = {}) {
  const Z = AXES[wcs.zAxis] || AXES['+Z'];
  let Xw = AXES[wcs.xAxis] || null;
  if (!Xw || Math.abs(dot(Xw, Z)) > 0.5) Xw = Math.abs(Z[0]) > 0.5 ? [0, 1, 0] : [1, 0, 0];
  if (wcs.flipX) Xw = mul(Xw, -1);
  const X = norm(sub(Xw, mul(Z, dot(Xw, Z))));
  const Y = cross(Z, X);
  return { X, Y, Z };
}

/** Points [x, y, z, ...] (world) put into a frame (O, X, Y, Z). */
export function toFrame(P, f) {
  const out = new Float32Array(P.length);
  const { O, X, Y, Z } = f;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i] - O[0], y = P[i + 1] - O[1], z = P[i + 2] - O[2];
    out[i] = x * X[0] + y * X[1] + z * X[2];
    out[i + 1] = x * Y[0] + y * Y[1] + z * Y[2];
    out[i + 2] = x * Z[0] + y * Z[1] + z * Z[2];
  }
  return out;
}
export const fromFrame = (f, p) => add(add(add(f.O, mul(f.X, p[0])), mul(f.Y, p[1])), mul(f.Z, p[2]));

function boxOfPoints(P, box = null) {
  const b = box || { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  for (let i = 0; i < P.length; i += 3) {
    if (P[i] < b.x0) b.x0 = P[i]; if (P[i] > b.x1) b.x1 = P[i];
    if (P[i + 1] < b.y0) b.y0 = P[i + 1]; if (P[i + 1] > b.y1) b.y1 = P[i + 1];
    if (P[i + 2] < b.z0) b.z0 = P[i + 2]; if (P[i + 2] > b.z1) b.z1 = P[i + 2];
  }
  return b;
}
const num = (v, d) => (Number.isFinite(+v) ? +v : d);

/** The setup's model bodies and fixture bodies out of the kernel's list (model: the picked ones, else every body that is no fixture). */
export function splitBodies(setup, bodies) {
  const fx = new Set(setup.fixtures || []);
  const pick = setup.model?.length ? new Set(setup.model) : null;
  const model = bodies.filter((b) => b.positions && !fx.has(b.id) && (!pick || pick.has(b.id)) && b.id !== setup.stock?.body);
  const fixtures = bodies.filter((b) => b.positions && fx.has(b.id));
  const stockBody = setup.stock?.mode === 'body' ? bodies.find((b) => b.id === setup.stock.body && b.positions) || null : null;
  return { model, fixtures, stockBody };
}

/**
 * The WCS and the stock (no grid): the model's box in the oriented axes, the stock round it (offsets), the origin on
 * the box point asked for. stock: { mode 'box' | 'cylinder' | 'body', box { x0..z1 }, r (cylinder), axis (lathe 'z') }.
 */
export function wcsOf(setup, bodies) {
  const { model, stockBody } = splitBodies(setup, bodies);
  if (!model.length) throw new Error('The setup has no model: pick the bodies to machine (Model)');
  const ax = axesOf(setup.wcs);
  const f0 = { O: [0, 0, 0], ...ax };
  let mb = null;
  for (const b of model) mb = boxOfPoints(toFrame(b.positions, f0), mb);
  const st = setup.stock || {};
  const turn = setup.kind === 'turn';
  let sb, r = null, ccx = null, ccy = null, partR = null;
  if (turn) {
    // a lathe: a bar round the model's axis (the box's middle), longer at the front (facing stock) and the back (grip)
    ccx = (mb.x0 + mb.x1) / 2; ccy = (mb.y0 + mb.y1) / 2;
    let R = 0;
    for (const b of model) { const P = toFrame(b.positions, f0); for (let i = 0; i < P.length; i += 3) R = Math.max(R, Math.hypot(P[i] - ccx, P[i + 1] - ccy)); }
    partR = R; // (0.118.1 B9) the part's largest radius: a bar given thinner than the part is refused (cam ai.js)
    r = st.diameter > 0 ? st.diameter / 2 : R + num(st.radial, 0.0625);
    sb = { x0: ccx - r, x1: ccx + r, y0: ccy - r, y1: ccy + r, z0: mb.z0 - num(st.back, 1.5), z1: mb.z1 + num(st.front, 0.05) };
  } else if (st.mode === 'body' && stockBody) {
    sb = boxOfPoints(toFrame(stockBody.positions, f0));
  } else if (st.mode === 'cylinder') {
    ccx = (mb.x0 + mb.x1) / 2; ccy = (mb.y0 + mb.y1) / 2;
    r = Math.hypot(mb.x1 - mb.x0, mb.y1 - mb.y0) / 2 + num(st.radial, 0.0625);
    sb = { x0: ccx - r, x1: ccx + r, y0: ccy - r, y1: ccy + r, z0: mb.z0 - num(st.bottom, 0), z1: mb.z1 + num(st.top, 0.05) };
  } else {
    const s = num(st.side, 0.0625);
    sb = { x0: mb.x0 - s, x1: mb.x1 + s, y0: mb.y0 - s, y1: mb.y1 + s, z0: mb.z0 - num(st.bottom, 0), z1: mb.z1 + num(st.top, 0.05) };
  }
  // the origin
  const w = setup.wcs || {};
  let o;
  if (turn) {
    const zf = w.origin === 'stock-front' ? sb.z1 : w.origin === 'model-back' ? mb.z0 : mb.z1;
    o = [ccx, ccy, zf];
  } else {
    const box = w.origin === 'model' ? mb : sb;
    const spot = BOX_SPOTS[w.spot] ? w.spot : 'front-left';
    const lvl = BOX_LEVELS[w.level] ? w.level : 'top';
    const xo = /left/.test(spot) ? box.x0 : /right/.test(spot) ? box.x1 : (box.x0 + box.x1) / 2;
    const yo = /front/.test(spot) ? box.y0 : /back/.test(spot) ? box.y1 : (box.y0 + box.y1) / 2;
    const zo = lvl === 'top' ? box.z1 : lvl === 'bottom' ? box.z0 : (box.z0 + box.z1) / 2;
    o = [xo, yo, zo];
  }
  const O = add(add(mul(ax.X, o[0]), mul(ax.Y, o[1])), mul(ax.Z, o[2]));
  const sh = (b) => ({ x0: b.x0 - o[0], x1: b.x1 - o[0], y0: b.y0 - o[1], y1: b.y1 - o[1], z0: b.z0 - o[2], z1: b.z1 - o[2] });
  const stock = { mode: turn ? 'cylinder' : st.mode === 'body' && stockBody ? 'body' : st.mode === 'cylinder' ? 'cylinder' : 'box', box: sh(sb), r, c: r ? [ccx - o[0], ccy - o[1]] : null, ...(turn ? { partR } : {}) };
  return { O, ...ax, box: sh(mb), stock, turn };
}

/**
 * Everything the toolpaths and the simulation read for one setup:
 *   { kind, frame { O, X, Y, Z }, box (model), stock, fixtureBox, g (grid), M (model top), F (fixture top), S0 (stock
 *     top: NONE outside the stock), tris { pos, idx } (the model in the WCS), bodies [{ id, faceRanges, edges (WCS
 *     polylines by edge index), triStart }], holes, bosses, turn (lathe: { dz, z0, R (radius by z), bores, rStock, zFront, zBack }) }
 */
export function buildContext(setup, bodies, { pad = 1.25, res = null } = {}) {
  const w = wcsOf(setup, bodies);
  const { model, fixtures, stockBody } = splitBodies(setup, bodies);
  const frame = { O: w.O, X: w.X, Y: w.Y, Z: w.Z };
  // the model's triangles in one list, in the WCS
  let nv = 0, ni = 0;
  for (const b of model) { nv += b.positions.length; ni += b.indices.length; }
  const pos = new Float32Array(nv), idx = new Uint32Array(ni);
  const parts = [];
  let ov = 0, oi = 0;
  for (const b of model) {
    const P = toFrame(b.positions, frame);
    pos.set(P, ov);
    const base = ov / 3;
    for (let i = 0; i < b.indices.length; i++) idx[oi + i] = b.indices[i] + base;
    const E = b.edgePositions ? toFrame(b.edgePositions, frame) : new Float32Array(0);
    const edges = [];
    const ER = b.edgeRanges || [];
    for (let e = 0; e < ER.length / 2; e++) {
      const s = ER[e * 2], c = ER[e * 2 + 1];
      if (s < 0 || !c) { edges.push(null); continue; }
      const pts = [];
      for (let k = s; k < s + c; k++) pts.push([E[k * 3], E[k * 3 + 1], E[k * 3 + 2]]);
      edges.push(pts);
    }
    parts.push({ id: b.id, name: b.name, faceRanges: b.faceRanges, faceTypes: b.faceTypes, triStart: oi, edges, cyls: b.cyls || [], planes: b.planes || [] });
    ov += b.positions.length; oi += b.indices.length;
  }
  const ctx = { kind: setup.kind === 'turn' ? 'turn' : 'mill', frame, box: w.box, stock: w.stock, tris: { pos, idx }, bodies: parts };
  // round faces along the tool axis: holes (concave) and bosses (convex), in the WCS
  ctx.holes = []; ctx.bosses = [];
  for (const b of parts) {
    for (const c of b.cyls) {
      const ad = dot(c.ax, frame.Z);
      if (Math.abs(ad) < 0.9999) continue;
      const o = [dot(sub(c.o, frame.O), frame.X), dot(sub(c.o, frame.O), frame.Y), dot(sub(c.o, frame.O), frame.Z)];
      const za = o[2] + c.lo * ad, zb = o[2] + c.hi * ad;
      const rec = { body: b.id, face: c.face, x: o[0], y: o[1], r: c.r, d: 2 * c.r, zTop: Math.max(za, zb), zBottom: Math.min(za, zb), sweep: c.sweep };
      (c.convex ? ctx.bosses : ctx.holes).push(rec);
    }
  }
  ctx.holes = mergeRounds(ctx.holes);
  ctx.bosses = mergeRounds(ctx.bosses);
  if (ctx.kind === 'turn') { ctx.turn = turnProfile(ctx, w.stock, setup); return ctx; }
  // the grid: the stock and a pad round it for the tools to go round the outside
  const sbx = w.stock.box;
  const maxDim = Math.max(sbx.x1 - sbx.x0, sbx.y1 - sbx.y0) + 2 * pad;
  const r0 = res || Math.max(0.004, Math.min(0.03, maxDim / 700));
  const g = makeGrid(sbx.x0 - pad, sbx.y0 - pad, sbx.x1 + pad, sbx.y1 + pad, r0);
  ctx.g = g;
  ctx.M = heightMap(g, pos, idx);
  // fixtures (vise jaws, clamps): what the tool and its holder must miss
  ctx.F = new Float32Array(g.N).fill(NONE);
  ctx.fixtureBox = null;
  for (const b of fixtures) {
    const P = toFrame(b.positions, frame);
    heightMap(g, P, b.indices, ctx.F);
    ctx.fixtureBox = boxOfPoints(P, ctx.fixtureBox);
  }
  // the stock's top at each cell
  const S0 = new Float32Array(g.N).fill(NONE);
  if (w.stock.mode === 'body' && stockBody) heightMap(g, toFrame(stockBody.positions, frame), stockBody.indices, S0);
  else {
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const x = cx(g, i), y = cy(g, j);
      const inside = w.stock.mode === 'cylinder' ? Math.hypot(x - w.stock.c[0], y - w.stock.c[1]) <= w.stock.r : x >= sbx.x0 && x <= sbx.x1 && y >= sbx.y0 && y <= sbx.y1;
      if (inside) S0[j * g.nx + i] = sbx.z1;
    }
  }
  ctx.S0 = S0;
  ctx.fieldCache = new Map();
  return ctx;
}

/** Round faces split by the kernel (two halves of one hole) as one, each with the angle it covers. */
function mergeRounds(list) {
  const out = [];
  for (const h of list) {
    const m = out.find((o) => Math.abs(o.x - h.x) < 1e-4 && Math.abs(o.y - h.y) < 1e-4 && Math.abs(o.r - h.r) < 1e-4 && h.zBottom < o.zTop + 1e-4 && h.zTop > o.zBottom - 1e-4);
    if (m) { m.zTop = Math.max(m.zTop, h.zTop); m.zBottom = Math.min(m.zBottom, h.zBottom); m.sweep = Math.min(2 * Math.PI, m.sweep + h.sweep); m.faces.push(h.face); }
    else out.push({ ...h, faces: [h.face] });
  }
  return out.filter((h) => h.sweep > Math.PI * 1.5);
}

/**
 * A lathe's turned profile: the model's largest radius about the spindle (Z through the stock's middle) every dz along
 * Z, its holes on the axis (bores), the bar it is turned from.
 */
function turnProfile(ctx, stock, setup) {
  const { pos, idx } = ctx.tris;
  const [ax, ay] = stock.c;
  const z0 = ctx.box.z0, z1 = ctx.box.z1;
  const dz = Math.max(0.001, Math.min(0.005, (z1 - z0) / 4000));
  const n = Math.max(2, Math.round((z1 - z0) / dz) + 1);
  const R = new Float32Array(n).fill(0);
  const P = (k) => [pos[k * 3] - ax, pos[k * 3 + 1] - ay, pos[k * 3 + 2]];
  for (let t = 0; t < idx.length; t += 3) {
    const v = [P(idx[t]), P(idx[t + 1]), P(idx[t + 2])].sort((a, b) => a[2] - b[2]);
    const lo = v[0][2], hi = v[2][2];
    const k0 = Math.max(0, Math.ceil((lo - z0) / dz - 1e-9)), k1 = Math.min(n - 1, Math.floor((hi - z0) / dz + 1e-9));
    for (let k = k0; k <= k1; k++) {
      const z = z0 + k * dz;
      // where the plane z cuts the triangle: its ends' radii (the radius is largest at an end of a straight piece)
      const pts = [];
      const cut = (a, b) => { if ((a[2] - z) * (b[2] - z) <= 0 && a[2] !== b[2]) { const s = (z - a[2]) / (b[2] - a[2]); pts.push(Math.hypot(a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1]))); } };
      cut(v[0], v[2]); cut(v[0], v[1]); cut(v[1], v[2]);
      for (const a of v) if (Math.abs(a[2] - z) < 1e-9) pts.push(Math.hypot(a[0], a[1]));
      for (const r of pts) if (r > R[k]) R[k] = r;
    }
  }
  const bores = ctx.holes.filter((h) => Math.hypot(h.x - ax, h.y - ay) < 1e-3).map((h) => ({ r: h.r, z0: h.zBottom, z1: h.zTop }));
  const grooves = [];
  return { dz, z0, n, R, bores, grooves, rStock: stock.r, zFront: stock.box.z1, zBack: stock.box.z0, axis: [ax, ay], chuck: setup.chuck || null };
}

/** The model's turned radius at z (0 off the model). */
export function radiusAt(tp, z) {
  const f = (z - tp.z0) / tp.dz;
  if (f < 0 || f > tp.n - 1) return 0;
  const k = Math.floor(f), t = f - k;
  return k + 1 < tp.n ? tp.R[k] * (1 - t) + tp.R[k + 1] * t : tp.R[k];
}

// ------------------------------------------------------------------ the material at a level (shared by the milling ops)
/**
 * The model's shadow at level z seen from above (what a tool going down to z must stay out of) as a signed distance
 * field: free cells hold how far they are from the material (exact near the material's edges within `band`),
 * material cells a negative number. leaveA raises the model (axial stock to leave). Cached per level.
 */
export function levelField(ctx, z, { leaveA = 0, band = 0.5, signedField }) {
  const key = `${z.toFixed(5)}|${leaveA.toFixed(5)}|${band.toFixed(3)}`;
  const hit = ctx.fieldCache.get(key);
  if (hit) return hit;
  const { g, M } = ctx;
  const zz = z - leaveA + 1e-6;
  const material = (k) => M[k] > zz;
  // the edges of the shadow: each triangle's part above z, flattened; edges with material on both sides dropped
  const { pos, idx } = ctx.tris;
  const segs = [];
  const side = (x, y) => { const i = Math.floor((x - g.x0) / g.res), j = Math.floor((y - g.y0) / g.res); return i >= 0 && j >= 0 && i < g.nx && j < g.ny ? M[j * g.nx + i] > zz : false; };
  const o = 0.75 * g.res;
  const keep = (ax, ay, bx, by) => {
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 1e-9) return;
    const nx = -(by - ay) / L * o, ny = (bx - ax) / L * o, mx = (ax + bx) / 2, my = (ay + by) / 2;
    if (side(mx + nx, my + ny) && side(mx - nx, my - ny)) return;
    segs.push(ax, ay, bx, by);
  };
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]].map((k) => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]);
    if (Math.max(v[0][2], v[1][2], v[2][2]) <= zz) continue;
    // the triangle clipped to z >= zz
    const poly = [];
    for (let a = 0; a < 3; a++) {
      const p = v[a], q = v[(a + 1) % 3];
      const pin = p[2] > zz, qin = q[2] > zz;
      if (pin) poly.push(p);
      if (pin !== qin) { const s = (zz - p[2]) / (q[2] - p[2]); poly.push([p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1]), zz]); }
    }
    for (let a = 0; a < poly.length; a++) { const p = poly[a], q = poly[(a + 1) % poly.length]; keep(p[0], p[1], q[0], q[1]); }
  }
  const F = signedField(g, material, segs, band);
  const out = { F, material, z };
  if (ctx.fieldCache.size > 80) ctx.fieldCache.clear();
  ctx.fieldCache.set(key, out);
  return out;
}

/** The cells a face's triangles cover (a floor picked for a pocket), as a mask. */
export function faceCells(ctx, bodyId, face) {
  const b = ctx.bodies.find((x) => x.id === bodyId);
  const out = [];
  if (!b) return out;
  const s = b.faceRanges[face * 2], c = b.faceRanges[face * 2 + 1];
  if (s < 0) return out;
  const { pos, idx } = ctx.tris;
  const g = ctx.g;
  const sub = { pos, idx: idx.subarray(b.triStart + s, b.triStart + s + c) };
  const H = heightMap(g, sub.pos, sub.idx);
  let zsum = 0, n = 0, nz = 0;
  for (let k = 0; k < g.N; k++) if (H[k] > NONE / 2) { out.push(k); zsum += H[k]; n++; }
  // its normal from the triangles (a floor faces up)
  for (let t = 0; t < sub.idx.length; t += 3) {
    const a = sub.idx[t] * 3, bq = sub.idx[t + 1] * 3, q = sub.idx[t + 2] * 3;
    nz += (pos[bq] - pos[a]) * (pos[q + 1] - pos[a + 1]) - (pos[bq + 1] - pos[a + 1]) * (pos[q] - pos[a]);
  }
  out.z = n ? zsum / n : null;
  out.up = nz > 0;
  return out;
}
