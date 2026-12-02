// Risers up through the roof, finished on top (round 7, a set of small buildings: "6" EA up through roof. Terminate
// exhaust duct minimum 24" above roof with bird and insect screen and 45 deg elbow pointing down towards roof"; a
// dryer's 4" duct up through the roof to a roof vent, bought; an intake's gooseneck). The top's elbows, its bird
// screen, rain cap or roof vent; how high it stands; the list, the notes, saved and opened again. Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, ROOF_TOPS } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { setRiserTop, setRiserTo, setEnd } from '../src/takeoff/edit.js';
import { materialList } from '../src/takeoff/engine.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
const solved = (j) => solveHeights(j, { standards: STD }).job;
const model = (j) => buildModel(solved(j), { standards: STD });
const checks = (j) => { const s = solved(j); return runChecks(s, buildModel(s, { standards: STD }), { standards: STD }); };
const list = (j) => { const s = solved(j); return materialList(s, buildModel(s, { standards: STD })); };
const again = (j) => normalizeJob(jobToDesign(j), { standards: STD });
const near = (a, b, tol = 0.05) => a.every((v, i) => Math.abs(v - b[i]) < tol);

// a ventilator's 6" exhaust standing alone at (10 ft, 10 ft), open at 8'-6" (a 9 ft ceiling), the roof at 14 ft; an
// intake's 6" duct in the ceiling running south 4 ft to where it turns up; a dryer's 4" duct from 3 ft up in the wall
const J = (only = null) => only ? keep(J(), only) : normalizeJob({
  job: 'Roof tops', z: { ceil: 9, joist: 14 },
  runs: [
    { id: 'EA-7', sys: 'EA', pts: [[10, 10], [10.5, 10]], sizes: [[6]], start: { k: 'open', note: 'Open ended', bottom_ft: 8.5 }, end: { k: 'riser', alone: true, note: 'up' } },
    { id: 'OA-4', sys: 'OA', pts: [[20, 10], [20, 6]], sizes: [[6]], start: { k: 'cap' }, end: { k: 'riser', note: 'up' } },
    { id: 'EA-9', sys: 'EA', pts: [[30, 10], [30.5, 10]], sizes: [[4]], start: { k: 'open', note: 'Open ended', bottom_ft: 3 }, end: { k: 'riser', alone: true, note: 'up' } },
  ],
}, { standards: STD });

// the job with only these lines in it
function keep(j, ids) {
  j.runs = j.runs.filter((r) => ids.includes(r.id));
  j.order = j.order.filter((e) => e.kind !== 'run' || ids.includes(e.id));
  return j;
}

test('the tops a riser through the roof is finished with', () => {
  assert.deepEqual(Object.keys(ROOF_TOPS), ['open', 'gooseneck', 'down45', 'elbow90', 'cap', 'vent']);
  assert.deepEqual(ROOF_TOPS.down45.elbows, [90, 45]);
  assert.deepEqual(ROOF_TOPS.gooseneck.elbows, [90, 90]);
  assert.equal(ROOF_TOPS.vent.above, false);
});

test('an exhaust up through the roof, 24" above it, an elbow down at 45 degrees with a bird screen', () => {
  const j = J(['EA-7']);
  const res = setRiserTop(j, { run: 'EA-7', which: 'end' }, 'down45');
  assert.ok(res.ok, res.why);
  assert.deepEqual(run(j, 'EA-7').end.roof, { top: 'down45', above: 24, screen: true });
  const m = model(j);
  const st = m.pieces.filter((p) => p.run === 'EA-7' && p.kind === 'straight');
  const zTop = Math.max(...st.map((p) => Math.max(p.a[2], p.b[2])));
  assert.equal(zTop, 168 + 24, 'up to 24" over the 14 ft roof');
  assert.equal(Math.min(...st.map((p) => Math.min(p.a[2], p.b[2]))), 102, 'from its foot at 8\'-6"');
  // its elbows: a 90 over the top toward the way the line was drawn (east), then a 45 down
  const els = m.pieces.filter((p) => p.run === 'EA-7' && p.kind === 'elbow');
  assert.deepEqual(els.map((p) => Math.round((p.angle * 180) / Math.PI)), [90, 45]);
  assert.ok(els.every((p) => p.roofTop && Math.abs(p.R - 9) < 0.01), 'radius elbows, 1.5 x the 6" duct');
  assert.ok(near(els[0].start, [126, 120, 192]) && near(els[0].end, [135, 120, 201]), JSON.stringify([els[0].start, els[0].end]));
  // its outlet 45 degrees down toward the roof, its bird screen across it
  const scr = m.parts.find((p) => p.kind === 'screen' && p.run === 'EA-7');
  assert.ok(scr, 'a bird screen');
  assert.ok(near(scr.dir, [Math.SQRT1_2, 0, -Math.SQRT1_2], 1e-6), JSON.stringify(scr.dir));
  const e = m.ends.find((x) => x.run === 'EA-7' && x.which === 'end');
  assert.equal(e.roof, 'down45');
  assert.ok(near(e.top, scr.at, 1e-6), 'the end\'s top is its outlet');
  // a note that says how it is finished; no problem
  const ps = checks(j);
  const n = ps.find((p) => p.key === 'roof:EA-7:end');
  assert.ok(n && n.sev === 'info' && n.text === 'EA-7 goes up through the roof', JSON.stringify(ps.map((p) => p.text)));
  assert.equal(n.sub, '2\'-0" above the roof: elbow down at 45° (a 90° and a 45°), a bird screen');
  assert.ok(!ps.some((p) => p.sev !== 'info' && /EA-7/.test(p.text)), JSON.stringify(ps.filter((p) => p.sev !== 'info').map((p) => p.text)));
  // the list: the riser to the top, the two elbows, the bird screen
  const L = list(j);
  const row = (item, size) => L.find((r) => r.item === item && r.size === size);
  assert.ok(Math.abs(row('Riser', '6Ø').qty - 7.5) < 0.05, JSON.stringify(L));
  assert.equal(row('Radius elbow 90°', '6Ø')?.qty, 1);
  assert.equal(row('Radius elbow 45°', '6Ø')?.qty, 1);
  assert.equal(row('Bird screen', '6Ø')?.qty, 1);
  // saved and opened again
  assert.deepEqual(jobToDesign(j).runs.find((r) => r.id === 'EA-7').end.roof, { top: 'down45', above_in: 24, screen: true });
  assert.deepEqual(run(again(j), 'EA-7').end.roof, { top: 'down45', above: 24, screen: true });
});

test('an intake\'s duct turning up through the roof: a gooseneck, 30" above it, no screen when told; a 90 out sideways', () => {
  const j = J();
  assert.ok(setRiserTop(j, { run: 'OA-4', which: 'end' }, 'gooseneck', { above: 30, screen: false }).ok);
  let m = model(j);
  const els = m.pieces.filter((p) => p.run === 'OA-4' && p.kind === 'elbow' && p.roofTop);
  assert.deepEqual(els.map((p) => Math.round((p.angle * 180) / Math.PI)), [90, 90]);
  // the line runs south: over the top to the south, then down
  const top = els[0].start;
  assert.equal(top[2], 168 + 30);
  assert.ok(els[1].end[1] < top[1] && els[1].end[2] < els[1].start[2], 'down, south of the riser');
  assert.ok(!m.parts.some((p) => p.kind === 'screen' && p.run === 'OA-4'), 'no screen');
  assert.ok(list(j).find((r) => r.item === 'Radius elbow 90°' && r.size === '6Ø' && r.qty >= 2));
  // kept: its height above the roof and its screen when the top changes
  assert.ok(setRiserTop(j, { run: 'OA-4', which: 'end' }, 'elbow90').ok);
  assert.deepEqual(run(j, 'OA-4').end.roof, { top: 'elbow90', above: 30, screen: false });
  m = model(j);
  assert.equal(m.pieces.filter((p) => p.run === 'OA-4' && p.kind === 'elbow' && p.roofTop).length, 1);
  // back to the roof, as drawn
  assert.ok(setRiserTop(j, { run: 'OA-4', which: 'end' }, '').ok);
  assert.equal(run(j, 'OA-4').end.roof, undefined);
  assert.equal(model(j).pieces.filter((p) => p.roofTop).length, 0);
});

test('a dryer\'s duct up to its roof vent (bought): no elbows, it stops at the roof; a rain cap', () => {
  const j = J(['EA-9']);
  assert.ok(setRiserTop(j, { run: 'EA-9', which: 'end' }, 'vent').ok);
  assert.deepEqual(run(j, 'EA-9').end.roof, { top: 'vent', above: 0, screen: false });
  const m = model(j);
  const st = m.pieces.filter((p) => p.run === 'EA-9' && p.kind === 'straight');
  assert.equal(Math.max(...st.map((p) => Math.max(p.a[2], p.b[2]))), 168, 'to the roof');
  assert.ok(m.parts.some((p) => p.kind === 'roofvent' && p.run === 'EA-9'));
  const L = list(j);
  assert.equal(L.find((r) => r.item === 'Roof vent (by others)' && r.size === '4Ø')?.qty, 1);
  assert.equal(L.find((r) => r.group === 'Air devices' && r.item === 'Roof vent (by others)')?.group, 'Air devices');
  const n = checks(j).find((p) => p.key === 'roof:EA-9:end');
  assert.equal(n.text, 'EA-9 goes up to a roof vent');
  // a rain cap instead: 24" above the roof, listed with the accessories
  assert.ok(setRiserTop(j, { run: 'EA-9', which: 'end' }, 'cap').ok);
  assert.deepEqual(run(j, 'EA-9').end.roof, { top: 'cap', above: 24, screen: false });
  assert.equal(list(j).find((r) => r.item === 'Rain cap' && r.size === '4Ø')?.qty, 1);
});

test('a riser going up to a unit has the unit on top: no roof top of its own; another end kind drops it', () => {
  const j = J();
  assert.ok(setRiserTop(j, { run: 'EA-7', which: 'end' }, 'open').ok);
  // a unit named on it: the top goes, the unit is its top
  assert.ok(setRiserTo(j, { run: 'EA-7', which: 'end' }, 'EF-9').ok);
  assert.equal(run(j, 'EA-7').end.roof, undefined);
  const res = setRiserTop(j, { run: 'EA-7', which: 'end' }, 'gooseneck');
  assert.equal(res.ok, false);
  assert.match(res.why, /goes up to EF-9/);
  // not a riser: refused
  const r2 = setRiserTop(j, { run: 'OA-4', which: 'start' }, 'open');
  assert.equal(r2.ok, false);
  // made another end: the top goes with the riser
  assert.ok(setRiserTop(j, { run: 'OA-4', which: 'end' }, 'open').ok);
  assert.ok(setEnd(j, { run: 'OA-4', which: 'end' }, 'cap').ok);
  assert.equal(run(j, 'OA-4').end.roof, undefined);
  // a file's top on a riser to a unit is not read; a bad one is not read
  const k = normalizeJob({ job: 'x', runs: [{ id: 'EA-1', sys: 'EA', pts: [[0, 0], [1, 0]], sizes: [[6]], start: { k: 'cap' }, end: { k: 'riser', tag: 'EF-1', roof: { top: 'open' } } }, { id: 'EA-2', sys: 'EA', pts: [[5, 0], [6, 0]], sizes: [[6]], start: { k: 'cap' }, end: { k: 'riser', roof: { top: 'chimney' } } }] }, { standards: STD });
  assert.equal(run(k, 'EA-1').end.roof, undefined);
  assert.equal(run(k, 'EA-2').end.roof, undefined);
});

test('a ventilator\'s duct standing alone on the fan in the ceiling: from the fan\'s top up through the roof (round 7)', () => {
  const j = normalizeJob({
    job: 'Ventilator', z: { ceil: 9, joist: 14 },
    units: [{ tag: 'EF-9', type: 'EF', xy: [10, 10], size: { l: 12, w: 12, h: 10 }, by_hand: true }],
    runs: [{ id: 'EA-8', sys: 'EA', pts: [[10, 10], [10.5, 10]], sizes: [[6]], start: { k: 'unit', tag: 'EF-9' }, end: { k: 'riser', alone: true, note: 'up', roof: { top: 'down45' } } }],
  }, { standards: STD });
  const m = model(j);
  const fan = m.parts.find((p) => p.kind === 'unit' && p.tag === 'EF-9');
  assert.ok(fan, JSON.stringify(m.parts.map((p) => p.kind)));
  // the fan just over the 9 ft ceiling (its own height, not the riser's), the riser from its top
  assert.equal(fan.at[2], 108 + 6 + 5);
  const st = m.pieces.filter((p) => p.run === 'EA-8' && p.kind === 'straight');
  assert.equal(Math.min(...st.map((p) => Math.min(p.a[2], p.b[2]))), 124, 'from the fan\'s top');
  assert.equal(Math.max(...st.map((p) => Math.max(p.a[2], p.b[2]))), 192, 'to 24" over the roof');
  const foot = m.ends.find((e) => e.run === 'EA-8' && e.which === 'start');
  assert.equal(foot.kind, 'unit');
  assert.equal(foot.tag, 'EF-9');
  const ps = checks(j);
  assert.ok(!ps.some((p) => /EA-8 is open below/.test(p.text)), 'not open below: on the fan');
  assert.ok(!ps.some((p) => p.sev !== 'info'), JSON.stringify(ps.filter((p) => p.sev !== 'info').map((p) => p.text)));
});

test('a riser alone\'s length in the list: up from its foot (its Bottom, or the fan it stands on) to the roof or its top over it', async () => {
  const { runLength } = await import('../src/takeoff/job.js');
  const j = normalizeJob({
    job: 'Lengths', z: { ceil: 9, joist: 14 },
    units: [{ tag: 'EF-9', type: 'EF', xy: [10, 10], size: { l: 12, w: 12, h: 10 }, by_hand: true }],
    runs: [
      // an exhaust fan's duct down from the roof, open 9" under the 9 ft ceiling: 8'-3" to 14 ft
      { id: 'EA-1', sys: 'EA', pts: [[0, 0], [0.5, 0]], sizes: [[14, 12]], start: { k: 'open', note: 'Open ended', bottom_ft: 8.25 }, end: { k: 'riser', alone: true, tag: 'EF-3', note: 'Up to EF-3' } },
      // just in the ceiling: 9'-3" up
      { id: 'EA-2', sys: 'EA', pts: [[5, 0], [5.5, 0]], sizes: [[14, 12]], start: { k: 'open', note: 'Open ended' }, end: { k: 'riser', alone: true, note: 'up' } },
      // on the fan (its top 10'-4") to 24" over the roof
      { id: 'EA-8', sys: 'EA', pts: [[10, 10], [10.5, 10]], sizes: [[6]], start: { k: 'unit', tag: 'EF-9' }, end: { k: 'riser', alone: true, note: 'up', roof: { top: 'gooseneck' } } },
    ],
  }, { standards: STD });
  assert.equal(runLength(run(j, 'EA-1'), j), 168 - 99);
  assert.equal(runLength(run(j, 'EA-2'), j), 168 - 111);
  assert.equal(runLength(run(j, 'EA-8'), j), 192 - 124);
  // the list's riser lengths agree (EA-1's 12" damper aside: none here)
  const L = list(j);
  assert.ok(Math.abs(L.find((r) => r.item === 'Riser' && r.size === '14×12').qty - (69 + 57) / 12) < 0.06, JSON.stringify(L));
  assert.ok(Math.abs(L.find((r) => r.item === 'Riser' && r.size === '6Ø').qty - 68 / 12) < 0.06);
});

test('a riser through the floor above: up two levels to that roof, its top there; saved and opened again (round 7)', async () => {
  const { setRiserFloors } = await import('../src/takeoff/edit.js');
  const { runLength } = await import('../src/takeoff/job.js');
  // a first floor's 4" dryer duct on its booster fan in the ceiling, up through the second floor to the roof with a
  // gooseneck (levels 14 ft apart)
  const j = normalizeJob({
    job: 'Two floors', z: { ceil: 9, joist: 12 },
    units: [{ tag: 'BF-9', type: 'BF', xy: [10, 10], size: { l: 7, w: 8, h: 18 }, by_hand: true }],
    runs: [{ id: 'EA-3', sys: 'EA', pts: [[10, 10], [10.5, 10]], sizes: [[4]], start: { k: 'unit', tag: 'BF-9' }, end: { k: 'riser', alone: true, note: 'up', roof: { top: 'gooseneck' } } }],
  }, { standards: STD });
  const one = runLength(run(j, 'EA-3'), j);
  const res = setRiserFloors(j, { run: 'EA-3', which: 'end' }, 2);
  assert.ok(res.ok, res.why);
  assert.equal(run(j, 'EA-3').end.floors, 2);
  assert.equal(runLength(run(j, 'EA-3'), j), one + 168, 'one level more of riser');
  const m = model(j);
  const st = m.pieces.filter((p) => p.run === 'EA-3' && p.kind === 'straight');
  assert.equal(Math.max(...st.map((p) => Math.max(p.a[2], p.b[2]))), 2 * 168 + 24, 'to 24" over the second level\'s roof');
  const patch = m.parts.find((p) => p.kind === 'roofpatch' && p.run === 'EA-3');
  assert.ok(patch && patch.at[2] === 2 * 168, 'its roof patch up there');
  assert.equal(m.pieces.filter((p) => p.run === 'EA-3' && p.kind === 'elbow').length, 2, 'the gooseneck on top');
  // kept through a save
  const k = again(j);
  assert.equal(run(k, 'EA-3').end.floors, 2);
  // a riser at a line's end (not alone) climbs too; one level is the plain riser again
  const j2 = J(['OA-4']);
  assert.ok(setRiserFloors(j2, { run: 'OA-4', which: 'end' }, 3).ok);
  const top2 = Math.max(...model(j2).pieces.filter((p) => p.run === 'OA-4' && p.riser).map((p) => Math.max(p.a[2], p.b[2])));
  assert.equal(top2, 3 * 168);
  assert.ok(setRiserFloors(j2, { run: 'OA-4', which: 'end' }, 1).ok);
  assert.equal(run(j2, 'OA-4').end.floors, undefined);
  // refused: not a riser, too many levels
  assert.equal(setRiserFloors(j2, { run: 'OA-4', which: 'start' }, 2).ok, false);
  assert.equal(setRiserFloors(j2, { run: 'OA-4', which: 'end' }, 9).ok, false);
});

test('a riser alone made on a line already standing on its fan: the foot stays on the fan (round 7)', () => {
  // the duct tool puts a line drawn from a unit on it; its End made a riser alone after (it was refused)
  const j = normalizeJob({
    job: 'Booster', z: { ceil: 9, joist: 12 },
    units: [{ tag: 'BF-9', type: 'BF', xy: [10, 10], size: { l: 7, w: 8, h: 18 }, by_hand: true }],
    runs: [{ id: 'EA-4', sys: 'EA', pts: [[10, 10], [10.5, 10]], sizes: [[4]], start: { k: 'unit', tag: 'BF-9' }, end: { k: 'cap' } }],
  }, { standards: STD });
  const res = setEnd(j, { run: 'EA-4', which: 'end' }, 'alone');
  assert.ok(res.ok, res.why);
  assert.deepEqual(run(j, 'EA-4').start, { k: 'unit', tag: 'BF-9' }, 'its foot still on the fan');
  assert.ok(run(j, 'EA-4').end.alone);
  const m = model(j);
  const foot = m.ends.find((e) => e.run === 'EA-4' && e.which === 'start');
  assert.equal(foot.kind, 'unit');
  // another connection is still refused
  const k = normalizeJob({
    job: 'Tapped', z: { ceil: 9, joist: 12 },
    runs: [
      { id: 'M', sys: 'EA', pts: [[0, 0], [0, 20]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'cap' } },
      { id: 'EA-5', sys: 'EA', pts: [[0, 10], [3, 10]], sizes: [[6]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
    ],
  }, { standards: STD });
  assert.equal(setEnd(k, { run: 'EA-5', which: 'end' }, 'alone').ok, false);
});
