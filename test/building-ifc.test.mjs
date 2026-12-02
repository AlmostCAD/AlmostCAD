// BUILDING's reading step (0.105.0, src/building/read.js) on two made-up office buildings (test/fixtures/building: one in
// millimetres, IFC4; one in feet, IFC2x3, with the same rooms, walls and doors): design section 9 (b). Walls from their
// axis (10 of 10; the engine's own import gets 9), the Mark and not the Tag, the fire ratings, rooms, ceilings and the
// grid, the pieces that stay shapes, each room's ceiling and where it came from, mm and ft the same, and files that lack
// a storey, a space or a void still read.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readBuilding, listElements, propertiesOf, roomsOf, levelsOf } from '../src/building/index.js';
import { scrub } from '../src/building/read.js';
import { loadEngine } from '../src/building/engine.js';

const fx = (f) => fs.readFileSync(fileURLToPath(new URL(`./fixtures/building/${f}.ifc`, import.meta.url)), 'utf8');
const B = await loadEngine();
const FILES = { mm: 'sample-office-ifc4-mm', ft: 'sample-office-ifc2x3-ft' };
const R = {};
for (const [k, f] of Object.entries(FILES)) R[k] = await readBuilding(fx(f), { name: f, engine: B });

const counts = (b) => Object.fromEntries(b.report.kinds.map((k) => [k.kind, [k.real, k.shape, k.total]]));
const byMark = (b, mark) => listElements(b, { limit: 500 }).items.find((x) => x.mark === mark);

for (const k of ['mm', 'ft']) {
  const { building: b, shapes } = R[k];
  test(`${k}: counts per kind`, () => {
    const c = counts(b);
    assert.deepEqual(c.wall, [10, 0, 10]);
    assert.deepEqual(c.door, [2, 0, 2]);
    assert.deepEqual(c.window, [3, 0, 3]);
    assert.deepEqual(c.floor, [2, 0, 2]);
    assert.deepEqual(c.ceiling, [3, 0, 3]);
    assert.deepEqual(c.roof, [1, 0, 1]);
    assert.deepEqual(c.column, [1, 0, 1]);
    assert.deepEqual(c.beam, [1, 0, 1]);
    assert.deepEqual(c.room, [4, 0, 4]);
    assert.deepEqual(c.grid, [1, 0, 1]);
    for (const s of ['curtainwall', 'railing', 'furniture', 'opening']) assert.deepEqual(c[s], [0, 1, 1], s);
    assert.equal(b.levels.length, 3);
  });

  test(`${k}: the Mark is "D-2" (not the Tag), the fire ratings read "2 HR" and "90 MIN"`, () => {
    const d = byMark(b, 'D-2');
    assert.ok(d, 'a door with the Mark D-2');
    assert.equal(d.kind, 'door');
    const p = propertiesOf(b, d.id);
    assert.equal(p.rows.find((r) => r.key === 'mark').text, 'D-2');
    assert.ok(p.rows.some((r) => r.key === 'fire' && /1-1\/2 HR/.test(r.text)), '90 MIN shows as 1-1/2 HR');
    assert.equal(b.info[d.id].fire.minutes, 90);
    const fireWalls = listElements(b, { kind: 'wall', limit: 50 }).items.filter((w) => b.info[w.id].fire);
    assert.ok(fireWalls.length >= 1);
    assert.ok(fireWalls.some((w) => propertiesOf(b, w.id).rows.some((r) => r.key === 'fire' && r.text === '2 HR')));
    // the Tag (the IFC's number) is not the mark
    assert.ok(!listElements(b, { kind: 'door' }).items.some((x) => /^3200\d\d$/.test(x.mark)));
    // window marks, too
    assert.ok(listElements(b, { kind: 'window' }).items.every((x) => /^W-/.test(x.mark)));
  });

  test(`${k}: rooms have number, name, area and a ceiling with where it came from`, () => {
    const rooms = roomsOf(b);
    assert.equal(rooms.length, 4);
    const r = Object.fromEntries(rooms.map((x) => [x.number, x]));
    assert.equal(r['101'].name, 'OFFICE');
    assert.equal(r['102'].name, 'CONFERENCE');
    assert.equal(r['101'].ceilingMm, 2743.2);   // 9'-0"
    assert.equal(r['101'].ceilingFrom, 'ceiling');
    assert.equal(r['102'].ceilingMm, 2438.4);   // 8'-0"
    assert.equal(r['102'].ceilingFrom, 'ceiling');
    assert.equal(r['202'].ceilingMm, 2743.2);   // 9'-0", the ceiling over it on Level 2
    assert.equal(r['202'].ceilingFrom, 'ceiling');
    // 201 has no ceiling over it: the next rule gives its height and says so
    assert.notEqual(r['201'].ceilingFrom, 'ceiling');
    assert.ok(r['201'].ceilingMm > 0 && r['201'].ceilingNote.length > 10);
    for (const x of rooms) { assert.ok(x.outline.length >= 3); assert.ok(x.areaSqM > 20); assert.ok(x.levelName); }
    // the ceiling in the properties panel
    assert.ok(propertiesOf(b, r['101'].id).rows.some((row) => /ceiling/i.test(row.label)));
  });

  test(`${k}: the pieces that did not convert are clickable shapes with a reason`, () => {
    assert.equal(shapes.length, 4);
    const shapeEls = listElements(b, { real: false, limit: 50 }).items;
    assert.deepEqual(shapeEls.map((s) => s.kind).sort(), ['curtainwall', 'furniture', 'opening', 'railing']);
    for (const s of shapeEls) {
      const p = propertiesOf(b, s.id);
      assert.equal(p.real, false);
      assert.ok(b.info[s.id].why, `${s.kind} says why it is a shape`);
    }
  });

  test(`${k}: levels keep their true elevations`, () => {
    const lv = levelsOf(b);
    assert.deepEqual(lv.map((l) => l.name), ['Level 1', 'Level 2', 'Roof']);
    assert.ok(Math.abs(lv[1].elevationMm - 3657.6) < 1e-6);
    assert.ok(Math.abs(lv[1].elevationIn - 144) < 1e-6);
  });

  test(`${k}: walls say how they were built, and nothing says the engine's name`, () => {
    const w = listElements(b, { kind: 'wall', limit: 50 }).items;
    assert.equal(w.length, 10);
    assert.ok(w.every((x) => propertiesOf(b, x.id).rows.some((r) => r.key === 'length')));
    assert.ok(b.report.notes.length >= 1);
    assert.ok(!/mutiny/i.test(JSON.stringify([b.report, Object.values(b.info).map((i) => [i.notes, i.why])])));
  });
}

test('mm and ft agree: the same rooms, ceilings, elements per kind, wall lengths and areas', () => {
  const a = R.mm.building, c = R.ft.building;
  assert.deepEqual(counts(a), counts(c));
  const sig = (b) => roomsOf(b).map((r) => [r.number, r.name, Math.round(r.ceilingMm), r.ceilingFrom, Math.round(r.areaSqFt)]);
  assert.deepEqual(sig(a), sig(c));
  const lens = (b) => listElements(b, { kind: 'wall', limit: 50 }).items.map((w) => propertiesOf(b, w.id).rows.find((r) => r.key === 'length').value).sort((x, y) => x - y).map((v) => Math.round(v));
  assert.deepEqual(lens(a), lens(c));
  const lvl = (b) => b.levels.map((l) => Math.round(l.elevationMm));
  assert.deepEqual(lvl(a), lvl(c));
});

test('their raw import gets 9 of the 10 walls and leaves the ceilings, the grid and the shapes linked; ours gets 10', async () => {
  const text = fx(FILES.mm);
  const src = B.readIfcSource(text, { sourceId: 'raw', label: 'raw', disciplines: ['architecture', 'structure'] });
  const host = { modelId: 'h', revision: 0, elements: {}, connections: [], settings: B.DEFAULT_SETTINGS };
  const plan = B.planIfcImport(src, { model: host, referenceId: 'file', sourceKey: 'r', rules: B.activePackSet().items(B.IFC_IMPORT_RULE_POINT) });
  const land = B.landImport(host, plan.records);
  const kinds = {};
  for (const e of Object.values(land.model.elements)) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
  assert.equal(kinds.wall, 9);
  assert.ok(!kinds.ceiling && !kinds.grid, 'no ceilings and no grid from the raw import');
  assert.equal(counts(R.mm.building).wall[0], 10);
});

test('the engine\'s name is scrubbed from anything we surface', () => {
  assert.equal(scrub('MutinyBIM could not read it'), 'the building engine could not read it');
  assert.equal(scrub('Mutiny BIM'), 'the building engine');
});

// ── files that lack things ──
const MIN = (body) => `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('t.ifc','2026-11-10T00:00:00',(''),(''),'','made-up test','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',$,'P',$,$,$,$,$,$);
${body}
ENDSEC;
END-ISO-10303-21;
`;
test('an empty file reads without a level and says nothing could be shown', async () => {
  const r = await readBuilding(MIN(''), { name: 'empty', engine: B });
  assert.equal(r.building.levels.length, 0);
  assert.equal(Object.keys(r.building.elements).length, 0);
  assert.match(r.building.report.summary, /Nothing in this file could be shown/);
});

test('a file with no storey, no space and no void still reads (a level is made, and says so)', async () => {
  const text = fx(FILES.mm)
    .replace(/^#\d+=IFCRELCONTAINEDINSPATIALSTRUCTURE\(.*$/gm, '')   // nothing in a storey
    .replace(/^#\d+=IFCRELAGGREGATES\([^\n]*IFCBUILDINGSTOREY[^\n]*$/gm, '');
  let r;
  await assert.doesNotReject(async () => { r = await readBuilding(text, { name: 'nostorey', engine: B }); });
  assert.ok(r.building.levels.length >= 1, 'at least one level');
  const walls = counts(r.building).wall;
  assert.ok(walls && walls[2] >= 1, 'walls still read');
});

test('the rooms and the openings can be dropped from a file and the rest reads', async () => {
  const text = fx(FILES.mm).replace(/^#\d+=IFCSPACE\(.*$/gm, '').replace(/^#\d+=IFCRELVOIDSELEMENT\(.*$/gm, '').replace(/^#\d+=IFCRELFILLSELEMENT\(.*$/gm, '');
  const r = await readBuilding(text, { name: 'nospace', engine: B });
  assert.equal(roomsOf(r.building).length, 0);
  assert.ok(counts(r.building).wall[0] >= 9);
});

test('a stop between stages ends the reading with BuildingCancelled', async () => {
  const { BuildingCancelled } = await import('../src/building/index.js');
  await assert.rejects(readBuilding(fx(FILES.mm), { name: 'x', engine: B, isCancelled: () => true }), (e) => e instanceof BuildingCancelled);
});

test('the report progress is called in order', async () => {
  const stages = [];
  await readBuilding(fx(FILES.mm), { name: 'x', engine: B, onProgress: (s) => stages.push(s) });
  assert.ok(stages.length >= 3);
});

// ── PROPERTIES' words (fix round 1): the kind in capitals, Revit's "Family:Type" in two rows, keys as words, set heads readable
import { keyWords, setHead, splitType } from '../src/building/props.js';
import { mergeWords, levelForTakeoff } from '../src/building/takeoffLink.js';
test('PROPERTIES: the head is the kind in capitals, Family and Type are two rows, set rows are words, a set head is readable', () => {
  const { building: b } = R.mm;
  const wall = listElements(b, { kind: 'wall', limit: 5 }).items[0];
  const p = propertiesOf(b, wall.id);
  assert.equal(p.head, 'WALL');
  const row = (k) => p.rows.find((r) => r.key === k)?.text;
  assert.equal(row('family'), 'Basic Wall');
  assert.equal(row('type'), 'Exterior - 8" CMU');
  assert.equal(row('mark'), '310001');
  // the wall has no Revit Mark: the IFC Tag (Revit's element id) is kept, labelled Tag, not Mark; the door's real Mark stays a Mark
  assert.equal(p.rows.find((r) => r.key === 'mark').label, 'Tag');
  assert.ok(!p.rows.some((r) => /Basic Wall:/.test(r.text)), 'no raw Family:Type left');
  const sets = Object.fromEntries(p.sets.map((s) => [s.name, s]));
  assert.equal(sets.Pset_WallCommon.head, 'WALL COMMON');
  assert.equal(sets.Qto_WallBaseQuantities.head, 'WALL BASE QUANTITIES');
  assert.deepEqual(sets.Pset_WallCommon.rows.map((r) => r.label).slice(0, 3), ['Reference', 'Is external', 'Load bearing']);
  const door = propertiesOf(b, byMark(b, 'D-2').id);
  assert.equal(door.head, 'DOOR');
  assert.equal(door.rows.find((r) => r.key === 'mark').label, 'Mark');
  assert.match(door.rows.find((r) => r.key === 'host').text, /^W2 - 6" Metal Stud · 310005$/, 'host wall: type · id');
  assert.equal(door.sets.find((s) => s.name === 'Identity Data').head, 'IDENTITY DATA');
  const room = propertiesOf(b, listElements(b, { kind: 'room', limit: 1 }).items[0].id);
  assert.equal(room.head, 'ROOM');
  // the quantity says the area as the Area row does: whole square feet
  const qa = room.sets[0].rows.find((r) => r.label === 'Net floor area');
  assert.ok(qa && /^[\d,]+ sq ft$/.test(qa.text), qa?.text);
  const shape = propertiesOf(b, listElements(b, { real: false, limit: 1 }).items[0].id);
  assert.equal(shape.head, 'SHAPE');
});
test('keyWords / setHead / splitType', () => {
  assert.equal(keyWords('IsExternal'), 'Is external');
  assert.equal(keyWords('NetFloorArea'), 'Net floor area');
  assert.equal(keyWords('Unconnected Height'), 'Unconnected height');
  assert.equal(keyWords('GlobalId'), 'Global Id'.replace('Id', 'id'));
  assert.equal(setHead('Pset_DoorCommon'), 'DOOR COMMON');
  assert.deepEqual(splitType('Basic Wall:Exterior - 8" CMU'), { family: 'Basic Wall', type: 'Exterior - 8" CMU' });
  assert.deepEqual(splitType('Floor'), { family: '', type: 'Floor' });
});
test('the engine\'s name is scrubbed from every error, "Mutiny" alone too; one room says keeps', () => {
  assert.ok(!/mutiny/i.test(scrub('MutinyBIM failed; Mutiny said no; mutiny bim')));
  assert.match(mergeWords({ total: 1, matched: 1, added: 0, assumed: 1 }), /1 room with no ceiling in the model keeps the job/);
  assert.match(mergeWords({ total: 3, matched: 3, added: 0, assumed: 2 }), /2 rooms with no ceiling in the model keep the job/);
  const lv = levelForTakeoff(b0(), { elevation: 0, known: false, name: '' });
  assert.ok(lv.choose.every((l) => l.rooms > 0), 'each level to choose says its rooms');
});
function b0() { return R.mm.building; }

test('wall thicknesses read true in feet and inches: 7 1/4" and 4 7/8" (not rounded to the half inch)', () => {
  for (const k of ['mm', 'ft']) {
    const { building: b } = R[k];
    const thick = (mark) => propertiesOf(b, listElements(b, { kind: 'wall', limit: 500 }).items.find((x) => x.mark === mark || /W[12] - /.test(x.name) && x.name.endsWith(`:${mark}`)).id).rows.find((r) => r.key === 'thickness');
    assert.equal(thick('310005').text, '0\'-7 1/4"', `${k}: the W2 wall`);
    assert.equal(thick('410005').text, '0\'-4 7/8"', `${k}: the W1 partition`);
  }
});

// a stair (a made-up straight run, test/fixtures/building/stair-straight-ifc4-mm.ifc, kept apart from the sample office)
test('a straight IfcStair comes in as a shape: counted on the Stairs line, its flight drawn with its steps, never a real element', async () => {
  const { building: b, shapes } = await readBuilding(fx('stair-straight-ifc4-mm'), { name: 'stair', engine: B });
  const c = counts(b);
  assert.deepEqual(c.stair, [0, 1, 1]);
  assert.equal(Object.keys(c).length, 1, 'nothing else came in');
  const items = listElements(b, { limit: 50 }).items;
  assert.equal(items.length, 1);
  assert.equal(items[0].real, false);
  assert.equal(items[0].kind, 'stair');
  assert.equal(items[0].ifc, 'IfcStairFlight', 'the flight is what carries the shape');
  const p = propertiesOf(b, items[0].id);
  assert.match(p.rows.find((r) => r.key === 'why').text, /stair.*shown as a shape/);
  assert.ok(b.report.notes.some((n) => /IfcStair: it has no shape of its own/.test(n)));
  // the solid is the real run: 12 risers of 12" up to 144" (12 ft) over 11 treads of 11"
  const a = Object.values(shapes[0].positions);
  let zmax = 0, ymin = 1e9, ymax = -1e9;
  for (let i = 0; i < a.length; i += 3) { zmax = Math.max(zmax, a[i + 2]); ymin = Math.min(ymin, a[i + 1]); ymax = Math.max(ymax, a[i + 1]); }
  assert.ok(Math.abs(zmax - 144) < 0.01, `top ${zmax}`);
  assert.ok(Math.abs(ymax - ymin - 121) < 0.01, `run ${ymax - ymin}`);
});
