// JDcad hub page (app://jdcad/hub.html): the tab strip across the top of the window and Home, where a program is chosen.
// Each program runs in its own page under the strip (electron/main.cjs places them); this page draws the strip, Home,
// and what a tab shows before its program's own screen can (JDuctCAM starting, not found, could not start).
// window.jdhub (electron/hub-preload.cjs) is the only way out of this page.
import { h, iconEl, toast, showMenu } from '../ui/dom.js';
import { checkWords } from '../core/updatefeed.js';
import { showLicenses } from '../ui/licenses.js';
import { whenWords, dayLabel, buildActivity, filterFiles } from './homedata.js';

const bridge = window.jdhub;
// the web version (src/web/webhub.js stands in for the desktop's main process): no updates to check, no AlmostCAM
const WEB = !!bridge.web;
/** The hub's calls; a refused one says why, the way JDcad's pages do (a toast). (The bridge object is frozen.) */
const hub = {};
for (const [k, f] of Object.entries(bridge)) {
  hub[k] = typeof f !== 'function' ? f : (...a) => {
    const r = f(...a);
    return r && typeof r.catch === 'function' ? r.catch((e) => { toast(String((e && e.message) || e), 'error', 6000); return null; }) : r;
  };
}

// ---------------------------------------------------------------- program art (line drawings in the logo's light)
const ACC = 'style="stroke: var(--accent)"';
const art = (body) => `<svg viewBox="0 0 120 100" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${body}</svg>`;
const ART = {
  // a part standing on its base plate, a hole in the plate
  jdcad: art('<path d="M18 62 L60 39 L102 62 L60 85 Z"/><path d="M18 62 V70 L60 93 L102 70 V62"/><path d="M60 85 V93"/>'
    + '<path d="M36 52 V21 L60 8 L84 21 V52"/><path d="M36 21 L60 34 L84 21"/><path d="M60 34 V65"/>'
    + `<ellipse cx="76" cy="68" rx="9" ry="5" ${ACC}/>`),
  // a square elbow and its seam lines
  jductcam: art('<path d="M12 28 H44 V58 H12 Z"/><path d="M44 28 C72 28 88 44 88 72 H58 C58 64 52 58 44 58"/><path d="M58 72 V92 H88 V72"/>'
    + '<path d="M12 28 L22 20 H54 C84 20 98 38 98 66 L88 72"/><path d="M98 66 V86 L88 92"/>'
    + `<path d="M20 38 H36 M20 47 H36" ${ACC}/>`),
  // a drawing sheet with its title block, a duct run, and the line that reads it
  takeoff: art('<rect x="12" y="12" width="96" height="74" rx="2"/><path d="M86 12 V86 M86 66 H108"/>'
    + '<path d="M22 28 H66 V50 H46 V72"/><path d="M22 34 H60 V56 H40 V72"/>'
    + `<path d="M6 44 H114" stroke-width="2.4" ${ACC}/>`),
  // a page with its corner folded, two lines of text, a revision cloud, a dimension under it
  jdpdf: art('<path d="M34 6 H78 L96 24 V92 H34 Z"/><path d="M78 6 V24 H96"/><path d="M44 38 H84 M44 47 H74"/>'
    + '<path d="M47 66 c-4 -6 4 -11 8 -7 c2 -6 10 -6 11 0 c5 -3 11 1 9 7 c6 1 6 9 0 10 c1 6 -6 9 -10 5 c-3 5 -11 4 -12 -1 c-6 2 -10 -5 -6 -9 z" style="stroke: var(--red)"/>'
    + `<path d="M26 99 H104 M26 95 V103 M104 95 V103" ${ACC}/>`),
  // a pen path through three anchor points (one with its handle out), and a hole drawn as a circle
  jdvector: art('<path d="M14 80 C14 40 46 24 70 24 S104 50 104 72"/><path d="M14 80 L30 62"/>'
    + '<rect x="10" y="76" width="8" height="8"/><rect x="66" y="20" width="8" height="8"/><rect x="100" y="68" width="8" height="8"/>'
    + '<circle cx="30" cy="62" r="2.6"/>'
    + `<circle cx="66" cy="62" r="11" ${ACC}/>`),
};
const artEl = (id) => h('div', { class: 'tile-art', html: ART[id] || '' });

// ---------------------------------------------------------------- the page
let state = { active: 'home', tabs: [], programs: [], prefs: { showHome: true }, version: '' };
const prog = (id) => state.programs.find((p) => p.id === id) || { id, name: id, status: '', text: '' };
const dot = (status) => h('span', { class: `jd-dot${status && status !== 'soon' ? ` ${status}` : ''}` });

const root = document.getElementById('hub');
const homeBtn = h('button', { class: 'ab-btn hub-home', title: 'Home: choose a program' }, h('img', { src: 'brand/swirl-64.png', alt: 'Home' }));
const tablist = h('div', { class: 'hub-tablist', role: 'tablist' });
const newBtn = h('button', { class: 'ab-btn icon-only hub-new', title: 'Open another program' }, iconEl('plus'));
// the command palette (Ctrl+K anywhere): find a command of the program showing, switch programs, open a recent file
const findBtn = h('button', { class: 'ab-btn icon-only hub-find', title: 'Search Commands (Ctrl+K)', 'aria-label': 'Search Commands' }, iconEl('search'));
// a new version downloading or ready: Home shows what to do about it
const updDot = h('span', { class: 'jd-dot' });
const updBtn = h('button', { class: 'ab-btn icon-only hub-upd', hidden: true }, iconEl('update'), updDot);
// Help (F1 anywhere): beside your work, on what you are doing; its own tab as the Help Center
const helpBtn = h('button', { class: 'ab-btn icon-only hub-help', title: 'Help (F1)', 'aria-label': 'Help' }, iconEl('help'));
const strip = h('div', { class: 'hub-strip' }, homeBtn, tablist, newBtn, findBtn, helpBtn, updBtn);
helpBtn.onclick = () => hub.help({ mode: 'toggle' });
homeBtn.onclick = () => hub.home();
newBtn.onclick = () => hub.home();
findBtn.onclick = () => hub.palette();
updBtn.onclick = () => hub.home();

// Home: header (breadcrumb, search, Import / Open / New), the rail (folders, programs, settings), the Start cards and the
// file list in the middle, Activity / What's New / Walkthroughs on the right. Folders and file dialogs are the desktop's
// (no file system in the browser): the web version hides them and keeps the rest.
const ALL = 'recent'; // the folder choice for "All recent files"
const homeData = { folder: ALL, q: '', recent: [], folders: [], sends: [], news: null, walks: [], seq: 0 };

const showHomeChk = h('input', { type: 'checkbox' });
showHomeChk.onchange = () => hub.setPref('showHome', showHomeChk.checked);
const versionEl = h('span');
const checkBtn = h('button', { class: 'btn small' }, 'Check for Updates');
// the update banner: a new version downloading, ready to install, or just installed (What's New)
const updBanner = h('section', { class: 'upd-banner', role: 'status', 'aria-live': 'polite', hidden: true });

/** A command of a program (New Design, Preferences): a refusal says why, the way every Home call does. */
async function runCommand(program, id) {
  const r = await hub.run(program, id);
  if (r && r.ok === false && r.reason) toast(String(r.reason), 'error', 6000);
}
/** A file picked in the dialog opens in its program (the main process opens it). */
const pickFile = (kind) => hub.pickFile(kind);

const crumbNow = h('span', { class: 'home-crumb-now' });
const searchInput = h('input', { type: 'search', class: 'home-search-input', placeholder: 'Search files', 'aria-label': 'Search files', autocomplete: 'off', spellcheck: 'false' });
searchInput.oninput = () => { homeData.q = searchInput.value; renderFiles(); };
const importBtn = h('button', { class: 'btn', title: 'Bring in a CAD model, mesh or drawing file' }, 'Import');
const openBtn = h('button', { class: 'btn', title: 'Open a file in the program that reads it' }, 'Open');
const homeNewBtn = h('button', { class: 'btn primary', 'aria-haspopup': 'menu' }, 'New', iconEl('caret-down'));
importBtn.onclick = () => pickFile('import');
openBtn.onclick = () => pickFile('open');
homeNewBtn.onclick = () => {
  const has = (id) => state.programs.some((p) => p.id === id);
  showMenu([
    { label: 'New Design', icon: 'new-design', action: () => runCommand('jdcad', 'file.new') },
    has('takeoff') ? { label: 'New Takeoff', icon: 'app-takeoff', action: () => hub.open('takeoff') } : null,
    has('jdvector') ? { label: 'New Vector Drawing', icon: 'app-jdvector', action: () => hub.open('jdvector') } : null,
  ], { anchor: homeNewBtn, align: 'right' });
};
if (WEB) { importBtn.hidden = true; openBtn.hidden = true; }

const homeBar = h('header', { class: 'home-bar' },
  h('nav', { class: 'home-crumbs', 'aria-label': 'Where you are' },
    h('img', { class: 'home-logo', src: 'brand/swirl-64.png', alt: '' }),
    h('span', { class: 'home-crumb-app' }, 'AlmostCAD'), h('span', { class: 'home-crumb-sep', 'aria-hidden': 'true' }, '/'),
    h('span', { class: 'home-crumb-dim' }, 'Home'), h('span', { class: 'home-crumb-sep', 'aria-hidden': 'true' }, '/'), crumbNow),
  h('div', { class: 'home-bar-gap' }),
  h('label', { class: 'home-search' }, iconEl('search'), searchInput),
  h('div', { class: 'btn-row home-bar-btns' }, importBtn, openBtn, homeNewBtn));

const railFolders = h('div', { class: 'home-nav-list' });
const railPrograms = h('div', { class: 'home-nav-list' });
const railBottom = h('div', { class: 'home-rail-bottom' });
const rail = h('nav', { class: 'home-rail', 'aria-label': 'Folders and programs' },
  h('div', { class: 'home-nav-head' }, 'FOLDERS'), railFolders,
  h('div', { class: 'home-nav-head' }, 'PROGRAMS'), railPrograms, h('div', { class: 'home-rail-gap' }), railBottom);

const startRow = h('section', { class: 'home-start', 'aria-label': 'Start new' });
const listTitle = h('h1', { class: 'home-title' });
const listNote = h('span', { class: 'home-note' });
const listRemove = h('button', { class: 'btn small', hidden: true }, 'Remove Folder');
listRemove.onclick = () => removeFolder(homeData.folder);
const fileList = h('ul', { class: 'home-files' });
const main = h('main', { class: 'home-main' }, updBanner, startRow,
  h('div', { class: 'home-list-head' }, listTitle, h('div', { class: 'home-list-tools' }, listNote, listRemove)), fileList);

const sideActivity = h('section', { class: 'home-card', 'aria-label': 'Activity' });
const sideNews = h('section', { class: 'home-card', 'aria-label': "What's New", hidden: true });
const sideWalks = h('section', { class: 'home-card', 'aria-label': 'Walkthroughs', hidden: true });
const side = h('aside', { class: 'home-side' }, sideActivity, sideNews, sideWalks);

// Home is dark in both themes: the logo picture sits on black
const home = h('section', { id: 'hub-home', class: 'hub-pane', dataset: { theme: 'dark' } }, homeBar, h('div', { class: 'home-body' }, rail, main, side));

const navRow = ({ icon, label, count, active, title, dot, key, program, onclick, onmenu }) => {
  const b = h('button', { class: `home-nav-row${active ? ' current' : ''}`, title: title || null, 'aria-current': active ? 'true' : null, dataset: program ? { program } : null },
    dot !== undefined ? h('span', { class: 'home-nav-ico' }, h('span', { class: `jd-dot${dot ? ' on' : ''}` })) : h('span', { class: 'home-nav-ico' }, iconEl(icon)),
    h('span', { class: 'home-nav-label' }, label), count !== undefined ? h('span', { class: 'home-nav-count' }, String(count)) : null, key ? h('span', { class: 'home-nav-key' }, key) : null);
  b.onclick = onclick;
  if (onmenu) b.oncontextmenu = (e) => { e.preventDefault(); onmenu(e); };
  return b;
};

async function removeFolder(path) {
  await hub.removeFolder(path);
  if (homeData.folder === path) homeData.folder = ALL;
  refreshHome();
}

let railKey = '';
function renderRail() {
  const folderBits = homeData.folders.map((f) => `${f.path}:${f.ok ? f.files.length : 'x'}`).join('|');
  const progBits = state.programs.map((p) => `${p.id}:${p.open ? 1 : 0}:${p.text}`).join('|');
  const key = `${homeData.folder}#${folderBits}#${progBits}#${state.version}`;
  if (key === railKey) return;
  railKey = key;
  railFolders.replaceChildren(
    navRow({ icon: 'home', label: 'All recent files', active: homeData.folder === ALL, onclick: () => selectFolder(ALL) }),
    ...homeData.folders.map((f) => navRow({
      icon: 'folder', label: f.name, count: f.ok ? f.files.length : '-', active: homeData.folder === f.path, title: f.path, onclick: () => selectFolder(f.path),
      onmenu: (e) => showMenu([{ label: 'Remove Folder', icon: 'trash', action: () => removeFolder(f.path) }], { x: e.clientX, y: e.clientY }),
    })),
    WEB ? null : navRow({ icon: 'plus', label: 'Add a Folder', onclick: async () => { const p = await hub.addFolder(); if (p) { homeData.folder = p; await refreshHome(); } } }));
  railPrograms.replaceChildren(...state.programs.map((p) => navRow({
    label: p.name, program: p.id, dot: p.open, title: p.text ? `${p.name}: ${p.text}` : p.name, onclick: () => hub.open(p.id), key: p.open ? 'Open' : undefined,
  })));
  railBottom.replaceChildren(
    h('div', { class: 'home-nav-rule' }),
    navRow({ icon: 'gear', label: 'Preferences…', key: 'Ctrl+,', onclick: () => runCommand('jdcad', 'prefs') }),
    navRow({ icon: 'help', label: 'Help Center', key: 'F1', onclick: () => hub.help({ mode: 'tab' }) }),
    navRow({ icon: 'info', label: 'Open-source licenses', onclick: () => showLicenses() }),
    h('div', { class: 'home-ver' }, versionEl, WEB ? null : checkBtn),
    h('label', { class: 'chk home-chk' }, showHomeChk, h('span', null, 'Show this screen when AlmostCAD starts')));
}

function selectFolder(id) {
  homeData.folder = id;
  homeData.q = '';
  searchInput.value = '';
  railKey = '';
  renderRail();
  renderFiles();
  if (id !== ALL) refreshHome(); // a folder is listed again each time it is chosen
}

let startKey = '';
function renderStart() {
  const cards = [
    { id: 'jdcad', icon: 'app-jdcad', name: 'New Design', sub: 'A new part, in inches', go: () => runCommand('jdcad', 'file.new'), lead: true },
    { id: 'takeoff', icon: 'app-takeoff', name: 'New Takeoff', sub: 'From a drawing set', go: () => hub.open('takeoff') },
    { id: 'jdpdf', icon: 'app-jdpdf', name: 'Open a PDF', sub: 'Mark up and measure', go: () => (WEB ? hub.open('jdpdf') : pickFile('pdf')) },
    { id: 'jdvector', icon: 'app-jdvector', name: 'New Vector Drawing', sub: 'DXF with true arcs', go: () => hub.open('jdvector') },
    { id: 'jductcam', icon: 'app-jductcam', name: 'AlmostCAM', sub: 'Nest and cut a job', go: () => hub.open('jductcam') },
  ].filter((c) => state.programs.some((p) => p.id === c.id));
  const key = cards.map((c) => c.id).join();
  if (key === startKey) return;
  startKey = key;
  startRow.replaceChildren(...cards.map((c) => {
    const b = h('button', { class: `home-card-btn${c.lead ? ' lead' : ''}`, dataset: { start: c.id } },
      h('span', { class: 'home-card-ico' }, iconEl(c.icon)), h('span', { class: 'home-card-name' }, c.name), h('span', { class: 'home-card-sub' }, c.sub));
    b.onclick = c.go;
    return b;
  }));
}

/** The files the list shows now: every program's recent files, or one folder's. */
function currentFiles() {
  const now = Date.now();
  if (homeData.folder === ALL) return { label: 'All recent files', files: homeData.recent.map((r) => ({ ...r, when: `Opened ${whenWords(r.time, now)}`.trim() })), note: 'Sorted by last opened', empty: 'Nothing opened yet. Start something above, or add a folder' };
  const f = homeData.folders.find((x) => x.path === homeData.folder);
  if (!f) return { label: 'All recent files', files: [], note: '', empty: '' };
  if (!f.ok) return { label: f.name, folder: f, files: [], note: '', empty: f.error === 'missing' ? 'This folder is not on this PC anymore' : 'This folder could not be read' };
  return { label: f.name, folder: f, files: f.files.map((x) => ({ ...x, when: `Modified ${whenWords(x.time, now)}`.trim() })), note: f.capped ? `Newest ${f.files.length} files` : 'Sorted by last modified', empty: 'No files here that AlmostCAD opens' };
}

function renderFiles() {
  const cur = currentFiles();
  crumbNow.textContent = cur.label;
  listTitle.textContent = cur.label;
  searchInput.placeholder = `Search ${cur.label === 'All recent files' ? 'files' : cur.label}`;
  searchInput.setAttribute('aria-label', searchInput.placeholder);
  listNote.textContent = cur.note;
  listRemove.hidden = !cur.folder;
  const shown = filterFiles(cur.files, homeData.q);
  if (!shown.length) {
    fileList.replaceChildren(h('li', { class: 'home-empty' }, cur.files.length ? 'No file has that in its name' : cur.empty));
    return;
  }
  fileList.replaceChildren(...shown.map((f) => {
    const b = h('button', { class: 'home-file', title: f.path, dataset: { program: f.program } },
      h('span', { class: 'home-thumb' }, iconEl(`app-${f.program}`)),
      h('span', { class: 'home-file-text' }, h('span', { class: 'home-file-name' }, f.name), h('span', { class: 'home-file-sub' }, f.when)),
      h('span', { class: 'home-badge' }, prog(f.program).name));
    b.onclick = () => hub.open(f.program, { file: f.path });
    return h('li', null, b);
  }));
}

const link = (text, fn) => { const b = h('button', { class: 'home-link' }, text); b.onclick = fn; return b; };

function renderSide() {
  const now = Date.now();
  const events = buildActivity(homeData.recent, homeData.sends, { now, nameOf: (id) => prog(id).name });
  const rows = [];
  let last = '';
  for (const ev of events) {
    const day = dayLabel(ev.time, now);
    if (day !== last) { rows.push(h('div', { class: 'home-nav-head home-day' }, day)); last = day; }
    const body = [h('span', { class: `home-dot ${ev.kind}`, 'aria-hidden': 'true' }), h('span', { class: 'home-ev-text' }, h('span', null, ev.text), h('span', { class: 'home-file-sub' }, ev.sub))];
    if (ev.path) { const b = h('button', { class: 'home-ev', title: ev.path }, ...body); b.onclick = () => hub.open(ev.program, { file: ev.path }); rows.push(b); } else rows.push(h('div', { class: 'home-ev' }, ...body));
  }
  sideActivity.replaceChildren(h('h2', null, 'Activity'), ...(rows.length ? rows : [h('div', { class: 'home-empty' }, 'Nothing yet. Files you open or save show up here')]));
  const n = homeData.news;
  sideNews.hidden = !n;
  if (n) sideNews.replaceChildren(h('h2', null, `What's New in ${n.version}`), ...n.lines.map((l) => h('p', { class: 'home-news-line' }, l)), link("Read All of What's New", () => hub.help({ list: 'whatsnew' })));
  sideWalks.hidden = !homeData.walks.length;
  if (homeData.walks.length) sideWalks.replaceChildren(h('h2', null, 'Walkthroughs'), ...homeData.walks.slice(0, 4).map((w) => link(w.title, () => hub.help({ topic: w.id }))), link('All Walkthroughs', () => hub.help({ list: 'walkthroughs' })));
}

/** Reads what Home lists again (each visit to Home, and while Home shows when a program adds a file). */
async function refreshHome() {
  const seq = ++homeData.seq;
  const [recent, act, folders] = await Promise.all([hub.recentAll(), hub.activity(), WEB ? [] : hub.folders()]);
  if (seq !== homeData.seq) return; // a newer read is on its way
  homeData.recent = recent || [];
  homeData.sends = (act && act.sends) || [];
  homeData.folders = folders || [];
  if (homeData.folder !== ALL && !homeData.folders.some((f) => f.path === homeData.folder)) homeData.folder = ALL;
  railKey = '';
  renderRail();
  renderFiles();
  renderSide();
}

/** What's New for the running version and the walkthroughs: small lists written when Help was built (help/home.json). */
async function loadNews() {
  try {
    const r = await fetch('help/home.json');
    const j = await r.json();
    homeData.news = (j.whatsnew || []).find((v) => v.version === state.version && v.lines.length) || null;
    homeData.walks = Array.isArray(j.walkthroughs) ? j.walkthroughs : [];
    renderSide();
  } catch { /* no lists: those cards stay hidden */ }
}

// a program's tab before its own screen shows
const wait = h('section', { id: 'hub-wait', class: 'hub-pane' });

const body = h('div', { id: 'hub-body' }, home, wait);
root.append(strip, body);

/** A tab's tip: the program and what it has open ("JDcad: Roof curb*"), without the program's own name at the end. */
const tabTip = (p) => {
  const doc = String(p.title || '').replace(/\s+-\s+(AlmostCAD|AlmostPDF|AlmostVector|AlmostCAM|AlmostTakeoff|JDcad|JD PDF|JDuctCAM|JD Takeoff)\s*$/i, '').trim();
  return doc && doc !== p.name ? `${p.name}: ${doc}` : p.name;
};

/** The Help Center's tab (after the programs' tabs while it is open). */
function helpTab() {
  const on = state.active === 'help';
  const close = h('span', { class: 'dt-close', title: 'Close Help', role: 'button' }, iconEl('close'));
  const tab = h('div', { class: `doc-tab${on ? '' : ' inactive'}`, role: 'tab', 'aria-selected': on ? 'true' : 'false', title: 'Help Center', dataset: { program: 'help' } },
    iconEl('help', 'dt-ico'), h('span', { class: 'dt-name' }, 'Help'), close);
  tab.onclick = (e) => hub.help({ mode: e.target.closest('.dt-close') ? 'off' : 'tab' });
  tab.onauxclick = (e) => { if (e.button === 1) hub.help({ mode: 'off' }); };
  return tab;
}

function renderStrip() {
  homeBtn.classList.toggle('current', state.active === 'home');
  homeBtn.setAttribute('aria-pressed', state.active === 'home' ? 'true' : 'false');
  const hm = state.help?.mode || 'off';
  helpBtn.classList.toggle('current', hm === 'panel');
  helpBtn.setAttribute('aria-pressed', hm === 'panel' ? 'true' : 'false');
  // Home keeps clear of Help docked over its right side
  document.documentElement.style.setProperty('--help-w', `${hm === 'panel' ? state.help.width || 0 : 0}px`);
  tablist.replaceChildren(...[...state.tabs.map((id) => {
    const p = prog(id);
    const busy = p.status === 'busy' || p.status === 'warn' || p.status === 'off';
    const close = h('span', { class: 'dt-close', title: `Close ${p.name}`, role: 'button' }, iconEl('close'));
    const tab = h('div', {
      class: `doc-tab${state.active === id ? '' : ' inactive'}`, role: 'tab', 'aria-selected': state.active === id ? 'true' : 'false',
      title: tabTip(p), dataset: { program: id },
    }, iconEl(`app-${id}`, 'dt-ico'), h('span', { class: 'dt-name' }, busy ? dot(p.status) : null, p.name), close); // the dot leads the name, its own 6px apart
    tab.onclick = (e) => {
      if (e.target.closest('.dt-close')) hub.close(id);
      else hub.open(id);
    };
    tab.onauxclick = (e) => { if (e.button === 1) hub.close(id); }; // middle click closes, like a web browser
    tab.oncontextmenu = (e) => {
      e.preventDefault();
      hub.tabMenu(id, e.clientX, e.clientY);
    };
    return tab;
  }), ...(hm === 'center' ? [helpTab()] : [])]);
}

/** The waiting panel for the tab that shows (only JDuctCAM has one: its screen comes from its own server). */
let pickError = '';
function renderWait() {
  const id = state.active;
  const p = prog(id);
  const on = id === 'jductcam' && p.state !== 'running';
  wait.classList.toggle('on', on);
  if (!on) return;
  const box = h('div', { class: 'wait-box' }, artEl(id));
  const find = () => {
    const b = h('button', { class: 'btn' }, 'Find Folder…');
    b.onclick = () => {
      pickError = '';
      bridge.pickJductcam().catch((e) => { pickError = String((e && e.message) || e); renderWait(); });
    };
    return b;
  };
  const again = () => {
    const b = h('button', { class: 'btn' }, 'Try Again');
    b.onclick = () => { pickError = ''; hub.retry(id); };
    return b;
  };
  if (p.state === 'missing') {
    const f = find();
    f.classList.add('primary');
    box.append(h('div', { class: 'wait-title' }, 'AlmostCAM was not found on this PC'),
      h('div', { class: 'wait-msg' }, 'AlmostCAD looks for the folder with ductcam_ui.py in it (Desktop\\DuctCAM\\DuctCAM). Point to it once and AlmostCAD remembers it.'),
      h('div', { class: 'btn-row' }, f, again()));
  } else if (p.state === 'error') {
    const a = again();
    a.classList.add('primary');
    box.append(h('div', { class: 'wait-title' }, 'AlmostCAM could not start'),
      h('div', { class: 'wait-msg' }, p.detail || 'It did not answer.'),
      h('div', { class: 'wait-msg' }, 'Check that Python is installed, or start it with Start JDuctCAM.bat, then try again.'),
      h('div', { class: 'btn-row' }, a, find()));
  } else if (p.state === 'stopped') {
    const a = again();
    a.classList.add('primary');
    box.append(h('div', { class: 'wait-title' }, 'AlmostCAM stopped'),
      h('div', { class: 'wait-msg' }, p.detail || 'Its engine stopped.'),
      h('div', { class: 'wait-msg' }, 'Try Again starts it again.'),
      h('div', { class: 'btn-row' }, a));
  } else {
    box.append(h('div', { class: 'wait-title' }, 'Starting AlmostCAM…'),
      h('div', { class: 'wait-msg' }, 'Its engine runs on this PC. The first start takes a few seconds.'),
      h('div', { class: 'boot-bar' }, h('i')));
  }
  if (pickError) box.append(h('div', { class: 'fc-err wait-err' }, iconEl('error'), h('span', null, pickError)));
  wait.replaceChildren(box);
}

// ---------------------------------------------------------------- updates (electron/updates.cjs)
let notesOpen = false; // What's New pressed on a ready update
let installing = false;
let bannerKey = '';

/** What Check for Updates found, in a toast (the banner shows a ready update by itself). */
function checkResult(v) {
  const w = checkWords(v);
  if (w) toast(w.text, w.kind, w.ms);
}
checkBtn.onclick = async () => {
  checkBtn.disabled = true;
  try { checkResult(await hub.updateCheck()); } finally { checkBtn.disabled = false; }
};

function renderUpdate() {
  const u = state.update || { status: 'off' };
  // the strip's mark: downloading or ready (also while Remind Me Tomorrow hides the banner)
  const mark = u.status === 'downloading' || u.status === 'ready';
  updBtn.hidden = !mark;
  updDot.className = `jd-dot ${u.status === 'ready' ? 'on' : 'busy'}`;
  const tip = !mark ? '' : u.status === 'ready' ? `AlmostCAD ${u.version} is ready to install` : `Downloading AlmostCAD ${u.version} (${u.percent}%)`;
  if (tip) { updBtn.title = tip; updBtn.setAttribute('aria-label', tip); } else { updBtn.removeAttribute('title'); updBtn.removeAttribute('aria-label'); }
  // the banner on Home
  const kind = u.whatsNew ? 'after' : u.status === 'ready' && !u.snoozed ? 'ready' : u.status === 'downloading' ? 'downloading' : '';
  const key = `${kind}|${u.version}|${u.whatsNew?.version || ''}|${notesOpen}|${installing}`;
  updBanner.hidden = !kind;
  if (!kind) { bannerKey = ''; return; }
  if (kind === 'downloading' && bannerKey === key) {
    const fill = updBanner.querySelector('.boot-bar i');
    if (fill) fill.style.width = `${u.percent}%`;
    return;
  }
  bannerKey = key;
  const notesBox = (text) => h('div', { class: 'upd-notes' }, text || 'No notes came with this version.');
  const text = h('div', { class: 'upd-text' });
  const row = h('div', { class: 'btn-row upd-btns' });
  if (kind === 'after') {
    text.append(h('div', { class: 'upd-title' }, `AlmostCAD is updated to ${u.whatsNew.version}`), notesBox(u.whatsNew.notes));
    const ok = h('button', { class: 'btn primary' }, 'OK');
    ok.onclick = () => hub.updateSeen();
    row.append(ok);
  } else if (kind === 'ready') {
    text.append(h('div', { class: 'upd-title' }, `AlmostCAD ${u.version} is ready to install`),
      h('div', { class: 'upd-msg' }, 'AlmostCAD asks you to save your work, closes, updates and opens again. It takes about a minute.'));
    if (notesOpen) text.append(notesBox(u.notes));
    const go = h('button', { class: 'btn primary', disabled: installing || undefined }, 'Restart and Update');
    go.onclick = async () => {
      installing = true;
      renderUpdate();
      try { await hub.updateInstall(); } finally { installing = false; renderUpdate(); }
    };
    const later = h('button', { class: 'btn', disabled: installing || undefined }, 'Remind Me Tomorrow');
    later.onclick = () => hub.updateLater();
    const notes = h('button', { class: 'btn' }, notesOpen ? 'Hide Notes' : "What's New");
    notes.onclick = () => { notesOpen = !notesOpen; renderUpdate(); };
    row.append(go, later, notes);
  } else {
    const fill = h('i');
    fill.style.width = `${u.percent}%`;
    text.append(h('div', { class: 'upd-title' }, `Downloading AlmostCAD ${u.version}…`),
      h('div', { class: 'upd-msg' }, 'It downloads in the background. Keep working: AlmostCAD asks before it installs anything.'),
      h('div', { class: 'boot-bar' }, fill));
  }
  updBanner.replaceChildren(h('div', { class: 'upd-ico' }, iconEl('update')), h('div', { class: 'upd-body' }, text, row.childElementCount ? row : null));
}

let built = false;
function render(next) {
  const wasHome = state.active === 'home';
  const before = prog('jductcam').state;
  const recentBefore = state.recent;
  const versionBefore = state.version;
  state = next;
  if (state.active !== 'jductcam' || prog('jductcam').state !== before) pickError = '';
  // fresh files each visit, and while Home shows when a program adds one
  const recentNow = built && wasHome && state.recent !== recentBefore && recentBefore !== undefined;
  const first = !built;
  built = true;
  if (state.active === 'home' && (first || !wasHome || recentNow)) refreshHome();
  if (first || state.version !== versionBefore) loadNews();
  showHomeChk.checked = state.prefs?.showHome !== false;
  versionEl.textContent = state.version ? `Version ${state.version}${WEB ? ' (web)' : state.edition === 'work' ? ' (work version)' : ''}` : '';
  renderStart();
  renderRail();
  renderUpdate();
  home.classList.toggle('on', state.active === 'home');
  renderStrip();
  renderWait();
}

// the theme follows JDcad's setting (main points every page's prefers-color-scheme at it)
const mq = window.matchMedia('(prefers-color-scheme: light)');
const applyTheme = () => { document.documentElement.dataset.theme = mq.matches ? 'light' : 'dark'; };
applyTheme();
mq.addEventListener('change', applyTheme);

// back from another window (files added or moved in Explorer): Home lists again
window.addEventListener('focus', () => { if (state.active === 'home' && !WEB) refreshHome(); });

hub.onState(render);
hub.state().then((s) => {
  render(s);
  hub.ready();
});
