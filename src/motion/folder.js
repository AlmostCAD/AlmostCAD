// Fold view (#87, the motion work's second half): the sheet metal parts shown folding from their flat pattern (0,
// flat) to the part as modeled (1). A view setting like the exploded view's amount: never an undo step and not saved
// (a design always opens as modeled). The flat comes from the kernel (flatPattern: the blank the flat pattern, its DXF
// and the shop use), the folding from shop/fold.js (the press brake's own math): every bend opens by the same share
// and each part's stationary face (its flat pattern's) stays where it is. A command, a sketch, the flat pattern or
// another workspace shows the parts as modeled. A part that cannot be unfolded stays as it is (the panel says so).
//
//   folder.amount           0 (flat) .. 1 (as modeled); setAmount(t) at once, glide(t, ms) eased
//   folder.shown()          the amount on screen (1 while something else uses the model)
//   folder.blocked()        why the parts show as modeled right now (null when they can fold)
//   folder.parts()          the visible sheet metal bodies
//   folder.failed()         the parts whose flat could not be folded: [{ id, why }]
//   folder.idle()           resolves when the flats asked for are in and drawn (tests)
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { prepareFold, foldMesh } from '../shop/fold.js';
import { loopOf, loopPoints } from '../shop/pieces.js';

export const FOLD_CMD = 'motion.fold';
const GLIDE_MS = 900;
const PLAY_MS = 2600;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** A kernel flat pattern as shop/fold.js takes it (point loops; the stationary face at the flat frame's origin). */
export function foldFlatOf(fp) {
  return {
    outer: loopPoints(loopOf(fp.outer || [])), holes: (fp.holes || []).map((l) => loopPoints(loopOf(l))),
    bends: fp.bends || [], T: fp.rule?.T, stationary: null,
  };
}

/** The flat frame (o, x, y in the sheet, n out of its stationary face) as a 4x4 (three.js order), moved by `off`. */
export function frameElements(f, off = [0, 0, 0]) {
  const n = f.n || [0, 0, 1];
  return [f.x[0], f.x[1], f.x[2], 0, f.y[0], f.y[1], f.y[2], 0, n[0], n[1], n[2], 0, f.o[0] + off[0], f.o[1] + off[1], f.o[2] + off[2], 1];
}

export class Folder {
  constructor(app) {
    this.app = app;
    this.amount = 1;
    this.anim = null;
    this.models = new Map();   // bodyId -> { key (its mesh data), model, frame, angles, error, pending }
    this.drawn = new Map();    // bodyId -> { group, mesh, edges, res }
    const apply = () => this.apply();
    for (const ev of ['display', 'command', 'mode', 'workspace', 'docRestored', 'regen', 'explode', 'visibility']) app.on(ev, apply);
    app.on('docLoaded', () => { this.stopGlide(); this.amount = 1; this.models.clear(); this.apply(); });
  }

  blocked() {
    const app = this.app;
    if (app.workspace !== 'design') return 'Switch to the DESIGN workspace to see the parts fold.';
    if (app.mode === 'sketch') return 'Finish the sketch to see the parts fold.';
    if (app.mode === 'flat') return 'Finish the flat pattern to see the parts fold.';
    if (app.command) return 'Finish or cancel the open command to see the parts fold.';
    return null;
  }

  shown() { return this.blocked() ? 1 : this.amount; }

  /** The visible sheet metal bodies (hidden ones and other kinds stay as they are). */
  parts() {
    const vp = this.app.vp;
    return (this.app.bodyList || []).filter((b) => b.kind === 'sheet' && vp.bodies.get(b.id) && vp.bodies.get(b.id).visible !== false).map((b) => b.id);
  }

  failed() {
    const out = [];
    for (const id of this.parts()) { const m = this.models.get(id); if (m?.error && m.key === this.keyOf(id)) out.push({ id, why: m.error }); }
    return out;
  }

  keyOf(id) { return this.app.vp.bodies.get(id)?.data || null; }

  /** A part's flat, folded model and frame from the kernel (once per shape: a new shape asks again). */
  load(id) {
    const app = this.app;
    const key = this.keyOf(id);
    const have = this.models.get(id);
    if (have && have.key === key) return have.pending || Promise.resolve(have);
    const entry = { key, pending: null };
    this.models.set(id, entry);
    entry.pending = (async () => {
      try {
        const rec = app.doc.data.flatPatterns?.[app.flatKey(id)];
        const fp = await app.kernel.call('flatPattern', { index: app.doc.marker - 1, bodyId: id, stationary: rec?.stationary || null, mesh: false });
        entry.model = prepareFold(foldFlatOf(fp), { arcSteps: 8 });
        entry.frame = fp.frame;
        entry.angles = entry.model.bends.map((b) => b.angle);
        if (!entry.angles.length) entry.error = 'it has no bends';
      } catch (e) {
        entry.error = e.message || String(e);
      }
      entry.pending = null;
      return entry;
    })();
    return entry.pending;
  }

  /** Show the parts at the amount on screen: the folding meshes in place of the bodies (as modeled at 1). */
  apply() {
    const app = this.app, vp = app.vp;
    const t = this.shown();
    const ids = t < 1 - 1e-9 ? this.parts() : [];
    const show = new Set();
    for (const id of ids) {
      const m = this.models.get(id);
      if (!m || m.key !== this.keyOf(id)) {
        // asked once per shape: the next apply draws it (or leaves it as modeled when it cannot fold)
        this.load(id).then(() => { if (this.shown() < 1 - 1e-9) this.apply(); });
        continue;
      }
      if (m.pending || m.error) continue;
      this.draw(id, m, t);
      show.add(id);
    }
    for (const id of [...this.drawn.keys()]) if (!show.has(id)) this.drop(id);
    vp.setFoldHide?.(show);
    app.emit('fold', { amount: this.amount, shown: t, parts: this.parts().length, folding: show.size });
  }

  draw(id, m, t) {
    const vp = this.app.vp;
    const angles = m.angles.map((a) => a * t);
    let d = this.drawn.get(id);
    if (!d) {
      const res = foldMesh(m.model, angles, null);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(res.positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(res.normals, 3));
      const body = vp.bodies.get(id);
      const mat = Array.isArray(body.mesh.material) ? body.mesh.material[0] : body.mesh.material;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData = { foldOf: id };
      const eg = new LineSegmentsGeometry();
      eg.setPositions(res.edges);
      const edges = new LineSegments2(eg, vp.edgeMat);
      edges.renderOrder = 1;
      edges.userData = { foldOf: id, noPick: true };
      const group = new THREE.Group();
      group.matrixAutoUpdate = false;
      group.add(mesh, edges);
      vp.groups.fold.add(group);
      d = { group, mesh, edges, res };
      this.drawn.set(id, d);
    } else {
      foldMesh(m.model, angles, d.res);
      const g = d.mesh.geometry;
      g.attributes.position.needsUpdate = true;
      g.attributes.normal.needsUpdate = true;
      d.edges.geometry.setPositions(d.res.edges);
    }
    d.mesh.geometry.computeBoundingSphere();
    d.mesh.geometry.computeBoundingBox();
    d.mesh.visible = vp.visualStyle !== 'wireframe';
    d.edges.visible = vp.visualStyle !== 'shaded';
    // the flat frame in the world, moved by the exploded view as the body is
    d.group.matrix.fromArray(frameElements(m.frame, vp.bodyOffset(id)));
    d.group.matrixWorldNeedsUpdate = true;
    vp.markSceneDirty?.();
    vp.requestRender();
  }

  drop(id) {
    const d = this.drawn.get(id);
    if (!d) return;
    d.group.removeFromParent();
    // the material is the body's own (shared): only what the fold made goes
    d.mesh.geometry.dispose();
    d.edges.geometry.dispose();
    this.drawn.delete(id);
    this.app.vp.requestRender();
  }

  /** At once (0 flat .. 1 as modeled). A view setting: no undo step. */
  setAmount(t) {
    this.stopGlide();
    const v = clamp01(Number(t) || 0);
    if (v === this.amount) return;
    this.amount = v;
    this.apply();
  }

  /** Ease the amount to t (Flat / Folded, ms long); resolves true when it moved. A new change stops it. */
  glide(t, ms = GLIDE_MS) {
    this.stopGlide();
    const a = this.amount, b = clamp01(Number(t) || 0);
    if (Math.abs(a - b) < 1e-6) return Promise.resolve(false);
    return new Promise((resolve) => {
      const t0 = performance.now();
      const anim = { done: resolve, raf: 0 };
      this.anim = anim;
      const step = () => {
        if (this.anim !== anim) return;
        const k = Math.min(1, (performance.now() - t0) / ms);
        this.amount = k >= 1 ? b : a + (b - a) * ease(k);
        this.apply();
        if (k < 1) { anim.raf = requestAnimationFrame(step); return; }
        this.anim = null;
        resolve(true);
      };
      anim.raf = requestAnimationFrame(step);
    });
  }

  /** Fold Animation: the parts laid flat, then folded up to how they are modeled. */
  async play() {
    const why = this.blocked();
    if (why) return { played: false, why };
    if (!this.parts().length) return { played: false, why: 'There is no sheet metal part to fold: make one on the SHEET METAL tab.' };
    this.setAmount(0);
    await this.idle();
    await new Promise((r) => setTimeout(r, 300));
    await this.glide(1, PLAY_MS);
    return { played: true };
  }

  stopGlide() {
    const a = this.anim;
    if (!a) return;
    this.anim = null;
    cancelAnimationFrame(a.raf);
    a.done(false);
  }

  /** Resolves when the flats asked for are in (and drawn by the apply they start). */
  async idle() {
    for (let i = 0; i < 400; i++) {
      const pend = [...this.models.values()].filter((m) => m.pending).map((m) => m.pending);
      if (!pend.length) return;
      await Promise.all(pend);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
}
