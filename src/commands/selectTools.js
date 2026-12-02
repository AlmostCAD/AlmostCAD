// SELECT > Selection Tools (0.11): Select By Name, Select By Boundary, Select By Size and Seed And Boundary.
// Each is a dialog whose matches light up (they are the selection) while you change it: OK keeps them, Cancel (or
// Escape) puts back what was picked before. Invert Selection acts at once (selection.js). Nothing here changes the
// model: no timeline step, no undo step.
//   Select By Name      bodies / components whose name holds the text ("*" for any letters), not case-sensitive
//   Select By Size      bodies whose box (corner to corner) is between a smallest and a largest size
//   Select By Boundary  bodies inside (or outside) a box, cylinder or sphere set on a body's centre
//   Seed And Boundary   the faces of a body reached from a seed face without crossing the boundary faces or edges
import * as THREE from 'three';
import { FeatureCommand } from './feature.js';
import { ArrowManip } from '../view/manipulators.js';
import { AXIS_COLORS } from '../view/construct.js';
import { COLORS } from '../view/viewport.js';
import { samePick } from '../app/selection.js';
import { bodyAgainst, boundaryPicks, seedFill, sliderSize, sizeSlider, meshCentroid, cachedAsk } from '../core/selectMath.js';
import { sliderRow } from '../ui/sliderrow.js';

const BODY_FILTER = new Set(['body', 'face']);
const MIN_SIZE = 1 / 16;

/** "3 bodies and 1 component", "1 face", "nothing" (dialogs count in lower case). */
export function countText(items) {
  const n = { body: 0, comp: 0, face: 0 };
  for (const it of items) if (n[it.kind] !== undefined) n[it.kind]++;
  const word = { body: ['body', 'bodies'], comp: ['component', 'components'], face: ['face', 'faces'] };
  const parts = Object.entries(n).filter(([, c]) => c).map(([k, c]) => `${c} ${word[k][c === 1 ? 0 : 1]}`);
  if (!parts.length) return 'nothing';
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * A length as text a value box reads back exactly, rounded down (dir -1) or up (dir +1) to what the display shows: a
 * smallest size shown rounded up would leave the smallest body out.
 */
export function boundText(app, v, dir) {
  const s = app.doc.settings;
  const format = s.displayFormat || app.prefs.displayFormat || 'fractional';
  const den = s.denom || app.prefs.denom || 64;
  const dec = s.decimals ?? app.prefs.decimals ?? 3;
  const r = (x, q) => (dir < 0 ? Math.floor(x * q + 1e-9) : Math.ceil(x * q - 1e-9)) / q;
  let q;
  if (format === 'mm') q = r(v * 25.4, 10 ** dec) / 25.4;
  else if (format === 'cm') q = r(v * 2.54, 10 ** dec) / 2.54;
  else if (format === 'decimal') q = r(v, 10 ** dec);
  else q = r(v, den);
  return app.fmtLen(q);
}

/** The shown bodies' displays (what the tools look through). */
const shownBodies = (app) => [...app.vp.bodies.values()].filter((b) => b.group.visible && b.mesh);

class SelectToolCmd extends FeatureCommand {
  get title() { return this.def.label.toUpperCase(); }

  async start() {
    this.before = this.app.selection.slice();
    this.result = [];
    await super.start();
  }

  /** Nothing to preview: what matches is worked out and shown as the selection. */
  changed() {
    if (!this.dlg) return;
    this.updateManips?.();
    this.update();
  }
  update() {}

  /** The matches shown picked (with what the tool's own boxes hold). */
  show(items) {
    this.result = items;
    this.syncSelectionDisplay();
  }
  syncSelectionDisplay() {
    const shown = [];
    const add = (it) => { if (!shown.some((s) => samePick(s, it))) shown.push(it); };
    for (const inp of this.dlg?.inputs.values() || []) if (inp.type === 'selection') inp.items.forEach(add);
    (this.result || []).forEach(add);
    this.app.setSelection(shown);
  }
  count(text) { if (this.countEl) this.countEl.textContent = text; }
  /** The line that says what was found: it keeps one line's room, so the lines under it do not jump. */
  countLine(d) {
    this.countEl = d.info('');
    this.countEl.style.minHeight = '1.45em';
    this.countEl.setAttribute('aria-live', 'polite');
    return this.countEl;
  }

  /** With no selection box to fill (By Name, By Size) the canvas lights nothing: a click there picks nothing. */
  pointerMove(info) {
    if (this.dlg?.activeSel || this._manipDrag) return super.pointerMove(info);
    for (const m of this.manips) m.pointerMove(info);
    this.app.vp.setHover(null);
    return true;
  }

  async commit() { this.finish(true); }
  async cancel() { this.finish(false); }
  finish(keep) {
    const app = this.app;
    for (const m of this.manips) m.dispose();
    this.manips = [];
    for (const off of this.offs) off();
    this.offs = [];
    this.dropShape?.();
    app.vp.setHover(null);
    if (app.command === this) app.endCommand();
    this.dlg?.close();
    // what is still there (a body gone since is left out)
    const items = (keep ? this.result : this.before).filter((s) => (!s.bodyId || app.vp.bodies.has(s.bodyId)) && (s.kind !== 'comp' || app.compById(s.comp)));
    app.setSelection(items);
  }

  /** Enter in a text box is OK, Escape is Cancel (as a value box's). */
  okKeys(el) {
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (this.dlg.allValid()) this.dlg.ok(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.app.cancelCommand(); }
    });
  }
}

// ======================================================================== Select By Name
export class SelectByNameCmd extends SelectToolCmd {
  async build(d) {
    this.hint = 'Type a name, or part of one';
    this.name = d.text('name', 'Name', this.args?.name || '', { placeholder: 'Name, or part of it' });
    this.bodies = d.check('bodies', 'Bodies', true);
    this.comps = d.check('comps', 'Components', true);
    this.countLine(d);
    d.info('Not case-sensitive. * stands for any letters: Bolt* finds every name that starts with Bolt.');
    this.okKeys(this.name.el);
    // the name box takes the typing at once (and again once the dialog has settled, in case anything took focus)
    const focus = () => { if (this.name.el.isConnected && document.activeElement !== this.name.el) { this.name.el.focus(); this.name.el.select(); } };
    focus();
    setTimeout(focus, 0);
  }
  /** With neither kind checked nothing could be found: said in the message slot, OK stays off. */
  problem() { return this.bodies && this.comps && !this.bodies.value && !this.comps.value ? 'Check Bodies or Components' : null; }
  update() {
    const t = this.name.value.trim();
    const why = this.problem();
    this.dlg.message(why || '', 'error');
    const items = t && !why ? this.app.itemsByName(t, { bodies: this.bodies.value, comps: this.comps.value }) : [];
    this.show(items);
    if (!t) this.count('Type a name to find.');
    else if (why) this.count('');
    else this.count(items.length ? `${capital(countText(items))} found.` : 'Nothing has that name.');
  }
}

// ======================================================================== Select By Size
export class SelectBySizeCmd extends SelectToolCmd {
  async build(d) {
    const app = this.app;
    this.hint = 'Set the smallest and largest size';
    const sizes = shownBodies(app).map((b) => app.bodySize(b.id)).filter((s) => s > 0);
    this.lo = sizes.length ? Math.min(...sizes) : 0;
    this.hi = sizes.length ? Math.max(...sizes) : 0;
    this.min = d.value('min', 'Minimum Size', { kind: 'length', expr: boundText(app, this.lo, -1) });
    this.minRange = this.slider(d, 'Minimum Size', this.min, -1);
    this.max = d.value('max', 'Maximum Size', { kind: 'length', expr: boundText(app, this.hi, 1) });
    this.maxRange = this.slider(d, 'Maximum Size', this.max, 1);
    this.countLine(d);
    d.info('A body\'s size is the distance between opposite corners of its box.');
  }
  /** A slider under a size box: it runs from the smallest body's size to the largest's. */
  slider(d, label, inp, dir) {
    const { el: r } = sliderRow({
      label, min: 0, max: 1000, step: 1, box: false,
      on: {
        slide: (range) => {
          this._sliding = range;
          inp.setExpr(boundText(this.app, sliderSize(Number(range.value) / 1000, this.lo, this.hi), dir));
          this._sliding = null;
        },
      },
    });
    d.custom(r).classList.add('slider-row');
    return r;
  }
  /** A smallest size above the largest finds nothing: said in the message slot, OK stays off. */
  problem() { return this.min?.ok && this.max?.ok && this.min.value > this.max.value + 1e-9 ? 'Minimum Size is larger than Maximum Size' : null; }
  update() {
    const app = this.app;
    for (const [r, inp] of [[this.minRange, this.min], [this.maxRange, this.max]]) {
      if (r && r !== this._sliding && inp.ok) r.value = String(Math.round(sizeSlider(inp.value, this.lo, this.hi) * 1000));
    }
    const why = this.problem();
    this.dlg.message(why || '', 'error');
    if (!shownBodies(app).length) { this.show([]); this.count('No bodies are shown.'); return; }
    if (!this.min.ok || !this.max.ok || why) { this.show([]); this.count(''); return; }
    const items = app.itemsBySize(this.min.value, this.max.value);
    this.show(items);
    this.count(items.length ? `${capital(countText(items))} found.` : 'No body is that size.');
  }
}

// ======================================================================== Select By Boundary
const SHAPES = [{ value: 'box', label: 'Box' }, { value: 'cylinder', label: 'Cylinder' }, { value: 'sphere', label: 'Sphere' }];
const TYPES = [{ value: 'inside', label: 'Inside Boundary' }, { value: 'outside', label: 'Outside Boundary' }];
const SHAPE_FILL = 0.14;

export class SelectByBoundaryCmd extends SelectToolCmd {
  async build(d) {
    const app = this.app;
    this.centroid = d.selection('centroid', 'Centroid', { filter: BODY_FILTER, prompt: 'Select a body for the centroid', describe: (items) => this.bodyName(items[0]) });
    this.shape = d.dropdown('shape', 'Boundary Shape', SHAPES, 'box');
    this.type = d.dropdown('type', 'Selection Type', TYPES, 'inside');
    this.intersected = d.check('intersected', 'Intersected', false);
    // until a centroid is picked (then they fit its body): a foot, and half of one, in the display's units
    this.sx = d.value('sx', 'X-Axis', { kind: 'length', expr: app.fmtLen(12) });
    this.sy = d.value('sy', 'Y-Axis', { kind: 'length', expr: app.fmtLen(12) });
    this.sz = d.value('sz', 'Z-Axis', { kind: 'length', expr: app.fmtLen(12) });
    this.r = d.value('r', 'Radius', { kind: 'length', expr: app.fmtLen(6) });
    this.countLine(d);
    this.note = d.info('Intersected: a body partly in (or out) counts too.');
    d.onChange((id) => {
      if (id === 'centroid') this.fitToBody();
      if (id === 'shape') { if (!this.rTyped) this.fitRadius(); this.layout(); }
      if (id === 'r') this.rTyped = !this._fitting;
    });
    // a body picked before is the centroid's (a face stands for its body)
    const pre = app.selection.find((s) => (s.kind === 'body' || s.kind === 'face') && s.bodyId && app.vp.bodies.get(s.bodyId)?.group.visible);
    if (pre) this.centroid.set([{ kind: 'body', bodyId: pre.bodyId }]);
    this.layout();
  }
  bodyName(it) { return it ? (this.app.doc.bodyState(it.bodyId).name || this.app.vp.bodies.get(it.bodyId)?.name || '1 selected') : ''; }
  /** Once the centroid is in, the hint says what to do next (a click on another part still moves the centroid). */
  get hint() { return this._hint ?? (this.centroid?.items.length ? 'Drag the arrows or type the sizes' : super.hint); }
  set hint(v) { this._hint = v; }
  acceptPick(sel, it) { if (it.kind === 'face') { it.kind = 'body'; delete it.i; delete it.faceType; } return it.kind === 'body'; }
  hoverFor(sel, it) { return it?.bodyId ? { kind: 'body', bodyId: it.bodyId } : null; }

  layout() {
    const s = this.shape.value;
    this.dlg.show('sx', s !== 'sphere');
    this.dlg.show('sy', s === 'box');
    this.dlg.show('sz', s === 'box');
    this.dlg.show('r', s !== 'box');
    this.dlg.refresh();
  }

  /** The centroid body's display, its volume centre (where it is shown) and its box. */
  bodyInfo() {
    const it = this.centroid.items[0];
    const b = it && this.app.vp.bodies.get(it.bodyId);
    if (!b) return null;
    const off = this.app.vp.bodyOffset(b.id);
    const bb = b.mesh.geometry.boundingBox;
    const size = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z];
    const c = meshCentroid(b.data.positions, b.data.indices, off)
      || [(bb.min.x + bb.max.x) / 2 + off[0], (bb.min.y + bb.max.y) / 2 + off[1], (bb.min.z + bb.max.z) / 2 + off[2]];
    // the box measured from the centre (a centre off the middle needs the box wider on one side)
    const reach = [0, 1, 2].map((k) => 2 * Math.max(c[k] - (bb.min.getComponent(k) + off[k]), (bb.max.getComponent(k) + off[k]) - c[k]));
    return { b, c, size, reach, bb, off };
  }
  /** A new centroid body: the boundary takes its size (the body itself just inside). */
  fitToBody() {
    const info = this.bodyInfo();
    if (!info) return;
    this._fitting = true;
    try {
      const app = this.app;
      this.sx.setExpr(boundText(app, Math.max(info.reach[0], MIN_SIZE), 1));
      this.sy.setExpr(boundText(app, Math.max(info.reach[1], MIN_SIZE), 1));
      this.sz.setExpr(boundText(app, Math.max(info.reach[2], MIN_SIZE), 1));
      this.rTyped = false;
      this.fitRadius();
    } finally { this._fitting = false; }
  }
  /** The radius that holds the centroid body: the farthest corner from the centre (a cylinder: seen down X). */
  fitRadius() {
    const info = this.bodyInfo();
    if (!info) return;
    const { c, bb, off } = info;
    const cyl = this.shape.value === 'cylinder';
    let r = 0;
    for (let i = 0; i < 8; i++) {
      const p = [(i & 1 ? bb.max.x : bb.min.x) + off[0], (i & 2 ? bb.max.y : bb.min.y) + off[1], (i & 4 ? bb.max.z : bb.min.z) + off[2]];
      r = Math.max(r, cyl ? Math.hypot(p[1] - c[1], p[2] - c[2]) : Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
    }
    this._fitting = true;
    try { this.r.setExpr(boundText(this.app, Math.max(r, MIN_SIZE), 1)); } finally { this._fitting = false; }
  }

  /** The boundary now: {type, c, size | len, r}, or null until a centroid is picked and the sizes read. */
  boundary() {
    const info = this.bodyInfo();
    if (!info) return null;
    const s = this.shape.value;
    const v = (inp) => (inp.ok ? Math.max(inp.value, 0) : NaN);
    if (s === 'box') { const size = [v(this.sx), v(this.sy), v(this.sz)]; return size.every(Number.isFinite) ? { type: 'box', c: info.c, size } : null; }
    if (s === 'cylinder') { const len = v(this.sx), r = v(this.r); return Number.isFinite(len) && Number.isFinite(r) ? { type: 'cylinder', c: info.c, len, r } : null; }
    const r = v(this.r);
    return Number.isFinite(r) ? { type: 'sphere', c: info.c, r } : null;
  }

  update() {
    const app = this.app;
    const s = this.boundary();
    this.drawShape(s);
    if (this.app.command === this) this.app.updateHint();
    if (!s) { this.show([]); this.count(this.centroid.items.length ? '' : 'Select a body: the boundary sits on its centre.'); return; }
    const items = [];
    for (const b of shownBodies(app)) {
      const off = app.vp.bodyOffset(b.id);
      const bb = b.mesh.geometry.boundingBox;
      const box = { min: [bb.min.x + off[0], bb.min.y + off[1], bb.min.z + off[2]], max: [bb.max.x + off[0], bb.max.y + off[1], bb.max.z + off[2]] };
      const r = bodyAgainst(s, b.data.positions, b.data.indices, off, box);
      if (boundaryPicks(this.type.value, this.intersected.value, r)) items.push({ kind: 'body', bodyId: b.id });
    }
    this.show(items);
    this.count(items.length ? `${capital(countText(items))} found.` : 'No body is there.');
  }
  /** Only the matches show picked (what OK keeps): the centroid's body shows by the boundary drawn around it. */
  syncSelectionDisplay() { this.app.setSelection([...this.result || []]); }

  // ---------------------------------------------------------------- the boundary in the canvas
  drawShape(s) {
    this.dropShape();
    if (!s) return;
    const vp = this.app.vp;
    const g = new THREE.Group();
    g.userData.noFit = true;
    const mat = new THREE.MeshBasicMaterial({ color: COLORS.preview, transparent: true, opacity: SHAPE_FILL, depthWrite: false, side: THREE.DoubleSide });
    let geo;
    if (s.type === 'box') geo = new THREE.BoxGeometry(Math.max(s.size[0], 1e-4), Math.max(s.size[1], 1e-4), Math.max(s.size[2], 1e-4));
    else if (s.type === 'sphere') geo = new THREE.SphereGeometry(Math.max(s.r, 1e-4), 48, 24);
    else { geo = new THREE.CylinderGeometry(Math.max(s.r, 1e-4), Math.max(s.r, 1e-4), Math.max(s.len, 1e-4), 48, 1); geo.rotateZ(-Math.PI / 2); }
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 7;
    m.raycast = () => {};
    g.add(m);
    const lines = vp.fatLines(outlineOf(s), COLORS.preview, 1.6, { renderOrder: 7 });
    lines.raycast = () => {};
    g.add(lines);
    m.position.set(...s.c);
    g.traverse((o) => { o.userData.noPick = true; });
    vp.groups.overlay.add(g);
    this.shapeObj = g;
    vp.requestRender();
  }
  dropShape() {
    if (!this.shapeObj) return;
    const vp = this.app.vp;
    vp.groups.overlay.remove(this.shapeObj);
    vp.disposeObject(this.shapeObj);
    this.shapeObj = null;
    vp.requestRender();
  }

  /** Arrows on the boundary's sides (handles): X red, Y green, Z blue; the radius in the handle blue. */
  updateManips() {
    const s = this.boundary();
    const want = !s ? [] : s.type === 'box' ? ['x', 'y', 'z'] : s.type === 'cylinder' ? ['x', 'r'] : ['r'];
    if (this.arrowKey !== want.join()) {
      for (const m of this.manips) m.dispose();
      this.manips = [];
      this.arrows = {};
      this.arrowKey = want.join();
      const app = this.app;
      const set = (inp, v) => inp.setExpr(app.fmtLen(Math.max(v, MIN_SIZE)));
      const make = (key, dir, color, onDrag) => { const m = new ArrowManip(app, { origin: s.c, dir, value: 1, color, onDrag }); this.arrows[key] = m; this.manips.push(m); };
      if (want.includes('x')) make('x', [1, 0, 0], AXIS_COLORS.X, (v) => set(this.sx, 2 * v));
      if (want.includes('y')) make('y', [0, 1, 0], AXIS_COLORS.Y, (v) => set(this.sy, 2 * v));
      if (want.includes('z')) make('z', [0, 0, 1], AXIS_COLORS.Z, (v) => set(this.sz, 2 * v));
      if (want.includes('r')) make('r', [0, 0, 1], undefined, (v) => set(this.r, v));
    }
    if (!s) return;
    const a = this.arrows;
    if (s.type === 'box') { a.x.set(s.size[0] / 2, s.c); a.y.set(s.size[1] / 2, s.c); a.z.set(s.size[2] / 2, s.c); }
    else if (s.type === 'cylinder') { a.x.set(s.len / 2, s.c); a.r.set(s.r, s.c); }
    else a.r.set(s.r, s.c);
  }
}

/** The boundary's outline as line pairs: a box's 12 edges, a cylinder's two ends and four sides, a sphere's three rings. */
export function outlineOf(s) {
  const out = [];
  const c = s.c;
  const seg = (a, b) => out.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  const ring = (fn, n = 64) => { for (let k = 0; k < n; k++) seg(fn((k / n) * 2 * Math.PI), fn(((k + 1) / n) * 2 * Math.PI)); };
  if (s.type === 'box') {
    const hx = s.size[0] / 2, hy = s.size[1] / 2, hz = s.size[2] / 2;
    const P = (i) => [c[0] + (i & 1 ? hx : -hx), c[1] + (i & 2 ? hy : -hy), c[2] + (i & 4 ? hz : -hz)];
    for (const [i, j] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) seg(P(i), P(j));
  } else if (s.type === 'cylinder') {
    const hl = s.len / 2;
    for (const x of [-hl, hl]) ring((t) => [c[0] + x, c[1] + s.r * Math.cos(t), c[2] + s.r * Math.sin(t)]);
    for (let k = 0; k < 4; k++) { const t = (k * Math.PI) / 2; seg([c[0] - hl, c[1] + s.r * Math.cos(t), c[2] + s.r * Math.sin(t)], [c[0] + hl, c[1] + s.r * Math.cos(t), c[2] + s.r * Math.sin(t)]); }
  } else {
    ring((t) => [c[0] + s.r * Math.cos(t), c[1] + s.r * Math.sin(t), c[2]]);
    ring((t) => [c[0] + s.r * Math.cos(t), c[1], c[2] + s.r * Math.sin(t)]);
    ring((t) => [c[0], c[1] + s.r * Math.cos(t), c[2] + s.r * Math.sin(t)]);
  }
  return out;
}

// ======================================================================== Seed And Boundary
export class SeedBoundaryCmd extends SelectToolCmd {
  async build(d) {
    this.bound = d.selection('boundary', 'Boundary Objects', { filter: new Set(['face', 'edge']), multi: true, min: 0, prompt: 'Select faces or edges to stop at' });
    this.seed = d.selection('seed', 'Seed Object', { filter: new Set(['face']), prompt: 'Select the face to start from' });
    this.countLine(d);
    d.info('The faces from the seed up to the boundary.');
    this.cache = new Map();
    this.token = 0;
  }
  acceptPick(sel, it) {
    if (sel === this.seed) return it.kind === 'face';
    return it.kind === 'face' || it.kind === 'edge';
  }
  /** Every face's edges of a body (asked once per body while the dialog is open). */
  async faceEdges(bodyId) {
    const key = `${this.app.doc.marker}|${bodyId}`;
    return cachedAsk(this.cache, key, () => this.app.kernel.call('faceAdjacency', { index: this.app.doc.marker - 1, bodyId }).then((r) => r.faceEdges));
  }
  async update() {
    const seed = this.seed.items[0];
    const t = ++this.token;
    if (!seed) { this.show([]); this.count(this.bound.items.length ? 'Then click Seed Object and select a face.' : 'Select the faces or edges to stop at.'); return; }
    let fe;
    try { fe = await this.faceEdges(seed.bodyId); } catch (e) { if (t === this.token && this.dlg) { this.show([]); this.count(''); this.dlg.message(`Could not read the faces of that body: ${e.message}`, 'error'); } return; }
    if (t !== this.token || !this.dlg) return;
    this.dlg.message('');
    const onBody = (k) => this.bound.items.filter((it) => it.kind === k && it.bodyId === seed.bodyId).map((it) => it.i);
    const faces = seedFill(fe, seed.i, { faces: onBody('face'), edges: onBody('edge') });
    const b = this.app.vp.bodies.get(seed.bodyId);
    const items = faces.map((i) => ({ kind: 'face', bodyId: seed.bodyId, i, faceType: b?.data.faceTypes?.[i] }));
    this.show(items);
    this.count(`${capital(countText(items))} found.`);
  }
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ======================================================================== the commands
const tool = (Cls, def) => ({
  ...def,
  context: 'model',
  noCapture: true,          // a dragged component waiting is shown where it was dragged: these tools look at that
  enabled: (app) => app.workspace === 'design',
  run: async (app, args) => {
    if (app.mode === 'sketch') await app.exitSketchMode(true);
    const cmd = new Cls(app, def);
    cmd.args = args || null;
    await cmd.start();
  },
});

export const SELECT_TOOL_COMMANDS = [
  tool(SelectByNameCmd, { id: 'select.byName', label: 'Select By Name', icon: 'sel-name', tip: 'Select bodies and components by their name, or part of it.' }),
  tool(SelectByBoundaryCmd, { id: 'select.byBoundary', label: 'Select By Boundary', icon: 'sel-boundary', tip: 'Select the bodies inside (or outside) a box, cylinder or sphere set on a body\'s centre.' }),
  tool(SelectBySizeCmd, { id: 'select.bySize', label: 'Select By Size', icon: 'sel-size', tip: 'Select the bodies whose size is between a smallest and a largest size.' }),
  tool(SeedBoundaryCmd, { id: 'select.seed', label: 'Seed And Boundary', icon: 'sel-seed', tip: 'Select the faces between a seed face and the faces or edges around it.' }),
  { id: 'select.invert', label: 'Invert Selection', icon: 'sel-invert', context: 'any', noRepeat: true,
    tip: 'What is picked drops out, and everything else the filters allow comes in.', run: (app) => app.invertSelection() },
];
