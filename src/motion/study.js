// Motion studies (MOTION > Motion Study): a named sequence of moves of machine axes (or user parameters) that one
// slider scrubs and Play runs — "Install": the bar goes into the rack, then the handle
// swings over and spreads it. Design data (doc.data.motions), edited as one undo step, never a timeline feature.
// Axes that follow others (a position written as an expression of the handle angle) move with them. Pure; Node-tested.
//
//   study = { id, name, seconds, steps: [{ param, from, to, share, withPrev }] }
//     param      the machine axis (its position parameter) or user parameter the step moves
//     from / to  expressions in that parameter's units ("4 in", "95 deg", "Spread / 2")
//     share      the step's part of the time (any positive number, shown as a percent of the whole)
//     withPrev   the step runs at the same time as the step before it (its own share is not used)
//   timing(study)                 [{start, end}] per step, fractions of the study (0..1)
//   studyParams(study)            the parameters it moves, in the order they first move
//   valuesAt(study, t, ev)        {param: value} at t (0..1); ev(expr, param) -> number evaluates a from / to
//   tAtValues(study, current, ev) the t whose values match the current ones (the slider's place), or null
//   studyProblems(study, ctx)     what keeps a study from running: [{step, field, text}]
//   stepSeconds(study)            how long each step takes (s)
//   cachedEval(ev)                ev reading each from / to once (a play asks thousands of times)
//   normalizeStudy(raw)           a study in its stored shape (defaults filled in, bad numbers dropped)

export const DEFAULT_SECONDS = 4;

/** A study in its stored shape: id, name, seconds (> 0), steps with expressions as text and positive shares. */
export function normalizeStudy(raw = {}) {
  const sec = Number(raw.seconds);
  return {
    id: String(raw.id || ''),
    name: String(raw.name || 'Motion').trim() || 'Motion',
    seconds: sec > 0 && Number.isFinite(sec) ? sec : DEFAULT_SECONDS,
    steps: (Array.isArray(raw.steps) ? raw.steps : []).map((s) => {
      const share = Number(s?.share);
      return {
        param: String(s?.param || '').trim(),
        from: String(s?.from ?? '').trim(),
        to: String(s?.to ?? '').trim(),
        share: share > 0 && Number.isFinite(share) ? share : 1,
        withPrev: !!s?.withPrev,
      };
    }).filter((s) => s.param),
  };
}

/** When each step runs: [{start, end}] in fractions of the study. A step with withPrev shares the window before it. */
export function timing(study) {
  const steps = study?.steps || [];
  const slots = [];
  const slotOf = [];
  for (let i = 0; i < steps.length; i++) {
    if (i > 0 && steps[i].withPrev) { slotOf.push(slots.length - 1); continue; }
    slots.push(Math.max(0, Number(steps[i].share) || 0));
    slotOf.push(slots.length - 1);
  }
  const total = slots.reduce((a, b) => a + b, 0);
  const starts = [];
  let acc = 0;
  for (const s of slots) { starts.push(acc); acc += s; }
  return steps.map((_, i) => {
    const k = slotOf[i];
    if (!(total > 0)) return { start: 0, end: 1 };
    return { start: starts[k] / total, end: (starts[k] + slots[k]) / total };
  });
}

/** The parameters a study moves, in the order they first move. */
export function studyParams(study) {
  const out = [];
  for (const s of study?.steps || []) if (s.param && !out.includes(s.param)) out.push(s.param);
  return out;
}

/** Each moved parameter's value at t (0..1). ev(expr, param) -> number; a step whose from / to cannot be read is skipped. */
export function valuesAt(study, t, ev) {
  const tt = Math.min(1, Math.max(0, Number(t) || 0));
  const win = timing(study);
  const steps = study?.steps || [];
  const out = {};
  for (const p of studyParams(study)) {
    const mine = [];
    steps.forEach((s, i) => {
      if (s.param !== p) return;
      const a = safe(ev, s.from, p), b = safe(ev, s.to, p);
      if (Number.isFinite(a) && Number.isFinite(b)) mine.push({ ...win[i], a, b });
    });
    if (!mine.length) continue;
    let v = mine[0].a; // before its first move: where that move starts
    for (const m of mine) {
      if (tt >= m.end) { v = m.b; continue; }
      if (tt > m.start) v = m.a + (m.b - m.a) * ((tt - m.start) / (m.end - m.start));
      else v = m === mine[0] ? m.a : v;
      break;
    }
    out[p] = v;
  }
  return out;
}

function safe(ev, expr, p) {
  try { return Number(ev(expr, p)); } catch { return NaN; }
}

/**
 * Where the study stands now: the t whose values match `current` ({param: value}) within tol (inches / degrees),
 * found on a fine sweep and refined; null when the axes were moved off the study by hand.
 */
export function tAtValues(study, current, ev, { samples = 400, tol = 1e-4 } = {}) {
  const params = studyParams(study);
  if (!params.length) return null;
  const err = (t) => {
    const v = valuesAt(study, t, ev);
    let e = 0;
    for (const p of params) {
      const c = Number(current?.[p]);
      if (!Number.isFinite(c) || !Number.isFinite(v[p])) return Infinity;
      e = Math.max(e, Math.abs(v[p] - c));
    }
    return e;
  };
  // the first matching place wins (a study that ends where it began stands at its start: Play runs it all), then
  // refined around it
  let best = null, bestE = Infinity;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples, e = err(t);
    if (e < bestE - 1e-12) { best = t; bestE = e; }
  }
  if (best === null) return null;
  let lo = Math.max(0, best - 1 / samples), hi = Math.min(1, best + 1 / samples);
  for (let k = 0; k < 40; k++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (err(m1) <= err(m2)) hi = m2; else lo = m1;
  }
  const t = (lo + hi) / 2;
  const e = err(t);
  if (e <= tol) return t;
  return bestE <= tol ? best : null;
}

/**
 * What keeps a study from running, in words: [{step, field, text}] (step: its index or null for the whole study;
 * field: 'param' | 'from' | 'to' | 'time' | null). ctx: params (names that exist), drivenOf(name) -> the expression
 * when the parameter follows others (it cannot be moved), ev(expr, param) -> number (throws on a bad entry),
 * movedBy(expr, names) -> the name among `names` (or one that follows it) the expression refers to, or null,
 * travelOf(name) -> {min, max, name} of a machine axis with its travel set (a study goes no further than the axis
 * can), fmt(value, name) -> the value in words (its units).
 */
export function studyProblems(study, ctx) {
  const out = [];
  const add = (step, field, text) => out.push({ step, field, text });
  if (!study.steps.length) add(null, null, 'Add at least one step');
  const moved = studyParams(study);
  study.steps.forEach((s, i) => {
    const n = `Step ${i + 1}`;
    if (!ctx.params.has(s.param)) { add(i, 'param', `${n}: there is no axis or parameter named "${s.param}"`); return; }
    const d = ctx.drivenOf?.(s.param);
    if (d) add(i, 'param', `${n}: ${s.param} follows other parameters (${s.param} = ${d}); move what it follows instead`);
    for (const [what, field, e] of [['From', 'from', s.from], ['To', 'to', s.to]]) {
      if (!e) { add(i, field, `${n}: ${what} is empty`); continue; }
      // a value that moves with the study itself would chase its own tail
      let m = null;
      try { m = ctx.movedBy?.(e, moved) || null; } catch { m = null; } // a value that cannot be read is reported below
      if (m) { add(i, field, `${n}: ${what} "${e}" follows ${m}, which this study moves; type a value`); continue; }
      try {
        const v = ctx.ev(e, s.param);
        if (!Number.isFinite(v)) { add(i, field, `${n}: ${what} "${e}" is not a value`); continue; }
        const tr = ctx.travelOf?.(s.param);
        if (tr && (v < tr.min - 1e-6 || v > tr.max + 1e-6)) {
          const f = (x) => (ctx.fmt ? ctx.fmt(x, s.param) : String(+x.toFixed(4)));
          add(i, field, `${n}: ${what} (${f(v)}) is past ${tr.name}'s travel (${f(tr.min)} to ${f(tr.max)})`);
        }
      } catch (err) { add(i, field, `${n}: ${what} "${e}": ${err.message}`); }
    }
  });
  // one parameter moved by two steps at the same time cannot be in two places
  const win = timing(study);
  study.steps.forEach((s, i) => {
    for (let j = 0; j < i; j++) {
      const o = study.steps[j];
      if (o.param !== s.param) continue;
      if (win[i].start < win[j].end - 1e-9 && win[j].start < win[i].end - 1e-9) {
        add(i, s.withPrev ? 'param' : 'time', `Step ${i + 1}: ${s.param} is already moving in step ${j + 1} at that time`);
        break;
      }
    }
  });
  return out;
}

/** How long each step takes in seconds (a step with With Previous takes the time of the one it runs with). */
export function stepSeconds(study) {
  return timing(study).map((w) => (w.end - w.start) * (Number(study.seconds) || DEFAULT_SECONDS));
}

/**
 * An evaluator for valuesAt / tAtValues that reads each from / to once (a play or a sweep asks for them thousands of
 * times, and they do not change while the study moves: studyProblems refuses values that follow what it moves).
 */
export function cachedEval(ev) {
  const cache = new Map();
  return (expr, param) => {
    const key = `${param}\u0000${expr}`;
    let v = cache.get(key);
    if (v === undefined) {
      try { v = ev(expr, param); } catch (e) { v = e instanceof Error ? e : new Error(String(e)); }
      cache.set(key, v);
    }
    if (v instanceof Error) throw v;
    return v;
  };
}

/** An eased playback place: t from where Play started to the end, gentle at both ends (as the concepts page plays). */
export function playT(t0, u) {
  const k = Math.min(1, Math.max(0, u));
  const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  return t0 + (1 - t0) * e;
}
