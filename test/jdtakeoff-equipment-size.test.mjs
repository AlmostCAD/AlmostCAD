// Equipment comes out its real size (tk1, round 136): a VAV box's casing as drawn at its view's scale (length and width),
// a believable one only; the catalog's height; a dual duct box and a casing no bigger than its inlet keep the catalog.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, boxCasing } from '../src/takeoff/job.js';
import { parseDims, readCells, sizeInOf } from '../src/jdtakeoff/engine/schedules.js';
import { vavCasingField, withScheduleSize, scheduleSizes } from '../src/jdtakeoff/engine/equipsize.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const table = STD.vavCasing || { 6: [12, 10, 15], 8: [14, 12, 15], 10: [16, 12, 18], 12: [18, 14, 20] };

test('a box\'s drawn casing sets its length and width; its height stays the catalog\'s', () => {
  const cat = boxCasing({ inlet: 8 }, table);
  const drawn = boxCasing({ inlet: 8, casing: { l: 42, w: 18 } }, table);
  assert.equal(drawn[0], 18);
  assert.equal(drawn[2], 42);
  assert.equal(drawn[1], cat[1]);
  assert.ok(drawn[2] > cat[2], 'a drawn 42" box is longer than the catalog 8" inlet box');
  const dual = boxCasing({ inlet: 8, inletHot: 8, dual: true, casing: { l: 48, w: 30, h: 16 } }, table);
  assert.deepEqual(dual, [30, 16, 48], 'a casing the schedule gives is the casing, a dual duct box\'s too, height and all');
});

test('a casing the design gives is read, kept through the file, and built; an unbelievable one is dropped', () => {
  const J = (casing_in) => normalizeJob({
    job: 'Casing', z: { ceil: 9, joist: 13 },
    vavs: [{ tag: 'VAV-1', cfm: 600, inlet: '8"', ...(casing_in ? { casing_in } : {}), xy: [20, 10], dir: [1, 0] }],
    runs: [
      { id: 'IN-1', sys: 'SA', pts: [[5, 10], [18, 10]], sizes: [[8]], start: { k: 'open' }, end: { k: 'vav_in', tag: 'VAV-1' } },
      { id: 'SA-1', sys: 'SA', pts: [[24, 10], [34, 10]], sizes: [[12, 10]], start: { k: 'vav_out', tag: 'VAV-1' }, end: { k: 'cap' } },
    ],
  }, { standards: STD });
  const j = J({ l: 42, w: 18 });
  assert.deepEqual(j.vavs[0].casing, { l: 42, w: 18 });
  assert.deepEqual(normalizeJob(jobToDesign(j), { standards: STD }).vavs[0].casing, { l: 42, w: 18 });
  const part = (job) => buildModel(solveHeights(job, { standards: STD }).job, { standards: STD }).parts.find((p) => p.kind === 'vav');
  assert.equal(part(j).casing.w, 18, 'the model\'s casing is as wide as the drawing\'s');
  assert.equal(J({ l: 3, w: 400 }).vavs[0].casing, undefined, 'a 3" by 400" box is no box');
  assert.equal(J(null).vavs[0].casing, undefined);
});

test('a schedule\'s dimensions are read under its headers, typed and range-checked; a doubt is flagged', () => {
  assert.deepEqual(parseDims('36"L x 20"W x 12"H'), { l: 36, w: 20, h: 12 });
  assert.deepEqual(parseDims('3\'-0" x 1\'-8"'), { l: 36, w: 20, h: null });
  assert.equal(parseDims('see detail'), null);
  const cols = [{ key: 'dims', header: 'UNIT DIMENSIONS' }, { key: 'len_in', header: 'LENGTH' }, { key: 'wid_in', header: 'WIDTH' }];
  const ok = readCells(cols, { dims: '48 x 24 x 16' });
  assert.deepEqual(sizeInOf(ok.values), { l: 48, w: 24, h: 16 });
  assert.equal(ok.flags.length, 0);
  assert.ok(readCells(cols, { dims: 'TBD' }).flags.length === 1, 'not dimensions: flagged, not guessed');
  assert.ok(readCells(cols, { dims: '1 x 9000' }).flags.length >= 1, 'outside the range: flagged');
  assert.deepEqual(sizeInOf(readCells(cols, { len_in: '60"', wid_in: '30' }).values), { l: 60, w: 30, h: null }, 'a column each');
});

test('the schedule is the first source for a box\'s casing and a unit\'s size, the drawing the fallback', () => {
  const row = { tag: 'VAV-1', inlet_dia_in: 8, size_in: { l: 40, w: 20, h: 14 } };
  assert.deepEqual(vavCasingField({ casingFit: { l: 17, w: 12 } }, row), { casing_in: { l: 40, w: 20, h: 14 }, casing_src: 'schedule' });
  assert.deepEqual(vavCasingField({ casingFit: { l: 36, w: 12 } }, { inlet_dia_in: 8 }), { casing_in: { l: 36, w: 12 }, casing_src: 'drawing' });
  assert.deepEqual(vavCasingField({ casingFit: { l: 36, w: 6 } }, { inlet_dia_in: 8 }), {}, 'a casing narrower than its inlet is not sure');
  assert.deepEqual(vavCasingField({}, { inlet_dia_in: 8 }), {});
  assert.deepEqual(vavCasingField({ casingFit: { l: 36, w: 12 } }, { inlet_dia_in: 8, hot_inlet_dia_in: 8 }), {}, 'a dual box is not measured off its drawing');
  const ts = { rtu: [{ tag: 'AHU-1', size_in: { l: 135, w: 69.5, h: 74.6 } }] };
  assert.equal(scheduleSizes(ts).get('AHU-1').l, 135);
  const [u, v] = withScheduleSize([{ tag: 'AHU-1', size: { l: 60, w: 90, h: 48 } }, { tag: 'EF-1', size: { l: 20, w: 10, h: 18 } }], ts);
  assert.equal(u.size.w, 135, 'the long dimension on the drawn long side');
  assert.equal(u.size.l, 69.5);
  assert.equal(u.size.h, 74.6);
  assert.equal(v.size.l, 20, 'no schedule row: as drawn');
});
