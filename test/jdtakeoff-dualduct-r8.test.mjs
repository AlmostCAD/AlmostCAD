// Round 8 (dual duct boxes tied to their ducts): a box's tag with a leader puts the box
// where the leader ends (a dual duct box's tag written feet off it); a casing is no smaller than its inlet, and a dual
// duct box's as long or as wide as its two inlets side by side; a dual duct box's casing ends are closed (its ducts join
// it in line or on its sides, never by an elbow onto its end); the bar a tag is drawn with in the duct's pen (under it,
// or between it and its CFM) is no duct's wall. Made-up geometry and tags, at 1/8" = 1'-0" (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallsOf, pairWalls, stretchesOf } from '../src/jdtakeoff/engine/ducts.js';
import { linkStretches, markVavs, vavPoint } from '../src/jdtakeoff/engine/ductgraph.js';
import { tagBars } from '../src/jdtakeoff/engine/notduct.js';

const ppf = 9;
const seg = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });
const rect = (x0, y0, x1, y1) => [seg(x0, y0, x1, y0), seg(x1, y0, x1, y1), seg(x1, y1, x0, y1), seg(x0, y1, x0, y0)];
const stretchesFrom = (segs) => stretchesOf(pairWalls(wallsOf(segs), { minPt: 2.6, maxPt: 48 }), { ptPerFt: ppf });
// a stretch from a to b, d points wide (what stretchesOf gives, by hand)
const piece = (a, b, d) => {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], nrm = [-dir[1], dir[0]];
  return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], dPt: d, wIn: (d / ppf) * 12 };
};

test('a box\'s tag with a leader: the casing where the leader ends, not the short piece by the tag', () => {
  // the casing 16" x 25" (drawn across its ducts: its long side holds the two 12" inlets), 10 ft from its tag; a 7" x
  // 1 ft piece of something right by the tag
  const casing = piece([106, 0], [106, 18.75], 12);
  const decoy = piece([190, 2], [199, 2], 5.25);
  const tag = () => ({ tag: 'DDT-9', x: 200, y: 10 });
  const inlets = new Map([['DDT-9', 12]]), hot = new Map([['DDT-9', 12]]);
  // no leader: the piece by the tag (as before round 8) - unless the box's inlets say it is too small to be the casing
  let v = tag();
  markVavs([piece([106, 0], [106, 18.75], 12), piece([190, 2], [199, 2], 5.25)], [v], { ptPerFt: ppf });
  assert.equal(v.box?.stretch, 1, 'without the schedule: the piece by the tag');
  v = tag();
  const S = [casing, decoy];
  markVavs(S, [v], { ptPerFt: ppf, inlets, hot });
  assert.equal(v.box, undefined, 'a 7" piece is no 12" box\'s casing, and the casing is 10 ft off');
  // its leader ends at the casing's side: that is the box
  v = { ...tag(), lead: [113, 9] };
  assert.deepEqual(vavPoint(v), [113, 9]);
  const S2 = [piece([106, 0], [106, 18.75], 12), piece([190, 2], [199, 2], 5.25)];
  markVavs(S2, [v], { ptPerFt: ppf, inlets, hot });
  assert.equal(v.box?.stretch, 0);
  assert.equal(S2[0].vav, 'DDT-9');
  assert.ok(S2[0].vavDual, 'a dual duct box (its schedule gives a hot deck inlet)');
  // a 14" x 11" piece at the leader's end is too small for two 12" inlets side by side
  v = { ...tag(), lead: [113, 9] };
  markVavs([piece([106, 3], [106, 11.25], 10.5)], [v], { ptPerFt: ppf, inlets, hot });
  assert.equal(v.box, undefined);
  // a single duct box's casing only needs to be as big as its one inlet
  v = { ...tag(), lead: [113, 9] };
  markVavs([piece([106, 3], [106, 11.25], 10.5)], [v], { ptPerFt: ppf, inlets: new Map([['DDT-9', 8]]) });
  assert.equal(v.box?.stretch, 0);
});

test('a dual duct box drawn across its ducts: its discharge on its side joins it; a duct turning past its end does not', () => {
  // the casing: a closed box 12 x 18.75 points (16" x 25"), its long sides at x 100 and 112; the discharge (12", walls
  // at y 5 and 14) runs west from its west side; another duct (16", walls at y -14 and -2) runs west from right under
  // the casing's end
  const segs = [
    ...rect(100, 0, 112, 18.75),
    seg(30, 5, 100, 5), seg(30, 14, 100, 14),
    seg(30, -14, 104, -14), seg(30, -2, 104, -2),
  ];
  const run = (dual) => {
    const S = stretchesFrom(segs);
    const c = S.findIndex((s) => Math.abs(s.dPt - 12) < 0.5 && Math.abs(Math.abs(s.dir[1]) - 1) < 0.01);
    assert.ok(c >= 0, 'the casing pairs along its short way (12 points)');
    S[c].vav = 'DDT-9';
    if (dual) S[c].vavDual = true;
    const { links } = linkStretches(S, { ptPerFt: ppf });
    const dis = S.findIndex((s) => Math.abs(s.dPt - 9) < 0.5);
    const low = S.findIndex((s) => Math.abs(s.dPt - 12) < 0.5 && s !== S[c] && Math.abs(s.dir[0]) > 0.99);
    const onBox = (i) => links.some((l) => l.kind === 'vav' && l.vav?.tag === 'DDT-9' && l.from?.s === i);
    return { dis: onBox(dis), low: onBox(low) };
  };
  const dual = run(true);
  assert.ok(dual.dis, 'its discharge joins it on its side');
  assert.ok(!dual.low, 'the duct turning past its end is not its');
  // (a single duct box's casing takes an elbow tight to its end, as before)
  assert.ok(run(false).low);
});

test('a tag\'s bar drawn in the duct\'s pen is no duct wall; a duct\'s wall under a label is', () => {
  // level text: n = its baseline, a0..a1 = its ends along it
  const line = (t, x0, x1, n, size = 6) => ({ t, x0, x1, y0: n - 0.21 * size, y1: n + 0.74 * size, cx: (x0 + x1) / 2, cy: n + 0.26 * size, size, dx: 1, dy: 0, n, a0: x0, a1: x1, ang: 0 });
  const lines = [
    line('DDT-7', 50, 74, 100), line('900', 54, 68, 90), // a box's tag over its CFM
    line('SA-3', 150, 170, 200), // a tag with an underline
    line('12x10', 250, 274, 300), line('SA', 255, 265, 290), // a size over its system, a duct's wall between
  ];
  const bar = seg(49, 96.5, 75, 96.5);
  const under = seg(150, 198, 171, 198);
  const wall = seg(200, 296.5, 400, 296.5);
  const far = seg(49, 60, 75, 60); // a line along the tag 5 lines under it: not its
  const bars = tagBars(lines, [bar, under, wall, far]);
  assert.ok(bars.has(bar), 'the bar between the tag and its CFM');
  assert.ok(bars.has(under), 'the underline');
  assert.ok(!bars.has(wall), 'a duct\'s wall running on past the label');
  assert.ok(!bars.has(far));
  // written up the sheet (turned 90 degrees): the same
  const up = (t, y0, y1, n, size = 6) => ({ t, x0: -n - 0.74 * size, x1: -n + 0.21 * size, y0, y1, cx: -n - 0.26 * size, cy: (y0 + y1) / 2, size, dx: 0, dy: 1, n, a0: y0, a1: y1, ang: 90 });
  const L2 = [up('DDT-8', 50, 74, 100), up('900', 54, 68, 90)];
  // across = -dy*x + dx*y = -x: between -x = 94.44 and 98.74 -> x = -96.5
  const bar2 = seg(-96.5, 49, -96.5, 75);
  assert.ok(tagBars(L2, [bar2]).has(bar2));
});

test('two walls with a duct drawn in a lighter pen between them are no duct, whichever way that duct\'s lines were drawn', () => {
  // the duct pen's walls at y 0 and 30 (a 40" "duct"); a 13" duct in the symbol pen between them (an existing main the
  // two pass on either side of), its lines drawn right to left a hair off level (they come out at 179.99 degrees)
  const walls = wallsOf([seg(0, 0, 40, 0), seg(0, 30, 40, 30)]);
  const lighter = [seg(60, 10, -20, 10.0002), seg(60, 20, -20, 20.0002)];
  const pairs = (inner) => pairWalls(walls, { minPt: 2.6, maxPt: 48, inner }).filter((b) => Math.abs(b.d - 30) < 0.5);
  assert.equal(pairs([]).length, 1, 'alone, the two walls pair');
  assert.equal(pairs(wallsOf(lighter, { minLen: 2 })).length, 0, 'with the lighter duct between them, not');
  // (and drawn left to right, as before)
  assert.equal(pairs(wallsOf([seg(-20, 10, 60, 10), seg(-20, 20, 60, 20)], { minLen: 2 })).length, 0);
});
