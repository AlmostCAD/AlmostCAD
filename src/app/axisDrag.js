// Drag along a machine axis (round 9 with jointed parts): a part a machine axis moves, grabbed in the
// canvas and dragged, goes only the way its axis lets it — a slide along its line, a rotary part round its axis — and
// stops at the axis's travel. The axis's position follows the pointer (1/16" or a whole degree; Shift: free), the model
// rebuilds live, and the whole drag is one undo step (as a slider's). Of several axes that move the part (a head on a
// carriage on a bridge) the one that moves the fewest parts is dragged: the part's own. An axis whose position follows
// others is not dragged. Installed onto App.prototype like compDrag.js; App.movePress starts it before Component Drag.
import * as THREE from 'three';
import { App } from './App.js';
import { machineAxes, clamp } from '../motion/values.js';
import { resolveFeature } from '../doc/resolve.js';
import { snapTo } from '../core/units.js';

const P = App.prototype;

/** The machine axis a drag starting on this body moves, or null. */
P.axisDragFor = function (bodyId) {
  if (this.mode !== 'model' || this.workspace !== 'design' || this.command || this.sketch) return null;
  // a part shown pulled apart in the exploded view is not where it sits: it does not drag (as Component Drag)
  const ex = this.vp.explode;
  const off = ex?.t > 0 ? ex.offsets?.[bodyId] : null;
  if (off && (off[0] || off[1] || off[2])) return null;
  const list = this.bodyList || [];
  const riders = (ids) => {
    const seen = new Set(ids);
    for (let grew = true; grew;) { grew = false; for (const b of list) if (!seen.has(b.id) && b.anchor && seen.has(b.anchor)) { seen.add(b.id); grew = true; } }
    return seen;
  };
  const axes = machineAxes(this.doc).filter((a) => a.active && !a.driven && a.param && Number.isFinite(a.pos));
  // a joint (#87) moves its component 1 and what rides on it; the part's own joint's first motion is the one dragged
  // (a cylindrical joint's rotation; the Sliders panel moves the others)
  const jointBodies = (a) => {
    const comps = this.ridingCompsOf(a.comp);
    return [...new Set([...comps].flatMap((c) => this.compBodies(c)))];
  };
  let best = null;
  for (const a of axes) {
    if (a.joint && a.dof !== 0) continue;
    const moved = riders(a.joint ? jointBodies(a) : a.bodies);
    if (!moved.has(bodyId)) continue;
    // the most particular axis: the one that moves the fewest parts (a later one on a tie)
    if (!best || moved.size <= best.n) best = { a, n: moved.size };
  }
  return best?.a || null;
};

P.startAxisDrag = function (a, pr) {
  const doc = this.doc;
  const i = doc.featureIndex(a.feature.id);
  const ad = { axis: a, v0: a.pos, q0: new THREE.Vector3(...pr.onBody.p), x0: pr.x0, y0: pr.y0, line: null, s0: null, ang: 0, prevU: null, value: a.pos };
  this.adrag = ad;
  this.vp.setHover(null);
  this.hover = null;
  this.live.stopGlide();
  this.motion?.pause();
  this.live.begin(`Drag ${a.letter}`);
  this.updateHint(`Dragging ${a.letter}: ${this.axisValueText(a, a.pos)}`);
  // the axis's line as the kernel moves about it
  let payload;
  try { payload = resolveFeature(this.regen.ctx(), a.feature); } catch { payload = null; }
  const take = (l) => { ad.line = { o: new THREE.Vector3(...l.o), d: new THREE.Vector3(...l.d).normalize() }; };
  // a joint's line where its component 2 stands now (moved after the joint, it takes the line along)
  ad.ready = a.joint && payload
    ? this.kernel.call('jointAxisLine', { index: i, joint: payload, dof: a.dof, end: doc.marker - 1 }).then(take).catch(() => {})
    : payload?.axis ? this.kernel.call('axisLine', { index: i, axis: payload.axis }).then(take).catch(() => {}) : Promise.resolve();
};

P.axisValueText = function (a, v) { return a.kind === 'rotary' ? `${Math.round(v * 10) / 10}°` : this.fmtLen(v); };

/** Where along the axis (inches from its point) the pointer is: the axis's closest approach to the pointer's ray. */
function alongLine(vp, line, x, y) {
  const ray = vp.ray(x, y);
  const b = line.d.dot(ray.direction);
  const denom = 1 - b * b;
  if (denom < 1e-4) return null;   // the axis points at the eye
  const w0 = line.o.clone().sub(ray.origin);
  return (b * ray.direction.dot(w0) - line.d.dot(w0)) / denom;
}

P.moveAxisDrag = function (pr, e) {
  const ad = this.adrag;
  if (!ad?.line) return;
  const a = ad.axis, { o, d } = ad.line;
  let v;
  if (a.kind === 'rotary') {
    // the turn about the axis between the point grabbed and the pointer, on the plane through it square to the axis
    const c = o.clone().add(d.clone().multiplyScalar(ad.q0.clone().sub(o).dot(d)));
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(d, ad.q0);
    const ray = this.vp.ray(pr.x, pr.y);
    const q = new THREE.Vector3();
    let u;
    if (Math.abs(ray.direction.dot(d)) > 0.05 && ray.intersectPlane(plane, q)) u = q.sub(c);
    else {
      // seen edge-on: the pointer's turn about the axis's point on the screen
      const sc = this.vp.toScreen(c), s0 = this.vp.toScreen(ad.q0);
      const a0 = Math.atan2(s0.y - sc.y, s0.x - sc.x), a1 = Math.atan2(pr.y - sc.y, pr.x - sc.x);
      const toward = this.vp.nav.forward().dot(d) > 0 ? 1 : -1;
      ad.ang = (a1 - a0) * toward;
      u = null;
    }
    if (u && u.lengthSq() > 1e-12) {
      if (!ad.prevU) ad.prevU = ad.q0.clone().sub(c);
      const p0 = ad.prevU.clone().normalize(), p1 = u.clone().normalize();
      ad.ang += Math.atan2(p0.clone().cross(p1).dot(d), p0.dot(p1));
      ad.prevU = u;
    }
    v = ad.v0 + (ad.ang * 180) / Math.PI;
    v = e?.shiftKey ? snapTo(v, 0.1) : snapTo(v, 1);
  } else {
    let s = alongLine(this.vp, ad.line, pr.x, pr.y);
    if (s === null) {
      // the axis points at the eye: up / down the screen moves it
      s = (ad.y0 - pr.y) / 40;
      if (ad.s0 === null) ad.s0 = 0;
    } else if (ad.s0 === null) ad.s0 = alongLine(this.vp, ad.line, ad.x0, ad.y0) ?? s;
    v = ad.v0 + (s - ad.s0);
    v = e?.shiftKey ? snapTo(v, 0.001) : snapTo(v, 1 / 16);
  }
  v = clamp(v, a.min, a.max);
  ad.value = v;
  this.live.set(a.param, v);
  const stop = (Number.isFinite(a.min) && v <= a.min + 1e-9) || (Number.isFinite(a.max) && v >= a.max - 1e-9);
  this.updateHint(`Dragging ${a.letter}: ${this.axisValueText(a, v)}${stop ? ' (end of its travel)' : ''}`);
};

P.endAxisDrag = function () {
  const ad = this.adrag;
  this.adrag = null;
  if (ad) this.live.end();
  this.updateHint();
};

