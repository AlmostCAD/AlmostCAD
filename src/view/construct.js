// Origin planes/axes and construction planes/axes display (pickable).
import * as THREE from 'three';

const PLANE_COLOR = 0xf5a623;
export const AXIS_COLORS = { X: 0xe0533f, Y: 0x3aa655, Z: 0x2f8fd8 };

export class ConstructLayer {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.group.name = 'construct-layer';
    app.vp.groups.construct.add(this.group);
    this._force = 0;
    this.labels = [];
  }
  force(on) { this._force += on ? 1 : -1; if (this._force < 0) this._force = 0; this.rebuild(); }
  get forced() { return this._force > 0; }

  size() {
    const box = this.app.vp.contentBox(false);
    if (box.isEmpty()) return 6;
    const s = box.getSize(new THREE.Vector3());
    return Math.max(4, Math.max(s.x, s.y, s.z) * 0.6);
  }

  rebuild() {
    const vp = this.app.vp;
    for (const c of [...this.group.children]) { this.group.remove(c); vp.disposeObject(c); }
    for (const l of this.labels) l.remove();
    this.labels = [];
    const doc = this.app.doc;
    // a command that picks origin planes / axes (Create Sketch, Rotate...) shows the active component's origin; the top level's while no component is active (or when its own eye is on)
    const act = doc.activeComp && this.app.compById?.(doc.activeComp) ? doc.activeComp : null;
    const showOrigin = doc.data.originVisible || (this.forced && !act);
    const S = this.size();
    if (showOrigin) {
      const planes = {
        XY: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0] },
        XZ: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1] },
        YZ: { o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1] },
      };
      for (const [name, fr] of Object.entries(planes)) {
        if (doc.data.planeVis?.[`origin:${name}`] === false && !this.forced) continue;
        this.group.add(this.planeMesh(fr, S, { kind: 'plane', ref: { kind: 'origin', name } }, name));
      }
      for (const name of ['X', 'Y', 'Z']) {
        const d = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }[name];
        const pts = [-d[0] * S, -d[1] * S, -d[2] * S, d[0] * S, d[1] * S, d[2] * S];
        const l = vp.fatLines(pts, AXIS_COLORS[name], 2, { renderOrder: 4 });
        l.userData.pick = { kind: 'axis', ref: { kind: 'origin', name } };
        this.group.add(l);
      }
      const op = new THREE.Mesh(new THREE.SphereGeometry(S * 0.012, 12, 8), new THREE.MeshBasicMaterial({ color: 0xf5a623 }));
      op.userData.pick = { kind: 'point', ref: { kind: 'origin', name: 'O' }, p: [0, 0, 0] };
      op.userData.noFit = true;
      this.group.add(op);
    }
    // a component's own origin (shown from its Origin folder in the browser), where the component is now
    for (const c of this.app.components?.() || []) {
      const picking = this.forced && c.id === act;
      if ((!doc.data.comps?.[c.id]?.originVisible && !picking) || !this.app.compShown(c.id)) continue;
      this.compOrigin(c, S, picking);
    }
    // construction planes / axes from the timeline (those of a hidden component hide with it)
    const vis = doc.data.planeVis || {};
    const shown = (f) => !this.app.compShown || this.app.compShown(this.app.compOfFeature(f));
    for (const [id, fr] of this.app.regen.planes || []) {
      if (vis[id] === false) continue;
      const f = doc.feature(id);
      if (!f || f.suppressed || !shown(f)) continue;
      this.group.add(this.planeMesh({ o: fr.o, x: fr.x, y: fr.y }, S * 0.55, { kind: 'plane', ref: { kind: 'cplane', id } }, f.name, true));
    }
    for (const [id, ax] of this.app.regen.axes || []) {
      if (vis[id] === false) continue;
      const f = doc.feature(id);
      if (!f || f.suppressed || !shown(f)) continue;
      const d = ax.d, o = ax.o, L = S * 0.6;
      const l = vp.fatLines([o[0] - d[0] * L, o[1] - d[1] * L, o[2] - d[2] * L, o[0] + d[0] * L, o[1] + d[1] * L, o[2] + d[2] * L], 0xf5a623, 2, { dashed: true, dashSize: S * 0.03, gapSize: S * 0.015 });
      l.computeLineDistances();
      l.userData.pick = { kind: 'axis', ref: { kind: 'caxis', id } };
      this.group.add(l);
    }
    // --- 0.113.0 c113p --- construction points: an orange dot each, picked as the origin point is
    for (const [id, p] of this.app.regen.points || []) {
      if (vis[id] === false) continue;
      const f = doc.feature(id);
      if (!f || f.suppressed || !shown(f)) continue;
      const m = new THREE.Mesh(new THREE.SphereGeometry(S * 0.012, 12, 8), new THREE.MeshBasicMaterial({ color: PLANE_COLOR }));
      m.position.set(...p);
      m.userData.pick = { kind: 'point', ref: { kind: 'cpoint', id }, p: p.slice() };
      m.userData.noFit = true;
      this.group.add(m);
    }
    // --- end 0.113.0 c113p ---
    vp.requestRender();
  }

  /** A component's origin planes, axes and point (picks carry the component), moved by its placement. */
  compOrigin(c, S, picking = false) {
    const vp = this.app.vp, m = c.m;
    const pt = (p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
    const dir = (d) => [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]];
    const o = pt([0, 0, 0]);
    const planes = { XY: [[1, 0, 0], [0, 1, 0]], XZ: [[1, 0, 0], [0, 0, 1]], YZ: [[0, 1, 0], [0, 0, 1]] };
    for (const [name, [x, y]] of Object.entries(planes)) {
      // a plane hidden in the browser (Origin > XY...) stays hidden unless a command is picking planes
      if (this.app.doc.data.planeVis?.[`origin:${name}@${c.id}`] === false && !picking) continue;
      this.group.add(this.planeMesh({ o, x: dir(x), y: dir(y) }, S, { kind: 'plane', ref: { kind: 'origin', name, comp: c.id } }, name));
    }
    for (const name of ['X', 'Y', 'Z']) {
      const d = dir({ X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }[name]);
      const l = vp.fatLines([o[0] - d[0] * S, o[1] - d[1] * S, o[2] - d[2] * S, o[0] + d[0] * S, o[1] + d[1] * S, o[2] + d[2] * S], AXIS_COLORS[name], 2, { renderOrder: 4 });
      l.userData.pick = { kind: 'axis', ref: { kind: 'origin', name, comp: c.id } };
      this.group.add(l);
    }
    const op = new THREE.Mesh(new THREE.SphereGeometry(S * 0.012, 12, 8), new THREE.MeshBasicMaterial({ color: PLANE_COLOR }));
    op.position.set(...o);
    op.userData.pick = { kind: 'point', ref: { kind: 'origin', name: 'O', comp: c.id }, p: o };
    op.userData.noFit = true;
    this.group.add(op);
  }

  planeMesh(fr, S, pick, label, centered = false) {
    const vp = this.app.vp;
    const x = new THREE.Vector3(...fr.x), y = new THREE.Vector3(...fr.y), o = new THREE.Vector3(...fr.o);
    const n = new THREE.Vector3().crossVectors(x, y);
    const g = new THREE.PlaneGeometry(S, S);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: PLANE_COLOR, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    const mat = new THREE.Matrix4().makeBasis(x, y, n);
    m.quaternion.setFromRotationMatrix(mat);
    const c = centered ? o : o.clone().addScaledVector(x, S / 2).addScaledVector(y, S / 2);
    m.position.copy(c);
    m.renderOrder = 2;
    m.userData.pick = pick;
    const group = new THREE.Group();
    group.add(m);
    const half = S / 2;
    const corners = [[-half, -half], [half, -half], [half, half], [-half, half]].map(([a, b]) => c.clone().addScaledVector(x, a).addScaledVector(y, b));
    const segs = [];
    for (let i = 0; i < 4; i++) { const a = corners[i], b = corners[(i + 1) % 4]; segs.push(a.x, a.y, a.z, b.x, b.y, b.z); }
    const edge = vp.fatLines(segs, 0xd98a14, 1.2, { opacity: 0.8 });
    edge.userData.noPick = true;
    group.add(edge);
    if (label) {
      const el = document.createElement('div');
      el.className = 'plane-lbl';
      el.textContent = label;
      const p = c.clone().addScaledVector(x, half * 0.82).addScaledVector(y, half * 0.88);
      this.labels.push(vp.addLabel(el, p));
    }
    return group;
  }
}
