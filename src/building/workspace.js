// BUILDING workspace (renderer UI, 0.105.0): an architect's IFC or Revit file as real walls, doors, windows, floors,
// ceilings, rooms and levels - and shapes for what could not be built - in 3D and in a plan of each level, in the browser,
// and clicked for what each one is (PROPERTIES). Written like TAKEOFF's workspace (src/takeoff/workspace.js): App.setWorkspace
// calls activate / deactivate; the App routes the canvas, the keys and the browser tree here through
// app.workspaceViews.building. The building is the design's (doc.data.building: a small record + two doc.assets, src/building/
// save.js), so Undo / Redo are the design's and a saved design shows it with the source file gone.
//
//   doc.data.building = { v, name, file, path?, origin, summary, kinds, levels, shapeBoxes, assets, view }
//   view = { mode: '3d' | 'plan', level (id), cutMm (the plan's cut above the level's floor), shown: { rooms, grid, shapes },
//            hidden: [category keys put away: 'wall', 'shape:IfcFurniture' ...] }
//   new BuildingWorkspace(app)
//     openFile() / openBytes({ name, path, bytes })   OPEN > Open Building Model…
//     reread() / remove()                              OPEN > Read Again / Remove
//     showPlan(levelId) / show3d()                     VIEW > Plan / 3D
//     setCut(mm)  cutDialog()                          VIEW > Cut Height…
//     setShow(what, on) / setCategoryShown(trade, on)  SHOW's toggles and the browser's eyes
//     pick(id) / pickAt(x, y)                           PROPERTIES; counts dialog; csvText() / exportCsv()
import * as THREE from 'three';
import { h, toast, modal, showMenu, ask } from '../ui/dom.js';
import { host } from '../io/host.js';
import { shopPanel, section, infoRows, hint, button, fill, editRow, selectRow } from '../shop/panel.js';
import { MODEL_FILTERS } from '../takeoff/models.js';
import { elementGeometry } from '../takeoff/clash.js';
import { scrub } from './read.js';
import { preparedOfLive } from './liveHost.js';
import { BuildingTools } from './tools.js';
import { planGroup } from './planview.js';
import { buildingChords } from './keys.js';
import { Grips } from './grips.js';
import * as edit from './edit.js';
import { propRows, editRequest, NEW_TYPE, plural as pluralOf, applyShapeEdits, groupNotes } from './editlogic.js';
import { planCtx } from './drawtools.js';
import { LiveDisplay } from './livedisplay.js';
import { LevelSheets, sheetsKept } from './sheetunder.js';
import { openBuilding, showBuilding, levelsOf, listElements, propertiesOf, roomsOf, saveToDoc, loadFromDoc, shapesOfPrepared, categoriesOf, KIND_COLORS, tradeLabel, BuildingCancelled, KIND_LABEL, KIND_SINGULAR, MM_PER_IN, interiorPoint } from './index.js';

const KIND_ICON = { wall: 'bd-wall', door: 'bd-door', window: 'bd-window', floor: 'bd-floor', ceiling: 'bd-ceiling', roof: 'bd-roof', stair: 'bd-stair', column: 'bd-column', beam: 'bd-beam', room: 'bd-room' };
const REAL_KINDS = Object.keys(KIND_ICON);
export const BIG_MODEL = 1500;          // past this many elements the opened file's display is made in the worker, and edits are laid over it
const CUT_DEFAULT_MM = 1219.2;   // 4'-0"
const PLAN_BELOW_IN = 1;         // the plan keeps what reaches 1" under the level's floor (the slab's top)
const ROW_CAP = 200;             // element rows a folder lists (the browser has no virtual list)
const LABEL_CAP = 400;           // plan tags a level shows at most
const HIDDEN_AT_FIRST = /Furnish|Furniture/i;   // furniture starts put away: one eye per class
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const lc = (s) => String(s).toLowerCase();
const UP = new THREE.Vector3(0, 1, 0);
const PICK_TIE_IN = 2;
/** What a click prefers among things at about the same depth: openings, then walls and frame, shapes, rooms, then the slabs. */
const pickRank = (trade) => (trade === 'door' || trade === 'window' ? 0 : ['wall', 'column', 'beam', 'stair'].includes(trade) ? 1 : trade.startsWith('shape:') ? 2 : trade === 'room' ? 3 : 4);

/** The words of what was read: "48 walls, 12 doors ... 9 rooms; 31 shapes". */
export function readWords(report) {
  const real = (report?.kinds || []).filter((k) => k.real > 0 && k.kind !== 'grid');
  const shapes = (report?.kinds || []).reduce((n, k) => n + (k.shape || 0), 0);
  const parts = real.map((k) => `${k.real.toLocaleString('en-US')} ${k.real === 1 ? lc(KIND_SINGULAR[k.kind] || k.label) : lc(k.label)}`);
  return `${parts.join(', ') || 'no real elements'}${shapes ? `; ${plural(shapes, 'shape')}` : ''}`;
}

export class BuildingWorkspace {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.root = new THREE.Group();
    this.root.name = 'building';
    this.vp.groups.building.add(this.root);
    this.panel = shopPanel(app, { id: 'building-panel', title: 'BUILDING', key: 'building-panel', minW: 300, minH: 160, onClose: () => { this.panelClosed = true; } });
    this.props = shopPanel(app, { id: 'building-props', title: 'PROPERTIES', key: 'building-props', minW: 260, minH: 160, onClose: () => { this.propsClosed = true; } });
    this.active = false;
    this.cur = null;            // { building, prepared (the opened file's display: the base), categories, meshes: Map(trade | 'ov:'+trade -> mesh), index, box, origin, disp (LiveDisplay), live }
    this.dirty = new Set();     // trades whose overlay the live display remade (the screen swaps their meshes in)
    this.sig = '';              // the saved record the view shows (its model asset's key)
    this.token = 0;             // a load in flight is dropped when this moved on
    this.reading = null;        // { file, ac, toast }
    this.picked = null;         // the element id picked last
    this.picks = new Set();     // every id picked (a click, Shift adds, a window)
    this.pickMeshes = [];
    this.hovered = null;
    this.lit = { hover: null, pick: null };
    this.mode = '3d';
    this.level = null;
    this.labels = [];
    this.mats = new Map();
    this.saved = null;
    this.tools = new BuildingTools(this);   // the drawing tools (tools.js): the pointer and keys go to them first
    this.sheets = new LevelSheets(this);    // the architect's sheet under each level's plan (sheetunder.js)
    this.bigAt = BIG_MODEL;                 // a file with more elements than this is shown through the worker (a test lowers it)
    this.grips = new Grips(this);           // what a picked wall, floor or ceiling is pulled by (grips.js)
    this.planWords = [];
    this.chords = buildingChords(this);
    app.on('docLoaded', () => this.fromDoc());
    app.on('docRestored', () => this.fromDoc());
    app.on('display', () => { if (this.picked) this.renderProps(); if (this.active) this.app.browser.render(); });
    app.on('prefs', () => { if (this.active) { if (this.saved) this.saved.grid = this.vp.showGrid; this.vp.showGrid = false; this.vp.markSceneDirty(); } });
  }

  // ================================================================== the document
  get data() { return this.app.doc.data.building || null; }
  get building() { return this.cur?.building || null; }
  get view() { return this.data?.view || { mode: '3d', level: null, cutMm: CUT_DEFAULT_MM, shown: {}, hidden: [] }; }
  get cutMm() { return Number.isFinite(this.view.cutMm) && this.view.cutMm > 0 ? this.view.cutMm : CUT_DEFAULT_MM; }
  get shown() { return { rooms: this.view.shown?.rooms !== false, grid: this.view.shown?.grid !== false, shapes: this.view.shown?.shapes !== false }; }
  get hidden() { return new Set(this.view.hidden || []); }
  /** The sheet under the level shown: its record and whether it shows (null: none). */
  get sheet() { return this.sheets.current(); }
  get fmt() {
    const app = this.app;
    const frac = (app.doc.settings.displayFormat || app.prefs.displayFormat || 'fractional') === 'fractional';
    // exact: an element's own sizes (PROPERTIES, the AI tool, the CSV) at the design's own precision, as DESIGN's PROPERTIES writes a length
    return { long: (v) => app.fmtLen(v, { denom: 2, ...(frac ? { format: 'architectural' } : {}) }), short: (v) => app.fmtLen(v, { denom: 2 }), exact: (v) => app.fmtLen(v, frac ? { format: 'architectural' } : {}) };
  }
  /** A change to the design's building (one undo step). */
  edit(label, fn) {
    this.app.editState(label, (doc) => { if (doc.data.building) fn(doc.data.building); });
    this.fromDoc();
  }
  /** A note of where the view is (the mode, the level): saved with the design, no undo step of its own. */
  keepView() {
    const d = this.data;
    if (!d) return;
    d.view = { ...(d.view || {}), mode: this.mode, level: this.level };
  }

  /** The design's building as it says: read again from its saved data when it changed (an undo, a design opened). */
  fromDoc() {
    const d = this.data;
    const sig = d?.assets?.model || '';
    const shapeSig = JSON.stringify(d?.shapeEdits || {});
    if (sig !== this.sig || this.docRef !== this.app.doc || (this.cur && this.shapeSig !== undefined && shapeSig !== this.shapeSig)) {
      this.sig = sig;
      this.shapeSig = shapeSig;
      this.docRef = this.app.doc;
      const token = ++this.token;
      this.clearCur();
      if (!d) { this.afterChange(); return; }
      this.loading = true;
      (async () => {
        try {
          // the ONE live model (app.buildingLive): the screen draws it, drawn and opened elements alike. A big opened file nobody
          // edited is made in the worker as before; the first edit makes it from the live model.
          const live = await this.app.buildingLive?.ensure();
          if (token !== this.token) return;
          if (live && live.building().order.length <= this.bigAt) {
            const prepared = preparedOfLive(live, this.app.buildingLive.shapes, d.shapeEdits);
            this.adopt(live.building(), prepared, categoriesOf(prepared));
            this.attach(live, prepared, { current: true });
          } else {
            // a big opened file: its display is made in the worker as before; the edits since are laid over it (LiveDisplay catches up)
            const L = await loadFromDoc(this.app.doc);
            if (!L || token !== this.token) return;
            const s = await showBuilding(L.building, applyShapeEdits(L.shapes, d.shapeEdits), { root: document.baseURI });   // (shapes hidden or moved by edits are laid on at once)
            if (token !== this.token) return;
            this.adopt(L.building, s.prepared, s.categories);
            if (live) { this.attach(live, s.prepared, { current: false }); this.cur.building = live.building(); }
          }
          this.mode = d.view?.mode === 'plan' ? 'plan' : '3d';
          this.level = d.view?.level || null;
        } catch (e) {
          if (token === this.token) { this.error = e.message; console.warn('building', e); }
        }
        if (token === this.token) { this.loading = false; this.afterChange({ fit: true }); }
      })();
      this.afterChange();
      return;
    }
    this.afterChange();
  }

  clearCur() {
    for (const k of ['hover', 'pick']) this.setLit(k, null);
    this.grips?.paint();
    this.clearLabels();
    for (const c of [...this.root.children]) { this.root.remove(c); c.geometry?.dispose?.(); }
    if (this.cur) { this.cur.disp?.dispose(); for (const t of this.cur.prepared.trades) t.geometry.dispose(); }
    this.dirty.clear();
    this.cur = null;
    this.app.takeoffWs?.models?.buildingChanged();   // (TAKEOFF's Models folder lets go of it)
    this.picked = null;
    this.picks.clear();
    this.hovered = null;
    this.error = null;
    this.mode = '3d';
    this.level = null;
    this.applyClip(false);
  }

  /** The screen made again from the live model (a drawn element, an undo): the mode, the level and what is picked stay. */
  rebuildFromLive() {
    const host = this.app.buildingLive, live = host?.live;
    if (!live) return false;
    const keep = { mode: this.mode, level: this.level, picks: [...this.picks] };
    const prepared = preparedOfLive(live, host.shapes, this.data?.shapeEdits);
    this.clearCur();
    this.adopt(live.building(), prepared, categoriesOf(prepared));
    this.attach(live, prepared, { current: true });
    this.mode = keep.mode;
    this.level = keep.level;
    this.afterChange();
    if (keep.picks.length) this.setPicks(keep.picks);
    return true;
  }
  /** Waits until the screen has drawn the design's building (a load or a rebuild in flight). */
  async settled() {
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 400 && (this.loading || this.liveQueued); i++) await new Promise((r) => setTimeout(r, 10));
  }
  /** The live model changed (a run, an undo, a redo, another design): the screen follows (once however many changes come together). */
  liveChanged() {
    if (this.liveQueued) return;
    this.liveQueued = true;
    queueMicrotask(() => {
      this.liveQueued = false;
      const host = this.app.buildingLive;
      if (!host) return;
      if (!host.live || (this.data?.assets?.model || '') !== this.sig || this.docRef !== this.app.doc) { this.tools.end(); this.fromDoc(); return; }
      if (!this.syncDisplay()) { if (this.active) this.rebuildFromLive(); else this.stale = true; return; }
      if (this.active) {
        this.afterChange();
        if (this.picks.size) this.setPicks([...this.picks]);
        if (this.hovered) { this.hovered = null; this.setLit('hover', null); }
      }
    });
  }

  /** The live display over the adopted base: what the live model changes is laid beside the opened file's meshes (masked in place, the
   *  touched elements made again), never the whole building. `current`: `prepared` was made from the live model as it is now. */
  attach(live, prepared, { current = false } = {}) {
    const c = this.cur;
    c.live = live;
    c.disp?.dispose();
    c.disp = new LiveDisplay(live, { prepared, shapes: this.app.buildingLive?.shapes || null, current });
    c.disp.onChange(({ trades }) => { for (const t of trades) this.dirty.add(t); });
    for (const t of c.disp.overlayTrades.keys()) this.dirty.add(t);
    this.syncParts();
  }

  /** The live display followed the live model (or not): true when the screen follows it in place, false when it must be made again
   *  (another live model, the display's thresholds, a rebase). */
  syncDisplay() {
    const host = this.app.buildingLive, live = host?.live, c = this.cur;
    if (!c || !live) return false;
    if (!c.disp) { if (c.live && c.live !== live) return false; this.attach(live, c.prepared, { current: false }); }
    else if (c.disp.live !== live) return false;
    if (c.disp.needsRebuild()) return false;
    this.syncParts();
    return true;
  }

  /** Swap in the overlay meshes of the trades that changed; the base meshes stay (their masked triangles were zeroed in place). */
  syncParts() {
    const c = this.cur, d = c?.disp;
    if (!d) return;
    for (const trade of this.dirty) {
      const key = `ov:${trade}`, old = c.meshes.get(key);
      if (old) { this.root.remove(old); c.meshes.delete(key); }
      const part = d.overlayTrades.get(trade);
      if (!part) continue;
      const mesh = new THREE.Mesh(part.geometry, this.mat(trade));
      mesh.name = `building-ov-${trade}`;
      mesh.userData.noPick = true;
      mesh.userData.trade = trade;
      this.root.add(mesh);
      c.meshes.set(key, mesh);
      if (part.geometry.boundingBox) c.box.union(part.geometry.boundingBox);
    }
    this.dirty.clear();
    c.building = c.live.building();
    c.categories = this.categoriesNow();
    this.lastSync = { trades: c.meshes.size };
  }

  /** The categories (counts) of the live display: the base's less what is masked, plus the overlay. */
  categoriesNow() {
    const d = this.cur.disp, n = new Map();
    for (const t of d.base.trades) n.set(t.trade, (n.get(t.trade) || 0) + t.list.length);
    for (const k of d.masked.keys()) { const t = d.base.elements[k]?.trade; if (n.has(t)) n.set(t, n.get(t) - 1); }
    for (const m of d.overlay.values()) n.set(m.trade, (n.get(m.trade) || 0) + 1);
    const out = [];
    for (const [trade, count] of n) {
      if (count <= 0) continue;
      const shape = trade.startsWith('shape:');
      out.push({ trade, kind: shape ? 'shape' : trade, label: tradeLabel(trade), count, shape });
    }
    const rank = (x) => (x.shape ? 1000 : Object.keys(KIND_LABEL).indexOf(x.kind));
    return out.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
  }

  /** Everything drawn: the base's parts, then the overlay's. */
  partsNow() {
    const c = this.cur;
    if (!c) return [];
    return c.disp ? c.disp.parts() : c.prepared.trades.map((t) => ({ ...t, elements: c.prepared.elements, overlay: false }));
  }
  /** An element's display data by id (the overlay's after an edit, else the opened file's unless it is masked), or null. */
  elemOf(id) {
    const c = this.cur;
    if (!c || !id) return null;
    const d = c.disp;
    if (d) {
      const o = d.overlay.get(id);
      if (o) return o;
      const k = d.byId.get(id);
      return k !== undefined && !d.masked.has(k) ? d.base.elements[k] : null;
    }
    const k = c.index.get(id);
    return k === undefined ? null : c.prepared.elements[k];
  }
  /** One element's own triangles (lit when picked or hovered). */
  litGeometry(id) {
    const e = this.elemOf(id), c = this.cur;
    if (!e) return new THREE.BufferGeometry();
    const d = c.disp;
    if (d?.overlay.get(id) === e) {
      const parts = this.partsNow().filter((p) => p.overlay && p.trade === e.trade);
      for (const p of parts) { const k = p.elements.indexOf(e); if (k >= 0) return elementGeometry({ trades: [p], elements: p.elements }, k); }
      return new THREE.BufferGeometry();
    }
    const base = d ? d.base : c.prepared;
    return elementGeometry(base, d ? d.byId.get(id) : c.index.get(id));
  }

  /** A building read or loaded: its meshes, one a category. */
  adopt(building, prepared, categories) {
    this.cur = { building, prepared, categories: categories || categoriesOf(prepared), meshes: new Map(), index: new Map(prepared.elements.map((e, k) => [e.id, k])), box: new THREE.Box3(), origin: prepared.origin, disp: null, live: null };
    for (const part of prepared.trades) {
      const mesh = new THREE.Mesh(part.geometry, this.mat(part.trade));
      mesh.name = `building-${part.trade}`;
      mesh.userData.noPick = true;
      mesh.userData.trade = part.trade;
      this.root.add(mesh);
      this.cur.meshes.set(part.trade, mesh);
      this.cur.box.union(part.geometry.boundingBox);
    }
    this.gridLines = this.makeGrid(building, prepared.origin);
    if (this.gridLines) this.root.add(this.gridLines);
    this.vp.groups.building.userData.box = this.cur.box.clone();
    this.mats.clear();
    this.app.takeoffWs?.models?.buildingChanged();   // (TAKEOFF's Models folder shows it: its first row)
  }

  // ================================================================== reading
  async openFile(opts = {}) {
    let f;
    try { f = await host.importFile({ filters: [...MODEL_FILTERS, { name: 'All files', extensions: ['*'] }], binary: true }); } catch (e) { toast(`Open Building Model failed: ${e.message}`, 'error'); return null; }
    if (!f) return null;
    return this.openBytes(f, opts);
  }

  async openBytes(f, { quiet = false, keep = false } = {}) {
    const file = String(f.name || f.path || 'Model').split(/[\\/]/).pop();
    if (!/\.(ifc|rvt)$/i.test(file)) { this.lastError = 'Open Building Model reads IFC (.ifc) or Revit (.rvt) models'; toast(this.lastError, 'error'); return null; }
    if (this.reading) { this.lastError = `Still reading ${this.reading.file}`; toast(`Still reading ${this.reading.file} (Esc stops it)`, 'info'); return null; }
    const bytes = f.bytes instanceof Uint8Array ? f.bytes : f.text != null ? new TextEncoder().encode(f.text) : new Uint8Array(f.bytes || []);
    const ac = new AbortController();
    const busy = quiet ? null : toast(`Reading ${file}… (Esc stops it)`, 'info', 20 * 60 * 1000);
    this.reading = { file, ac, toast: busy, stage: 'Reading' };
    this.renderPanel();
    let o;
    try {
      o = await openBuilding({ bytes, name: file, path: f.path && /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(f.path) && host.isDesktop ? f.path : null }, {
        signal: ac.signal, root: document.baseURI,
        onProgress: (s) => { if (this.reading && !/^done\b/i.test(String(s))) { this.reading.stage = s; if (busy) busy.textContent = `${s}… (Esc stops it)`; } },
      });
    } catch (e) {
      busy?.remove();
      this.reading = null;
      this.renderPanel();
      if (e?.name === 'BuildingCancelled' || e instanceof BuildingCancelled) { this.lastError = 'Reading was stopped'; toast('Reading stopped', 'info'); }
      else { this.lastError = `${file} could not be read: ${scrub(e?.message || e)}`; toast(this.lastError, 'error', 6000); }
      return null;
    }
    busy?.remove();
    this.reading = null;
    const r = o.building.report;
    if (/^Nothing in this file/.test(r.summary || '')) {
      this.renderPanel();
      this.lastError = `${file}: ${r.summary}${o.note ? ` ${o.note}` : ''}`;
      toast(this.lastError, 'error', 7000);
      return null;
    }
    // the file's content is kept inside the design (its source can move away): one undo step
    const shapes = o.shapes || shapesOfPrepared(o.prepared);
    const hidden = o.categories.filter((c) => c.shape && HIDDEN_AT_FIRST.test(c.trade)).map((c) => c.trade);
    const first = levelsOf(o.building)[0];
    const view = { mode: '3d', level: first?.id || null, cutMm: CUT_DEFAULT_MM, shown: { rooms: true, grid: true, shapes: true }, hidden };
    const meta = await saveToDoc(this.app.doc, o.building, shapes, { path: f.path && host.isDesktop ? f.path : null, view });
    const sheets = sheetsKept(this.data?.sheets, o.building);   // a model read again keeps the sheets of the levels it still has
    if (sheets) meta.sheets = sheets;
    if (o.note) meta.note = o.note;
    // Read Again keeping the edits: the log stays on the design and is laid on the file as it is now (the live model replays it; what no
    // longer fits is skipped and listed in Counts), the view and the shapes' own edits stay
    const old = this.data;
    const keeping = keep && old && ((old.edits?.length || 0) > 0 || old.shapeEdits);
    if (keeping) {
      meta.edits = old.edits || [];
      meta.seq = Math.max(old.seq || 0, o.building.seq || 0);
      if (old.shapeEdits) meta.shapeEdits = old.shapeEdits;
      if (old.ifc) meta.ifc = old.ifc;
      if (old.view) meta.view = old.view;
    }
    this.token++;
    this.clearCur();
    this.app.editState(this.data ? 'Read building model again' : 'Open building model', (doc) => { doc.data.building = meta; });
    this.sig = meta.assets.model;
    this.shapeSig = JSON.stringify(meta.shapeEdits || {});
    if (keeping) {
      // (the screen is made from the live model: the file with the edits on it)
      this.sig = '';
      this.fromDoc();
      await this.settled();
      this.panelClosed = false;
      const live = this.app.buildingLive?.live;
      const skipped = live?.skipped?.length || 0;
      if (!quiet) {
        const n = this.building ? listElements(this.building, { limit: 1e9 }).total - listElements(this.building, { kind: 'grid', limit: 1e9 }).total : 0;
        toast(`${file} read again: ${plural(n, 'element')}${skipped ? `, ${skipped} of your edits no longer fit (see COUNTS)` : ''}`, skipped ? 'warn' : 'ok', 6000);
      }
      return { summary: r.summary, kinds: r.kinds, skipped };
    }
    this.adopt(o.building, o.prepared, o.categories);
    this.mode = '3d';
    this.level = view.level;
    this.panelClosed = false;
    this.afterChange({ fit: true });
    if (!quiet) {
      const n = r.kinds.reduce((t, k) => (k.kind === 'grid' ? t : t + k.real + k.shape), 0);
      toast(`${file}: ${plural(n, 'element')} (${readWords(r)})${r.shapeBoxes ? `; ${plural(r.shapeBoxes, 'shape')} kept as boxes` : ''}`, 'ok', 6000);
    }
    return { summary: r.summary, kinds: r.kinds };
  }

  /** Read the file again: where it was (the desktop), else the file asked for. */
  async reread(file = null) {
    const d = this.data;
    if (!d) { toast('Open a building model first (BUILDING > OPEN > Open Building Model)', 'info'); return null; }
    // with edits on the design: keep them on the file as it is now, or start from the file (nothing asked when there are none)
    const choice = await edit.rereadChoice(this, d.file || d.name);
    if (choice === 'cancel') return null;
    const opts = { keep: choice === 'keep' };
    if (file) return this.openBytes(file, opts);   // (the file in hand: a test's stand-in for the person picking it again)
    if (d.path && host.isDesktop) {
      let f;
      try { f = await host.readModelFile(d.path); } catch (e) {
        toast(`${d.file || 'The model'} ${/ENOENT|no such file|cannot find/i.test(e.message || '') ? `was not found: ${d.path}` : `could not be read: ${e.message}`} - pick it again`, 'error', 6000);
        return this.openFile(opts);
      }
      return this.openBytes(f, opts);
    }
    return this.openFile(opts);
  }

  remove() {
    if (!this.data) return;
    const name = this.data.name;
    this.token++;
    this.app.editState('Remove building model', (doc) => { delete doc.data.building; });
    this.sig = '';
    this.clearCur();
    this.afterChange();
    toast(`${name} taken out of the design`, 'info');
  }

  /** Escape while reading ends it (the reader cannot stop mid-run: its worker is ended). */
  stopReading() {
    if (!this.reading) return false;
    this.reading.ac.abort();
    return true;
  }

  // ================================================================== what is drawn
  mat(trade) {
    const key = `${trade}|${this.mode}`;
    let m = this.mats.get(key);
    if (!m) {
      const kind = trade.startsWith('shape:') ? 'shape' : trade;
      let color = KIND_COLORS[kind] ?? KIND_COLORS.shape;
      const room = trade === 'room';
      if (this.mode === 'plan') {
        const c = new THREE.Color(color);
        if (!room) c.multiplyScalar(this.vp.theme === 'light' ? 0.62 : 0.9);
        m = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, transparent: room, opacity: room ? 0.5 : 1, depthWrite: !room });
      } else {
        m = new THREE.MeshStandardMaterial({ color, metalness: 0, roughness: 0.85, side: THREE.DoubleSide, flatShading: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, transparent: room, opacity: room ? 0.55 : 1, depthWrite: !room });
      }
      this.mats.set(key, m);
    }
    return m;
  }

  /** Is this category on screen: not put away, and its SHOW switch on. */
  visible(trade) {
    if (this.hidden.has(trade)) return false;
    if (trade === 'room') return this.shown.rooms;
    if (trade.startsWith('shape:')) return this.shown.shapes;
    return true;
  }

  /** Everything drawn as the design says (the eyes, SHOW, the mode): after any change. */
  refresh() {
    const c = this.cur;
    if (this.matTheme !== this.vp.theme) { this.matTheme = this.vp.theme; this.mats.clear(); }
    if (c) {
      for (const mesh of c.meshes.values()) { const trade = mesh.userData.trade; mesh.visible = this.visible(trade); mesh.material = this.mat(trade); }
      if (this.gridLines) this.gridLines.visible = this.shown.grid;
    }
    this.vp.groups.building.userData.box = this.extent();
    this.applyClip(this.mode === 'plan' && !!c);
    this.drawPlan();
    this.sheets.sync();
    this.placeLabels();
    this.vp.markSceneDirty();
    this.vp.requestRender();
  }

  /** The plan's poche, linework and stair / roof words from the live model's plan (LivePlan), over the clipped meshes. */
  drawPlan() {
    if (this.planNode) { this.root.remove(this.planNode); for (const o of [...this.planNode.children]) { o.geometry?.dispose(); o.material?.dispose(); } this.planNode = null; }
    this.planWords = [];
    const c = this.cur, host = this.app.buildingLive;
    if (!c?.live || this.mode !== 'plan' || !host?.plan || host.live !== c.live) return;
    const lv = this.levelInfo();
    if (!lv) return;
    let lp = null;
    try { lp = host.plan.level(lv.id, { cutMm: this.cutMm }); } catch (e) { console.warn('building', e); return; }
    const made = planGroup(lp, { rooms: this.shown.rooms, grid: this.shown.grid, ink: this.vp.theme === 'light' ? 0x1b2733 : 0xf2f6fa });
    this.planNode = made.group;
    this.planWords = made.words;
    this.root.add(this.planNode);
  }

  /** What is shown, in inches (the view's extent). */
  extent() {
    const c = this.cur;
    if (!c) return null;
    const b = new THREE.Box3();
    for (const [trade, mesh] of c.meshes) if (mesh.visible && mesh.geometry.boundingBox) b.union(mesh.geometry.boundingBox);
    return b.isEmpty() ? c.box.clone() : b;
  }

  levelInfo(id = this.level) {
    const b = this.building;
    if (!b) return null;
    const lv = levelsOf(b).find((l) => l.id === id) || levelsOf(b)[0] || null;
    return lv ? { ...lv, z: lv.elevationIn - this.cur.origin[2] } : null;
  }

  /** The plan's cut: the band of the level (floor to cut height) is all that shows. */
  applyClip(on) {
    const r = this.vp.renderer;
    if (!on) {
      if (this.clipOn) { r.clippingPlanes = this.clipWas || []; this.clipOn = false; this.vp.requestRender(); }
      return;
    }
    const lv = this.levelInfo();
    if (!lv) return;
    if (!this.clipOn) { this.clipWas = r.clippingPlanes || []; this.clipOn = true; }
    const top = lv.z + this.cutMm / MM_PER_IN, bottom = lv.z - PLAN_BELOW_IN;
    this.band = { top, bottom };
    r.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 0, -1), top), new THREE.Plane(new THREE.Vector3(0, 0, 1), -bottom)];
  }

  // ---------------------------------------------------------------- grid lines and the plan's tags
  makeGrid(b, origin) {
    const lines = [];
    for (const id of b.order) {
      const n = b.info[id], rec = b.elements[id];
      if (n?.kind === 'grid' && rec?.start && rec?.end) lines.push(rec);
    }
    if (!lines.length) return null;
    const z = (levelsOf(b)[0]?.elevationIn ?? 0) - origin[2] + 0.5;
    const pos = [];
    for (const g of lines) pos.push(g.start.x / MM_PER_IN - origin[0], g.start.y / MM_PER_IN - origin[1], z, g.end.x / MM_PER_IN - origin[0], g.end.y / MM_PER_IN - origin[1], z);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    const seg = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x7a8794 }));
    seg.name = 'building-grid';
    seg.userData.noPick = true;
    return seg;
  }

  clearLabels() { for (const l of this.labels) l.remove(); this.labels = []; }
  tag(cls, lines, p) {
    const el = h('div', { class: `shop-lbl bd-tag ${cls}` }, lines.map((t, i) => h('div', { class: i === 0 ? 'sl-name' : 'sl-sub' }, t)));
    el.style.pointerEvents = 'none';
    this.labels.push(this.vp.addLabel(el, p));
  }
  /** The plan's tags: a room's number, name and area; a door's and window's mark; a grid line's bubble. */
  placeLabels() {
    this.clearLabels();
    const c = this.cur;
    if (!c || this.mode !== 'plan' || !this.active) return;
    const b = c.building, O = c.origin, lv = this.levelInfo();
    if (!lv) return;
    let n = 0;
    const zTag = lv.z + 1;
    if (this.shown.rooms) {
      for (const r of roomsOf(b, { level: lv.id })) {
        if (n++ >= LABEL_CAP) break;
        const q = interiorPoint(r.outline);
        this.tag('bd-room-tag', [r.number, r.name, `${Math.round(r.areaSqFt).toLocaleString('en-US')} sq ft`].filter((t) => t !== undefined && t !== ''), [q.x / MM_PER_IN - O[0], q.y / MM_PER_IN - O[1], zTag]);
      }
    }
    for (const kind of ['door', 'window']) {
      if (this.hidden.has(kind)) continue;
      for (const it of listElements(b, { kind, level: lv.id, limit: 1e6 }).items) {
        if (!it.mark || n++ >= LABEL_CAP) continue;
        const e = this.elemOf(it.id);
        if (!e?.box) continue;
        const bx = e.box;
        this.tag(`bd-mark-tag ${kind}`, [it.mark], [(bx.min[0] + bx.max[0]) / 2 - O[0], (bx.min[1] + bx.max[1]) / 2 - O[1], zTag]);
      }
    }
    for (const w of this.planWords) this.tag('bd-plan-word', [w.text], [w.p[0], w.p[1], zTag]);
    if (this.shown.grid) {
      for (const id of b.order) {
        const rec = b.elements[id];
        if (b.info[id]?.kind !== 'grid' || !rec?.start) continue;
        this.tag('bd-grid-tag', [String(rec.label ?? '')], [rec.start.x / MM_PER_IN - O[0], rec.start.y / MM_PER_IN - O[1], zTag]);
      }
    }
  }

  // ================================================================== the view: 3D and the plans
  viewState() {
    const nav = this.vp.nav;
    return { q: nav.quaternion().toArray(), target: nav.target.toArray(), dist: nav.dist, ortho: nav.orthoNow };
  }
  fitAll() {
    const b = this.extent();
    if (!b) return;
    const s = b.getBoundingSphere(new THREE.Sphere());
    this.vp.nav.fitSphere(s.center, Math.max(60, s.radius * 1.05));
    this.vp.requestRender();
  }
  overview() {
    this.vp.nav.setView(new THREE.Vector3(0.35, -0.9, 1.1), new THREE.Vector3(0, 0, 1), { instant: true, face: false });
    this.fitAll();
  }
  show3d() {
    if (!this.cur) { toast('Open a building model first (BUILDING > OPEN > Open Building Model)', 'info'); return; }
    if (this.mode === '3d') return;
    this.mode = '3d';
    this.keepView();
    this.refresh();
    if (this.view3d) this.app.restoreView(this.view3d); else this.overview();
    this.afterChange();
  }
  showPlan(levelId = null) {
    if (!this.cur) { toast('Open a building model first (BUILDING > OPEN > Open Building Model)', 'info'); return; }
    const lv = this.levelInfo(levelId || this.level);
    if (!lv) { toast('This building has no levels to show a plan of', 'info'); return; }
    if (this.mode === '3d') this.view3d = this.viewState();
    this.mode = 'plan';
    this.level = lv.id;
    this.keepView();
    this.refresh();
    this.vp.nav.setView(new THREE.Vector3(0, 0, 1), UP, { instant: true, face: true });
    const b = this.extent();
    if (b) {
      const s = b.getBoundingSphere(new THREE.Sphere());
      // (a building with nothing drawn yet: about 40 ft across, so the first wall has room)
      if (!(s.radius > 0)) this.vp.nav.fitSphere(new THREE.Vector3(0, 0, lv.z), 300);
      else this.vp.nav.fitSphere(new THREE.Vector3(s.center.x, s.center.y, lv.z), Math.max(60, s.radius * 0.95));
    }
    this.afterChange();
  }
  setCut(mm) {
    if (!(mm > 0)) return false;
    this.edit('Cut height', (d) => { d.view = { ...(d.view || {}), cutMm: Math.round(mm * 100) / 100 }; });
    return true;
  }
  setShow(what, on) {
    if (!this.data || this.shown[what] === on) return;
    const word = { rooms: 'Rooms', grid: 'Grid', shapes: 'Shapes' }[what];
    this.edit(`${on ? 'Show' : 'Hide'} ${lc(word)}`, (d) => { d.view = { ...(d.view || {}), shown: { ...this.shown, [what]: on } }; });
  }
  setCategoryShown(trade, on) {
    if (!this.data || this.hidden.has(trade) === !on) return;
    this.edit(`${on ? 'Show' : 'Hide'} ${lc(tradeLabel(trade))}`, (d) => {
      const hs = new Set(d.view?.hidden || []);
      if (on) hs.delete(trade); else hs.add(trade);
      d.view = { ...(d.view || {}), hidden: [...hs] };
    });
  }
  /** A kind's eye: the rooms' is SHOW > Rooms (their tags in the plan too). */
  setKind(kind, on) { if (kind === 'room') this.setShow('rooms', on); else this.setCategoryShown(kind, on); }
  /** Several categories at once (a folder's eye over its classes): one undo step. */
  setCategoriesShown(trades, on) {
    if (!this.data) return;
    const hs = this.hidden;
    if (trades.every((t) => hs.has(t) === !on)) return;
    this.edit(`${on ? 'Show' : 'Hide'} shapes`, (d) => {
      const s = new Set(d.view?.hidden || []);
      for (const t of trades) { if (on) s.delete(t); else s.add(t); }
      d.view = { ...(d.view || {}), hidden: [...s] };
    });
  }

  afterChange({ fit = false } = {}) {
    if (this.active) {
      this.refresh();
      if (fit && this.cur) {
        if (this.mode === 'plan') { this.mode = '3d'; this.showPlan(this.level); } else this.overview();
      }
      this.renderPanel();
      this.renderProps();
      this.app.browser.render();
      this.app.refreshToolbarState?.();
    }
  }

  // ================================================================== picking
  /** The element under the pointer: { id, k, trade, point } or null. */
  hitAt(x, y) {
    const c = this.cur;
    if (!c) return null;
    const ray = this.vp.ray(x, y);
    const hits = [];
    for (const part of this.partsNow()) {
      if (!this.visible(part.trade)) continue;
      for (const hit of part.bvh.raycast(ray, THREE.DoubleSide)) {
        if (this.mode === 'plan' && this.band && (hit.point.z > this.band.top || hit.point.z < this.band.bottom)) continue;
        hits.push({ distance: hit.distance, part, tri: hit.faceIndex, point: hit.point });
      }
    }
    // a plan sees a door or window as a thin leaf under its cut: the click lands on the opening's footprint too
    if (this.mode === 'plan' && this.band) {
      const foot = this.openingAt(ray);
      if (foot && !hits.some((x) => pickRank(x.part.trade) === 0)) return { id: foot.id, trade: foot.trade, point: foot.point };
    }
    if (!hits.length) return null;
    // the nearest; within TIE inches of it the thing a person means (a door in its floor's plane, a wall on its slab)
    const near = Math.min(...hits.map((x) => x.distance));
    const best = hits.filter((x) => x.distance <= near + PICK_TIE_IN).sort((a, b) => pickRank(a.part.trade) - pickRank(b.part.trade) || a.distance - b.distance)[0];
    const k = best.part.elem[best.part.geometry.index.array[best.tri * 3]];
    const e = best.part.elements[k];
    return { id: e.id, trade: best.part.trade, point: best.point };
  }
  /** The door or window of the plan's level whose footprint (a little wider than the opening) the ray comes down on. */
  openingAt(ray) {
    const c = this.cur, lv = this.levelInfo();
    if (!c || !lv || Math.abs(ray.direction.z) < 1e-6) return null;
    const t = (this.band.top - ray.origin.z) / ray.direction.z;
    if (!(t > 0)) return null;
    const pt = ray.at(t, new THREE.Vector3());
    const O = c.origin, pad = 1.5;
    for (const kind of ['door', 'window']) {
      if (!this.visible(kind)) continue;
      for (const it of listElements(c.building, { kind, level: lv.id, limit: 1e6 }).items) {
        const e = this.elemOf(it.id);
        if (!e?.box) continue;
        const bx = e.box;
        if (pt.x >= bx.min[0] - O[0] - pad && pt.x <= bx.max[0] - O[0] + pad && pt.y >= bx.min[1] - O[1] - pad && pt.y <= bx.max[1] - O[1] + pad) return { id: it.id, trade: kind, point: pt };
      }
    }
    return null;
  }
  setLit(which, id) {
    if (which === 'pick') { this.syncPickLit(); return; }
    const slot = this.lit[which];
    if (slot) { slot.parent?.remove(slot); slot.geometry.dispose(); this.lit[which] = null; }
    if (!id || !this.cur) { this.vp.requestRender(); return; }
    this.litMat ||= {};
    this.litMat[which] ||= new THREE.MeshBasicMaterial({ color: which === 'pick' ? 0x1e88e5 : 0x6db8ff, transparent: true, opacity: which === 'pick' ? 0.7 : 0.5, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(this.litGeometry(id), this.litMat[which]);
    mesh.renderOrder = which === 'pick' ? 6 : 5;
    mesh.userData.noPick = true;
    this.root.add(mesh);
    this.lit[which] = mesh;
    this.vp.requestRender();
  }
  /** The picks are lit: one mesh each (the pick colour). */
  syncPickLit() {
    for (const m of this.pickMeshes) { m.parent?.remove(m); m.geometry.dispose(); }
    this.pickMeshes = [];
    if (this.cur) {
      this.litMat ||= {};
      this.litMat.pick ||= new THREE.MeshBasicMaterial({ color: 0x1e88e5, transparent: true, opacity: 0.7, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      let n = 0;
      for (const id of this.picks) {
        if (++n > 400) break;
        const mesh = new THREE.Mesh(this.litGeometry(id), this.litMat.pick);
        mesh.renderOrder = 6;
        mesh.userData.noPick = true;
        this.root.add(mesh);
        this.pickMeshes.push(mesh);
      }
    }
    this.vp.requestRender();
  }
  /** What is picked and still there. */
  pickable(id) { return !!id && (!!this.elemOf(id) || this.building?.info[id]?.kind === 'grid'); }
  pickedIds() { return [...this.picks].filter((id) => this.pickable(id)); }
  /** The picks are these (what is not there is left out): the lit meshes, PROPERTIES, the browser and the grips follow. */
  setPicks(ids) {
    if (!this.cur) return;
    this.picks = new Set([...new Set(ids)].filter((id) => this.pickable(id)));
    this.picked = [...this.picks].pop() || null;
    if (this.picks.size) this.propsClosed = false;
    this.syncPickLit();
    this.renderProps();
    this.app.browser.render();
    this.grips.paint();
    this.tools.picksChanged();
  }
  /** Pick an element by its id (a click, a browser row): PROPERTIES shows it. `add`: Shift adds it (or takes it off when it is picked). */
  pick(id, { fly = false, add = false } = {}) {
    const c = this.cur;
    if (!c) return;
    if (!id || !this.pickable(id)) { if (!add) this.setPicks([]); return; }
    if (add) this.setPicks(this.picks.has(id) ? [...this.picks].filter((x) => x !== id) : [...this.picks, id]);
    else this.setPicks([id]);
    if (fly) this.fitElement(id);
  }
  fitElement(id) {
    const e = this.elemOf(id);
    if (!e?.box) return;
    const O = this.cur.prepared.origin;
    const b = new THREE.Box3(new THREE.Vector3(e.box.min[0] - O[0], e.box.min[1] - O[1], e.box.min[2] - O[2]), new THREE.Vector3(e.box.max[0] - O[0], e.box.max[1] - O[1], e.box.max[2] - O[2]));
    const s = b.getBoundingSphere(new THREE.Sphere());
    this.vp.nav.fitSphere(s.center, Math.max(24, s.radius * 1.6));
    this.vp.requestRender();
  }

  pointerDown(info) {
    if (this.tools.pointerDown(info)) return true;
    if (info.button !== 0) return false;
    if (this.grips.pointerDown(info)) return true;
    this.press = { x0: info.x, y0: info.y, shift: info.shift || info.ctrl, box: null };
    try { this.vp.dom.setPointerCapture(info.e.pointerId); } catch { /* */ }
    return true;
  }
  pointerMove(info) {
    if (this.tools.pointerMove(info)) return true;
    if (this.grips.pointerMove(info)) return true;
    const pr = this.press;
    if (pr) {
      // a press that moves past 5 px is a window (left to right: what is whole inside it) or a crossing (right to left: what it touches)
      if (!pr.box && Math.hypot(info.x - pr.x0, info.y - pr.y0) > 5) {
        pr.box = h('div', { class: 'selbox' });
        this.app.ui.overlay.append(pr.box);
      }
      if (pr.box) {
        Object.assign(pr.box.style, { left: `${Math.min(pr.x0, info.x)}px`, top: `${Math.min(pr.y0, info.y)}px`, width: `${Math.abs(info.x - pr.x0)}px`, height: `${Math.abs(info.y - pr.y0)}px` });
        pr.box.classList.toggle('crossing', info.x < pr.x0);
        pr.x = info.x; pr.y = info.y;
      }
      return true;
    }
    const hit = this.hitAt(info.x, info.y);
    const k = hit ? hit.id : null;
    if (k !== this.hovered) { this.hovered = k; this.setLit('hover', k); }
    this.vp.dom.style.cursor = hit ? 'pointer' : '';
    return true;
  }
  pointerUp(info) {
    if (this.tools.running && this.tools.pointerUp(info)) return;
    if (this.grips.drag) { this.grips.pointerUp(info); return; }
    const pr = this.press;
    this.press = null;
    try { this.vp.dom.releasePointerCapture(info.e.pointerId); } catch { /* */ }
    if (!pr) return;
    if (pr.box) {
      pr.box.remove();
      this.pickInBox(pr.x0, pr.y0, info.x, info.y, pr.shift);
      return;
    }
    const hit = this.hitAt(info.x, info.y);
    this.pick(hit ? hit.id : null, { add: pr.shift });
  }
  /** A window or crossing over the screen: the elements of what is shown (this plan's level, or all in 3D) whose box is whole inside it
   *  (window) or touches it (crossing: dragged right to left). Shift adds to the picks. */
  pickInBox(x0, y0, x1, y1, add) {
    const c = this.cur, b = this.building;
    if (!c || !b) return;
    const crossing = x1 < x0;
    const lo = [Math.min(x0, x1), Math.min(y0, y1)], hi = [Math.max(x0, x1), Math.max(y0, y1)];
    const O = c.prepared.origin, lv = this.mode === 'plan' ? this.levelInfo() : null;
    const found = [];
    for (const it of listElements(b, { limit: 1e6 }).items) {
      if (it.kind === 'grid') continue;
      if (lv && it.level !== lv.id) continue;
      const trade = b.info[it.id]?.trade || (b.info[it.id]?.real === false ? `shape:${b.info[it.id].ifc}` : it.kind);
      if (!this.visible(trade)) continue;
      const e = this.elemOf(it.id);
      if (!e?.box) continue;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const X of [e.box.min[0], e.box.max[0]]) for (const Y of [e.box.min[1], e.box.max[1]]) for (const Z of [e.box.min[2], e.box.max[2]]) {
        const sp = this.vp.toScreen([X - O[0], Y - O[1], Z - O[2]]);
        minX = Math.min(minX, sp.x); maxX = Math.max(maxX, sp.x); minY = Math.min(minY, sp.y); maxY = Math.max(maxY, sp.y);
      }
      const inside = minX >= lo[0] && maxX <= hi[0] && minY >= lo[1] && maxY <= hi[1];
      const touches = maxX >= lo[0] && minX <= hi[0] && maxY >= lo[1] && minY <= hi[1];
      if (crossing ? touches : inside) found.push(it.id);
    }
    // (a door in a picked wall rides with it; a room in a window of its walls is picked too: the pick says it plainly)
    this.setPicks(add ? [...this.picks, ...found] : found);
    if (!found.length && !add) this.app.updateHint('');
  }
  dblclick(info) {
    const hit = this.hitAt(info.x, info.y);
    if (hit) { this.pick(hit.id, { fly: true }); return true; }
    return false;
  }
  pointerLeave() {
    this.hovered = null;
    this.setLit('hover', null);
    this.vp.dom.style.cursor = '';
  }
  /** A right-click on the canvas picks what is under it (unless it is picked) and the menu follows (contextItems). */
  rightClick(info) {
    const hit = this.hitAt(info.x, info.y);
    if (hit && !this.picks.has(hit.id)) this.pick(hit.id);
    else if (!hit && !this.tools.running) this.setPicks([]);
  }
  /** The canvas menu: the edit commands for what is picked. */
  contextItems() {
    const ids = this.pickedIds();
    const real = ids.filter((id) => this.building?.info[id]?.real !== false);
    const items = [];
    if (ids.length) {
      items.push({ label: 'Properties', icon: 'bd-props', action: () => this.showProps() });
      items.push({ label: 'Fit', icon: 'fit', action: () => this.fitElement(ids[ids.length - 1]) }, { sep: true });
      items.push({ label: 'Move', icon: 'move-translate', action: () => this.app.runCommand('building.move') });
      if (real.length) items.push({ label: 'Copy', icon: 'copy', action: () => this.app.runCommand('building.copy') }, { label: 'Rotate', icon: 'move-rotate', action: () => this.app.runCommand('building.rotate') });
      items.push({ label: 'Delete', icon: 'delete', action: () => this.app.runCommand('building.delete') });
      if (real.length) items.push({ sep: true }, { label: 'Edit Type…', icon: 'bd-edit-type', action: () => this.app.runCommand('building.editType') });
    }
    return items;
  }
  key(e) {
    if (this.tools.key(e)) return true;
    if (this.grips.key(e)) return true;
    if (this.chords.key(e)) return true;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'Delete' && this.cur && !this.tools.running) { edit.deletePicked(this); return true; }
    if (e.key === 'Escape') {
      if (this.stopReading()) return true;
      if (this.picks.size) { this.setPicks([]); return true; }
    }
    return false;
  }

  // ================================================================== activate / deactivate
  async activate() {
    const app = this.app, vp = this.vp;
    this.active = true;
    app.ui.main.closest('#app')?.classList.add('building-mode');
    this.saved = { groups: {}, grid: vp.showGrid, view: this.viewState(), home: vp.nav.home };
    for (const g of ['bodies', 'construct', 'sketch', 'trails', 'overlay', 'highlight', 'preview', 'gizmo']) {
      this.saved.groups[g] = vp.groups[g].visible;
      vp.groups[g].visible = false;
    }
    vp.showGrid = false;
    vp.groups.building.visible = true;
    vp.nav.home = null;
    this.panelClosed = false;
    if (this.data && !this.cur && !this.loading) { this.sig = ''; }
    this.fromDoc();
    if (this.stale) { this.stale = false; if (!this.syncDisplay()) this.rebuildFromLive(); }
    if (this.cur) { if (this.mode === 'plan') { this.mode = '3d'; this.showPlan(this.level); } else this.overview(); }
    this.refresh();
    this.renderPanel();
    this.renderProps();
    app.browser.render();
    vp.markSceneDirty();
  }

  async deactivate() {
    const app = this.app, vp = this.vp;
    this.tools.end();
    this.chords.reset();
    this.setLit('hover', null);
    this.clearLabels();
    this.applyClip(false);
    this.active = false;
    this.panel.hide();
    this.props.hide();
    vp.groups.building.visible = false;
    for (const [g, v] of Object.entries(this.saved?.groups || {})) vp.groups[g].visible = v;
    vp.showGrid = this.saved?.grid ?? true;
    vp.nav.home = this.saved?.home ?? null;
    if (this.saved?.view) app.restoreView(this.saved.view);
    app.ui.main.closest('#app')?.classList.remove('building-mode');
    app.browser.render();
    vp.markSceneDirty();
  }

  // ================================================================== the panels
  /** The empty state and the reading state (a panel written like TAKEOFF's): hidden once a building is shown. */
  renderPanel() {
    const p = this.panel;
    if (!this.active) return;
    if (this.cur && !this.reading) { p.hide(); return; }
    if (this.reading) {
      p.setTitle('BUILDING');
      fill(p.body, hint(`Reading ${this.reading.file}… A big model takes a while. Esc stops it.`));
    } else if (this.loading) {
      p.setTitle('BUILDING');
      fill(p.body, hint('Drawing the building saved in this design…'));
    } else if (this.error) {
      p.setTitle('BUILDING');
      fill(p.body, hint(`The building saved in this design could not be drawn: ${this.error}`), section(null, h('div', { class: 'btn-row' }, button('Open Building Model…', 'bd-open', () => this.openFile(), false, 'An architect\'s model: IFC (.ifc) or Revit (.rvt)', { primary: true }))));
    } else {
      p.setTitle('BUILDING');
      fill(p.body,
        hint('Open an architect\'s model to see its walls, doors, windows, floors, rooms and levels, and click anything to see what it is; or start a new building and draw it.'),
        section(null, h('div', { class: 'btn-row' }, button('Open Building Model…', 'bd-open', () => this.openFile(), false, 'An architect\'s model: IFC (.ifc) or Revit (.rvt)', { primary: true }), button('New Building', 'bd-new', () => this.app.runCommand('building.new'), false, 'Start a building here: Level 1 and Level 2, ready to draw on'))));
    }
    if (!p.shown) p.show();
  }

  /** PROPERTIES: what is picked, in the rows of its kind; the rows an element can be changed by are boxes that commit as they are left
   *  (one undo step each, through the same edit the AI tool makes). */
  renderProps() {
    const p = this.props;
    const ids = this.pickedIds();
    if (!this.active || !this.cur || !ids.length || this.propsClosed) { p.hide(); return; }
    // heads in capitals as TAKEOFF's PROPERTIES writes them; the full name / the exact set name is the head's tip
    const head = (title, tip, ...rows) => { const el = section(title, infoRows(rows)); el.firstChild.title = tip; return el; };
    const live = this.app.buildingLive?.live;
    // (a file just opened is shown from the reader's own display: its live model is made now, and PROPERTIES is made again
    // with the rows that can be changed when it is ready, never the words that say it cannot be)
    if (!live && this.app.buildingLive?.data && !this.liveWait) {
      this.liveWait = this.app.buildingLive.ensure().catch(() => null).then((l) => { this.liveWait = null; if (l && this.active && this.picks.size) this.renderProps(); });
    }
    const b = this.cur.building;
    if (ids.length > 1) {
      const real = ids.filter((id) => b.info[id]?.real !== false);
      const kinds = new Map();
      for (const id of ids) { const k = b.info[id]?.real === false ? 'shape' : b.info[id]?.kind; kinds.set(k, (kinds.get(k) || 0) + 1); }
      const body = [];
      const rows = live && real.length === ids.length ? propRows(planCtx(live, this.level), ids, { fmt: this.fmt.exact }) : null;
      if (rows) body.push(this.editSection(`${rows.head}S (${ids.length})`, rows, ids, live));
      else {
        body.push(head('PICKED', `${ids.length} elements`, ...[...kinds].map(([k, n]) => [KIND_LABEL[k] || (k === 'shape' ? 'Shapes' : k), String(n)])));
        body.push(hint(kinds.size > 1 ? 'Picked together, they can be moved, copied and deleted; pick one kind to change what they share.' : 'These have nothing to change together; Move, Copy and Delete work.'));
      }
      fill(p.body, ...body);
      if (!p.shown) p.show();
      return;
    }
    const id = ids[0];
    const pr = propertiesOf(b, id, { fmtLen: this.fmt.exact });
    if (!pr) { p.hide(); return; }
    const body = [];
    const ed = live && pr.real ? propRows(planCtx(live, this.level), [id], { fmt: this.fmt.exact }) : null;
    if (ed) {
      body.push(this.editSection(pr.head, ed, [id], live, pr));
    } else body.push(head(pr.head, pr.title, ...pr.rows.map((r) => [r.label, r.text])));
    if (!pr.real) {
      body.push(hint('A shape: drawn from the file as it is. It has no wall, door or room data to show.'));
      body.push(hint('Only Delete and Move work on a shape: its corners and sizes cannot be changed.'));
    } else if (!ed) body.push(hint(live || !this.app.buildingLive?.data ? this.noEditWords(id) : 'Getting this ready to change…'));
    else if (ed.kind === 'roof' && live.head.elements[id]?.kind === 'architecture.roof') body.push(hint('Its footprint cannot be moved yet: delete it and draw it again.'));
    for (const n of pr.notes) body.push(hint(n));
    for (const s of pr.sets) if (s.rows.length) body.push(head(s.head, s.name, ...s.rows.map((r) => [r.label, r.text])));
    fill(p.body, ...body);
    if (!p.shown) p.show();
  }
  /** What a kind with no row to change says. */
  noEditWords(id) {
    const k = this.building?.info[id]?.kind;
    if (k === 'column' || k === 'beam') return `A ${k} cannot be changed here: delete it and draw it again (Delete); it cannot be moved either.`;
    return 'Nothing here can be changed yet: delete it and draw it again (Delete).';
  }
  /** One section: the editable rows of the kind, then the read-only rows the box set does not cover (Level, Length, Area ...). */
  editSection(title, ed, ids, live, pr = null) {
    const rows = [];
    const covered = new Set([...ed.rows.map((r) => r.key), 'family', 'type', ...(ed.rows.some((r) => r.key === 'width') ? ['size'] : [])]);
    for (const r of ed.rows) {
      if (r.type === 'info') { rows.push(h('div', { class: 'drow', title: r.tip }, h('label', null, r.label), h('span', { class: 'dc-v' }, r.text))); continue; }
      if (r.type === 'pick') {
        const opts = r.varies ? [['', 'varies'], ...r.options] : r.options;
        rows.push(selectRow(r.label, opts, r.varies ? '' : r.text, (v) => this.commitRow(ids, r, v), { refused: () => this.renderProps() }));
        continue;
      }
      let rowEl;
      rowEl = editRow(r.label, r.text, (text) => this.commitRow(ids, r, text, () => rowEl.querySelector('input')), { tip: r.tip, placeholder: r.varies ? 'varies' : (r.placeholder || ''), allowEmpty: r.key === 'fire' || r.key === 'mark' });
      if (r.varies) rowEl.querySelector('input').value = '';
      rows.push(rowEl);
    }
    if (pr) for (const r of pr.rows) if (!covered.has(r.key)) rows.push(h('div', { class: 'drow' }, h('label', null, r.label), h('span', { class: 'dc-v' }, r.text)));
    const el = section(title, h('div', null, rows));
    el.firstChild.title = pr?.title || title;
    return el;
  }
  /** A box left or a pick chosen: the change as one undo step. true when it is being made (a refusal is shown as it comes). */
  commitRow(ids, row, input, boxOf = null) {
    const live = this.app.buildingLive?.live;
    if (!live) return false;
    if (row.type === 'pick' && input === NEW_TYPE) { edit.newTypeFor(this, ids).then(() => this.renderProps()); return false; }
    let q;
    try {
      const v = row.type === 'length' ? this.app.doc.evalExpr(String(input), 'length') : input;
      if (row.type === 'length' && !Number.isFinite(v)) throw new Error(`${row.label}: "${input}" is not a length (such as 10'-6" or 126)`);
      const args = row.apply(v);
      if (!args || !Object.keys(args).length) return 'same';
      q = editRequest(planCtx(live, this.level), ids, args);
    } catch (e) { toast(e.message, 'error', 4000); return false; }
    this.app.buildingLive.run(q.cmd, q.label).then((r) => {
      if (r.ok) return;
      toast(r.message || 'It could not be changed', 'error', 5000);
      boxOf?.()?.classList.add('bad');
      if (!boxOf) this.renderProps();
    });
    return true;
  }
  showProps() {
    if (!this.cur) { toast('Open a building model first (BUILDING > OPEN > Open Building Model)', 'info'); return; }
    this.propsClosed = false;
    if (!this.picked) { toast('Pick an element to see its properties', 'info'); return; }
    this.renderProps();
  }

  // ================================================================== Counts and the element list
  countsDialog() {
    const b = this.building;
    if (!b) { toast('Open a building model first (BUILDING > OPEN > Open Building Model)', 'info'); return null; }
    const r = b.report;
    const grids = listElements(b, { kind: 'grid', limit: 1e6 }).total;   // grid lines are no building elements: a line of their own
    const kinds = r.kinds.filter((k) => k.kind !== 'grid');
    const rows = kinds.filter((k) => k.total > 0).map((k) => [k.label, `${k.real.toLocaleString('en-US')} real · ${k.shape.toLocaleString('en-US')} ${k.shape === 1 ? 'shape' : 'shapes'} · ${k.total.toLocaleString('en-US')} in all`]);
    const real = kinds.reduce((n, k) => n + k.real, 0), shape = kinds.reduce((n, k) => n + k.shape, 0);
    const skipped = this.app.buildingLive?.live?.skipped || [];
    const extra = [];
    if (this.data?.shapeBoxes || r.shapeBoxes) extra.push(`Kept in this design: ${plural(this.data?.shapeBoxes || r.shapeBoxes, 'shape')} saved as boxes. BUILDING > OPEN > Read Again brings them back as they are in the file.`);
    if (this.data?.note) extra.push(this.data.note);
    if (/\.rvt$/i.test(b.file || '')) extra.push('A Revit file gives what the Revit reader finds in it; the counts above say what came in. For all of a model\'s walls, doors and rooms, export an IFC from Revit.');
    return modal({
      title: 'COUNTS', width: 460,
      body: h('div', { class: 'tk-dlg' },
        h('div', { class: 'sl-hint' }, `${b.name}: ${plural(real, 'real element')} and ${plural(shape, 'shape')}. A real element is built as a wall, door, floor or room you can click; a shape is drawn from the file as it is.`),
        ...[...rows, ['In all', `${real.toLocaleString('en-US')} real · ${shape.toLocaleString('en-US')} ${shape === 1 ? 'shape' : 'shapes'}`], ...(grids ? [['Grid lines', plural(grids, 'line')]] : [])].map(([k, v]) => h('div', { class: 'drow' }, h('label', null, k), h('span', { class: 'dc-v' }, v))),
        ...(r.notes?.length ? [h('div', { class: 'sl-hint' }, 'Worked out while reading:'), ...groupNotes(r.notes).map((n) => h('div', { class: 'sl-hint' }, n))] : []),
        ...(skipped.length ? [h('div', { class: 'sl-hint' }, `${skipped.length} of your edits no longer fit the file read again:`), ...skipped.map((x) => h('div', { class: 'sl-hint' }, `${x.label || 'An edit'}: ${x.message}`))] : []),
        ...extra.map((t) => h('div', { class: 'sl-hint' }, t))),
      buttons: [{ label: 'Close', primary: true }],
    });
  }

  csvText() {
    const b = this.building;
    const esc = (c) => { const t = c == null ? '' : String(c); return /[",\n\r]/.test(t) || /^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const keys = [['thickness', 'Thickness'], ['height', 'Height'], ['length', 'Length'], ['size', 'Size'], ['area', 'Area'], ['fire', 'Fire rating'], ['ceiling', 'Ceiling'], ['host', 'Host wall']];
    const lines = [[`Building: ${b.name}${b.file ? ` (${b.file})` : ''}`].map(esc).join(',')];
    lines.push(['Kind', 'Level', 'Name', 'Mark', 'Type', 'IFC class', 'Real or shape', ...keys.map((k) => k[1])].map(esc).join(','));
    for (const it of listElements(b, { limit: 1e9 }).items) {
      if (it.kind === 'grid') continue;
      const pr = propertiesOf(b, it.id, { fmtLen: this.fmt.exact });
      const row = (k) => pr?.rows.find((r) => r.key === k)?.text || '';
      lines.push([KIND_SINGULAR[it.kind] || KIND_LABEL[it.kind] || it.kind, it.levelName, it.name, it.mark, it.type, it.ifc, it.real ? 'Real element' : 'Shape', ...keys.map((k) => row(k[0]))].map(esc).join(','));
    }
    return lines.join('\r\n');
  }
  async exportCsv() {
    if (!this.building) { toast('Open a building model first (BUILDING > OPEN > Open Building Model)', 'info'); return null; }
    const name = `${(this.building.name || 'Building').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()} element list.csv`;
    try {
      const path = await host.exportFile({ defaultName: name, data: `﻿${this.csvText()}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }] });
      if (path) toast(`Element list saved: ${path}`, 'ok');
      return path;
    } catch (e) {
      toast(`Export failed: ${e.message}`, 'error');
      return null;
    }
  }

  // ================================================================== Cut Height…
  cutDialog() {
    if (!this.data) { toast('Open a building model first (BUILDING > OPEN > Open Building Model)', 'info'); return null; }
    const L = this.fmt.long;
    const f = h('input', { class: 'inp', value: L(this.cutMm / MM_PER_IN), spellcheck: 'false' });
    const shownText = f.value;
    const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
    const dlg = modal({
      title: 'CUT HEIGHT', width: 420,
      body: h('div', { class: 'tk-dlg' },
        row('Cut height', f, 'How far above the level\'s floor the plan is cut'),
        h('div', { class: 'sl-hint' }, 'A plan is cut this far above its level\'s floor: walls, doors and windows show as they stand at that height. 4\'-0" is the usual.')),
      buttons: [
        { label: 'Set Cut Height', primary: true, action: () => {
          let v;
          try {
            v = f.value === shownText ? this.cutMm / MM_PER_IN : this.app.doc.evalExpr(f.value, 'length');
            if (!(v > 0)) throw new Error('The cut height is more than 0');
            f.classList.remove('bad');
          } catch (e) { f.classList.add('bad'); toast(e.message, 'error'); return false; }
          this.setCut(v * MM_PER_IN);
          return true;
        } },
        { label: 'Cancel' },
      ],
    });
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dlg?.el?.querySelector('.modal-foot .btn.primary')?.click(); } });
    setTimeout(() => { f.focus(); f.select(); });
    return dlg;
  }

  // ================================================================== the browser
  renderBrowser(B) {
    B.open.bdRoot ??= true;
    const b = this.building;
    const rootMenu = (e) => showMenu([
      { label: 'New Building', icon: 'bd-new', action: () => this.app.runCommand('building.new') },
      { label: 'Open Building Model…', icon: 'bd-open', action: () => this.app.runCommand('building.open') },
      { label: 'Read Again', icon: 'bd-reread', action: () => this.app.runCommand('building.reread'), disabled: !this.data },
      { sep: true },
      { label: 'Edit Levels…', icon: 'bd-levels', action: () => this.app.runCommand('building.levels'), disabled: !b },
      { label: 'Counts…', icon: 'bd-counts', action: () => this.app.runCommand('building.counts'), disabled: !b },
      { sep: true },
      { label: 'Remove Building Model', icon: 'delete', action: () => this.app.runCommand('building.remove'), disabled: !this.data },
    ], { x: e.clientX, y: e.clientY });
    B.row({ key: 'bdRoot', label: b ? b.name : 'Building', icon: 'bd-building', radio: true, onDbl: () => { if (this.cur) { if (this.mode === 'plan') this.show3d(); else this.fitAll(); } }, onMenu: rootMenu });
    if (!B.open.bdRoot) return;
    if (!b) {
      B.row({ depth: 1, label: this.reading ? `Reading ${this.reading.file}…` : this.loading ? 'Drawing the saved building…' : 'No building model', icon: 'bd-building', onMenu: rootMenu });
      return;
    }
    const c = this.cur;
    const fmt = this.fmt.exact;   // a level's height reads true, at the design's own precision (as PROPERTIES writes lengths)
    // Levels: a click shows its plan
    B.open.bdLevels ??= true;
    const levels = levelsOf(b);
    B.row({ depth: 1, key: 'bdLevels', label: 'Levels', icon: 'folder', badge: String(levels.length), onMenu: rootMenu });
    if (B.open.bdLevels) {
      for (const lv of levels) {
        const r = B.row({
          depth: 2, label: lv.name, icon: 'bd-level', badge: fmt(lv.elevationIn),
          onClick: () => this.showPlan(lv.id), onDbl: () => this.showPlan(lv.id),
          onMenu: (e) => showMenu([{ label: 'Show Plan', icon: 'bd-plan', action: () => this.showPlan(lv.id) }, { label: '3D', icon: 'bd-3d', action: () => this.show3d() }, { sep: true }, { label: 'Edit Levels…', icon: 'bd-levels', action: () => this.app.runCommand('building.levels') }], { x: e.clientX, y: e.clientY }),
        });
        r.title = `${lv.name}: its floor ${fmt(lv.elevationIn)} above the project's zero`;
        if (this.mode === 'plan' && this.level === lv.id) r.classList.add('selected');
      }
    }
    this.sheets.browserRows(B, levels);
    // the kinds, each with its eye and its elements
    const cats = new Map(c.categories.map((x) => [x.trade, x]));
    for (const kind of REAL_KINDS) {
      const cat = cats.get(kind);
      if (!cat) continue;
      const key = `bd:${kind}`;
      B.open[key] ??= false;
      const shownNow = this.visible(kind);
      B.row({
        depth: 1, key, label: cat.label, icon: KIND_ICON[kind], badge: cat.count.toLocaleString('en-US'),
        vis: shownNow, onVis: (v) => this.setKind(kind, v),
        onMenu: (e) => {
          const all = listElements(b, { kind, limit: 1e6 }).items.map((it) => it.id);
          showMenu([{ label: shownNow ? 'Hide' : 'Show', icon: shownNow ? 'eye-off' : 'eye', action: () => this.setKind(kind, !shownNow) }, { sep: true },
            { label: `Pick All ${all.length}`, icon: 'bd-props', action: () => this.setPicks(all) },
            { label: `Delete All ${all.length}…`, icon: 'delete', action: () => this.deleteAll(cat.label, all) }], { x: e.clientX, y: e.clientY });
        },
      });
      if (B.open[key]) this.elementRows(B, listElements(b, { kind, limit: ROW_CAP + 1 }), 2, KIND_ICON[kind]);
    }
    // shapes: one eye per IFC class
    const shapes = c.categories.filter((x) => x.shape);
    if (shapes.length) {
      B.open.bdShapes ??= false;
      const total = shapes.reduce((n, x) => n + x.count, 0);
      const all = shapes.map((x) => x.trade);
      const on = this.shown.shapes && all.some((t) => !this.hidden.has(t));
      B.row({
        depth: 1, key: 'bdShapes', label: 'Shapes', icon: 'bd-shapes', badge: total.toLocaleString('en-US'), vis: on,
        onVis: (v) => { if (v && !this.shown.shapes) this.setShow('shapes', true); this.setCategoriesShown(all, v); },
        onMenu: (e) => showMenu([{ label: on ? 'Hide' : 'Show', icon: on ? 'eye-off' : 'eye', action: () => this.setCategoriesShown(all, !on) }], { x: e.clientX, y: e.clientY }),
      });
      if (B.open.bdShapes) {
        for (const s of shapes) {
          const shownNow = !this.hidden.has(s.trade);
          B.open[`bd:${s.trade}`] ??= false;
          const r = B.row({
            depth: 2, key: `bd:${s.trade}`, label: s.label, icon: 'bd-shapes', badge: s.count.toLocaleString('en-US'), vis: shownNow && this.shown.shapes,
            onVis: (v) => { if (v && !this.shown.shapes) this.setShow('shapes', true); this.setCategoryShown(s.trade, v); },
            onMenu: (e) => showMenu([{ label: shownNow ? 'Hide' : 'Show', icon: shownNow ? 'eye-off' : 'eye', action: () => this.setCategoryShown(s.trade, !shownNow) }], { x: e.clientX, y: e.clientY }),
          });
          r.title = `${s.trade.slice(6)}: ${plural(s.count, 'shape')}`;
          if (B.open[`bd:${s.trade}`]) this.shapeRows(B, s.trade);
        }
      }
    }
    // grid lines
    const grids = listElements(b, { kind: 'grid', limit: 1e4 }).items;
    if (grids.length) {
      B.open.bdGrids ??= false;
      B.row({ depth: 1, key: 'bdGrids', label: 'Grids', icon: 'bd-grid', badge: String(grids.length), vis: this.shown.grid, onVis: (v) => this.setShow('grid', v) });
      if (B.open.bdGrids) for (const g of grids.slice(0, ROW_CAP)) {
        const r = B.row({ depth: 2, label: b.elements[g.id]?.label ?? g.name ?? 'Grid line', icon: 'bd-grid', onClick: (e) => this.rowPick(g.id, e, grids), onMenu: (e) => this.rowMenu(e, g.id, false, true) });
        r.dataset.bdId = g.id;
      }
    }
    this.markPicked(B);
  }

  elementRows(B, list, depth, icon) {
    const b = this.building;
    list.items.slice(0, ROW_CAP).forEach((it) => {
      const room = it.kind === 'room' ? b.elements[it.id] : null;
      // a wall reads "type · mark" (seven walls share a type), a door or floor "mark type", a room "number name"
      const ty = (it.type || '').split(':').pop(), mk = it.mark && it.mark !== it.name ? it.mark : '';
      const label = room ? `${room.number ? `${room.number} ` : ''}${room.name || ''}`.trim() || 'Room'
        : it.kind === 'wall' ? [ty, mk].filter(Boolean).join(' · ') || (it.name || '').split(':').pop() || 'Element'
          : (mk ? `${mk}${ty ? ` ${ty}` : ''}` : ty || (it.name || '').split(':').pop() || 'Element');
      const r = B.row({
        depth, label, icon,
        onClick: (e) => this.rowPick(it.id, e, list.items), onDbl: () => this.pick(it.id, { fly: true }),
        onMenu: (e) => this.rowMenu(e, it.id),
      });
      r.dataset.bdId = it.id;
      r.title = `${[it.type, it.mark].filter(Boolean).join(' · ') || label}${it.levelName ? ` · ${it.levelName}` : ''}`;
    });
    if (list.total > ROW_CAP) B.row({ depth, label: `${(list.total - ROW_CAP).toLocaleString('en-US')} more - Export Element List… lists them all`, icon });
  }
  shapeRows(B, trade) {
    const b = this.building;
    const gone = this.data?.shapeEdits || {};
    const items = listElements(b, { real: false, limit: 1e6 }).items.filter((it) => (b.info[it.id].trade || `shape:${it.ifc}`) === trade && !gone[it.id]?.hide).slice(0, ROW_CAP);
    for (const it of items) {
      const r = B.row({ depth: 3, label: (it.name || it.type || it.ifc || 'Shape').split(':').pop(), icon: 'bd-shapes', onClick: (e) => this.rowPick(it.id, e, items), onDbl: () => this.pick(it.id, { fly: true }), onMenu: (e) => this.rowMenu(e, it.id, true) });
      r.dataset.bdId = it.id;
    }
  }
  markPicked(B) {
    if (!this.picks.size) return;
    for (const r of B.el.querySelectorAll('.tree-row')) if (this.picks.has(r.dataset.bdId)) r.classList.add('selected');
  }
  /** A browser row clicked: it is picked; Ctrl adds it (or takes it off); Shift picks the range from the last one picked. */
  rowPick(id, e, list) {
    if (e?.shiftKey && this.picked) {
      const ids = list.map((x) => x.id), a = ids.indexOf(this.picked), z = ids.indexOf(id);
      if (a >= 0 && z >= 0) { this.setPicks([...this.picks, ...ids.slice(Math.min(a, z), Math.max(a, z) + 1)]); return; }
    }
    this.pick(id, { add: !!(e?.ctrlKey || e?.metaKey) });
  }
  /** An element row's menu: a right-click on a row that is not picked picks it first; the edit commands then work on what is picked. */
  rowMenu(e, id, shape = false, grid = false) {
    if (!this.picks.has(id)) this.pick(id);
    const run = (cmd) => () => this.app.runCommand(cmd);
    showMenu([
      { label: 'Properties', icon: 'bd-props', action: () => this.showProps() },
      ...(grid ? [] : [{ label: 'Fit', icon: 'fit', action: () => this.fitElement(id) }]),
      ...(grid ? [{ sep: true }, { label: 'Delete', icon: 'delete', action: run('building.delete') }] : [
        { sep: true },
        { label: 'Move', icon: 'move-translate', action: run('building.move') },
        ...(shape ? [] : [{ label: 'Copy', icon: 'copy', action: run('building.copy') }]),
        { label: 'Delete', icon: 'delete', action: run('building.delete') }]),
    ], { x: e.clientX, y: e.clientY });
  }
  /** Delete All n… of a folder: asked first, one undo step. */
  async deleteAll(label, ids) {
    if (!ids.length) return;
    const r = await ask('DELETE', `Delete all ${ids.length.toLocaleString('en-US')} in ${label}? (Undo brings them back.)`, [{ key: 'ok', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }]);
    if (r !== 'ok') return;
    edit.deleteIds(this, ids);
  }
}
