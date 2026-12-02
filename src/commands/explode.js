// MOTION > Explode (Stage 13a): pull the design apart to show how it goes together. Nothing in the model changes: the
// arrangement (how far each body comes out) is kept in the design and shown at the amount set in the Sliders panel.
// While the dialog is open the arrangement shows fully apart. Types:
//   Automatic  every visible body (or the ones picked) comes away from the biggest piece, which stays put; screws,
//              washers and nuts come out of their holes along their axis
//   Move       the picked bodies move by X / Y / Z distances from where they are now (or drag the arrows)
//   Put Back   the picked bodies (or all) go back where they belong
// OK makes it one undo step. The automation tool `explode` does the same (src/automation/api.js).
import * as THREE from 'three';
import { FeatureCommand } from './feature.js';
import { ArrowManip } from '../view/manipulators.js';
import { AXIS_COLORS } from '../view/construct.js';
import { moveOffsets, clearOffsets, autoGap } from '../motion/explode.js';

const TYPES = [{ value: 'auto', label: 'Automatic' }, { value: 'move', label: 'Move' }, { value: 'reset', label: 'Put Back' }];
const PROMPTS = { auto: 'All visible bodies (or pick some)', move: 'Select bodies to move', reset: 'All bodies (or pick some)' };
const INFO = {
  auto: 'Every body comes away from the biggest piece, which stays put; screws, washers and nuts come out of their holes. Slide it apart and back together in the Sliders panel.',
  move: 'Drag the arrows or type how far the bodies move from where they are now.',
  reset: 'The bodies go back where they belong.',
};
const LABELS = { auto: 'Explode', move: 'Move Exploded Bodies', reset: 'Put Back' };
const SPACING_ERROR = 'Spacing: must be more than zero';

export class ExplodeCmd extends FeatureCommand {
  async build(d) {
    const app = this.app;
    const ex = app.exploder;
    this.orig = ex.saved();
    this.arrows = null;
    const bodyCount = (it) => `${it.length} bod${it.length > 1 ? 'ies' : 'y'}`;
    const pre = app.selection.filter((s) => s.kind === 'body');
    // bodies picked first, or an exploded view already made, open on Move (Automatic would arrange it all over again)
    const type = pre.length || ex.has(this.orig) ? 'move' : 'auto';
    // the selections first, then the Type (as the family writes them)
    this.bodies = d.selection('bodies', 'Bodies', { filter: new Set(['body', 'face']), multi: true, min: 0, prompt: PROMPTS[type], describe: bodyCount });
    this.keep = d.selection('keep', 'Stays Put', { filter: new Set(['body', 'face']), min: 0, prompt: 'Biggest piece (or pick one)', describe: (it) => app.doc.bodyState(it[0].bodyId).name || 'Body' });
    this.type = d.dropdown('type', 'Type', TYPES, type);
    this.gap = d.value('gap', 'Spacing', { kind: 'length', expr: app.fmtLen(this.orig.gap ?? autoGap(ex.bodies())) });
    this.frames = d.dropdown('frames', 'Frame Members', [{ value: 'together', label: 'One Piece' }, { value: 'apart', label: 'Separate' }], this.orig.frames);
    this.dx = d.value('dx', 'X Distance', { kind: 'length', expr: '0 in' });
    this.dy = d.value('dy', 'Y Distance', { kind: 'length', expr: '0 in' });
    this.dz = d.value('dz', 'Z Distance', { kind: 'length', expr: '0 in' });
    this.trails = d.check('trails', 'Trail Lines', this.orig.trails);
    this.infoEl = d.info(INFO.auto);
    if (pre.length) this.bodies.set(pre);
    d.onChange((id) => { if (id === 'type') this.layout(); });
    this.layout();
  }

  /** Rows of the chosen type; Bodies is optional for Automatic and Put Back, needed for Move. */
  layout() {
    const t = this.type.value;
    const auto = t === 'auto';
    this.bodies.min = t === 'move' ? 1 : 0;
    this.bodies.prompt = PROMPTS[t];
    this.bodies.render();
    for (const id of ['keep', 'gap', 'frames']) this.dlg.show(id, auto);
    for (const id of ['dx', 'dy', 'dz']) this.dlg.show(id, t === 'move');
    // a hidden input never keeps picks or highlights
    if (!auto && this.keep.items.length) this.keep.set([]);
    if (this.dlg.activeSel !== this.bodies) this.bodies.activate();
    else this.app.updateHint(this.bodies.prompt);
    this.infoEl.textContent = INFO[t];
    this.dlg.refresh();
  }

  acceptPick(sel, it) { if (it.kind === 'face') { it.kind = 'body'; delete it.i; } return true; }

  ids() { return [...new Set(this.bodies.items.map((i) => i.bodyId))]; }
  moveBy() { return [this.dx, this.dy, this.dz].map((i) => (i.ok ? i.value : 0)); }

  /** Work out the arrangement from the one the design had and show it (fully apart) while the dialog is open. */
  changed() {
    if (!this.dlg || !this.type) return;
    const ex = this.app.exploder;
    const o = this.orig;
    const t = this.type.value;
    const ids = this.ids();
    let offsets = o.offsets;
    const extra = {};
    this.dlg.message('');
    if (t === 'auto') {
      const ok = this.gap.ok && this.gap.value > 0;
      if (this.gap.ok && !ok) this.dlg.message(SPACING_ERROR, 'error');
      offsets = ex.auto({ ids, gap: ok ? this.gap.value : null, keep: this.keep.items[0]?.bodyId || null, frames: this.frames.value, from: o.offsets });
      extra.gap = ok ? this.gap.value : o.gap;
      extra.frames = this.frames.value;
    } else if (t === 'move') {
      if (ids.length) offsets = moveOffsets(o.offsets, ids, this.moveBy());
    } else {
      offsets = clearOffsets(o.offsets, ids.length ? ids : null);
    }
    this.result = { ...o, ...extra, offsets, trails: this.trails.value };
    ex.edit(this.result);
    this.updateManips();
  }

  /** Move: an arrow per axis (X red, Y green, Z blue) whose tip is where the picked bodies are now. */
  updateManips() {
    const ids = this.type?.value === 'move' ? this.ids() : [];
    const vp = this.app.vp;
    const box = new THREE.Box3();
    for (const id of ids) {
      const bb = vp.bodies.get(id)?.mesh.geometry.boundingBox;
      if (!bb) continue;
      const o = this.orig.offsets[id] || [0, 0, 0];
      box.union(bb.clone().translate(new THREE.Vector3(o[0], o[1], o[2])));
    }
    if (box.isEmpty()) { this.disposeArrows(); return; }
    const c = box.getCenter(new THREE.Vector3()).toArray();
    const v = this.moveBy();
    const inputs = [this.dx, this.dy, this.dz];
    if (!this.arrows) {
      this.arrows = ['X', 'Y', 'Z'].map((a, i) => {
        const dir = [0, 0, 0];
        dir[i] = 1;
        const m = new ArrowManip(this.app, { origin: c, dir, value: v[i], color: AXIS_COLORS[a], onDrag: (val) => inputs[i].setExpr(this.app.fmtLen(val)) });
        this.manips.push(m);
        return m;
      });
    }
    // each arrow starts where the other two distances put the bodies
    this.arrows.forEach((m, i) => {
      const org = c.map((x, j) => (j === i ? x : x + v[j]));
      m.set(v[i], org);
    });
    vp.requestRender();
  }

  disposeArrows() {
    if (!this.arrows) return;
    for (const m of this.arrows) m.dispose();
    this.manips = this.manips.filter((m) => !this.arrows.includes(m));
    this.arrows = null;
  }

  async commit() {
    const app = this.app;
    // a spacing of zero or less does not go through (the dialog stays open and says why, as other dialogs do)
    if (this.type.value === 'auto' && !(this.gap.value > 0)) throw new Error(SPACING_ERROR);
    const r = app.exploder.commit(LABELS[this.type.value], this.result || this.orig);
    this.cleanup();
    // the first exploded view opens the Sliders panel, where it slides apart and back together
    if (r.first) app.sliders?.setOpen(true);
  }

  async cancel() {
    this.app.exploder.endEdit();
    this.cleanup();
  }

  cleanup() {
    this.arrows = null; // the shared cleanup disposes every manipulator
    super.cleanup();
  }
}
