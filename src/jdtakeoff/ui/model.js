// JD Takeoff's review model (pure: no DOM, Node-tested). The engine's reading as the lists the review screen shows -
// every schedule, the air devices, duct runs, VAV boxes and rooms of the plan views, the characters no font names -
// each row with where it sits on its sheet, what was read and whether it needs a look; and what the review makes of
// it: the statuses and edits (kept per drawing set, electron/jdtakeoff.cjs reviews/) applied to everything JD
// Takeoff sends on.
//
//   const m = buildModel(result, { file })               { sheets, lists, byId }
//   effective(row, review)                               { status, cells, why, it }
//   reviewed(result, review, { file })                   { result, designs }   what the sends and the CSV read
//   review = { v: 1, engine, items: { [row id]: { s: 'accepted' | 'edited', cells?, omit?, ai?, t } },
//              threads: { [row id]: [{ q, a, model, at }] } (Ask AI's questions and answers), sendView?,
//              sendPicks? (the step bar's Pick Sheets: the first plan view of each sheet picked to send; none kept = every sheet) }
import { designTakeoff, designOrigin, sizeText, lookFlag, LOOK_FLAG, sheetGroups } from '../engine/exports.js';
import { readCells, takeoffSchedules, numOf, sizeOf, cellError } from '../engine/schedules.js';
import { airTypesOf } from '../engine/index.js';
import { OCR_SURE } from '../engine/ocr.js';
import { accessoryLabel } from '../../duct/jdfittings.js';

export const REVIEW_VERSION = 1;

/** What each kind of schedule is called on the screen, and what its rows are. */
const KIND_LABEL = { air_device: 'Diffusers / grilles', vav: 'VAV boxes', fan: 'Fans', rtu: 'Rooftop units', heater: 'Heaters', split: 'Split systems', fcu: 'Fan coils', uv: 'Unit ventilators', coil: 'Duct coils / heaters' };
/** The columns a schedule's table shows beside its tag (the whole row is in its card). */
const KEY_COLS = {
  vav: ['cooling_cfm_max', 'cooling_cfm_min', 'inlet_dia_in', 'mbh', 'gpm'],
  air_device: ['type', 'face_in', 'neck_in', 'max_cfm', 'service'],
  fan: ['cfm', 'esp_in_wg', 'hp_or_amps', 'rpm', 'service'],
  rtu: ['max_supply_cfm', 'min_oa_cfm', 'cooling_mbh', 'heating_mbh', 'tons'],
  heater: ['cfm', 'mbh', 'kw', 'gpm', 'type'],
  split: ['cfm', 'cooling_mbh', 'tons', 'cooling_btuh', 'heating_btuh'],
  fcu: ['cfm', 'min_oa_cfm', 'esp_in_wg', 'cooling_mbh', 'heating_mbh'],
  uv: ['cfm', 'min_oa_cfm', 'esp_in_wg', 'cooling_mbh', 'heating_mbh'],
  coil: ['unit', 'cfm', 'face_size', 'mbh', 'kw'],
};
const COL_LABEL = {
  tag: 'Tag', symbol: 'Tag', cooling_cfm_max: 'Max CFM', cooling_cfm_min: 'Min', inlet_dia_in: 'Inlet', mbh: 'MBH', gpm: 'GPM',
  type: 'Type', face_in: 'Face', neck_in: 'Neck', max_cfm: 'CFM', service: 'Service', cfm: 'CFM', esp_in_wg: 'ESP', hp_or_amps: 'HP',
  rpm: 'RPM', max_supply_cfm: 'Supply CFM', min_oa_cfm: 'OA CFM', cooling_mbh: 'Cool MBH', heating_mbh: 'Heat MBH', tons: 'Tons',
  kw: 'kW', cooling_btuh: 'Cool BTUH', heating_btuh: 'Heat BTUH', unit: 'Unit', face_size: 'Coil size', face_vel: 'Face FPM',
};
const NUMERIC = /^(cfm|max_cfm|cooling_cfm_max|cooling_cfm_min|htg_airflow_cfm|max_supply_cfm|min_supply_cfm|min_oa_cfm|return_cfm|inlet_dia_in|mbh|cooling_mbh|heating_mbh|gpm|ewt_f|lwt_f|eat_f|lat_f|rpm|tons|kw|cooling_btuh|heating_btuh|max_nc|len|count|min|max|inlet)$/;
export const SYSTEMS = ['SA', 'RA', 'EA', 'OA', 'TA'];

/**
 * What a cell sorts by: a length in feet and inches (9'-11") in inches, a duct size (16×12, 10Ø, 24×12 FO; a run's
 * first size) by its area, a number (1,000) as a number, anything else as words.
 */
export function sortValue(cell) {
  const t = String(cell ?? '').trim();
  let m = /^(\d+)'-(\d+)"$/.exec(t);
  if (m) return Number(m[1]) * 12 + Number(m[2]);
  m = /^(\d+(?:\.\d+)?)(?:×(\d+(?:\.\d+)?))?(Ø)?/.exec(t);
  if (m && (m[2] || m[3])) return m[3] ? (Math.PI / 4) * m[1] * m[1] : m[1] * m[2];
  const n = t === '' ? null : numOf(t);
  return n != null ? n : t.toLowerCase();
}

/** A row of a character: one no font names ('glyphs') or one the glyph library read ('library'). */
export const isGlyphRow = (row) => row?.list === 'glyphs' || row?.list === 'library';

/** A count and its word, for every count the page writes: 1 run, 2 runs; 1 box, 2 boxes (the plural given). */
export function countWords(n, one, many = `${one}s`) {
  const k = Number(n || 0);
  return `${k.toLocaleString('en-US')} ${k === 1 ? one : many}`;
}
const SYS_OF_SERVICE = { SA: 'SA', RA: 'RA', EA: 'EA', TA: 'TA', OA: 'OA' };
/** The kinds of sheets the takeoff reads (the rest are indexed only). */
const READ_KINDS = new Set(['plan', 'schedule', 'legend']);
const KIND_WORD = { plan: 'Plan', schedule: 'Schedules', legend: 'Legend', detail: 'Details', demo: 'Demolition', piping: 'Piping', controls: 'Controls', other: 'Other' };

const r1 = (v) => Math.round(v * 10) / 10;

/** A header as a short Title Case label ("COOLING CFM / MAX" -> "Cooling Cfm / Max"). */
function titleCase(s) {
  return String(s || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Cfm|Mbh|Gpm|Rpm|Hp|Kw|Ewt|Lwt|Eat|Lat|Esp|Oa|Nc|Vav|Rtu|Ahu|Fpb)\b/g, (m) => m.toUpperCase());
}
/**
 * The schedules' names in the lists: the kind's ("Diffusers / grilles"), with the sheet when the kind is on more than
 * one sheet, and the part of the title after its dash when one sheet has several of a kind (round 7: a schedule's supply,
 * return and exhaust sections were three lists all called "Diffusers / grilles · R5"). -> one label per schedule
 */
export function scheduleLabels(schedules) {
  const sheets = {}, onSheet = {};
  for (const s of schedules) {
    (sheets[s.kind] ||= new Set()).add(s.sheet);
    onSheet[`${s.kind}|${s.sheet}`] = (onSheet[`${s.kind}|${s.sheet}`] || 0) + 1;
  }
  return schedules.map((s) => {
    if (s.kind === 'other' || !KIND_LABEL[s.kind]) return titleCase(s.title || 'Schedule');
    const several = onSheet[`${s.kind}|${s.sheet}`] > 1;
    // (its own words, less the ones that restate the kind: "SUPPLY AIR DEVICE" -> Supply)
    const raw = several ? (/\s[-–—]\s+(.+)$/.exec(String(s.title || ''))?.[1] || '').trim() : '';
    const section = raw.replace(/\b(?:AIR|DEVICES?|DIFFUSERS?|GRILLES?|REGISTERS?|OUTLETS?|SCHEDULES?|UNITS?|BOXES|BOX|TERMINALS?)\b/gi, ' ').replace(/\s+/g, ' ').trim() || raw;
    // (several of a kind on one sheet with nothing to tell them apart: the sheet still says where each is)
    const sheet = sheets[s.kind].size > 1 || (several && !section) ? s.sheet : '';
    return [KIND_LABEL[s.kind], section ? titleCase(section) : '', sheet].filter(Boolean).join(' · ');
  });
}

const colLabel = (col) => COL_LABEL[col.key] || (col.header ? titleCase(col.header).slice(0, 28) : col.key);

/** A design takeoff's size ([w, d] / [dia] / [w, d, 'o']) as the shop writes it. */
export function sizeWords(a) {
  if (!Array.isArray(a) || !a.length) return '';
  if (a.length === 1) return `${a[0]}Ø`;
  return `${a[0]}×${a[1]}${a[2] === 'o' ? ' FO' : ''}`;
}

/**
 * What a run's labels say it is made of (round 7: "SA-AL-DW"): "Aluminum; double wall (piece 1 of 2)" - '' when they
 * say nothing.
 */
export function madeWords(r) {
  const MAT = { aluminum: 'Aluminum', stainless: 'Stainless', galvanized: 'Galvanized', black_iron: 'Black iron' };
  const WALL = { double: 'double wall', lined: 'lined' };
  const walls = Array.isArray(r?.walls) ? r.walls : [];
  const parts = [];
  if (MAT[r?.fab?.material]) parts.push(MAT[r.fab.material]);
  for (const w of Object.keys(WALL)) {
    const at = walls.map((x, i) => (x === w ? i + 1 : 0)).filter(Boolean);
    if (!at.length) continue;
    parts.push(at.length === walls.length ? WALL[w] : `${WALL[w]} (piece${at.length > 1 ? 's' : ''} ${at.join(', ')} of ${walls.length})`);
  }
  return parts.join('; ');
}

/** A run's sizes, one entry per change along it: "12×10 > 10×8 > 8Ø". */
export function sizesWords(sizes) {
  const out = [];
  for (const s of sizes || []) { const w = sizeWords(s); if (w && w !== out[out.length - 1]) out.push(w); }
  return out.join(' > ');
}

/** Groups of equal sizes along a run: [{ from, to, size }] (piece indexes). */
function sizeGroups(sizes) {
  const g = [];
  (sizes || []).forEach((s, i) => {
    const last = g[g.length - 1];
    if (last && JSON.stringify(last.size) === JSON.stringify(s)) last.to = i;
    else g.push({ from: i, to: i, size: s });
  });
  return g;
}

/**
 * A size typed by the user ("12x10", "12 x 10", "12×10", 12"x10", "10Ø", "10 dia", 8" DIA, "24x12 FO") as a design size
 * array, or null. The whole text must be the size: "-12x10" or "12x10x8" is no size (a schedule's own cell may carry
 * more words: sizeOf reads those).
 */
export function sizeArrOf(text) {
  const t = String(text || '').trim().toUpperCase().replace(/[“”″]/g, '"');
  if (!t) return null;
  let m = /^(\d+(?:\.\d+)?)\s*"?\s*[X×*]\s*(\d+(?:\.\d+)?)\s*"?\s*(FO|OVAL)?$/.exec(t);
  if (m) {
    const w = +m[1], d = +m[2];
    if (!(w > 0 && d > 0)) return null;
    return m[3] ? [Math.max(w, d), Math.min(w, d), 'o'] : [w, d];
  }
  m = /^(\d+(?:\.\d+)?)\s*"?\s*(?:Ø|DIA\.?|ROUND|RD)?$/.exec(t);
  return m && +m[1] > 0 ? [+m[1]] : null;
}

/**
 * A run's new sizes from the text typed: one size for the whole run, one per change along it (as the list
 * shows them), or one per piece. -> sizes array, or a sentence saying what is wrong.
 */
export function runSizesFrom(text, sizes) {
  const parts = String(text || '').split(/>|→|,/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return 'Type a size, e.g. 12x10 or 10Ø';
  const arrs = parts.map(sizeArrOf);
  const bad = parts.find((p, i) => !arrs[i]);
  if (bad) return `"${bad}" is not a size (write 12x10, 10Ø or 24x12 FO)`;
  const n = sizes.length;
  if (arrs.length === 1) return sizes.map(() => arrs[0]);
  const groups = sizeGroups(sizes);
  if (arrs.length === groups.length) {
    const out = sizes.slice();
    groups.forEach((g, k) => { for (let i = g.from; i <= g.to; i++) out[i] = arrs[k]; });
    return out;
  }
  if (arrs.length === n) return arrs;
  if (groups.length === 1 && n === 1) return 'This run is one size: type one size, e.g. 14x10';
  return `This run has ${groups.length === 1 ? 'one size' : `${groups.length} sizes`} along it: type one size for all of it${groups.length > 1 ? `, or ${groups.length} (one per change)` : ''}${n !== groups.length ? `, or ${n} (one per piece)` : ''}`;
}

/**
 * What is wrong with a value typed for field `f` (null when it is fine): the checks the engine makes of what it reads
 * (a number, a whole number for a count, inside its range, a size), a type letter on the air device schedule, a size
 * that reads whole, the character of a glyph. ctx: { airTypes } (the set's air device schedule).
 */
export function fieldError(f, text, row, { airTypes = null } = {}) {
  const t = String(text ?? '').trim();
  if (f.rule) { const err = cellError(f.rule, t, f.label); if (err) return err; }
  if (f.type === 'num' && t && t !== '-' && t !== '--') {
    const parts = t.split('/').map((p) => numOf(p));
    if (parts.some((v) => v == null)) return `${f.label}: "${t}" is not a number`;
    if (parts.some((v) => v < 0)) return `${f.label}: ${t} is below zero`;
  }
  if (f.type === 'letter' && t) {
    const letters = Object.keys(airTypes || {});
    if (letters.length && !letters.includes(t.toUpperCase())) return `${f.label}: "${t}" is on no air device schedule of the set (${letters.sort().join(', ')})`;
  }
  // (a schedule's own column checks its sizes as the reader does: "12x12/8"Ø", a neck square over round, is one)
  if (f.type === 'size' && t && !f.rule && !sizeArrOf(t)) return `${f.label}: "${t}" is not a size (write 24 x 24, 8" DIA or 10Ø)`;
  if (f.type === 'sizes') { const s = runSizesFrom(t, row.sizes || []); if (typeof s === 'string') return s; }
  if (f.type === 'char' && !t) return 'Type the character it is';
  if (f.type === 'char' && [...t].length > 2) return 'Type the one character it is (or two, for a ligature)';
  return null;
}

/** Feet and inches to the nearest inch: 23'-4". */
export function feetWords(ft) {
  const inch = Math.round((Number(ft) || 0) * 12);
  return `${Math.floor(inch / 12)}'-${inch % 12}"`;
}

/** Where a run starts or ends, in words. */
function endWords(e) {
  if (!e) return '';
  switch (e.k) {
    case 'tap': return `tap on ${e.on}`;
    case 'drop': return e.grille ? `to ${e.grille}` : /down/i.test(e.note || '') ? 'duct down' : 'to a grille';
    case 'vav_out': return `${e.tag} outlet`;
    case 'vav_in': return `${e.tag} inlet`;
    case 'cap': return 'end cap';
    case 'riser': return /down/i.test(e.note || '') ? 'duct down' : 'duct up';
    case 'unit': return e.tag ? `on ${e.tag}` : 'on a unit';
    default: return e.existing ? 'meets existing duct' : e.note ? `open (${e.note})` : 'open end';
  }
}

/** The characters read on a sheet: { read, total }. */
function charsOf(sheet) {
  const total = (sheet.fonts || []).reduce((n, f) => n + (f.glyphs || 0), 0);
  return { read: Math.max(0, total - (sheet.unknown || 0)), total };
}

const box4 = (b) => (Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) ? [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])] : null);

/** A schedule row's id: the schedule and its tag (its place when two rows share a tag). */
const schedRowId = (si, r, ri, seen) => {
  const base = `s${si}:${r.tag}`;
  const n = (seen.get(base) || 0) + 1;
  seen.set(base, n);
  return n === 1 ? base : `${base}#${ri}`;
};

/**
 * The review screen's lists from a reading (readSet's result). -> { sheets, lists, byId }
 *   sheet = { n, number, title, kind, kindWord, read (taken for the takeoff), chars: { read, total }, textMode, views }
 *   list  = { id, group: 'schedules' | 'plans' | 'text', kind, label, title, unit, sheets, page, box, columns, rows }
 *   row   = { id, list, label, page, sheet, box, line, cells, fields, status0: 'read' | 'check', why }
 */
export function buildModel(result, { file = '' } = {}) {
  const sheets = result.sheets.map((s) => ({
    n: s.n, number: s.number || `p. ${s.n}`, title: s.title || '', kind: s.kind, kindWord: KIND_WORD[s.kind] || 'Other',
    // (a sheet of no kind read for the takeoff that holds a schedule read: taken for its schedule)
    read: READ_KINDS.has(s.kind) || (result.schedules || []).some((x) => x.page === s.n), chars: charsOf(s), linework: !!s.linework, textScore: s.textScore,
    glyphText: (s.fonts || []).some((f) => f.mode === 'glyph' && f.glyphs > 0), views: s.views || [], w: s.w, h: s.h,
    ocr: s.ocr || null,
    // (engine 1.20) drawn turned on its page (the turn that read it upright), a text layer set aside as broken
    turned: s.turned || 0, layer: s.layer || null,
    // (0.68.0) why no plan view of it was read ('' when one was), and the plans marked on it (Read a Duct Plan)
    planWhy: s.planWhy || '', marked: (s.views || []).filter((v) => v.manual).length,
  }));
  const sheetOf = new Map(sheets.map((s) => [s.n, s]));
  const lists = [];

  // ── the schedules ──
  const labels = scheduleLabels(result.schedules);
  result.schedules.forEach((s, si) => {
    const id = `s${si}`;
    const first = s.columns[0]?.key || 'tag';
    const label = labels[si];
    const want = KEY_COLS[s.kind] || [];
    const shown = [s.columns[0], ...want.map((k) => s.columns.find((c) => c.key === k)).filter(Boolean)];
    for (const c of s.columns) {
      if (shown.length >= 6) break;
      if (!shown.includes(c) && !/served|notes|model|mfr/.test(c.key)) shown.push(c);
    }
    const columns = shown.filter(Boolean).slice(0, 6).map((c, i) => ({ key: c.key, label: i === 0 ? 'Tag' : colLabel(c), num: c.type !== 'text' && c.type !== 'size' }));
    const fields = s.columns.map((c, i) => ({ key: c.key, label: i === 0 ? 'Tag' : (c.header ? titleCase(c.header) : c.key), type: c.type === 'int' || c.type === 'num' || c.type === 'nums' ? 'num' : c.type === 'size' ? 'size' : 'text', rule: c.key }));
    const seen = new Map();
    const rows = s.rows.map((r, ri) => ({
      id: schedRowId(si, r, ri, seen), list: id, label: r.tag, page: s.page, sheet: s.sheet, box: box4(r.box), line: null,
      // (its tag as the engine made it: a numbered row under "No. HC-X" is HC-2, not the bare 2 its cell holds - round 7)
      cells: { ...r.cells, [first]: r.tag || r.cells[first] }, fields, status0: r.flags.length ? 'check' : 'read',
      why: r.flags.map((f) => f.text), where: `${s.sheet} ${s.title}`.trim(),
    }));
    lists.push({
      id, group: 'schedules', kind: s.kind, label, title: s.title || label.toUpperCase(), unit: s.kind === 'air_device' ? 'types' : 'rows',
      sheets: [s.sheet], page: s.page, box: box4(s.box), columns, rows,
    });
  });

  // ── the plan views (as the engine read them: the review's edits apply on top) ──
  const designs = result.plans.map((plan) => designTakeoff(result, plan, { file }));
  const planRows = { devices: [], runs: [], vavs: [], rooms: [], marks: [], symbols: [] };
  result.plans.forEach((plan, pi) => {
    const d = designs[pi];
    // (back in the engine's sheet points, as everything else outlined: the sheet view turns them onto the page - not
    // origin_pt, the same corner on the page unturned: on a sheet shown turned the outline landed elsewhere, round 7)
    const ppf = d.sheet.pt_per_ft, [ox, oy] = designOrigin(plan);
    const pt = ([x, y]) => [ox + x * ppf, oy + y * ppf];
    const where = `${plan.sheet} ${plan.view.title}`.trim();
    const viewTag = plan.view.mark ? `${plan.sheet} / ${plan.view.mark}` : plan.sheet;
    // where each device's tag and its words are (an unsure OCR word there puts the device to check: markOcrChecks)
    const tagBoxes = (t) => {
      const b = box4(t.bbox);
      const dev = b && (plan.devices || []).find((x) => Math.abs(x.cx - (b[0] + b[2]) / 2) < 2 && Math.abs(x.cy - (b[1] + b[3]) / 2) < 2);
      const tag = dev && Number.isInteger(dev.tag) ? plan.tags?.[dev.tag] : null;
      return tag ? [tag.word, tag.cfmWord, tag.typWord].filter(Boolean).map((w) => [w.x0, w.y0, w.x1, w.y1]) : [];
    };
    // (the devices left out as existing - round 7, a renovation - listed left out: Accept puts one in the takeoff)
    for (const [t, old] of [...d.terminals.map((x) => [x, false]), ...(d.existing_terminals || []).map((x) => [x, true])]) {
      const at = result.airTypes?.[t.type];
      planRows.devices.push({
        textBoxes: tagBoxes(t),
        id: `p${pi}:${old ? 'te' : 't'}:${t.src}`, list: 'devices', label: t.tag, page: plan.page, sheet: plan.sheet, plan: pi, box: box4(t.bbox), line: null,
        cells: { tag: t.tag, type: t.type || '', cfm: t.cfm == null ? '' : String(t.cfm), room: t.room || '', vav: t.vav || '', sys: t.sys, sheet: viewTag, neck: at?.neckIn ? `${at.neckIn}Ø` : '', how: t.how || '' },
        fields: [
          { key: 'type', label: 'Type', type: 'letter', hint: 'The letter in its tag, as on the air device schedule' }, { key: 'cfm', label: 'CFM', type: 'num', rule: 'cfm' },
          { key: 'room', label: 'Room', type: 'text' }, { key: 'vav', label: 'VAV box', type: 'text', hint: 'The VAV box it is fed from (supply only)' },
        ],
        status0: old ? 'omitted' : t.confidence === 'confirmed' ? 'read' : 'check',
        why: old ? t.flags.slice() : t.confidence === 'confirmed' ? [] : (t.flags?.length ? t.flags.slice() : [t.cfm == null ? 'no CFM was read for it' : 'the reading needs a look']),
        where,
      });
    }
    for (const r of d.runs) {
      const lenFt = r.pts.slice(1).reduce((a, q, k) => a + Math.hypot(q[0] - r.pts[k][0], q[1] - r.pts[k][1]), 0);
      const line = r.pts.map(pt);
      const xs = line.map((p) => p[0]), ys = line.map((p) => p[1]);
      planRows.runs.push({
        id: `p${pi}:r:${r.src}`, list: 'runs', label: r.id, page: plan.page, sheet: plan.sheet, plan: pi,
        box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], line,
        cells: { id: r.id, sys: r.sys, size: sizesWords(r.sizes), len: feetWords(lenFt), from: endWords(r.start), to: endWords(r.end), sheet: viewTag, made: madeWords(r) },
        sizes: r.sizes, fields: [{ key: 'sys', label: 'System', type: 'sys' }, { key: 'size', label: 'Sizes', type: 'sizes' }],
        status0: r.confidence === 'confirmed' ? 'read' : 'check',
        why: r.confidence === 'confirmed' ? [] : [r.note || 'a size carried from a neighbor, or drawn without a label'],
        where,
      });
    }
    // the dampers and access panels marked on the ducts (on their runs as accessories)
    for (const r of d.runs) {
      (r.acc || []).forEach((a, k) => {
        const [x, y] = pt(a.xy);
        const half = ppf;
        planRows.marks.push({
          id: `p${pi}:a:${r.src}.${k}`, list: 'marks', label: a.mark, page: plan.page, sheet: plan.sheet, plan: pi,
          box: [x - half, y - half, x + half, y + half], line: null,
          cells: { mark: a.mark, what: accessoryLabel(a.type), run: r.id, size: sizesWords(r.sizes), sheet: viewTag },
          fields: [],
          status0: a.flag ? 'check' : 'read', why: a.flag ? [a.flag] : [], where,
        });
      });
    }
    for (const v of d.vavs) {
      planRows.vavs.push({
        id: `p${pi}:v:${v.src}`, list: 'vavs', label: v.tag, page: plan.page, sheet: plan.sheet, plan: pi, box: box4(v.bbox), line: null,
        cells: { tag: v.tag, max: v.cfm == null ? '' : String(v.cfm), min: v.min == null ? '' : String(v.min), inlet: v.inlet == null ? '' : `${v.inlet}`, sheet: viewTag },
        fields: [{ key: 'max', label: 'Max CFM', type: 'num', rule: 'cooling_cfm_max' }, { key: 'min', label: 'Min CFM', type: 'num', rule: 'cooling_cfm_min' }, { key: 'inlet', label: 'Inlet', type: 'num', rule: 'inlet_dia_in', hint: 'Round inlet, inches' }],
        status0: v.confidence === 'confirmed' ? 'read' : 'check',
        why: v.confidence === 'confirmed' ? [] : ['its tag is on no VAV schedule'],
        where,
      });
    }
    // the legend's symbols found on the view (engine/legend.js): one row each, by the legend's own words
    (plan.symbols || []).forEach((sy, k) => {
      const sure = sy.hit >= sy.n;
      const own = new Set(result.legend?.[sy.li]?.words || []);
      const letters = (sy.words || []).filter((t) => own.has(t));
      planRows.symbols.push({
        id: `p${pi}:sy:${k}`, list: 'symbols', label: sy.name, page: plan.page, sheet: plan.sheet, plan: pi, box: box4(sy.box), line: null,
        cells: { name: sy.name, letters: [...new Set(letters)].join(' '), turned: sy.rot ? `${Math.round(sy.rot)}°${sy.mirror ? ' mirrored' : ''}` : (sy.mirror ? 'mirrored' : ''), sheet: viewTag },
        fields: [],
        status0: sure ? 'read' : 'check', why: sure ? [] : [`${sy.hit} of its ${sy.n} lines found here`], where,
      });
    });
    const rmBox = new Map((plan.rooms || []).map((rm) => [`${rm.number}|${rm.name}`, rm.tagBox]));
    d.rooms.forEach(([number, name], ri) => {
      planRows.rooms.push({
        id: `p${pi}:rm:${ri}`, list: 'rooms', label: number, page: plan.page, sheet: plan.sheet, plan: pi, box: box4(rmBox.get(`${number}|${name}`)), line: null,
        cells: { number, name, sheet: viewTag },
        fields: [{ key: 'number', label: 'Number', type: 'text' }, { key: 'name', label: 'Name', type: 'text' }],
        status0: 'read', why: [], where,
      });
    });
  });
  const planList = (id, label, title, columns, unit) => {
    const rows = planRows[id];
    if (!rows.length) return;
    lists.push({
      id, group: 'plans', kind: id, label, title, unit, columns, rows,
      sheets: [...new Set(rows.map((r) => r.sheet))], page: rows[0].page, box: box4(result.plans[rows[0].plan]?.region),
    });
  };
  planList('devices', 'Air devices', 'AIR DEVICES ON THE PLANS', [
    { key: 'tag', label: 'Tag' }, { key: 'type', label: 'Type' }, { key: 'cfm', label: 'CFM', num: true }, { key: 'room', label: 'Room' },
    { key: 'vav', label: 'VAV' }, { key: 'sheet', label: 'Sheet' }], 'devices');
  planList('runs', 'Duct runs', 'DUCT RUNS ON THE PLANS', [
    { key: 'id', label: 'Run' }, { key: 'sys', label: 'Sys' }, { key: 'size', label: 'Size' }, { key: 'len', label: 'Length', num: true },
    { key: 'to', label: 'To' }, { key: 'sheet', label: 'Sheet' }], 'runs');
  planList('vavs', 'VAV boxes (plans)', 'VAV BOXES ON THE PLANS', [
    { key: 'tag', label: 'Tag' }, { key: 'max', label: 'Max CFM', num: true }, { key: 'min', label: 'Min', num: true },
    { key: 'inlet', label: 'Inlet', num: true }, { key: 'sheet', label: 'Sheet' }], 'boxes');
  planList('rooms', 'Rooms', 'ROOMS ON THE PLANS', [{ key: 'number', label: 'Number' }, { key: 'name', label: 'Name' }, { key: 'sheet', label: 'Sheet' }], 'rooms');
  planList('marks', 'Dampers & access', 'DAMPERS, ACCESS PANELS AND COILS ON THE DUCTS', [
    { key: 'mark', label: 'Mark' }, { key: 'what', label: 'What' }, { key: 'run', label: 'Run' }, { key: 'size', label: 'Duct' }, { key: 'sheet', label: 'Sheet' }], 'marks');
  planList('symbols', 'Legend symbols', 'THE LEGEND\'S SYMBOLS ON THE PLANS', [
    { key: 'name', label: 'Symbol' }, { key: 'letters', label: 'Letters' }, { key: 'turned', label: 'Turned' }, { key: 'sheet', label: 'Sheet' }], 'symbols');

  // ── characters no font names (the glyph library learns them), and the ones it read in this set ──
  const glyphBox = (u) => {
    const s = u.at?.size || 8;
    const [ux, uy] = Number.isFinite(u.at?.dx) && Number.isFinite(u.at?.dy) && (u.at.dx || u.at.dy) ? [u.at.dx, u.at.dy] : [1, 0];
    // the glyph's box: along its baseline about a character wide, up about a cap height (any text angle)
    const vx = -uy, vy = ux;
    const P = (a, b) => [u.at.x + ux * a + vx * b, u.at.y + uy * a + vy * b];
    const pts = [P(-0.1 * s, -0.25 * s), P(0.8 * s, -0.25 * s), P(0.8 * s, 0.95 * s), P(-0.1 * s, 0.95 * s)];
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const glyphRow = (u, list, extra) => ({
    // a character the library read is named by it; one not read by its outline's key (it has no other name yet)
    id: `${list === 'glyphs' ? 'g' : 'gl'}:${u.key}`, list, label: u.char ? `Character "${u.char}"` : `Character ${u.key}`, page: u.at?.page || 1, sheet: sheetOf.get(u.at?.page)?.number || '',
    box: glyphBox(u), line: null, key: u.key,
    cells: { char: u.char || '', count: String(u.count), sheets: u.sheets.join(', '), font: String(u.font || '').replace(/^[A-Z]{6}\+/, '') },
    fields: [{ key: 'char', label: 'Character', type: 'char', hint: 'The character it is: learned for every set' }],
    where: u.sheets.join(', '), ...extra,
  });
  const glyphRows = (result.unknownGlyphs || []).map((u) => glyphRow(u, 'glyphs', { status0: 'check', why: ['no font of the set says what this character is'] }));
  const libRows = (result.libraryGlyphs || []).map((u) => glyphRow(u, 'library', { status0: 'read', why: [], learned: true }));
  const glyphCols = [{ key: 'char', label: 'Is' }, { key: 'count', label: 'Times', num: true }, { key: 'font', label: 'Font' }, { key: 'sheets', label: 'Sheets' }];
  if (glyphRows.length) {
    lists.push({
      id: 'glyphs', group: 'text', kind: 'glyphs', label: 'Characters', title: 'CHARACTERS NOT READ', unit: 'characters',
      columns: glyphCols, rows: glyphRows, sheets: [...new Set(glyphRows.flatMap((r) => r.cells.sheets.split(', ')))], page: glyphRows[0].page, box: null,
    });
  }
  if (libRows.length) {
    lists.push({
      id: 'library', group: 'text', kind: 'glyphs', label: 'From the library', title: 'CHARACTERS THE GLYPH LIBRARY READ', unit: 'characters',
      columns: glyphCols, rows: libRows, sheets: [...new Set(libRows.flatMap((r) => r.cells.sheets.split(', ')))], page: libRows[0].page, box: null,
    });
  }

  // what uses a word OCR was not sure of is to check (engine/ocr.js), saying which word and how sure
  markOcrChecks(lists, result.ocrLow || []);
  const byId = new Map();
  for (const l of lists) for (const r of l.rows) byId.set(r.id, r);
  return { sheets, lists, byId, listOf: new Map(lists.map((l) => [l.id, l])) };
}

/**
 * (round 9, #83) The addendum compare's changes as a list of the review (engine/compare.js compareSets): a row a change,
 * outlined where it is on the revision's sheet, each to check until it is accepted (the takeoff brought up to date).
 */
export function changesList(changes, { file = '' } = {}) {
  const GROUP = { sheet: 'Sheet', schedule: 'Schedule', run: 'Duct line', device: 'Air device', box: 'VAV box' };
  const KIND = { added: 'New', removed: 'Gone', resized: 'Resized', changed: 'Changed', moved: 'Moved' };
  const seen = new Map();
  const rows = changes.map((c) => {
    // (its id from what it says, so an accept stays with it when the sets are compared again)
    let h = 0;
    for (const ch of `${c.group}|${c.kind}|${c.sheet}|${c.what}`) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    const base = `chg:${h.toString(36)}`;
    const k = (seen.get(base) || 0) + 1;
    seen.set(base, k);
    return {
      id: k > 1 ? `${base}.${k}` : base, list: 'changes', label: `${KIND[c.kind] || c.kind}: ${GROUP[c.group] || c.group}`, page: c.old ? null : c.page ?? null, sheet: c.sheet || '',
      box: box4(c.box), line: null, cells: { kind: KIND[c.kind] || c.kind, group: GROUP[c.group] || c.group, sheet: c.sheet || '', what: c.what }, fields: [], status0: 'check', why: [],
      where: c.old ? `${c.sheet} (the earlier set only)` : `${c.sheet || ''} ${c.view || ''}`.trim(),
    };
  });
  return {
    id: 'changes', group: 'changes', kind: 'changes', label: 'Changes', title: `CHANGES SINCE ${String(file).toUpperCase()}`.trim(), unit: 'changes',
    sheets: [...new Set(changes.map((c) => c.sheet).filter(Boolean))], page: rows.find((r) => r.page != null)?.page ?? null, box: null,
    columns: [{ key: 'kind', label: 'Change' }, { key: 'group', label: 'What' }, { key: 'sheet', label: 'Sheet' }, { key: 'what', label: 'Details' }], rows,
  };
}

/** (engine 1.20) How a sheet drawn turned on its page was read, in words ('' when it was not). */
export function turnedWords(s, { short = false } = {}) {
  const t = { 90: 'its text running up the page', 180: 'upside down', 270: 'its text running down the page' }[s?.turned];
  if (!t) return '';
  // (the status bar keeps its hints short, as its counts are; the sheet's tooltip says which way)
  return short ? 'turned on its page: read upright' : `drawn turned on its page (${t}): read the right way up`;
}

/** What OCR did on a sheet, in words ('' when its text read without it). */
export function ocrWords(s) {
  const o = s?.ocr;
  if (!o) return s?.linework ? 'its text is drawn as lines: it needs OCR' : '';
  const why = { scan: 'a scan', lines: 'its text is drawn as lines', outlines: 'its text is drawn as outlines', dead: 'its fonts name no characters', broken: 'its text layer does not match the letters drawn' }[o.why] || 'its text has no characters';
  // a scan: its words, and its schedules' rules read from the picture (no lines to find devices, duct runs or rooms by)
  if (o.done) return `${why}: read by OCR, ${countWords(o.words, 'word')}${o.low ? `, ${o.low} under ${OCR_SURE}% sure` : ''}${o.why === 'scan' ? ' - its words and its schedules (their rules from the picture): devices and ducts need the drawing\'s lines' : ''}`;
  return `${why}: it needs OCR${o.error ? ` (${o.error})` : ''}`;
}

/** Distance from a point to a polyline (page points). */
function toLine(px, py, line) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
    best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
  }
  return best;
}

/**
 * Rows that rest on a word OCR read with less than OCR_SURE certainty go to check, with the word and how sure it was
 * first in their reasons: a row whose box holds the word (a schedule row, a room), a tag or device with the word within
 * a tag's reach or among its tag's words (`textBoxes`: the letter, the CFM, TYP n), a duct run with the word along it
 * (its size label). In place. Pure.
 */
export function markOcrChecks(lists, low) {
  if (!low?.length) return;
  for (const l of lists) {
    if (l.group === 'glyphs') continue;
    for (const r of l.rows) {
      if (!r.box || r.page == null) continue;
      const pad = r.line ? 0 : l.group === 'schedules' ? 1 : 14;
      const hits = low.filter((w) => {
        if (w.page !== r.page) return false;
        const cx = (w.box[0] + w.box[2]) / 2, cy = (w.box[1] + w.box[3]) / 2;
        if ((r.textBoxes || []).some((b) => cx >= b[0] - 1 && cx <= b[2] + 1 && cy >= b[1] - 1 && cy <= b[3] + 1)) return true;
        if (r.line) return toLine(cx, cy, r.line) <= Math.max(12, (w.box[3] - w.box[1]) * 2);
        return cx >= r.box[0] - pad && cx <= r.box[2] + pad && cy >= r.box[1] - pad && cy <= r.box[3] + pad;
      });
      if (!hits.length) continue;
      r.status0 = 'check';
      r.why = [...hits.slice(0, 3).map((w) => `read by OCR: "${w.t}" (${w.conf}% sure)`), ...(r.why || [])];
      r.ocr = hits.map((w) => w.t);
    }
  }
}

/** A system from words an AI may use ("supply" is SA). -> one of SYSTEMS | null */
export function systemOf(text) {
  const t = String(text || '').toUpperCase().trim();
  if (SYSTEMS.includes(t)) return t;
  if (/SUPPLY/.test(t)) return 'SA';
  if (/RETURN/.test(t)) return 'RA';
  if (/EXHAUST/.test(t)) return 'EA';
  if (/OUTSIDE|OUTDOOR/.test(t)) return 'OA';
  if (/TRANSFER/.test(t)) return 'TA';
  return null;
}

/** An item of the review that the user vouched for (accepted, or edited by hand, not filled in by the AI). */
export const trusted = (it) => !!it && !it.omit && (it.s === 'accepted' || (it.s === 'edited' && !it.ai));

/** A row as the review leaves it: { status: 'read' | 'check' | 'accepted' | 'edited' | 'omitted', cells, why, it }. */
export function effective(row, review) {
  const it = review?.items?.[row.id] || null;
  const cells = it?.cells ? { ...row.cells, ...it.cells } : row.cells;
  if (!it) return { status: row.status0, cells, why: row.why, it: null };
  if (it.omit) return { status: 'omitted', cells, why: ['left out of the takeoff'], it };
  if (it.ai && it.s !== 'accepted') return { status: 'check', cells, why: ['values from the AI: check them, then Accept'], it };
  return { status: it.s === 'edited' ? 'edited' : 'accepted', cells, why: [], it };
}

/** (0.87.0) Done by AI control (an AI app, not the person): the item carries by: 'ai'. */
export const doneByAi = (review, row) => review?.items?.[row.id]?.by === 'ai';

/** How many of the rows AI control checked, left out or changed (by: 'ai'). */
export const aiCount = (rows, review) => rows.reduce((n, r) => n + (review?.items?.[r.id]?.by === 'ai' ? 1 : 0), 0);

/** Rows still to check: { total, check } of a list (or of the rows given). */
export function countOf(rows, review) {
  let check = 0, total = 0;
  for (const r of rows) {
    const st = effective(r, review).status;
    if (st === 'omitted') continue;
    total++;
    if (st === 'check') check++;
  }
  return { total, check };
}

/** Changes `review` for `row`: { s, cells, omit, ai } merged (cells only where they differ from the reading). */
export function setItem(review, row, patch) {
  const items = { ...(review.items || {}) };
  const prev = items[row.id] || {};
  const next = { ...prev, ...patch, t: new Date().toISOString() };
  if (patch.cells) {
    const cells = {};
    for (const [k, v] of Object.entries({ ...(prev.cells || {}), ...patch.cells })) if (String(v ?? '') !== String(row.cells[k] ?? '')) cells[k] = String(v ?? '');
    if (Object.keys(cells).length) next.cells = cells; else delete next.cells;
  }
  if (!next.omit) delete next.omit;
  if (!next.ai) delete next.ai;
  if (!next.by) delete next.by; // (0.87.0: a person's accept or edit takes the AI badge away)
  items[row.id] = next;
  return { ...review, items };
}

/** The reading back as it was for `row` (its edits and status forgotten). */
export function clearItem(review, row) {
  const items = { ...(review.items || {}) };
  delete items[row.id];
  return { ...review, items };
}

/** A fresh review of a set (none kept yet). */
export const newReview = (engine) => ({ v: REVIEW_VERSION, engine, items: {}, threads: {} });

/** A review kept on disk, made safe to use (anything else: a fresh one). */
export function cleanReview(r, engine) {
  if (!r || typeof r !== 'object' || r.v !== REVIEW_VERSION || !r.items || typeof r.items !== 'object') return newReview(engine);
  const items = {};
  for (const [k, v] of Object.entries(r.items)) {
    if (!v || typeof v !== 'object' || !['accepted', 'edited'].includes(v.s)) continue;
    const it = { s: v.s, t: typeof v.t === 'string' ? v.t : '' };
    if (v.cells && typeof v.cells === 'object') it.cells = Object.fromEntries(Object.entries(v.cells).filter(([, x]) => typeof x === 'string').map(([a, b]) => [a, b.slice(0, 500)]));
    if (v.omit) it.omit = true;
    if (v.ai && typeof v.ai === 'object') it.ai = { model: String(v.ai.model || '').slice(0, 120), at: String(v.ai.at || '') };
    if (v.by === 'ai') it.by = 'ai'; // (0.87.0) done by AI control: badged AI on the review list
    items[k] = it;
  }
  const threads = {};
  for (const [k, list] of Object.entries(r.threads && typeof r.threads === 'object' ? r.threads : {})) {
    if (!Array.isArray(list)) continue;
    threads[k] = list.filter((x) => x && typeof x === 'object').slice(-12).map((x) => ({ q: String(x.q || '').slice(0, 2000), a: String(x.a || '').slice(0, 4000), model: String(x.model || '').slice(0, 120), at: String(x.at || ''), ...(['stopped', 'quiet', 'cut'].includes(x.end) ? { end: x.end } : {}) }));
  }
  // a review made on another engine's reading: the duct runs were read anew (their row ids name runs by the order
  // the engine found them), so checks of runs no longer point at the same runs - they go; the rest stays
  let stale = 0;
  if (r.engine && engine && r.engine !== engine) {
    for (const k of Object.keys(items)) if (/^p\d+:r:/.test(k)) { delete items[k]; stale++; }
    for (const k of Object.keys(threads)) if (/^p\d+:r:/.test(k)) delete threads[k];
  }
  const out = { v: REVIEW_VERSION, engine: engine || r.engine, items, threads };
  if (stale) out.staleRuns = stale;
  // the layers: show as layers on, colour on, the hidden layers, the reviewer's marks (a line or word put in another layer)
  if (r.layers && typeof r.layers === 'object') {
    const ly = r.layers;
    const marks = {};
    for (const [pg, list] of Object.entries(ly.marks && typeof ly.marks === 'object' ? ly.marks : {})) {
      if (!/^\d+$/.test(pg) || !Array.isArray(list)) continue;
      const ok = list.filter((m) => m && typeof m === 'object' && (m.k === 'p' || m.k === 'w') && Number.isInteger(m.i) && m.i >= 0 && typeof m.c === 'string').slice(-2000)
        .map((m) => ({ k: m.k, i: m.i, c: m.c.slice(0, 40), ...(typeof m.was === 'string' ? { was: m.was.slice(0, 40) } : {}), ...(typeof m.fp === 'string' && m.fp ? { fp: m.fp.slice(0, 200) } : {}), t: String(m.t || '') }));
      if (ok.length) marks[pg] = ok;
    }
    out.layers = { on: !!ly.on, colour: !!ly.colour, hidden: Array.isArray(ly.hidden) ? ly.hidden.filter((x) => typeof x === 'string').slice(0, 100) : [], marks };
  }
  if (r.sendView && typeof r.sendView === 'object') out.sendView = { plan: Number(r.sendView.plan) || 0 };
  if (Array.isArray(r.sendPicks)) out.sendPicks = [...new Set(r.sendPicks.filter((n) => Number.isInteger(n) && n >= 0))].slice(0, 500);
  // (0.68.0) the plans marked on its sheets (Read a Duct Plan): page -> [{ box (sheet points), ptPerFt, scale, title, t }]
  const sp = cleanSheetPlans(r.sheetPlans);
  if (sp) out.sheetPlans = sp;
  return out;
}

/** (0.68.0) The plans marked on a set's sheets, as kept: page -> [{ box, ptPerFt, scale, title, t }] | null (none). */
export function cleanSheetPlans(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  for (const [pg, list] of Object.entries(v)) {
    if (!/^\d+$/.test(pg) || !Array.isArray(list)) continue;
    const ok = list.filter((m) => m && Array.isArray(m.box) && m.box.length === 4 && m.box.every((x) => Number.isFinite(Number(x))) && Number(m.ptPerFt) > 0 && Number(m.ptPerFt) < 200).slice(0, 20)
      .map((m) => ({ box: m.box.map(Number), ptPerFt: Number(m.ptPerFt), scale: String(m.scale || '').slice(0, 40), title: String(m.title || '').slice(0, 120), t: String(m.t || '') }));
    if (ok.length) out[pg] = ok;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * (0.68.0) The review's checks kept with their plan views when the plans read change (a plan marked or taken away moves
 * the others' numbers): row and thread ids p<i>:... renumbered by the view they belong to (its page, title and place),
 * those of a view no longer read dropped. before / after: the readings' plans.
 */
export function remapPlanItems(review, before, after) {
  if (!review || !Array.isArray(before) || !Array.isArray(after)) return review;
  const id = (p) => `${p.page}|${p.view?.title || ''}|${(p.region || []).slice(0, 2).map((v) => Math.round(v / 20)).join(',')}`;
  const at = new Map();
  after.forEach((p, i) => { if (!at.has(id(p))) at.set(id(p), i); });
  const to = new Map();
  before.forEach((p, i) => { if (at.has(id(p))) to.set(i, at.get(id(p))); });
  if (before.length === after.length && [...to].length === before.length && [...to].every(([a, b]) => a === b)) return review;
  const move = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      const m = /^p(\d+):(.*)$/.exec(k);
      if (!m) { out[k] = v; continue; }
      const j = to.get(Number(m[1]));
      if (j != null) out[`p${j}:${m[2]}`] = v;
    }
    return out;
  };
  const out = { ...review, items: move(review.items), threads: move(review.threads) };
  if (review.sendView && to.has(review.sendView.plan)) out.sendView = { plan: to.get(review.sendView.plan) };
  if (Array.isArray(review.sendPicks)) {
    const kept = review.sendPicks.filter((n) => to.has(n)).map((n) => to.get(n));
    if (kept.length || !review.sendPicks.length) out.sendPicks = kept; else delete out.sendPicks; // every pick gone with its plan view: every sheet again
  }
  return out;
}

/** The review with one more question and answer of Ask AI for `row` (the row's status is not changed by it). */
export function addThread(review, row, entry) {
  const threads = { ...(review.threads || {}) };
  threads[row.id] = [...(threads[row.id] || []), entry].slice(-12);
  return { ...review, threads };
}

/** The review with Ask AI's conversation for `row` forgotten (Start Over). */
export function clearThread(review, row) {
  const threads = { ...(review.threads || {}) };
  delete threads[row.id];
  return { ...review, threads };
}

// ───────────────────────────── what the review makes of the reading ─────────────────────────────

/** A design takeoff with the review's edits of plan view `pi`: devices, runs, VAV boxes and rooms. */
function patchDesign(d, pi, items, airTypes) {
  const it = (kind, src) => items[`p${pi}:${kind}:${src}`];
  const vouch = (o, i) => {
    if (!i) return o;
    if (trusted(i)) { o.confidence = 'confirmed'; if (Array.isArray(o.flags)) o.flags = []; } else if (i.ai) { o.confidence = 'review'; if (Array.isArray(o.flags)) o.flags = [...o.flags, 'values from the AI (not checked)']; }
    return o;
  };
  const out = { ...d, sheet: { ...d.sheet }, flags: (d.flags || []).filter((f) => !LOOK_FLAG.test(f)) };
  // (a device left out as existing that the review put back - accepted or edited, not left out - goes in with the rest)
  const back = (d.existing_terminals || []).filter((t) => { const i = it('te', t.src); return i && !i.omit; }).map((t) => ({ t, i: it('te', t.src) }));
  out.terminals = [...d.terminals.filter((t) => !it('t', t.src)?.omit).map((t) => ({ t, i: it('t', t.src) })), ...back].map(({ t, i }) => {
    if (!i) return t;
    const c = i.cells || {};
    const o = { ...t, flags: [...(t.flags || [])] };
    // (put back from the existing ones: new work now)
    if (o.existing) { delete o.existing; o.flags = o.flags.filter((f) => !/^existing: /.test(f)); }
    if ('type' in c) {
      o.type = c.type.trim().toUpperCase();
      const at = airTypes?.[o.type];
      if (at) { o.sys = SYS_OF_SERVICE[at.service] || o.sys; o.neck = at.neckIn ?? undefined; }
      if (o.sys !== 'SA') o.vav = null;
    }
    if ('cfm' in c) o.cfm = numOf(c.cfm);
    if ('room' in c) o.room = c.room.trim() || undefined;
    if ('vav' in c) o.vav = c.vav.trim() || null;
    return vouch(o, i);
  });
  delete out.existing_terminals;
  const gone = new Set(d.runs.filter((r) => it('r', r.src)?.omit).map((r) => r.id));
  out.runs = d.runs.filter((r) => !gone.has(r.id)).map((r) => {
    const i = it('r', r.src);
    let o = r;
    if (i) {
      const c = i.cells || {};
      o = { ...r };
      if ('sys' in c && SYSTEMS.includes(c.sys)) o.sys = c.sys;
      if ('size' in c) { const s = runSizesFrom(c.size, r.sizes); if (Array.isArray(s)) { o.sizes = s; o.note = ''; } }
      vouch(o, i);
    }
    // a run that tapped into one left out now ends open there
    for (const end of ['start', 'end']) if (o[end]?.k === 'tap' && gone.has(o[end].on)) o = { ...o, [end]: { k: 'open', note: `taps into ${o[end].on}, left out` } };
    // its dampers / access panels: one left out goes; one accepted loses its "check"
    if (r.acc?.length) {
      const acc = r.acc.map((a, k) => ({ a, i: it('a', `${r.src}.${k}`) })).filter(({ i }) => !i?.omit).map(({ a, i }) => (i && trusted(i) && a.flag ? (({ flag, ...rest }) => rest)(a) : a));
      o = { ...o };
      if (acc.length) o.acc = acc; else delete o.acc;
    }
    return o;
  });
  out.vavs = d.vavs.filter((v) => !it('v', v.src)?.omit).map((v) => {
    const i = it('v', v.src);
    if (!i) return v;
    const c = i.cells || {};
    const o = { ...v };
    if ('max' in c) o.cfm = numOf(c.max);
    if ('min' in c) o.min = numOf(c.min);
    if ('inlet' in c) o.inlet = numOf(c.inlet);
    return vouch(o, i);
  });
  out.rooms = d.rooms.map((rm, ri) => {
    const i = it('rm', ri);
    if (!i) return rm;
    if (i.omit) return null;
    const c = i.cells || {};
    return [('number' in c ? c.number : rm[0]).trim(), ('name' in c ? c.name : rm[1]).trim(), rm[2], rm[3]];
  }).filter(Boolean);
  const look = out.runs.filter((r) => r.confidence === 'review').length;
  if (look) out.flags.push(lookFlag(look));
  return out;
}

/**
 * The reading with the review applied: schedules as edited (rows left out dropped, a row's values read again from
 * its edited cells), the takeoff schedules and air device types from them, and each plan view's design takeoff with
 * its edits. -> { result, designs }
 */
export function reviewed(result, review, { file = '' } = {}) {
  const items = review?.items || {};
  const schedules = result.schedules.map((s, si) => {
    const seen = new Map();
    const rows = [];
    const first = s.columns[0]?.key || 'tag';
    s.rows.forEach((r, ri) => {
      const i = items[schedRowId(si, r, ri, seen)];
      if (i?.omit) return;
      if (!i) { rows.push(r); return; }
      const cells = { ...r.cells, ...(i.cells || {}) };
      const { values, flags } = readCells(s.columns, cells);
      // (its tag as typed; a row edited elsewhere keeps the engine's tag - HC-2, not the bare 2 of its cell)
      const typed = i.cells && first in i.cells ? i.cells[first] : null;
      rows.push({ ...r, tag: String(typed ?? r.tag).trim() || r.tag, cells, values, flags: trusted(i) ? [] : i.ai ? [...flags, { key: '', text: 'values from the AI (not checked)' }] : flags });
    });
    return { ...s, rows };
  });
  const airTypes = airTypesOf(schedules);
  const out = { ...result, schedules, takeoffSchedules: takeoffSchedules(schedules), airTypes };
  const designs = result.plans.map((plan, pi) => patchDesign(designTakeoff(out, plan, { file }), pi, items, airTypes));
  return { result: out, designs };
}

/** Plan views to send, in words: [{ i, label, devices, runs }]. */
export function planChoices(result, designs = null) {
  // (counted as sent when the reviewed designs are given: the runs the list shows, not the engine's every stretch -
  // round 7: "23 runs" offered for a view whose list had 13, after some were left out)
  return result.plans.map((p, i) => ({
    i, page: p.page, sheet: p.sheet,
    label: `${p.sheet} · ${p.view.title}${p.view.scaleRead ? ` (drawn at ${p.view.scaleRead}, titled ${p.view.scale})` : p.view.scale ? ` (${p.view.scale})` : ''}`,
    devices: designs?.[i] ? designs[i].terminals.length : (p.devices || []).length,
    runs: designs?.[i] ? designs[i].runs.length : (p.runs || []).length,
  }));
}

/**
 * What a send offers: the sheets, each one takeoff of its plan views (a view drawn at another scale on a sheet is one of
 * its own: sheetGroups). [{ i, plans: [plan index...], page, sheet, label, devices, runs }]
 */
export function sheetChoices(result, designs = null) {
  const views = planChoices(result, designs);
  return sheetGroups(result.plans).map((g, i) => {
    const vs = g.plans.map((pi) => views[pi]);
    if (vs.length === 1) return { ...vs[0], i, plans: g.plans };
    const ps = g.plans.map((pi) => result.plans[pi]);
    const scale = ps[0].view.scaleRead || ps[0].view.scale;
    return {
      i, plans: g.plans, page: g.page, sheet: g.sheet,
      label: `${g.sheet} · ${g.title || ps.map((p) => p.view.title).join(' + ')} (${vs.length} plan views${scale ? `, ${scale}` : ''})`,
      devices: vs.reduce((a, v) => a + v.devices, 0), runs: vs.reduce((a, v) => a + v.runs, 0),
    };
  });
}

/** The rows of every list to check, in the order the screen lists them. */
export function rowsToCheck(model, review) {
  const out = [];
  for (const l of model.lists) for (const r of l.rows) if (effective(r, review).status === 'check') out.push(r);
  return out;
}

export { sizeText, r1 };
