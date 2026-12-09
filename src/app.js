// JDCAD renderer entry point: builds the UI, starts the geometry worker and solver, wires everything.
import { loadHangerTables } from './takeoff/hangertables.js';
import { showLicenses } from './ui/licenses.js';
import { isWeb, webVersion } from './core/web.js';
import * as THREE from 'three';
import { buildShell } from './ui/shell.js';
import { Viewport } from './view/viewport.js';
import { ViewCube } from './view/viewcube.js';
import { KernelClient } from './kernel/client.js';
import { initSolver } from './sketch/solver.js';
import { App } from './app/App.js';
import './app/actions.js';
import './app/components.js';
import './app/appearance.js';
import './app/selection.js';
import './app/compDrag.js';
import './app/clipboard.js';
import './app/axisDrag.js';
import './app/configs.js'; // 0.113.0 c114c: configurations
import { installRecovery, migrateAutosavePref } from './app/recovery.js';
import { installDocuments, isDesignFile } from './app/documents.js';
// --- 0.113.0 c114v --- version history
import { installVersions } from './app/versions.js';
import { isOpenable } from './io/formats.js'; // --- 0.113.0 c114i ---
import { paletteRequest } from './app/palette.js';
import { installFaultToasts } from './app/faults.js';
import { bindHelp, helpRequest } from './app/help.js';
import { BASE_COMMANDS, WORKSPACES } from './commands/index.js';
import { installThreadLook } from './view/threadlook.js'; // 0.113.0 c113f
import { installAsm114 } from './app/asm114.js'; // 0.113.0 c114j
// (c119w) the toolsets and workspaces (src/toolsets.js and all they bring) are a part of their own: fetched as the page
// starts, beside the geometry engine, while the window is built and shown (registered as soon as they are in)
const toolsetsLoad = import('./toolsets.js');
toolsetsLoad.catch(() => { /* said by boot, which waits on it */ });
// (c119w) AI control (the MCP bridge's tool calls, the BRAIN panel, scripts) the same way: in before AlmostCAD answers
const automationLoad = import('./automation/api.js');
automationLoad.catch(() => { /* said by boot, which waits on it */ });
import { BrowserPanel } from './ui/browser.js';
import { TimelinePanel } from './ui/timeline.js';
import { NavBar, Toolbox, MarkingMenu } from './ui/panels.js';
import { SketchLayer } from './sketch/render.js';
import { ConstructLayer } from './view/construct.js';
import { showMenu, toast, tooltip } from './ui/dom.js';
import { host } from './io/host.js';
import { Doc } from './doc/document.js';
import { openPreferences } from './ui/prefsOpen.js'; // (c119w: from its own part)
import { setWindowMemory } from './ui/winframe.js';
import { registerSelection } from './ui/selectMenu.js';

/** (c119w) A step of the start for tools/web-startup-bench.mjs (performance marks 'almostcad:<step>'). */
const mark = (step) => { try { performance.mark(`almostcad:${step}`); } catch { /* */ } };

/** The boot screen's message; the hub's loading screen gets the same text and how far along it is (0..1). */
const bootMsg = (t, fraction) => {
  const el = document.getElementById('boot-msg');
  if (el) el.textContent = t;
  try { host.bootProgress(t, fraction); } catch { /* a page without the hub */ }
};

async function boot() {
  mark('boot');
  const url = (f) => new URL(f, location.href).href;
  // (c119w) the geometry engine and the sketch solver first: their download (tens of MB on a first web visit) and their
  // start run while the window is built; calls made before the engine is in wait for it (KernelClient)
  const kernel = new KernelClient(url('kernel-worker.js'));
  const kernelReady = kernel.call('init', { wasmUrl: url('occt.wasm') });
  const solverReady = initSolver(url('planegcs.wasm'));
  let engineIn = false;
  kernelReady.then(() => { engineIn = true; }, () => {}); solverReady.catch(() => {}); // (awaited below)
  // prefs (theme)
  let prefs = {};
  try { prefs = (await host.getPrefs()) || {}; } catch { /* first run */ }
  // the shop's own hanger tables (settings folder: hanger-tables.json): none carried by the program, none entered = the hanger tools refuse
  try { await loadHangerTables(host); } catch { /* no tables entered */ }
  // where each window was left and how big (winframe.js): prefs.windows, saved a moment after a move or resize. The
  // app's prefs copy shares this object, so Preferences' OK never undoes a move made while it was open
  if (!prefs.windows || typeof prefs.windows !== 'object') prefs.windows = {};
  let saveWindows = 0;
  setWindowMemory({
    get: (k) => prefs.windows[k] || null,
    set: (k, v) => { prefs.windows[k] = v; clearTimeout(saveWindows); saveWindows = setTimeout(() => window.jdcad?.savePrefs(), 400); },
    clear: () => { for (const k of Object.keys(prefs.windows)) delete prefs.windows[k]; window.jdcad?.savePrefs(); },
  });
  bootMsg('Building the workspace…', 0.3);

  // (c119w) the window shows while the engine starts: it looks as it will, and nothing in it answers until the engine is
  // in (the busy look of a design being rebuilt: the hint says what it waits for, the pointer is busy, keys wait)
  const root = document.getElementById('app');
  const ui = buildShell(root);
  root.classList.add('app-starting');
  // in its theme from the first frame (App.applyTheme's rule), the hint saying what it waits for
  const theme = prefs.theme === 'dark' || prefs.theme === 'light' ? prefs.theme : (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.dataset.theme = theme;
  ui.hint.textContent = 'Starting AlmostCAD…';
  ui.hint.classList.add('show');
  mark('frame');
  // the frame is drawn before the 3D view is made (its graphics set-up can take a moment on a slow graphics card); a
  // page shown in the background gets no animation frames: the timer goes on without one
  await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 60); });
  const vp = new Viewport(ui.canvasWrap, ui.overlay, { lateEnvironment: true });
  const app = new App({ ui, vp, kernel, prefs });
  app._starting = 'Starting AlmostCAD…';
  app.applyTheme();
  app.updateHint();
  mark('view');
  // a new geometry engine after the old one stopped part way: the design is rebuilt in it
  kernel.onRestart = (why, o) => app.kernelRestarted(why, o);
  bootMsg('Loading the toolsets…', 0.45);
  const { registerToolsets } = await toolsetsLoad;
  mark('toolsets');

  installRecovery(App);
  installDocuments(App);
  installVersions(App); // --- 0.113.0 c114v --- version history
  if (migrateAutosavePref(app.prefs)) app.savePrefs();
  app.register(BASE_COMMANDS);
  registerToolsets(app);
  // the SELECT group (modes, tools, priority, filters), Select Other, Component Drag's POSITION group
  registerSelection(app);
  app.setWorkspaces(WORKSPACES);
  app.sketchLayer = new SketchLayer(app);
  app.constructLayer = new ConstructLayer(app);
  app.browser = new BrowserPanel(app);
  app.timeline = new TimelinePanel(app);
  app.navbar = new NavBar(app);
  app.toolbox = new Toolbox(app);
  app.marking = new MarkingMenu(app);
  // --- 0.113.0 c113f ---
  // cosmetic threads drawn on their faces (src/view/threadlook.js)
  installThreadLook(app);
  installAsm114(app); // 0.113.0 c114j: contact sets, joint origins, relationships in the browser, linked designs

  // ViewCube
  const nav = vp.nav;
  app.viewcube = new ViewCube(ui.viewcubeHost, {
    size: 110,
    theme: 'dark',
    onView: (dir, up, kind) => nav.setView(dir, up, { face: kind === 'face' }),
    onHome: () => nav.goHome(() => vp.fitAll()),
    onRoll: (deg) => nav.rollView(deg),
    onOrbit: (dx, dy) => nav.orbit(dx, dy, null),
    onMenu: (a) => {
      if (a === 'goHome') nav.goHome(() => vp.fitAll());
      else if (a === 'setHome') { nav.setHomeFromCurrent(); toast('Home view set', 'ok', 1500); }
      else if (a === 'resetHome') { nav.home = null; }
      // RENDER: the scene's camera (Scene Settings > Camera); else DESIGN's (Display Settings > Camera)
      else if (app.renderWs?.active) app.renderWs.setCameraFromMenu(a);
      else { app.prefs.camera = a; app.applyPrefs(); app.savePrefs(); }
    },
  });
  vp.on('afterRender', (cam) => app.viewcube.update(cam.quaternion));

  // app bar
  ui.btnFile.onclick = () => showMenu(fileMenu(app), { anchor: ui.btnFile });
  ui.btnData.onclick = async () => showMenu(await recentMenu(app), { anchor: ui.btnData });
  ui.btnSave.onclick = () => app.save();
  ui.btnUndo.onclick = () => app.undo();
  ui.btnRedo.onclick = () => app.redo();
  ui.btnPrefs.onclick = () => app.runCommand('prefs');
  ui.btnHelp.onclick = () => showMenu(helpMenu(app), { anchor: ui.btnHelp, align: 'right' });

  app.bindViewport();
  app.bindKeys();
  installFaultToasts(window, toast); // (0.112) a failure nobody waited for is said, not lost
  app.applyPrefs();
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (app.prefs.theme === 'device') app.applyTheme(); });

  // keep layers in sync
  app.on('regen', () => { app.sketchLayer.rebuild(); app.constructLayer.rebuild(); });
  app.on('display', () => app.browser.render());
  app.on('mode', () => { app.sketchLayer.rebuild(); app.updateHint(''); });
  app.on('timelineSelect', (ids) => highlightFeatureRefs(app, ids));
  // the window title and the tab row follow the workspace (a drawing tab is the one shown in DRAWING)
  app.on('workspace', () => app.setTitle());

  // (c119w) the ribbon shows while the engine finishes starting
  app.renderToolbar();
  mark('ribbon');
  if (!engineIn) { app._starting = 'Starting the geometry engine…'; app.updateHint(); }
  // the 3D view's soft room is made once the ribbon is drawn, while the engine finishes starting
  await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 60); });
  vp.releaseEnvironment();
  bootMsg('Starting the geometry engine (OpenCascade)…', 0.6);
  await solverReady;
  await kernelReady;
  mark('engine');
  bootMsg('Opening a new design…', 0.85);
  window.jdcad = app; // handy for debugging and tests (set once the engine is in: e2e/harness.mjs waits for it)

  // (0.112.0) a design file dropped on the window opens in a tab of its own (c119w: once the engine is in)
  bindFileDrop(app);

  // host (Electron) integration
  host.onOpenFile?.(async (path) => {
    try { const f = await host.openPath(path); await app.openDocument(f); } catch (e) { toast(e.message, 'error'); }
  });
  // (0.112.0) every open design: the close question lists the unsaved ones, its Save saves them all
  host.onRequestDirtyState?.(() => {
    const names = app.dirtyNames();
    return { dirty: names.length > 0, name: names.length === 1 ? names[0] : names.length ? `${names.length} designs` : '', names };
  });
  host.onRequestSave?.(async () => app.saveAll());
  // the hub: a recovery copy now (another tab shows), or none (closed with Don't Save)
  host.onRecoveryRequest?.((kind) => app.recoveryRequest(kind));
  // the hub's command palette (Ctrl+K): what can be run here, and a pick run (src/app/palette.js)
  // (and Help's questions: F1's what-you-are-doing, Show me: src/app/help.js)
  bindHelp(app);
  host.onPaletteRequest?.((req) => helpRequest(app, req) ?? paletteRequest(app, req));
  // AI control: tool calls from the MCP bridge (Claude Desktop) run here, one at a time
  let bootDone;
  app.bootDone = new Promise((r) => { bootDone = r; }); // calls wait for the first design to be loaded
  const { Automation } = await automationLoad;
  app.automation = new Automation(app);
  host.onAutomationCall?.((msg) => app.automation.call(msg?.method, msg?.params));
  // a takeoff JD Takeoff sent (the hub's JD Takeoff tab): the TAKEOFF workspace opens it, once the first design is in
  host.onOpenTakeoff?.(async (path, opts) => { await app.bootDone; return app.takeoffWs.openTakeoffPath(path, opts); });
  bindAiIndicator(app, ui);
  host.rendererReady?.();
  // the web suite's hub (src/web/webhub.js) asks every program the same few things; AlmostCAD also takes the takeoff
  // AlmostTakeoff sends (no file in between on the web)
  window.__almostProgram = {
    ready: app.bootDone,
    dirtyNames: () => app.dirtyNames(),
    palette: (req) => helpRequest(app, req) ?? paletteRequest(app, req),
    recovery: (kind) => app.recoveryRequest(kind),
    openFile: async (path) => { try { const f = await host.openPath(path); await app.openDocument(f); } catch (e) { toast(e.message, 'error'); } },
    openTakeoff: async (sent) => { await app.bootDone; return app.takeoffWs.openTakeoffSent(sent); },
  };

  app._starting = null;
  root.classList.remove('app-starting');
  await app.loadDoc(new Doc(), { fit: false });
  app.updateHint();
  nav.setView(new THREE.Vector3(1, -1, 1), new THREE.Vector3(0, 0, 1), { face: false });
  nav.fitSphere(new THREE.Vector3(0, 0, 0), 14);
  app.renderToolbar();
  app.setTitle();
  vp.dom.focus();
  app.offerRecovery();
  mark('ready');
  bootDone();
  // (c119w) the web version's offline copy (src/web/sw.js) fetches the parts of AlmostCAD it has not kept yet, in the
  // background, now that AlmostCAD has started (the parts a command loads when first used too)
  if (isWeb()) setTimeout(() => { navigator.serviceWorker?.ready.then((r) => r.active?.postMessage({ almost: 'precache' })).catch(() => {}); }, 2000);
}

/**
 * (0.112.0) Design files dropped anywhere on the window open in tabs of their own (an already open one comes up); other
 * files are said not to open here. Drags of the page's own (a finish, a library part) are left to their targets.
 */
function bindFileDrop(app) {
  const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragover', (e) => { if (!files(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  window.addEventListener('drop', async (e) => {
    if (!files(e)) return;
    e.preventDefault();
    const list = [...(e.dataTransfer.files || [])];
    // --- 0.113.0 c114i --- CAD files and meshes open too (each a new design holding it)
    const designs = list.filter((f) => isDesignFile(f.name) || isOpenable(f.name));
    if (list.length && !designs.length) { toast('AlmostCAD opens designs (.ac3d, .jdcad), STEP, IGES, BREP, STL, OBJ and 3MF files', 'info', 3000); return; }
    for (const f of designs) {
      try { await app.openDropped(f); } catch (err) { toast(`Could not open ${f.name}: ${err.message}`, 'error'); }
    }
  });
}

function fileMenu(app) {
  return [
    { label: 'New Design', icon: 'new-design', key: 'Ctrl+Shift+N', action: () => app.newDocument() },
    { label: 'Open…', icon: 'open', key: 'Ctrl+O', action: () => app.openDocument() },
    { label: 'Open Recent', icon: 'folder-open', submenu: async () => recentMenu(app) },
    { label: 'New from Template…', icon: 'tpl-new', action: () => app.runCommand('file.newFromTemplate') },
    { sep: true },
    { label: 'Save', icon: 'save', key: 'Ctrl+S', action: () => app.save() },
    { label: 'Save As…', icon: 'save-as', key: 'Ctrl+Shift+S', action: () => app.saveAs() },
    { label: 'Save All', icon: 'save', disabled: !app.cmds.get('file.saveAll')?.enabled(app), action: () => app.runCommand('file.saveAll') },
    { label: 'Save as Template…', icon: 'tpl-save', action: () => app.runCommand('file.saveTemplate') },
    { label: 'Recover Unsaved Work…', icon: 'undo', action: () => app.runCommand('file.recover') },
    // --- 0.113.0 c114v --- version history
    { label: 'Version History…', icon: 'versions', action: () => app.runCommand('file.versions') },
    { sep: true },
    // (0.112.0) the design tabs
    { label: 'Close Tab', icon: 'close', key: 'Ctrl+W', action: () => app.runCommand('file.close') },
    { label: 'Close All Designs', icon: 'close', action: () => app.runCommand('file.closeAll') },
    { label: 'Next Tab', icon: 'chevron-right', key: 'Ctrl+PageDown', disabled: !app.cmds.get('file.next')?.enabled(app), action: () => app.runCommand('file.next') },
    { label: 'Previous Tab', icon: 'chevron-left', key: 'Ctrl+PageUp', disabled: !app.cmds.get('file.previous')?.enabled(app), action: () => app.runCommand('file.previous') },
    { sep: true },
    { label: 'New Drawing from Design', icon: 'dw-new', action: () => app.runCommand('drawing.new') },
    // (0.64.0) the takeoff's shop drawing (greyed until the design has a takeoff)
    { label: 'New Shop Drawing', icon: 'dw-shop', disabled: !app.doc.data.takeoff?.job, action: () => app.runCommand('drawing.newShop') },
    { label: 'Drawing Templates…', icon: 'tpl-new', action: () => app.runCommand('drawing.templates') },
    ...((app.doc.data.drawings || []).length ? [{ label: 'Open Drawing', icon: 'dw-sheet', submenu: () => app.doc.data.drawings.map((d) => ({ label: d.name, icon: 'dw-sheet', action: () => app.runCommand('drawing.open', { id: d.id }) })) }] : []),
    { sep: true },
    // --- 0.113.0 c114i --- CAD files (STEP, IGES, BREP) and meshes (STL, OBJ, 3MF) in and out
    { label: 'Insert', icon: 'insert-step', submenu: [
      { label: 'Insert STEP…', icon: 'insert-step', action: () => app.runCommand('insert.step') },
      { label: 'Insert CAD File…', icon: 'insert-cad', action: () => app.runCommand('insert.cad') },
      { label: 'Insert Mesh…', icon: 'insert-mesh', action: () => app.runCommand('insert.mesh') },
      { label: 'Insert DXF…', icon: 'insert-dxf', action: () => app.runCommand('insert.dxf') },
    ] },
    { label: 'Export', icon: 'export', submenu: [
      { label: 'STEP…', icon: 'export-step', action: () => app.runCommand('export.step') },
      { label: 'IGES…', icon: 'export-iges', action: () => app.runCommand('export.iges') },
      { label: 'BREP…', icon: 'export-brep', action: () => app.runCommand('export.brep') },
      { label: 'STL…', icon: 'export-stl', action: () => app.runCommand('export.stl') },
      { label: '3MF…', icon: 'export-3mf', action: () => app.runCommand('export.3mf') },
      { label: 'OBJ…', icon: 'export-obj', action: () => app.runCommand('export.obj') },
      { label: 'Sketch DXF…', icon: 'export-dxf', action: () => app.runCommand('export.sketchDxf') },
      ...(app.cmds.get('sm.exportDxf') ? [{ label: 'Flat Pattern DXF…', icon: 'export-dxf', action: () => app.runCommand('sm.exportDxf') }] : []),
    ] },
    { sep: true },
    { label: 'Preferences…', icon: 'gear', key: 'Ctrl+,', action: () => app.runCommand('prefs') },
  ];
}

async function recentMenu(app) {
  let list = [];
  try { list = await host.getRecent(); } catch { /* */ }
  if (!list?.length) return [{ label: 'No recent designs', disabled: true }];
  return [
    { head: 'Recent designs' },
    ...list.map((r) => ({ label: r.name, icon: 'file-menu', tooltip: r.path, action: async () => {
      try { const f = await host.openPath(r.path); await app.openDocument(f); } catch (e) { toast(e.message, 'error'); }
    } })),
  ];
}

function helpMenu(app) {
  const s = app.vp.nav.prefs;
  const help = (opts) => () => Promise.resolve(host.openHelp(opts)).catch((e) => toast(String(e.message || e), 'error'));
  return [
    // the suite's Help (0.34.0): beside your work, or the Help Center tab
    { label: 'Help', icon: 'help', key: 'F1', action: help({ mode: 'panel' }) },
    { label: 'Help Center', icon: 'help', action: help({ mode: 'center' }) },
    { label: 'Walkthroughs', icon: 'menu', action: help({ mode: 'panel', list: 'walkthroughs' }) },
    { label: 'Keyboard Shortcuts', icon: 'info', action: help({ mode: 'center', list: 'shortcuts' }) },
    { label: "What's New", icon: 'update', action: help({ mode: 'center', list: 'whatsnew' }) },
    { sep: true },
    { head: 'Navigation (your current setup)' },
    { label: 'Orbit: Shift + Middle drag', icon: 'orbit', disabled: s.scheme !== 'standard' },
    { label: 'Pan: Middle drag', icon: 'pan', disabled: s.scheme !== 'standard' },
    { label: 'Zoom: Wheel (toward cursor)', icon: 'zoom' },
    { label: 'Fit: F6 or double-click wheel', icon: 'fit' },
    { sep: true },
    { label: 'Toolbox / command search: S', icon: 'search', action: () => app.emit('toolbox', app.pointerClient()) },
    { label: 'Marking menu: right-click', icon: 'menu' },
    { sep: true },
    ...(isWeb() ? [] : [{ label: 'Check for Updates…', icon: 'update', action: () => openPreferences(app, 'Updates', { check: true }) }]),
    { label: 'Open-source licenses', icon: 'info', action: () => showLicenses() },
    { label: 'About AlmostCAD', icon: 'info', action: async () => {
      const info = await host.appInfo().catch(() => ({}));
      toast(`AlmostCAD ${isWeb() ? `${webVersion()} (web)` : `${info.version || ''}${info.edition === 'work' ? ' (work version)' : ''}`} — OpenCascade kernel, FreeCAD planegcs solver`, 'info', 5000);
    } },
  ];
}

/** Tool call in words for the activity menu: "add feature extrude". */
const callWords = (e) => `${e.method.replace(/_/g, ' ')}${e.summary ? ` ${e.summary}` : ''}`;

/** The app bar's Claude indicator: appears with Claude's first call, pulses while one runs, lists the recent calls. */
function bindAiIndicator(app, ui) {
  app.on('automation', ({ entry }) => {
    ui.btnAI.style.display = '';
    const state = entry.status === 'running' ? 'busy' : entry.status === 'ok' ? 'on' : 'warn';
    ui.aiDot.className = `jd-dot ${state}`;
  });
  tooltip(ui.btnAI, () => {
    const a = app.automation;
    const last = a.log[a.log.length - 1];
    return { title: 'Claude (AI control)', desc: a.active ? `Working: ${callWords(a.active)}` : last ? `Last: ${callWords(last)}${last.error ? ` (failed: ${last.error})` : ''}` : 'Claude has not called AlmostCAD yet' };
  });
  ui.btnAI.onclick = () => {
    const a = app.automation;
    const items = [{ head: 'Claude activity' }];
    if (a.active) items.push({ label: `${callWords(a.active)} (working)`, icon: 'info', disabled: true });
    for (const e of a.log.slice(-15).reverse()) {
      items.push({ label: callWords(e), icon: e.status === 'ok' ? 'check' : 'error', key: `${(e.ms / 1000).toFixed(1)} s`, tooltip: e.error || undefined });
    }
    if (!a.active && !a.log.length) items.push({ label: 'No calls yet', disabled: true });
    items.push({ sep: true }, { label: 'AI Control Settings…', icon: 'gear', action: () => openPreferences(app, 'AI Control') });
    showMenu(items, { anchor: ui.btnAI, align: 'right' });
  };
}


/** Highlight the faces/edges referenced by selected timeline features. */
async function highlightFeatureRefs(app, ids) {
  const refs = [];
  for (const id of ids) {
    const f = app.doc.feature(id);
    if (!f) continue;
    for (const r of [...(f.edges || []), ...(f.faces || [])]) if (r.sig) refs.push(r);
    if (f.profiles?.length) for (const p of f.profiles) refs.push({ kind: 'profile', ...p });
  }
  const bodyRefs = refs.filter((r) => r.kind === 'face' || r.kind === 'edge');
  const items = refs.filter((r) => r.kind === 'profile').map((p) => ({ kind: 'profile', sketch: p.sketch, key: p.key }));
  if (bodyRefs.length) {
    try {
      const res = await app.kernel.call('resolveRefs', { index: app.doc.marker - 1, refs: bodyRefs });
      for (const r of res) if (r) items.push({ kind: r.kind, bodyId: r.bodyId, i: r.i });
    } catch { /* ignore */ }
  }
  app.setSelection(items, { origin: 'timeline' });
  app.sketchLayer.rebuild();
}

boot().catch((e) => {
  console.error(e);
  const el = document.getElementById('boot-msg');
  if (el) { el.textContent = 'AlmostCAD failed to start'; el.insertAdjacentHTML('afterend', `<pre class="boot-error">${String(e.stack || e).replace(/</g, '&lt;')}</pre>`); }
});
