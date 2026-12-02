// (0.113.0 c114j) The assembly upgrades outside the kernel: a Motion Link works joint 2's motion out of joint 1's (a
// ratio, an offset, Reverse; suppressed or rolled back it lets go; a move asked of the follower turns into the
// leader's, up a chain), the Sliders' rows (a linked motion marked, a constraint's offset with limits a row of its own),
// rigid groups and constraints in what a component carries, a linked design's file read and built in an engine of its
// own (its bodies, sketches and parameters), and saved with the design and opened again.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Doc } from '../src/doc/document.js';
import { machineAxes } from '../src/motion/values.js';
import { ridingComps, jointHolding, rigidGroups } from '../src/motion/riding.js';
import { linkedExprs, leaderFor, linkPairs, linkKey } from '../src/doc/motionlinks.js';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';

// the doc resolvers the headless build needs
await import('../src/doc/resolve114.js');
const { stampOf, bodyKey, buildSource } = await import('../src/app/xref.js');

const near = (a, b, tol = 1e-9, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);

function geared() {
  const doc = new Doc();
  const P = (name, expr, kind, owner) => { doc.data.params[name] = { expr, kind, owner, comment: '', user: false }; };
  P('Rev1', '30 deg', 'angle', 'j1');
  P('Slider1', '0 in', 'length', 'j2');
  P('Rev2', '0 deg', 'angle', 'j3');
  doc.data.features.push(
    { id: 'j1', type: 'joint', name: 'Rev1', comp1: 'a#0', comp2: null, motion: 'revolute', dofs: [{ key: 'rotate', kind: 'rotary', label: 'Rotation', param: 'Rev1' }] },
    { id: 'j2', type: 'joint', name: 'Slider1', comp1: 'b#0', comp2: null, motion: 'slider', dofs: [{ key: 'slide', kind: 'linear', label: 'Slide', param: 'Slider1' }] },
    { id: 'j3', type: 'joint', name: 'Rev2', comp1: 'c#0', comp2: null, motion: 'revolute', dofs: [{ key: 'rotate', kind: 'rotary', label: 'Rotation', param: 'Rev2' }] },
  );
  // a screw: 360 deg of Rev1 is 1/4 in of Slider1, from 1 in
  P('ml_a1', '360 deg', 'angle', 'ml'); P('ml_a2', '0.25 in', 'length', 'ml'); P('ml_off', '1 in', 'length', 'ml');
  doc.data.features.push({ id: 'ml', type: 'motionlink', name: 'MotionLink1', j1: 'j1', k1: 'rotate', j2: 'j2', k2: 'slide', a1Param: 'ml_a1', a2Param: 'ml_a2', offParam: 'ml_off', reverse: false });
  doc.data.marker = doc.data.features.length;
  return doc;
}

test('a motion link: joint 2 follows joint 1 by the ratio from its offset; Reverse; suppressed, it lets go', () => {
  const doc = geared();
  assert.ok(linkKey(doc));
  assert.match(linkedExprs(doc).get('Slider1'), /Rev1/);
  near(doc.paramValue('Slider1'), 1 + 0.25 * 30 / 360, 1e-9, 'a twelfth of a turn: 1/48 in past the offset ');
  doc.setParamExpr('Rev1', '720 deg');
  near(doc.paramValue('Slider1'), 1.5, 1e-9, 'two turns: 1/2 in ');
  assert.ok(doc.dependents('Rev1').has('Slider1'), 'Slider1 now depends on Rev1 (a rebuild starts at the slider)');
  assert.equal(doc.firstFeatureUsing(['Rev1']), 0);
  doc.feature('ml').reverse = true;
  near(doc.paramValue('Slider1'), 0.5, 1e-9, 'reversed ');
  doc.feature('ml').suppressed = true;
  near(doc.paramValue('Slider1'), 0, 1e-9, 'suppressed: its own value again ');
  doc.feature('ml').suppressed = false;
  doc.data.marker = 3;
  near(doc.paramValue('Slider1'), 0, 1e-9, 'rolled back past it: its own value ');
});

test('driving the follower drives its leader, up a chain; the rows say which motion is linked', () => {
  const doc = geared();
  // Rev2 follows Slider1: 1 in of slide is 90 deg
  doc.data.params.m2a = { expr: '1 in', kind: 'length', owner: 'm2', comment: '', user: false };
  doc.data.params.m2b = { expr: '90 deg', kind: 'angle', owner: 'm2', comment: '', user: false };
  doc.data.features.push({ id: 'm2', type: 'motionlink', name: 'MotionLink2', j1: 'j2', k1: 'slide', j2: 'j3', k2: 'rotate', a1Param: 'm2a', a2Param: 'm2b', offParam: null, reverse: false });
  doc.data.marker = doc.data.features.length;
  assert.equal(linkPairs(doc).length, 2);
  let r = leaderFor(doc, 'Slider1', 1.5);
  assert.equal(r.name, 'Rev1');
  near(r.value, 720, 1e-9, 'a slide of 1.5 in is two turns of the screw ');
  r = leaderFor(doc, 'Rev2', 135);
  assert.equal(r.name, 'Rev1', 'up the chain to the first leader');
  near(r.value, 720, 1e-9);
  doc.setParamExpr('Rev1', '720 deg');
  near(doc.paramValue('Rev2'), 135, 1e-9, 'the chain follows ');
  assert.deepEqual(leaderFor(doc, 'Rev1', 5), { name: 'Rev1', value: 5 }, 'a leader is itself');
  const rows = machineAxes(doc);
  assert.equal(rows.find((a) => a.param === 'Slider1').linked.leader, 'Rev1');
  assert.equal(rows.find((a) => a.param === 'Rev1').linked, undefined);
  assert.equal(rows.find((a) => a.param === 'Slider1').driven, false, 'a linked motion can still be driven (it drives its leader)');
});

test('a constraint with offset limits is a row of its own; rigid groups and constraints carry components', () => {
  const doc = new Doc();
  doc.data.params.Tangent1 = { expr: '1/4 in', kind: 'length', owner: 't', comment: '', user: false };
  doc.data.params.d1 = { expr: '0 in', kind: 'length', owner: 't', comment: '', user: false };
  doc.data.params.d2 = { expr: '1 in', kind: 'length', owner: 't', comment: '', user: false };
  doc.data.features.push(
    { id: 't', type: 'aconstraint', name: 'Tangent1', ctype: 'tangent', comp1: 'a#0', comp2: 'b#0', offsetParam: 'Tangent1', minParam: 'd1', maxParam: 'd2', restParam: null },
    { id: 'g', type: 'rigidgroup', name: 'RigidGroup1', comps: ['c#0', 'd#0'] },
    { id: 'g2', type: 'rigidgroup', name: 'RigidGroup2', comps: ['d#0', 'e#0'] },
  );
  doc.data.marker = 3;
  const row = machineAxes(doc).find((a) => a.constraint);
  assert.equal(row.letter, 'Tangent1');
  assert.equal(row.label, 'Offset');
  near(row.pos, 0.25); near(row.min, 0); near(row.max, 1);
  assert.equal(row.dof, -1, 'not dragged in the canvas');
  const sub = (c) => [c];
  assert.deepEqual([...ridingComps(doc, sub, 'b#0')].sort(), ['a#0', 'b#0'], 'the constrained component rides on the other');
  assert.deepEqual([...ridingComps(doc, sub, 'c#0')].sort(), ['c#0', 'd#0', 'e#0'], 'the groups sharing d became one');
  assert.equal(rigidGroups(doc).get('c#0'), 'g2');
  assert.equal(jointHolding(doc, 'a#0')?.id, 't', 'Component Drag leaves a constrained component alone');
  doc.feature('g2').suppressed = true;
  assert.deepEqual([...ridingComps(doc, sub, 'c#0')].sort(), ['c#0', 'd#0']);
});

// ------------------------------------------------------------------ a linked design read from its file
const XY = ORIGIN_FRAMES.XY;
const engine = { call: async (m, a) => { const r = await handlers[m](a); return r; } };
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

/** A design file: a sketch with a rectangle, extruded; a user parameter; a hidden second body. */
function sourceText() {
  const doc = new Doc();
  doc.data.name = 'Bracket';
  doc.data.params.Width = { expr: '3 in', kind: 'length', owner: null, comment: 'plate width', user: true };
  doc.data.params.d1 = { expr: '1/2 in', kind: 'length', owner: 'e1', comment: '', user: false };
  const sk = { ents: { p1: { t: 'point', x: 0, y: 0 }, p2: { t: 'point', x: 3, y: 0 }, p3: { t: 'point', x: 3, y: 2 }, p4: { t: 'point', x: 0, y: 2 },
    l1: { t: 'line', p1: 'p1', p2: 'p2' }, l2: { t: 'line', p1: 'p2', p2: 'p3' }, l3: { t: 'line', p1: 'p3', p2: 'p4' }, l4: { t: 'line', p1: 'p4', p2: 'p1' } }, cons: [], dims: [] };
  doc.data.features.push({ id: 's1', type: 'sketch', name: 'Sketch1', plane: { kind: 'origin', name: 'XY' }, sk });
  doc.data.features.push({ id: 'e1', type: 'primitive', name: 'Box1', shape: 'box', wParam: 'Width', lParam: 'Width', hParam: 'd1', p0: [0, 0], op: 'new' });
  doc.data.features.push({ id: 'e2', type: 'primitive', name: 'Box2', shape: 'box', wParam: 'd1', lParam: 'd1', hParam: 'd1', p0: [10, 0], op: 'new' });
  doc.data.marker = 3;
  doc.bodyState('e1').name = 'Plate';
  doc.bodyState('e2').visible = false;
  return doc.serialize();
}

test('a linked design: built in an engine of its own, its shown bodies as STEP each, its sketches and parameters', async () => {
  const text = sourceText();
  assert.equal(stampOf(text), stampOf(`${text}`));
  assert.notEqual(stampOf(text), stampOf(`${text} `));
  assert.equal(bodyKey('a:b~1'), 'a_b_1');
  const src = await buildSource({ prefs: {} }, text, { kernel: engine });
  assert.equal(src.bodies.length, 1, 'the hidden body is left out');
  assert.equal(src.bodies[0].name, 'Plate');
  assert.match(src.bodies[0].data, /ISO-10303-21/);
  assert.deepEqual(src.sketches.map((s) => s.name), ['Sketch1']);
  assert.deepEqual(src.sketches[0].frame.n, [0, 0, 1]);
  assert.deepEqual(src.params.map((p) => [p.name, p.value]), [['Width', 3]]);

  // inserted: the xref step keeps each body's STEP in the assets; saved and opened again, it builds the same
  const doc = new Doc();
  const f = { id: 'x1', type: 'xref', name: 'Linked1', fileName: 'Bracket', compName: 'Bracket', path: 'C:\\Users\\me\\Bracket.ac3d', stamp: stampOf(text), linked: true, comp: null };
  f.bodies = src.bodies.map((b) => ({ key: bodyKey(b.src), name: b.name, src: b.src, asset: doc.putAsset(b.data) }));
  doc.data.features.push(f);
  doc.data.marker = 1;
  const again = Doc.parse(doc.serialize());
  assert.equal(again.feature('x1').bodies.length, 1);
  assert.ok(again.asset(again.feature('x1').bodies[0].asset), 'its STEP text is saved with the design');
  const { resolveFeature } = await import('../src/doc/resolve.js');
  const payload = resolveFeature({ doc: again, sketches: new Map(), planes: new Map(), axes: new Map(), prefs: {} }, again.feature('x1'));
  handlers.truncate({ from: 0 });
  const r = await handlers.evalFeature({ index: 0, feature: payload });
  assert.equal(r.status, 'ok', r.message);
  const mp = await handlers.massProps({ index: 0, bodyId: `x1~${bodyKey(src.bodies[0].src)}` });
  near(mp.volume, 3 * 3 * 0.5, 1e-6, 'the plate as it is in its design ');
});

// ------------------------------------------------------------------ (0.114.0) a linked design keeps its components
/** A design file with components: Frame (a plate) holding Leg (a post); a loose block at the top level. */
function assemblyText() {
  const doc = new Doc();
  doc.data.name = 'Stand';
  doc.data.params.d1 = { expr: '1 in', kind: 'length', owner: 'b0', comment: '', user: false };
  doc.data.params.d2 = { expr: '4 in', kind: 'length', owner: 'b1', comment: '', user: false };
  doc.data.features.push(
    { id: 'c1', type: 'component', name: 'Component1', parent: null, comp: null, comps: [{ name: 'Frame', bodies: [] }] },
    { id: 'c2', type: 'component', name: 'Component2', parent: 'c1#0', comp: 'c1#0', comps: [{ name: 'Leg', bodies: [] }] },
    { id: 'b1', type: 'primitive', name: 'Box1', shape: 'box', wParam: 'd2', lParam: 'd2', hParam: 'd1', p0: [0, 0], op: 'new', comp: 'c1#0' },
    { id: 'b2', type: 'primitive', name: 'Box2', shape: 'box', wParam: 'd1', lParam: 'd1', hParam: 'd2', p0: [0, 0], op: 'new', comp: 'c2#0' },
    { id: 'b0', type: 'primitive', name: 'Box3', shape: 'box', wParam: 'd1', lParam: 'd1', hParam: 'd1', p0: [10, 0], op: 'new' },
  );
  doc.data.marker = 5;
  doc.data.comps = { 'c2#0': { name: 'Leg' } };
  return doc.serialize();
}

test('(0.114.0) a linked design keeps its component structure: its components come in inside the linked one, each body in its own; Get Latest keeps their numbers', async () => {
  const { linkTree, bodyRecords } = await import('../src/app/xref.js');
  const { resolveFeature } = await import('../src/doc/resolve.js');
  handlers.truncate({ from: 0 });
  const text = assemblyText();
  const src = await buildSource({ prefs: {} }, text, { kernel: engine });
  assert.deepEqual(src.comps.map((c) => [c.src, c.name, c.parent]), [['c1#0', 'Frame', null], ['c2#0', 'Leg', 'c1#0']], 'parents first');
  assert.deepEqual(src.bodies.map((b) => b.comp).sort(), [null, 'c1#0', 'c2#0'].sort());
  const doc = new Doc();
  const f = { id: 'x2', type: 'xref', name: 'Linked1', fileName: 'Stand', compName: 'Stand', path: 'C:\\Users\\me\\Stand.ac3d', stamp: stampOf(text), linked: true, comp: null };
  f.bodies = bodyRecords(doc, src.bodies);
  linkTree(f, src);
  assert.deepEqual(f.tree.map((t) => [t.name, t.n]), [['Frame', 1], ['Leg', 2]]);
  doc.data.features.push(f);
  doc.data.marker = 1;
  const again = Doc.parse(doc.serialize());
  handlers.truncate({ from: 0 });
  const r = await handlers.evalFeature({ index: 0, feature: resolveFeature({ doc: again, sketches: new Map(), planes: new Map(), axes: new Map(), prefs: {} }, again.feature('x2')) });
  assert.equal(r.status, 'ok', r.message);
  let d = await handlers.display({ index: 0, ids: [], quality: 0.3 });
  d = d.result || d;
  const comps = new Map(d.comps.map((c) => [c.id, c]));
  assert.equal(comps.get('x2#0').name, 'Stand');
  assert.equal(comps.get('x2#1').name, 'Frame'); assert.equal(comps.get('x2#1').parent, 'x2#0');
  assert.equal(comps.get('x2#2').name, 'Leg'); assert.equal(comps.get('x2#2').parent, 'x2#1');
  const compOf = new Map(d.all.map((b) => [b.id, b.comp]));
  const idOf = (src0) => `x2~${bodyKey(src0)}`;
  assert.equal(compOf.get(idOf('b1')), 'x2#1', 'the plate in Frame');
  assert.equal(compOf.get(idOf('b2')), 'x2#2', 'the post in Leg');
  assert.equal(compOf.get(idOf('b0')), 'x2#0', 'the loose block in the linked design itself');
  // Get Latest: a component that comes again keeps its number; a new one gets the next
  linkTree(f, { comps: [{ src: 'c9#0', name: 'Brace', parent: null }, { src: 'c2#0', name: 'Leg', parent: null }] });
  assert.deepEqual(f.tree.map((t) => [t.name, t.n]), [['Brace', 3], ['Leg', 2]]);
  linkTree(f, { comps: [] });
  assert.equal(f.tree, undefined, 'no components there: none here');
});
