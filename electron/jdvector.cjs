'use strict';
/**
 * AlmostVector inside the AlmostCAD hub: the main-process side of its tab. AlmostVector's page (dist/jdvector/, built from the
 * sibling JDVector repo) talks through window.jdvectorHost (electron/jdvector-preload.cjs) on 'jdvector:*' channels, so its
 * file, prefs, recent and autosave calls never mix with AlmostCAD's. Its settings, recent files and autosave copies live in
 * the hub's own settings folder (userData\jdvector: prefs.json, recent.json, autosave\); electron/migrate.cjs copies the
 * standalone's %APPDATA%\JD Vector there once.
 *
 * The bodies below are JDVector's electron/main.cjs, ported as they are (test/jdvector-host.test.mjs keeps the helpers equal
 * to JDVector's when its repo sits beside this one). Pure helpers are exported for node:test; register() wires the IPC
 * handlers (Electron only).
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { FileGrants } = require('./filegrants.cjs'); // which files the page may read and write (0.112)
const { RecoveryStore } = require('./recovery.cjs');

const MAX_RECENT = 15;
const MAX_READ_BYTES = 512 * 1024 * 1024;
const MAX_PREFS_BYTES = 1024 * 1024;
const MAX_AUTOSAVE_BYTES = 512 * 1024 * 1024;
const MAX_CLIPBOARD_CHARS = 64 * 1024 * 1024;
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i; // reserved on Windows, even with an extension
// the classic page (dist/jdvector/), or the new AlmostVector preview's host page (dist/almostvector-rs/host.html: its iframe has no bridge)
const VECTOR_PAGE = /^app:\/\/jdcad\/(?:jdvector\/|almostvector-rs\/host\.html(?:[?#]|$))/;
/** The new AlmostVector's own drawings: .avec, and the endings older builds of it write (put together: the published source names no other name). */
const NATIVE_ENDINGS = ['.avec', `.${['vector', 'craft'].join('')}`, '.drawcraft'];
/** What the OS may hand over for this program (the hub routes by it: electron/hub.cjs programForFile). */
const OPEN_EXTENSIONS = new Set(['.jdv', '.svg', '.dxf', ...NATIVE_ENDINGS]);

const stripBom = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

function autosavePass(raw) {
  let s = String(raw).replace(/[\\/]+/g, ' - ').replace(/[<>:"|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/(\.jdv)+$/i, ''); // the store adds .jdv itself
  s = Array.from(s).slice(0, 100).join('').replace(/^[. ]+|[. ]+$/g, '');
  if (WINDOWS_DEVICE_NAME.test(s)) s = `_${s}`;
  return s || 'untitled';
}
/** The file name an autosave is kept under (without .jdv): a safe Windows file name of at most 100 characters; applying it twice changes nothing. */
function safeAutosaveName(name) {
  let s = String(name ?? '');
  for (let i = 0; i < 50; i++) {
    const next = autosavePass(s);
    if (next === s) return s;
    s = next;
  }
  return 'untitled';
}

/** The recent list with `p` moved to the front (same file compared case-insensitively on Windows), 15 at most. */
function addRecentEntry(list, p, now = Date.now(), ignoreCase = process.platform === 'win32') {
  const same = (a) => (ignoreCase ? a.toLowerCase() === p.toLowerCase() : a === p);
  const rest = (Array.isArray(list) ? list : []).filter((e) => e && typeof e.path === 'string' && !same(e.path));
  return [{ path: p, name: path.basename(p), time: now }, ...rest].slice(0, MAX_RECENT);
}

/** string | Uint8Array | ArrayBuffer -> Buffer (a string is written as UTF-8). Anything else is a TypeError. */
function toBuffer(data) {
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  if (data instanceof Uint8Array) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  throw new TypeError('data must be a string or bytes');
}

/** Dialog filters from the page: [{name, extensions}] cleaned up; All files when none are usable. */
function toFilters(filters) {
  const out = [];
  for (const f of Array.isArray(filters) ? filters : []) {
    if (!f || typeof f.name !== 'string' || !Array.isArray(f.extensions)) continue;
    const extensions = f.extensions.filter((e) => typeof e === 'string').map((e) => e.replace(/^\*?\./, '')).filter((e) => e && !/[\\/:*?"<>|\s]/.test(e.replace(/^\*$/, 'x')));
    if (extensions.length) out.push({ name: f.name.slice(0, 120), extensions });
  }
  return out.length ? out : [{ name: 'All files', extensions: ['*'] }];
}

function readJson(file, fallback) {
  try {
    return JSON.parse(stripBom(fs.readFileSync(file, 'utf8')));
  } catch {
    return fallback;
  }
}
/** Writes JSON through a temp file + rename (never half a file). */
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1));
  fs.renameSync(tmp, file);
  return value;
}

async function readDrawingFile(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) throw new TypeError('readFile: absolute path required');
  const st = await fsp.stat(p);
  if (!st.isFile()) throw new Error(`${p} is not a file`);
  if (st.size > MAX_READ_BYTES) throw new Error('file is larger than 512 MB');
  return { path: p, name: path.basename(p), bytes: new Uint8Array(await fsp.readFile(p)) };
}

/**
 * (0.112) The kinds of file the page reads and writes by path: AlmostVector's own drawings (.jdv) and the drawings it opens
 * and saves (.svg, .dxf) - never a program, a script, a shortcut or a settings file - as a plain path (no device path,
 * no Windows stream "a.jdv:x", no device name). Exports go through the Save As window (the person's choice).
 */
const PATH_KINDS = new Set(['.jdv', '.svg', '.dxf', ...NATIVE_ENDINGS]);
function drawingPath(p, what, platform = process.platform) {
  const P = platform === 'win32' ? path.win32 : path;
  if (typeof p !== 'string' || !p || p.includes('\0') || !P.isAbsolute(p)) throw new TypeError(`${what}: absolute path required`);
  if (platform === 'win32' && (/^[\\/]{2}[?.][\\/]/.test(p) || (/^[a-z]:/i.test(p) ? p.slice(2) : p).includes(':'))) throw new TypeError(`${what}: not a plain file path`);
  const n = P.normalize(p);
  const base = P.basename(n);
  if (!base || /[. ]$/.test(base) || WINDOWS_DEVICE_NAME.test(base)) throw new TypeError(`${what}: not a plain file name`);
  if (!PATH_KINDS.has(P.extname(base).toLowerCase())) throw new Error(`${base}: AlmostVector reads and writes its drawings here (.jdv, .svg, .dxf, .avec)`);
  return n;
}

/** Writes bytes atomically (temp file + rename) so a crash never leaves half a drawing; Windows may refuse the rename (the file is open elsewhere): then in place. */
async function writeAtomic(p, data) {
  const tmp = `${p}.jdvector-${process.pid}.tmp`;
  try {
    await fsp.writeFile(tmp, data);
    try {
      await fsp.rename(tmp, p);
    } catch (err) {
      // Windows: the target may be open in another program (rename refused) - then an in-place copy. Any other error says
      // nothing about that: the target is left untouched and the error goes up (0.112: it was copied over first)
      if (!err || !['EPERM', 'EACCES', 'EBUSY', 'EXDEV'].includes(err.code)) throw err;
      await fsp.copyFile(tmp, p);
    }
  } finally {
    await fsp.rm(tmp, { force: true }); // never a temp file left (after a rename there is nothing to remove)
  }
}

// Clipboard: Electron's clipboard is the async ClipboardItem one, so one atomic write carries three representations: plain text,
// the raw image/svg+xml format other programs look for, and a private copy of the same SVG that reads back reliably here.
// Only strings from the page ever go into a ClipboardItem, and only under these three fixed types.
const CLIP_SVG_OS = 'electron application/osclipboard;format="image/svg+xml"';
const CLIP_SVG_APP = 'electron application/osclipboard;format="application/x-jdvector-svg"';

function clipboardText(v, what) {
  if (v == null) return '';
  if (typeof v !== 'string') throw new TypeError(`clipboardWrite: ${what} must be a string`);
  if (v.length > MAX_CLIPBOARD_CHARS) throw new RangeError(`clipboardWrite: ${what} is too large`);
  return v;
}

async function readClipboardSvg(item) {
  for (const type of ['image/svg+xml', CLIP_SVG_APP]) {
    if (!item.types.includes(type)) continue;
    try {
      const blob = await item.getType(type);
      if (blob.size > 0 && blob.size <= MAX_CLIPBOARD_CHARS * 4) return stripBom(await blob.text());
    } catch { /* not readable in this form: try the next */ }
  }
  return null;
}

/**
 * IPC for the AlmostVector tab. deps: { ipcMain, app, dialog, shell, clipboard, ClipboardItem, dir (its settings folder), getWc() ->
 * its webContents or null, parent() -> BrowserWindow for dialogs, version, onTitle(text), onDirty(bool), onReady(), onRecent?()
 * (a recent file was added or cleared), showOpen?, showSave? (smoke / tests answer dialogs) }.
 */
function register(deps) {
  const { ipcMain, app, shell, dir } = deps;
  const prefsFile = path.join(dir, 'prefs.json');
  const recentFile = path.join(dir, 'recent.json');
  const autosaveDir = path.join(dir, 'autosave');
  const showOpen = deps.showOpen || ((win, o) => deps.dialog.showOpenDialog(win, o));
  const showSave = deps.showSave || ((win, o) => deps.dialog.showSaveDialog(win, o));
  const trusted = (event) => {
    const wc = deps.getWc();
    if (!wc || event.sender !== wc) return false;
    return VECTOR_PAGE.test(event.senderFrame ? event.senderFrame.url : event.sender.getURL());
  };
  const handle = (channel, fn) => ipcMain.handle(`jdvector:${channel}`, async (event, ...args) => {
    if (!trusted(event)) throw new Error(`${channel}: untrusted sender`);
    return fn(...args);
  });
  const recentChanged = () => { if (typeof deps.onRecent === 'function') deps.onRecent(); };
  // (0.112) one path gate for file:read / file:write: only what the person opened, picked or dropped (filegrants.cjs), of
  // AlmostVector's kinds (drawingPath), never in its own settings folder
  const grants = deps.grants || new FileGrants({ file: path.join(dir, 'file-grants.json'), never: [dir] });
  const notGranted = (p, how) => new Error(`${path.basename(p)}: AlmostVector ${how} only files you opened, picked or dropped (File > Open)`);
  const recentList = () => {
    const list = (readJson(recentFile, []) || []).filter((e) => e && typeof e.path === 'string');
    for (const e of list) if (path.isAbsolute(e.path)) grants.grantFile(e.path);
    return list;
  };
  const addRecent = (p) => {
    const list = writeJson(recentFile, addRecentEntry(readJson(recentFile, []), p));
    recentChanged();
    return list;
  };
  /** The folder the last Save As / Open used (the page keeps it in prefs.jdvector.lastDir), else Documents. */
  const startFolder = (explicit) => {
    for (const d of [explicit, readJson(prefsFile, {})?.jdvector?.lastDir]) {
      if (typeof d === 'string' && path.isAbsolute(d) && fs.existsSync(d)) return d;
    }
    return app.getPath('documents');
  };

  handle('file:import', async ({ filters, multi, defaultPath } = {}) => {
    const r = await showOpen(deps.parent(), { defaultPath: startFolder(defaultPath), properties: multi ? ['openFile', 'multiSelections'] : ['openFile'], filters: toFilters(filters) });
    if (r.canceled || !r.filePaths.length) return null;
    for (const f of r.filePaths) grants.grantFile(f, { keep: true }); // the person picked them
    const files = await Promise.all(r.filePaths.map(readDrawingFile));
    return multi ? files : files[0];
  });
  handle('file:read', (p) => {
    const n = drawingPath(p, 'readFile');
    if (!grants.mayRead(n)) throw notGranted(n, 'opens');
    return readDrawingFile(n);
  });
  handle('file:export', async ({ defaultName, data, filters } = {}) => {
    const buf = toBuffer(data);
    const name = String(defaultName || 'drawing.jdv');
    const defaultPath = path.isAbsolute(name) ? name : path.join(startFolder(), name.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-'));
    const r = await showSave(deps.parent(), { defaultPath, filters: toFilters(filters) });
    if (r.canceled || !r.filePath) return null;
    await writeAtomic(r.filePath, buf);
    grants.grantFile(r.filePath, { keep: true }); // Save As: the person picked it (later saves go there)
    return r.filePath;
  });
  handle('file:write', async ({ path: raw, data, overwrite } = {}) => {
    const p = drawingPath(raw, 'writeFile');
    const buf = toBuffer(data);
    if (!grants.mayRead(p)) throw notGranted(p, 'saves');
    if (!overwrite && fs.existsSync(p)) throw new Error(`${path.basename(p)} already exists`);
    await writeAtomic(p, buf);
    return { path: p, size: buf.length };
  });
  // an export an AI app named (electron/vectorcall.cjs checked the path and its kind and granted it, once): the program's bytes
  const aiExports = new Set();
  const exportKey = (p) => (process.platform === 'win32' ? path.normalize(p).toLowerCase() : path.normalize(p));
  handle('export:write', async ({ path: raw, data, overwrite } = {}) => {
    if (typeof raw !== 'string' || !path.isAbsolute(raw)) throw new TypeError('writeExport: absolute path required');
    const p = path.normalize(raw);
    if (!aiExports.has(exportKey(p))) throw new Error(`${path.basename(p)}: AlmostVector writes an export only where an AI app's export named it`);
    const buf = toBuffer(data);
    if (!overwrite && fs.existsSync(p)) throw new Error(`${path.basename(p)} already exists`);
    await writeAtomic(p, buf);
    aiExports.delete(exportKey(p));
    return { path: p, size: buf.length };
  });
  handle('prefs:get', () => readJson(prefsFile, {}));
  handle('prefs:set', (obj) => {
    const prefs = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    if (Buffer.byteLength(JSON.stringify(prefs), 'utf8') > MAX_PREFS_BYTES) throw new RangeError('prefs too large'); // bytes (0.112)
    return writeJson(prefsFile, prefs);
  });
  handle('recent:get', () => recentList().filter((e) => fs.existsSync(e.path)));
  // only a file it may open goes on the list (the page cannot make itself a grant through Open Recent)
  handle('recent:add', (p) => (typeof p === 'string' && path.isAbsolute(p) && grants.mayRead(p) ? addRecent(p) : readJson(recentFile, [])));
  handle('recent:clear', () => { const r = writeJson(recentFile, []); recentChanged(); return r; });

  // autosave: userData\jdvector\autosave\<safe name>.jdv (the crash copy; the hub asks the page to write it now / clear it)
  handle('autosave:write', async ({ name, data } = {}) => {
    if (typeof data !== 'string') throw new TypeError('autosaveWrite: data must be a string');
    if (Buffer.byteLength(data, 'utf8') > MAX_AUTOSAVE_BYTES) throw new RangeError('autosaveWrite: data is too large');
    const safe = safeAutosaveName(name);
    const file = path.join(autosaveDir, `${safe}.jdv`);
    await fsp.mkdir(autosaveDir, { recursive: true });
    await writeAtomic(file, Buffer.from(data, 'utf8'));
    const st = await fsp.stat(file);
    return { name: safe, path: file, time: Math.round(st.mtimeMs), size: st.size };
  });
  handle('autosave:list', async () => {
    let names;
    try {
      names = await fsp.readdir(autosaveDir);
    } catch {
      return [];
    }
    const out = [];
    for (const n of names) {
      if (!n.endsWith('.jdv')) continue; // also skips the .tmp file of an interrupted write
      const name = n.slice(0, -'.jdv'.length);
      if (safeAutosaveName(name) !== name) continue; // not a name autosave:read could find again
      const file = path.join(autosaveDir, n);
      try {
        const st = await fsp.stat(file);
        if (st.isFile()) out.push({ name, path: file, time: Math.round(st.mtimeMs), size: st.size });
      } catch { /* vanished: skip */ }
    }
    return out.sort((a, b) => b.time - a.time);
  });
  handle('autosave:read', async (name) => {
    try {
      return stripBom(await fsp.readFile(path.join(autosaveDir, `${safeAutosaveName(name)}.jdv`), 'utf8'));
    } catch (err) {
      if (err && ['ENOENT', 'EISDIR', 'ENOTDIR'].includes(err.code)) return null;
      throw err;
    }
  });
  handle('autosave:clear', async (name) => {
    await fsp.rm(path.join(autosaveDir, `${safeAutosaveName(name)}.jdv`), { force: true });
    return true;
  });

  // recovery copies of the new AlmostVector preview's unsaved drawings (src/preview/recovery.js; electron/recovery.cjs):
  // userData\jdvector\recovery\<id>.avec, the program's own drawing bytes, beside the classic page's autosave\ (.jdv text)
  const recovery = new RecoveryStore(path.join(dir, 'recovery'), { ext: '.avec', writeAtomic: (f, d) => writeAtomic(f, d) });
  handle('recovery:write', async (o = {}) => {
    if (!o || typeof o !== 'object') throw new TypeError('recovery:write: an object');
    if (!(o.data instanceof Uint8Array)) throw new TypeError('recovery:write: data must be the drawing\'s bytes');
    if (o.data.byteLength > MAX_AUTOSAVE_BYTES) throw new RangeError('recovery:write: data is too large');
    const data = Buffer.from(o.data.buffer, o.data.byteOffset, o.data.byteLength);
    return recovery.write(o.id, data, { name: typeof o.name === 'string' ? o.name : '', path: typeof o.path === 'string' ? o.path : '' });
  });
  handle('recovery:list', async () => (await recovery.list()).map(({ file, ...r }) => {
    // "Open Last Saved": the drawing it was last saved to may be read
    if (typeof r.path === 'string' && r.path && path.isAbsolute(r.path) && NATIVE_ENDINGS.includes(path.extname(r.path).toLowerCase())) grants.grantFile(r.path);
    return r;
  }));
  handle('recovery:read', async (id) => {
    const r = await recovery.read(id);
    if (!r) return null;
    const { file, data, ...meta } = r;
    return { ...meta, bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
  });
  handle('recovery:clear', async (id) => recovery.clear(id));

  // clipboard: plain text + (when given) the drawing as SVG
  handle('clipboard:write', async ({ text, svg } = {}) => {
    const svgText = clipboardText(svg, 'svg');
    const plain = clipboardText(text, 'text') || svgText; // an svg alone also pastes as text (its source)
    const items = { 'text/plain': plain };
    if (svgText) {
      items[CLIP_SVG_OS] = new Blob([svgText]);
      items[CLIP_SVG_APP] = new Blob([svgText]);
    }
    await deps.clipboard.write([new deps.ClipboardItem(items)]);
    return true;
  });
  handle('clipboard:read', async () => {
    const text = await deps.clipboard.readText();
    let svg = null;
    for (const item of await deps.clipboard.read()) {
      svg = await readClipboardSvg(item);
      if (svg) break;
    }
    return { text, svg };
  });

  handle('app:info', () => ({ version: deps.version, platform: process.platform, electron: process.versions.electron, userData: dir, isPackaged: app.isPackaged, host: 'AlmostCAD' }));
  handle('shell:showItem', (p) => { if (typeof p === 'string' && path.isAbsolute(p)) shell.showItemInFolder(p); return true; });
  handle('win:setTitle', (t) => { deps.onTitle(String(t ?? '').slice(0, 300)); return true; });
  handle('win:setDirty', (d) => { deps.onDirty(!!d); return true; });
  ipcMain.on('jdvector:ready', (event) => { if (trusted(event)) deps.onReady(); });
  // a file dropped on the page: the preload's pathForFile found its path from the real File (webUtils) and says so here,
  // synchronously, before the page asks to read it
  ipcMain.on('jdvector:dropped', (event, p) => {
    event.returnValue = trusted(event) && typeof p === 'string' && path.isAbsolute(p) ? !!grants.grantFile(p) : false;
  });
  return {
    recent: () => recentList(), addRecent, trusted, grants,
    /** A file main hands the page (a start-up argument, a second launch, Home's rows): it may open and save it. */
    grantFile: (p) => grants.grantFile(p),
    /** An export an AI app named (vectorcall.cjs): the page may write that one file, of a kind AlmostVector exports, once. */
    grantExport: (p) => {
      if (typeof p !== 'string' || !path.isAbsolute(p) || !['.dxf', '.svg', '.pdf', '.png'].includes(path.extname(p).toLowerCase())) throw new Error('not a .dxf, .svg, .pdf or .png file');
      if (grants.inside(dir, path.normalize(p))) throw new Error('that is AlmostVector\'s own settings folder');
      aiExports.add(exportKey(p));
      return true;
    },
  };
}

module.exports = {
  drawingPath, PATH_KINDS,
  MAX_RECENT, OPEN_EXTENSIONS, NATIVE_ENDINGS, VECTOR_PAGE, safeAutosaveName, addRecentEntry, toBuffer, toFilters, readJson, writeJson, readDrawingFile, writeAtomic, register,
};
