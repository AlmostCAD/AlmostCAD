// Fillets and chamfers, the pure part: the words a failure is said in, a variable radius's law, the search for
// the picked edges that make OpenCascade refuse, and the points along a fillet's edge the Fillet dialog tags. No
// OpenCascade here: the dialog (src/commands/solid.js), the kernel (features/fillet.js) and Node tests share it.
import { formatLength } from '../core/units.js';

/** Tries the search for the faulty edges may make (one try = one fillet or chamfer built). */
export const FAULT_TRIES = 32;
/** Up to this many picked edges each is first built by itself (the ones too big for their faces, and why, at once). */
export const SINGLES = 16;
/** Past that, the edges found in halves are then built by themselves, at most this many (does it fail alone?). */
export const ALONE_TRIES = 8;
/** And no try starts after this long (ms) on one feature: a heavy part's fillet can take a second a try. */
export const FAULT_MS = 6000;
/** Points a variable fillet takes between its start and its end (the Fillet dialog's Radius Points). */
export const MAX_POINTS = 8;

// ------------------------------------------------------------------ words
/** A length the way the dialog shows inches: an exact 1/64 as a fraction (1/2", 1 1/4"), else a decimal (0.6"). */
export function sizeWords(v) {
  if (!Number.isFinite(v)) return String(v);
  if (Math.abs(Math.round(v * 64) - v * 64) < 1e-7) return formatLength(v, { format: 'fractional', denom: 64 });
  return `${Number(v.toFixed(4))}"`;
}

/** What the fillet or chamfer is, in words: 'a 1/2" fillet', 'a 1/4" to 1/2" fillet', 'a 1/8" chamfer' (fmt: the app's length words). */
export function sizeOf(spec, fmt = sizeWords) {
  if (spec.op === 'chamfer') return `a ${fmt(spec.d)} chamfer`;
  if (spec.kind === 'chord') return `a ${fmt(spec.c)} chord length fillet`;
  if (spec.kind === 'variable') {
    const rs = [spec.r, spec.r2, ...(spec.points || []).map((p) => p.r)];
    const lo = Math.min(...rs), hi = Math.max(...rs);
    return Math.abs(hi - lo) < 1e-12 ? `a ${fmt(lo)} fillet` : `a ${fmt(lo)} to ${fmt(hi)} fillet`;
  }
  return `a ${fmt(spec.r)} fillet`;
}

/**
 * The words for picked edges that cannot take it: `alone` of them fail by themselves (the size is bigger than the faces
 * beside them allow), `together` only with the other picked edges (their fillets run into each other).
 */
export function faultWords(spec, alone, together, fmt = sizeWords) {
  const size = sizeOf(spec, fmt);
  const op = spec.op === 'chamfer' ? 'chamfer' : 'fillet';
  const word = spec.op === 'chamfer' ? 'distance' : spec.kind === 'chord' ? 'chord length' : 'radius';
  const out = [];
  if (alone === 1) out.push(`This edge can't take ${size}: the ${word} is bigger than the faces beside it allow`);
  else if (alone > 1) out.push(`These ${alone} edges can't take ${size}: the ${word} is bigger than the faces beside them allow`);
  if (together) {
    const who = alone ? (together === 1 ? '1 more edge' : `${together} more edges`) : (together === 1 ? 'This edge' : `These ${together} edges`);
    out.push(`${who} can't take ${alone ? 'it' : size} with the others: the ${op}s run into each other`);
  }
  return out.join('. ');
}

// ------------------------------------------------------------------ the variable radius
/**
 * Check a variable fillet's numbers and put its points in order along the edge: [[0, start], [t, r]..., [1, end]]
 * (the law OpenCascade interpolates). A point sits strictly between the start and the end; radii are not negative,
 * the points' radii are more than zero, and the start and end are not both zero. Throws the reason in words.
 */
export function variableLaw(spec) {
  const r1 = spec.r, r2 = spec.r2;
  if (!(r1 >= 0) || !Number.isFinite(r1)) throw new Error('Start Radius can\'t be less than zero');
  if (!(r2 >= 0) || !Number.isFinite(r2)) throw new Error('End Radius can\'t be less than zero');
  if (r1 === 0 && r2 === 0) throw new Error('The Start Radius and End Radius can\'t both be zero');
  const pts = (spec.points || []).map((p, k) => ({ ...p, k }));
  for (const p of pts) {
    if (!(p.t > 0 && p.t < 1)) throw new Error(`Point ${p.k + 1} Position must be between 0 and 1`);
    if (!(p.r > 0) || !Number.isFinite(p.r)) throw new Error(`Point ${p.k + 1} Radius must be greater than zero`);
  }
  pts.sort((a, b) => a.t - b.t || a.k - b.k);
  for (let j = 1; j < pts.length; j++) {
    if (pts[j].t - pts[j - 1].t < 1e-6) {
      const [a, b] = [pts[j - 1].k, pts[j].k].sort((x, y) => x - y);
      throw new Error(`Point ${a + 1} and Point ${b + 1} are at the same position`);
    }
  }
  return [[0, r1], ...pts.map((p) => [p.t, p.r]), [1, r2]];
}

/** The radius a law [[t, r]...] gives at t, read on the straight line between its points (a new point's first radius). */
export function radiusAt(law, t) {
  for (let j = 1; j < law.length; j++) {
    const [t0, r0] = law[j - 1], [t1, r1] = law[j];
    if (t <= t1 || j === law.length - 1) return t1 - t0 > 1e-12 ? r0 + (r1 - r0) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : r1;
  }
  return law[0]?.[1] ?? NaN;
}

/** Where Add Point puts a new point: the middle of the widest gap between the start, the points and the end (0..1). */
export function nextPosition(ts) {
  const all = [0, ...ts.filter((t) => t > 0 && t < 1), 1].sort((a, b) => a - b);
  let best = 0, at = 0.5;
  for (let j = 1; j < all.length; j++) if (all[j] - all[j - 1] > best + 1e-12) { best = all[j] - all[j - 1]; at = (all[j] + all[j - 1]) / 2; }
  return Math.round(at * 1e4) / 1e4;
}

// ------------------------------------------------------------------ along a fillet's edge
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lengthOf = (pts) => { let L = 0; for (let j = 1; j < pts.length; j++) L += dist3(pts[j - 1], pts[j]); return L; };

/** The point a fraction t (0..1) of the way along a polyline (by length): the Fillet dialog's point tags. */
export function pointAlong(pts, t) {
  if (!pts?.length) return null;
  const L = lengthOf(pts);
  let want = Math.min(1, Math.max(0, t)) * L;
  for (let j = 1; j < pts.length; j++) {
    const d = dist3(pts[j - 1], pts[j]);
    if (want <= d || j === pts.length - 1) {
      const u = d > 1e-12 ? Math.min(1, want / d) : 0;
      return [0, 1, 2].map((k) => pts[j - 1][k] + (pts[j][k] - pts[j - 1][k]) * u);
    }
    want -= d;
  }
  return pts[0].slice();
}

/** How far along a polyline (0..1, by length) the point nearest to p lies: a click on the edge becomes a point there. */
export function positionOn(pts, p) {
  if (!pts?.length || pts.length < 2) return 0;
  const L = lengthOf(pts) || 1;
  let best = Infinity, at = 0, acc = 0;
  for (let j = 1; j < pts.length; j++) {
    const a = pts[j - 1], b = pts[j];
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const d2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
    const u = d2 > 1e-24 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / d2)) : 0;
    const q = [a[0] + ab[0] * u, a[1] + ab[1] * u, a[2] + ab[2] * u];
    const d = dist3(q, p);
    const seg = Math.sqrt(d2);
    if (d < best - 1e-12) { best = d; at = acc + seg * u; }
    acc += seg;
  }
  return at / L;
}

// ------------------------------------------------------------------ the search
/**
 * Which of n picked edges make the build fail (the whole set is known to fail), and why. attempt(list of indices) ->
 * true when those edges build. Up to `singles` edges, each is first built by itself: the ones that fail are too big for
 * their faces; the rest are built together once, and when they fail they run into each other (searched in halves among
 * them). More edges than that are searched in halves straight away: they go into a kept set half a list at a time (a
 * half that builds with what is kept stays, one that does not is split; a single edge that does not build with what is
 * kept is bad), so a few bad edges among many cost a few tries, and then up to `aloneTries` of those found are built by
 * themselves. hint: the indices OpenCascade named (its faulty contours): they go last, so when two edges only fail
 * together the one it named is blamed. At most `cap` tries (plus the alone ones), none started after `until` (a clock
 * time, ms); edges not reached by then are `unknown`.
 * Returns { bad: [k], alone: Map(k -> true | false | null = not built by itself), kept, unknown, tries }.
 */
export function findFaulty(n, attempt, { hint = [], cap = FAULT_TRIES, until = Infinity, singles = SINGLES, aloneTries = ALONE_TRIES } = {}) {
  const hinted = new Set(hint);
  const kept = [], bad = [], unknown = [];
  const alone = new Map();
  let tries = 0;
  const can = () => tries < cap && performance.now() <= until;
  const run = (ks) => { tries++; return attempt(ks); };
  const done = () => ({ bad: bad.sort((a, b) => a - b), alone, kept: kept.sort((a, b) => a - b), unknown: unknown.sort((a, b) => a - b), tries });
  // the edges in a list that fail with what is kept (the list as a whole known to fail when knownBad)
  const visit = (list, knownBad, why) => {
    if (!list.length) return;
    if (!knownBad) {
      if (!can()) { unknown.push(...list); return; }
      if (run([...kept, ...list])) { kept.push(...list); return; }
    }
    if (list.length === 1) { bad.push(list[0]); alone.set(list[0], why); return; }
    const h = Math.ceil(list.length / 2);
    const before = kept.length;
    visit(list.slice(0, h), false, why);
    // all of the first half went in: the second half is what fails with what is kept (no try needed to know it)
    visit(list.slice(h), kept.length - before === h, why);
  };
  const order = (ks) => [...ks].sort((a, b) => (hinted.has(a) - hinted.has(b)) || a - b);
  if (n === 1) { bad.push(0); alone.set(0, true); return done(); }
  if (n <= singles) {
    const fine = [];
    for (const k of order([...Array(n).keys()])) {
      if (!can()) { unknown.push(k); continue; }
      if (run([k])) fine.push(k); else { bad.push(k); alone.set(k, true); }
    }
    if (unknown.length || fine.length < 2) { kept.push(...fine); return done(); }
    if (!can()) { unknown.push(...fine); return done(); }
    if (run(fine)) { kept.push(...fine); return done(); }
    visit(fine, true, false);   // each builds by itself: they run into each other
    return done();
  }
  const all = order([...Array(n).keys()]);
  // OpenCascade named some: everything else may build at once (then the named ones, all together, are known to fail)
  if (hinted.size && hinted.size < n && can()) {
    const rest = all.filter((k) => !hinted.has(k));
    if (run(rest)) { kept.push(...rest); visit(all.filter((k) => hinted.has(k)), true, null); }
    else visit(all, true, null);
  } else visit(all, true, null);
  let left = aloneTries;
  for (const k of bad) {
    if (left <= 0 || performance.now() > until) break;
    left--; tries++;
    alone.set(k, !attempt([k]));
  }
  return done();
}
