// The host page of the new AlmostTakeoff preview (dist/almosttakeoff-rs/host.html, loaded in the AlmostTakeoff tab instead of the
// classic page when hub.json's takeoffEngine is 'preview'). It carries the new program (a WebAssembly web build, index.html beside
// this page) in a same-origin iframe and maps the hub's window.jdtakeoffHost (electron/jdtakeoff-preload.cjs: the same bridge the
// classic page has) onto the program's control channel (its CONTROL.md):
//   window.almosttakeoff in the iframe (`?control`)    request(method, params): state, open { name, bytes, review, path },
//                                                      close, save_review, export { kind }, tool.call { name, args },
//                                                      commands, execute { command }
//   program -> host (postMessage, `?host=parent`)      almosttakeoff:ready / dirty { dirty } / save { name, bytes } (an
//                                                      export: the hub's Save box) / pick (Open: the hub's dialog) /
//                                                      glyphs { key, char? } (a character taught, or forgotten) /
//                                                      fonts { set, glyphs } (glyphs no font names: learned from the PC's fonts)
// The program has no files in a browser, so this page does what touches one:
//   - a set the hub hands over (Home, its recent rows, a folder's row, Open with, Ctrl+K's recent files; the program's Open) is
//     read by the hub and handed over with the answers kept beside it ("<set file>.review.json"; a set never reviewed in the
//     new one starts from what the classic AlmostTakeoff kept for it);
//   - the answers are written beside the set as they change (almosttakeoff:dirty), every few seconds whatever was missed, and
//     before the tab or the window closes (the hub's recovery request 'discard' / 'now': nothing is ever left unsaved, so the
//     close asks no question, as with the classic page); a folder that cannot be written keeps them in AlmostTakeoff's settings;
//   - exports go through the hub's Save box, in the set's folder;
//   - OCR: the program hands over the pictures its reading needs read (almosttakeoff:ocr), the hub runs Tesseract on them
//     (electron/ocr.cjs) and the answers go back (ocr_answers); a hub with no Tesseract says so first (ocr_host) and the set's
//     notes say which sheets need OCR;
//   - Ask AI and AI Fill: the program makes the question (the picture of the row outlined in orange, the strict JSON schema,
//     what the engine read: almosttakeoff:ai { ask: its JSON }) and the hub asks LM Studio through its own channel with the
//     settings file every program reads (window.jdtakeoffHost.aiModels / aiAsk / aiCancel / aiSetServer / aiSetEval: LAN only,
//     electron/ai.cjs); the answers go back (ai_answer, the words as they come: ai_chunk); the model picked last is kept in
//     AlmostTakeoff's settings (prefs aiModel, the classic's);
//   - Help's Show me rings the program's button (ui.find: where the program drew it), a row's command the button on the row
//     being looked at (ui.reveal scrolls its list to it);
//   - the glyph library: the hub's (the one the classic AlmostTakeoff teaches) is handed over before any set opens (glyphs),
//     and a character the person teaches or forgets in the program goes back into it (almosttakeoff:glyphs);
//   - Send to AlmostCAM (the program's button: almosttakeoff:send; Ctrl+K; AI control): the program hands over each sheet's
//     takeoff as AlmostCAD TAKEOFF opens it (almostcam_parts), the job is made here by the same code the classic
//     AlmostTakeoff and TAKEOFF send with (jductcamItems), and goes to AlmostCAM through the hub (sendJductcam).
// Sets are known by their file's path (state lists it), so two sets of one name from two folders keep their own files.
// AI control (the MCP tool almosttakeoff, the hub's 'jdtakeoff:automation' calls) is answered by ./ai.js over the same channel.
import { createTakeoffAi } from './ai.js';
import { setUiRoot, toast } from '@jdpdf/ui/dom.js';
import { matchCommand, locate, showText, ringOver, cornersOf } from '../preview/showme.js';
import { jductcamItems } from '../jdtakeoff/engine/exports.js';
import { matchFonts, learnGlyphs } from '../jdtakeoff/engine/fontlearn.js';
import { takeoffStandards } from '../takeoff/std.js';
import { rvtRead } from '../io/rvt.js';

const host = window.jdtakeoffHost;
const frame = document.getElementById('app');
const APP = 'almosttakeoff'; // the program's control object on the iframe's window, its canvas's id, its messages' prefix
const SETS = /\.(pdf|dxf|dwg)$/i; // what the new one reads (a DWG through the hub's converter)
const MODELS = /\.(ifc|rvt)$/i;
const FLUSH_MS = 300; // a burst of changes is written once
const TICK_MS = 4000; // whatever a missed message left

const state = {
  ready: false,
  queue: [], // sets to open once the program is ready
  files: new Map(), // a set's file (its path, as the program lists it) -> { path, size, mtime }
  flushing: null, // the write under way
  again: false, // a change came while it ran
  timer: 0,
  busy: 0, // calls open right now
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const words = (err) => String((err && err.message) || err).replace(/^Error: /, '');
const log = (...a) => console.info('[almosttakeoff-preview]', ...a);
const origin = () => new URL(frame.src, location.href).origin;
const win = () => frame.contentWindow;
const control = () => { try { return win() && win()[APP]; } catch { return null; } };

setUiRoot(document.getElementById('ui'));

// ───────────────────────────── keeping the program awake ─────────────────────────────

// The program answers in the frames it draws and asks for one when a call comes; a key-up of Shift (changes nothing there) on its
// canvas keeps frames coming while a call is open, should a hidden tab not draw.
let wakeUntil = 0;
let wakeTimer = 0;
function wakeFor(ms) {
  wakeUntil = Math.max(wakeUntil, Date.now() + ms);
  if (wakeTimer) return;
  const tick = () => {
    const w = win();
    try { (w.document.getElementById(APP) || w.document).dispatchEvent(new w.KeyboardEvent('keyup', { key: 'Shift', bubbles: true })); } catch { /* the window is going */ }
    if (Date.now() >= wakeUntil) { clearInterval(wakeTimer); wakeTimer = 0; }
  };
  wakeTimer = setInterval(tick, 100);
  tick();
}

/** One request of the program's control channel: its result, or an Error with its words. */
async function request(method, params = {}, ms = 60000) {
  const c = control();
  if (!state.ready || !c || typeof c.request !== 'function') throw new Error('AlmostTakeoff (Preview) is still starting: try again in a moment.');
  wakeFor(2000);
  state.busy++;
  const keep = setInterval(() => wakeFor(1000), 500);
  try {
    const p = Promise.resolve().then(() => c.request(method, params));
    p.catch(() => {});
    return await Promise.race([p, sleep(ms).then(() => { throw new Error('AlmostTakeoff (Preview) did not answer'); })]);
  } finally {
    clearInterval(keep);
    state.busy--;
    wakeFor(800);
  }
}

// ───────────────────────────── opening sets ─────────────────────────────

/** A set's file read by the hub: a DWG the program cannot read itself comes as the DXF the hub's converter makes. */
async function readSetFile(p) {
  if (MODELS.test(p)) return host.readSet(p);
  if (!SETS.test(p)) throw new Error(`${baseName(p)} is not a drawing set (PDF, DXF, DWG) or a building model (IFC, Revit).`);
  let f = await host.readSet(p);
  if (f.converted && f.converted.by === 'builtin') f = await host.readSet(p, { via: 'libredwg' }); // (its own bytes: a DXF instead)
  return f;
}

/** The answers kept for a set: the file beside it, else (never reviewed in the new one) what the classic AlmostTakeoff kept. */
async function reviewFor(f) {
  try {
    const text = await host.readReviewBeside(f.path);
    if (text) return text;
  } catch (err) { log('review beside the set:', words(err)); }
  try {
    const key = await host.reviewKey(f.path, f.size, f.mtime);
    const kept = await host.getReview(key, f.path);
    if (kept && typeof kept === 'object') return JSON.stringify(kept);
  } catch { /* none */ }
  return '';
}

/**
 * Opens a building model (IFC, or a Revit file read by the hub's Revit reader into IFC with the parameters Revit saved, as
 * the classic AlmostTakeoff reads one) in the program: it reads it into its levels' takeoffs at once.
 */
async function openModel(f) {
  let ifc, params = null, note = null;
  if (/\.rvt$/i.test(f.name || f.path)) {
    toast(`Reading ${f.name}…`);
    ({ ifc, params, note } = await rvtRead(f.bytes, { root: new URL('../', document.baseURI).href }));
  } else {
    ifc = new TextDecoder('utf-8').decode(f.bytes);
  }
  await request('open', { name: f.name, path: f.path, ifc, ...(params ? { params } : {}), ...(note ? { note } : {}) }, 120000);
  host.addRecent(f.path, { model: true }).catch(() => {});
  host.setTitle(f.name).catch(() => {});
}

/** Opens the set at `p` in the program (its answers with it). Throws with words when it cannot. */
async function openSet(p) {
  const f = await readSetFile(p);
  if (MODELS.test(f.path || p)) { await openModel(f); return; }
  const review = await reviewFor(f);
  const w = win();
  const bytes = new w.Uint8Array(f.bytes.byteLength); // (made in the program's window: what it is handed is checked there)
  bytes.set(f.bytes);
  await flush(); // (a set of the same name is replaced: its answers are on disk first)
  state.files.set(f.path, { path: f.path, size: f.size, mtime: f.mtime });
  await request('open', { name: f.name, bytes, path: f.path, ...(review ? { review } : {}), ...(f.converted && f.converted.by ? { converted: String(f.converted.by) } : {}) });
  host.addRecent(f.path).catch(() => {});
  host.setTitle(f.name).catch(() => {});
  if (f.converted && Array.isArray(f.converted.warnings) && f.converted.warnings.length) toast(f.converted.warnings[0]);
}
const openNow = (p) => openSet(p).catch((err) => { console.error('open failed:', err); toast(words(err), 'error'); });
host.onOpenFile((p) => {
  if (state.ready) openNow(p);
  else state.queue.push(p);
});

/** The program's Open: the hub's Open Drawing Set dialog, then the set it names. */
async function pickAndOpen() {
  try {
    const f = await host.openSet();
    if (f && f.path) await openSet(f.path);
  } catch (err) {
    console.error('open failed:', err);
    toast(words(err), 'error');
  }
}

/**
 * The program's Compare With Earlier Set: the hub's Open Drawing Set dialog for the earlier set of the job, its file read
 * (a DWG as the DXF the hub's converter makes) and handed to the program, which reads it and lists what changed.
 */
async function pickAndCompare() {
  let name = 'The earlier set';
  try {
    const picked = await host.openSet();
    if (!picked || !picked.path) return;
    if (MODELS.test(picked.path)) { toast('Compare a drawing set with an earlier drawing set: a building model has no sheets to compare', 'error'); return; }
    const f = await readSetFile(picked.path);
    name = f.name || baseName(picked.path);
    const w = win();
    const bytes = new w.Uint8Array(f.bytes.byteLength); // (made in the program's window: what it is handed is checked there)
    bytes.set(f.bytes);
    toast(`Reading the earlier set ${name}…`);
    const r = await request('compare', { name, bytes }, 600000);
    if (r && r.said) toast(r.said);
  } catch (err) {
    console.error('compare failed:', err);
    toast(`${name} could not be compared: ${words(err)}`, 'error');
  }
}

// ───────────────────────────── the answers, kept beside the set ─────────────────────────────

/** Writes the answers of every set whose answers changed since: beside the set, else in AlmostTakeoff's settings. -> [{ name, file }] */
function flush() {
  if (state.flushing) { state.again = true; return state.flushing; }
  state.flushing = (async () => {
    const done = [];
    try {
      do {
        state.again = false;
        const st = await request('state', {}, 15000);
        for (const s of st.sets || []) {
          if (!s.dirty) continue;
          const r = await request('save_review', { set: s.id }, 15000);
          const f = state.files.get(s.path);
          if (!f) continue; // (a set that came from no file: nothing to write beside)
          const file = `${f.path}.review.json`;
          try {
            await host.writeFile({ path: file, data: r.text, overwrite: true });
            done.push({ name: s.name, path: f.path, file });
          } catch (err) {
            // the set's folder cannot be written: AlmostTakeoff's settings keep them (the next open reads them from there)
            const key = await host.reviewKey(f.path, f.size, f.mtime);
            await host.setReview(key, r.review);
            done.push({ name: s.name, path: f.path, file: '' });
            toast(`The answers could not be kept beside ${s.name} (${words(err)}): they are kept in AlmostTakeoff's settings`);
          }
        }
      } while (state.again);
    } catch (err) {
      if (state.ready) console.error('keeping the answers:', err);
    } finally {
      state.flushing = null;
    }
    return done;
  })();
  return state.flushing;
}
function flushSoon() {
  clearTimeout(state.timer);
  state.timer = setTimeout(() => { flush(); }, FLUSH_MS);
}
// the hub: another tab shows ('now') or the tab / the window closes cleanly ('discard'): the answers go on disk first
host.onRecoveryRequest(async () => { await flush(); return true; });

// ───────────────────────────── exports ─────────────────────────────

const FILTERS = { csv: [{ name: 'CSV (*.csv)', extensions: ['csv'] }], json: [{ name: 'JSON (*.json)', extensions: ['json'] }] };
/** The set the program shows: its file's path ('' when none). */
async function shownPath() {
  try {
    const st = await request('state', {}, 10000);
    const s = (st.sets || []).find((x) => x.active);
    return s ? (state.files.get(s.path) || {}).path || '' : '';
  } catch { return ''; }
}
/** A file the program made (an export): the hub's Save box, in the set's folder. -> the path written, or null when cancelled. */
async function saveExport(name, bytes) {
  const ext = (/\.([^.]+)$/.exec(name) || [, ''])[1].toLowerCase();
  const file = await host.exportFile({ defaultName: name, data: bytes, filters: [...(FILTERS[ext] || []), { name: 'All files', extensions: ['*'] }], setPath: await shownPath() });
  if (file) toast(`${baseName(file)} saved`);
  return file;
}

// ───────────────────────────── the program's messages ─────────────────────────────

window.addEventListener('message', (e) => {
  if (e.source !== win() || e.origin !== origin()) return;
  const m = e.data;
  if (!m || typeof m !== 'object' || typeof m.type !== 'string') return;
  switch (m.type) {
    case `${APP}:ready`:
      if (!state.ready) whenReady();
      break;
    case `${APP}:dirty`:
      if (m.dirty) flushSoon();
      break;
    case `${APP}:save`: {
      const b = m.bytes instanceof ArrayBuffer ? new Uint8Array(m.bytes) : ArrayBuffer.isView(m.bytes) ? new Uint8Array(m.bytes.buffer, m.bytes.byteOffset, m.bytes.byteLength) : null;
      if (b) saveExport(String(m.name || 'takeoff.csv'), new Uint8Array(b)).catch((err) => toast(`Export failed: ${words(err)}`, 'error'));
      break;
    }
    case `${APP}:pick`:
      if (m.for === 'compare') pickAndCompare();
      else pickAndOpen();
      break;
    case `${APP}:ocr`:
      readForProgram(Array.isArray(m.asks) ? m.asks : []);
      break;
    case `${APP}:ai`: {
      let q = null;
      try { q = JSON.parse(String(m.ask || '')); } catch { /* not a question */ }
      if (q && typeof q === 'object') askForProgram(q);
      break;
    }
    case `${APP}:send`:
      if (m.model) sendModelNow(String(m.to || ''), String(m.model), Number(m.level) || 0);
      else if (m.to === 'almostcam') sendAlmostcamNow(String(m.sheet || ''));
      else if (m.to === 'almostcad') sendTakeoffNow(String(m.sheet || ''));
      break;
    case `${APP}:layout`:
      // an export layout saved or deleted in the program: kept in the hub's template library (the classic's too)
      keepLayout(String(m.file || ''), typeof m.template === 'string' ? m.template : null);
      break;
    case `${APP}:glyphs`:
      // a character the person taught the glyph library (or had it forget): the hub keeps the library every reading shares
      if (typeof m.key === 'string' && m.key) learnGlyph(m.key, typeof m.char === 'string' ? m.char : null);
      break;
    case `${APP}:fonts`: {
      // glyphs no font names in a set just opened: learned from the same fonts on this PC, as the classic AlmostTakeoff does
      let glyphs = [];
      try { glyphs = JSON.parse(String(m.glyphs || '[]')); } catch { /* none */ }
      if (Array.isArray(glyphs) && glyphs.length) learnFromFonts(String(m.set || ''), glyphs);
      break;
    }
    case `${APP}:failed`:
      console.error('AlmostTakeoff (Preview):', m.error);
      break;
    default:
      break;
  }
});

// ───────────────────────────── export layouts ─────────────────────────────

/** The export layouts the hub keeps (its template library, kind 'takeoff': the classic AlmostTakeoff's), handed to the program. */
async function tellLayouts() {
  if (typeof host.templatesList !== 'function') return;
  try {
    const list = (await host.templatesList('takeoff')).items || [];
    const items = [];
    for (const t of list) {
      try { items.push({ file: t.file, template: await host.templatesRead('takeoff', t.file) }); } catch { /* a damaged file: left out */ }
    }
    await request('layouts', { items }, 15000);
  } catch (err) { console.error('export layouts:', err); }
}

/** A layout the program saved (its template's JSON) or deleted (none), kept in the hub's library; the list handed back. */
async function keepLayout(file, template) {
  try {
    if (template) {
      // (the program names its file by the layout's name, the library's own rule: a layout of that name is replaced)
      await host.templatesSave(JSON.parse(template), { overwrite: true });
    } else if (file) {
      await host.templatesDelete('takeoff', file);
    }
  } catch (err) {
    toast(`The layout was not kept: ${words(err)}`, 'error');
  }
  await tellLayouts();
}

// ───────────────────────────── Send to AlmostCAM ─────────────────────────────

const basenameOf = (p) => String(p || '').split(/[\\/]/).pop();
const countOf = (n, word) => `${Number(n) || 0} ${word}${Number(n) === 1 ? '' : 's'}`;

/**
 * The AlmostCAM job of a sheet (its number; group when it is two takeoffs) or of "all" of them, made but not sent, as the
 * classic AlmostTakeoff makes it: -> { refused } | { doc, name }
 */
async function almostcamJob(sheet, group) {
  const r = await request('almostcam_parts', { sheet: String(sheet || ''), ...(Number.isInteger(group) ? { group } : {}) }, 60000);
  let std;
  try { std = takeoffStandards({ takeoff: { std: await host.takeoffStd() } }); } catch { std = takeoffStandards({}); }
  let doc = null;
  for (const part of r.parts || []) {
    const j = jductcamItems(part.takeoff, { standards: std });
    if (!doc) { doc = { ...j, items: [], specials: [] }; if (r.all) doc.proj = r.proj; }
    const pre = r.all ? `${part.prefix} ` : '';
    doc.items.push(...j.items.map((it) => ({ ...it, name: `${pre}${it.name}` })));
    doc.specials.push(...j.specials);
  }
  if (!doc || !doc.items.length) return { refused: r.nothing };
  return { doc, name: r.name };
}

/** Makes the job and sends it (no toast): -> { refused } | { error } | { r: the hub's answer, name } */
async function sendAlmostcam(sheet, group) {
  try {
    const job = await almostcamJob(sheet, group);
    if (job.refused) return { refused: job.refused };
    const r = await host.sendJductcam({ name: job.name, doc: job.doc, setPath: await shownPath() });
    return { r, name: job.name };
  } catch (err) {
    return { error: words(err) };
  }
}

/** The program's Send to AlmostCAM (or Ctrl+K's): sent, with the classic page's words. */
async function sendAlmostcamNow(sheet) {
  const x = await sendAlmostcam(sheet);
  if (x.refused) { toast(x.refused, 'error'); return false; }
  if (x.error) { toast(`Not sent to AlmostCAM: ${x.error}`, 'error'); return false; }
  const r = x.r || {};
  if (r.ok) {
    const look = (r.item_errors || 0) + (r.items_asked || 0);
    toast(`Sent to AlmostCAM as job "${r.name}": ${r.items_ok} of ${countOf(r.items_total, 'piece')} read${look ? `, ${look} to look at there` : ''}${r.opened ? '' : ' (FILE > OPEN opens it)'}`);
    return true;
  }
  const kept = r.file ? `: the job is saved as ${basenameOf(r.file)} ${r.inDocuments ? 'in Documents (the set\'s folder could not be written)' : 'beside the set'}, for FILE > IMPORT in AlmostCAM` : r.fileError ? `, and the job could not be saved as a file either (${r.fileError})` : '';
  toast(`AlmostCAM did not take it (${r.error || 'no answer'})${kept}`, 'error');
  return false;
}

// ───────────────────────────── a building model's level, sent on ─────────────────────────────

const fmt = (n) => (Number(n) || 0).toLocaleString('en-US');
const countWords = (n, word) => `${fmt(n)} ${word}${Number(n) === 1 ? '' : 's'}`;

/**
 * A level of a building model (the program's To AlmostCAD / To AlmostCAM) sent on as the classic AlmostTakeoff's Building
 * Model window sends one: its takeoff to AlmostCAD TAKEOFF (it builds it in 3D and runs its checks there), or its AlmostCAM
 * job, with the classic's words.
 */
/** The program's Send to AlmostCAD: the sheet's takeoff (as AlmostCAD TAKEOFF opens it) beside the set, opened in TAKEOFF. */
async function sendTakeoffNow(sheet) {
  try {
    const st = await request('state', {}, 10000);
    const s = (st.sets || []).find((x) => x.active);
    if (!s) return false;
    const setPath = (state.files.get(s.path) || {}).path || '';
    const r = await request('export', { kind: 'almostcad', sheet, set: s.id });
    const name = String(r.name || '').replace(/\.takeoff\.json$/i, '') || baseName(s.path).replace(/\.[^.]+$/, '');
    const json = r.data ? new TextDecoder().decode(new Uint8Array(r.data)) : new TextDecoder().decode(Uint8Array.from(atob(r.base64 || ''), (ch) => ch.charCodeAt(0)));
    // (a DXF drawing - or a DWG the hub converted - lies on the PDF its sheets were plotted as: it goes along, beside the
    // takeoff, as the classic AlmostTakeoff sends it)
    const pdf = r.sheet_pdf && r.sheet_pdf.name && r.sheet_pdf.base64 ? { name: String(r.sheet_pdf.name), bytes: Uint8Array.from(atob(r.sheet_pdf.base64), (ch) => ch.charCodeAt(0)) } : null;
    toast('Sending to AlmostCAD TAKEOFF…');
    const x = await host.sendTakeoff({ setPath, name, json, ...(pdf ? { sheetPdf: pdf } : {}) });
    if (x?.ok === false) { toast(`AlmostCAD could not open it: ${x.error || 'no answer'}`, 'error'); return false; }
    toast(`Sent to AlmostCAD TAKEOFF: ${name}${x?.inDocuments ? ' (saved in Documents: the set\'s folder could not be written)' : ''}`);
    return true;
  } catch (err) {
    toast(`Not sent to AlmostCAD: ${words(err)}`, 'error');
    return false;
  }
}

async function sendModelNow(to, model, level) {
  let r;
  try { r = await request('model_takeoff', { model, level }); } catch (err) { toast(words(err), 'error'); return false; }
  const t = r.takeoff, name = r.name;
  if (to === 'almostcad') {
    toast('Sending to AlmostCAD TAKEOFF…');
    try {
      const x = await host.sendTakeoff({ setPath: r.path || '', name, json: t });
      if (x?.ok === false) { toast(`AlmostCAD could not open it: ${x.error || 'no answer'}`, 'error'); return false; }
      toast(`Sent to AlmostCAD TAKEOFF: ${countWords(t.runs.length, 'duct line')}, ${countWords(t.terminals.length, 'air device')}`);
      return true;
    } catch (err) { toast(`Not sent to AlmostCAD: ${err.message}`, 'error'); return false; }
  }
  if (to === 'almostcam') {
    try {
      let std;
      try { std = takeoffStandards({ takeoff: { std: await host.takeoffStd() } }); } catch { std = takeoffStandards({}); }
      const doc = jductcamItems(t, { standards: std });
      if (!doc.items?.length) { toast(`Nothing to cut in ${name}`, 'error'); return false; }
      toast('Sending to AlmostCAM…');
      const x = await host.sendJductcam({ name, doc, setPath: r.path || '' });
      if (x?.ok) { toast(`Sent to AlmostCAM as job "${x.name}": ${fmt(x.items_ok)} of ${countWords(x.items_total, 'piece')} read`); return true; }
      toast(`AlmostCAM did not take it (${x?.error || 'no answer'})${x?.file ? `: the job is saved as ${basenameOf(x.file)}` : ''}`, 'error');
      return false;
    } catch (err) { toast(`Not sent to AlmostCAM: ${err.message}`, 'error'); return false; }
  }
  return false;
}

// ───────────────────────────── OCR, run by the hub ─────────────────────────────

/** The pictures the program's reading asks for: read by the hub's Tesseract, the answers handed back (or why it could not). */
async function readForProgram(asks) {
  const pictures = asks.map((a) => ({ key: String(a.key || ''), psm: String(a.psm || ''), bytes: a.pgm instanceof ArrayBuffer ? new Uint8Array(a.pgm) : null })).filter((p) => p.key && p.bytes);
  if (!pictures.length) return;
  log('OCR:', pictures.length, 'pictures');
  let answer;
  try {
    answer = { answers: await host.ocrRun(pictures) };
  } catch (err) {
    console.error('OCR failed:', err);
    answer = { answers: [], error: words(err) };
  }
  try { await request('ocr_answers', answer, 30000); } catch (err) { console.error('OCR answers:', err); }
}

// ───────────────────────────── Ask AI and AI Fill: LM Studio through the hub ─────────────────────────────

/** An answer about the AI handed to the program (ai_answer). */
const aiAnswer = (params) => request('ai_answer', params, 15000).catch((err) => console.error('Ask AI:', err));
const prefsNow = async () => { try { return (await host.getPrefs()) || {}; } catch { return {}; } };

/**
 * A question of the program's for the AI (`op`): the server's models, a question on a row (its messages, schema and model as the
 * program made them; the words as they come handed back as ai_chunk), one stopped, the server changed (machine:port on the shop's
 * network only: the hub refuses anything else), a score kept, the model picked kept for next time. Everything goes through the
 * hub's own Local AI channel, which reads the settings file every program reads.
 */
async function askForProgram(q) {
  switch (q.op) {
    case 'models': {
      const prefs = await prefsNow();
      try {
        const r = await host.aiModels();
        return aiAnswer({ op: 'models', models: (r.models || []).map((m) => String(m.id || '')).filter(Boolean), host: r.host || '', port: r.port || prefs.aiPort || 1234, model: r.model || '', remembered: prefs.aiModel || '' });
      } catch (err) {
        return aiAnswer({ op: 'models', models: [], host: prefs.aiHost || '', port: prefs.aiPort || 1234, model: '', remembered: prefs.aiModel || '', error: words(err) });
      }
    }
    case 'ask': {
      const id = String(q.id || '');
      try {
        const onChunk = (c) => { request('ai_chunk', { id, text: String((c && c.text) || ''), thinking: !!(c && c.thinking) }, 5000).catch(() => {}); };
        const r = await host.aiAsk({ id, model: String(q.model || ''), messages: q.messages, schema: q.schema, maxTokens: Number(q.max_tokens) || 1500, onChunk });
        return aiAnswer({ op: 'ask', id, answer: r && r.answer !== undefined ? r.answer : null, raw: String((r && r.raw) || ''), model: String((r && r.model) || ''), ended: String((r && r.ended) || 'done'), ...(r && r.idleSec ? { idleSec: r.idleSec } : {}) });
      } catch (err) {
        return aiAnswer({ op: 'ask', id, error: words(err) });
      }
    }
    case 'cancel':
      try { await host.aiCancel(String(q.id || '')); } catch { /* the question had ended */ }
      return undefined;
    case 'server':
      try {
        await host.aiSetServer({ host: String(q.host || ''), port: Number(q.port) || 1234 });
        return aiAnswer({ op: 'server' });
      } catch (err) {
        return aiAnswer({ op: 'server', error: words(err) });
      }
    case 'eval':
      try {
        await host.aiSetEval(q.eval);
        return aiAnswer({ op: 'eval' });
      } catch (err) {
        return aiAnswer({ op: 'eval', error: words(err) });
      }
    case 'remember': {
      const prefs = await prefsNow();
      if (prefs.aiModel === q.model) return undefined;
      try { await host.setPrefs({ ...prefs, aiModel: String(q.model || '') }); } catch { /* kept for this session only */ }
      return undefined;
    }
    default:
      return undefined;
  }
}

// ───────────────────────────── the glyph library ─────────────────────────────

/** The hub's glyph library (the characters taught for glyphs no font names), handed to the program before any set opens. */
async function tellGlyphs() {
  let library = {};
  try { library = (await host.getGlyphs()) || {}; } catch (err) { console.error('Glyph library:', err); }
  await request('glyphs', { library }, 15000).catch((err) => console.error('Glyph library:', err));
}

/** A character the program's person taught (char) or forgot (null), kept in the hub's library. */
async function learnGlyph(key, char) {
  try {
    if (char) await host.addGlyphs({ [key]: char });
    else await host.removeGlyphs([key]);
  } catch (err) {
    toast(`The glyph library was not changed: ${words(err)}`, 'error');
  }
}

/**
 * The glyphs no font names in a set the program just opened ([{ key, font }]), learned from the same fonts installed on this PC
 * (the classic's #learnFromFonts, with its own matchFonts / learnGlyphs): what is learned goes into the hub's library, the
 * program is handed the library and reads the set again.
 */
async function learnFromFonts(set, glyphs) {
  if (typeof host.fontNames !== 'function' || typeof host.readFont !== 'function') return;
  try {
    const fonts = [...new Set(glyphs.map((g) => String(g.font || '')).filter(Boolean))];
    const paths = matchFonts(fonts, await host.fontNames());
    if (!paths.length) return;
    const bytes = [];
    for (const p of paths) {
      try { bytes.push(await host.readFont(p)); } catch { /* not readable: the others still count */ }
    }
    const learned = learnGlyphs(glyphs.map((g) => String(g.key || '')), bytes);
    const n = Object.keys(learned).length;
    if (!n) return;
    await host.addGlyphs(learned);
    await tellGlyphs();
    toast(`Learned ${n} character${n === 1 ? '' : 's'} from the fonts on this PC: reading again…`);
    await request('execute', { command: 'set.reread', params: set ? { set } : {} }, 30000);
  } catch (err) {
    console.warn('fonts not read', err);
  }
}

/** Tells the program whether the hub reads its OCR pictures (before any set opens): a hub with no Tesseract says so. */
async function tellOcr() {
  let reads = false;
  try { reads = !!(await host.ocrAvailable()).ok; } catch { /* none */ }
  const missing = 'which this copy of AlmostCAD cannot run (it has no Tesseract): the classic AlmostTakeoff reads them (Ctrl+K, Use the Classic AlmostTakeoff)';
  await request('ocr_host', reads ? { reads } : { reads, missing }, 15000).catch((err) => console.error('OCR:', err));
}

// ───────────────────────────── the palette (Ctrl+K) ─────────────────────────────

/** A command of the program ({ id, label, enabled }) as a palette row (the shape the classic page lists). */
function paletteRow(c) {
  const id = String((c && c.id) || '');
  const label = String((c && c.label) || '').replace(/…$/, '');
  if (!id || !label) return null;
  const off = c.enabled === false;
  // (a row command acts on the row being looked at: with none picked, that is what it waits for)
  const WHY = { 'review.ai_fill': 'Open a drawing set first', 'review.next': 'Nothing is left to check', 'export.changes': 'Compare the set with an earlier one first', 'layers.show': 'Show a plan sheet first', 'layers.color': 'Turn on Show as Layers first', 'layers.all': 'Turn on Show as Layers first' };
  const why = WHY[id] || (id.startsWith('review.') ? 'Pick a row in a list or on the sheet first (or Next to Check, N)' : 'Open a drawing set first');
  return { id, label, where: `AlmostTakeoff › ${id.split('.')[0].replace(/^./, (x) => x.toUpperCase())}`, keys: String(c.keys || ''), words: [id.replace(/\./g, ' ')], enabled: !off, reason: off ? why : '' };
}

/** The classic AlmostTakeoff's command ids (Help's pages name them) whose command in the new one has another id and label. */
const CLASSIC_IDS = { ask: 'review.ask_ai', 'ai-fill': 'review.ai_fill', 'to-jdcad': 'send.almostcad', 'to-jductcam': 'send.almostcam', csv: 'export.csv', 'close-set': 'set.close', open: 'set.open', plan: 'plan.read', reread: 'set.reread', next: 'review.next', accept: 'review.accept', edit: 'review.edit', compare: 'set.compare', 'changes-csv': 'export.changes', 'csv-layouts': 'export.layouts' };

/**
 * Help's Show me ({ id, label }): the program's command of that id or label, its button found where the program drew it
 * (ui.find) and ringed over the iframe. A row's command (Accept, Fix, Leave out, Show, Use the Reading) is the button on the
 * row being looked at (the command names it: `row`), its list scrolled to it first when it is out of sight (ui.reveal); with no
 * row picked, the first row's on screen. -> { ok } | { ok: false, reason }
 */
async function helpShow(req) {
  if (!state.ready) return { ok: false, reason: 'AlmostTakeoff (Preview) is still starting: try again in a moment' };
  try {
    const listed = await request('commands', {}, 5000);
    // (the classic's ids Help names, where the new one's own differ by more than their last part)
    const id = CLASSIC_IDS[req.id] || req.id;
    const found = matchCommand(Array.isArray(listed && listed.commands) ? listed.commands : [], { id, label: req.label });
    // (the command's name as Help shows it: never its id)
    if (!found) return { ok: false, reason: req.label ? `Show me can't point to ${req.label} in the new AlmostTakeoff yet` : "Show me can't point to that command in the new AlmostTakeoff yet" };
    const ui = await request('ui.inspect', {}, 5000);
    const width = ui && Array.isArray(ui.window) ? Number(ui.window[0]) : 0;
    const scale = width > 0 ? frame.clientWidth / width : 1;
    const row = typeof found.row === 'string' ? found.row : '';
    const find = (q) => request('ui.find', row ? { name: q, row } : { name: q }, 5000).then((r) => (Array.isArray(r && r.widgets) ? r.widgets.map(cornersOf) : []), () => []);
    let where = await locate({ find, label: found.label, menu: '' });
    if (!where && row) {
      // the row's list scrolled to it: its buttons are drawn in the next frames
      await request('ui.reveal', { row }, 5000).catch(() => {});
      for (let i = 0; i < 6 && !where; i++) {
        wakeFor(400);
        await sleep(120);
        where = await locate({ find, label: found.label, menu: '' });
      }
    }
    const label = String(found.label).replace(/…$/, '');
    if (!where) return { ok: false, reason: found.enabled === false ? `${label} is not on screen right now: open a drawing set first` : `${label} is not on screen right now` };
    return ringOver(frame, where.rect, scale, showText({ ...found, menu: '' }, where));
  } catch (err) {
    return { ok: false, reason: words(err) };
  }
}

/** The new one's command ids as Help's pages name them (the classic's ids). */
const HELP_IDS = { ...Object.fromEntries(Object.entries(CLASSIC_IDS).map(([c, n]) => [n, c])), 'set.prev': 'prev-set', 'set.next': 'next-set' };

/**
 * Help's F1 context (the classic page's: the command under the pointer, the commands run lately), from the program: the button the
 * pointer is over (a row's, the toolbar's, the tabs'), its command named as Help's pages name it; else the panel it is over, as the
 * area of Help's articles about it (READ, REVIEW).
 */
async function helpContext() {
  const none = { area: '', ws: '', mode: 'empty', hover: null, recent: [], now: Date.now() };
  if (!state.ready) return none;
  try {
    const r = await request('help_context', {}, 1200);
    const id = (x) => HELP_IDS[x] || x;
    return {
      area: String(r.area || ''), ws: '', mode: String(r.mode || 'empty'),
      hover: r.hover && r.hover.id ? { id: id(String(r.hover.id)), label: String(r.hover.label || '') } : null,
      recent: (Array.isArray(r.recent) ? r.recent : []).map((x) => ({ id: id(String(x.id || '')), t: Number(x.t) || 0 })),
      now: Date.now(),
    };
  } catch { return none; }
}

async function runCommand(id) {
  try {
    const r = await request('execute', { command: id });
    if (r && typeof r === 'object' && typeof r.name === 'string' && (r.data || r.base64)) {
      const bytes = r.data ? new Uint8Array(r.data) : Uint8Array.from(atob(r.base64), (ch) => ch.charCodeAt(0));
      await saveExport(r.name, bytes);
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: words(err) };
  }
}

host.onPaletteRequest(async (req) => {
  if (req.kind === 'run') return runCommand(req.id);
  if (req.kind === 'help-context') return helpContext();
  if (req.kind === 'help-show') return helpShow(req);
  try {
    const r = await request('commands', {}, 5000);
    return (Array.isArray(r && r.commands) ? r.commands : []).map(paletteRow).filter(Boolean);
  } catch {
    return [];
  }
});

// ───────────────────────────── AI control ─────────────────────────────

const ai = createTakeoffAi({
  request: (method, params) => request(method, params, 120000),
  openPath: (p) => openSet(p),
  pathOf: (p) => (state.files.get(p) || {}).path || '',
  flush: () => flush(),
  writeFile: (a) => host.writeFile(a),
  sendTakeoff: (a) => host.sendTakeoff(a),
  almostcamJob: (sheet, group) => almostcamJob(sheet, group),
  sendAlmostcam: (sheet, group) => sendAlmostcam(sheet, group),
  sleep,
});
host.onAutomationCall(async (req) => {
  for (const t0 = Date.now(); !state.ready; await sleep(200)) if (Date.now() - t0 > 60000) return { ok: false, error: 'AlmostTakeoff (Preview) did not start. Try again in a moment.' };
  const r = await ai.call(req);
  flushSoon(); // (an accept or a fix: on disk at once)
  return r;
});

// ───────────────────────────── start ─────────────────────────────

/** The program said it is ready: its control object is there. The hub is told; the sets handed over meanwhile go in. */
async function whenReady() {
  if (!control()) return setTimeout(whenReady, 100);
  state.ready = true;
  log('ready');
  await tellOcr();
  await tellGlyphs();
  await tellLayouts();
  host.rendererReady();
  while (state.queue.length) openNow(state.queue.shift());
  setInterval(() => { if (!state.busy) flush(); }, TICK_MS);
}

window.addEventListener('focus', () => { try { frame.contentWindow.focus(); } catch { /* not there yet */ } });

// A file dropped on the program: opened through the hub by its path (so its answers are kept beside it), as the classic page opens
// one. A file the hub cannot place is left to the program.
function onDrop(e) {
  const files = [...((e.dataTransfer && e.dataTransfer.files) || [])];
  const paths = files.map((f) => (typeof host.pathForFile === 'function' ? host.pathForFile(f) : null)).filter(Boolean);
  if (!paths.length) return;
  e.preventDefault();
  e.stopPropagation();
  for (const p of paths) {
    if (SETS.test(p) || MODELS.test(p)) openNow(p);
    else toast(`${baseName(p)} is not a drawing set (PDF, DXF, DWG) or a building model (IFC, Revit)`, 'error');
  }
}
frame.addEventListener('load', () => {
  try {
    const w = frame.contentWindow;
    w.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); }, true);
    w.addEventListener('drop', onDrop, true);
  } catch (err) { console.warn('drops:', err); }
});
frame.src = './index.html?host=parent&control';
