// The sheet under a plan, shared by TAKEOFF and BUILDING (src/sheet/): the placement flow, the underlay's elevation and
// opacity, the load answers. (The PDF drawing itself is the takeoff-sheet and flow24-26 flows' job.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SheetUnder, LineUpPicker, confirmLineUp, sheetSig, SNAP_COLOR } from '../src/sheet/under.js';
import { SheetUnderlay } from '../src/sheet/underlay.js';
import { calOf } from '../src/sheet/calib.js';

const vpStub = () => ({ groups: { takeoff: new THREE.Group() }, dirty: 0, markSceneDirty() { this.dirty++; }, requestRender() {}, raycaster: (x, y) => ({ ray: new THREE.Ray(new THREE.Vector3(x, y, 500), new THREE.Vector3(0, 0, -1)) }) });
const appStub = (assets = {}) => ({ vp: vpStub(), doc: { asset: (k) => assets[k] } });

test('SNAP_COLOR is the orange TAKEOFF snaps in (not the plumb cue\'s green)', () => assert.equal(SNAP_COLOR, 0xf08a24));

test('LineUpPicker: four picks, the hints in order, the placement that puts the points where they belong', () => {
  const p = new LineUpPicker();
  assert.match(p.hint(), /^Click a point on the sheet/);
  assert.equal(p.onPlan, false);
  assert.equal(p.add([0, 0]), false);
  assert.equal(p.onPlan, true);
  assert.match(p.hint(), /^Click where that point belongs on the takeoff/);
  p.add([0, 0]); p.add([12, 0]);
  assert.match(p.hint(), /^Click where the second point belongs/);
  assert.equal(p.add([24, 0]), true);
  // the sheet's 12" apart points belong 24" apart: the sheet's scale doubles (points per foot)
  const was = { originPt: [0, 0], ptPerFt: 9, rotationDeg: 0 };
  const cal = p.cal(was);
  assert.ok(Math.abs(cal.ptPerFt - 4.5) < 1e-9);
  assert.equal(cal.rotationDeg, 0);
});

test('LineUpPicker: two points on one spot make no placement; the background sheet has its own words', () => {
  const p = new LineUpPicker('back');
  assert.match(p.hint(), /background sheet/);
  p.add([5, 5]); p.add([5, 5]); p.add([5, 5]); p.add([5, 5]);
  assert.equal(p.cal({ originPt: [0, 0], ptPerFt: 9, rotationDeg: 0 }), null);
});

test('confirmLineUp: a small move goes on without asking; the background sheet asks only about a turn', async () => {
  const was = { originPt: [0, 0], ptPerFt: 9, rotationDeg: 0 };
  assert.equal(await confirmLineUp(was, { originPt: [3, 3], ptPerFt: 9.2, rotationDeg: 2 }), true);
  assert.equal(await confirmLineUp(was, { originPt: [3, 3], ptPerFt: 30, rotationDeg: 2 }, { back: true }), true);
});

test('SheetUnderlay: TAKEOFF\'s defaults (z = 0, in its group, the main sheet whole, the overlay seen through) and a second owner\'s', () => {
  const vp = vpStub();
  const a = new SheetUnderlay(vp);
  assert.equal(a.group.name, 'takeoff-sheet');
  assert.equal(a.group.position.z, 0);
  assert.equal(a.opacity, 1);
  assert.equal(vp.groups.takeoff.children.includes(a.group), true);
  assert.equal(new SheetUnderlay(vp, { overlay: true }).opacity, 0.6);
  const mine = new THREE.Group();
  const b = new SheetUnderlay(vp, { parent: mine, name: 'building-sheet', elevation: 120, opacity: 0.4 });
  assert.equal(mine.children[0], b.group);
  assert.equal(b.group.position.z, 120);
  assert.equal(b.opacity, 0.4);
});

test('SheetUnderlay.planAt finds the pointer on the sheet\'s plane at its elevation', () => {
  const vp = vpStub();
  const b = new SheetUnderlay(vp, { elevation: 120 });
  assert.deepEqual(b.planAt(30, 40), [30, 40]);
  b.setElevation(0);
  assert.deepEqual(b.planAt(5, 6), [5, 6]);
  assert.equal(b.group.position.z, 0);
});

test('SheetUnderlay.setOpacity: kept, clamped, and on the mesh drawn', () => {
  const vp = vpStub();
  const u = new SheetUnderlay(vp);
  u.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  u.setOpacity(0.25);
  assert.equal(u.mesh.material.opacity, 0.25);
  assert.equal(u.mesh.material.transparent, true);
  assert.equal(u.mesh.material.depthWrite, false);
  u.setOpacity(2);
  assert.equal(u.opacity, 1);
  assert.equal(u.mesh.material.transparent, false);
  assert.equal(u.mesh.material.depthWrite, true);
});

test('SheetUnder.load answers none / nodata without drawing, and the signature is the asset and the placement', async () => {
  const app = appStub({ a1: 'text' });
  const u = new SheetUnder(app);
  assert.equal(await u.load(null), 'none');
  assert.equal(await u.load({ asset: 'gone', originPt: [0, 0], ptPerFt: 9, rotationDeg: 0 }), 'nodata');
  assert.equal(u.drawn, false);
  const rec = { asset: 'a1', originPt: [1, 2], ptPerFt: 9, rotationDeg: 0 };
  assert.equal(sheetSig(rec), sheetSig({ ...rec, name: 'other name', pageBox: [0, 0, 1, 1] }));
  assert.notEqual(sheetSig(rec), sheetSig({ ...rec, rotationDeg: 3 }));
  assert.deepEqual(calOf(rec), { originPt: [1, 2], ptPerFt: 9, rotationDeg: 0 });
});

test('SheetUnder.snapIndex waits for the PDF bytes and answers null before the lines are read', () => {
  const u = new SheetUnder(appStub());
  assert.equal(u.snapIndex({ asset: 'a1', originPt: [0, 0], ptPerFt: 9, rotationDeg: 0 }), null);
  assert.equal(u.snapIndex(null), null);
});

test('SheetUnder.dispose takes the sheet out of its parent', () => {
  const app = appStub(), parent = new THREE.Group();
  const u = new SheetUnder(app, { parent, name: 'level-sheet' });
  assert.equal(parent.children.length, 1);
  u.dispose();
  assert.equal(parent.children.length, 0);
});
