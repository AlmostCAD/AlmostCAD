// (0.113.0) CONSTRUCT > Tangent Plane, Plane Along Path, Plane Through Two Edges, Point at Vertex, Point Through Two
// Edges, Point at Center of Circle/Sphere/Torus, Point at Edge and Plane, Axis Perpendicular at Point. Planes and
// axes join the ones before them; points are shown and picked as the origin point is (sketches project them, Move's
// Point to Point, Sphere and Torus, Axis Perpendicular at Point and Plane Through Three Points take them).
// Kernel: kernel/features/construct2.js; payloads: doc/resolve113.js.
import { FeatureCommand, restorePicks, restoreStored, storedRef } from './feature.js';
import { planeItem } from './construct.js';
import { axisRef, axisRefQuick, axisItem } from './solid.js';
import { planeQuick, planeFull, pathQuick, pathFull, restorePath, pointQuick, pointFull, pointItemOf } from './patterns113.js';

class ConstructCmd extends FeatureCommand {
  async start() { this.app.constructLayer.force(true); await super.start(); }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); this.app.constructLayer.rebuild(); }
}
const topoQuick = (it, kind) => (it.sig ? storedRef(it) : { kind, body: it.bodyId, index: it.i });
const topoFull = async (cmd, it, kind) => (it.sig ? storedRef(it) : await cmd.app.refFor(it, cmd.index() - 1));
const faceRestore = (cmd, sel, r) => restorePicks(cmd, sel, r ? [r] : [], { toItem: (x) => ({ ...x, kind: 'face', bodyId: x.body }) });
/** A straight edge, an axis or a sketch line: the edge as a plain pick (it follows its body by name), the others as axes. */
const lineQuick = (it) => (it.kind === 'edge' ? topoQuick(it, 'edge') : axisRefQuick(it));
const lineFull = async (cmd, it) => (it.kind === 'edge' ? topoFull(cmd, it, 'edge') : axisRef(cmd.app, it, cmd.index() - 1));
const lineItem = (r) => (r?.kind === 'edge' && r.sig ? [{ ...r, kind: 'edge', bodyId: r.body }] : axisItem(r));
const LINE_FILTER = new Set(['edge', 'axis', 'sketchLine']);

// ------------------------------------------------------------------ planes
export class TangentPlaneCmd extends ConstructCmd {
  async build(d, f) {
    this.face = d.selection('face', 'Face', { filter: new Set(['face']), prompt: 'Select a cylindrical or conical face' });
    this.ang = d.value('angle', 'Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '0 deg') });
    this.ref = d.selection('ref', 'Reference Plane', { filter: new Set(['plane', 'face']), prompt: 'Optional plane the angle is measured from', min: 0 });
    if (f) { await faceRestore(this, this.face, f.face); if (f.ref) await restoreStored(this, this.ref, f.ref, planeItem); }
  }
  docForm() {
    const it = this.face.items[0];
    if (!it) return null;
    return { id: this.editing?.id || '__preview', type: 'cplane', mode: 'tangent', face: topoQuick(it, 'face'), angleParam: this.ang.value, ref: this.ref.items.length ? planeQuick(this.ref.items[0]) : null };
  }
  async fill(f, doc) {
    f.mode = 'tangent';
    f.face = await topoFull(this, this.face.items[0], 'face');
    f.ref = this.ref.items.length ? await planeFull(this.app, this.ref.items[0], this.index() - 1) : null;
    this.param(f, doc, 'angleParam', this.ang, 'angle', 'Plane angle');
  }
}

export const ALONG_TYPES = [{ value: 'proportion', label: 'Proportional' }, { value: 'distance', label: 'Physical' }];
export class PathPlaneCmd extends ConstructCmd {
  async build(d, f) {
    this.path = d.selection('path', 'Path', { filter: new Set(['sketchCurve', 'edge']), multi: true, prompt: 'Select the path (sketch curves or edges)' });
    this.type = d.dropdown('atType', 'Distance Type', ALONG_TYPES, f?.atType || 'proportion');
    const phys = f?.atType === 'distance';
    // Proportional takes a plain number, Physical a length: a box each, the one the type takes shown
    this.at = d.value('at', 'Distance', { kind: 'scalar', expr: phys ? '0.5' : this.exprOf(f, 'atParam', '0.5') });
    this.atLen = d.value('atLength', 'Distance', { kind: 'length', expr: phys ? this.exprOf(f, 'atParam', '6 in') : '6 in' });
    d.info('Proportional: 0 at the start of the path, 1 at its end. Physical: a length from its start.');
    if (f) await restorePath(this, this.path, f);
    d.onChange(() => this.layout());
    this.layout();
  }
  layout() { const p = this.type.value === 'distance'; this.dlg.show('at', !p); this.dlg.show('atLength', p); this.dlg.refresh(); }
  get atInput() { return this.type.value === 'distance' ? this.atLen : this.at; }
  problem() {
    const v = this.at?.value;
    if (this.type?.value === 'proportion' && Number.isFinite(v) && (v < 0 || v > 1)) return 'A proportional distance runs from 0 (the start of the path) to 1 (its end)';
    return null;
  }
  docForm() {
    if (!this.path.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'cplane', mode: 'path', ...pathQuick(this.path.items), atType: this.type.value, atParam: this.atInput.value };
  }
  async fill(f, doc) {
    f.mode = 'path';
    Object.assign(f, await pathFull(this, this.path.items));
    // a type changed in Edit: the parameter takes the new kind (its old one no longer fits)
    if (f.atParam && f.atType !== this.type.value && doc.data.params[f.atParam]?.owner === f.id && !doc.dependents(f.atParam).size) { doc.deleteParam(f.atParam); f.atParam = null; }
    f.atType = this.type.value;
    this.param(f, doc, 'atParam', this.atInput, this.type.value === 'distance' ? 'length' : 'scalar', 'Plane along path');
  }
}

export class TwoEdgePlaneCmd extends ConstructCmd {
  async build(d, f) {
    this.a = d.selection('a', 'First Edge', { filter: LINE_FILTER, prompt: 'Select a straight edge, axis or sketch line' });
    this.b = d.selection('b', 'Second Edge', { filter: LINE_FILTER, prompt: 'Select a second edge in the same plane' });
    if (f) {
      const [a, b] = f.edges || [];
      for (const [sel, r] of [[this.a, a], [this.b, b]]) {
        if (r?.kind === 'edge') await restorePicks(this, sel, [r], { toItem: (x) => ({ ...x, kind: 'edge', bodyId: x.body }) }); else sel.set(lineItem(r));
      }
    }
  }
  docForm() {
    if (!this.a.items.length || !this.b.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'cplane', mode: '2edges', edges: [lineQuick(this.a.items[0]), lineQuick(this.b.items[0])] };
  }
  async fill(f) { f.mode = '2edges'; f.edges = [await lineFull(this, this.a.items[0]), await lineFull(this, this.b.items[0])]; }
}

// ------------------------------------------------------------------ points
export class PointVertexCmd extends ConstructCmd {
  async build(d, f) {
    this.pt = d.selection('point', 'Point', { filter: new Set(['vertex', 'sketchPoint', 'point']), prompt: 'Select a vertex or sketch point' });
    if (f?.point) this.pt.set(pointItemOf(this.app, f.point));
  }
  docForm() { const it = this.pt.items[0]; if (!it) return null; return { id: this.editing?.id || '__preview', type: 'cpoint', mode: 'vertex', point: pointQuick(it) }; }
  async fill(f) { f.mode = 'vertex'; f.point = await pointFull(this.app, this.pt.items[0], this.index() - 1); }
}

export class PointTwoEdgesCmd extends ConstructCmd {
  async build(d, f) {
    this.a = d.selection('a', 'First Edge', { filter: LINE_FILTER, prompt: 'Select a straight edge, axis or sketch line' });
    this.b = d.selection('b', 'Second Edge', { filter: LINE_FILTER, prompt: 'Select a second edge that crosses the first' });
    if (f) {
      const [a, b] = f.edges || [];
      for (const [sel, r] of [[this.a, a], [this.b, b]]) {
        if (r?.kind === 'edge') await restorePicks(this, sel, [r], { toItem: (x) => ({ ...x, kind: 'edge', bodyId: x.body }) }); else sel.set(lineItem(r));
      }
    }
  }
  docForm() {
    if (!this.a.items.length || !this.b.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'cpoint', mode: '2edges', edges: [lineQuick(this.a.items[0]), lineQuick(this.b.items[0])] };
  }
  async fill(f) { f.mode = '2edges'; f.edges = [await lineFull(this, this.a.items[0]), await lineFull(this, this.b.items[0])]; }
}

export class PointCenterCmd extends ConstructCmd {
  async build(d, f) {
    this.g = d.selection('g', 'Circle or Sphere', { filter: new Set(['edge', 'face']), prompt: 'Select a circular edge or a spherical or torus face' });
    if (f?.edge) await restorePicks(this, this.g, [f.edge], { toItem: (x) => ({ ...x, kind: 'edge', bodyId: x.body }) });
    else if (f?.face) await faceRestore(this, this.g, f.face);
  }
  docForm() {
    const it = this.g.items[0];
    if (!it) return null;
    return { id: this.editing?.id || '__preview', type: 'cpoint', mode: 'center', edge: it.kind === 'edge' ? topoQuick(it, 'edge') : null, face: it.kind === 'face' ? topoQuick(it, 'face') : null };
  }
  async fill(f) {
    const it = this.g.items[0];
    f.mode = 'center';
    f.edge = it.kind === 'edge' ? await topoFull(this, it, 'edge') : null;
    f.face = it.kind === 'face' ? await topoFull(this, it, 'face') : null;
  }
}

export class PointEdgePlaneCmd extends ConstructCmd {
  async build(d, f) {
    this.axis = d.selection('axis', 'Edge', { filter: LINE_FILTER, prompt: 'Select a straight edge, axis or sketch line' });
    this.plane = d.selection('plane', 'Plane', { filter: new Set(['plane', 'face']), prompt: 'Select the plane it goes through' });
    if (f) {
      if (f.axis?.kind === 'edge') await restorePicks(this, this.axis, [f.axis], { toItem: (x) => ({ ...x, kind: 'edge', bodyId: x.body }) }); else this.axis.set(lineItem(f.axis));
      await restoreStored(this, this.plane, f.plane, planeItem);
    }
  }
  docForm() {
    if (!this.axis.items.length || !this.plane.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'cpoint', mode: 'edgePlane', axis: lineQuick(this.axis.items[0]), plane: planeQuick(this.plane.items[0]) };
  }
  async fill(f) { f.mode = 'edgePlane'; f.axis = await lineFull(this, this.axis.items[0]); f.plane = await planeFull(this.app, this.plane.items[0], this.index() - 1); }
}

// ------------------------------------------------------------------ axis
export class AxisPerpPointCmd extends ConstructCmd {
  async build(d, f) {
    this.face = d.selection('face', 'Face', { filter: new Set(['face']), prompt: 'Select a face' });
    this.pt = d.selection('point', 'Point', { filter: new Set(['vertex', 'sketchPoint', 'point']), prompt: 'Select a point on the face' });
    if (f) { await faceRestore(this, this.face, f.face); if (f.point) this.pt.set(pointItemOf(this.app, f.point)); }
  }
  docForm() {
    if (!this.face.items.length || !this.pt.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'caxis', mode: 'perpPoint', face: topoQuick(this.face.items[0], 'face'), point: pointQuick(this.pt.items[0]) };
  }
  async fill(f) {
    f.mode = 'perpPoint';
    f.face = await topoFull(this, this.face.items[0], 'face');
    f.point = await pointFull(this.app, this.pt.items[0], this.index() - 1);
  }
}
