// Export templates of your own (0.35.0: a template creator for users to make their own custom
// templates and save them to use in the future): the takeoff CSV laid out the way your estimate sheet wants it -
// your own lines at the top ([Job Name], [Estimator], [Date] asked for or filled in), the sections you want in the
// order you want, each with the columns you pick, named your way. Pure (no DOM).
//
// A layout (an export template's data, kind 'takeoff', src/io/templates.js):
//   { title: ['[Job Name] TAKEOFF', 'Estimator: [Estimator]'], fileName: '[Job Name] takeoff',
//     sections: [{ key, on, title, columns: [{ key, label, on }] }] }
// Section keys: sheets, schedules (every schedule read, as read), and a plan view's devices, totals, runs, bySize,
// fittings, vavs, rooms (repeated for each plan view), notes.
import { takeoffTables, csvRow, PLAN_SECTIONS } from './exports.js';
import { fieldsOf, fillFields, autoValue } from '../../io/templates.js';

/** Every section a layout can have, with its columns (key, the standard header) and the name the standard CSV gives it. */
export const SECTIONS = [
  { key: 'sheets', title: 'SHEETS', columns: [['page', 'Page'], ['sheet', 'Sheet'], ['title', 'Title'], ['kind', 'Kind'], ['text', 'Text']] },
  { key: 'schedules', title: 'SCHEDULES', columns: [] },
  { key: 'devices', title: 'AIR DEVICES', plan: true, columns: [['tag', 'Tag'], ['type', 'Type'], ['sys', 'Service'], ['cfm', 'CFM'], ['room', 'Room'], ['vav', 'VAV'], ['status', 'Status'], ['note', 'Note']] },
  { key: 'totals', title: 'AIR DEVICE TOTALS', plan: true, columns: [['type', 'Type'], ['cfm', 'CFM'], ['count', 'Count']] },
  { key: 'runs', title: 'DUCT RUNS', plan: true, columns: [['id', 'Run'], ['sys', 'System'], ['size', 'Size'], ['length', 'Length (ft)'], ['from', 'From'], ['to', 'To'], ['status', 'Status']] },
  { key: 'bySize', title: 'DUCT BY SIZE', plan: true, columns: [['size', 'Size'], ['length', 'Length (ft)']] },
  { key: 'fittings', title: 'FITTINGS (AS DRAWN)', plan: true, columns: [['kind', 'Kind'], ['count', 'Count']] },
  { key: 'vavs', title: 'VAV BOXES', plan: true, columns: [['tag', 'Tag'], ['cfm', 'Max CFM'], ['inlet', 'Inlet']] },
  { key: 'rooms', title: 'ROOMS', plan: true, columns: [['number', 'Number'], ['name', 'Name']] },
  { key: 'notes', title: 'NOTES', columns: [] },
];
const BY_KEY = Object.fromEntries(SECTIONS.map((s) => [s.key, s]));
export const SECTION_NAMES = { sheets: 'Sheets in the set', schedules: 'Schedules (as read)', devices: 'Air devices', totals: 'Air device totals', runs: 'Duct runs', bySize: 'Duct by size', fittings: 'Fittings', vavs: 'VAV boxes', rooms: 'Rooms', notes: 'Notes' };

/** A layout with every section and column on, in the standard order (where the creator starts). */
export function standardLayout() {
  return {
    title: ['[Job Name] TAKEOFF', 'Date: [Date]'],
    fileName: '[Job Name] takeoff',
    sections: SECTIONS.map((s) => ({ key: s.key, on: true, title: s.title, columns: s.columns.map(([key, label]) => ({ key, label, on: true })) })),
  };
}

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

/** A layout cleaned (unknown sections and columns dropped, missing ones added switched off at the end), or null. */
export function checkLayout(l) {
  if (!l || typeof l !== 'object' || !Array.isArray(l.sections)) return null;
  const seen = new Set();
  const sections = [];
  for (const s of l.sections) {
    const def = BY_KEY[s?.key];
    if (!def || seen.has(def.key)) continue;
    seen.add(def.key);
    const cseen = new Set();
    const columns = [];
    for (const c of Array.isArray(s.columns) ? s.columns : []) {
      const cd = def.columns.find(([k]) => k === c?.key);
      if (!cd || cseen.has(cd[0])) continue;
      cseen.add(cd[0]);
      columns.push({ key: cd[0], label: str(c.label, 60) || cd[1], on: c.on !== false });
    }
    for (const [key, label] of def.columns) if (!cseen.has(key)) columns.push({ key, label, on: false });
    sections.push({ key: def.key, on: s.on !== false, title: str(s.title, 80) || def.title, columns });
  }
  for (const def of SECTIONS) if (!seen.has(def.key)) sections.push({ key: def.key, on: false, title: def.title, columns: def.columns.map(([key, label]) => ({ key, label, on: false })) });
  return {
    title: (Array.isArray(l.title) ? l.title : []).map((t) => str(t, 200)).slice(0, 12),
    fileName: str(l.fileName, 120),
    sections,
  };
}

/** The fill-ins a layout asks for: [Field] marks in its top lines, section names and file name, each once. */
export function layoutFields(l) {
  const out = [];
  const add = (t) => { for (const f of fieldsOf(t)) if (!out.includes(f)) out.push(f); };
  for (const t of l?.title || []) add(t);
  for (const s of l?.sections || []) if (s.on) add(s.title);
  add(l?.fileName);
  return out;
}

/** What a fill-in starts with: [Job Name] / [Job] / [Set] the set's name, [Date] today... */
export function fieldStart(field, { set = '' } = {}) {
  if (/^(job( name)?|set|project)$/i.test(field)) return String(set).replace(/\.pdf$/i, '');
  return autoValue(field);
}

/** The file name a layout gives the CSV (its fileName with the fill-ins, else "<set> takeoff"), with .csv. */
export function layoutFileName(l, values = {}, set = '') {
  const stem = String(fillFields(l?.fileName || '', values) || `${String(set).replace(/\.pdf$/i, '')} takeoff`).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'takeoff';
  return /\.csv$/i.test(stem) ? stem : `${stem}.csv`;
}

/**
 * The takeoff CSV in a layout of your own: the top lines, then each section switched on, in the layout's order -
 * its name, its columns' headers, its rows (a plan view's sections under the plan view's name, for each one).
 */
export function layoutCsv(result, layout, values = {}, opts = {}) {
  const l = checkLayout(layout);
  if (!l) throw new Error('This export template is damaged');
  const T = takeoffTables(result, opts);
  const fill = (t) => fillFields(t, values);
  const L = [];
  const lines = l.title.map(fill).filter((t) => t.trim());
  for (const t of lines) L.push(csvRow([t]));
  const block = (title, cols, rows) => {
    if (L.length) L.push('');
    L.push(csvRow([title]));
    L.push(csvRow(cols.map((c) => c.label)));
    for (const r of rows) L.push(csvRow(cols.map((c) => r[c.key] ?? '')));
  };
  const on = (s) => s.columns.filter((c) => c.on);
  const plan = l.sections.filter((s) => s.on && BY_KEY[s.key].plan);
  let planDone = false;
  for (const s of l.sections) {
    if (!s.on) continue;
    if (s.key === 'sheets') { if (on(s).length) block(fill(s.title), on(s), T.sheets.rows); continue; }
    if (s.key === 'schedules') { for (const sc of T.schedules) block(`${sc.title} (${sc.sheet})`, sc.columns, sc.rows); continue; }
    if (s.key === 'notes') {
      if (!T.notes.length) continue;
      if (L.length) L.push('');
      L.push(csvRow([fill(s.title)]));
      for (const n of T.notes) L.push(csvRow([n]));
      continue;
    }
    // a plan view's sections: written together where the first of them is, for each plan view
    if (planDone) continue;
    planDone = true;
    for (const p of T.plans) {
      if (L.length) L.push('');
      L.push(csvRow([p.title]));
      for (const ps of plan) {
        const cols = on(ps);
        if (!cols.length) continue;
        const S = p.sections[ps.key];
        L.push('');
        L.push(csvRow([fill(ps.title)]));
        L.push(csvRow(cols.map((c) => c.label)));
        for (const r of S.rows) L.push(csvRow(cols.map((c) => r[c.key] ?? '')));
      }
    }
  }
  return L.join('\r\n') + '\r\n';
}

export { PLAN_SECTIONS };
