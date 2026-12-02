// Window frame math (src/ui/winframe.js): resizing from any edge or corner, and where a window may be moved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resizeRect, clampMove } from '../src/ui/winframe.js';

const area = { w: 1000, h: 600 };
const min = { w: 240, h: 120 };
const r0 = { x: 100, y: 50, w: 400, h: 300 };

test('resize from the right and bottom: the left and top stay put', () => {
  assert.deepEqual(resizeRect('e', r0, 50, 999, min, area), { x: 100, y: 50, w: 450, h: 300 });
  assert.deepEqual(resizeRect('s', r0, 999, 40, min, area), { x: 100, y: 50, w: 400, h: 340 });
  assert.deepEqual(resizeRect('se', r0, -30, -20, min, area), { x: 100, y: 50, w: 370, h: 280 });
});

test('resize from the left and top: the right and bottom stay put', () => {
  assert.deepEqual(resizeRect('w', r0, -40, 0, min, area), { x: 60, y: 50, w: 440, h: 300 });
  assert.deepEqual(resizeRect('n', r0, 0, 20, min, area), { x: 100, y: 70, w: 400, h: 280 });
  const r = resizeRect('nw', r0, 30, -10, min, area);
  assert.equal(r.x + r.w, 500);
  assert.equal(r.y + r.h, 350);
});

test('never under the minimum size', () => {
  assert.equal(resizeRect('e', r0, -1000, 0, min, area).w, 240);
  const w = resizeRect('w', r0, 1000, 0, min, area);
  assert.equal(w.w, 240);
  assert.equal(w.x + w.w, 500, 'the right edge stays');
  const n = resizeRect('n', r0, 0, 1000, min, area);
  assert.equal(n.h, 120);
  assert.equal(n.y + n.h, 350);
});

test('never past the edges of the screen', () => {
  assert.equal(resizeRect('e', r0, 5000, 0, min, area).w, 900, 'right edge stops at the screen');
  assert.equal(resizeRect('s', r0, 0, 5000, min, area).h, 550);
  assert.deepEqual(resizeRect('w', r0, -5000, 0, min, area), { x: 0, y: 50, w: 500, h: 300 });
  assert.deepEqual(resizeRect('n', r0, 0, -5000, min, area), { x: 100, y: 0, w: 400, h: 350 });
});

test('a screen smaller than the minimum: the window takes the whole screen', () => {
  const tiny = { w: 200, h: 100 };
  const r = resizeRect('se', { x: 0, y: 0, w: 150, h: 80 }, -500, -500, min, tiny);
  assert.deepEqual(r, { x: 0, y: 0, w: 200, h: 100 });
});

test('moving keeps the title bar on screen', () => {
  assert.deepEqual(clampMove({ x: -1000, y: -50, w: 400, h: 300 }, area, 30), { x: -340, y: 0 });
  assert.deepEqual(clampMove({ x: 5000, y: 5000, w: 400, h: 300 }, area, 30), { x: 940, y: 570 });
  assert.deepEqual(clampMove({ x: 300, y: 200, w: 400, h: 300 }, area, 30), { x: 300, y: 200 });
});
