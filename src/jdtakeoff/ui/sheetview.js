// The centre of the JD Takeoff page: one sheet of the drawing set drawn by pdf.js - a picture of the whole sheet, and
// the part in sight drawn again sharp once zoomed in - with the picked row outlined on it. Moving around is JDcad's
// and JD PDF's: the wheel zooms toward the cursor, the middle button pans (pressed twice quickly it fits the sheet),
// F6 fits, Space held pans with the left button; a left drag pans too, and a left click picks what was read there.
//
// Points on the sheet are the engine's: the page's points as the sheet is SHOWN (its /Rotate applied, y up: engine
// 1.7, pageread.js shownFrame) - on a page that is not turned, PDF user space. The page itself is drawn the way it
// shows - (engine 1.20) a sheet drawn turned on its page, upright, as the engine turned it to read it (show's rotation). With layers on (setLayered), the sheet is drawn from its own lines and words instead of pdf.js's picture,
// the hidden layers left out. (0.68.0) startBox: the next left drag draws a box on the sheet instead of panning (Read a
// Duct Plan: the box round a plan the engine did not read); Esc or a right click cancels it, the wheel and the middle
// button still zoom and pan.
import { h } from '@jdpdf/ui/dom.js';
import { pdfjs } from './pdf.js';
import { drawLayers } from './layerdraw.js';
import { shownFrame, invertMatrix } from '../engine/pageread.js';

const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const mulM = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

const BASE_MAX_PX = 4096; // the whole-sheet picture's longer side, in device pixels
const MAX_Z = 40; // closest zoom: 40 screen px per point
const DOUBLE_MS = 350; // a second middle press this soon (and this near) fits the sheet
const DOUBLE_PX = 6;
const DRAG_PX = 4; // a left press that moves farther pans; one that does not picks
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

export class SheetView {
  /** opts: { onPick(page, x, y) (a left click, in sheet points), onMenu(page, x, y, clientX, clientY) (a right click), onView() (the zoom or the place changed) } */
  constructor({ onPick = null, onMenu = null, onView = null } = {}) {
    this.onPick = onPick;
    this.onMenu = onMenu;
    this.onView = onView;
    this.doc = null;
    this.n = 0;
    this.pg = null;
    this.vp1 = null; // the page's viewport at scale 1 (points -> page px)
    this.rot = 0; // the turn the page is shown at (show's rotation)
    this.W = 0;
    this.H = 0;
    this.z = 1;
    this.tx = 0;
    this.ty = 0;
    this.fitted = true;
    this.marks = [];
    this.layered = null; // the sheet drawn from its own lines by layer (layerdraw.js), or null: pdf.js's picture
    this.cache = new Map(); // page -> whole-sheet picture (the last few)
    this.baseScale = 1;
    this.renderTask = null;
    this.tileTimer = null;
    this.seq = 0;
    this.base = h('canvas.jp-base');
    this.paper = h('div.jp-page.tk-paper', this.base);
    this.ui = svgEl('svg', { class: 'jp-ui tk-ui' });
    this.caption = h('div.jp-side-tag.tk-caption');
    this.band = h('div.tk-band'); // (0.68.0) the box being dragged (startBox)
    this.band.style.display = 'none';
    this.boxing = null;
    this.stage = h('div.tk-stage', { tabindex: '0' }, this.paper, this.ui, this.band);
    this.el = h('div.jp-view.tk-view', this.stage, this.caption);
    this.el.style.display = 'none';
    this.#bindInput();
    this.resize = new ResizeObserver(() => this.#resized());
    this.resize.observe(this.stage);
  }

  /** Text of the caption chip at the bottom left ('' hides it). While a box is dragged its hint stays (startBox). */
  setCaption(text) {
    if (this.boxing) { this.boxing.was = text || ''; return; }
    this.#putCaption(text);
  }

  #putCaption(text) {
    this.caption.textContent = text || '';
    this.caption.style.display = text ? '' : 'none';
  }

  /**
   * (0.68.0) The next left drag on the sheet draws a box (Read a Duct Plan): onDone([x0, y0, x1, y1]) in sheet points
   * (the engine's), onCancel() on Esc, a right click, or another sheet shown. hint: the caption meanwhile.
   */
  startBox({ onDone, onCancel = null, hint = '' } = {}) {
    if (this.boxing) this.endBox(true);
    this.boxing = { onDone, onCancel, was: this.caption.textContent || '' };
    this.el.classList.add('boxing');
    this.#putCaption(hint);
    this.stage.focus({ preventScroll: true });
  }

  /** Box mode off (cancelled: its onCancel is told). */
  endBox(cancelled = false) {
    const b = this.boxing;
    if (!b) return;
    this.boxing = null;
    this.el.classList.remove('boxing');
    this.band.style.display = 'none';
    this.#putCaption(b.was);
    if (cancelled) b.onCancel?.();
  }

  /**
   * Shows page `n` (1-based) of pdf.js document `doc`, fitted in the view (fit: false keeps the place of a page already
   * shown; layered: the page by layers (setLayered), taken up once the page is in - null draws pdf.js's picture;
   * rotation: the turn it is shown at - the engine's for that sheet, its /Rotate and any turn found for a sheet drawn
   * turned on its page (engine 1.20) - else the page's own /Rotate).
   */
  async show(doc, n, { fit = true, layered = undefined, rotation = undefined } = {}) {
    if (doc !== this.doc) {
      this.cache.clear();
      this.doc = doc;
      this.n = 0;
    }
    this.el.style.display = '';
    if (n === this.n && this.pg && (rotation === undefined || rotation === this.rot)) {
      if (fit) this.fit();
      return;
    }
    if (this.boxing) this.endBox(true); // (a box is drawn on the sheet it was asked on)
    const seq = ++this.seq;
    this.#cancel();
    const pg = await doc.getPage(n);
    if (seq !== this.seq) return;
    this.pg = pg;
    this.n = n;
    this.rot = ((((rotation ?? pg.rotate ?? 0) % 360) + 360) % 360);
    if (layered !== undefined) this.layered = layered || null;
    this.vp1 = this.#viewport(1);
    // the engine's points (the sheet as shown) <-> PDF user space, which pdf.js's viewport takes
    const fr = shownFrame(pg.view, this.rot);
    this.fromUser = fr.m;
    this.toUser = invertMatrix(fr.m);
    this.W = this.vp1.width;
    this.H = this.vp1.height;
    this.paper.style.width = `${this.W}px`;
    this.paper.style.height = `${this.H}px`;
    this.#dropTile();
    // white paper until this sheet's picture is drawn: the last sheet's stayed up meanwhile, under this one's name
    // (round 7: M 401 picked, the schedules of M 601 shown for seconds)
    if (!this.cache.has(n)) this.#putBase(h('canvas.jp-base'));
    this.fit();
    // the picture comes when pdf.js has drawn it (white paper until then); `drawn` resolves then
    this.drawn = this.#drawBase(pg, n, seq);
  }

  /** Nothing on screen (no set open). */
  clear() {
    this.#cancel();
    this.seq++;
    this.doc = null;
    this.pg = null;
    this.n = 0;
    this.cache.clear();
    this.marks = [];
    this.layered = null;
    this.#dropTile();
    this.ui.replaceChildren();
    this.el.style.display = 'none';
  }

  /**
   * Shows the sheet drawn from its own lines a layer at a time (layered: { pg, words, cls, hidden, colour } of the page
   * on show; layerdraw.js), or pdf.js's picture again (null). Called again after the hidden set or the colouring
   * changed: the sheet is drawn afresh.
   */
  setLayered(layered) {
    this.layered = layered || null;
    if (!this.pg) return;
    this.#cancel();
    this.#dropTile();
    const seq = ++this.seq;
    this.drawn = this.#drawBase(this.pg, this.n, seq);
  }

  /** The shapes drawn over the sheet: [{ box: [x0, y0, x1, y1] | null, line: [[x, y]...] | null, cls }] in sheet points. */
  setMarks(marks) {
    this.marks = Array.isArray(marks) ? marks.filter(Boolean) : [];
    this.#drawMarks();
  }

  /** The whole sheet in the view. */
  fit() {
    const { w, h: hh } = this.#size();
    if (!this.W || !w) return;
    const pad = 12;
    this.z = Math.max(0.01, Math.min((w - 2 * pad) / this.W, (hh - 2 * pad) / this.H));
    this.tx = (w - this.W * this.z) / 2;
    this.ty = (hh - this.H * this.z) / 2;
    this.fitted = true;
    this.#apply();
  }

  /**
   * Brings `box` (sheet points) into the view with `ctx` (sheet points: what to see around it) when it is not well in
   * sight already: the view moves only when the box is off the screen, too small to read or far too big (force: it
   * always moves, Zoom To).
   */
  reveal(box, ctx = null, { force = false } = {}) {
    if (!box || !this.vp1) return;
    const { w, h: hh } = this.#size();
    if (!w) return;
    const b = this.#rectPx(box);
    const c = this.#rectPx(ctx || box);
    const z = Math.min(MAX_Z, Math.max(this.#fitZ(), Math.min((w * 0.92) / Math.max(1, c[2] - c[0]), (hh * 0.92) / Math.max(1, c[3] - c[1]))));
    const s = [this.tx + this.z * b[0], this.ty + this.z * b[1], this.tx + this.z * b[2], this.ty + this.z * b[3]];
    const m = 0.06;
    const inside = s[0] >= w * m && s[2] <= w * (1 - m) && s[1] >= hh * m && s[3] <= hh * (1 - m);
    if (!force && inside && this.z >= z * 0.45 && this.z <= z * 2.5) return;
    this.z = z;
    // centre on the context, but keep the box itself in sight when the context is bigger than the view
    let cx = (c[0] + c[2]) / 2, cy = (c[1] + c[3]) / 2;
    const half = [(w * 0.9) / (2 * z), (hh * 0.9) / (2 * z)];
    const bx = (b[0] + b[2]) / 2, by = (b[1] + b[3]) / 2;
    if (Math.abs(bx - cx) > half[0] - (b[2] - b[0]) / 2) cx = bx;
    if (Math.abs(by - cy) > half[1] - (b[3] - b[1]) / 2) cy = by;
    this.tx = w / 2 - cx * z;
    this.ty = hh / 2 - cy * z;
    this.fitted = false;
    this.#apply();
  }

  /** Where the sheet stands (its zoom and position), kept when another set's tab comes up. */
  place() {
    return { n: this.n, z: this.z, tx: this.tx, ty: this.ty, fitted: this.fitted };
  }

  /** Puts the sheet back where it stood (when it is the same sheet that is on show). */
  setPlace(p) {
    if (!p || !this.vp1 || p.n !== this.n) return;
    if (p.fitted) { this.fit(); return; }
    this.z = p.z;
    this.tx = p.tx;
    this.ty = p.ty;
    this.fitted = false;
    this.#apply();
  }

  /** Zoom by `f` about the stage point (cx, cy) (screen px within the stage). */
  zoomAt(f, cx, cy) {
    const z = Math.min(MAX_Z, Math.max(this.#fitZ() * 0.25, this.z * f));
    if (z === this.z) return;
    this.tx = cx - ((cx - this.tx) * z) / this.z;
    this.ty = cy - ((cy - this.ty) * z) / this.z;
    this.z = z;
    this.fitted = false;
    this.#apply();
  }

  /** A picture of `box` (sheet points) with some room round it, for Ask AI: { canvas, dataUrl } at about `px` across. */
  async picture(box, { pad = 0.25, px = 1100, maxPx = 1600, whole = false } = {}) {
    // (0.87.0 whole: the whole sheet, nothing outlined - AI control's snapshot of a sheet)
    if (!this.doc || (!box && !whole)) return null;
    const pg = this.pg && this.n ? this.pg : null;
    if (!pg) return null;
    const r = whole ? [0, 0, this.W, this.H] : this.#rectPx(box);
    const bw = r[2] - r[0], bh = r[3] - r[1];
    const padPx = whole ? 0 : Math.max(bw, bh) * pad + 6;
    const x0 = Math.max(0, r[0] - padPx), y0 = Math.max(0, r[1] - padPx);
    const x1 = Math.min(this.W, r[2] + padPx), y1 = Math.min(this.H, r[3] + padPx);
    const s = Math.min(px / Math.max(1, x1 - x0), maxPx / Math.max(1, y1 - y0), 12);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((x1 - x0) * s));
    canvas.height = Math.max(1, Math.round((y1 - y0) * s));
    const vp = this.#viewport(s);
    const ctx = canvas.getContext('2d');
    await pg.render({ canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, -x0 * s, -y0 * s], annotationMode: pdfjs.AnnotationMode.ENABLE, background: '#ffffff' }).promise;
    if (whole) return { canvas, dataUrl: canvas.toDataURL('image/png') };
    // what is asked about, outlined the way the screen outlines it (the question says "outlined in orange")
    const css = getComputedStyle(this.el);
    ctx.strokeStyle = css.getPropertyValue('--orange').trim() || 'orange';
    ctx.lineWidth = Math.max(2, Math.round(canvas.width / 400));
    ctx.setLineDash([7 * ctx.lineWidth / 2, 4 * ctx.lineWidth / 2]);
    const g = 3;
    ctx.strokeRect((r[0] - x0) * s - g, (r[1] - y0) * s - g, bw * s + 2 * g, bh * s + 2 * g);
    return { canvas, dataUrl: canvas.toDataURL('image/png') };
  }

  /** The stage's focus (keys: Space pans). */
  focus() {
    this.stage.focus({ preventScroll: true });
  }

  // ───────────────────────────── drawing ─────────────────────────────

  #size() {
    return { w: this.stage.clientWidth, h: this.stage.clientHeight };
  }

  /** pdf.js's viewport of the page on show at `scale`, at the turn it is shown at. */
  #viewport(scale) {
    return this.pg.getViewport({ scale, rotation: this.rot });
  }

  #fitZ() {
    const { w, h: hh } = this.#size();
    return this.W && w ? Math.min((w - 24) / this.W, (hh - 24) / this.H) : 1;
  }

  /** A sheet point (the engine's) in page px at zoom 1 (the screen: tx + z * px, ty + z * py). */
  pagePx(x, y) {
    return this.#vpPt(x, y);
  }

  /** A sheet point (the engine's) in page px. */
  #vpPt(x, y) {
    return this.vp1.convertToViewportPoint(...apply(this.toUser || [1, 0, 0, 1, 0, 0], x, y));
  }

  /** A page px back in sheet points (the engine's). */
  #sheetPt(px, py) {
    return apply(this.fromUser || [1, 0, 0, 1, 0, 0], ...this.vp1.convertToPdfPoint(px, py));
  }

  /** pdf.js's viewport transform taking the engine's sheet points (not user space) to px. */
  #sheetTransform(vp) {
    return mulM(vp.transform, this.toUser || [1, 0, 0, 1, 0, 0]);
  }

  /** A box in sheet points as a rectangle in page px. */
  #rectPx(box) {
    const p = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => this.#vpPt(x, y));
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }

  #apply() {
    this.paper.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.z})`;
    this.#drawMarks();
    clearTimeout(this.tileTimer);
    this.tileTimer = setTimeout(() => this.#drawTile(), 140);
    this.onView?.();
  }

  #resized() {
    if (!this.pg) return;
    if (this.fitted) this.fit();
    else this.#apply();
  }

  #cancel() {
    if (this.renderTask) {
      try { this.renderTask.cancel(); } catch { /* done already */ }
      this.renderTask = null;
    }
    clearTimeout(this.tileTimer);
  }

  async #drawBase(pg, n, seq) {
    const dpr = window.devicePixelRatio || 1;
    const scale = Math.min(2 * dpr, BASE_MAX_PX / Math.max(this.W, this.H));
    this.baseScale = scale;
    const cached = this.layered ? null : this.cache.get(n);
    if (cached && cached.scale === scale && cached.rot === this.rot) {
      this.#putBase(cached.canvas);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.className = 'jp-base';
    const rot = this.rot;
    const vp = pg.getViewport({ scale, rotation: rot });
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    if (this.layered) {
      // the sheet from its own lines, the hidden layers left out (drawn here, not by pdf.js)
      drawLayers(canvas.getContext('2d'), this.layered, { transform: this.#sheetTransform(vp), w: canvas.width, h: canvas.height });
      if (seq !== this.seq) return;
      this.#putBase(canvas);
      this.#drawTile();
      return;
    }
    const task = pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp, annotationMode: pdfjs.AnnotationMode.ENABLE, background: '#ffffff' });
    this.renderTask = task;
    try {
      await task.promise;
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException') console.warn('sheet not drawn', err);
      return;
    } finally {
      if (this.renderTask === task) this.renderTask = null;
    }
    if (seq !== this.seq) return;
    this.cache.set(n, { canvas, scale, rot });
    while (this.cache.size > 3) this.cache.delete(this.cache.keys().next().value);
    this.#putBase(canvas);
    this.#drawTile();
  }

  #putBase(canvas) {
    if (this.base !== canvas) {
      this.base.replaceWith(canvas);
      this.base = canvas;
    }
  }

  #dropTile() {
    this.tile?.remove();
    this.tile = null;
  }

  /** The part of the sheet in sight drawn sharp at this zoom (when the whole-sheet picture is not sharp enough). */
  async #drawTile() {
    const pg = this.pg;
    if (!pg || this.renderTask) {
      if (pg && this.renderTask) { clearTimeout(this.tileTimer); this.tileTimer = setTimeout(() => this.#drawTile(), 140); }
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    const s = this.z * dpr;
    if (s <= this.baseScale * 1.05) {
      this.#dropTile();
      return;
    }
    const { w, h: hh } = this.#size();
    const x0 = Math.max(0, -this.tx / this.z), y0 = Math.max(0, -this.ty / this.z);
    const x1 = Math.min(this.W, (w - this.tx) / this.z), y1 = Math.min(this.H, (hh - this.ty) / this.z);
    if (x1 - x0 < 1 || y1 - y0 < 1) return;
    const cw = Math.ceil((x1 - x0) * s), ch = Math.ceil((y1 - y0) * s);
    if (cw * ch > 40e6) return;
    const seq = this.seq, z = this.z, tx = this.tx, ty = this.ty;
    const canvas = document.createElement('canvas');
    canvas.className = 'jp-tile';
    canvas.width = cw;
    canvas.height = ch;
    const vp = pg.getViewport({ scale: s, rotation: this.rot });
    if (this.layered) {
      // only what is in sight is drawn: the part's corners back in sheet points
      const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([px, py]) => this.#sheetPt(px, py));
      const clip = [Math.min(...corners.map((q) => q[0])), Math.min(...corners.map((q) => q[1])), Math.max(...corners.map((q) => q[0])), Math.max(...corners.map((q) => q[1]))];
      drawLayers(canvas.getContext('2d'), this.layered, { transform: this.#sheetTransform(vp), offset: [x0 * s, y0 * s], w: cw, h: ch, clip });
    } else {
      const task = pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: [1, 0, 0, 1, -x0 * s, -y0 * s], annotationMode: pdfjs.AnnotationMode.ENABLE, background: '#ffffff' });
      this.renderTask = task;
      try {
        await task.promise;
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException') console.warn('sheet part not drawn', err);
        return;
      } finally {
        if (this.renderTask === task) this.renderTask = null;
      }
    }
    if (seq !== this.seq || pg !== this.pg) return;
    Object.assign(canvas.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
    this.#dropTile();
    this.tile = canvas;
    this.paper.appendChild(canvas);
    // the view moved while it was drawn: draw the part in sight now
    if (z !== this.z || tx !== this.tx || ty !== this.ty) { clearTimeout(this.tileTimer); this.tileTimer = setTimeout(() => this.#drawTile(), 60); }
  }

  /** The marks over the sheet, in screen px (crisp at any zoom). */
  #drawMarks() {
    const ui = this.ui;
    ui.replaceChildren();
    if (!this.vp1 || !this.marks.length) return;
    const S = ([x, y]) => {
      const [vx, vy] = this.#vpPt(x, y);
      return [this.tx + this.z * vx, this.ty + this.z * vy];
    };
    for (const m of this.marks) {
      if (m.page && m.page !== this.n) continue;
      if (m.line && m.line.length > 1) {
        ui.appendChild(svgEl('polyline', { class: m.lineCls || 'jp-sn-box num tk-runline', points: m.line.map(S).map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ') }));
      }
      if (m.box) {
        const g = 3; // a little room round what is outlined
        const r = this.#rectPx(m.box);
        const x0 = this.tx + this.z * r[0] - g, y0 = this.ty + this.z * r[1] - g;
        ui.appendChild(svgEl('rect', { class: m.cls || 'jp-sn-box num', x: x0.toFixed(1), y: y0.toFixed(1), width: Math.max(4, this.z * (r[2] - r[0]) + 2 * g).toFixed(1), height: Math.max(4, this.z * (r[3] - r[1]) + 2 * g).toFixed(1) }));
        // (0.68.0) a plan marked on the sheet: its name and scale over its top left corner
        if (m.label) {
          const t = svgEl('text', { class: 'tk-planname', x: (x0 + 4).toFixed(1), y: Math.max(14, y0 - 6).toFixed(1) });
          t.textContent = m.label;
          ui.appendChild(t);
        }
      }
    }
  }

  // ───────────────────────────── input ─────────────────────────────

  #bindInput() {
    const st = this.stage;
    let pan = null;
    let press = null;
    let band = null; // (0.68.0) a box being dragged: where it started (stage px)
    let space = false;
    let lastMid = { t: 0, x: 0, y: 0 };
    const local = (e) => {
      const r = st.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    st.addEventListener('wheel', (e) => {
      if (!this.pg) return;
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const [cx, cy] = local(e);
      this.zoomAt(Math.pow(1.0018, -dy), cx, cy); // wheel forward = zoom in
    }, { passive: false });
    const startPan = (e) => {
      pan = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, id: e.pointerId };
      st.setPointerCapture(e.pointerId);
      this.el.classList.add('panning');
    };
    st.addEventListener('pointerdown', (e) => {
      st.focus({ preventScroll: true });
      if (!this.pg) return;
      if (e.button === 1) {
        e.preventDefault();
        const now = performance.now();
        if (now - lastMid.t < DOUBLE_MS && Math.hypot(e.clientX - lastMid.x, e.clientY - lastMid.y) < DOUBLE_PX) {
          lastMid = { t: 0, x: 0, y: 0 };
          this.fit(); // a double middle click fits
          return;
        }
        lastMid = { t: now, x: e.clientX, y: e.clientY };
        startPan(e);
        return;
      }
      if (e.button === 0) {
        if (space) { startPan(e); return; }
        if (this.boxing) {
          const [sx, sy] = local(e);
          band = { x: sx, y: sy, id: e.pointerId };
          st.setPointerCapture(e.pointerId);
          return;
        }
        press = { x: e.clientX, y: e.clientY, id: e.pointerId };
        st.setPointerCapture(e.pointerId);
      }
    });
    st.addEventListener('pointermove', (e) => {
      if (band && e.pointerId === band.id) {
        const [sx, sy] = local(e);
        Object.assign(this.band.style, { display: '', left: `${Math.min(sx, band.x)}px`, top: `${Math.min(sy, band.y)}px`, width: `${Math.abs(sx - band.x)}px`, height: `${Math.abs(sy - band.y)}px` });
        return;
      }
      if (press && e.pointerId === press.id && !pan && Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_PX) {
        const p = press;
        press = null;
        startPan({ clientX: p.x, clientY: p.y, pointerId: p.id });
      }
      if (pan && e.pointerId === pan.id) {
        this.tx = pan.tx + (e.clientX - pan.x);
        this.ty = pan.ty + (e.clientY - pan.y);
        this.fitted = false;
        this.#apply();
      }
    });
    const end = (e) => {
      if (band && e.pointerId === band.id) {
        const b = band;
        band = null;
        this.band.style.display = 'none';
        const [sx, sy] = local(e);
        // (a click, or a box too small to hold a plan: still waiting for the box)
        if (e.type !== 'pointerup' || !this.vp1 || !this.boxing || Math.abs(sx - b.x) < 12 || Math.abs(sy - b.y) < 12) return;
        const p = this.#sheetPt((b.x - this.tx) / this.z, (b.y - this.ty) / this.z), q = this.#sheetPt((sx - this.tx) / this.z, (sy - this.ty) / this.z);
        const done = this.boxing.onDone;
        this.endBox(false);
        done?.([Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]);
        return;
      }
      if (pan && e.pointerId === pan.id) {
        pan = null;
        this.el.classList.remove('panning');
        return;
      }
      if (press && e.pointerId === press.id) {
        press = null;
        if (e.type !== 'pointerup' || !this.vp1) return;
        const [sx, sy] = local(e);
        const [x, y] = this.#sheetPt((sx - this.tx) / this.z, (sy - this.ty) / this.z);
        this.onPick?.(this.n, x, y);
      }
    };
    st.addEventListener('pointerup', end);
    st.addEventListener('pointercancel', end);
    st.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.boxing) { band = null; this.endBox(true); return; } // (a right click cancels the box)
      if (!this.vp1 || !this.onMenu) return;
      const [sx, sy] = local(e);
      const [x, y] = this.#sheetPt((sx - this.tx) / this.z, (sy - this.ty) / this.z);
      this.onMenu(this.n, x, y, e.clientX, e.clientY);
    });
    st.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.boxing) {
        e.preventDefault();
        e.stopPropagation();
        band = null;
        this.endBox(true);
        return;
      }
      if (e.key === ' ' && !e.repeat) {
        space = true;
        this.el.classList.add('space-pan');
        e.preventDefault();
      }
    });
    st.addEventListener('keyup', (e) => {
      if (e.key === ' ') {
        space = false;
        this.el.classList.remove('space-pan');
      }
    });
    st.addEventListener('blur', () => {
      space = false;
      this.el.classList.remove('space-pan');
    });
  }
}
