'use strict';
/**
 * Preload of the AlmostVector tab in the AlmostCAD hub: exposes `window.jdvectorHost`, the same API as JDVector's own preload
 * (see JDVector/src/host.js), on 'jdvector:*' channels so they never mix with AlmostCAD's (handlers: electron/jdvector.cjs +
 * main.cjs). contextIsolation + sandbox are on: this file may only require('electron').
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

function cleanError(err) {
  const raw = String((err && err.message) || err);
  const m = /^Error invoking remote method '[^']*': (?:\w*Error: )?([\s\S]*)$/.exec(raw);
  return new Error(m ? m[1] : raw);
}
async function invoke(channel, ...args) {
  try {
    return await ipcRenderer.invoke(`jdvector:${channel}`, ...args);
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

ipcRenderer.on('jdvector:open-file', (_e, p) => {
  if (openListeners.size === 0) openQueue.push(p);
  else for (const cb of openListeners) safely(cb, p);
});
function answer(id, handler, shape) {
  if (typeof handler !== 'function') {
    ipcRenderer.send('jdvector:reply', { id, error: 'no handler registered' });
    return;
  }
  Promise.resolve()
    .then(() => handler())
    .then((v) => ipcRenderer.send('jdvector:reply', { id, value: shape(v) }))
    .catch((err) => ipcRenderer.send('jdvector:reply', { id, error: String((err && err.message) || err) }));
}
ipcRenderer.on('jdvector:request-dirty-state', (_e, id) => answer(id, dirtyHandler, (v) => ({ dirty: !!(v && v.dirty), name: v && typeof v.name === 'string' ? v.name : '' })));
ipcRenderer.on('jdvector:request-save', (_e, id) => answer(id, saveHandler, (v) => v !== false));
// the hub: write the recovery copies now (another tab shows) or take them away (closed with Don't Save)
ipcRenderer.on('jdvector:recovery', (_e, id, kind) => answer(id, recoveryHandler && (() => recoveryHandler(kind === 'discard' ? 'discard' : 'now')), (v) => !!v));

// the hub's command palette (Ctrl+K): { kind: 'list' } -> the commands, { kind: 'run', id, ws } -> { ok, reason }
// (Help, 0.34.0: help-context = what you are doing, for F1; help-show = light up a command's button)
const PALETTE_KINDS = new Set(['list', 'run', 'help-context', 'help-show']);
let paletteHandler = null;
ipcRenderer.on('jdvector:palette', (_e, id, req) => {
  const h = paletteHandler;
  if (typeof h !== 'function') { ipcRenderer.send('jdvector:reply', { id, error: 'no handler registered' }); return; }
  const r = req && typeof req === 'object' ? { kind: PALETTE_KINDS.has(req.kind) ? req.kind : 'list', id: String(req.id || ''), ws: String(req.ws || ''), ...(req.kind === 'help-show' && req.label ? { label: String(req.label).slice(0, 200) } : {}) } : { kind: 'list' };
  Promise.resolve()
    .then(() => h(r))
    .then((v) => ipcRenderer.send('jdvector:reply', { id, value: v }))
    .catch((err) => ipcRenderer.send('jdvector:reply', { id, error: String((err && err.message) || err) }));
});

// AI control: a call of the MCP tool `almostvector` for the page (routed by main.cjs through electron/vectorcall.cjs). Only the
// main process sends on this channel; the new AlmostVector's host page answers it (the classic page registers no handler).
let automationHandler = null;
ipcRenderer.on('jdvector:automation', (_e, id, req) => {
  const h = automationHandler;
  if (typeof h !== 'function') { ipcRenderer.send('jdvector:reply', { id, error: 'no handler registered' }); return; }
  Promise.resolve()
    .then(() => h(req && typeof req === 'object' ? { method: String(req.method || ''), params: req.params && typeof req.params === 'object' ? req.params : {} } : { method: '', params: {} }))
    .then((v) => ipcRenderer.send('jdvector:reply', { id, value: v }))
    .catch((err) => ipcRenderer.send('jdvector:reply', { id, error: String((err && err.message) || err) }));
});

/** The path on disk of a File from a drop on the window (Electron removed File.path); null when it is not backed by a file on disk. */
function pathForFile(file) {
  try {
    const p = webUtils && typeof webUtils.getPathForFile === 'function' ? webUtils.getPathForFile(file) : '';
    if (!(typeof p === 'string' && p)) return null;
    // the hub is told, so the page may open that file (0.112: file:read takes only files opened, picked or dropped)
    try { ipcRenderer.sendSync('jdvector:dropped', p); } catch { /* the read then says why */ }
    return p;
  } catch {
    return null;
  }
}

contextBridge.exposeInMainWorld('jdvectorHost', {
  importFile: (args) => invoke('file:import', args),
  readFile: (p) => invoke('file:read', p),
  exportFile: (args) => invoke('file:export', args),
  writeFile: (args) => invoke('file:write', args),
  getPrefs: () => invoke('prefs:get'),
  setPrefs: (obj) => invoke('prefs:set', obj),
  getRecent: () => invoke('recent:get'),
  addRecent: (p) => invoke('recent:add', p),
  clearRecent: () => invoke('recent:clear'),
  autosaveWrite: (args) => invoke('autosave:write', args),
  autosaveList: () => invoke('autosave:list'),
  autosaveRead: (name) => invoke('autosave:read', name),
  autosaveClear: (name) => invoke('autosave:clear', name),
  // the new AlmostVector preview's recovery copies (userData\jdvector\recovery, .avec): its host page writes them
  recoveryWrite: (args) => invoke('recovery:write', args),
  recoveryList: () => invoke('recovery:list'),
  recoveryRead: (id) => invoke('recovery:read', id),
  recoveryClear: (id) => invoke('recovery:clear', id),
  // an export an AI app named (electron/vectorcall.cjs grants that one file): the bytes the program made, written there
  writeExport: (args) => invoke('export:write', args),
  onAutomationCall(cb) {
    automationHandler = typeof cb === 'function' ? cb : null;
    return () => { if (automationHandler === cb) automationHandler = null; };
  },
  clipboardWrite: (args) => invoke('clipboard:write', args),
  clipboardRead: () => invoke('clipboard:read'),
  appInfo: () => invoke('app:info'),
  showItemInFolder: (p) => invoke('shell:showItem', p),
  setTitle: (t) => invoke('win:setTitle', t),
  setDirty: (d) => invoke('win:setDirty', d),
  pathForFile,
  onPaletteRequest(cb) {
    paletteHandler = typeof cb === 'function' ? cb : null;
    return () => { if (paletteHandler === cb) paletteHandler = null; };
  },
  // the hub: write the autosave copy now (another tab shows) or take it away (closed with Don't Save)
  onRecoveryRequest(cb) {
    recoveryHandler = typeof cb === 'function' ? cb : null;
    return () => { if (recoveryHandler === cb) recoveryHandler = null; };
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
  rendererReady: () => ipcRenderer.send('jdvector:ready'),
});
