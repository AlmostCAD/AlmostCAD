'use strict';
/**
 * JD Takeoff inside the JDcad hub: the main-process side of its tab. Its page (dist/jdtakeoff/, src/jdtakeoff/ui)
 * talks through window.jdtakeoffHost (electron/jdtakeoff-preload.cjs) on 'jdtakeoff:*' channels. Its own files live in
 * userData/jdtakeoff: prefs.json, recent.json (drawing sets), glyphs.json (the glyph library: characters learned for
 * glyphs a font does not name), reviews/<key>.json (what was accepted and edited for each set, kept as it is done).
 *
 * The local AI helper (LM Studio's OpenAI-style server) is reached from here, never from the page, and only on this
 * PC (127.0.0.1). Pure helpers are exported for node:test; register() wires the IPC handlers (Electron only).
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { isLanHost, localRequest, aiModels, aiLoaded, aiAsk, idleSecOf, FIRST_SEC_MIN } = require('./ai.cjs');
const crypto = require('node:crypto');
const { RecoveryStore } = require('./recovery.cjs');
const dwg = require('./dwg.cjs');

const MAX_RECENT = 12;
const MAX_PDF_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_FONT_BYTES = 64 * 1024 * 1024;
// the classic page, and the host page of the new AlmostTakeoff (src/almosttakeoff-rs/host.js: the same bridge; never the program in its iframe)
const TAKEOFF_PAGE = /^app:\/\/jdcad\/(?:jdtakeoff\/|almosttakeoff-rs\/host\.html(?:[?#]|$))/;
const WRITE_TYPES = /\.(json|csv|txt)$/i; // what the page may write: a takeoff, a job, a list

const stripBOM = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);
const sameFile = (a, b, win = process.platform === 'win32') => (win ? a.toLowerCase() === b.toLowerCase() : a === b);

function readJson(file, fallback) {
  try {
    return JSON.parse(stripBOM(fs.readFileSync(file, 'utf8')));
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

/** An absolute path from the page, or a TypeError. */
function absPath(p, what = 'path') {
  if (typeof p !== 'string' || !p || p.includes('\0') || !path.isAbsolute(p)) throw new TypeError(`${what}: absolute path required`);
  return path.normalize(p);
}

/** Recent drawing sets with `file` first (case-insensitive on Windows), capped. */
function addRecentEntry(list, file, now = Date.now(), extra = {}, win = process.platform === 'win32') {
  const rest = (Array.isArray(list) ? list : []).filter((e) => e && typeof e.path === 'string' && e.path && !sameFile(e.path, file, win));
  return [{ path: file, name: String(file).split(/[\\/]/).pop(), time: now, ...extra }, ...rest].slice(0, MAX_RECENT);
}

/**
 * {path, name, size, mtime, bytes} of a drawing set (a PDF, or #89 a DXF drawing) or a building model (round 9: an IFC
 * or Revit .rvt model); refuses folders, other types and files over 2 GB.
 */
/**
 * A drawing set by its path. (#89) A DWG: converted to DXF by the ODA File Converter when it is on the PC; else (0.61.0)
 * its own bytes, for AlmostTakeoff's own DWG reader (R13 to 2018, `converted.by` 'builtin'); else - older than R13 - by
 * LibreDWG, which comes with AlmostCAD. `converted` says which. opts.via 'libredwg': LibreDWG converts it (the page asks
 * when its own reader could not read it); opts.dwg: the converters' options (tests). */
async function readSet(p, opts = {}) {
  const file = absPath(p, 'readSet');
  if (!/\.(pdf|dxf|dwg|ifc|rvt)$/i.test(file)) throw new Error(`${path.basename(file)} is not a drawing set (PDF, DXF, DWG) or a building model (IFC, Revit)`);
  const st = await fsp.stat(file);
  if (!st.isFile()) throw new Error(`${file} is not a file`);
  if (st.size > MAX_PDF_BYTES) throw new Error('the drawing set is larger than 2 GB');
  if (/\.dwg$/i.test(file)) {
    const o = opts.dwg || {};
    const conv = { ...dwg.converters(o), ...o };
    const out = (bytes, converted) => ({ path: file, name: path.basename(file), size: st.size, mtime: st.mtimeMs, bytes, converted: { from: 'dwg', ...converted } });
    const raw = async (warnings = []) => { const buf = await fsp.readFile(file); return out(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), { by: 'builtin', warnings }); };
    // (the page's own reader could not read it: LibreDWG converts it)
    if (opts.via === 'libredwg') {
      if (!conv.libre) throw new Error('LibreDWG, the converter that comes with AlmostCAD, is not in this install: get the ODA File Converter (READ > ODA Converter), or reinstall AlmostCAD');
      const c = await dwg.convertDwg(file, { ...conv, oda: null });
      return out(c.bytes, { by: c.by, warnings: c.warnings });
    }
    const head = Buffer.alloc(6);
    const fh = await fsp.open(file, 'r');
    try { await fh.read(head, 0, 6, 0); } finally { await fh.close(); }
    const ours = dwg.builtInReads(head);
    if (conv.oda) {
      // the ODA converter first; when it fails, AlmostTakeoff's own reader (R13 on), else LibreDWG
      try {
        const c = await dwg.convertDwg(file, { ...conv, libre: ours ? null : conv.libre });
        return out(c.bytes, { by: c.by, warnings: c.warnings });
      } catch (e) {
        if (!ours) throw e;
        return raw([`The ODA File Converter could not convert it (${String(e?.message || e).replace(/^.*? could not be converted: /, '')}): AlmostTakeoff read it itself`]);
      }
    }
    if (ours) return raw();
    const c = await dwg.convertDwg(file, conv);
    return out(c.bytes, { by: c.by, warnings: c.warnings });
  }
  const buf = await fsp.readFile(file);
  return { path: file, name: path.basename(file), size: st.size, mtime: st.mtimeMs, bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
}

/** The review file the new AlmostTakeoff keeps beside a drawing set: "<set file>.review.json" (the set must be one it reads). */
function reviewBeside(setPath) {
  const file = absPath(setPath, 'review');
  if (!/\.(pdf|dxf|dwg)$/i.test(file)) throw new Error(`${path.basename(file)} is not a drawing set`);
  return `${file}.review.json`;
}

/** The key a set's review is kept under: its path, size and time (a changed set starts a fresh review). */
function reviewKey(file, size, mtime) {
  return crypto.createHash('sha1').update(`${String(file).toLowerCase()}|${size}|${Math.round(mtime || 0)}`).digest('hex').slice(0, 20);
}

/** The OCR words of a set in the settings folder are named by the first 16 hex of its contents' SHA-256 (0.83.0). */
const SET16 = /^[0-9a-f]{16}$/;
/** The first 16 hex of a set's SHA-256 (64 hex), or null. */
function set16Of(hash) {
  const s = typeof hash === 'string' ? hash.toLowerCase() : '';
  return /^[0-9a-f]{64}$/.test(s) ? s.slice(0, 16) : SET16.test(s) ? s : null;
}
const OCR_KEY_RE = /^[0-9a-f]{40}$/;
/** An OCR reading's file in the settings folder: <set16>-<key>.json (0.83.0), or <key>.json as before. */
function ocrFileName(key, set16 = null) {
  if (!OCR_KEY_RE.test(String(key))) throw new TypeError('ocr: bad key');
  return set16 && SET16.test(set16) ? `${set16}-${key}.json` : `${key}.json`;
}
/** Is this one of the settings folder's OCR files (either name)? */
const isOcrFile = (n) => /^(?:[0-9a-f]{16}-)?[0-9a-f]{40}\.json$/.test(n);

/**
 * (0.106.1) A set marked CUI before 0.106.1 kept its review in the folder beside it, "<file name> (AlmostTakeoff CUI)".
 * When a set has no review in the settings folder and that folder holds a review.json, the review is read from there and
 * kept in the settings folder from then on, as any set's review. The folder and what is in it are only read, never
 * changed or moved. -> the review, or null.
 */
function carryOverReview(setPath, key, reviewDir, read = readJson, write = writeJson) {
  if (typeof setPath !== 'string' || !path.isAbsolute(setPath) || !/^[0-9a-f]{20}$/.test(String(key))) return null;
  const old = read(path.join(path.dirname(setPath), `${path.basename(setPath)} (AlmostTakeoff CUI)`, 'review.json'), null);
  if (!old || typeof old !== 'object' || Array.isArray(old)) return null;
  try { write(path.join(reviewDir, `${key}.json`), old); } catch { /* shown this time, carried over next time */ }
  return old;
}

/** Writes bytes via a temp file + rename. */
async function writeAtomic(p, data) {
  const tmp = `${p}.jdtakeoff-${process.pid}.tmp`;
  await fsp.writeFile(tmp, typeof data === 'string' ? data : Buffer.from(data));
  try {
    await fsp.rename(tmp, p);
  } catch (err) {
    try { await fsp.copyFile(tmp, p); } finally { await fsp.rm(tmp, { force: true }); }
    if (err && !['EPERM', 'EACCES', 'EBUSY', 'EXDEV'].includes(err.code)) throw err;
  }
}

/** How many OCR readings are kept (a reading is a sheet, or the places on it read one line each). */
const OCR_KEEP = 600;

/** The OCR readings beyond the newest `keep` go (only the folder's own <40 hex>.json and <16 hex>-<40 hex>.json files). */
async function pruneOcr(folder, keep = OCR_KEEP) {
  let names = [];
  try { names = (await fsp.readdir(folder)).filter((n) => isOcrFile(n)); } catch { return 0; }
  if (names.length <= keep) return 0;
  const withTime = [];
  for (const n of names) { try { withTime.push([n, (await fsp.stat(path.join(folder, n))).mtimeMs]); } catch { /* gone */ } }
  withTime.sort((a, b) => b[1] - a[1]);
  let gone = 0;
  for (const [n] of withTime.slice(keep)) { try { await fsp.rm(path.join(folder, n), { force: true }); gone++; } catch { /* kept */ } }
  return gone;
}

/** Where installed fonts live (the glyph library learns from them). */
function fontFolders(env = process.env, platform = process.platform) {
  if (platform === 'win32') {
    return [path.join(env.WINDIR || 'C:\\Windows', 'Fonts'), env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts') : null].filter(Boolean);
  }
  if (platform === 'darwin') return ['/Library/Fonts', '/System/Library/Fonts', path.join(env.HOME || '', 'Library', 'Fonts')];
  return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(env.HOME || '', '.fonts')];
}

/** TrueType font files in the font folders (two levels deep): [{ path, name, size }]. */
async function listFonts(folders = fontFolders()) {
  const out = [];
  const walk = async (dir, depth) => {
    let ents = [];
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && depth < 3) await walk(full, depth + 1);
      else if (e.isFile() && /\.(ttf|otf)$/i.test(e.name)) {
        try { const st = await fsp.stat(full); if (st.size < MAX_FONT_BYTES) out.push({ path: full, name: e.name, size: st.size }); } catch { /* gone */ }
      }
    }
  };
  for (const f of folders) await walk(f, 0);
  return out;
}

/**
 * The names a TrueType / OpenType font gives itself (family, full name, PostScript name) from its 'name' table, read
 * from `read(offset, length) -> Promise<Buffer>` (only the table directory and that table are read). -> [string]
 */
async function sfntNames(read) {
  const head = await read(0, 12);
  if (head.length < 12) return [];
  const tag = head.readUInt32BE(0);
  if (tag !== 0x00010000 && tag !== 0x4f54544f && tag !== 0x74727565) return []; // TrueType, 'OTTO', 'true'
  const n = head.readUInt16BE(4);
  if (!n || n > 200) return [];
  const dir = await read(12, n * 16);
  let off = -1, len = 0;
  for (let i = 0; i + 16 <= dir.length; i += 16) {
    if (dir.toString('latin1', i, i + 4) === 'name') { off = dir.readUInt32BE(i + 8); len = dir.readUInt32BE(i + 12); break; }
  }
  if (off < 0 || len < 6 || len > 1024 * 1024) return [];
  const t = await read(off, len);
  if (t.length < 6) return [];
  const count = t.readUInt16BE(2), strings = t.readUInt16BE(4);
  const out = new Set();
  for (let i = 0; i < count && 6 + i * 12 + 12 <= t.length; i++) {
    const r = 6 + i * 12;
    const platform = t.readUInt16BE(r), enc = t.readUInt16BE(r + 2), id = t.readUInt16BE(r + 6), l = t.readUInt16BE(r + 8), o = t.readUInt16BE(r + 10);
    if (![1, 4, 6].includes(id) || strings + o + l > t.length) continue;
    const raw = t.subarray(strings + o, strings + o + l);
    let s = '';
    if (platform === 3 && (enc === 1 || enc === 0 || enc === 10)) { const b = Buffer.from(raw); b.swap16(); s = b.toString('utf16le'); } else if (platform === 1 && enc === 0) s = raw.toString('latin1');
    else continue;
    s = s.replace(/\0/g, '').trim();
    if (s) out.add(s);
  }
  return [...out];
}

/** Installed fonts with the names they give themselves: [{ path, names }] (for matching a PDF's embedded fonts). */
async function listFontNames(folders = fontFolders()) {
  const out = [];
  for (const f of await listFonts(folders)) {
    let fh = null;
    try {
      fh = await fsp.open(f.path, 'r');
      const read = async (pos, length) => { const b = Buffer.alloc(length); const { bytesRead } = await fh.read(b, 0, length, pos); return b.subarray(0, bytesRead); };
      const names = await sfntNames(read);
      if (names.length) out.push({ path: f.path, names });
    } catch { /* unreadable: skipped */ } finally { if (fh) await fh.close().catch(() => {}); }
  }
  return out;
}

/** A font file's bytes, only from the font folders. */
async function readFontFile(p, folders = fontFolders()) {
  const file = absPath(p, 'readFont');
  if (!folders.some((f) => file.toLowerCase().startsWith(path.normalize(f).toLowerCase() + path.sep))) throw new Error('only installed fonts are read');
  if (!/\.(ttf|otf)$/i.test(file)) throw new Error('not a font file');
  const buf = await fsp.readFile(file);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** What a file system error means, in words (never the raw code and paths). */
function plainFsError(err) {
  const c = err && err.code;
  if (c === 'EACCES' || c === 'EPERM') return 'no permission to write there';
  if (c === 'ENOSPC') return 'the disk is full';
  if (c === 'EROFS') return 'the folder is read-only';
  if (c === 'ENOENT') return 'the folder is not there';
  if (c === 'EISDIR') return 'a folder of that name is in the way';
  if (c === 'EBUSY') return 'the file is open in another program';
  return String((err && err.message) || err).replace(/^[A-Z]+: /, '').replace(/, \w+ '[^']*'(?: -> '[^']*')?$/, '');
}

/** A file name from text: what Windows refuses becomes '-'. */
const safeName = (s) => String(s || 'takeoff').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'takeoff';

/** LM Studio's port from JD Takeoff's settings (its server's default, 1234, when none is set). */
function aiPortOf(prefs) {
  const p = Number(prefs && prefs.aiPort);
  return Number.isInteger(p) && p > 0 && p < 65536 ? p : 1234;
}
/** The AI server's machine from the settings: this PC unless a LAN address is set (aiHost). */
function aiHostOf(prefs) {
  const h = String((prefs && prefs.aiHost) || '').trim();
  return h && isLanHost(h) ? h : '127.0.0.1';
}
/**
 * The picture reader's server: the suite's Local AI settings (ai.json, Preferences > Local AI) when they are set, else
 * what this tab's own Server… prompt wrote before 0.36 (aiHost / aiPort in its prefs) - { host, port, model }.
 */
function pictureServer(aiCfg, prefs) {
  const j = aiCfg && (aiCfg.worker || aiCfg.pictures);
  if (j && (j.host || j.model || j.port !== 1234)) return { host: j.host || '127.0.0.1', port: j.port, model: j.model || '' };
  return { host: aiHostOf(prefs), port: aiPortOf(prefs), model: j ? j.model || '' : '' };
}

/**
 * IPC for the JD Takeoff tab. deps: { ipcMain, app, shell, dialog, dir (its settings folder), getWc() -> its
 * webContents or null, parent() -> BrowserWindow, version, onReady(), onTitle(text), onRecent?(),
 * sendTakeoff(file, opts?) -> Promise (JDcad loads it in TAKEOFF; opts { wait, newDesign, shopDrawing }: the step bar's send), sendJductcam({ name, doc }) -> Promise (JDuctCAM imports
 * and saves it), takeoffStd?() -> JDcad's own takeoff standards, showOpen?, showSave? }.
 */
function register(deps) {
  const { ipcMain, app, shell, dir } = deps;
  const prefsFile = path.join(dir, 'prefs.json');
  const recentFile = path.join(dir, 'recent.json');
  const glyphFile = path.join(dir, 'glyphs.json');
  const reviewDir = path.join(dir, 'reviews');
  const showOpen = deps.showOpen || ((win, o) => deps.dialog.showOpenDialog(win, o));
  const showSave = deps.showSave || ((win, o) => deps.dialog.showSaveDialog(win, o));
  const aiServer = () => pictureServer(typeof deps.aiConfig === 'function' ? deps.aiConfig() : null, readJson(prefsFile, {}));
  const aiPort = () => aiServer().port;
  const aiHost = () => aiServer().host;
  const trusted = (event) => {
    const wc = deps.getWc();
    if (!wc || event.sender !== wc) return false;
    return TAKEOFF_PAGE.test(event.senderFrame ? event.senderFrame.url : event.sender.getURL());
  };
  const handle = (channel, fn) => ipcMain.handle(`jdtakeoff:${channel}`, async (event, ...args) => {
    if (!trusted(event)) throw new Error(`${channel}: untrusted sender`);
    return fn(...args);
  });
  const recentChanged = () => { if (typeof deps.onRecent === 'function') deps.onRecent(); };
  const recent = () => (readJson(recentFile, []) || []).filter((e) => e && typeof e.path === 'string');
  const addRecent = (p, extra) => { const l = writeJson(recentFile, addRecentEntry(readJson(recentFile, []), p, Date.now(), extra)); recentChanged(); return l; };
  const lastDir = () => {
    const d = readJson(prefsFile, {})?.lastDir;
    return typeof d === 'string' && fs.existsSync(d) ? d : app.getPath('documents');
  };

  handle('file:openSet', async () => {
    const r = await showOpen(deps.parent(), { title: 'Open Drawing Set', defaultPath: lastDir(), properties: ['openFile'], filters: [{ name: 'Drawing set or building model (*.pdf, *.dxf, *.dwg, *.ifc, *.rvt)', extensions: ['pdf', 'dxf', 'dwg', 'ifc', 'rvt'] }, { name: 'Drawing set (*.pdf)', extensions: ['pdf'] }, { name: 'AutoCAD drawing (*.dwg, *.dxf)', extensions: ['dwg', 'dxf'] }, { name: 'Building model (*.ifc, *.rvt)', extensions: ['ifc', 'rvt'] }] });
    if (r.canceled || !r.filePaths.length) return null;
    // (#89) a DWG: the page converts it next (readSet), with its busy line up while it is
    const picked = absPath(r.filePaths[0], 'openSet');
    const f = /\.dwg$/i.test(picked) ? { path: picked, name: path.basename(picked), convert: true } : await readSet(picked);
    {
      const prefs = readJson(prefsFile, {}) || {};
      prefs.lastDir = path.dirname(f.path);
      writeJson(prefsFile, prefs);
    }
    return f;
  });
  // (0.61.0: the page asks for LibreDWG's conversion when its own DWG reader could not read the drawing)
  handle('file:readSet', async (p, o) => { return readSet(p, o && o.via === 'libredwg' ? { via: 'libredwg' } : {}); });
  // (#89) DWG drawings: the converters on this PC, and getting the ODA File Converter (its installer downloaded from ODA's
  // free downloads and started: the person installs it and accepts ODA's license there; else ODA's page in the browser)
  handle('dwg:converters', () => { const c = dwg.converters(); return { oda: c.oda, libre: c.libre }; });
  handle('dwg:getOda', async () => {
    const download = async (url) => {
      const res = await (deps.fetch || globalThis.fetch)(url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const len = Number(res.headers.get('content-length') || 0);
      if (len > 600 * 1024 * 1024) throw new Error('the file is larger than expected');
      return Buffer.from(await res.arrayBuffer());
    };
    const r = await dwg.getOda({ download, open: (f) => shell.openPath(f), tmp: app.getPath('temp') });
    if (r.page) await shell.openExternal(dwg.ODA_PAGE_URL);
    return r;
  });
  // ── recovery copies of unsaved work (electron/recovery.cjs): written every 60 s and when another tab shows ──
  const recovery = new RecoveryStore(path.join(dir, 'recovery'), { ext: '.json', writeAtomic: (f, d) => writeAtomic(f, d) });
  const recMeta = (o) => ({ name: typeof o.name === 'string' ? o.name : '', path: typeof o.path === 'string' ? o.path : '', ...(o.extra && typeof o.extra === 'object' ? o.extra : {}) });
  handle('recovery:write', async (o = {}) => {
    if (!o || typeof o !== 'object') throw new TypeError('recovery:write: an object');
    const data = typeof o.data === 'string' ? o.data : (() => { throw new TypeError('recovery:write: data must be text'); })();
    return recovery.write(o.id, data, recMeta(o));
  });
  handle('recovery:list', async () => (await recovery.list()).map(({ file, ...r }) => r));
  handle('recovery:read', async (id) => {
    const r = await recovery.read(id);
    if (!r) return null;
    const { file, data, ...meta } = r;
    return { ...meta, text: data.toString('utf8') };
  });
  handle('recovery:clear', (id) => recovery.clear(id));

  handle('file:export', async ({ defaultName, data, filters, setPath } = {}) => {
    // in the drawing set's folder (else the last folder a set was opened from)
    let folder = lastDir();
    if (setPath) { try { const d = path.dirname(absPath(setPath, 'export')); if (fs.existsSync(d)) folder = d; } catch { /* the last folder */ } }
    const def = defaultName && path.isAbsolute(defaultName) ? defaultName : path.join(folder, safeName(path.basename(String(defaultName || 'takeoff.csv'))));
    const r = await showSave(deps.parent(), { defaultPath: def, filters: Array.isArray(filters) && filters.length ? filters : [{ name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePath) return null;
    if (!WRITE_TYPES.test(r.filePath)) throw new Error('AlmostTakeoff writes .json, .csv and .txt files');
    await writeAtomic(r.filePath, data);
    return r.filePath;
  });
  handle('file:write', async ({ path: p, data, overwrite } = {}) => {
    const file = absPath(p, 'write');
    if (!WRITE_TYPES.test(file)) throw new Error('AlmostTakeoff writes .json, .csv and .txt files');
    if (!overwrite && fs.existsSync(file)) throw new Error(`${path.basename(file)} already exists`);
    await writeAtomic(file, data);
    return { path: file, size: typeof data === 'string' ? Buffer.byteLength(data) : data.length };
  });
  handle('recent:get', () => recent().filter((e) => fs.existsSync(e.path)));
  handle('recent:add', (p, extra) => (typeof p === 'string' && path.isAbsolute(p) ? addRecent(p, extra && typeof extra === 'object' ? { sheets: Number(extra.sheets) || undefined } : {}) : recent()));
  handle('recent:clear', () => { const r = writeJson(recentFile, []); recentChanged(); return r; });
  handle('prefs:get', () => readJson(prefsFile, {}) || {});
  handle('prefs:set', (obj) => writeJson(prefsFile, obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {}));
  handle('review:key', (p, size, mtime) => reviewKey(absPath(p), Number(size) || 0, Number(mtime) || 0));
  handle('review:get', (key, setPath) => {
    if (!/^[0-9a-f]{20}$/.test(String(key))) return null;
    // (0.106.1) no review kept here: the one a set marked CUI before kept beside it is carried over
    return readJson(path.join(reviewDir, `${key}.json`), null) ?? carryOverReview(setPath, key, reviewDir);
  });
  // the new AlmostTakeoff's review file beside the set (written with file:write): its text, or null when there is none
  handle('review:beside', async (setPath) => {
    try { return await fsp.readFile(reviewBeside(setPath), 'utf8'); } catch (err) { if (err && err.code === 'ENOENT') return null; throw err; }
  });
  handle('review:set', (key, data) => {
    if (!/^[0-9a-f]{20}$/.test(String(key))) throw new TypeError('review: bad key');
    writeJson(path.join(reviewDir, `${key}.json`), data && typeof data === 'object' ? data : {});
    return true;
  });
  // what OCR read on a sheet (src/jdtakeoff/ui/ocrcache.js), by a key the page makes from the set's contents, the page
  // and what was read: the newest OCR_KEEP readings kept, the oldest going as new ones come
  const ocrDir = path.join(dir, 'ocr');
  const OCR_KEY = OCR_KEY_RE;
  // (0.83.0) named <set16>-<key>.json by the set's contents; <key>.json read as before
  handle('ocr:get', (key, set) => {
    if (!OCR_KEY.test(String(key))) return null;
    const s16 = set16Of(set);
    return (s16 ? readJson(path.join(ocrDir, ocrFileName(key, s16)), null) : null) ?? readJson(path.join(ocrDir, `${key}.json`), null);
  });
  handle('ocr:set', async (key, words, set) => {
    if (!OCR_KEY.test(String(key))) throw new TypeError('ocr: bad key');
    if (!Array.isArray(words)) throw new TypeError('ocr: words must be a list');
    await fsp.mkdir(ocrDir, { recursive: true });
    await writeAtomic(path.join(ocrDir, ocrFileName(key, set16Of(set))), JSON.stringify(words));
    await pruneOcr(ocrDir);
    return true;
  });
  // (round 7) OCR for the new AlmostTakeoff: the hub runs Tesseract (electron/ocr.cjs) on the pictures its reading asks for
  handle('ocr:available', () => {
    const t = typeof deps.ocrTesseract === 'function' ? deps.ocrTesseract() : null;
    return { ok: !!t };
  });
  handle('ocr:run', async (pictures) => {
    const t = typeof deps.ocrTesseract === 'function' ? deps.ocrTesseract() : null;
    if (!t) throw new Error('this copy of AlmostCAD has no Tesseract');
    return require('./ocr.cjs').readPictures(t, pictures);
  });
  handle('glyphs:get', () => readJson(glyphFile, {}) || {});
  handle('glyphs:add', (entries) => {
    const lib = readJson(glyphFile, {}) || {};
    for (const [k, v] of Object.entries(entries || {})) if (/^[0-9a-f]{8}$/.test(k) && typeof v === 'string' && v.length >= 1 && v.length <= 4) lib[k] = v;
    return writeJson(glyphFile, lib);
  });
  handle('glyphs:remove', (keys) => {
    // a character taught wrong is taken out again (the glyph then reads as unknown, to be taught once more)
    const lib = readJson(glyphFile, {}) || {};
    for (const k of Array.isArray(keys) ? keys : []) if (typeof k === 'string' && Object.hasOwn(lib, k)) delete lib[k];
    return writeJson(glyphFile, lib);
  });
  handle('fonts:list', () => listFonts());
  let fontNames = null; // scanned once a session (a font installed meanwhile is seen after a restart)
  handle('fonts:names', async () => (fontNames ||= await listFontNames()));
  handle('fonts:read', (p) => readFontFile(p));
  // the models offered are the LOADED ones when LM Studio can say (0.37.1): a request naming a model that is only
  // downloaded makes LM Studio load it with its own settings (262k of context), which a 3090 refused on a 27B
  handle('ai:models', async () => {
    const sv = aiServer();
    const loaded = await aiLoaded(sv.port, sv.host);
    const models = loaded ? loaded.filter((m) => m.type === 'llm').map((m) => ({ id: m.id })) : await aiModels(sv.port, sv.host);
    return { port: sv.port, host: sv.host, model: sv.model, models, loaded: !!loaded };
  });
  // Ask AI > Server…: the picture reader's server, written for every program (ai.json) when the suite's settings exist
  handle('ai:setServer', async (o) => {
    const host = String(o?.host || ''), port = Number(o?.port) || 1234;
    if (host && !isLanHost(host)) throw new Error(`${host} is not on this PC or its network`);
    if (typeof deps.aiSetJob === 'function') await deps.aiSetJob('worker', { host, port });
    const prefs = readJson(prefsFile, {}) || {};
    writeJson(prefsFile, { ...prefs, aiHost: host, aiPort: port });
    return true;
  });
  const asking = new Map(); // question id -> AbortController (Stop in the page)
  // The "Give up after" seconds are the suite's (ai.json idleSec, Preferences > Local AI). Before 0.100 this tab kept its own
  // hidden aiIdleSec in prefs.json: read once into the shared file (when that has none yet), then dropped from here.
  const idleSec = () => {
    const prefs = readJson(prefsFile, {}) || {};
    if ('aiIdleSec' in prefs) {
      try { if (typeof deps.aiAdoptIdle === 'function') deps.aiAdoptIdle(prefs.aiIdleSec); } catch { /* the shared file stays as it is */ }
      const { aiIdleSec, ...rest } = prefs;
      try { writeJson(prefsFile, rest); } catch { /* read again next time */ }
      if (typeof deps.aiConfig !== 'function') return idleSecOf(aiIdleSec);
    }
    const cfg = typeof deps.aiConfig === 'function' ? deps.aiConfig() : null;
    return idleSecOf(cfg && cfg.idleSec);
  };
  idleSec();
  // 0.100: the words come as they are written. Each piece goes to the page on 'jdtakeoff:ai-chunk' (at most one every 60 ms,
  // the last always), and the answer is still returned whole at the end. Nothing from LM Studio for the shared idle seconds
  // (60 at first) between pieces - and 180 s before the first, a picture takes a while to read - ends the question with what came so far.
  ipcMain.handle('jdtakeoff:ai:ask', async (event, o) => {
    if (!trusted(event)) throw new Error('ai:ask: untrusted sender');
    const id = typeof o?.id === 'string' ? o.id.slice(0, 80) : null;
    const ctl = new AbortController();
    if (id) asking.set(id, ctl);
    const { stream, ...rest } = o || {};
    const idle = idleSec();
    const opts = { ...rest, host: aiHost(), signal: ctl.signal };
    let last = 0, held = null;
    const send = (c) => { try { event.sender.send('jdtakeoff:ai-chunk', { id, text: String(c.text || '').slice(-8000), thinking: !!c.thinking }); } catch { /* the page closed */ } };
    if (stream) {
      Object.assign(opts, { stream: true, idleMs: idle * 1000, firstMs: Math.max(idle, FIRST_SEC_MIN) * 1000 });
      opts.onChunk = (c) => { const now = Date.now(); if (now - last >= 60) { last = now; held = null; send(c); } else held = c; };
    }
    try {
      const r = await aiAsk(aiPort(), opts);
      if (held) send(held);
      return r.ended === 'idle' ? { ...r, idleSec: r.idleMs / 1000 } : r;
    } finally { if (id) asking.delete(id); }
  });
  handle('ai:cancel', (id) => { const ctl = asking.get(String(id)); if (ctl) ctl.abort(); return !!ctl; });
  handle('takeoff:std', async () => {
    try {
      const s = typeof deps.takeoffStd === 'function' ? await deps.takeoffStd() : null;
      return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
    } catch {
      return {};
    }
  });
  handle('send:takeoff', async ({ setPath, name, json, sheetPdf, wait, newDesign, shopDrawing } = {}) => {
    // the takeoff goes beside the drawing set (TAKEOFF then finds its sheet next to it), else in Documents
    const set = absPath(setPath, 'send');
    const text = typeof json === 'string' ? json : JSON.stringify(json, null, 1);
    let file = path.join(path.dirname(set), `${safeName(name)}.takeoff.json`);
    let inDocuments = false;
    try { await writeAtomic(file, text); } catch {
      file = path.join(app.getPath('documents'), `${safeName(name)}.takeoff.json`);
      inDocuments = true;
      try { await writeAtomic(file, text); } catch (err) { throw new Error(`the takeoff could not be written beside the set or in Documents (${plainFsError(err)})`); }
    }
    // (#89) a DXF drawing's takeoff: the PDF its sheets were plotted as, beside the takeoff (its own name, "... (from
    // DXF).pdf": never a PDF of the drawing's that is already there)
    let sheet = null;
    if (sheetPdf && sheetPdf.bytes) {
      const base = String(sheetPdf.name || '').split(/[\\/]/).pop();
      if (!/ \(from DXF\)\.pdf$/i.test(base) || base !== path.basename(base)) throw new Error('send: the plotted sheet\'s name');
      const bytes = sheetPdf.bytes instanceof Uint8Array ? sheetPdf.bytes : new Uint8Array(sheetPdf.bytes);
      if (bytes.length > MAX_PDF_BYTES) throw new Error('send: the plotted sheet is too big');
      sheet = path.join(path.dirname(file), base);
      try { await writeAtomic(sheet, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)); } catch (err) { throw new Error(`the plotted sheet could not be written beside the takeoff (${plainFsError(err)})`); }
    }
    // (the step bar's send: AlmostCAD answers after its own question; newDesign: the 2nd sheet of a send opens in a design of its
    // own; shopDrawing: it makes the auto shop drawing from the takeoff, as one undo step)
    const opts = wait || newDesign || shopDrawing ? { wait: !!wait, newDesign: !!newDesign, shopDrawing: !!shopDrawing } : null;
    const r = await deps.sendTakeoff(file, opts);
    return { file, inDocuments, ...(sheet ? { sheet } : {}), ...r };
  });
  handle('send:jductcam', async ({ name, doc, setPath } = {}) => {
    if (!doc || typeof doc !== 'object') throw new TypeError('send: the job');
    const r = await deps.sendJductcam({ name: jductcamJobName(name), doc });
    if (r.ok) return r;
    // JDuctCAM is not on this PC (or did not answer): the job file goes beside the set, to import there later
    if (!setPath) throw new Error(r.error || 'AlmostCAM did not answer');
    const text = JSON.stringify(doc, null, 1);
    const base = `${safeName(name)}.jductcam.json`;
    let file = path.join(path.dirname(absPath(setPath, 'send')), base);
    try { await writeAtomic(file, text); return { ok: false, error: r.error, file }; } catch { /* Documents next */ }
    file = path.join(app.getPath('documents'), base);
    try { await writeAtomic(file, text); return { ok: false, error: r.error, file, inDocuments: true }; } catch (err) {
      return { ok: false, error: r.error, fileError: plainFsError(err) };
    }
  });
  handle('app:info', () => ({ version: deps.version, platform: process.platform, electron: process.versions.electron, userData: dir, isPackaged: app.isPackaged, host: 'AlmostCAD' }));
  handle('shell:showItem', (p) => { shell.showItemInFolder(absPath(p)); return true; });
  handle('win:setTitle', (t) => { deps.onTitle(String(t ?? '').slice(0, 300)); return true; });
  ipcMain.on('jdtakeoff:ready', (event) => { if (trusted(event)) deps.onReady(); });
  return { recent, addRecent, trusted };
}

/**
 * A job name JDuctCAM takes (its rule: letters, digits, space, - _ . ; 1-80; not starting with _ or ., not ending with
 * a dot or a space); `n` > 1 adds " n" (the name was taken).
 */
function jductcamJobName(text, n = 1) {
  let s = String(text || '').replace(/\.pdf\b/gi, '').replace(/[^A-Za-z0-9 _.-]+/g, ' ').replace(/\s+/g, ' ')
    .replace(/(\s-)+\s/g, ' - ').replace(/-{2,}/g, '-').trim();
  s = s.replace(/^[_.\s-]+/, '').replace(/[\s-]+$/, '').replace(/\.jdjob(\.json)?$/i, '');
  const tail = n > 1 ? ` ${n}` : '';
  s = s.slice(0, 80 - tail.length).replace(/[.\s]+$/, '');
  if (!s || /^(con|prn|aux|nul|clock\$|com\d|lpt\d)$/i.test(s.split('.')[0].trim())) s = `Takeoff ${s}`.trim();
  return `${s}${tail}`;
}

module.exports = {
  plainFsError,
  MAX_RECENT, TAKEOFF_PAGE, addRecentEntry, absPath, readSet, reviewKey, reviewBeside, carryOverReview, set16Of, ocrFileName, isOcrFile, writeAtomic, pruneOcr, OCR_KEEP, fontFolders, listFonts, readFontFile,
  sfntNames, listFontNames, localRequest, aiModels, aiAsk, aiPortOf, aiHostOf, isLanHost, pictureServer, safeName, jductcamJobName, readJson, writeJson, register,
};
