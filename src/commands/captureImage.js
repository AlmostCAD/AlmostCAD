// RENDER > IN-CANVAS RENDER > Capture Image: the picture as RENDER shows it — the frame Scene Settings' Aspect
// Ratio draws, in the scene's look — saved as a PNG or JPG file at the size chosen: the frame as it is on screen, 1280,
// 1920 or 3840 wide, or a width and height of your own (they keep the frame's proportions, 16 to 4096 pixels a side).
// Transparent (PNG): no background, the ground shadow kept. A command dialog: Save… asks where, Cancel closes.
import { CommandDialog } from '../ui/dialog.js';
import { h, toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import * as S from '../render/sceneSettings.js';
import { captureRender } from '../render/capture.js';
import { safeName } from '../fab/package.js';

const FORMATS = [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }];
/** A side typed in pixels: "1920", "1920 px" (a fraction is rounded). */
const PX = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*(?:px)?\s*$/i;
export const parsePx = (text) => { const m = PX.exec(String(text ?? '')); return m ? Math.round(Number(m[1])) : NaN; };
const fmtPx = (v) => `${v} px`;

export class CaptureImageCmd {
  constructor(app) {
    this.app = app;
    this.id = 'render.capture';
    this.def = { id: 'render.capture', label: 'Capture Image' };
    this.hint = '';
  }

  pref(key, value) {
    const p = (this.app.prefs.captureImage ||= {});
    if (value === undefined) return p[key];
    p[key] = value;
    this.app.savePrefs();
    return value;
  }

  /** The frame's proportions (width / height) and its size on screen in pixels. */
  frameNow() {
    const ws = this.app.renderWs, vp = this.app.vp;
    const fr = ws.frame();
    const pr = vp.renderer.getPixelRatio();
    return { ratio: fr.w / Math.max(1, fr.h), w: Math.round(fr.w * pr), h: Math.round(fr.h * pr) };
  }

  start() {
    const app = this.app;
    this.dlg = new CommandDialog(app, { title: 'CAPTURE IMAGE', icon: 'capture-image', okLabel: 'Save…', onOK: () => this.save(), onCancel: () => this.cleanup() });
    const d = this.dlg;
    const f = this.frameNow();
    this.sizes = S.captureSizes(f.ratio, f.w, f.h);
    const want = this.sizes.some((s) => s.id === this.pref('size')) ? this.pref('size') : '1920';
    this.size = d.dropdown('size', 'Image Size', this.sizes.map((s) => ({ value: s.id, label: s.label })), want, { onChange: () => this.fromSize() });
    this.w = this.pxBox('width', 'Width', 'w');
    this.h = this.pxBox('height', 'Height', 'h');
    this.transparent = d.check('transparent', 'Transparent', !!this.pref('transparent'), { onChange: () => { this.pref('transparent', this.transparent.value); this.sync(); } });
    this.format = d.seg('format', 'Format', FORMATS, this.pref('format') === 'jpg' ? 'jpg' : 'png', { onChange: () => { this.pref('format', this.format.value); this.sync(); } });
    this.note = h('div', { class: 'ap-note' });
    d.custom(this.note);
    this.ratio = f.ratio;
    if (want === 'custom' && Number(this.pref('width')) > 0) this.setSides(S.captureFit(f.ratio, { w: Number(this.pref('width')) }));
    else this.fromSize();
    // the window resized while it is open (the frame's size or, for Current Viewport, its proportions change): the list and
    // the boxes follow, so what they say is what Save… makes
    this.ro = new ResizeObserver(() => { cancelAnimationFrame(this.refitFrame); this.refitFrame = requestAnimationFrame(() => this.refit()); });
    this.ro.observe(app.ui.canvasWrap);
    app.setCommand(this);
    this.sync();
    d.refresh();
  }

  /** The list's sizes and the boxes again for the frame as it is now (after a resize of the window). */
  refit() {
    if (!this.dlg) return;
    const f = this.frameNow();
    this.sizes = S.captureSizes(f.ratio, f.w, f.h);
    for (const o of this.size.el.options) { const s = this.sizes.find((x) => x.id === o.value); if (s) o.textContent = s.label; }
    const s = this.sizes.find((x) => x.id === this.size.value);
    if (s && s.id !== 'custom') this.setSides({ w: s.w, h: s.h });
    else if (Math.abs(f.ratio - this.ratio) > 1e-9 && this.pair) this.setSides(S.captureFit(f.ratio, this.side === 'h' ? { h: this.pair.h } : { w: this.pair.w }));
    this.ratio = f.ratio;
  }

  /**
   * A Width or Height box in pixels ("1920 px"): typing one makes the other follow the frame's proportions (Custom);
   * Enter or leaving it writes the pair that will be saved (both within 16 to 4096); Enter then saves, as OK does.
   */
  pxBox(id, label, which) {
    const d = this.dlg;
    const input = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': `${label} in pixels` });
    const inp = {
      id, type: 'value', kind: 'px', el: input, label,
      get expr() { return input.value.trim(); },
      get value() { return parsePx(input.value); },
      get ok() { return parsePx(input.value) > 0; },
      valid: () => parsePx(input.value) > 0,
      // the AI's run_command: the number given, as typed and kept
      apply: (v) => { input.value = String(v ?? ''); this.fromSide(which, { commit: true }); if (!inp.ok) throw new Error(`${label}: "${v}" is not a number of pixels`); },
    };
    input.addEventListener('input', () => this.fromSide(which));
    input.addEventListener('change', () => this.fromSide(which, { commit: true }));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.fromSide(which, { commit: true }); if (d.allValid()) d.ok(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d.cancel(); }
    });
    inp.row = d.custom(input, label);
    d._add(inp);
    return inp;
  }

  /** Both boxes show this pair: the one Save… makes (`pair`). */
  setSides({ w, h: hh }) {
    this.pair = { w, h: hh };
    for (const [inp, v] of [[this.w, w], [this.h, hh]]) { inp.el.value = fmtPx(v); inp.el.classList.remove('bad'); }
  }
  /** A size picked from the list: its width and height (Custom keeps the boxes as they are). */
  fromSize() {
    if (!this.dlg) return;   // a late event from a box after the dialog closed
    const s = this.sizes.find((x) => x.id === this.size.value);
    this.pref('size', this.size.value);
    this.dlg.message(null);
    // the size as the list names it (captureSizes fitted it already: a tall frame's 3840 is 1755 x 4096)
    if (s && s.id !== 'custom') { this.setSides({ w: s.w, h: s.h }); this.side = 'w'; }
    this.sync();
  }
  /**
   * A width or height typed: the other follows the frame's proportions and the size becomes Custom. commit (Enter,
   * leaving the box): both boxes show the pair that will be saved, and a side brought within 16..4096 says so.
   */
  fromSide(which, { commit = false } = {}) {
    if (!this.dlg) return;   // a box's change event after Save… or Cancel closed the dialog
    const inp = which === 'w' ? this.w : this.h, other = which === 'w' ? this.h : this.w;
    const v = inp.value;
    this.dlg.message(null);
    inp.el.classList.toggle('bad', !(v > 0));
    if (!(v > 0)) { this.sync(); return; }
    const fit = S.captureFit(this.frameNow().ratio, which === 'w' ? { w: v } : { h: v });
    this.side = which;
    this.pair = fit;
    other.el.value = fmtPx(which === 'w' ? fit.h : fit.w);
    other.el.classList.remove('bad');
    if (commit) {
      inp.el.value = fmtPx(which === 'w' ? fit.w : fit.h);
      if ((which === 'w' ? fit.w : fit.h) !== v) this.dlg.message(`A picture is ${S.MIN_CAPTURE} to ${S.MAX_CAPTURE} pixels a side: ${fit.w} x ${fit.h} keeps the frame's proportions`, 'info');
    }
    if (this.size.value !== 'custom') { this.size.value = 'custom'; this.pref('size', 'custom'); }
    this.pref('width', fit.w);
    this.sync();
  }

  sync() {
    if (!this.dlg) return;
    const jpg = this.format.value === 'jpg';
    // a JPG has no see-through: Transparent is a PNG's (off and greyed with JPG; PNG brings back what was chosen)
    const cb = this.transparent.el;
    cb.disabled = jpg;
    cb.checked = jpg ? false : !!this.pref('transparent');
    this.transparent.row.classList.toggle('ss-off', jpg);
    this.transparent.row.title = jpg ? 'A JPG has no see-through background: choose PNG for a transparent one' : '';
    const s = this.app.renderWs.scene();
    const frame = s.aspect === 'viewport' ? 'the view' : `the ${s.aspect === 'custom' ? `${Math.round(s.aspectW * 100) / 100}:${Math.round(s.aspectH * 100) / 100}` : s.aspect} frame`;
    const bg = cb.checked ? 'with no background (the ground shadow stays)' : s.background === 'color' ? 'on the scene\'s background colour' : 'with the environment behind it';
    this.note.textContent = `The picture is ${frame} as RENDER shows it, ${bg}. Scene Settings > Aspect Ratio sets its proportions.`;
    // In-canvas Render on: the picture is its render as it stands, at the render's own size (the boxes step aside)
    const ic = this.app.inCanvas?.on && this.app.inCanvas.session ? this.app.inCanvas.pictureFrame() : null;
    for (const r of [this.size.row, this.w.row, this.h.row]) r?.classList.toggle('ss-off', !!ic);
    if (ic) this.note.textContent = `In-canvas Render is on: the picture is its render as it stands now (${ic.w} x ${ic.h} pixels, ${frame}), ${cb.checked ? 'with no background' : s.background === 'color' ? 'on the scene\'s background colour' : 'with the environment behind it'}. Turn In-canvas Render off to save the view at another size.`;
    this.dlg.refresh();
  }

  /** Save…: the picture made at the size asked, then where to keep it. false keeps the dialog open (cancelled). */
  async save() {
    const app = this.app;
    // the pair the boxes show (as the list named it, or as kept on Enter); boxes that say something else are fitted from
    // the side typed last (a pair brought within 16..4096 says so)
    let fit = this.pair;
    if (!fit || fit.w !== this.w.value || fit.h !== this.h.value) {
      const byH = this.side === 'h';
      fit = S.captureFit(this.frameNow().ratio, byH ? { h: this.h.value } : { w: this.w.value });
      if ((byH ? fit.h : fit.w) !== (byH ? this.h.value : this.w.value)) this.dlg.message(`A picture is ${S.MIN_CAPTURE} to ${S.MAX_CAPTURE} pixels a side: ${fit.w} x ${fit.h} keeps the frame's proportions`, 'info');
      this.setSides(fit);
    }
    const W = fit.w, H = fit.h;
    const jpg = this.format.value === 'jpg';
    let bytes;
    try {
      // In-canvas Render on: its picture as it stands (R3); else the view drawn at the size asked
      if (app.inCanvas?.on && app.inCanvas.session) bytes = (await app.inCanvas.picture({ format: jpg ? 'jpg' : 'png', transparent: this.transparent.value && !jpg })).bytes;
      else bytes = await captureRender(app, { width: W, height: H, transparent: this.transparent.value && !jpg, format: jpg ? 'jpg' : 'png' });
    } catch (e) {
      toast(`Export failed: ${e.message || e}`, 'error');
      return false;
    }
    const ext = jpg ? 'jpg' : 'png';
    const name = `${safeName(app.doc.name, 'Design')}.${ext}`;
    let path;
    try {
      path = await host.exportFile({ defaultName: name, data: bytes, filters: [jpg ? { name: 'JPG image', extensions: ['jpg', 'jpeg'] } : { name: 'PNG image', extensions: ['png'] }] });
    } catch (e) {
      toast(`Export failed: ${e.message || e}`, 'error');
      return false;
    }
    if (!path) return false;   // the save dialog was cancelled: the dialog stays
    toast(`Image saved: ${path}`, 'ok', 5000);
    this.cleanup();
    return true;
  }

  cleanup() {
    this.ro?.disconnect();
    cancelAnimationFrame(this.refitFrame);
    if (this.app.command === this) this.app.endCommand();
    const d = this.dlg;
    this.dlg = null;
    d?.close();
  }
  cancel() { this.cleanup(); }
}
