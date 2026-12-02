// Tests for src/shop/brake.js: planning the bends of a folded part on the press brake, and playing the plan.
// Numbers, not "no throw": where the part sits on the die, the back gauge setting, the tons, what is hit and where.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { prepareFold, foldPoint, bendFrame } from '../src/shop/fold.js';
import { buildMachine } from '../src/shop/models.js';
import { tonsPerFoot, bendLimits, apexSetback } from '../src/fab/rules.js';
import { planBends, stateAt, timeline } from '../src/shop/brake.js';

const T = 0.036, R = 0.036, K = 0.44;
const rad = (d) => d * Math.PI / 180;
const baOf = (deg) => rad(deg) * (R + K * T);                // bend allowance = the strip's width in the flat
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const nearPt = (p, q, tol, what = '') => p.forEach((v, i) => near(v, q[i], tol, `${what}[${i}]`));

// A bend across the sheet: strip between x = x0 and x0 + ba (both lines run y0 -> y1)
function vBend(x0, y0, y1, { angle = 90, up = true, swap = false } = {}) {
  const ba = baOf(angle), a = [[x0, y0], [x0, y1]], b = [[x0 + ba, y0], [x0 + ba, y1]];
  return { angle, radius: R, kFactor: K, ba, up, start: swap ? b : a, end: swap ? a : b,
    center: [[x0 + ba / 2, y0], [x0 + ba / 2, y1]], length: Math.abs(y1 - y0) };
}
// The same with the strip between y = y0 and y0 + ba (lines run x0 -> x1)
function hBend(y0, x0, x1, { angle = 90, up = true, swap = false } = {}) {
  const ba = baOf(angle), a = [[x0, y0], [x1, y0]], b = [[x0, y0 + ba], [x1, y0 + ba]];
  return { angle, radius: R, kFactor: K, ba, up, start: swap ? b : a, end: swap ? a : b,
    center: [[x0, y0 + ba / 2], [x1, y0 + ba / 2]], length: Math.abs(x1 - x0) };
}
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// An L: a 6 x 4 sheet with one 90 degree bend across it at x = at (the 4 long bend line runs along y)
const lFlat = (at = 2, opts = {}, len = 4) => ({ outer: rect(0, 0, 6, len), holes: [], T, bends: [vBend(at, 0, len, opts)] });
// A U: flange f1, base, flange f2, all `len` long, two 90 degree bends (the base is stationary)
function uFlat(f1, base, f2, len, opts = {}) {
  const ba = baOf(90), x2 = f1 + ba + base;
  return { outer: rect(0, 0, x2 + ba + f2, len), holes: [], T, stationary: [f1 + ba + base / 2, len / 2],
    bends: [vBend(f1, 0, len, opts), vBend(x2, 0, len, opts)] };
}
// A pan: 6 x 4 base, four flanges h high, each with a lip: 8 bends, the corners notched
function lipPan(h = 1.5, lip = 0.5, w = 6, d = 4) {
  const ba = baOf(90), E = 2 * ba + h + lip;
  return {
    outer: [[0, -E], [w, -E], [w, 0], [w + E, 0], [w + E, d], [w, d], [w, d + E], [0, d + E], [0, d], [-E, d], [-E, 0], [0, 0]],
    holes: [], T, stationary: [w / 2, d / 2],
    bends: [
      vBend(-ba, 0, d, { swap: true }), vBend(w, 0, d), hBend(-ba, 0, w, { swap: true }), hBend(d, 0, w),
      vBend(-(2 * ba + h), 0, d, { swap: true }), vBend(w + ba + h, 0, d), hBend(-(2 * ba + h), 0, w, { swap: true }), hBend(d + ba + h, 0, w),
    ],
  };
}

const brake = buildMachine('brake');                          // the default press brake: 144 in, 120 tons, 1/2 in V
const DIE_TOP = brake.frames.die.axis[2];
const plan = (flat, extra = {}) => {
  const model = prepareFold(flat);
  return { model, plan: planBends(model, { brake, T, material: 'Galvanized', dieV: 0.5, tons: 120, ...extra }) };
};
const rows = (p, id) => p.checks.filter((c) => c.id === id);
const apply = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13],
  M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];

test('an L: one step on the shorter flange, the back gauge at that flange plus half the bend allowance', () => {
  const { model, plan: p } = plan(lFlat());
  assert.equal(p.steps.length, 1);
  const s = p.steps[0], b = model.bends[0];
  assert.deepEqual(Object.keys(s), ['bend', 'kind', 'angle', 'flip', 'endForEnd', 'gaugeSide', 'flange', 'outside', 'bgY', 'bgZ', 'tons', 'text']);
  assert.equal(s.bend, 0); assert.equal(s.kind, 'bend'); assert.equal(s.angle, 90);
  assert.equal(s.flip, false); assert.equal(s.endForEnd, false);
  assert.equal(s.gaugeSide, 'from');                          // 2 in from the edge to the bend, against 3.9 in beyond it
  near(s.flange, 2, 1e-6, 'flange');                          // flat length from the strip to the edge
  near(s.outside, 2 + apexSetback(T, b.radius, 90), 1e-9, 'outside');   // ... and to the outside corner, as drawn
  near(s.bgY, 2 + baOf(90) / 2, 1e-6, 'bgY');                 // = the reach from the bend line (centre of the strip)
  near(s.bgY, b.flangeFrom, 1e-9, 'bgY is the model reach');
  assert.equal(s.bgZ, 0);
  near(s.tons, tonsPerFoot(T, 0.5, 'mild') * 4 / 12, 1e-12, 'tons');
  assert.equal(s.text, '90° up · flange 2-1/16" · back gauge 2-1/16"');      // 2 + 2 x 0.036 = 2.072: to the 1/16
});

test('the same L bent the other way round gauges the shorter side, now the far one', () => {
  const { plan: p } = plan(lFlat(4));                         // 4 in base, 1.96 in flange
  assert.equal(p.steps[0].gaugeSide, 'to');
  near(p.steps[0].flange, 6 - 4 - baOf(90), 1e-6);
  near(p.steps[0].bgY, 6 - 4 - baOf(90) + baOf(90) / 2, 1e-6);
});

test('a U plans two steps, the shorter flange first, and the part does not turn end for end between them', () => {
  const { plan: p } = plan(uFlat(2, 3, 4, 12));
  assert.deepEqual(p.steps.map((s) => s.bend), [0, 1]);
  assert.deepEqual(p.steps.map((s) => s.kind), ['bend', 'bend']);
  assert.deepEqual(p.steps.map((s) => s.gaugeSide), ['to', 'from']);   // 2 in flange; then the 3 in base with the first flange standing
  near(p.steps[0].flange, 2, 1e-6); near(p.steps[1].flange, 3, 1e-6);   // read from the folded mesh: float32
  assert.deepEqual(p.steps.map((s) => s.endForEnd), [false, false]);
  assert.deepEqual(p.steps.map((s) => s.flip), [false, false]);
  const r = plan(uFlat(4, 3, 2, 12)).plan;                    // the short flange is now bend 1
  assert.deepEqual(r.steps.map((s) => s.bend), [1, 0]);
  const t = plan(uFlat(4, 6, 4, 12)).plan;                    // equal flanges: the part is turned end for end for the second
  assert.deepEqual(t.steps.map((s) => s.bend), [1, 0]);
  assert.deepEqual(t.steps.map((s) => s.endForEnd), [false, true]);
});

test('the outer bends of a hat section (the lips) come before the bends next to the base', () => {
  const ba = baOf(90), p0 = 1, p1 = p0 + ba + 2, p2 = p1 + ba + 4, p3 = p2 + ba + 2;
  const flat = { outer: rect(0, 0, p3 + ba + 1, 12), holes: [], T, stationary: [p1 + ba + 2, 6],
    bends: [vBend(p0, 0, 12, { up: false }), vBend(p1, 0, 12), vBend(p2, 0, 12), vBend(p3, 0, 12, { up: false })] };
  const { model, plan: p } = plan(flat);
  assert.deepEqual([...model.bends.map((b) => b.depth)], [2, 1, 1, 2]);
  assert.deepEqual(p.steps.slice(0, 2).map((s) => s.bend).sort(), [0, 3]);
  assert.deepEqual(p.steps.slice(2).map((s) => s.bend).sort(), [1, 2]);
  assert.equal(p.steps.length, 4);
});

test('a hem is two steps: pre-bend to 150 degrees, then flatten', () => {
  const { plan: p } = plan(lFlat(2, { angle: 180 }));
  assert.deepEqual(p.steps.map((s) => [s.bend, s.kind, s.angle]), [[0, 'hem-pre', 150], [0, 'hem-flat', 180]]);
  assert.match(p.steps[0].text, /^150° up · pre-bend 30° · flange 2-1\/16" · back gauge /);
  assert.match(p.steps[1].text, /^180° up · flatten · flange 2-1\/16" · back gauge /);
  assert.equal(p.steps[1].flip, false);
  near(p.steps[0].tons, p.steps[1].tons, 1e-12);
  assert.equal(timeline(p).starts.length, 2);
});

test('a down bend turns the part over; an up bend after it turns it back', () => {
  const down = plan(lFlat(2, { up: false })).plan;
  assert.equal(down.steps[0].flip, true);
  assert.match(down.steps[0].text, /^90° down · /);
  const m = prepareFold(lFlat(2, { up: false })), st = stateAt(down, m, 1.5);          // approach: the part is placed
  const at = (z) => apply(st.pose, foldPoint(m, st.angles, [1, 1, z]))[2];
  near(at(0), DIE_TOP, 1e-9, 'the A side, now underneath, on the die top');
  near(at(-T), DIE_TOP + T, 1e-9, 'the B side, the inside of the bend, faces the punch');
  const ba = baOf(90), z = { outer: rect(0, 0, 1.5 + ba + 3 + ba + 10, 12), holes: [], T, stationary: [1.5 + ba + 1.5, 6],
    bends: [vBend(1.5, 0, 12, { up: false }), vBend(1.5 + ba + 3, 0, 12)] };
  const p = plan(z).plan;
  assert.deepEqual(p.steps.map((s) => s.bend), [0, 1]);
  assert.deepEqual(p.steps.map((s) => s.flip), [true, true]);   // as cut -> over for the down bend -> back for the up bend
});

test('a plain L passes every check: one ok row each, in the order the panel lists them', () => {
  const { plan: p } = plan(lFlat());
  assert.deepEqual(p.checks.map((c) => [c.id, c.sev]),
    [['length', 'ok'], ['tons', 'ok'], ['flange', 'ok'], ['ram', 'ok'], ['die', 'ok'], ['fingers', 'ok']]);
  for (const c of p.checks) {
    assert.deepEqual(Object.keys(c), ['id', 'sev', 'text', 'step', 'at']);
    assert.equal(c.step, null); assert.equal(c.at, null); assert.ok(c.text.length > 8 && !c.text.includes('\n'));
  }
  assert.equal(rows(p, 'ram')[0].text, 'The flange clears the ram and the punch');
  near(p.pieceLength, 4, 1e-6, 'pieceLength'); assert.equal(p.dieV, 0.5);
  assert.deepEqual(Object.keys(p).slice(0, 5), ['steps', 'checks', 'pieceLength', 'dieV', 'tonsNeeded']);
  assert.doesNotThrow(() => JSON.stringify(p));                       // plain data (the brake model rides along unseen)
});

test('tons: the longest bend at tons per foot, ok under 80 % of the rating, warn over it, error over 100 %', () => {
  const ton = tonsPerFoot(T, 0.5, 'mild') * 4 / 12;
  const a = plan(lFlat()).plan;
  near(a.tonsNeeded, ton, 1e-12, 'tonsNeeded');
  const sev = (rating) => rows(plan(lFlat(), { tons: rating }).plan, 'tons')[0].sev;
  assert.equal(sev(ton / 0.79), 'ok');
  assert.equal(sev(ton / 0.81), 'warn');
  assert.equal(sev(ton / 0.99), 'warn');
  assert.equal(sev(ton / 1.01), 'error');
  assert.match(rows(plan(lFlat(), { tons: ton / 1.01 }).plan, 'tons')[0].text, /needs 0\.5 tons but the brake is rated 0\.5 tons/);
  const stainless = plan(lFlat(), { material: 'Stainless 304' }).plan;
  near(stainless.tonsNeeded, tonsPerFoot(T, 0.5, 'stainless') * 4 / 12, 1e-12);
  near(stainless.tonsNeeded / a.tonsNeeded, 1.5, 1e-9, 'stainless takes 1.5 x');
  const u = plan(uFlat(4, 6, 4, 12)).plan;                            // 12 in bends: three times the L
  near(u.tonsNeeded, tonsPerFoot(T, 0.5, 'mild') * 12 / 12, 1e-12);
  u.steps.forEach((s) => near(s.tons, u.tonsNeeded, 1e-12));
  assert.equal(plan(lFlat(), { dieV: 0.25 }).plan.dieV, 0.25);        // a narrower die: more tons
  near(plan(lFlat(), { dieV: 0.25 }).plan.tonsNeeded, 2 * ton, 1e-12);
});

test('length: a 200 in part does not fit the 144 in brake; 140 in does; a short brake says so', () => {
  const long = plan(lFlat(2, {}, 200)).plan, row = rows(long, 'length')[0];
  assert.equal(row.sev, 'error');
  assert.match(row.text, /^The 200" part is longer than the 144" brake/);
  near(long.pieceLength, 200, 1e-6);
  assert.equal(rows(plan(lFlat(2, {}, 140)).plan, 'length')[0].sev, 'ok');
  const small = buildMachine('brake', { length: 48 }), model = prepareFold(lFlat(2, {}, 60));
  const p = planBends(model, { brake: small, T, material: 'Galvanized', dieV: 0.5, tons: 120 });
  assert.equal(rows(p, 'length')[0].sev, 'error');
  assert.match(rows(p, 'length')[0].text, /60" part is longer than the 48" brake/);
  small.dispose();
});

test('flange: under half the die opening errors, under 0.7 of it warns, and the gauge goes to the other side', () => {
  const lim = bendLimits({ T, R, angle: 90, V: 0.5 }), set = apexSetback(T, R, 90);
  assert.ok(lim.flangeError < 0.26 && lim.flangeWarn > 0.34);
  const err = plan(lFlat(0.1)).plan, warn = plan(lFlat(0.2)).plan, good = plan(lFlat(0.5)).plan;
  assert.ok(0.1 + set < lim.flangeError && 0.2 + set > lim.flangeError && 0.2 + set < lim.flangeWarn);
  assert.deepEqual([rows(err, 'flange')[0].sev, rows(warn, 'flange')[0].sev, rows(good, 'flange')[0].sev], ['error', 'warn', 'ok']);
  assert.match(rows(err, 'flange')[0].text, /^Step 1: the 3\/16" flange is under the 1\/4" the 1\/2" die needs/);
  assert.equal(rows(err, 'flange')[0].step, 0);
  assert.equal(err.steps[0].gaugeSide, 'to');                          // too short to gauge: the long side takes the back gauge
  assert.equal(warn.steps[0].gaugeSide, 'from');                       // short but gaugeable: still the shorter side
  const wide = plan(lFlat(1), { dieV: 2 }).plan;                       // a 2 in die wants 1.4 in
  assert.equal(rows(wide, 'flange')[0].sev, 'warn');
  assert.equal(rows(plan(lFlat(1), { dieV: 4 }).plan, 'flange')[0].sev, 'error');
});

// Play a plan frame by frame and count the frames (per phase) where the part touches the machine
function touches(p, model, { step = null } = {}) {
  const out = { total: 0, byPhase: {}, parts: new Set() };
  for (let t = 0; t < timeline(p).duration; t += 0.05) {
    const st = stateAt(p, model, t, { hits: true });
    if (step !== null && st.step !== step) continue;
    if (!st.hits.length) continue;
    out.total++; out.byPhase[st.phase] = (out.byPhase[st.phase] || 0) + 1;
    st.hits.forEach((h) => out.parts.add(h.part));
  }
  return out;
}

test('a deep U (10 in flanges on a 3 in base): the first flange swings into the ram when the second is bent', () => {
  const { model, plan: p } = plan(uFlat(10, 3, 10, 12));
  const r = rows(p, 'ram');
  assert.equal(r.length, 1);
  assert.equal(r[0].sev, 'error'); assert.equal(r[0].step, 1);
  assert.match(r[0].text, /^Step 2: the 10" flange hits the ram at \d+(\.\d)?° — bend it earlier or use a gooseneck punch$/);
  assert.ok(Math.abs(r[0].at[1]) <= 3 && r[0].at[2] - DIE_TOP > 9 && r[0].at[2] - DIE_TOP < 13, `hit point ${r[0].at}`);
  for (const id of ['length', 'tons', 'flange', 'die', 'fingers']) assert.equal(rows(p, id)[0].sev, 'ok', id);
  assert.equal(touches(p, model, { step: 0 }).total, 0);                // the first step is clean
  const second = touches(p, model, { step: 1 });
  assert.deepEqual([...second.parts].sort(), ['punch', 'ram']);         // the ram first, then the punch blade; nothing else
  assert.deepEqual(Object.keys(second.byPhase).sort(), ['bend', 'return']);   // while the bend closes and the ram comes up
  assert.ok(second.byPhase.bend > 5);
});

test('a 6 in flange on a 3 in base swings into the punch blade; 4 in on 6 in and 2 in on 3 in do not', () => {
  const six = plan(uFlat(6, 3, 6, 12)).plan;
  assert.match(rows(six, 'ram')[0].text, /^Step 2: the 6" flange hits the punch at \d+(\.\d)?° — bend it earlier or use a sectional or gooseneck punch$/);
  assert.equal(rows(plan(uFlat(4, 6, 4, 12)).plan, 'ram')[0].sev, 'ok');
  assert.equal(rows(plan(uFlat(2, 3, 10, 12)).plan, 'ram')[0].sev, 'ok');
});

test('a plain L, a long L and a few U channels never touch the machine, played back frame by frame', () => {
  for (const flat of [lFlat(), lFlat(2, {}, 100), lFlat(2, { up: false }, 100), uFlat(4, 6, 4, 12), uFlat(2, 3, 10, 12), uFlat(4, 6, 4, 80)]) {
    const { model, plan: p } = plan(flat);
    assert.ok(p.checks.every((c) => c.sev === 'ok'), JSON.stringify(p.checks.filter((c) => c.sev !== 'ok')));
    assert.equal(touches(p, model).total, 0);
  }
});

test('fingers: a short down flange on the gauge side swings back into the back gauge fingers', () => {
  const ba = baOf(90), z = (len) => ({ outer: rect(0, 0, 1.5 + ba + 3 + ba + 10, len), holes: [], T, stationary: [1.5 + ba + 1.5, len / 2],
    bends: [vBend(1.5, 0, len, { up: false }), vBend(1.5 + ba + 3, 0, len)] });
  const { model, plan: p } = plan(z(80));
  const f = rows(p, 'fingers');
  assert.equal(f.length, 1); assert.equal(f[0].sev, 'error'); assert.equal(f[0].step, 1);
  assert.match(f[0].text, /^Step 2: the 1-1\/2" flange hits the back gauge fingers at \d+(\.\d)?° — raise them or bend it last$/);
  near(Math.abs(f[0].at[0]), 36, 3, 'the hit is at a finger (x = +-36)');
  assert.deepEqual([...touches(p, model).parts], ['fingers']);
  assert.equal(rows(plan(z(12)).plan, 'fingers')[0].sev, 'ok');         // a 12 in part never reaches the fingers
});

test('die: a flange hanging 6 in below the sheet beside the die hits the die holder', () => {
  const ba = baOf(90), flat = { outer: rect(0, 0, 6 + ba + 2 + ba + 6, 12), holes: [], T, stationary: [6 + ba + 1, 6],
    bends: [vBend(6, 0, 12, { up: false }), vBend(6 + ba + 2, 0, 12)] };
  const { model, plan: p } = plan(flat);
  const d = rows(p, 'die');
  assert.equal(d.length, 1); assert.equal(d[0].sev, 'error'); assert.equal(d[0].step, 1);
  assert.match(d[0].text, /^Step 2: the 6" flange hits the die at 0° — bend it later or use a deeper die$/);
  assert.ok(d[0].at[2] < DIE_TOP - 4 && d[0].at[2] > DIE_TOP - 8, `below the die top: ${d[0].at}`);
  assert.deepEqual([...touches(p, model).parts], ['die']);
});

const PER_STEP = 0.6 + 0.6 + 0.5 + 1.4 + 0.5 + 0.4;           // gauge, place, approach, bend, return, remove

test('the timeline is the sum of the step phases, and t = 0 is the gauge phase of step 0', () => {
  const { model, plan: p } = plan(uFlat(2, 3, 4, 12));
  const tl = timeline(p);
  near(tl.duration, 2 * PER_STEP, 1e-12, 'duration');
  assert.equal(tl.starts.length, 2); near(tl.starts[0], 0, 0); near(tl.starts[1], PER_STEP, 1e-12, 'second start');
  const one = timeline(plan(lFlat()).plan);
  assert.equal(one.starts.length, 1); near(one.duration, PER_STEP, 1e-12);
  const hem = timeline(plan(lFlat(2, { angle: 180 })).plan);
  assert.equal(hem.starts.length, 2); near(hem.duration, 2 * PER_STEP, 1e-12);       // a hem is two steps
  const st = stateAt(p, model, 0);
  assert.equal(st.step, 0); assert.equal(st.phase, 'gauge');
  assert.deepEqual(st.angles, [0, 0]);
  assert.equal(st.ram, 6); assert.equal(st.bgY, 6); assert.equal(st.bgZ, 0);       // the brake as it stands, open
  assert.equal(st.pose.length, 16); assert.ok(st.pose.every(Number.isFinite));
  assert.equal('hits' in st, false);                                                // only when asked
  assert.deepEqual(Object.keys(st), ['step', 'phase', 'angles', 'ram', 'bgY', 'bgZ', 'pose']);
});

test('the phases follow each other at 0.6, 0.6, 0.5, 1.4, 0.5 and 0.4 seconds, then done', () => {
  const { model, plan: p } = plan(uFlat(2, 3, 4, 12));
  const at = (t) => { const s = stateAt(p, model, t); return `${s.step}:${s.phase}`; };
  const marks = [[0, 'gauge'], [0.59, 'gauge'], [0.61, 'place'], [1.19, 'place'], [1.21, 'approach'], [1.69, 'approach'], [1.71, 'bend'],
    [3.09, 'bend'], [3.11, 'return'], [3.59, 'return'], [3.61, 'remove'], [3.99, 'remove']];
  for (const [t, phase] of marks) {
    assert.equal(at(t), `0:${phase}`, `t = ${t}`);
    assert.equal(at(t + PER_STEP), `1:${phase}`, `t = ${t + PER_STEP}`);
  }
  assert.equal(at(2 * PER_STEP), '1:done'); assert.equal(at(100), '1:done'); assert.equal(at(-5), '0:gauge');
});

test('the back gauge moves during the gauge phase and then stays at the step setting', () => {
  const { model, plan: p } = plan(uFlat(2, 3, 4, 12));
  const [a, b] = p.steps;
  near(stateAt(p, model, 0.3).bgY, (6 + a.bgY) / 2, 1e-9, 'half way (smoothly) to step 1');
  for (const t of [0.6, 1.5, 3.0, 3.9]) assert.equal(stateAt(p, model, t).bgY, a.bgY);
  near(stateAt(p, model, PER_STEP + 0.3).bgY, (a.bgY + b.bgY) / 2, 1e-9, 'half way from step 1 to step 2');
  for (const t of [PER_STEP + 0.6, PER_STEP + 3.0, 2 * PER_STEP + 1]) assert.equal(stateAt(p, model, t).bgY, b.bgY);
  assert.ok(p.steps.every((s) => stateAt(p, model, 0.7).bgZ === s.bgZ));
});

// The brake moved to a state of the animation (a brake of its own: set() moves the parts)
function setBrake(b, st) { b.set({ ram: st.ram, bgY: st.bgY, bgZ: st.bgZ }); b.group.updateMatrixWorld(true); }

test('the strip middle stays under the punch tip through the whole stroke, the inside of the bend facing up', () => {
  const b2 = buildMachine('brake'), model = prepareFold(lFlat());
  const p = planBends(model, { brake: b2, T, material: 'Galvanized', dieV: 0.5, tons: 120 });
  const tip = new THREE.Vector3();
  for (let t = 1.7; t <= 3.5; t += 0.1) {                      // from the touch to the end of the return
    const st = stateAt(p, model, t);
    setBrake(b2, st);
    b2.parts.punchTip.getWorldPosition(tip);
    const f = bendFrame(model, st.angles, 0), o = apply(st.pose, f.o);
    if (t <= 3.1) nearPt(o, tip.toArray(), 1e-3, `strip middle at t = ${t}`);
    nearPt(o.slice(0, 2), [0, 0], 1e-9, 'on the die axis, in the middle of the brake');
    const dir = (v) => apply(st.pose, f.o.map((c, i) => c + v[i])).map((c, i) => c - o[i]);
    nearPt(dir(f.z), [0, 0, 1], 1e-9, 'the inside faces up');
    const [c0, c1, c2] = [[0, 1, 2], [4, 5, 6], [8, 9, 10]].map((c) => c.map((i) => st.pose[i]));      // the pose is a turn, not a mirror
    near(c0[0] * (c1[1] * c2[2] - c1[2] * c2[1]) - c1[0] * (c0[1] * c2[2] - c0[2] * c2[1]) + c2[0] * (c0[1] * c1[2] - c0[2] * c1[1]), 1, 1e-9, 'det');
    near(Math.abs(dir(f.x)[0]), 1, 1e-9, 'the bend runs along x'); near(dir(f.x)[1], 0, 1e-9); near(dir(f.x)[2], 0, 1e-9);
  }
  b2.dispose();
});

test('before the stroke the sheet lies on the die top, the bend on the die axis, the gauge edge on the fingers', () => {
  const b2 = buildMachine('brake'), model = prepareFold(lFlat());
  const p = planBends(model, { brake: b2, T, material: 'Galvanized', dieV: 0.5, tons: 120 });
  const st = stateAt(p, model, 1.5);
  assert.equal(st.phase, 'approach');
  const at = (x, y, z) => apply(st.pose, foldPoint(model, st.angles, [x, y, z]));
  for (const [x, y] of [[0, 0], [6, 4], [1, 3], [5, 1], [2.04, 2]]) {
    near(at(x, y, -T)[2], DIE_TOP, 1e-9, 'B side on the die top');
    near(at(x, y, 0)[2], DIE_TOP + T, 1e-9, 'A side');
  }
  const c = 2 + baOf(90) / 2, ends = [at(c, 0, -T), at(c, 4, -T)].sort((a, b) => a[0] - b[0]);
  nearPt(ends[0], [-2, 0, DIE_TOP], 1e-9, 'bend line, one end'); nearPt(ends[1], [2, 0, DIE_TOP], 1e-9, 'bend line, other end');
  near(at(0, 1, -T)[1], p.steps[0].bgY, 1e-9, 'the gauge edge sits at the gauge setting');
  near(at(6, 1, -T)[1], -(6 - c), 1e-9, 'the other flange lies toward the operator');
  setBrake(b2, st);
  const face = new THREE.Box3().setFromObject(b2.parts.fingers.children[0]).min.y;
  near(face, at(0, 1, -T)[1], 1e-6, 'finger face against the edge');
  b2.dispose();
});

test('the legs ride the die shoulders: their outside lines pass through the V edges at every angle of the stroke', () => {
  const line = (A, B, y) => A[2] + (B[2] - A[2]) * (y - A[1]) / (B[1] - A[1]);
  for (const flat of [lFlat(), lFlat(2, { angle: 120 }), lFlat(2, { angle: 180 })]) {
    const { model, plan: p } = plan(flat);
    const tl = timeline(p);
    for (let i = 0; i < p.steps.length; i++) {
      for (const dt of [1.9, 2.3, 2.7, 3.05]) {
        const st = stateAt(p, model, tl.starts[i] + dt);
        assert.equal(st.phase, 'bend');
        if (st.angles[0] > 150) continue;                       // flattening a hem: the strip is held where the pre-bend left it
        const at = (x, y) => apply(st.pose, foldPoint(model, st.angles, [x, y, -T]));
        near(line(at(0.5, 2), at(1.5, 2), 0.25), DIE_TOP, 1e-9, `from leg at ${st.angles[0]}`);   // the gauge side is toward +y
        near(line(at(3, 2), at(5, 2), -0.25), DIE_TOP, 1e-9, `to leg at ${st.angles[0]}`);
      }
    }
  }
});

test('the ram comes down to touch the sheet, follows the bend into the V and goes back up to open', () => {
  const { model, plan: p } = plan(lFlat());
  near(stateAt(p, model, 1.2).ram, 6, 1e-12, 'open');
  near(stateAt(p, model, 1.7 - 1e-9).ram, T, 1e-6, 'touching the inside of the flat sheet');
  let last = Infinity;
  for (let t = 1.7; t <= 3.1; t += 0.05) { const r = stateAt(p, model, t).ram; assert.ok(r <= last + 1e-12); last = r; }
  const ba = baOf(90), rin = ba / (Math.PI / 2) - K * T, th = Math.PI / 4;
  near(stateAt(p, model, 3.1).ram, (rin * (1 - Math.cos(th)) + T - 0.25 * Math.sin(th)) / Math.cos(th), 1e-9, 'depth at 90');
  assert.ok(stateAt(p, model, 3.1).ram < 0);                               // the tip is below the die top, in the V
  assert.ok(stateAt(p, model, 3.35).ram > stateAt(p, model, 3.1).ram && stateAt(p, model, 3.35).ram < 6);
  near(stateAt(p, model, 3.6).ram, 6, 1e-12, 'open again');
});

test('the angle runs from 0 to the target during the bend phase, the other bends keep theirs', () => {
  const { model, plan: p } = plan(uFlat(2, 3, 4, 12));
  for (const [t, want] of [[0, [0, 0]], [1.69, [0, 0]], [2.4, [45, 0]], [3.1, [90, 0]], [3.8, [90, 0]]]) {
    stateAt(p, model, t).angles.forEach((a, i) => near(a, want[i], 1e-9, `t = ${t} bend ${i}`));
  }
  for (const [t, want] of [[PER_STEP + 0.1, [90, 0]], [PER_STEP + 2.4, [90, 45]], [PER_STEP + 3.1, [90, 90]], [3 * PER_STEP, [90, 90]]]) {
    stateAt(p, model, t).angles.forEach((a, i) => near(a, want[i], 1e-9, `t = ${t} bend ${i}`));
  }
  const hem = plan(lFlat(2, { angle: 180 }));
  near(stateAt(hem.plan, hem.model, PER_STEP + 1.7).angles[0], 150, 1e-9, 'the flatten starts from the pre-bend');
  near(stateAt(hem.plan, hem.model, PER_STEP + 3.1).angles[0], 180, 1e-9, 'and ends flat');
});

test('every step puts the gauge side toward the back gauge (+y) and the other side toward the operator', () => {
  const ba = baOf(90), z = { outer: rect(0, 0, 1.5 + ba + 3 + ba + 10, 12), holes: [], T, stationary: [1.5 + ba + 1.5, 6],
    bends: [vBend(1.5, 0, 12, { up: false }), vBend(1.5 + ba + 3, 0, 12)] };
  for (const flat of [lFlat(), lFlat(4), uFlat(4, 6, 4, 12), uFlat(2, 3, 10, 12), z, lipPan()]) {
    const { model, plan: p } = plan(flat);
    p.steps.forEach((s, i) => {
      const st = stateAt(p, model, timeline(p).starts[i] + 1.5);
      assert.equal(st.phase, 'approach');
      const f = bendFrame(model, st.angles, s.bend), o = apply(st.pose, f.o);
      const along = apply(st.pose, f.o.map((c, n) => c + f.toDir * f.y[n])).map((c, n) => c - o[n]);   // toward the 'to' side
      near(Math.abs(along[1]), 1, 1e-9, 'the sides lie along y');
      assert.equal(Math.sign(along[1]), s.gaugeSide === 'to' ? 1 : -1, `step ${i + 1} gauge side`);
    });
  }
});

test('the part moves continuously: no jump across a phase boundary or from one step to the next', () => {
  const { model, plan: p } = plan(uFlat(4, 6, 4, 12));
  const here = (t) => apply(stateAt(p, model, t).pose, [7, 6, -T]);         // a point of the base (the stationary panel)
  const bounds = [];
  for (let i = 0; i < 2; i++) for (const m of [0, 0.6, 1.2, 1.7, 3.1, 3.6]) bounds.push(i * PER_STEP + m);
  bounds.push(2 * PER_STEP - 1e-9);
  for (const t of bounds.slice(1)) nearPt(here(t - 1e-7), here(t + 1e-7), 1e-3, `boundary at t = ${t}`);
  nearPt(here(PER_STEP - 1e-7), here(PER_STEP + 1e-7), 1e-3, 'step boundary');
  let worst = 0, prev = here(0);
  for (let t = 0.01; t <= 2 * PER_STEP; t += 0.01) {
    const q = here(t);
    worst = Math.max(worst, Math.hypot(q[0] - prev[0], q[1] - prev[1], q[2] - prev[2]));
    prev = q;
  }
  assert.ok(worst < 1, `the part jumps ${worst} in 10 ms`);       // the quickest move (turning in) runs about half an inch per 10 ms
});

test('the part is lifted 6 in at the middle of the move in, and taken out toward the operator at the end', () => {
  const { model, plan: p } = plan(lFlat());
  const o = (t) => { const st = stateAt(p, model, t); return apply(st.pose, bendFrame(model, st.angles, 0).o); };
  assert.ok(o(0.9)[2] - (DIE_TOP + T) >= 6 - 1e-9, `lift ${o(0.9)[2]}`);          // the middle of the place phase
  assert.ok(o(0.9)[1] < 0 && o(0.9)[1] > -10);                                       // on its way in from the operator side
  nearPt(o(1.2), [0, 0, DIE_TOP + T], 1e-9, 'placed');
  assert.ok(o(10)[1] <= -10 + 1e-9 && o(10)[2] > DIE_TOP);                          // out and up, toward the operator
  const done = stateAt(p, model, 10);
  assert.equal(done.phase, 'done'); assert.equal(done.step, 0); assert.deepEqual(done.angles, [90]); assert.equal(done.ram, 6);
});

test('the second step of a U puts its own bend on the die axis with the first flange standing', () => {
  const { model, plan: p } = plan(uFlat(2, 3, 4, 12));
  const st = stateAt(p, model, PER_STEP + 1.5);
  assert.deepEqual([st.step, st.phase, st.angles], [1, 'approach', [90, 0]]);
  const f = bendFrame(model, st.angles, 1);
  nearPt(apply(st.pose, f.o), [0, 0, DIE_TOP + T], 1e-9);
  const flange = apply(st.pose, foldPoint(model, st.angles, [0, 6, 0]));                 // the far edge of the first flange
  assert.ok(flange[2] > DIE_TOP + 1.9 && flange[2] < DIE_TOP + 2.2, `the 2 in flange stands up: z = ${flange[2]}`);
  assert.ok(flange[1] > 3 && flange[1] < 3.3, `on the gauge side: y = ${flange[1]}`);
  near(p.steps[1].bgY, flange[1] + 0, 0.2);                                                // ... and against the gauge
});

test('planning and playing leave the brake model as it was', () => {
  const b2 = buildMachine('brake'), before = JSON.stringify(b2.state), ramZ = b2.parts.ram.position.z, bgY = b2.parts.backgauge.position.y;
  const model = prepareFold(uFlat(10, 3, 10, 12));
  const p = planBends(model, { brake: b2, T, material: 'Galvanized', dieV: 0.5, tons: 120 });
  for (let t = 0; t < 8; t += 0.4) stateAt(p, model, t, { hits: true });
  assert.equal(JSON.stringify(b2.state), before);
  assert.equal(b2.parts.ram.position.z, ramZ); assert.equal(b2.parts.backgauge.position.y, bgY);
  b2.dispose();
});

test('a part with no bends plans nothing; with no brake given the default brake is used', () => {
  const model = prepareFold({ outer: rect(0, 0, 6, 4), holes: [], T, bends: [] });
  const p = planBends(model, { T, material: 'Galvanized' });
  assert.deepEqual([p.steps, p.checks, p.tonsNeeded], [[], [], 0]);
  assert.deepEqual(timeline(p), { duration: 0, starts: [] });
  const st = stateAt(p, model, 3, { hits: true });
  assert.deepEqual([st.step, st.phase, st.angles, st.hits], [0, 'done', [], []]);
  const L = prepareFold(lFlat()), q = planBends(L, { T, material: 'Galvanized' });       // no brake, no die, no rating given
  assert.equal(q.steps.length, 1); assert.equal(q.dieV, 0.5);
  assert.equal(rows(q, 'tons')[0].sev, 'ok');
});

test('an 8-bend part (a pan with lips) plans in well under a second, every bend once, with the machine hits named', () => {
  const model = prepareFold(lipPan());
  const t0 = performance.now();
  const p = planBends(model, { brake, T, material: 'Galvanized', dieV: 0.5, tons: 120 });
  const ms = performance.now() - t0;
  assert.ok(ms < 1500, `${ms} ms`);
  assert.deepEqual(p.steps.map((s) => s.bend).sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(p.steps.length, 8); near(timeline(p).duration, 8 * PER_STEP, 1e-9);
  // the flanges bent after the first ones meet them standing: a full-length punch does not clear them
  assert.ok(rows(p, 'ram').some((c) => c.sev === 'error' && /^Step \d: the .* flange hits the (punch|ram) at /.test(c.text)));
  assert.ok(rows(p, 'length')[0].sev === 'ok' && rows(p, 'flange')[0].sev === 'ok' && rows(p, 'tons')[0].sev === 'ok');
  for (let t = 0; t < timeline(p).duration; t += 0.37) assert.ok(stateAt(p, model, t, { hits: true }).pose.every(Number.isFinite));
});

test('when the first order hits something the planner tries the bend at other places and keeps the order that hits nothing', () => {
  // 1 in flange (down) | 4 in panel (down) | 3 in base | 3 in flange (up): the rule order is bend 0, 1, 2; it ends turning the
  // part over for the up bend with the 4 in panel hanging into the die holder. Bending the up flange before the second down
  // bend leaves nothing hanging that far
  const ba = baOf(90), x0 = 1, x1 = x0 + ba + 4, x2 = x1 + ba + 3;
  const flat = { outer: rect(0, 0, x2 + ba + 3, 12), holes: [], T, stationary: [x1 + ba + 1.5, 6],
    bends: [vBend(x0, 0, 12, { up: false }), vBend(x1, 0, 12, { up: false }), vBend(x2, 0, 12)] };
  const { model, plan: p } = plan(flat);
  assert.deepEqual(model.bends.map((b) => b.depth), [2, 1, 1]);
  assert.deepEqual(p.steps.map((s) => s.bend), [0, 2, 1]);
  assert.ok(p.checks.every((c) => c.sev === 'ok'), JSON.stringify(p.checks.filter((c) => c.sev !== 'ok')));
  assert.equal(touches(p, model).total, 0);
});

test('the plan does not depend on the clock: the search is limited by the work done, not by the time', () => {
  const lip = () => { const { plan: p } = plan(lipPan()); return JSON.stringify([p.steps, p.checks]); };
  const calm = lip(), was = Object.getOwnPropertyDescriptor(performance, 'now');
  const clock = (fn) => { performance.now = fn; try { return lip(); } finally { if (was) Object.defineProperty(performance, 'now', was); else delete performance.now; } };
  let t = 0;
  assert.equal(clock(() => (t += 1000)), calm);                // a computer so busy that every reading is a second later
  assert.equal(clock(() => 0), calm);                          // and a clock that stands still
});
