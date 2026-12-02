// 0.113.0 (c113s): sketch Text - the TrueType reader's glyph outlines, the text laid out (single line and multi-line in
// its frame: alignment, fit, height from a parameter, angle, spacing), its letters as closed profiles with the holes of
// o, e, 8 right, a click on one letter picking the whole text, the geometry engine's bodies, Explode Text, copies, the
// single-stroke shop font, and a save and reopen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFont } from '../src/jdtakeoff/engine/truetype.js';
import { initSolver, solveSketch, syncTexts } from '../src/sketch/solver.js';
import { newSketchData, addPoint, profileCurves, deleteEntities, curvePolylines, closestOnCurve } from '../src/sketch/model.js';
import { makeText, updateText, explodeText, textOptions } from '../src/sketch/textmake.js';
import { shapeText, textFrame, textArrange, insideText, textProfileGroup, textCurves, STROKE_FONT } from '../src/sketch/textshape.js';
import { copyEntities, mirrorEntities, applyConstraint } from '../src/sketch/ops.js';
import { findRegions } from '../src/sketch/profiles.js';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { Doc } from '../src/doc/document.js';

await initSolver(fileURLToPath(new URL('../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm', import.meta.url)));
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const fontFile = (n) => fs.readFileSync(new URL(`../node_modules/pdfjs-dist/standard_fonts/LiberationSans-${n}.ttf`, import.meta.url));
const REG = { ttf: readFont(fontFile('Regular')), italicMade: false };
const BOLD = { ttf: readFont(fontFile('Bold')), italicMade: false };
const STROKE = { stroke: true };
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

const inkOf = (sk, id) => findRegions(profileCurves(sk)).filter((r) => insideText(sk, sk.ents[id], r.sample));

test('the TrueType reader gives a glyph\'s contours: o has two, a composite (é) its parts placed', () => {
  const t = REG.ttf;
  const gid = (ch) => t.cmaps.find((c) => c.platform === 3 && c.encoding === 1).map.get(ch.codePointAt(0));
  assert.equal(t.glyphContours(gid('o')).length, 2);
  assert.equal(t.glyphContours(gid('l')).length, 1);
  assert.equal(t.glyphContours(gid('8')).length, 3);
  const e = t.glyphContours(gid('é'));
  assert.ok(e.length >= 3, 'the e and its accent');
  assert.ok(t.descender < 0 && t.ascender > 0);
  assert.equal(t.glyphContours(9999999).length, 0, 'no such glyph: nothing, no throw');
});

test('the text laid out: a capital is one height tall; spacing widens it; bold is wider; the stroke font is open strokes', () => {
  const s = shapeText(REG, { text: 'HI' });
  const ys = s.lines[0].contours.flatMap((c) => [c.s[1], ...c.segs.map((g) => g.b[1])]);
  assert.ok(near(Math.max(...ys), 1, 0.02) && near(Math.min(...ys), 0, 0.02), 'H and I stand 1 capital height on the baseline');
  const w0 = s.lines[0].w, w1 = shapeText(REG, { text: 'HI', spacing: 50 }).lines[0].w;
  assert.ok(near(w1 - w0, 0.5, 1e-4), 'one gap of half the height');
  assert.notDeepEqual(shapeText(BOLD, { text: 'HI' }).lines[0].contours, s.lines[0].contours, 'bold has letters of its own');
  const m = shapeText(REG, { text: 'A\nBC', mode: 'multi' });
  assert.equal(m.lines.length, 2);
  assert.equal(shapeText(REG, { text: 'A\nBC' }).lines.length, 1, 'a single line keeps one line');
  const st = shapeText(STROKE, { text: 'LT' });
  assert.equal(st.lines[0].contours.length, 0);
  assert.equal(st.lines[0].strokes.length, 3);
  const lean = shapeText(STROKE, { text: 'I', italicMade: true });
  assert.ok(lean.lines[0].strokes[0][0] !== shapeText(STROKE, { text: 'I' }).lines[0].strokes[0][0] || lean.lines[0].strokes.some((s, i) => s[2] !== shapeText(STROKE, { text: 'I' }).lines[0].strokes[i][2]), 'a made italic leans');
});

test('a single-line text: its frame fits its letters, follows a height parameter and turns with the angle', () => {
  const sk = newSketchData();
  const id = makeText(sk, { text: 'AB', height: 0.5, at: [1, 1] }, REG, { hp: 'H' });
  const e = sk.ents[id];
  let fr = textFrame(sk, e);
  assert.ok(near(fr.W, e.shape.lines[0].w * 0.5, 1e-9) && near(fr.H, (1 + e.shape.desc) * 0.5, 1e-9));
  assert.deepEqual(fr.o, [1, 1]);
  syncTexts(sk, (d) => (d.param === 'H' ? 1 : NaN));
  fr = textFrame(sk, e);
  assert.equal(e.h, 1);
  assert.ok(near(fr.W, e.shape.lines[0].w, 1e-9), 'the frame grew with the height');
  updateText(sk, id, { angle: 90 }, REG);
  fr = textFrame(sk, e);
  assert.ok(near(fr.X[0], 0, 1e-9) && near(fr.X[1], 1, 1e-9), 'the text reads upward');
  assert.equal(textOptions(sk, id).angle, 90);
  // the frame is four construction lines kept square
  assert.equal(e.frame.length, 4);
  assert.ok(e.frame.every((l) => sk.ents[l].cons));
  assert.ok(solveSketch(sk, (d) => (d.param === 'H' ? 1 : NaN)).ok);
  assert.throws(() => makeText(sk, { text: '  ', at: [0, 0] }, REG), /Type the text/);
  assert.throws(() => makeText(sk, { text: 'x', height: 0, at: [0, 0] }, REG), /height/);
});

test('a multi-line text in its frame: left / center / right, top / middle / bottom, and Fit to Frame shrinks it', () => {
  const sk = newSketchData();
  const id = makeText(sk, { mode: 'multi', text: 'AB\nC', height: 0.5, at: [0, 0], corner2: [10, 4], align: 'center', valign: 'middle' }, REG);
  const e = sk.ents[id];
  const fr = textFrame(sk, e);
  assert.ok(near(fr.W, 10) && near(fr.H, 4));
  let A = textArrange(e, fr);
  assert.equal(A.k, 1);
  assert.ok(near(A.rows[0].x0, (10 - e.shape.lines[0].w * 0.5) / 2, 1e-9));
  updateText(sk, id, { align: 'right', valign: 'top' }, REG);
  A = textArrange(e, fr);
  assert.ok(near(A.rows[1].x0, 10 - e.shape.lines[1].w * 0.5, 1e-9));
  assert.ok(near(A.rows[0].y0, 4 - 0.5, 1e-9), 'the first capital touches the top');
  updateText(sk, id, { height: 5 }, REG);
  A = textArrange(e, fr);
  assert.ok(A.k < 1, 'shrunk to fit');
  const all = curvePolylines(sk, id).flat();
  assert.ok(all.every((p) => p[0] >= -1e-6 && p[0] <= 10 + 1e-6), 'inside its frame');
  updateText(sk, id, { fit: false }, REG);
  assert.equal(textArrange(e, fr).k, 1);
  assert.throws(() => makeText(sk, { mode: 'multi', text: 'x', at: [0, 0], corner2: [5, 0] }, REG), /no width or no height/);
});

test('letters make closed profiles with their holes; a click on one letter picks every letter, never a hole', () => {
  const sk = newSketchData();
  const id = makeText(sk, { text: 'Oe8', height: 1, at: [0, 0] }, REG);
  const regions = findRegions(profileCurves(sk));
  const ink = regions.filter((r) => insideText(sk, sk.ents[id], r.sample));
  assert.equal(ink.length, 3);
  assert.deepEqual(ink.map((r) => r.holes.length).sort(), [1, 1, 2]);
  const holes = regions.filter((r) => !insideText(sk, sk.ents[id], r.sample));
  assert.equal(holes.length, 4, 'the counters of O, e and 8 are profiles of their own');
  const grp = textProfileGroup(sk, regions, ink[0]);
  assert.equal(grp.length, 3);
  assert.equal(textProfileGroup(sk, regions, holes[0]), null);
  assert.ok(textCurves(sk, id).some((c) => c.smooth), 'curved edges go to the engine smooth');
  assert.ok(closestOnCurve(sk, id, [0.05, 0.5]).d < 0.2, 'the text can be picked by its letters');
});

test('the geometry engine: the letters extrude to valid bodies of their area times the depth', async () => {
  const sk = newSketchData();
  const id = makeText(sk, { text: 'Re', height: 1, at: [0, 0] }, REG);
  const ink = inkOf(sk, id);
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: { id: 'x', type: 'extrude', profiles: ink.map((region) => ({ frame: ORIGIN_FRAMES.XY, region })), mode: 'one', ext1: 'distance', d1: 0.25, op: 'new' } });
  const area = ink.reduce((s, r) => s + r.area, 0);
  let vol = 0, n = 0;
  for (const b of ['x', 'x~1', 'x~2']) {
    try { const mp = handlers.massProps({ index: 0, bodyId: b }); vol += mp.volume; n++; assert.equal(handlers.checkBody({ index: 0, bodyId: b }).valid, true); } catch { /* fewer bodies */ }
  }
  assert.ok(n >= 1);
  const st = handlers.stats().gate;
  assert.equal(st.bad, 0);
  if (n === ink.length) assert.ok(near(vol, area * 0.25, area * 0.25 * 3e-3), `volume ${vol} vs ${area * 0.25}`);
});

test('Explode Text: lines and conic curves (Rho 0.5) with shared corners; the same profiles; the text, its frame and its height go', () => {
  const sk = newSketchData();
  const id = makeText(sk, { text: 'a', height: 1, at: [0, 0] }, REG, { hp: 'H' });
  const before = inkOf(sk, id).map((r) => r.area);
  const r = explodeText(sk, id);
  assert.deepEqual(r.removedParams, ['H']);
  assert.equal(sk.ents[id], undefined);
  const kinds = new Set(r.ids.map((x) => sk.ents[x].t));
  assert.deepEqual([...kinds].sort(), ['conic', 'line']);
  assert.ok(r.ids.filter((x) => sk.ents[x].t === 'conic').every((x) => sk.ents[x].rho === 0.5));
  const after = findRegions(profileCurves(sk));
  const big = after.reduce((m, q) => (q.area > m.area ? q : m));
  assert.ok(near(big.area, before[0], before[0] * 2e-3), 'the a as it was');
  assert.equal(Object.values(sk.ents).filter((e) => e.t === 'line' && e.cons).length, 0, 'its frame is gone');
  // the single-stroke font explodes to lines
  const s2 = newSketchData();
  const t2 = makeText(s2, { text: 'T', family: STROKE_FONT, at: [0, 0] }, STROKE);
  const r2 = explodeText(s2, t2);
  assert.ok(r2.ids.length >= 2 && r2.ids.every((x) => s2.ents[x].t === 'line'));
});

test('copies and deletes: a copy brings its frame and keeps its own height; a mirror reads backwards; delete takes the frame and the height parameter', () => {
  const sk = newSketchData();
  const id = makeText(sk, { text: 'F', height: 1, at: [0, 0] }, REG, { hp: 'H' });
  const { map } = copyEntities(sk, [id], (p) => [p[0] + 5, p[1]]);
  const c = sk.ents[map.get(id)];
  assert.equal(c.t, 'text'); assert.equal(c.hp, undefined); assert.equal(c.frame.length, 4);
  assert.ok(c.frame.every((l) => sk.ents[l]?.t === 'line'));
  const axis = addPoint(sk, -1, -5), ax2 = addPoint(sk, -1, 5);
  const L = Object.keys(sk.ents).length;
  const lid = `l${L + 100}`;
  sk.ents[lid] = { t: 'line', p1: axis, p2: ax2, cons: false };
  const out = mirrorEntities(sk, [id], lid);
  const m = sk.ents[out[0]];
  const fr = textFrame(sk, m);
  assert.ok(near(fr.X[0], -1, 1e-9), 'a mirrored text reads the other way');
  const r = deleteEntities(sk, [id]);
  assert.deepEqual(r.removedParams, ['H']);
  assert.equal(applyConstraint(sk, 'parallel', [map.get(id), lid]).ok, false, 'text takes no constraints of its own');
});

test('the single-stroke font: open strokes, no profiles, for marking', () => {
  const sk = newSketchData();
  const id = makeText(sk, { text: 'LT-7', family: STROKE_FONT, height: 0.5, at: [0, 0] }, STROKE);
  assert.equal(sk.ents[id].stroke, true);
  assert.equal(findRegions(profileCurves(sk)).length, 0);
  assert.ok(textCurves(sk, id).every((c) => c.type === 'line'));
  assert.ok(curvePolylines(sk, id).length >= 4);
});

test('save and reopen: the text\'s letters are saved with it (they read the same without the font)', () => {
  const doc = new Doc();
  const sk = newSketchData();
  makeText(sk, { mode: 'multi', text: 'SHOP\n12', height: 0.75, at: [0, 0], corner2: [6, 3], align: 'center' }, REG);
  doc.data.features.push({ id: 'sketch_t', type: 'sketch', name: 'Sketch1', plane: { kind: 'origin', name: 'XY' }, sk });
  const back = Doc.parse(doc.serialize()).data.features[0].sk;
  assert.deepEqual(back, JSON.parse(JSON.stringify(sk)));
  const k = (s) => findRegions(profileCurves(s)).map((r) => [r.key, r.area.toFixed(9)]);
  assert.deepEqual(k(back), k(sk));
});

test('wiring: the Text dialog\'s fields, Explode Text, the fonts from the host, the profile pick of a whole text', () => {
  const cmd = read('src/commands/sketch113.js');
  for (const f of ["'Type'", "'Text'", "'Font'", "'Bold'", "'Italic'", "'Height'", "'Character Spacing'", "'Angle'", "'Horizontal Alignment'", "'Vertical Alignment'", "'Fit to Frame'"]) assert.ok(cmd.includes(f), f);
  assert.match(read('src/io/host.js'), /'sketchFonts', 'sketchFontRead'/);
  assert.match(read('electron/preload.cjs'), /sketchFonts: \(\) => invoke\('sketch:fonts:list'\)/);
  assert.match(read('electron/main.cjs'), /handle\('sketch:fonts:read'/);
  assert.match(read('src/commands/feature.js'), /pickGroup\(sel, it\.group\)/);
  assert.match(read('src/sketch/render.js'), /textProfileGroup/);
});
