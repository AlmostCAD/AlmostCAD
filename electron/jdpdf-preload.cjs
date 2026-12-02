'use strict';
/**
 * Preload of the JD PDF tab in the JDcad hub: exposes `window.jdpdfHost`, the same API as JD PDF's own preload (see
 * JDPDF/src/host.js), on 'jdpdf:*' channels so they never mix with JDcad's (handlers: electron/jdpdf.cjs + main.cjs).
 * contextIsolation + sandbox are on: this file may only require('electron').
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

function cleanError(err) {
  const raw = String((err && err.message) || err);
  const m = /^Error invoking remote method '[^']*': (?:\w*Error: )?([\s\S]*)$/.exec(raw);
  return new Error(m ? m[1] : raw);
}
async function invoke(channel, ...args) {
  try {
    return await ipcRenderer.invoke(`jdpdf:${channel}`, ...args);
  } catch (err) {
    throw cleanError(err);
  }
}
function safely(fn, ...args) {
  try {
    const r = fn(...args);
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch {
    /* a listener that throws never breaks the bridge */
  }
}

const openListeners = new Set();
const openQueue = [];
let dirtyHandler = null;
let saveHandler = null;
let recoveryHandler = null;

ipcRenderer.on('jdpdf:open-file', (_e, p) => {
  if (openListeners.size === 0) openQueue.push(p);
  else for (const cb of openListeners) safely(cb, p);
});
function answer(id, handler, shape) {
  if (typeof handler !== 'function') {
    ipcRenderer.send('jdpdf:reply', { id, error: 'no handler registered' });
    return;
  }
  Promise.resolve()
    .then(() => handler())
    .then((v) => ipcRenderer.send('jdpdf:reply', { id, value: shape(v) }))
    .catch((err) => ipcRenderer.send('jdpdf:reply', { id, error: String((err && err.message) || err) }));
}
ipcRenderer.on('jdpdf:request-dirty-state', (_e, id) => answer(id, dirtyHandler, (v) => ({ dirty: !!(v && v.dirty), name: v && typeof v.name === 'string' ? v.name : '' })));
ipcRenderer.on('jdpdf:request-save', (_e, id) => answer(id, saveHandler, (v) => v !== false));
// the hub: write the recovery copies now (another tab shows) or take them away (closed with Don't Save)
ipcRenderer.on('jdpdf:recovery', (_e, id, kind) => answer(id, recoveryHandler && (() => recoveryHandler(kind === 'discard' ? 'discard' : 'now')), (v) => !!v));

// the hub's command palette (Ctrl+K): { kind: 'list' } -> the commands, { kind: 'run', id, ws } -> { ok, reason }
// (Help, 0.34.0: help-context = what you are doing, for F1; help-show = light up a command's button)
const PALETTE_KINDS = new Set(['list', 'run', 'help-context', 'help-show']);
let paletteHandler = null;
ipcRenderer.on('jdpdf:palette', (_e, id, req) => {
  const h = paletteHandler;
  if (typeof h !== 'function') { ipcRenderer.send('jdpdf:reply', { id, error: 'no handler registered' }); return; }
  const r = req && typeof req === 'object' ? { kind: PALETTE_KINDS.has(req.kind) ? req.kind : 'list', id: String(req.id || ''), ws: String(req.ws || ''), ...(req.kind === 'help-show' && req.label ? { label: String(req.label).slice(0, 200) } : {}) } : { kind: 'list' };
  Promise.resolve()
    .then(() => h(r))
    .then((v) => ipcRenderer.send('jdpdf:reply', { id, value: v }))
    .catch((err) => ipcRenderer.send('jdpdf:reply', { id, error: String((err && err.message) || err) }));
});

// AI control (0.89.0): a call for the page (the MCP tool `almostpdf`, routed by main.cjs through electron/pdfcall.cjs). Only
// the main process sends on this channel.
let automationHandler = null;
ipcRenderer.on('jdpdf:automation', (_e, id, req) => {
  const h = automationHandler;
  if (typeof h !== 'function') { ipcRenderer.send('jdpdf:reply', { id, error: 'no handler registered' }); return; }
  Promise.resolve()
    .then(() => h(req && typeof req === 'object' ? { method: String(req.method || ''), params: req.params && typeof req.params === 'object' ? req.params : {} } : { method: '', params: {} }))
    .then((v) => ipcRenderer.send('jdpdf:reply', { id, value: v }))
    .catch((err) => ipcRenderer.send('jdpdf:reply', { id, error: String((err && err.message) || err) }));
});

contextBridge.exposeInMainWorld('jdpdfHost', {
  importFile: (args) => invoke('file:import', args),
  // your own templates (0.35.0, electron/templates.cjs): Documents\\AlmostCAD\\Templates\\<kind>
  templatesList: (kind) => invoke('templates:list', String(kind || '')),
  templatesRead: (kind, file) => invoke('templates:read', String(kind || ''), String(file || '')),
  templatesSave: (t, opts) => invoke('templates:save', t, opts && typeof opts === 'object' ? { overwrite: !!opts.overwrite, file: opts.file ? String(opts.file) : null } : {}),
  templatesDelete: (kind, file) => invoke('templates:delete', String(kind || ''), String(file || '')),
  templatesImport: (kind) => invoke('templates:import', String(kind || '')),
  templatesExport: (kind, file) => invoke('templates:export', String(kind || ''), String(file || '')),
  templatesFolder: (kind) => invoke('templates:folder', String(kind || '')),
  readFile: (p) => invoke('file:read', p),
  // a dropped file's path (Electron 32+: webUtils): only a real File the person dropped has one, and the hub is told so it
  // may open that file (0.112: file:read takes only files opened, picked or dropped)
  pathForFile: (file) => {
    let p = null;
    try { p = (webUtils && webUtils.getPathForFile(file)) || null; } catch { p = null; }
    if (p) { try { ipcRenderer.sendSync('jdpdf:dropped', p); } catch { /* the read then says why */ } }
    return p;
  },
  exportFile: (args) => invoke('file:export', args),
  writeFile: (args) => invoke('file:write', args),
  getPrefs: () => invoke('prefs:get'),
  setPrefs: (obj) => invoke('prefs:set', obj),
  getRecent: () => invoke('recent:get'),
  addRecent: (p) => invoke('recent:add', p),
  clearRecent: () => invoke('recent:clear'),
  appInfo: () => invoke('app:info'),
  showItemInFolder: (p) => invoke('shell:showItem', p),
  pickFolder: (args) => invoke('file:pickFolder', args),
  listPdfs: (dir) => invoke('file:listPdfs', dir),
  openUrl: (url) => invoke('shell:openUrl', url),
  setTitle: (t) => invoke('win:setTitle', t),
  setDirty: (d) => invoke('win:setDirty', d),
  // recovery copies of unsaved work (%APPDATA%\JD PDF\recovery)
  // installed fonts for Edit PDF's text tools (electron/jdpdf.cjs): the list of font files, the bytes of one listed file
  listPdfsDeep: (dir) => invoke('file:listPdfsDeep', dir), // AlmostPDF 0.7.0 Batch Process
  openTempCopy: (args) => invoke('file:openTemp', args), // AlmostPDF 0.7.0: an attachment opened as a temporary copy
  fonts: { list: (opts) => invoke('fonts:list', opts && typeof opts === 'object' ? { refresh: !!opts.refresh } : {}), read: (p) => invoke('fonts:read', String(p || '')) },
  recoveryWrite: (args) => invoke('recovery:write', args),
  recoveryList: () => invoke('recovery:list'),
  recoveryRead: (id) => invoke('recovery:read', id),
  recoveryClear: (id) => invoke('recovery:clear', id),
  onPaletteRequest(cb) {
    paletteHandler = typeof cb === 'function' ? cb : null;
    return () => { if (paletteHandler === cb) paletteHandler = null; };
  },
  onRecoveryRequest(cb) {
    recoveryHandler = typeof cb === 'function' ? cb : null;
    return () => { if (recoveryHandler === cb) recoveryHandler = null; };
  },
  // AI control (0.89.0): the calls
  onAutomationCall(cb) {
    automationHandler = typeof cb === 'function' ? cb : null;
    return () => { if (automationHandler === cb) automationHandler = null; };
  },
  onOpenFile(cb) {
    if (typeof cb !== 'function') throw new TypeError('onOpenFile: callback required');
    openListeners.add(cb);
    while (openQueue.length) safely(cb, openQueue.shift());
    return () => openListeners.delete(cb);
  },
  onRequestDirtyState(cb) {
    dirtyHandler = typeof cb === 'function' ? cb : null;
    return () => { if (dirtyHandler === cb) dirtyHandler = null; };
  },
  onRequestSave(cb) {
    saveHandler = typeof cb === 'function' ? cb : null;
    return () => { if (saveHandler === cb) saveHandler = null; };
  },
  rendererReady: () => ipcRenderer.send('jdpdf:ready'),
});
