// Joints (#87) outside the kernel: the line a joint's motion moves about (the drag of a jointed part), a joint's
// motions as rows of the Sliders panel (machineAxes), the parameter names a joint's motions get, and the components a
// joint carries (Component Drag, a jointed part's drag).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/doc/document.js';
import { machineAxes } from '../src/motion/values.js';
import { dofLine, jointDofs } from '../src/kernel/joints.js';
import { ridingComps, jointHolding } from '../src/motion/riding.js';

// the command module needs the app (a browser): its pure helper is read from it alone
const { dofParamName, JOINT_BASE } = await import('../src/commands/joint.js').catch(() => ({}));

const near = (a, b, tol = 1e-9) => a.every((x, i) => Math.abs(x - b[i]) < tol);
const J = { o: [1, 2, 3], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

test('a motion\'s line: a turn about its axis, a slide along it, through the joint origin moved by the slides', () => {
  const rev = jointDofs('revolute', { rotate: 'Z' });
  let l = dofLine(J, rev, [90], 0);
  assert.ok(near(l.o, [1, 2, 3]) && near(l.d, [0, 0, 1]), JSON.stringify(l));
  const cyl = jointDofs('cylindrical', { axis: 'X' });
  l = dofLine(J, cyl, [30, 4], 0);
  assert.ok(near(l.o, [5, 2, 3]) && near(l.d, [1, 0, 0]), 'the rotation of a cylindrical joint turns about its slid axis');
  l = dofLine(J, cyl, [30, 4], 1);
  assert.ok(near(l.d, [1, 0, 0]), 'and slides along it');
  const pin = jointDofs('pinslot', { rotate: 'Z', slide: 'X' });
  l = dofLine(J, pin, [45, 2], 0);
  assert.ok(near(l.o, [3, 2, 3]) && near(l.d, [0, 0, 1]), 'a pin-slot turns about the pin where it slid to');
  assert.equal(dofLine(J, rev, [0], 3), null, 'no such motion');
});

test('a ball\'s pitch axis is turned by its yaw, its roll by both (yaw outermost)', () => {
  const ball = jointDofs('ball', { pitch: 'X', yaw: 'Z' });
  assert.deepEqual(ball.map((d) => d.key), ['pitch', 'yaw', 'roll']);
  // yaw 90 about Z turns the pitch axis X onto Y
  let l = dofLine(J, ball, [0, 90, 0], 0);
  assert.ok(near(l.d, [0, 1, 0]), JSON.stringify(l.d));
  // the yaw axis is the frame's own (outermost)
  l = dofLine(J, ball, [30, 90, 0], 1);
  assert.ok(near(l.d, [0, 0, 1]));
  // roll (Y) after yaw 90 about Z and pitch 90 about the turned X: Y -> (pitch about X) Z -> (yaw about Z) Z
  l = dofLine(J, ball, [90, 90, 0], 2);
  assert.ok(near(l.d, [0, 0, 1], 1e-9), JSON.stringify(l.d));
  // pitch alone: Y turned 90 about X is Z
  l = dofLine(J, ball, [90, 0, 0], 2);
  assert.ok(near(l.d, [0, 0, 1], 1e-9), JSON.stringify(l.d));
});

test('a joint\'s motions get parameters named after the joint', () => {
  const rev = jointDofs('revolute', {})[0];
  assert.equal(dofParamName('Rev1', rev, false), 'Rev1');
  const [r, s] = jointDofs('cylindrical', {});
  assert.equal(dofParamName('Cylindrical1', r, true), 'Cylindrical1_Rotation');
  assert.equal(dofParamName('Cylindrical1', s, true), 'Cylindrical1_Slide');
  const pl = jointDofs('planar', { normal: 'Z' });
  assert.deepEqual(pl.map((d) => dofParamName('Planar1', d, true)), ['Planar1_SlideX', 'Planar1_SlideY', 'Planar1_Rotation']);
  assert.equal(dofParamName('Hinge (left)', rev, false), 'Hingeleft', 'what a parameter name cannot hold is left out');
  assert.equal(dofParamName('1st', rev, false), 'J1st', 'a name starts with a letter');
  assert.equal(JOINT_BASE.revolute, 'Rev');
  assert.equal(JOINT_BASE.pinslot, 'PinSlot');
});

/** A design with two components and a cylindrical joint (rotation limited, slide free) after a machine axis. */
function jointDoc() {
  const doc = new Doc();
  doc.addFeature({ id: 'e1', type: 'extrude', name: 'Extrude1', d1Param: doc.newParam('2 in', 'length', 'e1') });
  const m = doc.addFeature({ id: 'm1', type: 'maxis', name: 'X Axis', letter: 'X', kind: 'linear', bodies: ['e1'] });
  doc.data.params.X = { expr: '5 in', kind: 'length', owner: 'm1', comment: '', user: false };
  m.posParam = 'X';
  m.homeParam = doc.newParam('1 in', 'length', 'm1');
  const j = doc.addFeature({ id: 'j1', type: 'joint', name: 'Cylindrical1', comp1: 'c1', comp2: 'c2', motion: 'cylindrical', choices: { axis: 'Z' } });
  doc.data.params.Cylindrical1_Rotation = { expr: '30 deg', kind: 'angle', owner: 'j1', comment: '', user: false };
  doc.data.params.Cylindrical1_Slide = { expr: '2 in', kind: 'length', owner: 'j1', comment: '', user: false };
  j.dofs = [
    { key: 'rotate', kind: 'rotary', label: 'Rotation', param: 'Cylindrical1_Rotation', minParam: doc.newParam('-90 deg', 'angle', 'j1'), maxParam: doc.newParam('90 deg', 'angle', 'j1'), homeParam: doc.newParam('0 deg', 'angle', 'j1') },
    { key: 'slide', kind: 'linear', label: 'Slide', param: 'Cylindrical1_Slide', homeParam: doc.newParam('0 in', 'length', 'j1') },
  ];
  return doc;
}

test('a joint\'s motions are rows beside the machine axes, one id each, with their limits and rest', () => {
  const doc = jointDoc();
  const axes = machineAxes(doc);
  assert.deepEqual(axes.map((a) => a.letter), ['X', 'Cylindrical1_Rotation', 'Cylindrical1_Slide']);
  assert.equal(new Set(axes.map((a) => a.id)).size, 3, 'each motion its own id');
  const [x, r, s] = axes;
  assert.equal(x.joint, false);
  assert.equal(x.homeParam, doc.feature('m1').homeParam);
  assert.equal(x.home, 1);
  assert.equal(r.joint, true);
  assert.equal(r.kind, 'rotary');
  assert.equal(r.pos, 30);
  assert.equal(r.min, -90);
  assert.equal(r.max, 90);
  assert.equal(r.home, 0);
  assert.equal(r.dof, 0);
  assert.equal(r.comp, 'c1');
  assert.equal(r.label, 'Rotation');
  assert.equal(r.feature.id, 'j1');
  assert.equal(s.kind, 'linear');
  assert.equal(s.pos, 2);
  assert.ok(Number.isNaN(s.min) && Number.isNaN(s.max), 'no limits on the slide');
  assert.equal(s.dof, 1);
  // a motion written from other parameters follows them
  doc.data.params.Cylindrical1_Slide.expr = 'X / 2';
  assert.equal(machineAxes(doc)[2].driven, true);
  // rolled back or suppressed: not computed
  doc.setMarker(2);
  assert.equal(machineAxes(doc)[1].active, false);
  doc.setMarker(3);
  doc.feature('j1').suppressed = true;
  assert.equal(machineAxes(doc)[1].active, false);
});

test('a joint whose motion parameter is gone has no row for it; a rigid joint has none', () => {
  const doc = jointDoc();
  delete doc.data.params.Cylindrical1_Slide;
  doc._paramCache = null;
  assert.deepEqual(machineAxes(doc).map((a) => a.letter), ['X', 'Cylindrical1_Rotation']);
  doc.addFeature({ id: 'j2', type: 'joint', name: 'Rigid1', comp1: 'c3', comp2: null, motion: 'rigid', dofs: [] });
  assert.equal(machineAxes(doc).length, 2);
});

test('the components a joint carries: its component 1, what is in it, and what is jointed onto those', () => {
  // a tree c1 > c1a, c2, c3 jointed onto c1a, c4 onto c3, c2 onto the top level
  const parent = { c1: null, c1a: 'c1', c2: null, c3: null, c4: null };
  const subtree = (id) => {
    const out = new Set([id]);
    for (let grew = true; grew;) { grew = false; for (const [c, p] of Object.entries(parent)) if (!out.has(c) && out.has(p)) { out.add(c); grew = true; } }
    return out;
  };
  const doc = new Doc();
  for (const [id, c1, c2] of [['j1', 'c3', 'c1a'], ['j2', 'c4', 'c3'], ['j3', 'c2', null]]) doc.addFeature({ id, type: 'joint', name: id, comp1: c1, comp2: c2, motion: 'revolute', dofs: [] });
  const sorted = (s) => [...s].sort();
  assert.deepEqual(sorted(ridingComps(doc, subtree, 'c1')), ['c1', 'c1a', 'c3', 'c4']);
  assert.deepEqual(sorted(ridingComps(doc, subtree, 'c3')), ['c3', 'c4']);
  assert.deepEqual(sorted(ridingComps(doc, subtree, 'c2')), ['c2'], 'jointed to the top level: carries only itself');
  assert.equal(jointHolding(doc, 'c3')?.id, 'j1');
  assert.equal(jointHolding(doc, 'c1'), null);
  // a later joint of c3 (onto c2) replaces the first: c1 no longer carries it
  doc.addFeature({ id: 'j4', type: 'joint', name: 'j4', comp1: 'c3', comp2: 'c2', motion: 'rigid', dofs: [] });
  assert.equal(jointHolding(doc, 'c3')?.id, 'j4');
  assert.deepEqual(sorted(ridingComps(doc, subtree, 'c1')), ['c1', 'c1a']);
  assert.deepEqual(sorted(ridingComps(doc, subtree, 'c2')), ['c2', 'c3', 'c4']);
  doc.feature('j4').suppressed = true;
  assert.deepEqual(sorted(ridingComps(doc, subtree, 'c1')), ['c1', 'c1a', 'c3', 'c4'], 'a suppressed joint carries nothing');
  doc.setMarker(1);
  assert.deepEqual(sorted(ridingComps(doc, subtree, 'c1')), ['c1', 'c1a', 'c3'], 'joints after the marker carry nothing');
  assert.equal(jointHolding(doc, 'c4'), null);
});
