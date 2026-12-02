// Configurations (0.113.0): one design, many sizes. A configuration TABLE kept in the design (doc.data.configs) whose
// rows are configurations (named, "24x12", "30x14 16ga") and whose columns are what changes from one to the next:
//
//   param       a parameter's expression (user or model, number or text)          cell: '24 in'
//   suppress    a timeline step on or off                                          cell: true (computed) | false (suppressed)
//   visible     a body or a component shown or hidden   key 'body:<id>' | 'comp:<id>'   cell: true | false
//   appearance  a body's or a component's appearance    key 'body:<id>' | 'comp:<id>'   cell: appearance id | '' (none of its own)
//   material    a body's physical material              key 'body:<id>'            cell: material id | '' (none)
//   sheetRule   the sheet metal rule of the design's sheet metal steps (and new ones)    cell: rule id
//   joint       a joint's place: where a motion is driven to, its snap offset or angle (a parameter the joint owns)
//               key = the parameter's name, joint = the joint step's id               cell: '30 deg'
//   compConfig  the configuration of an inserted configured design                key = its component id    cell: row id
//
// Every row also has a part number and a description (the BOM and drawings read them; {Name} in either is the value of
// the parameter Name). One row is the Default (new rows start from it; an inserted design starts on it). The design
// itself always shows the ACTIVE row: switching writes that row's cells into the design (applyRow) and the model is
// rebuilt; the timeline is shared. A value changed outside the table while a row is active is found by drift() and
// written into the active row or into every row (the app asks which).
//
// Rules (table.rules, one line each) are checked when the active row changes:
//   W in 24..36                          the row must keep W inside the range
//   W >= H and Finish != 'Paint'         a test that must hold (and / or; == != < <= > >=)
//   if W > 24 then gauge = 20            drives cells: when the test holds the targets take the values (; or , between)
// A test that fails names the row and why; a driving rule writes its values into the row's cells (the table shows them).
//
// Pure (DOM-free, Node-tested). The app wraps every change in one undo step.
import { Doc } from './document.js';
import { evaluate } from '../core/expr.js';
import { textPieces, quoteText } from '../core/textexpr.js';
import { idPattern, CLIP_KIND } from './clipboard.js';
import { clone } from '../core/events.js';
import { renameTableParams } from './configNames.js';

export { renameTableParams };

export const ASPECTS = Object.freeze([
  { kind: 'param', label: 'Parameter', many: 'Parameters' },
  { kind: 'suppress', label: 'Suppress', many: 'Feature Suppression' },
  { kind: 'visible', label: 'Visibility', many: 'Visibility' },
  { kind: 'appearance', label: 'Appearance', many: 'Appearance' },
  { kind: 'material', label: 'Physical Material', many: 'Physical Material' },
  { kind: 'sheetRule', label: 'Sheet Metal Rule', many: 'Sheet Metal Rule' },
  { kind: 'joint', label: 'Joint', many: 'Joint Values' },
  { kind: 'compConfig', label: 'Configuration', many: 'Component Configurations' },
]);
export const ASPECT_KINDS = new Set(ASPECTS.map((a) => a.kind));
const BOOL_KINDS = new Set(['suppress', 'visible']);
export const MAX_ROWS = 500;
export const MAX_NAME = 80;

// ===================================================================== the table
export const hasConfigs = (data) => !!(data?.configs && Array.isArray(data.configs.rows) && data.configs.rows.length);
export const tableOf = (data) => (hasConfigs(data) ? data.configs : null);

function nextId(t, p) { t.seq = (t.seq || 0) + 1; return `${p}${t.seq}`; }

/** A new table: one row, the Default, holding nothing yet (columns are added with addColumn). */
export function newTable(name = 'Default') {
  const t = { seq: 0, columns: [], rows: [], rules: [], active: null, default: null };
  const r = { id: nextId(t, 'r'), name, partNumber: '', description: '', cells: {} };
  t.rows.push(r);
  t.active = r.id;
  t.default = r.id;
  return t;
}

export const rowById = (t, id) => t?.rows.find((r) => r.id === id) || null;
export const colById = (t, id) => t?.columns.find((c) => c.id === id) || null;
export const activeRow = (t) => rowById(t, t?.active) || t?.rows[0] || null;
export const defaultRow = (t) => rowById(t, t?.default) || t?.rows[0] || null;
const lc = (s) => String(s ?? '').trim().toLowerCase();

/** A row by its name (any case) or id. */
export function findRow(t, nameOrId) {
  if (!t) return null;
  const w = lc(nameOrId);
  return t.rows.find((r) => r.id === nameOrId) || t.rows.find((r) => lc(r.name) === w) || null;
}

/** Why a row name cannot be used (or null). */
export function rowNameProblem(t, name, self = null) {
  const n = String(name ?? '').trim();
  if (!n) return 'A configuration needs a name';
  if (n.length > MAX_NAME) return `A configuration name is at most ${MAX_NAME} characters`;
  if (t.rows.some((r) => r.id !== self && lc(r.name) === lc(n))) return `Another configuration is already named "${n}"`;
  return null;
}

/** A free name like "Default 2" or "24x12 (2)". */
export function freeRowName(t, base) {
  const b = String(base || 'Configuration').trim() || 'Configuration';
  if (!rowNameProblem(t, b)) return b;
  for (let k = 2; ; k++) { const n = `${b} (${k})`; if (!rowNameProblem(t, n)) return n; }
}

// ===================================================================== what the design has now
/** The sheet metal rule the design's sheet metal steps use now (the first step's own), else the design's active one. */
export function sheetRuleNow(data) {
  const f = (data.features || []).find((x) => typeof x.rule === 'string' && x.rule);
  return f ? f.rule : (data.activeSheetRule || '');
}

const target = (key) => { const s = String(key || ''); const k = s.indexOf(':'); return k < 0 ? ['body', s] : [s.slice(0, k), s.slice(k + 1)]; };

/** The value a column has in the design as it is now. */
export function currentValue(data, col) {
  const [tk, tid] = target(col.key);
  const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
  switch (col.kind) {
    case 'param': case 'joint': return own(data.params, col.key)?.expr ?? '';
    case 'suppress': return !(data.features || []).find((f) => f.id === col.key)?.suppressed;
    case 'visible': return (tk === 'comp' ? own(data.comps, tid)?.visible : own(data.bodies, tid)?.visible) !== false;
    case 'appearance': return (tk === 'comp' ? own(data.comps, tid)?.appearance : own(data.bodies, tid)?.appearance) ?? '';
    case 'material': return own(data.bodies, tid)?.material ?? '';
    case 'sheetRule': return sheetRuleNow(data);
    case 'compConfig': return own(data.comps, col.key)?.design?.table?.active ?? '';
    default: return '';
  }
}

/** Two cell values the same (expressions as typed, trimmed; booleans as booleans). */
export function sameValue(col, a, b) {
  if (BOOL_KINDS.has(col.kind)) return !!a === !!b;
  return String(a ?? '').trim() === String(b ?? '').trim();
}

/**
 * Write one value into the design's data. opts.appearanceRecord(id) -> a record to copy into the design when it has
 * none of that id yet; opts.ruleRecord(id) -> a library sheet metal rule to copy in.
 */
export function applyValue(data, col, v, opts = {}) {
  const [tk, tid] = target(col.key);
  switch (col.kind) {
    case 'param': case 'joint': {
      if (data.params && Object.hasOwn(data.params, col.key)) data.params[col.key].expr = String(v ?? '');
      return;
    }
    case 'suppress': {
      const f = (data.features || []).find((x) => x.id === col.key);
      if (!f) return;
      if (v) delete f.suppressed; else f.suppressed = true;
      return;
    }
    case 'visible': {
      if (tk === 'comp') { data.comps ||= {}; (data.comps[tid] ||= {}).visible = !!v; } else { data.bodies ||= {}; (data.bodies[tid] ||= { name: null, visible: true }).visible = !!v; }
      return;
    }
    case 'appearance': {
      const o = tk === 'comp' ? ((data.comps ||= {})[tid] ||= {}) : ((data.bodies ||= {})[tid] ||= { name: null, visible: true });
      if (v) {
        o.appearance = String(v);
        if (!data.appearances?.[v]) { const rec = opts.appearanceRecord?.(String(v)); if (rec) (data.appearances ||= {})[v] = clone(rec); }
      } else delete o.appearance;
      return;
    }
    case 'material': {
      const o = (data.bodies ||= {})[tid] ||= { name: null, visible: true };
      if (v) o.material = String(v); else delete o.material;
      return;
    }
    case 'sheetRule': {
      if (!v) return;
      data.activeSheetRule = String(v);
      for (const f of data.features || []) if (typeof f.rule === 'string') f.rule = String(v);
      if (!(data.sheetRules || []).some((r) => r.id === v)) { const r = opts.ruleRecord?.(String(v)); if (r) (data.sheetRules ||= []).push({ ...clone(r), source: 'design', from: r.id }); }
      return;
    }
    case 'compConfig': {
      const t = data.comps?.[col.key]?.design?.table;
      if (t && rowById(t, v)) applyRow(data, t, v, opts);
      return;
    }
    default:
  }
}

/** Make a row the active one: its cells written into the design. -> the columns it changed. */
export function applyRow(data, t, rowId, opts = {}) {
  const row = rowById(t, rowId);
  if (!row) throw new Error('No such configuration');
  const changed = [];
  for (const col of t.columns) {
    if (!Object.hasOwn(row.cells, col.id)) continue;
    const v = row.cells[col.id];
    if (!sameValue(col, currentValue(data, col), v)) changed.push(col.id);
    applyValue(data, col, v, opts);
  }
  t.active = row.id;
  return changed;
}

// ===================================================================== columns
/** Whether the column's thing is still in the design (a deleted step, parameter or body leaves its column empty). */
export function columnLive(data, col) {
  const [tk, tid] = target(col.key);
  switch (col.kind) {
    case 'param': case 'joint': return !!(data.params && Object.hasOwn(data.params, col.key));
    case 'suppress': return (data.features || []).some((f) => f.id === col.key);
    case 'visible': case 'appearance': case 'material': return tk === 'comp' ? !!data.comps?.[tid] || (data.features || []).some((f) => tid.startsWith(`${f.id}#`)) : true;
    case 'compConfig': return !!data.comps?.[col.key]?.design?.table;
    default: return true;
  }
}

/** A column's heading: names(kind, id) -> a body's or a component's name as shown (the app's), else the stored one. */
export function columnLabel(data, col, names = null) {
  const [tk, tid] = target(col.key);
  const compName = (id) => { const [fid, k] = String(id).split('#'); return (data.features || []).find((f) => f.id === fid)?.comps?.[Number(k) || 0]?.name; };
  const nm = (k, id) => names?.(k, id) || (k === 'comp' ? data.comps?.[id]?.name || data.comps?.[id]?.design?.name || compName(id) : data.bodies?.[id]?.name) || id;
  const feat = (id) => (data.features || []).find((f) => f.id === id)?.name || id;
  switch (col.kind) {
    case 'param': return col.key;
    case 'joint': return col.key;
    case 'suppress': return feat(col.key);
    case 'visible': return `${nm(tk, tid)} Visible`;
    case 'appearance': return `${nm(tk, tid)} Appearance`;
    case 'material': return `${nm('body', tid)} Material`;
    case 'sheetRule': return 'Sheet Metal Rule';
    case 'compConfig': return `${nm('comp', col.key)} Configuration`;
    default: return col.key;
  }
}

/** What kind a column is, in words for the heading's second line. */
export function columnKindLabel(data, col) {
  if (col.kind === 'param') {
    const p = data.params?.[col.key];
    if (!p) return 'Parameter';
    if (p.kind === 'text') return 'Text Parameter';
    return p.user ? 'User Parameter' : 'Model Parameter';
  }
  if (col.kind === 'joint') { const j = (data.features || []).find((f) => f.id === col.joint); return j ? `Joint ${j.name}` : 'Joint'; }
  return ASPECTS.find((a) => a.kind === col.kind)?.label || col.kind;
}

/** Add a column (every row takes the design's value now). Refused when the same thing is already a column. -> the column. */
export function addColumn(data, t, { kind, key = '', joint } = {}) {
  if (!ASPECT_KINDS.has(kind)) throw new Error(`"${kind}" is not something a configuration can change`);
  if (kind === 'sheetRule') key = 'rule';
  if (!key) throw new Error('Say what the column changes');
  const same = t.columns.find((c) => c.kind === kind && c.key === key) || ((kind === 'param' || kind === 'joint') && t.columns.find((c) => (c.kind === 'param' || c.kind === 'joint') && c.key === key));
  if (same) throw new Error(`${columnLabel(data, same)} is already a column`);
  const col = { id: nextId(t, 'c'), kind, key, ...(joint ? { joint } : {}) };
  if (!columnLive(data, col)) throw new Error(`${columnLabel(data, col)} is not in this design`);
  const v = currentValue(data, col);
  for (const r of t.rows) r.cells[col.id] = clone(v);
  t.columns.push(col);
  return col;
}

export function removeColumn(t, colId) {
  const k = t.columns.findIndex((c) => c.id === colId);
  if (k < 0) return false;
  t.columns.splice(k, 1);
  for (const r of t.rows) delete r.cells[colId];
  return true;
}

// ===================================================================== rows
/** Add a row: a copy of `copyOf` (default: the Default row), named `name` (default a free one). -> the row. */
export function addRow(t, { name, copyOf, partNumber, description } = {}) {
  if (t.rows.length >= MAX_ROWS) throw new Error(`A design keeps at most ${MAX_ROWS} configurations`);
  const from = (copyOf && findRow(t, copyOf)) || defaultRow(t);
  const n = name === undefined || name === null || name === '' ? freeRowName(t, from ? from.name : 'Configuration') : String(name).trim();
  const bad = rowNameProblem(t, n);
  if (bad) throw new Error(bad);
  const r = { id: nextId(t, 'r'), name: n, partNumber: partNumber ?? (from && copyOf ? from.partNumber : ''), description: description ?? (from && copyOf ? from.description : ''), cells: clone(from?.cells || {}) };
  t.rows.push(r);
  return r;
}

/** Delete a row: never the last one, the Default nor the active one (switch first). */
export function deleteRow(t, rowId) {
  const r = rowById(t, rowId);
  if (!r) throw new Error('No such configuration');
  if (t.rows.length === 1) throw new Error('The table keeps at least one configuration');
  if (r.id === t.default) throw new Error(`${r.name} is the Default configuration: make another the Default first`);
  if (r.id === t.active) throw new Error(`${r.name} is the active configuration: switch to another first`);
  t.rows.splice(t.rows.indexOf(r), 1);
  return true;
}

export function renameRow(t, rowId, name) {
  const r = rowById(t, rowId);
  if (!r) throw new Error('No such configuration');
  const bad = rowNameProblem(t, name, r.id);
  if (bad) throw new Error(bad);
  r.name = String(name).trim();
}

export function moveRow(t, rowId, to) {
  const k = t.rows.findIndex((r) => r.id === rowId);
  if (k < 0) return;
  const [r] = t.rows.splice(k, 1);
  t.rows.splice(Math.max(0, Math.min(to, t.rows.length)), 0, r);
}

// ===================================================================== cells
const ON = /^(on|yes|y|true|1|x|shown|show|visible|computed|unsuppressed|✓)$/i;
const OFF = /^(off|no|n|false|0|hidden|hide|suppressed|-|)$/i;

/**
 * A cell typed as text (the grid, a CSV, the AI) read as the column's value. lookups (the app's): appearance(text) ->
 * id | null, material(text) -> id | null, rule(text) -> id | null. Throws words when it cannot be read.
 */
export function parseCell(data, col, text, lookups = {}) {
  const s = typeof text === 'boolean' ? text : String(text ?? '').trim();
  if (BOOL_KINDS.has(col.kind)) {
    if (typeof s === 'boolean') return s;
    if (ON.test(s)) return true;
    if (OFF.test(s)) return false;
    throw new Error(`${columnLabel(data, col)}: "${s}" is On or Off`);
  }
  if (col.kind === 'param' || col.kind === 'joint') {
    if (!s) throw new Error(`${columnLabel(data, col)}: a value is needed`);
    return s;
  }
  if (col.kind === 'appearance' || col.kind === 'material') {
    if (!s || /^none$/i.test(s)) return '';
    const id = (col.kind === 'appearance' ? lookups.appearance : lookups.material)?.(s);
    if (id === null) throw new Error(`${columnLabel(data, col)}: no ${col.kind === 'appearance' ? 'appearance' : 'physical material'} is named "${s}"`);
    return id ?? s;
  }
  if (col.kind === 'sheetRule') {
    const r = (data.sheetRules || []).find((x) => x.id === s || lc(x.name) === lc(s));
    if (r) return r.id;
    const id = lookups.rule?.(s);
    if (!id) throw new Error(`Sheet Metal Rule: no rule is named "${s}"`);
    return id;
  }
  if (col.kind === 'compConfig') {
    const t = data.comps?.[col.key]?.design?.table;
    const r = findRow(t, s);
    if (!r) throw new Error(`${columnLabel(data, col)}: ${t ? `its configurations are ${t.rows.map((x) => x.name).join(', ')}` : 'the component has no configurations'}`);
    return r.id;
  }
  return s;
}

/** A cell as text (the grid's tooltip, the CSV, the AI). names: appearance(id) / material(id) / rule(id) -> its name. */
export function cellText(data, col, v, names = {}) {
  if (BOOL_KINDS.has(col.kind)) return v ? 'On' : 'Off';
  if (col.kind === 'appearance') return v ? names.appearance?.(v) || v : 'None';
  if (col.kind === 'material') return v ? names.material?.(v) || v : 'None';
  if (col.kind === 'sheetRule') return (data.sheetRules || []).find((r) => r.id === v)?.name || names.rule?.(v) || String(v ?? '');
  if (col.kind === 'compConfig') return rowById(data.comps?.[col.key]?.design?.table, v)?.name || '';
  return String(v ?? '');
}

/** Why a value cannot go in a cell (a parameter's expression that does not work out in the design), or null. */
export function cellProblem(doc, col, v) {
  if (col.kind !== 'param' && col.kind !== 'joint') return null;
  if (!doc.param(col.key)) return `${col.key} is no longer a parameter of this design`;
  const r = doc.tryParamExpr(col.key, String(v));
  return r.ok ? null : `${col.key} = ${v}: ${r.error}`;
}

/** Set one cell (checked first when a doc is given). */
export function setCell(t, rowId, colId, v) {
  const r = rowById(t, rowId), c = colById(t, colId);
  if (!r) throw new Error('No such configuration');
  if (!c) throw new Error('No such column');
  r.cells[c.id] = v;
}

// ===================================================================== edits made outside the table
/**
 * The table-driven values the design no longer agrees with its active row on (a parameter changed in Change
 * Parameters, a step suppressed in the timeline ...): [{table, comp (null = the design's own), col, label, cell, now}],
 * the design's own table first, then each inserted design's.
 */
export function drift(data, names = null) {
  const out = [];
  const one = (t, comp) => {
    const row = activeRow(t);
    if (!row) return;
    for (const col of t.columns) {
      if (!Object.hasOwn(row.cells, col.id) || !columnLive(data, col)) continue;
      const now = currentValue(data, col);
      if (!sameValue(col, now, row.cells[col.id])) out.push({ table: t, comp, col, label: columnLabel(data, col, names), cell: row.cells[col.id], now });
    }
  };
  if (hasConfigs(data)) one(data.configs, null);
  for (const [id, st] of Object.entries(data.comps || {})) if (st?.design?.table) one(st.design.table, id);
  return out;
}

/** Keep what drift() found: in the active row only ('row') or in every row ('all'). */
export function keepDrift(list, scope = 'row') {
  for (const d of list) {
    const rows = scope === 'all' ? d.table.rows : [activeRow(d.table)];
    for (const r of rows) if (r) r.cells[d.col.id] = clone(d.now);
  }
}

// ===================================================================== rules
const RULE_HELP = 'write a test such as W > 24, W in 24..36, Finish == \'Galv\', or if W > 24 then gauge = 20';

/** One rule line read: {drive: bool, cond: [[term]] (or of ands), sets: [{target, value}]}. Throws words. */
export function parseRule(text) {
  const s = String(text ?? '').trim();
  if (!s) throw new Error(`An empty rule: ${RULE_HELP}`);
  const m = /^if\s+(.+?)\s+then\s+(.+)$/i.exec(s);
  if (/^if\b/i.test(s) && !m) throw new Error(`"${s}": an if needs a then (if W > 24 then gauge = 20)`);
  const cond = parseCond(m ? m[1] : s, s);
  if (!m) return { drive: false, cond, sets: [] };
  const sets = m[2].split(/\s*[;,]\s*/).filter(Boolean).map((p) => {
    const a = /^(.+?)\s*=\s*(.+)$/.exec(p);
    if (!a || /[<>!]$/.test(a[1])) throw new Error(`"${s}": after then write what is set, such as gauge = 20`);
    return { target: unquote(a[1]), value: unquote(a[2]) };
  });
  if (!sets.length) throw new Error(`"${s}": after then write what is set, such as gauge = 20`);
  return { drive: true, cond, sets };
}

function unquote(x) {
  const t = String(x).trim();
  return /^(['"]).*\1$/.test(t) && t.length >= 2 ? t.slice(1, -1).replace(t[0] + t[0], t[0]) : t;
}

function parseCond(src, whole) {
  return String(src).split(/\s+or\s+/i).map((alt) => alt.split(/\s+and\s+/i).map((term) => {
    const t = term.trim();
    const r = /^(.+?)\s+(?:is\s+)?(not\s+)?in\s+(.+?)\s*\.\.\s*(.+)$/i.exec(t);
    if (r) return { lhs: r[1].trim(), not: !!r[2], lo: r[3].trim(), hi: r[4].trim() };
    const c = /^(.+?)\s*(>=|<=|==|!=|<>|=|>|<)\s*(.+)$/.exec(t);
    if (c) return { lhs: c[1].trim(), op: c[2] === '=' ? '==' : c[2] === '<>' ? '!=' : c[2], rhs: c[3].trim() };
    throw new Error(`"${whole}": ${RULE_HELP}`);
  }));
}

/** A side of a test worked out in the design: {text} or {value, dim, angle}. */
function sideValue(doc, src) {
  const s = String(src).trim();
  const pieces = /^['"]/.test(s) ? textPieces(s) : null;
  if (pieces) return { text: doc.evalExpr(s, 'text') };
  const p = /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? doc.param(s) : null;
  if (p?.kind === 'text') { const r = doc.evalParams().get(s); if (r?.error) throw new Error(`${s}: ${r.error}`); return { text: r.text }; }
  const vals = doc.evalParams();
  return evaluate(s, { params: (n) => { const v = vals.get(n); if (!v) return undefined; if (v.error) throw new Error(`"${n}" has an error`); if (v.text !== undefined) throw new Error(`"${n}" is text: compare it with quoted words ('Galv')`); return { value: v.value, dim: v.dim, angle: v.angle }; } });
}

const defaultFmt = (v) => (v.text !== undefined ? quoteText(v.text) : `${Math.round(v.value * 1e4) / 1e4}${v.dim ? ' in' : v.angle ? ' deg' : ''}`);

function testTerm(doc, term, fmt) {
  const a = sideValue(doc, term.lhs);
  if (term.lo !== undefined) {
    if (a.text !== undefined) throw new Error(`${term.lhs} is text: a range is for numbers`);
    // a bare number in a range reads in the left side's units (W in 24..36: inches)
    const as = (v) => (v.text === undefined && !v.dim && !v.angle ? { ...v, dim: a.dim, angle: a.angle } : v);
    const lo = as(sideValue(doc, term.lo)), hi = as(sideValue(doc, term.hi));
    const inside = a.value >= lo.value - 1e-9 && a.value <= hi.value + 1e-9;
    const ok = term.not ? !inside : inside;
    return { ok, why: `${term.lhs} is ${fmt(a)}, ${term.not ? '' : 'not '}in ${fmt(lo)}..${fmt(hi)}` };
  }
  const b = sideValue(doc, term.rhs);
  const tx = a.text !== undefined || b.text !== undefined;
  if (tx && (a.text === undefined || b.text === undefined)) throw new Error(`${term.lhs} ${term.op} ${term.rhs}: words are compared with words`);
  if (tx && !['==', '!='].includes(term.op)) throw new Error(`${term.lhs} ${term.op} ${term.rhs}: words are compared with == or !=`);
  const x = tx ? lc(a.text) : a.value, y = tx ? lc(b.text) : b.value;
  const eq = tx ? x === y : Math.abs(x - y) <= 1e-9;
  const ok = { '==': eq, '!=': !eq, '>': !eq && x > y, '>=': eq || x > y, '<': !eq && x < y, '<=': eq || x < y }[term.op];
  return { ok, why: `${term.lhs} is ${fmt(a)}, so ${term.lhs} ${term.op} ${term.rhs} is not true` };
}

function testCond(doc, cond, fmt) {
  let why = '';
  for (const alt of cond) {
    let all = true;
    for (const term of alt) { const r = testTerm(doc, term, fmt); if (!r.ok) { all = false; why ||= r.why; break; } }
    if (all) return { ok: true };
  }
  return { ok: false, why };
}

/** The column a rule's target names: a parameter's name or a column's heading (any case). */
export function columnFor(data, t, name, names = null) {
  const w = lc(name);
  return t.columns.find((c) => (c.kind === 'param' || c.kind === 'joint') && c.key === name)
    || t.columns.find((c) => lc(columnLabel(data, c, names)) === w)
    || t.columns.find((c) => (c.kind === 'param' || c.kind === 'joint') && lc(c.key) === w) || null;
}

/**
 * Run the rules on one row: the row's cells put into a copy of the design, the driving rules in order (each test sees
 * what the rules before it set; what they set is written into the row's cells), then every test. -> {failures:
 * [{rule (1-based), text, row (name), why}], driven: [{col, value}]}. The design's data is not changed.
 */
export function runRules(data, t, rowId, { names = null, fmt = defaultFmt, lookups = {}, opts = {} } = {}) {
  const row = rowById(t, rowId);
  if (!row) throw new Error('No such configuration');
  const failures = [], driven = [];
  if (!t.rules?.length) return { failures, driven };
  const work = new Doc(clone({ ...data, drawings: [] }));
  applyRow(work.data, clone(t), rowId, opts);
  work._paramCache = null;
  t.rules.forEach((rule, k) => {
    const text = typeof rule === 'string' ? rule : rule.text;
    let pr;
    try { pr = parseRule(text); } catch (e) { failures.push({ rule: k + 1, text, row: row.name, why: e.message }); return; }
    if (!pr.drive) return;
    try {
      const c = testCond(work, pr.cond, fmt);
      if (!c.ok) return;
      for (const s of pr.sets) {
        const col = columnFor(data, t, s.target, names);
        if (!col) throw new Error(`${s.target} is not a column of the table: add it first`);
        const v = parseCell(data, col, s.value, lookups);
        const bad = cellProblem(work, col, v);
        if (bad) throw new Error(bad);
        row.cells[col.id] = v;
        applyValue(work.data, col, v, opts);
        work._paramCache = null;
        driven.push({ col: col.id, value: v });
      }
    } catch (e) { failures.push({ rule: k + 1, text, row: row.name, why: e.message }); }
  });
  t.rules.forEach((rule, k) => {
    const text = typeof rule === 'string' ? rule : rule.text;
    let pr;
    try { pr = parseRule(text); } catch { return; }      // said above
    if (pr.drive) return;
    try {
      const c = testCond(work, pr.cond, fmt);
      if (!c.ok) failures.push({ rule: k + 1, text, row: row.name, why: c.why });
    } catch (e) { failures.push({ rule: k + 1, text, row: row.name, why: e.message }); }
  });
  return { failures, driven };
}

/** A failure in words: "Rule 2 (W in 24..36) fails on 40x14: W is 40 in, not in 24 in..36 in". */
export const failureWords = (f) => `Rule ${f.rule} (${f.text}) fails on ${f.row}: ${f.why}`;

/** Every row through its rules (driving rules fill their cells). -> the failures of all of them. */
export function checkAllRows(data, t, o = {}) {
  return t.rows.flatMap((r) => runRules(data, t, r.id, o).failures);
}

// ===================================================================== text in part numbers
/** {Name} in a part number or description: the parameter's value (words for a text one, a plain number else). */
export function expandText(doc, s) {
  return String(s ?? '').replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (m, n) => {
    const r = doc.evalParams().get(n);
    if (!r || r.error) return m;
    if (r.text !== undefined) return r.text;
    return Number.isFinite(r.value) ? String(Math.round(r.value * 1e4) / 1e4) : m;
  });
}

/**
 * {Name} in a row's part number or description worked out with that row's values (0.118: every row showed the active
 * configuration's): the row's cells put into a copy of the design. The design's data is not changed.
 */
export function rowText(doc, t, rowId, s, opts = {}) {
  const text = String(s ?? '');
  if (!/\{[A-Za-z_]/.test(text)) return text;
  if (t.active === rowId) return expandText(doc, text);
  const work = new Doc(clone({ ...doc.data, drawings: [] }));
  try { applyRow(work.data, clone(t), rowId, opts); } catch { return text; }
  work._paramCache = null;
  return expandText(work, text);
}

// ===================================================================== CSV and the clipboard
const csvCell = (v) => { const s = String(v ?? ''); return /[",\r\n\t]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** The table as CSV (or tab separated, for a spreadsheet's paste): Name, Part Number, Description, then the columns. */
export function tableToCSV(data, t, { names = null, cellNames = {}, sep = ',' } = {}) {
  const cols = t.columns.filter((c) => columnLive(data, c));
  const cell = sep === ',' ? csvCell : (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  const head = ['Name', 'Part Number', 'Description', ...cols.map((c) => columnLabel(data, c, names))];
  const lines = [head.map(cell).join(sep)];
  for (const r of t.rows) lines.push([r.name, r.partNumber || '', r.description || '', ...cols.map((c) => cellText(data, c, r.cells[c.id], cellNames))].map(cell).join(sep));
  return `${lines.join('\r\n')}\r\n`;
}

/** CSV or tab separated text into rows of cells (quotes as Excel writes them). */
export function parseDelimited(text) {
  const s = String(text ?? '').replace(/^﻿/, '');
  const first = s.split(/\r?\n/)[0] || '';
  const sep = first.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"' && cur === '') q = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

/**
 * Paste rows (CSV or a spreadsheet's tab separated copy, with the heading line): a row whose Name is in the table is
 * changed, any other is added (starting from the Default). Columns by their heading; Name is needed, Part Number and
 * Description are optional. -> {added: [names], changed: [names]}; throws words (nothing changed) on any problem.
 */
export function pasteRows(data, t, text, { names = null, lookups = {}, doc = null } = {}) {
  const rows = parseDelimited(text);
  if (rows.length < 2) throw new Error('Paste a heading line (Name, then the columns) and at least one row');
  const head = rows[0].map((x) => String(x).trim());
  const iName = head.findIndex((x) => lc(x) === 'name' || lc(x) === 'configuration');
  if (iName < 0) throw new Error('The first line needs a Name heading (the configuration names)');
  const iPn = head.findIndex((x) => lc(x) === 'part number');
  const iDesc = head.findIndex((x) => lc(x) === 'description');
  const map = [];
  const unknown = [];
  head.forEach((hd, k) => {
    if (k === iName || k === iPn || k === iDesc || !hd) return;
    const col = columnFor(data, t, hd, names);
    if (!col) unknown.push(hd); else map.push([k, col]);
  });
  if (unknown.length) throw new Error(`Not columns of the table: ${unknown.join(', ')} (add them first)`);
  const work = clone(t);
  const added = [], changed = [];
  const seen = new Set();
  for (const line of rows.slice(1)) {
    const name = String(line[iName] ?? '').trim();
    if (!name) throw new Error('A row has no name');
    if (seen.has(lc(name))) throw new Error(`${name} is in the paste twice`);
    seen.add(lc(name));
    let r = findRow(work, name);
    if (r) changed.push(r.name); else { r = addRow(work, { name }); added.push(r.name); }
    if (iPn >= 0) r.partNumber = String(line[iPn] ?? '').trim();
    if (iDesc >= 0) r.description = String(line[iDesc] ?? '').trim();
    for (const [k, col] of map) {
      if (line[k] === undefined) continue;
      const v = parseCell(data, col, line[k], lookups);
      const bad = doc ? cellProblem(doc, col, v) : null;
      if (bad) throw new Error(`${name}: ${bad}`);
      r.cells[col.id] = v;
    }
  }
  Object.assign(t, work);
  return { added, changed };
}

// ===================================================================== drawings
/** The table for a drawing (the drawing round draws it): headings and rows of words, the active row marked. */
export function drawingTable(data, t, { names = null, cellNames = {}, doc = null } = {}) {
  const cols = t.columns.filter((c) => columnLive(data, c));
  const ex = (s) => (doc ? expandText(doc, s) : String(s ?? ''));
  return {
    title: 'CONFIGURATIONS',
    columns: ['CONFIGURATION', 'PART NUMBER', 'DESCRIPTION', ...cols.map((c) => columnLabel(data, c, names).toUpperCase())],
    rows: t.rows.map((r) => [r.name, ex(r.partNumber), ex(r.description), ...cols.map((c) => cellText(data, c, r.cells[c.id], cellNames))]),
    active: t.rows.findIndex((r) => r.id === t.active),
    default: t.rows.findIndex((r) => r.id === t.default),
  };
}

// ===================================================================== export file names
/** A file name from the design's and the row's names (no characters a Windows file name cannot hold). */
export function exportName(design, row, ext, extra = '') {
  const clean = (s) => String(s ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  const base = [clean(design), clean(row), clean(extra)].filter(Boolean).join(' ') || 'Configuration';
  return `${base}.${ext}`;
}

// ===================================================================== inserting a configured design
/**
 * A whole design as a clip for pasteClip (src/doc/clipboard.js): every step up to its marker (suppressed ones too, so
 * another configuration can turn them on), every parameter, file, rule, appearance and the bodies' and components'
 * state. rowId: the configuration to put in first (its cells written into the copy).
 */
export function designClip(srcData, srcAssets = new Map(), { rowId = null, name = '' } = {}) {
  const data = clone(srcData);
  if (rowId && hasConfigs(data)) applyRow(data, data.configs, rowId);
  const steps = data.features.slice(0, data.marker ?? data.features.length);
  if (!steps.length) throw new Error(`${name || data.name || 'That design'} has nothing in its timeline to insert`);
  const assets = {};
  const get = (k) => (srcAssets instanceof Map ? srcAssets.get(k) : srcAssets?.[k]);
  for (const f of steps) if (f.asset && get(f.asset) !== undefined) assets[f.asset] = get(f.asset);
  return {
    kind: CLIP_KIND,
    from: name || data.name || '',
    steps, params: data.params || {}, assets, rules: Array.isArray(data.sheetRules) ? data.sheetRules : [],
    appearances: data.appearances || {}, bodies: data.bodies || {}, comps: data.comps || {}, flat: data.flatPatterns || {},
    sketchVis: data.sketchVis || {}, planeVis: data.planeVis || {},
    keepBodies: Object.keys(data.bodies || {}), keepComps: Object.keys(data.comps || {}), viaCopies: [],
    pickBodies: [], pickComps: [], names: { bodies: [], comps: [] },
  };
}

/** The source design's table in the names the paste gave (step / body / component ids by fids, parameters by pmap). */
export function translateTable(t, fids, pmap) {
  const re = idPattern(fids.keys());
  const out = re ? JSON.parse(JSON.stringify(t).replace(re, (m) => fids.get(m))) : clone(t);
  out.columns = out.columns.filter((c) => (c.kind === 'param' || c.kind === 'joint' ? pmap.has(c.key) : true));
  renameTableParams(out, pmap);
  return out;
}
