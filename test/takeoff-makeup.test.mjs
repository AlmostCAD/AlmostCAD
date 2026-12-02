// TAKEOFF's make-up air balance (0.104.0): zones the person makes (groups of rooms), each zone's exhaust against its make-up
// air, the band the make-up may differ from its target by (the shop's, Standards makeupAir.toleranceCfm), the heat to warm the
// make-up air (60 x rho x cp x cfm x dT), the check kind `makeup`. A made-up kitchen: a make-up unit's duct with one supply
// diffuser, two exhaust grilles on a duct to a fan that serves both rooms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeupAir, makeupProblems, zonesOf, zonesJson, heatingBtuh, LB_FT3_PER_KG_M3, CP_AIR, MAKEUP_UNIT } from '../src/takeoff/makeup.js';
import { runChecks, kindsRun, checkList, CHECK_WORDS } from '../src/takeoff/checks.js';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { setZone, deleteZone, setAir } from '../src/takeoff/edit.js';
import { buildModel } from '../src/takeoff/geometry.js';
import fs from 'node:fs';

const STD = { makeupAir: { toleranceCfm: 100 } };
const rect = (w, d) => ({ shape: 'rect', w, d });
const round = (w) => ({ shape: 'round', w });
const job = (extra = {}) => ({
  runs: [
    { id: 'SA-1', sys: 'SA', pts: [[0, 0], [240, 0]], segs: [{ size: rect(14, 10), z: 110 }], start: { k: 'unit', tag: 'MAU-1' }, end: { k: 'cap' } },
    { id: 'EA-1', sys: 'EA', pts: [[0, 400], [240, 400]], segs: [{ size: rect(16, 12), z: 110 }], start: { k: 'cap' }, end: { k: 'unit', tag: 'EF-1' } },
  ],
  terminals: [
    { tag: 'S1', type: 'A', sys: 'SA', xy: [120, -84], cfm: 1200, neck: round(8), room: '101', feed: { run: 'SA-1', tap: [120, 0], path: [[120, -60]] } },
    { tag: 'X1', type: 'G', sys: 'EA', xy: [60, 484], cfm: 1500, neck: round(8), room: '101', feed: { run: 'EA-1', tap: [60, 400], path: [[60, 460]] } },
    { tag: 'X2', type: 'G', sys: 'EA', xy: [180, 484], cfm: 1000, neck: round(8), room: '102', feed: { run: 'EA-1', tap: [180, 400], path: [[180, 460]] } },
  ],
  vavs: [], collars: [], rooms: [{ number: '101', name: 'Kitchen', xy: [100, -100] }, { number: '102', name: 'Dish', xy: [100, 500] }, { number: '103', name: 'Office', xy: [900, 900] }],
  equipment: [{ tag: 'MAU-1', type: 'MAU', cfm: 2000, serves: 'KITCHEN', xy: [-30, 0] }, { tag: 'EF-1', type: 'EF', cfm: 2500, serves: '101, 102', xy: [250, 400] }],
  schedules: { vav: [], rtu: [], fans: [] }, types: {}, flags: [], heights: { ceiling: 108 },
  zones: [{ id: 'K', name: 'Kitchen', rooms: ['101', '102'] }], air: { winterOutdoorF: 0, indoorF: 70 }, ...extra,
});

test('the heat: 60 x rho x cp x cfm x dT, 1.08 x cfm x dT in standard air (arithmetic only)', () => {
  assert.equal(CP_AIR, 0.24);
  near(LB_FT3_PER_KG_M3, 0.0624280, 1e-6);
  // sea level and 68 F: rho 1.204 kg/m3 is 0.07517 lb/ft3: 60 x 0.07517 x 0.24 = 1.0825 per cfm per degree
  near(heatingBtuh(2400, 12, 1.204), 60 * 1.204 * LB_FT3_PER_KG_M3 * 0.24 * 2400 * 12, 1e-6);
  near(heatingBtuh(2400, 12, 1.204) / (1.08 * 2400 * 12), 1, 0.003);
  // thinner air: less heat for the same cfm
  assert.ok(heatingBtuh(2400, 12, 0.9) < heatingBtuh(2400, 12, 1.204));
  assert.equal(heatingBtuh(0, 12), 0);
});
function near(a, b, tol) { assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b} (within ${tol})`); }

test('zones: read from the design, bad rows dropped, written back', () => {
  const z = zonesOf([{ id: 'K', name: 'Kitchen', rooms: '101, 102', makeup_pct: 90 }, { name: 'x', rooms: [] }, null, { id: 'K', name: 'again', rooms: ['1'] }, { name: 'Dish', rooms: ['102'], makeup_pct: -3 }]);
  assert.deepEqual(z, [{ id: 'K', name: 'Kitchen', rooms: ['101', '102'], makeupPct: 90 }, { id: 'Dish', name: 'Dish', rooms: ['102'] }]);
  assert.deepEqual(zonesJson(z), [{ id: 'K', name: 'Kitchen', rooms: ['101', '102'], makeup_pct: 90 }, { id: 'Dish', name: 'Dish', rooms: ['102'] }]);
  assert.deepEqual(zonesOf(undefined), []);
  assert.ok(MAKEUP_UNIT.test('MAU-1') && MAKEUP_UNIT.test('DOAS') && !MAKEUP_UNIT.test('RTU-1'));
});

test('a zone: the fan that serves it is counted once (its grilles are not), the make-up device is on the make-up unit\'s duct', () => {
  const r = makeupAir(job(), { standards: STD });
  const z = r.zones[0];
  assert.equal(z.exhaust.cfm, 2500);
  assert.deepEqual(z.exhaust.items.map((x) => [x.label, x.kind]), [['EF-1', 'fan']]);
  assert.equal(z.makeup.cfm, 1200);
  assert.deepEqual(z.makeup.items.map((x) => [x.label, x.unit]), [['S1', 'MAU-1']]);
  assert.equal(z.target, 2500); assert.equal(z.net, -1300); assert.equal(z.diff, -1300); assert.equal(z.status, 'short');
  // 0 F outside, 70 F inside: 70 degrees on the 1,200 cfm
  near(z.btuh, heatingBtuh(1200, 70, r.air.rho), 1e-6);
});

test('with no fan naming the zone, its exhaust grilles count by their rooms; a room outside the zone does not', () => {
  const r = makeupAir(job({ equipment: [{ tag: 'MAU-1', type: 'MAU', cfm: 2000, serves: 'KITCHEN', xy: [-30, 0] }, { tag: 'EF-1', type: 'EF', cfm: 2500, serves: 'the roof', xy: [250, 400] }], zones: [{ id: 'K', name: 'Kitchen', rooms: ['101'] }] }), { standards: STD });
  assert.deepEqual(r.zones[0].exhaust.items.map((x) => x.label), ['X1']);
  assert.equal(r.zones[0].exhaust.cfm, 1500);
});

test('the band and the percent: ok inside the band, short and over outside it, none with no make-up', () => {
  const at = (mk, extra = {}) => makeupAir(job({ terminals: job().terminals.map((t) => (t.tag === 'S1' ? { ...t, cfm: mk } : t)), ...extra }), { standards: STD }).zones[0];
  assert.equal(at(2450).status, 'ok');                      // 50 short, inside 100
  assert.equal(at(2400).status, 'ok');                      // exactly 100 short is inside
  assert.equal(at(2399).status, 'short');
  assert.equal(at(2601).status, 'over');
  const z90 = at(2250, { zones: [{ id: 'K', name: 'Kitchen', rooms: ['101', '102'], makeupPct: 90 }] });   // 90% of 2,500
  assert.equal(z90.target, 2250); assert.equal(z90.status, 'ok');
  const none = makeupAir(job({ terminals: job().terminals.filter((t) => t.tag !== 'S1'), equipment: job().equipment.filter((e) => e.tag !== 'MAU-1') }), { standards: STD }).zones[0];
  assert.equal(none.status, 'none');
  // no band in the standards: any difference warns (nothing is invented)
  assert.equal(makeupAir(job(), { standards: {} }).zones[0].tol, 0);
});

test('a make-up unit that serves the zone with no device on its duct counts its own air', () => {
  const j = job({ terminals: job().terminals.filter((t) => t.tag !== 'S1') });
  const z = makeupAir(j, { standards: STD }).zones[0];
  assert.deepEqual(z.makeup.items.map((x) => [x.label, x.cfm, x.kind]), [['MAU-1 (the unit\'s air)', 2000, 'unit']]);
  assert.equal(z.status, 'short');
});

test('the heat shows only when both temperatures are typed and the room is warmer than outside', () => {
  assert.equal(makeupAir(job({ air: { winterOutdoorF: 0 } }), { standards: STD }).zones[0].btuh, null);
  assert.equal(makeupAir(job({ air: { winterOutdoorF: 80, indoorF: 70 } }), { standards: STD }).zones[0].btuh, null);
  assert.equal(makeupAir(job({ air: undefined }), { standards: STD }).heat.dT, null);
});

test('the check: a warning per zone outside its band, with the numbers; nothing when it is balanced or there are no zones', () => {
  const j = job();
  const probs = makeupProblems(j, makeupAir(j, { standards: STD }));
  assert.equal(probs.length, 1);
  assert.equal(probs[0].kind, 'makeup'); assert.equal(probs[0].sev, 'warn');
  assert.match(probs[0].text, /^Kitchen: make-up 1,200 cfm, 1,300 cfm short of its exhaust$/);
  assert.match(probs[0].sub, /Exhaust 2,500 cfm, make-up 1,200 cfm against 2,500 cfm; the band is 100 cfm either way/);
  const model = buildModel(job(), { standards: STD });
  const all = runChecks(j, model, { standards: STD, kinds: new Set(['makeup']), complete: true });
  assert.equal(all.length, 1);
  assert.equal(runChecks(j, model, { standards: STD, kinds: new Set(['makeup']), complete: false }).length, 0, 'it waits for everything to be built');
  assert.equal(runChecks({ ...j, zones: undefined }, model, { standards: STD, kinds: new Set(['makeup']), complete: true }).length, 0);
  assert.ok(kindsRun(j).includes('makeup') && !kindsRun({ ...j, zones: undefined }).includes('makeup'));
  assert.equal(CHECK_WORDS.makeup, 'Make-up air');
  assert.match(checkList([], { job: j, complete: true }).find((r) => r.key === 'ok:makeup').text, /make-up air is within its band/);
});

test('edits: Add / Edit / Delete Zone are checked; the zones and the temperatures round-trip through the saved design', () => {
  const j = normalizeJob({ ...JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8')) }, { standards: {} });
  j.rooms.push({ number: '101', name: 'Kitchen', xy: [10, 10] }, { number: '102', name: 'Dish', xy: [10, 90] });
  assert.equal(setZone(j, { name: 'Kitchen', rooms: '101, 102', makeupPct: 95 }).ok, true);
  assert.deepEqual(j.zones, [{ id: 'Kitchen', name: 'Kitchen', rooms: ['101', '102'], makeupPct: 95 }]);
  assert.equal(setZone(j, { name: 'kitchen', rooms: '101' }).ok, false, 'a name twice');
  assert.equal(setZone(j, { name: 'Bar', rooms: '999' }).ok, false, 'a room the takeoff does not have');
  assert.equal(setZone(j, { name: '', rooms: '101' }).ok, false);
  assert.equal(setZone(j, { name: 'Bar', rooms: '' }).ok, false);
  assert.equal(setZone(j, { name: 'Bar', rooms: '101', makeupPct: 5000 }).ok, false);
  assert.equal(setZone(j, { id: 'Kitchen', makeupPct: null }).ok, true);
  assert.equal(j.zones[0].makeupPct, undefined);
  assert.equal(setZone(j, { id: 'Nope', name: 'x' }).ok, false);
  assert.equal(setAir(j, { winterOutdoorF: 5, indoorF: 70 }).ok, true);
  assert.equal(setAir(j, { indoorF: 200 }).ok, false);
  const out = jobToDesign(j);
  assert.deepEqual(out.zones, [{ id: 'Kitchen', name: 'Kitchen', rooms: ['101', '102'] }]);
  assert.deepEqual(out.air, { winter_outdoor_f: 5, indoor_f: 70 });
  const back = normalizeJob(out, { standards: {} });
  assert.deepEqual(back.zones, j.zones); assert.deepEqual(back.air, { winterOutdoorF: 5, indoorF: 70 });
  assert.equal(deleteZone(j, 'Kitchen').ok, true);
  assert.equal(j.zones, undefined);
  assert.equal(deleteZone(j, 'Kitchen').ok, false);
  assert.equal('zones' in jobToDesign(j), false);
});

test('make-up air through a box: diffusers on a VAV box fed from a make-up unit count; a return grille on its riser does not', () => {
  const d = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
  d.runs[0].start.note = 'FROM MAU-1 ABOVE'; d.runs[5].end.note = 'TO MAU-1 ABOVE';
  d.zones = [{ id: 'A', name: 'Offices', rooms: ['101', '102', '103'] }];
  const j = normalizeJob(d, { standards: {} });
  j.equipment.push({ tag: 'EF-1', type: 'EF', cfm: 500, serves: '101', xy: [0, 0] });
  const z = makeupAir(j, { standards: STD }).zones[0];
  assert.deepEqual(z.makeup.items.map((x) => x.tag).sort(), ['D1', 'D2', 'D3', 'D4']);
  assert.equal(z.makeup.cfm, 1150);
  assert.equal(z.exhaust.cfm, 500);
  assert.equal(z.status, 'over');
});
