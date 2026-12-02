// Interactive sketch tools: line (with tangent-arc drag), rectangles, circles, arcs,
// polygon, slot, point, spline, smart dimension, constraint pickers, trim/extend/break, fillet, offset,
// mirror, patterns and project (Move/Copy: ./movecopy.js, the Move/Copy handle).
import { toast } from '../ui/dom.js';
import {
  ORIGIN_ID, addPoint, addLine, addCircle, addArc, addCons, addSpline, pt, isCurve, entPoints, arcRadius, arcAngles,
  closestOnCurve, endTangent, curvesUsingPoint, measureDim, nid, ellipseGeom,
} from './model.js';
import { applyConstraint, trimAt, extendAt, breakAt, filletLines, offsetChain, mirrorEntities, circularPattern, rectPattern } from './ops.js';
import { createProjected, newProjectionId } from './project.js';
import { lineCue } from '../core/linecue.js';
import { snapCueKind, sideOf, typedLinePoint } from './cueview.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// =========================================================================== base
class Tool {
  constructor(ed, id, hint) { this.ed = ed; this.app = ed.app; this.sk = ed.sk; this.id = id; this.hint = hint; this.cur = null; }
  get w() { return this.ed.wpp(); }
  snap(info, opts = {}) { return this.ed.snap(info.x, info.y, opts); }
  pointerMove(info) {
    this.cur = this.snap(info, this.snapOpts?.() || {});
    if (!this.cur) return;
    this.ed.guides = guideLines(this, this.cur);
    this.cue = null;
    this.move?.(info);
    this.ed.render();
    this.ed.showCoords(info);
  }
  click(info) {
    const s = this.snap(info, this.snapOpts?.() || {});
    if (!s) return true;
    this.cur = s;
    this.place?.(s, info);
    this.cue = null;
    this.ed.render();
    return true;
  }
  /**
   * The drawing cue (0.108.0, src/core/linecue.js) for the straight leg a -> s.uv: red / green for level / plumb (the snap's own
   * easing, or a point it landed on being so), the symbol for perpendicular / parallel to the line before (`prev`), and with
   * `dims` the length dimension and angle arc the value boxes sit on. The editor draws `tool.cue`.
   */
  cueFor(a, s, { dims = false, prev = null } = {}) {
    return lineCue(a, s.uv, { kind: snapCueKind(a, s), unitsPerPx: this.w, view: this.ed.viewBoxUV(), prev, dims });
  }
  key(e) {
    if (/^[0-9.\-]$/.test(e.key) && this.ed.hudInputs?.length) { return this.ed.focusHudWith(e.key); }
    return false;
  }
  cancel() { this.cue = null; this.ed.hideHud(); this.ed.guides = null; }
  /** Point id for a snap result: reuse existing points, constrain to curves. */
  pointFor(s, { allowNew = true } = {}) {
    if (s.point) return { id: s.point, existing: true };
    if (!allowNew) return null;
    const id = addPoint(this.sk, s.uv[0], s.uv[1]);
    if (s.kind === 'midpoint' && s.curve) addCons(this.sk, { t: 'midpoint', a: id, b: s.curve });
    else if (s.kind === 'oncurve' && s.curve) addCons(this.sk, { t: 'coincident', a: id, b: s.curve });
    return { id, existing: false };
  }
  /** Add a driving dimension with a new parameter. */
  dim(d, value, expr) {
    const kind = d.t === 'angle' ? 'angle' : 'length';
    const p = this.app.doc.newParam(expr ?? exprFor(this.app, value, kind), kind, this.ed.feature.id);
    this.sk.dims.push({ id: nid(this.sk, 'd'), ...d, param: p });
    return p;
  }
  done() { this.ed.setTool(null); }
}

const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;

/** Clean expression text for a measured value: fraction if exact, else decimal inches/degrees. */
export function exprFor(app, value, kind) {
  if (kind === 'angle') return `${round(value, 4)} deg`;
  const f = app.fmtLen(value, { format: 'fractional', denom: 64 });
  try { if (Math.abs(app.doc.evalExpr(f, 'length') - value) < 1e-7) return f; } catch { /* fall through */ }
  return `${round(value, 4)} in`;
}

function guideLines(tool, s) {
  // (the old grey guide over the line itself is gone: the drawing cue, tool.cue, replaces it)
  return [...(s.guides || [])];
}

function hvCons(sk, lineId, s) {
  if (s.hv === 'h') addCons(sk, { t: 'horizontal', a: lineId });
  else if (s.hv === 'v') addCons(sk, { t: 'vertical', a: lineId });
}

// =========================================================================== line (with tangent arc by drag)
export class LineTool extends Tool {
  constructor(ed) { super(ed, 'sk.line', 'Click to place points. Drag from the last point for a tangent arc. Esc to end.'); this.chain = []; this.anchor = null; this.prevLine = null; this.arcMode = false; }
  snapOpts() {
    let dir = null;
    if (this.prevLine && this.anchorId) { const t = endTangent(this.sk, this.prevLine, this.anchorId); dir = [-t[0], -t[1]]; }
    return { from: this.anchor, fromCurveDir: dir };
  }
  pointerDown(info) {
    // press on the chain's last point and drag => tangent arc
    if (this.anchor && this.prevLine) {
      const s = this.ed.scr(this.anchor);
      if (Math.hypot(s.x - info.x, s.y - info.y) < 8) { this.arcDrag = { x0: info.x, y0: info.y }; return true; }
    }
    return false;
  }
  pointerUp(info) {
    if (this.arcDrag) {
      const moved = Math.hypot(info.x - this.arcDrag.x0, info.y - this.arcDrag.y0) > 6;
      this.arcDrag = null;
      if (moved && this.cur) { this.placeTangentArc(this.cur); this.ed.render(); return true; }
      return true;
    }
    return false;
  }
  move(info) {
    if (this.anchor && this.cur) {
      this.lastInfo = info;
      if (this.arcDrag) {
        const d = [this.cur.uv[0] - this.anchor[0], this.cur.uv[1] - this.anchor[1]];
        const ang = Math.abs(Math.atan2(d[1], d[0]) / DEG);
        this.ed.showHud([{ label: 'Length', value: this.app.fmtLen(Math.hypot(d[0], d[1])) }, { label: 'Angle', value: `${round(ang, 1)} deg`, kind: 'angle' }], info.x, info.y);
        return;
      }
      this.raw = this.cur;                          // the pointer after its snap, before any typed value
      this.side = sideOf(this.anchor, this.cur.uv); // the side of the sketch's U axis the pointer is on: a typed angle goes there
      this.applyHud();
      this.showBoxes();
    }
  }
  /** The cue, and the Length and Angle boxes on its dimension and arc (by the pointer when the line is too short for them). */
  showBoxes() {
    const a = this.anchor, s = this.cur, info = this.lastInfo;
    if (!a || !s || !info) return;
    const d = [s.uv[0] - a[0], s.uv[1] - a[1]];
    const ang = Math.abs(Math.atan2(d[1], d[0]) / DEG); // 0 to 180, from the sketch's U axis, on the pointer's side
    this.cue = this.cueFor(a, s, { dims: true, prev: this.snapOpts().fromCurveDir });
    const sp = this.ed.cueSpots(this.cue);
    this.ed.showHud([{ label: 'Length', value: this.app.fmtLen(Math.hypot(d[0], d[1])) }, { label: 'Angle', value: `${round(ang, 1)} deg`, kind: 'angle' }], info.x, info.y, sp.length && sp.angle ? [sp.length, sp.angle] : null);
  }
  /** Apply typed HUD values (length / angle) to the pointer's position: a typed angle goes on the pointer's side. */
  applyHud() {
    if (!this.anchor || !this.raw) return;
    const v = this.ed.hudValues();
    this.typed = v;
    const t = typedLinePoint(this.anchor, this.raw.uv, {
      length: v[0]?.typed ? v[0].value : null, angle: v[1]?.typed ? v[1].value : null, side: this.side ?? 1,
    });
    this.cur = t ? { ...this.raw, uv: t.uv, point: null, curve: null, kind: 'free', hv: t.hv, perp: false, par: false } : this.raw;
  }
  hudChanged() { this.applyHud(); this.showBoxes(); this.ed.render(); }
  hudEnter() { this.applyHud(); if (this.cur) { this.place(this.cur); this.ed.render(); this.ed.vp.dom.focus(); } }
  previewSegs() {
    if (!this.anchor || !this.cur) return null;
    if (this.arcDrag) {
      const arc = this.tangentArcGeom(this.cur.uv);
      if (arc) return arcSegs(arc.c, arc.r, arc.a0, arc.a1);
    }
    return [this.anchor[0], this.anchor[1], 0, this.cur.uv[0], this.cur.uv[1], 0];
  }
  place(s) {
    const sk = this.sk;
    this.cue = null;
    if (!this.anchor) {
      // the first click only starts the chain: its point is created with the first segment, so a click
      // then Escape (or a tool change) leaves nothing behind
      this.anchor = s.uv; this.startSnap = s; this.anchorId = null; this.firstId = null;
      return;
    }
    if (Math.hypot(s.uv[0] - this.anchor[0], s.uv[1] - this.anchor[1]) < this.w * 2) return;
    if (!this.anchorId) {
      this.ed.begin('Line');
      const a = this.pointFor(this.startSnap);
      this.anchorId = a.id; this.firstId = a.id; this.startSnap = null;
    }
    const p = this.pointFor(s);
    const l = addLine(sk, this.anchorId, p.id);
    hvCons(sk, l, s);
    if (s.perp && this.prevLine) addCons(sk, { t: 'perpendicular', a: this.prevLine, b: l });
    if (s.par && this.prevLine) addCons(sk, { t: 'parallel', a: this.prevLine, b: l });
    if (this.typed?.[0]?.typed && !this.typed[0].bad) this.dim({ t: 'distance', a: l }, this.typed[0].value, this.typed[0].expr);
    this.ed.hideHud();
    this.typed = null;
    this.ed.solve();
    // closing the loop or landing on an existing point ends the chain
    if (p.existing && (p.id === this.firstId || curvesUsingPoint(sk, p.id).length > 1)) { this.reset(); return; }
    this.prevLine = l; this.anchorId = p.id; this.anchor = pt(sk, p.id);
  }
  tangentArcGeom(endUv) {
    if (!this.prevLine) return null;
    const t = endTangent(this.sk, this.prevLine, this.anchorId);
    const dirOut = [-t[0], -t[1]]; // continue along the previous segment direction
    const P = this.anchor, E = endUv;
    const n = [-dirOut[1], dirOut[0]];
    const ch = [E[0] - P[0], E[1] - P[1]];
    const den = 2 * (ch[0] * n[0] + ch[1] * n[1]);
    if (Math.abs(den) < 1e-12) return null;
    const rr = (ch[0] * ch[0] + ch[1] * ch[1]) / den;
    const C = [P[0] + n[0] * rr, P[1] + n[1] * rr];
    const r = Math.abs(rr);
    let a0 = Math.atan2(P[1] - C[1], P[0] - C[0]), a1 = Math.atan2(E[1] - C[1], E[0] - C[0]);
    const ccw = rr > 0;
    if (!ccw) [a0, a1] = [a1, a0];
    while (a1 <= a0) a1 += TAU;
    return { c: C, r, a0, a1, ccw };
  }
  placeTangentArc(s) {
    const g = this.tangentArcGeom(s.uv);
    if (!g) return;
    const sk = this.sk;
    const end = this.pointFor(s);
    const cp = addPoint(sk, g.c[0], g.c[1]);
    const arc = g.ccw ? addArc(sk, cp, this.anchorId, end.id) : addArc(sk, cp, end.id, this.anchorId);
    addCons(sk, { t: 'tangent', a: this.prevLine, b: arc });
    this.ed.solve();
    this.prevLine = null; this.anchorId = end.id; this.anchor = pt(sk, end.id);
    this.prevArc = arc;
  }
  dblclick() { this.reset(); return true; }
  enter() { this.reset(); }
  reset() { this.cue = null; this.raw = null; this.anchor = null; this.anchorId = null; this.startSnap = null; this.prevLine = null; this.ed.hideHud(); this.ed.guides = null; this.ed.render(); }
  cancel() { super.cancel(); }
}

function arcSegs(c, r, a0, a1, n = 48) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, b = a0 + ((a1 - a0) * (i + 1)) / n;
    out.push(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), 0, c[0] + r * Math.cos(b), c[1] + r * Math.sin(b), 0);
  }
  return out;
}
function rectSegs(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; out.push(a[0], a[1], 0, b[0], b[1], 0); }
  return out;
}

// =========================================================================== rectangles
export class RectTool extends Tool {
  constructor(ed, mode = '2pt') {
    super(ed, mode === 'center' ? 'sk.rectCenter' : mode === '3pt' ? 'sk.rect3' : 'sk.rect', mode === 'center' ? 'Click the center, then a corner.' : mode === '3pt' ? 'Click two points for the first edge, then the width.' : 'Click two opposite corners.');
    this.mode = mode; this.pts = [];
  }
  snapOpts() { return { from: this.pts[this.pts.length - 1]?.uv }; }
  corners(uv) {
    const p0 = this.pts[0].uv;
    if (this.mode === '2pt') return [p0, [uv[0], p0[1]], uv, [p0[0], uv[1]]];
    if (this.mode === 'center') { const dx = uv[0] - p0[0], dy = uv[1] - p0[1]; return [[p0[0] - dx, p0[1] - dy], [p0[0] + dx, p0[1] - dy], [p0[0] + dx, p0[1] + dy], [p0[0] - dx, p0[1] + dy]]; }
    if (this.pts.length === 1) return null;
    const a = this.pts[0].uv, b = this.pts[1].uv;
    const u = [b[0] - a[0], b[1] - a[1]]; const L = Math.hypot(u[0], u[1]) || 1;
    const n = [-u[1] / L, u[0] / L];
    const h = (uv[0] - a[0]) * n[0] + (uv[1] - a[1]) * n[1];
    return [a, b, [b[0] + n[0] * h, b[1] + n[1] * h], [a[0] + n[0] * h, a[1] + n[1] * h]];
  }
  move(info) {
    if (!this.pts.length || !this.cur) return;
    // the first edge of a 3-Point Rectangle is a plain line: the cue (the 2-Point and Center Rectangle are level / plumb all round)
    if (this.mode === '3pt' && this.pts.length === 1) this.cue = this.cueFor(this.pts[0].uv, this.cur);
    const c = this.applyHud(this.cur.uv);
    if (this.mode !== '3pt' || this.pts.length === 2) {
      const cs = this.corners(c);
      if (cs) {
        const W = Math.hypot(cs[1][0] - cs[0][0], cs[1][1] - cs[0][1]), H = Math.hypot(cs[2][0] - cs[1][0], cs[2][1] - cs[1][1]);
        this.ed.showHud([{ label: 'Width', value: this.app.fmtLen(W) }, { label: 'Height', value: this.app.fmtLen(H) }], info.x, info.y);
      }
    }
  }
  applyHud(uv) {
    if (!this.pts.length || this.mode === '3pt') return uv;
    const v = this.ed.hudValues();
    const p0 = this.pts[0].uv;
    const k = this.mode === 'center' ? 0.5 : 1;
    let x = uv[0], y = uv[1];
    const sx = Math.sign(uv[0] - p0[0]) || 1, sy = Math.sign(uv[1] - p0[1]) || 1;
    if (v[0]?.typed && v[0].value > 0) x = p0[0] + sx * v[0].value * k;
    if (v[1]?.typed && v[1].value > 0) y = p0[1] + sy * v[1].value * k;
    this.typed = v;
    this.curUv = [x, y];
    return [x, y];
  }
  hudChanged() { if (this.cur) { this.applyHud(this.cur.uv); this.ed.render(); } }
  hudEnter() { if (this.cur) this.place({ ...this.cur, uv: this.applyHud(this.cur.uv), point: null, kind: 'free' }); this.ed.render(); this.ed.vp.dom.focus(); }
  previewSegs() {
    if (!this.pts.length || !this.cur) return null;
    const uv = this.curUv || this.cur.uv;
    if (this.mode === '3pt' && this.pts.length === 1) return [...this.pts[0].uv, 0, ...uv, 0];
    const cs = this.corners(uv);
    return cs ? rectSegs(cs) : null;
  }
  place(s) {
    this.curUv = null;
    if (!this.pts.length) { this.ed.begin('Rectangle'); }
    const uv = this.pts.length ? this.applyHud(s.uv) : s.uv;
    this.pts.push({ ...s, uv });
    const need = this.mode === '3pt' ? 3 : 2;
    if (this.pts.length < need) return;
    const sk = this.sk;
    const cs = this.corners(uv);
    const first = this.pts[0];
    const ids = cs.map((c, i) => {
      if (i === 0 && this.mode !== 'center' && first.point) return first.point;
      if (this.mode === '2pt' && i === 2 && s.point) return s.point;
      return addPoint(sk, c[0], c[1]);
    });
    if (this.mode !== 'center' && !first.point && first.curve) addCons(sk, { t: first.kind === 'midpoint' ? 'midpoint' : 'coincident', a: ids[0], b: first.curve });
    const L = [0, 1, 2, 3].map((i) => addLine(sk, ids[i], ids[(i + 1) % 4]));
    if (this.mode === '3pt') {
      addCons(sk, { t: 'perpendicular', a: L[0], b: L[1] });
      addCons(sk, { t: 'parallel', a: L[0], b: L[2] });
      addCons(sk, { t: 'parallel', a: L[1], b: L[3] });
    } else {
      addCons(sk, { t: 'horizontal', a: L[0] }); addCons(sk, { t: 'horizontal', a: L[2] });
      addCons(sk, { t: 'vertical', a: L[1] }); addCons(sk, { t: 'vertical', a: L[3] });
    }
    if (this.mode === 'center') {
      const c = first.point || addPoint(sk, first.uv[0], first.uv[1]);
      const d1 = addLine(sk, ids[0], ids[2], true), d2 = addLine(sk, ids[1], ids[3], true);
      addCons(sk, { t: 'midpoint', a: c, b: d1 }); addCons(sk, { t: 'midpoint', a: c, b: d2 });
    }
    const v = this.typed || [];
    if (v[0]?.typed && !v[0].bad) this.dim({ t: 'distance', a: L[0], pos: offsetPos(cs[0], cs[1], -1, this.w) }, v[0].value, v[0].expr);
    if (v[1]?.typed && !v[1].bad) this.dim({ t: 'distance', a: L[1], pos: offsetPos(cs[1], cs[2], -1, this.w) }, v[1].value, v[1].expr);
    this.typed = null;
    this.pts = [];
    this.ed.hideHud();
    this.ed.solve();
  }
}
function offsetPos(a, b, side, w) {
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const d = [b[0] - a[0], b[1] - a[1]]; const L = Math.hypot(d[0], d[1]) || 1;
  const n = [-d[1] / L * side, d[0] / L * side];
  return [m[0] + n[0] * w * 28, m[1] + n[1] * w * 28];
}

// =========================================================================== circles
export class CircleTool extends Tool {
  constructor(ed, mode = 'center') {
    super(ed, mode === '2pt' ? 'sk.circle2' : mode === '3pt' ? 'sk.circle3' : 'sk.circle', mode === 'center' ? 'Click the center, then set the diameter.' : mode === '2pt' ? 'Click two points on the diameter.' : 'Click three points on the circle.');
    this.mode = mode; this.pts = [];
  }
  geom(uv) {
    const P = this.pts.map((p) => p.uv);
    if (this.mode === 'center' && P.length === 1) return { c: P[0], r: Math.hypot(uv[0] - P[0][0], uv[1] - P[0][1]) };
    if (this.mode === '2pt' && P.length === 1) return { c: [(P[0][0] + uv[0]) / 2, (P[0][1] + uv[1]) / 2], r: Math.hypot(uv[0] - P[0][0], uv[1] - P[0][1]) / 2 };
    if (this.mode === '3pt' && P.length === 2) return circle3(P[0], P[1], uv);
    return null;
  }
  move(info) {
    if (!this.cur) return;
    const g = this.geom(this.cur.uv);
    if (g && this.mode === 'center') {
      this.ed.showHud([{ label: 'Diameter', value: this.app.fmtLen(g.r * 2) }], info.x, info.y);
    }
  }
  hudValue() { const v = this.ed.hudValues(); return v[0]?.typed && v[0].value > 0 ? v[0] : null; }
  hudChanged() { this.ed.render(); }
  hudEnter() { if (this.cur) this.place(this.cur, true); this.ed.render(); this.ed.vp.dom.focus(); }
  previewSegs() {
    if (!this.cur) return null;
    let g = this.geom(this.cur.uv);
    const hv = this.hudValue();
    if (g && hv && this.mode === 'center') g = { ...g, r: hv.value / 2 };
    return g ? arcSegs(g.c, g.r, 0, TAU, 72) : null;
  }
  place(s, fromHud = false) {
    if (!this.pts.length) this.ed.begin('Circle');
    const need = this.mode === '3pt' ? 3 : 2;
    if (this.pts.length < need - 1) { this.pts.push(s); return; }
    let g = this.geom(s.uv);
    if (!g || !(g.r > 1e-9)) return;
    const hv = this.hudValue();
    if (hv && this.mode === 'center') g = { ...g, r: hv.value / 2 };
    const sk = this.sk;
    const cp = this.mode === 'center' ? this.pointFor(this.pts[0]).id : addPoint(sk, g.c[0], g.c[1]);
    const c = addCircle(sk, cp, g.r);
    if (this.mode !== 'center') {
      for (const p of [...this.pts, s]) {
        if (p.point) addCons(sk, { t: 'coincident', a: p.point, b: c });
      }
    }
    if (hv) this.dim({ t: 'diameter', a: c }, hv.value, hv.expr);
    this.pts = [];
    this.ed.hideHud();
    this.ed.solve();
  }
}
function circle3(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) return null;
  const ux = ((a[0] ** 2 + a[1] ** 2) * (b[1] - c[1]) + (b[0] ** 2 + b[1] ** 2) * (c[1] - a[1]) + (c[0] ** 2 + c[1] ** 2) * (a[1] - b[1])) / d;
  const uy = ((a[0] ** 2 + a[1] ** 2) * (c[0] - b[0]) + (b[0] ** 2 + b[1] ** 2) * (a[0] - c[0]) + (c[0] ** 2 + c[1] ** 2) * (b[0] - a[0])) / d;
  return { c: [ux, uy], r: Math.hypot(a[0] - ux, a[1] - uy) };
}

// =========================================================================== arcs
export class ArcTool extends Tool {
  constructor(ed, mode = '3pt') {
    super(ed, mode === 'center' ? 'sk.arcCenter' : mode === 'tangent' ? 'sk.arcTangent' : 'sk.arc3', mode === 'center' ? 'Click the center, the start point, then the end.' : mode === 'tangent' ? 'Click the end of a line or arc, then the arc end.' : 'Click the start, the end, then a point on the arc.');
    this.mode = mode; this.pts = [];
  }
  geom(uv) {
    const P = this.pts.map((p) => p.uv);
    if (this.mode === '3pt' && P.length === 2) {
      const g = circle3(P[0], P[1], uv);
      if (!g) return null;
      // orientation: from start to end passing through the 3rd point
      const ang = (p) => Math.atan2(p[1] - g.c[1], p[0] - g.c[0]);
      const a0 = ang(P[0]), a1 = ang(P[1]), am = ang(uv);
      const ccwThrough = ((am - a0 + TAU) % TAU) < ((a1 - a0 + TAU) % TAU);
      return ccwThrough ? { ...g, s: P[0], e: P[1], ccw: true } : { ...g, s: P[1], e: P[0], ccw: false };
    }
    if (this.mode === 'center' && P.length === 2) {
      const c = P[0], s = P[1], r = Math.hypot(s[0] - c[0], s[1] - c[1]);
      const ae = Math.atan2(uv[1] - c[1], uv[0] - c[0]);
      const e = [c[0] + r * Math.cos(ae), c[1] + r * Math.sin(ae)];
      const sweep = this.sweepSign ?? 1;
      return sweep > 0 ? { c, r, s, e, ccw: true } : { c, r, s: e, e: s, ccw: false };
    }
    if (this.mode === 'tangent' && P.length === 1 && this.tanCurve) {
      const t = endTangent(this.sk, this.tanCurve, this.pts[0].point);
      const dirOut = [-t[0], -t[1]];
      const Pp = P[0], E = uv, n = [-dirOut[1], dirOut[0]];
      const ch = [E[0] - Pp[0], E[1] - Pp[1]];
      const den = 2 * (ch[0] * n[0] + ch[1] * n[1]);
      if (Math.abs(den) < 1e-12) return null;
      const rr = (ch[0] ** 2 + ch[1] ** 2) / den;
      const C = [Pp[0] + n[0] * rr, Pp[1] + n[1] * rr];
      return rr > 0 ? { c: C, r: Math.abs(rr), s: Pp, e: E, ccw: true } : { c: C, r: Math.abs(rr), s: E, e: Pp, ccw: false };
    }
    return null;
  }
  snapOpts() { return this.pts.length === 1 && this.mode !== 'tangent' ? { from: this.pts[0].uv } : {}; }
  move() {
    // the straight first leg (3-Point: start to end, Center Point: center to start) takes the cue
    if (this.pts.length === 1 && this.mode !== 'tangent' && this.cur) this.cue = this.cueFor(this.pts[0].uv, this.cur);
    if (this.mode === 'center' && this.pts.length === 2 && this.cur) {
      const c = this.pts[0].uv, s = this.pts[1].uv;
      const cr = (s[0] - c[0]) * (this.cur.uv[1] - c[1]) - (s[1] - c[1]) * (this.cur.uv[0] - c[0]);
      if (this.sweepSign === undefined && Math.abs(cr) > 1e-9) this.sweepSign = Math.sign(cr);
    }
  }
  previewSegs() {
    if (!this.cur) return null;
    if (this.pts.length === 1 && this.mode !== 'tangent') return [...this.pts[0].uv, 0, ...this.cur.uv, 0];
    const g = this.geom(this.cur.uv);
    if (!g) return null;
    let a0 = Math.atan2(g.s[1] - g.c[1], g.s[0] - g.c[0]), a1 = Math.atan2(g.e[1] - g.c[1], g.e[0] - g.c[0]);
    while (a1 <= a0) a1 += TAU;
    return arcSegs(g.c, g.r, a0, a1);
  }
  place(s) {
    const sk = this.sk;
    if (!this.pts.length) {
      if (this.mode === 'tangent') {
        if (!s.point) { toast('Start the tangent arc on the end of a line or arc', 'warn'); return; }
        const cvs = curvesUsingPoint(sk, s.point).filter((id) => ['line', 'arc'].includes(sk.ents[id].t));
        if (!cvs.length) { toast('Start the tangent arc on the end of a line or arc', 'warn'); return; }
        this.tanCurve = cvs[0];
      }
      this.ed.begin('Arc');
      this.pts.push(s);
      return;
    }
    const need = this.mode === 'tangent' ? 2 : 3;
    if (this.pts.length < need - 1) { this.pts.push(s); return; }
    const g = this.geom(s.uv);
    if (!g || !(g.r > 1e-9)) return;
    if (this.mode === '3pt') {
      const a = this.pointFor(this.pts[0]).id, b = this.pointFor(this.pts[1]).id;
      const cp = addPoint(sk, g.c[0], g.c[1]);
      addArc(sk, cp, g.ccw ? a : b, g.ccw ? b : a);
    } else if (this.mode === 'center') {
      const cp = this.pointFor(this.pts[0]).id;
      const st = this.pointFor(this.pts[1]).id;
      const endUv = g.ccw ? g.e : g.s;
      const en = addPoint(sk, endUv[0], endUv[1]);
      addArc(sk, cp, g.ccw ? st : en, g.ccw ? en : st);
    } else {
      const st = this.pts[0].point;
      const en = this.pointFor(s).id;
      const cp = addPoint(sk, g.c[0], g.c[1]);
      const arc = addArc(sk, cp, g.ccw ? st : en, g.ccw ? en : st);
      addCons(sk, { t: 'tangent', a: this.tanCurve, b: arc });
    }
    this.pts = []; this.sweepSign = undefined;
    this.ed.solve();
  }
}

// =========================================================================== polygon
export class PolygonTool extends Tool {
  constructor(ed, mode = 'circumscribed') { super(ed, mode === 'inscribed' ? 'sk.polygonIn' : 'sk.polygon', 'Click the center, then a vertex. Type the number of sides.'); this.mode = mode; this.c = null; this.n = 6; }
  move(info) {
    if (this.c) this.ed.showHud([{ label: 'Sides', value: String(this.n), kind: 'scalar' }, { label: 'Diameter', value: this.app.fmtLen(this.radius() * 2) }], info.x, info.y);
  }
  radius() { return this.cur ? Math.hypot(this.cur.uv[0] - this.c.uv[0], this.cur.uv[1] - this.c.uv[1]) : 0; }
  hudChanged(v) { if (v[0]?.typed && v[0].value >= 3) this.n = Math.min(64, Math.round(v[0].value)); this.ed.render(); }
  verts() {
    const c = this.c.uv;
    const v = this.ed.hudValues();
    let r = this.radius();
    if (v[1]?.typed && v[1].value > 0) r = v[1].value / 2;
    const a0 = Math.atan2(this.cur.uv[1] - c[1], this.cur.uv[0] - c[0]);
    const R = this.mode === 'inscribed' ? r : r / Math.cos(Math.PI / this.n);
    const off = this.mode === 'inscribed' ? 0 : Math.PI / this.n;
    return Array.from({ length: this.n }, (_, i) => [c[0] + R * Math.cos(a0 + off + (i * TAU) / this.n), c[1] + R * Math.sin(a0 + off + (i * TAU) / this.n)]);
  }
  previewSegs() { if (!this.c || !this.cur) return null; return rectSegs(this.verts()); }
  hudEnter() { if (this.c && this.cur) this.place(this.cur); this.ed.vp.dom.focus(); }
  place(s) {
    if (!this.c) { this.ed.begin('Polygon'); this.c = s; return; }
    const sk = this.sk;
    const vs = this.verts();
    const cId = this.pointFor(this.c).id;
    const ids = vs.map((p) => addPoint(sk, p[0], p[1]));
    const lines = ids.map((id, i) => addLine(sk, id, ids[(i + 1) % ids.length]));
    for (let i = 1; i < lines.length; i++) addCons(sk, { t: 'equal', a: lines[0], b: lines[i] });
    const r0 = Math.hypot(vs[0][0] - this.c.uv[0], vs[0][1] - this.c.uv[1]);
    const circ = addCircle(sk, cId, this.mode === 'inscribed' ? r0 : r0 * Math.cos(Math.PI / this.n), true);
    if (this.mode === 'inscribed') ids.forEach((id) => addCons(sk, { t: 'coincident', a: id, b: circ }));
    else lines.forEach((l) => addCons(sk, { t: 'tangent', a: l, b: circ }));
    const v = this.ed.hudValues();
    if (v[1]?.typed && !v[1].bad) this.dim({ t: 'diameter', a: circ }, v[1].value, v[1].expr);
    this.c = null;
    this.ed.hideHud();
    this.ed.solve();
  }
}

// =========================================================================== slot (center to center)
export class SlotTool extends Tool {
  constructor(ed) { super(ed, 'sk.slot', 'Click the two arc centers, then set the width.'); this.pts = []; }
  snapOpts() { return { from: this.pts[0]?.uv }; }
  geom(uv) {
    const [a, b] = this.pts.map((p) => p.uv);
    const d = [b[0] - a[0], b[1] - a[1]]; const L = Math.hypot(d[0], d[1]) || 1;
    const u = [d[0] / L, d[1] / L], n = [-u[1], u[0]];
    let r = Math.abs((uv[0] - a[0]) * n[0] + (uv[1] - a[1]) * n[1]);
    const v = this.ed.hudValues();
    if (v[0]?.typed && v[0].value > 0) r = v[0].value / 2;
    return { a, b, u, n, r };
  }
  move(info) {
    if (this.pts.length === 1 && this.cur) this.cue = this.cueFor(this.pts[0].uv, this.cur); // the centre-to-centre leg
    if (this.pts.length === 2 && this.cur) this.ed.showHud([{ label: 'Width', value: this.app.fmtLen(this.geom(this.cur.uv).r * 2) }], info.x, info.y);
  }
  hudChanged() { this.ed.render(); }
  hudEnter() { if (this.pts.length === 2 && this.cur) this.place(this.cur); this.ed.vp.dom.focus(); }
  previewSegs() {
    if (!this.cur || !this.pts.length) return null;
    if (this.pts.length === 1) return [...this.pts[0].uv, 0, ...this.cur.uv, 0];
    const { a, b, n, r } = this.geom(this.cur.uv);
    const ang = Math.atan2(n[1], n[0]);
    return [a[0] + n[0] * r, a[1] + n[1] * r, 0, b[0] + n[0] * r, b[1] + n[1] * r, 0, a[0] - n[0] * r, a[1] - n[1] * r, 0, b[0] - n[0] * r, b[1] - n[1] * r, 0,
      ...arcSegs(b, r, ang - Math.PI, ang), ...arcSegs(a, r, ang, ang + Math.PI)];
  }
  place(s) {
    if (this.pts.length < 2) { if (!this.pts.length) this.ed.begin('Slot'); this.pts.push(s); return; }
    const sk = this.sk;
    const { a, b, n, r } = this.geom(s.uv);
    const ca = this.pointFor(this.pts[0]).id, cb = this.pointFor(this.pts[1]).id;
    const P = (p) => addPoint(sk, p[0], p[1]);
    const a1 = P([a[0] + n[0] * r, a[1] + n[1] * r]), b1 = P([b[0] + n[0] * r, b[1] + n[1] * r]);
    const a2 = P([a[0] - n[0] * r, a[1] - n[1] * r]), b2 = P([b[0] - n[0] * r, b[1] - n[1] * r]);
    const l1 = addLine(sk, a1, b1), l2 = addLine(sk, b2, a2);
    const arcB = addArc(sk, cb, b2, b1), arcA = addArc(sk, ca, a1, a2);
    addLine(sk, ca, cb, true);
    for (const [x, y] of [[l1, arcB], [arcB, l2], [l2, arcA], [arcA, l1]]) addCons(sk, { t: 'tangent', a: x, b: y });
    addCons(sk, { t: 'equal', a: arcA, b: arcB });
    const v = this.ed.hudValues();
    if (v[0]?.typed && !v[0].bad) this.dim({ t: 'diameter', a: arcA }, v[0].value, v[0].expr);
    this.pts = [];
    this.ed.hideHud();
    this.ed.solve();
  }
}

// =========================================================================== point / spline
export class PointTool extends Tool {
  constructor(ed) { super(ed, 'sk.point', 'Click to place points.'); }
  previewSegs() { return null; }
  place(s) {
    this.ed.begin('Point');
    if (s.point) return;
    const id = addPoint(this.sk, s.uv[0], s.uv[1], { standalone: true });
    if (s.curve) addCons(this.sk, { t: s.kind === 'midpoint' ? 'midpoint' : 'coincident', a: id, b: s.curve });
    this.ed.solve();
  }
}

export class SplineTool extends Tool {
  constructor(ed) { super(ed, 'sk.spline', 'Click fit points. Enter or double-click to finish.'); this.pts = []; }
  previewSegs() {
    const P = [...this.pts.map((p) => p.uv), ...(this.cur ? [this.cur.uv] : [])];
    if (P.length < 2) return null;
    const tmp = { ents: {} };
    const ids = P.map((p, i) => { tmp.ents[`t${i}`] = { t: 'point', x: p[0], y: p[1] }; return `t${i}`; });
    const out = [];
    const poly = splineSample(tmp, ids);
    for (let i = 0; i + 1 < poly.length; i++) out.push(poly[i][0], poly[i][1], 0, poly[i + 1][0], poly[i + 1][1], 0);
    return out;
  }
  place(s) { if (!this.pts.length) this.ed.begin('Spline'); this.pts.push(s); }
  finishSpline() {
    if (this.pts.length >= 2) {
      const ids = this.pts.map((p) => this.pointFor(p).id);
      addSpline(this.sk, ids);
      this.ed.solve();
    }
    this.pts = [];
    this.ed.render();
  }
  dblclick() { this.finishSpline(); return true; }
  enter() { this.finishSpline(); }
  cancel() { super.cancel(); if (this.pts.length >= 2) this.finishSpline(); }
}
import { splinePoints } from './model.js';
function splineSample(sk, ids) { return splinePoints(sk, { pts: ids }); }

// =========================================================================== smart dimension
export class DimensionTool extends Tool {
  constructor(ed) { super(ed, 'sk.dim', 'Select geometry to dimension, then click to place the dimension.'); this.picks = []; }
  pointerMove(info) {
    this.cur = { uv: this.ed.toUV(info.x, info.y) };
    const hit = this.ed.pickEntity(info.x, info.y);
    const hk = hit ? `e:${hit.id}` : null;
    if (hk !== this.ed.hover) this.ed.hover = hk;
    this.pending = this.candidate(this.cur.uv);
    this.ed.render();
  }
  candidate(uv) {
    if (!uv || !this.picks.length) return null;
    const sk = this.sk;
    const [a, b] = this.picks;
    const T = (id) => sk.ents[id]?.t;
    if (this.picks.length === 1) {
      if (T(a) === 'line') return { t: 'distance', a, pos: uv };
      if (T(a) === 'circle') return { t: 'diameter', a, pos: uv };
      if (T(a) === 'arc') return { t: 'radius', a, pos: uv };
      // (0.113.0) an ellipse: its major or minor half axis, whichever axis the pointer is nearer
      if (T(a) === 'ellipse' || T(a) === 'earc') {
        const E = ellipseGeom(sk, sk.ents[a]);
        if (!E) return null;
        const d = [uv[0] - E.c[0], uv[1] - E.c[1]];
        const x = Math.abs(d[0] * E.u[0] + d[1] * E.u[1]) / E.a, y = Math.abs(d[0] * E.v[0] + d[1] * E.v[1]) / E.b;
        return { t: x >= y ? 'majorRadius' : 'minorRadius', a, pos: uv };
      }
      return null;
    }
    if (T(a) === 'point' && T(b) === 'point') {
      const p1 = pt(sk, a), p2 = pt(sk, b);
      const minx = Math.min(p1[0], p2[0]), maxx = Math.max(p1[0], p2[0]), miny = Math.min(p1[1], p2[1]), maxy = Math.max(p1[1], p2[1]);
      const outX = uv[0] < minx || uv[0] > maxx, outY = uv[1] < miny || uv[1] > maxy;
      const t = outY && !outX ? 'hdistance' : outX && !outY ? 'vdistance' : 'distance';
      return { t, a, b, pos: uv, sign: t === 'hdistance' ? Math.sign(p2[0] - p1[0]) || 1 : t === 'vdistance' ? Math.sign(p2[1] - p1[1]) || 1 : undefined };
    }
    if ((T(a) === 'point' && T(b) === 'line') || (T(a) === 'line' && T(b) === 'point')) {
      const p = T(a) === 'point' ? a : b, l = T(a) === 'line' ? a : b;
      return { t: 'pldistance', a: p, b: l, pos: uv };
    }
    if (T(a) === 'line' && T(b) === 'line') {
      const u = dir2(sk, a), v = dir2(sk, b);
      const cr = u[0] * v[1] - u[1] * v[0];
      if (Math.abs(cr) < 1e-6) return { t: 'lldistance', a, b, pos: uv };
      // pick the angle sector containing the cursor
      const ip = intersect2(sk, a, b);
      const w = [uv[0] - ip[0], uv[1] - ip[1]];
      const flip1 = (w[0] * u[0] + w[1] * u[1]) < 0, flip2 = (w[0] * v[0] + w[1] * v[1]) < 0;
      const uu = flip1 ? [-u[0], -u[1]] : u, vv = flip2 ? [-v[0], -v[1]] : v;
      const sign = Math.sign(uu[0] * vv[1] - uu[1] * vv[0]) || 1;
      // the solver measures the angle l1->l2 along the stored line directions
      return { t: 'angle', a, b, flip1, flip2, pos: uv, sign: sign * (flip1 ? -1 : 1) * (flip2 ? -1 : 1) };
    }
    if (ROUND_T(T(a)) && T(b) === 'point') return { t: 'distance', a: sk.ents[a].c, b, pos: uv };
    if (T(a) === 'point' && ROUND_T(T(b))) return { t: 'distance', a, b: sk.ents[b].c, pos: uv };
    if (ROUND_T(T(a)) && ROUND_T(T(b))) return { t: 'distance', a: sk.ents[a].c, b: sk.ents[b].c, pos: uv };
    if (T(a) === 'line' && ROUND_T(T(b))) return { t: 'pldistance', a: sk.ents[b].c, b: a, pos: uv };
    if (ROUND_T(T(a)) && T(b) === 'line') return { t: 'pldistance', a: sk.ents[a].c, b, pos: uv };
    return null;
  }
  previewSegs() { return null; }
  /** The dimension a click would make, drawn live (the editor: horizontal red, vertical green, any other the dimension colour). */
  previewDim() { return this.pending || null; }
  click(info) {
    this.pending = null;
    const hit = this.ed.pickEntity(info.x, info.y);
    const uv = this.ed.toUV(info.x, info.y);
    if (hit && this.picks.length < 2 && !this.picks.includes(hit.id)) {
      // clicking the same kind twice for line+line etc.
      if (this.picks.length === 1) {
        const T0 = this.sk.ents[this.picks[0]].t;
        if (ROUND_T(T0) && hit.kind === 'curve' && ROUND_T(this.sk.ents[hit.id].t)) { this.picks.push(hit.id); return true; }
      }
      this.picks.push(hit.id);
      if (this.picks.length === 2 || (this.sk.ents[hit.id].t !== 'point')) return true;
      return true;
    }
    // place
    const cand = this.candidate(uv);
    if (!cand) { this.picks = []; this.ed.render(); return true; }
    this.ed.begin('Dimension');
    const value = measureDim(this.sk, cand);
    const kind = cand.t === 'angle' ? 'angle' : 'length';
    this.dim(cand, value, exprFor(this.app, value, kind));
    // check over-constraint
    const r = this.ed.solve();
    const d = this.sk.dims[this.sk.dims.length - 1];
    if (r && !r.ok) {
      d.driven = true;
      this.ed.solve();
      toast('This dimension would over-constrain the sketch, so it was added as a driven (reference) dimension.', 'warn', 5000);
    } else {
      this.ed.editDim(d, { isNew: true });
    }
    this.picks = [];
    return true;
  }
  cancel() { this.picks = []; this.pending = null; super.cancel(); }
}
/** (0.113.0) Kinds with a center a dimension can measure from. */
const ROUND_T = (t) => t === 'circle' || t === 'arc' || t === 'ellipse' || t === 'earc';
function dir2(sk, id) { const e = sk.ents[id]; const a = pt(sk, e.p1), b = pt(sk, e.p2); const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; }
function intersect2(sk, l1, l2) {
  const e1 = sk.ents[l1], e2 = sk.ents[l2];
  const a = pt(sk, e1.p1), b = pt(sk, e1.p2), c = pt(sk, e2.p1), d = pt(sk, e2.p2);
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return a;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}

// =========================================================================== constraint picker
export const CONSTRAINT_NEEDS = {
  coincident: 2, collinear: 2, concentric: 2, midpoint: 2, fix: 1, parallel: 2, perpendicular: 2,
  horizontalVertical: 1, tangent: 2, equal: 2, symmetric: 3,
};
export class ConstraintTool extends Tool {
  constructor(ed, type) {
    super(ed, `sk.c.${type}`, consHint(type));
    this.type = type; this.picks = [];
  }
  pointerMove(info) {
    const hit = this.ed.pickEntity(info.x, info.y);
    const hk = hit ? `e:${hit.id}` : null;
    if (hk !== this.ed.hover) { this.ed.hover = hk; this.ed.render(); }
  }
  click(info) {
    const hit = this.ed.pickEntity(info.x, info.y, { origin: true });
    if (!hit) return true;
    this.picks.push(hit.id);
    this.ed.sel.add(`e:${hit.id}`);
    const need = CONSTRAINT_NEEDS[this.type] || 2;
    if (this.type === 'horizontalVertical' && this.sk.ents[hit.id].t === 'point' && this.picks.length < 2) { this.ed.render(); return true; }
    if (this.picks.length >= need) this.apply();
    this.ed.render();
    return true;
  }
  apply() {
    this.ed.begin('Constraint');
    const r = applyConstraint(this.sk, this.type, this.picks);
    this.picks = [];
    this.ed.sel.clear();
    if (!r.ok) { this.ed.undoStack.pop(); toast(r.msg, 'warn'); this.ed.render(); return; }
    const s = this.ed.solve();
    if (s && !s.ok) {
      this.ed.undo();
      toast('That constraint conflicts with existing constraints or dimensions.', 'warn');
    }
  }
  cancel() { this.picks = []; this.ed.sel.clear(); super.cancel(); }
}
function consHint(t) {
  return {
    coincident: 'Select two points, or a point and a curve.', collinear: 'Select two lines.', concentric: 'Select two circles or arcs.',
    midpoint: 'Select a point and a line.', fix: 'Select geometry to fix/unfix.', parallel: 'Select two lines.', perpendicular: 'Select two lines.',
    horizontalVertical: 'Select a line, or two points.', tangent: 'Select a line and an arc/circle, or two arcs.', equal: 'Select two lines or two circles.',
    symmetric: 'Select two entities, then the symmetry line.',
  }[t] || '';
}

/** Apply a constraint immediately to the current selection if it qualifies; returns true if applied. */
export function constraintFromSelection(ed, type) {
  const { ents } = ed.selectedIds();
  const need = CONSTRAINT_NEEDS[type] || 2;
  if (ents.length < need && !(type === 'horizontalVertical' && ents.length >= 1)) return false;
  ed.begin('Constraint');
  const r = applyConstraint(ed.sk, type, ents);
  if (!r.ok) { ed.undoStack.pop(); toast(r.msg, 'warn'); return true; }
  ed.sel.clear();
  const s = ed.solve();
  if (s && !s.ok) { ed.undo(); toast('That constraint conflicts with existing constraints or dimensions.', 'warn'); }
  return true;
}

// =========================================================================== trim / extend / break
export class TrimTool extends Tool {
  constructor(ed, mode = 'trim') { super(ed, mode === 'extend' ? 'sk.extend' : mode === 'break' ? 'sk.break' : 'sk.trim', mode === 'extend' ? 'Click near the end of a line to extend it.' : mode === 'break' ? 'Click a line to break it at its intersections.' : 'Click the segments to remove.'); this.mode = mode; }
  pointerMove(info) {
    const hit = this.ed.pickEntity(info.x, info.y, { points: false });
    const hk = hit ? `e:${hit.id}` : null;
    if (hk !== this.ed.hover) { this.ed.hover = hk; this.ed.render(); }
  }
  click(info) {
    const hit = this.ed.pickEntity(info.x, info.y, { points: false });
    if (!hit) return true;
    const uv = this.ed.toUV(info.x, info.y);
    this.ed.begin(this.mode);
    const r = this.mode === 'extend' ? extendAt(this.sk, hit.id, uv) : this.mode === 'break' ? breakAt(this.sk, hit.id) : trimAt(this.sk, hit.id, uv);
    if (!r.ok) { this.ed.undoStack.pop(); if (r.msg) toast(r.msg, 'warn'); return true; }
    for (const p of r.removedParams || []) if (p) this.app.doc.deleteParam(p);
    this.ed.hover = null;
    this.ed.solve();
    return true;
  }
}

// =========================================================================== fillet
export class SketchFilletTool extends Tool {
  constructor(ed) { super(ed, 'sk.fillet', 'Select two lines at a corner. Type the radius.'); this.picks = []; this.arcs = []; this.r = null; }
  pointerMove(info) {
    const hit = this.ed.pickEntity(info.x, info.y, { points: false });
    const hk = hit ? `e:${hit.id}` : null;
    if (hk !== this.ed.hover) { this.ed.hover = hk; this.ed.render(); }
    this.ed.showHud([{ label: 'Radius', value: this.r ? this.app.fmtLen(this.r) : this.app.fmtLen(this.defaultR()) }], info.x, info.y);
  }
  defaultR() { return this.lastR || SketchFilletTool.lastRadius || 0.25; }
  click(info) {
    const hit = this.ed.pickEntity(info.x, info.y, { points: false });
    if (!hit || this.sk.ents[hit.id]?.t !== 'line') return true;
    this.picks.push(hit.id);
    this.ed.sel.add(`e:${hit.id}`);
    if (this.picks.length === 2) {
      const v = this.ed.hudValues();
      const r = v[0]?.typed && v[0].value > 0 ? v[0].value : (this.r || this.defaultR());
      this.ed.begin('Fillet');
      const res = filletLines(this.sk, this.picks[0], this.picks[1], r);
      this.ed.sel.clear();
      if (!res.ok) { this.ed.undoStack.pop(); toast(res.msg, 'warn'); }
      else {
        for (const p of res.removedParams || []) if (p) this.app.doc.deleteParam(p);
        if (this.arcs.length) addCons(this.sk, { t: 'equal', a: this.arcs[0], b: res.arc });
        else this.dim({ t: 'radius', a: res.arc }, r, v[0]?.typed ? v[0].expr : undefined);
        this.arcs.push(res.arc);
        this.lastR = r; this.r = r; SketchFilletTool.lastRadius = r;
        this.ed.solve();
      }
      this.picks = [];
    }
    this.ed.render();
    return true;
  }
  cancel() { this.ed.sel.clear(); super.cancel(); }
}

// =========================================================================== offset
export class OffsetTool extends Tool {
  constructor(ed) { super(ed, 'sk.offset', 'Select curves (double-click selects the chain), then click the offset side. Type the distance.'); this.base = null; }
  start() {
    const { ents } = this.ed.selectedIds();
    const curves = ents.filter((id) => isCurve(this.sk.ents[id]));
    if (curves.length) this.base = curves;
  }
  pointerMove(info) {
    if (!this.base) {
      const hit = this.ed.pickEntity(info.x, info.y, { points: false });
      const hk = hit ? `e:${hit.id}` : null;
      if (hk !== this.ed.hover) { this.ed.hover = hk; this.ed.render(); }
      return;
    }
    const uv = this.ed.toUV(info.x, info.y);
    this.dist = this.signedDistance(uv);
    this.ed.showHud([{ label: 'Offset', value: this.app.fmtLen(Math.abs(this.dist)) }], info.x, info.y);
    this.ed.render();
  }
  signedDistance(uv) {
    const id = this.base[0];
    const e = this.sk.ents[id];
    const r = closestOnCurve(this.sk, id, uv);
    if (e.t === 'line') {
      const a = pt(this.sk, e.p1), b = pt(this.sk, e.p2);
      const cr = (b[0] - a[0]) * (uv[1] - a[1]) - (b[1] - a[1]) * (uv[0] - a[0]);
      return Math.sign(cr) * r.d;
    }
    const c = pt(this.sk, e.c);
    const rad = e.t === 'circle' ? e.r : arcRadius(this.sk, e);
    return Math.hypot(uv[0] - c[0], uv[1] - c[1]) - rad;
  }
  click(info) {
    if (!this.base) {
      const hit = this.ed.pickEntity(info.x, info.y, { points: false });
      if (!hit) return true;
      this.base = chainOf(this.ed, hit.id);
      for (const id of this.base) this.ed.sel.add(`e:${id}`);
      this.ed.render();
      return true;
    }
    this.commit();
    return true;
  }
  hudEnter() { this.commit(); this.ed.vp.dom.focus(); }
  commit() {
    const v = this.ed.hudValues();
    let d = this.dist || 0;
    if (v[0]?.typed && v[0].value > 0) d = Math.sign(d || 1) * v[0].value;
    if (!d) return;
    this.ed.begin('Offset');
    // offsetChain sign: positive = left of chain direction; for circles positive = outward
    const chain = this.base;
    const e0 = this.sk.ents[chain[0]];
    let dd = d;
    if (e0.t === 'line') dd = d; // left side for line direction p1->p2
    const r = offsetChain(this.sk, chain, e0.t === 'circle' ? d : dd);
    if (!r.ok) { this.ed.undoStack.pop(); toast(r.msg, 'warn'); return; }
    // offset dimension between first source and first new curve
    const src = chain[0], first = r.first;
    if (this.sk.ents[src].t === 'line') this.dim({ t: 'lldistance', a: src, b: first }, Math.abs(d), v[0]?.typed ? v[0].expr : undefined);
    this.ed.solve();
    this.base = null; this.ed.hideHud(); this.ed.sel.clear();
    this.done();
  }
}
import { connectedChain } from './editor.js';
function chainOf(ed, id) { return connectedChain(ed.sk, id); }

// =========================================================================== mirror / patterns / move
export class MirrorTool extends Tool {
  constructor(ed) { super(ed, 'sk.mirror', 'Select the objects to mirror, then click the mirror line.'); }
  click(info) {
    const hit = this.ed.pickEntity(info.x, info.y);
    if (!hit) return true;
    const { ents } = this.ed.selectedIds();
    if (this.sk.ents[hit.id]?.t === 'line' && ents.length && !ents.includes(hit.id)) {
      this.ed.begin('Mirror');
      mirrorEntities(this.sk, ents, hit.id);
      this.ed.sel.clear();
      this.ed.solve();
      this.done();
      return true;
    }
    this.ed.selectKey(`e:${hit.id}`, true);
    return true;
  }
  pointerMove(info) {
    const hit = this.ed.pickEntity(info.x, info.y);
    const hk = hit ? `e:${hit.id}` : null;
    if (hk !== this.ed.hover) { this.ed.hover = hk; this.ed.render(); }
  }
}

export class CircPatternTool extends Tool {
  constructor(ed) { super(ed, 'sk.patternCirc', 'Select objects, then click the center point. Type the quantity.'); this.n = 6; }
  pointerMove(info) {
    const hit = this.ed.pickEntity(info.x, info.y);
    const hk = hit ? `e:${hit.id}` : null;
    if (hk !== this.ed.hover) { this.ed.hover = hk; this.ed.render(); }
    this.ed.showHud([{ label: 'Quantity', value: String(this.n), kind: 'scalar' }, { label: 'Angle', value: '360 deg', kind: 'angle' }], info.x, info.y);
  }
  hudChanged(v) { if (v[0]?.typed && v[0].value >= 2) this.n = Math.round(v[0].value); }
  click(info) {
    const hit = this.ed.pickEntity(info.x, info.y);
    const { ents } = this.ed.selectedIds();
    if (hit && this.sk.ents[hit.id].t === 'point' && ents.length && !ents.includes(hit.id)) {
      const v = this.ed.hudValues();
      const total = v[1]?.typed && v[1].value > 0 ? v[1].value : 360;
      this.ed.begin('Circular pattern');
      circularPattern(this.sk, ents, pt(this.sk, hit.id), this.n, total);
      this.ed.sel.clear();
      this.ed.solve();
      this.done();
      return true;
    }
    if (hit) this.ed.selectKey(`e:${hit.id}`, true);
    return true;
  }
}

export class RectPatternTool extends Tool {
  constructor(ed) { super(ed, 'sk.patternRect', 'Select objects, then click a line for the direction. Type quantity and spacing.'); this.n = 3; this.s = 1; }
  pointerMove(info) {
    const hit = this.ed.pickEntity(info.x, info.y);
    const hk = hit ? `e:${hit.id}` : null;
    if (hk !== this.ed.hover) { this.ed.hover = hk; this.ed.render(); }
    this.ed.showHud([{ label: 'Quantity', value: String(this.n), kind: 'scalar' }, { label: 'Spacing', value: this.app.fmtLen(this.s) }], info.x, info.y);
  }
  hudChanged(v) { if (v[0]?.typed && v[0].value >= 2) this.n = Math.round(v[0].value); if (v[1]?.typed && v[1].value > 0) this.s = v[1].value; }
  click(info) {
    const hit = this.ed.pickEntity(info.x, info.y);
    const { ents } = this.ed.selectedIds();
    if (hit && this.sk.ents[hit.id].t === 'line' && ents.length && !ents.includes(hit.id)) {
      const e = this.sk.ents[hit.id];
      const a = pt(this.sk, e.p1), b = pt(this.sk, e.p2);
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const uv = this.ed.toUV(info.x, info.y);
      let dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const t = (uv[0] - a[0]) * dir[0] + (uv[1] - a[1]) * dir[1];
      if (t < L / 2) dir = [-dir[0], -dir[1]];
      this.ed.begin('Rectangular pattern');
      rectPattern(this.sk, ents, dir, this.n, this.s);
      this.ed.sel.clear();
      this.ed.solve();
      this.done();
      return true;
    }
    if (hit) this.ed.selectKey(`e:${hit.id}`, true);
    return true;
  }
}

// =========================================================================== project (include 3D geometry)
/** What Project takes: body edges, faces and corners, and (0.113.0 c113p) construction points. */
const PROJECT_KINDS = new Set(['edge', 'face', 'vertex', 'point']);
export class ProjectTool extends Tool {
  constructor(ed) { super(ed, 'sk.project', 'Select body edges, faces or vertices to project into the sketch. Esc when done.'); }
  pointerMove(info) {
    const it = this.app.pickAt(info.x, info.y, PROJECT_KINDS);
    this.app.vp.setHover(it?.bodyId ? it : null);
  }
  click(info) {
    const it = this.app.pickAt(info.x, info.y, PROJECT_KINDS);
    if (!it) return true;
    this.project(it);
    return true;
  }
  async project(it) {
    const app = this.app, ed = this.ed;
    const index = app.doc.featureIndex(ed.feature.id);
    const ref = await app.refFor(it, index - 1, { names: false });
    const projId = newProjectionId(this.sk);
    const res = await app.kernel.call('project', { index, frame: ed.frame, refs: [{ ...ref, key: projId }] });
    const curves = res.curves.filter((c) => c.type !== 'lost');
    if (!curves.length) { toast('Could not project that', 'warn'); return; }
    ed.begin('Project');
    const ents = createProjected(this.sk, projId, curves);
    this.sk.proj.push({ id: projId, ref, ents });
    ed.solve();
  }
  cancel() { this.app.vp.setHover(null); super.cancel(); }
}

export { Tool };
