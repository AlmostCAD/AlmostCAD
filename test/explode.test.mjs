// Exploded view (Stage 13a): where autoExplode puts each body (pieces peel away from the one that stays, frames move
// as one piece, library parts come out of their holes carried by the body they sit on), the subset form (only the
// picked bodies, from where they are shown now), the offset helpers, and the app side (Exploder): the amount is a view
// setting that never rides an undo, commands / sketches show the design put together, the Explode command's working
// arrangement, loading a design.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Emitter } from '../src/core/events.js';
import { Doc } from '../src/doc/document.js';
import { autoExplode, autoGap, moveOffsets, clearOffsets, scaleOffset, stackOf, groupOf, isHardware, DIRECTIONS } from '../src/motion/explode.js';
import { Exploder, normExplode, EXPLODE_CMD } from '../src/motion/exploder.js';

// the glide runs on animation frames in the app; timers stand in for them here
globalThis.requestAnimationFrame ??= (fn) => setTimeout(() => fn(performance.now()), 1);
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);

const box = (id, min, max, extra = {}) => ({ id, kind: 'solid', bbox: { min, max }, ...extra });
const r4 = (v) => Math.round(v * 1e4) / 1e4;

// a block, a plate lying on it and a bracket on its right side
const block = box('base', [0, 0, 0], [48, 24, 30]);
const plate = box('plate', [0, 0, 30], [48, 24, 30.25]);
const side = box('side', [48, 8, 10], [50, 16, 20]);

test('the spacing used when none is given: 15 % of the biggest size to the nearest 1/4", 1/2" to 24"', () => {
  assert.equal(autoGap([block, plate, side]), 7.5); // 50 x 0.15
  assert.equal(autoGap([box('a', [0, 0, 0], [1, 1, 1])]), 0.5);
  assert.equal(autoGap([box('a', [0, 0, 0], [400, 10, 10])]), 24);
  assert.equal(autoGap([box('a', [0, 0, 0], [21, 1, 1])]), 3.25); // 3.15 -> 3 1/4
  assert.equal(autoGap([]), 1);
});

test('the biggest piece stays; the others peel away along the way they already sit, clear by the spacing', () => {
  const o = autoExplode([block, plate, side]);
  assert.deepEqual(o, { plate: [0, 0, 7.5], side: [7.5, 0, 0] });
  // a plate on the plate clears the first one by the spacing too
  const plate2 = box('plate2', [0, 0, 30.25], [48, 24, 30.5]);
  const o2 = autoExplode([block, plate, plate2], { gap: 2 });
  assert.deepEqual(o2, { plate: [0, 0, 2], plate2: [0, 0, 4] });
  // shown: plate 32..32.25, plate2 34.25..34.5 -> 2" apart
  assert.equal(r4(30.25 + o2.plate2[2] - (30.25 + o2.plate[2])), 2);
});

test('the body named to stay put stays; the rest go the other way', () => {
  const o = autoExplode([block, plate, side], { gap: 2, keep: 'plate' });
  assert.deepEqual(o, { base: [0, 0, -2], side: [0, 0, -2] });
});

test('a piece slides off the way it can without going through the one that stays', () => {
  // the plate stays: the frame under it drops, members that only share a mitered corner drop side by side
  const top = box('top', [-1, -1, 1], [37, 25, 1.375]);
  const fr = (id, min, max) => ({ id, kind: 'frame', meta: { frame: { feature: 'fr1' } }, bbox: { min, max } });
  const m = [fr('m1', [-1, -1, -1], [37, 1, 1]), fr('m2', [35, -1, -1], [37, 25, 1]), fr('m3', [-1, 23, -1], [37, 25, 1]), fr('m4', [-1, -1, -1], [1, 25, 1])];
  assert.deepEqual(autoExplode([top, ...m], { gap: 2, keep: 'top' }), { m1: [0, 0, -2], m2: [0, 0, -2], m3: [0, 0, -2], m4: [0, 0, -2] });
  assert.deepEqual(autoExplode([top, ...m], { gap: 2, keep: 'top', frames: 'apart' }), { m1: [0, 0, -2], m2: [0, 0, -2], m3: [0, 0, -2], m4: [0, 0, -2] });
  // a gusset inside the frame's box goes the way it sits furthest from the middle, clear of the frame
  const frame = box('frame', [0, 0, 0], [40, 20, 20]);
  const gusset = box('gusset', [1, 1, 1], [5, 3, 5]);
  assert.deepEqual(autoExplode([frame, gusset], { gap: 2 }), { gusset: [-7, 0, 0] }); // its far side 2" clear of the frame
});

test('frame members move as one piece (together) or each on its own (apart)', () => {
  const floor = box('floor', [-20, -20, -1], [32, 22, 0]);
  const fr = (id, z0, z1) => ({ id, kind: 'frame', meta: { frame: { feature: 'fr1' } }, bbox: { min: [0, 0, z0], max: [2, 2, z1] } });
  const m1 = fr('m1', 0, 10), m2 = fr('m2', 10, 20);
  assert.equal(groupOf(m1), 'frame:fr1');
  assert.equal(groupOf(m1, 'apart'), 'm1');
  assert.equal(groupOf({ id: 'g', kind: 'frame', meta: { plate: {} } }), 'g');
  assert.deepEqual(autoExplode([floor, m1, m2], { gap: 2 }), { m1: [0, 0, 2], m2: [0, 0, 2] });
  assert.deepEqual(autoExplode([floor, m1, m2], { gap: 2, frames: 'apart' }), { m1: [0, 0, 2], m2: [0, 0, 4] });
});

// a bar, a plate on it, a 3/8 screw through both: head washer and screw on the plate, nut washer and nut under the bar
const bar = box('bar', [-10, 0, 0], [16, 4, 0.5]);
const plt = box('plate', [0, 0, 0.5], [6, 4, 0.75]);
const part = (id, role, axis, min, max, extra = {}) => ({ id, kind: 'part', meta: { part: { role, ...extra } }, axis, bbox: { min, max } });
const stack = (hosts = true) => [
  part('p~0w', 'washer', { o: [3, 2, 0.75], z: [0, 0, 1] }, [2.6, 1.6, 0.75], [3.4, 2.4, 0.815], hosts ? { host: 'plate' } : {}),
  part('p~0', 'part', { o: [3, 2, 0.815], z: [0, 0, 1] }, [2.6, 1.6, -0.185], [3.4, 2.4, 1.065], { length: 1, ...(hosts ? { host: 'plate' } : {}) }),
  part('p~0nw', 'washer', { o: [3, 2, 0], z: [0, 0, -1] }, [2.6, 1.6, -0.065], [3.4, 2.4, 0], hosts ? { host: 'bar' } : {}),
  part('p~0n', 'nut', { o: [3, 2, -0.065], z: [0, 0, -1] }, [2.65, 1.65, -0.39], [3.35, 2.35, -0.065], hosts ? { host: 'bar' } : {}),
];
// the step between the parts of a stack: 0.6 x the biggest part's size (the screw's box diagonal), at most the spacing
const step = 0.6 * Math.hypot(0.8, 0.8, 1.25);
const expectStack = (plateUp) => ({
  plate: [0, 0, plateUp],
  'p~0w': [0, 0, r4(plateUp + step)],          // washer: one step off the plate
  'p~0': [0, 0, r4(plateUp + 1 + 2 * step)],   // screw: its own length out of the hole and two steps
  'p~0nw': [0, 0, r4(-step)],                  // nut side: away from the bar, one step
  'p~0n': [0, 0, r4(-3 * step)],               // nut: three steps
});

test('library parts come out of their holes along their axis, carried by the body they sit on', () => {
  const bodies = [bar, plt, ...stack(true)];
  assert.equal(isHardware(bodies[2]), true);
  assert.equal(isHardware(bar), false);
  assert.deepEqual(autoExplode(bodies, { gap: 2 }), expectStack(2));
});

test('without the kernel\'s host a part rides the first body its axis goes into', () => {
  assert.deepEqual(autoExplode([bar, plt, ...stack(false)], { gap: 2 }), expectStack(2));
});

test('a stack whose host body is not found stays with nothing (comes straight out where it is)', () => {
  const o = autoExplode(stack(true), { gap: 2 });
  assert.deepEqual(o['p~0nw'], [0, 0, r4(-step)]);
  assert.deepEqual(o['p~0w'], [0, 0, r4(step)]);
});

test('only the picked bodies: arranged from where the one that stays is shown now; the rest stay put', () => {
  const sub = [plt, ...stack(true)];
  const o = autoExplode(sub, { gap: 2, from: { plate: [0, 0, 5], side: [9, 9, 9] }, around: [bar] });
  // the plate keeps its offset, its washer and screw come off it; the nut side stays with the bar (no offset)
  assert.deepEqual(o, { ...expectStack(5), 'p~0nw': [0, 0, r4(-step)], 'p~0n': [0, 0, r4(-3 * step)] });
  // the bar moved by an earlier explode: the nut side travels with it
  const o2 = autoExplode(sub, { gap: 2, from: { plate: [0, 0, 5], bar: [0, -4, 0] }, around: [bar] });
  assert.deepEqual(o2['p~0n'], [0, -4, r4(-3 * step)]);
});

test('offset helpers: move, put back, scale, stacks and directions', () => {
  const o = moveOffsets({ a: [1, 0, 0] }, ['a', 'b'], [0, 0, 2]);
  assert.deepEqual(o, { a: [1, 0, 2], b: [0, 0, 2] });
  assert.deepEqual(moveOffsets(o, ['b'], [0, 0, -2]), { a: [1, 0, 2] }); // back to nothing: no entry
  assert.deepEqual(clearOffsets(o, ['a']), { b: [0, 0, 2] });
  assert.deepEqual(clearOffsets(o), {});
  assert.deepEqual(scaleOffset([2, 4, 6], 0.5), [1, 2, 3]);
  assert.equal(stackOf('ins_1~3nw'), 'ins_1~3');
  assert.equal(stackOf('ins_1~3'), 'ins_1~3');
  assert.equal(stackOf('Body7'), 'Body7');
  assert.deepEqual(DIRECTIONS['-Y'], [0, -1, 0]);
  assert.deepEqual(Object.keys(DIRECTIONS), ['+X', '-X', '+Y', '-Y', '+Z', '-Z']);
});

test('the stored arrangement is cleaned up on the way in', () => {
  const n = normExplode({ offsets: { a: [1, 2, 3], b: [0, 0, 0], c: [1, 'x', 2], d: [1, 2] }, amount: 3, trails: false, gap: -1, frames: 'apart' });
  assert.deepEqual(n, { offsets: { a: [1, 2, 3] }, amount: 1, trails: false, gap: null, frames: 'apart' });
  assert.deepEqual(normExplode(undefined), { offsets: {}, amount: 1, trails: true, gap: null, frames: 'together' });
});

// ---------------------------------------------------------------------------------------------------- app side
class FakeApp extends Emitter {
  constructor() {
    super();
    this.doc = new Doc();
    this.workspace = 'design';
    this.mode = 'model';
    this.command = null;
    const shown = [];
    this.shown = shown;
    this.vp = { bodies: new Map(), setExplode: (offsets, t, { trails }) => shown.push({ offsets, t, trails }) };
  }
  last() { return this.shown[this.shown.length - 1]; }
  editState(label, mutate) { this.doc.history.push(label); mutate(this.doc); this.doc.touch(label); this.emit('display'); }
  undo() { this.doc.history.undo(); this.emit('docRestored'); }
  redo() { this.doc.history.redo(); this.emit('docRestored'); }
  addBody(b) {
    this.vp.bodies.set(b.id, { id: b.id, kind: b.kind, meta: b.meta || {}, axis: b.axis || null, visible: b.visible !== false,
      mesh: { geometry: { boundingBox: new THREE.Box3(new THREE.Vector3(...b.bbox.min), new THREE.Vector3(...b.bbox.max)) } } });
  }
}

test('commit: one undo step, shown fully apart; the amount is a view setting that an undo leaves alone', () => {
  const app = new FakeApp();
  const ex = new Exploder(app);
  assert.equal(ex.has(), false);
  const r = ex.commit('Explode', { offsets: { a: [0, 0, 2] }, trails: true });
  assert.equal(r.first, true);
  assert.equal(app.doc.history.undoStack.length, 1);
  assert.deepEqual(app.last(), { offsets: { a: [0, 0, 2] }, t: 1, trails: true });
  ex.setAmount(0.4);
  assert.equal(app.doc.history.undoStack.length, 1, 'sliding is not an undo step');
  assert.equal(app.doc.data.explode.amount, 0.4, 'the design keeps the amount (saved with it)');
  assert.equal(app.last().t, 0.4);
  // a second change, then undo it: the amount stays where it was slid to
  ex.commit('Move Exploded Bodies', { ...ex.saved(), offsets: { a: [0, 0, 5] } });
  assert.equal(ex.amount, 1, 'a changed arrangement shows fully apart');
  ex.setAmount(0.25);
  app.undo();
  assert.deepEqual(app.last().offsets, { a: [0, 0, 2] });
  assert.equal(app.last().t, 0.25);
  assert.equal(app.doc.data.explode.amount, 0.25);
  app.undo();
  assert.equal(ex.has(), false, 'undo of the first explode: no exploded view');
  app.redo();
  assert.deepEqual(app.last(), { offsets: { a: [0, 0, 2] }, t: 0.25, trails: true });
  // the trail lines change nothing on screen but the lines: the amount stays
  ex.commit('Hide Trail Lines', { ...ex.saved(), trails: false }, { show: false });
  assert.deepEqual(app.last(), { offsets: { a: [0, 0, 2] }, t: 0.25, trails: false });
  // delete it: nothing left in the design
  ex.commit('Delete Exploded View', { ...ex.saved(), offsets: {} });
  assert.equal(app.doc.data.explode, undefined);
});

test('a command, a sketch, the flat pattern or another workspace shows the design put together', () => {
  const app = new FakeApp();
  const ex = new Exploder(app);
  ex.commit('Explode', { offsets: { a: [0, 0, 2] } });
  ex.setAmount(0.6);
  app.command = { id: 'extrude' }; app.emit('command', app.command);
  assert.equal(app.last().t, 0);
  assert.match(ex.blocked(), /command/);
  app.command = { id: EXPLODE_CMD }; app.emit('command', app.command);
  assert.equal(app.last().t, 0.6, 'the Explode command itself shows it');
  app.command = { id: 'lookAt' }; app.emit('command', app.command);
  assert.equal(app.last().t, 0.6, 'Look At only turns the camera: it stays apart');
  app.command = null; app.mode = 'sketch'; app.emit('mode', 'sketch');
  assert.equal(app.last().t, 0);
  app.mode = 'flat'; app.emit('mode', 'flat');
  assert.equal(app.last().t, 0);
  app.mode = 'model'; app.workspace = 'drawing'; app.emit('workspace', 'drawing');
  assert.equal(app.last().t, 0);
  app.workspace = 'design'; app.emit('workspace', 'design');
  assert.equal(app.last().t, 0.6);
  assert.equal(ex.blocked(), null);
});

test('the Explode command shows its working arrangement fully apart; cancel puts the design\'s back', () => {
  const app = new FakeApp();
  const ex = new Exploder(app);
  ex.commit('Explode', { offsets: { a: [0, 0, 2] } });
  ex.setAmount(0.3);
  app.command = { id: EXPLODE_CMD };
  ex.edit({ offsets: { a: [0, 0, 2], b: [1, 0, 0] } });
  assert.deepEqual(app.last(), { offsets: { a: [0, 0, 2], b: [1, 0, 0] }, t: 1, trails: true });
  assert.deepEqual(ex.saved().offsets, { a: [0, 0, 2] }, 'nothing in the design until OK');
  ex.endEdit();
  assert.deepEqual(app.last(), { offsets: { a: [0, 0, 2] }, t: 0.3, trails: true });
});

test('auto over the visible bodies, or over the picked ones with the rest keeping their offsets', () => {
  const app = new FakeApp();
  const ex = new Exploder(app);
  for (const b of [block, plate, side]) app.addBody(b);
  app.addBody({ ...box('hidden', [0, 0, -5], [1, 1, -4]), visible: false });
  assert.deepEqual(ex.auto({ gap: 2 }), { plate: [0, 0, 2], side: [2, 0, 0] });
  // only the side bracket, from an arrangement where the plate is up: it is the piece that stays, at its own offset
  assert.deepEqual(ex.auto({ ids: ['side'], gap: 2, from: { plate: [0, 0, 9], side: [3, 0, 0] } }), { plate: [0, 0, 9], side: [3, 0, 0] });
  assert.deepEqual(ex.bodies().map((b) => b.id), ['base', 'plate', 'side']);
  assert.deepEqual(ex.bodies(['hidden']).map((b) => b.id), ['hidden'], 'named bodies count even when hidden');
});

test('glide eases the amount there; a new change stops it where it is', async () => {
  const app = new FakeApp();
  const ex = new Exploder(app);
  ex.commit('Explode', { offsets: { a: [0, 0, 2] } });
  assert.equal(await ex.glide(1), false, 'already there');
  const moved = await ex.glide(0);
  assert.equal(moved, true);
  assert.equal(ex.amount, 0);
  const p = ex.glide(1);
  ex.setAmount(0.5);
  assert.equal(await p, false);
  assert.equal(ex.amount, 0.5);
});

test('loading a design takes its amount', () => {
  const app = new FakeApp();
  const ex = new Exploder(app);
  app.doc = new Doc({ ...app.doc.data, explode: { offsets: { a: [0, 0, 2] }, amount: 0.25 } });
  app.emit('docLoaded');
  assert.equal(ex.amount, 0.25);
  assert.deepEqual(app.last(), { offsets: { a: [0, 0, 2] }, t: 0.25, trails: true });
});
