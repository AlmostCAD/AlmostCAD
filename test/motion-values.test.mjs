// Sliders and machine axes outside the kernel: value helpers, axis ranges and colours, live gestures (one undo step,
// a click that moves nothing leaves undo / redo alone, glides), and pins following a renamed parameter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/doc/document.js';
import { formatValueExpr, isDriven, defaultRange, axisColor, axisRange, machineAxes, clamp, snap } from '../src/motion/values.js';
import { LiveParams } from '../src/motion/live.js';

// the gesture code runs on animation frames in the app; timers stand in for them here
globalThis.requestAnimationFrame ??= (fn) => setTimeout(() => fn(performance.now()), 1);
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);

test('value text for each parameter kind', () => {
  assert.equal(formatValueExpr(12.5, 'length'), '12.5 in');
  assert.equal(formatValueExpr(1 / 3, 'length'), '0.333333 in');
  assert.equal(formatValueExpr(45, 'angle'), '45 deg');
  assert.equal(formatValueExpr(2.6, 'count'), '3');
  assert.equal(formatValueExpr(0, 'count'), '1');
  assert.equal(formatValueExpr(0.25, 'scalar'), '0.25');
});

test('driven parameters are the ones that refer to others', () => {
  assert.equal(isDriven('W / 2'), true);
  assert.equal(isDriven('12 in'), false);
  assert.equal(isDriven('1 1/2'), false);
  assert.equal(isDriven('2\'-6 1/2"'), false);
  assert.equal(isDriven('pi * 2'), false);
  assert.equal(isDriven('3 in +'), false); // a syntax error is not a relation
});

test('default slider ranges', () => {
  assert.deepEqual(defaultRange(10, 'length'), { min: 0, max: 20, step: 1 / 16 });
  assert.deepEqual(defaultRange(-5, 'length'), { min: -10, max: 0, step: 1 / 16 });
  assert.deepEqual(defaultRange(0, 'length'), { min: 0, max: 12, step: 1 / 16 });
  assert.deepEqual(defaultRange(30, 'angle'), { min: -60, max: 180, step: 1 });
  assert.deepEqual(defaultRange(3, 'count'), { min: 1, max: 6, step: 1 });
  assert.equal(snap(0.3, 0.25), 0.25);
  assert.equal(clamp(5, null, 3), 3);
  assert.equal(clamp(-1, 0, undefined), 0);
});

test('axis colours follow the machine convention; other names stay grey', () => {
  assert.equal(axisColor('X'), 'red');
  assert.equal(axisColor('x'), 'red');
  assert.equal(axisColor('X2'), 'red');
  assert.equal(axisColor('Y'), 'green');
  assert.equal(axisColor('Z'), 'blue');
  assert.equal(axisColor('A'), 'orange');
  assert.equal(axisColor('B'), 'grey');
  assert.equal(axisColor('Axis4'), 'grey');
  assert.equal(axisColor('Rail'), 'grey');
  assert.equal(axisColor(''), 'grey');
});

test('axis ranges: the travel, or a default when it is not set', () => {
  assert.deepEqual(axisRange({ kind: 'linear', pos: 3, min: -2, max: 20 }), { min: -2, max: 20, step: 1 / 16 });
  assert.deepEqual(axisRange({ kind: 'rotary', pos: 0, min: NaN, max: NaN }), { min: -180, max: 180, step: 1 });
  assert.deepEqual(axisRange({ kind: 'linear', pos: 10, min: 5, max: 5 }), { min: -20, max: 20, step: 1 / 16 });
});

/** A design with one block feature and a machine axis X whose travel is 0 .. L - 4. */
function axisDoc() {
  const doc = new Doc();
  doc.setUserParam('L', '40 in', 'length');
  doc.addFeature({ id: 'e1', type: 'extrude', name: 'Extrude1', d1Param: doc.newParam('2 in', 'length', 'e1') });
  const f = doc.addFeature({ id: 'm1', type: 'maxis', name: 'X Axis', letter: 'X', kind: 'linear', bodies: ['e1'], axis: { kind: 'origin', name: 'X' } });
  doc.data.params.X = { expr: '5 in', kind: 'length', owner: 'm1', comment: '', user: false };
  f.posParam = 'X';
  f.minParam = doc.newParam('0 in', 'length', 'm1');
  f.maxParam = doc.newParam('L - 4 in', 'length', 'm1');
  f.homeParam = doc.newParam('0 in', 'length', 'm1');
  doc.addFeature({ id: 'e2', type: 'extrude', name: 'Cover', d1Param: doc.newParam('L - 4 in - X', 'length', 'e2') });
  return doc;
}

test('machineAxes reads positions, travel and state', () => {
  const doc = axisDoc();
  let [a] = machineAxes(doc);
  assert.equal(a.letter, 'X');
  assert.equal(a.pos, 5);
  assert.equal(a.min, 0);
  assert.equal(a.max, 36);
  assert.equal(a.active, true);
  doc.feature('m1').suppressed = true;
  [a] = machineAxes(doc);
  assert.equal(a.active, false);
  doc.feature('m1').suppressed = false;
  doc.setMarker(1);
  [a] = machineAxes(doc);
  assert.equal(a.active, false, 'after the marker');
});

/** The parts of the app LiveParams uses. */
function fakeApp(doc) {
  const app = { doc, regens: [], events: [], regen: { running: null, queued: null } };
  app.regenerate = (from) => { app.regens.push(from); return Promise.resolve(); };
  app.refreshToolbarState = () => {};
  app.emit = (type, payload) => app.events.push([type, payload]);
  app.on = () => () => {};
  return app;
}
const frame = () => new Promise((r) => setTimeout(r, 5));

test('a live gesture is one undo step and rebuilds from the first feature that uses the value', async () => {
  const doc = axisDoc();
  const app = fakeApp(doc);
  const live = new LiveParams(app);
  live.begin('Jog X');
  for (const v of [6, 7, 8.0625]) live.set('X', v);
  await frame();
  live.end();
  assert.equal(doc.history.undoStack.length, 1);
  assert.equal(doc.history.undoStack[0].label, 'Jog X');
  assert.equal(doc.data.params.X.expr, '8.0625 in');
  assert.deepEqual(app.regens, [1], 'one rebuild for the whole burst, from the axis (the cover depends on X too, later)');
  assert.ok(app.events.some(([t]) => t === 'liveEnd'));
  doc.history.undo();
  assert.equal(doc.paramValue('X'), 5, 'undo restores the start of the gesture');
});

test('a gesture that changes nothing leaves undo and redo alone', () => {
  const doc = axisDoc();
  const live = new LiveParams(fakeApp(doc));
  doc.history.push('Earlier');
  doc.history.undo(); // something to redo
  assert.equal(doc.history.redoStack.length, 1);
  live.begin('Jog X');
  live.set('X', 5); // already there
  live.end();
  assert.equal(doc.history.undoStack.length, 0);
  assert.equal(doc.history.redoStack.length, 1, 'redo kept');
});

test('glide eases to the target as one undo step; a new gesture stops it', async () => {
  const doc = axisDoc();
  const app = fakeApp(doc);
  const live = new LiveParams(app);
  const t0 = performance.now();
  const moved = await live.glide({ X: 20 }, 'Move X');
  assert.equal(moved, true);
  assert.ok(performance.now() - t0 > 800, 'it takes the glide time');
  assert.equal(doc.paramValue('X'), 20);
  assert.equal(doc.history.undoStack.length, 1);
  assert.equal(await live.glide({ X: 20 }, 'Move X'), false, 'already there: nothing to do');
  const p = live.glide({ X: 0 }, 'Home Axes');
  await new Promise((r) => setTimeout(r, 200));
  live.begin('Jog X'); // the user grabs the slider
  assert.equal(await p, true);
  const v = doc.paramValue('X');
  assert.ok(v > 0 && v < 20, `stopped part way (${v})`);
  assert.equal(doc.history.undoStack.length, 2, 'the part already moved is its own step');
  live.end();
});

test('pins follow a renamed parameter', () => {
  const doc = axisDoc();
  doc.data.sliders = [{ param: 'L', min: 0, max: 80, step: 0.0625 }];
  doc.renameParam('L', 'RailL');
  assert.equal(doc.data.sliders[0].param, 'RailL');
  assert.equal(doc.data.params[doc.feature('m1').maxParam].expr, 'RailL - 4 in');
});
