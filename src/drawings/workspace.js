// DRAWING workspace (renderer UI): the sheet canvas (SVG from render.js) with the navigation (middle drag pans,
// wheel zooms to the cursor, F6 / double-middle-click fits the sheet), selection and hover, dragging views and
// annotations, snapping to view geometry for the drawing tools, the sheet tabs at the bottom, the drawing browser,
// and the app-bar drawing tab. Commands and dialogs live in commands.js; this module owns state and rendering.
import { h, iconEl, showMenu, toast, ask, promptText, tooltip } from '../ui/dom.js';
import { renderSheetSVG, layoutDim, titleBlockRect } from './render.js';
import { partsToString } from './dimtext.js';
import {
  buildSheet, xform, scaleOf, alignAxis, dependents, findView, partsColumns, ORIENTS, viewCenter, did, DEFAULT_STYLE,
  linearPrecisionText, angularPrecisionText,
} from './model.js';
import { planAutoDims, sheetObstacles, HOLE_DENOM } from './autodim.js';
import { ViewEngine, COARSE_BAND } from './views.js';
import { DETAIL_LEVELS, detailOf } from './ductplan.js';
import { drawingNumbers } from './shoppieces.js';
import { deletionOf, applyDeletion, deleteSheetAt, addSheetTo } from './sheetops.js';
import { partsList, sheetPartsLists } from './partslist.js';
import { ductSheetMethods } from './ductsheet.js';
import { ductHostMethods } from './ducthost.js';
import { translateDraft, draftSnaps, draftElems, frameOf, LINE_STYLES, STYLE_IDS, DRAFT_COLORS } from './draft.js';
import { buildStatus, renderStatus, modeKey, gridMarkup, setMode } from './draftstatus.js';
import { gripsMarkup, gripDown, gripHoverAt, cycleKey } from './draftgrips.js';
import { annoGripsMarkup, annoGripDown, annoGripHoverAt } from './annogrips.js';
import { dimGripsMarkup, dimGripDown, dimGripHoverAt } from './dimgrips.js';
import { SheetCheck } from './checkpanel.js';
import { ChangesList, changesOf } from './changespanel.js';
import { changesTable } from './contractchanges.js';
import { tempOn } from './temphide.js';
import { ductLines, ductPoints, tAlong, snapWords } from './plandims.js';
import { anchorOfRef } from './annotops.js';
import { tempMarkup } from './tempview.js';
import { menuItems } from '../ui/shell.js';
// --- 0.113.0 c115d --- breaks and crops, the holes and fields the shop symbols read
import { viewXform } from './viewmods.js';
import { shopHoles, sheetMass } from './shopws.js';
import { sheetProps } from './fields.js';
import { drawingBodyIds } from './partslist.js';
import { hideMenuItems, hiddenTag } from './viewhidecmds.js';

/** A parts list (the design's bodies), not one of a shop drawing's own tables (0.66.0: construction, legend, pieces). */
const isPartsTable = (t) => !t.kind || t.kind === 'parts';
const TABLE_TITLES = { construction: 'DUCT CONSTRUCTION AND LEAKAGE CLASSES', legend: 'DUCT LABEL LEGEND', pieces: 'PIECE LIST', changes: 'CHANGES FROM THE CONTRACT DRAWINGS', hangers: 'HANGER SCHEDULE' };

// (0.75.0) the sunglasses' menu, its commands in commands.js
const DETAIL_MENU = ['dw.detailCoarse', 'dw.detailMedium', 'dw.detailFine'];
const TEMP_MENU = ['dw.tempIsoCat', 'dw.tempHideCat', 'dw.tempIsoElem', 'dw.tempHideElem', '-', 'dw.tempIsoSys', 'dw.tempHideSys', '-', 'dw.tempHideBg', '-', 'dw.tempReset'];
const PPI = 96;            // screen px per paper inch at zoom 1
const NS = 'http://www.w3.org/2000/svg';
const SNAP_PX = 9;

const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();

export class DrawingWorkspace {
  constructor(app) {
    this.app = app;
    this.engine = new ViewEngine(app);
    // (0.74.0) the Shop Drawing Check's panel and rings (checkpanel.js); Show Disconnects' marks on the open ends
    this.check = new SheetCheck(this);
    this.showOpen = false;
    // (0.76.0, update C3) the Changes from the Contract Drawings' panel and deltas (changespanel.js)
    this.changes = new ChangesList(this);
    // (0.75.0, update C2) Temporary Hide/Isolate a sheet (sheet id -> temphide.js state) and Thin Lines: the session's
    this.temps = new Map();
    this.thin = false;
    this.drawingId = null;
    this.sheetIdx = 0;
    this.sel = new Set();
    this.hoverId = null;
    this.zoom = 0.5;
    this.pan = [40, 40];
    this.viewData = new Map();
    this.parts = { rows: [], items: new Map() };
    this.model = null;
    this.xfs = new Map();
    this.snaps = { pts: [], circles: [], lines: [] };
    this.tool = null;
    this.active = false;
    this._refreshing = null;
    this._pending = false;
    this.buildDom();
    app.on('regenerated', (info) => { this.engine.invalidate({ keepStopped: !!info?.rebuild }); if (this.active) this.refresh(); });
    app.on('docRestored', () => {
      this.engine.invalidate();
      this.renderTabs();
      if (!this.active) return;
      this.fixState();
      if (!this.drawing) { this.app.setWorkspace('design'); return; }
      this.renderSheetBar();
      this.refresh();
    });
    app.on('docLoaded', () => { this.engine.invalidate(); this.sel.clear(); if (this.active) this.app.setWorkspace('design'); this.renderTabs(); });
    // (0.73.0) F12 in the desktop app (its main process takes the key first): Dynamic Input on a sheet, else not taken
    app.pageF12 = () => { if (!this.active || app.workspace !== 'drawing') return false; return setMode(app, 'dyn'); };
    // (0.64.0) a duct plan's background has been read: the sheet draws it
    app.on('drawingBackground', () => { if (this.active && this.sheet?.views.some((v) => v.type === 'plan')) this.refresh(); });
  }

  // ================================================================== DOM
  buildDom() {
    const ui = this.app.ui;
    this.wrap = ui.drawingWrap;
    // live inside the canvas area so the browser, dialogs and hints float above the sheet
    const canvas = this.app.vp.dom;
    canvas.after(this.wrap);
    this.paperEl = h('div', { class: 'dw-paper' });
    this.overlay = document.createElementNS(NS, 'svg');
    this.overlay.setAttribute('class', 'dw-overlay');
    this.navbar = h('div', { id: 'dw-navbar' });
    // same buttons and behaviour as the design nav bar: Pan and Zoom are left-drag tools (Esc or a second click ends them)
    const nb = (icon, title, fn, caret) => {
      const b = h('button', { class: `nb-btn${caret ? ' wcaret' : ''}`, onclick: fn }, iconEl(icon), caret ? iconEl('caret-down', 'caret') : null);
      tooltip(b, { title });
      return b;
    };
    this.navPanBtn = nb('pan', 'Pan (Middle mouse)', () => this.navTool('pan'));
    this.navZoomBtn = nb('zoom', 'Zoom (wheel)', () => showMenu([
      { label: 'Zoom', icon: 'zoom', checked: this.tool?.id === 'dw.nav.zoom', action: () => this.navTool('zoom') },
      { label: 'Zoom Window', icon: 'zoom-window', checked: this.tool?.id === 'dw.nav.zoomWindow', action: () => this.navTool('zoomWindow') },
    ], { anchor: this.navZoomBtn }), true);
    // (0.75.0) the view control bar: Temporary Hide/Isolate (the sunglasses, lit while something is hidden) and Thin Lines
    this.navTempBtn = nb('dw-temphide', 'Temporary Hide/Isolate', () => showMenu(menuItems(this.app, TEMP_MENU), { anchor: this.navTempBtn }), true);
    this.navThinBtn = nb('dw-thinlines', 'Thin Lines (TL)', () => this.app.runCommand('dw.thinLines'));
    // (0.82.0, update E2) Detail Level, before the sunglasses on the view control bar
    this.navDetailBtn = nb('dw-detail', 'Detail Level: the duct single line (Coarse), double line (Medium) or with its liner (Fine)', () => showMenu(menuItems(this.app, DETAIL_MENU), { anchor: this.navDetailBtn }), true);
    this.navbar.append(this.navPanBtn, this.navZoomBtn, nb('fit', 'Fit sheet (F6 / double-click middle mouse)', () => this.fit()), this.navDetailBtn, this.navTempBtn, this.navThinBtn);
    this.app.on('command', (c) => {
      this.navPanBtn.classList.toggle('active', c?.id === 'dw.nav.pan');
      this.navZoomBtn.classList.toggle('active', c?.id === 'dw.nav.zoom' || c?.id === 'dw.nav.zoomWindow');
    });
    this.wrap.append(this.paperEl, this.overlay, this.navbar);
    // (0.73.0, update B4) the drafting aids at the bottom right (draftstatus.js): GRID, SNAP, ORTHO, POLAR, OSNAP, OTRACK, DYN
    buildStatus(this);
    // sheet bar in the timeline's grid row
    this.sheetBar = h('div', { id: 'dw-sheetbar' });
    ui.timeline.after(this.sheetBar);
    this.bindEvents();
  }

  // ================================================================== state
  get doc() { return this.app.doc; }
  get drawings() { if (!this.doc.data.drawings) this.doc.data.drawings = []; return this.doc.data.drawings; }
  get drawing() { return this.drawings.find((d) => d.id === this.drawingId) || null; }
  get sheet() { return this.drawing?.sheets[this.sheetIdx] || null; }
  /** (0.75.0) The Temporary Hide/Isolate of a sheet (the one shown), or null. */
  tempOf(sh = this.sheet) { return (sh && this.temps.get(sh.id)) || null; }
  /** The nav bar's sunglasses and Thin Lines lit as they are. */
  renderNavTemp() {
    this.navTempBtn?.classList.toggle('active', tempOn(this.tempOf()));
    this.navThinBtn?.classList.toggle('active', !!this.thin);
  }

  /** After undo / redo: keep a valid drawing and sheet selected. */
  fixState() {
    if (!this.drawing) this.drawingId = this.drawings[0]?.id || null;
    if (this.drawing && this.sheetIdx >= this.drawing.sheets.length) this.sheetIdx = this.drawing.sheets.length - 1;
    const ids = new Set(this.allIds());
    for (const id of [...this.sel]) if (!ids.has(id)) this.sel.delete(id);
  }

  allIds() {
    const sh = this.sheet;
    if (!sh) return [];
    return [...sh.views, ...sh.dims, ...sh.notes, ...sh.balloons, ...sh.tables, ...(sh.marks || []), ...(sh.clouds || []), ...(sh.drafts || [])].map((x) => x.id);
  }

  /** Item by id on the current sheet: {kind, obj, list}. */
  item(id) {
    const sh = this.sheet;
    if (!sh) return null;
    // (0.65.0) a duct plan's label: pl~<view>~<label>
    if (typeof id === 'string' && id.startsWith('pl~')) {
      const i = id.indexOf('~', 3);
      const view = i > 0 ? sh.views.find((v) => v.id === id.slice(3, i)) : null;
      const labelId = i > 0 ? id.slice(i + 1) : '';
      const label = view ? (this.viewData?.get(view.id)?.labels || []).find((L) => L.id === labelId) : null;
      return view && label ? { kind: 'plabel', obj: view, label, labelId, list: null } : null;
    }
    for (const [kind, list] of [['view', sh.views], ['dim', sh.dims], ['note', sh.notes], ['balloon', sh.balloons], ['table', sh.tables], ['mark', sh.marks || []], ['cloud', sh.clouds || []], ['draft', sh.drafts || []]]) {
      const obj = list.find((x) => x.id === id);
      if (obj) return { kind, obj, list };
    }
    return null;
  }

  /** Undoable drawing edit: snapshot, mutate, refresh (no model regeneration). */
  async edit(label, fn, { recompute = true } = {}) {
    this.doc.history.push(label);
    try { await fn(this.drawing, this.sheet); } catch (e) { this.doc.history.undo(); this.doc.history.redoStack.pop(); throw e; }
    this.doc.touch(label);
    this.app.refreshToolbarState();
    await this.refresh({ recompute });
  }

  // ================================================================== activation
  /** Show a drawing (switching to the DRAWING workspace when needed). */
  async open(drawingId, sheetIdx = 0) {
    this.drawingId = drawingId;
    this.sheetIdx = sheetIdx;
    this.sel.clear();
    if (this.app.workspace !== 'drawing') { await this.app.setWorkspace('drawing'); return; }
    this.renderTabs();
    await this.refresh();
    this.fit();
  }

  /** Called by App.setWorkspace. */
  async activate() {
    this.active = true;
    renderStatus(this);
    this.app.ui.main.closest('#app')?.classList.add('dw-mode');
    // (0.69.0) the takeoff's duct is picked on the sheet: TAKEOFF's picks and PROPERTIES show here (ductsheet.js)
    const mod = this.app.takeoffWs?.mod;
    if (mod) { mod.onSheet = this; mod.renderProps(); }
    if (!this.drawing) this.drawingId = this.drawings[0]?.id || null;
    this.renderTabs();
    this.renderSheetBar();
    this.app.browser.render();
    if (!this.drawing) { this.paperEl.innerHTML = ''; this.app.runCommand('drawing.new'); return; }
    await this.refresh();
    this.fit();
  }

  deactivate() {
    this.active = false;
    this._thumbRun = (this._thumbRun || 0) + 1; // stop drawing sheet pictures
    const mod = this.app.takeoffWs?.mod;
    // (0.70.0) a TAKEOFF tool running on the sheet stops here, while it still draws on the sheet
    if (mod?.onSheet === this && mod.tool) mod.endTool();
    if (mod?.onSheet === this) { mod.onSheet = null; mod.props.hide(); mod.hoverConn = null; }
    this.check.hide();
    this.changes.hide();
    this.hostClear();
    this.clearHoverForTool();
    this._chords?.reset();
    this.app.ui.main.closest('#app')?.classList.remove('dw-strip');
    this.endTool();
    this.app.ui.main.closest('#app')?.classList.remove('dw-mode');
    this.renderTabs();
    this.app.browser.render();
  }

  /** Another sheet of the drawing shown (fitted, unless { fit: false }); -> once it is drawn. */
  setSheet(i, { fit = true } = {}) {
    if (!this.drawing || i === this.sheetIdx) return Promise.resolve();
    this.endTool();
    this.sheetIdx = Math.max(0, Math.min(i, this.drawing.sheets.length - 1));
    this.sel.clear();
    this.renderSheetBar();
    this.renderNavTemp();
    return this.refresh().then(() => { if (fit) this.fit(); });
  }

  /** (0.74.0) Paper point c (inches) in the middle of the sheet's area, `span` inches of paper across its narrower side. */
  zoomToPaper(c, span = 4) {
    const dw = this.drawing;
    if (!dw || !c) return;
    const r = this.wrap.getBoundingClientRect();
    const W = Math.max(200, r.width - 60), H = Math.max(150, r.height - 90);
    this.zoom = Math.max(0.05, Math.min(40, Math.min(W, H) / (Math.max(0.25, span) * PPI)));
    const k = PPI * this.zoom;
    this.pan = [r.width / 2 - c[0] * k, r.height / 2 - c[1] * k];
    this.applyTransform();
    this.renderOverlay();
  }

  // ================================================================== geometry + render
  /** Recompute view geometry (and the parts list) of the current sheet, then render. Calls coalesce. */
  async refresh({ recompute = true } = {}) {
    if (!this.active || !this.drawing) return;
    if (this._refreshing) { this._pending = (this._pending === 'full' || recompute) ? 'full' : 'render'; return this._refreshing; }
    this._refreshing = (async () => {
      try {
        if (recompute) {
          const dw = this.drawing, sh = this.sheet;
          this.viewData = await this.engine.sheet(dw, sh, { temp: this.tempOf(sh) });
          // (0.64.0) a duct plan whose sheet's architecture is being read: said once
          if ([...this.viewData.values()].some((d) => d?.bgPending) && !this._bgToast) {
            this._bgToast = true;
            toast('Reading the sheet\'s architecture for the duct plan (a few seconds the first time)…', 'info', 5000);
          }
          const needParts = sh.tables.some(isPartsTable) || sh.balloons.length || this.tool?.needsParts;
          this.parts = needParts ? await partsList(this.app, dw, { denom: dw.style?.partsDenom || 16, sheet: sh }) : { rows: [], items: new Map() };
        }
        this.render();
      } catch (e) {
        console.error(e);
        toast(`Drawing: ${e.message || e}`, 'error');
      }
    })();
    await this._refreshing;
    this._refreshing = null;
    if (this._pending) {
      const full = this._pending === 'full';
      this._pending = false;
      await this.refresh({ recompute: full });
      return;
    }
    // (0.74.0) the Shop Drawing Check open: checked again when what it reads changed
    if (recompute) this.check.soon();
    // (0.76.0) the Changes from the Contract Drawings open: listed again the same way
    if (recompute) this.changes.soon();
  }

  /** The sheet model of the current sheet (render.js input); `dw` another drawing than the open one. */
  sheetModel(sheetIdx = this.sheetIdx, viewData = this.viewData, parts = this.parts, dw = this.drawing) {
    const sh = dw.sheets[sheetIdx];
    const partsMap = new Map(sh.tables.map((t) => [t.id, parts.rows.map((r) => ({ ...r, name: r.name }))]));
    // (0.66.0) a piece list: the takeoff's shop pieces and this sheet's numbers
    const shop = sh.tables.some((t) => t.kind === 'pieces') ? this.engine.shopOfTakeoff() : null;
    const numbers = shop ? drawingNumbers(dw, shop.pieces)[sh.id] || {} : {};
    // (0.76.0) the changes from the contract drawings, numbered as the list is
    const chg = sh.tables.some((t) => t.kind === 'changes') ? changesOf(this, dw) : null;
    const changes = chg ? { read: chg.read, rows: changesTable(chg.out.rows) } : null;
    // (0.91.0) a hanger schedule: the takeoff's hangers
    const hangers = sh.tables.some((t) => t.kind === 'hangers') ? this.engine.hangersOfTakeoff() : null;
    // --- 0.113.0 c115d --- the holes each model view shows (hole notes, hole tables) and the fields' values
    const holes = shopHoles(this.app, sh, viewData);
    const props = sheetProps(this.app, dw, sheetIdx, { ids: [...drawingBodyIds(this.app, dw, sh)], mass: sheetMass(this, dw, sh) });
    const model = buildSheet(dw, sheetIdx, { views: viewData, parts: partsMap, items: parts.items, shop, numbers, changes, hangers, holes, props }, {
      prefs: { company: this.app.prefs.drawingCompany || '', logo: this.app.prefs.drawingLogo || '' },
    });
    // views that could not be drawn say why, in red, where they sit
    for (const v of sh.views) {
      const d = v.type === 'detail' ? viewData.get(v.parent) : viewData.get(v.id);
      if (d?.error) model.notes.push({ id: `${v.id}:err`, x: v.at[0], y: v.at[1], text: `${v.label || 'View'}: ${d.error}`, color: '#d00000', size: 0.12, align: 'middle' });
      else if (d?.meshNote) model.notes.push({ id: `${v.id}:mesh`, x: v.at[0], y: v.at[1] + 0.25, text: `${v.label || 'View'}: ${d.meshNote}`, color: '#b06000', size: 0.1, align: 'middle' }); // 0.114.0
      else if (d?.bgError) model.notes.push({ id: `${v.id}:err`, x: v.at[0], y: v.at[1], text: `The duct plan's background could not be read from its sheet (${d.bgError})`, color: '#d00000', size: 0.12, align: 'middle' });
    }
    return model;
  }

  render() {
    const dw = this.drawing;
    if (!dw) { this.paperEl.innerHTML = ''; return; }
    const model = this.sheetModel();
    this.model = model;
    this.computeXfs();
    const selected = [];
    for (const id of this.sel) { selected.push(id); selected.push(`${id}:cut`, `${id}:circle`); }
    this.paperEl.innerHTML = renderSheetSVG(model, { selected });
    this.svg = this.paperEl.firstElementChild;
    this.overlay.setAttribute('viewBox', `0 0 ${dw.w} ${dw.h}`);
    this.applyTransform();
    this.buildSnaps();
    this.applyHover();
    this.renderOverlay();
    this.app.browser.render();
    this.renderSheetBar();
    this.keepThumb(model);
  }

  /** Paper transform of each view (detail views map their parent's geometry). */
  computeXfs() {
    this.xfs.clear();
    const sh = this.sheet;
    for (const v of sh.views) {
      if (v.type === 'detail') {
        if (v.detail) this.xfs.set(v.id, xform(v.at, v.detail.c, v.scale));
        continue;
      }
      const d = this.viewData.get(v.id);
      if (!d?.center) continue;
      const X = viewXform(xform(v.at, viewCenter(sh, v, d), scaleOf(sh, v)), v); // --- 0.113.0 c115d --- breaks, crop
      // (0.82.0, update E2) a duct plan drawn single line: what is lit or picked on it is drawn single line too
      if (d.plan && d.detail === 'coarse' && X.s > 0) X.band = COARSE_BAND / X.s;
      this.xfs.set(v.id, X);
    }
  }

  /** Paper rectangle [x0, y0, x1, y1] a view covers. */
  viewRect(v) {
    if (v.type === 'detail' && v.detail) { const r = v.detail.r * v.scale; return [v.at[0] - r, v.at[1] - r, v.at[0] + r, v.at[1] + r]; }
    const d = this.viewData.get(v.id), X = this.xfs.get(v.id);
    if (!d?.bbox || !X) return [v.at[0] - 0.5, v.at[1] - 0.5, v.at[0] + 0.5, v.at[1] + 0.5];
    const a = X.P([d.bbox[0], d.bbox[1]]), b = X.P([d.bbox[2], d.bbox[3]]);
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  }

  /** View whose area holds paper point q (smallest first). */
  viewAt(q, pad = 0.15) {
    let best = null, area = Infinity;
    for (const v of this.sheet?.views || []) {
      const r = this.viewRect(v);
      if (q[0] < r[0] - pad || q[0] > r[2] + pad || q[1] < r[1] - pad || q[1] > r[3] + pad) continue;
      const a = (r[2] - r[0]) * (r[3] - r[1]);
      if (a < area) { area = a; best = v; }
    }
    return best;
  }

  // ================================================================== navigation
  applyTransform() {
    const dw = this.drawing;
    if (!dw) return;
    const k = PPI * this.zoom;
    const css = { left: `${this.pan[0]}px`, top: `${this.pan[1]}px`, width: `${dw.w * k}px`, height: `${dw.h * k}px` };
    Object.assign(this.paperEl.style, css);
    Object.assign(this.overlay.style, css);
  }

  fit() {
    const dw = this.drawing;
    if (!dw) return;
    const r = this.wrap.getBoundingClientRect();
    const W = Math.max(200, r.width - 60), H = Math.max(150, r.height - 90);
    this.zoom = Math.min(W / (dw.w * PPI), H / (dw.h * PPI));
    this.pan = [(r.width - dw.w * PPI * this.zoom) / 2, (r.height - dw.h * PPI * this.zoom) / 2 - 10];
    this.applyTransform();
  }

  zoomBy(f, cx = null, cy = null) {
    const r = this.wrap.getBoundingClientRect();
    const x = cx ?? r.width / 2, y = cy ?? r.height / 2;
    const z = Math.max(0.05, Math.min(40, this.zoom * f));
    const k = z / this.zoom;
    this.pan = [x - (x - this.pan[0]) * k, y - (y - this.pan[1]) * k];
    this.zoom = z;
    this.applyTransform();
  }

  /**
   * Nav bar Pan / Zoom / Zoom Window: modal left-drag tools, like the design nav bar. Clicking the active tool's
   * button again (or Esc) ends it.
   */
  navTool(kind) {
    const id = `dw.nav.${kind}`;
    if (this.tool?.id === id) { this.app.cancelCommand(); return; }
    const ws = this;
    const rect = () => this.wrap.getBoundingClientRect();
    let d = null;
    const cls = `nav-${kind}`;
    this.startTool({
      id,
      hint: kind === 'pan' ? 'Drag to pan. Esc to finish.' : kind === 'zoom' ? 'Drag up or down to zoom. Esc to finish.' : 'Drag a window to zoom to. Esc to finish.',
      down(q, e) { d = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, q0: q, q }; },
      move(q, e) {
        if (!d) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        d.x = e.clientX; d.y = e.clientY; d.q = q;
        if (kind === 'pan') { ws.pan = [ws.pan[0] + dx, ws.pan[1] + dy]; ws.applyTransform(); }
        else if (kind === 'zoom') { const r = rect(); ws.zoomBy(Math.exp(-dy * 0.01), d.x0 - r.left, d.y0 - r.top); }
      },
      up(q, e) {
        if (kind === 'zoomWindow' && d) {
          const r = rect();
          const w = Math.abs(e.clientX - d.x0), hh = Math.abs(e.clientY - d.y0);
          if (w > 4 && hh > 4) {
            // bring the window's center to the middle of the area, then zoom so the window fills it
            const cx = (d.x0 + e.clientX) / 2 - r.left, cy = (d.y0 + e.clientY) / 2 - r.top;
            ws.pan = [ws.pan[0] + r.width / 2 - cx, ws.pan[1] + r.height / 2 - cy];
            ws.applyTransform();
            ws.zoomBy(Math.min(r.width / w, r.height / hh), r.width / 2, r.height / 2);
          }
        }
        d = null;
      },
      overlay(W) {
        if (kind !== 'zoomWindow' || !d) return '';
        const k = 1 / (PPI * W.zoom);
        const x = Math.min(d.q0[0], d.q[0]), y = Math.min(d.q0[1], d.q[1]);
        return `<rect x="${f4(x)}" y="${f4(y)}" width="${f4(Math.abs(d.q[0] - d.q0[0]))}" height="${f4(Math.abs(d.q[1] - d.q0[1]))}" fill="rgba(47,143,216,.08)" stroke="#2f8fd8" stroke-width="${f4(k)}"/>`;
      },
      cancel() { d = null; ws.wrap.classList.remove(cls); },
    });
    this.wrap.classList.add(cls);
  }

  /** Paper point under a pointer event. */
  paperAt(e) {
    const r = this.wrap.getBoundingClientRect();
    const k = PPI * this.zoom;
    return [(e.clientX - r.left - this.pan[0]) / k, (e.clientY - r.top - this.pan[1]) / k];
  }
  get tolPaper() { return SNAP_PX / (PPI * this.zoom); }

  /** Client (page) coordinates of a paper point. */
  toClient(q) {
    const r = this.wrap.getBoundingClientRect();
    const k = PPI * this.zoom;
    return { x: r.left + this.pan[0] + q[0] * k, y: r.top + this.pan[1] + q[1] * k };
  }

  /** Paper point of a view point (view coordinates, model inches) of view `id`. */
  viewToPaper(id, p) { const X = this.xfs.get(id); return X ? X.P(p) : null; }

  // ================================================================== events
  bindEvents() {
    const w = this.wrap;
    let pan = null, midDown = { x: 0, y: 0 }, lastMidClick = null;
    w.addEventListener('contextmenu', (e) => e.preventDefault());
    w.addEventListener('wheel', (e) => {
      e.preventDefault();
      // (0.69.0) the piece pointed at and its tooltip go while the sheet moves under the pointer
      if (this.ductHov) this.setDuctHover(null);
      const r = w.getBoundingClientRect();
      let dir = e.deltaY < 0 ? 1 : -1;
      if (this.app.prefs.reverseZoom) dir = -dir;
      this.zoomBy(dir > 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    w.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.app.pointer = { x: e.clientX - w.getBoundingClientRect().left, y: e.clientY - w.getBoundingClientRect().top };
      if (e.button === 1) {
        e.preventDefault();
        // double-click of the wheel (two quick clicks, not two quick pans) fits the sheet
        const now = performance.now();
        if (lastMidClick && now - lastMidClick.t < 350 && Math.hypot(e.clientX - lastMidClick.x, e.clientY - lastMidClick.y) < 6) {
          lastMidClick = null; this.fit(); return;
        }
        midDown = { x: e.clientX, y: e.clientY };
        pan = { x: e.clientX, y: e.clientY, p0: [...this.pan] };
        if (this.ductHov) this.setDuctHover(null);
        w.setPointerCapture(e.pointerId);
        w.classList.add('panning');
        return;
      }
      if (e.target.closest('#dw-navbar')) return;
      const q = this.paperAt(e);
      if (e.button === 2) { this._rdown = { x: e.clientX, y: e.clientY, target: e.target }; return; }
      if (e.button !== 0) return;
      w.setPointerCapture(e.pointerId);
      if (this.tool) { this.tool.down?.(q, e); this.renderOverlay(); return; }
      this.pressSelect(q, e);
    });
    w.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      const r = w.getBoundingClientRect();
      this.app.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (pan) {
        this.pan = [pan.p0[0] + e.clientX - pan.x, pan.p0[1] + e.clientY - pan.y];
        this.applyTransform();
        return;
      }
      const q = this.paperAt(e);
      this.cursor = q;
      if (this.tool) { this.tool.move?.(q, e); this.renderOverlay(); return; }
      if (this.drag) { this.dragMove(q, e); return; }
      if (this.box) { this.box.q = q; this.renderOverlay(); return; }
      // (0.73.0) Tab's choice stays while the pointer does; a grip of the drafting picked lights under it
      if (this.cycle && Math.hypot(q[0] - this.cycle.q[0], q[1] - this.cycle.q[1]) > this.tolPaper * 0.5) this.cycle = null;
      if (this.cycle) return;
      if (gripHoverAt(this, q)) return;
      // (0.79.0) a picked label's or note's leader grips
      if (annoGripHoverAt(this, q)) return;
      // (0.80.0) a picked dimension's grips
      if (dimGripHoverAt(this, q)) return;
      // (0.69.0) a duct plan's duct under the pointer lights and says what it is
      this.hoverAt(q, e);
    });
    w.addEventListener('pointerleave', () => { if (this.ductHov || this.labelHov) { this.labelHov = null; this.setDuctHover(null); this.renderOverlay(); } });
    // (0.112) the press lost - a pointercancel, or the window losing focus mid-press (Alt+Tab): a middle-drag pan stops
    // (it stayed on, the sheet following the pointer), a drag ends where it got to, a window box goes
    const lost = () => {
      if (pan) { pan = null; w.classList.remove('panning'); }
      this.pointerLost();
    };
    w.addEventListener('pointercancel', lost);
    window.addEventListener('blur', lost);
    w.addEventListener('pointerup', (e) => {
      if (pan && e.button === 1) {
        pan = null; w.classList.remove('panning');
        const moved = Math.hypot(e.clientX - midDown.x, e.clientY - midDown.y) >= 4;
        lastMidClick = moved ? null : { t: performance.now(), x: e.clientX, y: e.clientY };
        return;
      }
      if (!this.active) return;
      // (0.73.0) when and where a click let go: the second press of a double-click is no grip's (draftgrips.js)
      if (e.button === 0) this._lastUp = { t: performance.now(), q: this.paperAt(e) };
      if (e.button === 2 && this._rdown) {
        const r = this._rdown;
        this._rdown = null;
        if (Math.hypot(e.clientX - r.x, e.clientY - r.y) < 6) this.contextMenu({ target: r.target, clientX: e.clientX, clientY: e.clientY }, this.paperAt(e));
        return;
      }
      const q = this.paperAt(e);
      if (this.tool) { this.tool.up?.(q, e); this.renderOverlay(); return; }
      if (this.drag) { this.dragEnd(q, e); return; }
      if (this.box) { this.boxEnd(e); return; }
    });
    w.addEventListener('dblclick', (e) => {
      if (!this.active || this.tool || e.button !== 0) return;
      // pointer capture retargets the event to the wrapper: find what is really under the pointer
      const el = document.elementFromPoint(e.clientX, e.clientY) || e.target;
      if (el.closest?.('[data-kind="titleblock"]') || el.closest?.('[data-kind="heading"]')) { this.app.runCommand('drawing.titleBlock'); return; }
      const id = this.targetId(el);
      // (0.69.0) a duct piece double-clicked: its PROPERTIES (it was picked by the first click), never its view's dialog
      if ((!id || this.item(id)?.kind === 'view') && this.ductAt(this.paperAt(e))) {
        const mod = this.ductMod();
        if (mod?.picks.length) { mod.propsClosed = false; mod.renderProps(); }
        return;
      }
      if (id) { this.app.runCommand('drawing.editItem', { id }); return; }
      // anywhere inside the title block (between its lines too) edits it
      const dw = this.drawing;
      const q = this.paperAt(e);
      const tb = dw && titleBlockRect(dw);
      if (tb && q[0] >= tb.x && q[0] <= tb.x + tb.w && q[1] >= tb.y && q[1] <= tb.y + tb.h) this.app.runCommand('drawing.titleBlock');
    });
  }

  /** Selectable id of an SVG element under the pointer (section line / detail circle / view notes -> their view). */
  targetId(el) {
    const g = el?.closest?.('g[data-id]');
    if (!g || !this.paperEl.contains(g)) return null;
    let id = g.getAttribute('data-id');
    const kind = g.getAttribute('data-kind');
    if ((kind === 'mark' || kind === 'note') && id.includes(':')) id = id.split(':')[0];
    return this.item(id) ? id : null;
  }

  setHover(id) {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.applyHover();
  }

  applyHover() {
    for (const el of this.paperEl.querySelectorAll('.dw-hov')) el.classList.remove('dw-hov');
    const id = this.hoverId;
    if (!id) { this.wrap.style.cursor = ''; return; }
    for (const g of this.paperEl.querySelectorAll('g[data-id]')) {
      const gid = g.getAttribute('data-id');
      if (gid === id || gid.startsWith(`${id}:`)) g.classList.add('dw-hov');
    }
    this.wrap.style.cursor = 'pointer';
  }

  pressSelect(q, e) {
    this.ductTipOff();
    // (0.73.0) a grip of the drafting picked: carried (draftgrips.js); Tab's pick under the pointer: that one
    if (gripDown(this, q, e)) return;
    if (annoGripDown(this, q, e)) return;
    if (dimGripDown(this, q, e)) return;
    const cyc = this.cycle && Math.hypot(q[0] - this.cycle.q[0], q[1] - this.cycle.q[1]) <= this.tolPaper * 0.5 ? this.cycle : null;
    this.cycle = null;
    if (cyc && !(e.ctrlKey || e.shiftKey)) {
      const cid = cyc.ids[cyc.i];
      this.clearDuctPicks();
      this.sel.clear();
      this.sel.add(cid);
      this.render();
      this.drag = { q0: q, moved: false, items: [cid].map((sid) => this.snapshotPos(sid)).filter(Boolean) };
      return;
    }
    // (0.70.0) a duct's connector shown on a duct plan: its drag (connect it, stretch the end), a click draws on from it
    if (this.hostConnDown(q, e)) return;
    // (0.71.0) the piece picked, pressed: a move drags it (TAKEOFF's piece drag), a click picks as before
    if (this.hostPieceDown(q, e)) return;
    const id = this.targetId(e.target);
    const add = e.ctrlKey || e.shiftKey;
    const it = id ? this.item(id) : null;
    // a view label drags on its own (the view stays) - its own title, never the words of a duct plan's background
    const g = e.target?.closest?.('g[data-kind="view"]');
    const own = e.target?.tagName === 'text' && !e.target.classList.contains('backtext') && !e.target.classList.contains('matchtext');
    if (id && g && own && !add) {
      const v = this.item(id)?.obj;
      if (v) {
        const t = e.target;
        const at = [Number(t.getAttribute('x')), Number(t.getAttribute('y'))];
        const isSub = t.previousElementSibling?.classList?.contains('underline') || false;
        const base = v.labelOff ? [...v.labelOff] : [at[0] - v.at[0], at[1] - (isSub ? 0.19 : 0) - v.at[1]];
        this.drag = { q0: q, moved: false, items: [{ id, kind: 'label', obj: v, off: base }] };
        return;
      }
    }
    // (0.69.0) a duct plan that is not picked itself: a click picks the duct piece under the pointer (or the view, off the
    // duct), a press and a move boxes duct; Ctrl / Shift + click on a piece adds it even when the view is picked
    const duct = !id || it?.kind === 'view' ? this.ductAt(q) : null;
    if (it?.kind === 'view' && it.obj.type === 'plan' && (!this.sel.has(id) || (add && duct))) {
      this.box = { q0: q, q, add, view: id, hit: duct };
      return;
    }
    if (!id) {
      // re-render only when a selection is cleared: replacing the pressed node would swallow the click / double-click
      // (title block, heading)
      if (!add && this.sel.size) { this.sel.clear(); this.render(); }
      if (!add) this.clearDuctPicks();
      this.box = { q0: q, q, add };
      return;
    }
    // the sheet's own things picked: the duct lets go
    this.clearDuctPicks();
    if (add) {
      if (this.sel.has(id)) this.sel.delete(id); else this.sel.add(id);
      this.render();
      return;
    }
    if (!this.sel.has(id)) { this.sel.clear(); this.sel.add(id); this.render(); }
    // (a duct plan picked itself: a drag moves it, a click on its duct picks the duct)
    this.drag = { q0: q, moved: false, items: [...this.sel].map((sid) => this.snapshotPos(sid)).filter(Boolean), duct };
  }

  boxEnd(e) {
    const b = this.box;
    this.box = null;
    this.renderOverlay();
    if (!b) return;
    const small = Math.hypot(b.q[0] - b.q0[0], b.q[1] - b.q0[1]) < this.tolPaper;
    // (0.69.0) on a duct plan: a click picks its duct piece, else the view itself; a box picks its duct
    if (b.view) {
      if (!small) { this.ductBox(b); return; }
      if (b.hit) { this.ductClick(b.hit, b.add); return; }
      this.clearDuctPicks();
      if (b.add) { if (this.sel.has(b.view)) this.sel.delete(b.view); else this.sel.add(b.view); } else { this.sel.clear(); this.sel.add(b.view); }
      this.render();
      return;
    }
    if (small) return;
    const x0 = Math.min(b.q0[0], b.q[0]), x1 = Math.max(b.q0[0], b.q[0]), y0 = Math.min(b.q0[1], b.q[1]), y1 = Math.max(b.q0[1], b.q[1]);
    const crossing = b.q[0] < b.q0[0];
    if (!b.add) this.sel.clear();
    for (const g of this.paperEl.querySelectorAll('g[data-id]')) {
      const id = this.targetId(g);
      if (!id) continue;
      let bb;
      try { bb = g.getBBox(); } catch { continue; }
      const inside = bb.x >= x0 && bb.y >= y0 && bb.x + bb.width <= x1 && bb.y + bb.height <= y1;
      const touches = bb.x <= x1 && bb.x + bb.width >= x0 && bb.y <= y1 && bb.y + bb.height >= y0;
      if (inside || (crossing && touches)) this.sel.add(id);
    }
    this.render();
  }

  // ================================================================== dragging
  /** Position record of an item for dragging. */
  snapshotPos(id) {
    const it = this.item(id);
    if (!it) return null;
    const o = it.obj;
    if (it.kind === 'view') return { id, kind: 'view', obj: o, at: [...o.at] };
    if (it.kind === 'dim' || it.kind === 'balloon') return { id, kind: it.kind, obj: o, off: [...o.off] };
    if (it.kind === 'note') return { id, kind: 'note', obj: o, off: o.off ? [...o.off] : null, at: o.at ? [...o.at] : null };
    if (it.kind === 'table') return { id, kind: 'table', obj: o, at: [...o.at] };
    if (it.kind === 'mark') return null;
    // (0.67.0) a revision cloud: on a duct plan it keeps its plan inches (paper y runs down, the plan's up)
    if (it.kind === 'cloud') return { id, kind: 'cloud', obj: o, pts: (o.pts || []).map((p) => p.slice()), tag: o.tag ? o.tag.slice() : null, s: o.view ? (this.xfs.get(o.view)?.s || null) : null };
    // (0.72.0) drafting: moved in its own frame (a view's inches, or the paper's; y up in both)
    if (it.kind === 'draft') return o.pinned ? null : { id, kind: 'draft', obj: o, orig: JSON.parse(JSON.stringify(o)), s: o.view ? (this.xfs.get(o.view)?.s || 1) : 1 };
    // (0.65.0) a duct label moves on its own, kept as where it sits from what it names (view.plabels)
    if (it.kind === 'plabel') return { id, kind: 'plabel', obj: o, labelId: it.labelId, anchor: it.label.anchor.slice(), c0: it.label.c.slice(), s: this.xfs.get(o.id)?.s || o.scale || 1 / 48 };
    return null;
  }

  dragMove(q, e) {
    const d = this.drag;
    const dx = q[0] - d.q0[0], dy = q[1] - d.q0[1];
    if (!d.moved) {
      if (Math.hypot(dx, dy) < this.tolPaper * 0.5) return;
      d.moved = true;
      this.doc.history.push('Move');
      // views move with their dependents; dependents that are themselves selected are not moved twice
      const sh = this.sheet;
      const views = d.items.filter((x) => x.kind === 'view');
      const moving = new Set(views.map((x) => x.id));
      d.followers = [];
      for (const x of views) for (const dep of dependents(sh, x.id)) if (!moving.has(dep.id)) { moving.add(dep.id); d.followers.push({ obj: dep, at: [...dep.at] }); }
    }
    const sh = this.sheet;
    for (const x of d.items) {
      if (x.kind === 'view') {
        const ax = alignAxis(x.obj);
        const parentMoving = d.items.some((y) => y.kind === 'view' && y.id === x.obj.parent);
        let ddx = !parentMoving && ax === 'y' ? 0 : dx, ddy = !parentMoving && ax === 'x' ? 0 : dy;
        // --- 0.113.0 c115d --- an auxiliary view slides along its slanted projection line
        if (!parentMoving && ax?.dir) { const k = dx * ax.dir[0] + dy * ax.dir[1]; ddx = k * ax.dir[0]; ddy = k * ax.dir[1]; }
        x.obj.at = [x.at[0] + ddx, x.at[1] + ddy];
      } else if (x.kind === 'label') x.obj.labelOff = [x.off[0] + dx, x.off[1] + dy];
      else if (x.kind === 'dim' || x.kind === 'balloon') x.obj.off = [x.off[0] + dx, x.off[1] + dy];
      else if (x.kind === 'note') { if (x.off) x.obj.off = [x.off[0] + dx, x.off[1] + dy]; else x.obj.at = [x.at[0] + dx, x.at[1] + dy]; }
      else if (x.kind === 'table') x.obj.at = [x.at[0] + dx, x.at[1] + dy];
      else if (x.kind === 'cloud') {
        const ux = x.s ? dx / x.s : dx, uy = x.s ? -dy / x.s : dy;
        x.obj.pts = x.pts.map((p) => [p[0] + ux, p[1] + uy]);
        if (x.tag) x.obj.tag = [x.tag[0] + ux, x.tag[1] + uy];
        // a cloud moved by hand is the person's: Cloud Changes draws its own again beside it, never over it
        delete x.obj.auto;
      } else if (x.kind === 'draft') {
        // (paper y runs down, the frame's up)
        Object.assign(x.obj, translateDraft(JSON.parse(JSON.stringify(x.orig)), [dx / x.s, -dy / x.s]));
      } else if (x.kind === 'plabel') {
        // (paper y runs down, the plan's up)
        const c = [x.c0[0] + dx / x.s, x.c0[1] - dy / x.s];
        if (!x.obj.plabels) x.obj.plabels = {};
        x.obj.plabels[x.labelId] = { ...(x.obj.plabels[x.labelId] || {}), at: [c[0] - x.anchor[0], c[1] - x.anchor[1]] };
        delete x.obj.plabels[x.labelId].hide;
        // it follows the pointer at once; the labels round it make room when it is let go
        const L = this.viewData?.get(x.obj.id)?.labels?.find((y) => y.id === x.labelId);
        if (L) { L.c = c; L.leader = null; L.crowded = false; }
      }
    }
    for (const f of d.followers || []) {
      // a follower moves with whichever of its ancestors moved
      let anc = f.obj, moved = null;
      for (let i = 0; i < 20 && anc?.parent; i++) {
        const p = sh.views.find((v) => v.id === anc.parent);
        const it = d.items.find((y) => y.id === p?.id);
        if (it) { moved = [p.at[0] - it.at[0], p.at[1] - it.at[1]]; break; }
        anc = p;
      }
      if (moved) f.obj.at = [f.at[0] + moved[0], f.at[1] + moved[1]];
    }
    if (!this._dragFrame) {
      this._dragFrame = requestAnimationFrame(() => { this._dragFrame = null; this.render(); });
    }
  }

  /** The press was lost (pointercancel, the window lost focus): no menu from a held right button, a drag let go where
   *  it got to, a window box dropped. */
  pointerLost() {
    this._rdown = null;
    if (this.drag) this.dragEnd();
    if (this.box) { this.box = null; this.renderOverlay(); }
  }

  dragEnd() {
    const d = this.drag;
    this.drag = null;
    // (0.69.0) a click (no move) on the duct of a duct plan picked itself: the duct piece is picked
    if (d && !d.moved && d.duct) { this.ductClick(d.duct, false); return; }
    if (d?.moved) {
      this.doc.touch('move');
      this.app.refreshToolbarState();
      // (0.65.0) a duct label let go: the plan's labels placed again round where it now sits
      if (d.items.some((x) => x.kind === 'plabel')) this.refresh({ recompute: true });
      else this.render();
    }
  }

  /** Nudge the selection by (dx, dy) paper inches (arrow keys). */
  async nudge(dx, dy) {
    if (!this.sel.size) return;
    await this.edit('Nudge', () => {
      this.drag = { q0: [0, 0], moved: true, items: [...this.sel].map((id) => this.snapshotPos(id)).filter(Boolean), followers: [] };
      const sh = this.sheet;
      const moving = new Set(this.drag.items.filter((x) => x.kind === 'view').map((x) => x.id));
      for (const x of this.drag.items.filter((y) => y.kind === 'view')) for (const dep of dependents(sh, x.id)) if (!moving.has(dep.id)) { moving.add(dep.id); this.drag.followers.push({ obj: dep, at: [...dep.at] }); }
      const d = this.drag;
      d.moved = true;
      this.dragMove([dx, dy], { synthetic: true });
      this.drag = null;
    }, { recompute: false });
  }

  // ================================================================== snapping
  buildSnaps() {
    // (0.118.0 c118d) axes: centerlines a dimension stands on - a round face's axis seen from the side (a post, a pipe, a
    // hole's wall: follows the design), a center mark's two lines and a centerline drawn on a view
    const S = { pts: [], circles: [], lines: [], axes: [] };
    const sh = this.sheet;
    for (const v of sh.views) {
      const X = this.xfs.get(v.id);
      const data = v.type === 'detail' ? this.viewData.get(v.parent) : this.viewData.get(v.id);
      if (!X || !data?.curves) continue;
      const clip = v.type === 'detail' && v.detail ? { c: v.at, r: v.detail.r * v.scale } : null;
      const inside = (q) => !clip || Math.hypot(q[0] - clip.c[0], q[1] - clip.c[1]) <= clip.r + 1e-6;
      const assocCircles = new Set();
      for (const b of data.bodies || []) {
        const P = b.snaps?.pts || [];
        for (let k = 0; k + 3 < P.length; k += 4) {
          const p = [P[k], P[k + 1]], q = X.P(p);
          if (inside(q)) S.pts.push({ view: v.id, p, q, body: b.id, ei: P[k + 2], code: P[k + 3], assoc: b.assoc !== false });
        }
        // (0.118.0 c118d) [u0, v0, u1, v1, face, r]: the axis of a round face seen from the side
        const A = b.snaps?.axes || [];
        for (let k = 0; k + 5 < A.length; k += 6) {
          const a = [A[k], A[k + 1]], bb = [A[k + 2], A[k + 3]];
          S.axes.push({ view: v.id, a, b: bb, qa: X.P(a), qb: X.P(bb), body: b.id, fi: A[k + 4], r: A[k + 5], assoc: b.assoc !== false, clip, kind: 'axis' });
        }
        // [u, v, r, index, full, kind]: kind 0 = a circular edge (index: the edge), 1 = a round wall (index: the face)
        const C = b.snaps?.circles || [];
        for (let k = 0; k + 5 < C.length; k += 6) {
          const c = [C[k], C[k + 1]], q = X.P(c);
          if (!inside(q)) continue;
          const wall = C[k + 5] === 1;
          S.circles.push({ view: v.id, c, r: C[k + 2], q, rq: C[k + 2] * X.s, body: b.id, ...(wall ? { fi: C[k + 3] } : { ei: C[k + 3] }), assoc: b.assoc !== false, full: C[k + 4] === 1 });
          assocCircles.add(`${c[0].toFixed(4)},${c[1].toFixed(4)},${C[k + 2].toFixed(4)}`);
        }
      }
      const poly = v.type === 'flat' || v.type === 'blank' || v.type === 'plan' || v.type === 'ductsection';
      // (0.64.0) a duct plan: its walls, what passes under them, its fittings' ends and its background's lines (a
      // dimension from a grid line to a duct); (0.92.0) a duct section: its duct, its ends and joints, the ceiling and the
      // structure (a dimension from the structure to a duct's bottom)
      for (const kind of v.type === 'plan' ? ['visible', 'hidden', 'thin', 'back', 'backDash'] : v.type === 'ductsection' ? ['visible', 'thin', 'back'] : ['visible', 'hidden', 'bend']) {
        // (0.73.0) a background line Linework hid on this sheet is not there to snap to; the rest keep where they are in
        // the background (kind, pi) for Linework to find
        const lw = v.type === 'plan' ? v.linework?.[kind] : null;
        (data.curves[kind] || []).forEach((pl, pi) => {
          const n = pl.length;
          if (n < 4 || lw?.[pi] === 'none') return;
          if (poly) {
            for (let k = 0; k + 1 < n; k += 2) { const p = [pl[k], pl[k + 1]], q = X.P(p); if (inside(q)) S.pts.push({ view: v.id, p, q }); }
            for (let k = 0; k + 3 < n; k += 2) { const a = [pl[k], pl[k + 1]], b = [pl[k + 2], pl[k + 3]]; S.lines.push({ view: v.id, a, b, qa: X.P(a), qb: X.P(b), kind, pi }); }
          } else {
            for (const p of [[pl[0], pl[1]], [pl[n - 2], pl[n - 1]]]) { const q = X.P(p); if (inside(q)) S.pts.push({ view: v.id, p, q }); }
            if (n === 4) { const a = [pl[0], pl[1]], b = [pl[2], pl[3]]; S.lines.push({ view: v.id, a, b, qa: X.P(a), qb: X.P(b), kind, pi }); }
          }
        });
      }
      // (0.77.0, update D1) a duct plan's duct as itself - its straights' center lines and walls, its lines' ends and bends,
      // its devices' middles - and its background's grid lines and walls: what a dimension is anchored to (plandims.js)
      const job = v.type === 'plan' && data.plan ? this.app.takeoffWs?.job : null;
      if (job) {
        const box = Array.isArray(data.bbox) ? data.bbox : null;
        // (what Temporary Hide/Isolate leaves out is not there to snap to)
        const shown = this.tempOf?.() ? new Set((this.ductTargets() || []).map((t) => t.key)) : null;
        const seen = (run) => !shown || shown.has(`run:${run}`);
        // (0.82.0) drawn single line (Coarse): its center lines only, no walls to snap to
        const one = data.detail === 'coarse';
        for (const l of ductLines(job, box)) if (seen(l.run) && !(one && l.side)) S.lines.push({ view: v.id, a: l.a, b: l.b, qa: X.P(l.a), qb: X.P(l.b), kind: 'duct', ref: l.ref });
        const seenDev = (d) => !shown || shown.has(`${d.kind}:${d.tag}`);
        for (const pt of ductPoints(job, box)) if (pt.ref.vtx ? seen(pt.ref.vtx.run) : seenDev(pt.ref.dev)) S.pts.push({ view: v.id, p: pt.p, q: X.P(pt.p), ref: pt.ref });
        for (const g of ['grid', 'wall']) {
          for (const pl of data.backRefs?.[g] || []) {
            for (let k = 0; k + 3 < pl.length; k += 2) { const a = [pl[k], pl[k + 1]], b = [pl[k + 2], pl[k + 3]]; S.lines.push({ view: v.id, a, b, qa: X.P(a), qb: X.P(b), kind: g, ref: { g } }); }
          }
        }
      }
      for (const c of data.circles || []) {
        const k = `${c.c[0].toFixed(4)},${c.c[1].toFixed(4)},${c.r.toFixed(4)}`;
        if (assocCircles.has(k)) continue;
        const q = X.P(c.c);
        if (!inside(q)) continue;
        S.circles.push({ view: v.id, c: c.c, r: c.r, q, rq: c.r * X.s, full: c.full });
        S.pts.push({ view: v.id, p: c.c, q, code: 3 });
      }
    }
    // (0.118.0 c118d) the center marks' lines (through the circle's centre: a dimension to one stands on that centre)
    // and the centerlines drawn on a view (one on a round face's axis stands on that axis)
    for (const m of sh.marks || []) {
      const X = this.xfs.get(m.view);
      if (!X) continue;
      if (m.kind === 'centermark' && Array.isArray(m.c)) {
        const q = X.P(m.c), half = (m.size || Math.max(0.12, Math.min(0.5, (m.r || 0.1) * X.s * 2.4))) / 2;
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const qa = [q[0] - dx * half, q[1] - dy * half], qb = [q[0] + dx * half, q[1] + dy * half];
          S.axes.push({ view: m.view, a: X.U(qa), b: X.U(qb), qa, qb, mark: m.id, kind: 'centermark' });
        }
      } else if (m.kind === 'centerline' && Array.isArray(m.a) && Array.isArray(m.b)) {
        S.axes.push({ view: m.view, a: m.a, b: m.b, qa: X.P(m.a), qb: X.P(m.b), mark: m.id, kind: 'centerline' });
      }
    }
    // --- 0.113.0 c115d --- nothing to snap to where a break took the part out or a crop leaves it off
    for (const v of sh.views) {
      const X = this.xfs.get(v.id);
      if (!X?.keep) continue;
      const off = (s) => s.view === v.id && !X.keep(s.p || s.c || [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]);
      S.pts = S.pts.filter((s) => !off(s)); S.circles = S.circles.filter((s) => !off(s)); S.lines = S.lines.filter((s) => !off(s));
      S.axes = S.axes.filter((s) => !off(s));
    }
    // (0.72.0) the sheet's drafting: its ends, middles, centers, quadrants and points, and its lines and arcs on the paper
    // (the drafting tools snap to them and to where they cross: drafttools.js)
    S.dpts = [];
    S.delems = [];
    for (const d of sh.drafts || []) {
      const X = frameOf(d, this.xfs);
      if (!X) continue;
      try {
        for (const sp of draftSnaps(d)) S.dpts.push({ id: d.id, view: d.view || null, kind: sp.kind, p: sp.p, q: X.P(sp.p) });
        for (const el of draftElems(d)) {
          const view = d.view || null;
          if (el.t === 'line') S.delems.push({ id: d.id, view, el: { t: 'line', a: X.P(el.a), b: X.P(el.b) } });
          else if (el.t === 'circle') S.delems.push({ id: d.id, view, el: { t: 'circle', c: X.P(el.c), r: el.r * X.s } });
          else if (el.t === 'arc') S.delems.push({ id: d.id, view, el: { t: 'arc', c: X.P(el.c), r: el.r * X.s, a0: -el.a0, da: -el.da } });
        }
      } catch (e) { console.warn(e); }
    }
    // (0.73.0, update B4) the object snaps' scene (draftsnap.js), made when a tool first asks for it
    let scene = null;
    Object.defineProperty(S, 'scene', { get: () => (scene ||= this.snapScene(S)), enumerable: false });
    this.snaps = S;
  }

  /**
   * (0.73.0) Every point and curve of the sheet on the paper for the object snaps (draftsnap.js): the drafting's, the
   * views' (their corners and ends, the middles of their longer lines, their circles' centers and quadrants, a duct's
   * walls, the background's lines) and the duct's own on each duct plan: its center lines, their ends, bends and middles,
   * and its air devices, boxes and units.
   */
  snapScene(S) {
    const pts = [], elems = [];
    for (const s of S.dpts || []) pts.push({ q: s.q, kind: s.kind, id: s.id, view: s.view, src: 'draft' });
    for (const e of S.delems || []) elems.push({ el: e.el, id: e.id, view: e.view ?? null, src: 'draft' });
    for (const s of S.pts) pts.push({ q: s.q, kind: s.code === 3 ? 'center' : s.code === 2 || s.code === 8 ? 'mid' : 'end', view: s.view, src: 'view' });
    for (const c of S.circles) {
      elems.push({ el: { t: 'circle', c: c.q, r: c.rq }, view: c.view, src: 'view' });
      pts.push({ q: c.q, kind: 'center', view: c.view, src: 'view' });
      if (c.full !== false) for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) pts.push({ q: [c.q[0] + dx * c.rq, c.q[1] + dy * c.rq], kind: 'quad', view: c.view, src: 'view' });
    }
    for (const l of S.lines) {
      elems.push({ el: { t: 'line', a: l.qa, b: l.qb }, view: l.view, src: 'view' });
      if (Math.hypot(l.qb[0] - l.qa[0], l.qb[1] - l.qa[1]) > 0.15) pts.push({ q: [(l.qa[0] + l.qb[0]) / 2, (l.qa[1] + l.qb[1]) / 2], kind: 'mid', view: l.view, src: 'view' });
    }
    // the duct's center lines and what it serves, on each duct plan (inside its crop)
    const job = this.app.takeoffWs?.job;
    const ok = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
    for (const v of job ? this.sheet?.views || [] : []) {
      if (v.type !== 'plan') continue;
      const X = this.xfs.get(v.id), d = this.viewData.get(v.id);
      if (!X || !d?.plan) continue;
      const b = Array.isArray(d.bbox) ? d.bbox : null;
      const inside = (p) => !b || (p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]);
      for (const r of job.runs || []) {
        const P = (r.pts || []).filter(ok).map((p) => [p[0], p[1]]);
        for (let i = 0; i < P.length; i++) {
          if (inside(P[i])) pts.push({ q: X.P(P[i]), kind: 'end', view: v.id, src: 'duct' });
          if (i + 1 >= P.length || !(inside(P[i]) || inside(P[i + 1]))) continue;
          elems.push({ el: { t: 'line', a: X.P(P[i]), b: X.P(P[i + 1]) }, view: v.id, src: 'duct' });
          const m = [(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2];
          if (inside(m)) pts.push({ q: X.P(m), kind: 'mid', view: v.id, src: 'duct' });
        }
      }
      for (const list of [job.terminals, job.vavs, job.equipment]) {
        for (const t of list || []) if (ok(t?.xy) && inside(t.xy)) pts.push({ q: X.P([t.xy[0], t.xy[1]]), kind: 'node', view: v.id, src: 'duct' });
      }
    }
    return { pts, elems };
  }

  /**
   * Snap at paper point q. kinds: Set of 'point' | 'circle' | 'line'. view: only that view.
   * Returns {type, view, p (view coords), q (paper), ...} or null.
   */
  snapAt(q, { kinds = new Set(['point', 'circle', 'line']), view = null } = {}) {
    const tol = this.tolPaper;
    const S = this.snaps;
    let pt = null, dp = tol;
    if (kinds.has('point')) {
      for (const s of S.pts) {
        if (view && s.view !== view) continue;
        // (0.118.0 c118d) an arc's middle when the arc itself can be picked there: the arc (a slot's arcs, a round end)
        if (s.code === 8 && kinds.has('circle')) continue;
        const d = Math.hypot(s.q[0] - q[0], s.q[1] - q[1]);
        if (d < dp - 1e-9 || (pt && Math.abs(d - dp) < 1e-9 && ((s.body && !pt.body) || (s.ref && !pt.ref)))) { dp = d; pt = s; }
      }
    }
    let ci = null, dc = tol;
    if (kinds.has('circle')) {
      for (const c of S.circles) {
        if (view && c.view !== view) continue;
        const d = Math.abs(Math.hypot(c.q[0] - q[0], c.q[1] - q[1]) - c.rq);
        if (d < dc || (ci && Math.abs(d - dc) < 1e-9 && c.body && !ci.body)) { dc = d; ci = c; }
      }
    }
    let li = null, dl = tol;
    if (kinds.has('line')) {
      for (const l of S.lines) {
        if (view && l.view !== view) continue;
        const d = segDist(q, l.qa, l.qb);
        // (0.77.0) a duct's own line, a grid line or a wall wins over the drawn line it lies on
        if (d < dl - 1e-9 || (li && Math.abs(d - dl) < 1e-6 && l.ref && !li.ref)) { dl = d; li = l; }
      }
    }
    // points win when the cursor is right on them or nearer than any curve; else the nearest curve (circles first)
    if (pt && (dp < 0.5 * tol || ((!ci || dp <= dc) && (!li || dp <= dl)))) return { type: 'point', ...pt };
    // (0.118.0 c118d) a point on a centerline (a round face's axis, a center mark's line, a centerline drawn on the view):
    // nearer than the lines and circles about, it is the point picked
    if (kinds.has('point')) {
      const ax = this.axisSnapAt(q, { view, tol });
      if (ax && (!ci || ax.d <= dc) && (!li || ax.d <= dl)) return ax.snap;
    }
    if (ci && (!li || dc <= dl)) return { type: 'circle', ...ci };
    if (li) return { type: 'line', ...li };
    if (pt) return { type: 'point', ...pt };
    return null;
  }

  /**
   * (0.118.0 c118d) The centerline under paper point q (snaps.axes: a round face's axis seen from the side, a center
   * mark's lines, a centerline drawn on a view), within tol: { d, snap } with snap a point snap at the foot of q on it -
   * { type: 'point', view, p, q, axis (the axis entry), t (0..1 along it) } - or null. A center mark's line stands on the
   * mark's centre (a horizontal dimension to its upright line measures to the centre).
   */
  axisSnapAt(q, { view = null, tol = this.tolPaper } = {}) {
    let best = null, bd = tol;
    for (const l of this.snaps?.axes || []) {
      if (view && l.view !== view) continue;
      const dx = l.qb[0] - l.qa[0], dy = l.qb[1] - l.qa[1], L2 = dx * dx + dy * dy;
      if (!(L2 > 0)) continue;
      const t = Math.max(0, Math.min(1, ((q[0] - l.qa[0]) * dx + (q[1] - l.qa[1]) * dy) / L2));
      const f = [l.qa[0] + dx * t, l.qa[1] + dy * t];
      if (l.clip && Math.hypot(f[0] - l.clip.c[0], f[1] - l.clip.c[1]) > l.clip.r + 1e-6) continue;
      const d = Math.hypot(q[0] - f[0], q[1] - f[1]);
      // (a round face's own axis before a mark drawn on it)
      if (d < bd - 1e-9 || (best && Math.abs(d - bd) < 1e-9 && l.body && !best.l.body)) { bd = d; best = { l, t, f, d }; }
    }
    if (!best) return null;
    const { l, t, f } = best;
    const X = this.xfs.get(l.view);
    if (!X) return null;
    const p = [l.a[0] + (l.b[0] - l.a[0]) * t, l.a[1] + (l.b[1] - l.a[1]) * t];
    return { d: best.d, snap: { type: 'point', view: l.view, p, q: f, axis: l, t } };
  }

  /** (0.73.0) A duct plan's background line under paper point q (Linework): { view, kind ('back' | 'backDash'), pi } or null. */
  backgroundLineAt(q) {
    let best = null, bd = this.tolPaper;
    for (const l of this.snaps?.lines || []) {
      if (l.kind !== 'back' && l.kind !== 'backDash') continue;
      const d = segDist(q, l.qa, l.qb);
      if (d < bd) { bd = d; best = l; }
    }
    return best ? { view: best.view, kind: best.kind, pi: best.pi } : null;
  }

  /** The associative snap point at a view point (same view coords), for anchoring line ends to model edges. */
  assocAt(view, p) {
    let best = null, bd = 1e-4 * (1 + Math.hypot(p[0], p[1]));
    for (const s of this.snaps.pts) {
      if (s.view !== view || !s.body) continue;
      const d = Math.hypot(s.p[0] - p[0], s.p[1] - p[1]);
      if (d <= bd) { bd = d; best = s; }
    }
    return best;
  }

  /** (0.118.0 c118d) A view's drawn (visible) lines on the paper, [x1, y1, x2, y2] each: what a dimension stands off. */
  viewPaperSegs(viewId) {
    const v = this.sheet?.views.find((x) => x.id === viewId);
    const d = this.viewData.get(v?.type === 'detail' ? v.parent : viewId), X = this.xfs.get(viewId), out = [];
    if (!d?.curves || !X) return out;
    for (const pl of d.curves.visible || []) for (let k = 0; k + 3 < pl.length; k += 2) { const p = X.P([pl[k], pl[k + 1]]), q = X.P([pl[k + 2], pl[k + 3]]); out.push([p[0], p[1], q[0], q[1]]); }
    return out;
  }

  /** Model views that can carry dimensions (not iso, sections and details drawn as they are). */
  dimensionableViews() {
    const sh = this.sheet;
    return (sh?.views || []).filter((v) => (v.type === 'base' && !ORIENTS[v.orient]?.iso) || (v.type === 'projected' && !String(v.side || '').startsWith('iso')));
  }

  /**
   * Auto Dimension (automation): a made part's dimensions on views of the open sheet (all model views, or viewIds in
   * that order) as one undo step — overall sizes once, hole sizes once with their count, hole positions from the left
   * and bottom edges (src/drawings/autodim.js). Anchored to model edges: they follow design changes.
   */
  async autoDimension({ viewIds = null, overall = true, holes = true, positions = true } = {}) {
    const sh = this.sheet;
    if (!sh) throw new Error('No drawing is open');
    await this.refresh();
    const views = viewIds ? viewIds.map((id) => sh.views.find((v) => v.id === id)).filter(Boolean) : this.dimensionableViews();
    const input = [];
    for (const v of views) {
      const d = this.viewData.get(v.id);
      const X = this.xfs.get(v.id);
      if (!d || !X || d.error || !d.curves) continue;
      // where the view's lines reach: in paper (to place the dimensions) and in view coordinates (round ends)
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const ext = [Infinity, Infinity, -Infinity, -Infinity];
      for (const pl of d.curves.visible || []) {
        for (let k = 0; k + 1 < pl.length; k += 2) {
          const u = pl[k], w = pl[k + 1];
          ext[0] = Math.min(ext[0], u); ext[1] = Math.min(ext[1], w); ext[2] = Math.max(ext[2], u); ext[3] = Math.max(ext[3], w);
          const q = X.P([u, w]);
          x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
        }
      }
      if (!(x1 > x0)) continue;
      // the view's drawn lines on paper: callout text keeps clear of them
      const entry = this.model?.views?.find((e) => e.id === v.id);
      const lines = entry ? [...(entry.curves?.visible || []), ...(entry.curves?.hidden || [])] : [];
      input.push({
        id: v.id, label: v.label, frame: d.frame ? { x: d.frame.x, y: d.frame.y } : null, box: [x0, y0, x1, y1], ext, scale: X.s, lines,
        pts: this.snaps.pts.filter((p) => p.view === v.id), circles: this.snaps.circles.filter((c) => c.view === v.id),
      });
    }
    const style = { ...DEFAULT_STYLE, ...(this.drawing.style || {}) };
    const fixed = new Set(sh.views.filter((v) => v.labelOff || v.type === 'detail').map((v) => v.id));
    // run again: the dimensions it made before on these views make way for the new ones (dimensions added by hand stay)
    const ids = new Set(views.map((v) => v.id));
    const replaced = new Set(sh.dims.filter((d) => d.auto && ids.has(d.view)).map((d) => d.id));
    const plan = planAutoDims(input, { overall, holes, positions, style, obstacles: sheetObstacles(this.model, fixed, replaced) });
    const made = [];
    const end = async (pt) => (pt.circle ? this.anchorFor({ ...pt.circle, type: 'circle' }) : this.anchorFor({ ...pt, type: 'point' }));
    for (const p of plan.dims) {
      const v = sh.views.find((x) => x.id === p.view);
      const off = [p.at[0] - v.at[0], p.at[1] - v.at[1]];
      if (p.kind === 'linear') {
        made.push({ id: did('d'), kind: 'linear', view: p.view, orient: p.orient, a: await end(p.a), b: await end(p.b), off, auto: true, what: p.what });
      } else {
        const an = await this.anchorFor({ ...p.circle, type: 'circle' });
        made.push({ id: did('d'), kind: p.kind, view: p.view, circle: { ...an, c: p.circle.c, r: p.circle.r }, off, denom: HOLE_DENOM, ...(p.qty > 1 ? { qty: p.qty } : {}), auto: true, what: p.what });
      }
    }
    if (made.length || replaced.size) {
      await this.edit('Auto Dimension', (d, s) => {
        s.dims = s.dims.filter((x) => !replaced.has(x.id));
        for (const m of made) { const { what, ...dm } = m; s.dims.push(dm); }
      }, { recompute: false });
    }
    return { made, skipped: plan.skipped, replaced: replaced.size };
  }

  /**
   * Anchor record for a snap (asks the kernel for the edge signature when the snap is associative). A part's own view
   * shows it as made (views.js pose): its edges are signed as made too (made), so the anchor is found where the view
   * drew it wherever the part is moved to.
   */
  async anchorFor(s) {
    if (!s) return null;
    // (0.77.0) on a duct plan: the duct, the device or the background line it stands on (plandims.js), so it follows
    const onRef = anchorOfRef(s, this.app.takeoffWs?.job);
    if (onRef) return onRef;
    const p = s.c || s.p;
    const v = this.sheet?.views.find((x) => x.id === s.view);
    const made = !!this.viewData.get(v?.type === 'detail' ? v.parent : s.view)?.asMade;
    // (0.118.0 c118d) a point on a centerline: on a round face's axis it stays there (its part of the face's length); on
    // a center mark's line it is the mark's centre, kept on the circle the mark is on; on a centerline drawn on the view,
    // the axis it lies on when there is one, else the point picked
    if (s.axis) {
      const l = s.axis;
      if (l.kind === 'centermark') {
        const m = (this.sheet?.marks || []).find((x) => x.id === l.mark);
        if (m?.ref?.sig) return { ...JSON.parse(JSON.stringify(m.ref)), p: [...m.c] };
        if (m) return { p: [...m.c] };
      }
      let ax = l.kind === 'axis' ? l : null, t = s.t;
      if (!ax) {
        const on = (this.snaps?.axes || []).find((o) => o.kind === 'axis' && o.view === s.view && segDist(s.q, o.qa, o.qb) < 1e-4);
        if (on) { ax = on; const dx = on.b[0] - on.a[0], dy = on.b[1] - on.a[1]; t = ((s.p[0] - on.a[0]) * dx + (s.p[1] - on.a[1]) * dy) / ((dx * dx + dy * dy) || 1); }
      }
      if (ax?.body && ax.assoc !== false) {
        try {
          const sg = (await this.app.kernel.call('sig', { index: this.doc.marker - 1, bodyId: ax.body, kind: 'face', i: ax.fi, ...(made ? { made } : {}) })).sig;
          return { p: [...p], sig: sg, body: ax.body, kind: 'axis', at: 'axis', t: Math.round(Math.max(0, Math.min(1, t)) * 1e6) / 1e6, ...(made ? { made: true } : {}) };
        } catch { /* a plain point */ }
      }
      return { p: [...p] };
    }
    const src = s.body ? s : (s.type === 'point' ? this.assocAt(s.view, s.p) : null);
    const an = { p: [...p] };
    const sig = async (kind, i) => (await this.app.kernel.call('sig', { index: this.doc.marker - 1, bodyId: src.body, kind, i, ...(made ? { made } : {}) })).sig;
    if (src?.body && src.assoc !== false && src.fi !== undefined && s.type === 'circle') {
      // a hole known by its wall: the face (its axis is the centre)
      try {
        an.sig = await sig('face', src.fi);
        an.body = src.body;
        an.kind = 'face';
        an.at = 'c';
        if (made) an.made = true;
      } catch { /* plain point */ }
    } else if (src?.body && src.assoc !== false && src.ei !== undefined) {
      try {
        an.sig = await sig('edge', src.ei);
        an.body = src.body;
        an.at = s.type === 'circle' ? 'c' : ['s', 'e', 'm', 'c', 'u+', 'u-', 'v+', 'v-', 'm'][src.code] || 's';
        if (made) an.made = true;
      } catch { /* plain point */ }
    }
    return an;
  }

  // ================================================================== overlay (tool previews, snap marker, box)
  renderOverlay() {
    const parts = [];
    // (0.73.0) the grid (F7), under everything
    try { parts.push(gridMarkup(this)); } catch (e) { console.warn(e); }
    // (0.69.0) the takeoff's duct picked on a duct plan, and the piece pointed at
    try { parts.push(this.ductMarkup()); } catch (e) { console.warn(e); }
    // (0.70.0) a TAKEOFF tool's drawing on the plan, what it would make, the duct's connectors
    try { parts.push(this.hostMarkup()); } catch (e) { console.warn(e); }
    // (0.74.0) the Shop Drawing Check's rings, Show Disconnects' open ends (never printed)
    try { parts.push(this.check.markup()); } catch (e) { console.warn(e); }
    // (0.76.0) the Changes from the Contract Drawings' deltas, while its panel is open (never printed)
    try { parts.push(this.changes.markup()); } catch (e) { console.warn(e); }
    // (0.75.0) the cyan frame round the duct plans while something is temporarily hidden
    try { parts.push(tempMarkup(this)); } catch (e) { console.warn(e); }
    if (this.box) {
      const b = this.box;
      const x = Math.min(b.q0[0], b.q[0]), y = Math.min(b.q0[1], b.q[1]);
      const crossing = b.q[0] < b.q0[0];
      parts.push(`<rect x="${f4(x)}" y="${f4(y)}" width="${f4(Math.abs(b.q[0] - b.q0[0]))}" height="${f4(Math.abs(b.q[1] - b.q0[1]))}" fill="rgba(47,143,216,.08)" stroke="#2f8fd8" stroke-width="${f4(1 / (PPI * this.zoom))}" ${crossing ? `stroke-dasharray="${f4(4 / (PPI * this.zoom))}"` : ''}/>`);
    }
    if (this.tool?.overlay) { try { parts.push(this.tool.overlay(this)); } catch (e) { console.warn(e); } }
    // (0.73.0) the grips of the drafting picked
    if (!this.tool) { try { parts.push(gripsMarkup(this)); } catch (e) { console.warn(e); } }
    if (!this.tool) { try { parts.push(annoGripsMarkup(this)); } catch (e) { console.warn(e); } }
    if (!this.tool) { try { parts.push(dimGripsMarkup(this)); } catch (e) { console.warn(e); } }
    this.overlay.innerHTML = parts.join('');
  }

  /** Overlay marker of a snap (square = point, circle = circle, line highlight). */
  snapMarkup(s) {
    if (!s) return '';
    const k = 1 / (PPI * this.zoom);
    // (0.77.0) what a duct plan's snap is on, by the pointer: "SA-1 center line", "Grid line", "S-3"
    const words = s.ref || s.kind === 'grid' || s.kind === 'wall' ? snapWords(s) : '';
    if (words) {
      // (by the pointer on a line: a grid line runs the plan's length)
      const c = this.cursor, dx = s.qb?.[0] - s.qa?.[0], dy = s.qb?.[1] - s.qa?.[1], L2 = dx * dx + dy * dy;
      const tt = s.type === 'line' && c && L2 > 0 ? Math.max(0, Math.min(1, ((c[0] - s.qa[0]) * dx + (c[1] - s.qa[1]) * dy) / L2)) : 0.5;
      const at = s.type === 'line' ? [s.qa[0] + dx * tt, s.qa[1] + dy * tt] : s.q;
      // (on a white tag of its own, clear of the line it names)
      const tw = words.length * 6.2 * k + 8 * k, th = 15 * k, tx = at[0] + 10 * k, ty = at[1] - 10 * k - th;
      const tag = `<rect x="${f4(tx)}" y="${f4(ty)}" width="${f4(tw)}" height="${f4(th)}" rx="${f4(3 * k)}" fill="#ffffff" fill-opacity=".92" stroke="#1f7ac0" stroke-width="${f4(1 * k)}"/>`
        + `<text x="${f4(tx + 4 * k)}" y="${f4(ty + 11 * k)}" font-size="${f4(11 * k)}" font-family="Arial, Helvetica, sans-serif" fill="#1f7ac0">${words.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</text>`;
      return this.snapMarkup({ ...s, ref: null, kind: null }) + tag;
    }
    // (0.118.0 c118d) a point on a centerline: the centerline lit, a diamond where the point is
    if (s.type === 'point' && s.axis) {
      const r = 4.5 * k, l = s.axis;
      return `<line x1="${f4(l.qa[0])}" y1="${f4(l.qa[1])}" x2="${f4(l.qb[0])}" y2="${f4(l.qb[1])}" stroke="#1f7ac0" stroke-width="${f4(2 * k)}" stroke-dasharray="${f4(8 * k)} ${f4(3 * k)} ${f4(2 * k)} ${f4(3 * k)}"/>`
        + `<path d="M${f4(s.q[0])} ${f4(s.q[1] - r)}L${f4(s.q[0] + r)} ${f4(s.q[1])}L${f4(s.q[0])} ${f4(s.q[1] + r)}L${f4(s.q[0] - r)} ${f4(s.q[1])}Z" fill="none" stroke="#1f7ac0" stroke-width="${f4(1.5 * k)}"/>`;
    }
    // (0.118.0 c118d) an edge's middle: a triangle
    if (s.type === 'point' && (s.code === 2 || s.code === 8)) {
      const r = 4.5 * k;
      return `<path d="M${f4(s.q[0])} ${f4(s.q[1] - r)}L${f4(s.q[0] + r)} ${f4(s.q[1] + 0.8 * r)}L${f4(s.q[0] - r)} ${f4(s.q[1] + 0.8 * r)}Z" fill="none" stroke="${s.body ? '#1f7ac0' : '#7a8794'}" stroke-width="${f4(1.5 * k)}"/>`;
    }
    if (s.type === 'point') {
      const r = 4 * k;
      const col = s.body ? '#1f7ac0' : '#7a8794';
      return `<rect x="${f4(s.q[0] - r)}" y="${f4(s.q[1] - r)}" width="${f4(2 * r)}" height="${f4(2 * r)}" fill="none" stroke="${col}" stroke-width="${f4(1.5 * k)}"/>`;
    }
    if (s.type === 'circle') return `<circle cx="${f4(s.q[0])}" cy="${f4(s.q[1])}" r="${f4(s.rq)}" fill="none" stroke="#1f7ac0" stroke-width="${f4(2 * k)}"/>`;
    if (s.type === 'line') return `<line x1="${f4(s.qa[0])}" y1="${f4(s.qa[1])}" x2="${f4(s.qb[0])}" y2="${f4(s.qb[1])}" stroke="#1f7ac0" stroke-width="${f4(2.5 * k)}"/>`;
    return '';
  }

  /** Overlay markup of a dimension preview (paper dim object, render.js layout). */
  dimMarkup(dim, color = '#1f7ac0') {
    const L = layoutDim(dim);
    if (!L) return '';
    let s = '';
    for (const sg of L.segments) s += `<line x1="${f4(sg.p[0])}" y1="${f4(sg.p[1])}" x2="${f4(sg.p[2])}" y2="${f4(sg.p[3])}" stroke="${color}" stroke-width="0.008"/>`;
    if (L.arc) {
      const a = L.arc;
      const p0 = [a.c[0] + a.r * Math.cos(a.a0), a.c[1] + a.r * Math.sin(a.a0)], p1 = [a.c[0] + a.r * Math.cos(a.a1), a.c[1] + a.r * Math.sin(a.a1)];
      s += `<path d="M${f4(p0[0])} ${f4(p0[1])}A${f4(a.r)} ${f4(a.r)} 0 ${a.a1 - a.a0 > Math.PI ? 1 : 0} 1 ${f4(p1[0])} ${f4(p1[1])}" fill="none" stroke="${color}" stroke-width="0.008"/>`;
    }
    // (0.80.0, update D4) an arc length's arc tails and its arc mark
    for (const a of [...(L.arcExt || []), L.sym].filter(Boolean)) s += `<path d="${a.d}" fill="none" stroke="${color}" stroke-width="0.008"/>`;
    for (const ar of L.arrows) s += `<polygon points="${ar.pts.map(f4).join(' ')}" fill="${color}"/>`;
    // (0.78.0) a spot elevation's words are its lines (Top & Bottom: two)
    const strOf = (k) => (Array.isArray(dim.lines) ? String(dim.lines[k] ?? '') : typeof dim.text === 'string' ? dim.text : partsToString(dim.text));
    [L.text, L.text2].forEach((t, k) => {
      if (!t) return;
      s += `<text x="${f4(t.x)}" y="${f4(t.y)}" font-size="${f4(t.size)}" font-family="Arial, Helvetica, sans-serif" text-anchor="${t.anchor}" fill="${color}" transform="rotate(${f4(t.angle)} ${f4(t.x)} ${f4(t.y)})">${escapeXml(strOf(k))}</text>`;
    });
    return s;
  }

  /** Ghost of a view's curves at paper `at` (used while placing views). */
  ghostMarkup(data, at, s, clip = null, center = null) {
    if (!data?.curves) return '';
    const X = xform(at, center || data.center, s);
    let d = '';
    let n = 0;
    for (const pl of [...(data.curves.visible || []), ...(data.curves.bend || [])]) {
      for (let k = 0; k + 1 < pl.length; k += 2) {
        const q = X.P([pl[k], pl[k + 1]]);
        d += `${k ? 'L' : 'M'}${f4(q[0])} ${f4(q[1])}`;
        n++;
      }
      if (n > 60000) break;
    }
    const k = 1 / (PPI * this.zoom);
    let out = `<path d="${d}" fill="none" stroke="#2f8fd8" stroke-opacity=".8" stroke-width="${f4(1.2 * k)}"/>`;
    if (clip) out = `<g>${out}</g><circle cx="${f4(at[0])}" cy="${f4(at[1])}" r="${f4(clip)}" fill="none" stroke="#2f8fd8" stroke-dasharray="${f4(5 * k)}" stroke-width="${f4(k)}"/>`;
    return out;
  }

  // ================================================================== tools
  /** Start an interactive tool (dimension, text, placing views ...). */
  startTool(tool) {
    this.endTool();
    this.tool = tool;
    this.setHover(null);
    this.wrap.classList.add('tooling');
    this.app.setCommand({
      id: tool.id, hint: tool.hint,
      cancel: () => { if (this.tool === tool) { this.tool = null; tool.cancel?.(); this.wrap.classList.remove('tooling'); this.renderOverlay(); } },
      enter: async () => { if (tool.enter) await tool.enter(); else this.app.cancelCommand(); },
      key: (e) => tool.key?.(e),
    });
    this.renderOverlay();
  }

  endTool() {
    if (!this.tool) return;
    const t = this.tool;
    this.tool = null;
    t.cancel?.();
    this.wrap.classList.remove('tooling');
    if (this.app.command?.id === t.id) this.app.endCommand();
    this.renderOverlay();
  }

  hint(text) { this.app.updateHint(text); }

  // ================================================================== keys
  /** Keys in the DRAWING workspace (called by App.onKey before the global shortcuts). true = handled. */
  key(e) {
    const k = e.key;
    if (k === 'F6') { this.fit(); return true; }
    // (0.73.0) the drafting aids' keys: F3 OSNAP, F7 GRID, F8 ORTHO, F9 SNAP, F10 POLAR, F11 OTRACK, F12 DYN (draftstatus.js)
    if (modeKey(this.app, e)) return true;
    // (0.70.0) a TAKEOFF tool on the sheet takes its own keys first (Enter, Backspace, a length typed)
    if (this.tool?.hostKeys && k !== 'Escape' && this.tool.key?.(e) === true) return true;
    // (0.73.0) Tab through what is under the pointer (draftgrips.js), when two or more of the sheet's own are
    if (cycleKey(this, e)) return true;
    // (0.69.0) Tab over a duct piece, the two-letter keys (ductsheet.js)
    if (this.ductKey(e)) return true;
    if (k === 'Escape') {
      if (this.tool) { if (this.tool.escape?.() === true) { this.renderOverlay(); return true; } this.app.cancelCommand(); return true; }
      if (this.app.command) return false;
      const mod = this.ductMod();
      if (this.sel.size || mod?.picks.length) { this.sel.clear(); this.clearDuctPicks(); this.render(); return true; }
      return true;
    }
    if (k === 'Delete' || k === 'Backspace') { if (!this.tool) this.deleteSelection(); return true; }
    // (0.71.0) the duct picked: the arrow keys nudge it (ducthost.js)
    if (k.startsWith('Arrow') && !this.sel.size && !this.tool && this.hostNudge(e)) return true;
    if (k.startsWith('Arrow') && this.sel.size && !this.tool) {
      const st = e.shiftKey ? 0.25 : 0.0625;
      const d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[k];
      this.nudge(d[0], d[1]);
      return true;
    }
    if (this.tool?.key?.(e) === true) return true;
    return false;
  }

  // ================================================================== delete
  async deleteSelection() {
    const sh = this.sheet;
    // (0.69.0) the takeoff's duct picked on the sheet: deleted from the takeoff (TAKEOFF's Delete, one undo step)
    const mod = this.ductMod();
    if (!this.sel.size && mod?.picks.length) { mod.deletePicked(); return; }
    if (!sh || !this.sel.size) return;
    const plan = deletionOf(sh, this.sel, (id) => this.item(id));
    if (plan.deps.length) {
      const r = await ask('Delete views', `${plan.deps.map((d) => d.label || d.type).join(', ')} ${plan.deps.length === 1 ? 'depends' : 'depend'} on the selected view and will be deleted too.`,
        [{ key: 'ok', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }]);
      if (r !== 'ok') return;
    }
    // (0.73.0) pinned drafting stays (Unpin, UP, first)
    if (plan.pins.length) toast(`${plan.pins.length} pinned drafting ${plan.pins.length === 1 ? 'item stays' : 'items stay'} (Unpin: UP)`, 'info', 2500);
    if (!plan.ids.size) return;
    // (0.65.0) a duct label deleted is hidden (Show Hidden Labels brings it back): the takeoff still has what it names
    await this.edit('Delete', (dw, s) => { applyDeletion(s, plan); });
    this.sel.clear();
    this.render();
  }

  // ================================================================== context menu
  contextMenu(e, q, forcedId = null) {
    const id = forcedId || this.targetId(e.target);
    // (0.70.0) a TAKEOFF tool on the sheet: OK / Cancel, as in TAKEOFF
    if (this.tool?.hostOf && this.hostMenu(e)) return;
    if (this.tool) { this.app.cancelCommand(); return; }
    // (0.69.0) a duct plan's duct: picked, with its fixes (and the plan's own items after them)
    if (!forcedId && (!id || this.item(id)?.kind === 'view')) {
      const hit = this.ductAt(q);
      if (hit) { if (this.sel.size) { this.sel.clear(); this.render(); } this.ductMenu(e, hit, q); return; }
    }
    if (id) {
      if (!this.sel.has(id)) { this.sel.clear(); this.sel.add(id); this.render(); }
      const it = this.item(id);
      const items = [
        { label: 'Edit…', icon: 'edit', action: () => this.app.runCommand('drawing.editItem', { id }) },
      ];
      // a dimension with a precision or units of its own goes back to the Document Settings
      if (it.kind === 'dim' && (it.obj.denom || it.obj.decimals != null || it.obj.style)) {
        items.push({ label: 'Restore', icon: 'undo', action: () => this.edit('Restore dimension', () => { delete it.obj.denom; delete it.obj.decimals; delete it.obj.style; }, { recompute: false }) });
      }
      // (0.80.0, update D4) a dimension's words moved along its line, its breaks, its jog: back as they were
      if (it.kind === 'dim') {
        const run = (c) => () => this.app.runCommand(c, { id });
        if (Number.isFinite(it.obj.tpos) || it.obj.tside || it.obj.tlead) items.push({ label: 'Reset Text Position', icon: 'undo', action: run('dw.dimResetText') });
        // (0.118.0 c118d) a length's arrows the other way; its words off the line on a leader
        if (it.obj.kind === 'linear') {
          items.push({ label: 'Flip Arrows', icon: 'dw-dimension', action: run('dw.dimFlipArrows') });
          if (!it.obj.tlead) items.push({ label: 'Text on a Leader', icon: 'dw-leader', action: run('dw.dimTextLeader') });
        }
        if (it.obj.brk) items.push({ label: 'Remove Breaks', icon: 'dw-dim-break', action: run('dw.dimRemoveBreaks') });
        if (Number.isFinite(it.obj.jog)) items.push({ label: 'Remove Jog', icon: 'dw-dim-jog', action: run('dw.dimRemoveJog') });
      }
      // (0.72.0) drafting: its line style and color (every drafting item picked)
      if (it.kind === 'draft') items.push(...this.draftMenuItems());
      // (0.79.0) a note: a leader put on (its end grip carries it where it points) or taken off
      if (it.kind === 'note') {
        const n = it.obj;
        if (n.leader) items.push({ label: 'Remove Leader', icon: 'dw-leader-off', action: () => this.edit('Remove Leader', () => { delete n.leader; delete n.leaderView; }, { recompute: false }) });
        else {
          items.push({ label: 'Add Leader', icon: 'dw-leader-on', action: () => this.edit('Add Leader', () => {
            // half an inch down and to the left of the note on the paper; on a view, where that is on the view
            const X = n.view ? this.xfs.get(n.view) : null;
            const at = X ? [X.at[0] + n.off[0], X.at[1] + n.off[1]] : n.at;
            const p = [at[0] - 0.5, at[1] + 0.5];
            if (X) { n.leader = X.U(p); delete n.leaderView; } else { n.leader = p; n.leaderView = false; }
          }, { recompute: false }) });
        }
      }
      // (0.64.0) a duct plan: crop it, or show the whole takeoff again
      if (it.kind === 'view' && it.obj.type === 'plan') items.push(...this.viewMenuItems(id));
      // (0.65.0) a duct label: turn it, or put it back where AlmostCAD places it
      if (it.kind === 'plabel') {
        items.push({ label: 'Rotate 90°', icon: 'move-rotate', action: () => this.app.runCommand('dw.rotateLabel', { id }) });
        if (it.obj.plabels?.[it.labelId]) items.push({ label: 'Reset Label', icon: 'undo', action: () => this.app.runCommand('dw.resetLabel', { id }) });
        // (0.79.0) its leader: as placed, always or never; its end attached or free; its bend (every label picked)
        const o = it.obj.plabels?.[it.labelId] || {};
        const run = (c) => () => this.app.runCommand(c);
        items.push({ sep: true },
          { label: 'Leader Auto', checked: !o.ldr, action: run('dw.labelLeaderAuto') },
          { label: 'Leader On', checked: o.ldr === 'on', action: run('dw.labelLeaderOn') },
          { label: 'Leader Off', checked: o.ldr === 'off', action: run('dw.labelLeaderOff') },
          { sep: true },
          { label: 'Attached End', checked: !o.end, action: run('dw.labelAttachedEnd') },
          { label: 'Free End', checked: !!o.end, action: run('dw.labelFreeEnd') });
        if (o.elbow) items.push({ label: 'Remove Bend', action: run('dw.labelRemoveBend') });
      }
      if (it.kind === 'view' && it.obj.type !== 'flat' && it.obj.type !== 'blank' && it.obj.type !== 'plan' && it.obj.type !== 'ductsection') {
        items.push({ label: 'Projected View', icon: 'dw-projected-view', action: () => this.app.runCommand('dv.projected', { parent: id }) });
        items.push({ label: 'Section View', icon: 'dw-section-view', action: () => this.app.runCommand('dv.section', { parent: id }) });
        items.push({ label: 'Detail View', icon: 'dw-detail-view', action: () => this.app.runCommand('dv.detail', { parent: id }) });
        items.push({ label: 'Auto Balloon', icon: 'dw-balloon', action: () => this.app.runCommand('dw.autoBalloon', { view: id }) });
      }
      // (0.118.0) a body hidden in this view alone, or every body it hides shown again
      if (it.kind === 'view') {
        const hide = hideMenuItems(this, it.obj, q);
        if (hide.length) items.push({ sep: true }, ...hide);
      }
      // (0.79.0) two or more labels, tags, notes, spot elevations or balloons picked: Align
      const words = [...this.sel].filter((x) => { const k = this.item(x); return k && (k.kind === 'plabel' || k.kind === 'note' || k.kind === 'balloon' || (k.kind === 'dim' && k.obj?.kind === 'spot')); });
      if (words.length >= 2) {
        const al = (c) => ({ label: this.app.cmds.get(c)?.label || c, icon: this.app.cmds.get(c)?.icon, action: () => this.app.runCommand(c) });
        items.push({ sep: true }, { label: 'Align', icon: 'dw-align-left', submenu: () => [al('dw.alignLeft'), al('dw.alignCenter'), al('dw.alignRight'), { sep: true }, al('dw.alignTop'), al('dw.alignMiddle'), al('dw.alignBottom'), { sep: true }, al('dw.distributeH'), al('dw.distributeV'), { sep: true }, al('dw.alignAlong')] });
      }
      items.push({ sep: true }, { label: 'Delete', icon: 'trash', key: 'Del', action: () => this.deleteSelection() });
      showMenu(items, { x: e.clientX, y: e.clientY });
      return;
    }
    this.app.emit('markingMenu', { x: e.clientX, y: e.clientY });
  }

  /** (0.72.0) The drafting picked: Line Style and Color submenus, one undo step each. */
  draftMenuItems() {
    const picked = () => [...this.sel].map((sid) => this.item(sid)).filter((x) => x?.kind === 'draft').map((x) => x.obj);
    const set = (label, fn) => this.edit(label, () => { for (const d of picked()) fn(d); }, { recompute: false });
    const first = picked()[0];
    return [
      { label: 'Line Style', icon: 'dw-line-style', submenu: () => STYLE_IDS.map((k) => ({
        label: LINE_STYLES[k].label, checked: (first?.kind === 'region' ? first.edge : first?.style) === k,
        action: () => set('Line Style', (d) => { if (d.kind === 'region') d.edge = k; else d.style = k; }),
      })).concat(picked().some((d) => d.kind === 'region') ? [{ sep: true }, { label: 'No Boundary Line', checked: first?.edge === 'none', action: () => set('Line Style', (d) => { if (d.kind === 'region') d.edge = 'none'; }) }] : []) },
      { label: 'Color', icon: 'appearance', submenu: () => DRAFT_COLORS.map((c) => ({
        label: c.label, checked: (first?.color || '#000000') === c.id,
        action: () => set('Color', (d) => { if (c.id === '#000000') delete d.color; else d.color = c.id; }),
      })) },
    ];
  }

  /**
   * A duct plan view's own right-click items (crop, the whole takeoff, its labels; draw: TAKEOFF's tools that draw duct
   * on it, 0.70.0); [] for any other view.
   */
  viewMenuItems(id, { draw = true } = {}) {
    const v = this.sheet?.views.find((x) => x.id === id);
    if (!v || v.type !== 'plan') return [];
    const items = [{ label: 'Crop Duct Plan', icon: 'dw-crop', action: () => this.app.runCommand('dw.crop', { view: id }) }];
    if (v.crop) items.push({ label: 'Show the Whole Takeoff', icon: 'dw-plan-view', action: () => this.app.runCommand('dw.uncrop', { view: id }) });
    // (0.65.0) its labels
    items.push({ label: 'Renumber Pieces', icon: 'dw-renumber', action: () => this.app.runCommand('dw.renumber') });
    if (Object.values(v.plabels || {}).some((o) => o?.hide)) items.push({ label: 'Show Hidden Labels', icon: 'dw-label-style', action: () => this.app.runCommand('dw.showLabels', { view: id }) });
    // (0.82.0, update E2) its Detail Level: Coarse (single line), Medium (double line), Fine (with the liner)
    items.push({ label: 'Detail Level', icon: 'dw-detail', submenu: () => DETAIL_LEVELS.map((L) => ({ label: `${L.label} (${L.words})`, checked: detailOf(v) === L.value, action: () => this.app.runCommand(`dw.detail${L.label}`, { view: id }) })) });
    // (0.92.0) a section through its duct
    items.push({ label: 'Section View', icon: 'dw-section-view', action: () => this.app.runCommand('dv.section', { parent: id }) });
    // (0.70.0) TAKEOFF's tools that draw duct, on this plan
    if (draw && this.ductMod()) {
      const ids = ['dw.duct', 'dw.ductFitting', 'dw.flex', 'dw.airDevice', 'dw.unit', 'dw.fill', ...(this.app.takeoffClip?.runs?.length ? ['dw.ductPaste'] : [])];
      const cmds = ids.map((cid) => this.app.cmds.get(cid)).filter(Boolean);
      if (cmds.length) items.push({ sep: true }, ...cmds.map((c) => ({ label: c.label, icon: c.icon, key: c.key, action: () => this.app.runCommand(c.id) })));
    }
    return items;
  }

  // ================================================================== sheets bar
  /** The sheets as pictures (the sheet strip, 0.28) — Preferences keep the choice; off: the sheets as tabs. */
  get stripOn() { return this.app.prefs.drawingSheetStrip !== false; }

  setStrip(on) {
    this.app.prefs.drawingSheetStrip = !!on;
    this.app.savePrefs?.();
    this.renderSheetBar();
    this.fit();
  }

  renderSheetBar() {
    const bar = this.sheetBar;
    const dw = this.drawing;
    const strip = !!dw && this.stripOn;
    this.app.ui.main.closest('#app')?.classList.toggle('dw-strip', strip && this.active);
    // the strip is built again on every redraw: it keeps where it was scrolled to, and brings the open sheet into view
    // only when another sheet (or drawing) is opened
    const was = bar.querySelector('.dw-sheet-strip, .dw-sheet-tabs');
    const keep = was && this._barFor === `${dw?.id}:${this.sheetIdx}:${strip}` ? was.scrollLeft : null;
    bar.innerHTML = '';
    this._barFor = `${dw?.id}:${this.sheetIdx}:${strip}`;
    if (!dw) return;
    bar.append(h('button', { class: 'tl-ctrl', title: 'Back to the design', onclick: () => this.app.setWorkspace('design') }, iconEl('component')));
    bar.append(h('span', { class: 'dw-sb-name', title: dw.name }, dw.name));
    // the sheets scroll on their own: Back, New Sheet and the switch stay in reach however many sheets there are
    const holder = h('div', { class: strip ? 'dw-sheet-strip' : 'dw-sheet-tabs' });
    dw.sheets.forEach((s, i) => {
      // a sheet as a picture to pick, written like Open Sheet's page pictures (.tk-page), or as a tab
      const t = strip
        ? h('div', { class: `tk-page dw-thumb${i === this.sheetIdx ? ' picked' : ''}`, title: s.name, 'data-sheet': s.id },
          h('div', { class: 'tk-page-pic dw-thumb-pic', style: `aspect-ratio: ${dw.w} / ${dw.h}` }), h('div', { class: 'tk-page-cap' }, s.name))
        : h('div', { class: `dw-sheet-tab${i === this.sheetIdx ? ' active' : ''}` }, iconEl('dw-sheet'), h('span', null, s.name));
      t.onclick = () => this.setSheet(i);
      t.oncontextmenu = (e) => { e.preventDefault(); this.sheetMenu(i, e); };
      t.ondblclick = () => this.renameSheet(i);
      holder.append(t);
    });
    bar.append(holder);
    const add = h('button', { class: 'tl-ctrl', title: 'New Sheet' }, iconEl('plus'));
    add.onclick = () => this.app.runCommand('dw.newSheet');
    bar.append(add);
    const tog = h('button', { class: 'tl-ctrl dw-strip-tog', title: strip ? 'Show the sheets as tabs' : 'Show the sheets as pictures' }, iconEl(strip ? 'chevron-down' : 'chevron-up'));
    tog.onclick = () => this.setStrip(!strip);
    bar.append(tog);
    if (strip) {
      for (const s of dw.sheets) this.showThumb(s);
      this.fillThumbs();
    }
    if (keep !== null) holder.scrollLeft = keep;
    else holder.querySelector('.picked, .active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  // ---------------------------------------------------------------- sheet pictures
  /** What a sheet's picture depends on: the model (the engine's version), the sheet itself, the drawing's paper and style. */
  thumbKey(dw, sh) {
    // (its place in the set: the title block's SHEET n/m; the company and logo from Preferences)
    const p = this.app.prefs;
    return `${this.engine.version}|${dw.sheets.indexOf(sh)}/${dw.sheets.length}|${p.drawingCompany || ''}|${(p.drawingLogo || '').length}|${dw.w}x${dw.h}|${JSON.stringify(dw.style || {})}|${JSON.stringify(dw.title || {})}|${dw.heading || ''}|${JSON.stringify(dw.titleBlock || null)}|${JSON.stringify(sh)}`;
  }

  /** Put a sheet's picture (the newest there is, even one about to be drawn again) in its tile. */
  showThumb(sh) {
    const tile = this.sheetBar.querySelector(`.dw-thumb[data-sheet="${sh.id}"] .dw-thumb-pic`);
    const t = this.thumbs?.get(sh.id);
    if (tile && t && tile.dataset.key !== t.key) { tile.innerHTML = t.svg; tile.dataset.key = t.key; }
  }

  /** The open sheet's picture from what is on screen (no second drawing of its views). */
  keepThumb(model) {
    const dw = this.drawing, sh = this.sheet;
    if (!dw || !sh) return;
    // (0.75.0) the sheet with something temporarily hidden is no picture of it: the last one stays
    if (tempOn(this.tempOf(sh))) return;
    // drawn from the screen every time: the same key may have been kept before the views were there (a blank picture)
    const t = { key: this.thumbKey(dw, sh), svg: renderSheetSVG(model) };
    (this.thumbs ||= new Map()).set(sh.id, t);
    const tile = this.stripOn && this.sheetBar.querySelector(`.dw-thumb[data-sheet="${sh.id}"] .dw-thumb-pic`);
    if (tile) { tile.innerHTML = t.svg; tile.dataset.key = t.key; }
  }

  /** Draw the other sheets' pictures that are missing or old, one at a time, while the strip shows this drawing. */
  async fillThumbs() {
    const dw = this.drawing;
    if (!dw || !this.active || !this.stripOn) return;
    const run = (this._thumbRun = (this._thumbRun || 0) + 1);
    const partsOf = sheetPartsLists(this.app, dw);
    this.thumbs ||= new Map();
    for (let i = 0; i < dw.sheets.length; i++) {
      const sh = dw.sheets[i];
      if (i === this.sheetIdx) continue; // the open sheet's picture comes from the screen (keepThumb)
      const key = this.thumbKey(dw, sh);
      if (this.thumbs.get(sh.id)?.key === key) continue;
      await new Promise((r) => setTimeout(r, 0)); // let the open sheet and the pointer go first
      if (run !== this._thumbRun || this.drawing !== dw || !this.active) return;
      try {
        const data = await this.engine.sheet(dw, sh);
        const parts = sh.tables.some(isPartsTable) || sh.balloons.length ? await partsOf(sh) : { rows: [], items: new Map() };
        if (run !== this._thumbRun || this.drawing !== dw) return;
        this.thumbs.set(sh.id, { key, svg: renderSheetSVG(this.sheetModel(i, data, parts, dw)) });
        this.showThumb(sh);
      } catch (e) {
        console.warn('sheet picture', e); // a picture that cannot be drawn stays blank; the sheet itself says why when opened
      }
    }
  }

  sheetMenu(i, e) {
    const dw = this.drawing;
    showMenu([
      { label: 'Rename', icon: 'edit', action: () => this.renameSheet(i) },
      { label: 'Move Left', icon: 'chevron-left', disabled: i === 0, action: () => this.moveSheet(i, i - 1) },
      { label: 'Move Right', icon: 'chevron-right', disabled: i === dw.sheets.length - 1, action: () => this.moveSheet(i, i + 1) },
      { sep: true },
      { label: 'Delete Sheet', icon: 'trash', disabled: dw.sheets.length < 2, action: async () => {
        const r = await ask('Delete sheet', `Delete ${dw.sheets[i].name} and everything on it?`, [{ key: 'ok', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }]);
        if (r !== 'ok') return;
        await this.edit('Delete sheet', (d) => {
          this.sheetIdx = deleteSheetAt(d, i, this.sheetIdx);
        });
        this.sel.clear();
        this.renderSheetBar();
        await this.refresh();
      } },
    ], { x: e.clientX, y: e.clientY });
  }

  async renameSheet(i) {
    const dw = this.drawing;
    const n = await promptText('Rename sheet', 'Name', dw.sheets[i].name);
    if (!n || !n.trim()) return;
    await this.edit('Rename sheet', (d) => { d.sheets[i].name = n.trim(); }, { recompute: false });
  }

  async moveSheet(i, j) {
    await this.edit('Move sheet', (d) => { const [s] = d.sheets.splice(i, 1); d.sheets.splice(j, 0, s); }, { recompute: false });
    if (this.sheetIdx === i) this.sheetIdx = j; else if (this.sheetIdx === j) this.sheetIdx = i;
    this.renderSheetBar();
    this.render();
  }

  async addSheet() {
    let idx = 0;
    await this.edit('New sheet', (d) => { addSheetTo(d); idx = d.sheets.length - 1; }, { recompute: false });
    this.setSheet(idx);
  }

  // ================================================================== app bar tabs
  /**
   * The app bar's tabs: (0.112.0) every open design's tab with its open drawings after it ("<design> - <drawing>") is
   * drawn by the app (src/app/documents.js renderDocTabs), with the window title; a drawing tab's x closes that drawing.
   */
  renderTabs() { this.app.setTitle?.(); }

  // ================================================================== browser (left panel) in the drawing workspace
  renderBrowser(B) {
    const dw = this.drawing;
    if (!dw) {
      B.row({ key: null, label: 'No drawing', icon: 'dw-sheet' });
      return;
    }
    if (B.open.dwRoot === undefined) B.open.dwRoot = true;
    if (B.open.dwSheets === undefined) B.open.dwSheets = true;
    if (B.open.dwSettings === undefined) B.open.dwSettings = false; // closed at first, as the design's Document Settings
    B.row({ key: 'dwRoot', label: dw.name, icon: 'dw-sheet', radio: true, onMenu: (e) => showMenu([
      { label: 'Rename Drawing', icon: 'edit', action: async () => { const n = await promptText('Rename drawing', 'Name', dw.name); if (n?.trim()) { await this.edit('Rename drawing', (d) => { d.name = n.trim(); }, { recompute: false }); this.renderTabs(); this.renderSheetBar(); } } },
      { label: 'Document Settings…', icon: 'gear', action: () => this.app.runCommand('dw.settings') },
      { label: 'Title Block…', icon: 'dw-title-block', action: () => this.app.runCommand('drawing.titleBlock') },
    ], { x: e.clientX, y: e.clientY }) });
    if (!B.open.dwRoot) return;
    // the drawing's Document Settings, as the design's: its precisions; the node or a
    // setting opens the Document Settings dialog (the node's Change Document Settings)
    const change = () => this.app.runCommand('dw.settings');
    B.row({ depth: 1, key: 'dwSettings', label: 'Document Settings', icon: 'doc-settings', onDbl: change });
    if (B.open.dwSettings) {
      const st = { ...DEFAULT_STYLE, ...(dw.style || {}) };
      B.row({ depth: 2, label: `Linear Precision: ${linearPrecisionText(st.denom || 16)}`, icon: 'units', onClick: change, onDbl: change });
      B.row({ depth: 2, label: `Angular Precision: ${angularPrecisionText(st.angDecimals ?? 0)}`, icon: 'units', onClick: change, onDbl: change });
    }
    B.row({ depth: 1, key: 'dwSheets', label: 'Sheets', icon: 'folder' });
    if (!B.open.dwSheets) return;
    dw.sheets.forEach((s, i) => {
      const key = `dwSheet:${s.id}`;
      if (B.open[key] === undefined) B.open[key] = true;
      B.row({ depth: 2, key, label: s.name + (i === this.sheetIdx ? '' : ''), icon: 'dw-sheet', radio: i === this.sheetIdx,
        onClick: () => this.setSheet(i), onDbl: () => this.renameSheet(i), onMenu: (e) => this.sheetMenu(i, e) });
      if (!B.open[key] || i !== this.sheetIdx) return;
      for (const v of s.views) {
        const d = v.type === 'detail' ? this.viewData.get(v.parent) : this.viewData.get(v.id);
        const label = v.label || (v.type === 'section' ? `SECTION ${v.section?.letter}-${v.section?.letter}` : v.type === 'ductsection' ? `SECTION ${v.cut?.letter}-${v.cut?.letter}` : v.type === 'detail' ? `DETAIL ${v.detail?.letter}` : v.type);
        const icon = { base: 'dw-base-view', projected: 'dw-projected-view', section: 'dw-section-view', ductsection: 'dw-section-view', detail: 'dw-detail-view', flat: 'sm-flat-pattern', blank: 'duct-flat-patterns' }[v.type] || 'dw-base-view';
        const orph = d?.orphans?.size ? ` (${d.orphans.size} orphaned)` : '';
        const r = B.row({ depth: 3, label: label + hiddenTag(s, v) + orph, icon, status: d?.error ? 'error' : (d?.stale || orph || d?.meshNote ? 'warn' : null),
          onClick: (e) => this.selectIds([v.id], e.ctrlKey || e.shiftKey),
          onDbl: () => this.app.runCommand('drawing.editItem', { id: v.id }),
          onMenu: (e) => { this.selectIds([v.id]); this.contextMenu(e, null, v.id); } });
        if (this.sel.has(v.id)) r.classList.add('selected');
      }
      for (const t of s.tables) {
        const r = B.row({ depth: 3, label: t.title || TABLE_TITLES[t.kind] || 'PARTS LIST', icon: 'dw-table', onClick: () => this.selectIds([t.id]), onDbl: () => this.app.runCommand('drawing.editItem', { id: t.id }) });
        if (this.sel.has(t.id)) r.classList.add('selected');
      }
      const ann = s.dims.length + s.notes.length + s.balloons.length;
      if (ann) {
        // short label + count badge so the row fits the browser; the breakdown is in the tooltip
        const parts = [[s.dims.length, 'dimension'], [s.notes.length, 'note'], [s.balloons.length, 'balloon']].filter(([n]) => n).map(([n, w]) => `${n} ${w}${n === 1 ? '' : 's'}`);
        const r = B.row({ depth: 3, label: 'Annotations', icon: 'dw-dimension', badge: String(ann) });
        r.title = parts.join(', ');
      }
    });
  }

  selectIds(ids, add = false) {
    if (!add) this.sel.clear();
    for (const id of ids) this.sel.add(id);
    this.render();
  }
}

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  let t = L2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function escapeXml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// (0.69.0) the takeoff's duct picked and fixed on a duct plan (ductsheet.js); (0.70.0) drawn there with TAKEOFF's tools
// (ducthost.js)
Object.assign(DrawingWorkspace.prototype, ductSheetMethods, ductHostMethods);

export { PPI, segDist, partsColumns, ORIENTS, findView };
