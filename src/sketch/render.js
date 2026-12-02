// Drawing sketches in the 3D viewport (model mode: all visible sketches; sketch mode: the editor
// draws its own sketch with points/glyphs via the same helpers).
import * as THREE from 'three';
import { curvePolyline, isCurve, curvePolylines } from './model.js';
import { textProfileGroup } from './textshape.js';
import { regionTriangles, findRegionAt } from './profiles.js';

export function sketchColors(theme) {
  const dark = theme !== 'light';
  return {
    full: dark ? 0xe9eef3 : 0x1b1f23,
    free: dark ? 0x52a8ff : 0x1565c0,
    cons: 0xf08a24,
    ref: dark ? 0xc77dff : 0x8e44ad,
    sel: dark ? 0x3fe0ff : 0x0a8cff,
    hover: dark ? 0x9fdcff : 0x4fb3ff,
    conflict: 0xe0533f,
    profile: 0xffb15c,
    profileSel: 0x2f8fd8,
    point: dark ? 0xe9eef3 : 0x1b1f23,
    dim: dark ? 0xffd27a : 0x1d2833,
    faded: dark ? 0x8496a8 : 0x8a96a3,
  };
}

/** Matrix placing sketch-local coordinates (x,y,0) into the world for a frame. */
export function frameMatrix(fr, lift = 0) {
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...fr.x), new THREE.Vector3(...fr.y), new THREE.Vector3(...fr.n));
  m.setPosition(new THREE.Vector3(fr.o[0] + fr.n[0] * lift, fr.o[1] + fr.n[1] * lift, fr.o[2] + fr.n[2] * lift));
  return m;
}

/** Segment-pair positions for a polyline in local coords. */
export function polyToSegs(pts, z = 0) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) out.push(pts[i][0], pts[i][1], z, pts[i + 1][0], pts[i + 1][1], z);
  return out;
}

/** Fill mesh for a region (in sketch-local coordinates). */
export function regionMesh(region, color, opacity) {
  const tri = regionTriangles(region);
  const pos = new Float32Array((tri.length / 2) * 3);
  for (let i = 0, j = 0; i < tri.length; i += 2, j += 3) { pos[j] = tri[i]; pos[j + 1] = tri[i + 1]; pos[j + 2] = 0; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  m.renderOrder = 3;
  return m;
}

/** Model-mode renderer for all visible sketches. */
export class SketchLayer {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.group.name = 'sketch-layer';
    app.vp.groups.sketch.add(this.group);
    this.hoverRegion = null;
  }

  rebuild() {
    const app = this.app, vp = app.vp;
    for (const c of [...this.group.children]) { this.group.remove(c); vp.disposeObject(c); }
    const colors = sketchColors(app.theme);
    const doc = app.doc;
    for (const f of doc.activeFeatures()) {
      if (f.type !== 'sketch' || f.suppressed) continue;
      if (app.sketch && app.sketch.feature.id === f.id) continue;
      const visible = app.sketchShown ? app.sketchShown(f) : doc.data.sketchVis[f.id] !== false;
      if (!visible) continue;
      const sd = app.regen.sketches.get(f.id);
      if (!sd) continue;
      const g = new THREE.Group();
      g.matrixAutoUpdate = false;
      g.matrix.copy(frameMatrix(sd.frame, this.lift()));
      g.userData = { sketchId: f.id };
      const solid = [], cons = [], refs = [];
      const status = sd.solve?.status;
      const full = [], free = [];
      for (const [id, e] of Object.entries(f.sk.ents)) {
        if (!isCurve(e)) continue;
        const seg = curvePolylines(f.sk, id, 64).flatMap((pl) => polyToSegs(pl));
        if (e.cons) cons.push(...seg);
        else if (e.ref || pointsRef(f.sk, e)) refs.push(...seg);
        else if (status?.get(id) === 'full') full.push(...seg);
        else free.push(...seg);
        solid.push(...seg);
      }
      const dim = app.mode === 'sketch' ? 0.45 : 1;
      if (full.length) g.add(vp.fatLines(full, colors.full, 1.6, { opacity: dim }));
      if (free.length) g.add(vp.fatLines(free, colors.free, 1.6, { opacity: dim }));
      if (refs.length) g.add(vp.fatLines(refs, colors.ref, 1.6, { opacity: dim }));
      if (cons.length) g.add(vp.fatLines(cons, colors.cons, 1.3, { dashed: true, dashSize: 0.12, gapSize: 0.08, opacity: dim * 0.9 }));
      // selected / hovered profiles
      for (const s of app.selection) {
        if (s.kind === 'profile' && s.sketch === f.id) {
          const reg = sd.regions.find((r) => r.key === s.key);
          if (reg) g.add(regionMesh(reg, colors.profileSel, 0.38));
        }
      }
      if (this.hoverRegion && this.hoverRegion.sketch === f.id) {
        const reg = sd.regions.find((r) => r.key === this.hoverRegion.key);
        if (reg) g.add(regionMesh(reg, colors.profile, 0.42));
      }
      this.group.add(g);
    }
    vp.markSceneDirty();
  }

  lift() {
    return this.app.vp.nav.dist * 1e-5;
  }

  /** Pick a sketch profile region under the cursor (visible sketches, model mode). */
  pickProfile(x, y, onlySketch = null) {
    const app = this.app;
    // sketches put aside (RENDER, the flat pattern) are not there to pick
    if (!app.vp.groups.sketch.visible) return null;
    let best = null;
    for (const f of app.doc.activeFeatures()) {
      if (f.type !== 'sketch' || f.suppressed) continue;
      if (onlySketch && f.id !== onlySketch) continue;
      const vis = (app.sketchShown ? app.sketchShown(f) : app.doc.data.sketchVis[f.id] !== false) || (app.sketch && app.sketch.feature.id === f.id);
      if (!vis) continue;
      const sd = app.regen.sketches.get(f.id);
      if (!sd || !sd.regions.length) continue;
      const hit = app.vp.framePoint(x, y, sd.frame);
      if (!hit) continue;
      const d = hit.clone().sub(new THREE.Vector3(...sd.frame.o));
      const uv = [d.dot(new THREE.Vector3(...sd.frame.x)), d.dot(new THREE.Vector3(...sd.frame.y))];
      const reg = findRegionAt(sd.regions, uv);
      if (!reg) continue;
      const dist = hit.distanceTo(app.vp.nav.camera.position);
      if (!best || dist < best.dist) {
        best = { kind: 'profile', sketch: f.id, key: reg.key, sample: reg.sample, dist, area: reg.area };
        // (0.113.0) a letter of a text: the whole text comes with it
        const grp = textProfileGroup(f.sk, sd.regions, reg);
        if (grp && grp.length > 1) best.group = grp.map((r) => ({ kind: 'profile', sketch: f.id, key: r.key, sample: r.sample, area: r.area }));
      }
    }
    return best;
  }

  /** Pick a sketch curve (for axes / paths) in model mode. */
  pickCurve(x, y, types = null) {
    const app = this.app, vp = app.vp;
    if (!vp.groups.sketch.visible) return null;
    let best = null;
    for (const f of app.doc.activeFeatures()) {
      if (f.type !== 'sketch' || f.suppressed) continue;
      const vis = (app.sketchShown ? app.sketchShown(f) : app.doc.data.sketchVis[f.id] !== false) || (app.sketch && app.sketch.feature.id === f.id);
      if (!vis) continue;
      const sd = app.regen.sketches.get(f.id);
      if (!sd) continue;
      const M = frameMatrix(sd.frame);
      for (const [id, e] of Object.entries(f.sk.ents)) {
        if (!isCurve(e)) continue;
        if (types && !types.includes(e.t)) continue;
        const pts = curvePolyline(f.sk, id, 48);
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = vp.toScreen(new THREE.Vector3(pts[i][0], pts[i][1], 0).applyMatrix4(M));
          const b = vp.toScreen(new THREE.Vector3(pts[i + 1][0], pts[i + 1][1], 0).applyMatrix4(M));
          const dx = b.x - a.x, dy = b.y - a.y;
          const L = dx * dx + dy * dy;
          const t = L ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L)) : 0;
          const d = Math.hypot(a.x + dx * t - x, a.y + dy * t - y);
          if (d < 7 && (!best || d < best.px)) best = { kind: 'sketchCurve', sketch: f.id, id, t: e.t, px: d, key: `${f.id}:${id}` };
        }
      }
    }
    return best;
  }
}

function pointsRef(sk, e) {
  if (e.t === 'line') return sk.ents[e.p1]?.ref && sk.ents[e.p2]?.ref;
  return false;
}
