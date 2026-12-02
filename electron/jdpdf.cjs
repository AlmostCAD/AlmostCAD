'use strict';
/**
 * JD PDF inside the JDcad hub: the main-process side of its tab. JD PDF's page (dist/jdpdf/, built from the sibling
 * JDPDF repo) talks through window.jdpdfHost (electron/jdpdf-preload.cjs) on 'jdpdf:*' channels, so its file, prefs and
 * recent calls never mix with JDcad's. Settings and recent files are JD PDF's own (%APPDATA%\JD PDF\prefs.json and
 * recent.json), shared with the standalone JD PDF.exe.
 *
 * Pure helpers are exported for node:test; register() wires the IPC handlers (Electron only).
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { RecoveryStore } = require('./recovery.cjs');
const { listPdfsDeep } = require('./pdflist.cjs'); // AlmostPDF 0.7.0 Batch Process: a folder with its sub-folders (a copy of AlmostPDF's)
const gate = require('./pdffilegate.cjs'); // what kinds of file each call takes (a copy of AlmostPDF's electron/filegate.cjs)
const { FileGrants } = require('./filegrants.cjs'); // which files: picked, opened, dropped (0.112)

const MAX_RECENT = 15;
const MAX_PDF_BYTES = 2 * 1024 * 1024 * 1024;
// the classic page (dist/jdpdf/), or the new AlmostPDF preview's host page (dist/almostpdf-rs/host.html: its iframe has no bridge)
const PDF_PAGE = /^app:\/\/jdcad\/(?:jdpdf\/|almostpdf-rs\/host\.html(?:[?#]|$))/;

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

/** Recent list with `file` first (case-insensitive on Windows), malformed entries dropped, capped. */
function addRecentEntry(list, file, now = Date.now(), win = process.platform === 'win32') {
  const rest = (Array.isArray(list) ? list : []).filter((e) => e && typeof e.path === 'string' && e.path && !sameFile(e.path, file, win));
  return [{ path: file, name: path.basename(file), time: now }, ...rest].slice(0, MAX_RECENT);
}

/** An absolute path from the page, or a TypeError. */
function absPath(p, what = 'path') {
  if (typeof p !== 'string' || !p || p.includes('\0') || !path.isAbsolute(p)) throw new TypeError(`${what}: absolute path required`);
  return path.normalize(p);
}

/** {path, name, bytes} of a PDF (or image) the page asked for; refuses folders and files over 2 GB. */
async function readPdfFile(p) {
  const file = absPath(p, 'readFile');
  const st = await fsp.stat(file);
  if (!st.isFile()) throw new Error(`${file} is not a file`);
  if (st.size > MAX_PDF_BYTES) throw new Error('file is larger than 2 GB');
  const buf = await fsp.readFile(file);
  return { path: file, name: path.basename(file), bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
}

/** Writes bytes via a temp file + rename; when Windows refuses the rename (the PDF is open elsewhere) it writes in place. */
async function writeAtomic(p, data) {
  const tmp = `${p}.jdpdf-${process.pid}.tmp`;
  try {
    await fsp.writeFile(tmp, Buffer.from(data));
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

const toFilters = (filters) => (Array.isArray(filters) && filters.length ? filters : [{ name: 'All files', extensions: ['*'] }]);

/** The PDF files in a folder (not its sub-folders), by name: [{path, name, size}] (Combine Files > Add Folder). */
async function listPdfs(dir) {
  const folder = absPath(dir, 'listPdfs');
  const out = [];
  for (const e of await fsp.readdir(folder, { withFileTypes: true })) {
    if (!e.isFile() || path.extname(e.name).toLowerCase() !== '.pdf') continue;
    const full = path.join(folder, e.name);
    try {
      out.push({ path: full, name: e.name, size: (await fsp.stat(full)).size });
    } catch { /* gone meanwhile */ }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

/**
 * The kinds of file a link may open: drawings, models, office documents, pictures, archives. A program, a script or a
 * shortcut is never started from a link - a PDF from outside can carry a link to one. Same list as JD PDF's
 * electron/links.cjs and src/host.js (test/hub.test.mjs checks they match when the JDPDF repo sits beside this one).
 */
const LINK_FILE_TYPES = new Set([
  'pdf', 'dwg', 'dxf', 'dwf', 'dwfx', 'rvt', 'ifc', 'nwd', 'nwc', 'step', 'stp', 'iges', 'igs', 'stl', 'skp',
  'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'rtf', 'txt', 'odt', 'ods', 'msg', 'eml',
  'png', 'jpg', 'jpeg', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'heic', 'mp4', 'mov', 'zip',
]);

/**
 * What a link may open in the system's own program: web pages and mail, files on disk or the network. Returns
 * { kind: 'external', url } or { kind: 'path', path }; anything else is a TypeError.
 */
function linkTarget(url) {
  const u = String(url || '').trim();
  if (/^(https?|mailto):/i.test(u)) return { kind: 'external', url: u };
  if (/^file:/i.test(u)) {
    const x = new URL(u);
    const name = decodeURIComponent(x.pathname);
    if (x.host) return { kind: 'path', path: `\\\\${x.host}${name.replace(/\//g, '\\')}` };
    return { kind: 'path', path: /^\/[a-z]:/i.test(name) ? name.slice(1).replace(/\//g, '\\') : name };
  }
  if (/^[a-z]:[\\/]/i.test(u) || /^\\\\[^\\]/.test(u) || path.isAbsolute(u)) return { kind: 'path', path: u };
  throw new TypeError('only web, mail and file links open');
}

/**
 * Office documents (they can carry macros and links of their own): a link opens one only from this PC, never from a
 * network path (\\server\share, file://server/...) - opening it would hand the server this PC's sign-in and run what the
 * share holds (0.112).
 */
const OFFICE_TYPES = new Set(['doc', 'docx', 'docm', 'dot', 'dotx', 'dotm', 'xls', 'xlsx', 'xlsm', 'xlsb', 'xlt', 'xltx', 'xltm', 'csv',
  'ppt', 'pptx', 'pptm', 'pps', 'ppsx', 'pot', 'potx', 'rtf', 'odt', 'ods', 'odp', 'msg', 'eml']);
const isNetworkPath = (s) => /^(\\\\|\/\/)/.test(s);

/** Throws unless a link may open this path: a file of a safe kind, or a folder. Resolves 'file' or 'folder'. */
async function checkLinkPath(p, stat = fsp.stat) {
  const s = String(p || '');
  const name = path.win32.basename(s);
  if ((/^[a-z]:/i.test(s) ? s.slice(2) : s).includes(':')) throw new Error(`a link opens files and folders only (${name})`);
  const ext = path.extname(name).slice(1).toLowerCase();
  if (ext && OFFICE_TYPES.has(ext) && isNetworkPath(s)) throw new Error(`a link never opens an office document from the network (${name}): copy it to this PC and open it there`);
  if (ext && LINK_FILE_TYPES.has(ext)) return 'file';
  let st = null;
  try {
    st = await stat(s);
  } catch {
    /* not there */
  }
  if (st && st.isDirectory()) return 'folder';
  throw new Error(ext ? `a link never starts a program (${name})` : `a link opens files and folders only (${name || s})`);
}

/**
 * IPC for the JD PDF tab. deps: { ipcMain, app, dialog, shell, dir (JD PDF's settings folder), getWc() -> its
 * webContents or null, parent() -> BrowserWindow for dialogs, version, onTitle(text), onDirty(bool), onReady(),
 * onRecent?() (a recent file was added or cleared), showOpen?, showSave? (smoke / tests answer dialogs) }.
 */
// ───────────────────────────── installed fonts (Edit PDF's text tools, AlmostPDF 0.6.0) ─────────────────────────────
// The page may ask two things: the list of the system's font files and the bytes of ONE file from that list. The same code is
// JDPDF's electron/fonts.cjs (its standalone window); test/jdpdf-fonts.test.mjs reads both back.
const FONT_EXT = new Set(['.ttf', '.otf', '.ttc', '.otc']);
const MAX_FONT_BYTES = 80 * 1024 * 1024;

function fontDirs(env = process.env, platform = process.platform) {
  if (env.JDPDF_FONT_DIRS) return String(env.JDPDF_FONT_DIRS).split(path.delimiter).filter(Boolean);
  if (platform === 'win32') {
    const win = env.WINDIR || env.SystemRoot || 'C:\\Windows';
    return [path.join(win, 'Fonts'), env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts') : null].filter(Boolean);
  }
  if (platform === 'darwin') return ['/System/Library/Fonts', '/Library/Fonts', env.HOME ? path.join(env.HOME, 'Library', 'Fonts') : null].filter(Boolean);
  return ['/usr/share/fonts', env.HOME ? path.join(env.HOME, '.fonts') : null].filter(Boolean);
}

const u16 = (b, o) => (b[o] << 8) | b[o + 1];
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

function readAt(fd, pos, len, size) {
  if (pos < 0 || pos >= size) return Buffer.alloc(0);
  const buf = Buffer.alloc(Math.min(len, size - pos));
  const n = fs.readSync(fd, buf, 0, buf.length, pos);
  return buf.subarray(0, n);
}

/** The fonts in one file: [{ index, family, style, psName, bold, italic, weight }] (name, OS/2 and head tables only). */
function fontsInFile(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const head12 = readAt(fd, 0, 16, size);
    if (head12.length < 12) return [];
    const isTtc = head12.toString('latin1', 0, 4) === 'ttcf';
    const count = isTtc ? Math.min(u32(head12, 8), 64) : 1;
    const offsets = [];
    if (isTtc) { const t = readAt(fd, 12, 4 * count, size); for (let i = 0; i < count; i++) offsets.push(u32(t, 4 * i)); } else offsets.push(0);
    const out = [];
    offsets.forEach((base, index) => {
      const dir = readAt(fd, base, 12, size);
      const sf = dir.length >= 12 ? u32(dir, 0) : 0;
      if (!(sf === 0x00010000 || dir.toString('latin1', 0, 4) === 'OTTO' || dir.toString('latin1', 0, 4) === 'true')) return;
      const n = u16(dir, 4);
      const recs = readAt(fd, base + 12, 16 * n, size);
      const T = {};
      for (let i = 0; i < n; i++) T[recs.toString('latin1', 16 * i, 16 * i + 4)] = { off: u32(recs, 16 * i + 8), len: u32(recs, 16 * i + 12) };
      if (!T.name || !T.head) return;
      const nm = readAt(fd, T.name.off, Math.min(T.name.len, 1 << 20), size);
      const names = new Map();
      const cnt = u16(nm, 2), so = u16(nm, 4);
      const best = new Map();
      for (let i = 0; i < cnt; i++) {
        const r = 6 + 12 * i;
        if (r + 12 > nm.length) break;
        const p = u16(nm, r), e = u16(nm, r + 2), lang = u16(nm, r + 4), id = u16(nm, r + 6), len = u16(nm, r + 8), off = u16(nm, r + 10);
        const rank = p === 3 && (e === 1 || e === 10) ? 3 : p === 0 ? 2 : p === 1 ? 1 : 0;
        if (!rank) continue;
        const score = rank * 10 + (p === 3 && lang === 0x409 ? 5 : 0);
        if (best.has(id) && best.get(id) >= score) continue;
        best.set(id, score);
        const raw = nm.subarray(so + off, so + off + len);
        let s = '';
        if (p === 1) s = raw.toString('latin1'); else for (let k = 0; k + 1 < raw.length; k += 2) s += String.fromCharCode(u16(raw, k));
        names.set(id, s);
      }
      const os2 = T['OS/2'] ? readAt(fd, T['OS/2'].off, 64, size) : null;
      const hd = readAt(fd, T.head.off, 48, size);
      const weight = os2 && os2.length >= 6 ? u16(os2, 4) : 400;
      const sel = os2 && os2.length >= 64 ? u16(os2, 62) : 0;
      const mac = hd.length >= 46 ? u16(hd, 44) : 0;
      const style = names.get(17) || names.get(2) || 'Regular';
      out.push({
        index, family: names.get(16) || names.get(1) || '', style, psName: names.get(6) || '',
        bold: weight >= 600 || !!(sel & 0x20) || !!(mac & 1) || /bold|black|heavy/i.test(style),
        italic: !!(sel & 0x01) || !!(mac & 2) || /italic|oblique/i.test(style), weight,
      });
    });
    return out.filter((f) => f.family);
  } finally {
    fs.closeSync(fd);
  }
}

/** Every font in the folders: [{ family, style, bold, italic, weight, psName, path, index }], by family then weight. */
function listFonts(dirs = fontDirs()) {
  const out = [];
  for (const dir of dirs) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (!FONT_EXT.has(path.extname(name).toLowerCase())) continue;
      const file = path.join(dir, name);
      try {
        for (const f of fontsInFile(file)) out.push({ ...f, path: file });
      } catch { /* a font that cannot be read is left out */ }
    }
  }
  out.sort((a, b) => a.family.localeCompare(b.family) || a.weight - b.weight || a.style.localeCompare(b.style));
  return out;
}

const sameFontFile = (a, b, win = process.platform === 'win32') => (win ? a.toLowerCase() === b.toLowerCase() : a === b);

/** The bytes of one file of the list (a path the list holds: nothing else is read). */
function readListedFont(list, p) {
  if (typeof p !== 'string' || !p || p.includes('\0')) throw new TypeError('fonts:read: a listed font path is required');
  const file = path.normalize(p);
  if (!list.some((f) => sameFontFile(f.path, file))) throw new Error('fonts:read: that file is not in the font list');
  const st = fs.statSync(file);
  if (!st.isFile() || st.size > MAX_FONT_BYTES) throw new Error('fonts:read: that font file is too large');
  const buf = fs.readFileSync(file);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** The two IPC handlers, sharing one cached listing. */
function makeFontHandlers(dirs = fontDirs) {
  let cache = null;
  const get = (fresh) => (cache && !fresh ? cache : (cache = listFonts(typeof dirs === 'function' ? dirs() : dirs)));
  return { list: async (opts) => get(!!(opts && opts.refresh)), read: async (p) => readListedFont(get(false), p) };
}


function register(deps) {
  const { ipcMain, app, shell, dir } = deps;
  const prefsFile = path.join(dir, 'prefs.json');
  const recentFile = path.join(dir, 'recent.json');
  const showOpen = deps.showOpen || ((win, o) => deps.dialog.showOpenDialog(win, o));
  const showSave = deps.showSave || ((win, o) => deps.dialog.showSaveDialog(win, o));
  const trusted = (event) => {
    const wc = deps.getWc();
    if (!wc || event.sender !== wc) return false;
    return PDF_PAGE.test(event.senderFrame ? event.senderFrame.url : event.sender.getURL());
  };
  const handle = (channel, fn) => ipcMain.handle(`jdpdf:${channel}`, async (event, ...args) => {
    if (!trusted(event)) throw new Error(`${channel}: untrusted sender`);
    return fn(...args);
  });
  const recentChanged = () => { if (typeof deps.onRecent === 'function') deps.onRecent(); };
  // (0.112) the one path gate of file:read / file:write / the folder lists: only what the person picked, opened or dropped
  // (filegrants.cjs), of the kinds each call takes (pdffilegate.cjs); never in AlmostPDF's own settings folder
  const grants = deps.grants || new FileGrants({ file: path.join(dir, 'hub-file-grants.json'), never: [dir] });
  const notGranted = (p, how) => new Error(`${path.win32.basename(path.posix.basename(String(p)))}: AlmostPDF ${how} only files you opened, picked or dropped (File > Open, or Folder… for a folder)`);
  const readable = (p) => {
    const n = gate.checkRead(p);
    if (grants.mayRead(n)) return n;
    if (/\.pdf$/i.test(n)) {
      // a PDF in the folder of one the person opened (a link from one sheet of a set to another)
      if (grants.besideOpened(n)) return n;
      // (0.112) a PDF anywhere that a link the person just clicked points at (the page's "Open" on the link's question,
      // a real click or Enter in the tab, seen by main): that one file may be read - never written, nothing beside it
      if (deps.takeGesture?.()) { grants.grantRead(n); return n; }
    }
    throw notGranted(n, 'reads');
  };
  const listable = (p) => {
    const n = absPath(p, 'listPdfs');
    if (!grants.mayList(n)) throw notGranted(n, 'lists the PDFs of');
    return n;
  };
  const addRecent = (p) => {
    const list = writeJson(recentFile, addRecentEntry(readJson(recentFile, []), p));
    recentChanged();
    return list;
  };
  /** The recent files (read from AlmostPDF's own list): the page may open each of them. */
  const recentList = () => {
    const list = (readJson(recentFile, []) || []).filter((e) => e && typeof e.path === 'string');
    for (const e of list) if (path.isAbsolute(e.path)) grants.grantFile(e.path);
    return list;
  };

  handle('file:import', async ({ filters, multi } = {}) => {
    const r = await showOpen(deps.parent(), { properties: multi ? ['openFile', 'multiSelections'] : ['openFile'], filters: toFilters(filters) });
    if (r.canceled || !r.filePaths.length) return null;
    for (const f of r.filePaths) grants.grantFile(f, { keep: true }); // the person picked them
    const files = await Promise.all(r.filePaths.map(readPdfFile));
    return multi ? files : files[0];
  });
  handle('file:read', (p) => readPdfFile(readable(p)));
  // ── recovery copies of unsaved work (electron/recovery.cjs): written every 60 s and when another tab shows ──
  const recovery = new RecoveryStore(path.join(dir, 'recovery'), { ext: '.pdf', writeAtomic: (f, d) => writeAtomic(f, d) });
  const recMeta = (o) => ({ name: typeof o.name === 'string' ? o.name : '', path: typeof o.path === 'string' ? o.path : '', ...(o.extra && typeof o.extra === 'object' ? o.extra : {}) });
  handle('recovery:write', async (o = {}) => {
    if (!o || typeof o !== 'object') throw new TypeError('recovery:write: an object');
    const data = o.data instanceof Uint8Array ? Buffer.from(o.data.buffer, o.data.byteOffset, o.data.byteLength) : (() => { throw new TypeError('recovery:write: data must be the PDF bytes'); })();
    return recovery.write(o.id, data, recMeta(o));
  });
  handle('recovery:list', async () => (await recovery.list()).map(({ file, ...r }) => {
    // "Open the last saved file" of a recovered copy: the file it was saved to (a PDF) may be opened
    if (typeof r.path === 'string' && r.path && path.isAbsolute(r.path) && /\.pdf$/i.test(r.path)) grants.grantFile(r.path);
    return r;
  }));
  handle('recovery:read', async (id) => {
    const r = await recovery.read(id);
    if (!r) return null;
    const { file, data, ...meta } = r;
    return { ...meta, bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
  });
  handle('recovery:clear', async (id) => {
    return recovery.clear(id);
  });

  // pickOnly (the new AlmostPDF preview's host page, src/almostpdf-rs/host.js): the dialog alone -> the path picked or null; the bytes
  // are written by the page's own file:write once the program has made them (the picked path is granted as Save As does)
  handle('file:export', async ({ defaultName, data, filters, pickOnly } = {}) => {
    const prefs = readJson(prefsFile, {});
    const last = prefs && prefs.jdpdf && prefs.jdpdf.lastDir;
    const dirPath = typeof last === 'string' && fs.existsSync(last) ? last : app.getPath('documents');
    const defaultPath = defaultName && path.isAbsolute(defaultName) ? defaultName : path.join(dirPath, path.basename(String(defaultName || 'document.pdf')));
    const r = await showSave(deps.parent(), { defaultPath, filters: toFilters(filters) });
    if (r.canceled || !r.filePath) return null;
    if (pickOnly === true) { gate.checkWrite(absPath(r.filePath, 'exportFile')); grants.grantFile(r.filePath, { keep: true }); return r.filePath; }
    await writeAtomic(r.filePath, toBytes(data, 'exportFile'));
    grants.grantFile(r.filePath, { keep: true }); // Save As: the person picked it (later saves go there)
    return r.filePath;
  });
  handle('file:write', async ({ path: p, data, overwrite } = {}) => {
    const file = gate.checkWrite(absPath(p, 'writeFile'));
    const bytes = toBytes(data, 'writeFile');
    if (!grants.mayWrite(file)) throw notGranted(file, 'writes');
    if (!overwrite && fs.existsSync(file)) throw new Error(`${path.basename(file)} already exists`);
    await writeAtomic(file, bytes);
    grants.grantFile(file); // what it wrote it may open again (a split part, a batch copy)
    return { path: file, size: bytes.byteLength };
  });
  handle('prefs:get', () => readJson(prefsFile, {}));
  handle('prefs:set', (obj) => writeJson(prefsFile, obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {}));
  handle('recent:get', () => recentList().filter((e) => fs.existsSync(e.path)));
  // only a file it may open goes on the list (the page cannot make itself a grant through Open Recent)
  handle('recent:add', (p) => (typeof p === 'string' && path.isAbsolute(p) && grants.mayRead(p) ? addRecent(p) : readJson(recentFile, [])));
  handle('recent:clear', () => { const r = writeJson(recentFile, []); recentChanged(); return r; });
  handle('app:info', () => ({ version: deps.version, platform: process.platform, electron: process.versions.electron, userData: dir, isPackaged: app.isPackaged, host: 'AlmostCAD' }));
  handle('shell:showItem', (p) => { shell.showItemInFolder(absPath(p)); return true; });
  handle('file:pickFolder', async ({ title, defaultPath } = {}) => {
    const start = typeof defaultPath === 'string' && defaultPath && path.isAbsolute(defaultPath) && fs.existsSync(defaultPath) ? defaultPath : undefined;
    const r = await showOpen(deps.parent(), { title: typeof title === 'string' ? title : 'Choose a folder', properties: ['openDirectory', 'createDirectory'], defaultPath: start });
    if (r.canceled || !r.filePaths.length) return null;
    grants.grantFolder(r.filePaths[0], { keep: true }); // the person picked it: its files may be read and written
    return r.filePaths[0];
  });
  handle('file:listPdfs', (dirPath) => listPdfs(listable(dirPath)));
  handle('file:listPdfsDeep', (dirPath) => listPdfsDeep(listable(dirPath)));
  handle('shell:openUrl', async (url) => {
    const t = linkTarget(url);
    if (t.kind === 'external') await shell.openExternal(t.url);
    else {
      await checkLinkPath(t.path); // programs never start from a link
      const err = await shell.openPath(t.path);
      if (err) throw new Error(err);
    }
    return true;
  });
  // AlmostPDF 0.7.0: Attachments > Open writes the attached file to a temporary folder and opens it in its own program,
  // only a kind a link may open too (LINK_FILE_TYPES: never a program, a script or a shortcut)
  handle('file:openTemp', async ({ name, data } = {}) => {
    if (typeof name !== 'string' || !(data instanceof Uint8Array)) throw new TypeError('file:openTemp: { name, data }');
    const { base, ext, refused } = gate.tempName(name);
    if (!LINK_FILE_TYPES.has(ext)) throw new Error(`${base} can be a program: save it and open it yourself`);
    // (0.112) the old office kinds hold macros: never opened from a PDF; the rest carry the internet's mark (Protected View)
    if (refused) throw new Error(`${base} can hold macros: save it and open it yourself`);
    const tmp = await fsp.mkdtemp(path.join(app.getPath('temp'), 'AlmostPDF-'));
    const file = path.join(tmp, base);
    await fsp.writeFile(file, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    await (deps.markFromInternet || gate.markFromInternet)(file);
    const err = await shell.openPath(file);
    if (err) throw new Error(err);
    return { path: file };
  });
  const fontHandlers = makeFontHandlers();
  handle('fonts:list', (opts) => fontHandlers.list(opts));
  handle('fonts:read', (p) => fontHandlers.read(p));
  handle('win:setTitle', (t) => { deps.onTitle(String(t ?? '').slice(0, 300)); return true; });
  handle('win:setDirty', (d) => { deps.onDirty(!!d); return true; });
  ipcMain.on('jdpdf:ready', (event) => { if (trusted(event)) deps.onReady(); });
  // a file dropped on the page: the preload's pathForFile found its path from the real File (webUtils), and says so here
  // (synchronously, before the page asks to read it); a page cannot name a path through this - only a File that was dropped
  ipcMain.on('jdpdf:dropped', (event, p) => {
    event.returnValue = trusted(event) && typeof p === 'string' && path.isAbsolute(p) ? !!grants.grantFile(p) : false;
  });
  return {
    recent: () => recentList(), addRecent, trusted, grants,
    /** A file main hands the page (a start-up argument, a second launch, Home's rows, an AI app's open): it may open it. */
    grantFile: (p) => grants.grantFile(p),
    /** A file an AI app names for a write (export): the page may write it, of the kinds file:write takes. */
    grantWrite: (p) => grants.grantFile(gate.checkWrite(absPath(p, 'writeFile'))),
  };
}

/** The bytes a write was given (a Uint8Array from the page), or a TypeError. */
function toBytes(data, what) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  throw new TypeError(`${what}: data must be bytes`);
}

module.exports = { OFFICE_TYPES, toBytes, fontDirs, fontsInFile, listFonts, readListedFont, makeFontHandlers, MAX_RECENT, addRecentEntry, absPath, readPdfFile, writeAtomic, readJson, writeJson, listPdfs, LINK_FILE_TYPES, linkTarget, checkLinkPath, register, PDF_PAGE };
