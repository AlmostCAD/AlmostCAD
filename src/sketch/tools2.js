// The sketch's freeform drawing tools (0.113.0, c113s): Ellipse, Elliptical Arc, Conic Curve, Control Point Spline and
// Midpoint Line. They follow the drawing tools of tools.js: clicks place points (snapped, reusing points the pointer
// lands on), the value boxes by the pointer take typed sizes (a typed size becomes a dimension), Esc ends the tool, and
// each curve made is one undo step in the sketch.
import { toast } from '../ui/dom.js';
import { Tool, exprFor } from './tools.js';
import { addPoint, addLine, addCons, addEllipse, addEllipticalArc, addConic, addControlSpline, pt } from './model.js';
import { ellipseOf, ellipsePoints, ellipseParam, ellipseSpan, ellipseAt, conicPoints, bsplinePoints, RHO_MIN, RHO_MAX } from './curves.js';
import { typedLinePoint, sideOf } from './cueview.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const segsOf = (pts) => { const out = []; for (let i = 0; i + 1 < pts.length; i++) out.push(pts[i][0], pts[i][1], 0, pts[i + 1][0], pts[i + 1][1], 0); return out; };
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/**
 * The ellipse three clicks make: center c, the end of one axis a1, and a point p that sets the other half axis (its
 * distance from the first axis). The longer axis is the major one: { c, m, n } (n a quarter turn counterclockwise from
 * the major axis), or null when an axis has no length or both are equal (that is a circle).
 */
export function ellipseFromClicks(c, a1, p, r2 = null) {
  const r1 = dist(c, a1);
  if (!(r1 > 1e-9)) return null;
  const u = [(a1[0] - c[0]) / r1, (a1[1] - c[1]) / r1], v = [-u[1], u[0]];
  const b = r2 ?? Math.abs((p[0] - c[0]) * v[0] + (p[1] - c[1]) * v[1]);
  if (!(b > 1e-9) || Math.abs(b - r1) < 1e-9) return null;
  if (r1 > b) return { c, m: [c[0] + u[0] * r1, c[1] + u[1] * r1], n: [c[0] + v[0] * b, c[1] + v[1] * b], a: r1, b };
  // the first axis is the shorter: the major axis is the other way, the minor axis end where the first click put it
  return { c, m: [c[0] + v[0] * b, c[1] + v[1] * b], n: [c[0] - u[0] * r1, c[1] - u[1] * r1], a: b, b: r1, swapped: true };
}

/** The ellipse's points and its two construction axes (center to each axis end), as Ellipse and Elliptical Arc make them. */
function makeEllipsePoints(tool, g, centerSnap, axisSnap) {
  const sk = tool.sk;
  const c = tool.pointFor(centerSnap).id;
  // the axis end clicked is kept as a point of its own when it lands on the major axis end (not swapped)
  const m = !g.swapped && axisSnap?.point ? axisSnap.point : addPoint(sk, g.m[0], g.m[1]);
  const n = addPoint(sk, g.n[0], g.n[1]);
  const axes = [addLine(sk, c, m, true), addLine(sk, c, n, true)];
  return { c, m, n, axes };
}

// =========================================================================== ellipse
export class EllipseTool extends Tool {
  constructor(ed) { super(ed, 'sk.ellipse', 'Click the center, then the end of one axis, then how wide the other way.'); this.pts = []; }
  snapOpts() { return this.pts.length === 1 ? { from: this.pts[0].uv } : {}; }
  /** The typed half axes: [first, second] (null each when not typed): one box at a time, the first axis's then the other's. */
  typedR() {
    const v = this.ed.hudValues();
    const t = v[0]?.typed && v[0].value > 0 ? v[0] : null;
    return this.pts.length < 2 ? [t, null] : [this.r1, t];
  }
  axisEnd(uv) {
    if (this.pts.length !== 1) return uv;
    const [r1] = this.typedR();
    const c = this.pts[0].uv;
    if (!r1) return uv;
    const d = dist(c, uv) || 1;
    return [c[0] + ((uv[0] - c[0]) / d) * r1.value, c[1] + ((uv[1] - c[1]) / d) * r1.value];
  }
  geom(uv) {
    if (this.pts.length < 2) return null;
    const [, r2] = this.typedR();
    return ellipseFromClicks(this.pts[0].uv, this.pts[1].uv, uv, r2?.value ?? null);
  }
  move(info) {
    if (!this.cur || !this.pts.length) return;
    if (this.pts.length === 1) {
      this.cue = this.cueFor(this.pts[0].uv, this.cur);
      this.ed.showHud([{ label: 'Radius', value: this.app.fmtLen(dist(this.pts[0].uv, this.cur.uv)) }], info.x, info.y);
    } else {
      const g = ellipseFromClicks(this.pts[0].uv, this.pts[1].uv, this.cur.uv);
      this.ed.showHud([{ label: 'Other Radius', value: this.app.fmtLen(g ? (g.swapped ? g.a : g.b) : 0) }], info.x, info.y);
    }
  }
  hudChanged() { this.ed.render(); }
  hudEnter() { if (this.cur) this.place(this.cur); this.ed.render(); this.ed.vp.dom.focus(); }
  previewSegs() {
    if (!this.cur || !this.pts.length) return null;
    if (this.pts.length === 1) return [...this.pts[0].uv, 0, ...this.axisEnd(this.cur.uv), 0];
    const g = this.geom(this.cur.uv);
    if (!g) return [...this.pts[0].uv, 0, ...this.pts[1].uv, 0];
    return segsOf(ellipsePoints(ellipseOf(g.c, g.m, g.n), 0, TAU, 96));
  }
  place(s) {
    if (!this.pts.length) { this.ed.begin('Ellipse'); this.pts.push(s); return; }
    if (this.pts.length === 1) {
      const uv = this.axisEnd(s.uv);
      if (dist(this.pts[0].uv, uv) < this.w * 2) return;
      this.r1 = this.typedR()[0];
      this.pts.push({ ...s, uv, point: uv === s.uv ? s.point : null });
      this.ed.hideHud();
      return;
    }
    const g = this.geom(s.uv);
    if (!g) { toast('Make the two axes different lengths (equal axes make a circle)', 'warn'); return; }
    const sk = this.sk;
    const P = makeEllipsePoints(this, g, this.pts[0], this.pts[1]);
    const id = addEllipse(sk, P.c, P.m, P.n);
    sk.ents[id].axes = P.axes;
    // typed sizes become dimensions (the first box measured the first axis clicked)
    const first = this.r1, second = this.typedR()[1];
    const dimFor = (val, isFirst) => {
      if (!val || val.bad) return;
      const major = isFirst ? !g.swapped : !!g.swapped;
      this.dim({ t: major ? 'majorRadius' : 'minorRadius', a: id }, val.value, val.expr);
    };
    dimFor(first, true); dimFor(second, false);
    this.pts = []; this.r1 = null;
    this.ed.hideHud();
    this.ed.solve();
  }
  cancel() { this.pts = []; super.cancel(); }
}

// =========================================================================== elliptical arc
export class EllipseArcTool extends Tool {
  constructor(ed) { super(ed, 'sk.ellipseArc', 'Click the center, the end of one axis and how wide the other way; then where the arc starts and where it ends (counterclockwise).'); this.pts = []; this.E = null; }
  snapOpts() { return this.pts.length === 1 ? { from: this.pts[0].uv } : {}; }
  move(info) {
    if (this.pts.length === 1 && this.cur) this.cue = this.cueFor(this.pts[0].uv, this.cur);
  }
  previewSegs() {
    if (!this.cur || !this.pts.length) return null;
    if (this.pts.length === 1) return [...this.pts[0].uv, 0, ...this.cur.uv, 0];
    if (this.pts.length === 2) {
      const g = ellipseFromClicks(this.pts[0].uv, this.pts[1].uv, this.cur.uv);
      return g ? segsOf(ellipsePoints(ellipseOf(g.c, g.m, g.n))) : null;
    }
    const E = this.E;
    if (!E) return null;
    // where the arc will start: the center to that point of the ellipse
    if (this.pts.length === 3) return [...E.c, 0, ...ellipseAt(E, ellipseParam(E, this.cur.uv)), 0];
    const t0 = ellipseParam(E, this.pts[3].uv);
    let t1 = ellipseParam(E, this.cur.uv);
    while (t1 <= t0) t1 += TAU;
    return segsOf(ellipsePoints(E, t0, t1, 64));
  }
  previewConsSegs() {
    // the whole ellipse dashed while the arc is picked out of it
    return this.E && this.pts.length >= 3 ? segsOf(ellipsePoints(this.E, 0, TAU, 96)) : null;
  }
  place(s) {
    if (!this.pts.length) { this.ed.begin('Elliptical arc'); this.pts.push(s); return; }
    if (this.pts.length === 1) { if (dist(this.pts[0].uv, s.uv) < this.w * 2) return; this.pts.push(s); return; }
    if (this.pts.length === 2) {
      const g = ellipseFromClicks(this.pts[0].uv, this.pts[1].uv, s.uv);
      if (!g) { toast('Make the two axes different lengths (equal axes make a circle)', 'warn'); return; }
      this.g = g; this.E = ellipseOf(g.c, g.m, g.n);
      this.pts.push(s);
      return;
    }
    if (this.pts.length === 3) { this.pts.push({ ...s, uv: ellipseAt(this.E, ellipseParam(this.E, s.uv)) }); return; }
    const E = this.E, sk = this.sk;
    const t0 = ellipseParam(E, this.pts[3].uv);
    let t1 = ellipseParam(E, s.uv);
    while (t1 <= t0 + 1e-9) t1 += TAU;
    if (t1 - t0 < 1e-3 || t1 - t0 > TAU - 1e-3) { toast('Click the end away from the start', 'warn'); return; }
    const P = makeEllipsePoints(this, this.g, this.pts[0], this.pts[1]);
    const a = ellipseAt(E, t0), b = ellipseAt(E, t1);
    const id = addEllipticalArc(sk, P.c, P.m, P.n, addPoint(sk, a[0], a[1]), addPoint(sk, b[0], b[1]));
    sk.ents[id].axes = P.axes;
    this.pts = []; this.E = null; this.g = null;
    this.ed.solve();
  }
  cancel() { this.pts = []; this.E = null; super.cancel(); }
}

// =========================================================================== conic curve
export class ConicTool extends Tool {
  constructor(ed) { super(ed, 'sk.conic', 'Click the start, the end, then the shoulder point. Type Rho (0.05 to 0.95).'); this.pts = []; }
  snapOpts() { return this.pts.length === 1 ? { from: this.pts[0].uv } : {}; }
  rho() {
    const v = this.ed.hudValues();
    if (this.pts.length === 2 && v[0]?.typed && Number.isFinite(v[0].value)) return Math.min(RHO_MAX, Math.max(RHO_MIN, v[0].value));
    return this.lastRho ?? 0.5;
  }
  move(info) {
    if (this.pts.length === 1 && this.cur) this.cue = this.cueFor(this.pts[0].uv, this.cur);
    if (this.pts.length === 2) this.ed.showHud([{ label: 'Rho', value: String(this.rho()), kind: 'scalar' }], info.x, info.y);
  }
  hudChanged() { this.ed.render(); }
  hudEnter() { if (this.cur && this.pts.length === 2) this.place(this.cur); this.ed.render(); this.ed.vp.dom.focus(); }
  previewSegs() {
    if (!this.cur || !this.pts.length) return null;
    if (this.pts.length === 1) return [...this.pts[0].uv, 0, ...this.cur.uv, 0];
    return segsOf(conicPoints(this.pts[0].uv, this.cur.uv, this.pts[1].uv, this.rho(), 48));
  }
  previewConsSegs() {
    if (this.pts.length !== 2 || !this.cur) return null;
    return [...this.pts[0].uv, 0, ...this.cur.uv, 0, ...this.cur.uv, 0, ...this.pts[1].uv, 0];
  }
  place(s) {
    if (!this.pts.length) { this.ed.begin('Conic curve'); this.pts.push(s); return; }
    if (this.pts.length === 1) { if (dist(this.pts[0].uv, s.uv) < this.w * 2) return; this.pts.push(s); return; }
    const a = this.pts[0].uv, b = this.pts[1].uv, q = s.uv;
    const cr = (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
    if (Math.abs(cr) < 1e-9 * Math.max(1, dist(a, b) ** 2)) { toast('Put the shoulder point off the line between the ends', 'warn'); return; }
    const rho = this.rho();
    const sk = this.sk;
    const p1 = this.pointFor(this.pts[0]).id, p2 = this.pointFor(this.pts[1]).id;
    const apex = addPoint(sk, q[0], q[1]);
    addConic(sk, p1, p2, apex, Math.round(rho * 1e4) / 1e4);
    this.lastRho = rho;
    this.pts = [];
    this.ed.hideHud();
    this.ed.solve();
  }
  cancel() { this.pts = []; super.cancel(); }
}

// =========================================================================== control point spline
export class ControlSplineTool extends Tool {
  constructor(ed) { super(ed, 'sk.cspline', 'Click control points. Click the first point to close it; Enter or double-click to finish it open.'); this.pts = []; }
  snapOpts() { return { from: this.pts[this.pts.length - 1]?.uv }; }
  ctrl() { return [...this.pts.map((p) => p.uv), ...(this.cur ? [this.cur.uv] : [])]; }
  previewSegs() {
    const P = this.ctrl();
    if (P.length < 2) return null;
    return segsOf(bsplinePoints(P, { closed: false, perSpan: 12 }));
  }
  previewConsSegs() { const P = this.ctrl(); return P.length >= 2 ? segsOf(P) : null; }
  place(s) {
    if (!this.pts.length) this.ed.begin('Control point spline');
    // a click back on the first control point closes the spline
    if (this.pts.length >= 3 && dist(s.uv, this.pts[0].uv) < this.w * 8) { this.finish(true); return; }
    if (this.pts.length && dist(s.uv, this.pts[this.pts.length - 1].uv) < this.w * 2) return;
    this.pts.push(s);
  }
  finish(closed = false) {
    if (this.pts.length >= (closed ? 3 : 2)) {
      const ids = this.pts.map((p) => this.pointFor(p).id);
      addControlSpline(this.sk, ids, closed);
      this.ed.solve();
    } else if (this.pts.length) {
      this.ed.undoStack.pop();
    }
    this.pts = [];
    this.ed.render();
  }
  dblclick() { this.finish(false); return true; }
  enter() { this.finish(false); }
  cancel() { super.cancel(); if (this.pts.length >= 2) this.finish(false); else { if (this.pts.length) this.ed.undoStack.pop(); this.pts = []; } }
}

// =========================================================================== midpoint line
export class MidpointLineTool extends Tool {
  constructor(ed) { super(ed, 'sk.lineMid', 'Click the midpoint, then one end: the line runs out the same length both ways.'); this.mid = null; }
  snapOpts() { return { from: this.mid?.uv }; }
  move(info) {
    if (!this.mid || !this.cur) return;
    this.lastInfo = info;
    this.raw = this.cur;
    this.side = sideOf(this.mid.uv, this.cur.uv);
    this.applyHud();
    const d = [this.cur.uv[0] - this.mid.uv[0], this.cur.uv[1] - this.mid.uv[1]];
    this.cue = this.cueFor(this.mid.uv, this.cur);
    this.ed.showHud([{ label: 'Length', value: this.app.fmtLen(2 * Math.hypot(d[0], d[1])) }, { label: 'Angle', value: `${Math.round(Math.abs(Math.atan2(d[1], d[0]) / DEG) * 10) / 10} deg`, kind: 'angle' }], info.x, info.y);
  }
  applyHud() {
    if (!this.mid || !this.raw) return;
    const v = this.ed.hudValues();
    this.typed = v;
    const t = typedLinePoint(this.mid.uv, this.raw.uv, { length: v[0]?.typed ? v[0].value / 2 : null, angle: v[1]?.typed ? v[1].value : null, side: this.side ?? 1 });
    this.cur = t ? { ...this.raw, uv: t.uv, point: null, curve: null, kind: 'free', hv: t.hv } : this.raw;
  }
  hudChanged() { this.applyHud(); this.ed.render(); }
  hudEnter() { this.applyHud(); if (this.cur) this.place(this.cur); this.ed.render(); this.ed.vp.dom.focus(); }
  previewSegs() {
    if (!this.mid || !this.cur) return null;
    const m = this.mid.uv, b = this.cur.uv;
    return [2 * m[0] - b[0], 2 * m[1] - b[1], 0, b[0], b[1], 0];
  }
  place(s) {
    if (!this.mid) { this.mid = s; return; }
    const m = this.mid.uv, b = s.uv;
    if (dist(m, b) < this.w * 2) return;
    this.ed.begin('Midpoint line');
    const sk = this.sk;
    const mp = this.pointFor(this.mid).id;
    const a = addPoint(sk, 2 * m[0] - b[0], 2 * m[1] - b[1]);
    const e = this.pointFor(s).id;
    const l = addLine(sk, a, e);
    addCons(sk, { t: 'midpoint', a: mp, b: l });
    if (s.hv === 'h') addCons(sk, { t: 'horizontal', a: l });
    else if (s.hv === 'v') addCons(sk, { t: 'vertical', a: l });
    const v = this.typed || [];
    if (v[0]?.typed && !v[0].bad) this.dim({ t: 'distance', a: l }, v[0].value, v[0].expr);
    this.typed = null;
    this.mid = null;
    this.ed.hideHud();
    this.ed.solve();
  }
  cancel() { this.mid = null; super.cancel(); }
}

export { exprFor, pt };
