// SHOP workspace: the shop floor in the 3D view — the floor slab with its grid and the yellow walkway lines, the
// machines standing where the layout puts them, their name tags, the hover / selection tint, and the job flow's
// arrows painted on the floor. Lives in the viewport's `shop` group (shown only in SHOP).
import * as THREE from 'three';
import { COLORS } from '../view/viewport.js';
import { h } from '../ui/dom.js';
import { buildMachine, MACHINES } from './models.js';
import { footprintRect, machineParams } from './layout.js';

const SLAB = 4;                 // the slab's thickness under z = 0
const LINE = 2;                 // walkway line width
const ARROW_Z = 0.25;           // flow arrows lie just over the floor

const ft = (v) => {
  const i = Math.round(v);
  const f = Math.floor(i / 12), r = i % 12;
  return r ? (f ? `${f}' ${r}"` : `${r}"`) : `${f}'`;
};

/** The second line of a machine's name tag: what it is in shop words, with its size. */
export function machineSubtitle(type, p) {
  switch (type) {
    case 'plasma': return `${ft(p.bedY)} x ${ft(p.bedX)}`;
    case 'laser': return `${ft(p.bedY)} x ${ft(p.bedX)} + decoil line`;
    case 'shear': return `${ft(p.length)} blade`;
    case 'brake': return `${ft(p.length)} · ${Math.round(p.tons)} ton`;
    case 'tdc': return 'flanges on duct panels';
    case 'pittsburgh': return 'lock seams';
    case 'edger': return 'male edge';
    case 'beader': return 'beads';
    case 'rolls': return `rounds · ${ft(p.rollLength)} rolls`;
    case 'weldTable': return 'MIG / TIG';
    case 'spotWelder': return 'spot welds';
    case 'pinSpotter': return 'insulation pins';
    default: return '';
  }
}
/** What a machine does, in a few shop words (the shop tool's machine list; the name tag shows the size instead for some). */
export function machineDoes(type) {
  switch (type) {
    case 'plasma': return 'cuts blanks and parts from sheet with a plasma torch';
    case 'laser': return 'cuts blanks and parts from coil or sheet with a laser';
    case 'shear': return 'shears sheet into blanks';
    case 'brake': return 'bends sheet metal parts';
    case 'tdc': return 'rolls TDC flanges on duct panels';
    case 'pittsburgh': return 'rolls Pittsburgh lock seams';
    case 'edger': return 'turns the male edge that goes into a Pittsburgh lock';
    case 'beader': return 'rolls stiffening beads into duct panels';
    case 'rolls': return 'rolls sheet into round duct';
    case 'weldTable': return 'welds and assembles parts (MIG / TIG)';
    case 'spotWelder': return 'spot welds seams and laps';
    case 'pinSpotter': return 'welds insulation pins onto duct panels';
    default: return '';
  }
}
export const machineLabel = (type) => MACHINES.find((m) => m.type === type)?.label || type;
/** A machine's name inside a sentence ("No plasma table on the floor", "the TDC machine", "the Pittsburgh machine"). */
export const machineWord = (type) => machineLabel(type).replace(/^(?!TDC\b|Pittsburgh\b)(\w)/, (c) => c.toLowerCase());
/** A machine's size in a few words for the panels' Machine row: every machine has one. */
export function machineSpec(type, p) {
  const inch = (v) => `${Math.round(v * 100) / 100}"`;
  switch (type) {
    case 'plasma': case 'laser': return `${ft(p.bedY)} x ${ft(p.bedX)}`;
    case 'shear': return `${ft(p.length)} blade`;
    case 'brake': return `${ft(p.length)} · ${Math.round(p.tons)} ton`;
    case 'tdc': case 'pittsburgh': case 'edger': case 'beader': return `${p.stations} station${p.stations === 1 ? '' : 's'}`;
    case 'rolls': return `${ft(p.rollLength)} rolls`;
    case 'weldTable': return `${inch(p.topX)} x ${inch(p.topY)} top`;
    case 'spotWelder': return `${inch(p.throat)} throat`;
    case 'pinSpotter': return `${inch(p.tableX)} x ${inch(p.tableY)} table`;
    default: return '';
  }
}
/** A machine's size alone, for the browser's rows ('' for the machines whose size is not their name's half). */
export function machineSize(type, p) {
  switch (type) {
    case 'plasma': case 'laser': return `${ft(p.bedY)} x ${ft(p.bedX)}`;
    case 'shear': return ft(p.length);
    case 'brake': return `${ft(p.length)} · ${Math.round(p.tons)} ton`;
    case 'rolls': return `${ft(p.rollLength)}`;
    default: return '';
  }
}

let floorMat = null, gridMat = null, lineMat = null, arrowMat = null;
const hlMats = {};
function mats() {
  if (floorMat) return;
  floorMat = new THREE.MeshStandardMaterial({ color: COLORS.floor, metalness: 0.05, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  gridMat = new THREE.LineBasicMaterial({ color: COLORS.pathTodo, transparent: true, opacity: 0.45 });
  lineMat = new THREE.MeshStandardMaterial({ color: COLORS.safety, metalness: 0.1, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  arrowMat = new THREE.MeshBasicMaterial({ color: COLORS.pathRapid, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  for (const [k, c, o] of [['hover', COLORS.hoverFace, 0.3], ['sel', COLORS.selFace, 0.4], ['bad', COLORS.previewCut, 0.45]]) {
    hlMats[k] = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, side: THREE.DoubleSide });
  }
}

export class ShopFloor {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.root = this.vp.groups.shop;
    this.ground = new THREE.Group();
    this.ground.name = 'floor';
    this.machineRoot = new THREE.Group();
    this.machineRoot.name = 'machines';
    this.arrowRoot = new THREE.Group();
    this.arrowRoot.name = 'flowArrows';
    this.root.add(this.ground, this.machineRoot, this.arrowRoot);
    this.items = new Map();       // id -> { m (layout entry), model, params, label, hl }
    this.models = new Map();      // type -> a model kept to measure footprints (never shown)
    this.labelsOn = true;
    this.shown = false;
    this.layout = null;
    mats();
    // name tags that would cover each other: the farther one steps back, checked after a frame where the view moved
    this._declutter = true;
    this.vp.on('view', () => { this._declutter = true; });
    this.vp.on('afterRender', () => { if (this.shown && this._declutter) { this._declutter = false; this.declutter(); } });
  }

  /**
   * Name tags that would cover each other: the nearer machine's tag stays, a farther one rises just above it (up to
   * twice its own height), and steps back only when it still covers one there (shown again when the view moves).
   */
  declutter() {
    const cam = this.vp.nav.camera.position;
    const recs = [];
    for (const it of this.items.values()) {
      const rec = it.label?.rec, el = rec?.el;
      if (!el) continue;
      el.classList.remove('covered');
      if (rec.dy) { rec.dy = 0; this.vp.placeLabel(rec); }
      if (el.classList.contains('hidden') || el.style.display === 'none') continue;
      recs.push({ rec, el, d: cam.distanceTo(rec.pos) });
    }
    recs.sort((a, b) => a.d - b.d);
    const kept = [];
    const inTheWay = (b) => kept.find((k) => b.left < k.right - 2 && k.left < b.right - 2 && b.top < k.bottom - 2 && k.top < b.bottom - 2);
    for (const r of recs) {
      let b = r.el.getBoundingClientRect(), k = inTheWay(b), lift = 0;
      const most = 2 * b.height;
      while (k && lift + (b.bottom - k.top + 2) <= most) {
        lift += b.bottom - k.top + 2;
        r.rec.dy = -lift;
        this.vp.placeLabel(r.rec);
        b = r.el.getBoundingClientRect();
        k = inTheWay(b);
      }
      if (k) { r.rec.dy = 0; this.vp.placeLabel(r.rec); r.el.classList.add('covered'); }
      else kept.push(b);
    }
  }

  /** A machine type's footprint at the shop's sizes (measured once per size). */
  footprintOf(type) {
    const params = machineParams(type, this.app.prefs);
    const key = `${type}:${JSON.stringify(params)}`;
    let rec = this.models.get(key);
    if (!rec) {
      const md = buildMachine(type, params);
      rec = { footprint: { ...md.footprint }, top: md.top };
      md.dispose();
      this.models.set(key, rec);
    }
    return rec.footprint;
  }

  // ------------------------------------------------------------------ show / hide
  show(on) {
    this.shown = !!on;
    this.root.visible = this.shown;
    if (!this.shown) this.removeLabels(); else this.addLabels();
    this._declutter = true;
    this.vp.markSceneDirty();
  }

  // ------------------------------------------------------------------ the layout
  /** Show a layout: machines added, moved, rebuilt (sizes changed) or taken away to match it. */
  setLayout(layout) {
    this.layout = layout;
    this.labelsOn = layout.labels !== false;
    this.buildGround(layout);
    const keep = new Set();
    for (const m of layout.machines) {
      keep.add(m.id);
      let it = this.items.get(m.id);
      // a simulation's own tooling on the machine (the brake's die) stays while the shop's sizes do not change
      const extra = it && it.m.type === m.type ? it.extra || {} : {};
      const params = { ...machineParams(m.type, this.app.prefs), ...extra };
      if (it && (it.m.type !== m.type || JSON.stringify(it.params) !== JSON.stringify(params))) { this.dropItem(m.id); it = null; }
      if (!it) {
        const model = buildMachine(m.type, params);
        model.group.userData.shopId = m.id;
        this.machineRoot.add(model.group);
        it = { m, model, params, extra, label: null, hl: null };
        this.items.set(m.id, it);
      }
      it.m = m;
      this.place(it);
    }
    for (const id of [...this.items.keys()]) if (!keep.has(id)) this.dropItem(id);
    this.refreshLabels();
    this.updateBox();
    this._declutter = true;
  }

  /** Put a machine where its layout entry says (after a drag or a turn). */
  place(it) {
    const g = it.model.group;
    g.position.set(it.m.x, it.m.y, 0);
    g.rotation.set(0, 0, ((it.m.rot || 0) * Math.PI) / 180);
    g.updateMatrixWorld(true);
    if (it.label) it.label.set(this.labelPoint(it));
    this.vp.requestRender();
  }

  /** Rebuild one machine's model (a simulation needs other tooling, e.g. the brake's die): same place, new params. */
  rebuild(id, extra = {}) {
    const it = this.items.get(id);
    if (!it) return null;
    it.extra = { ...extra };
    const params = { ...machineParams(it.m.type, this.app.prefs), ...extra };
    if (JSON.stringify(params) === JSON.stringify(it.params)) return it.model;
    const hl = it.hl;
    this.setTint(id, null);
    this.machineRoot.remove(it.model.group);
    it.model.dispose();
    it.model = buildMachine(it.m.type, params);
    it.model.group.userData.shopId = id;
    it.params = params;
    this.machineRoot.add(it.model.group);
    this.place(it);
    if (hl) this.setTint(id, hl);
    return it.model;
  }

  dropItem(id) {
    const it = this.items.get(id);
    if (!it) return;
    it.label?.remove();
    this.machineRoot.remove(it.model.group);
    it.model.dispose();
    this.items.delete(id);
  }

  model(id) { return this.items.get(id)?.model || null; }
  entry(id) { return this.items.get(id)?.m || null; }

  /** The floor's extent for the viewport (fit, clip range): the slab and the tallest machine. */
  updateBox() {
    const fl = this.layout?.floor || { x: 480, y: 480 };
    let top = 120;
    for (const it of this.items.values()) top = Math.max(top, it.model.top);
    this.root.userData.box = new THREE.Box3(new THREE.Vector3(0, 0, -SLAB), new THREE.Vector3(fl.x, fl.y, top));
    this.vp.markSceneDirty();
  }

  // ------------------------------------------------------------------ the floor slab, grid and walkways
  buildGround(layout) {
    const g = this.ground;
    for (const c of [...g.children]) { g.remove(c); c.geometry?.dispose(); }
    const { x: X, y: Y } = layout.floor;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(X, Y, SLAB), floorMat);
    slab.position.set(X / 2, Y / 2, -SLAB / 2);
    slab.name = 'slab';
    g.add(slab);
    // a 4 ft grid scored into the slab
    const step = 48, pts = [];
    for (let x = step; x < X - 1e-6; x += step) pts.push(x, 0, 0.05, x, Y, 0.05);
    for (let y = step; y < Y - 1e-6; y += step) pts.push(0, y, 0.05, X, y, 0.05);
    const grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)), gridMat);
    grid.name = 'grid';
    grid.userData.noPick = true;
    g.add(grid);
    // walkways: the bands across the whole floor that no machine stands in (at least an aisle deep), edged in yellow
    const rects = layout.machines.map((m) => footprintRect(m, this.footprintOf(m.type)));
    const bands = freeBands(rects, Y, 48);
    const strip = (y0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(X - 24, LINE, 0.12), lineMat);
      m.position.set(X / 2, y0, 0.06);
      m.name = 'walkway';
      m.userData.noPick = true;
      g.add(m);
    };
    for (const [y0, y1] of bands) { strip(y0 + 8); strip(y1 - 8); }
  }

  // ------------------------------------------------------------------ name tags
  labelPoint(it) {
    const a = it.model.labelAt || [0, 0, it.model.top + 12];
    return new THREE.Vector3(...a).applyMatrix4(it.model.group.matrixWorld);
  }
  makeLabel(it) {
    const name = it.m.name || machineLabel(it.m.type);
    const sub = machineSubtitle(it.m.type, it.params);
    return h('div', { class: 'shop-lbl' }, h('div', { class: 'sl-name' }, name), sub ? h('div', { class: 'sl-sub' }, sub) : null);
  }
  addLabels() {
    if (!this.labelsOn || !this.shown) return;
    for (const it of this.items.values()) {
      if (it.label) continue;
      it.label = this.vp.addLabel(this.makeLabel(it), this.labelPoint(it));
      if (this.simOn) it.label.rec.el.classList.add('sim');
      if (it.m.hidden) it.label.rec.el.classList.add('hidden');
    }
  }
  removeLabels() {
    for (const it of this.items.values()) { it.label?.remove(); it.label = null; }
  }
  refreshLabels() {
    this.removeLabels();
    this.addLabels();
  }
  setLabels(on) {
    this.labelsOn = !!on;
    this.refreshLabels();
  }
  /** While a simulation plays, every name tag steps back (its own tags speak); after it, they come back. */
  simLabels(on) {
    this.simOn = !!on;
    for (const it of this.items.values()) it.label?.rec.el.classList.toggle('sim', this.simOn);
  }

  /** Hide one machine's tag (a simulation shows its own labels there). */
  hideLabel(id, hidden) {
    const it = this.items.get(id);
    if (it?.label) it.label.rec.el.classList.toggle('hidden', !!hidden);
  }

  // ------------------------------------------------------------------ hover / selection tint
  /** Tint a machine: 'hover' | 'sel' | 'bad' (overlapping while dragged) | null. */
  setTint(id, kind) {
    const it = this.items.get(id);
    if (!it || it.hl === kind) return;
    it.model.group.traverse((o) => {
      if (o.userData.shopHl) return;
      for (const c of [...o.children]) if (c.userData.shopHl) o.remove(c);
    });
    it.hl = kind || null;
    if (kind) {
      const meshes = [];
      it.model.group.traverse((o) => { if (o.isMesh && !o.userData.shopHl && o.visible) meshes.push(o); });
      for (const m of meshes) {
        const c = new THREE.Mesh(m.geometry, hlMats[kind]);
        c.userData = { shopHl: true, noPick: true };
        c.raycast = () => {};
        c.renderOrder = 6;
        m.add(c);
      }
    }
    this.vp.requestRender();
  }

  // ------------------------------------------------------------------ picking
  /** The machine under the canvas point, or null. -> { id, point } */
  pick(x, y) {
    if (!this.shown) return null;
    const rc = this.vp.raycaster(x, y);
    const meshes = [];
    this.machineRoot.traverseVisible((o) => { if (o.isMesh && !o.userData.noPick) meshes.push(o); });
    const hit = rc.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    let o = hit.object;
    while (o && o.userData.shopId === undefined) o = o.parent;
    return o ? { id: o.userData.shopId, point: hit.point.clone() } : null;
  }
  /** Where a canvas point lands on the floor (z = 0), or null (looking above the horizon). */
  floorPoint(x, y) {
    const ray = this.vp.ray(x, y);
    const out = new THREE.Vector3();
    return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), out) ? out : null;
  }

  // ------------------------------------------------------------------ flow arrows
  /** Arrows on the floor from machine to machine along a route of machine ids (null: none). */
  setArrows(ids) {
    const g = this.arrowRoot;
    for (const c of [...g.children]) { g.remove(c); c.geometry?.dispose(); }
    if (!ids || ids.length < 2) { this.vp.requestRender(); return; }
    const centre = (id) => {
      const it = this.items.get(id);
      if (!it) return null;
      const r = footprintRect(it.m, this.footprintOf(it.m.type));
      return { c: new THREE.Vector2((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2), r };
    };
    for (let i = 0; i + 1 < ids.length; i++) {
      const a = centre(ids[i]), b = centre(ids[i + 1]);
      if (!a || !b || ids[i] === ids[i + 1]) continue;
      // from the edge of one footprint to the edge of the next, along the line between their middles
      const d = b.c.clone().sub(a.c);
      const len = d.length();
      if (len < 1) continue;
      d.divideScalar(len);
      const out = rayExit(a.c, d, a.r) + 10, inn = len - rayExit(b.c, d.clone().negate(), b.r) - 10;
      if (inn - out < 24) continue;
      g.add(arrowMesh(a.c.clone().addScaledVector(d, out), a.c.clone().addScaledVector(d, inn)));
    }
    this.vp.requestRender();
  }

  dispose() {
    for (const id of [...this.items.keys()]) this.dropItem(id);
    this.setArrows(null);
    for (const c of [...this.ground.children]) { this.ground.remove(c); c.geometry?.dispose(); }
  }
}

/** How far along unit d a ray from p (inside r) runs before it leaves the rectangle r. */
function rayExit(p, d, r) {
  const ts = [];
  if (d.x > 1e-9) ts.push((r.x1 - p.x) / d.x); else if (d.x < -1e-9) ts.push((r.x0 - p.x) / d.x);
  if (d.y > 1e-9) ts.push((r.y1 - p.y) / d.y); else if (d.y < -1e-9) ts.push((r.y0 - p.y) / d.y);
  return ts.length ? Math.max(0, Math.min(...ts)) : 0;
}

/** A flat arrow on the floor from a to b (Vector2): a shaft and a head, 8" wide. */
function arrowMesh(a, b) {
  const d = b.clone().sub(a);
  const len = d.length();
  const head = Math.min(30, len * 0.4), w = 4, hw = 11;
  const s = new THREE.Shape();
  s.moveTo(0, -w);
  s.lineTo(len - head, -w);
  s.lineTo(len - head, -hw);
  s.lineTo(len, 0);
  s.lineTo(len - head, hw);
  s.lineTo(len - head, w);
  s.lineTo(0, w);
  s.closePath();
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s), arrowMat);
  m.position.set(a.x, a.y, ARROW_Z);
  m.rotation.z = Math.atan2(d.y, d.x);
  m.userData.noPick = true;
  m.name = 'flowArrow';
  m.renderOrder = 4;
  return m;
}

/** The bands of the floor (y ranges) that no rectangle reaches into, at least `min` deep, between the machines. */
function freeBands(rects, Y, min) {
  if (!rects.length) return [];
  const spans = rects.map((r) => [Math.max(0, r.y0), Math.min(Y, r.y1)]).sort((p, q) => p[0] - q[0]);
  const out = [];
  let reach = spans[0][1];
  for (const [y0, y1] of spans.slice(1)) {
    if (y0 - reach >= min) out.push([reach, y0]);
    reach = Math.max(reach, y1);
  }
  return out;
}
