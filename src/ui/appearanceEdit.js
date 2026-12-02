// EDIT APPEARANCE (the Appearance dialog: double-click a swatch in IN THIS DESIGN, or its Edit…): quick editor
// for the design's copy of an appearance — Name, Color, Roughness and, under ADVANCED, its type and that type's
// settings. Every change shows at once on every body and face showing it (the app's preview: the design itself is not
// touched until Done); Done keeps the edit as one undo step ("Edit appearance"), Cancel, Escape or Ctrl+Z let it go
// (nothing to undo: the undo and redo lists stay as they were; an edit that ends where it began keeps nothing). If the
// design's copy is changed meanwhile (the AI tool, say), what this edit has not touched follows it. A window of its own
// beside the dialog: it moves, resizes and opens where it was left (winframe.js).
import { h, iconEl, clamp } from './dom.js';
import { frameWindow } from './winframe.js';
import { sliderRow } from './sliderrow.js';
import * as L from '../render/appearanceLayers.js';

const PREVIEW = 74;
// each type's sliders stay inside the type (types have their own settings): a slider never turns a Metal
// into an Opaque under the pointer — Type does that
const METAL_FROM = 0.5;      // typeOf: metalness 0.5 and up is a metal
const COAT_FROM = 0.05;      // a Layered finish keeps a top coat
const CLEAR_FROM = 0.05;     // a Transparent one lets some light through
const TEXT_INPUT = /^(text|search|number|)$/;

export class AppearanceEditor {
  /** opts: {dialog: the Appearance dialog's element (the window opens beside it), swatches: SwatchRenderer, onClose} */
  constructor(app, id, { dialog = null, swatches = null, onClose = null } = {}) {
    this.app = app;
    this.id = id;
    this.swatches = swatches;
    this.onClose = onClose;
    this.base = L.cleanRecord(app.appearanceSaved(id));   // the design's copy as this edit started from it
    this.rec = { ...this.base };
    this.build(dialog);
    // the design's copy changed meanwhile (the AI tool, another window): what this edit has not touched follows it
    this.offs = [app.on('appearances', () => this.rebase())];
  }

  build(dialog) {
    const r = this.rec;
    this.preview = h('img', { alt: '', width: String(PREVIEW), height: String(PREVIEW) });
    this.name = h('input', { class: 'inp', value: r.name, spellcheck: 'false', 'aria-label': 'Name' });
    this.name.addEventListener('input', () => { if (this.name.value.trim()) { this.rec.name = this.name.value.trim(); this.changed(false); } });
    this.colorPick = h('input', { type: 'color', value: r.color, 'aria-label': 'Color', title: 'Pick a color' });
    this.colorText = h('input', { class: 'inp', value: L.rgbText(r.color), spellcheck: 'false', 'aria-label': 'Color (red, green, blue)' });
    this.colorPick.addEventListener('input', () => this.setColor(this.colorPick.value, 'pick'));
    this.colorText.addEventListener('input', () => {
      const c = L.parseRgb(this.colorText.value);
      this.colorText.classList.toggle('bad', !c);
      if (c) this.setColor(c, 'text');
    });
    const t = () => L.typeOf(this.rec);
    this.rough = this.slider('Roughness', () => this.rec.roughness ?? 0.5, (v) => { this.rec.roughness = v; });
    this.type = h('select', { class: 'inp', 'aria-label': 'Type' }, L.APPEARANCE_TYPES.map((x) => h('option', { value: x.id }, x.label)));
    this.type.value = L.typeOf(r);
    this.type.addEventListener('change', () => { this.rec = L.withType(this.rec, this.type.value); this.sync(); this.changed(); });
    this.metal = this.slider('Metallic', () => this.rec.metalness ?? 0, (v) => { this.rec.metalness = v; }, { min: () => (t() === 'metal' ? METAL_FROM : 0) });
    this.coat = this.slider('Top Coat', () => this.rec.clearcoat ?? 0, (v) => {
      if (v > 0) this.rec.clearcoat = v; else { delete this.rec.clearcoat; delete this.rec.clearcoatRoughness; }
      // a metal's coat roughness shows while it has a coat (the row below: nothing moves under the pointer), with the
      // record's value (a coat taken off and put back has none)
      const on = this.hasCoatRough();
      if (on && this.coatRough.row.style.display === 'none') this.coatRough.show();
      this.coatRough.row.style.display = on ? '' : 'none';
    }, { min: () => (t() === 'layered' ? COAT_FROM : 0) });
    this.coatRough = this.slider('Coat Roughness', () => this.rec.clearcoatRoughness ?? 0, (v) => { this.rec.clearcoatRoughness = v; });
    this.clear = this.slider('Transparency', () => this.rec.transmission ?? 0, (v) => { this.rec.transmission = v; }, { min: () => (t() === 'transparent' ? CLEAR_FROM : 0) });
    this.ior = this.slider('Refraction', () => this.rec.ior ?? 1.5, (v) => { this.rec.ior = v; }, { min: () => 1, max: 2.5 });
    this.glow = this.slider('Self Illumination', () => (this.rec.emissive ? this.rec.emissiveIntensity ?? 1 : 0), (v) => {
      if (v > 0) { this.rec.emissive = this.rec.color; this.rec.emissiveIntensity = v; } else { delete this.rec.emissive; delete this.rec.emissiveIntensity; }
    });
    const row = (label, control) => h('div', { class: 'drow' }, h('label', { title: label }, label), control);
    this.advBody = h('div', { class: 'dgroup-body' },
      row('Type', this.type), this.metal.row, this.coat.row, this.coatRough.row, this.clear.row, this.ior.row, this.glow.row);
    const advHead = h('div', { class: 'dgroup-head' }, iconEl('chevron-down', 'tw'), 'ADVANCED');
    const adv = h('div', { class: 'dgroup' }, advHead, this.advBody);
    advHead.addEventListener('click', () => {
      adv.classList.toggle('collapsed');
      advHead.querySelector('.tw').replaceWith(iconEl(adv.classList.contains('collapsed') ? 'chevron-right' : 'chevron-down', 'tw'));
    });
    const body = h('div', { class: 'fpanel-body' },
      h('div', { class: 'ap-preview' }, this.preview),
      row('Name', this.name),
      row('Color', h('div', { class: 'ap-color' }, this.colorPick, this.colorText)),
      this.rough.row,
      adv,
      h('div', { class: 'ap-note' }, 'Changes show at once on every body with this appearance (in this design only). Done keeps them; Cancel takes them all back.'));
    this.doneBtn = h('button', { class: 'btn primary', onclick: () => this.done() }, 'Done');
    const cancel = h('button', { class: 'btn', onclick: () => this.cancel() }, 'Cancel');
    const head = h('div', { class: 'fpanel-head' }, h('span', { class: 'fp-title' }, 'EDIT APPEARANCE'),
      h('span', { class: 'fp-btn', title: 'Cancel', onclick: () => this.cancel() }, iconEl('close')));
    // focusable itself: a click on its title, a label or the note keeps the keys here (Escape lets the edit go, the
    // Appearance dialog stays), not with the page (where Escape would close the dialog too)
    this.el = h('div', { class: 'fpanel ap-edit', role: 'dialog', 'aria-label': 'Edit appearance', tabindex: '-1' }, head, body, h('div', { class: 'fpanel-foot' }, h('span', { class: 'spacer' }), this.doneBtn, cancel));
    // Escape anywhere in it lets the edit go (the Appearance dialog stays); Enter in a box keeps it; Ctrl+Z takes the
    // whole edit back — except in a box being typed in, where it takes back the typing (as in every box of the app)
    this.el.addEventListener('keydown', (e) => {
      const tg = e.target;
      const typing = (tg.tagName === 'INPUT' && TEXT_INPUT.test(tg.type || '')) || tg.tagName === 'TEXTAREA';
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.cancel(); }
      else if (e.key === 'Enter' && tg.tagName === 'INPUT' && tg.type !== 'range') { e.preventDefault(); e.stopPropagation(); this.done(); }
      else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.stopPropagation(); this.cancel(); }
    });
    this.app.ui.canvasWrap.append(this.el);
    frameWindow(this.el, head, {
      key: 'appearance-edit', minW: 260, minH: 220,
      // beside the dialog, on its left, at its top (where there is room)
      place: (el) => {
        if (!dialog) return;
        const wrap = el.parentElement.getBoundingClientRect(), d = dialog.getBoundingClientRect();
        const w = el.getBoundingClientRect().width || 300;
        el.style.left = `${Math.max(8, d.left - wrap.left - w - 8)}px`;
        el.style.top = `${clamp(d.top - wrap.top + 32, 8, Math.max(8, wrap.height - 200))}px`;
        el.style.right = 'auto';
      },
    });
    this.sync();
    this.drawPreview();
    setTimeout(() => this.name.focus(), 0);
  }

  /**
   * A setting with a slider and its number box, on the dialog's label column. min() is where the type's
   * range starts (read each time the rows are shown).
   */
  slider(label, get, set, { min: minOf = () => 0, max = 1, step = 0.01 } = {}) {
    const { el, range, box } = sliderRow({
      label, min: minOf(), max, step,
      on: {
        slide: (r, bx) => { set(clamp(Number(r.value), minOf(), max)); bx.value = String(Math.round(Number(r.value) * 100) / 100); this.changed(); },
        boxInput: (bx, r) => {
          const v = Number(bx.value);
          const ok = bx.value.trim() !== '' && Number.isFinite(v) && v >= minOf() && v <= max;
          bx.classList.toggle('bad', !ok);
          if (ok) { set(v); r.value = String(v); this.changed(); }
        },
        boxBlur: () => show(),
      },
    });
    const show = () => {
      const lo = minOf();
      range.min = String(lo);
      const v = clamp(get(), lo, max);
      range.value = String(v);
      box.value = String(Math.round(get() * 100) / 100);
      box.classList.remove('bad');
    };
    const row = h('div', { class: 'drow' }, h('label', { title: label }, label), el);
    return { row, show };
  }

  /** Coat Roughness applies: a Layered finish, or a metal with a top coat. */
  hasCoatRough() {
    const t = L.typeOf(this.rec);
    return t === 'layered' || (t === 'metal' && (this.rec.clearcoat ?? 0) > 0);
  }

  setColor(c, from) {
    this.rec.color = c;
    if (this.rec.emissive) this.rec.emissive = c;    // a glow is the appearance's own colour
    if (from !== 'pick') this.colorPick.value = c;
    if (from !== 'text') { this.colorText.value = L.rgbText(c); this.colorText.classList.remove('bad'); }
    this.changed();
  }

  /** The rows the type has (types show their own settings), each showing the record's value. */
  sync() {
    const t = L.typeOf(this.rec);
    this.type.value = t;
    const show = (s, on) => { s.row.style.display = on ? '' : 'none'; s.show(); };
    show(this.rough, true);
    show(this.metal, t === 'metal');
    show(this.coat, t === 'metal' || t === 'layered');
    show(this.coatRough, this.hasCoatRough());
    show(this.clear, t === 'transparent');
    show(this.ior, t === 'transparent');
    show(this.glow, true);
  }

  /** Every box from the record (after the design's copy changed under the edit). */
  syncAll() {
    if (document.activeElement !== this.name) this.name.value = this.rec.name;
    this.colorPick.value = this.rec.color;
    if (document.activeElement !== this.colorText) { this.colorText.value = L.rgbText(this.rec.color); this.colorText.classList.remove('bad'); }
    this.sync();
  }

  /** Has this edit changed anything from the design's copy? */
  touched() { return JSON.stringify(L.cleanRecord(this.rec)) !== JSON.stringify(this.base); }

  /** A change: shown at once on every body and face showing the appearance (the design waits for Done). */
  changed(look = true) {
    const rec = L.cleanRecord(this.rec);
    if (rec) this.app.setAppearancePreview(this.id, rec);
    if (look) {
      // the type a record is follows its lobes (Type switches them; the sliders stay inside it)
      if (L.typeOf(this.rec) !== this.type.value) this.sync();
      clearTimeout(this._prev);
      this._prev = setTimeout(() => this.drawPreview(), 60);
    }
  }

  /** The design's copy changed under the edit: the edit's own changes stay on top of the new copy. */
  rebase() {
    if (!this.el.isConnected) return;
    const now = L.cleanRecord(this.app.appearanceSaved(this.id));
    if (!now) { this.cancel(); return; }                // gone from the design and the libraries
    if (JSON.stringify(now) === JSON.stringify(this.base)) return;
    const next = { ...now };
    for (const k of new Set([...Object.keys(this.base), ...Object.keys(this.rec)])) {
      if (JSON.stringify(this.base[k]) === JSON.stringify(this.rec[k])) continue;
      if (this.rec[k] === undefined) delete next[k]; else next[k] = this.rec[k];
    }
    this.base = now;
    this.rec = next;
    this.syncAll();
    if (this.touched()) this.changed(); else this.app.setAppearancePreview(null);
  }

  drawPreview() {
    if (!this.swatches || !this.el.isConnected) return;
    const rec = L.cleanRecord(this.rec) || this.base;
    this.swatches.request(rec, PREVIEW * 2, (url) => { if (this.el.isConnected) this.preview.src = url; });
  }

  focus() { this.name.focus(); }

  /** Done: the edit into the design as one undo step (none when nothing changed). */
  done() {
    const rec = L.cleanRecord(this.rec);
    const touched = this.touched();
    this.close();
    if (rec && touched) {
      try { this.app.editAppearance(this.id, rec); } catch (e) { console.warn('[appearance] edit:', e.message); }
      this.app.refreshToolbarState();
    }
  }

  /** Cancel, Escape, Ctrl+Z: the edit let go — the design was never touched. */
  cancel() { this.close(); }

  close() {
    clearTimeout(this._prev);
    for (const off of this.offs || []) off();
    this.offs = [];
    if (!this.el.isConnected) return;
    this.el.remove();
    this.app.setAppearancePreview(null);
    this.onClose?.();
  }
}
