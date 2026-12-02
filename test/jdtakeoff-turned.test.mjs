// Turned sheets (engine 1.7): most drawing sets plot a landscape sheet on a portrait page and turn it with the page's
// /Rotate. The engine reads every page as it is SHOWN (pageread.js shownFrame), so a turned set reads exactly as the
// upright one - the sheet index, the schedules, the plan's devices and duct runs, at the same points - and the takeoff
// says how the sheet goes under it in TAKEOFF (exports.js sheetPlacement: the PDF page's own points, turned back).
// Fixtures: sample-set.pdf (tools/jdtakeoff-fixtures.py) and its turned copies (tools/jdtakeoff-turned-fixtures.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { shownFrame, invertMatrix, toUserPt } from '../src/jdtakeoff/engine/pageread.js';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff, sheetPlacement, viewOnPage } from '../src/jdtakeoff/engine/exports.js';
import { calOf, toPt } from '../src/sheet/calib.js';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';

const FIX = (f) => new URL(`./fixtures/jdtakeoff/${f}`, import.meta.url);
const READ = new Map();
const read = (f) => {
  if (!READ.has(f)) READ.set(f, readSet(new Uint8Array(fs.readFileSync(FIX(f))), { pdfjs }));
  return READ.get(f);
};
const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

test('shownFrame: a page turned by /Rotate, read as shown (y up, from the shown bottom left), and back', () => {
  const view = [10, 20, 622, 812]; // a portrait page whose box does not start at 0, 0
  for (const rot of [0, 90, 180, 270, 450, -90]) {
    const f = shownFrame(view, rot);
    const r = ((rot % 360) + 360) % 360;
    // the shown sheet: landscape when turned a quarter
    if (r === 90 || r === 270) assert.deepEqual(f.view, [0, 0, 792, 612]);
    else if (r === 180) assert.deepEqual(f.view, [0, 0, 612, 792]);
    else assert.deepEqual(f.view, view);
    // every corner of the page lands on a corner of the shown sheet, and comes back
    for (const p of [[10, 20], [622, 20], [622, 812], [10, 812], [300, 400]]) {
      const s = apply(f.m, p);
      assert.ok(s[0] >= f.view[0] - 1e-9 && s[0] <= f.view[2] + 1e-9 && s[1] >= f.view[1] - 1e-9 && s[1] <= f.view[3] + 1e-9, `${rot}: ${p} -> ${s}`);
      const u = toUserPt({ shown: f.m }, s[0], s[1]);
      assert.ok(near(u[0], p[0]) && near(u[1], p[1]), `${rot}: back to ${p}, got ${u}`);
    }
  }
  // /Rotate 90 turns the page clockwise: its top edge is the shown sheet's right edge, its left edge the top
  const f = shownFrame([0, 0, 612, 792], 90);
  assert.deepEqual(apply(f.m, [0, 792]), [792, 612], 'the top left corner shows at the top right');
  assert.deepEqual(apply(f.m, [0, 0]), [0, 612], 'the bottom left corner shows at the top left');
  assert.deepEqual(invertMatrix([2, 0, 0, 4, 6, 8]), [0.5, 0, 0, 0.25, -3, -2]);
});

for (const [file, rot] of [['sample-set-r90.pdf', 90], ['sample-set-r270.pdf', 270]]) {
  test(`a turned set (${rot}) reads as the upright one: sheets, schedules, the plan's devices and duct runs at the same points`, async () => {
    const A = await read('sample-set.pdf');
    const B = await read(file);
    assert.equal(B.sheets.length, A.sheets.length);
    for (let i = 0; i < A.sheets.length; i++) {
      const a = A.sheets[i], b = B.sheets[i];
      assert.equal(b.number, a.number);
      assert.equal(b.title, a.title);
      assert.equal(b.kind, a.kind);
      assert.deepEqual(b.views.map((v) => [v.title, v.scale]), a.views.map((v) => [v.title, v.scale]));
      assert.equal(b.frame.rotate, rot);
      assert.equal(a.frame.rotate, 0);
    }
    assert.deepEqual(B.schedules.map((s) => [s.kind, s.rows.length]), A.schedules.map((s) => [s.kind, s.rows.length]));
    assert.deepEqual(B.schedules.flatMap((s) => s.rows.map((r) => r.tag)), A.schedules.flatMap((s) => s.rows.map((r) => r.tag)));
    assert.equal(B.plans.length, A.plans.length);
    assert.ok(A.plans.length >= 1);
    for (let i = 0; i < A.plans.length; i++) {
      const a = A.plans[i], b = B.plans[i];
      assert.deepEqual(b.region.map((v) => +v.toFixed(3)), a.region.map((v) => +v.toFixed(3)));
      assert.equal(b.devices.length, a.devices.length);
      assert.equal(b.rooms.length, a.rooms.length);
      assert.equal(b.runs.length, a.runs.length);
      const da = designTakeoff(A, a), db = designTakeoff(B, b);
      assert.deepEqual(db.runs.map((r) => [r.id, r.size, r.sys]), da.runs.map((r) => [r.id, r.size, r.sys]));
      for (let k = 0; k < da.runs.length; k++) {
        assert.equal(db.runs[k].pts.length, da.runs[k].pts.length);
        for (let j = 0; j < da.runs[k].pts.length; j++) assert.ok(near(db.runs[k].pts[j][0], da.runs[k].pts[j][0], 1e-3) && near(db.runs[k].pts[j][1], da.runs[k].pts[j][1], 1e-3));
      }
      assert.deepEqual(db.terminals.map((t) => [t.tag, t.type, t.cfm]), da.terminals.map((t) => [t.tag, t.type, t.cfm]));
    }
  });

  test(`a turned set (${rot}): the sheet goes under TAKEOFF the right way round`, async () => {
    const A = await read('sample-set.pdf');
    const B = await read(file);
    const da = designTakeoff(A, A.plans[0]), db = designTakeoff(B, B.plans[0]);
    assert.equal(da.sheet.rotation_deg, undefined, 'an upright sheet: no turn written');
    assert.equal(db.sheet.rotation_deg, rot, `the plan's x axis on the PDF page: ${rot} degrees counter-clockwise`);
    // a plan point, put on the page by TAKEOFF's own placement (calib.js), is where the turned PDF has it: the
    // upright page's point under the content transform the turned copy was written with
    const H = A.sheets[0].h, W = A.sheets[0].w; // the upright page: 2448 x 1584
    const content = rot === 90 ? [0, 1, -1, 0, H, 0] : [0, -1, 1, 0, 0, W];
    const ja = normalizeJob(da), jb = normalizeJob(db);
    const ca = calOf(ja.sheet), cb = calOf(jb.sheet);
    for (const r of ja.runs.slice(0, 5)) {
      for (const p of r.pts) {
        const up = toPt(ca, p); // the upright PDF's point
        const want = apply(content, up); // the same point in the turned PDF's own points
        const got = toPt(cb, p);
        assert.ok(near(got[0], want[0], 1e-3) && near(got[1], want[1], 1e-3), `${p} -> ${got} (want ${want})`);
      }
    }
  });
}

test('sheetPlacement: an upright plan keeps its origin; a turned one writes it in the PDF page\'s own points', () => {
  assert.deepEqual(sheetPlacement({ frame: { shown: [1, 0, 0, 1, 0, 0] } }, 100, 50), { origin_pt: [100, 50] });
  assert.deepEqual(sheetPlacement({}, 100, 50), { origin_pt: [100, 50] }, 'a plan from before 1.7 (no frame)');
  const f90 = shownFrame([0, 0, 1584, 2448], 90);
  // shown (100, 50) on a page turned 90: user x = x1 - Y, y = X + y0
  assert.deepEqual(sheetPlacement({ frame: { shown: f90.m } }, 100, 50), { origin_pt: [1534, 100], rotation_deg: 90 });
  const f270 = shownFrame([0, 0, 1584, 2448], 270);
  assert.deepEqual(sheetPlacement({ frame: { shown: f270.m } }, 100, 50), { origin_pt: [50, 2348], rotation_deg: 270 });
});

test('the plan view\'s region on the page (round 7: the sheet is drawn over all of it), in the page\'s own points', () => {
  assert.deepEqual(viewOnPage({ region: [10, 20, 300, 400], frame: { shown: [1, 0, 0, 1, 0, 0] } }), [10, 20, 300, 400]);
  assert.equal(viewOnPage({}), null, 'no region read');
  // turned 90: user x = x1 - Y, y = X + y0 (as the origin above)
  const f90 = shownFrame([0, 0, 1584, 2448], 90);
  assert.deepEqual(viewOnPage({ region: [100, 50, 300, 400], frame: { shown: f90.m } }), [1184, 100, 1534, 300]);
  // kept by a takeoff and written out again
  const j = normalizeJob({ job: 'v', sheet: { name: 'M-1', page: 4, scale: '1/8" = 1\'-0"', origin_pt: [1, 2], view_pt: [1184, 100, 1534, 300] }, runs: [{ id: 'SA-1', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: ['12x8'], start: { k: 'cap' }, end: { k: 'cap' } }] });
  assert.deepEqual(j.sheet.viewPt, [1184, 100, 1534, 300]);
  assert.deepEqual(jobToDesign(j).sheet.view_pt, [1184, 100, 1534, 300]);
});
