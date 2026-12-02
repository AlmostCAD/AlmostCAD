// A view whose ducts are drawn at another scale than its title says (round 7: a roof plan titled 1/8" = 1'-0" with its
// ducts drawn at 1/4" - each duct drawn twice its width, its run twice as long - read every duct twice its size and length,
// and no size label fitted): the size labels against the drawn widths say the scale. Made-up stretches and labels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scaleFromLabels } from '../src/jdtakeoff/engine/ducts.js';

// a horizontal stretch from x0 to x1 at height y, drawn d points wide
const st = (x0, x1, y, d) => ({ dir: [1, 0], nrm: [0, 1], u0: x0, u1: x1, rho: y, dPt: d, theta: 0 });
const label = (text, x, y) => ({ text, x, y, ang: 0, size: 6, at: null });

test('size labels on ducts drawn twice as wide as the title\'s scale says: read at twice it', () => {
  const ppf = 9; // the title's 1/8" = 1'-0"
  // a 12x8, a 16" round and a 10x6 drawn at 1/4": 18, 24 and 15 points wide
  const S = [st(100, 400, 500, 18), st(100, 400, 600, 24), st(500, 800, 500, 15)];
  const L = [label('12x8 SA', 250, 515), label('16"Ø EA', 250, 618), label('10x6 RA', 650, 512)];
  assert.equal(scaleFromLabels(S, L, { ptPerFt: ppf }), 2);
  // drawn at the title's scale: 9, 12 and 7.5 points - nothing to say
  const T = [st(100, 400, 500, 9), st(100, 400, 600, 12), st(500, 800, 500, 7.5)];
  assert.equal(scaleFromLabels(T, L, { ptPerFt: ppf }), null);
  // one label alone is not enough, nor labels that disagree among themselves
  assert.equal(scaleFromLabels(S.slice(0, 1), L.slice(0, 1), { ptPerFt: ppf }), null);
  assert.equal(scaleFromLabels([S[0], T[1], T[2]], L, { ptPerFt: ppf }), null);
  // drawn at 3/16" under a 1/4" title: three quarters
  const U = [st(100, 400, 500, 13.5 * 12 / 12), st(100, 400, 600, 18), st(500, 800, 500, 11.25)];
  assert.equal(scaleFromLabels(U, L, { ptPerFt: 18 }), 0.75);
});
