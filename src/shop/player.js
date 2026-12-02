// SHOP workspace: the playback clock every simulation runs on. A simulation loads a duration, the moments a Step
// lands on (a part, a bend, a weld) and an apply(t) that puts the machine and the work where they are at time t; the
// player plays it at a speed (1x, 4x, 16x ...), pauses, steps, scrubs, and tells the bar and the panel (events).
import { Emitter } from '../core/events.js';

export class Player extends Emitter {
  constructor() {
    super();
    this.clear();
    this._tick = this._tick.bind(this);
  }

  /** Nothing loaded. */
  clear() {
    this.pause();
    this.duration = 0;
    this.t = 0;
    this.marks = [];
    this.apply = null;
    this.label = '';
    this.speed = 1;
    this.speeds = [1];
    this.emit?.('load');
  }

  /**
   * Load a simulation. sim: { duration (s), marks: [{ t, label }] (where Step lands: sorted), apply(t), label (the
   * bar's name: 'Toolpath', 'Bends' ...), speeds: [1, 4, 16], speed }
   */
  load(sim) {
    this.pause();
    this.duration = Math.max(0, sim.duration || 0);
    this.marks = (sim.marks || []).filter((m) => Number.isFinite(m.t)).sort((a, b) => a.t - b.t);
    this.apply = sim.apply || null;
    this.label = sim.label || '';
    this.speeds = sim.speeds?.length ? sim.speeds : [1];
    this.speed = this.speeds.includes(sim.speed) ? sim.speed : this.speeds[0];
    this.t = 0;
    this.emit('load');
    this.seek(0);
  }

  get loaded() { return !!this.apply; }
  get atEnd() { return this.t >= this.duration - 1e-9; }

  /** Go to time t (clamped: before the start is the start, past the end the end; not a number, the start) and show it. */
  seek(t) {
    const v = Number(t);
    this.t = Number.isNaN(v) ? 0 : Math.max(0, Math.min(this.duration, v));
    try { this.apply?.(this.t); } catch (e) { console.error(e); this.pause(); }
    this.emit('time', this.t);
  }

  play() {
    if (!this.loaded || this.playing) return;
    if (this.atEnd) this.seek(0);
    this.playing = true;
    this._last = performance.now();
    this._raf = requestAnimationFrame(this._tick);
    this.emit('state', true);
  }
  pause() {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this._raf);
    this.emit('state', false);
  }
  toggle() { if (this.playing) this.pause(); else this.play(); }

  _tick(now) {
    if (!this.playing) return;
    const dt = Math.min(0.1, Math.max(0, (now - this._last) / 1000));   // a stall (a busy frame) never jumps far
    this._last = now;
    const t = this.t + dt * this.speed;
    if (t >= this.duration) { this.seek(this.duration); this.pause(); this.emit('end'); return; }
    this.seek(t);
    this._raf = requestAnimationFrame(this._tick);
  }

  setSpeed(k) {
    if (!(k > 0)) return;
    this.speed = k;
    this.emit('speed', k);
  }

  /** The index of the mark at or before t (-1 before the first). */
  markIndex(t = this.t) {
    let k = -1;
    for (let i = 0; i < this.marks.length; i++) if (this.marks[i].t <= t + 1e-6) k = i;
    return k;
  }
  /** Step: to the next mark (or the end) / back to the previous one (or the start). */
  next() {
    this.pause();
    const m = this.marks.find((x) => x.t > this.t + 1e-6);
    this.seek(m ? m.t : this.duration);
  }
  prev() {
    this.pause();
    const before = this.marks.filter((x) => x.t < this.t - 1e-6);
    this.seek(before.length ? before[before.length - 1].t : 0);
  }
  first() { this.pause(); this.seek(0); }
  last() { this.pause(); this.seek(this.duration); }
  goMark(i) { const m = this.marks[i]; if (m) { this.pause(); this.seek(m.t); } }
}

/** m:ss (or h:mm:ss) for the bar and the panels. */
export function clock(s) {
  const v = Math.max(0, Math.round(s || 0));
  const hh = Math.floor(v / 3600), mm = Math.floor((v % 3600) / 60), ss = v % 60;
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}
