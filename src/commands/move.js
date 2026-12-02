// Move/Copy: the picked bodies — and everything anchored to them — moved, turned or copied. Five move
// types in an icon row: Free Move (the handle: arrows, flat squares, turn dots, the centre ball, Set Pivot),
// Translate (X / Y / Z), Rotate (about an axis), Point to Point and Point to Position. Drags land on 1/16" and whole
// degrees (Shift: free). The fields hold the move; the handle and the drawn preview follow them, and a drag writes
// them. One timeline feature ('move'); moves saved before 0.8 (distances + an optional axis turn) open as the type
// that does the same.
import * as THREE from 'three';
import { FeatureCommand, pickSketchPoint, inputError, restorePicks, restoreStored } from './feature.js';
import { axisRef, axisRefQuick, axisItem } from './solid.js';
import { TriadManip } from '../view/manipulators.js';
import { pick } from '../view/picking.js';
import { normalizeItem } from '../app/App.js';
import { h, iconEl } from '../ui/dom.js';
import { resolveAxis } from '../doc/resolve.js';
import { MOVE_TYPES } from './movetypes.js';
import { handleHud, refreshHandleHud } from '../ui/handlehud.js';
import {
  IDENTITY, mulMat, translation, rotation, invertRigid, isIdentity, freeMoveMatrix, freeMoveFields, movePivot, squarePivot,
} from '../kernel/xform.js';

// the five types (shared with Move/Copy in a sketch, src/sketch/movecopy.js)
export { MOVE_TYPES };
// a point: a corner, the center of a round edge, a sketch point or the origin
const POINT_FILTER = new Set(['vertex', 'edge', 'sketchPoint', 'point']);
const PIVOT_HINT = 'Select a corner, hole, edge or face, or drag; then ✓';
const LEN_STEP = 1 / 16;   // drags land lengths on 1/16" (Shift: free), as ArrowManip's
const snapTo = (v, step) => (step ? Math.round(v / step) * step : v);
/** a - b as the shortest turn, in (-180, 180]. */
const angDiff = (a, b) => { let x = (a - b) % 360; if (x > 180) x -= 360; if (x <= -180) x += 360; return x; };
const ROWS = {
  free: ['dx', 'dy', 'dz', 'ax', 'ay', 'az'],
  translate: ['dx', 'dy', 'dz'],
  rotate: ['axis', 'angle'],
  p2p: ['from', 'to'],
  p2pos: ['from', 'px', 'py', 'pz'],
};
const ALL_ROWS = ['direction', 'dirAxis', 'dist', 'dx', 'dy', 'dz', 'ax', 'ay', 'az', 'axis', 'angle', 'from', 'to', 'px', 'py', 'pz'];
// Translate's Direction: the design's X / Y / Z, the component's own (as it is turned now), or an edge or
// axis picked with one Distance along it
const DIRECTIONS = [{ value: 'design', label: 'Design XYZ' }, { value: 'comp', label: 'Component XYZ' }, { value: 'pick', label: 'Pick Direction' }];
const WORLD_AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
// Move Object: Components, Bodies, Faces (#86: the kernel's moveface.js); Sketch Objects is Move/Copy
// inside a sketch (src/sketch/movecopy.js)
const MOVE_OBJECTS = [{ value: 'comps', label: 'Components' }, { value: 'bodies', label: 'Bodies' }, { value: 'faces', label: 'Faces' }];
/** A face as the Faces box holds it (a saved ref keeps its signature; a pick its body and index). */
const faceItem = (r) => ({ ...r, kind: 'face', bodyId: r.body ?? r.bodyId });
/** A component as a selection item. */
const compItem = (id) => ({ kind: 'comp', comp: id, key: `comp:${id}` });

const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
};

/** The points of an edge's display polyline (segment pairs -> a point list). */
export function edgePoints(data, ei) {
  const s = data.edgeRanges[ei * 2], c = data.edgeRanges[ei * 2 + 1];
  if (s < 0 || !c) return [];
  const ep = data.edgePositions, out = [];
  for (let k = s; k < s + c; k += 2) out.push([ep[k * 3], ep[k * 3 + 1], ep[k * 3 + 2]]);
  const k = s + c - 1;
  out.push([ep[k * 3], ep[k * 3 + 1], ep[k * 3 + 2]]);
  return out;
}

/** Center, axis and radius of a round edge (full circle or arc) from its display points; null for other edges. */
export function circleOf(pts) {
  if (pts.length < 4) return null;
  const n = pts.length - 1;
  const A = pts[0], B = pts[Math.round(n / 3)], C = pts[Math.round((2 * n) / 3)];
  const a = V.sub(A, C), b = V.sub(B, C), axb = V.cross(a, b);
  const l2 = V.dot(axb, axb);
  if (l2 < 1e-18) return null;
  const c = V.add(C, V.mul(V.cross(V.sub(V.mul(b, V.dot(a, a)), V.mul(a, V.dot(b, b))), axb), 1 / (2 * l2)));
  const r = V.dist(c, A), nrm = V.norm(axb);
  const tol = Math.max(1e-4, r * 2e-3);
  for (const p of pts) if (Math.abs(V.dist(p, c) - r) > tol || Math.abs(V.dot(V.sub(p, c), nrm)) > tol) return null;
  return { c, n: nrm, r };
}

/** The edge of a display whose polyline starts or ends at p (a corner), or -1. */
export function edgeAtCorner(data, p) {
  const tol = 1e-4 * Math.max(1, V.len(p));
  for (let ei = 0; ei < data.edgeRanges.length / 2; ei++) {
    const pts = edgePoints(data, ei);
    if (pts.length < 2) continue;
    if (V.dist(pts[0], p) < tol || V.dist(pts[pts.length - 1], p) < tol) return ei;
  }
  return -1;
}

/**
 * How far a drag along the unit direction a goes for a pointer travel tr: when going along a changes one field alone
 * (a lines up with one of the basis axes the fields are measured along), that field's new value lands on the step;
 * otherwise the travel does. basis null: the travel.
 */
function landLength(a, tr, base, basis, step) {
  if (!step) return tr;
  if (basis) {
    const col = basis.map((b) => V.dot(a, b));
    const m = col.findIndex((c) => Math.abs(Math.abs(c) - 1) < 1e-9);
    if (m >= 0) return (snapTo(base[m] + col[m] * tr, step) - base[m]) / col[m];
  }
  return snapTo(tr, step);
}

const DEG_TEXT = (v) => `${+(+v).toFixed(4)} deg`;

export class MoveCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    this.P = f?.pivot ? squarePivot(f.pivot) : null;   // Free Move's pivot (where it sits before the move)
    this.pivotUserSet = !!f?.pivot;
    this.settingPivot = false;
    this.shownM = null;                                  // the move the drawn preview was made with
    // Move Object (listed first): whole components, bodies or faces. What was picked before M comes in
    // components as components; faces alone as faces; a body, or an edge / corner of one, as its body.
    // Nothing picked: Bodies, or Components under Component Priority.
    const pre = app.selection;
    const preComps = pre.filter((s) => s.kind === 'comp');
    const preFaces = pre.filter((s) => s.kind === 'face' && s.bodyId);
    const facesOnly = !preComps.length && preFaces.length && preFaces.length === pre.length;
    const preBodies = [];
    for (const s of pre) if (s.bodyId && s.kind !== 'comp' && !preBodies.some((b) => b.bodyId === s.bodyId)) preBodies.push({ kind: 'body', bodyId: s.bodyId, ...(s.p ? { p: s.p.slice() } : {}) });
    const prio = app.selectOpts?.().priority;
    const obj0 = f ? (f.faces?.length ? 'faces' : f.comps?.length ? 'comps' : 'bodies')
      : (preComps.length ? 'comps' : facesOnly ? 'faces' : preBodies.length ? 'bodies' : prio === 'comp' ? 'comps' : 'bodies');
    this.object = d.dropdown('object', 'Move Object', MOVE_OBJECTS, obj0);
    this.comps = d.selection('comps', 'Components', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select components to move' });
    this.bodies = d.selection('bodies', 'Bodies', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select bodies to move' });
    this.faces = d.selection('faces', 'Faces', { filter: new Set(['face']), multi: true, prompt: 'Select the faces to move: a hole, pocket, slot or boss, or a flat face' });
    // automation: components by name
    this.comps.apply = (v) => {
      const ids = [...new Set([].concat(v ?? []).map((x) => app.findComp(x)))];
      if (ids.includes(null)) throw inputError('Components: the top level itself cannot move (pick its components, or Move Object = Bodies)');
      this.comps.set(ids.map(compItem));
    };
    const t0 = f ? (f.moveType || legacyType(app, f)) : 'free';
    this.type = d.seg('type', 'Move Type', MOVE_TYPES, t0);
    // Translate: Direction, and Pick Direction's edge or axis and its one distance
    this.direction = d.dropdown('direction', 'Direction', DIRECTIONS, f?.direction || 'design');
    this.dirAxis = d.selection('dirAxis', 'Along', { filter: new Set(['axis', 'edge', 'sketchLine']), prompt: 'Select the edge or axis to move along' });
    this.dist = d.value('dist', 'Distance', { kind: 'length', expr: this.exprOf(f, 'distParam', '0 in') });
    // Free Move: Set Pivot, then the six fields
    this.pivotBtn = h('button', { title: 'Set Pivot', 'aria-label': 'Set Pivot', onclick: () => this.togglePivot() }, iconEl('set-pivot'));
    this.pivotRow = d.custom(h('div', { class: 'seg seg-one' }, this.pivotBtn), 'Set Pivot');
    this.dx = d.value('dx', 'X Distance', { kind: 'length', expr: this.exprOf(f, 'dxParam', '0 in') });
    this.dy = d.value('dy', 'Y Distance', { kind: 'length', expr: this.exprOf(f, 'dyParam', '0 in') });
    this.dz = d.value('dz', 'Z Distance', { kind: 'length', expr: this.exprOf(f, 'dzParam', '0 in') });
    this.ax = d.value('ax', 'X Angle', { kind: 'angle', expr: this.exprOf(f, 'axParam', '0 deg') });
    this.ay = d.value('ay', 'Y Angle', { kind: 'angle', expr: this.exprOf(f, 'ayParam', '0 deg') });
    this.az = d.value('az', 'Z Angle', { kind: 'angle', expr: this.exprOf(f, 'azParam', '0 deg') });
    // Rotate
    this.axis = d.selection('axis', 'Axis', { filter: new Set(['axis', 'edge', 'sketchLine']), prompt: 'Select an axis' });
    this.angle = d.value('angle', 'Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '0 deg') });
    // Point to Point / Point to Position
    this.from = d.selection('from', 'Origin Point', { filter: POINT_FILTER, prompt: 'Select the origin point' });
    this.to = d.selection('to', 'Target Point', { filter: POINT_FILTER, prompt: 'Select the target point' });
    this.px = d.value('px', 'X Position', { kind: 'length', expr: this.exprOf(f, 'pxParam', '0 in') });
    this.py = d.value('py', 'Y Position', { kind: 'length', expr: this.exprOf(f, 'pyParam', '0 in') });
    this.pz = d.value('pz', 'Z Position', { kind: 'length', expr: this.exprOf(f, 'pzParam', '0 in') });
    this.copy = d.check('copy', 'Create Copy', !!f?.copy);
    this.note = d.info('');
    if (f) {
      this.bodies.set((f.bodies || []).map((b) => ({ kind: 'body', bodyId: b })));
      this.comps.set((f.comps || []).map(compItem));
      // (0.103.0) a face that is gone shows "(missing)" under the box (OK drops it)
      if (f.faces?.length) await restorePicks(this, this.faces, f.faces, { toItem: faceItem });
      if (f.rotAxis) await restoreStored(this, this.axis, f.rotAxis, axisItem);
      if (f.dirAxis) await restoreStored(this, this.dirAxis, f.dirAxis, axisItem);
      if (f.from) this.from.set([pointItem(app, f.from)].filter(Boolean));
      if (f.to) this.to.set([pointItem(app, f.to)].filter(Boolean));
      if (!f.moveType && t0 === 'free') this.fromLegacy(f);
    } else if (obj0 === 'comps') { if (preComps.length) this.comps.set(preComps.map((s) => ({ ...compItem(s.comp), ...(Array.isArray(s.p) ? { p: s.p.slice() } : {}) }))); }
    else if (obj0 === 'faces') this.faces.set(preFaces.map((s) => ({ ...s })));
    else if (preBodies.length) this.bodies.set(preBodies);
    // Point to Position: the point the position fields started from (a saved one keeps its position)
    this._posFrom = f?.from && t0 === 'p2pos' ? this.pointKey(this.from.items[0]) : null;
    this.offs.push(app.on('previewShown', (form) => { this.shownM = form?._m || null; this.liveShow(); }));
    this.layout();
  }

  // ------------------------------------------------------------------ rows and the handle per type
  layout() {
    const t = this.type.value;
    // the picked things: components, bodies or faces (the other rows hide and keep no picks)
    const obj = this.object.value;
    for (const k of ['comps', 'bodies', 'faces']) {
      this.dlg.show(k, k === obj);
      if (k !== obj && this[k].items.length) this[k].set([]);
    }
    // faces are moved, never copied (Create Copy is for bodies and components)
    this.dlg.show('copy', obj !== 'faces');
    if (obj === 'faces' && this.copy.value) this.copy.value = false;
    const rows = this.rowsFor(t);
    for (const id of ALL_ROWS) this.dlg.show(id, rows.includes(id));
    this.pivotRow.style.display = t === 'free' ? '' : 'none';
    // the origin axes and point show (pickable) for the types that pick them (one hold, released at the end)
    const want = t === 'rotate' || t === 'p2p' || t === 'p2pos';
    if (want !== !!this._held) { this._held = want; this.app.constructLayer.force(want); }
    if (this.settingPivot) this.togglePivot(false);
    // a hidden input never keeps picks or highlights (as Explode's)
    const shown = (s) => s === this.sel || rows.includes(s.id);
    for (const s of [this.axis, this.dirAxis, this.from, this.to]) if (!shown(s) && s.items.length) s.set([]);
    // into Point to Position with the origin point already picked (from Point to Point): the position starts there
    if (t === 'p2pos') this.startPosition();
    this.rebuildManip();
    // the next thing to pick: the axis or the points once the bodies are in; a hidden input hands over to Bodies
    const next = this.hasPick() ? [this.axis, this.dirAxis, this.from, this.to].find((s) => shown(s) && !s.items.length) : null;
    const act = this.dlg.activeSel;
    if (next) this.dlg.activateSelection(next);
    else if (act && !shown(act)) this.dlg.activateSelection(this.sel);
    else this.app.updateHint(act?.prompt || '');
  }

  /** The handle shows once there is something to draw it on (the bodies; the axis or the origin point) and leaves with it. */
  syncManip() {
    // nothing to drag while the pick cannot move (a grounded component)
    const want = this.hasPick() && this.type.value !== 'p2p' && !this.problem() && !!this.handleFrame();
    if (want !== !!this.manip) this.rebuildManip();
  }

  rebuildManip() {
    this.hideHud();    // the value box belongs to the handle it was opened on
    if (this.hasPick()) this.dropGhost();
    for (const m of this.manips) m.dispose();
    this.manips = [];
    this.manip = null;
    const t = this.type.value;
    if (!this.hasPick() || t === 'p2p' || this.problem()) return;
    const parts = t === 'free' ? {} : t === 'rotate' ? { arrows: false, planes: false, rings: [2], center: false }
      : t === 'translate' && this.direction.value === 'pick' ? { arrows: [0], planes: false, rings: false, center: false } : { rings: false };
    const fr = this.handleFrame();
    if (!fr) return;
    this.manip = new TriadManip(this.app, {
      frame: fr, parts, pivot: this.settingPivot,
      onStart: (hd) => this.dragStart(hd), onDrag: (hd, v, info) => this.drag(hd, v, info), onEnd: (hd) => this.dragEnd(hd),
    });
    this.manips.push(this.manip);
  }

  /** The rows a move type shows (Translate's depend on its Direction). */
  rowsFor(t) {
    if (t !== 'translate') return ROWS[t];
    return this.direction.value === 'pick' ? ['direction', 'dirAxis', 'dist'] : ['direction', 'dx', 'dy', 'dz'];
  }
  /** The component whose X / Y / Z Component XYZ means: the first picked component, else the first body's (null: top). */
  dirCompId() {
    const c = this.pickedComps()[0];
    if (c) return c;
    const b = this.movingIds()[0];
    return b ? this.app.compOfBody(b) : null;
  }
  /** Translate's three directions in the model: the design's, the component's as it is turned now, or the picked one. */
  translateAxes() {
    const dir = this.direction.value;
    if (dir === 'pick') {
      const a = this.axisWorld(this.dirAxis.items[0]);
      if (!a) return null;
      const P = squarePivot({ o: [0, 0, 0], x: a.d, z: Math.abs(a.d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0] });
      return [P.x, P.y, P.z];
    }
    if (dir === 'comp') {
      const m = this.app.compById(this.dirCompId())?.m;
      if (m) return [V.norm([m[0], m[1], m[2]]), V.norm([m[4], m[5], m[6]]), V.norm([m[8], m[9], m[10]])];
    }
    return WORLD_AXES;
  }
  /** Translate's move in the model (null: Pick Direction with nothing picked). */
  translateVec() {
    const A = this.translateAxes();
    if (!A) return null;
    if (this.direction.value === 'pick') return V.mul(A[0], this.num(this.dist));
    const d = this.vec(this.dx, this.dy, this.dz);
    return V.add(V.add(V.mul(A[0], d[0]), V.mul(A[1], d[1])), V.mul(A[2], d[2]));
  }

  /** Where the handle is drawn now: the pivot as moved (Free Move), the moved corner, the axis, the target point. */
  handleFrame() {
    const t = this.type.value;
    const P = this.pivot();
    if (!P) return null;
    if (t === 'free') return movePivot(this.matrix(), P);
    if (t === 'translate') {
      const A = this.translateAxes(), w = this.translateVec();
      return A && w ? { o: V.add(P.o, w), x: A[0], y: A[1], z: A[2] } : null;
    }
    if (t === 'p2pos') {
      const it = this.from.items[0];
      if (!it) return null;
      return { o: this.vec(this.px, this.py, this.pz), x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
    }
    if (t === 'rotate') {
      const ax = this.axisWorld(this.axis.items[0]);
      if (!ax) return null;
      // on the axis, across from the middle of what moves, turned by the angle so the dot follows
      const c = this.selectionCenter();
      const o = V.add(ax.o, V.mul(ax.d, V.dot(V.sub(c, ax.o), ax.d)));
      const base = squarePivot({ o, z: ax.d });
      return movePivot(rotation(o, ax.d, this.num(this.angle)), base);
    }
    return null;
  }

  updateManips() {
    if (!this.manip) return;
    const fr = this.handleFrame();
    if (fr) this.manip.set(fr);
    this.placeHud();
  }

  // ------------------------------------------------------------------ the move the fields hold
  num(inp) { return inp.ok ? inp.value : 0; }
  vec(a, b, c) { return [this.num(a), this.num(b), this.num(c)]; }

  /** The selection input in use (Components or Bodies, by Move Object). */
  get sel() { return this.object.value === 'comps' ? this.comps : this.object.value === 'faces' ? this.faces : this.bodies; }
  hasPick() { return this.sel.items.length > 0; }
  /** The components picked (Move Object = Components). */
  pickedComps() { return this.object.value === 'comps' ? [...new Set(this.comps.items.map((i) => i.comp))] : []; }
  /** The bodies that move: the picked ones, or every body in the picked components. */
  movingIds() {
    if (this.object.value === 'faces') return [...new Set(this.faces.items.map((i) => i.bodyId))];
    if (this.object.value !== 'comps') return [...new Set(this.bodies.items.map((i) => i.bodyId))];
    return [...new Set(this.pickedComps().flatMap((c) => this.app.compBodies(c)))];
  }

  /**
   * The pivot: the one set; else where the first thing was clicked;
   * else (picked in the browser or by a box) the lowest corner of what moves; world axes. A component with no bodies yet
   * turns about its origin.
   */
  pivot() {
    if (this.P) return this.P;
    const first = this.sel.items[0];
    if (Array.isArray(first?.p) && first.p.length === 3) return squarePivot({ o: first.p.slice(), x: [1, 0, 0], z: [0, 0, 1] });
    const bb = this.selectionBox();
    if (bb) return squarePivot({ o: bb.min, x: [1, 0, 0], z: [0, 0, 1] });
    const c = this.app.compById(this.pickedComps()[0]);
    return c ? squarePivot({ o: [c.m[12], c.m[13], c.m[14]], x: [c.m[0], c.m[1], c.m[2]], z: [c.m[8], c.m[9], c.m[10]] }) : null;
  }

  selectionBox() {
    const box = new THREE.Box3();
    for (const id of this.movingIds()) {
      const b = this.app.vp.bodies.get(id);
      if (b?.mesh.geometry.boundingBox) box.union(b.mesh.geometry.boundingBox);
    }
    return box.isEmpty() ? null : { min: box.min.toArray(), max: box.max.toArray() };
  }
  selectionCenter() {
    const bb = this.selectionBox();
    return bb ? V.mul(V.add(bb.min, bb.max), 0.5) : [0, 0, 0];
  }

  /** The UI's own idea of the move (the kernel computes the exact one): draws the handle and keeps the preview up. */
  matrix() {
    const t = this.type.value;
    if (t === 'free') { const P = this.pivot(); return P ? freeMoveMatrix(P, this.vec(this.dx, this.dy, this.dz), this.vec(this.ax, this.ay, this.az)) : IDENTITY.slice(); }
    if (t === 'translate') { const w = this.translateVec(); return w ? translation(w) : IDENTITY.slice(); }
    if (t === 'rotate') {
      const ax = this.axisWorld(this.axis.items[0]);
      return ax ? rotation(ax.o, ax.d, this.num(this.angle)) : IDENTITY.slice();
    }
    const a = this.from.items[0]?.p;
    if (t === 'p2p') { const b = this.to.items[0]?.p; return a && b ? translation(V.sub(b, a)) : IDENTITY.slice(); }
    if (t === 'p2pos') return a ? translation(V.sub(this.vec(this.px, this.py, this.pz), a)) : IDENTITY.slice();
    return IDENTITY.slice();
  }

  /** A length as text: the shop's fractions when they are exact, else decimals (no move lost to rounding). */
  lenText(v) {
    const t = this.app.fmtLen(v);
    try { if (Math.abs(this.app.doc.evalExpr(t, 'length') - v) < 1e-7) return t; } catch { /* fall through */ }
    return `${+v.toFixed(6)} in`;
  }
  /** Write fields without a change round each, then one change. */
  writeFields(pairs) {
    for (const [inp, text] of pairs) inp.expr = text;
    this.dlg._changed(pairs[0][0].id);
  }
  writeFree(d, a) {
    this.writeFields([[this.dx, this.lenText(d[0])], [this.dy, this.lenText(d[1])], [this.dz, this.lenText(d[2])],
      [this.ax, DEG_TEXT(a[0])], [this.ay, DEG_TEXT(a[1])], [this.az, DEG_TEXT(a[2])]]);
  }

  // ------------------------------------------------------------------ dragging the handle
  dragStart(hd) {
    const P = this.pivot();
    this.drag0 = {
      M: this.matrix(), F: this.handleFrame(), P,
      d: this.vec(this.dx, this.dy, this.dz), pos: this.vec(this.px, this.py, this.pz), angle: this.num(this.angle),
      dist: this.num(this.dist), axes: this.type.value === 'translate' ? this.translateAxes() : null,
    };
    if (!this.settingPivot) this.showHud(hd);
  }

  /**
   * A drag of the handle: v = the pointer's travel since it began (along the handle's axes, or degrees about one).
   * As ArrowManip lands its value, a field the drag drives alone lands on 1/16" or a whole degree (Shift: free, and
   * tenths of a degree); a drag that drives several fields at once (a turned part) moves in those steps instead.
   */
  drag(hd, v, info = {}) {
    const s = this.drag0;
    if (!s || !s.F) return;
    const t = this.type.value;
    const A = [s.F.x, s.F.y, s.F.z];
    const lstep = info.shift ? 0 : LEN_STEP, astep = info.shift ? 0.1 : 1;
    if (t === 'rotate') {
      if (hd.kind === 'ring') this.writeFields([[this.angle, DEG_TEXT(snapTo(s.angle + v[0], astep))]]);
      this.liveShow();
      this.refreshHud();
      return;
    }
    if (t === 'translate' && this.direction.value === 'pick') {
      // one arrow, one distance along the picked edge or axis
      if (hd.kind === 'axis') this.writeFields([[this.dist, this.lenText(snapTo(s.dist + v[0], lstep))]]);
      this.liveShow();
      this.refreshHud();
      return;
    }
    // the drag as a move of the handle's frame
    let D;
    if (hd.kind === 'ring') {
      const k = hd.axes[0];
      const th = t === 'free' && !this.settingPivot ? this.landTurn(s, A[k], v[0], astep) : snapTo(v[0], astep);
      D = rotation(s.F.o, A[k], th);
    } else {
      // the fields a drag writes: Free Move's along the pivot's axes, Translate's and the position along the model's
      const basis = t === 'free' ? (this.settingPivot ? null : [s.P.x, s.P.y, s.P.z]) : t === 'translate' && s.axes ? s.axes : WORLD_AXES;
      const base = t === 'p2pos' ? s.pos : s.d;
      const axes = hd.kind === 'center' ? [0, 1, 2] : hd.axes;
      let w = [0, 0, 0];
      axes.forEach((k, i) => { w = V.add(w, V.mul(A[k], landLength(A[k], v[i], base, basis, lstep))); });
      D = translation(w);
    }
    if (t === 'free') {
      if (this.settingPivot) {
        // the pivot moves; the part stays: the same move written about the new pivot
        const Fn = movePivot(D, s.F);
        this.P = squarePivot(movePivot(invertRigid(s.M), Fn));
        this.pivotUserSet = true;
        const g = freeMoveFields(s.M, this.P);
        this.writeFree(g.d, g.a);
      } else {
        const g = freeMoveFields(mulMat(D, s.M), s.P);
        if (!this.P) { this.P = s.P; }
        this.writeFree(g.d, g.a);
      }
    } else if (t === 'translate') {
      // the fields run along Translate's directions (the design's or the component's)
      const mv = [D[12], D[13], D[14]];
      const A = s.axes || WORLD_AXES;
      const n = [0, 1, 2].map((k) => s.d[k] + V.dot(mv, A[k]));
      this.writeFields([[this.dx, this.lenText(n[0])], [this.dy, this.lenText(n[1])], [this.dz, this.lenText(n[2])]]);
    } else if (t === 'p2pos') {
      const n = V.add(s.pos, [D[12], D[13], D[14]]);
      this._posFrom = this.pointKey(this.from.items[0]);
      this.writeFields([[this.px, this.lenText(n[0])], [this.py, this.lenText(n[1])], [this.pz, this.lenText(n[2])]]);
    }
    this.liveShow();
    this.refreshHud();
  }

  /** A Free Move turn about the handle's axis a: when it changes one angle alone, that angle lands on the step. */
  landTurn(s, a, th, step) {
    const g0 = freeMoveFields(s.M, s.P);
    const g = freeMoveFields(mulMat(rotation(s.F.o, a, th), s.M), s.P);
    const da = [0, 1, 2].map((i) => angDiff(g.a[i], g0.a[i]));
    const moved = [0, 1, 2].filter((i) => Math.abs(da[i]) > 1e-6);
    if (moved.length === 1 && Math.abs(Math.abs(da[moved[0]]) - Math.abs(th)) < 1e-6) {
      const m = moved[0], sg = Math.sign(da[m]) * Math.sign(th);
      return sg * (snapTo(g0.a[m] + sg * th, step) - g0.a[m]);
    }
    return snapTo(th, step);
  }

  dragEnd() { this.drag0 = null; }

  /** Keep the drawn preview where the fields put the parts while the kernel catches up (no wait during a drag). */
  liveShow() {
    // faces: the body changes shape, it does not move - the kernel's preview shows it
    if (this.object.value === 'faces') { this.resetLive(); return; }
    const g = this.app.vp.groups.preview;
    if (!this.shownM || !g.children.length) { this.resetLive(); return; }
    const m = mulMat(this.matrix(), invertRigid(this.shownM));
    g.matrixAutoUpdate = false;
    g.matrix.fromArray(m);
    g.matrixWorldNeedsUpdate = true;
    this.app.vp.requestRender();
  }
  resetLive() {
    const g = this.app.vp.groups.preview;
    if (g.matrixAutoUpdate) return;
    g.matrix.identity();
    g.matrixAutoUpdate = true;
    g.matrixWorldNeedsUpdate = true;
    this.app.vp.requestRender();
  }

  // ------------------------------------------------------------------ the value box by the handle
  hudFields(hd) {
    const t = this.type.value;
    if (t === 'translate' && this.direction.value === 'pick') return hd.kind === 'axis' ? [this.dist] : [];
    const lens = t === 'p2pos' ? [this.px, this.py, this.pz] : [this.dx, this.dy, this.dz];
    if (t === 'rotate') return hd.kind === 'ring' ? [this.angle] : [];
    if (hd.kind === 'axis') return [lens[hd.axes[0]]];
    if (hd.kind === 'plane') return hd.axes.map((k) => lens[k]);
    if (hd.kind === 'ring' && t === 'free') return [[this.ax, this.ay, this.az][hd.axes[0]]];
    return [];
  }
  showHud(hd) {
    this.hideHud();
    const fields = this.hudFields(hd);
    if (!fields.length || !this.manip) return;
    // (0.107.0) the boxes are the shared piece (src/ui/handlehud.js): Extrude's arrow and a free part's handle use it too
    this.hud = { ...handleHud(this.app, fields, this.manip.anchorPoint(hd)), hd };
  }
  refreshHud() {
    if (!this.hud) return;
    refreshHandleHud(this.hud);
    this.placeHud();
  }
  placeHud() { if (this.hud && this.manip) this.hud.label.set(this.manip.anchorPoint(this.hud.hd)); }
  hideHud() { this.hud?.label.remove(); this.hud = null; }

  // ------------------------------------------------------------------ Set Pivot
  togglePivot(on = !this.settingPivot) {
    if (on && (!this.hasPick() || this.type.value !== 'free')) return;
    this.settingPivot = on;
    this.pivotBtn.classList.toggle('on', on);
    this.pivotBtn.replaceChildren(iconEl(on ? 'check' : 'set-pivot'));
    this.pivotBtn.title = on ? 'Done' : 'Set Pivot';
    this.manip?.setPivotLook(on);
    this.hideHud();
    this.app.updateHint(on ? PIVOT_HINT : (this.dlg.activeSel?.prompt || ''));
  }

  /** A click while setting the pivot: a corner, a round edge's center, an edge's end or middle, a point on a face. */
  pivotPick(x, y) {
    const app = this.app, vp = app.vp;
    const shown = [...vp.bodies.values()].filter((b) => !b.previewHidden).concat(app.previewBodies || []);
    let p = null, z = null;
    const it = pick(vp, x, y, new Set(['vertex', 'point']), shown) || pickSketchPoint(app, x, y);
    if (it) p = it.p;
    if (!p) {
      const e = pick(vp, x, y, new Set(['edge']), shown);
      if (e) {
        const b = shown.find((s) => s.id === e.bodyId && s.data);
        const pts = b ? edgePoints(b.data, e.i) : [];
        const c = circleOf(pts);
        if (c) { p = c.c; z = c.n; } else if (pts.length >= 2) {
          const a = pts[0], bb = pts[pts.length - 1], m = V.mul(V.add(a, bb), 0.5);
          p = [a, m, bb].sort((u, w) => V.dist(u, e.p) - V.dist(w, e.p))[0];
        }
      }
    }
    if (!p) {
      const fc = pick(vp, x, y, new Set(['face']), shown);
      if (fc) {
        p = fc.p;
        if (fc.faceType === 'PLANE') {
          const b = shown.find((s) => s.id === fc.bodyId && s.mesh);
          const hit = b ? vp.raycaster(x, y).intersectObject(b.mesh, false)[0] : null;
          if (hit?.face) { const nn = hit.face.normal.clone().transformDirection(hit.object.matrixWorld); z = [nn.x, nn.y, nn.z]; }
        }
      }
    }
    if (!p) return;
    this.setPivotAt(p, z);
  }

  /** Put the pivot at p (where it shows now), its Z along z when given; the part stays where it is. */
  setPivotAt(p, z = null) {
    const M = this.matrix();
    const F = movePivot(M, this.pivot());
    let Fn;
    if (z) {
      // keep X as close as it was, square to the new Z
      Fn = squarePivot({ o: p, z, x: F.x });
    } else Fn = squarePivot({ o: p, x: F.x, z: F.z });
    this.P = squarePivot(movePivot(invertRigid(M), Fn));
    this.pivotUserSet = true;
    const g = freeMoveFields(M, this.P);
    this.writeFree(g.d, g.a);
  }

  // ------------------------------------------------------------------ picking
  click(info) {
    if (this.settingPivot) { this.pivotPick(info.x, info.y); return true; }
    return super.click(info);
  }

  /** The parts as they show now: a moved part is picked where its preview is (the hidden original is not there). */
  shownDisplays() {
    const vp = this.app.vp;
    return [...vp.bodies.values()].filter((b) => !b.previewHidden).concat(this.app.previewBodies || []);
  }
  pickWith(filter, x, y) {
    const act = this.dlg?.activeSel;
    if ((act === this.bodies || act === this.comps) && filter === act.filter && !this.settingPivot) {
      const it = pick(this.app.vp, x, y, new Set(['face', 'body']), this.shownDisplays());
      return it ? normalizeItem(it) : null;
    }
    if (filter !== POINT_FILTER) return super.pickWith(filter, x, y);
    const it = super.pickWith(new Set(['vertex', 'sketchPoint', 'point']), x, y);
    if (it) {
      if (it.kind === 'vertex') return { ...it, key: `v:${it.bodyId}:${it.i}` };
      if (it.kind === 'point') return { ...it, key: `pt:${it.ref?.comp ? `${it.ref.comp}:` : ''}${it.ref?.name || it.ref?.id || it.p.join(',')}` };
      return it;
    }
    // a round edge stands for its center
    const e = super.pickWith(new Set(['edge']), x, y);
    if (e?.kind === 'edge') {
      const b = this.app.vp.bodies.get(e.bodyId);
      const c = b && circleOf(edgePoints(b.data, e.i));
      if (c) return { kind: 'vertex', center: true, bodyId: e.bodyId, edge: e.i, p: c.c, key: `c:${e.bodyId}:${e.i}` };
    }
    return null;
  }

  /** What lights up under the cursor: the whole body (Bodies), every body of the component (Components). */
  hoverFor(sel, it) {
    if (!it?.bodyId) return super.hoverFor(sel, it);
    if (sel === this.bodies) return [{ kind: 'body', bodyId: it.bodyId }];
    if (sel === this.comps) {
      const c = this.app.topCompOf(it.bodyId);
      return c ? this.app.compBodies(c).map((id) => ({ kind: 'body', bodyId: id })) : null;
    }
    return super.hoverFor(sel, it);
  }
  /**
   * Before anything is picked, a faint handle follows the cursor over the parts, where a click would put it.
   */
  hoverMoved(it) {
    const act = this.dlg?.activeSel;
    const want = !this.hasPick() && !this.settingPivot && this.type.value === 'free' && (act === this.bodies || act === this.comps)
      && it?.bodyId && Array.isArray(it.p) && (act === this.bodies || !!this.app.topCompOf(it.bodyId));
    if (!want) { this.dropGhost(); return; }
    const fr = squarePivot({ o: it.p.slice(), x: [1, 0, 0], z: [0, 0, 1] });
    if (this.ghost) this.ghost.set(fr);
    else this.ghost = new TriadManip(this.app, { frame: fr, parts: {}, ghost: true });
  }
  dropGhost() { if (this.ghost) { this.ghost.dispose(); this.ghost = null; this.app.vp.requestRender(); } }
  takesComps(sel) { return sel === this.comps; }
  takesBodies(sel) { return sel === this.bodies; }
  regionKindsFor(sel) {
    if (sel === this.comps) return new Set(['comp']);
    if (sel === this.bodies) return new Set(['body']);
    return super.regionKindsFor(sel);
  }

  acceptPick(sel, it) {
    // Faces: the faces of one body in one move (the kernel closes that body up behind them)
    if (sel === this.faces) {
      if (it.kind !== 'face') return false;
      const other = this.faces.items.find((x) => x.bodyId !== it.bodyId);
      if (other || (this.faces.items.length && this.faces.items[0].bodyId !== it.bodyId)) {
        if (!this._quietPick) this.dlg.message('Pick faces of one body: move another body\'s faces in a Move of their own', 'warn');
        return false;
      }
      return true;
    }
    if (sel === this.bodies && it.kind === 'face') { it.kind = 'body'; delete it.i; delete it.faceType; }
    if (sel === this.bodies && it.kind === 'comp') return false;
    // Move Object = Components: a click on a body picks its outermost component inside the active one
    if (sel === this.comps && it.kind !== 'comp') {
      const c = this.pickComp(it.bodyId);
      if (!c) { if (!this._quietPick) this.dlg.message('That body is not in a component: set Move Object to Bodies to move it', 'warn'); return false; }
      // the point clicked stays with the pick: the handle goes there
      const p = Array.isArray(it.p) ? it.p.slice() : null;
      for (const k of Object.keys(it)) delete it[k];
      Object.assign(it, compItem(c), p ? { p } : {});
    }
    // a point given as an edge (automation): a round edge stands for its center; a straight one is not a point
    if ((sel === this.from || sel === this.to) && it.kind === 'edge') {
      const b = this.app.vp.bodies.get(it.bodyId);
      const c = b && circleOf(edgePoints(b.data, it.i));
      if (!c) return false;
      Object.assign(it, { kind: 'vertex', center: true, edge: it.i, p: c.c, key: `c:${it.bodyId}:${it.i}` });
      delete it.i;
    }
    return true;
  }

  changed(id) {
    // picks given to the hidden row (automation: "bodies" while Move Object is Components, or names for "comps") take
    // Move Object with them; the dialog's own rows only take picks while they show
    if ((id === 'bodies' || id === 'comps' || id === 'faces') && this.object.value !== id && this[id].items.length) {
      this.object.value = id;
      this.dlg._changed('object');
      return;
    }
    // a problem (a grounded component, a refused pick) leaves with its cause
    if (this.dlg && !this.problem()) this.dlg.message('');
    if (id === 'object') this.layout();
    if (id === 'bodies' || id === 'comps' || id === 'faces' || id === 'object') {
      if (!this.hasPick() && this.settingPivot) this.togglePivot(false);
      // the pivot follows what moves (its lowest corner) until one is set
      if (!this.pivotUserSet) this.P = null;
    }
    if (id === 'type' || id === 'direction') { this.layout(); }
    if (id === 'bodies' || id === 'comps' || id === 'faces' || id === 'object' || id === 'axis' || id === 'dirAxis' || id === 'direction' || id === 'from') this.syncManip();
    if (id === 'from' && !this.from.items.length) this._posFrom = null;   // picked again later: a new start
    if (id === 'from' && this.type.value === 'p2pos' && this.startPosition()) return;
    super.changed(id);
    this.note.textContent = this.carriedText();
    if (!this._form) { this.shownM = null; this.resetLive(); }
    this.liveShow();
  }

  pointKey(it) { return it ? it.key || JSON.stringify(it.p) : null; }

  /**
   * The component a body picks: the outermost one inside the active component; a body right in the active component
   * picks the active component itself (null: a body at the top level).
   */
  pickComp(bodyId) { return this.app.topCompOf(bodyId); }

  /** Point to Position: a new origin point starts the position where it is (nothing moves until it is changed). */
  startPosition() {
    const it = this.from.items[0];
    const key = this.pointKey(it);
    if (!it || key === this._posFrom) return false;
    this._posFrom = key;
    this.writeFields([[this.px, this.lenText(it.p[0])], [this.py, this.lenText(it.p[1])], [this.pz, this.lenText(it.p[2])]]);
    return true;
  }

  /** What moves (or is copied): the picked bodies or the components' bodies, and what rides on them (as the kernel). */
  carried() {
    const seen = new Set(this.movingIds());
    const list = this.app.bodyList || [];
    let grew = true;
    while (grew) { grew = false; for (const b of list) if (!seen.has(b.id) && b.anchor && seen.has(b.anchor)) { seen.add(b.id); grew = true; } }
    return seen;
  }

  /**
   * Copies get names, given once when the copy is made: a copied component "<name> (n)" (the components in
   * it too; the bodies in them keep their names), a copied body "<name> (n)"; a library part keeps its part name.
   * The kernel names a copied body `<move>:<body>`, so its name is written ahead.
   */
  nameCopies(f, doc, comps) {
    const app = this.app;
    if (comps.length) {
      f.copyNames = f.copyNames || {};
      const taken = new Set(Object.values(f.copyNames).map((n) => n.toLowerCase()));
      for (const c of comps) for (const id of app.compSubtree(c)) if (!f.copyNames[id]) f.copyNames[id] = app.uniqueCompName(app.compName(id), taken);   // the original has the name: "<name> (n)"
    } else delete f.copyNames;
    const names = new Set([...app.vp.bodies.keys()].map((id) => (doc.bodyState(id).name || '').toLowerCase()));
    const nextName = (n) => { let k = 1; while (names.has(`${n} (${k})`.toLowerCase())) k++; const out = `${n} (${k})`; names.add(out.toLowerCase()); return out; };
    for (const id of this.carried()) {
      const st = doc.bodyState(id);
      if (!st.name || (st.autoName === st.name && st.autoHint)) continue;   // a library part: its part name
      const cs = doc.bodyState(`${f.id}:${id}`);
      if (cs.name) continue;                                                  // named when the copy was made
      cs.name = comps.length ? st.name : nextName(st.name);
    }
  }

  /** "Also moves 3 anchored bodies" — what rides on the picked bodies (the kernel moves them too). */
  carriedText() {
    if (this.object.value === 'faces') return '';   // the body keeps its place: what rides on it stays
    const picked = new Set(this.movingIds());
    if (!picked.size) return '';
    const n = this.carried().size - picked.size;
    if (!n) return '';
    return `${this.copy.value ? 'Also copies' : 'Also moves'} ${n} anchored bod${n === 1 ? 'y' : 'ies'}`;
  }

  // ------------------------------------------------------------------ the feature
  /** A grounded component cannot move (Ground): said at once, OK stays off. */
  problem() {
    const g = this.app.groundedIn(this.pickedComps());
    return g ? `${this.app.compLabel(g)} is grounded: unground it to move it` : null;
  }

  docForm() {
    this._form = null;
    if (!this.hasPick()) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    const t = this.type.value;
    const comps = this.pickedComps();
    const byFace = this.object.value === 'faces';
    const f = { id: this.editing?.id || '__preview', type: 'move', moveType: t, bodies: comps.length || byFace ? [] : this.movingIds(), copy: byFace ? false : this.copy.value };
    if (comps.length) f.comps = comps;
    if (byFace) f.faces = this.faces.items.map((it) => (it.sig ? { kind: 'face', body: it.body ?? it.bodyId, sig: it.sig, ...(it.nm ? { nm: it.nm } : {}) } : { kind: 'face', body: it.bodyId, index: it.i }));
    if (t === 'free') {
      const P = this.pivot();
      if (!P) return null;
      Object.assign(f, { pivot: P, dxParam: this.dx.value, dyParam: this.dy.value, dzParam: this.dz.value, axParam: this.ax.value, ayParam: this.ay.value, azParam: this.az.value });
    } else if (t === 'translate') {
      const dir = this.direction.value;
      f.direction = dir;
      if (dir === 'pick') {
        if (!this.dirAxis.items.length) return null;
        f.dirAxis = axisRefQuick(this.dirAxis.items[0]);
        f.distParam = this.dist.value;
      } else {
        Object.assign(f, { dxParam: this.dx.value, dyParam: this.dy.value, dzParam: this.dz.value });
        if (dir === 'comp') f.dirComp = this.dirCompId();
      }
    } else if (t === 'rotate') {
      if (!this.axis.items.length) return null;
      f.rotAxis = axisRefQuick(this.axis.items[0]);
      f.angleParam = this.angle.value;
    } else if (t === 'p2p') {
      if (!this.from.items.length || !this.to.items.length) return null;
      f.from = pointQuick(this.from.items[0]);
      f.to = pointQuick(this.to.items[0]);
    } else if (t === 'p2pos') {
      if (!this.from.items.length) return null;
      f.from = pointQuick(this.from.items[0]);
      Object.assign(f, { pxParam: this.px.value, pyParam: this.py.value, pzParam: this.pz.value });
    }
    f._m = this.matrix();
    this._form = f;
    return f;
  }

  async fill(f, doc) {
    const t = this.type.value;
    const why = this.problem();
    if (why) throw inputError(why);
    f.moveType = t;
    const comps = this.pickedComps();
    const byFace = this.object.value === 'faces';
    f.bodies = comps.length || byFace ? [] : this.movingIds();
    if (comps.length) f.comps = comps; else delete f.comps;
    if (byFace) {
      const index = this.index() - 1;
      f.faces = await Promise.all(this.faces.items.map((it) => (it.sig ? { kind: 'face', body: it.body ?? it.bodyId, sig: it.sig, ...(it.nm ? { nm: it.nm } : {}) } : this.app.refFor(it, index))));
    } else delete f.faces;
    f.copy = byFace ? false : this.copy.value;
    if (f.copy) this.nameCopies(f, doc, comps); else delete f.copyNames;
    const used = new Set();
    const par = (field, inp, kind, comment) => { this.param(f, doc, field, inp, kind, comment); used.add(field); };
    const pick = t === 'translate' && this.direction.value === 'pick';
    if (t === 'free' || (t === 'translate' && !pick)) {
      par('dxParam', this.dx, 'length', 'Move X'); par('dyParam', this.dy, 'length', 'Move Y'); par('dzParam', this.dz, 'length', 'Move Z');
    }
    if (t === 'translate') {
      f.direction = this.direction.value;
      if (pick) {
        f.dirAxis = await axisRef(this.app, this.dirAxis.items[0], this.index() - 1);
        par('distParam', this.dist, 'length', 'Move');
      } else f.dirAxis = null;
      if (this.direction.value === 'comp') f.dirComp = this.dirCompId(); else delete f.dirComp;
    } else { delete f.direction; delete f.dirComp; f.dirAxis = null; }
    if (t === 'free') {
      par('axParam', this.ax, 'angle', 'Turn X'); par('ayParam', this.ay, 'angle', 'Turn Y'); par('azParam', this.az, 'angle', 'Turn Z');
      const P = this.pivot();
      f.pivot = { o: P.o.slice(), x: P.x.slice(), y: P.y.slice(), z: P.z.slice() };
    }
    if (t === 'rotate') {
      f.rotAxis = await axisRef(this.app, this.axis.items[0], this.index() - 1);
      par('angleParam', this.angle, 'angle', 'Rotate');
    }
    if (t === 'p2p' || t === 'p2pos') f.from = await this.pointRef(this.from.items[0]);
    if (t === 'p2p') f.to = await this.pointRef(this.to.items[0]);
    if (t === 'p2pos') {
      par('pxParam', this.px, 'length', 'Position X'); par('pyParam', this.py, 'length', 'Position Y'); par('pzParam', this.pz, 'length', 'Position Z');
    }
    // what this type does not use is cleared (as the old Move cleared its turn)
    for (const k of ['dxParam', 'dyParam', 'dzParam', 'axParam', 'ayParam', 'azParam', 'angleParam', 'pxParam', 'pyParam', 'pzParam', 'distParam']) if (!used.has(k) && f[k]) f[k] = null;
    if (t !== 'free') delete f.pivot;
    if (t !== 'rotate') f.rotAxis = null;
    if (t !== 'p2p' && t !== 'p2pos') delete f.from;
    if (t !== 'p2p') delete f.to;
  }

  /** A picked point -> its stored reference (corners and round-edge centers exactly, from the edge they are on). */
  async pointRef(it) {
    if (!it) return null;
    if (it.kind === 'sketchPoint') return { kind: 'sketchPoint', sketch: it.sketch, id: it.id };
    if (it.kind === 'point') return it.ref?.kind === 'origin' ? originRef(it) : it.ref?.kind === 'cpoint' ? { kind: 'cpoint', id: it.ref.id } : { kind: 'xyz', p: it.p.slice() }; // cpoint: 0.113.0 c113p
    if (it.sig) return it.center ? { kind: 'center', body: it.body, sig: it.sig } : { kind: 'vertex', body: it.body, sig: it.sig, at: it.at };
    const index = this.index() - 1;
    if (it.center) {
      const r = await this.app.refFor({ kind: 'edge', bodyId: it.bodyId, i: it.edge }, index);
      return { kind: 'center', body: r.body, sig: r.sig };
    }
    const b = this.app.vp.bodies.get(it.bodyId);
    const ei = b ? edgeAtCorner(b.data, it.p) : -1;
    if (ei < 0) return { kind: 'xyz', p: it.p.slice() };
    const r = await this.app.refFor({ kind: 'edge', bodyId: it.bodyId, i: ei }, index);
    const at = r.sig?.s && r.sig?.e && V.dist(r.sig.e, it.p) < V.dist(r.sig.s, it.p) ? 'e' : 's';
    return { kind: 'vertex', body: r.body, sig: r.sig, at };
  }

  /** An axis pick in model coordinates (drawing only; the kernel reads the exact one). */
  axisWorld(it) {
    if (!it) return null;
    const app = this.app;
    try {
      if (it.kind === 'axis') {
        const r = it.ref;
        if (r.kind === 'origin') {
          // the top level's axis, or a component's where the component is now
          const d = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }[r.name];
          const m = r.comp ? app.compById(r.comp)?.m : null;
          if (!m) return { o: [0, 0, 0], d };
          return { o: [m[12], m[13], m[14]], d: V.norm([0, 1, 2].map((k) => m[k] * d[0] + m[4 + k] * d[1] + m[8 + k] * d[2])) };
        }
        if (r.kind === 'caxis') { const a = app.regen.axes.get(r.id); return a ? { o: a.o, d: V.norm(a.d) } : null; }
      }
      if (it.kind === 'sketchCurve') { const a = resolveAxis(app.regen.ctx(), { kind: 'sketchLine', sketch: it.sketch, id: it.id }); return { o: a.o, d: V.norm(a.d) }; }
      if (it.kind === 'edge') {
        if (it.sig) return it.sig.t === 'CIRCLE' ? { o: it.sig.cc, d: V.norm(it.sig.ax) } : { o: it.sig.s, d: V.norm(V.sub(it.sig.e, it.sig.s)) };
        const b = app.vp.bodies.get(it.bodyId);
        const pts = b ? edgePoints(b.data, it.i) : [];
        const c = circleOf(pts);
        if (c) return { o: c.c, d: c.n };
        if (pts.length >= 2) return { o: pts[0], d: V.norm(V.sub(pts[pts.length - 1], pts[0])) };
      }
    } catch { /* not drawable */ }
    return null;
  }

  /** A move saved before 0.8 with both a turn and a move: Free Move about its axis (the same result). */
  fromLegacy(f) {
    const ax = this.axisWorld(axisItem(f.rotAxis)[0]);
    if (!ax) return;
    const ang = this.num(this.angle);
    const P = squarePivot({ o: ax.o, z: ax.d });
    const M = mulMat(translation(this.vec(this.dx, this.dy, this.dz)), rotation(ax.o, ax.d, ang));
    this.P = P;
    this.pivotUserSet = true;
    const g = freeMoveFields(M, P);
    for (const [inp, v] of [[this.dx, g.d[0]], [this.dy, g.d[1]], [this.dz, g.d[2]]]) inp.expr = this.lenText(v);
    for (const [inp, v] of [[this.ax, g.a[0]], [this.ay, g.a[1]], [this.az, g.a[2]]]) inp.expr = DEG_TEXT(v);
  }

  /** Automation: the pivot as a model point [x, y, z] (Free Move; world axes). */
  automationInputs() {
    return [{ id: 'pivot', label: 'Pivot', type: 'point', apply: (v) => {
      if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) throw new Error('Pivot: a model point [x, y, z] in inches');
      this.P = squarePivot({ o: v.slice(), x: [1, 0, 0], z: [0, 0, 1] });
      this.pivotUserSet = true;
      this.dlg._changed('dx');
    } }];
  }

  cleanup() {
    this.dropGhost();
    this.hideHud();
    this.resetLive();
    if (this.settingPivot) this.app.updateHint('');
    if (this._held) { this._held = false; this.app.constructLayer.force(false); }
    super.cleanup();
  }
}

/** What a move saved before 0.8 opens as: Translate (no turn), Rotate (no move), else Free Move. */
function legacyType(app, f) {
  if (!f.rotAxis || !f.angleParam) return 'translate';
  const moved = ['dxParam', 'dyParam', 'dzParam'].some((k) => f[k] && Math.abs(app.doc.paramValue(f[k]) || 0) > 1e-12);
  return moved ? 'free' : 'rotate';
}

/** A stored point reference -> a selection item (edit dialogs). */
function pointItem(app, r) {
  if (!r) return null;
  if (r.kind === 'origin' && r.comp) {
    // a component's origin point, where the component is now
    const m = app.compById(r.comp)?.m;
    return { kind: 'point', ref: { kind: 'origin', name: 'O', comp: r.comp }, p: m ? [m[12], m[13], m[14]] : [0, 0, 0], key: `pt:${r.comp}:O` };
  }
  if (r.kind === 'origin') return { kind: 'point', ref: { kind: 'origin', name: 'O' }, p: [0, 0, 0], key: 'pt:O' };
  if (r.kind === 'xyz') return { kind: 'point', p: r.p.slice(), key: `pt:${r.p.join(',')}` };
  if (r.kind === 'cpoint') return { kind: 'point', ref: { kind: 'cpoint', id: r.id }, p: (app.regen.points?.get(r.id) || [0, 0, 0]).slice(), key: `pt:c:${r.id}` }; // 0.113.0 c113p
  if (r.kind === 'sketchPoint') {
    let p = [0, 0, 0];
    try { const sd = app.regen.sketches.get(r.sketch); const f = app.doc.feature(r.sketch); const e = f?.sk.ents[r.id]; if (sd && e) { const fr = sd.frame; p = [0, 1, 2].map((k) => fr.o[k] + fr.x[k] * e.x + fr.y[k] * e.y); } } catch { /* keep */ }
    return { kind: 'sketchPoint', sketch: r.sketch, id: r.id, p, key: `${r.sketch}:${r.id}` };
  }
  if (r.kind === 'center') return { kind: 'vertex', center: true, body: r.body, bodyId: r.body, sig: r.sig, p: (r.sig?.cc || [0, 0, 0]).slice(), key: `c:${r.body}:${JSON.stringify(r.sig?.cc)}` };
  if (r.kind === 'vertex') { const p = ((r.at === 'e' ? r.sig?.e : r.sig?.s) || [0, 0, 0]).slice(); return { kind: 'vertex', body: r.body, bodyId: r.body, sig: r.sig, at: r.at, p, key: `v:${r.body}:${p.join(',')}` }; }
  return null;
}

/** The origin point picked: the top level's, or a component's (read where the component is when the move runs). */
function originRef(it) { return it.ref?.comp ? { kind: 'origin', comp: it.ref.comp } : { kind: 'origin' }; }

/** A picked point for the preview (index-based references; the stored one is made at OK). */
function pointQuick(it) {
  if (it.kind === 'sketchPoint') return { kind: 'sketchPoint', sketch: it.sketch, id: it.id };
  if (it.kind === 'point') return it.ref?.kind === 'origin' ? originRef(it) : it.ref?.kind === 'cpoint' ? { kind: 'cpoint', id: it.ref.id } : { kind: 'xyz', p: it.p }; // cpoint: 0.113.0 c113p
  if (it.sig) return it.center ? { kind: 'center', body: it.body, sig: it.sig } : { kind: 'vertex', body: it.body, sig: it.sig, at: it.at };
  if (it.center) return { kind: 'center', body: it.bodyId, index: it.edge };
  return { kind: 'xyz', p: it.p };
}
