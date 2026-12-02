// The `building` tool's drawing and editing actions (0.106.0, part B4): the AI's arguments (inches, names, ids) turned into the
// building engine's commands (millimetres), or a refusal that says the fix. Pure (Node-tested): it reads the engine's model
// (`ctx.head`) and the building view (`ctx.view`, Live.building()) and answers with ONE command (a `steps` macro when it takes
// several), which the page runs through Live as one undo step (src/building/liveHost.js). Nothing here touches the page.
//
//   plan(action, args, ctx) -> { cmd, label, ids?: [what the answer names] }   throws ToolRefusal
//     ctx = { B (the engine), head (Live.head), view (Live.building()), level (the id of the view's level, or null), newId(), newPrefix(),
//             rating (parseRating) }
//   ACTIONS: new add_level add_grid add_wall add_door add_window add_floor add_ceiling add_roof add_room add_stair edit move copy
//            delete types add_type  (export_ifc and picture are the page's: file and picture)
//   parseLength(v, what, opts) -> inches    "9'-6\"", "9' 6", 9.5', 114", 114
//   typesOf(ctx, kind?) -> [{ id, name, kind, thickness_in, width_in, height_in, sill_in, fire_rating, preset? }]
//   ftIn(mm) -> 12'-0" words; ratingOk(text)
// Walls: `location_line` is where the drawn line sits on the wall, seen from the first point to the next: center, left_face (the
// line is the wall's left face: the wall is to the right of it) or right_face. The engine keeps it as the placement's `lateral`.
// The engine copies and moves nothing but walls (a wall's doors and windows ride along): the other kinds are made again at the new
// place (a floor, ceiling, roof, stair or grid line under its own id when it moves, a new id when it is copied).
import { parseRating } from '../takeoff/ratedwalls.js';
import { starterTypes, sizeOfType, TYPE_KEYS } from './types.js';
import { MM_PER_IN } from './read.js';

export class ToolRefusal extends Error {}
const refuse = (m) => { throw new ToolRefusal(m); };

export const ACTIONS = ['new', 'add_level', 'add_grid', 'add_wall', 'add_door', 'add_window', 'add_floor', 'add_ceiling', 'add_roof', 'add_room', 'add_stair', 'edit', 'move', 'copy', 'delete', 'types', 'add_type'];
export const LOCATION_LINES = ['center', 'left_face', 'right_face'];
const LATERAL = { center: 'center', left_face: 'left', right_face: 'right' };
export const SWINGS = ['left', 'right', 'double'];
const SWING_VALUE = { left: 'SINGLE_SWING_LEFT', right: 'SINGLE_SWING_RIGHT', double: 'DOUBLE_DOOR_SINGLE_SWING' };
export const TYPE_KINDS = ['wall', 'door', 'window', 'floor', 'ceiling'];
const TYPE_KIND_KEY = 'almost.type_kind';
export const DEFAULTS = Object.freeze({ wallType: 'ac.type.wall_stud_3_5_8', doorType: 'ac.type.door_3070', windowType: 'ac.type.window_3040', floorType: 'ac.type.floor_slab_4', ceilingType: 'ac.type.ceiling_gypsum', ceilingIn: 108, roofRise: 3, stairIn: 42, noLevelAboveIn: 120 });

const mm = (inch) => Math.round(inch * MM_PER_IN * 100) / 100;
const inch = (v) => Math.round((v / MM_PER_IN) * 100) / 100;
const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** Inches as feet and inches, 1/16": 12'-0", 9'-6 1/2". */
export function ftIn(mmv) {
  const t = Math.round((mmv / MM_PER_IN) * 16) / 16;
  const neg = t < 0 ? '-' : '';
  const a = Math.abs(t);
  const ft = Math.floor(a / 12);
  const rest = a - ft * 12;
  const w = Math.floor(rest + 1e-9);
  let f = Math.round((rest - w) * 16);
  let wi = w;
  if (f === 16) { wi += 1; f = 0; }
  const g = (x, y) => (x % 2 === 0 && y > 1 ? g(x / 2, y / 2) : [x, y]);
  const [n, d] = f ? g(f, 16) : [0, 1];
  return `${neg}${ft}'-${wi}${f ? ` ${n}/${d}` : ''}"`;
}

export function parseLength(v, what, { positive = false, negative = true } = {}) {
  let n = NaN;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') {
    const t = v.trim().replace(/[”″]/g, '"').replace(/[’′]/g, "'");
    let m;
    if (/^-?\d+(\.\d+)?$/.test(t)) n = Number(t);
    else if ((m = /^(-?\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)$/i.exec(t))) n = Number(m[1]);
    else if ((m = /^(-?)(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)(?:\s*-?\s*(\d+(?:\.\d+)?)(?:\s+(\d+)\/(\d+))?\s*(?:"|in|inch|inches)?)?$/i.exec(t))) n = (m[1] ? -1 : 1) * (Number(m[2]) * 12 + (m[3] ? Number(m[3]) + (m[4] ? Number(m[4]) / Number(m[5]) : 0) : 0));
  }
  if (!Number.isFinite(n)) refuse(`${what}: ${typeof v === 'string' ? `"${v}"` : String(v)} is not a length (give inches, or text like 9'-6")`);
  if (positive && !(n > 0)) refuse(`${what}: a length above zero (inches, or text like 9'-6"), not ${Math.round(n * 100) / 100}`);
  if (!negative && n < 0) refuse(`${what}: a length of zero or more, not ${n}`);
  return n;
}

function point(p, what) {
  const a = Array.isArray(p) ? p : p && typeof p === 'object' ? [p.x, p.y] : null;
  if (!a || a.length < 2 || a.length > 3) refuse(`${what}: a point [x, y] in inches, such as [120, 48] or ["10'-0\\"", "4'-0\\""]`);
  return { x: mm(parseLength(a[0], `${what} x`)), y: mm(parseLength(a[1], `${what} y`)) };
}
function points(list, what, min = 2) {
  if (!Array.isArray(list) || list.length < min) refuse(`${what}: ${min === 2 ? 'at least two points' : 'at least three corners'}, each [x, y] in inches`);
  return list.map((p, i) => point(p, `${what}[${i}]`));
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const els = (ctx) => ctx.head.elements;
const levelsOf = (ctx) => ctx.view.levels;
const levelName = (ctx, id) => ctx.view.levels.find((l) => l.id === id)?.name || id;

/** A level by name or id; left out: the view's level, else the first. */
export function levelArg(ctx, v, what = 'level') {
  const L = levelsOf(ctx);
  if (!L.length) refuse('The building has no levels: add_level first');
  if (v === undefined || v === null || v === '') return L.find((l) => l.id === ctx.level) || L[0];
  const t = String(v).trim().toLowerCase();
  const hit = L.find((l) => l.id === v) || L.find((l) => String(l.name).trim().toLowerCase() === t);
  if (!hit) refuse(`${what}: no level "${v}" (${L.map((l) => `"${l.name}"`).join(', ')})`);
  return hit;
}
const levelAbove = (ctx, id) => { const L = levelsOf(ctx); const i = L.findIndex((l) => l.id === id); return i >= 0 ? L[i + 1] || null : null; };

// ───────────────────────────── types ─────────────────────────────
const STARTER = new Map();
function starterKind(B, id) {
  if (!STARTER.size) for (const t of starterTypes(B)) STARTER.set(t.id, t.kind);
  return STARTER.get(id) || null;
}
/** What a type record is for: wall, door, window, floor, ceiling (null: an opening type that does not say). */
export function typeKindOf(B, rec) {
  const fk = rec.forKinds || [];
  const own = rec.values?.[TYPE_KIND_KEY];
  if (fk.includes('wall') && !fk.includes('opening')) return 'wall';
  if (fk.includes('ceiling') && fk.length === 1) return 'ceiling';
  if (fk.includes('slab') && fk.length === 1) return 'floor';
  if (own === 'door' || own === 'window') return own;
  const s = starterKind(B, rec.id);
  if (s) return s;
  if (fk.includes('opening')) return /window|glaz|storefront|sash/i.test(rec.name || '') ? 'window' : /door/i.test(rec.name || '') ? 'door' : null;
  return fk.length ? null : null;
}

export function typesOf(ctx, kind = null) {
  const B = ctx.B;
  const out = [];
  for (const r of Object.values(els(ctx))) {
    if (r.kind !== 'element_type') continue;
    const k = typeKindOf(B, r) || (r.forKinds?.includes('opening') ? 'door' : 'other');
    if (kind && k !== kind && !(kind === 'door' && k === 'other')) continue;
    const s = sizeOfType(r);
    const fire = r.values?.[B.FIRE_RESISTANCE_KEY] ?? r.values?.[B.DOOR_FIRE_RATING_KEY];
    out.push({ id: r.id, name: r.name, kind: k, ...(s.thicknessMm ? { thickness_in: inch(s.thicknessMm) } : {}), ...(s.widthMm ? { width_in: inch(s.widthMm) } : {}), ...(s.heightMm ? { height_in: inch(s.heightMm) } : {}), ...(s.sillMm !== undefined ? { sill_in: inch(s.sillMm) } : {}), ...(fire ? { fire_rating: String(fire) } : {}) });
  }
  if (!kind || kind === 'roof' || kind === 'stair') {
    for (const t of starterTypes(B)) if (!t.record && (!kind || t.kind === kind)) out.push({ id: t.id, name: t.name, kind: t.kind, ...(t.size.thicknessMm ? { thickness_in: inch(t.size.thicknessMm) } : {}), ...(t.size.widthMm ? { width_in: inch(t.size.widthMm) } : {}), preset: true });
  }
  return out;
}

function typeArg(ctx, v, kind, def) {
  const list = Object.values(els(ctx)).filter((r) => r.kind === 'element_type' && (typeKindOf(ctx.B, r) === kind || (typeKindOf(ctx.B, r) === null && (kind === 'door' || kind === 'window') && r.forKinds?.includes('opening'))));
  if (v === undefined || v === null || v === '') return def && els(ctx)[def] ? els(ctx)[def] : null;
  const t = String(v).trim().toLowerCase();
  let hit = list.find((r) => r.id === v) || list.find((r) => String(r.name).trim().toLowerCase() === t);
  if (!hit) { const some = list.filter((r) => String(r.name).toLowerCase().includes(t)); if (some.length === 1) hit = some[0]; else if (some.length > 1) refuse(`type: "${v}" fits ${some.length} ${kind} types (${some.slice(0, 5).map((r) => `"${r.name}"`).join(', ')}): give one's id or its whole name`); }
  if (!hit) refuse(`type: no ${kind} type "${v}" (${list.length ? list.slice(0, 8).map((r) => `"${r.name}"`).join(', ') : 'none yet'}: types lists them, add_type makes one)`);
  return hit;
}

export function ratingOk(text, what = 'fire_rating') {
  const t = String(text ?? '').trim();
  if (!t) return '';
  if (!parseRating(t, '')?.known) {
    // (an AI's argument is named as it is called; a person's box by its label)
    if (what === 'fire_rating') refuse(`${what}: "${t}" is not a rating (such as "2 HR", "1-1/2 HR", "45 min"; "" takes it off)`);
    refuse(`${what}: "${t}" is not a rating: use 1 HR, 2 HR or 45 min; none takes it off`);
  }
  return t;
}

// ───────────────────────────── reading the building ─────────────────────────────
function roomOutline(ctx, id) {
  const r = ctx.view.elements[id];
  const n = ctx.view.info[id];
  if (!r || n?.kind !== 'room') refuse(`room: ${id} is not a room (list with kind "room" gives the ids)`);
  const o = r.outline || [];
  if (o.length < 3) refuse(`room: ${id} has no outline`);
  return { outline: o.map((p) => ({ x: p.x, y: p.y })), levelId: n.level, rec: r };
}
const wallOf = (ctx, id, what = 'host') => {
  const r = els(ctx)[id];
  if (!r) refuse(`${what}: no element ${id} (list with kind "wall" gives the ids)`);
  if (r.kind !== 'wall') refuse(`${what}: ${id} is a ${ctx.view.info[id]?.kind || r.kind}, not a wall: pick a wall to put it in (list with kind "wall")`);
  return r;
};
const wallLine = (w) => (w.placement?.kind === 'line' ? { a: w.placement.start, b: w.placement.end } : { a: w.start, b: w.end });

const sizeFor = (rec) => sizeOfType(rec);

export function nextNumber(ctx, levelId) {
  const used = new Set();
  for (const id of ctx.view.order) { const n = ctx.view.info[id]; if (n.kind === 'room' && n.level === levelId) used.add(String(n.number ?? '').trim().toUpperCase()); }
  const idx = Math.max(0, levelsOf(ctx).findIndex((l) => l.id === levelId));
  let k = (idx + 1) * 100 + 1;
  while (used.has(String(k))) k++;
  return String(k);
}

// ───────────────────────────── the actions ─────────────────────────────
function addLevel(a, ctx) {
  if (typeof a.name !== 'string' || !a.name.trim()) refuse('name: the level\'s name, such as "Level 3"');
  const name = a.name.trim();
  if (levelsOf(ctx).some((l) => String(l.name).trim().toLowerCase() === name.toLowerCase())) refuse(`name: there is a level "${name}" already`);
  if (a.elevation_in === undefined) refuse('elevation_in: how high its floor is above the project zero (inches, or text like 20\'-0")');
  const e = mm(parseLength(a.elevation_in, 'elevation_in'));
  const id = ctx.newId();
  return { cmd: { type: 'create_level', levelId: id, name, elevationMm: e }, label: `Add level ${name}`, ids: [id] };
}

function addGrid(a, ctx) {
  const lv = levelArg(ctx, a.level);
  const s = point(a.a, 'a'), e = point(a.b, 'b');
  if (dist(s, e) < 25.4) refuse('b: a grid line is an inch or more long: give two different points');
  const id = ctx.newId();
  const label = a.label !== undefined && a.label !== null && String(a.label).trim() !== '' ? String(a.label).trim().slice(0, 120) : null;
  if (label) for (const r of Object.values(els(ctx))) if (r.kind === 'grid' && String(r.label) === label) refuse(`label: there is a grid line ${label} already`);
  return { cmd: { type: 'create_element', elementId: id, kind: 'grid', levelId: lv.id, placement: { kind: 'line', start: s, end: e }, ...(label ? { label } : {}) }, label: `Add grid line${label ? ` ${label}` : ''}`, ids: [id] };
}

function wallBits(a, ctx, lv) {
  const type = typeArg(ctx, a.type, 'wall', DEFAULTS.wallType);
  const size = {};
  const th = type ? sizeFor(type).thicknessMm : undefined;
  if (a.thickness_in !== undefined) size.thicknessMm = mm(parseLength(a.thickness_in, 'thickness_in', { positive: true }));
  else if (th) size.thicknessMm = th;
  if (a.height_in !== undefined && a.top_level !== undefined && a.top_level !== null && a.top_level !== '') refuse('height_in / top_level: give the wall a height, or the level its top runs up to, not both');
  let top = null;
  if (a.height_in !== undefined) size.heightMm = mm(parseLength(a.height_in, 'height_in', { positive: true }));
  else {
    top = a.top_level !== undefined && a.top_level !== null && a.top_level !== '' ? levelArg(ctx, a.top_level, 'top_level') : levelAbove(ctx, lv.id);
    if (top && !(top.elevationMm > lv.elevationMm)) refuse(`top_level: "${top.name}" is not above ${lv.name}: give a higher level, or height_in`);
    if (!top) size.heightMm = mm(DEFAULTS.noLevelAboveIn);
  }
  const topOffset = a.top_offset_in !== undefined ? mm(parseLength(a.top_offset_in, 'top_offset_in')) : undefined;
  if (topOffset !== undefined && !top) refuse('top_offset_in: it goes with a top level (top_level): this wall has a height_in instead');
  const base = a.base_offset_in !== undefined ? mm(parseLength(a.base_offset_in, 'base_offset_in')) : undefined;
  const loc = a.location_line === undefined || a.location_line === null || a.location_line === '' ? 'center' : a.location_line;
  if (!Object.hasOwn(LATERAL, loc)) refuse(`location_line: one of ${LOCATION_LINES.join(', ')} (where the drawn line sits on the wall, seen from the first point to the next)`);
  const fire = a.fire_rating !== undefined ? ratingOk(a.fire_rating) : '';
  return { type, size, top, topOffset, base, lateral: LATERAL[loc], fire };
}

function addWall(a, ctx) {
  const lv = levelArg(ctx, a.level);
  const pts = points(a.points, 'points');
  const chain = a.chain === undefined ? true : a.chain;
  if (typeof chain !== 'boolean') refuse('chain: true (the points are one run of walls, each ending where the next begins) or false (each pair of points is a wall of its own)');
  if (a.closed !== undefined && typeof a.closed !== 'boolean') refuse('closed: true joins the last point back to the first');
  const closed = !!a.closed;
  if (closed && !chain) refuse('closed: it joins a chain of walls: leave chain on');
  if (!chain && pts.length % 2) refuse('points: with chain false they come in pairs (a wall from each first point to the next): an even number of points');
  if (closed && pts.length < 3) refuse('points: a closed run needs three corners or more');
  const segs = [];
  if (chain) { for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i], pts[i + 1]]); if (closed) segs.push([pts[pts.length - 1], pts[0]]); } else for (let i = 0; i < pts.length; i += 2) segs.push([pts[i], pts[i + 1]]);
  segs.forEach(([s, e], i) => { if (dist(s, e) < 25.4) refuse(`points: wall ${i + 1} would be less than an inch long (${ftIn(s.x)}, ${ftIn(s.y)}): move a point so two corners are apart`); });
  const b = wallBits(a, ctx, lv);
  const common = { kind: 'wall', levelId: lv.id, ...(b.type ? { typeId: b.type.id } : {}), ...(Object.keys(b.size).length ? { size: b.size } : {}), ...(b.top ? { topLevelId: b.top.id } : {}), ...(b.topOffset !== undefined ? { topOffsetMm: b.topOffset } : {}), ...(b.base !== undefined ? { baseOffsetMm: b.base } : {}), ...(b.fire ? { values: { [ctx.B.FIRE_RESISTANCE_KEY]: b.fire } } : {}) };
  const cmds = [];
  const ids = [];
  const lateral = (id, s, e) => ({ type: 'set_element_placement', elementId: id, placement: { kind: 'line', levelId: lv.id, start: s, end: e, startOffsetMm: b.base ?? 0, endOffsetMm: b.base ?? 0, lateral: b.lateral, vertical: 'bottom', ...(b.top ? { topLevelId: b.top.id, ...(b.topOffset !== undefined ? { topOffsetMm: b.topOffset } : {}) } : {}) }, ...(b.top ? {} : { heightMm: b.size.heightMm }) });
  if (chain) {
    const prefix = ctx.newPrefix();
    cmds.push({ type: 'create_elements', idPrefix: prefix, levelId: lv.id, points: pts, ...(closed ? { closed: true } : {}), ...common });
    segs.forEach(([s, e], i) => { ids.push(`${prefix}-${i + 1}`); if (b.lateral !== 'center') cmds.push(lateral(`${prefix}-${i + 1}`, s, e)); });
  } else {
    for (const [s, e] of segs) {
      const prefix = ctx.newPrefix();
      cmds.push({ type: 'create_elements', idPrefix: prefix, levelId: lv.id, points: [s, e], ...common });
      ids.push(`${prefix}-1`);
      if (b.lateral !== 'center') cmds.push(lateral(`${prefix}-1`, s, e));
    }
  }
  return { cmd: cmds.length === 1 ? cmds[0] : { type: 'steps', commands: cmds }, label: `Draw ${segs.length === 1 ? 'wall' : `${segs.length} walls`}`, ids };
}

function addOpening(kind, a, ctx) {
  if (typeof a.host !== 'string' || !a.host) refuse(`host: the wall to put the ${kind} in (its id; list with kind "wall" gives them)`);
  const w = wallOf(ctx, a.host);
  const type = typeArg(ctx, a.type, kind, kind === 'door' ? DEFAULTS.doorType : DEFAULTS.windowType);
  const ts = type ? sizeFor(type) : {};
  const size = {};
  if (a.width_in !== undefined) size.widthMm = mm(parseLength(a.width_in, 'width_in', { positive: true }));
  else if (ts.widthMm) size.widthMm = ts.widthMm;
  if (a.height_in !== undefined) size.heightMm = mm(parseLength(a.height_in, 'height_in', { positive: true }));
  else if (ts.heightMm) size.heightMm = ts.heightMm;
  if (size.widthMm === undefined) refuse('width_in: give the width (the type has none)');
  if (size.heightMm === undefined) refuse('height_in: give the height (the type has none)');
  const { a: la, b: lb } = wallLine(w);
  const len = dist(la, lb);
  let s;
  if (a.at_in !== undefined && a.at !== undefined) refuse('at_in / at: give how far along the wall (at_in) or a point on it (at), not both');
  if (a.at_in !== undefined) s = mm(parseLength(a.at_in, 'at_in', { negative: false }));
  else if (a.at !== undefined) {
    const p = point(a.at, 'at');
    const ux = (lb.x - la.x) / len, uy = (lb.y - la.y) / len;
    s = (p.x - la.x) * ux + (p.y - la.y) * uy;
  } else refuse(`at_in: how far along ${a.host} (from its start, ${ftIn(len)} long) the ${kind}'s centre is, inches; or at: a point on the wall`);
  if (s - size.widthMm / 2 < -0.5 || s + size.widthMm / 2 > len + 0.5) refuse(`at_in: a ${ftIn(size.widthMm)} ${kind} does not fit there: ${a.host} is ${ftIn(len)} long, so its centre goes between ${ftIn(size.widthMm / 2)} and ${ftIn(len - size.widthMm / 2)} (inches ${inch(size.widthMm / 2)} to ${inch(len - size.widthMm / 2)})`);
  s = Math.max(size.widthMm / 2, Math.min(len - size.widthMm / 2, s));
  const values = {};
  if (kind === 'window') {
    if (a.sill_in !== undefined) values[ctx.B.OPENING_SILL_KEY] = mm(parseLength(a.sill_in, 'sill_in', { negative: false }));
    else if (ts.sillMm !== undefined) values[ctx.B.OPENING_SILL_KEY] = ts.sillMm;
    else values[ctx.B.OPENING_SILL_KEY] = mm(36);
  } else if (a.sill_in !== undefined) refuse('sill_in: windows have a sill height; a door stands on the floor');
  if (kind === 'door' && a.swing !== undefined) {
    if (!SWINGS.includes(a.swing)) refuse(`swing: one of ${SWINGS.join(', ')}`);
    values[ctx.B.DOOR_OPERATION_KEY] = SWING_VALUE[a.swing];
  }
  if (a.fire_rating !== undefined) { if (kind !== 'door') refuse('fire_rating: only a door has one (a wall: add_wall / edit)'); const f = ratingOk(a.fire_rating); if (f) values[ctx.B.DOOR_FIRE_RATING_KEY] = f; }
  if (a.flip !== undefined && typeof a.flip !== 'boolean') refuse('flip: true puts it on the wall\'s other side (the way it swings or faces)');
  const mark = a.mark !== undefined && a.mark !== null ? String(a.mark).trim().slice(0, 40) : '';
  const id = ctx.newId();
  return { cmd: { type: 'create_hosted', elementId: id, kind: 'opening', openingType: kind, hostId: w.id, s: Math.round(s * 100) / 100, side: a.flip ? -1 : 1, ...(type ? { typeId: type.id } : {}), ...(mark ? { mark } : {}), size, ...(Object.keys(values).length ? { values } : {}) }, label: `Add ${kind}`, ids: [id] };
}

/** A floor or ceiling's place: a room's outline, or the outline given. */
function areaOf(a, ctx, what) {
  if (a.room !== undefined && a.outline !== undefined) refuse(`room / outline: ${what} goes in a room (room: its id) or inside an outline (outline: its corners), not both`);
  if (a.room !== undefined) { if (typeof a.room !== 'string') refuse('room: a room\'s id (list with kind "room" gives them)'); const r = roomOutline(ctx, a.room); return { outline: r.outline, levelId: r.levelId, roomId: a.room, rec: r.rec }; }
  if (a.outline === undefined) refuse(`room or outline: the room it goes in (its id), or its corners [[x, y], ...] in inches`);
  const lv = levelArg(ctx, a.level);
  return { outline: points(a.outline, 'outline', 3), levelId: lv.id, roomId: null };
}

function addFloor(a, ctx) {
  const ar = areaOf(a, ctx, 'a floor');
  const type = typeArg(ctx, a.type, 'floor', DEFAULTS.floorType);
  const size = {};
  if (a.thickness_in !== undefined) size.thicknessMm = mm(parseLength(a.thickness_in, 'thickness_in', { positive: true }));
  else if (type && sizeFor(type).thicknessMm) size.thicknessMm = sizeFor(type).thicknessMm;
  const id = ctx.newId();
  return { cmd: { type: 'create_element', elementId: id, kind: 'slab', levelId: ar.levelId, placement: { kind: 'area', outline: ar.outline }, ...(type ? { typeId: type.id } : {}), ...(Object.keys(size).length ? { size } : {}) }, label: 'Add floor', ids: [id] };
}

function addCeiling(a, ctx) {
  const ar = areaOf(a, ctx, 'a ceiling');
  const type = typeArg(ctx, a.type, 'ceiling', DEFAULTS.ceilingType);
  const h = a.height_in !== undefined ? mm(parseLength(a.height_in, 'height_in', { positive: true })) : mm(DEFAULTS.ceilingIn);
  const id = ctx.newId();
  return { cmd: { type: 'create_ceiling', ceilings: [{ ceilingId: id, levelId: ar.levelId, outline: ar.outline, heightMm: h, ...(type ? { typeId: type.id } : {}) }] }, label: 'Add ceiling', ids: [id] };
}

function addRoof(a, ctx) {
  const L = levelsOf(ctx);
  const lv = a.level !== undefined ? levelArg(ctx, a.level) : L[L.length - 1];
  const outline = points(a.outline, 'outline', 3);
  const rise = a.rise_per_12 === undefined ? DEFAULTS.roofRise : a.rise_per_12;
  if (!num(rise) || rise < 0 || rise > 24) refuse('rise_per_12: how many inches the roof rises in 12 inches of run (0 to 24), such as 3 for a 3:12 roof');
  const dir = a.direction_deg === undefined ? 0 : a.direction_deg;
  if (!num(dir) || dir < -360 || dir > 360) refuse('direction_deg: the way the roof slopes up, degrees counter-clockwise from +x (east): 90 rises toward north');
  const id = ctx.newId();
  const values = { 'architecture.slope_rise': rise / 12, 'architecture.slope_direction_deg': dir };
  const th = a.thickness_in !== undefined ? mm(parseLength(a.thickness_in, 'thickness_in', { positive: true })) : null;
  return { cmd: { type: 'create_element', elementId: id, kind: 'architecture.roof', levelId: lv.id, placement: { kind: 'area', outline }, values, ...(th ? { size: { thicknessMm: th } } : {}) }, label: 'Add roof', ids: [id] };
}

/** The engine's refusal of a room that does not close, with where the gap is. */
export function roomGapWords(ctx, levelId, p) {
  let gap = null;
  try { gap = ctx.B.previewRoomFromWalls(els(ctx), levelId, p)?.gap; } catch { gap = null; }
  if (!gap?.at) return null;
  return `The walls do not close this room: close the gap near (${ftIn(gap.at.x)}, ${ftIn(gap.at.y)}) (inches ${inch(gap.at.x)}, ${inch(gap.at.y)}; wall ${gap.elementId} ends there)`;
}

function addRoom(a, ctx) {
  const lv = levelArg(ctx, a.level);
  const p = point(a.point, 'point');
  let number = a.number !== undefined && a.number !== null && String(a.number).trim() !== '' ? String(a.number).trim().slice(0, 20) : nextNumber(ctx, lv.id);
  for (const id of ctx.view.order) { const n = ctx.view.info[id]; if (n.kind === 'room' && n.level === lv.id && String(n.number ?? '').trim().toUpperCase() === number.toUpperCase()) refuse(`number: room ${number} is used by ${n.roomName || n.name || 'another room'} on ${lv.name}: give another number, or leave it out for the next free one`); }
  const name = a.name !== undefined && a.name !== null ? String(a.name).trim().slice(0, 80) : 'Room';
  const id = ctx.newId();
  return { cmd: { type: 'place_space_in_walls', spaceId: id, levelId: lv.id, seed: p, number, ...(name ? { name } : {}) }, label: `Add room ${number}`, ids: [id], gap: () => roomGapWords(ctx, lv.id, p), number };
}

function addStair(a, ctx) {
  const lv = levelArg(ctx, a.level);
  if (!levelAbove(ctx, lv.id)) refuse(`level: a stair rises to the level above, and ${lv.name} has none: add_level first (a level higher than ${lv.name})`);
  const s = point(a.from, 'from'), e = point(a.to, 'to');
  if (dist(s, e) < 12 * MM_PER_IN) refuse('to: a stair runs a foot or more: give two points apart (from the foot to the top)');
  const w = a.width_in !== undefined ? mm(parseLength(a.width_in, 'width_in', { positive: true })) : mm(DEFAULTS.stairIn);
  const id = ctx.newId();
  return { cmd: { type: 'create_element', elementId: id, kind: 'architecture.stair', levelId: lv.id, placement: { kind: 'line', start: s, end: e }, size: { widthMm: w } }, label: 'Add stair', ids: [id] };
}

// ───────────────────────────── edit ─────────────────────────────
const EDIT_KEYS = ['type', 'thickness_in', 'height_in', 'top_level', 'top_offset_in', 'base_offset_in', 'location_line', 'fire_rating', 'mark', 'width_in', 'sill_in', 'swing', 'flip', 'offset_in', 'rise_per_12', 'direction_deg', 'number', 'name', 'label'];
export const EDIT_PROPS = EDIT_KEYS;
const APPLIES = {
  wall: ['type', 'thickness_in', 'height_in', 'top_level', 'top_offset_in', 'base_offset_in', 'location_line', 'fire_rating'],
  door: ['type', 'mark', 'width_in', 'height_in', 'sill_in', 'swing', 'flip', 'fire_rating'],
  window: ['type', 'mark', 'width_in', 'height_in', 'sill_in', 'flip'],
  floor: ['type', 'thickness_in', 'offset_in'],
  ceiling: ['type', 'height_in'],
  roof: ['rise_per_12', 'direction_deg', 'thickness_in'],
  room: ['number', 'name'],
  stair: ['width_in'],
  grid: ['label'],
};
const WORDS = { wall: 'a wall', door: 'a door', window: 'a window', floor: 'a floor', ceiling: 'a ceiling', roof: 'a roof', room: 'a room', stair: 'a stair', grid: 'a grid line', column: 'a column', beam: 'a beam' };

function editElement(a, ctx) {
  if (typeof a.id !== 'string' || !a.id) refuse('id: the element to change (list gives the ids)');
  const rec = els(ctx)[a.id] || ctx.view.elements[a.id];
  const info = ctx.view.info[a.id];
  if (info?.real === false) refuse(`id: ${a.id} is a shape from the architect's file (${info.name || info.ifc}): a shape cannot be edited`);
  if (!rec || !info) refuse(`id: no element ${a.id} (list gives the ids)`);
  // (an architect's roof is a slab record: it is edited as a floor is)
  const kind = info.kind === 'roof' && rec.kind === 'slab' ? 'floor' : info.kind;
  const given = EDIT_KEYS.filter((k) => a[k] !== undefined);
  if (!given.length) refuse(`edit: give what to change: ${(APPLIES[kind] || []).join(', ') || 'nothing can be changed on this kind'} (a ${kind}'s properties)`);
  const ok = APPLIES[kind];
  if (!ok) refuse(`id: ${WORDS[kind] || kind} has no properties the tool changes: delete it and draw it again`);
  for (const k of given) if (!ok.includes(k)) refuse(`${k}: ${WORDS[kind] ? `${WORDS[kind][0].toUpperCase()}${WORDS[kind].slice(1)}` : kind} has no ${k.replace(/_/g, ' ')}; what it has: ${ok.join(', ')}`);
  const B = ctx.B, head = ctx.head;
  const lv = levelsOf(ctx).find((l) => l.id === info.level);
  const cmds = [];
  const label = `Change ${kind}`;
  if (kind === 'wall') {
    if (a.type !== undefined) {
      const t = typeArg(ctx, a.type, 'wall', null);
      if (!t) refuse('type: a wall type\'s id or name');
      const th = sizeFor(t).thicknessMm;
      cmds.push({ type: 'set_element_type', elementIds: [a.id], typeId: t.id });
      if (th && a.thickness_in === undefined) cmds.push({ type: 'set_element_thickness', elementIds: [a.id], thicknessMm: th });
    }
    if (a.thickness_in !== undefined) cmds.push({ type: 'set_element_thickness', elementIds: [a.id], thicknessMm: mm(parseLength(a.thickness_in, 'thickness_in', { positive: true })) });
    if (a.fire_rating !== undefined) { const f = ratingOk(a.fire_rating); cmds.push({ type: 'set_element_values', elementIds: [a.id], values: { [B.FIRE_RESISTANCE_KEY]: f || null } }); }
    if (a.height_in !== undefined && a.top_level !== undefined) refuse('height_in / top_level: give the wall a height, or the level its top runs up to, not both');
    if (['height_in', 'top_level', 'top_offset_in', 'base_offset_in', 'location_line'].some((k) => a[k] !== undefined)) {
      const p = rec.placement?.kind === 'line' ? rec.placement : { kind: 'line', levelId: info.level, start: rec.start, end: rec.end, startOffsetMm: 0, endOffsetMm: 0, lateral: 'center', vertical: 'bottom' };
      const np = { ...p };
      let heightMm;
      if (a.height_in !== undefined) { heightMm = mm(parseLength(a.height_in, 'height_in', { positive: true })); delete np.topLevelId; delete np.topOffsetMm; delete np.topSurface; }
      if (a.top_level !== undefined) {
        const t = levelArg(ctx, a.top_level, 'top_level');
        if (lv && !(t.elevationMm > lv.elevationMm)) refuse(`top_level: "${t.name}" is not above ${lv.name}`);
        np.topLevelId = t.id; delete np.topSurface;
        if (a.top_offset_in === undefined) delete np.topOffsetMm;
      }
      if (a.top_offset_in !== undefined) { if (!np.topLevelId) refuse('top_offset_in: it goes with a top level: give top_level too'); np.topOffsetMm = mm(parseLength(a.top_offset_in, 'top_offset_in')); }
      if (a.base_offset_in !== undefined) { np.startOffsetMm = mm(parseLength(a.base_offset_in, 'base_offset_in')); np.endOffsetMm = np.startOffsetMm; }
      if (a.location_line !== undefined) { if (!Object.hasOwn(LATERAL, a.location_line)) refuse(`location_line: one of ${LOCATION_LINES.join(', ')}`); np.lateral = LATERAL[a.location_line]; }
      cmds.push({ type: 'set_element_placement', elementId: a.id, placement: np, ...(heightMm !== undefined ? { heightMm } : !np.topLevelId ? { heightMm: rec.height } : {}) });
    }
  } else if (kind === 'door' || kind === 'window') {
    const ch = {};
    if (a.type !== undefined) { const t = typeArg(ctx, a.type, kind, null); if (!t) refuse('type: a type\'s id or name'); ch.typeId = t.id; const s = sizeFor(t); if (a.width_in === undefined && s.widthMm) ch.widthMm = s.widthMm; if (a.height_in === undefined && s.heightMm) ch.heightMm = s.heightMm; if (kind === 'window' && a.sill_in === undefined && s.sillMm !== undefined) ch.sillMm = s.sillMm; }
    if (a.mark !== undefined) ch.mark = String(a.mark).trim().slice(0, 40);
    if (a.width_in !== undefined) ch.widthMm = mm(parseLength(a.width_in, 'width_in', { positive: true }));
    if (a.height_in !== undefined) ch.heightMm = mm(parseLength(a.height_in, 'height_in', { positive: true }));
    if (a.sill_in !== undefined) ch.sillMm = mm(parseLength(a.sill_in, 'sill_in', { negative: false }));
    if (a.swing !== undefined) { if (!SWINGS.includes(a.swing)) refuse(`swing: one of ${SWINGS.join(', ')}`); ch.operation = SWING_VALUE[a.swing]; }
    if (a.flip !== undefined) { if (typeof a.flip !== 'boolean') refuse('flip: true or false'); ch.flip = a.flip; }
    const ids = [];
    if (a.fire_rating !== undefined) { const f = ratingOk(a.fire_rating); ch.fire = f; }
    const cmd = redrawOpening(B, head, a.id, ch);
    if (!cmd) refuse(`id: ${a.id} cannot be changed`);
    cmds.push(...cmd.commands);
    void ids;
  } else if (kind === 'floor') {
    if (a.type !== undefined) { const t = typeArg(ctx, a.type, 'floor', null); if (!t) refuse('type: a floor type\'s id or name'); cmds.push({ type: 'set_element_type', elementIds: [a.id], typeId: t.id }); const th = sizeFor(t).thicknessMm; if (th && a.thickness_in === undefined) cmds.push({ type: 'set_element_thickness', elementIds: [a.id], thicknessMm: th }); }
    if (a.thickness_in !== undefined) cmds.push({ type: 'set_element_thickness', elementIds: [a.id], thicknessMm: mm(parseLength(a.thickness_in, 'thickness_in', { positive: true })) });
    if (a.offset_in !== undefined) cmds.push({ type: 'set_element_placement', elementId: a.id, placement: { ...(rec.placement?.kind === 'area' ? rec.placement : { kind: 'area', levelId: info.level, outline: rec.outline, vertical: 'top' }), offsetMm: mm(parseLength(a.offset_in, 'offset_in')) } });
  } else if (kind === 'ceiling') {
    const c = { type: 'edit_ceiling', ceilingId: a.id };
    if (a.type !== undefined) { const t = typeArg(ctx, a.type, 'ceiling', null); if (!t) refuse('type: a ceiling type\'s id or name'); c.typeId = t.id; }
    if (a.height_in !== undefined) c.heightMm = mm(parseLength(a.height_in, 'height_in', { positive: true }));
    cmds.push(c);
  } else if (kind === 'roof') {
    const rise = a.rise_per_12 !== undefined ? a.rise_per_12 : (rec.slope?.rise ?? 0) * 12;
    const dir = a.direction_deg !== undefined ? a.direction_deg : rec.slope?.directionDeg ?? 0;
    if (!num(rise) || rise < 0 || rise > 24) refuse('rise_per_12: inches of rise in 12 inches of run (0 to 24)');
    if (!num(dir) || dir < -360 || dir > 360) refuse('direction_deg: -360 to 360, counter-clockwise from +x (east)');
    cmds.push({ type: 'delete_elements', ids: [a.id], policy: 'refuse' }, { type: 'create_element', elementId: a.id, kind: 'architecture.roof', levelId: rec.levelId, placement: { kind: 'area', outline: rec.outline }, values: { 'architecture.slope_rise': rise / 12, 'architecture.slope_direction_deg': dir }, ...(a.thickness_in !== undefined || rec.thicknessMm ? { size: { thicknessMm: a.thickness_in !== undefined ? mm(parseLength(a.thickness_in, 'thickness_in', { positive: true })) : rec.thicknessMm } } : {}) });
  } else if (kind === 'room') {
    if (rec.kind === 'space') cmds.push({ type: 'edit_space', spaceId: a.id, ...(a.number !== undefined ? { number: roomNumber(ctx, a, info) } : {}), ...(a.name !== undefined ? { name: String(a.name).trim().slice(0, 80) } : {}) });
    else cmds.push({ type: 'note', id: a.id, set: { ...(a.number !== undefined ? { number: roomNumber(ctx, a, info) } : {}), ...(a.name !== undefined ? { name: String(a.name).trim().slice(0, 80) } : {}) } });
  } else if (kind === 'stair') {
    const w = mm(parseLength(a.width_in, 'width_in', { positive: true }));
    cmds.push({ type: 'delete_elements', ids: [a.id], policy: 'refuse' }, { type: 'create_element', elementId: a.id, kind: 'architecture.stair', levelId: rec.levelId, placement: { kind: 'line', start: rec.start || rec.placement?.start, end: rec.end || rec.placement?.end }, size: { widthMm: w } });
  } else if (kind === 'grid') {
    const label2 = String(a.label ?? '').trim();
    if (!label2) refuse('label: the grid line\'s new label, such as "C"');
    for (const r of Object.values(els(ctx))) if (r.kind === 'grid' && r.id !== a.id && String(r.label) === label2) refuse(`label: there is a grid line ${label2} already`);
    const p = rec.placement?.kind === 'line' ? rec.placement : { start: rec.start, end: rec.end };
    cmds.push({ type: 'delete_elements', ids: [a.id], policy: 'refuse' }, { type: 'create_element', elementId: a.id, kind: 'grid', levelId: info.level, placement: { kind: 'line', start: p.start, end: p.end }, label: label2 });
  }
  return { cmd: cmds.length === 1 ? cmds[0] : { type: 'steps', commands: cmds }, label, ids: [a.id] };
}
function roomNumber(ctx, a, info) {
  const n = String(a.number ?? '').trim().slice(0, 20);
  if (!n) refuse('number: the room\'s number, such as "101"');
  for (const id of ctx.view.order) { const x = ctx.view.info[id]; if (id !== a.id && x.kind === 'room' && x.level === info.level && String(x.number ?? '').trim().toUpperCase() === n.toUpperCase()) refuse(`number: room ${n} is used by ${x.roomName || x.name || 'another room'} on ${levelName(ctx, info.level)}: give another`); }
  return n;
}

/** A door or window drawn again with changes (delete + create under the same id): Live's openingRedraw, plus the door's fire rating. */
export function redrawOpening(B, head, id, ch) {
  const el = head.elements[id];
  if (el?.kind !== 'opening') return null;
  const side = el.values?.['host.side'] === -1 ? -1 : 1;
  const values = { ...(el.values || {}) };
  delete values['host.side'];
  if (ch.sillMm !== undefined) values[B.OPENING_SILL_KEY] = ch.sillMm;
  if (ch.operation !== undefined) values[B.DOOR_OPERATION_KEY] = ch.operation;
  if (ch.fire !== undefined) { if (ch.fire) values[B.DOOR_FIRE_RATING_KEY] = ch.fire; else delete values[B.DOOR_FIRE_RATING_KEY]; }
  const typeId = ch.typeId !== undefined ? ch.typeId : el.typeId;
  return { commands: [
    { type: 'delete_elements', ids: [id], policy: 'refuse' },
    { type: 'create_hosted', elementId: id, kind: 'opening', hostId: el.hostId, openingType: el.openingType, s: el.offset, side: ch.flip === undefined ? side : ch.flip ? -side : side, ...(typeId ? { typeId } : {}), mark: ch.mark !== undefined ? ch.mark : el.mark, size: { widthMm: ch.widthMm ?? el.width, heightMm: ch.heightMm ?? el.height }, ...(Object.keys(values).length ? { values } : {}) },
  ] };
}

// ───────────────────────────── move, copy, delete ─────────────────────────────
function idsArg(a, ctx, verb) {
  if (!Array.isArray(a.ids) || !a.ids.length || a.ids.some((x) => typeof x !== 'string')) refuse(`ids: a list of the element ids to ${verb} (list gives them)`);
  const ids = [...new Set(a.ids)];
  for (const id of ids) if (!els(ctx)[id] && !ctx.view.info[id]) refuse(`ids: no element ${id} (list gives the ids)`);
  return ids;
}
const shiftPt = (p, d) => ({ x: p.x + d.x, y: p.y + d.y });
/** `d` is a shift ({ x, y } mm) or a function turning a point (rotation): where the point goes. */
const at = (d, p) => (typeof d === 'function' ? d(p) : shiftPt(p, d));
function deltaOf(a) {
  const d = { x: a.dx_in === undefined ? 0 : mm(parseLength(a.dx_in, 'dx_in')), y: a.dy_in === undefined ? 0 : mm(parseLength(a.dy_in, 'dy_in')) };
  if (!d.x && !d.y) refuse('dx_in / dy_in: how far to go along x (east) and y (north), inches: at least one that is not zero');
  return d;
}

/** The commands that make element `id` again at `d`: `to` its own id (a move) or a new one (a copy). Walls and their openings: see copyWall. */
function remake(ctx, id, d, to, rotDeg = 0) {
  const rec = els(ctx)[id], info = ctx.view.info[id];
  // (an architect's roof is a slab record: it is edited and moved as a floor is)
  const kind = info?.kind === 'roof' && rec?.kind === 'slab' ? 'floor' : info?.kind;
  const move = to === id;
  if (info?.real === false) refuse(`ids: ${id} is a shape from the architect's file (${info.name || info.ifc}): the tool does not ${move ? 'move' : 'copy'} shapes; draw the real thing instead`);
  if (!rec || !kind) refuse(`ids: ${id} cannot be ${move ? 'moved' : 'copied'}`);
  switch (kind) {
    case 'floor': {
      const p = rec.placement?.kind === 'area' ? rec.placement : { kind: 'area', levelId: info.level, outline: rec.outline, offsetMm: 0, vertical: 'top' };
      const outline = rec.outline.map((q) => at(d, q));
      if (move) return [{ type: 'set_element_placement', elementId: id, placement: { ...p, outline } }];
      return [{ type: 'create_element', elementId: to, kind: 'slab', levelId: info.level, placement: { kind: 'area', outline }, ...(rec.typeId ? { typeId: rec.typeId } : {}), size: { thicknessMm: rec.thickness } }];
    }
    case 'ceiling': {
      const outline = rec.outline.map((q) => at(d, q));
      if (move) return [{ type: 'edit_ceiling', ceilingId: id, outline }];
      return [{ type: 'create_ceiling', ceilings: [{ ceilingId: to, levelId: rec.levelId, outline, heightMm: rec.heightMm, ...(rec.typeId ? { typeId: rec.typeId } : {}) }] }];
    }
    case 'roof': {
      const c = { type: 'create_element', elementId: to, kind: 'architecture.roof', levelId: rec.levelId, placement: { kind: 'area', outline: rec.outline.map((q) => at(d, q)) }, values: { 'architecture.slope_rise': rec.slope?.rise ?? 0, 'architecture.slope_direction_deg': (rec.slope?.directionDeg ?? 0) + rotDeg }, ...(rec.thicknessMm ? { size: { thicknessMm: rec.thicknessMm } } : {}) };
      return move ? [{ type: 'delete_elements', ids: [id], policy: 'refuse' }, c] : [c];
    }
    case 'stair': {
      const s = rec.start || rec.placement?.start, e = rec.end || rec.placement?.end;
      const c = { type: 'create_element', elementId: to, kind: 'architecture.stair', levelId: rec.levelId, placement: { kind: 'line', start: at(d, s), end: at(d, e) }, size: { widthMm: rec.widthMm || rec.size?.widthMm || mm(DEFAULTS.stairIn) } };
      return move ? [{ type: 'delete_elements', ids: [id], policy: 'refuse' }, c] : [c];
    }
    case 'grid': {
      const p = rec.placement?.kind === 'line' ? rec.placement : { start: rec.start, end: rec.end };
      const c = { type: 'create_element', elementId: to, kind: 'grid', levelId: info.level, placement: { kind: 'line', start: at(d, p.start), end: at(d, p.end) }, ...(move ? { label: rec.label } : {}) };
      return move ? [{ type: 'delete_elements', ids: [id], policy: 'refuse' }, c] : [c];
    }
    case 'room':
      refuse(`ids: ${id} is a room: a room is found from its walls, so ${move ? 'move the walls, delete the room and add_room again' : 'copy the walls, then add_room in the copy'}`);
      break;
    case 'door': case 'window':
      refuse(`ids: ${id} is a ${kind}: it ${move ? 'moves with its wall (move the wall), or delete it and add it again at the new place' : 'is copied with its wall (copy the wall: its doors and windows come too)'}`);
      break;
    default: refuse(`ids: ${id} is ${WORDS[kind] || `a ${kind}`}: the tool does not ${move ? 'move' : 'copy'} that kind`);
  }
  return [];
}

function copyWall(ctx, id, d, prefix, keepMarks = false) {
  const w = els(ctx)[id];
  const p = w.placement?.kind === 'line' ? w.placement : { start: w.start, end: w.end, lateral: 'center' };
  const s = at(d, p.start), e = at(d, p.end);
  const levelId = w.placement?.levelId || ctx.view.info[id]?.level;   // (a wall opened from a file keeps its level in the view)
  const out = [{ type: 'create_elements', idPrefix: prefix, kind: 'wall', levelId, points: [s, e], ...(w.typeId ? { typeId: w.typeId } : {}), size: { thicknessMm: w.thickness, ...(p.topLevelId ? {} : { heightMm: w.height }) }, ...(p.topLevelId ? { topLevelId: p.topLevelId, ...(p.topOffsetMm !== undefined ? { topOffsetMm: p.topOffsetMm } : {}) } : {}), ...(p.startOffsetMm ? { baseOffsetMm: p.startOffsetMm } : {}), ...(w.values && Object.keys(w.values).length ? { values: w.values } : {}) }];
  if (p.lateral && p.lateral !== 'center') out.push({ type: 'set_element_placement', elementId: `${prefix}-1`, placement: { ...p, start: s, end: e, levelId }, ...(p.topLevelId ? {} : { heightMm: w.height }) });
  for (const o of Object.values(els(ctx))) {
    if (o.kind !== 'opening' || o.hostId !== id) continue;
    const values = { ...(o.values || {}) };
    delete values['host.side'];
    out.push({ type: 'create_hosted', elementId: ctx.newId(), kind: 'opening', hostId: `${prefix}-1`, openingType: o.openingType, ...(keepMarks && o.mark ? { mark: o.mark } : {}), s: o.offset, side: o.values?.['host.side'] === -1 ? -1 : 1, ...(o.typeId ? { typeId: o.typeId } : {}), size: { widthMm: o.width, heightMm: o.height }, ...(Object.keys(values).length ? { values } : {}) });
  }
  return { cmds: out, id: `${prefix}-1` };
}

function moveAction(a, ctx) {
  const ids = idsArg(a, ctx, 'move');
  const d = deltaOf(a);
  const walls = ids.filter((id) => els(ctx)[id]?.kind === 'wall');
  const cmds = [];
  if (walls.length) cmds.push({ type: 'move_elements', ids: walls, delta: d, ...(a.disjoin ? { disjoin: true } : {}) });
  for (const id of ids.filter((x) => !walls.includes(x))) cmds.push(...remake(ctx, id, d, id));
  return { cmd: cmds.length === 1 ? cmds[0] : { type: 'steps', commands: cmds }, label: `Move ${ids.length === 1 ? ctx.view.info[ids[0]]?.kind || 'element' : `${ids.length} elements`}`, ids };
}

function copyAction(a, ctx) {
  const ids = idsArg(a, ctx, 'copy');
  const d0 = deltaOf(a);
  const count = a.count === undefined ? 1 : a.count;
  if (!Number.isInteger(count) || count < 1 || count > 20) refuse('count: how many copies, 1 to 20 (each one dx_in / dy_in further along)');
  const cmds = [], made = [];
  for (let k = 1; k <= count; k++) {
    const d = { x: d0.x * k, y: d0.y * k };
    for (const id of ids) {
      const rec = els(ctx)[id];
      if (rec?.kind === 'wall') { const c = copyWall(ctx, id, d, ctx.newPrefix()); cmds.push(...c.cmds); made.push(c.id); }
      else if (rec?.kind === 'opening') { refuse(`ids: ${id} is a ${ctx.view.info[id]?.kind}: it is copied with its wall (copy the wall: its doors and windows come too)`); }
      else { const to = ctx.newId(); cmds.push(...remake(ctx, id, d, to)); made.push(to); }
    }
  }
  return { cmd: cmds.length === 1 ? cmds[0] : { type: 'steps', commands: cmds }, label: `Copy ${ids.length === 1 ? ctx.view.info[ids[0]]?.kind || 'element' : `${ids.length} elements`}`, ids: made };
}

function deleteAction(a, ctx) {
  const ids = idsArg(a, ctx, 'delete');
  if (a.cascade !== undefined && typeof a.cascade !== 'boolean') refuse('cascade: true (default) takes a wall\'s doors and windows with it; false refuses while any hang on it');
  const policy = a.cascade === false ? 'refuse' : 'cascade';
  const cmds = [];
  const plain = [], rooms = [], ceilings = [];
  for (const id of ids) {
    const r = els(ctx)[id];
    if (!r && ctx.view.info[id]?.real === false) refuse(`ids: ${id} is a shape from the architect's file (${ctx.view.info[id].name || ctx.view.info[id].ifc}): the tool does not delete shapes (show puts a kind away; remove takes the whole model out)`);
    if (r?.kind === 'level') refuse(`ids: ${id} is a level: the tool does not delete levels`);
    if (r?.kind === 'space') rooms.push(id); else if (r?.kind === 'ceiling') ceilings.push(id);
    else plain.push(id);
  }
  if (plain.length) cmds.push({ type: 'delete_elements', ids: plain, policy });
  if (rooms.length) cmds.push({ type: 'delete_spaces', spaceIds: rooms });
  if (ceilings.length) cmds.push({ type: 'delete_ceilings', ceilingIds: ceilings });
  return { cmd: cmds.length === 1 ? cmds[0] : { type: 'steps', commands: cmds }, label: `Delete ${ids.length === 1 ? ctx.view.info[ids[0]]?.kind || 'element' : `${ids.length} elements`}`, ids };
}

// ───────────────────────────── turn (the person's Rotate; the AI tool does not turn things) ─────────────────────────────
/** Turn `ids` about `about` ([x, y] plan inches, the model's own) by `angle_deg` (counter-clockwise). The engine turns no walls: each
 *  wall is made again under a new id (its type, size, top, offsets, rating, doors and windows kept); a floor, ceiling, stair or grid
 *  line is made again under its own id; rooms follow their walls. */
export function rotateAction(a, ctx) {
  const ids = idsArg(a, ctx, 'turn');
  const deg = Number(a.angle_deg);
  if (!Number.isFinite(deg) || !deg || Math.abs(deg) > 360) refuse('angle_deg: how many degrees to turn, counter-clockwise (-360 to 360, not 0)');
  const c = point(a.about, 'about');
  const r = (deg * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
  const tf = (p) => ({ x: Math.round((c.x + (p.x - c.x) * cs - (p.y - c.y) * sn) * 100) / 100, y: Math.round((c.y + (p.x - c.x) * sn + (p.y - c.y) * cs) * 100) / 100 });
  const walls = ids.filter((id) => els(ctx)[id]?.kind === 'wall');
  const rest = ids.filter((id) => !walls.includes(id) && ctx.view.info[id]?.kind !== 'room');
  if (!walls.length && !rest.length) refuse('ids: a room turns with its walls: pick the walls to turn');
  const cmds = [], made = [];
  if (walls.length) {
    cmds.push({ type: 'delete_elements', ids: walls, policy: 'cascade' });
    for (const id of walls) { const k = copyWall(ctx, id, tf, ctx.newPrefix(), true); cmds.push(...k.cmds); made.push(k.id); }
  }
  for (const id of rest) { cmds.push(...remake(ctx, id, tf, id, deg)); made.push(id); }
  return { cmd: cmds.length === 1 ? cmds[0] : { type: 'steps', commands: cmds }, label: `Rotate ${ids.length === 1 ? ctx.view.info[ids[0]]?.kind || 'element' : `${ids.length} elements`}`, ids: made };
}

// ───────────────────────────── grips ─────────────────────────────
/** A wall's end moved to `to` ([x, y] plan inches, the model's own): the walls joined to that end follow unless `disjoin`. */
export function endAction(a, ctx) {
  const w = wallOf(ctx, a.id, 'id');
  if (a.end !== 'start' && a.end !== 'end') refuse("end: 'start' or 'end'");
  const to = point(a.to, 'to');
  const p = wallLine(w);
  const other = a.end === 'start' ? p.b : p.a;
  if (dist(to, other) < MM_PER_IN) refuse('to: the wall would be an inch long or less: delete it instead (Delete)');
  return { cmd: { type: 'move_line_end', elementId: a.id, end: a.end, to, ...(a.disjoin ? { disjoin: true } : {}) }, label: 'Move wall end', ids: [a.id] };
}
/** One corner of a floor or ceiling moved: `corner` is its index, `to` where it goes ([x, y] plan inches). */
export function cornerAction(a, ctx) {
  const rec = els(ctx)[a.id], info = ctx.view.info[a.id];
  if (!rec || !info) refuse(`id: no element ${a.id}`);
  const kind = info.kind === 'roof' && rec.kind === 'slab' ? 'floor' : info.kind;
  if (kind !== 'floor' && kind !== 'ceiling') refuse(`id: ${WORDS[kind] || kind}'s corners cannot be moved yet: delete it and draw it again`);
  const to = point(a.to, 'to');
  if (!Number.isInteger(a.corner) || a.corner < 0 || a.corner >= rec.outline.length) refuse('corner: which corner (0 to n - 1)');
  const outline = rec.outline.map((q, i) => (i === a.corner ? to : { x: q.x, y: q.y }));
  if (kind === 'ceiling') return { cmd: { type: 'edit_ceiling', ceilingId: a.id, outline }, label: 'Move ceiling corner', ids: [a.id] };
  const p = rec.placement?.kind === 'area' ? rec.placement : { kind: 'area', levelId: info.level, outline: rec.outline, offsetMm: 0, vertical: 'top' };
  return { cmd: { type: 'set_element_placement', elementId: a.id, placement: { ...p, outline } }, label: 'Move floor corner', ids: [a.id] };
}

/** What a delete takes, in words, worked out before it runs: "Deleted wall and its 2 doors", "Deleted 3 walls and their 4 doors and 1 window". */
export function deleteWords(ctx, ids) {
  const kinds = new Map();
  const bump = (k, n = 1) => kinds.set(k, (kinds.get(k) || 0) + n);
  const gone = new Set(ids);
  const hosted = { door: 0, window: 0 };
  for (const id of ids) {
    const n = ctx.view.info[id];
    if (!n) continue;
    if (n.kind === 'door' || n.kind === 'window') { bump(n.kind); continue; }
    bump(n.kind);
    if (n.kind === 'wall') for (const o of Object.values(els(ctx))) if (o.kind === 'opening' && o.hostId === id && !gone.has(o.id)) { const k = ctx.view.info[o.id]?.kind; if (k === 'door' || k === 'window') hosted[k]++; }
  }
  const one = (k, n) => `${n === 1 ? '' : `${n} `}${n === 1 ? k : `${k}s`}`.trim();
  const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const main = [...kinds].map(([k, n]) => one(k, n));
  const extra = [['door', hosted.door], ['window', hosted.window]].filter(([, n]) => n > 0).map(([k, n]) => `${n} ${n === 1 ? k : `${k}s`}`);
  const walls = kinds.get('wall') || 0;
  return `Deleted ${list(main)}${extra.length ? ` and ${walls === 1 ? 'its' : 'their'} ${list(extra)}` : ''}`;
}

function addType(a, ctx) {
  if (!TYPE_KINDS.includes(a.kind)) refuse(`kind: one of ${TYPE_KINDS.join(', ')} (what the type is for)`);
  if (typeof a.name !== 'string' || !a.name.trim()) refuse('name: the type\'s name, such as "2-HR CMU wall, 8\\""');
  const name = a.name.trim().slice(0, 120);
  if (Object.values(els(ctx)).some((r) => r.kind === 'element_type' && String(r.name).trim().toLowerCase() === name.toLowerCase())) refuse(`name: there is a type "${name}" already: give another name`);
  const B = ctx.B;
  const base = a.from !== undefined ? typeArg(ctx, a.from, a.kind, null) : null;
  const values = { ...(base?.values || {}) };
  const forKinds = { wall: ['wall'], door: ['opening'], window: ['opening'], floor: ['slab'], ceiling: ['ceiling'] }[a.kind];
  const lenKey = (k, v, what, extra = {}) => { values[k] = mm(parseLength(v, what, { positive: true, ...extra })); };
  const bad = (k, ok) => refuse(`${k}: a ${a.kind} type has no ${k.replace(/_in$/, '').replace(/_/g, ' ')}${ok ? ` (it has ${ok})` : ''}`);
  if (a.thickness_in !== undefined) { if (!['wall', 'floor', 'ceiling'].includes(a.kind)) bad('thickness_in', 'width_in, height_in'); lenKey(TYPE_KEYS.thickness, a.thickness_in, 'thickness_in'); if (a.kind === 'wall') values[TYPE_KEYS.wallThickness] = values[TYPE_KEYS.thickness]; }
  if (a.width_in !== undefined) { if (!['door', 'window'].includes(a.kind)) bad('width_in', 'thickness_in'); lenKey(TYPE_KEYS.width, a.width_in, 'width_in'); }
  if (a.height_in !== undefined) { if (!['door', 'window'].includes(a.kind)) bad('height_in', 'thickness_in'); lenKey(TYPE_KEYS.height, a.height_in, 'height_in'); }
  if (a.sill_in !== undefined) { if (a.kind !== 'window') bad('sill_in'); values[TYPE_KEYS.sill] = mm(parseLength(a.sill_in, 'sill_in', { negative: false })); }
  if (a.fire_rating !== undefined) { if (!['wall', 'door'].includes(a.kind)) bad('fire_rating'); const f = ratingOk(a.fire_rating); const k = a.kind === 'wall' ? B.FIRE_RESISTANCE_KEY : B.DOOR_FIRE_RATING_KEY; if (f) values[k] = f; else delete values[k]; }
  if (a.swing !== undefined) { if (a.kind !== 'door') bad('swing'); if (!SWINGS.includes(a.swing)) refuse(`swing: one of ${SWINGS.join(', ')}`); values[B.DOOR_OPERATION_KEY] = SWING_VALUE[a.swing]; }
  if (a.kind === 'door' || a.kind === 'window') {
    values[TYPE_KIND_KEY] = a.kind;
    if (values[TYPE_KEYS.width] === undefined) refuse('width_in: a door or window type needs its width (inches), or from: a type to copy');
    if (values[TYPE_KEYS.height] === undefined) refuse('height_in: a door or window type needs its height (inches), or from: a type to copy');
  }
  if ((a.kind === 'wall' || a.kind === 'floor' || a.kind === 'ceiling') && values[TYPE_KEYS.thickness] === undefined) refuse('thickness_in: the type\'s thickness in inches, or from: a type to copy');
  if (a.kind === 'wall') { values['architecture.is_external'] ??= false; values['architecture.wall_function'] ??= 'PARTITIONING'; }
  const id = ctx.newId();
  return { cmd: { type: 'create_element_type', typeId: id, name, forKinds, values }, label: `Add type ${name}`, ids: [id] };
}

/** One call's plan. `types` and `export_ifc` / `picture` / `new` are answered by the caller (reads and files). */
export function plan(action, a = {}, ctx) {
  switch (action) {
    case 'add_level': return addLevel(a, ctx);
    case 'add_grid': return addGrid(a, ctx);
    case 'add_wall': return addWall(a, ctx);
    case 'add_door': return addOpening('door', a, ctx);
    case 'add_window': return addOpening('window', a, ctx);
    case 'add_floor': return addFloor(a, ctx);
    case 'add_ceiling': return addCeiling(a, ctx);
    case 'add_roof': return addRoof(a, ctx);
    case 'add_room': return addRoom(a, ctx);
    case 'add_stair': return addStair(a, ctx);
    case 'edit': return editElement(a, ctx);
    case 'move': return moveAction(a, ctx);
    case 'copy': return copyAction(a, ctx);
    case 'delete': return deleteAction(a, ctx);
    case 'add_type': return addType(a, ctx);
    default: refuse(`action: ${action} is not a drawing action`);
  }
  return null;
}
