// The sheet index (pure): which sheet a page is (its number in the title block, its title), what kind of sheet it is,
// and the drawings on it (each view's title, its scale and where it sits).
//
//   sheet = { number, title, kind, discipline, views: [{ title, mark, scale, ptPerFt, x0, y0, x1, y1, tx, ty }],
//             textScore, tokens, linework (text drawn as lines: needs OCR), titleBox }
//   kind: 'plan' | 'schedule' | 'legend' | 'detail' | 'demo' | 'piping' | 'controls' | 'other'
import { ptPerFtOf } from '../../takeoff/job.js';
import { textScore } from './vocab.js';

export const SHEET_NO = /^(?:[A-Z]{1,3}[-.]?\d{1,4}(?:\.\d{1,2})?[A-Z]?)$/;
const KINDS = [
  ['demo', /\bDEMO(?:LITION)?\b/],
  // ductwork drawn with piping ("MECHANICAL DUCTWORK AND PIPING") is a duct plan; ductwork details or schedules are not
  ['plan', /^(?!.*\b(?:SCHEDULES?|DETAILS?|SECTIONS?|DIAGRAMS?|LEGENDS?|RISER)\b).*\b(?:DUCTWORK|DUCT PLANS?|AIR DISTRIBUTION)\b/],
  ['piping', /\bPIPING\b|\bHYDRONIC\b|\bPLUMBING\b|\bREFRIGERANT\b|\bGAS\b/],
  ['controls', /\bCONTROLS?\b|\bSEQUENCES?\b|\bDIAGRAMS?\b|\bBAS\b/],
  ['schedule', /\bSCHEDULES?\b/],
  ['legend', /\bLEGENDS?\b|\bABBREVIATIONS\b|\bSYMBOLS\b|\bGENERAL NOTES\b|\bCOVER\b|\bINDEX\b/],
  ['detail', /\bDETAILS?\b|\bSECTIONS?\b|\bELEVATIONS?\b|\bRISER\b/],
  ['plan', /\bPLANS?\b/],
];
const TITLE_WORDS = /\b(PLANS?|SCHEDULES?|DETAILS?|SECTIONS?|LEGENDS?|NOTES|DEMOLITION|PIPING|CONTROLS?|DIAGRAMS?|ELEVATIONS?|ABBREVIATIONS|SYMBOLS|ROOF|FLOOR|ENLARGED|HVAC|MECHANICAL|DUCTWORK|PLUMBING|SEQUENCES?)\b/g;
const DISCIPLINE = /\b(MECHANICAL|HVAC|PLUMBING|ELECTRICAL|FIRE PROTECTION|ARCHITECTURAL|STRUCTURAL|CIVIL)\b/;
const MARK = /^[A-Z]?\d{1,2}$/;
const VIEW_WORDS = /\b(PLANS?|SCHEDULES?|DETAILS?|SECTIONS?|DIAGRAMS?|ELEVATIONS?|LEGENDS?|RISER|NOTES)\b/;
// a key plan is the small picture of the building that says where the sheet's area is: not a drawing of its own
const KEY_PLAN = /^\s*KEY\s*-?\s*(?:PLAN|MAP)\b/i;
// a line that is a scale and nothing else ("1/8" = 1'-0"" under a view's title, the word SCALE left off)
const SCALE_ONLY = /^\s*(?:\d+(?:\s*\/\s*\d+)?\s*"\s*=\s*\d+\s*'(?:\s*-\s*\d+\s*"?)?|N\.?T\.?S\.?|NOT TO SCALE)\s*$/i;
const FRACTION = /^\s*\d+\s*\/\s*\d+\s*"\s*$/;
/** The fractions of an inch an architect's scale of a foot is drawn at (1/8" = 1'-0"). */
const ARCH_SCALES = new Set(['1/16', '3/32', '1/8', '3/16', '1/4', '3/8', '1/2', '3/4']);

// (0.63.1) a view whose title names a plan, and the titles that never do (a plan sheet's notes, schedules and key plan)
const PLAN_TITLE = /\bPLANS?\b|\bDUCTWORK\b|\bHVAC\b|\bMECHANICAL\b/;
const NOT_A_PLAN = /\b(NOTES?|KEYNOTES?|SCHEDULES?|LEGENDS?|DETAILS?|SECTIONS?|DIAGRAMS?|ABBREVIATIONS|SYMBOLS|KEY\s*-?\s*PLAN)\b/;

/**
 * (0.63.1) The scale a title block writes for the sheet: "SCALE: 1/4" = 1'-0"" on one line, or the label SCALE with its
 * value beside or under it in its box, or else the one architect's scale the block holds. -> { text, ptPerFt } | null
 * ("AS NOTED", "NONE", NTS: null).
 */
export function titleBlockScale(blockLines) {
  const real = (t) => { const s = scaleOf(t); return s?.ptPerFt ? s : null; };
  for (const l of blockLines) if (/\bSCALE\b/i.test(l.t) && real(l.t)) return real(l.t);
  for (const l of blockLines) {
    if (!/\bSCALE\b/i.test(l.t)) continue;
    const near = blockLines.filter((o) => o !== l && o.cy <= l.cy + 0.5 * l.size && l.cy - o.cy < 4 * Math.max(l.size, o.size) && o.x1 > l.x0 - 2 * l.size && o.x0 < l.x1 + 12 * l.size)
      .sort((a, b) => Math.hypot(a.cx - l.cx, a.cy - l.cy) - Math.hypot(b.cx - l.cx, b.cy - l.cy));
    for (const o of near) if (real(o.t)) return real(o.t);
  }
  const all = [...new Map(blockLines.map((o) => real(o.t)).filter(Boolean).map((s) => [s.ptPerFt, s])).values()];
  return all.length === 1 ? all[0] : null;
}

// (0.68.0: a one-sheet set read nothing) a title naming a plan along with the sheet's other
// contents - "MECHANICAL PLAN, SCHEDULES AND DETAILS", "HVAC PLAN AND CONTROL DIAGRAM", "DEMOLITION AND NEW WORK PLANS" -
// is a plan sheet (a small job's one sheet): only its drawings titled as a plan are read as plans (mixedPlan), its
// schedules as schedules. A key plan names no plan of the sheet's own.
const OTHER_CONTENTS = /\b(?:SCHEDULES?|DETAILS?|SECTIONS?|LEGENDS?|DIAGRAMS?|ELEVATIONS?|RISERS?|ABBREVIATIONS|SYMBOLS|NOTES|SEQUENCES?|CONTROLS?)\b/;
const NAMES_A_PLAN = (t) => /\bPLANS?\b/.test(t.replace(/\bKEY\s*-?\s*PLANS?\b/g, ' '));

/** Whether a title names a plan along with the sheet's other contents, where the title alone would make it another kind. */
export function mixedPlan(text, number = '') {
  const t = String(text || '').toUpperCase();
  if (!NAMES_A_PLAN(t)) return false;
  const k = kindOf0(t, number);
  if (k === 'demo') return /\bNEW(?:\s+WORK)?\b/.test(t);
  return ['schedule', 'legend', 'detail', 'controls'].includes(k) && OTHER_CONTENTS.test(t);
}

/** What kind of sheet a title (or the titles of its views) says it is. */
export function kindOf(text, number = '') {
  return mixedPlan(text, number) ? 'plan' : kindOf0(text, number);
}

/** The kind a title says, before a mixed title is read as the plan sheet it is (mixedPlan). */
function kindOf0(text, number = '') {
  const t = String(text || '').toUpperCase();
  for (const [k, re] of KINDS) if (re.test(t)) return k;
  // the number's letters when the title says nothing: MD = demolition, MP = piping, MH = HVAC plans
  const pre = /^([A-Z]{1,3})/.exec(String(number || '').toUpperCase())?.[1] || '';
  if (pre === 'MD') return 'demo';
  if (pre === 'MP') return 'piping';
  if (pre === 'MH') return 'plan';
  return 'other';
}

/** (round 7) A scale in points per foot as the sheets write it: 18 -> 1/4" = 1'-0". */
export function scaleText(ppf) {
  const ipf = ppf / 72;
  const names = [[1 / 16, '1/16"'], [3 / 32, '3/32"'], [1 / 8, '1/8"'], [3 / 16, '3/16"'], [1 / 4, '1/4"'], [3 / 8, '3/8"'], [1 / 2, '1/2"'], [3 / 4, '3/4"'], [1, '1"'], [1.5, '1-1/2"'], [3, '3"']];
  const hit = names.find(([v]) => Math.abs(v - ipf) / v < 0.02);
  return `${hit ? hit[1] : `${Math.round(ipf * 1000) / 1000}"`} = 1'-0"`;
}

/** The scale a line writes ("SCALE: 1/8" = 1'-0"", "1" = 20'-0"", "NTS"): { text, ptPerFt } or null. */
export function scaleOf(text) {
  // (0.68.0) OCR's marks for the inch and the foot: curly and doubled ones, a grave, an acute; and the fraction's slash
  // read as I, l or | ("1I8"" is 1/8")
  const t = String(text || '').toUpperCase().replace(/[“”″„‟«»]/g, '"').replace(/[’′‘`´‛]/g, "'").replace(/''/g, '"')
    .replace(/\b([1-9])\s*[IL|\\]\s*(\d{1,2})\s*(?=["'])/g, (m, a, b) => (ARCH_SCALES.has(`${a}/${b}`) ? `${a}/${b}` : m));
  if (/\bN\.?T\.?S\.?\b|NOT TO SCALE|\bNONE\b/.test(t)) return { text: 'NTS', ptPerFt: null };
  const m = /(\d+(?:\s*\/\s*\d+)?\s*"\s*=\s*\d+\s*'\s*(?:-\s*\d+\s*"?)?)/.exec(t);
  if (!m) {
    // read by OCR, its marks may be lost ("1/8" = 1-0"", "1/8 1'-0"): an architect's scale of a foot
    // (the "=" itself often read as a mark or two: "Il", "|", ":")
    let o = /\b(\d+)\s*\/\s*(\d+)\s*["']{0,2}\s*(?:[=IL|:!]{1,3}\s+)?=?\s*[1IL]\s*['"]?\s*-\s*[0O]\s*["']{0,2}/.exec(t);
    // (round 7: "3/16" = 1'-0"" read as 3/16" I IH 0" - an architect's scale fraction, a few marks, a foot's 0" at
    // the end, nothing else on the line)
    if (!o) {
      const g = /^\s*(\d+)\s*\/\s*(\d+)\s*["']{1,2}(?:\s+[^\s\d]{1,3}|\s+[1IL][^\s]{0,2}){1,3}\s+[0O]\s*["']{1,2}\s*$/.exec(t);
      if (g && ARCH_SCALES.has(`${g[1]}/${g[2]}`)) o = g;
    }
    if (!o) return null;
    const s = `${o[1]}/${o[2]}" = 1'-0"`;
    const ppf = ptPerFtOf(s);
    return ppf ? { text: s, ptPerFt: ppf } : null;
  }
  const s = m[1].replace(/\s+/g, ' ').trim();
  const ppf = ptPerFtOf(s);
  return ppf ? { text: s, ptPerFt: ppf } : null;
}

/**
 * (0.68.0) A line that is a whole scale and a few letters more: the word SCALE as OCR misread it ("SCAIE: 1/8" = 1'-0"",
 * "5CALE 1/4" = 1'-0"") - a scale line, as one with the word is. A title written with its scale on one line is not.
 */
export function scaleAndMarks(text) {
  if (!scaleOf(text)?.ptPerFt) return false;
  const u = String(text || '').toUpperCase();
  return u.replace(/[^A-Z]/g, '').length <= 8 && !VIEW_WORDS.test(u);
}

/**
 * (0.68.0) A drawing's title that names a plan (or ductwork), not one of the sheet's other drawings: on a sheet titled
 * as a plan with its schedules and details (mixedPlan), only these are read as plans.
 */
export function titledAsPlan(title) {
  const u = String(title || '').toUpperCase().replace(/\bKEY\s*-?\s*PLANS?\b/g, ' ');
  if (!/\bPLANS?\b|\bDUCTWORK\b/.test(u)) return false;
  if (/\b(?:SCHEDULES?|DETAILS?|SECTIONS?|LEGENDS?|DIAGRAMS?|ELEVATIONS?|RISERS?|ISOMETRICS?|SCHEMATICS?|NOTES?|KEYNOTES?|DEMO(?:LITION)?)\b/.test(u)) return false;
  return !(/\b(?:PIPING|PLUMBING)\b/.test(u) && !/\bDUCT/.test(u));
}

/**
 * (0.68.0) The plans the reviewer marked on a sheet (Read a Duct Plan: a box on the sheet and its scale), put among its
 * views: list [{ box: [x0, y0, x1, y1] (the shown sheet's points), ptPerFt, scale, title }]. Each is a view of its own,
 * `manual`, read whatever the sheet's title says; a view the engine found inside the box, or mostly over it, gives way
 * (the same plan is not read twice). -> the sheet, a plan sheet, with `manual` set
 */
export function applySheetPlans(sheet, list) {
  const ok = (Array.isArray(list) ? list : []).filter((m) => Array.isArray(m?.box) && m.box.length === 4 && m.box.every(Number.isFinite) && m.ptPerFt > 0);
  if (!ok.length) return sheet;
  const boxes = ok.map((m) => [Math.min(m.box[0], m.box[2]), Math.min(m.box[1], m.box[3]), Math.max(m.box[0], m.box[2]), Math.max(m.box[1], m.box[3])]);
  const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const over = (a, b) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  const givesWay = (v) => boxes.some((b) => {
    // (a view's title sits under its drawing: a little room below the box)
    const below = 0.15 * (b[3] - b[1]);
    if (v.tx >= b[0] && v.tx <= b[2] && v.ty >= b[1] - below && v.ty <= b[3]) return true;
    const va = [v.x0, v.y0, v.x1, v.y1];
    return [v.x0, v.y0, v.x1, v.y1].every(Number.isFinite) && over(va, b) >= 0.4 * Math.min(area(va) || Infinity, area(b));
  });
  const views = (sheet.views || []).filter((v) => !givesWay(v));
  ok.forEach((m, i) => {
    const [x0, y0, x1, y1] = boxes[i];
    views.push({ title: String(m.title || '').trim() || sheet.title || 'Plan', mark: '', scale: m.scale || scaleText(m.ptPerFt), ptPerFt: m.ptPerFt, tx: (x0 + x1) / 2, ty: y0, x0, y0, x1, y1, manual: true });
  });
  return { ...sheet, kind: 'plan', views, manual: true, ...(sheet.kind !== 'plan' ? { kindRead: sheet.kind } : {}) };
}

const median = (a) => {
  if (!a.length) return 0;
  const s = a.slice().sort((p, q) => p - q);
  return s[s.length >> 1];
};

/**
 * Where the title block is: the strip between the frame line just left of the sheet number and the right edge (the
 * usual 34 x 22 sheet), else the band under the frame line just above it, else the bottom right corner.
 */
export function titleBlockBox(pg, numW) {
  const [X0, Y0, X1, Y1] = pg.view;
  const W = X1 - X0, H = Y1 - Y0;
  if (!numW) return [X1 - 0.13 * W, Y0, X1, Y1];
  let vEdge = -Infinity, hEdge = Infinity;
  for (const s of pg.segs) {
    const dx = Math.abs(s.x2 - s.x1), dy = Math.abs(s.y2 - s.y1);
    if (dx < 0.5 && dy > 0.5 * H) {
      const x = (s.x1 + s.x2) / 2;
      if (x > X0 + 0.6 * W && x < numW.x0 - 1 && x > vEdge) vEdge = x;
    } else if (dy < 0.5 && dx > 0.5 * W) {
      const y = (s.y1 + s.y2) / 2;
      if (y > numW.y1 + 1 && y < Y0 + 0.35 * H && y < hEdge) hEdge = y;
    }
  }
  if (vEdge > -Infinity) return [vEdge, Y0, X1, Y1];
  if (hEdge < Infinity) return [X0, Y0, X1, hEdge];
  return [X0 + 0.6 * W, Y0, X1, Y0 + 0.2 * H];
}

/**
 * Reads the sheet a page is: pg (readPage's page: its view, glyphs and lines), its words and lines (buildWords).
 */
export function readSheet(pg, { words, lines }) {
  const [X0, Y0, X1, Y1] = pg.view;
  const W = X1 - X0, H = Y1 - Y0;
  // the number: the biggest sheet-number word near the right or the bottom edge (else anywhere), nearest the corner.
  // A number a note names ("SEE M-101", a line of words) is not this sheet's; one written with a space in its box
  // ("M 401", "M 4 0 1") is put together
  const inSentence = new Set();
  for (const l of lines) if (l.words.length >= 4) for (const w of l.words) inSentence.add(w);
  const cands = words.filter((w) => SHEET_NO.test(w.t) && /\d/.test(w.t) && /[A-Z]/.test(w.t) && !inSentence.has(w));
  for (const l of lines) {
    if (l.words.length < 2 || l.words.length > 5) continue;
    const t = l.t.replace(/\s+/g, ' ').trim().replace(/(\d) (?=\d)/g, '$1');
    const bare = t.replace(/ /g, '');
    if (bare.length >= 3 && SHEET_NO.test(bare) && /\d/.test(bare) && /^[A-Z]/.test(bare)) cands.push({ t, x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, cx: l.cx, cy: l.cy, size: l.size, line: l });
  }
  const edge = (w) => w.cx > X1 - 0.2 * W || w.cy < Y0 + 0.15 * H;
  const pick = (list) => list.sort((a, b) => b.size - a.size || (X1 - a.cx + a.cy - Y0) - (X1 - b.cx + b.cy - Y0))[0] || null;
  const numW = pick(cands.filter(edge)) || pick(cands.slice());
  const number = numW ? numW.t : '';
  const block = titleBlockBox(pg, numW);
  const inBlock = (w) => w.cx >= block[0] && w.cx <= block[2] && w.cy >= block[1] && w.cy <= block[3];
  // the title: the title-block line with the most title words (a discipline word counts), the biggest on a tie
  let title = '', best = 0, titleLine = null;
  for (const l of lines) {
    if (!inBlock(l) || (numW && (l.words.includes(numW) || l === numW.line)) || KEY_PLAN.test(l.t)) continue;
    const t = l.t.toUpperCase();
    const hits = (t.match(TITLE_WORDS) || []).length;
    if (!hits) continue;
    const score = hits * 10 + l.size;
    if (score > best) { best = score; title = l.t.replace(/\s+-\s+/g, ' - ').trim(); titleLine = l; }
  }
  // (0.68.0) a title wrapped in its box: "MECHANICAL PLAN," over "SCHEDULES AND DETAILS" is one title - the lines of its
  // size stacked tight over or under it across the same stretch, each naming what the sheet holds (or the line before
  // it ending in a comma, an & or AND), three lines at most
  if (titleLine) {
    const across = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) >= 0.3 * Math.min(a.x1 - a.x0, b.x1 - b.x0);
    const fits = (l, next) => l !== titleLine && inBlock(l) && !(numW && (l.words.includes(numW) || l === numW.line)) && !KEY_PLAN.test(l.t)
      && Math.abs(l.size - titleLine.size) <= 0.15 * titleLine.size && across(l, next)
      && ((l.t.toUpperCase().match(TITLE_WORDS) || []).length > 0 || /(?:,|&|\bAND)\s*$/i.test(l.cy > next.cy ? l.t : next.t));
    const stack = [titleLine];
    for (let grow = true; grow && stack.length < 3;) {
      grow = false;
      const top = stack[0], bot = stack[stack.length - 1];
      const up = lines.find((l) => !stack.includes(l) && l.cy > top.cy && l.cy - top.cy <= 1.8 * top.size && fits(l, top));
      if (up) { stack.unshift(up); grow = true; continue; }
      const down = lines.find((l) => !stack.includes(l) && l.cy < bot.cy && bot.cy - l.cy <= 1.8 * bot.size && fits(l, bot));
      if (down) { stack.push(down); grow = true; }
    }
    if (stack.length > 1) title = stack.map((l) => l.t.trim()).join(' ').replace(/\s+-\s+/g, ' - ').replace(/\s+/g, ' ').trim();
  }
  // the views: a "SCALE:" line under a big title line (outside the title block)
  const body = lines.filter((l) => !inBlock(l));
  const typical = median(body.map((l) => l.size)) || 10;
  const views = [];
  // a scale OCR read in pieces ("3/16"" and "1-0"" with the "=" lost between): the pieces on its line put together
  const withRest = (s) => {
    const rest = body.filter((l) => l !== s && Math.abs(l.cy - s.cy) < 0.5 * s.size && l.x0 > s.x1 - 1 && l.x0 - s.x1 < 5 * s.size).sort((a, b) => a.x0 - b.x0);
    return [s.t, ...rest.map((l) => l.t)].join(' ');
  };
  for (const s of body) {
    const lone = FRACTION.test(s.t); // an inch fraction alone under a title: the scale's first piece
    if (!/\bSCALE\b/i.test(s.t) && !SCALE_ONLY.test(s.t) && !lone && !scaleAndMarks(s.t)) continue;
    const sc = scaleOf(s.t) || scaleOf(withRest(s));
    if (lone && !sc) continue;
    // its title: the nearest big line just above it, overlapping it across (a key plan's title is no view's)
    let ttl = null, bd = Infinity;
    for (const l of body) {
      // a title is big for the sheet, or plainly bigger than its scale (OCR's sizes run high on a sheet of strokes)
      // (0.119.0: or a view title as a building model's export writes it - its drawing word written as big as the scale
      // line right under it, the two starting together beside the view's number over the sheet's: "2 / M101" "MECHANICAL DUCTWORK PLAN - LEVEL 1" over
      // "1/4" = 1'-0"" - no view of a whole set was found)
      const sameSize = VIEW_WORDS.test(l.t.toUpperCase()) && l.size >= 0.95 * s.size && l.cy - s.cy <= 2 * l.size && Math.abs(l.x0 - s.x0) <= 3 * l.size;
      if (l === s || (l.size < 1.3 * typical && l.size < 1.25 * s.size && !sameSize) || l.cy <= s.cy || l.cy - s.cy > 4 * l.size) continue;
      if (l.x1 < s.x0 - 3 * l.size || l.x0 > s.x1 + 3 * l.size) continue;
      if (MARK.test(l.t) || l.t.length < 4 || KEY_PLAN.test(l.t)) continue; // the drawing's mark (A3) is not its title
      const d = (l.cy - s.cy) + Math.abs(l.cx - s.cx) * 0.2 - (VIEW_WORDS.test(l.t.toUpperCase()) ? 2 * l.size : 0);
      if (d < bd) { bd = d; ttl = l; }
    }
    if (!ttl || views.some((v) => v.line === ttl)) continue;
    // a title on two lines: the line of the same size between it and the scale ("PARTIAL FLOOR PLAN - AREA A -" over
    // "DEMOLITION"), or right above it when it says no drawing word itself
    const twin = (l) => l !== ttl && l !== s && Math.abs(l.size - ttl.size) <= 0.15 * ttl.size && l.x1 > ttl.x0 && l.x0 < ttl.x1 && !MARK.test(l.t) && !KEY_PLAN.test(l.t) && !/\bSCALE\b/i.test(l.t);
    const below = body.find((l) => twin(l) && l.cy < ttl.cy && l.cy > s.cy && ttl.cy - l.cy <= 1.8 * ttl.size);
    const above = !below && !VIEW_WORDS.test(ttl.t.toUpperCase()) ? body.find((l) => twin(l) && l.cy > ttl.cy && l.cy - ttl.cy <= 1.8 * ttl.size) : null;
    const title = below ? `${ttl.t} ${below.t}` : above ? `${above.t} ${ttl.t}` : ttl.t;
    // the drawing mark beside the title (A3, 1, 2)
    const mark = body.find((l) => l !== ttl && MARK.test(l.t) && l.size >= typical && Math.abs(l.cy - ttl.cy) < 2 * ttl.size && l.x1 <= ttl.x0 + 2 && ttl.x0 - l.x1 < 12 * ttl.size);
    views.push({ title: title.replace(/\s+-\s*$/, '').replace(/\s+/g, ' ').trim(), mark: mark ? mark.t : '', scale: sc?.text || '', ptPerFt: sc?.ptPerFt ?? null, tx: ttl.cx, ty: ttl.cy, x0: X0, y0: Y0, x1: X1, y1: Y1, line: ttl, lines: [ttl, below, above].filter(Boolean) });
  }
  // big titles with no scale under them (a schedule's own title is in its table): kept when they name a drawing
  for (const l of body) {
    if (l.size < 1.6 * typical || !VIEW_WORDS.test(l.t.toUpperCase()) || views.some((v) => v.lines.includes(l))) continue;
    if (/\bSCALE\b/i.test(l.t) || KEY_PLAN.test(l.t)) continue;
    views.push({ title: l.t, mark: '', scale: '', ptPerFt: null, tx: l.cx, ty: l.cy, x0: X0, y0: Y0, x1: X1, y1: Y1, line: l, lines: [l] });
  }
  // each view's area: from its title up to the next title row above it, split half way to its neighbours across
  views.sort((a, b) => a.ty - b.ty || a.tx - b.tx);
  const blockLeft = block[2] >= X1 - 1 && block[1] <= Y0 + 1 && block[3] >= Y1 - 1 ? block[0] : X1;
  for (const v of views) {
    // (a notes block's title - no scale - does not end a drawing's area: notes stand in a column beside the plan)
    const above = views.filter((o) => o !== v && o.ty > v.ty + 3 * typical && (o.scale || !v.scale));
    const row = views.filter((o) => o !== v && Math.abs(o.ty - v.ty) <= 3 * typical);
    const left = row.filter((o) => o.tx < v.tx).map((o) => o.tx);
    const right = row.filter((o) => o.tx > v.tx).map((o) => o.tx);
    v.x0 = left.length ? (Math.max(...left) + v.tx) / 2 : X0;
    v.x1 = right.length ? (Math.min(...right) + v.tx) / 2 : blockLeft;
    v.y0 = v.ty - 3 * typical;
    // (0.68.0: a one-sheet set read nothing on its plan) a drawing's title higher up, across a clear
    // gap in the drawing from this one - the plan on the left, its details and schedules stacked in a column at the
    // right - is another column's: the gap bounds this view's area across, and its area goes on up
    const cut = [];
    for (const o of above) {
      // (0.119.0) clear up to the top of the other view's own area, not the sheet's: a row of sections across the top
      // of the sheet runs over the gap between the plan and the column of views beside it, and the plan was cut in two
      const oAbove = views.filter((q) => q !== o && q.ty > o.ty + 3 * typical && (q.scale || !o.scale)).map((q) => q.ty);
      const oTop = oAbove.length ? Math.min(...oAbove) - 3 * typical : Y1;
      const g = Math.abs(o.tx - v.tx) > 8 * typical ? clearColumnGap(pg, Math.min(o.tx, v.tx), Math.max(o.tx, v.tx), v.y0, oTop) : null;
      if (!g) { cut.push(o); continue; }
      if (o.tx > v.tx) v.x1 = Math.min(v.x1, g); else v.x0 = Math.max(v.x0, g);
    }
    const nextRow = cut.length ? Math.min(...cut.map((o) => o.ty)) : Y1;
    v.y1 = nextRow - 3 * typical;
  }
  splitViews(views, pg, blockLeft);
  // (0.63.1, a work set whose sheet says "new mechanical plan") a plan sheet whose drawing has
  // no scale written under it - the scale only in the title block ("SCALE: 1/4" = 1'-0"") - is read at the title block's
  // scale: its plan views with no scale take it, and a sheet with no view title at all is one view, its drawing area (the
  // sheet but the title block), named by the sheet's title. Said in the flags (scaleFrom).
  if (!views.some((v) => v.ptPerFt) && (kindOf(title, number) === 'plan' || views.some((v) => kindOf(v.title) === 'plan'))) {
    const bs = titleBlockScale(lines.filter(inBlock));
    if (bs) {
      const planLike = views.filter((v) => PLAN_TITLE.test(v.title.toUpperCase()) && !NOT_A_PLAN.test(v.title.toUpperCase()));
      if (planLike.length) for (const v of planLike) { v.scale = bs.text; v.ptPerFt = bs.ptPerFt; v.scaleFrom = 'title block'; }
      // (0.68.0: a sheet titled as a plan with its schedules and details is not one drawing: its plan needs its title)
      else if (!mixedPlan(title, number)) {
        // (the title block a strip along the bottom: the drawing above it; along the right: the drawing left of it)
        const bottom = block[0] <= X0 + 1 && block[2] >= X1 - 1 && block[1] <= Y0 + 1 ? block[3] : Y0;
        views.push({ title: title || 'Plan', mark: '', scale: bs.text, ptPerFt: bs.ptPerFt, scaleFrom: 'title block', tx: (X0 + blockLeft) / 2, ty: bottom, x0: X0, y0: bottom, x1: blockLeft, y1: Y1 });
      }
    }
  }
  for (const v of views) { delete v.line; delete v.lines; }
  const allText = lines.map((l) => l.t).join(' ');
  const ts = textScore(allText);
  const viewText = views.map((v) => v.title).join(' ');
  let kind = kindOf(title, number);
  // (0.68.0) a plan sheet by a title that names its schedules and details too: only its drawings titled as plans are read
  const mixed = kind === 'plan' && mixedPlan(title, number);
  // the title says nothing: the drawings say (the views with a scale), then every view (a notes block's GENERAL NOTES
  // does not make a plan sheet a legend)
  if (kind === 'other') kind = kindOf(views.filter((v) => v.scale).map((v) => v.title).join(' '));
  if (kind === 'other') kind = kindOf(viewText, number);
  const discipline = DISCIPLINE.exec(`${title} ${viewText}`.toUpperCase())?.[1] || '';
  // text drawn as lines (plotted SHX fonts): hardly any glyphs, a great many short strokes
  const shortSegs = pg.segs.reduce((n, s) => n + (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 6 ? 1 : 0), 0);
  const linework = pg.glyphs.length < 200 && shortSegs > 5000;
  return {
    number, title, kind, ...(mixed ? { mixed: true } : {}), discipline, views, textScore: ts.score, tokens: ts.tokens, linework,
    titleBox: titleLine ? [titleLine.x0, titleLine.y0, titleLine.x1, titleLine.y1] : null,
    numberBox: numW ? [numW.x0, numW.y0, numW.x1, numW.y1] : null,
  };
}

/**
 * Views side by side on a sheet split where the drawing is emptiest between them (a viewport's edge leaves a gap in
 * the linework), not half way between their titles (a title sits at its view's bottom left, not its middle). The last
 * view of a row stops at the gap before the notes column when there is one.
 */
export function splitViews(views, pg, right) {
  if (!views.length) return views;
  const BIN = 10;
  const [X0, , X1] = pg.view;
  const nb = Math.ceil((X1 - X0) / BIN) + 1;
  const rows = [];
  for (const v of views.slice().sort((a, b) => a.ty - b.ty)) {
    const row = rows.find((r) => Math.abs(r[0].ty - v.ty) < 30);
    if (row) row.push(v); else rows.push([v]);
  }
  for (const row of rows) {
    row.sort((a, b) => a.tx - b.tx);
    const y0 = Math.min(...row.map((v) => v.y0)), y1 = Math.max(...row.map((v) => v.y1));
    const prof = new Array(nb).fill(0);
    for (const sg of pg.segs) {
      // every line but the sheet's frame (a line across most of the sheet): a viewport's edge leaves an empty band
      if (Math.abs(sg.x2 - sg.x1) > 0.6 * (X1 - X0)) continue;
      const my = (sg.y1 + sg.y2) / 2;
      if (my < y0 || my > y1) continue;
      for (let b = Math.floor((Math.min(sg.x1, sg.x2) - X0) / BIN); b <= Math.floor((Math.max(sg.x1, sg.x2) - X0) / BIN); b++) if (b >= 0 && b < nb) prof[b]++;
    }
    const busy = prof.filter((c) => c > 0).sort((a, b) => a - b);
    const typical = busy.length ? busy[busy.length >> 1] : 0;
    // the emptiest stretch of 4 bins between two x's
    const gapIn = (xa, xb) => {
      let best = null;
      for (let b = Math.floor((xa - X0) / BIN); b + 4 <= Math.floor((xb - X0) / BIN); b++) {
        if (b < 0 || b + 4 > nb) continue;
        const m = (prof[b] + prof[b + 1] + prof[b + 2] + prof[b + 3]) / 4;
        if (!best || m < best.m) best = { m, x: X0 + (b + 2) * BIN };
      }
      return best;
    };
    for (let i = 0; i + 1 < row.length; i++) {
      const g = gapIn(row[i].tx, row[i + 1].tx);
      if (g) { row[i].x1 = g.x; row[i + 1].x0 = g.x; }
    }
    // the last view stops at a clear gap only when a block of drawing (a notes column, a legend) stands beyond it
    const last = row[row.length - 1];
    const g = gapIn(last.tx + 40, Math.min(right, last.x1));
    if (g && g.m < 0.1 * typical) {
      let beyond = 0;
      for (let b = Math.floor((g.x - X0) / BIN) + 3; b < Math.floor((Math.min(right, last.x1) - X0) / BIN) && b < nb; b++) beyond += prof[b];
      if (beyond > 4 * typical) last.x1 = g.x;
    }
  }
  return views;
}

/**
 * (0.68.0) Where a clear gap runs up the drawing between x = xa and xb, from y0 to y1 (the emptiest stretch of 30 pt
 * across, every line but the sheet's frame counted): its x, or null when the drawing has no clear gap there (one
 * drawing's lines run across: a plan with an inset in its corner).
 */
export function clearColumnGap(pg, xa, xb, y0, y1) {
  const BIN = 10, SPAN = 3;
  const [X0, , X1] = pg.view;
  const b0 = Math.floor((xa - X0) / BIN), b1 = Math.floor((xb - X0) / BIN);
  if (b1 - b0 < SPAN + 2) return null;
  const prof = new Array(b1 - b0 + 1).fill(0);
  for (const sg of pg.segs || []) {
    if (Math.abs(sg.x2 - sg.x1) > 0.6 * (X1 - X0)) continue;
    if (Math.max(sg.y1, sg.y2) < y0 || Math.min(sg.y1, sg.y2) > y1) continue;
    const lo = Math.floor((Math.min(sg.x1, sg.x2) - X0) / BIN), hi = Math.floor((Math.max(sg.x1, sg.x2) - X0) / BIN);
    for (let b = Math.max(lo, b0); b <= Math.min(hi, b1); b++) prof[b - b0]++;
  }
  const busy = prof.filter((c) => c > 0).sort((a, b) => a - b);
  const typical = busy.length ? busy[busy.length >> 1] : 0;
  if (!typical) return null;
  let best = null;
  // (not hard against either title: the titles' own text stands there)
  for (let b = 1; b + SPAN < prof.length - 1; b++) {
    let m = 0;
    for (let k = 0; k < SPAN; k++) m += prof[b + k];
    m /= SPAN;
    if (!best || m < best.m) best = { m, x: X0 + (b0 + b + SPAN / 2) * BIN };
  }
  return best && best.m <= 0.05 * typical ? best.x : null;
}

/** The view of a sheet a point sits in (the one with the point inside its area, else the nearest title). */
export function viewAt(sheet, x, y) {
  const vs = sheet.views || [];
  const inside = vs.filter((v) => x >= v.x0 && x <= v.x1 && y >= v.y0 && y <= v.y1);
  const list = inside.length ? inside : vs;
  let best = null, bd = Infinity;
  for (const v of list) {
    const d = Math.hypot(v.tx - x, Math.max(0, v.ty - y));
    if (d < bd) { bd = d; best = v; }
  }
  return best;
}
