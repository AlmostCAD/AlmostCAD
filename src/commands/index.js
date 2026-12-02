// Command registry + workspace/tab/group toolbar layout.
import { uid } from '../core/events.js';
import { toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import { writeDXF, readDXF, entitiesToCurves } from '../io/dxf.js';
import { overkill } from '../io/overkill.js';
import { SKETCH_COMMANDS, createSketchOn, editorFactory } from './sketch.js';
import * as S from './solid.js';
import * as C from './construct.js';
import { AnchorCmd } from './anchor.js';
import { JointCmd } from './joint.js';
import { DriveJointsCmd } from './drivejoints.js';
import { NewComponentCmd, AssignCmd } from './components.js';
import { PhysicalMaterialCmd } from './material.js';
import { AppearanceCmd } from './appearance.js';
import { CoilCmd } from './coil.js';
import { NavTool } from '../ui/panels.js';
import { openPreferences, openUnits, openParameters } from '../ui/prefsOpen.js'; // (c119w: from their own part)
import { curvePolyline, isCurve, newSketchData } from '../sketch/model.js';
import { addCurvesToSketch } from '../sketch/insert.js';

export { addCurvesToSketch };
import { pick } from '../view/picking.js';
import { saveDesignTemplateCmd, newFromDesignTemplateCmd } from '../app/designtemplates.js';
import * as THREE from 'three';
import { stepNames } from '../fab/names.js'; // (c119w: not the fab check)

const model = (app) => app.workspace === 'design';
// what RENDER's SETUP group carries from DESIGN: Physical Material, Appearance, Move/Copy
const modelOrRender = (app) => app.workspace === 'design' || app.workspace === 'render';
const feature = (Cls, extra = {}) => ({
  context: 'model',
  enabled: model,
  run: async (app, args) => {
    if (app.mode === 'sketch' && !args?.edit) await app.exitSketchMode(true);
    const cmd = new Cls(app, { ...extra.def, ...extraDef(extra) }, args?.edit || null);
    cmd.args = args || null;   // what the caller hands over (a component menu's parent, ...)
    await cmd.start();
  },
  ...extra,
});
function extraDef(extra) { return { id: extra.id, label: extra.label, icon: extra.icon, featureType: extra.featureType, baseName: extra.baseName, shape: extra.shape }; }

export const BASE_COMMANDS = [
  // ------------------------------------------------------------------ solid create
  feature(S.ExtrudeCmd, { id: 'extrude', label: 'Extrude', icon: 'extrude', key: 'e', edits: 'extrude', tip: 'Extrude a profile or planar face to add or remove material.' }),
  feature(S.RevolveCmd, { id: 'revolve', label: 'Revolve', icon: 'revolve', edits: 'revolve', tip: 'Revolve a profile around an axis.' }),
  feature(S.SweepCmd, { id: 'sweep', label: 'Sweep', icon: 'sweep', edits: 'sweep', tip: 'Sweep a profile along a path.' }),
  feature(S.LoftCmd, { id: 'loft', label: 'Loft', icon: 'loft', edits: 'loft', tip: 'Loft between two or more profiles.' }),
  feature(S.HoleCmd, { id: 'hole', label: 'Hole', icon: 'hole', key: 'h', edits: 'hole', tip: 'Simple, counterbore or countersink holes at sketch points.' }),
  feature(S.PrimitiveCmd, { id: 'box', label: 'Box', icon: 'box', featureType: 'primitive', baseName: 'Box', shape: 'box', edits: 'primitive', editsWhen: (f) => f.shape === 'box' }),
  feature(S.PrimitiveCmd, { id: 'cylinder', label: 'Cylinder', icon: 'cylinder', featureType: 'primitive', baseName: 'Cylinder', shape: 'cylinder', edits: 'primitive', editsWhen: (f) => f.shape === 'cylinder' }),
  feature(CoilCmd, { id: 'coil', label: 'Coil', icon: 'coil', featureType: 'coil', baseName: 'Coil', edits: 'coil', tip: 'A section swept round an axis along a helix: a spring (Circular, New Body), an Acme screw (Acme section joined onto a rod) or a helical slot (Square, Cut).' }),
  feature(S.MirrorCmd, { id: 'mirror', label: 'Mirror', icon: 'mirror', edits: 'mirror' }),
  feature(S.RectPatternCmd, { id: 'pattern.rect', label: 'Rectangular Pattern', icon: 'pattern-rect', featureType: 'pattern', baseName: 'RectangularPattern', edits: 'pattern', editsWhen: (f) => f.kind === 'rect' }),
  feature(S.CircPatternCmd, { id: 'pattern.circ', label: 'Circular Pattern', icon: 'pattern-circ', featureType: 'pattern', baseName: 'CircularPattern', edits: 'pattern', editsWhen: (f) => f.kind === 'circ' }),
  // ------------------------------------------------------------------ modify
  feature(S.PressPullCmd, { id: 'presspull', label: 'Press Pull', icon: 'press-pull', key: 'q', edits: 'presspull', tip: 'Offset a face (or fillet an edge).' }),
  feature(S.FilletCmd, { id: 'fillet', label: 'Fillet', icon: 'fillet', key: 'f', edits: 'fillet', tip: 'Round edges with one radius, a chord length, or a radius that changes along the edge.' }),
  feature(S.ChamferCmd, { id: 'chamfer', label: 'Chamfer', icon: 'chamfer', edits: 'chamfer' }),
  feature(S.ShellCmd, { id: 'shell', label: 'Shell', icon: 'shell', edits: 'shell' }),
  feature(S.CombineCmd, { id: 'combine', label: 'Combine', icon: 'combine', edits: 'combine' }),
  feature(S.MoveCmd, { id: 'move', label: 'Move/Copy', icon: 'move-copy', key: 'm', edits: 'move', featureType: 'move', baseName: 'Move', enabled: modelOrRender, alsoIn: ['render'], tip: 'Move, turn or copy bodies: drag the handle, set its pivot, or type the distances. What is anchored to them comes along.' }),
  // ------------------------------------------------------------------ assemble: parts that ride on other parts
  // components (0.9): New Component (empty / from bodies), Move to Component
  feature(NewComponentCmd, { id: 'component.new', label: 'New Component', icon: 'comp-new', edits: 'component', editsWhen: (f) => (f.comps || []).length <= 1, featureType: 'component', baseName: 'Component', tip: 'Make a component: an empty one to model in (it becomes the active one), or one from bodies you pick. What is in a component moves together.' }),
  feature(AssignCmd, { id: 'component.assign', label: 'Move to Component', icon: 'comp-assign', edits: 'assign', featureType: 'assign', baseName: 'MoveToComponent', tip: 'Put bodies, and the hardware on them, in another component or back at the top level.' }),
  feature(AnchorCmd, { id: 'anchor', label: 'Anchor', icon: 'anchor', edits: 'anchor', editsWhen: (f) => !f.release, featureType: 'anchor', baseName: 'Anchor', tip: 'Anchor bodies to the body they ride on: when it moves, they move with it.' }),
  feature(AnchorCmd, { id: 'anchor.release', label: 'Release Anchor', icon: 'anchor-release', edits: 'anchor', editsWhen: (f) => !!f.release, featureType: 'anchor', baseName: 'ReleaseAnchor', def: { release: true }, tip: 'Release anchored bodies: the body they rode on moves without them from here on.' }),
  // joints (#87): component 1 put on component 2 by a joint origin on each, then moved by its motion (Rigid,
  // Revolute, Slider, Cylindrical, Pin-Slot, Planar, Ball); As-Built joins two components where they stand; Drive Joints
  // types where a joint's motions go. A joint's motions are parameters: the Sliders panel's JOINTS rows move them
  feature(JointCmd, { id: 'joint', label: 'Joint', icon: 'joint', key: 'j', edits: 'joint', editsWhen: (f) => !f.asBuilt, featureType: 'joint', tip: 'Join two components: snap a joint origin on each (a face\'s center, a round edge\'s center, an edge\'s middle or end), component 1 goes onto component 2, then pick how it may move - Rigid, Revolute, Slider, Cylindrical, Pin-Slot, Planar or Ball.' }),
  feature(JointCmd, { id: 'joint.asbuilt', label: 'As-Built Joint', icon: 'joint-asbuilt', edits: 'joint', editsWhen: (f) => !!f.asBuilt, featureType: 'joint', def: { asBuilt: true }, tip: 'Join two components where they already stand: pick the two, one joint origin, and how they may move.' }),
  {
    id: 'joint.drive', label: 'Drive Joints', icon: 'drive-joints', context: 'model', enabled: model, noRepeat: true,
    tip: 'Move a joint by typing where its motions go (its rotation, its slide), inside its limits.',
    run: (app, args) => { new DriveJointsCmd(app).start(args || {}); },
  },
  {
    id: 'delete', label: 'Delete', icon: 'delete', context: 'any', noRepeat: true,
    run: async (app) => {
      if (app.mode === 'sketch') { app.sketch.deleteSelection(); return; }
      const tl = app.timeline?.selected;
      if (tl && tl.size) { await app.deleteFeatures([...tl]); tl.clear(); return; }
      // components picked in the browser: Delete Component (asks first, as its menu item); bodies picked with them and
      // not inside them are deleted as bodies. Only whole-body picks delete bodies; a picked face or edge never takes
      // its body with it
      const comps = [...new Set(app.selection.filter((s) => s.kind === 'comp').map((s) => s.comp))].filter((c) => app.compById(c));
      const inComps = new Set(comps.flatMap((c) => app.compBodies(c)));
      const bodies = [...new Set(app.selection.filter((s) => s.kind === 'body' && s.bodyId).map((s) => s.bodyId))].filter((b) => !inComps.has(b));
      if (comps.length && !(await app.deleteComponents(comps))) return;   // cancelled: nothing is deleted
      const left = bodies.filter((b) => app.vp.bodies.has(b));
      if (left.length) await app.deleteBodies(left);
      if (comps.length || bodies.length) return;
      if (app.selection.some((s) => s.kind === 'face' || s.kind === 'edge' || s.kind === 'vertex')) {
        toast('Faces and edges are not deleted on their own: pick the body in the browser (or its feature in the timeline) to delete it', 'info', 5000);
        return;
      }
      toast('Select bodies, components, sketch geometry or timeline features to delete', 'info');
    },
  },
  feature(PhysicalMaterialCmd, { id: 'material', label: 'Physical Material', icon: 'material', noRepeat: true, enabled: modelOrRender, alsoIn: ['render'], tip: 'What the picked bodies are made of (6061 aluminum, 1018 steel, acetal, bronze…): their colour, their weight and the MATERIAL in parts lists and build sheets.' }),
  {
    id: 'appearance', label: 'Appearance', icon: 'appearance', key: 'a', context: 'model', enabled: modelOrRender, alsoIn: ['render'], noRepeat: true,
    tip: 'How bodies, components and faces look (galvanized, powder coat, #4 stainless…): drag an appearance onto them. The look only: what they are made of, their weight and the parts list stay with the physical material.',
    run: async (app) => {
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      await new AppearanceCmd(app).start();
    },
  },
  { id: 'parameters', label: 'Change Parameters', icon: 'parameters', context: 'any', noRepeat: true, run: (app) => openParameters(app) },
  // (0.103.0) MODIFY > Compute All (Ctrl+B): every step of the timeline worked out again from the first, and what
  // turned yellow or red said (the first such step picked in the timeline)
  { id: 'computeAll', label: 'Compute All', icon: 'compute-all', context: 'model', enabled: model, noRepeat: true, keyLabel: 'Ctrl+B', words: ['regenerate', 'rebuild', 'recompute', 'refresh', 'timeline warnings', 'timeline errors', 'yellow', 'red'], tip: 'Work out every step of the timeline again, from the first: steps with a warning turn yellow, steps that fail turn red. Good to run before you save.', run: (app) => app.computeAll() },
  // ------------------------------------------------------------------ construct
  feature(C.OffsetPlaneCmd, { id: 'plane.offset', label: 'Offset Plane', icon: 'offset-plane', featureType: 'cplane', edits: 'cplane', editsWhen: (f) => f.mode === 'offset' }),
  feature(C.AnglePlaneCmd, { id: 'plane.angle', label: 'Plane at Angle', icon: 'plane-angle', featureType: 'cplane', edits: 'cplane', editsWhen: (f) => f.mode === 'angle' }),
  feature(C.MidPlaneCmd, { id: 'plane.mid', label: 'Midplane', icon: 'midplane', featureType: 'cplane', edits: 'cplane', editsWhen: (f) => f.mode === 'mid' }),
  feature(C.ThreePointPlaneCmd, { id: 'plane.3pt', label: 'Plane Through Three Points', icon: 'plane-3pt', featureType: 'cplane', edits: 'cplane', editsWhen: (f) => f.mode === '3pt' }),
  feature(C.AxisEdgeCmd, { id: 'axis.edge', label: 'Axis Through Edge', icon: 'axis-edge', featureType: 'caxis', edits: 'caxis', editsWhen: (f) => f.mode === 'edge' }),
  feature(C.AxisCylCmd, { id: 'axis.cyl', label: 'Axis Through Cylinder/Cone', icon: 'axis-cyl', featureType: 'caxis', edits: 'caxis', editsWhen: (f) => f.mode === 'cyl' }),
  feature(C.Axis2ptCmd, { id: 'axis.2pt', label: 'Axis Through Two Points', icon: 'axis-2pt', featureType: 'caxis', edits: 'caxis', editsWhen: (f) => f.mode === '2pt' }),
  // ------------------------------------------------------------------ inspect
  { id: 'measure', label: 'Measure', icon: 'measure', key: 'i', context: 'any', run: (app) => new C.MeasureCmd(app).start() },
  { id: 'section', label: 'Section Analysis', icon: 'section', context: 'model', run: (app) => { if (app.sectionPlane) { C.setSection(app, null); app.emit('display'); return; } new C.SectionCmd(app).start(); } },
  { id: 'section.off', label: 'Section Off', icon: 'section', hidden: true, run: (app) => { C.setSection(app, null); app.emit('display'); } },
  // ------------------------------------------------------------------ view / misc
  { id: 'navtool', label: 'Navigate', icon: 'pan', hidden: true, noRepeat: true, run: (app, a) => new NavTool(app, a).start() },
  {
    id: 'lookAt', label: 'Look At', icon: 'look-at', context: 'any', noRepeat: true,
    run: (app) => {
      if (app.sketch) { app.sketch.lookAt(false); return; }
      // the construction planes are shown for this command only: a body face under the cursor wins over a plane in
      // front of it (clicking the top face of a part looks down on it, not along the origin plane in front)
      const target = (info) => pick(app.vp, info.x, info.y, new Set(['face'])) || pick(app.vp, info.x, info.y, new Set(['plane']));
      const cmd = {
        id: 'lookAt', hint: 'Select a face or plane to look at',
        pointerMove: (info) => { const it = target(info); app.vp.setHover(it?.bodyId ? it : null); return true; },
        click: async (info) => {
          const it = target(info);
          if (!it) return true;
          let n, up = [0, 0, 1];
          if (it.kind === 'face') { try { const r = await app.kernel.call('faceFrame', { index: app.doc.marker - 1, bodyId: it.bodyId, i: it.i }); n = r.frame.n; up = r.frame.y; } catch { toast('Pick a planar face', 'warn'); return true; } }
          else if (it.ref.kind === 'origin') { n = { XY: [0, 0, 1], XZ: [0, -1, 0], YZ: [1, 0, 0] }[it.ref.name]; up = it.ref.name === 'XY' ? [0, 1, 0] : [0, 0, 1]; }
          else { const fr = app.regen.planes.get(it.ref.id); n = fr.n; up = fr.y; }
          app.vp.nav.setView(new THREE.Vector3(...n), new THREE.Vector3(...up), { face: true });
          app.vp.setHover(null); app.endCommand(); app.constructLayer.force(false);
          return true;
        },
        cancel: () => { app.vp.setHover(null); app.constructLayer.force(false); },
      };
      app.constructLayer.force(true);
      app.setCommand(cmd);
    },
  },
  {
    id: 'toggleVis', label: 'Toggle Visibility', icon: 'eye', key: 'v', context: 'model', noRepeat: true,
    run: (app) => {
      const ids = [...new Set(app.selection.filter((s) => s.bodyId).map((s) => s.bodyId))];
      if (!ids.length) { toast('Select bodies to show/hide', 'info'); return; }
      for (const id of ids) { const st = app.doc.bodyState(id); app.setBodiesVisible([id], st.visible === false); }
      app.setSelection([]);
    },
  },
  // Copy and Paste between designs (round 9, app/clipboard.js): the steps that make what is picked, pasted at the end of
  // this design's timeline or another's (Ctrl+C / Ctrl+V in onKey)
  { id: 'edit.copy', label: 'Copy', icon: 'copy', context: 'model', noRepeat: true, keyLabel: 'Ctrl+C', words: ['clipboard', 'duplicate', 'copy to another design'], enabled: (app) => app.canCopy(), tip: 'Copy the bodies or components picked, with the timeline steps that make them (sketches, parameters, appearances): Paste puts them in this design or another one.', run: (app) => { app.copyPicked(); } },
  { id: 'edit.paste', label: 'Paste', icon: 'paste', context: 'model', noRepeat: true, keyLabel: 'Ctrl+V', words: ['clipboard', 'linked copy', 'instance', 'occurrence', 'paste from another design'], enabled: (app) => app.canPaste(), tip: 'Paste what you copied, in the active component. A component copied in this design comes in as a linked copy (a change to one changes every copy); bodies, or what you copied in another design, come in as Paste New. Move/Copy opens on it so you can put it where it goes.', run: (app) => app.pasteClip() },
  { id: 'edit.pastenew', label: 'Paste New', icon: 'paste', context: 'model', noRepeat: true, keyLabel: 'Ctrl+Shift+V', words: ['clipboard', 'independent copy', 'unlinked copy', 'paste from another design'], enabled: (app) => app.canPaste(), tip: 'Paste what you copied as a new, separate copy: the timeline steps that make it, at the end of the timeline, in the active component, to edit on their own. Move/Copy opens on it so you can put it where it goes.', run: (app) => app.pasteNew() },
  { id: 'undo', label: 'Undo', icon: 'undo', context: 'any', noRepeat: true, run: (app) => app.undo() },
  { id: 'redo', label: 'Redo', icon: 'redo', context: 'any', noRepeat: true, run: (app) => app.redo() },
  { id: 'prefs', label: 'Preferences', icon: 'gear', context: 'any', noRepeat: true, run: (app) => openPreferences(app) },
  { id: 'units', label: 'Units', icon: 'units', context: 'any', noRepeat: true, hidden: true, run: (app) => openUnits(app) },
  // ------------------------------------------------------------------ file
  { id: 'file.new', label: 'New Design', icon: 'new-design', context: 'any', noRepeat: true, tip: 'Start a new design in a tab of its own; the designs open now stay open.', run: (app) => app.newDocument() },
  { id: 'file.open', label: 'Open…', icon: 'open', context: 'any', noRepeat: true, tip: 'Open a design in a tab of its own. A design that is already open comes up instead.', run: (app) => app.openDocument() },
  { id: 'file.save', label: 'Save', icon: 'save', context: 'any', noRepeat: true, run: (app) => app.save() },
  { id: 'file.saveAs', label: 'Save As…', icon: 'save-as', context: 'any', noRepeat: true, run: (app) => app.saveAs() },
  // (0.112.0) several designs open at once, a tab each (src/app/documents.js); the keys are App.onKey's
  { id: 'file.saveAll', label: 'Save All', icon: 'save', context: 'any', noRepeat: true, tip: 'Save every open design that has unsaved changes. A design never saved asks where to save it.', enabled: (app) => (app.docs || []).some((d) => d.dirty), reason: 'No open design has unsaved changes', run: (app) => app.saveAll() },
  { id: 'file.close', label: 'Close Tab', icon: 'close', keyLabel: 'Ctrl+W', context: 'any', noRepeat: true, tip: 'Close the tab shown: a design closes with its drawing tabs, a drawing tab closes that drawing. Asks to save unsaved changes first.', run: (app) => app.closeShown() },
  { id: 'file.closeAll', label: 'Close All Designs', icon: 'close', context: 'any', noRepeat: true, tip: 'Close every open design, asking to save each one that has unsaved changes. A new design is left open.', run: (app) => app.closeAllDocuments() },
  { id: 'file.next', label: 'Next Tab', icon: 'chevron-right', keyLabel: 'Ctrl+PageDown', context: 'any', noRepeat: true, tip: 'Show the next tab along the bar: the next design, or a drawing of one.', enabled: (app) => app.docTabList().length > 1, reason: 'Only one tab is open', run: (app) => app.stepDocument(1) },
  { id: 'file.previous', label: 'Previous Tab', icon: 'chevron-left', keyLabel: 'Ctrl+PageUp', context: 'any', noRepeat: true, tip: 'Show the tab before this one along the bar.', enabled: (app) => app.docTabList().length > 1, reason: 'Only one tab is open', run: (app) => app.stepDocument(-1) },
  // your own design templates (0.35.0, app/designtemplates.js)
  { id: 'file.newFromTemplate', label: 'New from Template…', icon: 'tpl-new', context: 'any', noRepeat: true, tip: 'Start a new design from one of your design templates (it asks for the sizes the template asks for).', run: (app) => newFromDesignTemplateCmd(app) },
  { id: 'file.saveTemplate', label: 'Save as Template…', icon: 'tpl-save', context: 'any', noRepeat: true, tip: 'Keep this design as a template to start new ones from; pick the parameters it asks for.', run: (app) => saveDesignTemplateCmd(app) },
  // --- 0.113.0 c114v --- version history (app/versions.js)
  { id: 'file.versions', label: 'Version History…', icon: 'versions', context: 'any', noRepeat: true, words: ['versions', 'history', 'revisions', 'older version', 'milestone', 'promote', 'compare versions', 'restore'], tip: 'The versions every Save kept of this design: open an older one read-only, promote it to the latest, compare two, save a copy, make a milestone.', run: (app) => app.openVersionHistory() },
  { id: 'file.recover', label: 'Recover Unsaved Work…', icon: 'undo', context: 'any', noRepeat: true, tip: 'Designs AlmostCAD closed before they were saved: open the recovered copy, the last saved file, or discard it.', run: (app) => app.offerRecovery({ quiet: false }) },
  {
    id: 'export.step', label: 'Export STEP…', icon: 'export-step', context: 'any', noRepeat: true,
    run: async (app, args) => {
      const all = args?.ids || visibleBodyIds(app);
      if (!all.length) { toast('Nothing to export', 'warn'); return; }
      // (0.114.0) STEP holds solids: mesh bodies are left out, and said so
      const meshes = all.filter((id) => app.vp.bodies.get(id)?.kind === 'mesh');
      const ids = all.filter((id) => !meshes.includes(id));
      if (!ids.length) { toast('Mesh bodies are not written to STEP: Convert Mesh makes a solid of one first (or export them as STL, OBJ or 3MF)', 'warn', 6000); return; }
      let r;
      try { r = await app.kernel.call('exportSTEP', { index: app.doc.marker - 1, ids, names: stepNames(app, ids) }); } catch (e) { toast(`Export failed: ${e.message || e}`, 'error', 8000); return; }
      const p = await host.exportFile({ defaultName: `${app.doc.name}.step`, data: r.text, filters: [{ name: 'STEP (*.step)', extensions: ['step', 'stp'] }] });
      if (p) toast(`STEP saved: ${p}${meshes.length ? ` (${meshes.length} mesh ${meshes.length === 1 ? 'body' : 'bodies'} left out: Convert Mesh makes a solid of one)` : ''}`, 'ok', meshes.length ? 6000 : 3000);
    },
  },
  {
    id: 'export.stl', label: 'Export STL…', icon: 'export-stl', context: 'any', noRepeat: true,
    run: async (app) => {
      const ids = visibleBodyIds(app);
      if (!ids.length) { toast('Nothing to export', 'warn'); return; }
      const r = await app.kernel.call('exportSTL', { index: app.doc.marker - 1, ids });
      const p = await host.exportFile({ defaultName: `${app.doc.name}.stl`, data: r.bytes, filters: [{ name: 'STL (*.stl)', extensions: ['stl'] }] });
      if (p) toast(`STL saved: ${p}`, 'ok', 3000);
    },
  },
  {
    id: 'export.sketchDxf', label: 'Export Sketch as DXF…', icon: 'export-dxf', context: 'any', noRepeat: true,
    run: async (app, args) => {
      const id = args?.sketchId || app.sketch?.feature.id || app.doc.features.filter((f) => f.type === 'sketch').pop()?.id;
      const f = id && app.doc.feature(id);
      if (!f) { toast('No sketch to export', 'warn'); return; }
      const text = sketchToDXF(f.sk);
      const p = await host.exportFile({ defaultName: `${f.name}.dxf`, data: text, filters: [{ name: 'DXF (*.dxf)', extensions: ['dxf'] }] });
      if (p) toast(`Sketch DXF saved: ${p}`, 'ok', 3000);
    },
  },
  {
    id: 'insert.step', label: 'Insert STEP…', icon: 'insert-step', context: 'model', noRepeat: true,
    run: async (app) => {
      const f = await host.importFile({ filters: [{ name: 'STEP (*.step, *.stp)', extensions: ['step', 'stp'] }], binary: false });
      if (!f) return;
      toast('Reading STEP…', 'info', 1500);
      try { await app.kernel.call('inspectSTEP', { text: f.text }); }
      catch (e) { toast(`Could not read STEP: ${e.message}`, 'error'); return; }
      // the file kept once in the design (not in every undo step); read in its own units (inches or millimetres)
      await app.commit('Insert STEP', (doc) => {
        doc.addFeature({ id: uid('import'), type: 'import', name: doc.nextName('Import'), asset: doc.putAsset(f.text), units: 'file', fileName: f.name.replace(/\.(step|stp)$/i, '') });
      }, app.doc.marker);
      app.vp.fitAll();
    },
  },
  {
    id: 'insert.dxf', label: 'Insert DXF…', icon: 'insert-dxf', context: 'any', noRepeat: true,
    run: async (app) => {
      const f = await host.importFile({ filters: [{ name: 'DXF (*.dxf)', extensions: ['dxf'] }], binary: false });
      if (!f) return;
      let parsed;
      try { parsed = readDXF(f.text, { assumeUnits: 'in' }); } catch (e) { toast(`Could not read DXF: ${e.message}`, 'error'); return; }
      const curves = entitiesToCurves(parsed.entities, { explode: true });
      if (!curves.length) { toast('No geometry found in the DXF', 'warn'); return; }
      let guides = 0;
      if (app.mode === 'sketch') {
        app.sketch.begin('Insert DXF');
        ({ guides } = addCurvesToSketch(app.sketch.sk, curves));
        app.sketch.solve();
        app.sketch.lookAt(true);
      } else {
        // the XY plane of the active component (where it is now), else the top level's
        await createSketchOn(app, { kind: 'origin', name: 'XY', ...(app.doc.activeComp ? { comp: app.doc.activeComp } : {}) });
        app.sketch.begin('Insert DXF');
        ({ guides } = addCurvesToSketch(app.sketch.sk, curves));
        app.sketch.solve();
        app.sketch.lookAt(true);
      }
      toast(`Inserted ${curves.length} curves from ${f.name}${guides ? ` (${guides} on ETCH / TEXT / bend layers as construction lines: not cut)` : ''}`, 'ok', 3500);
    },
  },
  ...SKETCH_COMMANDS,
];

function visibleBodyIds(app) {
  const sel = [...new Set(app.selection.filter((s) => s.bodyId).map((s) => s.bodyId))];
  if (sel.length) return sel;
  return [...app.vp.bodies.values()].filter((b) => b.visible).map((b) => b.id);
}

/** Sketch -> DXF text (inches). Construction geometry on its own layer. */
export function sketchToDXF(sk) {
  const ents = [];
  for (const [id, e] of Object.entries(sk.ents)) {
    if (!isCurve(e)) continue;
    const layer = e.cons ? 'CONSTRUCTION' : '0';
    if (e.t === 'line') { const a = sk.ents[e.p1], b = sk.ents[e.p2]; ents.push({ type: 'LINE', layer, a: [a.x, a.y], b: [b.x, b.y] }); }
    else if (e.t === 'circle') { const c = sk.ents[e.c]; ents.push({ type: 'CIRCLE', layer, c: [c.x, c.y], r: e.r }); }
    else if (e.t === 'arc') {
      const c = sk.ents[e.c], s = sk.ents[e.s], en = sk.ents[e.e];
      const r = Math.hypot(s.x - c.x, s.y - c.y);
      ents.push({ type: 'ARC', layer, c: [c.x, c.y], r, start: Math.atan2(s.y - c.y, s.x - c.x) * 180 / Math.PI, end: Math.atan2(en.y - c.y, en.x - c.x) * 180 / Math.PI });
    } else if (e.t === 'spline') ents.push({ type: 'POLYLINE', layer, pts: curvePolyline(sk, id), closed: false });
    else ents.push(...sketchCurvesDXF(sk, id, layer)); // (0.113.0) ellipses, conics, control point splines, text
  }
  // cleaned up like every DXF this program writes: lines drawn twice, overlapping or of no length go (src/io/overkill.js)
  return writeDXF({ units: 'in', layers: [{ name: '0', color: 7 }, { name: 'CONSTRUCTION', color: 30, linetype: 'DASHED' }], entities: overkill(ents).entities });
}

/** Add DXF curves (inches) to a sketch as free geometry, sharing coincident endpoints. */
// ======================================================================== workspaces / toolbar layout
export const WORKSPACES = {
  design: {
    label: 'DESIGN', icon: 'extrude',
    sketchTab: {
      id: 'sketch', label: 'SKETCH', contextual: true, groups: [
        { label: 'CREATE', buttons: ['sk.line', 'sk.rect', 'sk.circle', 'sk.arc3', 'sk.polygon', 'sk.dim'], menu: ['sk.line', '-', 'sk.rect', 'sk.rect3', 'sk.rectCenter', '-', 'sk.circle', 'sk.circle2', 'sk.circle3', '-', 'sk.arc3', 'sk.arcCenter', 'sk.arcTangent', '-', 'sk.polygon', 'sk.polygonIn', 'sk.slot', 'sk.spline', 'sk.point', '-', 'sk.mirror', 'sk.patternCirc', 'sk.patternRect', '-', 'sk.project', 'sk.dim'] },
        { label: 'MODIFY', buttons: ['sk.fillet', 'sk.trim', 'sk.offset'], menu: ['sk.fillet', 'sk.trim', 'sk.extend', 'sk.break', 'sk.offset', 'sk.move', '-', 'parameters'] },
        { label: 'CONSTRAINTS', buttons: ['sk.c.hv', 'sk.c.coincident', 'sk.c.tangent', 'sk.c.equal', 'sk.c.parallel', 'sk.c.perpendicular'], menu: ['sk.c.coincident', 'sk.c.collinear', 'sk.c.concentric', 'sk.c.midpoint', 'sk.c.fix', 'sk.c.parallel', 'sk.c.perpendicular', 'sk.c.hv', 'sk.c.tangent', 'sk.c.equal', 'sk.c.symmetric'] },
        { label: 'INSPECT', buttons: ['measure'], menu: ['measure'] },
        { label: 'INSERT', buttons: ['insert.dxf'], menu: ['insert.dxf', 'export.sketchDxf'] },
        { label: 'LINETYPE', buttons: ['sk.construction'], menu: ['sk.construction'] },
        { label: 'FINISH', buttons: ['sketch.finish'] },
      ],
    },
    tabs: [
      {
        id: 'solid', label: 'SOLID', groups: [
          { label: 'CREATE', buttons: ['sketch.create', 'extrude', 'revolve', 'hole', 'pattern.rect'], menu: ['sketch.create', '-', 'extrude', 'revolve', 'sweep', 'loft', '-', 'hole', 'box', 'cylinder', 'coil', '-', 'pattern.rect', 'pattern.circ', 'mirror'] },
          { label: 'MODIFY', buttons: ['presspull', 'fillet', 'chamfer', 'shell', 'combine', 'move'], menu: ['presspull', 'fillet', 'chamfer', 'shell', '-', 'combine', 'move', '-', 'delete', 'material', 'appearance', 'parameters', 'computeAll'] },
          { label: 'ASSEMBLE', buttons: ['component.new', 'joint', 'anchor'], menu: ['component.new', '-', 'joint', 'joint.asbuilt', 'joint.drive', '-', 'anchor', 'anchor.release'] },
          { label: 'CONSTRUCT', buttons: ['plane.offset'], menu: ['plane.offset', 'plane.angle', 'plane.mid', 'plane.3pt', '-', 'axis.edge', 'axis.cyl', 'axis.2pt'] },
          { label: 'INSPECT', buttons: ['measure', 'section'], menu: ['measure', 'section'] },
          { label: 'INSERT', buttons: ['insert.dxf'], menu: ['insert.dxf', 'insert.step'] },
          { label: 'EXPORT', buttons: ['export.step'], menu: ['export.step', 'export.stl', 'export.sketchDxf'] },
        ],
      },
      { id: 'utilities', label: 'UTILITIES', groups: [
        { label: 'PARAMETERS', buttons: ['parameters'], menu: ['parameters'] },
        { label: 'INSPECT', buttons: ['measure', 'section'], menu: ['measure', 'section'] },
        { label: 'IMPORT', buttons: ['insert.step', 'insert.dxf'], menu: ['insert.step', 'insert.dxf'] },
        { label: 'EXPORT', buttons: ['export.step', 'export.stl'], menu: ['export.step', 'export.stl', 'export.sketchDxf'] },
        { label: 'DRAWING', buttons: ['drawing.new'], menu: ['drawing.new', 'drawing.newShop'] },
        { label: 'PREFERENCES', buttons: ['prefs'], menu: ['prefs'] },
      ] },
    ],
  },
};

/** Register extra toolset tabs (sheet metal, frames, duct) after SOLID. */
export function addDesignTab(tab, after = 'solid') {
  const tabs = WORKSPACES.design.tabs;
  const i = tabs.findIndex((t) => t.id === after);
  tabs.splice(i + 1, 0, tab);
}

export { editorFactory };

// --- 0.113.0 c113p --- patterns and mirrors of every object type, Pattern on Path, Pipe, Sphere, Torus, Rib, Web, Emboss,
// Thicken and the new construction (their dialogs: patterns113.js, shapes113.js, construct113.js)
import * as PAT113 from './patterns113.js';
import * as SHP113 from './shapes113.js';
import * as CON113 from './construct113.js';
{
  const swap = (id, Cls) => { const d = BASE_COMMANDS.find((c) => c.id === id); if (!d) return; const { run, context, enabled, ...rest } = d; Object.assign(d, feature(Cls, rest)); };
  swap('pattern.rect', PAT113.RectPattern113);
  swap('pattern.circ', PAT113.CircPattern113);
  swap('mirror', PAT113.Mirror113);
  const at = (id, defs) => { const k = BASE_COMMANDS.findIndex((c) => c.id === id); BASE_COMMANDS.splice(k + 1, 0, ...defs); };
  at('pattern.circ', [
    feature(PAT113.PathPatternCmd, { id: 'pattern.path', label: 'Pattern on Path', icon: 'pattern-path', featureType: 'pattern', baseName: 'PathPattern', edits: 'pattern', editsWhen: (f) => f.kind === 'path', tip: 'Copies of bodies, features, faces or components along a path (sketch curves or edges), turned with it or not.' }),
  ]);
  at('coil', [
    feature(SHP113.SphereCmd, { id: 'sphere', label: 'Sphere', icon: 'sphere', featureType: 'sphere', baseName: 'Sphere', edits: 'sphere', tip: 'A ball of a diameter, centered on a plane.' }),
    feature(SHP113.TorusCmd, { id: 'torus', label: 'Torus', icon: 'torus', featureType: 'torus', baseName: 'Torus', edits: 'torus', tip: 'A ring of round section on a plane: its diameter round the ring and the tube\'s across.' }),
    feature(SHP113.PipeCmd, { id: 'pipe', label: 'Pipe', icon: 'pipe', featureType: 'pipe', baseName: 'Pipe', edits: 'pipe', tip: 'A round, square or triangular section along a path, solid or hollow: rod, round bar, conduit and tube.' }),
    feature(SHP113.RibCmd, { id: 'rib', label: 'Rib', icon: 'rib', featureType: 'rib', baseName: 'Rib', edits: 'rib', tip: 'An open sketch curve grown into a wall of a thickness, out to the faces it meets.' }),
    feature(SHP113.WebCmd, { id: 'web', label: 'Web', icon: 'web', featureType: 'web', baseName: 'Web', edits: 'web', tip: 'Open sketch curves (crossing or not) grown into thin walls down to the faces under them.' }),
    feature(SHP113.EmbossCmd, { id: 'emboss', label: 'Emboss', icon: 'emboss', featureType: 'emboss', baseName: 'Emboss', edits: 'emboss', tip: 'Closed sketch profiles raised from or sunk into a flat or round face, projected or wrapped round it.' }),
    feature(SHP113.ThickenCmd, { id: 'thicken', label: 'Thicken', icon: 'thicken', featureType: 'thicken', baseName: 'Thicken', edits: 'thicken', tip: 'Faces of a body grown into a solid of a thickness: a new body or joined to the body.' }),
  ]);
  at('axis.2pt', [
    feature(CON113.TangentPlaneCmd, { id: 'plane.tangent', label: 'Tangent Plane', icon: 'plane-tangent', featureType: 'cplane', baseName: 'Plane', edits: 'cplane', editsWhen: (f) => f.mode === 'tangent' }),
    feature(CON113.PathPlaneCmd, { id: 'plane.path', label: 'Plane Along Path', icon: 'plane-path', featureType: 'cplane', baseName: 'Plane', edits: 'cplane', editsWhen: (f) => f.mode === 'path' }),
    feature(CON113.TwoEdgePlaneCmd, { id: 'plane.2edges', label: 'Plane Through Two Edges', icon: 'plane-2edges', featureType: 'cplane', baseName: 'Plane', edits: 'cplane', editsWhen: (f) => f.mode === '2edges' }),
    feature(CON113.AxisPerpPointCmd, { id: 'axis.perpPoint', label: 'Axis Perpendicular at Point', icon: 'axis-perp', featureType: 'caxis', baseName: 'Axis', edits: 'caxis', editsWhen: (f) => f.mode === 'perpPoint' }),
    feature(CON113.PointVertexCmd, { id: 'point.vertex', label: 'Point at Vertex', icon: 'point-vertex', featureType: 'cpoint', baseName: 'Point', edits: 'cpoint', editsWhen: (f) => f.mode === 'vertex' }),
    feature(CON113.PointTwoEdgesCmd, { id: 'point.2edges', label: 'Point Through Two Edges', icon: 'point-2edges', featureType: 'cpoint', baseName: 'Point', edits: 'cpoint', editsWhen: (f) => f.mode === '2edges' }),
    feature(CON113.PointCenterCmd, { id: 'point.center', label: 'Point at Center of Circle/Sphere/Torus', icon: 'point-center', featureType: 'cpoint', baseName: 'Point', edits: 'cpoint', editsWhen: (f) => f.mode === 'center' }),
    feature(CON113.PointEdgePlaneCmd, { id: 'point.edgePlane', label: 'Point at Edge and Plane', icon: 'point-edge-plane', featureType: 'cpoint', baseName: 'Point', edits: 'cpoint', editsWhen: (f) => f.mode === 'edgePlane' }),
  ]);
  const solidTab = WORKSPACES.design.tabs.find((t) => t.id === 'solid');
  const group = (label) => solidTab.groups.find((g) => g.label === label);
  group('CREATE').menu = ['sketch.create', '-', 'extrude', 'revolve', 'sweep', 'loft', 'rib', 'web', 'emboss', '-', 'hole', 'box', 'cylinder', 'sphere', 'torus', 'coil', 'pipe', '-', 'pattern.rect', 'pattern.circ', 'pattern.path', 'mirror', 'thicken'];
  group('CONSTRUCT').menu = ['plane.offset', 'plane.angle', 'plane.tangent', 'plane.mid', 'plane.2edges', 'plane.3pt', 'plane.path', '-', 'axis.edge', 'axis.cyl', 'axis.2pt', 'axis.perpPoint', '-', 'point.vertex', 'point.2edges', 'point.center', 'point.edgePlane'];
}
// --- end 0.113.0 c113p ---
// --- 0.113.0 c113f ---
// The solid feature tools of 0.113.0 (src/commands/f113.js): the Fillet, Chamfer and Hole dialogs take their new
// types, and Thread (CREATE), Draft, Scale, Offset Face, Replace Face, Split Face and Split Body (MODIFY) are added
// where a person who used the other program looks for them.
import * as F113 from './f113.js';
{
  const swap = (id, entry) => { const k = BASE_COMMANDS.findIndex((c) => c.id === id); BASE_COMMANDS.splice(k, 1, entry); };
  swap('fillet', feature(F113.FilletPlusCmd, { id: 'fillet', label: 'Fillet', icon: 'fillet', key: 'f', edits: 'fillet', tip: 'Round edges with one radius, a chord length, a radius that changes along the edge or a different distance on each side; or by rule: every edge of faces or bodies, or the edges between two sets of faces.' }));
  swap('chamfer', feature(F113.ChamferPlusCmd, { id: 'chamfer', label: 'Chamfer', icon: 'chamfer', edits: 'chamfer', tip: 'Bevel edges: one distance, two distances, or a distance and an angle (a 37.5° weld prep).' }));
  swap('hole', feature(F113.HolePlusCmd, { id: 'hole', label: 'Hole', icon: 'hole', key: 'h', edits: 'hole', tip: 'Simple, counterbore or countersink holes, plain, tapped or taper tapped (pipe), at sketch points or on a face at two distances from its edges.' }));
  BASE_COMMANDS.push(
    feature(F113.ThreadCmd, { id: 'thread', label: 'Thread', icon: 'thread', featureType: 'thread', baseName: 'Thread', edits: 'thread', words: ['tap', 'UNC', 'UNF', 'metric', 'NPT', 'pipe thread', 'cosmetic thread'], tip: 'Put a thread on a rod or in a hole: cosmetic (drawn on the face, its note in drawings) or modeled (cut in), unified inch, metric or pipe.' }),
    feature(F113.DraftCmd, { id: 'draft', label: 'Draft', icon: 'draft', featureType: 'draft', baseName: 'Draft', edits: 'draft', words: ['taper faces', 'draft angle'], tip: 'Tilt faces by an angle from a fixed plane, on one side or both, so a part pulls out of a mold or a die.' }),
    feature(F113.ScaleCmd, { id: 'scale', label: 'Scale', icon: 'scale', featureType: 'scale', baseName: 'Scale', edits: 'scale', words: ['resize', 'bigger', 'smaller'], tip: 'Make bodies, components or sketches bigger or smaller about a point: the same in X, Y and Z, or each its own.' }),
    feature(F113.OffsetFaceCmd, { id: 'offsetface', label: 'Offset Face', icon: 'offset-face', featureType: 'offsetface', baseName: 'OffsetFace', edits: 'offsetface', tip: 'Move faces, flat or round, out from the body or into it by a distance: the body grows or shrinks to them.' }),
    feature(F113.ReplaceFaceCmd, { id: 'replaceface', label: 'Replace Face', icon: 'replace-face', featureType: 'replaceface', baseName: 'ReplaceFace', edits: 'replaceface', tip: 'Carry faces to a plane or a flat face: the body grows out to it or is cut back to it.' }),
    feature(F113.SplitFaceCmd, { id: 'splitface', label: 'Split Face', icon: 'split-face', featureType: 'splitface', baseName: 'SplitFace', edits: 'splitface', tip: 'Split faces in pieces with a plane, a face or sketch curves: the body stays one body.' }),
    feature(F113.SplitBodyCmd, { id: 'splitbody', label: 'Split Body', icon: 'split-body', featureType: 'splitbody', baseName: 'SplitBody', edits: 'splitbody', tip: 'Cut bodies in pieces with a plane, a face or sketch curves: every piece is kept as a body.' }),
  );
  const solid = WORKSPACES.design.tabs.find((t) => t.id === 'solid');
  const create = solid.groups.find((g) => g.label === 'CREATE'), modify = solid.groups.find((g) => g.label === 'MODIFY');
  const after = (list, id, ...ids) => { const k = list.indexOf(id); list.splice(k < 0 ? list.length : k + 1, 0, ...ids); };
  after(create.menu, 'hole', 'thread');
  after(modify.menu, 'shell', 'draft', 'scale');
  after(modify.menu, 'combine', 'offsetface', 'replaceface', 'splitface', 'splitbody');
}
// --- 0.113.0 c114j ---
// Assembly upgrades (src/commands/asm114.js, src/ui/interference.js, src/app/xref.js): ASSEMBLE gets Joint Origin,
// Constrain Components (Tangent, Center), Rigid Group, Motion Link and the contact sets; INSERT a linked design, Get
// Latest and Break Link; UTILITIES Derive; INSPECT Interference.
import * as ASM114 from './asm114.js';
import { InterferenceCmd } from '../ui/interference.js';
{
  const linkedSteps = (app) => app.doc.features.filter((f) => (f.type === 'xref' || f.type === 'derive') && f.linked !== false);
  const pickedLink = (app) => {
    const tl = [...(app.timeline?.selected || [])].map((id) => app.doc.feature(id)).find((f) => f && (f.type === 'xref' || f.type === 'derive') && f.linked !== false);
    if (tl) return tl;
    const c = app.selection.find((s) => s.kind === 'comp')?.comp || (app.selection.find((s) => s.bodyId) ? app.topCompOf(app.selection.find((s) => s.bodyId).bodyId) : null);
    const m = /^(.+)#0$/.exec(String(c || ''));
    const f = m && app.doc.feature(m[1]);
    return f && f.type === 'xref' && f.linked !== false ? f : (linkedSteps(app).length === 1 ? linkedSteps(app)[0] : null);
  };
  const at = (id, defs) => { const k = BASE_COMMANDS.findIndex((c) => c.id === id); BASE_COMMANDS.splice(k + 1, 0, ...defs); };
  at('joint.asbuilt', [
    feature(ASM114.JointOriginCmd, { id: 'joint.origin', label: 'Joint Origin', icon: 'joint-origin', featureType: 'jorigin', baseName: 'JointOrigin', edits: 'jorigin', words: ['joint origin', 'snap point', 'coordinate system'], tip: 'Put a joint origin on a part: a point with its X, Y and Z that moves with its component. Joint and As-Built Joint snap to it.' }),
    feature(ASM114.ConstrainCmd, { id: 'constrain', label: 'Constrain Components', icon: 'constrain', featureType: 'aconstraint', baseName: 'Tangent', edits: 'aconstraint', words: ['tangent', 'center', 'mate', 'constraint', 'offset limits'], tip: 'Put a component against another: Tangent (a cylinder or sphere touching a face, a cylinder or a sphere) or Center (between two faces), with an offset that may have limits.' }),
    feature(ASM114.RigidGroupCmd, { id: 'rigidgroup', label: 'Rigid Group', icon: 'rigid-group', featureType: 'rigidgroup', baseName: 'RigidGroup', edits: 'rigidgroup', words: ['lock together', 'weld components', 'move as one'], tip: 'Lock components together: from here on they move as one (a joint, a drag or Move/Copy of one moves them all).' }),
    { id: 'rigidgroup.dissolve', label: 'Dissolve Rigid Group', icon: 'rigid-group-dissolve', context: 'model', enabled: (app) => model(app) && app.doc.features.some((f) => f.type === 'rigidgroup'), reason: 'The design has no rigid group', noRepeat: true, tip: 'Free the components of the rigid group picked in the timeline: they move on their own again.', run: (app) => ASM114.dissolveRigidGroup(app) },
    feature(ASM114.MotionLinkCmd, { id: 'motionlink', label: 'Motion Link', icon: 'motion-link', featureType: 'motionlink', baseName: 'MotionLink', edits: 'motionlink', words: ['gear', 'rack and pinion', 'screw lead', 'couple joints', 'ratio'], tip: 'Couple two joints\' motions: joint 2 moves so far each time joint 1 moves so far (gears, rack and pinion, a screw\'s lead), with an offset or reversed. Driving either drives the other.' }),
  ]);
  at('joint.drive', [
    { id: 'contact.enable', label: 'Enable Contact Sets', icon: 'contact-on', context: 'model', enabled: (app) => model(app) && !app.doc.data.contactOn, reason: 'Contact sets are on already', noRepeat: true, words: ['contact', 'collision', 'stop at touch'], tip: 'Turn the contact sets on: parts in a contact set stop where they touch while a joint moves them, instead of passing through.', run: (app) => ASM114.setContact(app, true) },
    { id: 'contact.disable', label: 'Disable Contact Sets', icon: 'contact-off', context: 'model', enabled: (app) => model(app) && !!app.doc.data.contactOn, reason: 'Contact sets are off already', noRepeat: true, words: ['contact', 'collision'], tip: 'Turn the contact sets off: parts move through each other again.', run: (app) => ASM114.setContact(app, false) },
    feature(ASM114.ContactSetCmd, { id: 'contact.new', label: 'New Contact Set', icon: 'contact-set', featureType: 'contactset', baseName: 'ContactSet', edits: 'contactset', words: ['contact', 'collision', 'stop at touch'], tip: 'Pick components or bodies that may touch: with contact sets on, they stop where they touch while a joint moves them.' }),
  ]);
  at('insert.step', [
    { id: 'insert.design', label: 'Insert Linked Design', icon: 'insert-design', context: 'model', enabled: model, noRepeat: true, edits: 'xref', words: ['insert design', 'external reference', 'xref', 'linked component', 'insert into current design'], tip: 'Bring another design (.ac3d) in as a linked component: it updates when that design changes. Break Link makes it this design\'s own.', run: (app, args) => new ASM114.LinkedDesignCmd(app, { id: 'insert.design', label: 'Insert Linked Design', icon: 'insert-design' }, args?.edit || null).start() },
    { id: 'xref.update', label: 'Get Latest', icon: 'get-latest', context: 'model', enabled: (app) => model(app) && linkedSteps(app).length > 0, reason: 'Nothing in this design is linked to another design', noRepeat: true, words: ['update linked design', 'refresh external reference'], tip: 'Read the linked designs again: what changed in them comes into this design (one undo step).', run: (app) => ASM114.getLatest(app, { force: true }) },
    { id: 'xref.break', label: 'Break Link', icon: 'break-link', context: 'model', enabled: (app) => model(app) && linkedSteps(app).length > 0, reason: 'Nothing in this design is linked to another design', noRepeat: true, words: ['make local', 'unlink'], tip: 'Make the linked design picked (its component, or its step in the timeline) this design\'s own: it no longer updates.', run: (app) => { const f = pickedLink(app); if (!f) { toast('Pick the linked design\'s component (or its step in the timeline) first', 'info', 4000); return; } ASM114.breakLink(app, f.id); } },
    { id: 'derive', label: 'Derive', icon: 'derive', context: 'model', enabled: model, noRepeat: true, edits: 'derive', words: ['derive', 'bring bodies from another design', 'copy sketch from design', 'shared parameters'], tip: 'Bring bodies, sketches and parameters of another design into this one, linked: they update when that design changes.', run: (app, args) => new ASM114.DeriveCmd(app, { id: 'derive', label: 'Derive', icon: 'derive' }, args?.edit || null).start(args || {}) },
  ]);
  at('section.off', [
    { id: 'interference', label: 'Interference', icon: 'interference', context: 'model', enabled: model, noRepeat: true, words: ['clash', 'overlap', 'collision', 'interference check'], tip: 'Pick components or bodies: each pair that overlaps is listed with its volume and shown in red; parts that only touch face to face too, when asked.', run: (app) => new InterferenceCmd(app).start() },
  ]);
  const solid = WORKSPACES.design.tabs.find((t) => t.id === 'solid');
  const util = WORKSPACES.design.tabs.find((t) => t.id === 'utilities');
  const grp = (tab, label) => tab.groups.find((g) => g.label === label);
  grp(solid, 'ASSEMBLE').menu = ['component.new', '-', 'joint', 'joint.asbuilt', 'joint.origin', 'constrain', 'rigidgroup', 'motionlink', 'joint.drive', '-', 'contact.enable', 'contact.disable', 'contact.new', '-', 'anchor', 'anchor.release'];
  grp(solid, 'INSPECT').menu.push('interference');
  grp(util, 'INSPECT').menu.push('interference');
  grp(solid, 'INSERT').menu.push('insert.design', 'xref.update', 'xref.break');
  grp(util, 'IMPORT').menu.push('insert.design', 'derive', 'xref.update', 'xref.break');
}
// --- end 0.113.0 c114j ---
// --- 0.113.0 c113s ---
// The SKETCH tab's new commands (src/commands/sketch113.js): CREATE gets Midpoint Line, Ellipse, Elliptical Arc, Conic
// Curve, Control Point Spline and Text; MODIFY Explode Text; CONSTRAINTS AutoConstrain and the Under-Constrained List.
import { SKETCH113_COMMANDS } from './sketch113.js';
import { curvePolylines } from '../sketch/model.js';
BASE_COMMANDS.push(...SKETCH113_COMMANDS);
{
  const groups = WORKSPACES.design.sketchTab.groups;
  const menu = (label) => groups.find((g) => g.label === label).menu;
  const after = (list, id, ...add) => { const i = list.indexOf(id); list.splice(i < 0 ? list.length : i + 1, 0, ...add); };
  const create = menu('CREATE');
  after(create, 'sk.line', 'sk.lineMid');
  after(create, 'sk.arcTangent', '-', 'sk.ellipse', 'sk.ellipseArc', 'sk.conic');
  after(create, 'sk.spline', 'sk.cspline');
  after(create, 'sk.point', 'sk.text');
  after(menu('MODIFY'), 'sk.move', 'sk.explodeText');
  menu('CONSTRAINTS').push('-', 'sk.autoConstrain', 'sk.underList');
}
/** A sketch DXF's polylines for the curves DXF has no exact entity for here (a text: one a contour). */
function sketchCurvesDXF(sk, id, layer) {
  const e = sk.ents[id];
  return curvePolylines(sk, id, 128).map((pts) => {
    const closed = (e.t === 'ellipse' || e.t === 'text' || (e.t === 'cspline' && e.closed)) && pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-9;
    return { type: 'POLYLINE', layer, pts: closed ? pts.slice(0, -1) : pts, closed };
  });
}
// --- 0.113.0 c114c ---
// Configurations (src/app/configs.js, src/ui/configTable.js): Configure (UTILITIES > CONFIGURE; the browser's
// Configuration row switches), Insert Design… (SOLID > INSERT and UTILITIES > CONFIGURE: a design file put in as a
// component at a configuration picked per instance) and Export Configurations… (every configuration to STEP / STL /
// flat pattern DXF in one go; greyed with its reason while the design has none)
{
  const NO_CFG = 'This design has no configurations: Configure adds them';
  BASE_COMMANDS.push(
    { id: 'config.configure', label: 'Configure', icon: 'configure', context: 'model', enabled: model, noRepeat: true,
      words: ['configurations', 'configuration table', 'variants', 'sizes', 'family', 'part number', 'text parameter', 'rules'],
      tip: 'One design, many sizes: a table of configurations (24x12, 30x14 16ga) whose columns are what changes - parameters, steps on or off, visibility, appearance, physical material, the sheet metal rule, joint values, inserted designs\' configurations - with a part number and description each. Switch the active one in the browser.',
      run: (app) => app.configure() },
    { id: 'config.insert', label: 'Insert Design…', icon: 'insert-config', context: 'model', enabled: model, noRepeat: true,
      words: ['insert into current design', 'insert configured design', 'derive', 'assembly', 'subassembly'],
      tip: 'Put another design in this one as a component of its own, at the configuration you pick (its Default first). Right-click the component to change its configuration; the bill of materials lists each configuration as its own part number.',
      run: (app) => app.insertDesign() },
    { id: 'config.export', label: 'Export Configurations…', icon: 'export-configs', context: 'model', noRepeat: true,
      enabled: (app) => app.workspace === 'design' && !!app.cfgTable?.(), reason: NO_CFG,
      words: ['export all sizes', 'batch export', 'STEP per configuration', 'DXF per configuration'],
      tip: 'Write each configuration (or the ones you tick) to STEP, STL or a flat pattern DXF in one go, named after the design and the configuration.',
      run: async (app) => { const { openExportConfigs } = await import('../ui/configTable.js'); openExportConfigs(app); } },
  );
  const tabs = WORKSPACES.design.tabs;
  const util = tabs.find((t) => t.id === 'utilities');
  const k = util.groups.findIndex((g) => g.label === 'PARAMETERS');
  util.groups.splice(k + 1, 0, { label: 'CONFIGURE', buttons: ['config.configure', 'config.insert'], menu: ['config.configure', 'config.insert', 'config.export'] });
  for (const g of util.groups) if (g.label === 'EXPORT') g.menu.push('config.export');
  const solid = tabs.find((t) => t.id === 'solid');
  for (const g of solid.groups) {
    if (g.label === 'INSERT') g.menu.push('config.insert');
    if (g.label === 'EXPORT') g.menu.push('config.export');
  }
}
// --- end 0.113.0 c114c ---
