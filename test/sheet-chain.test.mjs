// A contour flange's profile (0.86.0): curves that meet end to end are one chain even when each keeps points of its
// own at the joins (lines drawn one by one, arcs from a tool call), and a profile that is not one chain says why: a
// closed loop, or separate pieces with their free ends and the gap between the nearest two.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveChain } from '../src/sheet/resolve.js';

function ctxOf(ents) {
  const f = { id: 'S', sk: { ents } };
  return { doc: { feature: (id) => (id === 'S' ? f : null) }, sketches: new Map([['S', { frame: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] } }]]) };
}
const P = (x, y) => ({ t: 'point', x, y });
const path = (...ids) => ids.map((id) => ({ sketch: 'S', id }));

test('lines that meet at points of their own are one chain', () => {
  const ents = {
    a1: P(0, 0), a2: P(4, 0), b1: P(4, 0), b2: P(4, 3), c1: P(4, 3), c2: P(6, 3),
    l1: { t: 'line', p1: 'a1', p2: 'a2' }, l2: { t: 'line', p1: 'b2', p2: 'b1' }, l3: { t: 'line', p1: 'c1', p2: 'c2' },
  };
  const { chain } = resolveChain(ctxOf(ents), path('l2', 'l3', 'l1'));
  assert.equal(chain.length, 3);
  // walked end to end from a free end
  const pts = chain.flatMap((s) => [s.a, s.b]);
  for (let k = 1; k < chain.length; k++) assert.deepEqual(chain[k].a, chain[k - 1].b);
  assert.ok(pts.some((p) => p[0] === 0 && p[1] === 0) && pts.some((p) => p[0] === 6 && p[1] === 3));
});

test('a line and an arc that meet are one chain, and the line moves onto the arc end', () => {
  // arc centre (4, 1) radius 1 from (4, 0) to (5, 1); the line ends a hair (5e-6) off the arc's start
  const ents = {
    p0: P(0, 0), p1: P(4, 5e-6), c: P(4, 1), s: P(4, 0), e: P(5, 1),
    l1: { t: 'line', p1: 'p0', p2: 'p1' }, a1: { t: 'arc', c: 'c', s: 's', e: 'e' },
  };
  const { chain } = resolveChain(ctxOf(ents), path('l1', 'a1'));
  assert.equal(chain.length, 2);
  const line = chain.find((s) => s.type === 'line');
  const end = line.a[0] === 0 ? line.b : line.a;
  assert.deepEqual(end, [4, 0]);
});

test('a closed loop says it is closed', () => {
  const ents = {
    a: P(0, 0), b: P(2, 0), c: P(2, 2), d: P(0, 2),
    l1: { t: 'line', p1: 'a', p2: 'b' }, l2: { t: 'line', p1: 'b', p2: 'c' }, l3: { t: 'line', p1: 'c', p2: 'd' }, l4: { t: 'line', p1: 'd', p2: 'a' },
  };
  assert.throws(() => resolveChain(ctxOf(ents), path('l1', 'l2', 'l3', 'l4')), /closed loop/);
});

test('separate pieces name their free ends and the gap between the nearest two', () => {
  const ents = {
    a: P(0, 0), b: P(4, 0), c: P(4.25, 0), d: P(4.25, 3),
    l1: { t: 'line', p1: 'a', p2: 'b' }, l2: { t: 'line', p1: 'c', p2: 'd' },
  };
  assert.throws(() => resolveChain(ctxOf(ents), path('l1', 'l2')), /2 separate pieces, not one chain: its free ends are at \(0, 0\), \(4, 0\), \(4\.25, 0\), \(4\.25, 3\).*\(4, 0\) and \(4\.25, 0\), are 0\.25 in apart/);
});

test('a branch says where', () => {
  const ents = {
    a: P(0, 0), b: P(2, 0), c: P(2, 2), d: P(4, 0),
    l1: { t: 'line', p1: 'a', p2: 'b' }, l2: { t: 'line', p1: 'b', p2: 'c' }, l3: { t: 'line', p1: 'b', p2: 'd' },
  };
  assert.throws(() => resolveChain(ctxOf(ents), path('l1', 'l2', 'l3')), /branches at \(2, 0\) \(3 curves meet there\)/);
});
