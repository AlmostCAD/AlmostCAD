// TAKEOFF uses the building (0.105.0, part B3), design section 9 (d) and (e): the building's rooms into a takeoff's rooms (real
// outlines carried through the Model Placement, names, numbers, ceilings, merged by number, rooms beyond the plan left out), the
// ceiling check by the room each piece is in, the Building row's prepared form (architecture / structure, a wall's FireRating on
// its `rated`, seen by Clash Check and Rated Walls), the job's rooms through save and open, the building tool's schema against
// the code, and the rated-wall problem row carrying its key. Made-up data (test/fixtures/building).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readBuilding, roomsOf, levelsOf, prepareDisplay, KINDS } from '../src/building/index.js';
import { loadEngine } from '../src/building/engine.js';
import { takeoffForm, roomsForTakeoff, levelForTakeoff, mergeWords, KNOWN_CEILING } from '../src/building/takeoffLink.js';
import { modelMatrix, clashesOf, elementGeometry } from '../src/takeoff/clash.js';
import { tradeOf } from '../src/takeoff/ifcmesh.js';
import { modelWalls } from '../src/takeoff/ratedwalls.js';
import { setBuildingRooms } from '../src/takeoff/edit.js';
import { normalizeJob, jobToDesign, roomOf, roomAt } from '../src/takeoff/job.js';
import { runChecks, kindsRun } from '../src/takeoff/checks.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { buildingCeiling } from '../src/takeoff/modify.js';
import { TOOLS } from '../src/automation/tools.js';
import { BUILDING_ACTIONS, problemView } from '../src/automation/api.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const B = await loadEngine();
const FT = 12;
const { building, shapes } = await readBuilding(fs.readFileSync(here('./fixtures/building/sample-office-ifc4-mm.ifc'), 'utf8'), { name: 'sample', engine: B });
const prepared = prepareDisplay(building, shapes, B);
const levelByName = (n) => levelsOf(building).find((l) => l.name === n);
const L1 = levelsOf(building)[0];
const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const IDENT = modelMatrix(building.origin);

test('which level of the building a takeoff is on: its elevation (when the design says it), its name, the only level with rooms, else a choice', () => {
  const withRooms = levelsOf(building).filter((l) => roomsOf(building, { level: l.id }).length);
  assert.ok(withRooms.length >= 2, 'the fixture has rooms on two levels');
  const second = withRooms[1];
  assert.equal(levelForTakeoff(building, { elevation: second.elevationIn, known: true }).level.id, second.id, 'by elevation');
  assert.equal(levelForTakeoff(building, { elevation: second.elevationIn + 40, known: true, name: second.name.toUpperCase() }).level.id, second.id, 'no level at that height: by name');
  assert.equal(levelForTakeoff(building, { elevation: second.elevationIn, known: false }).choose.length, withRooms.length, 'an elevation nobody set is no answer: the person is asked');
  assert.equal(levelForTakeoff({ ...building, levels: [withRooms[0]] }, { elevation: 0 }).level.id, withRooms[0].id, 'the only level: no question');
  assert.ok(levelForTakeoff({ ...building, levels: [], order: [] }, {}).why);
});

test('rooms for a takeoff: real outlines in the takeoff\'s inches, names, numbers, ceilings (known ones only)', () => {
  const lv = levelsOf(building).find((l) => roomsOf(building, { level: l.id }).some((r) => r.number === '101'));
  const got = roomsForTakeoff(building, lv.id, { matrix: IDENT });
  const r = Object.fromEntries(got.rooms.map((x) => [x.number, x]));
  assert.equal(r['101'].name, 'OFFICE');
  assert.equal(r['101'].ceiling, 108, '9\'-0" from the ceiling over it');
  assert.equal(r['102'].ceiling, 96, '8\'-0"');
  assert.equal(r['101'].ceilingFrom, 'ceiling');
  assert.ok(r['101'].poly.length >= 3);
  // the first corner: the building's mm / 25.4 less the model's origin, no placement
  const room = roomsOf(building, { level: lv.id }).find((x) => x.number === '101');
  near(r['101'].poly[0][0], room.outline[0].x / 25.4 - building.origin[0]);
  near(r['101'].poly[0][1], room.outline[0].y / 25.4 - building.origin[1]);
  assert.ok(r['101'].area > 200);
  // a placement: the takeoff's plan turned 90 degrees and moved
  const M = modelMatrix(building.origin, { offset: [100, 50, 0], turn: 90, elevation: 0 });
  const turned = roomsForTakeoff(building, lv.id, { matrix: M }).rooms.find((x) => x.number === '101');
  const p0 = r['101'].poly[0], q0 = turned.poly[0];
  // (the takeoff is the project turned back by 90 degrees, after the move: x' = y - 50 ... checked against the matrix itself)
  near(q0[0], M[0] * p0[0] + M[4] * p0[1] + M[12] - (M[0] * 0 + M[4] * 0), 1e3);
  assert.notDeepEqual(q0.map((v) => Math.round(v)), p0.map((v) => Math.round(v)), 'the placement moved it');
  near(Math.hypot(...turned.poly[1].map((v, i) => v - q0[i])), Math.hypot(...r['101'].poly[1].map((v, i) => v - p0[i])), 0.01);
});

test('a room with no ceiling in the model (only assumed) carries none; rooms beyond the takeoff + 25 ft and rooms with no number are left out', () => {
  const all = [];
  for (const l of levelsOf(building)) all.push(...roomsForTakeoff(building, l.id, { matrix: IDENT }).rooms);
  assert.ok(all.every((x) => (x.ceiling === null) === !KNOWN_CEILING.has(x.ceilingFrom)), 'only a known ceiling is carried');
  assert.equal(all.find((x) => x.number === '201').ceiling, 144, 'a room height the model states');
  const lv = levelsOf(building).find((l) => roomsOf(building, { level: l.id }).length);
  const rooms = roomsForTakeoff(building, lv.id, { matrix: IDENT }).rooms;
  const xs = rooms.flatMap((x) => x.poly.map((p) => p[0])), ys = rooms.flatMap((x) => x.poly.map((p) => p[1]));
  // a takeoff whose plan is one room's corner: the rooms far from it are out
  const one = rooms[0];
  const ext = { min: [Math.min(...one.poly.map((p) => p[0])), Math.min(...one.poly.map((p) => p[1])), 0], max: [Math.max(...one.poly.map((p) => p[0])), Math.max(...one.poly.map((p) => p[1])), 100] };
  const tight = roomsForTakeoff(building, lv.id, { matrix: IDENT, extent: ext, reach: 1 });
  assert.ok(tight.rooms.length >= 1 && tight.left.far >= 0);
  const far = roomsForTakeoff(building, lv.id, { matrix: IDENT, extent: { min: [xs.at(-1) + 5000, ys.at(-1) + 5000, 0], max: [xs.at(-1) + 5100, ys.at(-1) + 5100, 0] } });
  assert.equal(far.rooms.length, 0);
  assert.equal(far.left.far, rooms.length);
  const w = mergeWords({ total: 9, matched: 7, added: 2, left: { far: 0, noNumber: 0 } });
  assert.equal(w, '9 rooms from the building: 7 matched by number, 2 added');
  assert.match(mergeWords({ total: 1, matched: 0, added: 1, left: { far: 3, noNumber: 1 }, assumed: 2, levelName: 'Level 2' }), /^1 room from the building \(Level 2\): 1 added; 3 rooms beyond the takeoff's plan left out; 1 room with no number left out; 2 rooms with no ceiling in the model keep the job's ceiling$/);
});

const jobRooms = (rooms) => { const j = normalizeJob(JSON.parse(fs.readFileSync(here('./fixtures/takeoff-sample.json'), 'utf8')), { standards: {} }); j.rooms = rooms.map((r) => ({ ...r, xy: r.xy.map((v) => v * FT) })); return j; };

test('merged by number: a room the takeoff has takes the outline, name and ceiling and keeps its tag point; the others are added; Make-Up Air still lists rooms by number', () => {
  const job = jobRooms([{ number: '101', name: 'Old name', xy: [5, 5] }, { number: 'X9', name: 'Stays', xy: [50, 50] }]);
  const rooms = [
    { number: '101', name: 'OFFICE', poly: [[0, 0], [120, 0], [120, 120], [0, 120]], xy: [60, 60], ceiling: 108, area: 100 },
    { number: '102', name: 'CONFERENCE', poly: [[120, 0], [240, 0], [240, 120], [120, 120]], xy: [180, 60], ceiling: null },
  ];
  const r = setBuildingRooms(job, rooms);
  assert.equal(r.ok, true);
  assert.equal(r.matched, 1);
  assert.equal(r.added, 1);
  assert.equal(job.rooms.length, 3);
  const a = job.rooms.find((x) => x.number === '101');
  assert.equal(a.name, 'OFFICE');
  assert.deepEqual(a.xy, [5 * FT, 5 * FT], 'the tag point the engine read stays');
  assert.equal(a.ceiling, 108);
  assert.equal(job.rooms.find((x) => x.number === '102').ceiling, undefined);
  assert.equal(job.rooms.find((x) => x.number === 'X9').name, 'Stays');
  // the real edges decide the room of a point
  assert.equal(roomOf(job, [60, 60]), '101');
  assert.equal(roomOf(job, [180, 60]), '102');
  assert.equal(roomAt(job, [60, 60]).ceiling, 108);
  // again with a number in another case and a new ceiling: still one room, the ceiling follows
  const r2 = setBuildingRooms(job, [{ number: '101 ', name: 'OFFICE', poly: rooms[0].poly, xy: [60, 60], ceiling: null }]);
  assert.equal(r2.matched, 1);
  assert.equal(job.rooms.find((x) => x.number === '101').ceiling, undefined, 'the building says none now: the old one goes');
  assert.equal(setBuildingRooms(job, []).ok, false);
});

test('the rooms and their ceilings go out with the takeoff and come back (Save Takeoff, a design reopened)', () => {
  const job = jobRooms([{ number: '101', name: 'A', xy: [5, 5] }]);
  setBuildingRooms(job, [{ number: '101', name: 'OFFICE', poly: [[0, 0], [120, 0], [120, 120], [0, 120]], xy: [60, 60], ceiling: 108, area: 100 }]);
  const out = jobToDesign(job);
  assert.equal(out.rooms[0].ceiling_ft, 9);
  assert.equal(out.rooms[0].from_building, true);
  assert.equal(out.rooms[0].poly.length, 4);
  const back = normalizeJob(JSON.parse(JSON.stringify(out)), { standards: {} });
  assert.equal(back.rooms[0].ceiling, 108);
  assert.equal(back.rooms[0].fromBuilding, true);
  assert.equal(roomOf(back, [60, 60]), '101');
});

/** A straight 20 x 12 along X from x 10 to 230, its middle at z (inches), as TAKEOFF's model builds it. */
const ductJob = (z, x0 = 10, x1 = 230) => ({
  name: 'T', runs: [{ id: 'SA-1', sys: 'SA', pts: [[x0, 60], [x1, 60]], segs: [{ size: { shape: 'rect', w: 20, d: 12 }, z }], start: { k: 'cap' }, end: { k: 'cap' }, acc: [] }],
  terminals: [], vavs: [], collars: [], equipment: [], schedules: { vav: [], rtu: [], fans: [] }, types: {}, flags: [], heights: { ceiling: 96, structure: 200 },
  rooms: [
    { number: 'A', name: 'A', xy: [60, 60], poly: [[0, 0], [120, 0], [120, 120], [0, 120]], ceiling: 120 },
    { number: 'B', name: 'B', xy: [180, 60], poly: [[120, 0], [240, 0], [240, 120], [120, 120]], ceiling: 90 },
  ],
});
const STD = { clearanceIn: { ceiling: 2, structure: 1 } };
const ceilingRows = (job) => runChecks(job, buildModel(job, { standards: STD }), { standards: STD, kinds: new Set(['ceiling']) }).filter((p) => p.kind === 'ceiling');

test('the ceiling check goes by the room each piece is in, else the job\'s ceiling', () => {
  // bottom at 100 (middle 106): over the job's 96 + 2 and over room B's 90 + 2; under room A's 120 + 2
  const spans = ceilingRows(ductJob(106));
  assert.equal(spans.length, 1, 'the one duct line');
  assert.match(spans[0].sub, /ceiling 10'-0\" \+ 2\" in room A/, 'the ceiling, its gap, then the room it is in');
  assert.match(spans[0].sub, /22" too low|too low/);
  // wholly in room B (8'-0" less: ceiling 90): clear at 100
  assert.equal(ceilingRows(ductJob(106, 130, 230)).length, 0, 'room B\'s ceiling is lower: nothing hangs below it');
  // with no room outlines carrying a ceiling: the job's ceiling, the words as before
  const plain = ductJob(90);
  plain.rooms = [];
  const old = ceilingRows(plain);
  assert.equal(old.length, 1);
  assert.match(old[0].sub, /ceiling 8'-0" \+ 2"/);
  assert.ok(!/ in room /.test(old[0].sub));
  // a room's ceiling alone makes the check run even with no job ceiling
  const none = ductJob(106);
  none.heights = {};
  assert.ok(kindsRun(none).includes('ceiling'));
  assert.equal(ceilingRows(none).length, 1);
  // "no ceiling" (exposed): nothing hangs below a ceiling, rooms or not
  const exposed = ductJob(106);
  exposed.heights = { exposed: true, structure: 200 };
  assert.equal(ceilingRows(exposed).length, 0);
});

test('the Heights dialog offers the ceiling most rooms have', () => {
  const j = ductJob(106);
  j.rooms.push({ number: 'C', xy: [0, 0], ceiling: 120 }, { number: 'D', xy: [0, 0] });
  assert.deepEqual(buildingCeiling(j), { ceiling: 120, n: 2, of: 3 });
  assert.equal(buildingCeiling({ rooms: [{ number: 'D', xy: [0, 0] }] }), null);
});

test('the Building row\'s prepared form: architecture and structure, a wall\'s FireRating on its `rated`, one geometry for the parts', () => {
  const T = takeoffForm(prepared);
  const trades = new Set(T.trades.map((t) => t.trade));
  assert.ok(trades.has('architecture') && trades.has('structure'));
  assert.ok([...trades].every((t) => ['architecture', 'structure', 'other', 'piping', 'electrical', 'mechanical', 'fire'].includes(t)), [...trades].join());
  const kinds = (trade) => new Set(T.elements.filter((e) => e.trade === trade).map((e) => e.building));
  assert.ok(['wall', 'door', 'window', 'ceiling'].every((k) => kinds('architecture').has(k)));
  // as Load Model sorts an IFC (ifcmesh.js tradeOf): IfcSlab (floors and roof decks), stairs, columns and beams are structure
  assert.ok(['floor', 'roof', 'column', 'beam'].every((k) => kinds('structure').has(k)), [...kinds('structure')].join());
  assert.ok(!kinds('architecture').has('floor') && !kinds('architecture').has('roof'));
  assert.ok(!T.trades.some((t) => t.source === 'room'), 'a room is a place, not a solid: out of the trades');
  // the geometry is the building's own (not copied)
  for (const t of T.trades) assert.ok(prepared.trades.some((p) => p.geometry === t.geometry));
  // a wall with a FireRating carries its whole triangles
  const fire = T.elements.filter((e) => e.rated?.uncut);
  assert.ok(fire.length >= 1, 'the fixture has a rated wall');
  assert.ok(fire.some((e) => e.rated.minutes === 120 && e.rated.known), '2 HR');
  assert.ok(fire.every((e) => e.rated.uncut.indices.length >= 36 && e.rated.uncut.positions.length >= 24));
  // an element lit: found among the parts of its trade
  for (const k of [T.elements.findIndex((e) => e.building === 'wall'), T.elements.findIndex((e) => e.building === 'door')]) {
    assert.ok(elementGeometry(T, k).attributes.position.count >= 12, `element ${k}`);
  }
});

test('Clash Check and Rated Walls see the building\'s walls', () => {
  const T = takeoffForm(prepared);
  const md = { id: 'building', name: 'Building: sample', serial: 1, prepared: T, matrix: modelMatrix(T.origin), trades: new Set(T.trades.map((t) => t.trade)) };
  // a wall's rating reaches the rated-wall check
  const walls = modelWalls([md]);
  assert.ok(walls.length >= 1);
  assert.ok(walls.some((w) => w.rating.minutes === 120 && w.where === 'Building: sample'));
  // a small box through the middle of a wall hits it: an architecture element, in the building's model
  const wall = T.elements.find((e) => e.building === 'wall' && !e.rated);
  const c = [0, 1, 2].map((j) => (wall.box.min[j] + wall.box.max[j]) / 2 - T.origin[j]);
  const hits = clashesOf([{ key: 'b1', piece: 'p1', kind: 'straight', c, ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], h: [1.5, 1.5, 1.5] }], [md]);
  assert.ok(hits.length >= 1 && hits.some((h) => h.element.trade === 'architecture' && h.model === 'building'));
  // put away (architecture off): nothing to hit
  assert.equal(clashesOf([{ key: 'b1', piece: 'p1', kind: 'straight', c, ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], h: [1.5, 1.5, 1.5] }], [{ ...md, trades: new Set(['structure']) }]).filter((h) => h.element.trade === 'architecture').length, 0);
});

test('the Building row sorts its elements as Load Model does an IFC, and Clash Check / Rated Walls see its slabs and walls the same way', () => {
  const T = takeoffForm(prepared);
  for (const e of T.elements) {
    if (!e.ifc || e.building === 'room' || e.building === 'grid') continue;
    const want = tradeOf(e.ifc, '', '');
    if (['architecture', 'structure'].includes(want)) assert.equal(e.trade, want, `${e.building} (${e.ifc})`);
  }
  const md = { id: 'building', name: 'Building: sample', serial: 1, prepared: T, matrix: modelMatrix(T.origin), trades: new Set(T.trades.map((t) => t.trade)) };
  const box = (el) => ({ key: 'b', piece: 'p', kind: 'straight', c: [0, 1, 2].map((j) => (el.box.min[j] + el.box.max[j]) / 2 - T.origin[j]), ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], h: [1.5, 1.5, 1.5] });
  // a slab is structure: a duct through the floor groups with the structure and goes away with the structure's eye
  const slab = T.elements.find((e) => e.building === 'floor');
  const hits = clashesOf([box(slab)], [md]);
  assert.ok(hits.length >= 1 && hits.every((h) => h.element.trade === 'structure' || h.element.trade === 'architecture'));
  assert.ok(hits.some((h) => h.element.trade === 'structure' && h.element.ifc === slab.ifc), 'the slab is a structure hit');
  assert.equal(clashesOf([box(slab)], [{ ...md, trades: new Set(['architecture']) }]).filter((h) => h.element.ifc === slab.ifc).length, 0, 'structure put away: the slab is not checked');
  // the rated-wall check still sees the walls (architecture), not the slabs
  const walls = modelWalls([md]);
  assert.ok(walls.length >= 1 && walls.some((w) => w.rating.minutes === 120));
});

test('the building tool\'s schema offers what the code handles', () => {
  const t = TOOLS.find((x) => x.name === 'building');
  assert.ok(t, 'the tool is listed');
  assert.deepEqual(t.inputSchema.properties.action.enum, BUILDING_ACTIONS);
  assert.deepEqual(t.inputSchema.properties.kind.enum, KINDS.map((k) => k[0]));
  assert.deepEqual(t.inputSchema.properties.mode.enum, ['3d', 'plan']);
  for (const [k, v] of Object.entries(t.inputSchema.properties)) k === 'action' || assert.ok(v.description && v.description.length > 10, `${k} is described`);
  for (const a of BUILDING_ACTIONS) assert.ok(t.description.includes(`"${a}"`) || a === 'state', `${a} is documented`);
  assert.ok(!/mutiny|permitzip/i.test(JSON.stringify(t)), 'the engine\'s name never appears');
});

test('a Rated walls problem that can be fixed carries its key (fix_rated takes it)', () => {
  const key = 'rated:hand:W1|SA-3|40,0,79';
  const v = problemView({ kind: 'rated', key, fix: { do: true, type: 'fire damper' }, sev: 'error', text: 'x', items: ['run:SA-3'], at: [40, 0, 79] });
  assert.equal(v.fix, 'fix_rated');
  assert.equal(v.key, key);
  const other = problemView({ kind: 'ceiling', key: 'ceil:run:SA-3', sev: 'error', text: 'y', items: [] });
  assert.ok(!('key' in other) && !('fix' in other));
  const refused = problemView({ kind: 'rated', key, fix: { refuse: 'at a fitting' }, sev: 'error', text: 'z', items: [] });
  assert.ok(!('fix' in refused));
});
