// Tests for AlmostTakeoff's duct runs, round 4 (0.25.0): the gap beside a duct's end is no duct, a wall broken by a tap's
// opening is one wall, ducts packed side by side are not a ladder, ducts passing over (or hidden under) another,
// offsets, air devices and risers just round an elbow, round risers anywhere, a tee into an in-line fitting, a turn
// symbol at a corner, runouts elbowing into a main beside them, several labels on one line, the view's crop, keynotes,
// open-ended duct tags, transfer ducts and diffusers at a duct's very end in AlmostCAD's TAKEOFF. Made-up geometry only, at
// 1/8" = 1'-0" (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallsOf, pairWalls, stretchesOf, labelStretches } from '../src/jdtakeoff/engine/ducts.js';
import { linkStretches, chainRuns, offsetsOf } from '../src/jdtakeoff/engine/ductgraph.js';
import { roundRisers } from '../src/jdtakeoff/engine/endsymbols.js';
import { readKeynotes, keyedTags } from '../src/jdtakeoff/engine/keynotes.js';
import { cropEdges } from '../src/jdtakeoff/engine/index.js';
import { connectTerminals } from '../src/jdtakeoff/engine/exports.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';

const ppf = 9;
const seg = (x1, y1, x2, y2, p) => ({ x1, y1, x2, y2, ...(p != null ? { p } : {}) });
const bandsOf = (segs) => pairWalls(wallsOf(segs), { minPt: 2.6, maxPt: 48, segs });
const vertical = (bands) => bands.filter((b) => Math.abs(Math.abs(b.theta) - Math.PI / 2) < 0.01).map((b) => b.faces.map((f) => Math.round(Math.abs(f.rho) * 10) / 10).sort((a, c) => a - c));

// a stretch by its ends (the shape ducts.js gives)
function S(a, b, wIn, extra = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const nrm = [-dir[1], dir[0]];
  return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], theta: Math.atan2(dir[1], dir[0]), wIn, dPt: (wIn / 12) * ppf, size: null, vav: null, ...extra };
}
const linkOf = (links, s, w) => links.find((l) => (l.from.s === s && l.from.w === w) || (l.to && l.to.s === s && l.to.w === w));

test('the gap beside a duct\'s end (two walls whose ends miss by most of their length, no line across) does not undo the duct', () => {
  // a 16" duct (x 0..12) whose left wall runs on far past it (a wall of the next fitting); a wall 28 points to its
  // right, starting partway along it: the 37" pair between them is a gap
  const segs = [seg(0, 0, 0, 80), seg(12, 0, 12, 30), seg(40, 16, 40, 46)];
  const pairs = vertical(bandsOf(segs));
  assert.ok(pairs.some(([a, b]) => a === 0 && b === 12), `the duct stays (${JSON.stringify(pairs)})`);
});

test('a wall broken by a tap\'s opening is one wall: the duct\'s walls still start and end together', () => {
  // a 16" duct: its right wall broken 10 points by a branch's opening, the left wall running on past it
  const segs = [seg(0, 0, 0, 100), seg(12, 0, 12, 40), seg(12, 50, 12, 100), seg(0, 0, 12, 0), seg(0, 100, 12, 100)];
  const bands = bandsOf(segs).filter((b) => Math.abs(Math.abs(b.theta) - Math.PI / 2) < 0.01);
  assert.ok(bands.length && bands.every((b) => b.fit < 0.01 && b.off < 0.01), `well-made pairs (${bands.map((b) => b.fit).join(', ')})`);
});

test('ducts packed side by side at about one spacing are ducts, not a ladder of treads', () => {
  // four 14" ducts' walls (10.6 points wide) with gaps a point or two between them: nearly, not exactly, evenly spaced
  const xs = [470.0, 480.6, 490.8, 501.4, 503.4, 512.3];
  const segs = xs.map((x) => seg(x, 0, x, 120));
  const pairs = vertical(bandsOf(segs));
  assert.ok(pairs.some(([a, b]) => Math.abs(a - 490.8) < 0.2 && Math.abs(b - 501.4) < 0.2), `the 14" duct (${JSON.stringify(pairs)})`);
  // an exact ladder (stair treads) is still not one: its middle pairs are not formed
  const treads = [0, 10, 20, 30, 40, 50].map((x) => seg(x, 0, x, 120));
  const tp = vertical(bandsOf(treads));
  assert.ok(!tp.some(([a]) => a === 20 || a === 30), `no pairs in the middle of the treads (${JSON.stringify(tp)})`);
});

test('a runout drawn over a main to the diffuser beyond it reaches the diffuser and does not tap the main', () => {
  // an 18" main (x 373.6..387.2); an 8" runout from the right, its end drawn inside the main's walls; a diffuser left
  const stretches = [S([380.4, 800], [380.4, 1000], 18), S([433.5, 900.6], [382.4, 900.6], 8)];
  const devices = [{ x0: 351, x1: 369, y0: 891.6, y1: 909.6, cx: 360, cy: 900.6, letter: 'B' }];
  const { links } = linkStretches(stretches, { devices, ptPerFt: ppf });
  const l = linkOf(links, 1, 'b');
  assert.equal(l?.kind, 'device', `to the diffuser, not ${l?.kind}`);
  assert.ok(!links.some((x) => x.kind === 'tap' && x.from.s === 1 && x.stretch === 0));
});

test('a runout drawn hidden through a main (lines across it inside the main) reaches the diffuser beyond', () => {
  const stretches = [S([380.4, 700], [380.4, 840], 18), S([436.3, 765.5], [387.1, 765.5], 6.1)];
  const devices = [{ x0: 351.3, x1: 369.3, y0: 756.5, y1: 774.5, cx: 360.3, cy: 765.5, letter: 'A' }];
  // the hidden runout: short fine lines across it, its width long, inside the main's walls
  const lines = [375, 379, 383].map((x) => seg(x, 763.2, x, 767.8));
  const all = [...lines];
  const { links } = linkStretches(stretches, { devices, ptPerFt: ppf, lines: { segs: all, index: new SegIndex(all) } });
  assert.equal(linkOf(links, 1, 'b')?.kind, 'device');
  // two branches tapping a main from both sides at one spot (their collars outside its walls) stay taps
  const st2 = [S([380.4, 700], [380.4, 840], 18), S([436.3, 765.5], [389, 765.5], 6.1), S([330, 765.5], [371.8, 765.5], 6.1)];
  const collars = [390.5, 392].flatMap((x) => [seg(x, 763.2, x, 767.8), seg(760 - x, 763.2, 760 - x, 767.8)]);
  const r2 = linkStretches(st2, { ptPerFt: ppf, lines: { segs: collars, index: new SegIndex(collars) } });
  assert.equal(linkOf(r2.links, 1, 'b')?.kind, 'tap');
  assert.equal(linkOf(r2.links, 2, 'b')?.kind, 'tap');
});

test('an offset: one duct jogging over in angled pieces is one run through it, the pieces inside it no ducts', () => {
  const stretches = [S([1485.5, 1100], [1485.5, 1237.1], 22), S([1475.4, 1262.5], [1475.4, 1290.7], 22), S([1488.9, 1238.4], [1486.1, 1244.4], 14)];
  const segs = [seg(1476.6, 1238, 1467.1, 1258.8), seg(1494.1, 1238, 1484.5, 1259.2), seg(1475, 1254.5, 1480.4, 1257)];
  const index = new SegIndex(segs);
  const offs = offsetsOf(stretches, index, segs);
  assert.equal(offs.length, 1);
  assert.deepEqual(offs[0].inner, [2], 'the piece drawn inside the offset');
  const { links, endLink } = linkStretches(stretches, { segs, index, ptPerFt: ppf });
  assert.equal(linkOf(links, 0, 'b')?.kind, 'offset');
  const runs = chainRuns(stretches, links, endLink);
  assert.equal(runs.length, 1, 'one run');
  assert.equal(runs[0].pts.length, 4, 'straight, the jog, straight');
});

test('a diffuser just round a runout\'s elbow; a round riser round an elbow; not a main\'s end near a grille', () => {
  // a 6" runout heading east, a radius elbow's arc past its end turning north, the diffuser up there
  const stretches = [S([1430.5, 1356.3], [1499.8, 1356.3], 6)];
  const arc = [seg(1499.8, 1358.5, 1501.5, 1359.5), seg(1501.5, 1359.5, 1502.5, 1361.5), seg(1499.8, 1354.1, 1503, 1355.2), seg(1503, 1355.2, 1504.7, 1358)];
  const devices = [{ x0: 1495.2, x1: 1513.2, y0: 1364.5, y1: 1382.5, cx: 1504.2, cy: 1373.5, letter: 'A' }];
  const { links } = linkStretches(stretches, { devices, segs: arc, index: new SegIndex(arc), ptPerFt: ppf });
  const l = linkOf(links, 0, 'b');
  assert.equal(l?.kind, 'device');
  assert.ok(l.elbow, 'reached round the elbow');
  // a 12" branch turning into a 28" round riser beside it
  const st2 = [S([485.1, 868.1], [485.1, 246.7], 12)];
  const arc2 = [seg(480.6, 246.7, 479.5, 244), seg(479.5, 244, 477, 242), seg(489.6, 246.7, 487.5, 241), seg(487.5, 241, 484, 238)];
  const r2 = linkStretches(st2, { segs: arc2, index: new SegIndex(arc2), ptPerFt: ppf, risers: [{ center: [460, 240.4], r: 10.5, up: true, sys: 'SA' }] });
  assert.equal(linkOf(r2.links, 0, 'b')?.kind, 'riser');
  // a 28" main's capped end beside a return grille: no elbow to it (a runout is a foot wide at most)
  const st3 = [S([1317.5, 416.2], [1417.2, 416.2], 28)];
  const dev3 = [{ x0: 1286, x1: 1304, y0: 395, y1: 413, cx: 1295, cy: 404, letter: 'D' }];
  const arc3 = [seg(1317.5, 410, 1315, 408), seg(1315, 408, 1313, 405)];
  const r3 = linkStretches(st3, { devices: dev3, segs: arc3, index: new SegIndex(arc3), ptPerFt: ppf });
  assert.notEqual(linkOf(r3.links, 0, 'a')?.kind, 'device');
});

test('round risers: a duct-pen circle with an X of the symbol pen through it; drawn in dashes it goes down', () => {
  const paths = [{ w: 1.2 }, { w: 0.84 }];
  const circle = (c, r, dashed) => {
    const out = [];
    for (let k = 0; k < 96; k++) {
      if (dashed && k % 2) continue;
      const a0 = (k / 96) * 2 * Math.PI, a1 = ((k + 1) / 96) * 2 * Math.PI;
      out.push(seg(c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0), c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1), 0));
    }
    return out;
  };
  const x = (c, r) => [seg(c[0] - r * 0.7, c[1] - r * 0.7, c[0] + r * 0.7, c[1] + r * 0.7, 1), seg(c[0] - r * 0.7, c[1] + r * 0.7, c[0] + r * 0.7, c[1] - r * 0.7, 1)];
  const segs = [...circle([100, 100], 10.5, false), ...x([100, 100], 10.5), ...circle([300, 100], 10.5, true), ...x([300, 100], 10.5)];
  const rs = roundRisers({ segs, index: new SegIndex(segs), paths }, [0, 0, 500, 500], { ductPen: 1.2 });
  assert.equal(rs.length, 2);
  const a = rs.find((z) => z.center[0] < 200), b = rs.find((z) => z.center[0] > 200);
  assert.ok(a.up && !b.up, 'solid up, dashed down');
  assert.equal(a.sys, 'SA');
});

test('a branch into the side of a transition between two mains is a tee off it, not an elbow at the first main\'s end', () => {
  const stretches = [S([662.2, 144.8], [662.2, 208.9], 22), S([662.2, 230.5], [662.2, 449.9], 18), S([622.1, 214.6], [651, 214.6], 12)];
  const { links } = linkStretches(stretches, { ptPerFt: ppf });
  assert.equal(linkOf(links, 0, 'b')?.kind, 'transition');
  const t = linkOf(links, 2, 'b');
  assert.equal(t?.kind, 'tap');
});

test('a turn symbol at the corner of two ducts is one duct turning there and changing level', () => {
  const stretches = [S([473.3, 384.4], [504.4, 384.4], 10), S([507.2, 144.8], [507.2, 380.3], 10)];
  const symbols = new Map([['0b', { kind: 'turn', up: false, sys: 'SA', center: [507.2, 384.4] }]]);
  const { links } = linkStretches(stretches, { symbols, ptPerFt: ppf });
  const l = linkOf(links, 0, 'b');
  assert.equal(l?.kind, 'elbow');
  assert.equal(l.rise, 'down');
});

test('a runout ending in an elbow toward the main beside it taps the main (off its bottom or top)', () => {
  // the 26" main above (y 250..270); an 8" runout below it heading east, its elbow turning north into the main
  const stretches = [S([400, 260], [700, 260], 26), S([470, 242], [544, 242], 8)];
  const arc = [seg(544, 245, 546.5, 246), seg(546.5, 246, 548, 248.5), seg(544, 239, 549, 240.5), seg(549, 240.5, 551.5, 244)];
  const { links, endLink } = linkStretches(stretches, { segs: arc, index: new SegIndex(arc), ptPerFt: ppf });
  const l = linkOf(links, 1, 'b');
  assert.equal(l?.kind, 'tap');
  assert.equal(l.stretch, 0);
  const runs = chainRuns(stretches, links, endLink);
  const r = runs.find((q) => q.parts.flat().includes(1));
  assert.ok(r.pts.length >= 3, 'the run turns at its elbow into the main');
});

test('labels: a supply duct running on in line into a return duct, each labelled, are cut between their labels', () => {
  const st = [S([536.8, 1265.7], [683.2, 1265.7], 12)];
  st[0].bands = [];
  const labels = [
    { text: '12"x20" SA', x: 518, y: 1299, size: 12.5, at: [556, 1265.7] },
    { text: '12"x14" SA', x: 518, y: 1299, size: 12.5, at: [594.7, 1265.7] },
    { text: '12"x20" RA', x: 739, y: 1266, size: 12.5, at: [680.4, 1264] },
  ];
  const out = labelStretches(st, labels, { ptPerFt: ppf });
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((s) => `${s.size.w}x${s.size.d} ${s.sys}`), ['12x20 SA', '12x14 SA', '12x20 RA']);
});

test('the view\'s crop: a side where lines of every kind stop together; a wall along the edge is no crop', () => {
  const duct = [seg(100, 141, 100, 300), seg(110, 141, 110, 300), seg(300, 141, 300, 300), seg(306, 141, 306, 300), ...[...Array(10)].map((_, k) => [seg(200 + k * 20, 400, 200 + k * 20, 600), seg(206 + k * 20, 400, 206 + k * 20, 600)]).flat()];
  // everything stops at y 141 (the crop), a dozen and more lines
  const other = [...Array(14)].map((_, k) => seg(120 + k * 12, 141, 120 + k * 12, 180));
  const wall = [seg(50, 100, 50, 900), seg(55, 100, 55, 900)];
  const segs = [...duct, ...other, ...wall, ...[...Array(20)].map((_, k) => seg(60 + k * 10, 300 + k, 70 + k * 10, 300 + k))];
  const crop = cropEdges(segs, [0, 47, 930, 1546], duct);
  assert.equal(crop[1], 141);
  assert.equal(crop[0], null);
  // a duct ending at the crop runs on past the view
  const stretches = [S([105, 300], [105, 141.5], 10)];
  const { links } = linkStretches(stretches, { ptPerFt: ppf, crop });
  assert.equal(linkOf(links, 0, 'b')?.kind, 'continues');
});

test('keynotes: the sheet\'s block read by number, a hexagon tag and the tip of its leader', () => {
  const L = (t, x0, cy, size = 13) => ({ t, x0, x1: x0 + t.length * 6, cx: x0 + t.length * 3, cy, size });
  const lines = [L('KEYNOTES', 1991, 947, 19.3), L('1 RELIEF AIR UP TO EF-7.', 1828, 930), L('2 RUN 6"Ø VENT DUCT ACROSS THE CEILING SPACE AND UP', 1828, 913),
    L('THROUGH THE ROOF WITH A ROOF CAP.', 1848, 898), L('3 PROVIDE A MOTORIZED DAMPER.', 1828, 880)];
  const notes = readKeynotes(lines);
  assert.equal(notes.get(1), 'RELIEF AIR UP TO EF-7.');
  assert.match(notes.get(2), /UP THROUGH THE ROOF WITH A ROOF CAP\.$/);
  assert.equal(notes.size, 3);
  // a hexagon round "2" and a leader with an arrowhead to a point
  const c = [100, 100], r = 9;
  const hex = [...Array(6)].map((_, k) => { const a0 = (k * Math.PI) / 3, a1 = ((k + 1) * Math.PI) / 3; return seg(c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0), c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1), 0); });
  const leader = [seg(109, 100, 130, 120, 0)];
  const head = [seg(130, 120, 127, 124, 1), seg(127, 124, 136, 127, 1), seg(136, 127, 130, 120, 1)];
  const segs = [...hex, ...leader, ...head];
  const paths = [{ paint: 's', w: 0.84, color: '#000000' }, { paint: 'f', w: 0, color: '#000000' }];
  const tags = keyedTags([{ t: '2', cx: 100, cy: 100, size: 12 }], { segs, index: new SegIndex(segs), paths }, [0, 0, 500, 500]);
  assert.equal(tags.length, 1);
  assert.equal(tags[0].n, 2);
  assert.equal(tags[0].tips.length, 1);
  assert.ok(Math.hypot(tags[0].tips[0][0] - 136, tags[0].tips[0][1] - 127) < 1, 'the arrow\'s tip');
});

test('drawing notes (round 7): a DRAWING NOTES block, and a number in a circle - segments or curves - with no leader', () => {
  const L = (t, x0, cy, size = 13) => ({ t, x0, x1: x0 + t.length * 6, cx: x0 + t.length * 3, cy, size });
  const lines = [L('DRAWING NOTES:', 1991, 947, 19.3), L('1 12"x24" S/A DUCT UP TO RTU-1 ON ROOF. REFER TO DWG M-2 FOR', 1828, 930),
    L('CONTINUATION.', 1848, 915), L('2 24"x12" R/A DUCT UP TO RTU-1 ON ROOF.', 1828, 898)];
  const notes = readKeynotes(lines);
  assert.match(notes.get(1), /^12"x24" S\/A DUCT UP TO RTU-1 ON ROOF\. REFER TO DWG M-2 FOR CONTINUATION\.$/);
  assert.equal(notes.size, 2);
  // each number in a circle of its own, read as a line apart, its text beside it
  const apart = readKeynotes([L('DRAWING NOTES:', 2427, 1765, 18.9), L('1', 2406, 1732, 9.5), L('12"x24" S/A DUCT UP TO RTU-1 ON ROOF. REFER TO DWG M-2 FOR', 2427, 1734, 9.6),
    L('CONTINUATION.', 2427, 1723, 9.6), L('2', 2406, 1701, 9.5), L('24"x12" R/A DUCT UP TO RTU-1 ON ROOF.', 2427, 1701, 9.6)]);
  assert.deepEqual([...apart.keys()], [1, 2]);
  assert.match(apart.get(1), /RTU-1 ON ROOF\. REFER TO DWG M-2 FOR CONTINUATION\.$/);
  assert.match(apart.get(2), /^24"x12" R\/A DUCT UP/);
  // "1" in a circle of 24 short sides (its number a filled shape inside, not a side of it), "2" in four curves
  const c1 = [100, 100], c2 = [200, 100], r = 9;
  const ring = [...Array(24)].map((_, k) => { const a0 = (k * Math.PI) / 12, a1 = ((k + 1) * Math.PI) / 12; return seg(c1[0] + r * Math.cos(a0), c1[1] + r * Math.sin(a0), c1[0] + r * Math.cos(a1), c1[1] + r * Math.sin(a1), 0); });
  const glyph = [seg(98, 95, 102, 95, 1), seg(102, 95, 102, 106, 1), seg(102, 106, 98, 106, 1), seg(98, 106, 98, 95, 1)];
  // a detail bubble: a circle with a line across its middle
  const c3 = [300, 200];
  const bubble = [...[...Array(24)].map((_, k) => { const a0 = (k * Math.PI) / 12, a1 = ((k + 1) * Math.PI) / 12; return seg(c3[0] + r * Math.cos(a0), c3[1] + r * Math.sin(a0), c3[0] + r * Math.cos(a1), c3[1] + r * Math.sin(a1), 0); }), seg(c3[0] - r, c3[1], c3[0] + r, c3[1], 0)];
  const segs = [...ring, ...glyph, ...bubble];
  const paths = [{ paint: 's', w: 0.24, color: '#000000' }, { paint: 'f', w: 0.24, color: '#000000' }, { paint: 's', w: 0.54, color: '#000000' }];
  const K = 0.5523 * r;
  const curves = [
    { q: [c2[0] + r, c2[1], c2[0] + r, c2[1] + K, c2[0] + K, c2[1] + r, c2[0], c2[1] + r], p: 2 },
    { q: [c2[0], c2[1] + r, c2[0] - K, c2[1] + r, c2[0] - r, c2[1] + K, c2[0] - r, c2[1]], p: 2 },
    { q: [c2[0] - r, c2[1], c2[0] - r, c2[1] - K, c2[0] - K, c2[1] - r, c2[0], c2[1] - r], p: 2 },
    { q: [c2[0], c2[1] - r, c2[0] + K, c2[1] - r, c2[0] + r, c2[1] - K, c2[0] + r, c2[1]], p: 2 },
  ];
  const tags = keyedTags([{ t: '1', cx: 100.4, cy: 100.6, size: 12 }, { t: '(2)', cx: 200, cy: 100, size: 12 }, { t: '3', cx: 300, cy: 100, size: 12 }, { t: '1', cx: 300, cy: 201, size: 12 }],
    { segs, index: new SegIndex(segs), paths, curves }, [0, 0, 500, 500]);
  assert.deepEqual(tags.map((t) => [t.n, t.round, t.tips.length]), [[1, true, 0], [2, true, 0]], 'a bare 3 is no tag, nor a detail bubble\'s 1');
  assert.ok(Math.hypot(tags[0].at[0] - 100, tags[0].at[1] - 100) < 0.3 && Math.abs(tags[0].r - 9) < 0.3, `the circle's middle and size (${tags[0].at}, ${tags[0].r})`);
});

test('connecting devices: a runout passing over another duct stays a run; a transfer duct reaches a grille at each end', () => {
  const runs = [
    { id: 'SA-1', sys: 'SA', pts: [[0, 0], [0, 40]], sizes: [[12, 12]], start: { k: 'open' }, end: { k: 'cap' }, confidence: 'confirmed' },
    { id: 'RA-1', sys: 'RA', pts: [[5, 20], [5, 30]], sizes: [[18, 18]], start: { k: 'open' }, end: { k: 'cap' }, confidence: 'confirmed' },
    // a runout off SA-1 at y 25, over RA-1 (at x 5) to the diffuser at x 10
    { id: 'SA-2', sys: 'SA', pts: [[0, 25], [10, 25]], sizes: [[8]], start: { k: 'tap', on: 'SA-1' }, end: { k: 'drop', grille: 'B-1' }, confidence: 'confirmed' },
    // a transfer duct between two grilles
    { id: 'TA-1', sys: 'TA', pts: [[20, 0], [20, 10]], sizes: [[12, 6]], start: { k: 'drop', grille: 'I-1' }, end: { k: 'drop', grille: 'D-1' }, confidence: 'confirmed' },
  ];
  const terminals = [
    { tag: 'B-1', type: 'B', sys: 'SA', xy: [10, 25] },
    { tag: 'I-1', type: 'I', sys: 'RA', xy: [20, 0] },
    { tag: 'D-1', type: 'D', sys: 'RA', xy: [20, 10] },
  ];
  const airTypes = { B: { service: 'SA', neck: { shape: 'round', w: 8, d: 8 }, neckIn: 8 }, I: { service: 'RA', type: 'GRILLE' }, D: { service: 'RA', type: 'GRILLE' } };
  const out = connectTerminals(runs, terminals, airTypes);
  assert.ok(out.runs.some((r) => r.id === 'SA-2'), 'the crossing runout stays a run (its heights take it under the duct)');
  assert.equal(out.runouts.length, 0);
  // neither grille of the transfer duct is put on a collar or fed by something else
  assert.equal(out.collars.filter((c) => c.grille === 'I-1' || c.grille === 'D-1').length, 0);
});

test('a round runout kept as a run has the flex straight on its end: no cap, no spin-in, its own damper only', () => {
  const runs = [
    { id: 'SA-1', sys: 'SA', pts: [[0, 0], [0, 40]], sizes: [[12, 12]], start: { k: 'open' }, end: { k: 'cap' }, confidence: 'confirmed' },
    { id: 'RA-1', sys: 'RA', pts: [[5, 20], [5, 30]], sizes: [[18, 18]], start: { k: 'open' }, end: { k: 'cap' }, confidence: 'confirmed' },
    // an 8" runout off SA-1 over RA-1 to its diffuser, its damper by the tap
    { id: 'SA-2', sys: 'SA', pts: [[0, 25], [10, 25]], sizes: [[8]], start: { k: 'tap', on: 'SA-1' }, end: { k: 'drop', grille: 'B-1' }, confidence: 'confirmed', acc: [{ kind: 'vd', mark: 'VD', xy: [1.5, 25] }] },
    // a 12" duct to the same kind of diffuser: no runout (bigger than the neck) - fed from its end as before
    { id: 'SA-3', sys: 'SA', pts: [[0, 35], [10, 35]], sizes: [[12]], start: { k: 'tap', on: 'SA-1' }, end: { k: 'drop', grille: 'B-2' }, confidence: 'confirmed' },
  ];
  const terminals = [{ tag: 'B-1', type: 'B', sys: 'SA', xy: [10, 25] }, { tag: 'B-2', type: 'B', sys: 'SA', xy: [10, 35] }];
  const airTypes = { B: { service: 'SA', neck: { shape: 'round', w: 8, d: 8 }, neckIn: 8 } };
  const out = connectTerminals(runs, terminals, airTypes, { vdAll: true });
  assert.deepEqual(terminals[0].feed, { run: 'SA-2', tap: [8, 25], path: [], atEnd: 'end', flex: true }, 'the flex on the runout\'s end (round 11: its pipe stops 2 ft short of the diffuser)');
  assert.ok(!terminals[0].vd, 'no second damper: the runout has its own');
  assert.deepEqual(terminals[1].feed, { run: 'SA-3', tap: [10, 35], path: [] }, 'a bigger duct still feeds it from its end');
  assert.ok(terminals[1].vd, 'with the damper the notes ask for');
  // AlmostCAD TAKEOFF builds no cap and no spin-in on the runout's end, the flex leaving it
  const job = normalizeJob({ job: 'test', ceiling: 96, structure: 140, air_types: { B: { service: 'SUPPLY', type: 'DIFFUSER', face_in: '24 x 24', neck_in: '8" DIA' } }, runs: out.runs.map((r) => ({ ...r, acc: [] })), terminals });
  const model = buildModel(job);
  assert.ok(!model.pieces.some((p) => p.run === 'SA-2' && p.kind === 'cap'), 'no cap on its end');
  assert.ok(!model.pieces.some((p) => p.kind === 'collar' && p.terminal === 'B-1'), 'no spin-in for it');
  assert.ok(model.parts.some((p) => p.kind === 'flex' && p.tag === 'B-1' && p.onEnd), 'the flex on the end');
});

test('AlmostCAD TAKEOFF: a grille at a duct\'s end connects it; a diffuser at a duct\'s very end has nothing out past it; an open-ended duct is no error', () => {
  const job = normalizeJob({
    job: 'test', ceiling: 96, structure: 140, air_types: {
      A: { service: 'SUPPLY', type: 'DIFFUSER', face_in: '24 x 24', neck_in: '6" DIA' },
      I: { service: 'RETURN', type: 'GRILLE', face_in: '14 x 8', neck_in: '12 x 6' },
    },
    runs: [
      { id: 'SA-1', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[12, 12]], start: { k: 'open', note: 'Open ended (X tag)' }, end: { k: 'cap' } },
      { id: 'RA-1', sys: 'RA', pts: [[0, 10], [10, 10]], sizes: [[12, 6]], start: { k: 'drop', grille: 'I-1' }, end: { k: 'drop', grille: 'I-2' } },
    ],
    terminals: [
      { tag: 'A-1', type: 'A', sys: 'SA', xy: [10.2, 0], feed: { run: 'SA-1', tap: [10, 0], path: [] } },
      { tag: 'I-1', type: 'I', sys: 'RA', xy: [0, 10] },
      { tag: 'I-2', type: 'I', sys: 'RA', xy: [10, 10] },
    ],
  });
  const model = buildModel(job);
  const spin = model.pieces.find((p) => p.kind === 'collar' && p.terminal === 'A-1');
  assert.ok(spin, 'its spin-in');
  assert.ok(spin.at[0] <= 10 * 12 + 0.01, 'in the duct\'s end, not out past it');
  assert.deepEqual(spin.axis, [0, 0, -1], 'down out of the duct\'s bottom');
  const problems = runChecks(job, model).problems || runChecks(job, model);
  const list = Array.isArray(problems) ? problems : problems.items || [];
  assert.ok(!list.some((p) => p.key === 'grille:I-2'), 'the grille at the duct\'s end is connected');
  assert.ok(!list.some((p) => p.key?.startsWith('open:SA-1')), 'the open-ended duct is no open-end error');
  assert.ok(list.some((p) => p.key?.startsWith('openended:SA-1') && p.sev === 'info'));
});

test('a new duct\'s end meets existing duct: two lighter lines carry on from it, one each side (round 7, a renovation)', async () => {
  const { existingAt } = await import('../src/jdtakeoff/engine/endsymbols.js');
  const ppf = 9;
  const paths = [{ w: 1.26 }, { w: 0.36 }, { w: 0.36, dash: [3, 2] }];
  // a 12" new duct (9 pt) ending at x = 100 going right: the existing duct's walls on from x = 100
  const end = { p: [100, 200], out: [1, 0], d: 9 };
  const ctx = (segs) => ({ segs, index: new SegIndex(segs), paths });
  const walls = (x0, x1, half, p = 1) => [seg(x0, 200 - half, x1, 200 - half, p), seg(x0, 200 + half, x1, 200 + half, p)];
  assert.equal(existingAt(end, ctx(walls(100, 160, 4.5)), { ductPen: 1.26, ptPerFt: ppf }), true, 'the same size carrying on');
  assert.equal(existingAt(end, ctx(walls(101, 160, 10)), { ductPen: 1.26, ptPerFt: ppf }), true, 'a bigger existing duct (27" wide)');
  assert.equal(existingAt(end, ctx(walls(100, 160, 4.5, 0)), { ductPen: 1.26, ptPerFt: ppf }), false, 'drawn in the duct\'s pen: new duct, not existing');
  assert.equal(existingAt(end, ctx(walls(100, 160, 4.5, 2)), { ductPen: 1.26, ptPerFt: ppf }), false, 'dashed: above or below, not carrying on');
  assert.equal(existingAt(end, ctx(walls(40, 160, 4.5)), { ductPen: 1.26, ptPerFt: ppf }), false, 'lines that run past the end both ways (a corridor\'s walls): not a duct starting there');
  assert.equal(existingAt(end, ctx(walls(100, 103, 4.5)), { ductPen: 1.26, ptPerFt: ppf }), false, 'too short to be a duct');
  assert.equal(existingAt(end, ctx(walls(100, 160, 30)), { ductPen: 1.26, ptPerFt: ppf }), false, 'too far apart (walls 80" apart)');
  assert.equal(existingAt(end, ctx([seg(100, 195.5, 160, 195.5, 1)]), { ductPen: 1.26, ptPerFt: ppf }), false, 'one line alone');
});

test('air devices drawn in a lighter pen than the typed new ones are existing (round 7, a renovation); one pen for all, none are', async () => {
  const { existingDevices } = await import('../src/jdtakeoff/engine/plan.js');
  const box = (x, y, p, s = 18) => [seg(x, y, x + s, y, p), seg(x + s, y, x + s, y + s, p), seg(x + s, y + s, x, y + s, p), seg(x, y + s, x, y, p), seg(x, y, x + s, y + s, p)];
  const make = (newPen) => {
    const paths = [{ w: newPen }, { w: 0.36 }];
    const segs = [...box(0, 0, 0), ...box(100, 0, 1), ...box(200, 0, 0), ...box(300, 0, 1, 6), ...box(400, 0, 0, 6), ...box(500, 0, 1, 6), seg(640, -200, 640, 200, 0), ...box(655, 0, 1, 6), ...box(100, 40, 1)];
    const devices = [
      { letter: 'S1', how: 'leader', x0: 0, y0: 0, x1: 18, y1: 18 },
      { letter: null, x0: 100, y0: 0, x1: 118, y1: 18 },
      { letter: null, x0: 200, y0: 0, x1: 218, y1: 18 },
      // (typed by its face size alone: an existing diffuser of a new type's size)
      { letter: 'S3', how: 'size', x0: 100, y0: 40, x1: 118, y1: 58 },
    ];
    const tags = [
      { style: 'cfm', letter: null, devices: [], leader: [303, 3] },
      { style: 'cfm', letter: null, devices: [], leader: [403, 3] },
      { style: 'cfm', letter: 'S1', devices: [], leader: [303, 3] },
      // no leader, no device found (a sidewall register on a duct): what is within 2 ft of the label decides
      { style: 'cfm', letter: null, devices: [], leader: null, cx: 510, cy: 10, r: 3 },
      { style: 'cfm', letter: null, devices: [], leader: null, cx: 650, cy: 10, r: 3 },
    ];
    existingDevices(devices, tags, { segs, index: new SegIndex(segs), paths, ptPerFt: ppf });
    return { devices, tags };
  };
  const { devices, tags } = make(0.84);
  assert.deepEqual(devices.map((d) => !!d.existing), [false, true, false, true], 'the thin one with no type is existing; the heavy one with no type is new; a thin one typed by its size alone is existing');
  assert.deepEqual(tags.map((t) => !!t.existing), [true, false, false, true, false], 'a cfm label whose leader ends on thin lines is existing; on heavy ones, or with a type, it is not; with no leader, only thin lines near it: existing; a heavy line passing by: not');
  const one = make(0.36);
  assert.ok(!one.devices.some((d) => d.existing) && !one.tags.some((t) => t.existing), 'every symbol in one pen: nothing is taken for existing');
});

test('a runout\'s last leg runs square into its diffuser: its corner moves along the leg before it (no 75° elbow)', async () => {
  const { squareLastLeg } = await import('../src/jdtakeoff/engine/exports.js');
  // off its branch at x 61.14 west to the drawn elbow at 55.97, then to the diffuser's middle at (55.31, 28.27)
  const out = squareLastLeg([61.14, 25.76], [[55.97, 25.76], [55.31, 28.27]]);
  assert.deepEqual(out.map((p) => p.map((v) => Math.round(v * 100) / 100)), [[55.31, 25.76], [55.31, 28.27]]);
  // square already, or one leg only: as it was
  assert.deepEqual(squareLastLeg([0, 0], [[5, 0], [5, 3]]), [[5, 0], [5, 3]]);
  assert.deepEqual(squareLastLeg([0, 0], [[5, 0]]), [[5, 0]]);
  // the diffuser far off the corner (more than a foot along): left for a look
  assert.deepEqual(squareLastLeg([0, 0], [[5, 0], [7, 3]]), [[5, 0], [7, 3]]);
  // through connectTerminals: the feed's path is square
  const runs = [
    { id: 'SA-1', sys: 'SA', pts: [[61.14, 20], [61.14, 30]], sizes: [[14, 10]], start: { k: 'open' }, end: { k: 'cap' }, confidence: 'confirmed' },
    { id: 'SA-2', sys: 'SA', pts: [[61.14, 25.76], [55.97, 25.76], [55.31, 28.27]], sizes: [[8], [8]], start: { k: 'tap', on: 'SA-1' }, end: { k: 'drop', grille: 'B-5' }, confidence: 'confirmed' },
  ];
  const terminals = [{ tag: 'B-5', type: 'B', sys: 'SA', xy: [55.31, 28.27] }];
  const airTypes = { B: { service: 'SA', neck: { shape: 'round', w: 8, d: 8 }, neckIn: 8 } };
  connectTerminals(runs, terminals, airTypes);
  assert.deepEqual(terminals[0].feed.path.map((p) => p.map((v) => Math.round(v * 100) / 100)), [[55.31, 25.76], [55.31, 26.27]]); // (round 11: 2 ft of flex into it)
});

test('the views read by default: plans at 1/8" to 1/4", and enlarged duct plans to 1/2" - not their sections or piping (round 7)', async () => {
  const { defaultPlanView } = await import('../src/jdtakeoff/engine/index.js');
  const plan = { kind: 'plan' };
  const v = (title, ptPerFt) => ({ title, ptPerFt });
  assert.ok(defaultPlanView(plan, v('FIRST FLOOR PLAN - HVAC', 9)));
  assert.ok(defaultPlanView(plan, v('ROOF PLAN', 18)));
  assert.ok(defaultPlanView(plan, v('BOILER ROOM - HVAC ENLARGED', 36)), 'an enlarged plan at 1/2"');
  assert.ok(defaultPlanView(plan, v('FAN ROOM ENLARGED PLAN', 27)), 'at 3/8"');
  assert.ok(!defaultPlanView(plan, v('BOILER ROOM - PIPING ENLARGED', 36)), 'its piping plan');
  assert.ok(!defaultPlanView(plan, v('BOILER ROOM - SECTION VIEW', 36)), 'its section');
  assert.ok(!defaultPlanView(plan, v('TOILET EXHAUST DETAIL', 36)));
  assert.ok(!defaultPlanView(plan, v('AHU-1 SECTION VIEW', 18)), 'a section at the plan\'s own 1/4" scale');
  assert.ok(!defaultPlanView(plan, v('FAN COIL ELEVATION', 9)), 'an elevation at 1/8"');
  assert.ok(defaultPlanView(plan, v('ENLARGED PLAN - SECTION B', 18)), 'a plan of one section of the building');
  assert.ok(defaultPlanView(plan, v('MECHANICAL PIPING', 9)), 'a piping view at 1/8" is still read (pipes)');
  assert.ok(!defaultPlanView(plan, v('ENLARGED PLAN', 48)), 'larger than 1/2"');
  assert.ok(!defaultPlanView(plan, v('SITE PLAN', 2.25)));
  assert.ok(!defaultPlanView({ kind: 'details' }, v('ENLARGED PLAN', 36)), 'not on a plan sheet');
  // (round 9) a demolition view on a plan sheet is no new work, at any scale (its sheet goes as one takeoff)
  assert.ok(!defaultPlanView(plan, v('PENTHOUSE - DEMO', 36)), 'an enlarged room\'s demolition beside it');
  assert.ok(!defaultPlanView(plan, v('PARTIAL FLOOR PLAN - AREA A - DEMOLITION', 9)));
  assert.ok(defaultPlanView(plan, v('DEMONSTRATION KITCHEN - HVAC', 9)), 'a room named DEMONSTRATION is no demolition');
});
