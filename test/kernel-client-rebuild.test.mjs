// 0.118.0 (B7) After a restart of the geometry engine (the quiet memory one, or one after a stop), a call from the app
// (a measure, a preview, a command's OK) waits until the design is rebuilt in the new engine: it never reaches an engine
// with nothing in it. The rebuild's own calls (callForRebuild) do not wait on the rebuild they are part of.
import test from 'node:test';
import assert from 'node:assert/strict';

// a stand-in worker: an engine that knows the bodies it was told about (evalFeature adds one), answering in turn
const engines = [];
class FakeWorker {
  constructor() { this.bodies = new Set(); this.log = []; engines.push(this); }
  postMessage({ id, method, args }) {
    this.log.push(method);
    setTimeout(() => {
      if (this.dead) return;
      let ok = true, result = {}, error;
      if (method === 'evalFeature') this.bodies.add(args.feature.id);
      if (method === 'massProps') { if (this.bodies.has(args.bodyId)) result = { volume: 1 }; else { ok = false; error = 'No such body'; } }
      this.onmessage?.({ data: { id, ok, result, error } });
    }, 2);
  }
  terminate() { this.dead = true; }
}
globalThis.Worker = FakeWorker;
const { KernelClient } = await import('../src/kernel/client.js');

test('a call made during the rebuild waits for it; the rebuild\'s own calls go straight through', async () => {
  const k = new KernelClient('engine.js');
  await k.call('init', {});
  await k.call('evalFeature', { feature: { id: 'nut' } });
  assert.equal((await k.call('massProps', { bodyId: 'nut' })).volume, 1);
  assert.ok(k.ready);
  // the rebuild: a few steps of the design made again, slowly, through callForRebuild
  k.onRestart = async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 5));
    await k.callForRebuild('truncate', { from: 0 });
    await k.callForRebuild('evalFeature', { feature: { id: 'nut' } });
  };
  const restarted = k.restart('memory', { quiet: true });
  assert.equal(k.ready, false, 'not ready while the new engine starts');
  // asked at once, while the new engine starts: answered by the rebuilt one
  const mp = await k.call('massProps', { bodyId: 'nut' });
  assert.equal(mp.volume, 1, 'the measure waited for the design');
  await restarted;
  assert.ok(k.ready, 'ready once rebuilt');
  const fresh = engines.at(-1);
  assert.deepEqual(fresh.log, ['init', 'truncate', 'evalFeature', 'massProps'], `the measure went after the rebuild (${fresh.log})`);
  // engineReady resolves at once when nothing is going on
  await k.engineReady();
});

test('a second restart during a rebuild: calls wait for the last rebuild', async () => {
  const k = new KernelClient('engine.js');
  await k.call('init', {});
  let n = 0;
  k.onRestart = async () => {
    n++;
    await new Promise((r) => setTimeout(r, 10));
    await k.callForRebuild('evalFeature', { feature: { id: 'plate' } });
  };
  k.restart('first', { quiet: true });
  await k.waitReady();
  k.restart('second', { quiet: true });
  const mp = await k.call('massProps', { bodyId: 'plate' });
  assert.equal(mp.volume, 1);
  assert.equal(n, 2);
  assert.ok(k.ready);
});
