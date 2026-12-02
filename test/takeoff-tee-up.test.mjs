// A tee up (round 7): a riser off a duct's top, the duct carrying on through - a rooftop unit's supply riser off a duct
// that runs on both ways, a return riser off a short open-ended header. AlmostCAM's Rising branch straight with its
// riser drawn to the roof, the unit it goes up to stood over it, counted, checked, kept in the file and sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { addRisingBranch, setRisingTo, setRisingSize, deletePieces, dropUnitsWithoutRisers, refOf } from '../src/takeoff/edit.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';
import { materialList } from '../src/takeoff/engine.js';
import { jductcamFromJob } from '../src/takeoff/jductcam.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
// a 16x12 supply running north 20 ft, new between two ends that meet existing duct; RTU-1 on the schedule
const J = {
  job: 'tee up', z: { ceil: 9, joist: 12 },
  runs: [{ id: 'SA-1', sys: 'SA', pts: [[0, 0], [0, 20]], sizes: ['16x12'], start: { k: 'open', existing: true }, end: { k: 'open', existing: true } }],
  terminals: [],
  schedules: { rtu: [{ tag: 'RTU-1', max_supply_cfm: 900 }] },
};
const job = () => normalizeJob(clone(J), { standards: STD });
const STRAIGHT = { run: 'SA-1', kind: 'straight', seg: 0 };
const all = (j) => ({ shown: (j.order || []).map((o) => `${o.kind}:${o.id}`) });

test('a tee up goes in a straight with its riser size and unit: AlmostCAM\'s Rising branch straight, the unit stood over it', () => {
  const j = job();
  const res = addRisingBranch(j, STRAIGHT, [0, 120], { size: { shape: 'rect', w: 16, d: 24 }, to: 'rtu-1' });
  assert.ok(res.ok, res.why);
  const ac = j.runs[0].acc[res.acc];
  assert.equal(ac.type, 'trunking_rising_branch');
  assert.deepEqual([ac.params['fit.branch_w'], ac.params['fit.branch_d']], [16, 24], 'across the duct x along it, AlmostCAM\'s own values');
  assert.equal(ac.len, 36, 'its straight: the riser\'s depth and 6" each side');
  assert.equal(ac.to, 'RTU-1');
  const eq = j.equipment.find((e) => e.tag === 'RTU-1');
  assert.ok(eq?.derived, 'RTU-1 stands on the roof over it');
  assert.equal(eq.cfm, 900, 'with its schedule\'s cfm');
  assert.deepEqual(eq.risers.map((x) => x.xy), [[0, 120]]);
  assert.deepEqual(res.madeKeys, ['equipment:RTU-1'], 'built at once');
  // refused: no size, a riser wider than its duct, a tag that is none
  assert.match(addRisingBranch(job(), STRAIGHT, [0, 120], {}).why, /riser's size/);
  assert.match(addRisingBranch(job(), STRAIGHT, [0, 120], { size: { shape: 'rect', w: 20, d: 24 } }).why, /wider than the 16" duct/);
  assert.match(addRisingBranch(job(), STRAIGHT, [0, 120], { size: { shape: 'rect', w: 16, d: 24 }, to: 'up to the roof!' }).why, /not a unit's tag/);
  assert.match(addRisingBranch(job(), { run: 'SA-1', kind: 'elbow', vtx: 1 }, [0, 120], { size: { shape: 'rect', w: 16, d: 24 } }).why, /straight/);
});

test('its riser is built from the duct\'s top to the roof, picked as its tee up; counted net of the fitting\'s own branch', () => {
  const j = job();
  addRisingBranch(j, STRAIGHT, [0, 120], { size: { shape: 'rect', w: 16, d: 24 }, to: 'RTU-1' });
  const m = buildModel(j, { standards: STD });
  const acc = m.pieces.find((p) => p.kind === 'accessory' && p.type === 'trunking_rising_branch');
  const riser = m.pieces.find((p) => p.rising === 0);
  assert.ok(acc && riser, 'the tee up and its riser');
  assert.equal(riser.kind, 'straight');
  assert.ok(riser.riser);
  assert.deepEqual([riser.size.w, riser.size.d], [16, 24]);
  const mid = (acc.a[2] + acc.b[2]) / 2;
  assert.ok(Math.abs(riser.a[2] - (mid + 6)) < 0.01, 'from the 12" duct\'s top');
  assert.ok(Math.abs(riser.a[1] - 120) < 0.5 && Math.abs(riser.a[0]) < 0.01, 'over the spot it was put');
  assert.ok(riser.b[2] >= 12 * 12 - 0.01, 'up to the structure');
  assert.deepEqual(refOf(riser, 'run:SA-1'), { run: 'SA-1', kind: 'accessory', acc: 0 }, 'a click on the riser picks its tee up');
  const list = materialList(j, m);
  const row = (item, size) => list.find((r) => r.item === item && (!size || r.size === size));
  assert.equal(row('Rising branch straight', '16×12')?.qty, 1, 'the tee up counted once');
  const net = (riser.b[2] - riser.a[2] - 12) / 12;
  assert.ok(Math.abs(row('Riser', '16×24').qty - Math.round(net * 10) / 10) < 0.051, 'the riser duct, less the fitting\'s own 12" branch');
  // the unit on the roof is drawn over it
  const rtu = m.parts.find((p) => p.kind === 'rtu' && p.tag === 'RTU-1');
  assert.ok(rtu, 'RTU-1 drawn');
});

test('its size and unit set again; the unit goes when nothing rises to it any more', () => {
  const j = job();
  addRisingBranch(j, STRAIGHT, [0, 120], { size: { shape: 'rect', w: 16, d: 24 }, to: 'RTU-1' });
  const ref = { run: 'SA-1', kind: 'accessory', acc: 0 };
  assert.ok(setRisingSize(j, ref, { shape: 'rect', w: 12, d: 36 }).ok);
  assert.deepEqual([j.runs[0].acc[0].params['fit.branch_w'], j.runs[0].acc[0].params['fit.branch_d'], j.runs[0].acc[0].len], [12, 36, 48]);
  // (round 7) round too - a collar in the duct's top - when the duct is 2" wider; back to a rectangle drops its round
  assert.ok(setRisingSize(j, ref, { shape: 'round', w: 12, d: 12 }).ok);
  assert.equal(j.runs[0].acc[0].params['fit.branch_dia'], 12);
  assert.match(setRisingSize(j, ref, { shape: 'round', w: 40, d: 40 }).why, /needs a duct at least 42" wide/);
  assert.ok(setRisingSize(j, ref, { shape: 'rect', w: 12, d: 36 }).ok);
  assert.equal(j.runs[0].acc[0].params['fit.branch_dia'], undefined);
  // another unit: RTU-1 goes, RTU-5 comes (not on the schedules: a warning)
  const res = setRisingTo(j, ref, 'RTU-5');
  assert.ok(res.ok);
  assert.deepEqual(res.madeKeys, ['equipment:RTU-5']);
  assert.ok(!j.equipment.some((e) => e.tag === 'RTU-1'));
  const ch = runChecks(j, buildModel(j, { standards: STD }), { ...all(j), standards: STD, complete: true });
  assert.ok(ch.some((p) => p.sev === 'warn' && /riser goes up to RTU-5, which is not on the schedules/.test(p.text)), ch.map((p) => p.text).join(' | '));
  // none: no unit, a note that it rises off this floor
  assert.ok(setRisingTo(j, ref, '').ok);
  assert.equal(j.runs[0].acc[0].to, undefined);
  assert.ok(!j.equipment.some((e) => e.tag === 'RTU-5'));
  const ch2 = runChecks(j, buildModel(j, { standards: STD }), { ...all(j), standards: STD, complete: true });
  assert.ok(ch2.some((p) => p.sev === 'info' && /SA-1 has a riser off its top/.test(p.text)));
  assert.match(setRisingTo(j, { run: 'SA-1', kind: 'accessory', acc: 3 }, 'RTU-1').why, /rising branch/);
});

test('deleted with its tee up, the unit over it goes too (and a unit put in by hand stays)', () => {
  const j = job();
  addRisingBranch(j, STRAIGHT, [0, 120], { size: { shape: 'rect', w: 16, d: 24 }, to: 'RTU-1' });
  j.equipment.push({ tag: 'EF-1', type: 'EF', xy: [0, 0], byHand: true });
  assert.ok(deletePieces(j, [{ run: 'SA-1', kind: 'accessory', acc: 0 }]).ok);
  assert.equal(dropUnitsWithoutRisers(j), true);
  assert.deepEqual(j.equipment.map((e) => e.tag), ['EF-1']);
  assert.ok(!j.order.some((o) => o.kind === 'equipment' && o.id === 'RTU-1'));
  assert.equal(dropUnitsWithoutRisers(j), false, 'nothing more to drop');
});

test('kept in the takeoff file with its unit; sent to AlmostCAM with its branch and its riser less the branch', () => {
  const j = job();
  addRisingBranch(j, STRAIGHT, [0, 120], { size: { shape: 'rect', w: 16, d: 24 }, to: 'RTU-1' });
  const back = normalizeJob(jobToDesign(j), { standards: STD });
  assert.deepEqual(back.runs[0].acc, j.runs[0].acc);
  assert.ok(back.equipment.some((e) => e.tag === 'RTU-1' && e.derived));
  const doc = jductcamFromJob(j, { standards: STD });
  const items = doc.engine?.items || doc.items || [];
  const tee = items.find((it) => it.type === 'trunking_rising_branch');
  assert.ok(tee, JSON.stringify(items.map((i) => i.type)));
  assert.equal(tee.fit_params?.branch_w ?? tee['fit.branch_w'] ?? tee.fit?.branch_w, 16, JSON.stringify(tee));
  const riserLen = items.filter((it) => it.type === 'straight_rect' && it.width === 16 && it.depth === 24).reduce((a, it) => a + it.length * (it.qty || 1), 0);
  const m = buildModel(j, { standards: STD });
  const riser = m.pieces.find((p) => p.rising === 0);
  assert.ok(Math.abs(riserLen - (riser.b[2] - riser.a[2] - 12)) < 0.2, `riser straights ${riserLen}"`);
});
