/**
 * JDCAD: host abstraction. The renderer talks to "the host" only through `host` from this module, never to
 * `window.jdcadHost` (Electron preload bridge) or to the DOM file APIs directly.
 *
 *   host.isDesktop                           true when the Electron bridge (window.jdcadHost) exists, evaluated per access
 *   Desktop: every call is delegated to window.jdcadHost.     Browser: the fallback below (same API, same result shapes).
 *
 *   openFile({filters}) / importFile({filters, binary})  -> {path, name, text} | {path, name, bytes: Uint8Array} | null (cancelled)
 *   openPath(absPath)                                     -> {path, name, text}                 (desktop only; throws in a browser)
 *   pathForFile(file)                                     -> the path on disk of a File dropped on the window, or null
 *                                                            (a browser has none; synchronous)
 *   saveFile({path, text}) -> {path}      saveFileAs({defaultName, text, filters}) -> {path, name} | null
 *   exportFile({defaultName, data: string | Uint8Array, filters}) -> path | null
 *   pickFolder({title, defaultPath}) -> absolute folder | null (browser: null)   fileExists(absPath) -> bool (browser: false)
 *   getRecent() -> [{path, name, time}] (max 12, newest first)     addRecent(path) -> list      clearRecent() -> []
 *   removeRecent(path) -> list (one file off the list)
 *   getPrefs() -> object      setPrefs(object) -> the stored object (the whole object is replaced)
 *   autosaveWrite({id, text, name, path}) -> {id, time, size} | null (browser storage blocked)    autosaveClear(id)
 *   autosaveList() -> [{id, time, size, text, name, path}] newest first (the recovery copies: src/app/recovery.js)   (ids: [A-Za-z0-9][A-Za-z0-9._-]{0,79})
 *   (0.113.0 c114v) version history, the versions folder of a design file (src/doc/versions.js has the rules; each call
 *     takes {path, folder}: the design file and Preferences > Versions' folder, '' = beside the design):
 *     versionsList() -> {dir, exists, mtime, size, user, index | null, thumbs: {'v3.png': data URL}}
 *     versionsKeep({n, text}) -> {kept} the design file as it is now kept as v<n>.ac3d (text: what a browser keeps instead)
 *     versionsWrite({files: [{name, text | dataUrl | copy}], remove: [names], index, latestText}) -> {written, removed}
 *     versionsRead({name: 'v3.ac3d' | 'latest'}) -> {text}
 *     (a browser keeps them in its IndexedDB, by the file's name, with the latest design's text: latestText)
 *   appInfo() -> {version, platform, userData, isPackaged, ...}    showItemInFolder(path)    openExternal(httpsUrl)
 *   setTitle(title)    setDirty(bool)    printPdf({html, landscape, pageSize, defaultName, outline}) -> path | null (outline:
 *     a bookmark title a page, 0.67.0; the browser's print leaves them out)
 *   writeFile({path, data, overwrite}) -> {path, size}   printPdfTo({...printPdf args, path, overwrite}) -> {path, size}
 *     no dialog (AI control exports); an existing file is only replaced with overwrite. Browser: a download.
 *   automationStatus() -> {available, enabled, port, calls, bridge, claude: [{file, exists, added}]}
 *   automationSetEnabled(bool) -> status      automationInstallClaude() -> {results: [{file, changed, backup}], status}
 *   updateStatus() -> {status, version, percent, installed, channel, checkedAt, message, ...} (electron/updates.cjs)
 *   updateCheck({feed, channel}?) -> the same after a check (failed: true + message when it could not check); feed /
 *     channel = what Preferences > Updates shows before OK (this check only); browser: status 'off'
 *   onAutomationCall(cb)  cb({method, params}) -> Promise<{ok, result} | {ok: false, error}> (calls from the MCP bridge)
 *   onOpenTakeoff(cb)     cb(path, opts?) -> Promise<{...}>: a takeoff file JD Takeoff sent (the TAKEOFF workspace opens it); opts: { wait, newDesign, shopDrawing } (the step bar's send)
 *   jductcamRequest({port, method, path: '/api/...', body}) -> {ok, status, json | text, error}   (loopback JDuctCAM only)
 *   jductcamFind() -> folder holding ductcam_ui.py | null      jductcamLaunch({port}) -> {pid} (folder, Python: the saved settings)
 *   jductcamSendJob({name, doc}) -> {ok, name, opened, items_total, items_ok, ...} | {ok: false, error} (TAKEOFF's send)
 *   cadDownloads({match}) -> [{path, name, size, mtime}] STEP / zip files in the Downloads folder, newest first
 *   watchCadDownloads() -> {folder}   unwatchCadDownloads()   onCadDownload(cb) cb({path, name, size, mtime}) for each one
 *     that finishes downloading while watched   readCadFile(path) -> {path, name, bytes}   (Insert McMaster-Carr Part;
 *     a browser has no Downloads folder: nothing is listed or watched, and Choose File… reads the file instead)
 *   readPdfFile(path) -> {path, name, bytes}   a .pdf by its path (the TAKEOFF workspace's sheet from the AI control; a
 *     browser cannot: Open Sheet… reads the file instead)
 *   readModelFile(path) -> {path, name, bytes}   an .ifc or .rvt by its path (TAKEOFF's Models, read again when the
 *     design opens; a browser cannot: Load Model… reads the file instead)
 *   shopTableRead(name) -> text | null   shopTableWrite({name, text}) -> {path}   the shop's own tables (hanger-tables.json) in
 *     the settings folder (a browser keeps them in its storage); only the names in SHOP_TABLE_FILES; text null removes one
 *   myAppearancesList() -> {folder, items: [{file, record}], problems: [{file, error}]}   My Appearances: one file per
 *     finish in Documents\JDcad\My Appearances (a browser keeps them in its storage: folder null)
 *   myAppearanceSave({record}) -> {folder, file, path}   myAppearanceDelete({file}) -> {trashed, path, movedTo?} (the
 *     Recycle Bin; never deleted for good)
 *   myEnvironmentsList() -> {folder, items: [{file, size, mtime}], problems}   My Environments: the .hdr / .exr panoramas
 *     RENDER's Scene Settings attaches, one file each in Documents\JDcad\My Environments (a browser keeps them in its
 *     IndexedDB: folder null)   myEnvironmentAdd({name, bytes}) -> {folder, file, path}   myEnvironmentRead({file}) ->
 *     {file, bytes}   myEnvironmentDelete({file}) -> {trashed, path, movedTo?} (the Recycle Bin)
 *   (0.113.0) sketchFonts() -> [{family, style, bold, italic, weight, path}] the installed fonts (the sketch's Text; a
 *     browser: [], only the fonts the program carries)   sketchFontRead(path) -> Uint8Array of a listed font's file
 *   readImageFile(absPath) -> {path, name, bytes}   a .png / .jpg by its path (0.113.0: the AI tool's Decal; a browser
 *     cannot: Choose Picture… reads the picked file instead)
 *   readEnvironmentFile(absPath) -> {path, name, bytes}   a .hdr / .exr anywhere on the PC (the AI tool's attach; a
 *     browser cannot: Attach Custom Environment… reads the picked file instead)
 *     pageSize: 'Letter' | 'Legal' | 'Tabloid' | 'A3' | 'A4' (portrait sizes) or {width, height} in MICRONS (25400 per inch);
 *     landscape makes the sheet wider than tall; a browser can only open the print dialog, so it resolves null.
 *   onOpenFile(cb)  onRequestDirtyState(cb) (cb -> {dirty, name})  onRequestSave(cb) (cb -> Promise, resolve false = cancelled)
 *   onRecoveryRequest(cb) (cb('now' | 'discard'): the hub asks for the recovery copy now / for it to go)
 *   onPaletteRequest(cb) (cb({kind: 'list'}) -> commands, cb({kind: 'run', id, ws}) -> {ok, reason}: the hub's Ctrl+K palette)
 *     each returns an unsubscribe function; rendererReady() tells the shell the page is up (call it after registering them).
 *   bootProgress(text, fraction) -> the JDcad hub's loading screen shows how far the start-up is (browser: nothing)
 *   (0.113.0 c115a) scripts and add-ins, <user data>\Scripts and AddIns\<name>\ (electron/scripts.cjs; browser:
 *     localStorage, src/scripting/browserStore.js): scriptsList() -> {folder, items: [{name, dir, manifest (text | null)}]}
 *     scriptsRead({name, file}) -> {text}   scriptsWrite({name, file, text})   scriptsCreate({name, files}) -> {created} | {exists}
 *     scriptsRemove({name}) -> {trashed, path, movedTo?}   scriptsEdit({name, file}) -> {opened}   scriptsFolder({name?})
 *     scriptsSeed({samples: [{name, files}]}) -> {added: [names]} (each sample once, ever)   scriptsFetch({name, url, method,
 *     headers, body}) -> {status, ok, headers, text} (an add-in allowed the network)
 *
 * Browser fallback: open/import use a hidden <input type=file>; save/saveAs/export download a Blob; recent, prefs and
 * autosave live in localStorage (every access wrapped, with an in-memory fallback when storage is blocked or full);
 * printPdf opens a window and calls print(); setDirty arms a beforeunload warning.
 * Nothing here touches window/document/localStorage until a method is called, so the module imports cleanly in Node.
 */

import { isWeb } from '../core/web.js';
import { DESIGN_EXT, SAVE_FILTER, OPEN_FILTER } from './designfile.js';
import { isBinaryFormat } from './formats.js';
import * as webfiles from './webfiles.js';
import * as webstore from './webstore.js';
import { browserTemplates } from './templates.js';
import { browserScripts } from '../scripting/browserStore.js'; // --- 0.113.0 c115a ---

/** Real files through the browser's pickers: the web version's (a plain dev page keeps the file input and downloads). */
const pickers = () => isWeb() && webfiles.available();

const MAX_RECENT = 12;
const MICRONS_PER_INCH = 25400;
const KEY_RECENT = 'jdcad.recent';
const KEY_PREFS = 'jdcad.prefs';
const KEY_AUTOSAVE = 'jdcad.autosave.';
const KEY_CORRECTIONS = 'jdcad.corrections.';
const KEY_MY_APPEARANCES = 'jdcad.myAppearances';
/** The shop's own table files (the settings folder's, or a browser's storage): a call names one of these and nothing else. */
export const SHOP_TABLE_FILES = Object.freeze(['hanger-tables.json']);
const KEY_SHOP_TABLE = (name) => `jdcad.shopTable.${name}`;
const IDB_NAME = 'jdcad';
const IDB_ENVS = 'myEnvironments';
// --- 0.113.0 c114v --- a browser's versions (by the design's file name; versionsList / Keep / Write / Read)
const IDB_VERSIONS = 'versions';
const AUTOSAVE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i; // same rule as the desktop shell, so ids behave alike everywhere
const NAMED_PAGES = { Letter: [8.5, 11], Legal: [8.5, 14], Tabloid: [11, 17], A3: [11.69, 16.54], A4: [8.27, 11.69] };

export { OPEN_FILTER };
export const DESIGN_FILTER = SAVE_FILTER; // Save As: new designs are .ac3d (Open takes .ac3d and .jdcad: OPEN_FILTER)
export const ALL_FILTER = { name: 'All files', extensions: ['*'] };

// ───────────────────────────── pure helpers (exported for tests) ─────────────────────────────

/** File name part of a Windows or POSIX path. */
export const basename = (p) => String(p ?? '').split(/[\\/]/).pop();

const stripBOM = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);
// --- 0.113.0 c114i --- a file Open reads: a mesh that may be binary (STL) or is a zip (3MF) as bytes, the rest as text
const opened = async (file, name) => (isBinaryFormat(name) ? { bytes: new Uint8Array(await file.arrayBuffer()) } : { text: stripBOM(await file.text()) });
const byteLength = (s) => new TextEncoder().encode(s).length;

/** Extensions of the dialog filters without dot or wildcard ('*' entries dropped): [{extensions:['dxf']}] -> ['dxf']. */
function filterExtensions(filters) {
  const out = [];
  for (const f of Array.isArray(filters) ? filters : []) {
    for (const e of f?.extensions ?? []) {
      const x = String(e).replace(/^\*?\./, '');
      if (x && x !== '*' && !out.includes(x)) out.push(x);
    }
  }
  return out;
}

/** <input accept> value from dialog filters: ".ac3d,.jdcad,.dxf", or '' (any file) when no filter names an extension. */
export const acceptFromFilters = (filters) => filterExtensions(filters).map((x) => '.' + x).join(',');

/** Adds the first filter's extension when `name` has none ('part' -> 'part.ac3d'); strips any directory part. */
export function ensureExtension(name, filters) {
  const n = basename(name) || 'untitled';
  if (/\.[^./\\]+$/.test(n)) return n;
  const [ext] = filterExtensions(filters);
  return ext ? `${n}.${ext}` : n;
}

/**
 * Final sheet size in inches. Named sizes are portrait; {width,height} is in microns and taken literally.
 * `landscape` swaps the sides when needed so the sheet ends up wider than tall.
 */
export function pageSizeInches(pageSize, landscape = false) {
  let w;
  let h;
  if (pageSize && typeof pageSize === 'object') {
    w = Number(pageSize.width) / MICRONS_PER_INCH;
    h = Number(pageSize.height) / MICRONS_PER_INCH;
    if (!(w > 0 && h > 0)) throw new TypeError('pageSize {width,height} must be positive microns');
  } else {
    const named = NAMED_PAGES[pageSize ?? 'Letter'];
    if (!named) throw new TypeError(`Unknown pageSize "${pageSize}" (use ${Object.keys(NAMED_PAGES).join(', ')} or {width,height} in microns)`);
    [w, h] = named;
  }
  return landscape && w < h ? { width: h, height: w } : { width: w, height: h };
}

/** Puts a <style> at the start of the document's <head> (creating one if needed), after any doctype. */
export function injectStyle(html, css) {
  const s = String(html);
  const style = `<style>${css}</style>`;
  const head = /<head[^>]*>/i.exec(s);
  if (head) return s.slice(0, head.index + head[0].length) + style + s.slice(head.index + head[0].length);
  const root = /<html[^>]*>/i.exec(s);
  if (root) return s.slice(0, root.index + root[0].length) + `<head>${style}</head>` + s.slice(root.index + root[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(s);
  const at = doctype ? doctype[0].length : 0;
  return s.slice(0, at) + style + s.slice(at);
}

/** Recent list with `p` moved to the front, capped at 12. */
export function pushRecent(list, p, now = Date.now()) {
  const rest = cleanRecent(list).filter((e) => e.path !== p);
  return [{ path: p, name: basename(p), time: now }, ...rest].slice(0, MAX_RECENT);
}

/** Drops malformed entries from a stored recent list. */
export function cleanRecent(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((e) => e && typeof e.path === 'string' && e.path)
    .map((e) => ({ path: e.path, name: typeof e.name === 'string' ? e.name : basename(e.path), time: Number(e.time) || 0 }))
    .slice(0, MAX_RECENT);
}

function checkAutosaveId(id) {
  if (typeof id !== 'string' || !AUTOSAVE_ID.test(id) || WINDOWS_DEVICE_NAME.test(id)) throw new TypeError('autosave id must match [A-Za-z0-9][A-Za-z0-9._-]{0,79}');
  return id;
}

/** localStorage with JSON values; an in-memory map takes over for keys storage refuses (blocked, private mode, quota). */
function makeKv() {
  const mem = new Map();
  const ls = () => {
    try {
      return globalThis.localStorage ?? null;
    } catch {
      return null; // even reading the property can throw (SecurityError)
    }
  };
  return {
    get(key, fallback) {
      try {
        const raw = mem.has(key) ? mem.get(key) : ls()?.getItem(key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    /** true when the value reached localStorage (false: kept in memory only). */
    set(key, value) {
      const raw = JSON.stringify(value);
      try {
        const s = ls();
        if (s) {
          s.setItem(key, raw);
          mem.delete(key);
          return true;
        }
      } catch {
        /* quota exceeded or blocked */
      }
      mem.set(key, raw);
      return false;
    },
    remove(key) {
      mem.delete(key);
      try {
        ls()?.removeItem(key);
      } catch {
        /* ignore */
      }
    },
    keys(prefix) {
      const out = new Set([...mem.keys()].filter((k) => k.startsWith(prefix)));
      try {
        const s = ls();
        for (let i = 0; s && i < s.length; i++) {
          const k = s.key(i);
          if (k && k.startsWith(prefix)) out.add(k);
        }
      } catch {
        /* ignore */
      }
      return [...out];
    },
  };
}

// ───────────────────────────── browser DOM helpers ─────────────────────────────

function doc() {
  const d = globalThis.document;
  if (!d) throw new Error('No DOM available: this needs a browser or the AlmostCAD desktop shell');
  return d;
}

/** Shows the browser's file chooser through a hidden <input type=file>; resolves the chosen File, or null when cancelled. */
function pickFile(accept) {
  return new Promise((resolve) => {
    const d = doc();
    const input = d.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.style.display = 'none';
    let settled = false;
    const done = (file) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file ?? null);
    };
    input.addEventListener('change', () => done(input.files && input.files[0]));
    input.addEventListener('cancel', () => done(null));
    d.body.appendChild(input);
    input.click();
  });
}

/** Saves `data` (string, bytes or ArrayBuffer) through a temporary <a download>. */
function download(name, data) {
  const d = doc();
  const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
  const a = d.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  d.body.appendChild(a);
  a.click();
  a.remove();
  const timer = setTimeout(() => URL.revokeObjectURL(url), 30000); // some browsers read the blob lazily
  timer?.unref?.();
}

function detectPlatform() {
  const p = String(globalThis.navigator?.platform ?? '');
  return /^win/i.test(p) ? 'win32' : /^mac/i.test(p) ? 'darwin' : 'linux';
}

// ───────────────────────────── browser fallback ─────────────────────────────

/** The same API as window.jdcadHost, implemented with plain web APIs. Exported so tests can build fresh instances. */
export function createBrowserHost() {
  const kv = makeKv();
  const state = { dirty: false, dirtyCb: null, unloadBound: false };

  /** Warn before the tab closes while the document has unsaved changes. */
  function bindUnload() {
    if (state.unloadBound || typeof globalThis.addEventListener !== 'function') return;
    state.unloadBound = true;
    globalThis.addEventListener('beforeunload', (e) => {
      let dirty = state.dirty;
      try {
        const r = state.dirtyCb?.();
        if (r && typeof r.then !== 'function') dirty = !!r.dirty; // a sync answer is authoritative; a promise cannot be awaited here
      } catch {
        /* keep the setDirty state */
      }
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = '';
    });
  }

  return {
    // your own templates (0.35.0): the browser's store, the web suite's one library (src/io/templates.js)
    ...browserTemplates(webstore),
    ...browserScripts(), // --- 0.113.0 c115a --- scripts and add-ins in the browser's store
    // (0.31, the web version: where the browser can (Chrome, Edge) a real file is opened and saved back into, and
    // remembered for Recent - webfiles.js; elsewhere a file input and downloads)
    async openFile({ filters = [OPEN_FILTER, ALL_FILTER] } = {}) {
      if (pickers()) {
        const r = await webfiles.pickOpen(filters);
        return r ? { path: r.path, name: r.name, ...(await opened(r.file, r.name)) } : null;
      }
      const f = await pickFile(acceptFromFilters(filters));
      return f ? { path: f.name, name: f.name, ...(await opened(f, f.name)) } : null;
    },
    pathForFile() { return null; },
    async openPath(p) {
      const r = webfiles.isWebPath(p) ? await webfiles.readPath(p) : null;
      if (r) return { path: r.path, name: r.name, ...(await opened(r.file, r.name)) };
      throw new Error(webfiles.isWebPath(p) ? `${basename(p)} is no longer known to this browser: open it with Open` : 'openPath needs the desktop app: a browser cannot reopen a file by path (use openFile)');
    },
    async saveFile({ path, text } = {}) {
      if (webfiles.isWebPath(path) && (await webfiles.writePath(path, String(text ?? '')))) return { path };
      if (pickers()) return this.saveFileAs({ defaultName: basename(path) || `Untitled${DESIGN_EXT}`, text });
      download(basename(path) || `untitled${DESIGN_EXT}`, String(text ?? ''));
      return { path };
    },
    async saveFileAs({ defaultName = `Untitled${DESIGN_EXT}`, text = '', filters = [DESIGN_FILTER, ALL_FILTER] } = {}) {
      const name = ensureExtension(defaultName, filters);
      if (pickers()) {
        const r = await webfiles.pickSave(basename(name), filters);
        if (!r) return null;
        await webfiles.writeHandle(r.handle, String(text));
        return { path: r.path, name: r.name };
      }
      download(name, String(text));
      return { path: name, name };
    },
    async exportFile({ defaultName = 'export', data = '', filters } = {}) {
      const name = ensureExtension(defaultName, filters);
      if (pickers()) {
        const r = await webfiles.pickSave(basename(name), filters);
        if (!r) return null;
        await webfiles.writeHandle(r.handle, data);
        return r.name;
      }
      download(name, data);
      return name;
    },
    async pickFolder() {
      return null; // a web page cannot write into a folder: callers fall back to one download
    },
    async fileExists() {
      return false;
    },
    async importFile({ filters, binary = false } = {}) {
      const f = pickers() ? (await webfiles.pickOpen(filters))?.file || null : await pickFile(acceptFromFilters(filters));
      if (!f) return null;
      if (binary) return { path: f.name, name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
      return { path: f.name, name: f.name, text: stripBOM(await f.text()) };
    },

    async getRecent() {
      return cleanRecent(kv.get(KEY_RECENT, []));
    },
    async addRecent(p) {
      const list = pushRecent(kv.get(KEY_RECENT, []), String(p));
      kv.set(KEY_RECENT, list);
      return list;
    },
    async clearRecent() {
      kv.remove(KEY_RECENT);
      return [];
    },
    async removeRecent(p) {
      const list = cleanRecent(kv.get(KEY_RECENT, [])).filter((e) => e.path !== String(p));
      kv.set(KEY_RECENT, list);
      return list;
    },

    async getPrefs() {
      const p = kv.get(KEY_PREFS, {});
      return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
    },
    async setPrefs(obj) {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new TypeError('prefs must be a plain object');
      const clean = JSON.parse(JSON.stringify(obj));
      kv.set(KEY_PREFS, clean);
      return clean;
    },

    async autosaveWrite({ id, text, name = '', path = '' } = {}) {
      checkAutosaveId(id);
      const rec = { time: Date.now(), text: String(text ?? ''), name: String(name ?? ''), path: String(path ?? '') };
      return kv.set(KEY_AUTOSAVE + id, rec) ? { id, time: rec.time, size: byteLength(rec.text) } : null;
    },
    async autosaveList() {
      const out = [];
      for (const key of kv.keys(KEY_AUTOSAVE)) {
        const r = kv.get(key, null);
        if (r && typeof r.text === 'string') out.push({ id: key.slice(KEY_AUTOSAVE.length), time: Number(r.time) || 0, size: byteLength(r.text), text: r.text, name: typeof r.name === 'string' ? r.name : '', path: typeof r.path === 'string' ? r.path : '' });
      }
      return out.sort((a, b) => b.time - a.time);
    },
    async autosaveClear(id) {
      kv.remove(KEY_AUTOSAVE + checkAutosaveId(id));
      return true;
    },

    // --- 0.113.0 c114v --- version history in the browser's IndexedDB: a record per name, keyed "<file>\0<name>";
    // '@latest' is the design as last saved (a page cannot read a downloaded file back), so the next Save can keep it
    async versionsList({ path } = {}) {
      const recs = await versionRecords(path);
      const latest = recs.get('@latest');
      const thumbs = {};
      for (const [n, r] of recs) if (/^v\d+\.png$/.test(n) && typeof r.value === 'string') thumbs[n] = r.value;
      return { dir: null, exists: !!latest, mtime: latest?.time || 0, size: latest ? byteLength(latest.value) : 0, user: '', index: recs.get('versions.json')?.value || null, thumbs };
    },
    async versionsKeep({ path, n, text } = {}) {
      if (!Number.isInteger(n) || n < 1) throw new TypeError('versions: a version number is a whole number from 1');
      let t = null;
      if (webfiles.isWebPath(path)) { try { const r = await webfiles.readPath(path); if (r) t = stripBOM(await r.file.text()); } catch { t = null; } }
      if (t == null) t = (await idbGet(IDB_VERSIONS, versionKey(path, '@latest')))?.value ?? (typeof text === 'string' ? text : null);
      if (t == null) return { kept: false, dir: null };
      await idbPut(IDB_VERSIONS, { key: versionKey(path, `v${n}.ac3d`), value: t, time: Date.now() });
      return { kept: true, dir: null };
    },
    async versionsWrite({ path, files = [], remove = [], index, latestText } = {}) {
      let written = 0, removed = 0;
      for (const f of files) {
        if (!VERSION_NAME.test(String(f?.name))) throw new TypeError('versions: not a versions-folder name');
        let value = f.text ?? f.dataUrl ?? null;
        if (typeof f.copy === 'string') value = (await idbGet(IDB_VERSIONS, versionKey(path, f.copy)))?.value ?? null;
        if (typeof value !== 'string') continue;
        await idbPut(IDB_VERSIONS, { key: versionKey(path, f.name), value, time: Date.now() });
        written++;
      }
      for (const n of remove) { await idbDelete(IDB_VERSIONS, versionKey(path, String(n))); removed++; }
      if (typeof latestText === 'string') await idbPut(IDB_VERSIONS, { key: versionKey(path, '@latest'), value: latestText, time: Date.now() });
      if (index !== undefined) await idbPut(IDB_VERSIONS, { key: versionKey(path, 'versions.json'), value: index, time: Date.now() });
      return { dir: null, written, removed };
    },
    async versionsRead({ path, name } = {}) {
      if (name === 'latest' && webfiles.isWebPath(path)) {
        const r = await webfiles.readPath(path).catch(() => null);
        if (r) return { text: stripBOM(await r.file.text()) };
      }
      const rec = await idbGet(IDB_VERSIONS, versionKey(path, name === 'latest' ? '@latest' : String(name)));
      if (typeof rec?.value !== 'string') throw new Error(`${name === 'latest' ? 'The design' : name} is not kept in this browser any more`);
      return { text: rec.value };
    },

    // the takeoff's correction log (TAKEOFF, 0.32.0): one JSONL text per drawing set, appended; in the page's storage
    async correctionsLog({ key, text } = {}) {
      const k = KEY_CORRECTIONS + String(key || 'takeoff').slice(0, 200);
      const was = kv.get(k, '');
      const now = (typeof was === 'string' ? was : '') + String(text ?? '');
      return kv.set(k, now) ? { key: String(key || 'takeoff'), size: byteLength(now) } : null;
    },
    async correctionsRead(key) {
      const v = kv.get(KEY_CORRECTIONS + String(key || 'takeoff').slice(0, 200), '');
      return typeof v === 'string' ? v : '';
    },

    async shopTableRead(name) {
      if (!SHOP_TABLE_FILES.includes(name)) throw new TypeError(`no shop table named ${name}`);
      const v = kv.get(KEY_SHOP_TABLE(name), null);
      return typeof v === 'string' ? v : null;
    },
    async shopTableWrite({ name, text } = {}) {
      if (!SHOP_TABLE_FILES.includes(name)) throw new TypeError(`no shop table named ${name}`);
      if (text == null) kv.set(KEY_SHOP_TABLE(name), null);
      else if (typeof text === 'string') kv.set(KEY_SHOP_TABLE(name), text);
      else throw new TypeError('text must be a string');
      return { path: name };
    },
    // My Appearances: a web page has no Documents folder, so they stay in its storage (one list, a file name each)
    async myAppearancesList() {
      const items = kv.get(KEY_MY_APPEARANCES, []);
      const ok = Array.isArray(items) ? items.filter((it) => it && typeof it.file === 'string' && it.record && typeof it.record.id === 'string') : [];
      return { folder: null, items: ok.sort((a, b) => a.file.localeCompare(b.file)), problems: [] };
    },
    async myAppearanceSave({ record } = {}) {
      if (!record || typeof record !== 'object' || typeof record.id !== 'string' || typeof record.name !== 'string' || !record.name.trim()) throw new TypeError('record must be an appearance with an id and a name');
      const items = (await this.myAppearancesList()).items;
      let file = items.find((it) => it.record.id === record.id)?.file;
      if (!file) {
        const base = record.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'Appearance';
        file = `${base}.json`;
        for (let k = 2; items.some((it) => it.file.toLowerCase() === file.toLowerCase()); k++) file = `${base} (${k}).json`;
      }
      const rec = JSON.parse(JSON.stringify(record));
      kv.set(KEY_MY_APPEARANCES, [...items.filter((it) => it.file !== file), { file, record: rec }]);
      return { folder: null, file, path: file };
    },
    async myAppearanceDelete({ file } = {}) {
      const items = (await this.myAppearancesList()).items;
      if (!items.some((it) => it.file === file)) throw new Error('No such appearance in My Appearances');
      kv.set(KEY_MY_APPEARANCES, items.filter((it) => it.file !== file));
      return { trashed: false, path: file };
    },

    // My Environments: a web page has no Documents folder; the pictures (megabytes each) go in its IndexedDB
    async myEnvironmentsList() {
      const all = await idbAll(IDB_ENVS);
      return { folder: null, items: all.map((r) => ({ file: r.file, size: r.size, mtime: r.mtime })).sort((a, b) => a.file.localeCompare(b.file)), problems: [] };
    },
    async myEnvironmentAdd({ name, bytes } = {}) {
      const u = bytes instanceof Uint8Array ? bytes : bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : null;
      if (!u || !u.length) throw new TypeError('bytes must be the picture\'s bytes');
      const m = /^(.*?)(\.(?:hdr|exr))?$/i.exec(String(name ?? '').trim());
      const ext = (m[2] || '.hdr').toLowerCase();
      // as the desktop app names them (electron/myenvironments.cjs): a scene keeps the name, at most 100 characters
      let base = m[1].replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 100) || 'Environment';
      if (base.startsWith('.')) base = `_${base}`;
      const taken = new Set((await idbAll(IDB_ENVS)).map((r) => r.file.toLowerCase()));
      let file = `${base}${ext}`;
      for (let k = 2; taken.has(file.toLowerCase()); k++) file = `${base} (${k})${ext}`;
      await idbPut(IDB_ENVS, { file, bytes: u.slice().buffer, size: u.length, mtime: Date.now() });
      return { folder: null, file, path: file };
    },
    async myEnvironmentRead({ file } = {}) {
      const r = await idbGet(IDB_ENVS, String(file ?? ''));
      if (!r) throw new Error('No such environment in My Environments');
      return { file: r.file, bytes: new Uint8Array(r.bytes) };
    },
    async myEnvironmentDelete({ file } = {}) {
      const r = await idbGet(IDB_ENVS, String(file ?? ''));
      if (!r) throw new Error('No such environment in My Environments');
      await idbDelete(IDB_ENVS, r.file);
      return { trashed: false, path: r.file };
    },
    async readImageFile() {
      throw new Error('A web page cannot read a file by its path: use Choose Picture… instead');
    },
    async readEnvironmentFile() {
      throw new Error('A web page cannot read a file by its path: use Attach Custom Environment… instead');
    },
    // (0.113.0) a web page lists no installed fonts: the sketch's Text uses the fonts the program carries
    async sketchFonts() { return []; },
    async sketchFontRead() { throw new Error('A web page cannot read the installed fonts: pick a font the program carries'); },

    async appInfo() {
      return { version: 'web', platform: detectPlatform(), userData: null, isPackaged: false, arch: '', versions: {} };
    },
    async showItemInFolder() {
      return false; // a web page cannot reveal files
    },
    async openExternal(url) {
      const u = new URL(String(url));
      if (u.protocol !== 'https:') throw new TypeError('openExternal: only https:// links are allowed');
      globalThis.open?.(u.href, '_blank', 'noopener,noreferrer');
      return true;
    },
    async setTitle(title) {
      if (globalThis.document) globalThis.document.title = String(title);
      return true;
    },
    async setDirty(dirty) {
      state.dirty = !!dirty;
      bindUnload();
      return true;
    },
    async printPdf({ html, landscape = false, pageSize = 'Letter', defaultName } = {}) {
      const { width, height } = pageSizeInches(pageSize, landscape);
      // window.open must run synchronously inside the click handler, before any await
      const win = typeof globalThis.open === 'function' ? globalThis.open('', '_blank') : null;
      if (!win) throw new Error('Pop-up blocked: allow pop-ups for this page to print');
      win.document.open();
      win.document.write(injectStyle(String(html ?? ''), `@page{size:${width.toFixed(4)}in ${height.toFixed(4)}in}`));
      win.document.close();
      if (defaultName) win.document.title = basename(defaultName).replace(/\.pdf$/i, '');
      await new Promise((r) => setTimeout(r, 300)); // let images and fonts settle
      win.focus();
      win.print();
      return null; // the browser's print dialog decides where the PDF goes
    },

    async writeFile({ path, data = '', overwrite = false } = {}) {
      void overwrite; // a browser download never replaces anything by itself
      const name = basename(path) || 'export';
      download(name, data);
      return { path: name, size: typeof data === 'string' ? byteLength(data) : (data?.byteLength ?? 0) };
    },
    async printPdfTo() {
      throw new Error('Writing a PDF to a file needs the AlmostCAD desktop app');
    },
    async updateStatus() {
      return { status: 'off', version: '', percent: 0, installed: '', channel: 'latest', checkedAt: 0, message: 'Updates come with the AlmostCAD desktop app' };
    },
    async updateCheck() {
      return { status: 'off', version: '', percent: 0, installed: '', channel: 'latest', checkedAt: 0, message: 'Updates come with the AlmostCAD desktop app' };
    },
    async automationStatus() {
      return { available: false, enabled: false, reason: 'AI control needs the AlmostCAD desktop app' };
    },
    async automationSetEnabled() {
      return { available: false, enabled: false, reason: 'AI control needs the AlmostCAD desktop app' };
    },
    async automationInstallClaude() {
      throw new Error('AI control needs the AlmostCAD desktop app');
    },
    async automationSetTools() {
      throw new Error('AI control needs the AlmostCAD desktop app');
    },
    // Local AI runs on the PC: the web version has no models of its own
    async aiConfig() { return { brain: { host: '', port: 1234, model: '', cpuExperts: 0.6 }, worker: { host: '', port: 1234, model: '' }, eval: null }; },
    async aiSetConfig() { throw new Error('Local AI needs the AlmostCAD desktop app'); },
    async aiSetJob() { throw new Error('Local AI needs the AlmostCAD desktop app'); },
    async aiSetEval() { throw new Error('Local AI needs the AlmostCAD desktop app'); },
    async aiTest() { throw new Error('Local AI needs the AlmostCAD desktop app'); },
    async aiRecommend() { return { gpus: [], brain: { on: false }, worker: { on: false }, together: false, why: 'Local AI needs the AlmostCAD desktop app' }; },
    async aiSetup() { throw new Error('Local AI needs the AlmostCAD desktop app'); },
    async aiSetupCancel() { return false; },
    async aiChat() { throw new Error('The brain needs the AlmostCAD desktop app'); },
    async aiChatCancel() { return false; },
    onAiChatChunk() { return () => {}; },
    onAiProgress() { return () => {}; },
    onAutomationCall() {
      return () => {}; // nothing calls a web page
    },
    onOpenTakeoff() {
      return () => {}; // JD Takeoff sends to the desktop app only
    },

    // JDuctCAM from a plain browser: only works when JDuctCAM answers cross-origin requests; never starts it
    async jductcamRequest({ port = 8474, method = 'GET', path = '', body } = {}) {
      if (!/^\/api\//.test(String(path))) throw new Error('AlmostCAM request path must be an /api/ path');
      // the web version never reaches for a program on the visitor's PC (AlmostCAM is the desktop suite's)
      if (isWeb()) return { ok: false, status: 0, error: 'not in the web version' };
      try {
        const res = await fetch(`http://127.0.0.1:${Number(port) || 8474}${path}`, {
          method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
        });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { json = null; }
        return json !== null ? { ok: res.ok, status: res.status, json } : { ok: res.ok, status: res.status, text };
      } catch (e) {
        return { ok: false, status: 0, error: 'not running (or not reachable from a browser)' };
      }
    },
    async jductcamFind() { return null; },
    async jductcamLaunch() { throw new Error('Starting AlmostCAM needs the AlmostCAD desktop app'); },
    async jductcamSendJob() { return { ok: false, error: 'sending to AlmostCAM needs the AlmostCAD desktop app' }; },

    // a web page cannot see the Downloads folder: Choose File… picks the downloaded file instead
    async cadDownloads() { return []; },
    async watchCadDownloads() { return { folder: null }; },
    async unwatchCadDownloads() { return true; },
    onCadDownload() { return () => {}; },
    async readCadFile() { throw new Error('Reading a file by its path needs the AlmostCAD desktop app (use Choose File…)'); },
    async readPdfFile() { throw new Error('Reading a PDF by its path needs the AlmostCAD desktop app (use Open Sheet…)'); },
    async readModelFile() { throw new Error('Reading a model by its path needs the AlmostCAD desktop app (use Load Model…)'); },

    onOpenFile() {
      return () => {}; // nothing hands files to a web page
    },
    onRequestDirtyState(cb) {
      state.dirtyCb = typeof cb === 'function' ? cb : null;
      bindUnload();
      return () => { if (state.dirtyCb === cb) state.dirtyCb = null; };
    },
    onRequestSave() {
      return () => {}; // there is no close prompt to answer in a browser
    },
    onRecoveryRequest() {
      return () => {}; // no hub asks a web page (its own 60 s copies still run)
    },
    onPaletteRequest() {
      return () => {}; // the Ctrl+K palette is the hub's
    },
    // Help (0.34.0): the web hub's (a page by itself opens the Help Center in a new tab)
    async openHelp(opts) {
      let hub = null;
      try { hub = globalThis.parent !== globalThis ? globalThis.parent.__almostHub : null; } catch { hub = null; }
      if (hub?.openHelp) return hub.openHelp({ program: 'jdcad', ...(opts || {}) });
      const q = new URLSearchParams({ mode: 'center', program: 'jdcad', ...(opts?.topic ? { topic: opts.topic } : {}) });
      globalThis.open?.(`help/index.html?${q}`, '_blank', 'noopener');
      return true;
    },
    rendererReady() {},
    bootProgress() {}, // only the desktop hub's loading screen shows it
  };
}

// ───────────────────────────── IndexedDB (the browser's store for big things) ─────────────────────────────

let idbOpen = null;
function idb() {
  idbOpen ??= new Promise((resolve, reject) => {
    const req = globalThis.indexedDB?.open(IDB_NAME, 2); // 2: + versions (0.113.0 c114v)
    if (!req) { reject(new Error('This browser keeps no files (no IndexedDB)')); return; }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_ENVS)) req.result.createObjectStore(IDB_ENVS, { keyPath: 'file' });
      if (!req.result.objectStoreNames.contains(IDB_VERSIONS)) req.result.createObjectStore(IDB_VERSIONS, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB could not open'));
  });
  idbOpen.catch(() => { idbOpen = null; });
  return idbOpen;
}
function idbRun(store, mode, fn) {
  return idb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error || new Error('IndexedDB failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB stopped (is the disk full?)'));
  }));
}
const idbAll = async (store) => (await idbRun(store, 'readonly', (os) => os.getAll())) || [];
const idbGet = (store, key) => idbRun(store, 'readonly', (os) => os.get(key));
const idbPut = (store, value) => idbRun(store, 'readwrite', (os) => os.put(value));
const idbDelete = (store, key) => idbRun(store, 'readwrite', (os) => os.delete(key));
// --- 0.113.0 c114v --- a browser's versions: one record per name of a design's versions folder
const VERSION_NAME = /^(v[1-9]\d{0,6}\.(ac3d|png)|versions\.json)$/;
const versionKey = (p, name) => `${String(p || '').toLowerCase()}\u0000${name}`;
async function versionRecords(p) {
  const pre = versionKey(p, '');
  const list = await idbRun(IDB_VERSIONS, 'readonly', (os) => os.getAll(IDBKeyRange.bound(pre, `${pre}\uffff`))) || [];
  return new Map(list.map((r) => [r.key.slice(pre.length), r]));
}

// ───────────────────────────── the facade ─────────────────────────────

const METHODS = [
  'openFile', 'openPath', 'saveFile', 'saveFileAs', 'exportFile', 'importFile', 'pickFolder', 'fileExists',
  'getRecent', 'addRecent', 'clearRecent', 'removeRecent', 'getPrefs', 'setPrefs',
  'autosaveWrite', 'autosaveList', 'autosaveClear', 'versionsList', 'versionsKeep', 'versionsWrite', 'versionsRead', 'myAppearancesList', 'myAppearanceSave', 'myAppearanceDelete', 'shopTableRead', 'shopTableWrite',
  'myEnvironmentsList', 'myEnvironmentAdd', 'myEnvironmentRead', 'myEnvironmentDelete', 'readEnvironmentFile', 'readImageFile',
  'sketchFonts', 'sketchFontRead',
  'appInfo', 'showItemInFolder', 'openExternal', 'setTitle', 'setDirty', 'printPdf',
  'writeFile', 'printPdfTo', 'updateStatus', 'updateCheck', 'automationStatus', 'automationSetEnabled', 'automationInstallClaude', 'automationSetTools', 'onAutomationCall', 'onOpenTakeoff',
  'jductcamRequest', 'jductcamFind', 'jductcamLaunch', 'jductcamSendJob',
  'cadDownloads', 'watchCadDownloads', 'unwatchCadDownloads', 'onCadDownload', 'readCadFile', 'readPdfFile', 'readModelFile',
  'pathForFile', 'onOpenFile', 'onRequestDirtyState', 'onRequestSave', 'onRecoveryRequest', 'onPaletteRequest', 'rendererReady', 'bootProgress',
  'correctionsLog', 'correctionsRead', 'openHelp',
  'templatesList', 'templatesRead', 'templatesSave', 'templatesDelete', 'templatesImport', 'templatesExport', 'templatesFolder',
  'aiConfig', 'aiSetConfig', 'aiSetJob', 'aiSetEval', 'aiTest', 'aiRecommend', 'aiSetup', 'aiSetupCancel', 'aiChat', 'aiChatCancel', 'onAiChatChunk', 'onAiProgress',
  // --- 0.113.0 c115a --- scripts and add-ins
  'scriptsList', 'scriptsRead', 'scriptsWrite', 'scriptsCreate', 'scriptsRemove', 'scriptsEdit', 'scriptsFolder', 'scriptsSeed', 'scriptsFetch',
];

const bridge = () => {
  const b = globalThis.jdcadHost;
  return b && typeof b === 'object' ? b : null;
};

let fallback = null;

// --- 0.115.0 fix: the scripts' file guard ---
// While a script's call runs (src/scripting/host.js sets `fileGuard.check`), every host call that reads or writes a
// file BY ITS PATH asks the guard first: a script reaches only the files and folders the person picked for it (a file
// window, a folder window) and the designs already open. The file windows themselves (openFile, saveFileAs,
// exportFile, importFile, pickFolder) are the person's answer and pass; what they pick is handed to `fileGuard.picked`.
/** The host calls that take a path, and how to read it from their arguments ('r' read, 'w' write). */
export const PATH_CALLS = Object.freeze({
  openPath: 'r', readCadFile: 'r', readPdfFile: 'r', readModelFile: 'r', readImageFile: 'r', readEnvironmentFile: 'r', fileExists: 'r',
  showItemInFolder: 'r', versionsList: 'r', versionsRead: 'r', saveFile: 'w', writeFile: 'w', printPdfTo: 'w', versionsKeep: 'w', versionsWrite: 'w',
});
const PICKERS = new Set(['openFile', 'importFile', 'saveFileAs', 'exportFile', 'pickFolder']);
export const fileGuard = { check: null, picked: null };
const pathArg = (a) => (typeof a === 'string' ? a : a && typeof a === 'object' ? a.path : undefined);

/** Desktop bridge when present, otherwise the browser fallback; resolved on every call, never at import time. */
export const host = {};
Object.defineProperty(host, 'isDesktop', { enumerable: true, get: () => bridge() !== null });
for (const name of METHODS) {
  host[name] = (...args) => {
    if (fileGuard.check && Object.hasOwn(PATH_CALLS, name)) {
      try { fileGuard.check(pathArg(args[0]), PATH_CALLS[name], name); } catch (e) { return Promise.reject(e); }
    }
    if (fileGuard.picked && PICKERS.has(name)) {
      const seen = fileGuard.picked;
      return Promise.resolve(callHost(name, args)).then((r) => {
        const p = typeof r === 'string' ? r : r?.path;
        if (p) seen(p, name === 'pickFolder' ? 'folder' : 'file');
        return r;
      });
    }
    return callHost(name, args);
  };
}
function callHost(name, args) {
  const b = bridge();
  if (!b) return (fallback ??= createBrowserHost())[name](...args);
  if (typeof b[name] !== 'function') throw new TypeError(`jdcadHost.${name} is missing: the desktop shell is older than this renderer`);
  return b[name](...args);
}

export const HOST_METHODS = Object.freeze([...METHODS]);
