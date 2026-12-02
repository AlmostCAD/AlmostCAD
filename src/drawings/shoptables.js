// A shop drawing's tables (0.66.0, the third update of the shop drawing round; pure, Node-tested): the duct
// construction and leakage table his shop's sheets carry (each duct system's pressure class, seal class, leakage
// classes and test pressure, then the specification's test note), the legend of the duct labels' words, and the piece
// list of a sheet (its numbered pieces). Each is a sheet table (sheet.tables[]) with a `kind`; render.js tableLayout
// draws them all (a group header over several columns, a note under the frame, a piece number's ring in a cell).
//
//   constructionRows(job) -> [{ system, pressure, seal, rect, round, oval, test }]   a row a duct system of the takeoff
//   constructionTable(sheetTable) -> { title, columns, groups, rows, note, rowH, size }
//   legendTable(sheetTable, style) -> { title, columns, rows, rowH, size }           the words the labels write
//   pieceListTable(sheetTable, pieces, numbers) -> { title, columns, rows, rowH, size }  a sheet's numbered pieces
//   changesTableOf(sheetTable, rows, { read }) -> { title, columns, rows, rowH, size }  (0.76.0) the changes from the
//     contract drawings (contractchanges.js changesTable() rows)
//   sealClassFor(pressure, { upstreamOfBoxes }) -> 'A' | 'B' | 'C' | ''              SMACNA Table 1-1
//   PRESSURE_CLASSES: the seven SMACNA classes (in. wg) with their sign
//
// Pressure classes when the design names none are SMACNA's (HVAC Duct Construction Standards, 4th ed., S1.4 and
// section 1.4.1): 2 in. wg for duct between the supply fan and the VAV boxes, 1 in. wg for all other duct. The seal
// class follows SMACNA Table 1-1 (A for 4 in. wg and up, B for 3, C for 2, and C for 1/2 and 1 in. wg duct upstream of
// VAV boxes; none required otherwise). Leakage classes and test pressures come from the job's specification only: they
// stay empty until a person types them (SMACNA: testing duct of 3 in. wg and lower is not recommended; the designer
// names what is tested).
import { sizeWords, inchWords } from './shoppieces.js';
import { LABEL_STYLE } from './ductlabels.js';

/** The seven SMACNA pressure classes (in. wg). */
export const PRESSURE_CLASSES = [0.5, 1, 2, 3, 4, 6, 10];

const SYS_ROWS = {
  OA: { system: 'OUTSIDE AIR DUCTWORK', sign: -1 },
  RA: { system: 'RETURN DUCTWORK', sign: -1 },
  EA: { system: 'EXHAUST DUCTWORK', sign: -1 },
  TA: { system: 'TRANSFER AIR DUCTWORK', sign: 1 },
};
const ORDER = ['OA', 'SA', 'RA', 'EA', 'TA'];

/** A pressure class as written in the table: 2 -> 2" W.C., -1 -> -1" W.C., 0.5 -> 1/2" W.C. */
export function pressureWords(v) {
  if (!Number.isFinite(v)) return '';
  const a = Math.abs(v);
  const n = a === 0.5 ? '1/2' : String(a);
  return `${v < 0 ? '-' : ''}${n}" W.C.`;
}

/** The figure of a pressure class written in the table ('-1" W.C.', '±2" W.C.', '4 in. wg', '1/2"'), else NaN. */
export function pressureValue(text) {
  const m = /([-+±]?)\s*(1\/2|\d+(?:\.\d+)?)/.exec(String(text ?? ''));
  if (!m) return NaN;
  const a = m[2] === '1/2' ? 0.5 : Number(m[2]);
  return m[1] === '-' ? -a : a;
}

/** A row's system read: which duct it is for (OA, RA, EA, TA, SA - up or down of the boxes) and its own name, if any. */
export function rowSystem(text) {
  const t = String(text ?? '').toUpperCase();
  const own = /^(.+?)\s*\((OUTSIDE AIR|RETURN|EXHAUST|TRANSFER AIR|TRANSFER|SUPPLY)\)\s*$/.exec(t);
  const words = own ? own[2] : t;
  const sys = /OUTSIDE/.test(words) ? 'OA' : /RETURN/.test(words) ? 'RA' : /EXHAUST/.test(words) ? 'EA' : /TRANSFER/.test(words) ? 'TA' : /SUPPLY/.test(words) ? 'SA' : null;
  const side = /UPSTREAM/.test(t) ? 'up' : /DOWNSTREAM/.test(t) ? 'down' : null;
  return { sys, side, own: own ? own[1].trim() : '' };
}

/** SMACNA Table 1-1's seal class for a pressure class (in. wg, either sign): '' when none is required. */
export function sealClassFor(pressure, { upstreamOfBoxes = false } = {}) {
  const a = Math.abs(pressure);
  if (!Number.isFinite(a) || a === 0) return '';
  if (a >= 4) return 'A';
  if (a >= 3) return 'B';
  if (a >= 2) return 'C';
  return upstreamOfBoxes ? 'C' : '';
}

/**
 * A row a duct system of the takeoff, in the order air goes through a building (outside air, supply, return, exhaust,
 * transfer), a system the takeoff names itself after its kind. Supply with VAV boxes is two rows: upstream of the boxes
 * (2 in. wg) and downstream (1 in. wg).
 */
export function constructionRows(job) {
  const runs = (job?.runs || []).filter((r) => !r.leftOut);
  const kinds = new Map();
  for (const r of runs) {
    const own = String(r.scope?.system || '').trim();
    const key = own ? `${r.sys}|${own.toUpperCase()}` : r.sys || 'SA';
    if (!kinds.has(key)) kinds.set(key, { sys: r.sys || 'SA', own: own.toUpperCase() });
  }
  if (!kinds.size) kinds.set('SA', { sys: 'SA', own: '' });
  const boxes = (job?.vavs || []).length > 0 || runs.some((r) => r.start?.k === 'vav_out' || r.end?.k === 'vav_in');
  const row = (system, pressure, upstream = false) => ({
    system, pressure: pressureWords(pressure), seal: sealClassFor(pressure, { upstreamOfBoxes: upstream }), rect: '', round: '', oval: '', test: '',
  });
  const out = [];
  const keys = [...kinds.keys()].sort((a, b) => ORDER.indexOf(kinds.get(a).sys) - ORDER.indexOf(kinds.get(b).sys) || a.localeCompare(b));
  for (const k of keys) {
    const { sys, own } = kinds.get(k);
    if (sys === 'SA' && !own) {
      if (boxes) out.push(row('SUPPLY UPSTREAM OF VAV BOXES', 2, true), row('SUPPLY DOWNSTREAM OF VAV BOXES', 1));
      else out.push(row('SUPPLY DUCTWORK', 1));
      continue;
    }
    const base = SYS_ROWS[sys] || { system: 'SUPPLY DUCTWORK', sign: 1 };
    out.push(row(own ? `${own} (${base.system.replace(/ DUCTWORK$/, '')})` : base.system, base.sign * 1));
  }
  return withSpec(out, job);
}

/**
 * (0.90.0) Rows with what the person accepted from the job's specification over them (Read Spec: job.spec.duct.rows,
 * by the row's name, else by its system - its side of the VAV boxes and its own name the same).
 */
export function withSpec(rows, job) {
  const kept = job?.spec?.duct?.rows;
  if (!kept || typeof kept !== 'object') return rows;
  const named = Object.entries(kept).map(([name, v]) => ({ name, v, s: rowSystem(name) }));
  return rows.map((r) => {
    const s = rowSystem(r.system);
    const hit = named.find((x) => x.name === r.system) || named.find((x) => x.s.sys && x.s.sys === s.sys && x.s.side === s.side && x.s.own === s.own);
    if (!hit) return r;
    const o = { ...r };
    for (const k of ['pressure', 'seal', 'rect', 'round', 'oval', 'test']) if (typeof hit.v[k] === 'string' && hit.v[k]) o[k] = hit.v[k];
    return o;
  });
}

const CONSTRUCTION_COLUMNS = [
  { key: 'system', label: 'DUCT SYSTEM', w: 2.7, align: 'center' },
  { key: 'pressure', label: 'PRESSURE\nCLASS', w: 0.85, align: 'center' },
  { key: 'seal', label: 'SEAL\nCLASS', w: 0.6, align: 'center' },
  { key: 'rect', label: 'RECT.', w: 0.62, align: 'center' },
  { key: 'round', label: 'ROUND', w: 0.62, align: 'center' },
  { key: 'oval', label: 'FLAT OVAL', w: 0.78, align: 'center' },
  { key: 'test', label: 'TEST\nPRESSURE', w: 0.9, align: 'center' },
];

/** The construction table as render.js draws it (a sheet table of kind 'construction'). */
export function constructionTable(t) {
  return {
    title: t?.title ?? 'DUCT CONSTRUCTION AND LEAKAGE CLASSES',
    columns: CONSTRUCTION_COLUMNS,
    groups: [{ label: 'LEAKAGE CLASS', from: 3, to: 5 }],
    rows: Array.isArray(t?.rows) ? t.rows : [],
    note: typeof t?.note === 'string' ? t.note : '',
    rowH: 0.26,
    size: 0.11,
  };
}

/** The legend's rows: each word the labels write (as Label Style shows them), what it means. */
export function legendRows(style = {}) {
  const S = { ...LABEL_STYLE, ...(style || {}) };
  const rows = [];
  if (S.numbers) rows.push({ label: '12', ring: true, means: 'PIECE NUMBER (AS ALMOSTCAM AND THE SHOP KNOW IT)' });
  if (S.lengths) rows.push({ label: '59"', means: 'LENGTH OF THE PIECE, WRITTEN INSIDE THE DUCT' });
  if (S.sizes) rows.push({ label: '24x14', means: 'DUCT SIZE, INSIDE CLEAR (WIDTH x DEPTH)' }, { label: '10ø', means: 'ROUND DUCT; 30x12ø FLAT OVAL' });
  if (S.heights) rows.push({ label: 'T= / B=', means: 'TOP / BOTTOM OF DUCT ABOVE FINISHED FLOOR' });
  if (S.fittings) {
    rows.push(
      { label: 'TU6 / TD6', means: 'OFFSET: TOP UP / TOP DOWN, INCHES' },
      { label: 'FT / FB / CL', means: 'TRANSITION: FLAT ON TOP / FLAT ON BOTTOM / CENTERED' },
      { label: '4"R', means: 'THROAT RADIUS OF A RADIUS ELBOW' },
      { label: 'HEAD', means: 'END CAP' },
      { label: 'VD / FD / SD', means: 'VOLUME / FIRE / SMOKE DAMPER' },
      { label: 'UP / DN', means: 'RISER OR DROP' },
    );
  }
  if (S.devices) rows.push({ label: 'B 10"ø 350CFM', means: 'AIR DEVICE: TYPE, NECK, AIRFLOW' });
  return rows;
}

const LEGEND_COLUMNS = [
  { key: 'label', label: 'LABEL', w: 1.3, align: 'center' },
  { key: 'means', label: 'MEANING', w: 3.9, align: 'left' },
];

/** The legend as render.js draws it (kind 'legend'). */
export function legendTable(t, style) {
  return { title: t?.title ?? 'DUCT LABEL LEGEND', columns: LEGEND_COLUMNS, rows: legendRows(style), rowH: 0.24, size: 0.1 };
}

const ITEM_WORDS = { straight: 'STRAIGHT', riser: 'STRAIGHT', elbow: 'ELBOW', transition: 'TRANSITION', offset: 'OFFSET', tee: 'TEE', cap: 'END CAP', collar: 'TAP', devcol: 'COLLAR', accessory: 'ACCESSORY' };

/** A sheet's numbered pieces in number order: its number, what it is, its size, its length. */
export function pieceListRows(pieces = [], numbers = {}) {
  const rows = [];
  for (const p of pieces) {
    const n = numbers?.[p.id];
    if (n == null || !p.fab) continue;
    const item = p.kind === 'accessory' && p.word ? p.word : ITEM_WORDS[p.kind] || String(p.kind || '').toUpperCase();
    const size = p.sizeB && sizeWords(p.sizeB) !== sizeWords(p.size) ? `${sizeWords(p.size)} - ${sizeWords(p.sizeB)}` : sizeWords(p.size);
    rows.push({ no: String(n), item: p.vword ? `${item} ${p.vword}` : item, size, len: p.len > 0 ? inchWords(p.len) : '', _n: n });
  }
  const key = (r) => (typeof r._n === 'number' ? [r._n, ''] : [parseInt(r._n, 10) || 0, String(r._n)]);
  rows.sort((a, b) => key(a)[0] - key(b)[0] || key(a)[1].localeCompare(key(b)[1]));
  for (const r of rows) delete r._n;
  return rows;
}

const PIECE_COLUMNS = [
  { key: 'no', label: 'NO.', w: 0.5, align: 'center' },
  { key: 'item', label: 'ITEM', w: 1.6, align: 'left' },
  { key: 'size', label: 'SIZE', w: 1.3, align: 'center' },
  { key: 'len', label: 'LENGTH', w: 0.8, align: 'center' },
];

/** How many pieces a piece list's column holds before it goes on in another beside it (its own `perColumn`). */
export const PIECES_PER_COLUMN = 40;
export const piecesPerColumn = (t) => Math.max(5, Math.min(200, Math.round(Number(t?.perColumn) || PIECES_PER_COLUMN)));

/**
 * A sheet's piece list as render.js draws it (kind 'pieces'): number by number down a column, then on in another beside
 * it (NO. / ITEM / SIZE / LENGTH again), the columns as even as they come - a sheet of 63 pieces two of 32, not one 13" tall.
 */
export function pieceListTable(t, pieces, numbers) {
  const list = pieceListRows(pieces, numbers);
  const groups = Math.max(1, Math.ceil(list.length / piecesPerColumn(t)));
  const tall = Math.ceil(list.length / groups);
  const columns = [];
  for (let g = 0; g < groups; g++) for (const c of PIECE_COLUMNS) columns.push({ ...c, key: `${c.key}${g}` });
  const rows = [];
  for (let i = 0; i < tall; i++) {
    const r = {};
    for (let g = 0; g < groups; g++) {
      const src = list[g * tall + i];
      if (src) for (const c of PIECE_COLUMNS) r[`${c.key}${g}`] = src[c.key];
    }
    rows.push(r);
  }
  return { title: t?.title ?? 'PIECE LIST', columns, rows, rowH: 0.2, size: 0.09, count: list.length };
}

// ───────────────────────────── (0.91.0) the hanger schedule ─────────────────────────────
const HANGER_COLUMNS = [
  { key: 'duct', label: 'DUCT', w: 2.6, align: 'left' },
  { key: 'hanger', label: 'HANGER', w: 0.9, align: 'center' },
  { key: 'rod', label: 'ROD', w: 1.1, align: 'center' },
  { key: 'member', label: 'TRAPEZE, BAND OR STRAP', w: 2, align: 'center' },
  { key: 'spacing', label: 'SPACING', w: 1, align: 'center' },
  { key: 'count', label: 'QTY', w: 0.5, align: 'center' },
];

/**
 * The hanger schedule as render.js draws it (kind 'hangers'): a row for each kind of hanger the takeoff has (takeoff/
 * hangers.js hangerSchedule), SMACNA's rules and tables as the note under it. A row past the hanger tables is starred.
 */
export function hangerTable(t, schedule) {
  const rows = (schedule?.rows || []).map((r) => ({ duct: r.special ? `${r.duct} *` : r.duct, hanger: r.hanger, rod: r.rod, member: r.member, spacing: r.spacing, count: r.count }));
  const notes = [...(schedule?.notes || [])];
  if ((schedule?.rows || []).some((r) => r.special)) notes.push('* PAST THE HANGER TABLES: SIZED BY SPECIAL ANALYSIS.');
  if (!rows.length) rows.push({ duct: 'NO HANGERS LAID OUT (TAKEOFF > MODIFY > LAY OUT HANGERS)' });
  return { title: t?.title ?? 'HANGER SCHEDULE', columns: HANGER_COLUMNS, rows, note: notes.join(' '), rowH: 0.22, size: 0.09 };
}

// ───────────────────────────── (0.76.0) the changes from the contract drawings ─────────────────────────────
const CHANGE_COLUMNS = [
  { key: 'no', label: 'NO.', w: 0.5, align: 'center' },
  { key: 'item', label: 'ITEM', w: 1.5, align: 'left' },
  { key: 'change', label: 'CHANGE', w: 3.7, align: 'left' },
  { key: 'reason', label: 'REASON', w: 2.8, align: 'left' },
];

/**
 * The changes from the contract drawings as render.js draws them (kind 'changes'): the rows contractchanges.js's
 * changesTable() gives, numbered as the list is; one row saying so when there are none or nothing to compare with.
 */
export function changesTableOf(t, rows, { read = true } = {}) {
  const list = rows?.length ? rows : [{ no: '', item: '', change: read ? 'None' : 'No reading of the contract drawings is kept with this takeoff', reason: '' }];
  return { title: t?.title ?? 'CHANGES FROM THE CONTRACT DRAWINGS', columns: CHANGE_COLUMNS, rows: list, rowH: 0.22, size: 0.09 };
}
