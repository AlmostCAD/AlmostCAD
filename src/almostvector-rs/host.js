// The host page of the new AlmostVector preview (dist/almostvector-rs/host.html, loaded in the AlmostVector tab instead of the
// classic page when hub.json's vectorEngine is 'preview'). It carries the new program (a WebAssembly web build, index.html beside
// this page) in a same-origin iframe and maps the hub's window.jdvectorHost (electron/jdvector-preload.cjs: the same bridge the
// classic page has) onto what the program offers in its own window. That program has no host protocol of its own; what it has is
// its control object on the iframe's window (APP below):
//   openFile(name, bytes)      open a file the host read
//   commands() / execute(id, params) / inspect({})    its commands, running one, its open documents ({ dirty, title })
//   captureDownloads(true)     its saves and exports (the browser downloads) land in files() / readFile(name) instead
// So: files are opened with openFile; every save and export the program makes is a captured download that the host takes out of
// files() (polled) and puts on disk through the hub: a native drawing (.avec, or the endings older builds of it write) of a document that
// came from a native file goes back to that file with no dialog; a drawing that came from an SVG or DXF, a Save As to another name
// and every export (DXF, SVG, PDF, PNG...) ask with the hub's own Save dialog. A cancelled dialog leaves the work unsaved.
// One catch of the program: it answers calls of that object only in the frames it draws, and a page it has nothing to redraw
// draws none: wakeFor() sends a key-up of Shift (changes nothing there) to its canvas while a call is open.
// AI control (the MCP tool almostvector, the hub's 'jdvector:automation' calls) is answered by ./ai.js over the control object's
// request(method, params): the program's agent tools through its 'tool.call' (no file access there: exports come back as bytes,
// written here at the path main granted).
import { matchCommand, locate, showText, ringOver, cornersOf } from '../preview/showme.js';
import { createVectorAi } from './ai.js';
import { cropPng } from '../preview/crop.js';
import { createRecovery, RECOVERY_SECONDS } from '../preview/recovery.js';
import { offerRecovery } from '../preview/recoveryui.js';
import { watchPickedFiles } from '../preview/pickedfiles.js';

const host = window.jdvectorHost;
const frame = document.getElementById('app');
// (the program's own names are put together here: the published source carries no name but this program's)
const APP = ['vector', 'craft'].join(''); // its control object on the window, its canvas's id (APP_canvas), its drawing format and old ending
const NATIVE_ENDINGS = ['avec', APP, 'drawcraft'];
const NATIVE = new RegExp(`\\.(${NATIVE_ENDINGS.join('|')})$`, 'i');
const NATIVE_FILTERS = [{ name: 'AlmostVector drawings', extensions: NATIVE_ENDINGS }, { name: 'All files', extensions: ['*'] }];
/** The kinds of file the program exports, by the ending the program names them with (the dialog's filter). */
const EXPORT_NAMES = { dxf: 'DXF drawings', svg: 'SVG drawings', svgz: 'Compressed SVG drawings', pdf: 'PDF documents', png: 'PNG images', jpg: 'JPEG images', jpeg: 'JPEG images', webp: 'WebP images', gif: 'GIF images', ai: 'AI files', eps: 'EPS files', zip: 'ZIP archives', txt: 'Text files' };
/** Commands whose answer is a file (the program hands the bytes back when it is not given a path): the host saves it through the hub's dialog. */
const FILE_COMMAND = /^(?:document\.export|document\.save$|file\.save(?:As|Copy)$)/;

const state = {
  ready: false,
  queue: [], // paths to open once the program is ready
  byStem: new Map(), // a document's name without its ending (lower case) -> the file it was opened from or saved to
  current: { name: '', path: '' }, // the document the title and the close question speak of
  dirty: false, // what the program last said
  unsaved: false, // a save the person cancelled (or that failed): the work is not on disk although the program takes it for saved
  seen: new Map(), // captured file name -> signature, what was already taken out
  waiters: new Set(), // saves the hub is waiting for (onRequestSave): { resolve }
  busy: 0, // calls open right now (the poll for the dirty flag leaves them alone)
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const dirName = (p) => { const s = String(p || ''); const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); return i < 0 ? '' : s.slice(0, i + 1); };
const stemOf = (n) => baseName(n).replace(/\.[^.]*$/, '').toLowerCase();
const extOf = (n) => (/\.([^.\\/]+)$/.exec(String(n || '')) || [, ''])[1].toLowerCase();
const log = (...a) => console.info('[almostvector-preview]', ...a);

const win = () => frame.contentWindow;
const control = () => { try { return win() && win()[APP]; } catch { return null; } };

// ───────────────────────────── keeping the program awake ─────────────────────────────

let wakeUntil = 0;
let wakeTimer = 0;
function wakeFor(ms) {
  wakeUntil = Math.max(wakeUntil, Date.now() + ms);
  if (wakeTimer) return;
  const tick = () => {
    const w = win();
    try { (w.document.getElementById(`${APP}_canvas`) || w.document).dispatchEvent(new w.KeyboardEvent('keyup', { key: 'Shift', bubbles: true })); } catch { /* the window is going */ }
    if (Date.now() >= wakeUntil) { clearInterval(wakeTimer); wakeTimer = 0; }
  };
  wakeTimer = setInterval(tick, 100);
  tick();
}

/** A call of the program's control object, the program kept awake while it is open and a little after. Resolves with its answer, rejects with its error (or with 'timeout'). */
async function ask(call, ms = 20000) {
  wakeFor(2000);
  state.busy++;
  const keep = setInterval(() => wakeFor(1000), 500);
  try {
    const p = Promise.resolve().then(call);
    p.catch(() => {});
    return await Promise.race([p, sleep(ms).then(() => { throw new Error('AlmostVector (Preview) did not answer'); })]);
  } finally {
    clearInterval(keep);
    state.busy--;
    wakeFor(800);
  }
}

// ───────────────────────────── putting files on disk ─────────────────────────────

function settle(ok) {
  for (const w of [...state.waiters]) { state.waiters.delete(w); w.resolve(ok); }
}

/** A native drawing was written to `file` (by Save or the dialog): where its document lives now, tell the hub. */
function savedAs(stem, file) {
  state.byStem.set(stem, file);
  state.byStem.set(stemOf(file), file);
  state.current = { name: baseName(file), path: file };
  state.unsaved = false;
  host.addRecent(file).catch(() => {});
  host.setTitle(baseName(file)).catch(() => {});
  recoverySaved(stem);
}

/** The hub's Save dialog for `bytes` (it writes them): the path picked, or null when cancelled. */
function dialogSave(defaultName, bytes, filters) {
  return host.exportFile({ defaultName, data: bytes, filters });
}

/** The filters of the Save dialog for a file named `name`. */
function filtersFor(name) {
  if (NATIVE.test(name)) return NATIVE_FILTERS;
  const e = extOf(name);
  return [...(e ? [{ name: EXPORT_NAMES[e] || `${e.toUpperCase()} files`, extensions: [e] }] : []), { name: 'All files', extensions: ['*'] }];
}

/**
 * One file the program saved or exported (a captured download): -> true when it is on disk (or was not ours to write), false when
 * the person cancelled the dialog or the write failed.
 */
async function deliver(name, bytes) {
  const stem = stemOf(name);
  try {
    if (NATIVE.test(name)) {
      const known = state.byStem.get(stem) || '';
      if (known && NATIVE.test(known)) { // a document that came from (or was saved to) a native file: the Save goes back to it
        await host.writeFile({ path: known, data: bytes, overwrite: true });
        savedAs(stem, known);
        return true;
      }
      // a drawing from an SVG or DXF, a document never saved, or a Save As to another name: the hub's dialog, at the file's folder
      const from = known || state.current.path;
      const file = await dialogSave(`${dirName(from)}${baseName(name).replace(NATIVE, '')}.avec`, bytes, NATIVE_FILTERS);
      if (!file) { state.unsaved = true; return false; }
      savedAs(stem, file);
      return true;
    }
    const file = await dialogSave(baseName(name), bytes, filtersFor(name)); // an export: wherever the person says
    if (file) log('exported', baseName(file));
    return !!file;
  } catch (err) {
    console.error('save failed:', err);
    if (NATIVE.test(name)) state.unsaved = true;
    return false;
  }
}

/** A copy of a captured file's bytes (made in this window: the program's own Uint8Array is of another realm). */
const bytesOfCapture = (c, name) => new Uint8Array(c.readFile(name) || 0);

let polling = false;
/** The program's captured saves and exports not taken out yet are delivered (one poll at a time). */
async function pollCaptures() {
  const c = control();
  if (polling || !state.ready || !c || typeof c.files !== 'function') return;
  polling = true;
  try {
    const list = await c.files();
    for (const f of Array.isArray(list) ? list : []) {
      const name = String((f && (f.path || f.name)) || '');
      if (!name) continue;
      // (a file is the same when its size and its bytes are: a Save that changed nothing in size still is a Save; a big one is told by its size alone)
      const size = Number(f.size) || 0;
      if (size > 4e6 && state.seen.get(name) === `${size}`) continue;
      const bytes = bytesOfCapture(c, name);
      const sig = bytes.length > 4e6 ? `${bytes.length}` : `${bytes.length}:${hashOf(bytes)}`;
      if (state.seen.get(name) === sig) continue;
      state.seen.set(name, sig);
      const ok = await deliver(name, bytes);
      if (NATIVE.test(name)) { settle(ok); refreshDirty(); }
    }
  } catch (err) {
    console.error('captured files:', err);
  } finally {
    polling = false;
  }
}

/** A cheap checksum of a file: every byte up to 256 KB, then a stride of it. */
function hashOf(b) {
  let h = 2166136261;
  const step = b.length > 262144 ? Math.ceil(b.length / 262144) : 1;
  for (let i = 0; i < b.length; i += step) h = Math.imul(h ^ b[i], 16777619);
  return (h >>> 0).toString(16);
}

// ───────────────────────────── the document's state ─────────────────────────────

/**
 * What the program says of its documents ({ dirty: any of them, title: the changed one's, else the first's }), or null when there is
 * none or it does not answer. It asks with inspect(), which lists the open documents and never writes to the program's status bar:
 * docInspect() asked with no document open leaves "not available right now" there for the person to read.
 */
async function documentState() {
  const c = control();
  if (!c || typeof c.inspect !== 'function') return null;
  try {
    const r = await ask(() => c.inspect({}), 6000);
    const docs = r && Array.isArray(r.documents) ? r.documents.filter((d) => d && typeof d === 'object') : [];
    if (!docs.length) return null;
    const shown = docs[0];
    const unsaved = (d) => d.dirty || recovery.isRecovered(String(d.title || ''));
    return { dirty: docs.some(unsaved), title: String((docs.find(unsaved) || shown).title || '') };
  } catch {
    return null;
  }
}

/** The name the person knows the document by: the file it lives in now, else the program's own title. */
function nameFor(d) {
  const known = d && state.byStem.get(stemOf(d.title));
  return known ? baseName(known) : (d && d.title) || state.current.name;
}

function pushDirty(v) {
  if (v === state.dirty) return;
  state.dirty = v;
  host.setDirty(v).catch(() => {});
}

async function refreshDirty() {
  const d = await documentState();
  if (d) pushDirty(d.dirty || state.unsaved);
  return d;
}

// the hub's close question: the program's own word on it (a change it has not announced yet counts), else what it announced
host.onRequestDirtyState(async () => {
  const d = await refreshDirty();
  return { dirty: d ? d.dirty || state.unsaved : state.dirty, name: d ? nameFor(d) : state.current.name };
});
// the hub: write the recovery copies now (another tab shows), or take them away (closed with Don't Save)
host.onRecoveryRequest((kind) => recovery.request(kind));

// ───────────────────────────── Save ─────────────────────────────

/** Presses Enter in the program's window (a panel it opened, the Save As one, takes it as its Save button). */
function pressEnter() {
  const w = win();
  const target = w.document.getElementById(`${APP}_canvas`) || w.document;
  try { target.focus(); } catch { /* not focusable */ }
  for (const type of ['keydown', 'keyup']) target.dispatchEvent(new w.KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
}

/**
 * The program's own Save (file.save): -> true once the drawing is on disk (or there was nothing to save), false when the person
 * cancelled the dialog or it failed. A document never saved as a drawing shows the program's Save As panel first; the host takes its
 * Enter for the person's (the hub's dialog then asks where the file goes).
 */
function saveNow() {
  return new Promise((resolve) => {
    const w = { resolve };
    state.waiters.add(w);
    (async () => {
      const c = control();
      if (!c) throw new Error('AlmostVector (Preview) is still starting');
      const cmds = await commandList();
      const cmd = cmds.find((x) => x.id === 'file.save');
      if (!cmd || cmd.enabled === false) { // no document open or nothing changed in the program
        if (!state.unsaved) { settle(true); return; }
        settle(await saveCopyNow()); // ...but an earlier Save was cancelled or failed: the work is not on disk: the program's bytes go through the dialog again
        return;
      }
      const t0 = Date.now();
      let r = await ask(() => c.execute('file.save', {}));
      for (let n = 0; r && r.pending && n < 4 && state.waiters.has(w); n++) { // the Save As panel
        wakeFor(2500);
        await sleep(300);
        pressEnter();
        await sleep(1200);
        r = null; // (the answer says what was asked, not what happens now: the poll for the file settles it)
      }
      while (state.waiters.has(w)) {
        await sleep(250);
        if (Date.now() - t0 > 30000) { settle(false); break; }
        if (!polling && Date.now() - t0 > 3000) { // nothing came: the program had nothing to write (unchanged), or it wrote the file already
          const d = await documentState();
          if (d && !d.dirty && !state.unsaved) settle(true);
        }
      }
    })().catch((err) => { console.error('save command failed:', err); settle(false); });
  });
}

/** The drawing as the program would save it (document.export as its own format with no path gives the bytes; document.save would try the file system, which a web build has not), put on disk as a Save does. -> true when written. */
async function saveCopyNow() {
  const c = control();
  const d = await documentState();
  if (!c || !d) return false;
  const r = await ask(() => c.execute('document.export', { format: APP }), 60000);
  if (!r || typeof r.dataBase64 !== 'string') return false;
  const ok = await deliver(`${d.title.replace(/\.[^.]*$/, '') || 'Drawing'}.avec`, fromBase64(r.dataBase64));
  refreshDirty();
  return ok;
}

function fromBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

host.onRequestSave(() => saveNow());

// Ctrl+S in the program's window is the host's Save (its own would show the Save As panel for a document it takes for new)
const keyed = new WeakSet();
function install() {
  const w = win();
  if (!w || keyed.has(w)) return;
  keyed.add(w);
  w.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 's') {
      e.preventDefault();
      e.stopImmediatePropagation();
      saveNow();
    }
  }, true);
  // a drawing the person opens with the program's own File › Open or drops on it: the hub knows where it lives, so its Save
  // goes back to a native file with no dialog (one from an SVG or DXF still asks, as one the hub opened does)
  watchPickedFiles(w, (f) => {
    const p = typeof host.pathForFile === 'function' ? host.pathForFile(f) : null;
    if (p) { state.byStem.set(stemOf(f.name), p); state.current = { name: f.name, path: p }; if (NATIVE.test(p)) host.addRecent(p).catch(() => {}); }
  });
}

// ───────────────────────────── opening files ─────────────────────────────

/** Opens the file at `p` in the program (throws when the hub cannot read it or the program refuses it). */
async function openFile(p) {
  const f = await host.readFile(p);
  const w = win();
  const bytes = new w.Uint8Array(f.bytes.byteLength); // (made in the program's window: it checks what it is handed with instanceof)
  bytes.set(f.bytes);
  state.byStem.set(stemOf(f.name), f.path);
  state.current = { name: f.name, path: f.path };
  state.unsaved = false;
  await ask(() => control().openFile(f.name, bytes));
  host.addRecent(f.path).catch(() => {});
  host.setTitle(f.name).catch(() => {});
}
const openNow = (p) => openFile(p).catch((err) => console.error('open failed:', err));
function flush() {
  while (state.queue.length) openNow(state.queue.shift());
}
host.onOpenFile((p) => {
  if (state.ready) openNow(p);
  else state.queue.push(p);
});

// ───────────────────────────── recovery copies of unsaved work ─────────────────────────────

/** The program's open documents ({ title, dirty }, in its order) and the one it shows (inspect), or null when it does not answer. */
async function programDocs() {
  const c = control();
  if (!c || typeof c.inspect !== 'function') return null;
  const r = await ask(() => c.inspect({}), 6000);
  if (!r || !Array.isArray(r.documents)) return null;
  return { docs: r.documents.map((d) => ({ title: String((d && d.title) || ''), dirty: !!(d && d.dirty) })), active: Number.isInteger(r.activeDocument) ? r.activeDocument : -1 };
}

/**
 * The copies (userData\jdvector\recovery, the drawing as the program writes its own files) of the drawings with unsaved changes.
 * A drawing is read with document.serialize, which reads the one shown: every 60 s that is the one shown only (another is not
 * brought forward under the person's hands); when the hub asks (another tab shows) each changed one is, and the one shown before
 * is shown again.
 */
const recovery = createRecovery({
  kind: 'avec',
  docs: async (why) => {
    const p = await programDocs();
    if (!p) return [];
    return p.docs.map((d, i) => ({ key: d.title, name: `${d.title.replace(/\.[^.]*$/, '') || 'Drawing'}.avec`, dirty: d.dirty, readable: why === 'now' || i === p.active }));
  },
  bytesOf: async (title) => {
    const c = control();
    const p = await programDocs();
    const at = p ? p.docs.findIndex((d) => d.title === title) : -1;
    if (at < 0) return null;
    const back = p.active;
    if (at !== back) await ask(() => c.execute('document.activate', { index: at }));
    try {
      const r = await ask(() => c.execute('document.serialize', { format: APP }), 60000);
      return r && typeof r.dataBase64 === 'string' ? fromBase64(r.dataBase64) : null;
    } finally {
      if (at !== back && back >= 0) await ask(() => c.execute('document.activate', { index: back })).catch(() => {});
    }
  },
  pathOf: (name) => state.byStem.get(stemOf(name)) || '',
  store: {
    write: (a) => host.recoveryWrite(a),
    list: () => host.recoveryList(),
    read: (id) => host.recoveryRead(id),
    clear: (id) => host.recoveryClear(id),
  },
  openRecovered: async ({ name, path, bytes }) => {
    const before = await programDocs();
    const w = win();
    const own = new w.Uint8Array(bytes.byteLength); // (made in the program's window: it checks what it is handed with instanceof)
    own.set(bytes);
    if (path) state.byStem.set(stemOf(name), path);
    state.current = { name, path };
    await ask(() => control().openFile(name, own));
    for (const t0 = Date.now(); Date.now() - t0 < 30000; await sleep(250)) {
      const p = await programDocs();
      if (p && before && p.docs.length > before.docs.length && p.active >= 0) {
        pushDirty(true);
        host.setTitle(name).catch(() => {});
        return p.docs[p.active].title;
      }
    }
    return null;
  },
  openSaved: async (p) => { await openNow(p); return true; },
});

/** A native save the host wrote: the copy of that drawing goes (by its name in the program). */
function recoverySaved(stem) {
  programDocs().then((p) => { for (const d of (p && p.docs) || []) if (stemOf(d.title) === stem) recovery.saved(d.title); }).catch(() => {});
}

let recoveryTimer = 0;
/** Once the program is ready: the copies kept every 60 s, and what a crash left offered back. */
function startRecovery() {
  if (recoveryTimer || typeof host.recoveryWrite !== 'function') return;
  recoveryTimer = setInterval(() => { if (!state.busy) recovery.writeAll('tick').catch(() => {}); }, RECOVERY_SECONDS * 1000);
  offerRecovery(recovery, { program: 'AlmostVector', root: document.getElementById('ui') }).catch((err) => console.error('recovery offer:', err));
}

// ───────────────────────────── the palette ─────────────────────────────

const commandList = async () => {
  const c = control();
  if (!c || typeof c.commands !== 'function') return [];
  const r = await ask(() => c.commands());
  return (Array.isArray(r) ? r : []).filter((x) => x && typeof x === 'object');
};

/** A command of the program ({ id, label, menu: [...], shortcut, enabled, disabled_reason }) as a palette row (the shape the classic page lists). */
function paletteRow(c) {
  const id = String(c.id || '');
  const label = String(c.label || '').replace(/…$/, '');
  if (!id || !label) return null;
  const menu = Array.isArray(c.menu) ? c.menu.filter(Boolean) : [];
  const off = c.enabled === false;
  return {
    id, label, where: menu.length ? menu.join(' › ') : id.split('.')[0].replace(/^./, (x) => x.toUpperCase()), keys: String(c.shortcut || '').replace(/Cmd/g, 'Ctrl'),
    words: [id.replace(/\./g, ' ')], enabled: !off, reason: off ? String(c.disabled_reason || '') || 'Not available right now' : '',
  };
}

/** Run a command from the palette. One that answers with a file (an export, Save As, Save a Copy) has the file saved through the hub's dialog. */
async function runCommand(id) {
  const c = control();
  if (!c) return { ok: false, reason: 'AlmostVector (Preview) is still starting' };
  if (id === 'file.save') return { ok: await saveNow(), reason: 'The drawing was not saved' };
  try {
    const r = await ask(() => c.execute(id, {}), 60000);
    if (r && typeof r === 'object' && typeof r.dataBase64 === 'string' && FILE_COMMAND.test(id)) {
      const bytes = fromBase64(r.dataBase64);
      const ext = extOf(r.name) || (String(r.format || '') === APP ? 'avec' : String(r.format || ''));
      const name = r.name || `${state.current.name ? state.current.name.replace(/\.[^.]*$/, '') : 'Drawing'}.${ext}`;
      await deliver(name, bytes);
    }
    refreshDirty();
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err).replace(/^Error: /, '') };
  }
}

/**
 * Help's Show me ({ id, label }: the command as Help names it): the program's command of that id or label, its button found by its
 * name in the program's accessibility tree (ui.find: its place in the program's points) and ringed over the iframe; a command whose
 * button is not on screen points at its menu on the menu bar. -> { ok } | { ok: false, reason }
 */
async function helpShow(req) {
  const c = control();
  if (!c || typeof c.request !== 'function') return { ok: false, reason: 'AlmostVector (Preview) is still starting: try again in a moment' };
  const found = matchCommand(await commandList(), { id: req.id, label: req.label });
  if (!found) return { ok: false, reason: `Show me can't point to ${req.label || req.id} in the new AlmostVector yet` };
  const menu = Array.isArray(found.menu) ? found.menu.filter(Boolean).join(' › ') : String(found.menu || '');
  const cmd = { ...found, menu, shortcut: String(found.shortcut || '').replace(/Cmd/g, 'Ctrl') };
  try {
    const ui = await ask(() => c.request('ui.inspect', {}));
    const width = ui && Array.isArray(ui.window) ? Number(ui.window[0]) : 0;
    const scale = width > 0 ? frame.clientWidth / width : 1;
    // (ui.find names one control by its exact name, any role; none by that name is an error. Its rect is [left, top, width,
    // height]: as [x0, y0, x1, y1] here, the corners locate and the ring take)
    const find = async (q) => {
      const one = (params) => ask(() => c.request('ui.find', params)).then((w) => (w ? [cornersOf(w)] : []));
      // (several controls of that name: the first in reading order)
      try { return await one({ name: q }); } catch (err) { return /index/.test(String(err && err.message)) ? one({ name: q, index: 0 }).catch(() => []) : []; }
    };
    const where = await locate({ find, label: cmd.label, menu });
    const label = String(cmd.label).replace(/…$/, '');
    if (!where) return { ok: false, reason: `${label} is not on screen right now${menu ? `: it is in the ${menu.split(' › ')[0]} menu` : ''}${cmd.shortcut ? ` (or press ${cmd.shortcut})` : ''}` };
    return ringOver(frame, where.rect, scale, showText(cmd, where));
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
}

host.onPaletteRequest(async (req) => {
  if (req.kind === 'run') return runCommand(req.id);
  if (req.kind === 'help-context') return { area: '', hover: null, recent: [], now: Date.now() };
  if (req.kind === 'help-show') return helpShow(req);
  return (await commandList()).map(paletteRow).filter(Boolean);
});

// ───────────────────────────── start ─────────────────────────────

/** Ready: the program's control object is there and answers a call. Its saves are then captured and the hub told. */
async function waitReady() {
  for (let i = 0; i < 1200 && !state.ready; i++) {
    const c = control();
    if (c && typeof c.openFile === 'function' && typeof c.commands === 'function') {
      try {
        await ask(() => c.commands(), 5000);
        await c.captureDownloads(true);
        install();
        state.ready = true;
        log('ready');
        host.rendererReady();
        flush();
        startRecovery();
        return;
      } catch { /* not answering yet */ }
    }
    await sleep(250);
  }
  console.error('AlmostVector (Preview) did not start');
}

// ───────────────────────────── AI control ─────────────────────────────

const ai = createVectorAi({
  request: (method, params) => {
    const c = control();
    if (!state.ready || !c || typeof c.request !== 'function') return Promise.reject(new Error('AlmostVector (Preview) is still starting: call again in a moment.'));
    return ask(() => c.request(method, params), 60000);
  },
  inspect: () => {
    const c = control();
    if (!state.ready || !c || typeof c.inspect !== 'function') return Promise.reject(new Error('AlmostVector (Preview) is still starting: call again in a moment.'));
    return ask(() => c.inspect({}), 15000);
  },
  pathOf: (title) => state.byStem.get(stemOf(title)) || '',
  openFile: async (p) => {
    for (const t0 = Date.now(); !state.ready; await sleep(200)) if (Date.now() - t0 > 60000) throw new Error('AlmostVector (Preview) did not start');
    await openFile(p);
  },
  writeExport: (args) => host.writeExport(args),
  save: () => saveNow(),
  crop: cropPng,
  sleep,
});
if (typeof host.onAutomationCall === 'function') host.onAutomationCall((req) => ai.call(req));

setInterval(pollCaptures, 400);
// the dirty flag, now and then (the program has no event for it); the poll leaves a call that is open alone
setInterval(() => { if (state.ready && !state.busy && state.current.name) refreshDirty(); }, 3000);
window.addEventListener('focus', () => { try { frame.contentWindow.focus(); } catch { /* not there yet */ } });
frame.addEventListener('load', () => { install(); waitReady(); });
frame.src = './index.html';
