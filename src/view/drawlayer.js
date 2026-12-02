// A tool's drawing overlay: the lines and round marks a tool shows while it runs (the first click, the line to the
// pointer, the snap point). One group per tool, cleared and drawn again at every pointer move, taken down with the
// tool. (0.106.0: lifted out of TAKEOFF's MODIFY, src/takeoff/modify.js, so BUILDING draws its walls the same way.)
//
//   const draw = new DrawLayer(vp, vp.groups.takeoff, { name: 'takeoff-draw' });
//   draw.clear(); draw.mark(p); draw.line([a, b], { marks: false, color: SNAP_COLOR });   // points are [x, y, z] inches
//   draw.dispose();                                                                      // when the tool's owner goes
//   draw.cue(cue, to3, { unitsPerPx, ink, words })   (0.108.0) the drawing cue of src/core/linecue.js: its labels go with clear()
import * as THREE from 'three';
import { COLORS } from './viewport.js';
import { addCue3d } from './linecue3d.js';

export class DrawLayer {
  /**
   * @param {object} vp     the viewport (requestRender, nav.worldPerPixel)
   * @param {THREE.Object3D} parent  the viewport group the layer's group hangs in
   * @param {{name?: string, color?: number}} [o]
   */
  constructor(vp, parent, { name = 'tool-draw', color = null } = {}) {
    this.vp = vp;
    this.parent = parent;
    this.color = color;
    this.group = new THREE.Group();
    this.group.name = name;
    parent.add(this.group);
  }

  /** Everything drawn is taken away (its geometry and materials freed). */
  clear() {
    this.cueShown?.remove();
    this.cueShown = null;
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      // a fat line's material is the viewport's to let go of (it keeps them for the resolution)
      if (c.material?.isLineMaterial) this.vp.disposeObject(c);
      else { c.geometry?.dispose(); c.material?.dispose(); }
    }
    this.vp.requestRender();
  }

  /**
   * (0.108.0) The drawing cue of a line (src/core/linecue.js lineCue): its lines in this layer, its symbol and words as
   * labels that go with the next clear(). `to3([x, y])` -> the 3D point.
   */
  cue(cue, to3, opts = {}) {
    this.cueShown?.remove();
    this.cueShown = addCue3d(this.vp, this.group, cue, to3, opts);
    return this.cueShown;
  }

  /**
   * A line through `pts`; a round mark on each point unless `marks: false`; `color` instead of the selection blue; `width` in
   * pixels above 1 draws it fat (0.108.0: a leg in the cue's red / green reads over the tool's wide ghost, not as a hairline in it).
   */
  line(pts, { marks = true, color = null, width = 1 } = {}) {
    const c = color ?? this.color ?? COLORS.selFace;
    let l;
    if (width > 1 && pts.length > 1) {
      const pos = [];
      for (let i = 1; i < pts.length; i++) pos.push(...pts[i - 1], ...pts[i]);
      l = this.vp.fatLines(pos, c, width, { depthTest: false, renderOrder: 30 });
    } else {
      const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p)));
      l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: c, depthTest: false, transparent: true }));
    }
    l.renderOrder = 30;
    l.userData.noPick = true;
    this.group.add(l);
    if (marks) for (const p of pts) this.mark(p);
    this.vp.requestRender();
  }

  /** A round mark four pixels in radius at `p`. */
  mark(p) {
    const s = this.vp.nav.worldPerPixel(new THREE.Vector3(...p)) * 4;
    const m = new THREE.Mesh(new THREE.SphereGeometry(s, 10, 8), new THREE.MeshBasicMaterial({ color: this.color ?? COLORS.selFace, depthTest: false, transparent: true }));
    m.position.set(...p);
    m.renderOrder = 31;
    m.userData.noPick = true;
    this.group.add(m);
    this.vp.requestRender();
  }

  /** The layer goes: cleared and taken out of its parent. */
  dispose() {
    this.clear();
    this.parent.remove(this.group);
  }
}
