// (0.115.0 m115) The rows of a drawing's EDIT window (the modal Edit Dimension and Edit View use: `.dw-edit`, a label and
// its control per row, OK / Cancel), made through the calls a CommandDialog takes (dropdown, seg, check, text, group,
// show, onChange), so the rows a symbol's placing dialog builds (shopcmds.js symbolRows) are its Edit window's too.
import { h, iconEl } from '../ui/dom.js';

export class EditRows {
  constructor() {
    this.el = h('div', { class: 'dw-edit' });
    this._container = this.el;
    this.inputs = new Map();
    this.handlers = [];
  }

  _row(id, label, ctl) {
    const row = h('div', { class: 'drow' }, h('label', null, label), ctl);
    this._container.append(row);
    return row;
  }

  _add(id, label, ctl, inp, event) {
    inp.row = this._row(id, label, ctl);
    inp.id = id;
    ctl.addEventListener(event, () => { for (const fn of this.handlers) fn(id, inp); });
    this.inputs.set(id, inp);
    return inp;
  }

  dropdown(id, label, options, value) {
    const sel = h('select', { class: 'inp', 'aria-label': label }, options.map((o) => h('option', { value: o.value }, o.label)));
    sel.value = value;
    return this._add(id, label, sel, { el: sel, get value() { return sel.value; }, set value(v) { sel.value = v; } }, 'change');
  }

  /** A few choices: a list in the window (the family's Edit windows use lists, not button rows). */
  seg(id, label, options, value) { return this.dropdown(id, label, options, value); }

  check(id, label, value = false) {
    const cb = h('input', { type: 'checkbox', 'aria-label': label });
    cb.checked = !!value;
    return this._add(id, label, cb, { el: cb, get value() { return cb.checked; }, set value(v) { cb.checked = !!v; } }, 'change');
  }

  text(id, label, value = '', { placeholder } = {}) {
    const input = h('input', { class: 'inp', value: value ?? '', placeholder: placeholder || '', 'aria-label': label });
    return this._add(id, label, input, { el: input, get value() { return input.value; }, set value(v) { input.value = v; } }, 'input');
  }

  group(title, { collapsed = false } = {}) {
    const body = h('div', { class: 'dgroup-body dw-edit' });
    const head = h('div', { class: 'dgroup-head' }, iconEl(collapsed ? 'chevron-right' : 'chevron-down', 'tw'), title);
    const g = h('div', { class: `dgroup${collapsed ? ' collapsed' : ''}` }, head, body);
    head.onclick = () => {
      g.classList.toggle('collapsed');
      head.querySelector('.tw').replaceWith(iconEl(g.classList.contains('collapsed') ? 'chevron-right' : 'chevron-down', 'tw'));
    };
    this.el.append(g);
    this._container = body;
    return { el: g, body };
  }

  endGroup() { this._container = this.el; }

  show(id, visible) { const i = this.inputs.get(id); if (i) i.row.style.display = visible ? '' : 'none'; }

  onChange(fn) { this.handlers.push(fn); }

  info(text) { this.el.append(h('div', { class: 'dw-sub' }, text)); }
}
