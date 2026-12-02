// src/jdtakeoff/ui/layerdraw.js: the sheet drawn by layer (a canvas stand-in counts what is drawn) and what a click hits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawLayers, hitLayers, LAYER_COLORS } from '../src/jdtakeoff/ui/layerdraw.js';
import { LAYER_INDEX, LAYER_IDS } from '../src/jdtakeoff/engine/layers.js';

/** A page with a wall (grey), a supply duct line, a white mask fill, a word. */
function layered({ hidden = [], colour = false } = {}) {
  const pg = {
    view: [0, 0, 200, 100], images: [{ x0: 150, y0: 10, x1: 190, y1: 40 }],
    paths: [
      { s: 0, n: 1, c0: 0, nc: 0, closed: false, paint: 's', w: 0.24, color: '#979797', fill: null, dash: null },
      { s: 1, n: 1, c0: 0, nc: 0, closed: false, paint: 's', w: 1.2, color: '#000000', fill: null, dash: true },
      { s: 2, n: 4, c0: 0, nc: 0, closed: true, paint: 'f', w: 0, color: null, fill: '#ffffff', dash: null },
      { s: 6, n: 0, c0: 0, nc: 1, closed: false, paint: 's', w: 0.24, color: '#979797', fill: null, dash: null },
    ],
    segs: [
      { x1: 10, y1: 10, x2: 100, y2: 10, p: 0 }, { x1: 10, y1: 50, x2: 100, y2: 50, p: 1 },
      { x1: 20, y1: 70, x2: 40, y2: 70, p: 2 }, { x1: 40, y1: 70, x2: 40, y2: 80, p: 2 }, { x1: 40, y1: 80, x2: 20, y2: 80, p: 2 }, { x1: 20, y1: 80, x2: 20, y2: 70, p: 2 },
    ],
    curves: [{ q: [120, 60, 130, 70, 140, 70, 150, 60], p: 3 }],
  };
  const words = [{ t: 'OFFICE', x0: 20, y0: 70, x1: 40, y1: 76, cx: 30, cy: 73, size: 6, ang: 0 }];
  const C = (id) => LAYER_INDEX.get(id);
  return { pg, words, cls: { paths: Uint8Array.from([C('arch.wall'), C('duct.SA'), C('hatch.mask'), C('arch.door')]), words: Uint8Array.from([C('tag.room')]), glyphs: new Uint8Array(0) }, hidden: new Set(hidden), colour };
}

/** A 2D context stand-in that counts strokes, fills and texts and keeps the styles used. */
function fakeCtx() {
  const log = { strokes: 0, fills: 0, texts: [], strokeStyles: [], fillStyles: [], dashes: [], transforms: [] };
  const ctx = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, bezierCurveTo() {}, translate() {}, rotate() {}, scale() {},
    setTransform(...a) { log.transforms.push(a); }, fillRect() {}, strokeRect() { log.strokes++; },
    stroke() { log.strokes++; log.strokeStyles.push(ctx.strokeStyle); }, fill() { log.fills++; log.fillStyles.push(ctx.fillStyle); },
    setLineDash(d) { log.dashes.push(d); }, measureText(t) { return { width: t.length * 3 }; }, fillText(t) { log.texts.push(t); },
  };
  return { ctx, log };
}
const T = { transform: [2, 0, 0, -2, 0, 200], w: 400, h: 200 };

test('a clip: only what is in the part drawn is drawn', () => {
  const { ctx, log } = fakeCtx();
  const ld = layered();
  ld.boxes = Float32Array.from([10, 10, 100, 10, 10, 50, 100, 50, 20, 70, 40, 80, 120, 60, 150, 70]);
  drawLayers(ctx, ld, { ...T, clip: [0, 0, 60, 30] });
  assert.equal(log.strokes, 1 + 1, 'the wall alone (and the picture box: no clip on those)');
  assert.equal(log.fills, 0);
  assert.deepEqual(log.texts, []);
});

test('a path painted both ways is filled then stroked, in the page\'s own order', () => {
  const { ctx, log } = fakeCtx();
  const ld = layered();
  ld.pg.paths[2].paint = 'b';
  ld.pg.paths[2].color = '#123456';
  drawLayers(ctx, ld, T);
  assert.equal(log.fills, 1);
  assert.equal(log.strokes, 4 + 1);
  assert.ok(log.strokeStyles.includes('#123456'));
});

test('every layer shown: every line, fill, word and picture is drawn in its own pen', () => {
  const { ctx, log } = fakeCtx();
  drawLayers(ctx, layered(), T);
  assert.equal(log.strokes, 3 + 1, 'three stroked paths and the picture\'s box');
  assert.equal(log.fills, 1);
  assert.deepEqual(log.texts, ['OFFICE']);
  assert.ok(log.strokeStyles.includes('#979797') && log.strokeStyles.includes('#000000'));
  assert.deepEqual(log.fillStyles, ['#ffffff']);
  assert.ok(log.dashes.some((d) => Array.isArray(d) && d.length === 2 && d[0] > 0), 'the dashed line keeps its dash (a pattern from its width)');
  assert.deepEqual(log.transforms[1], [2, 0, 0, -2, 0, 200], 'the viewport transform, less the offset');
});

test('a hidden layer is not drawn (a hidden parent takes its children)', () => {
  const { ctx, log } = fakeCtx();
  drawLayers(ctx, layered({ hidden: ['arch', 'tag.room', 'image'] }), T);
  assert.equal(log.strokes, 1, 'the duct alone');
  assert.deepEqual(log.texts, []);
  assert.equal(log.fills, 1);
});

test('coloured by layer: each line in its layer\'s colour, a white mask kept white', () => {
  const { ctx, log } = fakeCtx();
  drawLayers(ctx, layered({ colour: true }), T);
  assert.ok(log.strokeStyles.includes(LAYER_COLORS['duct.SA']));
  assert.ok(log.strokeStyles.includes(LAYER_COLORS['arch.wall']));
  assert.deepEqual(log.fillStyles, ['#ffffff']);
  assert.ok(Object.keys(LAYER_COLORS).length >= LAYER_IDS.length - 2, 'every class has a colour');
  for (const id of LAYER_IDS) assert.ok(LAYER_COLORS[id], `a colour for ${id}`);
});

test('hitLayers: a word over a line wins, a line within its width and the tolerance, a curve by its samples, a hidden one never', () => {
  const ld = layered();
  assert.deepEqual(hitLayers(ld, 30, 73, 2), { kind: 'word', i: 0, cls: 'tag.room' });
  assert.deepEqual(hitLayers(ld, 50, 10.5, 1), { kind: 'path', i: 0, cls: 'arch.wall' });
  assert.deepEqual(hitLayers(ld, 50, 51, 1), { kind: 'path', i: 1, cls: 'duct.SA' });
  assert.deepEqual(hitLayers(ld, 135, 67, 2), { kind: 'path', i: 3, cls: 'arch.door' });
  assert.equal(hitLayers(ld, 50, 30, 2), null);
  assert.equal(hitLayers(layered({ hidden: ['duct'] }), 50, 51, 1), null);
});
