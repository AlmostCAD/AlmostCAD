// What editing a building means as engine commands (0.106.0, part B3): move, copy, turn, delete, a wall's end and a floor's or ceiling's
// corner, the rows PROPERTIES edits, types and levels. Pure (Node-tested), nothing here touches the page. Every command is made by
// aitool.js (`plan` and its siblings: the AI tool's actions, one place), so the person's click and an AI's call make the same record.
// Lengths are inches here; points are the model's own inches (the screen's plan inches plus the plan's zero, `modelPt`).
//
//   resolvePick(ctx, ids, verb) -> { ids, rides, dropped: [text] }       a pick made ready: a door whose wall is picked rides, a room follows its walls
//   moveRequest(ctx, ids, [dx, dy], { disjoin }) / copyRequest(ctx, ids, [dx, dy]) / rotateRequest(ctx, ids, [x, y], deg) / deleteRequest(ctx, ids)
//   endRequest(ctx, id, 'start' | 'end', [x, y], { disjoin })  cornerRequest(ctx, id, k, [x, y])      -> { cmd, label, ids, words?, notes }
//   propRows(ctx, ids, { fmt }) -> { head, kind, rows: [Row] } | null        the rows of PROPERTIES for picks of one kind
//       Row = { key, label, type: 'text' | 'length' | 'pick' | 'info', text, options?, value?, varies?, tip, placeholder?, apply(input) -> the
//       arguments of the `edit` action (a thrown ToolRefusal is a refusal in words) }
//   editRequest(ctx, ids, args) -> { cmd, label, ids }                 the same change on every id (one macro)
//   typeRows(ctx) -> [{ id, name, kind, group, used, values }]  typeUsedBy(ctx, id)  typeEditRequest / typeDuplicateRequest / typeDeleteRequest
//   levelsRequest(ctx, rows) -> { cmd, label, ids }                    Edit Levels…: rows = [{ id?, name, elevationIn }] (a level left out is deleted)
import { plan, typesOf, ToolRefusal, rotateAction, endAction, cornerAction, deleteWords, redrawOpening, ratingOk, parseLength, ftIn, typeKindOf } from './aitool.js';
import { TYPE_KEYS, sizeOfType, starterTypes, typeCommands } from './types.js';
import { MM_PER_IN } from './read.js';

const refuse = (m) => { throw new ToolRefusal(m); };
const els = (ctx) => ctx.head.elements;
const inch = (mm) => Math.round((mm / MM_PER_IN) * 1000) / 1000;
const mmOf = (inches) => Math.round(inches * MM_PER_IN * 100) / 100;
const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;
export const modelPt = (p, O = [0, 0]) => [p[0] + O[0], p[1] + O[1]];
const kindOf = (ctx, id) => ctx.view.info[id]?.kind;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const KIND_WORDS = { wall: 'wall', door: 'door', window: 'window', floor: 'floor', ceiling: 'ceiling', roof: 'roof', room: 'room', stair: 'stair', grid: 'grid line', column: 'column', beam: 'beam' };
const kindWord = (k, n) => (n === 1 ? KIND_WORDS[k] || k : `${KIND_WORDS[k] || k}s`);

// ═════════════════════════════════ a pick, made ready ═════════════════════════════════
/** A door or window picked with its wall rides with it (it is left out of the list); a room follows its walls (left out when a wall is
 *  picked, refused alone); shapes are not the engine's (the caller handles them). verb: 'move' | 'copy' | 'turn' | 'delete'. */
export function resolvePick(ctx, ids, verb) {
  const all = [...new Set(ids)].filter((id) => ctx.view.info[id]);
  if (!all.length) refuse(`Pick what to ${verb === 'turn' ? 'turn' : verb} first`);
  const S = new Set(all);
  const out = [], dropped = [], loose = [];
  let rides = 0;
  const anyWall = all.some((id) => els(ctx)[id]?.kind === 'wall');
  for (const id of all) {
    const info = ctx.view.info[id], rec = els(ctx)[id];
    if (info.real === false) continue;
    if (rec?.kind === 'opening' && S.has(rec.hostId)) { rides++; continue; }
    if (rec?.kind === 'opening' && verb !== 'delete') { loose.push(id); continue; }
    if (info.kind === 'room' && verb !== 'delete') {
      if (verb === 'copy') { dropped.push('Rooms are not copied: add a room inside the copy (DRAW > ROOM)'); continue; }
      if (anyWall) continue;
      refuse(`A room follows its walls: ${verb === 'turn' ? 'turn' : 'move'} the walls`);
    }
    out.push(id);
  }
  // (a door or window whose wall is not picked moves and copies with that wall only: it is left out, or refused when it is all there is)
  if (!out.length && loose.length) out.push(...loose);
  return { ids: out, rides, dropped: [...new Set(dropped)] };
}

const labelOf = (ctx, ids, verb) => `${verb} ${ids.length === 1 ? KIND_WORDS[kindOf(ctx, ids[0])] || 'element' : `${ids.length} elements`}`;

export function moveRequest(ctx, ids, d, { disjoin = false } = {}) {
  const r = resolvePick(ctx, ids, 'move');
  if (!r.ids.length) refuse('Pick what to move first');
  const q = plan('move', { ids: r.ids, dx_in: round(d[0], 4), dy_in: round(d[1], 4), ...(disjoin ? { disjoin: true } : {}) }, ctx);
  return { ...q, label: labelOf(ctx, r.ids, 'Move'), rides: r.rides, notes: r.dropped };
}
export function copyRequest(ctx, ids, d) {
  const r = resolvePick(ctx, ids, 'copy');
  if (!r.ids.length) refuse(r.dropped[0] || 'Pick what to copy first');
  const q = plan('copy', { ids: r.ids, dx_in: round(d[0], 4), dy_in: round(d[1], 4) }, ctx);
  return { ...q, label: labelOf(ctx, r.ids, 'Copy'), rides: r.rides, notes: r.dropped };
}
export function rotateRequest(ctx, ids, about, deg) {
  const r = resolvePick(ctx, ids, 'turn');
  if (!r.ids.length) refuse('Pick what to turn first');
  const q = rotateAction({ ids: r.ids, about, angle_deg: round(deg, 4) }, ctx);
  return { ...q, label: labelOf(ctx, r.ids, 'Rotate'), rides: r.rides, notes: r.dropped };
}
export function deleteRequest(ctx, ids) {
  const r = resolvePick(ctx, ids, 'delete');
  if (!r.ids.length) refuse('Pick what to delete first');
  const q = plan('delete', { ids: r.ids, cascade: true }, ctx);
  const words = deleteWords(ctx, r.ids);
  return { ...q, words, label: words.replace(/^Deleted/, 'Delete').replace(/ (its|their) /, ' '), notes: [] };
}
export const endRequest = (ctx, id, end, to, { disjoin = false } = {}) => endAction({ id, end, to, disjoin }, ctx);
export const cornerRequest = (ctx, id, corner, to) => cornerAction({ id, corner, to }, ctx);

// ═════════════════════════════════ PROPERTIES' rows ═════════════════════════════════
const SWING_OF = { SINGLE_SWING_LEFT: 'left', SINGLE_SWING_RIGHT: 'right', DOUBLE_DOOR_SINGLE_SWING: 'double' };
const SWING_WORDS = [['left', 'Left'], ['right', 'Right'], ['double', 'Double']];
const LATERAL_OF = { center: 'center', left: 'left_face', right: 'right_face' };
const LOCATION_WORDS = [['center', 'Center'], ['left_face', 'Face Out'], ['right_face', 'Face In']];
export const NEW_TYPE = '__new__';

/** The starter types of a kind that the model does not have yet (an opened file has none of its own): they are put in with the edit that picks one. */
const starterMissing = (ctx, kind) => starterTypes(ctx.B).filter((t) => t.record && t.kind === kind && !els(ctx)[t.id]);
/** A model with the starter types it lacks as records, and the commands that make them: used when an edit names one. */
export function withStarters(ctx, typeId) {
  if (!typeId || els(ctx)[typeId] || !starterTypes(ctx.B).some((t) => t.record && t.id === typeId)) return { ctx, prefix: [] };
  const prefix = typeCommands(ctx.B, new Set(Object.keys(els(ctx))));
  const elements = { ...els(ctx) };
  for (const c of prefix) elements[c.typeId] = { id: c.typeId, kind: 'element_type', name: c.name, forKinds: c.forKinds, values: c.values };
  return { ctx: { ...ctx, head: { ...ctx.head, elements } }, prefix };
}
/** The types a kind offers: the model's own, then the starters it lacks. [{ id, name }] */
export const typeChoices = (ctx, kind) => [...typesOf(ctx, kind).filter((t) => !t.preset).map((t) => ({ id: t.id, name: t.name })), ...starterMissing(ctx, kind).map((t) => ({ id: t.id, name: t.name }))];
/** The type name an opened file gave an element that has no type record of its own ("Basic Wall:Exterior - 8" CMU" -> "Exterior - 8" CMU"). */
const fileTypeName = (ctx, id) => {
  const t = String(ctx.view.info[id]?.type || els(ctx)[id]?.wallType || '');
  const i = t.indexOf(':');
  return (i > 0 && i < t.length - 1 ? t.slice(i + 1) : t).trim();
};
const typeOptions = (ctx, kind, current, fileNames = []) => {
  const list = typeChoices(ctx, kind);
  const opts = list.map((t) => [t.id, t.name]);
  const fileName = !current && fileNames.length ? (fileNames.every((n) => n === fileNames[0]) ? fileNames[0] : 'Several types from the file') : '';
  if (!current || !list.some((t) => t.id === current)) opts.unshift([current || '', current ? 'Another type' : (fileName || 'No type')]);
  opts.push([NEW_TYPE, 'New Type…']);
  return opts;
};
const levelsAboveOf = (ctx, levelId) => { const L = ctx.view.levels; const cur = L.find((l) => l.id === levelId); return L.filter((l) => l.elevationMm > (cur?.elevationMm ?? 0)); };
const typeValue = (ctx, rec, key) => { const t = rec.typeId ? els(ctx)[rec.typeId] : null; return rec.values?.[key] ?? t?.values?.[key]; };

/** The rows of PROPERTIES that can be edited, for picks all of one kind; null when the kind has none (a column, a beam, a shape). */
export function propRows(ctx, ids, { fmt = (inches) => ftIn(inches * MM_PER_IN) } = {}) {
  const list = [...new Set(ids)].filter((id) => els(ctx)[id] && ctx.view.info[id]?.real !== false);
  if (!list.length) return null;
  const kind = kindOf(ctx, list[0]);
  if (list.some((id) => kindOf(ctx, id) !== kind)) return null;
  const B = ctx.B;
  const L = (mm) => fmt(inch(mm));
  const rows = [];
  // a row from one function per element: text of each id; 'varies' when they differ
  const add = (def, get) => {
    const texts = list.map((id) => String(get(kind === 'room' ? ctx.view.elements[id] || els(ctx)[id] : els(ctx)[id], ctx.view.info[id], id) ?? ''));
    const same = texts.every((t) => t === texts[0]);
    rows.push({ type: 'text', tip: '', ...def, text: same ? texts[0] : '', varies: !same });
  };
  const typeRow = (tk) => add({ key: 'type', label: 'Type', type: 'pick', options: typeOptions(ctx, tk, els(ctx)[list[0]].typeId || '', list.filter((id) => !els(ctx)[id].typeId).map((id) => fileTypeName(ctx, id)).filter(Boolean)), tip: 'Every element of the type changes together (Types… and Edit Type…)', apply: (v) => ({ type: v }) }, (r) => r.typeId || '');
  const lenRow = (key, label, get, apply, tip) => add({ key, label, type: 'length', tip, apply }, (r, n) => { const v = get(r, n); return Number.isFinite(v) ? L(v) : ''; });
  switch (kind) {
    case 'wall': {
      typeRow('wall');
      const fixed = (r) => { const t = r.typeId ? sizeOfType(els(ctx)[r.typeId]).thicknessMm : 0; return t && Math.abs(t - r.thickness) < 0.5; };
      if (list.every((id) => fixed(els(ctx)[id]))) rows.push({ key: 'thickness', label: 'Thickness', type: 'info', text: `${L(els(ctx)[list[0]].thickness)} (from type)`, tip: 'The type sets it: Edit Type… changes every wall of the type' });
      else lenRow('thickness', 'Thickness', (r) => r.thickness, (v) => ({ thickness_in: v }), 'This wall\'s own thickness');
      const above = levelsAboveOf(ctx, ctx.view.info[list[0]].level);
      const topOf = (r) => r.placement?.topLevelId || 'unconnected';
      add({ key: 'top', label: 'Top constraint', type: 'pick', options: [['unconnected', 'Unconnected'], ...above.map((l) => [l.id, `Up to ${l.name}`])], tip: 'Where the wall\'s top stops: a height, or up to a level (it follows the level)',
        apply: (v) => (v === 'unconnected' ? { height_in: inch(els(ctx)[list[0]].height) } : { top_level: v }) }, (r) => topOf(r));
      if (list.every((id) => topOf(els(ctx)[id]) === 'unconnected')) lenRow('height', 'Height', (r) => r.height, (v) => ({ height_in: v }), 'The wall\'s height when its top is Unconnected');
      else rows.push({ key: 'height', label: 'Height', type: 'info', text: list.length === 1 ? `${L(els(ctx)[list[0]].height)} (follows its level)` : 'follows its level', tip: 'The top runs up to a level: change the level or the top constraint' });
      lenRow('baseOffset', 'Base offset', (r) => r.placement?.startOffsetMm ?? 0, (v) => ({ base_offset_in: v }), 'How far the wall\'s base is above its level (negative: below)');
      add({ key: 'location', label: 'Location line', type: 'pick', options: LOCATION_WORDS, tip: 'Which part of the wall sits on the line it was drawn along', apply: (v) => ({ location_line: v }) }, (r) => LATERAL_OF[r.placement?.lateral] || 'center');
      add({ key: 'fire', label: 'Fire rating', type: 'text', placeholder: '1 HR, 2 HR, none', tip: 'Such as 1 HR, 2 HR or 45 min; none takes it off', apply: (v) => ({ fire_rating: /^(none|no|0)$/i.test(v) ? '' : v }) }, (r) => { const v = r.values?.[B.FIRE_RESISTANCE_KEY]; return typeof v === 'string' ? v : ''; });
      break;
    }
    case 'door': case 'window': {
      add({ key: 'mark', label: 'Mark', type: 'text', placeholder: 'None', tip: `The ${kind}'s mark, as it is tagged on the plan`, apply: (v) => ({ mark: v }) }, (r) => r.mark || '');
      typeRow(kind);
      lenRow('width', 'Width', (r) => r.width, (v) => ({ width_in: v }), 'The opening\'s width');
      lenRow('height', 'Height', (r) => r.height, (v) => ({ height_in: v }), 'The opening\'s height');
      lenRow('sill', 'Sill', (r) => r.values?.[B.OPENING_SILL_KEY] ?? 0, (v) => ({ sill_in: v }), 'How far the bottom of the opening is above the floor');
      if (kind === 'door') add({ key: 'swing', label: 'Swing', type: 'pick', options: SWING_WORDS, tip: 'Which way the leaf swings', apply: (v) => ({ swing: v }) }, (r) => SWING_OF[r.values?.[B.DOOR_OPERATION_KEY]] || 'left');
      const flipped = (r) => (r.values?.['host.side'] === -1 ? 'yes' : 'no');
      add({ key: 'flip', label: 'Flip', type: 'pick', options: [['no', 'No'], ['yes', 'Yes']], tip: 'Put it on the wall\'s other side', apply: (v) => (v === flipped(els(ctx)[list[0]]) ? {} : { flip: true }) }, flipped);
      const host = els(ctx)[list[0]].hostId;
      if (list.length === 1 && host) { const h = ctx.view.info[host]; rows.push({ key: 'host', label: 'Host wall', type: 'info', text: h ? [String(h.type || 'Wall').split(':').pop().split(',')[0], h.mark || ''].filter(Boolean).join(' · ') : host, tip: 'The wall it is in: it moves with the wall' }); }
      if (kind === 'door') add({ key: 'fire', label: 'Fire rating', type: 'text', placeholder: '1 HR, 2 HR, none', tip: 'Such as 20 min, 45 min or 1 HR; none takes it off', apply: (v) => ({ fire_rating: /^(none|no|0)$/i.test(v) ? '' : v }) }, (r) => { const v = r.values?.[B.DOOR_FIRE_RATING_KEY]; return typeof v === 'string' ? v : ''; });
      break;
    }
    case 'floor': case 'roof': {
      const drawnRoof = kind === 'roof' && els(ctx)[list[0]].kind === 'architecture.roof';
      if (!drawnRoof) {
        typeRow('floor');
        const fixed = (r) => { const t = r.typeId ? sizeOfType(els(ctx)[r.typeId]).thicknessMm : 0; return t && Math.abs(t - r.thickness) < 0.5; };
        if (list.every((id) => fixed(els(ctx)[id]))) rows.push({ key: 'thickness', label: 'Thickness', type: 'info', text: `${L(els(ctx)[list[0]].thickness)} (from type)`, tip: 'The type sets it: Edit Type… changes every floor of the type' });
        else lenRow('thickness', 'Thickness', (r) => r.thickness, (v) => ({ thickness_in: v }), 'This floor\'s own thickness');
        lenRow('offset', 'Offset', (r) => r.placement?.offsetMm ?? 0, (v) => ({ offset_in: v }), 'How far the top of the floor is above its level');
      } else {
        lenRow('thickness', 'Thickness', (r) => r.thicknessMm, (v) => ({ thickness_in: v }), 'The roof\'s thickness');
        add({ key: 'slope', label: 'Slope', type: 'text', tip: 'Inches of rise in 12 of run, such as 6 or 6 in 12', apply: (v) => { const m = /^(-?\d+(?:\.\d+)?)\s*(?:(?:in|:|\/)\s*12)?$/i.exec(v.trim()); if (!m) refuse(`Slope: "${v}" is not a slope (such as 6 in 12)`); return { rise_per_12: Number(m[1]) }; } }, (r) => `${round((r.slope?.rise ?? 0) * 12)} in 12`);
        add({ key: 'direction', label: 'Direction', type: 'text', tip: 'Degrees counter-clockwise from east: 90 rises toward north', apply: (v) => { const n = Number(String(v).replace(/\s*(deg|°)$/i, '')); if (!Number.isFinite(n)) refuse(`Direction: "${v}" is not an angle (degrees, such as 90)`); return { direction_deg: n }; } }, (r) => `${round(r.slope?.directionDeg ?? 0)}°`);
      }
      break;
    }
    case 'ceiling': {
      typeRow('ceiling');
      lenRow('height', 'Height above level', (r) => r.heightMm, (v) => ({ height_in: v }), 'How high the ceiling is above its level\'s floor');
      break;
    }
    case 'room': {
      add({ key: 'number', label: 'Number', type: 'text', tip: 'The room\'s number, such as 101', apply: (v) => ({ number: v }) }, (r) => r.number || '');
      add({ key: 'name', label: 'Name', type: 'text', tip: 'The room\'s name', apply: (v) => ({ name: v }) }, (r) => r.name || '');
      break;
    }
    case 'stair': lenRow('width', 'Width', (r) => r.widthMm ?? r.size?.widthMm, (v) => ({ width_in: v }), 'The stair\'s width'); break;
    case 'grid': add({ key: 'label', label: 'Grid line', type: 'text', tip: 'The grid line\'s label, such as C', apply: (v) => ({ label: v }) }, (r) => r.label || ''); break;
    default: return null;
  }
  return { kind, head: (KIND_WORDS[kind] || kind).toUpperCase(), rows, ids: list };
}

/** The same change (the `edit` action's arguments) on every id: one macro, one undo step. */
export function editRequest(ctx, ids, args, label = null) {
  const list = [...new Set(ids)];
  const st = withStarters(ctx, args.type);
  const cmds = [...st.prefix], made = [];
  let lab = '';
  if (args.fire_rating !== undefined) ratingOk(args.fire_rating, 'Fire rating');   // (a person's box says its label, not the AI's argument name)
  for (const id of list) {
    const q = plan('edit', { id, ...args }, st.ctx);
    if (q.cmd.type === 'steps') cmds.push(...q.cmd.commands); else cmds.push(q.cmd);
    made.push(...q.ids);
    lab ||= q.label;
  }
  return { cmd: cmds.length === 1 ? cmds[0] : { type: 'steps', commands: cmds }, label: label || (list.length > 1 ? `${lab.replace(/^Change /, 'Change ')}s` : lab), ids: made };
}

// ═════════════════════════════════ types ═════════════════════════════════
const KIND_GROUP = { wall: 'Walls', door: 'Doors', window: 'Windows', floor: 'Floors', ceiling: 'Ceilings' };
export const TYPE_GROUPS = KIND_GROUP;
const typedBy = (ctx, typeId) => Object.values(els(ctx)).filter((r) => r.typeId === typeId && r.kind !== 'element_type');
export const typeUsedBy = (ctx, typeId) => typedBy(ctx, typeId).length;
const kindNoun = (ctx, rec) => (rec.kind === 'opening' ? ctx.view.info[rec.id]?.kind || rec.openingType : rec.kind === 'slab' ? 'floor' : rec.kind);

/** The model's types for the Types window: [{ id, name, kind, group, used, thickness_in?, width_in?, height_in?, sill_in?, fire }] in the model's order. */
export function typeRows(ctx) {
  return typesOf(ctx).filter((t) => !t.preset && KIND_GROUP[t.kind]).map((t) => ({ ...t, group: KIND_GROUP[t.kind], used: typeUsedBy(ctx, t.id) }));
}

/** Edit Type…: changes the type and every element of it (the type's thickness / size / rating, its name). `changes`: { name?, thickness_in?,
 *  width_in?, height_in?, sill_in?, fire_rating? } (lengths inches). One macro. */
export function typeEditRequest(ctx, typeId, changes) {
  const t = els(ctx)[typeId];
  if (!t || t.kind !== 'element_type') refuse(`type: no type ${typeId}`);
  const B = ctx.B, kind = typeKindOf(B, t);
  if (!KIND_GROUP[kind]) refuse(`${t.name}: this kind of type is not edited here`);
  const inst = typedBy(ctx, typeId);
  const cmds = [];
  const values = {};
  const has = (k) => changes[k] !== undefined;
  if (has('thickness_in')) {
    if (!['wall', 'floor', 'ceiling'].includes(kind)) refuse(`Thickness: a ${kind} type has no thickness`);
    const v = mmOf(parseLength(changes.thickness_in, 'Thickness', { positive: true }));
    values[TYPE_KEYS.thickness] = v;
    if (kind === 'wall') values[TYPE_KEYS.wallThickness] = v;
  }
  if (has('width_in')) { if (kind !== 'door' && kind !== 'window') refuse(`Width: a ${kind} type has no width`); values[TYPE_KEYS.width] = mmOf(parseLength(changes.width_in, 'Width', { positive: true })); }
  if (has('height_in')) { if (kind !== 'door' && kind !== 'window') refuse(`Height: a ${kind} type has no height`); values[TYPE_KEYS.height] = mmOf(parseLength(changes.height_in, 'Height', { positive: true })); }
  if (has('sill_in')) { if (kind !== 'window') refuse('Sill: only a window type has a sill'); values[TYPE_KEYS.sill] = mmOf(parseLength(changes.sill_in, 'Sill', { negative: false })); }
  let fire;
  if (has('fire_rating')) {
    if (kind !== 'wall' && kind !== 'door') refuse(`Fire rating: a ${kind} type has none`);
    fire = ratingOk(/^(none|no|0)$/i.test(String(changes.fire_rating).trim()) ? '' : changes.fire_rating, 'Fire rating');
    values[kind === 'wall' ? B.FIRE_RESISTANCE_KEY : B.DOOR_FIRE_RATING_KEY] = fire || null;
  }
  if (has('name')) {
    const name = String(changes.name).trim().slice(0, 120);
    if (!name) refuse('Name: give the type a name');
    if (name.toLowerCase() !== String(t.name).trim().toLowerCase() && Object.values(els(ctx)).some((r) => r.kind === 'element_type' && String(r.name).trim().toLowerCase() === name.toLowerCase())) refuse(`A type called ${name} is already there`);
  }
  // (a value the type has already is no change)
  for (const [k, v] of Object.entries(values)) { const was = t.values?.[k]; if ((v === null && (was === undefined || was === null || was === '')) || (v !== null && was === v)) delete values[k]; }
  const fireKey = kind === 'wall' ? B.FIRE_RESISTANCE_KEY : B.DOOR_FIRE_RATING_KEY;
  if (fire !== undefined && !(fireKey in values)) fire = undefined;
  const renamed = has('name') && String(changes.name).trim() !== String(t.name).trim();
  if (!Object.keys(values).length && !renamed) return { cmd: null, label: 'Change type', ids: [typeId], same: true };
  // a rename makes the type again under its new name and moves its elements onto it (the engine has no write for a type's name)
  let useId = typeId;
  if (renamed) {
    useId = ctx.newId();
    const own = { ...(t.values || {}) };
    for (const [k, v] of Object.entries(values)) { if (v === null) delete own[k]; else own[k] = v; }
    cmds.push({ type: 'create_element_type', typeId: useId, name: String(changes.name).trim().slice(0, 120), ...(t.forKinds ? { forKinds: t.forKinds } : {}), values: own });
    for (const r of inst.filter((x) => x.kind !== 'opening')) cmds.push(...retype(ctx, r, useId));
    cmds.push({ type: 'delete_elements', ids: [typeId], policy: 'refuse' });
  } else {
    const real = {};
    for (const [k, v] of Object.entries(values)) real[k] = v;
    cmds.push({ type: 'set_element_values', elementIds: [typeId], values: real });
  }
  // every element of the type follows: its thickness / size, and the rating it set for itself goes
  const th = values[TYPE_KEYS.thickness];
  const walls = inst.filter((r) => r.kind === 'wall'), slabs = inst.filter((r) => r.kind === 'slab');
  if (th && (walls.length || slabs.length)) cmds.push({ type: 'set_element_thickness', elementIds: [...walls, ...slabs].map((r) => r.id), thicknessMm: th });
  if (th && kind === 'ceiling') { /* a ceiling keeps no thickness of its own */ }
  if (fire !== undefined && kind === 'wall' && walls.length) cmds.push({ type: 'set_element_values', elementIds: walls.map((r) => r.id), values: { [B.FIRE_RESISTANCE_KEY]: null } });
  if (kind === 'door' || kind === 'window') {
    const w = values[TYPE_KEYS.width], h = values[TYPE_KEYS.height], sill = values[TYPE_KEYS.sill];
    if (renamed || w !== undefined || h !== undefined || sill !== undefined || fire !== undefined) {
      for (const r of inst.filter((x) => x.kind === 'opening')) {
        const ch = { ...(w !== undefined ? { widthMm: w } : {}), ...(h !== undefined ? { heightMm: h } : {}), ...(sill !== undefined ? { sillMm: sill } : {}), ...(fire !== undefined ? { fire: '' } : {}), ...(renamed ? { typeId: useId } : {}) };
        const re = redrawOpening(B, ctx.head, r.id, ch);
        if (re) cmds.push(...re.commands);
      }
    }
  }
  return { cmd: cmds.length === 1 ? cmds[0] : { type: 'steps', commands: cmds }, label: renamed ? 'Rename type' : 'Change type', ids: [useId], same: false, used: inst.length };
}
const retype = (ctx, rec, typeId) => {
  if (rec.kind === 'ceiling') return [{ type: 'edit_ceiling', ceilingId: rec.id, typeId }];
  return [{ type: 'set_element_type', elementIds: [rec.id], typeId }];
};

/** Duplicate: a new type from `typeId` under `name`; `thenFor` (ids) are put on it. */
export function typeDuplicateRequest(ctx0, typeId, name, { thenFor = [] } = {}) {
  const st = withStarters(ctx0, typeId);
  const ctx = st.ctx;
  const t = els(ctx)[typeId];
  if (!t || t.kind !== 'element_type') refuse(`type: no type ${typeId}`);
  const kind = typeKindOf(ctx.B, t);
  const nm = String(name ?? '').trim();
  if (!nm) refuse('Name: give the new type a name');
  if (Object.values(els(ctx)).some((r) => r.kind === 'element_type' && String(r.name).trim().toLowerCase() === nm.toLowerCase())) refuse(`A type called ${nm} is already there`);
  const q = plan('add_type', { kind, name: nm, from: typeId }, ctx);
  const cmds = [...st.prefix, q.cmd];
  const newId = q.ids[0];
  // the elements put on it take its thickness / size (a type change sets them)
  const nt = { ...t, id: newId, values: q.cmd.values };
  for (const id of thenFor) {
    const r = els(ctx)[id];
    if (!r) continue;
    if (r.kind === 'opening') {
      const s = sizeOfType(nt);
      const re = redrawOpening(ctx.B, ctx.head, id, { typeId: newId, ...(s.widthMm ? { widthMm: s.widthMm } : {}), ...(s.heightMm ? { heightMm: s.heightMm } : {}) });
      if (re) cmds.push(...re.commands);
    } else {
      cmds.push(...retype(ctx, r, newId));
      const th = sizeOfType(nt).thicknessMm;
      if (th && (r.kind === 'wall' || r.kind === 'slab')) cmds.push({ type: 'set_element_thickness', elementIds: [id], thicknessMm: th });
    }
  }
  return { cmd: cmds.length === 1 ? cmds[0] : { type: 'steps', commands: cmds }, label: 'Duplicate type', ids: [newId] };
}

export function typeDeleteRequest(ctx, typeId) {
  const t = els(ctx)[typeId];
  if (!t || t.kind !== 'element_type') refuse(`type: no type ${typeId}`);
  const used = typedBy(ctx, typeId);
  if (used.length) {
    const kinds = new Map();
    for (const r of used) { const k = kindNoun(ctx, r); kinds.set(k, (kinds.get(k) || 0) + 1); }
    refuse(`${t.name} is used by ${[...kinds].map(([k, n]) => `${n} ${kindWord(k, n)}`).join(' and ')}: put them on another type first`);
  }
  return { cmd: { type: 'delete_elements', ids: [typeId], policy: 'refuse' }, label: 'Delete type', ids: [typeId] };
}

// ═════════════════════════════════ levels ═════════════════════════════════
/** Edit Levels…: the rows as the person left them. A row with an id changes (name, floor height); one without is new; a level not in the rows
 *  is deleted with what is on it (a wall tied to it is let go at the height it has). One macro. */
export function levelsRequest(ctx, rows) {
  const cur = ctx.view.levels;
  const names = new Map();
  const heights = [];
  for (const r of rows) {
    const nm = String(r.name ?? '').trim();
    if (!nm) refuse('A level needs a name');
    const key = nm.toLowerCase();
    if (names.has(key)) refuse(`Two levels have the same name: ${nm}`);
    names.set(key, nm);
    if (!Number.isFinite(r.elevationIn)) refuse(`${nm}: give the height of its floor (such as 10'-0")`);
    for (const h of heights) if (Math.abs(h.e - r.elevationIn) < 1 / 32) refuse(`Levels need different heights: ${h.n} and ${nm}`);
    heights.push({ n: nm, e: r.elevationIn });
  }
  if (!rows.length) refuse('A building keeps at least one level');
  const keep = new Set(rows.filter((r) => r.id).map((r) => r.id));
  const cmds = [], made = [];
  const gone = cur.filter((l) => !keep.has(l.id));
  for (const l of gone) {
    // what is on the level goes with it (Undo brings it back); walls from other levels that run up to it are let go at their height
    for (const w of Object.values(els(ctx))) {
      if (w.kind !== 'wall' || w.placement?.topLevelId !== l.id || ctx.view.info[w.id]?.level === l.id) continue;
      const { topLevelId, topOffsetMm, topSurface, ...rest } = w.placement;
      cmds.push({ type: 'set_element_placement', elementId: w.id, placement: rest, heightMm: w.height });
    }
  }
  for (const l of gone) {
    const on = ctx.view.order.filter((id) => ctx.view.info[id]?.level === l.id && ctx.view.info[id]?.real !== false && ctx.view.info[id]?.kind !== 'grid');
    const hosts = new Set(on.filter((id) => els(ctx)[id]?.kind === 'wall'));
    const ids = on.filter((id) => !(els(ctx)[id]?.kind === 'opening' && hosts.has(els(ctx)[id].hostId)));
    if (ids.length) { const q = plan('delete', { ids, cascade: true }, ctx); if (q.cmd.type === 'steps') cmds.push(...q.cmd.commands); else cmds.push(q.cmd); }
    cmds.push({ type: 'delete_elements', ids: [l.id], policy: 'cascade' });
  }
  for (const r of rows) {
    const nm = String(r.name).trim();
    const c = r.id ? cur.find((l) => l.id === r.id) : null;
    const mm = mmOf(r.elevationIn);
    if (c) {
      const ch = {};
      if (nm !== c.name) ch.name = nm;
      if (Math.abs(mm - c.elevationMm) > 0.51) ch.elevationMm = mm;   // (the engine keeps whole millimetres)
      if (Object.keys(ch).length) cmds.push({ type: 'update_level', levelId: c.id, ...ch });
    } else {
      const id = ctx.newId();
      made.push(id);
      cmds.push({ type: 'create_level', levelId: id, name: nm, elevationMm: mm });
    }
  }
  if (!cmds.length) return { cmd: null, label: 'Edit levels', ids: [], same: true };
  return { cmd: cmds.length === 1 ? cmds[0] : { type: 'steps', commands: cmds }, label: 'Edit levels', ids: made, same: false, deleted: gone.length };
}

export { plural };

// ═════════════════════════════════ shapes (drawn from the file as it is: no engine element) ═════════════════════════════════
/** The shapes with the person's edits laid on: `edits` = { [id]: { hide: true } | { dx, dy } (inches) }. A hidden shape is left out. */
export function applyShapeEdits(shapes, edits) {
  if (!edits || !Object.keys(edits).length) return shapes;
  const out = [];
  for (const s of shapes) {
    const e = edits[s.id];
    if (!e) { out.push(s); continue; }
    if (e.hide) continue;
    const dx = e.dx || 0, dy = e.dy || 0;
    if (!dx && !dy) { out.push(s); continue; }
    const positions = new Float32Array(s.positions);
    for (let k = 0; k < positions.length; k += 3) { positions[k] += dx; positions[k + 1] += dy; }
    const box = s.box ? { min: [s.box.min[0] + dx, s.box.min[1] + dy, s.box.min[2]], max: [s.box.max[0] + dx, s.box.max[1] + dy, s.box.max[2]] } : s.box;
    out.push({ ...s, positions, box });
  }
  return out;
}
/** What a move or a hide of these shapes writes into the design's shape edits (the callback `host.run` takes). */
export const shapeMover = (ids, d) => (e) => { for (const id of ids) { const o = e[id] || {}; e[id] = { ...o, dx: round((o.dx || 0) + d[0], 4), dy: round((o.dy || 0) + d[1], 4) }; } };
export const shapeHider = (ids) => (e) => { for (const id of ids) e[id] = { hide: true }; };

/** The reading notes once each, with how many elements they were about: ids and IFC class names left out ("5 elements: its swing and leaf style weren't brought in"). */
export function groupNotes(notes) {
  const by = new Map();
  for (const n of notes || []) {
    const i = String(n).indexOf(': ');
    const msg = (i > 0 ? String(n).slice(i + 2) : String(n)).trim();
    by.set(msg, (by.get(msg) || 0) + 1);
  }
  return [...by].map(([msg, k]) => `${k} ${k === 1 ? 'element' : 'elements'}: ${msg}`);
}
