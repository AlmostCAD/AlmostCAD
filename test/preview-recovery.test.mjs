// Recovery copies of unsaved work in the new AlmostPDF and AlmostVector (src/preview/recovery.js): the copies follow the work (a
// changed document gets one, written again only when it changed, a saved or closed one loses it, Don't Save takes them all away),
// a pass at the 60 s tick leaves a document it may not read as it is, and what a crash left is offered back: Open Recovered opens
// the copy and keeps it until the recovered work is saved, Open Last Saved opens the file, Discard throws it away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecovery, signature } from '../src/preview/recovery.js';

function rig(over = {}) {
  const store = new Map(); // id -> { id, name, path, time, data }
  const calls = { read: [], opened: [], saved: [] };
  const program = { docs: [] };
  let t = 1000;
  const deps = {
    kind: 'pdf',
    docs: async () => program.docs.map((d) => ({ ...d })),
    bytesOf: async (key) => { calls.read.push(key); return new TextEncoder().encode(program.docs.find((d) => d.key === key).text); },
    pathOf: (name) => (name === 'Plan.pdf' ? 'C:\\Jobs\\Plan.pdf' : ''),
    store: {
      write: async ({ id, name, path, data }) => { store.set(id, { id, name, path, time: t++, data }); },
      list: async () => [...store.values()].map(({ data, ...r }) => r),
      read: async (id) => (store.has(id) ? { bytes: store.get(id).data } : null),
      clear: async (id) => { store.delete(id); },
    },
    openRecovered: async ({ name, path, bytes }) => { calls.opened.push({ name, path, text: new TextDecoder().decode(bytes) }); program.docs.push({ key: 99, name, dirty: false, text: new TextDecoder().decode(bytes) }); return 99; },
    openSaved: async (p) => { calls.saved.push(p); return true; },
    now: () => t,
    ...over,
  };
  return { rec: createRecovery(deps), store, calls, program };
}

test('a changed document gets a copy, written again only when it changed; saving or closing takes it away', async () => {
  const { rec, store, calls, program } = rig();
  program.docs = [{ key: 1, name: 'Plan.pdf', dirty: true, text: 'v1' }, { key: 2, name: 'Clean.pdf', dirty: false, text: 'x' }];
  assert.equal(await rec.writeAll(), 1);
  const [copy] = store.values();
  assert.equal(copy.name, 'Plan.pdf');
  assert.equal(copy.path, 'C:\\Jobs\\Plan.pdf', 'the file it saves to');
  assert.deepEqual(calls.read, [1], 'an unchanged document is not read');
  assert.equal(await rec.writeAll(), 0, 'nothing new: nothing written');
  program.docs[0].text = 'v2';
  assert.equal(await rec.writeAll(), 1);
  assert.equal(new TextDecoder().decode([...store.values()][0].data), 'v2');
  assert.equal(store.size, 1, 'one copy a document');
  program.docs[0].dirty = false; // saved
  await rec.writeAll();
  assert.equal(store.size, 0);
  program.docs[0].dirty = true;
  await rec.writeAll();
  await rec.saved(1);
  assert.equal(store.size, 0, 'the host says it saved it');
  program.docs[0].text = 'v3';
  await rec.writeAll();
  program.docs = []; // closed cleanly
  await rec.writeAll();
  assert.equal(store.size, 0);
});

test('the hub\'s now and discard; a document a tick may not read keeps its copy as it is', async () => {
  const seen = [];
  const { rec, store, program } = rig({ docs: async (why) => { seen.push(why); return program.docs.map((d) => ({ ...d, readable: why === 'now' || d.shown })); } });
  program.docs = [{ key: 'A', name: 'A.avec', dirty: true, text: 'a', shown: true }, { key: 'B', name: 'B.avec', dirty: true, text: 'b', shown: false }];
  assert.equal(await rec.writeAll('tick'), 1, 'the shown one only');
  assert.equal(await rec.request('now'), true);
  assert.equal(store.size, 2, 'now reads each changed one');
  assert.deepEqual(seen, ['tick', 'now']);
  program.docs[1].text = 'b2';
  await rec.writeAll('tick');
  assert.equal(store.size, 2, 'not read: its copy stays');
  assert.equal(await rec.request('discard'), true);
  assert.equal(store.size, 0, 'Don\'t Save takes them all away');
});

test('what a crash left is offered; a recovered document keeps its copy until it is saved', async () => {
  const before = rig();
  before.program.docs = [{ key: 1, name: 'Plan.pdf', dirty: true, text: 'lost work' }, { key: 2, name: 'New.pdf', dirty: true, text: 'new' }];
  await before.rec.writeAll();
  assert.equal((await before.rec.offerRows()).length, 0, 'this page\'s own copies are not offered');
  // the next start: a new page, the same store
  const after = rig();
  after.store.clear();
  for (const [k, v] of before.store) after.store.set(k, v);
  const rows = await after.rec.offerRows();
  assert.equal(rows.length, 2);
  const plan = rows.find((r) => r.name === 'Plan.pdf');
  const fresh = rows.find((r) => r.name === 'New.pdf');
  assert.equal(plan.canOpenSaved, true);
  assert.equal(fresh.canOpenSaved, false, 'never saved: no file to open');
  assert.equal(await plan.openRecovered(), true);
  assert.deepEqual(after.calls.opened, [{ name: 'Plan.pdf', path: 'C:\\Jobs\\Plan.pdf', text: 'lost work' }]);
  assert.equal(after.rec.isRecovered(99), true, 'unsaved, whatever the program says');
  await after.rec.writeAll();
  assert.ok([...after.store.values()].some((c) => c.name === 'Plan.pdf'), 'the copy stays while the recovered work is not saved');
  await after.rec.saved(99);
  assert.equal(after.rec.isRecovered(99), false);
  assert.ok(![...after.store.values()].some((c) => c.name === 'Plan.pdf'), 'saved: its copy goes');
  assert.equal(await fresh.discard(), true);
  assert.equal(after.store.size, 0);
  assert.match(signature(new Uint8Array([1, 2, 3])), /^3:/);
});

test('Open Last Saved opens the file and takes the copy away', async () => {
  const { rec, store, calls } = rig();
  store.set('pdf-x', { id: 'pdf-x', name: 'Plan.pdf', path: 'C:\\Jobs\\Plan.pdf', time: 5, data: new Uint8Array([1]) });
  const [row] = await rec.offerRows();
  assert.equal(await row.openSaved(), true);
  assert.deepEqual(calls.saved, ['C:\\Jobs\\Plan.pdf']);
  assert.equal(store.size, 0);
});
