// (0.113.0 c118f) The SURFACE toolset: its commands, the SURFACE tab in DESIGN (after SOLID), the analyses in INSPECT
// (SURFACE's and SOLID's), surface bodies drawn with their two sides in two colours, their browser icon and
// Properties (area, no weight), the browser's Analysis folder, the body menu's Flat Development DXF, the timeline's icons
// and words. Kernel: kernel/features/surface.js, kernel/surfaceTools.js; payloads: surface/resolve.js.
import * as THREE from 'three';
import { addDesignTab, WORKSPACES } from '../commands/index.js';
import { SURFACE_COMMAND_CLASSES as SC } from './commands.js';
import { analysisCommands, AnalysisDisplay, analysisFolder, ANALYSIS_COMMANDS } from './analysis.js';
import { Viewport, COLORS } from '../view/viewport.js';
import { addStepWords } from '../ui/timeline.js';
import { writeDXF } from '../io/dxf.js';
import { host } from '../io/host.js';
import { toast, ask } from '../ui/dom.js';
import './icons.js';
import './automation.js';

const designOnly = (app) => app.workspace === 'design';
function feature(Cls, def) {
  return {
    context: 'model', enabled: designOnly, ...def,
    run: async (app, args) => {
      if (app.mode === 'sketch' && !args?.edit) await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      const cmd = new Cls(app, { id: def.id, label: def.label, icon: def.icon, featureType: def.featureType, baseName: def.baseName }, args?.edit || null);
      cmd.args = args || null;
      await cmd.start();
    },
  };
}

export const SURFACE_COMMANDS = [
  feature(SC.SurfExtrudeCmd, { id: 'surf.extrude', label: 'Extrude', icon: 'surf-extrude', featureType: 'surfExtrude', baseName: 'Extrude', edits: 'surfExtrude', words: ['surface extrude', 'extrude surface', 'wall'], tip: 'Sketch curves (open or closed), edges or profiles pulled straight into a surface: walls with no ends.' }),
  feature(SC.SurfRevolveCmd, { id: 'surf.revolve', label: 'Revolve', icon: 'surf-revolve', featureType: 'surfRevolve', baseName: 'Revolve', edits: 'surfRevolve', words: ['surface revolve', 'spin'], tip: 'Sketch curves, edges or profiles turned about an axis into a surface.' }),
  feature(SC.SurfSweepCmd, { id: 'surf.sweep', label: 'Sweep', icon: 'surf-sweep', featureType: 'surfSweep', baseName: 'Sweep', edits: 'surfSweep', words: ['surface sweep'], tip: 'A profile (curves, edges or a profile) carried along a path into a surface.' }),
  feature(SC.SurfLoftCmd, { id: 'surf.loft', label: 'Loft', icon: 'surf-loft', featureType: 'surfLoft', baseName: 'Loft', edits: 'surfLoft', words: ['surface loft', 'blend', 'transition', 'rails'], tip: 'A surface through two or more sections, along up to two rails.' }),
  feature(SC.PatchCmd, { id: 'surf.patch', label: 'Patch', icon: 'surf-patch', featureType: 'patch', baseName: 'Patch', edits: 'patch', words: ['fill', 'cap', 'close hole', 'n-sided'], tip: 'A surface filling a closed loop of edges or sketch curves: Connected, Tangent or Curvature to the faces round it.' }),
  feature(SC.RuledCmd, { id: 'surf.ruled', label: 'Ruled', icon: 'surf-ruled', featureType: 'ruled', baseName: 'Ruled', edits: 'ruled', words: ['ruled surface', 'flange surface', 'strip'], tip: 'A strip off edges: Tangent to their face, Normal to it or along a Direction, at a distance and an angle.' }),
  feature(SC.OffsetSurfCmd, { id: 'surf.offset', label: 'Offset', icon: 'surf-offset', featureType: 'offsetSurf', baseName: 'Offset', edits: 'offsetSurf', words: ['offset surface', 'copy face'], tip: 'A copy of faces (of a surface or a solid) moved out along their normals as a new surface.' }),
  feature(SC.BoundaryFillCmd, { id: 'surf.boundaryFill', label: 'Boundary Fill', icon: 'surf-boundary-fill', featureType: 'boundaryFill', baseName: 'BoundaryFill', edits: 'boundaryFill', words: ['fill cells', 'solid from surfaces', 'enclosed volume'], tip: 'The closed cells surfaces, bodies and planes make between them, the picked ones made a solid.' }),
  feature(SC.TrimCmd, { id: 'surf.trim', label: 'Trim', icon: 'surf-trim', featureType: 'trim', baseName: 'Trim', edits: 'trim', words: ['trim surface', 'cut surface'], tip: 'Cut surfaces with a tool (a surface, a body, a face, a plane or sketch curves) and take off the pieces you click.' }),
  feature(SC.UntrimCmd, { id: 'surf.untrim', label: 'Untrim', icon: 'surf-untrim', featureType: 'untrim', baseName: 'Untrim', edits: 'untrim', words: ['remove trim', 'fill holes'], tip: 'A trimmed face back to its own surface: all its edges, its outer edge, or its holes.' }),
  feature(SC.ExtendCmd, { id: 'surf.extend', label: 'Extend', icon: 'surf-extend', featureType: 'extend', baseName: 'Extend', edits: 'extend', words: ['extend surface', 'lengthen'], tip: 'Open edges of a surface carried on: Natural (its own surface), Tangent or Perpendicular.' }),
  feature(SC.StitchCmd, { id: 'surf.stitch', label: 'Stitch', icon: 'surf-stitch', featureType: 'stitch', baseName: 'Stitch', edits: 'stitch', words: ['sew', 'knit', 'join surfaces', 'make solid'], tip: 'Surfaces sewn together where their edges meet within a tolerance; closed all round they become a solid.' }),
  feature(SC.UnstitchCmd, { id: 'surf.unstitch', label: 'Unstitch', icon: 'surf-unstitch', featureType: 'unstitch', baseName: 'Unstitch', edits: 'unstitch', words: ['separate faces', 'solid to surface'], tip: 'A body\'s faces (or the faces picked) taken apart as surface bodies.' }),
  feature(SC.ReverseNormalCmd, { id: 'surf.reverseNormal', label: 'Reverse Normal', icon: 'surf-reverse', featureType: 'reverseNormal', baseName: 'ReverseNormal', edits: 'reverseNormal', words: ['flip normal', 'flip surface'], tip: 'A surface turned over: its front and back change places.' }),
  feature(SC.DeleteFaceCmd, { id: 'surf.deleteFace', label: 'Delete Face', icon: 'surf-delete-face', featureType: 'deleteFace', baseName: 'DeleteFace', edits: 'deleteFace', words: ['remove face', 'heal'], tip: 'Faces taken off a body: healed closed again, or left open as a surface.' }),
  feature(SC.DevelopCmd, { id: 'surf.flat', label: 'Flat Development', icon: 'surf-flat', featureType: 'developSurface', baseName: 'FlatDevelopment', edits: 'developSurface', words: ['unroll', 'develop', 'flat pattern', 'stretchout', 'layout', 'transition pattern'], tip: 'A surface of flat, cylindrical and conical faces rolled out flat, exactly, as a new flat surface beside the model (Export DXF from its menu).' }),
  ...analysisCommands(),
];

export const SURFACE_TAB = {
  id: 'surface', label: 'SURFACE', groups: [
    { label: 'CREATE', buttons: ['sketch.create', 'surf.extrude', 'surf.patch', 'surf.loft', 'surf.offset', 'surf.boundaryFill'], menu: ['sketch.create', '-', 'surf.extrude', 'surf.revolve', 'surf.sweep', 'surf.loft', 'surf.patch', 'surf.ruled', 'surf.offset', '-', 'surf.boundaryFill', 'surf.flat'] },
    { label: 'MODIFY', buttons: ['surf.trim', 'surf.extend', 'surf.stitch', 'thicken', 'surf.deleteFace'], menu: ['surf.trim', 'surf.untrim', 'surf.extend', '-', 'surf.stitch', 'surf.unstitch', 'surf.reverseNormal', '-', 'thicken', 'surf.deleteFace', 'sm.convert', '-', 'presspull', 'fillet', 'splitbody', 'splitface', 'move', '-', 'delete', 'appearance', 'parameters', 'computeAll'] },
    { label: 'CONSTRUCT', buttons: ['plane.offset'], menu: ['plane.offset', 'plane.angle', 'plane.tangent', 'plane.mid', 'plane.3pt', '-', 'axis.edge', 'axis.cyl', 'axis.2pt'] },
    { label: 'INSPECT', buttons: ['measure', 'an.zebra'], menu: ['measure', 'section', '-', ...ANALYSIS_COMMANDS] },
    { label: 'INSERT', buttons: ['insert.dxf'], menu: ['insert.dxf', 'insert.step'] },
    { label: 'EXPORT', buttons: ['export.step'], menu: ['export.step', 'export.stl'] },
  ],
};

// the timeline: each step's icon and its words
const TL = {
  surfExtrude: ['tl-surf-extrude', 'Surface extrude'], surfRevolve: ['tl-surf-revolve', 'Surface revolve'], surfSweep: ['tl-surf-sweep', 'Surface sweep'], surfLoft: ['tl-surf-loft', 'Surface loft'],
  patch: ['tl-surf-patch', 'Patch'], ruled: ['tl-surf-ruled', 'Ruled surface'], offsetSurf: ['tl-surf-offset', 'Offset surface'], boundaryFill: ['tl-surf-boundary-fill', 'Boundary fill'],
  trim: ['tl-surf-trim', 'Trim'], untrim: ['tl-surf-untrim', 'Untrim'], extend: ['tl-surf-extend', 'Extend'], stitch: ['tl-surf-stitch', 'Stitch'],
  unstitch: ['tl-surf-unstitch', 'Unstitch'], reverseNormal: ['tl-surf-reverse', 'Reverse normal'], deleteFace: ['tl-surf-delete-face', 'Delete face'], developSurface: ['tl-surf-flat', 'Flat development'],
};
export const SURFACE_STEP_WORDS = Object.fromEntries(Object.entries(TL).map(([k, v]) => [k, v[1]]));

// ------------------------------------------------------------------ the two sides of a surface
const BACK = new THREE.Color(COLORS.surfaceBack);   // a surface's back (viewport COLORS)
const sided = new WeakMap();
/** A body material drawn with its back faces in the back colour (one shared copy per material). */
function sidedMaterial(m) {
  if (!m || m.userData?.surfaceSided) return m;
  let s = sided.get(m);
  if (!s) {
    s = m.clone();
    s.side = THREE.DoubleSide;
    s.userData = { ...(m.userData || {}), surfaceSided: true };
    s.onBeforeCompile = (sh) => {
      sh.uniforms.surfBack = { value: BACK };
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = surfBack;')
        .replace('void main() {', 'uniform vec3 surfBack;\nvoid main() {');
    };
    s.customProgramCacheKey = () => `surfaceSided:${m.type}`;
    sided.set(m, s);
  }
  return s;
}
function installSidedLook() {
  const P = Viewport.prototype;
  if (P._surfaceSided) return;
  P._surfaceSided = true;
  const style0 = P.styleBody;
  P.styleBody = function (b) {
    style0.call(this, b);
    if (b.kind !== 'surface') return;
    const m = b.mesh.material;
    b.mesh.material = Array.isArray(m) ? m.map(sidedMaterial) : sidedMaterial(m);
  };
}

// ------------------------------------------------------------------ Flat Development DXF
/** A Flat Development's DXF text: its cut outline (layer CUT) and the lines where faces met (layer BEND, dashed), as
 * LINE, ARC and CIRCLE entities (0.116.0 m116: true arcs; were point-chain polylines), and their counts. */
export async function flatSurfaceDXF(app, bodyId) {
  const r = await app.kernel.call('surfaceAnalysis', { index: app.doc.marker - 1, what: 'flat', bodyId });
  const ents = r.entities || [
    ...r.outline.map((pts) => ({ type: 'POLYLINE', layer: 'CUT', pts, closed: false })),
    ...r.bends.map((pts) => ({ type: 'POLYLINE', layer: 'BEND', pts, closed: false })),
  ];
  const counts = {};
  for (const e of ents) counts[e.type] = (counts[e.type] || 0) + 1;
  const text = writeDXF({ units: 'in', layers: [{ name: 'CUT', color: 7 }, { name: 'BEND', color: 1, linetype: 'DASHED' }], entities: ents });
  return { text, counts, cut: ents.filter((e) => e.layer === 'CUT').length, bend: ents.filter((e) => e.layer === 'BEND').length };
}
async function exportFlatSurfaceDXF(app, bodyId) {
  let text;
  try { ({ text } = await flatSurfaceDXF(app, bodyId)); }
  catch (e) { toast(`Export failed: ${e.message}`, 'error'); return; }
  const name = app.doc.bodyState(bodyId)?.name || 'Flat Development';
  try {
    const path = await host.exportFile({ defaultName: `${name}.dxf`, data: text, filters: [{ name: 'DXF (*.dxf)', extensions: ['dxf'] }] });
    if (path) toast(`DXF saved: ${path}`, 'ok', 2500);
  } catch (e) { toast(`Export failed: ${e.message}`, 'error'); }
}

// ------------------------------------------------------------------ register
export function registerSurfaceTools(app) {
  app.register(SURFACE_COMMANDS);
  addDesignTab(SURFACE_TAB, 'solid');
  // the analyses also in SOLID's INSPECT, and Thicken where SURFACE's MODIFY has it
  const solid = WORKSPACES.design.tabs.find((t) => t.id === 'solid');
  const inspect = solid?.groups.find((g) => g.label === 'INSPECT');
  if (inspect && !inspect.menu.includes('an.zebra')) inspect.menu.push('-', ...ANALYSIS_COMMANDS);
  installSidedLook();
  app.bodyIconFor = ((prev) => (b) => (b.kind === 'surface' ? (b.meta?.flat ? 'surf-flat' : 'body-surface') : prev ? prev(b) : null))(app.bodyIconFor);
  app.timelineIconFor = ((prev) => (f) => (TL[f.type] ? TL[f.type][0] : prev ? prev(f) : null))(app.timelineIconFor);
  addStepWords(SURFACE_STEP_WORDS);
  // a surface's Properties: its area and size (a surface has no volume or weight)
  const props0 = app.bodyProperties;
  app.bodyProperties = async function (bodyId) {
    const info = (app.bodyList || []).find((b) => b.id === bodyId);
    if (info?.kind !== 'surface') return props0.call(app, bodyId);
    const r = await app.kernel.call('massProps', { index: app.doc.marker - 1, bodyId });
    const L = (v) => app.fmtLen(v);
    const b = r.bbox;
    await ask(`${app.doc.bodyState(bodyId).name} — Properties`,
      `Surface body (no volume or weight)\nArea: ${r.area.toFixed(3)} in²\n` +
      `Bounding box: ${L(b.max[0] - b.min[0])} × ${L(b.max[1] - b.min[1])} × ${L(b.max[2] - b.min[2])}` +
      (r.center ? `\nCenter of area: ${r.center.map((v) => L(v)).join(', ')}` : ''), [{ key: 'ok', label: 'Close', primary: true }], { key: 'modal:PROPERTIES' });
  };
  app.bodyMenuExtras.push((bodyId, info) => (info?.kind === 'surface' && info.meta?.flat ? [
    { sep: true },
    { label: 'Export DXF…', icon: 'export-dxf', action: () => exportFlatSurfaceDXF(app, bodyId) },
  ] : info?.kind === 'surface' ? [
    { sep: true },
    { label: 'Flat Development…', icon: 'surf-flat', action: () => app.runWith('surf.flat', [{ kind: 'body', bodyId }]) },
  ] : []));
  app.analysisFolder = (panel) => analysisFolder(panel);
  app.surfAnalysis = new AnalysisDisplay(app);
  app.exportFlatSurfaceDXF = (id) => exportFlatSurfaceDXF(app, id);
  app.flatSurfaceDXF = (id) => flatSurfaceDXF(app, id);
}
