import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DrawLayer } from '../src/view/drawlayer.js';

const stub = () => { const vp = { renders: 0, requestRender() { this.renders++; }, nav: { worldPerPixel: () => 0.5 } }; return vp; };

test('a layer is one named group in its parent', () => {
  const vp = stub(), parent = new THREE.Group();
  const d = new DrawLayer(vp, parent, { name: 'x-draw' });
  assert.equal(parent.children.length, 1);
  assert.equal(d.group.name, 'x-draw');
});

test('line with marks draws the line and a mark on each point; marks:false only the line', () => {
  const vp = stub(), d = new DrawLayer(vp, new THREE.Group());
  d.line([[0, 0, 0], [1, 0, 0], [1, 1, 0]]);
  assert.equal(d.group.children.length, 4);
  d.clear();
  d.line([[0, 0, 0], [1, 0, 0]], { marks: false, color: 0x123456 });
  assert.equal(d.group.children.length, 1);
  assert.equal(d.group.children[0].material.color.getHex(), 0x123456);
  assert.equal(d.group.children[0].userData.noPick, true);
});

test('mark is four pixels wide at the point; clear frees geometry and materials', () => {
  const vp = stub(), d = new DrawLayer(vp, new THREE.Group());
  d.mark([1, 2, 3]);
  const m = d.group.children[0];
  assert.deepEqual(m.position.toArray(), [1, 2, 3]);
  assert.equal(m.geometry.parameters.radius, 2);
  let freed = 0; m.geometry.addEventListener('dispose', () => freed++); m.material.addEventListener('dispose', () => freed++);
  d.clear();
  assert.equal(d.group.children.length, 0);
  assert.equal(freed, 2);
});

test('every drawing asks for a render; dispose clears and leaves the parent', () => {
  const vp = stub(), parent = new THREE.Group(), d = new DrawLayer(vp, parent);
  d.mark([0, 0, 0]); const n = vp.renders; assert.ok(n >= 1);
  d.dispose();
  assert.equal(parent.children.length, 0);
  assert.equal(d.group.children.length, 0);
});

// ───────────── 0.108.0: the drawing cue in a layer ─────────────
import { lineCue } from '../src/core/linecue.js';
import { legCue, legTint, turnsSquare, paintLeg3d } from '../src/view/legcue.js';

// a viewport that records what the cue asks of it: fat lines (a real one is a Line2), labels at points
function cueVp() {
  const vp = stub();
  vp.fats = []; vp.labels = [];
  vp.fatLines = (pos, color, w, o) => { const g = new THREE.Group(); g.userData = { pos, color, dashed: !!o?.dashed }; vp.fats.push(g); return g; };
  vp.addLabel = (el, at) => { const l = { el, at, rec: { el }, removed: false, remove() { this.removed = true; } }; vp.labels.push(l); return l; };
  vp.disposeObject = () => {};
  return vp;
}
import { installDom } from './fakedom.mjs';

test('DrawLayer.cue: lines go in the layer (the run-on dashed, in the tint), the symbol and the words are labels that go with clear()', async (t) => {
  const undo = installDom();
  t.after(undo);
  const vp = cueVp(), d = new DrawLayer(vp, new THREE.Group());
  const cue = lineCue([0, 0], [100, 0], { kind: 'level', unitsPerPx: 1, dims: true });
  d.cue(cue, (p) => [p[0], p[1], 5], { unitsPerPx: 1, words: { length: '8\'-4"', angle: '0°' } });
  assert.ok(vp.fats.length >= 2, 'the run-on and the dimension');
  assert.ok(vp.fats.some((f) => f.userData.dashed && f.userData.color === 0xe0533f), 'a dashed red run-on');
  assert.ok(vp.labels.some((l) => l.el.className.includes('cglyph')), 'the Horizontal symbol');
  const n = vp.labels.length;
  d.clear();
  assert.ok(vp.labels.every((l) => l.removed), `all ${n} labels removed with clear()`);
});

test('legCue: level / plumb only when the leg is exactly so; the Perpendicular symbol at a 90 degree turn', () => {
  assert.equal(legTint([0, 0], [10, 0]), '#e0533f');
  assert.equal(legTint([0, 0], [0, -10]), '#3aa655');
  assert.equal(legTint([0, 0], [10, 0.5]), null);
  assert.equal(legTint([0, 0], [10 * Math.cos(Math.PI / 2), 10]), '#3aa655', 'a 15 degree step to 90 leaves float dust: still plumb');
  assert.equal(turnsSquare([0, 0], [0, 10], [5, 0]), true);
  assert.equal(turnsSquare([0, 0], [7, 7], [5, 0]), false);
  const free = legCue([0, 0], [100, 40], { unitsPerPx: 1, fmt: (L) => `${Math.round(L)}"` });
  assert.equal(free.tint, null);
  assert.equal(free.cue.glyph, null);
  assert.equal(free.words.length, '108"');
  assert.ok(Math.abs(parseFloat(free.words.angle) - 21.8) < 0.1);
  const sq = legCue([0, 0], [0, 100], { prev: [50, 0], unitsPerPx: 1 });
  assert.equal(sq.tint, '#3aa655');
  assert.equal(sq.cue.glyph.kind, 'vertical');
  assert.equal(sq.extra.glyph.kind, 'perpendicular', 'a plumb leg after a level one: both symbols');
  const only = legCue([0, 0], [70, 70], { prev: [70, -70], unitsPerPx: 1 });
  assert.equal(only.tint, null);
  assert.equal(only.cue.glyph.kind, 'perpendicular');
  assert.equal(only.extra, null);
  const near = legCue([0, 0], [100, 0], { unitsPerPx: 1, view: { min: [-50, -50], max: [400, 50] } });
  assert.ok(near.cue.lines.some((l) => l.role === 'run' && Math.abs(l.pts[1][0] - 400) < 1e-6), 'the run-on stops at the view\'s edge');
});

test('paintLeg3d: the Perpendicular symbol comes with the layer\'s clear() too', async (t) => {
  const undo = installDom();
  t.after(undo);
  const vp = cueVp(), d = new DrawLayer(vp, new THREE.Group());
  paintLeg3d(d, legCue([0, 0], [0, 100], { prev: [50, 0], unitsPerPx: 1 }), { z: 1, unitsPerPx: 1 });
  assert.equal(vp.labels.filter((l) => l.el.className.includes('cglyph')).length, 2);
  d.clear();
  assert.ok(vp.labels.every((l) => l.removed));
});
