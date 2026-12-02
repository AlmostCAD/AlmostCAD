// Tests for the desktop-shell layer: src/io/host.js (renderer abstraction + browser fallback), the pure helpers in
// electron/main.cjs, tools/serve.mjs and tools/pack-win.mjs. Electron itself (windows, IPC, dialogs, protocol) is
// exercised by the headless self-test: scratch/electron-smoke/run.sh.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  host, HOST_METHODS, createBrowserHost, basename, acceptFromFilters, ensureExtension, pageSizeInches, injectStyle, pushRecent, cleanRecent,
} from '../src/io/host.js';
import { MIME as SERVE_MIME, resolveRequest, createStaticServer } from '../tools/serve.mjs';
import { pngToIco, zipFolder } from '../tools/pack-win.mjs';

const main = createRequire(import.meta.url)('../electron/main.cjs'); // outside Electron it exports only its pure helpers

const EXPECTED_METHODS = [
  'openFile', 'openPath', 'saveFile', 'saveFileAs', 'exportFile', 'importFile', 'pickFolder', 'fileExists', 'getRecent', 'addRecent', 'removeRecent', 'clearRecent', 'getPrefs', 'setPrefs',
  'autosaveWrite', 'autosaveList', 'autosaveClear', 'versionsList', 'versionsKeep', 'versionsWrite', 'versionsRead', 'myAppearancesList', 'myAppearanceSave', 'myAppearanceDelete', 'shopTableRead', 'shopTableWrite',
  'myEnvironmentsList', 'myEnvironmentAdd', 'myEnvironmentRead', 'myEnvironmentDelete', 'readEnvironmentFile', 'readImageFile', 'appInfo', 'showItemInFolder', 'openExternal', 'setTitle', 'setDirty', 'printPdf',
  'writeFile', 'printPdfTo', 'updateStatus', 'updateCheck', 'automationStatus', 'automationSetEnabled', 'automationSetTools', 'automationInstallClaude', 'onAutomationCall',
  'jductcamRequest', 'jductcamFind', 'jductcamLaunch', 'jductcamSendJob', 'cadDownloads', 'watchCadDownloads', 'unwatchCadDownloads', 'onCadDownload',
  'readCadFile', 'readPdfFile', 'readModelFile', 'pathForFile', 'onOpenFile', 'onOpenTakeoff', 'onRequestDirtyState', 'onRequestSave', 'onRecoveryRequest', 'onPaletteRequest', 'rendererReady', 'bootProgress',
  'correctionsLog', 'correctionsRead', 'openHelp', 'sketchFonts', 'sketchFontRead',
  'templatesList', 'templatesRead', 'templatesSave', 'templatesDelete', 'templatesImport', 'templatesExport', 'templatesFolder',
  'aiConfig', 'aiSetConfig', 'aiSetJob', 'aiSetEval', 'aiTest', 'aiRecommend', 'aiSetup', 'aiSetupCancel', 'aiChat', 'aiChatCancel', 'onAiChatChunk', 'onAiProgress',
  // --- 0.113.0 c115a --- scripts and add-ins
  'scriptsList', 'scriptsRead', 'scriptsWrite', 'scriptsCreate', 'scriptsRemove', 'scriptsEdit', 'scriptsFolder', 'scriptsSeed', 'scriptsFetch',
];
const JDCAD_FILTER = [{ name: 'AlmostCAD Design (*.jdcad)', extensions: ['jdcad'] }];

// ───────────────────────────── helpers ─────────────────────────────

/** Sets globalThis properties for the duration of fn and restores the originals (or deletes them) afterwards. */
async function withGlobals(patch, fn) {
  const saved = {};
  for (const k of Object.keys(patch)) saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
  for (const [k, v] of Object.entries(patch)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(patch)) {
      if (saved[k]) Object.defineProperty(globalThis, k, saved[k]);
      else delete globalThis[k];
    }
  }
}

/** Map-backed Storage; `failSet` makes setItem throw like a full quota. */
function fakeStorage({ failSet = false } = {}) {
  const map = new Map();
  return {
    map,
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem(k, v) {
      if (failSet) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
      map.set(k, String(v));
    },
    removeItem: (k) => { map.delete(k); },
  };
}

/** Makes Date.now() strictly increasing so "newest first" is testable inside one millisecond. */
async function withTickingClock(fn) {
  const real = Date.now;
  let t = 1_700_000_000_000;
  Date.now = () => (t += 10);
  try {
    return await fn();
  } finally {
    Date.now = real;
  }
}

/** Just enough DOM for the fallback: elements record listeners / clicks, body keeps children, blobs are captured. */
function fakeDom() {
  const created = [];
  const blobs = [];
  const body = {
    children: [],
    appendChild(el) {
      this.children.push(el);
      el.parent = this;
      return el;
    },
  };
  const document = {
    title: '',
    body,
    createElement(tag) {
      const el = {
        tag, style: {}, listeners: {}, clicked: 0, files: null,
        addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
        click() { this.clicked++; },
        remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); },
      };
      created.push(el);
      return el;
    },
  };
  const createObjectURL = (blob) => {
    blobs.push(blob);
    return `blob:test/${blobs.length}`;
  };
  return { document, created, blobs, body, createObjectURL };
}

// ───────────────────────────── host.js: facade ─────────────────────────────

test('host: imports in Node without touching window/document and reports browser mode', () => {
  assert.equal(typeof globalThis.window, 'undefined');
  assert.equal(typeof globalThis.document, 'undefined');
  assert.equal(host.isDesktop, false);
  assert.deepEqual([...HOST_METHODS].sort(), [...EXPECTED_METHODS].sort());
  for (const m of EXPECTED_METHODS) assert.equal(typeof host[m], 'function', m);
});

test('host (browser): My Appearances kept in the page\'s storage, one file name each, the same finish keeps its own', async () => {
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  await withGlobals({ localStorage }, async () => {
    const b = createBrowserHost();
    assert.deepEqual(await b.myAppearancesList(), { folder: null, items: [], problems: [] });
    const a = await b.myAppearanceSave({ record: { id: 'my_a1', name: 'Shop: gray?', color: '#808080' } });
    assert.equal(a.file, 'Shop- gray-.json');
    const c = await b.myAppearanceSave({ record: { id: 'my_a2', name: 'Shop: gray?', color: '#707070' } });
    assert.equal(c.file, 'Shop- gray- (2).json', 'another finish with that name');
    await b.myAppearanceSave({ record: { id: 'my_a1', name: 'Shop: gray?', color: '#111111' } });
    const l = await b.myAppearancesList();
    assert.deepEqual(l.items.map((it) => [it.file, it.record.color]), [['Shop- gray- (2).json', '#707070'], ['Shop- gray-.json', '#111111']]);
    await assert.rejects(b.myAppearanceSave({ record: { id: 'x', name: '' } }), /id and a name/);
    assert.deepEqual(await b.myAppearanceDelete({ file: 'Shop- gray-.json' }), { trashed: false, path: 'Shop- gray-.json' });
    await assert.rejects(b.myAppearanceDelete({ file: 'nope.json' }), /No such/);
    assert.equal((await b.myAppearancesList()).items.length, 1);
  });
});

test('host (browser): no Downloads folder to list or watch, no file read by path (Choose File… reads it)', async () => {
  const b = createBrowserHost();
  assert.deepEqual(await b.cadDownloads({ match: '91251A540' }), []);
  assert.deepEqual(await b.watchCadDownloads(), { folder: null });
  assert.equal(await b.unwatchCadDownloads(), true);
  assert.equal(typeof b.onCadDownload(() => {}), 'function');
  await assert.rejects(b.readCadFile('C:\\Users\\x\\Downloads\\a.step'), /desktop app/);
  await assert.rejects(b.readPdfFile('C:\\Jobs\\M-101.pdf'), /desktop app/);
  await assert.rejects(b.readModelFile('C:\\Jobs\\Structure.ifc'), /desktop app/);
});

test('host (browser): no folder to pick, nothing exists — the fab package falls back to one download', async () => {
  const b = createBrowserHost();
  assert.equal(await b.pickFolder({ title: 'x' }), null);
  assert.equal(await b.fileExists('C:\\anything'), false);
});

test('host: delegates every method to window.jdcadHost when the bridge exists, evaluated per call', async () => {
  const calls = [];
  const bridge = Object.fromEntries(
    EXPECTED_METHODS.map((m) => [m, (...a) => { calls.push([m, a]); return m.startsWith('on') ? () => {} : Promise.resolve(`${m}:result`); }]),
  );
  await withGlobals({ jdcadHost: bridge }, async () => {
    assert.equal(host.isDesktop, true);
    for (const m of EXPECTED_METHODS.filter((x) => !x.startsWith('on'))) assert.equal(await host[m]({ marker: m }, 2), `${m}:result`);
    for (const m of EXPECTED_METHODS.filter((x) => x.startsWith('on'))) assert.equal(typeof host[m](() => {}), 'function', m); // returns the unsubscribe
    assert.deepEqual(calls.find(([m]) => m === 'saveFile'), ['saveFile', [{ marker: 'saveFile' }, 2]]);
    assert.equal(calls.length, EXPECTED_METHODS.length);
  });
  assert.equal(host.isDesktop, false); // bridge removed: browser fallback again
});

test('host: a bridge that lacks a method fails loudly instead of silently using browser behaviour', async () => {
  await withGlobals({ jdcadHost: { appInfo: async () => ({ version: 'x' }) } }, async () => {
    assert.throws(() => host.openFile(), /jdcadHost\.openFile is missing/);
    assert.deepEqual(await host.appInfo(), { version: 'x' });
  });
});

// ───────────────────────────── host.js: pure helpers ─────────────────────────────

test('host helpers: basename, <input accept>, default extension', () => {
  assert.equal(basename('C:\\Users\\me\\part.jdcad'), 'part.jdcad');
  assert.equal(basename('/a/b/c.dxf'), 'c.dxf');
  assert.equal(basename(''), '');
  assert.equal(basename(undefined), '');
  assert.equal(acceptFromFilters([...JDCAD_FILTER, { name: 'All files', extensions: ['*'] }]), '.jdcad');
  assert.equal(acceptFromFilters([{ name: 'CAD', extensions: ['dxf', '.step', '*.stp', 'dxf'] }]), '.dxf,.step,.stp');
  assert.equal(acceptFromFilters([{ name: 'All files', extensions: ['*'] }]), '');
  assert.equal(acceptFromFilters(undefined), '');
  assert.equal(ensureExtension('part', JDCAD_FILTER), 'part.jdcad');
  assert.equal(ensureExtension('part.dxf', JDCAD_FILTER), 'part.dxf');
  assert.equal(ensureExtension('C:\\tmp\\part', JDCAD_FILTER), 'part.jdcad');
  assert.equal(ensureExtension('', JDCAD_FILTER), 'untitled.jdcad');
  assert.equal(ensureExtension('x', undefined), 'x');
});

test('host helpers: sheet size in inches (named = portrait, custom = microns taken literally, landscape = wider than tall)', () => {
  assert.deepEqual(pageSizeInches('Letter'), { width: 8.5, height: 11 });
  assert.deepEqual(pageSizeInches('Letter', true), { width: 11, height: 8.5 });
  assert.deepEqual(pageSizeInches('Tabloid', true), { width: 17, height: 11 });
  assert.deepEqual(pageSizeInches(undefined), { width: 8.5, height: 11 });
  assert.deepEqual(pageSizeInches({ width: 609600, height: 914400 }), { width: 24, height: 36 }); // ARCH D portrait
  assert.deepEqual(pageSizeInches({ width: 609600, height: 914400 }, true), { width: 36, height: 24 });
  assert.deepEqual(pageSizeInches({ width: 914400, height: 609600 }, true), { width: 36, height: 24 }); // already wide
  assert.deepEqual(pageSizeInches({ width: 914400, height: 609600 }, false), { width: 36, height: 24 }); // literal
  assert.throws(() => pageSizeInches({ width: 0, height: 5 }), /positive microns/);
  assert.throws(() => pageSizeInches('B7'), /Unknown pageSize/);
});

test('host helpers: injectStyle puts the rule first inside <head> (creating one when needed)', () => {
  const css = '@page{size:1in 1in}';
  const st = `<style>${css}</style>`;
  assert.equal(injectStyle('<html><head><title>x</title></head></html>', css), `<html><head>${st}<title>x</title></head></html>`);
  assert.equal(injectStyle('<html><body>x</body></html>', css), `<html><head>${st}</head><body>x</body></html>`);
  assert.equal(injectStyle('<!doctype html><p>x</p>', css), `<!doctype html>${st}<p>x</p>`);
  assert.equal(injectStyle('<p>x</p>', css), `${st}<p>x</p>`);
  assert.equal(injectStyle('<HEAD data-x="1"><body>', css), `<HEAD data-x="1">${st}<body>`);
});

test('host helpers: pushRecent / cleanRecent keep 12 newest, drop duplicates and junk', () => {
  let list = [];
  for (let i = 1; i <= 15; i++) list = pushRecent(list, `C:\\p\\f${i}.jdcad`, i);
  assert.equal(list.length, 12);
  assert.equal(list[0].name, 'f15.jdcad');
  assert.equal(list[11].name, 'f4.jdcad');
  list = pushRecent(list, 'C:\\p\\f9.jdcad', 99);
  assert.deepEqual(list.slice(0, 2).map((e) => [e.name, e.time]), [['f9.jdcad', 99], ['f15.jdcad', 15]]);
  assert.equal(list.length, 12);
  assert.deepEqual(cleanRecent([null, { path: '' }, { nope: 1 }, { path: '/a/b.jdcad', time: '7' }, 'x']), [{ path: '/a/b.jdcad', name: 'b.jdcad', time: 7 }]);
  assert.deepEqual(cleanRecent('garbage'), []);
});

// ───────────────────────────── host.js: browser fallback ─────────────────────────────

test('browser fallback: recent list persists in localStorage (12 newest, no duplicates) and survives a page reload', async () => {
  await withGlobals({ localStorage: fakeStorage() }, async () => {
    const h = createBrowserHost();
    for (let i = 1; i <= 14; i++) await h.addRecent(`/p/f${i}.jdcad`);
    let list = await h.getRecent();
    assert.deepEqual(list.map((e) => e.name), Array.from({ length: 12 }, (_, i) => `f${14 - i}.jdcad`));
    await h.addRecent('/p/f5.jdcad');
    list = await h.getRecent();
    assert.equal(list[0].name, 'f5.jdcad');
    assert.equal(list.length, 12);
    assert.equal(list.filter((e) => e.path === '/p/f5.jdcad').length, 1);
    assert.deepEqual(await createBrowserHost().getRecent(), list); // a new instance reads the same storage
    assert.deepEqual(await h.clearRecent(), []);
    assert.deepEqual(await h.getRecent(), []);
  });
});

test('browser fallback: prefs are replaced as a whole and validated', async () => {
  await withGlobals({ localStorage: fakeStorage() }, async () => {
    const h = createBrowserHost();
    assert.deepEqual(await h.getPrefs(), {});
    const stored = await h.setPrefs({ theme: 'dark-blue', frac: 64, skip: undefined, nested: { a: [1, 2] } });
    assert.deepEqual(stored, { theme: 'dark-blue', frac: 64, nested: { a: [1, 2] } });
    assert.deepEqual(await h.getPrefs(), stored);
    await h.setPrefs({ only: 1 });
    assert.deepEqual(await h.getPrefs(), { only: 1 });
    await assert.rejects(h.setPrefs([1]), /plain object/);
    await assert.rejects(h.setPrefs(null), /plain object/);
  });
});

test('browser fallback: autosave write / list (newest first, with text) / clear; ids are validated', async () => {
  await withTickingClock(() => withGlobals({ localStorage: fakeStorage() }, async () => {
    const h = createBrowserHost();
    const w1 = await h.autosaveWrite({ id: 'doc-1', text: 'one \u00bd' });
    await h.autosaveWrite({ id: 'doc-2', text: '{"two":2}' });
    await h.autosaveWrite({ id: 'doc-1', text: 'one again' }); // a rewrite makes it the newest
    assert.equal(w1.size, 6); // bytes, not UTF-16 units
    assert.deepEqual((await h.autosaveList()).map((a) => [a.id, a.text, a.size]), [['doc-1', 'one again', 9], ['doc-2', '{"two":2}', 9]]);
    await assert.rejects(h.autosaveWrite({ id: '../evil', text: 'x' }), /autosave id/);
    await assert.rejects(h.autosaveWrite({ id: '.hidden', text: 'x' }), /autosave id/);
    await assert.rejects(h.autosaveWrite({ id: 'CON', text: 'x' }), /autosave id/); // a Windows device name
    await assert.rejects(h.autosaveClear(undefined), /autosave id/);
    await h.autosaveClear('doc-1');
    assert.deepEqual((await h.autosaveList()).map((a) => a.id), ['doc-2']);
    await h.autosaveClear('doc-2');
    assert.deepEqual(await h.autosaveList(), []);
  }));
});

test('browser fallback: blocked storage (property access throws) never throws; state lives in memory', async () => {
  Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('SecurityError'); }, configurable: true });
  try {
    const h = createBrowserHost();
    assert.deepEqual(await h.getRecent(), []);
    await h.addRecent('/a/b.jdcad');
    assert.deepEqual((await h.getRecent()).map((e) => e.name), ['b.jdcad']);
    await h.setPrefs({ a: 1 });
    assert.deepEqual(await h.getPrefs(), { a: 1 });
    assert.equal(await h.autosaveWrite({ id: 'x', text: 'y' }), null); // not persisted: the caller can tell
    assert.deepEqual((await h.autosaveList()).map((a) => a.id), ['x']); // but readable for this session
  } finally {
    delete globalThis.localStorage;
  }
});

test('browser fallback: a full quota (setItem throws) falls back to memory', async () => {
  await withGlobals({ localStorage: fakeStorage({ failSet: true }) }, async () => {
    const h = createBrowserHost();
    await h.addRecent('/a/b.jdcad');
    assert.deepEqual((await h.getRecent()).map((e) => e.name), ['b.jdcad']);
    assert.equal(await h.autosaveWrite({ id: 'doc', text: 'big' }), null);
    assert.equal((await h.autosaveList())[0].text, 'big');
    assert.deepEqual(await h.clearRecent(), []);
    assert.deepEqual(await h.getRecent(), []);
  });
});

/** document + URL.createObjectURL stubs installed for the duration of fn. */
async function withDom(dom, fn) {
  const realCreate = URL.createObjectURL;
  const realRevoke = URL.revokeObjectURL;
  URL.createObjectURL = dom.createObjectURL;
  URL.revokeObjectURL = () => {};
  try {
    return await withGlobals({ document: dom.document }, fn);
  } finally {
    URL.createObjectURL = realCreate;
    URL.revokeObjectURL = realRevoke;
  }
}

test('browser fallback: saveFile / saveFileAs / exportFile download a Blob through <a download>', async () => {
  const dom = fakeDom();
  await withDom(dom, async () => {
    const h = createBrowserHost();
    assert.deepEqual(await h.saveFile({ path: 'C:\\x\\part.jdcad', text: 'hello' }), { path: 'C:\\x\\part.jdcad' });
    const a1 = dom.created.at(-1);
    assert.deepEqual([a1.tag, a1.download, a1.clicked, a1.href], ['a', 'part.jdcad', 1, 'blob:test/1']);
    assert.equal(await dom.blobs[0].text(), 'hello');
    assert.equal(dom.body.children.length, 0); // the anchor is removed again

    assert.deepEqual(await h.saveFileAs({ defaultName: 'bracket', text: '{}', filters: JDCAD_FILTER }), { path: 'bracket.jdcad', name: 'bracket.jdcad' });
    assert.equal(dom.created.at(-1).download, 'bracket.jdcad');

    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    assert.equal(await h.exportFile({ defaultName: 'out.bin', data: bytes }), 'out.bin');
    assert.deepEqual(new Uint8Array(await dom.blobs.at(-1).arrayBuffer()), bytes);
    assert.equal(await h.exportFile({ defaultName: 'flat', data: 'x', filters: [{ name: 'DXF', extensions: ['dxf'] }] }), 'flat.dxf');
  });
});

test('browser fallback: openFile / importFile use a hidden <input type=file> (change = the file, cancel = null)', async () => {
  const dom = fakeDom();
  await withDom(dom, async () => {
    const h = createBrowserHost();
    const pending = h.openFile({ filters: [...JDCAD_FILTER, { name: 'All files', extensions: ['*'] }] });
    const input = dom.created.at(-1);
    assert.deepEqual([input.tag, input.type, input.accept, input.clicked], ['input', 'file', '.jdcad', 1]);
    input.files = [new File(['\ufeff{"a":1}'], 'bracket.jdcad')];
    input.listeners.change[0]();
    assert.deepEqual(await pending, { path: 'bracket.jdcad', name: 'bracket.jdcad', text: '{"a":1}' });
    assert.equal(dom.body.children.length, 0);

    const cancelled = h.openFile();
    dom.created.at(-1).listeners.cancel[0]();
    assert.equal(await cancelled, null);

    const imp = h.importFile({ binary: true, filters: [{ name: 'STL', extensions: ['stl'] }] });
    const input2 = dom.created.at(-1);
    assert.equal(input2.accept, '.stl');
    input2.files = [new File([new Uint8Array([1, 2, 3])], 'p.stl')];
    input2.listeners.change[0]();
    const r = await imp;
    assert.ok(r.bytes instanceof Uint8Array);
    assert.deepEqual([r.name, [...r.bytes]], ['p.stl', [1, 2, 3]]);
    await assert.rejects(h.openPath('/x/y.jdcad'), /desktop app/);
  });
});

test('browser fallback: printPdf opens a window, injects the @page size and prints', async () => {
  const log = [];
  const win = {
    document: { title: '', open: () => log.push('open'), write: (html) => log.push(html), close: () => log.push('close') },
    focus: () => log.push('focus'),
    print: () => log.push('print'),
  };
  await withGlobals({ open: (...a) => { log.push(['window.open', a]); return win; } }, async () => {
    const h = createBrowserHost();
    const r = await h.printPdf({ html: '<html><head></head><body>sheet</body></html>', landscape: true, pageSize: { width: 609600, height: 914400 }, defaultName: 'D-size.pdf' });
    assert.equal(r, null);
    assert.deepEqual(log[0], ['window.open', ['', '_blank']]);
    assert.ok(log[2].includes('<style>@page{size:36.0000in 24.0000in}</style>'), log[2]);
    assert.equal(win.document.title, 'D-size');
    assert.deepEqual(log.slice(-2), ['focus', 'print']);
    await assert.rejects(h.printPdf({ html: 'x', pageSize: 'B7' }), /Unknown pageSize/);
  });
  await withGlobals({ open: () => null }, () => assert.rejects(createBrowserHost().printPdf({ html: 'x' }), /Pop-up blocked/));
});

test('browser fallback: openExternal is https only; setTitle; setDirty arms one beforeunload warning; appInfo', async () => {
  const opened = [];
  const listeners = [];
  const doc = { title: '' };
  const patch = { open: (...a) => opened.push(a), document: doc, addEventListener: (t, f) => listeners.push([t, f]), navigator: { platform: 'Win32' } };
  await withGlobals(patch, async () => {
    const h = createBrowserHost();
    assert.equal(await h.openExternal('https://example.com/a'), true);
    assert.deepEqual(opened[0], ['https://example.com/a', '_blank', 'noopener,noreferrer']);
    await assert.rejects(h.openExternal('http://example.com'), /https/);
    await assert.rejects(h.openExternal('javascript:alert(1)'), /https/);
    await h.setTitle('Part 1 - JDCAD');
    assert.equal(doc.title, 'Part 1 - JDCAD');

    const event = () => ({ prevented: false, returnValue: undefined, preventDefault() { this.prevented = true; } });
    await h.setDirty(false);
    assert.deepEqual(listeners.map(([t]) => t), ['beforeunload']);
    let e = event();
    listeners[0][1](e);
    assert.equal(e.prevented, false);
    await h.setDirty(true);
    e = event();
    listeners[0][1](e);
    assert.deepEqual([e.prevented, e.returnValue], [true, '']);
    h.onRequestDirtyState(() => ({ dirty: false, name: 'x' })); // a synchronous answer is authoritative
    e = event();
    listeners[0][1](e);
    assert.equal(e.prevented, false);
    assert.equal(listeners.length, 1); // bound once

    const info = await h.appInfo();
    assert.deepEqual([info.version, info.platform, info.userData, info.isPackaged], ['web', 'win32', null, false]);
    assert.equal(await h.showItemInFolder('/x'), false);
    assert.equal(typeof h.onOpenFile(() => {}), 'function');
    assert.equal(typeof h.onRequestSave(() => {}), 'function');
    h.rendererReady();
  });
});

// ───────────────────────────── electron/main.cjs: pure helpers ─────────────────────────────

test('main: MIME types are explicit (wasm must be application/wasm, modules text/javascript)', () => {
  assert.equal(main.mimeFor('/x/replicad_single.wasm'), 'application/wasm');
  assert.equal(main.mimeFor('a.js'), 'text/javascript; charset=utf-8');
  assert.equal(main.mimeFor('A.MJS'), 'text/javascript; charset=utf-8');
  assert.equal(main.mimeFor('index.html'), 'text/html; charset=utf-8');
  assert.equal(main.mimeFor('x.jdcad'), 'application/json; charset=utf-8');
  assert.equal(main.mimeFor('x.unknown'), 'application/octet-stream');
  assert.equal(main.mimeFor('noext'), 'application/octet-stream');
  assert.equal(SERVE_MIME['.wasm'], 'application/wasm'); // the dev server agrees with the shell
  assert.equal(SERVE_MIME['.js'], main.mimeFor('x.js'));
});

test('main: resolveAppPath maps app://jdcad/ URLs into dist and refuses everything else', () => {
  const root = path.resolve(os.tmpdir(), 'jd-dist');
  const ok = (url, rel) => assert.equal(main.resolveAppPath(root, url), path.join(root, ...rel.split('/')), url);
  const no = (url) => assert.equal(main.resolveAppPath(root, url), null, url);
  ok('app://jdcad/index.html', 'index.html');
  ok('app://jdcad/', 'index.html');
  ok('app://jdcad', 'index.html');
  ok('app://jdcad/sub/', 'sub/index.html');
  ok('app://jdcad/js/app.js?v=3#x', 'js/app.js');
  ok('app://jdcad/a%20b/c.wasm', 'a b/c.wasm');
  ok('app://jdcad//double//slash.js', 'double/slash.js');
  ok('app://jdcad/a/../b.js', 'b.js'); // dot segments are collapsed by the URL parser and stay inside
  ok('app://jdcad/../../x.js', 'x.js'); // ... and cannot climb above the root
  no('app://jdcad/..%2f..%2fetc%2fpasswd');
  no('app://jdcad/%2e%2e%2f%2e%2e%2fsecret');
  no('app://jdcad/sub/..%2f..%2f..%2fx');
  no('app://jdcad/..%2fjd-dist-evil%2fx.js'); // sibling directory sharing the prefix
  no('app://jdcad/..%5c..%5csecret');
  no('app://jdcad/a%5cb.js');
  no('app://jdcad/x%00.js');
  no('app://jdcad/%E0%A4%A'); // malformed escape
  no('app://evil/index.html');
  no('http://jdcad/index.html');
  no('file:///etc/passwd');
  no('not a url');
});

test('main: pickOpenPaths keeps .jdcad files from a command line, resolved against the working directory', () => {
  const cwd = path.resolve(os.tmpdir(), 'work');
  assert.deepEqual(main.pickOpenPaths(['JDCAD.exe', 'bracket.jdcad'], cwd), [path.join(cwd, 'bracket.jdcad')]);
  const argv = ['electron', '.', '--no-sandbox', '--x=a.jdcad', 'notes.txt', 'A.JDCAD', path.join(cwd, 'abs.jdcad')];
  assert.deepEqual(main.pickOpenPaths(argv, cwd), [path.join(cwd, 'A.JDCAD'), path.join(cwd, 'abs.jdcad')]);
  assert.deepEqual(main.pickOpenPaths(['JDCAD.exe'], cwd), []);
  assert.deepEqual(main.pickOpenPaths(['/odd/place.jdcad'], cwd), []); // argv[0] is the executable, never a document
  assert.deepEqual(main.pickOpenPaths(['x', 5, null, ''], cwd), []);
  assert.deepEqual(main.pickOpenPaths(undefined, cwd), []);
});

test('main: addRecentEntry caps at 12, moves to the front and compares case-insensitively only when asked', () => {
  let l = [];
  for (let i = 1; i <= 13; i++) l = main.addRecentEntry(l, `/p/f${i}.jdcad`, i, false);
  assert.equal(l.length, 12);
  assert.deepEqual(l.slice(0, 2).map((e) => e.name), ['f13.jdcad', 'f12.jdcad']);
  l = main.addRecentEntry(l, '/p/F5.JDCAD', 50, false); // a different file on a case-sensitive file system
  assert.equal(l.filter((e) => e.name.toLowerCase() === 'f5.jdcad').length, 2);
  const w = main.addRecentEntry([{ path: 'C:\\P\\A.jdcad', name: 'A.jdcad', time: 1 }], 'c:\\p\\a.jdcad', 2, true);
  assert.deepEqual(w.map((e) => [e.path, e.time]), [['c:\\p\\a.jdcad', 2]]);
  assert.deepEqual(main.addRecentEntry('junk', '/a.jdcad', 3, false).map((e) => e.name), ['a.jdcad']);
});

test('main: resolvePageSize passes named portrait sizes (landscape rotates) or explicit inch sheets, same as host.js', () => {
  assert.deepEqual(main.resolvePageSize(undefined, false), { pageSize: 'Letter', landscape: false });
  assert.deepEqual(main.resolvePageSize('Tabloid', true), { pageSize: 'Tabloid', landscape: true });
  assert.deepEqual(main.resolvePageSize({ width: 609600, height: 914400 }, true), { pageSize: { width: 36, height: 24 }, landscape: false });
  assert.deepEqual(main.resolvePageSize({ width: 609600, height: 914400 }, false), { pageSize: { width: 24, height: 36 }, landscape: false });
  assert.deepEqual(main.resolvePageSize({ width: 914400, height: 609600 }, false), { pageSize: { width: 36, height: 24 }, landscape: false });
  assert.throws(() => main.resolvePageSize('B7'), /Unknown pageSize/);
  assert.throws(() => main.resolvePageSize({ width: -1, height: 5 }), /positive microns/);
  assert.throws(() => main.resolvePageSize({ width: 'x', height: 5 }), /positive microns/);
  for (const size of [{ width: 609600, height: 914400 }, { width: 914400, height: 609600 }, { width: 279400, height: 431800 }]) {
    for (const landscape of [false, true]) assert.deepEqual(main.resolvePageSize(size, landscape).pageSize, pageSizeInches(size, landscape));
  }
});

test('main: argument validators (paths, autosave ids, https links, dialog filters, file names, data)', () => {
  const abs = path.resolve(os.tmpdir(), 'x.jdcad');
  assert.equal(main.assertAbsPath(abs), abs);
  for (const bad of ['rel.jdcad', './x', '', undefined, 5, 'a\0b']) assert.throws(() => main.assertAbsPath(bad), /absolute path/, String(bad));
  assert.equal(main.assertAutosaveId('doc-1.v2_x'), 'doc-1.v2_x');
  for (const bad of ['', '.hidden', '../x', 'a/b', 'a\\b', 'x'.repeat(81), undefined, 5, 'con', 'NUL.txt', 'com1', 'Lpt9.bak']) assert.throws(() => main.assertAutosaveId(bad), /autosave id/, String(bad));
  for (const good of ['console', 'com10', 'aux1', 'doc-1']) assert.equal(main.assertAutosaveId(good), good);
  assert.equal(main.parseHttpsUrl('https://example.com/a?b=1').href, 'https://example.com/a?b=1');
  for (const bad of ['http://example.com', 'javascript:alert(1)', 'file:///etc/passwd', 'app://jdcad/', 'nonsense', '']) assert.throws(() => main.parseHttpsUrl(bad), /openExternal/, bad);
  assert.deepEqual(
    main.cleanFilters([{ name: 'DXF', extensions: ['.dxf', '*.DWG'] }, { name: 'bad' }, null, { name: 'x', extensions: [] }], 'FB'),
    [{ name: 'DXF', extensions: ['dxf', 'DWG'] }, { name: 'x', extensions: ['*'] }],
  );
  assert.equal(main.cleanFilters('nope', 'FB'), 'FB');
  assert.equal(main.cleanFilters([], 'FB'), 'FB');
  assert.equal(main.safeDefaultName('sub/dir/part.jdcad', 'x'), 'part.jdcad');
  assert.equal(main.safeDefaultName('  ', 'fallback.pdf'), 'fallback.pdf');
  assert.equal(main.safeDefaultName(abs, 'x'), abs);
  assert.equal(main.toWritable('s'), 's');
  assert.deepEqual([...main.toWritable(new Uint8Array([1, 2]))], [1, 2]);
  assert.deepEqual([...main.toWritable(new Uint8Array([9, 8, 7, 6]).subarray(1, 3))], [8, 7]); // respects the view's offset
  assert.deepEqual([...main.toWritable(new Uint8Array([5, 6]).buffer)], [5, 6]);
  assert.throws(() => main.toWritable(5), /data must be/);
  const pooled = main.toU8(Buffer.from('abc')); // small Buffers share a pool: only their own bytes may cross IPC
  assert.deepEqual([[...pooled], pooled.buffer.byteLength], [[97, 98, 99], 3]);
});

test('main: writeFileAtomic goes through a temp file, overwrites, and leaves nothing behind on failure', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jd-atomic-'));
  try {
    const f = path.join(dir, 'a.jdcad');
    await main.writeFileAtomic(f, 'one');
    await main.writeFileAtomic(f, 'two \u00bd');
    assert.equal(fs.readFileSync(f, 'utf8'), 'two \u00bd');
    await main.writeFileAtomic(f, new Uint8Array([0, 255, 128]));
    assert.deepEqual([...fs.readFileSync(f)], [0, 255, 128]);
    assert.deepEqual(fs.readdirSync(dir), ['a.jdcad']);
    // a failed write says why in words, with the file it was for (never the hidden temporary file's name); the code stays
    const nope = path.join(dir, 'nope', 'b.jdcad');
    await assert.rejects(main.writeFileAtomic(nope, 'x'), (e) => e.code === 'ENOENT' && e.message === `${nope} could not be written: its folder does not exist`);
    fs.mkdirSync(path.join(dir, 'isdir'));
    await assert.rejects(main.writeFileAtomic(path.join(dir, 'isdir'), 'x'), (e) => !/\.tmp/.test(e.message) && e.message.startsWith(path.join(dir, 'isdir'))); // cannot replace a directory
    assert.deepEqual(fs.readdirSync(dir).sort(), ['a.jdcad', 'isdir']); // original kept, temp file cleaned up
    await assert.rejects(main.readLimited(path.join(dir, 'isdir')), /EISDIR/);
    assert.equal((await main.readLimited(f)).length, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('main: JsonFile caches, serialises read-modify-write, hands out clones and survives corrupt files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jd-json-'));
  try {
    const f = path.join(dir, 'sub', 'recent.json');
    const j = new main.JsonFile(f, []);
    assert.deepEqual(await j.get(), []); // missing file: fallback
    await Promise.all(Array.from({ length: 25 }, (_, i) => j.update((l) => [...l, i]))); // none of the updates may be lost
    const want = Array.from({ length: 25 }, (_, i) => i);
    assert.deepEqual(await j.get(), want);
    assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), want);
    (await j.get()).push('mutated');
    assert.equal((await j.get()).length, 25);
    assert.deepEqual(await new main.JsonFile(f, []).get(), want); // a fresh instance reads what was persisted

    fs.writeFileSync(f, '{not json');
    assert.deepEqual(await new main.JsonFile(f, { ok: 1 }).get(), { ok: 1 });
    fs.writeFileSync(f, '\ufeff{"a":2}');
    assert.deepEqual(await new main.JsonFile(f, {}).get(), { a: 2 });

    fs.writeFileSync(path.join(dir, 'blocker'), 'x'); // a file where a directory is needed: the write fails ...
    const bad = new main.JsonFile(path.join(dir, 'blocker', 'x.json'), 0);
    await assert.rejects(bad.update(() => 1));
    assert.equal(await bad.get(), 0); // ... and the cache still matches the disk
    fs.rmSync(path.join(dir, 'blocker'));
    assert.equal(await bad.update(() => 2), 2); // the queue is not wedged by the failure
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ───────────────────────────── tools/serve.mjs ─────────────────────────────

test('serve: resolveRequest is traversal safe and maps directories to index.html', () => {
  const root = path.resolve(os.tmpdir(), 'jd-dist');
  assert.equal(resolveRequest(root, '/'), path.join(root, 'index.html'));
  assert.equal(resolveRequest(root, '/a/b.js?x=1#y'), path.join(root, 'a', 'b.js'));
  assert.equal(resolveRequest(root, '/a%20b/c.wasm'), path.join(root, 'a b', 'c.wasm'));
  for (const bad of ['/..%2f..%2fsecret', '/%2e%2e%2fsecret', '/..%5csecret', '/a%00b', '/%E0%A4%A', '/..%2fjd-dist-evil%2fx']) {
    assert.equal(resolveRequest(root, bad), null, bad);
  }
});

test('serve: static server sends application/wasm and text/javascript, HEAD without a body, 403 / 404 / 405', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jd-serve-'));
  const wasm = Uint8Array.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
  fs.writeFileSync(path.join(dir, 'index.html'), '<title>JDCAD</title>');
  fs.writeFileSync(path.join(dir, 'k.wasm'), wasm);
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'm.mjs'), 'export default 1;');
  const server = createStaticServer(dir, { log: () => {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const r1 = await fetch(`${base}/k.wasm`);
    assert.deepEqual([r1.status, r1.headers.get('content-type'), r1.headers.get('content-length')], [200, 'application/wasm', '8']);
    assert.deepEqual(new Uint8Array(await r1.arrayBuffer()), wasm);
    assert.match((await fetch(`${base}/sub/m.mjs`)).headers.get('content-type'), /^text\/javascript/);
    assert.equal(await (await fetch(`${base}/`)).text(), '<title>JDCAD</title>');
    const head = await fetch(`${base}/k.wasm`, { method: 'HEAD' });
    assert.deepEqual([head.status, head.headers.get('content-length'), (await head.text()).length], [200, '8', 0]);
    assert.equal((await fetch(`${base}/nope.js`)).status, 404);
    assert.equal((await fetch(`${base}/sub`)).status, 404); // a directory is not a file
    assert.equal((await fetch(`${base}/..%2f..%2fetc%2fpasswd`)).status, 403);
    assert.equal((await fetch(`${base}/`, { method: 'POST', body: 'x' })).status, 405);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ───────────────────────────── tools/pack-win.mjs ─────────────────────────────

/** Just the PNG signature + IHDR start, which is all pngToIco reads. */
function fakePng(w, h) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}

test('pack-win: pngToIco wraps a square PNG of at most 256 px into a one-image ICO and rejects the rest', () => {
  const png = fakePng(256, 256);
  const ico = pngToIco(png);
  assert.deepEqual([...ico.subarray(0, 6)], [0, 0, 1, 0, 1, 0]); // reserved, type 1 (icon), one image
  assert.deepEqual([ico[6], ico[7]], [0, 0]); // 256 is stored as 0
  assert.deepEqual([ico.readUInt16LE(10), ico.readUInt16LE(12), ico.readUInt32LE(14), ico.readUInt32LE(18)], [1, 32, png.length, 22]);
  assert.deepEqual(ico.subarray(22), png);
  assert.deepEqual([...pngToIco(fakePng(48, 48)).subarray(6, 8)], [48, 48]);
  assert.throws(() => pngToIco(fakePng(512, 512)), /256/);
  assert.throws(() => pngToIco(fakePng(64, 32)), /square/);
  assert.throws(() => pngToIco(Buffer.from('GIF89a, definitely not a png file')), /not a PNG/);
});

/** Independent zip reader (central directory -> inflated, CRC-checked entries) so the writer is not tested against itself. */
function readZip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocd >= 0, 'end of central directory');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  assert.equal(cdOffset + cdSize, eocd);
  const out = new Map();
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    const data = method === 0 ? raw : zlib.inflateRawSync(raw);
    assert.equal(data.length, usize, name);
    assert.equal(zlib.crc32(data), crc, name);
    out.set(name, { data, method });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

test('pack-win: zipFolder writes a valid zip with a single top-level folder (checked by an independent reader)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jd-zip-'));
  try {
    const src = path.join(dir, 'app');
    const files = {
      'JDCAD.exe': Buffer.from(Array.from({ length: 300000 }, (_, i) => (i * 2654435761) >>> 24)), // noisy: stays stored or barely shrinks
      'resources/app.asar': Buffer.from('JDCAD '.repeat(40000)), // repetitive: must be deflated
      'locales/de.pak': Buffer.from('\u00fcn\u00ef\u00a9\u00f6d\u00e9 \u00bd" \u65e5\u672c', 'utf8'),
      'r\u00e9sum\u00e9 \u00bd.txt': Buffer.from('unicode file name'),
      'empty.txt': Buffer.alloc(0),
      'deep/er/x.bin': Buffer.from([7]),
    };
    for (const [rel, data] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(src, rel)), { recursive: true });
      fs.writeFileSync(path.join(src, rel), data);
    }
    fs.mkdirSync(path.join(src, 'emptydir'));
    const zipFile = path.join(dir, 'out.zip');
    assert.equal(await zipFolder(src, zipFile, 'JDCAD-win32-x64'), Object.keys(files).length);

    const entries = readZip(fs.readFileSync(zipFile));
    const root = 'JDCAD-win32-x64';
    assert.ok([...entries.keys()].every((k) => k === `${root}/` || k.startsWith(`${root}/`)), [...entries.keys()].join());
    for (const [rel, data] of Object.entries(files)) assert.deepEqual(entries.get(`${root}/${rel}`).data, data, rel);
    for (const d of ['', 'emptydir/', 'deep/', 'deep/er/', 'locales/', 'resources/']) assert.ok(entries.has(`${root}/${d}`), `directory entry ${d}`);
    assert.equal(entries.get(`${root}/resources/app.asar`).method, 8);
    assert.ok(fs.statSync(zipFile).size < 400000, 'repetitive data was compressed');

    const unzip = spawnSync('unzip', ['-tq', zipFile]); // cross-check with the real tool when it exists
    if (!unzip.error) assert.equal(unzip.status, 0, String(unzip.stdout) + String(unzip.stderr));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('host (browser): the correction log appends one set\'s lines and reads them back; another set is its own', async () => {
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  await withGlobals({ localStorage }, async () => {
    const host = createBrowserHost();
    assert.equal(await host.correctionsRead('Set A M-101'), '');
    const a = await host.correctionsLog({ key: 'Set A M-101', text: '{"kind":"size","item":"O"}\n' });
    assert.equal(a.key, 'Set A M-101');
    await host.correctionsLog({ key: 'Set A M-101', text: '{"kind":"system","item":"X"}\n' });
    assert.equal(await host.correctionsRead('Set A M-101'), '{"kind":"size","item":"O"}\n{"kind":"system","item":"X"}\n');
    assert.equal(await host.correctionsRead('Set B'), '');
  });
});
