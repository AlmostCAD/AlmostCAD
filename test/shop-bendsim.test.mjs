// Tests for src/shop/sims/bend.js (the BEND SEQUENCE simulation's parts that are numbers: the sample part, the sectional
// punch, the plan on the brake, the words, the cross-section) and src/shop/section.js (cutting meshes with a plane).
// Numbers, not "no throw": inches, degrees, tons, segment counts, where a flange hits.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { prepareFold, foldMesh } from '../src/shop/fold.js';
import { buildMachine } from '../src/shop/models.js';
import { planBends, stateAt, timeline } from '../src/shop/brake.js';
import { bendOnLine } from '../src/shop/pieces.js';
import {
  BendSim, SAMPLE, samplePart, legsOf, foldInput, bendCount, setPunch, punchLength, planOnBrake, inchText, degText,
  bendSteps, bendOfStep, turnWords, bendWords, phaseWords, checkList, sliceBrake, sectionOfPart, profileBounds, fitView,
  unionBox, gaugeOf,
} from '../src/shop/sims/bend.js';
import {
  planeAt, slicePositions, sliceGeometry, chainSegments, boundsOf, distance, shifted, pick,
} from '../src/shop/section.js';

const T = 0.0396, K = 0.44, V = 0.3168;                       // 20 ga galvanized; the 8 x T die the shop estimates
const rad = (d) => d * Math.PI / 180;
const strip = (deg, r) => rad(deg) * (r + K * T);              // a bend's allowance = its strip's width in the flat
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const nearAll = (a, b, tol, what = '') => { assert.equal(a.length, b.length, `${what} length`); a.forEach((v, i) => near(v, b[i], tol, `${what}[${i}]`)); };

// a box blank: w x d floor, four flanges h high, the corners cut square (the way the kernel unfolds a box)
function boxBlank({ h = 1.5, w = 10, d = 6 } = {}) {
  const ba = strip(90, T), e = ba + h;
  const vb = (x0, y0, y1, swap) => bendOnLine(swap ? [x0 + ba / 2, y1, x0 + ba / 2, y0] : [x0 + ba / 2, y0, x0 + ba / 2, y1], { T });
  const hb = (y0, x0, x1, swap) => bendOnLine(swap ? [x1, y0 + ba / 2, x0, y0 + ba / 2] : [x0, y0 + ba / 2, x1, y0 + ba / 2], { T });
  return {
    name: 'Box', metal: '20 ga galvanized', material: 'Galvanized', gauge: '20',
    outer: [[0, -e], [w, -e], [w, 0], [w + e, 0], [w + e, d], [w, d], [w, d + e], [0, d + e], [0, d], [-e, d], [-e, 0], [0, 0]],
    holes: [], T, W: w + 2 * e, H: d + 2 * e, stationary: [w / 2, d / 2],
    bends: [vb(-ba, 0, d, true), vb(w, 0, d), hb(-ba, 0, w, true), hb(d, 0, w)],
  };
}
// a channel: flange a, base, flange b (both up), `len` long along x
function channel({ len = 24, a = 12, base = 6, b = 12 } = {}) {
  const ba = strip(90, T), bends = [];
  let y = a;
  bends.push(bendOnLine([0, y + ba / 2, len, y + ba / 2], { T, R: T, K, angle: 90, up: true })); y += ba + base;
  bends.push(bendOnLine([0, y + ba / 2, len, y + ba / 2], { T, R: T, K, angle: 90, up: true })); y += ba + b;
  return { name: 'Channel', metal: '20 ga galvanized', material: 'Galvanized', gauge: '20', outer: [[0, 0], [len, 0], [len, y], [0, y]], holes: [], bends, T, W: len, H: y, stationary: [len / 2, a + ba + base / 2] };
}
// a blank folded and planned on a fresh brake with the die the sim sets for it
function planned(flat) {
  const model = prepareFold(foldInput(flat), { arcSteps: 8 }), brake = buildMachine('brake', { dieV: V });
  const r = planOnBrake(model, brake, { T: flat.T, material: 'Galvanized', dieV: V });
  return { flat, model, brake, ...r };
}

// ---------------------------------------------------------------- the sample part
test('the sample "Plenum side": 48 long, 20 ga galvanized, an 8 panel with 1-1/2 flanges, a hem and a return', () => {
  const p = samplePart();
  assert.deepEqual([p.name, p.metal, p.gauge, p.material], ['Plenum side', '20 ga galvanized', '20', 'Galvanized']);
  assert.equal(SAMPLE.length, 48);
  near(p.T, T, 1e-12, 'T'); near(p.K, K, 1e-12, 'K'); near(p.R, T, 1e-12, 'R');
  const bas = [strip(180, 0), strip(90, T), strip(90, T), strip(90, T)];
  near(bas[0], Math.PI * K * T, 1e-12, 'the hem has no radius');
  near(bas[1], 0.0895731, 1e-6, 'a 90 degree strip');
  // the strips run across the blank: hem tail 1/2, strip, flange 1-1/2, strip, panel 8, strip, flange 1-1/2, strip, return 1/2
  const starts = [0.5];
  for (const [k, leg] of [[0, 1.5], [1, 8], [2, 1.5]]) starts.push(starts[k] + bas[k] + leg);
  assert.equal(p.bends.length, 4);
  p.bends.forEach((b, k) => {
    assert.equal(b.angle, k ? 90 : 180);
    assert.equal(b.up, true);
    near(b.length, 48, 1e-12, `bend ${k} length`);
    near(b.ba, bas[k], 1e-12, `bend ${k} allowance`);
    nearAll(b.center.flat(), [0, starts[k] + bas[k] / 2, 48, starts[k] + bas[k] / 2], 1e-12, `bend ${k} centre line`);
  });
  near(p.bends[0].radius, 0, 1e-12); near(p.bends[1].radius, T, 1e-12);
  const H = starts[3] + bas[3] + 0.5;
  near(p.H, H, 1e-9, 'blank width'); near(p.H, 12.3235, 1e-4);
  assert.equal(p.W, 48);
  assert.deepEqual(p.outer, [[0, 0], [48, 0], [48, p.H], [0, p.H]]);
  assert.deepEqual(p.stationary, [24, 0.25]);                // the hem's tail stays on the die's table
  assert.deepEqual(p.holes, []);
});

test('legsOf: the flat leg on each side of a bend, to the next bend or the end of the blank', () => {
  const legs = legsOf(prepareFold(foldInput(samplePart()), { arcSteps: 8 }));
  const want = [[1.5, 0.5], [8, 1.5], [1.5, 8], [0.5, 1.5]];
  assert.equal(legs.length, 4);
  legs.forEach((l, k) => { near(l.to, want[k][0], 1e-5, `bend ${k} to`); near(l.from, want[k][1], 1e-5, `bend ${k} from`); });
  const box = boxBlank();
  const bl = legsOf(prepareFold(foldInput(box), { arcSteps: 8 }));
  assert.deepEqual(bl.map((l) => [Math.round(l.to * 1e4) / 1e4, Math.round(l.from * 1e4) / 1e4]), [[1.5, 10], [1.5, 10], [1.5, 6], [1.5, 6]]);
});

test('foldInput and bendCount: what fold.js takes, and which blanks the brake has work for', () => {
  const p = samplePart(), fi = foldInput(p);
  assert.deepEqual(fi.outer, p.outer); assert.deepEqual(fi.holes, []); assert.equal(fi.bends, p.bends);
  assert.equal(fi.T, T); assert.deepEqual(fi.stationary, [24, 0.25]);
  const bare = { outer: [[0, 0], [4, 0], [4, 2], [0, 2]], T: 0.04, bends: [] };
  assert.deepEqual(foldInput(bare).stationary, [1e9, 1e9]);             // fold.js takes its largest panel
  assert.equal(foldInput(bare, { kernel: true }).stationary, null);       // a kernel flat is laid out on its stationary face
  const holed = foldInput({ ...bare, holes: [{ circle: [2, 1, 0.5] }] });
  assert.equal(holed.holes[0].length, 48);
  nearAll(holed.holes[0][0], [2.5, 1], 1e-12, 'a hole is a 48-gon on the circle');
  assert.equal(bendCount(p), 4);
  assert.equal(bendCount({ bends: [{ angle: 0 }, { angle: 45 }, { angle: 90 }] }), 2);   // a flat strip (angle 0) is not a bend to make
  assert.equal(bendCount({}), 0); assert.equal(bendCount(null), 0);
});

// ---------------------------------------------------------------- the punch
test('setPunch / punchLength: a sectional punch is centred on the die, the full one comes back', () => {
  const brake = buildMachine('brake', { dieV: V }), P = brake.parts;
  assert.equal(punchLength(brake), null);
  const full = [P.punch.scale.x, P.punch.position.x, P.punchHolder.scale.x];
  assert.deepEqual(full, [1, -70, 1]);                                      // the 144 brake's punch: 140 long, from -70 to 70
  setPunch(brake, 6);
  near(P.punch.scale.x, 6 / 140, 1e-12, 'punch scale'); near(P.punch.position.x, -3, 1e-12, 'punch x');
  near(P.punchHolder.scale.x, 6 / 140, 1e-12, 'holder scale');
  assert.equal(punchLength(brake), 6);
  setPunch(brake, 9.5);
  assert.equal(punchLength(brake), 9.5); near(P.punch.position.x, -4.75, 1e-12);
  setPunch(brake, 400);                                                    // longer than the punch: the whole punch
  assert.equal(punchLength(brake), null); assert.equal(P.punch.scale.x, 1);
  setPunch(brake, 6); setPunch(brake, 0);                                    // nothing (or 0) puts it back
  assert.deepEqual([P.punch.scale.x, P.punch.position.x, P.punchHolder.scale.x, punchLength(brake)], [1, -70, 1, null]);
  setPunch(brake, 6); setPunch(brake, null);
  assert.equal(punchLength(brake), null);
});

// ---------------------------------------------------------------- the plan on the brake
test('planOnBrake: the sample on the 12 foot brake is four bends in five steps, the hem last, and nothing is hit', () => {
  const s = planned(samplePart()), plan = s.plan;
  assert.equal(s.punch, null);
  assert.equal(punchLength(s.brake), null);
  assert.deepEqual(plan.steps.map((x) => [x.kind, x.bend, x.angle]), [['bend', 3, 90], ['bend', 2, 90], ['bend', 1, 90], ['hem-pre', 0, 150], ['hem-flat', 0, 180]]);
  nearAll(plan.steps.map((x) => x.flange), [0.5, 1.5, 1.5, 0.5, 0.5], 1e-5, 'flange');
  nearAll(plan.steps.map((x) => x.bgY), [0.5448, 1.624, 2.0995, 0.5274, 0.171], 1e-4, 'back gauge');
  assert.deepEqual(plan.steps.map((x) => x.gaugeSide), ['to', 'to', 'from', 'from', 'from']);
  assert.deepEqual(plan.steps.map((x) => x.endForEnd), [false, false, true, false, false]);   // the third bend turns the part end for end
  assert.deepEqual(plan.steps.map((x) => x.flip), [false, false, false, false, false]);
  near(plan.pieceLength, 48, 1e-9, 'piece length');
  near(plan.tonsNeeded, 11.385, 0.01, 'tons');
  assert.equal(plan.dieV, V);
  assert.deepEqual(plan.checks.map((c) => [c.id, c.sev]), [['length', 'ok'], ['tons', 'ok'], ['flange', 'ok'], ['ram', 'ok'], ['die', 'ok'], ['fingers', 'ok']]);
  assert.equal(plan.checks[0].text, 'The 48" part fits the 144" brake and die');
  assert.equal(plan.checks[1].text, 'The 48" bend needs 11 tons of the 120-ton rating (9%)');
  const tl = timeline(plan);
  assert.deepEqual([tl.duration, tl.starts], [20, [0, 4, 8, 12, 16]]);
  // the plan's bends as the shop counts them: the hem's pre-bend and its flattening are one bend
  const groups = bendSteps(plan);
  assert.deepEqual(groups, [{ first: 0, last: 0, bend: 3, hem: false }, { first: 1, last: 1, bend: 2, hem: false }, { first: 2, last: 2, bend: 1, hem: false }, { first: 3, last: 4, bend: 0, hem: true }]);
  assert.deepEqual(bendOfStep(groups), [0, 1, 2, 3, 3]);
});

test('planOnBrake: a box gets a sectional punch as long as the bends its standing flanges stand at the ends of', () => {
  const model = prepareFold(foldInput(boxBlank()), { arcSteps: 8 }), brake = buildMachine('brake', { dieV: V });
  const full = planBends(model, { brake, T, material: 'Galvanized', dieV: V });         // the full 140 punch
  const errors = full.checks.filter((c) => c.sev === 'error');
  assert.deepEqual(errors.map((c) => [c.id, c.step]), [['ram', 2], ['ram', 3]]);        // the side walls stand at the ends of the 6 bends
  errors.forEach((c, i) => { near(Math.abs(c.at[0]), 3.0396, 1e-3, `hit ${i} at x`); assert.match(c.text, /hits the punch at 0° — bend it earlier or use a sectional or gooseneck punch/); });
  const r = planOnBrake(model, brake, { T, material: 'Galvanized', dieV: V });
  assert.equal(r.punch, 6);
  assert.equal(punchLength(brake), 6);                                                   // the plan's punch is the one left on the brake
  assert.ok(r.plan.checks.every((c) => c.sev === 'ok'));
  assert.deepEqual(r.plan.steps.map((s) => s.bend), [3, 1, 0, 2]);
  assert.deepEqual(r.plan.steps.map((s) => s.endForEnd), [false, true, false, true]);
  nearAll(r.plan.steps.map((s) => s.flange), [1.5, 1.5, 1.5, 1.5], 1e-5, 'flange');
  near(r.plan.tonsNeeded, 2.372, 0.005, 'tons'); near(r.plan.pieceLength, 13.1791, 1e-3, 'piece length');
  assert.equal(r.plan.checks[1].text, 'The 10" bend needs 2.4 tons of the 120-ton rating (2%)');
  // a part with nothing at the ends of its bends keeps the whole punch
  const flat = planned(channel({ a: 4, b: 4 }));
  assert.equal(flat.punch, null); assert.equal(punchLength(flat.brake), null);
});

test('planOnBrake: an 8 flange on a 24 channel hits the ram at 45°, and a sectional punch does not help it', () => {
  const c = planned(channel({ a: 8, b: 8 })), errors = c.plan.checks.filter((x) => x.sev === 'error');
  assert.equal(c.punch, null);                                                           // the flange stands along the bend, not at its ends
  assert.equal(errors.length, 1);
  assert.deepEqual([errors[0].id, errors[0].step], ['ram', 1]);
  assert.equal(errors[0].text, 'Step 2: the 8" flange hits the ram at 45° — bend it earlier or use a gooseneck punch');
  nearAll(errors[0].at, [12, 2.54, 47.73], 0.01, 'where');
  // the same channel with 4 flanges is fine
  assert.ok(planned(channel({ a: 4, b: 4 })).plan.checks.every((x) => x.sev === 'ok'));
  // the panel's row: the step's number is the bend's, and a click goes to the first moment the ram is touched
  const groups = bendSteps(c.plan), list = checkList(c.plan, groups), row = list.find((x) => x.id === 'ram');
  assert.deepEqual([row.key, row.sev, row.step, row.bend], ['ram-3', 'error', 1, 1]);
  assert.equal(row.text, 'Step 2: the 8" flange hits the ram at 45° — bend it earlier or use a gooseneck punch');
  const sim = Object.assign(Object.create(BendSim.prototype), { plan: c.plan, fold: c.model, tl: timeline(c.plan) });
  near(sim.timeOf(row), 6.35, 1e-9, 'first moment of the hit');
  assert.equal(sim.timeOf(list[0]), null);                                               // a check with no step has no moment
  const hit = stateAt(c.plan, c.model, 6.4, { hits: true });
  assert.deepEqual([hit.step, hit.phase, hit.hits.map((q) => q.part)], [1, 'bend', ['ram']]);
  nearAll(hit.hits[0].at, errors[0].at, 1e-6, 'the hit is where the finding says');
  assert.deepEqual(stateAt(c.plan, c.model, 4.3, { hits: true }).hits, []);                // the gauge runs: nothing is touched
});

// ---------------------------------------------------------------- the words
test('inchText, degText, gaugeOf: lengths as a tape reads them, angles as the planner writes them', () => {
  assert.deepEqual([0, 0.5, 1.5, 1.4999, 2.0625, 10, 0.03, -1.25, 1.96, 12.3235].map(inchText),
    ['0"', '1/2"', '1-1/2"', '1-1/2"', '2-1/16"', '10"', '0"', '-1-1/4"', '1-15/16"', '12-5/16"']);
  assert.deepEqual([90, 89.97, 37.5, 57.857, 180, 30.04].map(degText), ['90°', '90°', '37.5°', '57.9°', '180°', '30°']);
  assert.deepEqual(['20 ga galvanized', 'Galvanized 24 GA', 'Aluminum .040', '', undefined].map(gaugeOf), ['20 ga', '24 ga', '', '', '']);
});

test('bendWords: the step rows, chips, tags and tooltips of the sample, in any formatter', () => {
  const s = planned(samplePart()), groups = bendSteps(s.plan), legs = legsOf(s.model);
  const w = groups.map((g, k) => bendWords(s.plan, s.model, groups, k, legs));
  // a flange is told to its outside corner (as drawn, and as the flange check measures it): the flat 1/2" and 1-1/2"
  // legs of 20 ga at R = T reach 2 x T (0.0792") further, 9/16" and 1-9/16"
  assert.deepEqual(w.map((x) => x.label), ['1 · 90° up · flange 9/16"', '2 · 90° up · flange 1-9/16"', '3 · 90° up · flange 1-9/16"', '4 · hem 1/2" · 30° pre-bend']);
  assert.deepEqual(w.map((x) => x.badge), ['back gauge 9/16"', 'back gauge 1-5/8"', 'back gauge 2-1/8"', 'back gauge 1/2"']);
  assert.deepEqual(w.map((x) => x.chip), ['1 · 90° · 9/16"', '2 · 90° · 1-9/16"', '3 · 90° · 1-9/16"', '4 · hem 1/2"']);
  assert.deepEqual(w[2].tag, ['Bend 3 of 4', '90° up · flange 1-9/16"']);
  assert.deepEqual(w[3].tag, ['Bend 4 of 4', 'hem 1/2" · pre-bend 30°']);
  assert.deepEqual(w[3].tagFlat, ['Bend 4 of 4', 'hem 1/2" · flattening']);
  assert.equal(w[0].title, 'Bend 90° up, flange 9/16". Back gauge at 9/16".');
  assert.equal(w[2].title, 'Bend 90° up, flange 1-9/16", turn it end for end. Back gauge at 2-1/8".');
  assert.equal(w[3].title, 'Hem 1/2": pre-bend it to 30° open, then flatten it shut. Back gauge at 1/2".');
  nearAll(w.map((x) => x.length), [0.5, 1.5, 1.5, 0.5], 1e-5, 'length');
  const dec = bendWords(s.plan, s.model, groups, 1, legs, (v) => v.toFixed(2));
  assert.deepEqual([dec.label, dec.badge, dec.chip], ['2 · 90° up · flange 1.58', 'back gauge 1.62', '2 · 90° · 1.58']);
  nearAll(s.plan.steps.slice(0, 3).map((x) => x.outside - x.flange), [2 * T, 2 * T, 2 * T], 1e-9, 'outside - flat');
});

test('phaseWords and turnWords: where the plan is, and how the part is turned', () => {
  const step = { bgY: 1.6239868, flip: false, endForEnd: false };
  assert.deepEqual(['gauge', 'place', 'approach', 'return', 'remove', 'done'].map((p) => phaseWords(p, step, 0)),
    ['back gauge to 1-5/8"', 'placing the part', 'ram coming down', 'ram going back up', 'taking the part out', 'finished']);
  assert.equal(phaseWords('bend', step, 72.25), 'bending 72.3°');
  assert.equal(phaseWords('bend', step, 90), 'bending 90°');
  assert.equal(phaseWords('place', { ...step, flip: true }), 'turning the part over');
  assert.equal(phaseWords('place', { ...step, endForEnd: true }), 'turning the part end for end');
  assert.equal(phaseWords('place', { flip: true, endForEnd: true }), 'turning the part over and end for end');
  assert.equal(phaseWords('gauge', step, 0, (v) => v.toFixed(1)), 'back gauge to 1.6');
  assert.deepEqual([{}, { flip: true }, { endForEnd: true }, { flip: true, endForEnd: true }].map(turnWords),
    ['', 'turn the part over', 'turn it end for end', 'turn the part over and end for end']);
});

test('checkList: the planner counts a hem\'s strokes as steps, the panel counts bends', () => {
  const s = planned(samplePart()), groups = bendSteps(s.plan);            // plan steps 4 and 5 are the one 4th bend
  const plan = { checks: [
    { id: 'ram', sev: 'error', text: 'Step 5: the 1/2" flange hits the ram at 150°', step: 4, at: [1, 2, 3] },
    { id: 'tons', sev: 'ok', text: 'The 48" bend needs 11 tons of the 120-ton rating (9%)', step: null, at: null },
    { id: 'flange', sev: 'warn', text: 'Step 2: the 1-1/2" flange is short of the die; Step 4 too', step: 1, at: [0, 0, 0] },
    { id: 'die', sev: 'info', text: 'Step 9 does not exist', step: undefined, at: null },
  ] };
  const list = checkList(plan, groups);
  assert.deepEqual(list.map((c) => [c.key, c.id, c.sev, c.step, c.bend]), [['ram-0', 'ram', 'error', 4, 3], ['tons-1', 'tons', 'ok', null, null], ['flange-2', 'flange', 'warn', 1, 1], ['die-3', 'die', 'info', undefined, null]]);
  assert.equal(list[0].text, 'Step 4: the 1/2" flange hits the ram at 150°');
  assert.equal(list[1].text, 'The 48" bend needs 11 tons of the 120-ton rating (9%)');
  assert.equal(list[2].text, 'Step 2: the 1-1/2" flange is short of the die; Step 4 too');   // step 4 of the plan is the 4th bend as well
  assert.equal(list[3].text, 'Step 9 does not exist');
  assert.deepEqual(list[0].at, [1, 2, 3]);
});

// ---------------------------------------------------------------- the cross-section of the bend
test('sliceBrake: the brake cut through the middle of its die, each part one closed outline', () => {
  const s = sliceBrake(buildMachine('brake', { dieV: V }));
  assert.deepEqual(s.base, { ram: 6, bgY: 6, bgZ: 0 });                  // the ram open, the gauge at 6
  assert.equal(s.dieTop, 38); assert.equal(s.V, V);
  const box = (k) => { const b = boundsOf(s[k]); return [b.u0, b.v0, b.u1, b.v1].map((v) => Math.round(v * 1e4) / 1e4); };
  assert.deepEqual(box('punch'), [-1.3, 44, 1.3, 53.5]);                 // the blade: its tip the die's top plus the ram's height
  assert.deepEqual(box('holder'), [-3, 53.5, 3, 56.5]);
  assert.deepEqual(box('beam'), [-7, 56.5, 7, 68.5]);
  assert.deepEqual(box('die'), [-2, 34, 2, 38]);
  assert.deepEqual(box('dieHolder'), [-3.5, 30, 3.5, 34]);
  assert.deepEqual(box('bed'), [-7, 20, 7, 30]);
  assert.deepEqual(box('finger'), [6, 35, 12, 40]);                      // the finger, 6 to 12 behind the die, 35 to 40 high
  for (const k of ['punch', 'holder', 'beam', 'die', 'dieHolder', 'bed', 'finger']) {
    const loops = chainSegments(s[k], 1e-5);
    assert.equal(loops.length, 1, `${k} is one outline`);
    assert.equal(loops[0].closed, true, `${k} is closed`);
    assert.equal(loops[0].pts.length, s[k].length / 4, `${k}: every segment is on the outline`);
  }
  const vee = 38 - V / 2 / Math.tan(rad(44));                              // the V's bottom: an 88 degree V
  assert.ok(chainSegments(s.die, 1e-5)[0].pts.some(([u, v]) => Math.abs(u) < 1e-6 && Math.abs(v - vee) < 1e-6), 'the V is in the die');
});

test('sectionOfPart: the folded part cut through the bend, tagged by panel and bend strip', () => {
  const s = planned(samplePart());
  const st = stateAt(s.plan, s.model, 7.2, { hits: true }), res = foldMesh(s.model, st.angles, {});   // step 2, the 90 degrees made
  assert.deepEqual([st.step, st.phase], [1, 'return']);
  nearAll(st.angles, [0, 0, 90, 90], 1e-6, 'angles');                     // by bend: 3 was made in step 1, 2 in step 2; 1 and 0 are flat
  const sec = sectionOfPart(s.model, res.positions, st.pose);
  assert.equal(sec.segs.length, 4 * sec.tags.length);
  assert.deepEqual([...new Set(sec.tags)].sort((a, b) => a - b), [-4, -3, -2, -1, 0, 1, 2, 3, 4, 1 << 30]);   // 5 panels, 4 strips, the end faces
  const b = boundsOf(sec.segs);
  nearAll([b.u0, b.v0, b.u1, b.v1], [-7.2291, 37.8744, 1.1399, 45.0987], 1e-3, 'section bounds');
  // the strip being bent sits in the V: its section is the part's lowest point, a tenth of an inch wide
  const strip = boundsOf(pick(sec.segs, sec.tags, -(s.plan.steps[1].bend + 1)));
  near(strip.v0, b.v0, 1e-9, 'strip is the lowest');
  nearAll([strip.u0, strip.u1], [-0.056, 0.056], 1e-3, 'strip width');
  assert.ok(strip.v1 < 38, 'the strip is below the die\'s top');
});

test('the profile: the part\'s distance to the ram, the legs, the window', () => {
  const s = planned(samplePart()), sb = sliceBrake(s.brake);
  const ramSegs = Float64Array.from([...sb.holder, ...sb.beam]);
  const clear = (t) => {                                                   // as drawProfile reads it: the strip under the punch tip touches by design
    const st = stateAt(s.plan, s.model, t), res = foldMesh(s.model, st.angles, {}), sec = sectionOfPart(s.model, res.positions, st.pose);
    const strip = -(s.plan.steps[st.step].bend + 1);
    return distance(pick(sec.segs, sec.tags, (tag) => tag !== strip), shifted(ramSegs, 0, st.ram - sb.base.ram));
  };
  const a = clear(7.2);                                                    // step 2 made: the 8 panel's leg and the holder's corner
  near(a.d, 5.055, 5e-3, 'clearance'); nearAll(a.a, [-6.57, 44.47], 0.01, 'on the part'); nearAll(a.b, [-3, 48.05], 0.01, 'on the holder');
  near(clear(14.2).d, 1.564, 5e-3, 'the hem\'s pre-bend is the closest the sample comes to the ram');
  // the legs of the bend being made: each stands half the angle up, the operator's side (the left) first
  const sim = Object.assign(Object.create(BendSim.prototype), { plan: s.plan, fold: s.model, legs: legsOf(s.model) });
  const [left, right] = sim.legEnds(stateAt(s.plan, s.model, 7.2));
  nearAll([left.len, right.len], [8, 1.5], 1e-5, 'leg lengths');
  nearAll([left.u0, left.v0], [0, 37.914], 1e-3, 'the bend');
  nearAll([left.u, left.v], [-8 * Math.SQRT1_2, 37.914 + 8 * Math.SQRT1_2], 1e-3, 'left leg end at 45 degrees');
  nearAll([right.u, right.v], [1.5 * Math.SQRT1_2, 37.914 + 1.5 * Math.SQRT1_2], 1e-3, 'right leg end');
  // the window of step 2: a scale between 10 and 30 pixels to the inch, the die and the gauge in view, cached
  Object.assign(sim, { tl: timeline(s.plan), sec: sb, tmp: {}, views: new Map() });
  const view = sim.viewFor(1);
  assert.ok(view.s >= 10 - 1e-9 && view.s <= 30 + 1e-9, `scale ${view.s}`);
  assert.ok(view.c.u0 <= -(V / 2 + 2.5) && view.c.u1 >= s.plan.steps[1].bgY + 3.2 - 1e-9);
  near(view.c.v0, 38 - 2.6, 1e-9, 'window starts a little under the die top');
  assert.equal(sim.viewFor(1), view);
});

test('profileBounds, fitView, unionBox: the window the drawing shows', () => {
  const win = { x: 6, y: 22, w: 328, h: 168 }, part = { u0: -9, v0: 35, u1: 3, v1: 40 }, opts = { V, bgY: 2.1, dieTop: 38, win };
  // a long part is cut off 8 from the bend; the gauge face and 3.2 behind it are in view; the window starts 2.6 under the die top
  const c = profileBounds(part, opts), s = 328 / 13.3;
  nearAll([c.u0, c.u1, c.v0, c.v1], [-8, 5.3, 35.4, 35.4 + 168 / s], 1e-9, 'window');
  nearAll([c.u1 - c.u0, (c.v1 - c.v0) * s], [13.3, 168], 1e-9, 'window size');
  // no part: the die, its shoulders and the gauge, at the largest scale
  nearAll(Object.values(profileBounds(null, opts)), [-(V / 2 + 2.5), 5.3, 35.4, 35.4 + 168 / 30], 1e-9, 'no part');
  // a place that must be seen (a hit) widens the window whatever the scale
  const k = profileBounds({ u0: -3, v0: 35, u1: 3, v1: 40 }, { ...opts, keep: { u0: -12, u1: -12, v0: 60, v1: 60 } });
  near(k.u0, -12.8, 1e-9); near(k.v1, 61.2, 1e-9);
  const f = fitView(c, win);
  near(f.s, s, 1e-9, 'scale');
  nearAll([f.ox + c.u0 * f.s, f.oy - c.v1 * f.s, f.ox + c.u1 * f.s, f.oy - c.v0 * f.s], [6, 22, 334, 190], 1e-9, 'the box fills the window');
  const tall = fitView({ u0: 0, u1: 1, v0: 0, v1: 10 }, win);              // a tall box is centred across
  nearAll([tall.s, tall.ox, tall.oy], [16.8, 161.6, 190], 1e-9, 'tall box');
  assert.equal(unionBox(null, null), null);
  assert.deepEqual(unionBox({ u0: 0, v0: 0, u1: 1, v1: 1 }, null), { u0: 0, v0: 0, u1: 1, v1: 1 });
  assert.deepEqual(unionBox({ u0: 0, v0: 0, u1: 1, v1: 1 }, { u0: -1, v0: 0.5, u1: 0.5, v1: 3 }), { u0: -1, v0: 0, u1: 1, v1: 3 });
});

test('viewFor: a finding\'s place stays in view', () => {
  const c = planned(channel({ a: 8, b: 8 }));
  const sim = Object.assign(Object.create(BendSim.prototype), { plan: c.plan, fold: c.model, tl: timeline(c.plan), sec: sliceBrake(c.brake), tmp: {}, views: new Map() });
  const at = c.plan.checks.find((x) => x.sev === 'error').at, view = sim.viewFor(1);
  assert.ok(view.c.v1 >= at[2] + 1.2 - 1e-9 && view.c.u1 >= at[1] + 0.8 - 1e-9, 'the hit is inside the box');
  const x = view.ox + at[1] * view.s, y = view.oy - at[2] * view.s;
  assert.ok(x >= 6 && x <= 334 && y >= 22 && y <= 190, `the hit is at ${x.toFixed(1)}, ${y.toFixed(1)} of the window`);
  near(view.s, 168 / (at[2] + 1.2 - 35.4), 1e-9, 'scale: the height from the die to the hit');
  const ok = sim.viewFor(0);                                                // the first step has no finding: the usual scale
  assert.ok(ok.s >= 10 - 1e-9);
});

test('BendSim: its name on the machines and the ribbon', () => {
  assert.deepEqual([BendSim.id, BendSim.title, BendSim.runLabel, BendSim.types], ['bend', 'BEND SEQUENCE', 'Bend Sequence', ['brake']]);
  assert.equal(typeof BendSim.tip, 'string'); assert.ok(BendSim.tip.length > 20);
  assert.equal(BendSim.title, BendSim.title.toUpperCase());                // panel titles are CAPS
  assert.equal(BendSim.runLabel, 'Bend Sequence');                         // buttons are Title Case
});

// ---------------------------------------------------------------- section.js
const I = new THREE.Matrix4();
const rounded = (segs) => [...segs].map((v) => Math.round(v * 1e9) / 1e9);

test('planeAt: x, y, z = at, with its two axes', () => {
  assert.deepEqual(planeAt('x', 3), { o: [3, 0, 0], u: [0, 1, 0], v: [0, 0, 1], n: [1, 0, 0] });
  assert.deepEqual(planeAt('y', 2), { o: [0, 2, 0], u: [0, 0, 1], v: [1, 0, 0], n: [0, 1, 0] });
  assert.deepEqual(planeAt('z', 1), { o: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] });
  assert.deepEqual(planeAt('x').o, [0, 0, 0]);
});

test('slicePositions: a triangle cut by a plane is one segment, where its edges cross', () => {
  const tri = [0, 0, 0, 2, 0, 0, 0, 2, 4];                                   // A, B, C; x = 1 crosses AB at (1,0,0) and BC at (1,1,2)
  const r = slicePositions(tri, planeAt('x', 1));
  assert.deepEqual(rounded(r.segs), [0, 0, 1, 2]);
  assert.deepEqual([...r.tags], [0]);
  assert.equal(slicePositions(tri, planeAt('x', 3)).segs.length, 0);          // wholly on one side: nothing
  // the same triangle placed by a matrix (column-major: here a move of -1 in x and 5 in y), and tagged
  const M = I.clone().makeTranslation(-1, 5, 0), moved = slicePositions(tri, planeAt('x', 0), { matrix: M, tag: (t) => 7 + t });
  assert.deepEqual(rounded(moved.segs), [5, 0, 6, 2]);
  assert.deepEqual([...moved.tags], [7]);
  // two triangles: skip one, or take a range
  const two = [...tri, 0, 0, 0, 2, 0, 0, 0, 2, -4];
  assert.equal(slicePositions(two, planeAt('x', 1)).segs.length, 8);
  assert.deepEqual(rounded(slicePositions(two, planeAt('x', 1), { skip: (t) => t === 0 }).segs), [0, 0, 1, -2]);
  assert.deepEqual(rounded(slicePositions(two, planeAt('x', 1), { from: 0, count: 1 }).segs), [0, 0, 1, 2]);
  assert.deepEqual([...slicePositions(two, planeAt('x', 1), { tag: (t) => t * 10 }).tags], [0, 10]);
});

test('sliceGeometry: a box cut by planes through it, and through its face', () => {
  const g = new THREE.BoxGeometry(2, 4, 6);                                  // x -1..1, y -2..2, z -3..3 (indexed)
  const bounds = (plane, m = I) => { const r = sliceGeometry(g, m, plane), b = boundsOf(r.segs); return [r.segs.length / 4, b && [b.u0, b.v0, b.u1, b.v1]]; };
  assert.deepEqual(bounds(planeAt('x', 0)), [8, [-2, -3, 2, 3]]);              // u = y, v = z: 2 triangles on each of the 4 sides
  assert.deepEqual(bounds(planeAt('y', 1)), [8, [-3, -1, 3, 1]]);              // u = z, v = x
  assert.deepEqual(bounds(planeAt('z', -2)), [8, [-1, -2, 1, 2]]);             // u = x, v = y
  assert.deepEqual(bounds(planeAt('x', 0), I.clone().makeTranslation(0.5, 1, 0)), [8, [-1, -3, 3, 3]]);
  assert.deepEqual(bounds(planeAt('x', 0), I.clone().makeTranslation(1.5, 0, 0)), [0, null]);   // the box is x 0.5..2.5: not cut
  // through its face the outline is still one closed loop (a vertex on the plane counts as its positive side)
  const face = sliceGeometry(g, I, planeAt('x', 1)), loops = chainSegments(face.segs, 1e-6);
  assert.equal(loops.length, 1); assert.equal(loops[0].closed, true);
  nearAll(Object.values(boundsOf(face.segs)), [-2, -3, 2, 3], 1e-9, 'face outline');
  // not indexed: the same cut
  const flat = g.toNonIndexed();
  assert.equal(sliceGeometry(flat, I, planeAt('x', 0)).segs.length / 4, 8);
});

test('chainSegments: segments joined end to end into closed and open outlines', () => {
  const square = [1, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1];            // unsorted, one of them turned round
  const loops = chainSegments(Float64Array.from(square), 1e-6);
  assert.equal(loops.length, 1); assert.equal(loops[0].closed, true); assert.equal(loops[0].pts.length, 4);
  assert.deepEqual(loops[0].pts.map((p) => p.map(Math.round)).sort(), [[0, 0], [0, 1], [1, 0], [1, 1]]);
  const open = chainSegments(Float64Array.from([5, 5, 6, 5, 7, 6, 6, 5.0000001]), 1e-5);   // two segments that meet within the tolerance
  assert.equal(open.length, 1); assert.equal(open[0].closed, false); assert.equal(open[0].pts.length, 3);
  const both = chainSegments(Float64Array.from([...square, 5, 5, 6, 5]), 1e-6);
  assert.deepEqual(both.map((l) => [l.closed, l.pts.length]).sort(), [[false, 2], [true, 4]]);
  assert.deepEqual(chainSegments(new Float64Array(0)), []);
  assert.deepEqual(chainSegments(Float64Array.from([1, 1, 1, 1])), []);       // a segment of no length joins nothing
  // three segments at one point: all are used, none twice
  const star = chainSegments(Float64Array.from([0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0]), 1e-6);
  assert.equal(star.reduce((n, l) => n + l.pts.length - 1, 0), 3);
});

test('boundsOf, shifted, pick: the small tools', () => {
  assert.equal(boundsOf(new Float64Array(0)), null); assert.equal(boundsOf(null), null);
  assert.deepEqual(boundsOf(Float64Array.from([1, 2, -3, 4, 0, 0, 5, -1])), { u0: -3, v0: -1, u1: 5, v1: 4 });
  const a = Float64Array.from([0, 0, 1, 1]), b = shifted(a, 2, 3);
  assert.deepEqual([...b], [2, 3, 3, 4]); assert.deepEqual([...a], [0, 0, 1, 1]);   // a copy
  const segs = Float64Array.from([0, 0, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1]), tags = Int32Array.from([5, 6, 5]);
  assert.deepEqual([...pick(segs, tags, 5)], [0, 0, 1, 0, 1, 1, 0, 1]);
  assert.deepEqual([...pick(segs, tags, (t) => t > 5)], [1, 0, 1, 1]);
  assert.equal(pick(segs, tags, 9).length, 0);
});

test('distance: how close two sets of segments come, and where', () => {
  const near2 = distance(Float64Array.from([0, 0, 1, 0]), Float64Array.from([0, 2, 1, 2]));
  assert.deepEqual([near2.d, near2.a, near2.b], [2, [0, 0], [0, 2]]);
  const apart = distance(Float64Array.from([0, 0, 1, 0]), Float64Array.from([3, 0, 4, 0]));
  assert.deepEqual([apart.d, apart.a, apart.b], [2, [1, 0], [3, 0]]);
  const side = distance(Float64Array.from([0, 1, 4, 1]), Float64Array.from([2, 3, 2, 5]));   // an end of one against the middle of the other
  assert.deepEqual([side.d, side.a, side.b], [2, [2, 1], [2, 3]]);
  const cross = distance(Float64Array.from([0, 0, 2, 2]), Float64Array.from([0, 2, 2, 0]));
  assert.deepEqual([cross.d, cross.a, cross.b], [0, [1, 1], [1, 1]]);
  const sets = distance(Float64Array.from([0, 0, 1, 0, 0, 5, 1, 5]), Float64Array.from([0, 4, 1, 4]));   // the nearest of several
  assert.deepEqual([sets.d, sets.a[1], sets.b[1]], [1, 5, 4]);
  assert.equal(distance(new Float64Array(0), Float64Array.from([0, 0, 1, 1])), null);
  assert.equal(distance(null, null), null);
});
