// (0.113.0 c119t) The form editor: what FORM mode shows and picks. One editor while a form is open (app.form): the
// cage being edited, its own undo steps (each tool's OK is one; Finish Form makes the whole edit one timeline step),
// the selection of cage vertices, edges and faces, and the drawing - Box Display (the cage's flat faces), Control
// Frame Display (the smooth surface with the cage over it) or Smooth Display (the smooth surface, the cage's edges
// drawn on it as its own curves).
//
// Picks are { kind: 'fvert' | 'fedge' | 'fface', i } (a vertex index, an edge key 'a_b', a face index) with p, the
// point under the cursor. Tools (src/commands/form.js) show a changed cage with showPreview(cage) and keep it with
// apply(label, cage).
import * as THREE from 'three';
import * as C from './cage.js';
import { limitMesh } from './subd.js';
import { COLORS } from '../view/viewport.js';

export const FORM_KINDS = { vert: 'fvert', edge: 'fedge', face: 'fface' };
const ALL = new Set(['fvert', 'fedge', 'fface']);
// colours: the cage in the mid-tone that reads on both themes, picked in the selection blue, frozen vertices in the
// construction orange, creased edges darker and thicker; hover in the hover blue
const CAGE = COLORS.trail;
const PICKED = COLORS.formPicked;
const FROZEN = COLORS.newPart;
const HOVER = COLORS.formHover;
const CREASE = COLORS.formCrease;
const SURFACE = COLORS.formSurface;
const VERT_PX = 9, EDGE_PX = 6;
/** The display modes, as the UTILITIES menu and Alt+1 / 2 / 3 name them. */
export const DISPLAY_MODES = [
  { value: 'box', label: 'Box Display', key: 'Alt+1' },
  { value: 'frame', label: 'Control Frame Display', key: 'Alt+2' },
  { value: 'smooth', label: 'Smooth Display', key: 'Alt+3' },
];

export class FormEditor {
  constructor(app, { feature = null, cage = null } = {}) {
    this.app = app;
    this.vp = app.vp;
    this.feature = feature;               // the Form step being edited (null: a new form)
    this.cage = C.cleanCage(cage || C.emptyCage());
    this.start = C.cloneCage(this.cage);
    this.accuracy = feature?.accuracy || 'standard'; // Convert Accuracy (Finish Form's patches)
    this.lastStats = null;                // the last conversion's facts (Convert Accuracy shows them)
    this.undoStack = [];
    this.redoStack = [];
    this.sel = { verts: new Set(), edges: new Set(), faces: new Set() };
    this.filter = 'all';                  // what a click picks: all / vert / edge / face
    this.display = app.prefs?.formDisplay || 'frame';
    this.hover = null;
    this.toolItems = [];                  // what an open tool's boxes hold (drawn picked)
    this.preview = null;                  // a tool's changed cage, drawn in place of the cage
    this.group = new THREE.Group();
    this.group.name = 'form';
    this.vp.scene.add(this.group);
    this.redraw();
  }

  get shown() { return this.preview || this.cage; }
  get changed() { return JSON.stringify(this.cage) !== JSON.stringify(this.start) || this.accuracy !== (this.feature?.accuracy || 'standard'); }
  get empty() { return !this.cage.f.length; }

  dispose() {
    this.clearGroup();
    this.vp.scene.remove(this.group);
    this.vp.requestRender();
  }
  clearGroup() {
    for (const c of [...this.group.children]) { this.group.remove(c); this.vp.disposeObject(c); }
  }

  // ------------------------------------------------------------------ changes and their undo steps
  /** A change kept: one undo step in the form (its label for the toast). */
  apply(label, cage, { select = null } = {}) {
    this.undoStack.push({ label, cage: this.cage, sel: this.selList() });
    this.redoStack = [];
    this.cage = cage;
    this.preview = null;
    this.setSel(select || this.validSel());
    this.redraw();
    this.app.emit('formChanged', this);
  }
  undo() {
    const st = this.undoStack.pop();
    if (!st) return null;
    this.redoStack.push({ label: st.label, cage: this.cage, sel: this.selList() });
    this.cage = st.cage;
    this.setSel(st.sel);
    this.redraw();
    this.app.emit('formChanged', this);
    return st.label;
  }
  redo() {
    const st = this.redoStack.pop();
    if (!st) return null;
    this.undoStack.push({ label: st.label, cage: this.cage, sel: this.selList() });
    this.cage = st.cage;
    this.setSel(st.sel);
    this.redraw();
    this.app.emit('formChanged', this);
    return st.label;
  }
  showPreview(cage) { this.preview = cage; this.redraw(); }

  // ------------------------------------------------------------------ selection
  selList() { return { verts: [...this.sel.verts], edges: [...this.sel.edges], faces: [...this.sel.faces] }; }
  setSel(s) {
    this.sel = { verts: new Set(s?.verts || []), edges: new Set(s?.edges || []), faces: new Set(s?.faces || []) };
    this.redraw();
    this.app.emit('formSelection', this);
  }
  /** The selection with what no longer exists dropped. */
  validSel() {
    const edges = new Set(C.edgesOf(this.cage));
    return {
      verts: [...this.sel.verts].filter((i) => i < this.cage.v.length),
      edges: [...this.sel.edges].filter((k) => edges.has(k)),
      faces: [...this.sel.faces].filter((i) => i < this.cage.f.length),
    };
  }
  /** The selection as items (for a tool's boxes). */
  selItems() {
    return [
      ...[...this.sel.verts].map((i) => ({ kind: 'fvert', i })),
      ...[...this.sel.edges].map((i) => ({ kind: 'fedge', i })),
      ...[...this.sel.faces].map((i) => ({ kind: 'fface', i })),
    ];
  }
  hasSel() { return this.sel.verts.size + this.sel.edges.size + this.sel.faces.size > 0; }
  toggle(it, additive) {
    const set = it.kind === 'fvert' ? this.sel.verts : it.kind === 'fedge' ? this.sel.edges : this.sel.faces;
    if (!additive) {
      this.sel = { verts: new Set(), edges: new Set(), faces: new Set() };
      (it.kind === 'fvert' ? this.sel.verts : it.kind === 'fedge' ? this.sel.edges : this.sel.faces).add(it.i);
    } else if (set.has(it.i)) set.delete(it.i);
    else set.add(it.i);
    this.redraw();
    this.app.emit('formSelection', this);
  }

  /** Select Loop: each picked edge's loop, each picked face's row (across its edge nearest the last click). */
  selectLoop() {
    const c = this.cage;
    const edges = new Set(), faces = new Set();
    for (const k of this.sel.edges) for (const e of C.edgeLoop(c, k)) edges.add(e);
    for (const fi of this.sel.faces) { const f = c.f[fi]; for (const g of C.faceLoop(c, fi, C.ek(f[0], f[1]))) faces.add(g); }
    if (!edges.size && !faces.size) throw new Error('Select an edge (or a face) to select its loop');
    this.setSel({ verts: [...this.sel.verts], edges: [...edges], faces: [...faces] });
  }
  selectRing() {
    const edges = new Set();
    for (const k of this.sel.edges) for (const e of C.edgeRing(this.cage, k)) edges.add(e);
    for (const fi of this.sel.faces) { const f = this.cage.f[fi]; for (const g of C.faceLoop(this.cage, fi, C.ek(f[1], f[2]))) this.sel.faces.add(g); }
    if (!edges.size && !this.sel.faces.size) throw new Error('Select an edge (or a face) to select its ring');
    this.setSel({ verts: [...this.sel.verts], edges: [...edges], faces: [...this.sel.faces] });
  }
  grow() { this.setSel(C.growSel(this.cage, this.selList())); }
  shrink() { this.setSel(C.shrinkSel(this.cage, this.selList())); }
  selectAll() {
    const k = this.filter;
    this.setSel({
      verts: k === 'all' || k === 'vert' ? this.cage.v.map((_, i) => i) : [],
      edges: k === 'edge' ? C.edgesOf(this.cage) : [],
      faces: k === 'face' ? this.cage.f.map((_, i) => i) : [],
    });
  }

  // ------------------------------------------------------------------ drawing
  /** Where the cage is drawn: the control points (Box, Control Frame) or the surface's points (Smooth). */
  drawn(cage = this.shown) {
    if (!this._mesh || this._meshFor !== cage) {
      const n = cage.f.length;
      const level = n === 0 ? 0 : n > 1500 ? 1 : n > 300 ? 2 : 3;
      this._mesh = n ? limitMesh(cage, level) : null;
      this._meshFor = cage;
    }
    return this._mesh;
  }
  pointPos(cage, i) {
    if (this.display === 'smooth') return this.drawn(cage)?.points[i] || cage.v[i];
    return C.handles(cage)[i];
  }
  edgePolyline(cage, key) {
    if (this.display === 'smooth') { const c = this.drawn(cage)?.curves.get(key); if (c) return c; }
    const [a, b] = C.parseKey(key);
    const H = C.handles(cage);
    return [H[a], H[b]];
  }

  redraw() {
    this.clearGroup();
    const vp = this.vp, cage = this.shown;
    if (!cage.v.length) { vp.requestRender(); return; }
    const lm = this.drawn(cage);
    // the surface: the smooth one, or the cage's own flat faces
    if (cage.f.length) {
      const geo = new THREE.BufferGeometry();
      if (this.display === 'box') {
        const pos = [], idx = [], tf = [];
        cage.f.forEach((f, fi) => {
          const base = pos.length / 3;
          for (const i of f) pos.push(...cage.v[i]);
          for (let k = 1; k + 1 < f.length; k++) { idx.push(base, base + k, base + k + 1); tf.push(fi); }
        });
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        this._triFace = tf;
      } else {
        geo.setAttribute('position', new THREE.BufferAttribute(lm.pos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(lm.nrm, 3));
        geo.setIndex(new THREE.BufferAttribute(lm.idx, 1));
        this._triFace = lm.triFace;
      }
      geo.computeBoundingSphere();
      const mat = new THREE.MeshStandardMaterial({ color: SURFACE, metalness: 0.1, roughness: 0.55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2, transparent: this.display === 'box', opacity: this.display === 'box' ? 0.85 : 1 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.formSurface = true;
      this.surface = mesh;
      this.group.add(mesh);
      // picked faces tinted
      const faces = new Set([...this.sel.faces, ...this.toolItems.filter((t) => t.kind === 'fface').map((t) => t.i)]);
      const hovFace = this.hover?.kind === 'fface' ? this.hover.i : -1;
      if (faces.size || hovFace >= 0) {
        const tri = [], tri2 = [];
        const P = geo.getAttribute('position'), I = geo.getIndex();
        for (let t = 0; t < this._triFace.length; t++) {
          const fi = this._triFace[t];
          const into = faces.has(fi) ? tri : fi === hovFace ? tri2 : null;
          if (!into) continue;
          for (let q = 0; q < 3; q++) { const v = I.getX(t * 3 + q); into.push(P.getX(v), P.getY(v), P.getZ(v)); }
        }
        for (const [arr, color, op] of [[tri, PICKED, 0.5], [tri2, HOVER, 0.35]]) {
          if (!arr.length) continue;
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
          const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
          m.renderOrder = 6;
          this.group.add(m);
        }
      }
    }
    // the cage's edges (Smooth: drawn on the surface, thinner)
    const crease = new Set(cage.crease || []);
    const pickedE = new Set([...this.sel.edges, ...this.toolItems.filter((t) => t.kind === 'fedge').map((t) => t.i)]);
    const plain = [], creased = [], picked = [], hov = [];
    for (const key of C.edgesOf(cage)) {
      const pl = this.edgePolyline(cage, key);
      const into = pickedE.has(key) ? picked : this.hover?.kind === 'fedge' && this.hover.i === key ? hov : crease.has(key) ? creased : plain;
      for (let k = 0; k + 1 < pl.length; k++) into.push(...pl[k], ...pl[k + 1]);
    }
    const onTop = this.display !== 'smooth';
    const add = (pos, color, w, opts) => { if (pos.length) { const l = vp.fatLines(pos, color, w, opts); l.userData.noPick = true; this.group.add(l); } };
    add(plain, CAGE, this.display === 'smooth' ? 1 : 1.4, { depthTest: !onTop, renderOrder: 7, opacity: 0.95 });
    add(creased, CREASE, 2.6, { depthTest: !onTop, renderOrder: 7 });
    add(picked, PICKED, 3, { depthTest: false, renderOrder: 9 });
    add(hov, HOVER, 3, { depthTest: false, renderOrder: 9 });
    // the vertices (Smooth: only picked, frozen and hovered ones)
    const pickedV = new Set([...this.sel.verts, ...this.toolItems.filter((t) => t.kind === 'fvert').map((t) => t.i)]);
    const frozen = new Set(cage.frozen || []);
    const corners = new Set(cage.corners || []);
    const groups = { [CAGE]: [], [PICKED]: [], [FROZEN]: [], [HOVER]: [], [CREASE]: [] };
    cage.v.forEach((_, i) => {
      const isH = this.hover?.kind === 'fvert' && this.hover.i === i;
      const col = isH ? HOVER : pickedV.has(i) ? PICKED : frozen.has(i) ? FROZEN : corners.has(i) ? CREASE : CAGE;
      if (this.display === 'smooth' && col === CAGE) return;
      groups[col].push(...this.pointPos(cage, i));
    });
    for (const [col, pos] of Object.entries(groups)) {
      if (!pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: +col, size: +col === CAGE ? 6 : 8, sizeAttenuation: false, depthTest: false, transparent: true }));
      pts.renderOrder = 10;
      pts.userData.noPick = true;
      this.group.add(pts);
    }
    vp.markSceneDirty?.();
    vp.requestRender();
  }

  setDisplay(mode) {
    if (!DISPLAY_MODES.some((m) => m.value === mode)) return;
    this.display = mode;
    if (this.app.prefs) { this.app.prefs.formDisplay = mode; this.app.savePrefs?.(); }
    this.redraw();
    this.app.emit('formDisplay', mode);
  }
  setFilter(f) { this.filter = f; this.app.emit('formSelection', this); }

  // ------------------------------------------------------------------ picking
  /** The surface's point under the cursor, or null. */
  surfaceHit(x, y) {
    if (!this.surface) return null;
    const hits = this.vp.raycaster(x, y).intersectObject(this.surface, false);
    return hits.length ? hits[0] : null;
  }
  /** What a click at (x, y) picks among `kinds` (fvert / fedge / fface): a vertex first, then an edge, then a face. */
  pickAt(x, y, kinds = null) {
    const want = kinds ? (k) => kinds.has(k) : (k) => this.filter === 'all' || FORM_KINDS[this.filter] === k;
    const cage = this.shown;
    if (!cage.v.length) return null;
    const vp = this.vp;
    const hit = this.surfaceHit(x, y);
    const cam = vp.nav.camera.position;
    const camD = (p) => Math.hypot(p[0] - cam.x, p[1] - cam.y, p[2] - cam.z);
    // behind the surface (Smooth and Control Frame hide what is round the back)
    const hidden = (p) => this.display !== 'box' && hit && camD(p) > hit.distance + Math.max(1e-3, hit.distance * 0.02);
    if (want('fvert')) {
      let best = null;
      cage.v.forEach((_, i) => {
        const p = this.pointPos(cage, i), s = vp.toScreen(p);
        const d = Math.hypot(s.x - x, s.y - y);
        if (d < VERT_PX && (!best || d < best.px) && !hidden(p)) best = { kind: 'fvert', i, p: p.slice(), px: d };
      });
      if (best) return best;
    }
    if (want('fedge')) {
      let best = null;
      for (const key of C.edgesOf(cage)) {
        const pl = this.edgePolyline(cage, key);
        for (let k = 0; k + 1 < pl.length; k++) {
          const a = vp.toScreen(pl[k]), b = vp.toScreen(pl[k + 1]);
          const r = segDist(x, y, a, b);
          if (r.d >= EDGE_PX || (best && r.d >= best.px)) continue;
          const p = pl[k].map((v, q) => v + (pl[k + 1][q] - v) * r.t);
          if (hidden(p)) continue;
          best = { kind: 'fedge', i: key, p, px: r.d, t: edgeT(cage, key, pl, k, r.t) };
        }
      }
      if (best) return best;
    }
    if (want('fface') && hit) {
      const fi = this._triFace?.[hit.faceIndex];
      if (fi !== undefined) return { kind: 'fface', i: fi, p: hit.point.toArray(), px: 0 };
    }
    return null;
  }
  setHover(it) {
    const same = (a, b) => (!a && !b) || (a && b && a.kind === b.kind && a.i === b.i);
    if (same(it, this.hover)) return;
    this.hover = it;
    this.redraw();
  }

  // ------------------------------------------------------------------ the canvas with no tool open
  pointerMove(info) { this.setHover(this.pickAt(info.x, info.y)); return true; }
  click(info) {
    const it = this.pickAt(info.x, info.y);
    if (!it) { if (!info.shift && !info.ctrl) this.setSel(null); return true; }
    this.toggle(it, info.shift || info.ctrl);
    return true;
  }
  /** A double-click: an edge's loop, a face's row. */
  dblclick(info) {
    const it = this.pickAt(info.x, info.y);
    if (!it) return true;
    if (it.kind === 'fedge') {
      const loop = C.edgeLoop(this.cage, it.i);
      this.setSel({ ...(info.shift || info.ctrl ? this.selList() : {}), edges: [...new Set([...(info.shift || info.ctrl ? this.sel.edges : []), ...loop])] });
    } else if (it.kind === 'fface') {
      // the row across the face's edge nearest the click
      const f = this.cage.f[it.i];
      let bestK = null, bd = Infinity;
      for (let k = 0; k < f.length; k++) {
        const a = this.cage.v[f[k]], b = this.cage.v[f[(k + 1) % f.length]];
        const m = a.map((v, q) => (v + b[q]) / 2);
        const d = Math.hypot(m[0] - it.p[0], m[1] - it.p[1], m[2] - it.p[2]);
        if (d < bd) { bd = d; bestK = C.ek(f[k], f[(k + 1) % f.length]); }
      }
      // the row runs across the nearest edge's neighbors: its ring goes through the faces along it
      const fK = f.indexOf(+bestK.split('_')[0]);
      const across = C.ek(f[(fK + 1) % f.length], f[(fK + 2) % f.length]);
      const row = C.faceLoop(this.cage, it.i, f.length === 4 ? across : bestK);
      this.setSel({ faces: [...new Set([...(info.shift || info.ctrl ? this.sel.faces : []), ...row])] });
    }
    return true;
  }
  /** A window (all inside) or crossing (any part inside) box: vertices (or edges / faces, by the filter). */
  boxSelect(reg, crossing, additive) {
    const cage = this.cage, vp = this.vp;
    const inside = (p) => {
      const s = vp.toScreen(p);
      if (reg.rect) return s.x >= reg.rect.x0 && s.x <= reg.rect.x1 && s.y >= reg.rect.y0 && s.y <= reg.rect.y1 && s.z < 1;
      return pointInPoly([s.x, s.y], reg.poly);
    };
    const vin = cage.v.map((_, i) => inside(this.pointPos(cage, i)));
    const out = additive ? this.selList() : { verts: [], edges: [], faces: [] };
    const f = this.filter;
    if (f === 'all' || f === 'vert') out.verts = [...new Set([...out.verts, ...cage.v.map((_, i) => i).filter((i) => vin[i])])];
    if (f === 'edge') out.edges = [...new Set([...out.edges, ...C.edgesOf(cage).filter((k) => { const [a, b] = C.parseKey(k); return crossing ? vin[a] || vin[b] : vin[a] && vin[b]; })])];
    if (f === 'face') out.faces = [...new Set([...out.faces, ...cage.f.map((_, i) => i).filter((i) => (crossing ? cage.f[i].some((q) => vin[q]) : cage.f[i].every((q) => vin[q])))])];
    this.setSel(out);
    return true;
  }
  /** The centre of what is picked (the handle's place), or null. */
  selCenter(ids = null) {
    const vs = ids || [...C.selVerts(this.cage, this.selList())];
    if (!vs.length) return null;
    const H = C.handles(this.cage);
    const s = [0, 0, 0];
    for (const i of vs) { s[0] += H[i][0]; s[1] += H[i][1]; s[2] += H[i][2]; }
    return s.map((v) => v / vs.length);
  }
  /** Alt+1 / 2 / 3: the display modes. */
  key(e) {
    if (!e.altKey || e.ctrlKey || e.metaKey) return false;
    const m = { 1: 'box', 2: 'frame', 3: 'smooth' }[e.key];
    if (!m) return false;
    this.setDisplay(m);
    return true;
  }
  hint() {
    if (this.empty) return 'Make a shape with CREATE (Box, Sphere, Face...), then Edit Form to shape it';
    const n = this.sel.verts.size + this.sel.edges.size + this.sel.faces.size;
    return n ? `${n} picked: Edit Form (or a MODIFY tool) works on them` : 'Select vertices, edges or faces; double-click an edge for its loop';
  }
}

function segDist(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
  let t = L > 1e-12 ? ((x - a.x) * dx + (y - a.y) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(a.x + t * dx - x, a.y + t * dy - y), t };
}
/** How far along an edge (0..1, from its lower-numbered end) a point on its drawn polyline is. */
function edgeT(cage, key, pl, k, t) {
  return pl.length > 2 ? (k + t) / (pl.length - 1) : t;
}
function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
