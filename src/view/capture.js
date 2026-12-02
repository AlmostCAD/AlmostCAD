// Pictures of the model for pages made away from the screen — the build sheets, the automation snapshot: the viewport
// drawn at a given pixel size over a background, then put back as it was (the camera, the size, the groups left out of
// the picture, which bodies show) before the browser paints again, so the screen never shows the picture's set-up.
//
//   VIEWS                        the standard views: direction target -> camera and screen up (Z up, front looks along +Y)
//   capturePicture(vp, opts)     -> PNG data URL. opts: width, height (pixels); background (a colour, or [top, bottom]
//                                for a gradient; null: none, the picture is see-through where nothing is drawn); type
//                                ('image/png', 'image/jpeg' with quality 0..1, or 'pixels': the ImageData itself); hide (viewport groups left out — ONLY_BODIES leaves the bodies and the
//                                exploded view's trail lines); lineScale (edges and trail lines that much wider, for
//                                print); plain (draw in the plain look, Graphics Preset Performance, whatever the screen
//                                shows: pages to print); setup(vp) (turn the camera, show what the picture needs);
//                                restore() (put back what setup changed besides the camera, the size and which bodies
//                                show; it runs before the last frame is drawn)
//   captureSession(vp, opts)     pictures in a row at one size (a video's frames): frame(), end() (0.115.0)
//   turnTo(nav, view)            a standard view (name) or {dir, up}, at once
//   fitPoints(vp, points, margin)    frame the camera on model points, tight for the picture's proportions
//   shownCorners(vp, {homes})    the box corners of the bodies shown, where they are shown (homes: and where they sit)
import * as THREE from 'three';

export const VIEWS = {
  iso: { dir: [1, -1, 1], up: [0, 0, 1], face: false },
  front: { dir: [0, -1, 0], up: [0, 0, 1], face: true },
  back: { dir: [0, 1, 0], up: [0, 0, 1], face: true },
  right: { dir: [1, 0, 0], up: [0, 0, 1], face: true },
  left: { dir: [-1, 0, 0], up: [0, 0, 1], face: true },
  top: { dir: [0, 0, 1], up: [0, 1, 0], face: true },
  bottom: { dir: [0, 0, -1], up: [0, -1, 0], face: true },
};

/** Every viewport group but the bodies and the exploded view's trail lines: grid, origin, sketches, highlights... */
export const ONLY_BODIES = ['world', 'construct', 'sketch', 'overlay', 'preview', 'highlight', 'gizmo'];

/** Render size and pixel ratio; fat lines keep `lineScale` times their width in pixels. */
export function setRenderSize(vp, w, h, pr, lineScale = 1) {
  vp.renderer.setPixelRatio(pr);
  vp.width = w;
  vp.height = h;
  vp.renderer.setSize(w, h, false);
  for (const m of vp.lineMats) m.resolution.set(w / lineScale, h / lineScale);
  vp.nav.applyToCameras();
}

export function capturePicture(vp, { width, height, background = '#ffffff', hide = [], lineScale = 1, plain = false, setup, restore, type = 'image/png', quality = 0.92 } = {}) {
  const W = Math.max(16, Math.round(width)), H = Math.max(16, Math.round(height));
  const nav = vp.nav;
  const saved = {
    yaw: nav.yaw, pitch: nav.pitch, roll: nav.roll, free: nav.freeQuat ? nav.freeQuat.clone() : null,
    target: nav.target.clone(), dist: nav.dist, ortho: nav.orthoNow, w: vp.width, h: vp.height, pr: vp.renderer.getPixelRatio(),
  };
  const groups = hide.map((k) => vp.groups[k]).filter(Boolean).map((g) => [g, g.visible]);
  const shown = [...vp.bodies.values()].map((b) => [b.group, b.group.visible]);
  const look = plain && vp.realisticOn ? vp.look : null;
  try {
    if (look) vp.setLook({ preset: 'performance' }, { forMoment: true });
    for (const [g] of groups) g.visible = false;
    setRenderSize(vp, W, H, 1, lineScale);
    setup?.(vp);
    vp.markSceneDirty();
    vp.render();
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    if (Array.isArray(background)) {
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, background[0]);
      grad.addColorStop(1, background[1]);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
    } else if (background) {
      g.fillStyle = background;
      g.fillRect(0, 0, W, H);
    }
    g.drawImage(vp.dom, 0, 0, W, H, 0, 0, W, H);
    if (type === 'pixels') return g.getImageData(0, 0, W, H);   // RGBA pixels (Record Animation's frames)
    return type === 'image/jpeg' ? c.toDataURL('image/jpeg', quality) : c.toDataURL('image/png');
  } finally {
    for (const [g, v] of groups) g.visible = v;
    for (const [grp, v] of shown) grp.visible = v;
    restore?.();
    if (look) vp.setLook(look);
    setRenderSize(vp, saved.w, saved.h, saved.pr);
    nav.yaw = saved.yaw; nav.pitch = saved.pitch; nav.roll = saved.roll; nav.freeQuat = saved.free;
    nav.target.copy(saved.target); nav.dist = saved.dist; nav.orthoNow = saved.ortho;
    vp.markSceneDirty();
    nav.changed();
    vp.render();
  }
}

/**
 * 0.115.0 fix: pictures in a row (a video's frames) at one size. The viewport is set to the picture's size ONCE and put
 * back by end(): capturePicture sized it and put it back for every picture, and the resizes were three quarters of a
 * video's time (a 5 s 720p MP4: 480 resizes, 68 of its 92 s). While the frames are drawn the screen shows them, fitted
 * into the canvas's place (object-fit). opts: width, height, background, hide, lineScale as capturePicture's.
 *   frame('pixels') -> ImageData    frame('canvas') -> the 2D canvas holding the picture (a VideoFrame is made from it)
 *   end()           -> everything put back (the size, the camera, the groups and the bodies shown)
 */
export function captureSession(vp, { width, height, background = '#ffffff', hide = [], lineScale = 1 } = {}) {
  const W = Math.max(16, Math.round(width)), H = Math.max(16, Math.round(height));
  const nav = vp.nav;
  const saved = {
    yaw: nav.yaw, pitch: nav.pitch, roll: nav.roll, free: nav.freeQuat ? nav.freeQuat.clone() : null,
    target: nav.target.clone(), dist: nav.dist, ortho: nav.orthoNow, w: vp.width, h: vp.height, pr: vp.renderer.getPixelRatio(),
    fit: vp.dom.style.objectFit,
  };
  const groups = hide.map((k) => vp.groups[k]).filter(Boolean).map((g) => [g, g.visible]);
  const shown = [...vp.bodies.values()].map((b) => [b.group, b.group.visible]);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  // read back often: the 2D canvas kept in memory (one read of the GPU's picture a frame, not two)
  const g = c.getContext('2d', { willReadFrequently: true });
  const size = new THREE.Vector2();
  const fit = () => { vp.renderer.getSize(size); if (size.x !== W || size.y !== H || vp.renderer.getPixelRatio() !== 1) setRenderSize(vp, W, H, 1, lineScale); };
  setRenderSize(vp, W, H, 1, lineScale);
  vp.dom.style.objectFit = 'contain';
  let ended = false;
  return {
    width: W, height: H,
    frame(type = 'pixels') {
      for (const [gr] of groups) gr.visible = false;
      fit(); // (a layout change while the frames are drawn would have put the screen's size back)
      vp.markSceneDirty();
      vp.render();
      g.clearRect(0, 0, W, H);
      if (Array.isArray(background)) {
        const grad = g.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, background[0]);
        grad.addColorStop(1, background[1]);
        g.fillStyle = grad;
        g.fillRect(0, 0, W, H);
      } else if (background) {
        g.fillStyle = background;
        g.fillRect(0, 0, W, H);
      }
      g.drawImage(vp.dom, 0, 0, W, H, 0, 0, W, H);
      return type === 'canvas' ? c : g.getImageData(0, 0, W, H);
    },
    end() {
      if (ended) return;
      ended = true;
      for (const [gr, v] of groups) gr.visible = v;
      for (const [grp, v] of shown) grp.visible = v;
      vp.dom.style.objectFit = saved.fit;
      setRenderSize(vp, saved.w, saved.h, saved.pr);
      nav.yaw = saved.yaw; nav.pitch = saved.pitch; nav.roll = saved.roll; nav.freeQuat = saved.free;
      nav.target.copy(saved.target); nav.dist = saved.dist; nav.orthoNow = saved.ortho;
      vp.markSceneDirty();
      nav.changed();
      vp.render();
    },
  };
}

/** A standard view (VIEWS name) or {dir, up, face}, at once (no turning animation). */
export function turnTo(nav, view) {
  const v = typeof view === 'string' ? VIEWS[view] : view;
  if (!v) return;
  nav.setView(new THREE.Vector3(...v.dir), new THREE.Vector3(...(v.up || [0, 0, 1])), { face: v.face, instant: true });
}

/**
 * Frame the camera on model points (THREE.Vector3), as tight as the picture's proportions allow with `margin` (a
 * fraction of the half width / height) left around them. The view direction stays; the camera never goes inside them.
 */
export function fitPoints(vp, pts, margin = 0.05) {
  if (!pts.length) return;
  const nav = vp.nav;
  const sphere = new THREE.Box3().setFromPoints(pts).getBoundingSphere(new THREE.Sphere());
  const r = Math.max(sphere.radius, 0.25);
  nav.fitSphere(sphere.center, r);
  const tanHalf = Math.tan((nav.prefs.fov * Math.PI) / 360);
  const v = new THREE.Vector3();
  for (let it = 0; it < 8; it++) {
    nav.applyToCameras();
    const cam = nav.camera;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) {
      v.copy(p).project(cam);
      if (v.x < x0) x0 = v.x;
      if (v.x > x1) x1 = v.x;
      if (v.y < y0) y0 = v.y;
      if (v.y > y1) y1 = v.y;
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const need = Math.max((x1 - x0) / 2, (y1 - y0) / 2) / (1 - margin);
    if (!(need > 1e-9) || !Number.isFinite(need)) break;
    const q = nav.quaternion();
    const halfH = nav.dist * tanHalf, halfW = halfH * (vp.width / Math.max(1, vp.height));
    nav.target.addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(q), cx * halfW);
    nav.target.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(q), cy * halfH);
    nav.dist = Math.max(nav.dist * need, nav.isOrtho ? 1e-3 : r * 1.05);
    if (Math.abs(need - 1) < 0.002 && Math.abs(cx) < 0.002 && Math.abs(cy) < 0.002) break;
  }
  nav.applyToCameras();
}

/** The 8 box corners of every body shown, where it is shown; `homes` adds where the moved ones sit (trail lines start there). */
export function shownCorners(vp, { homes = false } = {}) {
  const pts = [];
  const add = (bb, o) => {
    for (let i = 0; i < 8; i++) {
      pts.push(new THREE.Vector3((i & 1 ? bb.max.x : bb.min.x) + o[0], (i & 2 ? bb.max.y : bb.min.y) + o[1], (i & 4 ? bb.max.z : bb.min.z) + o[2]));
    }
  };
  for (const b of vp.bodies.values()) {
    const bb = b.mesh.geometry.boundingBox;
    if (!b.group.visible || !bb) continue;
    const o = vp.bodyOffset(b.id);
    add(bb, o);
    if (homes && (o[0] || o[1] || o[2])) add(bb, [0, 0, 0]);
  }
  return pts;
}
