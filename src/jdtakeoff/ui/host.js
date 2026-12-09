// AlmostTakeoff's host: the desktop bridge (window.jdtakeoffHost, electron/jdtakeoff-preload.cjs) or, in a browser (the
// web version, a dev page), a stand-in: a drawing set picked with the browser (a real file where it can: Recent opens it
// again), settings, reviews, glyphs and recovery copies kept by the browser, files saved through it. To AlmostCAD
// TAKEOFF goes through the web hub; AlmostCAM and the AI helper need the desktop app.

import { isWeb } from '../../core/web.js';
import * as webfiles from '../../io/webfiles.js';
import * as store from '../../io/webstore.js';
import { local } from '../../io/webstore.js';
import { browserTemplates } from '../../io/templates.js';

/** Real files through the browser's pickers: the web version's (a plain dev page keeps the file input and downloads). */
const pickers = () => isWeb() && webfiles.available();

const DESKTOP_ONLY = (what) => async () => { throw new Error(`${what} needs the AlmostCAD desktop app`); };

/** A short hash of text (the browser stand-in's review key). */
function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** The browser's index of the OCR readings it keeps (newest first), and how many. */
const OCR_INDEX = 'jdtakeoff.ocrIndex';
const OCR_KEEP = 300;

/** Recent sets: newest first, one row per file, 10 at most. */
const pushRecent = (list, row) => [row, ...(list || []).filter((r) => r && r.path !== row.path)].slice(0, 10);

function browserHost() {
  // (0.31, the web version: settings, recent sets and the glyph library in localStorage, reviews and recovery copies in
  // IndexedDB (src/io/webstore.js), a real file where the browser can open one (webfiles.js: Recent opens it again),
  // To AlmostCAD TAKEOFF through the web hub. A plain dev page keeps the same.)
  const web = isWeb();
  const hub = () => { try { return globalThis.parent?.__almostHub || null; } catch { return null; } };
  const pick = async () => {
    if (pickers()) {
      const r = await webfiles.pickOpen([{ name: 'Drawing set or building model (*.pdf, *.dxf, *.dwg, *.ifc, *.rvt)', extensions: ['pdf', 'dxf', 'dwg', 'ifc', 'rvt'] }]);
      if (!r) return null;
      return { path: r.path, name: r.name, size: r.file.size, mtime: r.file.lastModified, bytes: new Uint8Array(await r.file.arrayBuffer()) };
    }
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.pdf,application/pdf,.dxf,.dwg,.ifc,.rvt';
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return resolve(null);
        resolve({ path: f.name, name: f.name, size: f.size, mtime: f.lastModified, bytes: new Uint8Array(await f.arrayBuffer()) });
      };
      input.click();
    });
  };
  const RECENT = 'jdtakeoff.recent', PREFS = 'jdtakeoff.prefs', GLYPHS = 'jdtakeoff.glyphs';
  return {
    isDesktop: false,
    // your own export layouts (0.35.0): the browser's store, the web suite's one template library
    ...browserTemplates(store),
    openSet: pick,
    async readSet(p) {
      const r = webfiles.isWebPath(p) ? await webfiles.readPath(p) : null;
      if (!r) throw new Error(webfiles.isWebPath(p) ? `${String(p).split('/').pop()} is no longer known to this browser: open it with Open` : 'Opening a drawing set by its path needs the AlmostCAD desktop app');
      return { path: r.path, name: r.name, size: r.file.size, mtime: r.file.lastModified, bytes: new Uint8Array(await r.file.arrayBuffer()) };
    },
    async exportFile({ defaultName, data, filters }) {
      const name = String(defaultName || 'takeoff.csv').split(/[\\/]/).pop();
      if (pickers()) {
        const r = await webfiles.pickSave(name, filters || []);
        if (!r) return null;
        await webfiles.writeHandle(r.handle, data);
        return r.name;
      }
      const a = document.createElement('a');
      const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return a.download;
    },
    writeFile: DESKTOP_ONLY('Writing a file'),
    // (only a remembered file can be opened again from Recent: a name alone cannot)
    async getRecent() { return (local.get(RECENT, []) || []).filter((r) => webfiles.isWebPath(r?.path)).map((r) => ({ ...r, where: 'Opened in this browser' })); },
    async addRecent(p, extra = {}) {
      if (!webfiles.isWebPath(p)) return this.getRecent();
      local.set(RECENT, pushRecent(local.get(RECENT, []), { ...extra, path: String(p), name: String(p).split('/').pop(), time: Date.now() }));
      return this.getRecent();
    },
    async clearRecent() { local.set(RECENT, []); return []; },
    async getPrefs() { return { ...(local.get(PREFS, {}) || {}) }; },
    async setPrefs(o) { const v = { ...(o || {}) }; local.set(PREFS, v); return v; },
    async reviewKey(p, size, mtime) { return (hash(`${p}|${size}|${mtime}`) + hash(`${mtime}|${p}`) + '0000').slice(0, 20); },
    async getReview(key) { return store.get(`jdtakeoff.review.${key}`); },
    async setReview(key, data) { return store.set(`jdtakeoff.review.${key}`, JSON.parse(JSON.stringify(data))); },
    // what OCR read on a sheet (ocrcache.js), in the browser's storage: the newest 300 readings kept
    async ocrGet(key) { return store.get(`jdtakeoff.ocr.${key}`); },
    async ocrSet(key, words) {
      await store.set(`jdtakeoff.ocr.${key}`, words);
      const idx = [key, ...((local.get(OCR_INDEX, []) || []).filter((k) => k !== key))];
      for (const k of idx.slice(OCR_KEEP)) await store.del(`jdtakeoff.ocr.${k}`);
      local.set(OCR_INDEX, idx.slice(0, OCR_KEEP));
      return true;
    },
    async getGlyphs() { return { ...(local.get(GLYPHS, {}) || {}) }; },
    async addGlyphs(entries) { const g = { ...(local.get(GLYPHS, {}) || {}), ...entries }; local.set(GLYPHS, g); return g; },
    async removeGlyphs(keys) { const g = { ...(local.get(GLYPHS, {}) || {}) }; for (const k of keys || []) delete g[k]; local.set(GLYPHS, g); return g; },
    async listFonts() { return []; },
    async fontNames() { return []; },
    readFont: DESKTOP_ONLY('Reading an installed font'),
    // the shop's Takeoff Standards: AlmostCAD's Preferences (the same site keeps them)
    async takeoffStd() { const p = local.get('jdcad.prefs', {}) || {}; return p?.takeoff?.std && typeof p.takeoff.std === 'object' ? p.takeoff.std : {}; },
    aiModels: DESKTOP_ONLY('Ask AI (LM Studio on this PC)'),
    aiAsk: DESKTOP_ONLY('Ask AI (LM Studio on this PC)'),
    async aiConfig() { return { brain: { host: '', port: 1234, model: '', cpuExperts: 0.6 }, worker: { host: '', port: 1234, model: '' }, eval: null }; },
    aiSetServer: DESKTOP_ONLY('The AI server'),
    aiSetEval: DESKTOP_ONLY('Scoring the AI'),
    async aiCancel() { return false; },
    pathForFile() { return null; },
    async sendTakeoff({ name, json, set, wait, newDesign, shopDrawing } = {}) {
      const h = hub();
      if (!h) throw new Error('Sending to AlmostCAD needs the AlmostCAD desktop app or the web suite');
      return h.sendTakeoff({ name, json, set, wait, newDesign, shopDrawing });
    },
    sendJductcam: DESKTOP_ONLY('Sending to AlmostCAM'),
    async appInfo() { return { version: web ? String(globalThis.__ALMOST_WEB_VERSION__ || '') : '', platform: 'browser', host: 'browser' }; },
    async showItemInFolder() { return false; },
    async setTitle(t) { document.title = t ? `${t} - AlmostTakeoff` : 'AlmostTakeoff'; return true; },
    onOpenFile(cb) {
      // the web hub opens a set from Home or Ctrl+K: it calls this page's own opener
      globalThis.__almostOpenFile = typeof cb === 'function' ? cb : null;
      return () => { if (globalThis.__almostOpenFile === cb) globalThis.__almostOpenFile = null; };
    },
    rendererReady() {},
    // recovery copies: one record each in IndexedDB (written every 60 s while a set is reviewed)
    async recoveryWrite({ id, name = '', path = '', data = '' } = {}) {
      if (!/^[\w.-]{1,80}$/.test(String(id))) throw new TypeError('recovery id');
      const ok = await store.set(`jdtakeoff.recovery.${id}`, { id: String(id), name: String(name), path: String(path), time: Date.now(), text: String(data) });
      return ok ? { id, time: Date.now(), size: String(data).length } : null;
    },
    async recoveryList() { return (await store.entries('jdtakeoff.recovery.')).map(([, r]) => ({ id: r.id, name: r.name, path: r.path, time: r.time, size: r.text.length })).sort((a, b) => b.time - a.time); },
    async recoveryRead(id) { return store.get(`jdtakeoff.recovery.${id}`); },
    async recoveryClear(id) { await store.del(`jdtakeoff.recovery.${id}`); return true; },
  };
}

/** The host the page talks to (the desktop bridge when present). */
export function makeHost() {
  const b = globalThis.jdtakeoffHost;
  if (!b || typeof b !== 'object') return browserHost();
  const h = { isDesktop: true };
  for (const [k, v] of Object.entries(b)) h[k] = typeof v === 'function' ? (...a) => v(...a) : v;
  return h;
}
