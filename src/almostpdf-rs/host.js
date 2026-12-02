// The host page of the new AlmostPDF preview (dist/almostpdf-rs/host.html, loaded in the AlmostPDF tab instead of the classic
// page when hub.json's pdfEngine is 'preview'). It carries the new program (a WebAssembly web build, index.html beside this
// page) in a same-origin iframe and maps the hub's window.jdpdfHost (electron/jdpdf-preload.cjs: the same bridge the classic
// page has) onto the program's host protocol:
//   program -> host (postMessage to the parent)  pdfcraft:ready / dirty / save / failed
//   host -> program                              pdfcraft:open { name, bytes }  and  pdfcraft:saved { id }
// and, with `?control`, window.pdfcraft inside the iframe: commands(), execute(id, params), request(method, params). AI control
// (the MCP tool almostpdf, the hub's 'jdpdf:automation' calls) is answered by ./ai.js over window.pdfcraft.request.
// One catch of the protocol: the first Save of a file the host opened does not post pdfcraft:save, the program asks the browser
// for a file with showSaveFilePicker in its own window. That function is defined here on the iframe's window (a file handle
// that writes through the hub). The program calls it the same way for Save and for Save As (same options), so the host tells
// them apart itself: a Save it knows of (Ctrl+S in the program's window, or the hub's / the palette's own Save command) writes
// the file that was opened with no dialog; any other first save (Save As, the menu, a button) asks with the hub's own dialog,
// which starts at that file. Once a document has been saved, the program posts its later saves itself.
import { createPreviewAi } from './ai.js';
import { matchCommand, locate, showText, ringOver } from '../preview/showme.js';
import { createRecovery, RECOVERY_SECONDS } from '../preview/recovery.js';
import { offerRecovery } from '../preview/recoveryui.js';
import { watchPickedFiles } from '../preview/pickedfiles.js';
import { cropPng } from '../preview/crop.js';

const host = window.jdpdfHost;
const frame = document.getElementById('app');
const PDF_FILTERS = [{ name: 'PDF documents', extensions: ['pdf'] }];

const state = {
  ready: false,
  queue: [], // paths to open once the program says it is ready
  docs: new Map(), // the name the program knows a document by -> the file path it was opened from or saved to
  byDoc: new Map(), // the program's document id -> its file (two open documents can have one name: the id tells them apart)
  current: { name: '', path: '' }, // the document the title and the close question speak of
  dirty: false,
  dialogs: 0, // Save As dialogs open right now
  waiters: new Set(), // saves the hub is waiting for (onRequestSave): { resolve }
  plainSave: 0, // when a plain Save was last asked for (Ctrl+S, or the hub's Save command): the next picker call is that Save
};
const PLAIN_SAVE_MS = 3000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const origin = () => new URL(frame.src, location.href).origin;
const log = (...a) => console.info('[almostpdf-preview]', ...a);

// ───────────────────────────── the program's window ─────────────────────────────

const abort = (msg = 'The user aborted a request.') => new (frame.contentWindow.DOMException || DOMException)(msg, 'AbortError');

/** The bytes of one thing a file handle was written: a Blob, a buffer, a view, a string, or { type: 'write', data } (made in the program's window: no instanceof here). */
async function bytesOf(d) {
  const kind = Object.prototype.toString.call(d);
  if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  if (kind === '[object ArrayBuffer]') return new Uint8Array(d);
  if (kind === '[object Blob]' || kind === '[object File]') return new Uint8Array(await d.arrayBuffer());
  if (d && typeof d === 'object' && 'data' in d) return bytesOf(d.data);
  return new TextEncoder().encode(String(d ?? ''));
}
function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Asks the hub's Save As dialog (a path, or null). The suggestion is the document's own path when it has one. */
async function askSavePath(name, id) {
  state.dialogs++;
  try {
    const known = pathOfDoc(name, id);
    return await host.exportFile({ defaultName: known || name || 'Document.pdf', filters: PDF_FILTERS, pickOnly: true });
  } finally {
    state.dialogs--;
  }
}

async function writeTo(file, bytes) {
  await host.writeFile({ path: file, data: bytes, overwrite: true });
}

/** Remember where a document (the program's name for it; its id when known) lives now (after a Save As), tell the hub. */
function savedAs(name, file, id) {
  const n = baseName(file);
  state.docs.set(name, file);
  state.docs.set(n, file);
  if (id !== undefined && id !== null) state.byDoc.set(id, file);
  state.current = { name: n, path: file };
  host.addRecent(file).catch(() => {});
  host.setTitle(n).catch(() => {});
  recoverySaved(name, id);
}

/** The file of the program's document `id` named `name` ('' when none): by its id, else by its name. */
function pathOfDoc(name, id) {
  if (id !== undefined && id !== null && state.byDoc.has(id)) return state.byDoc.get(id);
  return state.docs.get(name) || '';
}

/** The program's open documents within a few seconds, or null when it does not answer. */
const docsSoon = (ms = 3000) => Promise.race([programDocs().catch(() => null), sleep(ms).then(() => null)]);
/** The document the program shows ({ doc, name, ... }), or null. A Save saves that one. */
async function activeDoc() {
  const docs = await docsSoon();
  return (docs && docs.find((d) => d.active)) || null;
}
/** After a file was handed to the program as `name`: its new document (not in `before`, a Set of ids, when given) is bound to `file`. */
async function bindNew(before, name, file) {
  for (const t0 = Date.now(); Date.now() - t0 < 30000; await sleep(250)) {
    const docs = await docsSoon();
    const d = docs && docs.find((x) => x.name === name && !state.byDoc.has(x.doc) && (!before || !before.has(x.doc)));
    if (d) { state.byDoc.set(d.doc, file); return d.doc; }
  }
  return null;
}
const idsNow = async () => { const docs = await docsSoon(); return docs ? new Set(docs.map((d) => d.doc)) : null; };

function settle(ok) {
  for (const w of [...state.waiters]) { state.waiters.delete(w); w.resolve(ok); }
}

/**
 * showSaveFilePicker for the program: a handle that collects what is written and puts it on disk through the hub when it is
 * closed. A Save the host knows of (state.plainSave: Ctrl+S, the hub's or the palette's Save) writes the file the document was
 * opened from, with no dialog. Anything else (Save As, a button, a document with no path) is the hub's dialog, which starts at
 * that file; a cancelled dialog is an AbortError, as a browser's would be.
 */
async function pickFile(opts) {
  const wanted = String((opts && opts.suggestedName) || state.current.name || 'Document.pdf');
  const plain = Date.now() - state.plainSave < PLAIN_SAVE_MS;
  state.plainSave = 0;
  const shown = await activeDoc(); // the document being saved (two can have one name)
  const id = shown && shown.name === wanted ? shown.doc : null;
  let file = plain ? pathOfDoc(wanted, id) || (!opts || !opts.suggestedName ? state.current.path : '') : '';
  if (!file) {
    file = await askSavePath(wanted, id);
    if (!file) { settle(false); throw abort(); }
  }
  wakeFor(4000); // the program goes on with the file in its next frames
  const w = frame.contentWindow;
  const writable = () => {
    const parts = [];
    return own(w, w.FileSystemWritableFileStream, {
      write: async (d) => { wakeFor(2000); parts.push(await bytesOf(d)); },
      seek: async () => {},
      truncate: async () => { parts.length = 0; },
      abort: async () => { parts.length = 0; },
      close: async () => {
        wakeFor(2000);
        try {
          await writeTo(file, join(parts));
        } catch (err) {
          settle(false);
          throw err;
        }
        savedAs(wanted, file, id);
        settle(true);
      },
    });
  };
  return own(w, w.FileSystemFileHandle, {
    kind: 'file',
    name: baseName(file),
    isSameEntry: async () => false,
    getFile: async () => new w.File([], baseName(file), { type: 'application/pdf' }),
    createWritable: async () => writable(),
  });
}

/**
 * `fn`, answering with a Promise of the program's window. The program checks what it is handed with instanceof, in its own
 * window, and a Promise made here is not one of its Promises: its save then fails as "no promise" and downloads instead.
 */
function inWindow(w, fn) {
  return (...args) => new w.Promise((resolve, reject) => {
    try { Promise.resolve(fn(...args)).then(resolve, reject); } catch (err) { reject(err); }
  });
}

/**
 * An object the program's window takes for one of its own `Type`s (the browser's own file handle and file stream): made from
 * the type's prototype in that window, with the members given here instead of the browser's (which would refuse an object
 * that is not theirs); its functions answer with the window's Promises (inWindow).
 */
function own(w, Type, members) {
  const o = Object.create(Type && Type.prototype ? Type.prototype : Object.prototype);
  for (const [k, v] of Object.entries(members)) Object.defineProperty(o, k, { value: typeof v === 'function' ? inWindow(w, v) : v, configurable: true, enumerable: true, writable: true });
  return o;
}

const keyed = new WeakSet();
/** The picker is the program window's own function (its window is replaced when the page loads: defined again then). */
function install() {
  const w = frame.contentWindow;
  if (!w) return;
  if (!keyed.has(w)) {
    keyed.add(w);
    // Ctrl+S (not Ctrl+Shift+S, that is Save As) in the program's window is a plain Save
    w.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 's') state.plainSave = Date.now(); }, true);
    // a PDF the person opens with the program's own File › Open or drops on it: its first Save writes back to that file
    watchPickedFiles(w, (f) => {
      const p = /\.pdf$/i.test(f.name) && typeof host.pathForFile === 'function' ? host.pathForFile(f) : null;
      if (p) {
        state.docs.set(f.name, p);
        state.current = { name: f.name, path: p };
        host.addRecent(p).catch(() => {});
        idsNow().then((before) => bindNew(before, f.name, p)).catch(() => {});
      }
    });
  }
  try {
    Object.defineProperty(w, 'showSaveFilePicker', { value: inWindow(w, pickFile), configurable: true, writable: true, enumerable: false });
  } catch (err) {
    console.error('showSaveFilePicker could not be defined in the program window:', err);
  }
}

// ───────────────────────────── the program's messages ─────────────────────────────

/** A save the program posted (the later Saves of a document): to the document's file, or the dialog for Save As. */
async function onSave(m, source) {
  const name = String(m.name || state.current.name || 'Document.pdf');
  let ok = false;
  try {
    const bytes = m.bytes instanceof ArrayBuffer ? new Uint8Array(m.bytes) : ArrayBuffer.isView(m.bytes) ? new Uint8Array(m.bytes.buffer, m.bytes.byteOffset, m.bytes.byteLength) : null;
    if (!bytes) throw new TypeError('the save carried no bytes');
    const shown = await activeDoc(); // the document being saved (two can have one name)
    const id = shown && shown.name === name ? shown.doc : null;
    let file = m.saveAs ? '' : pathOfDoc(name, id) || state.current.path;
    if (!file) file = await askSavePath(name, id);
    if (file) {
      await writeTo(file, bytes);
      savedAs(name, file, id);
      ok = true;
    }
  } catch (err) {
    console.error('save failed:', err);
  }
  if (ok && m.id !== undefined && m.id !== null) source.postMessage({ type: 'pdfcraft:saved', id: m.id }, origin());
  settle(ok);
}

window.addEventListener('message', (e) => {
  if (e.source !== frame.contentWindow || e.origin !== origin()) return;
  const m = e.data;
  if (!m || typeof m !== 'object' || typeof m.type !== 'string') return;
  install();
  switch (m.type) {
    case 'pdfcraft:ready':
      if (!state.ready) {
        state.ready = true;
        log('ready', m.version || '');
        host.rendererReady();
        flush();
        startRecovery();
      }
      break;
    case 'pdfcraft:dirty':
      state.dirty = !!m.dirty;
      host.setDirty(state.dirty).catch(() => {});
      break;
    case 'pdfcraft:save':
      onSave(m, e.source);
      break;
    case 'pdfcraft:failed':
      console.error('AlmostPDF (Preview):', m.error);
      settle(false);
      break;
    default:
      break;
  }
});

// ───────────────────────────── opening files ─────────────────────────────

/** Opens the file at `p` in the program (throws when the hub cannot read it). */
async function openNow(p) {
  const f = await host.readFile(p);
  const bytes = f.bytes;
  const buf = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
  const before = await idsNow();
  state.docs.set(f.name, f.path);
  state.current = { name: f.name, path: f.path };
  install();
  frame.contentWindow.postMessage({ type: 'pdfcraft:open', name: f.name, bytes: buf }, origin(), [buf]);
  bindNew(before, f.name, f.path).catch(() => {});
  host.addRecent(f.path).catch(() => {});
  host.setTitle(f.name).catch(() => {});
}
const openLogged = (p) => openNow(p).catch((err) => console.error('open failed:', err));
function flush() {
  while (state.queue.length) openLogged(state.queue.shift());
}
host.onOpenFile((p) => {
  if (state.ready) openLogged(p);
  else state.queue.push(p);
});

// ───────────────────────────── the hub's questions ─────────────────────────────

/** What the program itself says about its documents (window.pdfcraft.docInspect): { dirty, name } of the one showing, or null when it does not answer. */
async function documentState() {
  const c = control();
  if (!c || typeof c.docInspect !== 'function') return null;
  try {
    const r = await Promise.race([ask(() => c.docInspect({})), sleep(1500).then(() => null)]);
    const docs = r && Array.isArray(r.documents) ? r.documents : null;
    if (!docs) return null;
    const shown = docs.find((d) => d && d.active) || docs[0];
    // (the program keeps the name a document was opened under; the file it was saved as since is its name to the person)
    const appName = shown && typeof shown.name === 'string' ? shown.name : '';
    const file = shown ? pathOfDoc(appName, shown.doc) : '';
    return { dirty: docs.some((d) => d && (d.dirty || recovery.isRecovered(d.doc))), name: file ? baseName(file) : appName };
  } catch {
    return null;
  }
}

// the hub's close question: the program's own word on it (a change it has not announced yet counts), else what it announced
host.onRequestDirtyState(async () => {
  const d = await documentState();
  if (d) { state.dirty = d.dirty; host.setDirty(d.dirty).catch(() => {}); }
  return { dirty: d ? d.dirty : state.dirty, name: (d && d.name) || state.current.name };
});
// the hub: write the recovery copies now (another tab shows), or take them away (closed with Don't Save)
host.onRecoveryRequest((kind) => recovery.request(kind));

const control = () => frame.contentWindow && frame.contentWindow.pdfcraft;

/**
 * The program does its work (answering a window.pdfcraft call, going on after a file was picked, announcing a change) in the
 * frames it draws, and a page it has nothing to redraw does not draw one. wakeFor(ms): a key-up of Shift (changes nothing there)
 * goes to its canvas every 100 ms for that long, so the frames come.
 */
let wakeUntil = 0;
let wakeTimer = 0;
function wakeFor(ms) {
  wakeUntil = Math.max(wakeUntil, Date.now() + ms);
  if (wakeTimer) return;
  const tick = () => {
    const w = frame.contentWindow;
    try { (w.document.getElementById('pdfcraft') || w.document).dispatchEvent(new w.KeyboardEvent('keyup', { key: 'Shift', bubbles: true })); } catch { /* the window is going */ }
    if (Date.now() >= wakeUntil) { clearInterval(wakeTimer); wakeTimer = 0; }
  };
  wakeTimer = setInterval(tick, 100);
  tick();
}

/** A call of window.pdfcraft (commands, execute...), the program kept awake while it is open and a little after. Resolves with the call's answer, rejects with its error. */
async function ask(call) {
  wakeFor(2000);
  const p = Promise.resolve(call());
  const keep = setInterval(() => wakeFor(1000), 500);
  try {
    return await p;
  } finally {
    clearInterval(keep);
    wakeFor(800); // what the call changed is announced (pdfcraft:dirty) by the frames after it
  }
}

const commandList = async () => {
  const c = control();
  if (!c || typeof c.commands !== 'function') return [];
  const r = await ask(() => c.commands());
  const l = Array.isArray(r) ? r : r && Array.isArray(r.commands) ? r.commands : [];
  return l.filter((x) => x && typeof x === 'object');
};
const saveCommand = async () => (await commandList()).find((c) => c.id === 'file.save') || null;

/** The hub's "Save" on its close question: run the program's Save and wait until the bytes are on disk (false: cancelled or failed). */
host.onRequestSave(() => new Promise((resolve) => {
  if (!state.dirty) { resolve(true); return; }
  const w = { resolve };
  state.waiters.add(w);
  (async () => {
    const c = control();
    const cmd = c && (await saveCommand());
    if (!cmd) throw new Error('the program has no Save command');
    state.plainSave = Date.now();
    await ask(() => c.execute(cmd.id, {}));
    // the program may answer without writing anything (nothing changed): then the document is not dirty any more
    const t0 = Date.now();
    while (state.waiters.has(w)) {
      await sleep(250);
      if (!state.dirty && state.dialogs === 0 && Date.now() - t0 > 1500) settle(true);
    }
  })().catch((err) => { console.error('save command failed:', err); settle(false); });
}));

host.onPaletteRequest(async (req) => {
  if (req.kind === 'run') {
    const c = control();
    if (!c) return { ok: false, reason: 'AlmostPDF (Preview) is still starting' };
    try {
      if (req.id === 'file.save') state.plainSave = Date.now();
      await ask(() => c.execute(req.id, {}));
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: String((err && err.message) || err) };
    }
  }
  if (req.kind === 'help-context') return { area: '', ws: '', mode: state.current.name ? 'doc' : 'empty', hover: null, recent: [], now: Date.now() };
  if (req.kind === 'help-show') return helpShow(req);
  return (await commandList()).map(paletteRow).filter(Boolean);
});

/**
 * Help's Show me ({ id, label }: the command as Help names it): the program's command of that id or label, its button found in
 * the program's accessibility tree (ui.inspect: names and places in the program's points) and ringed over the iframe; a
 * command whose button is not on screen points at its menu on the menu bar. -> { ok } | { ok: false, reason }
 */
async function helpShow(req) {
  const c = control();
  if (!c || typeof c.request !== 'function') return { ok: false, reason: 'AlmostPDF (Preview) is still starting: try again in a moment' };
  const cmd = matchCommand(await commandList(), { id: req.id, label: req.label });
  if (!cmd) return { ok: false, reason: `Show me can't point to ${req.label || req.id} in the new AlmostPDF yet` };
  try {
    const st = await ask(() => c.request('ui.state', {}));
    const width = st && st.window && Number(st.window.width);
    const scale = width > 0 ? frame.clientWidth / width : 1;
    const find = async (q) => { const r = await ask(() => c.request('ui.inspect', { query: q, limit: 200 })); return (r && r.widgets) || []; };
    const where = await locate({ find, label: cmd.label, menu: cmd.menu });
    const label = String(cmd.label).replace(/…$/, '');
    if (!where) return { ok: false, reason: `${label} is not on screen right now${cmd.menu ? `: it is in the ${cmd.menu} menu` : ''}${cmd.shortcut ? ` (or press ${cmd.shortcut})` : ''}` };
    return ringOver(frame, where.rect, scale, showText(cmd, where));
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
}

/** A command of the program ({ id, label, menu, shortcut, enabled }) as a palette row (the shape the classic page lists: id, label, where, keys, enabled, reason). */
function paletteRow(c) {
  if (!c || typeof c !== 'object') return null;
  const id = String(c.id || '');
  const label = String(c.label || '');
  if (!id || !label) return null;
  const off = c.enabled === false;
  return { id, label, where: String(c.menu || id.split('.')[0].replace(/^./, (x) => x.toUpperCase())), keys: String(c.shortcut || ''), enabled: !off, reason: off ? (state.current.name ? 'Not available right now' : 'Open a PDF first') : '' };
}


// ───────────────────────────── recovery copies of unsaved work ─────────────────────────────

/** Bytes from the program's base64. */
function fromBase64(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The program's open documents ({ doc, name, dirty, active }: ui.state), [] when it does not answer. */
async function programDocs() {
  const c = control();
  if (!c || typeof c.request !== 'function') return [];
  const st = await ask(() => c.request('ui.state', {}));
  return st && Array.isArray(st.documents) ? st.documents.filter((d) => d && typeof d === 'object') : [];
}

/** Opens `bytes` in the program as `name` (Save writes `path`, when there is one) -> its document id, or null when it did not open. */
async function openBytes(name, path, bytes) {
  const before = new Set((await programDocs()).map((d) => d.doc));
  if (path) state.docs.set(name, path);
  const buf = bytes.slice().buffer;
  install();
  frame.contentWindow.postMessage({ type: 'pdfcraft:open', name, bytes: buf }, origin(), [buf]);
  for (const t0 = Date.now(); Date.now() - t0 < 30000; await sleep(250)) {
    const d = (await programDocs()).find((x) => !before.has(x.doc));
    if (d) { if (path) state.byDoc.set(d.doc, path); return d.doc; }
  }
  return null;
}

/** The copies (%APPDATA%\JD PDF\recovery, the classic AlmostPDF's folder: each copy is a PDF either opens) of the documents with unsaved changes. */
const recovery = createRecovery({
  kind: 'pdf',
  // (named as the person knows it: the file it was saved as, not the name the program keeps from when it was opened)
  docs: async () => (await programDocs()).map((d) => {
    const file = pathOfDoc(String(d.name || ''), d.doc);
    return { key: d.doc, name: file ? baseName(file) : String(d.name || 'Untitled.pdf'), dirty: !!d.dirty };
  }),
  bytesOf: async (doc) => {
    const c = control();
    const r = await ask(() => c.request('doc.export', { doc, format: 'pdf' }));
    return fromBase64(r && r.base64);
  },
  pathOf: (name, id) => pathOfDoc(name, id),
  store: {
    write: (a) => host.recoveryWrite(a),
    list: () => host.recoveryList(),
    read: (id) => host.recoveryRead(id),
    clear: (id) => host.recoveryClear(id),
  },
  openRecovered: async ({ name, path, bytes }) => {
    const doc = await openBytes(name, path, bytes);
    if (doc !== null) { state.current = { name, path }; state.dirty = true; host.setDirty(true).catch(() => {}); }
    return doc;
  },
  openSaved: async (p) => { await openNow(p); return true; },
});

/** A save the host wrote: the copy of that document goes (by its id, else by its name in the program). */
function recoverySaved(name, id) {
  if (id !== undefined && id !== null) { recovery.saved(id); return; }
  programDocs().then((docs) => { for (const d of docs) if (d.name === name) recovery.saved(d.doc); }).catch(() => {});
}

let recoveryTimer = 0;
/** Once the program is ready: the copies kept every 60 s, and what a crash left offered back. */
function startRecovery() {
  if (recoveryTimer || typeof host.recoveryWrite !== 'function') return;
  recoveryTimer = setInterval(() => { recovery.writeAll('tick').catch(() => {}); }, RECOVERY_SECONDS * 1000);
  offerRecovery(recovery, { program: 'AlmostPDF', root: document.getElementById('ui') }).catch((err) => console.error('recovery offer:', err));
}

// ───────────────────────────── AI control ─────────────────────────────


/** The program's own Save of document `doc`, once the person said so (the hub's AI control checked confirmed_by_person): true when the bytes are on disk. */
function aiSave(doc) {
  return new Promise((resolve) => {
    const w = { resolve };
    state.waiters.add(w);
    (async () => {
      const c = control();
      if (!c || typeof c.request !== 'function') throw new Error('the program is still starting');
      state.plainSave = Date.now();
      const r = await ask(() => c.request('tool.call', { name: 'doc_save', args: { doc }, confirmed_by_person: true }));
      if (r && r.saving === false) { settle(true); return; }
      const t0 = Date.now();
      while (state.waiters.has(w)) {
        await sleep(250);
        if (!state.dirty && state.dialogs === 0 && Date.now() - t0 > 1500) settle(true);
        if (Date.now() - t0 > 50000) settle(false);
      }
    })().catch((err) => { console.error('AI save failed:', err); settle(false); });
  });
}

const ai = createPreviewAi({
  request: (method, params) => {
    const c = control();
    if (!c || typeof c.request !== 'function') return Promise.reject(new Error('AlmostPDF (Preview) is still starting: call again in a moment.'));
    return ask(() => c.request(method, params));
  },
  pathOf: (name, id) => pathOfDoc(name, id),
  openFile: async (p) => {
    for (const t0 = Date.now(); !state.ready; await sleep(200)) if (Date.now() - t0 > 60000) throw new Error('AlmostPDF (Preview) did not start');
    await openNow(p);
  },
  writeFile: (args) => host.writeFile(args),
  save: aiSave,
  crop: cropPng,
  sleep,
});
host.onAutomationCall((req) => ai.call(req));

// ───────────────────────────── start ─────────────────────────────

window.addEventListener('focus', () => { try { frame.contentWindow.focus(); } catch { /* not there yet */ } });
frame.addEventListener('load', install);
frame.src = './index.html?host=parent&control';
install();
