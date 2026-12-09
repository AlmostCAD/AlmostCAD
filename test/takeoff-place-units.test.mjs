// A unit and an air device put in by hand in TAKEOFF (round 7: a fan coil the engine did not read left its ducts nothing
// to end on; an air device it did not read could only go on a duct's end): placed, drawn, connected, moved, deleted,
// counted and kept in the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, scheduleRow } from '../src/takeoff/job.js';
import { addUnit, setUnit, addDevice, deletePieces, move, rotate, drawDuct, connect, nextUnitTag, unitKind, UNIT_KINDS, setRiserTo, scheduleCfm } from '../src/takeoff/edit.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';
import { materialList, TakeoffModel, itemSig } from '../src/takeoff/engine.js';
import { connectorMethods } from '../src/takeoff/connectors.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const J = {
  job: 'units', z: { ceil: 9, joist: 12 },
  air_types: { S1: { service: 'SUPPLY', type: 'diffuser', neck_in: '8"Ø', face_in: '24x24' }, R5: { service: 'RETURN', type: 'grille', neck_in: '22x22' } },
  runs: [{ id: 'SA-1', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: ['12x8'], start: { k: 'open' }, end: { k: 'cap' } }],
  terminals: [],
};
const job = () => normalizeJob(clone(J), { standards: STD });

test('a unit\'s kind is its tag\'s letters; the next tag of a kind is free', () => {
  assert.equal(unitKind('FCU-2'), 'FCU');
  assert.equal(unitKind('uv-1.03'), 'UV');
  assert.equal(unitKind('EF3'), 'EF');
  assert.equal(unitKind('BLOWER-1'), 'UNIT');
  const j = job();
  assert.equal(nextUnitTag(j, 'FCU'), 'FCU-1');
  assert.ok(addUnit(j, { type: 'FCU', xy: [-60, 0] }).ok);
  assert.ok(addUnit(j, { tag: 'FCU-4', xy: [-60, 120] }).ok);
  assert.equal(nextUnitTag(j, 'FCU'), 'FCU-5');
});

test('a unit put in: its tag, kind, size and the way it lies; a tag that is taken or wrong is refused', () => {
  const j = job();
  const res = addUnit(j, { tag: 'fcu-2', xy: [-60, 0], dir: [0, 2] });
  assert.ok(res.ok);
  assert.equal(res.tag, 'FCU-2');
  assert.deepEqual(res.madeKeys, ['equipment:FCU-2']);
  const e = j.equipment.find((x) => x.tag === 'FCU-2');
  assert.equal(e.type, 'FCU');
  assert.deepEqual(e.size, UNIT_KINDS.FCU.size, 'its kind\'s size when none was given');
  assert.deepEqual(e.dir, [0, 1]);
  assert.ok(e.byHand);
  assert.ok(j.order.some((o) => o.kind === 'equipment' && o.id === 'FCU-2'));
  assert.match(addUnit(j, { tag: 'FCU-2', xy: [0, 0] }).why, /in the takeoff already/);
  assert.match(addUnit(j, { tag: 'FCU 2!!', xy: [0, 0] }).why, /not a unit's tag/);
  assert.match(addUnit(j, { tag: 'EF-1', xy: [0, 0], size: { l: 0, w: 10, h: 10 } }).why, /length, width and height/);
  assert.match(addUnit(j, { tag: 'EF-1', xy: null }).why, /Click where/);
  // its own values changed
  assert.ok(setUnit(j, 'FCU-2', { size: { l: 40 }, cfm: 400, type: 'UV' }).ok);
  assert.deepEqual(e.size, { l: 40, w: 24, h: 12 });
  assert.equal(e.cfm, 400);
  assert.equal(e.type, 'UV');
  assert.match(setUnit(j, 'NOPE', { cfm: 1 }).why, /not in the takeoff/);
});

test('a unit is drawn as a box with its two ends; a duct drawn from one end and onto the other ends on it', () => {
  const j = job();
  assert.ok(addUnit(j, { tag: 'FCU-1', xy: [-60, 0], size: { l: 48, w: 24, h: 12 } }).ok);
  let m = buildModel(j, { standards: STD });
  const part = m.parts.find((p) => p.kind === 'unit' && p.tag === 'FCU-1');
  assert.ok(part);
  assert.deepEqual(part.ports.map((p) => [p.side, p.at.slice(0, 2)]), [['a', [-84, 0]], ['b', [-36, 0]]]);
  assert.ok(m.boxes.some((b) => b.key === 'equipment:FCU-1'), 'it can be picked and it clashes');
  // a duct from its end b to SA-1's open start: on the unit at one end, one line with SA-1 at the other
  const r = drawDuct(j, [[-36, 0], [0, 0]], { size: { shape: 'rect', w: 12, d: 8 }, sys: 'SA', from: { equipment: 'FCU-1' }, to: { run: 'SA-1', which: 'start' } });
  assert.ok(r.ok, r.why);
  const line = j.runs.find((x) => [x.start, x.end].some((e) => e.k === 'unit' && e.tag === 'FCU-1'));
  assert.ok(line, 'a line ends on FCU-1');
  // at the ducts' height
  m = buildModel(j, { standards: STD });
  const z = line.segs[0].z;
  if (z != null) assert.equal(m.parts.find((p) => p.kind === 'unit').at[2], z);
  // no problem said of the unit end
  const probs = runChecks(j, m, { standards: STD });
  assert.ok(!probs.some((p) => /FCU-1/.test(p.text) && p.sev !== 'info'), probs.map((p) => p.text).join(' | '));
  // an end connected to a unit that is not there is refused
  assert.match(connect(j, { run: 'SA-1', which: 'end' }, { equipment: 'NOPE' }).why, /not in the takeoff/);
});

test('a unit is built again when a duct goes onto it: it stands at that duct\'s height (an edit keeps what it did not touch)', () => {
  const j = job();
  assert.ok(addUnit(j, { tag: 'FCU-1', xy: [-60, 0], size: { l: 24, w: 40, h: 12 } }).ok);
  const tm = new TakeoffModel(j, STD);
  const before = tm.item('equipment:FCU-1').parts.find((p) => p.kind === 'unit').at[2];
  // a return set at 140" drawn onto its end b, as an edit does it (a copy of the job; what is the same keeps its model)
  const j2 = clone(j);
  assert.ok(drawDuct(j2, [[0, 0], [-48, 0]], { size: { shape: 'rect', w: 20, d: 10 }, sys: 'RA', z: 140, to: { equipment: 'FCU-1' } }).ok);
  const tm2 = new TakeoffModel(j2, STD);
  for (const k of ['equipment:FCU-1']) if (itemSig(j, k) === itemSig(j2, k)) tm2.cache.set(k, tm.cache.get(k));
  const after = tm2.item('equipment:FCU-1').parts.find((p) => p.kind === 'unit').at[2];
  assert.notEqual(before, 140);
  assert.equal(after, 140, 'the unit at the height of the duct on it');
});

test('a duct on one end of a short, wide unit leaves its other end free (a fan coil 23" long, 46" wide)', () => {
  const j = job();
  assert.ok(addUnit(j, { tag: 'FCU-8', xy: [-60, 0], size: { l: 23, w: 46, h: 12 }, dir: [0, 1] }).ok);
  // the return drawn onto its north end
  const r = drawDuct(j, [[-60, 40], [-60, 11.5]], { size: { shape: 'rect', w: 27, d: 8 }, sys: 'RA', to: { equipment: 'FCU-8' } });
  assert.ok(r.ok, r.why);
  const keys = ['equipment:FCU-8', ...j.runs.map((x) => `run:${x.id}`)];
  const self = { ws: { job: j, tm: new TakeoffModel(j, STD), order: keys, shown: keys.length } };
  const ends = connectorMethods.connectorList.call(self).filter((c) => c.kind === 'unit');
  assert.deepEqual(ends.map((c) => [c.side, Math.round(c.at[1] * 10) / 10, c.free]), [['a', -11.5, true], ['b', 11.5, false]], 'the south end is free, the north one taken');
});

test('a riser drawn by hand goes up to the unit typed: it stands on the roof over its risers, with its schedule\'s cfm', () => {
  // (round 7: RTU-1's risers drawn by hand said only "up"; a takeoff read before the fix kept the rooftop units bare 1..6)
  const D = clone(J);
  D.runs.push({ id: 'SA-2', sys: 'SA', pts: [[40, 0], [40, 10]], sizes: ['26x10'], start: { k: 'riser', note: 'up' }, end: { k: 'open' } });
  D.runs.push({ id: 'RA-2', sys: 'RA', pts: [[44, 0], [44, 10]], sizes: ['26x14'], start: { k: 'riser', note: 'up' }, end: { k: 'open' } });
  D.schedules = { rtu: [{ tag: '1', max_supply_cfm: 2000 }, { tag: 'RTU-2', max_supply_cfm: 1250 }], fcu: [] };
  const j = normalizeJob(D, { standards: STD });
  assert.ok(setRiserTo(j, { run: 'SA-2', which: 'start' }, 'rtu-1').ok);
  assert.ok(setRiserTo(j, { run: 'RA-2', which: 'start' }, 'RTU-1').ok);
  assert.deepEqual(j.runs.find((r) => r.id === 'SA-2').start, { k: 'riser', note: 'Up to RTU-1', tag: 'RTU-1' });
  // at once, and read again as on opening: RTU-1 over its two risers, 2000 cfm from the schedule's row 1
  for (const k of [j, normalizeJob(jobToDesign(j), { standards: STD })]) {
    const u = k.equipment.find((e) => e.tag === 'RTU-1');
    assert.equal(u?.cfm, 2000);
    assert.equal(u.risers.length, 2);
    assert.ok(k.order.some((o) => o.kind === 'equipment' && o.id === 'RTU-1'), 'in the reading order: it is built');
  }
  assert.match(setRiserTo(j, { run: 'SA-1', which: 'start' }, 'RTU-1').why, /no riser/);
  assert.match(setRiserTo(j, { run: 'SA-2', which: 'start' }, 'up to the roof!').why, /not a unit's tag/);
  assert.ok(setRiserTo(j, { run: 'SA-2', which: 'start' }, '').ok);
  assert.ok(setRiserTo(j, { run: 'RA-2', which: 'start' }, '').ok);
  assert.deepEqual(j.runs.find((r) => r.id === 'SA-2').start, { k: 'riser', note: 'up' });
  assert.ok(!j.equipment.some((e) => e.tag === 'RTU-1') && !j.order.some((o) => o.id === 'RTU-1'), 'no riser up to it: gone');
  assert.equal(scheduleRow(j, 'RTU-2')?.cfm, 1250);
  assert.equal(scheduleRow(j, 'FCU-1'), null, 'a fan coil is no rooftop unit\'s row 1');
  assert.equal(scheduleCfm(j, 'RTU-1'), 2000);
});

test('a unit moved takes the duct ends on it; deleted, the ducts on it are left open, said where they were', () => {
  const j = job();
  assert.ok(addUnit(j, { tag: 'FCU-1', xy: [-60, 0] }).ok);
  assert.ok(connect(j, { run: 'SA-1', which: 'start' }, { equipment: 'FCU-1' }).ok);
  assert.deepEqual(j.runs[0].start, { k: 'unit', tag: 'FCU-1' });
  assert.ok(move(j, [{ equipment: 'FCU-1' }], [0, 24, 0]).ok);
  assert.deepEqual(j.equipment[0].xy, [-60, 24]);
  assert.deepEqual(j.runs[0].pts[0], [0, 24], 'the end on it went along');
  // (round 136: the duct stays square to the unit - it slid sideways as one straight, never a slanted one)
  assert.deepEqual(j.runs[0].pts[1], [240, 24], 'the far end slid with it: a square straight, not a slant');
  // turned a quarter about its middle: it lies the other way, the end on it goes round with it (round 7: "Nothing
  // picked turns")
  const turned = clone(j);
  const res = rotate(turned, [{ equipment: 'FCU-1' }], 90, [-60, 24]);
  assert.ok(res.ok, res.why);
  const u = turned.equipment[0];
  assert.deepEqual(u.xy.map((v) => Math.round(v * 1000) / 1000), [-60, 24], 'it stays where it is');
  assert.deepEqual(u.dir.map((v) => Math.round(v * 1000) / 1000), [0, 1], 'and lies north-south');
  assert.deepEqual(turned.runs[0].pts[0].map((v) => Math.round(v * 1000) / 1000), [-60, 84], 'the duct end on it went round');
  assert.ok(deletePieces(j, [{ equipment: 'FCU-1' }]).ok);
  assert.equal(j.equipment.length, 0);
  assert.deepEqual(j.runs[0].start, { k: 'open', note: 'was on FCU-1' });
  assert.ok(!j.order.some((o) => o.kind === 'equipment'));
});

test('an air device put in: a type of the schedule (its system, neck and face) or a grille of the system picked; fed by nothing yet', () => {
  const j = job();
  const a = addDevice(j, { type: 'S1', xy: [60, 36], cfm: 200 });
  assert.ok(a.ok);
  assert.equal(a.tag, 'S1-1');
  assert.deepEqual(a.madeKeys, ['terminal:S1-1']);
  const t = j.terminals.find((x) => x.tag === 'S1-1');
  assert.equal(t.sys, 'SA');
  assert.equal(t.kind, 'diffuser');
  assert.equal(t.cfm, 200);
  assert.deepEqual(t.neck, { shape: 'round', w: 8, d: 8 });
  assert.equal(t.feed, null);
  const g = addDevice(j, { type: 'R5', xy: [60, 72] });
  assert.equal(j.terminals.find((x) => x.tag === g.tag).sys, 'RA');
  assert.equal(j.terminals.find((x) => x.tag === g.tag).kind, 'grille');
  const n = addDevice(j, { xy: [0, 72], sys: 'EA' });
  assert.equal(n.tag, 'G-1');
  assert.equal(j.terminals.find((x) => x.tag === 'G-1').sys, 'EA');
  assert.match(addDevice(j, { type: 'Q9', xy: [0, 0] }).why, /not on the air device schedule/);
  assert.match(addDevice(j, { xy: [0, 0], sys: 'XX' }).why, /A system is/);
  // drawn and counted
  const m = buildModel(j, { standards: STD });
  assert.ok(m.parts.some((p) => p.kind === 'diffuser' && p.tag === 'S1-1'));
  const probs = runChecks(j, m, { standards: STD });
  assert.ok(probs.some((p) => /S1-1/.test(p.text)), 'an air device fed by nothing is said');
});

test('the takeoff list counts a unit put in; a saved takeoff keeps it (its kind, size, the way it lies)', () => {
  const j = job();
  assert.ok(addUnit(j, { tag: 'FCU-3', xy: [-60, 0], size: { l: 40, w: 20, h: 10 }, dir: [0, 1], cfm: 400 }).ok);
  const rows = materialList(j, buildModel(j, { standards: STD }));
  assert.ok(rows.some((r) => r.group === 'Units' && /fan coil/i.test(r.item) && r.size === 'FCU-3'), JSON.stringify(rows.filter((r) => r.group === 'Units')));
  const back = normalizeJob(jobToDesign(j), { standards: STD });
  const e = back.equipment.find((x) => x.tag === 'FCU-3');
  assert.ok(e);
  assert.equal(e.type, 'FCU');
  assert.deepEqual(e.size, { l: 40, w: 20, h: 10 });
  assert.deepEqual(e.dir, [0, 1]);
  assert.equal(e.cfm, 400);
  assert.ok(e.byHand);
  assert.ok(back.order.some((o) => o.kind === 'equipment' && o.id === 'FCU-3'));
});

test('FROM THE READING lists what the engine said about the sheet: not the connections made on opening, nor the runs to look at', async () => {
  const { readingNotesOf } = await import('../src/takeoff/checks.js');
  const j = job();
  j.flags = [
    'Connected when opened: SA-1 joined to SA-2',
    '3 duct runs need a look (a size not labeled, or carried from a neighbor).',
    '16 air devices drawn in a lighter pen than the new ones (no type on the plan) left out: existing, not new work.',
    'Double line around RTU-1 left out: the unit\'s outline, not duct.',
    'Double line around RTU-1 left out: the unit\'s outline, not duct.',
  ];
  assert.deepEqual(readingNotesOf(j), [
    '16 air devices drawn in a lighter pen than the new ones (no type on the plan) left out: existing, not new work.',
    'Double line around RTU-1 left out: the unit\'s outline, not duct.',
  ]);
  // kept in a saved takeoff
  const back = normalizeJob(jobToDesign(j), { standards: STD });
  assert.deepEqual(readingNotesOf(back), readingNotesOf(j));
});

test('the bought dampers and attenuators of the legends (smoke, fire / smoke, motorized, sound attenuator): placed, headed, counted', async () => {
  const { addAccessory } = await import('../src/takeoff/edit.js');
  const { accessoryKind, accessoryLabel, BOUGHT, ACCESSORY_TYPES } = await import('../src/duct/jdfittings.js');
  const { accessoryLength } = await import('../src/takeoff/accessories.js');
  for (const t of ['smoke_damper', 'fire_smoke_damper', 'motorized_damper', 'sound_attenuator', 'duct_coil', 'duct_heater']) {
    assert.ok(BOUGHT[t], `${t} is bought, not cut`);
    for (const shape of ['rect', 'round', 'oval']) assert.ok(ACCESSORY_TYPES[shape].includes(t), `${t} offered on ${shape} duct`);
  }
  assert.equal(accessoryKind('smoke_damper'), 'fire');
  assert.equal(accessoryKind('motorized_damper'), 'motorized');
  assert.equal(accessoryKind('sound_attenuator'), 'attenuator');
  assert.equal(accessoryKind('duct_coil'), 'coil');
  assert.equal(accessoryKind('duct_heater'), 'coil');
  assert.equal(accessoryLength('smoke_damper', {}), 16, 'a smoke damper\'s sleeve as a fire damper\'s');
  assert.equal(accessoryLength('sound_attenuator', {}), 36);
  assert.equal(accessoryLength('duct_coil', {}), 12);
  const j = normalizeJob(clone({ ...J, runs: [{ id: 'SA-1', sys: 'SA', pts: [[0, 0], [300, 0]], sizes: ['12x8'], start: { k: 'open' }, end: { k: 'cap' } }] }), { standards: STD });
  assert.ok(addAccessory(j, { run: 'SA-1', kind: 'straight', seg: 0 }, [60, 0], 'smoke_damper', 16).ok);
  assert.ok(addAccessory(j, { run: 'SA-1', kind: 'straight', seg: 0 }, [120, 0], 'motorized_damper', 12).ok);
  assert.ok(addAccessory(j, { run: 'SA-1', kind: 'straight', seg: 0 }, [180, 0], 'sound_attenuator', 36).ok);
  // (round 7) a duct-mounted heating coil (HC-1 in a rooftop unit's supply): bought, set in the duct
  assert.ok(addAccessory(j, { run: 'SA-1', kind: 'straight', seg: 0 }, [250, 0], 'duct_coil', 12).ok);
  const rows = materialList(j, buildModel(j, { standards: STD })).filter((r) => r.group === 'Accessories');
  assert.deepEqual(rows.map((r) => [r.item, r.size, r.qty]).sort(), [[accessoryLabel('motorized_damper'), '12×8', 1], [accessoryLabel('smoke_damper'), '12×8', 1], [accessoryLabel('sound_attenuator'), '12×8', 1], ['Duct coil (bought)', '12×8', 1]].sort());
});
