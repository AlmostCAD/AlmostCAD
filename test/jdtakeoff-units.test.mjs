// A unit drawn in the duct's pen as a box (engine 1.9): its sides pair like a wide duct (an 86" rooftop unit read as 12 ft
// of 86" duct, a condensing unit with its pad as narrow ducts round it). An unsized "duct" with a unit's tag written
// inside it is the unit; the pieces lying wholly within a foot of its box go with it; a duct running to it stays.
// Made-up stretches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leaveOutUnits } from '../src/jdtakeoff/engine/ducts.js';

const PPF = 9; // 1/8" = 1'-0"
/** A stretch from a to b, its width in points, sized or not. */
function stretch(a, b, dPt, size = null) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], nrm = [-dir[1], dir[0]];
  const u0 = dir[0] * a[0] + dir[1] * a[1];
  return { a, b, dir, nrm, rho: nrm[0] * a[0] + nrm[1] * a[1], u0, u1: u0 + L, dPt, size };
}

test('a unit\'s box with its tag inside is left out, and the narrow pieces round it; a duct to it is not', () => {
  const box = stretch([100, 500], [100, 606], 64); // a 7 ft x 7 ft box: 85" "wide"
  const padL = stretch([62, 500], [62, 606], 6); // the pad round it, paired as a narrow duct along each side
  const padR = stretch([138, 500], [138, 606], 6);
  const duct = stretch([100, 606], [100, 800], 18, { w: 24, d: 12 }); // a sized duct running from the unit
  const loose = stretch([100, 620], [100, 760], 12); // an unsized duct running on from it (ends outside the box)
  const other = stretch([400, 500], [400, 606], 64); // a wide box with no unit's tag in it: kept
  const tags = [{ t: 'ACCU-1', cx: 100, cy: 553, size: 9 }];
  const found = [];
  const kept = leaveOutUnits([box, padL, padR, duct, loose, other], tags, PPF, found);
  assert.deepEqual(kept, [duct, loose, other]);
  assert.deepEqual(found, ['ACCU-1'], 'the unit left out is named (the takeoff says so)');
  assert.deepEqual(leaveOutUnits([box, padL], [], PPF), [box, padL], 'no unit tags: nothing left out');
  const sized = { ...box, size: { w: 84, d: 24 } };
  assert.deepEqual(leaveOutUnits([sized], tags, PPF), [sized], 'a duct sized on the drawing is a duct, whatever is written in it');
});

test('a unit\'s tag beside its box, its leader ending inside, names the box too; a size only by its depth is no size', () => {
  const box = stretch([100, 500], [100, 590], 30); // a 10 ft x 40" fan coil drawn in the duct's pen
  const duct = stretch([300, 500], [300, 590], 30); // a duct beside it, with the tag's leader ending outside it
  const tag = { t: 'FCU-1', cx: 200, cy: 540, size: 9, at: [104, 545] }; // written between them, its leader into the box
  const found = [];
  assert.deepEqual(leaveOutUnits([box, duct], [tag], PPF, found), [duct]);
  assert.deepEqual(found, ['FCU-1']);
  assert.deepEqual(leaveOutUnits([box, duct], [{ ...tag, at: null }], PPF), [box, duct], 'no leader: the tag names neither');
  assert.deepEqual(leaveOutUnits([box, duct], [{ ...tag, at: [200, 545] }], PPF), [box, duct], 'its leader ends between them');
  const byDepth = { ...box, size: { w: 27, d: 6 }, sizeByDepth: true };
  assert.deepEqual(leaveOutUnits([byDepth], [tag], PPF), [], 'a size it only took by its depth');
});

test('a unit\'s box left out is kept as its shape (round 7: the takeoff gets the unit where it is drawn, with its size)', () => {
  const box = stretch([100, 500], [127, 500], 16.5); // a fan coil: 36" x 22" at 1/8"
  const tag = { t: 'FCU-1', cx: 113, cy: 500, size: 9 };
  const shapes = [];
  leaveOutUnits([box], [tag], PPF, [], shapes);
  assert.equal(shapes.length, 1);
  assert.equal(shapes[0].tag, 'FCU-1');
  assert.deepEqual([shapes[0].a, shapes[0].b, shapes[0].dPt], [[100, 500], [127, 500], 16.5]);
});

test('the units sent to the takeoff: where, how big; a fan coil\'s ducts end on its long sides', async () => {
  const { unitsOf } = await import('../src/jdtakeoff/engine/exports.js');
  const box = { tag: 'FCU-1', ...stretch([100, 500], [127, 500], 16.5) };
  const ft = ([x, y]) => [x / PPF, y / PPF];
  // a duct ending on the middle of its long side: its ends are across the box (22" between them, its 36" across)
  const [u] = unitsOf([box], ft, PPF, [{ tag: 'FCU-1', p: [113.5, 508.25] }]);
  assert.deepEqual(u, { tag: 'FCU-1', type: 'FCU', xy: [113.5 / PPF, 500 / PPF], size: { l: 22, w: 36, h: 12 }, dir: [-0, 1] });
  // an air handler with a duct on its end: along its length
  const ahu = { ...box, tag: 'AHU-1' };
  const [a] = unitsOf([ahu], ft, PPF, [{ tag: 'AHU-1', p: [127, 500] }]);
  assert.deepEqual([a.size.l, a.size.w, a.dir], [36, 22, [1, 0]]);
  // no duct on it: a fan coil across, any other unit along; the biggest box of a tag only
  assert.deepEqual(unitsOf([box], ft, PPF)[0].dir, [-0, 1]);
  assert.deepEqual(unitsOf([ahu, { ...ahu, ...stretch([100, 600], [110, 600], 10) }], ft, PPF).map((x) => x.size.l), [36]);
});

test('a unit\'s tag sharing a line with a size is still its tag (round 7: a return\'s size and a fan coil\'s tag read as one line)', async () => {
  const { tagLines } = await import('../src/jdtakeoff/engine/index.js');
  const isTag = (t) => /^FCU-\d+$/.test(t);
  const lines = [
    { t: '20"x8" FCU-2', cx: 330, cy: 200, size: 9, x0: 300, y0: 196, x1: 360, y1: 204, words: [{ t: '20"x8"', x0: 300, y0: 196, x1: 326, y1: 204 }, { t: 'FCU-2', x0: 334, y0: 196, x1: 360, y1: 204 }] },
    { t: 'FCU-3', cx: 113, cy: 300, size: 9, x0: 100, y0: 296, x1: 126, y1: 304, words: [{ t: 'FCU-3', x0: 100, y0: 296, x1: 126, y1: 304 }] },
    { t: '10"x8"', cx: 500, cy: 100, size: 9, words: [{ t: '10"x8"', x0: 487, y0: 96, x1: 513, y1: 104 }] },
  ];
  const out = tagLines(lines, isTag);
  assert.deepEqual(out.map((l) => [l.t, l.cx, l.cy, l.size]), [['FCU-2', 347, 200, 9], ['FCU-3', 113, 300, 9]]);
  assert.deepEqual([out[0].x0, out[0].x1], [334, 360], 'its own box, for its leader');
});

test('a unit\'s tag is the tag alone - not a keynote\'s number written after it on the line (round 7: "DH-7 3")', async () => {
  const { tagLines, UNIT_TAG } = await import('../src/jdtakeoff/engine/index.js');
  const isTag = (t) => UNIT_TAG.test(t);
  for (const t of ['DH-7', 'EF-1C-03', 'RTU-2A', 'FCU-12', 'AHU-1.2']) assert.ok(isTag(t), t);
  for (const t of ['DH-7 3', 'FCU-1 (E)', 'EF-', 'VAV-1']) assert.ok(!isTag(t), t);
  const lines = [
    { t: 'DH-7 3', cx: 330, cy: 200, size: 9, x0: 300, y0: 196, x1: 360, y1: 204, words: [{ t: 'DH-7', x0: 300, y0: 196, x1: 326, y1: 204 }, { t: '3', x0: 334, y0: 196, x1: 342, y1: 204 }] },
    { t: 'FCU-1 (E)', cx: 113, cy: 300, size: 9, x0: 100, y0: 296, x1: 140, y1: 304, words: [{ t: 'FCU-1', x0: 100, y0: 296, x1: 126, y1: 304 }, { t: '(E)', x0: 130, y0: 296, x1: 140, y1: 304 }] },
  ];
  assert.deepEqual(tagLines(lines, isTag).map((l) => l.t), ['DH-7', 'FCU-1']);
});
