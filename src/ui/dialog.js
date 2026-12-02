// command dialog (floating panel at the right of the canvas) with typed inputs:
// selection, value (expression aware), dropdown, segmented buttons, checkbox, groups, messages.
import { h, iconEl, showMenu, tooltip } from './dom.js';
import { frameWindow } from './winframe.js';

let openDialog = null;
// a dialog's label column: as wide as its longest label, between these (px)
const LABEL_MIN = 112, LABEL_MAX = 190;

export class CommandDialog {
  constructor(app, { title, icon, onOK, onCancel, okLabel = 'OK', width }) {
    this.app = app;
    this.inputs = new Map();
    this.order = [];
    this.changeHandlers = [];
    this.onOK = onOK;
    this.onCancel = onCancel;
    this.activeSel = null;
    // what makes OK impossible beyond the inputs (a grounded component, an anchor loop): its reason, or null; the
    // command shows the reason in the message slot and OK stays off until it is gone
    this.blocked = null;
    if (openDialog) openDialog.close(true);
    openDialog = this;
    this.el = h('div', { class: 'fpanel cmd-dialog', style: width ? { width: `${width}px` } : null });
    this.body = h('div', { class: 'fpanel-body' });
    this.msgEl = h('div', { style: { display: 'none' } });
    this.okBtn = h('button', { class: 'btn primary', onclick: () => this.ok() }, okLabel);
    this.cancelBtn = h('button', { class: 'btn', onclick: () => this.cancel() }, 'Cancel');
    const head = h('div', { class: 'fpanel-head' },
      h('span', { class: 'fp-title' }, icon ? iconEl(icon) : null, title),
      h('span', { class: 'fp-btn', title: 'Collapse', onclick: () => this.el.classList.toggle('collapsed') }, iconEl('chevron-down')),
      h('span', { class: 'fp-btn', title: 'Cancel', onclick: () => this.cancel() }, iconEl('close')));
    this.el.append(head, this.body, this.msgEl, h('div', { class: 'fpanel-foot' }, h('span', { class: 'spacer' }), this.okBtn, this.cancelBtn));
    app.ui.canvasWrap.append(this.el);
    // moves by its title bar, resizes by its edges; every command dialog opens where the last one was left
    frameWindow(this.el, head, { key: 'command', sizeKey: `command:${title}`, minW: 240, minH: 120 });
    this._container = this.body;
    // (round 8) the label column fits the dialog's longest label - rows added now or later, shown or folded away
    this._labelsSeen = typeof MutationObserver !== 'undefined' ? new MutationObserver(() => this._fitLabelsSoon()) : null;
    this._labelsSeen?.observe(this.body, { childList: true, subtree: true, characterData: true });
    this._fitLabelsSoon();
  }

  /** Fit the label column on the next frame (once, however many rows arrive meanwhile). */
  _fitLabelsSoon() {
    if (this._fitQueued || typeof requestAnimationFrame === 'undefined') return;
    this._fitQueued = true;
    requestAnimationFrame(() => { this._fitQueued = false; if (this.el.isConnected) this.fitLabels(); });
  }

  /**
   * The label column as wide as the dialog's longest label (LABEL_MIN..LABEL_MAX px; a longer one is cut with its full
   * words in its tip): "Side B Flange Depth" and "Turning Vanes (bought)" whole. The dialog grows by what the column
   * gained, so its boxes keep their room - unless it was sized by hand. Labels are measured by their font, so a row in a
   * folded group counts too.
   */
  fitLabels() {
    const labels = [...this.body.querySelectorAll('.drow > label')];
    if (!labels.length) return;
    const cs = getComputedStyle(labels[0]);
    const ctx = (CommandDialog._measure ||= document.createElement('canvas').getContext('2d'));
    if (!ctx) return;
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    let w = 0;
    for (const l of labels) w = Math.max(w, ctx.measureText(l.textContent || '').width);
    const col = Math.max(LABEL_MIN, Math.min(LABEL_MAX, Math.ceil(w) + 2));
    if (col === this._labelCol) return;
    if (this._baseW == null) this._baseW = this.el.getBoundingClientRect().width || 318;
    this._labelCol = col;
    this.el.style.setProperty('--dlabel', `${col}px`);
    if (!this.el.classList.contains('wf-sized-w')) this.el.style.width = `${Math.round(this._baseW + col - LABEL_MIN)}px`;
  }

  // ------------------------------------------------------------------ building
  _row(label, control, full = false) {
    const row = h('div', { class: `drow${full ? ' full' : ''}` }, label !== null ? h('label', { title: label }, label) : null, control);
    this._container.append(row);
    return row;
  }

  /** Group with a collapsible header; subsequent inputs go inside until endGroup(). */
  group(title, { collapsed = false, check = null } = {}) {
    const body = h('div', { class: 'dgroup-body' });
    const head = h('div', { class: 'dgroup-head' }, iconEl(collapsed ? 'chevron-right' : 'chevron-down', 'tw'), title);
    const g = h('div', { class: `dgroup${collapsed ? ' collapsed' : ''}` }, head, body);
    head.onclick = () => {
      g.classList.toggle('collapsed');
      head.querySelector('.tw').replaceWith(iconEl(g.classList.contains('collapsed') ? 'chevron-right' : 'chevron-down', 'tw'));
    };
    this.body.append(g);
    this._container = body;
    return { el: g, body, show: (v) => { g.style.display = v ? '' : 'none'; } };
  }
  endGroup() { this._container = this.body; }

  selection(id, label, { filter, multi = false, prompt = 'Select', min = 1, onChange, describe } = {}) {
    const inp = {
      id, type: 'selection', items: [], filter, multi, min, prompt, describe,
      el: null,
      set: (items) => { inp.items = items; render(); this._changed(id); },
      add: (it) => {
        const i = inp.items.findIndex((x) => sameSel(x, it));
        if (i >= 0) inp.items.splice(i, 1);
        else if (multi) inp.items.push(it);
        else inp.items = [it];
        render(); this._changed(id);
        if (!multi && inp.items.length) this.advanceSelection(inp);
      },
      clear: () => { inp.items = []; render(); this._changed(id); },
      activate: () => this.activateSelection(inp),
      // min and prompt can change while the dialog is open (a Type that makes the input optional)
      valid: () => inp.items.length >= inp.min,
    };
    const text = h('span', { class: 'si-text' });
    const clear = h('span', { class: 'si-clear', title: 'Clear selection', onclick: (e) => { e.stopPropagation(); inp.clear(); inp.activate(); } }, iconEl('close'));
    const el = h('div', { class: 'selinp' }, iconEl('select', 'si-arrow'), text, clear);
    el.onclick = () => inp.activate();
    const render = () => {
      const n = inp.items.length;
      text.textContent = n ? (describe ? describe(inp.items) : `${n} selected`) : inp.prompt;
      el.classList.toggle('filled', n > 0);
      clear.style.visibility = n ? 'visible' : 'hidden';
    };
    inp.el = el;
    inp.render = render;
    render();
    inp.row = this._row(label, el);
    // (0.103.0) picks of the step being edited that are gone: a red row each under the box, "(missing) <what it was>"
    // (Edit Feature: reselect what is missing). They are not in the box: OK keeps the rest and drops them
    const missing = h('div', { class: 'si-missing', style: { display: 'none' } });
    this._container.append(missing);
    inp.missing = [];
    inp.setMissing = (list) => {
      inp.missing = list || [];
      missing.innerHTML = '';
      for (const w of inp.missing) missing.append(h('div', { class: 'drow' }, h('span'), h('div', { class: 'msg error' }, iconEl('error'), h('span', null, `(missing) ${w}`))));
      missing.style.display = inp.missing.length ? '' : 'none';
    };
    // (0.103.0) hovering the box names its picks ("Face made by Extrude1, end"): the command fills inp.tipInfo
    tooltip(el, () => inp.tipInfo?.() || null);
    if (onChange) inp.onChange = onChange;
    this._add(inp);
    if (!this.activeSel) this.activateSelection(inp);
    return inp;
  }

  activateSelection(inp) {
    for (const i of this.inputs.values()) if (i.type === 'selection') i.el.classList.toggle('active', i === inp);
    this.activeSel = inp;
    this.app.filter = inp?.filter || null;
    this.app.updateHint(inp ? inp.prompt : '');
    this.app.emit('selectionInputChanged', inp);
  }
  advanceSelection(from) {
    const sels = [...this.inputs.values()].filter((i) => i.type === 'selection' && i.row.style.display !== 'none');
    const k = sels.indexOf(from);
    const next = sels.slice(k + 1).find((i) => !i.valid());
    if (next) this.activateSelection(next);
  }

  /** step: what Arrow Up / Down adds (default 1/16" for a length, Shift 1"; 1 for an angle, a count or a scalar). */
  value(id, label, { kind = 'length', expr = '0', onChange, hint = true, step: arrowStep = null } = {}) {
    const input = h('input', { class: 'inp', value: expr, spellcheck: 'false' });
    const hintEl = h('span', { class: 'val-hint' });
    const box = h('div', { class: 'valbox' }, input, hintEl);
    const inp = {
      id, type: 'value', kind, el: input,
      get expr() { return input.value.trim(); },
      set expr(v) { input.value = v; validate(); },
      value: NaN, ok: false,
      setExpr: (v) => { input.value = v; validate(); this._changed(id); },
      valid: () => inp.ok,
    };
    const validate = () => {
      try {
        inp.value = this.app.doc.evalExpr(input.value || '0', kind);
        inp.ok = Number.isFinite(inp.value);
        input.classList.toggle('bad', !inp.ok);
        hintEl.textContent = hint ? (kind === 'length' ? this.app.fmtLen(inp.value) : kind === 'angle' ? this.app.fmtAng(inp.value) : String(Math.round(inp.value * 1000) / 1000)) : '';
        if (hint && kind === 'length' && /^[-\d. /'"]+$/.test(input.value.trim()) && this.app.fmtLen(inp.value) === input.value.trim()) hintEl.textContent = '';
      } catch (e) {
        inp.ok = false; inp.value = NaN;
        input.classList.add('bad');
        hintEl.textContent = '';
        input.title = e.message;
      }
    };
    input.addEventListener('input', () => { validate(); this._changed(id); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (this.allValid()) this.ok(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.cancel(); }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = arrowStep ?? (kind === 'angle' || kind === 'count' || kind === 'scalar' ? 1 : (e.shiftKey ? 1 : 1 / 16));
        const v = (Number.isFinite(inp.value) ? inp.value : 0) + (e.key === 'ArrowUp' ? step : -step);
        input.value = kind === 'length' ? this.app.fmtLen(v) : kind === 'angle' ? `${Math.round(v * 100) / 100} deg` : kind === 'scalar' ? String(Math.round(v * 1e4) / 1e4) : String(Math.round(v));
        validate(); this._changed(id);
      }
    });
    validate();
    inp.row = this._row(label, box);
    if (onChange) inp.onChange = onChange;
    this._add(inp);
    return inp;
  }

  dropdown(id, label, options, value, { onChange } = {}) {
    const sel = h('select', { class: 'inp' }, options.map((o) => h('option', { value: o.value }, o.label)));
    sel.value = value;
    const inp = { id, type: 'dropdown', el: sel, get value() { return sel.value; }, set value(v) { sel.value = v; }, valid: () => true, options };
    sel.addEventListener('change', () => this._changed(id));
    inp.row = this._row(label, sel);
    if (onChange) inp.onChange = onChange;
    this._add(inp);
    return inp;
  }

  seg(id, label, options, value, { onChange } = {}) {
    let cur = value;
    const btns = options.map((o) => {
      const b = h('button', { title: o.label, class: o.value === cur ? 'on' : '' }, o.icon ? iconEl(o.icon) : null, o.icon && !o.showLabel ? null : o.label);
      b.onclick = () => { cur = o.value; btns.forEach((x, i) => x.classList.toggle('on', options[i].value === cur)); this._changed(id); };
      return b;
    });
    const el = h('div', { class: 'seg' }, btns);
    const inp = { id, type: 'seg', el, options, get value() { return cur; }, set value(v) { cur = v; btns.forEach((x, i) => x.classList.toggle('on', options[i].value === cur)); }, valid: () => true };
    inp.row = this._row(label, el);
    if (onChange) inp.onChange = onChange;
    this._add(inp);
    return inp;
  }

  check(id, label, value = false, { onChange } = {}) {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = value;
    const el = h('label', { class: 'chk' }, cb, h('span', null, ''));
    const inp = { id, type: 'check', el: cb, get value() { return cb.checked; }, set value(v) { cb.checked = v; }, valid: () => true };
    cb.addEventListener('change', () => this._changed(id));
    inp.row = this._row(label, el);
    if (onChange) inp.onChange = onChange;
    this._add(inp);
    return inp;
  }

  text(id, label, value = '', { onChange, placeholder } = {}) {
    const input = h('input', { class: 'inp', value, placeholder: placeholder || '' });
    const inp = { id, type: 'text', el: input, get value() { return input.value; }, set value(v) { input.value = v; }, valid: () => true };
    input.addEventListener('input', () => this._changed(id));
    inp.row = this._row(label, input);
    if (onChange) inp.onChange = onChange;
    this._add(inp);
    return inp;
  }

  button(label, onClick, { icon } = {}) {
    const b = h('button', { class: 'btn small', onclick: onClick }, icon ? iconEl(icon) : null, label);
    this._row(null, b, true);
    return b;
  }

  info(html) {
    const el = h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', lineHeight: '1.45' }, html });
    this._container.append(el);
    return el;
  }

  custom(el, label = null) { return this._row(label, el, label === null); }

  message(text, kind = 'error') {
    if (!text) { this.msgEl.style.display = 'none'; return; }
    this.msgEl.style.display = '';
    this.msgEl.className = `msg ${kind}`;
    this.msgEl.innerHTML = '';
    this.msgEl.append(iconEl(kind === 'error' ? 'error' : kind === 'warn' ? 'warning' : 'info'), h('span', null, text));
    this.msgEl.style.margin = '0 8px 6px';
  }

  show(id, visible) {
    const i = this.inputs.get(id);
    if (i) i.row.style.display = visible ? '' : 'none';
  }

  _add(inp) {
    // the row's label names the input for automation (describe_command, inputs given by label)
    if (inp.label === undefined) inp.label = inp.row?.querySelector(':scope > label')?.textContent || inp.id;
    this.inputs.set(inp.id, inp);
    this.order.push(inp);
  }
  get(id) { return this.inputs.get(id); }
  onChange(fn) { this.changeHandlers.push(fn); }
  _changed(id) {
    const inp = this.inputs.get(id);
    inp?.onChange?.(inp);
    for (const fn of this.changeHandlers) fn(id, inp);
    this.okBtn.disabled = !this.allValid();
  }
  allValid() {
    if (this.blocked?.()) return false;
    for (const i of this.inputs.values()) if (i.row?.style.display !== 'none' && !i.valid()) return false;
    return true;
  }
  refresh() { this.okBtn.disabled = !this.allValid(); }

  /** Route a viewport pick to the active selection input. */
  pickItem(item) {
    if (!this.activeSel) return false;
    this.activeSel.add(item);
    return true;
  }

  async ok() {
    // one OK at a time: Enter in a value box while the last OK still works (a picture being made, a save dialog up)
    // does nothing more
    if (this.busy || !this.allValid()) return;
    this.busy = true;
    this.okBtn.disabled = true;
    try {
      const r = await this.onOK?.();
      if (r === false) { this.okBtn.disabled = false; return; }
      this.close();
    } catch (e) {
      this.message(e.message || String(e), 'error');
      this.okBtn.disabled = false;
    } finally {
      this.busy = false;
    }
  }
  async cancel() {
    await this.onCancel?.();
    this.close();
  }
  close(silent = false) {
    this._labelsSeen?.disconnect();
    this.el.remove();
    if (openDialog === this) openDialog = null;
    if (!silent) this.app.filter = null;
    this.app.placeHint?.();   // the hint pill had moved aside for this dialog
  }
}

function sameSel(a, b) {
  if (a.kind !== b.kind) return false;
  // (0.86.0) a profile's key is made of its sketch's own ids, so two sketches can give the same one: the sketch counts too
  if (a.key && b.key) return a.key === b.key && (a.sketch ?? null) === (b.sketch ?? null);
  return a.bodyId === b.bodyId && a.i === b.i && a.id === b.id && a.sketch === b.sketch;
}

export { showMenu };
