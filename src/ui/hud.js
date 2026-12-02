// The value boxes at the cursor (DESIGN's `.hud`): a length box, Tab to an angle box, a typed value turns its box orange and
// holds, Enter places. One piece for the sketch editor's tools (src/sketch/editor.js showHud / hudValues) and BUILDING's drawing
// tools (src/building/tools.js); each hands in what its boxes do.
//
//   const hud = new HudBoxes(app, { onChange(values), onEnter(values), onEscape() })
//   hud.show([{ label: 'Length', value: '12\'-6"', kind: 'length' }, { label: 'Angle', value: '90 deg', kind: 'angle' }], x, y)   x, y: the pointer in canvas pixels
//   hud.values() -> [{ typed: false } | { typed: true, expr, value } | { typed: true, bad: true }]   one per box
//   hud.focusWith('1') -> true       a digit typed on the canvas goes into the first box and holds it
//   hud.hide()  hud.inputs  hud.el
import { h } from './dom.js';

export class HudBoxes {
  constructor(app, { onChange = null, onEnter = null, onEscape = null } = {}) {
    this.app = app;
    this.onChange = onChange;
    this.onEnter = onEnter;
    this.onEscape = onEscape;
    this.el = null;
    this.inputs = [];
  }

  /**
   * The boxes by the pointer (x, y canvas pixels), or (0.108.0) each centred on its own spot: `at` = one { x, y } per box
   * (the length on the line's dimension and the angle on its arc, src/view/linecue3d.js cueAt); a box with no spot keeps the
   * old place beside the pointer.
   */
  show(fields, x, y, at = null) {
    if (!this.el) {
      this.el = h('div', { class: 'hud' });
      this.app.ui.overlay.append(this.el);
      this.inputs = [];
    }
    if (this.inputs.length !== fields.length) {
      this.el.innerHTML = '';
      this.inputs = fields.map((f, i) => {
        const inp = h('input', { spellcheck: 'false' });
        inp.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Tab') { e.preventDefault(); const nx = this.inputs[(i + (e.shiftKey ? -1 : 1) + this.inputs.length) % this.inputs.length]; nx.focus(); nx.select(); }
          if (e.key === 'Enter') { e.preventDefault(); this.onEnter?.(this.values()); }
          if (e.key === 'Escape') { e.preventDefault(); this.onEscape?.(); }
        });
        inp.addEventListener('input', () => { inp.classList.toggle('locked', inp.value.trim() !== ''); inp.dataset.typed = inp.value.trim() ? '1' : ''; this.onChange?.(this.values()); });
        this.el.append(inp);
        return inp;
      });
    }
    fields.forEach((f, i) => {
      const inp = this.inputs[i];
      if (!inp.dataset.typed) inp.value = f.value;
      inp.title = f.label;
      inp.setAttribute('aria-label', f.label);
      inp.dataset.kind = f.kind || 'length';
    });
    const spots = Array.isArray(at) && at.length === fields.length && at.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)) ? at : null;
    this.el.classList.toggle('on-cue', !!spots);
    if (spots) {
      this.el.style.left = '0px';
      this.el.style.top = '0px';
      this.inputs.forEach((inp, i) => { inp.style.left = `${spots[i].x}px`; inp.style.top = `${spots[i].y}px`; });
    } else {
      this.el.style.left = `${x + 16}px`;
      this.el.style.top = `${y + 14}px`;
      for (const inp of this.inputs) { inp.style.left = ''; inp.style.top = ''; }
    }
  }

  hide() { this.el?.remove(); this.el = null; this.inputs = []; }

  get active() { return !!this.el; }

  values() {
    return (this.inputs || []).map((inp) => {
      if (!inp.dataset.typed) return { typed: false };
      try { return { typed: true, expr: inp.value.trim(), value: this.app.doc.evalExpr(inp.value.trim(), inp.dataset.kind) }; } catch { return { typed: true, bad: true }; }
    });
  }

  /** Typing a digit while a drawing tool runs puts it in the first box and holds that box. */
  focusWith(ch) {
    if (!this.inputs?.length) return false;
    const inp = this.inputs[0];
    inp.focus();
    inp.value = ch;
    inp.dataset.typed = '1';
    inp.classList.add('locked');
    this.onChange?.(this.values());
    return true;
  }
}
