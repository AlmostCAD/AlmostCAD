// AI control for AlmostTakeoff (0.87.0): what the tool `almosttakeoff` answers when it looks - the sheet index, the lists, the plan views, the
// rows, one row, the work list and the set's notes - as small plain objects. Pure (no DOM): the review screen's model in,
// answers out, so Node tests them on the made-up sets in test/fixtures/jdtakeoff.
//
// Answers are small (the AI's context is its scarce thing): paged (limit 25, at most 100), a cell is cut at 80
// characters, a row brief holds the columns the list shows, and every item carries its id and its state.
import { effective, countOf, isGlyphRow, sheetChoices, aiCount } from './model.js';

export const PAGE_DEFAULT = 25;
export const PAGE_MAX = 100;
const CELL_MAX = 80;

/** "M-101", "m101" and "M 101" are the same sheet. */
export const sheetKey = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const cut = (v, n = CELL_MAX) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const int = (v, d, lo, hi) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** One page of `items`: { total, offset, count, next_offset (null at the end), items }. */
export function paged(items, { offset = 0, limit = PAGE_DEFAULT } = {}) {
  const o = int(offset, 0, 0, Number.MAX_SAFE_INTEGER), n = int(limit, PAGE_DEFAULT, 1, PAGE_MAX);
  const slice = items.slice(o, o + n);
  return { total: items.length, offset: o, count: slice.length, next_offset: o + n < items.length ? o + n : null, items: slice };
}

/** A list by its id or its label (any case). */
export function findList(model, ref) {
  const t = String(ref ?? '').trim();
  if (!t) return null;
  return model.listOf.get(t) || model.lists.find((l) => l.label.toLowerCase() === t.toLowerCase() || l.title.toLowerCase() === t.toLowerCase()) || null;
}

/** A sheet by the number the index shows ("M-101") or its page number. -> sheet | null */
export function findSheet(model, { sheet, page } = {}) {
  if (Number.isInteger(page)) return model.sheets.find((s) => s.n === page) || null;
  const k = sheetKey(sheet);
  return k ? model.sheets.find((s) => sheetKey(s.number) === k) || null : null;
}

const stateOf = (row, review) => {
  const e = effective(row, review);
  const it = e.it;
  return { e, status: e.status, by: it?.by === 'ai' ? 'ai' : undefined, ai_values: it?.ai && it.s !== 'accepted' ? true : undefined };
};

/** A row in a list: its id, label, state and the columns the list shows (full: every cell). */
export function rowBrief(row, list, review, { full = false } = {}) {
  const { e, status, by, ai_values } = stateOf(row, review);
  const keys = full ? Object.keys(e.cells) : (list?.columns || []).map((c) => c.key);
  const cells = {};
  for (const k of keys) { const v = cut(e.cells[k]); if (v !== '') cells[k] = v; }
  const out = { id: row.id, label: cut(row.label), status, cells };
  if (by) out.by = by;
  if (ai_values) out.ai_values = true;
  if (row.sheet) out.sheet = row.sheet;
  if (status === 'check' && e.why?.length) out.why = e.why.slice(0, 3).map((w) => cut(w, 140));
  return out;
}

/** The sheet index. */
export function sheetsAnswer(model, { sheet, offset, limit } = {}) {
  let rows = model.sheets;
  if (sheet !== undefined && sheet !== null && sheet !== '') {
    const s = findSheet(model, { sheet });
    if (!s) return { error: `There is no sheet "${sheet}". sheets lists them (no sheet = all).` };
    rows = [s];
  }
  const p = paged(rows.map((s) => ({
    page: s.n, number: s.number, title: cut(s.title, 60), kind: s.kindWord, taken: !!s.read,
    text: s.chars.total ? `${s.chars.read} of ${s.chars.total} characters read` : 'no text',
    lists: model.lists.filter((l) => l.rows.some((r) => r.page === s.n)).map((l) => l.id),
  })), { offset, limit });
  return { sheets: p.items, total: p.total, offset: p.offset, next_offset: p.next_offset };
}

/** Every list with its row, to-check and AI counts. */
export function listsAnswer(model, review) {
  return {
    lists: model.lists.map((l) => {
      const c = countOf(l.rows, review);
      const o = { id: l.id, label: cut(l.label, 60), group: l.group, rows: l.rows.length, check: c.check };
      const n = aiCount(l.rows, review);
      if (n) o.by_ai = n;
      if (l.group === 'schedules') o.sheet = l.sheets[0];
      else if (l.sheets?.length) o.sheets = l.sheets.slice(0, 8);
      if (l.id === 'glyphs' || l.id === 'library') o.note = 'characters are learned by the person, not by AI';
      return o;
    }),
  };
}

/** The plan views read, each with its sheet takeoff group (what send takes). */
export function plansAnswer(result, model, review, designs) {
  const groups = sheetChoices(result, designs);
  const groupOf = new Map();
  for (const g of groups) for (const pi of g.plans) groupOf.set(pi, g.i);
  return {
    plans: result.plans.map((p, i) => ({
      plan: i, sheet: p.sheet, page: p.page, title: cut(p.view?.title, 60), scale: p.view?.scaleRead || p.view?.scale || '',
      group: groupOf.get(i), devices: (p.devices || []).length, runs: (p.runs || []).length,
    })),
    groups: groups.map((g) => ({ group: g.i, sheet: g.sheet, label: cut(g.label, 100), devices: g.devices, runs: g.runs })),
  };
}

const rowFilter = (model, review, { list, sheet, plan, status }) => {
  const l = list ? findList(model, list) : null;
  if (list && !l) return { error: `There is no list "${list}". lists gives the ids.` };
  const key = sheet ? sheetKey(sheet) : '';
  if (key && !model.sheets.some((s) => sheetKey(s.number) === key)) return { error: `There is no sheet "${sheet}". sheets lists them.` };
  const ok = (r) => (!key || sheetKey(r.sheet) === key || (r.sheet && sheetKey(r.sheet).startsWith(key))) && (!Number.isInteger(plan) || r.plan === plan) && (!status || effective(r, review).status === status);
  return { l, ok };
};

/** A list's rows, filtered and paged. */
export function rowsAnswer(model, review, p = {}) {
  if (!p.list) return { error: 'rows needs list: a list id from lists (for example devices, runs, or s0 for the first schedule).' };
  const f = rowFilter(model, review, p);
  if (f.error) return f;
  const rows = f.l.rows.filter(f.ok);
  const pg = paged(rows, { offset: p.offset, limit: p.limit });
  return { list: f.l.id, rows: pg.items.map((r) => rowBrief(r, f.l, review, { full: !!p.full })), total: pg.total, offset: pg.offset, next_offset: pg.next_offset };
}

/** One row in full: every cell, what was read, what can be changed. */
export function rowAnswer(model, review, id) {
  const row = model.byId.get(String(id ?? ''));
  if (!row) return { error: `There is no item "${id}". rows and to_check give ids (they change when the set is read again).` };
  const list = model.listOf.get(row.list);
  const { e, status, by, ai_values } = stateOf(row, review);
  const was = {};
  for (const [k, v] of Object.entries(e.cells)) if (e.it?.cells && k in e.it.cells && String(row.cells[k] ?? '') !== String(v)) was[k] = cut(row.cells[k]);
  const cells = {};
  for (const [k, v] of Object.entries(e.cells)) { const t = cut(v, 200); if (t !== '') cells[k] = t; }
  const glyph = isGlyphRow(row) || row.list === 'changes';
  const out = {
    id: row.id, list: row.list, label: cut(row.label), status, sheet: row.sheet || undefined, page: row.page ?? undefined, cells,
    editable: glyph ? [] : row.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, ...(f.hint ? { hint: cut(f.hint, 100) } : {}) })),
    where: row.where ? cut(row.where, 100) : undefined,
  };
  if (Object.keys(was).length) out.read_as = was;
  if (by) out.by = by;
  if (ai_values) out.ai_values = true;
  if (status === 'check') out.why = (e.why || []).slice(0, 6).map((w) => cut(w, 200));
  if (list?.group === 'plans' && row.line) out.run_points = row.line.length;
  if (glyph) out.note = row.list === 'changes' ? 'a change since the earlier set: the person decides' : 'a character is learned by the person, not by AI';
  return out;
}

/** The rows still to check, in the order the screen lists them: the work list. */
export function toCheckAnswer(model, review, p = {}) {
  const f = rowFilter(model, review, { ...p, status: 'check' });
  if (f.error) return f;
  const rows = [];
  for (const l of f.l ? [f.l] : model.lists) for (const r of l.rows) if (f.ok(r)) rows.push([l, r]);
  const pg = paged(rows, { offset: p.offset, limit: p.limit });
  return {
    to_check: pg.items.map(([l, r]) => ({ ...rowBrief(r, l, review), list: l.id, ...(isGlyphRow(r) || l.id === 'changes' ? { person_only: true } : {}) })),
    total: pg.total, offset: pg.offset, next_offset: pg.next_offset,
  };
}

/** The set's notes (the engine's flags) and the totals. */
export function flagsAnswer(result, model, review) {
  const flags = (result.flags || []).map((t) => cut(t, 300));
  const c = model.lists.reduce((a, l) => { const k = countOf(l.rows, review); return { total: a.total + k.total, check: a.check + k.check }; }, { total: 0, check: 0 });
  return { flags: flags.slice(0, 40), flags_total: flags.length, rows: c.total, to_check: c.check, sheets: model.sheets.length, schedules: result.schedules.length, plan_views: result.plans.length };
}
