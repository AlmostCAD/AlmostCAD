// In-canvas manipulators (drag arrows / rotation handles) for feature commands.
import * as THREE from 'three';
import { AXIS_COLORS } from './construct.js';
import { COLORS } from './viewport.js';

const BLUE = 0x2f8fd8, BLUE_HOT = 0x6ec1ff;
/** Under the pointer / dragged: the hover blue for the blue, else the colour 40 % toward white. */
const hotOf = (c) => (c === BLUE ? BLUE_HOT : new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.4).getHex());

/** Distance arrow along a direction. onDrag(value) is called with the new distance. color: its colour (hover lighter). */
export class ArrowManip {
  constructor(app, { origin, dir, value = 0, onDrag, color = BLUE, scale = 1 }) {
    this.app = app;
    this.vp = app.vp;
    this.origin = new THREE.Vector3(...origin);
    this.dir = new THREE.Vector3(...dir).normalize();
    this.value = value;
    this.onDrag = onDrag;
    this.color = color;
    // under the pointer / dragged: the hover blue for the default arrow, else its colour 40 % toward white
    this.hot = hotOf(color);
    this.group = new THREE.Group();
    this.group.renderOrder = 20;
    const mat = new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 });
    this.mat = mat;
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 10), mat);
    this.head = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 16), mat);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat);
    for (const m of [this.shaft, this.head, this.ball]) { m.renderOrder = 20; m.userData.manip = this; this.group.add(m); }
    this.vp.groups.gizmo.add(this.group);
    this.hover = false;
    this.update();
    this._onView = () => this.update();
    this.vp.on('beforeRender', this._onView);
  }
  set(value, origin, dir) {
    this.value = value;
    if (origin) this.origin.set(...origin);
    if (dir) this.dir.set(...dir).normalize();
    this.update();
  }
  tip() { return this.origin.clone().addScaledVector(this.dir, this.value); }
  update() {
    const tip = this.tip();
    const s = this.vp.nav.worldPerPixel(tip);
    const len = 46 * s, rad = 1.6 * s, hl = 14 * s, hr = 5.5 * s;
    const d = this.dirSigned();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    this.shaft.quaternion.copy(q); this.head.quaternion.copy(q);
    this.shaft.scale.set(rad, len, rad);
    this.shaft.position.copy(tip).addScaledVector(d, len / 2);
    this.head.scale.set(hr, hl, hr);
    this.head.position.copy(tip).addScaledVector(d, len + hl / 2);
    this.ball.scale.setScalar(3.2 * s);
    this.ball.position.copy(tip);
    this.mat.color.set(this.hover || this.dragging ? this.hot : this.color);
  }
  dirSigned() { return this.dir.clone(); }

  /** Hit test in screen space (against where the arrow is now, even before the next frame is drawn). */
  hit(x, y) {
    this.group.updateMatrixWorld(true);
    const rc = this.vp.raycaster(x, y);
    return rc.intersectObjects([this.shaft, this.head, this.ball], false).length > 0;
  }
  pointerDown(info) {
    if (!this.hit(info.x, info.y)) return false;
    this.dragging = { x0: info.x, y0: info.y, v0: this.value };
    return true;
  }
  pointerMove(info) {
    if (!this.dragging) {
      const h = this.hit(info.x, info.y);
      if (h !== this.hover) { this.hover = h; this.update(); this.vp.requestRender(); }
      return h;
    }
    // project mouse delta onto the screen-space direction of the arrow
    const a = this.vp.toScreen(this.origin), b = this.vp.toScreen(this.origin.clone().add(this.dir));
    const sd = [b.x - a.x, b.y - a.y];
    const sl = Math.hypot(sd[0], sd[1]);
    if (sl < 1e-6) return true;
    const u = [sd[0] / sl, sd[1] / sl];
    const dpx = (info.x - this.dragging.x0) * u[0] + (info.y - this.dragging.y0) * u[1];
    const wpp = 1 / sl; // world units per pixel along the arrow
    let v = this.dragging.v0 + dpx * wpp;
    const step = this.app.vp.grid.minor ? Math.min(this.app.vp.grid.minor, 1 / 16) : 1 / 16;
    if (!info.shift) v = Math.round(v / step) * step;
    this.value = v;
    this.update();
    this.onDrag?.(v);
    this.vp.requestRender();
    return true;
  }
  pointerUp() {
    if (!this.dragging) return false;
    this.dragging = null;
    this.update();
    return true;
  }
  dispose() {
    this.vp.off('beforeRender', this._onView);
    this.vp.groups.gizmo.remove(this.group);
    this.vp.disposeObject(this.group);
    this.vp.requestRender();
  }
}

// =============================================================================== the Move handle (the triad)
const AXIS_HEX = [AXIS_COLORS.X, AXIS_COLORS.Y, AXIS_COLORS.Z]; // the origin axes' colours, like Explode's arrows
const ORANGE = 0xf08a24;  // the icon set's O: the pivot being set
const BALL = 0xe9edf1;    // the centre ball: light grey, the hover blue under the pointer
const BALL_ON_LIGHT = COLORS.trail; // on the light theme: the mid-tone that reads on both themes (the exploded trail lines')
const PIVOT_DIM = 0.7;    // while the pivot is set, the rest of the handle at 70 % of its opacity

/**
 * Move/Copy's handle: three arrows (X red, Y green, Z blue), three flat squares (drag two ways at once, tinted by the
 * axis they face), three turn dots on quarter arcs (turn about the axis of their colour) and the centre ball (drag in
 * the screen's plane). It sits at frame.o along frame.x / y / z and keeps its size on screen.
 * parts: which handles show {arrows, planes, rings, center}; pivot: drawn as the pivot being set (centre ball orange).
 * onDrag(h, v, info): h = {kind: 'axis' | 'plane' | 'ring' | 'center', axes: [k...]}, v = how far since the drag
 *   began: axis [d], plane [d1, d2] (along h.axes), ring [degrees], center [dx, dy, dz] (along the frame's axes); info
 *   has shift. The travel is the pointer's own: the command lands what it writes (1/16", whole degrees, Shift free).
 * onStart(h) / onEnd(h) bracket a drag.
 */
export class TriadManip {
  constructor(app, { frame, parts = {}, pivot = false, ghost = false, onStart, onDrag, onEnd }) {
    this.app = app;
    this.vp = app.vp;
    // a ghost: the faint handle Move/Copy shows following the cursor over a part before one is picked; it
    // cannot be grabbed
    this.ghost = !!ghost;
    // each part: true (all three), false, or the axes to show ([2]: only the one about / along Z)
    const which = (v) => (v === true ? [0, 1, 2] : Array.isArray(v) ? v : []);
    this.parts = { arrows: true, planes: true, rings: true, center: true, ...parts };
    this.pivot = pivot;
    this.onStart = onStart; this.onDrag = onDrag; this.onEnd = onEnd;
    this.group = new THREE.Group();
    this.group.renderOrder = 20;
    this.handles = []; // {kind, axes, meshes: [], mats: [], color}
    const mk = (geo, color, opacity = 0.95) => {
      const mat = new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, opacity, side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = 20;
      m.userData.manip = this;
      m.userData.opacity = opacity * (ghost ? 0.35 : 1);   // as built (the pivot look dims from it, and puts it back)
      mat.opacity = m.userData.opacity;
      return m;
    };
    const shaftG = new THREE.CylinderGeometry(1, 1, 1, 10), headG = new THREE.ConeGeometry(1, 1, 16), ballG = new THREE.SphereGeometry(1, 14, 10);
    const squareG = new THREE.PlaneGeometry(1, 1), arcG = new THREE.TorusGeometry(1, 0.035, 6, 24, Math.PI / 2);
    {
      for (const k of which(this.parts.arrows)) {
        const color = AXIS_HEX[k];
        const shaft = mk(shaftG, color), head = mk(headG, color);
        this.handles.push({ kind: 'axis', axes: [k], meshes: [shaft, head], color });
      }
    }
    {
      for (const k of which(this.parts.planes)) {
        // the square facing axis k spans the other two
        const color = AXIS_HEX[k];
        this.handles.push({ kind: 'plane', axes: [(k + 1) % 3, (k + 2) % 3], normal: k, meshes: [mk(squareG, color, 0.55)], color });
      }
    }
    {
      for (const k of which(this.parts.rings)) {
        const color = AXIS_HEX[k];
        const arc = mk(arcG, color, 0.8), dot = mk(ballG, color);
        this.handles.push({ kind: 'ring', axes: [k], meshes: [arc, dot], color });
      }
    }
    if (this.parts.center) this.handles.push({ kind: 'center', axes: [0, 1, 2], meshes: [mk(ballG, BALL)], color: BALL });
    for (const hd of this.handles) for (const m of hd.meshes) this.group.add(m);
    this.vp.groups.gizmo.add(this.group);
    this.hover = null;
    this.dragging = null;
    this.set(frame);
    this.setPivotLook(pivot);
    this._onView = () => this.update();
    this.vp.on('beforeRender', this._onView);
  }

  /** Move the handle (the command calls this as the part moves, or when the pivot is set). */
  set(frame) {
    const v = (a, d) => new THREE.Vector3(...(a || d));
    this.o = v(frame.o, [0, 0, 0]);
    this.ax = [v(frame.x, [1, 0, 0]).normalize(), v(frame.y, [0, 1, 0]).normalize(), v(frame.z, [0, 0, 1]).normalize()];
    this.update();
    this.vp.requestRender();
  }
  /** The pivot being set: the centre ball orange at full strength, the rest dimmed. */
  setPivotLook(on) {
    this.pivot = !!on;
    for (const hd of this.handles) {
      for (const m of hd.meshes) m.material.opacity = m.userData.opacity * (on && hd.kind !== 'center' ? PIVOT_DIM : 1);
    }
    this.update();
    this.vp.requestRender();
  }

  /** Sizes in world units for 1 pixel at the handle. */
  scale() { return this.vp.nav.worldPerPixel(this.o); }

  /** A point next to a handle (for the value box). */
  anchorPoint(h) {
    const s = this.scale(), A = this.ax;
    if (!h || h.kind === 'center') return this.o.clone();
    if (h.kind === 'axis') return this.o.clone().addScaledVector(A[h.axes[0]], 84 * s);
    if (h.kind === 'plane') return this.o.clone().addScaledVector(A[h.axes[0]], 34 * s).addScaledVector(A[h.axes[1]], 34 * s);
    const k = h.axes[0], b = A[(k + 1) % 3], c = A[(k + 2) % 3];
    return this.o.clone().addScaledVector(b, 52 * s * Math.SQRT1_2).addScaledVector(c, 52 * s * Math.SQRT1_2);
  }

  update() {
    const s = this.scale(), A = this.ax, o = this.o;
    const up = new THREE.Vector3(0, 1, 0);
    for (const hd of this.handles) {
      // the centre ball: orange while the pivot is set; else light grey (mid-tone on the light theme)
      if (hd.kind === 'center') hd.color = this.pivot ? ORANGE : this.vp.theme === 'light' ? BALL_ON_LIGHT : BALL;
      const hot = hd === this.hover || hd === this.dragging?.h;
      for (const m of hd.meshes) m.material.color.set(hot ? (hd.kind === 'center' && !this.pivot ? BLUE_HOT : hotOf(hd.color)) : hd.color);
      if (hd.kind === 'axis') {
        const d = A[hd.axes[0]], [shaft, head] = hd.meshes;
        const q = new THREE.Quaternion().setFromUnitVectors(up, d);
        const len = 58 * s, start = 9 * s;
        shaft.quaternion.copy(q); head.quaternion.copy(q);
        shaft.scale.set(1.7 * s, len - start, 1.7 * s);
        shaft.position.copy(o).addScaledVector(d, start + (len - start) / 2);
        head.scale.set(5.6 * s, 15 * s, 5.6 * s);
        head.position.copy(o).addScaledVector(d, len + 7.5 * s);
      } else if (hd.kind === 'plane') {
        const [i, j] = hd.axes, b = A[i], c = A[j], n = A[hd.normal];
        const m = hd.meshes[0];
        m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(b, c, n));
        m.scale.set(13 * s, 13 * s, 1);
        m.position.copy(o).addScaledVector(b, 26 * s).addScaledVector(c, 26 * s);
      } else if (hd.kind === 'ring') {
        const k = hd.axes[0], b = A[(k + 1) % 3], c = A[(k + 2) % 3];
        const [arc, dot] = hd.meshes, R = 52 * s;
        arc.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(b, c, A[k]));
        arc.scale.setScalar(R);
        arc.position.copy(o);
        dot.scale.setScalar(5.2 * s);
        dot.position.copy(o).addScaledVector(b, R * Math.SQRT1_2).addScaledVector(c, R * Math.SQRT1_2);
      } else {
        hd.meshes[0].scale.setScalar(5.5 * s);
        hd.meshes[0].position.copy(o);
      }
    }
  }

  /** The handle under the pointer (null: none). Drawn on top, so the nearest hit along the ray wins. */
  hitHandle(x, y) {
    if (this.ghost) return null;
    this.group.updateMatrixWorld(true);
    const rc = this.vp.raycaster(x, y);
    const meshes = this.handles.flatMap((hd) => hd.meshes);
    const hits = rc.intersectObjects(meshes, false);
    if (hits.length) return this.handles.find((hd) => hd.meshes.includes(hits[0].object)) || null;
    // the turn dots and the thin arcs are small: also take a press within 9 px of a dot
    for (const hd of this.handles) {
      if (hd.kind !== 'ring') continue;
      const p = this.vp.toScreen(hd.meshes[1].position);
      if (Math.hypot(p.x - x, p.y - y) < 9) return hd;
    }
    return null;
  }
  hit(x, y) { return !!this.hitHandle(x, y); }

  pointerDown(info) {
    const h = this.hitHandle(info.x, info.y);
    if (!h) return false;
    const st = { h, x0: info.x, y0: info.y, o: this.o.clone(), ax: this.ax.map((v) => v.clone()) };
    if (h.kind === 'plane') st.p0 = this.planeHit(info.x, info.y, st.o, st.ax[h.normal]);
    if (h.kind === 'ring') st.a0 = this.ringAngle(info.x, info.y, st, h.axes[0]);
    if (h.kind === 'center') st.p0 = this.vp.planePoint(info.x, info.y, st.o);
    this.dragging = st;
    this.onStart?.(h);
    this.update();
    this.vp.requestRender();
    return true;
  }

  planeHit(x, y, o, n) {
    const ray = this.vp.ray(x, y);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, o);
    const out = new THREE.Vector3();
    return ray.intersectPlane(plane, out) ? out : null;
  }
  ringAngle(x, y, st, k) {
    const b = st.ax[(k + 1) % 3], c = st.ax[(k + 2) % 3];
    const p = this.planeHit(x, y, st.o, st.ax[k]);
    if (!p) return null;
    const d = p.sub(st.o);
    return (Math.atan2(d.dot(c), d.dot(b)) * 180) / Math.PI;
  }

  pointerMove(info) {
    const st = this.dragging;
    if (!st) {
      const h = this.hitHandle(info.x, info.y);
      if (h !== this.hover) { this.hover = h; this.update(); this.vp.requestRender(); }
      return !!h;
    }
    const h = st.h;
    let v;
    if (h.kind === 'axis') {
      // the pointer's travel along the arrow as drawn on screen
      const d = st.ax[h.axes[0]];
      const a = this.vp.toScreen(st.o), b = this.vp.toScreen(st.o.clone().add(d));
      const sd = [b.x - a.x, b.y - a.y], sl = Math.hypot(sd[0], sd[1]);
      if (sl < 1e-6) return true;
      const dpx = ((info.x - st.x0) * sd[0] + (info.y - st.y0) * sd[1]) / sl;
      v = [dpx / sl];
    } else if (h.kind === 'plane') {
      const p = this.planeHit(info.x, info.y, st.o, st.ax[h.normal]);
      if (!p || !st.p0) return true;
      const d = p.sub(st.p0);
      v = [d.dot(st.ax[h.axes[0]]), d.dot(st.ax[h.axes[1]])];
    } else if (h.kind === 'ring') {
      const a = this.ringAngle(info.x, info.y, st, h.axes[0]);
      if (a === null || st.a0 === null) return true;
      let da = a - st.a0;
      // keep turning past +-180 smoothly
      const prev = st.last ?? 0;
      while (da - prev > 180) da -= 360;
      while (da - prev < -180) da += 360;
      st.last = da;
      v = [da];
    } else {
      const p = this.vp.planePoint(info.x, info.y, st.o);
      const d = p.sub(st.p0);
      v = st.ax.map((a) => d.dot(a));
    }
    this.onDrag?.(h, v, info);
    this.vp.requestRender();
    return true;
  }

  pointerUp() {
    if (!this.dragging) return false;
    const h = this.dragging.h;
    this.dragging = null;
    this.update();
    this.onEnd?.(h);
    this.vp.requestRender();
    return true;
  }

  dispose() {
    this.vp.off('beforeRender', this._onView);
    this.vp.groups.gizmo.remove(this.group);
    this.vp.disposeObject(this.group);
    this.vp.requestRender();
  }
}
