// (0.113.0) CREATE > Pipe, Sphere, Torus, Rib, Web, Emboss and Thicken. Each is a timeline step with a preview,
// its sizes parameters, an Edit dialog and AI control through add_feature / edit_feature (its inputs by id).
// Kernel: kernel/features/shapes.js; payloads: doc/resolve113.js.
import { FeatureCommand, quickRefs, restorePicks, restoreStored } from './feature.js';
import { OPS, splitProfiles, profileItems, hideConsumedSketches } from './solid.js';
import { planeItem } from './construct.js';
import { planeQuick, planeFull, pathQuick, pathFull, restorePath, pointQuick, pointFull, pointItemOf } from './patterns113.js';

const opDefault = (app) => (app.vp.bodies.size ? 'join' : 'new');
const POINT_FILTER = new Set(['sketchPoint', 'vertex', 'point']);

// ------------------------------------------------------------------ Pipe
export const PIPE_SECTIONS = [{ value: 'circle', label: 'Circular' }, { value: 'square', label: 'Square' }, { value: 'triangle', label: 'Triangular' }];

export class PipeCmd extends FeatureCommand {
  async build(d, f) {
    this.path = d.selection('path', 'Path', { filter: new Set(['sketchCurve', 'edge']), multi: true, prompt: 'Select the path (sketch curves or edges)' });
    this.dist = d.value('distance', 'Distance', { kind: 'scalar', expr: this.exprOf(f, 'distParam', '1') });
    this.section = d.dropdown('section', 'Section', PIPE_SECTIONS, f?.section || 'circle');
    this.size = d.value('size', 'Section Size', { kind: 'length', expr: this.exprOf(f, 'sizeParam', '1 in') });
    this.hollow = d.check('hollow', 'Hollow', !!f?.hollow);
    this.wall = d.value('wall', 'Section Thickness', { kind: 'length', expr: this.exprOf(f, 'wallParam', '1/8 in') });
    this.op = d.dropdown('op', 'Operation', OPS, f?.op || opDefault(this.app));
    d.info('Distance is how much of the path the pipe runs: 1 the whole path, 0.5 half of it.');
    if (f) await restorePath(this, this.path, f);
    d.onChange(() => this.layout());
    this.layout();
  }
  layout() { this.dlg.show('wall', this.hollow.value); this.dlg.refresh(); }
  problem() {
    const v = this.dist?.value;
    if (Number.isFinite(v) && (v <= 0 || v > 1)) return 'Distance runs from more than 0 up to 1 (the whole path)';
    if (this.hollow?.value && Number.isFinite(this.wall.value) && Number.isFinite(this.size.value) && this.wall.value * 2 >= this.size.value) return 'Section Thickness must be less than half the Section Size';
    return null;
  }
  docForm() {
    if (!this.path.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'pipe', ...pathQuick(this.path.items), section: this.section.value, sizeParam: this.size.value, hollow: this.hollow.value, wallParam: this.wall.value, distParam: this.dist.value, op: this.op.value };
  }
  async fill(f, doc) {
    Object.assign(f, await pathFull(this, this.path.items));
    f.section = this.section.value; f.hollow = this.hollow.value; f.op = this.op.value;
    this.param(f, doc, 'sizeParam', this.size, 'length', 'Section size');
    this.param(f, doc, 'distParam', this.dist, 'scalar', 'Pipe distance');
    if (f.hollow) this.param(f, doc, 'wallParam', this.wall, 'length', 'Section thickness');
  }
}

// ------------------------------------------------------------------ Sphere / Torus
class RoundPrimitive extends FeatureCommand {
  planeRows(d, f) {
    this.plane = d.selection('plane', 'Plane', { filter: new Set(['plane', 'face']), prompt: 'Select a plane or planar face' });
    this.center = d.selection('center', 'Center Point', { filter: POINT_FILTER, prompt: 'Optional center (a point on or over the plane)', min: 0 });
  }
  async restore(f) {
    if (f) {
      await restoreStored(this, this.plane, f.plane, planeItem);
      if (f.center) this.center.set(pointItemOf(this.app, f.center));
    } else {
      const act = this.app.doc.activeComp;
      this.plane.set(planeItem({ kind: 'origin', name: 'XY', ...(act ? { comp: act } : {}) }));
    }
  }
  base() {
    if (!this.plane.items.length) return null;
    return { id: this.editing?.id || '__preview', type: this.def.featureType, plane: planeQuick(this.plane.items[0]), center: this.center.items.length ? pointQuick(this.center.items[0]) : null, op: this.op.value };
  }
  async fillBase(f) {
    f.plane = await planeFull(this.app, this.plane.items[0], this.index() - 1);
    f.center = this.center.items.length ? await pointFull(this.app, this.center.items[0], this.index() - 1) : null;
    f.op = this.op.value;
  }
  async start() { this.app.constructLayer.force(true); await super.start(); }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

export class SphereCmd extends RoundPrimitive {
  async build(d, f) {
    this.planeRows(d, f);
    this.dia = d.value('dia', 'Diameter', { kind: 'length', expr: this.exprOf(f, 'dParam', '2 in') });
    this.op = d.dropdown('op', 'Operation', OPS, f?.op || opDefault(this.app));
    await this.restore(f);
  }
  docForm() { const b = this.base(); return b && { ...b, dParam: this.dia.value }; }
  async fill(f, doc) { await this.fillBase(f); this.param(f, doc, 'dParam', this.dia, 'length', 'Diameter'); }
}

export const TORUS_POSITIONS = [{ value: 'inside', label: 'Inside' }, { value: 'center', label: 'On Center' }, { value: 'outside', label: 'Outside' }];
export class TorusCmd extends RoundPrimitive {
  async build(d, f) {
    this.planeRows(d, f);
    this.d1 = d.value('d1', 'Diameter 1', { kind: 'length', expr: this.exprOf(f, 'd1Param', '4 in') });
    this.d2 = d.value('d2', 'Diameter 2', { kind: 'length', expr: this.exprOf(f, 'd2Param', '1 in') });
    this.position = d.dropdown('position', 'Position', TORUS_POSITIONS, f?.position || 'center');
    this.op = d.dropdown('op', 'Operation', OPS, f?.op || opDefault(this.app));
    d.info('Diameter 1 goes round the ring (its inside, middle or outside, by Position); Diameter 2 is the tube across.');
    await this.restore(f);
  }
  docForm() { const b = this.base(); return b && { ...b, d1Param: this.d1.value, d2Param: this.d2.value, position: this.position.value }; }
  async fill(f, doc) {
    await this.fillBase(f);
    f.position = this.position.value;
    this.param(f, doc, 'd1Param', this.d1, 'length', 'Diameter 1');
    this.param(f, doc, 'd2Param', this.d2, 'length', 'Diameter 2');
  }
}

// ------------------------------------------------------------------ Rib / Web
export const RIB_THICKNESS = [{ value: 'symmetric', label: 'Symmetric' }, { value: 'one', label: 'One Side' }, { value: 'two', label: 'Two Sides' }];
export const DEPTH_OPTIONS = [{ value: 'next', label: 'To Next' }, { value: 'distance', label: 'Depth' }];

class WallCmd extends FeatureCommand {
  async build(d, f) {
    const web = this.def.featureType === 'web';
    this.curves = d.selection('curves', web ? 'Curves' : 'Curve', { filter: new Set(['sketchCurve']), multi: true, prompt: web ? 'Select open sketch curves (they may cross)' : 'Select an open sketch curve' });
    // the thickness rows (Type: which side of the curve), then DEPTH (how far it grows, which way)
    this.thick = d.dropdown('thick', 'Type', web ? RIB_THICKNESS.slice(0, 2) : RIB_THICKNESS, f?.thick || 'symmetric');
    this.t = d.value('t', 'Thickness', { kind: 'length', expr: this.exprOf(f, 'tParam', '1/4 in') });
    this.t2 = d.value('t2', 'Thickness 2', { kind: 'length', expr: this.exprOf(f, 't2Param', '1/4 in') });
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.flip.row.title = 'The thickness on the other side of the curve';
    this.depthGroup = d.group('DEPTH');
    this.depth = d.dropdown('depth', 'Extent Type', DEPTH_OPTIONS, f?.depth || 'next');
    this.d = d.value('d', 'Depth', { kind: 'length', expr: this.exprOf(f, 'dParam', '1 in') });
    this.flipDepth = d.check('flipDepth', 'Flip Direction', !!f?.flipDepth);
    this.flipDepth.row.title = 'Grow it the other way from the sketch';
    d.endGroup();
    if (f) this.curves.set((f.curves || []).map((c) => ({ kind: 'sketchCurve', sketch: c.sketch, id: c.id, key: `${c.sketch}:${c.id}` })));
    d.onChange(() => this.layout());
    this.layout();
  }
  layout() {
    this.dlg.show('t2', this.thick.value === 'two');
    this.dlg.show('flip', this.thick.value === 'one');
    this.dlg.show('d', this.depth.value === 'distance');
    this.dlg.refresh();
  }
  acceptPick(sel, it) {
    if (sel === this.curves && this.curves.items.length && this.curves.items[0].sketch !== it.sketch) { this.dlg.message('Pick curves of one sketch', 'warn'); return false; }
    return true;
  }
  docForm() {
    if (!this.curves.items.length) return null;
    return {
      id: this.editing?.id || '__preview', type: this.def.featureType, curves: this.curves.items.map((i) => ({ sketch: i.sketch, id: i.id })),
      thick: this.thick.value, tParam: this.t.value, t2Param: this.t2.value, flip: this.flip.value, depth: this.depth.value, dParam: this.d.value, flipDepth: this.flipDepth.value,
    };
  }
  async fill(f, doc) {
    f.curves = this.curves.items.map((i) => ({ sketch: i.sketch, id: i.id }));
    f.thick = this.thick.value; f.flip = this.flip.value; f.depth = this.depth.value; f.flipDepth = this.flipDepth.value;
    this.param(f, doc, 'tParam', this.t, 'length', 'Thickness');
    if (f.thick === 'two') this.param(f, doc, 't2Param', this.t2, 'length', 'Thickness 2');
    if (f.depth === 'distance') this.param(f, doc, 'dParam', this.d, 'length', 'Depth');
  }
}
export class RibCmd extends WallCmd {}
export class WebCmd extends WallCmd {}

// ------------------------------------------------------------------ Emboss
export const EMBOSS_TYPES = [{ value: 'emboss', label: 'Emboss' }, { value: 'deboss', label: 'Deboss' }];
export const EMBOSS_PLACEMENT = [{ value: 'wrap', label: 'Wrap to Face' }, { value: 'project', label: 'Project' }];

export class EmbossCmd extends FeatureCommand {
  async build(d, f) {
    this.prof = d.selection('profiles', 'Profiles', { filter: new Set(['profile']), multi: true, prompt: 'Select closed sketch profiles' });
    this.face = d.selection('face', 'Face', { filter: new Set(['face']), prompt: 'Select the face to emboss on' });
    this.depth = d.value('depth', 'Depth', { kind: 'length', expr: this.exprOf(f, 'depthParam', '1/16 in') });
    this.mode = d.dropdown('mode', 'Type', EMBOSS_TYPES, f?.mode || 'emboss');
    this.wrap = d.dropdown('wrap', 'Placement', EMBOSS_PLACEMENT, f && !f.wrap ? 'project' : f?.wrap ? 'wrap' : 'project');
    d.group('ALIGNMENT', { collapsed: !f?.dxParam && !f?.dyParam && !f?.angleParam });
    this.dx = d.value('dx', 'Horizontal Distance', { kind: 'length', expr: this.exprOf(f, 'dxParam', '0 in') });
    this.dy = d.value('dy', 'Vertical Distance', { kind: 'length', expr: this.exprOf(f, 'dyParam', '0 in') });
    this.angle = d.value('angle', 'Rotation Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '0 deg') });
    d.endGroup();
    if (f) {
      this.prof.set(profileItems({ profiles: f.profiles || [] }));
      if (f.face) await restorePicks(this, this.face, [f.face], { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }) });
    }
  }
  docForm() {
    const { profiles } = splitProfiles(this.prof.items);
    if (!profiles.length || !this.face.items.length) return null;
    return {
      id: this.editing?.id || '__preview', type: 'emboss', profiles, face: quickRefs(this.face.items)[0], mode: this.mode.value, wrap: this.wrap.value === 'wrap',
      depthParam: this.depth.value, dxParam: this.dx.value, dyParam: this.dy.value, angleParam: this.angle.value,
    };
  }
  async fill(f, doc) {
    f.profiles = splitProfiles(this.prof.items).profiles;
    f.face = (await this.refs(this.face.items))[0];
    f.mode = this.mode.value; f.wrap = this.wrap.value === 'wrap';
    this.param(f, doc, 'depthParam', this.depth, 'length', 'Emboss depth');
    this.param(f, doc, 'dxParam', this.dx, 'length', 'Emboss horizontal distance');
    this.param(f, doc, 'dyParam', this.dy, 'length', 'Emboss vertical distance');
    this.param(f, doc, 'angleParam', this.angle, 'angle', 'Emboss rotation angle');
  }
  afterAdd(f, doc) { hideConsumedSketches(doc, f.profiles); }
}

// ------------------------------------------------------------------ Thicken
export const THICKEN_DIRECTIONS = [{ value: 'one', label: 'One Side' }, { value: 'symmetric', label: 'Symmetric' }];
export class ThickenCmd extends FeatureCommand {
  async build(d, f) {
    this.faces = d.selection('faces', 'Faces', { filter: new Set(['face']), multi: true, prompt: 'Select faces to thicken' });
    this.t = d.value('t', 'Thickness', { kind: 'length', expr: this.exprOf(f, 'tParam', '1/8 in') });
    this.dir = d.dropdown('dir', 'Direction', THICKEN_DIRECTIONS, f?.dir || 'one');
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.op = d.dropdown('op', 'Operation', OPS.filter((o) => ['new', 'join', 'newComp'].includes(o.value)), f?.op || 'new');
    if (f?.faces?.length) await restorePicks(this, this.faces, f.faces, { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }) });
    else { const pre = this.app.selection.filter((s) => s.kind === 'face'); if (pre.length) this.faces.set(pre); }
    d.onChange(() => { this.dlg.show('flip', this.dir.value === 'one'); this.dlg.refresh(); });
    this.dlg.show('flip', this.dir.value === 'one');
  }
  docForm() {
    if (!this.faces.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'thicken', faces: quickRefs(this.faces.items), tParam: this.t.value, dir: this.dir.value, flip: this.flip.value, op: this.op.value };
  }
  async fill(f, doc) {
    f.faces = await this.refs(this.faces.items);
    f.dir = this.dir.value; f.flip = this.flip.value; f.op = this.op.value;
    this.param(f, doc, 'tParam', this.t, 'length', 'Thickness');
  }
}
