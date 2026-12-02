// A shop drawing's background (0.64.0): the architecture of the sheet the takeoff was read from - its walls, doors,
// windows, fixtures, ceiling and other architectural lines, grids with their bubbles, room names and numbers - with the
// engineer's duct, air devices, tags, notes, dimensions and title block left out, as AlmostTakeoff sorts a sheet into
// layers (jdtakeoff/engine/layers.js classifyPage, with what its engine read on the sheet). Drawn screened grey under
// the duct the takeoff built. Pure (Node-tested).
//
//   BACK_GROUPS                       [[group, words]] what a background can show, in the order the view lists them
//                                     (SHEET_GROUPS: the takeoff's own sheet's, its other words being the engineer's)
//   groupOfClass(layerId, arch) -> group    the background group a layer class belongs to, or null (left out); arch:
//                                     an architect's sheet (its black lines are its architecture, its words kept)
//   backgroundOf(page, sorted, { toUser, arch })   the kept lines and words of a page read by the engine (setread.js page, the
//       classes classifyPage gave it): { lines: [{ g, dash, pts (flat, page points: y up, unrotated) }],
//       words: [{ g, t, x, y (the baseline's start), size, ang (degrees, counter-clockwise) }] }
//   onPlan(bg, cal, { groups, box }) -> { lines: [flat], dashed: [flat], words: [{ t, x, y, size, ang }] }   in plan
//       inches through the takeoff's sheet placement (sheet/calib.js), only the groups asked for, only what is in
//       box [x0, y0, x1, y1] (plan inches)
import { LAYER_IDS } from '../jdtakeoff/engine/layers.js';
import { toPlan } from '../sheet/calib.js';

export const BACK_GROUPS = [
  ['wall', 'Walls'], ['door', 'Doors'], ['window', 'Windows'], ['fixture', 'Fixtures and furniture'],
  ['other', 'Ceiling and other architecture'], ['grid', 'Grids'], ['room', 'Room names'], ['text', 'Other words'], ['dim', 'Dimensions'],
];
export const BACK_ALL = Object.freeze(BACK_GROUPS.map(([g]) => g));
/** The groups a background of the takeoff's own sheet can show (its other words and dimensions are the engineer's: never kept). */
export const SHEET_GROUPS = BACK_GROUPS.filter(([g]) => g !== 'text' && g !== 'dim');
/** The groups only an architect's sheet has. */
export const ARCH_ONLY = new Set(['text', 'dim']);

const CLASS_GROUP = {
  'arch.wall': 'wall', 'arch.door': 'door', 'arch.window': 'window', 'arch.fixture': 'fixture', 'arch.hidden': 'other',
  'arch.other': 'other', arch: 'other', 'grid.line': 'grid', 'grid.bubble': 'grid', grid: 'grid', 'tag.room': 'room',
};
// an architect's sheet (arch): drawn in black, so what the engine calls heavy lines are its cut walls and the rest of
// its drawing (pens, dashes, symbols) its architecture; its words are kept, all but the title block's and the
// schedules'; its dimensions (and a ceiling height the engine took for one) a group of their own
const ARCH_GROUP = {
  ...CLASS_GROUP, heavy: 'wall', hidden: 'other', pipe: 'other', other: 'other', symbol: 'other', duct: 'other',
  'duct.SA': 'other', 'duct.RA': 'other', 'duct.EA': 'other', 'duct.TA': 'other', 'duct.OA': 'other', 'duct.unread': 'other',
  device: 'fixture', equip: 'fixture', 'equip.vav': 'fixture', 'equip.unit': 'fixture', 'hatch.pattern': 'other', 'tag.leader': 'other', dim: 'dim',
};
const ARCH_WORD = (id) => (id === 'tag.room' ? 'room' : id === 'text.dim' ? 'dim' : /^(sheet|text\.table|text\.title)/.test(id) ? null : 'text');
export const groupOfClass = (id, arch = false) => (arch ? ARCH_GROUP[id] : CLASS_GROUP[id]) || null;

/** A cubic curve flattened: control points q [x0, y0, x1, y1, x2, y2, x3, y3] -> points. */
function bezier(q, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = 1 - t;
    const a = s * s * s, b = 3 * s * s * t, c = 3 * s * t * t, d = t * t * t;
    out.push([a * q[0] + b * q[2] + c * q[4] + d * q[6], a * q[1] + b * q[3] + c * q[5] + d * q[7]]);
  }
  return out;
}

/** A path's straight segments chained into polylines where one starts where the last ended. */
function chain(segs) {
  const out = [];
  let cur = null;
  for (const s of segs) {
    if (cur && Math.abs(cur[cur.length - 2] - s.x1) < 1e-6 && Math.abs(cur[cur.length - 1] - s.y1) < 1e-6) cur.push(s.x2, s.y2);
    else { cur = [s.x1, s.y1, s.x2, s.y2]; out.push(cur); }
  }
  return out;
}

/** The kept lines and words of a page the engine read (see the header). */
export function backgroundOf(page, sorted, { toUser = (x, y) => [x, y], arch = false } = {}) {
  const pg = page.pg;
  const lines = [], words = [];
  const user = (pts) => { const o = new Array(pts.length); for (let k = 0; k + 1 < pts.length; k += 2) { const u = toUser(pts[k], pts[k + 1]); o[k] = u[0]; o[k + 1] = u[1]; } return o; };
  for (let pi = 0; pi < pg.paths.length; pi++) {
    const g = groupOfClass(LAYER_IDS[sorted.paths[pi]], arch);
    if (!g) continue;
    const p = pg.paths[pi];
    // (a fill on an architect's sheet - a mask behind words, a solid - is no line to draw)
    if (arch && p.paint === 'f') continue;
    const dash = !!p.dash;
    for (const pl of chain(pg.segs.slice(p.s, p.s + p.n))) lines.push({ g, dash, pts: user(pl) });
    for (let k = p.c0; k < p.c0 + p.nc; k++) {
      const q = pg.curves[k].q;
      const size = Math.hypot(q[6] - q[0], q[7] - q[1]) + Math.hypot(q[2] - q[0], q[3] - q[1]) + Math.hypot(q[6] - q[4], q[7] - q[5]);
      lines.push({ g, dash, pts: user(bezier(q, Math.max(4, Math.min(24, Math.ceil(size / 2)))).flat()) });
    }
  }
  const W = page.words || [];
  for (let wi = 0; wi < W.length; wi++) {
    const g = arch ? ARCH_WORD(LAYER_IDS[sorted.words[wi]] || 'other') : groupOfClass(LAYER_IDS[sorted.words[wi]]);
    if (!g) continue;
    const w = W[wi];
    const t = String(w.t ?? '').trim();
    if (!t || !(w.size > 0)) continue;
    const dx = w.dx ?? 1, dy = w.dy ?? 0, a0 = w.a0 ?? 0, n = w.n ?? 0;
    // the baseline's start, and the way it reads, in page points
    const b = [dx * a0 - dy * n, dy * a0 + dx * n];
    const p0 = toUser(b[0], b[1]), p1 = toUser(b[0] + dx, b[1] + dy);
    words.push({ g, t, x: p0[0], y: p0[1], size: w.size, ang: (Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180) / Math.PI });
  }
  return { lines, words };
}

/** A background in plan inches through a sheet placement, only the groups asked for and what is in box (see the header). */
export function onPlan(bg, cal, { groups = BACK_ALL, box = null } = {}) {
  const want = new Set(groups);
  const k = (cal?.ptPerFt || 0) / 12;
  const out = { lines: [], dashed: [], words: [] };
  if (!bg || !(k > 0)) return out;
  const inBox = (x0, y0, x1, y1) => !box || (x1 >= box[0] && x0 <= box[2] && y1 >= box[1] && y0 <= box[3]);
  for (const l of bg.lines || []) {
    if (!want.has(l.g)) continue;
    const q = new Array(l.pts.length);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i + 1 < l.pts.length; i += 2) {
      const p = toPlan(cal, [l.pts[i], l.pts[i + 1]]);
      q[i] = p[0]; q[i + 1] = p[1];
      if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
    }
    if (!inBox(x0, y0, x1, y1)) continue;
    (l.dash ? out.dashed : out.lines).push(q);
  }
  for (const w of bg.words || []) {
    if (!want.has(w.g)) continue;
    const p = toPlan(cal, [w.x, w.y]);
    if (!inBox(p[0], p[1], p[0], p[1])) continue;
    out.words.push({ t: w.t, x: p[0], y: p[1], size: w.size / k, ang: w.ang - (cal.rotationDeg || 0) });
  }
  return out;
}
