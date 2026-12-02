// Move/Copy in a sketch (#86): the picked sketch objects moved, turned or copied with the handle Move/Copy uses on bodies - Free Move
// (the arrows and the flat square in the sketch plane, the turn dot about its normal, the centre ball, Set Pivot),
// Translate (X / Y), Rotate (about a centre point), Point to Point and Point to Position - the same dialog rows and
// the value box beside the handle. Drags land on 1/16" and whole degrees (Shift: free).
//
// The sketch's own constraints and dimensions still hold: what they pin (a corner on the origin, a
// horizontal line asked to turn) stays where they hold it, and the dialog says so. Create Copy copies the geometry
// (points shared by the copied curves stay shared) and leaves the originals. One undo step in the sketch; Cancel or
// Esc puts everything back. Pure sketch data: no timeline feature (the sketch's own edit is the change).
import { CommandDialog } from '../ui/dialog.js';
import { TriadManip } from '../view/manipulators.js';
import { h, iconEl } from '../ui/dom.js';
import { MOVE_TYPES } from '../commands/movetypes.js';
import { entPoints, isCurve } from './model.js';
import { copyEntities } from './ops.js';

const LEN_STEP = 1 / 16;
const DEG_TEXT = (v) => `${+(+v).toFixed(4)} deg`;
const snapTo = (v, step) => (step ? Math.round(v / step) * step : v);
const PIVOT_HINT = 'Click a sketch point for the pivot, or drag the handle; then ✓';
/** How far the solved geometry may sit from where the move asked before the dialog says the constraints held it. */
const HELD_TOL = 1e-4;

const ROWS = {
  free: ['dx', 'dy', 'angle'],
  translate: ['dx', 'dy'],
  rotate: ['center', 'angle'],
  p2p: ['from', 'to'],
  p2pos: ['from', 'px', 'py'],
};
const ALL_ROWS = ['dx', 'dy', 'angle', 'center', 'from', 'to', 'px', 'py'];

/** The 2-D move: p -> R(a) (p - c) + c + d (a in degrees, about the pivot c). */
export function moveMap({ c = [0, 0], d = [0, 0], a = 0 } = {}) {
  const r = (a * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
  return (p) => {
    const x = p[0] - c[0], y = p[1] - c[1];
    return [c[0] + x * cs - y * sn + d[0], c[1] + x * sn + y * cs + d[1]];
  };
}

/**
 * The same move written about another pivot (Set Pivot: the geometry stays where it is): d' = d + (I - R)(c - c').
 */
export function samePlaceAbout({ c, d, a }, c2) {
  const r = (a * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
  const w = [c[0] - c2[0], c[1] - c2[1]];
  const Rw = [w[0] * cs - w[1] * sn, w[0] * sn + w[1] * cs];
  return { c: c2.slice(), d: [d[0] + w[0] - Rw[0], d[1] + w[1] - Rw[1]], a };
}

/** The sketch points a set of entities moves: every point of the picked curves, and picked points (never the origin or projected ones). */
export function movingPoints(sk, ids) {
  const out = new Set();
  for (const id of ids) {
    const e = sk.ents[id];
    if (!e || e.origin || e.ref) continue;
    if (e.t === 'point') out.add(id);
    else for (const p of entPoints(e)) out.add(p);
  }
  return [...out].filter((p) => sk.ents[p] && !sk.ents[p].origin && !sk.ents[p].ref);
}

/** What the picked ids can be: curves and points of this sketch, not the origin and not projected geometry. */
export function movable(sk, id) {
  const e = sk.ents[id];
  return !!e && !e.origin && !e.ref && (isCurve(e) || e.t === 'point');
}

export class SketchMoveCmd {
  constructor(app) {
    this.app = app;
    this.ed = app.sketch;
    this.sk = this.ed.sk;
    this.id = 'sk.move';
    this.manips = [];
    this.manip = null;
    this.P = null;            // the pivot (sketch u, v) once set or first placed
    this.settingPivot = false;
    this.held = false;
    this.inSketch = true;     // the sketch editor leaves presses, drags and boxes to this command while it is open
  }

  get hint() { return this.settingPivot ? PIVOT_HINT : this.dlg?.activeSel?.prompt; }

  start() {
    const app = this.app, ed = this.ed;
    ed.setTool(null);
    this.snap = ed._snap();
    this.dlg = new CommandDialog(app, { title: 'MOVE/COPY', icon: 'move-copy', onOK: () => this.commit(), onCancel: () => this.cancel() });
    const d = this.dlg;
    // Move Object: in a sketch, the fourth choice is the one there is
    this.object = d.dropdown('object', 'Move Object', [{ value: 'sketch', label: 'Sketch Objects' }], 'sketch');
    this.object.el.disabled = true;
    this.ents = d.selection('ents', 'Sketch Objects', { filter: new Set(['sketchEnt']), multi: true, prompt: 'Select sketch objects to move' });
    this.type = d.seg('type', 'Move Type', MOVE_TYPES, 'free');
    this.pivotBtn = h('button', { title: 'Set Pivot', 'aria-label': 'Set Pivot', onclick: () => this.togglePivot() }, iconEl('set-pivot'));
    this.pivotRow = d.custom(h('div', { class: 'seg seg-one' }, this.pivotBtn), 'Set Pivot');
    this.dx = d.value('dx', 'X Distance', { kind: 'length', expr: '0 in' });
    this.dy = d.value('dy', 'Y Distance', { kind: 'length', expr: '0 in' });
    this.center = d.selection('center', 'Center Point', { filter: new Set(['sketchPoint']), prompt: 'Select the point to turn about' });
    this.angle = d.value('angle', 'Angle', { kind: 'angle', expr: '0 deg' });
    this.from = d.selection('from', 'Origin Point', { filter: new Set(['sketchPoint']), prompt: 'Select the origin point' });
    this.to = d.selection('to', 'Target Point', { filter: new Set(['sketchPoint']), prompt: 'Select the target point' });
    this.px = d.value('px', 'X Position', { kind: 'length', expr: '0 in' });
    this.py = d.value('py', 'Y Position', { kind: 'length', expr: '0 in' });
    this.copy = d.check('copy', 'Create Copy', false);
    this.note = d.info('');
    // what was picked before Move/Copy comes in
    const pre = ed.selectedIds().ents.filter((id) => movable(this.sk, id));
    if (pre.length) this.ents.set(pre.map((id) => this.entItem(id)));
    d.onChange((id) => this.changed(id));
    app.setCommand(this);
    this.layout();
    d.refresh();
  }

  entItem(id) { return { kind: 'sketchEnt', id, key: `e:${id}` }; }
  pointItem(id, uv) { return { kind: 'sketchPoint', id, uv: uv.slice(), key: `p:${id || uv.map((v) => v.toFixed(6)).join(',')}` }; }

  // ------------------------------------------------------------------ rows and the handle per type
  layout() {
    const t = this.type.value;
    for (const id of ALL_ROWS) this.dlg.show(id, ROWS[t].includes(id));
    this.pivotRow.style.display = t === 'free' ? '' : 'none';
    for (const s of [this.center, this.from, this.to]) if (!ROWS[t].includes(s.id) && s.items.length) s.set([]);
    if (this.settingPivot && t !== 'free') this.togglePivot(false);
    if (t === 'p2pos') this.startPosition();
    const shown = (s) => ROWS[t].includes(s.id);
    const next = this.ents.items.length ? [this.center, this.from, this.to].find((s) => shown(s) && !s.items.length) : null;
    const act = this.dlg.activeSel;
    if (next) this.dlg.activateSelection(next);
    else if (act && act !== this.ents && !shown(act)) this.dlg.activateSelection(this.ents);
    this.apply();
    this.rebuildManip();
  }

  changed(id) {
    if (id === 'type') { this.layout(); return; }
    if (id === 'ents') {
      // the highlight follows the box; a new pick puts the pivot on what moves (until one is set)
      this.ed.sel.clear();
      for (const it of this.ents.items) this.ed.sel.add(it.key);
      if (!this.pivotSet) this.P = null;
      const t = this.type.value;
      const next = this.ents.items.length ? [this.center, this.from, this.to].find((s) => ROWS[t].includes(s.id) && !s.items.length) : null;
      if (next) this.dlg.activateSelection(next);
    }
    if (id === 'from' && this.type.value === 'p2pos') { this._posFrom = null; this.startPosition(); }
    this.apply();
    this.syncManip();
    this.updateManip();
    this.refreshHud();
  }

  num(inp) { return inp.ok ? inp.value : 0; }
  /** The pivot: the one set, else the middle of what moves (where the handle goes on the pick). */
  pivot() {
    if (this.P) return this.P;
    const pts = movingPoints(this.base(), this.ents.items.map((i) => i.id));
    if (!pts.length) return null;
    const sk = this.base();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { const e = sk.ents[p]; x0 = Math.min(x0, e.x); y0 = Math.min(y0, e.y); x1 = Math.max(x1, e.x); y1 = Math.max(y1, e.y); }
    this.P = [(x0 + x1) / 2, (y0 + y1) / 2];
    return this.P;
  }
  /** The sketch as it was when Move/Copy opened (what every preview starts from). */
  base() { return (this._base ||= JSON.parse(this.snap.sk)); }

  /** The move the fields hold: { c, d, a } (about c, in degrees), or null when it is not ready. */
  move() {
    const t = this.type.value;
    if (t === 'free') { const c = this.pivot(); return c ? { c, d: [this.num(this.dx), this.num(this.dy)], a: this.num(this.angle) } : null; }
    if (t === 'translate') return { c: [0, 0], d: [this.num(this.dx), this.num(this.dy)], a: 0 };
    if (t === 'rotate') { const c = this.center.items[0]?.uv; return c ? { c, d: [0, 0], a: this.num(this.angle) } : null; }
    const a = this.from.items[0]?.uv;
    if (!a) return null;
    if (t === 'p2p') { const b = this.to.items[0]?.uv; return b ? { c: [0, 0], d: [b[0] - a[0], b[1] - a[1]], a: 0 } : null; }
    return { c: [0, 0], d: [this.num(this.px) - a[0], this.num(this.py) - a[1]], a: 0 };
  }

  /**
   * The preview: the sketch put back as it opened, the move applied (to copies when Create Copy is on), then solved
   * with the moved points as targets - the sketch's constraints still hold.
   */
  apply() {
    const ed = this.ed;
    ed._restore(this.snap);
    this.copies = null;
    this.held = false;
    const ids = this.ents.items.map((i) => i.id).filter((id) => movable(this.sk, id));
    const mv = this.move();
    if (!ids.length || !mv) { this.note.textContent = ''; ed.solve({ analyze: false }); this.ed.render(); return; }
    const f = moveMap(mv);
    if (this.copy.value) {
      const r = copyEntities(this.sk, ids, f);
      this.copies = r.ids;
      ed.sel.clear();
      for (const id of r.ids) ed.sel.add(`e:${id}`);
      ed.solve({ analyze: false });
    } else {
      const pts = movingPoints(this.sk, ids);
      const want = new Map(pts.map((p) => [p, f([this.sk.ents[p].x, this.sk.ents[p].y])]));
      for (const [p, q] of want) { this.sk.ents[p].x = q[0]; this.sk.ents[p].y = q[1]; }
      ed.solve({ drag: pts.map((p) => ({ id: p, x: want.get(p)[0], y: want.get(p)[1] })), analyze: false });
      // the profiles where the curves went (a drag solve leaves them as they were)
      ed.refreshRegions();
      // the constraints won somewhere: say so (and leave the geometry where they hold it)
      for (const [p, q] of want) {
        const e = this.sk.ents[p];
        if (e && Math.hypot(e.x - q[0], e.y - q[1]) > HELD_TOL) { this.held = true; break; }
      }
      ed.sel.clear();
      for (const it of this.ents.items) ed.sel.add(it.key);
    }
    this.note.textContent = this.held
      ? 'The sketch\'s constraints hold part of it in place (a point on the origin, a horizontal or vertical line asked to turn, a dimension to what stays). Delete those constraints to move it freely.'
      : '';
    this.note.style.color = this.held ? 'var(--warn)' : '';
    ed.render();
  }

  // ------------------------------------------------------------------ the handle
  /** The handle's frame in the model: the sketch's axes turned by the move, at the pivot as moved. */
  handleFrame() {
    const t = this.type.value;
    const fr = this.ed.frame;
    const mv = this.move();
    let uv, a = 0;
    if (t === 'free') { const c = this.pivot(); if (!c) return null; uv = [c[0] + this.num(this.dx), c[1] + this.num(this.dy)]; a = this.num(this.angle); }
    else if (t === 'translate') { const c = this.pivot(); if (!c) return null; uv = [c[0] + this.num(this.dx), c[1] + this.num(this.dy)]; }
    else if (t === 'rotate') { if (!mv) return null; uv = mv.c; a = mv.a; }
    else if (t === 'p2pos') { if (!this.from.items.length) return null; uv = [this.num(this.px), this.num(this.py)]; }
    else return null;
    const r = (a * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
    const X = [0, 1, 2].map((i) => fr.x[i] * cs + fr.y[i] * sn);
    const Y = [0, 1, 2].map((i) => -fr.x[i] * sn + fr.y[i] * cs);
    const o = [0, 1, 2].map((i) => fr.o[i] + fr.x[i] * uv[0] + fr.y[i] * uv[1]);
    return { o, x: X, y: Y, z: fr.n || fr.z };
  }

  syncManip() {
    const want = this.ents.items.length > 0 && this.type.value !== 'p2p' && !!this.handleFrame();
    if (want !== !!this.manip) this.rebuildManip();
  }

  rebuildManip() {
    this.hideHud();
    for (const m of this.manips) m.dispose();
    this.manips = [];
    this.manip = null;
    const t = this.type.value;
    if (!this.ents.items.length || t === 'p2p') return;
    const fr = this.handleFrame();
    if (!fr) return;
    // only what moves in the sketch's plane: the X / Y arrows, the flat square, the turn about the normal, the ball
    const parts = t === 'free' ? { arrows: [0, 1], planes: [2], rings: [2], center: true }
      : t === 'rotate' ? { arrows: false, planes: false, rings: [2], center: false }
        : { arrows: [0, 1], planes: [2], rings: false, center: false };
    this.manip = new TriadManip(this.app, {
      frame: fr, parts, pivot: this.settingPivot,
      onStart: (hd) => this.dragStart(hd), onDrag: (hd, v, info) => this.drag(hd, v, info), onEnd: () => { this.drag0 = null; },
    });
    this.manips.push(this.manip);
  }

  updateManip() {
    if (!this.manip) return;
    const fr = this.handleFrame();
    if (fr) this.manip.set(fr);
    this.placeHud();
  }

  dragStart(hd) {
    this.drag0 = { c: this.pivot()?.slice(), d: [this.num(this.dx), this.num(this.dy)], a: this.num(this.angle), pos: [this.num(this.px), this.num(this.py)] };
    if (!this.settingPivot) this.showHud(hd);
  }

  /** A drag of the handle: v = the pointer's travel along the handle's axes (the sketch's, turned by the move), or degrees. */
  drag(hd, v, info = {}) {
    const s = this.drag0;
    if (!s) return;
    const t = this.type.value;
    const lstep = info.shift ? 0 : LEN_STEP, astep = info.shift ? 0.1 : 1;
    if (hd.kind === 'ring') {
      if (this.settingPivot) return;
      this.writeFields([[this.angle, DEG_TEXT(snapTo(s.a + v[0], astep))]]);
      return;
    }
    // the travel in the sketch's own axes (the handle is turned by Free Move's angle)
    const along = hd.kind === 'center' ? [v[0], v[1]] : hd.kind === 'plane' ? [v[0], v[1]] : (hd.axes[0] === 0 ? [v[0], 0] : [0, v[0]]);
    const a = t === 'free' && !this.settingPivot ? s.a : 0;
    const r = (a * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
    const w = [along[0] * cs - along[1] * sn, along[0] * sn + along[1] * cs];
    if (this.settingPivot) {
      // the pivot moves, the geometry stays: the same move written about the new pivot. The handle is drawn at the
      // pivot as moved and turned by the angle, so the pivot itself goes along the handle's travel unturned: c + along.
      const c2 = [s.c[0] + along[0], s.c[1] + along[1]];
      const m = samePlaceAbout({ c: s.c, d: s.d, a: s.a }, c2);
      this.P = m.c;
      this.pivotSet = true;
      this.writeFields([[this.dx, this.lenText(m.d[0])], [this.dy, this.lenText(m.d[1])]]);
      return;
    }
    if (t === 'p2pos') {
      this.writeFields([[this.px, this.lenText(snapTo(s.pos[0] + w[0], lstep))], [this.py, this.lenText(snapTo(s.pos[1] + w[1], lstep))]]);
      return;
    }
    this.writeFields([[this.dx, this.lenText(snapTo(s.d[0] + w[0], lstep))], [this.dy, this.lenText(snapTo(s.d[1] + w[1], lstep))]]);
  }

  /** A length as text: the shop's fractions when exact, else decimals (no move lost to rounding). */
  lenText(v) {
    const t = this.app.fmtLen(v);
    try { if (Math.abs(this.app.doc.evalExpr(t, 'length') - v) < 1e-7) return t; } catch { /* fall through */ }
    return `${+v.toFixed(6)} in`;
  }
  writeFields(pairs) {
    for (const [inp, text] of pairs) inp.expr = text;
    this.dlg._changed(pairs[0][0].id);
  }

  /** Point to Position: the position starts where the origin point is (so the fields read the point's own place). */
  startPosition() {
    const it = this.from.items[0];
    if (!it || this._posFrom === it.key) return;
    this._posFrom = it.key;
    this.px.expr = this.lenText(it.uv[0]);
    this.py.expr = this.lenText(it.uv[1]);
  }

  // ------------------------------------------------------------------ the value box beside the handle
  hudFields(hd) {
    const t = this.type.value;
    if (hd.kind === 'ring') return [this.angle];
    const lens = t === 'p2pos' ? [this.px, this.py] : [this.dx, this.dy];
    if (hd.kind === 'axis') return [lens[hd.axes[0]]];
    if (hd.kind === 'plane') return lens;
    return [];
  }
  showHud(hd) {
    this.hideHud();
    const fields = this.hudFields(hd);
    if (!fields.length || !this.manip) return;
    const wrap = h('div', { class: 'hud' });
    const boxes = fields.map((inp, i) => {
      const el = h('input', { value: inp.expr, spellcheck: 'false', title: inp.label, 'aria-label': inp.label });
      const set = () => { if (el.value.trim() !== inp.expr) inp.setExpr(el.value.trim()); };
      el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); set(); el.select(); }
        if (e.key === 'Escape') { e.preventDefault(); el.value = inp.expr; el.blur(); }
        if (e.key === 'Tab') { e.preventDefault(); set(); const nx = boxes[(i + (e.shiftKey ? -1 : 1) + boxes.length) % boxes.length]; nx.focus(); nx.select(); }
      });
      el.addEventListener('blur', set);
      return el;
    });
    wrap.append(...boxes);
    this.hud = { boxes, fields, hd, label: this.app.vp.addLabel(wrap, this.manip.anchorPoint(hd), { dx: 10, dy: -11 }) };
  }
  refreshHud() {
    if (!this.hud) return;
    this.hud.fields.forEach((inp, i) => { const el = this.hud.boxes[i]; if (document.activeElement !== el) el.value = inp.expr; });
    this.placeHud();
  }
  placeHud() { if (this.hud && this.manip) this.hud.label.set(this.manip.anchorPoint(this.hud.hd)); }
  hideHud() { this.hud?.label.remove(); this.hud = null; }

  // ------------------------------------------------------------------ Set Pivot
  togglePivot(on = !this.settingPivot) {
    if (on && (!this.ents.items.length || this.type.value !== 'free')) return;
    this.settingPivot = on;
    this.pivotBtn.classList.toggle('on', on);
    this.pivotBtn.replaceChildren(iconEl(on ? 'check' : 'set-pivot'));
    this.pivotBtn.title = on ? 'Done' : 'Set Pivot';
    this.manip?.setPivotLook(on);
    this.hideHud();
    this.app.updateHint();
  }
  /** A click while setting the pivot: a sketch point (or where the click lands in the sketch) - the geometry stays. */
  pivotPick(x, y) {
    const uv = this.pointAt(x, y)?.uv;
    if (!uv) return;
    const c = this.pivot();
    if (!c) return;
    // the point clicked is where the pivot is drawn (moved): before the move it was M^-1(uv) = c + R^-1 (uv - c - d)
    const d = [this.num(this.dx), this.num(this.dy)], a = this.num(this.angle);
    const r = (-a * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
    const q = [uv[0] - c[0] - d[0], uv[1] - c[1] - d[1]];
    const m = samePlaceAbout({ c, d, a }, [c[0] + q[0] * cs - q[1] * sn, c[1] + q[0] * sn + q[1] * cs]);
    this.P = m.c;
    this.pivotSet = true;
    this.writeFields([[this.dx, this.lenText(m.d[0])], [this.dy, this.lenText(m.d[1])]]);
  }

  // ------------------------------------------------------------------ picking in the sketch
  /** A sketch point under the cursor (a point, an end, a centre; else the snapped spot) -> { id, uv } | null. */
  pointAt(x, y) {
    const hit = this.ed.pickEntity(x, y, { curves: false });
    if (hit && this.sk.ents[hit.id]?.t === 'point') { const e = this.sk.ents[hit.id]; return { id: hit.id, uv: [e.x, e.y] }; }
    const s = this.ed.snap?.(x, y, {});
    if (s?.uv) return { id: s.point || null, uv: s.uv.slice() };
    const uv = this.ed.toUV(x, y);
    return uv ? { id: null, uv } : null;
  }

  pointerDown(info) {
    for (const m of this.manips) if (m.pointerDown(info)) { this._manipDrag = m; return true; }
    return false;
  }
  pointerMove(info) {
    if (this._manipDrag) { this._manipDrag.pointerMove(info); this.placeHud(); return true; }
    for (const m of this.manips) m.pointerMove(info);
    const sel = this.dlg?.activeSel;
    let hk = null;
    if (sel === this.ents) { const hit = this.ed.pickEntity(info.x, info.y); if (hit && movable(this.sk, hit.id)) hk = `e:${hit.id}`; }
    else if (sel) { const hit = this.ed.pickEntity(info.x, info.y, { curves: false }); if (hit) hk = `e:${hit.id}`; }
    if (hk !== this.ed.hover) { this.ed.hover = hk; this.ed.render(); }
    this.ed.showCoords(info);
    return true;
  }
  pointerUp(info) {
    if (this._manipDrag) { this._manipDrag.pointerUp(info); this._manipDrag = null; return true; }
    return false;
  }
  click(info) {
    if (this.settingPivot) { this.pivotPick(info.x, info.y); return true; }
    const sel = this.dlg?.activeSel;
    if (!sel) return true;
    if (sel === this.ents) {
      const hit = this.ed.pickEntity(info.x, info.y);
      if (hit && movable(this.base(), hit.id)) this.ents.add(this.entItem(hit.id));
      return true;
    }
    // a point box: a sketch point (picked where it was when Move/Copy opened, so it does not ride the preview)
    const p = this.pointAt(info.x, info.y);
    if (!p) return true;
    const b = p.id && this.base().ents[p.id];
    const uv = b && b.t === 'point' ? [b.x, b.y] : p.uv;
    this.dlg.pickItem(this.pointItem(p.id, uv));
    return true;
  }
  /** A window / crossing box in the sketch: its curves and points into the box. */
  regionSelect(reg, crossing) {
    if (this.dlg?.activeSel !== this.ents) return;
    const before = new Set(this.ed.sel);
    this.ed.boxSelect(reg, crossing, false);
    const got = this.ed.selectedIds().ents.filter((id) => movable(this.base(), id));
    this.ed.sel = before;
    const have = new Set(this.ents.items.map((i) => i.id));
    const add = got.filter((id) => !have.has(id)).map((id) => this.entItem(id));
    if (add.length) this.ents.set([...this.ents.items, ...add]);
  }
  dblclick() { return true; }
  key() { return false; }
  async enter() { if (this.dlg?.allValid()) await this.dlg.ok(); }

  // ------------------------------------------------------------------ OK / Cancel
  commit() {
    const ed = this.ed;
    // as the preview, from the sketch as it opened: one undo step in the sketch
    const keep = { copy: this.copy.value, ids: this.ents.items.map((i) => i.id), mv: this.move() };
    ed._restore(this.snap);
    if (keep.ids.length && keep.mv) {
      ed.begin(keep.copy ? 'Copy' : 'Move');
      this.apply();
    }
    this.finish();
    ed.sel.clear();
    if (this.copies) for (const id of this.copies) ed.sel.add(`e:${id}`);
    ed.solve();
  }
  cancel() {
    this.ed._restore(this.snap);
    this.finish();
    this.ed.sel.clear();
    this.ed.solve();
    this.dlg?.close();   // Esc on the canvas comes here through the app, not through the dialog's own Cancel
  }
  finish() {
    this.hideHud();
    for (const m of this.manips) m.dispose();
    this.manips = [];
    this.manip = null;
    this.ed.hover = null;
    if (this.app.command === this) this.app.endCommand();
  }
}

/** Opens Move/Copy on what is picked in the sketch (the SKETCH tab's MODIFY > Move/Copy, M). */
export function startSketchMove(app) {
  if (!app.sketch) return null;
  const cmd = new SketchMoveCmd(app);
  cmd.start();
  return cmd;
}
