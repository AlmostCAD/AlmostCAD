// Tests for AlmostTakeoff reading shoe taps (0.43.0, engine 1.12; from a walk-through): two branches
// meeting a main from both sides at one spot, each with a shoe drawn at the main's wall, are two taps - never one duct
// passing under the main; a duct drawn broken through another (no shoe) still passes under it; dashed walls inside the
// crossed duct say "under"; a shoe's flare says which way it opens. Made-up geometry only, at 1/8" = 1'-0" (9 points a
// foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallsOf, pairWalls, stretchesOf } from '../src/jdtakeoff/engine/ducts.js';
import { linkStretches } from '../src/jdtakeoff/engine/ductgraph.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';

const ppf = 9;
const seg = (x1, y1, x2, y2, p) => ({ x1, y1, x2, y2, ...(p != null ? { p } : {}) });

// a 10" main running up (x 0..7.5, y 0..120) and a 12" branch each side of it at y 60 (walls y 55.5 / 64.5), stopping at
// the main's walls; shoes: an angled line from each branch's upper wall out to the main's wall, opening upward
function cross({ shoes = true, dashed = false } = {}) {
  const S = [
    seg(0, 0, 0, 120), seg(7.5, 0, 7.5, 120), seg(0, 0, 7.5, 0), seg(0, 120, 7.5, 120),
    // the left branch (x -40..0), the right one (x 7.5..47.5), their outer ends closed
    seg(-40, 55.5, -3, 55.5), seg(-40, 64.5, -3, 64.5), seg(-40, 55.5, -40, 64.5),
    seg(10.5, 55.5, 47.5, 55.5), seg(10.5, 64.5, 47.5, 64.5), seg(47.5, 55.5, 47.5, 64.5),
  ];
  if (shoes) S.push(seg(-3, 64.5, 0, 67.5), seg(-3, 55.5, 0, 55.5), seg(10.5, 64.5, 7.5, 67.5), seg(10.5, 55.5, 7.5, 55.5));
  else S.push(seg(-3, 64.5, 0, 64.5), seg(-3, 55.5, 0, 55.5), seg(10.5, 64.5, 7.5, 64.5), seg(10.5, 55.5, 7.5, 55.5));
  if (dashed) for (const y of [55.5, 64.5]) S.push(seg(1, y, 2.5, y), seg(4, y, 5.5, y));
  return S;
}
function read(segs, { lines = null } = {}) {
  const index = new SegIndex(segs);
  const bands = pairWalls(wallsOf(segs), { minPt: 2.6, maxPt: 48, segs });
  const stretches = stretchesOf(bands, { ptPerFt: ppf, segs, index }).filter((s) => s.u1 - s.u0 >= 5);
  const { links } = linkStretches(stretches, { segs, index, ptPerFt: ppf, lines });
  return { stretches, links };
}
const across = (st) => st.filter((s) => Math.abs(s.dir[1]) < 0.01 && s.wIn > 10);

test('two branches with shoes at a main\'s walls, lined up across it: two branches tapping it, not one duct', () => {
  const { stretches, links } = read(cross());
  const br = across(stretches);
  assert.equal(br.length, 2, `two branches (${br.map((s) => `${s.a[0]}..${s.b[0]}`).join(', ')})`);
  const taps = links.filter((l) => l.kind === 'tap');
  assert.equal(taps.length, 2, 'each taps the main');
  assert.ok(taps.every((l) => l.shoe), 'both read as shoe taps');
  // the shoes open upward (the way their angled line runs along the main)
  assert.ok(taps.every((l) => l.shoe.flare[1] > 0.99), JSON.stringify(taps.map((l) => l.shoe.flare)));
  assert.ok(!links.some((l) => (l.kind === 'joint' || l.kind === 'transition') && across(stretches).length === 2 && l.from && l.to && Math.abs(stretches[l.from.s].dir[1]) < 0.01 && Math.abs(stretches[l.to.s].dir[1]) < 0.01), 'no joint across the main');
});

test('a duct drawn broken through another with no shoe stays one duct passing it (the old reading)', () => {
  const { stretches, links } = read(cross({ shoes: false }));
  const br = across(stretches);
  // one stretch across the main, or two joined end to end - never two taps on it
  const taps = links.filter((l) => l.kind === 'tap' && br.some((s) => stretches.indexOf(s) === l.from.s));
  assert.equal(taps.length, 0, 'no taps on the main');
});

test('a shoe at the main\'s wall wins over hidden lines drawn on through it: still two taps', () => {
  const segs = cross({ shoes: true, dashed: true });
  const index = new SegIndex(segs);
  const { links } = read(segs, { lines: { segs, index } });
  const taps = links.filter((l) => l.kind === 'tap' && l.shoe);
  assert.equal(taps.length, 2, 'two shoe taps');
});
