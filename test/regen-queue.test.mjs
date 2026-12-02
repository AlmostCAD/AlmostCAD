// Regenerator.run queues (0.112 code review): a call made while a run is going waits for its own run (never the one
// already going), a failed run never keeps the next from running, and queued options merge (full wins).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Regenerator, mergeRunOpts } from '../src/doc/regen.js';

/** A Regenerator whose runs are recorded and finished by hand. */
function rig() {
  const r = new Regenerator({});
  const runs = [];
  r._run = (from, opts) => new Promise((resolve, reject) => { runs.push({ from, opts, resolve, reject, done: false }); });
  const tick = () => new Promise((res) => setImmediate(res));
  return { r, runs, tick };
}

test('a call made during a run resolves only after a run of its own (from the lowest from, options merged)', async () => {
  const { r, runs, tick } = rig();
  const order = [];
  const a = r.run(5, {}).then(() => order.push('a'));
  const b = r.run(3, {}).then(() => order.push('b'));
  const c = r.run(7, { full: true }).then(() => order.push('c'));
  assert.equal(runs.length, 1, 'one run at a time');
  runs[0].resolve();
  await tick(); await tick();
  assert.deepEqual(order, ['a'], 'b and c wait for their own run, not the first one');
  assert.equal(runs.length, 2);
  assert.deepEqual({ from: runs[1].from, opts: runs[1].opts }, { from: 3, opts: { full: true } });
  // a call while the second runs gets a third
  const d = r.run(9, { rebuild: true }).then(() => order.push('d'));
  runs[1].resolve();
  await tick(); await tick();
  assert.deepEqual(order, ['a', 'b', 'c']);
  assert.equal(runs.length, 3);
  assert.equal(runs[2].from, 9);
  runs[2].resolve();
  await Promise.all([a, b, c, d]);
  assert.deepEqual(order, ['a', 'b', 'c', 'd']);
  assert.equal(r.running, null);
  assert.equal(r.queued, null);
});

test('a failed run rejects only its own callers; the queued run still runs and settles its callers', async () => {
  const { r, runs, tick } = rig();
  const a = r.run(0, {});
  const b = r.run(2, {});
  runs[0].reject(new Error('engine stopped'));
  await assert.rejects(a, /engine stopped/);
  await tick(); await tick();
  assert.equal(runs.length, 2, 'the queued run ran after the failure');
  runs[1].resolve();
  await b;
  // and a queued run that fails is said to its own callers
  const c = r.run(0, {});
  const d = r.run(1, {});
  runs[2].resolve();
  await c;
  await tick(); await tick();
  runs[3].reject(new Error('bad sketch'));
  await assert.rejects(d, /bad sketch/);
  assert.equal(r.running, null);
});

test('a call between one run ending and the queued one starting joins the queued run (never a second run at once)', async () => {
  const { r, runs, tick } = rig();
  r.run(0, {});
  const b = r.run(4, {});
  runs[0].resolve();
  // still before the queued run starts: the queued run takes this one too
  const c = r.run(1, { full: true });
  assert.equal(b, c);
  await tick(); await tick();
  assert.equal(runs.length, 2);
  assert.deepEqual({ from: runs[1].from, full: runs[1].opts.full }, { from: 1, full: true });
  runs[1].resolve();
  await c;
});

test('mergeRunOpts: true stays true', () => {
  assert.deepEqual(mergeRunOpts({ full: true }, { full: false }), { full: true });
  assert.deepEqual(mergeRunOpts({}, { full: true, rebuild: true }), { full: true, rebuild: true });
  assert.deepEqual(mergeRunOpts({ rebuild: true }, {}), { rebuild: true });
});
