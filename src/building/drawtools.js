// The drawing tools' points-to-command logic (0.106.0, part B2): what a person's clicks and typed values become. Pure (Node-tested),
// nothing here touches the page. Every command is made by aitool.js's `plan` (the AI tool's actions: one place), so a person drawing a
// wall and an AI adding one get the same record; this file turns clicks into that call's arguments (inches, names, ids) and reads
// what is under the pointer (a wall to put a door in, a room's outline).
//
//   planCtx(live, levelId, { preview }) -> the context plan() takes (a preview's ids are made up and never spent)
//   wallCmd(points, o, ctx)  doorCmd / windowCmd(hit, o, ctx)  gridCmd(a, b, o, ctx)  levelCmd(o, ctx)  floorCmd(spec, o, ctx)
//   ceilingCmd(spec, o, ctx)  roofCmd(outline, dirDeg, o, ctx)  roomCmd(point, o, ctx)  stairCmd(a, b, o, ctx)
//       -> { cmd, label, ids, gap?, number? }; throws ToolRefusal (plain words) when the clicks cannot make it
//   wallHit(ctx, p, tolIn) -> { id, s, len, side, dist, a, b, t, name } | null     the wall under a point (plan inches)
//   roomHit(ctx, p) -> { ok, outline: [[x, y]], levelId } | { ok: false, gap?: { at: [x, y], words } }
//   nextMark(view, kind) 'D-101' | 'W-101'    nextLevel(view) { name, elevationIn }    defaultsOf(ctx) the option rows' first values
//   Points are [x, y] in the plan's inches from its zero (what the meshes use); `abs(p, O)` makes them the model's own inches.
import { plan, typesOf, ToolRefusal, roomGapWords, nextNumber, DEFAULTS, ftIn } from './aitool.js';
import { sizeOfType } from './types.js';
import { wallsOf, nearOnSegment } from './snaps.js';
import { typedDirection } from '../core/linecue.js';

const MM = 25.4;
export { ToolRefusal };
export const abs = (p, O = [0, 0]) => [p[0] + O[0], p[1] + O[1]];
export const rel = (p, O = [0, 0]) => [p[0] - O[0], p[1] - O[1]];

/** The context plan() takes. A preview's ids are made up (`ac-pv-1`) so looking at a ghost spends none of the design's. */
export function planCtx(live, levelId, { preview = false } = {}) {
  let n = 0;
  return {
    B: live.B, head: live.head, view: live.building(), level: levelId || null,
    newId: preview ? () => `ac-pv-${++n}` : () => live.newId(),
    newPrefix: preview ? () => `ac-pv${++n}` : () => live.newPrefix(),
  };
}

const levelsOf = (ctx) => ctx.view.levels;
export const levelAbove = (ctx, id) => { const L = levelsOf(ctx); const i = L.findIndex((l) => l.id === id); return i >= 0 ? L[i + 1] || null : null; };

// ───────────── what the option rows start with ─────────────
/** The next free mark: D-101, D-102 ... (doors) / W-101 ... (windows). */
export function nextMark(view, kind) {
  const pre = kind === 'window' ? 'W' : 'D';
  const re = new RegExp(`^${pre}-?(\\d+)$`, 'i');
  let top = 100;
  for (const id of view.order) { const n = view.info[id]; if (n.kind !== kind) continue; const m = re.exec(String(n.mark ?? '').trim()); if (m) top = Math.max(top, Number(m[1])); }
  return `${pre}-${top + 1}`;
}

/** The next level's name and floor: "Level 3" ten feet over the highest one. */
export function nextLevel(view) {
  const L = view.levels;
  const top = L[L.length - 1];
  const names = new Set(L.map((l) => String(l.name).trim().toLowerCase()));
  let n = L.length + 1;
  while (names.has(`level ${n}`)) n++;
  return { name: `Level ${n}`, elevationIn: top ? Math.round((top.elevationMm / MM + 120) * 16) / 16 : 0 };
}

/** The types a tool offers, [{ id, name }]: the model's own, in the order it holds them. */
export function typeOptions(ctx, kind) {
  return typesOf(ctx, kind).filter((t) => !t.preset).map((t) => ({ id: t.id, name: t.name, ...t }));
}

/** The width a type draws a door or window at, inches (null when it has none). */
export function typeWidthIn(ctx, typeId) {
  const t = typeId ? ctx.head.elements[typeId] : null;
  const w = t ? sizeOfType(t).widthMm : null;
  return w ? w / MM : null;
}

// ───────────── what is under the pointer ─────────────
/** The wall under p (the plan's inches): within half its thickness and `tolIn`; s = how far along it (inches from its first end),
 *  side = +1 on the wall's left (the way the engine's own side +1 swings a door), -1 on its right. */
export function wallHit(ctx, p, tolIn = 6) {
  let best = null;
  for (const w of wallsOf(ctx)) {
    const n = nearOnSegment(p, w.a, w.b);
    const reach = w.t / 2 + tolIn;
    if (n.d > reach) continue;
    if (best && n.d >= best.dist) continue;
    const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1], len = Math.hypot(dx, dy);
    const cross = dx * (p[1] - w.a[1]) - dy * (p[0] - w.a[0]);
    best = { id: w.id, s: n.s * len, len, side: cross >= 0 ? 1 : -1, dist: n.d, a: w.a, b: w.b, t: w.t, name: w.name };
  }
  return best;
}

/** The room the walls close round p: { ok, outline: [[x, y]] (plan inches), levelId } or { ok: false, gap }. */
export function roomHit(ctx, p, O = [0, 0]) {
  const lv = ctx.level;
  if (!lv) return { ok: false };
  let r = null;
  try { r = ctx.B.roomAt(ctx.head.elements, lv, { x: (p[0] + O[0]) * MM, y: (p[1] + O[1]) * MM }); } catch { r = null; }
  if (r?.ok && r.outline?.length >= 3) return { ok: true, outline: r.outline.map((q) => [q.x / MM - O[0], q.y / MM - O[1]]), levelId: lv };
  const gap = r?.gap?.at ? { at: [r.gap.at.x / MM - O[0], r.gap.at.y / MM - O[1]], elementId: r.gap.elementId } : null;
  return { ok: false, gap };
}

/** The room already on this level that holds the point `p` (plan inches): { number, name } or null. A space is one room: the engine refuses a second. */
export function roomHere(ctx, p, O = [0, 0]) {
  const x = (p[0] + O[0]) * MM, y = (p[1] + O[1]) * MM;
  for (const r of Object.values(ctx.head.elements)) {
    if ((r.kind !== 'space' && r.kind !== 'room') || (r.levelId || r.level) !== ctx.level) continue;
    const ring = r.bounds?.outline || r.outline;
    if (!ring || ring.length < 3) continue;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    if (inside) return { number: r.number ?? '', name: r.name ?? '' };
  }
  return null;
}

// ───────────── the commands ─────────────
const fixed = (v) => Math.round(v * 1e4) / 1e4;
const P2 = (p, O) => { const a = abs(p, O); return [fixed(a[0]), fixed(a[1])]; };

/** Walls: a chain of points (or a closed one). o: { type, top ('unconnected' | a level's id), heightIn, location ('center' | 'face-out' | 'face-in'), fire, closed, chain, O } */
export function wallCmd(points, o, ctx) {
  const O = o.O || [0, 0];
  const a = { points: points.map((p) => P2(p, O)), chain: o.chain !== false, level: ctx.level };
  if (o.closed) a.closed = true;
  if (o.type) a.type = o.type;
  if (o.top && o.top !== 'unconnected') a.top_level = o.top;
  else if (o.top === 'unconnected') a.height_in = o.heightIn ?? 120;
  a.location_line = { 'face-out': 'left_face', 'face-in': 'right_face' }[o.location] || 'center';
  if (o.fire) a.fire_rating = o.fire;
  return plan('add_wall', a, ctx);
}

/** A door or window on the wall `hit` (from wallHit): o: { type, mark, sillIn, swing ('type' | 'left' | 'right'), flip, O } */
export function openingCmd(kind, hit, o, ctx) {
  if (!hit) throw new ToolRefusal('Pick a wall to put it in');
  const w = typeWidthIn(ctx, o.type) ?? 36;
  const s = Math.max(w / 2, Math.min(hit.len - w / 2, hit.s));
  const a = { host: hit.id, at_in: fixed(s), flip: (hit.side < 0) !== !!o.flip };
  if (o.type) a.type = o.type;
  if (o.mark) a.mark = o.mark;
  if (kind === 'window' && o.sillIn !== undefined && o.sillIn !== null) a.sill_in = o.sillIn;
  if (kind === 'door' && (o.swing === 'left' || o.swing === 'right')) a.swing = o.swing;
  return plan(kind === 'window' ? 'add_window' : 'add_door', a, ctx);
}
export const doorCmd = (hit, o, ctx) => openingCmd('door', hit, o, ctx);
export const windowCmd = (hit, o, ctx) => openingCmd('window', hit, o, ctx);

export function gridCmd(a, b, o, ctx) {
  const args = { a: P2(a, o.O), b: P2(b, o.O), level: ctx.level };
  if (o.label) args.label = o.label;
  return plan('add_grid', args, ctx);
}

export function levelCmd(o, ctx) {
  return plan('add_level', { name: o.name, elevation_in: o.elevationIn }, ctx);
}

/** A floor: spec = { outline } (plan inches) or { room: id }; o: { type, offsetIn?, O } */
export function floorCmd(spec, o, ctx) {
  const a = { level: ctx.level, outline: spec.outline.map((p) => P2(p, o.O)) };
  if (o.type) a.type = o.type;
  return plan('add_floor', a, ctx);
}

/** A ceiling: spec = { outline }; o: { type, heightIn, O } */
export function ceilingCmd(spec, o, ctx) {
  const a = { level: ctx.level, outline: spec.outline.map((p) => P2(p, o.O)), height_in: o.heightIn ?? DEFAULTS.ceilingIn };
  if (o.type) a.type = o.type;
  return plan('add_ceiling', a, ctx);
}

/** A roof: the footprint and the way it rises (degrees from +x, counter-clockwise). o: { risePer12, O } */
export function roofCmd(outline, dirDeg, o, ctx) {
  return plan('add_roof', { level: ctx.level, outline: outline.map((p) => P2(p, o.O)), rise_per_12: o.risePer12 ?? DEFAULTS.roofRise, direction_deg: Math.round(dirDeg * 100) / 100 }, ctx);
}

/** A room found from its walls round `point`; o: { number, name, O }. The answer's `gap()` says where an open room leaks. */
export function roomCmd(point, o, ctx) {
  const a = { level: ctx.level, point: P2(point, o.O) };
  if (o.number) a.number = o.number;
  if (o.name !== undefined) a.name = o.name;
  return plan('add_room', a, ctx);
}

export function stairCmd(a, b, o, ctx) {
  return plan('add_stair', { level: ctx.level, from: P2(a, o.O), to: P2(b, o.O), width_in: o.widthIn ?? DEFAULTS.stairIn }, ctx);
}

/** The direction (degrees, counter-clockwise from +x) from `from` to `to`. */
export const bearing = (from, to) => ((Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI + 360) % 360;
export { ftIn, roomGapWords, nextNumber, DEFAULTS };

// ───────────── the words (one place: the tools' toasts and hints, and the tests that compare them) ─────────────
export const SAY = Object.freeze({
  needBuilding: 'Start a building first (BUILDING > OPEN > New Building)',
  pickWall: 'Pick a wall to put it in',
  noLevelAbove: 'Add a level above first',
  tooShort: 'Click away from the first point to draw it',
  pickFirst: (verb) => `Pick what to ${verb} first`,
  nextPart: (what) => `${what} comes with the next part`,
});

/** Polygon area, square inches (the plan's outline). */
export function areaIn2(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
}
/**
 * The point a typed length and angle (degrees, counter-clockwise from +x) make from `from`; what is not typed is the pointer's.
 * (0.108.0) `side` (+1 / -1: the side of the +x direction the pointer is on, src/core/linecue.js lineCue's angle.side): a typed
 * angle then goes on that side (45 with the pointer below the line is 45 below it); a negative angle or one over
 * 180 is as typed. Without `side` the angle is counter-clockwise as typed (Move, Copy, Rotate and the grips).
 */
export function hudPoint(from, p, vals = [], { side = 0 } = {}) {
  let L = Math.hypot(p[0] - from[0], p[1] - from[1]);
  let A = (Math.atan2(p[1] - from[1], p[0] - from[0]) * 180) / Math.PI;
  const t0 = vals[0]?.typed && !vals[0].bad, t1 = vals[1]?.typed && !vals[1].bad;
  if (t0) L = vals[0].value;
  if (t1) A = side ? (() => { const d = typedDirection(vals[1].value, side); return (Math.atan2(d[1], d[0]) * 180) / Math.PI; })() : vals[1].value;
  const r = (A * Math.PI) / 180;
  return { p: [from[0] + L * Math.cos(r), from[1] + L * Math.sin(r)], length: L, angle: ((A % 360) + 360) % 360, typed: !!(t0 || t1) };
}
/** The angle a line makes with +x, 0 to 180 (the arc's: the shorter way round), what the Angle box shows. */
export const arcAngle = (from, to) => Math.abs((Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI);
/** The four corners of a rectangle from two opposite ones (corner order runs round). */
export const rectOf = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
