// (0.113.0 c119t) FORM's commands: Create Form (SOLID > CREATE) enters FORM mode, its contextual FORM tab holds CREATE
// (Box, Plane, Cylinder, Sphere, Torus, Quadball, Face, Extrude, Revolve, Sweep, Loft), MODIFY (Edit Form, Insert Edge,
// Subdivide, Insert Point, Bridge, Fill Hole, Weld Vertices, Unweld Edges, Crease, Uncrease, Bevel Edge, Slide Edge,
// Pull, Flatten, Match, Interpolate, Thicken, Freeze, Unfreeze, Delete), SYMMETRY, UTILITIES, SELECT and FINISH.
// Each tool is a command dialog whose preview is the editor's cage changed (showPreview) and whose OK is one undo
// step of the form (apply); Finish Form makes the whole form one timeline step (src/form/index.js).
import * as THREE from 'three';
import { CommandDialog } from '../ui/dialog.js';
import { toast, showMenu } from '../ui/dom.js';
import { pick } from '../view/picking.js';
import { TriadManip } from '../view/manipulators.js';
import { curvePolyline } from '../sketch/model.js';
import { COLORS } from '../view/viewport.js';
import * as C from '../form/cage.js';
import { DISPLAY_MODES } from '../form/editor.js';

const FV = 'fvert', FE = 'fedge', FF = 'fface';
const inForm = (app) => app.mode === 'form' && !!app.form;
const REASON = 'Works inside a form: start one with Create Form (SOLID > CREATE), or double-click a Form in the timeline';
const deg = Math.PI / 180;

// ------------------------------------------------------------------ what a model pick is in world terms
const ORIGIN_PLANES = {
  XY: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] },
  XZ: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] },
  YZ: { o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] },
};
const ORIGIN_AXES = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
export const originPlaneItem = (name) => ({ kind: 'plane', ref: { kind: 'origin', name }, key: `plane:origin:${name}` });

/** A plane pick (an origin or construction plane, a flat face) as a frame { o, x, y, n }. */
export async function frameOf(app, it) {
  if (!it) return null;
  if (it.kind === 'plane') {
    if (it.ref.kind === 'origin') return ORIGIN_PLANES[it.ref.name] || null;
    const fr = app.regen.planes.get(it.ref.id);
    return fr ? { o: fr.o, x: fr.x, y: fr.y, n: fr.n } : null;
  }
  if (it.kind === 'face') {
    const r = await app.kernel.call('faceFrame', { index: app.doc.marker - 1, bodyId: it.bodyId, i: it.i });
    const fr = r.frame;
    return { o: it.p || fr.o, x: fr.x, y: fr.y, n: fr.n };
  }
  return null;
}
/** An axis pick (an origin or construction axis, a sketch line, a straight edge) as { o, d }. */
export function axisOf(app, it) {
  if (!it) return null;
  if (it.kind === 'axis') {
    if (it.ref.kind === 'origin') return { o: [0, 0, 0], d: ORIGIN_AXES[it.ref.name] };
    const a = app.regen.axes.get(it.ref.id);
    return a ? { o: a.o, d: a.d } : null;
  }
  const pl = polylineOf(app, it);
  if (!pl || pl.length < 2) return null;
  const a = pl[0], b = pl[pl.length - 1];
  return { o: a, d: b.map((v, k) => v - a[k]) };
}
/** A sketch curve or body edge as a world polyline. */
export function polylineOf(app, it) {
  if (it.kind === 'sketchCurve') {
    const f = app.doc.feature(it.sketch), sd = app.regen.sketches.get(it.sketch);
    if (!f || !sd) return null;
    return curvePolyline(f.sk, it.id, 64).map(([x, y]) => C.toWorld(sd.frame, [x, y, 0]));
  }
  if (it.kind === 'edge') {
    const b = app.vp.bodies.get(it.bodyId);
    const d = b?.data;
    if (!d) return null;
    const s = d.edgeRanges[it.i * 2], c = d.edgeRanges[it.i * 2 + 1];
    if (s < 0) return null;
    const ep = d.edgePositions, out = [];
    for (let k = s; k < s + c; k += 2) {
      if (!out.length) out.push([ep[k * 3], ep[k * 3 + 1], ep[k * 3 + 2]]);
      out.push([ep[k * 3 + 3], ep[k * 3 + 4], ep[k * 3 + 5]]);
    }
    return out;
  }
  return null;
}
/** Several curves joined end to end into one polyline (closed when its ends meet). */
export function joinPolylines(list) {
  const left = list.filter((p) => p && p.length > 1).map((p) => p.slice());
  if (!left.length) return null;
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  let out = left.shift();
  const tol = 1e-4;
  while (left.length) {
    let best = null;
    left.forEach((p, k) => {
      const opts = [[d(out[out.length - 1], p[0]), 'tail', false], [d(out[out.length - 1], p[p.length - 1]), 'tail', true], [d(out[0], p[p.length - 1]), 'head', false], [d(out[0], p[0]), 'head', true]];
      for (const [dist, where, rev] of opts) if (!best || dist < best.dist) best = { dist, where, rev, k };
    });
    if (best.dist > tol) throw new Error('The curves picked do not join end to end: pick curves that make one chain');
    let p = left.splice(best.k, 1)[0];
    if (best.rev) p = p.slice().reverse();
    out = best.where === 'tail' ? out.concat(p.slice(1)) : p.slice(0, -1).concat(out);
  }
  return out;
}

// ------------------------------------------------------------------ the tool dialog
/**
 * A FORM tool: a command dialog over the open form. spec: { id, label, icon, build(d, t), compute(cage, t) -> cage
 * (or { cage, select }), undo label, ready(t) }. Selection boxes whose filter holds form kinds pick the cage; others
 * pick the model (planes, axes, bodies, sketch curves, edges).
 */
export class FormTool {
  constructor(app, spec) {
    this.app = app;
    this.spec = spec;
    this.def = { id: spec.id, label: spec.label, icon: spec.icon };
    this.id = spec.id;
    this.label = spec.label;
    this.ed = app.form;
    this.manips = [];
  }
  get hint() { return this._hint ?? this.dlg?.activeSel?.prompt; }
  set hint(v) { this._hint = v; }
  async start() {
    const app = this.app;
    this.dlg = new CommandDialog(app, { title: this.spec.label.toUpperCase(), icon: this.spec.icon, onOK: () => this.ok(), onCancel: () => this.cancel() });
    this.dlg.blocked = () => this.problem?.() || null;
    await this.spec.build.call(this, this.dlg, this);
    // a box takes what was picked before the tool opened (the kinds it takes)
    for (const inp of this.dlg.inputs.values()) {
      if (inp.type !== 'selection' || inp.items.length || inp.noSeed) continue;
      const seed = this.ed.selItems().filter((it) => inp.filter.has(it.kind));
      if (seed.length) { inp.set(inp.multi ? seed : [seed[0]]); break; }
    }
    const first = [...this.dlg.inputs.values()].find((i) => i.type === 'selection' && !i.valid()) || [...this.dlg.inputs.values()].find((i) => i.type === 'selection');
    if (first && !this.spec.clicksPoints) this.dlg.activateSelection(first);
    this.dlg.onChange((id, inp) => { if (inp?.type === 'selection') this.syncItems(); this.changed(); });
    app.setCommand(this);
    this.syncItems();
    await this.spec.afterStart?.call(this);
    this.changed();
  }
  /** The form picks in the boxes, drawn picked. */
  syncItems() {
    const items = [];
    for (const inp of this.dlg.inputs.values()) if (inp.type === 'selection') items.push(...inp.items.filter((x) => x.kind === FV || x.kind === FE || x.kind === FF));
    this.ed.toolItems = items;
    this.app.setSelection([...this.dlg.inputs.values()].filter((i) => i.type === 'selection').flatMap((i) => i.items.filter((x) => x.bodyId || x.kind === 'plane' || x.kind === 'axis' || x.kind === 'sketchCurve')));
    this.app.sketchLayer?.rebuild();
    this.ed.redraw();
  }
  /** What keeps OK off (its words), or null; asked while the dialog is still being built too (rows not there yet: none). */
  problem() { try { return this.spec.problem ? this.spec.problem.call(this, this) : null; } catch { return null; } }
  /** Works out the change and shows it (async: a face's frame is asked of the kernel). */
  async changed() {
    const tok = (this._tok = (this._tok || 0) + 1);
    try {
      await this.spec.resolve?.call(this, this);
      if (tok !== this._tok) return;
      const p = this.problem();
      if (p) { this.ed.showPreview(null); this.dlg.message(p, 'warn'); this.dlg.refresh(); return; }
      const r = this.spec.compute.call(this, this.ed.cage, this);
      this.result = r?.cage ? r : { cage: r };
      this.ed.showPreview(this.result.cage);
      this.dlg.message(this.spec.note ? this.spec.note.call(this, this.result) : '', 'info');
      this.error = null;
    } catch (e) {
      if (tok !== this._tok) return;
      this.result = null;
      this.error = e.message || String(e);
      this.ed.showPreview(null);
      this.dlg.message(this.error, 'error');
    }
    this.dlg.okBtn.disabled = !this.dlg.allValid() || !this.result;
  }
  vals(id) { return this.dlg.inputs.get(id); }
  items(id, kind = null) { const inp = this.dlg.inputs.get(id); return inp ? inp.items.filter((x) => !kind || x.kind === kind) : []; }
  ids(id, kind) { return this.items(id, kind).map((x) => x.i); }

  async ok() {
    await this.changed();
    if (!this.result) throw new Error(this.error || 'Nothing to change');
    this.ed.apply(this.spec.undo || this.spec.label, this.result.cage, { select: this.result.select });
    this.cleanup();
  }
  cancel() { this.ed.showPreview(null); this.cleanup(); }
  cleanup() {
    for (const m of this.manips) m.dispose();
    this.manips = [];
    this.spec.cleanup?.call(this, this);
    this.ed.toolItems = [];
    this.ed.redraw();
    this.app.setSelection([]);
    this.app.vp.setHover(null);
    if (this.app.command === this) this.app.endCommand();
    this.dlg?.close();
    this.app.updateHint();
  }

  // the canvas
  pickWith(filter, x, y) {
    const form = new Set([...filter].filter((k) => k === FV || k === FE || k === FF));
    if (form.size) { const it = this.ed.pickAt(x, y, form); if (it) return it; }
    if (filter.has('sketchCurve') || filter.has('sketchLine')) { const c = this.app.sketchLayer.pickCurve(x, y, filter.has('sketchCurve') ? null : ['line']); if (c) return c; }
    const kinds = new Set([...filter].filter((k) => ['edge', 'face', 'body', 'plane', 'axis', 'vertex'].includes(k)));
    if (!kinds.size) return null;
    const it = pick(this.app.vp, x, y, kinds);
    return it ? { ...it, ...(it.kind === 'body' ? {} : {}) } : null;
  }
  pointerDown(info) {
    for (const m of this.manips) {
      if (!m.hitHandle(info.x, info.y)) continue;
      this.spec.pointerDownExtra?.call(this, info);
      if (m.pointerDown(info)) { this._drag = m; return true; }
    }
    return false;
  }
  pointerMove(info) {
    if (this._drag) { this._drag.pointerMove(info); return true; }
    for (const m of this.manips) if (m.pointerMove(info)) return true;
    const sel = this.dlg?.activeSel;
    if (this.spec.move) { this.spec.move.call(this, info); return true; }
    if (!sel) { this.ed.setHover(null); return true; }
    const it = this.pickWith(sel.filter, info.x, info.y);
    const isForm = it && (it.kind === FV || it.kind === FE || it.kind === FF);
    this.ed.setHover(isForm ? it : null);
    this.app.vp.setHover(it && it.bodyId ? it : null);
    return true;
  }
  pointerUp(info) {
    if (this._drag) { this._drag.pointerUp(info); this._drag = null; return true; }
    return false;
  }
  click(info) {
    if (this.spec.click && this.spec.click.call(this, info)) return true;
    const sel = this.dlg?.activeSel;
    if (!sel) return true;
    const it = this.pickWith(sel.filter, info.x, info.y);
    if (!it) { this.spec.clickEmpty?.call(this, info); return true; }
    this.dlg.pickItem(this.spec.itemOf ? this.spec.itemOf.call(this, it) : it);
    return true;
  }
  dblclick() { return true; }
  regionSelect(reg, crossing) {
    const sel = this.dlg?.activeSel;
    if (!sel) return;
    const kinds = [FV, FE, FF].filter((k) => sel.filter.has(k));
    if (!kinds.length) return;
    const keep = this.ed.selList();
    const f0 = this.ed.filter;
    this.ed.filter = kinds.includes(FV) ? 'vert' : kinds.includes(FF) ? 'face' : 'edge';
    this.ed.boxSelect(reg, crossing, false);
    const got = this.ed.selItems().filter((x) => sel.filter.has(x.kind));
    this.ed.filter = f0;
    this.ed.setSel(keep);
    sel.set(sel.multi ? [...sel.items, ...got.filter((g) => !sel.items.some((x) => x.kind === g.kind && x.i === g.i))] : got.slice(0, 1));
  }
  key() { return false; }
  async enter() { if (this.dlg?.allValid() && this.result) await this.dlg.ok(); }
}

// ------------------------------------------------------------------ rows shared by the tools
const selRow = (d, id, label, kinds, prompt, multi = true, opts = {}) => d.selection(id, label, { filter: new Set(kinds), multi, prompt, ...opts });
const lengthRow = (d, id, label, expr) => d.value(id, label, { kind: 'length', expr });
const countRow = (d, id, label, n) => d.value(id, label, { kind: 'count', expr: String(n) });
const num = (t, id) => t.vals(id).value;
const cnt = (t, id) => Math.max(1, Math.round(t.vals(id).value));
const vertsOf = (t, id) => [...C.selVerts(t.ed.cage, { verts: t.ids(id, FV), edges: t.ids(id, FE), faces: t.ids(id, FF) })];
/** The picks with their mirror / circular images (a topology tool works on all of them, so the form stays symmetric). */
const withSym = (t, cage, id) => C.symExpand(cage, { verts: t.ids(id, FV), edges: t.ids(id, FE), faces: t.ids(id, FF) });

/** Plane + center rows for a primitive: the plane (default XY), the center on it (typed, or a click on the canvas). */
function placeRows(d, t) {
  t.plane = selRow(d, 'plane', 'Plane', ['plane', 'face'], 'Select a plane or flat face (a click elsewhere puts the center there)', false);
  t.plane.set([originPlaneItem('XY')]);
  t.cx = lengthRow(d, 'cx', 'Center X', '0 in');
  t.cy = lengthRow(d, 'cy', 'Center Y', '0 in');
}
async function resolvePlace(t) {
  const it = t.plane.items[0];
  const key = it ? (it.key || `${it.bodyId}:${it.i}`) : null;
  if (key !== t._planeKey) { t._planeKey = key; t._frame = await frameOf(t.app, it); }
}
function placeFrame(t) {
  const fr = t._frame || ORIGIN_PLANES.XY;
  return { ...fr, o: C.toWorld(fr, [num(t, 'cx'), num(t, 'cy'), 0]) };
}
/** A click on empty canvas puts the center there (on the plane). */
function clickCenter(info) {
  const fr = this._frame || ORIGIN_PLANES.XY;
  const p = this.app.vp.framePoint(info.x, info.y, fr);
  if (!p) return;
  const q = [p.x - fr.o[0], p.y - fr.o[1], p.z - fr.o[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  this.vals('cx').setExpr(this.app.fmtLen(dot(q, fr.x)));
  this.vals('cy').setExpr(this.app.fmtLen(dot(q, fr.y)));
}
/** A new shape added to the form (its symmetry kept when the form had none). */
function addShape(cage, shape) {
  if (!cage.f.length) return shape;
  const out = C.cloneCage(cage);
  const n = out.v.length;
  out.v.push(...shape.v);
  out.f.push(...shape.f.map((f) => f.map((i) => i + n)));
  out.crease.push(...shape.crease.map((k) => C.parseKey(k).map((i) => i + n)).map(([a, b]) => C.ek(a, b)));
  out.corners.push(...shape.corners.map((i) => i + n));
  if (out.mode === 'point') out.p = C.limitPoints(out);
  return out;
}
const SYM_NONE = [{ value: 'none', label: 'None' }, { value: 'mirror', label: 'Mirror' }];
const SYM_ROUND = [{ value: 'none', label: 'None' }, { value: 'circular', label: 'Circular' }];

// ------------------------------------------------------------------ CREATE
const PRIMS = [
  {
    id: 'form.box', label: 'Box', icon: 'form-box', tip: 'A box of faces: length, width and height, and how many faces along each.',
    rows(d) { lengthRow(d, 'l', 'Length', '4 in'); lengthRow(d, 'w', 'Width', '4 in'); lengthRow(d, 'h', 'Height', '4 in'); countRow(d, 'nl', 'Length Faces', 2); countRow(d, 'nw', 'Width Faces', 2); countRow(d, 'nh', 'Height Faces', 2); d.dropdown('sym', 'Symmetry', SYM_NONE, 'none'); d.check('sx', 'Length Symmetry', true); d.check('sy', 'Width Symmetry', false); d.check('sz', 'Height Symmetry', false); },
    make: (t, frame) => C.boxCage({ l: num(t, 'l'), w: num(t, 'w'), h: num(t, 'h'), nl: cnt(t, 'nl'), nw: cnt(t, 'nw'), nh: cnt(t, 'nh'), frame, sym: t.vals('sym').value === 'mirror' ? { x: t.vals('sx').value, y: t.vals('sy').value, z: t.vals('sz').value } : null }),
    layout: (t) => { const m = t.vals('sym').value === 'mirror'; for (const k of ['sx', 'sy', 'sz']) t.dlg.show(k, m); },
  },
  {
    id: 'form.plane', label: 'Plane', icon: 'form-plane', tip: 'A flat sheet of faces (an open form): length and width, and how many faces along each.',
    rows(d) { lengthRow(d, 'l', 'Length', '6 in'); lengthRow(d, 'w', 'Width', '4 in'); countRow(d, 'nl', 'Length Faces', 4); countRow(d, 'nw', 'Width Faces', 4); d.dropdown('sym', 'Symmetry', SYM_NONE, 'none'); d.check('sx', 'Length Symmetry', true); d.check('sy', 'Width Symmetry', false); },
    make: (t, frame) => C.planeCage({ l: num(t, 'l'), w: num(t, 'w'), nl: cnt(t, 'nl'), nw: cnt(t, 'nw'), frame, sym: t.vals('sym').value === 'mirror' ? { x: t.vals('sx').value, y: t.vals('sy').value } : null }),
    layout: (t) => { const m = t.vals('sym').value === 'mirror'; for (const k of ['sx', 'sy']) t.dlg.show(k, m); },
  },
  {
    id: 'form.cylinder', label: 'Cylinder', icon: 'form-cylinder', tip: 'A capped cylinder of faces: its diameter and height, faces round it and up it.',
    rows(d) { lengthRow(d, 'd', 'Diameter', '4 in'); lengthRow(d, 'h', 'Height', '4 in'); countRow(d, 'nd', 'Diameter Faces', 8); countRow(d, 'nh', 'Height Faces', 2); d.dropdown('sym', 'Symmetry', SYM_ROUND, 'none'); },
    make: (t, frame) => C.cylinderCage({ d: num(t, 'd'), h: num(t, 'h'), nd: cnt(t, 'nd'), nh: cnt(t, 'nh'), frame, sym: t.vals('sym').value === 'circular' }),
  },
  {
    id: 'form.sphere', label: 'Sphere', icon: 'form-sphere', tip: 'A ball of faces with a point at each pole: its diameter, faces round it (longitude) and pole to pole (latitude).',
    rows(d) { lengthRow(d, 'd', 'Diameter', '4 in'); countRow(d, 'nlong', 'Longitude Faces', 8); countRow(d, 'nlat', 'Latitude Faces', 4); d.dropdown('sym', 'Symmetry', SYM_ROUND, 'none'); },
    make: (t, frame) => C.sphereCage({ d: num(t, 'd'), nlong: Math.max(3, cnt(t, 'nlong')), nlat: Math.max(2, cnt(t, 'nlat')), frame, sym: t.vals('sym').value === 'circular' }),
  },
  {
    id: 'form.torus', label: 'Torus', icon: 'form-torus', tip: 'A ring of faces: Diameter 1 round the ring (to the tube\'s middle), Diameter 2 the tube across.',
    rows(d) { lengthRow(d, 'd1', 'Diameter 1', '6 in'); lengthRow(d, 'd2', 'Diameter 2', '2 in'); countRow(d, 'n1', 'Diameter Faces', 8); countRow(d, 'n2', 'Ring Faces', 6); d.dropdown('sym', 'Symmetry', SYM_ROUND, 'none'); },
    make: (t, frame) => C.torusCage({ d1: num(t, 'd1'), d2: num(t, 'd2'), n1: Math.max(3, cnt(t, 'n1')), n2: Math.max(3, cnt(t, 'n2')), frame, sym: t.vals('sym').value === 'circular' }),
    problem: (t) => (num(t, 'd2') >= num(t, 'd1') ? 'Diameter 2 (the tube) must be less than Diameter 1' : null),
  },
  {
    id: 'form.quadball', label: 'Quadball', icon: 'form-quadball', tip: 'A ball made of a box\'s faces (no poles): its diameter and the faces across each of its six sides.',
    rows(d) { lengthRow(d, 'd', 'Diameter', '4 in'); countRow(d, 'span', 'Span Faces', 2); d.dropdown('sym', 'Symmetry', SYM_NONE, 'none'); },
    make: (t, frame) => C.quadballCage({ d: num(t, 'd'), span: cnt(t, 'span'), frame, sym: t.vals('sym').value === 'mirror' }),
  },
];
function primTool(p) {
  return {
    id: p.id, label: p.label, icon: p.icon, undo: p.label,
    build(d, t) { placeRows(d, t); p.rows(d); d.info('Sizes are of the smooth surface. Pick a plane, or click where the center goes: the shape stands on the plane, the middle of its base there.'); if (p.layout) { d.onChange(() => p.layout(t)); p.layout(t); } },
    resolve: resolvePlace,
    problem: (t) => {
      for (const inp of t.dlg.inputs.values()) if (inp.type === 'value' && inp.kind === 'length' && !inp.id.startsWith('c') && !(inp.value > 0)) return `${inp.label} must be greater than zero`;
      return p.problem?.(t) || null;
    },
    compute(cage, t) { return addShape(cage, p.make(t, placeFrame(t))); },
    clickEmpty: clickCenter,
    itemOf: (it) => (it.kind === 'face' ? { ...it, p: it.p } : it),
  };
}

// Face: points clicked (on the plane, or onto vertices of the form) make faces of three or four sides
const FACE_TOOL = {
  id: 'form.face', label: 'Face', icon: 'form-face', undo: 'Face', clicksPoints: true,
  build(d, t) {
    t.plane = selRow(d, 'plane', 'Plane', ['plane', 'face'], 'Select the plane new points sit on', false);
    t.plane.set([originPlaneItem('XY')]);
    d.dropdown('sides', 'Number of Sides', [{ value: '4', label: 'Four Sides' }, { value: '3', label: 'Three Sides' }], '4');
    d.info('Click the corners of each face in turn: a click on a vertex of the form uses it, else the point is on the plane. Click the Plane box to pick another plane.');
    t.faces = []; t.pts = [];
    d.activateSelection(null); // clicks are corners until the Plane box is clicked
  },
  resolve: resolvePlace,
  compute(cage, t) {
    let c = cage;
    for (const pts of t.faces) c = C.addFace(c, pts);
    if (!t.faces.length) throw new Error(t.pts.length ? `${t.pts.length} of ${t.vals('sides').value} corners clicked` : 'Click the corners of a face');
    return c;
  },
  click(info) {
    if (this.dlg.activeSel) {
      // a plane picked: back to clicking corners
      const it = this.pickWith(this.dlg.activeSel.filter, info.x, info.y);
      if (it) { this.dlg.pickItem(it); this.dlg.activateSelection(null); }
      return true;
    }
    const v = this.ed.pickAt(info.x, info.y, new Set([FV]));
    let p = v ? C.handles(this.ed.cage)[v.i] : null;
    if (!p) { const q = this.app.vp.framePoint(info.x, info.y, this._frame || ORIGIN_PLANES.XY); if (!q) return true; p = [q.x, q.y, q.z]; }
    this.pts.push(p);
    if (this.pts.length >= +this.vals('sides').value) { this.faces.push(this.pts); this.pts = []; }
    drawPending(this);
    this.changed();
    return true;
  },
  cleanup(t) { t.pending?.parent?.remove(t.pending); if (t.pending) t.app.vp.disposeObject(t.pending); },
};
function drawPending(t) {
  if (t.pending) { t.pending.parent?.remove(t.pending); t.app.vp.disposeObject(t.pending); t.pending = null; }
  if (!t.pts.length) { t.app.vp.requestRender(); return; }
  const pos = [];
  for (let k = 0; k < t.pts.length; k++) pos.push(...t.pts[k], ...(t.pts[k + 1] || t.pts[k]));
  t.pending = t.app.vp.fatLines(pos, COLORS.newPart, 2, { depthTest: false, renderOrder: 9 });
  t.app.vp.groups.gizmo.add(t.pending);
  t.app.vp.requestRender();
}

// Extrude / Revolve / Sweep / Loft from sketch curves
const CURVES = ['sketchCurve', 'edge'];
const curveOf = (t, id) => joinPolylines(t.items(id).map((it) => polylineOf(t.app, it)));
const FROM_CURVES = [
  {
    id: 'form.extrude', label: 'Extrude', icon: 'form-extrude', tip: 'Sketch curves (or edges) pushed straight out into a strip of faces: an open form.',
    build(d) { selRow(d, 'curves', 'Profile', CURVES, 'Select sketch curves (or edges) in one chain'); lengthRow(d, 'dist', 'Distance', '2 in'); countRow(d, 'faces', 'Faces', 4); countRow(d, 'steps', 'Distance Faces', 1); },
    compute(cage, t) {
      const pl = curveOf(t, 'curves');
      if (!pl) throw new Error('Select sketch curves to extrude');
      const it = t.items('curves')[0];
      const n = it.kind === 'sketchCurve' ? t.app.regen.sketches.get(it.sketch)?.frame.n : null;
      const dir = n || [0, 0, 1];
      if (!num(t, 'dist')) throw new Error('Distance cannot be zero');
      return addShape(cage, C.extrudeCurve(pl, { dir, dist: num(t, 'dist'), faces: cnt(t, 'faces'), steps: cnt(t, 'steps') }));
    },
  },
  {
    id: 'form.revolve', label: 'Revolve', icon: 'form-revolve', tip: 'Sketch curves turned about an axis into a ring of faces.',
    build(d) { selRow(d, 'curves', 'Profile', CURVES, 'Select sketch curves (or edges) in one chain'); selRow(d, 'axis', 'Axis', ['axis', 'sketchCurve', 'edge'], 'Select the axis (an origin axis, a sketch line or a straight edge)', false); d.value('angle', 'Angle', { kind: 'angle', expr: '360 deg' }); countRow(d, 'faces', 'Faces', 4); countRow(d, 'steps', 'Revolve Faces', 8); },
    compute(cage, t) {
      const pl = curveOf(t, 'curves');
      const ax = axisOf(t.app, t.items('axis')[0]);
      if (!pl) throw new Error('Select sketch curves to revolve');
      if (!ax) throw new Error('Select the axis to turn about');
      return addShape(cage, C.revolveCurve(pl, { o: ax.o, d: ax.d, angle: num(t, 'angle') * deg, faces: cnt(t, 'faces'), steps: Math.max(3, cnt(t, 'steps')) }));
    },
  },
  {
    id: 'form.sweep', label: 'Sweep', icon: 'form-sweep', tip: 'A profile curve carried along a path into a tube or strip of faces.',
    build(d) { selRow(d, 'curves', 'Profile', CURVES, 'Select the profile (sketch curves in one chain)'); selRow(d, 'path', 'Path', CURVES, 'Select the path (sketch curves or edges in one chain)'); countRow(d, 'faces', 'Faces', 4); countRow(d, 'steps', 'Path Faces', 6); },
    compute(cage, t) {
      const pl = curveOf(t, 'curves'), path = curveOf(t, 'path');
      if (!pl || !path) throw new Error('Select a profile and a path');
      return addShape(cage, C.sweepCurve(pl, path, { faces: cnt(t, 'faces'), steps: cnt(t, 'steps') }));
    },
  },
  {
    id: 'form.loft', label: 'Loft', icon: 'form-loft', tip: 'Faces through two or more curves in the order picked: each curve a section.',
    build(d) { selRow(d, 'curves', 'Profiles', CURVES, 'Select two or more curves, one a section, in order'); countRow(d, 'faces', 'Faces', 4); countRow(d, 'steps', 'Faces Between', 2); },
    compute(cage, t) {
      const secs = t.items('curves').map((it) => polylineOf(t.app, it)).filter(Boolean);
      return addShape(cage, C.loftCurves(secs, { faces: cnt(t, 'faces'), steps: cnt(t, 'steps') }));
    },
  },
];

// ------------------------------------------------------------------ MODIFY
const ENTS = [FV, FE, FF];
const SOFT_TYPES = [{ value: 'smooth', label: 'Smooth' }, { value: 'linear', label: 'Linear' }];
/** Edit Form: the handle on the picked vertices, edges and faces; typed moves, turns and a scale; soft falloff; Alt-drag pulls new faces out. */
const EDIT_FORM = {
  id: 'form.edit', label: 'Edit Form', icon: 'form-edit', undo: 'Edit Form',
  build(d, t) {
    selRow(d, 'ents', 'Entities', ENTS, 'Select vertices, edges or faces to move');
    lengthRow(d, 'dx', 'X Distance', '0 in'); lengthRow(d, 'dy', 'Y Distance', '0 in'); lengthRow(d, 'dz', 'Z Distance', '0 in');
    d.value('ax', 'X Angle', { kind: 'angle', expr: '0 deg' }); d.value('ay', 'Y Angle', { kind: 'angle', expr: '0 deg' }); d.value('az', 'Z Angle', { kind: 'angle', expr: '0 deg' });
    d.value('s', 'Scale', { kind: 'scalar', expr: '1' });
    d.check('soft', 'Soft Modification', false);
    lengthRow(d, 'falloff', 'Falloff Distance', '1 in');
    d.dropdown('falloffType', 'Falloff Type', SOFT_TYPES, 'smooth');
    d.info('Drag the arrows, squares or turn dots. Hold Alt as you start to drag to pull new faces out of the picked faces or open edges.');
    t.extruded = null;
    const layout = () => { t.dlg.show('falloff', t.vals('soft').value); t.dlg.show('falloffType', t.vals('soft').value); };
    d.onChange((id) => { layout(); if (id === 'ents') { t.extruded = null; placeTriad(t); } });
    layout();
  },
  afterStart() { placeTriad(this); },
  problem: (t) => (num(t, 's') > 0 ? null : 'Scale must be greater than zero'),
  compute(cage, t) {
    const base = t.extruded?.cage || cage;
    const ids = t.extruded?.verts || vertsOf(t, 'ents');
    if (!ids.length) throw new Error('Select vertices, edges or faces to move');
    const H = C.handles(base);
    const c = ids.reduce((s, i) => s.map((v, k) => v + H[i][k] / ids.length), [0, 0, 0]);
    const s = num(t, 's'), ax = num(t, 'ax') * deg, ay = num(t, 'ay') * deg, az = num(t, 'az') * deg;
    const d = [num(t, 'dx'), num(t, 'dy'), num(t, 'dz')];
    const xf = (p) => {
      let q = C.scaleBy(c, s)(p);
      if (ax) q = C.turnBy(c, [1, 0, 0], ax)(q);
      if (ay) q = C.turnBy(c, [0, 1, 0], ay)(q);
      if (az) q = C.turnBy(c, [0, 0, 1], az)(q);
      return [q[0] + d[0], q[1] + d[1], q[2] + d[2]];
    };
    const soft = t.vals('soft').value ? { radius: num(t, 'falloff'), type: t.vals('falloffType').value } : null;
    const out = C.transformVerts(base, ids, xf, soft);
    return { cage: out, select: t.extruded ? { faces: t.ids('ents', FF) } : null };
  },
  pointerDownExtra(info) {
    // Alt held as a drag starts: the picked faces (else open edges) pulled out first, the drag then moves the new ones
    if (!info.alt || this.extruded) return;
    const faces = this.ids('ents', FF), edges = this.ids('ents', FE);
    try {
      this.extruded = faces.length ? C.extrudeFaces(this.ed.cage, faces) : C.extrudeEdges(this.ed.cage, edges);
    } catch (e) { this.dlg.message(e.message, 'error'); }
  },
  cleanup(t) { t.extruded = null; },
};
/** The handle at the middle of what is picked (world axes); its drags write the dialog's fields. */
function placeTriad(t) {
  for (const m of t.manips) m.dispose();
  t.manips = [];
  const c = t.ed.selCenter(vertsOf(t, 'ents'));
  if (!c) return;
  const base = {};
  const fields = ['dx', 'dy', 'dz'], angles = ['ax', 'ay', 'az'];
  const m = new TriadManip(t.app, {
    frame: { o: c },
    onStart: () => { for (const k of [...fields, ...angles]) base[k] = t.vals(k).value; },
    onDrag: (h, v, info) => {
      const L = (x) => (info?.shift ? x : Math.round(x * 16) / 16);
      if (h.kind === 'axis') t.vals(fields[h.axes[0]]).setExpr(t.app.fmtLen(L(base[fields[h.axes[0]]] + v[0])));
      else if (h.kind === 'plane') h.axes.forEach((k, q) => t.vals(fields[k]).setExpr(t.app.fmtLen(L(base[fields[k]] + v[q]))));
      else if (h.kind === 'ring') { const k = h.axes[0]; const a = base[angles[k]] + (info?.shift ? v[0] : Math.round(v[0])); t.vals(angles[k]).setExpr(`${Math.round(a * 100) / 100} deg`); }
      else fields.forEach((k, q) => t.vals(k).setExpr(t.app.fmtLen(L(base[k] + v[q]))));
      const moved = [0, 1, 2].map((k) => t.vals(fields[k]).value);
      m.set({ o: c.map((x, k) => x + moved[k]) });
    },
  });
  t.manips.push(m);
}

const SIMPLE = (o) => ({ ...o });
const MODIFY_TOOLS = [
  EDIT_FORM,
  SIMPLE({
    id: 'form.insertEdge', label: 'Insert Edge', icon: 'form-insert-edge', tip: 'A new edge loop across the faces beside an edge, all the way round its ring.',
    build(d) { selRow(d, 'edges', 'Edges', [FE], 'Select an edge to insert a loop beside'); d.value('t', 'Insert Location', { kind: 'scalar', expr: '0.5' }); d.info('Insert Location runs from 0 (at the edge) to 1 (at the next edge across).'); },
    compute: (cage, t) => C.insertEdge(cage, withSym(t, cage, 'edges').edges, num(t, 't')),
  }),
  SIMPLE({
    id: 'form.subdivide', label: 'Subdivide', icon: 'form-subdivide', tip: 'Faces cut into smaller faces: Simple cuts the picked faces in four; Exact makes the whole form one step finer without changing its shape.',
    build(d) { selRow(d, 'faces', 'Faces', [FF], 'Select faces to subdivide'); d.dropdown('mode', 'Subdivide Mode', [{ value: 'simple', label: 'Simple' }, { value: 'exact', label: 'Exact (whole form)' }], 'simple'); },
    problem: (t) => (t.vals('mode').value === 'simple' && !t.items('faces').length ? 'Select faces to subdivide' : null),
    compute: (cage, t) => C.subdivideFaces(cage, withSym(t, cage, 'faces').faces, t.vals('mode').value),
  }),
  SIMPLE({
    id: 'form.insertPoint', label: 'Insert Point', icon: 'form-insert-point', tip: 'Points clicked on edges, joined in order by new edges across the faces between them.',
    build(d) { selRow(d, 'pts', 'Points', [FE, FV], 'Select points on edges (or vertices) of one face, in order', true, { noSeed: true }); },
    itemOf: (it) => (it.kind === FE ? { kind: 'fpoint', i: `${it.i}@${it.t.toFixed(4)}`, edge: it.i, t: Math.min(0.95, Math.max(0.05, it.t)) } : { kind: 'fpoint', i: `v${it.i}`, vertex: it.i }),
    compute: (cage, t) => C.insertPoints(cage, t.items('pts').map((p) => (p.edge ? { edge: p.edge, t: p.t } : { vertex: p.vertex }))),
  }),
  SIMPLE({
    id: 'form.bridge', label: 'Bridge', icon: 'form-bridge', tip: 'Two runs of open edges (or two patches of faces, taken out first) joined by faces.',
    build(d) { selRow(d, 'a', 'Side One', [FE, FF], 'Select the first run of open edges (or faces)'); selRow(d, 'b', 'Side Two', [FE, FF], 'Select the second run of open edges (or faces)', true, { noSeed: true }); countRow(d, 'seg', 'Faces', 1); },
    compute: (cage, t) => C.bridge(cage, { edges: t.ids('a', FE), faces: t.ids('a', FF) }, { edges: t.ids('b', FE), faces: t.ids('b', FF) }, cnt(t, 'seg')),
  }),
  SIMPLE({
    id: 'form.fillHole', label: 'Fill Hole', icon: 'form-fill-hole', tip: 'The hole round an open edge closed: Fill Star (four-sided faces to a new center point) or Collapse (one face).',
    build(d) { selRow(d, 'edge', 'Hole Edge', [FE], 'Select an open edge of the hole', false); d.dropdown('mode', 'Fill Hole Mode', [{ value: 'star', label: 'Fill Star' }, { value: 'collapse', label: 'Collapse' }], 'star'); },
    compute: (cage, t) => {
      let c = cage;
      const keys = withSym(t, cage, 'edge').edges;
      const done = new Set();
      for (const k of keys) { if (done.has(k)) continue; const loop = C.borderLoop(c, k); loop.forEach((x) => done.add(x)); c = C.fillHole(c, k, t.vals('mode').value); }
      return c;
    },
  }),
  SIMPLE({
    id: 'form.weld', label: 'Weld Vertices', icon: 'form-weld', tip: 'Vertices made one: at their middle, onto the last one picked, or every two within a tolerance.',
    build(d) { selRow(d, 'verts', 'Vertices', [FV], 'Select the vertices to weld'); d.dropdown('mode', 'Weld Mode', [{ value: 'midpoint', label: 'Vertex to Midpoint' }, { value: 'vertex', label: 'Vertex to Vertex' }, { value: 'tolerance', label: 'Weld Within Tolerance' }], 'midpoint'); lengthRow(d, 'tol', 'Tolerance', '0.05 in'); d.onChange(() => d.show('tol', d.get('mode').value === 'tolerance')); d.show('tol', false); },
    compute: (cage, t) => C.weldVertices(cage, t.ids('verts', FV), t.vals('mode').value, num(t, 'tol')),
  }),
  SIMPLE({
    id: 'form.unweld', label: 'Unweld Edges', icon: 'form-unweld', tip: 'Edges cut open: the faces each side get vertices of their own along them.',
    build(d) { selRow(d, 'edges', 'Edges', [FE], 'Select the edges to unweld'); },
    compute: (cage, t) => C.unweldEdges(cage, withSym(t, cage, 'edges').edges),
  }),
  SIMPLE({
    id: 'form.crease', label: 'Crease', icon: 'form-crease', tip: 'Edges made sharp (vertices: sharp points); the smooth surface creases along them.',
    build(d) { selRow(d, 'ents', 'Entities', [FE, FV], 'Select edges (or vertices) to crease'); },
    compute: (cage, t) => { const s = withSym(t, cage, 'ents'); return C.setCrease(cage, { edges: s.edges, verts: s.verts }, true); },
  }),
  SIMPLE({
    id: 'form.uncrease', label: 'Uncrease', icon: 'form-uncrease', tip: 'Creased edges and vertices made smooth again.',
    build(d) { selRow(d, 'ents', 'Entities', [FE, FV], 'Select creased edges (or vertices) to make smooth'); },
    compute: (cage, t) => { const s = withSym(t, cage, 'ents'); return C.setCrease(cage, { edges: s.edges, verts: s.verts }, false); },
  }),
  SIMPLE({
    id: 'form.bevel', label: 'Bevel Edge', icon: 'form-bevel', tip: 'Edges opened into a strip of faces either side of where they were: a firmer, rounded edge.',
    build(d) { selRow(d, 'edges', 'Edges', [FE], 'Select edges (in chains) to bevel'); d.value('t', 'Bevel Location', { kind: 'scalar', expr: '0.25' }); countRow(d, 'seg', 'Segments', 1); },
    compute: (cage, t) => C.bevelEdges(cage, withSym(t, cage, 'edges').edges, num(t, 't'), cnt(t, 'seg')),
  }),
  SIMPLE({
    id: 'form.slide', label: 'Slide Edge', icon: 'form-slide', tip: 'Edges slid across the faces beside them, toward the next edges one side or the other.',
    build(d) { selRow(d, 'edges', 'Edges', [FE], 'Select edges to slide'); d.value('s', 'Slide', { kind: 'scalar', expr: '0.25' }); d.info('Slide runs from -1 (to the next edges one side) to 1 (the other side).'); },
    compute: (cage, t) => C.slideEdges(cage, t.ids('edges', FE), num(t, 's')),
  }),
  SIMPLE({
    id: 'form.pull', label: 'Pull', icon: 'form-pull', tip: 'Vertices pulled onto a body: the control points onto it, or the surface\'s points onto it.',
    build(d) { selRow(d, 'ents', 'Entities', ENTS, 'Select vertices or faces to pull'); selRow(d, 'target', 'Target Body', ['body', 'face'], 'Select the body to pull onto', false, { noSeed: true }); d.dropdown('mode', 'Pull Type', [{ value: 'vertex', label: 'Control Points' }, { value: 'surface', label: 'Surface Points' }], 'vertex'); },
    compute: (cage, t) => {
      const tg = t.items('target')[0];
      if (!tg) throw new Error('Select the body to pull onto');
      return C.pullTo(cage, vertsOf(t, 'ents'), closestOn(t.app, tg.bodyId), t.vals('mode').value);
    },
  }),
  SIMPLE({
    id: 'form.flatten', label: 'Flatten', icon: 'form-flatten', tip: 'Vertices put on one plane: the one picked, or the one that fits them best.',
    build(d) { selRow(d, 'ents', 'Entities', ENTS, 'Select vertices or faces to flatten'); selRow(d, 'plane', 'Plane', ['plane', 'face'], 'Select a plane to flatten onto (optional)', false, { min: 0, noSeed: true }); },
    resolve: async (t) => { const it = t.items('plane')[0]; t._frame = it ? await frameOf(t.app, it) : null; },
    compute: (cage, t) => C.flatten(cage, vertsOf(t, 'ents'), t._frame ? { o: t._frame.o, n: t._frame.n } : null),
  }),
  SIMPLE({
    id: 'form.match', label: 'Match', icon: 'form-match', tip: 'A run of open edges laid onto a sketch curve or an edge (its points spread along it).',
    build(d) { selRow(d, 'edges', 'Form Edges', [FE], 'Select a run of open edges'); selRow(d, 'target', 'Target', CURVES, 'Select the curves or edges to match to', true, { noSeed: true }); d.info('Matches the position of the edges; the faces beside them follow.'); },
    compute: (cage, t) => C.matchTo(cage, t.ids('edges', FE), curveOf(t, 'target')),
  }),
  SIMPLE({
    id: 'form.interpolate', label: 'Interpolate', icon: 'form-interpolate', tip: 'Points: the surface passes through the vertices shown (they sit on it, and moving one moves the surface there). Control Points: back to the frame of control points.',
    build(d, t) { d.dropdown('mode', 'Interpolation Type', [{ value: 'point', label: 'Points (on the surface)' }, { value: 'control', label: 'Control Points' }], t.ed.cage.mode === 'point' ? 'control' : 'point'); },
    compute: (cage, t) => C.setMode(cage, t.vals('mode').value),
  }),
  SIMPLE({
    id: 'form.thicken', label: 'Thicken', icon: 'form-thicken', tip: 'An open form given a thickness: a copy along its normals, joined round its open edges.',
    build(d) { lengthRow(d, 't', 'Thickness', '1/4 in'); d.dropdown('type', 'Thickness Type', [{ value: 'sharp', label: 'Sharp' }, { value: 'soft', label: 'Soft' }], 'sharp'); d.dropdown('dir', 'Direction', [{ value: 'out', label: 'Outside' }, { value: 'in', label: 'Inside' }, { value: 'both', label: 'Both Sides' }], 'out'); },
    compute: (cage, t) => C.thicken(cage, num(t, 't'), { dir: t.vals('dir').value, type: t.vals('type').value }),
  }),
  SIMPLE({
    id: 'form.freeze', label: 'Freeze', icon: 'form-freeze', tip: 'Vertices Edit Form and soft moves leave where they are (drawn orange).',
    build(d) { selRow(d, 'ents', 'Entities', ENTS, 'Select vertices, edges or faces to freeze'); },
    compute: (cage, t) => C.setFrozen(cage, vertsOf(t, 'ents'), true),
  }),
  SIMPLE({
    id: 'form.unfreeze', label: 'Unfreeze', icon: 'form-unfreeze', tip: 'Frozen vertices free to move again.',
    build(d) { selRow(d, 'ents', 'Entities', ENTS, 'Select frozen vertices (or faces) to unfreeze'); },
    compute: (cage, t) => C.setFrozen(cage, vertsOf(t, 'ents'), false),
  }),
];
/** The nearest point of a body (its displayed triangles). */
export function closestOn(app, bodyId) {
  const b = app.vp.bodies.get(bodyId);
  if (!b) throw new Error('The target body is not shown');
  const P = b.data.positions, I = b.data.indices;
  const tri = new THREE.Triangle(), a = new THREE.Vector3(), bb = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Vector3(), best = new THREE.Vector3();
  return (p) => {
    const x = new THREE.Vector3(p[0], p[1], p[2]);
    let bd = Infinity;
    for (let t = 0; t < I.length; t += 3) {
      a.fromArray(P, I[t] * 3); bb.fromArray(P, I[t + 1] * 3); c.fromArray(P, I[t + 2] * 3);
      tri.set(a, bb, c).closestPointToPoint(x, q);
      const d = q.distanceToSquared(x);
      if (d < bd) { bd = d; best.copy(q); }
    }
    return best.toArray();
  };
}

// ------------------------------------------------------------------ SYMMETRY
const SYM_TOOLS = [
  {
    id: 'form.mirrorInternal', label: 'Mirror - Internal', icon: 'form-mirror', undo: 'Mirror - Internal', tip: 'Symmetry set on a form that is already the same both sides of a plane: from now on a change on one side is made on the other.',
    build(d) { selRow(d, 'plane', 'Mirror Plane', ['plane', 'face'], 'Select the plane the form is symmetric about', false, { noSeed: true }); },
    resolve: async (t) => { t._frame = await frameOf(t.app, t.items('plane')[0]); },
    compute(cage, t) {
      if (!t._frame) throw new Error('Select the mirror plane');
      const { cage: c, off } = C.setSymmetry(cage, { kind: 'mirror', planes: [...(cage.sym?.kind === 'mirror' ? cage.sym.planes : []), { o: t._frame.o, n: t._frame.n }] });
      t.off = off;
      return c;
    },
    note: (t) => (t.off ? `${t.off} vertices have no mirror image: they move alone` : ''),
  },
  {
    id: 'form.circularInternal', label: 'Circular - Internal', icon: 'form-circular', undo: 'Circular - Internal', tip: 'Symmetry round an axis set on a form that already repeats round it: a change to one segment is made to every one.',
    build(d) { selRow(d, 'axis', 'Axis', ['axis', 'sketchCurve', 'edge'], 'Select the axis the form repeats round', false, { noSeed: true }); countRow(d, 'n', 'Symmetry Count', 8); },
    compute(cage, t) {
      const ax = axisOf(t.app, t.items('axis')[0]);
      if (!ax) throw new Error('Select the axis');
      const { cage: c, off } = C.setSymmetry(cage, { kind: 'circular', o: ax.o, d: ax.d, n: Math.max(2, cnt(t, 'n')) });
      t.off = off;
      return c;
    },
    note: (t) => (t.off ? `${t.off} vertices have no copy round the axis: they move alone` : ''),
  },
  {
    id: 'form.mirrorDuplicate', label: 'Mirror - Duplicate', icon: 'form-mirror-dup', undo: 'Mirror - Duplicate', tip: 'The form copied mirrored across a plane, joined to it where it touches the plane, and kept symmetric.',
    build(d) { selRow(d, 'plane', 'Mirror Plane', ['plane', 'face'], 'Select the plane to mirror across', false, { noSeed: true }); },
    resolve: async (t) => { t._frame = await frameOf(t.app, t.items('plane')[0]); },
    compute(cage, t) { if (!t._frame) throw new Error('Select the mirror plane'); return C.mirrorDuplicate(cage, { o: t._frame.o, n: t._frame.n }); },
  },
  {
    id: 'form.circularDuplicate', label: 'Circular - Duplicate', icon: 'form-circular-dup', undo: 'Circular - Duplicate', tip: 'Copies of the form round an axis, joined where they touch, and kept symmetric.',
    build(d) { selRow(d, 'axis', 'Axis', ['axis', 'sketchCurve', 'edge'], 'Select the axis to copy round', false, { noSeed: true }); countRow(d, 'n', 'Quantity', 4); },
    compute(cage, t) { const ax = axisOf(t.app, t.items('axis')[0]); if (!ax) throw new Error('Select the axis'); return C.circularDuplicate(cage, ax.o, ax.d, cnt(t, 'n')); },
  },
];

// ------------------------------------------------------------------ UTILITIES
const UTIL_TOOLS = [
  {
    id: 'form.makeUniform', label: 'Make Uniform', icon: 'form-uniform', undo: 'Make Uniform', tip: 'Vertices spread evenly over the shape (open edges, creases and frozen vertices stay).',
    build(d) { selRow(d, 'ents', 'Entities', ENTS, 'Select vertices or faces to even out (none: the whole form)', true, { min: 0 }); countRow(d, 'n', 'Passes', 5); },
    compute: (cage, t) => { const v = vertsOf(t, 'ents'); return C.makeUniform(cage, cnt(t, 'n'), v.length ? v : null); },
  },
  {
    id: 'form.accuracy', label: 'Convert Accuracy', icon: 'form-accuracy', undo: 'Convert Accuracy', tip: 'How closely Finish Form\'s body follows the smooth surface: Standard (one patch a face), Fine (four), Finest (sixteen). Shows the last conversion\'s time and largest distance.',
    build(d, t) {
      d.dropdown('acc', 'Accuracy', [{ value: 'standard', label: 'Standard (one patch a face)' }, { value: 'fine', label: 'Fine (four patches a face)' }, { value: 'finest', label: 'Finest (sixteen a face)' }], t.ed.accuracy || 'standard');
      const st = t.ed.lastStats;
      d.info(st ? `Last conversion: ${st.patches} patches in ${st.ms} ms, within ${t.app.fmtDec(st.maxDev, 4)} of the smooth surface.` : 'Finish Form reports the conversion time and how close the body is to the smooth surface.');
    },
    compute(cage, t) { t.acc = t.vals('acc').value; return cage; },
    async okOverride(t) { t.ed.accuracy = t.acc; },
  },
];

// ------------------------------------------------------------------ commands
const tool = (spec, extra = {}) => ({
  id: spec.id, label: spec.label, icon: spec.icon, tip: spec.tip, context: 'form', enabled: inForm, reason: (app) => (inForm(app) ? null : REASON), ...extra,
  run: async (app) => {
    const t = new FormTool(app, spec);
    if (spec.okOverride) t.ok = async function () { await this.changed(); await spec.okOverride.call(this, this); this.cleanup(); };
    await t.start();
  },
});
const act = (id, label, icon, tip, fn, extra = {}) => ({
  id, label, icon, tip, context: 'form', enabled: inForm, noRepeat: true, reason: (app) => (inForm(app) ? null : REASON), ...extra,
  run: (app) => { try { fn(app, app.form); } catch (e) { toast(e.message, 'warn'); } app.updateHint(); },
});
const applyNow = (label, fn) => (app, ed) => { const c = fn(ed.cage, ed); ed.apply(label, c.cage || c); };

export const FORM_COMMANDS = [
  ...PRIMS.map((p) => tool(primTool(p))),
  tool(FACE_TOOL, { tip: 'Faces drawn point by point: click three or four corners for each face.' }),
  ...FROM_CURVES.map((s) => tool(s)),
  tool(EDIT_FORM, { tip: 'Move, turn or scale the picked vertices, edges and faces with the handle or typed values; soft modification takes the vertices round them along; Alt-drag pulls new faces out.' }),
  ...MODIFY_TOOLS.slice(1).map((s) => tool(s)),
  act('form.delete', 'Delete', 'delete', 'Take the picked faces (and the faces on picked edges and vertices) out of the form.', applyNow('Delete', (c, ed) => C.deleteParts(c, C.symExpand(c, ed.selList())))),
  ...SYM_TOOLS.map((s) => tool(s)),
  act('form.clearSym', 'Clear Symmetry', 'form-sym-clear', 'The form\'s symmetry taken off: each side moves on its own from now on.', applyNow('Clear Symmetry', (c) => { if (!c.sym) throw new Error('The form has no symmetry'); return C.clearSymmetry(c); })),
  {
    id: 'form.display', label: 'Display Mode', icon: 'form-display', context: 'form', enabled: inForm, noRepeat: true, reason: (app) => (inForm(app) ? null : REASON),
    tip: 'Box Display (the cage\'s flat faces), Control Frame Display (the smooth surface with the cage) or Smooth Display (the smooth surface alone): Alt+1, Alt+2, Alt+3.',
    run: (app, args) => {
      if (args?.mode) { app.form.setDisplay(args.mode); return; }
      const r = app.pointerClient?.() || { x: 300, y: 120 };
      showMenu(DISPLAY_MODES.map((m) => ({ label: m.label, keyLabel: m.key, checked: () => app.form?.display === m.value, action: () => app.form.setDisplay(m.value) })), { x: r.x, y: r.y });
    },
  },
  act('form.repair', 'Repair Body', 'form-repair', 'Vertices on top of each other welded, faces of no area and repeated faces taken out, faces turned one way.', (app, ed) => {
    const r = C.repairCage(ed.cage);
    ed.apply('Repair Body', r.cage);
    toast(r.welded || r.flipped ? `Repaired: ${r.welded} vertices welded, ${r.flipped} faces turned` : 'Nothing to repair', 'info', 3000);
  }),
  tool(UTIL_TOOLS[0]),
  act('form.makeQuads', 'Make Quads', 'form-quads', 'Pairs of three-sided faces side by side joined into four-sided faces.', (app, ed) => {
    const r = C.makeQuads(ed.cage);
    if (!r.joined) throw new Error('No two three-sided faces side by side to join');
    ed.apply('Make Quads', r.cage);
    toast(`${r.joined} pairs joined into four-sided faces`, 'info', 3000);
  }),
  tool(UTIL_TOOLS[1]),
  // SELECT
  act('form.selLoop', 'Select Loop', 'form-sel-loop', 'The picked edges\' loops (and the picked faces\' rows). Double-click an edge does the same.', (app, ed) => ed.selectLoop()),
  act('form.selRing', 'Select Ring', 'form-sel-ring', 'The edges across the faces beside each picked edge, all the way round.', (app, ed) => ed.selectRing()),
  act('form.grow', 'Grow Selection', 'form-sel-grow', 'What touches the picked vertices, edges or faces added to them.', (app, ed) => ed.grow()),
  act('form.shrink', 'Shrink Selection', 'form-sel-shrink', 'The border of the picked vertices, edges or faces taken off.', (app, ed) => ed.shrink()),
  act('form.selAll', 'Select All', 'form-sel-all', 'Every vertex of the form (or every edge or face, with that selection filter).', (app, ed) => ed.selectAll()),
  {
    id: 'form.filter', label: 'Selection Filter', icon: 'form-sel-filter', context: 'form', enabled: inForm, noRepeat: true, reason: (app) => (inForm(app) ? null : REASON),
    tip: 'What a click or a box picks in the form: everything, or only vertices, edges or faces.',
    run: (app) => {
      const r = app.pointerClient?.() || { x: 300, y: 120 };
      showMenu([['all', 'All'], ['vert', 'Vertices'], ['edge', 'Edges'], ['face', 'Faces']].map(([v, l]) => ({ label: l, checked: () => app.form?.filter === v, action: () => app.form.setFilter(v) })), { x: r.x, y: r.y });
    },
  },
];

export const FORM_TAB = {
  id: 'form', label: 'FORM', contextual: true, groups: [
    { label: 'CREATE', buttons: ['form.box', 'form.cylinder', 'form.sphere', 'form.face', 'form.extrude'], menu: ['form.box', 'form.plane', 'form.cylinder', 'form.sphere', 'form.torus', 'form.quadball', '-', 'form.face', 'form.extrude', 'form.revolve', 'form.sweep', 'form.loft'] },
    { label: 'MODIFY', buttons: ['form.edit', 'form.insertEdge', 'form.subdivide', 'form.crease'], menu: ['form.edit', 'form.insertEdge', 'form.subdivide', 'form.insertPoint', '-', 'form.bridge', 'form.fillHole', 'form.weld', 'form.unweld', '-', 'form.crease', 'form.uncrease', 'form.bevel', 'form.slide', '-', 'form.pull', 'form.flatten', 'form.match', 'form.interpolate', 'form.thicken', '-', 'form.freeze', 'form.unfreeze', 'form.delete'] },
    { label: 'SYMMETRY', buttons: ['form.mirrorInternal'], menu: ['form.mirrorInternal', 'form.circularInternal', 'form.mirrorDuplicate', 'form.circularDuplicate', '-', 'form.clearSym'] },
    { label: 'UTILITIES', buttons: ['form.display'], menu: ['form.display', '-', 'form.repair', 'form.makeUniform', 'form.makeQuads', '-', 'form.accuracy'] },
    { label: 'SELECT', buttons: ['form.selLoop'], menu: ['form.selLoop', 'form.selRing', 'form.grow', 'form.shrink', 'form.selAll', '-', 'form.filter'] },
    { label: 'FINISH', buttons: ['form.finish'] },
  ],
};
export { EDIT_FORM, PRIMS, MODIFY_TOOLS, SYM_TOOLS, FROM_CURVES };
