// Fab check (Stage 12): the neutral rules file (every number sourced), the limits it gives for a part, the 2D
// measurements on flat patterns, and the whole path — kernel analysis -> checks -> issues — on real sheet metal parts,
// bolted plates, fastener stacks, tapped holes and overlapping bodies.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  FAB_RULES, materialClass, machinesOf, estimateDie, dieFor, holeLimits, bendLimits, apexSetback, hemKind, boltEdgeMin,
  boltSpacingMin, tonsPerFoot, shearLimit, engagementMin, protrusionLimits, sourcesOf,
} from '../src/fab/rules.js';
import { FlatModel, median, loopCircle } from '../src/fab/flat2d.js';
import { runChecks } from '../src/fab/check.js';
import { standardRules, evalRule } from '../src/sheet/rules.js';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';

const near = (a, b, tol = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);

// ====================================================================== rules file
test('every rule names real sources; every source has a title and a link; the file is neutral', () => {
  const ids = new Set(FAB_RULES.sources.map((s) => s.id));
  assert.equal(ids.size, FAB_RULES.sources.length, 'unique source ids');
  for (const s of FAB_RULES.sources) assert.ok(s.title && /^https?:\/\//.test(s.url), `source ${s.id}`);
  for (const [k, r] of Object.entries(FAB_RULES.rules)) {
    assert.ok(r.title && r.explain && r.basis !== undefined || k === 'dieEstimate', `${k}: title, explain, basis`);
    assert.equal(typeof r.verify, 'boolean', `${k}: verify flag`);
    for (const id of r.src) assert.ok(ids.has(id), `${k}: source ${id}`);
  }
  // every listed source is used by a rule
  const used = new Set(Object.values(FAB_RULES.rules).flatMap((r) => r.src));
  for (const id of ids) assert.ok(used.has(id), `source ${id} is cited`);
  assert.ok(sourcesOf('minFlange').some((s) => /Benson/.test(s.title)));
  assert.match(FAB_RULES._comment, /NEUTRAL/);
  assert.equal(FAB_RULES.defaultProcess, 'plasma');
});

test('material classes from sheet rule names', () => {
  assert.equal(materialClass('Galvanized steel'), 'mild');
  assert.equal(materialClass('Carbon steel plate'), 'mild');
  assert.equal(materialClass('A36'), 'mild');
  assert.equal(materialClass('Stainless steel'), 'stainless');
  assert.equal(materialClass('304 SS'), 'stainless');
  assert.equal(materialClass('316L'), 'stainless');
  assert.equal(materialClass('Aluminum'), 'aluminum');
  assert.equal(materialClass('5052-H32'), 'aluminum');
  assert.equal(materialClass('6061-T6 aluminum'), 'al6061');
  assert.equal(materialClass(''), 'mild');
  assert.equal(materialClass(undefined), 'mild');
});

test('shop machines: nothing until entered; cutting machines in use; dies sorted; table long side first', () => {
  const none = machinesOf({});
  assert.deepEqual({ ...none }, { process: 'plasma', processFromShop: false, cutters: [], inUse: [], brake: null, shear: null });
  const m = machinesOf({ fab: { cutting: { plasma: { x: 60, y: 120 }, laser: { x: 240, y: 60, on: false } }, brake: { length: 120, tons: 90, dies: [0.5, 0.25, 'x', -1, 1] }, shear: { length: 0, mild: 0.1345 } } });
  assert.equal(m.process, 'plasma');
  assert.ok(m.processFromShop);
  assert.deepEqual(m.cutters, [{ process: 'plasma', x: 120, y: 60, on: true }, { process: 'laser', x: 240, y: 60, on: false }]);
  assert.deepEqual(m.inUse.map((c) => c.process), ['plasma'], 'a machine left out of the checks keeps its numbers');
  assert.deepEqual(m.brake, { length: 120, tons: 90, dies: [0.25, 0.5, 1] });
  assert.deepEqual(m.shear, { length: null, mild: 0.1345 });
  assert.equal(machinesOf({ fab: { cutting: { plasma: { x: 120, y: 60, on: false }, laser: { x: 240, y: 60 } } } }).process, 'laser', 'the first machine in use is the main one');
  assert.deepEqual(machinesOf({ fab: { cutting: { laser: { on: true } } } }).inUse, [{ process: 'laser', x: null, y: null, on: true }], 'ticked without a size: the process counts');
  assert.deepEqual(machinesOf({ fab: { cutting: { plasma: { x: 48 } } } }).cutters, [], 'a table needs both sides');
  // older preferences: {process, table}
  assert.deepEqual(machinesOf({ fab: { process: 'laser', table: { x: 60, y: 120 } } }).inUse, [{ process: 'laser', x: 120, y: 60, on: true }]);
  assert.deepEqual(machinesOf({ fab: { table: { x: 96, y: 48 } } }).inUse, [{ process: 'plasma', x: 96, y: 48, on: true }]);
  assert.equal(machinesOf({ fab: { process: 'waterjet' } }).process, 'plasma', 'an unknown process falls back to the default');
});

test('die: 8 x T up to 1/2 in, 10 x T above; the shop die nearest that, never under 6 x T while a wider one exists', () => {
  near(estimateDie(0.0598), 0.4784); near(estimateDie(0.5), 4); near(estimateDie(0.75), 7.5);
  assert.deepEqual(dieFor(0.0598), { V: 0.0598 * 8, from: 'estimate', narrow: false });
  assert.deepEqual(dieFor(0.0598, { dies: [0.25, 0.5, 0.75] }), { V: 0.5, from: 'shop', narrow: false });
  // 0.0598 x 6 = 0.359: a 0.25 die is too narrow when 0.5 exists
  assert.deepEqual(dieFor(0.0598, { dies: [0.25, 0.375] }), { V: 0.375, from: 'shop', narrow: false });
  assert.deepEqual(dieFor(0.25, { dies: [0.25, 0.5] }), { V: 0.5, from: 'shop', narrow: true });
});

test('cut limits by process and material; edge floors in thin gauge', () => {
  let L = holeLimits({ T: 0.25, process: 'plasma' });
  near(L.minHoleWarn, 0.375); near(L.minHoleError, 0.25); near(L.edgeWarn, 0.5); near(L.edgeError, 0.25); near(L.webWarn, 0.5); near(L.webError, 0.25);
  L = holeLimits({ T: 0.03, process: 'plasma' });
  near(L.edgeWarn, 0.0625, 1e-9, 'thin gauge floor 1/16 ');
  L = holeLimits({ T: 0.0598, process: 'plasma' });
  near(L.edgeWarn, 0.125, 1e-9, 'floor 1/8 above 0.036 ');
  L = holeLimits({ T: 0.1, process: 'laser' });
  near(L.minHoleWarn, 0.1); near(L.minHoleError, 0.05);
  L = holeLimits({ T: 0.1, cls: 'stainless', process: 'punch' });
  near(L.minHoleError, 0.2); near(L.minHoleWarn, 0.2);
  L = holeLimits({ T: 0.1, cls: 'aluminum', process: 'punch' });
  near(L.minHoleError, 0.075); near(L.minHoleWarn, 0.12);
});

test('bend limits: flange 70% of the die (110% past 90), holes V/2 or 2.5T + R, relief T x (T + R), radius by material', () => {
  const T = 0.0598, R = 0.0598, V = 0.4784, ba = 0.1353;
  let b = bendLimits({ T, R, angle: 90, V, ba });
  near(b.flangeWarn, 0.7 * V); near(b.flangeError, 0.5 * V);
  near(b.holeWarn, 2.5 * T + R); assert.equal(b.holeWarnBasis, 'thickness');
  near(b.holeError, 2 * T + ba / 2);
  near(b.slotWarn, 4 * T);
  near(b.reliefWidth, T); near(b.reliefDepth, T + R); near(b.cornerRadius, R + T);
  near(b.minRadius, T); near(b.hemWarn, 4 * T); near(b.hemError, 3 * T);
  b = bendLimits({ T, R, angle: 90.0000001, V, dieKnown: true, ba });
  near(b.flangeWarn, 0.7 * V, 1e-9, 'a flat pattern 90 is not acute ');
  near(b.holeWarn, V / 2); assert.equal(b.holeWarnBasis, 'die');
  near(bendLimits({ T, R, angle: 120, V }).flangeWarn, 1.1 * V);
  near(bendLimits({ T, R, angle: 90, cls: 'stainless', V }).minRadius, 1.5 * T);
  near(apexSetback(T, R, 90), R + T, 1e-12);
  near(apexSetback(T, R, 180), R + T, 1e-12, 'past 90 measured like 90 ');
  near(apexSetback(T, R, 60), (R + T) * Math.tan(Math.PI / 6), 1e-12);
  assert.equal(hemKind(90, R, T), null);
  assert.equal(hemKind(180, 0.005, T), 'closed');
  assert.equal(hemKind(180, T, T), 'open');
  assert.equal(hemKind(225, T, T), 'teardrop');
});

test('bolts, tonnage, shear, thread', () => {
  near(boltEdgeMin(0.5), 0.75); near(boltEdgeMin(0.75), 1); near(boltEdgeMin(1.25), 1.625); near(boltEdgeMin(1.5), 1.875);
  assert.equal(boltEdgeMin(0.375), null, 'under 1/2 in: not tabulated');
  const sp = boltSpacingMin(0.75);
  near(sp.error, 2, 1e-3); near(sp.warn, 2.25);
  near(tonsPerFoot(0.25, 2), 575 * 0.0625 / 2);
  near(tonsPerFoot(0.25, 2, 'stainless'), 1.5 * 575 * 0.0625 / 2);
  near(tonsPerFoot(0.25, 2, 'aluminum'), 0.7 * 575 * 0.0625 / 2);
  const sh = shearLimit(0.25, 'stainless');
  near(sh.warn, 0.15); near(sh.error, 0.1875);
  near(shearLimit(0.25).warn, 0.25);
  near(engagementMin(0.25, 'aluminum'), 0.5); near(engagementMin(0.25), 0.25);
  const p = protrusionLimits(0.05);
  near(p.error, 0); near(p.warn, 0.05); near(p.aim, 0.1); near(p.max, 0.5);
});

test('neutral sheet rules cut a relief T + R deep past the bend start', () => {
  const r = evalRule(null, standardRules().find((x) => x.id === 'galv-16'));
  near(r.reliefD, r.T + r.R, 1e-9);
  assert.ok(r.reliefW >= r.T - 1e-9);
});

// ====================================================================== 2D measurements
const L2 = (a, b, extra = {}) => ({ type: 'line', a, b, ...extra });
const rectLoop = (w, h, x0 = 0, y0 = 0) => [L2([x0, y0], [x0 + w, y0]), L2([x0 + w, y0], [x0 + w, y0 + h]), L2([x0 + w, y0 + h], [x0, y0 + h]), L2([x0, y0 + h], [x0, y0])];
const circleLoop = (r, c) => [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];

test('flat model: legs to the edge and to the next bend, holes, webs, hole to bend', () => {
  // 6 x 2 blank, two bends (zones 0.1 wide) at x = 1 and x = 4
  const bend = (x) => ({ angle: 90, radius: 0.06, ba: 0.1, up: true, center: [[x, 0], [x, 2]], start: [[x - 0.05, 0], [x - 0.05, 2]], end: [[x + 0.05, 0], [x + 0.05, 2]], length: 2 });
  const F = new FlatModel({ outer: rectLoop(6, 2), holes: [circleLoop(0.1, [2, 1]), circleLoop(0.1, [2.35, 1]), rectLoop(0.5, 0.2, 5, 0.9)], bends: [bend(1), bend(4)] });
  assert.equal(F.holes[0].kind, 'round'); near(F.holes[0].width, 0.2);
  assert.equal(F.holes[2].kind, 'cutout'); near(F.holes[2].width, 0.2, 1e-9);
  const legs = F.flangeLegs(0);
  // left of the first bend: 0.95 to the edge; right: to the second bend's zone (4 - 0.05 - 1.05 = 2.9) unless a hole is hit
  assert.ok(legs['-1'].length > 20);
  near(median(legs['-1'].map((s) => s.d)), 0.95, 1e-6);
  assert.equal(legs['-1'][0].kind, 'edge');
  const right = legs['1'].filter((s) => s.kind === 'bend');
  assert.ok(right.length > legs['1'].length / 2);
  near(right[0].d, 2.9, 1e-6);
  assert.equal(right[0].other, 1);
  near(F.holeEdge(0).d, 0.9, 1e-6, 'hole 0 to the edge ');
  near(F.holeWeb(0, 1), 0.15, 1e-6);
  near(F.holeToBend(0, 0), 0.9, 1e-6);
  near(F.holeToBend(2, 1), 1, 1e-6, 'cut-out to bend 2 line ');
  assert.equal(F.inMaterial([2, 1]), false);
  assert.equal(F.inMaterial([3, 1]), true);
  // a bend that runs edge to edge needs no relief
  assert.deepEqual(F.reliefAt(0, 0, { w: 0.06, D: 0.12 }).material, []);
  assert.ok(loopCircle(circleLoop(1, [0, 0])));
  assert.equal(loopCircle(rectLoop(1, 1)), null);
});

test('flat model: relief past a bend that stops inside the blank, and a corner of two bends', () => {
  // blank 4 x 4; a bend along x = 2 from y = 0 to y = 2 only (stops in the middle): material continues past its end
  const bend = { angle: 90, radius: 0.06, ba: 0.1, up: true, center: [[2, 0], [2, 2]], start: [[1.95, 0], [1.95, 2]], end: [[2.05, 0], [2.05, 2]], length: 2 };
  let F = new FlatModel({ outer: rectLoop(4, 4), holes: [], bends: [bend] });
  let r = F.reliefAt(0, 1, { w: 0.06, D: 0.12 });
  assert.ok(r.material.length > 10, 'material right past the end');
  assert.equal(F.reliefAt(0, 0, { w: 0.06, D: 0.12 }).material.length, 0, 'the other end is at the blank edge');
  // a relief slot 0.07 wide x 0.3 across at the end clears it
  F = new FlatModel({ outer: rectLoop(4, 4), holes: [rectLoop(0.3, 0.07, 1.85, 2)], bends: [bend] });
  r = F.reliefAt(0, 1, { w: 0.06, D: 0.12 });
  assert.equal(r.material.length, 0);
  // too shallow (0.15 across): material left at the sides
  F = new FlatModel({ outer: rectLoop(4, 4), holes: [rectLoop(0.15, 0.07, 1.925, 2)], bends: [bend] });
  assert.ok(F.reliefAt(0, 1, { w: 0.06, D: 0.12 }).material.length > 0);
  // corner: bends along both edges of an L, meeting at (1, 1); base is x < 0.95, y < 0.95
  const bx = { angle: 90, radius: 0.06, ba: 0.1, up: true, center: [[1, 0], [1, 1.05]], start: [[0.95, 0], [0.95, 1.05]], end: [[1.05, 0], [1.05, 1.05]], length: 1.05 };
  const by = { angle: 90, radius: 0.06, ba: 0.1, up: true, center: [[0, 1], [1.05, 1]], start: [[0, 0.95], [1.05, 0.95]], end: [[0, 1.05], [1.05, 1.05]], length: 1.05 };
  F = new FlatModel({ outer: rectLoop(2, 2), holes: [], bends: [bx, by] });
  const c = F.cornerAt(0, 1, 0.12);
  near(c.Q[0], 0.95, 1e-9); near(c.Q[1], 0.95, 1e-9);
  assert.ok(c.material.length > 0, 'no corner relief: material at the corner');
  F = new FlatModel({ outer: rectLoop(2, 2), holes: [circleLoop(0.12, [0.95, 0.95])], bends: [bx, by] });
  assert.equal(F.cornerAt(0, 1, 0.12).material.length, 0, 'a round relief at the corner clears it');
});

// ====================================================================== kernel -> checks
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const XY = ORIGIN_FRAMES.XY;
const T = 0.0598, RB = 0.0598, K = 0.44;
const RULE = (o = {}) => ({ name: 'Galvanized steel 16 ga', material: 'Galvanized steel', gauge: '16', T, K, R: RB, reliefShape: 'round', reliefW: T, reliefD: 0.02, cornerShape: 'round', cornerSize: 4 * T, miterGap: T, hemGap: 0.01, ...o });
const eq = (a, b, t = 1e-6) => Math.abs(a - b) < t;
async function model(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  for (const s of st) assert.notEqual(s.status, 'error', s.message);
  return st;
}
const edgeRef = (index, body, pred) => {
  const { edges } = handlers.topoSigs({ index, bodyId: body });
  const k = edges.findIndex(pred);
  assert.ok(k >= 0, 'edge not found');
  return { kind: 'edge', body, sig: edges[k] };
};
const topEdge = (pred) => (e) => e.t === 'LINE' && eq(e.s[2], T) && eq(e.e[2], T) && pred(e);
const base = (rule = RULE(), holes = []) => ({ id: 'p', type: 'smFlange', profiles: [{ frame: XY, region: { outer: rectLoop(6, 4), holes } }], rule, side: 'one', op: 'new' });
const fl = (edges, h, extent = { type: 'full' }, rule = RULE()) => ({ id: 'f', type: 'smFlange', edges, rule, height: h, angle: 90, datum: 'outer', position: 'inside', extent });
const plate = (id, w, h, t, holes = [], z0 = 0, x0 = 0) => ({ id, type: 'extrude', profiles: [{ frame: { ...XY, o: [x0, 0, z0] }, region: { outer: rectLoop(w, h), holes: holes.map((x) => circleLoop(x.d / 2, x.c)) } }], mode: 'one', ext1: 'distance', d1: t, op: 'new' });
const part = (id, spec, at, extra = {}) => ({ id, type: 'part', spec, fit: false, stack: null, at, flip: false, angle: 0, offset: 0, ...extra });
async function holeEdge(index, body, x, y, z) {
  const { edges } = handlers.topoSigs({ index, bodyId: body });
  const i = edges.findIndex((e) => e.t === 'CIRCLE' && e.cc && Math.hypot(e.cc[0] - x, e.cc[1] - y, e.cc[2] - z) < 1e-6);
  assert.ok(i >= 0, `hole edge at ${x}, ${y}, ${z}`);
  return { kind: 'edge', ref: { kind: 'edge', body, index: i } };
}
/** Model, analyze, interference in small batches, check. */
async function fab(features, prefs = {}) {
  await model(features);
  const index = features.length - 1;
  const { bodies } = handlers.fabAnalyze({ index });
  const engaged = bodies.filter((b) => b.probe).flatMap((b) => b.probe.bodies.map((x) => `${b.id}|${x.id}`));
  const hits = [];
  let from = 0, calls = 0;
  for (;;) {
    const r = handlers.fabInterference({ index, from, budgetMs: 0, engaged });
    hits.push(...r.hits);
    calls++;
    if (r.next >= r.pairs) break;
    from = r.next;
  }
  const res = runChecks({ bodies, hits, machines: machinesOf(prefs) });
  return { ...res, bodies, calls, of: (rule, sev) => res.issues.filter((i) => i.rule === rule && (!sev || i.sev === sev)) };
}

await model([base()]);
const eX = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
const eY = edgeRef(0, 'p', topEdge((x) => eq(x.s[1], 4) && eq(x.e[1], 4)));
const eAll = [eX, eY, edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 0) && eq(x.e[0], 0))), edgeRef(0, 'p', topEdge((x) => eq(x.s[1], 0) && eq(x.e[1], 0)))];

test('flat pattern segments keep where they came from; bends carry their 3D line', async () => {
  await model([base(RULE(), [circleLoop(0.25, [3, 2])]), fl([eX], 1)]);
  const fp = handlers.flatPattern({ index: 1, bodyId: 'p', mesh: false }).result;
  for (const s of fp.outer) assert.ok(s.a3 && s.b3, `${s.type} has its 3D ends`);
  const hole = fp.holes[0];
  assert.ok(hole.every((s) => s.c3), 'hole arcs know their centre');
  near(hole[0].c3[0], 3); near(hole[0].c3[1], 2);
  const [p0, p1] = fp.bends[0].line3;
  // on the inside of the bend: between the tangent lines in x, above the top face, along the edge in y
  for (const p of [p0, p1]) { assert.ok(p[0] > 6 - (RB + T) - 1e-9 && p[0] < 6, `x ${p[0]}`); assert.ok(p[2] > T && p[2] < T + RB, `z ${p[2]}`); }
  near(Math.min(p0[1], p1[1]), 0, 1e-6); near(Math.max(p0[1], p1[1]), 4, 1e-6);
});

test('flanges: long enough, short (warn), drops into the die (error); marked on the flange edge', async () => {
  let r = await fab([base(), fl([eX], 1)]);
  assert.deepEqual(r.issues, []);
  assert.equal(r.summary.checked.sheet, 1);
  assert.equal(r.summary.dieEstimated, true);
  r = await fab([base(), fl([eX], 0.3)]);
  assert.equal(r.of('minFlange', 'warn').length, 1);
  assert.match(r.of('minFlange')[0].text, /0\.300".*0\.478" die \(estimated\) needs 0\.335"/);
  near(r.of('minFlange')[0].at[2], 0.3, 1e-3, 'marked on the flange edge ');
  r = await fab([base(), fl([eX], 0.2)]);
  assert.equal(r.of('minFlange', 'error').length, 1);
  // with the shop's dies: a 0.25 die is too narrow for 16 ga (under 6 x T), so 0.5 is used and 0.3 is short
  r = await fab([base(), fl([eX], 0.3)], { fab: { brake: { dies: [0.25, 0.5] } } });
  assert.match(r.of('minFlange')[0].text, /the 0\.500" die needs 0\.350"/);
  assert.equal(r.summary.dieEstimated, false);
  // a 4-flange tray with the default corner reliefs is clean
  r = await fab([base(), fl(eAll, 1)]);
  assert.deepEqual(r.issues.map((i) => i.text), []);
});

test('holes: too small for plasma, too near the edge, too near each other, too near a bend', async () => {
  let r = await fab([base(RULE(), [circleLoop(0.03, [3, 2]), circleLoop(0.25, [3, 0.3]), circleLoop(0.25, [1.6, 2]), circleLoop(0.25, [2.14, 2])]), fl([eX], 1)]);
  assert.equal(r.of('minHole', 'warn').length, 1, 'a 0.060 hole in 0.060 sheet: under 1.5 x T');
  assert.equal(r.of('holeToEdge', 'error').length, 1);
  assert.equal(r.of('holeToHole', 'error').length, 1);
  near(r.of('holeToEdge')[0].at[0], 3, 1e-6);
  r = await fab([base(RULE(), [circleLoop(0.125, [5.7, 2])]), fl([eX], 1)]);
  const hb = r.of('holeToBend');
  assert.equal(hb.length, 1);
  assert.equal(hb[0].sev, 'error');
  assert.match(hb[0].text, /0\.123" from bend 1's line; never closer than 0\.187"/);
  // hole edge 0.203 from the bend line: past 2T + BA/2 (0.187), inside 2.5T + R (0.209)
  r = await fab([base(RULE(), [circleLoop(0.125, [5.62, 2])]), fl([eX], 1)]);
  assert.equal(r.of('holeToBend', 'warn').length, 1, 'between 2T + BA/2 and 2.5T + R from the bend line: warn');
  assert.match(r.of('holeToBend')[0].text, /0\.203" from bend 1's line; keep it 0\.209" away/);
});

test('bend relief: shallow and tear reliefs are flagged, T + R deep is clean; corners without relief are flagged', async () => {
  let r = await fab([base(), fl([eX], 1, { type: 'offsets', o1: 1, o2: 1 })]);
  assert.equal(r.of('bendRelief', 'warn').length, 2, 'both ends of a partial flange');
  const deep = RULE({ reliefD: T + RB });
  r = await fab([base(deep), fl([eX], 1, { type: 'offsets', o1: 1, o2: 1 }, deep)]);
  assert.deepEqual(r.of('bendRelief'), []);
  const tear = RULE({ reliefShape: 'tear' });
  r = await fab([base(tear), fl([eX], 1, { type: 'offsets', o1: 1, o2: 1 }, tear)]);
  assert.equal(r.of('bendRelief').length, 2);
  const noCorner = RULE({ cornerShape: 'none' });
  r = await fab([base(noCorner), fl([eX, eY], 1, { type: 'full' }, noCorner)]);
  assert.equal(r.of('bendRelief').length, 1);
  assert.match(r.of('bendRelief')[0].text, /Corner where bends 1 and 2 meet/);
  r = await fab([base(), fl([eX, eY], 1)]);
  assert.deepEqual(r.of('bendRelief'), [], 'the default round corner relief (4 x T across) clears R + T');
});

test('hems: return 4 x T, 3 x T floor', async () => {
  const hem = (len) => ({ id: 'h', type: 'smHem', edges: [eX], rule: RULE(), hemType: 'flat', length: len, position: 'tangent' });
  assert.deepEqual((await fab([base(), hem(0.5)])).issues, []);
  assert.equal((await fab([base(), hem(0.2)])).of('hem', 'warn').length, 1);
  assert.equal((await fab([base(), hem(0.17)])).of('hem', 'error').length, 1);
});

test('hems (0.102.0): each type checked by what it is, not by its angle', async () => {
  const hem = (hemType, o = {}) => ({ id: 'h', type: 'smHem', edges: [eX], rule: RULE(), hemType, position: 'tangent', ...o });
  // a rolled hem has no return; its curl wants an inside radius of one thickness (outside radius 2 x T)
  assert.deepEqual((await fab([base(), hem('rolled', { radius: T, angle: 225 })])).of('hem'), []);
  let r = await fab([base(), hem('rolled', { radius: 0.03, angle: 225 })]);
  assert.equal(r.of('hem', 'warn').length, 1);
  assert.match(r.of('hem')[0].text, /Rolled hem inside radius is 0\.030"; make it at least 0\.060" \(outside radius 2 x T\)/);
  // a teardrop's tail ends its Gap from the sheet: a quarter of T at least
  assert.deepEqual((await fab([base(), hem('teardrop', { length: 0.5, gap: 1 / 16, radius: 0.125 })])).of('hem'), []);
  r = await fab([base(), hem('teardrop', { length: 0.5, gap: 0.01, radius: 0.125 })]);
  assert.equal(r.of('hem', 'warn').length, 1);
  assert.match(r.of('hem')[0].text, /Teardrop hem opening is 0\.010"; leave at least 0\.015" \(1\/4 x T\)/);
  // a rope's round turn is an open hem's inside diameter
  r = await fab([base(), hem('rope', { length: 0.5, gap: 0.03, radius: 0.025 })]);
  assert.match(r.of('hem').map((x) => x.text).join(' | '), /Rope hem inside is 0\.050"; make it at least 0\.060" \(1 x T\)/);
  // a double hem's return is its last layer: a long one is clean, a short one is flagged once (not at its first fold)
  assert.deepEqual((await fab([base(), hem('double', { length: 0.5, gap: 1 / 16, setback: T })])).of('hem'), []);
  r = await fab([base(), hem('double', { length: 0.3, gap: 1 / 16, setback: T })]);
  assert.equal(r.of('hem').length, 1);
  assert.match(r.of('hem')[0].text, /^Hem return is /);
});

test('stainless bent at 1 x T is under its minimum radius', async () => {
  const ss = RULE({ name: 'SS 16', material: 'Stainless steel' });
  const r = await fab([base(ss), fl([eX], 1, { type: 'full' }, ss)]);
  assert.equal(r.of('minRadius', 'warn').length, 1);
  assert.match(r.of('minRadius')[0].text, /stainless steel needs 0\.090"/);
});

test('machines: table, brake length, tonnage, shear (only once entered)', async () => {
  const feats = [base(), fl([eX], 1)];
  let r = await fab(feats, { fab: { table: { x: 96, y: 48 }, brake: { length: 120, tons: 60, dies: [0.5] }, shear: { length: 120, mild: 0.1345 } } });
  assert.deepEqual(r.issues, [], 'everything fits');
  r = await fab(feats, { fab: { table: { x: 5, y: 5 }, brake: { length: 3, tons: 0.2, dies: [0.5] }, shear: { length: 3, mild: 0.0478 } } });
  assert.equal(r.of('table', 'error').length, 1);
  assert.equal(r.of('brakeLength', 'error').length, 1);
  assert.equal(r.of('tonnage', 'error').length, 1);
  assert.match(r.of('tonnage')[0].text, /about 1\.4 tons \(4\.1 tons per foot in the 0\.500" die\)/);
  assert.equal(r.of('shear', 'error').length, 2, 'too thick for the shear, and wider than the blade both ways');
  // 20 % margin: 1.37 tons needed on a 1.6-ton brake
  r = await fab(feats, { fab: { brake: { tons: 1.6, dies: [0.5] } } });
  assert.equal(r.of('tonnage', 'warn').length, 1);
});

test('two cutting machines: what the main one can\'t cut goes to the other with a note; machines not in use are named', async () => {
  const both = { cutting: { plasma: { x: 120, y: 60 }, laser: { x: 240, y: 60 } } };
  const plasmaOnly = { cutting: { plasma: { x: 120, y: 60 }, laser: { x: 240, y: 60, on: false } } };
  const hole = async (d, shop) => fab([base(RULE(), [circleLoop(d / 2, [3, 2])])], { fab: shop });
  // 0.070" in 16 ga: plasma cuts clean from 1.5 x T (0.090), the laser from 1 x T (0.060)
  let r = await hole(0.07, plasmaOnly);
  assert.equal(r.of('minHole', 'warn').length, 1);
  assert.match(r.of('minHole')[0].text, /plasma cuts a clean hole from 0\.090"/);
  r = await hole(0.07, both);
  assert.equal(r.of('minHole').length, 1);
  assert.equal(r.of('minHole')[0].sev, 'info');
  assert.equal(r.of('minHole')[0].title, 'Cut it on the laser table');
  assert.match(r.of('minHole')[0].text, /too small to plasma cut clean — cut this part on the laser table/);
  r = await hole(0.04, both);
  assert.equal(r.of('minHole', 'warn').length, 1, 'under what the plasma cuts at all, over the laser\'s floor');
  assert.match(r.of('minHole')[0].text, /laser cuts a clean hole from 0\.060"/);
  r = await hole(0.02, both);
  assert.equal(r.of('minHole', 'error').length, 1);
  assert.match(r.of('minHole')[0].text, /too small to laser cut \(0\.030" at least\) — drill it/);
  // the 6 x 4 blank against small tables
  const blank = [base()];
  const tables = (p, l) => ({ cutting: { plasma: { x: 5, y: 5 }, laser: { x: 10, y: 5, ...l } }, ...p });
  r = await fab(blank, { fab: tables({}, {}) });
  assert.equal(r.of('table').length, 1);
  assert.equal(r.of('table')[0].sev, 'info');
  assert.equal(r.of('table')[0].title, 'Cut it on the laser table');
  assert.match(r.of('table')[0].text, /too big for the 5\.000" × 5\.000" plasma table: cut it on the 5\.000" × 10\.000" laser table/);
  r = await fab(blank, { fab: tables({}, { on: false }) });
  assert.equal(r.of('table', 'error').length, 1);
  assert.equal(r.of('table')[0].title, 'Too big for the plasma table');
  assert.match(r.of('table')[0].text, /doesn't fit the 5\.000" × 5\.000" plasma table; it fits the laser table once it's in use/);
  r = await fab(blank, { fab: { cutting: { plasma: { x: 5, y: 5 }, laser: { x: 5, y: 5 } } } });
  assert.equal(r.of('table')[0].title, 'Too big for the tables');
  assert.match(r.of('table')[0].text, /the 5\.000" × 5\.000" plasma table or the 5\.000" × 5\.000" laser table/);
  assert.deepEqual(r.summary.machines.cutters, ['plasma', 'laser']);
});

test('bolted plate: AISC edge distance and spacing; plasma hole size', async () => {
  const feats = [plate('p', 6, 4, 0.5, [{ c: [0.6, 2], d: 0.5625 }, { c: [3, 2], d: 0.5625 }, { c: [4.25, 2], d: 0.5625 }])];
  await model(feats);
  const ats = [await holeEdge(0, 'p', 0.6, 2, 0.5), await holeEdge(0, 'p', 3, 2, 0.5), await holeEdge(0, 'p', 4.25, 2, 0.5)];
  const r = await fab([...feats, part('s', { family: 'hex_cap_screw', size: '1/2-13', length: 1.5 }, ats, { fit: true, stack: { nut: 'hex', nutWasher: 'sae', headWasher: 'sae' } })]);
  assert.equal(r.bodies.find((b) => b.id === 'p').kind, 'plate');
  assert.equal(r.of('boltEdge', 'error').length, 1);
  assert.match(r.of('boltEdge')[0].text, /0\.600" from the edge; a 1\/2" bolt needs 0\.750"/);
  assert.equal(r.of('boltSpacing', 'error').length, 1);
  assert.equal(r.of('minHole', 'warn').length, 3, '9/16 holes in 1/2 plate: under 1.5 x T for plasma');
  assert.deepEqual(r.of('interference'), [], 'bolts in clearance holes and their own nuts do not interfere');
  assert.deepEqual(r.of('protrusion'), [], 'fitted bolts come through the nut');
});

test('fasteners: bolt too short / too long, thin tapped hole, no hole, nothing holding the screw', async () => {
  let feats = [plate('p', 6, 4, 0.5, [{ c: [2, 2], d: 0.281 }])];
  await model(feats);
  const at = await holeEdge(0, 'p', 2, 2, 0.5);
  let r = await fab([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 0.75 }, [at], { stack: { nut: 'hex' } })]);
  assert.equal(r.of('protrusion', 'warn').length, 1);
  assert.match(r.of('protrusion')[0].text, /only 0\.6 threads past the nut/);
  r = await fab([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 0.5 }, [at], { stack: { nut: 'hex' } })]);
  assert.equal(r.of('protrusion', 'error').length, 1, 'the bolt ends inside the nut');
  r = await fab([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 3 }, [at], { stack: { nut: 'hex' } })]);
  assert.equal(r.of('protrusion')[0].title, 'Bolt too long');
  r = await fab([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 1 }, [at], { stack: {} })]);
  assert.equal(r.of('engagement')[0].title, 'Nothing holds the screw');
  // a screw through a clearance plate into 16 ga tapped sheet: 1.2 threads
  feats = [plate('a', 6, 4, 0.25, [{ c: [2, 2], d: 0.281 }], T), plate('b', 6, 4, T, [{ c: [2, 2], d: 0.201 }], 0)];
  await model(feats);
  let at2 = await holeEdge(1, 'a', 2, 2, 0.25 + T);
  r = await fab([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 0.5 }, [at2])]);
  assert.equal(r.of('engagement', 'warn').length, 1);
  assert.match(r.of('engagement')[0].text, /only 0\.060" of thread in the tapped hole/);
  assert.deepEqual(r.of('interference'), [], 'a screw in its tapped hole is not an interference');
  // into a 1/2 block with no hole
  feats = [plate('a', 6, 4, 0.25, [{ c: [2, 2], d: 0.281 }], 0.5), plate('b', 6, 4, 0.5, [], 0)];
  await model(feats);
  at2 = await holeEdge(1, 'a', 2, 2, 0.75);
  r = await fab([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 0.75 }, [at2])]);
  assert.equal(r.of('engagement')[0].title, 'No hole for the screw');
  assert.deepEqual(r.of('interference'), []);
});

test('interference: overlapping bodies are found in time-boxed batches; touching ones are not', async () => {
  let r = await fab([plate('a', 4, 4, 1), plate('b', 4, 4, 1, [], 0.5, 2)]);
  assert.equal(r.of('interference').length, 1);
  assert.match(r.of('interference')[0].text, /a and b overlap \(4\.000 cu in\)/);
  near(r.of('interference')[0].at[0], 3, 1e-6);
  r = await fab([plate('a', 4, 4, 1), plate('b', 4, 4, 1, [], 1), plate('c', 4, 4, 1, [], 0, 4)]);
  assert.deepEqual(r.of('interference'), [], 'stacked and side by side blocks only touch');
  assert.ok(r.calls >= 2, 'a zero budget still makes progress one pair per call');
});
