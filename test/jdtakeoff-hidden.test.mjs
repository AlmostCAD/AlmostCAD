// Tests for AlmostTakeoff following a runout drawn hidden under a main to the air device beneath it (0.43.0, engine
// 1.12; an answer key): the runout stops at the main's wall and its walls go on as fine dashes inside
// it - straight on to a device past it, or round a hidden elbow along the main to a device under it. The runout feeds
// that device and does not tap the main. Made-up geometry only, at 1/8" = 1'-0" (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallsOf, pairWalls, stretchesOf } from '../src/jdtakeoff/engine/ducts.js';
import { linkStretches } from '../src/jdtakeoff/engine/ductgraph.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';

const ppf = 9;
const HEAVY = 0, FINE = 1;
const paths = [{ w: 1.2 }, { w: 0.24 }];
const seg = (x1, y1, x2, y2, p = HEAVY) => ({ x1, y1, x2, y2, p });
// dashes from (x1,y1) to (x2,y2): 4.5 pt pieces, 2.2 pt gaps
function dashed(x1, y1, x2, y2) {
  const L = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / L, uy = (y2 - y1) / L, out = [];
  for (let t = 0; t < L - 0.2; t += 6.7) { const e = Math.min(L, t + 4.5); out.push(seg(x1 + ux * t, y1 + uy * t, x1 + ux * e, y1 + uy * e, FINE)); }
  return out;
}
const box = (x0, y0, x1, y1, letter = 'A') => ({ x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, letter });

// an 18" main running up (walls x 0 / 13.5, y 0..200) and a 6" runout from the left (walls y 97.75 / 102.25) stopping
// at its wall; the runout's walls go on dashed inside the main
function plan({ turn }) {
  const S = [
    seg(0, 0, 0, 200), seg(13.5, 0, 13.5, 200), seg(0, 0, 13.5, 0), seg(0, 200, 13.5, 200),
    seg(-60, 97.75, 0, 97.75), seg(-60, 102.25, 0, 102.25), seg(-60, 97.75, -60, 102.25),
  ];
  const devices = [];
  if (turn) {
    // round a hidden elbow down along the far wall: the inner wall at x 9, down to a device under the main at y 40..58
    S.push(...dashed(0, 97.75, 9, 97.75), ...dashed(0, 102.25, 13.5, 102.25), ...dashed(9, 97.75, 9, 62), seg(9, 62, 13.5, 62, FINE));
    devices.push(box(2, 140, 20, 158), box(2, 40, 20, 58));
  } else {
    // straight on under it to a device just past its far wall
    S.push(...dashed(0, 97.75, 13.5, 97.75), ...dashed(0, 102.25, 13.5, 102.25));
    devices.push(box(15, 91, 33, 109));
  }
  return { S, devices };
}
function read({ S, devices }) {
  const index = new SegIndex(S);
  const heavy = S.filter((g) => g.p === HEAVY);
  const bands = pairWalls(wallsOf(heavy), { minPt: 2.6, maxPt: 48, segs: heavy });
  const stretches = stretchesOf(bands, { ptPerFt: ppf, segs: heavy, index: new SegIndex(heavy) }).filter((s) => s.u1 - s.u0 >= 5);
  const { links } = linkStretches(stretches, { segs: heavy, index: new SegIndex(heavy), ptPerFt: ppf, devices, lines: { segs: S, index, paths } });
  const run = stretches.findIndex((s) => Math.abs(s.dir[1]) < 0.01 && s.wIn < 10);
  const main = stretches.findIndex((s) => Math.abs(s.dir[0]) < 0.01 && s.wIn > 14);
  return { stretches, links, run, main };
}

test('a runout drawn hidden straight on under a main feeds the device past it, not a tap on the main', () => {
  const { links, run, main } = read(plan({ turn: false }));
  assert.ok(run >= 0 && main >= 0, 'the runout and the main are read');
  const at = links.filter((l) => l.from?.s === run && l.from.w === 'b');
  assert.equal(at.length, 1);
  assert.equal(at[0].kind, 'device', JSON.stringify(at[0].kind));
  assert.equal(at[0].device, 0);
  assert.deepEqual(at[0].through, [main]);
});

test('a runout drawn hidden round an elbow along the main feeds the device the dashes run to, with the corner on its way', () => {
  const { links, run } = read(plan({ turn: true }));
  const l = links.find((x) => x.from?.s === run && x.from.w === 'b');
  assert.equal(l?.kind, 'device');
  assert.equal(l.device, 1, 'the device below, the way the elbow turns - not the one above');
  assert.ok(l.via && Math.abs(l.via[0][1] - 100) < 1, JSON.stringify(l.via));
});

test('no dashes inside the main: the runout taps it as before', () => {
  const p = plan({ turn: false });
  p.S = p.S.filter((g) => g.p === HEAVY);
  const { links, run } = read(p);
  const l = links.find((x) => x.from?.s === run && x.from.w === 'b');
  assert.notEqual(l?.kind === 'device' && l.hidden, true);
});

test('a duct on one centreline with a narrower duct drawn over it in between: one duct passing under, not two ends', () => {
  // a 12" duct (9 pt) up to y 50 and on from y 155, an 8" duct (6 pt) drawn on the same centreline from y 60 to 145,
  // turning off at both ends
  const S = [
    seg(-4.5, 0, -4.5, 50), seg(4.5, 0, 4.5, 50), seg(-4.5, 0, 4.5, 0), seg(-4.5, 50, 4.5, 50),
    seg(-3, 60, -3, 145), seg(3, 60, 3, 145),
    // (the narrow duct turns off at both ends: elbows into 8" ducts going right)
    seg(6, 54, 60, 54), seg(6, 60, 60, 60), seg(60, 54, 60, 60), seg(6, 145, 60, 145), seg(6, 151, 60, 151), seg(60, 145, 60, 151),
    seg(-4.5, 155, -4.5, 220), seg(4.5, 155, 4.5, 220), seg(-4.5, 155, 4.5, 155), seg(-4.5, 220, 4.5, 220),
  ];
  const index = new SegIndex(S);
  const bands = pairWalls(wallsOf(S), { minPt: 2.6, maxPt: 48, segs: S });
  const stretches = stretchesOf(bands, { ptPerFt: ppf, segs: S, index }).filter((s) => s.u1 - s.u0 >= 5);
  const { links } = linkStretches(stretches, { segs: S, index, ptPerFt: ppf, lines: { segs: S, index, paths } });
  const wide = stretches.map((s, i) => [s, i]).filter(([s]) => s.wIn > 10).map(([, i]) => i);
  const narrow = stretches.findIndex((s) => s.wIn < 10 && Math.abs(s.dir[0]) < 0.01);
  assert.equal(wide.length, 2);
  const l = links.find((x) => x.to && wide.includes(x.from.s) && wide.includes(x.to.s));
  assert.ok(l, `the two wide pieces join (${links.map((x) => x.kind).join(', ')})`);
  assert.deepEqual(l.through, [narrow]);
});
