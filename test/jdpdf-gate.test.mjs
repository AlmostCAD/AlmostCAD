// The AlmostPDF tab's file bridge (electron/jdpdf.cjs, 0.112 code review): file:read, file:write and the folder lists go
// through one gate - only files the person opened, picked or dropped (electron/filegrants.cjs), of the kinds each call
// takes (electron/pdffilegate.cjs, AlmostPDF's filegate.cjs word for word), never in AlmostPDF's own settings folder;
// attachments opened from a PDF carry the internet's mark and the old macro kinds are refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PDF_DIR } from './helpers/siblings.mjs';

const require = createRequire(import.meta.url);
const jdpdf = require('../electron/jdpdf.cjs');
const { FileGrants } = require('../electron/filegrants.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jdpdf-gate-'));
const PRELOAD = fs.readFileSync(new URL('../electron/jdpdf-preload.cjs', import.meta.url), 'utf8');

/** register() with a fake ipcMain, dialogs that answer `pick`; call(channel, ...args) as the page would. */
function rig({ pick = {}, gesture = null } = {}) {
  const dir = tmp();
  const handlers = new Map(), on = new Map();
  const wc = { getURL: () => 'app://jdcad/jdpdf/index.html' };
  const ev = { sender: wc, senderFrame: { url: 'app://jdcad/jdpdf/index.html' } };
  const opened = [], marked = [];
  const api = jdpdf.register({
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), on: (ch, fn) => on.set(ch, fn) },
    app: { getPath: (k) => (k === 'temp' ? dir : dir), isPackaged: false },
    shell: { openPath: async (p) => { opened.push(p); return ''; }, showItemInFolder() {}, openExternal: async () => {} },
    dir: path.join(dir, 'settings'),
    getWc: () => wc, parent: () => null, version: '0', onTitle() {}, onDirty() {}, onReady() {},
    showOpen: async (w, o) => (o.properties.includes('openDirectory') ? { canceled: !pick.folder, filePaths: pick.folder ? [pick.folder] : [] } : { canceled: !pick.files, filePaths: pick.files || [] }),
    showSave: async () => ({ canceled: !pick.save, filePath: pick.save }),
    markFromInternet: async (f) => { marked.push(f); return true; },
    takeGesture: () => { const ok = !!gesture?.at; if (gesture) gesture.at = 0; return ok; },
  });
  const call = (ch, ...a) => handlers.get(`jdpdf:${ch}`)(ev, ...a);
  const drop = (p) => { const e = { ...ev }; on.get('jdpdf:dropped')(e, p); return e.returnValue; };
  return { dir, api, call, drop, opened, marked, pick, gesture };
}
const pdf = (f, s = '%PDF-1.7 x') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); return f; };
const bytes = (s) => new TextEncoder().encode(s);

test('file:read: a file not opened, picked or dropped is refused; a picked, dropped, handed-over or recent one reads', async () => {
  const r = rig();
  const a = pdf(path.join(r.dir, 'jobs', 'M-101.pdf'));
  await assert.rejects(r.call('file:read', a), /only files you opened, picked or dropped/);
  // what the person picked in Open
  r.pick.files = [a];
  await r.call('file:import', { multi: false });
  assert.equal((await r.call('file:read', a)).name, 'M-101.pdf');
  // a dropped file (the preload's pathForFile tells the hub)
  const b = pdf(path.join(r.dir, 'other', 'M-102.pdf'));
  await assert.rejects(r.call('file:read', b), /only files you opened/);
  assert.equal(r.drop(b), true);
  assert.equal((await r.call('file:read', b)).name, 'M-102.pdf');
  // handed over by main (a start-up argument, Home's row, an AI app's open)
  const c = pdf(path.join(r.dir, 'x', 'M-103.pdf'));
  r.api.grantFile(c);
  assert.ok(await r.call('file:read', c));
  // a recent file of AlmostPDF's own list
  const d = pdf(path.join(r.dir, 'y', 'M-104.pdf'));
  fs.mkdirSync(path.join(r.dir, 'settings'), { recursive: true });
  fs.writeFileSync(path.join(r.dir, 'settings', 'recent.json'), JSON.stringify([{ path: d, name: 'M-104.pdf', time: 1 }]));
  await r.call('recent:get');
  assert.ok(await r.call('file:read', d));
  // another PDF beside one the person opened (a link from one sheet of a set to another) reads; another kind beside it not
  const sib = pdf(path.join(r.dir, 'jobs', 'M-401.pdf'));
  assert.equal((await r.call('file:read', sib)).name, 'M-401.pdf');
  fs.writeFileSync(path.join(r.dir, 'jobs', 'id.p12'), 'x');
  await assert.rejects(r.call('file:read', path.join(r.dir, 'jobs', 'id.p12')), /only files you opened/);
  // never other kinds, even granted, and never a page-named path through Open Recent
  const key = path.join(r.dir, 'jobs', 'id_rsa');
  fs.writeFileSync(key, 'secret');
  await assert.rejects(r.call('file:read', key), /opens PDF files only/);
  const e = pdf(path.join(r.dir, 'z', 'M-105.pdf'));
  await r.call('recent:add', e);
  await assert.rejects(r.call('file:read', e), /only files you opened/, 'recent:add made no grant');
});

test('file:write: kinds AlmostPDF writes, into a picked folder or beside an opened file, bytes only; never its settings', async () => {
  const r = rig();
  const out = path.join(r.dir, 'out');
  fs.mkdirSync(out);
  await assert.rejects(r.call('file:write', { path: path.join(out, 'a.pdf'), data: bytes('x') }), /only files you opened/);
  r.pick.folder = out;
  await r.call('file:pickFolder', {});
  const w = await r.call('file:write', { path: path.join(out, 'sub', '..', 'a.pdf'), data: bytes('%PDF') });
  assert.equal(w.size, 4);
  for (const bad of ['run.bat', 'x.exe', 'a.lnk', 'b.ps1', 'c.hta', 'd.js', 'prefs']) {
    await assert.rejects(r.call('file:write', { path: path.join(out, bad), data: bytes('x') }), /does not write this kind of file|not a plain file name/, bad);
  }
  await assert.rejects(r.call('file:write', { path: path.join(out, 'b.pdf'), data: 'text' }), /data must be bytes/);
  await assert.rejects(r.call('file:write', { path: path.join(out, 'a.pdf'), data: bytes('y') }), /already exists/);
  // beside a file the person opened (Split, Extract, Batch write next to it)
  const opened = pdf(path.join(r.dir, 'job', 'Set.pdf'));
  r.drop(opened);
  assert.ok(await r.call('file:write', { path: path.join(r.dir, 'job', 'Set (pages 1-3).pdf'), data: bytes('%PDF') }));
  await assert.rejects(r.call('file:write', { path: path.join(r.dir, 'elsewhere.pdf'), data: bytes('%PDF') }), /only files you opened/);
  // AlmostPDF's own settings folder: never, even when picked
  r.pick.folder = path.join(r.dir, 'settings');
  fs.mkdirSync(r.pick.folder, { recursive: true });
  await r.call('file:pickFolder', {});
  await assert.rejects(r.call('file:write', { path: path.join(r.dir, 'settings', 'recent.json'), data: bytes('[]') }), /only files you opened/);
  // Save As: the person picked the path, later saves go there
  r.pick.save = path.join(r.dir, 'saved', 'New.pdf');
  fs.mkdirSync(path.dirname(r.pick.save));
  assert.equal(await r.call('file:export', { defaultName: 'New.pdf', data: bytes('%PDF') }), r.pick.save);
  assert.ok(await r.call('file:write', { path: r.pick.save, data: bytes('%PDF 2'), overwrite: true }));
  // an AI app's export path (pdfcall.cjs grants it, of a kind file:write takes)
  const ai = path.join(r.dir, 'ai', 'markups.csv');
  fs.mkdirSync(path.dirname(ai));
  r.api.grantWrite(ai);
  assert.ok(await r.call('file:write', { path: ai, data: bytes('a,b') }));
  assert.throws(() => r.api.grantWrite(path.join(r.dir, 'ai', 'evil.bat')), /does not write this kind/);
});

test('the folder lists: a picked folder (and inside it) only; its PDFs then read', async () => {
  const r = rig();
  const set = path.join(r.dir, 'set');
  pdf(path.join(set, 'A.pdf')); pdf(path.join(set, 'deep', 'B.pdf'));
  await assert.rejects(r.call('file:listPdfs', set), /lists the PDFs of only files/);
  r.pick.folder = set;
  await r.call('file:pickFolder', {});
  const list = await r.call('file:listPdfsDeep', set);
  assert.deepEqual(list.map((x) => x.name).sort(), ['A.pdf', 'B.pdf']);
  for (const f of list) assert.ok(await r.call('file:read', f.path));
  await assert.rejects(r.call('file:listPdfs', r.dir), /lists the PDFs of/);
});

test('file:openTemp: the internet\'s mark on what it opens; old macro kinds and programs refused', async () => {
  const r = rig();
  const o = await r.call('file:openTemp', { name: 'spec.docx', data: bytes('x') });
  assert.deepEqual(r.marked, [o.path]);
  assert.deepEqual(r.opened, [o.path]);
  for (const bad of ['old.doc', 'sheet.xls', 'deck.ppt', 'memo.rtf']) await assert.rejects(r.call('file:openTemp', { name: bad, data: bytes('x') }), /can hold macros/, bad);
  for (const bad of ['setup.exe', 'a.js', 'b.hta']) await assert.rejects(r.call('file:openTemp', { name: bad, data: bytes('x') }), /can be a program/, bad);
  assert.equal(r.opened.length, 1);
});

test('grants: a page cannot grant itself; picks are remembered across starts, the rest is not', () => {
  const d = tmp();
  const file = path.join(d, 'grants.json');
  const g = new FileGrants({ file, platform: 'win32' });
  g.grantFolder('C:\\Jobs\\Out', { keep: true });
  g.grantFile('C:\\Jobs\\A.pdf');
  const g2 = new FileGrants({ file, platform: 'win32' });
  assert.ok(g2.mayWrite('c:\\jobs\\out\\x.pdf'), 'letter case does not count on Windows');
  assert.ok(!g2.mayRead('C:\\Jobs\\A.pdf'), 'a hand-over lasts while the hub runs');
  assert.ok(!g2.mayRead('C:\\Jobs\\Out'), 'the folder itself is no file');
  assert.ok(!g2.mayRead('C:\\Jobs\\Outside\\x.pdf') && !g2.mayRead('C:\\Jobs\\Out\\..\\x.pdf'));
  assert.ok(!g.mayRead('relative.pdf') && !g.mayWrite(''));
});

test('the preload says a dropped file\'s path (webUtils) and tells the hub; pdffilegate.cjs is AlmostPDF\'s filegate.cjs', () => {
  assert.match(PRELOAD, /require\('electron'\)/);
  assert.match(PRELOAD, /webUtils/);
  assert.match(PRELOAD, /pathForFile: \(file\) =>[\s\S]{0,200}webUtils\.getPathForFile\(file\)[\s\S]{0,200}sendSync\('jdpdf:dropped', p\)/);
  const theirs = path.join(PDF_DIR, 'electron', 'filegate.cjs');
  if (fs.existsSync(theirs)) assert.equal(fs.readFileSync(new URL('../electron/pdffilegate.cjs', import.meta.url), 'utf8'), fs.readFileSync(theirs, 'utf8'), 'a word-for-word copy');
});

test('a link the person clicked opens its PDF from anywhere: that one file, read only, once per click', async () => {
  const r = rig({ gesture: { at: 0 } });
  const spec = pdf(path.join(r.dir, 'specs', '23 31 13 Ductwork.pdf'));
  await assert.rejects(r.call('file:read', spec), /only files you opened/, 'no click: refused');
  r.gesture.at = Date.now(); // the person clicked Open on the link's question
  assert.equal((await r.call('file:read', spec)).name, '23 31 13 Ductwork.pdf');
  assert.ok(await r.call('file:read', spec), 'and again (its tab reloads it)');
  const other = pdf(path.join(r.dir, 'specs', 'Other.pdf'));
  await assert.rejects(r.call('file:read', other), /only files you opened/, 'one click opens one file, nothing beside it');
  await assert.rejects(r.call('file:write', { path: spec, data: bytes('%PDF'), overwrite: true }), /only files you opened/, 'never written');
  await assert.rejects(r.call('file:write', { path: path.join(r.dir, 'specs', 'New.pdf'), data: bytes('%PDF') }), /only files you opened/);
  await assert.rejects(r.call('file:listPdfs', path.join(r.dir, 'specs')), /lists the PDFs of/);
  r.gesture.at = Date.now();
  const bat = path.join(r.dir, 'specs', 'run.bat');
  fs.writeFileSync(bat, 'x');
  await assert.rejects(r.call('file:read', bat), /opens PDF files only/, 'a click opens a PDF only');
  fs.writeFileSync(path.join(r.dir, 'specs', 'id.p12'), 'x');
  r.gesture.at = Date.now();
  await assert.rejects(r.call('file:read', path.join(r.dir, 'specs', 'id.p12')), /only files you opened/, 'not a digital ID either');
});

