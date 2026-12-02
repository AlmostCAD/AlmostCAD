// Sliders panel (MOTION): jog machine axes, drag pinned parameters and slide the exploded view apart; the model
// follows live. A floating canvas panel like the Sketch Palette, in four sections:
//   MACHINE AXES  one row per axis: coloured letter, slider over its travel, value box; Home and Center buttons. An
//                 axis that follows other parameters (a slide written from a handle's angle) shows greyed: it moves
//                 with them and is never jogged on its own
//   MOTION        one row per motion study: its name, a slider over the whole study (0-100 %), Play / Pause and Crash
//                 Check (motion/studies.js)
//   PARAMETERS    pinned parameters: name, slider over its range, value box; Pin Parameter
//   EXPLODE       how far apart the exploded view shows (0-100 %); Together and Apart buttons
//   FOLD          how far the sheet metal parts are folded (0 % flat - 100 % as modeled); Flat and Folded buttons
// Each drag, typed value, Home, Center or play is one undo step (LiveParams); the exploded view's amount is a view
// setting like the camera (motion/exploder.js), never an undo step. Pins are part of the design
// (doc.data.sliders = [{param, min, max, step}]); the panel's open state is a preference (prefs.slidersOpen).
import { h, iconEl, showMenu, modal, toast } from './dom.js';
import { frameWindow } from './winframe.js';
import { machineAxes, axisRange, axisColor, defaultRange, isDriven, clamp, formatValueExpr } from '../motion/values.js';
import { EXPLODE_CMD } from '../motion/exploder.js';
import { FOLD_CMD } from '../motion/folder.js';
import { timing } from '../motion/study.js';
import { snapTo } from '../core/units.js';

const READOUT_MS = 1500; // the jog readout in the corner stays this long after a move

const COLOR_CLASS = { red: 'c-red', green: 'c-green', blue: 'c-blue', orange: 'c-orange' };
const PERCENT = { min: 0, max: 100, step: 1 }; // the exploded view's amount row
const STUDY = { min: 0, max: 100, step: 0.1 }; // a motion study's row: fine enough to find the moment two parts meet

export class SlidersPanel {
  constructor(app) {
    this.app = app;
    this.open = !!app.prefs.slidersOpen;
    this.key = null;        // structure of the rows on screen (rebuilt only when it changes)
    this.rows = [];         // {type: 'axis' | 'param', id, param, label, kind, range, num, row, gesture}
    this.dragging = null;   // the range input under the pointer: never moved by an update
    this.knownAxes = null;  // axis ids seen so far: a new one opens the panel
    this.readout = '';
    this.readoutTimer = 0;
    this.body = h('div', { class: 'fpanel-body' });
    const head = h('div', { class: 'fpanel-head' }, h('span', { class: 'fp-title' }, 'SLIDERS'),
      h('span', { class: 'fp-btn', title: 'Collapse', onclick: () => this.el.classList.toggle('collapsed') }, iconEl('chevron-down')),
      h('span', { class: 'fp-btn', title: 'Close', onclick: () => this.setOpen(false) }, iconEl('close')));
    this.el = h('div', { id: 'sliders', class: 'fpanel' }, head, this.body);
    this.el.style.display = this.open ? '' : 'none';
    app.ui.canvasWrap.append(this.el);
    frameWindow(this.el, head, { key: 'sliders', minW: 200, minH: 90 });

    const refresh = () => this.update();
    for (const ev of ['regenerated', 'display', 'docRestored', 'workspace']) app.on(ev, refresh);
    // a command, a sketch or the flat pattern takes over the model: stop a glide or a play and show why the sliders wait
    for (const ev of ['command', 'mode']) app.on(ev, () => { if (this.blocked()) { app.live?.stopGlide(); app.motion?.pause(); } this.update(); });
    app.on('motionPlay', () => this.syncPlay());
    app.on('docLoaded', () => { this.knownAxes = null; this.key = null; this.update(); });
    app.on('liveParam', ({ name }) => { this.updateValues(); if (this.isAxisParam(name)) this.showReadout(); });
    app.on('liveEnd', () => { this.update(); this.clearReadoutSoon(); });
    app.on('explode', () => this.update());
    app.on('fold', () => this.update());
  }

  // ------------------------------------------------------------------ open / close
  toggle() {
    if (this.open && this.el.classList.contains('collapsed')) { this.el.classList.remove('collapsed'); return; }
    this.setOpen(!this.open);
  }

  setOpen(v) {
    this.open = !!v;
    this.el.style.display = this.open ? '' : 'none';
    if (this.open) this.el.classList.remove('collapsed');
    if (!!this.app.prefs.slidersOpen !== this.open) { this.app.prefs.slidersOpen = this.open; this.app.savePrefs(); }
    if (this.open) this.update(true);
  }

  /** Why the sliders cannot move the model right now (null when they can). */
  blocked() {
    const app = this.app;
    if (app.workspace !== 'design') return 'Switch to the DESIGN workspace to use the sliders.';
    if (app.mode === 'sketch') return 'Finish the sketch to use the sliders.';
    if (app.mode === 'flat') return 'Finish the flat pattern to use the sliders.';
    if (app.command) return 'Finish or cancel the open command to use the sliders.';
    return null;
  }

  // ------------------------------------------------------------------ rows
  /** What the rows show; `key` changes only when rows come, go or change kind. */
  structure() {
    const doc = this.app.doc;
    const axes = machineAxes(doc);
    const pins = (doc.data.sliders || []).filter((s) => doc.param(s.param));
    const block = this.blocked();
    const explode = !!this.app.exploder?.has(this.app.exploder.saved());
    const sheets = this.app.folder ? this.app.folder.parts().length : 0;
    const foldBad = this.app.folder ? this.app.folder.failed().map((x) => x.id).join(',') : '';
    const motion = this.app.motion;
    const studies = motion ? motion.list().map((m) => ({ m, problems: motion.problems(m) })) : [];
    const key = JSON.stringify([block, axes.map((a) => [a.id, a.letter, a.kind, a.active, a.driven && a.expr]),
      studies.map(({ m, problems }) => [m.id, m.name, m.seconds, m.steps, problems.map((p) => p.text)]),
      pins.map((s) => [s.param, doc.param(s.param).kind, isDriven(doc.param(s.param).expr)]), explode, sheets > 0, foldBad]);
    return { axes, studies, pins, block, explode, sheets, key };
  }

  update(force = false) {
    const s = this.structure();
    this.trackAxes(s.axes);
    if (!this.open) return;
    if (force || s.key !== this.key) this.build(s);
    this.updateValues();
  }

  /** A machine axis added since the last look (made by hand or by Claude) opens the panel. */
  trackAxes(axes) {
    const ids = new Set(axes.map((a) => a.id));
    const prev = this.knownAxes;
    this.knownAxes = ids;
    if (prev && !this.open && [...ids].some((id) => !prev.has(id))) this.setOpen(true);
  }

  build(s) {
    this.key = s.key;
    this.rows = [];
    this.dragging = null;
    const body = this.body;
    body.innerHTML = '';
    if (s.block) { body.append(h('div', { class: 'sl-hint' }, s.block)); return; }

    // machine axes straight in the body (as the palette writes its section), then the joints' motions (#87: a
    // revolute's rotation, a slider's slide, by their parameters' names), parameters as a group below a separator
    const maxes = s.axes.filter((a) => !a.joint), joints = s.axes.filter((a) => a.joint);
    if (maxes.length || !joints.length) {
      body.append(h('div', { class: 'dgroup-head' }, 'MACHINE AXES'));
      if (!maxes.length) body.append(h('div', { class: 'sl-hint' }, 'No machine axes yet — add one with Machine Axis on the SOLID tab, or join components with Joint (ASSEMBLE).'));
    }
    // names longer than a letter (X1, Rail, Rev1) get the parameter rows' name column
    this.el.classList.toggle('wide-axes', s.axes.some((a) => String(a.letter).length > 1));
    for (const a of maxes) body.append(this.axisRow(a));
    if (joints.length) {
      body.append(h('div', { class: 'dgroup-head' }, 'JOINTS'));
      for (const a of joints) body.append(this.axisRow(a));
    }
    if (s.axes.length) {
      // axes that follow others come along: Home and Center move the ones that can be jogged
      const live = s.axes.some((a) => a.active && !a.driven);
      body.append(h('div', { class: 'btn-row' },
        button('Home', 'home', () => this.homeAll(), !live, 'Move every machine axis to its home position (a joint to its rest)'),
        button('Center', 'midplane', () => this.centerAll(), !live, 'Move every machine axis to the middle of its travel (a joint to the middle of its limits)')));
    }

    // motion studies: right after the axes they drive
    if (this.app.motion) {
      const mo = h('div', { class: 'dgroup-body' });
      if (!s.studies.length) mo.append(h('div', { class: 'sl-hint' }, 'No motion study yet — make one with Motion Study on the SOLID tab.'));
      for (const st of s.studies) mo.append(...this.studyRow(st.m, st.problems));
      body.append(h('div', { class: 'dgroup' }, h('div', { class: 'dgroup-head' }, 'MOTION'), mo));
    }

    const params = h('div', { class: 'dgroup-body' });
    if (!s.pins.length) params.append(h('div', { class: 'sl-hint' }, 'No parameters pinned yet — pin one to drag it here.'));
    for (const pin of s.pins) params.append(this.paramRow(pin));
    const pinBtn = button('Pin Parameter', 'pin', () => showMenu(this.pinMenu(), { anchor: pinBtn }), false, 'Choose parameters to drag in this panel');
    params.append(h('div', { class: 'btn-row' }, pinBtn));
    body.append(h('div', { class: 'dgroup' }, h('div', { class: 'dgroup-head' }, 'PARAMETERS'), params));

    const ex = this.app.exploder;
    if (!ex) return;
    const apart = h('div', { class: 'dgroup-body' });
    if (!s.explode) apart.append(h('div', { class: 'sl-hint' }, 'No exploded view yet — make one with Explode on the SOLID tab.'));
    else {
      apart.append(this.explodeRow());
      apart.append(h('div', { class: 'btn-row' },
        button('Together', 'assemble', () => ex.glide(0), false, 'Put the design back together'),
        button('Apart', 'explode', () => ex.glide(1), false, 'Pull the design fully apart')));
    }
    body.append(h('div', { class: 'dgroup' }, h('div', { class: 'dgroup-head' }, 'EXPLODE'), apart));

    // FOLD (#87): the sheet metal parts from flat (0 %) to as modeled (100 %), a view as the exploded view's amount
    const fo = this.app.folder;
    if (!fo) return;
    const fold = h('div', { class: 'dgroup-body' });
    if (!s.sheets) fold.append(h('div', { class: 'sl-hint' }, 'No sheet metal parts yet — make one on the SHEET METAL tab.'));
    else {
      fold.append(this.foldRow());
      fold.append(h('div', { class: 'btn-row' },
        button('Flat', 'sm-unfold', () => fo.glide(0), false, 'Lay the sheet metal parts flat'),
        button('Folded', 'sm-refold', () => fo.glide(1), false, 'Fold the sheet metal parts up to how they are modeled')));
      const bad = fo.failed();
      if (bad.length) fold.append(h('div', { class: 'sl-hint' }, `${bad.length === 1 ? '1 part does' : `${bad.length} parts do`} not fold: ${bad.map((x) => `${this.app.doc.bodyState(x.id)?.name || 'a part'} (${x.why})`).join('; ')}`));
    }
    body.append(h('div', { class: 'dgroup' }, h('div', { class: 'dgroup-head' }, 'FOLD'), fold));
  }

  /** How far the sheet metal parts are folded, 0 % flat - 100 % as modeled: a view setting (no undo step, not saved). */
  foldRow() {
    const label = h('label', { title: 'How far the sheet metal parts are folded (0 % is flat, 100 % as modeled)' }, 'Folded');
    const range = h('input', { type: 'range', 'aria-label': 'How far the sheet metal parts are folded' });
    const num = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': 'How far the sheet metal parts are folded' });
    const row = h('div', { class: 'sl-row', dataset: { fold: 'amount' } }, label, range, num);
    const r = { type: 'fold', id: 'fold', param: null, label: 'Folded', kind: 'percent', range, num, row, gesture: null };
    this.wire(r);
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showMenu([{ label: 'Fold Animation', icon: 'fold-anim', action: () => this.app.runCommand(FOLD_CMD) }], { x: e.clientX, y: e.clientY });
    });
    this.rows.push(r);
    return row;
  }

  /** How far apart the exploded view shows, 0-100 %: a view setting (no undo step), saved with the design. */
  explodeRow() {
    const app = this.app;
    const ex = app.exploder;
    const label = h('label', { title: 'How far apart the exploded view shows (0 % is put together)' }, 'Amount');
    const range = h('input', { type: 'range', 'aria-label': 'Exploded view amount' });
    const num = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': 'Exploded view amount' });
    const row = h('div', { class: 'sl-row', dataset: { explode: 'amount' } }, label, range, num);
    const r = { type: 'explode', id: 'explode', param: null, label: 'Amount', kind: 'percent', range, num, row, gesture: null };
    this.wire(r);
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const st = ex.saved();
      showMenu([
        { label: 'Edit Exploded View', icon: 'edit', action: () => app.runCommand(EXPLODE_CMD) },
        { label: 'Trail Lines', checked: st.trails, action: () => ex.commit(st.trails ? 'Hide Trail Lines' : 'Show Trail Lines', { ...st, trails: !st.trails }, { show: false }) },
        { sep: true },
        { label: 'Delete Exploded View', icon: 'trash', action: () => ex.commit('Delete Exploded View', { ...st, offsets: {} }) },
      ], { x: e.clientX, y: e.clientY });
    });
    this.rows.push(r);
    return row;
  }

  axisRow(a) {
    const app = this.app;
    const kind = a.kind === 'rotary' ? 'angle' : 'length';
    const why = a.active ? null : a.feature.suppressed ? 'suppressed' : 'rolled back';
    // an axis that follows others (a slide written from a handle's angle) moves with them, as a driven parameter does
    const tip = a.driven ? `${a.letter} = ${a.expr} (it follows other parameters; change those instead)` : `${a.feature.name}${a.joint ? ` ${a.label.toLowerCase()}` : ''}${why ? ` (${why})` : ''}`;
    const off = !a.active || a.driven;
    const letter = h('label', { class: `sl-letter ${COLOR_CLASS[axisColor(a.letter)] || ''}`.trim(), title: tip }, a.letter);
    const range = h('input', { type: 'range', 'aria-label': `${a.letter} position` });
    const num = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': `${a.letter} position` });
    const row = h('div', { class: `sl-row axis${off ? ' off' : ''}`, dataset: { axis: a.letter } }, letter, range, num);
    range.disabled = num.disabled = off;
    const r = { type: 'axis', id: a.id, param: a.param, label: a.letter, kind, range, num, row, gesture: null };
    this.wire(r, `Jog ${a.letter}`);
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const ax = this.axisNow(r);
      if (!ax) return;
      const jog = ax.active && !ax.driven;
      showMenu([
        { label: ax.joint ? 'Go to Rest' : 'Go Home', icon: 'home', disabled: !jog, action: () => this.moveAxes(() => ax.home, `${ax.joint ? 'Rest' : 'Home'} ${ax.letter}`, ax.id) },
        { label: ax.joint ? 'Set Rest Here' : 'Set Home Here', icon: 'pin', disabled: !jog || !Number.isFinite(ax.pos), action: () => this.setHomeHere(ax) },
        { sep: true },
        { label: ax.joint ? 'Edit Joint' : 'Edit Feature', icon: 'edit', action: () => app.editFeature(ax.feature.id) },
      ], { x: e.clientX, y: e.clientY });
    });
    this.rows.push(r);
    return row;
  }

  /**
   * A motion study: its name, a slider over the whole study (0-100 %) and the place it stands ('—' when the axes were
   * moved off it by hand); Play / Pause and Crash Check under it. A study that cannot run shows greyed with why.
   */
  studyRow(m, problems) {
    const app = this.app;
    const bad = problems.length > 0;
    const tip = bad ? problems.map((p) => p.text).join('\n') : this.stepsText(m);
    const label = h('label', { title: tip }, m.name);
    const range = h('input', { type: 'range', 'aria-label': `${m.name} motion` });
    const num = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': `${m.name} motion` });
    const row = h('div', { class: `sl-row${bad ? ' off' : ''}`, dataset: { motion: m.id } }, label, range, num);
    range.disabled = num.disabled = bad;
    const r = { type: 'motion', id: m.id, param: null, label: m.name, kind: 'percent', range, num, row, gesture: null };
    this.wire(r, `Move ${m.name}`);
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showMenu([
        { label: 'Edit Motion Study…', icon: 'edit', action: () => app.runCommand('motion.study', { study: m.id }) },
        { label: 'Crash Check…', icon: 'crash-check', disabled: bad, action: () => app.runCommand('motion.crash', { study: m.id }) },
        { label: 'Motion Chart…', icon: 'motion-chart', disabled: bad, action: () => app.runCommand('motion.chart', { study: m.id }) },
        { label: 'Record Animation…', icon: 'record-animation', disabled: bad, action: () => app.runCommand('motion.record', { study: m.id }) },
        { sep: true },
        { label: 'Delete Motion Study', icon: 'trash', action: () => app.motion.remove(m.id) },
      ], { x: e.clientX, y: e.clientY });
    });
    this.rows.push(r);
    const play = button('Play', 'tl-play', () => this.togglePlay(m.id), bad, `Run ${m.name} in ${this.seconds(m.seconds)}`);
    play.dataset.play = m.id;
    const crash = button('Crash Check', 'crash-check', () => app.runCommand('motion.crash', { study: m.id }), bad, `Run ${m.name} and find parts that run into each other`);
    const chart = button('Chart', 'motion-chart', () => app.runCommand('motion.chart', { study: m.id }), bad, `Chart what each axis of ${m.name} does over its seconds`);
    this.syncPlay(play);
    return [row, h('div', { class: 'btn-row' }, play, crash, chart)];
  }

  /** A study's steps in words, for its row's tooltip: "Insert 0 in → 3 1/2 in (35 %), then Handle … ; 4.2 s". */
  stepsText(m) {
    const tm = timing(m);
    const parts = m.steps.map((s, i) => {
      const pct = `${Math.round((tm[i].end - tm[i].start) * 100)} %`;
      return `${i === 0 ? '' : s.withPrev ? 'with it ' : 'then '}${s.param} ${s.from} → ${s.to} (${pct})`;
    });
    return `${parts.join(', ')}; ${this.seconds(m.seconds)}`;
  }

  seconds(v) { return `${Math.round(v * 100) / 100} s`; }

  /** Play a study, or pause the one playing. */
  togglePlay(id) {
    const mo = this.app.motion;
    if (mo.current?.id === id) { mo.pause(); return; }
    const why = this.blocked();
    if (why) { toast(why, 'warn'); return; }
    mo.play(id);
  }

  /** Play buttons say Pause (and show its icon) while their study plays. */
  syncPlay(only = null) {
    const playing = this.app.motion?.current?.id || null;
    const btns = only ? [only] : [...this.body.querySelectorAll('button[data-play]')];
    for (const b of btns) {
      const on = b.dataset.play === playing;
      if (b.dataset.on === String(on)) continue;
      b.dataset.on = String(on);
      b.replaceChildren(iconEl(on ? 'tl-pause' : 'tl-play'), on ? 'Pause' : 'Play');
      const m = this.app.motion.get(b.dataset.play);
      b.title = on ? 'Pause' : m ? `Run ${m.name} in ${this.seconds(m.seconds)}` : '';
    }
  }

  paramRow(pin) {
    const doc = this.app.doc;
    const p = doc.param(pin.param);
    const driven = isDriven(p.expr);
    const owner = !p.user && p.owner ? doc.feature(p.owner)?.name : null;
    const tip = driven ? `${pin.param} = ${p.expr} (it follows other parameters; change those instead)` : [p.comment, owner].filter(Boolean).join(' — ') || pin.param;
    const label = h('label', { title: tip }, pin.param);
    const range = h('input', { type: 'range', 'aria-label': pin.param });
    const num = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': pin.param });
    const row = h('div', { class: `sl-row${driven ? ' off' : ''}`, dataset: { param: pin.param } }, label, range, num);
    range.disabled = num.disabled = driven;
    const r = { type: 'param', id: pin.param, param: pin.param, label: pin.param, kind: p.kind, range, num, row, gesture: null };
    this.wire(r, `Change ${pin.param}`);
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showMenu([
        { label: 'Slider Range…', icon: 'edit', action: () => this.rangeDialog(pin.param) },
        { label: 'Unpin', icon: 'unpin', action: () => this.unpin(pin.param) },
      ], { x: e.clientX, y: e.clientY });
    });
    this.rows.push(r);
    return row;
  }

  /**
   * Drag = one gesture (one undo step); the value box applies on Enter or click-away, Escape puts it back. The exploded
   * view's row is a view setting: it moves the amount at once and makes no undo step.
   */
  wire(r, label) {
    const live = this.app.live;
    const { range, num } = r;
    const view = r.type === 'explode' || r.type === 'fold';
    const mine = () => r.gesture && live.gesture === r.gesture;
    const done = () => {
      if (this.dragging === range) this.dragging = null;
      if (mine()) live.end();
      r.gesture = null;
    };
    range.addEventListener('pointerdown', () => {
      this.dragging = range;
      if (!view) r.gesture = live.begin(label);
      // the release can land anywhere (and a drag back to the start fires no change event)
      window.addEventListener('pointerup', done, { once: true, capture: true });
    });
    range.addEventListener('input', () => {
      if (view) { (r.type === 'fold' ? this.app.folder : this.app.exploder).setAmount(Number(range.value) / 100); return; }
      if (!mine()) r.gesture = live.begin(label);
      if (r.type === 'motion') { this.app.motion.scrub(r.id, Number(range.value) / 100); return; }
      live.set(r.param, Number(range.value));
    });
    range.addEventListener('change', done);

    num.addEventListener('focus', () => num.select());
    num.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (this.applyTyped(r)) { this.restore(r); num.blur(); } }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.restore(r); num.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); this.nudge(r, e.key === 'ArrowUp' ? 1 : -1, e.shiftKey); }
    });
    // click-away applies what was typed (an invalid entry is put back)
    num.addEventListener('blur', () => { this.applyTyped(r); this.restore(r); });
  }

  /**
   * Apply the value box: axes glide to the (travel-limited) value, parameters and the exploded view's amount change at
   * once. False when invalid.
   */
  applyTyped(r) {
    const app = this.app;
    const txt = r.num.value.trim();
    const cur = this.valueOf(r);
    if (!txt || txt === this.format(r.kind, cur)) { r.num.classList.remove('bad'); return true; }
    let v = NaN, err = null;
    if (r.kind === 'percent') {
      const n = txt.replace(/%\s*$/, '').trim();
      v = n ? Number(n) : NaN; // a lone "%" is not a number
      if (!(v >= 0 && v <= 100)) { v = NaN; err = `"${txt}" is not a number from 0 to 100`; }
    } else {
      try { v = app.doc.evalExpr(txt, r.kind); } catch (e) { err = e.message; }
    }
    if (!Number.isFinite(v)) {
      r.num.classList.add('bad');
      r.num.title = err || `"${txt}" is not a ${r.kind === 'angle' ? 'valid angle' : r.kind === 'length' ? 'valid length' : 'number'}`;
      if (r.badText !== txt) toast(`${r.label}: ${r.num.title}`, 'error'); // once per entry (Enter, then click-away)
      r.badText = txt;
      return false;
    }
    r.badText = null;
    r.num.classList.remove('bad');
    r.num.title = '';
    if (this.blocked()) { toast(this.blocked(), 'warn'); return true; }
    if (r.type === 'explode') app.exploder.setAmount(v / 100);
    else if (r.type === 'fold') app.folder.setAmount(v / 100);
    else if (r.type === 'motion') app.motion.goTo(r.id, v / 100, { glide: true });
    else if (r.type === 'axis') {
      const ax = this.axisNow(r);
      const lim = axisRange(ax);
      // a joint with no limits turns / slides as far as asked (the slider's range is only a default around it)
      const free = ax.joint && !(Number.isFinite(ax.min) && Number.isFinite(ax.max) && ax.max > ax.min);
      const t = free ? v : clamp(v, lim.min, lim.max);
      if (Math.abs(t - v) > 1e-9) toast(`${r.label} stops at the end of its travel (${this.format(r.kind, t)})`, 'warn', 2500);
      app.live.glide({ [r.param]: t }, `Move ${r.label}`);
    } else {
      app.live.begin(`Change ${r.param}`);
      app.live.set(r.param, v);
      app.live.end();
    }
    return true;
  }

  /** Arrow keys in a value box: one slider step (Shift: 16 steps), at once. */
  nudge(r, dir, big) {
    const app = this.app;
    if (this.blocked()) return;
    if (r.type === 'motion') {
      // a study steps by 1 % (Shift: 10 %), from where it stands (from the start when it is off the study)
      const cur = this.valueOf(r);
      const v = clamp(Math.round((Number.isFinite(cur) ? cur : 0) + dir * (big ? 10 : 1)), 0, 100);
      app.motion.goTo(r.id, v / 100);
      r.num.value = this.format(r.kind, v);
      r.num.select();
      return;
    }
    const lim = this.limits(r);
    const cur = this.valueOf(r);
    if (!lim || !Number.isFinite(cur)) return;
    let v = snapTo(cur + dir * lim.step * (big ? 16 : 1), lim.step);
    if (r.type !== 'param') v = clamp(v, lim.min, lim.max);
    if (r.type === 'explode') app.exploder.setAmount(v / 100);
    else if (r.type === 'fold') app.folder.setAmount(v / 100);
    else {
      app.live.begin(r.type === 'axis' ? `Jog ${r.label}` : `Change ${r.param}`);
      app.live.set(r.param, v);
      app.live.end();
    }
    r.num.value = this.format(r.kind, this.valueOf(r));
    r.num.select();
  }

  restore(r) {
    r.badText = null;
    r.num.classList.remove('bad');
    r.num.title = '';
    r.num.value = this.format(r.kind, this.valueOf(r));
  }

  /** A row's value: the parameter's, the exploded view's amount in percent, or where a study stands in percent. */
  valueOf(r) {
    if (r.type === 'explode') return this.app.exploder.amount * 100;
    if (r.type === 'fold') return this.app.folder.amount * 100;
    if (r.type === 'motion') {
      const m = this.app.motion.get(r.id);
      const t = m ? this.app.motion.tNow(m) : null;
      return t === null ? NaN : t * 100;
    }
    return this.app.doc.paramValue(r.param);
  }

  /** A row's slider range {min, max, step}: the axis travel, the pin's range, or 0-100 % for the exploded view. */
  limits(r) {
    if (r.type === 'axis') { const a = this.axisNow(r); return a ? axisRange(a) : null; }
    if (r.type === 'explode' || r.type === 'fold') return PERCENT;
    if (r.type === 'motion') return STUDY;
    return this.pinOf(r.param);
  }

  /** Values of every row; the slider being dragged and the value box being typed in are left alone. */
  updateValues() {
    if (!this.open || !this.rows.length) return;
    const doc = this.app.doc;
    const axes = new Map(machineAxes(doc).map((a) => [a.id, a]));
    for (const r of this.rows) {
      let lim, v;
      if (r.type === 'axis') {
        const a = axes.get(r.id);
        if (!a) continue;
        lim = axisRange(a);
        v = a.pos;
      } else if (r.type === 'explode' || r.type === 'fold') {
        lim = PERCENT;
        v = this.valueOf(r);
      } else if (r.type === 'motion') {
        lim = STUDY;
        v = this.valueOf(r); // NaN off the study: the slider stays, the box shows '—'
      } else {
        lim = this.pinOf(r.param);
        if (!lim) continue;
        v = doc.paramValue(r.param);
      }
      const { range, num } = r;
      range.min = String(lim.min);
      range.max = String(lim.max);
      range.step = String(lim.step);
      if (this.dragging !== range && Number.isFinite(v)) range.value = String(clamp(v, lim.min, lim.max));
      if (document.activeElement !== num) num.value = this.format(r.kind, v);
    }
  }

  // ------------------------------------------------------------------ machine axes
  axisNow(r) { return machineAxes(this.app.doc).find((a) => a.id === r.id) || null; }
  isAxisParam(name) { return machineAxes(this.app.doc).some((a) => a.param === name); }

  /** Every active machine axis (or only `onlyId`) to its home position. */
  homeAll() { return this.moveAxes((a) => a.home, 'Home Axes'); }
  /** Every active machine axis to the middle of its travel. */
  centerAll() { return this.moveAxes((a) => (a.min + a.max) / 2, 'Center Axes'); }

  /** Glide axes to pick(axis) (inside their travel) as one undo step. */
  moveAxes(pick, label, onlyId = null) {
    const why = this.blocked();
    if (why) { toast(why, 'warn'); return Promise.resolve(false); }
    const targets = {};
    for (const a of machineAxes(this.app.doc)) {
      if (!a.active || a.driven || (onlyId && a.id !== onlyId)) continue;
      const t = pick(a);
      if (!Number.isFinite(t)) continue;
      const lim = axisRange(a);
      targets[a.param] = clamp(t, lim.min, lim.max);
    }
    return this.app.live.glide(targets, label);
  }

  async setHomeHere(ax) {
    const kind = ax.kind === 'rotary' ? 'angle' : 'length';
    const hp = ax.homeParam;
    if (!hp || !this.app.doc.param(hp)) return;
    const word = ax.joint ? 'rest' : 'home';
    // the home position feeds no geometry: nothing before the end of the timeline rebuilds
    await this.app.commit(`Set ${ax.letter} ${ax.joint ? 'Rest' : 'Home'}`, (d) => d.setParamExpr(hp, formatValueExpr(ax.pos, kind)), this.app.doc.features.length);
    toast(`${ax.letter} ${word} is now ${this.format(kind, ax.pos)}`, 'ok', 1800);
  }

  /** The axis positions in the corner of the canvas while they move. */
  showReadout() {
    const app = this.app;
    const axes = machineAxes(app.doc).filter((a) => a.active);
    if (!axes.length) return;
    clearTimeout(this.readoutTimer);
    this.readout = axes.map((a) => `${a.letter} ${this.format(a.kind === 'rotary' ? 'angle' : 'length', a.pos)}`).join('   ');
    app.ui.coords.textContent = this.readout;
  }

  clearReadoutSoon() {
    clearTimeout(this.readoutTimer);
    if (!this.readout) return;
    this.readoutTimer = setTimeout(() => {
      // the sketch editor writes the cursor position here too: clear only our own text
      if (this.app.ui.coords.textContent === this.readout) this.app.ui.coords.textContent = '';
      this.readout = '';
    }, READOUT_MS);
  }

  // ------------------------------------------------------------------ pinned parameters
  pinOf(name) { return (this.app.doc.data.sliders || []).find((s) => s.param === name) || null; }

  /** Parameters that can take a slider: literal values (not following others), not owned by a machine axis. */
  pinnable() {
    const doc = this.app.doc;
    const axisOwned = new Set(doc.features.filter((f) => f.type === 'maxis').map((f) => f.id));
    // a joint's motions have their rows already (JOINTS); its limits and rest are its own
    const jointOwned = new Set(doc.features.filter((f) => f.type === 'joint').flatMap((f) => (f.dofs || []).flatMap((d) => [d.param, d.minParam, d.maxParam, d.homeParam])).filter(Boolean));
    return Object.entries(doc.data.params).filter(([n, p]) => !(p.owner && axisOwned.has(p.owner)) && !jointOwned.has(n) && !isDriven(p.expr) && Number.isFinite(doc.paramValue(n)));
  }

  pinMenu() {
    const doc = this.app.doc;
    const pinned = new Set((doc.data.sliders || []).map((s) => s.param));
    const list = this.pinnable();
    const item = ([n, p]) => ({ label: n, key: this.format(p.kind, doc.paramValue(n)), checked: pinned.has(n), tooltip: p.comment || undefined, action: () => this.togglePin(n) });
    const items = [];
    const user = list.filter(([, p]) => p.user);
    if (user.length) items.push({ head: 'User parameters' }, ...user.map(item));
    const byOwner = new Map();
    for (const e of list.filter(([, p]) => !p.user)) {
      const k = e[1].owner || '';
      if (!byOwner.has(k)) byOwner.set(k, []);
      byOwner.get(k).push(e);
    }
    for (const [owner, entries] of byOwner) items.push({ head: doc.feature(owner)?.name || 'Other' }, ...entries.map(item));
    if (!items.length) items.push({ label: 'No parameters to pin yet', disabled: true });
    return items;
  }

  togglePin(name) {
    if (this.pinOf(name)) { this.unpin(name); return; }
    const doc = this.app.doc;
    const p = doc.param(name);
    if (!p) return;
    const r = defaultRange(doc.paramValue(name), p.kind);
    this.app.editState(`Pin ${name}`, (d) => { (d.data.sliders ||= []).push({ param: name, min: r.min, max: r.max, step: r.step }); });
    this.setOpen(true);
  }

  unpin(name) {
    this.app.editState(`Unpin ${name}`, (d) => { d.data.sliders = (d.data.sliders || []).filter((s) => s.param !== name); });
  }

  /** Minimum, maximum and step of a pinned slider. */
  rangeDialog(name) {
    const app = this.app;
    const doc = app.doc;
    const pin = this.pinOf(name);
    const p = doc.param(name);
    if (!pin || !p) return;
    const kind = p.kind;
    const field = (v) => h('input', { class: 'inp', value: this.format(kind, v), spellcheck: 'false' });
    const fMin = field(pin.min), fMax = field(pin.max), fStep = field(pin.step);
    const row = (label, inp) => h('div', { class: 'drow' }, h('label', null, label), inp);
    const read = (inp, what) => {
      let v = NaN;
      try { v = doc.evalExpr(inp.value, kind); } catch { /* reported below */ }
      inp.classList.toggle('bad', !Number.isFinite(v));
      if (!Number.isFinite(v)) throw new Error(`${what}: "${inp.value}" is not a valid value`);
      return v;
    };
    const apply = () => {
      try {
        const lo = read(fMin, 'Minimum'), hi = read(fMax, 'Maximum'), st = read(fStep, 'Step');
        if (!(hi > lo)) { fMax.classList.add('bad'); throw new Error('Maximum must be above Minimum'); }
        if (!(st > 0)) { fStep.classList.add('bad'); throw new Error('Step must be above zero'); }
        app.editState(`Slider range ${name}`, (d) => {
          const s = (d.data.sliders || []).find((x) => x.param === name);
          if (s) Object.assign(s, { min: lo, max: hi, step: st });
        });
        return true;
      } catch (e) {
        toast(e.message, 'error');
        return false;
      }
    };
    const m = modal({
      title: `SLIDER RANGE — ${name}`, key: 'modal:SLIDER RANGE', width: 460,
      body: h('div', { class: 'sl-range' }, row('Minimum', fMin), row('Maximum', fMax), row('Step', fStep)),
      buttons: [{ label: 'OK', primary: true, action: () => (apply() ? undefined : false) }, { label: 'Cancel' }],
    });
    for (const f of [fMin, fMax, fStep]) f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (apply()) m.close(); } });
    setTimeout(() => { fMin.focus(); fMin.select(); }, 0);
  }

  // ------------------------------------------------------------------ text
  format(kind, v) {
    if (!Number.isFinite(v)) return '—';
    if (kind === 'percent') return `${Math.round(v)} %`;
    if (kind === 'length') return this.app.fmtLen(v);
    if (kind === 'angle') return this.app.fmtAng(v);
    if (kind === 'count') return String(Math.round(v));
    return String(Math.round(v * 1e4) / 1e4);
  }
}

/** A small button with an icon and a label (the panel's row of actions), written like CommandDialog.button. */
function button(label, icon, onclick, disabled, title) {
  const b = h('button', { class: 'btn small', onclick, title }, iconEl(icon), label);
  b.disabled = !!disabled;
  return b;
}
