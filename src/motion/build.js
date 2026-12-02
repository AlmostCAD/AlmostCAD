// Build steps, the app side (Stage 13b). The steps are kept in the design (doc.data.build), made from the exploded
// view, edited as undo steps (rename, note, order, merge, move bodies) and played: while the BUILD STEPS panel plays
// them the design shows as it stands at the current step — the steps before it in place, the step's own parts drawn
// orange and flying in from where the exploded view has them, the later steps not on yet. A modeling command, a
// sketch, the flat pattern or another workspace shows the design put together until it is done (as the exploded view
// does). The player draws through the exploded view's takeOver, so nothing else draws over it.
//
//   doc.data.build = {steps: [{id, name, bodies: [ids], note}]}            (absent: no build steps)
//
//   build.steps()              the steps as played and printed: the stored ones on the bodies that exist and show (a
//                              body hidden in the browser is left out), and "Other parts" for shown bodies in no step
//   build.make()               steps from the exploded view (an automatic one first when there is none); one undo step
//   build.open() / close()     start / stop playing (the panel does this when it opens and closes)
//   build.go(k)                show step k (1..n; 0 = the overview: everything pulled apart); first / prev / next /
//                              last / play / pause
//   build.rename(id, name), setNote(id, note), moveStep(id, dir), merge(id), remove(id), moveBodies(ids, id)
//   build.parts(i)             what step i puts on, counted like the bill of materials: [{item, qty, desc, detail}]
//   bomFor(bom, ids)           the bill of materials rows of some bodies, by section (the parts lists, the printed BOM)
import { uid } from '../core/events.js';
import { makeSteps, stepState, moveToStep, mergeIntoPrevious, swapSteps, removeStep } from './steps.js';
import { normExplode } from './exploder.js';
import { billOfMaterials } from '../parts/bom.js';

export const BUILD_CMD = 'motion.build';
export const OTHER_STEP = 'other';
const FLY_MS = 900;   // a step's parts fly in over this long (the exploded view's glide takes as long)
const HOLD_MS = 1300; // Play: how long a step stays before the next one comes
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** The stored steps with every field present (bad entries dropped). */
export function normBuild(b) {
  const steps = (Array.isArray(b?.steps) ? b.steps : [])
    .filter((s) => s && Array.isArray(s.bodies))
    .map((s) => ({ id: String(s.id || uid('step')), name: String(s.name ?? ''), bodies: s.bodies.map(String), note: String(s.note ?? '') }));
  return { steps };
}

export class BuildSteps {
  constructor(app) {
    this.app = app;
    this.active = false; // playing in the panel (the panel is open)
    this.want = 0;       // the step asked for (0 = the overview); k is the one shown, see below
    this.u = 1;          // how far the step's parts have flown in (1 = in place)
    this.anim = null;
    this.playing = false;
    this.timer = 0;
    this.bom = null;     // {key, promise} the bill of materials the parts lists count from
    app.on('docLoaded', () => { this.pause(); this.stopFly(); this.want = 0; this.u = 1; this.bom = null; this.changed(); });
    for (const ev of ['display', 'docRestored', 'regenerated']) app.on(ev, () => { this.bom = null; this.clamp(); });
    // a body shown or hidden in the browser joins or leaves the steps (several at once: one update)
    this.visTimer = 0;
    app.vp.on('visibility', () => {
      if (this.visTimer) return;
      this.visTimer = setTimeout(() => { this.visTimer = 0; this.clamp(); this.redraw(); }, 0);
    });
  }

  /**
   * The step shown: the one asked for, or the last there is when there are fewer for now (an undo, a step deleted, a
   * sketch early in the timeline leaving the later bodies out while it is open) — the step comes back with them.
   */
  get k() { return Math.min(this.want, this.steps().length); }

  saved() { return normBuild(this.app.doc.data.build); }
  has() { return this.saved().steps.length > 0; }

  /** The steps as played and printed (see the top of the file). */
  steps() {
    const vp = this.app.vp;
    const shows = (id) => { const b = vp.bodies.get(id); return !!b && b.visible !== false; };
    const out = this.saved().steps.map((s) => ({ ...s, bodies: s.bodies.filter(shows) })).filter((s) => s.bodies.length);
    if (!out.length) return out;
    const inSome = new Set(out.flatMap((s) => s.bodies));
    const loose = [...vp.bodies.values()].filter((b) => b.visible !== false && !inSome.has(b.id)).map((b) => b.id);
    if (loose.length) out.push({ id: OTHER_STEP, name: 'Other parts', bodies: loose, note: '', other: true });
    return out;
  }

  /** Steps from the exploded view (an automatic exploded view first when the design has none). False when empty. */
  make() {
    const app = this.app;
    const ex = app.exploder;
    const bodies = ex.bodies();
    if (!bodies.length) return false;
    const st = ex.saved();
    const fresh = !ex.has(st);
    const offsets = fresh ? ex.auto({ gap: st.gap, frames: st.frames }) : st.offsets;
    const nameOf = (id) => app.doc.bodyState(id).name || id;
    const steps = makeSteps(bodies, offsets, { nameOf }).map((s) => ({ id: uid('step'), name: s.name, bodies: s.bodies, note: '' }));
    app.editState('Make Build Steps', (d) => {
      if (fresh) d.data.explode = { ...st, offsets, amount: ex.amount };
      d.data.build = { steps };
    });
    this.want = Math.min(this.want, steps.length);
    this.changed();
    return true;
  }

  // ------------------------------------------------------------------ playing
  open() {
    if (this.active) return;
    this.active = true;
    this.clamp();
    this.app.exploder.takeOver(() => this.show());
    this.changed();
  }

  close() {
    if (!this.active) return;
    this.pause();
    this.stopFly();
    this.u = 1;
    this.active = false;
    this.app.exploder.release();
    this.changed();
  }

  /** Why the steps cannot play right now (null when they can): the exploded view's reasons. */
  blocked() {
    const why = this.app.exploder.blocked();
    return why ? why.replace('to see the exploded view', 'to play the steps') : null;
  }

  /** Draw the step shown (the exploded view's takeOver calls this). */
  show() {
    const app = this.app, vp = app.vp, ex = app.exploder;
    const saved = ex.saved();
    if (ex.blocked()) { vp.setStepView(null); vp.setExplode({}, 0); return; }
    const steps = this.steps();
    if (!steps.length || this.k === 0) {
      // no steps yet, or the overview: everything pulled apart
      vp.setStepView(null);
      vp.setExplode(saved.offsets, 1, { trails: saved.trails });
      return;
    }
    const st = stepState(steps, this.k);
    vp.setStepView({ hide: st.later, tint: st.now });
    const fly = {};
    if (this.u < 1) for (const id of st.now) if (saved.offsets[id]) fly[id] = saved.offsets[id];
    vp.setExplode(fly, 1 - this.u, { trails: saved.trails });
  }

  /** Show step k; moving forward the step's parts fly in. */
  go(k, { animate = true } = {}) {
    const n = this.steps().length;
    const to = Math.max(0, Math.min(n, Math.round(Number(k) || 0)));
    const forward = to > this.k;
    this.stopFly();
    this.want = to;
    if (animate && forward && to > 0) this.fly();
    else { this.u = 1; this.redraw(); }
    this.changed();
  }
  first() { this.pause(); this.go(0); }
  prev() { this.pause(); this.go(this.k - 1); }
  next() { this.pause(); this.go(this.k + 1); }
  last() { this.pause(); this.go(this.steps().length, { animate: false }); }

  /** Play: every step after the one shown flies in, one after another (from the start when at the end). */
  play() {
    const n = this.steps().length;
    if (!n || !this.active) return;
    if (this.k >= n) this.go(0, { animate: false });
    this.playing = true;
    this.changed();
    this.advance();
  }
  pause() {
    clearTimeout(this.timer);
    this.timer = 0;
    if (!this.playing) return;
    this.playing = false;
    this.changed();
  }
  advance() {
    if (!this.playing) return;
    const n = this.steps().length;
    if (this.k >= n) { this.pause(); return; }
    this.go(this.k + 1);
    this.timer = setTimeout(() => this.advance(), FLY_MS + HOLD_MS);
  }

  fly() {
    this.u = 0;
    const t0 = performance.now();
    const anim = { raf: 0 };
    this.anim = anim;
    const step = () => {
      if (this.anim !== anim) return;
      const t = Math.min(1, (performance.now() - t0) / FLY_MS);
      this.u = t >= 1 ? 1 : ease(t);
      this.redraw();
      if (t < 1) { anim.raf = requestAnimationFrame(step); return; }
      this.anim = null;
    };
    anim.raf = requestAnimationFrame(step);
    this.redraw();
  }
  stopFly() {
    if (!this.anim) return;
    cancelAnimationFrame(this.anim.raf);
    this.anim = null;
    this.u = 1;
  }

  redraw() { if (this.active) this.app.exploder.apply(); }
  /** The steps changed (an undo, an edit, a body shown or hidden): the panel and the view follow (k stays in range). */
  clamp() {
    if (this.want > this.steps().length) this.u = 1;
    this.changed();
  }
  changed() { this.app.emit('buildSteps', { k: this.k, n: this.steps().length, playing: this.playing, active: this.active }); }

  // ------------------------------------------------------------------ editing (each one undo step)
  edit(label, fn) {
    const next = fn(this.saved().steps.map((s) => ({ ...s, bodies: [...s.bodies] })));
    this.app.editState(label, (d) => { if (next.length) d.data.build = { steps: next }; else delete d.data.build; });
    this.clamp();
    this.redraw();
  }
  indexOf(steps, id) { return steps.findIndex((s) => s.id === id); }

  rename(id, name) {
    const nm = String(name || '').trim();
    if (!nm) return;
    if (id === OTHER_STEP) {
      // naming the parts in no step makes them a step of their own
      const loose = this.steps().find((s) => s.id === OTHER_STEP)?.bodies || [];
      this.edit('Rename Step', (steps) => [...steps, { id: uid('step'), name: nm, bodies: loose, note: '' }]);
      return;
    }
    this.edit('Rename Step', (steps) => steps.map((s) => (s.id === id ? { ...s, name: nm } : s)));
  }
  setNote(id, note) {
    const text = String(note ?? '').trim();
    if (id === OTHER_STEP) {
      const loose = this.steps().find((s) => s.id === OTHER_STEP)?.bodies || [];
      this.edit('Step Note', (steps) => [...steps, { id: uid('step'), name: 'Other parts', bodies: loose, note: text }]);
      return;
    }
    this.edit('Step Note', (steps) => steps.map((s) => (s.id === id ? { ...s, note: text } : s)));
  }
  /** Step one place earlier (dir -1) or later (dir 1); the step shown stays the one shown. */
  moveStep(id, dir) {
    const at = this.indexOf(this.saved().steps, id) + 1; // 1-based place before the move
    if (at < 1) return;
    const to = at + dir;
    if (to < 1 || to > this.saved().steps.length) return;
    if (this.k === at) this.want = to;
    else if (this.k === to) this.want = at;
    this.edit(dir < 0 ? 'Move Step Up' : 'Move Step Down', (steps) => swapSteps(steps, at - 1, to - 1));
  }
  merge(id) {
    this.edit('Merge Steps', (steps) => {
      const i = this.indexOf(steps, id);
      return i < 1 ? steps : mergeIntoPrevious(steps, i);
    });
  }
  remove(id) {
    this.edit('Delete Step', (steps) => {
      const i = this.indexOf(steps, id);
      if (i < 0) return steps;
      return steps.length > 1 ? removeStep(steps, i) : [];
    });
  }
  /** Bodies into a step (the "Other parts" step: out of every step). */
  moveBodies(ids, id) {
    const list = [...new Set(ids)].filter((x) => this.app.vp.bodies.has(x));
    if (!list.length) return;
    this.edit('Move to Step', (steps) => {
      if (id === OTHER_STEP) {
        const set = new Set(list);
        return steps.map((s) => ({ ...s, bodies: s.bodies.filter((x) => !set.has(x)) })).filter((s) => s.bodies.length);
      }
      const i = this.indexOf(steps, id);
      return i < 0 ? steps : moveToStep(steps, list, i);
    });
  }

  // ------------------------------------------------------------------ parts lists
  /** The bill of materials the parts lists count from (made again after each rebuild, rename or undo; fresh: now). */
  bomData({ fresh = false } = {}) {
    if (!this.bom || fresh) this.bom = billOfMaterials(this.app);
    return this.bom;
  }

  /** What step i (0-based, of steps()) puts on: [{item, qty, desc, detail, material}] in bill of materials order. */
  async parts(i, steps = this.steps()) {
    const s = steps[i];
    if (!s) return [];
    return bomFor(await this.bomData(), new Set(s.bodies)).flatMap((sec) => sec.rows);
  }
}

/**
 * The bill of materials rows of the bodies `ids` (a Set), counted on those bodies only, by section:
 * [{label, rows: [{item, qty, desc, detail, material}]}] (sections with nothing left out).
 */
export function bomFor(bom, ids) {
  const out = [];
  for (const sec of bom.sections) {
    const rows = [];
    for (const r of sec.rows) {
      const qty = r.bodyIds.filter((id) => ids.has(id)).length;
      if (qty) rows.push({ item: r.item, qty: r.qty === r.bodyIds.length ? qty : Math.round((qty * r.qty) / r.bodyIds.length), desc: r.desc, detail: r.detail || '', material: r.material || '' });
    }
    if (rows.length) out.push({ label: sec.label, rows });
  }
  return out;
}

export { normExplode };
