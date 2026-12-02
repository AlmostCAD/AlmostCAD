// Motion studies at work (MOTION > Motion Study): the Sliders panel's MOTION rows scrub a study,
// Play runs it in its seconds, Crash Check samples it. A study is design data (doc.data.motions), saved and deleted as
// one undo step each (app.editState: nothing rebuilds); moving through a study is a live gesture (LiveParams): one undo
// step per scrub, typed place or play. The study logic is pure (study.js); this is where it meets the design.
//
//   motion.list()                    the studies (stored shape)
//   motion.get(idOrName)             one of them, or null
//   motion.save(study, label)        add (no id yet) or replace (by id) as one undo step; returns the stored study
//   motion.remove(id)                delete as one undo step
//   motion.problems(study)           [{step, field, text}]: what keeps it from running
//   motion.tNow(study)               where the axes stand on it (0..1), or null when they were moved off it by hand
//   motion.valuesAt(study, t)        {param: value} at t
//   motion.scrub(study, t)           move to t inside the gesture that is open (the panel's drag)
//   motion.goTo(study, t, opts)      move to t as one undo step ({glide: true} eases there)
//   motion.play(study) -> Promise    run from where it stands (from the start at its end or off it), one undo step;
//                                    resolves true when it ran to the end, false when paused or interrupted
//   motion.pause()                   stop a play where it is (the part already played stays, as one undo step)
//   motion.playing                   {id, t} while one plays
//   motion.studyInUse()              the study last played, scrubbed, moved or saved (else the first): Crash Check's
import { uid } from '../core/events.js';
import { references } from '../core/expr.js';
import { normalizeStudy, valuesAt, tAtValues, studyProblems, studyParams, cachedEval, playT } from './study.js';
import { isDriven, machineAxes } from './values.js';

export class MotionStudies {
  constructor(app) {
    this.app = app;
    this.current = null;  // the play running: {id, t, gesture, raf, resolve}
    this.last = null;     // {id, t, vals}: where the panel or a play last put a study (a study that comes back to where
                          // it began matches at both ends; the place it was put wins)
    this.inUse = null;    // the id of the study last played, scrubbed, moved or saved (MOTION > Crash Check checks it)
    app.on('docLoaded', () => { this.stop(); this.last = null; this.inUse = null; });
  }

  get playing() { return this.current ? { id: this.current.id, t: this.current.t } : null; }

  // ------------------------------------------------------------------ the studies
  list() { return (this.app.doc.data.motions || []).map((m) => normalizeStudy(m)); }

  /** A study given as itself (its steps), or by its id or name. */
  resolve(study) {
    if (study && typeof study === 'object' && Array.isArray(study.steps)) return normalizeStudy(study);
    return this.get(study);
  }

  /** A study by its id, or by its name (any case). */
  get(key) {
    if (!key) return null;
    if (typeof key === 'object') key = key.id;
    const all = this.list();
    return all.find((m) => m.id === key) || all.find((m) => m.name.toLowerCase() === String(key).trim().toLowerCase()) || null;
  }

  /** Add or replace a study as one undo step (its id kept, or a new one); returns the study as stored. */
  save(study, label) {
    const s = normalizeStudy(study);
    if (!s.id) s.id = uid('motion');
    this.app.editState(label || `Motion Study ${s.name}`, (doc) => {
      const list = (doc.data.motions ||= []);
      const i = list.findIndex((m) => m.id === s.id);
      if (i >= 0) list[i] = s; else list.push(s);
    });
    this.last = null;
    this.inUse = s.id;
    return s;
  }

  /**
   * The study in use: the one last played, scrubbed, moved or saved, else the first. (Not `current`: that is the play
   * running, and an own property of that name hid the method, so MOTION > Crash Check failed.)
   */
  studyInUse() { return this.get(this.inUse) || this.list()[0] || null; }

  remove(id) {
    const s = this.get(id);
    if (!s) return false;
    if (this.current?.id === s.id) this.pause();
    this.app.editState(`Delete Motion Study ${s.name}`, (doc) => { doc.data.motions = (doc.data.motions || []).filter((m) => m.id !== s.id); });
    return true;
  }

  // ------------------------------------------------------------------ values
  kindOf(param) { return this.app.doc.param(param)?.kind || 'length'; }

  /** A from / to read in its parameter's units (inches, degrees), in this design's parameters. */
  evaluator() {
    const doc = this.app.doc;
    return cachedEval((expr, param) => doc.evalExpr(expr, this.kindOf(param)));
  }

  problems(study) {
    const doc = this.app.doc;
    const s = this.resolve(study) || normalizeStudy({});
    const axes = machineAxes(doc).filter((a) => a.active);
    return studyProblems(s, {
      travelOf: (n) => {
        const a = axes.find((x) => x.param === n);
        return a && Number.isFinite(a.min) && Number.isFinite(a.max) && a.max > a.min ? { min: a.min, max: a.max, name: a.letter } : null;
      },
      fmt: (v, n) => (this.kindOf(n) === 'angle' ? this.app.fmtAng(v) : this.kindOf(n) === 'length' ? this.app.fmtLen(v) : String(+v.toFixed(4))),
      params: new Set(Object.keys(doc.data.params)),
      drivenOf: (n) => { const p = doc.param(n); return p && isDriven(p.expr) ? p.expr : null; },
      ev: (e, n) => doc.evalExpr(e, this.kindOf(n)),
      movedBy: (expr, names) => {
        let refs = [];
        try { refs = references(String(expr)); } catch { return null; }
        if (!refs.length) return null;
        for (const n of names) {
          if (refs.includes(n)) return n;
          const follow = doc.dependents(n);
          if (refs.some((r) => follow.has(r))) return n;
        }
        return null;
      },
    });
  }

  valuesAt(study, t, ev = this.evaluator()) { const s = this.resolve(study); return s ? valuesAt(s, t, ev) : {}; }

  /** The parameters' values now. */
  valuesNow(study) {
    const doc = this.app.doc;
    const out = {};
    for (const p of studyParams(study)) out[p] = doc.paramValue(p);
    return out;
  }

  /** Where the axes stand on the study (0..1), or null when they are somewhere it never goes. */
  tNow(study, ev = this.evaluator()) {
    const s = this.resolve(study);
    if (!s) return null;
    const cur = this.valuesNow(s);
    if (this.current?.id === s.id) return this.current.t;
    const l = this.last;
    if (l && l.id === s.id && Object.keys(cur).every((p) => Math.abs((l.vals[p] ?? NaN) - cur[p]) <= 1e-4)) return l.t;
    return tAtValues(s, cur, ev);
  }

  // ------------------------------------------------------------------ moving
  /** Set the study's parameters to their values at t inside the open gesture (each is one live change). */
  scrub(study, t, ev = this.evaluator()) {
    const s = this.resolve(study);
    if (!s) return {};
    const tt = Math.min(1, Math.max(0, Number(t) || 0));
    const vals = valuesAt(s, tt, ev);
    for (const [n, v] of Object.entries(vals)) this.app.live.set(n, v);
    this.last = { id: s.id, t: tt, vals };
    this.inUse = s.id;
    return vals;
  }

  /** Move to t as one undo step: at once, or eased ({glide: true}). Resolves when there. */
  async goTo(study, t, { glide = false, label } = {}) {
    const s = this.resolve(study);
    if (!s) return {};
    const tt = Math.min(1, Math.max(0, Number(t) || 0));
    const vals = valuesAt(s, tt, this.evaluator());
    const lbl = label || `Move ${s.name}`;
    if (glide) await this.app.live.glide(vals, lbl);
    else {
      this.app.live.begin(lbl);
      for (const [n, v] of Object.entries(vals)) this.app.live.set(n, v);
      this.app.live.end();
    }
    this.last = { id: s.id, t: tt, vals };
    this.inUse = s.id;
    return vals;
  }

  /**
   * Run the study in its seconds from where it stands (from the start when it stands at the end or off the study), as
   * one undo step; another gesture (a slider grabbed, a command started) stops it where it is.
   */
  play(study) {
    const s = this.get(study);
    if (!s) return Promise.resolve(false);
    this.pause();
    const live = this.app.live;
    const ev = this.evaluator();
    let t0 = this.tNow(s, ev);
    if (t0 === null || t0 >= 1 - 1e-6) t0 = 0;
    const gesture = live.begin(`Play ${s.name}`);
    const ms = Math.max(0.05, s.seconds * (1 - t0)) * 1000;
    return new Promise((resolve) => {
      const p = { id: s.id, t: t0, gesture, raf: 0, resolve };
      this.current = p;
      this.app.emit('motionPlay', { id: s.id, playing: true });
      const start = performance.now();
      const step = () => {
        if (this.current !== p) return;
        if (live.gesture !== gesture) { this.finish(p, false); return; } // something else took over the model
        const u = Math.min(1, (performance.now() - start) / ms);
        p.t = playT(t0, u);
        this.scrub(s, p.t, ev);
        if (u >= 1) { this.finish(p, true); return; }
        p.raf = requestAnimationFrame(step);
      };
      step(); // the first place at once (a jump to the start when it plays again)
    });
  }

  finish(p, done) {
    if (this.current !== p) return;
    this.current = null;
    cancelAnimationFrame(p.raf);
    if (this.app.live.gesture === p.gesture) this.app.live.end();
    this.app.emit('motionPlay', { id: p.id, playing: false });
    p.resolve(done);
  }

  pause() { if (this.current) this.finish(this.current, false); }

  /** Drop a play without an undo step (a new design was loaded: LiveParams forgot its gesture already). */
  stop() {
    const p = this.current;
    if (!p) return;
    this.current = null;
    cancelAnimationFrame(p.raf);
    p.resolve(false);
  }
}
