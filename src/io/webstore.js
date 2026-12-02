// The web version's store for what a program keeps between visits and is too big for localStorage (AlmostTakeoff's
// reviews and recovery copies, AlmostPDF's recovery copies): one IndexedDB key-value store. Every call resolves (a
// browser that keeps nothing: get null, set false), so a page never fails over it.
const DB = 'almost-web-store';
const STORE = 'kv';
let dbp = null;

function db() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = globalThis.indexedDB?.open(DB, 1);
    if (!req) { reject(new Error('no IndexedDB')); return; }
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function get(key) {
  try { return (await run('readonly', (s) => s.get(String(key)))) ?? null; } catch { return null; }
}
export async function set(key, value) {
  try { await run('readwrite', (s) => s.put(value, String(key))); return true; } catch { return false; }
}
export async function del(key) {
  try { await run('readwrite', (s) => s.delete(String(key))); return true; } catch { return false; }
}
/** Every [key, value] whose key starts with `prefix`. */
export async function entries(prefix) {
  try {
    const range = globalThis.IDBKeyRange.bound(String(prefix), `${prefix}￿`);
    const keys = await run('readonly', (s) => s.getAllKeys(range));
    const vals = await run('readonly', (s) => s.getAll(range));
    return (keys || []).map((k, i) => [k, vals[i]]);
  } catch {
    return [];
  }
}

/** localStorage with JSON values; nothing thrown (blocked, full, private mode: the value just is not kept). */
export const local = {
  get(key, dflt) {
    try { const v = globalThis.localStorage?.getItem(key); return v == null ? dflt : JSON.parse(v); } catch { return dflt; }
  },
  set(key, value) {
    try { globalThis.localStorage?.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  },
};
