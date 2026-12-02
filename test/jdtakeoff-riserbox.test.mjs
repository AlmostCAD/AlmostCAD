// Risers drawn as deep along their duct as the duct's own depth, or smaller than their duct (round 7: a 24x10 turning
// down was drawn 24 across the duct and 10 along it, a 14x16 riser up off a 28x8's end as a 14x16 box with an X - only
// a square box the duct's width was read as a turn, and the ducts ran on past them). A closed box on the duct's
// centreline with its slash or X corner to corner is a turn; a transition's cheeks or a slash with no box are not.
// Made-up drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { endSymbol } from '../src/jdtakeoff/engine/endsymbols.js';

const PPF = 18; // 1/4" = 1'-0"
const IN = PPF / 12;
/** A duct running east to x 100 (its end), w inches wide, on y 100; more lines added by the caller. */
function duct(wIn) {
  const segs = [], paths = [];
  const h = (wIn * IN) / 2;
  const line = (x1, y1, x2, y2, w = 1.2) => { paths.push({ w, dash: false }); segs.push({ x1, y1, x2, y2, p: paths.length - 1 }); };
  line(0, 100 - h, 100, 100 - h); line(0, 100 + h, 100, 100 + h);
  const index = { query: () => segs.map((_, i) => i) };
  return { segs, paths, line, h, end: { p: [100, 100], out: [1, 0], d: wIn * IN }, ctx: { segs, index, paths } };
}

test('a 24x10 turning down drawn 24 across and 10 along, its slash corner to corner, is a turn at the end', () => {
  const D = duct(24);
  const x0 = 100 - 10 * IN;
  D.line(x0, 100 - D.h, x0, 100 + D.h); D.line(100, 100 - D.h, 100, 100 + D.h); // its lines across, both ends
  D.line(x0, 100 - D.h, 100, 100 + D.h, 0.84); // the slash
  const s = endSymbol(D.end, D.ctx);
  assert.equal(s?.kind, 'turn');
  assert.ok(Math.abs(s.center[0] - (x0 + 100) / 2) < 0.5 && Math.abs(s.center[1] - 100) < 0.5, `at the box's middle (${s.center})`);
  assert.ok(Math.abs(s.along - 10 * IN) < 0.5, `10" deep along the duct (${s.along})`);
  assert.equal(s.size, undefined, 'the duct\'s own size');
});

test('a 14x16 riser drawn as a closed box with an X off a 28x8\'s end is a turn of its own size', () => {
  const D = duct(28);
  const a = 100 - 6, b = a + 16 * IN, w = 7 * IN; // 14" across, 16" along, from 6 points inside the end on
  D.line(a, 100 - w, b, 100 - w); D.line(b, 100 - w, b, 100 + w); D.line(b, 100 + w, a, 100 + w); D.line(a, 100 + w, a, 100 - w);
  D.line(a, 100 - w, b, 100 + w, 0.84); D.line(a, 100 + w, b, 100 - w, 0.84);
  // the transition's lines from the duct's corners to the box's
  D.line(100, 100 - D.h, a + 6, 100 - w); D.line(100, 100 + D.h, a + 6, 100 + w);
  const s = endSymbol(D.end, D.ctx);
  assert.equal(s?.kind, 'turn');
  assert.equal(s.up, true, 'a solid X: up');
  assert.ok(s.size && Math.abs(s.size[0] - 14 * IN) < 0.6 && Math.abs(s.size[1] - 16 * IN) < 0.6, `its own 14x16 (${s.size})`);
});

test('a transition\'s cheeks out to a wider box, and a slash with no box round it, are no turn', () => {
  const D = duct(12);
  // cheeks angling out from the 12" duct's corners to a 24" box's corners 6" on, the box's far side drawn
  const c = 100 + 6 * IN, W = 12 * IN;
  D.line(100, 100 - D.h, c, 100 - W); D.line(100, 100 + D.h, c, 100 + W); D.line(c, 100 - W, c, 100 + W);
  assert.equal(endSymbol(D.end, D.ctx), null, 'a transition');
  const E = duct(24);
  E.line(100 - 10 * IN, 100 - E.h, 100, 100 + E.h, 0.84); // a slash, no lines across
  assert.equal(endSymbol(E.end, E.ctx), null, 'a slash alone');
});
