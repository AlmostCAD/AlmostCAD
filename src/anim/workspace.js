// The ANIMATION workspace: storyboards of the design (src/anim/storyboard.js) built action by action on a time bar (the
// STORYBOARD panel, src/ui/storyboardPanel.js) and played back in the canvas. It is a design-like workspace (picking,
// the browser, the selection as in DESIGN); entering puts DESIGN's timeline aside (the time bar takes its place) and
// leaving puts the design back exactly where it stood, the camera too.
//
//   app.animWs.data() / current() / setTime(t, {camera}) / play() / pause()
//   app.animWs.change(label, mutate(anim, sb)) one undo step (doc.data.animation)
//   app.animWs.addAction(kind, fields)            at the playhead, into the current storyboard (made when there is none)
//   app.animWs.stateAt(t)                         evalStoryboard of the current storyboard
import * as THREE from 'three';
import { cleanAnimation, cleanAction, evalStoryboard, explodeOffsets, duration, nextStoryboardName, ordered, keepTime, SB, mul4 } from './storyboard.js';
import { uid } from '../core/events.js';

export const ANIM = 'animation';
const newId = (p) => uid(p).replace(/[^A-Za-z0-9_-]/g, '');

export class AnimationWorkspace {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.designLike = true;
    this.active = false;
    this.t = 0;
    this.playing = false;
    this.fades = new Map();     // material uuid + opacity -> faded copy
    this.offs = [];
  }

  // ------------------------------------------------------------------ the storyboards
  data() { return cleanAnimation(this.app.doc.data.animation); }
  current() { const a = this.data(); return a.storyboards.find((s) => s.id === a.current) || null; }
  duration() { return duration(this.current()); }

  /** One undo step: mutate(anim, current storyboard (made when there is none and `make`)). */
  change(label, mutate, { make = false } = {}) {
    let out;
    this.app.editState(label, (doc) => {
      const a = cleanAnimation(doc.data.animation);
      let sb = a.storyboards.find((s) => s.id === a.current) || null;
      if (!sb && make) {
        sb = { id: newId('sb'), name: nextStoryboardName(a.storyboards), startView: this.viewNow(), actions: [] };
        a.storyboards.push(sb);
        a.current = sb.id;
      }
      out = mutate(a, sb);
      doc.data.animation = cleanAnimation(a);
    });
    this.app.emit('storyboard');
    this.apply();
    return out;
  }

  newStoryboard(name = null) {
    return this.change('New storyboard', (a) => {
      const sb = { id: newId('sb'), name: name || nextStoryboardName(a.storyboards), startView: this.viewNow(), actions: [] };
      a.storyboards.push(sb);
      a.current = sb.id;
      this.t = 0;
      return sb.id;
    });
  }
  /** Show another storyboard (not an undo step: which one shows is a view setting, saved with the design). */
  setCurrent(id) {
    const a = this.data();
    if (!a.storyboards.some((s) => s.id === id)) throw new Error(`There is no storyboard "${id}"`);
    this.app.doc.data.animation = { ...a, current: id };
    this.t = 0;
    this.app.emit('storyboard');
    this.apply({ camera: true });
  }
  renameStoryboard(id, name) {
    const n = String(name ?? '').trim();
    if (!n) throw new Error('Name: a name');
    if (this.data().storyboards.some((s) => s.id !== id && s.name === n)) throw new Error(`Name: "${n}" names another storyboard`);
    this.change('Rename storyboard', (a) => { const s = a.storyboards.find((x) => x.id === id); if (s) s.name = n.slice(0, 80); });
  }
  deleteStoryboard(id) {
    this.change('Delete storyboard', (a) => {
      a.storyboards = a.storyboards.filter((s) => s.id !== id);
      if (a.current === id) a.current = a.storyboards[0]?.id ?? null;
    });
    this.t = Math.min(this.t, this.duration());
    this.apply({ camera: true });
  }
  /** A storyboard by its name or id (the tool's words). */
  find(key) {
    const k = String(key ?? '').trim().toLowerCase();
    return this.data().storyboards.find((s) => s.id === key || s.name.toLowerCase() === k) || null;
  }

  // ------------------------------------------------------------------ actions
  /**
   * A new action at the playhead (or at fields.start) in the current storyboard: view (the camera as it is now),
   * transform, explode (level, offsets worked out from what shows now), collapse, visibility, opacity. Returns it.
   */
  addAction(kind, fields = {}) {
    const start = keepTime(Math.max(0, fields.start ?? this.t));
    let a = { id: newId('act'), kind: kind === 'collapse' ? 'explode' : kind, start, dur: fields.dur ?? SB.actionSeconds, targets: fields.targets || [] };
    if (kind === 'view') a.cam = fields.cam || this.viewNow();
    else if (kind === 'transform') {
      a.move = fields.move || [0, 0, 0];
      a.axis = fields.axis || [0, 0, 1];
      a.deg = fields.deg || 0;
      a.pivot = fields.pivot || this.pivotOf(a.targets, start);
    } else if (kind === 'explode') {
      a.level = fields.level === 'one' ? 'one' : 'all';
      a.offsets = fields.offsets || this.explodeAt(start, a.level);
      if (!Object.keys(a.offsets).length) throw new Error('Nothing to pull apart: show some bodies first');
    } else if (kind === 'collapse') {
      a.collapse = true;
      a.level = 'all';
      a.offsets = this.collapseAt(start);
      if (!Object.keys(a.offsets).length) throw new Error('Nothing is pulled apart at the playhead: add Auto Explode first');
    } else if (kind === 'visibility') a.show = fields.show !== false;
    else if (kind === 'opacity') a.to = fields.to ?? 0.3;
    a = cleanAction(a);
    if (!a) throw new Error(kind === 'view' ? 'The camera could not be read' : 'Pick the components or bodies it acts on');
    const words = { view: 'Add camera', transform: 'Add move', explode: 'Add explode', collapse: 'Add collapse', visibility: a.show ? 'Add show' : 'Add hide', opacity: 'Add fade' }[kind] || 'Add action';
    this.change(words, (anim, sb) => { sb.actions.push(a); }, { make: true });
    return a;
  }
  editAction(id, patch, label = 'Edit action') {
    let res = null;
    this.change(label, (a, sb) => {
      const i = sb?.actions.findIndex((x) => x.id === id) ?? -1;
      if (i < 0) throw new Error(`There is no action "${id}" in this storyboard`);
      const next = cleanAction({ ...sb.actions[i], ...patch, id, kind: sb.actions[i].kind });
      if (!next) throw new Error('That change leaves the action with nothing to act on');
      sb.actions[i] = next;
      res = next;
    });
    return res;
  }
  deleteAction(id) {
    this.change('Delete action', (a, sb) => { if (sb) sb.actions = sb.actions.filter((x) => x.id !== id); });
  }

  /** What a target stands for: a body, or every body of a component and the ones inside it. */
  bodiesOf(tg) {
    if (tg.kind === 'body') return this.vp.bodies.has(tg.id) ? [tg.id] : [];
    return (this.app.compBodies?.(tg.id) || []).map((b) => (typeof b === 'string' ? b : b.id)).filter((id) => this.vp.bodies.has(id));
  }
  nameOf(tg) {
    if (tg.kind === 'comp') return this.app.compName?.(tg.id) || tg.id;
    return this.app.doc.bodyState?.(tg.id)?.name || this.vp.bodies.get(tg.id)?.name || tg.id;
  }

  stateAt(t) { return evalStoryboard(this.current(), t, { bodiesOf: (tg) => this.bodiesOf(tg) }); }

  /** The box of bodies as they show at time t (their storyboard poses and exploded offsets). */
  boxAt(ids, t) {
    const st = this.stateAt(t);
    const box = new THREE.Box3();
    for (const id of ids) {
      const b = this.vp.bodies.get(id);
      if (!b?.mesh.geometry.boundingBox) continue;
      const m = new THREE.Matrix4();
      const o = this.vp.bodyOffset(id);
      m.makeTranslation(o[0], o[1], o[2]);
      const p = st.poses.get(id);
      if (p) m.multiply(new THREE.Matrix4().fromArray(p));
      box.union(b.mesh.geometry.boundingBox.clone().applyMatrix4(m));
    }
    return box;
  }
  pivotOf(targets, t) {
    const ids = [...new Set(targets.flatMap((tg) => this.bodiesOf(tg)))];
    const box = this.boxAt(ids, t);
    if (box.isEmpty()) return [0, 0, 0];
    const c = box.getCenter(new THREE.Vector3());
    return [c.x, c.y, c.z].map((v) => Math.round(v * 1e4) / 1e4);
  }
  /** Auto explode at time t: the shown bodies where they show then, pulled apart one level or all levels. */
  explodeAt(t, level) {
    const st = this.stateAt(t);
    const bodies = [];
    for (const b of this.vp.bodies.values()) {
      if (b.visible === false || st.hidden.has(b.id) || !b.mesh.geometry.boundingBox) continue;
      const box = this.boxAt([b.id], t);
      bodies.push({ id: b.id, kind: b.kind, meta: b.meta, axis: b.axis || null, bbox: { min: box.min.toArray(), max: box.max.toArray() } });
    }
    return explodeOffsets(bodies, { level, topOf: (id) => this.app.topCompOf?.(id) || null });
  }
  /** Collapse at time t: every explode before it taken back (its offsets the other way). */
  collapseAt(t) {
    const sum = {};
    for (const a of ordered(this.current())) {
      if (a.kind !== 'explode' || a.start > t) continue;
      for (const [id, v] of Object.entries(a.offsets)) sum[id] = (sum[id] || [0, 0, 0]).map((x, k) => x + v[k]);
    }
    const out = {};
    for (const [id, v] of Object.entries(sum)) if (v.some((x) => Math.abs(x) > 1e-9)) out[id] = v.map((x) => -x);
    return out;
  }

  // ------------------------------------------------------------------ the camera
  viewNow() {
    const nav = this.vp.nav;
    return { q: nav.quaternion().toArray(), target: nav.target.toArray(), dist: nav.dist, ortho: !!nav.orthoNow };
  }
  setView(v) { if (v) this.app.restoreView(v); }

  // ------------------------------------------------------------------ showing a time
  /** Show the storyboard at time t (camera: also move the camera, as playing and scrubbing do). */
  setTime(t, { camera = true } = {}) {
    this.t = Math.max(0, Math.min(SB.maxSeconds, Number(t) || 0));
    this.apply({ camera });
    this.app.emit('storyboardTime', this.t);
  }

  apply({ camera = false } = {}) {
    if (!this.active) return;
    const st = this.stateAt(this.t);
    this.showState(st);
    if (camera && st.camera) this.setView(st.camera);
  }

  /** Poses, hidden bodies and fades on the viewport's bodies. */
  showState(st) {
    const vp = this.vp;
    vp.animPose = st.poses.size ? st.poses : null;
    vp.animHide = st.hidden.size ? st.hidden : null;
    vp.animFade = st.opacity.size ? st.opacity : null;
    for (const b of vp.bodies.values()) { b.look = null; vp.placeBody(b); }
    vp.markSceneDirty();
    vp.requestRender();
  }
  clearState() {
    const vp = this.vp;
    vp.animPose = vp.animHide = vp.animFade = null;
    for (const b of vp.bodies.values()) { b.group.matrixAutoUpdate = true; b.look = null; vp.placeBody(b); }
    for (const m of this.fades.values()) m.dispose();
    this.fades.clear();
    vp.markSceneDirty();
    vp.requestRender();
  }

  /** The viewport's hooks: a body's storyboard pose on its offset, and its fade. */
  installHooks() {
    const vp = this.vp;
    vp.posePlace = (b, o) => {
      const p = vp.animPose?.get(b.id);
      if (!p) { if (!b.group.matrixAutoUpdate) { b.group.matrixAutoUpdate = true; b.group.updateMatrix(); } return; }
      b.group.matrixAutoUpdate = false;
      b.group.matrix.fromArray(mul4([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, o[0], o[1], o[2], 1], p));
    };
    vp.fadeBody = (b) => {
      const op = vp.animFade?.get(b.id);
      if (op === undefined) return;
      const fade = (m) => {
        const key = `${m.uuid}:${op.toFixed(2)}`;
        let c = this.fades.get(key);
        if (!c) {
          c = m.clone();
          c.transparent = true;
          c.opacity = (m.opacity ?? 1) * op;
          c.depthWrite = op > 0.95;
          this.fades.set(key, c);
        }
        return c;
      };
      b.mesh.material = Array.isArray(b.mesh.material) ? b.mesh.material.map(fade) : fade(b.mesh.material);
      b.edges.visible = op > 0.5 && vp.visualStyle !== 'shaded';
    };
  }
  removeHooks() { this.vp.posePlace = null; this.vp.fadeBody = null; }

  // ------------------------------------------------------------------ playing
  play() {
    const d = this.duration();
    if (!(d > 0)) return false;
    if (this.t >= d - 1e-6) this.t = 0;
    this.playing = true;
    let last = performance.now();
    const step = (now) => {
      if (!this.playing || !this.active) return;
      const dt = (now - last) / 1000;
      last = now;
      const t = this.t + dt;
      if (t >= d) { this.setTime(d); this.pause(); return; }
      this.setTime(t);
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
    this.app.emit('storyboardPlay', true);
    return true;
  }
  pause() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.app.emit('storyboardPlay', false);
  }

  // ------------------------------------------------------------------ entering and leaving
  async activate() {
    const app = this.app;
    this.active = true;
    app.ui.main.closest('#app')?.classList.add('anim-mode');
    this.saved = { view: this.viewNow(), groups: {} };
    for (const g of ['sketch', 'construct']) { this.saved.groups[g] = this.vp.groups[g].visible; this.vp.groups[g].visible = false; }
    this.installHooks();
    this.t = 0;
    const on = (ev, fn) => this.offs.push(app.on(ev, fn));
    // a rebuild makes the bodies again: their poses again; undo / redo: the storyboard as it is now
    on('regen', () => this.apply());
    on('docRestored', () => { this.app.emit('storyboard'); this.apply(); });
    on('docLoaded', () => { this.t = 0; this.app.emit('storyboard'); this.apply({ camera: true }); });
    app.storyboardPanel?.show(true);
    this.apply({ camera: true });
    app.browser?.render();
    app.emit('storyboard');
  }

  async deactivate() {
    const app = this.app;
    this.pause();
    for (const off of this.offs.splice(0)) { try { off(); } catch { /* gone */ } }
    this.active = false;
    this.clearState();
    this.removeHooks();
    for (const [g, v] of Object.entries(this.saved?.groups || {})) this.vp.groups[g].visible = v;
    app.ui.main.closest('#app')?.classList.remove('anim-mode');
    app.storyboardPanel?.show(false);
    if (this.saved?.view) this.setView(this.saved.view);
    app.browser?.render();
  }
}
