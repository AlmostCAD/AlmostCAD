// Exploded view, the app side (Stage 13a). The design keeps the arrangement — how far each body is pulled out, fully
// apart (doc.data.explode, see explode.js) — and the viewport shows it at an amount between put together (0) and fully
// apart (1). The amount is a view setting like the camera: it is saved with the design, but it is never an undo step
// and an undo leaves it where it is. A modeling command, a sketch, the flat pattern or another workspace shows the
// design put together until it is done (picks, previews and dimensions are in model space); the Explode command shows
// the arrangement it is editing, fully apart.
//
//   doc.data.explode = {offsets: {bodyId: [dx, dy, dz]}, amount, trails, gap, frames}     (absent: no exploded view)
//
//   exploder.saved() / state()     the design's arrangement / the one on screen (the Explode command's while it is open)
//   exploder.has(state?)           some body is pulled out
//   exploder.amount                how far apart (0..1); setAmount(t) at once, glide(t) eased over ~0.9 s
//   exploder.shown()               the amount on screen (0 while something else uses the model)
//   exploder.blocked()             why it shows put together right now (null when it can show apart)
//   exploder.bodies(ids?)          the visible bodies (or `ids`) the way autoExplode takes them
//   exploder.auto(opts)            autoExplode over the visible bodies, or over `ids` with the rest staying put
//   exploder.edit(state) / endEdit()   the Explode command shows its working arrangement
//   exploder.commit(label, state, {show})  the arrangement into the design, one undo step
//   exploder.takeOver(fn) / release()       another view (the build step player) draws the bodies meanwhile
import { autoExplode } from './explode.js';

export const EXPLODE_CMD = 'motion.explode';
/** Commands that leave the exploded view showing: the Explode command itself and Look At (it only turns the camera). */
const SHOWS_APART = new Set([EXPLODE_CMD, 'lookAt']);
const GLIDE_MS = 900; // as the Sliders panel's Home / Center glide (motion/live.js)
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** The stored arrangement with every field present (bad entries dropped). */
export function normExplode(s) {
  const offsets = {};
  for (const [id, v] of Object.entries(s?.offsets || {})) {
    if (Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x)) && v.some((x) => x)) offsets[id] = v.map(Number);
  }
  return {
    offsets,
    amount: Number.isFinite(s?.amount) ? clamp01(s.amount) : 1,
    trails: s?.trails !== false,
    gap: Number.isFinite(s?.gap) && s.gap > 0 ? s.gap : null,
    frames: s?.frames === 'apart' ? 'apart' : 'together',
  };
}

export class Exploder {
  constructor(app) {
    this.app = app;
    this.amount = 1;     // how far apart the design shows: the one value used while the design is open
    this.working = null; // the Explode command's arrangement while it is open
    this.anim = null;
    const apply = () => this.apply();
    for (const ev of ['display', 'command', 'mode', 'workspace', 'docRestored']) app.on(ev, apply);
    app.on('docLoaded', () => {
      this.stopGlide();
      this.working = null;
      this.amount = normExplode(app.doc.data.explode).amount;
      this.apply();
    });
  }

  saved() { return normExplode(this.app.doc.data.explode); }
  state() { return this.working || this.saved(); }
  has(s = this.state()) { return Object.keys(s.offsets).length > 0; }

  blocked() {
    const app = this.app;
    if (app.workspace !== 'design') return 'Switch to the DESIGN workspace to see the exploded view.';
    if (app.mode === 'sketch') return 'Finish the sketch to see the exploded view.';
    if (app.mode === 'flat') return 'Finish the flat pattern to see the exploded view.';
    if (app.command && !SHOWS_APART.has(app.command.id)) return 'Finish or cancel the open command to see the exploded view.';
    return null;
  }

  shown() { return this.blocked() ? 0 : this.working ? 1 : this.amount; }

  /** Put the arrangement on screen at the amount it shows now (or let the view that took over draw it). */
  apply() {
    const s = this.state();
    // the amount is saved with the design but never rides an undo: an undo restores the arrangement, not the amount
    const d = this.app.doc.data;
    if (d.explode && d.explode.amount !== this.amount) d.explode.amount = this.amount;
    if (this.taker) this.taker();
    else this.app.vp.setExplode(s.offsets, this.shown(), { trails: s.trails });
    this.app.emit('explode', { amount: this.amount, shown: this.shown(), has: this.has(s) });
  }

  /**
   * Another view draws the bodies until release() (the build step player): apply() calls `fn` instead of showing the
   * exploded view. Sliding the amount ends it.
   */
  takeOver(fn) {
    this.stopGlide();
    this.taker = fn;
    this.apply();
  }
  release() {
    if (!this.taker) return;
    this.taker = null;
    this.app.vp.setStepView(null);
    this.apply();
  }

  /** How far apart (0..1), at once. Not an undo step; the design keeps it when saved. */
  setAmount(t) {
    if (this.taker) this.app.build?.close();
    this.stopGlide();
    const v = clamp01(Number(t) || 0);
    if (v === this.amount) return;
    this.amount = v;
    this.apply();
  }

  /** Ease the amount to t (Put Together / Pull Apart); resolves true when it moved. A new change stops it. */
  glide(t) {
    if (this.taker) this.app.build?.close();
    this.stopGlide();
    const a = this.amount, b = clamp01(Number(t) || 0);
    if (Math.abs(a - b) < 1e-6) return Promise.resolve(false);
    return new Promise((resolve) => {
      const t0 = performance.now();
      const anim = { done: resolve, raf: 0 };
      this.anim = anim;
      const step = () => {
        if (this.anim !== anim) return;
        const k = Math.min(1, (performance.now() - t0) / GLIDE_MS);
        this.amount = k >= 1 ? b : a + (b - a) * ease(k);
        this.apply();
        if (k < 1) { anim.raf = requestAnimationFrame(step); return; }
        this.anim = null;
        resolve(true);
      };
      anim.raf = requestAnimationFrame(step);
    });
  }

  /** Stop a glide where it is. */
  stopGlide() {
    const a = this.anim;
    if (!a) return;
    this.anim = null;
    cancelAnimationFrame(a.raf);
    a.done(false);
  }

  /** Visible bodies (or the given ids) as autoExplode takes them: id, kind, meta, part axis and model-space box. */
  bodies(ids = null) {
    const want = ids ? new Set(ids) : null;
    const out = [];
    for (const b of this.app.vp.bodies.values()) {
      if (want ? !want.has(b.id) : !b.visible) continue;
      const bb = b.mesh.geometry.boundingBox;
      if (!bb) continue;
      out.push({ id: b.id, kind: b.kind, meta: b.meta || {}, axis: b.axis || null, bbox: { min: bb.min.toArray(), max: bb.max.toArray() } });
    }
    return out;
  }

  /**
   * Automatic arrangement: every visible body, or only `ids` (arranged from where the one that stays is shown now;
   * every other body keeps its offset). Returns the full offsets map.
   */
  auto({ ids = null, gap = null, keep = null, frames = 'together', from = this.state().offsets } = {}) {
    if (!ids || !ids.length) return autoExplode(this.bodies(), { gap, keep, frames });
    const subset = this.bodies(ids);
    const set = new Set(subset.map((b) => b.id));
    const around = this.bodies().filter((b) => !set.has(b.id));
    const res = autoExplode(subset, { gap, keep, frames, from, around });
    const out = { ...from };
    for (const id of set) { if (res[id]) out[id] = res[id]; else delete out[id]; }
    return out;
  }

  /** The Explode command's working arrangement goes on screen (fully apart) until endEdit. */
  edit(state) {
    this.stopGlide();
    this.working = normExplode(state);
    this.apply();
  }
  endEdit() {
    if (!this.working) return;
    this.working = null;
    this.apply();
  }

  /**
   * The arrangement into the design as one undo step. show: a new or changed arrangement shows fully apart (false for
   * a change that moves nothing, like the trail lines).
   */
  commit(label, state, { show = true } = {}) {
    this.stopGlide();
    const had = this.has(this.saved());
    const next = normExplode(state);
    this.working = null;
    const any = this.has(next);
    if (any && show) this.amount = 1;
    next.amount = this.amount;
    this.app.editState(label, (d) => { if (any) d.data.explode = next; else delete d.data.explode; });
    this.apply();
    return { first: !had && any };
  }
}
