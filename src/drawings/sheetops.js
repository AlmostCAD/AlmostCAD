// Shop drawing sheets as data (0.88.0; pure, no DOM, Node-tested): what the DRAWING commands do to a sheet once they
// have asked the person, and what AI control (the drawing_sheet tool) does without asking. The commands and the tool
// call the same functions inside the workspace's edit(), so a change is the same either way.
//
//   shopScale(text | number) -> { value, words } | null     a scale a duct plan is drawn at (SHOP_SCALES), or null
//   scaleWords(value)                                       its words: 1/4" = 1'-0"
//   checkBox(box, scale) -> { box } | { why }               a crop box in plan inches [x0, y0, x1, y1] (y up)
//   cropRecord(box, at) / cropOfBox(X, box) / cropOfWindow(X, a, b) -> { crop, ref2, at }    applyCrop(v, rec), clearCrop(v)
//   itemBoxes(items), hasDuct(boxes)(box), piecesIn(pieces, box), holdsDuct(box, pieces, boxes)
//   planViewRecord({...}), placePlanView(view, at, center), fitShopScale(whole, area), planAt(area)
//   applyPlanEdit(v, o), showHiddenLabels(v)                a duct plan's Edit View, Detail Level, labels
//   renumber(drawing, sheet, pieces, { all }), setPieceNumber(sheet, nos, id, value), numberTaken(nos, id, value)
//   numberChange(before, after, sheetId)                    which pieces a crop moves on or off a sheet's numbering
//   tableRecord(kind, o), addTable(sheet, t, at), constructionFromRows(job, rows, { fromSpec }), shopTableSize(t, ctx), freeSpot(area, size, rects)
//   deletionOf(sheet, ids, itemOf), applyDeletion(sheet, plan), attachedTo(sheet, viewIds), deleteSheetAt(drawing, i, cur)
//   addSheetTo(drawing, { name, title, dwgNo }), setTitleFields(drawing, sheet, fields)
//   page(list, offset, limit), problemRows(out, { sheetId, names, offset, limit }), rows for read (pieceRow, viewRow ...)
//   (0.92.0) sectionCut({ a, b, look, depth, letter }) -> { cut } | { why }   a duct section's cut from the AI's words;
//   lookWords(look) -> 'north' | ... | null; sectionEdit(v, o) a duct section's Edit View
//
// Frames: `*_paper` is paper inches from the sheet's top-left corner, y down; `*_plan` is building inches, y up (the
// takeoff's inches).
import { numberSheets, sheetBoxes, setSheetNumbers, sizeWords } from './shoppieces.js';
import { newSheet, did, formatScale, parseScale, dependents, scaleOf } from './model.js';
import { SHOP_SCALES, PLAN_MARGIN } from './shopstrips.js';
import { BACK_ALL } from './sheetbg.js';
import { detailOf } from './ductplan.js';
import { drawingArea, tableSize } from './render.js';
import { constructionRows, constructionTable, legendTable, pieceListTable, changesTableOf, hangerTable } from './shoptables.js';
import { CHANGES_TITLE } from './contractchanges.js';
import { sectionFrame, flipped, SECTION_DEPTH, SECTION_DEPTH_MIN, SECTION_DEPTH_MAX } from './ductsection.js';

const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : v);
const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v);
const pt = (p) => (Array.isArray(p) ? p.map(r2) : null);

// ───────────────────────────── scales ─────────────────────────────

/** The scales a duct plan is drawn at, in words. */
export const SHOP_SCALE_WORDS = SHOP_SCALES.map(([, words]) => words);

/** A scale the duct plans are drawn at (a number: paper inches per building inch, or words: 1/4" = 1'-0", 1:48): { value, words } or null. */
export function shopScale(v) {
  const s = typeof v === 'number' ? v : parseScale(v);
  if (!(s > 0)) return null;
  const hit = SHOP_SCALES.find(([x]) => Math.abs(x - s) < 1e-7);
  return hit ? { value: hit[0], words: hit[1] } : null;
}

/** A scale in words: a shop scale as it is written, any other architectural. */
export const scaleWords = (v) => SHOP_SCALES.find(([x]) => Math.abs(x - v) < 1e-7)?.[1] || formatScale(v, 'arch');

// ───────────────────────────── boxes and crops ─────────────────────────────

/**
 * A crop box [x0, y0, x1, y1] in plan inches (y up): four numbers, x1 over x0 and y1 over y0, at least `min` paper inches
 * either way at the scale (the mouse crop's own fifth of an inch). -> { box } or { why }
 */
export function checkBox(box, scale, min = 0.2) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every((x) => typeof x === 'number' && Number.isFinite(x))) return { why: 'box_plan: four numbers [x0, y0, x1, y1] in building inches, y up (the takeoff\'s inches; whole_plan in read shows the job\'s extent)' };
  const [x0, y0, x1, y1] = box;
  if (!(x1 > x0 && y1 > y0)) return { why: `box_plan [${box.join(', ')}] runs backwards: x1 must be over x0 and y1 over y0 (plan y points up, so y0 is the bottom edge)` };
  if ((x1 - x0) * scale < min || (y1 - y0) * scale < min) return { why: `box_plan is too small: at ${scaleWords(scale)} it is ${r3((x1 - x0) * scale)} x ${r3((y1 - y0) * scale)} in on the paper, and a crop needs at least ${min} in each way (more building inches)` };
  return { box: box.slice() };
}

/** The crop a window gives: the box (rounded to a hundredth), the point it keeps in the middle, where the view sits (paper). */
export function cropRecord(box, at) {
  const crop = box.map((x) => Math.round(x * 100) / 100);
  return { crop, ref2: [(crop[0] + crop[2]) / 2, (crop[1] + crop[3]) / 2], at: [at[0], at[1]] };
}

/** A crop from a window dragged on the paper (a, b: its corners, paper inches) over a view's transform X. */
export function cropOfWindow(X, a, b) {
  const p = X.U([Math.min(a[0], b[0]), Math.max(a[1], b[1])]), r = X.U([Math.max(a[0], b[0]), Math.min(a[1], b[1])]);
  return cropRecord([p[0], p[1], r[0], r[1]], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
}

/** A crop from a box in plan inches: the part of the plan stays where it is on the paper, the rest goes. X: the view's transform. */
export function cropOfBox(X, box) {
  return cropRecord(box, X.P([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]));
}

export function applyCrop(v, rec) {
  v.crop = rec.crop.slice();
  v.ref2 = rec.ref2.slice();
  v.at = rec.at.slice();
}

/** Show the Whole Takeoff: the crop, its middle and its match lines go. -> whether it was cropped */
export function clearCrop(v) {
  if (!v?.crop) return false;
  delete v.crop;
  delete v.ref2;
  delete v.match;
  return true;
}

/** A box per plan item (its lines' extent), for "does this area hold any duct". */
export function itemBoxes(items) {
  const out = [];
  for (const it of items) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const ln of it.lines) for (let k = 0; k + 1 < ln.pts.length; k += 2) { const x = ln.pts[k], y = ln.pts[k + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x0 <= x1) out.push([x0, y0, x1, y1]);
  }
  return out;
}
export const hasDuct = (boxes) => (b) => boxes.some((q) => q[2] >= b[0] && q[0] <= b[2] && q[3] >= b[1] && q[1] <= b[3]);

const inBox = (b, p) => !!b && !!p && p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
/** The shop pieces whose spot is in a box (plan inches). */
export const piecesIn = (pieces, box) => (pieces || []).filter((p) => inBox(box, p.at));
/** Whether a box holds some of the duct: a piece's spot in it, or a plan item's extent touching it. */
export const holdsDuct = (box, pieces, boxes = []) => piecesIn(pieces, box).length > 0 || hasDuct(boxes)(box);

// ───────────────────────────── duct plan views ─────────────────────────────

/** Where a duct plan sits in a drawing area: its middle, the label's room kept under it (paper inches). */
export const planAt = (area) => [area.x + area.w / 2, area.y + PLAN_MARGIN.side + (area.h - PLAN_MARGIN.side - PLAN_MARGIN.label) / 2];

/** The biggest of the shop scales at which the whole box fits a drawing area (else the smallest). */
export function fitShopScale(whole, area) {
  const list = SHOP_SCALES.map(([v]) => v).sort((a, b) => b - a);
  for (const s of list) if ((whole[2] - whole[0]) * s <= area.w - 2 * PLAN_MARGIN.side && (whole[3] - whole[1]) * s <= area.h - PLAN_MARGIN.side - PLAN_MARGIN.label) return s;
  return list[list.length - 1];
}

/** A sheet's drawing area (paper inches). */
export const areaOf = (dw, sheet) => drawingArea({ w: dw.w, h: dw.h, heading: (sheet?.heading ?? dw.heading) || '', titleBlock: dw.titleBlock });

/**
 * Duct Plan View's record (placed at [0, 0] until placePlanView): the scale given, else another plan's of the drawing,
 * else the biggest that fits the area. whole: what an uncropped plan shows (ViewEngine.planWhole); hasSheet: the takeoff
 * has a sheet to draw under it.
 */
export function planViewRecord({ dw, sheet, whole, hasSheet, scale = null, label = 'DUCTWORK PLAN' }) {
  const area = areaOf(dw, sheet);
  const other = dw.sheets.flatMap((s) => s.views).find((v) => v.type === 'plan');
  const sc = scale || other?.scale || fitShopScale(whole, area);
  return { id: did('v'), type: 'plan', scale: sc, at: [0, 0], label, showLabel: true, showScale: true, ...(hasSheet ? {} : { bg: 'none' }) };
}

/** Put a duct plan at a paper point, its middle on `center` (plan inches). */
export function placePlanView(view, at, center) {
  view.at = [at[0], at[1]];
  view.ref2 = center;
  return view;
}

/** Bring back every label of a duct plan a person hid (it keeps where they moved it). */
export function showHiddenLabels(v) {
  for (const [k, o] of Object.entries(v.plabels || {})) {
    if (!o?.hide) continue;
    const rest = { ...o };
    delete rest.hide;
    if (Object.keys(rest).length) v.plabels[k] = rest; else delete v.plabels[k];
  }
}

/**
 * Edit View's OK on a duct plan: o { detail ('coarse' | 'medium' | 'fine'), bg ('sheet' | 'back' | 'none'), groups (the
 * background's groups), matchLines (on / off), labels (on / off), unhide (show the hidden labels), scale (paper inches per
 * building inch), hangers ('off' | 'on' | 'lengths', 0.91.0) }; what o leaves out stays.
 */
export function applyPlanEdit(v, o) {
  if (o.detail !== undefined) { if (o.detail === 'medium') delete v.detailLevel; else v.detailLevel = o.detail; }
  // (0.91.0) its hangers: not shown (none), shown ('on'), shown with their rod lengths ('lengths')
  if (o.hangers !== undefined) { if (o.hangers === 'on' || o.hangers === 'lengths') v.hangers = o.hangers; else delete v.hangers; }
  if (o.bg !== undefined) { if (o.bg === 'sheet') delete v.bg; else v.bg = o.bg; }
  if (o.groups !== undefined) { if (o.groups.length === BACK_ALL.length) delete v.bgGroups; else v.bgGroups = o.groups.slice(); }
  if (o.matchLines !== undefined) { if (o.matchLines) delete v.matchOff; else v.matchOff = true; }
  if (o.labels !== undefined) { if (o.labels) delete v.labels; else v.labels = false; }
  if (o.unhide) showHiddenLabels(v);
  if (o.scale !== undefined) v.scale = o.scale;
}

// ───────────────────────────── piece numbers ─────────────────────────────

/**
 * Renumber Pieces: 1, 2, 3... in air-flow order again on this sheet or every sheet (`all`).
 * -> [{ sheet: id, count }] for the sheets numbered
 */
export function renumber(drawing, sheet, pieces, { all = false } = {}) {
  const fresh = numberSheets(pieces, sheetBoxes(drawing), {});
  const done = [];
  for (const sh of drawing.sheets) {
    if ((all || sh === sheet) && fresh[sh.id]) {
      setSheetNumbers(sh, fresh[sh.id], { fresh: true });
      done.push({ sheet: sh.id, count: Object.keys(fresh[sh.id]).length });
    }
  }
  return done;
}

/** A number typed for a piece: digits are a number, anything else stays words. */
export const numberValue = (text) => (/^\d+$/.test(String(text).trim()) ? Number(String(text).trim()) : String(text).trim());

/** The piece (other than `id`) that already has this number on the sheet (nos: { pieceId: number }), or null. */
export function numberTaken(nos, id, value) {
  return Object.entries(nos || {}).find(([k, n]) => k !== id && String(n) === String(value))?.[0] || null;
}

/** A piece's number on a sheet, kept with the others as they stand (nos: what the sheet shows now). */
export function setPieceNumber(sheet, nos, id, value) {
  setSheetNumbers(sheet, { ...nos, ...(sheet.pieceNos || {}), [id]: numberValue(value) });
}

/**
 * What a change to a sheet's plans did to which pieces it numbers: before / after are drawingNumbers() of the drawing
 * ({ [sheetId]: { [pieceId]: number } }). -> [{ sheet, joined: [ids], left: [ids] }] for the sheets that changed
 */
export function numberChange(before, after) {
  const out = [];
  for (const id of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    const a = before?.[id] || {}, b = after?.[id] || {};
    const joined = Object.keys(b).filter((k) => !(k in a)), left = Object.keys(a).filter((k) => !(k in b));
    if (joined.length || left.length) out.push({ sheet: id, joined, left });
  }
  return out;
}

// ───────────────────────────── tables ─────────────────────────────

export const TABLE_KINDS = ['construction', 'legend', 'pieces', 'changes', 'hangers'];
const TABLE_WORDS = { construction: 'construction table', legend: 'label legend', pieces: 'piece list', changes: 'changes table', hangers: 'hanger schedule' };
/** The words of a table's undo step. */
export const tableWords = (kind) => TABLE_WORDS[kind] || 'table';
/** The columns of a construction row that come from the job's specification only. */
export const SPEC_COLUMNS = ['rect', 'round', 'oval', 'test'];
const ROW_KEYS = ['system', 'pressure', 'seal', 'rect', 'round', 'oval', 'test'];

/**
 * The construction table's rows: the takeoff's systems with SMACNA's pressure and seal classes (no rows given), or rows
 * given [{ system, pressure, seal, rect, round, oval, test }]. Leakage classes and test pressure come from the job's
 * specification: rows that carry them need fromSpec. -> { rows } or { why }
 */
export function constructionFromRows(job, rows, { fromSpec = false } = {}) {
  if (rows === undefined || rows === null) return { rows: constructionRows(job) };
  if (!Array.isArray(rows) || !rows.length) return { why: 'rows: a list [{system, pressure, seal}] (a row a duct system), or leave rows out for the takeoff\'s systems with SMACNA\'s pressure classes' };
  const out = [];
  for (const [i, r] of rows.entries()) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return { why: `rows[${i}]: an object {system, pressure, seal}` };
    const row = {};
    for (const k of ROW_KEYS) {
      if (r[k] !== undefined && r[k] !== null && typeof r[k] !== 'string' && typeof r[k] !== 'number') return { why: `rows[${i}].${k}: text` };
      row[k] = String(r[k] ?? '').trim();
    }
    if (!row.system) return { why: `rows[${i}].system: the duct system's name (SUPPLY DUCTWORK)` };
    if (row.seal && !['A', 'B', 'C'].includes(row.seal)) return { why: `rows[${i}].seal: A, B or C (SMACNA's seal classes)` };
    const spec = SPEC_COLUMNS.filter((k) => row[k]);
    if (spec.length && !fromSpec) return { why: `rows[${i}] gives ${spec.join(', ')}: leakage classes and test pressure come only from the job's specification, which is the person's to read. Leave them blank (the person types them), or pass from_spec: true when the person gave you those values from the specification` };
    out.push(row);
  }
  return { rows: out };
}

/**
 * A new shop table of a kind (see TABLE_KINDS) with no place yet. o: { job, rows, fromSpec, title, note, perColumn }.
 * -> { table } or { why }
 */
export function tableRecord(kind, o = {}) {
  if (!TABLE_KINDS.includes(kind)) return { why: `kind: one of ${TABLE_KINDS.join(', ')}` };
  if (o.title !== undefined && typeof o.title !== 'string') return { why: 'title: text' };
  if (kind === 'construction') {
    const r = constructionFromRows(o.job || null, o.rows, { fromSpec: !!o.fromSpec });
    if (r.why) return r;
    // (0.90.0) a new table's note: the job's spec's leakage test note (Read Spec), unless one is given
    return { table: { id: did('t'), kind, title: o.title?.trim() || 'DUCT CONSTRUCTION AND LEAKAGE CLASSES', rows: r.rows, note: String(o.note ?? o.job?.spec?.duct?.note ?? '').trim(), at: null } };
  }
  if (o.rows !== undefined) return { why: `rows: only the construction table has rows of its own (the ${tableWords(kind)} is drawn from the drawing)` };
  const t = { id: did('t'), kind, title: o.title?.trim() || { legend: 'DUCT LABEL LEGEND', pieces: 'PIECE LIST', changes: CHANGES_TITLE, hangers: 'HANGER SCHEDULE' }[kind], at: null };
  if (kind === 'pieces' && o.perColumn !== undefined) {
    const n = Math.round(Number(o.perColumn));
    if (!(n >= 5 && n <= 200)) return { why: 'per_column: 5 to 200 (pieces in a column of the piece list)' };
    t.perColumn = n;
  }
  return { table: t };
}

/** Put a table on a sheet with its top-left corner at a paper point (the table placer's data part). */
export function addTable(sheet, t, at) {
  t.at = [at[0], at[1]];
  sheet.tables.push(t);
  return t;
}

/** A shop table's paper size as it will be drawn. ctx: { style (the drawing's), shop (the takeoff's pieces), nos (this sheet's numbers), changes: { read, rows } }. */
export function shopTableSize(t, { style = null, shop = null, nos = {}, changes = null, hangers = null } = {}) {
  if (t.kind === 'construction') return tableSize(constructionTable(t));
  if (t.kind === 'hangers') return tableSize(hangerTable(t, hangers?.schedule || null));
  if (t.kind === 'legend') return tableSize(legendTable(t, style?.labels));
  if (t.kind === 'changes') return tableSize(changesTableOf(t, changes?.rows || [], { read: changes?.read !== false }));
  return tableSize(pieceListTable(t, shop?.pieces || [], nos || {}));
}

/**
 * Where a table of `size` fits clear of the paper rectangles already there ([x0, y0, x1, y1] each): the first free spot
 * going down the right side of the area, then the columns to its left. -> { at: [x, y], free } (free false: nowhere clear,
 * the top right corner)
 */
export function freeSpot(area, size, occupied, { gap = 0.2, step = 0.5 } = {}) {
  const xMax = area.x + area.w - size.w - gap, yMax = area.y + area.h - size.h - gap;
  const hit = (x, y) => occupied.some((r) => x < r[2] && x + size.w > r[0] && y < r[3] && y + size.h > r[1]);
  for (let x = xMax; x >= area.x + gap - 1e-9; x -= step) {
    for (let y = area.y + gap; y <= yMax + 1e-9; y += step) if (!hit(x, y)) return { at: [r2(x), r2(y)], free: true };
  }
  return { at: [r2(Math.max(area.x + gap, xMax)), r2(area.y + gap)], free: false };
}

// ───────────────────────────── delete ─────────────────────────────

/**
 * What Delete does with picked ids on a sheet (sel: the ids; itemOf(id) -> { kind, obj, labelId } | null): the views that
 * depend on a picked view and go with it (deps), pinned drafting that stays (pins), the duct labels that are hidden
 * (hide) and the ids that go (ids, the pinned left out).
 */
export function deletionOf(sheet, sel, itemOf) {
  const picked = new Set(sel);
  const items = [...picked].map((id) => itemOf(id));
  const deps = new Set();
  for (const x of items) if (x?.kind === 'view') for (const d of dependents(sheet, x.obj.id)) if (!picked.has(d.id)) deps.add(d);
  const ids = new Set([...picked, ...[...deps].map((d) => d.id)]);
  const pins = (sheet.drafts || []).filter((d) => d.pinned && ids.has(d.id));
  for (const d of pins) ids.delete(d.id);
  return { deps: [...deps], pins, ids, hide: items.filter((x) => x?.kind === 'plabel') };
}

/** Do a deletionOf: the labels hidden, everything else with its ids (and what hangs on a view that goes) off the sheet. */
export function applyDeletion(s, { ids, hide }) {
  for (const x of hide) {
    if (!x.obj.plabels) x.obj.plabels = {};
    x.obj.plabels[x.labelId] = { ...(x.obj.plabels[x.labelId] || {}), hide: true };
  }
  const goneViews = new Set(s.views.filter((v) => ids.has(v.id)).map((v) => v.id));
  s.views = s.views.filter((v) => !goneViews.has(v.id));
  // --- 0.113.0 c115d --- a frame or datum hung on a dimension goes with it
  s.dims = s.dims.filter((d) => !ids.has(d.id) && !goneViews.has(d.view) && !(d.dim && ids.has(d.dim)));
  s.balloons = s.balloons.filter((b) => !ids.has(b.id) && !goneViews.has(b.view));
  s.notes = s.notes.filter((n) => !ids.has(n.id) && !(n.view && goneViews.has(n.view)));
  s.tables = s.tables.filter((t) => !ids.has(t.id));
  s.marks = (s.marks || []).filter((m) => !ids.has(m.id) && !(m.view && goneViews.has(m.view)));
  if (s.clouds) s.clouds = s.clouds.filter((c) => !ids.has(c.id) && !(c.view && goneViews.has(c.view)));
  if (s.drafts) s.drafts = s.drafts.filter((d) => !ids.has(d.id) && !(d.view && goneViews.has(d.view)));
}

/** What hangs on views (ids) that would go with them and is not itself in `ids`: [{ id, kind }] (dimensions, notes, drafting...). */
export function attachedTo(sheet, viewIds, ids = new Set()) {
  const out = [];
  const gone = new Set(viewIds);
  for (const [kind, list] of [['dimension', sheet.dims], ['balloon', sheet.balloons], ['note', sheet.notes], ['mark', sheet.marks || []], ['cloud', sheet.clouds || []], ['draft', sheet.drafts || []]]) {
    for (const x of list || []) if (x.view && gone.has(x.view) && !ids.has(x.id)) out.push({ id: x.id, kind });
  }
  return out;
}

/** Delete a sheet of a drawing (index i, the one shown is `cur`): -> the index of the one shown after. */
export function deleteSheetAt(drawing, i, cur) {
  drawing.sheets.splice(i, 1);
  return i < cur || cur >= drawing.sheets.length ? Math.max(0, cur - 1) : cur;
}

/** Whether a sheet has anything on it. */
export const sheetCount = (s) => ['views', 'dims', 'notes', 'balloons', 'tables', 'marks', 'clouds', 'drafts'].reduce((k, key) => k + (s[key]?.length || 0), 0);

// ───────────────────────────── sheets and titles ─────────────────────────────

/** A new sheet at the end of a drawing; name, title and drawing number as given. -> the sheet */
export function addSheetTo(drawing, { name = '', title = '', dwgNo = '' } = {}) {
  const s = newSheet(drawing.sheets.length + 1);
  if (name) s.name = name;
  if (title || dwgNo) s.title = { title, dwgNo };
  drawing.sheets.push(s);
  return s;
}

/** The title fields a tool sets (tool name -> the title block's key). Approvals, signatures and revisions are the person's. */
export const TITLE_FIELDS = { title: 'title', dwg_no: 'dwgNo', project: 'project', job_number: 'code', drawn: 'drawn', date: 'date' };
/** What the person keeps: the title strip's approvals, trades, revisions and notes. */
export const PERSON_FIELDS = ['approved', 'checked', 'trades', 'revisions', 'revision', 'rev', 'notes', 'signed_by'];
/**
 * (0.118.1 B9) The words refusing the person's title fields, one rule for every tool that writes a title block
 * (drawing_sheet set_title, drawing_layout title_block): keys -> the ones given that are the person's, and what the
 * tool sets instead (`sets`: its words for that). -> the refusal, or null.
 */
export function personFieldsRefusal(keys, sets) {
  const person = PERSON_FIELDS.filter((k) => keys.includes(k));
  if (!person.length) return null;
  return `${person.join(', ')}: the approvals, signatures, trades, revisions and notes of the title strip are the person's (Title Block in the DRAWING workspace). ${sets}`;
}

/** Where a title field lives: a shop drawing's drawing title and number are the sheet's, the job's fields the drawing's; else the sheet's when it has its own. */
function titleHome(dw, sh, key) {
  if (dw.shop) return key === 'title' || key === 'dwgNo' ? (sh.title ||= {}) : (dw.title ||= {});
  return sh.title ? sh.title : (dw.title ||= {});
}

/** Set title block fields (fields: { title, dwg_no, project, job_number, drawn, date } as text). -> the tool names that changed */
export function setTitleFields(dw, sh, fields) {
  const changed = [];
  for (const [name, key] of Object.entries(TITLE_FIELDS)) {
    if (fields[name] === undefined) continue;
    const text = String(fields[name]).split(/\r?\n/).map((x) => x.trim()).join('\n').trim();
    const home = titleHome(dw, sh, key);
    if ((home[key] ?? '') !== text) changed.push(name);
    home[key] = text;
    if (dw.shop && key !== 'title' && key !== 'dwgNo' && sh.title) delete sh.title[key];
  }
  return changed;
}

/** The title fields a sheet shows now, by the tool's names. */
export function titleOf(dw, sh) {
  const t = { ...(dw.title || {}), ...(sh.title || {}) };
  return { title: t.title || '', dwg_no: t.dwgNo || '', project: t.project || '', job_number: t.code || '', drawn: t.drawn ?? '', date: t.date || '' };
}

// ───────────────────────────── answers ─────────────────────────────

/** The sheet's lists are paged: offset and limit as numbers (limit 1 to max, default 25). */
export function pageArgs(offset, limit, max = 100) {
  const o = Math.round(Number(offset)), l = Math.round(Number(limit));
  return { offset: Number.isFinite(o) && o > 0 ? o : 0, limit: Number.isFinite(l) && l >= 1 ? Math.min(max, l) : 25 };
}

/** One page of a list: { items, total, next } (next: the offset for the page after, or null). */
export function page(list, offset, limit) {
  const items = list.slice(offset, offset + limit);
  return { items, total: list.length, next: offset + limit < list.length ? offset + limit : null };
}

const SEVERITY = { error: 'error', warn: 'warning', info: 'note' };

/**
 * The Shop Drawing Check's problems as the tool answers them: sheetId filters (a problem on no sheet is left out of a
 * sheet's list), names: Map(sheetId -> its name). -> { problems, total, counts, next_offset }
 */
export function problemRows(out, { sheetId = null, names = new Map(), offset = 0, limit = 25 } = {}) {
  const all = (out?.problems || []).filter((p) => !sheetId || p.sheet === sheetId);
  const counts = { error: 0, warning: 0, note: 0 };
  for (const p of all) counts[SEVERITY[p.sev] || 'error']++;
  const pg = page(all, offset, limit);
  return {
    total: pg.total, counts, next_offset: pg.next,
    problems: pg.items.map((p) => ({
      key: p.key, kind: p.kind, severity: SEVERITY[p.sev] || 'error', text: p.text, ...(p.sub ? { detail: p.sub } : {}),
      sheet: p.sheet ? (names.get(p.sheet) || p.sheet) : null, sheet_id: p.sheet || null, view: p.view || null,
      at_plan: p.at ? pt(p.at) : null, items: p.items || [], piece: p.piece || null, fix: p.fix ? { do: p.fix.do, label: p.fix.label } : null,
    })),
  };
}

/** A shop piece as read answers it (number: the sheet's, or null). */
export function pieceRow(p, number) {
  const size = p.size ? (p.sizeB && sizeWords(p.sizeB) !== sizeWords(p.size) ? `${sizeWords(p.size)} > ${sizeWords(p.sizeB)}` : sizeWords(p.size)) : '';
  return {
    id: p.id, run: p.run || null, kind: p.kind, ...(p.word ? { word: p.word } : {}), size, length_in: p.len != null ? r2(p.len) : null,
    top_in: p.top != null ? r2(p.top) : null, bottom_in: p.bottom != null ? r2(p.bottom) : null,
    number: number ?? null, made_in_shop: !!p.fab, at_plan: pt(p.at), mid: p.mid || null,
  };
}

// ───────────────────────────── duct sections (0.92.0) ─────────────────────────────

const COMPASS = [['north', [0, 1]], ['south', [0, -1]], ['east', [1, 0]], ['west', [-1, 0]]];
/** The way a section looks (a plan direction) in words: north, south, east or west when it is within 10 degrees of one. */
export function lookWords(look) {
  if (!Array.isArray(look)) return null;
  const hit = COMPASS.find(([, d]) => d[0] * look[0] + d[1] * look[1] > Math.cos((10 * Math.PI) / 180));
  return hit ? hit[0] : null;
}

/**
 * A duct section's cut from the AI's words: a and b the line's ends (plan inches, y up: a foot apart at least), look
 * the way it looks - "north" | "south" | "east" | "west" (across the line) or "left" | "right" of a to b - depth inches
 * past the cut (12 to 1200), letter. -> { cut: { a, b, toward, letter, depth } } or { why }
 */
export function sectionCut({ a, b, look = 'left', depth = SECTION_DEPTH, letter = 'A' } = {}) {
  const P = (p, w) => (Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'number' && Number.isFinite(x)) ? null : `${w}: [x, y] in building inches, y up (the takeoff's inches)`);
  const bad = P(a, 'a_plan') || P(b, 'b_plan');
  if (bad) return { why: bad };
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (L < 12) return { why: `a_plan and b_plan are ${r2(L)} in apart: a section line is a foot long at least` };
  const t = [dx / L, dy / L], left = [-t[1], t[0]];
  const ways = { left, right: [-left[0], -left[1]], ...Object.fromEntries(COMPASS) };
  if (!Object.hasOwn(ways, look)) return { why: 'look: "north", "south", "east" or "west" (the way the section looks, across its line), or "left" / "right" of a_plan to b_plan' };
  const d = ways[look];
  const across = d[0] * left[0] + d[1] * left[1];
  if (Math.abs(across) < 0.35) return { why: `look: "${look}" runs along the line (from a_plan it runs ${lookWords(t) || `toward [${r2(t[0])}, ${r2(t[1])}]`}): a section looks across its line - ${lookWords(left) || 'left'} or ${lookWords([-left[0], -left[1]]) || 'right'}` };
  if (!(typeof depth === 'number' && depth >= SECTION_DEPTH_MIN && depth <= SECTION_DEPTH_MAX)) return { why: `depth_in: how far past the cut line the section looks, ${SECTION_DEPTH_MIN} to ${SECTION_DEPTH_MAX} in (default ${SECTION_DEPTH})` };
  // the side it is looked from: across the line from the way it looks
  const s = across > 0 ? -1 : 1, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return { cut: { a: a.slice(), b: b.slice(), toward: [mid[0] + s * left[0] * L, mid[1] + s * left[1] * L], letter: String(letter), depth } };
}

/** A duct section's Edit View (o: { depth, flip, hangers, labels, letter, scale }): what Edit View and edit_view set. */
export function sectionEdit(v, o = {}) {
  if (!v?.cut) return v;
  if (o.flip) v.cut = flipped(v.cut);
  if (Number.isFinite(o.depth)) v.cut.depth = o.depth;
  if (o.hangers === true) delete v.hangers; else if (o.hangers === false) v.hangers = false;
  if (o.labels === true) delete v.labels; else if (o.labels === false) v.labels = false;
  if (o.scale > 0) v.scale = o.scale;
  if (typeof o.letter === 'string' && o.letter && o.letter !== v.cut.letter) {
    const old = v.cut.letter;
    if (typeof v.label === 'string') v.label = v.label.replace(new RegExp(`(^|[^A-Z])${old}(?=$|[^A-Z])`, 'g'), `$1${o.letter}`);
    v.cut.letter = o.letter;
  }
  return v;
}

/** A view as read answers it. data: its worked-out geometry (viewData), or undefined. */
export function viewRow(sheet, v, data) {
  const plan = v.type === 'plan';
  const sec = v.type === 'ductsection' && v.cut ? v.cut : null;
  const sc = (() => { try { return plan || sec ? v.scale : scaleOf(sheet, v); } catch { return v.scale; } })();
  const hidden = plan ? Object.values(v.plabels || {}).filter((o) => o?.hide).length : 0;
  return {
    id: v.id, label: v.label || '', type: v.type, scale: sc > 0 ? (plan || sec ? scaleWords(sc) : formatScale(sc, 'arch')) : '', scale_number: r6(sc),
    at_paper: pt(v.at),
    ...(plan ? {
      crop_plan: Array.isArray(v.crop) ? v.crop.map(r2) : null,
      shows_plan: Array.isArray(data?.bbox) ? data.bbox.map(r2) : null,
      whole_plan: Array.isArray(data?.whole) ? data.whole.map(r2) : null,
      background: v.bg === 'none' ? 'none' : v.bg === 'back' ? 'back' : 'sheet',
      detail: detailOf(v), labels_on: v.labels !== false, hidden_labels: hidden,
      ...(Array.isArray(v.match) && v.match.length ? { match_lines: { count: v.match.length, on: v.matchOff !== true } } : {}),
      hangers: v.hangers === 'on' || v.hangers === 'lengths' ? v.hangers : 'off',
    } : {}),
    // (0.92.0) a duct section: its cut on its plan, the way it looks, how far it looks, what it cuts
    ...(sec ? (() => {
      const F = sectionFrame(sec);
      return {
        section: {
          letter: sec.letter, plan_view: v.parent, a_plan: pt(sec.a), b_plan: pt(sec.b), looks: lookWords(F?.look), look_plan: F ? F.look.map(r3) : null,
          depth_in: Number.isFinite(sec.depth) ? sec.depth : SECTION_DEPTH, hangers: v.hangers === false ? 'off' : 'on', labels_on: v.labels !== false,
        },
        cuts: (data?.cuts || []).map((c) => ({ run: c.run, size: sizeWords(c.size), top_in: r2(c.top), bottom_in: r2(c.bottom), at_section_in: r2(c.mid) })),
        heights: data?.heights ? { ceiling_in: data.heights.ceiling == null ? null : r2(data.heights.ceiling), structure_in: r2(data.heights.structure) } : null,
      };
    })() : {}),
    error: data?.error || data?.bgError || null,
  };
}
const r6 = (v) => (Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : v);
