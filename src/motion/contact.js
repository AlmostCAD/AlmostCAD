// (0.113.0 c114j) Contact sets: with Enable Contact Sets on, a part moved by a joint (the canvas drag, the Sliders, Drive
// Joints, a motion study played) stops where it touches another member of its contact set instead of passing through.
// Each move asked of a joint's motion goes through here while the design has an active contact set (LiveParams.set):
// the motion is set and the design rebuilt, the kernel asked whether two members of a set overlap more than they did
// when the gesture began (a pin already in its bore is no contact: contactCheck); when they do, the place between the
// last good one and the one asked is found by halving (CONTACT_STEPS times) and the motion stops there, touching.
// Moves asked while one is worked out are merged: the newest wins. Nothing is an undo step of its own: it all goes into
// the gesture's one step.
import { machineAxes } from './values.js';

export const CONTACT_STEPS = 10;    // halvings between the last good place and the one asked
export const CONTACT_VOLUME = 1e-4; // in³ of overlap more than at the start of the gesture that counts as running into it
export const ROT_STEP = 5;          // degrees: the longest turn between two places looked at
export const MIN_STEP = 0.05;       // in: the shortest slide between two places looked at
export const MAX_PLACES = 64;       // places looked at along one move at most

/** The contact sets in force: [{ feature, groups: [[bodyId...] per member] }] (two members at least). */
export function contactSets(app) {
  const doc = app.doc;
  const out = [];
  doc.features.forEach((f, i) => {
    if (f.type !== 'contactset' || i >= doc.marker || f.suppressed) return;
    const groups = [];
    for (const c of f.comps || []) { const ids = app.compById?.(c) ? app.compBodies(c) : []; if (ids.length) groups.push(ids); }
    for (const b of f.bodies || []) if (app.vp?.bodies?.has(b)) groups.push([b]);
    if (groups.length >= 2) out.push({ feature: f, groups });
  });
  return out;
}

export class ContactGuard {
  constructor(app) {
    this.app = app;
    this.busy = null;    // a promise while moves are worked out
    this.want = null;    // the newest move asked: { name, value, g }
    this.base = null;    // overlaps at the start of the gesture: "a|b" -> volume
    this.baseFor = null;
    this.stopped = null; // the last stop: { name, value, a, b }
    app.on('docLoaded', () => { this.want = null; this.base = null; this.baseFor = null; this.stopped = null; });
  }

  /** Are contact sets on (Enable Contact Sets) for this design? */
  get enabled() { return !!this.app.doc?.data?.contactOn; }

  /** Should a move of parameter `name` be checked for contact? (on, a set in force, and the name moves a joint) */
  guards(name) {
    if (!this.enabled || this.app._crashChecking) return false;
    if (!contactSets(this.app).length) return false;
    return machineAxes(this.app.doc).some((a) => a.param === name && a.active);
  }

  /** A move asked (LiveParams.set): worked out in turn, the newest one kept. -> true. */
  request(name, value, g) {
    this.want = { name, value, g };
    if (!this.busy) this.busy = this.loop().catch((e) => console.warn('contact', e)).finally(() => { this.busy = null; });
    return true;
  }

  async loop() {
    while (this.want) {
      const w = this.want;
      this.want = null;
      await this.step(w);
    }
  }

  /** The overlaps between members of the sets now: "a|b" -> volume. */
  async overlaps() {
    const app = this.app;
    const sets = contactSets(app).map((s) => s.groups);
    if (!sets.length) return new Map();
    const r = await app.kernel.call('contactCheck', { index: app.doc.marker - 1, sets, minVolume: CONTACT_VOLUME / 10 });
    return new Map(r.hits.map((h) => [[h.a, h.b].sort().join('|'), h.volume]));
  }

  /** The pairs overlapping more than at the start (null: none). */
  worse(now) {
    for (const [k, v] of now) if (v > (this.base?.get(k) ?? 0) + CONTACT_VOLUME) return k;
    return null;
  }

  async place(name, value, g) {
    const app = this.app;
    const at = app.live.apply(name, value, g);
    if (at !== null && at >= 0) await app.regenerate(at);
    return this.overlaps();
  }

  /** The longest move between two places looked at: half the thinnest contact part's size (a turn: ROT_STEP). */
  stepFor(name) {
    const a = machineAxes(this.app.doc).find((x) => x.param === name);
    if (a?.kind === 'rotary') return ROT_STEP;
    let thin = Infinity;
    for (const s of contactSets(this.app)) {
      for (const id of s.groups.flat()) {
        const g = this.app.vp.bodies.get(id)?.mesh?.geometry;
        if (!g) continue;
        if (!g.boundingBox) g.computeBoundingBox();
        const bb = g.boundingBox;
        thin = Math.min(thin, bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z);
      }
    }
    return Number.isFinite(thin) ? Math.max(MIN_STEP, thin / 2) : 1;
  }

  async step({ name, value, g }) {
    const app = this.app, doc = app.doc;
    if (!doc.param(name)) return;
    if (this.baseFor !== g) { this.baseFor = g; this.base = await this.overlaps(); this.stopped = null; }
    const from = doc.paramValue(name);
    // a long move is looked at in steps no longer than half the thinnest part, so nothing passes through unseen
    const n = Math.min(MAX_PLACES, Math.max(1, Math.ceil(Math.abs(value - from) / this.stepFor(name))));
    let good = from, hit = null, at = value;
    for (let k = 1; k <= n; k++) {
      const v = k === n ? value : from + ((value - from) * k) / n;
      hit = this.worse(await this.place(name, v, g));
      if (hit) { at = v; break; }
      good = v;
    }
    if (!hit) {
      app.emit('liveParam', { name, value: doc.paramValue(name) });
      return;
    }
    // halve the way back to the last good place: the motion stops where the parts touch
    let lo = good, hi = at;
    for (let k = 0; k < CONTACT_STEPS; k++) {
      const mid = (lo + hi) / 2;
      if (this.worse(await this.place(name, mid, g))) hi = mid; else lo = mid;
    }
    await this.place(name, lo, g);
    const [a, b] = hit.split('|');
    const first = !this.stopped;
    this.stopped = { name, value: lo, a, b };
    app.emit('liveParam', { name, value: doc.paramValue(name) });
    app.emit('contactStop', this.stopped);
    if (first) {
      const nm = (id) => app.doc.bodyState?.(id)?.name || id;
      app.toastContact?.(`Stopped at contact: ${nm(a)} touches ${nm(b)} (contact sets are on)`);
    }
  }
}
