// A tee down (round 7): a drop off a duct's bottom to the unit under it, the duct carrying on - an air handler on its
// room's floor feeding the duct over it through two outlets. The unit stands on the floor under its drops; what is typed
// on a unit the takeoff put over its risers (its CFM, size, kind) is kept; units list as their own air system; a tall
// unit low ducts come into stands on the floor; a condensing unit stands outdoors on its pad. Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, unitSystem, unitKind } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { addRisingBranch, setRisingWay, setRisingTo, setUnit, dropUnitsWithoutRisers } from '../src/takeoff/edit.js';
import { materialList, itemInfo } from '../src/takeoff/engine.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
const solved = (j) => solveHeights(j, { standards: STD }).job;
const model = (j) => buildModel(solved(j), { standards: STD });
const problems = (j) => { const s = solved(j); return runChecks(s, buildModel(s, { standards: STD }), { standards: STD }); };

// a 30x24 supply main S, capped both ends, its bottom 8'-0" up (middle 9'-0")
const D = () => normalizeJob({
  job: 'Tee down', z: { ceil: 9, joist: 13, exposed: true },
  runs: [{ id: 'S', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[30, 24]], zs: [9], fixed_z: true, start: { k: 'cap' }, end: { k: 'cap' } }],
}, { standards: STD });

test('a tee down: its drop goes off the duct\'s bottom down to the unit, which stands on the floor under it', () => {
  const j = D();
  let res = addRisingBranch(j, { run: 'S', kind: 'straight', seg: 0 }, [16 * 12, 0], { size: { w: 14, d: 14 }, to: 'ahu-3', down: true });
  assert.ok(res.ok, res.why);
  res = addRisingBranch(j, { run: 'S', kind: 'straight', seg: 0 }, [19 * 12, 0], { size: { w: 14, d: 14 }, to: 'AHU-3', down: true });
  assert.ok(res.ok, res.why);
  const ac = run(j, 'S').acc;
  assert.ok(ac.every((a) => a.down && a.to === 'AHU-3'));
  const m = model(j);
  const drops = m.pieces.filter((p) => p.rising != null);
  assert.equal(drops.length, 2);
  for (const d of drops) {
    assert.ok(d.drop && d.down && !d.riser, 'listed as a drop');
    assert.ok(Math.abs(d.a[2] - 96) < 0.01, 'from the duct\'s bottom (8\'-0")');
    assert.ok(d.b[2] < d.a[2], 'down');
  }
  const u = m.parts.find((p) => p.tag === 'AHU-3');
  assert.ok(u && u.kind === 'unit' && u.onFloor, 'on the floor, not on the roof');
  const top = u.at[2] + u.size.h / 2;
  assert.ok(Math.abs(u.at[2] - u.size.h / 2 - 4) < 0.01, 'on its 4" pad');
  for (const d of drops) assert.ok(Math.abs(d.b[2] - top) < 0.01, 'the drop lands on the unit\'s top');
  // the takeoff list says Drop
  const s = solved(j);
  const list = materialList(s, buildModel(s, { standards: STD }));
  assert.ok(list.some((r) => /^Drop/.test(r.item) && r.size === '14×14'), JSON.stringify(list.map((r) => r.item)));
  assert.ok(list.some((r) => r.group === 'Units' && /Air handler/.test(r.item) && r.size === 'AHU-3'), JSON.stringify(list.filter((r) => r.group === 'Units')));
  // saved and opened again: still a tee down
  const again = normalizeJob(jobToDesign(j), { standards: STD });
  assert.ok(run(again, 'S').acc.every((a) => a.down && a.to === 'AHU-3'));
  // its unit's warning says drop
  assert.ok(problems(j).some((p) => /S's drop goes down to AHU-3, which is not on the schedules/.test(p.text)));
});

test('a tee up made a tee down and back: PROPERTIES\' Branch row', () => {
  const j = D();
  assert.ok(addRisingBranch(j, { run: 'S', kind: 'straight', seg: 0 }, [10 * 12, 0], { size: { w: 14, d: 14 }, to: 'AHU-3' }).ok);
  let u = model(j).parts.find((p) => p.tag === 'AHU-3');
  assert.equal(u.kind, 'rtu', 'up: on the roof');
  assert.ok(setRisingWay(j, { run: 'S', kind: 'accessory', acc: 0 }, true).ok);
  u = model(j).parts.find((p) => p.tag === 'AHU-3');
  assert.ok(u.kind === 'unit' && u.onFloor, 'down: on the floor');
  assert.ok(setRisingWay(j, { run: 'S', kind: 'accessory', acc: 0 }, false).ok);
  assert.equal(run(j, 'S').acc[0].down, undefined);
  assert.equal(setRisingWay(j, { run: 'S', kind: 'accessory', acc: 5 }, true).ok, false);
  // no unit: a stub of drop under the duct, said as a note
  assert.ok(setRisingWay(j, { run: 'S', kind: 'accessory', acc: 0 }, true).ok);
  assert.ok(setRisingTo(j, { run: 'S', kind: 'accessory', acc: 0 }, '').ok);
  const d = model(j).pieces.find((p) => p.rising === 0);
  assert.ok(d.b[2] < d.a[2] && d.a[2] - d.b[2] >= 6);
  assert.ok(problems(j).some((p) => p.text === 'S has a drop off its bottom'));
});

test('a unit over its risers keeps what is typed on it: its CFM, size and kind (they were made again from the schedule)', () => {
  const j = D();
  assert.ok(addRisingBranch(j, { run: 'S', kind: 'straight', seg: 0 }, [16 * 12, 0], { size: { w: 14, d: 14 }, to: 'AHU-3', down: true }).ok);
  assert.ok(addRisingBranch(j, { run: 'S', kind: 'straight', seg: 0 }, [19 * 12, 0], { size: { w: 14, d: 14 }, to: 'AHU-3', down: true }).ok);
  assert.ok(setUnit(j, 'AHU-3', { cfm: 5200 }).ok);
  assert.ok(setUnit(j, 'AHU-3', { size: { l: 80, w: 30, h: 60 } }).ok);
  // another change to the job works the units out again: the typed values stay
  assert.ok(addRisingBranch(j, { run: 'S', kind: 'straight', seg: 0 }, [4 * 12, 0], { size: { w: 10, d: 10 }, to: 'RTU-9' }).ok);
  const e = j.equipment.find((x) => x.tag === 'AHU-3');
  assert.equal(e.cfm, 5200);
  assert.deepEqual(e.size, { l: 80, w: 30, h: 60 });
  const u = model(j).parts.find((p) => p.tag === 'AHU-3');
  assert.deepEqual(u.size, { l: 80, w: 30, h: 60 }, 'built at its typed size');
  assert.ok(Math.abs(u.at[2] - (4 + 60 / 2)) < 0.01);
  assert.ok(!problems(j).some((p) => /AHU-3, which is not on the schedules/.test(p.text)), 'typed: looked at, no warning');
  assert.ok(!problems(j).some((p) => p.kind === 'clash'), 'its drops land on it: no crash');
  // saved and opened again: kept, over its drops again
  const again = normalizeJob(jobToDesign(j), { standards: STD });
  const e2 = again.equipment.find((x) => x.tag === 'AHU-3');
  assert.equal(e2.cfm, 5200);
  assert.deepEqual(e2.size, { l: 80, w: 30, h: 60 });
  assert.equal(again.equipment.filter((x) => x.tag === 'AHU-3').length, 1);
  assert.ok(Math.abs(e2.xy[0] - 17.5 * 12) < 0.01, 'over its drops');
  // its drops gone to another unit: it goes with them (as every change in PROPERTIES does after its edit)
  assert.ok(setRisingTo(again, { run: 'S', kind: 'accessory', acc: 0 }, 'AHU-4').ok);
  assert.ok(setRisingTo(again, { run: 'S', kind: 'accessory', acc: 1 }, 'AHU-4').ok);
  assert.ok(dropUnitsWithoutRisers(again));
  assert.ok(!again.equipment.some((x) => x.tag === 'AHU-3'));
  assert.ok(again.equipment.some((x) => x.tag === 'AHU-4'));
});

test('units list as their own air system: an exhaust fan Exhaust, a condensing unit none; a condensing unit is ACCU', () => {
  assert.equal(unitSystem('EF'), 'EA');
  assert.equal(unitSystem('EF-9'), 'EA');
  assert.equal(unitSystem('ACCU'), null);
  assert.equal(unitSystem('RF-1'), 'RA');
  assert.equal(unitSystem('AHU'), 'SA');
  assert.equal(unitKind('CU-1'), 'ACCU');
  assert.equal(unitKind('ACCU-5'), 'ACCU');
  const j = normalizeJob({
    job: 'Units', z: { ceil: 9, joist: 14 },
    runs: [{ id: 'O', sys: 'OA', pts: [[0, 0], [0, 4]], sizes: [[30, 8]], zs: [3], fixed_z: true, start: { k: 'open', existing: true }, end: { k: 'unit', tag: 'PU-1' } }],
    units: [
      { tag: 'EF-9', type: 'EF', xy: [20, 0], size: { l: 24, w: 24, h: 36 }, by_hand: true },
      { tag: 'CU-4', type: 'ACCU', xy: [40, 20], size: { l: 60, w: 40, h: 18 } },
      { tag: 'PU-1', type: 'UNIT', xy: [0, 5.5], size: { l: 40, w: 30, h: 80 }, dir: [0, 1], by_hand: true },
    ],
  }, { standards: STD });
  assert.equal(itemInfo(j, 'equipment:EF-9').sys, 'EA');
  assert.equal(itemInfo(j, 'equipment:CU-4').sys, null);
  assert.match(itemInfo(j, 'equipment:CU-4').sub, /condensing unit/);
  const m = model(j);
  const accu = m.parts.find((p) => p.tag === 'CU-4');
  assert.ok(accu.onGrade && Math.abs(accu.at[2] - (6 + 48 / 2)) < 0.01, 'outdoors on its pad, a condensing unit\'s height (a plan draws none)');
  const ppu = m.parts.find((p) => p.tag === 'PU-1');
  assert.ok(ppu.at[2] - ppu.size.h / 2 >= 4 - 0.01, 'a tall unit low ducts come into stands on the floor, not through it');
});

test('a break left in a drawn line with its heights set goes (nothing changes there); a split by hand, a step, a wall change stay', async () => {
  const { tidyAuto, splitAt } = await import('../src/takeoff/edit.js');
  const j = normalizeJob({
    job: 'Tidy', z: { ceil: 9, joist: 14 },
    runs: [
      // S: a break a foot from its cap (the drawn line's), then a split by hand
      { id: 'S', sys: 'SA', pts: [[0, 0], [1, 0], [12, 0], [20, 0]], sizes: [[30, 24], [30, 24], [30, 24]], zs: [9, 9, 9], fixed_z: true, fit: { 2: { split: true } }, start: { k: 'cap' }, end: { k: 'cap' } },
      // T: a step in height at its middle point, U: a wall change
      { id: 'T', sys: 'SA', pts: [[0, 10], [5, 10], [10, 10]], sizes: [[20, 12], [20, 12]], zs: [9, 10], fixed_z: true, start: { k: 'cap' }, end: { k: 'cap' } },
      { id: 'U', sys: 'SA', pts: [[0, 20], [5, 20], [10, 20]], sizes: [[20, 12], [20, 12]], zs: [9, 9], walls: ['double', null], fixed_z: true, start: { k: 'cap' }, end: { k: 'cap' } },
      // B taps on S's last length
      { id: 'B', sys: 'SA', pts: [[16, 0], [16, -6]], sizes: [[10]], zs: [9], fixed_z: true, start: { k: 'tap', on: 'S' }, end: { k: 'cap' } },
    ],
  }, { standards: STD });
  assert.ok(tidyAuto(j).ok);
  assert.equal(run(j, 'S').pts.length, 3, 'the drawn break went, the split by hand stayed');
  assert.equal(run(j, 'S').fit?.[1]?.split, true, 'the split is the new point 1');
  assert.equal(run(j, 'T').pts.length, 3, 'a step in height stays');
  assert.equal(run(j, 'U').pts.length, 3, 'a wall change stays');
  assert.equal(run(j, 'B').start.on, 'S');
  const m = model(j);
  const collar = m.pieces.find((p) => p.run === 'B' && p.kind === 'collar');
  assert.ok(collar && Math.abs(collar.at[0] - 16 * 12) < 1, 'the tap where it was');
});

test('a tee\'s trunk takes in a straight too short to cut beside it; its branch stays where it is and is sent as AlmostCAM\'s Branch position', async () => {
  const { jductcamFromJob } = await import('../src/takeoff/jductcam.js');
  const j = D();
  // 16" from the cap (the drawing's X box): a 26" trunk centred there would leave 3" of straight at the cap
  assert.ok(addRisingBranch(j, { run: 'S', kind: 'straight', seg: 0 }, [16, 0], { size: { w: 14, d: 14 }, to: 'AHU-3', down: true }).ok);
  const m = model(j);
  const t = m.pieces.find((p) => p.kind === 'accessory');
  assert.ok(Math.abs(t.a[0] - 0) < 0.01, 'the trunk starts at the cap');
  assert.ok(Math.abs(t.branchAt - 16) < 0.01, 'its branch 16" in, where it was put');
  assert.ok(!m.pieces.some((p) => p.kind === 'straight' && p.run === 'S' && p.a[0] < 1 && Math.abs(p.b[0] - p.a[0]) < 12 && p.a[2] === p.b[2]), 'no 3" straight at the cap');
  const d = m.pieces.find((p) => p.rising === 0);
  assert.ok(Math.abs(d.a[0] - 16) < 0.01, 'the drop where it was put');
  const out = jductcamFromJob(solved(j), { standards: STD });
  const it = out.items.find((x) => x.type === 'trunking_rising_branch');
  assert.ok(it, JSON.stringify(out.items.map((x) => x.type)));
  const bx = it.fit_params?.branch_x ?? it['fit.branch_x'] ?? it.params?.['fit.branch_x'];
  assert.equal(bx, 16, JSON.stringify(it));
  assert.equal(it.length, 29, 'its trunk: 16" to the branch and 13" past it');
  assert.ok(out.specials.some((s) => /TEE DOWN/.test(s._special)), 'said: its branch on the bottom');
});

test('a drop down through the floor to the bottom of the slab, a screen at its outlet: its turn down, its length, saved', async () => {
  const { setDropEnd } = await import('../src/takeoff/edit.js');
  const { jductcamFromJob } = await import('../src/takeoff/jductcam.js');
  // D: a 14x12 supply line 9'-0" up (middle) turning down at its end
  const j = normalizeJob({
    job: 'Down', z: { ceil: 9, joist: 13, exposed: true },
    runs: [{ id: 'D', sys: 'SA', pts: [[0, 0], [8, 0]], sizes: [[14, 12]], zs: [9], fixed_z: true, start: { k: 'cap' }, end: { k: 'drop' } }],
  }, { standards: STD });
  assert.ok(setDropEnd(j, { run: 'D', which: 'end' }, { bottom: -10, outlet: 'screen_frame' }).ok);
  const m = model(j);
  const turn = m.pieces.find((p) => p.run === 'D' && p.dropTurn);
  assert.ok(turn && turn.kind === 'elbow', 'an elbow down at the end');
  const drop = m.pieces.find((p) => p.run === 'D' && p.drop);
  assert.ok(drop && Math.abs(Math.min(drop.a[2], drop.b[2]) + 10) < 0.01, 'down to 10" below the floor');
  const outlet = m.pieces.find((p) => p.run === 'D' && p.outlet);
  assert.ok(outlet && outlet.fit === 'screen_frame' && Math.abs(outlet.at[2] + 10) < 0.01, 'its screen at the bottom');
  const s = solved(j);
  const rows = materialList(s, buildModel(s, { standards: STD }));
  assert.ok(rows.some((r) => r.item === 'Screen frame' && r.size === '14×12'), JSON.stringify(rows.map((r) => r.item)));
  const dropFt = rows.find((r) => /^Drop/.test(r.item))?.qty;
  assert.ok(dropFt > 8 && dropFt < 10, `the drop's length from its elbow to 10" below the floor (${dropFt} ft)`);
  assert.ok(rows.some((r) => r.group === 'Fittings' && /elbow/i.test(r.item)), 'its elbow counted');
  // what PROPERTIES picks: the turn and the outlet are the drop
  const { refOf } = await import('../src/takeoff/edit.js');
  assert.deepEqual(refOf(turn, 'run:D'), { run: 'D', kind: 'drop', which: 'end' });
  assert.deepEqual(refOf(outlet, 'run:D'), { run: 'D', kind: 'drop', which: 'end' });
  // the checks say where it goes and its outlet
  const note = problems(j).find((p) => p.text === 'D drops down');
  assert.ok(note && /through the floor, 10" below it/.test(note.sub) && /screen frame at its outlet/.test(note.sub), JSON.stringify(note));
  // sent to AlmostCAM as a screen frame
  assert.ok(jductcamFromJob(s, { standards: STD }).items.some((x) => x.type === 'screen_frame'));
  // saved and read back
  const back = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(j))), { standards: STD });
  assert.ok(Math.abs(run(back, 'D').end.bottom + 10) < 1e-3);
  assert.equal(run(back, 'D').end.jt?.type, 'screen_frame');
  // refused: a bottom over the duct; an outlet where an air device is
  assert.equal(setDropEnd(j, { run: 'D', which: 'end' }, { bottom: 200 }).ok, false);
  assert.equal(setDropEnd(j, { run: 'D', which: 'start' }, { bottom: 0 }).ok, false, 'not a drop');
  // blank: back to just over the ceiling; open again
  assert.ok(setDropEnd(j, { run: 'D', which: 'end' }, { bottom: null, outlet: '' }).ok);
  assert.equal(run(j, 'D').end.bottom, undefined);
  assert.equal(run(j, 'D').end.jt, undefined);
});

test('a grille on a drop with its own bottom hangs there (a space with no ceiling), not up at the ceiling', async () => {
  const { setDropEnd } = await import('../src/takeoff/edit.js');
  const j = normalizeJob({
    job: 'Low grille', z: { ceil: 9, joist: 13, exposed: true },
    runs: [{ id: 'R', sys: 'RA', pts: [[0, 0], [8, 0]], sizes: [[20, 12]], zs: [10], fixed_z: true, start: { k: 'cap' }, end: { k: 'drop', grille: 'G-5' } }],
    terminals: [{ tag: 'G-5', sys: 'RA', xy: [8, 0], cfm: 400, neck: [20, 12], face: [24, 16] }],
  }, { standards: STD });
  assert.ok(setDropEnd(j, { run: 'R', which: 'end' }, { bottom: 60 }).ok);
  assert.equal(setDropEnd(j, { run: 'R', which: 'end' }, { outlet: 'screen_frame' }).ok, false, 'its outlet is the grille');
  const g = model(j).parts.find((p) => p.tag === 'G-5');
  assert.ok(g && Math.abs(g.neckTop - 60) < 0.01 && g.at[2] < 60, `at the drop's bottom (${g?.neckTop}, ${g?.at?.[2]})`);
});

test('a round drop off a duct\'s bottom (a hood\'s, a furnace\'s): its collar in the duct, round duct down; refused too big', async () => {
  const { jductcamFromJob } = await import('../src/takeoff/jductcam.js');
  const j = normalizeJob({
    job: 'Round drop', z: { ceil: 9, joist: 12 },
    runs: [{ id: 'X', sys: 'EA', pts: [[0, 0], [12, 0]], sizes: [[10, 8]], start: { k: 'cap' }, end: { k: 'cap' } }],
  }, { standards: STD });
  const res = addRisingBranch(j, { run: 'X', kind: 'straight', seg: 0 }, [6 * 12, 0], { size: { shape: 'round', w: 6, d: 6 }, down: true });
  assert.ok(res.ok, res.why);
  assert.equal(run(j, 'X').acc[0].params['fit.branch_dia'], 6);
  const drop = model(j).pieces.find((p) => p.rising != null);
  assert.deepEqual([drop.size.shape, drop.size.w], ['round', 6], 'round duct down');
  assert.ok(drop.b[2] < drop.a[2], 'down');
  const L = materialList(solved(j), model(j));
  assert.ok(L.some((r) => r.item === 'Tap collar' && r.size === '6Ø' && r.qty === 1), 'its collar listed');
  assert.ok(L.some((r) => /^Drop/.test(r.item) && r.size === '6Ø'), 'its duct down listed');
  assert.ok(!L.some((r) => /rising/i.test(r.item)), 'no rectangular rising branch');
  // AlmostCAM: the straight, and a spin-in collar for its bottom
  const cam = jductcamFromJob(solved(j), { standards: STD });
  assert.ok(cam.items.some((i) => i.type === 'round_collar' && i.diameter === 6));
  assert.ok(!cam.items.some((i) => i.type === 'trunking_rising_branch'));
  // too big for the duct's bottom
  assert.match(addRisingBranch(j, { run: 'X', kind: 'straight', seg: 0 }, [3 * 12, 0], { size: { shape: 'round', w: 10, d: 10 }, down: true }).why, /needs a duct at least 12" wide/);
});
