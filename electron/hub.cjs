'use strict';
/**
 * JDcad hub: one window, one tab per open program across the top (JDcad, JDuctCAM, JD Takeoff, JD PDF), the Home
 * screen to choose a program, and the loading screen before it. This file holds the program table and the pure rules
 * (tested with node:test); electron/main.cjs does the Electron side (window, one WebContentsView per program, IPC).
 *
 *   window webContents  app://jdcad/hub.html       the tab strip (in the hidden title bar) + Home + "starting" panels
 *   program views       app://jdcad/index.html     JDcad (CAD), preloaded behind the loading screen
 *                       app://jdcad/jdpdf/index.html  JD PDF (built from the sibling JDPDF repo)
 *                       app://jdcad/jdvector/index.html  AlmostVector (built from the sibling JDVector repo)
 *                       app://jdcad/jdtakeoff/index.html  JD Takeoff (reads drawing sets: src/jdtakeoff)
 *                       http://127.0.0.1:<port>/   JDuctCAM (its own Python server, started on demand)
 *   splash window       app://jdcad/splash.html    the logo + real progress while JDcad loads
 */
const path = require('node:path');
const { cleanUpdateMemo } = require('./updates.cjs');
const { cleanPaletteMemo } = require('./palette.cjs');

/** The programs, in the order Home shows them. `kind`: page = our own page, server = a local server we start, soon = being built. */
const PROGRAMS = [
  { id: 'jdcad', name: 'AlmostCAD', kind: 'page' },
  { id: 'jductcam', name: 'AlmostCAM', kind: 'server' },
  { id: 'takeoff', name: 'AlmostTakeoff', kind: 'page' },
  { id: 'jdpdf', name: 'AlmostPDF', kind: 'page' },
  { id: 'jdvector', name: 'AlmostVector', kind: 'page' },
];
const PROGRAM_IDS = new Set(PROGRAMS.map((p) => p.id));
const nameOf = (id) => (PROGRAMS.find((p) => p.id === id) || {}).name || String(id);

/** Height of the tab strip = the title bar overlay (Windows draws its caption buttons in it). */
const TAB_H = 34;

/** The new AlmostVector's own drawing files (.avec, and the endings older builds of it write). */
const NATIVE_VECTOR_EXTENSIONS = ['.avec', `.${['vector', 'craft'].join('')}`, '.drawcraft']; // (the older ending is put together: the published source names no other name)

/** A native drawing of the new AlmostVector (by its ending). */
const isNativeVectorFile = (file) => NATIVE_VECTOR_EXTENSIONS.includes(path.extname(String(file || '')).toLowerCase());

/**
 * What the hub does with a file handed to AlmostVector: 'open' (the page that runs reads it), 'ask' (a drawing of the new AlmostVector
 * while the classic one runs: offer to switch), 'missing' (the same, but the new one is not in this build: say so, open nothing).
 * `engine` is the one the tab runs, or would run when it is opened ('classic' | 'preview').
 */
function vectorRoute(file, engine, installed) {
  if (!isNativeVectorFile(file) || (engine === 'preview' && installed)) return 'open';
  return installed ? 'ask' : 'missing';
}

/** Which program opens a file the OS hands over: .ac3d / .jdcad -> AlmostCAD, .pdf -> AlmostPDF, .jdv / .svg / .dxf -> AlmostVector, anything else -> none. */
function programForFile(file) {
  const ext = path.extname(String(file || '')).toLowerCase();
  if (ext === '.ac3d' || ext === '.jdcad') return 'jdcad';
  // --- 0.113.0 c114i --- CAD files and meshes open in AlmostCAD (each a new design holding the file)
  if (['.step', '.stp', '.igs', '.iges', '.brep', '.brp', '.stl', '.obj', '.3mf'].includes(ext)) return 'jdcad';
  if (ext === '.pdf') return 'jdpdf';
  if (ext === '.jdv' || ext === '.svg' || ext === '.dxf') return 'jdvector';
  if (NATIVE_VECTOR_EXTENSIONS.includes(ext)) return 'jdvector'; // the new AlmostVector's own drawings
  return null;
}

/**
 * Command-line files by program: skips the executable and flags, resolves against cwd ->
 * { jdcad: [...], jdpdf: [...], jdvector: [...], first } where `first` is the program of the first file (the tab that shows), or null.
 */
function routeOpenPaths(argv, cwd = process.cwd()) {
  const out = { jdcad: [], jdpdf: [], jdvector: [], first: null };
  for (const a of (argv || []).slice(1)) {
    if (typeof a !== 'string' || !a || a.startsWith('-')) continue;
    const id = programForFile(a);
    if (!id) continue;
    out[id].push(path.resolve(cwd, a));
    if (!out.first) out.first = id;
  }
  return out;
}

/** Ctrl+Tab order: Home first, then the tabs left to right; wraps both ways. dir = +1 / -1. */
function cycleTab(tabs, active, dir = 1) {
  const order = ['home', ...(tabs || [])];
  const i = Math.max(0, order.indexOf(active));
  return order[(i + (dir < 0 ? order.length - 1 : 1)) % order.length];
}

/** Where a program's view sits: the whole content area under the tab strip. */
function viewBounds(content, tabH = TAB_H) {
  const w = Math.max(0, Math.round(Number(content && content.width) || 0));
  const h = Math.max(0, Math.round(Number(content && content.height) || 0) - tabH);
  return { x: 0, y: tabH, width: w, height: h };
}

/** The tab list with `id` open (added at the end when it was not). Unknown ids are refused. */
function withTab(tabs, id) {
  if (!PROGRAM_IDS.has(id)) throw new Error(`unknown program "${id}"`);
  return (tabs || []).includes(id) ? [...tabs] : [...(tabs || []), id];
}

/**
 * The tab list once `id` is closed, and what shows next: the same tab when another one was showing, else the tab that
 * slid into its place (the one to its right), else the one to its left, else Home.
 */
function withoutTab(tabs, id, active) {
  const list = (tabs || []).filter((t) => t !== id);
  if (active !== id) return { tabs: list, active: active || 'home' };
  const i = (tabs || []).indexOf(id);
  const next = list[i] || list[i - 1] || 'home';
  return { tabs: list, active: next };
}

/** A URL of the local JDuctCAM on `port` (the only pages its tab may show). */
function isJductcamUrl(url, port) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  return u.protocol === 'http:' && u.hostname === '127.0.0.1' && Number(u.port || 80) === Number(port);
}

/**
 * What Home and the tabs say about a program, in a few words: { status, text } where status is the .jd-dot state
 * ('on' running, 'busy' starting, 'warn' needs something, 'off' failed, '' not started, 'soon' being built). The long
 * story (a start-up step, the error) is the program's `detail`, shown in the waiting panel.
 */
function statusOf(p) {
  const s = p || {};
  if (s.kind === 'soon') return { status: 'soon', text: 'Being built for the next update' };
  switch (s.state) {
    case 'running': return { status: 'on', text: s.open ? 'Open' : 'Ready' };
    case 'starting': return { status: 'busy', text: 'Starting…' };
    case 'missing': return { status: 'warn', text: 'Not found on this PC' };
    case 'error': return { status: 'off', text: 'Could not start' };
    case 'stopped': return { status: 'off', text: 'Stopped' };
    default: return { status: '', text: s.kind === 'server' ? 'Starts when you open it' : 'Ready' };
  }
}

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Window title for what is showing: "<document> - <program> - AlmostCAD", or just "AlmostCAD" on Home. A page that names itself
 * ("AlmostPDF", "Sample Set.pdf - AlmostPDF", "AlmostCAM") gets the program's name once, never twice.
 */
function windowTitle(active, docTitle) {
  if (!active || active === 'home') return 'AlmostCAD';
  if (active === 'help') return 'Help - AlmostCAD'; // the Help Center's tab (electron/helpdock.cjs)
  const prog = nameOf(active);
  let doc = String(docTitle || '').trim();
  if (active === 'jdcad') return doc && !/^(jdcad|almostcad)$/i.test(doc) ? doc : 'AlmostCAD';
  // JDuctCAM's own program (a separate repo) still calls itself "JDuctCAM"; count that as the program's name too
  const names = [prog, ...(active === 'jductcam' ? ['JDuctCAM'] : [])];
  for (const n of names) doc = doc.replace(new RegExp(`\\s*[-–—|]\\s*${escapeRe(n)}\\s*$`, 'i'), '').trim();
  if (!doc || names.some((n) => doc.toLowerCase() === n.toLowerCase())) return `${prog} - AlmostCAD`;
  if (names.some((n) => doc.toLowerCase().includes(n.toLowerCase()))) return `${doc} - AlmostCAD`; // "JDuctCAM — Nesting": named already
  return `${doc} - ${prog} - AlmostCAD`;
}

/** Folder paths Home lists: absolute, no duplicates, capped at 12 (the listing itself is electron/hubfolders.cjs). */
function cleanFolderList(v) {
  const out = [];
  for (const f of Array.isArray(v) ? v : []) {
    if (typeof f !== 'string' || !f || f.includes('\0') || !path.isAbsolute(f)) continue;
    const p = path.normalize(f).replace(/[\\/]+$/, '') || f;
    if (out.some((o) => o.toLowerCase() === p.toLowerCase())) continue;
    out.push(p);
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * Settings of the hub itself (userData/hub.json), with defaults filled in and junk dropped. engineDefault: the AlmostPDF,
 * AlmostVector and AlmostTakeoff that open when the person has not chosen one (0.124.1: the new ones; AlmostTakeoff's 0.125.0). A choice counts only once the person made
 * one (enginesChosen, set by the Use the New / Use the Classic commands): a hub.json from before 0.124.1 always wrote 'classic'.
 */
function cleanHubPrefs(v, engineDefault = 'preview') {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const chosen = o.enginesChosen === true;
  const engine = (x) => (chosen ? (x === 'preview' ? 'preview' : 'classic') : engineDefault === 'classic' ? 'classic' : 'preview');
  return {
    showHome: o.showHome !== false,
    lastProgram: PROGRAMS.some((p) => p.id === o.lastProgram && p.kind !== 'soon') ? o.lastProgram : 'jdcad',
    jductcamFolder: typeof o.jductcamFolder === 'string' ? o.jductcamFolder : '',
    folders: cleanFolderList(o.folders), // the folders Home lists (electron/hubfolders.cjs)
    update: cleanUpdateMemo(o.update), // what the updater remembers (electron/updates.cjs)
    palette: cleanPaletteMemo(o.palette), // the command palette's recent picks per program (electron/palette.cjs)
    pdfEngine: engine(o.pdfEngine), // which AlmostPDF the tab runs: the new one (Rust, a preview) or the classic one
    vectorEngine: engine(o.vectorEngine), // the same for AlmostVector
    enginesChosen: chosen, // the person picked one of the two with Use the New / Use the Classic
    // the same for AlmostTakeoff, with a choice of its own (Use the New / Use the Classic AlmostTakeoff). 0.125.0 kept the classic
    // one the default (the new one had no OCR); since 0.126.0 the new one is, unless the person chose: a person who chose an
    // AlmostPDF or AlmostVector before still gets the default here until they choose one
    takeoffEngine: o.takeoffChosen === true ? (o.takeoffEngine === 'preview' ? 'preview' : 'classic') : engineDefault === 'classic' ? 'classic' : 'preview',
    takeoffChosen: o.takeoffChosen === true,
  };
}

/** What the JDuctCAM tab asks through JDcad's dialog (prompt / confirm / alert): strings only, capped. */
function cleanPrompt(o) {
  const m = o && typeof o === 'object' ? o : {};
  const kind = m.kind === 'confirm' || m.kind === 'alert' ? m.kind : 'prompt';
  return { kind, message: String(m.message ?? '').slice(0, 2000), value: kind === 'prompt' ? String(m.value ?? '').slice(0, 2000) : '' };
}

/**
 * (0.112) The Content Security Policy every page of the hub runs under (sent with each .html the app:// handler serves:
 * AlmostCAD, AlmostPDF, AlmostVector, AlmostTakeoff, Home, Help, the palette, the loading screen, the prompt): scripts only
 * from the program's own files (no inline script, no eval; WebAssembly compiles), nothing fetched from anywhere else, no
 * plugins, no <base>, no form posts - so text shown from a file (a PDF's markup, a DXF's layer name) can never run as
 * script. Styles may be inline (the pages set them from script). Workers' own files are served without it (the geometry
 * engine's and Recognize Text's WebAssembly glue builds functions). AlmostPDF's own index.html carries the same policy.
 * The new AlmostPDF preview (dist/almostpdf-rs/: a WebAssembly app in an iframe of our host page, its start-up script a file) runs
 * under exactly this policy, nothing added (checked with the pages' consoles in e2e/electron-almostpdf-rs.mjs: its start-up, opening,
 * saving and commands raise no policy error); test/almostpdf-rs.test.mjs keeps it so.
 */
const PAGE_CSP = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self' data: blob:", "connect-src 'self' data: blob:", "media-src 'self' data: blob:",
  "frame-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');

/**
 * The policy of one page of the hub (its path under app://jdcad/). AlmostCAD's own page (index.html) also allows eval: its
 * sketch solver (planegcs, WebAssembly with Embind glue) builds its call wrappers with Function() on the page itself - an
 * inline script or an injected event handler still never runs there.
 */
function cspFor(pagePath) {
  const p = String(pagePath || '').replace(/^\/+/, '').replace(/[?#].*$/, '');
  return p === 'index.html' || p === '' ? PAGE_CSP.replace("script-src 'self' 'wasm-unsafe-eval'", "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'") : PAGE_CSP;
}

/**
 * Answers a page's synchronous prompt() (ipcRenderer.sendSync): `show()` -> Promise<string | null>. returnValue is set
 * exactly once whatever happens - the answer, or null (Cancel) when the dialog throws or fails - so the page never hangs.
 */
function answerPrompt(e, show, onError = () => {}) {
  let done = false;
  const answer = (v) => { if (!done) { done = true; e.returnValue = typeof v === 'string' ? v : null; } };
  try {
    Promise.resolve(show()).then(answer, (err) => { onError(err); answer(null); });
  } catch (err) {
    onError(err);
    answer(null);
  }
}

module.exports = {
  PROGRAMS, PROGRAM_IDS, TAB_H, nameOf, programForFile, routeOpenPaths, cycleTab, viewBounds, withTab, withoutTab,
  isJductcamUrl, statusOf, windowTitle, cleanHubPrefs, cleanPrompt, answerPrompt, PAGE_CSP, cspFor, isNativeVectorFile, vectorRoute,
};
