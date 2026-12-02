// (0.116.0 m116) Minimize Mass's search on the mass (src/sim/topo/generative.js nextMassTry / bestMassTry): a step by the
// need until the ask is bracketed, then bisection, to the safety factor within 2% or the mass known to 2%; the outcome
// the lightest try that meets the ask. Before 0.116.0 it stopped after three secant steps within 10%.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextMassTry, bestMassTry, MASS_TOL, MASS_TRIES } from '../src/sim/topo/generative.js';

/** Runs the search on a made-up part: need(free) = how far off the safety factor it comes out with that free share. */
function search(needOf, free0, opts = {}) {
  const tries = [];
  let free = free0;
  for (let k = 0; k < 50; k++) {
    tries.push({ free, need: needOf(free), err: false });
    const n = nextMassTry(tries, opts);
    if (n.done) break;
    free = n.free;
  }
  return { tries, best: bestMassTry(tries) };
}

test('a smooth part: the search ends within 2% (safety factor or mass) and the outcome meets the ask', () => {
  for (const [p, f0, fStar] of [[0.8, 0.15, 0.3], [1.5, 0.6, 0.22], [0.5, 0.05, 0.4], [2.5, 0.3, 0.31]]) {
    const needOf = (f) => (fStar / f) ** p;
    const { tries, best } = search(needOf, f0);
    assert.ok(tries.length <= MASS_TRIES + 1, `${tries.length} tries`);
    assert.ok(best.need <= 1 + MASS_TOL, `the outcome meets the ask (need ${best.need})`);
    // within 2% of the lightest share that meets it, or its safety factor within 2%
    assert.ok(Math.abs(best.need - 1) <= MASS_TOL || (best.free - fStar) / fStar <= MASS_TOL * 1.05 + 1e-9, `p ${p}: free ${best.free} vs ${fStar}, need ${best.need}`);
  }
});

test('the old rule (three steps within 10%) could stop 6% heavy where the search goes on to 2%', () => {
  const needOf = (f) => (0.3 / f) ** 0.8;
  const { best } = search(needOf, 0.15);
  // the first try within 10% under the ask would have stopped the old search; this one ends lighter or nearer
  assert.ok(Math.abs(best.need - 1) <= MASS_TOL || best.free <= 0.3 * 1.021, `free ${best.free}, need ${best.need}`);
});

test('a shape that comes apart (err, need 1.4) counts as too little; a try never meets the ask with err', () => {
  const tries = [{ free: 0.1, need: 1.4, err: true }];
  const n = nextMassTry(tries);
  assert.ok(!n.done && n.free > 0.1);
  assert.equal(bestMassTry(tries), tries[0], 'nothing meets the ask: the last try');
});

test('the search stops: nothing to chase, all the space and still short, the least share and still over, the try count', () => {
  assert.deepEqual(nextMassTry([{ free: 0.3, need: null }]), { done: true });
  assert.deepEqual(nextMassTry([{ free: 0.5, need: 1.3 }], { maxFree: 0.5 }), { done: true });
  assert.deepEqual(nextMassTry([{ free: 0.02, need: 0.5 }], { minFree: 0.02 }), { done: true });
  const many = Array.from({ length: MASS_TRIES + 1 }, (_, k) => ({ free: 0.1 + k * 0.01, need: 1.5 }));
  assert.deepEqual(nextMassTry(many), { done: true });
  // a bracket within 2% of its top: done
  assert.deepEqual(nextMassTry([{ free: 0.300, need: 1.05 }, { free: 0.305, need: 0.97 }]), { done: true });
  // a bracket wider: its middle
  assert.deepEqual(nextMassTry([{ free: 0.2, need: 1.2 }, { free: 0.4, need: 0.8 }]), { free: 0.30000000000000004 });
  // the outcome is the lightest try that meets the ask
  assert.equal(bestMassTry([{ free: 0.4, need: 0.8 }, { free: 0.31, need: 0.99 }, { free: 0.29, need: 1.04 }]).free, 0.31);
});

test('a try with no stress at all (need 0: the load found no way through) never counts as meeting the ask', () => {
  assert.equal(bestMassTry([{ free: 0.4, need: 0.9 }, { free: 0.1, need: 0 }]).free, 0.4);
  assert.equal(bestMassTry([{ free: 0.4, need: 0.9 }, { free: 0.1, need: NaN }]).free, 0.4);
});
