// Read the spec (0.90.0, the shop drawing plan's update 6; pure, Node-tested): the job's Division 23 duct sections, read
// for what a shop drawing carries - each duct system's pressure, seal and leakage classes, the leakage tests, the lightest
// gauge (or a gauge by duct width), the longest flex and where volume dampers go - each with its page and the spec's own
// words, for the person to accept into the job's standards and the construction table (specapply.js). A plain search of
// the spec's words: no AI, nothing leaves the PC. What it cannot read into a value but names one of those things is listed
// as found and not read, so nothing is passed over in silence.
//
//   readSpec(pages, { name }) -> { sections, findings, said, pages, read, noText }
//     pages: [{ n, w, h, lines: [{ t, x0, y0, x1, y1, size }] }] - each page's text lines in points, y DOWN from the
//       page's top left as it is shown (pdfsheet.js specText); n counts from 1
//     sections: [{ no: '23 31 13', title, from, to (pages), read }]  read: its words were searched (Division 23, or 15 of
//       the 1995 numbers, and not a piping, instrument or controls section); a PDF with no section numbers is read whole
//     findings: [finding] in the order the spec gives them; said: [{ kind, text, page, label, boxes }] (found, not read)
//     read: the pages searched; noText: pages with no text (scanned)
//   finding: { id, kind, page (n), label (the spec's own page number, '23 31 13 - 9'), section, text (the spec's words),
//       boxes: [{ n, box: [x0, y0, x1, y1] }] (the lines it was read from), ... by kind:
//     'system'  { sys: 'SA' | 'RA' | 'EA' | 'OA' | 'TA' | 'ALL' | null, side: 'up' | 'down' | 'cv' | null, other (words of a
//               system the table has no row for: kitchen exhaust, a mechanical room), words (the system as the spec names
//               it), values: { pressure: { v (in. wg), sign: 1 | -1 | 0 (either) }, seal: 'A', rect, round, oval } }
//     'scoped'  { what: 'seal' | 'leakage', rules: [{ value, shapes: ['rect', 'round', 'oval'], range, sys, side }] }
//               (a class by pressure range: "Seal Class A over 2-inch wg and B for the rest")
//     'test'    { scopes: [{ sys, side, range, percent }], pressure: { how: 'class' | 'design' | 'value', v, times },
//               notes: [words] }
//     'gauge'   { gauge: '26', words }  the lightest gauge for any duct
//     'gauges'  { rows: [{ upTo (in., Infinity for the rest), gauge }], range }  a gauge by the duct's longest side
//     'flex'    { ft }                  the longest flexible duct
//     'damper'  { runouts, branches }   volume dampers in every runout / at every branch take-off
//     'hangers' { ft, roundFt }         (0.91.0) the most duct hangers are spaced (feet): ft any duct (or rectangular),
//               roundFt round duct alone; either may be missing
//   range: { gt, ge, lt, le } (in. wg; any of them) - the pressure classes a rule is for
//
// The words read (SMACNA's HVAC Duct Construction Standards and HVAC Air Duct Leakage Test Manual name them; specs write
// them many ways): "Pressure Class: Positive 2-inch wg (500 Pa)", "2" w.g.", "1 in. W.C.", "+/- 1 inch water gauge",
// "Seal Class A", "Leakage Class for Rectangular: 12", "CL 6", outlines of PART / 1.1 / A. / 1. / a. / 1) / a), a table
// with a PRESSURE and a SEAL or LEAKAGE column, and the 1995 numbers (Section 15890). A system's sign, when the spec
// writes none, is the duct's own (return, exhaust and outside air negative), as the construction table writes it.

/** The SMACNA pressure classes (in. wg). */
export const SMACNA_CLASSES = [0.5, 1, 2, 3, 4, 6, 10];
/** Pa as the specs write them, to in. wg. */
const PA = { 125: 0.5, 250: 1, 500: 2, 750: 3, 1000: 4, 1500: 6, 2500: 10 };
/** The systems the construction table has rows for (shoptables.js). */
export const SPEC_SYSTEMS = ['OA', 'SA', 'RA', 'EA', 'TA'];

const r3 = (v) => Math.round(v * 1000) / 1000;
const cap = (s, n = 260) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** A line's text with the typography of a word processor made plain: quotes, primes, dashes, spaces, ligatures. */
export function plain(s) {
  return String(s ?? '')
    .replace(/[‘’‚′´`]/g, "'").replace(/[“”„″]/g, '"')
    .replace(/[‐-―−﹘﹣－]/g, '-').replace(/[    ]/g, ' ')
    .replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').replace(/ﬀ/g, 'ff').replace(/­/g, '')
    .replace(/\s+/g, ' ').trim();
}

// ───────────────────────────── numbers ─────────────────────────────

/** "1/2", "0.5", "1-1/2", "2" -> a number, else NaN. */
function num(t) {
  const s = String(t).trim();
  let m = /^(\d+)\s*-\s*(\d+)\/(\d+)$/.exec(s) || /^(\d+)\s+(\d+)\/(\d+)$/.exec(s);
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = /^(\d+)\/(\d+)$/.exec(s);
  if (m) return Number(m[1]) / Number(m[2]);
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

// a pressure written in water gauge: "2-inch wg", "2 in. w.g.", "2" W.C.", "4 inches water gauge", "1/2-inch wg"
const NUM = '(\\d+\\s*-\\s*\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?)';
const UNIT_WG = '(?:-|\\s)?\\s*(?:inch(?:es)?|in\\.?|")\\s*(?:of\\s+)?(?:w\\.?\\s?g\\.?|w\\.?\\s?c\\.?|wg\\b|wc\\b|water(?:\\s+(?:gauge|gage|column))?)';
const SIGN = '(positive\\s+or\\s+negative|negative\\s+or\\s+positive|\\+\\s*\\/\\s*-|±|positive|negative|\\+|-)?';
const WG_RE = new RegExp(`${SIGN}\\s*${NUM}${UNIT_WG}`, 'gi');
const PA_RE = new RegExp(`${SIGN}\\s*(\\d{3,4})\\s*Pa\\b`, 'gi');
const PCLASS_RE = new RegExp(`${SIGN}\\s*${NUM}\\s*(?:-|\\s)?\\s*(?:inch(?:es)?|in\\.?|")\\s+(?:\\(\\d+\\s*Pa\\)\\s*)?(?:positive\\s+|negative\\s+)?(?:static[\\s-]+)?pressure\\s+class`, 'gi');

const signOf = (w) => {
  const s = String(w || '').toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  if (/or|\/|±/.test(s)) return 0;
  if (s === '-' || s.startsWith('negative')) return -1;
  return 1;
};

/** Every pressure a text writes, in in. wg, in order: [{ v, sign: 1 | -1 | 0 | null (none written), at, end, t }]. */
export function pressuresIn(text) {
  const out = [];
  for (const m of text.matchAll(WG_RE)) {
    const v = num(m[2].replace(/\s+/g, ''));
    if (!(v > 0 && v <= 20)) continue;
    // ("1-1/2-inch" read as a number; a hyphen before a number joined to a word is no sign: "2- to 10-inch")
    let sg = m[1] ? signOf(m[1]) : null;
    if (m[1] === '-' && m.index > 0 && /[\w)]/.test(text[m.index - 1])) sg = null;
    out.push({ v, sign: sg, at: m.index, end: m.index + m[0].length, t: m[0].trim() });
  }
  for (const m of text.matchAll(PCLASS_RE)) {
    const v = num(m[2].replace(/\s+/g, ''));
    if (!(v > 0 && v <= 20) || out.some((p) => m.index < p.end && p.at < m.index + m[0].length)) continue;
    out.push({ v, sign: m[1] && m[1] !== '-' ? signOf(m[1]) : null, at: m.index, end: m.index + m[0].length, t: m[0].trim() });
  }
  for (const m of text.matchAll(PA_RE)) {
    const v = PA[Number(m[2])];
    if (!v) continue;
    // a Pa figure in brackets beside the inch one is the same pressure: kept once
    if (out.some((p) => Math.abs(p.end - m.index) < 4 || (m.index > p.at && m.index < p.end + 6))) continue;
    out.push({ v, sign: m[1] ? signOf(m[1]) : null, at: m.index, end: m.index + m[0].length, t: m[0].trim() });
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * The pressure classes a phrase limits a rule to: "over 2-inch wg" (gt), "2-inch wg or higher" (ge), "2-inch wg and
 * under" (le), "below 3-inch wg" (lt), "from 2- to 10-inch wg" (ge, le), "low pressure" (le 2), "medium pressure" (gt
 * 2, le 6), "high pressure" (gt 6) - the 1985 SMACNA names. -> range or null
 */
export function rangeIn(text) {
  const t = text;
  let m = new RegExp(`from\\s+${NUM}\\s*(?:-\\s*)?(?:inch(?:es)?|in\\.?|")?\\s*(?:-|to|through|thru)\\s+${NUM}${UNIT_WG}`, 'i').exec(t);
  if (m) return { ge: num(m[1].replace(/\s+/g, '')), le: num(m[2].replace(/\s+/g, '')) };
  const P = `${NUM}${UNIT_WG}`;
  m = new RegExp(`(?:above|over|higher\\s+than|greater\\s+than|more\\s+than|exceeding|in\\s+excess\\s+of)\\s+(?:a\\s+)?(?:pressure\\s+class\\s+of\\s+)?${P}`, 'i').exec(t);
  if (m) return { gt: num(m[1].replace(/\s+/g, '')) };
  m = new RegExp(`${P}\\s*(?:\\(\\d+\\s*Pa\\)\\s*)?(?:and|or)\\s+(?:higher|greater|more|above|over|up)`, 'i').exec(t);
  if (m) return { ge: num(m[1].replace(/\s+/g, '')) };
  m = new RegExp(`${P}\\s*(?:\\(\\d+\\s*Pa\\)\\s*)?(?:and|or)\\s+(?:under|less|lower|below)`, 'i').exec(t);
  if (m) return { le: num(m[1].replace(/\s+/g, '')) };
  m = new RegExp(`(?:up\\s+to(?:\\s+and\\s+including)?|not\\s+over|not\\s+exceeding|less\\s+than\\s+or\\s+equal\\s+to|lower\\s+than\\s+(?:and|or)\\s+equal\\s+to|at\\s+most)\\s+${P}`, 'i').exec(t);
  if (m) return { le: num(m[1].replace(/\s+/g, '')) };
  m = new RegExp(`(?:below|under|less\\s+than|lower\\s+than)\\s+${P}`, 'i').exec(t);
  if (m) return { lt: num(m[1].replace(/\s+/g, '')) };
  if (/\blow[\s-]+pressure\b/i.test(t)) return { le: 2 };
  if (/\bmedium[\s-]+pressure\b/i.test(t)) return { gt: 2, le: 6 };
  if (/\bhigh[\s-]+pressure\b/i.test(t)) return { gt: 6 };
  return null;
}

/** Whether a pressure class (in. wg, either sign) is in a range. */
export function inRange(range, v) {
  if (!range) return true;
  const a = Math.abs(v);
  if (!Number.isFinite(a)) return false;
  if (range.gt != null && !(a > range.gt + 1e-9)) return false;
  if (range.ge != null && !(a >= range.ge - 1e-9)) return false;
  if (range.lt != null && !(a < range.lt - 1e-9)) return false;
  if (range.le != null && !(a <= range.le + 1e-9)) return false;
  return true;
}

/** A range in words: 'over 2" W.C.', '2" W.C. and up', 'up to 2" W.C.'. */
export function rangeWords(range) {
  if (!range) return '';
  const w = (v) => `${v === 0.5 ? '1/2' : r3(v)}" W.C.`;
  const parts = [];
  if (range.ge != null && range.le != null) return `${w(range.ge)} to ${w(range.le)}`;
  if (range.gt != null && range.le != null) return `over ${w(range.gt)} up to ${w(range.le)}`;
  if (range.gt != null) parts.push(`over ${w(range.gt)}`);
  if (range.ge != null) parts.push(`${w(range.ge)} and up`);
  if (range.lt != null) parts.push(`under ${w(range.lt)}`);
  if (range.le != null) parts.push(`up to ${w(range.le)}`);
  return parts.join(', ');
}

// ───────────────────────────── systems ─────────────────────────────

const OTHER_EXHAUST = /\b(kitchen|grease|hoods?|dish\s*washer|dishwasher|fume|laborator(?:y|ies)|lab\s|shower|pool|natatorium|battery|hazardous|process|dryer|clothes|smoke|stair\s*pressur|elevator\s*pressur|spray\s*booth|paint)\b/i;
const MECH_ROOM = /\b(?:in|within|inside)\s+(?:the\s+)?mechanical(?:\s+equipment)?\s+rooms?\b/i;
const EXCEPT_ROOM = /\bexcept\s+(?:in\s+)?(?:the\s+)?mechanical(?:\s+equipment)?\s+rooms?\b/i;

/** The systems a text names, in order: [{ sys, at, words }] (sys: SPEC_SYSTEMS or 'ALL'). */
export function systemsIn(text) {
  const out = [];
  const add = (sys, m) => { if (!out.some((x) => x.at === m.index)) out.push({ sys, at: m.index, words: m[0] }); };
  for (const m of text.matchAll(/\b(?:outdoor|outside|fresh)[\s-]*air\b|\bO\.?\s?A\.?\s+duct/gi)) add('OA', m);
  for (const m of text.matchAll(/\breturn(?:[\s-]+air)?\b/gi)) add('RA', m);
  for (const m of text.matchAll(/\b(?:toilet\s+|general\s+|relief\s+)?exhaust(?:[\s-]+air)?\b/gi)) add('EA', m);
  for (const m of text.matchAll(/\btransfer(?:[\s-]+air)?\b/gi)) add('TA', m);
  for (const m of text.matchAll(/\bsupply(?:[\s-]+air)?\b/gi)) add('SA', m);
  for (const m of text.matchAll(/\b(?:all|every|each)\s+(?:of\s+the\s+)?(?:duct(?:s|work)?|duct\s+systems?|systems?)\b|\bductwork\s+(?:of\s+)?all\s+systems\b/gi)) add('ALL', m);
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Which side of the VAV boxes a supply duct is on, or what kind of system the table has no row for: 'up' (between the
 * fan and the boxes: "upstream of terminal units", "connected to variable-air-volume air-handling units", "medium
 * pressure supply from the air handling unit to the VAV boxes"), 'down' ("downstream of terminal units", "connected to
 * terminal units", runouts), 'cv' (constant volume), or other (words) -> { side, other } (either null)
 */
export function sideIn(text) {
  const t = text;
  const out = { side: null, other: null };
  const ex = OTHER_EXHAUST.exec(t);
  if (ex) out.other = ex[0].trim();
  else if (MECH_ROOM.test(t) && !EXCEPT_ROOM.test(t)) out.other = 'mechanical equipment rooms';
  const TU = '(?:air\\s+)?(?:terminal(?:\\s+units?|\\s+boxe?s?)?|vav(?:\\s+(?:terminal\\s+)?(?:units?|boxe?s?))?|boxes|(?:variable[\\s-]*air[\\s-]*volume|variable[\\s-]*volume)\\s+(?:terminal\\s+)?(?:units?|boxe?s?))';
  if (new RegExp(`\\b(?:upstream|before|ahead)\\s+(?:of\\s+)?(?:the\\s+)?${TU}`, 'i').test(t)
    || new RegExp(`\\b(?:from|between)\\s+(?:the\\s+)?(?:supply\\s+)?(?:fans?|air[\\s-]*handl(?:ing|er)s?(?:\\s+units?)?|ahus?|units?)\\s+(?:and|to)\\s+(?:the\\s+)?${TU}`, 'i').test(t)
    || /\b(?:connected\s+to|serving|from)\s+(?:the\s+)?(?:variable[\s-]*air[\s-]*volume|variable[\s-]*volume|vav)\s+(?:air[\s-]*handl(?:ing|er)s?|ahus?|units?\b(?!\s*(?:boxe?s?|terminal)))/i.test(t)
    || /\b(?:medium|high)[\s-]+pressure\s+supply\b/i.test(t)) out.side = 'up';
  else if (new RegExp(`\\b(?:downstream|after|beyond|leaving)\\s+(?:of\\s+)?(?:the\\s+)?${TU}`, 'i').test(t)
    || new RegExp(`\\bfrom\\s+(?:the\\s+)?${TU}\\s+to\\b`, 'i').test(t)
    || new RegExp(`\\b(?:connected\\s+to|serving)\\s+(?:the\\s+)?(?:fan[\\s-]*coil(?:\\s+units?)?|heat\\s+pumps?|furnaces?|${TU})`, 'i').test(t)
    || /\b(?:runouts?|branch\s+ducts?\s+to\s+(?:diffusers|outlets))\b/i.test(t)
    || /\blow[\s-]+pressure\s+supply\b/i.test(t)) out.side = 'down';
  else if (/\bconstant[\s-]*(?:air[\s-]*)?volume\b/i.test(t)) out.side = 'cv';
  return out;
}

// ───────────────────────────── the page ─────────────────────────────

const SECTION_NO = '((?:\\d{2}\\s?){2}\\d{2}(?:\\.\\d{2})?|\\d{5})';
const HEAD_RE = new RegExp(`^SECTION\\s+${SECTION_NO}\\b\\s*(?:[-:]\\s*)?(.*)$`, 'i');
const LABEL_RE = new RegExp(`(?:^|\\s)${SECTION_NO}\\s*-\\s*(\\d{1,3})(?:\\s|$)`);
const END_RE = /^END\s+OF\s+SECTION\b/i;
/** Sections not about duct (their words would be read wrong: a pressure gauge, a valve class, a pipe's flex). */
const NOT_DUCT = /\b(PIP(?:E|ING)|VALVES?|PUMPS?|BOILERS?|CHILLERS?|REFRIGERA|HYDRONIC|STEAM|CONDENSATE|FUEL|GAS\s+PIPING|GA(?:U)?GES|METERS|THERMOMETERS|INSTRUMENT|CONTROLS?|SEQUENCES?|PLUMBING|WATER\s+TREATMENT|COOLING\s+TOWERS?)\b/i;

/** "233113" / "23 31 13" / "15890" -> '23 31 13' / '15890'. */
export function sectionNo(t) {
  const s = String(t).replace(/\s+/g, '');
  if (/^\d{5}$/.test(s)) return s;
  const m = /^(\d{2})(\d{2})(\d{2})(\.\d{2})?$/.exec(s);
  return m ? `${m[1]} ${m[2]} ${m[3]}${m[4] || ''}` : String(t).trim();
}
const isDiv23 = (no) => /^23 /.test(no) || /^15\d{3}$/.test(no);

/** A page's lines in rows (one baseline each), top to bottom: [{ y0, y1, size, cells: [line] }]. */
function rowsOf(page) {
  const lines = (page.lines || []).filter((l) => plain(l.t)).map((l) => ({ ...l, t: plain(l.t), size: l.size || Math.max(4, l.y1 - l.y0) }));
  lines.sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2 || a.x0 - b.x0);
  const rows = [];
  for (const l of lines) {
    const cy = (l.y0 + l.y1) / 2;
    const r = rows[rows.length - 1];
    if (r && Math.abs(cy - (r.y0 + r.y1) / 2) < 0.45 * Math.min(r.size, l.size)) {
      r.cells.push(l);
      r.y0 = Math.min(r.y0, l.y0);
      r.y1 = Math.max(r.y1, l.y1);
      r.size = Math.max(r.size, l.size);
    } else rows.push({ y0: l.y0, y1: l.y1, size: l.size, cells: [l] });
  }
  for (const r of rows) r.cells.sort((a, b) => a.x0 - b.x0);
  return rows;
}
const rowText = (r) => r.cells.map((c) => c.t).join(' ');
const rowBox = (r) => [Math.min(...r.cells.map((c) => c.x0)), r.y0, Math.max(...r.cells.map((c) => c.x1)), r.y1];
/** A row of a table: cells far apart (more than 2 1/2 ems between them). */
const isTableRow = (r) => r.cells.length >= 2 && r.cells.some((c, i) => i > 0 && c.x0 - r.cells[i - 1].x1 > 2.5 * r.size);

// outline markers, level by kind: PART 0, 1.1 1, A. 2, 1. 3, a. 4, 1) 5, a) 6
const MARKERS = [
  [/^PART\s+\d+\b\s*[-:]?\s*/i, 0],
  [/^\d{1,2}\.\d{1,2}\s+(?=\S)/, 1],
  [/^[A-Z]\.\s+(?=\S)/, 2],
  [/^\d{1,2}\.\s+(?=\S)/, 3],
  [/^[a-z]\.\s+(?=\S)/, 4],
  [/^\(?\d{1,2}\)\s+(?=\S)/, 5],
  [/^\(?[a-z]\)\s+(?=\S)/, 6],
];
function markerOf(t) {
  for (const [re, level] of MARKERS) {
    const m = re.exec(t);
    if (m) return { level, marker: m[0].trim(), rest: t.slice(m[0].length).trim() };
  }
  return null;
}

/** The furniture of the pages: rows in the top and bottom bands repeated on many pages (headers, footers). */
function furnitureOf(pages, rowsBy) {
  const seen = new Map();
  const key = (t) => t.toUpperCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');
  const band = (p, r) => r.y1 < p.h * 0.085 || r.y0 > p.h * 0.915;
  for (const p of pages) {
    const keys = new Set();
    for (const r of rowsBy.get(p.n)) if (band(p, r)) keys.add(key(rowText(r)));
    for (const k of keys) seen.set(k, (seen.get(k) || 0) + 1);
  }
  const many = Math.max(3, Math.ceil(pages.length * 0.3));
  return (p, r) => {
    if (!band(p, r)) return false;
    const t = rowText(r);
    if (/^(?:page\s+)?\d{1,4}(?:\s+of\s+\d{1,4})?$/i.test(t) || LABEL_RE.test(` ${t} `)) return true;
    return (seen.get(key(t)) || 0) >= many;
  };
}

// ───────────────────────────── paragraphs ─────────────────────────────

/** The pages as an outline: sections, and the paragraphs of the ones read (see the header). */
export function specOutline(pages) {
  const rowsBy = new Map(pages.map((p) => [p.n, rowsOf(p)]));
  const furniture = furnitureOf(pages, rowsBy);
  const sections = [];
  const labels = new Map();
  const noText = pages.filter((p) => !(rowsBy.get(p.n) || []).length).map((p) => p.n);
  let cur = null;
  const open = (no, title, n) => {
    if (cur && cur.no === no) { if (!cur.title && title) cur.title = title; return; }
    cur = { no, title: title || '', from: n, to: n };
    sections.push(cur);
  };
  // pass 1: the sections, from their headings and the pages' footers (a page's own number: '23 31 13 - 9')
  for (const p of pages) {
    const rows = rowsBy.get(p.n) || [];
    for (const r of rows) {
      const t = rowText(r);
      if (!furniture(p, r)) continue;
      const m = LABEL_RE.exec(` ${t} `);
      if (m) {
        labels.set(p.n, `${sectionNo(m[1])} - ${m[2]}`);
        const before = t.slice(0, t.indexOf(m[1].trim())).replace(/[-|]\s*$/, '').trim();
        if (!cur || cur.no !== sectionNo(m[1])) open(sectionNo(m[1]), /[A-Z]{3}/.test(before) && before === before.toUpperCase() ? before : '', p.n);
        else if (!cur.title && /[A-Z]{3}/.test(before) && before === before.toUpperCase()) cur.title = before;
      }
    }
    for (let i = 0; i < rows.length; i++) {
      if (furniture(p, rows[i])) continue;
      const t = rowText(rows[i]);
      const h = HEAD_RE.exec(t);
      if (h) {
        let title = h[2].trim();
        if (!title && rows[i + 1] && rowText(rows[i + 1]) === rowText(rows[i + 1]).toUpperCase()) title = rowText(rows[i + 1]);
        open(sectionNo(h[1]), title.replace(/^[-:]\s*/, ''), p.n);
      }
    }
    if (cur) cur.to = p.n;
  }
  const anyNo = sections.length > 0;
  for (const s of sections) s.read = isDiv23(s.no) && !NOT_DUCT.test(s.title);
  const sectionAt = (n) => { let s = null; for (const x of sections) if (x.from <= n) s = x; return s; };
  // pass 2: the paragraphs of what is read, each with its outline level and its lines
  const paras = [];
  let last = null, lastMarked = 1, table = null;
  const read = new Set();
  for (const p of pages) {
    const sec0 = sectionAt(p.n);
    let sec = sec0;
    const rows = rowsBy.get(p.n) || [];
    let prevRow = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (furniture(p, r)) continue;
      const t = rowText(r);
      const h = HEAD_RE.exec(t);
      if (h) { sec = sections.find((s) => s.no === sectionNo(h[1])) || sec; last = null; table = null; prevRow = r; continue; }
      if (END_RE.test(t)) { last = null; table = null; prevRow = r; continue; }
      if (anyNo ? !sec?.read : false) { prevRow = r; continue; }
      read.add(p.n);
      const box = { n: p.n, box: rowBox(r) };
      const gap = prevRow ? r.y0 - prevRow.y1 : Infinity;
      prevRow = r;
      if (isTableRow(r)) {
        const cells = r.cells.map((c) => c.t);
        if (!table || gap > 2.2 * r.size) table = { head: null, level: (last && !last.row ? last.level : lastMarked) + 1 };
        const headish = cells.filter((c) => /\b(pressure|seal|leakage|class|system|service|duct|rect|round|oval|test)\b/i.test(c)).length >= 2 && !pressuresIn(t).length;
        if (!table.head && headish) { table.head = cells.map((c, k) => ({ t: c, x0: r.cells[k].x0, x1: r.cells[k].x1 })); }
        last = { id: paras.length, level: table.level, marker: '', text: t, cells: r.cells.map((c) => ({ t: c.t, x0: c.x0, x1: c.x1 })), head: table.head, row: true, header: table.head && headish, n: p.n, boxes: [box], section: sec };
        paras.push(last);
        continue;
      }
      table = null;
      const mk = markerOf(t);
      const caps = t === t.toUpperCase() && /[A-Z]{3}/.test(t) && t.length < 80;
      const joins = last && !last.row && !mk && !(caps && !last.caps) && gap < 1.9 * r.size && last.n === p.n
        || (last && !last.row && !mk && last.n !== p.n && i === rows.findIndex((x) => !furniture(p, x)) && !/[.:;]$/.test(last.text));
      if (joins) {
        last.text = /[a-z]-$/.test(last.text) && /^[a-z]/.test(t) ? last.text.slice(0, -1) + t : `${last.text} ${t}`;
        last.boxes.push(box);
        continue;
      }
      const level = mk ? mk.level : (caps ? Math.max(1, lastMarked) : lastMarked + 1);
      if (mk) lastMarked = mk.level;
      last = { id: paras.length, level, marker: mk?.marker || '', text: mk ? mk.rest : t, n: p.n, boxes: [box], section: sec, caps };
      paras.push(last);
    }
  }
  // each paragraph's parents (the outline above it)
  const stack = [];
  for (const q of paras) {
    while (stack.length && stack[stack.length - 1].level >= q.level) stack.pop();
    q.parents = stack.slice();
    if (!q.row) stack.push(q);
  }
  return { sections, paras, labels, noText, read: [...read].sort((a, b) => a - b), anyNo };
}

// ───────────────────────────── findings ─────────────────────────────

/** The clauses of a paragraph: split at "; " and between sentences. */
const clausesOf = (t) => t.split(/;\s+|(?<=[a-z0-9")])\.\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);

const CLASS_WORDS = /pressure[\s-]*class|static[\s-]*pressure[\s-]*class|pressure[\s-]*classification|\bconstruct(?:ed|ion)?\b|\brated\s+for\b|\bbuilt\s+for\b|\bbuild\s+(?:ducts?|ductwork)\s+for\b|duct\s+(?:construction\s+)?schedule|pressure\s+classes|\bdesigned\s+for\b/i;
const FAN_WORDS = /\b(?:fan|blower|external|total|available)\s+static\b|\bat\s+(?:the\s+)?scheduled\s+air\s*flow\b|\besp\b/i;
const TEST_WORDS = /\btest(?:s|ed|ing)?\b|\bpressuri[sz]/i;
const TEST_HEAD = /leak(?:age)?[\s-]*test|\btesting\b|pressure\s+test|\btests?\b[^.]*\bleak|field\s+quality\s+control|\bleakage\s+tests?\b/i;

/** The seal classes a text writes: [{ cls, at, def }] (def: a definition of the class - "Seal Class A: all joints..."). */
export function sealsIn(text) {
  const out = [];
  const re = /\b(?:(?:minimum\s+)?(?:SMACNA\s+)?seal(?:ing)?\s+class(?:ification)?\s*(?:of\s+)?[:\-]?\s*["']?([ABC])\b["']?|seal(?:ed|ing)?\s+(?:to|for|as)\s+(?:SMACNA\s+)?(?:seal\s+)?class\s+["']?([ABC])\b["']?|(?:SMACNA\s+)?class\s+["']?([ABC])["']?\s+seal(?:ing|ed)?\b)/gi;
  for (const m of text.matchAll(re)) {
    const cls = (m[1] || m[2] || m[3]).toUpperCase();
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 60);
    const def = /^\s*[:\-]\s*(?:all\s+)?(?:transverse|longitudinal|joints|seams|duct\s+wall)/i.test(after) || /^\s*[:\-]?\s*(?:means|requires|is\s+defined)/i.test(after);
    out.push({ cls, at: m.index, end: m.index + m[0].length, def });
  }
  return out;
}

const SHAPES = (t) => {
  const s = [];
  if (/\brect(?:angular|\.)?\b/i.test(t)) s.push('rect');
  if (/\b(?:round|spiral|circular)\b/i.test(t)) s.push('round');
  if (/\b(?:flat[\s-]*)?oval\b/i.test(t)) s.push('oval');
  return s;
};

/**
 * The leakage classes a text writes, each with the shapes and pressure classes it is for: "SMACNA Leakage Class for
 * Rectangular: 12", "Leakage Class 3 for round and flat-oval ducts", "Leakage Classification 3 for round and flat-oval
 * ducts, 12 for rectangular ducts in pressure classes up to 2-inch wg, and 6 for pressure classes from 2- to 10-inch wg",
 * "CL 6". -> [{ cls, shapes, range, at }]
 */
export function leakagesIn(text) {
  const out = [];
  const re = /\b(?:SMACNA\s+)?(?:duct\s+)?leakage\s+class(?:ification)?(?:es)?\b|\bC\.?L\.?\s*(?:=|:)?\s*(?=\d)/gi;
  const all = [...text.matchAll(re)];
  for (const [k, m] of all.entries()) {
    let rest = text.slice(m.index + m[0].length, all[k + 1]?.index ?? text.length).replace(/\s+and\s*$/i, '');
    // "for Rectangular: 12" (the shape before the number)
    const pre = /^\s*(?:for\s+)?([A-Za-z][A-Za-z\s,/-]{1,60}?)\s*:\s*(\d{1,2}(?:\.\d+)?)\b/.exec(rest);
    if (pre && SHAPES(pre[1]).length) {
      out.push({ cls: pre[2], shapes: SHAPES(pre[1]), range: null, at: m.index });
      continue;
    }
    // a list: "3 for round and flat-oval ducts, 12 for rectangular ducts in ..., and 6 for ..."
    rest = rest.replace(/^\s*(?:of|:|=|shall\s+be|is)?\s*/i, '');
    const stop = rest.search(/(?<=[a-z0-9")])\.\s|;\s|$/i);
    const seg = rest.slice(0, stop < 0 ? undefined : stop);
    const items = [...seg.matchAll(/(?:^|,\s*(?:and\s+)?|\s+and\s+)(\d{1,2}(?:\.\d+)?)\b((?:\s*\([^)]*\)|\s+for\b[^,]*?)?)(?=,\s*(?:and\s+)?\d|\s+and\s+\d|\s*$)/gi)];
    if (items.length) {
      for (const it of items) out.push({ cls: it[1], shapes: SHAPES(it[2]), range: rangeIn(it[2] || ''), at: m.index });
      continue;
    }
    const one = /^(\d{1,2}(?:\.\d+)?)\b/.exec(rest);
    if (one) out.push({ cls: one[1], shapes: SHAPES(rest.slice(0, 60)), range: null, at: m.index });
  }
  return out.filter((x) => Number(x.cls) >= 1 && Number(x.cls) <= 48);
}

const FT_RE = /(\d+(?:\.\d+)?)\s*(?:-\s*)?(feet|foot|ft\.?|'|inches|inch|in\.?|"|m\b|meters?|mm\b)(?:\s*-?\s*(\d+)\s*(?:"|in\.?|inches))?/i;
/** A length written in feet, inches or metres -> feet, else NaN. */
function feetOf(m) {
  const v = Number(m[1]);
  const u = m[2].toLowerCase();
  if (/^(feet|foot|ft|')/.test(u)) return v + (m[3] ? Number(m[3]) / 12 : 0);
  if (/^(inch|in|")/.test(u)) return v / 12;
  if (u === 'mm') return v / 304.8;
  if (/^m/.test(u)) return v / 0.3048;
  return NaN;
}

/** The longest flexible duct a text allows, in feet, else null. */
export function flexIn(text) {
  if (!/\bflex(?:ible)?\b/i.test(text) || /\b(?:conduit|cable|cord|hose|sprinkler|gas\s+connector|pipe|piping|plumbing)\b/i.test(text)) return null;
  // (0.91.0) how far apart its supports go is no length: "support flexible duct at intervals not exceeding 4 feet"
  if (/\b(?:intervals?|spaced|spacing|o\.?\s*c\.|on\s+cent(?:er|re)s?)\b/i.test(text) && !/\blength|\blong\b|\bruns?\b/i.test(text)) return null;
  const LIMIT = '(?:not\\s+(?:to\\s+)?exceed(?:ing)?|no\\s+(?:longer|more)\\s+than|(?:a\\s+)?maximum(?:\\s+length)?(?:\\s+of)?|max\\.?(?:\\s+length)?(?:\\s+of)?|limited\\s+to|shall\\s+not\\s+be\\s+(?:longer|more)\\s+than|not\\s+(?:be\\s+)?(?:longer|more)\\s+than|not\\s+over|up\\s+to|less\\s+than|limit(?:ed)?\\s+(?:flexible\\s+duct\\s+)?(?:runs?\\s+)?to)';
  let m = new RegExp(`${LIMIT}\\s*(?:a\\s+)?(?:length\\s+of\\s+)?${FT_RE.source}`, 'i').exec(text);
  if (m) { const ft = feetOf(m); if (ft > 0 && ft <= 30) return r3(ft); }
  m = new RegExp(`${FT_RE.source}\\s*(?:\\(\\s*\\d+(?:\\.\\d+)?\\s*m+\\s*\\)\\s*)?(?:in\\s+length\\s+)?(?:maximum|max\\.?|or\\s+less)\\b`, 'i').exec(text);
  if (m) { const ft = feetOf(m); if (ft > 0 && ft <= 30) return r3(ft); }
  m = new RegExp(`(?:maximum|max\\.?|longest)\\s+(?:flex(?:ible)?\\s+)?(?:duct\\s+)?(?:run(?:out)?\\s+)?length\\s*(?:of|:|=|is|shall\\s+be)?\\s*${FT_RE.source}`, 'i').exec(text);
  if (m) { const ft = feetOf(m); if (ft > 0 && ft <= 30) return r3(ft); }
  return null;
}

/**
 * (0.91.0) The most a text says duct hangers are spaced, in feet, else null: { ft } (any duct, or rectangular), { roundFt }
 * (round duct alone) or both. "Hangers spaced not more than 10'-0" on center", "supported at intervals not exceeding 8
 * feet", "a maximum of 8 ft apart", "rectangular duct 8 ft, round duct 12 ft"; never the 2 ft from an elbow or 4 ft from a
 * branch, a riser's support at each floor, flexible duct's supports or a pipe's.
 */
export function hangerIn(text) {
  const t = plain(text);
  if (!/\b(?:hang(?:ers?|ing)|hung|supports?|supported|supporting|straps?)\b/i.test(t)) return null;
  if (/\b(?:pipes?|piping|conduits?|cable\s+trays?|sprinklers?|plumbing)\b/i.test(t)) return null;
  const FT = FT_RE.source;
  const MM = '(?:\\(\\s*\\d+(?:\\.\\d+)?\\s*m+\\s*\\)\\s*)?';
  const BEFORE = '(?:not\\s+(?:to\\s+)?exceed(?:ing)?|(?:shall\\s+)?not\\s+(?:be\\s+)?(?:more|greater|over|farther|further)(?:\\s+apart)?\\s+than|not\\s+over|no\\s+(?:more|greater|farther|further)\\s+(?:apart\\s+)?than'
    + '|(?:at\\s+)?(?:a\\s+)?max(?:imum|\\.)?(?:\\s+(?:duct\\s+)?(?:hanger\\s+|support\\s+)?(?:spacing|intervals?|distance|centers?))?\\s*(?:of|:|=|is|shall\\s+be)?'
    + '|(?:hanger|support)\\s+spacing\\s*(?:of|:|=|is|shall\\s+be)|spaced(?:\\s+at)?|intervals?\\s+of|every)';
  const AFTER = '(?:o\\.?\\s*c\\.?|on\\s+cent(?:er|re)s?|apart|intervals?|spacing|max(?:imum|\\.)?)';
  const re = new RegExp(`${BEFORE}\\s*(?:a\\s+)?${FT}\\s*${MM}(?:${AFTER})?|${FT}\\s*${MM}(?:-\\s*)?${AFTER}`, 'gi');
  const SHAPE = /\b(round|spiral|circular|rectangular|rect\.|square|flat[\s-]+oval|oval)\b/gi;
  const shapeIn = (words) => { let k = null; for (const m of words.matchAll(SHAPE)) k = /^(?:round|spiral|circular)$/i.test(m[1]) ? 'round' : /oval/i.test(m[1]) ? 'oval' : 'rect'; return k; };
  let any = null, round = null;
  for (const c of t.split(/;\s*|(?<=[a-z0-9")\]])\.\s+(?=[A-Z])/)) {
    // (a riser's or a flexible duct's support is not the duct's hanger spacing)
    if (/\bflex(?:ible)?\b|\bvertical\b|\brisers?\b|\beach\s+floor\b|\bfloor\s+penetrations?\b/i.test(c)) continue;
    let last = 0, shape = null;
    for (const m of c.matchAll(re)) {
      const g = m[1] != null ? [m[0], m[1], m[2], m[3]] : [m[0], m[4], m[5], m[6]];
      const before = c.slice(Math.max(0, m.index - 40), m.index), after = c.slice(m.index + m[0].length, m.index + m[0].length + 60);
      // (metres first, the feet after them in brackets: "2.4 m (8 ft)" is the 8 ft)
      const feet = /^m/i.test(g[2]) ? /^\s*\(\s*(\d+(?:\.\d+)?)\s*(?:-\s*)?(feet|foot|ft\.?|')(?:\s*-?\s*(\d+)\s*(?:"|in\.?))?\s*\)/i.exec(after) : null;
      const ft = feetOf(feet || g);
      // (its duct's shape: "... for round duct" after the figure, else the words since the figure before it)
      const tail = /^\s*(?:\([^)]*\)\s*)?(?:o\.?\s*c\.?\s*)?(?:apart\s+)?(?:for|on|of|in)\s+(?:the\s+|all\s+)?(?:round|spiral|circular|rectangular|rect\.|square|flat[\s-]+oval|oval)\b[^,;]*/i.exec(after);
      const own = tail ? shapeIn(tail[0]) : shapeIn(c.slice(last, m.index));
      shape = own || shape;
      last = m.index + m[0].length + (tail ? tail[0].length : 0);
      // (within 2 ft of each elbow, 4 ft from a branch: where one goes, not how far apart)
      if (/\bwithin\s*(?:a\s+(?:maximum\s+|distance\s+)?(?:of\s+)?)?$/i.test(before) || /^\s*(?:max(?:imum|\.)?\s+)?(?:of|from)\s+(?:each|every|an?|the|all|any)?\s*(?:\w+\s+)?(?:elbows?|branch(?:es)?|fittings?|turns?|take[\s-]?offs?|changes?|ends?|connections?|transitions?|offsets?|equipment|diffusers?|registers?|grilles?|terminals?|boxes|units?|joints?|walls?|openings?)\b/i.test(after)) continue;
      if (!(ft >= 3 && ft <= 20)) continue;
      if (shape === 'round') round = Math.min(round ?? Infinity, ft);
      else any = Math.min(any ?? Infinity, ft);
    }
  }
  if (any == null && round == null) return null;
  return { ...(any != null ? { ft: r3(any) } : {}), ...(round != null ? { roundFt: r3(round) } : {}) };
}

/** The volume damper rule a text says, else null: { runouts, branches }. */
export function damperIn(text) {
  if (!/\b(?:volume|balancing|manual|opposed[\s-]*blade|splitter)\s+(?:volume\s+)?dampers?\b/i.test(text)) return null;
  let runouts = false, branches = false;
  // (clause by clause: "do not put them at the diffusers; put them at the branch take-off" says where they go)
  for (const c of text.split(/;\s+|(?<=[a-z0-9")])\.\s+(?=[A-Z])|,\s+(?:but|and)\s+(?=(?:install|provide|locate|place)\b)/i)) {
    if (/\b(?:do\s+not|don't|shall\s+not|never|no)\s+(?:\w+\s+){0,4}?(?:install|provide|use|place|locate)\b|\bnot\s+(?:be\s+)?(?:installed|provided|used|placed|located)\b/i.test(c)) continue;
    if (!/\b(?:install|provide|furnish|locate|place|required|shall\s+(?:be\s+)?(?:installed|provided|located|furnished|placed)|at|in)\b/i.test(c)) continue;
    const toDevices = /\bbranch\s+ducts?\s+to\s+(?:diffusers|registers|grilles|outlets)/i.test(c);
    if (!toDevices && /\bbranch(?:es)?\b|\bwhere\s+branches|(?:from|leaves?|off)\s+(?:a\s+|the\s+)?larger\s+ducts?|take[\s-]?offs?\b(?![^.]{0,30}\brun[\s-]?outs?\b)/i.test(c)) branches = true;
    if (toDevices || /\brun[\s-]?outs?\b|\beach\s+(?:supply\s+|return\s+|exhaust\s+)?(?:air\s+)?(?:diffuser|register|grille|outlet|inlet|air\s+device|terminal\s+device)s?\b|\b(?:diffusers|registers|grilles|outlets),?\s+(?:registers|grilles|and)\b/i.test(c)) runouts = true;
  }
  if (!branches && !runouts) return null;
  return { runouts: runouts || branches, branches };
}

/** The lightest gauge a text allows for duct, else null. */
export function gaugeIn(text) {
  if (!/\b(?:ga\.?|gauge|gage)\b/i.test(text)) return null;
  if (/\b(?:hangers?|straps?|supports?|brackets?|studs?|framing|wire|rods?|angles?|channel|screws?|pressure\s+ga(?:u)?ges?|dial|thermometers?)\b/i.test(text)) return null;
  const G = '(\\d{2})\\s*(?:-\\s*)?(?:ga\\.?|gauge|gage)\\b';
  let m = new RegExp(`(?:lighter|thinner|less)\\s+than\\s+${G}`, 'i').exec(text)
    || new RegExp(`(?:minimum(?:\\s+of)?|min\\.|at\\s+least|not\\s+(?:be\\s+)?less\\s+than|no\\s+less\\s+than|no\\s+lighter\\s+than|heavier\\s+than\\s+or\\s+equal\\s+to)\\s+${G}`, 'i').exec(text)
    || new RegExp(`${G}\\)?\\s*(?:\\(\\s*\\d?\\.\\d+\\s*(?:inch|in\\.?|mm)\\s*\\)\\s*)?(?:minimum|min\\.?|or\\s+heavier)\\b`, 'i').exec(text)
    || /\b(?:minimum|lightest)\s+(?:duct\s+)?(?:sheet[\s-]+metal\s+)?(?:ga(?:u)?ge|thickness)\s*(?:shall\s+be|is|of|:)?\s*(?:No\.\s*)?(\d{2})\b(?!\s*(?:"|in|inch|mm))/i.exec(text);
  if (!m) return null;
  const g = Number(m[1]);
  return g >= 10 && g <= 30 ? String(g) : null;
}

/** A gauge by width: a line of a gauge table ("13" to 30": 24 gauge", "Up to 12 in.: 26 ga", "Over 84": 18 gauge"). */
function gaugeRowIn(text) {
  const g = /(\d{2})\s*(?:-\s*)?(?:ga\.?|gauge|gage)\b/i.exec(text);
  if (!g || !(Number(g[1]) >= 10 && Number(g[1]) <= 30)) return null;
  const W = '(\\d{1,3})\\s*(?:"|in\\.?|inch(?:es)?)?';
  let m = new RegExp(`\\b(?:over|above|larger\\s+than|greater\\s+than|more\\s+than)\\s+${W}|${W}\\s*(?:and\\s+(?:over|larger|up|above|wider))`, 'i').exec(text);
  if (m) return { upTo: Infinity, from: Number(m[1] || m[2]), gauge: g[1] };
  m = new RegExp(`${W}\\s*(?:to|through|thru|-)\\s*${W}`, 'i').exec(text);
  if (m && Number(m[2]) > Number(m[1])) return { upTo: Number(m[2]), from: Number(m[1]), gauge: g[1] };
  m = new RegExp(`(?:up\\s+to|through|thru|to|less\\s+than|under|not\\s+over)\\s+(?:and\\s+including\\s+)?${W}`, 'i').exec(text);
  if (m) return { upTo: Number(m[1]), from: 0, gauge: g[1] };
  return null;
}

/** A finding's spec words: the paragraph, its marker kept, with the outline it is under (the nearest two). */
function wordsOf(p) {
  const head = p.parents.slice(-2).map((q) => `${q.marker ? `${q.marker} ` : ''}${q.text}`);
  return cap([...head, `${p.marker ? `${p.marker} ` : ''}${p.text}`].join(' › '), 320);
}

/** What the spec says, read into findings (see the header). */
export function readSpec(pages, { name = '' } = {}) {
  const ol = specOutline(Array.isArray(pages) ? pages : []);
  const { paras, labels } = ol;
  const findings = [];
  const said = [];
  const used = new Set();
  const labelOf = (n) => labels.get(n) || '';
  const base = (p, kind, extra = {}) => ({
    id: `${kind}${findings.length + 1}`, kind, page: p.n, label: labelOf(p.n), section: p.section ? `${p.section.no}${p.section.title ? ` ${p.section.title}` : ''}` : '',
    text: wordsOf(p), boxes: p.boxes.slice(), ...extra,
  });
  const mark = (p) => used.add(p.id);

  // the system a paragraph's values are for: its own words, else the outline above it (the nearest saying a system;
  // the side or kind from the nearest saying one). -> [{ sys, side, other, words, key }]
  const systemsOf = (p, clause) => {
    const mine = systemsIn(clause);
    const sd = sideIn(clause);
    if (mine.length) {
      // (a list of systems: "supply downstream of terminal units, return and exhaust ductwork" - the side is the
      // supply's; a kind of exhaust only its own)
      return mine.map((s, i) => {
        const tail = clause.slice(s.at, mine[i + 1]?.at ?? clause.length);
        const own = sideIn(tail);
        return { sys: s.sys, side: s.sys === 'SA' ? own.side || (mine.length === 1 ? sd.side : null) : null, other: own.other || (mine.length === 1 ? sd.other : null), words: s.words, key: `${p.id}:${s.sys}:${i}` };
      });
    }
    let sys = null, side = sd.side, other = sd.other, words = '', key = null;
    for (let i = p.parents.length - 1; i >= 0; i--) {
      const q = p.parents[i];
      const s = systemsIn(q.text);
      const d = sideIn(q.text);
      if (!side && !other && (d.side || d.other)) { side = d.side; other = d.other; key ??= `${q.id}`; }
      if (s.length) {
        sys = s[0].sys;
        words = [q.text, ...p.parents.slice(i + 1).map((x) => x.text)].join(' › ');
        key = key ? `${key}:${sys}` : `${q.id}:${sys}`;
        break;
      }
    }
    if (!sys && /\bduct/i.test(clause) && !/\b(?:supply|return|exhaust|outside|outdoor|transfer)\b/i.test(clause)) { sys = null; }
    return [{ sys, side: sys === 'SA' || !sys ? side : null, other, words: cap(words || clause, 140), key: key || `${p.id}` }];
  };

  const sysFinds = new Map(); // key -> the system finding being filled
  const addValue = (p, sysx, field, value) => {
    const k = `${sysx.key}|${sysx.sys}|${sysx.side}|${sysx.other}`;
    let f = sysFinds.get(k);
    if (f && f.values[field] !== undefined && JSON.stringify(f.values[field]) !== JSON.stringify(value)) {
      // a second value for the same system and column: a finding of its own (the person picks)
      f = null;
    }
    if (!f) {
      f = base(p, 'system', { sys: sysx.sys, side: sysx.side, other: sysx.other, words: sysx.words, values: {} });
      findings.push(f);
      sysFinds.set(k, f);
    } else if (!f.boxes.some((b) => p.boxes.includes(b))) {
      f.boxes.push(...p.boxes);
      f.text = cap(`${f.text} · ${p.marker ? `${p.marker} ` : ''}${p.text}`, 420);
    }
    f.values[field] = value;
  };

  // the test blocks: the paragraph that heads a leakage test, and everything under it
  const testRoot = (p) => {
    for (const q of p.parents) if (q.level >= 1 && TEST_HEAD.test(q.text)) return q;
    if (TEST_HEAD.test(p.text) && !CLASS_WORDS.test(p.text.replace(/pressure\s+class/gi, ''))) return p;
    return null;
  };
  const tests = new Map();

  // table rows: a row of a duct construction schedule (its header names PRESSURE, SEAL or LEAKAGE columns)
  for (const p of paras) {
    if (!p.row || p.header || !p.head) continue;
    const col = (re) => p.head.findIndex((h) => re.test(h.t));
    const cellAt = (k) => {
      if (k < 0) return '';
      const h = p.head[k];
      const hit = p.cells.filter((c) => c.x1 > h.x0 - 6 && c.x0 < h.x1 + 6);
      return hit.map((c) => c.t).join(' ');
    };
    const sysCell = p.cells[0]?.t || '';
    const systems = systemsIn(sysCell);
    if (!systems.length) continue;
    const sd = sideIn(sysCell);
    const sysx = { sys: systems[0].sys, side: systems[0].sys === 'SA' ? sd.side : null, other: sd.other, words: sysCell, key: `${p.id}` };
    const pcell = cellAt(col(/pressure/i));
    let pr = pressuresIn(pcell || p.text)[0];
    if (!pr && pcell) {
      const b = /^\s*([-+±]|\+\s*\/\s*-)?\s*(1\/2|\d+(?:\.\d+)?)\s*(?:"|in\.?|inch(?:es)?)?\s*$/.exec(pcell);
      if (b && SMACNA_CLASSES.includes(num(b[2]))) pr = { v: num(b[2]), sign: b[1] ? signOf(b[1]) : null };
    }
    if (pr) { addValue(p, sysx, 'pressure', { v: pr.v, sign: pr.sign ?? defaultSign(sysx.sys) }); mark(p); }
    const sc = /^\s*([ABC])\s*$/.exec(cellAt(col(/seal/i)));
    if (sc) { addValue(p, sysx, 'seal', sc[1]); mark(p); }
    const lk = col(/leak/i);
    if (lk >= 0) {
      const head = p.head[lk].t;
      const nums = (cellAt(lk).match(/\d{1,2}(?:\.\d+)?/g) || []);
      const shapes = SHAPES(head);
      const order = shapes.length ? shapes : ['rect', 'round', 'oval'];
      if (nums.length === 1 && !shapes.length) { for (const s of order) addValue(p, sysx, s, nums[0]); mark(p); }
      else nums.slice(0, order.length).forEach((v, i) => { addValue(p, sysx, order[i], v); mark(p); });
    }
    for (const s of ['rect', 'round', 'oval']) {
      const k = col(new RegExp(s === 'rect' ? '^rect' : s, 'i'));
      if (k >= 0 && k !== lk) { const v = /\d{1,2}/.exec(cellAt(k)); if (v) { addValue(p, sysx, s, v[0]); mark(p); } }
    }
  }

  // gauge tables: a run of paragraphs or rows each a width and a gauge, under the same heading
  for (let i = 0; i < paras.length; i++) {
    const rows = [];
    let j = i;
    for (; j < paras.length; j++) {
      const g = gaugeRowIn(paras[j].text);
      if (!g || (rows.length && paras[j].parents.at(-1) !== paras[i].parents.at(-1))) break;
      rows.push({ g, p: paras[j] });
    }
    if (rows.length >= 3) {
      const list = rows.map((x) => x.g).sort((a, b) => a.from - b.from);
      const ok = list.every((r, k) => k === 0 || r.from >= list[k - 1].from) && list.filter((r) => r.upTo === Infinity).length <= 1;
      if (ok) {
        const p0 = rows[0].p;
        const head = p0.parents.at(-1);
        const ctx = [head?.text || '', ...rows.map((x) => x.p.text)].join(' ');
        const f = base(p0, 'gauges', { rows: list.map((r) => ({ upTo: r.upTo, gauge: r.gauge })), range: rangeIn(head?.text || '') || rangeIn(ctx) });
        f.text = cap([head ? `${head.marker ? `${head.marker} ` : ''}${head.text}` : '', ...rows.map((x) => x.p.text)].filter(Boolean).join(' › '), 420);
        f.boxes = [...(head ? head.boxes : []), ...rows.flatMap((x) => x.p.boxes)];
        findings.push(f);
        for (const x of rows) mark(x.p);
        if (head) mark(head);
      }
      i = j - 1;
    }
  }

  for (const p of paras) {
    // (a table's rows were read with their columns, above)
    if (p.row && p.head) continue;
    const text = p.text;
    const ctxAll = [p.section?.title || '', ...p.parents.map((q) => q.text), text].join(' › ');
    const root = testRoot(p);
    // ── the leakage tests
    if (root && !p.row) {
      let t = tests.get(root.id);
      if (!t) {
        t = base(root, 'test', { scopes: [], pressure: null, notes: [] });
        t.boxes = [];
        t.text = '';
        tests.set(root.id, t);
        findings.push(t);
      }
      t.boxes.push(...p.boxes);
      if (!t.text.includes(text)) t.text = cap(`${t.text}${t.text ? ' › ' : ''}${p.marker ? `${p.marker} ` : ''}${text}`, 900);
      for (const c of clausesOf(text)) {
        const prs = pressuresIn(c);
        const sysl = systemsIn(c);
        const pct = /(\d{1,3})\s*(?:%|percent)/i.exec(c);
        const range = rangeIn(c);
        const verb = /\btest(?:s|ed|ing)?\b/i.test(c) || /test\s+the\s+following/i.test(p.parents.map((q) => q.text).join(' '));
        const isNote = /\binsulat|\bconceal|leakage\s+test\s+manual|\ballowable\s+leakage|leakage\s+shall\s+not\s+exceed|percent\s+of\s+(?:the\s+)?(?:system'?s?\s+)?(?:design\s+)?air\s*flow/i.test(c);
        // what is tested: a system or a pressure range, with how much of it
        if (verb && (sysl.length || range || pct) && !/\bnotice\b|\breport\b|\bsubmit\b|\bdisassemble\b/i.test(c)) {
          const sd = sideIn(c);
          const list = sysl.length ? sysl.map((s) => s.sys) : [null];
          for (const s of [...new Set(list)]) t.scopes.push({ sys: s && s !== 'ALL' ? s : null, side: s === 'SA' ? sd.side : null, range: range || null, percent: pct ? Number(pct[1]) : null });
          mark(p);
        }
        // at what pressure
        if (/\b(?:its|the|each|duct'?s?|system'?s?)\s+(?:own\s+)?(?:construction\s+)?pressure\s+class(?:ification)?\b|\bequal\s+to\s+(?:the\s+)?(?:duct'?s?\s+)?(?:construction\s+)?pressure\s+class/i.test(c) && TEST_WORDS.test(c)) {
          t.pressure = { how: 'class' }; mark(p);
        } else if (/\bmaximum\s+(?:system\s+)?design\s+(?:operating\s+)?pressure\b|\bdesign\s+(?:static\s+)?pressure\s+of\s+(?:the\s+)?system/i.test(c) && TEST_WORDS.test(c)) {
          if (!t.pressure) t.pressure = { how: 'design' }; mark(p);
        } else {
          const tm = /(\d+(?:\.\d+)?|\d+\s*-\s*1\/2)\s*(?:times|x)\s+(?:the\s+)?(?:duct'?s?\s+)?(?:construction\s+|design\s+)?(?:pressure|class)/i.exec(c);
          if (tm && TEST_WORDS.test(c)) { t.pressure = { how: 'class', times: num(tm[1].replace(/\s+/g, '')) }; mark(p); }
          else if (prs.length && /\b(?:test(?:ed)?\s+(?:at|to)|test\s+pressure|at\s+a\s+(?:test\s+)?pressure|pressure\s+test\b[^.]*\bat)\b/i.test(c) && !range) {
            t.pressure = { how: 'value', v: prs[prs.length - 1].v }; mark(p);
          } else if (prs.length && /\bpressure\s+test\b/i.test(c)) {
            // "Pressure test all medium pressure duct at 6" w.g." (a range and a value both)
            const at = /\bat\s+/i.exec(c.slice(c.search(/pressure\s+test/i)));
            const after = at ? pressuresIn(c.slice(c.search(/pressure\s+test/i) + at.index)) : [];
            if (after.length) { t.pressure = { how: 'value', v: after[0].v }; mark(p); }
          }
        }
        if (isNote) { t.notes.push(c.replace(/\.$/, '')); mark(p); }
      }
    }
    // (in a test block a pressure is the test's, not a class: its seal and leakage classes are still read)
    const inTest = !!root && !p.row;
    // ── the classes of each system
    for (const c of clausesOf(text)) {
      const seals = sealsIn(c).filter((s) => !s.def);
      const leaks = leakagesIn(c);
      const prs = pressuresIn(c);
      const classCtx = CLASS_WORDS.test(c) || CLASS_WORDS.test(ctxAll);
      const sysl = systemsOf(p, c);
      // seal or leakage classes by pressure range: one finding with its rules (resolved row by row)
      const ranged = (list, what) => {
        const pieces = list.map((s, i) => ({ s, txt: c.slice(i === 0 ? 0 : s.at, list[i + 1]?.at ?? c.length) }));
        const rules = pieces.map(({ s, txt }) => ({ value: what === 'seal' ? s.cls : s.cls, shapes: what === 'seal' ? [] : s.shapes, range: what === 'seal' ? rangeIn(txt) : s.range || rangeIn(txt), rest: /\b(?:the\s+rest|all\s+other|remaining|others|otherwise)\b/i.test(txt) }));
        return rules;
      };
      if (seals.length >= 2 || (seals.length === 1 && rangeIn(c) && !prs.some((x) => !rangeIn(c.slice(Math.max(0, x.at - 30), x.end + 30))))) {
        const rules = ranged(seals, 'seal');
        if (rules.some((r) => r.range || r.rest) && !(seals.length === 1 && sysl[0]?.sys && prs.length === 1 && !rangeIn(c.replace(prs[0].t, '')))) {
          findings.push(base(p, 'scoped', { what: 'seal', rules, sys: sysl[0]?.sys && sysl[0].sys !== 'ALL' ? sysl[0].sys : null, side: sysl[0]?.side || null }));
          mark(p);
          seals.length = 0;
        }
      }
      if (leaks.some((l) => l.range)) {
        findings.push(base(p, 'scoped', { what: 'leakage', rules: leaks.map((l) => ({ value: l.cls, shapes: l.shapes, range: l.range })), sys: sysl[0]?.sys && sysl[0].sys !== 'ALL' ? sysl[0].sys : null, side: sysl[0]?.side || null }));
        mark(p);
        leaks.length = 0;
      }
      if (inTest) prs.length = 0;
      if (!seals.length && !leaks.length && !(prs.length && classCtx)) continue;
      if (prs.length && FAN_WORDS.test(c)) continue;
      // (a seal or leakage class said of no system is said of every duct; a pressure of no system waits for the person)
      const sysl2 = sysl.map((sx) => (!sx.sys && !(prs.length && classCtx) ? { ...sx, sys: 'ALL' } : sx));
      for (const sx of sysl2) {
        if (prs.length && classCtx && !TEST_WORDS.test(c)) {
          // (a range's own figure - "over 2-inch wg" - is no class)
          const pr = prs.find((x) => !rangeIn(c.slice(Math.max(0, x.at - 40), x.end + 25))) || (rangeIn(c) ? null : prs[0]);
          if (pr) { addValue(p, sx, 'pressure', { v: pr.v, sign: pr.sign ?? defaultSign(sx.sys) }); mark(p); }
        }
        if (seals.length) { addValue(p, sx, 'seal', seals[0].cls); mark(p); }
        for (const l of leaks) {
          const shapes = l.shapes.length ? l.shapes : ['rect', 'round', 'oval'];
          for (const s of shapes) addValue(p, sx, s, l.cls);
          mark(p);
        }
      }
    }
    // ── flex, dampers, gauges
    const fx = flexIn(text);
    if (fx != null) { findings.push(base(p, 'flex', { ft: fx })); mark(p); }
    const dm = damperIn(text);
    if (dm) { findings.push(base(p, 'damper', dm)); mark(p); }
    // (0.91.0) the hanger spacing, in a duct section or said of duct
    const hs = hangerIn(text);
    if (hs && /\bduct|\bsheet\s+metal/i.test(ctxAll)) { findings.push(base(p, 'hangers', hs)); mark(p); }
    if (!used.has(p.id)) {
      const g = gaugeIn(text);
      const ductCtx = /\bduct|\bsheet\s+metal|\bgalvani[sz]ed|\bsheet\s+steel/i.test(ctxAll);
      if (g && ductCtx) {
        const sx = systemsOf(p, text)[0];
        findings.push(base(p, 'gauge', { gauge: g, sys: sx?.sys && sx.sys !== 'ALL' ? sx.sys : null, other: sx?.other || null }));
        mark(p);
      }
    }
  }
  // a test block that read nothing (a heading over unrelated words) is dropped
  for (const [k, t] of tests) {
    if (!t.scopes.length && !t.pressure && !t.notes.length) { findings.splice(findings.indexOf(t), 1); tests.delete(k); }
  }
  // what names one of the things read but was not read into a value
  const KEY = /\bpressure[\s-]*class|\bseal(?:ing)?\s+class|\bleakage\s+class|\bleak(?:age)?\s*test|\bflex(?:ible)?\s+duct|\b(?:volume|balancing)\s+dampers?|\bduct[^.]{0,40}\b(?:ga\.?|gauge|gage)\b/i;
  const HANGER_KEY = /\bhang(?:ers?|ing)\b[^.]{0,80}\b(?:spac(?:ed|ing)|intervals?|apart|o\.?\s*c\.|on\s+cent(?:er|re)s?)|\b(?:space|spac(?:ed|ing)|intervals?)\b[^.]{0,40}\bhangers?\b/i;
  for (const p of paras) {
    const hung = HANGER_KEY.test(p.text) && /\bduct|\bsheet\s+metal/i.test([p.section?.title || '', ...p.parents.map((q) => q.text), p.text].join(' '));
    if (used.has(p.id) || p.header || (!KEY.test(p.text) && !hung)) continue;
    if (sealsIn(p.text).some((s) => s.def)) continue;
    if (!/\d|\bclass\s+["']?[ABC]\b/i.test(p.text) || p.parents.some((q) => /\bsubmittals?\b|\bdefinitions?\b|\breferences?\b/i.test(q.text))) continue;
    if (!hung && /\b(?:hangers?|straps?|supports?|studs?|wire|rods?)\b/i.test(p.text) && !/\bclass\b|\bflex|\bdamper/i.test(p.text)) continue;
    const kind = /seal/i.test(p.text) ? 'seal' : /leak/i.test(p.text) ? 'leakage' : /flex/i.test(p.text) ? 'flex' : /damper/i.test(p.text) ? 'damper' : hung ? 'hangers' : /pressure/i.test(p.text) ? 'pressure' : 'gauge';
    said.push({ kind, text: wordsOf(p), page: p.n, label: labelOf(p.n), boxes: p.boxes.slice() });
    if (said.length >= 40) break;
  }
  for (let i = findings.length - 1; i > 0; i--) {
    const a = findings[i - 1], b = findings[i];
    if (a.kind === 'scoped' && b.kind === 'scoped' && a.what === b.what && a.text === b.text && a.sys === b.sys) { a.rules.push(...b.rules); findings.splice(i, 1); }
  }
  findings.forEach((f, i) => { f.id = `f${i + 1}`; });
  return {
    name, sections: ol.sections.map((s) => ({ no: s.no, title: s.title, from: s.from, to: s.to, read: ol.anyNo ? s.read : true })),
    findings, said, pages: pages.length, read: ol.read, noText: ol.noText,
  };
}

/** The sign a system's pressure takes when the spec writes none: return, exhaust and outside air are under suction. */
export const defaultSign = (sys) => (sys === 'RA' || sys === 'EA' || sys === 'OA' ? -1 : 1);

/** A finding in a few words, the way the list shows it. */
export function findingWords(f) {
  const pw = (p) => `${p.sign === 0 ? '±' : p.sign < 0 ? '-' : ''}${p.v === 0.5 ? '1/2' : r3(p.v)}" W.C.`;
  switch (f.kind) {
    case 'system': {
      const v = f.values || {};
      const parts = [];
      if (v.pressure) parts.push(pw(v.pressure));
      if (v.seal) parts.push(`seal ${v.seal}`);
      const lk = [['rect', 'rect.'], ['round', 'round'], ['oval', 'flat oval']].filter(([k]) => v[k]);
      if (lk.length) {
        const same = lk.every(([k]) => v[k] === v[lk[0][0]]);
        parts.push(same && lk.length === 3 ? `leakage ${v.rect}` : `leakage ${lk.map(([k, w]) => `${w} ${v[k]}`).join(', ')}`);
      }
      return parts.join(' · ');
    }
    case 'scoped': return f.rules.map((r) => `${f.what === 'seal' ? 'seal' : 'leakage'} ${r.value}${r.shapes?.length && r.shapes.length < 3 ? ` (${r.shapes.map((s) => (s === 'rect' ? 'rect.' : s === 'oval' ? 'flat oval' : s)).join(', ')})` : ''}${r.range ? ` ${rangeWords(r.range)}` : r.rest ? ' for the rest' : ''}`).join(' · ');
    case 'test': {
      const sc = f.scopes.map((s) => `${s.percent != null ? `${s.percent}% of ` : ''}${s.sys ? { SA: 'supply', RA: 'return', EA: 'exhaust', OA: 'outside air', TA: 'transfer' }[s.sys] : 'duct'}${s.side === 'up' ? ' upstream of the boxes' : s.side === 'down' ? ' downstream of the boxes' : ''}${s.range ? ` ${rangeWords(s.range)}` : ''}`);
      const at = !f.pressure ? '' : f.pressure.how === 'class' ? (f.pressure.times ? ` at ${f.pressure.times} x its pressure class` : ' at its pressure class') : f.pressure.how === 'design' ? ' at its maximum design pressure' : ` at ${pw({ v: f.pressure.v, sign: 1 })}`;
      return `${sc.length ? `Test ${sc.join('; ')}` : 'Leakage test'}${at}`;
    }
    case 'gauge': return `No duct lighter than ${f.gauge} ga${f.other ? ` (${f.other})` : ''}`;
    case 'gauges': return `${f.rows.map((r) => (Number.isFinite(r.upTo) ? `${r.gauge} ga to ${r.upTo}"` : `${r.gauge} ga over`)).join(', ')}${f.range ? ` (${rangeWords(f.range)})` : ''}`;
    case 'flex': return `Longest flex ${ftIn(f.ft)}`;
    case 'damper': return f.branches ? 'Volume dampers at every branch take-off and runout' : 'Volume damper in every runout';
    case 'hangers': return hangerWords(f.ft, f.roundFt);
    default: return '';
  }
}

const SYS_WORD = { SA: 'Supply', RA: 'Return', EA: 'Exhaust', OA: 'Outside air', TA: 'Transfer', ALL: 'All duct' };
const SIDE_WORD = { up: ' upstream of the VAV boxes', down: ' downstream of the VAV boxes', cv: ' (constant volume)' };
const KIND_WORD = { system: 'Classes', scoped: 'By pressure class', test: 'Leakage test', gauge: 'Lightest gauge', gauges: 'Gauge by width', flex: 'Flex length', damper: 'Volume dampers', hangers: 'Hanger spacing' };
/** (0.91.0) A hanger spacing in words: "Hangers 8'-0" apart at most (round duct 12'-0")". */
export function hangerWords(ft, roundFt) {
  if (ft && roundFt) return `Hangers ${ftIn(ft)} apart at most (round duct ${ftIn(roundFt)})`;
  return ft ? `Hangers ${ftIn(ft)} apart at most` : roundFt ? `Round duct hangers ${ftIn(roundFt)} apart at most` : '';
}
/** What a finding is about, in a few words: "Supply upstream of the VAV boxes", "Seal classes", "Flex length". */
export function findingWhat(f) {
  if (f.kind === 'system') return f.other ? `${SYS_WORD[f.sys] || 'Duct'}: ${f.other}` : `${SYS_WORD[f.sys] || 'No system named'}${SIDE_WORD[f.side] || ''}`;
  if (f.kind === 'scoped') return `${f.what === 'seal' ? 'Seal' : 'Leakage'} classes${f.sys ? ` (${SYS_WORD[f.sys].toLowerCase()})` : ''}`;
  return KIND_WORD[f.kind] || f.kind;
}

/** Feet as ft-in ("5'-0""). */
export function ftIn(ft) {
  let i = Math.round(ft * 12 * 16) / 16;
  const f = Math.floor(i / 12);
  i = Math.round((i - f * 12) * 16) / 16;
  return `${f}'-${i}"`;
}
