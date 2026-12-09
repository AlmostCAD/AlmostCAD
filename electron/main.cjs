'use strict';
/**
 * JDCAD desktop shell: Electron main process (CommonJS, because the project is "type": "module").
 *
 *   app://jdcad/*      privileged custom protocol serving dist/ (correct wasm/js MIME types, traversal-safe)
 *   window             remembers bounds + maximized; native "Save changes?" flow that asks the renderer if it is dirty
 *   ipcMain.handle     file:* recent:* prefs:* autosave:* app:info shell:* win:* print:* jductcam:* automation:* cad:*   (wrapped by preload.cjs)
 *                      file:pickFolder / file:exists serve the fab package (a job folder, never over an older one)
 *                      cad:* the Downloads folder for Insert McMaster-Carr Part (electron/downloads.cjs; JDCAD_DOWNLOADS_DIR
 *                      names another folder): JDCAD reads what the user downloaded in his own browser, never the web site
 *                      appearances:* My Appearances, Documents\JDcad\My Appearances (electron/myappearances.cjs;
 *                      JDCAD_DOCUMENTS_DIR names another Documents folder); a deleted one goes to the Recycle Bin
 *                      environments:* My Environments, Documents\JDcad\My Environments (electron/myenvironments.cjs): the
 *                      .hdr / .exr panoramas RENDER's Scene Settings attaches; a deleted one goes to the Recycle Bin
 *   main -> renderer   'open-file' (path), 'host:request-dirty-state', 'host:request-save', 'automation:call' (id, {method, params}),
 *                      'cad:download' ({path, name, size, mtime}) while the Downloads folder is watched
 *   AI control         electron/automation.cjs: a token-guarded loopback endpoint for the MCP bridge (Claude Desktop runs
 *                      JDCAD.exe with ELECTRON_RUN_AS_NODE=1 on <userData>/mcp/jdcad-mcp.cjs); calls go to the renderer
 *   renderer -> main   'renderer:ready', 'host:reply'
 *
 * Pure helpers sit at the top and are exported when this file is require()d outside Electron (node:test).
 * Smoke mode (JDCAD_SMOKE=1, unpackaged builds only) auto-answers dialogs and runs a self-test, see runSmoke().
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const fsp = fs.promises;
const { Readable } = require('node:stream');

const APP_HOST = 'jdcad';
const APP_USER_MODEL_ID = 'com.jdfab.almostcad'; // = tools/build-installer.mjs's appId (a test checks they match)
const APP_PREFIX = `app://${APP_HOST}/`;
const DESIGN_EXT = '.ac3d'; // what a new design saves as
const OLD_DESIGN_EXT = '.jdcad'; // JDcad's designs: still opened, and saved back to where they came from
const OPEN_EXTENSIONS = new Set([DESIGN_EXT, OLD_DESIGN_EXT]); // file types the OS may hand us on the command line
const MAX_RECENT = 12;
const MAX_READ_BYTES = 512 * 1024 * 1024;
const MAX_PREFS_BYTES = 1024 * 1024;
const MICRONS_PER_INCH = 25400;
const AUTOSAVE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
/** The shop's own table files in the settings folder (userData): a call names one of these and nothing else (src/io/host.js SHOP_TABLE_FILES). */
const SHOP_TABLE_FILES = ['hanger-tables.json'];
function shopTablePath(userData, name) {
  if (!SHOP_TABLE_FILES.includes(name)) throw new Error(`no shop table named ${name}`);
  return path.join(userData, name);
}
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i; // reserved on Windows even with an extension
const DIRTY_REPLY_TIMEOUT_MS = 2000;
// AlmostPDF's and AlmostVector's pages: the new programs answer in the frames they draw, and a busy one (or a slow machine) draws
// one or two a second: their answer took 2 s in a test run. Long enough for that; a page that is truly hung is still caught.
const PROGRAM_DIRTY_REPLY_MS = 10000;
const NAMED_PAGE_SIZES = new Set(['Letter', 'Legal', 'Tabloid', 'A3', 'A4']);
const DESIGN_FILTER = { name: 'AlmostCAD Design (*.ac3d)', extensions: ['ac3d'] }; // Save As
const OPEN_FILTER = { name: 'AlmostCAD Design (*.ac3d;*.jdcad)', extensions: ['ac3d', 'jdcad'] }; // Open
const ALL_FILTER = { name: 'All files', extensions: ['*'] };

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.ac3d': 'application/json; charset=utf-8', '.jdcad': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.dxf': 'text/plain; charset=utf-8', '.step': 'text/plain; charset=utf-8', '.stp': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8', '.wgsl': 'text/plain; charset=utf-8', '.vert': 'text/plain; charset=utf-8', '.frag': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.pdf': 'application/pdf',
};

// ───────────────────────────── pure helpers ─────────────────────────────

/** MIME type for a file name (octet-stream when unknown). */
function mimeFor(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

/** Map an app://jdcad/... URL to a file inside `root`; null when the URL is foreign or tries to leave the root. */
function resolveAppPath(root, requestUrl) {
  let u;
  try { u = new URL(requestUrl); } catch { return null; }
  if (u.protocol !== 'app:' || u.hostname !== APP_HOST) return null;
  let rel;
  try { rel = decodeURIComponent(u.pathname); } catch { return null; }
  if (rel.includes('\0') || rel.includes('\\')) return null;
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const base = path.resolve(root);
  const full = path.resolve(base, '.' + (rel.startsWith('/') ? rel : '/' + rel));
  return full.startsWith(base + path.sep) ? full : null;
}

/** Files to open from a command line: skips the executable and flags, keeps known extensions, resolves against cwd. */
function pickOpenPaths(argv, cwd = process.cwd()) {
  const out = [];
  for (const a of (argv || []).slice(1)) {
    if (typeof a !== 'string' || !a || a.startsWith('-')) continue;
    if (OPEN_EXTENSIONS.has(path.extname(a).toLowerCase())) out.push(path.resolve(cwd, a));
  }
  return out;
}

/** An autosave file name -> its id when it is one (<id>.ac3d, or <id>.jdcad written by JDcad), else ''. */
function autosaveIdOf(name) {
  const n = String(name || '');
  const ext = [DESIGN_EXT, OLD_DESIGN_EXT].find((e) => n.toLowerCase().endsWith(e));
  const id = ext ? n.slice(0, -ext.length) : '';
  return AUTOSAVE_ID.test(id) ? id : '';
}

/** Recent list with `file` moved to the front (case-insensitive on Windows), capped at MAX_RECENT. */
function addRecentEntry(list, file, now = Date.now(), caseInsensitive = process.platform === 'win32') {
  const key = (p) => (caseInsensitive ? p.toLowerCase() : p);
  const rest = cleanRecent(list).filter((e) => key(e.path) !== key(file));
  return [{ path: file, name: path.basename(file), time: now }, ...rest].slice(0, MAX_RECENT);
}

/** Drops malformed entries from a stored recent list. */
function cleanRecent(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((e) => e && typeof e.path === 'string' && e.path)
    .map((e) => ({ path: e.path, name: typeof e.name === 'string' ? e.name : path.basename(e.path), time: Number(e.time) || 0 }))
    .slice(0, MAX_RECENT);
}

/**
 * Sheet for printToPDF. A named size is portrait and `landscape` rotates it; {width,height} in microns is taken
 * literally and swapped only when `landscape` needs it wider than tall. Custom sizes always go to Chromium with
 * landscape:false, so the result does not depend on how Chromium combines orientation with a custom paper size.
 */
function resolvePageSize(ps, landscape) {
  if (ps == null) ps = 'Letter';
  if (typeof ps === 'string') {
    if (!NAMED_PAGE_SIZES.has(ps)) throw new TypeError(`Unknown pageSize "${ps}" (use ${[...NAMED_PAGE_SIZES].join(', ')} or {width,height} in microns)`);
    return { pageSize: ps, landscape: !!landscape };
  }
  let w = Number(ps.width) / MICRONS_PER_INCH;
  let h = Number(ps.height) / MICRONS_PER_INCH;
  if (!(w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h))) throw new TypeError('pageSize {width,height} must be positive microns');
  if (landscape && w < h) [w, h] = [h, w];
  return { pageSize: { width: w, height: h }, landscape: false };
}

/** Dialog filters from the renderer: [{name, extensions:['dxf']}], '.'/'*.' prefixes tolerated; `fallback` when empty. */
function cleanFilters(filters, fallback) {
  if (!Array.isArray(filters)) return fallback;
  const out = [];
  for (const f of filters) {
    if (!f || typeof f.name !== 'string' || !Array.isArray(f.extensions)) continue;
    const extensions = f.extensions.map((e) => String(e).replace(/^\*?\./, '')).filter(Boolean);
    out.push({ name: f.name, extensions: extensions.length ? extensions : ['*'] });
  }
  return out.length ? out : fallback;
}

/** Default file name for a save dialog: a bare name, or an absolute path (kept so the dialog opens in that folder). */
function safeDefaultName(name, fallback) {
  const s = typeof name === 'string' && name.trim() ? name.trim() : fallback;
  return path.isAbsolute(s) ? path.normalize(s) : path.basename(s);
}

/** Validates a renderer-supplied absolute file path. */
function assertAbsPath(p, what = 'path') {
  if (typeof p !== 'string' || !p || p.includes('\0') || !path.isAbsolute(p)) throw new TypeError(`${what} must be an absolute path`);
  return path.normalize(p);
}

function assertString(s, what) {
  if (typeof s !== 'string') throw new TypeError(`${what} must be a string`);
  return s;
}

/** Autosave ids become file names, so they are restricted to a safe charset (and no Windows device names such as "con"). */
function assertAutosaveId(id) {
  if (typeof id !== 'string' || !AUTOSAVE_ID.test(id) || WINDOWS_DEVICE_NAME.test(id)) throw new TypeError('autosave id must match [A-Za-z0-9][A-Za-z0-9._-]{0,79}');
  return id;
}

/** Only https:// links may be handed to the OS shell. */
function parseHttpsUrl(url) {
  let u;
  try { u = new URL(String(url)); } catch { throw new TypeError('openExternal: invalid URL'); }
  if (u.protocol !== 'https:') throw new TypeError('openExternal: only https:// links are allowed');
  return u;
}

const stripBOM = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

/** Argument objects from the renderer may be missing or null: always destructure from a real object. */
const obj = (v) => (v && typeof v === 'object' ? v : {});

/** string | ArrayBuffer | typed array -> string | Buffer for fs. */
function toWritable(data) {
  if (typeof data === 'string') return data;
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (Object.prototype.toString.call(data) === '[object ArrayBuffer]') return Buffer.from(data);
  throw new TypeError('data must be a string, ArrayBuffer or typed array');
}

/** Buffer -> plain Uint8Array over an exactly-sized ArrayBuffer (what the renderer receives over IPC). */
function toU8(buf) {
  if (buf.byteOffset === 0 && buf.byteLength === buf.buffer.byteLength) return new Uint8Array(buf.buffer);
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** rename() that retries EPERM/EBUSY/EACCES: OneDrive, antivirus and indexers hold files open for a moment on Windows. */
async function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fsp.rename(from, to);
    } catch (err) {
      if (attempt >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await sleep(25 * 2 ** attempt);
    }
  }
}

let tmpCounter = 0;
/** Crash-safe write: temp file next to the target, fsync, rename over it. Accepts string / Buffer / typed array. */
async function writeFileAtomic(file, data) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${(tmpCounter++).toString(36)}.tmp`);
  let fh;
  try {
    fh = await fsp.open(tmp, 'w');
    await fh.writeFile(data);
    await fh.sync();
    await fh.close();
    fh = null;
    await renameWithRetry(tmp, file);
  } catch (err) {
    if (fh) await fh.close().catch(() => {});
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw writeError(err, file);
  }
}

const WRITE_WORDS = {
  EISDIR: 'it is a folder', ENOTDIR: 'a part of its path is a file, not a folder', EEXIST: 'a part of its path is a file, not a folder',
  ENAMETOOLONG: 'the path is too long for Windows', ENOENT: 'its folder does not exist', EACCES: 'AlmostCAD may not write there',
  EPERM: 'AlmostCAD may not write there, or the file is open in another program', EBUSY: 'the file is open in another program',
  ETXTBSY: 'the file is open in another program', ENOSPC: 'the disk is full', EROFS: 'the disk cannot be written to',
  EINVAL: 'Windows does not accept that name', EIO: 'the disk could not be written to (a disk or network error)',
  EMFILE: 'too many files are open: try again', ENFILE: 'too many files are open: try again', ELOOP: 'its path loops back on itself',
};
/**
 * A write that failed, in words with the file it was for (never the hidden temporary file's name, never Node's text);
 * its code kept.
 */
function writeError(err, file) {
  const code = err?.code;
  if (!code) return err;
  return Object.assign(new Error(`${file} could not be written: ${WRITE_WORDS[code] || `the system refused it (${code})`}`), { code });
}

/** Reads a file whole, refusing directories and anything over MAX_READ_BYTES. */
async function readLimited(file) {
  const st = await fsp.stat(file);
  if (!st.isFile()) throw Object.assign(new Error(`EISDIR: not a file: ${file}`), { code: 'EISDIR' });
  if (st.size > MAX_READ_BYTES) throw Object.assign(new Error(`EFBIG: file too large (${st.size} bytes): ${file}`), { code: 'EFBIG' });
  return fsp.readFile(file);
}

/** A small JSON document in userData: cached in memory, read-modify-write serialised, written atomically. */
class JsonFile {
  constructor(file, fallback) {
    this.file = file;
    this.fallback = fallback;
    this.cache = undefined;
    this.queue = Promise.resolve();
  }

  async get() {
    if (this.cache === undefined) {
      try {
        this.cache = JSON.parse(stripBOM(await fsp.readFile(this.file, 'utf8')));
      } catch {
        this.cache = structuredClone(this.fallback); // missing or corrupt: start over
      }
    }
    return structuredClone(this.cache);
  }

  /** update(fn): fn(current) -> next value; persisted before the promise resolves. A failed write rejects but does not wedge the queue. */
  update(fn) {
    const run = async () => {
      const next = await fn(await this.get());
      await fsp.mkdir(path.dirname(this.file), { recursive: true });
      await writeFileAtomic(this.file, JSON.stringify(next, null, 2));
      this.cache = next;
      return structuredClone(next);
    };
    const p = this.queue.then(run);
    this.queue = p.catch(() => {});
    return p;
  }
}

if (!process.versions.electron) {
  // required from node:test: expose the pure helpers and stop (nothing below may run without Electron)
  module.exports = {
    mimeFor, resolveAppPath, pickOpenPaths, addRecentEntry, cleanRecent, resolvePageSize, cleanFilters, safeDefaultName,
    assertAbsPath, assertAutosaveId, parseHttpsUrl, toWritable, toU8, writeFileAtomic, readLimited, JsonFile, AUTOSAVE_ID,
    autosaveIdOf, shopTablePath, SHOP_TABLE_FILES, OPEN_EXTENSIONS, DESIGN_FILTER, OPEN_FILTER, APP_USER_MODEL_ID,
  };
  return;
}

const { app, BrowserWindow, WebContentsView, Menu, dialog, ipcMain, clipboard, ClipboardItem, nativeTheme, protocol, shell, screen, session } = require('electron');
const jductcam = require('./jductcam.cjs');
const automation = require('./automation.cjs');
const downloads = require('./downloads.cjs');
const myAppearances = require('./myappearances.cjs');
const myEnvironments = require('./myenvironments.cjs');
const hub = require('./hub.cjs');
const hubfolders = require('./hubfolders.cjs');
const jdpdf = require('./jdpdf.cjs');
const jdvector = require('./jdvector.cjs');
const jdtakeoff = require('./jdtakeoff.cjs');
const takeoffCall = require('./takeoffcall.cjs');
const pdfCall = require('./pdfcall.cjs');
const vectorCall = require('./vectorcall.cjs');
const updates = require('./updates.cjs');
const migrate = require('./migrate.cjs');
const { RecoveryStore } = require('./recovery.cjs');
// --- 0.113.0 c114v --- version history: the versions folder beside a design (electron/versions.cjs)
const { VersionStore, registerVersions, hideOnWindows } = require('./versions.cjs');
const palette = require('./palette.cjs');
const { addOutline } = require('./pdfoutline.cjs');
const helpdock = require('./helpdock.cjs');
const templates = require('./templates.cjs');
const scriptsStore = require('./scripts.cjs'); // --- 0.113.0 c115a --- scripts and add-ins
const localAi = require('./ai.cjs');
const edition = require('./edition.cjs');

// ───────────────────────────── configuration ─────────────────────────────

const SMOKE = process.env.JDCAD_SMOKE === '1' && !app.isPackaged;
const SMOKE_TMP = SMOKE ? path.resolve(process.env.JDCAD_SMOKE_TMP || path.join(os.tmpdir(), `jdcad-smoke-${process.pid}`)) : '';
const DIST_DIR = path.resolve(SMOKE && process.env.JDCAD_DIST_DIR ? process.env.JDCAD_DIST_DIR : path.join(__dirname, '..', 'dist'));

if (SMOKE) {
  fs.mkdirSync(SMOKE_TMP, { recursive: true });
  app.setPath('userData', path.join(SMOKE_TMP, 'userData')); // never touch the real profile or its single-instance lock
} else if (!app.isPackaged && process.env.JDCAD_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.JDCAD_USER_DATA)); // dev / test runs with a throw-away profile
} else if (app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), 'AlmostCAD')); // = what productName gives; written out so it can never be the old JDCAD folder
}

// JDcad's settings and "My ..." folders are COPIED over once, before anything reads userData or takes the single-instance
// lock (electron/migrate.cjs; the old folders stay where they are). Smoke runs never migrate.
const migration = SMOKE ? { user: null, docs: null, vector: null } : migrate.runMigration(migrate.planMigration({
  isPackaged: app.isPackaged, env: process.env, appData: app.getPath('appData'), userData: app.getPath('userData'), documents: app.getPath('documents'),
}));
const AUTOMATION_TIMEOUT_MS = 10 * 60 * 1000; // a big rebuild or export can take a while
if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID);

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit(); // the running instance receives our argv through 'second-instance'
  return;
}

const startupFiles = hub.routeOpenPaths(process.argv);
const state = {
  win: null, // the hub window: its own page is the tab strip + Home (app://jdcad/hub.html)
  splash: null, // the loading screen, until JDcad is ready
  views: new Map(), // program id -> { id, view (WebContentsView), wc, title }
  tabs: [], // open programs, left to right
  active: 'home', // 'home' or a program id
  hubReady: false, // the hub page said it is up
  ready: false, // the JDcad page sent 'renderer:ready' for its current load
  pdfReady: false, // the JD PDF page sent 'jdpdf:ready' for its current load
  pdfEngine: '', // which AlmostPDF the open tab runs: 'classic', 'preview' (the new one, Rust; electron/hub.cjs pdfEngine) or '' (closed)
  vectorEngine: '', // which AlmostVector the open tab runs: 'classic', 'preview' (the new one, Rust; electron/hub.cjs vectorEngine) or '' (closed)
  takeoffEngine: '', // which AlmostTakeoff the open tab runs: 'classic', 'preview' (the new one, Rust; electron/hub.cjs takeoffEngine) or '' (closed)
  pdfGesture: 0, // when the person last clicked or pressed Enter in AlmostPDF's tab (a link's PDF opens on it)
  vectorReady: false, // the AlmostVector page sent 'jdvector:ready' for its current load
  takeoffReady: false, // the JD Takeoff page sent 'jdtakeoff:ready' for its current load
  pendingOpen: [], // .jdcad files for JDcad once it is ready (handOver)
  pendingPdf: [], // .pdf files for JD PDF once it is ready (handOver)
  pendingVector: [], // .jdv / .svg / .dxf files for AlmostVector once it is ready (handOver)
  pendingTakeoff: [], // drawing sets for JD Takeoff once it is ready (Home's recent rows)
  dirty: false, // JDcad's last win:setDirty, used when its page cannot answer at close time
  pdfDirty: false, // the same for JD PDF
  vectorDirty: false, // the same for AlmostVector
  closing: false, // a close-confirm flow is running
  closeApproved: false, // the next 'close' event may go through
  programs: { jdcad: { state: 'starting', detail: 'Starting…' }, jductcam: { state: '' }, takeoff: { state: '' }, jdpdf: { state: '' }, jdvector: { state: '' } },
  // the JDuctCAM server this hub started (stopped on quit); exit = why it stopped on its own while starting
  jductcam: { port: 8474, pid: 0, launched: false, carried: false, starting: null, exit: '', engine: '' }, // engine: the one the hub started ('classic' | 'preview'), '' = none / one already running
  recentStamp: 0, // counts recent-file changes (JDcad's, JD PDF's): Home refreshes its rows when it changes
};
const viewOf = (id) => {
  const v = state.views.get(id);
  return v && !v.wc.isDestroyed() ? v : null;
};
/** The JDcad page's webContents (null while its tab is closed). */
const cadWc = () => viewOf('jdcad')?.wc || null;
/** The JD PDF page's webContents (null while its tab is closed). */
const pdfWc = () => viewOf('jdpdf')?.wc || null;
/** The AlmostVector page's webContents (null while its tab is closed). */
const vectorWc = () => viewOf('jdvector')?.wc || null;
/** The JD Takeoff page's webContents (null while its tab is closed). */
const takeoffWc = () => viewOf('takeoff')?.wc || null;
const smoke = { lastWritten: null, messages: [], answer: 0 };
const noteWritten = (file) => { if (SMOKE) smoke.lastWritten = file; };
const isAppUrl = (u) => typeof u === 'string' && (u.startsWith(APP_PREFIX) || u === `app://${APP_HOST}`);

// ───────────────────────────── dialogs (auto-answered in smoke mode) ─────────────────────────────

const withParent = (fn, win, options) => (win && !win.isDestroyed() ? fn(win, options) : fn(options));

function showOpen(win, options) {
  // (a test run, never the installed app, can name what the next Open dialog answers: JDCAD_OPEN_PICK_FILE, a text file holding
  // the file to open, or CANCEL, read at each dialog)
  if (!app.isPackaged && process.env.JDCAD_OPEN_PICK_FILE) {
    let pick = '';
    try { pick = fs.readFileSync(process.env.JDCAD_OPEN_PICK_FILE, 'utf8').trim(); } catch { /* no answer: cancel */ }
    return Promise.resolve(pick && pick !== 'CANCEL' ? { canceled: false, filePaths: [pick] } : { canceled: true, filePaths: [] });
  }
  if (!SMOKE) return withParent((...a) => dialog.showOpenDialog(...a), win, options);
  return Promise.resolve(smoke.lastWritten ? { canceled: false, filePaths: [smoke.lastWritten] } : { canceled: true, filePaths: [] });
}

function showSave(win, options) {
  // (a test run, never the installed app, can name what the next Save dialog answers: JDCAD_SAVE_PICK_FILE, a text file holding
  // the file to save as, or CANCEL, read at each dialog)
  if (!app.isPackaged && process.env.JDCAD_SAVE_PICK_FILE) {
    let pick = '';
    try { pick = fs.readFileSync(process.env.JDCAD_SAVE_PICK_FILE, 'utf8').trim(); } catch { /* no answer: cancel */ }
    return Promise.resolve(pick && pick !== 'CANCEL' ? { canceled: false, filePath: pick } : { canceled: true, filePath: '' });
  }
  if (!SMOKE) return withParent((...a) => dialog.showSaveDialog(...a), win, options);
  return Promise.resolve({ canceled: false, filePath: path.join(SMOKE_TMP, path.basename(options.defaultPath || 'smoke.out')) });
}

function showMessage(win, options) {
  // (a test run, never the installed app: JDCAD_MESSAGE_PICK_FILE, a text file holding the number of the button the next question
  // is answered with (0 = the first), read at each question; the question's words are appended to <that file>.asked)
  if (!app.isPackaged && process.env.JDCAD_MESSAGE_PICK_FILE) {
    let n = 0;
    try { n = Number.parseInt(fs.readFileSync(process.env.JDCAD_MESSAGE_PICK_FILE, 'utf8'), 10) || 0; } catch { /* the first button */ }
    try { fs.appendFileSync(`${process.env.JDCAD_MESSAGE_PICK_FILE}.asked`, `${options.message}\n`); } catch { /* not recorded */ }
    return Promise.resolve({ response: n });
  }
  if (!SMOKE) return withParent((...a) => dialog.showMessageBox(...a), win, options);
  smoke.messages.push(options.message);
  return Promise.resolve({ response: smoke.answer });
}

// ───────────────────────────── window state ─────────────────────────────

const windowStateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState() {
  try {
    const s = JSON.parse(stripBOM(fs.readFileSync(windowStateFile(), 'utf8')));
    return s && typeof s === 'object' ? s : null;
  } catch {
    return null;
  }
}

/** Persists the un-maximized bounds plus the maximized flag (skipped while minimized or full screen). */
function saveWindowState(win) {
  if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
  const b = win.getNormalBounds();
  try {
    fs.mkdirSync(path.dirname(windowStateFile()), { recursive: true });
    fs.writeFileSync(windowStateFile(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() }));
  } catch (err) {
    console.error('window-state: could not save:', err.message);
  }
}

const overlaps = (a, b) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) >= 120 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) >= 60;

/** Saved bounds if they still land on a connected display; otherwise just the size (the OS then centres the window). */
function initialBounds(saved) {
  const wa = screen.getPrimaryDisplay().workArea;
  const pos = (v, d) => (Number.isFinite(v) && v > 0 ? v : d);
  const bounds = { width: Math.min(pos(saved?.width, 1600), wa.width), height: Math.min(pos(saved?.height, 1000), wa.height) };
  if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) {
    const rect = { x: saved.x, y: saved.y, width: bounds.width, height: bounds.height };
    if (screen.getAllDisplays().some((d) => overlaps(rect, d.workArea))) Object.assign(bounds, { x: saved.x, y: saved.y });
  }
  return bounds;
}

function windowIcon() {
  for (const f of process.platform === 'win32' ? ['jdcad.ico', 'jdcad.png'] : ['jdcad.png']) {
    const p = path.join(__dirname, '..', 'assets', f);
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

// ───────────────────────────── renderer round trips ─────────────────────────────

const pending = new Map(); // request id -> { finish(result), wc (the page that was asked) }
let requestSeq = 0;

/** The page has announced itself for its current load (JDcad: renderer:ready, JD PDF: jdpdf:ready). */
const pageReady = (wc) => !!wc && ((wc === cadWc() && state.ready) || (wc === pdfWc() && state.pdfReady) || (wc === vectorWc() && state.vectorReady) || (wc === takeoffWc() && state.takeoffReady));

/**
 * Sends `channel` + a request id (+ a payload) to a program's page and waits for its reply ('host:reply' from JDcad,
 * 'jdpdf:reply' from JD PDF). timeoutMs 0 = wait for ever.
 */
function askPage(wc, channel, payload, timeoutMs) {
  return new Promise((resolve) => {
    if (!wc || wc.isDestroyed() || !pageReady(wc) || wc.isCrashed()) return resolve({ ok: false, reason: 'unavailable' });
    const id = ++requestSeq;
    let timer = null;
    const finish = (result) => {
      clearTimeout(timer);
      pending.delete(id);
      resolve(result);
    };
    if (timeoutMs > 0) timer = setTimeout(() => finish({ ok: false, reason: 'timeout' }), timeoutMs);
    pending.set(id, { finish, wc });
    if (payload === undefined) wc.send(channel, id);
    else wc.send(channel, id, payload);
  });
}

/** Sends `channel` + a request id to the JDcad page and waits for its 'host:reply'. timeoutMs 0 = wait for ever. */
const askRenderer = (wc, channel, timeoutMs) => askPage(wc, channel, undefined, timeoutMs);

/** Like askRenderer, with a payload: the page's handler gets it and its result comes back in 'host:reply'. */
const askRendererWith = (wc, channel, payload, timeoutMs) => askPage(wc, channel, payload, timeoutMs);

/** A reply from a page: only the page that was asked may settle its request. */
function settleReply(sender, msg) {
  if (!msg) return;
  const p = pending.get(msg.id);
  if (!p || p.wc !== sender) return;
  p.finish(msg.error === undefined ? { ok: true, value: msg.value } : { ok: false, reason: 'error', error: msg.error });
}

/** Each program page's recovery request channel (electron/recovery.cjs: the copies of unsaved work). */
const RECOVERY_CHANNEL = { jdcad: 'host:recovery', jdpdf: 'jdpdf:recovery', jdvector: 'jdvector:recovery', takeoff: 'jdtakeoff:recovery' };
const RECOVERY_REPLY_MS = 15000; // a PDF set's copy is built and written in that time; nobody waits on 'now'

/**
 * Asks a program's page about its recovery copies: 'now' writes them (another tab is shown: what is on screen is kept),
 * 'discard' takes them away (it closed cleanly: Don't Save, or the takeoff tab closed). Resolves when it answered.
 */
function askRecovery(id, kind) {
  const ch = RECOVERY_CHANNEL[id];
  const wc = viewOf(id)?.wc;
  if (!ch || !wc) return Promise.resolve({ ok: false, reason: 'unavailable' });
  return askPage(wc, ch, kind === 'discard' ? 'discard' : 'now', RECOVERY_REPLY_MS);
}

/** Every open question to `wc` (or to every page) ends with `reason`. */
function rejectPending(reason, wc) {
  for (const p of [...pending.values()]) if (!wc || p.wc === wc) p.finish({ ok: false, reason });
}

/**
 * JDcad's close flow: true when its document may go. Asks the JDcad page whether the design is dirty (2 s), then the
 * user. `win` parents the dialogs.
 */
async function confirmClose(win) {
  const wc = cadWc();
  if (!wc) return true; // the JDcad tab is not open
  const q = await askRenderer(wc, 'host:request-dirty-state', DIRTY_REPLY_TIMEOUT_MS);
  const info = q.ok && q.value && typeof q.value === 'object' ? q.value : null;
  if (!(info ? info.dirty : state.dirty)) return true;
  if (!info) {
    // hung, crashed or no handler registered: it cannot be asked to save either
    const r = await showMessage(win, {
      type: 'warning', title: 'AlmostCAD', buttons: ['Close without saving', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      message: 'AlmostCAD is not responding and may have unsaved changes.',
      detail: 'Close anyway and lose the changes made since the last save or autosave?',
    });
    return r.response === 0;
  }
  const name = typeof info.name === 'string' && info.name.trim() ? info.name.trim() : 'Untitled';
  // (0.112.0) several designs open, a tab each: one question lists every unsaved one, and Save saves them all
  const names = Array.isArray(info.names) ? info.names : [];
  const several = names.length > 1;
  const r = await showMessage(win, {
    type: 'question', title: 'AlmostCAD', buttons: ['Save', "Don't Save", 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
    message: several ? `Save changes to ${names.length} designs?` : `Save changes to ${name}?`,
    detail: several ? `${names.join('\n')}\n\nYour changes will be lost if you do not save them.` : 'Your changes will be lost if you do not save them.',
  });
  if (r.response === 1) { await askRecovery('jdcad', 'discard'); return true; } // thrown away: so is the recovery copy
  if (r.response !== 0) return false;
  const s = await askRenderer(wc, 'host:request-save', 0); // no timeout: the user may be answering a Save As dialog
  if (s.ok) return s.value !== false; // false = the user cancelled that dialog
  if (s.reason === 'error') {
    await showMessage(win, { type: 'error', title: 'AlmostCAD', buttons: ['OK'], noLink: true, message: 'The document could not be saved.', detail: String(s.error || '') });
  }
  return false;
}

/** JD PDF's close flow (its own words): true when its open files may go. */
async function confirmClosePdf(win) {
  const wc = pdfWc();
  if (!wc) return true;
  const q = await askPage(wc, 'jdpdf:request-dirty-state', undefined, PROGRAM_DIRTY_REPLY_MS);
  const info = q.ok && q.value && typeof q.value === 'object' ? q.value : null;
  if (!(info ? info.dirty : state.pdfDirty)) return true;
  if (!info) {
    const r = await showMessage(win, {
      type: 'warning', title: 'AlmostPDF', buttons: ['Close without saving', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      message: 'AlmostPDF is not responding and may have unsaved markups.', detail: 'Close anyway and lose them?',
    });
    return r.response === 0;
  }
  const r = await showMessage(win, {
    type: 'warning', title: 'AlmostPDF', buttons: ['Save', "Don't Save", 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
    message: info.name ? `Save changes to ${info.name}?` : 'Save your changes?',
    detail: "Your markups and page changes are lost if you don't save them.",
  });
  if (r.response === 1) { await askRecovery('jdpdf', 'discard'); return true; }
  if (r.response !== 0) return false;
  const s = await askPage(wc, 'jdpdf:request-save', undefined, 0);
  if (s.ok) return s.value !== false;
  if (s.reason === 'error') {
    await showMessage(win, { type: 'error', title: 'AlmostPDF', buttons: ['OK'], noLink: true, message: 'Saving failed', detail: String(s.error || '') });
  }
  return false;
}

/** AlmostVector's close flow (its own words): true when its drawing may go. */
async function confirmCloseVector(win) {
  const wc = vectorWc();
  if (!wc) return true;
  const q = await askPage(wc, 'jdvector:request-dirty-state', undefined, PROGRAM_DIRTY_REPLY_MS);
  const info = q.ok && q.value && typeof q.value === 'object' ? q.value : null;
  if (!(info ? info.dirty : state.vectorDirty)) return true;
  if (!info) {
    const r = await showMessage(win, {
      type: 'warning', title: 'AlmostVector', buttons: ['Close without saving', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      message: 'AlmostVector is not responding and may have unsaved changes.', detail: 'Close anyway and lose them?',
    });
    return r.response === 0;
  }
  const r = await showMessage(win, {
    type: 'warning', title: 'AlmostVector', buttons: ['Save', "Don't Save", 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
    message: info.name ? `Save changes to ${info.name}?` : 'Save your changes?',
    detail: "Your changes are lost if you don't save them.",
  });
  if (r.response === 1) { await askRecovery('jdvector', 'discard'); return true; }
  if (r.response !== 0) return false;
  const s = await askPage(wc, 'jdvector:request-save', undefined, 0);
  if (s.ok) return s.value !== false;
  if (s.reason === 'error') {
    await showMessage(win, { type: 'error', title: 'AlmostVector', buttons: ['OK'], noLink: true, message: 'Saving failed', detail: String(s.error || '') });
  }
  return false;
}

/** Flushes queued 'open-file' paths to the JDcad page (once it has said it is ready). */
function flushOpenQueue() {
  const wc = cadWc();
  if (!state.ready || !wc) return;
  while (state.pendingOpen.length) wc.send('open-file', state.pendingOpen.shift());
}

/** The same for JD PDF. */
function flushPdfQueue() {
  const wc = pdfWc();
  if (!state.pdfReady || !wc) return;
  while (state.pendingPdf.length) {
    const p = state.pendingPdf.shift();
    if (typeof p === 'string') jdpdfApi?.grantFile(p); // handed over by main: the page may open it (0.112 grants)
    wc.send('jdpdf:open-file', p);
  }
}

/** The same for AlmostVector. */
function flushVectorQueue() {
  const wc = vectorWc();
  if (!state.vectorReady || !wc) return;
  while (state.pendingVector.length) {
    const p = state.pendingVector.shift();
    if (typeof p === 'string') jdvectorApi?.grantFile(p); // handed over by main: the page may open it (0.112 grants)
    wc.send('jdvector:open-file', p);
  }
}

/** The same for JD Takeoff (one set at a time: the last one handed over is the one it reads). */
function flushTakeoffQueue() {
  const wc = takeoffWc();
  if (!state.takeoffReady || !wc || !state.pendingTakeoff.length) return;
  const last = state.pendingTakeoff[state.pendingTakeoff.length - 1];
  state.pendingTakeoff = [];
  wc.send('jdtakeoff:open-file', last);
}

/** A drawing set for JD Takeoff (Home's recent rows): its tab opens and shows, the set goes in once its page is ready. */
function openTakeoffSet(file) {
  state.pendingTakeoff.push(file);
  if (!openProgram('takeoff')) return false;
  flushTakeoffQueue();
  return true;
}

/**
 * Files handed to the app (its start-up arguments, a second launch, Home's recent rows) -> { jdcad: [], jdpdf: [], jdvector: [], first }:
 * each program with files gets its tab and the files go in once its page is ready; the first file's program shows (while
 * the loading screen is up, when it goes). Returns whether there was anything to open.
 */
function handOver(files) {
  const f = { ...(files || {}) };
  // a drawing of the new AlmostVector while the classic one runs (or is to run): the person is asked, it is not handed to a page that cannot read it
  if (Array.isArray(f.jdvector) && f.jdvector.length) {
    const engine = state.tabs.includes('jdvector') ? state.vectorEngine : hubPrefs.vectorEngine;
    const open = [];
    for (const p of f.jdvector) {
      const route = hub.vectorRoute(p, engine, vectorPreviewInstalled());
      if (route === 'open') open.push(p);
      else offerNewVector(p, route);
    }
    f.jdvector = open;
    if (f.first === 'jdvector' && !open.length) f.first = ['jdcad', 'jdpdf'].find((id) => Array.isArray(f[id]) && f[id].length) || null;
  }
  const ids = ['jdcad', 'jdpdf', 'jdvector'].filter((id) => Array.isArray(f[id]) && f[id].length);
  if (!ids.length) return false;
  state.pendingOpen.push(...(f.jdcad || []));
  state.pendingPdf.push(...(f.jdpdf || []));
  state.pendingVector.push(...(f.jdvector || []));
  const first = ids.includes(f.first) ? f.first : ids[0];
  for (const id of [first, ...ids.filter((i) => i !== first)]) ensureTab(id);
  openProgram(first);
  flushOpenQueue();
  flushPdfQueue();
  flushVectorQueue();
  return true;
}

/**
 * A drawing of the new AlmostVector handed over while the classic one runs: asks whether to switch ("Switch and Open" runs the same
 * engine switch as the palette, with the normal close question for unsaved work, then opens the file in the preview; Cancel opens
 * nothing). Not installed in this build: says so and opens nothing.
 */
async function offerNewVector(file, route) {
  if (route === 'ask') {
    const r = await showMessage(state.win, {
      type: 'question', title: 'AlmostVector', buttons: ['Switch and Open', 'Cancel'], defaultId: 0, cancelId: 1, noLink: true,
      message: `${path.basename(file)} is a drawing of the new AlmostVector. Switch AlmostVector to the new one to open it?`,
    });
    if (r.response !== 0) return;
  }
  const sw = await switchVectorEngine('preview'); // (not installed: it says so itself)
  if (sw.ok) handOver({ jdvector: [file], first: 'jdvector' });
}

/** A second launch (double-clicking a .jdcad, a .pdf or a .jdv) lands here: bring JDcad forward and hand its files over. */
function handleSecondInstance(argv, cwd) {
  // while the loading screen is up the main window stays hidden: the loading screen comes forward instead
  const win = startup.done ? state.win : state.splash;
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  handOver(hub.routeOpenPaths(argv, cwd));
}

// ───────────────────────────── security + protocol ─────────────────────────────

/** The local JDuctCAM's own pages (its tab). */
const isJductcamPage = (u) => hub.isJductcamUrl(u, state.jductcam.port);

/** Deny every web permission except what the pages need, and only for our own origin (and the JDuctCAM tab's). */
function secureSession(ses) {
  const allowed = new Set(['clipboard-sanitized-write', 'clipboard-read', 'fullscreen', 'pointerLock']);
  const ours = (u) => isAppUrl(u) || isJductcamPage(u);
  ses.setPermissionRequestHandler((wc, permission, callback, details) => callback(allowed.has(permission) && ours(details.requestingUrl || wc.getURL())));
  ses.setPermissionCheckHandler((wc, permission, origin) => allowed.has(permission) && ours(origin));
}

function openExternalSafe(url) {
  try {
    shell.openExternal(parseHttpsUrl(url).href);
  } catch {
    /* not an https link: ignore */
  }
}

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    const file = resolveAppPath(DIST_DIR, request.url);
    if (!file) return new Response('Forbidden', { status: 403 });
    let st;
    try {
      st = await fsp.stat(file);
    } catch {
      return new Response('Not Found', { status: 404 });
    }
    if (!st.isFile()) return new Response('Not Found', { status: 404 });
    const headers = { 'Content-Type': mimeFor(file), 'Content-Length': String(st.size), 'Cache-Control': 'no-cache' };
    // (0.112) every page runs under the hub's Content Security Policy (electron/hub.cjs PAGE_CSP)
    if (headers['Content-Type'].startsWith('text/html')) headers['Content-Security-Policy'] = hub.cspFor(new URL(request.url).pathname);
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
    return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers });
  });
}

/** DevTools on Ctrl+Shift+I and F12 (the app has no menu, so there is no built-in accelerator; F12 on a drawing sheet is Dynamic Input); Ctrl+Tab between the tabs. */
function handleShortcut(wc, event, input) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  if (ctrl && !input.alt && input.key === 'Tab') {
    event.preventDefault();
    if (state.win) activate(hub.cycleTab(helpdock.tabOrder(state.tabs, help.mode), state.active, input.shift ? -1 : 1));
    return;
  }
  if (input.isAutoRepeat) return;
  // Ctrl+K anywhere in the hub: the command palette (again: it goes)
  if (ctrl && !input.alt && !input.shift && String(input.key).toLowerCase() === 'k') {
    event.preventDefault();
    if (pal.shown) closePalette();
    else openPalette().catch((err) => console.error('palette:', err));
    return;
  }
  // F1 anywhere but Help itself: Help beside the work, on what the pointer is over (electron/helpdock.cjs)
  if (input.key === 'F1' && !ctrl && !input.alt) {
    event.preventDefault();
    if (wc !== help.wc) openHelp({ mode: 'panel' }).catch((err) => console.error('help:', err));
    return;
  }
  // (0.73.0) F12 on a drawing sheet is AlmostCAD's Dynamic Input (the usual F12 key): the page says whether it took it;
  // anywhere else F12 is the developer tools, as Ctrl+Shift+I always is
  if (input.key === 'F12' && !ctrl && !input.alt && !input.shift) {
    event.preventDefault();
    wc.executeJavaScript('(() => { try { return !!window.jdcad?.pageF12?.(); } catch { return false; } })()', true)
      .then((took) => { if (!took) wc.toggleDevTools(); }, () => wc.toggleDevTools());
    return;
  }
  if (input.key === 'F12' || (ctrl && input.shift && !input.alt && String(input.key).toLowerCase() === 'i')) {
    event.preventDefault();
    wc.toggleDevTools();
  }
}

// ───────────────────────────── the hub: loading screen, window, one tab per program ─────────────────────────────

const MIN_SPLASH_MS = 1400; // the loading screen never just flashes
const MAX_SPLASH_MS = 30000; // nor stays when JDcad is slow: Home then shows JDcad as starting
const HUB_BG = '#06080d'; // = --app-bg (dark) in src/styles/app.css: no white flash before the pages paint
const hubFile = () => path.join(app.getPath('userData'), 'hub.json');
// 0.124.1: the new AlmostPDF and AlmostVector open unless the person chose the classic ones (a dev or test run may ask for the
// classic ones as its default with JDCAD_ENGINE_DEFAULT=classic, so the suites that test them start there)
const ENGINE_DEFAULT = !app.isPackaged && process.env.JDCAD_ENGINE_DEFAULT === 'classic' ? 'classic' : 'preview';
let hubPrefs = hub.cleanHubPrefs(null, ENGINE_DEFAULT);
// (c132) AlmostCAM runs on its classic Python engine unless the person picks the new one (Preferences > Duct > AlmostCAM
// engine); a dev or test run may start on the new one with JDCAD_CAM_ENGINE_DEFAULT=preview
const CAM_ENGINE_DEFAULT = !app.isPackaged && process.env.JDCAD_CAM_ENGINE_DEFAULT === 'preview' ? 'preview' : 'classic';
// show = the tab to show when the loading screen goes (a file handed over, Claude's AI control), else Home / the last program
const startup = { t0: Date.now(), done: false, timer: null, cap: null, show: '' };

function loadHubPrefs() {
  try {
    hubPrefs = hub.cleanHubPrefs(JSON.parse(stripBOM(fs.readFileSync(hubFile(), 'utf8'))), ENGINE_DEFAULT);
  } catch {
    hubPrefs = hub.cleanHubPrefs(null, ENGINE_DEFAULT);
  }
}
// (one write at a time, each of the settings as they are when it starts: two atomic writes at once can land in either order,
// and an engine switch saves right after the tab's close saved the old choice - the old one could win on disk)
let hubSaving = Promise.resolve();
let hubSaveWaiting = false;
function saveHubPrefs() {
  if (hubSaveWaiting) return; // (a write not yet started writes these too)
  hubSaveWaiting = true;
  hubSaving = hubSaving.then(() => {
    hubSaveWaiting = false;
    return writeFileAtomic(hubFile(), JSON.stringify(hubPrefs, null, 2));
  }).catch((err) => console.error('hub.json:', err.message));
}

/** Caption buttons drawn by Windows over the tab strip, in the strip's colours (--app-bg / --text-dim of the theme). */
function overlayColors() {
  const dark = nativeTheme.shouldUseDarkColors;
  return { color: dark ? HUB_BG : '#dfe3e8', symbolColor: dark ? '#95a5b9' : '#5a6876', height: hub.TAB_H - 1 }; // the strip's 1px line stays visible under them
}

/** JDcad's theme setting (Preferences: Match Windows / Dark / Light) drives every tab: the pages follow prefers-color-scheme. */
function applyThemePref(theme) {
  nativeTheme.themeSource = theme === 'dark' || theme === 'light' ? theme : 'system';
}

/** The loading screen: the AlmostCAD logo, the programs, a progress bar with what is loading. */
function createSplash() {
  const wa = screen.getPrimaryDisplay().workArea;
  const size = Math.round(Math.max(360, Math.min(560, wa.height * 0.62)));
  const s = new BrowserWindow({
    width: size, height: size, center: true, frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    show: false, title: 'Starting AlmostCAD', backgroundColor: '#04060a', icon: windowIcon(), // = --hub-bg, the logo's black
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  s.on('page-title-updated', (e) => e.preventDefault()); // keeps "Starting JDcad" (an update's start check waits for "JDcad")
  // closing the loading screen (Alt+F4) before JDcad is up quits; when start-up finishes it is destroyed, not closed
  s.on('close', () => { if (!startup.done) app.quit(); });
  s.webContents.on('will-navigate', (e) => e.preventDefault());
  s.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  s.webContents.once('did-finish-load', () => { if (!startup.done && !s.isDestroyed()) s.show(); }); // after the logo picture has loaded
  s.on('closed', () => { if (state.splash === s) state.splash = null; });
  s.loadURL(`${APP_PREFIX}splash.html?v=${encodeURIComponent(app.getVersion())}`).catch((err) => console.error('splash:', err.message));
  return s;
}

/** Progress on the loading screen: text + 0..1. */
function splashProgress(text, fraction) {
  const s = state.splash;
  if (!s || s.isDestroyed()) return;
  const f = Math.max(0, Math.min(1, Number(fraction) || 0));
  s.webContents.executeJavaScript(`window.splashProgress && window.splashProgress(${JSON.stringify(String(text || ''))}, ${f})`).catch(() => {});
}

/** Loading done (JDcad ready and the hub page up, or the time cap): show the window on what was handed over, else Home. */
function maybeFinishStartup(force = false) {
  const win = state.win;
  if (startup.done || !win || win.isDestroyed()) return;
  if (!force && !(state.hubReady && state.ready)) return;
  const wait = MIN_SPLASH_MS - (Date.now() - startup.t0);
  if (!force && wait > 0) {
    clearTimeout(startup.timer);
    startup.timer = setTimeout(() => maybeFinishStartup(), wait);
    return;
  }
  startup.done = true;
  clearTimeout(startup.timer);
  clearTimeout(startup.cap);
  splashProgress('Ready', 1);
  if (startup.show && state.tabs.includes(startup.show)) activate(startup.show);
  else if (!hubPrefs.showHome && hubPrefs.lastProgram) openProgram(hubPrefs.lastProgram);
  else activate('home');
  win.show();
  win.focus();
  const s = state.splash;
  state.splash = null;
  if (s && !s.isDestroyed()) {
    // hidden at once, destroyed once things are quiet: destroying a window waits for the GPU, which is busy drawing
    // JDcad's first frames right now (measured: the whole app stalled ~4.5 s with the loading screen still on screen)
    s.hide();
    setTimeout(() => { if (!s.isDestroyed()) s.destroy(); }, 10000);
  }
}

/** A program added or cleared a recent file: Home shows it (the hub page refreshes its rows). */
function recentChanged() {
  state.recentStamp++;
  pushState();
}

function setProgram(id, st, detail = '') {
  state.programs[id] = { state: st, detail };
  pushState();
}

/** What the hub page draws: the tabs, which one shows, and every program's state. */
function hubState() {
  return {
    version: app.getVersion(),
    edition: FEATURES.edition,
    loading: !startup.done, // the loading screen is up (the window shows once it goes)
    palette: pal.shown, // the command palette (Ctrl+K) is up
    help: { mode: help.mode, width: help.mode === 'panel' && state.win && !state.win.isDestroyed() ? helpdock.panelWidth(state.win.getContentSize()[0]) : 0 }, // Help: off, docked beside the work (its width), or the Help Center tab
    recent: state.recentStamp,
    active: state.active,
    tabs: [...state.tabs],
    prefs: { showHome: hubPrefs.showHome },
    update: upd ? upd.view() : null,
    jductcam: { port: state.jductcam.port },
    programs: hub.PROGRAMS.map((p) => {
      const s = state.programs[p.id] || {};
      const open = state.tabs.includes(p.id);
      const st = hub.statusOf({ kind: p.kind, state: s.state, detail: s.detail, open });
      const preview = open && ((p.id === 'jdpdf' && state.pdfEngine === 'preview') || (p.id === 'jdvector' && state.vectorEngine === 'preview') || (p.id === 'takeoff' && state.takeoffEngine === 'preview') || (p.id === 'jductcam' && state.jductcam.engine === 'preview'));
      const name = preview ? `${p.name} (Preview)` : p.name; // the new AlmostPDF, AlmostVector, AlmostTakeoff and AlmostCAM engine say they are previews
      return { id: p.id, name, kind: p.kind, state: s.state || '', detail: s.detail || '', status: st.status, text: st.text, open, title: viewOf(p.id)?.title || '' };
    }),
  };
}

let pushTimer = null;
/** Tells the hub page (batched: several changes in one turn go as one message). */
function pushState() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    const win = state.win;
    if (win && !win.isDestroyed() && state.hubReady) win.webContents.send('hub:state', hubState());
  }, 0);
}

function updateTitle() {
  const win = state.win;
  if (!win || win.isDestroyed()) return;
  win.setTitle(hub.windowTitle(state.active, viewOf(state.active)?.title));
}

/** Every program view fills the window under the tab strip; only the one showing is visible. */
function layout() {
  const win = state.win;
  if (!win || win.isDestroyed()) return;
  const [width, height] = win.getContentSize();
  // Help docked on the right takes its column from every program; the Help Center has the whole area as its own tab
  const hl = helpdock.helpLayout(hub.viewBounds({ width, height }), help.mode, state.active);
  for (const v of state.views.values()) {
    if (v.wc.isDestroyed()) continue;
    v.view.setBounds(hl.program);
    v.view.setVisible(v.id === state.active && v.shown);
  }
  if (help.view && !help.wc.isDestroyed()) {
    if (hl.help) help.view.setBounds(hl.help);
    help.view.setVisible(!!hl.help && hl.showHelp);
  }
  if (pal.view && pal.shown) pal.view.setBounds(palette.paletteBounds({ width, height }, hub.TAB_H));
  if (help.mode === 'panel') pushState(); // (Home keeps clear of the panel: its width changes with the window)
}

/** Shows Home or a program's tab (opening it first when it is not open). */
function activate(id) {
  if (!state.win || state.win.isDestroyed()) return;
  if (id === 'help' && help.mode !== 'center') { setHelpMode('center'); return; }
  if (id !== 'home' && id !== 'help' && !state.tabs.includes(id)) {
    openProgram(id);
    return;
  }
  const prev = state.active;
  if (prev !== 'help') help.behind = prev; // (where the Help Center goes back to)
  state.active = id;
  layout();
  // the program left behind keeps a recovery copy of its unsaved work now (not only at its next minute)
  if (prev && prev !== id && RECOVERY_CHANNEL[prev]) askRecovery(prev, 'now').catch(() => {});
  const v = viewOf(id);
  if (id === 'help' && help.wc && !help.wc.isDestroyed()) help.wc.focus();
  else if (v && v.shown) v.wc.focus();
  else state.win.webContents.focus();
  if (id !== 'help') refreshHelp(id).catch(() => {}); // (docked Help follows the program showing)
  if (id !== 'home' && id !== 'help' && hubPrefs.lastProgram !== id) {
    hubPrefs.lastProgram = id;
    saveHubPrefs();
  }
  updateTitle();
  pushState();
}

/** Opens a program's tab without showing it (its page is created the first time). */
function ensureTab(id) {
  if (!hub.PROGRAM_IDS.has(id) || hub.PROGRAMS.find((p) => p.id === id)?.kind === 'soon' || !state.win || state.win.isDestroyed()) return false;
  state.tabs = hub.withTab(state.tabs, id);
  if (id === 'jdcad' && !viewOf('jdcad')) createCadView();
  if (id === 'jdpdf' && !viewOf('jdpdf')) createPdfView();
  if (id === 'jdvector' && !viewOf('jdvector')) createVectorView();
  if (id === 'takeoff' && !viewOf('takeoff')) createTakeoffView();
  if (id === 'jductcam' && !viewOf('jductcam')) startJductcam();
  pushState();
  return true;
}

/** Opens a program's tab and shows it; while the loading screen is up, it shows when the loading screen goes. */
function openProgram(id) {
  if (!ensureTab(id)) return false;
  if (startup.done) activate(id);
  else startup.show = id;
  return true;
}

/**
 * Opens a program's tab (Home's tiles, the palette's Switch To), or a file in the program that opens it (Home's recent
 * rows, the palette's Open Recent): a .ac3d / .jdcad in AlmostCAD, a .pdf in AlmostPDF, a .jdv / .svg / .dxf in AlmostVector,
 * a drawing set in AlmostTakeoff.
 */
function openFromHub(id, file) {
  if (!hub.PROGRAM_IDS.has(id)) throw new Error(`unknown program "${id}"`);
  if (typeof file === 'string' && file) {
      const f = assertAbsPath(file);
      // a drawing set from JD Takeoff's own recent rows is read there, not opened in JD PDF
      if (id === 'takeoff') {
        // (a building model and, #89, a DXF or DWG drawing are opened there too)
        if (!/\.(pdf|dxf|dwg|ifc|rvt)$/i.test(f)) throw new Error('AlmostTakeoff reads drawing sets (.pdf, .dxf, .dwg) and building models (.ifc, .rvt)');
        return openTakeoffSet(f);
      }
      const to = hub.programForFile(f);
      if (!to) throw new Error('AlmostCAD opens .ac3d (and older .jdcad) designs, AlmostPDF opens .pdf files and AlmostVector opens .jdv, .svg and .dxf drawings');
      return handOver({ jdcad: to === 'jdcad' ? [f] : [], jdpdf: to === 'jdpdf' ? [f] : [], jdvector: to === 'jdvector' ? [f] : [], first: to });
  }
  return openProgram(id);
}

/** The commands Home runs in a program (New Design, Preferences): ids of the program's own command list. */
const HOME_COMMANDS = { jdcad: ['file.new', 'prefs'] };

/** A program's recent files that are still there (newest first): what Home and the palette list. */
async function recentOf(id) {
  if (id === 'jdcad') return cleanRecent(await recents.get()).filter((r) => fs.existsSync(r.path));
  if (id === 'jdpdf') return jdpdfApi.recent().filter((r) => fs.existsSync(r.path));
  if (id === 'jdvector') return jdvectorApi.recent().filter((r) => fs.existsSync(r.path));
  if (id === 'takeoff') return jdtakeoffApi.recent().filter((r) => fs.existsSync(r.path));
  return [];
}

// ───────────────────────────── Help (F1, the strip's ?; electron/helpdock.cjs) ─────────────────────────────

// mode: off / panel (docked beside the work) / center (the Help Center tab); behind = the tab the Help Center left
const help = { view: null, wc: null, ready: false, mode: 'off', pending: null, behind: 'home' };

/** Help's view: made the first time Help is asked for, its page kept loaded after that. */
function ensureHelpView() {
  if (help.view && !help.wc.isDestroyed()) return help;
  const view = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'help-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
  view.setBackgroundColor(HUB_BG);
  view.setVisible(false);
  state.win.contentView.addChildView(view);
  help.view = view;
  help.wc = view.webContents;
  help.ready = false;
  const wc = help.wc;
  wc.on('before-input-event', (event, input) => handleShortcut(wc, event, input));
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('will-attach-webview', (e) => e.preventDefault());
  // a web page an article links to opens in the browser, never in the hub
  wc.setWindowOpenHandler(({ url }) => { try { shell.openExternal(parseHttpsUrl(url).href); } catch { /* not https */ } return { action: 'deny' }; });
  Promise.resolve(wc.setVisualZoomLevelLimits(1, 1)).catch(() => {});
  wc.on('render-process-gone', () => { help.ready = false; help.view = null; help.wc = null; try { state.win?.contentView.removeChildView(view); } catch { /* going */ } if (help.mode !== 'off') setHelpMode('off'); });
  wc.loadURL(`${APP_PREFIX}help/index.html`).catch((err) => console.error('help loadURL failed:', err.message));
  return help;
}

/** Help docked, as its tab, or gone; the window lays itself out again. */
function setHelpMode(mode) {
  if (!helpdock.MODES.has(mode) || !state.win || state.win.isDestroyed()) return false;
  const was = help.mode;
  if (mode !== 'off') ensureHelpView();
  help.mode = mode;
  if (mode === 'center') {
    if (state.active !== 'help') help.behind = state.active;
    state.active = 'help';
  } else if (state.active === 'help') {
    state.active = help.behind && (help.behind === 'home' || state.tabs.includes(help.behind)) ? help.behind : 'home';
  }
  layout();
  if (mode === 'off' || (was === 'center' && mode === 'panel')) {
    const v = viewOf(state.active);
    if (v && v.shown) v.wc.focus(); else state.win.webContents.focus();
  } else if (help.wc && !help.wc.isDestroyed()) help.wc.focus();
  updateTitle();
  pushState();
  return true;
}

/** What the program showing is doing (its page's help-context answer), checked; {} for Home, AlmostCAM, no answer. */
async function programContext(program) {
  const ch = palette.PALETTE_CHANNEL[program];
  const v = viewOf(program);
  if (!ch || !v) return null;
  const r = await askPage(v.wc, ch, { kind: 'help-context' }, 1500);
  return r.ok ? helpdock.cleanContext(r.value) : null;
}

/**
 * Opens Help: F1 and the strip's ? (docked beside the work, on what the pointer is over), a program's Help menu, the
 * Help Center. opts: { mode: 'panel' | 'center' | 'toggle', topic, list, query }.
 */
async function openHelp(opts = {}) {
  if (!state.win || state.win.isDestroyed() || !startup.done) return false;
  const o = helpdock.cleanOpen(opts);
  if (o.mode === 'toggle' && help.mode === 'panel') return setHelpMode('off');
  const mode = o.mode === 'center' ? 'center' : 'panel';
  // where the person is (before the Help Center takes the area)
  const program = state.active === 'help' ? help.behind : state.active;
  const ctx = program && program !== 'home' ? await programContext(program).catch(() => null) : null;
  setHelpMode(mode);
  const data = {
    mode, program: program === 'home' ? '' : program, area: ctx?.area || '', hover: o.mode === 'toggle' || o.topic || o.list ? null : ctx?.hover || null,
    topic: o.topic, list: o.list, query: o.query, keep: o.mode === 'toggle' && !o.topic && !o.list && help.ready && help.shownOnce,
  };
  help.shownOnce = true;
  if (help.ready) help.wc.send('help:show', data);
  else help.pending = data;
  return true;
}

/** Docked Help says where the person is now (another tab showing, a workspace Show me switched to); its page stays. */
async function refreshHelp(program) {
  if (help.mode !== 'panel' || !help.ready || !help.wc || help.wc.isDestroyed()) return;
  const ctx = program && program !== 'home' ? await programContext(program).catch(() => null) : null;
  if (help.mode !== 'panel' || !help.wc || help.wc.isDestroyed()) return;
  help.wc.send('help:show', { mode: 'panel', program: program === 'home' ? '' : program, area: ctx?.area || '', hover: null, keep: true });
}

/** Waits until `id`'s page has said it is up (a tab Show me had to open first). */
async function untilReady(id, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = viewOf(id);
    if (v && pageReady(v.wc)) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

/** Show me: the program's tab shows (opened first if needed, Help docked beside it) and its page lights the button. */
async function helpShowMe({ program, id, label = '' }) {
  const ch = palette.PALETTE_CHANNEL[program];
  if (!ch) return { ok: false, reason: program === 'jductcam' ? 'Show me does not reach into AlmostCAM yet' : 'Show me does not know that program' };
  if (!state.tabs.includes(program) && !openProgram(program)) return { ok: false, reason: `${hub.nameOf(program)} could not open` };
  if (help.mode === 'center') setHelpMode('panel');
  if (state.active !== program) activate(program);
  if (!(await untilReady(program))) return { ok: false, reason: `${hub.nameOf(program)} is still starting: try again in a moment` };
  const v = viewOf(program);
  v.wc.focus();
  // (label: the command's name as Help knows it, so a program whose own ids differ - the new AlmostPDF and AlmostVector - finds it)
  const r = await askPage(v.wc, ch, { kind: 'help-show', id: String(id || ''), ...(label ? { label: String(label) } : {}) }, 8000);
  refreshHelp(program).catch(() => {});
  return r.ok ? helpdock.cleanShowReply(r.value) : { ok: false, reason: r.reason === 'error' ? String(r.error || 'it failed') : `${hub.nameOf(program)} did not answer` };
}

/** Only Help's page (app://jdcad/help/index.html in Help's view) may use Help's channels. */
function isHelpPage(event) {
  if (!help.wc || help.wc.isDestroyed() || event.sender !== help.wc) return false;
  return String(event.senderFrame ? event.senderFrame.url : event.sender.getURL()).startsWith(`${APP_PREFIX}help/index.html`);
}
/** A program's own page (its Help menu asks for Help). */
const isProgramPage = (event) => [...state.views.values()].some((v) => v.wc === event.sender) && isAppUrl(String(event.senderFrame ? event.senderFrame.url : event.sender.getURL()));

// ───────────────────────────── the command palette (Ctrl+K; electron/palette.cjs) ─────────────────────────────

const pal = { view: null, wc: null, ready: false, shown: false, program: '', pending: null, opening: false };

/** The palette's view: made once (hidden), its page kept loaded so Ctrl+K shows it at once. */
function ensurePaletteView() {
  if (pal.view && !pal.wc.isDestroyed()) return pal;
  const view = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'palette-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
  view.setBackgroundColor('#00000000');
  view.setVisible(false);
  state.win.contentView.addChildView(view);
  pal.view = view;
  pal.wc = view.webContents;
  pal.ready = false;
  pal.shown = false;
  const wc = pal.wc;
  wc.on('before-input-event', (event, input) => handleShortcut(wc, event, input));
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('will-attach-webview', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  Promise.resolve(wc.setVisualZoomLevelLimits(1, 1)).catch(() => {});
  // a click on the program under it: the palette goes, the click lands there
  wc.on('blur', () => { if (pal.shown) setTimeout(() => { if (pal.shown && !pal.wc.isFocused()) closePalette({ focus: false }); }, 0); });
  wc.on('render-process-gone', () => { pal.ready = false; pal.shown = false; try { view.setVisible(false); } catch { /* going */ } });
  wc.loadURL(`${APP_PREFIX}palette.html`).catch((err) => console.error('palette loadURL failed:', err.message));
  return pal;
}

/**
 * Ctrl+K: what the program showing can do (asked of its page), the programs to switch to and the recent files, in the
 * palette over it. Home and AlmostCAM have no page commands: their palette switches programs and opens files.
 */
async function openPalette() {
  const win = state.win;
  if (!win || win.isDestroyed() || !startup.done || pal.opening) return false;
  pal.opening = true;
  try {
    ensurePaletteView();
    const program = state.active;
    const names = Object.fromEntries(hub.PROGRAMS.map((p) => [p.id, p.name]));
    let commands = [];
    let note = '';
    const ch = palette.PALETTE_CHANNEL[program];
    const v = viewOf(program);
    if (ch && v) {
      const r = await askPage(v.wc, ch, { kind: 'list' }, 3000);
      if (r.ok) commands = palette.cleanCommands(r.value, program);
      else note = `${names[program]} did not answer (${r.reason === 'unavailable' ? 'still starting' : r.reason}): its commands are not listed`;
      if (program === 'jdpdf') commands = [...commands, ...pdfEngineCommands()];
      if (program === 'jdvector') commands = [...commands, ...vectorEngineCommands()];
      if (program === 'takeoff') commands = [...commands, ...takeoffEngineCommands()];
    } else if (program === 'jductcam') note = "AlmostCAM's own commands are on its page: switch programs or open a recent file here";
    const files = {};
    for (const id of ['jdcad', 'jdpdf', 'jdvector', 'takeoff']) files[id] = (await recentOf(id).catch(() => [])).slice(0, 6);
    const data = {
      program, programName: program === 'home' ? '' : names[program] || '', commands,
      programs: palette.programEntries(hubState().programs, program), files: palette.fileEntries(files, names),
      recent: hubPrefs.palette?.recent?.[program] || [], note,
    };
    if (!state.win || state.win.isDestroyed()) return false;
    pal.program = program;
    // on top of every program view, at the window's top centre
    try { state.win.contentView.removeChildView(pal.view); } catch { /* not in it */ }
    state.win.contentView.addChildView(pal.view);
    pal.shown = true;
    const [width, height] = state.win.getContentSize();
    pal.view.setBounds(palette.paletteBounds({ width, height }, hub.TAB_H));
    pal.view.setVisible(true);
    if (pal.ready) pal.wc.send('palette:show', data);
    else pal.pending = data;
    pal.wc.focus();
    return true;
  } finally {
    pal.opening = false;
  }
}

/** The palette goes; the program showing gets the keyboard back (focus: false when a click already went elsewhere). */
function closePalette({ focus = true } = {}) {
  if (!pal.view) return;
  pal.shown = false;
  try { pal.view.setVisible(false); } catch { /* the window is going */ }
  if (!focus || !state.win || state.win.isDestroyed()) return;
  const v = viewOf(state.active);
  if (v && v.shown) v.wc.focus();
  else state.win.webContents.focus();
}

/**
 * The hub's own commands over AlmostPDF (they are not the page's): the one that applies - Use the New AlmostPDF (Preview) while
 * the classic one runs, Use the Classic AlmostPDF while the preview does. Rows in the page's shape, in the section ws 'hub'.
 */
function pdfEngineCommands() {
  const preview = state.pdfEngine === 'preview';
  return palette.cleanCommands([preview
    ? { id: 'use-classic', ws: 'hub', label: 'Use the Classic AlmostPDF', where: 'AlmostPDF › Version', words: ['pdf', 'old', 'switch', 'engine', 'default'] }
    : { id: 'use-preview', ws: 'hub', label: 'Use the New AlmostPDF (Preview)', where: 'AlmostPDF › Version', words: ['pdf', 'rust', 'try', 'switch', 'engine', 'beta'] }], 'jdpdf');
}

/**
 * Switches the AlmostPDF tab to the other engine: the tab asks to close as it always does (Save / Don't Save / Cancel for
 * unsaved work; Cancel keeps everything as it was), then AlmostPDF opens again on the engine chosen, which is kept in hub.json.
 * -> { ok, reason }
 */
async function switchPdfEngine(engine) {
  if (engine !== 'preview' && engine !== 'classic') return { ok: false, reason: 'Unknown AlmostPDF version' };
  if (engine === 'preview' && !pdfPreviewInstalled()) {
    await showMessage(state.win, { type: 'info', title: 'AlmostPDF', buttons: ['OK'], noLink: true, message: 'The new AlmostPDF is not installed in this copy of AlmostCAD.', detail: 'The classic AlmostPDF stays as it is.' });
    return { ok: false, reason: 'The new AlmostPDF is not installed in this copy of AlmostCAD' };
  }
  const open = state.tabs.includes('jdpdf');
  if (open && state.pdfEngine === engine) return { ok: true };
  if (!open && hubPrefs.pdfEngine === engine) return { ok: true };
  if (open && !(await closeProgram('jdpdf'))) return { ok: false, reason: 'AlmostPDF stays as it is' };
  hubPrefs.pdfEngine = engine;
  hubPrefs.enginesChosen = true;
  saveHubPrefs();
  openProgram('jdpdf');
  return { ok: true };
}

/** The same over AlmostVector: Use the New AlmostVector (Preview) while the classic one runs, Use the Classic AlmostVector while the preview does. */
function vectorEngineCommands() {
  const preview = state.vectorEngine === 'preview';
  return palette.cleanCommands([preview
    ? { id: 'use-classic', ws: 'hub', label: 'Use the Classic AlmostVector', where: 'AlmostVector › Version', words: ['vector', 'old', 'switch', 'engine', 'default'] }
    : { id: 'use-preview', ws: 'hub', label: 'Use the New AlmostVector (Preview)', where: 'AlmostVector › Version', words: ['vector', 'rust', 'try', 'switch', 'engine', 'beta'] }], 'jdvector');
}

/** Switches the AlmostVector tab to the other engine, as switchPdfEngine does for AlmostPDF. -> { ok, reason } */
async function switchVectorEngine(engine) {
  if (engine !== 'preview' && engine !== 'classic') return { ok: false, reason: 'Unknown AlmostVector version' };
  if (engine === 'preview' && !vectorPreviewInstalled()) {
    await showMessage(state.win, { type: 'info', title: 'AlmostVector', buttons: ['OK'], noLink: true, message: 'The new AlmostVector is not installed in this copy of AlmostCAD.', detail: 'The classic AlmostVector stays as it is.' });
    return { ok: false, reason: 'The new AlmostVector is not installed in this copy of AlmostCAD' };
  }
  const open = state.tabs.includes('jdvector');
  if (open && state.vectorEngine === engine) return { ok: true };
  if (!open && hubPrefs.vectorEngine === engine) return { ok: true };
  if (open && !(await closeProgram('jdvector'))) return { ok: false, reason: 'AlmostVector stays as it is' };
  hubPrefs.vectorEngine = engine;
  hubPrefs.enginesChosen = true;
  saveHubPrefs();
  openProgram('jdvector');
  return { ok: true };
}

/** The same over AlmostTakeoff: Use the New AlmostTakeoff (Preview) while the classic one runs, Use the Classic AlmostTakeoff while the preview does. */
function takeoffEngineCommands() {
  const preview = state.takeoffEngine === 'preview';
  return palette.cleanCommands([preview
    ? { id: 'use-classic', ws: 'hub', label: 'Use the Classic AlmostTakeoff', where: 'AlmostTakeoff › Version', words: ['takeoff', 'old', 'switch', 'engine', 'default'] }
    : { id: 'use-preview', ws: 'hub', label: 'Use the New AlmostTakeoff (Preview)', where: 'AlmostTakeoff › Version', words: ['takeoff', 'rust', 'try', 'switch', 'engine', 'beta'] }], 'takeoff');
}

/**
 * Switches the AlmostTakeoff tab to the other engine, as switchPdfEngine does for AlmostPDF (the tab closes the normal way:
 * both keep the person's answers as they go), the choice kept in hub.json (takeoffEngine, takeoffChosen). -> { ok, reason }
 */
async function switchTakeoffEngine(engine) {
  if (engine !== 'preview' && engine !== 'classic') return { ok: false, reason: 'Unknown AlmostTakeoff version' };
  if (engine === 'preview' && !takeoffPreviewInstalled()) {
    await showMessage(state.win, { type: 'info', title: 'AlmostTakeoff', buttons: ['OK'], noLink: true, message: 'The new AlmostTakeoff is not installed in this copy of AlmostCAD.', detail: 'The classic AlmostTakeoff stays as it is.' });
    return { ok: false, reason: 'The new AlmostTakeoff is not installed in this copy of AlmostCAD' };
  }
  const open = state.tabs.includes('takeoff');
  const runs = open ? state.takeoffEngine : hubPrefs.takeoffEngine === 'preview' && takeoffPreviewInstalled() ? 'preview' : 'classic';
  if (runs === engine && (open || hubPrefs.takeoffEngine === engine)) return { ok: true };
  if (open && !(await closeProgram('takeoff'))) return { ok: false, reason: 'AlmostTakeoff stays as it is' };
  hubPrefs.takeoffEngine = engine;
  hubPrefs.takeoffChosen = true;
  saveHubPrefs();
  openProgram('takeoff');
  return { ok: true };
}

/** What the palette picked: a command of the program it was opened over, a program, or a recent file. -> {ok, reason}. */
async function runPaletteItem(item) {
  const kind = String(item.kind || '');
  if (kind === 'program') {
    closePalette({ focus: false });
    if (item.id === 'home') activate('home');
    else if (!openFromHub(String(item.id))) return { ok: false, reason: 'That program cannot open here' };
    return { ok: true };
  }
  if (kind === 'file') {
    const id = String(item.program || '');
    const file = String(item.id || '');
    try {
      closePalette({ focus: false });
      const ok = openFromHub(id, file);
      return ok ? { ok: true } : { ok: false, reason: `${path.basename(file)} could not be opened` };
    } catch (err) {
      return { ok: false, reason: String(err.message || err) };
    }
  }
  if (kind !== 'command') return { ok: false, reason: 'Nothing to run' };
  const program = pal.program;
  // the hub's own commands over AlmostPDF (pdfEngineCommands): run here, not asked of the page
  if (program === 'jdpdf' && String(item.ws || '') === 'hub') {
    const engine = item.id === 'use-preview' ? 'preview' : item.id === 'use-classic' ? 'classic' : '';
    if (!engine) return { ok: false, reason: 'Nothing to run' };
    closePalette({ focus: false });
    return switchPdfEngine(engine);
  }
  if (program === 'jdvector' && String(item.ws || '') === 'hub') {
    const engine = item.id === 'use-preview' ? 'preview' : item.id === 'use-classic' ? 'classic' : '';
    if (!engine) return { ok: false, reason: 'Nothing to run' };
    closePalette({ focus: false });
    return switchVectorEngine(engine);
  }
  if (program === 'takeoff' && String(item.ws || '') === 'hub') {
    const engine = item.id === 'use-preview' ? 'preview' : item.id === 'use-classic' ? 'classic' : '';
    if (!engine) return { ok: false, reason: 'Nothing to run' };
    closePalette({ focus: false });
    return switchTakeoffEngine(engine);
  }
  const ch = palette.PALETTE_CHANNEL[program];
  const v = viewOf(program);
  if (!ch || !v || state.active !== program) return { ok: false, reason: 'That program is not showing any more' };
  closePalette();
  const r = await askPage(v.wc, ch, { kind: 'run', id: String(item.id || ''), ws: String(item.ws || '') }, 15000);
  const res = r.ok && r.value && typeof r.value === 'object' ? r.value : { ok: false, reason: r.reason === 'error' ? String(r.error || 'it failed') : 'the program did not answer' };
  if (res.ok !== false && item.key) {
    hubPrefs.palette = palette.rememberPick(hubPrefs.palette, program, String(item.key));
    saveHubPrefs();
  }
  return res;
}

/** Closes a tab after its program's own save question; its page goes away (JDuctCAM: the server this hub started stops). */
async function closeProgram(id) {
  if (!state.tabs.includes(id) || state.closing) return false;
  state.closing = true;
  try {
    const win = state.win;
    const ok = id === 'jdcad' ? await confirmClose(win) : id === 'jdpdf' ? await confirmClosePdf(win) : id === 'jdvector' ? await confirmCloseVector(win) : true;
    if (!ok || !state.win) return false;
    if (id === 'takeoff') await askRecovery('takeoff', 'discard'); // closed cleanly (its review is kept as it goes)
    const next = hub.withoutTab(state.tabs, id, state.active);
    destroyView(id);
    if (id === 'jductcam') stopJductcam();
    state.tabs = next.tabs;
    activate(next.active);
    return true;
  } finally {
    state.closing = false;
  }
}

function destroyView(id) {
  const v = state.views.get(id);
  if (!v) return;
  state.views.delete(id);
  rejectPending('closed', v.wc);
  if (id === 'jdcad') { state.ready = false; state.dirty = false; }
  if (id === 'jdpdf') { state.pdfReady = false; state.pdfDirty = false; state.pdfEngine = ''; }
  if (id === 'jdvector') { state.vectorReady = false; state.vectorDirty = false; state.vectorEngine = ''; }
  if (id === 'takeoff') { state.takeoffReady = false; state.takeoffEngine = ''; }
  state.programs[id] = { state: '' };
  try { state.win?.contentView.removeChildView(v.view); } catch { /* the window is going */ }
  if (!v.wc.isDestroyed()) v.wc.close();
  pushState();
}

/** One program page in the window, hidden until its tab shows (and, with shown: false, until it is marked shown). */
function makeView(id, url, preload, { shown = true, zoom = true, background = HUB_BG } = {}) {
  // no background throttling: a program keeps working (a long rebuild, an export) while another tab shows
  const view = new WebContentsView({ webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false } });
  view.setBackgroundColor(background);
  view.setVisible(false);
  state.win.contentView.addChildView(view);
  const v = { id, view, wc: view.webContents, title: '', shown };
  state.views.set(id, v);
  const wc = v.wc;
  wc.on('before-input-event', (event, input) => handleShortcut(wc, event, input));
  wc.on('will-attach-webview', (e) => e.preventDefault());
  if (zoom) Promise.resolve(wc.setVisualZoomLevelLimits(1, 1)).catch(() => {}); // the pages handle pinch / ctrl+wheel themselves
  wc.on('render-process-gone', (_e, details) => { onPageGone(id, details).catch((err) => console.error(err)); });
  wc.on('did-fail-load', (_e, code, desc, failedUrl, isMainFrame) => {
    if (isMainFrame && code !== -3) console.error(`${id}: load failed (${code} ${desc}): ${failedUrl}`);
  });
  layout();
  wc.loadURL(url).catch((err) => console.error(`${id}: loadURL failed:`, err.message));
  return v;
}

function createCadView() {
  setProgram('jdcad', 'starting', 'Starting…');
  const v = makeView('jdcad', `${APP_PREFIX}index.html`, path.join(__dirname, 'preload.cjs'));
  const wc = v.wc;
  wc.on('will-navigate', (e, url) => { if (!isAppUrl(url)) e.preventDefault(); });
  wc.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });
  wc.on('did-navigate', () => {
    // a committed main-frame load (reload, devtools F5): the page must announce itself again. Not did-start-navigation:
    // that also fires for navigations we block in will-navigate, which would wrongly mark a healthy page as not ready.
    state.ready = false;
    rejectPending('navigated', wc);
  });
  return v;
}

/** The new AlmostPDF (Rust, WebAssembly) is in this build: dist/almostpdf-rs/ (build.mjs copies it from APDF_WEB_DIR). */
const pdfPreviewInstalled = () => fs.existsSync(path.join(DIST_DIR, 'almostpdf-rs', 'index.html')) && fs.existsSync(path.join(DIST_DIR, 'almostpdf-rs', 'host.html'));

function createPdfView() {
  setProgram('jdpdf', 'starting', 'Starting…');
  // the engine the tab runs: the person's choice (hub.json pdfEngine), the classic one when the new one is not in this build
  state.pdfEngine = hubPrefs.pdfEngine === 'preview' && pdfPreviewInstalled() ? 'preview' : 'classic';
  const page = state.pdfEngine === 'preview' ? 'almostpdf-rs/host.html' : 'jdpdf/index.html';
  const v = makeView('jdpdf', `${APP_PREFIX}${page}`, path.join(__dirname, 'jdpdf-preload.cjs'));
  const wc = v.wc;
  wc.on('will-navigate', (e, url) => { if (!jdpdf.PDF_PAGE.test(url)) e.preventDefault(); });
  // (0.112) a real click or Enter in the tab (input the OS sends, never one the page makes up): a link the person just
  // followed may open its PDF from anywhere (electron/jdpdf.cjs takeGesture)
  wc.on('input-event', (e, i) => { if (i && (i.type === 'mouseUp' || (i.type === 'keyDown' && (i.key === 'Enter' || i.key === ' ')))) state.pdfGesture = Date.now(); });
  wc.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });
  wc.on('did-navigate', () => {
    state.pdfReady = false;
    rejectPending('navigated', wc);
  });
  return v;
}

/** The new AlmostVector (Rust, WebAssembly) is in this build: dist/almostvector-rs/ (build.mjs copies it from AVEC_WEB_DIR). */
const vectorPreviewInstalled = () => fs.existsSync(path.join(DIST_DIR, 'almostvector-rs', 'index.html')) && fs.existsSync(path.join(DIST_DIR, 'almostvector-rs', 'host.html'));

function createVectorView() {
  setProgram('jdvector', 'starting', 'Starting…');
  // the engine the tab runs: the person's choice (hub.json vectorEngine), the classic one when the new one is not in this build
  state.vectorEngine = hubPrefs.vectorEngine === 'preview' && vectorPreviewInstalled() ? 'preview' : 'classic';
  const page = state.vectorEngine === 'preview' ? 'almostvector-rs/host.html' : 'jdvector/index.html';
  const v = makeView('jdvector', `${APP_PREFIX}${page}`, path.join(__dirname, 'jdvector-preload.cjs'));
  const wc = v.wc;
  wc.on('will-navigate', (e, url) => { if (!jdvector.VECTOR_PAGE.test(url)) e.preventDefault(); });
  wc.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });
  wc.on('did-navigate', () => {
    state.vectorReady = false;
    rejectPending('navigated', wc);
  });
  return v;
}

/** The new AlmostTakeoff (Rust, WebAssembly) is in this build: dist/almosttakeoff-rs/ (build.mjs copies it from TKRS_WEB_DIR). */
const takeoffPreviewInstalled = () => fs.existsSync(path.join(DIST_DIR, 'almosttakeoff-rs', 'index.html')) && fs.existsSync(path.join(DIST_DIR, 'almosttakeoff-rs', 'host.html'));

function createTakeoffView() {
  setProgram('takeoff', 'starting', 'Starting…');
  // the engine the tab runs: the person's choice (hub.json takeoffEngine), the classic one when the new one is not in this build;
  // both pages talk through the same bridge (electron/jdtakeoff-preload.cjs)
  state.takeoffEngine = hubPrefs.takeoffEngine === 'preview' && takeoffPreviewInstalled() ? 'preview' : 'classic';
  const page = state.takeoffEngine === 'preview' ? 'almosttakeoff-rs/host.html' : 'jdtakeoff/index.html';
  const v = makeView('takeoff', `${APP_PREFIX}${page}`, path.join(__dirname, 'jdtakeoff-preload.cjs'));
  const wc = v.wc;
  wc.on('will-navigate', (e, url) => { if (!jdtakeoff.TAKEOFF_PAGE.test(url)) e.preventDefault(); });
  wc.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });
  wc.on('did-navigate', () => {
    state.takeoffReady = false;
    rejectPending('navigated', wc);
  });
  return v;
}

/** JDuctCAM answers on its port (its options call is what JDcad's duct tools ask too). */
async function jductcamAnswers(port) {
  const r = await jductcam.jdRequest({ port, method: 'GET', path: '/api/options' }, { timeoutMs: 2500 });
  return !!r.ok;
}

/** userData/jductcam.log: what the JDuctCAM server the hub starts prints (its last line says why it stopped). */
const jductcamLog = () => path.join(app.getPath('userData'), 'jductcam.log');

/** A JDuctCAM start that failed, in plain words (the usual one: no Python where JDcad looked for it). */
function jductcamStartError(err, python, program = '') {
  const msg = String((err && err.message) || err);
  if (program) return `AlmostCAM could not start (${msg})`;
  if ((err && err.code === 'ENOENT') || /ENOENT/.test(msg)) return `Python was not found on this PC (AlmostCAD looked for "${python}").`;
  return msg;
}

/** The new AlmostCAM engine the installer carries ({ exe, root }), or null (the tests point a dev run at a stand-in). */
const camServeProgram = () => jductcam.bundledServe((!app.isPackaged && process.env.JDCAD_ALMOSTCAM_RESOURCES) || process.resourcesPath);

/**
 * (c132) How AlmostCAM starts, from AlmostCAD's own saved settings (never from a page): the engine (Preferences > Duct >
 * AlmostCAM engine; the classic one when the new one is not carried), then a folder on this PC, else the carried program.
 * -> { engine, fellBack?, folder, launch: <jductcam.launch options> } | { engine, missing: true } | { engine, error }
 * (fellBack: the classic engine was picked but this PC has nothing to run it from, so the new one starts instead)
 */
function camStartPlan(cadPrefs, { carriedClassic = true, cadFirst = false } = {}) {
  const serve = camServeProgram();
  let engine = jductcam.camEngineOf(cadPrefs.jductcamEngine, CAM_ENGINE_DEFAULT) === 'preview' && serve ? 'preview' : 'classic';
  const saved = cadFirst ? [cadPrefs.jductcamFolder, hubPrefs.jductcamFolder] : [hubPrefs.jductcamFolder, cadPrefs.jductcamFolder];
  const docs = process.env.JDCAD_DOCUMENTS_DIR || app.getPath('documents');
  // (c136) the classic engine with nothing to run it from on this PC (no AlmostCAM folder, no classic program carried: the
  // home installer on another PC) starts the new engine the installer carries instead of showing nothing
  let fellBack = false;
  if (engine === 'classic' && serve && !jductcam.launchFolder(saved, app.getPath('home'))
      && !(carriedClassic && jductcam.bundledExe((!app.isPackaged && process.env.JDCAD_ALMOSTCAM_RESOURCES) || process.resourcesPath))) {
    engine = 'preview'; fellBack = true;
  }
  if (engine === 'preview') {
    const folder = jductcam.launchFolder(saved, app.getPath('home'), jductcam.PAGE_FILE);
    if (folder) return { engine, fellBack, folder, launch: { serve: serve.exe, root: folder } };
    const f = jductcam.bundledFolders({ userData: app.getPath('userData'), documents: docs });
    fs.mkdirSync(f.data, { recursive: true });
    return { engine, fellBack, folder: null, launch: { serve: serve.exe, root: serve.root, data: f.data, out: f.out, cwd: f.data } };
  }
  const folder = jductcam.launchFolder(saved, app.getPath('home'));
  // the tests point a dev run at a stand-in (JDCAD_ALMOSTCAM_RESOURCES); an installed copy only ever runs its own
  const program = folder || !carriedClassic ? null : jductcam.bundledExe((!app.isPackaged && process.env.JDCAD_ALMOSTCAM_RESOURCES) || process.resourcesPath);
  if (!folder && !program) return { engine, missing: true };
  const py = jductcam.pythonOf(cadPrefs.jductcamPython);
  if (py.error && !program) return { engine, error: py.error };
  const python = py.python || '';
  if (!program) return { engine, folder, python, launch: { folder, python } };
  const env = jductcam.bundledEnv({ userData: app.getPath('userData'), documents: docs });
  fs.mkdirSync(env.JDUCTCAM_DATA_DIR, { recursive: true });
  return { engine, folder: null, python, program, launch: { program, env, cwd: env.JDUCTCAM_DATA_DIR } };
}

/**
 * The JDuctCAM tab: use the server that already runs (Start JDuctCAM.bat), else start one from its folder - or, with no
 * folder on this PC, the program the installer carries (electron/jductcam.cjs bundledExe) - then show it. On the new
 * engine (c132): `almostcam serve` on the folder, else on the carried page (camStartPlan).
 */
function startJductcam() {
  if (state.jductcam.starting) return state.jductcam.starting;
  setProgram('jductcam', 'starting', 'Starting AlmostCAM…');
  const run = (async () => {
    let cadPrefs = {};
    try { cadPrefs = await prefs.get(); } catch { cadPrefs = {}; }
    const port = Number(cadPrefs.jductcamPort) > 0 && Number(cadPrefs.jductcamPort) < 65536 ? Number(cadPrefs.jductcamPort) : 8474;
    state.jductcam.port = port;
    state.jductcam.engine = '';
    if (await jductcamAnswers(port)) return showJductcam(port);
    const plan = camStartPlan(cadPrefs || {});
    if (plan.missing) return setProgram('jductcam', 'missing', 'AlmostCAM was not found on this PC');
    if (plan.error) return setProgram('jductcam', 'error', plan.error);
    if (plan.engine === 'preview') setProgram('jductcam', 'starting', 'Starting AlmostCAM (new engine, preview)…');
    state.jductcam.exit = null;
    let pid = 0;
    try {
      ({ pid } = await jductcam.launch({ ...plan.launch, port, logFile: jductcamLog() }, { onExit: (x) => onJductcamExit(pid, x) }));
      // carried: the classic one-file exe (stopped with its whole tree); the new engine is one process
      Object.assign(state.jductcam, { pid, launched: true, carried: !!plan.program, engine: plan.engine });
    } catch (err) {
      return setProgram('jductcam', 'error', jductcamStartError(err, plan.python || '', plan.program || (plan.engine === 'preview' ? plan.launch.serve : '')));
    }
    for (const t0 = Date.now(); Date.now() - t0 < 25000; await sleep(400)) {
      if (!state.tabs.includes('jductcam')) return undefined; // the tab was closed while it started
      // it stopped on its own (a missing Python module, the port taken): say why at once, not after the wait
      if (state.jductcam.exit) return setProgram('jductcam', 'error', jductcam.stoppedWords('AlmostCAM stopped as it started', state.jductcam.exit));
      if (await jductcamAnswers(port)) return showJductcam(port);
    }
    return setProgram('jductcam', 'error', `AlmostCAM did not answer on port ${port}`);
  })()
    .catch((err) => setProgram('jductcam', 'error', String((err && err.message) || err)))
    .finally(() => { state.jductcam.starting = null; });
  state.jductcam.starting = run;
  return run;
}

/** The server the hub started stopped on its own (not by closing its tab): its tab says so, with what it printed last. */
function onJductcamExit(pid, x) {
  const j = state.jductcam;
  if (!pid || j.pid !== pid) return; // the hub stopped it (stopJductcam forgets the pid first), or an older run
  Object.assign(j, { pid: 0, launched: false, carried: false, engine: '', exit: x || {} });
  if (!viewOf('jductcam')) return; // still starting: the start loop reports it
  destroyView('jductcam');
  setProgram('jductcam', 'stopped', jductcam.stoppedWords('AlmostCAM stopped', j.exit));
}

function showJductcam(port) {
  if (!state.win || !state.tabs.includes('jductcam')) return;
  if (!viewOf('jductcam')) {
    // white under the page, as in a web browser (the page was made there); hidden until it has loaded, so the
    // "Starting JDuctCAM…" panel stays up instead of a blank tab
    const v = makeView('jductcam', `http://127.0.0.1:${port}/`, path.join(__dirname, 'jductcam-preload.cjs'), { zoom: false, shown: false, background: '#ffffff' });
    const wc = v.wc;
    wc.once('did-finish-load', () => {
      if (wc.isDestroyed()) return;
      v.shown = true;
      setProgram('jductcam', 'running');
      layout();
      if (state.active === 'jductcam') wc.focus();
    });
    wc.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
      if (!isMainFrame || code === -3 || v.shown || !viewOf('jductcam')) return;
      destroyView('jductcam');
      setProgram('jductcam', 'error', `AlmostCAM's page did not load (${desc || code}).`);
    });
    wc.on('will-navigate', (e, url) => {
      if (isJductcamPage(url)) return;
      e.preventDefault();
      openExternalSafe(url);
    });
    wc.setWindowOpenHandler(({ url }) => {
      // its own pages (the first-cut checklist) open in a window of their own; anything else goes to the web browser
      if (isJductcamPage(url)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 1000, height: 800, autoHideMenuBar: true, icon: windowIcon(), backgroundColor: '#ffffff',
            webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
          },
        };
      }
      openExternalSafe(url);
      return { action: 'deny' };
    });
    wc.on('page-title-updated', (_e, title) => {
      v.title = String(title || '').slice(0, 200);
      if (state.active === 'jductcam') updateTitle();
    });
    return; // 'running' once its page has loaded (above)
  }
  const v = viewOf('jductcam');
  if (!v.shown) return;
  setProgram('jductcam', 'running');
  layout();
  if (state.active === 'jductcam') v.wc.focus();
}

/** Stops the JDuctCAM server this hub started (one Start JDuctCAM.bat started keeps running). */
function stopJductcam() {
  const j = state.jductcam;
  const pid = j.launched ? j.pid : 0;
  const tree = !!j.carried;
  Object.assign(j, { pid: 0, launched: false, carried: false, engine: '' }); // first: its exit is then not taken for a crash (onJductcamExit)
  if (pid) jductcam.stopProcess(pid, { tree }); // the carried program: its whole tree (a one-file exe runs as two processes)
}

// ── what JD Takeoff sends on: a takeoff to JDcad's TAKEOFF workspace, a job to JDuctCAM ──

/** JDcad opens a takeoff file in its TAKEOFF workspace (its tab comes to the front). -> { ok, ... } | { ok: false, error } */
async function sendTakeoffToCad(file, opts = null) {
  openProgram('jdcad');
  // refused or not done: back to JD Takeoff's tab, where it was sent from and where it says why
  const back = (r) => { openProgram('takeoff'); return r; };
  if (!state.ready && !(await ensureCad())) return back({ ok: false, error: 'AlmostCAD did not start' });
  // (the step bar's send: wait = the answer comes after AlmostCAD's own question is answered and the takeoff is open - a
  // person's answer takes longer than two minutes; shopDrawing = AlmostCAD goes on to make the auto shop drawing)
  const wait = !!(opts && opts.wait);
  const r = await askPage(cadWc(), 'host:open-takeoff', opts ? { file, opts } : file, wait ? 600000 : 120000);
  if (r.ok) return { ok: true, ...(r.value && typeof r.value === 'object' ? r.value : {}) };
  if (r.reason === 'error') return back({ ok: false, error: r.error || 'AlmostCAD could not open it' });
  if (r.reason === 'timeout') return back({ ok: false, error: wait ? 'AlmostCAD did not open it in 10 minutes' : 'AlmostCAD did not open it in 2 minutes' });
  return back({ ok: false, error: 'AlmostCAD is not ready (its tab is closed or reloading)' });
}

/**
 * A job for JDuctCAM: its server is started when it is not running (its tab opens), the job is read by JDuctCAM's own
 * import (every piece checked, nothing cut) and saved under `name` (" 2", " 3"... when the name is taken), then its tab
 * shows and opens the job (JDuctCAM asks first when it has unsaved changes). -> { ok, name, items_total, items_ok,
 * item_errors, items_asked, opened } | { ok: false, error }
 */
/** Jobs sent to AlmostCAM in this run (newest first): Home's Activity lists them. */
const hubSends = [];
async function sendToJductcam({ name, doc }) {
  let port = state.jductcam.port;
  if (!(await jductcamAnswers(port))) {
    ensureTab('jductcam');
    if (state.jductcam.starting) await state.jductcam.starting;
    port = state.jductcam.port;
    if (!(await jductcamAnswers(port))) {
      const p = state.programs.jductcam || {};
      return { ok: false, error: p.detail || 'AlmostCAM is not running on this PC' };
    }
  }
  const imp = await jductcam.jdRequest({ port, method: 'POST', path: '/api/jobs/import', body: doc }, { timeoutMs: 120000 });
  if (!imp.ok || !imp.json || typeof imp.json.doc !== 'object') return { ok: false, error: `AlmostCAM did not read the job: ${imp.json?.error || imp.error || imp.text || `HTTP ${imp.status}`}` };
  let saved = null;
  for (let n = 1; n <= 30 && !saved; n++) {
    const nm = jdtakeoff.jductcamJobName(name, n);
    const r = await jductcam.jdRequest({ port, method: 'POST', path: '/api/jobs/save', body: { name: nm, doc: imp.json.doc, overwrite: false } }, { timeoutMs: 60000 });
    if (r.ok) saved = r.json?.name || nm;
    else if (r.status !== 409) return { ok: false, error: `AlmostCAM did not save the job: ${r.json?.error || r.error || `HTTP ${r.status}`}` };
  }
  if (!saved) return { ok: false, error: `AlmostCAM already has 30 jobs named "${name}"` };
  hubSends.unshift({ name: saved, time: Date.now() }); // Home's Activity shows it (this run only)
  hubSends.length = Math.min(hubSends.length, 20);
  openProgram('jductcam');
  let opened = false;
  for (let t0 = Date.now(); Date.now() - t0 < 20000 && !opened; await sleep(300)) {
    const v = viewOf('jductcam');
    if (!v || !v.shown || v.wc.isLoading()) continue;
    let r = 'no';
    try {
      // its own page opens it the way FILE > OPEN does (its unsaved-changes question included)
      r = await v.wc.executeJavaScript(`(() => { const F = window.JDJF; if (!F || typeof F.openJob !== 'function') return 'no'; const c = window.__jd; if (!c) return 'later'; F.openJob(c, ${JSON.stringify(saved)}); return 'ok'; })()`);
    } catch { r = 'no'; }
    if (r === 'ok') opened = true;
    else if (r !== 'later') break; // an older JDuctCAM: the job is in its list (FILE > OPEN)
  }
  const j = imp.json;
  return {
    ok: true, name: saved, opened: !!opened, items_total: Number(j.items_total) || 0, items_ok: Number(j.items_ok) || 0,
    item_errors: Array.isArray(j.item_errors) ? j.item_errors.length : 0, items_asked: Number(j.items_asked) || 0,
  };
}

/** A program page's process died (WebAssembly out of memory is the likely cause for JDcad): offer a reload. */
async function onPageGone(id, details) {
  const v = state.views.get(id);
  if (!v) return;
  if (id === 'jdcad') state.ready = false;
  if (id === 'jdpdf') state.pdfReady = false;
  if (id === 'jdvector') state.vectorReady = false;
  if (id === 'takeoff') state.takeoffReady = false;
  rejectPending('gone', v.wc);
  if (details.reason === 'clean-exit' || !state.win || state.win.isDestroyed()) return;
  if (id === 'jductcam') {
    if (!v.wc.isDestroyed()) v.wc.reload();
    return;
  }
  const name = hub.nameOf(id);
  setProgram(id, 'error', 'Stopped unexpectedly');
  const r = await showMessage(state.win, {
    type: 'error', title: name, buttons: ['Reload', 'Close the tab'], defaultId: 0, cancelId: 1, noLink: true,
    message: `The ${name} tab stopped unexpectedly.`,
    detail: `Reason: ${details.reason}.${id === 'jdcad' ? ' Reloading restores any autosaved work.' : ''}`,
  });
  if (v.wc.isDestroyed()) return;
  if (r.response === 0) {
    setProgram(id, 'starting', 'Starting…');
    v.wc.reload();
  } else {
    const next = hub.withoutTab(state.tabs, id, state.active);
    destroyView(id);
    state.tabs = next.tabs;
    activate(next.active);
  }
}

// ── window.prompt() for the JDuctCAM tab: a small JDcad dialog while its page waits ──
const prompts = new Map(); // prompt window webContents id -> { args, answer(value) }

function showPrompt(args) {
  return new Promise((resolve) => {
    const win = state.win;
    const p = new BrowserWindow({
      parent: win && !win.isDestroyed() ? win : undefined, modal: !!win, width: 460, height: 150, resizable: false,
      minimizable: false, maximizable: false, fullscreenable: false, show: false, title: 'AlmostCAM', autoHideMenuBar: true,
      useContentSize: true, backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0f16' : '#fafbfc', icon: windowIcon(), // = --panel-solid
      webPreferences: { preload: path.join(__dirname, 'prompt-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    p.setMenu(null);
    const id = p.webContents.id;
    let done = false;
    const answer = (value) => {
      if (done) return;
      done = true;
      prompts.delete(id);
      resolve(value);
      if (!p.isDestroyed()) p.destroy();
    };
    prompts.set(id, { args, answer });
    p.webContents.on('will-navigate', (e) => e.preventDefault());
    p.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    p.once('ready-to-show', () => p.show());
    p.on('closed', () => answer(null));
    p.loadURL(`${APP_PREFIX}prompt.html`).catch(() => answer(null));
  });
}

/** Each program asks about its own unsaved work (its tab shows while it asks): true when all may close. */
async function askProgramsToClose(win) {
  if (cadWc() && !(await confirmClose(win))) return false;
  if (pdfWc() && !(await confirmClosePdf(win))) return false;
  if (vectorWc() && !(await confirmCloseVector(win))) return false;
  // AlmostTakeoff keeps its review as it goes: a clean close leaves no recovery copy behind
  if (takeoffWc()) await askRecovery('takeoff', 'discard');
  return true;
}

function createHubWindow() {
  const saved = loadWindowState();
  const bounds = initialBounds(saved);
  const win = new BrowserWindow({
    ...bounds,
    minWidth: Math.min(900, bounds.width),
    minHeight: Math.min(600, bounds.height),
    show: false,
    title: 'AlmostCAD',
    backgroundColor: HUB_BG,
    autoHideMenuBar: true, // the programs draw their own menus
    icon: windowIcon(),
    titleBarStyle: 'hidden', // the tab strip is the title bar; Windows draws the caption buttons over its right end
    titleBarOverlay: overlayColors(),
    webPreferences: {
      preload: path.join(__dirname, 'hub-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  state.win = win;
  state.hubReady = false;
  state.closeApproved = false;
  if (saved?.maximized) win.maximize();
  if (SMOKE) {
    const showTimer = setTimeout(() => { if (!win.isDestroyed()) win.show(); }, 10000);
    win.once('ready-to-show', () => {
      clearTimeout(showTimer);
      win.show();
    });
  }
  win.on('page-title-updated', (e) => e.preventDefault()); // the title follows the tab that shows

  let saveTimer;
  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveWindowState(win), 500);
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, scheduleSave);
  for (const ev of ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen']) win.on(ev, layout);

  win.on('close', (e) => {
    if (state.closeApproved) {
      clearTimeout(saveTimer);
      saveWindowState(win);
      return;
    }
    e.preventDefault();
    if (state.closing) return;
    state.closing = true;
    askProgramsToClose(win)
      .then((ok) => {
        if (ok && !win.isDestroyed()) {
          state.closeApproved = true;
          win.close();
        }
      })
      .catch((err) => console.error('close flow failed:', err))
      .finally(() => { state.closing = false; });
  });
  win.on('closed', () => {
    rejectPending('closed');
    stopJductcam();
    state.win = null;
    // the window is the app: what else is open goes with it (JDuctCAM's own windows such as its checklist, a prompt, the
    // loading screen), else a window left behind keeps the app running with no main window and blocks the next start
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.destroy();
    if (!SMOKE) app.quit();
  });

  const wc = win.webContents;
  wc.on('before-input-event', (event, input) => handleShortcut(wc, event, input));
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('will-attach-webview', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  Promise.resolve(wc.setVisualZoomLevelLimits(1, 1)).catch(() => {});
  wc.on('did-navigate', () => { state.hubReady = false; });
  wc.on('render-process-gone', (_e, details) => {
    state.hubReady = false;
    if (details.reason !== 'clean-exit' && !win.isDestroyed()) wc.reload();
  });
  nativeTheme.on('updated', () => {
    if (!win.isDestroyed()) {
      try { win.setTitleBarOverlay(overlayColors()); } catch { /* not every platform has the overlay */ }
    }
  });
  win.loadURL(`${APP_PREFIX}hub.html`).catch((err) => console.error('hub loadURL failed:', err.message));
  return win;
}

// ───────────────────────────── updates ─────────────────────────────

let upd = null; // the update controller (status 'off' in a dev run)
const updateMemo = () => hubPrefs.update;
function saveUpdateMemo(m) {
  hubPrefs.update = updates.cleanUpdateMemo(m);
  saveHubPrefs();
}

/**
 * The electron-updater instance for this copy: the installed JDcad reads resources/app-update.yml (written by
 * tools/build-installer.mjs). A dev run cannot update itself, except in tests with JDCAD_UPDATE_TEST_FEED=<url>: then
 * a real NsisUpdater checks and downloads from that address and "installing" writes userData/update-test-install.json
 * and quits (nothing is run).
 */
function makeUpdater() {
  const test = !app.isPackaged && process.env.JDCAD_UPDATE_TEST_FEED ? process.env.JDCAD_UPDATE_TEST_FEED : '';
  if (SMOKE || (!app.isPackaged && !test)) return { off: 'Updates come with the installed AlmostCAD (this copy runs from its source).' };
  if (process.platform !== 'win32' && !test) return { off: 'Updates are for AlmostCAD on Windows.' };
  const eu = require(path.join(DIST_DIR, 'main', 'electron-updater.cjs'));
  if (test) {
    const feed = updates.cleanFeed(test).url;
    const yml = path.join(app.getPath('userData'), 'dev-app-update.yml');
    fs.writeFileSync(yml, `provider: generic\nurl: ${feed}\nuseMultipleRangeRequest: false\nupdaterCacheDirName: jdcad-updater-test\n`);
    const u = new eu.NsisUpdater({ provider: 'generic', url: feed, useMultipleRangeRequest: false });
    u.forceDevUpdateConfig = true;
    u.updateConfigPath = yml;
    u.quitAndInstall = (isSilent, runAfter) => {
      fs.writeFileSync(path.join(app.getPath('userData'), 'update-test-install.json'), JSON.stringify({ version: upd.view().version, isSilent, runAfter }));
      setImmediate(() => app.quit());
    };
    // (0.77.0) the update suite's first automatic check later than 10 s (JDCAD_UPDATE_TEST_DELAY_MS), test feed only
    const firstDelay = Number(process.env.JDCAD_UPDATE_TEST_DELAY_MS) || 0;
    return { updater: u, builtin: feed, firstDelay };
  }
  let builtin = '';
  try { builtin = updates.builtinFeed(fs.readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8')); } catch { builtin = ''; }
  return { updater: eu.autoUpdater, builtin };
}

/** Before a different version than last time runs: its settings files are copied to userData/backups/<old version>/. */
function backupSettingsOnNewVersion() {
  const last = hubPrefs.update.lastVersion;
  const now = app.getVersion();
  if (last === now) return;
  try {
    const dir = updates.backupSettings(app.getPath('userData'), last, now);
    if (dir) console.log(`settings of ${last} kept in ${dir}`);
  } catch (err) {
    console.error('settings backup:', err.message);
  }
  saveUpdateMemo({ ...hubPrefs.update, lastVersion: now });
}

function startUpdates() {
  let made;
  try {
    made = makeUpdater();
  } catch (err) {
    console.error('updates:', err); // JDcad itself always starts; only its updates are off
    made = { off: `Updates could not start: ${err.message}` };
  }
  const { updater, builtin, off, firstDelay } = made;
  upd = updates.createUpdates({
    updater, builtin, off, firstDelay,
    installed: app.getVersion(),
    readSettings: async () => updates.updateSettings(await prefs.get()),
    memo: updateMemo,
    saveMemo: saveUpdateMemo,
    canInstall: async () => !!state.win && !state.win.isDestroyed() && !state.closing && (await askProgramsToClose(state.win)),
    beforeInstall: () => {
      state.closeApproved = true; // the window closes without asking again: every program has just answered
      stopJductcam();
    },
    onChange: () => pushState(),
    log: off ? null : updates.fileLogger(path.join(app.getPath('userData'), 'update.log')),
  });
  upd.start();
}

// ───────────────────────────── IPC ─────────────────────────────

let recents; // JsonFile instances, created once userData is final
let prefs;
const sameFile = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Only the JDcad tab's own app:// page may use JDcad's channels. */
function isTrusted(event) {
  const wc = cadWc();
  if (!wc || event.sender !== wc) return false;
  return isAppUrl(event.senderFrame ? event.senderFrame.url : event.sender.getURL());
}

/** Only the palette's own page (app://jdcad/palette.html in its view) may use the palette's channels. */
function isPalettePage(event) {
  if (!pal.wc || pal.wc.isDestroyed() || event.sender !== pal.wc) return false;
  return String(event.senderFrame ? event.senderFrame.url : event.sender.getURL()).startsWith(`${APP_PREFIX}palette.html`);
}

/** Only the hub page (the window's own app://jdcad/hub.html) may use the hub's channels. */
function isHubPage(event) {
  const win = state.win;
  if (!win || win.isDestroyed() || event.sender !== win.webContents) return false;
  return String(event.senderFrame ? event.senderFrame.url : event.sender.getURL()).startsWith(`${APP_PREFIX}hub.html`);
}

function handleHub(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isHubPage(event)) throw new Error(`${channel}: untrusted sender`);
    return fn(event, ...args);
  });
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrusted(event)) throw new Error(`${channel}: untrusted sender`);
    return fn(event, ...args);
  });
}

const parentOf = (event) => BrowserWindow.fromWebContents(event.sender) || state.win;
const autosaveDir = () => path.join(app.getPath('userData'), 'autosave');
/** AlmostCAD's recovery copies (userData/autosave, electron/recovery.cjs). */
const cadRecovery = () => new RecoveryStore(autosaveDir(), { ext: DESIGN_EXT, oldExts: [OLD_DESIGN_EXT], writeAtomic: writeFileAtomic });

async function readText(file) {
  const buf = await readLimited(file);
  // --- 0.113.0 c114i --- a mesh that may be binary (STL) or is a zip (3MF) goes to the page as bytes (src/io/formats.js)
  if (/\.(stl|3mf)$/i.test(file)) return { path: file, name: path.basename(file), bytes: toU8(buf) };
  return { path: file, name: path.basename(file), text: stripBOM(buf.toString('utf8')) };
}

/** Writes `data` to a file the user chose or the renderer named, remembering it for smoke mode. */
async function writeUserFile(file, data) {
  await writeFileAtomic(file, data);
  noteWritten(file);
}

/** Automation writes: refuse to replace an existing file unless asked; create missing folders. */
async function writeNewFile(file, data, overwrite) {
  if (!overwrite && fs.existsSync(file)) throw new Error(`${file} already exists (overwrite replaces it)`);
  try {
    await fsp.mkdir(path.dirname(file), { recursive: true });
  } catch (err) {
    throw writeError(err, file);
  }
  await writeUserFile(file, data);
}

// ───────────────────────────── AI control ─────────────────────────────

let ai = null; // automation.createAutomationServer(...)
/** home | work (electron/edition.cjs): a work copy never lets cloud AI in - no endpoint, no bridge script, Claude Desktop left alone. */
const FEATURES = edition.features(edition.editionOf(edition.readPackage(app.getAppPath()), process.env));
const automationFile = () => path.join(app.getPath('userData'), 'automation.json');
const bridgeScript = () => path.join(app.getPath('userData'), 'mcp', 'jdcad-mcp.cjs');
const bridgeSource = () => path.join(DIST_DIR, 'mcp', 'jdcad-mcp.cjs');

/** Claude asks for JDcad while its tab is closed: the tab opens (and shows) and the call waits for it to be ready. */
async function ensureCad(timeoutMs = 90000) {
  if (!cadWc()) openProgram('jdcad');
  for (const t0 = Date.now(); !state.ready && Date.now() - t0 < timeoutMs; await sleep(200)) { /* AlmostCAD is starting */ }
  return state.ready;
}

/** One tool call, answered by the JDcad page (app.automation.call). Claude works in JDcad: its tab comes to the front. */
async function callRenderer(method, params) {
  if (state.win && state.active !== 'jdcad') openProgram('jdcad');
  if (!state.ready) await ensureCad();
  const r = await askRendererWith(cadWc(), 'automation:call', { method, params }, AUTOMATION_TIMEOUT_MS);
  if (r.ok) return r.value && typeof r.value === 'object' ? r.value : { ok: false, error: 'no answer from AlmostCAD' };
  if (r.reason === 'error') return { ok: false, error: r.error || 'AlmostCAD failed' };
  if (r.reason === 'timeout') return { ok: false, error: 'AlmostCAD did not finish in 10 minutes' };
  return { ok: false, error: 'AlmostCAD is not ready (its tab is closed or reloading); try again in a moment' };
}

/** An AI app asks for AlmostTakeoff while its tab is closed: the tab opens (and shows) and the call waits for its page. */
async function ensureTakeoff(timeoutMs = 60000) {
  if (!takeoffWc()) openProgram('takeoff');
  for (const t0 = Date.now(); !state.takeoffReady && Date.now() - t0 < timeoutMs; await sleep(200)) { /* AlmostTakeoff is starting */ }
  return !!takeoffWc() && state.takeoffReady;
}

/**
 * One call of the MCP tool `almosttakeoff` (electron/takeoffcall.cjs: the work edition and the file `open` names are decided
 * there, before the page is touched; ui/automation.js answers in the page).
 */
const callTakeoff = takeoffCall.createTakeoffCall({
  features: FEATURES,
  workWords: edition.WORK_WORDS,
  askPage: (wc, channel, payload, ms) => askPage(wc, channel, payload, ms),
  takeoffWc: () => takeoffWc(),
  ensureTakeoff: (ms) => ensureTakeoff(ms),
  showTakeoff: () => { if (state.win && state.active !== 'takeoff') openProgram('takeoff'); },
});

/** (0.89.0) An AI app asks for AlmostPDF while its tab is closed: the tab opens (and shows) and the call waits for its page. */
async function ensurePdf(timeoutMs = 60000) {
  if (!pdfWc()) openProgram('jdpdf');
  for (const t0 = Date.now(); !state.pdfReady && Date.now() - t0 < timeoutMs; await sleep(200)) { /* AlmostPDF is starting */ }
  return !!pdfWc() && state.pdfReady;
}

/**
 * One call of the MCP tool `almostpdf` (electron/pdfcall.cjs: the work edition and the path are decided there, before the
 * page is told anything; AlmostPDF's src/ui/automation.js answers in the page).
 */
const callPdf = pdfCall.createPdfCall({
  features: FEATURES,
  workWords: edition.WORK_WORDS,
  askPage: (wc, channel, payload, ms) => askPage(wc, channel, payload, ms),
  pdfWc: () => pdfWc(),
  ensurePdf: (ms) => ensurePdf(ms),
  showPdf: () => { if (state.win && state.active !== 'jdpdf') openProgram('jdpdf'); },
  grant: (file, how) => (how === 'write' ? jdpdfApi?.grantWrite(file) : jdpdfApi?.grantFile(file)),
});

/** An AI app asks for AlmostVector while its tab is closed: the tab opens (and shows) and the call waits for its page. */
async function ensureVector(timeoutMs = 60000) {
  if (!vectorWc()) openProgram('jdvector');
  for (const t0 = Date.now(); !state.vectorReady && Date.now() - t0 < timeoutMs; await sleep(200)) { /* AlmostVector is starting */ }
  return !!vectorWc() && state.vectorReady;
}

/**
 * One call of the MCP tool `almostvector` (electron/vectorcall.cjs: the work edition, the engine and the paths are decided there,
 * before the page is told anything; the new AlmostVector's host page answers, src/almostvector-rs/ai.js).
 */
const callVector = vectorCall.createVectorCall({
  features: FEATURES,
  workWords: edition.WORK_WORDS,
  // the engine the open tab runs, else the one it opens on (the new one only when this build has it)
  engine: () => (state.tabs.includes('jdvector') && state.vectorEngine ? state.vectorEngine : hubPrefs.vectorEngine === 'preview' && vectorPreviewInstalled() ? 'preview' : 'classic'),
  askPage: (wc, channel, payload, ms) => askPage(wc, channel, payload, ms),
  vectorWc: () => vectorWc(),
  ensureVector: (ms) => ensureVector(ms),
  showVector: () => { if (state.win && state.active !== 'jdvector') openProgram('jdvector'); },
  grant: (file) => jdvectorApi?.grantFile(file),
  grantExport: (file) => jdvectorApi?.grantExport(file),
});

/**
 * (0.90.0) The drawing_sheet tool's read_spec: AlmostCAD's Read Spec reads a spec PDF for an AI app only through the path check
 * AlmostPDF's own open has (pdfcall.cjs gate); then the file's bytes go to the page with the call - the page never reads a path an AI names.
 */
async function callSpec(params) {
  const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
  const g = await callPdf.gate(p.path);
  if (!g.ok) return g;
  let bytes;
  try { bytes = await fsp.readFile(g.file); } catch (err) { return { ok: false, error: `AlmostCAD could not read ${g.file}: ${err.message}` }; }
  return callRenderer('drawing_sheet', { ...p, path: g.file, bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) });
}

/** Starts the endpoint (unless the user turned AI control off) and refreshes the bridge script in userData. */
async function initAutomation() {
  if (!FEATURES.cloudAi) {
    console.log('AI control: switched off in the work version (nothing listens; Claude Desktop is left alone)');
    return;
  }
  ai = automation.createAutomationServer({
    file: automationFile(),
    version: app.getVersion(),
    // ready when JDcad answers, and also while its tab is closed (the call opens it); not while it is starting
    isReady: () => !!(state.win && !state.win.isDestroyed() && (state.ready || !cadWc())),
    call: (method, params) => (method === 'almosttakeoff' ? callTakeoff(params) : method === 'almostpdf' ? callPdf(params) : method === 'almostvector' ? callVector(params)
      : method === 'drawing_sheet' && params?.action === 'read_spec' ? callSpec(params) : callRenderer(method, params)),
    exe: app.isPackaged ? process.execPath : null,
  });
  try {
    if (fs.existsSync(bridgeSource())) await automation.installBridgeScript(bridgeSource(), bridgeScript());
    // (0.85.0) the program beside the bridge: another AI app may run the bridge with Node.js, and then this is how it
    // starts AlmostCAD when it is closed (automation.json goes away when AlmostCAD quits)
    if (app.isPackaged) await automation.writeAtomic(path.join(path.dirname(bridgeScript()), 'app.json'), JSON.stringify({ exe: process.execPath, version: app.getVersion() }, null, 2));
  } catch (err) {
    console.error('AI control: could not install the bridge script:', err.message);
  }
  let on = true;
  try { const pp = await prefs.get(); on = pp.aiControl !== false; toolsOffer = automation.toolsOfferOf(pp); } catch { on = true; }
  try {
    if (on) await ai.start(); else await ai.stop();
  } catch (err) {
    console.error('AI control: could not start:', err.message);
  }
  // an installed copy that moved (JDCAD -> AlmostCAD): Claude Desktop's 'jdcad' entry is pointed at the new exe and script
  if (app.isPackaged || process.env.JDCAD_REFRESH_CLAUDE_CONFIG === '1') {
    try {
      const r = await automation.refreshClaudeEntries({ enabled: on, files: claudeConfigFiles(), entry: bridgeConfig() });
      for (const x of r) console.log(x.error ? `AI control: ${x.file} was not updated: ${x.error}` : `AI control: ${x.file} now points at ${bridgeConfig().command}`);
    } catch (err) {
      console.error('AI control: could not refresh the Claude Desktop entry:', err.message);
    }
  }
}

/** (0.118.0) Preferences > AI Control > Tools Offered, as the bridge entry carries it ({ tools, short }). */
let toolsOffer = { tools: null, short: false };

/** What Claude Desktop needs to start the bridge. */
function bridgeConfig() {
  const launchArgs = app.isPackaged ? [] : [app.getAppPath()];
  return automation.bridgeEntry({ exe: process.execPath, script: bridgeScript(), infoFile: automationFile(), launchArgs, tools: toolsOffer.tools, short: toolsOffer.short });
}

function claudeConfigFiles() {
  return automation.claudeConfigCandidates({ appData: app.getPath('appData'), localAppData: process.env.LOCALAPPDATA, platform: process.platform });
}

function automationStatus() {
  if (!FEATURES.cloudAi) return { available: false, locked: true, enabled: false, edition: FEATURES.edition, reason: edition.WORK_WORDS };
  const entry = bridgeConfig();
  const files = claudeConfigFiles();
  return {
    available: !!ai,
    ...(ai ? ai.status() : { enabled: false }),
    bridge: { script: bridgeScript(), installed: fs.existsSync(bridgeScript()), command: entry.command },
    claude: files.map((f) => ({ file: f, exists: fs.existsSync(f), folder: fs.existsSync(path.dirname(f)), added: automation.hasEntry(f, entry) })),
    offer: { tools: toolsOffer.tools, short: toolsOffer.short, env: { JDCAD_TOOLS: entry.env.JDCAD_TOOLS || null, JDCAD_SHORT_INSTRUCTIONS: entry.env.JDCAD_SHORT_INSTRUCTIONS || null } },
  };
}

/** Adds JDCAD to Claude Desktop's config (every install found; the standard location when none is). */
async function installInClaude() {
  if (!FEATURES.cloudAi) throw new Error(edition.WORK_WORDS);
  if (!fs.existsSync(bridgeScript())) {
    if (!fs.existsSync(bridgeSource())) throw new Error('The bridge script is missing from this AlmostCAD build');
    await automation.installBridgeScript(bridgeSource(), bridgeScript());
  }
  const entry = bridgeConfig();
  const files = claudeConfigFiles();
  const targets = files.filter((f) => fs.existsSync(path.dirname(f)));
  if (!targets.length && files[0]) targets.push(files[0]);
  const results = [];
  for (const f of targets) results.push(await automation.addToClaudeConfig(f, entry));
  return { results, entry, status: automationStatus() };
}

/** printToPDF of an HTML string in a locked-down hidden window (no JS, no node, no navigation). */
async function renderPdf(html, { landscape, pageSize, printBackground, preferCSSPageSize, margins, outline }) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'jdcad-print-'));
  const file = path.join(dir, 'print.html'); // a file, not a data: URL, which Chromium caps at about 2 MB
  await fsp.writeFile(file, html, 'utf8');
  const win = new BrowserWindow({
    show: false, width: 1200, height: 900,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, spellcheck: false },
  });
  try {
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await win.loadFile(file);
    const options = { landscape, pageSize, printBackground, preferCSSPageSize };
    if (margins) options.margins = margins;
    const pdf = await win.webContents.printToPDF(options);
    // (0.67.0) a drawing's PDF bookmarked by sheet: one bookmark a page, added after (Chromium writes an outline only into
    // a tagged PDF, five times the size)
    return Array.isArray(outline) && outline.length ? addOutline(pdf, outline) : pdf;
  } finally {
    win.destroy();
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** (0.67.0) A PDF's bookmarks from the renderer: a title a page (words only, kept short), or null. */
function outlineOf(v) {
  if (!Array.isArray(v) || !v.length) return null;
  return v.slice(0, 5000).map((t) => String(t ?? '').replace(/[\u0000-\u001f]+/g, ' ').slice(0, 200));
}

/** Inches-based margins {top,right,bottom,left} from the renderer, or undefined. */
function cleanMargins(m) {
  if (!m || typeof m !== 'object') return undefined;
  const out = {};
  for (const k of ['top', 'right', 'bottom', 'left']) if (Number.isFinite(m[k]) && m[k] >= 0) out[k] = m[k];
  return Object.keys(out).length ? out : undefined;
}

function registerIpc() {
  recents = new JsonFile(path.join(app.getPath('userData'), 'recent.json'), []);
  prefs = new JsonFile(path.join(app.getPath('userData'), 'prefs.json'), {});

  // ── files ──
  handle('file:open', async (e, o) => {
    const opts = obj(o);
    const r = await showOpen(parentOf(e), { title: 'Open', properties: ['openFile'], filters: cleanFilters(opts.filters, [OPEN_FILTER, ALL_FILTER]) });
    return r.canceled || !r.filePaths[0] ? null : readText(r.filePaths[0]);
  });

  handle('file:openPath', async (e, p) => {
    const file = assertAbsPath(p);
    try {
      return await readText(file);
    } catch (err) {
      if (err.code === 'ENOENT') await recents.update((l) => cleanRecent(l).filter((x) => !sameFile(x.path, file))).catch(() => {}); // dead recent entry
      throw err;
    }
  });

  handle('file:save', async (e, o) => {
    const { path: p, text } = obj(o);
    const file = assertAbsPath(p);
    await writeUserFile(file, assertString(text, 'text'));
    return { path: file };
  });

  handle('file:saveAs', async (e, o) => {
    const opts = obj(o);
    const text = assertString(opts.text, 'text');
    const r = await showSave(parentOf(e), {
      title: 'Save As', defaultPath: safeDefaultName(opts.defaultName, `Untitled${DESIGN_EXT}`), filters: cleanFilters(opts.filters, [DESIGN_FILTER, ALL_FILTER]),
    });
    if (r.canceled || !r.filePath) return null;
    await writeUserFile(r.filePath, text);
    return { path: r.filePath, name: path.basename(r.filePath) };
  });

  handle('file:export', async (e, o) => {
    const opts = obj(o);
    const data = toWritable(opts.data);
    const r = await showSave(parentOf(e), {
      title: 'Export', defaultPath: safeDefaultName(opts.defaultName, 'export'), filters: cleanFilters(opts.filters, [ALL_FILTER]),
    });
    if (r.canceled || !r.filePath) return null;
    await writeUserFile(r.filePath, data);
    return r.filePath;
  });

  // a folder the user picks (the fab package's job folder goes in it)
  handle('file:pickFolder', async (e, o) => {
    const opts = obj(o);
    if (SMOKE) return SMOKE_TMP;
    const def = typeof opts.defaultPath === 'string' && path.isAbsolute(opts.defaultPath) ? opts.defaultPath : app.getPath('documents');
    const r = await withParent((...a) => dialog.showOpenDialog(...a), parentOf(e), {
      title: typeof opts.title === 'string' ? opts.title.slice(0, 200) : 'Choose a folder', defaultPath: def,
      properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
  handle('file:exists', async (e, p) => fs.existsSync(assertAbsPath(p)));

  // automation (AI control): write a file the renderer names, no dialog; an existing file needs overwrite
  handle('file:write', async (e, o) => {
    const opts = obj(o);
    const file = assertAbsPath(opts.path);
    const data = toWritable(opts.data);
    await writeNewFile(file, data, !!opts.overwrite);
    return { path: file, size: Buffer.byteLength(data) };
  });

  handle('file:import', async (e, o) => {
    const opts = obj(o);
    const r = await showOpen(parentOf(e), { title: 'Import', properties: ['openFile'], filters: cleanFilters(opts.filters, [ALL_FILTER]) });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    if (!opts.binary) return readText(file);
    return { path: file, name: path.basename(file), bytes: toU8(await readLimited(file)) };
  });

  // ── recent files ──
  handle('recent:get', async () => cleanRecent(await recents.get()));
  handle('recent:add', async (e, p) => {
    const file = assertAbsPath(p);
    const list = await recents.update((l) => addRecentEntry(l, file));
    app.addRecentDocument(file); // Windows jump list
    recentChanged();
    return list;
  });
  handle('recent:clear', async () => {
    await recents.update(() => []);
    app.clearRecentDocuments();
    recentChanged();
    return [];
  });
  // (0.68.0) one file off the list (a design marked CUI); Windows' jump list is cleared too (it cannot drop one)
  handle('recent:remove', async (e, p) => {
    const file = assertAbsPath(p);
    const same = (a) => (process.platform === 'win32' ? a.toLowerCase() === file.toLowerCase() : a === file);
    let had = false;
    const list = await recents.update((l) => cleanRecent(l).filter((r) => { const m = same(r.path); if (m) had = true; return !m; }));
    if (had) { app.clearRecentDocuments(); recentChanged(); }
    return list;
  });

  // ── preferences: one JSON object, replaced as a whole ──
  handle('prefs:get', () => prefs.get());
  handle('prefs:set', async (e, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('prefs must be a plain object');
    const json = JSON.stringify(value);
    if (Buffer.byteLength(json, 'utf8') > MAX_PREFS_BYTES) throw new RangeError('prefs too large'); // bytes, not UTF-16 units (0.112)
    const saved = await prefs.update(() => JSON.parse(json));
    applyThemePref(saved.theme); // every tab follows JDcad's theme setting
    return saved;
  });

  // ── autosave = AlmostCAD's recovery copies: userData/autosave/<id>.ac3d + <id>.meta.json (name, the file it was last
  //    saved to); JDcad's <id>.jdcad files are still read (electron/recovery.cjs) ──
  handle('autosave:write', async (e, o) => {
    const { id, text, name, path: savedTo } = obj(o);
    assertAutosaveId(id);
    assertString(text, 'text');
    return cadRecovery().write(id, text, { name: typeof name === 'string' ? name : '', path: typeof savedTo === 'string' ? savedTo : '' });
  });
  handle('autosave:list', async () => (await cadRecovery().list({ text: true })).map((r) => ({ id: r.id, time: r.time, size: r.size, text: r.text, name: r.name, path: r.path })));
  handle('autosave:clear', async (e, id) => {
    assertAutosaveId(id);
    return cadRecovery().clear(id);
  });

  // --- 0.113.0 c114v --- version history: every Save keeps the version it replaces (electron/versions.cjs)
  registerVersions(handle, new VersionStore({
    writeAtomic: writeFileAtomic, hide: hideOnWindows(require('node:child_process').execFile),
    user: (() => { try { return os.userInfo().username || ''; } catch { return ''; } })(),
  }));

  // ── the takeoff's correction log (TAKEOFF, 0.32.0): userData/jdtakeoff/corrections/<set>.jsonl, appended ──
  const correctionsDir = () => path.join(app.getPath('userData'), 'jdtakeoff', 'corrections');
  const correctionsFile = (key) => {
    const name = String(key || 'takeoff').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'takeoff';
    return path.join(correctionsDir(), `${name}.jsonl`);
  };
  handle('corrections:log', async (e, o) => {
    const { key, text } = obj(o);
    assertString(text, 'text');
    if (Buffer.byteLength(text, 'utf8') > 8 * 1024 * 1024) throw new Error('corrections: too much at once');
    const file = correctionsFile(key);
    await fsp.mkdir(correctionsDir(), { recursive: true });
    await fsp.appendFile(file, text, 'utf8');
    const st = await fsp.stat(file);
    return { key: String(key || 'takeoff'), file, size: st.size };
  });
  handle('corrections:read', async (e, key) => {
    try { return await fsp.readFile(correctionsFile(key), 'utf8'); } catch (err) { if (err?.code === 'ENOENT') return ''; throw err; }
  });

  // ── the shop's own tables (userData/hanger-tables.json): text in, text out; text null takes the file away ──
  handle('shopTable:read', async (e, name) => {
    try { return stripBOM(await fsp.readFile(shopTablePath(app.getPath('userData'), name), 'utf8')); } catch (err) { if (err?.code === 'ENOENT') return null; throw err; }
  });
  handle('shopTable:write', async (e, o) => {
    const file = shopTablePath(app.getPath('userData'), obj(o).name);
    if (obj(o).text == null) { await fsp.rm(file, { force: true }); return { path: file }; }
    if (typeof o.text !== 'string') throw new TypeError('text must be a string');
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await writeFileAtomic(file, o.text);
    return { path: file };
  });

  // ── My Appearances: Documents\JDcad\My Appearances\<name>.json, one finish each (electron/myappearances.cjs) ──
  const myAppearancesDir = () => path.join(process.env.JDCAD_DOCUMENTS_DIR || app.getPath('documents'), 'AlmostCAD', 'My Appearances');
  handle('appearances:list', async () => myAppearances.list(myAppearancesDir()));
  handle('appearances:save', async (e, o) => myAppearances.save(myAppearancesDir(), obj(o).record));
  handle('appearances:delete', async (e, o) => {
    const file = myAppearances.resolveFile(myAppearancesDir(), obj(o).file);
    await fsp.access(file);
    // never gone for good: the Recycle Bin, else (no Recycle Bin here) a Deleted folder beside the finishes
    try {
      await shell.trashItem(file);
      return { trashed: true, path: file };
    } catch {
      const bin = path.join(myAppearancesDir(), 'Deleted');
      await fsp.mkdir(bin, { recursive: true });
      let to = path.join(bin, path.basename(file));
      for (let k = 2; fs.existsSync(to); k++) to = path.join(bin, path.basename(file).replace(/\.json$/i, ` (${k}).json`));
      await fsp.rename(file, to);
      return { trashed: false, path: file, movedTo: to };
    }
  });

  // ── Your own templates (0.35.0): Documents\AlmostCAD\Templates\<kind>\<name>.actemplate, one library for every
  //    program (electron/templates.cjs); each program on its own channels (AlmostPDF 'jdpdf:', AlmostTakeoff 'jdtakeoff:')
  const templatesRoot = () => path.join(process.env.JDCAD_DOCUMENTS_DIR || app.getPath('documents'), 'AlmostCAD', 'Templates');
  const tplDeps = { ipcMain, shell, root: templatesRoot, parent: () => state.win, showOpen: (win, o) => showOpen(win, o), showSave: (win, o) => showSave(win, o) };
  templates.register({ ...tplDeps, trusted: isTrusted, prefix: '' });
  templates.register({ ...tplDeps, trusted: (e) => !!jdpdfApi?.trusted(e), prefix: 'jdpdf:' });
  templates.register({ ...tplDeps, trusted: (e) => !!jdtakeoffApi?.trusted(e), prefix: 'jdtakeoff:' });

  // --- 0.113.0 c115a --- scripts and add-ins: <user data>\Scripts and AddIns\<name>\ (electron/scripts.cjs; the page runs
  //    them in its own sandbox); JDCAD_SCRIPTS_DIR moves the folder (tests)
  const scriptsRoot = () => process.env.JDCAD_SCRIPTS_DIR || path.join(app.getPath('userData'), scriptsStore.FOLDER);
  scriptsStore.register({ ipcMain, shell, root: scriptsRoot, trusted: isTrusted, spawn: require('node:child_process').spawn });

  // ── Local AI (0.36.0): the models on this PC / the shop's network every program asks, one settings file
  //    (userData/ai.json, electron/ai.cjs); AlmostCAD's Preferences > Local AI and AlmostTakeoff on their own channels
  const aiFile = path.join(app.getPath('userData'), 'ai.json');
  const lmSdk = () => require(path.join(DIST_DIR, 'main', 'lmstudio-sdk.cjs'));
  const aiApi = localAi.register({ ipcMain, file: aiFile, trusted: isTrusted, prefix: '', sdk: lmSdk });
  localAi.register({ ipcMain, file: aiFile, trusted: (e) => !!jdtakeoffApi?.trusted(e), prefix: 'jdtakeoff:' });

  // ── My Environments: Documents\JDcad\My Environments\<name>.hdr|.exr, the panoramas RENDER attaches (electron/myenvironments.cjs) ──
  const myEnvironmentsDir = () => path.join(process.env.JDCAD_DOCUMENTS_DIR || app.getPath('documents'), 'AlmostCAD', 'My Environments');
  handle('environments:list', async () => myEnvironments.list(myEnvironmentsDir()));
  handle('environments:add', async (e, o) => myEnvironments.add(myEnvironmentsDir(), obj(o).name, obj(o).bytes));
  handle('environments:read', async (e, o) => {
    const file = String(obj(o).file ?? '');
    return { file, bytes: new Uint8Array(await myEnvironments.read(myEnvironmentsDir(), file)) };
  });
  // (0.113.0) the sketch's Text: the installed fonts (the list AlmostPDF reads, cached) and a listed font's bytes only
  const sketchFonts = jdpdf.makeFontHandlers();
  handle('sketch:fonts:list', async () => sketchFonts.list());
  handle('sketch:fonts:read', async (e, p) => sketchFonts.read(p));
  // --- 0.113.0 c115r --- a decal's picture (.png / .jpg) by its path: the AI tool's Decal
  handle('images:readPicked', async (e, p) => {
    const f = String(p ?? '');
    if (!path.isAbsolute(f)) throw new TypeError('the path must be a full path (C:\\…\\name.png)');
    // (0.118.0 c118v) a title block's logo may be an .svg as well (a decal checks for .png / .jpg before it asks)
    if (!/\.(png|jpe?g|svg)$/i.test(f)) throw new TypeError('a picture is a .png, .jpg or .svg file');
    let st;
    try { st = await fsp.stat(f); } catch { throw new Error(`${path.basename(f)} was not found`); }
    if (!st.isFile()) throw new Error(`${path.basename(f)} is not a file`);
    if (st.size > 32 * 1024 * 1024) throw new Error(`${path.basename(f)} is over 32 MB`);
    return { path: f, name: path.basename(f), bytes: new Uint8Array(await fsp.readFile(f)) };
  });
  handle('environments:readPicked', async (e, p) => {
    const r = await myEnvironments.readPicked(p);
    return { path: r.path, name: r.name, bytes: new Uint8Array(r.bytes) };
  });
  handle('environments:delete', async (e, o) => {
    const file = myEnvironments.resolveFile(myEnvironmentsDir(), obj(o).file);
    await fsp.access(file);
    // never gone for good: the Recycle Bin, else (no Recycle Bin here) a Deleted folder beside the pictures
    try {
      await shell.trashItem(file);
      return { trashed: true, path: file };
    } catch {
      const bin = path.join(myEnvironmentsDir(), 'Deleted');
      await fsp.mkdir(bin, { recursive: true });
      let to = path.join(bin, path.basename(file));
      for (let k = 2; fs.existsSync(to); k++) to = path.join(bin, path.basename(file).replace(/\.(hdr|exr)$/i, ` (${k})$&`));
      await fsp.rename(file, to);
      return { trashed: false, path: file, movedTo: to };
    }
  });

  // ── app / shell / window ──
  handle('app:info', () => ({
    version: app.getVersion(), edition: FEATURES.edition, platform: process.platform, userData: app.getPath('userData'), isPackaged: app.isPackaged,
    // (c132) the new AlmostCAM engine is carried (Preferences > Duct offers it), and the engine used when none is chosen
    almostcamNew: !!camServeProgram(), almostcamEngineDefault: CAM_ENGINE_DEFAULT,
    arch: process.arch, versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
  }));
  handle('shell:showItem', (e, p) => {
    shell.showItemInFolder(assertAbsPath(p));
    return true;
  });
  handle('shell:openExternal', async (e, url) => {
    await shell.openExternal(parseHttpsUrl(url).href);
    return true;
  });
  handle('win:setTitle', (e, title) => {
    const v = viewOf('jdcad');
    if (v) v.title = String(title ?? '').slice(0, 300) || 'AlmostCAD';
    if (state.active === 'jdcad') updateTitle();
    pushState();
    return true;
  });
  handle('win:setDirty', (e, dirty) => {
    state.dirty = !!dirty;
    return true;
  });

  // ── the Downloads folder (Insert McMaster-Carr Part): what the user downloaded in his own browser ──
  const downloadsDir = () => process.env.JDCAD_DOWNLOADS_DIR || app.getPath('downloads');
  let cadWatch = null;
  handle('cad:downloads', async (e, o) => downloads.listCad(downloadsDir(), { match: obj(o).match, max: 50 }));
  handle('cad:watch', async () => {
    if (!cadWatch) {
      cadWatch = downloads.createWatcher({
        dir: downloadsDir(),
        onFile: (f) => { const wc = cadWc(); if (wc) wc.send('cad:download', f); },
      });
    }
    await cadWatch.start();
    return { folder: downloadsDir() };
  });
  handle('cad:unwatch', () => {
    cadWatch?.stop();
    return true;
  });
  handle('cad:read', async (e, p) => {
    const file = assertAbsPath(p);
    if (!downloads.CAD.test(file)) throw new Error('AlmostCAD reads STEP files (.step, .stp) or a zip of them here');
    return { path: file, name: path.basename(file), bytes: toU8(await readLimited(file)) };
  });

  // a sheet PDF by its path (the TAKEOFF workspace, from the AI control): .pdf only; a whole drawing set may be big,
  // so JD PDF's reader (its size limit) reads it
  handle('pdf:read', async (e, p) => {
    const file = assertAbsPath(p);
    if (!/\.pdf$/i.test(file)) throw new Error('AlmostCAD reads a sheet from a PDF (.pdf) here');
    return jdpdf.readPdfFile(file);
  });
  // (0.94.0) another trade's model by its path (TAKEOFF's Models, read again when the design opens; the AI control's
  // load_model): .ifc or .rvt only, as bytes
  handle('model:read', async (e, p) => {
    const file = assertAbsPath(p);
    if (!/\.(ifc|rvt)$/i.test(file)) throw new Error('AlmostCAD reads a model from an IFC (.ifc) or Revit (.rvt) file here');
    return { path: file, name: path.basename(file), bytes: toU8(await readLimited(file)) };
  });

  // ── JDuctCAM bridge (loopback API + launcher) ──
  handle('jductcam:request', (e, o) => jductcam.jdRequest(o));
  handle('jductcam:find', () => jductcam.findFolder(jductcam.candidateFolders(app.getPath('home'))));
  // TAKEOFF's Send to JDuctCAM: the same road as JD Takeoff's (import, save under a free name, open its tab)
  handle('jductcam:sendJob', (e, o) => {
    const { name, doc } = obj(o);
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.items)) throw new TypeError('jductcam:sendJob: a job with items');
    return sendToJductcam({ name: String(name || 'Takeoff'), doc });
  });
  handle('jductcam:launch', async (e, o) => {
    // (0.112) only the port from the page: the folder and the Python come from AlmostCAD's own saved settings or the
    // folder found on this PC, never from a page (a page naming the program to run could run any program)
    // (c132) on the engine Preferences > Duct picks (the new one also from the program the installer carries)
    const { port } = obj(o);
    const cadPrefs = (await prefs.get()) || {};
    const plan = camStartPlan(cadPrefs, { carriedClassic: false, cadFirst: true });
    if (plan.error) throw new Error(plan.error);
    if (plan.missing) throw new Error('Set the AlmostCAM folder (the one with ductcam_ui.py) in Preferences > Duct');
    return jductcam.launch({ ...plan.launch, port });
  });

  // ── PDF export (shop drawings): render -> save dialog -> write ──
  handle('print:pdf', async (e, o) => {
    const opts = obj(o);
    const html = assertString(opts.html, 'html');
    const pdf = await renderPdf(html, {
      ...resolvePageSize(opts.pageSize, !!opts.landscape),
      printBackground: opts.printBackground !== false,
      preferCSSPageSize: !!opts.preferCSSPageSize,
      margins: cleanMargins(opts.margins),
      outline: outlineOf(opts.outline),
    });
    const r = await showSave(parentOf(e), {
      title: 'Export PDF', defaultPath: safeDefaultName(opts.defaultName, 'drawing.pdf'), filters: [{ name: 'PDF document (*.pdf)', extensions: ['pdf'] }],
    });
    if (r.canceled || !r.filePath) return null;
    await writeUserFile(r.filePath, pdf);
    return r.filePath;
  });

  // automation (AI control): the PDF goes straight to the given path
  handle('print:pdfTo', async (e, o) => {
    const opts = obj(o);
    const html = assertString(opts.html, 'html');
    const file = assertAbsPath(opts.path);
    if (!opts.overwrite && fs.existsSync(file)) throw new Error(`${file} already exists (overwrite replaces it)`);
    const pdf = await renderPdf(html, {
      ...resolvePageSize(opts.pageSize, !!opts.landscape),
      printBackground: opts.printBackground !== false,
      preferCSSPageSize: !!opts.preferCSSPageSize,
      margins: cleanMargins(opts.margins),
      outline: outlineOf(opts.outline),
    });
    await writeNewFile(file, pdf, !!opts.overwrite);
    return { path: file, size: pdf.length };
  });

  // ── AI control (MCP bridge endpoint) ──
  handle('update:status', () => upd.view());
  handle('update:check', (e, o) => {
    const a = obj(o);
    const override = {}; // the channel shown on Preferences > Updates; the address only from the saved settings
    if (typeof a.channel === 'string') override.channel = a.channel;
    return upd.check({ manual: true, override: Object.keys(override).length ? override : null });
  });
  handle('automation:status', () => automationStatus());
  handle('automation:setEnabled', async (e, on) => {
    if (!FEATURES.cloudAi) throw new Error(edition.WORK_WORDS);
    if (!ai) throw new Error('AI control is not available');
    if (on) await ai.start(); else await ai.stop();
    return automationStatus();
  });
  handle('automation:installClaude', async () => installInClaude());
  // (0.118.0) Tools Offered: kept, and written into every Claude Desktop entry already there (their restart reads it)
  handle('automation:setTools', async (e, o) => {
    if (!FEATURES.cloudAi) throw new Error(edition.WORK_WORDS);
    const a = obj(o);
    toolsOffer = automation.toolsOfferOf({ aiTools: Array.isArray(a.tools) ? a.tools.slice(0, 80) : null, aiShortInstructions: !!a.short });
    const results = await automation.refreshClaudeEntries({ enabled: true, files: claudeConfigFiles(), entry: bridgeConfig() });
    return { results, status: automationStatus() };
  });

  // ── renderer -> main notifications ──
  ipcMain.on('renderer:ready', (e) => {
    if (!isTrusted(e)) return;
    state.ready = true;
    setProgram('jdcad', 'running');
    flushOpenQueue();
    maybeFinishStartup();
  });
  ipcMain.on('host:reply', (e, msg) => {
    if (!isTrusted(e)) return;
    settleReply(e.sender, msg);
  });
  // JDcad's start-up steps, for the loading screen
  ipcMain.on('cad:boot', (e, msg) => {
    if (!isTrusted(e) || !msg) return;
    splashProgress(msg.text, 0.15 + 0.8 * (Number(msg.fraction) || 0));
    if (state.programs.jdcad.state === 'starting') setProgram('jdcad', 'starting', String(msg.text || '').slice(0, 120));
  });

  // ── JD PDF's tab: its own channels (electron/jdpdf.cjs), its own settings folder ──
  jdpdfApi = jdpdf.register({
    ipcMain, app, shell, dialog,
    dir: path.join(app.getPath('appData'), 'JD PDF'),
    version: jdpdfVersion(),
    getWc: pdfWc,
    parent: () => state.win,
    showOpen: (win, o) => showOpen(win, o),
    showSave: (win, o) => showSave(win, o),
    onTitle: (t) => {
      const v = viewOf('jdpdf');
      if (v) v.title = t.replace(/\s*[-–]\s*AlmostPDF\s*$/, '');
      if (state.active === 'jdpdf') updateTitle();
      pushState();
    },
    onDirty: (d) => { state.pdfDirty = d; },
    onRecent: () => recentChanged(),
    // one click or Enter opens one linked PDF, within 3 s of it (the page's Open on the link's question reads at once)
    takeGesture: () => { const ok = Date.now() - (state.pdfGesture || 0) < 3000; state.pdfGesture = 0; return ok; },
    onReady: () => {
      state.pdfReady = true;
      setProgram('jdpdf', 'running');
      flushPdfQueue();
    },
  });
  ipcMain.on('jdpdf:reply', (e, msg) => {
    if (!jdpdfApi.trusted(e)) return;
    settleReply(e.sender, msg);
  });

  // ── AlmostVector's tab: its own channels (electron/jdvector.cjs), its settings in userData\jdvector (migrate.cjs copies the
  //    standalone's %APPDATA%\JD Vector there once) ──
  jdvectorApi = jdvector.register({
    ipcMain, app, shell, dialog, clipboard, ClipboardItem,
    dir: path.join(app.getPath('userData'), 'jdvector'),
    version: jdvectorVersion(),
    getWc: vectorWc,
    parent: () => state.win,
    showOpen: (win, o) => showOpen(win, o),
    showSave: (win, o) => showSave(win, o),
    onTitle: (t) => {
      const v = viewOf('jdvector');
      if (v) v.title = t.replace(/\s*[-–]\s*AlmostVector\s*$/, '');
      if (state.active === 'jdvector') updateTitle();
      pushState();
    },
    onDirty: (d) => { state.vectorDirty = d; },
    onRecent: () => recentChanged(),
    onReady: () => {
      state.vectorReady = true;
      setProgram('jdvector', 'running');
      flushVectorQueue();
    },
  });
  ipcMain.on('jdvector:reply', (e, msg) => {
    if (!jdvectorApi.trusted(e)) return;
    settleReply(e.sender, msg);
  });
  ipcMain.on('jdtakeoff:reply', (e, msg) => {
    if (!jdtakeoffApi?.trusted(e)) return;
    settleReply(e.sender, msg);
  });

  // ── JD Takeoff's tab: its own channels (electron/jdtakeoff.cjs), its own settings folder (userData/jdtakeoff) ──
  jdtakeoffApi = jdtakeoff.register({
    ipcMain, app, shell, dialog,
    dir: path.join(app.getPath('userData'), 'jdtakeoff'),
    version: app.getVersion(),
    getWc: takeoffWc,
    parent: () => state.win,
    showOpen: (win, o) => showOpen(win, o),
    showSave: (win, o) => showSave(win, o),
    // the new AlmostTakeoff's OCR: the Tesseract this copy carries (electron/ocr.cjs), looked for once
    ocrTesseract: () => (tesseract === undefined ? (tesseract = require('./ocr.cjs').findTesseract({ packaged: app.isPackaged })) : tesseract),
    onTitle: (t) => {
      const v = viewOf('takeoff');
      if (v) v.title = t.replace(/\s*[-–]\s*AlmostTakeoff\s*$/, '');
      if (state.active === 'takeoff') updateTitle();
      pushState();
    },
    onRecent: () => recentChanged(),
    onReady: () => {
      state.takeoffReady = true;
      setProgram('takeoff', 'running');
      flushTakeoffQueue();
    },
    sendTakeoff: (file, opts) => sendTakeoffToCad(file, opts),
    sendJductcam: (o) => sendToJductcam(o),
    takeoffStd: async () => (await prefs.get())?.takeoff?.std || {},
    aiConfig: () => aiApi.read(),
    aiAdoptIdle: (v) => aiApi.adoptLegacyIdle(v),
    aiSetJob: (job, patch) => aiApi.write({ ...aiApi.read(), [job]: { ...aiApi.read()[job], ...patch } }),
  });

  // ── window.prompt() in the JDuctCAM tab: the page waits (sendSync) while the dialog is up ──
  ipcMain.on('jductcam:prompt', (e, args) => {
    const v = viewOf('jductcam');
    if (!v || e.sender !== v.wc) { e.returnValue = null; return; }
    // the page waits (sendSync) until returnValue is set: it is always set, a failed dialog answers null (Cancel)
    hub.answerPrompt(e, () => showPrompt({ ...hub.cleanPrompt(args), title: 'AlmostCAM' }), (err) => console.error('jductcam prompt:', err));
  });
  ipcMain.handle('prompt:args', (e) => {
    const p = prompts.get(e.sender.id);
    if (!p) throw new Error('prompt:args: untrusted sender');
    return p.args;
  });
  ipcMain.on('prompt:fit', (e, height) => {
    const p = prompts.get(e.sender.id);
    const w = p && BrowserWindow.fromWebContents(e.sender);
    if (w && !w.isDestroyed()) w.setContentSize(460, Math.round(Math.max(60, Math.min(420, Number(height) || 150)))); // a confirm() is short
  });
  ipcMain.on('prompt:done', (e, value) => {
    const p = prompts.get(e.sender.id);
    if (p) p.answer(typeof value === 'string' ? value.slice(0, 2000) : null);
  });

  // ── the hub page: tabs, Home, program states ──
  handleHub('hub:state', () => hubState());
  handleHub('hub:open', (e, id, o) => openFromHub(id, obj(o).file));
  handleHub('hub:home', () => { activate('home'); return true; });
  handleHub('hub:palette', () => (pal.shown ? (closePalette(), false) : openPalette()));
  handleHub('hub:close', (e, id) => closeProgram(id));
  // the command palette (Ctrl+K): its page asks main to run what was picked (electron/palette.cjs)
  ipcMain.handle('palette:run', async (e, item) => {
    if (!isPalettePage(e)) throw new Error('palette:run: untrusted sender');
    return runPaletteItem(obj(item));
  });
  ipcMain.on('palette:close', (e) => { if (isPalettePage(e)) closePalette(); });
  ipcMain.on('palette:ready', (e) => { if (isPalettePage(e)) { pal.ready = true; if (pal.pending) { const d = pal.pending; pal.pending = null; pal.wc.send('palette:show', d); } } });
  // Help (electron/helpdock.cjs): the strip's ?, a program's Help menu, and the Help page's own calls
  handleHub('hub:help', (e, o) => {
    const mode = String(obj(o).mode || 'toggle');
    if (obj(o).topic || obj(o).list) return openHelp({ mode: 'center', topic: obj(o).topic, list: obj(o).list }); // Home's links: What's New, a walkthrough
    if (mode === 'off') return setHelpMode('off');
    if (mode === 'tab') { if (help.mode === 'center') activate('help'); else return openHelp({ mode: 'center' }); return true; }
    return openHelp({ mode });
  });
  ipcMain.handle('help:open', (e, o) => {
    if (!isProgramPage(e)) throw new Error('help:open: untrusted sender');
    return openHelp(obj(o));
  });
  ipcMain.handle('help:mode', (e, mode) => {
    if (!isHelpPage(e)) throw new Error('help:mode: untrusted sender');
    return setHelpMode(String(mode));
  });
  ipcMain.handle('help:showme', (e, o) => {
    if (!isHelpPage(e)) throw new Error('help:showme: untrusted sender');
    const q = obj(o);
    return helpShowMe({ program: String(q.program || ''), id: String(q.id || ''), label: String(q.label || '').slice(0, 200) });
  });
  ipcMain.handle('help:context', async (e, program) => {
    if (!isHelpPage(e)) throw new Error('help:context: untrusted sender');
    const p = String(program || '');
    const c = state.tabs.includes(p) ? await programContext(p).catch(() => null) : null;
    return { active: state.active === 'help' ? help.behind : state.active, program: p, open: state.tabs.includes(p), ...(c || { recent: [], now: Date.now() }) };
  });
  ipcMain.handle('help:link', async (e, url) => {
    if (!isHelpPage(e)) throw new Error('help:link: untrusted sender');
    await shell.openExternal(parseHttpsUrl(url).href);
    return true;
  });
  ipcMain.on('help:ready', (e) => { if (isHelpPage(e)) { help.ready = true; if (help.pending) { const d = help.pending; help.pending = null; help.wc.send('help:show', d); } } });
  handleHub('hub:tabMenu', (e, id, x, y) => {
    if (!state.tabs.includes(id)) return false;
    const name = hub.nameOf(id);
    const others = state.tabs.filter((t) => t !== id);
    const items = [
      { label: `Close ${name}`, click: () => closeProgram(id) },
      { label: 'Close Other Tabs', enabled: others.length > 0, click: async () => { for (const t of others) if (!(await closeProgram(t))) break; } },
    ];
    if (id !== 'jdcad') items.push({ type: 'separator' }, { label: `Reload ${name}`, enabled: !!viewOf(id), click: () => viewOf(id)?.wc.reload() });
    Menu.buildFromTemplate(items).popup({ window: state.win, x: Math.round(x), y: Math.round(y) });
    return true;
  });
  handleHub('hub:recent', async (e, id) => (await recentOf(id)).slice(0, 4));
  // Home's file lists: every program's recent files together, the folders the person added, and what happened (Activity)
  handleHub('hub:recentAll', async () => {
    const all = [];
    for (const id of ['jdcad', 'takeoff', 'jdpdf', 'jdvector']) for (const r of (await recentOf(id).catch(() => [])).slice(0, 30)) all.push({ ...r, program: id });
    return all.sort((a, b) => b.time - a.time).slice(0, 60);
  });
  handleHub('hub:activity', () => ({ sends: hubSends.slice(0, 10) }));
  handleHub('hub:folders', () => Promise.all(hubPrefs.folders.map((f) => hubfolders.listFolder(f))));
  // (a test run, never the installed app, can name what the next Home dialog answers: JDCAD_HOME_PICK or JDCAD_HOME_PICK_FILE)
  // (JDCAD_HOME_PICK_FILE: a text file holding the answer, read at each dialog, so one run can answer different ones)
  const homePick = () => {
    if (app.isPackaged) return '';
    if (process.env.JDCAD_HOME_PICK_FILE) { try { return fs.readFileSync(process.env.JDCAD_HOME_PICK_FILE, 'utf8').trim(); } catch { return ''; } }
    return process.env.JDCAD_HOME_PICK || '';
  };
  handleHub('hub:addFolder', async () => {
    const r = homePick() ? { canceled: false, filePaths: [homePick()] } : await withParent((...a) => dialog.showOpenDialog(...a), state.win, { title: 'Add a Folder', defaultPath: app.getPath('documents'), properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    hubPrefs.folders = hubfolders.cleanFolders([...hubPrefs.folders, r.filePaths[0]]);
    saveHubPrefs();
    return r.filePaths[0];
  });
  handleHub('hub:removeFolder', (e, folder) => {
    hubPrefs.folders = hubPrefs.folders.filter((f) => f.toLowerCase() !== String(folder || '').toLowerCase());
    saveHubPrefs();
    return true;
  });
  // Open, Import and Open a PDF on Home: pick a file, it opens in the program that reads its type
  handleHub('hub:pickFile', async (e, kind) => {
    const filters = hubfolders.FILTERS[kind];
    if (!filters) throw new Error(`unknown file choice "${kind}"`);
    const r = homePick() ? { canceled: false, filePaths: [homePick()] } : await showOpen(state.win, { title: kind === 'import' ? 'Import' : kind === 'pdf' ? 'Open a PDF' : 'Open', properties: ['openFile'], filters });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    const id = hubfolders.programOfFile(file);
    if (!id) throw new Error('AlmostCAD does not open that type of file');
    openFromHub(id, file);
    return file;
  });
  // Home's New Design and Preferences: the program's own command, run the way Ctrl+K runs it
  handleHub('hub:run', async (e, program, id) => {
    if (!HOME_COMMANDS[String(program)]?.includes(String(id))) throw new Error('Home cannot run that command');
    if (!state.tabs.includes(program) && !openProgram(program)) throw new Error(`${hub.nameOf(program)} could not open`);
    if (state.active !== program) activate(program);
    if (!(await untilReady(program))) throw new Error(`${hub.nameOf(program)} is still starting: try again in a moment`);
    const v = viewOf(program);
    const r = await askPage(v.wc, palette.PALETTE_CHANNEL[program], { kind: 'run', id: String(id), ws: '' }, 15000);
    return r.ok && r.value && typeof r.value === 'object' ? r.value : { ok: false, reason: r.reason === 'error' ? String(r.error || 'it failed') : `${hub.nameOf(program)} did not answer` };
  });
  handleHub('hub:setPref', (e, key, value) => {
    if (key !== 'showHome') throw new Error(`unknown hub setting "${key}"`);
    hubPrefs.showHome = !!value;
    saveHubPrefs();
    pushState();
    return hubState().prefs;
  });
  handleHub('hub:updateCheck', () => upd.check({ manual: true }));
  handleHub('hub:updateInstall', () => upd.install());
  handleHub('hub:updateLater', () => upd.later());
  handleHub('hub:updateSeen', () => upd.closeWhatsNew());
  handleHub('hub:pickJductcam', async () => {
    const r = await withParent((...a) => dialog.showOpenDialog(...a), state.win, {
      title: 'Find AlmostCAM (the folder with ductcam_ui.py)', defaultPath: app.getPath('home'), properties: ['openDirectory'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const folder = r.filePaths[0];
    if (!fs.existsSync(path.join(folder, 'ductcam_ui.py'))) throw new Error(`ductcam_ui.py is not in ${folder}`);
    hubPrefs.jductcamFolder = folder;
    saveHubPrefs();
    if (state.tabs.includes('jductcam') && !viewOf('jductcam')) startJductcam();
    return folder;
  });
  handleHub('hub:retry', (e, id) => {
    if (id !== 'jductcam' || !state.tabs.includes('jductcam') || viewOf('jductcam')) return false;
    startJductcam();
    return true;
  });
  ipcMain.on('hub:ready', (e) => {
    if (!isHubPage(e)) return;
    state.hubReady = true;
    pushState();
    maybeFinishStartup();
  });
}

let jdpdfApi = null;
let jdvectorApi = null;
let jdtakeoffApi = null;
let tesseract; // the Tesseract the new AlmostTakeoff's OCR runs (undefined: not looked for yet; null: none)
/** JD PDF's own version (dist/jdpdf/version.json, written by build.mjs from the JDPDF repo). */
function jdpdfVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'jdpdf', 'version.json'), 'utf8')).version || app.getVersion();
  } catch {
    return app.getVersion();
  }
}

/** AlmostVector's own version (dist/jdvector/version.json, written by build.mjs from the JDVector repo). */
function jdvectorVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'jdvector', 'version.json'), 'utf8')).version || app.getVersion();
  } catch {
    return app.getVersion();
  }
}

// ───────────────────────────── smoke self-test (JDCAD_SMOKE=1, unpackaged only) ─────────────────────────────

/**
 * Waits for the page's 'renderer:ready', runs window.__smokeRun() in it (the page drives every host call through the
 * real preload bridge, with dialogs auto-answered by showOpen/showSave/showMessage), then checks the main-side
 * effects, the dev-tools shortcuts, the second-instance hand-off and the close flow. Exit code 0 = everything passed.
 */
async function runSmoke(win) {
  const wc = cadWc(); // smoke mode opens JDcad's tab at once (no loading screen)
  const startupFiles = pickOpenPaths(process.argv);
  const results = [];
  const check = (name, ok, extra) => results.push(extra === undefined ? { name, ok: !!ok } : { name, ok: !!ok, extra });
  const evalPage = (code) => wc.executeJavaScript(code);
  const waitFor = async (fn, ms, what) => {
    for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(50)) {
      const v = await fn();
      if (v) return v;
    }
    throw new Error(`timeout waiting for ${what}`);
  };
  const expect = (cond, detail) => {
    if (!cond) throw new Error(detail || 'expectation failed');
    return true;
  };
  const step = async (name, fn) => {
    try {
      const r = await fn();
      check(name, r !== false, typeof r === 'string' ? r : undefined);
    } catch (err) {
      check(name, false, String((err && err.message) || err));
    }
  };
  const finish = (code) => {
    for (const r of results) console.log(`[smoke] ${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.extra === undefined ? '' : '  ' + JSON.stringify(r.extra)}`);
    const failed = results.filter((r) => !r.ok).length;
    console.log(`[smoke] RESULT ${results.length - failed} passed, ${failed} failed`);
    app.exit(code ?? (failed ? 1 : 0));
  };
  const watchdog = setTimeout(() => {
    check('watchdog', false, 'smoke run exceeded 120 s');
    finish(2);
  }, 120000);
  wc.on('console-message', (e) => console.log('[smoke] page>', e.message));

  try {
    await waitFor(() => state.ready, 20000, 'renderer:ready');
    check(`runtime: main.cjs ran from ${__dirname}, serving ${DIST_DIR}`, true);
    const mode = process.env.JDCAD_SMOKE_MODE || 'full';
    if (mode === 'restore') {
      // second launch of the same profile: the window must come back where the first run left it
      await waitFor(() => win.isVisible(), 10000, 'window to show');
      await sleep(300);
      const b = win.getBounds();
      await step('window state restored from window-state.json', () => expect(b.x === 40 && b.y === 50 && b.width === 1280 && b.height === 800 && !win.isMaximized(), JSON.stringify(b)));
      clearTimeout(watchdog);
      return finish();
    }
    if (mode === 'hold') {
      // first instance of a single-instance test: wait for a second launch to hand over its file
      console.log('[smoke] holding');
      await step('single instance: second launch forwarded its .jdcad argument and this window was raised', async () => {
        await waitFor(async () => (await evalPage('window.__smokeOpened')).some((f) => f.endsWith('from-second.jdcad')), 60000, 'forwarded file');
        return expect(win.isVisible() && !win.isMinimized(), 'window not visible');
      });
      clearTimeout(watchdog);
      return finish();
    }
    const page = await evalPage(`window.__smokeRun(${JSON.stringify({ tmp: SMOKE_TMP })})`);
    results.push(...page.results);
    const ud = app.getPath('userData');
    const readJson = (f) => JSON.parse(fs.readFileSync(path.join(ud, f), 'utf8'));
    await step('main: win:setTitle reached the window', () => expect(win.getTitle() === page.title, `title is "${win.getTitle()}"`));
    await step('main: atomic writes left no .tmp files', () => {
      const left = fs.readdirSync(SMOKE_TMP).filter((n) => n.endsWith('.tmp'));
      return expect(!left.length, left.join());
    });
    await step('main: recent.json + prefs.json persisted in userData', () =>
      expect(readJson('recent.json').length === page.recentCount && JSON.stringify(readJson('prefs.json')) === JSON.stringify(page.prefs), 'on-disk state differs'));
    await step(`main: argv file(s) delivered to onOpenFile (${startupFiles.length})`, async () => {
      const opened = await evalPage('window.__smokeOpened');
      return expect(startupFiles.every((f) => opened.includes(f)), JSON.stringify(opened));
    });
    await step('main: second-instance argv forwarded to the renderer (flags + non-.jdcad ignored)', async () => {
      const second = path.join(SMOKE_TMP, 'second.jdcad');
      handleSecondInstance(['JDCAD.exe', '--some-flag', second, 'notes.txt'], SMOKE_TMP);
      await waitFor(async () => (await evalPage('window.__smokeOpened')).includes(second), 3000, 'open-file');
      return expect(!(await evalPage('window.__smokeOpened')).some((f) => f.endsWith('notes.txt')), 'notes.txt was forwarded');
    });
    await step('main: navigation away from app:// is blocked', async () => {
      await evalPage("location.href = 'https://example.com/'").catch(() => {});
      await sleep(400);
      return expect(wc.getURL().startsWith(APP_PREFIX), wc.getURL());
    });
    await step('hub: Ctrl+Tab goes from AlmostCAD to Home and back (real key events)', async () => {
      const ctrlTab = (target) => target.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers: ['control'] });
      ctrlTab(wc);
      await waitFor(() => state.active === 'home', 3000, 'Home after Ctrl+Tab');
      ctrlTab(win.webContents); // Home has the keyboard now
      await waitFor(() => state.active === 'jdcad', 3000, 'AlmostCAD after Ctrl+Tab');
      return expect(state.tabs.join() === 'jdcad', state.tabs.join());
    });
    await step('hub: Ctrl+K opens the command palette over the program and Esc closes it (real key events)', async () => {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'K', modifiers: ['control'] });
      await waitFor(() => pal.shown && pal.ready, 15000, 'the palette after Ctrl+K');
      const top = state.win.contentView.children.at(-1) === pal.view;
      await waitFor(async () => /Switch To/.test(await pal.wc.executeJavaScript("window.palette?.state().heads.join() || ''")), 5000, 'its Switch To rows');
      pal.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      await waitFor(() => !pal.shown, 3000, 'the palette after Esc');
      return expect(top && !pal.view.getVisible?.(), `on top ${top}`);
    });
    await step('hub: F1 docks Help beside the program, the Help Center is a tab of its own, Esc-free close (real key events)', async () => {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'F1' });
      await waitFor(() => help.mode === 'panel' && help.ready, 15000, 'Help docked after F1');
      const pb = viewOf('jdcad').view.getBounds();
      const hb = help.view.getBounds();
      expect(hb.width >= helpdock.MIN_W && pb.width + hb.width === win.getContentSize()[0] && hb.x === pb.width, `program ${JSON.stringify(pb)} help ${JSON.stringify(hb)}`);
      await waitFor(async () => /Help/.test(await help.wc.executeJavaScript("document.querySelector('.hp-title')?.textContent || ''")), 5000, 'the Help page drawn');
      setHelpMode('center');
      expect(state.active === 'help' && help.view.getVisible?.() !== false && !viewOf('jdcad').view.getVisible?.(), `active ${state.active}`);
      expect(win.getTitle() === 'Help - AlmostCAD', win.getTitle());
      // Ctrl+Tab: Home, AlmostCAD, Help, Home...
      help.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers: ['control'] });
      await waitFor(() => state.active === 'home', 3000, 'Home after Ctrl+Tab from Help');
      setHelpMode('off');
      return expect(help.mode === 'off' && viewOf('jdcad').view.getBounds().width === win.getContentSize()[0], `mode ${help.mode}`);
    });
    if (state.active !== 'jdcad') activate('jdcad');
    await step('main: F12 opens and Ctrl+Shift+I closes dev tools', async () => {
      let sawInput = false;
      wc.once('before-input-event', () => { sawInput = true; });
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'F12' });
      await sleep(600);
      const via = sawInput ? 'real input event' : 'emitted before-input-event';
      if (!sawInput) wc.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: 'F12' });
      await waitFor(() => wc.isDevToolsOpened(), 15000, 'dev tools to open');
      wc.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: 'I', control: true, shift: true });
      await waitFor(() => !wc.isDevToolsOpened(), 15000, 'dev tools to close');
      return via;
    });

    // close flow, driven through confirmClose() so the window survives; the real close comes last
    const ctl = (patch) => evalPage(`window.__smokeCtl.set(${JSON.stringify(patch)})`);
    const flow = async (patch, answer, dirty = false) => {
      await ctl(patch);
      state.dirty = dirty;
      smoke.answer = answer;
      smoke.messages.length = 0;
      return confirmClose(win);
    };
    await step('close: clean document closes without a prompt', async () =>
      expect((await flow({ dirty: false }, 0)) === true && smoke.messages.length === 0, smoke.messages.join()));
    await step('close: dirty + Cancel keeps the window ("Save changes to <name>?")', async () =>
      expect((await flow({ dirty: true, name: 'smoke-doc.jdcad' }, 2)) === false && smoke.messages[0] === 'Save changes to smoke-doc.jdcad?', smoke.messages.join()));
    await step("close: dirty + Don't Save closes", async () => expect((await flow({ dirty: true }, 1)) === true));
    await step('close: two unsaved designs -> one question naming both ("Save changes to 2 designs?"), Save saves', async () => {
      const ok = await flow({ dirty: true, name: '2 designs', names: ['Bracket', 'Plate'], saveResult: true }, 0);
      await ctl({ names: [] });
      return expect(ok === true && smoke.messages[0] === 'Save changes to 2 designs?' && smoke.messages.length === 1, smoke.messages.join());
    });
    await step('close: dirty + Save -> renderer saves, then closes', async () => {
      const ok = await flow({ dirty: true, saveResult: true }, 0);
      return expect(ok === true && (await evalPage('window.__smokeCtl.saves')) >= 1, `closed=${ok}`);
    });
    await step('close: Save cancelled inside the renderer keeps the window', async () => expect((await flow({ dirty: true, saveResult: false }, 0)) === false));
    await step('close: renderer save error keeps the window and reports it', async () =>
      expect((await flow({ dirty: true, saveResult: 'throw' }, 0)) === false && smoke.messages.includes('The document could not be saved.'), smoke.messages.join()));
    await step('close: renderer silent for 2 s -> falls back to win:setDirty -> "not responding" prompt', async () => {
      const t0 = Date.now();
      const ok = await flow({ dirtyHangs: true }, 0, true);
      const ms = Date.now() - t0;
      return expect(ok === true && smoke.messages[0].includes('not responding') && ms >= DIRTY_REPLY_TIMEOUT_MS - 50, `${ok} after ${ms} ms: ${smoke.messages.join()}`);
    });

    await step('close: real win.close() + Cancel leaves the window open', async () => {
      await ctl({ dirty: true, name: 'smoke-doc.jdcad', saveResult: true, dirtyHangs: false });
      state.dirty = false;
      smoke.answer = 2;
      smoke.messages.length = 0;
      win.close();
      await waitFor(() => smoke.messages.length > 0 && !state.closing, 5000, 'close prompt to finish');
      return expect(!win.isDestroyed() && win.isVisible(), 'window went away');
    });

    // the real thing: win.close() -> dirty -> Save -> renderer writes a file -> window closes
    await step('close: real win.close() with unsaved changes saves, then the window closes', async () => {
      await ctl({ dirty: true, name: 'smoke-doc.jdcad', saveResult: true, writeOnSave: true, dirtyHangs: false });
      state.dirty = false;
      smoke.answer = 0;
      smoke.messages.length = 0;
      const closed = new Promise((r) => win.once('closed', r));
      win.setBounds({ x: 40, y: 50, width: 1280, height: 800 }); // the 'restore' launch expects this
      await sleep(300);
      win.close();
      await Promise.race([closed, sleep(10000).then(() => { throw new Error('window did not close'); })]);
      return expect(fs.existsSync(path.join(SMOKE_TMP, 'saved-on-close.jdcad')) && smoke.messages[0] === 'Save changes to smoke-doc.jdcad?', smoke.messages.join());
    });
    await step('main: window-state.json written on close', () => expect(typeof readJson('window-state.json').width === 'number'));
  } catch (err) {
    check('smoke driver', false, String((err && err.stack) || err));
  }
  clearTimeout(watchdog);
  finish();
}

// ───────────────────────────── lifecycle ─────────────────────────────

app.on('second-instance', (_e, argv, cwd) => handleSecondInstance(argv, cwd));
app.on('window-all-closed', () => { if (!SMOKE) app.quit(); });
app.on('will-quit', () => { if (ai) ai.remove(); });

app.whenReady().then(() => {
  Menu.setApplicationMenu(null); // no default menu: the programs draw their own and handle Ctrl+Z etc.
  secureSession(session.defaultSession);
  registerAppProtocol();
  loadHubPrefs();
  backupSettingsOnNewVersion();
  registerIpc();
  let cadPrefs = {};
  try { cadPrefs = JSON.parse(stripBOM(fs.readFileSync(path.join(app.getPath('userData'), 'prefs.json'), 'utf8'))) || {}; } catch { cadPrefs = {}; }
  applyThemePref(cadPrefs.theme);
  const missing = ['index.html', 'hub.html'].map((f) => path.join(DIST_DIR, f)).filter((f) => !fs.existsSync(f));
  if (missing.length) {
    const msg = `The app files were not found:\n${missing.join('\n')}\n\nRun "npm run build" first.`;
    if (SMOKE) console.error(`[smoke] ${msg}`);
    else dialog.showErrorBox('AlmostCAD', msg);
    app.exit(1);
    return;
  }
  startup.t0 = Date.now();
  if (SMOKE) startup.done = true; // no loading screen: JDcad's tab shows at once
  else state.splash = createSplash();
  const win = createHubWindow();
  if (SMOKE) openProgram('jdcad');
  else {
    createCadView(); // JDcad loads behind the loading screen; its tab opens when it is chosen
    splashProgress('Starting AlmostCAD…', 0.08);
    startup.cap = setTimeout(() => maybeFinishStartup(true), MAX_SPLASH_MS);
  }
  handOver(startupFiles); // a double-clicked .jdcad / .pdf: its tab shows when the loading screen goes
  initAutomation().catch((err) => console.error('AI control:', err));
  startUpdates();
  if (SMOKE) runSmoke(win);
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
