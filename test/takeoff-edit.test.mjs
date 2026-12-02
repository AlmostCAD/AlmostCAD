// Tests for src/takeoff/edit.js: TAKEOFF's fitting by fitting edits. Made-up jobs (design shape, feet in; the job in
// inches), checked through AlmostCAD's own model of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, parseSize } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import {
  refOf, sameRef, refItem, attachments, resize, move, setAngle, setLength, setElbowType, setOffsetAngle, setElevation,
  splitAt, deletePieces, partId, flexBack, disconnectPicked, connect, pasteLines, extend, addBranch, copyLines, setSystem, tidyAuto, releaseHeights, freeId, setFittingType, setFittingValue, addAccessory,
} from '../src/takeoff/edit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const nearPt = (p, q, tol, what = '') => p.forEach((v, i) => near(v, q[i], tol, `${what}[${i}]`));
// an L-shaped main (an elbow at (20, 0) ft), a branch tapped on its first leg, a diffuser fed from the branch, a box
const D = () => normalizeJob({
  job: 'Edits', z: { ceil: 8, joist: 11.667 },
  air_types: { A: 'TITUS TMS 24x24, 8" neck' },
  runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [20, 15]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'vav_in', tag: 'V1' } },
    { id: 'B', sys: 'SA', pts: [[10, 0], [10, -8]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
    { id: 'O', sys: 'SA', pts: [[20, 18], [20, 28]], sizes: [[14, 10]], start: { k: 'vav_out', tag: 'V1' }, end: { k: 'cap' } },
  ],
  vavs: [{ tag: 'V1', xy: [20, 16.5], inlet: 10, dir: [0, 1] }],
  terminals: [{ tag: 'D1', type: 'A', xy: [12, -6], cfm: 200, feed: { run: 'B', tap: [10, -5], path: [[11, -5]] } }],
}, { standards: STD });
const job = () => solveHeights(D(), { standards: STD }).job;
const run = (j, id) => j.runs.find((r) => r.id === id);
const model = (j) => buildModel(j, { standards: STD });
// (the square-to-round into a box's round inlet is put in on its own since 2026-10-27: counted apart)
const piecesOf = (j, id, kind) => model(j).pieces.filter((p) => p.key === `run:${id}` && p.kind === kind && !p.toBox);

test('edit: a picked piece is a reference to its run, vertex, segment or end', () => {
  const j = job();
  const m = model(j);
  const el = m.pieces.find((p) => p.key === 'run:M' && p.kind === 'elbow');
  assert.deepEqual(refOf(el, 'run:M'), { run: 'M', kind: 'elbow', vtx: 1 });
  const st = m.pieces.find((p) => p.key === 'run:M' && p.kind === 'straight' && p.seg === 1);
  assert.deepEqual(refOf(st, 'run:M'), { run: 'M', kind: 'straight', seg: 1 });
  const cap = m.pieces.find((p) => p.key === 'run:M' && p.kind === 'cap');
  assert.deepEqual(refOf(cap, 'run:M'), { run: 'M', kind: 'cap', which: 'start' });
  const tap = m.pieces.find((p) => p.key === 'run:B' && p.kind === 'collar');
  assert.deepEqual(refOf(tap, 'run:B'), { run: 'B', kind: 'collar', which: 'start' });
  assert.deepEqual(refOf(null, 'run:M'), { run: 'M', kind: 'line' });
  assert.deepEqual(refOf(null, 'vav:V1'), { vav: 'V1' });
  assert.deepEqual(refOf(null, 'terminal:D1', { base: 'flex' }), { terminal: 'D1', part: 'flex' });
  const ro = m.pieces.find((p) => p.key === 'terminal:D1');
  assert.deepEqual(refOf(ro, 'terminal:D1'), { terminal: 'D1', part: 'runout' });
  assert.ok(sameRef({ run: 'M', kind: 'elbow', vtx: 1 }, { run: 'M', kind: 'elbow', vtx: 1 }));
  assert.ok(!sameRef({ run: 'M', kind: 'elbow', vtx: 1 }, { run: 'M', kind: 'elbow', vtx: 2 }));
  assert.equal(refItem({ run: 'M', kind: 'elbow', vtx: 1 }), 'run:M');
  assert.equal(refItem({ vav: 'V1' }), 'vav:V1');
  assert.equal(freeId(j, 'M'), 'M-2');
});

test('edit: a new size on a straight changes its stretch; transitions come on their own', () => {
  const j = job();
  assert.equal(piecesOf(j, 'M', 'transition').length, 0);
  assert.ok(resize(j, { run: 'M', kind: 'straight', seg: 1 }, parseSize('16x12')).ok);
  assert.deepEqual(run(j, 'M').segs[1].size, { shape: 'rect', w: 16, d: 12 });
  assert.deepEqual(run(j, 'M').segs[0].size, { shape: 'rect', w: 20, d: 12 });
  assert.equal(piecesOf(j, 'M', 'transition').length, 1, 'a transition where the size changes');
  // an elbow's two legs; a whole line; a bad size
  resize(j, { run: 'M', kind: 'elbow', vtx: 1 }, parseSize('18x12'));
  assert.ok(run(j, 'M').segs.every((s) => s.size.w === 18));
  resize(j, { run: 'B', kind: 'line' }, parseSize('8Ø'));
  assert.equal(run(j, 'B').segs[0].size.shape, 'round');
  assert.equal(resize(j, { run: 'B', kind: 'line' }, null).ok, false);
});

test('edit: moving a straight stretches the ducts beside it; a branch on it follows', () => {
  const j = job();
  // move M's first leg 2 ft north: both its points move, the leg after the elbow gets shorter
  assert.ok(move(j, [{ run: 'M', kind: 'straight', seg: 0 }], [0, 24, 0]).ok);
  const m = run(j, 'M');
  nearPt(m.pts[0], [0, 24], 1e-9);
  nearPt(m.pts[1], [240, 24], 1e-9);
  nearPt(m.pts[2], [240, 180], 1e-9, 'the far end stays');
  // the branch's tap moved with the main; its far end stayed
  const b = run(j, 'B');
  nearPt(b.pts[0], [120, 24], 1e-6);
  nearPt(b.pts[1], [120, -96], 1e-9);
  assert.equal(b.start.on, 'M');
  // the diffuser's spin-in stays on the branch
  const d = j.terminals[0];
  assert.equal(d.feed.run, 'B');
  near(d.feed.tap[0], 120, 1e-6);
});

test('edit: moving a piece up or down makes offsets and keeps that run\'s heights', () => {
  const j = job();
  const z0 = run(j, 'M').segs[0].z;
  assert.ok(move(j, [{ run: 'M', kind: 'straight', seg: 0 }], [0, 0, -6]).ok);
  const m = run(j, 'M');
  assert.equal(m.segs[0].z, z0 - 6);
  assert.equal(m.segs[1].z, z0);
  assert.equal(m.fixedZ, true);
  assert.equal(piecesOf(j, 'M', 'transition').filter((p) => p.offset).length, 1, 'one offset where it meets what stayed');
  // a box moves whole, its ducts' ends with it
  move(j, [{ vav: 'V1' }], [12, 0, 0]);
  near(j.vavs[0].xy[0], 252, 1e-9);
  near(run(j, 'M').pts[2][0], 252, 1e-9);
  near(run(j, 'O').pts[0][0], 252, 1e-9);
  // a diffuser moves; its spin-in stays on the branch (the flex takes up the difference)
  move(j, [{ terminal: 'D1' }], [6, 6, 0]);
  nearPt(j.terminals[0].xy, [150, -66], 1e-9);
  // a tap slides its branch along the main only
  const jb = job();
  move(jb, [{ run: 'B', kind: 'collar', which: 'start' }], [12, 30, 0]);
  nearPt(run(jb, 'B').pts[0], [132, 0], 1e-9);
  nearPt(run(jb, 'B').pts[1], [132, -96], 1e-9);
});

test('edit: an elbow turned to a new angle swings the duct after it, and what hangs on it', () => {
  const j = job();
  assert.ok(setAngle(j, { run: 'M', kind: 'elbow', vtx: 1 }, 45).ok);
  const m = run(j, 'M');
  const v = [m.pts[2][0] - m.pts[1][0], m.pts[2][1] - m.pts[1][1]];
  near(Math.atan2(v[1], v[0]) * 180 / Math.PI, 45, 1e-6);
  near(Math.hypot(v[0], v[1]), 180, 1e-6, 'the leg keeps its length');
  // the box and its discharge came round with it
  const o = run(j, 'O');
  near(Math.hypot(o.pts[0][0] - m.pts[2][0], o.pts[0][1] - m.pts[2][1]), 36, 1e-6);
  assert.equal(setAngle(j, { run: 'M', kind: 'straight', seg: 0 }, 45).ok, false);
  assert.equal(model(j).pieces.find((p) => p.key === 'run:M' && p.kind === 'elbow').angle * 180 / Math.PI | 0, 45);
});

test('edit: a straight\'s new length moves the duct after it along', () => {
  const j = job();
  const st = piecesOf(j, 'M', 'straight').find((p) => p.seg === 1);
  const cur = Math.hypot(st.b[0] - st.a[0], st.b[1] - st.a[1]);
  assert.ok(setLength(j, { run: 'M', kind: 'straight', seg: 1 }, cur + 24, { current: cur }).ok);
  nearPt(run(j, 'M').pts[2], [240, 204], 1e-9);
  near(j.vavs[0].xy[1], 16.5 * 12 + 24, 1e-9, 'the box rides on the end');
  nearPt(run(j, 'O').pts[0], [240, 18 * 12 + 24], 1e-9);
  const st2 = piecesOf(j, 'M', 'straight').find((p) => p.seg === 1);
  near(Math.hypot(st2.b[0] - st2.a[0], st2.b[1] - st2.a[1]), cur + 24, 0.01);
});

test('edit: an elbow\'s type and an offset\'s slope are kept on its vertex', () => {
  const j = job();
  assert.equal(piecesOf(j, 'M', 'elbow')[0].mitered, undefined);
  setElbowType(j, { run: 'M', kind: 'elbow', vtx: 1 }, 'mitered');
  assert.equal(piecesOf(j, 'M', 'elbow')[0].mitered, true);
  setElbowType(j, { run: 'M', kind: 'elbow', vtx: 1 }, 'radius');
  assert.ok(!piecesOf(j, 'M', 'elbow')[0].mitered);
  // an offset made by a height change, then sloped at 30 degrees: longer
  const k = splitAt(j, { run: 'M', kind: 'straight', seg: 0 }, [60, 0]).vtx;
  setElevation(j, [{ run: 'M', kind: 'straight', seg: k }], 100, { at: 'bottom' });
  const off = () => piecesOf(j, 'M', 'transition').find((p) => p.offset && p.seg === k);
  const l45 = off().length;
  setOffsetAngle(j, { run: 'M', kind: 'offset', vtx: k }, 30);
  assert.ok(off().length > l45 * 1.5, `${off().length} vs ${l45}`);
  assert.equal(setOffsetAngle(j, { run: 'M', kind: 'offset', vtx: k }, 2).ok, false);
});

test('edit: heights set by bottom, top or middle; handed back to AlmostCAD', () => {
  const j = job();
  setElevation(j, [{ run: 'B', kind: 'line' }], 110, { at: 'bottom' });
  assert.equal(run(j, 'B').segs[0].z, 114);
  setElevation(j, [{ run: 'B', kind: 'line' }], 130, { at: 'top' });
  assert.equal(run(j, 'B').segs[0].z, 126);
  assert.equal(run(j, 'B').fixedZ, true);
  // AlmostCAD keeps it through a new solve, until it is handed back
  assert.equal(solveHeights(j, { standards: STD }).job.runs.find((r) => r.id === 'B').segs[0].z, 126);
  releaseHeights(j, ['B']);
  assert.notEqual(solveHeights(j, { standards: STD }).job.runs.find((r) => r.id === 'B').segs[0].z, 126);
});

test('edit: deleting a straight cuts the run in two; what hung on the part that went comes off', () => {
  const j = job();
  const st = piecesOf(j, 'M', 'straight').find((p) => p.seg === 0);
  const res = deletePieces(j, [{ run: 'M', kind: 'straight', seg: 0 }], () => st);
  assert.ok(res.ok);
  // the cap end before it had no fitting: nothing left before the cut - the rest keeps the line's name (round 7: the
  // part left was a new line, SA-1b, with SA-1 gone), starting at the elbow, open
  assert.deepEqual(res.made, []);
  assert.ok(!res.gone.includes('M'));
  const b = run(j, 'M');
  assert.equal(b.start.k, 'open');
  assert.equal(b.end.k, 'vav_in');
  assert.ok(b.pts.every((p, i) => !i || Math.hypot(p[0] - b.pts[i - 1][0], p[1] - b.pts[i - 1][1]) > 0.5), `no straight of no length: ${JSON.stringify(b.pts)}`);
  assert.equal(b.segs.length, b.pts.length - 1);
  // the branch was tapped on the straight that went: its end is open now
  assert.equal(run(j, 'B').start.k, 'open');
  assert.ok(j.order.some((e) => e.kind === 'run' && e.id === 'M'));
  assert.ok(!j.runs.some((r) => r.id === 'Mb'));
});

test('edit: a cut line\'s far part takes the next letter - EA-2b, then EA-2c (round 7: two tees made EA-2bb)', () => {
  const j = { runs: [{ id: 'EA-2' }, { id: 'EA-2b' }, { id: 'SA-D1' }] };
  assert.equal(partId(j, 'EA-2'), 'EA-2c', 'EA-2b is taken');
  assert.equal(partId(j, 'EA-2b'), 'EA-2c');
  assert.equal(partId(j, 'SA-D1'), 'SA-D1b');
  assert.equal(partId({ runs: [] }, 'SA-1A'), 'SA-1Ab', 'a drawing\'s own letter kept');
});

test('edit: a line\'s whole last leg deleted ends the line at its bend - no stub with an elbow left (round 7)', () => {
  const j = normalizeJob({
    job: 'Leg', z: { ceil: 9, joist: 12 },
    runs: [{ id: 'E', sys: 'EA', pts: [[0, 0], [12, 0], [12, 5]], sizes: [[10, 8]], start: { k: 'cap' }, end: { k: 'open' } }],
  }, { standards: STD });
  const st = piecesOf(j, 'E', 'straight').find((p) => p.seg === 1);
  assert.ok(st, 'its last leg built');
  assert.ok(deletePieces(j, [{ run: 'E', kind: 'straight', seg: 1 }], () => st).ok);
  assert.deepEqual(run(j, 'E').pts, [[0, 0], [144, 0]], 'it ends at the bend, the elbow gone with the leg');
  assert.equal(run(j, 'E').end.k, 'open');
});

test('edit: a straight split, the part before the split deleted: the rest keeps the name and no straight of no length', () => {
  const j = job();
  // M: (0,0) -> (240,0) -> (240,180); a split at (100,0) then the first straight (0..100) deleted
  assert.ok(splitAt(j, { run: 'M', kind: 'straight', seg: 0 }, [100, 0]).ok);
  const m = run(j, 'M');
  assert.deepEqual(m.pts[1], [100, 0]);
  const res = deletePieces(j, [{ run: 'M', kind: 'straight', seg: 0 }], () => null);
  assert.ok(res.ok);
  const left = run(j, 'M');
  assert.ok(left, 'M is still there');
  assert.deepEqual(left.pts[0], [100, 0], 'it starts where it was split');
  assert.ok(left.pts.every((p, i) => !i || Math.hypot(p[0] - left.pts[i - 1][0], p[1] - left.pts[i - 1][1]) > 0.5), `no straight of no length: ${JSON.stringify(left.pts)}`);
  assert.equal(left.segs.length, left.pts.length - 1);
});

test('edit: the first straight, elbow and part of the next deleted at once: the part left keeps the line\'s name', () => {
  const j = job();
  // M: (0,0) -> (240,0) -> (240,180); split the second straight at (240,100), delete straight 0, the elbow and straight 1
  assert.ok(splitAt(j, { run: 'M', kind: 'straight', seg: 1 }, [240, 100]).ok);
  const res = deletePieces(j, [{ run: 'M', kind: 'straight', seg: 1 }, { run: 'M', kind: 'straight', seg: 0 }, { run: 'M', kind: 'elbow', vtx: 1 }], () => null);
  assert.ok(res.ok);
  const left = run(j, 'M');
  assert.ok(left, `M is still there (${j.runs.map((r) => r.id).join(', ')})`);
  assert.deepEqual(left.pts[0], [240, 100]);
  assert.equal(left.end.k, 'vav_in', 'still into the box');
  assert.ok(!j.runs.some((r) => /^Mb/.test(r.id)));
  assert.deepEqual(res.made, []);
  assert.ok(j.order.some((e) => e.kind === 'run' && e.id === 'M'));
});

test('edit: an elbow and the straight after it deleted together take the transition between them (round 8)', () => {
  // an 80x12 east 20 ft, its elbow north, 5 ft of it to a transition to 30x30, then 10 ft of 30x30
  const j = normalizeJob({
    job: 'Leg', z: { ceil: 9, joist: 14 },
    runs: [{ id: 'S', sys: 'SA', pts: [[0, 0], [20, 0], [20, 5], [20, 15]], sizes: [[80, 12], [80, 12], [30, 30]], start: { k: 'cap' }, end: { k: 'cap' } }],
  }, { standards: STD });
  const pick = [{ run: 'S', kind: 'elbow', vtx: 1 }, { run: 'S', kind: 'straight', seg: 2 }];
  const ps = model(j).pieces.filter((p) => p.key === 'run:S');
  const res = deletePieces(j, pick, (ref) => ps.find((p) => (ref.kind === 'elbow' ? p.kind === 'elbow' && p.vtx === 1 : p.kind === 'straight' && p.seg === 2)) || null);
  assert.ok(res.ok, res.why);
  assert.deepEqual(j.runs.map((r) => r.id), ['S'], 'nothing left of the leg: no line of the transition alone');
  assert.ok(run(j, 'S').pts.every((p) => p[1] === 0), 'the 80x12 up to its elbow');
  assert.equal(run(j, 'S').end.k, 'open');
  assert.ok(!JSON.stringify(j.runs).includes('cutHere'));
  // a long straight between the two (more than 5 ft) stays a line of its own
  const k = normalizeJob({
    job: 'Leg', z: { ceil: 9, joist: 14 },
    runs: [{ id: 'S', sys: 'SA', pts: [[0, 0], [20, 0], [20, 12], [20, 22]], sizes: [[80, 12], [80, 12], [30, 30]], start: { k: 'cap' }, end: { k: 'cap' } }],
  }, { standards: STD });
  assert.ok(deletePieces(k, pick, () => null).ok);
  assert.equal(k.runs.length, 2, 'the 80x12 before its elbow and the leg\'s long part to the transition');
});

test('edit: deleting an elbow leaves its two legs with open ends; what hangs on them stays', () => {
  const j = job();
  const el = piecesOf(j, 'M', 'elbow')[0];
  const res = deletePieces(j, [{ run: 'M', kind: 'elbow', vtx: 1 }], () => el);
  const a = run(j, 'M'), b = run(j, res.made[0]);
  assert.equal(a.end.k, 'open');
  assert.equal(b.start.k, 'open');
  assert.equal(a.pts.length, 2);
  assert.ok(a.pts[1][0] < 240 && b.pts[0][1] > 0);
  assert.equal(run(j, 'B').start.on, 'M', 'the branch stays on the first leg');
});

test('edit: deleting ends, lines, boxes, diffusers and flex', () => {
  const j = job();
  deletePieces(j, [{ run: 'M', kind: 'cap', which: 'start' }]);
  assert.equal(run(j, 'M').start.k, 'open');
  deletePieces(j, [{ terminal: 'D1', part: 'flex' }]);
  assert.equal(j.terminals[0].feed.noFlex, true, 'the flex goes, the runout stays');
  deletePieces(j, [{ terminal: 'D1', part: 'runout' }]);
  assert.equal(j.terminals[0].feed, null, 'the runout goes with its flex');
  deletePieces(j, [{ vav: 'V1' }]);
  assert.equal(j.vavs.length, 0);
  assert.equal(run(j, 'M').end.k, 'open');
  assert.equal(run(j, 'O').start.k, 'open');
  deletePieces(j, [{ terminal: 'D1', part: 'device' }]);
  assert.equal(j.terminals.length, 0);
  const res = deletePieces(j, [{ run: 'M', kind: 'line' }]);
  assert.deepEqual(res.gone, ['M']);
  assert.equal(run(j, 'B').start.k, 'open');
  const jj = job();
  const r2 = deletePieces(jj, [{ run: 'M', kind: 'joint', seg: 0 }]);
  assert.match(r2.why, /joint/);
});

test('edit: split, extend, a new branch, copy and the system', () => {
  const j = job();
  const s = splitAt(j, { run: 'M', kind: 'straight', seg: 0 }, [60, 3]);
  assert.equal(s.vtx, 1);
  assert.equal(run(j, 'M').pts.length, 4);
  assert.equal(run(j, 'M').fit[1].split, true);
  assert.equal(run(j, 'B').start.on, 'M');
  near(run(j, 'B').pts[0][0], 120, 1e-6, 'the branch stays where it was along the main');
  assert.equal(splitAt(j, { run: 'M', kind: 'straight', seg: 0 }, [1, 0]).ok, false);
  extend(j, 'B', 'end', [[120, -144], [168, -144]]);
  assert.equal(run(j, 'B').pts.length, 4);
  assert.equal(run(j, 'B').end.k, 'cap', 'the cap moved out to the new end');
  const br = addBranch(j, 'M', [200, 2], [[200, 60]], parseSize('8x8'));
  const nb = run(j, br.made[0]);
  assert.deepEqual(nb.start, { k: 'tap', on: 'M' });
  nearPt(nb.pts[0], [200, 0], 1e-9);
  const cp = copyLines(j, ['B', nb.id], [0, -240, 0]);
  assert.equal(cp.made.length, 2);
  const c1 = run(j, cp.made[0]);
  assert.equal(c1.start.k, 'open', 'a copied branch whose main was not copied comes off');
  setSystem(j, ['B'], 'RA');
  assert.equal(run(j, 'B').sys, 'RA');
});

test('edit: AlmostCAD\'s own drops are taken out before it sets heights again (they never pile up)', () => {
  const j = normalizeJob({
    job: 'Tidy', z: { ceil: 8, joist: 11.667 },
    runs: [
      { id: 'M', sys: 'SA', pts: [[0, 10], [40, 10]], sizes: [[30, 20]], start: { k: 'cap' }, end: { k: 'cap' } },
      { id: 'X', sys: 'RA', pts: [[20, 0], [20, 20]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'cap' } },
    ],
  }, { standards: STD });
  let s = solveHeights(j, { standards: STD }).job;
  assert.equal(run(s, 'X').pts.length, 4);
  for (let n = 0; n < 3; n++) { tidyAuto(s); s = solveHeights(s, { standards: STD }).job; }
  assert.equal(run(s, 'X').pts.length, 4, 'still one pair of offsets');
  // moving the main away: the drop goes
  move(s, [{ run: 'M', kind: 'line' }], [0, 240, 0]);
  tidyAuto(s);
  s = solveHeights(s, { standards: STD }).job;
  assert.equal(run(s, 'X').pts.length, 2);
  assert.ok(attachments(s).length === 0);
});

test('edit: a takeoff saved with its edits opens as the same job', async () => {
  const { jobToDesign } = await import('../src/takeoff/job.js');
  const j = job();
  setElbowType(j, { run: 'M', kind: 'elbow', vtx: 1 }, 'mitered');
  setElevation(j, [{ run: 'B', kind: 'line' }], 110);
  const again = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(j))), { standards: STD });
  const pick = (x) => x.runs.map((r) => [r.id, r.sys, r.pts.map((p) => p.map((v) => Math.round(v * 1000) / 1000)), r.segs.map((s) => [s.size, Math.round(s.z * 1000) / 1000]), r.start, r.end, !!r.fixedZ, !!r.zAuto, r.fit || null]);
  assert.deepEqual(pick(again), pick(j));
  assert.deepEqual(again.vavs.map((v) => [v.tag, Math.round(v.z * 1000) / 1000]), j.vavs.map((v) => [v.tag, Math.round(v.z * 1000) / 1000]));
  assert.deepEqual(again.terminals[0].feed.run, 'B');
  assert.equal(again.heights.ceiling, j.heights.ceiling);
  assert.equal(again.types.A.neck.w, 8);
});

test('edit: the edited takeoff goes to JDuctCAM as fittings, offsets with their rise', async () => {
  const { jductcamFromJob } = await import('../src/takeoff/jductcam.js');
  const j = job();
  const k = splitAt(j, { run: 'M', kind: 'straight', seg: 0 }, [60, 0]).vtx;
  move(j, [{ run: 'M', kind: 'straight', seg: k }], [0, 0, -10]);
  const out = jductcamFromJob(j, { standards: STD, jobNo: 'T1' });
  const off = out.items.filter((it) => it.name.includes(' OF-'));
  assert.equal(off.length, 2, 'down and up again');
  assert.deepEqual(off.map((it) => it.offset_y).sort((a, b) => a - b), [-10, 10]);
  assert.ok(off.every((it) => it.type === 'transition_rect' && it.width2 === it.width));
  assert.ok(out.specials.some((s) => /offset_y/.test(s._special || '')));
  // a deleted elbow is not sent
  const before = jductcamFromJob(job(), { standards: STD }).items.filter((it) => it.name.startsWith('M EL')).length;
  const j2 = job();
  deletePieces(j2, [{ run: 'M', kind: 'elbow', vtx: 1 }], () => model(j2).pieces.find((p) => p.key === 'run:M' && p.kind === 'elbow'));
  assert.equal(before, 1);
  assert.equal(jductcamFromJob(j2, { standards: STD }).items.filter((it) => / EL-/.test(it.name) && it.piece.startsWith('M')).length, 0);
  // a round offset: two elbows at its slope
  const j3 = job();
  resize(j3, { run: 'B', kind: 'line' }, parseSize('8Ø'));
  const k3 = splitAt(j3, { run: 'B', kind: 'straight', seg: 0 }, [120, -40]).vtx;
  move(j3, [{ run: 'B', kind: 'straight', seg: k3 }], [0, 0, -12]);
  // a round offset: one gored offset (JDuctCAM's gap2 fitting) with the takeoff's own rise, slope and room
  const r3 = jductcamFromJob(j3, { standards: STD }).items.filter((it) => it.piece === 'B' && it.type === 'gored_offset');
  assert.ok(r3.length >= 1 && r3.every((it) => it.fit_params.offset === 12 && it.fit_params.angle === 45 && it.fit_params.straight >= 0 && / GOFF-/.test(it.name)));
  // picked the old way (MODIFY > Type: two elbows): two elbows at its slope
  const m3 = model(j3);
  const op = m3.pieces.find((p) => p.run === 'B' && p.kind === 'transition' && Math.abs(p.b[2] - p.a[2]) > 1);
  setFittingType(j3, { run: 'B', kind: 'offset', vtx: op.seg }, 'two_elbows');
  const r4 = jductcamFromJob(j3, { standards: STD }).items.filter((it) => it.piece === 'B' && / OF-/.test(it.name));
  assert.ok(r4.length >= 1 && r4.some((it) => it.type === 'gore_elbow' && it.qty === 2 && it.fit_params.angle === 45));
});

test('edit (verifier): a box is one piece with its ducts; extend only from a capped or open end; limits', () => {
  // moving the inlet's last straight sideways takes the box and the discharge's start with it
  const j = job();
  move(j, [{ run: 'M', kind: 'straight', seg: 1 }], [24, 0, 0]);
  near(run(j, 'O').pts[0][0], 264, 1e-9, 'the discharge came along');
  near(j.vavs[0].xy[0], 264, 1e-9, 'the box once');
  // deleting the straight into the box leaves the box where it is
  const j2 = job();
  const st = model(j2).pieces.find((p) => p.key === 'run:M' && p.kind === 'straight' && p.seg === 1);
  deletePieces(j2, [{ run: 'M', kind: 'straight', seg: 1 }], () => st);
  near(j2.vavs[0].xy[1], 16.5 * 12, 1e-9, 'the box stays put');
  // Extend from the box end or a tap is refused
  assert.match(extend(job(), 'M', 'end', [[240, 400]]).why, /connected/);
  assert.match(extend(job(), 'B', 'start', [[120, 60]]).why, /connected/);
  assert.equal(move(job(), [{ run: 'M', kind: 'line' }], [1e15, 0, 0]).ok, false);
  assert.equal(copyLines(job(), ['B'], [0, 0, 0]).ok, false);
  assert.equal(addBranch(job(), 'M', [60, 0], [[60, 0.5]], parseSize('8Ø')).ok, false);
});

test('edit (verifier): a new length upstream of a box takes the diffusers\' spin-ins with what they hang on', () => {
  const j = normalizeJob({
    job: 'Feed', z: { ceil: 8, joist: 11.667 }, air_types: { A: 'TITUS TMS 24x24, 8" neck' },
    runs: [
      { id: 'IN', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[10]], start: { k: 'cap' }, end: { k: 'vav_in', tag: 'V' } },
      { id: 'OUT', sys: 'SA', pts: [[13, 0], [25, 0]], sizes: [[12, 10]], start: { k: 'vav_out', tag: 'V' }, end: { k: 'cap' } },
    ],
    vavs: [{ tag: 'V', xy: [11.5, 0], inlet: 10, dir: [1, 0] }],
    terminals: [{ tag: 'D', type: 'A', xy: [20, 4], feed: { run: 'OUT', tap: [20, 0], path: [[20, 2]] } }],
  }, { standards: STD });
  const p = model(j).pieces.find((x) => x.key === 'run:IN' && x.kind === 'straight');
  const cur = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
  setLength(j, { run: 'IN', kind: 'straight', seg: 0 }, cur + 12, { current: cur });
  near(run(j, 'OUT').pts[0][0], 13 * 12 + 12, 1e-9);
  near(j.terminals[0].feed.tap[0], 252, 1e-9, 'the spin-in rode along');
  near(j.terminals[0].feed.path[0][0], 252, 1e-9);
  near(j.terminals[0].xy[0], 252, 1e-9);
});

test('edit (verifier): handing heights back frees the box too; a save keeps necks and the order', async () => {
  const { jobToDesign } = await import('../src/takeoff/job.js');
  const j = job();
  move(j, [{ vav: 'V1' }], [0, 0, -6]);
  assert.equal(j.vavs[0].fixedZ, true);
  releaseHeights(j, ['M']);
  assert.ok(!j.vavs[0].fixedZ);
  const j2 = job();
  j2.terminals[0].neck = { shape: 'round', w: 10, d: 10 };
  const br = addBranch(j2, 'M', [200, 0], [[200, 60]], parseSize('8x8'));
  const again = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(j2))), { standards: STD });
  assert.equal(again.terminals[0].neck.w, 10);
  assert.deepEqual(again.order.map((e) => `${e.kind}:${e.id}`), j2.order.map((e) => `${e.kind}:${e.id}`));
  assert.ok(again.order.some((e) => e.id === br.made[0]));
});

test('edit: deleting a diffuser\'s flex leaves its runout; Flex Back puts the flex on again', () => {
  const j = job();
  const before = model(j);
  const roBefore = before.pieces.filter((p) => p.key === 'terminal:D1').length;
  assert.ok(roBefore > 0 && before.parts.some((p) => p.kind === 'flex' && p.tag === 'D1'));
  assert.ok(deletePieces(j, [{ terminal: 'D1', part: 'flex' }]).ok);
  const after = model(j);
  assert.equal(after.parts.filter((p) => p.kind === 'flex' && p.tag === 'D1').length, 0, 'no flex drawn');
  assert.equal(after.pieces.filter((p) => p.key === 'terminal:D1').length, roBefore, 'the runout and its spin-in stay');
  assert.ok(run(j, 'B'), 'the branch stays');
  // the check says it is not fed, by its flex
  const f = runChecks(j, after, { standards: STD, complete: true }).find((x) => x.key === 'fed:D1');
  assert.ok(f && /flex/i.test(f.sub), 'D1 is not fed: no flex from its runout');
  // kept through the file
  const again = normalizeJob(JSON.parse(JSON.stringify(j)), { standards: STD });
  assert.equal(again.terminals[0].feed.noFlex, true);
  // Flex Back
  assert.ok(flexBack(j, 'D1').ok);
  assert.equal(j.terminals[0].feed.noFlex, undefined);
  assert.ok(model(j).parts.some((p) => p.kind === 'flex' && p.tag === 'D1'));
  assert.equal(flexBack(j, 'D1').ok, false, 'nothing to put back');
});

test('edit: Disconnect parts what is picked from what it is on, nothing deleted', () => {
  // a branch line: both its connected ends let go (its tap on M), its own duct stays
  let j = job();
  const zB = run(j, 'B').segs.map((x) => x.z), zM = run(j, 'M').segs.map((x) => x.z);
  let res = disconnectPicked(j, [{ run: 'B', kind: 'line' }]);
  assert.ok(res.ok && /B from M/.test(res.why), res.why);
  assert.equal(run(j, 'B').start.k, 'open');
  // its end comes back from M's centre line to M's side (M is 20" wide): it ends there, not inside M
  assert.deepEqual(run(j, 'B').pts, [[120, -10.5], [120, -96]]);
  // heights as they were, the main's and the branch's (the branch would drop under M if AlmostCAD set it again)
  const solved = solveHeights(j, { standards: STD }).job;
  assert.deepEqual(run(solved, 'B').segs.map((x) => x.z), zB);
  assert.deepEqual(run(solved, 'M').segs.map((x) => x.z), zM);
  assert.equal(run(j, 'B').fixedZ, 'held', 'held for the disconnect alone');
  assert.equal(j.terminals[0].feed.run, 'B', 'what hangs on it stays on it');
  // connected again (round 7): AlmostCAD sets its heights again
  const back = connect(j, { run: 'B', which: 'start' }, { run: 'M', point: [120, 0] });
  assert.ok(back.ok, back.why);
  assert.equal(run(j, 'B').fixedZ, undefined);
  assert.equal(run(j, 'B').zAuto, true);
  // any piece of a line: the same
  j = job();
  assert.ok(disconnectPicked(j, [{ run: 'B', kind: 'straight', seg: 0 }]).ok);
  assert.equal(run(j, 'B').start.k, 'open');
  // a box: the ducts on its inlet and its discharge
  j = job();
  res = disconnectPicked(j, [{ vav: 'V1' }]);
  assert.ok(res.ok);
  assert.equal(run(j, 'M').end.k, 'open');
  assert.equal(run(j, 'O').start.k, 'open');
  assert.equal(j.vavs.length, 1, 'the box stays');
  // a diffuser: its flex off, the runout kept
  j = job();
  assert.ok(disconnectPicked(j, [{ terminal: 'D1', part: 'device' }]).ok);
  assert.equal(j.terminals[0].feed.noFlex, true);
  assert.equal(j.terminals[0].feed.path.length, 1);
  // nothing connected: refused, and a tee alone is refused with what to do
  j = job();
  assert.equal(disconnectPicked(j, [{ run: 'M', kind: 'cap', which: 'start' }]).ok, false);
  assert.match(disconnectPicked(j, [{ run: 'M', kind: 'tee', which: 'end' }]).why, /tee/);
  // a line whose end is its own riser: the riser is not a connection
  j = job();
  run(j, 'O').end = { k: 'riser', note: 'up' };
  disconnectPicked(j, [{ run: 'O', kind: 'line' }]);
  assert.equal(run(j, 'O').end.k, 'riser');
});

test('edit: Paste puts copies of the lines copied where it is told, connected only among themselves', () => {
  const j = job();
  const clip = JSON.parse(JSON.stringify([run(j, 'M'), run(j, 'B')]));
  const res = pasteLines(j, clip, [240, 0, 0]);
  assert.ok(res.ok);
  assert.deepEqual(res.made, ['M-copy', 'B-copy']);
  const mc = run(j, 'M-copy'), bc = run(j, 'B-copy');
  assert.equal(mc.pts[0][0], run(j, 'M').pts[0][0] + 240);
  assert.equal(mc.end.k, 'open', 'not on the box');
  assert.deepEqual(bc.start, { k: 'tap', on: 'M-copy' }, 'the branch taps on the copy of its main');
  // pasted again: new names; a branch pasted without its main is left open
  const r2 = pasteLines(j, [clip[1]], [0, 240, 0]);
  assert.ok(r2.made.length === 1 && r2.made[0] !== 'B-copy' && run(j, r2.made[0]), `a new name (${r2.made})`);
  assert.equal(run(j, r2.made[0]).start.k, 'open');
  // the lines copied may be gone since: Paste still works from what was copied
  deletePieces(j, [{ run: 'M', kind: 'line' }]);
  assert.ok(pasteLines(j, clip, [0, -480, 0]).ok);
  assert.equal(pasteLines(j, [], [0, 0, 0]).ok, false);
  // the model builds with them
  assert.ok(model(solveHeights(j, { standards: STD }).job).pieces.some((p) => p.key === 'run:M-copy'));
});
