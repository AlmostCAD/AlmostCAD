// Takeoff checks (pure, Node-tested): what JDcad sees as it rebuilds a takeoff, so the engine's mistakes show.
//
//   flows(job)                       cfm in every run's segments (supply: what is downstream; return: what came in)
//   runChecks(job, model, opts)      -> problems: [{ key, kind, sev, text, sub, at, items }]
//     kind   'connection' | 'airflow' | 'ceiling' | 'count' | 'clash' | 'hangers' | 'makeup' | 'rated' (0.104.0) | 'trades' (0.94.0: the other trades'
//            models loaded in, clash.js; link: { key, model, element, accepted } the clash)
//     sev    'error' (it cannot be built as read) | 'warn' (look at it) | 'info' (worth knowing)
//     at     where it is (inches) - Go There flies to it; items: the item keys it is about; pieces (clashes, the
//            ceiling): for each item, the piece of the model checked where it happens (-1: the item as a whole)
//   opts: { built (Set of item keys, null = all), complete (every item of the sheet read: a missing partner is a
//           problem now, not something still to come), standards, kinds (Set of check kinds to run, null = all),
//           fmt { long, short } (lengths in the words; default ft-in to the half inch), linked (0.94.0: the other trades'
//           models shown, clash.js clashesOf's models), clash ({ clearance, accepted: [clash keys] }), cache (a Map
//           kept between runs: a box checked before against a model is not checked again) }
import { acrossBend } from './offsets.js';
import { itemKey, sizeArea, sizeText, boxAtEnd, boxAtStart, boxInlets, roomOf, roomAt, scheduleRow, ROOF_TOPS } from './job.js';
import { RISING, VOLUME_DAMPERS } from './accessories.js';
import { fittingLabelOf } from '../duct/jdfittings.js';
import { closestOnRun, v3 } from './geometry.js';
import { connectionProblems } from './fittingModel.js';
import { sectionLoss, sizeSection } from './sizing.js';
import { jobAir } from './air.js';
import { makeupAir, makeupProblems } from './makeup.js';
import { hangerParts, hangerProblems } from './hangers.js';
import { getHangerTables, hangerTablesState, HANGER_TABLES_MISSING } from './hangertables.js';
import { clashesOf, elementWords } from './clash.js';
import { ratedWalls, ratedProblems } from './ratedwalls.js';

const FT = 12;
/** 10'-6 1/2" (to the nearest half inch) - how the checks write heights and lengths. */
export function ftIn(inches) {
  const neg = inches < 0;
  const t = Math.round(Math.abs(inches) * 2) / 2;
  const ft = Math.floor(t / 12), rest = t - ft * 12;
  const whole = Math.floor(rest), half = rest - whole > 0.25;
  return `${neg ? '-' : ''}${ft}'-${whole}${half ? ' 1/2' : ''}"`;
}
/** 7", 2 1/2" under a foot; 1'-6" over. */
export function inText(inches) {
  const t = Math.round(Math.abs(inches) * 2) / 2;
  if (t >= 12) return ftIn(inches);
  const whole = Math.floor(t), half = t - whole > 0.25;
  return whole ? `${whole}${half ? ' 1/2' : ''}"` : '1/2"';
}
const cfmText = (v) => `${Math.round(v).toLocaleString('en-US')} cfm`;

/** The kinds of check, in the shop's words (the panel, Preferences > Takeoff Standards); hangers since 0.91.0. */
export const CHECK_WORDS = { connection: 'Connections', ceiling: 'Fits the ceiling', clash: 'Duct lines crashing', trades: 'Clear of other trades', airflow: 'Air flow adds up', count: 'Counts vs schedules', hangers: 'Hangers', makeup: 'Make-up air', rated: 'Rated walls' };
/** (0.94.0) The trades the other models' elements are sorted into (ifcmesh.js TRADES), in the rows' words. */
const TRADE_WORDS = { structure: 'Structure', architecture: 'Architecture', piping: 'Piping', fire: 'Fire protection', electrical: 'Electrical', mechanical: 'Mechanical', other: 'Other' };

/**
 * What Check Now, Next Problem and the empty CHECKS list say when the checks found nothing: every check passed (all is
 * built), nothing yet (most checks wait for the end), or every check turned off.
 */
export function nothingFound({ complete = true, anyKind = true } = {}) {
  if (!anyKind) return 'Every check is turned off (SETTINGS > Takeoff Standards)';
  return complete ? 'No problems found — every check passed.' : 'Nothing found so far — the checks finish when everything is built.';
}

/** What a check that found nothing says (the panel's CHECKS list, with the check mark). */
export function passedText(kind, job) {
  const h = job?.heights || {};
  if (kind === 'connection') return 'Every duct end, tap and runout connects';
  if (kind === 'ceiling') return h.exposed ? 'Every duct clears the structure (no ceiling: the duct is in sight)' : h.ceiling != null && h.structure != null ? 'Every duct fits between the ceiling and the structure' : h.ceiling != null ? 'Every duct clears the ceiling' : 'Every duct clears the structure';
  if (kind === 'clash') return 'No duct lines crash into each other';
  if (kind === 'trades') return 'The duct is clear of the other trades\' models shown';
  if (kind === 'airflow') return 'The air flow adds up';
  if (kind === 'count') return 'The counts match the schedules';
  if (kind === 'rated') return 'Every duct through a rated wall has its damper';
  if (kind === 'makeup') return 'Every zone\'s make-up air is within its band of its exhaust';
  if (kind === 'hangers') return 'Every duct line is hung to SMACNA\'s spacing, its rods clear of other duct';
  return CHECK_WORDS[kind] || kind;
}

/**
 * What the engine said about the sheet as it read it (the job's flags): what it left out and why, the guesses it made -
 * not the connections made when the takeoff opened (CHECK lists those) nor how many runs needed a look then (the runs
 * say it themselves).
 */
export function readingNotesOf(job) {
  return [...new Set((job?.flags || []).filter((f) => typeof f === 'string' && f.trim() && !f.startsWith('Connected when opened: ') && !/^\d+ duct runs? needs? a look\b/.test(f)))];
}

/** The kinds of check that run on a job (the ceiling check needs the ceiling or the structure height; other trades, a
 *  model of theirs shown: `trades`). */
export function kindsRun(job, kinds = null, { trades = false, rated = false } = {}) {
  const h = job?.heights || {};
  // (hangers: once they are laid out)
  return Object.keys(CHECK_WORDS).filter((k) => (!kinds || kinds.has(k)) && (k !== 'ceiling' || h.ceiling != null || h.structure != null || (!h.exposed && (job?.rooms || []).some((r) => r.ceiling > 0))) && (k !== 'hangers' || !!job?.hangers) && (k !== 'makeup' || !!job?.zones?.length) && (k !== 'trades' || trades) && (k !== 'rated' || rated || !!job?.ratedWalls?.length));
}

/**
 * The panel's CHECKS list: what the checks found, then — once everything is built, since most checks wait for the end
 * (open ends, boxes with no diffusers, scheduled boxes not on the sheet) — every check that ran and found nothing, as
 * a passed row ({ key: 'ok:<kind>', sev: 'ok', text }).
 */
export function checkList(problems, { job, kinds = null, complete = false, trades = false, rated = false } = {}) {
  if (!complete) return problems.slice();
  const found = new Set(problems.map((p) => p.kind));
  return [...problems, ...kindsRun(job, kinds, { trades, rated }).filter((k) => !found.has(k)).map((k) => ({ key: `ok:${k}`, sev: 'ok', text: passedText(k, job) }))];
}
/** A piece the way the list names it: "V4 12×14", a transition "V4 12×14 → 14×8", an offset "RB1 10×8 offset". */
export function pieceName(p) {
  const label = p.label || p.run;
  if (p.kind === 'transition') {
    const a = sizeText(p.sizeA), b = sizeText(p.sizeB);
    return a === b ? `${label} ${a} offset` : `${label} ${a} → ${b}`;
  }
  return p.size ? `${label} ${sizeText(p.size)}` : label;
}

// ───────────────────────────── air flow along the runs ─────────────────────────────

// what a supply line takes its air from, and where a return line takes it, at an end
const SUPPLY_FROM = new Set(['tap', 'riser', 'unit', 'vav_out']);
const RETURN_TO = new Set(['tap', 'riser', 'unit']);

/**
 * The cfm each run carries, per segment. Supply runs carry what is downstream of each segment's start; return /
 * exhaust runs what came in up to each segment's end - each the way its air goes (what feeds a supply at its end, a
 * return's tap or riser at its start: the other way). -> Map(runId -> { total, segs: [cfm], children })
 */
export function flows(job) {
  const runs = new Map(job.runs.map((r) => [r.id, r]));
  const memo = new Map();
  const visiting = new Set();
  const supplyLike = (r) => r.sys === 'SA' || r.sys === 'OA';
  const vavCfm = (tag) => job.vavs.find((v) => v.tag === tag)?.cfm ?? 0;
  const termCfm = (tag) => job.terminals.find((t) => t.tag === tag)?.cfm ?? 0;

  function along(r, p) {
    // distance along the run's plan polyline to the point closest to p
    const at = closestOnRun(r, p);
    let s = 0;
    for (let i = 0; i < at.seg; i++) s += Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
    return s + at.t * Math.hypot(r.pts[at.seg + 1][0] - r.pts[at.seg][0], r.pts[at.seg + 1][1] - r.pts[at.seg][1]);
  }
  function compute(id) {
    if (memo.has(id)) return memo.get(id);
    const r = runs.get(id);
    if (!r || visiting.has(id)) return { total: 0, segs: [], children: [] };
    visiting.add(id);
    const kids = [];   // { s (along), cfm, what }
    const len = [];
    let total = 0;
    for (let i = 0; i < r.pts.length - 1; i++) len.push(Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]));
    const L = len.reduce((a, b) => a + b, 0);
    for (const t of job.terminals) if (t.feed?.run === id) kids.push({ s: along(r, t.feed.tap), cfm: t.cfm ?? 0, what: itemKey('terminal', t.tag) });
    for (const c of job.collars) if (c.run === id) kids.push({ s: along(r, c.xy), cfm: termCfm(c.grille), what: itemKey('terminal', c.grille) });
    for (const o of job.runs) {
      if (o.id === id) continue;
      if (o.start.k === 'tap' && o.start.on === id) kids.push({ s: along(r, o.pts[0]), cfm: compute(o.id).total, what: itemKey('run', o.id) });
      if (o.end.k === 'tap' && o.end.on === id) kids.push({ s: along(r, o.pts[o.pts.length - 1]), cfm: compute(o.id).total, what: itemKey('run', o.id) });
    }
    if (r.end.k === 'vav_in') { const tag = boxAtEnd(job, r); if (tag) kids.push({ s: L, cfm: vavCfm(tag), what: itemKey('vav', tag) }); }
    if (r.start.k === 'drop' && r.start.grille) kids.push({ s: 0, cfm: termCfm(r.start.grille), what: itemKey('terminal', r.start.grille) });
    // (and a drop to a device at its end - round 7: a return dropping to its grille at its end carried nothing, and its
    // main missed that grille's air)
    if (r.end.k === 'drop' && r.end.grille) kids.push({ s: L, cfm: termCfm(r.end.grille), what: itemKey('terminal', r.end.grille) });
    if (supplyLike(r) && r.end.k === 'tee') for (const w of r.end.with || []) if (runs.get(w)?.start.k === 'tee') kids.push({ s: L, cfm: compute(w).total, what: itemKey('run', w) });
    if (!supplyLike(r) && r.start.k === 'tee') {
      // a return leaving a tee carries what the runs ending at that tee bring
      const p = r.pts[0];
      // (a tee that names its ducts: exactly those; else the ones ending within 3 ft of it)
      const named = r.start.with || [];
      for (const o of job.runs) {
        if (o.id === id || o.end.k !== 'tee') continue;
        const brings = named.length ? named.includes(o.id) : Math.hypot(o.pts[o.pts.length - 1][0] - p[0], o.pts[o.pts.length - 1][1] - p[1]) < 3 * FT;
        if (brings) kids.push({ s: 0, cfm: compute(o.id).total, what: itemKey('run', o.id) });
      }
    }
    total = kids.reduce((a, k) => a + (k.cfm || 0), 0);
    // which way the air goes along the line: a supply from what feeds it (a tap, a riser down from the roof, a unit, a
    // box's discharge) - from its start unless that is at its end; a return to where it goes (a tap on its main, a
    // riser, a unit) - to its end unless that is at its start (round 7: a supply drawn from its last diffuser to its
    // riser put all its unit's air through the small round at its far end; a return branch drawn from its tap out carried
    // only its first grille)
    const backward = supplyLike(r)
      ? SUPPLY_FROM.has(r.end.k) && !SUPPLY_FROM.has(r.start.k) && r.start.k !== 'tee'
      : RETURN_TO.has(r.start.k) && !RETURN_TO.has(r.end.k) && r.end.k !== 'tee';
    // (a supply going forward and a return going backward carry what is past each segment's start)
    const pastStart = supplyLike(r) !== backward;
    // (round 7) a line on a unit at each end - two rooftop units feeding one main from its two ends: each end's unit
    // gives (or takes) its own air - its CFM, else half - and a piece carries what goes past it either way (both
    // units' air was put through the first unit's riser)
    const fedAt = (e) => (e.k === 'unit' || e.k === 'riser') && !!e.tag;
    let split = null;
    if (fedAt(r.start) && fedAt(r.end) && total > 0) {
      const cfmOf = (e) => job.equipment.find((x) => x.tag === e.tag)?.cfm ?? null;
      const a = cfmOf(r.start), b = cfmOf(r.end);
      const fs = a > 0 && b > 0 ? (total * a) / (a + b) : a > 0 ? Math.min(a, total) : b > 0 ? total - Math.min(b, total) : total / 2;
      split = (s) => Math.abs(fs - kids.filter((k) => k.s < s).reduce((x, k) => x + (k.cfm || 0), 0));
    }
    const segs = [];
    let s0 = 0;
    for (let i = 0; i < len.length; i++) {
      const s1 = s0 + len[i];
      const cfm = split ? Math.max(split(Math.min(s0 + 0.5, s1)), split(Math.max(s1 - 0.5, s0)))
        : pastStart
          ? kids.filter((k) => k.s >= s0 - 0.5).reduce((a, k) => a + (k.cfm || 0), 0)
          : kids.filter((k) => k.s <= s1 + 0.5).reduce((a, k) => a + (k.cfm || 0), 0);
      segs.push(cfm);
      s0 = s1;
    }
    visiting.delete(id);
    const res = { total, segs, children: kids };
    memo.set(id, res);
    return res;
  }
  for (const r of job.runs) compute(r.id);
  return memo;
}

/** Where a supply run sits: 'upstream' of the boxes (mains, inlets) or 'downstream' (a box's branches). */
function supplyPlace(job, r, runs) {
  const seen = new Set();
  let cur = r;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.start.k === 'vav_out') return 'downstream';
    if (cur.end.k === 'vav_in' || cur.start.k === 'riser' || cur.start.k === 'unit' || cur.start.k === 'tee') return 'upstream';
    if (cur.start.k === 'tap' && cur.start.on) cur = runs.get(cur.start.on);
    else break;
  }
  return 'upstream';
}

// ───────────────────────────── the checks ─────────────────────────────

/**
 * Every problem JDcad sees in what is built (see the top of this file). The order is the list's: errors, warnings,
 * notes; within them connections, ceiling, clashes, airflow, counts.
 */
export function runChecks(job, model, { built = null, complete = true, standards = {}, kinds = null, fmt = null, linked = null, clash = null, cache = null } = {}) {
  // the lengths in the words: building lengths and heights (L) and small ones (S), in the document's display format
  // (the workspace passes it), else ft-in to the half inch
  const L = fmt?.long || ftIn, S = fmt?.short || inText;
  const out = [];
  const has = (k) => !built || built.has(k);
  const want = (k) => !kinds || kinds.has(k);
  const runs = new Map(job.runs.map((r) => [r.id, r]));
  const add = (p) => { if (!out.some((q) => q.key === p.key)) out.push(p); };
  // (round 7) a space with no ceiling (duct in sight): nothing hangs below a ceiling - the structure is still checked
  const ceiling = job.heights?.exposed ? null : job.heights?.ceiling ?? null;
  const structure = job.heights?.structure ?? null;
  if (want('connection')) {
    connections(job, model, { has, complete, runs, add, standards, L, S });
    for (const p of connectionProblems(job)) if (p.items.every(has)) add(p);   // the fitting net's: systems joined, taps on fittings, the guesses made when it opened
  }
  // (round 136) a tap off a main's top or bottom that the plan did not say (the reader guessed): to check, not silent
  if (want('connection')) for (const r of job.runs) for (const w of ['start', 'end']) {
    const e = r[w];
    if (e?.k === 'tap' && e.guess && (e.face === 'top' || e.face === 'bottom') && has(itemKey('run', r.id))) add({ key: `tapface:${r.id}:${w}`, kind: 'connection', sev: 'warn', text: `${r.id} taps the ${e.face} of ${e.on} (guessed)`, sub: 'The plan does not say whether it leaves the top or the bottom: pick Top or Bottom in its PROPERTIES (Leaves) when you know', items: [itemKey('run', r.id)] });
  }
  // (round 137) a vertical offset whose rise the drawing does not give: built at one duct diameter until someone sets it
  if (want('connection')) for (const r of job.runs) {
    if (r.leftOut || !has(itemKey('run', r.id))) continue;
    (r.vert || []).forEach((v, i) => {
      if (v.rise != null) return;
      add({ key: `vertrise:${r.id}:${i}`, kind: 'connection', sev: 'warn', text: `${r.id} has a vertical offset with no rise given (built at ${S(Math.round(acrossBend(r.segs[0].size)))})`, sub: 'The drawing does not give the rise - to check: type it in PROPERTIES (Offset rise) and pick Up or Down (Offset direction)', items: [itemKey('run', r.id)] });
    });
  }
  const roomCeilings = !job.heights?.exposed && job.rooms.some((r) => r.ceiling > 0);
  if (want('ceiling') && (ceiling != null || structure != null || roomCeilings)) ceilingCheck(job, model, { ceiling, structure, add, standards, L, S, job });   // as kindsRun says
  if (want('clash')) clashes(job, model, { add, standards, read: readRank(job), S });
  // (0.94.0) the other trades' models shown: what the duct hits, what comes within the clearance (clash.js)
  if (want('trades') && linked?.length) otherTrades(job, model, { has, add, linked, clash, cache, S });
  if (want('airflow')) airflow(job, model, { has, complete, runs, add, standards });
  if (want('count')) counts(job, { has, complete, add });
  // (0.104.0) each zone's make-up air against its exhaust (makeup.js): once everything is built, for the zones the person made
  if (want('makeup') && complete && job.zones?.length) for (const p of makeupProblems(job, makeupAir(job, { standards }))) add(p);
  // (0.104.0) a duct through a rated wall (a model's, or one marked by hand) with no damper of the wall's kind: once everything is built
  if (want('rated') && complete && (job.ratedWalls?.length || linked?.length)) for (const p of ratedProblems(job, ratedWalls(job, model, { standards, linked, built, cache }), { S })) add(p);
  // (0.91.0) the hangers laid out: SMACNA's spacing and sizes, rods clear of other duct (hangers.js)
  if (want('hangers') && job.hangers?.items && !getHangerTables()) {
    // (the shop's hanger tables are not entered: the hangers are not sized, and the list and drawings leave them out)
    const bad = hangerTablesState();
    add({ key: 'hanger:tables', kind: 'hangers', sev: 'warn', text: 'The hangers are not sized: your hanger tables are not entered', sub: bad.state === 'bad' ? `Your hanger tables file has a problem (${bad.errors[0]}) Fix it in TAKEOFF > Hangers > Hanger Tables…` : HANGER_TABLES_MISSING });
  } else if (want('hangers') && job.hangers?.items) {
    const lines = new Set(job.runs.filter((r) => has(`run:${r.id}`)).map((r) => r.id));
    const parts = hangerParts(job, model, job.hangers.items.filter((h) => lines.has(h.run)), standards);
    for (const p of hangerProblems({ ...job, runs: job.runs.filter((r) => lines.has(r.id)) }, model, parts, standards)) add(p);
  }
  // (round 8) lines left out of the takeoff (not this shop's work - a boiler's flue, tagged as the system that
  // it is and removed / excluded as needed): nothing only on them is the takeoff's problem; one note says so
  const leftOut = job.runs.filter((r) => r.leftOut && has(`run:${r.id}`));
  if (leftOut.length) {
    const keys = new Set(leftOut.map((r) => `run:${r.id}`));
    for (let i = out.length - 1; i >= 0; i--) if (out[i].items?.length && out[i].items.every((k) => keys.has(k))) out.splice(i, 1);
    const n = leftOut.length;
    add({ key: 'left-out', kind: 'count', sev: 'info', text: `${n} line${n === 1 ? '' : 's'} left out of the takeoff`, sub: `${leftOut.map((r) => r.id).join(', ')}: not in the takeoff list and not sent to AlmostCAM (PROPERTIES > Takeoff puts ${n === 1 ? 'it' : 'one'} back)`, items: [...keys] });
  }
  const sevRank = { error: 0, warn: 1, info: 2 };
  const kindRank = { connection: 0, ceiling: 1, clash: 2, trades: 3, airflow: 4, count: 5, hangers: 6, makeup: 7, rated: 8 };
  // within a kind, in the order the items were read (what the problem is about first)
  const read = readRank(job);
  const at = (p) => (p.items?.length && read.has(p.items[0]) ? read.get(p.items[0]) : Infinity);
  return out.sort((a, b) => sevRank[a.sev] - sevRank[b.sev] || kindRank[a.kind] - kindRank[b.kind] || at(a) - at(b));
}

/** Item key -> its place in the reading order. */
function readRank(job) {
  const m = new Map();
  (job.order || []).forEach((e, i) => m.set(itemKey(e.kind, e.id), i));
  return m;
}

function connections(job, model, { has, complete, runs, add, standards, L, S }) {
  // a duct line that is one device's runout alone: fed from its end, no other device fed from it, nothing tapped on it,
  // and a volume damper in it (round 7)
  const runoutOnly = (run, t) => {
    if (!(run.acc || []).some((a) => VOLUME_DAMPERS.has(a.type))) return false;
    const end = run.pts[run.pts.length - 1], start = run.pts[0];
    const atEnd = t.feed.atEnd === 'end' || t.feed.atEnd === 'start' || [end, start].some((p) => Math.hypot(p[0] - t.feed.tap[0], p[1] - t.feed.tap[1]) < 12);
    if (!atEnd) return false;
    if ((job.terminals || []).some((o) => o !== t && o.feed?.run === run.id)) return false;
    return !job.runs.some((o) => o !== run && [o.start, o.end].some((e) => (e.k === 'tap' || e.k === 'tee') && (e.on === run.id || (e.with || []).includes(run.id))));
  };
  const rk = (id) => itemKey('run', id);
  // (a line at existing duct, or running on to another sheet, at both its ends: one note that says so - round 7, two
  // notes word for word alike for a transfer duct's damper)
  const both = (kind) => { const n = new Map(); for (const e of model.ends) if (e.kind === kind) n.set(e.run, (n.get(e.run) || 0) + 1); return n; };
  const existingEnds = both('existing'), sheetEnds = both('continues');
  // (a line in the air at both ends: one problem that says so - round 7, the problems list showed "OA-1 16×6: open
  // end" twice, word for word)
  const openEnds = new Map();
  for (const e of model.ends) if (e.kind === 'open' && !/^open ended/i.test(e.note || '')) openEnds.set(e.run, (openEnds.get(e.run) || 0) + 1);
  const openBoth = new Set();
  for (const e of model.ends) {
    const r = runs.get(e.run);
    if (!r) continue;
    const name = `${r.id} ${sizeText(e.size)}`;
    const partnerBuilt = (k) => has(k);
    if (e.kind === 'open' && /^open ended/i.test(e.note || '')) {
      // left open on purpose (the drawing's open-ended duct tag; a riser standing alone, open below)
      add({ key: `openended:${e.run}:${e.which}`, kind: 'connection', sev: 'info', text: e.alone ? `${r.id} is open below` : `${r.id} is open ended`, sub: e.alone ? 'A riser standing alone, open at the bottom' : e.note, at: e.at, items: [rk(e.run)] });
      continue;
    }
    if (e.kind === 'open') {
      if (!complete) continue;
      if (openEnds.get(e.run) > 1) {
        if (!openBoth.has(e.run)) {
          const notes = [...new Set(model.ends.filter((o) => o.run === e.run && o.kind === 'open' && o.note).map((o) => o.note))];
          add({ key: `open:${e.run}`, kind: 'connection', sev: 'error', text: `${name}: open at both ends`, sub: notes.length ? notes.join('; ') : 'Both its ends are in the air: no fitting, cap, box or other sheet', at: e.at, items: [rk(e.run)] });
        }
        openBoth.add(e.run);
        continue;
      }
      add({ key: `open:${e.run}:${e.which}`, kind: 'connection', sev: 'error', text: `${name}: open end`, sub: e.note || 'It ends in the air: no fitting, cap, box or other sheet', at: e.at, items: [rk(e.run)] });
      continue;
    }
    if (e.kind === 'existing') {
      // (round 7: a renovation's new duct joins the duct that is there - no cap to make, nothing missing)
      const two = existingEnds.get(e.run) > 1;
      // (a tap on an existing main: its collar is made - said once per end)
      if (e.tap) { add({ key: `exist:${e.run}:${e.which}`, kind: 'connection', sev: 'info', text: `${r.id} taps existing duct`, sub: e.note || 'Its tap collar goes on the existing duct here', at: e.at, items: [rk(e.run)] }); continue; }
      add({ key: two ? `exist:${e.run}` : `exist:${e.run}:${e.which}`, kind: 'connection', sev: 'info', text: two ? `${r.id} meets existing duct at both ends` : `${r.id} meets existing duct`, sub: e.note || (two ? 'New duct put in existing duct: nothing is made at its ends' : 'The new duct joins the existing duct here'), at: e.at, items: [rk(e.run)] });
      continue;
    }
    if (e.kind === 'louver') {
      // (round 7: an outside air intake's duct, open to its wall louver - the louver bought, by others)
      add({ key: `louver:${e.run}:${e.which}`, kind: 'connection', sev: 'info', text: `${r.id} is open to a louver`, sub: e.note || 'The louver is bought (by others): nothing is made at this end', at: e.at, items: [rk(e.run)] });
      continue;
    }
    if (e.kind === 'continues') {
      const two = sheetEnds.get(e.run) > 1;
      add({ key: two ? `cont:${e.run}` : `cont:${e.run}:${e.which}`, kind: 'connection', sev: 'info', text: two ? `${r.id} continues off this sheet at both ends` : `${r.id} continues off this sheet`, sub: e.note || (e.sheet ? 'It runs on to another sheet: nothing is made at this end' : 'Capped at the area line'), at: e.at, items: [rk(e.run)] });
      continue;
    }
    if (e.kind === 'tap') {
      const parent = runs.get(e.on);
      if (!parent) { add({ key: `tap:${e.run}:${e.which}`, kind: 'connection', sev: 'error', text: `${r.id} taps into ${e.on || 'a duct'} that is not in the takeoff`, sub: '', at: e.at, items: [rk(e.run)] }); continue; }
      if (!partnerBuilt(rk(parent.id))) { if (complete) add({ key: `tapw:${e.run}`, kind: 'connection', sev: 'error', text: `${r.id} taps into ${parent.id}, which was not built`, sub: '', at: e.at, items: [rk(e.run), rk(parent.id)] }); continue; }
      const p = e.which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
      const on = closestOnRun(parent, p);
      const reach = parent.segs[on.seg].size.w / 2 + 6;
      if (on.dist > reach) add({ key: `tapoff:${e.run}:${e.which}`, kind: 'connection', sev: 'error', text: `${r.id} misses ${parent.id}`, sub: `Its ${e.which === 'start' ? 'start' : 'end'} is ${L(on.dist)} from ${parent.id}'s centerline`, at: e.at, items: [rk(e.run), rk(parent.id)] });
      continue;
    }
    if (e.kind === 'tee') {
      for (const w of e.with || []) {
        const o = runs.get(w);
        if (!o) { add({ key: `tee:${e.run}:${w}`, kind: 'connection', sev: 'error', text: `${r.id}'s tee names ${w}, which is not in the takeoff`, sub: '', at: e.at, items: [rk(e.run)] }); continue; }
        if (!partnerBuilt(rk(w))) { if (complete) add({ key: `teew:${e.run}:${w}`, kind: 'connection', sev: 'error', text: `${r.id}'s tee: ${w} was not built`, sub: '', at: e.at, items: [rk(e.run)] }); continue; }
        const near = Math.min(v3dist2(o.pts[0], e.at), v3dist2(o.pts[o.pts.length - 1], e.at));
        if (near > 2 * FT) add({ key: `teeoff:${e.run}:${w}`, kind: 'connection', sev: 'error', text: `${r.id} and ${w} do not meet at their tee`, sub: `${L(near)} apart`, at: e.at, items: [rk(e.run), rk(w)] });
      }
      continue;
    }
    if (e.kind === 'vav_in' || e.kind === 'vav_out') {
      const tag = e.kind === 'vav_in' ? boxAtEnd(job, r) : boxAtStart(job, r);
      const v = tag && job.vavs.find((x) => x.tag === tag);
      if (!v) { add({ key: `vav:${e.run}:${e.which}`, kind: 'connection', sev: 'error', text: `${r.id} ${e.kind === 'vav_in' ? 'goes to' : 'leaves'} a box that is not in the takeoff`, sub: tag || '', at: e.at, items: [rk(e.run)] }); continue; }
      if (!has(itemKey('vav', v.tag))) { if (complete) add({ key: `vavw:${e.run}`, kind: 'connection', sev: 'error', text: `${r.id}: ${v.tag} was not built`, sub: '', at: e.at, items: [rk(e.run)] }); continue; }
      // (round 7: a dual duct terminal's hot deck inlet against its own size)
      const hotDeck = e.kind === 'vav_in' && r[e.which]?.deck === 'hot';
      const want = hotDeck ? v.inletHot || v.inlet : v.inlet;
      const inWord = hotDeck ? 'hot deck inlet' : v.dual ? 'cold deck inlet' : 'inlet';
      if (e.kind === 'vav_in' && want && !e.transition && (e.size.shape !== 'round' || Math.abs(e.size.w - want) > 0.5)) {
        add({ key: `inlet:${e.run}`, kind: 'connection', sev: 'warn', text: `${r.id} is ${sizeText(e.size)}, ${v.tag}'s ${inWord} is ${want}"`, sub: 'The inlet duct should match the box (or have a transition)', at: e.at, items: [rk(e.run), itemKey('vav', v.tag)] });
      }
      continue;
    }
    if (e.kind === 'riser') {
      const eq = e.tag && job.equipment.find((x) => x.tag === e.tag);
      // (round 7: up through the roof and finished on top - how, said)
      const rf = !e.tag ? r[e.which]?.roof : null;
      if (rf) {
        const vent = rf.top === 'vent';
        add({ key: `roof:${e.run}:${e.which}`, kind: 'connection', sev: 'info', text: vent ? `${r.id} goes up to a roof vent` : `${r.id} goes up through the roof`, sub: vent ? 'The roof vent is bought (by others): the duct stops in its collar at the roof' : `${S(rf.above)} above the roof: ${ROOF_TOPS[rf.top].word.toLowerCase()}${rf.screen ? ', a bird screen' : ''}`, at: e.top || e.at, items: [rk(e.run)] });
        continue;
      }
      if (!e.tag) add({ key: `riser:${e.run}:${e.which}`, kind: 'connection', sev: 'info', text: `${r.id} rises off this floor`, sub: e.note || 'To the floor or roof above', at: e.top || e.at, items: [rk(e.run)] });
      else if (!eq) add({ key: `riser:${e.run}:${e.which}`, kind: 'connection', sev: 'warn', text: `${r.id} rises to ${e.tag}, which is not on the schedules`, sub: e.note || '', at: e.top || e.at, items: [rk(e.run)] });
      continue;
    }
    if (e.kind === 'drop') {
      const g = e.grille && job.terminals.find((t) => t.tag === e.grille);
      // (round 7: where it is said to go - through the floor - and what its outlet is, said)
      const own = r[e.which];
      const how = [Number.isFinite(own?.bottom) ? (own.bottom < 0 ? `through the floor, ${S(-own.bottom)} below it` : `to ${S(own.bottom)} up`) : null, own?.jt?.type ? `${fittingLabelOf(own.jt.type).toLowerCase()} at its outlet` : null].filter(Boolean).join(', ');
      if (!e.grille) add({ key: `drop:${e.run}:${e.which}`, kind: 'connection', sev: 'info', text: `${r.id} drops down`, sub: how ? `Down ${how}` : 'A drop with no grille named on it', at: e.at, items: [rk(e.run)] });
      else if (!g) add({ key: `drop:${e.run}`, kind: 'connection', sev: 'error', text: `${r.id} drops to a grille that is not in the takeoff`, sub: e.grille || '', at: e.at, items: [rk(e.run)] });
      continue;
    }
    if (e.kind === 'unit') {
      if (!job.equipment.some((x) => x.tag === e.tag)) add({ key: `unit:${e.run}:${e.which}`, kind: 'connection', sev: 'warn', text: `${r.id} runs to ${e.tag}, which is not in the takeoff`, sub: '', at: e.at, items: [rk(e.run)] });
    }
  }
  // rising branches (tee ups): the unit each goes up to, as a riser's
  for (const r of runs.values()) {
    if (!has(rk(r.id))) continue;
    (r.acc || []).forEach((ac, i) => {
      if (!RISING.has(ac.type)) return;
      // (a tee down's unit stands on the floor under it - round 7)
      const at = [ac.xy[0], ac.xy[1], ac.down ? 48 : job.heights?.structure ?? 168];
      const eq = ac.to && job.equipment.find((x) => x.tag === ac.to);
      // (a unit with its CFM typed has been looked at: the schedule the reading missed is no problem of the takeoff's)
      if (!ac.to) add({ key: `rising:${r.id}:${i}`, kind: 'connection', sev: 'info', text: ac.down ? `${r.id} has a drop off its bottom` : `${r.id} has a riser off its top`, sub: ac.down ? 'To a unit under it (PROPERTIES: Goes down to names its unit)' : 'To the floor or roof above (PROPERTIES: Goes up to names its unit)', at, items: [rk(r.id)] });
      else if (!eq || (eq.derived && !scheduleRow(job, ac.to))) add({ key: `rising:${r.id}:${i}`, kind: 'connection', sev: 'warn', text: ac.down ? `${r.id}'s drop goes down to ${ac.to}, which is not on the schedules` : `${r.id}'s riser goes up to ${ac.to}, which is not on the schedules`, sub: 'Type its CFM in PROPERTIES (pick the unit) when its schedule was not read', at, items: [rk(r.id)] });
    });
  }
  // transitions with too little room
  for (const p of model.pieces) {
    if (p.kind !== 'transition' || !p.short) continue;
    const same = p.sizeA.shape === p.sizeB.shape && Math.abs(p.sizeA.w - p.sizeB.w) < 0.01 && Math.abs(p.sizeA.d - p.sizeB.d) < 0.01;
    const label = p.label || p.run;
    const text = same ? `${label} ${sizeText(p.sizeB)}: a ${S(Math.abs(p.b[2] - p.a[2]))} offset needs ${S(p.need)}` : `${label}: ${sizeText(p.sizeA)} → ${sizeText(p.sizeB)} needs ${S(p.need)}`;
    add({ key: `trans:${p.key}:${p.seg}`, kind: 'connection', sev: 'warn', text, sub: `Only ${S(p.length)} of duct there — a steeper ${same ? 'offset' : 'transition'}`, at: v3.lerp(p.a, p.b, 0.5), items: [p.key] });
  }
  // terminals: fed, the right neck, flex not too long
  // (0.90.0) the job's spec's longest flex (Read Spec) over the shop's
  const specFlex = Number(job.spec?.duct?.flexFt) > 0 ? Number(job.spec.duct.flexFt) : null;
  const flexMax = (specFlex ?? standards.flexMaxFt?.value ?? 5) * FT;
  for (const t of job.terminals) {
    const k = itemKey('terminal', t.tag);
    if (!has(k)) continue;
    const at = [t.xy[0], t.xy[1], job.heights?.ceiling ?? 108];
    // a supply diffuser, or any air device fed by flex (TAKEOFF's Flex)
    const dropTo = job.runs.find((x) => (x.start.k === 'drop' && x.start.grille === t.tag) || (x.end.k === 'drop' && x.end.grille === t.tag));
    // (round 7: a diffuser on its duct's collar - a corridor's duct mounted diffusers - is fed by that duct)
    const onCol = !t.feed && job.collars.some((c) => c.grille === t.tag);
    // (round 7) reached both ways - a duct's end drops to it and a runout feeds it too (a reading that took both): one is
    // extra
    if (dropTo && t.feed) add({ key: `fed2:${t.tag}`, kind: 'connection', sev: 'error', text: `${t.tag} is fed twice`, sub: `${dropTo.id} drops to it and a runout from ${t.feed.run} feeds it too: take one of them off`, at, items: [k, itemKey('run', dropTo.id)] });
    if (((t.sys === 'SA' && t.kind !== 'grille') || t.feed) && !(dropTo && !t.feed) && !onCol) {
      const run = t.feed && runs.get(t.feed.run);
      if (!run) { add({ key: `fed:${t.tag}`, kind: 'connection', sev: 'error', text: `${t.tag} is not fed`, sub: t.feed ? `Its branch ${t.feed.run} is not in the takeoff` : 'No branch or flex goes to it', at, items: [k] }); continue; }
      if (!has(itemKey('run', run.id))) { if (complete) add({ key: `fedw:${t.tag}`, kind: 'connection', sev: 'error', text: `${t.tag}: its branch ${run.id} was not built`, sub: '', at, items: [k] }); continue; }
      const on = closestOnRun(run, t.feed.tap);
      if (on.dist > run.segs[on.seg].size.w / 2 + 6) add({ key: `fedoff:${t.tag}`, kind: 'connection', sev: 'error', text: `${t.tag}'s runout misses ${run.id}`, sub: `The spin-in is ${L(on.dist)} off the branch`, at, items: [k, itemKey('run', run.id)] });
      // its flex taken off: the runout (or the spin-in) stays, open at its end
      if (t.feed.noFlex) add({ key: `fed:${t.tag}`, kind: 'connection', sev: 'error', text: `${t.tag} is not fed`, sub: (t.feed.path || []).length || !t.feed.flex ? 'No flex from its runout' : `No flex from its spin-in on ${run.id}`, at, items: [k] });
      const flex = model.parts.find((p) => p.kind === 'flex' && p.tag === t.tag);
      if (flex && flex.length > flexMax) add({ key: `flex:${t.tag}`, kind: 'connection', sev: 'warn', text: `${t.tag}: ${L(flex.length)} of flex`, sub: `Longer than ${L(flexMax)}${specFlex ? ', the spec\'s longest' : ''}`, at, items: [k] });
      // (round 7) a damper of its own on a runout that has one: a duct line that is its runout alone (fed from its end, no
      // other device or branch on it) with a volume damper in it - two dampers listed for one runout
      if (t.vd && !(t.feed.path || []).length && runoutOnly(run, t)) {
        add({ key: `vd2:${t.tag}`, kind: 'connection', sev: 'warn', text: `${t.tag}'s runout has two volume dampers`, sub: `${run.id} has one in it: set ${t.tag}'s Volume damper to No`, at, items: [k, itemKey('run', run.id)] });
      }
    } else {
      const collar = job.collars.find((c) => c.grille === t.tag);
      // (a drop at either end: a transfer duct has a grille at both)
      const drop = job.runs.find((r) => (r.start.k === 'drop' && r.start.grille === t.tag) || (r.end.k === 'drop' && r.end.grille === t.tag));
      // (round 7: a grille in a wall opening has no duct)
      // (round 9: open to the plenum - a return through the ceiling - has no duct either)
      if (!collar && !drop && !t.wall && !t.plenum) add({ key: `grille:${t.tag}`, kind: 'connection', sev: 'error', text: `${t.tag} is not connected`, sub: 'No collar on a duct over it and no drop to it', at, items: [k] });
      else if (complete && (collar || drop)) {
        const r = runs.get(collar ? collar.run : drop.id);
        if (r && !has(itemKey('run', r.id))) add({ key: `grillew:${t.tag}`, kind: 'connection', sev: 'error', text: `${t.tag}: ${r.id} was not built`, sub: '', at, items: [k] });
      }
    }
  }
  // boxes: an inlet and a discharge
  for (const v of job.vavs) {
    const k = itemKey('vav', v.tag);
    if (!has(k)) continue;
    const at = [v.xy[0], v.xy[1], v.z ?? 120];
    const ins = boxInlets(job, v.tag);
    const outlet = job.runs.some((r) => r.start.k === 'vav_out' && boxAtStart(job, r) === v.tag);
    // (round 7: a dual duct terminal - its cold and its hot deck inlets, each from its main)
    // (round 9: a box on an existing main - the drawing shows its inlet on the existing duct: nothing missing, said once)
    if (!ins.cold && complete && v.inletExisting) add({ key: `vavex:${v.tag}`, kind: 'connection', sev: 'info', text: v.dual ? `${v.tag}'s cold deck inlet is on existing duct` : `${v.tag}'s inlet is on existing duct`, sub: 'The drawing shows it on an existing main: no inlet duct in this takeoff', at, items: [k] });
    else if (!ins.cold && complete) add({ key: `vavin:${v.tag}`, kind: 'connection', sev: 'error', text: v.dual ? `${v.tag} has no cold deck inlet` : `${v.tag} has no inlet duct`, sub: v.dual ? 'Nothing from the cold deck main goes to it' : 'Nothing from the main goes to it', at, items: [k] });
    if (v.dual && !ins.hot && complete && v.hotInletExisting) add({ key: `vavhotex:${v.tag}`, kind: 'connection', sev: 'info', text: `${v.tag}'s hot deck inlet is on existing duct`, sub: 'The drawing shows it on an existing main: no hot deck inlet duct in this takeoff', at, items: [k] });
    else if (v.dual && !ins.hot && complete) add({ key: `vavhot:${v.tag}`, kind: 'connection', sev: 'error', text: `${v.tag} has no hot deck inlet`, sub: 'Nothing from the hot deck main goes to it', at, items: [k] });
    if (!outlet && complete) add({ key: `vavout:${v.tag}`, kind: 'connection', sev: 'error', text: `${v.tag} has no discharge duct`, sub: 'Nothing leaves it: a duct\'s Start Out of it puts one on', at, items: [k] });
  }
}

const v3dist2 = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** Duct below the ceiling (into the room) or into the structure over it. */
function ceilingCheck(job, model, { ceiling, structure, add, standards, L, S }) {
  // (0.105.0) a room taken from the building has its own ceiling: a piece is checked against the ceiling of the room it is in
  // (a straight or a transition: of each room it reaches, the highest - the hardest to stay clear of), else the job's
  const own = !job.heights?.exposed && job.rooms.some((r) => r.ceiling > 0);
  const roomCeiling = (pts) => {
    if (!own) return null;
    let best = null;
    for (const p of pts) { const r = roomAt(job, p); if (r?.ceiling > 0 && (!best || r.ceiling > best.ceiling)) best = { ceiling: r.ceiling, room: r.number, at: p }; }
    return best;
  };
  const gapC = standards.clearanceIn?.ceiling ?? 2;
  const gapS = standards.clearanceIn?.structure ?? 1;
  const worst = new Map(); // key: run|kind -> worst
  const consider = (runKey, label, low, high, at, piece, pts = [at]) => {
    const mine = roomCeiling(pts);
    const ceil = mine ? mine.ceiling : ceiling;
    if (ceil != null && low < ceil + gapC - 0.25) {
      const k = `${runKey}|low`;
      const by = ceil + gapC - low;
      if (!worst.has(k) || worst.get(k).by < by) worst.set(k, { runKey, label, kind: 'low', by, at: mine?.at ? [mine.at[0], mine.at[1], at[2]] : at, z: low, piece, ceil, room: mine?.room });
    }
    if (structure != null && high > structure - gapS + 0.25) {
      const k = `${runKey}|high`;
      const by = high - (structure - gapS);
      if (!worst.has(k) || worst.get(k).by < by) worst.set(k, { runKey, label, kind: 'high', by, at, z: high, piece });
    }
  };
  for (const [idx, p] of model.pieces.entries()) {
    // level duct only: risers, drops and the turns into them go through the ceiling / structure on purpose
    // (and a riser's top over the roof: above it on purpose - round 7)
    if (p.riser || p.drop || p.riserTurn || p.roofTop) continue;
    let low, high, at, pts = null;
    if (p.kind === 'straight') {
      low = Math.min(p.a[2], p.b[2]) - p.size.d / 2; high = Math.max(p.a[2], p.b[2]) + p.size.d / 2; at = v3.lerp(p.a, p.b, 0.5);
      pts = [p.a, at, p.b];
    } else if (p.kind === 'transition') {
      low = Math.min(p.a[2] - p.sizeA.d / 2, p.b[2] - p.sizeB.d / 2); high = Math.max(p.a[2] + p.sizeA.d / 2, p.b[2] + p.sizeB.d / 2); at = v3.lerp(p.a, p.b, 0.5);
    } else if (p.kind === 'elbow') {
      low = p.at[2] - p.size.d / 2; high = p.at[2] + p.size.d / 2; at = p.at;
    } else continue;
    consider(p.key, pieceName(p), low, high, at, idx, pts || [at]);
  }
  for (const pt of model.parts) {
    if (pt.kind !== 'vav') continue;
    const low = pt.z - pt.casing.h / 2, high = pt.z + pt.casing.h / 2;
    consider(pt.key, pt.tag, low, high, v3.lerp(pt.casingStart, pt.casingEnd, 0.5), -1);
  }
  for (const w of worst.values()) {
    if (w.kind === 'low') {
      add({ key: `ceil:${w.runKey}`, kind: 'ceiling', sev: 'error', text: `${w.label} hangs below the ceiling`, sub: `Bottom at ${L(w.z)}, ceiling ${L(w.ceil)}${gapC ? ` + ${S(gapC)}` : ''}${w.room ? ` in room ${w.room}` : ''} — ${S(w.by)} too low`, at: w.at, items: [w.runKey], pieces: [w.piece] });
    } else {
      add({ key: `struct:${w.runKey}`, kind: 'ceiling', sev: 'error', text: `${w.label} runs into the structure`, sub: `Top at ${L(w.z)}, joists ${L(structure)}${gapS ? ` less ${S(gapS)}` : ''} — ${S(w.by)} too high`, at: w.at, items: [w.runKey], pieces: [w.piece] });
    }
  }
}

// ───────────────────────────── clashes ─────────────────────────────

/** Two oriented boxes overlap by more than `tol` (separating axis test) -> the smallest overlap, else 0. */
export function obbOverlap(A, B, tol = 0.5) {
  const axes = [...A.ax, ...B.ax];
  for (const a of A.ax) for (const b of B.ax) { const c = v3.cross(a, b); if (v3.len(c) > 1e-6) axes.push(v3.norm(c)); }
  const d = v3.sub(B.c, A.c);
  let minOver = Infinity;
  for (const L of axes) {
    const ra = A.h[0] * Math.abs(v3.dot(A.ax[0], L)) + A.h[1] * Math.abs(v3.dot(A.ax[1], L)) + A.h[2] * Math.abs(v3.dot(A.ax[2], L));
    const rb = B.h[0] * Math.abs(v3.dot(B.ax[0], L)) + B.h[1] * Math.abs(v3.dot(B.ax[1], L)) + B.h[2] * Math.abs(v3.dot(B.ax[2], L));
    const over = ra + rb - Math.abs(v3.dot(d, L));
    if (over <= tol) return 0;
    if (over < minOver) minOver = over;
  }
  return minOver;
}

/**
 * Which item keys are joined to which (a tap on its main, a tee, a box and its ducts, a grille and its drop) and
 * where they meet: Map('a|b' -> the plan points of the joint; none = the joint has no place of its own).
 */
function joinedPairs(job) {
  const s = new Map();
  const pair = (a, b, at) => {
    for (const key of [`${a}|${b}`, `${b}|${a}`]) {
      if (!s.has(key)) s.set(key, []);
      if (at) s.get(key).push(at);
    }
  };
  const endAt = (r, which) => (which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1]);
  for (const r of job.runs) {
    const k = itemKey('run', r.id);
    for (const [which, e] of [['start', r.start], ['end', r.end]]) {
      if (e.on) pair(k, itemKey('run', e.on), endAt(r, which));
      for (const w of e.with || []) pair(k, itemKey('run', w), endAt(r, which));
      if (e.grille) pair(k, itemKey('terminal', e.grille), endAt(r, which));
    }
    if (r.end.k === 'vav_in') { const t = boxAtEnd(job, r); if (t) pair(k, itemKey('vav', t), endAt(r, 'end')); }
    if (r.start.k === 'vav_out') { const t = boxAtStart(job, r); if (t) pair(k, itemKey('vav', t), endAt(r, 'start')); }
    if (r.start.k === 'riser' || r.end.k === 'riser') for (const e of job.equipment) if (e.risers?.some((x) => x.run === r.id)) pair(k, itemKey('equipment', e.tag), endAt(r, r.start.k === 'riser' ? 'start' : 'end'));
    // (round 7) a tee up's riser or a tee down's drop meets the unit it names there (a drop lands on its unit's top)
    for (const ac of r.acc || []) if (RISING.has(ac.type) && ac.to) pair(k, itemKey('equipment', ac.to), ac.xy);
  }
  // runs meeting at one tee that names no ducts (each with a tee end, within 2 ft of each other)
  const teeEnds = (r) => [[r.start, r.pts[0]], [r.end, r.pts[r.pts.length - 1]]].filter(([e]) => e.k === 'tee' && !(e.with || []).length).map(([, p]) => p);
  for (const a of job.runs) for (const b of job.runs) {
    if (a.id >= b.id) continue;
    for (const p of teeEnds(a)) for (const q of teeEnds(b)) if (v3dist2(p, q) < 2 * FT) pair(itemKey('run', a.id), itemKey('run', b.id), p);
  }
  for (const t of job.terminals) {
    if (t.feed?.run) pair(itemKey('terminal', t.tag), itemKey('run', t.feed.run), t.feed.tap || null);
    for (const c of job.collars) if (c.grille === t.tag) pair(itemKey('terminal', t.tag), itemKey('run', c.run), c.xy);
  }
  return s;
}

/**
 * Two joined items only excuse each other where they meet: `places` = the joints' plan points (none given: the joint
 * has no place, so anywhere), the pair `A`, `B` (clash boxes) counts as meeting when their middle is within a box's
 * reach of one. Anywhere else along them a crash is a crash.
 */
function meetsAt(places, A, B) {
  if (!places) return false;
  if (!places.length) return true;
  const mid = [(A.c[0] + B.c[0]) / 2, (A.c[1] + B.c[1]) / 2];
  const reach = Math.max(...A.h, ...B.h) + FT;
  return places.some((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) <= reach);
}

function clashes(job, model, { add, standards, read, S }) {
  const tight = standards.clashIn?.tight ?? 0.5;
  const crash = standards.clashIn?.crash ?? 2;
  const joined = joinedPairs(job);
  const worst = new Map();   // item pair -> { over, A, B }
  // a coarse sweep on x keeps this quick for a few thousand boxes
  const ext = model.boxes.map((b) => {
    const r = [0, 1, 2].map((i) => b.h[0] * Math.abs(b.ax[0][i]) + b.h[1] * Math.abs(b.ax[1][i]) + b.h[2] * Math.abs(b.ax[2][i]));
    return { b, min: v3.sub(b.c, r), max: v3.add(b.c, r) };
  }).sort((p, q) => p.min[0] - q.min[0]);
  for (let i = 0; i < ext.length; i++) {
    const A = ext[i];
    for (let j = i + 1; j < ext.length && ext[j].min[0] <= A.max[0]; j++) {
      const B = ext[j];
      if (A.b.key === B.b.key) continue;
      if (A.max[1] < B.min[1] || B.max[1] < A.min[1] || A.max[2] < B.min[2] || B.max[2] < A.min[2]) continue;
      if (meetsAt(joined.get(`${A.b.key}|${B.b.key}`), A.b, B.b)) continue;
      const over = obbOverlap(A.b, B.b, tight);
      if (!over) continue;
      const pk = [A.b.key, B.b.key].sort().join('|');
      const w = worst.get(pk);
      if (!w || over > w.over) worst.set(pk, { over, A: A.b, B: B.b });
    }
  }
  const name = (bx) => {
    const p = bx.piece >= 0 ? model.pieces[bx.piece] : null;
    return p ? pieceName(p) : bx.key.split(':').slice(1).join(':');
  };
  const rank = (k) => (read.has(k) ? read.get(k) : Infinity);
  for (const [pk, w] of worst) {
    // the one read later crashes into the one already there
    const [A, B] = rank(w.A.key) >= rank(w.B.key) ? [w.A, w.B] : [w.B, w.A];
    const over = w.over;
    const at = v3.lerp(A.c, B.c, 0.5);
    // pieces: the two pieces that meet (numbers in the model checked; -1 for a box or unit: the whole item)
    if (over >= crash) add({ key: `clash:${pk}`, kind: 'clash', sev: 'error', text: `${name(A)} crashes into ${name(B)}`, sub: `They overlap by ${S(over)} — one has to go over, under or around`, at, items: [A.key, B.key], pieces: [A.piece, B.piece] });
    else add({ key: `clash:${pk}`, kind: 'clash', sev: 'warn', text: `${name(A)} is tight against ${name(B)}`, sub: `They overlap by ${S(over)} — nudge one up, down or over`, at, items: [A.key, B.key], pieces: [A.piece, B.piece] });
  }
}

/**
 * (0.94.0) The duct against the other trades' models loaded in (clash.js): what it hits - an error, how deep, wholly
 * inside - what comes within the clearance - a warning, how far off - and what the person accepted, a note. One a
 * piece and an element, at the middle of where they meet.
 */
function otherTrades(job, model, { has, add, linked, clash, cache, S }) {
  const clearance = clash?.clearance > 0 ? clash.clearance : 0;
  const found = clashesOf(model.boxes.filter((b) => has(b.key)), linked, { clearance, accepted: new Set(clash?.accepted || []), cache });
  const name = (item, piece) => {
    const p = piece >= 0 ? model.pieces[piece] : null;
    return p && p.key === item ? pieceName(p) : item.split(':').slice(1).join(':');
  };
  for (const c of found) {
    const md = linked.find((m) => m.id === c.model);
    const what = elementWords(c.element);
    const where = `${TRADE_WORDS[c.element.trade] || 'Other'}, ${md?.name || 'a model'}`;
    const piece = name(c.item, c.piece);
    const link = { key: c.key, model: c.model, element: c.element.index, accepted: c.accepted, hard: c.hard, inside: c.inside, depth: c.depth, gap: c.gap, what, trade: c.element.trade, ifc: c.element.ifc, guid: c.element.guid, name: c.element.name };
    const base = { key: `trades:${c.key}`, kind: 'trades', at: c.at, items: [c.item], pieces: [c.piece], link };
    if (c.accepted) add({ ...base, sev: 'info', text: `Accepted: ${piece} ${c.hard ? 'hits' : 'is close to'} ${what}`, sub: `${where} — accepted as it is (pick it, then Not Accepted, to check it again)` });
    else if (c.hard) add({ ...base, sev: 'error', text: `${piece} hits ${what}`, sub: `${where}: ${c.inside ? 'it runs inside it' : `${S(c.depth)} into it`} — go over, under or around` });
    else add({ ...base, sev: 'warn', text: `${piece} is within ${S(clearance)} of ${what}`, sub: `${where}: ${c.gap < 0.25 ? 'touching' : `${S(c.gap)} off`} — less room than the ${S(clearance)} clearance` });
  }
}

// ───────────────────────────── air flow and counts ─────────────────────────────

function airflow(job, model, { has, complete, runs, add, standards }) {
  const tol = (standards.airflowTolerancePct?.value ?? 10) / 100;
  // the terminals on each box against the box's cfm (once the box's branch is all read)
  const linked = job.terminals.some((t) => t.vav || t.feed);
  for (const v of job.vavs) {
    const k = itemKey('vav', v.tag);
    if (!has(k) || !v.cfm) continue;
    const terms = job.terminals.filter((t) => t.vav === v.tag || terminalsBox(job, t, runs) === v.tag);
    if (!terms.length) {
      // nothing takes the box's air off: a problem when the takeoff ties diffusers to boxes, else it cannot say
      // (say where the air stops: no duct leaves the box, or its discharge duct reaches no air device - that duct
      // ringed with the box)
      const outRun = job.runs.find((r) => r.start.k === 'vav_out' && boxAtStart(job, r) === v.tag);
      const sub = !linked ? 'The takeoff does not say which diffusers this box feeds'
        : !outRun ? `The box is ${cfmText(v.cfm)} and no duct leaves it`
          : `${outRun.id} leaves it but reaches no diffuser or grille (${cfmText(v.cfm)} with nowhere to go): connect its end`;
      if (complete) add({ key: `boxcfm:${v.tag}`, kind: 'airflow', sev: linked ? 'warn' : 'info', text: `${v.tag}: no diffusers fed from it`, sub, at: [v.xy[0], v.xy[1], (v.z ?? 120) + 12], items: [k, ...(outRun ? [itemKey('run', outRun.id)] : [])] });
      continue;
    }
    if (!complete && terms.some((t) => !has(itemKey('terminal', t.tag)))) continue;
    const sum = terms.reduce((a, t) => a + (t.cfm || 0), 0);
    if (Math.abs(sum - v.cfm) > tol * v.cfm) {
      add({ key: `boxcfm:${v.tag}`, kind: 'airflow', sev: 'warn', text: `${v.tag}: diffusers add up to ${cfmText(sum)}, the box is ${cfmText(v.cfm)}`, sub: sum < v.cfm ? `${cfmText(v.cfm - sum)} short — diffusers on another sheet, or missed?` : `${cfmText(sum - v.cfm)} over the box`, at: [v.xy[0], v.xy[1], (v.z ?? 120) + 12], items: [k, ...terms.map((t) => itemKey('terminal', t.tag))] });
    }
  }
  // terminals over their type's cfm
  for (const t of job.terminals) {
    if (!has(itemKey('terminal', t.tag))) continue;
    const type = job.types[t.type];
    if (type?.maxCfm && t.cfm > type.maxCfm) add({ key: `typecfm:${t.tag}`, kind: 'airflow', sev: 'warn', text: `${t.tag}: ${cfmText(t.cfm)} on a type ${t.type}`, sub: `Type ${t.type} is good for ${cfmText(type.maxCfm)}`, at: [t.xy[0], t.xy[1], job.heights?.ceiling ?? 108], items: [itemKey('terminal', t.tag)] });
  }
  // air speed in every built segment and runout
  const V = standards.velocityFpm || {};
  const F = standards.frictionInWg || {};
  const fl = flows(job);
  for (const r of job.runs) {
    const k = itemKey('run', r.id);
    if (!has(k)) continue;
    const f = fl.get(r.id);
    if (!f) continue;
    const limit = r.sys === 'SA' ? (supplyPlace(job, r, runs) === 'downstream' ? V.supplyDownstream : V.supplyUpstream) : r.sys === 'RA' ? V.return : r.sys === 'EA' ? V.exhaust : r.sys === 'OA' ? V.outside : V.return;
    if (!limit) continue;
    let worst = null;
    r.segs.forEach((sg, i) => {
      const cfm = f.segs[i] || 0;
      const fpm = cfm / (sizeArea(sg.size) / 144);
      if (fpm > limit && (!worst || fpm > worst.fpm)) worst = { fpm, cfm, i, size: sg.size };
    });
    // (round 9) duct sizing by equal friction (sizing.js, the ASHRAE duct design chapter): a duct losing more than the
    // job's design rate (Takeoff Standards) and its tolerance is undersized for the air through it - with the size of the
    // same depth that carries it at the rate; one losing a small share of it is oversized (a note). Never changes a size.
    const rateFor = r.sys === 'SA' ? (supplyPlace(job, r, runs) === 'downstream' ? F.supplyDownstream : F.supplyUpstream) : r.sys === 'RA' ? F.return : r.sys === 'EA' ? F.exhaust : r.sys === 'OA' ? F.outside : F.return;
    // (mains and branches only: a runout to one air device is sized by its neck, and its air speed is checked below; a
    // line whose air is not all counted - a branch carrying on to another sheet or to existing duct - is never called
    // oversized)
    const tree = served(job, r.id);
    // (a short line into a box's inlet is sized by the box's inlet, as the schedule picks it)
    const runLen = r.pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - r.pts[i][0], p[1] - r.pts[i][1]), 0);
    const inlet = (r.end.k === 'vav_in' || r.start.k === 'vav_in') && runLen <= 180;
    if (rateFor > 0 && tree.devices >= 2 && !inlet) {
      let hi = null, lo = null;
      r.segs.forEach((sg, i) => {
        const cfm = f.segs[i] || 0, s = sg.size;
        if (!(cfm > 0) || !s?.w) return;
        const shape = s.shape === 'round' ? 'round' : s.shape === 'oval' ? 'oval' : 'rect';
        const h = shape === 'round' ? s.w : s.d;
        if (!(h > 0)) return;
        const loss = sectionLoss({ q: cfm, shape, w: s.w, h, air: jobAir(job) }).rate;
        const x = { i, cfm, size: s, shape, h, loss };
        if (loss > rateFor * (1 + (F.overPct ?? 25) / 100) && (!hi || loss > hi.loss)) hi = x;
        if (loss < rateFor * (F.lowShare ?? 0.25) && (!lo || loss < lo.loss)) lo = x;
      });
      const fit = (x) => sizeSection({ q: x.cfm, rate: rateFor, shape: x.shape, h: x.shape === 'round' ? null : x.h, air: jobAir(job) });
      const sz = (o) => sizeText(o.shape === 'round' ? { shape: 'round', w: o.w } : { shape: o.shape === 'oval' ? 'oval' : undefined, w: o.w, d: o.h });
      const rateText = (v) => `${v.toFixed(2)}" w.g. per 100 ft`;
      const at = (x) => { const p = r.pts[x.i], q = r.pts[x.i + 1]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (r.segs[x.i].z ?? 120)]; };
      if (hi) {
        const s = fit(hi);
        add({ key: `friction:${r.id}`, kind: 'airflow', sev: 'warn', text: `${r.id} ${sizeText(hi.size)}: undersized for ${cfmText(hi.cfm)}`, sub: `It loses ${rateText(hi.loss)}, over the ${rateText(rateFor)} design rate${s ? ` - ${sz(s)} carries it at ${rateText(s.rate)}` : ''}`, at: at(hi), items: [k] });
      } else if (lo && !tree.open) {
        const s = fit(lo);
        const smaller = s && s.w < lo.size.w;
        if (smaller) add({ key: `friction:${r.id}`, kind: 'airflow', sev: 'info', text: `${r.id} ${sizeText(lo.size)}: oversized for ${cfmText(lo.cfm)}`, sub: `It loses ${rateText(lo.loss)}, a small share of the ${rateText(rateFor)} design rate - ${sz(s)} would carry it`, at: at(lo), items: [k] });
      }
    }
    if (worst) {
      const p = r.pts[worst.i], q = r.pts[worst.i + 1];
      add({ key: `fpm:${r.id}`, kind: 'airflow', sev: 'warn', text: `${r.id} ${sizeText(worst.size)}: ${Math.round(worst.fpm).toLocaleString('en-US')} fpm`, sub: `${cfmText(worst.cfm)} through it — over ${limit.toLocaleString('en-US')} fpm`, at: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (r.segs[worst.i].z ?? 120)], items: [k] });
    }
  }
  if (V.runout) {
    for (const t of job.terminals) {
      if (t.sys !== 'SA' || !t.neck || !t.cfm || !has(itemKey('terminal', t.tag))) continue;
      const fpm = t.cfm / (sizeArea(t.neck) / 144);
      if (fpm > V.runout) add({ key: `neckfpm:${t.tag}`, kind: 'airflow', sev: 'warn', text: `${t.tag} ${sizeText(t.neck)} neck: ${Math.round(fpm)} fpm`, sub: `${cfmText(t.cfm)} — over ${V.runout} fpm for a runout`, at: [t.xy[0], t.xy[1], job.heights?.ceiling ?? 108], items: [itemKey('terminal', t.tag)] });
    }
  }
  void model;
}

/** What a run serves (round 9, the duct sizing check): the air devices on it and on the lines tapped off it, and whether any of
 * them carries on past what is taken off (to another sheet, to existing duct, open). */
function served(job, id, seen = new Set()) {
  if (seen.has(id)) return { devices: 0, open: false };
  seen.add(id);
  let devices = job.terminals.filter((t) => t.feed?.run === id).length + job.collars.filter((c) => c.run === id).length;
  let open = false;
  const r = job.runs.find((x) => x.id === id);
  for (const e of r ? [r.start, r.end] : []) if (e?.k === 'open' && (e.sheet || e.existing)) open = true;
  // (a main ending at a VAV box's inlet: what the box's discharge lines serve)
  for (const e of r ? [r.start, r.end] : []) {
    if (e?.k !== 'vav_in' || !e.tag) continue;
    for (const o of job.runs) if (o.id !== id && o.start.k === 'vav_out' && (o.start.tag === e.tag || boxAtStart(job, o) === e.tag)) {
      const s = served(job, o.id, seen);
      devices += s.devices; open = open || s.open;
    }
  }
  for (const o of job.runs) {
    if (o.id === id) continue;
    if ((o.start.k === 'tap' && o.start.on === id) || (o.end.k === 'tap' && o.end.on === id)) {
      const s = served(job, o.id, seen);
      devices += s.devices; open = open || s.open;
    }
  }
  return { devices, open };
}

/** The box a terminal hangs on, through its branch (when the takeoff does not say). */
function terminalsBox(job, t, runs) {
  // (fed by flex from its branch, on its duct's collar - round 7: a room's duct-mounted supply grilles were on no box -
  // or by the end of a duct dropping to it)
  const col = job.collars.find((c) => c.grille === t.tag);
  const r0 = (t.feed && runs.get(t.feed.run)) || (col && runs.get(col.run)) || job.runs.find((x) => (x.start.k === 'drop' && x.start.grille === t.tag) || (x.end.k === 'drop' && x.end.grille === t.tag));
  // up its branch's taps first (the usual way), then through the ducts it is joined to - a tee (round 7: a box's
  // discharge teed into two branches, a bullhead: the diffusers past the tee were on no box)
  let r = r0;
  const seen = new Set();
  while (r && !seen.has(r.id)) {
    seen.add(r.id);
    if (r.start.k === 'vav_out') return boxAtStart(job, r);
    r = r.start.k === 'tap' ? runs.get(r.start.on) : null;
  }
  if (!r0) return null;
  const todo = [r0], met = new Set([r0.id]);
  const next = (x) => [x.start, x.end].flatMap((e) => (e.k === 'tap' && e.on ? [e.on] : e.k === 'tee' ? (e.with || []) : []));
  while (todo.length && met.size < 400) {
    const x = todo.shift();
    if (x.start.k === 'vav_out') return boxAtStart(job, x);
    if (x.end.k === 'vav_out') return x.end.tag || null;
    for (const id of next(x)) { const o = runs.get(id); if (o && !met.has(o.id)) { met.add(o.id); todo.push(o); } }
  }
  return null;
}

function counts(job, { has, complete, add }) {
  const onSheet = new Set(job.vavs.map((v) => v.tag));
  const rooms = new Set(job.rooms.map((r) => r.number));
  // boxes on the schedule for rooms on this sheet that were not found; boxes found that are not on the schedule
  if (job.schedules.vav.length) {
    for (const s of job.schedules.vav) {
      const here = s.rooms.filter((r) => rooms.has(r));
      if (!here.length || onSheet.has(s.tag)) continue;
      if (complete) add({ key: `sched:${s.tag}`, kind: 'count', sev: 'warn', text: `${s.tag} is on the schedule but not on this sheet`, sub: `It serves ${here.join(', ')}`, at: centroidOfRooms(job, here), items: [] });
    }
    for (const v of job.vavs) {
      if (!has(itemKey('vav', v.tag))) continue;
      const s = job.schedules.vav.find((x) => x.tag === v.tag);
      if (!s) { add({ key: `nosched:${v.tag}`, kind: 'count', sev: 'warn', text: `${v.tag} is not on the VAV schedule`, sub: '', at: [v.xy[0], v.xy[1], v.z ?? 120], items: [itemKey('vav', v.tag)] }); continue; }
      if (s.cfm && v.cfm && Math.abs(s.cfm - v.cfm) > 1) add({ key: `schedcfm:${v.tag}`, kind: 'count', sev: 'warn', text: `${v.tag}: ${cfmText(v.cfm)} on the plan, ${cfmText(s.cfm)} on the schedule`, sub: '', at: [v.xy[0], v.xy[1], v.z ?? 120], items: [itemKey('vav', v.tag)] });
      if (s.inlet && v.inlet && Math.abs(s.inlet - v.inlet) > 0.5) add({ key: `schedin:${v.tag}`, kind: 'count', sev: 'warn', text: `${v.tag}: ${v.inlet}" inlet on the plan, ${s.inlet}" on the schedule`, sub: '', at: [v.xy[0], v.xy[1], v.z ?? 120], items: [itemKey('vav', v.tag)] });
    }
  }
  // terminal types: on the schedule, neck as scheduled
  for (const t of job.terminals) {
    if (!has(itemKey('terminal', t.tag)) || !t.type) continue;
    const type = job.types[t.type];
    const at = [t.xy[0], t.xy[1], job.heights?.ceiling ?? 108];
    if (!type && Object.keys(job.types).length) { add({ key: `notype:${t.tag}`, kind: 'count', sev: 'warn', text: `${t.tag}: type ${t.type} is not on the air device schedule`, sub: '', at, items: [itemKey('terminal', t.tag)] }); continue; }
    if (type?.neck && t.neck) {
      const tn = type.neck, n = t.neck;
      if (t.sys === 'SA' && t.kind !== 'grille') {
        // a diffuser: the runout the plan writes is its neck
        if (tn.shape !== n.shape || Math.abs(tn.w - n.w) > 0.5 || Math.abs(tn.d - n.d) > 0.5) add({ key: `neck:${t.tag}`, kind: 'count', sev: 'warn', text: `${t.tag}: ${sizeText(n)} runout, type ${t.type} has a ${sizeText(tn)} neck`, sub: 'The runout does not match the air device schedule', at, items: [itemKey('terminal', t.tag)] });
      } else {
        // a grille: what the plan writes at it is the duct / collar into it, which has to fit its neck
        // (round 7) a grille in a wall has no duct: its size is the wall's opening (and its fire damper's)
        const fits = (a, b) => a.w <= b.w + 0.5 && a.d <= b.d + 0.5;
        const into = t.wall ? (t.fd ? 'fire damper' : 'wall opening') : 'collar';
        const sub = t.wall ? `The ${t.fd ? 'fire damper in the wall' : 'opening in the wall'} is bigger than type ${t.type}'s neck` : `The duct into the grille is bigger than type ${t.type}'s neck`;
        if (!fits(n, tn) && !fits({ w: n.d, d: n.w }, tn)) add({ key: `neck:${t.tag}`, kind: 'count', sev: 'warn', text: `${t.tag}: ${sizeText(n)} ${into} on a ${sizeText(tn)} neck`, sub, at, items: [itemKey('terminal', t.tag)] });
        else if (!t.feed && !t.wall && !t.plenum) {
          // (round 7) a grille on a duct's end or at the foot of its drop: that end has to fit its neck (a 12x12 exhaust
          // drawn to a sidewall grille with a 12x6 neck: a transition onto it, or a bigger grille - nothing said)
          const r = job.runs.find((x) => ['start', 'end'].some((w) => x[w].k === 'drop' && x[w].grille === t.tag));
          const atEnd = r && r.end.k === 'drop' && r.end.grille === t.tag;
          const s = r ? (atEnd ? r.segs[r.segs.length - 1] : r.segs[0])?.size : null;
          if (s && !fits(s, n) && !fits({ w: s.d, d: s.w }, n)) add({ key: `neck:${t.tag}`, kind: 'count', sev: 'warn', text: `${t.tag}: ${sizeText(s)} duct on a ${sizeText(n)} neck`, sub: `${r.id}'s end is bigger than ${t.tag}'s neck: a transition onto it, or a bigger grille?`, at, items: [itemKey('terminal', t.tag), itemKey('run', r.id)] });
        }
      }
    }
  }
  // rooms on a box's schedule line that none of its diffusers reach (by room tag - a takeoff with room outlines is exact)
  if (complete && job.rooms.length && job.schedules.vav.length) {
    const fed = new Map();
    for (const t of job.terminals) {
      if (t.sys !== 'SA' || !t.vav) continue;
      const room = roomOf(job, t.xy);
      if (!room) continue;
      if (!fed.has(t.vav)) fed.set(t.vav, new Set());
      fed.get(t.vav).add(room);
    }
    const exact = job.rooms.some((r) => r.poly);
    for (const s of job.schedules.vav) {
      if (!onSheet.has(s.tag)) continue;
      for (const room of s.rooms) {
        if (!rooms.has(room) || fed.get(s.tag)?.has(room)) continue;
        add({ key: `room:${s.tag}:${room}`, kind: 'count', sev: exact ? 'warn' : 'info', text: `${room}: no diffuser from ${s.tag}`, sub: `The schedule has ${s.tag} serving ${room}${exact ? '' : ' (matched by the room tag — check it)'}`, at: centroidOfRooms(job, [room]), items: [itemKey('vav', s.tag)] });
      }
    }
  }
}

function centroidOfRooms(job, numbers) {
  const pts = job.rooms.filter((r) => numbers.includes(r.number) && r.xy).map((r) => r.xy);
  if (!pts.length) return null;
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length, job.heights?.ceiling ?? 108];
}

/** The problems by kind and severity: { error, warn, info, byKind: { connection: n, ... } }. */
export function tally(problems) {
  const t = { error: 0, warn: 0, info: 0, byKind: {} };
  for (const p of problems) { t[p.sev] += 1; t.byKind[p.kind] = (t.byKind[p.kind] || 0) + (p.sev === 'info' ? 0 : 1); }
  return t;
}

export { v3, roomOf };
