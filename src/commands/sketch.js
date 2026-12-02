// Sketch commands: Create Sketch (plane/face pick), Finish Sketch, drawing tools, constraints,
// modify tools, construction toggle, project.
import { uid } from '../core/events.js';
import { toast } from '../ui/dom.js';
import { newSketchData, isCurve } from '../sketch/model.js';
import { SketchEditor } from '../sketch/editor.js';
import {
  LineTool, RectTool, CircleTool, ArcTool, PolygonTool, SlotTool, PointTool, SplineTool, DimensionTool,
  ConstraintTool, constraintFromSelection, TrimTool, SketchFilletTool, OffsetTool, MirrorTool, CircPatternTool,
  RectPatternTool, ProjectTool,
} from '../sketch/tools.js';
import { pick } from '../view/picking.js';
import { startSketchMove } from '../sketch/movecopy.js';
import { FeatureCommand, restorePicks } from './feature.js';
import { planeItem } from './construct.js';

/**
 * (0.103.0) Why a sketch cannot sit on this construction plane (Redefine Sketch Plane, the dialog and the AI alike), or
 * null when it can: made after the sketch in the timeline, suppressed, failed or deleted.
 */
export function cplaneRefusal(app, sketchFeature, planeId) {
  const doc = app.doc, pf = doc.feature(planeId);
  if (!pf) return 'That plane was deleted';
  const nm = pf.name || pf.id;
  if (doc.featureIndex(planeId) >= doc.featureIndex(sketchFeature.id)) return `${nm} comes after ${sketchFeature.name} in the timeline`;
  if (pf.suppressed) return `${nm} is suppressed`;
  if (app.regen.status.get(planeId)?.status === 'error') return `${nm} failed`;
  return null;
}

export const editorFactory = (app, f) => new SketchEditor(app, f);

/** Create a sketch on a plane ref and enter sketch mode. */
export async function createSketchOn(app, plane) {
  let fid = null;
  await app.commit('Create Sketch', (doc) => {
    const f = { id: uid('sketch'), type: 'sketch', name: doc.nextName('Sketch'), plane, sk: newSketchData(), _new: true };
    doc.addFeature(f);
    fid = f.id;
  }, app.doc.marker);
  await app.enterSketchMode(fid, editorFactory);
}

/** Command: pick a plane or planar face, then create a sketch. */
class PickSketchPlane {
  constructor(app) { this.app = app; this.id = 'sketch.create'; this.hint = 'Select a plane or planar face for the sketch'; }
  start() {
    this.app.constructLayer.force(true);
    this.app.setCommand(this);
  }
  pointerMove(info) {
    const it = pick(this.app.vp, info.x, info.y, new Set(['plane', 'face']));
    this.app.vp.setHover(it && it.kind === 'face' ? it : null);
    this.hoverPlane = it?.kind === 'plane' ? it : null;
    return true;
  }
  async click(info) {
    const it = pick(this.app.vp, info.x, info.y, new Set(['plane', 'face']));
    if (!it) return true;
    if (it.kind === 'face' && it.faceType && it.faceType !== 'PLANE') { toast('Select a planar face', 'warn'); return true; }
    const plane = await planeFromItem(this.app, it);
    this.done();
    await createSketchOn(this.app, plane);
    return true;
  }
  done() { this.app.constructLayer.force(false); this.app.vp.setHover(null); this.app.endCommand(); }
  cancel() { this.app.constructLayer.force(false); this.app.vp.setHover(null); }
}

export async function planeFromItem(app, it) {
  // a component's origin plane keeps its component (the sketch sits where the component is)
  if (it.kind === 'plane') return it.ref.kind === 'origin' ? { kind: 'origin', name: it.ref.name, ...(it.ref.comp ? { comp: it.ref.comp } : {}) } : { kind: 'cplane', id: it.ref.id };
  if (it.kind === 'face') {
    const ref = await app.refFor(it);
    return { kind: 'face', ref };
  }
  return null;
}

/**
 * (0.103.0) Redefine Sketch Plane (right-click a sketch in the timeline or the browser): one box for the plane the
 * sketch goes on - an origin plane, a construction plane made before it, or a planar face of a body as it stands before
 * the sketch (the timeline rolls back to the sketch while the dialog is open, as Edit Feature does). The plane it is on
 * now is in the box, or red under it as "(missing) ..." when it is gone; OK puts the sketch on the new plane, one undo
 * step. Its curves keep their sketch coordinates there, and the steps after it rebuild from there, their
 * picks following by name.
 */
export class RedefineSketchPlaneCmd extends FeatureCommand {
  get title() { return 'REDEFINE SKETCH PLANE'; }
  editLabel() { return 'Redefine Sketch Plane'; }
  async start() { this.app.constructLayer.force(true); await super.start(); }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); this.app.constructLayer.rebuild(); }
  async build(d, f) {
    this.plane = d.selection('plane', 'Plane', { filter: new Set(['plane', 'face']), prompt: 'Select a plane or planar face' });
    const p = f?.plane;
    if (p?.kind === 'face' && p.ref) await restorePicks(this, this.plane, [p.ref], { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }) });
    else if (p?.kind === 'cplane' && cplaneRefusal(this.app, this.editing, p.id)) {
      const pf = this.app.doc.feature(p.id);
      this.plane.set([]);
      this.plane.setMissing?.([pf ? `the plane ${pf.name}` : 'a construction plane that was deleted']);
    } else this.plane.set(planeItem(p));
  }
  acceptPick(sel, it) {
    if (it.kind === 'face' && it.faceType && it.faceType !== 'PLANE') { toast('Pick a planar face', 'info'); return false; }
    if (it.kind === 'plane' && it.ref?.kind === 'cplane') {
      const why = cplaneRefusal(this.app, this.editing, it.ref.id);
      if (why) { toast(`${why}: ${/comes after/.test(why) ? 'pick a plane made before it' : 'pick another plane'}`, 'info'); return false; }
    }
    return true;
  }
  async fill(f) { f.plane = await planeFromItem(this.app, this.plane.items[0]); }
}

const sketchOnly = (app) => app.mode === 'sketch';
const tool = (Cls, ...args) => (app) => { app.sketch.setTool(new Cls(app.sketch, ...args)); };

function consCmd(id, label, icon, type, key) {
  return {
    id, label, icon, context: 'sketch', key, tip: `${label} constraint`,
    enabled: sketchOnly,
    run: (app) => {
      const ed = app.sketch;
      if (constraintFromSelection(ed, type)) return;
      ed.setTool(new ConstraintTool(ed, type));
    },
  };
}

export const SKETCH_COMMANDS = [
  {
    id: 'sketch.create', label: 'Create Sketch', icon: 'sketch-create', context: 'model', tip: 'Create a new sketch on a plane or planar face.',
    enabled: (app) => app.workspace === 'design',
    run: async (app) => {
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      const pre = app.selection.find((s) => s.kind === 'plane' || (s.kind === 'face' && (!s.faceType || s.faceType === 'PLANE')));
      if (pre) { const plane = await planeFromItem(app, pre); app.setSelection([]); await createSketchOn(app, plane); return; }
      new PickSketchPlane(app).start();
    },
  },
  // (0.103.0) Redefine Sketch Plane: on a sketch's right-click in the timeline and the browser (no ribbon place);
  // from the command search it takes the sketch that is open, else the one picked in the timeline
  {
    id: 'sketch.redefine', label: 'Redefine Sketch Plane', icon: 'sketch-redefine', context: 'model', noRepeat: true,
    enabled: (app) => app.workspace === 'design',
    words: ['sketch plane', 'move sketch to another face', 'change sketch plane', 'lost sketch plane', 'sketch face gone'],
    tip: 'Put a sketch on another plane or planar face: its curves keep their place in the sketch, and the steps after it rebuild there. Right-click the sketch in the timeline or the browser.',
    run: (app, args) => {
      const picked = [...(app.timeline?.selected || [])];
      const one = picked.length === 1 && app.doc.feature(picked[0])?.type === 'sketch' ? picked[0] : null;
      return app.redefineSketchPlane(args?.sketchId || app.sketch?.feature.id || one);
    },
  },
  { id: 'sketch.finish', label: 'Finish Sketch', icon: 'finish-sketch', context: 'sketch', finish: true, enabled: sketchOnly, run: (app) => app.exitSketchMode(true) },
  { id: 'sk.line', label: 'Line', icon: 'line', key: 'l', context: 'sketch', enabled: sketchOnly, tip: 'Draw lines and tangent arcs (drag from the end point).', run: tool(LineTool) },
  { id: 'sk.rect', label: '2-Point Rectangle', icon: 'rect-2pt', key: 'r', context: 'sketch', enabled: sketchOnly, run: tool(RectTool, '2pt') },
  { id: 'sk.rect3', label: '3-Point Rectangle', icon: 'rect-3pt', context: 'sketch', enabled: sketchOnly, run: tool(RectTool, '3pt') },
  { id: 'sk.rectCenter', label: 'Center Rectangle', icon: 'rect-center', context: 'sketch', enabled: sketchOnly, run: tool(RectTool, 'center') },
  { id: 'sk.circle', label: 'Center Diameter Circle', icon: 'circle-center', key: 'c', context: 'sketch', enabled: sketchOnly, run: tool(CircleTool, 'center') },
  { id: 'sk.circle2', label: '2-Point Circle', icon: 'circle-2pt', context: 'sketch', enabled: sketchOnly, run: tool(CircleTool, '2pt') },
  { id: 'sk.circle3', label: '3-Point Circle', icon: 'circle-3pt', context: 'sketch', enabled: sketchOnly, run: tool(CircleTool, '3pt') },
  { id: 'sk.arc3', label: '3-Point Arc', icon: 'arc-3pt', context: 'sketch', enabled: sketchOnly, run: tool(ArcTool, '3pt') },
  { id: 'sk.arcCenter', label: 'Center Point Arc', icon: 'arc-center', context: 'sketch', enabled: sketchOnly, run: tool(ArcTool, 'center') },
  { id: 'sk.arcTangent', label: 'Tangent Arc', icon: 'arc-tangent', context: 'sketch', enabled: sketchOnly, run: tool(ArcTool, 'tangent') },
  { id: 'sk.polygon', label: 'Circumscribed Polygon', icon: 'polygon', context: 'sketch', enabled: sketchOnly, run: tool(PolygonTool, 'circumscribed') },
  { id: 'sk.polygonIn', label: 'Inscribed Polygon', icon: 'polygon', context: 'sketch', enabled: sketchOnly, run: tool(PolygonTool, 'inscribed') },
  { id: 'sk.slot', label: 'Center to Center Slot', icon: 'slot', context: 'sketch', enabled: sketchOnly, run: tool(SlotTool) },
  { id: 'sk.spline', label: 'Fit Point Spline', icon: 'spline', context: 'sketch', enabled: sketchOnly, run: tool(SplineTool) },
  { id: 'sk.point', label: 'Point', icon: 'point', context: 'sketch', enabled: sketchOnly, run: tool(PointTool) },
  { id: 'sk.dim', label: 'Sketch Dimension', icon: 'dimension', key: 'd', context: 'sketch', enabled: sketchOnly, tip: 'Dimension lines, points, circles, arcs and angles.', run: tool(DimensionTool) },
  { id: 'sk.trim', label: 'Trim', icon: 'trim', key: 't', context: 'sketch', enabled: sketchOnly, run: tool(TrimTool, 'trim') },
  { id: 'sk.extend', label: 'Extend', icon: 'extend', context: 'sketch', enabled: sketchOnly, run: tool(TrimTool, 'extend') },
  { id: 'sk.break', label: 'Break', icon: 'break', context: 'sketch', enabled: sketchOnly, run: tool(TrimTool, 'break') },
  { id: 'sk.fillet', label: 'Sketch Fillet', icon: 'sketch-fillet', context: 'sketch', enabled: sketchOnly, run: tool(SketchFilletTool) },
  {
    id: 'sk.offset', label: 'Offset', icon: 'sketch-offset', key: 'o', context: 'sketch', enabled: sketchOnly,
    run: (app) => { const t = new OffsetTool(app.sketch); t.start(); app.sketch.setTool(t); },
  },
  { id: 'sk.mirror', label: 'Mirror', icon: 'sketch-mirror', context: 'sketch', enabled: sketchOnly, run: tool(MirrorTool) },
  { id: 'sk.patternCirc', label: 'Circular Pattern', icon: 'sketch-pattern-circ', context: 'sketch', enabled: sketchOnly, run: tool(CircPatternTool) },
  { id: 'sk.patternRect', label: 'Rectangular Pattern', icon: 'sketch-pattern-rect', context: 'sketch', enabled: sketchOnly, run: tool(RectPatternTool) },
  { id: 'sk.move', label: 'Move/Copy', icon: 'sketch-move', key: 'm', context: 'sketch', enabled: sketchOnly, tip: 'Move, turn or copy sketch objects with the Move/Copy handle: drag it, set its pivot, or type the distances. The sketch\'s constraints still hold.', run: (app) => { startSketchMove(app); } },
  { id: 'sk.project', label: 'Project', icon: 'project', key: 'p', context: 'sketch', enabled: sketchOnly, tip: 'Project body edges, faces and vertices into the sketch.', run: tool(ProjectTool) },
  {
    id: 'sk.construction', label: 'Normal / Construction', icon: 'construction', key: 'x', context: 'sketch', enabled: sketchOnly,
    run: (app) => {
      const ed = app.sketch;
      const { ents } = ed.selectedIds();
      const curves = ents.filter((id) => isCurve(ed.sk.ents[id]));
      if (!curves.length) { toast('Select sketch curves first', 'info'); return; }
      ed.begin('Construction');
      const to = !curves.every((id) => ed.sk.ents[id].cons);
      for (const id of curves) ed.sk.ents[id].cons = to;
      ed.solve();
    },
  },
  consCmd('sk.c.coincident', 'Coincident', 'c-coincident', 'coincident'),
  consCmd('sk.c.collinear', 'Collinear', 'c-collinear', 'collinear'),
  consCmd('sk.c.concentric', 'Concentric', 'c-concentric', 'concentric'),
  consCmd('sk.c.midpoint', 'Midpoint', 'c-midpoint', 'midpoint'),
  consCmd('sk.c.fix', 'Fix/Unfix', 'c-fix', 'fix'),
  consCmd('sk.c.parallel', 'Parallel', 'c-parallel', 'parallel'),
  consCmd('sk.c.perpendicular', 'Perpendicular', 'c-perpendicular', 'perpendicular'),
  consCmd('sk.c.hv', 'Horizontal/Vertical', 'c-horiz-vert', 'horizontalVertical'),
  consCmd('sk.c.tangent', 'Tangent', 'c-tangent', 'tangent'),
  consCmd('sk.c.equal', 'Equal', 'c-equal', 'equal'),
  consCmd('sk.c.symmetric', 'Symmetry', 'c-symmetric', 'symmetric'),
];
