// Sketch editing mode: rendering of the active sketch (curves, points, profiles, constraint glyphs,
// dimensions), picking/snapping/inference, selection, dragging, dimension editing, sketch palette,
// and sketch-local undo. Drawing tools live in tools.js; modify operations in ops.js.
import * as THREE from 'three';
import { clone } from '../core/events.js';
import { h, iconEl, toast, ask } from '../ui/dom.js';
import { followPointer } from '../ui/pointerdrag.js';
import { frameWindow } from '../ui/winframe.js';
import { HudBoxes } from '../ui/hud.js';
import { icon } from '../ui/icons.js';
import { solveSketch } from './solver.js';
import { findRegions } from './profiles.js';
import {
  ORIGIN_ID, isCurve, entPoints, curvePolyline, closestOnCurve, pt, arcRadius, arcAngles, profileCurves,
  sketchBBox, measureDim, deleteEntities, dirOf, curvePolylines, curveEnds, pruneHelpers,
} from './model.js';
import { sketchColors, frameMatrix, polyToSegs, regionMesh } from './render.js';
import { insideRegion, crossesOutline } from '../view/region.js';
import { easeLevelPlumb, CUE_COLORS } from '../core/linecue.js';
import { addCue3d, cueAt } from '../view/linecue3d.js';
import { uvViewBox } from './cueview.js';
import { finishAuto } from './autofinish.js';

const PICK_PX = 8;
const SNAP_PX = 10;

export class SketchEditor {
  constructor(app, feature) {
    this.app = app;
    this.feature = feature;
    this.sk = feature.sk;
    this.vp = app.vp;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    this.vp.groups.sketch.add(this.group);
    // the drawing cue (0.108.0) is in world units, so it has a group of its own (this.group carries the sketch's frame)
    this.cueGroup = new THREE.Group();
    this.vp.groups.sketch.add(this.cueGroup);
    this.tool = null;
    this.hudBox = new HudBoxes(app, { onChange: () => this.tool?.hudChanged?.(this.hudBox.values()), onEnter: (v) => this.tool?.hudEnter?.(v), onEscape: () => { this.vp.dom.focus(); this.setTool(null); } });
    this.sel = new Set();
    this.hover = null;
    this.undoStack = [];
    this.redoStack = [];
    this.labels = [];
    this.drag = null;
    this.changed = false;
    this.opts = { showProfile: true, showPoints: true, showDims: true, showCons: true, showProjected: true, grid: true, snap: false, slice: false, lookAt: true };
    this.status = new Map();
    this.regions = [];
    this.guides = null;
    this.colors = sketchColors(app.theme);
  }

  get frame() { return this.app.regen.sketches.get(this.feature.id)?.frame || { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }; }

  // ======================================================================== lifecycle
  async enter() {
    // the undo point is the document as it was before editing rolled the history marker back to this sketch
    this.docSnapshot = this.app.doc.snapshot(this.app._savedMarker);
    this.isNew = !!this.feature._new;
    delete this.feature._new;
    this.group.matrix.copy(frameMatrix(this.frame, 0));
    this.buildPalette();
    this.solve();
    if (this.isNew && this.opts.lookAt) this.lookAt(true);
    this.app.sketchLayer?.rebuild();
    this.app.updateHint('');
  }

  async exit(keep) {
    this.tool?.cancel?.();
    this.tool = null;
    // (0.113.0) Finish Sketch with AutoConstrain on (the Sketch Palette): what the sketch nearly keeps, one undo step
    if (keep && this.app.prefs.sketchAutoFinish) { try { finishAuto(this.app, this); } catch (e) { console.warn('autoconstrain', e); } }
    this.underPanel?.close();
    this.clearLabels();
    this.palette?.remove();
    this.hudBox.hide();
    this.vp.groups.sketch.remove(this.group);
    this.vp.disposeObject(this.group);
    this.vp.groups.sketch.remove(this.cueGroup);
    this.vp.disposeObject(this.cueGroup);
    if (keep && this.changed) {
      const d = this.app.doc;
      d.history.undoStack.push({ label: `Edit ${this.feature.name}`, data: this.docSnapshot });
      d.history.redoStack.length = 0;
      d.touch('sketch');
    } else if (!keep && this.changed) {
      this.app.doc.data = JSON.parse(this.docSnapshot);
      this.app.doc._paramCache = null;
    }
    this.app.updateHint('');
    this.vp.requestRender();
  }

  finish() { return this.app.exitSketchMode(true); }

  lookAt(fit = false) {
    const fr = this.frame;
    this.vp.nav.setView(new THREE.Vector3(...fr.n), new THREE.Vector3(...fr.y), { face: true });
    if (fit) {
      const bb = sketchBBox(this.sk);
      const M = frameMatrix(fr);
      const box = new THREE.Box3();
      if (bb && (bb.max[0] - bb.min[0] > 1e-6 || bb.max[1] - bb.min[1] > 1e-6)) {
        box.expandByPoint(new THREE.Vector3(bb.min[0], bb.min[1], 0).applyMatrix4(M));
        box.expandByPoint(new THREE.Vector3(bb.max[0], bb.max[1], 0).applyMatrix4(M));
        box.expandByScalar(Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]) * 0.15);
        this.vp.fitBox(box);
      } else {
        const content = this.vp.contentBox(false);
        if (!content.isEmpty()) this.vp.fitBox(content);
        else { box.expandByPoint(new THREE.Vector3(-6, -6, 0).applyMatrix4(M)); box.expandByPoint(new THREE.Vector3(6, 6, 0).applyMatrix4(M)); this.vp.fitBox(box); }
      }
    }
  }

  // ======================================================================== undo (sketch-local)
  begin(label = 'sketch') {
    this.undoStack.push({ label, sk: JSON.stringify(this.sk), params: JSON.stringify(this.app.doc.data.params), seq: this.app.doc.data.paramSeq });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack.length = 0;
    this.changed = true;
  }
  _restore(s) {
    const sk = JSON.parse(s.sk);
    Object.keys(this.sk).forEach((k) => delete this.sk[k]);
    Object.assign(this.sk, sk);
    this.app.doc.data.params = JSON.parse(s.params);
    this.app.doc.data.paramSeq = s.seq;
    this.app.doc._paramCache = null;
  }
  _snap() { return { sk: JSON.stringify(this.sk), params: JSON.stringify(this.app.doc.data.params), seq: this.app.doc.data.paramSeq }; }
  undo() {
    if (this.tool?.undoStep?.()) return true;
    const s = this.undoStack.pop();
    if (!s) return true; // swallow: don't undo outside the sketch while editing
    this.redoStack.push(this._snap());
    this._restore(s);
    this.sel.clear();
    this.solve();
    return true;
  }
  redo() {
    const s = this.redoStack.pop();
    if (!s) return true;
    this.undoStack.push(this._snap());
    this._restore(s);
    this.solve();
    return true;
  }

  // ======================================================================== solving + rendering
  dimValue = (d) => this.app.doc.paramValue(d.param);

  /** Solve, recompute regions and redraw. opts: {drag, analyze} */
  solve(opts = {}) {
    let r = null;
    try { r = solveSketch(this.sk, this.dimValue, opts); } catch (e) { console.warn(e); }
    if (r && opts.analyze !== false) { this.status = r.status; this.lastSolve = r; }
    if (!opts.drag) this.refreshRegions();
    this.render();
    return r;
  }

  /** The profiles found again (a drag skips them while it moves; Move/Copy's preview shows them where the curves went). */
  refreshRegions() {
    try { this.regions = findRegions(profileCurves(this.sk)); } catch (e) { console.warn('regions', e); this.regions = []; }
    const sd = this.app.regen.sketches.get(this.feature.id);
    if (sd) sd.regions = this.regions;
    this.vp.markSceneDirty();
  }

  wpp() {
    const fr = this.frame;
    return this.vp.nav.worldPerPixel(new THREE.Vector3(...fr.o));
  }

  render() {
    const vp = this.vp, g = this.group, c = this.colors;
    for (const ch of [...g.children]) { g.remove(ch); vp.disposeObject(ch); }
    g.matrix.copy(frameMatrix(this.frame, vp.nav.dist * 2e-5));
    const sk = this.sk;
    const buckets = new Map();
    const push = (key, color, width, segs, opts) => {
      if (!buckets.has(key)) buckets.set(key, { color, width, segs: [], opts });
      buckets.get(key).segs.push(...segs);
    };
    const selCurves = new Set([...this.sel].filter((k) => k.startsWith('e:')).map((k) => k.slice(2)));
    const conflicted = this.lastSolve && !this.lastSolve.ok;
    const ctlSegs = [];
    for (const [id, e] of Object.entries(sk.ents)) {
      if (!isCurve(e)) continue;
      const segs = curvePolylines(sk, id, 96).flatMap((pl) => polyToSegs(pl));
      // (0.113.0) a conic's legs to its shoulder and a control point spline's polygon, dashed
      if (!e.ref && (e.t === 'conic' || e.t === 'cspline')) {
        const ids = e.t === 'conic' ? [e.p1, e.apex, e.p2] : [...e.pts, ...(e.closed ? [e.pts[0]] : [])];
        const P = ids.map((q) => pt(sk, q)).filter(Boolean);
        ctlSegs.push(...polyToSegs(P));
      }
      const isSel = selCurves.has(id);
      const isHover = this.hover === `e:${id}`;
      if (e.ref && !this.opts.showProjected) continue;
      if (isSel) { push('sel', c.sel, 2.6, segs); continue; }
      if (isHover) { push('hover', c.hover, 2.6, segs); continue; }
      if (e.cons) { push('cons', c.cons, 1.4, segs, { dashed: true, dashSize: this.wpp() * 7, gapSize: this.wpp() * 5 }); continue; }
      if (e.ref || entPoints(e).every((p) => sk.ents[p]?.ref)) { push('ref', c.ref, 1.8, segs); continue; }
      const st = this.status.get(id);
      if (conflicted && this.conflictEnts?.has(id)) push('conflict', c.conflict, 2, segs);
      else if (st === 'full') push('full', c.full, 1.8, segs);
      else push('free', c.free, 1.8, segs);
    }
    if (ctlSegs.length) push('ctl', c.cons, 1, ctlSegs, { dashed: true, dashSize: this.wpp() * 4, gapSize: this.wpp() * 4 });
    for (const b of buckets.values()) {
      const l = vp.fatLines(b.segs, b.color, b.width, { ...(b.opts || {}), renderOrder: 7 });
      if (b.opts?.dashed) l.computeLineDistances();
      g.add(l);
    }
    // profiles
    if (this.opts.showProfile) {
      for (const reg of this.regions) {
        const isHover = this.hover === `r:${reg.key}`;
        const isSel = this.sel.has(`r:${reg.key}`);
        g.add(regionMesh(reg, isSel ? c.profileSel : c.profile, isSel ? 0.35 : isHover ? 0.36 : 0.17));
      }
    }
    // points
    if (this.opts.showPoints) {
      const pts = [], ptsFree = [], ptsSel = [], ptsRef = [];
      const used = new Set();
      for (const e of Object.values(sk.ents)) if (isCurve(e)) for (const p of entPoints(e)) used.add(p);
      for (const [id, e] of Object.entries(sk.ents)) {
        if (e.t !== 'point') continue;
        if (e.origin || e.helper) continue;
        const v = [e.x, e.y, 0];
        if (this.sel.has(`e:${id}`) || this.hover === `e:${id}`) ptsSel.push(...v);
        else if (e.ref) ptsRef.push(...v);
        else if (this.status.get(id) === 'full') pts.push(...v);
        else ptsFree.push(...v);
      }
      const mk = (arr, color, size) => {
        if (!arr.length) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
        const m = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, depthTest: false }));
        m.renderOrder = 9;
        g.add(m);
      };
      mk(pts, c.full, 5);
      mk(ptsFree, c.free, 5);
      mk(ptsRef, c.ref, 5);
      mk(ptsSel, c.sel, 8);
    }
    // origin marker (small cross)
    const o = this.wpp() * 7;
    g.add(vp.fatLines([-o, 0, 0, o, 0, 0, 0, -o, 0, 0, o, 0], 0xf08a24, 1.5, { renderOrder: 8 }));
    // guides (inference lines while drawing)
    if (this.guides?.length) {
      const segs = [];
      for (const gl of this.guides) segs.push(gl[0][0], gl[0][1], 0, gl[1][0], gl[1][1], 0);
      const l = vp.fatLines(segs, 0x9aa9b8, 1, { dashed: true, dashSize: this.wpp() * 4, gapSize: this.wpp() * 4, depthTest: false, renderOrder: 9 });
      l.computeLineDistances();
      g.add(l);
    }
    // tool preview geometry
    if (this.tool?.previewSegs) {
      const segs = this.tool.previewSegs();
      const tint = this.tool.cue?.tint; // level / plumb: the line being drawn takes the axis colour
      if (segs?.length) g.add(vp.fatLines(segs, tint ? parseInt(tint.slice(1), 16) : c.free, 1.6, { renderOrder: 8, depthTest: false }));
      const cons = this.tool.previewConsSegs?.();
      if (cons?.length) { const l = vp.fatLines(cons, c.cons, 1.3, { dashed: true, dashSize: this.wpp() * 7, gapSize: this.wpp() * 5, renderOrder: 8, depthTest: false }); l.computeLineDistances(); g.add(l); }
    }
    this.renderLabels();
    this.drawCue();
    this.underPanel?.update(); // (0.113.0) the Under-Constrained List follows the sketch
    vp.requestRender();
  }

  /** The part of the sketch's plane in sight, as a box in U / V (the run-on of the drawing cue stops at its edge), or null. */
  viewBoxUV() {
    const w = this.vp.width, hgt = this.vp.height;
    return uvViewBox([[0, 0], [w, 0], [w, hgt], [0, hgt]].map(([x, y]) => this.toUV(x, y)));
  }

  /** Where the tool's value boxes go on its cue (canvas pixels): { length, angle } or nulls. */
  cueSpots(cue) { return cue ? cueAt(this.vp, (p) => this.to3(p), cue) : { length: null, angle: null }; }

  /** The tool's drawing cue (tool.cue, src/core/linecue.js) and the dimension a Sketch Dimension click would make (tool.previewDim). */
  drawCue() {
    const vp = this.vp;
    for (const ch of [...this.cueGroup.children]) { this.cueGroup.remove(ch); vp.disposeObject(ch); }
    const cue = this.tool?.cue;
    if (cue && (cue.lines.length || cue.glyph)) {
      const shown = addCue3d(vp, this.cueGroup, cue, (p) => this.to3(p), { ink: 0x9aa9b8, unitsPerPx: this.wpp() });
      this.labels.push(...shown.labels);
    }
    const pd = this.tool?.previewDim?.();
    const geo = pd ? dimGeometry(this.sk, pd, this.wpp()) : null;
    if (geo) {
      const hex = pd.t === 'hdistance' ? CUE_COLORS.level : pd.t === 'vdistance' ? CUE_COLORS.plumb : null; // red level, green plumb
      const l = vp.fatLines(geo.segs, hex ? parseInt(hex.slice(1), 16) : this.colors.dim, 1, { depthTest: false, renderOrder: 9 });
      l.userData.noPick = true;
      this.group.add(l);
      const v = measureDim(this.sk, pd);
      if (Number.isFinite(v)) {
        let txt = pd.t === 'angle' ? this.app.fmtAng(v) : this.app.fmtLen(v);
        if (pd.t === 'radius') txt = `R${txt}`;
        if (pd.t === 'diameter') txt = `⌀${txt}`;
        const el = h('div', { class: 'dimlbl cue-word', 'data-role': 'preview' }, txt);
        if (hex) el.style.color = hex;
        el.style.pointerEvents = 'none';
        this.labels.push(vp.addLabel(el, this.to3(geo.text)));
      }
    }
  }

  // ======================================================================== labels: dimensions + constraint glyphs
  clearLabels() { for (const l of this.labels) l.remove(); this.labels = []; }
  to3(uv) {
    return new THREE.Vector3(uv[0], uv[1], 0).applyMatrix4(frameMatrix(this.frame));
  }

  renderLabels() {
    this.clearLabels();
    const app = this.app;
    const dimSegs = [];
    // occupied screen rectangles: constraint glyphs are nudged off dimension text and each other
    const taken = [];
    const hits = (r) => taken.some((t) => r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0);
    if (this.opts.showDims) {
      for (const d of this.sk.dims) {
        const geo = dimGeometry(this.sk, d, this.wpp());
        if (!geo) continue;
        dimSegs.push(...geo.segs);
        const sc = this.scr(geo.text);
        const hw = (this.dimText(d).length * 7 + 12) / 2;
        if (sc) taken.push({ x0: sc.x - hw, x1: sc.x + hw, y0: sc.y - 10, y1: sc.y + 10 });
        const el = h('div', { class: `dimlbl${d.driven ? ' driven' : ''}${this.sel.has(`d:${d.id}`) ? ' sel' : ''}${this.hover === `d:${d.id}` ? ' hot' : ''}${this.lastSolve?.conflicting?.has(`d:${d.id}`) ? ' conflict' : ''}` }, this.dimText(d));
        el.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          if (e.button !== 0) return;
          // double-click opens the value editor; detected here because the first click re-renders the labels
          const last = this._dimClick;
          if (last && last.id === d.id && performance.now() - last.t < 450 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 6) {
            this._dimClick = null;
            e.preventDefault();
            this.editDim(d);
            return;
          }
          this.startLabelDrag(e, d, el);
        });
        el.addEventListener('dblclick', (e) => e.stopPropagation());
        el.addEventListener('pointerenter', () => { this.hover = `d:${d.id}`; el.classList.add('hot'); });
        el.addEventListener('pointerleave', () => { if (this.hover === `d:${d.id}`) this.hover = null; el.classList.remove('hot'); });
        this.labels.push(this.vp.addLabel(el, this.to3(geo.text)));
      }
    }
    if (dimSegs.length) {
      const l = this.vp.fatLines(dimSegs, this.colors.dim, 1, { depthTest: false, renderOrder: 9 });
      this.group.add(l);
    }
    if (this.opts.showCons) {
      const slots = new Map();
      for (const c of this.sk.cons) {
        const g = glyphFor(c.t);
        if (!g) continue;
        if (c.t === 'coincident' && this.sk.ents[c.a]?.t === 'point' && this.sk.ents[c.b]?.t === 'point') continue;
        const anchor = consAnchor(this.sk, c);
        if (!anchor) continue;
        for (const [k, a] of anchor.entries()) {
          const key = `${Math.round(a.p[0] / (this.wpp() * 14))},${Math.round(a.p[1] / (this.wpp() * 14))}`;
          const n = slots.get(key) || 0;
          slots.set(key, n + 1);
          const el = h('div', { class: `cglyph${this.sel.has(`k:${c.id}`) ? ' sel' : ''}`, title: c.t }, iconEl(g));
          el.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            if (e.button !== 0) return;
            this.selectKey(`k:${c.id}`, e.ctrlKey || e.shiftKey);
          });
          el.addEventListener('pointerenter', () => { this.hover = `k:${c.id}`; this.highlightConsEnts(c); });
          el.addEventListener('pointerleave', () => { this.hover = null; this.render(); });
          // first free slot along the normal (then the opposite side), starting at the shared-anchor slot
          const w = this.wpp();
          let p = null;
          for (let tries = 0; tries < 12 && !p; tries++) {
            const side = tries % 2 === 0 ? 1 : -1;
            const step = n + Math.floor(tries / 2);
            const off = w * (14 + step * 20) * side;
            const q = [a.p[0] + a.n[0] * off, a.p[1] + a.n[1] * off];
            const sc = this.scr(q);
            const r = sc ? { x0: sc.x - 10, x1: sc.x + 10, y0: sc.y - 10, y1: sc.y + 10 } : null;
            if (!r || !hits(r) || tries === 11) { p = q; if (r) taken.push(r); }
          }
          this.labels.push(this.vp.addLabel(el, this.to3(p)));
          if (k > 0) break;
        }
      }
    }
  }

  highlightConsEnts(c) {
    // briefly mark constrained entities hovered
    const ids = [c.a, c.b, c.l].filter(Boolean);
    this._consHover = ids;
  }

  dimText(d) {
    const p = this.app.doc.param(d.param);
    const v = d.driven ? measureDim(this.sk, d) : this.app.doc.paramValue(d.param);
    const isAng = d.t === 'angle';
    let txt = isAng ? this.app.fmtAng(v) : this.app.fmtLen(v);
    if (d.t === 'radius') txt = `R${txt}`;
    if (d.t === 'diameter') txt = `⌀${txt}`;
    if (d.driven) txt = `(${txt})`;
    if (p && !d.driven && /[A-Za-z_]/.test(p.expr.replace(/\b(in|mm|cm|ft|deg|rad|m)\b/g, ''))) txt = `fx: ${txt}`;
    return txt;
  }

  startLabelDrag(e, d, el) {
    const start = { x: e.clientX, y: e.clientY };
    const rect = this.vp.dom.getBoundingClientRect();
    const move = (ev) => {
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4 && !move.dragging) return;
      move.dragging = true;
      const uv = this.toUV(ev.clientX - rect.left, ev.clientY - rect.top);
      if (uv) { d.pos = uv; this.renderLabels(); this.vp.requestRender(); }
    };
    const up = (ev) => {
      if (move.dragging) { this.changed = true; this._dimClick = null; return; }
      this._dimClick = { id: d.id, t: performance.now(), x: ev.clientX, y: ev.clientY };
      this.selectKey(`d:${d.id}`, ev.ctrlKey || ev.shiftKey);
    };
    // a lost press (pointercancel, the window losing focus) ends the drag where the label got to, never a click (0.112)
    followPointer({ move, up, cancel: () => { if (move.dragging) { this.changed = true; this._dimClick = null; } } });
  }

  /** Inline editor for a dimension's expression. */
  editDim(d, { isNew = false } = {}) {
    const app = this.app;
    const p = app.doc.param(d.param);
    if (!p) return;
    if (d.driven) {
      toast('Driven dimensions are measurements. Right-click to make it driving.', 'info');
      return;
    }
    const geo = dimGeometry(this.sk, d, this.wpp());
    const s = this.vp.toScreen(this.to3(geo.text));
    this.dimEditor?.remove();
    const input = h('input', { value: p.expr, spellcheck: 'false' });
    const wrap = h('div', { class: 'hud', style: { left: `${s.x - 50}px`, top: `${s.y - 12}px` } }, input);
    this.app.ui.overlay.append(wrap);
    this.dimEditor = wrap;
    setTimeout(() => { input.focus(); input.select(); }, 0);
    const kind = d.t === 'angle' ? 'angle' : 'length';
    let done = false;
    const commit = () => {
      if (done) return;
      done = true;
      const expr = input.value.trim();
      wrap.remove(); this.dimEditor = null;
      if (!expr || expr === p.expr) { if (isNew) this.render(); return; }
      let v;
      try { v = app.doc.evalExpr(expr, kind); } catch (e) { toast(e.message, 'error'); return; }
      if (!(v > 0) && kind === 'length' && d.t !== 'hdistance' && d.t !== 'vdistance') { toast('Value must be greater than zero', 'error'); return; }
      if (!isNew) this.begin('Edit dimension');
      const old = p.expr;
      p.expr = expr;
      app.doc._paramCache = null;
      const r = this.solve();
      if (r && !r.ok) {
        p.expr = old; app.doc._paramCache = null;
        this.solve();
        toast('That value cannot be solved with the current constraints', 'error');
      }
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      if (e.key === 'Escape') { e.preventDefault(); done = true; wrap.remove(); this.dimEditor = null; }
      if (e.key === 'Tab') { e.preventDefault(); commit(); }
    });
    input.addEventListener('blur', () => { if (this.dimEditor === wrap) commit(); });
  }

  /** (0.113.0) A conic's Rho, typed by the curve (0.05 to 0.95, an expression is fine): one undo step in the sketch. */
  editRho(id, info) {
    const e = this.sk.ents[id];
    if (!e) return;
    this.dimEditor?.remove();
    const input = h('input', { value: String(e.rho ?? 0.5), spellcheck: 'false', title: 'Rho (0.05 to 0.95)', 'aria-label': 'Rho' });
    const wrap = h('div', { class: 'hud' }, input);
    wrap.style.left = `${info.x - 40}px`;
    wrap.style.top = `${info.y - 30}px`;
    this.app.ui.overlay.append(wrap);
    this.dimEditor = wrap;
    setTimeout(() => { input.focus(); input.select(); }, 0);
    let done = false;
    const close = () => { done = true; wrap.remove(); if (this.dimEditor === wrap) this.dimEditor = null; };
    const commit = () => {
      if (done) return;
      let v;
      try { v = this.app.doc.evalExpr(input.value.trim() || '0', 'scalar'); } catch (err) { close(); toast(err.message, 'error'); return; }
      close();
      if (!(v >= 0.05 && v <= 0.95)) { toast('Rho must be between 0.05 and 0.95', 'error'); return; }
      if (Math.abs(v - (e.rho ?? 0.5)) < 1e-12) return;
      this.begin('Rho');
      e.rho = Math.round(v * 1e4) / 1e4;
      this.solve();
    };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter' || ev.key === 'Tab') { ev.preventDefault(); commit(); }
      if (ev.key === 'Escape') { ev.preventDefault(); close(); }
    });
    input.addEventListener('blur', () => { if (!done) commit(); });
  }

  // ======================================================================== coordinates + picking
  toUV(x, y) {
    const p = this.vp.framePoint(x, y, this.frame);
    if (!p) return null;
    const fr = this.frame;
    const d = [p.x - fr.o[0], p.y - fr.o[1], p.z - fr.o[2]];
    return [d[0] * fr.x[0] + d[1] * fr.x[1] + d[2] * fr.x[2], d[0] * fr.y[0] + d[1] * fr.y[1] + d[2] * fr.y[2]];
  }
  scr(uv) { return this.vp.toScreen(this.to3(uv)); }

  /** Nearest sketch entity to a screen point. */
  pickEntity(x, y, { points = true, curves = true, origin = true, exclude = null } = {}) {
    let best = null;
    const sk = this.sk;
    if (points) {
      for (const [id, e] of Object.entries(sk.ents)) {
        if (e.t !== 'point' || e.helper || (exclude && exclude.has(id))) continue;
        if (e.origin && !origin) continue;
        const s = this.scr([e.x, e.y]);
        const d = Math.hypot(s.x - x, s.y - y);
        if (d < PICK_PX && (!best || d < best.d)) best = { kind: 'point', id, d };
      }
    }
    if (best) return best;
    if (curves) {
      const uv = this.toUV(x, y);
      if (!uv) return null;
      const tol = this.wpp() * PICK_PX;
      for (const [id, e] of Object.entries(sk.ents)) {
        if (!isCurve(e) || (exclude && exclude.has(id))) continue;
        if (e.ref && !this.opts.showProjected) continue;
        const r = closestOnCurve(sk, id, uv);
        if (r.d < tol && (!best || r.d < best.dd)) best = { kind: 'curve', id, dd: r.d, d: r.d / this.wpp(), at: r.p };
      }
    }
    return best;
  }

  pickRegion(x, y) {
    const uv = this.toUV(x, y);
    if (!uv) return null;
    let best = null;
    for (const r of this.regions) {
      // smallest containing
      if (r.bbox && (uv[0] < r.bbox.min[0] || uv[0] > r.bbox.max[0] || uv[1] < r.bbox.min[1] || uv[1] > r.bbox.max[1])) continue;
      if (pointInRegionFast(r, uv) && (!best || r.area < best.area)) best = r;
    }
    return best;
  }

  /**
   * Snap the cursor for drawing tools. Returns {uv, point (existing point id), curve (curve id),
   * kind, hv:'h'|'v'|null, guides}. `from` = last placed point uv (for H/V/perpendicular inference).
   */
  snap(x, y, { from = null, fromCurveDir = null, exclude = null } = {}) {
    const uv0 = this.toUV(x, y);
    if (!uv0) return null;
    const w = this.wpp();
    const tol = SNAP_PX * w;
    const sk = this.sk;
    let res = { uv: uv0, kind: 'free', guides: [] };
    // 1. existing points (endpoints, centers, origin)
    let bestP = null;
    for (const [id, e] of Object.entries(sk.ents)) {
      if (e.t !== 'point' || e.helper || (exclude && exclude.has(id))) continue;
      const d = Math.hypot(e.x - uv0[0], e.y - uv0[1]);
      if (d < tol && (!bestP || d < bestP.d)) bestP = { id, d, uv: [e.x, e.y] };
    }
    if (bestP) {
      // landing on a point that is horizontally/vertically aligned with the last point also infers H/V
      let hvP = null;
      if (from && Math.hypot(bestP.uv[0] - from[0], bestP.uv[1] - from[1]) > tol) {
        const ali = tol * 0.25;
        if (Math.abs(bestP.uv[1] - from[1]) < ali) hvP = 'h';
        else if (Math.abs(bestP.uv[0] - from[0]) < ali) hvP = 'v';
      }
      return { uv: bestP.uv, point: bestP.id, kind: bestP.id === ORIGIN_ID ? 'origin' : 'point', hv: hvP, guides: [] };
    }
    // 2. midpoints of lines
    for (const [id, e] of Object.entries(sk.ents)) {
      if (e.t !== 'line' || (exclude && exclude.has(id))) continue;
      const a = pt(sk, e.p1), b = pt(sk, e.p2);
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const d = Math.hypot(m[0] - uv0[0], m[1] - uv0[1]);
      if (d < tol * 0.8) return { uv: m, curve: id, kind: 'midpoint', guides: [] };
    }
    // 3. H/V alignment with the previous point and with other points
    let uv = uv0.slice();
    let hv = null;
    const guides = [];
    if (from) {
      // The shared rule (src/core/linecue.js): within 10 px of level / plumb at the pointer and 12 degrees
      const e = easeLevelPlumb(from, uv, w);
      if (e) { uv = e.b.slice(); hv = e.kind === 'level' ? 'h' : 'v'; }
    }
    // alignment guides to existing points (dashed)
    let ax = null, ay = null;
    for (const [id, e] of Object.entries(sk.ents)) {
      if (e.t !== 'point' || e.helper || (exclude && exclude.has(id))) continue;
      if (hv !== 'v' && ax === null && Math.abs(uv[0] - e.x) < tol * 0.7) { ax = { x: e.x, y: e.y }; }
      if (hv !== 'h' && ay === null && Math.abs(uv[1] - e.y) < tol * 0.7) { ay = { x: e.x, y: e.y }; }
    }
    if (ax) { uv[0] = ax.x; guides.push([[ax.x, ax.y], [ax.x, uv[1]]]); }
    if (ay) { uv[1] = ay.y; guides.push([[ay.x, ay.y], [uv[0], ay.y]]); }
    // perpendicular / parallel to previous segment direction
    let perp = false, par = false;
    if (from && fromCurveDir && !hv) {
      const v = [uv[0] - from[0], uv[1] - from[1]];
      const L = Math.hypot(v[0], v[1]);
      if (L > tol) {
        const dot = (v[0] * fromCurveDir[0] + v[1] * fromCurveDir[1]) / L;
        const cr = (v[0] * fromCurveDir[1] - v[1] * fromCurveDir[0]) / L;
        if (Math.abs(dot) < 0.035) {
          const nrm = [-fromCurveDir[1], fromCurveDir[0]];
          const s = v[0] * nrm[0] + v[1] * nrm[1];
          uv = [from[0] + nrm[0] * s, from[1] + nrm[1] * s];
          perp = true;
        } else if (Math.abs(cr) < 0.035) {
          const s = v[0] * fromCurveDir[0] + v[1] * fromCurveDir[1];
          uv = [from[0] + fromCurveDir[0] * s, from[1] + fromCurveDir[1] * s];
          par = true;
        }
      }
    }
    // 4. on-curve snap
    if (!hv && !ax && !ay && !perp && !par) {
      let bestC = null;
      for (const [id, e] of Object.entries(sk.ents)) {
        // (0.113.0) a point lands on the curves that can hold one (not a conic, a control point spline or text)
        if (!isCurve(e) || e.t === 'conic' || e.t === 'cspline' || e.t === 'text' || (exclude && exclude.has(id))) continue;
        const r = closestOnCurve(sk, id, uv0);
        if (r.d < tol * 0.8 && (!bestC || r.d < bestC.d)) bestC = { id, d: r.d, uv: r.p };
      }
      if (bestC) return { uv: bestC.uv, curve: bestC.id, kind: 'oncurve', guides };
    }
    // 5. grid snap
    if (this.opts.snap && !hv && !ax && !ay) {
      const step = this.vp.grid.minor || 0.25;
      uv = [Math.round(uv[0] / step) * step, Math.round(uv[1] / step) * step];
    }
    res = { uv, kind: hv ? hv : perp ? 'perp' : par ? 'par' : 'free', hv, perp, par, guides };
    return res;
  }

  // ======================================================================== selection
  /** A click's pick: Shift / Ctrl add or drop it; a plain click picks it alone (the one picked stays picked). */
  selectKey(key, additive) {
    if (additive) { if (this.sel.has(key)) this.sel.delete(key); else this.sel.add(key); }
    else if (!(this.sel.size === 1 && this.sel.has(key))) { this.sel.clear(); this.sel.add(key); }
    this.render();
    this.app.emit('sketchSelection', this.selectedIds());
  }
  /** Invert Selection in a sketch: the curves (and points on no curve) picked drop out, the others come in. */
  invertSelection() {
    const onCurve = new Set();
    for (const e of Object.values(this.sk.ents)) {
      if (!isCurve(e)) continue;
      for (const k of ['p1', 'p2', 'c', 's', 'e']) if (e[k]) onCurve.add(e[k]);
      for (const p of e.pts || []) onCurve.add(p);
    }
    const keys = Object.entries(this.sk.ents).filter(([id, e]) => !e.origin && (isCurve(e) || (e.t === 'point' && !onCurve.has(id)))).map(([id]) => `e:${id}`);
    const next = keys.filter((k) => !this.sel.has(k));
    this.sel.clear();
    for (const k of next) this.sel.add(k);
    this.render();
    this.app.emit('sketchSelection', this.selectedIds());
    return next.length;
  }
  selectedIds() {
    const ents = [], cons = [], dims = [];
    for (const k of this.sel) {
      if (k.startsWith('e:')) ents.push(k.slice(2));
      else if (k.startsWith('k:')) cons.push(k.slice(2));
      else if (k.startsWith('d:')) dims.push(k.slice(2));
    }
    return { ents, cons, dims };
  }
  /** A window / crossing box or freeform outline (reg: {rect} | {poly}, or a bare rectangle) over the sketch. */
  boxSelect(r, crossing, additive) {
    if (this.tool) return true;
    if (!additive) this.sel.clear();
    const reg = r.rect || r.poly ? r : { rect: r };
    const inR = (s) => insideRegion(reg, s.x, s.y);
    for (const [id, e] of Object.entries(this.sk.ents)) {
      if (e.origin) continue;
      if (e.t === 'point') { if (inR(this.scr([e.x, e.y]))) this.sel.add(`e:${id}`); continue; }
      if (!isCurve(e)) continue;
      const polys = curvePolylines(this.sk, id, 32).map((pl) => pl.map((p) => this.scr(p)));
      // a piece of the curve crossing the outline: it is not wholly inside (window), and it touches (crossing), even
      // with both of a line's ends outside the box
      const crossed = polys.some((pts) => pts.some((p, i) => i > 0 && crossesOutline(reg, pts[i - 1], p)));
      const all = polys.length > 0 && polys.every((pts) => pts.every(inR)) && !crossed, any = crossed || polys.some((pts) => pts.some(inR));
      if (all || (crossing && any)) this.sel.add(`e:${id}`);
    }
    this.render();
    return true;
  }

  /** A paint stroke passing (x, y) (Paint Selection): the sketch geometry under it comes in. */
  paintAt(x, y) {
    if (this.tool) return;
    const hit = this.pickEntity(x, y, { origin: false });
    if (!hit || this.sk.ents[hit.id]?.origin) return;
    const key = `e:${hit.id}`;
    if (this.sel.has(key)) return;
    this.sel.add(key);
    this.render();
  }

  // ======================================================================== events from App
  pointerDown(info) {
    // a command open in the sketch (Move/Copy) takes the presses: a click picks for it, nothing is dragged here
    if (this.app.command?.inSketch) return false;
    if (this.tool) return this.tool.pointerDown?.(info) ?? false;
    // drag existing geometry
    const hit = this.pickEntity(info.x, info.y);
    if (hit) {
      const e = this.sk.ents[hit.id];
      if (e.ref || e.origin) return false;
      this.drag = { hit, x0: info.x, y0: info.y, started: false, uv0: this.toUV(info.x, info.y) };
      try { this.vp.dom.setPointerCapture(info.e.pointerId); } catch { /* */ }
      return true;
    }
    return false;
  }

  pointerMove(info) {
    if (this.tool) {
      this.tool.pointerMove?.(info);
      return true;
    }
    if (this.drag) {
      const d = this.drag;
      if (!d.started && Math.hypot(info.x - d.x0, info.y - d.y0) < 4) return true;
      if (!d.started) { d.started = true; this.begin('Drag'); d.base = clone(this.sk.ents); }
      const uv = this.toUV(info.x, info.y);
      if (!uv) return true;
      const du = [uv[0] - d.uv0[0], uv[1] - d.uv0[1]];
      const e = this.sk.ents[d.hit.id];
      let drags = [];
      let dragRadius = null;
      if (e.t === 'point') drags = [{ id: d.hit.id, x: uv[0], y: uv[1] }];
      else if (e.t === 'line') {
        drags = [e.p1, e.p2].map((p) => ({ id: p, x: d.base[p].x + du[0], y: d.base[p].y + du[1] }));
      } else if (e.t === 'circle') {
        const c = d.base[e.c];
        dragRadius = { id: d.hit.id, r: Math.hypot(uv[0] - c.x, uv[1] - c.y) };
      } else if (e.t === 'arc') {
        const c = d.base[e.c];
        dragRadius = { id: d.hit.id, r: Math.hypot(uv[0] - c.x, uv[1] - c.y) };
      } else if (e.t === 'spline' || isCurve(e)) {
        // (0.113.0) the new kinds move whole: every point they are built on
        drags = entPoints(e).filter((p) => d.base[p] && !d.base[p].ref && !d.base[p].origin).map((p) => ({ id: p, x: d.base[p].x + du[0], y: d.base[p].y + du[1] }));
      }
      // fixed-free check: unconstrained geometry moves directly if solver is not needed
      this.solve({ drag: drags.length ? drags : null, dragRadius, analyze: false });
      return true;
    }
    // hover
    const hit = this.pickEntity(info.x, info.y);
    let hk = hit ? `e:${hit.id}` : null;
    if (!hit && this.opts.showProfile) {
      const reg = this.pickRegion(info.x, info.y);
      if (reg) hk = `r:${reg.key}`;
    }
    if (hk !== this.hover) { this.hover = hk; this.render(); }
    this.showCoords(info);
    return true;
  }

  showCoords(info) {
    const uv = this.toUV(info.x, info.y);
    if (uv) this.app.ui.coords.textContent = `X ${this.app.fmtLen(uv[0])}   Y ${this.app.fmtLen(uv[1])}`;
  }

  pointerUp(info) {
    if (this.tool) return this.tool.pointerUp?.(info) ?? false;
    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      try { this.vp.dom.releasePointerCapture(info.e.pointerId); } catch { /* */ }
      if (d.started) { this.solve(); return true; }
      // it was a click on an entity -> select
      this.selectKey(`e:${d.hit.id}`, info.ctrl || info.shift);
      return true;
    }
    return false;
  }

  click(info) {
    if (this.tool) return this.tool.click?.(info) ?? true;
    const hit = this.pickEntity(info.x, info.y);
    if (hit) { this.selectKey(`e:${hit.id}`, info.ctrl || info.shift); return true; }
    if (this.opts.showProfile) {
      const reg = this.pickRegion(info.x, info.y);
      if (reg) { this.selectKey(`r:${reg.key}`, info.ctrl || info.shift); return true; }
    }
    if (!info.ctrl && !info.shift) { this.sel.clear(); this.render(); }
    return true;
  }

  dblclick(info) {
    if (this.tool) return this.tool.dblclick?.(info) ?? true;
    const hit = this.pickEntity(info.x, info.y, { points: false });
    // (0.113.0) a text opens its Text dialog; a conic its Rho
    if (hit && this.sk.ents[hit.id]?.t === 'text') { this.app.runCommand('sk.text', { edit: hit.id }); return true; }
    if (hit && this.sk.ents[hit.id]?.t === 'conic') { this.editRho(hit.id, info); return true; }
    if (hit) {
      // select the connected chain (double-click selects the tangent/connected chain)
      this.sel.clear();
      for (const id of connectedChain(this.sk, hit.id)) this.sel.add(`e:${id}`);
      this.render();
      return true;
    }
    return true;
  }

  key(e) {
    if (this.tool?.key) return this.tool.key(e);
    return false;
  }
  enterKey() {
    if (this.tool?.enter) { this.tool.enter(); return true; }
    return false;
  }
  escape() {
    if (this.dimEditor) { this.dimEditor.remove(); this.dimEditor = null; return true; }
    if (this.tool) { this.setTool(null); return true; }
    if (this.sel.size) { this.sel.clear(); this.render(); return true; }
    return true;
  }

  deleteSelection() {
    const { ents, cons, dims } = this.selectedIds();
    if (!ents.length && !cons.length && !dims.length) return false;
    this.begin('Delete');
    if (cons.length) { this.sk.cons = this.sk.cons.filter((c) => !cons.includes(c.id)); pruneHelpers(this.sk); }
    const removedParams = [];
    if (dims.length) {
      this.sk.dims = this.sk.dims.filter((d) => { if (dims.includes(d.id)) { removedParams.push(d.param); return false; } return true; });
    }
    const delEnts = ents.filter((id) => this.sk.ents[id] && !this.sk.ents[id].origin);
    if (delEnts.length) {
      const r = deleteEntities(this.sk, delEnts);
      removedParams.push(...r.removedParams);
      // projections whose entities are all gone
      this.sk.proj = (this.sk.proj || []).filter((pj) => pj.ents.some((id) => this.sk.ents[id]));
    }
    for (const p of removedParams) if (p) this.app.doc.deleteParam(p);
    this.sel.clear();
    this.solve();
    return true;
  }

  setTool(tool) {
    this.tool?.cancel?.();
    this.tool = tool;
    this.guides = null;
    this.hudBox.hide();
    this.app.updateHint(tool?.hint || '');
    this.app.refreshToolbarState();
    this.render();
  }

  // ======================================================================== HUD inputs near the cursor
  // (0.106.0) the boxes are the shared piece, src/ui/hud.js: BUILDING's drawing tools use it too
  get hudInputs() { return this.hudBox.inputs; }
  showHud(fields, x, y, at = null) { this.hudBox.show(fields, x, y, at); }
  hideHud() { this.hudBox.hide(); }
  hudValues() { return this.hudBox.values(); }
  /** Typing a digit while a drawing tool runs focuses the first HUD input. */
  focusHudWith(ch) { return this.hudBox.focusWith(ch); }

  // ======================================================================== sketch palette
  buildPalette() {
    const o = this.opts;
    const rows = [
      ['lookAt', 'Look At', null, () => this.lookAt(false)],
      ['grid', 'Sketch Grid', 'grid'],
      ['snap', 'Snap', 'snap'],
      ['slice', 'Slice', 'slice'],
      ['showProfile', 'Show Profile', 'showProfile'],
      ['showPoints', 'Show Points', 'showPoints'],
      ['showDims', 'Show Dimensions', 'showDims'],
      ['showCons', 'Show Constraints', 'showCons'],
      ['showProjected', 'Show Projected Geometries', 'showProjected'],
      ['autoFinish', 'AutoConstrain on Finish', 'autoFinish'], // (0.113.0) kept in the preferences
    ];
    const body = h('div', { class: 'fpanel-body' });
    body.append(h('div', { class: 'dgroup-head' }, 'OPTIONS'));
    const lt = h('div', { class: 'drow' }, h('label', null, 'Linetype'),
      h('div', { class: 'seg' },
        h('button', { title: 'Normal / Construction (X)', onclick: () => this.app.runCommand('sk.construction') }, iconEl('construction'))));
    body.append(lt);
    for (const [key, label, opt, action] of rows) {
      if (action) {
        body.append(h('div', { class: 'drow' }, h('label', null, label), h('button', { class: 'btn small sp-btn', onclick: action }, iconEl('look-at'), h('span', null, 'Look At'))));
        continue;
      }
      const cb = h('input', { type: 'checkbox' });
      cb.checked = opt === 'autoFinish' ? !!this.app.prefs.sketchAutoFinish : !!o[opt];
      cb.onchange = () => {
        if (opt === 'autoFinish') { this.app.prefs.sketchAutoFinish = cb.checked; this.app.savePrefs?.(); return; }
        o[opt] = cb.checked;
        if (opt === 'grid') this.vp.showGrid = cb.checked;
        if (opt === 'slice') this.applySlice(cb.checked);
        this.render();
      };
      body.append(h('label', { class: 'chk' }, cb, h('span', null, label)));
    }
    const fin = h('button', { class: 'btn primary sp-finish', onclick: () => this.finish() }, 'Finish Sketch');
    body.append(fin);
    const head = h('div', { class: 'fpanel-head' }, h('span', { class: 'fp-title' }, 'SKETCH PALETTE'),
      h('span', { class: 'fp-btn', onclick: () => this.palette.classList.toggle('collapsed') }, iconEl('chevron-down')));
    this.palette = h('div', { id: 'sketch-palette', class: 'fpanel' }, head, body);
    this.app.ui.canvasWrap.append(this.palette);
    frameWindow(this.palette, head, { key: 'sketch-palette', minW: 200, minH: 100 });
  }

  applySlice(on) {
    const fr = this.frame;
    if (on) {
      const n = new THREE.Vector3(...fr.n);
      const plane = new THREE.Plane(n.clone().negate(), new THREE.Vector3(...fr.o).dot(n) + 1e-4);
      this.vp.renderer.clippingPlanes = [plane];
    } else this.vp.renderer.clippingPlanes = [];
    this.vp.requestRender();
  }
}

// ========================================================================== helpers
function pointInRegionFast(region, p) {
  const inLoop = (loop) => {
    // ray cast using polyline approximation of arcs
    let inside = false;
    const pts = [];
    for (const s of loop) {
      if (s.type === 'line') pts.push(s.a);
      else {
        let sw = s.a1 - s.a0;
        if (s.ccw !== false) { while (sw <= 0) sw += Math.PI * 2; } else { while (sw >= 0) sw -= Math.PI * 2; }
        const n = Math.max(4, Math.ceil(Math.abs(sw) / 0.2));
        for (let i = 0; i < n; i++) { const a = s.a0 + (sw * i) / n; pts.push([s.c[0] + s.r * Math.cos(a), s.c[1] + s.r * Math.sin(a)]); }
      }
    }
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if (((yi > p[1]) !== (yj > p[1])) && (p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  };
  if (!inLoop(region.outer)) return false;
  for (const hl of region.holes || []) if (inLoop(hl)) return false;
  return true;
}

/** Curves connected end-to-end with the given curve (shared points). */
export function connectedChain(sk, startId) {
  const out = new Set([startId]);
  const queue = [startId];
  while (queue.length) {
    const id = queue.pop();
    const e = sk.ents[id];
    const ends = curveEnds(e);
    for (const [oid, o] of Object.entries(sk.ents)) {
      if (out.has(oid) || !isCurve(o) || o.cons !== e.cons) continue;
      const oe = curveEnds(o);
      if (oe.some((p) => ends.includes(p))) { out.add(oid); queue.push(oid); }
    }
  }
  return [...out];
}

function glyphFor(t) {
  return {
    horizontal: 'c-horizontal', vertical: 'c-vertical', parallel: 'c-parallel', perpendicular: 'c-perpendicular',
    tangent: 'c-tangent', equal: 'c-equal', coincident: 'c-coincident', midpoint: 'c-midpoint', concentric: 'c-concentric',
    collinear: 'c-collinear', symmetric: 'c-symmetric', fix: 'c-fix',
  }[t];
}

/** Anchor points (with outward normal) for constraint glyphs. */
function consAnchor(sk, c) {
  const at = (id) => {
    const e = sk.ents[id];
    if (!e) return null;
    if (e.t === 'point') return { p: [e.x, e.y], n: [0.7, 0.7] };
    if (e.t === 'line') {
      const a = pt(sk, e.p1), b = pt(sk, e.p2);
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const d = [b[0] - a[0], b[1] - a[1]];
      const L = Math.hypot(d[0], d[1]) || 1;
      let n = [-d[1] / L, d[0] / L];
      if (n[1] < -0.01 || (Math.abs(n[1]) < 0.01 && n[0] < 0)) n = [-n[0], -n[1]];
      return { p: m, n };
    }
    if (e.t === 'circle') { const cc = pt(sk, e.c); return { p: [cc[0] + e.r * 0.707, cc[1] + e.r * 0.707], n: [0.7, 0.7] }; }
    if (e.t === 'arc') {
      const cc = pt(sk, e.c); const r = arcRadius(sk, e); const [a0, a1] = arcAngles(sk, e); const am = (a0 + a1) / 2;
      return { p: [cc[0] + r * Math.cos(am), cc[1] + r * Math.sin(am)], n: [Math.cos(am), Math.sin(am)] };
    }
    if (e.t === 'spline') { const p = sk.ents[e.pts[Math.floor(e.pts.length / 2)]]; return { p: [p.x, p.y], n: [0.7, 0.7] }; }
    if (isCurve(e)) { const pl = curvePolyline(sk, id, 24); const p = pl[Math.floor(pl.length / 2)]; return p ? { p, n: [0.7, 0.7] } : null; }
    return null;
  };
  const list = [];
  for (const k of ['a', 'b']) { const a = c[k] && at(c[k]); if (a) list.push(a); }
  return list.length ? list : null;
}

/** Geometry of a dimension: {segs (local xyz pairs), text: [u,v]} */
export function dimGeometry(sk, d, w) {
  const P = (id) => pt(sk, id);
  const arrow = (tip, dir, size) => {
    const n = [-dir[1], dir[0]];
    const b = [tip[0] - dir[0] * size, tip[1] - dir[1] * size];
    return [tip[0], tip[1], 0, b[0] + n[0] * size * 0.35, b[1] + n[1] * size * 0.35, 0, tip[0], tip[1], 0, b[0] - n[0] * size * 0.35, b[1] - n[1] * size * 0.35, 0];
  };
  const A = w * 9;
  const seg = (a, b) => [a[0], a[1], 0, b[0], b[1], 0];
  try {
    if (d.t === 'distance' || d.t === 'hdistance' || d.t === 'vdistance') {
      let p1, p2;
      const l = sk.ents[d.a];
      if (l?.t === 'line' && !d.b) { p1 = P(l.p1); p2 = P(l.p2); } else { p1 = P(d.a); p2 = P(d.b); }
      let dir;
      if (d.t === 'hdistance') dir = [1, 0];
      else if (d.t === 'vdistance') dir = [0, 1];
      else { const v = [p2[0] - p1[0], p2[1] - p1[1]]; const L = Math.hypot(v[0], v[1]) || 1; dir = [v[0] / L, v[1] / L]; }
      const n = [-dir[1], dir[0]];
      const pos = d.pos || [(p1[0] + p2[0]) / 2 + n[0] * w * 30, (p1[1] + p2[1]) / 2 + n[1] * w * 30];
      const off = (pos[0] - p1[0]) * n[0] + (pos[1] - p1[1]) * n[1];
      const off2 = (pos[0] - p2[0]) * n[0] + (pos[1] - p2[1]) * n[1];
      const q1 = [p1[0] + n[0] * off, p1[1] + n[1] * off];
      const q2 = [p2[0] + n[0] * off2, p2[1] + n[1] * off2];
      const t1 = q1[0] * dir[0] + q1[1] * dir[1], t2 = q2[0] * dir[0] + q2[1] * dir[1];
      const sgn = t2 >= t1 ? 1 : -1;
      const ext = (p, q) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1e-12) return []; const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L]; return seg([p[0] + u[0] * w * 3, p[1] + u[1] * w * 3], [q[0] + u[0] * w * 6, q[1] + u[1] * w * 6]); };
      const segs = [...ext(p1, q1), ...ext(p2, q2), ...seg(q1, q2), ...arrow(q1, [-dir[0] * sgn, -dir[1] * sgn], A), ...arrow(q2, [dir[0] * sgn, dir[1] * sgn], A)];
      // text along the dimension line near pos
      const tpos = [(q1[0] + q2[0]) / 2, (q1[1] + q2[1]) / 2];
      const along = (pos[0] - tpos[0]) * dir[0] + (pos[1] - tpos[1]) * dir[1];
      const text = [tpos[0] + dir[0] * along, tpos[1] + dir[1] * along];
      return { segs, text };
    }
    if (d.t === 'pldistance' || d.t === 'lldistance') {
      const p = d.t === 'pldistance' ? P(d.a) : P(sk.ents[d.b].p1);
      const l = d.t === 'pldistance' ? sk.ents[d.b] : sk.ents[d.a];
      const a = P(l.p1), b = P(l.p2);
      const v = [b[0] - a[0], b[1] - a[1]]; const L = Math.hypot(v[0], v[1]) || 1; const u = [v[0] / L, v[1] / L];
      const t = (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1];
      const foot = [a[0] + u[0] * t, a[1] + u[1] * t];
      const pos = d.pos || [(p[0] + foot[0]) / 2 + u[0] * w * 30, (p[1] + foot[1]) / 2 + u[1] * w * 30];
      const s = (pos[0] - foot[0]) * u[0] + (pos[1] - foot[1]) * u[1];
      const q1 = [foot[0] + u[0] * s, foot[1] + u[1] * s], q2 = [p[0] + u[0] * s, p[1] + u[1] * s];
      const dv = [q2[0] - q1[0], q2[1] - q1[1]]; const DL = Math.hypot(dv[0], dv[1]) || 1; const du = [dv[0] / DL, dv[1] / DL];
      const segs = [...seg(foot, q1), ...seg(p, q2), ...seg(q1, q2), ...arrow(q1, [-du[0], -du[1]], A), ...arrow(q2, du, A)];
      return { segs, text: [(q1[0] + q2[0]) / 2 + (pos[0] - (q1[0] + q2[0]) / 2) * 0, (q1[1] + q2[1]) / 2] };
    }
    if (d.t === 'majorRadius' || d.t === 'minorRadius') {
      // (0.113.0) an ellipse's half axis: from its center to that axis end, the value past the end
      const e = sk.ents[d.a];
      const c = P(e.c), q = P(d.t === 'majorRadius' ? e.m : e.n);
      const v = [q[0] - c[0], q[1] - c[1]]; const L = Math.hypot(v[0], v[1]) || 1; const u = [v[0] / L, v[1] / L];
      const pos = d.pos || [q[0] + u[0] * w * 30, q[1] + u[1] * w * 30];
      return { segs: [...seg(c, q), ...seg(q, pos), ...arrow(q, u, A)], text: pos };
    }
    if (d.t === 'radius' || d.t === 'diameter') {
      const e = sk.ents[d.a];
      const c = P(e.c);
      const r = e.t === 'circle' ? e.r : arcRadius(sk, e);
      let pos = d.pos;
      if (!pos) {
        let ang = Math.PI / 4;
        if (e.t === 'arc') { const [a0, a1] = arcAngles(sk, e); ang = (a0 + a1) / 2; }
        pos = [c[0] + Math.cos(ang) * (r + w * 30), c[1] + Math.sin(ang) * (r + w * 30)];
      }
      const v = [pos[0] - c[0], pos[1] - c[1]]; const L = Math.hypot(v[0], v[1]) || 1; const u = [v[0] / L, v[1] / L];
      const onC = [c[0] + u[0] * r, c[1] + u[1] * r];
      const segs = d.t === 'radius'
        ? [...seg(c, pos), ...arrow(onC, u, A)]
        : [...seg([c[0] - u[0] * r, c[1] - u[1] * r], pos), ...arrow(onC, u, A), ...arrow([c[0] - u[0] * r, c[1] - u[1] * r], [-u[0], -u[1]], A)];
      return { segs, text: pos };
    }
    if (d.t === 'angle') {
      const l1 = sk.ents[d.a], l2 = sk.ents[d.b];
      const a1 = P(l1.p1), b1 = P(l1.p2), a2 = P(l2.p1), b2 = P(l2.p2);
      const ip = lineIntersect(a1, b1, a2, b2) || a1;
      const u1 = dirOf(sk, l1, d.flip1), u2 = dirOf(sk, l2, d.flip2);
      const pos = d.pos || [ip[0] + (u1[0] + u2[0]) * w * 30, ip[1] + (u1[1] + u2[1]) * w * 30];
      const R = Math.max(Math.hypot(pos[0] - ip[0], pos[1] - ip[1]), w * 10);
      let t1 = Math.atan2(u1[1], u1[0]), t2 = Math.atan2(u2[1], u2[0]);
      let sw = t2 - t1;
      while (sw <= -Math.PI) sw += Math.PI * 2;
      while (sw > Math.PI) sw -= Math.PI * 2;
      const segs = [];
      const n = 24;
      for (let i = 0; i < n; i++) {
        const aa = t1 + (sw * i) / n, bb = t1 + (sw * (i + 1)) / n;
        segs.push(ip[0] + R * Math.cos(aa), ip[1] + R * Math.sin(aa), 0, ip[0] + R * Math.cos(bb), ip[1] + R * Math.sin(bb), 0);
      }
      const tm = t1 + sw / 2;
      return { segs, text: [ip[0] + (R + w * 12) * Math.cos(tm), ip[1] + (R + w * 12) * Math.sin(tm)] };
    }
  } catch { return null; }
  return null;
}

function lineIntersect(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}
