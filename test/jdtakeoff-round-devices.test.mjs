// Round air devices (tk1, round 136): found as rings with no X, written round in the design's air types, built round
// in AlmostCAD's TAKEOFF (a round face on a round neck fed by round duct), listed with their neck. Made-up geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { circleOfPath, circleOfCurves, findRingDevices } from '../src/jdtakeoff/engine/symbols.js';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { materialList } from '../src/takeoff/engine.js';
import { planItems } from '../src/drawings/ductplan.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
// a circle drawn as chords of one path
const chords = (cx, cy, R, p, n = 24) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * 2 * Math.PI, b = ((i + 1) / n) * 2 * Math.PI;
  return { x1: cx + R * Math.cos(a), y1: cy + R * Math.sin(a), x2: cx + R * Math.cos(b), y2: cy + R * Math.sin(b), p };
});
// a circle as four Beziers (a PDF's)
const beziers = (cx, cy, R, p) => {
  const k = 0.5523 * R;
  return [[R, 0, R, k, k, R, 0, R], [0, R, -k, R, -R, k, -R, 0], [-R, 0, -R, -k, -k, -R, 0, -R], [0, -R, k, -R, R, -k, R, 0]]
    .map(([a, b, c, d, e, f, g, h]) => ({ q: [cx + a, cy + b, cx + c, cy + d, cx + e, cy + f, cx + g, cy + h], p }));
};
const ppf = 9; // 1/8" = 1'-0"

test('a circle is read from chords or curves; an arc, a few-sided polygon and a wiggle are not circles', () => {
  const c = circleOfPath(chords(100, 200, 9, 1));
  assert.ok(Math.abs(c.R - 9) < 0.1 && Math.abs(c.cx - 100) < 0.1 && Math.abs(c.cy - 200) < 0.1);
  const b = circleOfCurves(beziers(50, 60, 12, 2));
  assert.ok(Math.abs(b.R - 12) < 0.3 && Math.abs(b.cx - 50) < 0.1);
  assert.equal(circleOfPath(chords(0, 0, 9, 1).slice(0, 12)), null, 'half a circle is an arc');
  assert.equal(circleOfPath(chords(0, 0, 9, 1, 8).concat(chords(0, 0, 9, 1, 8))), null, 'an octagon is no ring');
});

test('a face ring with its neck ring inside it is a round device where the schedule says round; a lone ring is not', () => {
  const face = (12 / 12) * ppf * 2.25, neck = (6 / 12) * ppf; // 27" face, 12" neck at 9 pt per foot: 20 pt across
  const faceDia = (27 / 12) * ppf, neckDia = (12 / 12) * ppf;
  const segs = [...chords(300, 300, faceDia / 2, 1), ...chords(300, 300, neckDia / 2, 2)];
  const found = findRingDevices(segs, { necks: [], faces: [faceDia] });
  assert.equal(found.length, 1);
  assert.ok(found[0].round && Math.abs(found[0].w - faceDia) < 0.5, 'the face ring is the device');
  assert.ok(Math.abs(found[0].neckPt - neckDia) < 0.5, 'its inner ring is its neck');
  assert.equal(findRingDevices(chords(300, 300, faceDia / 2, 1), { necks: [], faces: [faceDia] }).length, 0, 'one ring is a duct or a riser');
  // no round face on the schedule, a round neck: a ring 1.35 to 3.2 times the neck with the neck ring in it
  assert.equal(findRingDevices(segs, { necks: [neckDia], faces: [] }).length, 1);
  assert.equal(findRingDevices(segs, { necks: [neckDia * 2], faces: [] }).length, 0, 'no ring of that neck\'s size inside');
  assert.equal(findRingDevices(segs, { necks: [], faces: [] }).length, 0, 'nothing round on the schedule: nothing looked for');
  // drawn as Beziers
  const cur = [...beziers(300, 300, faceDia / 2, 5), ...beziers(300, 300, neckDia / 2, 6)];
  assert.equal(findRingDevices([], { necks: [], faces: [faceDia] }, { curves: cur }).length, 1);
  assert.equal(findRingDevices([], { necks: [], faces: [faceDia] }, { curves: beziers(300, 300, 90, 7).concat(beziers(300, 300, 40, 8)) }).length, 0, 'a ring far bigger than any device');
  void face; void neck;
});

const J = (faceIn) => normalizeJob({
  job: 'Round', z: { ceil: 9, joist: 13 },
  air_types: { A: { service: 'SUPPLY', type: 'diffuser', face_in: faceIn, neck_in: '12"Ø', model: 'TMRA' } },
  terminals: [{ tag: 'A-1', type: 'A', sys: 'SA', xy: [20, 10], cfm: 500 }],
  runs: [{ id: 'SA-1', sys: 'SA', pts: [[5, 10], [18, 10]], sizes: [[14, 10]], start: { k: 'open' }, end: { k: 'cap' } }],
}, { standards: STD });
const part = (j) => buildModel(solveHeights(j, { standards: STD }).job, { standards: STD }).parts.find((p) => p.tag === 'A-1');

test('TAKEOFF: a face written round is a round device, saved and read back round, listed with its neck', () => {
  const j = J('27"Ø');
  assert.equal(j.types.A.face.shape, 'round');
  assert.equal(part(j).face.shape, 'round');
  const back = normalizeJob(jobToDesign(j), { standards: STD });
  assert.equal(back.types.A.face.shape, 'round', 'a round face survives the file (it was written 27, read as nothing)');
  const s = solveHeights(j, { standards: STD }).job;
  const list = materialList(s, buildModel(s, { standards: STD }));
  const line = JSON.stringify(list);
  assert.ok(/27Ø/.test(line) && /12Ø neck/.test(line), 'the list line says round and its neck');
  assert.equal(J('24 x 24')  && part(J('24 x 24')).face.shape, 'rect', 'a square face stays square');
});

test('the shop drawing\'s plan draws a round face as a ring with its neck ring inside, a square one as a square', () => {
  const shape = (faceIn) => {
    const j = J(faceIn);
    const items = planItems(buildModel(solveHeights(j, { standards: STD }).job, { standards: STD }));
    const it = items.find((x) => x.kind === 'diffuser');
    assert.ok(it, 'a diffuser is drawn');
    const pts = it.lines.flatMap((l) => { const o = []; for (let k = 0; k + 1 < l.pts.length; k += 2) o.push([l.pts[k], l.pts[k + 1]]); return o; });
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const far = Math.max(...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cy)));
    const wide = Math.max(...pts.map((p) => Math.abs(p[0] - cx)));
    return { far, wide };
  };
  const round = shape('27"Ø'), square = shape('24 x 24');
  assert.ok(round.far <= round.wide * 1.02, 'nothing of a round one reaches past its radius');
  assert.ok(square.far > square.wide * 1.3, 'a square one\'s corners reach past its half width');
});
