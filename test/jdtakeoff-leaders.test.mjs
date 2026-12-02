// Size tags and the pen the ducts are drawn in, round three (engine 1.10). Some sets draw their tags' leaders in a mid
// pen (0.54 pt under a 1.7 pt duct pen) and end them in an arrowhead a few points short of the duct; a tag read by OCR
// has a box that may stop short of its leader; a pipe's size ("3/4"") is no flat oval duct; and a plan whose
// architecture is drawn line by line in finer pens has its ducts in a smaller share of its lines. Made-up geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sizeLabel, sizeLabelsOf, leaderOfLabel, arrowTip, ductSegs, labelLeaders, onLeaders } from '../src/jdtakeoff/engine/ducts.js';
import { midLeaderPen } from '../src/jdtakeoff/engine/index.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';

test('a fraction is a pipe size or a scale, not a flat oval duct', () => {
  for (const t of ['3/4"', '3/4" HR (G)', '3/16"', '1/2"', '3/8" THICK']) assert.equal(sizeLabel(t), null, t);
  assert.deepEqual(sizeLabel('24/12 SA'), { shape: 'oval', w: 24, d: 12, sys: 'SA' });
  assert.deepEqual(sizeLabel('12"/10"'), { shape: 'oval', w: 12, d: 10, sys: null });
  assert.deepEqual(sizeLabel('14x10'), { shape: 'rect', w: 14, d: 10, sys: null });
});

test('the duct pen: a tenth of the long lines in 30 or more, under architecture drawn in finer pens', () => {
  const paths = [], segs = [];
  const pen = (w) => { paths.push({ paint: 's', w, color: '#000000' }); return paths.length - 1; };
  const lines = (p, n, len, y0) => { for (let i = 0; i < n; i++) segs.push({ x1: 100, y1: y0 + 3 * i, x2: 100 + len, y2: y0 + 3 * i, p }); };
  lines(pen(0.25), 60, 600, 100); // walls: 36,000 points of line
  lines(pen(0.35), 40, 500, 400); // doors, casework, existing ductwork: 20,000
  lines(pen(1.25), 40, 220, 600); // the new ductwork: 8,800 (13%), in 40 lines
  lines(pen(1.8), 3, 300, 800); // a match line, heavier: 900 (1%), in 3 lines
  const pg = { view: [0, 0, 3000, 2000], paths, segs };
  const { width, segs: kept } = ductSegs(pg, [0, 0, 3000, 2000]);
  assert.equal(width, 1.25);
  assert.ok(kept.every((s) => paths[s.p].w >= 1.2), 'the finer pens are no ducts');
  // with only 20 lines of the heavy pen it is a few marks, not the ducts: the finer pen is taken, as before
  const few = { ...pg, segs: segs.filter((s) => paths[s.p].w !== 1.25 || s.y1 < 660) };
  assert.equal(ductSegs(few, [0, 0, 3000, 2000]).width, 0.35);
});

test('an arrowhead at a leader\'s end: the tip; a dot drawn round the end is no arrowhead', () => {
  const segs = [];
  // a filled triangle ahead of (100, 100) going right: base at x 100, tip at x 106
  segs.push({ x1: 100, y1: 98.5, x2: 100, y2: 101.5, p: 1 }, { x1: 100, y1: 101.5, x2: 106, y2: 100, p: 1 }, { x1: 106, y1: 100, x2: 100, y2: 98.5, p: 1 });
  let index = new SegIndex(segs);
  assert.deepEqual(arrowTip([100, 100], [1, 0], segs, index).map((v) => Math.round(v * 10) / 10), [106, 100]);
  // a dot round the end: its half behind the end
  const dot = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI, b = ((k + 1) / 8) * 2 * Math.PI;
    dot.push({ x1: 300 + 1.5 * Math.cos(a), y1: 300 + 1.5 * Math.sin(a), x2: 300 + 1.5 * Math.cos(b), y2: 300 + 1.5 * Math.sin(b), p: 2 });
  }
  index = new SegIndex(dot);
  assert.equal(arrowTip([300, 300], [1, 0], dot, index), null);
  // a piece of a longer line crossing ahead (a duct's wall): not a shape of its own
  const wall = [{ x1: 104, y1: 90, x2: 104, y2: 99, p: 3 }, { x1: 104, y1: 99, x2: 104, y2: 101, p: 3 }, { x1: 104, y1: 101, x2: 104, y2: 130, p: 3 }];
  index = new SegIndex(wall);
  assert.equal(arrowTip([100, 100], [1, 0], wall, index), null);
});

test('a leader ending in an arrowhead points at the tip', () => {
  const segs = [{ x1: 30, y1: 4, x2: 80, y2: 4, p: 0 }, { x1: 80, y1: 2.5, x2: 80, y2: 5.5, p: 1 }, { x1: 80, y1: 5.5, x2: 86, y2: 4, p: 1 }, { x1: 86, y1: 4, x2: 80, y2: 2.5, p: 1 }];
  const at = leaderOfLabel([0, 0, 28, 8], segs, new SegIndex(segs));
  assert.deepEqual(at.map((v) => Math.round(v)), [86, 4]);
});

test('a tag read by OCR: its leader may start a few points past its box', () => {
  const segs = [{ x1: 106, y1: 104, x2: 160, y2: 104, p: 0 }];
  const index = new SegIndex(segs);
  const line = (ocr) => ({ t: '28X28 SA', words: [{ t: '28X28', x0: 40, x1: 72, y0: 99, y1: 109 }, { t: 'SA', x0: 78, x1: 100, y0: 99, y1: 109 }], x0: 40, x1: 100, y0: 99, y1: 109, cx: 70, cy: 104, ang: 0, size: 10.5, ...(ocr ? { ocr: 88 } : {}) });
  // a gap of 6 points: OCR's box is taken to stop short; a font's box is exact, so the line is something else's
  assert.deepEqual(sizeLabelsOf([line(true)], { region: [0, 0, 400, 400], segs, index })[0].at, [160, 104]);
  assert.equal(sizeLabelsOf([line(false)], { region: [0, 0, 400, 400], segs, index })[0].at, null);
});

test('a mid pen that leads from the tags is their leader pen; a pen that writes the text is not', () => {
  // a 1.7 pt duct pen; three tags whose leaders are 0.54 pt lines; letters written in 0.72 pt strokes under 5 points
  const paths = [{ paint: 's', w: 0.54, color: '#000000' }, { paint: 's', w: 0.72, color: '#000000' }, { paint: 's', w: 0.24, color: '#000000' }];
  const segs = [];
  const lines = [];
  for (let k = 0; k < 3; k++) {
    const y = 100 + 60 * k;
    lines.push({ t: '12"Ø SA', words: [{ t: '12"Ø', x0: 40, x1: 64, y0: y - 4, y1: y + 4 }, { t: 'SA', x0: 68, x1: 80, y0: y - 4, y1: y + 4 }], x0: 40, x1: 80, y0: y - 4, y1: y + 4, cx: 60, cy: y, ang: 0, size: 8 });
    segs.push({ x1: 82, y1: y, x2: 140, y2: y + 20, p: 0 });
  }
  for (let i = 0; i < 200; i++) segs.push({ x1: 300 + (i % 20) * 3, y1: 500 + Math.floor(i / 20) * 4, x2: 301.5 + (i % 20) * 3, y2: 503 + Math.floor(i / 20) * 4, p: 1 });
  const plan = { segs, index: new SegIndex(segs) };
  const page = { pg: { paths }, lines };
  const fine = (g) => paths[g.p].w <= 0.4;
  const labels = sizeLabelsOf(lines, { region: [0, 0, 1000, 1000], segs, index: plan.index, thin: fine });
  assert.equal(labels.filter((l) => l.at).length, 0, 'the fine pens lead from none of them');
  assert.equal(midLeaderPen(page, plan, labels, 1.7, [0, 0, 1000, 1000]), 0.54);
  // the 0.72 strokes lie by the tags instead of the 0.54 leaders: a pen of letters' strokes is no leader pen
  const strokes = segs.filter((s) => s.p !== 0).concat([0, 1, 2].map((k) => ({ x1: 82, y1: 100 + 60 * k, x2: 84, y2: 102 + 60 * k, p: 1 })));
  const plan2 = { segs: strokes, index: new SegIndex(strokes) };
  const labels2 = sizeLabelsOf(lines, { region: [0, 0, 1000, 1000], segs: strokes, index: plan2.index, thin: fine });
  assert.equal(midLeaderPen(page, plan2, labels2, 1.7, [0, 0, 1000, 1000]), null);
});

test('two labels\' leaders side by side in the duct\'s pen are no duct; a duct with its tag between its walls is (round 7)', () => {
  // two notes above an intake, each with a leader straight down to it, 20 points apart (a 16" duct at 1/4" scale)
  const segs = [
    { x1: 100, y1: 190, x2: 100, y2: 140, p: 0 }, { x1: 120, y1: 190, x2: 120, y2: 140, p: 1 },
    // a duct below: its walls 18 points apart, its tag written between them
    { x1: 50, y1: 60, x2: 250, y2: 60, p: 2 }, { x1: 50, y1: 78, x2: 250, y2: 78, p: 3 },
  ];
  const lines = [
    { t: '16"x12" OA OED', x0: 92, y0: 192, x1: 108, y1: 260, cx: 100, cy: 226, size: 6, ang: 90 },
    { t: '16x12 OA', x0: 112, y0: 192, x1: 128, y1: 240, cx: 120, cy: 216, size: 6, ang: 90 },
    { t: '14x12 SA', x0: 120, y0: 66, x1: 160, y1: 72, cx: 140, cy: 69, size: 6, ang: 0 },
  ];
  const index = new SegIndex(segs);
  const leaders = labelLeaders(lines, segs, index);
  assert.ok(leaders.has(segs[0]) && leaders.has(segs[1]), 'each note leads down its line');
  assert.ok(!leaders.has(segs[2]) && !leaders.has(segs[3]), 'a tag between a duct\'s walls leads nowhere');
  const st = (a, b, dPt) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; return { a, b, dir, nrm: [-dir[1], dir[0]], dPt }; };
  assert.equal(onLeaders(st([110, 190], [110, 140], 20), leaders), true, 'the two leaders: no duct');
  assert.equal(onLeaders(st([50, 69], [250, 69], 18), leaders), false, 'the duct');
  // one wall a leader, the other a line of something else: still read
  const one = new Set([segs[0]]);
  assert.equal(onLeaders(st([110, 190], [110, 140], 20), one), false);
});

// a stretch along a->b, dPt points wide (as stretchesOf makes them)
const stretch = (a, b, dPt) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; return { a, b, dir, nrm: [-dir[1], dir[0]], dPt }; };

test('a keynote ring\'s short leader is traced from the ring, not from its arrowhead; nor does it turn into the arrowhead (round 7)', () => {
  // two notes over an intake drawn as a picture: ring "11" with a 26 pt leader straight down to an arrowhead, and "13 16x6
  // OA" whose leader drops 18 pt then slants off to the left - their two upright lines 24 points apart (16")
  const segs = [
    { x1: 516, y1: 908.6, x2: 516, y2: 934.8, p: 0 },
    // the arrowhead at its tip: three sides, a path of its own, inside the ring's reach
    { x1: 516, y1: 908.6, x2: 517.2, y2: 917.6, p: 1 }, { x1: 517.2, y1: 917.6, x2: 514.8, y2: 917.6, p: 1 }, { x1: 514.8, y1: 917.6, x2: 516, y2: 908.6, p: 1 },
    { x1: 540, y1: 934.7, x2: 540, y2: 916.2, p: 2 }, { x1: 540, y1: 916.2, x2: 524.3, y2: 895.7, p: 2 },
  ];
  const lines = [
    { t: '11', x0: 511, y0: 936, x1: 523, y1: 948, cx: 517, cy: 942, size: 12.5, ang: 90 },
    { t: '13 16x6 OA', x0: 535, y0: 936, x1: 547, y1: 994, cx: 541, cy: 965, size: 12.5, ang: 90 },
  ];
  const leaders = labelLeaders(lines, segs, new SegIndex(segs));
  assert.ok(leaders.has(segs[0]), 'the ring\'s leader');
  assert.ok(!leaders.has(segs[1]) && !leaders.has(segs[2]) && !leaders.has(segs[3]), 'not its arrowhead');
  assert.equal(onLeaders(stretch([528, 916.2], [528, 934.7], 24), leaders), true, 'the two leaders: no 16x6 duct');
  // a ring whose leader is short of the turn's 24 points: it stops at the arrowhead, it does not go back up its sides
  const short = [
    { x1: 696, y1: 796.7, x2: 696, y2: 820.1, p: 0 },
    { x1: 696, y1: 796.7, x2: 697.2, y2: 805.7, p: 1 }, { x1: 697.2, y1: 805.7, x2: 694.8, y2: 805.7, p: 1 }, { x1: 694.8, y1: 805.7, x2: 696, y2: 796.7, p: 1 },
  ];
  const l2 = labelLeaders([{ t: '3', x0: 691, y0: 825, x1: 703, y1: 830, cx: 697, cy: 827.5, size: 12.5, ang: 90 }], short, new SegIndex(short));
  assert.ok(l2.has(short[0]), 'the short leader');
});

test('a ring numbered up the sheet (turned 91 degrees) takes its own leader, not the next ring\'s (round 7)', () => {
  const segs = [{ x1: 1074.7, y1: 1590.5, x2: 1074.7, y2: 1536.7, p: 0 }, { x1: 1095.1, y1: 1594, x2: 1095.1, y2: 1536, p: 1 }];
  const lines = [
    { t: '23', x0: 1070, y0: 1523, x1: 1082, y1: 1535, cx: 1076, cy: 1529, size: 12.5, ang: 91 },
    { t: '24', x0: 1090, y0: 1522, x1: 1102, y1: 1534, cx: 1096, cy: 1528, size: 12.5, ang: 91 },
  ];
  const leaders = labelLeaders(lines, segs, new SegIndex(segs));
  assert.ok(leaders.has(segs[0]) && leaders.has(segs[1]), 'each ring its own');
  assert.equal(onLeaders(stretch([1084.9, 1536.7], [1084.9, 1590.5], 20.4), leaders), true);
});

test('a note\'s dog-leg leader (up from its tag, then off at a slant) is a leader all the way; a size tag\'s end stays put (round 7)', () => {
  // two pipe tags written up the sheet, their leaders up 55 points then slanting off at 30 degrees, 10 points apart
  const segs = [
    { x1: 206, y1: 92, x2: 206, y2: 150, p: 0 }, { x1: 206, y1: 150, x2: 258, y2: 180, p: 1 },
    { x1: 196, y1: 92, x2: 196, y2: 155.8, p: 2 }, { x1: 196, y1: 155.8, x2: 248, y2: 185.8, p: 3 },
  ];
  const lines = [
    { t: '3/4" HS (G)', x0: 200, y0: 30, x1: 212, y1: 90, cx: 206, cy: 60, size: 12.5, ang: 90 },
    { t: '3/4" HR (G)', x0: 190, y0: 30, x1: 202, y1: 90, cx: 196, cy: 60, size: 12.5, ang: 90 },
  ];
  const index = new SegIndex(segs);
  const leaders = labelLeaders(lines, segs, index);
  assert.ok(segs.every((g) => leaders.has(g)), 'both legs of both leaders');
  // the two slanting legs side by side, unlabeled: leaders, no duct
  const st = stretch([220.8, 164.3], [242.5, 176.8], 10);
  assert.equal(onLeaders(st, leaders, { unlabeled: true }), true);
  // a size tag's leader keeps its own rule: straight, or one short shoulder at the tag
  const at = leaderOfLabel([200, 30, 212, 90], segs, index, () => true, { ang: 90, pad: 5 });
  assert.deepEqual(at.map(Math.round), [206, 150]);
});

test('an unlabeled stretch with one wall all leader and the other half: leaders; a labeled one needs both mostly (round 7)', () => {
  // two leaders slanting side by side, one ending at its pipe halfway along the stretch
  const segs = [{ x1: 0, y1: 0, x2: 40, y2: 20, p: 0 }, { x1: -2, y1: 8, x2: 18.2, y2: 18.1, p: 1 }];
  const leaders = new Set(segs);
  const L = Math.hypot(40, 20), u = [40 / L, 20 / L], n = [-u[1], u[0]];
  const off = (p, o) => [p[0] + n[0] * o, p[1] + n[1] * o];
  // the centerline between them (8 / sqrt(5) * 2 = 7.16 points apart)
  const d = Math.abs((segs[1].x1 - 0) * n[0] + (segs[1].y1 - 0) * n[1]);
  const st = stretch(off([0, 0], d / 2), off([36, 18], d / 2), d);
  assert.equal(onLeaders(st, leaders), false, 'labeled: the second leader covers half');
  assert.equal(onLeaders(st, leaders, { unlabeled: true }), true);
  // a long leader at a slight slant still counts where it runs alongside
  const tilt = [{ x1: 0, y1: -1.4, x2: 60, y2: 1.4, p: 0 }, { x1: 0, y1: 10, x2: 60, y2: 10, p: 1 }];
  assert.equal(onLeaders(stretch([20, 5], [40, 5], 10), new Set(tilt)), true);
});
