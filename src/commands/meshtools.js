// (c120m) The MESH tab's tools on mesh bodies: PREPARE (Repair, Generate Face Groups, Remesh, Reduce) and MODIFY
// (Plane Cut, Erase and Fill, Smooth, Shell, Make Closed Mesh, Reverse Normal, Separate, Combine), plus Convert Mesh's
// Method (Faceted as before, or Prismatic: true flat and round faces). Each one a timeline step that can be edited and
// suppressed, previewed while its dialog is open (Preview off for a big mesh), its numbers parameters. The engine does
// the work (kernel/features/meshtools.js, src/mesh); what a step found shows in the dialog's message, and a long step
// on a big mesh shows how far it is.
import { FeatureCommand, inputError } from './feature.js';
import { WORKSPACES } from './index.js';
import { ConvertMeshCmd } from './fileformats.js';
import { meshNamesOf, renameReport } from '../automation/meshReport.js';
import '../doc/meshResolvers.js';

const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const sayIn = (el, text) => { el.textContent = text; el.style.display = text ? '' : 'none'; };
/** Above this many triangles Preview starts off (a preview at every change would wait on the engine). */
export const BIG_MESH = 200000;
const r4 = (v) => Math.round(v * 1e4) / 1e4;

/** A point picked on a mesh body: its own key, so several points on one body are several picks. */
const pointItem = (bodyId, p) => ({ kind: 'body', bodyId, p: p.slice(), key: `pt:${bodyId}:${p.map(r4).join(',')}` });

/** What every MESH tool shares: the Mesh Bodies box, the status line, Preview, its values as parameters, the report. */
class MeshToolCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    this.vals = [];
    this.bodies = d.selection('bodies', this.boxLabel || 'Mesh Bodies', { filter: new Set(['body']), multi: this.single ? false : true, prompt: this.single ? 'Select a mesh body' : 'Select mesh bodies' });
    this.status = d.info('');
    await this.options(d, f);
    if (f) this.bodies.set((f.bodies || []).filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })));
    else {
      const pre = [...new Set(app.selection.filter((s) => s.bodyId && app.vp.bodies.get(s.bodyId)?.kind === 'mesh').map((s) => s.bodyId))].map((id) => ({ kind: 'body', bodyId: id }));
      if (pre.length) this.bodies.set(this.single ? pre.slice(0, 1) : pre);
    }
    const tris = this.triangles();
    this.preview = d.check('preview', 'Preview', tris <= BIG_MESH);
    this.preview.hint = `Show the result while the dialog is open (default on; off for a mesh of more than ${count(BIG_MESH, 'triangle')})`;
    d.onChange((id) => { if (id === 'bodies') this.describe(); this.layout?.(); });
    this.layout?.();
    this.describe();
  }

  async start() {
    await super.start();
    if (!this.dlg) return;
    // what the step found (Repair's report, Reduce's counts), after the family's own message (a warning) is set
    this.offs.push(this.app.on('previewOk', (r) => {
      if (!r.report?.text) return;
      // (0.118.0) each body named as the browser names it, not after its file
      const { text } = renameReport(meshNamesOf(this.app, { bodies: (this.bodies?.items || []).map((it) => it.bodyId) }), r.report.text);
      this.dlg.message(r.status === 'warn' && r.message ? `${text}\n${r.message}` : text, r.status === 'warn' ? 'warn' : 'info');
    }));
  }

  /** The dialog's own rows (subclasses). */
  async options() {}
  /** The feature's own fields for the preview (numbers allowed in *Param fields) and for the step. */
  form() { return {}; }
  async fillOwn() {}

  /** A value row whose expression is a parameter of the step. */
  val(d, f, id, label, kind, field, fallback, hint, comment) {
    const inp = d.value(id, label, { kind, expr: this.exprOf(f, field, fallback) });
    inp.hint = hint;
    this.vals.push({ inp, field, kind, comment: comment || `${this.def.label} ${label.toLowerCase()}` });
    return inp;
  }
  valForm(only = null) { return Object.fromEntries(this.vals.filter((v) => !only || only.includes(v.field)).map((v) => [v.field, v.inp.value])); }
  fillVals(f, doc, only = null) { for (const v of this.vals) if (!only || only.includes(v.field)) this.param(f, doc, v.field, v.inp, v.kind, v.comment); }

  triangles() { return this.meshItems().reduce((s, b) => s + (b.meta?.mesh?.triangles || 0), 0); }
  meshItems() { return this.bodies.items.map((it) => this.app.vp.bodies.get(it.bodyId)).filter((b) => b?.kind === 'mesh'); }

  acceptPick(sel, it) {
    if (sel !== this.bodies) return true;
    const b = it.bodyId && this.app.vp.bodies.get(it.bodyId);
    if (b?.kind === 'mesh') return true;
    this.dlg.message('Pick a mesh body (the browser\'s Meshes folder): a solid is already a solid', 'warn');
    return false;
  }
  pickWith(filter, x, y) {
    const it = super.pickWith(filter, x, y);
    return it?.bodyId ? { kind: 'body', bodyId: it.bodyId, p: it.p } : it;
  }

  describe() {
    const meshes = this.meshItems();
    if (!meshes.length) { sayIn(this.status, this.idle || ''); return; }
    const tris = meshes.reduce((s, b) => s + (b.meta?.mesh?.triangles || 0), 0);
    const open = meshes.filter((b) => b.meta?.mesh && !b.meta.mesh.closed);
    const inv = meshes.filter((b) => b.meta?.mesh?.inside_out); // (0.118.0)
    sayIn(this.status, `${count(tris, 'triangle')}${open.length ? `; open: ${open.map((b) => `${b.name || b.id} (${count(b.meta.mesh.holes, 'hole')})`).join(', ')}` : ', closed'}${inv.length ? `; inside out: ${inv.map((b) => b.name || b.id).join(', ')} (Reverse Normal)` : ''}`);
  }

  problem() {
    const bad = this.bodies.items.find((it) => this.app.vp.bodies.get(it.bodyId)?.kind !== 'mesh');
    if (bad) return 'Only mesh bodies take the MESH tools: take the solid out of Mesh Bodies';
    return this.ownProblem?.() || null;
  }

  docForm() {
    if (!this.bodies.items.length || !this.preview.value) return null;
    return { id: '__preview', type: this.def.featureType, bodies: this.bodies.items.map((it) => it.bodyId), ...this.form(true) };
  }

  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    if (!this.bodies.items.length) throw inputError(this.single ? 'Select a mesh body' : 'Select mesh bodies');
    f.bodies = this.bodies.items.map((it) => it.bodyId);
    // the values go in as parameters (fillOwn): a number from the form never takes a parameter's place
    const own = this.form(false);
    for (const k of Object.keys(own)) if (k.endsWith('Param')) delete own[k];
    Object.assign(f, own);
    await this.fillOwn(f, doc);
  }
}

// ------------------------------------------------------------------ PREPARE
export class RepairCmd extends MeshToolCmd {
  get idle() { return 'Finds and fixes: loose vertices, triangles of no area, crossing triangles, small pieces, holes, flipped triangles'; }
  async options(d, f) {
    this.stitch = d.check('stitch', 'Stitch', f ? f.stitch !== false : true);
    this.stitch.hint = 'Vertices closer than Stitch Tolerance made one, so loose triangles join (default true)';
    this.tol = this.val(d, f, 'stitchTol', 'Stitch Tolerance', 'length', 'stitchTolParam', '0 in', 'How close two vertices are to be made one; 0 = a millionth of the mesh\'s size (default 0)');
    this.cross = d.check('intersections', 'Remove Crossing Triangles', f ? f.intersections !== false : true);
    this.cross.hint = 'Triangles that pass through others are taken out and their holes filled (default true)';
    this.pieces = d.check('pieces', 'Remove Small Pieces', f ? f.pieces !== false : true);
    this.pieces.hint = 'Loose bits smaller than Small Piece Size (percent of the biggest piece\'s area) are taken out (default true)';
    this.pct = this.val(d, f, 'piecePct', 'Small Piece Size', 'scalar', 'piecePctParam', '1', 'Percent of the biggest piece\'s area under which a piece is removed (default 1)');
    this.holes = d.check('holes', 'Fill Holes', f ? f.holes !== false : true);
    this.holes.hint = 'Holes are filled flat across (default true)';
    this.maxHole = this.val(d, f, 'maxHole', 'Largest Hole', 'scalar', 'maxHoleParam', '0', 'The most edges round a hole Fill Holes fills; 0 = every hole (default 0)');
    this.normals = d.check('normals', 'Fix Normals', f ? f.normals !== false : true);
    this.normals.hint = 'Flipped triangles turned to agree, and each closed piece turned to face out (default true)';
  }
  layout() { this.dlg.show('stitchTol', !!this.stitch.value); this.dlg.show('piecePct', !!this.pieces.value); this.dlg.show('maxHole', !!this.holes.value); }
  form() {
    return { stitch: !!this.stitch.value, intersections: !!this.cross.value, pieces: !!this.pieces.value, holes: !!this.holes.value, normals: !!this.normals.value, ...this.valForm() };
  }
  async fillOwn(f, doc) { this.fillVals(f, doc); }
}

export class FaceGroupsCmd extends MeshToolCmd {
  get idle() { return 'Each flat area and each smooth area becomes a face group: picks, Erase and Fill and Prismatic use them'; }
  async options(d, f) {
    this.angle = this.val(d, f, 'angle', 'Edge Angle', 'angle', 'angleParam', '20 deg', 'Where neighbouring triangles turn more than this, a new group starts (default 20 deg)');
    this.minSize = this.val(d, f, 'minSize', 'Smallest Group', 'count', 'minSizeParam', '3', 'A round group with fewer triangles joins its biggest neighbour (default 3)');
  }
  form() { return this.valForm(); }
  async fillOwn(f, doc) { this.fillVals(f, doc); }
}

export class RemeshCmd extends MeshToolCmd {
  get idle() { return 'Triangles made even: about Edge Length each (Adaptive: smaller where the surface turns)'; }
  async options(d, f) {
    this.mode = d.dropdown('mode', 'Type', [{ value: 'uniform', label: 'Uniform' }, { value: 'adaptive', label: 'Adaptive' }], f?.mode || 'uniform');
    this.mode.hint = 'uniform (every edge about Edge Length, default) or adaptive (down to a quarter of it where the surface turns)';
    this.edge = this.val(d, f, 'edge', 'Edge Length', 'length', 'edgeParam', '0.1 in', 'The length of the triangles\' edges (default 0.1 in)');
    this.passes = this.val(d, f, 'iterations', 'Passes', 'count', 'iterationsParam', '4', 'How many times the triangles are split, joined, turned and evened out (default 4)');
    this.keepB = d.check('keepBoundary', 'Keep Open Edges', f ? f.keepBoundary !== false : true);
    this.keepB.hint = 'The edges of holes keep their corners where they are (default true)';
    this.keepG = d.check('keepGroups', 'Keep Face Group Edges', f ? f.keepGroups !== false : true);
    this.keepG.hint = 'The edges between face groups stay where they are (default true)';
    this.keepS = d.check('keepSharp', 'Keep Sharp Edges', f ? f.keepSharp !== false : true);
    this.keepS.hint = 'Edges where the faces turn more than 40 deg stay edges (default true)';
  }
  form() { return { mode: this.mode.value, keepBoundary: !!this.keepB.value, keepGroups: !!this.keepG.value, keepSharp: !!this.keepS.value, ...this.valForm() }; }
  async fillOwn(f, doc) { this.fillVals(f, doc); }
}

export class ReduceCmd extends MeshToolCmd {
  get idle() { return 'Fewer triangles where the shape allows: by proportion, to a count, or within a deviation'; }
  async options(d, f) {
    this.mode = d.dropdown('mode', 'Type', [{ value: 'percent', label: 'Proportion' }, { value: 'count', label: 'Triangle Count' }, { value: 'tolerance', label: 'Max Deviation' }], f?.mode || 'percent');
    this.mode.hint = 'percent (keep Proportion of the triangles, default), count (down to Triangle Count) or tolerance (as many go as can while the surface moves at most Max Deviation)';
    this.percent = this.val(d, f, 'percent', 'Proportion', 'scalar', 'percentParam', '50', 'Percent of the triangles kept (default 50)');
    this.count = this.val(d, f, 'count', 'Triangle Count', 'count', 'countParam', '1000', 'How many triangles are left (default 1000)');
    this.tol = this.val(d, f, 'tolerance', 'Max Deviation', 'length', 'toleranceParam', '0.01 in', 'The most the surface may move (default 0.01 in)');
    this.keepB = d.check('keepBoundary', 'Keep Open Edges', f ? f.keepBoundary !== false : true);
    this.keepB.hint = 'The edges of holes stay where they are (default true)';
    this.keepG = d.check('keepGroups', 'Keep Face Group Edges', !!f?.keepGroups);
    this.keepG.hint = 'The edges between face groups stay where they are (default false)';
  }
  layout() { const m = this.mode.value; this.dlg.show('percent', m === 'percent'); this.dlg.show('count', m === 'count'); this.dlg.show('tolerance', m === 'tolerance'); }
  form() {
    const m = this.mode.value;
    return { mode: m, keepBoundary: !!this.keepB.value, keepGroups: !!this.keepG.value, ...this.valForm([m === 'percent' ? 'percentParam' : m === 'count' ? 'countParam' : 'toleranceParam']) };
  }
  async fillOwn(f, doc) {
    const m = this.mode.value;
    const field = m === 'percent' ? 'percentParam' : m === 'count' ? 'countParam' : 'toleranceParam';
    for (const x of ['percentParam', 'countParam', 'toleranceParam']) if (x !== field && f[x] && !doc.data.params[f[x]]) delete f[x];
    this.fillVals(f, doc, [field]);
  }
}

// ------------------------------------------------------------------ MODIFY
export class SmoothCmd extends MeshToolCmd {
  get idle() { return 'The surface evened out without shrinking it'; }
  async options(d, f) {
    this.passes = this.val(d, f, 'iterations', 'Passes', 'count', 'iterationsParam', '5', 'How many times the surface is evened out (default 5)');
    this.strength = this.val(d, f, 'strength', 'Smoothness', 'scalar', 'strengthParam', '0.5', 'How far each pass moves a vertex toward its neighbours, more than 0 up to 1 (default 0.5)');
    this.keepB = d.check('keepBoundary', 'Keep Open Edges', f ? f.keepBoundary !== false : true);
    this.keepB.hint = 'The edges of holes stay where they are (default true)';
    this.keepG = d.check('keepGroups', 'Keep Face Group Edges', !!f?.keepGroups);
    this.keepG.hint = 'The edges between face groups stay where they are (default false)';
  }
  form() { return { keepBoundary: !!this.keepB.value, keepGroups: !!this.keepG.value, ...this.valForm() }; }
  async fillOwn(f, doc) { this.fillVals(f, doc); }
}

const planeItemOf = (p) => (p ? [{ kind: 'plane', ref: p, key: `plane:${p.kind}:${p.name || p.id}${p.comp ? `@${p.comp}` : ''}` }] : []);

export class PlaneCutCmd extends MeshToolCmd {
  get idle() { return 'The mesh cut by a plane: the side the arrow points away from is kept (Flip keeps the other), or both as two bodies'; }
  async options(d, f) {
    this.plane = d.selection('plane', 'Cut Plane', { filter: new Set(['plane']), prompt: 'Select a plane to cut with' });
    this.offset = this.val(d, f, 'offset', 'Offset', 'length', 'offsetParam', '0 in', 'The cut moved along the plane\'s normal (default 0)');
    this.flip = d.check('flip', 'Flip', !!f?.flip);
    this.flip.hint = 'Keep the other side (Trim), or swap which half keeps the body\'s name (Split) (default false)';
    this.type = d.dropdown('cutType', 'Cut Type', [{ value: 'trim', label: 'Trim' }, { value: 'split', label: 'Split' }], f?.cutType || 'trim');
    this.type.hint = 'trim (one side kept, default) or split (both halves kept as bodies)';
    this.fillCut = d.check('fill', 'Fill the Cut', f ? f.fill !== false : true);
    this.fillCut.hint = 'The cut closed flat, so each half stays a closed mesh (default true)';
    const g = d.group('ALIGNMENT PINS');
    this.pinGroup = g;
    this.pins = this.val(d, f, 'pins', 'Pins', 'scalar', 'pinsParam', '0', 'Dowel pins across the cut, each in a pocket in both halves (Split; default 0 = none)');
    this.pinDia = this.val(d, f, 'pinDia', 'Pin Diameter', 'length', 'pinDiaParam', '1/4 in', 'The pins\' diameter (default 1/4 in)');
    this.pinDepth = this.val(d, f, 'pinDepth', 'Pin Depth', 'length', 'pinDepthParam', '1/2 in', 'How deep each pocket goes into its half (default 1/2 in)');
    this.pinGap = this.val(d, f, 'pinGap', 'Pin Clearance', 'length', 'pinGapParam', '0.006 in', 'Room round the pin in its pocket, on the radius (default 0.006 in)');
    d.endGroup();
    // the stored plane last: setting it asks the dialog whether OK may run, which reads Cut Type and Pins
    if (f?.plane) this.plane.set(planeItemOf(f.plane));
  }
  layout() {
    const split = this.type.value === 'split';
    if (this.pinGroup?.el) this.pinGroup.el.style.display = split ? '' : 'none';
    for (const id of ['pins', 'pinDia', 'pinDepth', 'pinGap']) this.dlg.show(id, split);
  }
  ownProblem() {
    if (!this.plane.items.length || !this.type || !this.pins) return null;
    if (this.type.value === 'split' && this.pins.ok && this.pins.value > 0 && !this.fillCut.value) return 'Alignment pins sit in the cut faces: turn on Fill the Cut';
    return null;
  }
  form() {
    const split = this.type.value === 'split';
    return {
      plane: this.plane.items[0]?.ref || null, flip: !!this.flip.value, cutType: split ? 'split' : 'trim', fill: !!this.fillCut.value,
      ...this.valForm(split ? null : ['offsetParam']),
    };
  }
  docForm() { return this.plane.items.length ? super.docForm() : null; }
  async fillOwn(f, doc) {
    if (!f.plane) throw inputError('Select a plane to cut with');
    this.fillVals(f, doc, f.cutType === 'split' ? null : ['offsetParam']);
  }
}

export class EraseFillCmd extends MeshToolCmd {
  get single() { return true; }
  get boxLabel() { return 'Mesh Body'; }
  get idle() { return 'Pick faces on the mesh: they are taken out and the hole they leave filled flat'; }
  async options(d, f) {
    this.faces = d.selection('faces', 'Faces', { filter: new Set(['body']), multi: true, prompt: 'Select faces to erase', describe: (it) => count(it.length, 'pick') });
    this.select = d.dropdown('select', 'Select', [{ value: 'group', label: 'Face Group' }, { value: 'radius', label: 'Brush' }, { value: 'triangle', label: 'Triangle' }], f?.select || 'group');
    this.select.hint = 'group (the face group under each pick, or the area round it up to Edge Angle when the mesh has none; default), radius (the triangles within Radius of each pick) or triangle (the one under each pick)';
    this.radius = this.val(d, f, 'radius', 'Radius', 'length', 'radiusParam', '1/4 in', 'Brush: how far round each pick (default 1/4 in)');
    this.angle = this.val(d, f, 'angle', 'Edge Angle', 'angle', 'angleParam', '20 deg', 'Face Group on a mesh without groups: the area grows across edges turning less than this (default 20 deg)');
    this.fillIt = d.check('fill', 'Fill', f ? f.fill !== false : true);
    this.fillIt.hint = 'The hole left is filled flat (default true; off leaves it open)';
    if (f?.points?.length && f.bodies?.[0]) this.faces.set(f.points.map((p) => pointItem(f.bodies[0], p)));
  }
  layout() { this.dlg.show('radius', this.select.value === 'radius'); this.dlg.show('angle', this.select.value === 'group'); }
  acceptPick(sel, it) {
    if (sel === this.faces) {
      const b = it.bodyId && this.app.vp.bodies.get(it.bodyId);
      if (b?.kind !== 'mesh') { this.dlg.message('Pick on a mesh body: a solid\'s faces are taken off with Delete Face', 'warn'); return false; }
      if (!it.p) return false;
      const body = this.bodies.items[0]?.bodyId;
      if (body && body !== it.bodyId) { this.dlg.message('Pick faces on one mesh body at a time', 'warn'); return false; }
      if (!body) this.bodies.set([{ kind: 'body', bodyId: it.bodyId }]);
      return true;
    }
    return super.acceptPick(sel, it);
  }
  pickWith(filter, x, y) {
    const it = super.pickWith(filter, x, y);
    if (this.dlg?.activeSel === this.faces && it?.bodyId && it.p) return pointItem(it.bodyId, it.p);
    return it;
  }
  automationInputs() {
    return [{ id: 'points', label: 'Points', type: 'custom', hint: 'Points [[x, y, z], ...] on the mesh body (inches): the faces there are erased (as picks would)',
      apply: (v) => {
        if (!Array.isArray(v) || !v.length || !v.every((p) => Array.isArray(p) && p.length === 3 && p.every((x) => Number.isFinite(Number(x))))) throw inputError('points: a list of [x, y, z] points on the mesh body, in inches');
        // (the points are on the mesh body the bodies input names, whichever input comes first)
        this.faces.set(v.map((p) => pointItem(this.bodies.items[0]?.bodyId || 'mesh', p.map(Number))));
      } }];
  }
  ownProblem() { return null; }
  docForm() { return this.faces.items.length ? super.docForm() : null; }
  form() { return { points: this.faces.items.map((it) => it.p), select: this.select.value, fill: !!this.fillIt.value, ...this.valForm() }; }
  async fillOwn(f, doc) {
    if (!f.points.length) throw inputError('Select faces to erase');
    this.fillVals(f, doc);
  }
}

export class ShellMeshCmd extends MeshToolCmd {
  get idle() { return 'The mesh made hollow with a wall of Thickness; drain holes let resin or powder out'; }
  async options(d, f) {
    this.thick = this.val(d, f, 'thickness', 'Thickness', 'length', 'thicknessParam', '0.08 in', 'The wall\'s thickness (default 0.08 in)');
    this.dir = d.dropdown('direction', 'Direction', [{ value: 'inside', label: 'Inside' }, { value: 'outside', label: 'Outside' }], f?.direction || 'inside');
    this.dir.hint = 'inside (the wall inside the surface, default) or outside (round it)';
    this.holes = d.selection('holes', 'Drain Holes', { filter: new Set(['body']), multi: true, min: 0, prompt: 'Select spots for drain holes (optional)', describe: (it) => count(it.length, 'hole') });
    this.holeDia = this.val(d, f, 'holeDia', 'Hole Diameter', 'length', 'holeDiaParam', '1/4 in', 'The drain holes\' diameter (default 1/4 in)');
    if (f?.holes?.length && f.bodies?.[0]) this.holes.set(f.holes.map((p) => pointItem(f.bodies[0], p)));
    this.dlg.activateSelection(this.bodies);
  }
  layout() { this.dlg.show('holeDia', this.holes.items.length > 0); }
  acceptPick(sel, it) {
    if (sel === this.holes) {
      const b = it.bodyId && this.app.vp.bodies.get(it.bodyId);
      if (b?.kind !== 'mesh' || !it.p) { this.dlg.message('Pick the drain hole\'s spot on the mesh body', 'warn'); return false; }
      if (!this.bodies.items.some((x) => x.bodyId === it.bodyId)) { this.dlg.message('Pick drain holes on a mesh body in Mesh Bodies', 'warn'); return false; }
      return true;
    }
    return super.acceptPick(sel, it);
  }
  pickWith(filter, x, y) {
    const it = super.pickWith(filter, x, y);
    if (this.dlg?.activeSel === this.holes && it?.bodyId && it.p) return pointItem(it.bodyId, it.p);
    return it;
  }
  automationInputs() {
    return [{ id: 'hole_points', label: 'Drain Hole Points', type: 'custom', hint: 'Points [[x, y, z], ...] on the mesh body (inches) where drain holes go',
      apply: (v) => {
        if (!Array.isArray(v) || !v.every((p) => Array.isArray(p) && p.length === 3 && p.every((x) => Number.isFinite(Number(x))))) throw inputError('hole_points: a list of [x, y, z] points on the mesh body, in inches');
        this.holes.set(v.map((p) => pointItem(this.bodies.items[0]?.bodyId || 'mesh', p.map(Number))));
      } }];
  }
  form() { return { direction: this.dir.value, holes: this.holes.items.map((it) => it.p), ...this.valForm(this.holes.items.length ? null : ['thicknessParam']) }; }
  async fillOwn(f, doc) { this.fillVals(f, doc, f.holes.length ? null : ['thicknessParam']); }
}

/** Make Closed Mesh, Reverse Normal, Separate, Combine: the bodies and nothing else. */
export class PlainMeshCmd extends MeshToolCmd {
  get idle() { return this.def.idle || ''; }
  ownProblem() { return this.def.min2 && this.bodies.items.length === 1 ? 'Select two or more mesh bodies to combine' : null; }
}

// ------------------------------------------------------------------ Convert Mesh's Method
let convertPatched = false;
function patchConvert() {
  if (convertPatched) return;
  convertPatched = true;
  const P = ConvertMeshCmd.prototype;
  const build0 = P.build, docForm0 = P.docForm, fill0 = P.fill;
  P.build = async function (d, f) {
    this.method = d.dropdown('method', 'Method', [{ value: 'faceted', label: 'Faceted' }, { value: 'prismatic', label: 'Prismatic' }], f?.method === 'prismatic' ? 'prismatic' : 'faceted');
    this.method.hint = 'faceted (a flat face for each flat area, a face per triangle where it curves; default) or prismatic (true flat and round faces fitted to the face groups: holes come out round)';
    this.groupAngle = d.value('groupAngle', 'Group Angle', { kind: 'angle', expr: this.exprOf(f, 'groupAngleParam', '20 deg') });
    this.groupAngle.hint = 'Prismatic on a mesh without face groups: where neighbouring triangles turn more than this, a new face starts (default 20 deg)';
    await build0.call(this, d, f);
    const show = () => { const pr = this.method.value === 'prismatic'; this.dlg.show('groupAngle', pr); this.dlg.show('flat', !pr); };
    d.onChange((id) => { if (id === 'method') show(); });
    show();
  };
  P.docForm = function () {
    const f = docForm0.call(this);
    if (f && this.method?.value === 'prismatic') { f.method = 'prismatic'; f.groupAngleParam = this.groupAngle.value; }
    return f;
  };
  P.fill = async function (f, doc) {
    await fill0.call(this, f, doc);
    if (this.method?.value === 'prismatic') { f.method = 'prismatic'; this.param(f, doc, 'groupAngleParam', this.groupAngle, 'angle', 'Convert Mesh group angle'); }
    else delete f.method;
  };
}

// ------------------------------------------------------------------ the commands, the tab, the hooks
const feature = (Cls, extra) => ({
  context: 'model',
  enabled: (app) => app.workspace === 'design',
  run: async (app, args) => {
    if (app.mode === 'sketch' && !args?.edit) await app.exitSketchMode(true);
    const cmd = new Cls(app, { id: extra.id, label: extra.label, icon: extra.icon, featureType: extra.featureType, baseName: extra.baseName, idle: extra.idle, min2: extra.min2 }, args?.edit || null);
    cmd.args = args || null;
    await cmd.start();
  },
  edits: extra.featureType,
  ...extra,
});

export const MESH_TOOL_COMMANDS = [
  feature(RepairCmd, { id: 'mesh.repair', label: 'Repair', icon: 'mesh-repair', featureType: 'meshrepair', baseName: 'Repair', words: ['fix mesh', 'stitch', 'holes', 'flipped', 'normals', 'self intersection', 'broken stl', 'non manifold'], tip: 'Find and fix what is wrong with a mesh body: loose vertices stitched, triangles of no area, triangles that cross, small loose pieces, holes, flipped triangles. The dialog says what it found.' }),
  feature(FaceGroupsCmd, { id: 'mesh.groups', label: 'Generate Face Groups', icon: 'mesh-groups', featureType: 'meshgroups', baseName: 'FaceGroups', words: ['face groups', 'segment', 'regions', 'faces of a mesh'], tip: 'Split a mesh body into face groups: each flat area and each smoothly curving area its own group, picked as one face.' }),
  feature(RemeshCmd, { id: 'mesh.remesh', label: 'Remesh', icon: 'mesh-remesh', featureType: 'meshremesh', baseName: 'Remesh', words: ['even triangles', 'retriangulate', 'uniform mesh', 'adaptive', 'edge length'], tip: 'Make a mesh body\'s triangles even: about one edge length (Uniform), or finer where the surface turns (Adaptive), sharp edges kept.' }),
  feature(ReduceCmd, { id: 'mesh.reduce', label: 'Reduce', icon: 'mesh-reduce', featureType: 'meshreduce', baseName: 'Reduce', words: ['decimate', 'simplify', 'fewer triangles', 'lighter mesh', 'polygon count'], tip: 'Fewer triangles where the shape allows: keep a proportion, go down to a count, or as many as can go within a deviation.' }),
  feature(PlaneCutCmd, { id: 'mesh.planeCut', label: 'Plane Cut', icon: 'mesh-cut', featureType: 'meshcut', baseName: 'PlaneCut', words: ['cut mesh', 'trim mesh', 'split mesh', 'too big for the bed', 'dowel pins', 'alignment pins'], tip: 'Cut a mesh body with a plane: keep one side or both as two bodies, the cut filled flat, with dowel pin pockets in both halves for a part printed in pieces.' }),
  feature(EraseFillCmd, { id: 'mesh.eraseFill', label: 'Erase and Fill', icon: 'mesh-erase', featureType: 'mesherase', baseName: 'EraseFill', words: ['delete faces', 'remove triangles', 'patch', 'clean up scan'], tip: 'Take faces off a mesh body (a face group, the triangles round a pick, or one triangle) and fill the hole they leave flat.' }),
  feature(SmoothCmd, { id: 'mesh.smooth', label: 'Smooth', icon: 'mesh-smooth', featureType: 'meshsmooth', baseName: 'Smooth', words: ['soften', 'even out', 'noise', 'rough scan'], tip: 'Even out a mesh body\'s surface without shrinking it: a rough scan or a faceted print file.' }),
  feature(ShellMeshCmd, { id: 'mesh.shell', label: 'Shell', icon: 'mesh-shell', featureType: 'meshshell', baseName: 'MeshShell', words: ['hollow', 'wall thickness', 'drain hole', 'save material'], tip: 'Make a mesh body hollow with a wall of a thickness, inside or outside its surface, with drain holes through the wall.' }),
  feature(PlainMeshCmd, { id: 'mesh.close', label: 'Make Closed Mesh', icon: 'mesh-close', featureType: 'meshclose', baseName: 'CloseMesh', idle: 'Every hole filled, whatever its size, and the triangles turned to face out', words: ['watertight', 'close holes', 'fill holes', 'solid mesh'], tip: 'Fill every hole of a mesh body, whatever its size, and turn its triangles to face out: a closed mesh prints and converts.' }),
  feature(PlainMeshCmd, { id: 'mesh.reverse', label: 'Reverse Normal', icon: 'mesh-reverse', featureType: 'meshreverse', baseName: 'ReverseNormal', idle: 'Every triangle turned round: inside out becomes outside out', words: ['flip normals', 'inside out', 'invert'], tip: 'Turn every triangle of a mesh body round (a file written inside out).' }),
  feature(PlainMeshCmd, { id: 'mesh.separate', label: 'Separate', icon: 'mesh-separate', featureType: 'meshseparate', baseName: 'Separate', idle: 'Each loose piece of the mesh its own body', words: ['split pieces', 'shells', 'loose parts'], tip: 'Make each loose piece of a mesh body a mesh body of its own.' }),
  feature(PlainMeshCmd, { id: 'mesh.combine', label: 'Combine', icon: 'mesh-combine', featureType: 'meshcombine', baseName: 'CombineMesh', min2: true, idle: 'The mesh bodies made one (the first keeps its name)', words: ['join meshes', 'merge meshes'], tip: 'Make several mesh bodies one mesh body (the first one picked keeps its name).' }),
];
const TL_ICON = Object.fromEntries(MESH_TOOL_COMMANDS.map((c) => [c.featureType, `tl-${c.featureType}`]));

/** The commands, their place in the MESH tab, the body menu, the timeline's icons, the progress of long steps. */
export function registerMeshTools(app) {
  patchConvert();
  app.register(MESH_TOOL_COMMANDS);
  const tab = WORKSPACES.design.tabs.find((t) => t.id === 'mesh');
  if (tab && !tab.groups.some((g) => g.label === 'PREPARE')) {
    const at = tab.groups.findIndex((g) => g.label === 'INSERT') + 1;
    tab.groups.splice(at, 0, { label: 'PREPARE', buttons: ['mesh.repair', 'mesh.groups', 'mesh.remesh', 'mesh.reduce'], menu: ['mesh.repair', 'mesh.groups', 'mesh.remesh', 'mesh.reduce'] });
    const mod = tab.groups.find((g) => g.label === 'MODIFY');
    if (mod) {
      mod.buttons = ['mesh.planeCut', 'mesh.eraseFill', 'mesh.shell', 'mesh.convert'];
      mod.menu = ['mesh.planeCut', 'mesh.eraseFill', 'mesh.smooth', 'mesh.shell', 'mesh.close', 'mesh.reverse', 'mesh.separate', 'mesh.combine', 'mesh.convert'];
    }
  }
  app.timelineIconFor = ((prev) => (f) => TL_ICON[f.type] || prev?.(f))(app.timelineIconFor);
  app.bodyMenuExtras.push((bodyId) => (app.vp.bodies.get(bodyId)?.kind === 'mesh' ? [
    { label: 'Repair…', icon: 'mesh-repair', action: () => app.runWith('mesh.repair', [{ kind: 'body', bodyId }]) },
    { label: 'Reduce…', icon: 'mesh-reduce', action: () => app.runWith('mesh.reduce', [{ kind: 'body', bodyId }]) },
    { label: 'Plane Cut…', icon: 'mesh-cut', action: () => app.runWith('mesh.planeCut', [{ kind: 'body', bodyId }]) },
  ] : []));
  // a long step on a big mesh: how far along, in the open dialog's message
  if (app.kernel) {
    const prev = app.kernel.onProgress;
    app.kernel.onProgress = (p) => {
      prev?.(p);
      const dlg = app.command?.dlg;
      if (dlg && p.frac < 1) dlg.message(`${p.label}: ${Math.round(p.frac * 100)}%`, 'info');
    };
  }
}
