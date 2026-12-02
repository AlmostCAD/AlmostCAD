// STORYBOARD panel (the ANIMATION workspace's time bar, where DESIGN's timeline is): the design's storyboards as tabs (+
// makes another), play / pause / first / last and the time, then the time bar: a row per thing that acts (Camera,
// Explode, each component or body), each action a bar from its start over its duration (a show / hide a mark). Click or
// drag on the bar's scale moves the playhead (the canvas shows that time); drag an action to move it, its right end to
// change how long it takes (one undo step on release); double-click edits it; right-click: Edit… / Delete.
import { h, iconEl, showMenu, promptText, toast, tooltip } from './dom.js';
import { frameWindow } from './winframe.js';
import { actionLabel, barSeconds, clockText, keepTime, ordered } from '../anim/storyboard.js';

const NAME_W = 132;

export class StoryboardPanel {
  constructor(app) {
    this.app = app;
    this.shown = false;
    this.picked = null;
    this.body = h('div', { class: 'fpanel-body' });
    const head = h('div', { class: 'fpanel-head' }, h('span', { class: 'fp-title' }, 'STORYBOARD'),
      h('span', { class: 'fp-btn', title: 'Collapse', onclick: () => this.el.classList.toggle('collapsed') }, iconEl('chevron-down')),
      // closed, ANIMATION stays usable; entering the workspace again opens it (as the other panels come back)
      h('span', { class: 'fp-btn', title: 'Close', onclick: () => this.show(false) }, iconEl('close')));
    this.el = h('div', { id: 'storyboard', class: 'fpanel', tabindex: '-1' }, head, this.body);
    this.el.style.display = 'none';
    app.ui.canvasWrap.append(this.el);
    frameWindow(this.el, head, { key: 'storyboard', minW: 420, minH: 120 });
    app.on('storyboard', () => this.render());
    app.on('storyboardTime', () => this.syncTime());
    app.on('storyboardPlay', () => this.syncTime());
    this.el.addEventListener('keydown', (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.picked) { e.preventDefault(); e.stopPropagation(); this.app.animWs.deleteAction(this.picked); this.picked = null; }
      if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); this.togglePlay(); }
    });
  }

  show(v) {
    this.shown = !!v;
    this.el.style.display = this.shown ? '' : 'none';
    if (this.shown) { this.el.classList.remove('collapsed'); this.render(); }
  }

  togglePlay() { const ws = this.app.animWs; if (ws.playing) ws.pause(); else if (!ws.play()) toast('The storyboard has nothing to play yet: add an action first', 'info'); }

  render() {
    if (!this.shown) return;
    const app = this.app, ws = app.animWs;
    const anim = ws.data();
    const sb = ws.current();
    const body = this.body;
    body.innerHTML = '';
    // the storyboards as tabs, and +
    const tabs = h('div', { class: 'seg sb-tabs', role: 'tablist' }, ...anim.storyboards.map((s) => {
      const b = h('button', { class: s.id === anim.current ? 'on' : '', role: 'tab', 'aria-selected': String(s.id === anim.current), title: s.name }, s.name);
      b.onclick = () => ws.setCurrent(s.id);
      b.ondblclick = () => this.rename(s);
      b.oncontextmenu = (e) => { e.preventDefault(); showMenu([
        { label: 'Rename…', icon: 'edit', action: () => this.rename(s) },
        { label: 'Delete', icon: 'trash', action: () => ws.deleteStoryboard(s.id) },
      ], { x: e.clientX, y: e.clientY }); };
      return b;
    }));
    if (!anim.storyboards.length) tabs.append(h('button', { class: 'on', disabled: true, title: 'Made with the first action' }, 'Storyboard1'));
    const plus = h('button', { class: 'btn small', title: 'New Storyboard', 'aria-label': 'New Storyboard', onclick: () => ws.newStoryboard() }, iconEl('plus'));
    const ctrl = (icon, label, fn) => { const b = h('button', { class: 'tl-ctrl', onclick: fn, 'aria-label': label }, iconEl(icon)); tooltip(b, () => ({ title: label })); return b; };
    this.playBtn = ctrl('tl-play', 'Play', () => this.togglePlay());
    const ctrls = h('div', { class: 'tl-ctrls' }, ctrl('tl-first', 'To the start', () => { ws.pause(); ws.setTime(0); }), this.playBtn, ctrl('tl-last', 'To the end', () => { ws.pause(); ws.setTime(ws.duration()); }));
    this.timeEl = h('span', { class: 'sb-time' });
    body.append(h('div', { class: 'sb-top' }, tabs, plus, h('span', { class: 'spacer' }), ctrls, this.timeEl));
    // the time bar
    const bar = barSeconds(sb);
    this.bar = bar;
    const lanes = this.lanes(sb);
    const scale = h('div', { class: 'sb-scale' });
    for (let s = 0; s <= bar; s++) scale.append(h('span', { class: `sb-tick${s % 5 === 0 ? ' major' : ''}`, style: { left: `${(s / bar) * 100}%` } }, s % 5 === 0 || bar <= 10 ? `${s}s` : ''));
    const names = h('div', { class: 'sb-names', style: { width: `${NAME_W}px` } }, h('div', { class: 'sb-name sb-scale-name' }, ''));
    const track = h('div', { class: 'sb-track' }, scale);
    for (const ln of lanes) {
      names.append(h('div', { class: 'sb-name', title: ln.name }, ln.name));
      const row = h('div', { class: 'sb-lane' });
      for (const a of ln.actions) row.append(this.actionEl(a, bar));
      track.append(row);
    }
    if (!lanes.length) track.append(h('div', { class: 'sb-empty sl-hint' }, 'No actions yet: Transform Components, Auto Explode, Show / Hide, Opacity and Capture View add them at the playhead.'));
    this.head = h('div', { class: 'sb-head' });
    track.append(this.head);
    this.track = track;
    const grid = h('div', { class: 'sb-grid' }, names, track);
    body.append(grid);
    // the playhead: click or drag on the scale or between the bars
    track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.sb-act')) return;
      e.preventDefault();
      ws.pause();
      const at = (ev) => { const r = track.getBoundingClientRect(); ws.setTime(keepTime(Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width))) * bar)); };
      at(e);
      const move = (ev) => at(ev);
      const up = () => { window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); };
      window.addEventListener('pointermove', move, true);
      window.addEventListener('pointerup', up, true);
    });
    this.syncTime();
  }

  /** Rows: Camera, Explode, then each target in the order it first acts. */
  lanes(sb) {
    const ws = this.app.animWs;
    const out = new Map();
    const lane = (key, name) => { let l = out.get(key); if (!l) out.set(key, (l = { key, name, actions: [] })); return l; };
    for (const a of ordered(sb)) {
      if (a.kind === 'view') lane('camera', 'Camera').actions.push(a);
      else if (a.kind === 'explode') lane('explode', 'Explode').actions.push(a);
      else {
        const key = a.targets.map((t) => `${t.kind}:${t.id}`).join('|');
        const name = a.targets.length === 1 ? ws.nameOf(a.targets[0]) : `${a.targets.map((t) => ws.nameOf(t)).slice(0, 2).join(', ')}${a.targets.length > 2 ? '…' : ''}`;
        lane(key, name).actions.push(a);
      }
    }
    const order = ['camera', 'explode'];
    return [...out.values()].sort((x, y) => (order.indexOf(x.key) + 1 || 9) - (order.indexOf(y.key) + 1 || 9));
  }

  actionEl(a, bar) {
    const ws = this.app.animWs;
    const instant = a.kind === 'visibility';
    const el = h('div', {
      class: `sb-act sb-${a.kind}${instant ? ' sb-instant' : ''}${a.id === this.picked ? ' picked' : ''}`,
      style: { left: `${(a.start / bar) * 100}%`, ...(instant ? {} : { width: `${(a.dur / bar) * 100}%` }) },
      tabindex: '0', role: 'button', 'aria-label': `${actionLabel(a, (t) => ws.nameOf(t))}, ${clockText(a.start)}${instant ? '' : ` for ${a.dur} s`}`,
      title: `${actionLabel(a, (t) => ws.nameOf(t))}\n${clockText(a.start)}${instant ? '' : ` to ${clockText(a.start + a.dur)}`}`,
    }, instant ? null : h('span', { class: 'sb-act-name' }, actionLabel(a, (t) => ws.nameOf(t))), instant ? null : h('span', { class: 'sb-grip' }));
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      ws.pause();
      this.picked = a.id;
      this.el.focus({ preventScroll: true });
      const r = this.track.getBoundingClientRect();
      const perPx = this.bar / Math.max(1, r.width);
      const resize = !instant && e.target.classList.contains('sb-grip');
      const x0 = e.clientX;
      let moved = false;
      const move = (ev) => {
        const dt = (ev.clientX - x0) * perPx;
        if (!moved && Math.abs(ev.clientX - x0) < 3) return;
        moved = true;
        if (resize) el.style.width = `${(Math.max(0.1, a.dur + dt) / this.bar) * 100}%`;
        else el.style.left = `${(Math.max(0, a.start + dt) / this.bar) * 100}%`;
      };
      const up = (ev) => {
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', up, true);
        if (!moved) { this.render(); return; }
        const dt = (ev.clientX - x0) * perPx;
        try {
          // a tenth of a second at a time (Shift: a hundredth)
          const q = ev.shiftKey ? 0.01 : 0.1;
          if (resize) ws.editAction(a.id, { dur: keepTime(Math.max(0.1, Math.round((a.dur + dt) / q) * q)) }, `Change ${actionLabel(a, (t) => ws.nameOf(t))} duration`);
          else ws.editAction(a.id, { start: keepTime(Math.max(0, Math.round((a.start + dt) / q) * q)) }, `Move ${actionLabel(a, (t) => ws.nameOf(t))}`);
        } catch (err) { toast(err.message, 'warn'); this.render(); }
      };
      window.addEventListener('pointermove', move, true);
      window.addEventListener('pointerup', up, true);
    });
    el.addEventListener('dblclick', () => this.app.runCommand('anim.edit', { edit: a.id }));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.stopPropagation(); this.app.runCommand('anim.edit', { edit: a.id }); } });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.picked = a.id;
      showMenu([
        { label: 'Edit…', icon: 'edit', action: () => this.app.runCommand('anim.edit', { edit: a.id }) },
        { label: 'Delete', icon: 'trash', action: () => ws.deleteAction(a.id) },
      ], { x: e.clientX, y: e.clientY });
    });
    return el;
  }

  syncTime() {
    if (!this.shown || !this.timeEl) return;
    const ws = this.app.animWs;
    const d = ws.duration();
    this.timeEl.textContent = `${clockText(ws.t)} / ${clockText(d)}`;
    if (this.head) this.head.style.left = `${(Math.min(ws.t, this.bar) / this.bar) * 100}%`;
    if (this.playBtn) {
      this.playBtn.replaceChildren(iconEl(ws.playing ? 'tl-pause' : 'tl-play'));
      this.playBtn.setAttribute('aria-label', ws.playing ? 'Pause' : 'Play');
    }
  }

  async rename(s) {
    const n = (await promptText('Rename storyboard', 'Name', s.name))?.trim();
    if (!n || n === s.name) return;
    try { this.app.animWs.renameStoryboard(s.id, n); } catch (e) { toast(e.message, 'warn'); }
  }
}
