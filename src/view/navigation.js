// View navigation for a Z-up world.
// Camera orientation is kept as yaw/pitch/roll (constrained orbit) or a free quaternion (free orbit).
// Mouse schemes are the "Pan, Zoom, Orbit shortcuts" preference presets.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 0, 1);
const TAU = Math.PI * 2;
const EPS_PITCH = 1e-4;

/** Mouse/keyboard mappings per scheme. Each returns the nav action for a pointerdown, or null. */
export const NAV_SCHEMES = {
  standard: { label: 'Standard', orbit: 'Shift + Middle drag', pan: 'Middle drag', zoom: 'Wheel / Ctrl+Shift+Middle drag' },
  middle: { label: 'Middle-drag orbit', orbit: 'Middle drag', pan: 'Ctrl + Middle drag', zoom: 'Wheel / Shift+Middle drag' },
  fkeys: { label: 'Function keys', orbit: 'Shift+Middle drag or F4+Left', pan: 'Middle drag or F2+Left', zoom: 'Wheel / F3+Left' },
  alias: { label: 'Shift + Alt drag', orbit: 'Shift+Alt+Left', pan: 'Shift+Alt+Middle', zoom: 'Shift+Alt+Right / Wheel' },
  right: { label: 'Right-drag orbit', orbit: 'Right drag', pan: 'Middle drag', zoom: 'Wheel / Ctrl+Shift+Middle' },
  crah: { label: 'Artifact style (left orbit)', orbit: 'Left drag on empty space', pan: 'Right drag', zoom: 'Wheel' },
};

// Scheme values older settings saved; they open as the new ones.
const OLD_SCHEMES = { fusion: 'standard', solidworks: 'middle', inventor: 'fkeys', tinkercad: 'right' }; // older saves
export const normalizeScheme = (s) => OLD_SCHEMES[s] || s; // older saves
for (const [o, n] of Object.entries(OLD_SCHEMES)) Object.defineProperty(NAV_SCHEMES, o, { value: NAV_SCHEMES[n], enumerable: false }); // older saves

export function navActionFor(scheme, e, keys) {
  const b = e.button; // 0 left, 1 middle, 2 right
  const sh = e.shiftKey, ct = e.ctrlKey || e.metaKey, al = e.altKey;
  switch (normalizeScheme(scheme)) {
    case 'middle':
      if (b === 1 && ct) return 'pan';
      if (b === 1 && sh) return 'zoom';
      if (b === 1) return 'orbit';
      return null;
    case 'fkeys':
      if (b === 0 && keys.has('F4')) return 'orbit';
      if (b === 0 && keys.has('F2')) return 'pan';
      if (b === 0 && keys.has('F3')) return 'zoom';
      if (b === 1 && sh) return 'orbit';
      if (b === 1) return 'pan';
      return null;
    case 'alias':
      if (sh && al && b === 0) return 'orbit';
      if (sh && al && b === 1) return 'pan';
      if (sh && al && b === 2) return 'zoom';
      if (b === 1) return 'pan';
      return null;
    case 'right':
      if (b === 2) return 'orbit';
      if (b === 1 && ct && sh) return 'zoom';
      if (b === 1) return 'pan';
      return null;
    case 'crah':
      if (b === 2) return 'pan';
      if (b === 1) return sh ? 'orbit' : 'pan';
      if (b === 0 && e._emptySpace && !sh && !ct) return 'orbit-maybe';
      return null;
    case 'standard':
    default:
      if (b === 1 && ct && sh) return 'zoom';
      if (b === 1 && sh) return 'orbit';
      if (b === 1) return 'pan';
      return null;
  }
}

export class Navigator {
  constructor(vp) {
    this.vp = vp; // viewport: {persp, ortho, dom, width, height, raycastPoint(x,y), requestRender(), onViewChanged()}
    this.target = new THREE.Vector3(0, 0, 0);
    this.dist = 60;
    this.yaw = Math.PI / 4;
    this.pitch = Math.acos(1 / Math.sqrt(3));
    this.roll = 0;
    this.freeQuat = null; // when free orbit leaves the constrained manifold
    this.orthoNow = false;
    this.prefs = { scheme: 'standard', orbit: 'constrained', pivot: true, reverseZoom: false, camera: 'perspectiveOrtho', fov: 30, glide: false, animate: false };
    this.drag = null;
    this.keys = new Set();
    this.home = null;
    this._lastMiddle = 0;
    this._vel = null;
  }

  // ---------------------------------------------------------------- orientation
  quaternion() {
    if (this.freeQuat) return this.freeQuat.clone();
    const q = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch));
    if (this.roll) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.roll));
    return q;
  }
  forward() { return new THREE.Vector3(0, 0, -1).applyQuaternion(this.quaternion()); }

  /** Set orientation from a quaternion, converting to yaw/pitch/roll for constrained mode. */
  setQuaternion(q) {
    if (this.prefs.orbit === 'free') { this.freeQuat = q.clone().normalize(); return; }
    this.freeQuat = null;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const u = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const pitch = Math.acos(THREE.MathUtils.clamp(-f.z, -1, 1));
    let yaw, roll = 0;
    if (Math.sin(pitch) > 1e-6) {
      yaw = Math.atan2(-f.x, f.y);
      const q0 = new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch));
      const rq = q0.clone().invert().multiply(q);
      // rq is a rotation about local Z
      roll = 2 * Math.atan2(rq.z, rq.w);
      if (Math.abs(roll) < 1e-9) roll = 0;
    } else if (pitch < Math.PI / 2) {
      yaw = Math.atan2(-u.x, u.y);
    } else {
      yaw = Math.atan2(u.x, -u.y);
    }
    this.yaw = yaw; this.pitch = pitch; this.roll = roll;
  }

  /** Snap to a view: dir = unit vector target->camera, up = desired screen up. */
  setView(dir, up, opts = {}) {
    const d = new THREE.Vector3().copy(dir).normalize();
    const u = new THREE.Vector3().copy(up || UP).normalize();
    const m = new THREE.Matrix4().lookAt(d, new THREE.Vector3(0, 0, 0), u);
    const q = new THREE.Quaternion().setFromRotationMatrix(m);
    const from = this.quaternion();
    const wasFree = this.prefs.orbit;
    this.prefs.orbit = 'constrained';
    this.setQuaternion(q);
    this.prefs.orbit = wasFree;
    this.freeQuat = null;
    const isFace = opts.face ?? isAxisAligned(d);
    if (this.prefs.camera === 'perspectiveOrtho') this.orthoNow = isFace;
    else this.orthoNow = this.prefs.camera === 'orthographic';
    if (this.prefs.animate && !opts.instant) this._animateFrom(from);
    this.changed();
  }

  setHomeFromCurrent() { this.home = { q: this.quaternion(), target: this.target.clone(), dist: this.dist }; }

  goHome(fitFn) {
    if (this.home) {
      this.setQuaternion(this.home.q);
      this.target.copy(this.home.target);
      this.dist = this.home.dist;
      this.orthoNow = this.prefs.camera === 'orthographic';
      this.changed();
      return;
    }
    this.setView(new THREE.Vector3(1, -1, 1), UP, { face: false });
    fitFn?.();
  }

  rollView(deg) {
    if (this.freeQuat) {
      this.freeQuat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -deg * Math.PI / 180));
    } else if (this.pitch < 1e-4 || this.pitch > Math.PI - 1e-4) {
      // top/bottom: roll == yaw change
      this.yaw += (this.pitch < 1 ? -1 : 1) * deg * Math.PI / 180;
    } else {
      this.roll -= deg * Math.PI / 180;
    }
    this.changed();
  }

  // ---------------------------------------------------------------- camera sync
  applyToCameras() {
    const q = this.quaternion();
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const pos = this.target.clone().addScaledVector(f, -this.dist);
    const vp = this.vp;
    for (const cam of [vp.persp, vp.ortho]) {
      cam.position.copy(pos);
      cam.quaternion.copy(q);
      cam.up.set(0, 1, 0).applyQuaternion(q);
    }
    vp.persp.fov = this.prefs.fov;
    const halfH = this.dist * Math.tan((this.prefs.fov * Math.PI / 180) / 2);
    const aspect = vp.width / Math.max(1, vp.height);
    vp.ortho.left = -halfH * aspect; vp.ortho.right = halfH * aspect;
    vp.ortho.top = halfH; vp.ortho.bottom = -halfH;
    // clip range from the scene extent (tight range = good depth precision so edges stay on top of faces)
    const sc = vp.sceneSphere || { center: new THREE.Vector3(), radius: 50 };
    const reach = pos.distanceTo(sc.center) + sc.radius * 1.5 + 25;
    vp.persp.near = Math.max(Math.min(this.dist / 400, reach / 5000), 0.002);
    vp.persp.far = reach + this.dist;
    vp.ortho.near = -reach; vp.ortho.far = reach;
    vp.persp.aspect = aspect;
    vp.persp.updateProjectionMatrix();
    vp.ortho.updateProjectionMatrix();
    for (const cam of [vp.persp, vp.ortho]) cam.updateMatrixWorld(true);
  }
  get camera() {
    const ortho = this.prefs.camera === 'orthographic' || (this.prefs.camera === 'perspectiveOrtho' && this.orthoNow);
    return ortho ? this.vp.ortho : this.vp.persp;
  }
  get isOrtho() { return this.camera === this.vp.ortho; }

  changed() {
    this.applyToCameras();
    this.vp.onViewChanged?.();
    this.vp.requestRender();
  }

  /** World units per screen pixel at a point (depth along view). */
  worldPerPixel(point) {
    const h = Math.max(1, this.vp.height);
    if (this.isOrtho) return (this.vp.ortho.top - this.vp.ortho.bottom) / h;
    const cam = this.vp.persp;
    const depth = point ? Math.max(1e-6, point.clone().sub(cam.position).dot(this.forward())) : this.dist;
    return (2 * depth * Math.tan((cam.fov * Math.PI / 180) / 2)) / h;
  }

  // ---------------------------------------------------------------- operations
  orbit(dx, dy, pivot) {
    const speed = 0.0065;
    const qOld = this.quaternion();
    if (this.prefs.orbit === 'free') {
      const q = this.freeQuat ? this.freeQuat.clone() : qOld;
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const r1 = new THREE.Quaternion().setFromAxisAngle(up, -dx * speed);
      const r2 = new THREE.Quaternion().setFromAxisAngle(right, -dy * speed);
      this.freeQuat = r1.multiply(r2).multiply(q).normalize();
    } else {
      // absorb roll on side views (constrained orbit keeps Z up)
      if (this.roll) {
        if (this.pitch < 1e-3 || this.pitch > Math.PI - 1e-3) this.yaw += this.pitch < 1 ? this.roll : -this.roll;
        this.roll = 0;
      }
      this.freeQuat = null;
      this.yaw -= dx * speed;
      this.yaw = ((this.yaw % TAU) + TAU) % TAU;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * speed, EPS_PITCH, Math.PI - EPS_PITCH);
    }
    const qNew = this.quaternion();
    if (pivot) {
      const dq = qNew.clone().multiply(qOld.clone().invert());
      // camera position rotates about pivot; target too
      const fOld = new THREE.Vector3(0, 0, -1).applyQuaternion(qOld);
      const camPos = this.target.clone().addScaledVector(fOld, -this.dist);
      const newCam = camPos.sub(pivot).applyQuaternion(dq).add(pivot);
      const newTarget = this.target.clone().sub(pivot).applyQuaternion(dq).add(pivot);
      // keep dist; derive target from new cam pos along new forward
      const fNew = new THREE.Vector3(0, 0, -1).applyQuaternion(qNew);
      this.target.copy(newCam.clone().addScaledVector(fNew, this.dist));
      // drift correction: newTarget should equal that; use computed for stability
      void newTarget;
    }
    if (this.prefs.camera === 'perspectiveOrtho') this.orthoNow = false;
    this.changed();
  }

  pan(dx, dy, refPoint) {
    const wpp = this.worldPerPixel(refPoint);
    const q = this.quaternion();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    this.target.addScaledVector(right, -dx * wpp).addScaledVector(up, dy * wpp);
    this.changed();
  }

  /** Zoom by factor s (>1 zooms in) keeping `point` fixed on screen. */
  zoomAt(s, point) {
    s = THREE.MathUtils.clamp(s, 0.2, 5);
    const f = this.forward();
    if (!point) point = this.target.clone();
    if (this.isOrtho) {
      // shift target toward point in the view plane
      const d = point.clone().sub(this.target);
      const dPlane = d.clone().addScaledVector(f, -d.dot(f));
      this.target.addScaledVector(dPlane, 1 - 1 / s);
      this.dist = THREE.MathUtils.clamp(this.dist / s, 0.01, 1e6);
    } else {
      const cam = this.target.clone().addScaledVector(f, -this.dist);
      const newCam = point.clone().add(cam.clone().sub(point).multiplyScalar(1 / s));
      const newTarget = point.clone().add(this.target.clone().sub(point).multiplyScalar(1 / s));
      this.target.copy(newTarget);
      this.dist = THREE.MathUtils.clamp(newCam.distanceTo(newTarget), 0.01, 1e6);
    }
    this.changed();
  }

  /** Fit a bounding sphere. */
  fitSphere(center, radius) {
    if (!(radius > 0)) radius = 10;
    const fov = this.prefs.fov * Math.PI / 180;
    const aspect = this.vp.width / Math.max(1, this.vp.height);
    const fovMin = aspect < 1 ? 2 * Math.atan(Math.tan(fov / 2) * aspect) : fov;
    this.target.copy(center);
    this.dist = (radius * 1.08) / Math.sin(fovMin / 2);
    this.changed();
  }

  _animateFrom(qFrom) {
    // simple slerp animation of orientation only
    const qTo = this.quaternion();
    const t0 = performance.now();
    const dur = 260;
    const save = { yaw: this.yaw, pitch: this.pitch, roll: this.roll, free: this.freeQuat };
    this.freeQuat = qFrom.clone();
    const step = () => {
      const t = Math.min(1, (performance.now() - t0) / dur);
      const e = t * t * (3 - 2 * t);
      this.freeQuat = qFrom.clone().slerp(qTo, e);
      this.applyToCameras(); this.vp.requestRender();
      if (t < 1) requestAnimationFrame(step);
      else { this.freeQuat = save.free; this.yaw = save.yaw; this.pitch = save.pitch; this.roll = save.roll; this.changed(); }
    };
    requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------- pointer handling
  /** Returns true if this pointerdown starts a navigation drag. */
  pointerDown(e) {
    // double-click middle = fit
    if (e.button === 1) {
      // double-click of the wheel = fit: two quick middle CLICKS on the same spot (two quick pans are not)
      const now = performance.now();
      const c = this._lastMiddleClick;
      if (c && now - c.t < 350 && Math.hypot(e.clientX - c.x, e.clientY - c.y) < 6) {
        this._lastMiddleClick = null; this.vp.fitAll?.(); e.preventDefault(); return true;
      }
      this._middleDown = { t: now, x: e.clientX, y: e.clientY };
    }
    let act = navActionFor(this.prefs.scheme, e, this.keys);
    if (!act) return false;
    e.preventDefault();
    const rect = this.vp.dom.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    let pivot = null;
    if ((act === 'orbit' || act === 'orbit-maybe') && this.prefs.pivot) {
      pivot = this.vp.raycastPoint(x, y);
      if (pivot) this.vp.showPivot?.(pivot);
    }
    const ref = act === 'pan' ? this.vp.raycastPoint(x, y) : null;
    this.drag = { act, x0: x, y0: y, x, y, pivot, ref, moved: false, pointerId: e.pointerId, t: performance.now() };
    try { this.vp.dom.setPointerCapture(e.pointerId); } catch { /* */ }
    this._vel = null;
    return true;
  }

  pointerMove(e) {
    const d = this.drag;
    if (!d) return false;
    const rect = this.vp.dom.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const dx = x - d.x, dy = y - d.y;
    d.x = x; d.y = y;
    if (!d.moved && Math.hypot(x - d.x0, y - d.y0) < 3) return true;
    if (d.act === 'orbit-maybe') d.act = 'orbit';
    d.moved = true;
    if (d.act === 'orbit') { this.orbit(dx, dy, d.pivot); this._vel = { dx, dy, t: performance.now() }; }
    else if (d.act === 'pan') this.pan(dx, dy, d.ref);
    else if (d.act === 'zoom') this.zoomAt(Math.exp(-dy * 0.01), d.ref || null);
    return true;
  }

  pointerUp(e) {
    if (e.button === 1 && this._middleDown) {
      const m = this._middleDown;
      this._middleDown = null;
      const click = Math.hypot(e.clientX - m.x, e.clientY - m.y) < 4 && performance.now() - m.t < 400;
      this._lastMiddleClick = click ? { t: performance.now(), x: e.clientX, y: e.clientY } : null;
    }
    const d = this.drag;
    if (!d) return false;
    this.drag = null;
    try { this.vp.dom.releasePointerCapture(e.pointerId); } catch { /* */ }
    this.vp.hidePivot?.();
    if (d.act === 'orbit-maybe' && !d.moved) return false; // it was a click: let selection handle it
    if (this.prefs.glide && d.act === 'orbit' && this._vel && performance.now() - this._vel.t < 60) this._glide(d.pivot);
    return true;
  }

  _glide(pivot) {
    let { dx, dy } = this._vel;
    const step = () => {
      dx *= 0.9; dy *= 0.9;
      if (Math.hypot(dx, dy) < 0.15 || this.drag) return;
      this.orbit(dx, dy, pivot);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  wheel(e) {
    e.preventDefault();
    const rect = this.vp.dom.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    let delta = e.deltaY;
    if (e.deltaMode === 1) delta *= 33;
    if (this.prefs.reverseZoom) delta = -delta;
    const s = Math.exp(-delta * 0.0015);
    const p = this.vp.raycastPoint(x, y) || this.vp.planePoint(x, y, this.target);
    this.zoomAt(s, p);
  }

  keyDown(e) { this.keys.add(e.key); }
  keyUp(e) { this.keys.delete(e.key); }
}

export function isAxisAligned(d) {
  const a = [Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)];
  return a.some((v) => v > 0.99999);
}
