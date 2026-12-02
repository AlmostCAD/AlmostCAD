// In-canvas Render (R3): the bar's words, the picture's size, and when the scene is handed to the tracer again (the same
// items and set-up: no rebuild; a material, a place, a mesh or the set-up changed: a rebuild).
import test from 'node:test';
import assert from 'node:assert/strict';
import { statusText, pictureSize, clock, sceneKey, QUALITIES } from '../src/render/incanvas.js';

test('the bar says how far it is, in words', () => {
  assert.equal(clock(7), '0:07');
  assert.equal(clock(92.4), '1:32');
  assert.equal(statusText({ state: 'rendering', samples: 37, max: 256, seconds: 14 }), 'Rendering 37 of 256 samples · 0:14');
  assert.equal(statusText({ state: 'done', samples: 300, max: 256, seconds: 62, denoised: true }), 'Done: 256 samples · 1:02 · denoised');
  assert.equal(statusText({ state: 'paused', samples: 12, max: 64, seconds: 3 }), 'Paused at 12 of 64 samples · 0:03');
  assert.equal(statusText({ state: 'building', samples: 0, max: 64, seconds: 0 }), 'Getting the scene ready…');
  assert.equal(statusText({ state: 'rendering', problem: 'No graphics card', samples: 0, max: 64, seconds: 0 }), 'No graphics card');
  assert.deepEqual(QUALITIES.map((q) => [q.id, q.samples]), [['draft', 64], ['good', 256], ['final', 1024]]);
});

test('the picture is the canvas\'s size, never more than 1920 on its longest side', () => {
  assert.deepEqual(pictureSize(1200, 700), { width: 1200, height: 700 });
  assert.deepEqual(pictureSize(3840, 2160), { width: 1920, height: 1080 });
  assert.deepEqual(pictureSize(800, 2400), { width: 640, height: 1920 });
  assert.deepEqual(pictureSize(4, 4), { width: 16, height: 16 });
});

test('the scene goes to the tracer again only when what it shows changed', () => {
  const mesh = { positions: new Float32Array(9), indices: new Uint32Array(3) };
  const items = [{ id: 'a', mesh: { ...mesh, key: mesh }, offset: [0, 0, 0], material: { color: '#888888', metalness: 1, roughness: 0.4 } }];
  const setup = { env: 'sharpHighlights', light: 1, rot: 0, bg: null, ground: { color: '#b2b2b2' }, exposure: 1 };
  const k = sceneKey(items, setup);
  assert.equal(sceneKey([{ ...items[0], mesh: { ...mesh, key: mesh } }], { ...setup }), k, 'the same mesh (by identity), material, place and set-up');
  assert.notEqual(sceneKey([{ ...items[0], material: { ...items[0].material, roughness: 0.2 } }], setup), k, 'an appearance changed');
  assert.notEqual(sceneKey([{ ...items[0], offset: [1, 0, 0] }], setup), k, 'an exploded view moved it');
  const other = { positions: new Float32Array(9), indices: new Uint32Array(3) };
  assert.notEqual(sceneKey([{ ...items[0], mesh: { ...other, key: other } }], setup), k, 'a rebuilt body (a new mesh)');
  assert.notEqual(sceneKey(items, { ...setup, rot: 0.5 }), k, 'the environment turned');
  assert.notEqual(sceneKey([], setup), k, 'a part hidden');
});
