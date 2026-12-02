// Solid modeling commands: Extrude, Revolve, Sweep, Loft, Fillet, Chamfer, Shell, Combine, Move/Copy (move.js),
// Mirror, Rectangular/Circular Pattern, Hole, Press Pull, Box, Cylinder.
import * as THREE from 'three';
import { FeatureCommand, quickRefs, restorePicks, restoreStored, storedRef, pickSketchPoint, inputError } from './feature.js';
import { DistanceArrow } from './distanceArrow.js';
import { faceMiddle, profileMiddle } from './arrowSpot.js';
import { toast, h } from '../ui/dom.js';
import { MoveCmd } from './move.js';
import { samePick } from '../app/selection.js';
import { MAX_POINTS, variableLaw, radiusAt, nextPosition, pointAlong, positionOn } from '../kernel/radiuslaw.js';

export const OPS = [
  { value: 'join', label: 'Join' }, { value: 'cut', label: 'Cut' },
  { value: 'intersect', label: 'Intersect' }, { value: 'new', label: 'New Body' },
  // operation: the new body in a component of its own (0.9)
  { value: 'newComp', label: 'New Component' },
];
const ONE_TWO_SYM = [
  { value: 'one', label: 'One Side', icon: 'extrude' }, { value: 'two', label: 'Two Sides', icon: 'midplane' }, { value: 'symmetric', label: 'Symmetric', icon: 'c-symmetric' },
];

/** Items -> doc-form profile / face lists. */
export function splitProfiles(items) {
  const profiles = [], faces = [];
  for (const it of items) {
    if (it.kind === 'profile') profiles.push({ sketch: it.sketch, key: it.key, sample: it.sample });
    else if (it.kind === 'face') faces.push(it);
  }
  return { profiles, faces };
}
export function profileItems(f) {
  const out = [];
  for (const p of f?.profiles || []) out.push({ kind: 'profile', sketch: p.sketch, key: p.key, sample: p.sample });
  for (const r of f?.faces || []) out.push({ ...r, kind: 'face', bodyId: r.body });
  return out;
}

/** Axis selection item -> doc-form axis ref. */
export async function axisRef(app, it, index) {
  if (!it) return null;
  if (it.kind === 'sketchCurve') return { kind: 'sketchLine', sketch: it.sketch, id: it.id };
  if (it.kind === 'axis') return it.ref;
  if (it.kind === 'edge') return { kind: 'edge', ref: it.sig ? it : await app.refFor(it, index) };
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? it : await app.refFor(it, index) };
  return it;
}
export function axisRefQuick(it) {
  if (!it) return null;
  if (it.kind === 'sketchCurve') return { kind: 'sketchLine', sketch: it.sketch, id: it.id };
  if (it.kind === 'axis') return it.ref;
  if (it.kind === 'edge') return { kind: 'edge', ref: it.sig ? it : { kind: 'edge', body: it.bodyId, index: it.i } };
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? it : { kind: 'face', body: it.bodyId, index: it.i } };
  return it;
}
export function axisItem(ax) {
  if (!ax) return [];
  if (ax.kind === 'sketchLine') return [{ kind: 'sketchCurve', sketch: ax.sketch, id: ax.id, key: `${ax.sketch}:${ax.id}` }];
  if (ax.kind === 'origin' || ax.kind === 'caxis') return [{ kind: 'axis', ref: ax, key: `axis:${ax.kind}:${ax.name || ax.id}${ax.comp ? `@${ax.comp}` : ''}` }];
  if (ax.kind === 'edge' || ax.kind === 'face') return [{ ...ax.ref, kind: ax.kind, bodyId: ax.ref.body }];
  return [];
}
/** Plane selection item -> doc-form plane ref. */
async function planeRef(app, it, index) {
  if (!it) return null;
  if (it.kind === 'plane') return it.ref;
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? it : await app.refFor(it, index) };
  return null;
}
function planeRefQuick(it) {
  if (!it) return null;
  if (it.kind === 'plane') return it.ref;
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? it : { kind: 'face', body: it.bodyId, index: it.i } };
  return null;
}
function planeItem(p) {
  if (!p) return [];
  if (p.kind === 'origin' || p.kind === 'cplane' || p.kind === 'sketch') return [{ kind: 'plane', ref: p, key: `plane:${p.kind}:${p.name || p.id}${p.comp ? `@${p.comp}` : ''}` }];
  if (p.kind === 'face') { const r = p.ref || p; return [{ ...r, kind: 'face', bodyId: r.body }]; }
  return [];
}

/** Extrude "To Object" target: selection items for a stored target, and its preview / stored reference forms. */
function toItems(t) {
  if (!t) return [];
  if (t.kind === 'face') return planeItem(t);
  if (t.kind === 'vertex') return [{ kind: 'vertex', p: t.p, bodyId: t.body || null, key: `vtx:${t.p.map((x) => x.toFixed(6)).join(',')}` }];
  return planeItem(t.kind === 'plane' ? (t.ref || null) : t);
}
function toRefQuick(it) {
  if (!it) return null;
  if (it.kind === 'face') return it.sig ? { kind: 'face', body: it.body || it.bodyId, sig: it.sig, ...(it.nm ? { nm: it.nm } : {}) } : { kind: 'face', body: it.bodyId, index: it.i };
  if (it.kind === 'vertex') return { kind: 'vertex', p: it.p };
  if (it.kind === 'plane') return { ...it.ref };
  return null;
}

/** Where the arrow of a picked profile or planar face sits: { p, n } in the model, or null. */
function arrowSpotOf(app, it) {
  if (!it) return null;
  if (it.kind === 'profile') {
    const sd = app.regen.sketches.get(it.sketch);
    const reg = sd?.regions?.find((r) => r.key === it.key);
    if (!sd?.frame) return null;
    return reg ? profileMiddle(sd.frame, reg, 0) : profileMiddle(sd.frame, { outer: [], holes: [], sample: it.sample }, 0);
  }
  if (it.kind === 'face' && it.i !== undefined) return faceMiddle(app.vp.bodies.get(it.bodyId)?.data, it.i);
  return null;
}

// =============================================================================== EXTRUDE
export class ExtrudeCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    const hasBodies = app.vp.bodies.size > 0;
    this.sel = d.selection('profiles', 'Profiles', { filter: new Set(['profile', 'face']), multi: true, prompt: 'Select profiles or faces', describe: (it) => `${it.length} profile${it.length > 1 ? 's' : ''}` });
    this.start_ = d.dropdown('start', 'Start', [{ value: 'profile', label: 'Profile Plane' }, { value: 'offset', label: 'Offset' }], f?.startOffsetParam ? 'offset' : 'profile');
    this.offset = d.value('offset', 'Offset', { kind: 'length', expr: this.exprOf(f, 'startOffsetParam', '0 in') });
    this.dir = d.seg('direction', 'Direction', ONE_TWO_SYM, f?.mode || 'one');
    this.ext = d.dropdown('ext1', 'Extent Type', [{ value: 'distance', label: 'Distance' }, { value: 'to', label: 'To Object' }, { value: 'all', label: 'All' }], f?.ext1 || 'distance');
    this.dist = d.value('d1', 'Distance', { kind: 'length', expr: this.exprOf(f, 'd1Param', '1 in') });
    this.to = d.selection('to1', 'Object', { filter: new Set(['face', 'vertex', 'plane']), prompt: 'Select a face or plane' });
    this.taper = d.value('taper1', 'Taper Angle', { kind: 'angle', expr: this.exprOf(f, 'taper1Param', '0 deg') });
    this.sym = d.check('symWhole', 'Whole Length', !!f?.symmetricWhole);
    this.g2 = d.group('SIDE TWO');
    this.ext2 = d.dropdown('ext2', 'Extent Type', [{ value: 'distance', label: 'Distance' }, { value: 'all', label: 'All' }], f?.ext2 || 'distance');
    this.dist2 = d.value('d2', 'Distance', { kind: 'length', expr: this.exprOf(f, 'd2Param', '1 in') });
    this.taper2 = d.value('taper2', 'Taper Angle', { kind: 'angle', expr: this.exprOf(f, 'taper2Param', '0 deg') });
    d.endGroup();
    this.op = d.dropdown('op', 'Operation', OPS, f?.op || (hasBodies ? 'join' : 'new'));
    this.flip = !!f?.flip;
    if (f) {
      // (0.107.0) its faces found again in the body as it stands before the feature (they carry their index, so the arrow lands on their middle)
      await restorePicks(this, this.sel, [...(f.profiles || []).map((p) => ({ ...p, kind: 'profile' })), ...(f.faces || [])], {
        toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }),
        keep: (r) => (r.kind === 'profile' ? { kind: 'profile', sketch: r.sketch, key: r.key, sample: r.sample } : null),
      });
      // (0.103.0) the face it extrudes to, found again (or shown "(missing)" when it is gone)
      if (f.to1?.kind === 'face') await restorePicks(this, this.to, [f.to1.ref || f.to1], { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }) });
      else if (f.to1) this.to.set(toItems(f.to1));
    } else {
      // pre-selection
      const pre = app.selection.filter((s) => s.kind === 'profile' || s.kind === 'face');
      if (pre.length) this.sel.set(pre);
    }
    d.onChange((id) => {
      if (id === 'd1' && this.dist.ok && this.dist.value < 0 && this.op.value === 'join' && !this._opTouched) this.op.value = 'cut';
      if (id === 'op') this._opTouched = true;
      this.layout();
    });
    this.layout();
    this.setupManip();
    this.updateManips();
  }
  layout() {
    const d = this.dlg;
    d.show('offset', this.start_.value === 'offset');
    const sym = this.dir.value === 'symmetric';
    d.show('ext1', true);
    d.show('d1', this.ext.value === 'distance');
    d.show('to1', this.ext.value === 'to');
    d.show('symWhole', sym);
    this.g2.show(this.dir.value === 'two');
    d.show('ext2', this.dir.value === 'two'); d.show('d2', this.dir.value === 'two' && this.ext2.value === 'distance'); d.show('taper2', this.dir.value === 'two');
    d.refresh();
  }
  /**
   * (0.107.0) The arrow: on the middle of the first face or profile picked (a face's outward normal, a profile's
   * plane, moved by Start Offset), driving Distance; Two Sides adds a second arrow the other way for Side Two. Each has
   * the value box beside it (distanceArrow.js). The arrow shows while the extent is Distance.
   */
  setupManip() {
    this.arrow = null; this.arrow2 = null;
    this.updateManips = () => {
      const spot = arrowSpotOf(this.app, this.sel.items[0]);
      const off = this.start_.value === 'offset' && this.offset.ok ? this.offset.value : 0;
      const at = spot && [0, 1, 2].map((k) => spot.p[k] + spot.n[k] * off);
      const back = spot && spot.n.map((x) => -x);
      const want1 = !!spot && this.ext.value === 'distance';
      const want2 = !!spot && this.dir.value === 'two' && this.ext2.value === 'distance';
      const k = this.dir.value === 'symmetric' && this.sym.value ? 0.5 : 1;
      if (this.arrow && (!want1 || this.arrow.k !== k) && !this.arrow.dragging) { this.arrow.dispose(); this.arrow = null; }
      if (this.arrow2 && !want2 && !this.arrow2.dragging) { this.arrow2.dispose(); this.arrow2 = null; }
      this.arrowGroup ||= []; // one value box at a time across the two arrows
      if (want1 && !this.arrow) this.arrow = new DistanceArrow(this.app, { input: this.dist, origin: at, dir: spot.n, k, group: this.arrowGroup });
      else if (this.arrow && want1) this.arrow.set(at, spot.n);
      if (want2 && !this.arrow2) this.arrow2 = new DistanceArrow(this.app, { input: this.dist2, origin: at, dir: back, label: 'Side Two Distance', group: this.arrowGroup });
      else if (this.arrow2 && want2) this.arrow2.set(at, back);
      this.manips = [this.arrow, this.arrow2].filter(Boolean);
    };
  }
  docForm() {
    const { profiles, faces } = splitProfiles(this.sel.items);
    if (!profiles.length && !faces.length) return null;
    const f = {
      id: this.editing?.id || '__preview', type: 'extrude', profiles, faces: quickRefs(faces),
      mode: this.dir.value, ext1: this.ext.value, ext2: this.ext2.value, op: this.op.value,
      d1Param: this.dist.value, d2Param: this.dist2.value, taper1Param: this.taper.value, taper2Param: this.taper2.value,
      startOffsetParam: this.start_.value === 'offset' ? this.offset.value : 0, symmetricWhole: this.sym.value,
      to1: this.ext.value === 'to' ? toRefQuick(this.to.items[0]) : null,
    };
    return f;
  }
  async fill(f, doc) {
    const { profiles, faces } = splitProfiles(this.sel.items);
    f.profiles = profiles;
    f.faces = await this.refs(faces);
    f.mode = this.dir.value; f.ext1 = this.ext.value; f.ext2 = this.ext2.value; f.op = this.op.value;
    f.symmetricWhole = this.sym.value;
    this.param(f, doc, 'd1Param', this.dist, 'length', 'Extrude distance');
    if (f.mode === 'two') this.param(f, doc, 'd2Param', this.dist2, 'length', 'Extrude distance 2');
    if (this.taper.value) this.param(f, doc, 'taper1Param', this.taper, 'angle', 'Taper'); else f.taper1Param = null;
    if (f.mode === 'two' && this.taper2.value) this.param(f, doc, 'taper2Param', this.taper2, 'angle', 'Taper 2');
    if (this.start_.value === 'offset') this.param(f, doc, 'startOffsetParam', this.offset, 'length', 'Start offset'); else f.startOffsetParam = null;
    if (this.ext.value === 'to') {
      const it = this.to.items[0];
      if (!it) throw new Error('Select the object to extrude to');
      if (it.kind === 'face') f.to1 = await this.app.refFor(it, this.index() - 1);
      else if (it.kind === 'vertex') f.to1 = { kind: 'vertex', p: it.p };
      else f.to1 = { ...it.ref };
    }
  }
  afterAdd(f, doc) { hideConsumedSketches(doc, f.profiles); }
}

/** A sketch is hidden automatically once a feature consumes its profiles (preference, default on). */
export function hideConsumedSketches(doc, profiles, app = globalThis.jdcad) {
  if (app && app.prefs && app.prefs.autoHideSketch === false) return;
  for (const p of profiles || []) if (p && p.sketch) doc.data.sketchVis[p.sketch] = false;
}

// =============================================================================== REVOLVE
export class RevolveCmd extends FeatureCommand {
  async build(d, f) {
    this.sel = d.selection('profiles', 'Profile', { filter: new Set(['profile', 'face']), multi: true, prompt: 'Select profiles' });
    this.axis = d.selection('axis', 'Axis', { filter: new Set(['sketchLine', 'edge', 'axis']), prompt: 'Select an axis (sketch line, edge or axis)' });
    this.type = d.dropdown('mode', 'Type', [{ value: 'angle', label: 'Angle' }, { value: 'full', label: 'Full' }, { value: 'symmetric', label: 'Symmetric' }, { value: 'two', label: 'Two Sides' }], f?.mode || 'full');
    this.ang = d.value('angle1', 'Angle', { kind: 'angle', expr: this.exprOf(f, 'angle1Param', '90 deg') });
    this.ang2 = d.value('angle2', 'Angle 2', { kind: 'angle', expr: this.exprOf(f, 'angle2Param', '90 deg') });
    this.flipC = d.check('flip', 'Flip Direction', !!f?.flip);
    this.op = d.dropdown('op', 'Operation', OPS, f?.op || (this.app.vp.bodies.size ? 'join' : 'new'));
    this.app.constructLayer.force(true);
    if (f) { this.sel.set(profileItems(f)); await restoreStored(this, this.axis, f.axis, axisItem); }
    else { const pre = this.app.selection.filter((s) => s.kind === 'profile'); if (pre.length) this.sel.set(pre); }
    d.onChange(() => this.layout());
    this.layout();
  }
  layout() { this.dlg.show('angle1', this.type.value !== 'full'); this.dlg.show('angle2', this.type.value === 'two'); this.dlg.show('flip', this.type.value === 'angle'); this.dlg.refresh(); }
  docForm() {
    const { profiles, faces } = splitProfiles(this.sel.items);
    if ((!profiles.length && !faces.length) || !this.axis.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'revolve', profiles, faces: quickRefs(faces), axis: axisRefQuick(this.axis.items[0]), mode: this.type.value, angle1Param: this.ang.value, angle2Param: this.ang2.value, flip: this.flipC.value, op: this.op.value };
  }
  async fill(f, doc) {
    const { profiles, faces } = splitProfiles(this.sel.items);
    f.profiles = profiles; f.faces = await this.refs(faces);
    f.axis = await axisRef(this.app, this.axis.items[0], this.index() - 1);
    f.mode = this.type.value; f.flip = this.flipC.value; f.op = this.op.value;
    if (f.mode !== 'full') this.param(f, doc, 'angle1Param', this.ang, 'angle', 'Revolve angle');
    if (f.mode === 'two') this.param(f, doc, 'angle2Param', this.ang2, 'angle', 'Revolve angle 2');
  }
  afterAdd(f, doc) { hideConsumedSketches(doc, f.profiles); }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

// =============================================================================== SWEEP
export class SweepCmd extends FeatureCommand {
  async build(d, f) {
    this.sel = d.selection('profiles', 'Profile', { filter: new Set(['profile']), multi: true, prompt: 'Select the profile' });
    this.path = d.selection('path', 'Path', { filter: new Set(['sketchCurve', 'edge']), multi: true, prompt: 'Select the path (sketch curves or edges)' });
    this.orient = d.dropdown('orientation', 'Orientation', [{ value: 'perpendicular', label: 'Perpendicular' }, { value: 'parallel', label: 'Parallel' }], f?.orientation || 'perpendicular');
    this.op = d.dropdown('op', 'Operation', OPS, f?.op || (this.app.vp.bodies.size ? 'join' : 'new'));
    if (f) {
      this.sel.set(profileItems(f));
      // (0.103.0) a path edge that is gone shows "(missing)" under the box; the sketch curves go in as they are
      await restorePicks(this, this.path, [...(f.path || []), ...(f.pathEdges || [])], {
        toItem: (r) => ({ ...r, kind: 'edge', bodyId: r.body }),
        keep: (c) => (c.kind === 'edge' ? null : { kind: 'sketchCurve', sketch: c.sketch, id: c.id, key: `${c.sketch}:${c.id}` }),
      });
    }
  }
  docForm() {
    const { profiles } = splitProfiles(this.sel.items);
    if (!profiles.length || !this.path.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'sweep', profiles, path: this.path.items.filter((i) => i.kind === 'sketchCurve').map((i) => ({ sketch: i.sketch, id: i.id })), pathEdges: quickRefs(this.path.items.filter((i) => i.kind === 'edge')), orientation: this.orient.value, op: this.op.value };
  }
  async fill(f) {
    const { profiles } = splitProfiles(this.sel.items);
    f.profiles = profiles;
    f.path = this.path.items.filter((i) => i.kind === 'sketchCurve').map((i) => ({ sketch: i.sketch, id: i.id }));
    f.pathEdges = await this.refs(this.path.items.filter((i) => i.kind === 'edge'));
    f.orientation = this.orient.value; f.op = this.op.value;
  }
  afterAdd(f, doc) { hideConsumedSketches(doc, f.profiles); }
}

// =============================================================================== LOFT
export class LoftCmd extends FeatureCommand {
  async build(d, f) {
    this.sel = d.selection('sections', 'Profiles', { filter: new Set(['profile', 'face']), multi: true, prompt: 'Select profiles in order' });
    this.ruled = d.check('ruled', 'Ruled (straight sides)', !!f?.ruled);
    this.op = d.dropdown('op', 'Operation', OPS, f?.op || (this.app.vp.bodies.size ? 'join' : 'new'));
    // (0.103.0) in their order; a face section that is gone shows "(missing)" under the box
    if (f) await restorePicks(this, this.sel, (f.sections || []).map((s) => s.face || s), { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }), keep: (s) => (s.kind === 'face' ? null : { kind: 'profile', ...s }) });
  }
  docForm() {
    if (this.sel.items.length < 2) return null;
    return { id: this.editing?.id || '__preview', type: 'loft', sections: this.sel.items.map((i) => (i.kind === 'profile' ? { sketch: i.sketch, key: i.key, sample: i.sample } : { face: { kind: 'face', body: i.bodyId, index: i.i } })), ruled: this.ruled.value, op: this.op.value };
  }
  async fill(f) {
    f.sections = [];
    for (const i of this.sel.items) f.sections.push(i.kind === 'profile' ? { sketch: i.sketch, key: i.key, sample: i.sample } : { face: await this.app.refFor(i, this.index() - 1) });
    f.ruled = this.ruled.value; f.op = this.op.value;
  }
  afterAdd(f, doc) { hideConsumedSketches(doc, f.sections.filter((s) => s.sketch)); }
}

// =============================================================================== FILLET / CHAMFER
// Radius Type: Constant, Chord Length (the distance across the fillet from face to face) and Variable
// (a Start and an End Radius and points along the edge with their own radius). A fourth, Asymmetric, is not
// offered: the geometry engine has no fillet with a different size on each side.
export const RADIUS_TYPES = [{ value: 'constant', label: 'Constant' }, { value: 'chord', label: 'Chord Length' }, { value: 'variable', label: 'Variable' }];
const EDGES_PROMPT = 'Select edges';

/** A stored edge reference as the feature keeps it (an item in the box also carries its body and index now; and its name). */
const cleanRef = storedRef;

/**
 * An edit dialog's stored edges back in its box, each found again in the body as it stands before the feature (its
 * index), so they are lit as picked and a click on one drops it (before, a restored edge had no index: unlit, and a
 * click on it added it a second time).
 */
async function restoreEdges(cmd, sel, refs) {
  // (0.103.0) an edge that is gone shows "(missing)" under the box and is not put in it (OK drops it)
  await restorePicks(cmd, sel, refs);
}

export class FilletCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    const kind = f?.radiusType === 'chord' || f?.radiusType === 'variable' ? f.radiusType : 'constant';
    this.edges = d.selection('edges', 'Edges', { filter: new Set(['edge']), multi: true, prompt: EDGES_PROMPT, describe: (it) => `${it.length} edge${it.length > 1 ? 's' : ''}` });
    this.type = d.dropdown('type', 'Radius Type', RADIUS_TYPES, kind);
    // a type switched to starts from the size this fillet has
    const rExpr = this.exprOf(f, 'rParam', '1/4 in');
    const cExpr = this.exprOf(f, 'chordParam', rExpr);
    this.r = d.value('r', 'Radius', { kind: 'length', expr: kind === 'chord' ? cExpr : rExpr });
    this.chord = d.value('chord', 'Chord Length', { kind: 'length', expr: cExpr });
    this.pointsGroup = d.group('VARIABLE RADIUS');
    this.rStart = d.value('rStart', 'Start Radius', { kind: 'length', expr: kind === 'chord' ? cExpr : rExpr });
    this.rEnd = d.value('rEnd', 'End Radius', { kind: 'length', expr: kind === 'variable' ? this.exprOf(f, 'r2Param', rExpr) : (kind === 'chord' ? cExpr : rExpr) });
    // the points between the start and the end: slots of rows shown as points are added (the Joint dialog's way)
    const pts = kind === 'variable' ? (f.points || []).slice(0, MAX_POINTS) : [];
    this.slots = [];
    for (let k = 0; k < MAX_POINTS; k++) {
      const p = pts[k];
      const s = {
        r: d.value(`p${k + 1}r`, `Point ${k + 1} Radius`, { kind: 'length', expr: p ? this.exprOf(p, 'rParam', rExpr) : rExpr }),
        t: d.value(`p${k + 1}t`, `Point ${k + 1} Position`, { kind: 'scalar', expr: p ? this.exprOf(p, 'tParam', '0.5') : '0.5', step: 0.05 }),
      };
      // AI control sets the points in one input (points: automationInputs), not row by row
      s.r.noAuto = s.t.noAuto = true;
      this.slots.push(s);
    }
    this.nPoints = pts.length;
    this.addBtn = d.button('Add Point', () => this.addPoint(), { icon: 'plus' });
    this.addBtn.title = 'Add a point along the edge with its own radius (or click a picked edge where the point goes)';
    this.removeBtn = d.button('Remove Point', () => this.removePoint(), { icon: 'minus' });
    this.removeBtn.title = 'Take off the last point';
    d.endGroup();
    // a size typed in this time is kept when the type changes; one not touched follows the type switched from
    this.touched = new Set(kind === 'variable' ? ['rStart', 'rEnd'] : [kind === 'chord' ? 'chord' : 'r']);
    for (const inp of [this.r, this.chord, this.rStart, this.rEnd]) inp.el.addEventListener('input', () => this.touched.add(inp.id));
    this.lastType = kind;
    this.paths = [];
    this.tags = [];
    if (f) await restoreEdges(this, this.edges, f.edges);
    else { const pre = app.selection.filter((s) => s.kind === 'edge'); if (pre.length) this.edges.set(pre); }
    this.layout();
  }

  /** The rows the Radius Type uses (the Radius Points section only for Variable). */
  layout() {
    const dlg = this.dlg, t = this.type.value, v = t === 'variable';
    dlg.show('r', t === 'constant');
    dlg.show('chord', t === 'chord');
    this.pointsGroup.show(v);
    dlg.show('rStart', v);
    dlg.show('rEnd', v);
    this.slots.forEach((s, k) => { const on = v && k < this.nPoints; dlg.show(s.r.id, on); dlg.show(s.t.id, on); });
    this.addBtn.disabled = this.nPoints >= MAX_POINTS;
    this.removeBtn.disabled = this.nPoints === 0;
    const prompt = EDGES_PROMPT;
    if (this.edges.prompt !== prompt) {
      this.edges.prompt = prompt;
      this.edges.render();
      if (dlg.activeSel === this.edges) this.app.updateHint(prompt);
    }
    dlg.refresh();
  }

  typeSwitched() {
    const from = this.lastType, to = this.type.value;
    this.lastType = to;
    const was = from === 'variable' ? this.rStart.expr : from === 'chord' ? this.chord.expr : this.r.expr;
    if (to === 'constant' && !this.touched.has('r')) this.r.expr = was;
    if (to === 'chord' && !this.touched.has('chord')) this.chord.expr = was;
    if (to === 'variable') {
      if (!this.touched.has('rStart')) this.rStart.expr = was;
      if (!this.touched.has('rEnd')) this.rEnd.expr = was;
    }
    this.layout();
  }

  changed(id) {
    if (id === 'type') this.typeSwitched();
    super.changed(id);
    if (id === undefined || id === 'edges' || id === 'type') this.refreshPaths(); else this.drawTags();
  }

  /** Variable's numbers as the boxes read them now, or null while a box does not read (it is marked). */
  variableNumbers() {
    const used = this.slots.slice(0, this.nPoints);
    if (![this.rStart, this.rEnd, ...used.flatMap((s) => [s.r, s.t])].every((i) => i.ok)) return null;
    return { r: this.rStart.value, r2: this.rEnd.value, points: used.map((s) => ({ t: s.t.value, r: s.r.value })) };
  }

  /** What keeps OK off (in the message slot): Variable's points out of place, radii below zero. */
  problem() {
    if (this.type?.value !== 'variable') return null;
    const nums = this.variableNumbers();
    if (!nums) return null;
    try { variableLaw(nums); return null; } catch (e) { return e.message; }
  }

  docForm() {
    if (!this.edges.items.length) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    const f = { id: this.editing?.id || '__preview', type: 'fillet', edges: quickRefs(this.edges.items) };
    const t = this.type.value;
    if (t === 'chord') return { ...f, radiusType: 'chord', chordParam: this.chord.value };
    if (t === 'variable') {
      return { ...f, radiusType: 'variable', rParam: this.rStart.value, r2Param: this.rEnd.value, points: this.slots.slice(0, this.nPoints).map((s) => ({ tParam: s.t.value, rParam: s.r.value })) };
    }
    return { ...f, rParam: this.r.value };
  }

  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    f.edges = (await this.refs(this.edges.items)).map(cleanRef);
    const t = this.type.value;
    const own = (obj, field, inp, kind, comment) => {
      const ex = obj[field];
      if (ex && doc.param(ex)) { doc.setParamExpr(ex, inp.expr); doc.param(ex).comment = comment; return; }
      obj[field] = doc.newParam(inp.expr, kind, f.id, comment);
    };
    // a parameter the type no longer uses goes with it, unless another parameter follows it
    const drop = (obj, field) => {
      const n = obj?.[field];
      if (n && doc.param(n) && doc.dependents(n).size <= 1) doc.deleteParam(n);
      if (obj) delete obj[field];
    };
    const dropPoints = (from) => { for (const p of (f.points || []).slice(from)) { drop(p, 'tParam'); drop(p, 'rParam'); } };
    if (t === 'constant') {
      delete f.radiusType; // a Constant fillet is saved as fillets always were
      own(f, 'rParam', this.r, 'length', 'Fillet radius');
      drop(f, 'chordParam'); drop(f, 'r2Param'); dropPoints(0); delete f.points;
    } else if (t === 'chord') {
      f.radiusType = 'chord';
      own(f, 'chordParam', this.chord, 'length', 'Fillet chord length');
      drop(f, 'rParam'); drop(f, 'r2Param'); dropPoints(0); delete f.points;
    } else {
      f.radiusType = 'variable';
      own(f, 'rParam', this.rStart, 'length', 'Fillet start radius');
      own(f, 'r2Param', this.rEnd, 'length', 'Fillet end radius');
      drop(f, 'chordParam');
      const old = f.points || [];
      dropPoints(this.nPoints);
      f.points = this.slots.slice(0, this.nPoints).map((s, k) => {
        const p = { ...(old[k] || {}) };
        own(p, 'tParam', s.t, 'scalar', `Fillet point ${k + 1} position`);
        own(p, 'rParam', s.r, 'length', `Fillet point ${k + 1} radius`);
        return p;
      });
    }
  }

  // ------------------------------------------------------------------ Variable's points
  /**
   * Add a point (Add Point, or a click on a picked edge: t = where): at t, else the middle of the widest gap; its radius
   * read off the line between its neighbours. False when there is no room (8 points) or a point is already there.
   */
  addPoint(t = null) {
    if (this.nPoints >= MAX_POINTS) return false;
    const used = this.slots.slice(0, this.nPoints);
    const pos = t ?? nextPosition(used.filter((s) => s.t.ok).map((s) => s.t.value));
    if (used.some((s) => s.t.ok && Math.abs(s.t.value - pos) < 1e-4)) return false;
    let law = null;
    const nums = this.variableNumbers();
    if (nums) { try { law = variableLaw(nums); } catch { law = null; } }
    const r = law ? radiusAt(law, pos) : NaN;
    const s = this.slots[this.nPoints];
    s.t.expr = String(Math.round(pos * 1e4) / 1e4);
    s.r.expr = Number.isFinite(r) && r > 0 ? this.app.fmtLen(r) : this.rStart.expr;
    this.nPoints++;
    this.layout();
    this.dlg._changed(s.t.id);
    return true;
  }
  removePoint() {
    if (!this.nPoints) return;
    this.nPoints--;
    this.layout();
    this.dlg._changed(this.slots[this.nPoints].t.id);
  }

  /** Variable: a plain click on a picked edge puts a point there; Shift / Ctrl pick. */
  click(info) {
    const sel = this.dlg?.activeSel;
    if (sel === this.edges && this.type?.value === 'variable' && !info.ctrl && !info.shift) {
      const it = this.pickWith(sel.filter, info.x, info.y);
      if (it?.kind === 'edge' && Array.isArray(it.p) && this.edges.items.some((x) => samePick(x, it))) {
        const path = this.paths.find((p) => p.body === it.bodyId && p.edges.includes(it.i));
        if (path) {
          const t = Math.round(positionOn(path.pts, it.p) * 1e4) / 1e4;
          if (t > 0.005 && t < 0.995) this.addPoint(t);
          return true;
        }
      }
    }
    return super.click(info);
  }

  /** Where each picked edge's fillet runs (its start, end and the points between), from the kernel, then its tags. */
  async refreshPaths() {
    const seq = (this._pathSeq = (this._pathSeq || 0) + 1);
    let paths = [];
    if (this.type?.value === 'variable' && this.edges.items.length) {
      try { paths = (await this.app.kernel.call('filletPaths', { index: this.index() - 1, edges: quickRefs(this.edges.items) })).paths || []; } catch { paths = []; }
    }
    if (seq !== this._pathSeq || !this.dlg?.el.isConnected) return;
    this.paths = paths;
    this.drawTags();
  }

  /** Variable: tags in the canvas where each fillet starts and ends and at each point, with their radii. */
  drawTags() {
    for (const l of this.tags) l.remove();
    this.tags = [];
    if (this.type?.value !== 'variable' || !this.dlg?.el.isConnected) return;
    const vp = this.app.vp;
    const size = (inp) => (inp.ok ? this.app.fmtLen(inp.value) : '—');
    const tag = (text, p, bodyId) => { if (p) this.tags.push(vp.addLabel(h('div', { class: 'member-lbl' }, text), p, { dy: -14, bodyId })); };
    for (const path of this.paths) {
      const pts = path.pts || [];
      if (!pts.length) continue;
      // name · size (the family's separator: "Point 1 3/8"" would read as one and three eighths)
      if (path.closed) tag(`Start / End · ${size(this.rStart)}`, pts[0], path.body);
      else { tag(`Start · ${size(this.rStart)}`, pts[0], path.body); tag(`End · ${size(this.rEnd)}`, pts[pts.length - 1], path.body); }
      this.slots.slice(0, this.nPoints).forEach((s, k) => {
        if (s.t.ok && s.t.value > 0 && s.t.value < 1) tag(`Point ${k + 1} · ${size(s.r)}`, pointAlong(pts, s.t.value), path.body);
      });
    }
  }

  cleanup() {
    this._pathSeq = (this._pathSeq || 0) + 1;
    for (const l of this.tags || []) l.remove();
    this.tags = [];
    super.cleanup();
  }

  /**
   * AI control: Variable's points in one input, [{ position: 0..1 along the edge, radius }] (at most 8; [] takes them
   * all off). Hidden (ignored) unless the Radius Type is Variable.
   */
  automationInputs() {
    return [{
      id: 'points', label: 'Radius Points', type: 'points', row: this.pointsGroup.el,
      hint: `Variable only: the points between the start and the end, [{"position": 0..1 along the edge from its start, "radius": "3/8 in"}] (at most ${MAX_POINTS}; [] takes them all off)`,
      apply: (v) => this.setPoints(v),
    }];
  }
  setPoints(v) {
    const list = v === null || v === undefined ? [] : v;
    if (!Array.isArray(list)) throw inputError('Radius Points (points): a list of {"position": 0..1, "radius": "3/8 in"}');
    if (list.length > MAX_POINTS) throw inputError(`Radius Points (points): at most ${MAX_POINTS} points (got ${list.length})`);
    list.forEach((p, k) => {
      const pos = Array.isArray(p) ? p[0] : (p?.position ?? p?.t);
      const rad = Array.isArray(p) ? p[1] : (p?.radius ?? p?.r);
      if (pos === undefined || rad === undefined) throw inputError(`Radius Points (points)[${k}]: {"position": 0..1, "radius": "3/8 in"}`);
      const s = this.slots[k];
      s.t.expr = String(pos);
      s.r.expr = typeof rad === 'number' ? `${rad} in` : String(rad);
      if (!s.t.ok) throw inputError(`Radius Points (points)[${k}]: position "${pos}" is not a number`);
      if (!s.r.ok) throw inputError(`Radius Points (points)[${k}]: radius "${rad}" is not a length`);
    });
    this.nPoints = list.length;
    this.layout();
    this.dlg._changed(this.slots[0].t.id);
  }
}
export class ChamferCmd extends FeatureCommand {
  async build(d, f) {
    this.edges = d.selection('edges', 'Edges', { filter: new Set(['edge']), multi: true, prompt: 'Select edges' });
    this.dd = d.value('d', 'Distance', { kind: 'length', expr: this.exprOf(f, 'dParam', '1/8 in') });
    if (f) await restoreEdges(this, this.edges, f.edges);
    else { const pre = this.app.selection.filter((s) => s.kind === 'edge'); if (pre.length) this.edges.set(pre); }
  }
  docForm() { if (!this.edges.items.length) return null; return { id: this.editing?.id || '__preview', type: 'chamfer', edges: quickRefs(this.edges.items), dParam: this.dd.value }; }
  async fill(f, doc) { f.edges = (await this.refs(this.edges.items)).map(cleanRef); this.param(f, doc, 'dParam', this.dd, 'length', 'Chamfer distance'); }
}

// =============================================================================== SHELL
export class ShellCmd extends FeatureCommand {
  async build(d, f) {
    this.faces = d.selection('faces', 'Faces/Body', { filter: new Set(['face', 'body']), multi: true, prompt: 'Select faces to remove (or a body)' });
    this.t = d.value('t', 'Inside Thickness', { kind: 'length', expr: this.exprOf(f, 'tParam', '0.0598 in') });
    this.dir = d.dropdown('direction', 'Direction', [{ value: 'inside', label: 'Inside' }, { value: 'outside', label: 'Outside' }], f?.direction || 'inside');
    if (f) await restorePicks(this, this.faces, f.faces, { extra: (f.bodies || []).map((b) => ({ kind: 'body', bodyId: b })) });
  }
  docForm() {
    if (!this.faces.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'shell', faces: quickRefs(this.faces.items), bodies: this.faces.items.filter((i) => i.kind === 'body').map((i) => i.bodyId), tParam: this.t.value, direction: this.dir.value };
  }
  async fill(f, doc) {
    f.faces = await this.refs(this.faces.items.filter((i) => i.kind === 'face'));
    f.bodies = this.faces.items.filter((i) => i.kind === 'body').map((i) => i.bodyId);
    f.direction = this.dir.value;
    this.param(f, doc, 'tParam', this.t, 'length', 'Shell thickness');
  }
}

// =============================================================================== COMBINE
export class CombineCmd extends FeatureCommand {
  async build(d, f) {
    this.target = d.selection('target', 'Target Body', { filter: new Set(['body', 'face']), prompt: 'Select the target body' });
    this.tools = d.selection('tools', 'Tool Bodies', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select tool bodies' });
    this.op = d.dropdown('op', 'Operation', OPS.filter((o) => o.value !== 'new' && o.value !== 'newComp'), f?.op || 'join');
    this.newBody = d.check('newBody', 'New Body', !!f?.newBody);
    this.keep = d.check('keepTools', 'Keep Tools', !!f?.keepTools);
    if (f) { this.target.set([{ kind: 'body', bodyId: f.target }]); this.tools.set((f.tools || []).map((b) => ({ kind: 'body', bodyId: b }))); }
  }
  acceptPick(sel, it) { if (it.kind === 'face') { it.kind = 'body'; delete it.i; } return true; }
  docForm() {
    if (!this.target.items.length || !this.tools.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'combine', target: this.target.items[0].bodyId, tools: this.tools.items.map((i) => i.bodyId).filter((b) => b !== this.target.items[0].bodyId), op: this.op.value, keepTools: this.keep.value, newBody: this.newBody.value };
  }
  async fill(f) { Object.assign(f, this.docForm(), { id: f.id, name: f.name, type: 'combine' }); }
}

// =============================================================================== MOVE / COPY
// Move/Copy (five move types, the handle, Set Pivot, anchors carried along) lives in ./move.js
export { MoveCmd };

// =============================================================================== MIRROR
export class MirrorCmd extends FeatureCommand {
  async build(d, f) {
    this.bodies = d.selection('bodies', 'Bodies', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select bodies to mirror' });
    this.plane = d.selection('plane', 'Mirror Plane', { filter: new Set(['plane', 'face']), prompt: 'Select a plane or planar face' });
    this.join = d.dropdown('op', 'Operation', [{ value: 'new', label: 'New Body' }, { value: 'join', label: 'Join' }], f?.join ? 'join' : 'new');
    this.app.constructLayer.force(true);
    if (f) { this.bodies.set((f.bodies || []).map((b) => ({ kind: 'body', bodyId: b }))); await restoreStored(this, this.plane, f.plane, planeItem); }
    else { const pre = this.app.selection.filter((s) => s.kind === 'body'); if (pre.length) this.bodies.set(pre); }
  }
  acceptPick(sel, it) { if (sel === this.bodies && it.kind === 'face') { it.kind = 'body'; delete it.i; } return true; }
  docForm() {
    if (!this.bodies.items.length || !this.plane.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'mirror', bodies: [...new Set(this.bodies.items.map((i) => i.bodyId))], plane: planeRefQuick(this.plane.items[0]), join: this.join.value === 'join' };
  }
  async fill(f) {
    f.bodies = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    f.plane = await planeRef(this.app, this.plane.items[0], this.index() - 1);
    f.join = this.join.value === 'join';
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

// =============================================================================== PATTERNS
export class RectPatternCmd extends FeatureCommand {
  async build(d, f) {
    this.bodies = d.selection('bodies', 'Bodies', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select bodies to pattern' });
    this.dir1 = d.selection('dir1', 'Direction 1', { filter: new Set(['axis', 'edge', 'sketchLine']), prompt: 'Select a direction (edge or axis)' });
    this.n1 = d.value('n1', 'Quantity', { kind: 'count', expr: this.exprOf(f, 'n1Param', '3') });
    this.s1 = d.value('s1', 'Distance', { kind: 'length', expr: this.exprOf(f, 's1Param', '12 in') });
    this.spacing = d.dropdown('spacing', 'Distance Type', [{ value: 'spacing', label: 'Spacing' }, { value: 'extent', label: 'Extent' }], f?.extent1 ? 'extent' : 'spacing');
    this.flip1 = d.check('flip1', 'Flip Direction', !!f?.flip1);
    this.g2 = d.group('DIRECTION 2', { collapsed: !f?.dir2 });
    this.dir2 = d.selection('dir2', 'Direction 2', { filter: new Set(['axis', 'edge', 'sketchLine']), prompt: 'Optional second direction', min: 0 });
    this.n2 = d.value('n2', 'Quantity', { kind: 'count', expr: this.exprOf(f, 'n2Param', '1') });
    this.s2 = d.value('s2', 'Distance', { kind: 'length', expr: this.exprOf(f, 's2Param', '12 in') });
    d.endGroup();
    this.join = d.check('join', 'Join to original', !!f?.join);
    this.app.constructLayer.force(true);
    if (f) { this.bodies.set((f.bodies || []).map((b) => ({ kind: 'body', bodyId: b }))); await restoreStored(this, this.dir1, f.dir1, axisItem); if (f.dir2) await restoreStored(this, this.dir2, f.dir2, axisItem); }
    else { const pre = this.app.selection.filter((s) => s.kind === 'body'); if (pre.length) this.bodies.set(pre); }
  }
  acceptPick(sel, it) { if (sel === this.bodies && it.kind === 'face') { it.kind = 'body'; delete it.i; } return true; }
  docForm() {
    if (!this.bodies.items.length || !this.dir1.items.length) return null;
    return {
      id: this.editing?.id || '__preview', type: 'pattern', kind: 'rect', bodies: [...new Set(this.bodies.items.map((i) => i.bodyId))],
      dir1: axisRefQuick(this.dir1.items[0]), n1Param: this.n1.value, s1Param: this.s1.value, extent1: this.spacing.value === 'extent', flip1: this.flip1.value,
      dir2: this.dir2.items.length ? axisRefQuick(this.dir2.items[0]) : null, n2Param: this.n2.value, s2Param: this.s2.value, extent2: this.spacing.value === 'extent',
      join: this.join.value,
    };
  }
  async fill(f, doc) {
    f.kind = 'rect';
    f.bodies = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    f.dir1 = await axisRef(this.app, this.dir1.items[0], this.index() - 1);
    f.dir2 = this.dir2.items.length ? await axisRef(this.app, this.dir2.items[0], this.index() - 1) : null;
    f.extent1 = f.extent2 = this.spacing.value === 'extent';
    f.flip1 = this.flip1.value; f.join = this.join.value;
    this.param(f, doc, 'n1Param', this.n1, 'count', 'Pattern quantity');
    this.param(f, doc, 's1Param', this.s1, 'length', 'Pattern distance');
    if (f.dir2) { this.param(f, doc, 'n2Param', this.n2, 'count', 'Pattern quantity 2'); this.param(f, doc, 's2Param', this.s2, 'length', 'Pattern distance 2'); }
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

export class CircPatternCmd extends FeatureCommand {
  async build(d, f) {
    this.bodies = d.selection('bodies', 'Bodies', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select bodies to pattern' });
    this.axis = d.selection('axis', 'Axis', { filter: new Set(['axis', 'edge', 'sketchLine', 'face']), prompt: 'Select the axis' });
    this.n = d.value('n', 'Quantity', { kind: 'count', expr: this.exprOf(f, 'nParam', '6') });
    this.type = d.dropdown('type', 'Type', [{ value: 'full', label: 'Full' }, { value: 'angle', label: 'Angle' }], f && !f.full ? 'angle' : 'full');
    this.ang = d.value('angle', 'Total Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '180 deg') });
    this.join = d.check('join', 'Join to original', !!f?.join);
    this.app.constructLayer.force(true);
    if (f) { this.bodies.set((f.bodies || []).map((b) => ({ kind: 'body', bodyId: b }))); await restoreStored(this, this.axis, f.axis, axisItem); }
    else { const pre = this.app.selection.filter((s) => s.kind === 'body'); if (pre.length) this.bodies.set(pre); }
    d.onChange(() => { this.dlg.show('angle', this.type.value === 'angle'); this.dlg.refresh(); });
    this.dlg.show('angle', this.type.value === 'angle');
  }
  acceptPick(sel, it) { if (sel === this.bodies && it.kind === 'face') { it.kind = 'body'; delete it.i; } return true; }
  docForm() {
    if (!this.bodies.items.length || !this.axis.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'pattern', kind: 'circ', bodies: [...new Set(this.bodies.items.map((i) => i.bodyId))], axis: axisRefQuick(this.axis.items[0]), nParam: this.n.value, full: this.type.value === 'full', angleParam: this.ang.value, join: this.join.value };
  }
  async fill(f, doc) {
    f.kind = 'circ';
    f.bodies = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    f.axis = await axisRef(this.app, this.axis.items[0], this.index() - 1);
    f.full = this.type.value === 'full'; f.join = this.join.value;
    this.param(f, doc, 'nParam', this.n, 'count', 'Pattern quantity');
    if (!f.full) this.param(f, doc, 'angleParam', this.ang, 'angle', 'Pattern angle');
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

// =============================================================================== HOLE
export class HoleCmd extends FeatureCommand {
  async build(d, f) {
    this.pts = d.selection('points', 'Sketch Points', { filter: new Set(['sketchPoint']), multi: true, prompt: 'Select sketch points (hole centers)' });
    this.kind = d.dropdown('kind', 'Hole Type', [{ value: 'simple', label: 'Simple' }, { value: 'counterbore', label: 'Counterbore' }, { value: 'countersink', label: 'Countersink' }], f?.kind || 'simple');
    this.dia = d.value('dia', 'Diameter', { kind: 'length', expr: this.exprOf(f, 'diaParam', '13/32 in') });
    this.ext = d.dropdown('extent', 'Extents', [{ value: 'distance', label: 'Distance' }, { value: 'all', label: 'All' }], f?.through ? 'all' : 'distance');
    this.depth = d.value('depth', 'Depth', { kind: 'length', expr: this.exprOf(f, 'depthParam', '1/2 in') });
    this.cbDia = d.value('cbDia', 'C-Bore Diameter', { kind: 'length', expr: this.exprOf(f, 'cbDiaParam', '5/8 in') });
    this.cbDepth = d.value('cbDepth', 'C-Bore Depth', { kind: 'length', expr: this.exprOf(f, 'cbDepthParam', '1/4 in') });
    this.csDia = d.value('csDia', 'C-Sink Diameter', { kind: 'length', expr: this.exprOf(f, 'csDiaParam', '3/4 in') });
    this.flipC = d.check('flip', 'Flip Direction', !!f?.flip);
    if (f) this.pts.set((f.points || []).map((p) => ({ kind: 'sketchPoint', sketch: p.sketch, id: p.id, key: `${p.sketch}:${p.id}` })));
    d.onChange(() => this.layout());
    this.layout();
  }
  layout() {
    const k = this.kind.value;
    this.dlg.show('depth', this.ext.value === 'distance');
    this.dlg.show('cbDia', k === 'counterbore'); this.dlg.show('cbDepth', k === 'counterbore'); this.dlg.show('csDia', k === 'countersink');
    this.dlg.refresh();
  }
  docForm() {
    if (!this.pts.items.length) return null;
    return {
      id: this.editing?.id || '__preview', type: 'hole', points: this.pts.items.map((p) => ({ kind: 'sketchPoint', sketch: p.sketch, id: p.id })),
      kind: this.kind.value, through: this.ext.value === 'all', diaParam: this.dia.value, depthParam: this.depth.value,
      cbDiaParam: this.cbDia.value, cbDepthParam: this.cbDepth.value, csDiaParam: this.csDia.value, flip: this.flipC.value,
    };
  }
  async fill(f, doc) {
    f.points = this.pts.items.map((p) => ({ kind: 'sketchPoint', sketch: p.sketch, id: p.id }));
    f.kind = this.kind.value; f.through = this.ext.value === 'all'; f.flip = this.flipC.value;
    this.param(f, doc, 'diaParam', this.dia, 'length', 'Hole diameter');
    if (!f.through) this.param(f, doc, 'depthParam', this.depth, 'length', 'Hole depth');
    if (f.kind === 'counterbore') { this.param(f, doc, 'cbDiaParam', this.cbDia, 'length', 'C-bore dia'); this.param(f, doc, 'cbDepthParam', this.cbDepth, 'length', 'C-bore depth'); }
    if (f.kind === 'countersink') this.param(f, doc, 'csDiaParam', this.csDia, 'length', 'C-sink dia');
  }
}

// =============================================================================== PRESS PULL
export class PressPullCmd extends FeatureCommand {
  async build(d, f) {
    this.face = d.selection('face', 'Face', { filter: new Set(['face', 'edge']), prompt: 'Select a planar face (or an edge to fillet)' });
    this.dd = d.value('d', 'Distance', { kind: 'length', expr: this.exprOf(f, 'dParam', '1/4 in') });
    if (f) await restorePicks(this, this.face, [f.face], { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }) });
    else { const pre = this.app.selection.filter((s) => s.kind === 'face'); if (pre.length) this.face.set(pre.slice(0, 1)); }
    // (0.107.0) the arrow on the face's middle, along its normal, with its value box (as Extrude's)
    this.arrow = null;
    this.updateManips = () => {
      const spot = this.face.items[0]?.kind === 'face' ? arrowSpotOf(this.app, this.face.items[0]) : null;
      if (!spot) { if (this.arrow && !this.arrow.dragging) { this.arrow.dispose(); this.arrow = null; this.manips = []; } return; }
      if (!this.arrow) { this.arrow = new DistanceArrow(this.app, { input: this.dd, origin: spot.p, dir: spot.n }); this.manips = [this.arrow]; }
      else this.arrow.set(spot.p, spot.n);
    };
    this.updateManips();
  }
  acceptPick(sel, it) {
    if (it.kind === 'edge') {
      // Press Pull on an edge = fillet
      this.cleanup();
      this.app.setSelection([it]);
      this.app.runCommand('fillet');
      return false;
    }
    return true;
  }
  docForm() { if (!this.face.items.length) return null; const it = this.face.items[0]; return { id: this.editing?.id || '__preview', type: 'presspull', face: it.sig ? it : { kind: 'face', body: it.bodyId, index: it.i }, dParam: this.dd.value }; }
  async fill(f, doc) { f.face = await this.app.refFor(this.face.items[0], this.index() - 1); this.param(f, doc, 'dParam', this.dd, 'length', 'Press pull'); }
}

// =============================================================================== BOX / CYLINDER (primitives on a plane)
export class PrimitiveCmd extends FeatureCommand {
  async build(d, f) {
    this.shape = this.def.shape;
    this.plane = d.selection('plane', 'Plane', { filter: new Set(['plane', 'face']), prompt: 'Select a plane or planar face' });
    if (this.shape === 'box') {
      this.w = d.value('w', 'Length', { kind: 'length', expr: this.exprOf(f, 'wParam', '12 in') });
      this.l = d.value('l', 'Width', { kind: 'length', expr: this.exprOf(f, 'lParam', '6 in') });
    } else this.r = d.value('dia', 'Diameter', { kind: 'length', expr: this.diameterExpr(f) }); // (0.86.0) id dia: it is a diameter
    this.hh = d.value('h', 'Height', { kind: 'length', expr: this.exprOf(f, 'hParam', '4 in') });
    this.op = d.dropdown('op', 'Operation', OPS, f?.op || (this.app.vp.bodies.size ? 'join' : 'new'));
    this.app.constructLayer.force(true);
    if (f) {
      // the pick the placement came from (newer files), else the stored placement itself
      if (f.planeRef) this.plane.set(f.planeRef.kind === 'face' ? [{ ...f.planeRef.ref, kind: 'face', bodyId: f.planeRef.ref.body }] : planeItem(f.planeRef));
      else if (f.plane?.kind === 'origin') this.plane.set(planeItem(f.plane));
      else if (f.plane) this.plane.set([{ kind: 'plane', ref: { kind: 'stored', plane: f.plane }, key: 'plane:stored' }]);
    } else {
      // the XY plane of the active component (where it is now), else the top level's
      const act = this.app.doc.activeComp;
      this.plane.set(planeItem({ kind: 'origin', name: 'XY', ...(act ? { comp: act } : {}) }));
    }
  }
  /** Diameter expression of a cylinder: its diameter parameter, or (older files) twice its radius expression. */
  diameterExpr(f) {
    if (!f) return '6 in';
    if (f.dParam && this.app.doc.data.params[f.dParam]) return this.app.doc.data.params[f.dParam].expr;
    const r = f.rParam && this.app.doc.data.params[f.rParam]?.expr;
    if (!r) return '6 in';
    const m = /^\((.*)\) \/ 2$/.exec(r.trim());
    return m ? m[1] : `2 * (${r})`;
  }
  async frameOf() {
    const it = this.plane.items[0];
    if (!it) return null;
    if (it.kind === 'plane' && it.ref.kind === 'origin') return { kind: 'origin', name: it.ref.name, ...(it.ref.comp ? { comp: it.ref.comp } : {}) };
    if (it.kind === 'plane' && it.ref.kind === 'stored') return it.ref.plane; // an older placement kept as it was
    if (it.kind === 'face') {
      let i = it.i;
      if (i === undefined && it.sig) {
        const r = await this.app.kernel.call('resolveRefs', { index: this.index() - 1, refs: [{ kind: 'face', body: it.bodyId, sig: it.sig }] });
        i = r?.[0]?.i;
        if (i === undefined) return null;
      }
      const r = await this.app.kernel.call('faceFrame', { index: this.index() - 1, bodyId: it.bodyId, i });
      return { kind: 'faceFrame', frame: r.frame };
    }
    if (it.kind === 'plane' && it.ref.kind === 'cplane') { const fr = this.app.regen.planes.get(it.ref.id); return fr ? { kind: 'frame', frame: fr } : null; }
    return null;
  }
  changed() {
    this.frameOf().then((pl) => { this._plane = pl; super.changed(); });
  }
  docForm() {
    if (!this._plane) return null;
    const f = { id: this.editing?.id || '__preview', type: 'primitive', shape: this.shape, plane: this._plane, hParam: this.hh.value, op: this.op.value };
    if (this.shape === 'box') { f.wParam = this.w.value; f.lParam = this.l.value; f.p0 = [-this.w.value / 2, -this.l.value / 2]; }
    else { f.rParam = this.r.value / 2; f.center = [0, 0]; }
    return f;
  }
  async fill(f, doc) {
    f.shape = this.shape; f.plane = this._plane || await this.frameOf(); f.op = this.op.value;
    // remember what the placement was picked from, so an edit shows (and re-resolves) it
    const it = this.plane.items[0];
    if (it?.kind === 'face') f.planeRef = { kind: 'face', ref: it.sig ? { kind: 'face', body: it.bodyId, sig: it.sig } : await this.app.refFor(it, this.index() - 1) };
    else if (it?.kind === 'plane' && it.ref.kind !== 'stored') f.planeRef = it.ref;
    this.param(f, doc, 'hParam', this.hh, 'length', 'Height');
    if (this.shape === 'box') {
      this.param(f, doc, 'wParam', this.w, 'length', 'Length'); this.param(f, doc, 'lParam', this.l, 'length', 'Width');
      f.p0 = [-this.w.value / 2, -this.l.value / 2];
    } else {
      // the user-facing parameter is the diameter; the radius parameter the kernel reads is derived from it
      this.param(f, doc, 'dParam', this.r, 'length', 'Diameter');
      const rExpr = `${f.dParam} / 2`;
      if (f.rParam && doc.data.params[f.rParam]) doc.setParamExpr(f.rParam, rExpr);
      else f.rParam = doc.newParam(rExpr, 'length', f.id, 'Radius');
      f.center = [0, 0];
    }
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

export const SOLID_COMMANDS = { ExtrudeCmd, RevolveCmd, SweepCmd, LoftCmd, FilletCmd, ChamferCmd, ShellCmd, CombineCmd, MoveCmd, MirrorCmd, RectPatternCmd, CircPatternCmd, HoleCmd, PressPullCmd, PrimitiveCmd };
