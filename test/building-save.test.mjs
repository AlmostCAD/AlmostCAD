// BUILDING's saving (0.105.0, src/building/save.js) and display data (src/building/display.js): design section 9 (c).
// A building saved in a design file (doc.data.building + two doc.assets), the file written and parsed again, the building
// and its shapes back without the IFC file, the display rebuilt and clickable, the 25 MB shape cap (above it the shapes are
// saved as boxes and the report says so), and the rvt path on the repo's Revit fixture. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Doc, emptyDocData } from '../src/doc/document.js';
import {
  readBuilding, listElements, propertiesOf, roomsOf, saveToDoc, loadFromDoc, packBuilding, unpackBuilding, SHAPE_CAP,
  prepareDisplay, categoriesOf, elementAt, elementGeometry,
} from '../src/building/index.js';
import { encodeShapes, decodeShapes, gzipText, gunzipText } from '../src/building/save.js';
import { packDisplay } from '../src/building/display.js';
import { unpackModel } from '../src/takeoff/clash.js';
import { loadEngine } from '../src/building/engine.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const B = await loadEngine();
const read = await readBuilding(fs.readFileSync(here('./fixtures/building/sample-office-ifc4-mm.ifc'), 'utf8'), { name: 'sample', engine: B });
const { building, shapes } = read;

test('gzip + base64 round-trips text, and shapes round-trip to 1/16 inch', async () => {
  assert.equal(await gunzipText(await gzipText('héllo ' + 'x'.repeat(5000))), 'héllo ' + 'x'.repeat(5000));
  const back = decodeShapes(encodeShapes(shapes));
  assert.equal(back.length, shapes.length);
  for (let i = 0; i < shapes.length; i++) {
    assert.equal(back[i].id, shapes[i].id);
    assert.equal(back[i].positions.length, shapes[i].positions.length);
    assert.deepEqual([...back[i].indices], [...shapes[i].indices]);
    let worst = 0;
    for (let k = 0; k < shapes[i].positions.length; k++) worst = Math.max(worst, Math.abs(back[i].positions[k] - shapes[i].positions[k]));
    assert.ok(worst <= 1 / 16, `shape ${i} off by ${worst} in`);
  }
});

test('save to a design, write the file, parse it, and the building comes back without the IFC file', async () => {
  const doc = new Doc(emptyDocData('b'));
  doc.data.building = await saveToDoc(doc, building, shapes, { path: 'C:\\made-up\\sample.ifc' });
  const meta = doc.data.building;
  assert.equal(meta.name, 'sample');
  assert.equal(meta.shapeBoxes, 0);
  assert.equal(meta.levels.length, 3);
  assert.equal(Object.keys(doc.usedAssets()).length, 2, 'both assets travel with the file');
  const text = doc.serialize();
  const doc2 = Doc.parse(text);
  const got = await loadFromDoc(doc2);
  assert.ok(got);
  assert.equal(got.meta.name, 'sample');
  assert.deepEqual(got.building.report.kinds, building.report.kinds);
  assert.equal(listElements(got.building, { kind: 'wall' }).total, 10);
  assert.deepEqual(roomsOf(got.building).map((r) => [r.number, r.ceilingMm, r.ceilingFrom]), roomsOf(building).map((r) => [r.number, r.ceilingMm, r.ceilingFrom]));
  const w = listElements(building, { kind: 'wall' }).items[0];
  assert.deepEqual(propertiesOf(got.building, w.id).rows, propertiesOf(building, w.id).rows);
  assert.equal(got.shapes.length, 4);
  // the display is rebuilt from what was saved
  const P = prepareDisplay(got.building, got.shapes, B);
  assert.deepEqual(categoriesOf(P).map((c) => [c.trade, c.count]), categoriesOf(prepareDisplay(building, shapes, B)).map((c) => [c.trade, c.count]));
});

test('a design with no building gives null', async () => {
  assert.equal(await loadFromDoc(new Doc(emptyDocData('x'))), null);
});

test('a missing asset or a newer version is refused in words', async () => {
  await assert.rejects(unpackBuilding({ assets: {} }, {}), /missing its saved data/);
  const newer = await gzipText(JSON.stringify({ v: 2, building: {} }));
  await assert.rejects(unpackBuilding({}, { model: newer }), /newer AlmostCAD/);
});

test('the cap: above it the shapes are saved as boxes, counted, and the report says so', async () => {
  assert.equal(SHAPE_CAP, 25 * 1024 * 1024);
  const small = await packBuilding(building, shapes);
  assert.equal(small.shapeBoxes, 0);
  const capped = await packBuilding(building, shapes, { cap: 10 });
  assert.equal(capped.shapeBoxes, 4);
  assert.equal(capped.meta.shapeBoxes, 4);
  const got = await unpackBuilding(capped.meta, capped.assets);
  assert.equal(got.shapes.length, 4);
  assert.equal(got.building.report.shapeBoxes, 4);
  for (const s of got.shapes) assert.equal(s.indices.length, 36, 'a box: 12 triangles');
  // the boxes still enclose the shapes
  for (let i = 0; i < 4; i++) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let k = 0; k < shapes[i].positions.length; k += 3) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], shapes[i].positions[k + j]); hi[j] = Math.max(hi[j], shapes[i].positions[k + j]); }
    const bl = [1e9, 1e9, 1e9], bh = [-1e9, -1e9, -1e9];
    const s = got.shapes.find((x) => x.id === shapes[i].id);
    for (let k = 0; k < s.positions.length; k += 3) for (let j = 0; j < 3; j++) { bl[j] = Math.min(bl[j], s.positions[k + j]); bh[j] = Math.max(bh[j], s.positions[k + j]); }
    for (let j = 0; j < 3; j++) { assert.ok(Math.abs(bl[j] - lo[j]) <= 0.1 && Math.abs(bh[j] - hi[j]) <= 0.1, `box ${i} axis ${j}`); }
  }
  assert.ok(capped.sizes.shapes < 20000);
});

test('the display: a category per kind and one per shape class, picks give back the element, a lit element has triangles', () => {
  const P = prepareDisplay(building, shapes, B);
  const cats = categoriesOf(P);
  const byTrade = Object.fromEntries(cats.map((c) => [c.trade, c]));
  for (const [t, n] of Object.entries({ wall: 10, door: 2, window: 3, floor: 2, ceiling: 3, roof: 1, column: 1, beam: 1, room: 4 })) assert.equal(byTrade[t]?.count, n, t);
  const shapeCats = cats.filter((c) => c.shape);
  assert.equal(shapeCats.length, 4);
  for (const t of ['shape:IfcCurtainWall', 'shape:IfcRailing']) assert.ok(byTrade[t], t);
  // real kinds first, shapes last
  assert.ok(cats.findIndex((c) => c.shape) > cats.findIndex((c) => c.trade === 'room'));
  // a triangle of the wall trade maps to an element of ours
  const part = P.trades.find((t) => t.trade === 'wall');
  const k = elementAt(part, 0);
  assert.ok(building.elements[P.elements[k].id], 'the picked wall is one of ours');
  const g = elementGeometry(P, k);
  assert.ok(g.attributes.position.count >= 12);
  // every element id in the display is a building element
  for (const e of P.elements) assert.ok(building.elements[e.id] || shapes.some((s) => s.id === e.id), e.id);
  // the positions are in inches: the building is about 90 ft long
  const bb = P.trades.find((t) => t.trade === 'floor').geometry.boundingBox || (P.trades[0].geometry.computeBoundingBox(), P.trades[0].geometry.boundingBox);
  assert.ok(bb.max.x - bb.min.x > 100 && bb.max.x - bb.min.x < 3000);
});

test('the packed display crosses a worker boundary and unpacks with the same trades', () => {
  const packed = packDisplay(building, shapes, B);
  const P = unpackModel(packed.data);
  assert.deepEqual(P.trades.map((t) => t.trade).sort(), categoriesOf(prepareDisplay(building, shapes, B)).map((c) => c.trade).sort());
});

test('windows sit at their sill and rooms are plates at their level', () => {
  const P = prepareDisplay(building, shapes, B);
  const win = P.trades.find((t) => t.trade === 'window');
  win.geometry.computeBoundingBox();
  assert.ok(win.geometry.boundingBox.min.z > 30 && win.geometry.boundingBox.min.z < 40, "the first window starts about 36 in up");
  const w = listElements(building, { kind: 'window' }).items[0];
  const sill = propertiesOf(building, w.id).rows.find((r) => r.key === 'sill');
  assert.ok(sill && sill.value >= 0);
});

// ── the .rvt path ──
test('the repo\'s Revit fixture: the reader gives a scaffold IFC and the building step reads it without error', async () => {
  const rvt = here('../vendor/rvt/rvt.js');
  const lib = await import(rvt);
  await lib.default({ module_or_path: fs.readFileSync(here('../vendor/rvt/rvt_bg.wasm')) });
  const bytes = new Uint8Array(fs.readFileSync(here('./fixtures/rvt/mep-2024.rvt')));
  const r = lib.openRvtBytesWithDiagnosticsMode(bytes, 'geometry');
  const ifc = lib.modelToIfcStep(r.model);
  assert.match(ifc, /^ISO-10303-21/);
  const got = await readBuilding(ifc, { name: 'mep-2024', engine: B });
  assert.equal(Object.keys(got.building.elements).length, 0, 'the MEP file has no walls, doors or rooms to show');
  assert.match(got.building.report.summary, /Nothing in this file could be shown/);
});
