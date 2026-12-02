// (0.114.0, round 2 follow-up) Contact sets in Component Drag: with Enable Contact Sets on, a component dragged in the
// canvas stops where one of its parts touches another member of its contact set, as a joint's motion does
// (motion/contact.js). The drag's position is not in the timeline yet (compDrag.js): the kernel is asked with the
// waiting positions as offsets (contactCheck's offsets), the pairs overlapping at the start of the drag are no contact,
// a long move is looked at in steps no longer than half the thinnest contact part, and the place between the last good
// one and the one asked is found by halving. Moves asked while one is worked out are merged: the newest wins.
import { contactSets, CONTACT_STEPS, CONTACT_VOLUME, MIN_STEP, MAX_PLACES } from './contact.js';

const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export class DragContact {
  constructor(app) {
    this.app = app;
    this.busy = null;   // a promise while moves are worked out
    this.want = null;   // the newest place asked: [dx, dy, dz]
    this.base = null;   // overlaps at the start of the drag: "a|b" -> volume
    this.stopped = null;
  }

  /** Do the contact sets guard a drag of component c? (on, and its parts are in a set in force with parts of others) */
  guards(c) {
    const app = this.app;
    if (!app.contact?.enabled || app._crashChecking) return false;
    const mine = new Set(app.dragBodiesOf(c));
    return contactSets(app).some((s) => s.groups.some((g) => g.some((id) => mine.has(id))) && s.groups.some((g) => g.some((id) => !mine.has(id))));
  }

  /** Every waiting position as body offsets, with the dragged component at d: { bodyId: [dx, dy, dz] }. */
  offsetsFor(cd, d) {
    const out = {};
    const add = (c, v) => { for (const id of this.app.dragBodiesOf(c)) { const o = out[id] || [0, 0, 0]; out[id] = [o[0] + v[0], o[1] + v[1], o[2] + v[2]]; } };
    for (const [c, v] of this.app.pendingPositions()) if (c !== cd.comp) add(c, v);
    add(cd.comp, d);
    return out;
  }

  /** The overlaps between members of the sets with the dragged component at d: "a|b" -> volume. */
  async overlaps(cd, d) {
    const app = this.app;
    const sets = contactSets(app).map((s) => s.groups);
    if (!sets.length) return new Map();
    const r = await app.kernel.call('contactCheck', { index: app.doc.marker - 1, sets, minVolume: CONTACT_VOLUME / 10, offsets: this.offsetsFor(cd, d) });
    return new Map(r.hits.map((h) => [[h.a, h.b].sort().join('|'), h.volume]));
  }

  worse(now) {
    for (const [k, v] of now) if (v > (this.base?.get(k) ?? 0) + CONTACT_VOLUME) return k;
    return null;
  }

  /** The longest move between two places looked at: half the thinnest part in the contact sets. */
  stepLength() {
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

  /** A drag begins (Component Drag on a guarded component): what overlaps already is no contact. */
  begin(cd) {
    this.base = null;
    this.stopped = null;
    this.want = null;
    this.busy = this.overlaps(cd, cd.prev).then((m) => { this.base = m; }).catch((e) => { console.warn('contact drag', e); this.base = new Map(); });
    const b = this.busy;
    b.finally(() => { if (this.busy === b) this.busy = null; });
  }

  /** A place asked by the pointer: worked out in turn (the newest kept); the drag shows where it may go. */
  request(cd, d) {
    this.want = d;
    if (this.looping) return;
    this.looping = true;
    const run = (async () => {
      try {
        if (this.busy) await this.busy;
        while (this.want) { const w = this.want; this.want = null; await this.step(cd, w); }
      } catch (e) { console.warn('contact drag', e); } finally { this.looping = false; }
    })();
    this.busy = run;
    run.finally(() => { if (this.busy === run) this.busy = null; });
  }

  async step(cd, d) {
    const app = this.app;
    const from = cd.d;
    const n = Math.min(MAX_PLACES, Math.max(1, Math.ceil(len(from, d) / this.stepLength())));
    let good = from, hit = null, at = d;
    for (let k = 1; k <= n; k++) {
      const v = k === n ? d : lerp(from, d, k / n);
      hit = this.worse(await this.overlaps(cd, v));
      if (hit) { at = v; break; }
      good = v;
    }
    if (hit) {
      // halve the way back to the last good place: the drag stops where the parts touch
      let lo = good, hi = at;
      for (let k = 0; k < CONTACT_STEPS; k++) {
        const mid = lerp(lo, hi, 0.5);
        if (this.worse(await this.overlaps(cd, mid))) hi = mid; else lo = mid;
      }
      good = lo;
      const [a, b] = hit.split('|');
      const first = !this.stopped;
      this.stopped = { comp: cd.comp, d: good, a, b };
      app.emit('contactStop', this.stopped);
      if (first) {
        const nm = (id) => app.doc.bodyState?.(id)?.name || id;
        app.toastContact?.(`Stopped at contact: ${nm(a)} touches ${nm(b)} (contact sets are on)`);
      }
    }
    cd.d = good;
    if (app.cdrag === cd || !app.cdrag) app.showPendingPositions(app.cdrag === cd ? { comp: cd.comp, d: good } : null);
  }
}
