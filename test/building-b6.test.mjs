// 0.106.0, part B6: the architect's sheet under a level's plan. A sheet per level kept in the design file (and its page carried by
// usedAssets), the sheet's record for a page just opened, Line Up's numbers (the shared picker and calibration), what the Wall tool
// snaps to on the sheet, and the sheet in the BUILDING picture. Pure Node; made-up data only (the page's side is e2e/flow111.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Doc, emptyDocData } from '../src/doc/document.js';
import { createLive, newBuilding, loadEngine, LivePlan } from '../src/building/index.js';
import * as D from '../src/building/drawtools.js';
import * as S from '../src/building/sheetunder.js';
import { wallSnap, sheetPoint, SHEET_WORD } from '../src/building/sheetsnap.js';
import { snapIndex } from '../src/sheet/snap.js';
import { calOf, toPlan, toPt } from '../src/sheet/calib.js';
import { LineUpPicker } from '../src/sheet/under.js';
import { pictureScene, rasterize } from '../src/building/picture.js';

const B = await loadEngine();
const PG = { x0: 0, y0: 0, w: 1224, h: 792 };
const near = (a, b, eps, msg) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= eps, `${msg || ''} ${a} vs ${b}`);

test('the record for a page just opened: centred under the plan, 60 % to start, the placement kept for a same-size page', () => {
  const r = S.sheetRecord({ asset: 'a1', file: 'set.pdf', page: 2, count: 3, pg: PG, ptPerFt: 8.55, mid: [120, 96] });
  assert.equal(r.name, 'set p2');
  assert.equal(r.opacity, S.SHEET_OPACITY);
  assert.equal(S.SHEET_OPACITY, 0.6);
  assert.deepEqual(r.pageBox, [0, 0, 1224, 792]);
  near(toPt(calOf(r), [120, 96]), [612, 396], 1e-6, 'the page centre sits at the plan middle');
  assert.equal(S.sheetRecord({ asset: 'a', file: 'one.pdf', page: 1, count: 1, pg: PG, ptPerFt: 9 }).name, 'one');
  // lined up and faded, then another page of the same set: the placement and the fade stay
  const old = { ...r, originPt: [30, 40], ptPerFt: 10, rotationDeg: 90, opacity: 0.3 };
  const same = S.sheetRecord({ asset: 'a2', file: 'set.pdf', page: 3, count: 3, pg: PG, ptPerFt: 8.55, old });
  assert.deepEqual(same.originPt, [30, 40]);
  assert.equal(same.ptPerFt, 10); assert.equal(same.rotationDeg, 90); assert.equal(same.opacity, 0.3);
  // a page of another size starts again from the scale picked
  const other = S.sheetRecord({ asset: 'a3', file: 'set.pdf', page: 1, count: 3, pg: { x0: 0, y0: 0, w: 612, h: 792 }, ptPerFt: 6, old });
  assert.equal(other.ptPerFt, 6); assert.equal(other.rotationDeg, 0); assert.equal(other.opacity, 0.3);
});

test('a sheet for each level is kept in the file, with its page; a level that is gone loses its sheet', () => {
  const doc = new Doc(emptyDocData('b'));
  doc.assets.set('pgA', 'JVBERi0xA'); doc.assets.set('pgB', 'JVBERi0xB'); doc.assets.set('other', 'zzz');
  const rec = (asset, o = {}) => S.sheetRecord({ asset, file: `${asset}.pdf`, page: 1, count: 1, pg: PG, ptPerFt: 9, ...o });
  doc.data.building = { name: 'B', levels: [{ id: 'L1' }, { id: 'L2' }, { id: 'L3' }], sheets: { L1: rec('pgA'), L3: rec('pgB') } };
  assert.deepEqual(Object.keys(doc.usedAssets()).sort(), ['pgA', 'pgB'], 'both pages travel, nothing else');
  const back = Doc.parse(doc.serialize());
  assert.deepEqual(Object.keys(back.data.building.sheets).sort(), ['L1', 'L3']);
  assert.equal(back.data.building.sheets.L1.asset, 'pgA');
  assert.equal(back.data.building.sheets.L2, undefined, 'Level 2 has none');
  assert.equal(back.assets.get('pgB'), 'JVBERi0xB');
  // Read Again / levels removed: only the levels still there keep theirs
  const kept = S.sheetsKept(back.data.building.sheets, { levels: [{ id: 'L1' }, { id: 'L2' }] });
  assert.deepEqual(Object.keys(kept), ['L1']);
  assert.equal(S.sheetsKept(back.data.building.sheets, { levels: [{ id: 'L9' }] }), undefined);
  assert.equal(S.sheetsKept(undefined, { levels: [] }), undefined);
  // a sheet taken off: its page is no longer carried
  delete back.data.building.sheets.L3;
  assert.deepEqual(Object.keys(back.usedAssets()), ['pgA']);
});

test('Line Up: two clicks on the sheet and two on the plan fix the scale, the turn and the origin', () => {
  const was = calOf(S.sheetRecord({ asset: 'a', file: 'f.pdf', page: 1, count: 1, pg: PG, ptPerFt: 9 }));
  const u = new LineUpPicker('sheet', { hints: ['a', 'b', 'c', 'd'] });
  assert.equal(u.hint(), 'a');
  // two page points, 300 pt apart across, that belong 25 ft (300 in) apart on the plan, level
  // (a click on the sheet is a point in plan inches under the sheet as it lies now)
  const A = [200, 300], Bp = [500, 300], a = [0, 0], b = [300, 0];
  const pA = toPlan(was, A), pB = toPlan(was, Bp);
  u.add(pA); assert.equal(u.onPlan, true); assert.equal(u.hint(), 'b');
  u.add(a); u.add(pB); assert.equal(u.full, false); assert.equal(u.add(b), true);
  const cal = u.cal(was);
  assert.ok(Math.abs(cal.ptPerFt - 12) < 1e-9, `${cal.ptPerFt} pt per foot (300 pt over 300 in)`);
  assert.ok(Math.abs(cal.rotationDeg) < 1e-9);
  near(toPt(cal, a), A, 1e-6, 'plan point 1 is page point 1'); near(toPt(cal, b), Bp, 1e-6, 'plan point 2 is page point 2');
  near(toPlan(cal, A), a, 1e-6); near(toPlan(cal, Bp), b, 1e-6);
  // turned a quarter: the same page points belong straight up the plan
  const t = new LineUpPicker('sheet');
  for (const p of [pA, [0, 0], pB, [0, 300]]) t.add(p);
  const c2 = t.cal(was);
  assert.ok(Math.abs(Math.abs(c2.rotationDeg) - 90) < 1e-6, `${c2.rotationDeg} degrees`);
  near(toPlan(c2, A), [0, 0], 1e-6); near(toPlan(c2, Bp), [0, 300], 1e-6);
  // two picks on one spot: nothing to line up
  const z = new LineUpPicker('sheet');
  for (const p of [pA, a, pA, b]) z.add(p);
  assert.equal(z.cal(was), null);
});

// an architect's walls: two parallel lines 6 in apart, an L (one along the bottom, one up the left side)
const WALLS = [
  [0, 0, 240, 0], [0, 6, 240, 6],          // wall A, middle line y = 3
  [0, 0, 0, 180], [6, 6, 6, 180],          // wall B, middle line x = 3
  [100, 60, 160, 60],                      // a lone drawn line
];
test('the Wall tool snap on the sheet: a wall\'s middle, its end, the corner of two walls, a line', () => {
  assert.equal(SHEET_WORD, 'on the sheet\'s line');
  const ix = snapIndex(WALLS);
  const mid = wallSnap(ix, [120, 5], 6);
  assert.ok(mid, 'inside wall A'); assert.ok(Math.abs(mid.p[1] - 3) < 1e-6, `the middle of the two lines: ${mid.p}`);
  assert.ok(mid.edges.length >= 1, 'with its lines for the green marks');
  const end = wallSnap(ix, [238, 4], 6);
  near(end.p, [240, 3], 1e-6, 'the end of the middle line');
  const corner = wallSnap(ix, [5, 5], 6);
  near(corner.p, [3, 3], 1.5, 'the corner where the two middle lines meet');
  const line = wallSnap(ix, [130, 62], 4);
  assert.ok(line && Math.abs(line.p[1] - 60) < 1e-6, 'a drawn line where no wall is');
  assert.equal(wallSnap(ix, [400, 400], 6), null, 'nothing near: no snap');
  assert.equal(wallSnap(null, [0, 0], 6), null);
  // Line Up's picks: a line's end first, else the nearest point of a line
  near(sheetPoint(ix, [2, 2], 5).p, [0, 0], 1e-9, 'a line end');
  const on = sheetPoint(ix, [130, 61], 5);
  assert.ok(Math.abs(on.p[1] - 60) < 1e-9 && Math.abs(on.p[0] - 130) < 1e-9);
  assert.equal(sheetPoint(ix, [300, 300], 5), null);
});

test('the commands exist and refuse in words without a sheet', () => {
  for (const f of ['openSheet', 'lineUp', 'toggleSheet', 'removeSheet', 'sheetSettings']) assert.equal(typeof S[f], 'function', f);
  assert.match(S.NEED_SHEET, /Open Sheet/);
  assert.equal(S.SHEET_BELOW_CUT_IN > 0.2, true, 'the sheet lies under the poche (0.2 in under the cut)');
});

test('the BUILDING picture draws the shown sheet under the plan, and nothing without one', async () => {
  const b = await newBuilding({ engine: B });
  const live = await createLive({ building: b, engine: B });
  const lv = live.building().levels[0].id;
  const r = await live.run(...(({ cmd, label }) => [cmd, label])(D.wallCmd([[0, 0], [240, 0], [240, 192], [0, 192]], { closed: true, O: [0, 0] }, D.planCtx(live, lv, {}))));
  assert.ok(r.ok, r.message);
  const lp = new LivePlan(live);
  const plain = pictureScene(live, lp, { view: 'plan', width: 640, height: 480 });
  assert.ok(!plain.prims.some((p) => p.k === 'image'));
  const canvas = { width: 100, height: 50 };
  const sheet = { canvas, corners: [[-60, -40], [300, -40], [300, 230], [-60, 230]], opacity: 0.6 };
  const withSheet = pictureScene(live, lp, { view: 'plan', width: 640, height: 480, sheet });
  assert.equal(withSheet.prims[0].k, 'image', 'drawn first, under everything');
  assert.equal(withSheet.prims[0].alpha, 0.6);
  assert.equal(withSheet.prims.filter((p) => p.k === 'image').length, 1);
  const q = withSheet.prims[0].pts;
  assert.ok(q[0][1] > q[3][1], 'the page\'s bottom edge is lower on the picture than its top');
  assert.ok(rasterize(withSheet).ink > rasterize(plain).ink, 'the page\'s extent is in the pixels');
  const three = pictureScene(live, lp, { view: '3d', width: 640, height: 480, sheet });
  assert.ok(!three.prims.some((p) => p.k === 'image'), 'only the plan has it');
});
