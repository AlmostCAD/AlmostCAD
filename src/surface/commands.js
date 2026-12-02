// (0.113.0 c118f) The SURFACE tab's dialogs. Each is a timeline step with a preview, its sizes parameters (expressions
// in every distance and angle box), an Edit dialog (double-click the step) and AI control through add_feature /
// edit_feature with its inputs by id. Kernel: kernel/features/surface.js; payloads: surface/resolve.js.
import { FeatureCommand, quickRefs, restorePicks, restoreStored, inputError } from '../commands/feature.js';
import { splitProfiles, profileItems, axisRef, axisRefQuick, axisItem, hideConsumedSketches } from '../commands/solid.js';
import { planeItem } from '../commands/construct.js';
import { curveEnds, pt } from '../sketch/model.js';
import { h } from '../ui/dom.js';
import * as THREE from 'three';
import { COLORS } from '../view/viewport.js';
import { plural, pickCount } from '../ui/words.js'; // (0.116.0 m116: the shared count words)
import './resolve.js';

export const SURF_OPS = [{ value: 'new', label: 'New Body' }, { value: 'newComp', label: 'New Component' }];
export const SIDES = [{ value: 'one', label: 'One Side' }, { value: 'two', label: 'Two Sides' }, { value: 'symmetric', label: 'Symmetric' }];
const INPUT_FILTER = new Set(['sketchCurve', 'edge', 'profile']);
const isSurfaceBody = (app, id) => (app.bodyList || []).find((b) => b.id === id)?.kind === 'surface';
const curveItem = (c) => ({ kind: 'sketchCurve', sketch: c.sketch, id: c.id, key: `${c.sketch}:${c.id}` });

// ------------------------------------------------------------------ inputs: curves, edges, profiles
/** A sketch curve's chain: the curves joined end to end with it in its sketch (by where their ends are). */
export function chainOf(sk, id) {
  const key = (pid) => { const p = pt(sk, pid); return p ? `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)}` : null; };
  const endsOf = (cid) => curveEnds(sk.ents[cid]).map(key).filter(Boolean);
  const curves = Object.keys(sk.ents).filter((k) => { const e = sk.ents[k]; return e && !e.cons && ['line', 'arc', 'spline', 'cspline', 'earc', 'conic'].includes(e.t); });
  const out = new Set([id]);
  const open = [...endsOf(id)];
  const seen = new Set(open);
  while (open.length) {
    const p = open.pop();
    for (const c of curves) {
      if (out.has(c)) continue;
      const es = endsOf(c);
      if (!es.includes(p)) continue;
      out.add(c);
      for (const q of es) if (!seen.has(q)) { seen.add(q); open.push(q); }
    }
  }
  return [...out];
}

/** The doc form of an input box's picks (sketch curves, model edges, closed profiles). quick: for a preview. */
export function inputQuick(items) {
  return {
    curves: items.filter((i) => i.kind === 'sketchCurve').map((i) => ({ sketch: i.sketch, id: i.id })),
    edges: quickRefs(items.filter((i) => i.kind === 'edge')),
    profiles: splitProfiles(items).profiles,
  };
}
export async function inputFull(cmd, items) {
  return {
    curves: items.filter((i) => i.kind === 'sketchCurve').map((i) => ({ sketch: i.sketch, id: i.id })),
    edges: await cmd.refs(items.filter((i) => i.kind === 'edge')),
    profiles: splitProfiles(items).profiles,
  };
}
export async function restoreInput(cmd, sel, src) {
  await restorePicks(cmd, sel, [...(src?.curves || []), ...(src?.edges || [])], {
    toItem: (r) => ({ ...r, kind: 'edge', bodyId: r.body }),
    keep: (c) => (c.kind === 'edge' ? null : curveItem(c)),
    extra: profileItems({ profiles: src?.profiles || [] }),
  });
}

/** Commands whose input box takes sketch curves: a click on one picks its whole chain (Chain Curves). */
class SurfaceCmd extends FeatureCommand {
  chainRow(d, f) {
    this.chain = d.check('chain', 'Chain Curves', f ? f.chain !== false : true);
    this.chain.row.title = 'A click on a sketch curve picks every curve joined end to end with it';
  }
  /** A sketch curve picked with Chain Curves on: its whole chain goes in (or comes out, when it was all in). */
  chainPick(sel, it) {
    if (it.kind !== 'sketchCurve' || !this.chain?.value) return true;
    const f = this.app.doc.feature(it.sketch);
    if (!f?.sk) return true;
    const ids = chainOf(f.sk, it.id);
    if (ids.length < 2) return true;
    const keys = ids.map((id) => `${it.sketch}:${id}`);
    const have = new Set(sel.items.map((x) => x.key || (x.kind === 'sketchCurve' ? `${x.sketch}:${x.id}` : '')));
    // (0.116.0 m116) a list set by the AI (curves "all", several curves of one chain): the chain is added once and never
    // toggled back out by its next curve (a click on a chain already picked takes it out; a list is a set)
    if (this._aiPick) {
      for (const id of ids) if (id !== it.id && !have.has(`${it.sketch}:${id}`)) sel.items.push(curveItem({ sketch: it.sketch, id }));
      return true;
    }
    if (keys.every((k) => have.has(k))) sel.set(sel.items.filter((x) => !keys.includes(x.key)));
    else sel.set([...sel.items, ...ids.filter((id) => !have.has(`${it.sketch}:${id}`)).map((id) => curveItem({ sketch: it.sketch, id }))]);
    return false;
  }
  acceptPick(sel, it) { return this.chainPick(sel, it); }
  opRow(d, f, ops = SURF_OPS, dflt = 'new') { this.op = d.dropdown('op', 'Operation', ops, f?.op || dflt); }
  get base() { return { id: this.editing?.id || '__preview', type: this.def.featureType }; }
  cleanup() { if (this._construct) this.app.constructLayer.force(false); super.cleanup(); }
  showConstruct() { this._construct = true; this.app.constructLayer.force(true); }
}
const describeInput = (items) => pickCount(items, ['sketchCurve', 'edge', 'profile']);
const dirItems = (r) => (!r ? [] : (r.kind === 'origin' && ['X', 'Y', 'Z'].includes(r.name)) || r.kind === 'caxis' || r.kind === 'sketchLine' || r.kind === 'edge' ? axisItem(r) : planeItem(r));
async function dirRefOf(cmd, it) {
  if (!it) return null;
  if (it.kind === 'plane') return it.ref;
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? { kind: 'face', body: it.body || it.bodyId, sig: it.sig } : await cmd.app.refFor(it, cmd.index() - 1) };
  return axisRef(cmd.app, it, cmd.index() - 1);
}
function dirQuick(it) {
  if (!it) return null;
  if (it.kind === 'plane') return it.ref;
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? { kind: 'face', body: it.body || it.bodyId, sig: it.sig } : { kind: 'face', body: it.bodyId, index: it.i } };
  return axisRefQuick(it);
}
const DIR_FILTER = new Set(['plane', 'face', 'axis', 'edge', 'sketchLine']);

// ------------------------------------------------------------------ Extrude
export class SurfExtrudeCmd extends SurfaceCmd {
  async build(d, f) {
    this.inp = d.selection('profiles', 'Profiles', { filter: INPUT_FILTER, multi: true, prompt: 'Select sketch curves, edges or profiles', describe: describeInput });
    this.chainRow(d, f);
    this.mode = d.dropdown('mode', 'Direction', SIDES, f?.mode || 'one');
    this.d1 = d.value('d1', 'Distance', { kind: 'length', expr: this.exprOf(f, 'd1Param', '1 in') });
    this.d2 = d.value('d2', 'Distance 2', { kind: 'length', expr: this.exprOf(f, 'd2Param', '1 in') });
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.dir = d.selection('dirRef', 'Extrude Direction', { filter: DIR_FILTER, prompt: 'Optional: a plane, flat face, axis or edge to extrude along', min: 0 });
    this.opRow(d, f);
    d.info('Sketch curves extrude square to their sketch; edges along the Extrude Direction (or square to the plane they lie in). A closed profile makes walls with no ends.');
    this.showConstruct();
    if (f) { await restoreInput(this, this.inp, f); if (f.dirRef) await restoreStored(this, this.dir, f.dirRef, dirItems); }
    else this.preselect();
    d.onChange(() => this.layout());
    this.layout();
  }
  preselect() { const pre = this.app.selection.filter((s) => INPUT_FILTER.has(s.kind)); if (pre.length) this.inp.set(pre); }
  layout() { this.dlg.show('d2', this.mode.value === 'two'); this.dlg.show('flip', this.mode.value === 'one'); this.dlg.refresh(); }
  acceptPick(sel, it) { return sel === this.inp ? this.chainPick(sel, it) : true; }
  docForm() {
    if (!this.inp.items.length) return null;
    return { ...this.base, ...inputQuick(this.inp.items), mode: this.mode.value, d1Param: this.d1.value, d2Param: this.d2.value, flip: this.flip.value, dirRef: dirQuick(this.dir.items[0]), op: this.op.value, chain: this.chain.value };
  }
  async fill(f, doc) {
    Object.assign(f, await inputFull(this, this.inp.items));
    f.mode = this.mode.value; f.flip = this.flip.value; f.op = this.op.value; f.chain = this.chain.value;
    f.dirRef = this.dir.items.length ? await dirRefOf(this, this.dir.items[0]) : null;
    this.param(f, doc, 'd1Param', this.d1, 'length', 'Surface extrude distance');
    if (f.mode === 'two') this.param(f, doc, 'd2Param', this.d2, 'length', 'Surface extrude distance 2');
  }
  afterAdd(f, doc) { hideConsumedSketches(doc, f.profiles || []); }
}

// ------------------------------------------------------------------ Revolve
export const REVOLVE_TYPES = [{ value: 'angle', label: 'Angle' }, { value: 'full', label: 'Full' }, { value: 'symmetric', label: 'Symmetric' }, { value: 'two', label: 'Two Sides' }];
export class SurfRevolveCmd extends SurfaceCmd {
  async build(d, f) {
    this.inp = d.selection('profiles', 'Profiles', { filter: INPUT_FILTER, multi: true, prompt: 'Select sketch curves, edges or profiles', describe: describeInput });
    this.chainRow(d, f);
    this.axis = d.selection('axis', 'Axis', { filter: new Set(['sketchLine', 'edge', 'axis']), prompt: 'Select an axis (sketch line, edge or axis)' });
    this.type = d.dropdown('mode', 'Type', REVOLVE_TYPES, f?.mode || 'full');
    this.a1 = d.value('angle1', 'Angle', { kind: 'angle', expr: this.exprOf(f, 'angle1Param', '90 deg') });
    this.a2 = d.value('angle2', 'Angle 2', { kind: 'angle', expr: this.exprOf(f, 'angle2Param', '90 deg') });
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.opRow(d, f);
    this.showConstruct();
    if (f) { await restoreInput(this, this.inp, f); await restoreStored(this, this.axis, f.axis, axisItem); }
    d.onChange(() => this.layout());
    this.layout();
  }
  layout() { this.dlg.show('angle1', this.type.value !== 'full'); this.dlg.show('angle2', this.type.value === 'two'); this.dlg.show('flip', this.type.value === 'angle'); this.dlg.refresh(); }
  acceptPick(sel, it) {
    if (sel === this.axis) return it.kind !== 'sketchCurve' || it.t === undefined || it.t === 'line' || this.app.doc.feature(it.sketch)?.sk.ents[it.id]?.t === 'line';
    return this.chainPick(sel, it);
  }
  docForm() {
    if (!this.inp.items.length || !this.axis.items.length) return null;
    return { ...this.base, ...inputQuick(this.inp.items), axis: axisRefQuick(this.axis.items[0]), mode: this.type.value, angle1Param: this.a1.value, angle2Param: this.a2.value, flip: this.flip.value, op: this.op.value, chain: this.chain.value };
  }
  async fill(f, doc) {
    Object.assign(f, await inputFull(this, this.inp.items));
    f.axis = await axisRef(this.app, this.axis.items[0], this.index() - 1);
    f.mode = this.type.value; f.flip = this.flip.value; f.op = this.op.value; f.chain = this.chain.value;
    if (f.mode !== 'full') this.param(f, doc, 'angle1Param', this.a1, 'angle', 'Surface revolve angle');
    if (f.mode === 'two') this.param(f, doc, 'angle2Param', this.a2, 'angle', 'Surface revolve angle 2');
  }
  afterAdd(f, doc) { hideConsumedSketches(doc, f.profiles || []); }
}

// ------------------------------------------------------------------ Sweep
export const ORIENTATIONS = [{ value: 'perpendicular', label: 'Perpendicular' }, { value: 'parallel', label: 'Parallel' }];
export class SurfSweepCmd extends SurfaceCmd {
  async build(d, f) {
    this.inp = d.selection('profiles', 'Profile', { filter: INPUT_FILTER, multi: true, prompt: 'Select the profile (sketch curves, edges or a profile)', describe: describeInput });
    this.path = d.selection('path', 'Path', { filter: new Set(['sketchCurve', 'edge']), multi: true, prompt: 'Select the path (sketch curves or edges)', describe: describeInput });
    this.chainRow(d, f);
    this.orient = d.dropdown('orientation', 'Orientation', ORIENTATIONS, f?.orientation || 'perpendicular');
    this.opRow(d, f);
    if (f) { await restoreInput(this, this.inp, f); await restoreInput(this, this.path, f.path || {}); }
  }
  docForm() {
    if (!this.inp.items.length || !this.path.items.length) return null;
    return { ...this.base, ...inputQuick(this.inp.items), path: inputQuick(this.path.items), orientation: this.orient.value, op: this.op.value, chain: this.chain.value };
  }
  async fill(f) {
    Object.assign(f, await inputFull(this, this.inp.items));
    f.path = await inputFull(this, this.path.items);
    f.orientation = this.orient.value; f.op = this.op.value; f.chain = this.chain.value;
  }
}

// ------------------------------------------------------------------ Loft
/** Picks in sections: each sketch's curves one section, each body's edges one, each profile one (in the order picked). */
export function groupSections(items) {
  const out = [];
  const keyOf = (i) => (i.kind === 'sketchCurve' ? `s:${i.sketch}` : i.kind === 'edge' ? `b:${i.bodyId || i.body}` : `p:${i.sketch}:${i.key}`);
  for (const it of items) {
    const k = keyOf(it);
    let g = out.find((x) => x.k === k);
    if (!g) { g = { k, items: [] }; out.push(g); }
    g.items.push(it);
  }
  return out.map((g) => g.items);
}
export class SurfLoftCmd extends SurfaceCmd {
  async build(d, f) {
    this.secs = d.selection('sections', 'Profiles', { filter: INPUT_FILTER, multi: true, prompt: 'Select the sections in order (sketch curves, edges or profiles)', describe: (it) => plural(groupSections(it).length, 'section') });
    this.rails = d.selection('rails', 'Rails', { filter: new Set(['sketchCurve', 'edge']), multi: true, prompt: 'Optional: up to two rails the loft runs along', min: 0, describe: (it) => plural(groupSections(it).length, 'rail') });
    this.chainRow(d, f);
    this.closed = d.check('closed', 'Closed', !!f?.closed);
    this.ruled = d.check('ruled', 'Ruled (straight sides)', !!f?.ruled);
    this.ruled.row.title = 'Straight lines from section to section (no rails)';
    this.opRow(d, f);
    d.info('Each sketch picked is one section (its curves chained); edges of one body are one section. With rails the sections run along the first rail; a second rail holds their turn.');
    if (f) {
      const all = (f.sections || []).flatMap((s) => [...(s.curves || []).map(curveItem), ...profileItems({ profiles: s.profiles || [] })]);
      const edges = (f.sections || []).flatMap((s) => s.edges || []);
      await restorePicks(this, this.secs, [...all.filter((x) => x.kind === 'sketchCurve').map((x) => ({ kind: 'curve', sketch: x.sketch, id: x.id })), ...edges], {
        toItem: (r) => ({ ...r, kind: 'edge', bodyId: r.body }), keep: (c) => (c.kind === 'curve' ? curveItem(c) : null), extra: all.filter((x) => x.kind === 'profile'),
      });
      const rails = f.rails || [];
      await restoreInput(this, this.rails, { curves: rails.flatMap((r) => r.curves || []), edges: rails.flatMap((r) => r.edges || []) });
    }
  }
  sectionsOf(items, quick) { return groupSections(items).map((g) => (quick ? inputQuick(g) : g)); }
  docForm() {
    if (groupSections(this.secs.items).length < 2) return null;
    return { ...this.base, sections: this.sectionsOf(this.secs.items, true), rails: this.sectionsOf(this.rails.items, true), closed: this.closed.value, ruled: this.ruled.value, op: this.op.value, chain: this.chain.value };
  }
  problem() {
    if (this.secs && this.secs.items.length && groupSections(this.secs.items).length < 2) return 'Select two or more sections (curves of two sketches, or edges of two bodies)';
    if (this.rails && groupSections(this.rails.items).length > 2) return 'A loft takes at most two rails';
    return null;
  }
  async fill(f) {
    f.sections = [];
    for (const g of groupSections(this.secs.items)) f.sections.push(await inputFull(this, g));
    f.rails = [];
    for (const g of groupSections(this.rails.items)) f.rails.push(await inputFull(this, g));
    f.closed = this.closed.value; f.ruled = this.ruled.value; f.op = this.op.value; f.chain = this.chain.value;
  }
}

// ------------------------------------------------------------------ Patch
export const CONTINUITY = [{ value: 'connected', label: 'Connected' }, { value: 'tangent', label: 'Tangent' }, { value: 'curvature', label: 'Curvature' }];
export const PATCH_OPS = [...SURF_OPS, { value: 'stitch', label: 'Stitch' }];
export class PatchCmd extends SurfaceCmd {
  async build(d, f) {
    this.inp = d.selection('boundary', 'Boundary Edges', { filter: INPUT_FILTER, multi: true, prompt: 'Select a closed loop of edges or sketch curves (or a profile)', describe: describeInput });
    this.chainRow(d, f);
    this.cont = d.dropdown('continuity', 'Continuity', CONTINUITY, f?.continuity || 'connected');
    this.cont.row.title = 'How the patch meets the faces its edges belong to: Connected (it only touches), Tangent (no crease), Curvature (it bends on as they do)';
    this.opRow(d, f, PATCH_OPS);
    d.info('Tangent and Curvature follow the faces of the picked model edges; sketch curves are only Connected. Stitch sews the patch into the surfaces whose edges it fills.');
    if (f) await restoreInput(this, this.inp, f);
  }
  docForm() {
    if (!this.inp.items.length) return null;
    return { ...this.base, ...inputQuick(this.inp.items), continuity: this.cont.value, op: this.op.value, chain: this.chain.value };
  }
  async fill(f) { Object.assign(f, await inputFull(this, this.inp.items)); f.continuity = this.cont.value; f.op = this.op.value; f.chain = this.chain.value; }
}

// ------------------------------------------------------------------ Ruled
export const RULED_TYPES = [{ value: 'tangent', label: 'Tangent' }, { value: 'normal', label: 'Normal' }, { value: 'direction', label: 'Direction' }];
export class RuledCmd extends SurfaceCmd {
  async build(d, f) {
    this.edges = d.selection('edges', 'Edges', { filter: new Set(['edge']), multi: true, prompt: 'Select edges to grow a strip off', describe: (it) => plural(it.length, 'edge') });
    this.type = d.dropdown('type2', 'Type', RULED_TYPES, f?.type2 || 'tangent');
    this.d = d.value('d', 'Distance', { kind: 'length', expr: this.exprOf(f, 'dParam', '1 in') });
    this.angle = d.value('angle', 'Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '0 deg') });
    this.dir = d.selection('dirRef', 'Direction', { filter: DIR_FILTER, prompt: 'Select a plane, flat face, axis or edge to run along', min: 0 });
    this.flip = d.check('flip', 'Flip', !!f?.flip);
    this.alt = d.check('alternate', 'Alternate Face', !!f?.alternate);
    this.alt.row.title = 'An edge of a solid: follow its other face';
    this.opRow(d, f);
    this.showConstruct();
    if (f) { await restorePicks(this, this.edges, f.edges || []); if (f.dirRef) await restoreStored(this, this.dir, f.dirRef, dirItems); }
    d.onChange(() => this.layout());
    this.layout();
  }
  layout() {
    const dir = this.type.value === 'direction';
    this.dlg.show('dirRef', dir); this.dlg.show('angle', !dir);
    this.dir.min = dir ? 1 : 0;
    this.dlg.refresh();
  }
  acceptPick() { return true; }
  docForm() {
    if (!this.edges.items.length) return null;
    return { ...this.base, edges: quickRefs(this.edges.items), type2: this.type.value, dParam: this.d.value, angleParam: this.angle.value, dirRef: dirQuick(this.dir.items[0]), flip: this.flip.value, alternate: this.alt.value, op: this.op.value };
  }
  async fill(f, doc) {
    f.edges = await this.refs(this.edges.items);
    f.type2 = this.type.value; f.flip = this.flip.value; f.alternate = this.alt.value; f.op = this.op.value;
    f.dirRef = f.type2 === 'direction' && this.dir.items.length ? await dirRefOf(this, this.dir.items[0]) : null;
    this.param(f, doc, 'dParam', this.d, 'length', 'Ruled distance');
    if (f.type2 !== 'direction') this.param(f, doc, 'angleParam', this.angle, 'angle', 'Ruled angle');
  }
}

// ------------------------------------------------------------------ Offset
export class OffsetSurfCmd extends SurfaceCmd {
  async build(d, f) {
    this.faces = d.selection('faces', 'Faces', { filter: new Set(['face']), multi: true, prompt: 'Select faces of a surface or a solid', describe: (it) => plural(it.length, 'face') });
    this.d = d.value('d', 'Offset Distance', { kind: 'length', expr: this.exprOf(f, 'dParam', '1/4 in') });
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.opRow(d, f);
    if (f) await restorePicks(this, this.faces, f.faces || []);
    else { const pre = this.app.selection.filter((s) => s.kind === 'face'); if (pre.length) this.faces.set(pre); }
  }
  acceptPick() { return true; }
  docForm() { return this.faces.items.length ? { ...this.base, faces: quickRefs(this.faces.items), dParam: this.d.value, flip: this.flip.value, op: this.op.value } : null; }
  async fill(f, doc) { f.faces = await this.refs(this.faces.items); f.flip = this.flip.value; f.op = this.op.value; this.param(f, doc, 'dParam', this.d, 'length', 'Surface offset'); }
}

// ------------------------------------------------------------------ Boundary Fill
export const FILL_OPS = [{ value: 'join', label: 'Join' }, { value: 'cut', label: 'Cut' }, { value: 'intersect', label: 'Intersect' }, { value: 'new', label: 'New Body' }, { value: 'newComp', label: 'New Component' }];
const CELL_COLOR = COLORS.preview; // (0.116.0 m116: the viewport's preview colour, was a literal of the accent)
export class BoundaryFillCmd extends SurfaceCmd {
  async build(d, f) {
    this.tools = d.selection('tools', 'Tools', { filter: new Set(['body', 'face', 'plane']), multi: true, prompt: 'Select surfaces, bodies or planes that close off a space', describe: (it) => plural(it.length, 'tool') });
    this.cellBox = h('div', { class: 'ac-list', role: 'list' });
    d.custom(this.cellBox, 'Cells');
    this.picked = new Set();   // cell numbers ticked
    this.all = d.check('all', 'All Cells', !!f?.all);
    this.removeTools = d.check('removeTools', 'Remove Tools', !!f?.removeTools);
    this.removeTools.row.title = 'Surface bodies used as tools go once the fill is made';
    this.opRow(d, f, FILL_OPS, f?.op || (this.app.vp.bodies.size && [...this.app.vp.bodies.values()].some((b) => b.kind !== 'surface') ? 'join' : 'new'));
    this.showConstruct();
    this.cells = [];
    this.savedCells = f?.cells || [];
    if (f) {
      const items = [];
      for (const t of f.tools || []) items.push(...(t.kind === 'body' ? [{ kind: 'body', bodyId: t.body }] : planeItem(t.plane || t)));
      this.tools.set(items);
    }
    d.onChange((id) => { if (id === 'tools') this.loadCells(); });
    this.loadCells();
  }
  acceptPick(sel, it) {
    if (sel === this.tools && it.kind === 'face') { it.kind = 'body'; delete it.i; delete it.p; }
    return true;
  }
  toolList() {
    return this.tools.items.map((it) => (it.kind === 'body' ? { kind: 'body', body: it.bodyId } : { kind: 'plane', plane: it.ref }));
  }
  /** The cells the tools make, asked of the kernel; listed with a box each and drawn in the canvas to click. (0.116.0
   * m116: OK waits for the cells being worked out: the AI's add_feature pressed OK before they came back, and every
   * tool list - a solid, a plane - was refused as closing off no space) */
  loadCells() {
    const p = this._loadCells().finally(() => { if (this._pending === p) this._pending = null; });
    this._pending = p;
    return p;
  }
  async cellsSettled() { while (this._pending) await this._pending; }
  async _loadCells() {
    const tok = (this._tok = (this._tok || 0) + 1);
    this.cells = [];
    if (this.tools.items.length) {
      try { this.cells = (await this.app.kernel.call('surfaceAnalysis', { index: this.index() - 1, what: 'cells', tools: this.toolList() })).cells || []; } catch (e) { this.cells = []; this.cellError = e.message; }
    }
    if (tok !== this._tok) return;
    // the cells picked before (an edit, or the tools changed): the ones holding a picked point
    if (this.savedCells.length && this.cells.length) {
      this.picked = new Set(this.cells.filter((c) => this.savedCells.some((p) => near(p, c.inside, c))).map((c) => c.k));
      this.savedCells = [];
    } else this.picked = new Set([...this.picked].filter((k) => k < this.cells.length));
    this.renderCells();
    this.drawCells();
    this.changed();
  }
  renderCells() {
    const box = this.cellBox;
    box.innerHTML = '';
    if (!this.tools.items.length) { box.append(h('span', null, 'Select the tools first')); return; }
    if (!this.cells.length) { box.append(h('span', null, 'No closed cells: the tools must meet all round')); return; }
    this.cells.forEach((c) => {
      const cb = h('input', { type: 'checkbox' });
      cb.checked = this.all.value || this.picked.has(c.k);
      cb.disabled = this.all.value;
      cb.onchange = () => { if (cb.checked) this.picked.add(c.k); else this.picked.delete(c.k); this.drawCells(); this.changed(); };
      box.append(h('label', { class: 'chk ac-row', role: 'listitem' }, cb, h('span', null, `Cell ${c.k + 1} · ${c.v.toFixed(4)} in³`)));
    });
  }
  drawCells() {
    const vp = this.app.vp;
    this.clearCells();
    const g = new THREE.Group();
    g.name = 'surf-cells';
    for (const c of this.cells) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(c.mesh.positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(c.mesh.normals, 3));
      geo.setIndex(new THREE.BufferAttribute(c.mesh.indices, 1));
      const on = this.all.value || this.picked.has(c.k);
      const mat = new THREE.MeshStandardMaterial({ color: CELL_COLOR, transparent: true, opacity: on ? 0.45 : 0.12, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat);
      m.userData = { cell: c.k, noPick: true };
      m.renderOrder = 3;
      g.add(m);
    }
    vp.groups.overlay.add(g);
    this.cellGroup = g;
    vp.requestRender();
  }
  clearCells() { if (this.cellGroup) { this.app.vp.groups.overlay.remove(this.cellGroup); this.app.vp.disposeObject(this.cellGroup); this.cellGroup = null; } }
  /** A click on a cell in the canvas ticks it (or unticks it) while the Tools box is not the one picking. */
  click(info) {
    if (this.dlg?.activeSel === this.tools && this.tools.items.length === 0) return super.click(info);
    const hit = this.cellAt(info.x, info.y);
    if (hit !== null && !this.all.value && this.dlg?.activeSel !== this.tools) {
      if (this.picked.has(hit)) this.picked.delete(hit); else this.picked.add(hit);
      this.renderCells(); this.drawCells(); this.changed();
      return true;
    }
    return super.click(info);
  }
  cellAt(x, y) {
    if (!this.cellGroup) return null;
    const vp = this.app.vp;
    const r = vp.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), vp.nav.camera);
    const hits = ray.intersectObjects(this.cellGroup.children, false);
    return hits.length ? hits[0].object.userData.cell : null;
  }
  changed() {
    if (this.all && this.cellBox) for (const cb of this.cellBox.querySelectorAll('input')) { cb.disabled = this.all.value; if (this.all.value) cb.checked = true; }
    super.changed();
    this.dlg?.refresh();   // OK follows the cells ticked (problem())
  }
  problem() {
    if (!this.tools?.items.length) return null;
    if (this._pending) return null; // still being worked out: OK waits for them (fill)
    if (!this.cells?.length) return 'The tools close off no space: they must meet all round (extend a surface or add a plane)';
    if (!this.all.value && !this.picked.size) return 'Pick the cells to fill (tick them, or click them in the canvas)';
    return null;
  }
  cellPoints() { return this.cells.filter((c) => this.picked.has(c.k)).map((c) => c.inside); }
  docForm() {
    if (!this.tools.items.length || this.problem()) return null;
    return { ...this.base, tools: this.toolList(), cells: this.cellPoints(), all: this.all.value, removeTools: this.removeTools.value, op: this.op.value };
  }
  async fill(f) {
    await this.cellsSettled();
    if (this.problem()) throw inputError(this.problem());
    f.tools = this.toolList(); f.cells = this.cellPoints(); f.all = this.all.value; f.removeTools = this.removeTools.value; f.op = this.op.value;
  }
  cleanup() { this.clearCells(); super.cleanup(); }
}
/** A saved cell point inside a listed cell (its box, with a hair to spare). */
function near(p, inside, c) {
  if (!p) return false;
  const d = Math.hypot(p[0] - inside[0], p[1] - inside[1], p[2] - inside[2]);
  if (d < 1e-6) return true;
  const b = c.mesh?.positions;
  if (!b) return false;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < b.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b[i + k]); hi[k] = Math.max(hi[k], b[i + k]); }
  return [0, 1, 2].every((k) => p[k] >= lo[k] - 1e-6 && p[k] <= hi[k] + 1e-6);
}

// ------------------------------------------------------------------ Trim
const TRIM_FILTER = new Set(['body', 'face', 'plane', 'sketchCurve']);
export class TrimCmd extends SurfaceCmd {
  async build(d, f) {
    this.tool = d.selection('tool', 'Trimming Tool', { filter: TRIM_FILTER, multi: true, prompt: 'Select a surface, a body, a face, a plane or sketch curves', describe: (it) => (it[0]?.kind === 'sketchCurve' ? plural(it.length, 'curve') : '1 selected') });
    this.remove = d.selection('remove', 'Remove', { filter: new Set(['face']), multi: true, prompt: 'Select each piece of surface to take off', describe: (it) => plural(it.length, 'piece') });
    d.info('The surfaces the tool crosses are shown cut where it crosses them; click each piece to take off.');
    this.showConstruct();
    if (f) {
      await this.restoreTool(f.tool);
      this.remove.set((f.remove || []).map((p, k) => ({ kind: 'point', p, key: `rm:${k}:${p.join(',')}`, bodyId: (f.bodies || [])[0] })));
    }
  }
  async restoreTool(t) {
    if (!t) return;
    if (t.kind === 'curves') this.tool.set((t.curves || []).map(curveItem));
    else if (t.kind === 'body') this.tool.set([{ kind: 'body', bodyId: t.body }]);
    else if (t.kind === 'face') await restorePicks(this, this.tool, [t.ref]);
    else this.tool.set(planeItem(t.plane));
  }
  acceptPick(sel, it) {
    if (sel === this.tool) {
      const kind = it.kind === 'sketchCurve' ? 'curves' : 'one';
      const have = sel.items.length ? (sel.items[0].kind === 'sketchCurve' ? 'curves' : 'one') : null;
      if (kind === 'one' || have !== kind) sel.items = [];
      // a face of a surface trims with its whole surface
      if (it.kind === 'face' && isSurfaceBody(this.app, it.bodyId)) { it.kind = 'body'; delete it.i; delete it.p; }
      return true;
    }
    if (sel === this.remove) {
      if (!isSurfaceBody(this.app, it.bodyId)) { this.dlg.message('Click a surface body (solids are not trimmed here: use Split Body)', 'warn'); return false; }
      if (!it.p) return false;
      it.key = `rm:${it.bodyId}:${it.p.map((x) => x.toFixed(5)).join(',')}`;
      return true;
    }
    return true;
  }
  toolQuick() {
    const items = this.tool.items;
    if (!items.length) return null;
    if (items[0].kind === 'sketchCurve') return { kind: 'curves', curves: items.map((i) => ({ sketch: i.sketch, id: i.id })) };
    const it = items[0];
    if (it.kind === 'body') return { kind: 'body', body: it.bodyId };
    if (it.kind === 'face') return { kind: 'face', ref: it.sig ? { kind: 'face', body: it.body || it.bodyId, sig: it.sig } : { kind: 'face', body: it.bodyId, index: it.i } };
    return { kind: 'plane', plane: it.ref };
  }
  async toolFull() {
    const q = this.toolQuick();
    if (q?.kind === 'face' && !q.ref.sig) q.ref = await this.app.refFor(this.tool.items[0], this.index() - 1);
    return q;
  }
  bodies() { return [...new Set(this.remove.items.map((i) => i.bodyId).filter(Boolean))]; }
  docForm() {
    const tool = this.toolQuick();
    if (!tool) return null;
    return { ...this.base, tool, bodies: this.bodies(), remove: this.remove.items.map((i) => i.p) };
  }
  async fill(f) {
    if (!this.remove.items.length) throw inputError('Select each piece of surface to take off (click it where it lies past the tool)');
    f.tool = await this.toolFull(); f.bodies = this.bodies(); f.remove = this.remove.items.map((i) => i.p);
  }
}

// ------------------------------------------------------------------ Untrim
export const LOOP_TYPES = [{ value: 'all', label: 'All' }, { value: 'outer', label: 'External' }, { value: 'inner', label: 'Internal' }];
export class UntrimCmd extends SurfaceCmd {
  async build(d, f) {
    this.faces = d.selection('faces', 'Faces', { filter: new Set(['face']), multi: true, prompt: 'Select faces of surfaces to untrim', describe: (it) => plural(it.length, 'face') });
    this.loop = d.dropdown('loop', 'Loop Type', LOOP_TYPES, f?.loop || 'all');
    this.loop.row.title = 'All: the face back to its whole surface; External: its outer edge taken back (holes kept); Internal: its holes filled';
    this.ext = d.value('extend', 'Extend Distance', { kind: 'length', expr: this.exprOf(f, 'extendParam', '1 in') });
    this.ext.row.title = 'How far past the face an endless surface (a plane, a cylinder\'s length) is carried';
    if (f) await restorePicks(this, this.faces, f.faces || []);
    d.onChange(() => { this.dlg.show('extend', this.loop.value !== 'inner'); this.dlg.refresh(); });
    this.dlg.show('extend', this.loop.value !== 'inner');
  }
  acceptPick(sel, it) {
    if (!isSurfaceBody(this.app, it.bodyId)) { this.dlg.message('Untrim works on surface bodies (Unstitch a solid first)', 'warn'); return false; }
    return true;
  }
  docForm() { return this.faces.items.length ? { ...this.base, faces: quickRefs(this.faces.items), loop: this.loop.value, extendParam: this.ext.value } : null; }
  async fill(f, doc) { f.faces = await this.refs(this.faces.items); f.loop = this.loop.value; if (f.loop !== 'inner') this.param(f, doc, 'extendParam', this.ext, 'length', 'Untrim extend'); }
}

// ------------------------------------------------------------------ Extend
export const EXTEND_TYPES = [{ value: 'natural', label: 'Natural' }, { value: 'tangent', label: 'Tangent' }, { value: 'perpendicular', label: 'Perpendicular' }];
export class ExtendCmd extends SurfaceCmd {
  async build(d, f) {
    this.edges = d.selection('edges', 'Edges', { filter: new Set(['edge']), multi: true, prompt: 'Select open edges of a surface', describe: (it) => plural(it.length, 'edge') });
    this.d = d.value('d', 'Extend Distance', { kind: 'length', expr: this.exprOf(f, 'dParam', '1 in') });
    this.type = d.dropdown('extType', 'Extend Type', EXTEND_TYPES, f?.extType || 'natural');
    this.type.row.title = 'Natural: the face\'s own surface carried on; Tangent: on in the way it leaves the edge; Perpendicular: square to the surface';
    if (f) await restorePicks(this, this.edges, f.edges || []);
  }
  acceptPick(sel, it) {
    if (!isSurfaceBody(this.app, it.bodyId)) { this.dlg.message('Extend carries on the open edges of surface bodies', 'warn'); return false; }
    return true;
  }
  docForm() { return this.edges.items.length ? { ...this.base, edges: quickRefs(this.edges.items), dParam: this.d.value, extType: this.type.value } : null; }
  async fill(f, doc) { f.edges = await this.refs(this.edges.items); f.extType = this.type.value; this.param(f, doc, 'dParam', this.d, 'length', 'Extend distance'); }
}

// ------------------------------------------------------------------ Stitch / Unstitch / Reverse Normal
const bodyFromFace = (it) => { if (it.kind === 'face') { it.kind = 'body'; delete it.i; delete it.p; } return it; };
export class StitchCmd extends SurfaceCmd {
  async build(d, f) {
    this.bodies = d.selection('bodies', 'Stitch Surfaces', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select the surfaces to sew together', describe: (it) => plural(it.length, 'surface') });
    this.tol = d.value('tol', 'Tolerance', { kind: 'length', expr: this.exprOf(f, 'tolParam', '0.001 in') });
    this.tol.row.title = 'Edges this close are sewn together';
    this.solid = d.check('solid', 'Make Solid When Closed', f ? f.solid !== false : true);
    if (f) this.bodies.set((f.bodies || []).map((b) => ({ kind: 'body', bodyId: b })));
    else { const pre = this.app.selection.filter((s) => s.kind === 'body' && isSurfaceBody(this.app, s.bodyId)); if (pre.length) this.bodies.set(pre); }
  }
  acceptPick(sel, it) {
    bodyFromFace(it);
    if (!isSurfaceBody(this.app, it.bodyId)) { this.dlg.message('Stitch sews surface bodies', 'warn'); return false; }
    return true;
  }
  problem() { const v = this.tol?.value; return Number.isFinite(v) && v <= 0 ? 'Tolerance must be greater than zero' : null; }
  docForm() { return this.bodies.items.length ? { ...this.base, bodies: this.bodies.items.map((i) => i.bodyId), tolParam: this.tol.value, solid: this.solid.value } : null; }
  async fill(f, doc) { f.bodies = this.bodies.items.map((i) => i.bodyId); f.solid = this.solid.value; this.param(f, doc, 'tolParam', this.tol, 'length', 'Stitch tolerance'); }
}

export class UnstitchCmd extends SurfaceCmd {
  async build(d, f) {
    this.pick = d.selection('pick', 'Faces/Bodies', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select bodies (all their faces) or faces to take off as surfaces', describe: (it) => [plural(it.filter((i) => i.kind === 'body').length, 'body'), plural(it.filter((i) => i.kind === 'face').length, 'face')].filter((s) => !s.startsWith('0')).join(', ') });
    this.each = d.check('each', 'Each Face Its Own Body', f ? f.each !== false : true);
    if (f) await restorePicks(this, this.pick, f.faces || [], { extra: (f.bodies || []).map((b) => ({ kind: 'body', bodyId: b })) });
  }
  takesBodies() { return true; }
  acceptPick() { return true; }
  docForm() {
    if (!this.pick.items.length) return null;
    return { ...this.base, bodies: this.pick.items.filter((i) => i.kind === 'body').map((i) => i.bodyId), faces: quickRefs(this.pick.items.filter((i) => i.kind === 'face')), each: this.each.value };
  }
  async fill(f) { f.bodies = this.pick.items.filter((i) => i.kind === 'body').map((i) => i.bodyId); f.faces = await this.refs(this.pick.items.filter((i) => i.kind === 'face')); f.each = this.each.value; }
}

export class ReverseNormalCmd extends SurfaceCmd {
  async build(d, f) {
    this.bodies = d.selection('bodies', 'Surface Bodies', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select surface bodies to turn over', describe: (it) => plural(it.length, 'surface') });
    if (f) this.bodies.set((f.bodies || []).map((b) => ({ kind: 'body', bodyId: b })));
    else { const pre = this.app.selection.filter((s) => s.kind === 'body' && isSurfaceBody(this.app, s.bodyId)); if (pre.length) this.bodies.set(pre); }
  }
  acceptPick(sel, it) {
    bodyFromFace(it);
    if (!isSurfaceBody(this.app, it.bodyId)) { this.dlg.message('Reverse Normal turns over surface bodies', 'warn'); return false; }
    return true;
  }
  docForm() { return this.bodies.items.length ? { ...this.base, bodies: this.bodies.items.map((i) => i.bodyId) } : null; }
  async fill(f) { f.bodies = this.bodies.items.map((i) => i.bodyId); }
}

// ------------------------------------------------------------------ Delete Face
export class DeleteFaceCmd extends SurfaceCmd {
  async build(d, f) {
    this.faces = d.selection('faces', 'Faces', { filter: new Set(['face']), multi: true, prompt: 'Select faces to delete', describe: (it) => plural(it.length, 'face') });
    this.heal = d.check('heal', 'Heal', !!f?.heal);
    this.heal.row.title = 'Close the opening (a solid stays a solid); off: the body is left open as a surface';
    if (f) await restorePicks(this, this.faces, f.faces || []);
    else { const pre = this.app.selection.filter((s) => s.kind === 'face'); if (pre.length) this.faces.set(pre); }
  }
  acceptPick() { return true; }
  docForm() { return this.faces.items.length ? { ...this.base, faces: quickRefs(this.faces.items), heal: this.heal.value } : null; }
  async fill(f) { f.faces = await this.refs(this.faces.items); f.heal = this.heal.value; }
}

// ------------------------------------------------------------------ Flat Development
export class DevelopCmd extends SurfaceCmd {
  async build(d, f) {
    this.body = d.selection('body', 'Surface', { filter: new Set(['body', 'face']), prompt: 'Select a surface (or a body) of flat, cylindrical and conical faces' });
    this.plane = d.selection('plane', 'Plane', { filter: new Set(['plane', 'face']), prompt: 'Optional: the plane to lay it on (else beside the model, on XY)', min: 0 });
    this.dx = d.value('dx', 'X Offset', { kind: 'length', expr: this.exprOf(f, 'dxParam', '0 in') });
    this.dy = d.value('dy', 'Y Offset', { kind: 'length', expr: this.exprOf(f, 'dyParam', '0 in') });
    // 0.116.0 m116: how the faces hang together flat (a step made before has none: it keeps its own layout)
    this.layoutSel = d.dropdown('layout', 'Layout', [{ value: 'cross', label: 'Cross' }, { value: 'strip', label: 'Strip' }], f ? (f.layout || 'cross') : 'cross');
    d.info('Cross: every face folds up from the largest face (a tray\'s sides off its bottom, its corners cut). Strip: the faces roll round the corners in one band (one seam).');
    d.info('Flat, cylindrical and conical faces roll out flat exactly (they do not stretch). Spheres, tori and freeform faces cannot be laid flat exactly and are refused. The lines where faces met are kept on the flat piece.');
    this.showConstruct();
    if (f) {
      if (f.body) this.body.set([{ kind: 'body', bodyId: f.body }]);
      if (f.plane) await restoreStored(this, this.plane, f.plane, planeItem);
    } else { const pre = this.app.selection.find((s) => s.kind === 'body'); if (pre) this.body.set([pre]); }
  }
  acceptPick(sel, it) { if (sel === this.body) bodyFromFace(it); return true; }
  docForm() { return this.body.items.length ? { ...this.base, body: this.body.items[0].bodyId, plane: this.planeQuick(), dxParam: this.dx.value, dyParam: this.dy.value, layout: this.layoutSel.value } : null; }
  planeQuick() { const it = this.plane.items[0]; if (!it) return null; return it.kind === 'plane' ? it.ref : { kind: 'face', ref: it.sig ? { kind: 'face', body: it.body || it.bodyId, sig: it.sig } : { kind: 'face', body: it.bodyId, index: it.i } }; }
  async fill(f, doc) {
    f.body = this.body.items[0].bodyId;
    const it = this.plane.items[0];
    f.plane = !it ? null : it.kind === 'plane' ? it.ref : { kind: 'face', ref: it.sig ? { kind: 'face', body: it.body || it.bodyId, sig: it.sig } : await this.app.refFor(it, this.index() - 1) };
    this.param(f, doc, 'dxParam', this.dx, 'length', 'Flat development X offset');
    this.param(f, doc, 'dyParam', this.dy, 'length', 'Flat development Y offset');
    f.layout = this.layoutSel.value;
  }
}

export const SURFACE_COMMAND_CLASSES = {
  SurfExtrudeCmd, SurfRevolveCmd, SurfSweepCmd, SurfLoftCmd, PatchCmd, RuledCmd, OffsetSurfCmd, BoundaryFillCmd,
  TrimCmd, UntrimCmd, ExtendCmd, StitchCmd, UnstitchCmd, ReverseNormalCmd, DeleteFaceCmd, DevelopCmd,
};
