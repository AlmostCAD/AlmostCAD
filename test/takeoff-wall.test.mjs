// What a duct is made of, from its label (round 7): a plan's "60X12 SA-AL" is aluminum, "20X20 SA-AL-DW" aluminum and
// double wall, "12x10 SA LINED" lined. AlmostTakeoff reads it into the takeoff (the line's material, each piece's wall);
// AlmostCAD TAKEOFF keeps it through its edits, sets it in PROPERTIES, lists it apart (a shop prices it apart) and tells
// AlmostCAM (a lined piece's 1" liner; a double wall piece's special note). Made-up jobs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { madeOfRun } from '../src/jdtakeoff/engine/exports.js';
import { normalizeJob, jobToDesign, pieceWall } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { setWall, splitAt, connect, drawDuct, setFitWall } from '../src/takeoff/edit.js';
import { materialList, takeoffCsv } from '../src/takeoff/engine.js';
import { jductcamFromJob } from '../src/takeoff/jductcam.js';
import { openNet } from '../src/takeoff/fittingModel.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const solved = (j) => solveHeights(j, { standards: STD }).job;
const model = (j) => buildModel(solved(j), { standards: STD });
const run = (j, id) => j.runs.find((r) => r.id === id);

test('the engine: a run is made of what its labels say - the most of them for its material, each piece its wall, carried on at the same size', () => {
  // stretches 0..3: 20x20 "SA-AL-DW" (labelled), 20x20 (no label), 60x12 "SA-AL" (labelled), 60x12 (no label)
  const st = [
    { label: '20X20 SA-AL-DW', mat: 'aluminum', wall: 'double' }, {}, { label: '60X12 SA-AL', mat: 'aluminum' }, {},
  ];
  const sz = (w, d) => ({ shape: 'rect', w, d });
  const r = { raw: { stretches: [0, 1, 2, 3], parts: [[0], [1], [2], [3]] }, sizes: [sz(20, 20), sz(20, 20), sz(60, 12), sz(60, 12)] };
  assert.deepEqual(madeOfRun(st, r), { mat: 'aluminum', walls: ['double', 'double', null, null] }, 'double wall where its label says, on to the size change');
  // the same run turned round: its pieces' walls turn with it
  const t = { ...r, sizes: r.sizes.slice().reverse(), flip: true };
  assert.deepEqual(madeOfRun(st, t).walls, [null, null, 'double', 'double']);
  // no label says: nothing
  assert.deepEqual(madeOfRun([{}, {}], { raw: { stretches: [0, 1] }, sizes: [sz(12, 10), sz(12, 10)] }), { mat: null, walls: [null, null] });
});

// (feet in, inches in the job) an aluminum supply line S read from "20X20 SA-AL-DW" then "60X12 SA-AL": its first
// piece double wall; a galvanized return R
const D = () => normalizeJob({
  job: 'Walls', z: { ceil: 10, joist: 14 },
  runs: [
    { id: 'S', sys: 'SA', pts: [[0, 0], [10, 0], [30, 0]], sizes: [[20, 20], [60, 12]], walls: ['double', null], fab: { material: 'aluminum' }, start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'R', sys: 'RA', pts: [[0, 20], [20, 20]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
  ],
}, { standards: STD });

test('the takeoff reads each piece\'s wall and the line\'s material, and writes them back out', () => {
  const j = D();
  const s = run(j, 'S');
  assert.deepEqual(s.segs.map((x) => x.wall || null), ['double', null]);
  assert.equal(s.fab?.material, 'aluminum');
  assert.ok(!run(j, 'R').segs.some((x) => x.wall), 'single wall: nothing kept');
  const d = jobToDesign(j);
  assert.deepEqual(d.runs.find((r) => r.id === 'S').walls, ['double', null]);
  assert.equal(d.runs.find((r) => r.id === 'R').walls, undefined, 'single wall all along: not written');
  // a wall nobody knows is not kept
  const k = normalizeJob({ job: 'x', runs: [{ id: 'Q', sys: 'SA', pts: [[0, 0], [5, 0]], sizes: [[10, 8]], walls: ['triple'], start: { k: 'cap' }, end: { k: 'cap' } }] }, { standards: STD });
  assert.ok(!run(k, 'Q').segs[0].wall);
});

test('a piece\'s wall stays through the fitting net\'s edits: a split, a connect', () => {
  const j = D();
  // split the double wall piece: both halves double wall
  assert.ok(splitAt(j, { run: 'S', kind: 'straight', seg: 0 }, [60, 0]).ok);
  const s = run(j, 'S');
  assert.deepEqual(s.segs.map((x) => x.wall || null), ['double', 'double', null], `after the split: ${JSON.stringify(s.segs.map((x) => x.wall))}`);
  // through the net and back (an edit that reads the takeoff as a fitting net)
  assert.ok(connect(j, { run: 'R', which: 'end' }, { run: 'S', point: [300, 0] }).ok);
  assert.deepEqual(run(j, 'S').segs.map((x) => x.wall || null).filter(Boolean), ['double', 'double'], 'still double wall where it was');
  assert.doesNotThrow(() => openNet(j));
});

test('duct drawn on from a line\'s end keeps its wall (double wall on from double wall; single on from single)', () => {
  const j = D();
  // S starts double wall (its first straight) and ends single: on from its start, double; on from its end, single
  assert.ok(drawDuct(j, [[0, 0], [-120, 0]], { size: { shape: 'rect', w: 20, d: 20 }, sys: 'SA', from: { run: 'S', which: 'start' } }).ok);
  // (drawn on from its start, the line was turned round: its single wall end is where it starts now)
  let s = run(j, 'S');
  const far = s.pts[0][0] > 300 ? 'start' : 'end';
  const at = (k) => s.segs.findIndex((g, i) => Math.min(s.pts[i][0], s.pts[i + 1][0]) < k && Math.max(s.pts[i][0], s.pts[i + 1][0]) > k);
  assert.equal(s.segs[at(-60)].wall, 'double', 'carried on from the double wall start');
  assert.ok(drawDuct(j, [[360, 0], [480, 0]], { size: { shape: 'rect', w: 60, d: 12 }, sys: 'SA', from: { run: 'S', which: far } }).ok);
  s = run(j, 'S');
  assert.ok(!s.segs[at(420)].wall, 'carried on from the single wall end');
});

test('PROPERTIES sets a straight\'s wall or a whole line\'s', () => {
  const j = D();
  assert.ok(setWall(j, [{ run: 'R', seg: 0 }], 'lined').ok);
  assert.equal(run(j, 'R').segs[0].wall, 'lined');
  assert.ok(setWall(j, [{ run: 'S' }], null).ok, 'the whole line single wall');
  assert.ok(!run(j, 'S').segs.some((x) => x.wall));
  assert.equal(setWall(j, [{ run: 'S' }], 'triple').ok, false, 'not a wall');
});

test('the takeoff list prices them apart; the CSV says a line\'s material and wall; AlmostCAM is told', () => {
  const j = D();
  const m = model(j);
  const list = materialList(j, m);
  const items = list.filter((r) => r.group === 'Duct').map((r) => `${r.item} ${r.size}`);
  assert.ok(items.includes('Straight duct (aluminum, double wall) 20×20'), items.join(' | '));
  assert.ok(items.includes('Straight duct (aluminum) 60×12'));
  assert.ok(items.includes('Straight duct 24×12'), 'plain galvanized single wall: as before');
  assert.ok(list.some((r) => r.group === 'Fittings' && /^Transition \(aluminum/.test(r.item)), 'the transition between them: aluminum');
  // the pieces' own wall
  const st = m.pieces.find((p) => p.run === 'S' && p.kind === 'straight' && p.seg === 0);
  assert.equal(pieceWall(j, st), 'double');
  const csv = takeoffCsv(j, m, ['run:S', 'run:R']).split('\r\n');
  assert.ok(csv.some((l) => l.startsWith('S,') && l.endsWith(',Aluminum,DW / SW')), csv.join('\n'));
  assert.ok(csv.some((l) => l.startsWith('R,') && l.endsWith(',,')), 'a plain line: blank');
  // AlmostCAM: the double wall pieces carry the note, said once for the line; a lined piece its liner
  setWall(j, [{ run: 'R', seg: 0 }], 'lined');
  const out = jductcamFromJob(solved(j), { standards: STD });
  const s = out.items.filter((i) => i.piece === 'S');
  assert.ok(s.some((i) => i.special === 'DOUBLE WALL' && i.width === 20), 'the 20x20 pieces: DOUBLE WALL');
  assert.ok(s.filter((i) => i.width === 60 && i.type === 'straight_rect').every((i) => !i.special), 'the 60x12: not');
  assert.ok(s.every((i) => i.material === 'aluminum'), 'all aluminum');
  assert.equal(out.specials.filter((x) => /DOUBLE WALL/.test(x._special)).length, 1, 'said once for the line');
  assert.ok(out.items.filter((i) => i.piece === 'R').every((i) => i.liner === '1" liner'), 'the lined return: its liner');
});

test('an elbow or a transition with a wall of its own (the 45 of a single wall main beside double wall)', () => {
  // L: double wall 20x20, then a turn onto single wall 20x20 - the elbow took the double wall of the duct before it
  const j = normalizeJob({ job: 'w', z: { ceil: 10, joist: 14 }, runs: [{ id: 'L', sys: 'SA', pts: [[0, 0], [10, 0], [10, 10]], sizes: [[20, 20], [20, 20]], walls: ['double', null], start: { k: 'cap' }, end: { k: 'cap' } }] }, { standards: STD });
  const elbow = () => model(j).pieces.find((p) => p.run === 'L' && p.kind === 'elbow');
  assert.equal(pieceWall(j, elbow()), 'double', 'its duct\'s (the one before it)');
  assert.ok(setFitWall(j, { run: 'L', kind: 'elbow', vtx: 1 }, 'single').ok);
  assert.equal(pieceWall(j, elbow()), null, 'single wall of its own');
  assert.equal(run(j, 'L').segs[0].wall, 'double', 'its ducts keep theirs');
  // saved and read back
  const back = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(j))), { standards: STD });
  assert.equal(back.runs[0].fit?.[1]?.wall, 'single');
  // back to its duct's
  assert.ok(setFitWall(j, { run: 'L', kind: 'elbow', vtx: 1 }, null).ok);
  assert.equal(pieceWall(j, elbow()), 'double');
  assert.equal(setFitWall(j, { run: 'L', kind: 'elbow', vtx: 0 }, 'single').ok, false, 'no fitting at an end');
  assert.equal(setFitWall(j, { run: 'L', kind: 'elbow', vtx: 1 }, 'triple').ok, false);
});
