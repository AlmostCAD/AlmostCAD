// Build steps (Stage 13b): steps made from the exploded view (what stays put first, then the pieces closest first,
// library parts with the last body they hold together), the step views the player shows, and the step edits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSteps, stepState, stepIndexOf, moveToStep, mergeIntoPrevious, swapSteps, removeStep, stepName } from '../src/motion/steps.js';

const box = (id, min, max, extra = {}) => ({ id, kind: 'solid', meta: {}, bbox: { min, max }, ...extra });
const member = (id, min, max) => ({ id, kind: 'frame', meta: { frame: { feature: 'fr1', label: 'HSS2x2x1/4' } }, bbox: { min, max } });
const part = (id, role, axis, min, max, host) => ({ id, kind: 'part', meta: { part: { role, ...(host ? { host } : {}) } }, axis, bbox: { min, max } });

// the stand: a frame, a top plate on it, a bracket on its end, a bolt through plate and frame
const frame = [
  member('m1', [-1, -1, -1], [37, 1, 1]), member('m2', [35, -1, -1], [37, 25, 1]),
  member('m3', [-1, 23, -1], [37, 25, 1]), member('m4', [-1, -1, -1], [1, 25, 1]),
];
const plate = box('plate', [-1, -1, 1], [37, 25, 1.375]);
const bracket = box('bracket', [37, 8, -4], [37.25, 16, -1]);
const bolt = (host = true) => [
  part('b~0w', 'washer', { o: [6, 0, 1.375], z: [0, 0, 1] }, [5.5, -0.5, 1.375], [6.5, 0.5, 1.44], host ? 'plate' : null),
  part('b~0', 'part', { o: [6, 0, 1.44], z: [0, 0, 1] }, [5.6, -0.4, -0.06], [6.4, 0.4, 1.8], host ? 'plate' : null),
  part('b~0nw', 'washer', { o: [6, 0, 0.75], z: [0, 0, -1] }, [5.5, -0.5, 0.685], [6.5, 0.5, 0.75], host ? 'm1' : null),
  part('b~0n', 'nut', { o: [6, 0, 0.685], z: [0, 0, -1] }, [5.6, -0.4, 0.25], [6.4, 0.4, 0.685], host ? 'm1' : null),
];
const offsets = { plate: [0, 0, 5.75], bracket: [5.75, 0, 0], 'b~0w': [0, 0, 7], 'b~0': [0, 0, 9.8], 'b~0nw': [0, 0, -1.3], 'b~0n': [0, 0, -3.9] };
const names = { plate: 'Top Plate', bracket: 'Bracket' };
const nameOf = (id) => names[id] || id;

test('steps from the exploded view: what stays put, then each piece closest first, bolts with the plate they hold', () => {
  const steps = makeSteps([...frame, plate, bracket, ...bolt()], offsets, { nameOf });
  assert.deepEqual(steps.map((s) => s.name), ['Frame (4 × HSS2x2x1/4)', 'Top Plate', 'Bracket']);
  assert.deepEqual(steps[0].bodies, ['m1', 'm2', 'm3', 'm4']);
  assert.deepEqual(steps[1].bodies, ['plate', 'b~0w', 'b~0', 'b~0nw', 'b~0n'], 'the whole stack goes in with the plate (the last body it holds)');
  assert.deepEqual(steps[2].bodies, ['bracket']);
});

test('without the kernel\'s host a part rides the first body its axis goes into', () => {
  const steps = makeSteps([...frame, plate, bracket, ...bolt(false)], offsets, { nameOf });
  assert.deepEqual(steps[1].bodies, ['plate', 'b~0w', 'b~0', 'b~0nw', 'b~0n']);
});

test('stacked pieces go on closest first; ties keep the order they were modeled', () => {
  const base = box('base', [0, 0, 0], [10, 10, 2]);
  const p1 = box('p1', [0, 0, 2], [10, 10, 2.5]);
  const p2 = box('p2', [0, 0, 2.5], [10, 10, 3]);
  const side = box('side', [10, 2, 0], [10.5, 8, 2]);
  const steps = makeSteps([base, p2, side, p1], { p1: [0, 0, 2], p2: [0, 0, 4], side: [2, 0, 0] });
  assert.deepEqual(steps.map((s) => s.bodies), [['base'], ['side'], ['p1'], ['p2']]);
});

test('bodies moved by the same amount that touch are one piece; separate frame members are separate steps', () => {
  const base = box('base', [0, 0, 0], [10, 10, 1]);
  const a = box('a', [0, 0, 1], [5, 10, 1.5]);
  const b = box('b', [5, 0, 1], [10, 10, 1.5]);
  const far = box('far', [20, 0, 1], [25, 10, 1.5]);
  const steps = makeSteps([base, a, b, far], { a: [0, 0, 2], b: [0, 0, 2], far: [0, 0, 2] }, { nameOf: (id) => id.toUpperCase() });
  assert.deepEqual(steps.map((s) => s.name), ['BASE', 'A + 1 more', 'FAR']);
  // frame members pulled apart one by one
  const plateBase = box('top', [-1, -1, 1], [37, 25, 1.375]);
  const apart = makeSteps([plateBase, ...frame], { m1: [0, 0, -2], m2: [0, 0, -2], m3: [0, 0, -4], m4: [0, 0, -4] });
  assert.deepEqual(apart.map((s) => s.bodies), [['top'], ['m1', 'm2'], ['m3', 'm4']], 'members with the same offset and the same frame stay together');
});

test('a part that holds nothing it can be traced to goes with the nearest piece', () => {
  const base = box('base', [0, 0, 0], [10, 10, 1]);
  const lid = box('lid', [0, 0, 20], [10, 10, 21]);
  const loose = part('x~0', 'part', { o: [5, 5, 30], z: [0, 0, 1] }, [4.8, 4.8, 29], [5.2, 5.2, 31]);
  const steps = makeSteps([base, lid, loose], { lid: [0, 0, 3], 'x~0': [0, 0, 5] });
  assert.deepEqual(steps.map((s) => s.bodies), [['base'], ['lid', 'x~0']]);
});

test('nothing exploded: one step with everything; no bodies: no steps', () => {
  const steps = makeSteps([...frame, plate], {});
  assert.equal(steps.length, 1);
  assert.equal(steps[0].bodies.length, 5);
  assert.deepEqual(makeSteps([], {}), []);
});

test('step names', () => {
  assert.equal(stepName([]), 'Empty step');
  assert.equal(stepName(['m1', 'm2'], { metaOf: () => ({ frame: { label: 'C4x5.4' } }) }), 'Frame (2 × C4x5.4)');
  assert.equal(stepName(['m1', 'm2'], { metaOf: (id) => ({ frame: { label: id } }) }), 'Frame (2 members)');
});

test('the step views: done, the new parts, not yet on; 0 = the overview', () => {
  const steps = [{ bodies: ['a'] }, { bodies: ['b', 'c'] }, { bodies: ['d'] }];
  const s2 = stepState(steps, 2);
  assert.deepEqual([[...s2.done], [...s2.now], [...s2.later]], [['a'], ['b', 'c'], ['d']]);
  const s0 = stepState(steps, 0);
  assert.deepEqual([[...s0.done], [...s0.now], [...s0.later]], [['a', 'b', 'c', 'd'], [], []]);
  assert.deepEqual([...stepIndexOf(steps)], [['a', 0], ['b', 1], ['c', 1], ['d', 2]]);
});

test('step edits: move bodies, merge, swap, remove', () => {
  const steps = [{ name: 'A', bodies: ['a'] }, { name: 'B', bodies: ['b', 'c'], note: 'tack first' }, { name: 'D', bodies: ['d'] }];
  assert.deepEqual(moveToStep(steps, ['c'], 0).map((s) => s.bodies), [['a', 'c'], ['b'], ['d']]);
  assert.deepEqual(moveToStep(steps, ['d'], 1).map((s) => s.bodies), [['a'], ['b', 'c', 'd']], 'a step left empty goes away');
  const m = mergeIntoPrevious(steps, 1);
  assert.deepEqual(m.map((s) => [s.name, s.bodies, s.note]), [['A', ['a', 'b', 'c'], 'tack first'], ['D', ['d'], undefined]]);
  assert.deepEqual(swapSteps(steps, 1, 2).map((s) => s.name), ['A', 'D', 'B']);
  assert.deepEqual(removeStep(steps, 0).map((s) => s.bodies), [['b', 'c', 'a'], ['d']], 'the first step goes into the next');
  assert.deepEqual(removeStep(steps, 2).map((s) => s.bodies), [['a'], ['b', 'c', 'd']]);
  assert.equal(removeStep([{ bodies: ['a'] }], 0).length, 1, 'the last step stays');
});
