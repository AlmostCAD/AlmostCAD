// BUILD STEPS panel (MOTION, Stage 13b): plays the design's build steps and edits them. A floating canvas panel like
// the Sliders panel:
//   player     the timeline's playback buttons (first, back, play / pause, next, last) and "Step n of N"
//   steps      Overview + one row per step (the browser's rows): click shows it, double-click renames it, right-click
//              for Rename / Note / Move Up / Move Down / Merge with Previous / Move Selected Here / Delete
//   PARTS THIS STEP   what the step puts on, counted like the bill of materials;  NOTE  the step's note
//   buttons    Make Steps, Build Sheets (PDF), Web Page
// Opening the panel starts playing (app.build.open), closing it ends it; nothing in the model changes.
import { h, iconEl, showMenu, modal, toast, ask, tooltip } from './dom.js';
import { frameWindow } from './winframe.js';
import { inlineRename } from './browser.js';
import { OTHER_STEP } from '../motion/build.js';
import { exportBuildSheets, exportBuildPage } from '../motion/buildExport.js';

export class BuildPanel {
  constructor(app) {
    this.app = app;
    this.open = false;
    this.key = null;
    this.ui = null;      // the player's parts that change as the steps play (see sync)
    this.partsSeq = 0;
    this.body = h('div', { class: 'fpanel-body' });
    const head = h('div', { class: 'fpanel-head' }, h('span', { class: 'fp-title' }, 'BUILD STEPS'),
      h('span', { class: 'fp-btn', title: 'Collapse', onclick: () => this.el.classList.toggle('collapsed') }, iconEl('chevron-down')),
      h('span', { class: 'fp-btn', title: 'Close', onclick: () => this.setOpen(false) }, iconEl('close')));
    this.el = h('div', { id: 'build', class: 'fpanel' }, head, this.body);
    this.el.style.display = 'none';
    app.ui.canvasWrap.append(this.el);
    frameWindow(this.el, head, { key: 'build', minW: 220, minH: 90 });

    // it grows as a step's parts come in: still clear of the Sliders panel (see makeRoom)
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (this.open) this.makeRoom(); }).observe(this.el);

    const refresh = () => this.update();
    for (const ev of ['buildSteps', 'display', 'docRestored', 'command', 'mode', 'workspace']) app.on(ev, refresh);
    app.on('docLoaded', () => { this.key = null; this.update(); });
    // a rebuild can change what a step puts on (sizes, lengths): its parts are counted again
    app.on('regenerated', () => { if (this.ui) this.ui.shownK = null; this.update(); });
  }

  // ------------------------------------------------------------------ open / close
  toggle() {
    if (this.open && this.el.classList.contains('collapsed')) { this.el.classList.remove('collapsed'); return; }
    this.setOpen(!this.open);
  }

  /** Open = play the steps (the design shows as it stands at the step); close = back to the design as it was. */
  setOpen(v) {
    this.open = !!v;
    this.showIfOpen();
    if (this.open) {
      this.el.classList.remove('collapsed');
      this.app.build.open();
      this.update(true);
      this.makeRoom();
    } else {
      this.app.build.close();
      this.giveRoomBack();
    }
  }

  /** Shown while open, except in a sketch: the Sketch Palette has this place (and the steps cannot play there). */
  showIfOpen() {
    this.el.style.display = this.open && this.app.mode !== 'sketch' ? '' : 'none';
  }

  /**
   * Opened over the Sliders panel (both open in the right-hand column), or grown over it: the Sliders panel folds up to
   * its title until this one closes — its exploded view amount would end the steps anyway. A Sliders panel folded or
   * opened again by hand is left as it is.
   */
  makeRoom() {
    const s = document.getElementById('sliders');
    if (!s || !s.offsetParent || s.classList.contains('collapsed')) return;
    const a = this.el.getBoundingClientRect(), b = s.getBoundingClientRect();
    if (a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top) return;
    s.classList.add('collapsed');
    this.folded = s;
  }
  giveRoomBack() {
    const s = this.folded;
    this.folded = null;
    if (s?.isConnected) s.classList.remove('collapsed');
  }

  // ------------------------------------------------------------------ content
  /** The steps and why they cannot play: the panel is built again only when this changes (not as the steps play). */
  structure() {
    const b = this.app.build;
    const steps = b.steps();
    const block = b.blocked();
    const key = JSON.stringify([block, steps.map((s) => [s.id, s.name, s.bodies.length, s.note])]);
    return { steps, block, key };
  }

  update(force = false) {
    if (!this.open) return;
    // the player stopped without the panel (the exploded view's amount was moved): the panel goes with it
    if (!this.app.build.active) { this.open = false; this.el.style.display = 'none'; this.giveRoomBack(); return; }
    this.showIfOpen();
    const s = this.structure();
    if (force || s.key !== this.key) this.build(s);
    this.sync();
  }

  build(s) {
    const app = this.app;
    const b = app.build;
    this.key = s.key;
    this.ui = null;
    const body = this.body;
    body.innerHTML = '';
    if (s.block) { body.append(h('div', { class: 'sl-hint' }, s.block)); return; }
    if (!s.steps.length) {
      body.append(h('div', { class: 'sl-hint' }, 'No build steps yet — Make Steps puts the parts in order from the exploded view (it pulls the design apart first if it has no exploded view).'));
      body.append(h('div', { class: 'btn-row' }, button('Make Steps', 'build-steps', () => this.make(), false, 'Put the parts in order from the exploded view')));
      return;
    }

    // the player: the timeline's playback buttons (their state follows the steps as they play, see sync)
    const ctrl = (icon, title, fn) => {
      const btn = h('button', { class: 'tl-ctrl', onclick: fn, 'aria-label': title }, iconEl(icon));
      tooltip(btn, () => ({ title: btn.getAttribute('aria-label') }));
      return btn;
    };
    const first = ctrl('tl-first', 'Overview: everything pulled apart', () => b.first());
    const prev = ctrl('tl-prev', 'Back one step', () => b.prev());
    const play = ctrl('tl-play', 'Play the steps', () => (b.playing ? b.pause() : b.play()));
    const next = ctrl('tl-next', 'Next step', () => b.next());
    const last = ctrl('tl-last', 'Last step', () => b.last());
    const where = h('span', { class: 'bs-where' });
    body.append(h('div', { class: 'bs-player' }, h('div', { class: 'tl-ctrls' }, first, prev, play, next, last), where));

    // the steps
    const list = h('div', { class: 'bs-list' });
    const rows = [this.row({ label: 'Overview', icon: 'explode', onClick: () => { b.pause(); b.go(0); } })];
    s.steps.forEach((st, i) => {
      const k = i + 1;
      // edited as the bare name (double-click or the menu); left as it was, numbered, when the name does not change
      const rename = (nameEl) => {
        if (!nameEl.classList.contains('editing')) nameEl.textContent = st.name; // a double-click while editing keeps the typing
        inlineRename(nameEl, st.name, (v) => b.rename(st.id, v), `${k}. ${st.name}`);
      };
      rows.push(this.row({
        label: `${k}. ${st.name}`, icon: st.other ? 'bodies' : 'build-step', badge: `${st.bodies.length}`,
        title: st.note || undefined,
        onClick: () => { b.pause(); b.go(k); },
        onRename: rename,
        onMenu: (e, nameEl) => showMenu(this.stepMenu(st, i, s.steps, () => rename(nameEl)), { x: e.clientX, y: e.clientY }),
      }));
    });
    list.append(...rows);
    // what the step shown puts on, and its note (filled in by sync)
    const stepSec = h('div', { class: 'bs-step' });
    body.append(list, stepSec);

    body.append(h('div', { class: 'dgroup' }, h('div', { class: 'dgroup-body' }, h('div', { class: 'btn-row' },
      button('Make Steps', 'build-steps', () => this.make(), false, 'Put the parts in order from the exploded view again'),
      button('Build Sheets…', 'export-pdf', () => exportBuildSheets(app), false, 'One 11 x 17 page per step, as a PDF'),
      button('Build Web Page…', 'build-page', () => exportBuildPage(app), false, 'One file with the 3D model and the steps; opens on any phone or PC')))));
    this.ui = { first, prev, play, next, last, where, rows, stepSec, steps: s.steps, playing: false, shownK: null };
  }

  /** What changes as the steps play, in place: the player's buttons, where it is, the row shown, the step's parts. */
  sync() {
    const u = this.ui;
    if (!u) return;
    const b = this.app.build;
    const n = u.steps.length;
    u.first.disabled = u.prev.disabled = b.k === 0;
    u.next.disabled = u.last.disabled = b.k >= n;
    if (u.playing !== b.playing) {
      u.playing = b.playing;
      u.play.replaceChildren(iconEl(b.playing ? 'tl-pause' : 'tl-play'));
      u.play.setAttribute('aria-label', b.playing ? 'Pause' : 'Play the steps');
    }
    u.where.textContent = b.k === 0 ? `Overview · ${n} step${n === 1 ? '' : 's'}` : `Step ${b.k} of ${n}`;
    u.rows.forEach((r, i) => r.classList.toggle('selected', i === b.k));
    if (u.shownK !== b.k) {
      u.shownK = b.k;
      this.stepSection(u);
    }
  }

  /** PARTS THIS STEP and NOTE for the step shown (nothing at the overview). */
  stepSection(u) {
    const b = this.app.build;
    const sec = u.stepSec;
    sec.innerHTML = '';
    if (b.k === 0) return;
    const st = u.steps[b.k - 1];
    if (!st) return;
    const parts = h('div', { class: 'dgroup-body' }, h('div', { class: 'sl-hint' }, 'Counting…'));
    sec.append(h('div', { class: 'dgroup' }, h('div', { class: 'dgroup-head' }, 'PARTS THIS STEP'), parts));
    const seq = ++this.partsSeq;
    b.parts(b.k - 1, u.steps).then((rows) => {
      if (seq !== this.partsSeq) return;
      parts.innerHTML = '';
      if (!rows.length) { parts.append(h('div', { class: 'sl-hint' }, 'Nothing to count in this step.')); return; }
      parts.append(h('table', { class: 'cl-table bs-parts' },
        h('thead', null, h('tr', null, h('th', { class: 'n' }, 'Item'), h('th', { class: 'n' }, 'Qty'), h('th', null, 'Description'))),
        h('tbody', null, rows.map((r) => h('tr', { title: [r.detail, r.material].filter(Boolean).join(' · ') || undefined }, h('td', { class: 'n' }, String(r.item)), h('td', { class: 'n' }, String(r.qty)), h('td', null, r.desc))))));
    }).catch((e) => { if (seq === this.partsSeq) { parts.innerHTML = ''; parts.append(h('div', { class: 'sl-hint' }, `Could not count the parts: ${e.message || e}`)); } });
    const note = h('div', { class: 'dgroup-body' },
      st.note ? h('div', { class: 'bs-note' }, st.note) : h('div', { class: 'sl-hint' }, 'No note for this step.'),
      h('div', { class: 'btn-row' }, button(st.note ? 'Edit Note…' : 'Add Note…', 'edit', () => this.noteDialog(st), false, 'A note printed with this step')));
    sec.append(h('div', { class: 'dgroup' }, h('div', { class: 'dgroup-head' }, 'NOTE'), note));
  }

  /** A step row, written like the browser's rows. */
  row({ label, icon, badge, title, onClick, onRename, onMenu }) {
    const nameEl = h('span', { class: 'tn' }, label);
    // as the browser's rows at the first level: the (empty) twisty slot, 4 px in
    const r = h('div', { class: 'tree-row', title, style: { paddingLeft: '4px' } }, iconEl('chevron-right', 'tw empty'), iconEl(icon, 'ti'), nameEl, badge ? h('span', { class: 'badge' }, badge) : null);
    r.onclick = () => onClick?.();
    if (onRename) r.ondblclick = () => onRename(nameEl);
    r.oncontextmenu = (e) => { e.preventDefault(); onMenu?.(e, nameEl); };
    return r;
  }

  stepMenu(st, i, steps, rename) {
    const b = this.app.build;
    const stored = steps.filter((x) => !x.other).length;
    const picked = [...new Set(this.app.selection.map((x) => x.bodyId).filter(Boolean))];
    const real = !st.other;
    return [
      { label: 'Rename', icon: 'edit', action: () => { rename(); } },
      { label: st.note ? 'Edit Note…' : 'Add Note…', icon: 'edit', action: () => this.noteDialog(st) },
      { sep: true },
      { label: 'Move Up', icon: 'chevron-up', disabled: !real || i === 0, action: () => b.moveStep(st.id, -1) },
      { label: 'Move Down', icon: 'chevron-down', disabled: !real || i >= stored - 1, action: () => b.moveStep(st.id, 1) },
      { label: 'Merge with Previous', icon: 'combine', disabled: !real || i === 0, action: () => b.merge(st.id) },
      { label: `Move Selected Here${picked.length ? ` (${picked.length})` : ''}`, icon: 'select', disabled: !picked.length, action: () => b.moveBodies(picked, st.id) },
      { sep: true },
      { label: 'Delete Step', icon: 'trash', disabled: !real, action: () => b.remove(st.id) },
    ];
  }

  /** The step's note, in a window with a few lines of text (Ctrl+Enter keeps it). */
  noteDialog(st) {
    const b = this.app.build;
    const ta = h('textarea', { class: 'inp dw-note-text', rows: 4, spellcheck: 'true' });
    ta.value = st.note || '';
    let out = null;
    const m = modal({
      title: `STEP NOTE — ${st.name}`, key: 'modal:STEP NOTE', width: 460,
      body: h('div', { class: 'dw-note-dlg' }, ta, h('div', { class: 'dw-tip' }, 'Printed with the step on the build sheets and the web page.')),
      buttons: [{ label: 'OK', primary: true, action: () => { out = ta.value; } }, { label: 'Cancel' }],
      onClose: () => { if (out !== null && out.trim() !== (st.note || '').trim()) b.setNote(st.id, out); },
    });
    ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && e.ctrlKey) { out = ta.value; m.close(); } });
    setTimeout(() => ta.focus(), 0);
  }

  /** Make the steps (again: names, notes and order made by hand are replaced, after asking). */
  async make() {
    const b = this.app.build;
    if (b.has()) {
      const r = await ask('Make steps again', 'Put the parts in order again from the exploded view? Step names, notes and changes made by hand are replaced (Undo brings them back).', [
        { key: 'ok', label: 'Make Steps', primary: true }, { key: 'cancel', label: 'Cancel' }]);
      if (r !== 'ok') return;
    }
    if (!b.make()) toast('Nothing to put in steps yet — model some parts first', 'info');
    else b.go(0, { animate: false });
  }
}

/** A small button with an icon and a label, written like the Sliders panel's. */
function button(label, icon, onclick, disabled, title) {
  const b = h('button', { class: 'btn small', onclick, title }, iconEl(icon), label);
  b.disabled = !!disabled;
  return b;
}

export { OTHER_STEP };
