// Equipment turned at an angle it should not be (tk1, round 136): a box is set square to its casing and its ducts, never
// to a measured skew; its casing index follows when stretches are dropped; AlmostCAD's TAKEOFF sets it square too.
// Made-up geometry and tags.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { squareTo, SHEET_AXES } from '../src/jdtakeoff/engine/geom.js';
import { cutCasings, reindexBoxes } from '../src/jdtakeoff/engine/vavbox.js';
import { dropOverCasings } from '../src/jdtakeoff/engine/ductgraph.js';
import { vavWay, unitsOf } from '../src/jdtakeoff/engine/exports.js';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel, squareAlong } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const deg = (d) => (Math.atan2(d[1], d[0]) * 180) / Math.PI;
const rad = (a) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
const angleBetween = (a, b) => (Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b))))) * 180) / Math.PI;

test('a measured skew snaps to the duct or the sheet, exactly; an angle nothing is near stays what was drawn', () => {
  const duct = rad(30);
  const q = squareTo(rad(33), [duct], 20);
  assert.ok(angleBetween(q, duct) < 1e-4, 'a 3 degree skew takes the duct\'s direction exactly');
  const back = squareTo(rad(33 + 180), [duct], 20);
  assert.ok(angleBetween(back, rad(210)) < 1e-4, 'the way round is kept');
  assert.ok(angleBetween(squareTo(rad(2), SHEET_AXES, 4), rad(0)) < 1e-4);
  assert.ok(angleBetween(squareTo(rad(46), SHEET_AXES, 4), rad(45)) < 1e-4, 'a unit drawn at 45 stays at 45');
  assert.ok(angleBetween(squareTo(rad(20), SHEET_AXES, 4), rad(20)) < 1e-4, 'a 20 degree angle is not invented away');
});

test('a VAV box faces along its casing whatever the ducts\' ends do; the air\'s way sets the sign', () => {
  const casing = { dir: rad(0), nrm: rad(90) };
  // the inlet ends 2 units off the outlet's start sideways: the line between them is turned 11 degrees
  const a = [0, 0], b = [10, 2];
  const w = vavWay({ a, b, inDir: [1, 0], outDir: [1, 0], casing });
  assert.ok(angleBetween(w, [1, 0]) < 1e-4, 'square to its casing, not to the line between the ducts');
  const rev = vavWay({ a: b, b: a, inDir: [-1, 0], outDir: [-1, 0], casing });
  assert.ok(angleBetween(rev, [-1, 0]) < 1e-4, 'going the other way');
  // a casing running up the sheet with nothing read on it: along it, not west
  const up = vavWay({ casing: { dir: rad(90), nrm: rad(180) } });
  assert.ok(Math.abs(Math.abs(deg(up)) - 90) < 1e-6, 'with no ducts read it still lies along its casing');
  // only the inlet read: the air goes the way the inlet runs
  const one = vavWay({ a: [0, 0], inDir: [0, -1], casing: { dir: rad(90), nrm: rad(180) } });
  assert.ok(angleBetween(one, [0, -1]) < 1e-4);
  // a box drawn across its ducts (ducts on its long sides): along the casing's normal
  const across = vavWay({ a: [0, 0], b: [1, 9], casing });
  assert.ok(angleBetween(across, [0, 1]) < 1e-4);
  // no casing: square to a duct it has, else the sheet
  const bare = vavWay({ a: [0, 0], b: [10, 1], inDir: rad(50), outDir: rad(50) });
  assert.ok(angleBetween(bare, [1, 0]) < 1e-4, 'a 5 degree line, a duct at 50: the sheet\'s axis');
});

test('units drawn a few degrees off the sheet\'s axes go to it; their duct\'s way is not turned', () => {
  const ft = (p) => [p[0] / 10, p[1] / 10];
  const mk = (a) => ({ tag: 'UH-1', a: [0, 0], b: [50, 0], dir: rad(a), nrm: rad(a + 90), u0: 0, u1: 50, rho: 0, dPt: 20 });
  const [u] = unitsOf([mk(2)], ft, 10, []);
  assert.ok(angleBetween(u.dir, [1, 0]) < 1e-3);
  const [d] = unitsOf([mk(45)], ft, 10, []);
  assert.ok(angleBetween(d.dir, rad(45)) < 1e-3);
});

test('a placed box\'s casing index follows its casing when stretches are dropped after it was cut', () => {
  const stretch = (a, b, vav) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), dir = [dx / L, dy / L], nrm = [-dir[1], dir[0]]; return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], dPt: 12, flags: [], ...(vav ? { vav } : {}) }; };
  // an angled duct before the casing, a vertical casing: after the angled one is dropped the casing moves down one
  const angled = stretch([0, 0], [50, 50]);
  const casing = stretch([200, 0], [200, 30]);
  const vavs = [{ tag: 'VAV-1', x: 200, y: 15 }];
  let list = cutCasings([angled, casing], vavs, [{ si: 1, vi: 0, u0: casing.u0, u1: casing.u1, tag: 'VAV-1' }]);
  assert.equal(list[vavs[0].box.stretch].vav, 'VAV-1');
  list = list.filter((s) => s !== angled);
  reindexBoxes(list, vavs);
  const st = list[vavs[0].box.stretch];
  assert.equal(st.vav, 'VAV-1', 'the box\'s stretch is its own casing');
  assert.ok(Math.abs(st.dir[0]) < 1e-4, 'a vertical casing, not the angled duct\'s direction');
  // dropped casing: no stale index
  reindexBoxes([], vavs);
  assert.equal(vavs[0].box.stretch, null);
  // the dropOverCasings step keeps every placed box's index too
  const l2 = cutCasings([angled, casing, stretch([200, 5], [200, 25])], [{ tag: 'V', x: 200, y: 15 }], [{ si: 1, vi: 0, u0: casing.u0, u1: casing.u1, tag: 'V' }]);
  const v2 = [{ tag: 'V', box: { stretch: l2.findIndex((s) => s.vav === 'V') }, x: 0, y: 0 }];
  Object.defineProperty(v2[0].box, 'cas', { value: l2.find((s) => s.vav === 'V'), enumerable: false, writable: true });
  const kept = dropOverCasings(l2, v2, 9);
  assert.equal(kept[v2[0].box.stretch].vav, 'V');
});

test('TAKEOFF: a box between two ducts a little off each other is set along its own direction, not the line between them', () => {
  assert.ok(angleBetween(squareAlong([Math.cos(0.2), Math.sin(0.2), 0], [[1, 0, 0]]), [1, 0]) < 1e-4);
  const w = [Math.cos(1), Math.sin(1), 0];
  assert.deepEqual(squareAlong(w, [[1, 0, 0]]), w, 'a way 57 degrees off the box\'s direction is the drawing\'s');
  const j = normalizeJob({
    job: 'Skew', z: { ceil: 9, joist: 13 },
    vavs: [{ tag: 'VAV-1', cfm: 600, inlet: '8"', xy: [20, 10], dir: [1, 0] }],
    runs: [
      { id: 'IN-1', sys: 'SA', pts: [[5, 10], [18, 10]], sizes: [[8]], start: { k: 'open' }, end: { k: 'vav_in', tag: 'VAV-1' } },
      // the discharge leaves 5" lower than the inlet arrives
      { id: 'SA-1', sys: 'SA', pts: [[22, 9.6], [34, 9.6]], sizes: [[12, 10]], start: { k: 'vav_out', tag: 'VAV-1' }, end: { k: 'cap' } },
    ],
  }, { standards: STD });
  const m = buildModel(solveHeights(j, { standards: STD }).job, { standards: STD });
  const part = m.parts.find((p) => p.kind === 'vav');
  assert.ok(part, 'the box is built');
  assert.ok(Math.abs(part.along[1]) < 1e-4, 'square to its duct: no skew from the 5" offset');
});
