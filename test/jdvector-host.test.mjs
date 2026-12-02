// AlmostVector in the hub (0.109.0): electron/jdvector.cjs (the main side) and electron/jdvector-preload.cjs (the page's window.jdvectorHost).
// The page is built from the JDVector repo beside this one (or JDVECTOR_DIR); the checks that read it skip when it is not there.
import test from 'node:test';
import { VECTOR_DIR } from './helpers/siblings.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const vec = require('../electron/jdvector.cjs');
const JDV = VECTOR_DIR;
const haveJdv = fs.existsSync(path.join(JDV, 'src', 'host.js'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jdvh-'));
const preload = fs.readFileSync(path.join(ROOT, 'electron', 'jdvector-preload.cjs'), 'utf8');

test('jdvector host: autosave names are safe Windows names and applying the rule twice changes nothing', () => {
  for (const [raw, want] of [['Plate', 'Plate'], ['a/b\\c', 'a - b - c'], ['CON', '_CON'], ['x.jdv', 'x'], ['', 'untitled'], ['  . ', 'untitled'], ['q?"<>|*', 'q']]) {
    assert.equal(vec.safeAutosaveName(raw), want, JSON.stringify(raw));
    assert.equal(vec.safeAutosaveName(vec.safeAutosaveName(raw)), vec.safeAutosaveName(raw));
  }
  assert.equal(Array.from(vec.safeAutosaveName('x'.repeat(300))).length, 100);
});

test('jdvector host: the same autosave rule as AlmostVector\'s own (src/host.js and its standalone shell)', { skip: !haveJdv && 'the JDVector repo is not beside this one' }, async () => {
  const host = await import(pathToFileURL(path.join(JDV, 'src', 'host.js')).href);
  const theirs = require(path.join(JDV, 'electron', 'main.cjs'));
  for (const raw of ['Plate', 'a/b', 'CON', 'LPT1.txt', 'x.jdv.jdv', ' .. ', 'é ünï', '<>', 'z'.repeat(150), '', null, undefined]) {
    assert.equal(vec.safeAutosaveName(raw), host.safeAutosaveName(raw), `host.js ${JSON.stringify(raw)}`);
    assert.equal(vec.safeAutosaveName(raw), theirs.safeAutosaveName(raw), `main.cjs ${JSON.stringify(raw)}`);
  }
  assert.deepEqual(vec.addRecentEntry([{ path: 'a', name: 'a', time: 1 }], 'b', 5, false), theirs.addRecentEntry([{ path: 'a', name: 'a', time: 1 }], 'b', 5, false));
  assert.deepEqual(vec.toFilters([{ name: 'x', extensions: ['*.jdv', 'a b'] }, null]), theirs.toFilters([{ name: 'x', extensions: ['*.jdv', 'a b'] }, null]));
});

test('jdvector host: recent list (newest first, no repeats, 15 at most), buffers and filters', () => {
  let l = [];
  for (let i = 0; i < 20; i++) l = vec.addRecentEntry(l, `/p/${i}.jdv`, i, false);
  assert.equal(l.length, 15);
  assert.equal(l[0].name, '19.jdv');
  assert.equal(vec.addRecentEntry(l, '/p/10.jdv', 99, false)[0].time, 99);
  assert.equal(vec.addRecentEntry(l, '/p/10.jdv', 99, false).length, 15);
  assert.equal(vec.addRecentEntry([{ path: 'C:\\A.jdv' }], 'c:\\a.JDV', 1, true).length, 1, 'one file, however it is cased on Windows');
  assert.equal(vec.toBuffer('é').length, 2);
  assert.throws(() => vec.toBuffer(5), /string or bytes/);
  assert.deepEqual(vec.toFilters(null), [{ name: 'All files', extensions: ['*'] }]);
  assert.match(vec.VECTOR_PAGE.source, /jdcad\\\/\(\?:jdvector\\\//);
  assert.ok(vec.VECTOR_PAGE.test('app://jdcad/jdvector/index.html') && !vec.VECTOR_PAGE.test('app://jdcad/index.html') && !vec.VECTOR_PAGE.test('app://jdcad/jdpdf/index.html'));
});

test('jdvector host: a drawing is written whole through a temp file, read back, refused when over 512 MB or not absolute', async () => {
  const d = tmp();
  const f = path.join(d, 'Plate.jdv');
  await vec.writeAtomic(f, Buffer.from('{"a":1}'));
  assert.deepEqual(fs.readdirSync(d), ['Plate.jdv'], 'no temp file left');
  const r = await vec.readDrawingFile(f);
  assert.equal(r.name, 'Plate.jdv');
  assert.equal(Buffer.from(r.bytes).toString(), '{"a":1}');
  await assert.rejects(vec.readDrawingFile('relative.jdv'), /absolute path required/);
  await assert.rejects(vec.readDrawingFile(d), /not a file/);
  const j = path.join(d, 'x', 'prefs.json');
  vec.writeJson(j, { a: 1 });
  assert.deepEqual(vec.readJson(j, null), { a: 1 });
  assert.equal(vec.readJson(path.join(d, 'none.json'), 7), 7);
  fs.rmSync(d, { recursive: true, force: true });
});

test('jdvector host: register() answers only its own page, in its own folder (prefs, recent, autosave on jdvector:* channels)', async () => {
  const d = tmp();
  const handlers = new Map();
  const on = new Map();
  const wc = { url: 'app://jdcad/jdvector/index.html' };
  const ipcMain = { handle: (c, f) => handlers.set(c, f), on: (c, f) => on.set(c, f) };
  let ready = 0;
  const api = vec.register({
    ipcMain, app: { getPath: () => d, isPackaged: false }, shell: {}, dialog: {}, clipboard: {}, ClipboardItem: class {},
    dir: path.join(d, 'jdvector'), version: '0.3.0', getWc: () => wc, parent: () => null, onTitle() {}, onDirty() {}, onReady: () => { ready++; },
  });
  const ok = { sender: wc, senderFrame: { url: wc.url } };
  const call = (c, ...a) => handlers.get(`jdvector:${c}`)(ok, ...a);
  for (const c of ['file:import', 'file:read', 'file:export', 'file:write', 'prefs:get', 'prefs:set', 'recent:get', 'recent:add', 'recent:clear', 'autosave:write', 'autosave:list', 'autosave:read', 'autosave:clear', 'clipboard:write', 'clipboard:read', 'app:info', 'shell:showItem', 'win:setTitle', 'win:setDirty']) {
    assert.ok(handlers.has(`jdvector:${c}`), c);
  }
  for (const k of handlers.keys()) assert.match(k, /^jdvector:/, 'no unprefixed channel');
  await assert.rejects(handlers.get('jdvector:prefs:get')({ sender: {}, senderFrame: { url: wc.url } }), /untrusted sender/);
  await assert.rejects(handlers.get('jdvector:prefs:get')({ sender: wc, senderFrame: { url: 'app://jdcad/index.html' } }), /untrusted sender/);
  await call('prefs:set', { jdvector: { lastDir: d } });
  assert.deepEqual(await call('prefs:get'), { jdvector: { lastDir: d } });
  assert.ok(fs.existsSync(path.join(d, 'jdvector', 'prefs.json')));
  const w = await call('autosave:write', { name: 'My/Plate', data: '{"x":1}' });
  assert.equal(w.name, 'My - Plate');
  assert.equal(path.dirname(w.path), path.join(d, 'jdvector', 'autosave'));
  assert.equal((await call('autosave:list')).length, 1);
  assert.equal(await call('autosave:read', 'My - Plate'), '{"x":1}');
  await call('autosave:clear', 'My - Plate');
  assert.equal(await call('autosave:read', 'My - Plate'), null);
  const f = path.join(d, 'a.jdv');
  fs.writeFileSync(f, '{}');
  const g = path.join(d, 'never-opened.jdv');
  fs.writeFileSync(g, '{}');
  api.grantFile(f); // (0.112) opened (handed over): only a file it may open goes on the list
  await call('recent:add', f);
  await call('recent:add', g);
  await call('recent:add', 'relative.jdv');
  assert.deepEqual((await call('recent:get')).map((e) => e.path), [f]);
  assert.equal(api.recent().length, 1);
  // (0.112) file:read / file:write: AlmostVector's kinds, only files opened, picked or dropped, never its settings
  await assert.rejects(call('file:read', g), /only files you opened, picked or dropped/);
  assert.equal((await call('file:read', f)).name, 'a.jdv');
  await assert.rejects(call('file:write', { path: g, data: '{}', overwrite: true }), /only files you opened/);
  assert.ok(await call('file:write', { path: f, data: '{"y":1}', overwrite: true }));
  const drop = (p) => { const e = { ...ok }; on.get('jdvector:dropped')(e, p); return e.returnValue; };
  assert.equal(drop(g), true);
  assert.ok(await call('file:read', g), 'dropped: it opens');
  const stranger = { sender: {}, senderFrame: { url: wc.url } };
  on.get('jdvector:dropped')(stranger, path.join(d, 'x.jdv'));
  assert.equal(stranger.returnValue, false, 'only the page itself');
  const bat = path.join(d, 'run.bat');
  api.grantFile(bat);
  await assert.rejects(call('file:write', { path: bat, data: 'x' }), /reads and writes its drawings here/);
  await assert.rejects(call('file:read', path.join(d, 'jdvector', 'prefs.json')), /reads and writes its drawings here/);
  api.grantFile(path.join(d, 'jdvector', 'autosave', 'x.jdv'));
  await assert.rejects(call('file:read', path.join(d, 'jdvector', 'autosave', 'x.jdv')), /only files you opened/, 'never in its own settings folder');
  for (const bad of ['CON.jdv', 'a.jdv:stream']) assert.throws(() => vec.drawingPath(`C:\\x\\${bad}`, 'readFile', 'win32'), /not a plain file/, bad);
  assert.throws(() => vec.drawingPath('\\\\?\\C:\\x\\a.jdv', 'readFile', 'win32'), /not a plain file path/);
  on.get('jdvector:ready')(ok);
  assert.equal(ready, 1);
  on.get('jdvector:ready')({ sender: {}, senderFrame: { url: wc.url } });
  assert.equal(ready, 1, 'a stranger cannot announce the page');
  fs.rmSync(d, { recursive: true, force: true });
});

test('jdvector preload: every channel is jdvector:*, and it offers every method of the page\'s own host (src/host.js browserHost)', { skip: !haveJdv && 'the JDVector repo is not beside this one' }, async () => {
  assert.ok(!/ipcRenderer\.(invoke|send|on)\('(?!jdvector:)/.test(preload), 'no unprefixed channel');
  assert.ok(!/ipcRenderer\.invoke\(channel/.test(preload), 'invoke() adds the prefix');
  const exposed = preload.slice(preload.indexOf('exposeInMainWorld'));
  const host = await import(pathToFileURL(path.join(JDV, 'src', 'host.js')).href);
  const wanted = Object.entries(host.browserHost).filter(([, v]) => typeof v === 'function').map(([k]) => k);
  assert.ok(wanted.length > 15);
  for (const k of wanted) assert.match(exposed, new RegExp(`\\b${k}\\b`), `the preload lacks ${k}`);
  // the calls map to the channels main registers
  for (const [m, ch] of [['importFile', 'file:import'], ['readFile', 'file:read'], ['exportFile', 'file:export'], ['writeFile', 'file:write'], ['getPrefs', 'prefs:get'], ['setPrefs', 'prefs:set'], ['getRecent', 'recent:get'], ['addRecent', 'recent:add'], ['clearRecent', 'recent:clear'], ['autosaveWrite', 'autosave:write'], ['autosaveList', 'autosave:list'], ['autosaveRead', 'autosave:read'], ['autosaveClear', 'autosave:clear'], ['clipboardWrite', 'clipboard:write'], ['clipboardRead', 'clipboard:read'], ['appInfo', 'app:info'], ['showItemInFolder', 'shell:showItem'], ['setTitle', 'win:setTitle'], ['setDirty', 'win:setDirty']]) {
    assert.match(exposed, new RegExp(`${m}: \\([^)]*\\) => invoke\\('${ch}'`), `${m} -> ${ch}`);
  }
  const mainSrc = fs.readFileSync(path.join(ROOT, 'electron', 'jdvector.cjs'), 'utf8');
  for (const ch of [...preload.matchAll(/invoke\('([a-z:]+)'/g)].map((x) => x[1])) assert.ok(mainSrc.includes(`'${ch}'`), `main handles ${ch}`);
  for (const ev of ['open-file', 'request-dirty-state', 'request-save', 'recovery', 'palette', 'reply', 'ready']) assert.ok(preload.includes(`'jdvector:${ev}'`), ev);
});

test('jdvector host: the new AlmostVector\'s recovery copies (recovery:*) keep the drawing\'s bytes in their own folder', async () => {
  const d = tmp();
  const handlers = new Map();
  const wc = { url: 'app://jdcad/almostvector-rs/host.html' };
  vec.register({
    ipcMain: { handle: (c, f) => handlers.set(c, f), on() {} }, app: { getPath: () => d, isPackaged: false }, shell: {}, dialog: {}, clipboard: {}, ClipboardItem: class {},
    dir: path.join(d, 'jdvector'), version: '0.3.0', getWc: () => wc, parent: () => null, onTitle() {}, onDirty() {}, onReady() {},
  });
  const call = (c, ...a) => handlers.get(`jdvector:${c}`)({ sender: wc, senderFrame: { url: wc.url } }, ...a);
  const saved = path.join(d, 'Plate.avec');
  fs.writeFileSync(saved, 'old');
  await call('recovery:write', { id: 'avec-1', name: 'Plate.avec', path: saved, data: new Uint8Array([1, 2, 3]) });
  assert.ok(fs.existsSync(path.join(d, 'jdvector', 'recovery', 'avec-1.avec')), 'beside the classic autosave folder, not in it');
  await assert.rejects(call('recovery:write', { id: 'avec-2', name: 'x', data: 'text' }), /bytes/);
  await assert.rejects(call('recovery:write', { id: '../x', name: 'x', data: new Uint8Array([1]) }), /recovery id/);
  const r = await call('recovery:read', 'avec-1');
  assert.deepEqual([...r.bytes], [1, 2, 3]);
  assert.equal(r.name, 'Plate.avec');
  assert.equal(r.path, saved);
  await call('recovery:clear', 'avec-1');
  assert.equal(await call('recovery:read', 'avec-1'), null);
});
