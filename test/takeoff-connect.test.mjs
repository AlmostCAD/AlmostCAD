// Tests for TAKEOFF's plan-view style edits (0.26.0, src/takeoff/edit.js): connecting duct ends to ducts, ends, boxes,
// diffusers and grilles; flex; ends made caps, risers, drops; elbows, taps / tees, transitions and offsets added;
// turning pieces about a point; new duct drawn. Made-up jobs (feet in, inches in the job), checked through AlmostCAD's own
// model of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel, closestOnRun } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { openNet } from '../src/takeoff/netCheck.js';
import {
  connect, disconnect, setEnd, addElbow, addTee, addTransition, addOffset, rotate, drawDuct, flexTo, boxPort, branchSize,
} from '../src/takeoff/edit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const nearPt = (p, q, tol, what = '') => q.forEach((v, i) => near(p[i], v, tol, `${what}[${i}]`));
// a main M (cap -> box V1's inlet, an elbow at (20, 0) ft), a branch B tapped on it feeding diffuser D1, the box's
// discharge O; a loose duct X (both ends capped) beside the main; a second box V2 with nothing on it; a loose diffuser
// D2 and a return grille G1 with nothing feeding them; a return line R with an open end
const D = () => normalizeJob({
  job: 'Connect', z: { ceil: 8, joist: 11.667 },
  air_types: { A: 'TITUS TMS 24x24, 8" neck', G: 'TITUS 350FL 24x24, 22x22 neck, return' },
  runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [20, 15]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'vav_in', tag: 'V1' } },
    { id: 'B', sys: 'SA', pts: [[10, 0], [10, -8]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
    { id: 'O', sys: 'SA', pts: [[20, 18], [20, 28]], sizes: [[14, 10]], start: { k: 'vav_out', tag: 'V1' }, end: { k: 'cap' } },
    { id: 'X', sys: 'SA', pts: [[5, 6], [5, 3]], sizes: [[8]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'R', sys: 'RA', pts: [[-10, 10], [-2, 10]], sizes: [[16, 10]], start: { k: 'cap' }, end: { k: 'open' } },
  ],
  vavs: [{ tag: 'V1', xy: [20, 16.5], inlet: 10, dir: [0, 1] }, { tag: 'V2', xy: [40, 0], inlet: 8, dir: [1, 0] }],
  terminals: [
    { tag: 'D1', type: 'A', xy: [12, -6], cfm: 200, feed: { run: 'B', tap: [10, -5], path: [[11, -5]] } },
    { tag: 'D2', type: 'A', xy: [7, 4], cfm: 150 },
    { tag: 'G1', type: 'G', sys: 'RA', xy: [0, 10], cfm: 300 },
  ],
}, { standards: STD });
const job = () => solveHeights(D(), { standards: STD }).job;
const run = (j, id) => j.runs.find((r) => r.id === id);
const model = (j) => buildModel(j, { standards: STD });
const solved = (j) => solveHeights(j, { standards: STD }).job;
const problems = (j) => { const s = solved(j); return runChecks(s, model(s), { standards: STD }); };

test('connect: a free end dragged onto a duct\'s side taps on it along its own line (trim / extend)', () => {
  const j = job();
  // X runs down toward M (ends 3 ft short of it); dropped a little off its line, it still lands where its line meets M
  const res = connect(j, { run: 'X', which: 'end' }, { run: 'M', point: [62, 4] });
  assert.ok(res.ok, res.why);
  const x = run(j, 'X');
  // the tap is at its start (where AlmostCAD draws the collar): the run was turned round
  assert.equal(x.start.k, 'tap');
  assert.equal(x.start.on, 'M');
  nearPt(x.pts[0], [60, 0], 1e-6, 'lands on M along its line');
  assert.equal(x.end.k, 'cap');
  const m = model(solved(j));
  assert.ok(m.pieces.some((p) => p.key === 'run:X' && p.kind === 'collar'), 'X has its tap collar on M');
});

test('connect: dropped far from its line, the end goes to the nearest point of the duct', () => {
  const j = job();
  const res = connect(j, { run: 'X', which: 'end' }, { run: 'M', point: [150, 3] });
  assert.ok(res.ok, res.why);
  nearPt(run(j, 'X').pts[0], [150, 0], 1e-6);
});

test('connect: end to end makes one line; what hung on the line that went now hangs on the one kept', () => {
  const j = job();
  // a loose line Y off B's capped end, with a diffuser fed from it
  j.runs.push({ id: 'Y', sys: 'SA', pts: [[120, -110], [120, -150]], segs: [{ size: { shape: 'round', w: 8, d: 8 }, z: null }], start: { k: 'open' }, end: { k: 'cap' }, zAuto: true });
  j.terminals.find((t) => t.tag === 'D2').feed = { run: 'Y', tap: [120, -140], path: [] };
  const res = connect(j, { run: 'B', which: 'end' }, { run: 'Y', which: 'start' });
  assert.ok(res.ok, res.why);
  assert.ok(!run(j, 'Y'), 'Y joined into B');
  const b = run(j, 'B');
  assert.equal(b.start.k, 'tap');
  assert.equal(b.end.k, 'cap');
  nearPt(b.pts[b.pts.length - 1], [120, -150], 1e-6);
  assert.equal(b.segs.length, b.pts.length - 1);
  assert.equal(j.terminals.find((t) => t.tag === 'D2').feed.run, 'B', 'D2 is fed from B now');
  // 10x8 then 8Ø: a transition where the sizes change
  const m = model(solved(j));
  assert.ok(m.pieces.some((p) => p.key === 'run:B' && p.kind === 'transition'), 'a transition between the two sizes');
  assert.ok(!(j.order || []).some((e) => e.kind === 'run' && e.id === 'Y'));
});

test('connect: onto a box\'s inlet the duct runs straight into it; a busy inlet is refused', () => {
  const j = job();
  const res = connect(j, { run: 'X', which: 'start' }, { vav: 'V2', side: 'in' });
  assert.ok(res.ok, res.why);
  const x = run(j, 'X');
  assert.equal(x.end.k, 'vav_in');
  assert.equal(x.end.tag, 'V2');
  nearPt(x.pts[x.pts.length - 1], boxPort(j, j.vavs.find((v) => v.tag === 'V2'), 'in'), 1e-6, 'at the inlet');
  // the last stretch runs along the box's axis
  const a = x.pts[x.pts.length - 2], b = x.pts[x.pts.length - 1];
  near(a[1], b[1], 1e-6, 'level with the inlet');
  assert.ok(b[0] > a[0], 'runs in the box\'s way');
  const r2 = connect(j, { run: 'O', which: 'end' }, { vav: 'V2', side: 'in' });
  assert.equal(r2.ok, false);
  assert.match(r2.why, /already has X/);
  // a return duct into a box: refused
  assert.match(connect(j, { run: 'R', which: 'end' }, { vav: 'V2', side: 'out' }).why, /return/);
  assert.ok(!problems(j).some((p) => p.key.startsWith('vav:X')), 'no box problem for X');
});

test('connect: a duct end onto a diffuser drops to it, hard duct (2026-10-27; flex is asked for); onto a return grille a drop to it', () => {
  const j0 = job();
  // (asked for flex: flex to it)
  assert.ok(connect(j0, { run: 'X', which: 'end' }, { terminal: 'D2', flex: true }).ok);
  assert.equal(j0.terminals.find((t) => t.tag === 'D2').feed.flex, true);
  const m0 = model(solved(j0));
  assert.ok(m0.parts.some((p) => p.kind === 'flex' && p.tag === 'D2' && p.runout === 0), 'D2 has flex, no hard runout');
  const j = job();
  assert.ok(connect(j, { run: 'X', which: 'end' }, { terminal: 'D2' }).ok);
  const d2 = j.terminals.find((t) => t.tag === 'D2');
  assert.ok(!d2.feed, 'no flex');
  assert.equal(run(j, 'X').end.k, 'drop');
  assert.equal(run(j, 'X').end.grille, 'D2');
  assert.ok(connect(j, { run: 'R', which: 'end' }, { terminal: 'G1' }).ok);
  const r = run(j, 'R');
  assert.equal(r.end.k, 'drop');
  assert.equal(r.end.grille, 'G1');
  nearPt(r.pts[r.pts.length - 1], [0, 120], 1e-6, 'over the grille');
  const s = solved(j);
  const m = model(s);
  assert.ok(m.parts.some((p) => p.kind === 'diffuser' && p.tag === 'D2' && p.dropped), 'D2 on the drop');
  const probs = runChecks(s, m, { standards: STD });
  assert.ok(!probs.some((p) => p.key === 'fed:D2'), 'D2 is fed');
  assert.ok(!probs.some((p) => p.key === 'grille:G1'), 'G1 is connected');
});

test('connect: a duct end dropped onto a grille shown under it ends right there, straight - not past it and back to its tag', () => {
  const j = job();
  // a return line Q down past grille G1, which is on a collar of Q (shown under Q); G1's own spot is its tag, beside it
  j.runs.push({ id: 'Q', sys: 'RA', pts: [[-36, 200], [-36, 150]], segs: [{ size: { shape: 'rect', w: 10, d: 10 }, z: null }], start: { k: 'cap' }, end: { k: 'cap' }, zAuto: true });
  const g = j.terminals.find((t) => t.tag === 'G1');
  g.xy = [-4, 162];
  j.collars.push({ grille: 'G1', run: 'Q', xy: [-30, 162] });
  const shown = model(solved(j)).parts.find((p) => p.kind === 'grille' && p.tag === 'G1').at;
  nearPt(shown, [-36, 162], 1e-6, 'G1 is shown under Q');
  // dragged onto it: where it is shown
  assert.ok(connect(j, { run: 'Q', which: 'end' }, { terminal: 'G1', at: shown }).ok);
  const q = run(j, 'Q');
  assert.equal(q.pts.length, 2, 'one straight still: no turn back to the grille');
  nearPt(q.pts[1], [-36, 162], 1e-6, 'the straight ends over the grille');
  assert.equal(q.end.k, 'drop');
  nearPt(g.xy, [-36, 162], 1e-6, 'the grille stays where it was shown');
  assert.ok(!j.collars.some((c) => c.grille === 'G1'), 'its collar let go');
  // (its type reads as a sidewall grille, but it was in the ceiling on its collar: it stays in the ceiling, the duct
  // turning down to it - round 7, it jumped up onto the duct's end)
  assert.equal(j.types?.G?.mount, 'side', 'the type reads as sidewall');
  assert.equal(q.end.mount, undefined, 'in the ceiling: not on the duct\'s end');
  const gp = model(solved(j)).parts.find((p) => p.kind === 'grille' && p.tag === 'G1');
  assert.ok(gp.at[2] < 100, `G1 stays down in the ceiling (${gp.at[2]})`);
  // the same grille not on a collar: on the duct's end, as its type says
  const j3 = job();
  j3.runs.push({ id: 'Q', sys: 'RA', pts: [[-36, 200], [-36, 150]], segs: [{ size: { shape: 'rect', w: 10, d: 10 }, z: null }], start: { k: 'cap' }, end: { k: 'cap' }, zAuto: true });
  j3.terminals.find((t) => t.tag === 'G1').xy = [-36, 140];
  assert.ok(connect(j3, { run: 'Q', which: 'end' }, { terminal: 'G1' }).ok);
  assert.equal(run(j3, 'Q').end.mount, 'end', 'a sidewall grille of its own: on the duct\'s end');
  // a device off the duct's line: the end turns to it (as before)
  const j2 = job();
  assert.ok(connect(j2, { run: 'X', which: 'end' }, { terminal: 'D2' }).ok);
  nearPt(run(j2, 'X').pts.at(-1), [84, 48], 1e-6, 'to D2');
  assert.equal(run(j2, 'X').pts.length, 3);
});

test('connect: a duct end dropped onto a diffuser fed by flex - the flex lets go, the drop is made (round 7: failed, nothing said)', () => {
  const j = job();
  assert.ok(j.terminals.find((t) => t.tag === 'D1').feed, 'D1 is fed from B');
  const res = connect(j, { run: 'X', which: 'end' }, { terminal: 'D1' });
  assert.ok(res.ok, res.why);
  assert.equal(j.terminals.find((t) => t.tag === 'D1').feed, null, 'its flex let go');
  assert.equal(run(j, 'X').end.k, 'drop');
  assert.doesNotThrow(() => openNet(j), 'the takeoff reads as a fitting net');
  // a grille on a collar: the collar comes off, no other collar is moved
  const j2 = job();
  j2.runs.push({ id: 'Q', sys: 'RA', pts: [[-36, 200], [-36, 150]], segs: [{ size: { shape: 'rect', w: 10, d: 10 }, z: null }], start: { k: 'cap' }, end: { k: 'cap' }, zAuto: true });
  j2.terminals.push({ tag: 'G2', kind: 'grille', sys: 'RA', type: 'G', cfm: 100, xy: [-120, 60], neck: null, face: null, vd: false, vav: null, feed: null, sheetCfm: null });
  j2.collars.push({ grille: 'G1', run: 'Q', xy: [-36, 162] }, { grille: 'G2', run: 'R', xy: [-60, 120] });
  assert.ok(connect(j2, { run: 'Q', which: 'end' }, { terminal: 'G1' }).ok);
  assert.deepEqual(j2.collars.map((c) => [c.grille, c.run]), [['G2', 'R']], 'G1\'s collar off; G2\'s stays on R');
  assert.doesNotThrow(() => openNet(j2));
});

test('a line at existing duct at both ends has one note that says so', () => {
  const j = job();
  setEnd(j, { run: 'X', which: 'start' }, 'existing');
  setEnd(j, { run: 'X', which: 'end' }, 'existing');
  const s = solved(j);
  const notes = runChecks(s, model(s), { standards: STD }).filter((p) => (p.items || []).includes('run:X'));
  assert.deepEqual(notes.map((p) => p.text), ['X meets existing duct at both ends']);
});

test('connect: a tap may sit near an end where the duct runs on (another sheet, existing duct), not near a capped end', () => {
  const j = job();
  // K: a 30x14 that runs on to another sheet at its start, capped at its end; a 20x10 branch Q to tap on it
  j.runs.push({ id: 'K', sys: 'RA', pts: [[0, 600], [0, 570]], segs: [{ size: { shape: 'rect', w: 30, d: 14 }, z: null }], start: { k: 'open', sheet: true }, end: { k: 'cap' }, zAuto: true });
  j.runs.push({ id: 'Q', sys: 'RA', pts: [[-40, 592], [-2, 592]], segs: [{ size: { shape: 'rect', w: 20, d: 10 }, z: null }], start: { k: 'open', existing: true }, end: { k: 'open' }, zAuto: true });
  // 8" from where K runs on: the duct carries on there - a tap is fine
  const res = connect(j, { run: 'Q', which: 'end' }, { run: 'K', point: [0, 592] });
  assert.ok(res.ok, res.why);
  // (turned round: the tap is at its start, where the collar is drawn)
  assert.ok([run(j, 'Q').start, run(j, 'Q').end].some((e) => e.k === 'tap' && e.on === 'K'));
  // 8" from K's capped end: refused (the 20" branch needs 12" of straight)
  const j2 = job();
  j2.runs.push({ id: 'K', sys: 'RA', pts: [[0, 600], [0, 570]], segs: [{ size: { shape: 'rect', w: 30, d: 14 }, z: null }], start: { k: 'open', sheet: true }, end: { k: 'cap' }, zAuto: true });
  j2.runs.push({ id: 'Q', sys: 'RA', pts: [[-40, 578], [-2, 578]], segs: [{ size: { shape: 'rect', w: 20, d: 10 }, z: null }], start: { k: 'open', existing: true }, end: { k: 'open' }, zAuto: true });
  const r2 = connect(j2, { run: 'Q', which: 'end' }, { run: 'K', point: [0, 578] });
  assert.equal(r2.ok, false);
  assert.match(r2.why, /Too close to K's end/);
});

test('flex: from a diffuser to a duct\'s side; a return grille fed by flex is connected', () => {
  const j = job();
  assert.ok(flexTo(j, 'G1', { run: 'R', point: [-60, 125] }).ok);
  const g = j.terminals.find((t) => t.tag === 'G1');
  nearPt(g.feed.tap, [-60, 120], 1e-6, 'on R\'s centerline');
  const s = solved(j);
  const m = model(s);
  assert.ok(m.parts.some((p) => p.kind === 'flex' && p.tag === 'G1'), 'G1 has its flex');
  assert.ok(m.parts.some((p) => p.kind === 'grille' && p.tag === 'G1' && p.flexed), 'G1 drawn as a grille on flex');
  assert.ok(m.pieces.some((p) => p.kind === 'collar' && p.terminal === 'G1'), 'its spin-in on R');
  assert.ok(!runChecks(s, m, { standards: STD }).some((p) => p.key === 'grille:G1'));
  assert.equal(flexTo(j, 'NOPE', { run: 'R', point: [0, 0] }).ok, false);
});

test('flex off a round duct\'s end goes straight onto the end: no cap, no spin-in; off a rectangular end, a cap and a spin-in', () => {
  // (round 7: the drawing's flex leaving an 8"Ø's end was taken off as a cap and a spin-in on the duct's side)
  const j = job();
  assert.ok(flexTo(j, 'D2', { run: 'X', which: 'end' }).ok);
  const d2 = j.terminals.find((t) => t.tag === 'D2');
  assert.equal(d2.feed.atEnd, 'end');
  const s = solved(j);
  const m = model(s);
  assert.ok(!m.pieces.some((p) => p.run === 'X' && p.kind === 'cap' && p.which === 'end'), 'no cap on X\'s end');
  assert.ok(!m.pieces.some((p) => p.kind === 'collar' && p.terminal === 'D2'), 'no spin-in');
  const fx = m.parts.find((p) => p.kind === 'flex' && p.tag === 'D2');
  assert.ok(fx?.onEnd, 'the flex is on the end');
  nearPt(fx.path[0], [...run(s, 'X').pts.at(-1)], 1e-6, 'from X\'s end');
  assert.equal(m.ends.find((e) => e.run === 'X' && e.which === 'end')?.kind, 'flex');
  const probs = runChecks(s, m, { standards: STD });
  assert.ok(!probs.some((p) => p.key === 'fed:D2'), 'D2 is fed');
  assert.ok(!probs.some((p) => p.sev !== 'info' && (p.items || []).includes('run:X')), probs.filter((p) => (p.items || []).includes('run:X')).map((p) => p.text).join(' | '));
  // kept in the file
  const again = normalizeJob(jobToDesign(j), { standards: STD });
  assert.equal(again.terminals.find((t) => t.tag === 'D2').feed.atEnd, 'end');
  // a rectangular end: capped, the spin-in in the cap's side (as before)
  const j2 = job();
  assert.ok(flexTo(j2, 'G1', { run: 'R', which: 'end' }).ok);
  assert.equal(j2.terminals.find((t) => t.tag === 'G1').feed.atEnd, undefined);
  assert.equal(run(j2, 'R').end.k, 'cap');
  const m2 = model(solved(j2));
  assert.ok(m2.pieces.some((p) => p.run === 'R' && p.kind === 'cap'), 'the cap');
  assert.ok(m2.pieces.some((p) => p.kind === 'collar' && p.terminal === 'G1'), 'the spin-in');
});

test('disconnect and end types: a tap let go is an open end; cap, riser up, drop down', () => {
  const j = job();
  assert.ok(disconnect(j, { run: 'B', which: 'start' }).ok);
  assert.equal(run(j, 'B').start.k, 'open');
  assert.equal(disconnect(j, { run: 'B', which: 'start' }).ok, false, 'nothing to let go');
  assert.ok(setEnd(j, { run: 'X', which: 'end' }, 'riser').ok);
  assert.equal(run(j, 'X').end.k, 'riser');
  assert.ok(setEnd(j, { run: 'X', which: 'start' }, 'drop').ok);
  assert.equal(run(j, 'X').start.k, 'drop');
  const m = model(solved(j));
  assert.ok(m.pieces.some((p) => p.key === 'run:X' && p.riser), 'X rises');
  assert.ok(m.pieces.some((p) => p.key === 'run:X' && p.drop), 'X drops');
  assert.ok(!problems(j).some((p) => p.sev === 'error' && p.key.startsWith('drop:X')), 'a drop with no grille is only a note');
  assert.equal(setEnd(j, { run: 'X', which: 'end' }, 'wye').ok, false);
});

test('add elbow: on a free end, turned left or right, with a stub to draw on from; up is a riser', () => {
  const j = job();
  // X runs down (-y): a 90 to the left (looking out of its end) runs +x
  const res = addElbow(j, { run: 'X', which: 'end' }, 90);
  assert.ok(res.ok, res.why);
  const x = run(j, 'X');
  assert.equal(x.pts.length, 3);
  assert.equal(x.end.k, 'cap', 'the cap moves out to the new end');
  assert.ok(x.pts[2][0] > x.pts[1][0] + 10, 'turned left = +x');
  const el = model(solved(j)).pieces.find((p) => p.key === 'run:X' && p.kind === 'elbow');
  near((el.angle * 180) / Math.PI, 90, 0.5, 'a 90');
  assert.ok(addElbow(j, { run: 'X', which: 'start' }, -45).ok);
  assert.equal(run(j, 'X').pts.length, 4);
  assert.ok(addElbow(j, { run: 'R', which: 'end' }, 'up').ok);
  assert.equal(run(j, 'R').end.k, 'riser');
  assert.equal(addElbow(j, { run: 'M', which: 'end' }, 90).ok, false, 'not on a box\'s inlet');
});

test('add tee / tap / Y: a branch on a straight, its side, its angle and its fitting', () => {
  const j = job();
  const res = addTee(j, { run: 'M', kind: 'straight', seg: 0 }, [150, 10], { side: 1, type: 'tee_rect', size: { shape: 'rect', w: 10, d: 8 } });
  assert.ok(res.ok, res.why);
  const b = run(j, res.made[0]);
  assert.equal(b.start.k, 'tap');
  assert.equal(b.start.on, 'M');
  assert.equal(b.start.jt.type, 'tee_rect');
  assert.equal(b.end.k, 'open');
  nearPt(b.pts[0], [150, 0], 1e-6);
  assert.ok(b.pts[1][1] > 10, 'left of M (it runs +x) is +y');
  const y = addTee(j, { run: 'M', kind: 'straight', seg: 0 }, [60, -5], { side: -1, angle: 45 });
  assert.ok(y.ok);
  const yb = run(j, y.made[0]);
  const d = [yb.pts[1][0] - yb.pts[0][0], yb.pts[1][1] - yb.pts[0][1]];
  near(Math.atan2(-d[1], d[0]) * 180 / Math.PI, 45, 0.01, 'a 45 to the right, leaning with the run');
  assert.deepEqual(yb.segs[0].size, branchSize({ shape: 'rect', w: 20, d: 12 }));
  assert.equal(addTee(j, { run: 'M', kind: 'elbow', vtx: 1 }, [240, 0]).ok, false);
  // no room: at the main's elbow or its end; a point far off the duct
  assert.match(addTee(j, { run: 'M', kind: 'straight', seg: 0 }, [236, 0]).why, /elbow/);
  assert.match(addTee(j, { run: 'M', kind: 'straight', seg: 0 }, [2, 0]).why, /end/);
  assert.match(addTee(j, { run: 'M', kind: 'straight', seg: 0 }, [100, 400]).why, /off M/);
  assert.equal(addTee(j, { run: 'M', kind: 'straight', seg: 0 }, [100, 0], { length: -10 }).ok, false);
});

test('connect refuses: a main onto its own branch, an end that is connected; a box end at the port adds no stub', () => {
  const j = job();
  assert.match(connect(j, { run: 'M', which: 'start' }, { run: 'B', point: [120, -50] }).why, /hangs on M/);
  assert.match(connect(j, { run: 'X', which: 'end' }, { run: 'B', which: 'start' }).why, /connected/);
  assert.match(connect(j, { run: 'X', which: 'end' }, { vav: 'V2', side: 'sideways' }).why, /side/);
  assert.match(connect(j, { run: 'X', which: 'end' }, {}).why, /Say what/);
  assert.match(flexTo(j, 'G1', { run: 'X', point: [60, 50] }).why, /return.*supply/);
  // a duct already ending at a free inlet: just connected, no stub doubling back
  const port = boxPort(j, j.vavs.find((v) => v.tag === 'V2'), 'in');
  const res = drawDuct(j, [[300, -100], [300, 0], port], { size: { shape: 'round', w: 8, d: 8 }, to: { vav: 'V2', side: 'in' } });
  assert.ok(res.ok, res.why);
  const d = run(j, res.made[0]);
  assert.equal(d.pts.length, 3, JSON.stringify(d.pts));
  // the far end of a new duct onto a line's free end: that line keeps its id
  const j2 = job();
  const r3 = drawDuct(j2, [[-200, 300], [-120, 300], [-120, 120]], { size: { shape: 'rect', w: 16, d: 10 }, sys: 'RA', to: { run: 'R', which: 'start' } });
  assert.ok(r3.ok, r3.why);
  assert.deepEqual(r3.made, ['R']);
  assert.ok(rotate(job(), [{ run: 'X', kind: 'line' }], 10, [1e300, 0]).ok === false);
});

test('add transition and offset in a straight', () => {
  const j = job();
  const t = addTransition(j, { run: 'M', kind: 'straight', seg: 0 }, [120, 0], { shape: 'rect', w: 16, d: 12 });
  assert.ok(t.ok, t.why);
  const m = run(j, 'M');
  assert.deepEqual(m.segs[t.vtx].size, { shape: 'rect', w: 16, d: 12 });
  assert.deepEqual(m.segs[t.vtx - 1].size, { shape: 'rect', w: 20, d: 12 });
  // the size runs on to the next change of size (here: on round the elbow to the box)
  assert.deepEqual(m.segs[m.segs.length - 1].size, { shape: 'rect', w: 16, d: 12 });
  assert.ok(model(solved(j)).pieces.some((p) => p.key === 'run:M' && p.kind === 'transition'));
  const o = addOffset(j, { run: 'R', kind: 'straight', seg: 0 }, [-60, 120], -8);
  assert.ok(o.ok, o.why);
  const r = run(j, 'R');
  assert.equal(r.fixedZ, true);
  near(r.segs[o.vtx].z - r.segs[o.vtx - 1].z, -8, 1e-9, 'down 8"');
  const mm = model(solved(j));
  assert.ok(mm.pieces.some((p) => p.key === 'run:R' && p.kind === 'transition' && p.offset), 'an offset in R');
  assert.equal(addOffset(j, { run: 'R', kind: 'straight', seg: 0 }, [-60, 120], 0.2).ok, false);
});

test('rotate: a whole line turns about the pivot; a branch on it stays tapped; an elbow swings what is after it', () => {
  const j = job();
  // X turned 90 about its start: it runs along +x now
  assert.ok(rotate(j, [{ run: 'X', kind: 'line' }], 90, [60, 72]).ok);
  const x = run(j, 'X');
  nearPt(x.pts[0], [60, 72], 1e-9);
  nearPt(x.pts[1], [96, 72], 1e-9);
  // M turned a little: B (tapped on it) is put back on it
  const j2 = job();
  assert.ok(rotate(j2, [{ run: 'M', kind: 'line' }], 10, [0, 0]).ok);
  const b = run(j2, 'B'), m = run(j2, 'M');
  near(closestOnRun(m, b.pts[0]).dist, 0, 1e-6, 'B still on M');
  // the box at M's end turned with it
  const v1 = j2.vavs.find((v) => v.tag === 'V1');
  near(Math.atan2(v1.dir[1], v1.dir[0]) * 180 / Math.PI, 100, 1e-6, 'V1 turned 10°');
  // M's elbow alone: the leg after it swings round the elbow (a 90 becomes a 60)
  const j3 = job();
  assert.ok(rotate(j3, [{ run: 'M', kind: 'elbow', vtx: 1 }], -30, [0, 0]).ok);
  const el = model(solved(j3)).pieces.find((p) => p.key === 'run:M' && p.kind === 'elbow');
  near((el.angle * 180) / Math.PI, 60, 0.5);
  // B's tap alone: the branch swings round where it taps, still on M
  const j4 = job();
  assert.ok(rotate(j4, [{ run: 'B', kind: 'collar', which: 'start' }], 45, [0, 0]).ok);
  const b4 = run(j4, 'B');
  nearPt(b4.pts[0], [120, 0], 1e-9, 'the tap stays');
  const d = [b4.pts[1][0] - b4.pts[0][0], b4.pts[1][1] - b4.pts[0][1]];
  near(Math.atan2(d[1], d[0]) * 180 / Math.PI, -45, 1e-6, 'the branch at 45° off M');
  assert.equal(j4.terminals.find((t) => t.tag === 'D1').feed.run, 'B', 'D1 stays on B');
  const bad = rotate(job(), [{ run: 'M', kind: 'transition', vtx: 1 }], 15, [0, 0]);
  assert.equal(bad.ok, false);
  assert.equal(rotate(job(), [{ run: 'X', kind: 'line' }], 0, [0, 0]).ok, false);
});

test('draw duct: from a duct\'s side to a box\'s inlet; from a free end it carries on that line', () => {
  const j = job();
  const res = drawDuct(j, [[150, 0], [150, -60], [440, -60]], { size: { shape: 'round', w: 8, d: 8 }, sys: 'SA', from: { run: 'M', point: [150, 0] }, to: { vav: 'V2', side: 'in' } });
  assert.ok(res.ok, res.why);
  const d = run(j, res.made[0]);
  assert.equal(d.start.k, 'tap');
  assert.equal(d.start.on, 'M');
  assert.equal(d.end.k, 'vav_in');
  assert.equal(d.end.tag, 'V2');
  assert.equal(d.zAuto, true);
  const j2 = job();
  const r2 = drawDuct(j2, [[-24, 120], [24, 120], [24, 160]], { size: { shape: 'rect', w: 16, d: 10 }, sys: 'RA', from: { run: 'R', which: 'end' } });
  assert.ok(r2.ok, r2.why);
  assert.deepEqual(r2.made, ['R'], 'R carries on');
  const r = run(j2, 'R');
  nearPt(r.pts[r.pts.length - 1], [24, 160], 1e-9);
  assert.equal(drawDuct(j2, [[0, 0]], { size: { shape: 'round', w: 8, d: 8 } }).ok, false);
  assert.equal(drawDuct(j2, [[0, 0], [50, 0]], { size: null }).ok, false);
  assert.ok(!problems(j).some((p) => p.sev === 'error' && p.items?.includes(`run:${res.made[0]}`)), 'the new duct has no problems');
});

test('connect refuses what cannot be: itself, a box end that would turn round', () => {
  const j = job();
  assert.equal(connect(j, { run: 'X', which: 'end' }, { run: 'X', which: 'start' }).ok, false);
  // O starts on V1's discharge: its far end cannot turn round to be V2's discharge
  assert.equal(connect(j, { run: 'O', which: 'end' }, { vav: 'V2', side: 'out' }).ok, false, 'O starts on V1');
  // (its far end onto V2's inlet is a duct from one box to the next: fine)
  assert.ok(connect(j, { run: 'O', which: 'end' }, { vav: 'V2', side: 'in' }).ok);
  assert.equal(connect(j, { run: 'NOPE', which: 'end' }, { run: 'M', point: [0, 0] }).ok, false);
});

test('a duct drawn from one main onto another taps both: each end has its collar, and a tap at the end turns about its own spot', () => {
  const j = job();
  const res = drawDuct(j, [[100, 0], [100, -30], [60, -30], [60, -50], [90, -50]], { size: { shape: 'round', w: 6, d: 6 }, from: { run: 'M', point: [100, 0] }, to: { run: 'B', point: [120, -50] } });
  assert.ok(res.ok, res.why);
  const d = run(j, res.made[0]);
  assert.deepEqual([d.start.k, d.start.on, d.end.k, d.end.on], ['tap', 'M', 'tap', 'B']);
  const cols = model(solved(j)).pieces.filter((p) => p.key === `run:${d.id}` && p.kind === 'collar').map((p) => p.which).sort();
  assert.deepEqual(cols, ['end', 'start']);
  const end0 = d.pts[d.pts.length - 1].slice();
  assert.ok(rotate(j, [{ run: d.id, kind: 'collar', which: 'end' }], 20, [0, 0]).ok);
  nearPt(run(j, d.id).pts[run(j, d.id).pts.length - 1], end0, 1e-9, 'the end tap stays');
});

test('connect: two systems - the line connected takes the system of the one it connects to (the engine read it wrong)', () => {
  // X (supply, read wrong) tapped onto R (return): X is return now, and says so
  let j = job();
  const res = connect(j, { run: 'X', which: 'end' }, { run: 'R', point: [-60, 120] });
  assert.ok(res.ok, res.why);
  assert.equal(run(j, 'X').sys, 'RA');
  assert.match(res.why, /X is return now, as R \(it was supply\)/);
  assert.equal(run(j, 'R').sys, 'RA', 'the main keeps its system');
  // a branch with lines on it: they come along
  j = job();
  const br = drawDuct(j, [[-60, 120], [-60, 200]], { size: { shape: 'round', w: 8, d: 8 }, sys: 'RA', from: { run: 'R', point: [-60, 120] } });
  assert.ok(br.ok, br.why);
  const r2 = connect(j, { run: 'R', which: 'end' }, { run: 'M', point: [60, 0] });
  assert.ok(r2.ok, r2.why);
  assert.equal(run(j, 'R').sys, 'SA');
  assert.equal(run(j, br.made[0]).sys, 'SA', 'the branch on R comes along');
  assert.match(r2.why, /R and the 1 line on it are supply now/);
  // a new duct drawn onto a line of another system's free end takes that line's system
  j = job();
  const r4 = drawDuct(j, [[-200, 300], [-120, 300], [-120, 120]], { size: { shape: 'rect', w: 16, d: 10 }, sys: 'SA', to: { run: 'R', which: 'start' } });
  assert.ok(r4.ok, r4.why);
  assert.equal(run(j, 'R').sys, 'RA');
  assert.match(r4.why || '', /return now, as R/, 'and says so');
});

test('connect: a box\'s duct read past its inlet runs straight into it - no zig-zag; where it was drawn while the box keeps its casing', () => {
  const j = job();
  const v = j.vavs.find((x) => x.tag === 'V2');
  const port = boxPort(j, v, 'in');
  // a 8" duct along V2's axis (x), its end 2 ft past the inlet's guessed spot, 1" off the axis: kept there, on the axis
  // (round 7: the box sits between its ducts' ends as drawn - 2 ft still leaves it its casing before its outlet's spot)
  j.runs.push({ id: 'Z', sys: 'SA', pts: [[port[0] - 120, port[1] + 1], [port[0] + 24, port[1] + 1]], segs: [{ size: { shape: 'round', w: 8, d: 8 }, z: null }], start: { k: 'cap' }, end: { k: 'open' }, zAuto: true });
  const res = connect(j, { run: 'Z', which: 'end' }, { vav: 'V2', side: 'in' });
  assert.ok(res.ok, res.why);
  const z = run(j, 'Z');
  assert.equal(z.pts.length, 2, 'one straight still');
  nearPt(z.pts[1], [port[0] + 24, port[1]], 1e-6, 'into the inlet where it was drawn');
  assert.equal(z.end.k, 'vav_in');
  // its start end read 30" past (the run the other way round): turned so the box is at its end, and back to a casing's
  // length (19") before the box's outlet spot
  const k = job();
  k.runs.push({ id: 'Z', sys: 'SA', pts: [[port[0] + 30, port[1]], [port[0] - 100, port[1]]], segs: [{ size: { shape: 'round', w: 8, d: 8 }, z: null }], start: { k: 'open' }, end: { k: 'cap' }, zAuto: true });
  assert.ok(connect(k, { run: 'Z', which: 'start' }, { vav: 'V2', side: 'in' }).ok);
  const z2 = run(k, 'Z');
  assert.equal(z2.pts.length, 2);
  nearPt(z2.pts[1], [port[0] + 48 - 19, port[1]], 1e-6, 'into the inlet, the box its casing long');
});

test('connect: a tap by a joint (the line runs on straight at the same size) is fine; by a transition it is refused, named so', () => {
  const j = job();
  // a 14x12 line along x 0..240 with a joint at 120 (the same size each side), a branch coming up from below to x 128
  j.runs.push({ id: 'N', sys: 'SA', pts: [[0, 400], [120, 400], [240, 400]], segs: [{ size: { shape: 'rect', w: 14, d: 12 }, z: null }, { size: { shape: 'rect', w: 14, d: 12 }, z: null }], start: { k: 'cap' }, end: { k: 'cap' }, zAuto: true });
  j.runs.push({ id: 'Q2', sys: 'SA', pts: [[128, 300], [128, 390]], segs: [{ size: { shape: 'rect', w: 18, d: 12 }, z: null }], start: { k: 'cap' }, end: { k: 'open' }, zAuto: true });
  const res = connect(j, { run: 'Q2', which: 'end' }, { run: 'N', point: [128, 400] });
  assert.ok(res.ok, res.why);
  // the same with the line's second part 8x12: a transition there
  const k = job();
  k.runs.push({ id: 'N', sys: 'SA', pts: [[0, 400], [120, 400], [240, 400]], segs: [{ size: { shape: 'rect', w: 14, d: 12 }, z: null }, { size: { shape: 'rect', w: 8, d: 12 }, z: null }], start: { k: 'cap' }, end: { k: 'cap' }, zAuto: true });
  k.runs.push({ id: 'Q2', sys: 'SA', pts: [[128, 300], [128, 390]], segs: [{ size: { shape: 'rect', w: 18, d: 12 }, z: null }], start: { k: 'cap' }, end: { k: 'open' }, zAuto: true });
  const r2 = connect(k, { run: 'Q2', which: 'end' }, { run: 'N', point: [128, 400] });
  assert.equal(r2.ok, false);
  assert.match(r2.why, /Too close to N's transition to tap there/);
});
