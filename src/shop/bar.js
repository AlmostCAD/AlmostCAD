// SHOP workspace: its own bottom bar in the timeline's row (#shop-bar, written like DRAWING's sheet bar): the timeline's
// playback buttons on the left, the bar's name, then either
//   chips    the job flow's machines for a piece, or a simulation's steps (Bends): done ones checked, the one shown
//            active (accent border), a click goes there
//   scrubber a simulation's time line (Toolpath): drag to scrub; the time on the right ("03:42 / 11:20")
// and a line of text on the right (the piece, "S-1 supply trunk · piece 3 of 14").
import { h, iconEl, tooltip } from '../ui/dom.js';
import { clock } from './player.js';

export class ShopBar {
  /** opts.id: the bar's element id (SHOP's #shop-bar; the TAKEOFF workspace has its own, shown by its mode class). */
  constructor(app, player, { id = 'shop-bar' } = {}) {
    this.app = app;
    this.player = player;
    this.el = h('div', { id, class: 'ws-bar' });
    app.ui.timeline.after(this.el);
    this.mode = null;
    this.spec = null;
    const sync = () => this.sync();
    for (const ev of ['load', 'time', 'state', 'speed']) player.on(ev, sync);
  }

  ctrl(icon, title, fn) {
    const b = h('button', { class: 'tl-ctrl', onclick: fn, 'aria-label': title }, iconEl(icon));
    tooltip(b, () => ({ title: b.getAttribute('aria-label') }));
    return b;
  }

  /**
   * Show chips (the job flow, a simulation's steps). spec: { name, chips: [{ label, icon, state: 'done' | 'active' |
   * 'todo', title, onClick }], right, buttons: { first, prev, play, next, last } (each { title, fn, disabled }),
   * playing }
   */
  showChips(spec) {
    this.mode = 'chips';
    this.spec = spec;
    this.render();
  }

  /** Show the scrubber of the loaded simulation. spec: { name, right } */
  showScrubber(spec) {
    this.mode = 'scrub';
    this.spec = spec;
    this.render();
  }

  render() {
    const s = this.spec || {};
    const el = this.el;
    el.innerHTML = '';
    this.ui = {};
    if (this.mode === 'scrub') {
      const p = this.player;
      const u = this.ui;
      u.first = this.ctrl('tl-first', 'Back to the start', () => p.first());
      u.prev = this.ctrl('tl-prev', 'Back one step', () => p.prev());
      u.play = this.ctrl('tl-play', 'Play', () => p.toggle());
      u.next = this.ctrl('tl-next', 'Next step', () => p.next());
      u.last = this.ctrl('tl-last', 'To the end', () => p.last());
      u.range = h('input', { type: 'range', class: 'sb-scrub', min: '0', max: '1000', step: '1', 'aria-label': `${s.name || 'Simulation'} time` });
      u.range.addEventListener('input', () => { p.pause(); p.seek((u.range.value / 1000) * p.duration); });
      // while it is dragged the knob stays under the pointer (the player's time follows it, not the other way)
      u.range.addEventListener('pointerdown', () => { u.drag = true; });
      for (const ev of ['pointerup', 'change', 'blur']) u.range.addEventListener(ev, () => { u.drag = false; });
      u.time = h('span', { class: 'sb-time' });
      el.append(h('div', { class: 'tl-ctrls' }, u.first, u.prev, u.play, u.next, u.last), h('span', { class: 'sb-name' }, s.name || ''), u.range, u.time);
      if (s.right) el.append(h('span', { class: 'sb-right' }, s.right));
      this.sync();
      return;
    }
    if (this.mode === 'chips') {
      const b = s.buttons || {};
      const btn = (icon, key, def) => {
        const o = b[key];
        const x = this.ctrl(icon, o?.title || def, () => o?.fn?.());
        x.disabled = !o?.fn || !!o.disabled;
        return x;
      };
      const play = btn(s.playing ? 'tl-pause' : 'tl-play', 'play', 'Play');
      el.append(h('div', { class: 'tl-ctrls' }, btn('tl-first', 'first', 'First'), btn('tl-prev', 'prev', 'Back'), play, btn('tl-next', 'next', 'Next'), btn('tl-last', 'last', 'Last')),
        h('span', { class: 'sb-name' }, s.name || ''));
      const chips = h('div', { class: 'sb-chips' });
      (s.chips || []).forEach((c, i) => {
        if (i) chips.append(iconEl('chevron-right', 'sb-sep'));
        const ic = c.state === 'done' ? iconEl('check', 'sb-done') : c.state === 'active' ? iconEl('tl-play', 'sb-now') : (c.icon ? iconEl(c.icon) : null);
        const chip = h('button', { class: `sb-chip${c.state === 'active' ? ' active' : ''}`, onclick: () => c.onClick?.() }, ic, h('span', null, c.label));
        if (c.title) tooltip(chip, { title: c.title });
        chip.disabled = !c.onClick;
        chips.append(chip);
      });
      el.append(chips);
      if (s.right) el.append(h('span', { class: 'sb-right' }, s.right));
    }
  }

  /** The scrubber follows the player (as it plays, scrubs, steps). */
  sync() {
    if (this.mode !== 'scrub' || !this.ui?.range) return;
    const p = this.player, u = this.ui;
    u.first.disabled = u.prev.disabled = !p.loaded || p.t <= 1e-9;
    u.next.disabled = u.last.disabled = !p.loaded || p.atEnd;
    u.play.disabled = !p.loaded;
    u.play.replaceChildren(iconEl(p.playing ? 'tl-pause' : 'tl-play'));
    u.play.setAttribute('aria-label', p.playing ? 'Pause' : 'Play');
    if (!u.drag) u.range.value = String(p.duration > 0 ? Math.round((p.t / p.duration) * 1000) : 0);
    u.time.textContent = `${clock(p.t)} / ${clock(p.duration)}`;
  }

  /** The text on the right, changed in place (the scrubber keeps its drag). */
  setRight(text) {
    if (this.spec) this.spec.right = text;
    const el = this.el.querySelector(':scope > .sb-right');
    if (el) el.textContent = text;
    else if (text && this.mode) this.el.append(h('span', { class: 'sb-right' }, text));
  }

  clear() {
    this.mode = null;
    this.spec = null;
    this.el.innerHTML = '';
  }
}
