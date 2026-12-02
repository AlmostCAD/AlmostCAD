// Dual duct terminals (round 7: a lab renovation's boxes each take a cold deck and a hot deck inlet off the corridor's
// two mains - TAKEOFF's box had one inlet, and its PROPERTIES only said its values) and a new branch tapping an existing
// main (the drawing's point of connection: its tap collar made). Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, boxInlets } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { connect, setBox, setEnd, endKind, boxPort, disconnectPicked } from '../src/takeoff/edit.js';
import { materialList, itemInfo } from '../src/takeoff/engine.js';
import { netFromJob, jobFromNet } from '../src/takeoff/netConvert.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
const box = (j, tag) => j.vavs.find((v) => v.tag === tag);
const solved = (j) => solveHeights(j, { standards: STD }).job;
const model = (j) => buildModel(solved(j), { standards: STD });
const checks = (j) => { const s = solved(j); return runChecks(s, buildModel(s, { standards: STD }), { standards: STD }); };
const list = (j) => { const s = solved(j); return materialList(s, buildModel(s, { standards: STD })); };
const again = (j) => normalizeJob(jobToDesign(j), { standards: STD });

// a dual duct terminal DD-1 (8" cold deck, 6" hot deck, 600 cfm) at (20, 10) ft, its air going east; a 8" cold deck duct
// CD-1 from the west to it, a 6" hot deck duct HD-1 laid beside it, not on it yet; its 12x10 discharge SA-1 east to a cap
const J = () => normalizeJob({
  job: 'Dual duct', z: { ceil: 9, joist: 13 },
  vavs: [{ tag: 'DD-1', cfm: 600, inlet: '8"', inlet_hot: 6, xy: [20, 10], dir: [1, 0] }],
  runs: [
    { id: 'CD-1', sys: 'SA', pts: [[5, 10.5], [18, 10.5]], sizes: [[8]], start: { k: 'open', existing: true, tap_existing: true }, end: { k: 'vav_in', tag: 'DD-1' } },
    { id: 'HD-1', sys: 'SA', pts: [[5, 8], [16, 8]], sizes: [[6]], start: { k: 'open', existing: true, tap_existing: true }, end: { k: 'open' } },
    { id: 'SA-1', sys: 'SA', pts: [[22, 10], [34, 10]], sizes: [[12, 10]], start: { k: 'vav_out', tag: 'DD-1' }, end: { k: 'cap' } },
  ],
}, { standards: STD });

test('a dual duct terminal is read with its two inlets (an inch-marked schedule size too) and saved with them', () => {
  const j = J();
  const v = box(j, 'DD-1');
  assert.equal(v.dual, true);
  assert.equal(v.inlet, 8, 'the schedule\'s 8" read as 8');
  assert.equal(v.inletHot, 6);
  const k = again(j);
  assert.equal(box(k, 'DD-1').dual, true);
  assert.equal(box(k, 'DD-1').inletHot, 6);
  assert.equal(run(k, 'CD-1').start.tapExisting, true, 'the tap on existing duct saved');
});

test('the hot deck duct goes on its own inlet beside the cold deck\'s; CHECK wants both; the list counts the terminal', () => {
  const j = J();
  assert.ok(checks(j).some((p) => p.key === 'vavhot:DD-1' && p.text === 'DD-1 has no hot deck inlet'));
  assert.ok(!checks(j).some((p) => p.key === 'vavin:DD-1'), 'its cold deck has CD-1');
  // its port: to the right of the air's way in, the two inlets' spacing (7" + 3") from the cold deck's
  const port = boxPort(j, box(j, 'DD-1'), 'hot');
  assert.deepEqual(port.map((x) => Math.round(x * 100) / 100), [216, 116], 'beside the cold deck at y 126');
  const res = connect(j, { run: 'HD-1', which: 'end' }, { vav: 'DD-1', side: 'hot' });
  assert.ok(res.ok, res.why);
  assert.deepEqual(run(j, 'HD-1').end, { k: 'vav_in', tag: 'DD-1', deck: 'hot' });
  const ins = boxInlets(j, 'DD-1');
  assert.equal(ins.cold.id, 'CD-1');
  assert.equal(ins.hot.id, 'HD-1');
  assert.ok(!checks(j).some((p) => p.key === 'vavhot:DD-1' || p.key === 'vavin:DD-1'));
  // the model: two round inlets into one wider casing
  const part = model(j).parts.find((p) => p.kind === 'vav');
  assert.equal(part.dual, true);
  // (heights hang it by its own casing - 12" tall for two 8" inlets - under the structure, not a single duct box's 10")
  assert.equal(part.casing.h, 12);
  assert.ok(part.z + part.casing.h / 2 <= 13 * 12 + 0.01, `its top ${part.z + part.casing.h / 2} under the structure`);
  assert.ok(!checks(j).some((p) => /DD-1 runs into the structure/.test(p.text)));
  assert.deepEqual(part.inlets.map((i) => [i.deck, i.dia]), [['cold', 8], ['hot', 6]]);
  assert.ok(part.casing.w >= 8 + 6 + 8, 'room for both inlets');
  assert.ok(Math.abs(part.inlets[1].at[1] - 116) < 0.01 && Math.abs(part.inlets[0].at[1] - 126) < 0.01, 'each where its duct ends');
  // the list and the row
  assert.deepEqual(list(j).filter((r) => r.group === 'VAV boxes').map((r) => [r.item, r.size, r.qty]), [['Dual duct terminal', '8" / 6" inlets', 1]]);
  assert.equal(itemInfo(j, 'vav:DD-1').sub, '600 cfm · 8" cold / 6" hot deck');
  // both mains' taps on existing duct: their collars listed, and said
  assert.deepEqual(list(j).filter((r) => r.item === 'Tap on existing duct').map((r) => [r.size, r.qty]).sort(), [['6Ø', 1], ['8Ø', 1]]);
  assert.ok(checks(j).some((p) => p.key === 'exist:CD-1:start' && p.text === 'CD-1 taps existing duct'));
  // a hot deck duct of another size than its inlet: the reducer onto the hot deck's own 6" (not the cold deck's 8")
  for (const sg of run(j, 'HD-1').segs) sg.size = { shape: 'round', w: 8, d: 8 };
  const red = model(j).pieces.find((p) => p.run === 'HD-1' && p.kind === 'transition' && p.toBox === 'DD-1');
  assert.ok(red, 'a reducer into the hot deck inlet');
  assert.equal(red.sizeB.w, 6);
  // one with no room for a reducer: CHECK says so against the hot deck's size
  run(j, 'HD-1').pts = [[215.5, 116], [216, 116]];
  run(j, 'HD-1').segs = [{ size: { shape: 'round', w: 8, d: 8 } }];
  const p = checks(j).find((x) => x.key === 'inlet:HD-1');
  assert.equal(p?.text, 'HD-1 is 8Ø, DD-1\'s hot deck inlet is 6"');
});

test('the fitting net keeps the hot deck through an edit (written back as it was read)', () => {
  const j = J();
  assert.ok(connect(j, { run: 'HD-1', which: 'end' }, { vav: 'DD-1', side: 'hot' }).ok);
  const net = netFromJob(j);
  const back = jobFromNet(net);
  assert.deepEqual(run(back, 'HD-1').end, { k: 'vav_in', tag: 'DD-1', deck: 'hot' });
  assert.deepEqual(run(back, 'CD-1').end, { k: 'vav_in', tag: 'DD-1' });
  // let go of the box: both inlets open again
  assert.ok(disconnectPicked(j, [{ vav: 'DD-1' }]).ok);
  assert.equal(run(j, 'HD-1').end.k, 'open');
  assert.equal(run(j, 'CD-1').end.k, 'open');
});

test('a box\'s own values: tag, cfm, inlet, dual duct and its hot deck inlet (refused while a hot deck duct is on it)', () => {
  const j = J();
  assert.ok(connect(j, { run: 'HD-1', which: 'end' }, { vav: 'DD-1', side: 'hot' }).ok);
  assert.equal(setBox(j, 'DD-1', { dual: false }).why, 'HD-1 is on DD-1\'s hot deck inlet: disconnect it first');
  assert.ok(setBox(j, 'DD-1', { cfm: 650, inlet: 10, inletHot: 8 }).ok);
  assert.deepEqual([box(j, 'DD-1').cfm, box(j, 'DD-1').inlet, box(j, 'DD-1').inletHot], [650, 10, 8]);
  assert.match(setBox(j, 'DD-1', { inlet: 30 }).why, /4" to 24"/);
  const r = setBox(j, 'DD-1', { tag: 'DD-1A' });
  assert.ok(r.ok, r.why);
  assert.equal(r.tag, 'DD-1A');
  assert.equal(run(j, 'CD-1').end.tag, 'DD-1A');
  assert.equal(run(j, 'HD-1').end.tag, 'DD-1A');
  assert.equal(run(j, 'SA-1').start.tag, 'DD-1A');
  // a single duct box takes no hot deck: refused, said how
  const k = J();
  assert.ok(setBox(k, 'DD-1', { dual: false }).ok);
  assert.equal(box(k, 'DD-1').inletHot, undefined);
  assert.equal(connect(k, { run: 'HD-1', which: 'end' }, { vav: 'DD-1', side: 'hot' }).why, 'DD-1 is a single duct box: make it a dual duct terminal first (its Dual duct row)');
  assert.match(connect(k, { run: 'HD-1', which: 'end' }, { vav: 'DD-1', side: 'in' }).why, /already has CD-1 on it: disconnect that first \(a dual duct terminal takes two inlets/);
  assert.ok(setBox(k, 'DD-1', { dual: true }).ok);
  assert.ok(connect(k, { run: 'HD-1', which: 'end' }, { vav: 'DD-1', side: 'hot' }).ok);
});

test('an end made a tap on existing duct, and back to meeting it', () => {
  const j = J();
  assert.equal(endKind(run(j, 'CD-1').start), 'tapex');
  assert.ok(setEnd(j, { run: 'SA-1', which: 'end' }, 'tapex').ok);
  assert.deepEqual(run(j, 'SA-1').end, { k: 'open', existing: true, tapExisting: true });
  assert.ok(list(j).some((r) => r.item === 'Tap on existing duct' && r.size === '12×10'));
  assert.ok(setEnd(j, { run: 'SA-1', which: 'end' }, 'existing').ok);
  assert.deepEqual(run(j, 'SA-1').end, { k: 'open', existing: true });
  assert.ok(!list(j).some((r) => r.item === 'Tap on existing duct' && r.size === '12×10'));
});

// a box facing north whose hot deck is on its left (the maker's hand: the drawing's hot deck duct comes in to the west of
// the cold deck's) - DD-2 at (20, 10) ft, 8" and 8", a cold deck duct CD-2 up from the south 6" east of its middle, a hot
// deck duct HD-2 6" west of it
const L = () => normalizeJob({
  job: 'Hand', z: { ceil: 9, joist: 13 },
  vavs: [{ tag: 'DD-2', cfm: 500, inlet: 8, inlet_hot: 8, xy: [20, 10], dir: [0, 1] }],
  runs: [
    { id: 'CD-2', sys: 'SA', pts: [[20.5, 2], [20.5, 8.5]], sizes: [[8]], start: { k: 'open', existing: true, tap_existing: true }, end: { k: 'open' } },
    { id: 'HD-2', sys: 'SA', pts: [[19.5, 2], [19.5, 8.5]], sizes: [[8]], start: { k: 'open', existing: true, tap_existing: true }, end: { k: 'open' } },
  ],
}, { standards: STD });

test('a dual duct terminal\'s hot deck on the side its duct comes in on (no zig-zag across the cold deck), kept, and its row', () => {
  const j = L();
  assert.ok(connect(j, { run: 'CD-2', which: 'end' }, { vav: 'DD-2', side: 'in' }).ok);
  assert.equal(box(j, 'DD-2').hotSide, 'left', 'its cold deck came in on its right');
  assert.ok(connect(j, { run: 'HD-2', which: 'end' }, { vav: 'DD-2', side: 'hot' }).ok);
  const hd = run(j, 'HD-2');
  assert.equal(hd.pts.length, 2, 'straight in: no lead across to the right');
  assert.deepEqual(hd.pts[1].map((v) => Math.round(v * 10) / 10), [234.5, 102], 'beside the cold deck\'s, where both were drawn');
  assert.deepEqual(run(j, 'CD-2').pts[1].map((v) => Math.round(v * 10) / 10), [245.5, 102]);
  const part = model(j).parts.find((p) => p.kind === 'vav');
  assert.ok(part.inlets[1].at[0] < part.inlets[0].at[0], 'the hot deck inlet west of the cold deck\'s');
  assert.equal(box(again(j), 'DD-2').hotSide, 'left', 'saved');
  assert.equal(setBox(j, 'DD-2', { hotSide: 'right' }).why, 'CD-2 and HD-2 say which side: its hot deck is where HD-2 ends');
  // its discharge read from inside the box (the reading's duct starts at its middle): out of it a casing's length (25")
  // after its inlets, not 4 ft
  j.runs.push({ id: 'SA-2', sys: 'SA', pts: [[240, 108], [240, 240]], segs: [{ size: { shape: 'round', w: 12, d: 12 }, z: null }], start: { k: 'open' }, end: { k: 'cap' }, zAuto: true });
  assert.ok(connect(j, { run: 'SA-2', which: 'start' }, { vav: 'DD-2', side: 'out' }).ok);
  assert.deepEqual(run(j, 'SA-2').pts[0].map((v) => Math.round(v * 10) / 10), [240, 127]);
  const pt = model(j).parts.find((p) => p.kind === 'vav');
  assert.ok(Math.abs(pt.outlet[1] - pt.inletStart[1] - 25) < 0.01, 'the box 25" from its inlets to its outlet');
  // the hot deck's duct alone, on the left: the cold deck's inlet drawn on the right of it
  const k = L();
  assert.ok(connect(k, { run: 'HD-2', which: 'end' }, { vav: 'DD-2', side: 'hot' }).ok);
  assert.equal(box(k, 'DD-2').hotSide, 'left');
  const p2 = model(k).parts.find((p) => p.kind === 'vav');
  assert.deepEqual(p2.inlets.map((i) => Math.round(i.at[0] * 10) / 10), [245.5, 234.5]);
  // set by hand while one deck has its duct
  assert.ok(setBox(k, 'DD-2', { hotSide: 'right' }).ok);
  assert.equal(box(k, 'DD-2').hotSide, undefined);
  assert.match(setBox(J(), 'DD-1', { hotSide: 'up' }).why, /right or the left/);
});

test('a duct drawn to a box\'s face a little off its inlet: its last straight kept square (the bend before slides)', () => {
  const j = L();
  // CD-2 from the east, then north to the box 1" east of its cold deck's inlet line
  run(j, 'CD-2').pts = [[276, 48], [246.5, 48], [246.5, 102]];
  run(j, 'CD-2').segs = [{ size: { shape: 'round', w: 8, d: 8 }, z: null }, { size: { shape: 'round', w: 8, d: 8 }, z: null }];
  assert.ok(connect(j, { run: 'CD-2', which: 'end' }, { vav: 'DD-2', side: 'in' }).ok);
  const p = run(j, 'CD-2').pts.map((q) => q.map((v) => Math.round(v * 10) / 10));
  assert.deepEqual(p, [[276, 48], [245.5, 48], [245.5, 102]], 'square: its bend moved over with it');
});

test('a duct drawn straight up to a box a little off its inlet: the whole straight goes over with its end (no slant), a free start with it', () => {
  const j = L();
  // CD-2 straight north 1/2" east of its cold deck inlet; HD-2 straight north 1/2" west of its hot deck inlet, with a
  // point in its middle (the heights split lines there)
  run(j, 'HD-2').pts = [[234, 24], [234, 60], [234, 102]];
  run(j, 'HD-2').segs = [{ size: { shape: 'round', w: 8, d: 8 }, z: null }, { size: { shape: 'round', w: 8, d: 8 }, z: null }];
  assert.ok(connect(j, { run: 'CD-2', which: 'end' }, { vav: 'DD-2', side: 'in' }).ok);
  assert.ok(connect(j, { run: 'HD-2', which: 'end' }, { vav: 'DD-2', side: 'hot' }).ok);
  const xs = (id) => [...new Set(run(j, id).pts.map((q) => Math.round(q[0] * 10) / 10))];
  assert.deepEqual(xs('CD-2'), [boxPort(j, box(j, 'DD-2'), 'in')[0]], 'the cold deck straight, on its inlet');
  assert.deepEqual(xs('HD-2'), [boxPort(j, box(j, 'DD-2'), 'hot')[0]], 'the hot deck straight, on its inlet, all its points');
  // a start on a unit does not move: left as it was (the end still goes on the port)
  const k = L();
  run(k, 'CD-2').start = { k: 'drop', grille: 'X' };
  const s0 = run(k, 'CD-2').pts[0].slice();
  assert.ok(connect(k, { run: 'CD-2', which: 'end' }, { vav: 'DD-2', side: 'in' }).ok);
  assert.deepEqual(run(k, 'CD-2').pts[0], s0);
});

test('a duct into a box after a 30-degree offset a little off its inlet: the bend slides along the offset, the last leg square', () => {
  const j = L();
  // CD-2 north, a jog 30 degrees off north over 30", north into the box 0.6" west of its cold deck's inlet
  const port = boxPort(j, box(j, 'DD-2'), 'in');
  const x1 = port[0] - 0.6;
  const x0 = x1 - 30 * Math.tan(Math.PI / 6);
  run(j, 'CD-2').pts = [[x0, 24], [x0, 50], [x1, 50 + 30], [x1, 102]];
  run(j, 'CD-2').segs = [0, 1, 2].map(() => ({ size: { shape: 'round', w: 8, d: 8 }, z: null }));
  assert.ok(connect(j, { run: 'CD-2', which: 'end' }, { vav: 'DD-2', side: 'in' }).ok);
  const p = run(j, 'CD-2').pts;
  const n = p.length;
  assert.ok(Math.abs(p[n - 1][0] - p[n - 2][0]) < 0.01, 'the last leg square to the box');
  const ang = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
  assert.ok(Math.abs(ang(p[n - 3], p[n - 2]) - ang([x0, 50], [x1, 80])) < 0.01, 'the offset keeps its slope');
  assert.deepEqual(p[0], [x0, 24], 'its start stays');
});
