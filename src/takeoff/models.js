// TAKEOFF's other trades' models (0.94.0, the shop drawing plan's update 5, part 3b): IFC models - architecture,
// structure, piping, fire protection, electrical, another drawing of the duct - loaded in see-through, placed by the
// design's Export IFC placement (the takeoff's plan turned and moved into the project: one placement, both ways),
// listed in the browser's Models folder (an eye a model and a trade) and checked against the duct (clash.js: CHECKS'
// "Clear of other trades"). Read off the UI thread (ifcmeshWorker.js) and kept in memory only: the design keeps which
// models, where each was on the desktop (read again when the design opens), what is shown, the clearance and the
// clashes accepted.
//
//   doc.data.takeoff.models = [{ id, name, file, path? (the desktop), shown, hidden: [trade keys put away] }]
//   doc.data.takeoff.clash  = { clearance (inches), accepted: [clash keys] }
//   new TakeoffModels(ws)
//     loadFile() / loadBytes({ name, path, bytes })   CHECK > COORDINATE > Load Model… (the AI control: load_model)
//     sync()          the design's models in the view, after an edit, an undo, a design opened
//     forChecks()     the models shown, as clash.js clashesOf takes them; cache: what checks keep between runs
//     highlight(link) a clash's element lit (null: none); box() what is shown (the view's extent)
//     setShown(id, v), setTradeShown(id, trade, v), remove(id), reload(id), fit(id), accept(key, on)
//     (0.105.0) the design's building (BUILDING) is the first row, "Building: <name>", with its own eye and trades: its walls, doors,
//                     floors and frame in their Load Model form (building/takeoffLink.js takeoffForm), a wall's FireRating on its
//                     `rated`; doc.data.takeoff.buildingView = { shown, hidden } says what is shown. entries = the building + list.
//     rows(B, depth)  the browser's Models folder; clashDialog() CLASH CHECK; placementDialog() MODEL PLACEMENT (the
//                     design's Export IFC placement: where the takeoff's plan is in the project); summary(id) the AI's words
import * as THREE from 'three';
import { h, toast, modal, showMenu } from '../ui/dom.js';
import { host } from '../io/host.js';
import { rvtRead } from '../io/rvt.js';
import { ifcMeshes, TRADES, revitDucts as rvtDucts } from './ifcmesh.js';
import { revitLine as rvtLine } from '../jdtakeoff/engine/ifcTakeoff.js';
import { prepareModel, unpackModel, modelMatrix, elementGeometry } from './clash.js';
import { ifcSettings, keepSettings } from './ifcui.js';
import { COLORS } from '../view/viewport.js';
import { handWall } from './ratedwalls.js';
import { takeoffForm } from '../building/takeoffLink.js';
import { buildingSource } from '../building/liveHost.js';

/** The trades' colours, see-through over the duct (fire protection red, piping green-blue, electrical amber ...). */
export const TRADE_COLORS = { structure: 0x9c8b77, architecture: 0xcfc9bd, piping: 0x3aa58f, fire: 0xd8605a, electrical: 0xe2a53e, mechanical: 0x7193bb, other: 0xa79fc0 };
export const TRADE_LABEL = Object.fromEntries(TRADES);
const OPACITY = 0.3;
/** What a model starts with put away: another drawing of the duct (the engineer's model) is the duct itself. */
const HIDDEN_AT_FIRST = ['mechanical'];
export const MODEL_FILTERS = [{ name: 'Building model (*.ifc, *.rvt)', extensions: ['ifc', 'rvt'] }, { name: 'IFC model (*.ifc)', extensions: ['ifc'] }, { name: 'Revit model (*.rvt)', extensions: ['rvt'] }];
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const isAbsPath = (p) => typeof p === 'string' && /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(p);
let serial = 0;
/** The building's id among the models (the design has one building: BUILDING). */
export const BUILDING_ID = 'building';
export const BUILDING_MOVED = 'The building changed: use rooms again';
/** Elements in the trades (a building's rooms and grid lines are no solids). */
const solidCount = (P) => P.elements.filter((e) => TRADE_LABEL[e.trade]).length;

/** A model's bytes read (the worker: off the UI thread; where there is none, here) -> clash.js's prepared model. */
export function readModel(bytes, { root = null, params = null } = {}) {
  if (typeof Worker === 'undefined' || typeof document === 'undefined') return Promise.resolve(prepareModel(ifcMeshes(new TextDecoder('utf-8').decode(bytes), { params })));
  const own = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
  return new Promise((resolve, reject) => {
    let w;
    try { w = new Worker(new URL('ifcmesh-worker.js', root || document.baseURI), { type: 'module' }); } catch (e) { reject(e); return; }
    const done = () => { clearTimeout(timer); w.terminate(); };
    const timer = setTimeout(() => { done(); reject(new Error('reading it took more than 10 minutes')); }, 10 * 60 * 1000);
    w.onmessage = (e) => { done(); if (e.data?.ok) resolve(unpackModel(e.data.data)); else reject(new Error(e.data?.error || 'it could not be read')); };
    w.onerror = (e) => { done(); reject(new Error(e.message || 'the model reader stopped')); };
    w.postMessage({ bytes: own, params }, [own.buffer]);
  });
}

/** An error whose message a toast has already shown (Load Model's command shows no second one). */
const shownErr = (e, shown) => { if (shown && e && typeof e === 'object') e.shown = true; return e; };

export { rvtDucts };

/** How many elements a trade has, in the trades' order: [[key, n]]. */
export function tradeCounts(P) {
  const n = new Map();
  for (const e of P.elements) n.set(e.trade, (n.get(e.trade) || 0) + 1);
  return TRADES.map(([k]) => [k, n.get(k) || 0]).filter(([, c]) => c);
}

export class TakeoffModels {
  constructor(ws) {
    this.ws = ws;
    this.loaded = new Map();   // id -> { prepared, group, meshes: Map(trade -> mesh), error, reading, serial }
    this.parked = new Map();   // models taken out a moment ago (an undo brings them back without reading them again)
    this.root = new THREE.Group();
    this.root.name = 'takeoff-models';
    ws.vp.groups.takeoff.add(this.root);
    this.mats = new Map();
    this.lit = null;
    this.cache = new Map();    // the clashes of a box against a model, by what they depend on (clash.js)
  }

  get list() { return this.ws.data?.models || []; }
  /** (0.105.0) The design's building as one more model, or null (no takeoff open, no building, or still being drawn). */
  buildingEntry() {
    const b = buildingSource(this.ws.app);
    if (!this.ws.data || !b) return null;
    const v = this.ws.data.buildingView || {};
    return { id: BUILDING_ID, name: `Building: ${b.building.name || 'Building'}`, file: this.ws.app.buildingWs?.data?.file || '', building: true, shown: v.shown !== false, hidden: Array.isArray(v.hidden) ? v.hidden.filter((k) => typeof k === 'string') : [] };
  }
  /** The building first, then the models loaded in. */
  get entries() { const b = this.buildingEntry(); return b ? [b, ...this.list] : this.list; }
  entry(id) { return this.entries.find((m) => m.id === id) || null; }
  /** A model by its id or its name (the building: "building" or its name). */
  find(idOrName) {
    const s = String(idOrName ?? '').trim().toLowerCase();
    return this.entries.find((m) => m.id === idOrName) || this.entries.find((m) => m.name.toLowerCase() === s) || null;
  }
  /** The building's model made, kept or let go of as BUILDING shows it (BUILDING calls this when its building changes). */
  syncBuilding() {
    // (0.106.0) the live building - opened and drawn together - else what BUILDING opened; `prepared` is made when first read
    const src = buildingSource(this.ws.app);
    const cur = src?.key;
    const have = this.loaded.get(BUILDING_ID);
    if (!cur || !this.ws.data) { if (have) this.dropBuilding(); return false; }
    if (have && have.source === cur) return false;
    if (have) this.dropBuilding();
    this.loaded.set(BUILDING_ID, { prepared: takeoffForm(src.prepared), group: null, meshes: new Map(), error: null, reading: null, serial: ++serial, source: cur, building: true });
    return true;
  }
  dropBuilding() {
    const L = this.loaded.get(BUILDING_ID);
    this.loaded.delete(BUILDING_ID);
    if (this.lit?.model === BUILDING_ID) this.highlight(null);
    if (L?.group) this.root.remove(L.group);   // (the geometry is BUILDING's: it frees it)
  }
  /** BUILDING's building came, went or was read again: the view, the checks, the browser. */
  buildingChanged() {
    if (!this.ws.data) return;
    this.syncBuilding();
    this.afterChange();
    this.noteBuildingMoved();
  }
  /**
   * (0.106.0) The takeoff's rooms came from the building (Use Rooms in Takeoff) and the building's log has moved on since: true.
   * Nothing is rewritten: the person (or the AI) uses the rooms again. The first sight of a log with no baseline (a design just
   * opened) is taken as the baseline, as the takeoff's rooms were last taken from that log.
   */
  buildingStale() {
    const host = this.ws.app.buildingLive, job = this.ws.job;
    if (!host || !job || !(job.rooms || []).some((r) => r.fromBuilding)) return false;
    const key = host.logKey();
    if (this.ws.buildingBase == null) { this.ws.buildingBase = key; return false; }
    return key !== this.ws.buildingBase;
  }
  /** The hint, once for each change of the log: "The building changed: use rooms again". */
  noteBuildingMoved() {
    if (!this.buildingStale()) { this.toldKey = null; return false; }
    const key = this.ws.app.buildingLive.logKey();
    if (this.toldKey === key) return true;
    this.toldKey = key;
    toast(BUILDING_MOVED, 'info', 6000);
    return true;
  }
  get clashSettings() {
    const c = this.ws.data?.clash || {};
    return { clearance: Number.isFinite(c.clearance) && c.clearance >= 0 ? c.clearance : 0, accepted: Array.isArray(c.accepted) ? c.accepted.filter((k) => typeof k === 'string') : [] };
  }
  /** The design's Export IFC placement (the models land on the takeoff by it undone). */
  placement() { const s = ifcSettings(this.ws); return { offset: s.offset, turn: s.turn, elevation: s.elevation }; }
  /** Any model's trade shown (Clear of other trades runs). */
  anyShown() { return this.forChecks().some((m) => m.trades.size); }
  /** Any model shown with walls in it (the rated wall check runs). */
  anyWalls() { return this.forChecks().some((m) => (m.prepared.elements || []).some((e) => /^IFCWALL/.test(e.ifc))); }
  /** A model still being read. */
  reading() { return this.list.filter((m) => this.loaded.get(m.id)?.reading); }

  mat(trade) {
    let m = this.mats.get(trade);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: TRADE_COLORS[trade] ?? TRADE_COLORS.other, metalness: 0, roughness: 0.85, transparent: true, opacity: OPACITY, depthWrite: false, side: THREE.DoubleSide, flatShading: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      this.mats.set(trade, m);
    }
    return m;
  }

  // ───────────────────────────── the design's models in the view ─────────────────────────────

  /** The design's models on screen as it says: read (the desktop: where they were), placed, shown or put away. */
  sync() {
    this.syncBuilding();
    const ids = new Set(this.entries.map((m) => m.id));
    for (const id of [...this.loaded.keys()]) if (!ids.has(id)) this.park(id);
    const mat = new THREE.Matrix4();
    for (const m of this.entries) {
      let L = this.loaded.get(m.id);
      if (!L) {
        L = this.parked.get(m.id) || { prepared: null, group: null, meshes: new Map(), error: null, reading: null, serial: ++serial };
        this.parked.delete(m.id);
        this.loaded.set(m.id, L);
        if (L.group) this.root.add(L.group);
        else if (!L.prepared) {
          if (m.path && host.isDesktop) this.readPath(m);
          else L.error = host.isDesktop ? 'not read' : 'not open in this browser';
        }
      }
      if (L.prepared && !L.group) this.build(m.id);
      if (L.group) {
        mat.fromArray(modelMatrix(L.prepared.origin, this.placement()));
        L.group.matrix.copy(mat);
        L.group.matrixWorldNeedsUpdate = true;
        L.group.visible = m.shown !== false;
        const hidden = new Set(m.hidden || []);
        for (const mesh of L.meshes.values()) mesh.visible = !hidden.has(mesh.userData.trade);
      }
    }
    if (this.lit && !this.loaded.get(this.lit.model)?.group) this.highlight(null);
    this.syncWalls();
    this.ws.updateBox?.();
    this.ws.vp.requestRender();
  }

  /** (0.104.0) The walls marked by hand, in the view: a see-through box in the rated-wall red with its outline (the way a
   *  model's walls are see-through boxes, in the check's own colour so a marked wall reads as the thing the check is about);
   *  its eye in the browser's Rated Walls folder puts it away. */
  syncWalls() {
    if (!this.wallRoot) {
      this.wallRoot = new THREE.Group();
      this.wallRoot.name = 'takeoff-rated-walls';
      this.ws.vp.groups.takeoff.add(this.wallRoot);
    }
    for (const c of [...this.wallRoot.children]) { this.wallRoot.remove(c); c.traverse?.((o) => { o.geometry?.dispose?.(); }); }
    const job = this.ws.job;
    for (const w of job?.ratedWalls || []) {
      if (w.shown === false) continue;
      const tri = handWall(w, job.heights || {}, this.ws.std || {});
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(tri.positions, 3));
      geo.setIndex(new THREE.BufferAttribute(tri.indices, 1));
      geo.computeVertexNormals();
      const body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xe0554d, metalness: 0, roughness: 0.8, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }));
      body.name = `takeoff-rated-wall-${w.id}`;
      body.userData.noPick = true;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0xff7a70 }));
      edges.userData.noPick = true;
      this.wallRoot.add(body, edges);
    }
  }

  build(id) {
    const L = this.loaded.get(id);
    const g = new THREE.Group();
    g.name = `takeoff-model-${id}`;
    g.matrixAutoUpdate = false;
    L.meshes = new Map();
    // (a building has several parts in one trade: walls, doors, floors are all architecture)
    L.prepared.trades.forEach((part, i) => {
      const mesh = new THREE.Mesh(part.geometry, this.mat(part.trade));
      mesh.name = `takeoff-model-${id}-${part.trade}`;
      mesh.userData.noPick = true;
      mesh.userData.trade = part.trade;
      mesh.renderOrder = 2;
      g.add(mesh);
      L.meshes.set(`${part.trade}:${i}`, mesh);
    });
    L.group = g;
    this.root.add(g);
  }

  /** A model taken out of the view (kept a while: an undo brings it back as it was). */
  park(id) {
    const L = this.loaded.get(id);
    this.loaded.delete(id);
    if (!L) return;
    if (this.lit?.model === id) this.highlight(null);
    if (L.group) this.root.remove(L.group);
    if (L.building) return;
    if (L.prepared) {
      this.parked.set(id, L);
      // (two at most: the memory a big model takes is given back)
      while (this.parked.size > 2) {
        const [old, P] = this.parked.entries().next().value;
        this.parked.delete(old);
        for (const t of P.prepared.trades) t.geometry.dispose();
      }
    }
  }

  /** A model read again from where it was on the desktop (the design opened, Reload). */
  readPath(m) {
    const L = this.loaded.get(m.id);
    L.error = null;
    L.reading = (async () => {
      try {
        const f = await host.readModelFile(m.path);
        L.prepared = await this.read(f);
        L.serial = ++serial;
      } catch (e) {
        L.error = /ENOENT|no such file|cannot find/i.test(e.message || '') ? `not found: ${m.path}` : `could not be read: ${e.message}`;
      }
      L.reading = null;
      if (this.loaded.get(m.id) !== L) return;
      this.afterChange();
    })();
    return L.reading;
  }

  async read(f) {
    let bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes || []);
    let params = null, note = null;
    if (/\.rvt$/i.test(f.name || f.path || '')) { const r = await rvtRead(bytes); bytes = new TextEncoder().encode(r.ifc); params = r.params; note = r.note || null; }
    const P = await readModel(bytes, { params });
    // (0.101.1) why the model's own sizes were not read, when they were not: said with what came in, as Open Takeoff says it
    if (note && P && typeof P === 'object') P.paramsNote = note;
    return P;
  }

  /** After a model came in, went or changed: the view, the checks, the browser. */
  afterChange() {
    this.sync();
    this.ws.runChecksNow?.();
    if (this.ws.active) this.ws.app.browser.render();
  }

  /** The models shown, as clash.js clashesOf takes them (each with the trades shown). */
  forChecks() {
    const out = [];
    for (const m of this.entries) {
      const L = this.loaded.get(m.id);
      if (!L?.prepared || m.shown === false) continue;
      const hidden = new Set(m.hidden || []);
      out.push({ id: m.id, name: m.name, serial: L.serial, prepared: L.prepared, matrix: modelMatrix(L.prepared.origin, this.placement()), trades: new Set(L.prepared.trades.map((t) => t.trade).filter((t) => !hidden.has(t))) });
    }
    return out;
  }

  /** What the checks depend on of the models (what is shown, where, the clearance, the clashes accepted): a change
   *  runs the checks again (an undo, a design opened). */
  checkSig() {
    return JSON.stringify([this.forChecks().map((m) => [m.id, m.serial, m.matrix.map((v) => Math.round(v * 1e6)), [...m.trades].sort()]), this.clashSettings]);
  }

  /** What is shown, in the takeoff's inches (the view's extent: fitting, the clip range). */
  box() {
    const b = new THREE.Box3();
    for (const m of this.entries) {
      const L = this.loaded.get(m.id);
      if (!L?.group || m.shown === false) continue;
      L.group.updateMatrixWorld(true);
      for (const mesh of L.meshes.values()) if (mesh.visible && mesh.geometry.boundingBox) b.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
    }
    return b.isEmpty() ? null : b;
  }

  /** A clash's element lit over everything (its model's frame), or none. */
  highlight(link) {
    if (this.lit) { this.lit.mesh.parent?.remove(this.lit.mesh); this.lit.mesh.geometry.dispose(); this.lit = null; }
    const L = link ? this.loaded.get(link.model) : null;
    if (L?.group && L.prepared.elements[link.element]) {
      this.litMat ||= new THREE.MeshBasicMaterial({ color: COLORS.problem, transparent: true, opacity: 0.7, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(elementGeometry(L.prepared, link.element), this.litMat);
      mesh.renderOrder = 5;
      mesh.userData.noPick = true;
      L.group.add(mesh);
      this.lit = { model: link.model, element: link.element, mesh };
    }
    this.ws.vp.requestRender();
  }

  // ───────────────────────────── loading, showing, removing ─────────────────────────────

  /** CHECK > COORDINATE > Load Model…: an IFC (or Revit) model of another trade, read and put in the takeoff. */
  async loadFile({ replace = null } = {}) {
    const ws = this.ws;
    if (!ws.data) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
    let f;
    try { f = await host.importFile({ filters: [...MODEL_FILTERS, { name: 'All files', extensions: ['*'] }], binary: true }); } catch (e) { toast(`Load Model failed: ${e.message}`, 'error'); return null; }
    if (!f) return null;
    // (a file it could not read, or with nothing to show: its message says so - the command ends there, no error logged;
    // anything else that goes wrong is shown here)
    try { return await this.loadBytes(f, { replace }); } catch (e) { if (!e?.shown) toast(`Load Model failed: ${e?.message || e}`, 'error'); return null; }
  }

  /** A model's file ({ name, path, bytes }) read and put in the takeoff (or in place of `replace`'s). -> what came in */
  async loadBytes(f, { replace = null, quiet = false } = {}) {
    const ws = this.ws;
    const file = String(f.name || f.path || 'Model').split(/[\\/]/).pop();
    if (!/\.(ifc|rvt)$/i.test(file)) { if (!quiet) toast('Load Model reads IFC (.ifc) or Revit (.rvt) models', 'error'); throw shownErr(new Error('Load Model reads IFC (.ifc) or Revit (.rvt) models'), !quiet); }
    const busy = quiet ? null : toast(`Reading ${file}…`, 'info', 10 * 60 * 1000);
    let P;
    try {
      P = await this.read(f);
    } catch (e) {
      busy?.remove();
      if (!quiet) toast(`${file} could not be read: ${e.message}`, 'error', 6000);
      throw shownErr(e, !quiet);
    } finally { busy?.remove(); }
    if (!P.elements.length) {
      const msg = `${file}: nothing in it has a shape to show`;
      if (!quiet) toast(msg, 'error', 6000);
      throw shownErr(new Error(msg), !quiet);
    }
    // (the same file again - the web version's way back to a model the design keeps - reads it again in its place)
    const was = replace ? this.entry(replace) : this.list.find((m) => m.file === file) || null;
    const id = was?.id || `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const name = was?.name || file.replace(/\.(ifc|rvt)$/i, '');
    const path = isAbsPath(f.path) && host.isDesktop ? f.path : null;
    const present = new Set(P.trades.map((t) => t.trade));
    const L = { prepared: P, group: null, meshes: new Map(), error: null, reading: null, serial: ++serial };
    if (this.loaded.has(id)) this.park(id);
    this.parked.delete(id);
    this.loaded.set(id, L);
    ws.edit(was ? 'Reload Model' : 'Load Model', (t) => {
      const m = { id, name, file, ...(path ? { path } : {}), shown: was ? was.shown !== false : true, hidden: was ? (was.hidden || []).slice() : HIDDEN_AT_FIRST.filter((k) => present.has(k)) };
      const list = (t.models || []).slice();
      const i = list.findIndex((x) => x.id === id);
      if (i >= 0) list[i] = m; else list.push(m);
      t.models = list;
    });
    this.afterChange();
    const counts = tradeCounts(P);
    const rough = P.elements.filter((e) => e.approx.length).length;
    const rv = rvtDucts(P);
    if (!quiet) {
      const hid = this.entry(id).hidden.filter((k) => present.has(k)).map((k) => TRADE_LABEL[k]);
      toast(`${name}: ${plural(P.elements.length, 'element')} (${counts.map(([k, n]) => `${TRADE_LABEL[k]} ${n.toLocaleString('en-US')}`).join(', ')})${hid.length ? `; ${hid.join(', ')} put away (its eye in the browser shows it)` : ''}${rough ? `; ${plural(rough, 'element')} drawn simpler than ${rough === 1 ? 'it is' : 'they are'}` : ''}${rv ? `; ${rvtLine(rv)}` : ''}${P.paramsNote ? `; ${P.paramsNote.replace(/\.$/, '')}` : ''}`, 'ok', 8000);
    }
    return this.summary(id);
  }

  /** A model in words (the AI's answers): what it holds, what is shown. */
  summary(id) {
    const m = this.entry(id);
    if (!m) return null;
    const L = this.loaded.get(id);
    const P = L?.prepared;
    const hidden = new Set(m.hidden || []);
    const rv = P ? rvtDucts(P) : null;
    return {
      id: m.id, name: m.name, file: m.file, ...(m.path ? { path: m.path } : {}), shown: m.shown !== false, ...(m.building ? { building: true } : {}),
      loaded: !!P, ...(L?.reading ? { reading: true } : {}), ...(L?.error && !P ? { error: L.error } : {}),
      ...(P ? {
        elements: solidCount(P), schema: P.schema, unit: P.unit,
        trades: Object.fromEntries(tradeCounts(P).map(([k, n]) => [k, { elements: n, shown: !hidden.has(k) }])),
        storeys: P.storeys.map((s) => ({ name: s.name, elevation_in: Math.round(s.elev * 100) / 100 })),
        simplified: P.elements.filter((e) => e.approx.length).length,
        ...(rv ? { revit_ducts: { at_revit_size: rv.real, box_only: rv.box, ...(rv.own ? { own_size: rv.own } : {}) } } : {}), // a .rvt model's ducts (the AI's answer field names stay)
        ...(P.paramsNote ? { revit_note: P.paramsNote } : {}), // why the .rvt file's own sizes could not be read
      } : {}),
    };
  }

  setShown(id, shown) {
    const m = this.entry(id);
    if (!m || (m.shown !== false) === shown) return;
    if (m.building) this.ws.edit(shown ? 'Show Building' : 'Hide Building', (t) => { t.buildingView = { ...(t.buildingView || {}), shown }; });
    else this.ws.edit(shown ? 'Show Model' : 'Hide Model', (t) => { t.models = t.models.map((x) => (x.id === id ? { ...x, shown } : x)); });
    this.afterChange();
  }

  setTradeShown(id, trade, shown) {
    const m = this.entry(id);
    if (!m || !(m.hidden || []).includes(trade) === shown) return;
    const next = (x) => (shown ? (x.hidden || []).filter((k) => k !== trade) : [...new Set([...(x.hidden || []), trade])]);
    this.ws.edit(`${shown ? 'Show' : 'Hide'} ${TRADE_LABEL[trade] || trade}`, (t) => {
      if (m.building) t.buildingView = { ...(t.buildingView || {}), hidden: next(m) };
      else t.models = t.models.map((x) => (x.id === id ? { ...x, hidden: next(x) } : x));
    });
    this.afterChange();
  }

  remove(id) {
    const m = this.entry(id);
    if (!m || m.building) return;
    this.ws.edit('Remove Model', (t) => { t.models = (t.models || []).filter((x) => x.id !== id); });
    this.afterChange();
    toast(`${m.name} taken out of the takeoff`, 'info');
  }

  /** Read a model again: from where it was (the desktop), else the file asked for. */
  async reload(id) {
    const m = this.entry(id);
    if (!m || m.building) return null;
    if (m.path && host.isDesktop) {
      const L = this.loaded.get(id) || { prepared: null, group: null, meshes: new Map(), error: null, reading: null, serial: ++serial };
      if (L.group) this.root.remove(L.group);
      Object.assign(L, { prepared: null, group: null, meshes: new Map() });
      this.loaded.set(id, L);
      if (this.ws.active) this.ws.app.browser.render();
      await this.readPath(m);
      if (L.error) toast(`${m.name} ${L.error} — Reload… again to find it`, 'error', 6000);
      else toast(`${m.name} read again`, 'ok');
      if (L.error) { m.path = null; return this.loadFile({ replace: id }); }
      return this.summary(id);
    }
    return this.loadFile({ replace: id });
  }

  fit(id) {
    const L = this.loaded.get(id);
    if (!L?.group) return;
    L.group.updateMatrixWorld(true);
    const b = new THREE.Box3();
    for (const mesh of L.meshes.values()) if (mesh.visible && mesh.geometry.boundingBox) b.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
    if (b.isEmpty()) return;
    const s = b.getBoundingSphere(new THREE.Sphere());
    this.ws.vp.nav.fitSphere(s.center, Math.max(60, s.radius * 1.1));
    this.ws.vp.requestRender();
  }

  /** A clash accepted (it is fine as it is: a note from now on) or checked again. */
  accept(key, on = true) {
    const c = this.clashSettings;
    const has = c.accepted.includes(key);
    if (has === on) return false;
    this.ws.edit(on ? 'Accept Clash' : 'Clash Not Accepted', (t) => { t.clash = { ...c, accepted: on ? [...c.accepted, key] : c.accepted.filter((k) => k !== key) }; });
    this.ws.runChecksNow();
    if (this.ws.pickedProblem?.startsWith?.('trades:')) this.ws.pickedProblem = `trades:${key}`;
    this.ws.renderPanel?.();
    if (this.ws.active) this.ws.app.browser.render();
    return true;
  }

  /** The clearance kept round the duct (inches; one undo step). */
  setClearance(inches) {
    const c = this.clashSettings;
    if (Math.abs(c.clearance - inches) < 1e-9) return false;
    this.ws.edit('Clash Clearance', (t) => { t.clash = { ...c, clearance: inches }; });
    return true;
  }

  // ───────────────────────────── the browser and the windows ─────────────────────────────

  /** The browser's Models folder: a row a model (its eye, its right-click), its trades under it. */
  rows(B, depth = 1) {
    const list = this.entries;
    B.open.tkModels ??= true;
    const folderMenu = (e) => showMenu([
      { label: 'Load Model…', icon: 'tk-model', action: () => this.ws.app.runCommand('takeoff.loadModel') },
      { label: 'Model Placement…', icon: 'tk-align', action: () => this.ws.app.runCommand('takeoff.modelPlacement') },
      { label: 'Clash Check…', icon: 'interference', action: () => this.ws.app.runCommand('takeoff.clashCheck'), disabled: !list.length },
    ], { x: e.clientX, y: e.clientY });
    B.row({ depth, key: 'tkModels', label: 'Models', icon: 'folder', badge: list.length ? String(list.length) : undefined, onMenu: folderMenu });
    if (!B.open.tkModels) return;
    if (!list.length) { B.row({ depth: depth + 1, label: 'No other trades\' models', icon: 'tk-model', onMenu: folderMenu }); return; }
    for (const m of list) {
      const L = this.loaded.get(m.id);
      const P = L?.prepared;
      const key = `tkModel:${m.id}`;
      B.open[key] ??= false;
      const badge = L?.reading ? 'reading…' : P ? solidCount(P).toLocaleString('en-US') : 'not open';
      const r = B.row({
        depth: depth + 1, key, label: m.name, icon: m.building ? 'bd-building' : 'tk-model', badge, status: !P && !L?.reading ? 'warn' : undefined,
        vis: m.shown !== false, onVis: (v) => this.setShown(m.id, v), onDbl: () => this.fit(m.id),
        onMenu: (e) => showMenu([
          { label: m.shown !== false ? 'Hide' : 'Show', icon: m.shown !== false ? 'eye-off' : 'eye', action: () => this.setShown(m.id, m.shown === false) },
          { label: 'Fit', icon: 'fit', action: () => this.fit(m.id), disabled: !P },
          m.building ? { label: 'Open in BUILDING', icon: 'bd-building', action: () => this.ws.app.setWorkspace('building') } : { label: 'Reload…', icon: 'update', action: () => this.reload(m.id) },
          { sep: true },
          { label: 'Model Placement…', icon: 'tk-align', action: () => this.ws.app.runCommand('takeoff.modelPlacement') },
          { label: 'Clash Check…', icon: 'interference', action: () => this.ws.app.runCommand('takeoff.clashCheck'), disabled: !P },
          ...(m.building ? [] : [{ sep: true }, { label: 'Remove Model', icon: 'delete', action: () => this.remove(m.id) }]),
        ], { x: e.clientX, y: e.clientY }),
      });
      r.title = [m.file, m.path, L?.error && !P ? L.error : null, P ? `${P.schema} · ${P.unit}` : null, m.building ? `The design\'s building (BUILDING)${P ? `: ${solidCount(P).toLocaleString('en-US')} ${solidCount(P) === 1 ? 'solid' : 'solids'} (walls, doors, floors and the rest that have a body; rooms and grid lines are not solids, so BUILDING\'s Counts says more)` : ''}` : null].filter(Boolean).join(' · ');
      if (!B.open[key] || !P) continue;
      const hidden = new Set(m.hidden || []);
      for (const [trade, n] of tradeCounts(P)) {
        B.row({
          depth: depth + 2, label: TRADE_LABEL[trade], icon: 'tk-trade', badge: n.toLocaleString('en-US'),
          vis: !hidden.has(trade), onVis: (v) => this.setTradeShown(m.id, trade, v),
          onMenu: (e) => showMenu([{ label: hidden.has(trade) ? 'Show' : 'Hide', icon: hidden.has(trade) ? 'eye' : 'eye-off', action: () => this.setTradeShown(m.id, trade, hidden.has(trade)) }], { x: e.clientX, y: e.clientY }),
        });
      }
    }
  }

  /** CHECK > COORDINATE > Model Placement…: where the takeoff's plan is in the project - the design's Export IFC
   *  placement (one undo step): the models land on the takeoff by it, the duct exported lands on them by it. */
  placementDialog() {
    const ws = this.ws;
    if (!ws.data) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
    const s0 = ifcSettings(ws);
    const L = ws.fmt.long;
    const field = (v) => h('input', { class: 'inp', value: v, spellcheck: 'false' });
    const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
    const fElev = field(L(s0.elevation)), fX = field(L(s0.offset[0])), fY = field(L(s0.offset[1])), fZ = field(L(s0.offset[2]));
    const fTurn = field(`${Math.round(s0.turn * 1000) / 1000}°`);
    // (a box left as it opened keeps the exact value it shows rounded)
    const lengths = [[fElev, 'elevation', s0.elevation], [fX, 0, s0.offset[0]], [fY, 1, s0.offset[1]], [fZ, 2, s0.offset[2]]].map(([f, k, v]) => [f, k, v, f.value]);
    const turnShown = fTurn.value;
    const dlg = modal({
      title: 'MODEL PLACEMENT', width: 440,
      body: h('div', { class: 'tk-dlg' },
        row('Elevation', fElev, 'The level\'s floor above the project\'s zero: the takeoff\'s heights are over its floor'),
        row('Move X', fX, 'How far the takeoff\'s plan moves along the project\'s X (east), after it turns'),
        row('Move Y', fY, 'How far the takeoff\'s plan moves along the project\'s Y (north), after it turns'),
        row('Move Z', fZ, 'How far the duct moves up (down below zero), over the level\'s elevation'),
        row('Turn', fTurn, 'How far the takeoff\'s plan turns about its 0,0 before it moves, in degrees counter-clockwise seen from above'),
        h('div', { class: 'sl-hint' }, 'Where the takeoff\'s plan is in the project. The other trades\' models land on the takeoff by it, and Export IFC places the duct by it, so the duct exported lands on them. A takeoff opened from an IFC model starts on its level, at that level\'s height.')),
      buttons: [
        { label: 'OK', primary: true, action: () => {
          const s = { ...s0, offset: s0.offset.slice() };
          for (const [f, k, was, shown] of lengths) {
            try { const v = f.value === shown ? was : ws.mod.len(f.value); if (k === 'elevation') s.elevation = v; else s.offset[k] = v; f.classList.remove('bad'); } catch (e) { f.classList.add('bad'); toast(e.message, 'error'); return false; }
          }
          try { s.turn = fTurn.value === turnShown ? s0.turn : ws.mod.ang(fTurn.value); fTurn.classList.remove('bad'); } catch (e) { fTurn.classList.add('bad'); toast(e.message, 'error'); return false; }
          if (keepSettings(ws, s, 'Model Placement')) { this.afterChange(); toast('The models moved with the placement', 'ok'); }
          return true;
        } },
        { label: 'Cancel' },
      ],
    });
    for (const f of [fElev, fX, fY, fZ, fTurn]) f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dlg?.el?.querySelector('.modal-foot .btn.primary')?.click(); } });
    setTimeout(() => { fElev.focus(); fElev.select(); });
    return dlg;
  }

  /** CHECK > COORDINATE > Clash Check…: the clearance, then the check (its findings in CHECKS). */
  clashDialog() {
    const ws = this.ws;
    if (!ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
    if (!this.entries.length) { toast('Load another trade\'s model first (CHECK > COORDINATE > Load Model…)', 'info'); return null; }
    if (!ws.shown) { toast('Nothing built yet: build the takeoff first (BUILD > Build All)', 'info'); return null; }
    const c = this.clashSettings;
    const L = ws.fmt.short;
    const fClear = h('input', { class: 'inp', value: L(c.clearance), spellcheck: 'false' });
    const order = TRADES.map(([k]) => k);
    const shownText = this.forChecks().map((m) => `${m.name}: ${order.filter((k) => m.trades.has(k)).map((k) => TRADE_LABEL[k]).join(', ') || 'no trade shown'}`);
    const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
    const clearShown = fClear.value;
    const dlg = modal({
      title: 'CLASH CHECK', width: 440,
      body: h('div', { class: 'tk-dlg' },
        row('Clearance', fClear, 'Room kept clear round the duct: what comes closer is listed to check (0: only what the duct hits)'),
        h('div', { class: 'sl-hint' }, shownText.length ? `Checked against what is shown: ${shownText.join('; ')}. The eyes in the browser's Models folder show and hide each model and trade.` : 'No model is shown: show one in the browser\'s Models folder (its eye).'),
        h('div', { class: 'sl-hint' }, 'What the duct hits is a problem in CHECKS; what only comes within the clearance is one to check. Pick one to go there: the element it hits is lit. A clash that is fine as it is can be accepted.')),
      buttons: [
        { label: 'Check', primary: true, action: () => {
          let v;
          try { v = fClear.value === clearShown ? c.clearance : ws.mod.len(fClear.value); if (!(v >= 0)) throw new Error('The clearance is 0 or more'); fClear.classList.remove('bad'); } catch (e) { fClear.classList.add('bad'); toast(e.message, 'error'); return false; }
          this.setClearance(v);
          setTimeout(() => this.runClashCheck(), 0);
          return true;
        } },
        { label: 'Cancel' },
      ],
    });
    fClear.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dlg?.el?.querySelector('.modal-foot .btn.primary')?.click(); } });
    setTimeout(() => { fClear.focus(); fClear.select(); });
    return dlg;
  }

  /** The check run now, CHECKS shown, what it found said. -> the clash rows */
  runClashCheck({ quiet = false } = {}) {
    const ws = this.ws;
    const busy = this.reading();
    ws.runChecksNow();
    const found = ws.problems.filter((p) => p.kind === 'trades');
    const hits = found.filter((p) => p.sev === 'error').length, near = found.filter((p) => p.sev === 'warn').length, ok = found.filter((p) => p.sev === 'info').length;
    if (!quiet) {
      ws.filter = 'problems';
      ws.showPanel();
      ws.renderPanel();
      const first = found.find((p) => p.sev !== 'info');
      if (first) ws.goToProblem(first);
      const words = busy.length ? `; ${busy.map((m) => m.name).join(', ')} still being read` : '';
      if (!this.forChecks().some((m) => m.trades.size)) toast(`No model or trade is shown to check against${words}`, 'info', 5000);
      else toast(hits || near ? `${plural(hits, 'clash', 'clashes')}${near ? `, ${near} within the clearance` : ''}${ok ? ` (${ok} accepted)` : ''}${words}` : `The duct is clear of the models shown${ok ? ` (${ok} accepted)` : ''}${words}`, hits ? 'warn' : 'ok', 6000);
    }
    return found;
  }
}
