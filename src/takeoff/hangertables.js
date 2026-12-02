// The shop's hanger tables (pure apart from the load / save calls): the numbers that size a duct hanger - the strap,
// wire and rod a rectangular duct of a half perimeter needs at a spacing, the same for round duct, what a rod, a wire or a
// strap may carry, a trapeze bar's allowed load by its length, the strut channel that equals each bar, and the weight
// of a gauge of sheet. AlmostCAD carries none of these numbers: the shop types them from its own copy of the duct
// standards it works to (TAKEOFF > HANGERS > Hanger Tables…), and they are kept in the shop's settings folder as
// hanger-tables.json (a browser keeps them in its own storage). With no tables entered, the hanger tools refuse and say so.
//
//   HANGER_TABLES_FILE, HANGER_TABLES_FORMAT, HANGER_TABLES_MISSING (the sentence the tools refuse with)
//   HangerTablesMissing                      the error hangers.js throws when it needs a table that is not entered
//   parseHangerTables(text) -> { ok, tables, errors }          a file's text, checked
//   validateHangerTables(obj) -> { ok, tables, errors }        the same for an object
//   blankHangerTables() -> an object with every table empty, for the editor to start from
//   getHangerTables() / setHangerTables(t) / hangerTablesState()   what is in force (null = none entered)
//   needHangerTables() -> tables, or throws HangerTablesMissing   hangerTablesWhy() -> the refusal's words ('' when tables are in force)
//   loadHangerTables(host) / saveHangerTables(host, tables) / clearHangerTables(host)   the settings folder's file
//   parseRodSize(text), rodSizeText(d)       "3/8", "0.375" and 3/8" are the same rod
//   tablesToRows(tables) / rowsToTables(rows)  the editor's grids, as typed text, and back (the editor and its tests share them)
export const HANGER_TABLES_FILE = 'hanger-tables.json';
export const HANGER_TABLES_FORMAT = 'almostcad-hanger-tables';
export const HANGER_TABLES_MISSING = 'Enter your shop\'s hanger tables (from your SMACNA book) in TAKEOFF > Hangers > Hanger Tables… first: AlmostCAD carries none of them, so it cannot size a hanger without yours.';

export class HangerTablesMissing extends Error {
  constructor(msg = HANGER_TABLES_MISSING) {
    super(msg);
    this.name = 'HangerTablesMissing';
    this.code = 'hanger-tables-missing';
  }
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isPos = (v) => isNum(v) && v > 0;
const FRACTION = /^(\d+)\s*\/\s*(\d+)$/;
const MIXED = /^(\d+)[\s-]+(\d+)\s*\/\s*(\d+)$/;

/** A rod's diameter as typed: 3/8, 3/8", 0.375, 1 1/8 -> inches; NaN when it is none. */
export function parseRodSize(text) {
  const s = String(text ?? '').trim().replace(/["”″]|\s*in\.?$/gi, '').trim();
  if (!s) return NaN;
  let m = MIXED.exec(s);
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = FRACTION.exec(s);
  if (m) return Number(m[1]) / Number(m[2]);
  return /^\d*\.?\d+$/.test(s) ? Number(s) : NaN;
}
const FRACS = { 0.125: '1/8', 0.1875: '3/16', 0.25: '1/4', 0.3125: '5/16', 0.375: '3/8', 0.5: '1/2', 0.625: '5/8', 0.75: '3/4', 0.875: '7/8', 1: '1' };
/** 0.375 -> '3/8'. */
export const rodSizeText = (d) => FRACS[d] || String(d);

const STRAP = /^(\d*\.?\d+)\s*x\s*(\d+)$/i; // '1x22', '1.5x16': width in inches x gauge
const WIRE = /^w(\d+)$/i;                 // 'w10': wire, gauge 10

/** A strap key as typed ("1 x 22", "1.5x16", "1 1/2 x 16") -> '1x22' / '1.5x16'; '' when it is none. */
export function strapKey(text) {
  const s = String(text ?? '').trim().replace(/["”″]/g, '').replace(/\s*(ga\.?|gauge)\s*$/i, '');
  const [a, b] = s.split(/\s*x\s*/i);
  if (a == null || b == null) return '';
  const w = parseRodSize(a);
  const g = /^\d+$/.test(b.trim()) ? Number(b) : NaN;
  if (!(w > 0) || !(g > 0)) return '';
  return `${Math.round(w * 1000) / 1000}x${g}`;
}

function sortedKeys(o) { return Object.keys(o || {}).map(Number).sort((a, b) => a - b); }

/**
 * Check an object as a hanger tables file. Resolves { ok, tables, errors }: `tables` is a clean copy (frozen) when ok.
 * Every complaint is a sentence a person can act on, naming the table and the row.
 */
export function validateHangerTables(obj) {
  const errors = [];
  const bad = (m) => errors.push(m);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, tables: null, errors: ['The file is not a hanger tables file (it should hold one JSON object).'] };
  if (obj.format != null && obj.format !== HANGER_TABLES_FORMAT) bad(`The file says it is "${obj.format}", not a hanger tables file.`);
  const out = { format: HANGER_TABLES_FORMAT, version: 1 };

  // rectangular duct: spacings across, a row for each half perimeter
  const rect = obj.rect;
  if (!rect || !Array.isArray(rect.spacings) || !rect.spacings.length || !Array.isArray(rect.rows) || !rect.rows.length) bad('Rectangular duct: enter at least one spacing and one row.');
  else {
    const sp = rect.spacings.map(Number);
    if (sp.some((x) => !isPos(x))) bad('Rectangular duct: each spacing is a number of feet above zero.');
    if (new Set(sp).size !== sp.length) bad('Rectangular duct: a spacing is listed twice.');
    let last = 0;
    const rows = [];
    rect.rows.forEach((r, i) => {
      const n = i + 1;
      if (!isPos(r?.half)) { bad(`Rectangular duct, row ${n}: the half perimeter is a number of inches above zero.`); return; }
      if (r.half <= last) bad(`Rectangular duct, row ${n}: the half perimeters go from the smallest down to the largest (${r.half} is not over ${last}).`);
      last = r.half;
      const at = {};
      for (const s of sp) {
        const c = r.at?.[s];
        if (!Array.isArray(c) || c.length !== 2) { bad(`Rectangular duct, half perimeter ${r.half}, ${s} ft: enter the strap and the wire or rod (a dash for none).`); continue; }
        const [strap, sup] = c;
        if (strap !== null && !STRAP.test(String(strap))) bad(`Rectangular duct, half perimeter ${r.half}, ${s} ft: the strap is its width x gauge, like 1x22 (or a dash for none).`);
        if (!(isPos(sup) || WIRE.test(String(sup)))) bad(`Rectangular duct, half perimeter ${r.half}, ${s} ft: the rod is its diameter in inches, or the wire is w and its gauge, like w10.`);
        at[s] = [strap === null ? null : String(strap), isPos(sup) ? sup : String(sup)];
      }
      rows.push({ half: r.half, at });
    });
    out.rect = { spacings: sp, rows };
  }

  // round duct
  const round = obj.round;
  if (!round || !isPos(round.spacing) || !Array.isArray(round.rows) || !round.rows.length) bad('Round duct: enter the spacing (feet) and at least one row.');
  else {
    let last = 0;
    const rows = [];
    round.rows.forEach((r, i) => {
      const n = i + 1;
      if (!isPos(r?.upTo)) { bad(`Round duct, row ${n}: the diameter is a number of inches above zero.`); return; }
      if (r.upTo <= last) bad(`Round duct, row ${n}: the diameters go from the smallest up (${r.upTo} is not over ${last}).`);
      last = r.upTo;
      const rods = r.rods, strap = r.strap;
      if (!Array.isArray(rods) || !isPos(rods[0]) || !isPos(rods[1])) bad(`Round duct, up to ${r.upTo} in.: enter how many rods and their diameter.`);
      if (!Array.isArray(strap) || !isPos(strap[0]) || !STRAP.test(String(strap[1]))) bad(`Round duct, up to ${r.upTo} in.: enter how many straps and the strap (width x gauge, like 1x22).`);
      const row = { upTo: r.upTo, rods: [rods?.[0], rods?.[1]], strap: [strap?.[0], String(strap?.[1])] };
      if (typeof r.wire === 'string' && r.wire.trim()) row.wire = r.wire.trim();
      rows.push(row);
    });
    out.round = { spacing: round.spacing, rows };
  }

  // what one hanger carries
  const loads = (name, label, keyOk, keyHelp) => {
    const o = obj[name];
    if (!o || typeof o !== 'object' || !Object.keys(o).length) { if (name !== 'wireLoads') bad(`${label}: enter at least one row.`); return name === 'wireLoads' ? {} : null; }
    const r = {};
    for (const [k, v] of Object.entries(o)) {
      if (!keyOk(k)) bad(`${label}: "${k}" is not ${keyHelp}.`);
      else if (!isPos(v)) bad(`${label}, ${k}: the load is a number of pounds above zero.`);
      else r[k] = v;
    }
    return r;
  };
  out.rodLoads = loads('rodLoads', 'Rod loads', (k) => isPos(Number(k)), 'a rod diameter in inches');
  out.wireLoads = loads('wireLoads', 'Wire loads', (k) => WIRE.test(k), 'a wire (w and its gauge, like w10)');
  out.strapLoads = loads('strapLoads', 'Strap loads', (k) => STRAP.test(k), 'a strap (width x gauge, like 1x22)');

  // trapeze bars
  const tz = obj.trapeze;
  if (!tz || !tz.members || !Array.isArray(tz.order) || !tz.order.length || !tz.rows || !Object.keys(tz.rows).length) bad('Trapeze bars: enter the members and at least one row of loads.');
  else {
    const members = {};
    for (const k of tz.order) {
      const m = tz.members[k];
      if (!m || typeof m.name !== 'string' || !m.name.trim() || !isPos(m.h)) bad(`Trapeze bars, member ${k}: enter its name and its depth in inches.`);
      else members[k] = { name: m.name.trim(), h: m.h };
    }
    if (new Set(tz.order).size !== tz.order.length) bad('Trapeze bars: a member letter is listed twice.');
    const rows = {};
    for (const len of sortedKeys(tz.rows)) {
      const r = tz.rows[len];
      if (!isPos(len)) { bad(`Trapeze bars: a length is a number of inches above zero (not "${len}").`); continue; }
      if (!Array.isArray(r) || r.length !== tz.order.length) { bad(`Trapeze bars, ${len} in.: enter a load (or leave it empty) for each of the ${tz.order.length} members.`); continue; }
      if (r.some((v) => v !== null && !isPos(v))) bad(`Trapeze bars, ${len} in.: a load is a number of pounds above zero, or empty.`);
      rows[len] = r.map((v) => (isPos(v) ? v : null));
    }
    out.trapeze = { members, order: [...tz.order], rows };
  }

  // strut channel: which trapeze members each equals
  if (!Array.isArray(obj.struts) || !obj.struts.length) bad('Strut: enter at least one row.');
  else {
    out.struts = [];
    obj.struts.forEach((s, i) => {
      if (!s || typeof s.name !== 'string' || !s.name.trim() || !isPos(s.h) || !Array.isArray(s.eq) || !s.eq.length) { bad(`Strut, row ${i + 1}: enter its name, its depth in inches and the trapeze members it equals.`); return; }
      if (out.trapeze && s.eq.some((k) => !out.trapeze.members[k])) bad(`Strut, row ${i + 1}: it equals member ${s.eq.find((k) => !out.trapeze.members[k])}, which is not among the trapeze members.`);
      out.struts.push({ h: s.h, name: s.name.trim(), eq: s.eq.map(String) });
    });
  }

  // gauge weights (optional: without them a sheet is weighed from its thickness)
  if (obj.gaugeWeights != null) {
    const gw = {};
    for (const [k, v] of Object.entries(obj.gaugeWeights || {})) {
      if (!/^\d+$/.test(k)) bad(`Gauge weights: "${k}" is not a gauge number.`);
      else if (!isPos(v)) bad(`Gauge weights, gauge ${k}: the weight is pounds per square foot above zero.`);
      else gw[k] = v;
    }
    out.gaugeWeights = gw;
  } else out.gaugeWeights = {};

  // the limits the tables' notes give
  const lim = obj.limits || {};
  const limit = (k, label, required) => {
    if (lim[k] == null || lim[k] === '') { if (required) bad(`Limits: enter ${label}.`); return null; }
    if (!isPos(Number(lim[k]))) { bad(`Limits: ${label} is a number above zero.`); return null; }
    return Number(lim[k]);
  };
  out.limits = {
    defaultLbSf: limit('defaultLbSf', 'the weight of sheet the tables are figured with (pounds per square foot)', true),
    insulationLbSf: limit('insulationLbSf', 'the insulation weight the tables allow for (pounds per square foot)', true),
    wideDuctIn: limit('wideDuctIn', 'the duct width past which the half perimeter is held to a multiple of the width (inches)', false),
    halfPerWidth: limit('halfPerWidth', 'that multiple', false),
    strapMaxDuctIn: limit('strapMaxDuctIn', 'the widest rectangular duct a strap hanger goes on (inches)', false),
    rodOutMaxIn: limit('rodOutMaxIn', 'the farthest a trapeze\'s rods stand off the duct (inches)', false),
  };
  if (errors.length) return { ok: false, tables: null, errors };
  return { ok: true, tables: deepFreeze(out), errors: [] };
}

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

/** A file's text, checked. */
export function parseHangerTables(text) {
  let obj;
  try { obj = JSON.parse(String(text ?? '').replace(/^﻿/, '')); } catch (e) { return { ok: false, tables: null, errors: [`The file is not readable as a hanger tables file (${e.message}).`] }; }
  return validateHangerTables(obj);
}

/** Every table empty, for the editor to start from (not valid until the shop has typed its rows). */
export function blankHangerTables() {
  return {
    format: HANGER_TABLES_FORMAT, version: 1,
    rect: { spacings: [], rows: [] }, round: { spacing: null, rows: [] },
    rodLoads: {}, wireLoads: {}, strapLoads: {},
    trapeze: { members: {}, order: [], rows: {} }, struts: [], gaugeWeights: {},
    limits: { defaultLbSf: null, insulationLbSf: null, wideDuctIn: null, halfPerWidth: null, strapMaxDuctIn: null, rodOutMaxIn: null },
  };
}

// ───────────────────────────── what is in force ─────────────────────────────

let current = null;
let state = { state: 'missing', errors: [] };

export const getHangerTables = () => current;
/** 'ok' | 'missing' (no file) | 'bad' (a file that does not check: errors says why). */
export const hangerTablesState = () => state;
export function setHangerTables(tables, why = null) {
  current = tables || null;
  state = current ? { state: 'ok', errors: [] } : why?.length ? { state: 'bad', errors: why } : { state: 'missing', errors: [] };
  return current;
}
export function needHangerTables() {
  if (!current) {
    if (state.state === 'bad') throw new HangerTablesMissing(`Your hanger tables file has a problem (${state.errors[0]}) Fix it in TAKEOFF > Hangers > Hanger Tables… first.`);
    throw new HangerTablesMissing();
  }
  return current;
}

/** The sentence a hanger tool refuses with when no usable tables are in force (the plain missing sentence, or what is wrong with the file). */
export function hangerTablesWhy() {
  try { needHangerTables(); } catch (e) { return e.message; }
  return '';
}

/** Read the shop's file through the host (host.shopTableRead(name) -> text | null) and put it in force. */
export async function loadHangerTables(host) {
  let text = null;
  try { text = await host.shopTableRead(HANGER_TABLES_FILE); } catch { text = null; }
  if (text == null || !String(text).trim()) { setHangerTables(null); return hangerTablesState(); }
  const r = parseHangerTables(text);
  setHangerTables(r.ok ? r.tables : null, r.errors);
  return hangerTablesState();
}

/** Check, keep in the shop's file and put in force. Throws with the sentences when the tables do not check. */
export async function saveHangerTables(host, tables) {
  const r = validateHangerTables(tables);
  if (!r.ok) throw Object.assign(new Error(r.errors[0]), { errors: r.errors });
  await host.shopTableWrite({ name: HANGER_TABLES_FILE, text: `${JSON.stringify(r.tables, null, 2)}\n` });
  setHangerTables(r.tables);
  return r.tables;
}

/** Put the tables away (the file is emptied: the hanger tools refuse again). */
export async function clearHangerTables(host) {
  await host.shopTableWrite({ name: HANGER_TABLES_FILE, text: null });
  setHangerTables(null);
}

// ───────────────────────────── the editor's grids ─────────────────────────────
// Each table as rows of typed text; the editor shows them as inputs and rowsToTables reads what was typed back.

const cellText = (v) => (v == null ? '' : String(v));
const supportText = (v) => (typeof v === 'number' ? rodSizeText(v) : cellText(v));

/** The tables as the editor's text grids (an object of arrays of arrays of strings, and the few single values). */
export function tablesToRows(t = blankHangerTables()) {
  const sp = t.rect?.spacings || [];
  return {
    rectSpacings: sp.map(String),
    rect: (t.rect?.rows || []).map((r) => [cellText(r.half), ...sp.map((s) => { const c = r.at?.[s]; return c ? `${c[0] ?? '-'} / ${supportText(c[1])}` : ''; })]),
    roundSpacing: cellText(t.round?.spacing),
    round: (t.round?.rows || []).map((r) => [cellText(r.upTo), cellText(r.rods?.[0]), rodSizeText(r.rods?.[1]), cellText(r.strap?.[0]), cellText(r.strap?.[1]), cellText(r.wire)]),
    rodLoads: Object.entries(t.rodLoads || {}).sort((a, b) => a[0] - b[0]).map(([k, v]) => [rodSizeText(Number(k)), cellText(v)]),
    wireLoads: Object.entries(t.wireLoads || {}).map(([k, v]) => [k, cellText(v)]),
    strapLoads: Object.entries(t.strapLoads || {}).map(([k, v]) => [k, cellText(v)]),
    members: (t.trapeze?.order || []).map((k) => [k, cellText(t.trapeze.members[k]?.name), cellText(t.trapeze.members[k]?.h)]),
    trapeze: Object.keys(t.trapeze?.rows || {}).map(Number).sort((a, b) => a - b).map((len) => [String(len), ...t.trapeze.rows[len].map(cellText)]),
    struts: (t.struts || []).map((s) => [cellText(s.name), cellText(s.h), s.eq.join(', ')]),
    gauges: Object.entries(t.gaugeWeights || {}).sort((a, b) => b[0] - a[0]).map(([k, v]) => [k, cellText(v)]),
    limits: { ...Object.fromEntries(Object.entries(t.limits || {}).map(([k, v]) => [k, cellText(v)])) },
  };
}

const numOrNull = (s) => { const t = String(s ?? '').trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; };
const blankRow = (r) => r.every((c) => !String(c ?? '').trim());

/** "1x22 / w10", "1 x 22 / 3/8", "- / 1/2": a rectangular duct cell -> [strap | null, wire key | rod inches]; null when empty, undefined when unreadable. */
function parseCell(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  const i = s.indexOf('/');
  // the slash that divides the strap from the support is the first one with a space or a dash before it ("- / 1/2", "1x22 / 3/8")
  const m = /^(.*?)\s+\/\s+(.*)$/.exec(s);
  const a = (m ? m[1] : i >= 0 ? s.slice(0, i) : s).trim(), b = (m ? m[2] : i >= 0 ? s.slice(i + 1) : '').trim();
  if (!b) return undefined;
  const strap = a === '-' || a === '' || /^none$/i.test(a) ? null : strapKey(a) || undefined;
  if (strap === undefined) return undefined;
  const w = /^w\s*(\d+)$/i.exec(b);
  const sup = w ? `w${w[1]}` : parseRodSize(b);
  if (!w && !(sup > 0)) return undefined;
  return [strap, sup];
}

/** What the editor typed -> a tables object (unchecked: validateHangerTables says what is wrong). Unreadable cells are left as text so the check names them. */
export function rowsToTables(g) {
  const sp = (g.rectSpacings || []).map(numOrNull).filter((x) => x !== null);
  const t = blankHangerTables();
  t.rect = {
    spacings: sp,
    rows: (g.rect || []).filter((r) => !blankRow(r)).map((r) => ({
      half: numOrNull(r[0]),
      at: Object.fromEntries(sp.map((s, i) => { const c = parseCell(r[i + 1]); return [s, c === undefined || c === null ? String(r[i + 1] ?? '').trim() || null : c]; })),
    })),
  };
  t.round = {
    spacing: numOrNull(g.roundSpacing),
    rows: (g.round || []).filter((r) => !blankRow(r)).map((r) => {
      const row = { upTo: numOrNull(r[0]), rods: [numOrNull(r[1]), parseRodSize(r[2])], strap: [numOrNull(r[3]), strapKey(r[4])] };
      if (String(r[5] ?? '').trim()) row.wire = String(r[5]).trim();
      return row;
    }),
  };
  const keyed = (rows, f) => Object.fromEntries((rows || []).filter((r) => !blankRow(r)).map((r) => [f(r[0]), numOrNull(r[1])]));
  t.rodLoads = keyed(g.rodLoads, (k) => { const d = parseRodSize(k); return Number.isFinite(d) ? String(d) : String(k).trim(); });
  t.wireLoads = keyed(g.wireLoads, (k) => String(k).trim().toLowerCase().replace(/^w\s*/, 'w'));
  t.strapLoads = keyed(g.strapLoads, (k) => strapKey(k) || String(k).trim());
  const members = (g.members || []).filter((r) => !blankRow(r));
  t.trapeze = { members: Object.fromEntries(members.map((r) => [String(r[0]).trim(), { name: String(r[1] ?? '').trim(), h: numOrNull(r[2]) }])), order: members.map((r) => String(r[0]).trim()), rows: {} };
  for (const r of g.trapeze || []) {
    if (blankRow(r)) continue;
    t.trapeze.rows[String(numOrNull(r[0]))] = members.map((_, i) => numOrNull(r[i + 1]));
  }
  t.struts = (g.struts || []).filter((r) => !blankRow(r)).map((r) => ({ name: String(r[0] ?? '').trim(), h: numOrNull(r[1]), eq: String(r[2] ?? '').split(/[\s,]+/).filter(Boolean) }));
  t.gaugeWeights = keyed(g.gauges, (k) => String(k).trim());
  t.limits = Object.fromEntries(Object.entries(g.limits || {}).map(([k, v]) => [k, numOrNull(v)]));
  return t;
}
