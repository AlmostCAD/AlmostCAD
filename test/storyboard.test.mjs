// ANIMATION storyboards (0.113.0): cleaning, the design at a time (moves and turns about their pivot, explode and
// collapse, show / hide, fades, the camera between views), auto explode one level / all levels, the words, and the
// storyboards saved with the design (an old design opens without any).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanAnimation, cleanAction, evalStoryboard, explodeOffsets, duration, barSeconds, actionLabel, lerpView, apply4, fractionAt, nextStoryboardName, clockText } from '../src/anim/storyboard.js';
import { Doc } from '../src/doc/document.js';

const near = (a, b, tol = 1e-9, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m}${a} != ${b}`);
const nearV = (a, b, tol = 1e-9, m = '') => a.forEach((x, i) => near(x, b[i], tol, `${m}[${i}] `));

const sb = (actions, startView = null) => cleanAnimation({ storyboards: [{ id: 's', name: 'S', startView, actions }] }).storyboards[0];

test('cleaning: bad actions dropped, ids made unique, times kept to 0.01 s, the current one chosen', () => {
  const a = cleanAnimation({ storyboards: [{ id: 's', name: ' Intro ', actions: [
    { id: 'a', kind: 'transform', start: 1.234, dur: 2, targets: [{ kind: 'comp', id: 'c1' }], move: [1, 0, 0] },
    { id: 'a', kind: 'visibility', start: 3, dur: 9, targets: [{ kind: 'body', id: 'b1' }], show: false },
    { id: 'x', kind: 'transform', targets: [] },
    { id: 'y', kind: 'nonsense' },
    { id: 'z', kind: 'view', cam: { q: [0, 0, 0, 2], target: [0, 0, 0], dist: 10 } },
  ] }], current: 'nope' });
  const s = a.storyboards[0];
  assert.equal(s.name, 'Intro');
  assert.equal(a.current, 's');
  assert.deepEqual(s.actions.map((x) => x.id), ['a', 'a-2', 'z']);
  assert.equal(s.actions[0].start, 1.23);
  assert.equal(s.actions[1].dur, 0, 'a show / hide happens at its start');
  nearV(s.actions[2].cam.q, [0, 0, 0, 1]);
  assert.equal(cleanAction({ kind: 'opacity', targets: [{ kind: 'body', id: '__proto__' }] }), null);
  assert.deepEqual(cleanAnimation(undefined), { storyboards: [], current: null });
  assert.equal(nextStoryboardName([{ name: 'Storyboard1' }]), 'Storyboard2');
  assert.equal(clockText(63.5), '1:03.5');
});

test('a move and a turn about its pivot, eased over its time, then held; two in a row add up', () => {
  const s = sb([
    { id: 'm', kind: 'transform', start: 1, dur: 2, targets: [{ kind: 'body', id: 'b' }], move: [10, 0, 0], axis: [0, 0, 1], deg: 90, pivot: [1, 0, 0] },
    { id: 'n', kind: 'transform', start: 4, dur: 1, targets: [{ kind: 'body', id: 'b' }], move: [0, 0, 5] },
  ]);
  assert.equal(duration(s), 5);
  assert.equal(barSeconds(s), 7);
  assert.equal(evalStoryboard(s, 0.5).poses.size, 0, 'before it starts');
  const mid = evalStoryboard(s, 2).poses.get('b');
  nearV(apply4(mid, [1, 0, 0]), [6, 0, 0], 1e-9, 'the pivot only moves: ');
  const end = evalStoryboard(s, 3.5).poses.get('b');
  nearV(apply4(end, [2, 0, 0]), [11, 1, 0], 1e-9, 'turned 90 about the pivot, then moved: ');
  nearV(apply4(evalStoryboard(s, 9).poses.get('b'), [2, 0, 0]), [11, 1, 5], 1e-9, 'the next move on top: ');
  near(fractionAt({ start: 0, dur: 2 }, 1), 0.5);
  near(fractionAt({ start: 0, dur: 2 }, 0.5), 0.15625, 1e-12, 'eased: ');
});

test('targets: a component stands for its bodies; show / hide; fades from what it was', () => {
  const s = sb([
    { id: 'h', kind: 'visibility', start: 1, targets: [{ kind: 'comp', id: 'C' }], show: false },
    { id: 'v', kind: 'visibility', start: 2, targets: [{ kind: 'body', id: 'b2' }], show: true },
    { id: 'o', kind: 'opacity', start: 0, dur: 2, targets: [{ kind: 'body', id: 'b3' }], to: 0.2 },
  ]);
  const bodiesOf = (t) => (t.kind === 'comp' ? ['b1', 'b2'] : [t.id]);
  assert.deepEqual([...evalStoryboard(s, 1.5, { bodiesOf }).hidden].sort(), ['b1', 'b2']);
  assert.deepEqual([...evalStoryboard(s, 2.5, { bodiesOf }).hidden], ['b1']);
  near(evalStoryboard(s, 1, { bodiesOf }).opacity.get('b3'), 0.6, 1e-12, 'linear fade: ');
  near(evalStoryboard(s, 5, { bodiesOf }).opacity.get('b3'), 0.2);
});

test('explode and collapse; the camera from view to view', () => {
  const s = sb([
    { id: 'e', kind: 'explode', start: 0, dur: 1, level: 'all', offsets: { a: [0, 0, 4], b: [3, 0, 0] } },
    { id: 'c', kind: 'explode', start: 2, dur: 1, level: 'all', collapse: true, offsets: { a: [0, 0, -4], b: [-3, 0, 0] } },
    { id: 'v', kind: 'view', start: 0, dur: 2, cam: { q: [0, 0, Math.SQRT1_2, Math.SQRT1_2], target: [10, 0, 0], dist: 400 } },
  ], { q: [0, 0, 0, 1], target: [0, 0, 0], dist: 100 });
  nearV(apply4(evalStoryboard(s, 1.5).poses.get('a'), [0, 0, 0]), [0, 0, 4]);
  assert.equal(evalStoryboard(s, 3).poses.size, 0, 'collapsed: all back');
  const cam = evalStoryboard(s, 1).camera;
  nearV(cam.target, [5, 0, 0], 1e-9, 'half way: ');
  near(cam.dist, 200, 1e-9, 'distance eased geometrically: ');
  near(Math.hypot(...cam.q), 1, 1e-12, 'unit turn: ');
  assert.deepEqual(lerpView(null, s.startView, 0.3), s.startView);
  assert.equal(actionLabel(s.actions[1]), 'Collapse');
  assert.equal(actionLabel(s.actions[0]), 'Explode all levels');
  assert.equal(actionLabel({ kind: 'transform', move: [0, 0, 0], deg: 30, targets: [{ kind: 'comp', id: 'c' }] }, () => 'Bracket'), 'Turn Bracket');
});

test('auto explode: all levels moves every body; one level moves a top-level component as one piece', () => {
  const box = (x0, x1, z0 = 0, z1 = 1) => ({ min: [x0, 0, z0], max: [x1, 1, z1] });
  const bodies = [
    { id: 'base', kind: 'solid', bbox: box(0, 20, 0, 1) },
    { id: 'p1', kind: 'solid', bbox: box(2, 4, 1, 3) },
    { id: 'p2', kind: 'solid', bbox: box(2, 4, 3, 5) },
  ];
  const all = explodeOffsets(bodies, { level: 'all' });
  assert.ok(all.p1 && all.p2, 'each moves');
  assert.notDeepEqual(all.p1, all.p2);
  const one = explodeOffsets(bodies, { level: 'one', topOf: (id) => (id === 'base' ? null : 'C') });
  assert.deepEqual(one.p1, one.p2, 'the component goes as one piece');
  assert.ok(one.p1.some((v) => Math.abs(v) > 0));
});

test('saved with the design (several storyboards) and read back; an older design has none', () => {
  const doc = new Doc();
  doc.data.animation = cleanAnimation({ storyboards: [{ id: 'a', name: 'One', actions: [] }, { id: 'b', name: 'Two', actions: [{ id: 'x', kind: 'visibility', start: 1, targets: [{ kind: 'body', id: 'b1' }], show: false }] }], current: 'b' });
  const back = Doc.parse(doc.serialize());
  assert.deepEqual(cleanAnimation(back.data.animation), doc.data.animation);
  assert.equal(new Doc().data.animation, undefined);
});
