// Tests for AlmostTakeoff's main-process side (electron/jdtakeoff.cjs): its files (recent sets, settings, reviews, the
// glyph library), what the page may read and write, installed fonts, the local AI helper (a stand-in LM Studio
// server), job names JDuctCAM takes, and the IPC handlers with a fake ipcMain (only its own page may call them).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../electron/jdtakeoff.cjs');
const MINI = new URL('./fixtures/jdtakeoff/TestSans-mini.ttf', import.meta.url);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jdtakeoff-test-'));

test('recent sets: newest first, one entry per file, capped', () => {
  let l = [];
  for (let i = 0; i < 15; i++) l = T.addRecentEntry(l, `C:\\Jobs\\set${i}.pdf`, i, {}, true);
  assert.equal(l.length, T.MAX_RECENT);
  assert.equal(l[0].path, 'C:\\Jobs\\set14.pdf');
  l = T.addRecentEntry(l, 'c:\\jobs\\SET10.pdf', 99, { sheets: 45 }, true);
  assert.equal(l.length, T.MAX_RECENT);
  assert.deepEqual(l[0], { path: 'c:\\jobs\\SET10.pdf', name: 'SET10.pdf', time: 99, sheets: 45 });
  assert.equal(l.filter((e) => e.path.toLowerCase().includes('set10')).length, 1, 'the same file in other letter case is one entry on Windows');
  assert.deepEqual(T.addRecentEntry('junk', '/a.pdf', 1, {}, false).map((e) => e.path), ['/a.pdf']);
});

test('paths from the page: absolute only; a drawing set is a PDF, a DXF or a DWG', async () => {
  for (const bad of ['rel.pdf', '', null, 5, '/a\0b.pdf']) assert.throws(() => T.absPath(bad), /absolute path/);
  const d = tmp();
  const pdf = path.join(d, 'Sample Set.pdf');
  fs.writeFileSync(pdf, '%PDF-1.7 test');
  const f = await T.readSet(pdf);
  assert.equal(f.name, 'Sample Set.pdf');
  assert.equal(f.size, 13);
  assert.ok(f.mtime > 0 && f.bytes instanceof Uint8Array && f.bytes.length === 13);
  fs.writeFileSync(path.join(d, 'notes.txt'), 'x');
  await assert.rejects(T.readSet(path.join(d, 'notes.txt')), /not a drawing set \(PDF, DXF, DWG\) or a building model \(IFC, Revit\)/);
  // a DXF drawing opens the same way (#89: it is plotted to PDF pages in the review)
  const dxf = path.join(d, 'Mech Plans.dxf');
  fs.writeFileSync(dxf, '0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n');
  const g = await T.readSet(dxf);
  assert.equal(g.name, 'Mech Plans.dxf');
  assert.ok(g.bytes instanceof Uint8Array && g.bytes.length > 0);
  fs.mkdirSync(path.join(d, 'folder.pdf'));
  await assert.rejects(T.readSet(path.join(d, 'folder.pdf')), /not a file/);
  await assert.rejects(T.readSet(path.join(d, 'missing.pdf')), /ENOENT/);
});

test('a review is kept per set: by its path, size and time', () => {
  const k = T.reviewKey('C:\\Jobs\\A.pdf', 100, 1760000000000.4);
  assert.match(k, /^[0-9a-f]{20}$/);
  assert.equal(T.reviewKey('c:\\jobs\\a.PDF', 100, 1760000000000), k, 'letter case and fractions of a millisecond do not matter');
  assert.notEqual(T.reviewKey('C:\\Jobs\\A.pdf', 101, 1760000000000), k, 'a changed set starts a fresh review');
  assert.notEqual(T.reviewKey('C:\\Jobs\\A.pdf', 100, 1760000009999), k);
});

test('names: a file name from any text; a job name JDuctCAM takes', () => {
  assert.equal(T.safeName('M-101: 1/8" = 1\'-0"?'), "M-101- 1-8- = 1'-0-");
  assert.equal(T.safeName(''), 'takeoff');
  assert.equal(T.jductcamJobName('Sample Set M-101 FIRST FLOOR'), 'Sample Set M-101 FIRST FLOOR');
  assert.equal(T.jductcamJobName('Sample Set.pdf M-101 (AREA A)'), 'Sample Set M-101 AREA A');
  assert.equal(T.jductcamJobName('Sample Set', 3), 'Sample Set 3');
  assert.equal(T.jductcamJobName('_hidden.'), 'hidden');
  assert.equal(T.jductcamJobName('CON'), 'Takeoff CON');
  assert.equal(T.jductcamJobName('///'), 'Takeoff');
  for (const n of [T.jductcamJobName('x'.repeat(200)), T.jductcamJobName('x'.repeat(200), 12)]) {
    assert.ok(n.length <= 80);
    assert.match(n, /^[A-Za-z0-9 _.-]{1,80}$/);
  }
  assert.equal(T.aiPortOf({ aiPort: 4321 }), 4321);
  assert.equal(T.aiPortOf({ aiPort: 'x' }), 1234, "LM Studio's own port when none is set");
  assert.equal(T.aiPortOf(null), 1234);
  // the AI server may be on the shop's network (the shelf box), never out on the internet
  assert.equal(T.aiHostOf(null), '127.0.0.1');
  assert.equal(T.aiHostOf({ aiHost: '192.168.1.20' }), '192.168.1.20');
  assert.equal(T.aiHostOf({ aiHost: 'shelf-pc' }), 'shelf-pc');
  assert.equal(T.aiHostOf({ aiHost: 'shelf.local' }), 'shelf.local');
  assert.equal(T.aiHostOf({ aiHost: 'api.example.com' }), '127.0.0.1', 'an internet name is not used');
  assert.equal(T.aiHostOf({ aiHost: '8.8.8.8' }), '127.0.0.1', 'a public address is not used');
  for (const [h, ok] of [['localhost', true], ['10.0.0.5', true], ['172.16.4.1', true], ['172.32.0.1', false], ['169.254.1.1', true], ['1.2.3.4', false], ['', false], ['shop pc', false], ['a.b.c', false]]) assert.equal(T.isLanHost(h), ok, h);
});

test('installed fonts: the names a font gives itself; only fonts are read, only from the font folders', async () => {
  const d = tmp();
  fs.copyFileSync(MINI, path.join(d, 'testsans.ttf'));
  fs.writeFileSync(path.join(d, 'broken.ttf'), 'not a font');
  fs.mkdirSync(path.join(d, 'sub'));
  fs.copyFileSync(MINI, path.join(d, 'sub', 'TestSans-copy.TTF'));
  const list = await T.listFonts([d]);
  assert.equal(list.length, 3);
  const names = await T.listFontNames([d]);
  assert.equal(names.length, 2, 'the broken one is skipped');
  assert.ok(names.every((f) => f.names.includes('TestSans')));
  const bytes = await T.readFontFile(path.join(d, 'testsans.ttf'), [d]);
  assert.equal(bytes.length, fs.statSync(MINI).size);
  await assert.rejects(T.readFontFile(path.join(os.tmpdir(), 'elsewhere.ttf'), [d]), /only installed fonts/);
  fs.writeFileSync(path.join(d, 'x.txt'), 'x');
  await assert.rejects(T.readFontFile(path.join(d, 'x.txt'), [d]), /not a font file/);
  assert.ok(T.fontFolders({ WINDIR: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\jd\\AppData\\Local' }, 'win32')[0].endsWith('Fonts'));
});

/** A stand-in LM Studio: /v1/models and /v1/chat/completions; `reply(body)` makes the answer. */
async function lmStudio(reply) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      const body = data ? JSON.parse(data) : null;
      seen.push({ method: req.method, url: req.url, body });
      // LM Studio's own list (0.4+): the 9B loaded as "worker", the VL only downloaded, the embedding model loaded
      const out = req.url === '/v1/models' ? { status: 200, json: { data: [{ id: 'qwen/qwen3-vl-8b' }, { id: '' }, { id: 'text-embedding-x' }, { id: 'worker' }] } }
        : req.url === '/api/v1/models' ? (lmStudio.older ? { status: 404, json: {} } : { status: 200, json: { models: [{ type: 'llm', key: 'qwen/qwen3-vl-8b', loaded_instances: [] }, { type: 'llm', key: 'qwen/qwen3.5-9b', loaded_instances: [{ id: 'worker' }] }, { type: 'embedding', key: 'text-embedding-x', loaded_instances: [{ id: 'text-embedding-x' }] }] } })
          : reply(body);
      res.writeHead(out.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out.json));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, seen, close: () => new Promise((r) => server.close(r)) };
}

test('the AI helper: LM Studio on this PC, the answer asked for as a tool call (it survives a model that thinks), plain errors', async () => {
  const lm = await lmStudio((body) => (body.model === 'bad'
    ? { status: 400, json: { error: { message: 'model not loaded' } } }
    : body.model === 'texty'
      ? { status: 200, json: { model: body.model, choices: [{ message: { content: 'Here: {"values":{"cfm":"150"},"sure":true,"note":""}' } }] } }
      : { status: 200, json: { model: body.model, choices: [{ message: { content: '', reasoning_content: 'thinking…', tool_calls: [{ type: 'function', function: { name: 'answer', arguments: '{"values":{"cfm":"150"},"sure":true,"note":""}' } }] } }], usage: { completion_tokens: 40 } } }));
  try {
    assert.deepEqual(await T.aiModels(lm.port), [{ id: 'qwen/qwen3-vl-8b' }, { id: 'text-embedding-x' }, { id: 'worker' }]);
    const schema = { type: 'object', properties: { values: { type: 'object' } } };
    const r = await T.aiAsk(lm.port, { model: 'qwen/qwen3-vl-8b', messages: [{ role: 'user', content: 'cfm?' }], schema, maxTokens: 99999 });
    assert.deepEqual(r.answer, { values: { cfm: '150' }, sure: true, note: '' });
    assert.equal(r.model, 'qwen/qwen3-vl-8b');
    const sent = lm.seen.find((s) => s.url === '/v1/chat/completions').body;
    assert.equal(sent.max_tokens, 4000, 'capped');
    assert.deepEqual(sent.tools, [{ type: 'function', function: { name: 'answer', description: 'Give the answer in the form asked for.', parameters: schema } }]);
    assert.equal(sent.tool_choice, 'required');
    assert.equal(sent.response_format, undefined, 'no JSON response_format: a thinking model spends its tokens before it');
    // a model that answers in text with the JSON inside still reads
    const t = await T.aiAsk(lm.port, { model: 'texty', messages: [{ role: 'user', content: 'cfm?' }], schema });
    assert.deepEqual(t.answer, { values: { cfm: '150' }, sure: true, note: '' });
    await assert.rejects(T.aiAsk(lm.port, { model: 'bad', messages: [{ role: 'user', content: 'x' }] }), /HTTP 400: model not loaded/);
    await assert.rejects(T.aiAsk(lm.port, { model: '', messages: [] }), /model and messages/);
  } finally {
    await lm.close();
  }
  await assert.rejects(T.aiModels(lm.port), /nothing answers on port/);
});

test('the picture reader\'s server: the suite\'s Local AI settings first, else this tab\'s own Server… prompt', () => {
  assert.deepEqual(T.pictureServer(null, { aiHost: '192.168.1.20', aiPort: 4321 }), { host: '192.168.1.20', port: 4321, model: '' });
  assert.deepEqual(T.pictureServer({ worker: { host: '', port: 1234, model: '' } }, { aiPort: 4321 }), { host: '127.0.0.1', port: 4321, model: '' }, 'untouched suite settings: the prompt\'s port');
  assert.deepEqual(T.pictureServer({ worker: { host: 'shelf-pc', port: 1234, model: 'pictures' } }, { aiPort: 4321 }), { host: 'shelf-pc', port: 1234, model: 'pictures' });
  assert.deepEqual(T.pictureServer({ worker: { host: '', port: 5000, model: '' } }, {}), { host: '127.0.0.1', port: 5000, model: '' });
});

/** register() with a fake ipcMain: handlers called as the page would call them. */
function fakeHub(over = {}) {
  const dir = tmp();
  const handlers = new Map(), listeners = new Map();
  const wc = { getURL: () => 'app://jdcad/jdtakeoff/index.html' };
  const calls = [];
  const deps = {
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), on: (ch, fn) => listeners.set(ch, fn) },
    app: { getPath: () => dir, isPackaged: false }, shell: { showItemInFolder: (p) => calls.push(['show', p]) }, dialog: {},
    dir, getWc: () => wc, parent: () => null, version: '0.20.0',
    onReady: () => calls.push(['ready']), onTitle: (t) => calls.push(['title', t]), onRecent: () => calls.push(['recent']),
    sendTakeoff: async (file) => { calls.push(['takeoff', file]); return { ok: true, items: 7 }; },
    sendJductcam: async (o) => { calls.push(['jductcam', o.name]); return { ok: true, name: o.name }; },
    takeoffStd: async () => ({ duct: { jointIn: 56 } }),
    showOpen: async () => ({ canceled: true, filePaths: [] }),
    showSave: async (_w, o) => ({ canceled: false, filePath: o.defaultPath }),
    ...over,
  };
  const api = T.register(deps);
  const ev = { sender: wc, senderFrame: { url: 'app://jdcad/jdtakeoff/index.html' } };
  const call = (ch, ...a) => handlers.get(`jdtakeoff:${ch}`)(ev, ...a);
  return { dir, handlers, listeners, calls, call, api, wc, ev };
}

test('IPC: only its own page; recent sets, settings, reviews and the glyph library are kept', async () => {
  const h = fakeHub();
  // a stranger (another page, another program) is refused
  await assert.rejects(h.handlers.get('jdtakeoff:prefs:get')({ sender: {}, senderFrame: { url: 'app://jdcad/jdtakeoff/index.html' } }), /untrusted sender/);
  await assert.rejects(h.handlers.get('jdtakeoff:prefs:get')({ sender: h.wc, senderFrame: { url: 'app://jdcad/index.html' } }), /untrusted sender/);
  h.listeners.get('jdtakeoff:ready')({ sender: {}, senderFrame: { url: 'x' } });
  assert.equal(h.calls.length, 0);
  h.listeners.get('jdtakeoff:ready')(h.ev);
  assert.deepEqual(h.calls, [['ready']]);
  // recent: only sets still there come back; Home hears of a change
  const set = path.join(h.dir, 'Sample Set.pdf');
  fs.writeFileSync(set, '%PDF');
  await h.call('recent:add', set, { sheets: 3 });
  await h.call('recent:add', path.join(h.dir, 'gone.pdf'));
  assert.deepEqual((await h.call('recent:get')).map((e) => [e.name, e.sheets]), [['Sample Set.pdf', 3]]);
  assert.ok(h.calls.some((c) => c[0] === 'recent'));
  assert.equal(h.api.recent().length, 2, 'the hub reads the list (Home drops the missing one itself)');
  // settings
  await h.call('prefs:set', { leftW: 320, aiPort: 4321 });
  assert.deepEqual(await h.call('prefs:get'), { leftW: 320, aiPort: 4321 });
  await h.call('prefs:set', [1, 2]);
  assert.deepEqual(await h.call('prefs:get'), {});
  // reviews: by key, a bad key refused
  const key = await h.call('review:key', set, 4, 1000);
  assert.match(key, /^[0-9a-f]{20}$/);
  assert.equal(await h.call('review:get', key), null);
  await h.call('review:set', key, { v: 1, items: { 's0:A': { s: 'accepted' } } });
  assert.deepEqual(await h.call('review:get', key), { v: 1, items: { 's0:A': { s: 'accepted' } } });
  assert.ok(fs.existsSync(path.join(h.dir, 'reviews', `${key}.json`)));
  await assert.rejects(h.call('review:set', '../x', {}), /bad key/);
  assert.equal(await h.call('review:get', '../../prefs'), null);
  // the glyph library takes fingerprints and short characters only
  const lib = await h.call('glyphs:add', { '750168b9': 'Σ', bad: 'x', '0000000z': 'y', abcdef01: '', abcdef02: 'toolong' });
  assert.deepEqual(lib, { '750168b9': 'Σ' });
  assert.deepEqual(await h.call('glyphs:get'), { '750168b9': 'Σ' });
  // a character taught wrong is taken out again (a key it does not have, or no list, changes nothing)
  await h.call('glyphs:add', { abcdef03: 'Ω' });
  assert.deepEqual(await h.call('glyphs:remove', ['750168b9', 'nope', 7]), { abcdef03: 'Ω' });
  assert.deepEqual(await h.call('glyphs:remove', 'abcdef03'), { abcdef03: 'Ω' });
  assert.deepEqual(await h.call('glyphs:get'), { abcdef03: 'Ω' });
  // what AlmostCAD's own takeoff standards are (and none when it cannot say)
  assert.deepEqual(await h.call('takeoff:std'), { duct: { jointIn: 56 } });
  assert.deepEqual(await fakeHub({ takeoffStd: async () => { throw new Error('x'); } }).call('takeoff:std'), {});
  // the title
  await h.call('win:setTitle', 'Sample Set.pdf');
  assert.deepEqual(h.calls.at(-1), ['title', 'Sample Set.pdf']);
});

test('IPC: what OCR read on a sheet is kept by its key, the newest kept as more come', async () => {
  const h = fakeHub();
  const k1 = 'a'.repeat(40), k2 = 'b'.repeat(40);
  assert.equal(await h.call('ocr:get', k1), null);
  const words = [{ t: 'S-1', conf: 91, x0: 1, x1: 9, y0: 2, y1: 6, dx: 1, dy: 0 }];
  assert.equal(await h.call('ocr:set', k1, words), true);
  assert.deepEqual(await h.call('ocr:get', k1), words);
  assert.ok(fs.existsSync(path.join(h.dir, 'ocr', `${k1}.json`)));
  await assert.rejects(h.call('ocr:set', '../prefs', words), /bad key/);
  await assert.rejects(h.call('ocr:set', k2, { t: 'x' }), /must be a list/);
  assert.equal(await h.call('ocr:get', '../../prefs'), null);
  // beyond the newest `keep`, the oldest go - and only its own files
  const d = path.join(h.dir, 'ocr');
  fs.writeFileSync(path.join(d, 'notes.txt'), 'mine');
  for (let i = 0; i < 5; i++) {
    const f = path.join(d, `${String(i).repeat(40)}.json`);
    fs.writeFileSync(f, '[]');
    fs.utimesSync(f, new Date(1e12 + i * 1000), new Date(1e12 + i * 1000));
  }
  assert.equal(await T.pruneOcr(d, 3), 3, 'six readings, three kept');
  const left = fs.readdirSync(d).sort();
  assert.deepEqual(left, ['3'.repeat(40) + '.json', '4'.repeat(40) + '.json', k1 + '.json', 'notes.txt'].sort());
});

test('IPC: files the page writes (.json, .csv, .txt), and what is sent on', async () => {
  const h = fakeHub();
  const set = path.join(h.dir, 'Sample Set.pdf');
  fs.writeFileSync(set, '%PDF');
  const out = path.join(h.dir, 'list.csv');
  assert.deepEqual(await h.call('file:write', { path: out, data: 'a,b\r\n' }), { path: out, size: 5 });
  await assert.rejects(h.call('file:write', { path: out, data: 'x' }), /already exists/);
  await h.call('file:write', { path: out, data: 'x', overwrite: true });
  assert.equal(fs.readFileSync(out, 'utf8'), 'x');
  await assert.rejects(h.call('file:write', { path: path.join(h.dir, 'run.exe'), data: 'x' }), /writes \.json, \.csv and \.txt/);
  assert.equal(await h.call('file:export', { defaultName: 'Sample Set takeoff.csv', data: 'csv' }), path.join(h.dir, 'Sample Set takeoff.csv'));
  // the CSV's Save dialog opens in the set's own folder
  fs.mkdirSync(path.join(h.dir, 'Jobs'));
  const inJobs = path.join(h.dir, 'Jobs', 'Job Set.pdf');
  fs.writeFileSync(inJobs, '%PDF');
  assert.equal(await h.call('file:export', { defaultName: 'Job Set takeoff.csv', data: 'csv', setPath: inJobs }), path.join(h.dir, 'Jobs', 'Job Set takeoff.csv'));
  // to AlmostCAD: the takeoff goes beside the set, then AlmostCAD opens it
  const r = await h.call('send:takeoff', { setPath: set, name: 'Sample Set M-101 HVAC - FLOOR PLAN', json: { runs: [] } });
  const file = path.join(h.dir, 'Sample Set M-101 HVAC - FLOOR PLAN.takeoff.json');
  assert.deepEqual(r, { file, inDocuments: false, ok: true, items: 7 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { runs: [] });
  assert.deepEqual(h.calls.at(-1), ['takeoff', file]);
  // to JDuctCAM: its own name rules; when JDuctCAM is not there the job is kept beside the set
  assert.deepEqual(await h.call('send:jductcam', { name: 'Sample Set: M-101', doc: { items: [] }, setPath: set }), { ok: true, name: 'Sample Set M-101' });
  const down = fakeHub({ sendJductcam: async () => ({ ok: false, error: 'JDuctCAM was not found on this PC' }) });
  const set2 = path.join(down.dir, 'Other Set.pdf');
  fs.writeFileSync(set2, '%PDF');
  const r2 = await down.call('send:jductcam', { name: 'Other Set M-101', doc: { items: [1] }, setPath: set2 });
  assert.equal(r2.ok, false);
  assert.equal(r2.file, path.join(down.dir, 'Other Set M-101.jductcam.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(r2.file, 'utf8')), { items: [1] });
  await assert.rejects(down.call('send:jductcam', { name: 'x', doc: { items: [] } }), /not found on this PC/);
  await assert.rejects(h.call('send:jductcam', { name: 'x' }), /the job/);
  // the set's folder cannot be written (a folder of that name is in the way): Documents, and it says so
  const docs = tmp();
  const ro = fakeHub({ app: { getPath: () => docs, isPackaged: false }, sendJductcam: async () => ({ ok: false, error: 'JDuctCAM was not found on this PC' }) });
  const set3 = path.join(ro.dir, 'Ro Set.pdf');
  fs.writeFileSync(set3, '%PDF');
  fs.mkdirSync(path.join(ro.dir, 'Ro Set M-101.takeoff.json'));
  fs.mkdirSync(path.join(ro.dir, 'Ro Set M-101.jductcam.json'));
  const r3 = await ro.call('send:takeoff', { setPath: set3, name: 'Ro Set M-101', json: { runs: [] } });
  assert.equal(r3.file, path.join(docs, 'Ro Set M-101.takeoff.json'));
  assert.equal(r3.inDocuments, true);
  const r4 = await ro.call('send:jductcam', { name: 'Ro Set M-101', doc: { items: [1] }, setPath: set3 });
  assert.deepEqual([r4.ok, r4.error, r4.file, r4.inDocuments], [false, 'JDuctCAM was not found on this PC', path.join(docs, 'Ro Set M-101.jductcam.json'), true]);
  // nowhere to write: JDuctCAM's reason kept, the file's in plain words (no codes, no paths)
  fs.mkdirSync(path.join(docs, 'Ro Set M-102.jductcam.json'));
  fs.mkdirSync(path.join(ro.dir, 'Ro Set M-102.jductcam.json'));
  const r5 = await ro.call('send:jductcam', { name: 'Ro Set M-102', doc: { items: [1] }, setPath: set3 });
  assert.equal(r5.error, 'JDuctCAM was not found on this PC');
  assert.ok(r5.fileError && !/E[A-Z]{3,}|\//.test(r5.fileError) && !r5.file, `a plain reason (${r5.fileError})`);
  assert.equal(T.plainFsError(Object.assign(new Error("EACCES: permission denied, open 'C:\\x'"), { code: 'EACCES' })), 'no permission to write there');
});

test('IPC: a question to LM Studio can be stopped', async () => {
  // a server that takes the question and never answers (a slow model)
  const server = http.createServer(() => {});
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const lm = { port: server.address().port, close: () => { server.closeAllConnections?.(); return new Promise((r) => server.close(r)); } };
  try {
    const h = fakeHub();
    await h.call('prefs:set', { aiPort: lm.port });
    const asked = h.call('ai:ask', { id: 'q1', model: 'm', messages: [{ role: 'user', content: 'x' }] });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(await h.call('ai:cancel', 'q1'), true);
    await assert.rejects(asked, /stopped/);
    assert.equal(await h.call('ai:cancel', 'q1'), false, 'once only');
  } finally {
    await lm.close();
  }
});

test('IPC: the AI helper asks LM Studio on the port in AlmostTakeoff\'s settings', async () => {
  const lm = await lmStudio(() => ({ status: 200, json: { choices: [{ message: { content: '{"values":{},"sure":false,"note":"x"}' } }] } }));
  try {
    const h = fakeHub();
    await h.call('prefs:set', { aiPort: lm.port });
    const m = await h.call('ai:models');
    assert.equal(m.port, lm.port);
    assert.deepEqual(m.models.map((x) => x.id), ['worker', 'qwen/qwen3.5-9b'], 'the LOADED language models (0.37.1): not the downloaded VL, not the embedding model');
    assert.equal(m.loaded, true);
    // an older LM Studio that cannot say what is loaded: the whole list, as before
    lmStudio.older = true;
    const m2 = await h.call('ai:models');
    assert.deepEqual(m2.models.map((x) => x.id), ['qwen/qwen3-vl-8b', 'text-embedding-x', 'worker']);
    assert.equal(m2.loaded, false);
    lmStudio.older = false;
    const a = await h.call('ai:ask', { model: 'qwen/qwen3-vl-8b', messages: [{ role: 'user', content: 'x' }], schema: { type: 'object' } });
    assert.deepEqual(a.answer, { values: {}, sure: false, note: 'x' });
  } finally {
    await lm.close();
  }
});
