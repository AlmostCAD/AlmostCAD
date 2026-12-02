// The Under-Constrained List (0.113.0, c113s): a panel beside the Sketch Palette listing every curve and point of the
// open sketch that can still move (the solver's degrees-of-freedom analysis: what is not shown black). A click on a row
// selects that curve or point in the sketch; the list follows every change while the panel is open. The colors on the
// curves (black = fixed) stay as they are.
import { h, iconEl } from '../ui/dom.js';
import { frameWindow } from '../ui/winframe.js';
import { isCurve, entPoints } from './model.js';
import { entWords } from './autoconstrain.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** The rows: { id, words, state: 'free' | 'partial' } for each curve, and each point on no curve, that can still move. */
export function underRows(sk, status) {
  const onCurve = new Set();
  for (const e of Object.values(sk.ents)) if (isCurve(e)) for (const p of entPoints(e)) onCurve.add(p);
  const rows = [];
  for (const [id, e] of Object.entries(sk.ents)) {
    if (e.origin || e.ref || e.helper) continue;
    if (e.t === 'point' && onCurve.has(id)) continue;
    if (!isCurve(e) && e.t !== 'point') continue;
    const st = status?.get(id);
    if (st === 'full') continue;
    rows.push({ id, words: cap(entWords(sk, id)), state: st === 'partial' ? 'partial' : 'free', cons: !!e.cons });
  }
  return rows;
}

export class UnderPanel {
  constructor(app, ed) {
    this.app = app;
    this.ed = ed;
    this.open = false;
    this.body = h('div', { class: 'fpanel-body' });
    const head = h('div', { class: 'fpanel-head' }, h('span', { class: 'fp-title' }, 'UNDER-CONSTRAINED'),
      h('span', { class: 'fp-btn', title: 'Collapse', onclick: () => this.el.classList.toggle('collapsed') }, iconEl('chevron-down')),
      h('span', { class: 'fp-btn', title: 'Close', onclick: () => this.setOpen(false) }, iconEl('close')));
    this.el = h('div', { id: 'sketch-under', class: 'fpanel' }, head, this.body);
    this.el.style.display = 'none';
    app.ui.canvasWrap.append(this.el);
    frameWindow(this.el, head, { key: 'sketch-under', minW: 200, minH: 90 });
  }
  toggle() {
    if (this.open && this.el.classList.contains('collapsed')) { this.el.classList.remove('collapsed'); return; }
    this.setOpen(!this.open);
  }
  setOpen(v) {
    this.open = !!v;
    this.el.style.display = this.open ? '' : 'none';
    if (this.open) { this.el.classList.remove('collapsed'); this.update(); }
  }
  /** The rows again (the editor calls this after every solve while the panel is open). */
  update() {
    if (!this.open) return;
    const ed = this.ed;
    const rows = underRows(ed.sk, ed.status);
    const key = JSON.stringify([rows, ed.lastSolve?.dof ?? null, [...ed.sel].filter((k) => k.startsWith('e:'))]);
    if (key === this.key) return;
    this.key = key;
    const dof = ed.lastSolve?.dof;
    const out = [];
    if (!rows.length) out.push(h('div', { class: 'sl-hint' }, 'Nothing can move: the sketch is fully constrained.'));
    else {
      out.push(h('div', { class: 'sl-hint' }, `${rows.length} ${rows.length === 1 ? 'item' : 'items'} can still move${Number.isFinite(dof) ? ` (${dof} ${dof === 1 ? 'degree' : 'degrees'} of freedom)` : ''}. Click one to select it.`));
      for (const r of rows) {
        const picked = ed.sel.has(`e:${r.id}`);
        const b = h('button', { class: `uc-row${picked ? ' on' : ''}`, dataset: { id: r.id }, title: r.state === 'partial' ? 'Partly fixed: it can still move some ways' : 'Free: nothing holds it yet' },
          h('span', { class: 'uc-name' }, `${r.words}${r.cons ? ' (construction)' : ''}`),
          h('span', { class: 'uc-state' }, r.state === 'partial' ? 'Partly fixed' : 'Free'));
        b.addEventListener('click', () => this.pick(r.id));
        out.push(b);
      }
    }
    this.body.replaceChildren(...out);
  }
  pick(id) {
    const ed = this.ed;
    ed.sel.clear();
    ed.sel.add(`e:${id}`);
    ed.render();
    this.app.emit('sketchSelection', ed.selectedIds());
    this.update();
  }
  close() { this.el.remove(); this.open = false; }
}
