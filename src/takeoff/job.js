// Takeoff job (pure, Node-tested): what the takeoff engine reads off a drawing set, in one shape JDcad builds from.
//
// Two inputs are understood:
//   design   a takeoff with geometry (runs with plan points, sizes and heights per segment, VAV boxes, terminals with
//            their flex feed, collars, rooms, air device types) - what the real QA set's hand-made takeoff is,
//            and what the engine hands over as it reads a plan sheet
//   engine   the takeoff engine's job.json v0 (equipment, rooms, terminals, duct_runs with polyline_ft, sheets) - the
//            schedule-first output; duct runs carry one size and no heights
// Both become a JOB: every length in INCHES (plan x / y from the job's origin, z above the job's level), sizes as
// { shape: 'rect' | 'round' | 'oval', w, d } (oval = flat oval, w the long side across, d the short side up).
//
//   job = { name, number, source, level, heights: { ceiling, structure, levelHeight }, jointIn, sheet,
//           runs, vavs, terminals, collars, equipment, rooms, types, schedules, flags, order }
//   run = { id, sys, pts: [[x, y]], segs: [{ size, z }], start: End, end: End, style, note, src }
//   End = { k: 'riser' | 'tee' | 'tap' | 'vav_in' | 'vav_out' | 'cap' | 'drop' | 'open', on, with, tag, grille, to, note }
//
// `order` is the reading order of the items (what the stand-in engine plays): schedules first, then the plan the way a
// person takes it off - the mains from the unit, box by box (inlet, box, its branch, its diffusers), then the return.

import { allowedParam } from '../duct/jdfittings.js';
import { fabOf, fabOut } from './fab.js';
import { readScope, scopeOut, scopeText } from './scopes.js';
import { RISING } from './accessories.js';
import { zonesOf, zonesJson } from './makeup.js';
import { ratedWallsOf, ratedWallsJson } from './ratedwalls.js';

/** A piece of duct's wall (its label's "DW", "LINED"; none: single wall) - what the takeoff lists and AlmostCAM is told. */
export const WALLS = { double: { label: 'Double wall', short: 'DW' }, lined: { label: 'Lined', short: 'LINED' } };

/**
 * The wall of a built piece (geometry.js): a straight's own piece of its line, a fitting's pieces on each side (one of
 * them is enough), an end's or a riser's turn its line's last (or first) piece. -> 'double' | 'lined' | null
 */
export function pieceWall(job, p) {
  const r = p?.run ? job.runs.find((x) => x.id === p.run) : null;
  if (!r) return null;
  const n = r.segs.length;
  // (round 7) an elbow's or a transition's own wall, set in PROPERTIES (its vertex's fit.wall): over its ducts'
  const k = p.kind === 'elbow' ? p.vtx : p.kind === 'transition' && Number.isInteger(p.seg) ? p.seg : null;
  const own = Number.isInteger(k) ? r.fit?.[k]?.wall : null;
  if (own) return own === 'single' ? null : WALLS[own] ? own : null;
  // (a transition's seg is the piece after its vertex)
  const at = p.kind === 'transition' && Number.isInteger(p.seg) ? [p.seg - 1, p.seg] : Number.isInteger(p.seg) ? [p.seg] : Number.isInteger(p.vtx) ? [p.vtx - 1, p.vtx] : [p.which === 'end' ? n - 1 : 0];
  return at.map((i) => r.segs[Math.max(0, Math.min(n - 1, i))]?.wall).find((w) => WALLS[w]) || null;
}

// ───────────────────────────── a lined duct's liner (round 8) ─────────────────────────────

/** The liner thicknesses a lined duct line can have (inches). */
export const LINER_SIZES = [0.5, 1, 1.5, 2];

/**
 * The job's liner - what a lined duct's liner is when its line says none - and whether the drawings give clear inside
 * sizes, a lined duct's sheet metal then bigger by its liner on every side (the liner's thickness is
 * what is in the scope or what it is specced for by default, and clear inside grows the duct): the job's spec (read
 * off the drawings' notes, or set in TAKEOFF's Duct Liner), else the shop's Takeoff Standards, else 1" and clear inside.
 * std: the takeoff standards (Preferences over standards.json). -> { t, clear, tFrom, clearFrom: 'job' | 'shop' }
 */
export function jobLiner(job, std = {}) {
  const sp = job?.spec || {};
  const pos = (v) => (Number.isFinite(v) && v > 0 ? v : null);
  const tj = pos(sp.linerIn), ts = pos(std?.liner?.thicknessIn);
  const cj = typeof sp.clearInside === 'boolean' ? sp.clearInside : null;
  const cs = typeof std?.liner?.clearInside === 'boolean' ? std.liner.clearInside : null;
  return { t: tj ?? ts ?? 1, clear: cj ?? cs ?? true, tFrom: tj != null ? 'job' : 'shop', clearFrom: cj != null ? 'job' : 'shop' };
}

/** A size with a liner t thick on every side: its sheet metal when the drawn size is clear inside. */
export const linedMetal = (s, t) => (s && t > 0 ? { ...s, w: s.w + 2 * t, d: s.d + 2 * t } : s);

/** A duct line's piece i: its liner (inches, 0 when it is not lined) and the size its sheet metal is made at. */
export function segMetal(job, run, i, std = {}) {
  const s = run?.segs?.[Math.max(0, Math.min((run?.segs?.length || 1) - 1, i))];
  if (!s) return { size: null, liner: 0, grown: false };
  if (s.wall !== 'lined') return { size: s.size, liner: 0, grown: false };
  const L = jobLiner(job, std);
  const t = Number.isFinite(s.liner) && s.liner > 0 ? s.liner : L.t;
  return { size: L.clear ? linedMetal(s.size, t) : s.size, liner: t, grown: L.clear };
}

/**
 * The job as its sheet metal is made: every lined piece of a line at its sheet metal size when the drawings give clear
 * inside sizes (geometry.js builds from it: the 3D, the list and AlmostCAM get the metal; the air speed checks keep the
 * job's own clear sizes). The job itself when nothing grows.
 */
export function withMetal(job, std = {}) {
  if (!job?.runs?.some((r) => r.segs.some((s) => s.wall === 'lined')) || !jobLiner(job, std).clear) return job;
  return {
    ...job,
    // (the clear size kept beside it: the height solver works at the metal and gives the job back its clear sizes)
    runs: job.runs.map((r) => (r.segs.some((s) => s.wall === 'lined') ? { ...r, segs: r.segs.map((s, i) => (s.wall === 'lined' ? { ...s, size: segMetal(job, r, i, std).size, clear: s.size } : s)) } : r)),
  };
}

/**
 * A built piece's liner (geometry.js): the liner of the lined piece of its line it is made from (pieceWall's pieces),
 * and whether its size is grown by it. -> { t, grown } or null when the piece is not lined.
 */
export function pieceLiner(job, p, std = {}) {
  if (pieceWall(job, p) !== 'lined') return null;
  const r = p?.run ? job.runs.find((x) => x.id === p.run) : null;
  if (!r) return null;
  const n = r.segs.length;
  const at = p.kind === 'transition' && Number.isInteger(p.seg) ? [p.seg - 1, p.seg] : Number.isInteger(p.seg) ? [p.seg] : Number.isInteger(p.vtx) ? [p.vtx - 1, p.vtx] : [p.which === 'end' ? n - 1 : 0];
  const k = at.map((i) => Math.max(0, Math.min(n - 1, i))).find((i) => r.segs[i]?.wall === 'lined');
  const m = segMetal(job, r, k ?? at[0], std);
  return m.liner ? { t: m.liner, grown: m.grown } : { t: jobLiner(job, std).t, grown: jobLiner(job, std).clear };
}

/** A liner thickness in words: 1", 1 1/2", 1/2". */
export function linerText(t) {
  const w = Math.floor(t + 1e-9), f = Math.round((t - w) * 16);
  const frac = f ? `${f % 2 ? f : f % 4 ? f / 2 : f % 8 ? f / 4 : f / 8}/${f % 2 ? 16 : f % 4 ? 8 : f % 8 ? 4 : 2}` : '';
  return `${w ? w : ''}${w && frac ? ' ' : ''}${frac || (w ? '' : '0')}"`;
}

export const SYSTEMS = {
  SA: { label: 'Supply', word: 'supply' },
  RA: { label: 'Return', word: 'return' },
  EA: { label: 'Exhaust', word: 'exhaust' },
  OA: { label: 'Outside air', word: 'outside air' },
  TA: { label: 'Transfer', word: 'transfer' },
};

/** The air system a word names (its code, label or word, any case: 'sa', 'Supply', 'outside air'), else null. */
/** A terminal's CFM as a hand-made takeoff wrote it from the sheet: a field named after the sheet (letters, digits,
 * then _cfm), the older form of sheet_cfm. */
function sheetCfmField(t) {
  const k = Object.keys(t || {}).find((x) => /^[a-z]{1,3}\d{2,4}_cfm$/i.test(x));
  return k ? t[k] : undefined;
}

export function airSystemOf(text) {
  const t = String(text ?? '').trim().toLowerCase();
  if (!t) return null;
  for (const [k, v] of Object.entries(SYSTEMS)) if (t === k.toLowerCase() || t === v.label.toLowerCase() || t === v.word) return k;
  return null;
}

/**
 * A duct line has ONE System (TAKEOFF PROPERTIES): its air system, or a system of the shop's own words (scope.system,
 * what AlmostCAM gets) when it names none of them. A scope system that names an air system becomes the line's air system
 * (files from before it was one field: in place). -> the run.
 */
export function settleRunSystem(run) {
  const k = airSystemOf(run?.scope?.system);
  if (!k) return run;
  run.sys = k;
  const s = { ...run.scope };
  delete s.system;
  if (Object.keys(s).length) run.scope = s; else delete run.scope;
  return run;
}

/**
 * (round 8) The folder a duct line is shown in (TAKEOFF's BROWSER, its eye): its air system, or its own system's words
 * apart from it - a boiler's flue ("Boiler flue", exhaust) its own. -> 'EA' | 'EA|Boiler flue'
 */
export function sysKeyOf(run) {
  const own = scopeText(run?.scope?.system);
  return own && own.toLowerCase() !== (SYSTEMS[run?.sys]?.label || '').toLowerCase() ? `${run.sys}|${own}` : run?.sys || 'SA';
}

/** A duct line's System in words: its own (scope.system) or its air system's label. */
export function runSystemLabel(run) {
  return scopeText(run?.scope?.system) || SYSTEMS[run?.sys]?.label || '';
}

// ───────────────────────────── a line's name follows its system ─────────────────────────────

/** The air system a line's name starts with (SA-27, SA-D1: 'SA'), else null. */
export function idSystem(id) {
  const m = /^([A-Z]{2})-./.exec(String(id || ''));
  return m && SYSTEMS[m[1]] ? m[1] : null;
}

/** A line's name in another air system: the same number when it is free (SA-27 -> RA-27), else the next one free. */
export function idInSystem(job, id, code) {
  const used = new Set(job.runs.map((r) => r.id));
  const want = `${code}${String(id).slice(2)}`;
  if (!used.has(want)) return want;
  let n = 1;
  for (const r of job.runs) { const m = new RegExp(`^${code}-(\\d+)$`).exec(r.id); if (m) n = Math.max(n, +m[1] + 1); }
  while (used.has(`${code}-${n}`)) n++;
  return `${code}-${n}`;
}

/**
 * A line named again: what names it follows - the lines tapped or teed on it, the air devices fed from it, the grille
 * collars on it, the reading order. The name the engine read it as stays on it (readAs: the correction log finds it by
 * that). -> true, or false when there is no such line or the name is taken.
 */
export function renameRun(job, from, to) {
  const r = job.runs.find((x) => x.id === from);
  if (!r || !to || from === to || job.runs.some((x) => x.id === to)) return false;
  if (!r.readAs) r.readAs = from;
  r.id = to;
  // (0.91.0) its hangers go with it
  for (const h of job.hangers?.items || []) if (h.run === from) h.run = to;
  for (const x of job.runs) {
    for (const w of ['start', 'end']) {
      const e = x[w];
      if (!e) continue;
      if (e.on === from) x[w] = { ...e, on: to };
      if (Array.isArray(e.with) && e.with.includes(from)) x[w] = { ...x[w], with: e.with.map((id) => (id === from ? to : id)) };
    }
  }
  for (const t of job.terminals || []) if (t.feed?.run === from) t.feed = { ...t.feed, run: to };
  for (const c of job.collars || []) if (c.run === from) c.run = to;
  for (const e of job.order || []) if (e.kind === 'run' && e.id === from) e.id = to;
  return true;
}

/**
 * Lines whose name says another air system than theirs (round 7: SA-27 made Return stood in the list as "Return > SA-27"
 * and would have gone to AlmostCAM as supply's marks) named again in their own: SA-27 -> RA-27. ids: the lines to look
 * at (those whose system an edit changed, and the lines it made). -> [[from, to]]
 */
export function nameBySystem(job, ids) {
  const out = [];
  for (const id of ids) {
    const r = job.runs.find((x) => x.id === id);
    const was = idSystem(id);
    if (!r || !was || was === r.sys || !SYSTEMS[r.sys]) continue;
    const to = idInSystem(job, id, r.sys);
    if (renameRun(job, id, to)) out.push([id, to]);
  }
  return out;
}

const FT = 12;
const num = (v, d = null) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
// (round 7) a size in inches as a schedule writes it - 8", 8 IN, 8"Ø - is that number (a box's inlet came as '6"' and was lost)
const inch = (v, d = null) => num(typeof v === 'string' ? v.replace(/(?:\s*(?:"|”|″|''|IN\.?|INCH(?:ES)?|Ø|DIA\.?))+\s*$/i, '') : v, d);
const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v));
const xyIn = (p) => (Array.isArray(p) && p.length >= 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1]) ? [+p[0] * FT, +p[1] * FT] : null);

// ───────────────────────────── sizes ─────────────────────────────

/**
 * A duct size: [w, d] (rect), [w, d, 'o'] (flat oval), [dia] (round), a number (round), or text the way a plan writes
 * it: 12x10, 12"x10", 6"Ø, 20Ø, 14 dia, 36"/28" (flat oval: a slash, the M-001 legend), 36x28 FO. -> size or null.
 */
export function parseSize(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v > 0 ? { shape: 'round', w: v, d: v } : null;
  if (Array.isArray(v)) {
    const a = num(v[0]), b = num(v[1]);
    if (!(a > 0)) return null;
    if (v.length === 1 || !(b > 0)) return { shape: 'round', w: a, d: a };
    if (str(v[2]).toLowerCase() === 'o') return { shape: 'oval', w: Math.max(a, b), d: Math.min(a, b) };
    return { shape: 'rect', w: a, d: b };
  }
  if (typeof v === 'object' && v.shape) {
    const w = num(v.w), d = num(v.d, w);
    return w > 0 && d > 0 && ['rect', 'round', 'oval'].includes(v.shape) ? { shape: v.shape, w, d: v.shape === 'round' ? w : d } : null;
  }
  const t = str(v).replace(/[“”″]/g, '"').replace(/\s+/g, ' ');
  const n = '(\\d+(?:\\.\\d+)?)';
  let m = new RegExp(`^${n}\\s*"?\\s*/\\s*${n}\\s*"?\\s*(?:FO|ø|Ø)?`, 'i').exec(t);
  if (m) { const a = +m[1], b = +m[2]; return { shape: 'oval', w: Math.max(a, b), d: Math.min(a, b) }; }
  m = new RegExp(`^${n}\\s*"?\\s*[xX×]\\s*${n}\\s*"?\\s*(FO|ø|Ø)?`).exec(t);
  if (m) {
    const a = +m[1], b = +m[2];
    return m[3] ? { shape: 'oval', w: Math.max(a, b), d: Math.min(a, b) } : { shape: 'rect', w: a, d: b };
  }
  m = new RegExp(`^${n}\\s*"?\\s*(?:Ø|ø|dia\\.?|DIA\\.?|rd)`, 'i').exec(t);
  if (m) return { shape: 'round', w: +m[1], d: +m[1] };
  return null;
}

/** "12×10", "37×28 FO", "8Ø" - how the takeoff list writes a size (as the plans do). */
export function sizeText(s) {
  if (!s) return '';
  const f = (v) => (Number.isInteger(v) ? String(v) : String(+v.toFixed(2)));
  if (s.shape === 'round') return `${f(s.w)}Ø`;
  if (s.shape === 'oval') return `${f(s.w)}×${f(s.d)} FO`;
  return `${f(s.w)}×${f(s.d)}`;
}

/** Cross-section area in square inches. */
export function sizeArea(s) {
  if (!s) return 0;
  if (s.shape === 'round') return (Math.PI * s.w * s.w) / 4;
  if (s.shape === 'oval') return (s.w - s.d) * s.d + (Math.PI * s.d * s.d) / 4;
  return s.w * s.d;
}

/** The face / neck of an air device as the schedule writes it: "24 x 24", "6\" DIA", "22x22". */
function faceOf(v) {
  if (v == null) return null;
  if (Array.isArray(v)) return parseSize(v);
  const t = str(v);
  const s = parseSize(t);
  if (s) return s;
  const m = /(\d+(?:\.\d+)?)\s*"?\s*[xX×]\s*(\d+(?:\.\d+)?)/.exec(t);
  return m ? { shape: 'rect', w: +m[1], d: +m[2] } : null;
}

/**
 * A sidewall grille or register (one mounted on a duct's side or end, its face standing up - Titus' 300 / 350
 * series "FL", "sidewall", "duct mount"), not one in a ceiling. -> 'side' | null
 */
export function airMount(text) {
  const t = str(text);
  // (round 7: with its letter in front - Titus "S301FL", a lab's duct-mounted supply grilles)
  return /(?:\b|\b[A-Z])(?:3[0-5]\d|27\d)\s*F[LS]?\b|SIDE\s*-?\s*WALL|\bS\/W\b|DUCT\s*-?\s*MOUNT/i.test(t) ? 'side' : null;
}

/**
 * (round 7) A supply device that is a grille or register by its schedule row though the row does not say so: one made for
 * a duct's side or a wall (its model), or its face a wide, low rectangle (10x6, 18x6, 24x8 - a sidewall register's, not a
 * ceiling diffuser's square or round one; a linear slot diffuser is a diffuser). A lab's "supply diffuser" legend over
 * Titus 300-series FL rows made them diffusers, which cannot go on a duct.
 */
function grilleByLook(face, text) {
  if (/LINEAR|SLOT|PLAQUE|LOUVER\s*FACE|CEILING/i.test(text)) return false;
  if (airMount(text)) return true;
  const f = faceOf(face);
  if (!f || f.shape === 'round') return false;
  const lo = Math.min(f.w, f.d), hi = Math.max(f.w, f.d);
  return lo <= 10 && hi >= 1.5 * lo;
}

/** An air device type from a line such as 'TITUS TMS-AA 24x24, 6" neck, 190 cfm max' or a schedule row. */
export function parseAirType(letter, v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const service = str(v.service).toUpperCase();
    return {
      letter, service: service.startsWith('RET') ? 'RA' : service.startsWith('EX') ? 'EA' : service.startsWith('TRA') ? 'TA' : 'SA',
      // (a type that says "diffuser" is one - the schedule's word, or what a takeoff saved says it is)
      kind: /grille|register|return|transfer/i.test(`${v.type} ${v.service}`) ? 'grille' : /\bdiffuser\b/i.test(str(v.type)) ? 'diffuser' : grilleByLook(v.face_in || v.face, `${v.mfr || ''} ${v.model || ''} ${v.type || ''} ${v.text || ''}`) ? 'grille' : 'diffuser',
      face: faceOf(v.face_in || v.face), neck: faceOf(v.neck_in || v.neck), maxCfm: num(v.max_cfm),
      maker: str(v.mfr), model: str(v.model), text: str(v.text) || [v.mfr, v.model, v.face_in].filter(Boolean).join(' '),
      ...(airMount(`${v.mfr || ''} ${v.model || ''} ${v.type || ''} ${v.text || ''}`) ? { mount: 'side' } : {}),
    };
  }
  const t = str(v);
  const face = /(\d+)\s*x\s*(\d+)/i.exec(t);
  const neckRound = /(\d+)\s*"?\s*neck/i.exec(t);
  // (a rectangular neck with its brackets or without: '24x24 (22x22 neck)', '24x24, 22x22 neck' - the second was read as a
  // 22" round neck)
  const neckRect = /(\d+)\s*"?\s*x\s*(\d+)\s*"?\s*neck/i.exec(t);
  const cfm = /(\d+)\s*cfm/i.exec(t);
  const ret = /return|transfer|exhaust/i.test(t);
  const words = t.split(',')[0].trim().split(/\s+/);
  // the maker, then the model up to the first size or note in brackets
  const model = [];
  for (const w of words.slice(1)) { if (/\d+\s*x\s*\d+|^\(/i.test(w)) break; model.push(w); }
  return {
    // (a supply register or grille is a grille, as the schedule's own rows say - round 7)
    letter, service: /exhaust/i.test(t) ? 'EA' : ret ? 'RA' : 'SA', kind: ret || /grille|register/i.test(t) ? 'grille' : 'diffuser',
    face: face ? { shape: 'rect', w: +face[1], d: +face[2] } : null,
    neck: neckRect ? { shape: 'rect', w: +neckRect[1], d: +neckRect[2] } : neckRound ? { shape: 'round', w: +neckRound[1], d: +neckRound[1] } : null,
    maxCfm: cfm ? +cfm[1] : null, maker: words[0] || '', model: model.join(' '), text: t,
    ...(airMount(t) ? { mount: 'side' } : {}),
  };
}

// ───────────────────────────── ends of a run ─────────────────────────────

const END_KINDS = new Set(['riser', 'tee', 'tap', 'vav_in', 'vav_out', 'cap', 'drop', 'open', 'unit']);

/**
 * How a riser up through the roof is finished on top (round 7: "terminate 24" above roof with bird and insect screen
 * and 45 deg elbow pointing down towards roof"; a dryer's "penetrate roof and provide with roof vent"): its word, its
 * elbows (degrees, in turn: the first from straight up), whether it takes a bird screen unless told, and whether it
 * stands above the roof (a roof vent is bought: the duct stops in its collar at the roof).
 */
export const ROOF_TOPS = {
  open: { word: 'Open, above the roof', elbows: [], screen: true, above: true },
  gooseneck: { word: 'Gooseneck (two 90° elbows, down)', elbows: [90, 90], screen: true, above: true },
  down45: { word: 'Elbow down at 45° (a 90° and a 45°)', elbows: [90, 45], screen: true, above: true },
  elbow90: { word: '90° elbow (out sideways)', elbows: [90], screen: true, above: true },
  cap: { word: 'Rain cap', elbows: [], screen: false, above: true },
  vent: { word: 'Roof vent (by others)', elbows: [], screen: false, above: false },
};
/** How high a riser stands above the roof when nobody says (inches): the drawings' usual "minimum 24" above roof". */
export const ROOF_ABOVE = 24;
/** A riser's top read from a takeoff file ({ top, above_in, screen }) -> { top, above, screen } | undefined. */
export function roofOf(v) {
  if (!v || typeof v !== 'object' || !ROOF_TOPS[v.top]) return undefined;
  const t = ROOF_TOPS[v.top];
  const a = Number(v.above_in);
  return { top: v.top, above: !t.above ? 0 : Number.isFinite(a) && a >= 0 && a <= 240 ? a : ROOF_ABOVE, screen: t.elbows.length || v.top === 'open' ? (typeof v.screen === 'boolean' ? v.screen : t.screen) : false };
}
/** The most levels a riser climbs through (round 7: a first floor's dryer duct "through second floor plenum, and up through
 * the roof"). */
export const RISER_FLOORS_MAX = 4;
/**
 * The height a riser end climbs to (inches above its floor): the level above, or that many levels up (`floors`, round 7:
 * up through the floor above to the roof) - levelH the takeoff's level height.
 */
export function riserTopZ(levelH, e) {
  const n = Number.isInteger(e?.floors) && e.floors > 1 ? Math.min(e.floors, RISER_FLOORS_MAX) : 1;
  return levelH * n;
}
function endOf(e) {
  if (!e || typeof e !== 'object') return { k: 'open' };
  let k = END_KINDS.has(e.k) ? e.k : 'open';
  // a duct turning down that AlmostTakeoff sent as a riser before round 7 ("Duct down"): a drop, the way it is drawn
  if (k === 'riser' && /^Duct down\b/.test(String(e.note ?? ''))) k = 'drop';
  const out = { k };
  for (const key of ['on', 'tag', 'grille', 'to', 'note']) if (e[key] != null && e[key] !== '') out[key] = str(e[key]);
  if (Array.isArray(e.with)) out.with = e.with.map(str);
  const jt = jtOf(e.jt);
  if (jt) out.jt = jt;
  const fb = fabOf(e.fab);
  if (fb) out.fab = fb;
  // a drop's air device on the duct's very end, its face standing up (a sidewall grille or register): no turn down
  if (k === 'drop' && e.mount === 'end') out.mount = 'end';
  // a drop's own bottom (round 7: through the floor to the bottom of the slab - feet above the floor, a minus below it)
  if (k === 'drop' && out.mount !== 'end' && e.bottom_ft != null && Number.isFinite(Number(e.bottom_ft))) out.bottom = Number(e.bottom_ft) * FT;
  // a riser standing alone (round 7: up from the ceiling, open below - the line only its plan spot)
  if (k === 'riser' && e.alone === true) out.alone = true;
  // a riser up through the roof and how it is finished on top (round 7) - not one going up to a unit on the roof
  if (k === 'riser' && !out.tag) { const rf = roofOf(e.roof); if (rf) out.roof = rf; }
  // (round 7) a riser climbing through the floor above (two levels up and more): to that level's roof or floor
  if (k === 'riser' && Number.isInteger(Number(e.floors)) && Number(e.floors) > 1 && Number(e.floors) <= RISER_FLOORS_MAX) out.floors = Number(e.floors);
  // (round 7) a riser of its own size, turning up off its duct ("30"x12" EA UP" off a 30x14 header): a transition up it
  if (k === 'riser') { const rs = Array.isArray(e.riser_size) ? parseSize(e.riser_size) : e.riserSize?.w ? e.riserSize : null; if (rs && rs.w > 0 && rs.d > 0) out.riserSize = { shape: rs.shape, w: rs.w, d: rs.d }; }
  // (round 7) a dual duct terminal's hot deck inlet (a plain vav_in is its cold deck's, or a single duct box's inlet)
  if (k === 'vav_in' && e.deck === 'hot') out.deck = 'hot';
  // (round 7) a duct on a fan or an air handler: its flex connector there said for this end (fc) - the standard's
  // otherwise (Takeoff Standards)
  if (k === 'unit' && typeof e.fc === 'boolean') out.fc = e.fc;
  // an open end where the new duct meets existing duct (a renovation's: no cap, no problem)
  if (k === 'open' && e.existing === true) out.existing = true;
  // (round 7) one tapping the side of an existing main (the drawing's point of connection): its tap collar is made
  if (out.existing && (e.tap_existing === true || e.tapExisting === true)) out.tapExisting = true;
  // an open end where the duct runs on to another sheet (round 7: a partial plan's edge - nothing made at this end)
  if (k === 'open' && e.sheet === true && !out.existing) out.sheet = true;
  // an open end at a wall louver (round 7: an outside air intake's - the louver bought, by others: nothing made there)
  if (k === 'open' && e.louver === true && !out.existing && !out.sheet) out.louver = true;
  // the foot of a riser alone, where it stands open (round 7: an exhaust fan's duct down from the roof, "OED 9" below
  // the ceiling" - feet above the floor)
  if ((k === 'open' || k === 'cap') && e.bottom_ft != null && Number.isFinite(Number(e.bottom_ft))) out.bottom = Number(e.bottom_ft) * FT;
  // a shoe tap's opening: the way along the main its flare runs (a plan unit vector, as drawn)
  if (k === 'tap' && Array.isArray(e.flare) && e.flare.length === 2) {
    const [x, y] = e.flare.map(Number), l = Math.hypot(x, y);
    if (Number.isFinite(l) && l > 1e-6) out.flare = [x / l, y / l];
  }
  // (round 136) a tap on its main's top or bottom, not its side: the branch leaves up or down, then turns
  if (k === 'tap' && (e.face === 'top' || e.face === 'bottom')) { out.face = e.face; if (Number.isFinite(e.angle) && e.angle % 180 !== 0) out.angle = Math.round(((e.angle % 360) + 360) % 360); if (e.guess) out.guess = true; }
  return out;
}

/** A JDuctCAM fitting picked for a piece: { type, params: { key: number | text } } or undefined. */
export function jtOf(v) {
  if (!v || typeof v !== 'object' || !str(v.type) || !/^[a-z0-9_]{2,60}$/.test(str(v.type))) return undefined;
  const params = {};
  for (const [k, x] of Object.entries(v.params || {})) {
    // only the fitting's own values (never its type, sizes, count or name)
    if (!allowedParam(str(v.type), k)) continue;
    if (typeof x === 'number' && Number.isFinite(x)) params[k] = x;
    else if (typeof x === 'string' && x.length <= 80) params[k] = x;
  }
  return { type: str(v.type), params };
}
const jtOut = (jt) => (jt ? { type: jt.type, ...(Object.keys(jt.params || {}).length ? { params: { ...jt.params } } : {}) } : undefined);
/** What sits in a run's straights: [{ xy (inches), type, len (inches; none: the standards'), params, mark, flag }] (saved: xy in feet). */
function accOf(list) {
  const out = [];
  for (const a of Array.isArray(list) ? list : []) {
    const xy = xyIn(a?.xy);
    const jt = jtOf(a);
    const L = num(a?.len_in ?? a?.len);
    if (!xy || !jt) continue;
    const fb = fabOf(a.fab);
    // (a rising branch's riser: the unit it goes up to - round 7, a tee up to a rooftop unit off a duct that carries on)
    const to = RISING.has(jt.type) ? unitTag(a.to) : null;
    // (a tee down: its branch drops off the duct's bottom to the unit under it - round 7, an air handler on the floor)
    const down = RISING.has(jt.type) && !!a.down;
    // (on a riser alone - round 7: a damper in an exhaust fan's duct down from the roof - its middle's height, feet)
    const z = a.z_ft != null && Number.isFinite(Number(a.z_ft)) ? Number(a.z_ft) * FT : null;
    out.push({ xy, type: jt.type, ...(L > 0 ? { len: Math.min(240, L) } : {}), ...(Object.keys(jt.params).length ? { params: jt.params } : {}), ...(a.mark ? { mark: str(a.mark) } : {}), ...(a.flag ? { flag: str(a.flag) } : {}), ...(fb ? { fab: fb } : {}), ...(to ? { to } : {}), ...(down ? { down: true } : {}), ...(z != null ? { z } : {}) });
  }
  return out.length ? out : undefined;
}

/** A unit's kinds (its tag's letters) and the box it is drawn as when no size is given: l along, w across, h (inches). */
export const UNIT_KINDS = {
  FCU: { word: 'Fan coil', size: { l: 48, w: 24, h: 12 } },
  UV: { word: 'Unit ventilator', size: { l: 84, w: 18, h: 30 } },
  AHU: { word: 'Air handler', size: { l: 96, w: 48, h: 48 } },
  RTU: { word: 'Rooftop unit', size: { l: 112, w: 71, h: 50 } },
  // (round 7: outdoors on its pad, refrigerant to its air handler, no duct)
  ACCU: { word: 'Condensing unit', size: { l: 48, w: 48, h: 48 } },
  ERV: { word: 'Energy recovery unit', size: { l: 60, w: 36, h: 20 } },
  EF: { word: 'Exhaust fan', size: { l: 24, w: 24, h: 18 } },
  // (round 7: a gravity relief ventilator on the roof, an exhaust duct up to it - bought)
  GRV: { word: 'Relief ventilator', size: { l: 30, w: 30, h: 24 } },
  SF: { word: 'Supply fan', size: { l: 24, w: 24, h: 18 } },
  UH: { word: 'Unit heater', size: { l: 24, w: 24, h: 18 } },
  CUH: { word: 'Cabinet unit heater', size: { l: 48, w: 10, h: 24 } },
  // (round 8: a split system's indoor wall unit - ductless, its refrigerant to a condensing unit outdoors)
  MS: { word: 'Mini split / heat pump', size: { l: 36, w: 10, h: 12 } },
  UNIT: { word: 'Unit', size: { l: 36, w: 24, h: 18 } },
};
// other letters a set tags those kinds with: a split's condensing unit (SCCU), a split system heat pump's indoor unit
const KIND_ALIASES = { CU: 'ACCU', SCCU: 'ACCU', SSHP: 'MS', MSHP: 'MS', DSHP: 'MS', MSU: 'MS', IDU: 'MS' };
/** A unit's kind from its tag or type (FCU-2: FCU; CU-1: a condensing unit, ACCU; SSHP-1: a mini split, MS; anything else: UNIT). */
export const unitKind = (t) => { let k = String(t || '').toUpperCase().split(/[-\s\d]/)[0]; k = KIND_ALIASES[k] || k; return UNIT_KINDS[k] ? k : 'UNIT'; };
/**
 * (round 7) A unit a duct meets through a flex connector - the specs' "flexible connections in all ductwork systems
 * connected to fans and other equipment which require vibration isolation": a fan, an air handler, a rooftop or energy
 * recovery unit, a fan coil; not a condensing unit, a heater, a gravity ventilator or a unit ventilator. By its type, else
 * its tag.
 */
const FAN_KINDS = new Set(['AHU', 'RTU', 'ERV', 'EF', 'SF', 'FCU']);
const FAN_WORDS = new Set(['RF', 'BF', 'IF', 'TF', 'CF', 'KEF', 'GEF', 'DEF', 'SEF', 'UEF', 'PEF', 'FAN', 'MAU', 'MUA', 'DOAS', 'DOAU', 'HRV', 'ERU', 'HRU', 'SAF', 'RAF', 'EAF', 'OAF']);
export function fanUnit(job, tag) {
  const u = (job?.equipment || []).find((x) => x.tag === tag);
  const word = (v) => String(v || '').toUpperCase().split(/[-\s\d]/)[0];
  return [u?.type, tag].some((v) => v && (FAN_KINDS.has(unitKind(v)) || FAN_WORDS.has(word(v))));
}
/** Does a duct's end get a flex connector: on a fan or an air handler - the end's own say (fc) over the standard (on). */
export const fanFlexAt = (job, e, on = true) => e?.k === 'unit' && !!e.tag && fanUnit(job, e.tag) && (e.fc ?? on);

/** Units that stand outdoors on a pad (a rooftop unit with nothing rising to it, a condensing unit). */
export const OUTDOOR_UNITS = new Set(['RTU', 'ACCU']);
/** A unit's air system in the takeoff's list: an exhaust fan's exhaust, a return fan's return, none for a condensing unit. */
export function unitSystem(type) {
  const k = unitKind(type);
  if (k === 'EF' || k === 'GRV') return 'EA';
  if (k === 'ACCU' || k === 'MS') return null;
  if (/^RF\b/.test(String(type || '').toUpperCase())) return 'RA';
  return 'SA';
}

/** A unit's tag as typed for a riser ("rtu-1" -> "RTU-1"); null when it is not one. */
export function unitTag(v) {
  const t = str(v ?? '').trim().toUpperCase().replace(/\s+/g, '');
  return /^[A-Z]{1,6}-?[A-Z0-9][A-Z0-9._/-]{0,16}$/.test(t) ? t : null;
}

// ───────────────────────────── the two inputs ─────────────────────────────

/** Which input a parsed JSON object is: 'design' | 'engine' | null. */
export function jobFormat(o) {
  if (!o || typeof o !== 'object') return null;
  if (Array.isArray(o.runs) && o.runs.some((r) => Array.isArray(r?.pts))) return 'design';
  // (round 7) a takeoff with nothing left in it - every run the reading made deleted - over its sheet: TAKEOFF saved it
  // to draw on, and it opens (it was "not a takeoff file")
  if (Array.isArray(o.runs) && !o.runs.length && o.sheet && typeof o.sheet === 'object' && (Array.isArray(o.terminals) || Array.isArray(o.units) || Array.isArray(o.vavs))) return 'design';
  if (Array.isArray(o.duct_runs) || (o.job && typeof o.job === 'object' && (Array.isArray(o.equipment) || Array.isArray(o.terminals)))) return 'engine';
  return null;
}

/**
 * Turn a takeoff (design or engine job.json, parsed) into a JOB (see the top of this file). opts: { standards } (the
 * merged takeoff standards; heights fall back to them). Throws on something that is not a takeoff.
 */
export function normalizeJob(o, { standards = {} } = {}) {
  const fmt = jobFormat(o);
  if (!fmt) throw new Error('Not a takeoff file: it has no duct runs, equipment or terminals');
  return fmt === 'design' ? fromDesign(o, standards) : fromEngine(o, standards);
}

/**
 * What the engine just read (a piece of a takeoff in either shape: a few runs, a box and its diffusers, the
 * schedules) as a JOB of its own. Unlike normalizeJob it takes a piece with nothing in it but terminals or rooms.
 */
export function normalizePart(o, { standards = {} } = {}) {
  if (!o || typeof o !== 'object') throw new Error('Not a piece of a takeoff');
  const engine = Array.isArray(o.duct_runs) || (o.job && typeof o.job === 'object') || (Array.isArray(o.equipment) && o.equipment.some((e) => e && e.type));
  return engine ? fromEngine(o, standards) : fromDesign(o, standards);
}

/**
 * A job with a part added: items with the same name are replaced where they stand, new ones go on the end of the
 * reading order (the order the engine read them in). Heights, the sheet and the levels come from the part when it
 * has them. -> { job (a new object; `job` is not changed), added: [item keys, in the part's order] }
 */
export function mergeJob(job, part) {
  const out = JSON.parse(JSON.stringify(job));
  const byKey = (list, key, items) => {
    for (const it of items) {
      const i = list.findIndex((x) => x[key] === it[key]);
      if (i >= 0) list[i] = it; else list.push(it);
    }
  };
  byKey(out.runs, 'id', part.runs);
  byKey(out.vavs, 'tag', part.vavs);
  byKey(out.terminals, 'tag', part.terminals);
  byKey(out.rooms, 'number', part.rooms);
  for (const c of part.collars) {
    const i = out.collars.findIndex((x) => x.grille === c.grille);
    if (i >= 0) out.collars[i] = c; else out.collars.push(c);
  }
  for (const [k, v] of Object.entries(part.types)) out.types[k] = v;
  for (const kind of ['vav', 'rtu', 'fans']) byKey(out.schedules[kind], 'tag', part.schedules[kind]);
  for (const f of part.flags) if (!out.flags.includes(f)) out.flags.push(f);
  if (part.heights.ceiling != null) out.heights.ceiling = part.heights.ceiling;
  if (part.heights.structure != null) out.heights.structure = part.heights.structure;
  if (Object.keys(part.heights.levels || {}).length) { out.heights.levels = part.heights.levels; out.heights.levelHeight = part.heights.levelHeight; }
  if (part.sheet) out.sheet = part.sheet;
  if (part.name && part.name !== 'Takeoff' && (!out.name || out.name === 'Takeoff')) out.name = part.name;
  // equipment: the units the part names, then (over the whole job again) the units its risers go up to
  byKey(out.equipment, 'tag', part.equipment.filter((e) => !e.derived));
  equipmentFromRisers(out);
  const added = [];
  const seen = new Set(out.order.map((e) => itemKey(e.kind, e.id)));
  for (const e of allItems(part)) {
    const k = itemKey(e.kind, e.id);
    if (!findItem(out, e.kind, e.id)) continue;
    added.push(k);
    if (!seen.has(k)) { seen.add(k); out.order.push({ kind: e.kind, id: e.id }); }
  }
  // units found through risers that the order does not have yet
  for (const e of out.equipment) {
    const k = itemKey('equipment', e.tag);
    if (!seen.has(k)) { seen.add(k); out.order.push({ kind: 'equipment', id: e.tag }); added.push(k); }
  }
  return { job: out, added };
}

function baseJob(standards) {
  return {
    name: 'Takeoff', number: '', source: '', level: '',
    heights: { ceiling: null, structure: null, levelHeight: (standards.levelHeightFt?.value ?? 14) * FT, levels: {} },
    jointIn: standards.jointIn?.value ?? 60,
    sheet: null, runs: [], vavs: [], terminals: [], collars: [], equipment: [], rooms: [], types: {}, schedules: { vav: [], rtu: [], fans: [] },
    flags: [], order: [],
  };
}

function fromDesign(o, standards) {
  const job = baseJob(standards);
  job.name = str(o.job) || 'Takeoff';
  job.number = str(o.job_no);
  job.source = str(o.source);
  job.level = str(o.ref);
  if (str(o.engine)) job.engine = str(o.engine); // which engine read it ("AlmostTakeoff 1.5"): the corrections log says
  const levels = o.levels && typeof o.levels === 'object' ? o.levels : {};
  for (const [k, v] of Object.entries(levels)) if (num(v) != null) job.heights.levels[k] = num(v) * FT;
  const ref = job.heights.levels[job.level] ?? 0;
  const above = Object.values(job.heights.levels).filter((v) => v > ref).sort((a, b) => a - b)[0];
  if (above != null) job.heights.levelHeight = above - ref;
  if (o.z) {
    if (num(o.z.ceil) != null) job.heights.ceiling = num(o.z.ceil) * FT;
    if (num(o.z.joist) != null) job.heights.structure = num(o.z.joist) * FT;
    // (round 7) no ceiling: the duct is in sight (a plant room, a garage, a pump station) - nothing to hang below
    if (o.z.exposed) job.heights.exposed = true;
  }
  if (num(o.joint_len_in) > 0) { job.jointIn = num(o.joint_len_in); job.jointFromTakeoff = true; }
  // (0.74.0) the notes ask for a volume damper in every runout (AlmostTakeoff's vd_runouts): the shop drawing check looks
  if (o.vd_runouts === true) job.vdRunouts = true;
  if (o.grids) job.grids = o.grids;
  if (o.shell) job.shell = ['x0', 'y0', 'x1', 'y1'].every((k) => num(o.shell[k]) != null) ? { x0: o.shell.x0 * FT, y0: o.shell.y0 * FT, x1: o.shell.x1 * FT, y1: o.shell.y1 * FT } : null;
  if (o.press) job.press = o.press;
  // (0.104.0) the air Pressure Drop runs on (its altitude and temperature; make-up air's design temperatures) and how it takes
  // fitting losses: absent = standard air and the rounded values, the numbers a takeoff gave before
  const air = airOf(o.air);
  if (air) job.air = air;
  const pr = pressureOf(o.pressure);
  if (pr) job.pressure = pr;
  // (0.104.0) the zones Make-Up Air balances: groups of rooms the person made (none = no make-up check)
  const zs = zonesOf(o.zones);
  if (zs.length) job.zones = zs;
  // (0.104.0) the rated walls the person marked on the sheet (the check also reads the models' own)
  const rw = ratedWallsOf(o.rated_walls);
  if (rw.length) job.ratedWalls = rw;
  // (round 136) which of two crossing ducts is over, as the drawing shows it (the reader's `stack`): the heights keep it
  const stk = stackOf(o.stack);
  if (stk.length) job.stack = stk;
  // (round 8) the job's spec: its drawings' sizes clear inside, its liner - read off the notes, or set in TAKEOFF
  const sp = specOf(o.spec);
  if (sp) job.spec = sp;
  // (0.91.0) the hangers laid out (hangers.js): where along each duct line, the ones placed by hand
  const hg = hangersOf(o.hangers);
  if (hg) job.hangers = hg;
  if (o.sheet) job.sheet = sheetOf(o.sheet);
  const jsc = readScope(o.scope && typeof o.scope === 'object' ? { scope: o.scope } : null);
  if (jsc) job.scope = jsc;
  for (const [k, v] of Object.entries(o.air_types || {})) job.types[k] = parseAirType(k, v);
  for (const r of o.runs || []) {
    const run = runOf(r);
    if (run) job.runs.push(run);
  }
  for (const v of o.vavs || []) {
    const xy = xyIn(v.xy);
    if (!xy || !str(v.tag)) continue;
    const sc = readScope(v);
    // (round 7) a dual duct terminal: its cold deck inlet (inlet) and its hot deck inlet beside it
    const hot = inch(v.inlet_hot);
    // (round 9) a box on an existing main: its inlet is the existing duct's (inlet_existing; a dual box's hot deck inlet
    // hot_inlet_existing) - nothing to draw or make for it, and none missing
    job.vavs.push({ tag: str(v.tag), cfm: num(v.cfm), min: num(v.min), inlet: inch(v.inlet), ...(casingIn(v.casing_in) ? { casing: casingIn(v.casing_in) } : {}), xy, dir: unitDir(v.dir), z: num(v.z) != null ? v.z * FT : null, shown: num(v.shown), ...(v.dual || hot ? { dual: true } : {}), ...(hot ? { inletHot: hot } : {}), ...(v.hot_side === 'left' || v.hotSide === 'left' ? { hotSide: 'left' } : {}), ...(v.inlet_existing === true ? { inletExisting: true } : {}), ...(v.hot_inlet_existing === true ? { hotInletExisting: true } : {}), ...(v.fixed_z ? { fixedZ: true } : {}), ...(v.z_auto ? { zAuto: true } : {}), ...(str(v.source_sheet) ? { src: { sheet: str(v.source_sheet) } } : {}), ...(sc ? { scope: sc } : {}) });
  }
  for (const t of o.terminals || []) {
    const term = terminalOf(t, job.types);
    if (term) job.terminals.push(term);
  }
  for (const c of o.collars || []) {
    const xy = xyIn(c.xy);
    // (round 7) a sidewall grille or register on the duct's side, standing up (side: 1 the left of the way the duct
    // runs, -1 its right); without, the grille is in the ceiling under the duct
    if (xy && str(c.grille) && str(c.run)) job.collars.push({ grille: str(c.grille), run: str(c.run), xy, ...(c.mount === 'side' ? { mount: 'side', side: c.side === -1 ? -1 : 1 } : {}), ...(c.mount !== 'side' && (c.drawn_side === 1 || c.drawn_side === -1) ? { drawnSide: c.drawn_side } : {}) });
  }
  for (const r of o.rooms || []) {
    const room = Array.isArray(r) ? { number: str(r[0]), name: str(r[1]), xy: xyIn([r[2], r[3]]) } : { number: str(r.number), name: str(r.name), xy: xyIn(r.xy), poly: polyIn(r.poly), ...roomExtras(r) };
    if (room.number) job.rooms.push(room);
  }
  for (const f of o.flags || []) if (str(f)) job.flags.push(str(f));
  if (o.schedules) schedulesInto(job, o.schedules);
  // the units it holds (round 7: put in by hand, or with their size - a takeoff JDcad saved)
  for (const e of o.units || []) {
    const xy = xyIn(e?.xy);
    if (!str(e?.tag) || !xy) continue;
    const sz = e.size && ['l', 'w', 'h'].every((k) => num(e.size[k]) > 0) ? { l: num(e.size.l), w: num(e.size.w), h: num(e.size.h) } : null;
    // (its cfm: the takeoff's, else its schedule's - a fan coil's row on the fan coil schedule)
    const sch = scheduleRow(job, str(e.tag));
    job.equipment.push({ tag: str(e.tag), type: str(e.type).toUpperCase() || 'UNIT', cfm: num(e.cfm) ?? (sch?.cfm > 0 ? sch.cfm : null), oa: null, serves: str(e.serves), xy, z: num(e.z) != null ? e.z * FT : null, ...(sz ? { size: sz } : {}), ...(Array.isArray(e.dir) ? { dir: unitDir(e.dir) } : {}), ...(e.by_hand ? { byHand: true } : {}), ...(e.kept ? { kept: true } : {}), ...(e.over_risers ? { overRisers: true } : {}) });
  }
  equipmentFromRisers(job);
  job.order = readingOrder(job);
  // a takeoff JDcad saved: its own reading order first (what it has no more is left out; the rest follows)
  if (Array.isArray(o.order) && o.order.length) {
    const saved = o.order.filter((e) => Array.isArray(e) && findItem(job, str(e[0]), str(e[1]))).map((e) => ({ kind: str(e[0]), id: str(e[1]) }));
    const seen = new Set(saved.map((e) => itemKey(e.kind, e.id)));
    job.order = [...saved, ...job.order.filter((e) => !seen.has(itemKey(e.kind, e.id)))];
  }
  for (const r of job.runs) settleRunSystem(r);
  return job;
}

function fromEngine(o, standards) {
  const job = baseJob(standards);
  const j = o.job || {};
  // (0.104.0) a takeoff the engine reads or a model gives starts with Pressure Drop's fitting formulas
  job.pressure = { fittings: 'formulas' };
  job.name = str(j.name) || 'Takeoff';
  job.source = Array.isArray(j.source_files) ? j.source_files.join(', ') : str(j.source_files);
  const sh = (o.sheets || []).find((s) => s && s.kind === 'plan') || null;
  if (o.sheet) job.sheet = sheetOf(o.sheet);
  else if (sh) job.sheet = sheetOf({ name: sh.id, page: sh.page, scale: sh.scale });
  const jsc = readScope(o.scope && typeof o.scope === 'object' ? { scope: o.scope } : null);
  if (jsc) job.scope = jsc;
  if (o.heights) {
    if (num(o.heights.ceiling_ft) != null) job.heights.ceiling = o.heights.ceiling_ft * FT;
    if (num(o.heights.structure_ft) != null) job.heights.structure = o.heights.structure_ft * FT;
  }
  const ceiling = job.heights.ceiling ?? 9 * FT;
  for (const e of o.equipment || []) {
    if (!str(e.tag)) continue;
    const type = str(e.type).toUpperCase();
    if (type === 'VAV') {
      const hot = inch(e.inlet_hot_in ?? e.inlet_hot);
      job.vavs.push({ tag: str(e.tag), cfm: num(e.supply_cfm ?? e.cfm), min: num(e.min_cfm), inlet: inch(e.inlet_in ?? e.inlet), ...(e.dual || hot ? { dual: true } : {}), ...(hot ? { inletHot: hot } : {}), ...(e.hot_side === 'left' ? { hotSide: 'left' } : {}), xy: xyIn(e.xy), dir: unitDir(e.dir), z: null, src: srcOf(e), ...withScope(e) });
      continue;
    }
    job.equipment.push({ tag: str(e.tag), type: type || 'UNIT', cfm: num(e.supply_cfm ?? e.cfm), oa: num(e.oa_cfm), serves: str(e.serves), xy: xyIn(e.xy), z: num(e.z_ft) != null ? e.z_ft * FT : null, src: srcOf(e), ...withScope(e) });
  }
  for (const r of o.rooms || []) {
    if (!str(r.number)) continue;
    job.rooms.push({ number: str(r.number), name: str(r.name), xy: xyIn(r.xy), poly: polyIn(r.poly_ft || r.poly), area: num(r.area_sf), servedBy: str(r.served_by), src: srcOf(r), ...roomExtras(r) });
  }
  let n = 0;
  for (const t of o.terminals || []) {
    const count = Math.max(1, Math.floor(num(t.count, 1)));
    const type = parseAirType(str(t.tag), { type: t.type, service: t.service || (/return|grille/i.test(str(t.type)) ? 'RETURN' : 'SUPPLY'), face_in: t.size_face, neck_in: t.neck, max_cfm: t.cfm });
    if (!job.types[type.letter]) job.types[type.letter] = type;
    for (let i = 0; i < count; i++) {
      const xy = Array.isArray(t.xys) ? xyIn(t.xys[i]) : xyIn(t.xy);
      job.terminals.push({
        tag: count > 1 ? `${str(t.tag) || 'T'}-${i + 1}` : str(t.tag) || `T${++n}`, kind: type.kind, sys: type.service, type: type.letter, cfm: num(t.cfm), xy,
        neck: type.neck, face: type.face, vd: false, vav: null, feed: null, room: str(t.room), src: srcOf(t), ...withScope(t),
      });
    }
  }
  for (const r of o.duct_runs || []) {
    const size = parseSize(r.size && r.shape === 'round' && !/Ø|ø|dia/i.test(str(r.size)) ? `${parseFloat(r.size)}Ø` : r.size);
    const pts = (r.polyline_ft || []).map(xyIn).filter(Boolean);
    if (!size || pts.length < 2) continue;
    const z = ceiling + (standards.defaultDuctGapIn?.value ?? 6) + size.d / 2;
    job.runs.push({
      id: str(r.id) || `r${job.runs.length + 1}`, sys: SYSTEMS[str(r.service).toUpperCase()] ? str(r.service).toUpperCase() : 'SA', pts,
      segs: pts.slice(1).map(() => ({ size, z })), start: endFromTag(r.from, job, 'from'), end: endFromTag(r.to, job, 'to'), style: null, note: str(r.note), src: srcOf(r), ...withScope(r),
      // a height of no one's choosing (the engine gives none): TAKEOFF works out its height
      zAuto: true,
    });
  }
  for (const nt of o.notes || []) if (str(nt.text)) job.flags.push(str(nt.text));
  // supply terminals hang on the box that serves their room (the engine ties rooms to boxes, not terminals)
  for (const t of job.terminals) {
    if (t.sys !== 'SA' || t.vav) continue;
    const num = t.room || roomOf(job, t.xy);
    const by = job.rooms.find((r) => r.number === num)?.servedBy;
    if (by && job.vavs.some((v) => v.tag === by)) t.vav = by;
  }
  equipmentFromRisers(job);
  job.order = readingOrder(job);
  for (const r of job.runs) settleRunSystem(r);
  return job;
}

function endFromTag(tag, job, side) {
  const t = str(tag);
  if (!t) return { k: 'open' };
  if (/^VAV/i.test(t)) return { k: side === 'from' ? 'vav_out' : 'vav_in', tag: t };
  if (job.equipment.some((e) => e.tag === t) || /^(RTU|AHU|EF|SF|RF|FCU|UH|CUH|HUH|ACU)/i.test(t)) return { k: 'unit', tag: t };
  return { k: 'open', note: t };
}

/** The scope tags of a file's item as an object to spread ({} when it has none; src/takeoff/scopes.js). */
function withScope(o) {
  const sc = readScope(o);
  return sc ? { scope: sc } : {};
}

function srcOf(o) {
  const out = {};
  if (o.source_sheet) out.sheet = str(o.source_sheet);
  if (o.lane) out.lane = str(o.lane);
  if (o.confidence) out.confidence = ['confirmed', 'review', 'rejected'].includes(o.confidence) ? o.confidence : 'review';
  if (Array.isArray(o.bbox) && o.bbox.length === 4 && o.bbox.every(Number.isFinite)) out.bbox = o.bbox.slice();
  // how the engine knew a run's system (engine 1.5: label / vav / main / device / tree / carried / symbol / default)
  // and the main it took it from - kept for the corrections log
  if (o.sys_from) out.sysFrom = str(o.sys_from);
  if (o.sys_main) out.sysMain = str(o.sys_main);
  return Object.keys(out).length ? out : undefined;
}

function sheetOf(s) {
  if (!s || typeof s !== 'object') return null;
  // the page of the drawing set the takeoff was read from (null when the takeoff does not say)
  const pg = num(s.page);
  const out = { name: str(s.name || s.id), page: pg >= 1 ? Math.floor(pg) : null, scale: str(s.scale) };
  if (Array.isArray(s.origin_pt) && s.origin_pt.length === 2) out.originPt = [num(s.origin_pt[0], 0), num(s.origin_pt[1], 0)];
  const ppf = num(s.pt_per_ft) ?? ptPerFtOf(out.scale);
  if (ppf > 0) out.ptPerFt = ppf;
  if (num(s.rotation_deg) != null) out.rotationDeg = num(s.rotation_deg);
  if (str(s.file)) out.file = str(s.file);
  // (the plan view's region on the page, points: the sheet is drawn over all of it)
  if (Array.isArray(s.view_pt) && s.view_pt.length === 4 && s.view_pt.every((v) => Number.isFinite(Number(v)))) out.viewPt = s.view_pt.map(Number);
  return out;
}

/** Points of paper per real foot for a scale note: 1/8" = 1'-0" -> 9; 1/4" = 1'-0" -> 18; 1" = 20' -> 3.6. null when not read. */
export function ptPerFtOf(scale) {
  const t = str(scale).replace(/[“”″]/g, '"').replace(/[’′]/g, "'").toUpperCase();
  let m = /(\d+)\s*\/\s*(\d+)\s*"\s*=\s*1\s*'/.exec(t);
  if (m) return (72 * (+m[1] / +m[2]));
  m = /(\d+(?:\.\d+)?)\s*"\s*=\s*(\d+(?:\.\d+)?)\s*'/.exec(t);
  if (m) return (72 * +m[1]) / +m[2];
  return null;
}

/**
 * Which duct of two that cross is over (round 136): a design's `stack` [{ over, under (run ids), at: [x, y] feet (where
 * they cross), by (what the drawing showed) }] -> [{ over, under, at: [x, y] inches | null, by }] (only whole entries).
 */
export function stackOf(list) {
  const out = [];
  for (const e of Array.isArray(list) ? list : []) {
    const over = str(e?.over), under = str(e?.under);
    if (!over || !under || over === under) continue;
    const at = xyIn(e.at);
    out.push({ over, under, at, ...(e.by ? { by: str(e.by).slice(0, 120) } : {}) });
  }
  return out;
}
/** A job's stack as a design writes it (feet). */
export function stackJson(list) {
  return (list || []).map((e) => ({ over: e.over, under: e.under, ...(e.at ? { at: [Math.round((e.at[0] / FT) * 1e4) / 1e4, Math.round((e.at[1] / FT) * 1e4) / 1e4] } : {}), ...(e.by ? { by: e.by } : {}) }));
}

/**
 * A design's spec: { clear_inside, liner_in, said, duct } -> { clearInside, linerIn, said, duct } (only what it says), or
 * null. duct (0.90.0): what the person accepted from the job's spec book (DRAWING > Read Spec, drawings/specapply.js).
 */
export function specOf(o) {
  if (!o || typeof o !== 'object') return null;
  const out = {};
  if (typeof o.clear_inside === 'boolean') out.clearInside = o.clear_inside;
  if (num(o.liner_in) > 0) out.linerIn = num(o.liner_in);
  if (o.liner_face === 'faced' || o.liner_face === 'sprayed') out.linerFace = o.liner_face;
  const said = (Array.isArray(o.said) ? o.said : []).map(str).filter(Boolean).slice(0, 6);
  if (said.length) out.said = said;
  const duct = ductOf(o.duct);
  if (duct) out.duct = duct;
  return Object.keys(out).length ? out : null;
}
/** The job's spec as a design writes it. */
export function specOut(sp) {
  return {
    ...(typeof sp.clearInside === 'boolean' ? { clear_inside: sp.clearInside } : {}), ...(sp.linerIn > 0 ? { liner_in: sp.linerIn } : {}), ...(sp.linerFace ? { liner_face: sp.linerFace } : {}), ...(sp.said?.length ? { said: sp.said.slice() } : {}),
    ...(sp.duct ? { duct: ductOut(sp.duct) } : {}),
  };
}

/**
 * (0.104.0) The job's air: { altitudeFt, tempF, winterOutdoorF, indoorF } from { altitude_ft, temp_f, winter_outdoor_f,
 * indoor_f } (only the numbers it has), or null.
 */
export function airOf(o) {
  if (!o || typeof o !== 'object') return null;
  const out = {};
  if (num(o.altitude_ft) != null) out.altitudeFt = num(o.altitude_ft);
  if (num(o.temp_f) != null) out.tempF = num(o.temp_f);
  if (num(o.winter_outdoor_f) != null) out.winterOutdoorF = num(o.winter_outdoor_f);
  if (num(o.indoor_f) != null) out.indoorF = num(o.indoor_f);
  return Object.keys(out).length ? out : null;
}
export const airJson = (a) => ({
  ...(Number.isFinite(a.altitudeFt) ? { altitude_ft: a.altitudeFt } : {}), ...(Number.isFinite(a.tempF) ? { temp_f: a.tempF } : {}),
  ...(Number.isFinite(a.winterOutdoorF) ? { winter_outdoor_f: a.winterOutdoorF } : {}), ...(Number.isFinite(a.indoorF) ? { indoor_f: a.indoorF } : {}),
});
/** (0.104.0) How Pressure Drop takes fitting losses: { fittings: 'formulas' | 'rounded' }, or null (absent: the rounded values). */
export function pressureOf(o) {
  return o && (o.fittings === 'formulas' || o.fittings === 'rounded') ? { fittings: o.fittings } : null;
}

const CELL_KEYS = ['pressure', 'seal', 'rect', 'round', 'oval', 'test'];
const rangeOf = (r) => {
  if (!r || typeof r !== 'object') return null;
  const out = {};
  for (const k of ['gt', 'ge', 'lt', 'le']) if (num(r[k]) != null) out[k] = num(r[k]);
  return Object.keys(out).length ? out : null;
};
/** (0.90.0) The job's spec values from its spec book, as a design writes them (snake_case) or the job keeps them, read. */
export function ductOf(d) {
  if (!d || typeof d !== 'object') return null;
  const out = {};
  if (str(d.file)) out.file = str(d.file);
  if (str(d.at)) out.at = str(d.at);
  if (d.rows && typeof d.rows === 'object' && !Array.isArray(d.rows)) {
    const rows = {};
    for (const [name, v] of Object.entries(d.rows)) {
      if (!str(name) || !v || typeof v !== 'object') continue;
      const r = {};
      for (const k of CELL_KEYS) if (str(v[k])) r[k] = str(v[k]);
      if (Object.keys(r).length) rows[str(name)] = r;
    }
    if (Object.keys(rows).length) out.rows = rows;
  }
  if (str(d.note)) out.note = str(d.note);
  if (/^\d{2}$/.test(str(d.gauge)) && +d.gauge >= 10 && +d.gauge <= 30) out.gauge = str(d.gauge);
  const gr = Array.isArray(d.gauges?.rows) ? d.gauges.rows.filter((r) => r && /^\d{2}$/.test(str(r.gauge))).map((r) => ({ upTo: num(r.up_to ?? r.upTo) > 0 ? num(r.up_to ?? r.upTo) : null, gauge: str(r.gauge) })) : [];
  if (gr.length) out.gauges = { range: rangeOf(d.gauges.range), rows: gr };
  const fx = num(d.flex_ft ?? d.flexFt);
  if (fx > 0 && fx <= 30) out.flexFt = fx;
  // (0.91.0) the spec's hanger spacing (feet: any duct, round duct alone), and its page
  const hs = num(d.hangers?.spacing_ft ?? d.hangers?.spacingFt), hr = num(d.hangers?.round_ft ?? d.hangers?.roundFt);
  if ((hs > 0 && hs <= 20) || (hr > 0 && hr <= 20)) out.hangers = { ...(hs > 0 && hs <= 20 ? { spacingFt: hs } : {}), ...(hr > 0 && hr <= 20 ? { roundFt: hr } : {}), ...(num(d.hangers.page) > 0 ? { page: num(d.hangers.page) } : {}) };
  if (d.dampers && typeof d.dampers === 'object' && (d.dampers.runouts || d.dampers.branches)) out.dampers = { runouts: !!(d.dampers.runouts || d.dampers.branches), branches: !!d.dampers.branches };
  if (d.from && typeof d.from === 'object' && !Array.isArray(d.from)) {
    const from = {};
    for (const [k, v] of Object.entries(d.from)) if (str(k) && v && typeof v === 'object' && num(v.page) > 0) from[str(k)] = { page: num(v.page), label: str(v.label), words: str(v.words).slice(0, 240) };
    if (Object.keys(from).length) out.from = from;
  }
  return Object.keys(out).length ? out : null;
}
/** (0.90.0) The job's spec values as a design writes them. */
export function ductOut(d) {
  const o = ductOf(d) || {};
  return {
    ...(o.file ? { file: o.file } : {}), ...(o.at ? { at: o.at } : {}), ...(o.rows ? { rows: o.rows } : {}), ...(o.note ? { note: o.note } : {}), ...(o.gauge ? { gauge: o.gauge } : {}),
    ...(o.gauges ? { gauges: { ...(o.gauges.range ? { range: o.gauges.range } : {}), rows: o.gauges.rows.map((r) => ({ up_to: r.upTo, gauge: r.gauge })) } } : {}),
    ...(o.flexFt ? { flex_ft: o.flexFt } : {}), ...(o.dampers ? { dampers: o.dampers } : {}), ...(o.from ? { from: o.from } : {}),
    ...(o.hangers ? { hangers: { ...(o.hangers.spacingFt ? { spacing_ft: o.hangers.spacingFt } : {}), ...(o.hangers.roundFt ? { round_ft: o.hangers.roundFt } : {}), ...(o.hangers.page ? { page: o.hangers.page } : {}) } } : {}),
  };
}

/**
 * (0.91.0) The takeoff's hangers as a design writes them ({ laid, items: [{ id, run, at_ft, hand }] }) -> job.hangers
 * ({ laid, items: [{ id, run, s (inches along the line's plan path), hand }] }), or null.
 */
export function hangersOf(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.items)) return null;
  const items = [];
  const ids = new Set();
  for (const h of o.items) {
    const run = str(h?.run), s = num(h?.at_ft ?? h?.atFt);
    if (!run || s == null || s < 0) continue;
    let id = str(h.id) || `${run}@${Math.round(s * FT)}`;
    while (ids.has(id)) id += '+';
    ids.add(id);
    items.push({ id, run, s: s * FT, ...(h.hand ? { hand: true } : {}) });
  }
  return { items, ...(str(o.laid) ? { laid: str(o.laid) } : {}), ...(o.all ? { all: true } : {}) };
}
/** (0.91.0) The takeoff's hangers as a design writes them (only the ones on duct lines it has). */
export function hangersOut(hg, runs = null) {
  const ids = runs ? new Set(runs.map((r) => r.id)) : null;
  return {
    ...(hg.laid ? { laid: hg.laid } : {}), ...(hg.all ? { all: true } : {}),
    items: (hg.items || []).filter((h) => !ids || ids.has(h.run)).map((h) => ({ id: h.id, run: h.run, at_ft: Math.round((h.s / FT) * 1e6) / 1e6, ...(h.hand ? { hand: true } : {}) })),
  };
}

/** A run's vertical offsets: [{ at (inches), dir: 'up' | 'down' | null, rise (inches) | null }] (saved: at in feet, rise_in). */
function vertOf(list) {
  const out = [];
  for (const v of Array.isArray(list) ? list : []) {
    const at = xyIn(v?.at);
    if (!at) continue;
    const rise = num(v.rise_in ?? v.rise);
    out.push({ at, dir: v.dir === 'up' || v.dir === 'down' ? v.dir : null, rise: rise > 0 ? rise : null });
  }
  return out;
}

function runOf(r) {
  const pts = (r?.pts || []).map(xyIn).filter(Boolean);
  if (!str(r?.id) || pts.length < 2) return null;
  const sizes = (r.sizes || []).map(parseSize);
  const zs = (r.zs || []).map((z) => num(z));
  // (each piece's wall, as its label said: "SA-AL-DW" double wall, "LINED" - none when single wall)
  const walls = Array.isArray(r.walls) ? r.walls : [];
  // (round 8: a lined piece's own liner, inches - none: the job's)
  const liners = Array.isArray(r.liners) ? r.liners : [];
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const size = sizes[Math.min(i, sizes.length - 1)] || sizes.find(Boolean) || null;
    const z = zs[Math.min(i, zs.length - 1)];
    const wall = WALLS[walls[Math.min(i, walls.length - 1)]] ? walls[Math.min(i, walls.length - 1)] : null;
    const lt = wall === 'lined' ? num(liners[Math.min(i, liners.length - 1)]) : null;
    segs.push({ size, z: z != null ? z * FT : null, ...(wall ? { wall } : {}), ...(lt > 0 ? { liner: lt } : {}) });
  }
  if (segs.some((s) => !s.size)) return null;
  const out = {
    id: str(r.id), sys: SYSTEMS[str(r.sys).toUpperCase()] ? str(r.sys).toUpperCase() : 'SA', pts, segs,
    start: endOf(r.start), end: endOf(r.end), style: str(r.dtype) || null, note: str(r.note), src: srcOf(r),
  };
  // a takeoff JDcad wrote back out: the heights set by hand, the heights JDcad set, the fittings' own settings
  if (r.fixed_z) out.fixedZ = true;
  // (round 8) left out of the takeoff: not this shop's work (a boiler's flue) - kept, shown faded, not counted or sent
  if (r.left_out) out.leftOut = true;
  // (named again since it was read: the name it was read as, for the correction log)
  if (str(r.read_as) && str(r.read_as) !== out.id) out.readAs = str(r.read_as);
  if (r.z_auto) out.zAuto = true;
  if (r.fit && typeof r.fit === 'object') out.fit = fitOf(r.fit);
  // (round 136) a vertical offset drawn on it: where, which way (when said), the rise in inches (none: not given - vertoff.js)
  const vt = vertOf(r.vert);
  if (vt.length) out.vert = vt;
  // its fabrication choices (round 7: connectors, seam, drive side, material, gauge - fab.js)
  const fb = fabOf(r.fab);
  if (fb) out.fab = fb;
  const acc = accOf(r.acc);
  if (acc) out.acc = acc;
  const sc = readScope(r);
  if (sc) out.scope = sc;
  return out;
}

/** A run's fittings set by vertex: { '3': { elbow: 'mitered', offsetDeg: 30, split: true } }. */
function fitOf(f) {
  const out = {};
  for (const [k, v] of Object.entries(f)) {
    if (!/^\d+$/.test(k) || !v || typeof v !== 'object') continue;
    const e = {};
    if (v.elbow === 'mitered' || v.elbow === 'radius') e.elbow = v.elbow;
    if (num(v.offset_deg ?? v.offsetDeg) > 0) e.offsetDeg = num(v.offset_deg ?? v.offsetDeg);
    if (v.split) e.split = true;
    const je = jtOf(v.j_elbow ?? v.jElbow), jtr = jtOf(v.j_trans ?? v.jTrans);
    if (je) e.jElbow = je;
    if (jtr) e.jTrans = jtr;
    const fb = fabOf(v.fab);
    if (fb) e.fab = fb;
    // (round 7) the fitting's own wall, over its ducts' (PROPERTIES: a 45 of the single wall main beside double wall)
    if (v.wall === 'single' || WALLS[v.wall]) e.wall = v.wall;
    // (round 8, L12) a jog in plan: one piece (an offset transition) or two elbows, the person's say
    if (v.jog === 'one' || v.jog === 'elbows') e.jog = v.jog;
    // (round 8, L13) a turn that changes height: a riser on the corner (true) or an offset after the turn (false)
    if (typeof v.riser === 'boolean') e.riser = v.riser;
    if (Object.keys(e).length) out[k] = e;
  }
  return Object.keys(out).length ? out : undefined;
}

function terminalOf(t, types) {
  const xy = xyIn(t?.xy);
  if (!xy || !str(t.tag)) return null;
  const type = types[str(t.type)] || null;
  const sys = SYSTEMS[str(t.sys).toUpperCase()] ? str(t.sys).toUpperCase() : type?.service || 'SA';
  const neck = t.neck != null ? (Array.isArray(t.neck) ? parseSize(t.neck) : parseSize(num(t.neck))) : type?.neck || null;
  let feed = null;
  if (t.feed && str(t.feed.run)) {
    const tap = xyIn(t.feed.tap);
    if (tap) feed = { run: str(t.feed.run), tap, path: (t.feed.path || []).map(xyIn).filter(Boolean), ...(t.feed.flex ? { flex: true } : {}), ...(t.feed.noFlex ? { noFlex: true } : {}), ...(jtOf(t.feed.jt) ? { jt: jtOf(t.feed.jt) } : {}), ...(t.feed.atEnd === 'start' || t.feed.atEnd === 'end' ? { atEnd: t.feed.atEnd } : {}) };
  }
  return {
    tag: str(t.tag), kind: sys === 'SA' ? (type?.kind || 'diffuser') : 'grille', sys, type: str(t.type), cfm: num(t.cfm), xy, neck,
    face: (t.face != null ? (Array.isArray(t.face) ? parseSize(t.face) : parseSize(num(t.face))) : null) || type?.face || null, vd: !!t.vd, vav: str(t.vav) || null, feed, sheetCfm: num(t.sheet_cfm ?? sheetCfmField(t)), src: srcOf(t), ...withScope(t),
    // how far it is turned in plan (degrees, counter-clockwise; TAKEOFF's Rotate): its face and neck turn with it
    ...(Number.isFinite(+t.rot) && +t.rot % 360 !== 0 ? { rot: ((+t.rot % 360) + 360) % 360 } : {}),
    // (round 7) in a wall opening, no duct (a relief or transfer grille), a fire damper behind it
    ...(t.wall ? { wall: true } : {}), ...(t.wall && t.fd ? { fd: true } : {}),
    // (round 9) a return or exhaust grille open to the ceiling plenum over it, no duct
    ...(t.plenum && !t.wall ? { plenum: true } : {}),
  };
}

/** A casing measured off the drawing: { l, w } inches, each a believable size (a box is 10" to 8 ft long, 6" to 5 ft wide). */
function casingIn(c) {
  const l = num(c?.l), w = num(c?.w);
  const h = num(c?.h);
  return l >= 10 && l <= 96 && w >= 6 && w <= 60 ? { l: Math.round(l), w: Math.round(w), ...(h >= 6 && h <= 60 ? { h: Math.round(h) } : {}) } : null;
}

function unitDir(d) {
  if (!Array.isArray(d) || d.length < 2) return [-1, 0];
  const l = Math.hypot(+d[0], +d[1]);
  return l > 1e-9 ? [d[0] / l, d[1] / l] : [-1, 0];
}

/** (0.105.0) What a room taken from the building carries: its own ceiling height (feet in the file, inches here). */
function roomExtras(r) {
  const c = num(r.ceiling_ft);
  return { ...(c != null && c > 0 ? { ceiling: c * FT } : {}), ...(r.from_building ? { fromBuilding: true } : {}) };
}
function polyIn(p) {
  if (!Array.isArray(p) || p.length < 3) return null;
  const out = p.map(xyIn).filter(Boolean);
  return out.length >= 3 ? out : null;
}

/**
 * A unit's row on the takeoff's schedules (a rooftop unit's, a fan coil's, a fan's) by its tag, or null. A takeoff read
 * before round 7's fix kept a rooftop unit schedule's rows numbered bare (1..6): RTU-1 is its row 1 there.
 */
export function scheduleRow(job, tag) {
  const t = String(tag || '').trim().toUpperCase();
  if (!t) return null;
  const rows = [...(job.schedules?.rtu || []), ...(job.schedules?.fans || [])];
  const hit = rows.find((r) => String(r.tag).toUpperCase() === t);
  if (hit) return hit;
  const m = /^(RTU|AHU|MAU|DOAS|ACU)-(\d{1,3})$/.exec(t);
  return m ? (job.schedules?.rtu || []).find((r) => String(r.tag).trim() === m[2]) || null : null;
}

function schedulesInto(job, s) {
  for (const v of s.vav || []) {
    if (!str(v.tag)) continue;
    const rooms = str(v.space_served || v.rooms).split(/[;,]/).map((x) => /([A-Z]?\d+[A-Z]?(?:\.\d+)?)/.exec(x.trim())?.[1]).filter(Boolean);
    job.schedules.vav.push({ tag: str(v.tag), cfm: num(v.cooling_cfm_max ?? v.cfm), min: num(v.cooling_cfm_min ?? v.min), inlet: num(v.inlet_dia_in ?? v.inlet), rooms });
  }
  for (const r of s.rtu || []) {
    if (!str(r.tag)) continue;
    job.schedules.rtu.push({ tag: str(r.tag), cfm: num(r.max_supply_cfm ?? r.cfm), oa: num(r.min_oa_cfm), serves: str(r.area_served), connections: str(r.connections_from_M140 || r.connections) });
  }
  for (const f of s.fans || []) {
    if (!str(f.tag)) continue;
    job.schedules.fans.push({ tag: str(f.tag), cfm: num(f.cfm), type: str(f.fan_type), serves: str(f.space_served) });
  }
  for (const a of s.air_devices || []) {
    const letter = str(a.symbol);
    if (letter && !job.types[letter]) job.types[letter] = parseAirType(letter, a);
  }
}

/**
 * The unit a riser goes up to ("FROM RTU-1 ABOVE", "TO RTU-1 ABOVE"): an RTU on the roof over the riser, with
 * the schedule's cfm when it has the unit. Its supply / return risers both land on it.
 */
export function equipmentFromRisers(job) {
  // again from the start each time (a job with more runs merged in finds its units afresh)
  job.equipment = job.equipment.filter((e) => !e.derived);
  for (const eq of job.equipment) {
    delete eq.risers;
    // (one typed on over its risers - overRisers - stands over them again too)
    if (eq.xyFromRisers || eq.overRisers) { eq.xy = null; delete eq.xyFromRisers; }
  }
  const riserTo = (tag, r, at, down = false) => {
    let eq = job.equipment.find((x) => x.tag === tag);
    if (!eq) {
      const sch = scheduleRow(job, tag);
      eq = { tag, type: tag.split('-')[0], cfm: sch?.cfm ?? null, oa: sch?.oa ?? null, serves: sch?.serves || '', xy: null, z: null, derived: true };
      job.equipment.push(eq);
    }
    eq.risers ||= [];
    eq.risers.push({ run: r.id, sys: r.sys, xy: at, ...(down ? { down: true } : {}) });
  };
  for (const r of job.runs) {
    for (const [e, at] of [[r.start, r.pts[0]], [r.end, r.pts[r.pts.length - 1]]]) {
      if (e.k !== 'riser') continue;
      // (the unit it goes up to: the one set by hand, else the one its note names - "UP TO RTU-1")
      const tag = (e.tag ? String(e.tag).toUpperCase() : null) || /\b((?:RTU|AHU|ACU|MAU|DOAS)-[\w-]+)/i.exec(e.note || '')?.[1]?.toUpperCase();
      if (!tag) continue;
      e.tag = tag;
      riserTo(tag, r, at);
    }
    // a rising branch (a tee up) that names its unit: a riser of that unit too (a tee down: the unit under it)
    for (const ac of r.acc || []) if (RISING.has(ac.type) && ac.to) riserTo(ac.to, r, ac.xy, !!ac.down);
  }
  for (const eq of job.equipment) {
    if (!eq.xy && eq.risers?.length) {
      const xs = eq.risers.map((p) => p.xy[0]), ys = eq.risers.map((p) => p.xy[1]);
      eq.xy = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      eq.xyFromRisers = true;
    }
  }
}

// ───────────────────────────── writing a job back out ─────────────────────────────

/**
 * A job in the design shape again (feet, as fromDesign reads it): what TAKEOFF saves as a takeoff (.json) with its
 * edits in it — every run's points, sizes and heights per segment, the heights set by hand (fixed_z), the ones JDcad
 * set (z_auto), each fitting's own settings (fit), the boxes, diffusers and grilles with their feeds, the rooms, the
 * schedules' air device types. normalizeJob(jobToDesign(job)) is the job again.
 */
export function jobToDesign(job) {
  const ft = (v) => (v == null ? null : Math.round((v / FT) * 1e6) / 1e6);
  const xy = (p) => (p ? [ft(p[0]), ft(p[1])] : null);
  const sz = (s) => (s.shape === 'round' ? [s.w] : s.shape === 'oval' ? [s.w, s.d, 'o'] : [s.w, s.d]);
  const end = (e) => { const o = { k: e.k }; for (const k of ['on', 'tag', 'grille', 'to', 'note']) if (e[k]) o[k] = e[k]; if (e.with?.length) o.with = e.with.slice(); if (e.jt) o.jt = jtOut(e.jt); if (e.fab) o.fab = fabOut(e.fab); if (e.flare) o.flare = e.flare.slice(); if (e.k === 'tap' && (e.face === 'top' || e.face === 'bottom')) { o.face = e.face; if (Number.isFinite(e.angle) && e.angle % 180 !== 0) o.angle = Math.round(((e.angle % 360) + 360) % 360); if (e.guess) o.guess = true; } if (e.mount) o.mount = e.mount; if ((e.k === 'drop' || e.k === 'open' || e.k === 'cap') && Number.isFinite(e.bottom)) o.bottom_ft = ft(e.bottom); if (e.existing) o.existing = true; if (e.existing && e.tapExisting) o.tap_existing = true; if (e.sheet) o.sheet = true; if (e.louver) o.louver = true; if (e.alone) o.alone = true; if (e.k === 'riser' && e.roof) o.roof = { top: e.roof.top, above_in: e.roof.above, screen: !!e.roof.screen }; if (e.k === 'riser' && e.floors > 1) o.floors = e.floors; if (e.k === 'riser' && e.riserSize) o.riser_size = e.riserSize.shape === 'round' ? [e.riserSize.w] : [e.riserSize.w, e.riserSize.d]; if (e.k === 'unit' && typeof e.fc === 'boolean') o.fc = e.fc; if (e.k === 'vav_in' && e.deck === 'hot') o.deck = 'hot'; return o; };
  const levels = {};
  for (const [k, v] of Object.entries(job.heights?.levels || {})) levels[k] = ft(v);
  const out = {
    job: job.name, job_no: job.number || '', source: job.source || '', ref: job.level || '', levels, ...(job.engine ? { engine: job.engine } : {}),
    z: { ceil: ft(job.heights?.ceiling), joist: ft(job.heights?.structure), ...(job.heights?.exposed ? { exposed: true } : {}) },
    ...(job.jointFromTakeoff ? { joint_len_in: job.jointIn } : {}),
    ...(job.vdRunouts ? { vd_runouts: true } : {}),
    ...(job.grids ? { grids: job.grids } : {}),
    ...(job.shell ? { shell: { x0: ft(job.shell.x0), y0: ft(job.shell.y0), x1: ft(job.shell.x1), y1: ft(job.shell.y1) } } : {}),
    ...(job.press ? { press: job.press } : {}),
    ...(job.air ? { air: airJson(job.air) } : {}),
    ...(job.pressure ? { pressure: { ...job.pressure } } : {}),
    ...(job.zones?.length ? { zones: zonesJson(job.zones) } : {}),
    ...(job.ratedWalls?.length ? { rated_walls: ratedWallsJson(job.ratedWalls) } : {}),
    ...(job.spec ? { spec: specOut(job.spec) } : {}),
    ...(job.stack?.length ? { stack: stackJson(job.stack) } : {}),
    ...(job.hangers ? { hangers: hangersOut(job.hangers, job.runs) } : {}),
    sheet: job.sheet ? { name: job.sheet.name, page: job.sheet.page, scale: job.sheet.scale, ...(job.sheet.originPt ? { origin_pt: job.sheet.originPt } : {}), ...(job.sheet.ptPerFt ? { pt_per_ft: job.sheet.ptPerFt } : {}), ...(job.sheet.rotationDeg != null ? { rotation_deg: job.sheet.rotationDeg } : {}), ...(job.sheet.file ? { file: job.sheet.file } : {}), ...(job.sheet.viewPt ? { view_pt: job.sheet.viewPt.slice() } : {}) } : undefined,
    ...(scopeOut(job.scope) ? { scope: scopeOut(job.scope) } : {}),
    air_types: Object.fromEntries(Object.entries(job.types || {}).map(([k, t]) => [k, {
      service: { SA: 'SUPPLY', RA: 'RETURN', EA: 'EXHAUST', TA: 'TRANSFER', OA: 'SUPPLY' }[t.service] || 'SUPPLY', type: t.kind === 'grille' ? 'grille' : 'diffuser',
      face_in: t.face ? (t.face.shape === 'round' ? `${t.face.w}"Ø` : sz(t.face).slice(0, 2).join('x')) : '', neck_in: t.neck ? (t.neck.shape === 'round' ? `${t.neck.w}"Ø` : `${t.neck.w}x${t.neck.d}`) : '', max_cfm: t.maxCfm, mfr: t.maker, model: t.model, ...(t.text ? { text: t.text } : {}),
    }])),
    runs: job.runs.map((r) => ({
      id: r.id, sys: r.sys, pts: r.pts.map(xy), sizes: r.segs.map((s) => sz(s.size)), zs: r.segs.map((s) => ft(s.z)),
      ...(r.segs.some((s) => s.wall) ? { walls: r.segs.map((s) => s.wall || null) } : {}),
      ...(r.segs.some((s) => s.liner) ? { liners: r.segs.map((s) => s.liner || null) } : {}),
      ...(r.leftOut ? { left_out: true } : {}),
      start: end(r.start), end: end(r.end), ...(r.style ? { dtype: r.style } : {}), ...(r.note ? { note: r.note } : {}),
      ...(r.fixedZ ? { fixed_z: true } : {}), ...(r.zAuto ? { z_auto: true } : {}), ...(r.readAs ? { read_as: r.readAs } : {}),
      ...(r.vert?.length ? { vert: r.vert.map((v) => ({ at: xy(v.at), ...(v.dir ? { dir: v.dir } : {}), rise_in: v.rise ?? null })) } : {}),
      ...(r.fit ? { fit: Object.fromEntries(Object.entries(r.fit).map(([k, v]) => [k, { ...(v.elbow ? { elbow: v.elbow } : {}), ...(v.offsetDeg ? { offset_deg: v.offsetDeg } : {}), ...(v.split ? { split: true } : {}), ...(v.jElbow ? { j_elbow: jtOut(v.jElbow) } : {}), ...(v.jTrans ? { j_trans: jtOut(v.jTrans) } : {}), ...(v.fab ? { fab: fabOut(v.fab) } : {}), ...(v.wall ? { wall: v.wall } : {}), ...(v.jog ? { jog: v.jog } : {}), ...(typeof v.riser === 'boolean' ? { riser: v.riser } : {}) }])) } : {}),
      ...(r.acc?.length ? { acc: r.acc.map((a) => ({ xy: xy(a.xy), type: a.type, ...(a.len ? { len_in: a.len } : {}), ...(a.params && Object.keys(a.params).length ? { params: { ...a.params } } : {}), ...(a.mark ? { mark: a.mark } : {}), ...(a.flag ? { flag: a.flag } : {}), ...(a.fab ? { fab: fabOut(a.fab) } : {}), ...(a.to ? { to: a.to } : {}), ...(a.down ? { down: true } : {}), ...(Number.isFinite(a.z) ? { z_ft: ft(a.z) } : {}) })) } : {}),
      ...(r.fab ? { fab: fabOut(r.fab) } : {}),
      ...(r.src?.confidence ? { confidence: r.src.confidence } : {}),
      ...(r.src?.sheet ? { source_sheet: r.src.sheet } : {}),
      ...(r.src?.sysFrom ? { sys_from: r.src.sysFrom } : {}),
      ...(r.src?.sysMain ? { sys_main: r.src.sysMain } : {}),
      ...(scopeOut(r.scope) ? { scope: scopeOut(r.scope) } : {}),
    })),
    vavs: job.vavs.filter((v) => v.xy).map((v) => ({ tag: v.tag, cfm: v.cfm, min: v.min, inlet: v.inlet, ...(v.casing ? { casing_in: { l: v.casing.l, w: v.casing.w, ...(v.casing.h ? { h: v.casing.h } : {}) } } : {}), ...(v.dual ? { dual: true } : {}), ...(v.dual && v.inletHot ? { inlet_hot: v.inletHot } : {}), ...(v.dual && v.hotSide === 'left' ? { hot_side: 'left' } : {}), ...(v.inletExisting ? { inlet_existing: true } : {}), ...(v.dual && v.hotInletExisting ? { hot_inlet_existing: true } : {}), xy: xy(v.xy), dir: v.dir, ...(v.z != null ? { z: ft(v.z) } : {}), ...(v.fixedZ ? { fixed_z: true } : {}), ...(v.zAuto ? { z_auto: true } : {}), ...(v.src?.sheet ? { source_sheet: v.src.sheet } : {}), ...(scopeOut(v.scope) ? { scope: scopeOut(v.scope) } : {}) })),
    // the reading order as it was left (a branch added, a line copied keep their place in the list)
    order: (job.order || []).map((e) => [e.kind, e.id]),
    terminals: job.terminals.filter((t) => t.xy).map((t) => ({
      tag: t.tag, type: t.type, sys: t.sys, cfm: t.cfm, xy: xy(t.xy), ...(t.vd ? { vd: true } : {}), ...(t.vav ? { vav: t.vav } : {}), ...(t.rot ? { rot: t.rot } : {}),
      ...(t.wall ? { wall: true } : {}), ...(t.wall && t.fd ? { fd: true } : {}), ...(t.plenum && !t.wall ? { plenum: true } : {}),
      ...(t.neck ? { neck: sz(t.neck) } : {}),
      // (round 7) its own face, when it is not its type's (PROPERTIES > Face: a grille the schedule did not give)
      ...(t.face && !(job.types?.[t.type]?.face && sizeText(job.types[t.type].face) === sizeText(t.face)) ? { face: sz(t.face) } : {}),
      ...(t.feed ? { feed: { run: t.feed.run, tap: xy(t.feed.tap), path: (t.feed.path || []).map(xy), ...(t.feed.flex ? { flex: true } : {}), ...(t.feed.noFlex ? { noFlex: true } : {}), ...(t.feed.jt ? { jt: jtOut(t.feed.jt) } : {}), ...(t.feed.atEnd ? { atEnd: t.feed.atEnd } : {}) } } : {}),
      ...(t.src?.sheet ? { source_sheet: t.src.sheet } : {}),
      ...(scopeOut(t.scope) ? { scope: scopeOut(t.scope) } : {}),
    })),
    collars: job.collars.map((c) => ({ grille: c.grille, run: c.run, xy: xy(c.xy), ...(c.mount === 'side' ? { mount: 'side', side: c.side === -1 ? -1 : 1 } : {}), ...(c.mount !== 'side' && c.drawnSide ? { drawn_side: c.drawnSide } : {}) })),
    // (the units put in by hand or with their size; a unit a riser names comes back from its riser - with what was typed
    // on it kept, over its risers again)
    units: job.equipment.filter((e) => !e.derived && e.xy && (e.byHand || e.size || e.kept)).map((e) => ({ tag: e.tag, type: e.type, cfm: e.cfm ?? null, xy: xy(e.xy), ...(e.z != null ? { z: ft(e.z) } : {}), ...(e.size ? { size: { ...e.size } } : {}), ...(e.dir ? { dir: e.dir.slice(0, 2) } : {}), ...(e.byHand ? { by_hand: true } : {}), ...(e.kept ? { kept: true } : {}), ...(e.overRisers ? { over_risers: true } : {}), ...(e.serves ? { serves: e.serves } : {}) })),
    rooms: job.rooms.map((r) => ({ number: r.number, name: r.name, xy: xy(r.xy), ...(r.poly ? { poly: r.poly.map(xy) } : {}), ...(r.ceiling > 0 ? { ceiling_ft: ft(r.ceiling) } : {}), ...(r.fromBuilding ? { from_building: true } : {}) })),
    flags: job.flags.slice(),
    schedules: {
      vav: job.schedules.vav.map((v) => ({ tag: v.tag, cfm: v.cfm, min: v.min, inlet: v.inlet, rooms: (v.rooms || []).join(', ') })),
      rtu: job.schedules.rtu.map((r) => ({ tag: r.tag, cfm: r.cfm, min_oa_cfm: r.oa, area_served: r.serves, connections: r.connections })),
      fans: job.schedules.fans.map((f) => ({ tag: f.tag, cfm: f.cfm, fan_type: f.type, space_served: f.serves })),
    },
    _comment: 'A takeoff saved by AlmostCAD TAKEOFF (feet; sizes in inches; zs: the middle of the duct above the floor, per segment).',
  };
  if (!out.sheet) delete out.sheet;
  return out;
}

// ───────────────────────────── reading order ─────────────────────────────

/** A run's level of the tree: mains (risers, tees, units) first, then what taps on them, then the boxes' branches. */
function runRank(r) {
  // (a drop with no grille on it: the duct turning down, a main's turn like a riser's)
  const turn = (e) => e.k === 'riser' || (e.k === 'drop' && !e.grille);
  if (turn(r.start) || turn(r.end) || r.start.k === 'unit') return 0;
  if (r.start.k === 'tee' || r.end.k === 'tee') return 1;
  return 2;
}

/**
 * The order the takeoff is read in: [{ kind: 'equipment' | 'run' | 'vav' | 'terminal' | 'collar', id }]. Equipment
 * (schedules) first; then each system from its unit: supply mains, then box by box from the far end of the plan (the
 * box's inlet, the box, its branches, the terminals on them), then the return mains, branches and grilles.
 */
export function readingOrder(job) {
  const out = [];
  const seen = new Set();
  const push = (kind, id) => { const k = `${kind}:${id}`; if (!seen.has(k)) { seen.add(k); out.push({ kind, id }); } };
  for (const e of job.equipment) push('equipment', e.tag);
  const runs = job.runs;
  const termsOf = (runId) => job.terminals.filter((t) => t.feed?.run === runId).map((t) => t.tag);
  const collarsOf = (runId) => job.collars.filter((c) => c.run === runId).map((c) => c.grille);
  const dropOf = (r) => (r.start.k === 'drop' && r.start.grille ? r.start.grille : null);
  const sysOrder = Object.keys(SYSTEMS);
  for (const sys of sysOrder) {
    const list = runs.filter((r) => r.sys === sys);
    if (!list.length) continue;
    const mains = list.filter((r) => runRank(r) < 2).sort((a, b) => runRank(a) - runRank(b));
    for (const r of mains) {
      push('run', r.id);
      for (const t of termsOf(r.id)) push('terminal', t);
      for (const g of collarsOf(r.id)) push('terminal', g);
    }
    // box by box, north to south (the far end of the plan first, the way the sheet is read top down)
    const vavs = job.vavs.slice().sort((a, b) => (b.xy?.[1] ?? 0) - (a.xy?.[1] ?? 0));
    if (sys === 'SA') {
      for (const v of vavs) {
        for (const r of list.filter((x) => x.end.k === 'vav_in' && x.end.tag === v.tag)) push('run', r.id);
        push('vav', v.tag);
        for (const r of list.filter((x) => x.start.k === 'vav_out' && (x.start.tag === v.tag || boxAtStart(job, x) === v.tag))) {
          push('run', r.id);
          for (const t of termsOf(r.id)) push('terminal', t);
          for (const sub of list.filter((x) => x.start.k === 'tap' && x.start.on === r.id)) { push('run', sub.id); for (const t of termsOf(sub.id)) push('terminal', t); }
        }
        for (const t of job.terminals.filter((x) => x.vav === v.tag)) push('terminal', t.tag);
      }
    }
    // the rest of the system's runs, branches in plan order (north first), each with what hangs on it
    const rest = list.filter((r) => !seen.has(`run:${r.id}`)).sort((a, b) => maxY(b) - maxY(a));
    for (const r of rest) {
      const g = dropOf(r);
      if (g) push('terminal', g);
      push('run', r.id);
      for (const t of termsOf(r.id)) push('terminal', t);
      for (const c of collarsOf(r.id)) push('terminal', c);
    }
    for (const t of job.terminals.filter((x) => x.sys === sys)) push('terminal', t.tag);
  }
  for (const v of job.vavs) push('vav', v.tag);
  for (const t of job.terminals) push('terminal', t.tag);
  return out;
}

function maxY(r) { return Math.max(...r.pts.map((p) => p[1])); }

/** The box a discharge run starts at (start.tag, else the box whose outlet is nearest its first point). */
export function boxAtStart(job, r) {
  if (r.start.tag) return r.start.tag;
  let best = null, bd = Infinity;
  for (const v of job.vavs) {
    if (!v.xy) continue;
    const d = Math.hypot(v.xy[0] - r.pts[0][0], v.xy[1] - r.pts[0][1]);
    if (d < bd) { bd = d; best = v.tag; }
  }
  return bd < 8 * FT ? best : null;
}

/** The box an inlet run ends at. */
export function boxAtEnd(job, r) {
  if (r.end.tag) return r.end.tag;
  const p = r.pts[r.pts.length - 1];
  let best = null, bd = Infinity;
  for (const v of job.vavs) {
    if (!v.xy) continue;
    const d = Math.hypot(v.xy[0] - p[0], v.xy[1] - p[1]);
    if (d < bd) { bd = d; best = v.tag; }
  }
  return bd < 8 * FT ? best : null;
}

/**
 * (round 7) A box's inlet ducts: its cold deck's - a single duct box's one inlet - and a dual duct terminal's hot deck's
 * (its end says deck 'hot'). -> { cold, hot } (runs or null).
 */
export function boxInlets(job, tag) {
  const ins = job.runs.filter((r) => r.end.k === 'vav_in' && boxAtEnd(job, r) === tag);
  return { cold: ins.find((r) => r.end.deck !== 'hot') || null, hot: ins.find((r) => r.end.deck === 'hot') || null };
}
/**
 * A box's casing [width, height, length] (inches) by its inlet, from the standards' table (vavCasing); a dual duct
 * terminal's two inlets side by side and its mixing section: wider, as tall as its bigger inlet and 2" each side, 6"
 * longer. The heights and AlmostCAD's model use the one (round 7: heights hung a dual duct terminal as a single duct box
 * 2" lower - its casing poked into the structure).
 */
export function boxCasing(v, table) {
  // (the casing measured off the drawing at its view's scale - its length and width; its height the catalog's)
  if (v?.casing) {
    const base = boxCasingCatalog(v, table);
    return [v.casing.w, v.casing.h ?? base[1], v.casing.l];
  }
  return boxCasingCatalog(v, table);
}
function boxCasingCatalog(v, table) {
  const dia = v?.inlet || 10;
  const keys = Object.keys(table || {}).filter((k) => /^\d+$/.test(k)).map(Number).sort((x, y) => x - y);
  const k = keys.find((x) => x >= dia) ?? keys[keys.length - 1];
  const cas = (table || {})[String(k)] || [dia + 6, dia + 4, 15];
  if (!v?.dual) return cas.slice();
  const hot = v.inletHot || dia;
  return [Math.max(cas[0], dia + hot + 8), Math.max(cas[1], Math.max(dia, hot) + 4), cas[2] + 6];
}
/** A dual duct terminal's two inlets side by side: centre to centre (inches). */
export const deckSpacing = (v) => ((v?.inlet || 10) + (v?.inletHot || v?.inlet || 10)) / 2 + 3;
/**
 * Which side of the cold deck a dual duct terminal's hot deck inlet is on, looking the way its air goes: 1 its right, -1
 * its left (round 7: a lab's boxes have it on the left facing one way and the right facing the other - the hand is the
 * maker's option; the drawing's ducts say which).
 */
export const hotHand = (v) => (v?.hotSide === 'left' ? -1 : 1);

/** The room a plan point is in: by outline (when the takeoff gives one), else the nearest room tag within 25 ft. */
export function roomOf(job, xy) { return roomAt(job, xy)?.number ?? null; }
/** (0.105.0) The same, as the room itself (its ceiling, its outline). */
export function roomAt(job, xy) {
  if (!xy) return null;
  for (const r of job.rooms) if (r.poly && inPoly(xy, r.poly)) return r;
  let best = null, bd = 25 * FT;
  for (const r of job.rooms) {
    if (!r.xy || r.poly) continue;
    const d = Math.hypot(r.xy[0] - xy[0], r.xy[1] - xy[1]);
    if (d < bd) { bd = d; best = r; }
  }
  return best;
}
function inPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Item key used everywhere (list rows, picks, problems): 'run:SA-M', 'vav:VAV-1', 'terminal:D1', 'equipment:RTU-1'. */
export const itemKey = (kind, id) => `${kind}:${id}`;

/** Every item of the job in reading order, then whatever the order left out. -> [{ kind, id }] */
export function allItems(job) {
  const out = (job.order || []).slice();
  const seen = new Set(out.map((e) => itemKey(e.kind, e.id)));
  const add = (kind, id) => { const k = itemKey(kind, id); if (!seen.has(k)) { seen.add(k); out.push({ kind, id }); } };
  for (const e of job.equipment) add('equipment', e.tag);
  for (const r of job.runs) add('run', r.id);
  for (const v of job.vavs) add('vav', v.tag);
  for (const t of job.terminals) add('terminal', t.tag);
  return out;
}

/** Look an item up. */
export function findItem(job, kind, id) {
  if (kind === 'run') return job.runs.find((r) => r.id === id) || null;
  if (kind === 'vav') return job.vavs.find((v) => v.tag === id) || null;
  if (kind === 'terminal' || kind === 'collar') return job.terminals.find((t) => t.tag === id) || null;
  if (kind === 'equipment') return job.equipment.find((e) => e.tag === id) || null;
  return null;
}

/** The end a riser standing alone rises at ('start' | 'end'), or null. */
export const aloneEnd = (r) => (r.end.k === 'riser' && r.end.alone ? 'end' : r.start.k === 'riser' && r.start.alone ? 'start' : null);
/** The height of the ducts on a unit put in by hand (their level duct's), else null - a riser alone on it is no level. */
export function ductZOn(job, tag) {
  for (const r of job.runs) {
    if (aloneEnd(r)) continue;
    for (const [w, i] of [['start', 0], ['end', r.segs.length - 1]]) if (r[w].k === 'unit' && r[w].tag === tag && r.segs[i]?.z != null) return r.segs[i].z;
  }
  return null;
}
/** The top of a unit in the ceiling (inches above the floor), as buildEquipment puts it, or null when it is not there. */
export function unitTopZ(job, tag, ceiling) {
  const e = (job?.equipment || []).find((x) => x.tag === tag);
  if (!e?.xy) return null;
  const size = e.size || UNIT_KINDS[unitKind(e.type || e.tag)]?.size || { l: 36, w: 24, h: 18 };
  if (!(size.h > 0)) return null;
  return (e.z ?? ductZOn(job, tag) ?? ceiling + 6 + size.h / 2) + size.h / 2;
}

/**
 * The plan length of a run (inches, along its points); a riser alone's, its length up from its foot - its Bottom, the
 * top of the unit it stands on, else just in the ceiling - to the roof, or to its top over the roof (as built: round 7,
 * the list said 4'-9" of a riser 5'-9" up from 9" under the ceiling).
 */
export function runLength(r, job = null) {
  const top = aloneEnd(r);
  if (top) {
    const h = job?.heights || {};
    const ceiling = h.ceiling ?? 9 * 12, levelH = h.levelHeight ?? 168;
    const e = r[top], f = r[top === 'start' ? 'end' : 'start'];
    const z0 = Number.isFinite(f.bottom) ? f.bottom : (f.k === 'unit' && f.tag && job ? unitTopZ(job, f.tag, ceiling) : null) ?? ceiling + 3;
    return Math.max(riserTopZ(levelH, e) + (!e.tag && e.roof ? e.roof.above || 0 : 0), z0 + 12) - z0;
  }
  let L = 0;
  for (let i = 1; i < r.pts.length; i++) L += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]);
  return L;
}
