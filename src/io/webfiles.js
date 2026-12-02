// Real files from a web page (the web version, 0.31): where the browser has the File System Access API (Chrome, Edge),
// Open picks a file on the computer and Save writes back into that same file, and the file is remembered (its handle in
// IndexedDB) so Recent can open it again - after the browser asks once to allow it. Elsewhere (Firefox, Safari) the
// callers fall back to a file input and downloads.
//
// A remembered file's "path" is `web:<n>/<file name>`: basename() of it is the file's name, as a desktop path's is.
//
//   available()                                   -> the browser can open and save real files
//   pickOpen(filters) -> { path, name, file } | null      pickOpenMany(filters) -> [{ path, name, file }]
//   pickSave(name, filters) -> { path, name, handle } | null
//   readPath(path) -> { path, name, file } | null (not remembered)      writePath(path, data) -> true | false (not remembered)
//   writeHandle(handle, data)                     isWebPath(path)
const DB = 'almost-web-files';
const STORE = 'handles';
let dbp = null;

/** True where a page can open and save files on the computer itself. */
export const available = () => typeof globalThis.showOpenFilePicker === 'function' && typeof globalThis.showSaveFilePicker === 'function';
export const isWebPath = (p) => /^web:\d+\//.test(String(p || ''));

function db() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = globalThis.indexedDB?.open(DB, 1);
    if (!req) { reject(new Error('This browser keeps no files (no IndexedDB)')); return; }
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

/** The picker's file types from AlmostCAD's filters ({ name, extensions }); '*' is the picker's own "All files". */
function types(filters) {
  const out = [];
  for (const f of filters || []) {
    const ext = (f?.extensions || []).filter((x) => x && x !== '*').map((x) => `.${String(x).replace(/^\./, '')}`);
    if (ext.length) out.push({ description: String(f.name || ext.join(', ')), accept: { 'application/octet-stream': ext } });
  }
  return out;
}

/** Keeps a handle for Recent and Save: -> its path. The same file picked again gets the same path. */
async function remember(handle) {
  try {
    const all = await tx('readonly', (s) => s.getAll());
    const keys = await tx('readonly', (s) => s.getAllKeys());
    for (let i = 0; i < (all || []).length; i++) if (await all[i]?.isSameEntry?.(handle)) return keys[i];
    const n = (keys || []).reduce((m, k) => Math.max(m, Number(/^web:(\d+)\//.exec(k)?.[1]) || 0), 0) + 1;
    const path = `web:${n}/${handle.name}`;
    await tx('readwrite', (s) => s.put(handle, path));
    return path;
  } catch {
    return handle.name; // nowhere to keep it: still opened, just not remembered
  }
}

const aborted = (e) => e && (e.name === 'AbortError' || /aborted|cancel/i.test(String(e.message)));

/** The browser's Open dialog: -> { path (remembered), name, file } | null when cancelled. */
export async function pickOpen(filters) {
  try {
    const t = types(filters);
    const [handle] = await globalThis.showOpenFilePicker({ multiple: false, excludeAcceptAllOption: false, ...(t.length ? { types: t } : {}) });
    if (!handle) return null;
    return { path: await remember(handle), name: handle.name, file: await handle.getFile() };
  } catch (e) {
    if (aborted(e)) return null;
    throw e;
  }
}

/** The browser's Open dialog for several files: -> [{ path, name, file }] (empty when cancelled). */
export async function pickOpenMany(filters) {
  try {
    const t = types(filters);
    const hs = await globalThis.showOpenFilePicker({ multiple: true, excludeAcceptAllOption: false, ...(t.length ? { types: t } : {}) });
    const out = [];
    for (const handle of hs || []) out.push({ path: await remember(handle), name: handle.name, file: await handle.getFile() });
    return out;
  } catch (e) {
    if (aborted(e)) return [];
    throw e;
  }
}

/** The browser's Save dialog: -> { path (remembered), name, handle } | null when cancelled. */
export async function pickSave(name, filters) {
  try {
    const t = types(filters);
    const handle = await globalThis.showSaveFilePicker({ suggestedName: String(name || 'Untitled'), ...(t.length ? { types: t } : {}) });
    return { path: await remember(handle), name: handle.name, handle };
  } catch (e) {
    if (aborted(e)) return null;
    throw e;
  }
}

/** Writes text or bytes into a file handle (all of it, replacing what was there). */
export async function writeHandle(handle, data) {
  const w = await handle.createWritable();
  await w.write(data instanceof ArrayBuffer || ArrayBuffer.isView(data) || typeof data === 'string' ? data : String(data ?? ''));
  await w.close();
}

/** Asks for the file again when the browser forgot it was allowed (once per visit; needs a click to be going on). */
async function allowed(handle, mode) {
  const o = { mode };
  if (typeof handle.queryPermission !== 'function') return true; // (a browser that does not ask: the file is ours)
  if ((await handle.queryPermission(o)) === 'granted') return true;
  return (await handle.requestPermission?.(o)) === 'granted';
}

async function handleOf(path) {
  if (!isWebPath(path)) return null;
  try { return (await tx('readonly', (s) => s.get(String(path)))) || null; } catch { return null; }
}

/** A remembered file read again (Recent): -> { path, name, file } | null when it is not remembered. Throws when refused. */
export async function readPath(path) {
  const handle = await handleOf(path);
  if (!handle) return null;
  if (!(await allowed(handle, 'read'))) throw new Error(`The browser was not allowed to open ${handle.name}`);
  return { path: String(path), name: handle.name, file: await handle.getFile() };
}

/** Save into a remembered file: -> true, or false when it is not remembered (the caller asks where). Throws when refused. */
export async function writePath(path, data) {
  const handle = await handleOf(path);
  if (!handle) return false;
  if (!(await allowed(handle, 'readwrite'))) throw new Error(`The browser was not allowed to save into ${handle.name}`);
  await writeHandle(handle, data);
  return true;
}
