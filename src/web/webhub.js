// The web version's hub (0.31): the desktop hub's own page (src/hub/hub.js: the tab strip and Home) with this standing
// in for what the desktop's main process does behind it (electron/main.cjs, hub.cjs): window.jdhub. The programs open
// in frames under the strip (#web-views) - AlmostCAD (cad.html), AlmostTakeoff, AlmostPDF; AlmostCAM is the desktop
// suite's only. Each program page answers the same few questions (window.__almostProgram: what is unsaved, its commands
// for Ctrl+K, a recovery copy now, open a file); AlmostTakeoff's To AlmostCAD TAKEOFF comes through here
// (window.__almostHub.sendTakeoff). Ctrl+K shows the desktop's own palette page in a frame (palette.html, with
// window.__almostHub.paletteBridge as its window.jdpalette).
import palette from '../../electron/palette.cjs';
import helpdock from '../../electron/helpdock.cjs';
import { ask, showMenu, closeMenus, h, iconEl } from '../ui/dom.js';

const PROGRAMS = [
  { id: 'jdcad', name: 'AlmostCAD', kind: 'page', url: 'cad.html' },
  { id: 'takeoff', name: 'AlmostTakeoff', kind: 'page', url: 'jdtakeoff/index.html' },
  { id: 'jdpdf', name: 'AlmostPDF', kind: 'page', url: 'jdpdf/index.html' },
];
const NAMES = Object.fromEntries(PROGRAMS.map((p) => [p.id, p.name]));
/** Each program's recent files in the browser's storage (only files this browser can open again: web:<n>/<name>). */
const RECENT_KEY = { jdcad: 'jdcad.recent', takeoff: 'jdtakeoff.recent', jdpdf: 'jdpdf.recent' };
const PREFS_KEY = 'almost.hub';

const local = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* not kept */ } },
};
const isWebPath = (p) => /^web:\d+\//.test(String(p || ''));

const prefs = { showHome: true, palette: { recent: {} }, ...(local.get(PREFS_KEY, {}) || {}) };
prefs.palette = palette.cleanPaletteMemo(prefs.palette);
const savePrefs = () => local.set(PREFS_KEY, prefs);

const state = { tabs: [], active: 'home', recentStamp: 0, palShown: false, help: 'off', helpBehind: 'home' };
const frames = new Map(); // id -> { el, ready: Promise<program>, program, title }
const listeners = new Set();
const views = () => document.getElementById('web-views');

// ───────────────────────────── a site kept private behind a sign-in (0.84.0) ─────────────────────────────
// web/HOSTING.txt puts the site behind a sign-in (Cloudflare Access: only the people listed get in). A sign-in runs out
// after a while (a month, as HOSTING.txt sets it). What the offline copy keeps still opens, but a part of the suite it
// has not kept yet cannot load until the person signs in again: a bar over the programs says so (the look of the hub's
// update banner, src/hub/hub.css .upd-banner), and Sign In Again signs in in a new tab - the work here stays as it is.
// signin.txt is asked of the server itself (the offline copy never answers it, tools/build-web.mjs): a sign-in page in
// its place means the sign-in has run out; no connection tells nothing. A program kept by the offline copy still opens
// then (src/web/sw.js). Checked a few seconds after the hub opens, when
// a program's page is first loaded, when the window is shown again, every 15 minutes, and when the offline copy could
// not fetch one of the suite's files (src/web/sw.js).
const SIGNIN_EVERY = 15 * 60 * 1000;
const signin = { bar: null, notNow: false, checking: null };
/** true: signed in (or a site with no sign-in); false: the sign-in has run out; null: no connection. */
async function signedIn() {
  try {
    const r = await fetch(`signin.txt?t=${Date.now()}`, { cache: 'no-store', redirect: 'manual', credentials: 'same-origin' });
    return r.type !== 'opaqueredirect';
  } catch {
    return null;
  }
}
function signinBar() {
  if (signin.bar) return signin.bar;
  const go = h('button', { class: 'btn primary' }, 'Sign In Again');
  go.onclick = () => { window.open('signed-in.html', '_blank', 'noopener'); };
  const later = h('button', { class: 'btn' }, 'Not Now');
  later.onclick = () => { signin.notNow = true; signin.bar.hidden = true; };
  signin.bar = h('section', { class: 'upd-banner web-signin', role: 'status', 'aria-live': 'polite', hidden: true },
    h('div', { class: 'upd-ico' }, iconEl('lock')),
    h('div', { class: 'upd-body' },
      h('div', { class: 'upd-text' },
        h('div', { class: 'upd-title' }, 'Your sign-in has run out'),
        h('div', { class: 'upd-msg' }, 'Parts of the suite you have not used on this computer yet will not open until you sign in again. Your work here stays as it is. Sign In Again opens the sign-in in a new tab. After that, close and open again any program that did not open.')),
      h('div', { class: 'btn-row upd-btns' }, go, later)));
  document.body.append(signin.bar);
  return signin.bar;
}
/**
 * Checks the sign-in (one check at a time). Opening a program ('opening') or a file the offline copy could not fetch
 * ('cannot-fetch') shows the bar even after Not Now.
 */
function checkSignIn(why = '') {
  if (signin.checking) return signin.checking;
  signin.checking = (async () => {
    const ok = await signedIn();
    if (ok === false) {
      if (why === 'cannot-fetch' || why === 'opening') signin.notNow = false;
      if (!signin.notNow) signinBar().hidden = false;
    } else if (ok === true && signin.bar) {
      signin.bar.hidden = true;
      signin.notNow = false;
    }
    return ok;
  })().catch(() => null).finally(() => { signin.checking = null; });
  return signin.checking;
}

// ───────────────────────────── the state the hub page draws ─────────────────────────────

function statusOf(id) {
  const f = frames.get(id);
  if (!f) return { state: '', status: '', text: 'Ready' };
  if (!f.program) return { state: 'starting', status: 'busy', text: 'Starting…' };
  return { state: 'running', status: 'on', text: 'Open' };
}
function hubState() {
  return {
    web: true,
    version: String(globalThis.__ALMOST_WEB_VERSION__ || ''),
    loading: false,
    palette: state.palShown,
    help: { mode: state.help, width: state.help === 'panel' ? helpdock.panelWidth(innerWidth) : 0 },
    recent: state.recentStamp,
    active: state.active,
    tabs: [...state.tabs],
    prefs: { showHome: prefs.showHome !== false },
    update: null,
    programs: PROGRAMS.map((p) => {
      const s = statusOf(p.id);
      return { id: p.id, name: p.name, kind: p.kind, state: s.state, detail: '', status: s.status, text: s.text, open: state.tabs.includes(p.id), title: frames.get(p.id)?.title || '' };
    }),
  };
}
let pushTimer = 0;
function push() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = 0;
    const s = hubState();
    for (const cb of listeners) { try { cb(s); } catch { /* the page's own */ } }
    document.title = windowTitle(state.active, frames.get(state.active)?.title);
  }, 0);
}
/** "<document> - <program> - AlmostCAD" (the desktop's windowTitle, hub.cjs). */
function windowTitle(active, docTitle) {
  if (!active || active === 'home') return 'AlmostCAD';
  if (active === 'help') return 'Help - AlmostCAD';
  const prog = NAMES[active];
  let doc = String(docTitle || '').trim();
  if (active === 'jdcad') return doc && !/^(jdcad|almostcad)$/i.test(doc) ? doc : 'AlmostCAD';
  doc = doc.replace(new RegExp(`\\s*[-–—|]\\s*${prog}\\s*$`, 'i'), '').trim();
  if (!doc || doc.toLowerCase() === prog.toLowerCase()) return `${prog} - AlmostCAD`;
  return `${doc} - ${prog} - AlmostCAD`;
}

// ───────────────────────────── the program frames ─────────────────────────────

/** The program's frame (made the first time): its page, and a promise of its answers once it is up. */
function frameOf(id) {
  let f = frames.get(id);
  if (f) return f;
  const p = PROGRAMS.find((x) => x.id === id);
  const el = document.createElement('iframe');
  el.className = 'web-view';
  el.title = p.name;
  el.src = p.url;
  checkSignIn('opening'); // (a page not kept yet cannot load once the sign-in has run out: the bar says why)
  el.allow = 'clipboard-read; clipboard-write; fullscreen';
  f = { el, program: null, title: '' };
  f.ready = new Promise((resolve) => {
    const t0 = Date.now();
    const look = () => {
      let prog = null;
      try { prog = el.contentWindow?.__almostProgram || null; } catch { /* not ours */ }
      if (prog) {
        f.program = prog;
        Promise.resolve(prog.ready).catch(() => {}).then(() => { push(); resolve(prog); });
        return;
      }
      if (Date.now() - t0 > 180000) { resolve(null); return; }
      setTimeout(look, 150);
    };
    look();
  });
  el.addEventListener('load', () => {
    try { bindKeys(el.contentWindow); } catch { /* not ours */ }
    applyTheme();
  });
  frames.set(id, f);
  views().append(el);
  return f;
}

function show() {
  for (const [id, f] of frames) f.el.classList.toggle('on', id === state.active);
  views().classList.toggle('on', state.active !== 'home' && state.active !== 'help');
  placeHelp();
  const f = frames.get(state.active);
  if (f) setTimeout(() => { try { f.el.contentWindow?.focus(); } catch { /* */ } }, 0);
}

/** A program shows; the one that showed writes its recovery copy now (the desktop does it on every tab change). */
function activate(id) {
  if (id === 'help' && state.help !== 'center') { setHelpMode('center'); return; }
  const was = state.active;
  if (was !== 'help' && id === 'help') state.helpBehind = was;
  if (was !== id) frames.get(was)?.program?.recovery?.('now');
  state.active = id;
  show();
  push();
  if (id !== 'help') refreshHelp(id); // (docked Help follows the program showing)
}

async function open(id, opts = {}) {
  if (!NAMES[id]) throw new Error(id === 'jductcam' ? 'AlmostCAM is in the AlmostCAD desktop suite' : `unknown program "${id}"`);
  const f = frameOf(id);
  if (!state.tabs.includes(id)) state.tabs = [...state.tabs, id];
  activate(id);
  if (opts && typeof opts.file === 'string' && opts.file) {
    const prog = await f.ready;
    if (!prog) throw new Error(`${NAMES[id]} did not start`);
    await prog.openFile(opts.file);
  }
  return true;
}

const closing = new Set(); // (a tab whose close question is up: a second click does not ask again)
async function close(id) {
  const f = frames.get(id);
  if (!f || closing.has(id)) return false;
  closing.add(id);
  try { return await closeNow(id, f); } finally { closing.delete(id); }
}
async function closeNow(id, f) {
  let dirty = [];
  let answered = true;
  try { dirty = (await f.program?.dirtyNames?.()) || []; } catch { answered = false; }
  if (!answered) {
    // (the desktop's question for a program that does not answer)
    const k = await ask(`Close ${NAMES[id]}?`, `${NAMES[id]} is not responding and may have unsaved changes. Close anyway and lose the changes made since the last save or autosave?`,
      [{ key: 'close', label: 'Close Without Saving' }, { key: 'cancel', label: 'Cancel', primary: true }]);
    if (k !== 'close') return false;
  } else if (dirty.length) {
    const what = dirty.length === 1 ? dirty[0] : `${dirty.length} files`;
    const k = await ask(`Close ${NAMES[id]}?`, `${what} has changes that are not saved. Closing the tab loses them.`,
      [{ key: 'close', label: 'Close Without Saving' }, { key: 'cancel', label: 'Cancel', primary: true }]);
    if (k !== 'close') return false;
  }
  f.program?.recovery?.('discard');
  f.el.remove();
  frames.delete(id);
  const i = state.tabs.indexOf(id);
  state.tabs = state.tabs.filter((t) => t !== id);
  if (state.active === id) state.active = state.tabs[i] || state.tabs[i - 1] || 'home';
  show();
  push();
  return true;
}

function tabMenu(id, x, y) {
  if (!state.tabs.includes(id)) return false;
  const others = state.tabs.filter((t) => t !== id);
  const items = [
    { label: `Close ${NAMES[id]}`, action: () => close(id) },
    { label: 'Close Other Tabs', disabled: !others.length, action: async () => { for (const t of others) if (!(await close(t))) break; } },
  ];
  if (id !== 'jdcad') items.push({ sep: true }, { label: `Reload ${NAMES[id]}`, disabled: !frames.has(id), action: () => reload(id) });
  showMenu(items, { x, y });
  return true;
}
function reload(id) {
  const f = frames.get(id);
  if (!f) return;
  f.el.remove();
  frames.delete(id);
  frameOf(id);
  show();
  push();
}

/** A program's recent files (Home's tile, Ctrl+K): the ones this browser can open again, newest first. */
function recentOf(id) {
  const list = local.get(RECENT_KEY[id], []);
  return (Array.isArray(list) ? list : []).filter((r) => r && isWebPath(r.path)).map((r) => ({ path: r.path, name: r.name || String(r.path).split('/').pop(), time: Number(r.time) || 0 }));
}

// ───────────────────────────── Ctrl+K: the desktop's palette page in a frame ─────────────────────────────

const pal = { el: null, cb: null, ready: false, pending: null, program: 'home' };
const paletteBridge = {
  onShow(cb) {
    pal.cb = typeof cb === 'function' ? cb : null;
    if (pal.cb && pal.pending) { const d = pal.pending; pal.pending = null; pal.cb(d); }
  },
  run: (item) => runPaletteItem(item || {}),
  close: () => closePalette(),
  ready: () => { pal.ready = true; },
};
function paletteFrame() {
  if (pal.el) return pal.el;
  const el = document.createElement('iframe');
  el.className = 'web-palette';
  el.title = 'Command search';
  el.src = 'palette.html';
  document.body.append(el);
  pal.el = el;
  // a click outside the palette closes it, in the hub page or in a program's frame (the desktop's palette closes when it
  // loses focus: the same here)
  document.addEventListener('pointerdown', (e) => { if (state.palShown && e.target !== el) closePalette(); }, true);
  el.addEventListener('load', () => {
    // (the first Ctrl+K: the page came after the palette was asked for)
    if (state.palShown) try { el.contentWindow.focus(); el.contentDocument.querySelector('input')?.focus(); } catch { /* */ }
    try { el.contentWindow.addEventListener('blur', () => { if (state.palShown) setTimeout(() => { if (state.palShown && document.activeElement !== el) closePalette({ focus: false }); }, 0); }); } catch { /* */ }
  });
  return el;
}
async function openPalette() {
  if (state.palShown) { closePalette(); return true; }
  const program = state.active;
  let commands = [];
  let note = '';
  const f = frames.get(program);
  if (f) {
    if (!f.program) note = `${NAMES[program]} is still starting: its commands are not listed`;
    else {
      try { commands = palette.cleanCommands(await f.program.palette({ kind: 'list' }), program); } catch (e) { note = `${NAMES[program]} did not answer (${e.message || e}): its commands are not listed`; }
    }
  }
  const files = {};
  for (const id of ['jdcad', 'jdpdf', 'takeoff']) files[id] = recentOf(id).slice(0, 6);
  const data = {
    program, programName: program === 'home' ? '' : NAMES[program] || '', commands,
    programs: palette.programEntries(hubState().programs, program), files: palette.fileEntries(files, NAMES),
    recent: prefs.palette.recent?.[program] || [], note,
  };
  pal.program = program;
  const el = paletteFrame();
  state.palShown = true;
  el.classList.add('on');
  // where the desktop puts it: near the top, centred (palette.cjs paletteBounds)
  const b = palette.paletteBounds({ width: innerWidth, height: innerHeight }, 34);
  Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.width}px`, height: `${b.height}px` });
  if (pal.cb) pal.cb(data); else pal.pending = data;
  setTimeout(() => { try { el.contentWindow.focus(); el.contentDocument?.querySelector('input')?.focus(); } catch { /* */ } }, 0);
  push();
  return true;
}
function closePalette({ focus = true } = {}) {
  if (!state.palShown) return;
  state.palShown = false;
  pal.el?.classList.remove('on');
  if (focus) { const f = frames.get(state.active); try { f?.el.contentWindow?.focus(); } catch { /* */ } }
  push();
}
async function runPaletteItem(item) {
  const kind = String(item.kind || '');
  if (kind === 'program') {
    closePalette({ focus: false });
    if (item.id === 'home') activate('home');
    else await open(String(item.id));
    return { ok: true };
  }
  if (kind === 'file') {
    closePalette({ focus: false });
    try { await open(String(item.program || ''), { file: String(item.id || '') }); return { ok: true }; } catch (e) { return { ok: false, reason: String(e.message || e) }; }
  }
  if (kind !== 'command') return { ok: false, reason: 'Nothing to run' };
  const program = pal.program;
  const f = frames.get(program);
  if (!f?.program || state.active !== program) return { ok: false, reason: 'That program is not showing any more' };
  closePalette();
  let res;
  try { res = await f.program.palette({ kind: 'run', id: String(item.id || ''), ws: String(item.ws || '') }); } catch (e) { res = { ok: false, reason: String(e.message || e) }; }
  res = res && typeof res === 'object' ? res : { ok: true };
  if (res.ok !== false && item.key) { prefs.palette = palette.rememberPick(prefs.palette, program, String(item.key)); savePrefs(); }
  return res;
}

// ───────────────────────────── Help: the desktop's page in a frame (electron/helpdock.cjs's places) ─────────────────────────────

const help = { el: null, cb: null, ready: false, pending: null, shownOnce: false };
const helpBridge = {
  onShow(cb) {
    help.cb = typeof cb === 'function' ? cb : null;
    if (help.cb && help.pending) { const d = help.pending; help.pending = null; help.cb(d); }
  },
  setMode: async (mode) => setHelpMode(String(mode)),
  showMe: (program, id) => helpShowMe(String(program || ''), String(id || '')),
  context: (program) => helpContext(String(program || '')),
  openLink: async (url) => { if (/^https:\/\//.test(String(url))) window.open(String(url), '_blank', 'noopener'); return true; },
  ready: () => { help.ready = true; },
};
function helpFrame() {
  if (help.el) return help.el;
  const el = document.createElement('iframe');
  el.className = 'web-help';
  el.title = 'Help';
  el.src = 'help/index.html';
  el.addEventListener('load', () => { try { bindKeys(el.contentWindow); } catch { /* */ } applyTheme(); });
  document.body.append(el);
  help.el = el;
  return el;
}
function placeHelp() {
  const el = help.el;
  const docked = state.help === 'panel';
  views().classList.toggle('help-docked', docked);
  document.documentElement.style.setProperty('--help-w', `${docked ? helpdock.panelWidth(innerWidth) : 0}px`);
  if (!el) return;
  el.classList.toggle('on', state.help === 'panel' || (state.help === 'center' && state.active === 'help'));
  el.classList.toggle('panel', docked);
  el.classList.toggle('center', state.help === 'center');
  el.style.width = docked ? `${helpdock.panelWidth(innerWidth)}px` : '';
}
addEventListener('resize', () => { if (state.help === 'panel') { placeHelp(); push(); } });
function setHelpMode(mode) {
  if (!helpdock.MODES.has(mode)) return false;
  if (mode !== 'off') helpFrame();
  state.help = mode;
  if (mode === 'center') { if (state.active !== 'help') state.helpBehind = state.active; state.active = 'help'; }
  else if (state.active === 'help') state.active = state.helpBehind === 'home' || state.tabs.includes(state.helpBehind) ? state.helpBehind : 'home';
  show();
  push();
  if (mode !== 'off') setTimeout(() => { try { help.el.contentWindow.focus(); } catch { /* */ } }, 0);
  return true;
}
async function programContext(program) {
  const f = frames.get(program);
  if (!f?.program) return null;
  try { return helpdock.cleanContext(await f.program.palette({ kind: 'help-context' })); } catch { return null; }
}
async function openHelp(opts = {}) {
  const o = helpdock.cleanOpen(opts);
  if (o.mode === 'toggle' && state.help === 'panel') return setHelpMode('off');
  const mode = o.mode === 'center' ? 'center' : 'panel';
  const program = state.active === 'help' ? state.helpBehind : state.active;
  const ctx = program && program !== 'home' ? await programContext(program) : null;
  setHelpMode(mode);
  const data = {
    mode, program: program === 'home' ? '' : program, area: ctx?.area || '', hover: o.mode === 'toggle' || o.topic || o.list ? null : ctx?.hover || null,
    topic: o.topic, list: o.list, query: o.query, keep: o.mode === 'toggle' && !o.topic && !o.list && help.ready && help.shownOnce,
  };
  help.shownOnce = true;
  if (help.cb) help.cb(data); else help.pending = data;
  return true;
}
async function helpShowMe(program, id) {
  if (!NAMES[program]) return { ok: false, reason: program === 'jductcam' ? 'AlmostCAM is in the AlmostCAD desktop suite' : 'Show me does not know that program' };
  if (state.help === 'center') setHelpMode('panel');
  await open(program);
  const prog = await frameOf(program).ready;
  if (!prog) return { ok: false, reason: `${NAMES[program]} did not start` };
  try { frames.get(program).el.contentWindow.focus(); } catch { /* */ }
  let r;
  try { r = helpdock.cleanShowReply(await prog.palette({ kind: 'help-show', id })); } catch (e) { r = { ok: false, reason: String(e.message || e) }; }
  refreshHelp(program);
  return r;
}
async function refreshHelp(program) {
  if (state.help !== 'panel' || !help.cb) return;
  const ctx = program && program !== 'home' ? await programContext(program) : null;
  if (state.help === 'panel') help.cb({ mode: 'panel', program: program === 'home' ? '' : program, area: ctx?.area || '', hover: null, keep: true });
}
async function helpContext(program) {
  const c = state.tabs.includes(program) ? await programContext(program) : null;
  return { active: state.active === 'help' ? state.helpBehind : state.active, program, open: state.tabs.includes(program), ...(c || { recent: [], now: Date.now() }) };
}

// ───────────────────────────── keys, theme, leaving ─────────────────────────────

/** Ctrl+K (the palette) and Ctrl+Tab / Ctrl+Shift+Tab (the next tab; a browser may keep Ctrl+Tab for its own tabs), in the hub page and in every program's frame. */
function bindKeys(win) {
  if (!win || win.__almostKeys) return;
  win.__almostKeys = true;
  // a click in a program's frame closes the hub's menu and the palette (they are the hub page's: its own clicks close them)
  if (win !== window) win.addEventListener('pointerdown', () => { closeMenus(); if (state.palShown) closePalette({ focus: false }); }, true);
  win.addEventListener('keydown', (e) => {
    // F1: Help beside the work, on what the pointer is over (Help's own frame keeps its F1)
    if (e.key === 'F1' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      if (win !== help.el?.contentWindow) openHelp({ mode: 'panel' });
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'k' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); openPalette(); return; }
    if (k === 'tab') {
      e.preventDefault();
      const order = ['home', ...helpdock.tabOrder(state.tabs, state.help)];
      const i = Math.max(0, order.indexOf(state.active));
      const next = order[(i + (e.shiftKey ? order.length - 1 : 1)) % order.length];
      if (next === 'home' || next === 'help') activate(next); else open(next);
    }
  }, true);
}

/** AlmostCAD's Theme (Preferences: Dark, Light or the device's) for the hub and every program, as on the desktop. */
function applyTheme() {
  const pref = local.get('jdcad.prefs', {})?.theme;
  const mode = pref === 'dark' || pref === 'light' ? pref : (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.dataset.theme = mode;
  try { if (help.el?.contentDocument?.documentElement) help.el.contentDocument.documentElement.dataset.theme = mode; } catch { /* */ }
  for (const [id, f] of frames) {
    if (id === 'jdcad') continue; // AlmostCAD sets its own
    try { if (f.el.contentDocument?.documentElement) f.el.contentDocument.documentElement.dataset.theme = mode; } catch { /* */ }
  }
}

// a recovery copy of every program's unsaved work when the page is put away or left; a warning before it is left
addEventListener('pagehide', () => { for (const f of frames.values()) f.program?.recovery?.('now'); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') for (const f of frames.values()) f.program?.recovery?.('now'); });
addEventListener('beforeunload', (e) => {
  for (const f of frames.values()) {
    let dirty = [];
    try { const d = f.program?.dirtyNames?.(); dirty = Array.isArray(d) ? d : []; } catch { /* */ }
    if (dirty.length) { e.preventDefault(); e.returnValue = ''; return; }
  }
});
// tab tips and the page title follow what each program has open; Home's recent lists follow what was opened
setInterval(() => {
  let changed = false;
  for (const f of frames.values()) {
    let t = '';
    try { t = f.el.contentDocument?.title || ''; } catch { /* */ }
    if (t !== f.title) { f.title = t; changed = true; }
  }
  const stamp = JSON.stringify(Object.values(RECENT_KEY).map((k) => localStorage.getItem(k)));
  if (stamp !== state.recentKey) { state.recentKey = stamp; state.recentStamp += 1; changed = true; }
  if (changed) push();
}, 1000);
addEventListener('storage', (e) => { if (e.key === 'jdcad.prefs') applyTheme(); });
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', applyTheme);
bindKeys(window);
applyTheme();

// the offline copy (sw.js): the suite opens again with no connection once it has been used
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* runs without it */ });
  // (0.84.0) the offline copy could not fetch one of the suite's files: has the sign-in run out?
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.almost === 'cannot-fetch') checkSignIn('cannot-fetch'); });
  navigator.serviceWorker.startMessages?.();
  // (0.84.0) what the pages loaded before the offline copy was in charge (a first visit: the hub page itself, its
  // scripts and styles, a program opened by then) is fetched again through it, so it is kept too and the suite opens
  // with no connection after the first visit; again when a new version's copy takes over
  navigator.serviceWorker.addEventListener('controllerchange', keepWhatLoaded);
}
/** Asks the offline copy for each file of this site the hub and its programs' pages have loaded (it keeps them). */
function keepWhatLoaded() {
  const urls = new Set();
  for (const w of [window, ...[...frames.values()].map((f) => f.el.contentWindow)]) {
    try {
      urls.add(w.location.href.split('#')[0]);
      for (const e of w.performance.getEntriesByType('resource')) urls.add(e.name.split('#')[0]);
    } catch { /* not loaded yet */ }
  }
  for (const u of urls) {
    try { const x = new URL(u); if (x.origin !== location.origin || /\/signin\.txt$/.test(x.pathname)) continue; } catch { continue; }
    fetch(u, { credentials: 'same-origin' }).catch(() => { /* kept the next time it is used */ });
  }
}
// (0.84.0) the sign-in of a private site: checked again when the window is shown, every 15 minutes while it is, and
// when the tab Sign In Again opened says it is done (signed-in.html)
try { new BroadcastChannel('almostcad-signin').onmessage = (e) => { if (e.data?.signedIn) checkSignIn(); }; } catch { /* checked when shown */ }
addEventListener('focus', () => checkSignIn());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkSignIn(); });
setInterval(() => { if (document.visibilityState === 'visible') checkSignIn(); }, SIGNIN_EVERY);
setTimeout(() => checkSignIn(), 3000);

// ───────────────────────────── what the pages call ─────────────────────────────

window.__almostHub = {
  paletteBridge,
  helpBridge,
  /** A program's Help menu (AlmostCAD's ?): Help beside it, or the Help Center. */
  openHelp: (opts) => openHelp(opts && typeof opts === 'object' ? opts : {}),
  /** AlmostTakeoff's To AlmostCAD TAKEOFF: AlmostCAD opens (if it is not open), then the takeoff, its set under it. */
  async sendTakeoff({ name, json, set, wait, newDesign, shopDrawing } = {}) {
    await open('jdcad');
    const prog = await frameOf('jdcad').ready;
    if (!prog?.openTakeoff) return { ok: false, error: 'AlmostCAD did not start' };
    try {
      const r = await prog.openTakeoff({ name, json, set, opts: { wait: !!wait, newDesign: !!newDesign, shopDrawing: !!shopDrawing } });
      return { ok: true, items: r?.items, sheet: r?.sheet || null, ...(r?.queued ? { queued: r.queued } : {}), ...(r?.shopDrawing ? { shopDrawing: r.shopDrawing } : {}), ...(r?.cancelled ? { cancelled: true } : {}) };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  },
};

const off = { status: 'off', version: '', percent: 0, message: 'The web version is always the newest' };
window.jdhub = Object.freeze({
  web: true,
  state: async () => hubState(),
  onState(cb) { if (typeof cb !== 'function') throw new TypeError('onState: callback required'); listeners.add(cb); return () => listeners.delete(cb); },
  open: (id, opts) => open(String(id), opts && typeof opts === 'object' ? opts : {}),
  home: async () => { activate('home'); return true; },
  palette: async () => openPalette(),
  help: async (o) => {
    const mode = String(o?.mode || 'toggle');
    if (mode === 'off') return setHelpMode('off');
    if (mode === 'tab') { if (state.help === 'center') activate('help'); else await openHelp({ mode: 'center' }); return true; }
    if (o?.topic || o?.list) return openHelp({ mode: 'center', topic: o.topic, list: o.list });
    return openHelp({ mode });
  },
  close: (id) => close(String(id)),
  tabMenu: async (id, x, y) => tabMenu(String(id), Number(x) || 0, Number(y) || 0),
  recent: async (id) => recentOf(String(id)).slice(0, 4),
  // Home's lists: every program's recent files together (the browser has no folders to add and no sends to AlmostCAM)
  recentAll: async () => ['jdcad', 'takeoff', 'jdpdf'].flatMap((id) => recentOf(id).slice(0, 30).map((r) => ({ ...r, program: id }))).sort((a, b) => b.time - a.time).slice(0, 60),
  activity: async () => ({ sends: [] }),
  // New Design and Preferences: the program's own command, as Ctrl+K runs it
  run: async (program, id) => {
    if (!(program === 'jdcad' && ['file.new', 'prefs'].includes(id))) throw new Error('Home cannot run that command');
    await open('jdcad');
    const f = frames.get('jdcad');
    const prog = await f?.ready;
    if (!prog?.palette) throw new Error('AlmostCAD did not start');
    return prog.palette({ kind: 'run', id, ws: '' });
  },
  setPref: async (key, value) => {
    if (key !== 'showHome') throw new Error(`unknown hub setting "${key}"`);
    prefs.showHome = !!value;
    savePrefs();
    push();
    return { showHome: prefs.showHome };
  },
  pickJductcam: async () => { throw new Error('AlmostCAM is in the AlmostCAD desktop suite'); },
  retry: async () => false,
  updateCheck: async () => off,
  updateInstall: async () => false,
  updateLater: async () => false,
  updateSeen: async () => false,
  ready: () => {
    // Home first unless it is turned off: then AlmostCAD (the desktop opens AlmostCAD at start)
    if (prefs.showHome === false) open('jdcad');
  },
});
