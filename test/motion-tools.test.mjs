// The motion tools of round 9: the Motion Chart's numbers (src/motion/chart.js), Record Animation's plan and its GIF
// writer (src/core/gif.js, read back here by a small GIF reader written for the test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartData, niceTicks } from '../src/motion/chart.js';
import { recordPlan, MAX_FRAMES } from '../src/motion/record.js';
import { encodeGIF, lzw } from '../src/core/gif.js';

const near = (a, b, tol = 1e-9, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);
const ev = (expr) => parseFloat(expr);

test('chartData: positions through the steps\' starts and ends, speeds held between them', () => {
  // X 0 -> 10 in the first half, then A 0 -> 90 deg with X back to 4 at the same time (with previous); 4 s
  const study = { name: 'S', seconds: 4, steps: [
    { param: 'X', from: '0', to: '10', share: 1 },
    { param: 'A', from: '0', to: '90', share: 1 },
    { param: 'X', from: '10', to: '4', share: 1, withPrev: true },
  ] };
  const d = chartData(study, ev, { labels: { X: 'X', A: 'A' }, kinds: { X: 'length', A: 'angle' } });
  assert.deepEqual(d.breaks, [0, 0.5, 1]);
  const [x, a] = d.series;
  assert.deepEqual([x.param, a.param, a.kind], ['X', 'A', 'angle']);
  assert.deepEqual(x.pos, [[0, 0], [2, 10], [4, 4]]);
  assert.deepEqual(a.pos, [[0, 0], [2, 0], [4, 90]]);
  assert.deepEqual(x.speed, [[0, 5], [2, 5], [2, -3], [4, -3]], 'in / s, as steps');
  assert.deepEqual([x.min, x.max, x.smin, x.smax], [0, 10, -3, 5]);
  assert.deepEqual([a.smin, a.smax], [0, 45]);
});

test('niceTicks: round values', () => {
  assert.deepEqual(niceTicks(0, 10, 4), [0, 5, 10]);
  assert.deepEqual(niceTicks(0, 4, 6), [0, 1, 2, 3, 4]);
  assert.deepEqual(niceTicks(-3, 5, 3), [0, 5]);
  assert.deepEqual(niceTicks(-3, 5, 5), [-2, 0, 2, 4]);
  assert.deepEqual(niceTicks(2, 2), [2]);
});

test('recordPlan: frames in the study\'s seconds, the canvas\'s proportions, even sizes, a limit', () => {
  assert.deepEqual(recordPlan(4, 15, 640, 1.6), { frames: 61, width: 640, height: 400, delay: 7 });
  assert.equal(recordPlan(600, 30, 641, 1.5).frames, MAX_FRAMES);
  assert.equal(recordPlan(0.01, 10, 480, 2).frames, 2);
});

/** A small GIF reader: [{x, y, w, h, delay, transparent, indices}] and the global palette. */
function readGIF(b) {
  let i = 0;
  const u16 = () => { const v = b[i] | (b[i + 1] << 8); i += 2; return v; };
  assert.equal(String.fromCharCode(...b.slice(0, 6)), 'GIF89a'); i = 6;
  const width = u16(), height = u16();
  const flags = b[i]; i += 3;
  const gsize = 2 << (flags & 7);
  const palette = [];
  for (let k = 0; k < gsize; k++) { palette.push([b[i], b[i + 1], b[i + 2]]); i += 3; }
  const frames = [];
  let gce = null, loop = null;
  for (;;) {
    const t = b[i++];
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = b[i++];
      const blocks = [];
      for (let n = b[i++]; n; n = b[i++]) { blocks.push(b.slice(i, i + n)); i += n; }
      if (label === 0xf9) gce = { delay: blocks[0][1] | (blocks[0][2] << 8), transparent: blocks[0][0] & 1 ? blocks[0][3] : null, disposal: (blocks[0][0] >> 2) & 7 };
      if (label === 0xff && String.fromCharCode(...blocks[0]) === 'NETSCAPE2.0') loop = blocks[1][1] | (blocks[1][2] << 8);
      continue;
    }
    assert.equal(t, 0x2c, 'an image');
    const x = u16(), y = u16(), w = u16(), h = u16(); i++;
    const min = b[i++];
    const data = [];
    for (let n = b[i++]; n; n = b[i++]) { for (let k = 0; k < n; k++) data.push(b[i + k]); i += n; }
    frames.push({ x, y, w, h, ...gce, indices: unlzw(data, min, w * h) });
  }
  return { width, height, palette, frames, loop };
}
function unlzw(data, min, count) {
  const clear = 1 << min, eoi = clear + 1;
  let size = min + 1, dict = [], next = eoi + 1, prev = null;
  const reset = () => { dict = []; for (let k = 0; k < clear; k++) dict[k] = [k]; size = min + 1; next = eoi + 1; prev = null; };
  reset();
  const out = [];
  let bit = 0;
  const read = () => { let v = 0; for (let k = 0; k < size; k++, bit++) v |= ((data[bit >> 3] >> (bit & 7)) & 1) << k; return v; };
  for (;;) {
    const code = read();
    if (code === clear) { reset(); continue; }
    if (code === eoi) break;
    let entry;
    if (dict[code]) entry = dict[code];
    else if (code === next && prev) entry = [...prev, prev[0]];
    else throw new Error(`bad code ${code}`);
    out.push(...entry);
    if (prev && next < 4096) { dict[next++] = [...prev, entry[0]]; if (next === (1 << size) && size < 12) size++; }
    prev = entry;
  }
  assert.equal(out.length, count, 'every pixel');
  return out;
}

test('encodeGIF: read back, the first frame whole, then only the box that changed, see-through where nothing did', () => {
  const W = 40, H = 24, frames = [];
  for (let k = 0; k < 3; k++) {
    const rgba = new Uint8Array(W * H * 4).fill(255);
    for (let y = 8; y < 16; y++) for (let x = 4 + k * 10; x < 12 + k * 10; x++) { const j = (y * W + x) * 4; rgba[j] = 220; rgba[j + 1] = 40; rgba[j + 2] = 30; }
    frames.push({ rgba, delay: 10 });
  }
  frames.push({ rgba: frames[2].rgba, delay: 50 }); // nothing changes: the time is held
  const g = readGIF(encodeGIF({ width: W, height: H, frames }));
  assert.deepEqual([g.width, g.height, g.loop, g.frames.length], [W, H, 0, 4]);
  const [f0, f1, , f3] = g.frames;
  assert.deepEqual([f0.x, f0.y, f0.w, f0.h, f0.transparent], [0, 0, W, H, null]);
  assert.deepEqual([f1.x, f1.y, f1.w, f1.h], [4, 8, 18, 8], 'the box the red block left and went to');
  assert.equal(f1.transparent, 255);
  assert.equal(f1.disposal, 1);
  assert.deepEqual([f3.w, f3.h, f3.delay], [1, 1, 50]);
  // the colours come back: white round the red block
  const col = (f, x, y) => g.palette[f.indices[(y - f.y) * f.w + (x - f.x)]];
  assert.deepEqual(col(f0, 0, 0), [255, 255, 255]);
  const red = col(f0, 6, 10);
  assert.ok(Math.abs(red[0] - 220) <= 8 && Math.abs(red[1] - 40) <= 8 && Math.abs(red[2] - 30) <= 8, `red ${red}`);
  assert.equal(f1.indices[(10 - 8) * 18 + (20 - 4)], f0.indices[10 * W + 6], 'the block where it moved to');
});

test('lzw: past 4096 codes (a clear code and the sizes start again) reads back', () => {
  const idx = Array.from({ length: 30000 }, (_, k) => (k * 7919 + (k >> 3)) % 251);
  const blocks = lzw(idx, 8);
  const data = [];
  for (let i = 0; blocks[i]; i += blocks[i] + 1) data.push(...blocks.slice(i + 1, i + 1 + blocks[i]));
  assert.deepEqual(unlzw(data, 8, idx.length), idx);
});
