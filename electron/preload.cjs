'use strict';
/**
 * JDCAD preload: exposes `window.jdcadHost` to the page (contextIsolation + sandbox are on, so this file may only
 * require('electron')). The renderer should not use it directly: import { host } from 'src/io/host.js', which falls
 * back to browser behaviour when this bridge is absent.
 *
 * Promise API, one IPC channel each (handlers live in electron/main.cjs):
 *   openFile(opts) openPath(p) saveFile({path,text}) saveFileAs({defaultName,text,filters}) exportFile({defaultName,data,filters})
 *   importFile({filters,binary}) pickFolder({title,defaultPath}) -> path | null   fileExists(absPath) -> bool
 *   getRecent() addRecent(p) clearRecent() getPrefs() setPrefs(obj)
 *   autosaveWrite({id,text}) autosaveList() autosaveClear(id) appInfo() showItemInFolder(p) openExternal(url)
 *   setTitle(t) setDirty(b) printPdf({html,landscape,pageSize,defaultName})
 *   writeFile({path,data,overwrite}) printPdfTo({...printPdf args, path, overwrite})      (AI control: no dialog)
 *   automationStatus() automationSetEnabled(on) automationInstallClaude() automationSetTools({tools, short})
 *   updateStatus() updateCheck()   JDcad's updates (electron/updates.cjs: {status, version, percent, installed, ...})
 *   cadDownloads({match}) watchCadDownloads() unwatchCadDownloads() readCadFile(path)   (Insert McMaster-Carr Part)
 *   readPdfFile(path) -> {path, name, bytes}   a .pdf by its path (the TAKEOFF workspace's sheet)
 *   readModelFile(path) -> {path, name, bytes}   an .ifc or .rvt by its path (TAKEOFF's Models, 0.94.0)
 *   shopTableRead(name) shopTableWrite({name,text})   the shop's own tables in the settings folder (hanger-tables.json)
 *   myAppearancesList() myAppearanceSave({record}) myAppearanceDelete({file})   My Appearances (electron/myappearances.cjs)
 * Uint8Array / ArrayBuffer data crosses the context bridge and IPC by structured clone (exportFile data, importFile bytes).
 *
 * Callbacks (each returns an unsubscribe function):
 *   onOpenFile(cb)          cb(path): a file the OS handed over (double-click, second launch); queued until a listener exists
 *   onRequestDirtyState(cb) cb() -> {dirty, name} (or a promise of it): main asks when the window is closing
 *   onRequestSave(cb)       cb() -> promise: resolve when saved (resolve false = user cancelled the Save As), reject on failure
 *   onPaletteRequest(cb)    cb({kind: 'list'}) -> [commands] | cb({kind: 'run', id, ws}) -> {ok, reason}: the hub's Ctrl+K palette
 *   onRecoveryRequest(cb)   cb('now' | 'discard'): write the recovery copy now (another tab shows) / take it away (closed
 *                           with Don't Save)
 *   onAutomationCall(cb)    cb({method, params}) -> promise of {ok, result} | {ok: false, error}: a tool call from the MCP bridge
 *   onOpenTakeoff(cb)       cb(path, opts?) -> promise of what was opened: a takeoff JD Takeoff sent (TAKEOFF opens it); opts: { wait, newDesign, shopDrawing }
 *   onCadDownload(cb)       cb({path, name, size, mtime}): a STEP / zip finished downloading (while the folder is watched)
 * rendererReady()           tell main the page is up; it then delivers queued open-file events and may ask the above
 * bootProgress(text, f)     start-up progress (0..1) for the hub's loading screen
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

/** Electron wraps main-process errors as "Error invoking remote method 'x': Error: msg"; give the page just "msg". */
function cleanError(err) {
  const raw = String((err && err.message) || err);
  const m = /^Error invoking remote method '[^']*': (?:\w*Error: )?([\s\S]*)$/.exec(raw);
  return new Error(m ? m[1] : raw);
}

async function invoke(channel, ...args) {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (err) {
    throw cleanError(err);
  }
}

const openListeners = new Set();
const cadListeners = new Set();
const openQueue = []; // 'open-file' events that arrived before the page registered a listener
let dirtyHandler = null;
let saveHandler = null;
let recoveryHandler = null;
let automationHandler = null;
let takeoffHandler = null;

/** Calls a page callback so that a throwing or rejecting listener can never break the bridge. */
function safely(fn, ...args) {
  try {
    const r = fn(...args);
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch {
    /* ignore */
  }
}

ipcRenderer.on('cad:download', (_e, f) => {
  for (const cb of cadListeners) safely(cb, f);
});

ipcRenderer.on('open-file', (_e, p) => {
  if (openListeners.size === 0) openQueue.push(p);
  else for (const cb of openListeners) safely(cb, p);
});

/** Main asked something: run the page's handler and send the result back as 'host:reply'. */
function answer(id, handler, shape) {
  if (typeof handler !== 'function') {
    ipcRenderer.send('host:reply', { id, error: 'no handler registered' });
    return;
  }
  Promise.resolve()
    .then(() => handler())
    .then((v) => ipcRenderer.send('host:reply', { id, value: shape(v) }))
    .catch((err) => ipcRenderer.send('host:reply', { id, error: String((err && err.message) || err) }));
}

ipcRenderer.on('host:request-dirty-state', (_e, id) =>
  answer(id, dirtyHandler, (v) => ({ dirty: !!(v && v.dirty), name: v && typeof v.name === 'string' ? v.name : '', names: v && Array.isArray(v.names) ? v.names.filter((n) => typeof n === 'string').slice(0, 50) : [] })));
ipcRenderer.on('host:request-save', (_e, id) => answer(id, saveHandler, (v) => v !== false));
// the hub asks for a recovery copy now (another tab is shown: 'now') or for it to go (closed with Don't Save: 'discard')
ipcRenderer.on('host:recovery', (_e, id, kind) => answer(id, recoveryHandler && (() => recoveryHandler(kind === 'discard' ? 'discard' : 'now')), (v) => !!v));
// the hub's command palette (Ctrl+K): { kind: 'list' } -> the commands, { kind: 'run', id, ws } -> { ok, reason }
// (Help, 0.34.0: help-context = what you are doing, for F1; help-show = light up a command's button)
const PALETTE_KINDS = new Set(['list', 'run', 'help-context', 'help-show']);
let paletteHandler = null;
ipcRenderer.on('host:palette', (_e, id, req) => {
  const h = paletteHandler;
  if (typeof h !== 'function') { ipcRenderer.send('host:reply', { id, error: 'no handler registered' }); return; }
  const r = req && typeof req === 'object' ? { kind: PALETTE_KINDS.has(req.kind) ? req.kind : 'list', id: String(req.id || ''), ws: String(req.ws || '') } : { kind: 'list' };
  Promise.resolve()
    .then(() => h(r))
    .then((v) => ipcRenderer.send('host:reply', { id, value: v }))
    .catch((err) => ipcRenderer.send('host:reply', { id, error: String((err && err.message) || err) }));
});
ipcRenderer.on('host:open-takeoff', (_e, id, p) => {
  const h = takeoffHandler;
  if (typeof h !== 'function') {
    ipcRenderer.send('host:reply', { id, error: 'AlmostCAD is still starting' });
    return;
  }
  Promise.resolve()
    // (a plain path, or { file, opts } when the send carries the step bar's options: wait, newDesign, shopDrawing)
    .then(() => (p && typeof p === 'object' ? h(String(p.file || ''), p.opts && typeof p.opts === 'object' ? p.opts : {}) : h(String(p || ''))))
    .then((v) => ipcRenderer.send('host:reply', { id, value: v && typeof v === 'object' ? v : {} }))
    .catch((err) => ipcRenderer.send('host:reply', { id, error: String((err && err.message) || err) }));
});
ipcRenderer.on('automation:call', (_e, id, payload) => {
  const h = automationHandler;
  if (typeof h !== 'function') {
    ipcRenderer.send('host:reply', { id, value: { ok: false, error: 'AlmostCAD is still starting' } });
    return;
  }
  Promise.resolve()
    .then(() => h(payload && typeof payload === 'object' ? payload : {}))
    .then((v) => ipcRenderer.send('host:reply', { id, value: v }))
    .catch((err) => ipcRenderer.send('host:reply', { id, error: String((err && err.message) || err) }));
});

contextBridge.exposeInMainWorld('jdcadHost', {
  // files
  openFile: (opts) => invoke('file:open', opts),
  openPath: (p) => invoke('file:openPath', p),
  // (0.112.0) a design file dropped on the window: its path on disk (Electron no longer gives File.path), or null
  pathForFile: (file) => { try { const p = webUtils && typeof webUtils.getPathForFile === 'function' ? webUtils.getPathForFile(file) : ''; return typeof p === 'string' && p ? p : null; } catch { return null; } },
  saveFile: (args) => invoke('file:save', args),
  saveFileAs: (args) => invoke('file:saveAs', args),
  exportFile: (args) => invoke('file:export', args),
  importFile: (args) => invoke('file:import', args),
  pickFolder: (args) => invoke('file:pickFolder', args),
  fileExists: (p) => invoke('file:exists', p),
  // recent files, preferences, autosave
  getRecent: () => invoke('recent:get'),
  addRecent: (p) => invoke('recent:add', p),
  clearRecent: () => invoke('recent:clear'),
  removeRecent: (p) => invoke('recent:remove', p),
  getPrefs: () => invoke('prefs:get'),
  setPrefs: (obj) => invoke('prefs:set', obj),
  autosaveWrite: (args) => invoke('autosave:write', args),
  autosaveList: () => invoke('autosave:list'),
  autosaveClear: (id) => invoke('autosave:clear', id),
  // --- 0.113.0 c114v --- version history (electron/versions.cjs)
  versionsList: (args) => invoke('versions:list', args),
  versionsKeep: (args) => invoke('versions:keep', args),
  versionsWrite: (args) => invoke('versions:write', args),
  versionsRead: (args) => invoke('versions:read', args),
  correctionsLog: (args) => invoke('corrections:log', args),
  correctionsRead: (key) => invoke('corrections:read', key),
  // the shop's own tables (userData\hanger-tables.json)
  shopTableRead: (name) => invoke('shopTable:read', name),
  shopTableWrite: (args) => invoke('shopTable:write', args),
  // My Appearances (Documents\JDcad\My Appearances)
  myAppearancesList: () => invoke('appearances:list'),
  myAppearanceSave: (args) => invoke('appearances:save', args),
  myAppearanceDelete: (args) => invoke('appearances:delete', args),
  // My Environments (Documents\JDcad\My Environments): RENDER's attached panoramas
  myEnvironmentsList: () => invoke('environments:list'),
  myEnvironmentAdd: (args) => invoke('environments:add', args),
  myEnvironmentRead: (args) => invoke('environments:read', args),
  myEnvironmentDelete: (args) => invoke('environments:delete', args),
  readEnvironmentFile: (p) => invoke('environments:readPicked', p),
  // (0.113.0) the sketch's Text: the installed fonts and one listed font's file
  sketchFonts: () => invoke('sketch:fonts:list'),
  sketchFontRead: (p) => invoke('sketch:fonts:read', p),
  // --- 0.113.0 c115r --- a decal's picture by its path (the AI tool)
  readImageFile: (p) => invoke('images:readPicked', p),
  // app, shell, window
  appInfo: () => invoke('app:info'),
  showItemInFolder: (p) => invoke('shell:showItem', p),
  openExternal: (url) => invoke('shell:openExternal', url),
  setTitle: (title) => invoke('win:setTitle', title),
  setDirty: (dirty) => invoke('win:setDirty', dirty),
  printPdf: (args) => invoke('print:pdf', args),
  // AI control (MCP bridge)
  writeFile: (args) => invoke('file:write', args),
  printPdfTo: (args) => invoke('print:pdfTo', args),
  // updates (Preferences > Updates)
  updateStatus: () => invoke('update:status'),
  updateCheck: (o) => invoke('update:check', o && typeof o === 'object' ? { channel: o.channel } : undefined),
  automationStatus: () => invoke('automation:status'),
  automationSetEnabled: (on) => invoke('automation:setEnabled', !!on),
  automationInstallClaude: () => invoke('automation:installClaude'),
  automationSetTools: (o) => invoke('automation:setTools', o && typeof o === 'object' ? { tools: Array.isArray(o.tools) ? o.tools.map(String) : null, short: !!o.short } : {}),
  onAutomationCall(cb) {
    automationHandler = typeof cb === 'function' ? cb : null;
    return () => { if (automationHandler === cb) automationHandler = null; };
  },
  // a takeoff JD Takeoff sends (the hub's JD Takeoff tab): TAKEOFF opens it
  onOpenTakeoff(cb) {
    takeoffHandler = typeof cb === 'function' ? cb : null;
    return () => { if (takeoffHandler === cb) takeoffHandler = null; };
  },
  // the Downloads folder (Insert McMaster-Carr Part)
  cadDownloads: (args) => invoke('cad:downloads', args),
  watchCadDownloads: () => invoke('cad:watch'),
  unwatchCadDownloads: () => invoke('cad:unwatch'),
  readCadFile: (p) => invoke('cad:read', p),
  // the TAKEOFF workspace's sheet, by its path (the AI control's takeoff tool)
  readPdfFile: (p) => invoke('pdf:read', p),
  // (0.94.0) another trade's model (.ifc, .rvt) by its path: TAKEOFF's Models
  readModelFile: (p) => invoke('model:read', p),
  onCadDownload(cb) {
    if (typeof cb !== 'function') throw new TypeError('onCadDownload: callback required');
    cadListeners.add(cb);
    return () => { cadListeners.delete(cb); };
  },
  // JDuctCAM (the shop's cutting program) on this PC
  jductcamRequest: (args) => invoke('jductcam:request', args),
  jductcamFind: () => invoke('jductcam:find'),
  jductcamLaunch: (args) => invoke('jductcam:launch', { port: args && typeof args === 'object' ? args.port : undefined }),
  // a job of fittings (TAKEOFF's Send to JDuctCAM): imported, saved under a free name, opened in its tab
  jductcamSendJob: (args) => invoke('jductcam:sendJob', args),
  // Help (0.34.0): the hub's Help beside the work ({ mode: 'panel' | 'center', topic, list })
  openHelp: (opts) => invoke('help:open', opts && typeof opts === 'object' ? { mode: String(opts.mode || ''), topic: String(opts.topic || ''), list: String(opts.list || '') } : {}),
  // your own templates (0.35.0, electron/templates.cjs): Documents\\AlmostCAD\\Templates\\<kind>
  templatesList: (kind) => invoke('templates:list', String(kind || '')),
  templatesRead: (kind, file) => invoke('templates:read', String(kind || ''), String(file || '')),
  templatesSave: (t, opts) => invoke('templates:save', t, opts && typeof opts === 'object' ? { overwrite: !!opts.overwrite, file: opts.file ? String(opts.file) : null } : {}),
  templatesDelete: (kind, file) => invoke('templates:delete', String(kind || ''), String(file || '')),
  templatesImport: (kind) => invoke('templates:import', String(kind || '')),
  templatesExport: (kind, file) => invoke('templates:export', String(kind || ''), String(file || '')),
  templatesFolder: (kind) => invoke('templates:folder', String(kind || '')),
  // Local AI (0.36.0): the suite's models (Preferences > Local AI)
  aiConfig: () => invoke('ai:config'),
  aiSetConfig: (cfg) => invoke('ai:setConfig', cfg),
  aiSetJob: (job, patch) => invoke('ai:setJob', String(job), patch),
  aiSetEval: (ev) => invoke('ai:setEval', ev),
  aiTest: (job) => invoke('ai:test', String(job)),
  aiRecommend: () => invoke('ai:recommend'),
  aiSetup: (opts) => invoke('ai:setup', opts),
  aiSetupCancel: () => invoke('ai:setupCancel'),
  aiChat: (req) => invoke('ai:chat', req),
  aiChatCancel: () => invoke('ai:chatCancel'),
  // 0.100: the brain's words as they are written ({ text, thinking }); returns the way to stop listening
  onAiChatChunk: (fn) => { const h = (_e, m) => fn(m); ipcRenderer.on('ai:chat-chunk', h); return () => ipcRenderer.removeListener('ai:chat-chunk', h); },
  onAiProgress: (fn) => { const h = (_e, m) => fn(m); ipcRenderer.on('ai:progress', h); return () => ipcRenderer.removeListener('ai:progress', h); },
  // --- 0.113.0 c115a --- scripts and add-ins: <user data>\\Scripts and AddIns (electron/scripts.cjs)
  scriptsList: () => invoke('scripts:list'),
  scriptsRead: (o) => invoke('scripts:read', o && typeof o === 'object' ? { name: String(o.name ?? ''), file: String(o.file ?? '') } : {}),
  scriptsWrite: (o) => invoke('scripts:write', o && typeof o === 'object' ? { name: String(o.name ?? ''), file: String(o.file ?? ''), text: String(o.text ?? '') } : {}),
  scriptsCreate: (o) => invoke('scripts:create', o && typeof o === 'object' ? { name: String(o.name ?? ''), files: o.files && typeof o.files === 'object' ? o.files : {} } : {}),
  scriptsRemove: (o) => invoke('scripts:remove', { name: String(o?.name ?? '') }),
  scriptsEdit: (o) => invoke('scripts:edit', { name: String(o?.name ?? ''), file: String(o?.file ?? '') }),
  scriptsFolder: (o) => invoke('scripts:folder', { name: o?.name ? String(o.name) : '' }),
  scriptsSeed: (o) => invoke('scripts:seed', { samples: Array.isArray(o?.samples) ? o.samples : [] }),
  scriptsFetch: (o) => invoke('scripts:fetch', o && typeof o === 'object' ? o : {}),
  // main -> page
  onOpenFile(cb) {
    if (typeof cb !== 'function') throw new TypeError('onOpenFile: callback required');
    openListeners.add(cb);
    while (openQueue.length) safely(cb, openQueue.shift());
    return () => { openListeners.delete(cb); };
  },
  onRequestDirtyState(cb) {
    dirtyHandler = typeof cb === 'function' ? cb : null;
    return () => { if (dirtyHandler === cb) dirtyHandler = null; };
  },
  onPaletteRequest(cb) {
    paletteHandler = typeof cb === 'function' ? cb : null;
    return () => { if (paletteHandler === cb) paletteHandler = null; };
  },
  onRecoveryRequest(cb) {
    recoveryHandler = typeof cb === 'function' ? cb : null;
    return () => { if (recoveryHandler === cb) recoveryHandler = null; };
  },
  onRequestSave(cb) {
    saveHandler = typeof cb === 'function' ? cb : null;
    return () => { if (saveHandler === cb) saveHandler = null; };
  },
  rendererReady() {
    ipcRenderer.send('renderer:ready');
  },
  // the hub's loading screen: how far JDcad's start-up is (text + 0..1)
  bootProgress(text, fraction) {
    ipcRenderer.send('cad:boot', { text: String(text ?? '').slice(0, 200), fraction: Number(fraction) || 0 });
  },
});
