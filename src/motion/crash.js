// Crash Check (MOTION > Crash Check): a motion study run through place by place, finding the parts that run into each
// other while they move — not parts that only touch (a pin in its bore, a tube in its socket) and not parts that sit
// overlapped and never move against each other (FAB CHECK's interference). The design moves on screen while it runs and
// is put back exactly where it was after; nothing is an undo step and the design is not marked changed.
//
//   runCrashCheck(app, study, {samples, onProgress, cancelled, clearance}) -> {study, samples, parts, checked, crashes,
//                       still, close (the close calls under the clearance), clearance, cancelled}
//   crashFindings(places, moved, movers)     the findings from the places (pure; Node-tested)
//
// The kernel works out each place (crashSample in src/kernel/fab/analyze.js): pairs that kept their places relative to
// each other overlap as they did at the first place; pairs that moved against each other are worked out exactly.
import { normalizeStudy, studyParams, valuesAt } from './study.js';
import { formatValueExpr } from './values.js';
import { KERNEL_HEAP_LIMIT } from '../kernel/client.js';

export const CRASH_SAMPLES = 60;   // steps along the study: 61 places with both ends
export const TOUCH_VOLUME = 1e-4;  // in³: an overlap this small is two parts touching (a fit drawn line on line)
export const MAX_BETWEEN = 32;     // places looked at between two steps where a thin part could pass through unseen
export const CLEARANCE = 0.25;     // in: how close two parts that move against each other may come before it is said
export const TOUCH_GAP = 1e-3;     // in: closer than this, two parts touch

/**
 * The close calls (Clearance): pairs that move against each other somewhere in the study, never run into each other,
 * and come closer than the clearance at some place - each at its closest {a, b, d, t, p1, p2, at, touches, places}.
 * near: [{t, near: [{a, b, d, p1, p2}]}] per place (pairs within the clearance there). A pair touching at every place
 * (a pin in its bore, a slide on its rail) is a fit, not a close call. crashed: Set of "a|b" with a crash.
 */
export function closeCalls(near, moved, crashed = new Set(), movers = new Set(), clearance = CLEARANCE) {
  const total = near.length;
  const byPair = new Map();
  near.forEach((p) => {
    for (const x of p.near || []) {
      const key = `${x.a}|${x.b}`;
      if (!byPair.has(key)) byPair.set(key, []);
      byPair.get(key).push({ t: p.t, d: x.d, p1: x.p1, p2: x.p2 });
    }
  });
  const out = [];
  for (const [key, list] of byPair) {
    if (!moved.has(key) || crashed.has(key)) continue;
    if (list.length === total && list.every((x) => x.d < TOUCH_GAP)) continue;
    const w = list.reduce((a, b) => (b.d < a.d ? b : a));
    if (!(w.d <= clearance)) continue;
    let [a, b] = key.split('|');
    if (!movers.has(a) && movers.has(b)) [a, b] = [b, a];
    const at = w.p1 && w.p2 ? w.p1.map((v, k) => (v + w.p2[k]) / 2) : null;
    out.push({ a, b, d: w.d, t: w.t, p1: w.p1, p2: w.p2, at, touches: w.d < TOUCH_GAP, places: list.filter((x) => x.d <= clearance).length });
  }
  out.sort((x, y) => x.d - y.d || x.t - y.t);
  return out;
}

/**
 * The findings from the places a study was checked at. places: [{t, hits: [{a, b, volume, at, moving}]}] in order;
 * moved: Set of "a|b" pairs that moved against each other somewhere in the study; movers: Set of bodies that moved.
 * A crash is a pair that moved against each other overlapping at one or more places in a row: {a, b (the one that
 * moves first), from, to (t), worst: {t, volume, at}, places}. still: pairs that overlap but never move against each
 * other (left to FAB CHECK): [{a, b, volume, at}].
 */
export function crashFindings(places, moved, movers = new Set()) {
  const byPair = new Map();
  places.forEach((p, k) => {
    for (const hit of p.hits) {
      const key = `${hit.a}|${hit.b}`;
      if (!byPair.has(key)) byPair.set(key, []);
      byPair.get(key).push({ k, t: p.t, volume: hit.volume, at: hit.at });
    }
  });
  const crashes = [];
  const still = [];
  for (const [key, list] of byPair) {
    let [a, b] = key.split('|');
    if (!moved.has(key)) {
      const w = list.reduce((x, y) => (y.volume > x.volume ? y : x));
      still.push({ a, b, volume: w.volume, at: w.at });
      continue;
    }
    // the part that moves first in the name ("Toggle handle → Rack post"); both moving: as the design lists them
    if (!movers.has(a) && movers.has(b)) [a, b] = [b, a];
    let run = null;
    for (const x of list) {
      if (run && x.k === run.last + 1) {
        run.last = x.k;
        run.to = x.t;
        run.places++;
        if (x.volume > run.worst.volume) run.worst = { t: x.t, volume: x.volume, at: x.at };
        continue;
      }
      run = { a, b, from: x.t, to: x.t, last: x.k, places: 1, worst: { t: x.t, volume: x.volume, at: x.at } };
      crashes.push(run);
    }
  }
  for (const c of crashes) delete c.last;
  crashes.sort((x, y) => x.from - y.from || y.worst.volume - x.worst.volume);
  return { crashes, still };
}

const csvCell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
/**
 * The crash check as a spreadsheet (the clearance report): one row per crash, then per close call. nameOf(id) -> a part's
 * name; len(inches) -> the length as the design writes it.
 */
export function crashReportCSV(res, nameOf, len = (v) => `${v}`) {
  const pc = (t) => `${Math.round(t * 100)}`;
  const sec = (t) => (Math.round(t * res.study.seconds * 100) / 100).toString();
  const rows = [['Kind', 'Part', 'Other part', 'From %', 'To %', 'Worst at %', 'Worst at (s)', 'Overlap (in3)', 'Gap', 'Gap (in)']];
  for (const c of res.crashes) rows.push(['Crash', nameOf(c.a), nameOf(c.b), pc(c.from), pc(c.to), pc(c.worst.t), sec(c.worst.t), c.worst.volume.toFixed(4), '', '']);
  for (const c of res.close || []) rows.push([c.touches ? 'Touches' : 'Close', nameOf(c.a), nameOf(c.b), '', '', pc(c.t), sec(c.t), '', c.touches ? 'touches' : len(c.d), c.d.toFixed(4)]);
  return `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/**
 * Run a study through `samples` + 1 places (each: the study's axes set, the design rebuilt, the kernel asked) and put
 * the design back. Where two parts moved against each other further between two places than the thinner one is thick
 * (a dart through a thin wall), the places in between are looked at too, close enough that nothing passes unseen.
 * onProgress(done, total); cancelled() -> true stops it (the design is put back all the same).
 */
export async function runCrashCheck(app, study, { samples = CRASH_SAMPLES, onProgress, cancelled, ids = null, clearance = CLEARANCE } = {}) {
  const doc = app.doc;
  const s = normalizeStudy(study);
  const params = studyParams(s).filter((p) => doc.param(p));
  if (!params.length) throw new Error('The study moves nothing');
  const saved = Object.fromEntries(params.map((p) => [p, doc.param(p).expr]));
  const wasDirty = doc.dirty;
  const from = Math.max(0, doc.firstFeatureUsing(params));
  const ev = app.motion.evaluator();
  // the parts shown: a body hidden on purpose (a reference, a stand-in) is left out
  const bodies = ids || [...app.vp.bodies.keys()].filter((id) => app.bodyShown?.(id) ?? true);
  const places = [];
  const moved = new Set();
  const movers = new Set();
  // pairs the geometry engine stopped on (it ran out of stack or memory working out their overlap): the check starts
  // again in a new engine without them, and says so
  const skip = new Set();
  let checked = 0;
  let stopped = false;
  let total = samples + 1;
  let restarts = app.kernel.restarts || 0;
  const engineGone = () => (app.kernel.restarts || 0) !== restarts;
  const at = async (t, opts) => {
    const vals = valuesAt(s, t, ev);
    for (const [p, v] of Object.entries(vals)) doc.setParamExpr(p, formatValueExpr(v, doc.param(p).kind));
    await app.regenerate(from);
    // the rebuild stopped the engine: what the place would be worked out in is a new engine's first place
    if (engineGone()) throw Object.assign(new Error('The geometry engine restarted'), { fatal: true });
    if (cancelled?.()) return null;
    const r = await app.kernel.call('crashSample', { index: doc.marker - 1, ids: bodies, minVolume: TOUCH_VOLUME, skip: [...skip], clearance, ...opts });
    r.moved.forEach((key) => moved.add(key));
    r.movers.forEach((id) => movers.add(id));
    checked += r.checked;
    return r;
  };
  // the engine keeps some memory of every common it works out (KERNEL_HEAP_LIMIT): between two places, past the limit,
  // a new one is started and set up as this run had it (the first place, then the place just checked as the one before)
  const freshen = async (t) => {
    if (app._freshenOff) return; // the design itself takes that much: a new engine would not help (App.heldDesign)
    const st = await app.kernel.call('stats').catch(() => null);
    if (!st || !(st.heap > (app.heapLimit ?? KERNEL_HEAP_LIMIT))) return;
    await app.kernel.restart('The crash check had used a lot of memory', { quiet: true });
    await app.kernel.rebuilt;
    restarts = app.kernel.restarts || 0;
    await at(0, { reset: true });
    if (t > 0) await at(t, {});
    await app.heldDesign?.();
  };
  const run = async () => {
    for (let k = 0; k <= samples; k++) {
      if (cancelled?.()) { stopped = true; break; }
      const t = k / samples;
      const r = await at(t, { reset: k === 0 });
      if (!r) { stopped = true; break; }
      places.push({ t, hits: r.hits, near: r.near || [] });
      // a part could have passed through another since the place before: look in between, in steps under half the
      // thinner one's thickness (at most MAX_BETWEEN of them)
      if (k > 0 && r.risky?.length) {
        const n = Math.min(MAX_BETWEEN, Math.max(...r.risky.map((x) => Math.ceil(x.step / (0.5 * x.thin)))));
        const t0 = (k - 1) / samples;
        total += n - 1;
        for (let j = 1; j < n; j++) {
          const tj = t0 + ((t - t0) * j) / n;
          const rj = await at(tj, { sub: true });
          if (!rj) { stopped = true; break; }
          places.splice(places.length - 1, 0, { t: tj, hits: rj.hits, near: rj.near || [] });
          onProgress?.(places.length, total);
        }
        if (stopped) break;
      }
      onProgress?.(places.length, total);
      if (k < samples) await freshen(t);
    }
  };
  app._crashChecking = true;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        await run();
        break;
      } catch (e) {
        // the engine stopped part way: once it is back and the design rebuilt, start over (without the pair it stopped
        // on, when it said which); a third stop ends the check
        if (!e?.fatal || attempt >= 2) throw e;
        if (e.pair) skip.add(e.pair.join('|'));
        await app.kernel.waitReady?.();
        await app.kernel.rebuilt;
        restarts = app.kernel.restarts || 0;
        places.length = 0; moved.clear(); movers.clear();
        checked = 0; total = samples + 1;
      }
    }
  } finally {
    app._crashChecking = false;
    for (const [p, e] of Object.entries(saved)) doc.setParamExpr(p, e);
    await app.regenerate(from);
    doc.dirty = wasDirty;
  }
  const f = crashFindings(places, moved, movers);
  const close = clearance > 0 ? closeCalls(places, moved, new Set(f.crashes.map((c) => `${c.a}|${c.b}`).flatMap((k) => [k, k.split('|').reverse().join('|')])), movers, clearance) : [];
  const notWorkedOut = [...skip].map((k) => { const [a, b] = k.split('|'); return { a, b }; });
  return { study: s, samples: places.length, parts: bodies.length, checked, moving: movers.size, ...f, close, clearance, notWorkedOut, cancelled: stopped };
}
