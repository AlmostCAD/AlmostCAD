// Live parameter changes (sliders and machine-axis jogging): the model follows while a slider is dragged, and the
// whole gesture is ONE undo step. Rebuilds coalesce (a drag never queues more than one rebuild behind the running
// one), so the model trails the thumb by about one rebuild. Typed targets, Home and Center glide there.
//
//   live.begin(label)            start a gesture; returns it (the undo snapshot is taken at its first change)
//   live.set(name, value)        set a parameter (number in inches / degrees / count) and rebuild, no history entry
//   live.end()                   finish: one undo step named `label` when something changed, nothing otherwise
//   live.glide(targets, label)   {name: value} eased over ~0.9 s (one undo step); a new gesture stops it
//   live.idle()                  resolves when no gesture, glide or rebuild is pending
import { formatValueExpr } from './values.js';
import { leaderFor } from '../doc/motionlinks.js'; // 0.113.0 c114j

const GLIDE_MS = 900;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class LiveParams {
  constructor(app) {
    this.app = app;
    this.gesture = null; // {label, pushed}
    this.anim = null;
    this.pendingFrom = null;
    this.raf = 0;
    app.on('docLoaded', () => this.reset());
  }

  get active() { return !!this.gesture || !!this.anim; }

  begin(label) {
    this.stopGlide();
    if (this.gesture) this.end();
    this.gesture = { label, pushed: false };
    return this.gesture;
  }

  /** Set one parameter during a gesture (begins one when none is open). Returns true when the value changed. */
  set(name, value) {
    const doc = this.app.doc;
    // (0.113.0 c114j) a joint's motion a Motion Link drives moves its leader (and so itself)
    ({ name, value } = leaderFor(doc, name, value));
    const p = doc.param(name);
    if (!p || !Number.isFinite(value)) return false;
    if (!this.gesture) this.begin(`Change ${name}`);
    // (0.113.0 c114j) with contact sets on, the motion stops where their parts touch (motion/contact.js)
    if (this.app.contact?.guards(name)) return this.app.contact.request(name, value, this.gesture);
    const at = this.apply(name, value, this.gesture);
    if (at === null) return false;
    if (at >= 0) this.rebuild(at);
    this.app.emit('liveParam', { name, value: doc.paramValue(name) });
    return true;
  }

  /** Write a value into a gesture (its undo step taken at the first real change) -> where to rebuild from, or null. */
  apply(name, value, g) {
    const doc = this.app.doc;
    const p = doc.param(name);
    if (!p || !Number.isFinite(value)) return null;
    const expr = formatValueExpr(value, p.kind);
    if (p.expr === expr) return null;
    // the snapshot is taken at the first real change: a click that moves nothing leaves undo and redo alone
    if (g && !g.pushed) { doc.history.push(g.label); g.pushed = true; }
    doc.setParamExpr(name, expr);
    return doc.firstFeatureUsing([name]);
  }

  /** Rebuild from `from` on the next frame (calls in between merge; the regenerator queues at most one more run). */
  rebuild(from) {
    this.pendingFrom = this.pendingFrom === null ? from : Math.min(this.pendingFrom, from);
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const f = this.pendingFrom;
      this.pendingFrom = null;
      this.app.regenerate(f);
    });
  }

  end() {
    const g = this.gesture;
    if (!g) return;
    this.gesture = null;
    // (0.113.0 c114j) a contact set still working out where the parts touch: the step closes when it is done
    const busy = this.app.contact?.busy;
    if (busy) { busy.then(() => this.finish(g)); return; }
    this.finish(g);
  }

  finish(g) {
    if (!g.pushed) return;
    this.app.doc.touch(g.label);
    this.app.refreshToolbarState();
    this.app.emit('liveEnd', { label: g.label });
  }

  /** Ease parameters to targets ({name: value}) as one undo step; resolves true when moved, false when already there. */
  glide(targets, label) {
    const doc = this.app.doc;
    const from = {};
    for (const n of Object.keys(targets)) {
      const v = doc.paramValue(n);
      if (doc.param(n) && Number.isFinite(v) && Number.isFinite(targets[n])) from[n] = v;
    }
    const names = Object.keys(from).filter((n) => Math.abs(from[n] - targets[n]) > 1e-9);
    if (!names.length) return Promise.resolve(false);
    this.begin(label);
    return new Promise((resolve) => {
      const t0 = performance.now();
      const anim = { done: () => resolve(true), raf: 0 };
      this.anim = anim;
      const step = () => {
        if (this.anim !== anim) return;
        const t = Math.min(1, (performance.now() - t0) / GLIDE_MS);
        const k = ease(t);
        for (const n of names) this.set(n, t >= 1 ? targets[n] : from[n] + (targets[n] - from[n]) * k);
        if (t < 1) { anim.raf = requestAnimationFrame(step); return; }
        this.anim = null;
        this.end();
        resolve(true);
      };
      anim.raf = requestAnimationFrame(step);
    });
  }

  /** Stop a glide where it is (the part already moved stays, as one undo step). */
  stopGlide() {
    const a = this.anim;
    if (!a) return;
    this.anim = null;
    cancelAnimationFrame(a.raf);
    this.end();
    a.done();
  }

  /** Drop everything without touching the document (a new design was loaded). */
  reset() {
    const a = this.anim;
    this.anim = null;
    if (a) { cancelAnimationFrame(a.raf); a.done(); }
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.pendingFrom = null;
    this.gesture = null;
  }

  /** Resolves when no gesture, glide or rebuild is pending. */
  async idle() {
    for (let i = 0; i < 2000; i++) {
      const r = this.app.regen;
      if (this.gesture || this.anim || this.raf || this.app.contact?.busy) { await new Promise((res) => setTimeout(res, 16)); continue; }
      if (r.running) { await r.running.catch(() => {}); continue; }
      if (r.queued) { await new Promise((res) => setTimeout(res, 5)); continue; }
      return;
    }
  }
}
