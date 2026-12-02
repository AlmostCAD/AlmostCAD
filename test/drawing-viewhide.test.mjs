// Bodies hidden in one drawing view (0.118.0, viewhide.js): a view's own list, a child view following its parent, a
// change carried to the children that agreed, what hangs on a hidden body kept but not drawn, the views' body lists and
// the parts list leaving out a body hidden in every view. A made-up 6 ft x 4 ft steel skid with a 1/4 in deck.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ownHidden, hiddenOf, isHidden, followsParent, setHidden, hideIn, showAllIn, annotBodies, hiddenAnnots } from '../src/drawings/viewhide.js';
import { newDrawing, buildSheet } from '../src/drawings/model.js';
import { viewBodies, viewAllBodies } from '../src/drawings/views.js';
import { drawingBodyIds } from '../src/drawings/partslist.js';
import { viewHoles } from '../src/drawings/holes.js';

const sheetOf = () => ({
  id: 's1', name: 'Sheet 1', dims: [], notes: [], balloons: [], tables: [], marks: [],
  views: [
    { id: 'plan', type: 'base', orient: 'top', scale: 1 / 12, at: [5, 4] },
    { id: 'front', type: 'projected', parent: 'plan', side: 'bottom', at: [5, 8] },
    { id: 'side', type: 'projected', parent: 'front', side: 'right', at: [10, 8] },
    { id: 'sec', type: 'section', parent: 'plan', section: { a: [0, 0], b: [72, 0], toward: [0, 10], letter: 'A' }, at: [12, 4] },
    { id: 'det', type: 'detail', parent: 'front', detail: { c: [0, 0], r: 6, letter: 'B' }, scale: 1 / 2, at: [14, 8] },
    { id: 'framing', type: 'base', orient: 'top', scale: 1 / 12, at: [5, 2] },
  ],
});
const V = (sh, id) => sh.views.find((v) => v.id === id);

test('a view with no list of its own: a base view hides nothing, a child follows its parent live, a detail always does', () => {
  const sh = sheetOf();
  assert.equal(ownHidden(V(sh, 'plan')), null);
  assert.deepEqual(hiddenOf(sh, V(sh, 'plan')), []);
  V(sh, 'plan').hideBodies = ['deck'];
  assert.deepEqual(hiddenOf(sh, V(sh, 'front')), ['deck'], 'projected from the plan: the deck hidden there too');
  assert.deepEqual(hiddenOf(sh, V(sh, 'side')), ['deck'], 'projected from the front: two steps down');
  assert.deepEqual(hiddenOf(sh, V(sh, 'sec')), ['deck']);
  assert.deepEqual(hiddenOf(sh, V(sh, 'det')), ['deck']);
  assert.ok(followsParent(sh, V(sh, 'front')));
  assert.deepEqual(hiddenOf(sh, V(sh, 'framing')), [], 'another base view: its own (none)');
  V(sh, 'det').hideBodies = ['rail-1'];
  assert.deepEqual(hiddenOf(sh, V(sh, 'det')), ['deck'], 'a detail view shows what its parent shows, whatever it carries');
  V(sh, 'front').hideBodies = [];
  assert.deepEqual(hiddenOf(sh, V(sh, 'front')), [], 'a child with a list of its own (even empty) keeps it');
  assert.ok(!followsParent(sh, V(sh, 'front')));
  // (0.118.1 B9) by its id alone: the second body of a two-profile extrude ("x~1") is a body of its own
  assert.ok(!isHidden(['deck'], 'deck~1') && !isHidden(['deck~1'], 'deck'), 'one step\'s bodies are each hidden by itself');
  assert.ok(isHidden(['deck~1'], 'deck~1'));
  assert.ok(!isHidden(['deck'], 'deck-2'));
});

test('setHidden: the change goes to the children with lists of their own where they agreed with the parent', () => {
  const sh = sheetOf();
  V(sh, 'front').hideBodies = ['lug-1']; // set otherwise than the plan: hides a lug the plan shows
  V(sh, 'sec').hideBodies = [];
  const changed = setHidden(sh, V(sh, 'plan'), ['deck', 'lug-1']);
  assert.deepEqual(V(sh, 'plan').hideBodies, ['deck', 'lug-1']);
  assert.deepEqual(V(sh, 'front').hideBodies, ['lug-1', 'deck'], 'the deck follows; the lug it already hid stays');
  assert.deepEqual(V(sh, 'sec').hideBodies, ['deck', 'lug-1']);
  assert.deepEqual(hiddenOf(sh, V(sh, 'side')), ['lug-1', 'deck'], 'the side view follows the front live');
  assert.deepEqual(changed.map((v) => v.id).sort(), ['front', 'plan', 'sec']);
  // the plan shows the lug again: the front hid it too (they agreed), so the front shows it again
  setHidden(sh, V(sh, 'plan'), ['deck']);
  assert.deepEqual(V(sh, 'front').hideBodies, ['deck'], 'both hid the lug: shown in both');
  // a child that disagrees keeps its own state
  V(sh, 'sec').hideBodies = [];
  showAllIn(sh, V(sh, 'plan'));
  assert.deepEqual(V(sh, 'plan').hideBodies, []);
  assert.deepEqual(V(sh, 'front').hideBodies, []);
  assert.deepEqual(V(sh, 'sec').hideBodies, [], 'it showed the deck already');
  hideIn(sh, V(sh, 'framing'), ['deck', 'deck', '', null]);
  assert.deepEqual(V(sh, 'framing').hideBodies, ['deck'], 'no repeats, no blanks');
  hideIn(sh, V(sh, 'framing'), ['plate-2']);
  assert.deepEqual(V(sh, 'framing').hideBodies, ['deck', 'plate-2']);
  assert.deepEqual(setHidden(sh, V(sh, 'det'), ['x']), [], 'a detail view has none of its own to set');
});

test('what hangs on a hidden body: found by its anchors, kept in the sheet, left off the paper', () => {
  assert.deepEqual(annotBodies({ kind: 'linear', a: { body: 'deck', p: [0, 0] }, b: { p: [1, 1] } }), ['deck']);
  assert.deepEqual(annotBodies({ kind: 'angular', lines: [[{ body: 'r1' }, { body: 'r1' }], [{ body: 'r2' }, {}]] }), ['r1', 'r1', 'r2']);
  assert.deepEqual(annotBodies({ kind: 'centermark', ref: { body: 'lug-1' } }), ['lug-1']);
  const d = newDrawing({ title: 'Made-up skid' });
  const sh = d.sheets[0];
  sh.views.push({ id: 'plan', type: 'base', orient: 'top', scale: 0.1, at: [5, 5], hideBodies: ['deck'] }, { id: 'withdeck', type: 'base', orient: 'top', scale: 0.1, at: [12, 5] });
  const onDeck = (id, view) => ({ id, kind: 'linear', view, orient: 'h', a: { body: 'deck', sig: { m: 1 }, p: [-10, 0] }, b: { body: 'deck', sig: { m: 2 }, p: [10, 0] }, off: [0, -2] });
  sh.dims.push(onDeck('d1', 'plan'), onDeck('d2', 'withdeck'), { id: 'd3', kind: 'linear', view: 'plan', orient: 'h', a: { body: 'rail', sig: { m: 3 }, p: [-10, 5] }, b: { body: 'rail', sig: { m: 4 }, p: [10, 5] }, off: [0, 2] });
  sh.balloons.push({ id: 'b1', view: 'plan', body: 'deck', p: [0, 0], off: [1, -1] }, { id: 'b2', view: 'withdeck', body: 'deck', p: [0, 0], off: [1, -1] });
  sh.marks.push({ id: 'm1', kind: 'centermark', view: 'plan', ref: { body: 'deck', sig: { c: 1 } }, c: [0, 0], r: 0.5 });
  const gone = hiddenAnnots(sh);
  assert.deepEqual([...gone.dims], ['d1']);
  assert.deepEqual([...gone.balloons], ['b1']);
  assert.deepEqual([...gone.marks], ['m1']);
  const rect = [-20, -10, 20, -10, 20, 10, -20, 10, -20, -10];
  const views = new Map([['plan', { center: [0, 0], curves: { visible: [rect] } }], ['withdeck', { center: [0, 0], curves: { visible: [rect] } }]]);
  const m = buildSheet(d, 0, { views, items: new Map([['deck', 1]]), parts: new Map() });
  assert.deepEqual(m.dims.map((x) => x.id).sort(), ['d2', 'd3'], 'the deck\'s dimension in the plan that hides it is not drawn');
  assert.deepEqual(m.balloons.map((x) => x.id), ['b2']);
  assert.ok(!m.marks.some((x) => x.id === 'm1'));
  assert.equal(sh.dims.length, 3, 'kept in the sheet');
  // shown again: back on the paper
  delete sh.views[0].hideBodies;
  const m2 = buildSheet(d, 0, { views, items: new Map([['deck', 1]]), parts: new Map() });
  assert.deepEqual(m2.dims.map((x) => x.id).sort(), ['d1', 'd2', 'd3']);
  assert.equal(m2.balloons.length, 2);
});

/** A made-up app: the skid's bodies (the deck hidden in DESIGN when asked). */
const appOf = ({ deckHidden = false } = {}) => {
  const bodies = new Map(['rail-1', 'rail-2', 'deck', 'lug-1'].map((id) => [id, { id, name: id.toUpperCase(), visible: !(deckHidden && id === 'deck') }]));
  return { vp: { bodies }, doc: { bodyState: (id) => ({ name: bodies.get(id)?.name }) } };
};

test('the bodies a view shows: what it could show less what it hides; the parts list leaves out a body hidden in every view', () => {
  const app = appOf();
  const d = newDrawing({ title: 'Made-up skid' });
  const sh = d.sheets[0];
  sh.views.push({ id: 'plan', type: 'base', orient: 'top', scale: 0.1, at: [5, 5], hideBodies: ['deck'] }, { id: 'front', type: 'projected', parent: 'plan', side: 'bottom', at: [5, 8] });
  assert.deepEqual(viewAllBodies(app, d, sh.views[0], sh), ['rail-1', 'rail-2', 'deck', 'lug-1']);
  assert.deepEqual(viewBodies(app, d, sh.views[0], sh), ['rail-1', 'rail-2', 'lug-1']);
  assert.deepEqual(viewBodies(app, d, sh.views[1], sh), ['rail-1', 'rail-2', 'lug-1'], 'the front view follows the plan');
  assert.deepEqual([...drawingBodyIds(app, d)].sort(), ['lug-1', 'rail-1', 'rail-2'], 'hidden in every view: not in the parts list');
  sh.views.push({ id: 'withdeck', type: 'base', orient: 'top', scale: 0.1, at: [12, 5] });
  assert.ok(drawingBodyIds(app, d).has('deck'), 'shown in one view: listed');
  // every body hidden everywhere: nothing listed (not every body)
  for (const v of sh.views) if (v.type === 'base') v.hideBodies = ['rail-1', 'rail-2', 'deck', 'lug-1'];
  assert.equal(drawingBodyIds(app, d).size, 0);
  // a body hidden in DESIGN is in no view, whatever the view says
  const d2 = newDrawing({ title: 'Made-up skid' });
  d2.sheets[0].views.push({ id: 'plan', type: 'base', orient: 'top', scale: 0.1, at: [5, 5] });
  assert.deepEqual(viewBodies(appOf({ deckHidden: true }), d2, d2.sheets[0].views[0], d2.sheets[0]), ['rail-1', 'rail-2', 'lug-1']);
});

test('a hole seen from the side in a body the view hides is not one of the view\'s holes', () => {
  const fr = { d: [0, -1, 0], x: [1, 0, 0], y: [0, 0, 1] };
  const holes = [
    { key: 'h1', p: [10, 0, 2], d: [0, 0, -1], dia: 0.5, through: true, depth: 0 }, // in the rail (x 0..20)
    { key: 'h2', p: [50, 0, 4], d: [0, 0, -1], dia: 0.5, through: true, depth: 0 }, // in the deck only (x 40..72)
  ];
  const data = { frame: fr, bbox: [0, 0, 72, 6], circles: [], bodies: [{ id: 'rail-1', bbox: [0, 0, 20, 4] }] };
  assert.deepEqual(viewHoles(holes, data).map((x) => x.key), ['h1']);
  assert.deepEqual(viewHoles(holes, { ...data, bodies: [] }).map((x) => x.key), ['h1', 'h2'], 'no bodies known: the view\'s box decides, as before');
});
