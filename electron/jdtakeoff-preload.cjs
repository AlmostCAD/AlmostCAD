'use strict';
/**
 * Preload of the JD Takeoff tab in the JDcad hub: exposes `window.jdtakeoffHost` on 'jdtakeoff:*' channels, so they
 * never mix with JDcad's or JD PDF's (handlers: electron/jdtakeoff.cjs + main.cjs). The page (src/jdtakeoff/ui/host.js)
 * falls back to browser behaviour when this bridge is absent.
 * contextIsolation + sandbox are on: this file may only require('electron').
 *
 *   openSet() -> {path, name, size, mtime, bytes} | null      the Open Drawing Set dialog (a .pdf)
 *   readSet(path, { via }?) -> the same, by its path (a recent set, one Home hands over); a .dwg comes converted to DXF
 *                    by the ODA File Converter or LibreDWG, or (0.61.0) as itself for the page's own DWG reader, with
 *                    converted: { from: 'dwg', by: 'oda' | 'builtin' | 'libredwg', warnings }; via 'libredwg': LibreDWG's DXF
 *   dwgConverters() -> { oda, libre } (paths or null)   dwgGetOda() -> { started, file } | { page, why }
 *   exportFile({defaultName, data, filters, setPath}) -> path | null   a Save dialog (in the set's folder), then the file
 *   writeFile({path, data, overwrite}) -> {path, size}
 *   getRecent() addRecent(path, {sheets}) clearRecent()       recent drawing sets (Home shows them too)
 *   getPrefs() setPrefs(obj)                                  JD Takeoff's own settings
 *   reviewKey(path, size, mtime) getReview(key, setPath?) setReview(key, data)   what was accepted and edited, per set
 *   readReviewBeside(setPath) -> text | null   the new AlmostTakeoff's "<set file>.review.json" (it writes it with writeFile)
 *   ocrAvailable() -> { ok }   ocrRun([{ key, psm, bytes }]) -> [{ key, tsv }]   the new AlmostTakeoff's OCR, Tesseract run by the hub
 *   getGlyphs() addGlyphs({key: char}) removeGlyphs([key])    the glyph library
 *   ocrGet(key) -> words | null, ocrSet(key, words)          what OCR read on a sheet (a set read again skips it)
 *   listFonts() fontNames() readFont(path)                    installed fonts (the glyph library learns from them)
 *   takeoffStd() -> JDcad's own takeoff standards (Preferences > Takeoff Standards), or {}
 *   aiModels() aiAsk({id, model, messages, schema, maxTokens, onChunk?}) aiCancel(id)   the local AI helper (LM Studio on this PC);
 *                    with onChunk({text, thinking}) the words come as written, and the result says how it ended (ended: done | idle | stopped | cut)
 *   pathForFile(file) -> the path of a file dropped on the page (or null)
 *   sendTakeoff({setPath, name, json, sheetPdf?, wait?, newDesign?, shopDrawing?}) -> {file, sheet?, ok, ...}   JDcad opens it in TAKEOFF (the step bar's
 *                                                        options: wait for AlmostCAD's question, a design of its own, then the auto shop drawing; sheetPdf: a
 *                                                        DXF's plotted sheet {name, bytes}, written beside the takeoff)
 *   sendJductcam({name, doc, setPath}) -> {ok, name, ...} | {ok: false, error, file}
 *   appInfo() showItemInFolder(path) setTitle(text)
 *   recoveryWrite({id, name, path, data}) recoveryList() recoveryRead(id) recoveryClear(id)   the crash recovery copy
 *   onAutomationCall(cb)  cb({method, params}) -> promise of {ok, result}: an AI control call for AlmostTakeoff (main.cjs routes
 *                    the MCP tool `almosttakeoff` here; the page answers from ui/automation.js)
 *   onRecoveryRequest(cb)  cb('now' | 'discard'): the hub asks for the copy now / for it to go
 *   onOpenFile(cb)  cb(path): a set handed over (Home's recent rows); queued until a listener exists
 *   rendererReady() the page is up: queued sets are delivered
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

function cleanError(err) {
  const raw = String((err && err.message) || err);
  const m = /^Error invoking remote method '[^']*': (?:\w*Error: )?([\s\S]*)$/.exec(raw);
  return new Error(m ? m[1] : raw);
}
async function invoke(channel, ...args) {
  try {
    return await ipcRenderer.invoke(`jdtakeoff:${channel}`, ...args);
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

let recoveryHandler = null;
// the hub: write the recovery copy now (another tab shows) or take it away (the tab or the window closed cleanly)
ipcRenderer.on('jdtakeoff:recovery', (_e, id, kind) => {
  const h = recoveryHandler;
  if (typeof h !== 'function') { ipcRenderer.send('jdtakeoff:reply', { id, error: 'no handler registered' }); return; }
  Promise.resolve()
    .then(() => h(kind === 'discard' ? 'discard' : 'now'))
    .then((v) => ipcRenderer.send('jdtakeoff:reply', { id, value: !!v }))
    .catch((err) => ipcRenderer.send('jdtakeoff:reply', { id, error: String((err && err.message) || err) }));
});

// the hub's command palette (Ctrl+K): { kind: 'list' } -> the commands, { kind: 'run', id, ws } -> { ok, reason }
// (Help, 0.34.0: help-context = what you are doing, for F1; help-show = light up a command's button)
const PALETTE_KINDS = new Set(['list', 'run', 'help-context', 'help-show']);
let paletteHandler = null;
ipcRenderer.on('jdtakeoff:palette', (_e, id, req) => {
  const h = paletteHandler;
  if (typeof h !== 'function') { ipcRenderer.send('jdtakeoff:reply', { id, error: 'no handler registered' }); return; }
  const r = req && typeof req === 'object' ? { kind: PALETTE_KINDS.has(req.kind) ? req.kind : 'list', id: String(req.id || ''), ws: String(req.ws || ''), ...(req.kind === 'help-show' && req.label ? { label: String(req.label).slice(0, 200) } : {}) } : { kind: 'list' };
  Promise.resolve()
    .then(() => h(r))
    .then((v) => ipcRenderer.send('jdtakeoff:reply', { id, value: v }))
    .catch((err) => ipcRenderer.send('jdtakeoff:reply', { id, error: String((err && err.message) || err) }));
});

// AI control (0.87.0): a call for the page (the MCP tool `almosttakeoff`, routed by main.cjs), and, on a channel of its own, the
// question whether an AI may read a set. Only the main process sends on these channels.
const aiChunkHandlers = new Map(); // question id -> the page's onChunk
ipcRenderer.on('jdtakeoff:ai-chunk', (_e, c) => {
  const f = c && aiChunkHandlers.get(c.id);
  if (typeof f === 'function') { try { f({ text: String(c.text || ''), thinking: !!c.thinking }); } catch { /* a listener that throws never breaks the bridge */ } }
});
let automationHandler = null;
ipcRenderer.on('jdtakeoff:automation', (_e, id, req) => {
  const h = automationHandler;
  if (typeof h !== 'function') { ipcRenderer.send('jdtakeoff:reply', { id, error: 'no handler registered' }); return; }
  Promise.resolve()
    .then(() => h(req && typeof req === 'object' ? { method: String(req.method || ''), params: req.params && typeof req.params === 'object' ? req.params : {} } : { method: '', params: {} }))
    .then((v) => ipcRenderer.send('jdtakeoff:reply', { id, value: v }))
    .catch((err) => ipcRenderer.send('jdtakeoff:reply', { id, error: String((err && err.message) || err) }));
});
const openListeners = new Set();
const openQueue = [];
ipcRenderer.on('jdtakeoff:open-file', (_e, p) => {
  if (openListeners.size === 0) openQueue.push(p);
  else for (const cb of openListeners) safely(cb, p);
});

contextBridge.exposeInMainWorld('jdtakeoffHost', {
  // your own templates (0.35.0, electron/templates.cjs): Documents\\AlmostCAD\\Templates\\<kind>
  templatesList: (kind) => invoke('templates:list', String(kind || '')),
  templatesRead: (kind, file) => invoke('templates:read', String(kind || ''), String(file || '')),
  templatesSave: (t, opts) => invoke('templates:save', t, opts && typeof opts === 'object' ? { overwrite: !!opts.overwrite, file: opts.file ? String(opts.file) : null } : {}),
  templatesDelete: (kind, file) => invoke('templates:delete', String(kind || ''), String(file || '')),
  templatesImport: (kind) => invoke('templates:import', String(kind || '')),
  templatesExport: (kind, file) => invoke('templates:export', String(kind || ''), String(file || '')),
  templatesFolder: (kind) => invoke('templates:folder', String(kind || '')),
  // Local AI (0.36.0): the suite's settings (ai.json) - the picture reader's server, the last score
  aiConfig: () => invoke('ai:config'),
  aiSetServer: (o) => invoke('ai:setServer', o),
  aiSetEval: (ev) => invoke('ai:setEval', ev),
  openSet: () => invoke('file:openSet'),
  readSet: (p, o) => invoke('file:readSet', p, o && o.via ? { via: String(o.via) } : undefined),
  // (#89) DWG drawings: the converters on this PC ({ oda, libre } paths or null); getting the ODA File Converter
  dwgConverters: () => invoke('dwg:converters'),
  dwgGetOda: () => invoke('dwg:getOda'),
  exportFile: (args) => invoke('file:export', args),
  writeFile: (args) => invoke('file:write', args),
  getRecent: () => invoke('recent:get'),
  addRecent: (p, extra) => invoke('recent:add', p, extra),
  clearRecent: () => invoke('recent:clear'),
  getPrefs: () => invoke('prefs:get'),
  setPrefs: (obj) => invoke('prefs:set', obj),
  reviewKey: (p, size, mtime) => invoke('review:key', p, size, mtime),
  getReview: (key, setPath) => invoke('review:get', String(key || ''), setPath ? String(setPath) : undefined),
  setReview: (key, data) => invoke('review:set', key, data),
  readReviewBeside: (setPath) => invoke('review:beside', String(setPath || '')),
  ocrAvailable: () => invoke('ocr:available'),
  ocrRun: (pictures) => invoke('ocr:run', Array.isArray(pictures) ? pictures.map((p) => ({ key: String((p && p.key) || ''), psm: String((p && p.psm) || ''), bytes: p && p.bytes })) : []),
  // what OCR read on a sheet (userData/jdtakeoff/ocr): the set read again skips it
  ocrGet: (key, set) => invoke('ocr:get', String(key || ''), set ? String(set) : undefined),
  ocrSet: (key, words, set) => invoke('ocr:set', String(key || ''), words, set ? String(set) : undefined),
  getGlyphs: () => invoke('glyphs:get'),
  addGlyphs: (entries) => invoke('glyphs:add', entries),
  removeGlyphs: (keys) => invoke('glyphs:remove', keys),
  listFonts: () => invoke('fonts:list'),
  fontNames: () => invoke('fonts:names'),
  readFont: (p) => invoke('fonts:read', p),
  takeoffStd: () => invoke('takeoff:std'),
  aiModels: () => invoke('ai:models'),
  // onChunk({ text, thinking }) in the arguments: the answer's words as the model writes them (a function stays here; the main process
  // streams from LM Studio and sends each piece on 'jdtakeoff:ai-chunk'); the result is still the whole answer
  aiAsk: (args) => {
    const { onChunk, ...rest } = args && typeof args === 'object' ? args : {};
    const id = typeof rest.id === 'string' ? rest.id : null;
    if (typeof onChunk === 'function' && id) { aiChunkHandlers.set(id, onChunk); rest.stream = true; }
    return invoke('ai:ask', rest).finally(() => { if (id) aiChunkHandlers.delete(id); });
  },
  aiCancel: (id) => invoke('ai:cancel', id),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file) || null; } catch { return null; } },
  sendTakeoff: (args) => invoke('send:takeoff', args),
  sendJductcam: (args) => invoke('send:jductcam', args),
  appInfo: () => invoke('app:info'),
  showItemInFolder: (p) => invoke('shell:showItem', p),
  setTitle: (t) => invoke('win:setTitle', t),
  // the recovery copy (userData/jdtakeoff/recovery): the set open, its review, where it was
  recoveryWrite: (args) => invoke('recovery:write', args),
  recoveryList: () => invoke('recovery:list'),
  recoveryRead: (id) => invoke('recovery:read', id),
  recoveryClear: (id) => invoke('recovery:clear', id),
  onAutomationCall(cb) {
    automationHandler = typeof cb === 'function' ? cb : null;
    return () => { if (automationHandler === cb) automationHandler = null; };
  },
  onPaletteRequest(cb) {
    paletteHandler = typeof cb === 'function' ? cb : null;
    return () => { if (paletteHandler === cb) paletteHandler = null; };
  },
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
  rendererReady: () => ipcRenderer.send('jdtakeoff:ready'),
});
