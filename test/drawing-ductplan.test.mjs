// A shop drawing's duct plan (0.64.0, src/drawings/ductplan.js): TAKEOFF's model drawn in plan - walls to scale, joints
// and fitting ends across them, arcs for radius elbows, risers by their section with an X (supply) or one diagonal,
// dashed going down, a duct passing under another dashed where it is covered, nothing inside a riser's box going up, the
// background cut out under the duct. Made-up takeoffs (feet in, inches out), as TAKEOFF reads them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { planItems, planCurves, clearOfFeet, outsideFeet, planExtent } from '../src/drawings/ductplan.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const SAMPLE = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
const planOf = (job) => planItems(buildModel(job, { standards: STD }));
const polyLen = (pl) => { let s = 0; for (let k = 0; k + 3 < pl.length; k += 2) s += Math.hypot(pl[k + 2] - pl[k], pl[k + 3] - pl[k + 1]); return s; };
const sumLen = (list) => list.reduce((s, pl) => s + polyLen(pl), 0);

test('a straight duct: its two walls its width apart, as long as it is; joints and ends across it', () => {
  // 12' of 24x14 running east at 10'-6" (ends capped)
  const items = planOf(jobOf({ runs: [{ id: 'S-1', sys: 'SA', pts: [[0, 0], [12, 0]], sizes: [[24, 14]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } }] }));
  const straights = items.filter((it) => it.kind === 'straight');
  assert.ok(straights.length >= 1);
  for (const it of straights) {
    const walls = it.lines.filter((l) => l.cls === 'duct');
    assert.equal(walls.length, 2, 'two walls');
    const ys = walls.map((l) => l.pts[1]).sort((a, b) => a - b);
    assert.ok(Math.abs(ys[1] - ys[0] - 24) < 1e-6, `24" apart (${ys})`);
    // its section: 14" deep about its centerline
    assert.ok(Math.abs(it.z[0] - (126 - 7)) < 1e-6 && Math.abs(it.z[1] - (126 + 7)) < 1e-6, `height span ${it.z}`);
    assert.equal(it.feet.length, 1);
  }
  const wallLen = straights.reduce((s, it) => s + sumLen(it.lines.filter((l) => l.cls === 'duct').map((l) => l.pts)), 0);
  assert.ok(Math.abs(wallLen - 2 * 144) < 1, `both walls the run's length (${wallLen})`);
  // a joint every 5' (60"): at 60 and 120, across the duct
  const joints = items.filter((it) => it.kind === 'joint');
  assert.deepEqual(joints.map((it) => Math.round(it.lines[0].pts[0])).sort((a, b) => a - b), [60, 120]);
  assert.ok(joints.every((it) => Math.abs(polyLen(it.lines[0].pts) - 24) < 1e-6));
  // its capped ends drawn heavy
  assert.equal(items.filter((it) => it.kind === 'cap').length, 2);
  assert.ok(items.filter((it) => it.kind === 'cap').every((it) => it.lines[0].cls === 'cap'));
  const cv = planCurves(items);
  assert.equal(cv.hidden.length, 0, 'nothing hidden');
  assert.deepEqual(planExtent(items).map(Math.round), [0, -12, 144, 12]);
});

test('a radius elbow: its walls arcs at the radius less and more half its width', () => {
  const items = planOf(jobOf({ runs: [{ id: 'S-1', sys: 'SA', pts: [[0, 0], [10, 0], [10, 10]], sizes: [[12, 10], [12, 10]], zs: [10.5, 10.5], start: { k: 'cap' }, end: { k: 'cap' } }] }));
  const el = items.find((it) => it.kind === 'elbow');
  assert.ok(el, 'an elbow');
  const piece = buildModel(jobOf({ runs: [{ id: 'S-1', sys: 'SA', pts: [[0, 0], [10, 0], [10, 10]], sizes: [[12, 10], [12, 10]], zs: [10.5, 10.5], start: { k: 'cap' }, end: { k: 'cap' } }] }), { standards: STD }).pieces.find((p) => p.kind === 'elbow');
  const walls = el.lines.filter((l) => l.cls === 'duct');
  assert.equal(walls.length, 2);
  const radii = walls.map((l) => {
    const r = [];
    for (let k = 0; k + 1 < l.pts.length; k += 2) r.push(Math.hypot(l.pts[k] - piece.center[0], l.pts[k + 1] - piece.center[1]));
    return [Math.min(...r), Math.max(...r)];
  }).sort((a, b) => a[0] - b[0]);
  assert.ok(Math.abs(radii[0][0] - (piece.R - 6)) < 1e-6 && Math.abs(radii[0][1] - (piece.R - 6)) < 1e-6, `throat ${radii[0]} vs ${piece.R - 6}`);
  assert.ok(Math.abs(radii[1][0] - (piece.R + 6)) < 1e-6, `heel ${radii[1]}`);
  // its two ends across it
  assert.equal(el.lines.filter((l) => l.cls === 'thin').length, 2);
});

test('a duct passing under another is dashed where the one over it covers it; one at the same height hides nothing', () => {
  const runs = (zLow) => [
    { id: 'HI', sys: 'SA', pts: [[0, 10], [30, 10]], sizes: [[20, 12]], zs: [11.5], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'LO', sys: 'RA', pts: [[15, 0], [15, 20]], sizes: [[16, 10]], zs: [zLow], start: { k: 'cap' }, end: { k: 'cap' } },
  ];
  const cv = planCurves(planOf(jobOf({ runs: runs(9.5) })));
  // the low duct's two walls are hidden across the high one's 20" width, and its joint at 10' under it (16" across)
  assert.ok(Math.abs(sumLen(cv.hidden) - (2 * 20 + 16)) < 0.5, `hidden walls and joint ${sumLen(cv.hidden)}`);
  for (const pl of cv.hidden) for (let k = 0; k + 1 < pl.length; k += 2) assert.ok(pl[1 + k] >= 110 - 1e-6 && pl[1 + k] <= 130 + 1e-6, 'under the high duct');
  // the high duct's walls are all there, unbroken
  const high = cv.duct.filter((pl) => pl.every((v, i) => i % 2 === 0 || Math.abs(v - 110) < 1e-6 || Math.abs(v - 130) < 1e-6) && Math.abs(pl[1] - pl[3]) < 1e-6);
  assert.ok(Math.abs(sumLen(high) - 2 * 360) < 1, `the high duct's walls ${sumLen(high)}`);
  // at the same height (a clash, not a crossing): nothing hidden
  assert.equal(planCurves(planOf(jobOf({ runs: runs(11.5) }))).hidden.length, 0);
});

test('risers and drops by their section: an X for supply, one diagonal for the rest, dashed going down; nothing inside a riser going up', () => {
  const m = buildModel(normalizeJob(SAMPLE, { standards: STD }), { standards: STD });
  const items = planItems(m);
  const risers = items.filter((it) => it.vertical && it.kind === 'straight');
  assert.ok(risers.length >= 2, 'the supply and return risers');
  const sa = risers.find((it) => it.sys === 'SA'), ra = risers.find((it) => it.sys === 'RA');
  assert.equal(sa.lines.filter((l) => l.cls === 'symbol').length, 2, 'supply: X');
  assert.equal(ra.lines.filter((l) => l.cls === 'symbol' || l.cls === 'symdash').length, 1, 'return: one diagonal');
  assert.ok(sa.up && sa.feet.length === 1);
  // the riser-turn elbow under the supply riser: none of its lines inside the riser's box
  const cv = planCurves(items);
  const box = sa.feet[0];
  const xs = box.map((p) => p[0]), ys = box.map((p) => p[1]);
  const inside = (x, y) => x > Math.min(...xs) + 0.2 && x < Math.max(...xs) - 0.2 && y > Math.min(...ys) + 0.2 && y < Math.max(...ys) - 0.2;
  for (const k of ['duct', 'thin', 'hidden']) {
    for (const pl of cv[k]) {
      for (let i = 0; i + 3 < pl.length; i += 2) {
        const mx = (pl[i] + pl[i + 2]) / 2, my = (pl[i + 1] + pl[i + 3]) / 2;
        assert.ok(!inside(mx, my), `${k} line inside the riser's box at ${mx},${my}`);
      }
    }
  }
  // a drop down to a grille: its marks dashed
  const job = jobOf({
    runs: [{ id: 'R-1', sys: 'RA', pts: [[0, 0], [10, 0]], sizes: [[12, 10]], zs: [11], start: { k: 'cap' }, end: { k: 'drop', grille: 'G-1' } }],
    terminals: [{ tag: 'G-1', type: 'R', sys: 'RA', cfm: 300, xy: [10, 0] }],
    air_types: [{ type: 'R', service: 'RA', face: [24, 24], neck: [12, 10] }],
  });
  const drop = planItems(buildModel(job, { standards: STD })).find((it) => it.vertical);
  assert.ok(drop && !drop.up, 'a drop');
  assert.ok(drop.lines.some((l) => l.cls === 'symdash'), 'its diagonal dashed');
});

test('air devices by their faces (supply X and neck, return one diagonal), flex as a wave, a VAV box with its controls box', () => {
  const items = planItems(buildModel(normalizeJob(SAMPLE, { standards: STD }), { standards: STD }));
  const d = items.find((it) => it.kind === 'diffuser');
  assert.ok(d && !d.hides, 'a diffuser hides nothing');
  // face, two diagonals, the neck
  assert.equal(d.lines.filter((l) => l.cls === 'device').length, 4);
  const g = items.find((it) => it.kind === 'grille' && !it.lines.some((l) => l.pts.length > 12));
  assert.ok(g && g.lines.length === 2, 'a grille: face and one diagonal');
  const fx = items.find((it) => it.kind === 'flex');
  assert.ok(fx.lines.some((l) => l.cls === 'flex' && l.pts.length > 16), 'a wave');
  const vav = items.find((it) => it.kind === 'vav');
  assert.ok(vav.hides && vav.feet.length >= 2, 'its inlet and casing');
  assert.ok(vav.lines.some((l) => l.cls === 'thin' && l.pts.length === 10), 'its controls box');
});

test('the background is cut out under the duct and the air devices; a crop keeps what is inside it', () => {
  const items = planOf(jobOf({ runs: [{ id: 'S-1', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[24, 14]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } }] }));
  // a wall line running north across the duct at x = 60: cut out between y = -12 and 12
  const out = clearOfFeet([[60, -100, 60, 100]], items);
  assert.equal(out.length, 2);
  assert.ok(Math.abs(polyLen(out[0]) + polyLen(out[1]) - 176) < 1e-6, `${out.map(polyLen)}`);
  // a line along the duct's wall is not under it
  assert.equal(clearOfFeet([[0, 12, 120, 12]], items).length, 1);
  const free = outsideFeet(items);
  assert.equal(free(60, 0), false);
  assert.equal(free(60, 40), true);
  // a crop
  const cv = planCurves(items, { box: [0, -20, 30, 20] });
  for (const k of ['duct', 'thin', 'cap']) for (const pl of cv[k]) for (let i = 0; i < pl.length; i += 2) assert.ok(pl[i] <= 30 + 1e-9 && pl[i] >= -1e-9);
  assert.ok(cv.duct.length === 2 && Math.abs(sumLen(cv.duct) - 60) < 1e-6, 'its walls up to the crop');
});
