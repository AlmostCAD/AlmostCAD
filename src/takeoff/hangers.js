// Duct hangers (pure, Node-tested) - 0.91.0, the shop drawing plan's update 5, part 1: hangers laid out along every duct
// line at the spacing the shop picks, sized by the shop's own hanger tables, with rods up to the structure; what
// the takeoff list counts, the hanger schedule a shop drawing carries, and the checks.
//
// The sizing tables are the shop's (hangertables.js: typed in TAKEOFF > Hangers > Hanger Tables…, kept in the settings
// folder as hanger-tables.json); this file carries none of their numbers, and refuses to size a hanger without them.
// What a standard leaves to the shop (which hanger, how far the rods stand off the duct, how much strut runs past a
// rod) is a shop setting: Takeoff Standards > Hangers (standards.json `hangers`).
//
// The layout is kept with the takeoff (job.hangers: { items: [{ id, run, s, hand }], laid }): `s` is how far along the
// duct line's plan path (inches from its start), so a hanger stays on its duct when the duct is moved or stretched.
// Lay Out Hangers lays them out again; the ones placed or moved by hand (hand: true) stay where they are, and the
// layout works around them.
//
//   HANGER_SOURCES (where the shop's book gives each table), sheetLbSf(material, gauge)
//   hangerRules(standards, job) -> { rect: { type, spacing }, round: {...}, flex, rodOut, past, below, minRod, member,
//       upper, end, strapTop } (inches; the spec's spacing, when tighter, over the shop's)
//   runPath(job, model, run) -> { L, spans, windows, keep, supports } a duct line's plan path for the layout
//   layoutHangers(job, model, standards, { runs }) -> items  (every run, or `runs` only; hand ones kept)
//   hangerParts(job, model, items, standards, { gaugeOf }) -> [{ id, n, run, s, hand, at, axis, wdir, size, type, rods,
//       member, strap, band, load, spacing, rule, source, special }]  what each hanger is, worked out from its duct
//   flexSupports(model, standards) -> [{ key, dia, length, count }]
//   hangerRows(parts, flex, { upper }) -> takeoff list rows (group 'Hangers')
//   hangerSchedule(parts, rules) -> { rows: [{ duct, hanger, rod, member, spacing, count }], notes }
//   hangerProblems(job, model, parts, standards) -> problems in the checks' shape ({ key, kind: 'hangers', sev, text,
//       sub, at, items })
//   hangerStation(job, runId, p) -> how far along a run's path a plan point is (a hanger added where it was clicked)
//   hangerSigs(job, standards) / keepHangers(job, sigs, standards, { built }) -> after an edit, the hangers laid out
//       by Lay Out Hangers on each duct line the edit changed laid out again (and on a new line, when every line's are)
import { v3, levelWidthDir, runPolyline, buildModel } from './geometry.js';
import { heightRules } from './elevate.js';
import { itemKey, sizeText } from './job.js';
import { modelPieceFab } from './fab.js';
import { gaugeT } from '../duct/catalog.js';
import { needHangerTables, getHangerTables } from './hangertables.js';

const FT = 12;
const EPS = 1e-6;

/** Where a standard gives each rule or table, for the notes on a shop drawing (the numbers themselves are the shop's: hangertables.js). */
export const HANGER_SOURCES = Object.freeze({
  book: 'SMACNA HVAC Duct Construction Standards, Metal and Flexible, 4th ed. (2020)',
  rules: 'S4.0, p. 5.1',            // a support within 2 ft of each elbow and 4 ft of each branch intersection
  spacing: '5.2.8, p. 5.2',         // duct joints permit 8 ft or 10 ft hanger spacing
  rect: 'Table 5-1, p. 5.7',
  round: 'Table 5-2, p. 5.9',
  trapeze: 'Table 5-3, p. 5.11',
  strut: 'Table 5-4, p. 5.13',
  load: 'Fig. 5-6, p. 5.14',
  strapWidth: 'Fig. 5-5, p. 5.10',  // strap hangers on rectangular duct 60 in. max
  branch: 'Fig. 5-13, p. 5.23',     // not opposite a branch; 36 in. max overhang
  flex: 'S3.34, p. 3.48; Fig. 3-10, p. 3.52',
  weight: 'Table A.1, p. A.1',
});

// The tables themselves (what a strap, wire or rod a duct needs, what each carries, the trapeze bars, the strut, the
// weight of a gauge) are not in this file: the shop types them from its own book (hangertables.js, TAKEOFF > Hangers >
// Hanger Tables…). `T()` is the tables in force, or a refusal in plain words.
const T = () => needHangerTables();

/** The rod diameters a hanger may use (inches). */
const RODS = [0.25, 0.375, 0.5, 0.625, 0.75];

// (pounds per sq ft per inch of thickness: the weight of the metal itself - galvanized and other steel 40.8, stainless
// 300 series 41.99, aluminum 14.256 - for a sheet whose gauge the shop's gauge weights do not list)
const PER_INCH = { galvanized: 40.8, stainless: 41.99, aluminum: 14.256 };

const RULE = Object.freeze({ elbow: 24, branch: 48, overhang: 36, flex: 48 });

// ───────────────────────────── the rules ─────────────────────────────

const strapText = (k) => (k ? `${k.split('x')[0] === '1.5' ? '1 1/2' : k.split('x')[0]}" ${k.split('x')[1]} ga` : '');
const fracs = { 0.25: '1/4', 0.375: '3/8', 0.5: '1/2', 0.625: '5/8', 0.75: '3/4' };
/** 3/8" - a rod's diameter. */
export const rodText = (d) => `${fracs[d] || d}"`;
const wireText = (w) => `${w.slice(1)} ga wire`;

/** The shop's hanger settings (merged standards), the job's spec's spacing over them when it is tighter. */
export function hangerRules(standards = {}, job = null) {
  const h = standards.hangers || {};
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  // (the spec's spacing, Read Spec: any duct's, round duct's own; it governs only where it is tighter than the shop's)
  const spec = job?.spec?.duct?.hangers || null;
  const specFt = num(spec?.spacingFt, null), specRound = num(spec?.roundFt, null) ?? specFt;
  const rectFt = num(h.rectSpacingFt, 8), roundFt = num(h.roundSpacingFt, 12);
  const label = job?.spec?.duct?.from?.hangers?.label || '';
  return {
    rect: { type: h.rectType === 'strap' ? 'strap' : 'trapeze', spacing: Math.min(rectFt, specFt ?? Infinity) * FT, shop: rectFt * FT, bySpec: specFt != null && specFt < rectFt },
    round: { type: h.roundType === 'strap' ? 'strap' : 'band', spacing: Math.min(roundFt, specRound ?? Infinity) * FT, shop: roundFt * FT, bySpec: specRound != null && specRound < roundFt },
    flex: Math.min(num(h.flexSpacingFt, 4), 4) * FT,
    spec: specFt != null || specRound != null ? { spacing: specFt != null ? specFt * FT : null, round: specRound != null ? specRound * FT : null, page: spec.page ?? null, label } : null,
    rodOut: num(h.rodOutIn, 2),
    past: Number.isFinite(Number(h.strutPastIn)) && Number(h.strutPastIn) >= 0 ? Number(h.strutPastIn) : 2,
    below: Number.isFinite(Number(h.rodBelowIn)) && Number(h.rodBelowIn) >= 0 ? Number(h.rodBelowIn) : 2,
    strapTop: Number.isFinite(Number(h.strapTopIn)) && Number(h.strapTopIn) >= 0 ? Number(h.strapTopIn) : 2,
    minRod: RODS.includes(Number(h.minRodIn)) ? Number(h.minRodIn) : 0.25,
    member: h.member === 'angle' ? 'angle' : 'strut',
    upper: String(h.upper || 'Upper attachment').trim() || 'Upper attachment',
    end: Math.min(num(h.endIn, 12), RULE.overhang),
  };
}

/** The spacing a duct of this shape is hung at (inches). */
const spacingOf = (rules, shape) => (shape === 'round' ? rules.round.spacing : rules.rect.spacing);

// ───────────────────────────── a duct line's path ─────────────────────────────

/**
 * A run's plan path: its 3D points (geometry.js runPolyline: a tap's first point out at its main's side) seen from
 * above, with each vertex's distance along. The same whichever model it is laid out on (TAKEOFF's item by item, a
 * shop drawing's whole).
 */
const runsOf = new WeakMap();
function planPath(job, r) {
  let runs = runsOf.get(job);
  if (!runs || runs.size !== job.runs.length || !runs.has(r.id) || runs.get(r.id) !== r) { runs = new Map(job.runs.map((x) => [x.id, x])); runsOf.set(job, runs); }
  const geo = runPolyline(r, runs, job);
  const pts = (geo?.pts || r.pts).map((p) => [p[0], p[1]]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, L: cum[cum.length - 1] || 0, geo };
}

/** How far along the path a plan point is (its nearest place on the path; seg: that segment only). */
function stationOf(path, p, seg = null) {
  let best = null;
  const n = path.pts.length;
  const lo = Number.isInteger(seg) && seg >= 0 && seg < n - 1 ? seg : 0;
  const hi = Number.isInteger(seg) && seg >= 0 && seg < n - 1 ? seg + 1 : n - 1;
  for (let i = lo; i < hi; i++) {
    const a = path.pts[i], b = path.pts[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy;
    const t = L2 > EPS ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    const d = Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
    if (!best || d < best.d) best = { d, s: path.cum[i] + t * Math.sqrt(L2) };
  }
  return best ? best.s : 0;
}

/** The plan point and direction at a distance along the path. */
function pointAt(path, s) {
  const { pts, cum } = path;
  if (pts.length < 2) return { p: pts[0] || [0, 0], dir: [1, 0] };
  let i = 0;
  while (i < pts.length - 2 && cum[i + 1] < s) i++;
  const a = pts[i], b = pts[i + 1];
  const L = cum[i + 1] - cum[i];
  const t = L > EPS ? Math.max(0, Math.min(1, (s - cum[i]) / L)) : 0;
  const dir = L > EPS ? [(b[0] - a[0]) / L, (b[1] - a[1]) / L] : [1, 0];
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir };
}

const isVertical = (p) => p.kind === 'straight' && (p.riser || p.drop);
const levelDir = (d) => d && Math.abs(d[2] || 0) < 0.5;

/** A piece's stretch of the path [lo, hi] (plan), or null for a piece that stands up (a riser, a drop). */
function pieceSpan(path, p) {
  if (isVertical(p)) return null;
  const pts = [];
  if (p.kind === 'elbow') {
    if (p.start && p.end) pts.push(p.start, p.end);
    else if (p.at && Number.isFinite(p.half)) {
      if (levelDir(p.dirA)) pts.push(v3.sub(p.at, v3.mul(p.dirA, p.half)));
      if (levelDir(p.dirB)) pts.push(v3.add(p.at, v3.mul(p.dirB, p.half)));
      pts.push(p.at);
    } else if (p.at) pts.push(p.at);
  } else if (p.kind === 'collar') {
    if (p.at) { pts.push(p.at); if (p.axis && p.len) pts.push(v3.add(p.at, v3.mul(p.axis, -(p.len || 0)))); }
  } else if (p.a && p.b) pts.push(p.a, p.b);
  else if (p.at) pts.push(p.at);
  if (!pts.length) return null;
  const ss = pts.map((q) => stationOf(path, q, p.kind === 'elbow' || p.kind === 'tee' || p.kind === 'collar' ? null : p.seg));
  return [Math.max(0, Math.min(...ss)), Math.min(path.L, Math.max(...ss))];
}

/** The branch taps on a run: [{ s, w, run }] (a branch's start or end on it; a rising branch off its top or bottom). */
function branchesOn(job, model, r, path) {
  const out = [];
  for (const b of job.runs) {
    if (b === r || b.leftOut) continue;
    for (const which of ['start', 'end']) {
      const e = b[which];
      if (e?.k !== 'tap' || e.on !== r.id) continue;
      const p = which === 'start' ? b.pts[0] : b.pts[b.pts.length - 1];
      const size = which === 'start' ? b.segs[0]?.size : b.segs[b.segs.length - 1]?.size;
      out.push({ s: stationOf(path, p), w: size?.w || 0, run: b.id });
    }
  }
  for (const p of model.pieces) {
    if (p.run !== r.id || p.kind !== 'accessory' || !Number.isFinite(p.branchAt)) continue;
    const sp = pieceSpan(path, p);
    if (sp) out.push({ s: (sp[0] + sp[1]) / 2, w: sp[1] - sp[0], run: r.id, rising: true });
  }
  return out;
}

/**
 * A duct line's path for the layout (see the header): L its plan length; spans the pieces along it ({ lo, hi, piece,
 * kind, shape }); keep the stretches no hanger is laid out on (elbows, tees, collars, dampers and the other
 * accessories, a branch's opening); windows the stretches that must each hold a hanger ({ parts: [[lo, hi]], pref,
 * why, rule }); supports the points the duct is held at by something else (a main it taps, a duct it carries on into).
 */
export function runPath(job, model, r, rules = hangerRules({}, job)) {
  const path = planPath(job, r);
  const L = path.L;
  const spans = [], keep = [], windows = [], supports = [];
  const pieces = model.pieces.filter((p) => p.run === r.id);
  for (const p of pieces) {
    const sp = pieceSpan(path, p);
    if (!sp) continue;
    const shape = (p.size || p.sizeA)?.shape || 'rect';
    spans.push({ lo: sp[0], hi: sp[1], piece: p, kind: p.kind, shape });
    const hold = p.kind === 'elbow' || p.kind === 'tee' || p.kind === 'collar' || p.kind === 'accessory';
    if (hold && sp[1] - sp[0] > 0.01) keep.push([sp[0], sp[1]]);
    if (p.kind === 'elbow') {
      const [lo, hi] = sp;
      const before = [Math.max(0, lo - RULE.elbow), lo, Math.max(0, lo - RULE.elbow / 2)];
      const after = [hi, Math.min(L, hi + RULE.elbow), Math.min(L, hi + RULE.elbow / 2)];
      // a riser's turn (at a line's end, or the two of a riser on a corner): its level side only; a turn in plan:
      // either side, after it first
      const turnUp = p.riserTurn || Number.isInteger(p.cornerRiser) || (p.dirA && !levelDir(p.dirA)) || (p.dirB && !levelDir(p.dirB)) || (p.axis && Math.abs(p.axis[2]) < 0.5);
      let parts = [after, before];
      if (turnUp) {
        const sv = p.at ? stationOf(path, p.at) : (lo + hi) / 2;
        const back = lo < sv - 0.5, ahead = hi > sv + 0.5;
        if (back && !ahead) parts = [before];
        else if (ahead && !back) parts = [after];
        else if (hi >= L - 0.5) parts = [before];
        else if (lo <= 0.5) parts = [after];
      }
      windows.push({ parts: parts.filter((x) => x[1] - x[0] > 0.5), why: 'elbow', rule: HANGER_SOURCES.rules });
    }
  }
  // branch intersections: a hanger within 4 ft, not opposite the branch (either side of it)
  for (const b of branchesOn(job, model, r, path)) {
    const half = b.w / 2;
    const k = [Math.max(0, b.s - half - 1), Math.min(L, b.s + half + 1)];
    if (k[1] - k[0] > 0.01) keep.push(k);
    const after = [k[1], Math.min(L, b.s + RULE.branch), Math.min(L, k[1] + 12)], before = [Math.max(0, b.s - RULE.branch), k[0], Math.max(0, k[0] - 12)];
    windows.push({ parts: [after, before].filter((x) => x[1] - x[0] > 0.5), why: 'branch', rule: `${HANGER_SOURCES.rules}; ${HANGER_SOURCES.branch}`, branch: b.run });
  }
  // the ends: on a main (a tap) or carrying on into a duct, held there; a tee within 4 ft; a riser's turn (above); else
  // free, with 36 in. at most past its last hanger
  for (const which of ['start', 'end']) {
    const e = r[which] || {};
    const s = which === 'start' ? 0 : L;
    if (e.k === 'tap' || e.k === 'continues' || e.continues) { supports.push(s); continue; }
    if (e.k === 'riser' || e.k === 'drop') continue;
    if (e.k === 'tee') {
      const part = which === 'start' ? [0, Math.min(L, RULE.branch), Math.min(L, 18)] : [Math.max(0, L - RULE.branch), L, Math.max(0, L - 18)];
      windows.push({ parts: [part], why: 'tee', rule: HANGER_SOURCES.rules });
      continue;
    }
    const inFrom = Math.min(rules.end, L / 2);
    const part = which === 'start' ? [0, Math.min(L, RULE.overhang), inFrom] : [Math.max(0, L - RULE.overhang), L, L - inFrom];
    windows.push({ parts: [part], why: 'end', rule: HANGER_SOURCES.branch });
  }
  spans.sort((a, b) => a.lo - b.lo);
  return { L, path, spans, keep: mergeIntervals(keep), windows, supports };
}

function mergeIntervals(list) {
  const s = list.filter((k) => k[1] > k[0]).map((k) => k.slice()).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const k of s) {
    const last = out[out.length - 1];
    if (last && k[0] <= last[1] + 0.5) last[1] = Math.max(last[1], k[1]);
    else out.push(k);
  }
  return out;
}

const inside = (s, k) => s > k[0] + 1e-6 && s < k[1] - 1e-6;

/** The allowed point nearest s within [lo, hi] (not in a keep-out), or null. */
function nearestAllowed(s, lo, hi, keep) {
  const c = Math.max(lo, Math.min(hi, s));
  const k = keep.find((x) => inside(c, x));
  if (!k) return c;
  const cands = [k[0] - 0.5, k[1] + 0.5].filter((x) => x >= lo - 1e-6 && x <= hi + 1e-6 && !keep.some((y) => inside(x, y)));
  if (!cands.length) {
    // (the keep-out covers the window; any point of the window outside every keep-out)
    for (const y of keep) for (const x of [y[0] - 0.5, y[1] + 0.5]) if (x >= lo - 1e-6 && x <= hi + 1e-6 && !keep.some((z) => inside(x, z))) cands.push(x);
  }
  if (!cands.length) return null;
  return cands.reduce((a, b) => (Math.abs(b - c) < Math.abs(a - c) ? b : a));
}

/** The spacing over a stretch of the path: the closest any of its pieces is hung at. */
function spacingOver(path, a, b, rules) {
  let S = Infinity;
  for (const sp of path.spans) if (sp.hi > a + 1e-6 && sp.lo < b - 1e-6) S = Math.min(S, spacingOf(rules, sp.shape));
  return Number.isFinite(S) ? S : rules.rect.spacing;
}

/**
 * The stations of a run's hangers: the ones fixed (by hand) kept, one in every window that has none, then the gaps
 * over the spacing filled, evenly, off the keep-outs.
 */
function placeOnPath(path, rules, fixed = []) {
  const { L, keep, windows, supports } = path;
  const H = fixed.slice();
  const hit = (s, w) => w.parts.some((p) => s >= p[0] - 1e-6 && s <= p[1] + 1e-6);
  const deadline = (w) => Math.min(...w.parts.map((p) => p[1]));
  for (const w of [...windows].filter((w) => w.parts.length).sort((a, b) => deadline(a) - deadline(b))) {
    if (H.some((s) => hit(s, w))) continue;
    let best = null;
    for (const p of w.parts) {
      best = nearestAllowed(p[2] ?? (p[0] + p[1]) / 2, p[0], p[1], keep);
      if (best != null) break;
    }
    if (best == null) best = w.parts[0][2] ?? (w.parts[0][0] + w.parts[0][1]) / 2;
    H.push(best);
  }
  // the gaps: between hangers, and from a held end; a free end's last stretch is the window's (36 in. at most)
  for (let guard = 0; guard < 50; guard++) {
    const pts = [...H.map((s) => ({ s })), ...supports.map((s) => ({ s, held: true }))].sort((a, b) => a.s - b.s);
    let added = false;
    for (let i = 0; i + 1 < pts.length; i++) {
      const x = pts[i].s, y = pts[i + 1].s;
      const S = spacingOver(path, x, y, rules);
      if (y - x <= S + 0.5) continue;
      for (let n = Math.ceil((y - x) / S) - 1; n <= Math.ceil((y - x) / S) + 3; n++) {
        const step = (y - x) / (n + 1);
        const put = [];
        for (let k = 1; k <= n; k++) {
          const q = nearestAllowed(x + step * k, x + 1, y - 1, keep);
          if (q != null) put.push(q);
        }
        const seq = [x, ...put.sort((a, b) => a - b), y];
        if (seq.every((v, j) => j === 0 || v - seq[j - 1] <= spacingOver(path, seq[j - 1], v, rules) + 0.5) || n === Math.ceil((y - x) / S) + 3) {
          H.push(...put);
          added = put.length > 0;
          break;
        }
      }
      if (added) break;
    }
    if (!added) break;
  }
  // (a line with no hangers and nothing holding it: one in the middle at least)
  if (!H.length && supports.length < 2 && L > 0.5) {
    const q = nearestAllowed(L / 2, 0, L, keep);
    if (q != null) H.push(q);
  }
  return [...new Set(H.map((s) => Math.round(s * 4) / 4))].filter((s) => s >= -0.01 && s <= L + 0.01).sort((a, b) => a - b);
}

/**
 * Hangers laid out (see the header): items [{ id, run, s, hand? }] - every built run's (or `runs`' only), the ones
 * placed or moved by hand kept as they are.
 */
export function layoutHangers(job, model, standards = {}, { runs = null, built = null } = {}) {
  const rules = hangerRules(standards, job);
  const want = runs ? new Set(runs) : null;
  const old = job.hangers?.items || [];
  const out = [];
  const used = new Set(old.map((h) => h.id));
  const idFor = (run, s) => {
    const base = `${run}@${Math.round(s)}`;
    let id = base;
    for (let k = 2; used.has(id); k++) id = `${base}.${k}`;
    used.add(id);
    return id;
  };
  for (const r of job.runs) {
    const mine = old.filter((h) => h.run === r.id);
    const has = !built || built.has(itemKey('run', r.id));
    if ((want && !want.has(r.id)) || !has || r.leftOut) { out.push(...mine); continue; }
    const hand = mine.filter((h) => h.hand);
    for (const h of mine) if (!h.hand) used.delete(h.id);
    const path = runPath(job, model, r, rules);
    if (path.L < 1) { out.push(...hand); continue; }
    const S = placeOnPath(path, rules, hand.map((h) => h.s));
    out.push(...hand);
    for (const s of S) if (!hand.some((h) => Math.abs(h.s - s) < 0.3)) out.push({ id: idFor(r.id, s), run: r.id, s });
  }
  // (the hangers of runs no longer in the takeoff go with them)
  const ids = new Set(job.runs.map((r) => r.id));
  return out.filter((h) => ids.has(h.run));
}

// ───────────────────────────── what each hanger is ─────────────────────────────

const lerp = (a, b, t) => a + (b - a) * t;

/** The duct at a distance along a run: { at (center), axis, wdir, size, piece } or null (off its duct). */
function ductAt(path, s) {
  const spans = path.spans;
  if (!spans.length || s < -1 || s > path.L + 1) return null;
  // (a straight, a transition or an accessory over an elbow or a tee at a shared end)
  const rank = { straight: 0, transition: 1, accessory: 2, tee: 3, elbow: 4, collar: 5, cap: 6, joint: 7 };
  const near = spans.filter((sp) => s >= sp.lo - 0.75 && s <= sp.hi + 0.75 && sp.kind !== 'joint' && sp.kind !== 'cap').sort((a, b) => (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9));
  const sp = near[0];
  if (!sp) return null;
  const p = sp.piece;
  const { p: xy, dir } = pointAt(path.path, s);
  if (p.a && p.b && sp.hi - sp.lo > EPS) {
    const t = Math.max(0, Math.min(1, (s - sp.lo) / (sp.hi - sp.lo)));
    // (a piece's ends in the order of the path)
    const fwd = stationOf(path.path, p.a) <= stationOf(path.path, p.b);
    const A = fwd ? p.a : p.b, B = fwd ? p.b : p.a;
    const at = v3.lerp(A, B, t);
    let size = p.size;
    if (p.kind === 'transition' && p.sizeA && p.sizeB) {
      const zA = fwd ? p.sizeA : p.sizeB, zB = fwd ? p.sizeB : p.sizeA;
      size = { shape: t < 0.5 ? zA.shape : zB.shape, w: lerp(zA.w, zB.w, t), d: lerp(zA.d, zB.d, t) };
    }
    const axis = v3.norm(v3.sub(B, A));
    return { at, axis, wdir: p.wdir || levelWidthDir(axis), size, piece: p };
  }
  const z = p.at?.[2] ?? p.a?.[2] ?? 0;
  const axis = [dir[0], dir[1], 0];
  return { at: [xy[0], xy[1], z], axis, wdir: levelWidthDir(axis), size: p.size, piece: p };
}

const halfPerimeter = (z) => (z.shape === 'oval' ? (z.w - z.d) + (Math.PI * z.d) / 2 : z.w + z.d);
const perimeter = (z) => (z.shape === 'round' ? Math.PI * z.w : 2 * halfPerimeter(z));
const depthOf = (z) => (z.shape === 'round' ? z.w : z.d);

/** Pounds per sq ft of a sheet metal at a gauge: the shop's gauge weights for galvanized when it entered them, else its thickness times the metal's weight per inch; null with no gauge. */
export function sheetLbSf(material, gauge) {
  if (gauge == null || gauge === '') return null;
  const listed = getHangerTables()?.gaugeWeights?.[gauge];
  if ((material || 'galvanized') === 'galvanized' && listed) return listed;
  return gaugeT(material || 'galvanized', gauge) * (PER_INCH[material] ?? PER_INCH.galvanized);
}

/** Pounds per sq ft of a piece's sheet metal: its own gauge and material, else the weight the shop's tables are figured with. */
function sheetWeight(job, piece, gaugeOf, tables) {
  const g = gaugeOf ? gaugeOf(piece) : null;
  const fab = g ? null : modelPieceFab(job, piece) || {};
  const gauge = g?.gauge ?? fab?.gauge ?? null;
  const material = g?.material ?? fab?.material ?? 'galvanized';
  if (gauge == null) return { lbsf: tables.limits.defaultLbSf, gauge: null };
  if (material === 'galvanized' && tables.gaugeWeights?.[gauge]) return { lbsf: tables.gaugeWeights[gauge], gauge: String(gauge) };
  const per = PER_INCH[material] ?? PER_INCH.galvanized;
  return { lbsf: gaugeT(material, gauge) * per, gauge: String(gauge) };
}

/** The smallest rod of at least `min` that carries `lb` (the tables' single hanger loads), or null past the largest. */
function rodFor(lb, min, tables) {
  for (const d of RODS) if (d >= min - 1e-9 && tables.rodLoads[d] >= lb) return d;
  return null;
}

/** The trapeze member for a length between the rods and a load: { key, name, h, cap } or null (special). */
function trapezeMember(len, lb, family, tables) {
  const TZ = tables.trapeze;
  const lens = Object.keys(TZ.rows).map(Number).sort((a, b) => a - b);
  const row = lens.find((x) => x >= len - 1e-6);
  if (row == null) return { special: `the trapeze is over ${lens[lens.length - 1]} in. between its rods (the longest length in your hanger tables)` };
  const loads = TZ.rows[row];
  const at = (k) => loads[TZ.order.indexOf(k)];
  if (family === 'angle') {
    for (const k of TZ.order) if (at(k) != null && at(k) >= lb) return { key: k, name: TZ.members[k].name, h: TZ.members[k].h, cap: at(k), row };
  } else {
    for (const s of tables.struts) {
      const cap = Math.max(...s.eq.map((k) => at(k) ?? -1));
      if (cap >= lb) return { key: s.eq.join('/'), name: s.name, h: s.h, cap, row };
    }
  }
  return { special: `no ${family === 'angle' ? 'angle' : 'strut'} in your hanger tables carries ${Math.round(lb)} lb at ${row} in.` };
}

/** Each hanger worked out from its duct (see the header). */
export function hangerParts(job, model, items = job.hangers?.items || [], standards = {}, { gaugeOf = null } = {}) {
  const tables = T(); // (no tables entered: the refusal, before anything is guessed)
  const rules = hangerRules(standards, job);
  const H = heightRules(job, standards);
  const structure = H.structure;
  const runs = new Map(job.runs.map((r) => [r.id, r]));
  const paths = new Map();
  const pathOf = (id) => {
    if (!paths.has(id)) paths.set(id, runs.has(id) ? runPath(job, model, runs.get(id), rules) : null);
    return paths.get(id);
  };
  const byRun = new Map();
  for (const h of items) { if (!byRun.has(h.run)) byRun.set(h.run, []); byRun.get(h.run).push(h); }
  const out = [];
  // (numbered in the order of the takeoff's duct lines, along each - every hanger of the takeoff counted)
  const labels = hangerLabels(job, job.hangers?.items?.length ? job.hangers.items : items);
  for (const r of job.runs) {
    const list = (byRun.get(r.id) || []).slice().sort((a, b) => a.s - b.s);
    if (!list.length) continue;
    const path = pathOf(r.id);
    list.forEach((h, i) => {
      const label = labels.get(h.id) || h.id;
      const base = { id: h.id, n: Number(label.slice(2)) || 0, label, run: r.id, sys: r.sys, s: h.s, hand: !!h.hand };
      const d = path ? ductAt(path, h.s) : null;
      if (!d || !d.size) { out.push({ ...base, off: true, special: 'it is not on its duct any more (the duct was shortened or moved)' }); return; }
      const size = d.size;
      const shape = size.shape || 'rect';
      // (the duct it carries: half of each gap to the next hanger or to what holds the end, all of a free end's)
      const prev = i > 0 ? h.s - list[i - 1].s : null, next = i + 1 < list.length ? list[i + 1].s - h.s : null;
      const startHeld = path.supports.some((x) => x < 0.5), endHeld = path.supports.some((x) => Math.abs(x - path.L) < 0.5);
      const before = prev != null ? prev / 2 : startHeld ? h.s / 2 : h.s;
      const after = next != null ? next / 2 : endHeld ? (path.L - h.s) / 2 : path.L - h.s;
      const carried = Math.max(0, before + after);
      const { lbsf, gauge } = sheetWeight(job, d.piece, gaugeOf, tables);
      const lbPerFt = (perimeter(size) / FT) * (lbsf + tables.limits.insulationLbSf);
      const load = lbPerFt * (carried / FT);
      const S = spacingOf(rules, shape);
      const gap = Math.max(prev ?? 0, next ?? 0);
      const at = d.at, wdir = d.wdir, axis = d.axis;
      const top = at[2] + depthOf(size) / 2, bottom = at[2] - depthOf(size) / 2;
      // (bySpec: the spec's spacing governs here, tighter than the shop's - its page, Read Spec)
      const bySpec = (shape === 'round' ? rules.round : rules.rect).bySpec ? (rules.spec?.label || 'the spec') : null;
      const part = { ...base, at, axis, wdir, size, shape, gauge, load: Math.round(load), spacing: S, bySpec, gap, top, bottom, structure, rods: [], source: [] };
      const specials = [];
      const rodsAt = (offset, n2, z0) => (n2 === 1 ? [[at[0], at[1]]] : [-1, 1].map((k) => [at[0] + wdir[0] * k * offset, at[1] + wdir[1] * k * offset])).map((xy) => ({ xy, bottom: z0, top: structure }));
      if (shape === 'round') {
        const RD = tables.round;
        const row = RD.rows.find((x) => size.w <= x.upTo + 1e-6);
        part.source.push(HANGER_SOURCES.round);
        if (S > RD.spacing * FT + 0.5) specials.push(`round duct is hung ${RD.spacing} ft apart at most (your hanger tables)`);
        if (!row) {
          specials.push(`round duct over ${RD.rows[RD.rows.length - 1].upTo} in. is not in your hanger tables`);
          part.type = rules.round.type;
        } else if (rules.round.type === 'strap') {
          part.type = 'strap';
          part.strap = { size: row.strap[1], count: row.strap[0], len: Math.ceil(structure - top + rules.strapTop) };
          part.rods = [];
          if (load / row.strap[0] > (tables.strapLoads[row.strap[1]] ?? Infinity)) specials.push(`${Math.round(load)} lb is more than ${row.strap[0]} ${strapText(row.strap[1])} strap${row.strap[0] > 1 ? 's' : ''} may carry (your hanger tables)`);
        } else if (row.rods[0] === 1) {
          part.type = 'band';
          const dia = Math.max(row.rods[1], rules.minRod);
          const byLoad = rodFor(load, dia, tables);
          part.band = { strap: row.strap[1] };
          part.rods = rodsAt(0, 1, top).map((r0) => ({ ...r0, dia: byLoad ?? dia }));
          if (byLoad == null) specials.push(`${Math.round(load)} lb is more than one rod may carry (your hanger tables)`);
        } else {
          // (37 in. and over: two rods, on a trapeze under the duct)
          part.type = 'trapeze';
          const len = size.w + 2 * rules.rodOut;
          const m = trapezeMember(len, load, rules.member, tables);
          if (m.special) specials.push(m.special);
          const mh = m.h ?? 1.625;
          const dia = Math.max(row.rods[1], rules.minRod);
          const byLoad = rodFor(load / 2, dia, tables);
          part.member = { ...m, len, cut: Math.ceil(len + 2 * rules.past) };
          part.rods = rodsAt(size.w / 2 + rules.rodOut, 2, bottom - mh - rules.below).map((r0) => ({ ...r0, dia: byLoad ?? dia }));
          part.source.push(HANGER_SOURCES.trapeze, HANGER_SOURCES.strut);
          if (byLoad == null) specials.push(`${Math.round(load / 2)} lb a rod is more than a rod may carry (your hanger tables)`);
        }
      } else {
        // rectangular and flat oval: the shop's table by the half perimeter, at the shop's spacing
        const RC = tables.rect, L = tables.limits;
        const half = halfPerimeter(size);
        part.half = Math.round(half * 10) / 10;
        part.source.push(HANGER_SOURCES.rect);
        const col = RC.spacings.slice().sort((a, b) => a - b).find((c) => S <= c * FT + 0.5);
        const row = RC.rows.find((x) => half <= x.half + 1e-6);
        if (col == null) specials.push(`your hanger tables hang rectangular duct ${Math.max(...RC.spacings)} ft apart at most`);
        if (!row) specials.push(`a half perimeter of ${Math.round(half)} in. is over your hanger tables' ${RC.rows[RC.rows.length - 1].half} in.: special analysis`);
        if (L.wideDuctIn && L.halfPerWidth && size.w > L.wideDuctIn && half > L.halfPerWidth * size.w + 1e-6) specials.push(`duct over ${L.wideDuctIn} in. wide with a half perimeter over ${L.halfPerWidth} times its width (a note of your hanger tables): special analysis`);
        const cell = row && col != null ? row.at[col] : null;
        part.column = col ?? null;
        if (rules.rect.type === 'strap') {
          part.type = 'strap';
          if (L.strapMaxDuctIn && size.w > L.strapMaxDuctIn) specials.push(`strap hangers go on rectangular duct up to ${L.strapMaxDuctIn} in. wide (your hanger tables' limits)`);
          const k = cell?.[0] ?? null;
          if (cell && !k) specials.push(`your hanger tables give no strap for this duct at ${col} ft`);
          part.strap = { size: k, count: 2, len: Math.ceil(structure - bottom + 1 + rules.strapTop) };
          if (k && load / 2 > (tables.strapLoads[k] ?? Infinity)) specials.push(`${Math.round(load / 2)} lb a strap is more than a ${strapText(k)} strap may carry (your hanger tables)`);
        } else {
          part.type = 'trapeze';
          const len = size.w + 2 * rules.rodOut;
          const m = trapezeMember(len, load, rules.member, tables);
          if (m.special) specials.push(m.special);
          const mh = m.h ?? 1.625;
          // (the table's wire: a rod of the smallest size is more than it)
          const t = cell?.[1];
          const min = Math.max(typeof t === 'number' ? t : 0.25, rules.minRod);
          const byLoad = rodFor(load / 2, min, tables);
          part.member = { ...m, len, cut: Math.ceil(len + 2 * rules.past) };
          part.rods = rodsAt(size.w / 2 + rules.rodOut, 2, bottom - mh - rules.below).map((r0) => ({ ...r0, dia: byLoad ?? min }));
          part.source.push(HANGER_SOURCES.trapeze, HANGER_SOURCES.strut);
          if (byLoad == null) specials.push(`${Math.round(load / 2)} lb a rod is more than a rod may carry (your hanger tables)`);
          if (typeof t === 'string') part.wire = wireText(t);
        }
      }
      // (the trapeze loads are for rods so far off the duct's sides at most: the tables' limit)
      const rodMax = tables.limits.rodOutMaxIn;
      if (part.type === 'trapeze' && rodMax && rules.rodOut > rodMax + 1e-6) specials.push(`its rods stand ${rules.rodOut} in. off the duct: your hanger tables allow ${rodMax} in. at most`);
      for (const rod of part.rods) rod.len = Math.max(0, Math.ceil(rod.top - rod.bottom));
      if (structure <= top + 0.25) specials.push(`the structure (${Math.round(structure)} in. up) is not over the duct's top (${Math.round(top)} in.)`);
      if (specials.length) part.special = specials.join('; ');
      out.push(part);
    });
  }
  return out;
}

/** Flex duct's supports: every 4 ft at most, its two ends held by what it connects (S3.34, p. 3.48). */
export function flexSupports(model, standards = {}) {
  const rules = hangerRules(standards);
  const out = [];
  for (const pt of model.parts || []) {
    if (pt.kind !== 'flex' || !(pt.length > 0)) continue;
    const count = Math.max(0, Math.ceil(pt.length / rules.flex - 1e-6) - 1);
    if (count) out.push({ key: pt.key, dia: pt.dia, length: pt.length, count });
  }
  return out;
}

const ftInText = (inches) => {
  const t = Math.round(inches);
  const ft = Math.floor(t / 12), rest = t - ft * 12;
  return `${ft}'-${rest}"`;
};

/** The takeoff list's hanger rows ({ group: 'Hangers', item, size, qty, unit }). */
export function hangerRows(parts, flex = [], { upper = 'Upper attachment' } = {}) {
  const rows = new Map();
  const add = (item, size, qty, unit) => {
    const k = `${item}|${size}`;
    const r = rows.get(k);
    if (r) r.qty += qty; else rows.set(k, { group: 'Hangers', item, size, qty, unit });
  };
  for (const p of parts) {
    if (p.off) continue;
    if (p.type === 'trapeze' && p.member) add('Trapeze', `${p.member.name || 'strut (size it)'} × ${ftInText(p.member.cut)}`, 1, 'ea');
    if (p.type === 'band') add('Hanger band', `${sizeText(p.size)}, ${strapText(p.band?.strap)}`, 1, 'ea');
    if (p.type === 'strap' && p.strap) add('Hanger strap', strapText(p.strap.size) || 'size it', (p.strap.count * p.strap.len) / FT, 'ft');
    for (const r of p.rods) { add('Threaded rod', rodText(r.dia), r.len / FT, 'ft'); add(upper, `for ${rodText(r.dia)} rod`, 1, 'ea'); }
    if (p.type === 'strap' && p.strap) add(upper, `for ${strapText(p.strap.size) || ''} strap`.replace(/\s+/g, ' '), p.strap.count, 'ea');
  }
  for (const f of flex) add('Flex support', `${f.dia}Ø`, f.count, 'ea');
  const list = [...rows.values()];
  for (const r of list) if (r.unit === 'ft') r.qty = Math.ceil(r.qty * 10 - 1e-6) / 10;
  const order = ['Trapeze', 'Hanger band', 'Hanger strap', 'Threaded rod', upper, 'Flex support'];
  return list.sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item) || a.size.localeCompare(b.size, 'en', { numeric: true }));
}

/**
 * The hanger schedule a shop drawing carries: one row for each kind of hanger the job has, the duct sizes it holds,
 * its rod, its trapeze or strap, the spacing and how many; with the rules as notes.
 */
export function hangerSchedule(parts, rules = hangerRules()) {
  const groups = new Map();
  for (const p of parts) {
    if (p.off) continue;
    const kind = p.type === 'trapeze' ? 'TRAPEZE' : p.type === 'band' ? 'BAND' : 'STRAP';
    const rod = p.rods.length ? `${p.rods.length > 1 ? '(2) ' : ''}${rodText(Math.max(...p.rods.map((r) => r.dia)))} ROD` : '';
    const member = p.type === 'trapeze' ? (p.member?.name || 'SPECIAL').toUpperCase() : p.type === 'band' ? `${strapText(p.band?.strap)} BAND`.toUpperCase() : p.strap ? `${p.strap.count > 1 ? `(${p.strap.count}) ` : ''}${strapText(p.strap.size)} STRAP`.toUpperCase() : '';
    // (rectangular, flat oval and round each their own rows: the duct column names the shape)
    const key = `${p.shape === 'round' ? 'R' : p.shape === 'oval' ? 'O' : 'S'}|${kind}|${rod}|${member}|${p.spacing}`;
    const g = groups.get(key) || { shape: p.shape, kind, rod, member, spacing: p.spacing, min: Infinity, max: 0, count: 0, special: false };
    const v = p.shape === 'round' ? p.size.w : Math.max(p.size.w, p.size.d);
    g.min = Math.min(g.min, v); g.max = Math.max(g.max, v); g.count += 1;
    if (p.special) g.special = true;
    groups.set(key, g);
  }
  const rows = [...groups.values()].sort((a, b) => (a.shape === 'round') - (b.shape === 'round') || a.max - b.max).map((g) => ({
    duct: `${g.shape === 'round' ? 'ROUND' : g.shape === 'oval' ? 'FLAT OVAL' : 'RECTANGULAR'} ${g.min === g.max ? `${Math.round(g.min)}"` : `${Math.round(g.min)}" TO ${Math.round(g.max)}"`}${g.shape === 'round' ? ' DIA' : ' (LONG SIDE)'}`,
    hanger: g.kind,
    rod: g.rod,
    member: g.member,
    spacing: `${ftInText(g.spacing)} MAX`,
    count: String(g.count),
    special: g.special,
  }));
  const notes = [
    'PER SMACNA HVAC DUCT CONSTRUCTION STANDARDS, METAL AND FLEXIBLE, 4TH ED. (2020).',
    `HANGERS WITHIN 2'-0" OF EACH ELBOW AND 4'-0" OF EACH BRANCH, NOT OPPOSITE A BRANCH (SMACNA ${HANGER_SOURCES.rules.toUpperCase()}).`,
    `HANGER SIZES PER SMACNA ${HANGER_SOURCES.rect.toUpperCase()} AND ${HANGER_SOURCES.round.toUpperCase()}; TRAPEZE PER ${HANGER_SOURCES.trapeze.toUpperCase()} AND ${HANGER_SOURCES.strut.toUpperCase()}.`,
    `RODS ${rules.rodOut}" OUT FROM THE DUCT. FLEX DUCT SUPPORTED EVERY 4'-0" AT MOST (SMACNA S3.34).`,
  ];
  // (the spec's spacing where it is tighter than the shop's: Read Spec)
  if (rows.length && (rules.rect.bySpec || rules.round.bySpec)) {
    const sec = /^(.+?)\s*-\s*\d+$/.exec(rules.spec?.label || '')?.[1] || '';
    notes.push(`HANGER SPACING PER SPECIFICATION${sec ? ` SECTION ${sec}` : ''}.`);
  }
  return { rows, notes };
}

// ───────────────────────────── the checks ─────────────────────────────

/** Does the segment a-b pass through an oriented box (geometry.js boxes), shrunk by `pad` on every side? */
function segmentHitsBox(b, a, c, pad = 0) {
  const da = v3.sub(a, b.c), dc = v3.sub(c, b.c);
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 3; k++) {
    const h = b.h[k] - pad;
    if (h <= 0) return false;
    const p0 = v3.dot(da, b.ax[k]), p1 = v3.dot(dc, b.ax[k]);
    const dp = p1 - p0;
    if (Math.abs(dp) < 1e-9) { if (Math.abs(p0) > h) return false; continue; }
    let u0 = (-h - p0) / dp, u1 = (h - p0) / dp;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  return true;
}

/** Problems with the hangers (see the header). */
export function hangerProblems(job, model, parts, standards = {}) {
  const rules = hangerRules(standards, job);
  const out = [];
  const key = (r) => itemKey('run', r);
  const runsWith = new Set(parts.map((p) => p.run));
  const any = parts.length > 0;
  for (const p of parts) {
    if (p.special) out.push({ key: `hanger:special:${p.id}`, kind: 'hangers', sev: p.off ? 'error' : 'warn', text: `${p.label} on ${p.run}: ${p.special}`, sub: p.off ? 'Lay out the hangers again, or move it back onto its duct' : 'Size it by special analysis, or hang the duct closer', at: p.at || null, items: [key(p.run)], hanger: p.id });
  }
  if (!any) return out;
  const runs = new Map(job.runs.map((r) => [r.id, r]));
  // (a run built since the hangers were laid out)
  for (const r of job.runs) {
    if (r.leftOut || runsWith.has(r.id)) continue;
    const path = runPath(job, model, r, rules);
    if (path.L >= RULE.overhang && !(path.supports.length >= 2 && path.L <= spacingOf(rules, r.segs[0]?.size?.shape))) out.push({ key: `hanger:none:${r.id}`, kind: 'hangers', sev: 'warn', text: `${r.id} has no hangers`, sub: 'Lay Out Hangers puts them in', at: null, items: [key(r.id)], fix: { do: 'layoutHangers', runs: [r.id] } });
  }
  // the rules, for hangers moved, added or deleted by hand (a fresh layout keeps them)
  const byRun = new Map();
  for (const p of parts) if (!p.off) { if (!byRun.has(p.run)) byRun.set(p.run, []); byRun.get(p.run).push(p); }
  for (const [id, list] of byRun) {
    const r = runs.get(id);
    if (!r) continue;
    const path = runPath(job, model, r, rules);
    const S = list.map((p) => p.s).sort((a, b) => a - b);
    const pts = [...S, ...path.supports].sort((a, b) => a - b);
    for (let i = 0; i + 1 < pts.length; i++) {
      const lim = spacingOver(path, pts[i], pts[i + 1], rules);
      if (pts[i + 1] - pts[i] > lim + 1) out.push({ key: `hanger:gap:${id}:${Math.round(pts[i])}`, kind: 'hangers', sev: 'warn', text: `${ftInText(pts[i + 1] - pts[i])} between hangers on ${id}: ${ftInText(lim)} at most`, sub: 'Add a hanger, or lay them out again', at: null, items: [key(id)], fix: { do: 'layoutHangers', runs: [id] } });
    }
    for (const w of path.windows) {
      if (!w.parts.length || S.some((s) => w.parts.some((q) => s >= q[0] - 0.5 && s <= q[1] + 0.5))) continue;
      const words = { elbow: 'no hanger within 2 ft of an elbow', branch: `no hanger within 4 ft of the branch${w.branch ? ` ${w.branch}` : ''}`, tee: 'no hanger within 4 ft of its tee', end: 'more than 36 in. past its last hanger' };
      const s0 = w.parts[0][2] ?? w.parts[0][0];
      const { p: xy } = pointAt(path.path, s0);
      out.push({ key: `hanger:${w.why}:${id}:${Math.round(s0)}`, kind: 'hangers', sev: 'warn', text: `${id}: ${words[w.why] || 'a hanger missing'}`, sub: `SMACNA ${w.rule}`, at: [xy[0], xy[1], list[0]?.at?.[2] ?? 0], items: [key(id)], fix: { do: 'layoutHangers', runs: [id] } });
    }
  }
  // a rod that runs through another duct
  for (const p of parts) {
    for (const rod of p.rods || []) {
      const hits = new Set();
      const a = [rod.xy[0], rod.xy[1], rod.bottom + 0.5], c = [rod.xy[0], rod.xy[1], rod.top - 0.5];
      for (const b of model.boxes || []) {
        const piece = model.pieces[b.piece];
        if (!piece || piece.run === p.run || hits.has(piece.run)) continue;
        // (far off in plan: no)
        const reach = b.h[0] * Math.hypot(b.ax[0][0], b.ax[0][1]) + b.h[1] * Math.hypot(b.ax[1][0], b.ax[1][1]) + b.h[2] * Math.hypot(b.ax[2][0], b.ax[2][1]);
        if (Math.hypot(rod.xy[0] - b.c[0], rod.xy[1] - b.c[1]) > reach + 1) continue;
        if (segmentHitsBox(b, a, c, 0.25)) hits.add(piece.run);
      }
      for (const other of hits) out.push({ key: `hanger:rod:${p.id}:${other}`, kind: 'hangers', sev: 'error', text: `The rod of ${p.label} (${p.run}) runs through ${other}`, sub: 'Move the hanger, widen the trapeze or hang it from a trapeze over the other duct', at: [rod.xy[0], rod.xy[1], (rod.top + rod.bottom) / 2], items: [key(p.run), key(other)], hanger: p.id });
    }
  }
  return out;
}

/** Every hanger's number: H-1 ... along each duct line, in the takeoff's order of lines -> Map(id -> 'H-n'). */
export function hangerLabels(job, items = job?.hangers?.items || []) {
  const out = new Map();
  const byRun = new Map();
  for (const h of items) { if (!byRun.has(h.run)) byRun.set(h.run, []); byRun.get(h.run).push(h); }
  let n = 0;
  for (const r of job.runs) for (const h of (byRun.get(r.id) || []).sort((a, b) => a.s - b.s)) out.set(h.id, `H-${(n += 1)}`);
  return out;
}
/** A hanger's number (hangerLabels). */
export function hangerLabel(job, id) {
  return hangerLabels(job).get(id) || id;
}

// ───────────────────────────── kept up after an edit ─────────────────────────────

/** How far along a run's plan path a plan point is (inches), or null with no such run. */
/** (the AI's add_hanger) Where a plan point lands on a duct line: { s, off (inches off the line), L (its length) } or null. */
export function hangerLanding(job, runId, p) {
  const r = job.runs.find((x) => x.id === runId);
  if (!r) return null;
  const path = planPath(job, r);
  const s = stationOf(path, p);
  const q = pointAt(path, s).p;
  return { s, off: Math.hypot(p[0] - q[0], p[1] - q[1]), L: path.L };
}
export function hangerStation(job, runId, p) {
  const r = job.runs.find((x) => x.id === runId);
  if (!r) return null;
  return stationOf(planPath(job, r), p);
}

/**
 * A run's signature for its hangers: what lays them out - its path, sizes, heights, ends, fittings and accessories, the
 * branches on it, and the spacing (the spec's or the shop's).
 */
function hangerSig(job, r, rules) {
  const taps = [];
  for (const b of job.runs) {
    if (b === r) continue;
    for (const w of ['start', 'end']) if (b[w]?.k === 'tap' && b[w].on === r.id) taps.push([b.id, w === 'start' ? b.pts[0] : b.pts[b.pts.length - 1], (w === 'start' ? b.segs[0] : b.segs[b.segs.length - 1])?.size?.w]);
  }
  return JSON.stringify([r.pts, r.segs.map((x) => [x.size, x.z]), r.start, r.end, r.fit || null, r.acc || null, taps, rules.rect.spacing, rules.round.spacing]);
}
/** Every run's hanger signature, before an edit: Map(run -> sig). */
export function hangerSigs(job, standards = {}) {
  const rules = hangerRules(standards, job);
  return new Map((job?.runs || []).map((r) => [r.id, hangerSig(job, r, rules)]));
}

/**
 * After an edit (see the header): job.hangers changed in place; the hand ones stay. built: the item keys built (only
 * their lines are laid out). -> the runs laid out again ([] when none).
 */
export function keepHangers(job, sigs, standards = {}, { built = null } = {}) {
  if (!job?.hangers || !Array.isArray(job.hangers.items)) return [];
  // (the hangers of a line taken out of the takeoff go with it, whatever else changed)
  const ids = new Set(job.runs.map((r) => r.id));
  if (job.hangers.items.some((h) => !ids.has(h.run))) job.hangers.items = job.hangers.items.filter((h) => ids.has(h.run));
  const rules = hangerRules(standards, job);
  const laid = new Set(job.hangers.items.map((h) => h.run));
  const changed = [];
  for (const r of job.runs) {
    if (r.leftOut || (built && !built.has(itemKey('run', r.id)))) continue;
    const old = sigs?.get(r.id);
    if (old == null) { if (job.hangers.all) changed.push(r.id); continue; }
    if (old !== hangerSig(job, r, rules) && (laid.has(r.id) || job.hangers.all)) changed.push(r.id);
  }
  if (!changed.length) return [];
  const model = buildModel(job, { standards });
  job.hangers.items = layoutHangers(job, model, standards, { runs: changed, built });
  return changed;
}
