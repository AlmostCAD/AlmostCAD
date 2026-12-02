// Autosave and crash recovery: the recovery copies' folder (electron/recovery.cjs: copy + meta, older extensions, a
// writer still running, ids that are file names) and AlmostCAD's side of it (src/app/recovery.js: what is offered, the
// preference moved to a copy every minute, the copy written only when there is something new and taken away on save).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { whenWords, copiesToOffer, copyWhat, migrateAutosavePref, installRecovery, AUTOSAVE_CHOICES } from '../src/app/recovery.js';

const require = createRequire(import.meta.url);
const { RecoveryStore, checkId, cleanMeta } = require('../electron/recovery.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-rec-'));

test('RecoveryStore: a copy and its meta written, listed newest first, read and cleared', async () => {
  const dir = tmp();
  const s = new RecoveryStore(dir, { ext: '.pdf', pid: 111, alive: () => false });
  assert.deepEqual(await s.list(), [], 'no folder yet: nothing');
  const w = await s.write('pdf-a', Buffer.from('%PDF one'), { name: 'A.pdf', path: '/x/A.pdf', junk: { no: 1 }, pid: 5 });
  assert.equal(w.size, 8);
  await new Promise((r) => setTimeout(r, 15));
  await s.write('pdf-b', new Uint8Array([1, 2, 3]), { name: 'B.pdf' });
  fs.writeFileSync(path.join(dir, '.pdf-c.pdf.1.tmp'), 'half'); // an interrupted write: not a copy
  const list = await s.list();
  assert.deepEqual(list.map((r) => r.id), ['pdf-b', 'pdf-a']);
  assert.equal(list[1].name, 'A.pdf');
  assert.equal(list[1].path, '/x/A.pdf');
  assert.equal(list[1].pid, 111, 'the writer is the store\'s own process, never what the page says');
  assert.equal('junk' in list[1], false, 'only short words and numbers reach the meta');
  assert.equal(list[0].path, '', 'never saved');
  const r = await s.read('pdf-a');
  assert.equal(r.data.toString(), '%PDF one');
  await s.clear('pdf-a');
  assert.deepEqual((await s.list()).map((x) => x.id), ['pdf-b']);
  assert.ok(!fs.existsSync(path.join(dir, 'pdf-a.meta.json')));
  assert.equal(await s.read('pdf-a'), null);
});

test('RecoveryStore: a .json copy is not confused with its meta; text read back', async () => {
  const s = new RecoveryStore(tmp(), { ext: '.json' });
  await s.write('takeoff-k1', JSON.stringify({ v: 1 }), { name: 'Set.pdf' });
  const list = await s.list({ text: true });
  assert.deepEqual(list.map((r) => r.id), ['takeoff-k1']);
  assert.equal(list[0].text, '{"v":1}');
});

test('RecoveryStore: an older extension is read, the newer of one id wins, and both go together', async () => {
  const dir = tmp();
  const s = new RecoveryStore(dir, { ext: '.ac3d', oldExts: ['.jdcad'] });
  fs.writeFileSync(path.join(dir, 'doc_1.jdcad'), 'old');
  assert.deepEqual((await s.list({ text: true })).map((r) => [r.id, r.text, r.name]), [['doc_1', 'old', '']], 'a copy from before metas: no name');
  await s.write('doc_1', 'new', { name: 'Bracket' });
  assert.ok(!fs.existsSync(path.join(dir, 'doc_1.jdcad')), 'the older kind of one id goes when it is written again');
  assert.deepEqual((await s.list({ text: true })).map((r) => [r.id, r.text, r.name]), [['doc_1', 'new', 'Bracket']]);
  fs.writeFileSync(path.join(dir, 'doc_1.jdcad'), 'x');
  await s.clear('doc_1');
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('RecoveryStore: a copy another running program keeps is not offered; one whose writer is gone is', async () => {
  const dir = tmp();
  const mine = new RecoveryStore(dir, { ext: '.pdf', pid: 10, alive: (p) => p === 20 || p === 10 });
  const other = new RecoveryStore(dir, { ext: '.pdf', pid: 20 });
  const gone = new RecoveryStore(dir, { ext: '.pdf', pid: 30 });
  await other.write('pdf-live', Buffer.from('x'), { name: 'Live.pdf' });
  await gone.write('pdf-crash', Buffer.from('y'), { name: 'Crash.pdf' });
  await mine.write('pdf-mine', Buffer.from('z'), { name: 'Mine.pdf' });
  assert.deepEqual((await mine.list()).map((r) => r.id).sort(), ['pdf-crash', 'pdf-mine']);
  assert.deepEqual((await mine.list({ all: true })).map((r) => r.id).sort(), ['pdf-crash', 'pdf-live', 'pdf-mine']);
  assert.equal((await mine.read('pdf-live')).data.toString(), 'x', 'read still finds it by its id');
});

test('RecoveryStore: ids are file names, nothing else', async () => {
  const s = new RecoveryStore(tmp(), { ext: '.pdf' });
  for (const bad of ['../x', '.hidden', 'CON', 'a/b', '', 7]) await assert.rejects(s.write(bad, Buffer.from('x')), /recovery id/);
  assert.throws(() => checkId('lpt1.pdf'), /recovery id/);
  assert.deepEqual(cleanMeta({ name: 'x'.repeat(2000), n: 3, ok: true, f: () => 1, time: 5, pid: 9, 'bad key': 1 }), { name: 'x'.repeat(1000), n: 3, ok: true });
});

test('what AlmostCAD offers: every copy but the open design\'s, newest first', () => {
  const list = [{ id: 'a', time: 1, text: '{}' }, { id: 'b', time: 3, text: '{}' }, { id: 'open', time: 9, text: '{}' }, { id: 'c', time: 2 }, null];
  assert.deepEqual(copiesToOffer(list, 'open').map((c) => c.id), ['b', 'a']);
  assert.deepEqual(copiesToOffer(null, 'x'), []);
  // what a copy holds, so two "Untitled" rows tell apart
  assert.equal(copyWhat(JSON.stringify({ data: { takeoff: { job: { name: 'M201 PLAN', runs: [{}, {}] } } } })), 'takeoff M201 PLAN · 2 duct lines');
  assert.equal(copyWhat(JSON.stringify({ data: { features: [] } })), '');
  assert.equal(copyWhat('not json'), '');
});

test('when a copy was kept, in words', () => {
  const now = new Date(2026, 9, 22, 15, 0).getTime();
  assert.match(whenWords(new Date(2026, 9, 22, 14, 5).getTime(), now), /^Today 2:05\sPM$/);
  assert.match(whenWords(new Date(2026, 9, 21, 9, 30).getTime(), now), /^Yesterday 9:30\sAM$/);
  assert.match(whenWords(new Date(2026, 9, 2, 9, 30).getTime(), now), /^Oct 2 9:30\sAM$/);
  assert.equal(whenWords(NaN, now), '');
});

test('the Auto-save preference: a copy every minute; the old 5-minute default moves once, Off stays off', () => {
  assert.deepEqual(AUTOSAVE_CHOICES.map(([v]) => v), [0, 1, 2, 5, 10]);
  const old = { autosaveMinutes: 5 };
  assert.equal(migrateAutosavePref(old), true);
  assert.deepEqual(old, { autosaveMinutes: 1, recoveryV2: true });
  old.autosaveMinutes = 10;
  assert.equal(migrateAutosavePref(old), false, 'once: a choice made after it stays');
  assert.equal(old.autosaveMinutes, 10);
  const off = { autosaveMinutes: 0 };
  migrateAutosavePref(off);
  assert.equal(off.autosaveMinutes, 0);
});

test('AlmostCAD writes a copy only when there is something new, and a save or a thrown-away change takes it away', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  const { host } = await import('../src/io/host.js');
  const { Emitter } = await import('../src/core/events.js');
  class FakeApp {}
  installRecovery(FakeApp);
  const app = new FakeApp();
  const doc = new Emitter();
  Object.assign(doc, { dirty: false, data: { id: 'doc_t1' }, name: 'Plate', path: '/w/Plate.ac3d', serialize: () => '{"format":"jdcad"}' });
  app.doc = doc;
  app.prefs = { autosaveMinutes: 1 };
  app.watchRecovery();
  assert.equal(await app.writeRecovery(), false, 'nothing unsaved: no copy');
  doc.dirty = true;
  doc.emit('changed');
  assert.equal(await app.writeRecovery(), true);
  assert.equal(await app.writeRecovery(), false, 'nothing new since: not written again');
  let list = await host.autosaveList();
  assert.deepEqual(list.map((c) => [c.id, c.name, c.path]), [['doc_t1', 'Plate', '/w/Plate.ac3d']]);
  doc.emit('changed');
  assert.equal(await app.recoveryRequest('now'), true, 'the hub showed another tab: written at once');
  assert.equal(await app.recoveryRequest('discard'), true);
  list = await host.autosaveList();
  assert.deepEqual(list, [], 'closed with Don\'t Save: gone');
  app.setupAutosave();
  assert.ok(app._autosave, 'the timer runs');
  clearInterval(app._autosave);
  app.prefs.autosaveMinutes = 0;
  app.setupAutosave();
  assert.equal(app._autosave, null, 'Off: no timer');
  delete globalThis.localStorage;
});

test('0.112.0: every open design (a tab each) keeps its own copy; Don\'t Save on the window takes them all away; the open ones are not offered', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  const { host } = await import('../src/io/host.js');
  const { Emitter } = await import('../src/core/events.js');
  class FakeApp {}
  installRecovery(FakeApp);
  const app = new FakeApp();
  const mkDoc = (id, name) => { const d = new Emitter(); Object.assign(d, { dirty: false, data: { id }, name, path: '', serialize: () => `{"format":"jdcad","id":"${id}"}` }); return d; };
  const a = mkDoc('doc_a', 'Bracket'), b = mkDoc('doc_b', 'Plate');
  app.docs = [a, b];
  app.doc = b;
  app.watchRecovery(a);
  app.watchRecovery(b);
  app.watchRecovery(b); // once per design
  a.dirty = true; a.emit('changed');
  assert.equal(await app.writeRecovery(), true, 'a design not shown has its copy written too');
  b.dirty = true; b.emit('changed');
  assert.equal(await app.writeRecovery(), true);
  assert.equal(await app.writeRecovery(), false, 'nothing new in either');
  let list = await host.autosaveList();
  assert.deepEqual(list.map((c) => c.id).sort(), ['doc_a', 'doc_b']);
  assert.deepEqual(copiesToOffer(list, app.docs.map((d) => d.data.id)), [], 'the open designs\' own copies are not offered');
  assert.deepEqual(copiesToOffer(list, ['doc_a']).map((c) => c.id), ['doc_b']);
  await app.clearRecovery('doc_a');
  assert.equal(a._recWritten, 0);
  assert.equal(await app.recoveryRequest('discard'), true);
  list = await host.autosaveList();
  assert.deepEqual(list, [], 'closed with Don\'t Save: every copy gone');
  delete globalThis.localStorage;
});

test('RecoveryStore: a copy whose pid now belongs to another program (Windows gives pids out again) is offered (0.112)', async () => {
  const dir = tmp();
  const crashed = new RecoveryStore(dir, { ext: '.pdf', pid: 40, exe: 'AlmostCAD.exe' });
  await crashed.write('pdf-crash', Buffer.from('y'), { name: 'Crash.pdf', exe: 'evil.exe' });
  assert.equal((await crashed.meta('pdf-crash')).exe, 'AlmostCAD.exe', 'the program is the store\'s own, never what the page says');
  const { pidAlive, processImage } = await import('../electron/recovery.cjs').then((m) => m.default || m);
  const startedAs = (img) => new RecoveryStore(dir, { ext: '.pdf', pid: 50, alive: (p, exe) => pidAlive(process.pid, exe, () => img) });
  assert.deepEqual((await startedAs('notepad.exe').list()).map((r) => r.id), ['pdf-crash'], 'pid 40 is another program now: the copy is the crash\'s');
  assert.deepEqual((await startedAs('ALMOSTCAD.EXE').list()).map((r) => r.id), [], 'still AlmostCAD running: kept by it');
  assert.deepEqual((await startedAs(null).list()).map((r) => r.id), [], 'cannot be told: it waits');
  // an older copy without a program name: as before (the pid alone)
  const old = tmp();
  fs.writeFileSync(path.join(old, 'pdf-old.pdf'), 'z');
  fs.writeFileSync(path.join(old, 'pdf-old.meta.json'), JSON.stringify({ name: 'Old.pdf', time: 1, pid: 60 }));
  assert.deepEqual((await new RecoveryStore(old, { ext: '.pdf', pid: 50, alive: (p, exe) => pidAlive(process.pid, exe, () => 'notepad.exe') }).list()).length, 0);
  assert.equal(pidAlive(2 ** 22 + 12345, 'node'), false, 'a pid that is not running');
  assert.equal(processImage(process.pid), process.platform === 'linux' ? path.basename(fs.readlinkSync('/proc/self/exe')) : processImage(process.pid));
});
