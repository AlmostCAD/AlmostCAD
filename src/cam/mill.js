// MANUFACTURE (CAM): the milling operations' toolpaths (3-axis, the tool down the WCS's Z). Pure: (ctx, op params,
// tool) -> { moves, warnings, info }. ctx is model.js's buildContext; P the operation's numbers (expressions already
// worked out, heights as { from, offset }); lengths inches, angles degrees.
//
//   2D   face, adaptive2d (constant engagement), pocket2d, contour2d (tabs, leads, ramp, depths, finishing, comp),
//        slot, trace, bore, thread (thread milling), chamfer
//   3D   adaptive3d, pocket3d (clearing by levels), parallel, contour3d (waterline), scallop (finishing on the model
//        surface: the tool's centre surface worked out by dropping the tool on the model)
//   drill  drill / dwell / peck / chip break / tap / bore / bore and stop cycles, holes found by diameter
import { NONE, cx, cy, isoLines, geodesic, floodFrom, simplify, sample, edt, signedField, polyLength, rotateLoop, Heap } from './grid.js';
import { levelField, faceCells } from './model.js';
import { PathBuilder } from './toolpath.js';
import { threadRow, nearestThread } from '../parts/threads.js';

const EPS = 1e-6;
export const MILL_OPS = ['face', 'adaptive2d', 'pocket2d', 'contour2d', 'slot', 'trace', 'thread', 'bore', 'chamfer', 'drill', 'adaptive3d', 'pocket3d', 'parallel', 'contour3d', 'scallop'];
export const OP_WORDS = {
  face: 'Face', adaptive2d: '2D Adaptive', pocket2d: '2D Pocket', contour2d: '2D Contour', slot: 'Slot', trace: 'Trace', thread: 'Thread', bore: 'Bore', chamfer: '2D Chamfer', drill: 'Drill',
  adaptive3d: 'Adaptive Clearing', pocket3d: 'Pocket Clearing', parallel: 'Parallel', contour3d: 'Contour', scallop: 'Scallop',
  tface: 'Face', trough: 'Profile Roughing', tfinish: 'Profile Finishing', tgroove: 'Groove', tthread: 'Thread', tdrill: 'Drilling', tpart: 'Part',
};

/** The heights an operation runs between, as z values in the WCS. */
export function resolveHeights(ctx, P, sel = {}) {
  const sb = ctx.stock.box, mb = ctx.box;
  const base = { stockTop: sb.z1, stockBottom: sb.z0, modelTop: mb.z1, modelBottom: mb.z0, origin: 0, selection: sel.bottom ?? mb.z0, selectionTop: sel.top ?? sb.z1 };
  const H = P.heights || {};
  const at = (h, dflt) => { const s = h || dflt; return (base[s.from] ?? base[dflt.from]) + (Number(s.offset) || 0); };
  const top = at(H.top, { from: 'stockTop', offset: 0 });
  const bottom = at(H.bottom, { from: 'selection', offset: 0 });
  const retract = at(H.retract, { from: 'stockTop', offset: 0.2 });
  const clearance = H.clearance?.from === 'retract' || !H.clearance ? retract + (H.clearance ? Number(H.clearance.offset) || 0 : 0.4) : at(H.clearance, { from: 'stockTop', offset: 0.6 });
  const feed = Number(H.feed?.offset ?? 0.1);
  return { top, bottom, retract: Math.max(retract, top + 0.02), clearance: Math.max(clearance, retract), feed: Math.max(0.01, feed) };
}

/** z levels from top down to bottom, no step over `step`, evenly. */
export function levelsOf(top, bottom, step, multi = true) {
  if (!(top > bottom + EPS)) return [bottom];
  if (!multi || !(step > 0)) return [bottom];
  const n = Math.max(1, Math.ceil((top - bottom) / step - 1e-9));
  return Array.from({ length: n }, (_, i) => top - ((i + 1) * (top - bottom)) / n);
}

const toolR = (t) => (t.d || 0.25) / 2;
/** How far below the tool's centre line its surface is at ρ from the axis (ball, bull nose; flat 0). */
export function shapeAt(tool, rho, grow = 0) {
  const R = toolR(tool) + grow;
  if (tool.type === 'ball') { const rb = R; return rho >= rb ? rb : rb - Math.sqrt(rb * rb - rho * rho); }
  if (tool.type === 'bull' || tool.type === 'face') {
    const rc = Math.min((tool.corner || 0) + grow, R);
    const flat = R - rc;
    if (rho <= flat) return 0;
    const d = Math.min(rc, rho - flat);
    return rc - Math.sqrt(rc * rc - d * d);
  }
  return 0;
}

// ------------------------------------------------------------------ helpers on the grid
const ringPts = (l, z) => { const p = l.closed ? [...l.pts, l.pts[0]] : l.pts; return p.map((q) => [q[0], q[1], z]); };
function gradAt(g, F, x, y) {
  const h = g.res * 0.5;
  const gx = (sample(g, F, x + h, y) - sample(g, F, x - h, y)) / (2 * h), gy = (sample(g, F, x, y + h) - sample(g, F, x, y - h)) / (2 * h);
  const L = Math.hypot(gx, gy) || 1;
  return [gx / L, gy / L];
}
/** Iso-lines of a distance field at a level, also a level under a cell and a half (found higher, moved back down the slope). */
function isoAt(g, F, level, mask) {
  const lo = 1.6 * g.res;
  if (level >= lo) return isoLines(g, F, level, mask);
  const lines = isoLines(g, F, lo, mask);
  for (const l of lines) l.pts = l.pts.map(([x, y]) => { const [gx, gy] = gradAt(g, F, x, y); return [x - gx * (lo - level), y - gy * (lo - level)]; });
  return lines;
}
const flip = (l) => ({ ...l, pts: l.pts.slice().reverse() });
function nearestIndex(pts, p) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < pts.length; i++) { const d = (pts[i][0] - p[0]) ** 2 + (pts[i][1] - p[1]) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}
const cellAt = (g, x, y) => { const i = Math.floor((x - g.x0) / g.res), j = Math.floor((y - g.y0) / g.res); return i >= 0 && j >= 0 && i < g.nx && j < g.ny ? j * g.nx + i : -1; };
/** Whether a straight move from a to b stays where ok(cell) holds (checked every half cell). */
function clearLine(g, a, b, ok) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(L / (g.res * 0.5)));
  for (let i = 0; i <= n; i++) { const k = cellAt(g, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n); if (k < 0 || !ok(k)) return false; }
  return true;
}
/** A path between two points through cells where ok(cell) (A*, 8 neighbours), simplified; null when there is none. */
function gridPath(g, ok, a, b, limit = 400000) {
  const s = cellAt(g, a[0], a[1]), t = cellAt(g, b[0], b[1]);
  if (s < 0 || t < 0 || !ok(s) || !ok(t)) return null;
  const { nx } = g;
  const gs = new Map([[s, 0]]), from = new Map();
  const ti = t % nx, tj = (t - ti) / nx;
  const hh = (k) => { const i = k % nx, j = (k - i) / nx; return Math.hypot(i - ti, j - tj); };
  const open = new Heap();
  open.push(s, hh(s));
  const shut = new Uint8Array(g.N);
  let n = 0;
  while (open.size && n++ < limit) {
    const k = open.pop();
    if (shut[k]) continue;
    shut[k] = 1;
    if (k === t) break;
    const i = k % nx, j = (k - i) / nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= g.ny) continue;
      const q = jj * nx + ii;
      if (shut[q] || !ok(q)) continue;
      const ng = gs.get(k) + (di && dj ? Math.SQRT2 : 1);
      if (ng < (gs.get(q) ?? Infinity)) { gs.set(q, ng); from.set(q, k); open.push(q, ng + hh(q)); }
    }
  }
  if (!from.has(t) && s !== t) return null;
  const cells = [t];
  while (cells[cells.length - 1] !== s) cells.push(from.get(cells[cells.length - 1]));
  const pts = cells.reverse().map((k) => [cx(g, k % nx), cy(g, Math.floor(k / nx))]);
  pts[0] = [a[0], a[1]]; pts[pts.length - 1] = [b[0], b[1]];
  // straightened: a point is skipped when the line past it stays inside
  const out = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !clearLine(g, pts[i], pts[j], ok)) j = Math.max(i + 1, Math.floor((i + j) / 2));
    out.push(pts[j]); i = j;
  }
  return out;
}
/** Connected regions (4 neighbours) of cells where ok(k): a label a cell (0 none). */
function labels(g, ok) {
  const L = new Int32Array(g.N);
  let n = 0;
  for (let k = 0; k < g.N; k++) {
    if (L[k] || !ok(k)) continue;
    n++;
    const st = [k]; L[k] = n;
    while (st.length) {
      const c = st.pop(), i = c % g.nx;
      if (i > 0 && !L[c - 1] && ok(c - 1)) { L[c - 1] = n; st.push(c - 1); }
      if (i < g.nx - 1 && !L[c + 1] && ok(c + 1)) { L[c + 1] = n; st.push(c + 1); }
      if (c >= g.nx && !L[c - g.nx] && ok(c - g.nx)) { L[c - g.nx] = n; st.push(c - g.nx); }
      if (c < g.N - g.nx && !L[c + g.nx] && ok(c + g.nx)) { L[c + g.nx] = n; st.push(c + g.nx); }
    }
  }
  return { L, n };
}
const onBorder = (g, k) => { const i = k % g.nx, j = (k - i) / g.nx; return i === 0 || j === 0 || i === g.nx - 1 || j === g.ny - 1; };

// ------------------------------------------------------------------ what a 2D clearing / contour works on
/**
 * The places an operation works, each with its bottom: picked floors ('faces'), every closed pocket ('pockets'), or the
 * outside of the part ('outside'). -> [{ bottom, anchor: [cells], open, name }]
 */
export function jobsOf(ctx, P, warnings) {
  const { g, M } = ctx;
  const region = P.region || (P.faces?.length ? 'faces' : 'pockets');
  const jobs = [];
  if (region === 'faces') {
    for (const f of P.faces || []) {
      const cells = faceCells(ctx, f.body, f.face);
      if (!cells.length || cells.z === null) { warnings.push('A face picked is no longer on the model: pick it again'); continue; }
      if (!cells.up) { warnings.push('A face picked does not face up the tool axis: pick a floor'); continue; }
      jobs.push({ bottom: cells.z, anchor: cells, open: false, name: 'floor' });
    }
    return jobs;
  }
  if (region === 'outside') return [{ bottom: null, anchor: 'border', open: true, name: 'outside' }];
  // closed pockets: free regions below the model's top that do not reach the outside
  const zt = ctx.box.z1 - 1e-3;
  const { L, n } = labels(g, (k) => M[k] < zt);
  const info = Array.from({ length: n + 1 }, () => ({ cells: [], border: false, vals: new Map() }));
  for (let k = 0; k < g.N; k++) {
    const l = L[k];
    if (!l) continue;
    const c = info[l];
    c.cells.push(k);
    if (onBorder(g, k)) c.border = true;
    const v = M[k] <= NONE / 2 ? 'none' : M[k].toFixed(4);
    c.vals.set(v, (c.vals.get(v) || 0) + 1);
  }
  for (let l = 1; l <= n; l++) {
    const c = info[l];
    if (c.border || c.cells.length < 4) continue;
    let best = null, bn = -1;
    for (const [v, cnt] of c.vals) if (cnt > bn) { bn = cnt; best = v; }
    // a round hole all the way through is the drill's or the bore's
    if (best === 'none') {
      const area = c.cells.length * g.res * g.res;
      const round = ctx.holes.some((h) => Math.abs(Math.PI * h.r * h.r - area) < Math.max(0.15 * area, 4 * g.res * 2 * Math.PI * h.r) && c.cells.some((k) => Math.hypot(cx(g, k % g.nx) - h.x, cy(g, Math.floor(k / g.nx)) - h.y) < g.res));
      if (round) continue;
    }
    jobs.push({ bottom: best === 'none' ? ctx.box.z0 : Number(best), anchor: c.cells, open: false, name: 'pocket' });
  }
  return jobs;
}

/** The free region an anchor reaches at a level (cells), from the level's field. */
function regionAt(ctx, F, job) {
  const g = ctx.g;
  if (job.anchor === 'border') {
    const starts = [];
    for (let i = 0; i < g.nx; i++) starts.push(i, (g.ny - 1) * g.nx + i);
    for (let j = 0; j < g.ny; j++) starts.push(j * g.nx, j * g.nx + g.nx - 1);
    return floodFrom(g, (k) => F[k] > 0, starts);
  }
  return floodFrom(g, (k) => F[k] > 0, job.anchor);
}

// ------------------------------------------------------------------ the operations
export function millOp(ctx, P, tool, env = {}) {
  const warnings = [];
  const fn = OPS[P.type];
  if (!fn) throw new Error(`Unknown operation "${P.type}"`);
  if (!tool) throw new Error('No tool: pick one (Tool)');
  const H = resolveHeights(ctx, P, {});
  const pb = new PathBuilder(H, { tol: P.tolerance || 0.001 });
  const info = fn(ctx, P, tool, pb, H, warnings, env) || {};
  pb.retract();
  if (pb.at && pb.at[2] < H.clearance) pb.rapid(pb.at[0], pb.at[1], H.clearance);
  if (!pb.moves.some((m) => m.k === 'feed' || m.k === 'cycle') && !warnings.length) warnings.push('Nothing to cut: the stock is already at the model here, or the geometry gives no room for the tool');
  return { moves: pb.moves, warnings, info, heights: H };
}

const OPS = {
  face(ctx, P, tool, pb, H) {
    const sb = ctx.stock.box;
    const r = toolR(tool);
    const top = H.top, bottom = (P.heights?.bottom ? H.bottom : ctx.box.z1) + (P.leaveA || 0);
    const ext = P.extension ?? r * 0.5;
    const so = P.stepover || tool.d * 0.7;
    const lv = levelsOf(top, bottom, P.stepdown || tool.d * 0.1, P.multiDepth !== false);
    const xa = sb.x0 - r - ext, xb = sb.x1 + r + ext;
    const y1 = sb.y0 + r - 0.1 * tool.d, y2 = sb.y1 - r + 0.1 * tool.d;
    const rows = y2 <= y1 ? [(sb.y0 + sb.y1) / 2] : (() => { const n = Math.ceil((y2 - y1) / so - 1e-9) + 1; return Array.from({ length: n }, (_, i) => y1 + ((y2 - y1) * i) / Math.max(1, n - 1)); })();
    let z0 = top;
    for (const z of lv) {
      pb.plungeTo(xa, rows[0], z, z0);
      rows.forEach((y, i) => {
        const [a, b] = i % 2 ? [xb, xa] : [xa, xb];
        if (i) pb.feed(a, y, z, 'cut');
        pb.feed(b, y, z, 'cut');
      });
      pb.retract();
      z0 = z;
    }
    return { levels: lv.length, passes: rows.length };
  },

  pocket2d(ctx, P, tool, pb, H, warnings) { return clearing(ctx, P, tool, pb, H, warnings, 'pocket'); },
  adaptive2d(ctx, P, tool, pb, H, warnings) { return clearing(ctx, P, tool, pb, H, warnings, 'adaptive'); },
  pocket3d(ctx, P, tool, pb, H, warnings) { return clearing(ctx, { ...P, region: 'all3d' }, tool, pb, H, warnings, 'pocket'); },
  adaptive3d(ctx, P, tool, pb, H, warnings) { return clearing(ctx, { ...P, region: 'all3d' }, tool, pb, H, warnings, 'adaptive'); },
  contour2d(ctx, P, tool, pb, H, warnings, env) { return contour(ctx, P, tool, pb, H, warnings, env); },
  slot(ctx, P, tool, pb, H, warnings) { return slot(ctx, P, tool, pb, H, warnings); },
  trace(ctx, P, tool, pb, H, warnings) { return trace(ctx, P, tool, pb, H, warnings); },
  bore(ctx, P, tool, pb, H, warnings) { return bore(ctx, P, tool, pb, H, warnings); },
  thread(ctx, P, tool, pb, H, warnings) { return threadMill(ctx, P, tool, pb, H, warnings); },
  chamfer(ctx, P, tool, pb, H, warnings) { return chamfer(ctx, P, tool, pb, H, warnings); },
  drill(ctx, P, tool, pb, H, warnings) { return drill(ctx, P, tool, pb, H, warnings); },
  parallel(ctx, P, tool, pb, H, warnings) { return finish3d(ctx, P, tool, pb, H, warnings, 'parallel'); },
  contour3d(ctx, P, tool, pb, H, warnings) { return finish3d(ctx, P, tool, pb, H, warnings, 'contour'); },
  scallop(ctx, P, tool, pb, H, warnings) { return finish3d(ctx, P, tool, pb, H, warnings, 'scallop'); },
};

/** Pocket (offsets) and adaptive (constant engagement) clearing, 2D (pockets, picked floors, the outside) or 3D (levels). */
function clearing(ctx, P, tool, pb, H, warnings, style) {
  const g = ctx.g;
  const r = toolR(tool);
  const leaveR = P.leaveR || 0, leaveA = P.leaveA || 0;
  const climb = P.direction !== 'conventional';
  const jobs = P.region === 'all3d' ? [{ bottom: H.bottom === ctx.box.z0 || !P.heights?.bottom ? ctx.box.z0 : H.bottom, anchor: null, open: true, name: 'all' }] : jobsOf(ctx, P, warnings);
  if (!jobs.length) { warnings.push(P.region === 'faces' ? 'Pick the floors to clear (Pockets)' : 'No pocket found on the model: pick its floor, or clear the outside'); return {}; }
  const fixedBottom = P.heights?.bottom && P.heights.bottom.from !== 'selection';
  const load = style === 'adaptive' ? P.load || tool.d * 0.15 : P.stepover || tool.d * 0.45;
  const step = P.stepdown || (style === 'adaptive' ? Math.min(tool.d * 2, (tool.fluteLen || tool.d * 2) * 0.9) : tool.d * 0.5);
  let levels = 0, rings = 0, narrow = 0;
  for (const job of jobs) {
    const bottom = (fixedBottom || job.bottom === null ? H.bottom : job.bottom) + leaveA;
    let lv = levelsOf(H.top, bottom, step, P.multiDepth !== false);
    // 3D clearing: every flat area of the model between the top and the bottom gets a level of its own (its floor cut)
    if (P.region === 'all3d') lv = [...new Set([...lv, ...flatLevels(ctx, H.top, bottom, leaveA)].map((z) => Math.round(z * 1e6) / 1e6))].sort((a, b) => b - a);
    let prevZ = H.top;
    for (const z of lv) {
      const { F } = levelField(ctx, z, { leaveA, band: r + leaveR + 4 * g.res, signedField });
      const reg = job.anchor === null ? null : regionAt(ctx, F, job);
      const stockMat = (k) => ctx.S0[k] > z + EPS;
      const dStock = edt(g, stockMat);
      const allowed = (k) => (!reg || reg[k]) && F[k] >= r + leaveR - EPS;
      const near = (k) => dStock[k] < r + EPS;
      // anything to cut at this level?
      let any = false;
      for (let k = 0; k < g.N && !any; k++) if (allowed(k) && near(k)) any = true;
      if (!any) {
        if (reg && ![...reg].some((v, k) => v && F[k] >= r + leaveR)) narrow++;
        prevZ = z; continue;
      }
      levels++;
      const n = style === 'adaptive'
        ? adaptiveLevel(ctx, P, tool, pb, H, warnings, { F, reg, allowed, near, dStock, z, prevZ, load, climb, leaveR })
        : pocketLevel(ctx, P, tool, pb, H, warnings, { F, reg, allowed, near, dStock, z, prevZ, load, climb, leaveR });
      rings += n;
      prevZ = z;
    }
    pb.retract();
  }
  if (narrow) warnings.push(`${narrow} level${narrow === 1 ? '' : 's'} of a pocket too narrow for a ${tool.d}" tool: left for a smaller tool`);
  return { levels, passes: rings };
}

/** The heights of the model's flat faces looking up the tool axis, between top and bottom (raised by leaveA). */
function flatLevels(ctx, top, bottom, leaveA) {
  const out = [];
  const { O, Z } = ctx.frame;
  for (const b of ctx.bodies) for (const p of b.planes) {
    if ((p.n[0] * Z[0] + p.n[1] * Z[1] + p.n[2] * Z[2]) < 0.9999) continue;
    const z = (p.o[0] - O[0]) * Z[0] + (p.o[1] - O[1]) * Z[1] + (p.o[2] - O[2]) * Z[2] + leaveA;
    if (z < top - 1e-4 && z > bottom + 1e-4) out.push(z);
  }
  return out;
}

/** One level of a pocket: offset rings from the middle out (closed) or from the stock's edge in (open), the wall last. */
function pocketLevel(ctx, P, tool, pb, H, warnings, L) {
  const g = ctx.g, r = toolR(tool);
  const { F, reg, near, z, prevZ, load, climb, leaveR } = L;
  const inReg = (k) => (!reg || reg[k]);
  // each connected room at this level on its own
  const { L: lab, n } = labels(g, (k) => inReg(k) && F[k] >= r + leaveR - EPS);
  let count = 0;
  for (let l = 1; l <= n; l++) {
    let open = false, maxF = 0, at = -1, needs = false;
    for (let k = 0; k < g.N; k++) {
      if (lab[k] !== l) continue;
      if (L.dStock[k] > r + 0.002) open = true;
      if (!near(k)) continue;
      needs = true;
      if (F[k] > maxF) { maxF = F[k]; at = k; }
    }
    if (!needs) continue;
    // no model under this level at all (the stock's top above the part): cleared in rows across the stock
    if (!Number.isFinite(maxF)) { count += rowsLevel(ctx, tool, pb, z, prevZ, load, (k) => lab[k] === l && near(k)); continue; }
    const mask = (k) => lab[k] === l || (inReg(k) && F[k] < r + leaveR && F[k] > 0 && neighbourOf(g, lab, k, l));
    const offs = [];
    for (let d = r + leaveR; d <= maxF + 1e-9; d += load) offs.push(d);
    let ringsByLevel = offs.map((d) => isoAt(g, F, d, mask).map((x) => (climb ? flip(x) : x)).filter((x) => x.pts.length > 2 && x.pts.some(([px, py]) => { const k = cellAt(g, px, py); return k >= 0 && L.dStock[k] < r + 0.01; })));
    // open to the outside: only the parts of each ring where the tool reaches the stock (0.121: whole rings ran up to
    // the pad round the stock, an inch out in the air, and the program check found them outside the stock)
    if (open) ringsByLevel = ringsByLevel.map((list) => list.flatMap((x) => clipToStock(g, x, (k) => L.dStock[k] < r + g.res)));
    // the start: closed - a helix at the middle (else a plunge); open - from outside the stock
    const cxy = [cx(g, at % g.nx), cy(g, Math.floor(at / g.nx))];
    let started = false;
    for (let i = ringsByLevel.length - 1; i >= 0; i--) {
      for (const ring of ringsByLevel[i]) {
        let pts = ring.pts;
        const here = pb.at ? [pb.at[0], pb.at[1]] : cxy;
        if (ring.closed) pts = rotateLoop([...pts, pts[0]], nearestIndex(pts, here));
        const p0 = pts[0];
        if (!started) {
          if (open) pb.plungeTo(p0[0], p0[1], z, prevZ);
          else {
            const hr = Math.min(P.helixR ?? r * 0.9, maxF - r - leaveR - 0.002);
            if (hr >= Math.max(0.01, r * 0.1)) { pb.helixTo(cxy, hr, z, prevZ, P.rampAngle ?? 2, !climb); }
            else { warnings.push('A pocket too small for a helix: the tool plunges'); pb.plungeTo(cxy[0], cxy[1], z, prevZ); }
            pb.feed(p0[0], p0[1], z, 'link');
          }
          started = true;
        } else if (pb.at && Math.abs(pb.at[2] - z) < 1e-9 && clearLine(g, pb.at, p0, (k) => lab[k] === l)) pb.feed(p0[0], p0[1], z, 'link');
        else pb.plungeTo(p0[0], p0[1], z, prevZ);
        pb.along(pts.map((p) => [p[0], p[1], z]), i === 0 ? 'finish' : 'cut');
        count++;
      }
    }
    pb.retract();
  }
  return count;
}
/** A ring cut into the stretches where near(cell) holds (a ring wholly near stays whole). */
function clipToStock(g, ring, near) {
  const pts = ring.closed ? [...ring.pts, ring.pts[0]] : ring.pts;
  const inn = pts.map(([x, y]) => { const k = cellAt(g, x, y); return k >= 0 && near(k); });
  if (inn.every(Boolean)) return [ring];
  // a closed ring starts where it leaves the stock's reach, so a stretch across its start is one stretch
  let start = 0;
  if (ring.closed) { const q = inn.findIndex((v) => !v); start = q < 0 ? 0 : q; }
  const order = ring.closed ? [...pts.slice(start, -1), ...pts.slice(0, start), pts[start]] : pts;
  const ins = ring.closed ? [...inn.slice(start, -1), ...inn.slice(0, start), inn[start]] : inn;
  const out = [];
  let cur = [];
  for (let i = 0; i < order.length; i++) {
    if (ins[i]) cur.push(order[i]);
    else { if (cur.length > 1 && polyLength(cur) > 2 * g.res) out.push({ pts: cur, closed: false }); cur = []; }
  }
  if (cur.length > 1 && polyLength(cur) > 2 * g.res) out.push({ pts: cur, closed: false });
  return out;
}
/** Rows across the cells where in(k) holds at level z (a level with no model under it), zigzag, `so` apart. */
function rowsLevel(ctx, tool, pb, z, prevZ, so, inside) {
  const g = ctx.g;
  let n = 0, flipRow = false;
  const r = toolR(tool);
  for (let j = 0; j < g.ny; j += Math.max(1, Math.round(so / g.res))) {
    let a = -1, b = -1;
    for (let i = 0; i < g.nx; i++) if (inside(j * g.nx + i)) { if (a < 0) a = i; b = i; }
    if (a < 0) continue;
    const y = cy(g, j), xa = cx(g, a) - r * 0.2, xb = cx(g, b) + r * 0.2;
    const [p, q] = flipRow ? [xb, xa] : [xa, xb];
    if (n && pb.at && Math.abs(pb.at[2] - z) < 1e-9) pb.feed(p, y, z, 'link'); else pb.plungeTo(p, y, z, prevZ);
    pb.feed(q, y, z, 'cut');
    flipRow = !flipRow; n++;
  }
  pb.retract();
  return n;
}
/** Whether a cell touches room l, corners too (0.121: by its sides only, a round wall's ring came out in hundreds of
 * pieces - the cells touching it at a corner were left out - and the tool missed the stock between them). */
function neighbourOf(g, lab, k, l) {
  const i = k % g.nx, j = (k - i) / g.nx;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    if (!di && !dj) continue;
    const ii = i + di, jj = j + dj;
    if (ii >= 0 && jj >= 0 && ii < g.nx && jj < g.ny && lab[jj * g.nx + ii] === l) return true;
  }
  return false;
}

/**
 * One level of adaptive clearing: rings of equal distance walked from where the tool is free (outside the stock, or a
 * helix where there is none), `load` apart, so the tool never takes more than `load` of the material sideways; the
 * moves between rings stay down inside what is already cut; the wall last.
 */
function adaptiveLevel(ctx, P, tool, pb, H, warnings, L) {
  const g = ctx.g, r = toolR(tool);
  const { F, reg, allowed, near, dStock, z, prevZ, load, climb, leaveR } = L;
  const { L: lab, n } = labels(g, allowed);
  const seeds = [];
  const helixes = [];
  for (let l = 1; l <= n; l++) {
    let free = false, maxF = 0, at = -1, needs = false;
    for (let k = 0; k < g.N; k++) {
      if (lab[k] !== l) continue;
      if (dStock[k] > r + 0.002) { free = true; seeds.push([k, 0]); }
      if (near(k)) needs = true;
      if (F[k] > maxF) { maxF = F[k]; at = k; }
    }
    if (!needs || free) continue;
    // no room outside the stock here: a helix down at the room's middle opens it
    const c = [cx(g, at % g.nx), cy(g, Math.floor(at / g.nx))];
    const hr = Math.min(P.helixR ?? r * 0.9, maxF - r - leaveR - 0.002);
    if (hr < Math.max(0.01, r * 0.1)) { warnings.push('A pocket too small for a helix: the tool plunges'); }
    helixes.push({ c, hr: Math.max(0, hr), l });
    for (let k = 0; k < g.N; k++) if (lab[k] === l) { const d = Math.hypot(cx(g, k % g.nx) - c[0], cy(g, Math.floor(k / g.nx)) - c[1]); if (d <= Math.max(hr, g.res)) seeds.push([k, 0]); }
  }
  if (!seeds.length) return 0;
  const G = geodesic(g, allowed, seeds);
  let gmax = 0;
  for (let k = 0; k < g.N; k++) if (near(k) && Number.isFinite(G[k]) && G[k] > gmax) gmax = G[k];
  const mask = (k) => allowed(k) && near(k) && Number.isFinite(G[k]);
  const helixFor = new Map(helixes.map((h) => [h.l, h]));
  const opened = new Set();
  let count = 0;
  const kmax = Math.ceil(gmax / load - 1e-9);
  for (let i = 1; i <= kmax + 1; i++) {
    const level = Math.min(i * load, gmax + load * 0.5);
    let pieces = isoLines(g, G, level, mask).map((x) => (climb ? x : flip(x))).filter((x) => polyLength(x.pts) > g.res * 2);
    while (pieces.length) {
      const here = pb.at || [cx(g, 0), cy(g, 0), z];
      let bi = 0, bd = Infinity;
      pieces.forEach((p, j) => { const d = Math.hypot(p.pts[0][0] - here[0], p.pts[0][1] - here[1]); if (d < bd) { bd = d; bi = j; } });
      let piece = pieces.splice(bi, 1)[0];
      if (piece.closed) piece = { ...piece, pts: rotateLoop([...piece.pts, piece.pts[0]], nearestIndex(piece.pts, here)) };
      const p0 = piece.pts[0];
      const k0 = cellAt(g, p0[0], p0[1]);
      const room = k0 >= 0 ? lab[k0] : 0;
      // the first cut in a room with no way in from outside the stock is the helix
      const hx = helixFor.get(room);
      if (hx && !opened.has(room)) {
        if (hx.hr > 0.01) pb.helixTo(hx.c, hx.hr, z, prevZ, P.rampAngle ?? 2, climb);
        else pb.plungeTo(hx.c[0], hx.c[1], z, prevZ);
        opened.add(room);
      }
      const down = pb.at && Math.abs(pb.at[2] - z) < 1e-9;
      const cleared = (k) => allowed(k) && G[k] <= level + 1e-3;
      if (down && clearLine(g, pb.at, p0, cleared)) pb.feed(p0[0], p0[1], z, 'link');
      else if (down && (() => { const path = gridPath(g, (k) => allowed(k) && G[k] <= level - load * 0.5, pb.at, p0); if (!path) return false; for (const q of path.slice(1)) pb.feed(q[0], q[1], z, 'link'); return true; })()) { /* linked inside the cleared area */ }
      else if (dStock[k0] > r + 0.002 || !down) pb.plungeTo(p0[0], p0[1], z, prevZ);
      else pb.plungeTo(p0[0], p0[1], z, prevZ);
      pb.along(piece.pts.map((p) => [p[0], p[1], z]), 'cut');
      count++;
    }
  }
  // the wall: once round at the finished offset
  const walls = isoAt(g, F, r + leaveR, (k) => (!reg || reg[k] || F[k] < r + leaveR) && dStock[k] < r + 0.01).map((x) => (climb ? flip(x) : x)).filter((x) => polyLength(x.pts) > g.res * 2);
  for (const w of walls) {
    let pts = w.closed ? rotateLoop([...w.pts, w.pts[0]], nearestIndex(w.pts, pb.at || w.pts[0])) : w.pts;
    const p0 = pts[0];
    const down = pb.at && Math.abs(pb.at[2] - z) < 1e-9;
    if (down && clearLine(g, pb.at, p0, (k) => allowed(k))) pb.feed(p0[0], p0[1], z, 'link');
    else pb.plungeTo(p0[0], p0[1], z, prevZ);
    pb.along(pts.map((p) => [p[0], p[1], z]), 'finish');
    count++;
  }
  pb.retract();
  return count;
}

// ------------------------------------------------------------------ 2D contour
function contour(ctx, P, tool, pb, H, warnings, env = {}) {
  const g = ctx.g, r = toolR(tool);
  const leaveR = P.leaveR || 0, leaveA = P.leaveA || 0;
  const climb = P.direction !== 'conventional';
  const comp = P.comp || 'computer';
  // the tool's path (its centre) at the tool's radius off the walls; in control the program follows the part line: the
  // same path moved back the tool's radius toward the wall (0.121: read off the field at the wall it came out ragged at
  // the corners, and a control cannot offset a path that doubles back on itself)
  const off = r + leaveR;
  const finishPasses = Math.max(0, Math.round(P.finishPasses || 0));
  const finishStock = finishPasses ? (P.finishStock ?? 0.01) : 0;
  const region = P.region || (P.faces?.length ? 'faces' : 'outside');
  const jobs = jobsOf(ctx, { ...P, region }, warnings);
  if (!jobs.length) { warnings.push(region === 'faces' ? 'Pick the floors whose walls to follow (Contour)' : 'No contour found'); return {}; }
  const fixedBottom = P.heights?.bottom && P.heights.bottom.from !== 'selection';
  // under the control's compensation the control offsets the lead arcs by the tool's radius: an arc not bigger than
  // the radius is an alarm on the machine, so the arcs are made bigger than it (0.121)
  let leadR = P.leadR ?? Math.max(0.05, r * 0.5);
  const info = {};
  if (comp === 'control' && leadR < r * 1.1 + 0.005) { leadR = Math.round((r * 1.1 + 0.005) * 10000) / 10000; info.leadR = leadR; }
  let passes = 0, noRoom = 0;
  for (const job of jobs) {
    const bottom = (fixedBottom || job.bottom === null ? H.bottom : job.bottom) + leaveA;
    const lv = levelsOf(H.top, bottom, P.stepdown || tool.d * 0.5, !!P.multiDepth);
    const tabsOn = !!P.tabs && job.open;
    let prevZ = H.top;
    lv.forEach((z, li) => {
      const last = li === lv.length - 1;
      const { F } = levelField(ctx, z, { leaveA, band: r + leaveR + finishStock + 6 * g.res, signedField });
      const reg = regionAt(ctx, F, job);
      const mask = (k) => reg[k] || F[k] <= 0 || F[k] < off + finishStock + 2 * g.res;
      const offsets = last && finishPasses ? Array.from({ length: finishPasses + 1 }, (_, i) => off + finishStock * (1 - i / finishPasses)) : [off + (last ? 0 : finishStock)];
      for (const d of offsets) {
        const lines = isoAt(g, F, d, mask).filter((x) => x.closed && polyLength(x.pts) > g.res * 4 && x.pts.some(([px, py]) => { const k = cellAt(g, px, py); return k >= 0 && reg[k]; }));
        for (const l0 of lines) {
          const l = climb ? flip(l0) : l0;
          // 0.118: where the loop starts is chosen with its leads (startAndLead): the middle of a side with room for
          // the lead arcs, never a corner (it started on the front-most point, a pocket's front-left corner, and the
          // lead-in arc swung into the side wall)
          let pts = rotateLoop([...l.pts, l.pts[0]], 0).map((p) => [p[0], p[1], z]);
          if (comp === 'control') pts = partLine(g, F, pts, r, d);
          const lead = startAndLead(g, F, pts, { leadR, comp, r, d, overlap: P.overlap ?? 0.02, travel: env.travel || null });
          if (lead.travelKept) info.leadForTravel = true;
          if (!lead.fits) noRoom++;
          if (lead.R < leadR - 1e-9) info.leadShortened = Math.min(info.leadShortened ?? Infinity, Math.round(lead.R * 10000) / 10000);
          pts = lead.pts;
          // the tabs spaced from the start, as before
          if (tabsOn && z < bottom + (P.tabHeight ?? 0.0625) - 1e-9) pts = withTabs(pts, P, tool, bottom);
          contourPass(pb, g, F, pts, { z, prevZ, leadR: lead.R, climb, comp, r, ramp: !!P.ramp && li > 0, rampAngle: P.rampAngle ?? 2, overlap: P.overlap ?? 0.02 });
          passes++;
        }
      }
      prevZ = z;
    });
    pb.retract();
  }
  if (noRoom) warnings.push(comp === 'control'
    ? `No room for the lead arcs on ${noRoom === 1 ? 'one pass' : `${noRoom} passes`} (Contour): under the control's compensation they must be bigger than the tool's radius. Use a smaller tool, or set Compensation to In computer`
    : `No room for the lead arcs on ${noRoom === 1 ? 'one pass' : `${noRoom} passes`} (Contour): set a smaller Lead Radius or use a smaller tool`);
  return { passes, ...info };
}

/**
 * Where a closed contour pass starts and how big its lead arcs can be (0.118). The start is the middle of a side - the
 * longest first - and the lead-in and lead-out arcs (and, under the control's compensation, the lines that turn it on
 * and off) are checked where the tool's centre goes: never nearer the wall than the pass itself (its field level d).
 * The arcs shrink (computer compensation) until they fit; under the control's they cannot (an arc not bigger than the
 * tool's radius is an alarm), so another side is tried. -> { pts (rotated to the start), R, fits }
 */
function startAndLead(g, F, pts, o) {
  const ring = pts.slice(0, -1);
  const n = ring.length;
  if (n < 3) return { pts, R: o.leadR, fits: true };
  // the sides as straight runs (the loop as traced is a point every cell or so)
  const simple = simplify(pts.map((p) => [p[0], p[1]]), 0.0005);
  const sides = [];
  for (let i = 0; i + 1 < simple.length; i++) { const a = simple[i], b = simple[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > 2 * g.res) sides.push({ m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L }); }
  sides.sort((u, v) => v.L - u.L);
  // the loop started at a side's middle: split the traced segment nearest it there
  const at = (side) => {
    let bi = 0, bd = Infinity, bt = 0;
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      const ax = b[0] - a[0], ay = b[1] - a[1], L2 = ax * ax + ay * ay;
      const t = L2 > 0 ? Math.max(0, Math.min(1, ((side.m[0] - a[0]) * ax + (side.m[1] - a[1]) * ay) / L2)) : 0;
      const dd = Math.hypot(a[0] + ax * t - side.m[0], a[1] + ay * t - side.m[1]);
      if (dd < bd) { bd = dd; bi = i; bt = t; }
    }
    const a = ring[bi], b = ring[(bi + 1) % n];
    const m = [a[0] + (b[0] - a[0]) * bt, a[1] + (b[1] - a[1]) * bt, a[2] + (b[2] - a[2]) * bt];
    const rest = [...ring.slice(bi + 1), ...ring.slice(0, bi + 1)].filter((p) => Math.hypot(p[0] - m[0], p[1] - m[1]) > 1e-6);
    return [m, ...rest, m.slice()];
  };
  const Rmin = o.comp === 'control' ? o.leadR : Math.min(o.leadR, Math.max(1.5 * g.res, 0.01));
  const tries = sides.length ? sides.slice(0, 8).map(at) : [pts];
  const search = (oo) => {
    for (const loop of tries) {
      for (let R = oo.leadR; R >= Rmin - 1e-9; R = R * 0.7 < Rmin && R > Rmin + 1e-9 ? Rmin : R * 0.7) {
        if (leadClear(g, F, loop, R, oo)) return { pts: loop, R, fits: true };
        if (R <= Rmin + 1e-9) break;
      }
    }
    return null;
  };
  // (0.118.1 B9) the leads kept inside the machine's travel too (o.travel: the tool centre's room in the WCS): a
  // lead-in off the middle of a side starts further out than the pass, and it alone took a 6 x 4 block's contour past a
  // knee mill's 9 in Y. The leads shrink or another side is taken, as for the walls; a pass that is past the travel
  // itself is the job's (the travel check says so) and its leads are placed for the walls alone
  const free = search({ ...o, travel: null });
  if (o.travel) {
    const inTravel = search(o);
    if (inTravel) return { ...inTravel, ...(free && (free.pts !== inTravel.pts || free.R !== inTravel.R) ? { travelKept: true } : {}) };
  }
  return free || { pts: tries[0], R: o.leadR, fits: false };
}

/** The lead geometry contourPass makes for a loop starting at pts[0] with arcs of radius R. */
function leadGeom(g, F, pts, R, o) {
  const p0 = pts[0], p1 = pts.find((p) => Math.hypot(p[0] - p0[0], p[1] - p0[1]) > g.res) || pts[1];
  const T = norm2([p1[0] - p0[0], p1[1] - p0[1]]);
  // the free side: where the field rises (away from the material)
  const gr = gradAt(g, F, p0[0], p0[1]);
  const N = gr[0] * -T[1] + gr[1] * T[0] > 0 ? [-T[1], T[0]] : [T[1], -T[0]];
  const C = [p0[0] + N[0] * R, p0[1] + N[1] * R];
  const S = [C[0] - T[0] * R, C[1] - T[1] * R];
  const lineIn = o.comp !== 'computer' ? Math.max(o.r, 0.05) : 0;
  const S0 = [S[0] + N[0] * lineIn, S[1] + N[1] * lineIn];
  const q = pts[1];
  const Tq = norm2([q[0] - p0[0], q[1] - p0[1]]);
  const ov = Math.min(o.overlap ?? 0.02, Math.hypot(q[0] - p0[0], q[1] - p0[1]));
  const E = [p0[0] + Tq[0] * ov, p0[1] + Tq[1] * ov];
  const C2 = [E[0] + N[0] * R, E[1] + N[1] * R];
  const X = [C2[0] + Tq[0] * R, C2[1] + Tq[1] * R];
  return { p0, T, N, C, S, S0, lineIn, ov, E, C2, X, Tq };
}

/** Whether the tool's centre on the lead-in and lead-out stays at least the pass's own distance off the wall. */
function leadClear(g, F, pts, R, o) {
  const L = leadGeom(g, F, pts, R, o);
  const need = o.d - 0.0015;
  // under the control's compensation the tool runs the lead arcs R - r from their centres (on the arcs' inside)
  const rr = o.comp === 'control' ? R - o.r : R;
  if (!(rr > 0)) return false;
  const T = o.travel;
  const ok = (x, y) => {
    // (0.118.1 B9) inside the machine's travel (the tool centre), where one is given
    if (T && (x < T[0] - 1e-6 || y < T[1] - 1e-6 || x > T[2] + 1e-6 || y > T[3] + 1e-6)) return false;
    const f = sample(g, F, x, y); return !(f < need);   // off the grid: nothing there
  };
  const arcOk = (c, a, b) => {
    const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
    let da = Math.atan2(b[1] - c[1], b[0] - c[0]) - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const k = Math.max(4, Math.ceil((Math.abs(da) * rr) / (g.res * 0.5)));
    // the end on the loop itself is the pass's own point: from just short of it
    for (let i = 0; i < k; i++) { const t = a0 + (da * i) / k; if (!ok(c[0] + Math.cos(t) * rr, c[1] + Math.sin(t) * rr)) return false; }
    return true;
  };
  const lineOk = (a, b) => {
    const k = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (g.res * 0.5)));
    for (let i = 0; i <= k; i++) if (!ok(a[0] + ((b[0] - a[0]) * i) / k, a[1] + ((b[1] - a[1]) * i) / k)) return false;
    return true;
  };
  const on = (c, p) => { const u = norm2([p[0] - c[0], p[1] - c[1]]); return [c[0] + u[0] * rr, c[1] + u[1] * rr]; };
  if (!arcOk(L.C, on(L.C, L.S), L.p0)) return false;
  // the lead-out from its far end back toward the loop
  if (!arcOk(L.C2, on(L.C2, L.X), L.E)) return false;
  if (!ok(L.S0[0], L.S0[1])) return false;
  if (L.lineIn) {
    if (!lineOk(L.S0, on(L.C, L.S))) return false;
    const Xo = [L.X[0] + L.N[0] * L.lineIn, L.X[1] + L.N[1] * L.lineIn];
    if (!lineOk(on(L.C2, L.X), Xo)) return false;
  }
  return true;
}

/** A closed tool path moved back the tool's radius toward the wall (the part line a control's compensation follows). */
function partLine(g, F, pts, r, d = r) {
  const out = [];
  for (const p of pts) {
    const [gx, gy] = gradAt(g, F, p[0], p[1]);
    const q = [p[0] - gx * r, p[1] - gy * r, p[2]];
    const last = out[out.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 2e-4) out.push(q);
  }
  // still closed, and straight where it is straight
  out[out.length - 1] = out[0].slice();
  const s = simplify(out, 0.0002);
  if (Math.hypot(s[0][0] - s[s.length - 1][0], s[0][1] - s[s.length - 1][1]) > 1e-9) s.push(s[0].slice());
  return sharpCorners(g, F, s, d - r, r);
}

/**
 * The part line's sharp corners put back (0.118). Moved back from the tool's path a sharp inside corner comes out cut
 * across (the field's slope is two ways there), with short jogs either side: offset by the control those cross each
 * other and the tool went 0.01" into the wall. A run of segments off the wall (the field at their middle more than a
 * cell above the part line's level) between two sides on it is put back as the two sides' crossing, when that crossing
 * is on the wall (a sharp corner) or inside it by no more than a corner round of the tool's radius (which the tool's
 * path leaves anyway). A round corner (on the wall all along) is left alone.
 */
function sharpCorners(g, F, s, level, r) {
  const ring = s.slice(0, -1);
  const n = ring.length;
  if (n < 4) return s;
  const segL = (i) => { const a = ring[i], b = ring[(i + 1) % n]; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  const offWall = (i) => { const a = ring[i], b = ring[(i + 1) % n]; const f = sample(g, F, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return f - level > Math.max(0.6 * g.res, 0.003); };
  // a side shorter than this next to an off-wall run is part of the run (the cut-across corner starts with a short slant)
  const minSide = Math.max(4 * g.res, 0.75 * r);
  const bad = Array.from({ length: n }, (_, i) => offWall(i));
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = 0; i < n; i++) if (!bad[i] && segL(i) < minSide && (bad[(i + n - 1) % n] || bad[(i + 1) % n])) { bad[i] = true; grew = true; }
  }
  if (bad.every(Boolean) || !bad.some(Boolean)) return s;
  // walk from a good segment round the ring; each bad run [i0..i1] lies between good sides A = i0-1 and B = i1+1
  const start = bad.findIndex((b) => !b);
  const drop = new Set();
  const put = new Map();      // the vertex index that becomes the corner -> the corner point
  for (let k = 1; k <= n; k++) {
    const i0 = (start + k) % n;
    if (!bad[i0] || bad[(i0 + n - 1) % n] === true) continue;
    let i1 = i0, len = 0;
    while (bad[i1]) { len += segL(i1); i1 = (i1 + 1) % n; if (i1 === i0) break; }
    const A = (i0 + n - 1) % n, B = i1;      // B is the good side after the run
    if (len > 3 * r) continue;
    const a0 = ring[A], a1 = ring[i0], b0 = ring[B], b1 = ring[(B + 1) % n];
    const dA = norm2([a1[0] - a0[0], a1[1] - a0[1]]), dB = norm2([b1[0] - b0[0], b1[1] - b0[1]]);
    const den = cross2(dA, dB);
    if (Math.abs(den) < 0.2) continue;       // nearly straight on: not a corner
    const t = cross2([b0[0] - a1[0], b0[1] - a1[1]], dB) / den;
    const X = [a1[0] + dA[0] * t, a1[1] + dA[1] * t, a1[2]];
    if (Math.hypot(X[0] - a1[0], X[1] - a1[1]) > 2 * r || Math.hypot(X[0] - b0[0], X[1] - b0[1]) > 2 * r) continue;
    const f = sample(g, F, X[0], X[1]);
    if (!(f <= level + 1.5 * g.res && f >= level - 0.4 * r)) continue;
    // the run's vertices from a1 (the end of A) to b0 (the start of B) become the one corner
    put.set(i0, X);
    for (let v = (i0 + 1) % n; v !== B; v = (v + 1) % n) drop.add(v);
    drop.add(B);
    put.set(i0, X);
  }
  if (!put.size) return s;
  const out = [];
  for (let i = 0; i < n; i++) { if (put.has(i)) out.push(put.get(i)); else if (!drop.has(i)) out.push(ring[i]); }
  out.push(out[0].slice());
  return out;
}

/** A closed contour pass with an arc lead-in and lead-out on the free side, the control's compensation turned on and off. */
function contourPass(pb, g, F, pts, o) {
  const R = o.leadR;
  const { p0, N, C, S, S0, lineIn, Tq, ov, E, C2, X } = leadGeom(g, F, pts, R, o);
  const cwIn = cross2([S[0] - C[0], S[1] - C[1]], [p0[0] - C[0], p0[1] - C[1]]) < 0;
  const side = o.climb ? 'left' : 'right';
  if (o.ramp) {
    // down along the loop itself from the level above (no plunge into the material)
    pb.plungeTo(S0[0], S0[1], o.prevZ, o.prevZ);
  } else pb.plungeTo(S0[0], S0[1], o.z, o.prevZ);
  if (lineIn) pb.feed(S[0], S[1], pb.at[2], 'lead', { comp: side });
  pb.arc(p0[0], p0[1], pb.at[2], C, cwIn, 'lead');
  if (o.ramp) {
    // down along the loop itself from the level above, round as many times as the ramp angle needs (a helix along the
    // contour), then on round to the loop's start at the depth: the tool never leaves the contour (0.121: it went
    // straight across the part from where the ramp ended to the loop's second point)
    const drop = o.prevZ - o.z;
    const len = Math.max(drop / Math.tan((Math.max(0.5, o.rampAngle) * Math.PI) / 180), 1e-6);
    const n = pts.length - 1;          // pts[n] is pts[0]: a closed loop
    let walked = 0, zz = o.prevZ, i = 0, guard = 0;
    while (zz > o.z + 1e-9 && guard++ < 1e6) {
      const a = pts[i], b = pts[i + 1];
      walked += Math.hypot(b[0] - a[0], b[1] - a[1]);
      zz = Math.max(o.z, o.prevZ - (drop * walked) / len);
      pb.feed(b[0], b[1], Math.max(zz, b[2]), 'ramp');
      i = i + 1 === n ? 0 : i + 1;
    }
    if (i !== 0) pb.along(pts.slice(i), 'cut');
  }
  pb.along(pts, 'cut');
  // a little past the start, then off on an arc
  if (ov > 1e-6) pb.feed(E[0], E[1], pts[1][2], 'cut');
  const cwOut = cross2([E[0] - C2[0], E[1] - C2[1]], [X[0] - C2[0], X[1] - C2[1]]) < 0;
  pb.arc(X[0], X[1], pb.at[2], C2, cwOut, 'lead');
  if (lineIn) pb.feed(X[0] + N[0] * lineIn, X[1] + N[1] * lineIn, pb.at[2], 'lead', { comp: 'off' });
  pb.retract();
}
const norm2 = (v) => { const L = Math.hypot(v[0], v[1]) || 1; return [v[0] / L, v[1] / L]; };
const cross2 = (a, b) => a[0] * b[1] - a[1] * b[0];

/** Tabs on a through contour: the tool rises to the tab's top over each tab (ramps at 45 degrees). */
function withTabs(pts, P, tool, bottom) {
  const L = polyLength(pts);
  const count = Math.max(1, Math.round(P.tabCount || (P.tabSpacing ? L / P.tabSpacing : 4)));
  const w = (P.tabWidth ?? 0.25) + tool.d;
  const top = bottom + (P.tabHeight ?? 0.0625);
  const centers = Array.from({ length: count }, (_, i) => ((i + 0.5) * L) / count);
  // resample finely so the tabs land where asked
  const out = [];
  let s = 0;
  const zAt = (d) => {
    let z = pts[0][2];
    for (const c of centers) {
      const e = Math.abs(d - c) - w / 2;
      if (e <= 0) z = Math.max(z, top);
      else if (e < top - bottom) z = Math.max(z, top - e);
    }
    return z;
  };
  out.push([pts[0][0], pts[0][1], zAt(0)]);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(seg / 0.01));
    for (let k = 1; k <= n; k++) { const t = k / n; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, zAt(s + seg * t)]); }
    s += seg;
  }
  return simplify(out, 0.0005);
}

// ------------------------------------------------------------------ slot, trace
/** A face's corner points in the WCS (its triangles' vertices), [x, y]. */
function faceVerts(ctx, bodyId, face) {
  const b = ctx.bodies.find((x) => x.id === bodyId);
  if (!b) return [];
  const s = b.faceRanges[face * 2], c = b.faceRanges[face * 2 + 1];
  if (s < 0) return [];
  const { pos, idx } = ctx.tris;
  const out = [];
  for (let t = b.triStart + s; t < b.triStart + s + c; t++) out.push([pos[idx[t] * 3], pos[idx[t] * 3 + 1]]);
  return out;
}
/**
 * A straight slot's middle line from its floor's outline (0.121: read from the face's own points, not the grid - the
 * grid's middle ran 0.006" past the slot's end and read a 3/8 slot 0.3625" wide). -> { a, b, width } or null (curved).
 */
export function straightSlot(pts0) {
  // each corner once (a face's triangles share them)
  const pts = [...new Map(pts0.map((p) => [`${p[0].toFixed(6)},${p[1].toFixed(6)}`, p])).values()];
  if (pts.length < 3) return null;
  const mx = pts.reduce((t, p) => t + p[0], 0) / pts.length, my = pts.reduce((t, p) => t + p[1], 0) / pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
  // the long way (the points' main axis), turned to where the slot is narrowest across
  const across = (a) => { const v = [-Math.sin(a), Math.cos(a)]; let lo = Infinity, hi = -Infinity; for (const [x, y] of pts) { const w = x * v[0] + y * v[1]; lo = Math.min(lo, w); hi = Math.max(hi, w); } return hi - lo; };
  let ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  for (const step of [0.5, 0.05, 0.005, 0.0005]) {
    let best = ang, bw = across(ang);
    for (let k = -10; k <= 10; k++) { const a = ang + (k * step * Math.PI) / 180; const w = across(a); if (w < bw - 1e-12) { bw = w; best = a; } }
    ang = best;
  }
  const u = [Math.cos(ang), Math.sin(ang)], v = [-u[1], u[0]];
  let t0 = Infinity, t1 = -Infinity, w0 = Infinity, w1 = -Infinity;
  for (const [x, y] of pts) {
    const t = (x - mx) * u[0] + (y - my) * u[1], w = (x - mx) * v[0] + (y - my) * v[1];
    t0 = Math.min(t0, t); t1 = Math.max(t1, t); w0 = Math.min(w0, w); w1 = Math.max(w1, w);
  }
  const width = w1 - w0, wm = (w0 + w1) / 2;
  if (!(t1 - t0 > width + 1e-6)) return null;
  // straight: every point on the two sides or round the two ends (a half circle each)
  const ra = width / 2;
  const ca = [mx + u[0] * (t0 + ra) + v[0] * wm, my + u[1] * (t0 + ra) + v[1] * wm];
  const cb = [mx + u[0] * (t1 - ra) + v[0] * wm, my + u[1] * (t1 - ra) + v[1] * wm];
  for (const [x, y] of pts) {
    const t = (x - mx) * u[0] + (y - my) * u[1], w = (x - mx) * v[0] + (y - my) * v[1] - wm;
    const end = t < t0 + ra ? Math.hypot(x - ca[0], y - ca[1]) : t > t1 - ra ? Math.hypot(x - cb[0], y - cb[1]) : Math.abs(w);
    if (end > ra + 1e-3) return null;
  }
  return { a: ca, b: cb, width };
}
/**
 * Down a line from z0 to z1 going back and forth along it, never steeper than the ramp angle; then once along it all
 * at the depth (0.121: the ramp ramped only the first leg and the way back dropped the rest at full feed).
 */
export function zigzagDown(pb, line, z0, z1, angle) {
  const tanA = Math.tan((Math.max(0.5, angle) * Math.PI) / 180);
  let dir = 1, zc = z0, guard = 0;
  let pts = line;
  while (zc > z1 + 1e-9 && guard++ < 10000) {
    for (let i = 1; i < pts.length; i++) {
      const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      zc = Math.max(z1, zc - L * tanA);
      pb.feed(pts[i][0], pts[i][1], zc, 'ramp');
    }
    pts = pts.slice().reverse(); dir = -dir;
  }
  // the whole line at the depth (the ramp's legs left it uneven)
  pb.along(pts.map((p) => [p[0], p[1], z1]), 'cut');
  return dir;
}

function slot(ctx, P, tool, pb, H, warnings) {
  const g = ctx.g, r = toolR(tool);
  const jobs = jobsOf(ctx, { ...P, region: 'faces' }, warnings);
  if (!jobs.length) { warnings.push('Pick the slot\'s floor (Slots)'); return {}; }
  let passes = 0, widthSeen = null;
  const faces = (P.faces || []);
  jobs.forEach((job, ji) => {
    const bottom = job.bottom + (P.leaveA || 0);
    const f = faces[ji];
    const st = f ? straightSlot(faceVerts(ctx, f.body, f.face)) : null;
    let mid, width;
    if (st) { width = st.width; mid = [st.a, st.b]; }
    else {
      // a curved slot: its middle from the floor's distance field (the ridge), its width from the field across it
      const { F } = levelField(ctx, bottom, { leaveA: P.leaveA || 0, band: r + 6 * g.res, signedField });
      const reg = regionAt(ctx, F, job);
      let maxF = 0;
      for (let k = 0; k < g.N; k++) if (reg[k] && F[k] > maxF) maxF = F[k];
      width = 2 * maxF + g.res;
      const ridge = [];
      for (let k = 0; k < g.N; k++) if (reg[k] && F[k] >= maxF - g.res * 0.75) ridge.push([cx(g, k % g.nx), cy(g, Math.floor(k / g.nx))]);
      const line = chain(ridge, g.res * 2.5);
      if (line.length < 2) { warnings.push('The slot\'s middle could not be found'); return; }
      mid = simplify(line, P.tolerance || 0.001);
    }
    widthSeen = width;
    const slack = st ? 0.002 : g.res + 0.002;
    if (tool.d > width + slack) { warnings.push(`The slot is ${width.toFixed(4)}" wide: the ${tool.d}" tool does not fit`); return; }
    if (tool.d < width - slack - (st ? 0 : 0.01)) { warnings.push(`The slot is ${width.toFixed(4)}" wide, wider than the ${tool.d}" tool: cleared as a pocket`); passes += clearing(ctx, { ...P, region: 'faces', faces: f ? [f] : P.faces }, tool, pb, H, warnings, 'pocket').passes || 0; return; }
    const lv = levelsOf(H.top, bottom, P.stepdown || tool.d * 0.5, P.multiDepth !== false);
    let prevZ = H.top;
    let line = mid;
    for (const z of lv) {
      const here = pb.at;
      // start at the end nearest the tool
      if (here && Math.hypot(line[line.length - 1][0] - here[0], line[line.length - 1][1] - here[1]) < Math.hypot(line[0][0] - here[0], line[0][1] - here[1])) line = line.slice().reverse();
      if (!(pb.at && Math.abs(pb.at[2] - prevZ) < 1e-9 && Math.hypot(pb.at[0] - line[0][0], pb.at[1] - line[0][1]) < 1e-6)) pb.plungeTo(line[0][0], line[0][1], prevZ, prevZ);
      zigzagDown(pb, line, prevZ, z, P.rampAngle ?? 2);
      prevZ = z;
      passes++;
    }
    pb.retract();
  });
  return { passes, ...(widthSeen !== null ? { width: Math.round(widthSeen * 10000) / 10000 } : {}) };
}
/** Points chained into a line: start at one end (the point farthest from the rest's middle), then nearest each time. */
function chain(points, gap) {
  if (points.length < 2) return points;
  const mx = points.reduce((s, p) => s + p[0], 0) / points.length, my = points.reduce((s, p) => s + p[1], 0) / points.length;
  let si = 0, sd = -1;
  points.forEach((p, i) => { const d = Math.hypot(p[0] - mx, p[1] - my); if (d > sd) { sd = d; si = i; } });
  const left = points.slice();
  const out = [left.splice(si, 1)[0]];
  while (left.length) {
    const q = out[out.length - 1];
    let bi = -1, bd = Infinity;
    left.forEach((p, i) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < bd) { bd = d; bi = i; } });
    if (bd > gap) break;
    out.push(left.splice(bi, 1)[0]);
  }
  return out;
}

/** The picked edges as polylines in the WCS, chained end to end. */
function edgeChains(ctx, edges) {
  const lines = [];
  for (const e of edges || []) {
    const b = ctx.bodies.find((x) => x.id === e.body);
    const pts = b?.edges[e.edge];
    if (pts?.length) lines.push(pts.map((p) => p.slice()));
  }
  const out = [];
  while (lines.length) {
    let cur = lines.shift();
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i], a = cur[cur.length - 1], b = cur[0];
        const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
        if (d(a, l[0]) < 1e-4) cur = [...cur, ...l.slice(1)];
        else if (d(a, l[l.length - 1]) < 1e-4) cur = [...cur, ...l.slice(0, -1).reverse()];
        else if (d(b, l[l.length - 1]) < 1e-4) cur = [...l.slice(0, -1), ...cur];
        else if (d(b, l[0]) < 1e-4) cur = [...l.slice(1).reverse(), ...cur];
        else continue;
        lines.splice(i, 1); grew = true; break;
      }
    }
    out.push(cur);
  }
  return out;
}

function trace(ctx, P, tool, pb, H, warnings) {
  const chains = edgeChains(ctx, P.edges);
  if (!chains.length) { warnings.push('Pick the edges to follow (Curves)'); return {}; }
  const depth = P.depth ?? 0;
  const lv = P.multiDepth && depth > 0 ? levelsOf(0, -depth, P.stepdown || 0.02, true) : [-depth];
  for (const c of chains) {
    let prev = 0;
    for (const dz of lv) {
      const pts = c.map((p) => [p[0], p[1], p[2] + dz - (P.leaveA || 0)]);
      pb.plungeTo(pts[0][0], pts[0][1], pts[0][2], c[0][2] + prev);
      pb.along(pts, 'cut');
      pb.retract();
      prev = dz;
    }
  }
  // an engraving along a curve: the cut asked for (the model leaves it out)
  return { passes: chains.length * lv.length, allow: { skip: true } };
}

// ------------------------------------------------------------------ holes: which, bore, thread, chamfer, drill
/** The holes an operation works on: picked round faces, a diameter range, or every hole. */
export function holesOf(ctx, P, { bosses = false } = {}) {
  const list = bosses ? ctx.bosses : ctx.holes;
  const sel = P.holes || 'all';
  if (sel === 'faces') {
    const want = new Set((P.faces || []).map((f) => `${f.body}|${f.face}`));
    return list.filter((h) => h.faces.some((f) => want.has(`${h.body}|${f}`)));
  }
  if (sel === 'diameter') {
    const lo = (P.dMin ?? 0) - 1e-4, hi = (P.dMax ?? Infinity) + 1e-4;
    return list.filter((h) => h.d >= lo && h.d <= hi);
  }
  return list.slice();
}
/** Holes in a short order (nearest next, then pairs swapped while it gets shorter). */
export function orderHoles(holes, start = [0, 0]) {
  const left = holes.slice();
  const out = [];
  let at = start;
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((h, i) => { const d = Math.hypot(h.x - at[0], h.y - at[1]); if (d < bd) { bd = d; bi = i; } });
    const h = left.splice(bi, 1)[0];
    out.push(h); at = [h.x, h.y];
  }
  const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  for (let pass = 0, better = true; better && pass < 20; pass++) {
    better = false;
    for (let i = 0; i < out.length - 2; i++) for (let j = i + 2; j < out.length - 1; j++) {
      if (D(out[i], out[j]) + D(out[i + 1], out[j + 1]) < D(out[i], out[i + 1]) + D(out[j], out[j + 1]) - 1e-9) { out.splice(i + 1, j - i, ...out.slice(i + 1, j + 1).reverse()); better = true; }
    }
  }
  return out;
}
const holeBottom = (ctx, h, P) => (h.zBottom <= ctx.box.z0 + 1e-3 ? h.zBottom - (P.breakthrough ?? 0.02) : h.zBottom);

function bore(ctx, P, tool, pb, H, warnings) {
  const r = toolR(tool);
  const holes = orderHoles(holesOf(ctx, P), [pb.at?.[0] ?? 0, pb.at?.[1] ?? 0]);
  if (!holes.length) { warnings.push('No holes picked or found for the diameters given'); return {}; }
  const pitch = P.pitch || 0.04;
  let n = 0;
  for (const h of holes) {
    const rr = h.r - r - (P.leaveR || 0);
    if (rr < 0.002) { warnings.push(`A ${h.d.toFixed(4)}" hole is no bigger than the ${tool.d}" tool: drill it instead`); continue; }
    const bottom = holeBottom(ctx, h, P) + (P.leaveA || 0);
    const top = h.zTop;
    pb.goOver(h.x, h.y);
    const zs = Math.min(H.retract, top + H.feed);
    pb.rapid(h.x, h.y, zs);
    // a quarter-circle in from the middle, then down the helix (counter-clockwise: climb on the wall)
    const climb = P.direction !== 'conventional';
    const sgn = climb ? 1 : -1;
    const inC = [h.x + rr / 2, h.y];
    pb.arc(h.x + rr, h.y, zs, inC, !climb, 'lead');
    let zc = zs;
    const turns = [[h.x, h.y + sgn * rr], [h.x - rr, h.y], [h.x, h.y - sgn * rr], [h.x + rr, h.y]];
    while (zc > bottom + 1e-9) for (const q of turns) { zc = Math.max(bottom, zc - pitch / 4); pb.arc(q[0], q[1], zc, [h.x, h.y], !climb, 'ramp'); }
    for (const q of turns) pb.arc(q[0], q[1], bottom, [h.x, h.y], !climb, 'finish');
    pb.feed(h.x, h.y, bottom, 'lead');
    pb.retract(true);
    n++;
  }
  return { holes: n };
}

function threadMill(ctx, P, tool, pb, H, warnings) {
  const external = P.external === true;
  const holes = orderHoles(holesOf(ctx, P, { bosses: external }));
  if (!holes.length) { warnings.push(external ? 'No bosses picked or found for the thread' : 'No holes picked or found for the thread'); return {}; }
  if (tool.type !== 'threadmill') warnings.push('The tool is not a thread mill');
  const rt = toolR(tool);
  let n = 0, deep = 0;
  for (const h of holes) {
    const designation = P.designation || nearestThread('unified', h.d, !external);
    const row = designation ? threadRow('unified', designation) || threadRow('metric', designation) : null;
    if (!row) { warnings.push(`No thread in the library fits a ${h.d.toFixed(4)}" ${external ? 'boss' : 'hole'}: name the thread`); continue; }
    const pitch = row.pitch;
    deep = Math.max(deep, (row.d - (external ? row.minorExt : row.minor)) / 2 + (P.leaveR || 0));
    const length = Math.min(P.length || h.zTop - h.zBottom, h.zTop - h.zBottom);
    const zTop = h.zTop, zBot = zTop - length;
    const passes = Math.max(1, Math.round(P.passes || 1));
    const rFinal = external ? row.minorExt / 2 + rt + (P.leaveR || 0) : row.d / 2 - rt - (P.leaveR || 0);
    const rStart = external ? h.r + rt + 0.01 : Math.max(0.005, h.r - rt - 0.002);
    if (!external && rFinal <= 0.003) { warnings.push(`The ${tool.d}" thread mill is too big for ${row.designation}`); continue; }
    for (let p = 1; p <= passes; p++) {
      const rr = rStart + ((rFinal - rStart) * p) / passes;
      // inside: from the bottom up, counter-clockwise (right hand, climb); outside: from the top down, clockwise
      const up = !external;
      const z0 = up ? zBot : zTop + pitch / 2, z1 = up ? zTop + pitch / 2 : zBot;
      const cw = external;
      const ox = external ? h.x + rr + rt + 0.05 : h.x;
      pb.goOver(ox, h.y);
      pb.rapid(ox, h.y, Math.min(H.retract, zTop + H.feed));
      pb.feed(ox, h.y, z0, 'plunge');
      // a quarter circle on, rising a quarter pitch
      const dzq = (up ? 1 : -1) * pitch / 4;
      const sx = h.x + rr, sy = h.y;
      pb.arc(sx, sy, z0 + dzq, [(ox + sx) / 2, sy], cw, 'lead');
      let zc = z0 + dzq;
      const quarter = cw ? [[h.x, h.y - rr], [h.x - rr, h.y], [h.x, h.y + rr], [h.x + rr, h.y]] : [[h.x, h.y + rr], [h.x - rr, h.y], [h.x, h.y - rr], [h.x + rr, h.y]];
      const turns = Math.ceil(Math.abs(z1 - zc) / pitch);
      for (let t = 0; t < turns; t++) for (const q of quarter) { zc += dzq; pb.arc(q[0], q[1], zc, [h.x, h.y], cw, 'cut'); }
      pb.arc(ox, h.y, zc + dzq, [(ox + sx) / 2, sy], cw, 'lead');
      pb.retract(true);
    }
    n++;
  }
  // the thread is the cut asked for: the teeth reach past the hole the model has by the thread's depth
  return { holes: n, allow: { r: Math.max(0, rt - deep) } };
}

function chamfer(ctx, P, tool, pb, H, warnings) {
  const g = ctx.g;
  const half = ((tool.tip || 90) / 2) * Math.PI / 180;
  const tanA = Math.tan(half);
  const tipR = (tool.tipD || 0) / 2;
  const w = P.width ?? 0.02, t = P.tipOffset ?? 0.01;
  const c = tipR + t * tanA;                     // the tool's axis this far off the edge
  const sink = w / tanA + t;                      // its tip this far below the edge
  if (tipR + w + t * tanA > toolR(tool) + 1e-9) { warnings.push(`A ${w}" chamfer is too wide for this tool`); return {}; }
  const climb = P.direction !== 'conventional';
  const geo = P.geometry || (P.edges?.length ? 'edges' : 'holes');
  // the chamfer is the cut asked for: the model's edge is square, the tool goes down its leg past it
  const allow = { depth: w / tanA };
  let n = 0;
  if (geo === 'holes') {
    for (const h of orderHoles(holesOf(ctx, P))) {
      const rr = h.r - c;
      if (rr <= 0.002) { warnings.push(`A ${h.d.toFixed(4)}" hole is too small to chamfer with this tool`); continue; }
      const z = h.zTop - sink;
      pb.plungeTo(h.x, h.y, z, h.zTop);
      pb.feed(h.x + rr, h.y, z, 'lead');
      pb.arc(h.x - rr, h.y, z, [h.x, h.y], !climb, 'cut');
      pb.arc(h.x + rr, h.y, z, [h.x, h.y], !climb, 'cut');
      pb.feed(h.x, h.y, z, 'lead');
      pb.retract(true);
      n++;
    }
    return { passes: n, allow };
  }
  if (geo === 'outside') {
    const zTop = ctx.box.z1;
    const z = zTop - sink;
    const { F } = levelField(ctx, zTop - 1e-3, { leaveA: 0, band: c + 6 * g.res, signedField });
    const reg = regionAt(ctx, F, { anchor: 'border' });
    for (const l0 of isoAt(g, F, c, (k) => reg[k] || F[k] < c + 2 * g.res).filter((x) => x.closed && x.pts.some(([px, py]) => { const k = cellAt(g, px, py); return k >= 0 && reg[k]; }))) {
      const l = climb ? flip(l0) : l0;
      const loop = [...l.pts, l.pts[0]];
      pb.plungeTo(loop[0][0], loop[0][1], z, zTop);
      pb.along(loop.map((p) => [p[0], p[1], z]), 'cut');
      pb.retract(true);
      n++;
    }
    return { passes: n, allow };
  }
  // picked edges: each chain offset to its free side
  for (const ch of edgeChains(ctx, P.edges)) {
    const z0 = ch[0][2];
    const side = (p, nrm, s) => { const k = cellAt(g, p[0] + nrm[0] * s * g.res * 1.5, p[1] + nrm[1] * s * g.res * 1.5); return k >= 0 && ctx.M[k] < p[2] - 1e-3; };
    const pts = ch.map((p, i) => {
      const a = ch[Math.max(0, i - 1)], b = ch[Math.min(ch.length - 1, i + 1)];
      const T = norm2([b[0] - a[0], b[1] - a[1]]);
      let nrm = [-T[1], T[0]];
      if (!side(p, nrm, 1) && side(p, nrm, -1)) nrm = [T[1], -T[0]];
      return [p[0] + nrm[0] * c, p[1] + nrm[1] * c, p[2] - sink];
    });
    pb.plungeTo(pts[0][0], pts[0][1], pts[0][2], z0);
    pb.along(pts, 'cut');
    pb.retract(true);
    n++;
  }
  if (!n) warnings.push('Pick the edges to chamfer, or chamfer the holes or the outside');
  return { passes: n, allow };
}

function drill(ctx, P, tool, pb, H, warnings) {
  const holes = orderHoles(holesOf(ctx, P), [0, 0]);
  if (!holes.length) { warnings.push('No holes picked or found for the diameters given'); return {}; }
  const tipLen = tool.tip ? (toolR(tool) / Math.tan(((tool.tip / 2) * Math.PI) / 180)) : 0;
  const cyc = P.cycle || (tool.type === 'tap' ? 'tap' : 'drill');
  if (cyc === 'tap' && tool.type !== 'tap') warnings.push('A tapping cycle needs a tap');
  if (tool.type === 'tap') {
    const row = threadRow('unified', tool.thread) || threadRow('metric', tool.thread);
    const off = holes.filter((h) => row && Math.abs(h.d - row.tapDrillDia) > 0.02);
    if (off.length) warnings.push(`${off.length} hole${off.length === 1 ? '' : 's'} not the ${tool.thread} tap drill size (${row.tapDrillDia.toFixed(4)}")`);
  }
  let prevTop = null;
  let n = 0;
  // back to the initial plane (the retract height) between holes unless asked to stay at the R plane
  const retMode = P.retractMode === 'r' ? 'r' : 'initial';
  for (const h of holes) {
    if (tool.type === 'drill' && tool.d > h.d + 0.002) { warnings.push(`A ${h.d.toFixed(4)}" hole is smaller than the ${tool.d}" drill: left out`); continue; }
    let z;
    if (tool.type === 'spot') z = h.zTop - (P.spotDia ?? Math.min(h.d, tool.d) * 0.6) / 2 / Math.tan(((tool.tip || 90) / 2) * Math.PI / 180);
    else if (tool.type === 'tap') z = Math.max(holeBottom(ctx, h, P), h.zTop - (P.depth ?? (h.zTop - h.zBottom)));
    else {
      const through = h.zBottom <= ctx.box.z0 + 1e-3;
      z = through ? h.zBottom - (P.breakthrough ?? 0.02) - (P.tipThrough !== false ? tipLen : 0) : h.zBottom - (P.fullDiameter ? tipLen : 0);
      if (P.depth) z = h.zTop - P.depth;
    }
    const R = h.zTop + H.feed;
    if (prevTop === null) { pb.goOver(h.x, h.y); }
    const sameLevel = prevTop !== null && Math.abs(prevTop - h.zTop) < 1e-6;
    pb.push({ k: 'cycle', cyc, x: h.x, y: h.y, z, r: R, top: h.zTop, q: cyc === 'peck' || cyc === 'chipbreak' ? (P.peck || tool.d) : 0, p: cyc === 'dwell' || cyc === 'boreStop' ? (P.dwell ?? 0.25) : 0, f: 'plunge', ret: sameLevel ? retMode : 'initial', retract: H.retract, d: h.d });
    prevTop = h.zTop;
    n++;
  }
  pb.at = holes.length ? [holes[holes.length - 1].x, holes[holes.length - 1].y, H.retract] : pb.at;
  // what a hole's cycle cuts past the model by design: a spot mark wider than the hole (its chamfer), a drill's point
  // below a flat bottom when the full diameter is asked for
  let depth = 0;
  if (tool.type === 'spot' && P.spotDia) { const tanH = Math.tan(((tool.tip || 90) / 2) * Math.PI / 180); for (const h of holes) depth = Math.max(depth, (P.spotDia / 2 - h.r) / tanH); }
  if (tool.type === 'drill' && P.fullDiameter) depth = Math.max(depth, tipLen);
  return { holes: n, ...(depth > 0 ? { allow: { depth } } : {}) };
}

// ------------------------------------------------------------------ 3D finishing on the tool's centre surface
/**
 * The tool's tip height at each cell (its centre there, dropped onto the model raised by leaveA, grown by leaveR),
 * worked out where mask(k) holds; NONE elsewhere. Blocks of the model whose top cannot lift the tool are skipped.
 */
export function clField(ctx, tool, { leaveR = 0, leaveA = 0, mask = null, floor = NONE } = {}) {
  const { g, M } = ctx;
  const R = toolR(tool) + leaveR;
  const rc = Math.ceil(R / g.res);
  const stamp = [];
  for (let dj = -rc; dj <= rc; dj++) for (let di = -rc; di <= rc; di++) {
    const rho = Math.hypot(di, dj) * g.res;
    if (rho <= R + 1e-9) stamp.push(di, dj, -shapeAt(tool, Math.min(rho, R), leaveR));
  }
  // block maxima (8 x 8 cells)
  const B = 8, bnx = Math.ceil(g.nx / B), bny = Math.ceil(g.ny / B);
  const bm = new Float32Array(bnx * bny).fill(NONE);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const b = Math.floor(j / B) * bnx + Math.floor(i / B); if (M[j * g.nx + i] > bm[b]) bm[b] = M[j * g.nx + i]; }
  const CL = new Float32Array(g.N).fill(NONE);
  const cand = new Int32Array(bnx * bny);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const k = j * g.nx + i;
    if (mask && !mask(k)) continue;
    // the highest block in reach first gives a good starting best
    let best = floor;
    const bi0 = Math.max(0, Math.floor((i - rc) / B)), bi1 = Math.min(bnx - 1, Math.floor((i + rc) / B));
    const bj0 = Math.max(0, Math.floor((j - rc) / B)), bj1 = Math.min(bny - 1, Math.floor((j + rc) / B));
    // the blocks in reach, highest first (an insertion sort into a reused list: a handful of them)
    let nc = 0;
    for (let bj = bj0; bj <= bj1; bj++) for (let bi = bi0; bi <= bi1; bi++) {
      const b = bj * bnx + bi, v = bm[b];
      if (v <= NONE / 2) continue;
      let q = nc++;
      while (q > 0 && bm[cand[q - 1]] < v) { cand[q] = cand[q - 1]; q--; }
      cand[q] = b;
    }
    for (let c = 0; c < nc; c++) {
      const b = cand[c], v = bm[b], bi = b % bnx, bj = (b - bi) / bnx;
      if (v + leaveA <= best) break;
      const ci0 = bi * B, cj0 = bj * B;
      for (let jj = Math.max(cj0, j - rc); jj < Math.min(cj0 + B, j + rc + 1, g.ny); jj++) for (let ii = Math.max(ci0, i - rc); ii < Math.min(ci0 + B, i + rc + 1, g.nx); ii++) {
        const m = M[jj * g.nx + ii];
        if (m <= NONE / 2 || m + leaveA <= best) continue;
        const di = ii - i, dj = jj - j, d2 = (di * di + dj * dj) * g.res * g.res;
        if (d2 > (R + 1e-9) * (R + 1e-9)) continue;
        const z = m + leaveA - shapeAt(tool, Math.sqrt(d2), leaveR);
        if (z > best) best = z;
      }
    }
    CL[k] = best;
  }
  return CL;
}

function finish3d(ctx, P, tool, pb, H, warnings, style) {
  const g = ctx.g, r = toolR(tool);
  const bottom = P.heights?.bottom && P.heights.bottom.from !== 'selection' ? H.bottom : ctx.box.z0;
  // where the tool's centre may go: over the model (its silhouette) or over the whole stock
  const bound = P.boundary || 'silhouette';
  const inside = bound === 'stock' ? (k) => ctx.S0[k] > NONE / 2 : (k) => ctx.M[k] > NONE / 2;
  // the tool's centre surface on the grid: what the waterline's levels, the scallop's distances and the slope limits
  // read (parallel rows with no slope limit read none of it: their heights are dropped point by point)
  const slopes = style === 'parallel' && ((P.slopeMin ?? 0) > 1e-6 || (P.slopeMax ?? 90) < 90 - 1e-6);
  const CL = style !== 'parallel' || slopes ? clField(ctx, tool, { leaveR: P.leaveR || 0, leaveA: P.leaveA || 0, mask: inside, floor: bottom }) : null;
  const ok = CL ? (k) => inside(k) && CL[k] > NONE / 2 : inside;
  const tol = P.tolerance || 0.001;
  const so = P.stepover || tool.d * 0.1;
  const climb = P.direction !== 'conventional';
  const slopeAt = (x, y) => { const h = g.res; const gx = (sample(g, CL, x + h, y) - sample(g, CL, x - h, y)) / (2 * h), gy = (sample(g, CL, x, y + h) - sample(g, CL, x, y - h)) / (2 * h); return Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI; };
  // the tool's height there: dropped onto the model at that very point (0.121: read between the cells' heights, a path
  // climbing a wall cut its corner - the heights between cells are not straight there)
  const leaveR = P.leaveR || 0, leaveA = P.leaveA || 0, RR = r + leaveR;
  const BK = 8, bnx = Math.ceil(g.nx / BK), bny = Math.ceil(g.ny / BK);
  const bmax = new Float32Array(bnx * bny).fill(NONE);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const b = Math.floor(j / BK) * bnx + Math.floor(i / BK), m = ctx.M[j * g.nx + i]; if (m > bmax[b]) bmax[b] = m; }
  const cand = new Int32Array(bnx * bny);
  const zAt = (x, y) => {
    const k = cellAt(g, x, y);
    if (k < 0 || !ok(k)) return NaN;
    // the blocks in reach, highest first: once a block's highest point cannot lift the tool past the best, stop
    const bi0 = Math.max(0, Math.floor((x - RR - g.x0) / g.res / BK)), bi1 = Math.min(bnx - 1, Math.floor((x + RR - g.x0) / g.res / BK));
    const bj0 = Math.max(0, Math.floor((y - RR - g.y0) / g.res / BK)), bj1 = Math.min(bny - 1, Math.floor((y + RR - g.y0) / g.res / BK));
    // the candidate blocks, highest first (an insertion sort: a handful of them)
    let nc = 0;
    for (let bj = bj0; bj <= bj1; bj++) for (let bi = bi0; bi <= bi1; bi++) {
      const b = bj * bnx + bi, v = bmax[b];
      if (v <= NONE / 2) continue;
      let q = nc++;
      while (q > 0 && bmax[cand[q - 1]] < v) { cand[q] = cand[q - 1]; q--; }
      cand[q] = b;
    }
    let best = bottom;
    const RR2 = (RR + 1e-9) * (RR + 1e-9);
    for (let c = 0; c < nc; c++) {
      const b = cand[c];
      if (bmax[b] + leaveA <= best) break;
      const bi = b % bnx, bj = (b - bi) / bnx;
      const i0 = bi * BK, j0 = bj * BK;
      for (let j = j0; j < Math.min(j0 + BK, g.ny); j++) {
        const dy = g.y0 + (j + 0.5) * g.res - y;
        if (dy * dy > RR2) continue;
        const row = j * g.nx;
        for (let i = i0; i < Math.min(i0 + BK, g.nx); i++) {
          const m = ctx.M[row + i];
          if (m + leaveA <= best) continue;
          const dx = g.x0 + (i + 0.5) * g.res - x;
          const d2 = dx * dx + dy * dy;
          if (d2 > RR2) continue;
          const rho = Math.sqrt(d2);
          const z = m + leaveA - shapeAt(tool, rho, leaveR);
          if (z > best) best = z;
        }
      }
    }
    return best;
  };
  // where the height jumps between two points (a wall's top edge) the points in between are found by halving: the
  // path climbs the wall where the tool meets it, never on a slant through its corner
  const steep = (pts) => {
    const out = [pts[0]];
    const fill = (a, b, depth) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (depth > 14 || L < 2e-5 || Math.abs(b[2] - a[2]) <= 3 * L + tol) { out.push(b); return; }
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const zm = zAt(m[0], m[1]);
      if (!Number.isFinite(zm)) { out.push(b); return; }
      const q = [m[0], m[1], zm];
      fill(a, q, depth + 1); fill(q, b, depth + 1);
    };
    for (let i = 1; i < pts.length; i++) fill(pts[i - 1], pts[i], 0);
    return out;
  };
  let spans = [];
  if (style === 'parallel') {
    const a = ((P.angle || 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < g.N; k++) if (ok(k)) { const x = cx(g, k % g.nx), y = cy(g, Math.floor(k / g.nx)); const u = x * ca + y * sa, v = -x * sa + y * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    if (!Number.isFinite(u0)) { warnings.push('Nothing to finish inside the boundary'); return {}; }
    const lim = [P.slopeMin ?? 0, P.slopeMax ?? 90];
    let row = 0;
    for (let v = v0 + so / 2; v <= v1 + 1e-9; v += so, row++) {
      const rowSpans = [];
      let cur = [];
      const flush = () => { if (cur.length > 1) rowSpans.push(simplify(steep(cur), tol)); cur = []; };
      for (let u = u0; u <= u1 + 1e-9; u += g.res * 0.5) {
        const x = u * ca - v * sa, y = u * sa + v * ca;
        const z = zAt(x, y);
        const s = Number.isFinite(z) ? (slopes ? slopeAt(x, y) : 0) : NaN;
        if (!Number.isFinite(z) || !(s >= lim[0] - 1e-6 && s <= lim[1] + 1e-6)) { flush(); continue; }
        cur.push([x, y, z]);
      }
      flush();
      // zigzag: every other row the other way
      if (row % 2 === 1) { rowSpans.reverse(); for (const s of rowSpans) s.reverse(); }
      spans.push(...rowSpans);
    }
  } else if (style === 'contour') {
    let zt = -Infinity;
    for (let k = 0; k < g.N; k++) if (ok(k) && CL[k] > zt) zt = CL[k];
    const lv = levelsOf(zt, bottom + 1e-4, P.stepdown || tool.d * 0.1, true);
    const minSlope = P.slopeMin ?? 30;
    for (const z of lv) {
      for (const l0 of isoLines(g, CL, z, ok)) {
        const l = climb ? l0 : flip(l0);
        let cur = [];
        const pts = l.closed ? [...l.pts, l.pts[0]] : l.pts;
        for (const [x, y] of pts) {
          // on the level, lifted where the model at that very point stands higher than the cells said
          if (slopeAt(x, y) >= minSlope - 1e-6) { const ze = zAt(x, y); cur.push([x, y, Number.isFinite(ze) ? Math.max(z, ze) : z]); }
          else { if (cur.length > 1) spans.push(simplify(steep(cur), tol)); cur = []; }
        }
        if (cur.length > 1) spans.push(simplify(steep(cur), tol));
      }
    }
  } else {
    // scallop: rings a constant step apart measured on the surface, from the boundary in
    const seeds = [];
    for (let k = 0; k < g.N; k++) {
      if (!ok(k)) continue;
      const i = k % g.nx;
      if ((i > 0 && !ok(k - 1)) || (i < g.nx - 1 && !ok(k + 1)) || (k >= g.nx && !ok(k - g.nx)) || (k < g.N - g.nx && !ok(k + g.nx))) seeds.push([k, 0]);
    }
    const G = geodesic(g, ok, seeds, (k) => CL[k]);
    let gmax = 0;
    for (let k = 0; k < g.N; k++) if (ok(k) && Number.isFinite(G[k]) && G[k] > gmax) gmax = G[k];
    for (let d = so / 2; d < gmax; d += so) {
      for (const l0 of isoLines(g, G, d, (k) => ok(k) && Number.isFinite(G[k]))) {
        const l = climb ? flip(l0) : l0;
        const pts = (l.closed ? [...l.pts, l.pts[0]] : l.pts).map(([x, y]) => [x, y, zAt(x, y)]).filter((p) => Number.isFinite(p[2]));
        if (pts.length > 1) spans.push(simplify(steep(pts), tol));
      }
    }
  }
  spans = spans.filter((s) => s.length > 1);
  if (!spans.length) { warnings.push('Nothing to finish: no surface in reach for these settings'); return {}; }
  // in order: each next span the nearest start (parallel keeps its rows)
  const ordered = style === 'parallel' ? spans : (() => { const left = spans.slice(), out = []; let at = [0, 0]; while (left.length) { let bi = 0, bd = Infinity; left.forEach((s, i) => { const d = Math.hypot(s[0][0] - at[0], s[0][1] - at[1]); if (d < bd) { bd = d; bi = i; } }); const s = left.splice(bi, 1)[0]; out.push(s); at = s[s.length - 1]; } return out; })();
  for (const s of ordered) {
    const p0 = s[0];
    // a short hop over the surface stays down (the tool's centre dropped along it); a long one goes up
    const near = pb.at && Math.hypot(p0[0] - pb.at[0], p0[1] - pb.at[1]) <= Math.max(3 * so, 2 * g.res) && pb.at[2] < H.retract - 1e-9;
    if (near) {
      const a = pb.at, n = Math.max(1, Math.ceil(Math.hypot(p0[0] - a[0], p0[1] - a[1]) / (g.res * 0.5)));
      const hop = [a.slice()];
      for (let i = 1; i <= n; i++) { const x = a[0] + ((p0[0] - a[0]) * i) / n, y = a[1] + ((p0[1] - a[1]) * i) / n; const zc = zAt(x, y); hop.push([x, y, Math.max(Number.isFinite(zc) ? zc : -Infinity, a[2] + ((p0[2] - a[2]) * i) / n)]); }
      for (const q of steep(hop).slice(1)) pb.feed(q[0], q[1], q[2], 'link');
    } else {
      // down from the stock's top at the feed (0.121: a rapid to just over the surface went into what a roughing pass
      // leaves - its steps stand well over the stock to leave - and the check found a rapid into the stock)
      pb.plungeTo(p0[0], p0[1], p0[2], Math.max(p0[2], H.top));
    }
    pb.along(s, 'cut', { arcs: style === 'contour' });
  }
  pb.retract();
  return { passes: spans.length };
}
