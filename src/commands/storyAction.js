// ANIMATION's action dialogs (TRANSFORM COMPONENTS, AUTO EXPLODE, SHOW / HIDE, OPACITY, CAPTURE VIEW): one action added
// to the current storyboard at the playhead (Start) over its Duration, shown live as it is set (the canvas plays it at
// its end), one undo step on OK. Transform has the move handle (arrows and squares move, the ring turns about its axis).
// A storyboard action's Edit (its bar's double-click on the time bar) opens the same dialog with its values.
import { FeatureCommand, inputError } from './feature.js';
import { TriadManip } from '../view/manipulators.js';
import { compItem } from '../app/selection.js';
import { findBody } from '../automation/refs.js';
import { actionLabel, SB, cleanAction, keepTime, evalStoryboard } from '../anim/storyboard.js';

const AXES = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
const TITLES = { transform: 'TRANSFORM COMPONENTS', explode: 'AUTO EXPLODE', visibility: 'SHOW / HIDE', opacity: 'OPACITY', view: 'CAPTURE VIEW' };
const LEN_STEP = 1 / 16;
const snap = (v, s) => (s ? Math.round(v / s) * s : v);

export class StoryActionCmd extends FeatureCommand {
  /** opts: {kind, edit (an action id), level ('one' | 'all'), show} */
  constructor(app, def, opts = {}) {
    super(app, def, null);
    this.ws = app.animWs;
    this.editId = opts.edit || null;
    this.orig = this.editId ? this.ws.current()?.actions.find((a) => a.id === this.editId) || null : null;
    this.kind = this.orig?.kind || opts.kind || 'transform';
    this.opts = opts;
  }
  get title() { return this.orig ? `EDIT ${actionLabel(this.orig, (t) => this.ws.nameOf(t))}`.toUpperCase() : TITLES[this.kind]; }

  async build(d) {
    const app = this.app, A = this.orig, k = this.kind;
    if (['transform', 'visibility', 'opacity'].includes(k)) {
      this.targets = d.selection('targets', 'Components', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select the components or bodies it acts on', describe: (it) => `${it.length} selected` });
      // automation: components or bodies by name
      this.targets.apply = (v) => {
        const items = [].concat(v ?? []).map((x) => {
          try { const c = app.findComp(x); if (c) return compItem(c); } catch { /* not a component */ }
          try { return { kind: 'body', bodyId: findBody(app, x) }; } catch { throw inputError(`Components: no component or body "${x}"`); }
        });
        this.targets.set(items);
      };
      if (A) this.targets.set(A.targets.map((t) => (t.kind === 'comp' ? compItem(t.id) : { kind: 'body', bodyId: t.id })));
      else {
        const pre = app.selection.filter((s) => s.kind === 'body' || s.kind === 'comp').map((s) => (s.kind === 'body' ? this.asTarget(s) : s));
        if (pre.length) this.targets.set(pre);
      }
    }
    if (k === 'transform') {
      this.dx = d.value('dx', 'Move X', { kind: 'length', expr: app.fmtLen(A?.move[0] ?? 0) });
      this.dy = d.value('dy', 'Move Y', { kind: 'length', expr: app.fmtLen(A?.move[1] ?? 0) });
      this.dz = d.value('dz', 'Move Z', { kind: 'length', expr: app.fmtLen(A?.move[2] ?? 0) });
      const axisName = A ? (Object.entries(AXES).find(([, v]) => v.every((x, i) => Math.abs(x - A.axis[i]) < 1e-9))?.[0] || 'Z') : 'Z';
      this.axis = d.dropdown('axis', 'Rotate About', Object.keys(AXES).map((n) => ({ value: n, label: `${n} Axis` })), axisName);
      this.deg = d.value('deg', 'Angle', { kind: 'angle', expr: `${A?.deg ?? 0} deg` });
    }
    if (k === 'explode') this.level = d.dropdown('level', 'Level', [{ value: 'one', label: 'One Level' }, { value: 'all', label: 'All Levels' }], A?.level || this.opts.level || 'all');
    if (k === 'visibility') this.show = d.dropdown('show', 'Show', [{ value: 'hide', label: 'Hide' }, { value: 'show', label: 'Show' }], (A ? A.show : this.opts.show) ? 'show' : 'hide');
    if (k === 'opacity') this.to = d.value('to', 'Opacity', { kind: 'scalar', expr: String(A?.to ?? 0.3), step: 0.1 });
    this.start = d.value('start', 'Start (s)', { kind: 'scalar', expr: String(A?.start ?? keepTime(this.ws.t)), step: 0.1 });
    if (k !== 'visibility') this.dur = d.value('dur', 'Duration (s)', { kind: 'scalar', expr: String(A?.dur ?? SB.actionSeconds), step: 0.1 });
    d.info({
      transform: 'Drag the handle (arrows and squares move, the ring turns) or type the move. The components go from where they are at Start to there over the Duration.',
      explode: this.orig ? 'How far each piece goes was worked out when this was added: delete it and add it again to work it out anew.' : 'Pulls the design apart from where it is at Start: One Level moves each top-level component as one piece, All Levels every body (screws out of their holes).',
      visibility: 'Shows or hides them at Start.',
      opacity: 'Fades them from what they show at Start to this (1 solid, 0 gone) over the Duration.',
      view: this.orig ? 'The camera goes to this view over the Duration. Update View takes the camera as it is now.' : 'The camera goes from the view before to the view on screen now over the Duration: turn and zoom the view first.',
    }[k]);
    if (k === 'view' && this.orig) {
      this.newCam = null;
      d.button('Update View', () => { this.newCam = this.ws.viewNow(); this.changed(); });
    }
  }

  /** A body picked: its top component (components move as one, as their parts do), else the body. */
  asTarget(it) {
    const c = this.app.topCompOf?.(it.bodyId);
    return c ? compItem(c) : { kind: 'body', bodyId: it.bodyId };
  }
  acceptPick(sel, it) {
    if (sel !== this.targets) return true;
    if (it.kind === 'face' || it.kind === 'body') {
      const t = this.asTarget(it);
      for (const k of Object.keys(it)) delete it[k];
      Object.assign(it, t);
    }
    return it.kind === 'comp' || it.kind === 'body';
  }

  targetList() {
    return (this.targets?.items || []).map((it) => (it.kind === 'comp' ? { kind: 'comp', id: it.comp } : { kind: 'body', id: it.bodyId }));
  }

  problem() {
    if (!this.start) return null;
    if (this.start.ok && (this.start.value < 0 || this.start.value > SB.maxSeconds)) return `Start: 0 to ${SB.maxSeconds} seconds`;
    if (this.dur?.ok && (this.dur.value < 0 || this.dur.value > SB.maxSeconds)) return `Duration: 0 to ${SB.maxSeconds} seconds`;
    if (this.to?.ok && (this.to.value < 0 || this.to.value > 1)) return 'Opacity: 0 (gone) to 1 (solid)';
    return null;
  }

  /** The action as the dialog has it (null while a box is wrong or nothing is picked). */
  action() {
    const vals = [this.start, this.dur, this.dx, this.dy, this.dz, this.deg, this.to].filter(Boolean);
    if (vals.some((v) => !v.ok) || this.problem()) return null;
    const k = this.kind;
    const base = { ...(this.orig || {}), id: this.orig?.id || 'preview', kind: k, start: this.start.value, dur: this.dur ? this.dur.value : 0 };
    if (this.targets) { base.targets = this.targetList(); if (!base.targets.length) return null; }
    if (k === 'transform') {
      Object.assign(base, { move: [this.dx.value, this.dy.value, this.dz.value], axis: AXES[this.axis.value], deg: this.deg.value });
      // the pivot: the middle of what moves, where it is at Start (kept while editing)
      if (!this.orig || this._pivotFor !== JSON.stringify([base.targets, base.start])) {
        this._pivotFor = JSON.stringify([base.targets, base.start]);
        this._pivot = this.ws.pivotOf(base.targets, base.start);
      }
      base.pivot = this.orig && this._pivotFor === JSON.stringify([this.orig.targets, this.orig.start]) ? this.orig.pivot : this._pivot;
    }
    if (k === 'explode') { base.level = this.level.value; base.offsets = this.orig && this.orig.level === base.level ? this.orig.offsets : this.ws.explodeAt(base.start, base.level); base.collapse = !!this.orig?.collapse; }
    if (k === 'visibility') base.show = this.show.value === 'show';
    if (k === 'opacity') base.to = this.to.value;
    if (k === 'view') base.cam = this.newCam || this.orig?.cam || this.ws.viewNow();
    return cleanAction(base);
  }

  changed() {
    if (!this.dlg) return;
    const p = this.problem();
    this.dlg.message(p || '', 'error');
    const a = this.action();
    this.preview(a);
    this.syncHandle(a);
    this.dlg.refresh();
  }

  /** The storyboard with this action in it, shown at its end (the camera stays where it is). */
  preview(a) {
    const ws = this.ws;
    const sb = ws.current() || { id: 'tmp', name: '', startView: null, actions: [] };
    const actions = sb.actions.filter((x) => x.id !== this.editId);
    if (a) actions.push(a);
    const t = a ? a.start + a.dur : ws.t;
    ws.showState(evalStoryboard({ ...sb, actions }, t, { bodiesOf: (tg) => ws.bodiesOf(tg) }));
  }

  // ------------------------------------------------------------------ the move handle (Transform)
  syncHandle(a) {
    if (this.kind !== 'transform') return;
    if (!a) { if (this.handle) { this.handle.dispose(); this.manips = []; this.handle = null; } return; }
    const o = a.pivot.map((v, i) => v + a.move[i]);
    const frame = { o, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
    if (!this.handle) {
      this.handle = new TriadManip(this.app, {
        frame, parts: { arrows: true, planes: true, rings: true, center: false },
        onStart: () => { this.drag0 = { m: [this.dx.value, this.dy.value, this.dz.value], deg: this.deg.value }; },
        onDrag: (hd, v, info) => this.drag(hd, v, info),
        onEnd: () => { this.drag0 = null; },
      });
      this.manips.push(this.handle);
    } else this.handle.set(frame);
  }
  drag(hd, v, info) {
    const s = this.drag0;
    if (!s) return;
    if (hd.kind === 'ring') {
      this.axis.value = 'XYZ'[hd.axes[0]];
      this.deg.expr = `${info?.shift ? Math.round((s.deg + v[0]) * 10) / 10 : Math.round(s.deg + v[0])} deg`;
    } else {
      const w = [0, 0, 0];
      if (hd.kind === 'axis') w[hd.axes[0]] = v[0];
      else { w[hd.axes[0]] = v[0]; w[hd.axes[1]] = v[1]; }
      const step = info?.shift ? 0 : LEN_STEP;
      [this.dx, this.dy, this.dz].forEach((b, i) => { if (w[i]) b.expr = this.app.fmtLen(snap(s.m[i] + w[i], step)); });
    }
    this.changed();
  }

  // ------------------------------------------------------------------ OK / Cancel
  async commit() {
    const p = this.problem();
    if (p) throw inputError(p);
    if (this.targets && !this.targets.items.length) throw inputError('Components: select the components or bodies it acts on');
    const a = this.action();
    if (!a) throw inputError('A box holds something that is not a number: fix the box marked red');
    const ws = this.ws;
    if (this.orig) this.made = ws.editAction(this.orig.id, a, `Edit ${actionLabel(this.orig, (t) => ws.nameOf(t))}`);
    else {
      const { id, ...fields } = a;
      void id;
      this.made = ws.addAction(this.kind === 'explode' && this.orig?.collapse ? 'collapse' : this.kind, fields);
    }
    ws.setTime(a.start + a.dur, { camera: false });
    this.cleanup();
  }
  async cancel() { this.cleanup(); this.ws.apply(); }
  cleanup() { super.cleanup(); this.ws.apply(); }
}
