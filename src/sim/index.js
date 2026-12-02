// SIMULATION workspace toolset (0.96.0; for frames): registers the workspace - SETUP (STUDY,
// SUPPORTS, LOADS, ENDS, SOLVE) and RESULTS (RESULTS, DISPLAY, REPORT, FINISH) - its commands, the marking menu ring,
// the toolbox pins and the workspace view (workspace.js) that draws the study on the frame and its results.
import { WORKSPACES } from '../commands/index.js';
import { SimWorkspace, SIM, SETUP_TAB, RESULTS_TAB } from './workspace.js';
import { SupportCmd, ForceCmd, SpreadLoadCmd, PinnedEndsCmd, StudyMaterialsCmd } from './simcmds.js';
import { activeStudy, newStudy } from './doc.js';
import { toast } from '../ui/dom.js';
// --- c117s --- the new study types' commands
import { NewStudyCmd, SolidSupportCmd, SolidForceCmd, PressureCmd, SolidMomentCmd, ThermalCmd, SolidMaterialsCmd, MeshCmd, ContactsCmd, PreserveCmd, ObstacleCmd, SymmetryCmd, StudySettingsCmd } from './solidcmds.js';
import { isSolid, typeOf, TAKES, THERMAL_KINDS } from './solidStudy.js';
import { openCompare } from './compare.js';
import { stlBinary } from './topo/shape.js';
import { host } from '../io/host.js';
import { menuItems } from '../ui/shell.js';
// --- end c117s ---
import { promoteMesh } from './promote.js'; // 0.116.0 m116

const inSim = (app) => app.workspace === SIM;
const solved = (app) => inSim(app) && !!app.simWs?.run?.ok;
const scmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: SIM, enabled: inSim, noRepeat: true, run, ...extra });
/** A dialog command of SETUP (its class gets the def and what the caller hands over: {edit: an item's id}). */
const sdlg = (Cls, id, label, icon, extra = {}) => scmd(id, label, icon, async (app, args) => {
  const c = new Cls(app, { id, label, icon, ...extra.def });
  c.args = args || null;
  await c.start();
}, extra);

export const SIM_COMMANDS = [
  scmd('sim.open', 'Simulation', 'simulation', (app) => app.setWorkspace(SIM), { context: 'any', enabled: () => true, hidden: true }),
  scmd('sim.newStudy', 'New Study', 'sim-study', (app) => {
    app.editState('New Study', (doc) => newStudy(doc.data));
    if (app.tab !== SETUP_TAB) app.setTab(SETUP_TAB);
    toast(`${activeStudy(app.doc.data).name}: add supports and loads, then Solve`, 'info', 3500);
  }, { words: ['frame study', 'static stress', 'new simulation study', 'analysis'], tip: 'A new frame study of the design\'s frame members: its own supports, loads, pinned ends and grades. A design can keep several; the browser\'s radio picks the one shown.' }),
  sdlg(StudyMaterialsCmd, 'sim.materials', 'Study Materials', 'sim-materials', { words: ['grade', 'steel grade', 'a36', 'a992', 'a500', 'yield strength'], tip: 'The grade each member is checked as (A36, A992, A500 Grade C...): its yield strength and stiffness. A member keeps its physical material\'s grade, or its shape\'s usual one, until you pick another here.' }),
  sdlg(SupportCmd, 'sim.support', 'Supports', 'sim-fixed', { words: ['constraint', 'fixed', 'pinned', 'roller', 'base plate', 'boundary condition'], tip: 'Hold joints of the frame: Fixed (does not move or turn), Pinned (does not move, free to turn) or Roller (rests on what it is on, free to slide).' }),
  sdlg(SupportCmd, 'sim.fixed', 'Fixed', 'sim-fixed', { def: { supportKind: 'fixed' }, hidden: true, tip: 'Joints that do not move or turn: a base plate welded or bolted down hard.' }),
  sdlg(SupportCmd, 'sim.pinned', 'Pinned', 'sim-pinned', { def: { supportKind: 'pinned' }, hidden: true, tip: 'Joints that do not move but are free to turn: a single bolt, a pin.' }),
  sdlg(SupportCmd, 'sim.roller', 'Roller', 'sim-roller', { def: { supportKind: 'roller' }, hidden: true, tip: 'Joints that rest on what they are on: held only against it, free to slide along it and to turn.' }),
  sdlg(ForceCmd, 'sim.force', 'Force', 'sim-force', { words: ['load', 'point load', 'weight', 'push', 'pull', 'lb'], tip: 'A force on joints, or on points along members, in pounds: down, up or along X or Y.' }),
  sdlg(SpreadLoadCmd, 'sim.spread', 'Spread Load', 'sim-spread', { words: ['distributed load', 'uniform load', 'line load', 'lb per foot', 'duct weight', 'pipe weight'], tip: 'A load spread along members, in pounds per foot: the duct, pipe, tray or decking they carry.' }),
  scmd('sim.ownWeight', 'Own Weight', 'sim-weight', (app) => {
    const st = activeStudy(app.doc.data);
    const on = st ? st.selfWeight === false : false;
    app.editState(on ? 'Own Weight On' : 'Own Weight Off', (doc) => { (activeStudy(doc.data) || newStudy(doc.data)).selfWeight = on; });
  }, { on: (app) => activeStudy(app.doc.data)?.selfWeight !== false, words: ['gravity', 'dead load', 'self weight'], tip: 'The members\' own weight, straight down, from their size and material. On in a new study.' }),
  sdlg(PinnedEndsCmd, 'sim.ends', 'Pinned Ends', 'sim-ends', { words: ['release', 'moment release', 'bolted end', 'hinge', 'simple connection'], tip: 'Member ends bolted rather than welded: the member turns freely there and carries no bending through the joint.' }),
  scmd('sim.solve', 'Solve', 'sim-solve', async (app) => { await app.simWs.solve(); }, { words: ['run', 'analyze', 'calculate', 'compute'], tip: 'Work out how the frame holds: each member\'s stress, its safety factor against yield and buckling, and how far it moves. Opens RESULTS.' }),
  scmd('sim.result.sf', 'Safety Factor', 'sim-sf', (app) => app.simWs.setResult('sf'), { enabled: solved, on: (app) => app.simWs?.result === 'sf', tip: 'Each member coloured by its safety factor: red under 1 (it yields or buckles), yellow under 1.67 (AISC\'s margin), green over.' }),
  scmd('sim.result.stress', 'Stress', 'sim-stress', (app) => app.simWs.setResult('stress'), { enabled: solved, on: (app) => app.simWs?.result === 'stress', tip: 'Each member coloured by its largest edge stress along it, in ksi.' }),
  scmd('sim.result.deflection', 'Deflection', 'sim-deflection', (app) => app.simWs.setResult('deflection'), { enabled: solved, on: (app) => app.simWs?.result === 'deflection', tip: 'Each member coloured by how far it moves, in inches.' }),
  scmd('sim.result.forces', 'Forces', 'sim-forces', (app) => app.simWs.setResult('forces'), { enabled: solved, on: (app) => app.simWs?.result === 'forces', tip: 'Each member coloured by the force along it: blue squeezed (compression), red pulled (tension).' }),
  scmd('sim.moved', 'Deformed Shape', 'sim-deformed', (app) => app.simWs.setMoved(!app.simWs.moved), { enabled: solved, on: (app) => !!app.simWs?.moved, words: ['displaced shape', 'deformation', 'deflected shape'], tip: 'The frame as the loads move it, dashed, drawn larger so it shows (the RESULTS panel says how much).' }),
  scmd('sim.report', 'Report…', 'sim-report', async (app) => { await app.simWs.report(); }, { enabled: solved, words: ['print', 'pdf', 'calculation'], tip: 'Print the study as a report, or save it as a PDF: each member\'s results, the supports and loads, the grades and their sources.' }),
  scmd('sim.finish', 'Finish Results', 'sim-finish', (app) => app.simWs.finishResults(), { finish: true, enabled: (app) => inSim(app) && app.tab === RESULTS_TAB, tip: 'Back to SETUP.' }),
];

export const SIM_WORKSPACE = {
  label: 'SIMULATION', icon: 'simulation',
  pins: ['sim.support', 'sim.force', 'sim.spread', 'sim.solve', 'sim.result.sf', 'sim.report'],
  tabs: [
    {
      id: SETUP_TAB, label: 'SETUP', groups: [
        { label: 'STUDY', buttons: ['sim.newStudy', 'sim.materials', 'sim.settings'], menu: ['sim.newStudy', 'sim.materials', 'sim.settings'] },
        { label: 'SUPPORTS', buttons: ['sim.support'], menu: ['sim.fixed', 'sim.pinned', 'sim.roller'] },
        { label: 'LOADS', buttons: ['sim.force', 'sim.pressure', 'sim.spread', 'sim.ownWeight'], menu: ['sim.force', 'sim.pressure', 'sim.moment', 'sim.spread', '-', 'sim.ownWeight'] }, // (0.116.0 m116: Moment in the menu)
        // --- c117s ---
        { label: 'THERMAL', buttons: ['sim.t.temperature', 'sim.t.convection', 'sim.t.heat'], menu: ['sim.t.temperature', 'sim.t.convection', 'sim.t.heat', 'sim.t.internal', 'sim.t.radiation'] },
        { label: 'CONTACTS', buttons: ['sim.contacts'], menu: ['sim.contacts'] },
        { label: 'MESH', buttons: ['sim.mesh'], menu: ['sim.mesh'] },
        { label: 'SHAPE', buttons: ['sim.preserve', 'sim.obstacle', 'sim.symmetry'], menu: ['sim.preserve', 'sim.obstacle', 'sim.symmetry'] },
        // --- end c117s ---
        { label: 'ENDS', buttons: ['sim.ends'], menu: ['sim.ends'] },
        { label: 'SOLVE', buttons: ['sim.solve'], menu: ['sim.solve'] },
      ],
    },
    {
      id: RESULTS_TAB, label: 'RESULTS', groups: [
        { label: 'RESULTS', buttons: ['sim.result.sf', 'sim.result.stress', 'sim.result.deflection', 'sim.result.forces', 'sim.result.temperature', 'sim.result.flux', 'sim.result.mode', 'sim.result.density'], menu: ['sim.result.sf', 'sim.result.stress', 'sim.result.deflection', 'sim.result.forces', 'sim.result.temperature', 'sim.result.flux', 'sim.result.mode', 'sim.result.density'] },
        { label: 'DISPLAY', buttons: ['sim.moved', 'sim.animate', 'sim.probe'], menu: ['sim.moved', 'sim.animate', 'sim.probe'] },
        { label: 'COMPARE', buttons: ['sim.compare'], menu: ['sim.compare'] },
        { label: 'REPORT', buttons: ['sim.report', 'sim.promote'], menu: ['sim.report', 'sim.promote', 'sim.promoteMesh'] }, // (0.116.0 m116: Promote to Mesh Body)
        { label: 'FINISH', buttons: ['sim.finish'] },
      ],
    },
  ],
};

export const SIM_RING = {
  ring: ['repeat', 'sim.support', 'sim.force', 'undo', 'redo', 'sim.solve', 'sim.spread', 'sim.ends'],
  list: ['sim.newStudy', 'sim.materials', '-', 'sim.support', 'sim.force', 'sim.pressure', 'sim.moment', 'sim.spread', 'sim.ownWeight', 'sim.ends', '-', 'sim.mesh', '-', 'sim.solve'],
};

// --- c117s --- New Study as a dialog of study types; a solid study's setup (faces and bodies) beside the frame's
// (joints and members); heat, mesh, contacts, the shape's regions; RESULTS for every type, Animate, Probe, Compare
const act = (app) => activeStudy(app.doc.data);
const solidNow = (app) => isSolid(act(app));
const takes = (k) => (app) => inSim(app) && (k === 'frameOnly' ? !solidNow(app) : !!act(app) && TAKES[k](act(app)));
const runNew = (app) => !!app.simWs?.run?.ok && app.simWs.isNew(act(app));
const shows = (kind) => (app) => inSim(app) && !!app.simWs?.run?.ok && (runNew(app) ? app.simWs.canShow(kind) : ['sf', 'stress', 'deflection', 'forces'].includes(kind) && !!app.simWs.run.results);
const onRes = (kind) => (app) => (runNew(app) ? app.simWs?.view?.shown() === kind : app.simWs?.result === kind);
/** A dialog that is the frame's or the solid's by the study shown. */
const both = (FrameCls, SolidCls, id, label, icon, extra = {}) => scmd(id, label, icon, async (app, args) => {
  const c = new (solidNow(app) ? SolidCls : FrameCls)(app, { id, label, icon, ...extra.def });
  c.args = args || null;
  await c.start();
}, extra);
const resultCmd = (kind, label, icon, tip) => scmd(`sim.result.${kind}`, label, icon, (app) => app.simWs.setResult(kind), { enabled: shows(kind), on: onRes(kind), tip });

async function exportShape(app, path = null, { overwrite = false } = {}) {
  const ws = app.simWs, run = ws?.run;
  if (!run?.ok || !run.shape) { toast('Solve a Shape Optimization study first', 'info'); return null; }
  const surf = ws.view.surface || run.shape;
  const st = act(app);
  const bytes = stlBinary(surf, `${app.doc.name} ${st?.name || 'shape'}`);
  try {
    if (path) { const r = await host.writeFile({ path, data: bytes, overwrite }); return r?.path || path; }
    const out = await host.exportFile({ defaultName: `${app.doc.name} ${st?.name || 'optimized shape'}.stl`, data: bytes, filters: [{ name: 'STL mesh (*.stl)', extensions: ['stl'] }] });
    if (out) toast(`Shape saved: ${out}`, 'ok', 4000);
    return out || null;
  } catch (e) { if (path) throw e; toast(`Export failed: ${e.message || e}`, 'error'); return null; }
}
export { exportShape };

export const C117_COMMANDS = [
  sdlg(NewStudyCmd, 'sim.newStudy', 'New Study', 'sim-study', { words: ['static stress', 'modal frequencies', 'vibration', 'thermal', 'heat', 'thermal stress', 'buckling', 'shape optimization', 'topology', 'new simulation study', 'analysis'], tip: 'A new study: Static Stress, Modal Frequencies, Thermal, Thermal Stress, Structural Buckling or Shape Optimization, of the frame members or of solid bodies. A design can keep several; the browser\'s radio picks the one shown.' }),
  both(StudyMaterialsCmd, SolidMaterialsCmd, 'sim.materials', 'Study Materials', 'sim-materials', { words: ['grade', 'steel grade', 'a36', 'a992', 'aluminum', 'stainless', 'material'], tip: 'The material each member or body is studied as: its stiffness, yield strength and heat properties. A body keeps its physical material\'s, else A36 steel, until you pick another here.' }),
  both(SupportCmd, SolidSupportCmd, 'sim.support', 'Supports', 'sim-fixed', { enabled: takes('supports'), words: ['constraint', 'fixed', 'pinned', 'pin', 'frictionless', 'roller', 'boundary condition'], tip: 'Hold the model: on a frame, joints Fixed, Pinned or Roller; on solid bodies, faces Fixed, Pin (a round face on its axis) or Frictionless (square to the face). Thermal studies take none.' }),
  both(ForceCmd, SolidForceCmd, 'sim.force', 'Force', 'sim-force', { enabled: takes('loads'), words: ['load', 'point load', 'push', 'pull', 'lb'], tip: 'A force in pounds: on a frame\'s joints or along its members; on solid bodies spread over faces, square to them or along an axis.' }),
  sdlg(SpreadLoadCmd, 'sim.spread', 'Spread Load', 'sim-spread', { enabled: takes('frameOnly'), words: ['distributed load', 'uniform load', 'line load', 'lb per foot'], tip: 'A load spread along frame members, in pounds per foot (frame studies; on solid bodies use Pressure).' }),
  sdlg(PinnedEndsCmd, 'sim.ends', 'Pinned Ends', 'sim-ends', { enabled: takes('frameOnly'), words: ['release', 'moment release', 'hinge'], tip: 'Frame member ends bolted rather than welded: no bending carried through the joint (frame studies).' }),
  scmd('sim.ownWeight', 'Own Weight', 'sim-weight', (app) => {
    const st = act(app);
    const now = st ? (isSolid(st) ? !!st.selfWeight : st.selfWeight !== false) : true;
    app.editState(now ? 'Own Weight Off' : 'Own Weight On', (doc) => { (activeStudy(doc.data) || newStudy(doc.data)).selfWeight = !now; });
  }, { enabled: (app) => inSim(app) && (!act(app) || TAKES.loads(act(app))), on: (app) => { const st = act(app); return st ? (isSolid(st) ? !!st.selfWeight : st.selfWeight !== false) : false; }, words: ['gravity', 'dead load', 'self weight'], tip: 'The study\'s own weight, straight down, from its size and material. On in a new frame study, off in a solid one.' }),
  sdlg(PressureCmd, 'sim.pressure', 'Pressure', 'sim-pressure', { enabled: (app) => takes('loads')(app) && solidNow(app), words: ['psi', 'pressure load', 'duct pressure', 'tank'], tip: 'A pressure in psi square to faces of solid bodies (solid studies).' }),
  // --- 0.116.0 m116 ---
  sdlg(SolidMomentCmd, 'sim.moment', 'Moment', 'gen-moment', { enabled: (app) => takes('loads')(app) && solidNow(app), reason: () => 'A solid study\'s loads (Static Stress, Buckling, Thermal Stress, Shape Optimization): a frame study takes Force and Spread Load', words: ['torque', 'twist', 'in-lb', 'inch pounds', 'moment load'], tip: 'A twist in inch-pounds about an axis through faces of solid bodies (solid studies).' }),
  // --- end 0.116.0 m116 ---
  ...Object.entries(THERMAL_KINDS).map(([k, label]) => sdlg(ThermalCmd, `sim.t.${k}`, label, k === 'temperature' ? 'sim-temp' : k === 'convection' ? 'sim-flux' : 'sim-heat', { def: { thermal: k }, enabled: takes('thermal'), words: { temperature: ['fixed temperature', 'heater', 'deg f'], convection: ['film coefficient', 'air flow', 'cooling'], heat: ['heat flux', 'btu', 'heat input'], internal: ['heat generation', 'motor heat'], radiation: ['emissivity', 'radiant'] }[k], tip: { temperature: 'Hold faces at a temperature (°F).', convection: 'Air or water flowing over faces: a film coefficient (BTU/hr·ft²·°F) and its temperature.', heat: 'Heat put in through faces (BTU/hr in all).', internal: 'Heat made inside bodies (BTU/hr in all).', radiation: 'Faces radiating to their surroundings: emissivity and the surroundings\' temperature.' }[k] + ' Thermal and Thermal Stress studies.' })),
  sdlg(MeshCmd, 'sim.mesh', 'Mesh Settings', 'sim-mesh', { enabled: takes('solidOnly'), words: ['mesh size', 'element size', 'refine', 'local refine', 'curvature'], tip: 'The element size (automatic or your own), curved faces meshed finer, and faces meshed finer still (Local Refine). Solid studies.' }),
  sdlg(ContactsCmd, 'sim.contacts', 'Contacts', 'sim-contact', { enabled: takes('solidOnly'), words: ['bonded', 'separation', 'sliding', 'contact'], tip: 'How two bodies that touch act: Bonded (as one: every pair unless set here), Separation (may part) or Sliding. Solid studies.' }),
  sdlg(PreserveCmd, 'sim.preserve', 'Preserve Region', 'sim-preserve', { enabled: takes('shape'), words: ['keep', 'preserve', 'mounting'], tip: 'Material the shape optimizer must keep: around faces, or whole bodies. Shape Optimization studies.' }),
  sdlg(ObstacleCmd, 'sim.obstacle', 'Obstacle Region', 'sim-obstacle', { enabled: takes('shape'), words: ['keep out', 'obstacle', 'clearance'], tip: 'Bodies drawn where the shape may not go. Shape Optimization studies.' }),
  sdlg(SymmetryCmd, 'sim.symmetry', 'Symmetry Plane', 'sim-symmetry', { enabled: takes('shape'), words: ['symmetric', 'mirror'], tip: 'The shape comes out the same on both sides of a plane. Shape Optimization studies.' }),
  sdlg(StudySettingsCmd, 'sim.settings', 'Study Settings', 'sim-settings', { enabled: (app) => inSim(app) && !!act(app) && ['modal', 'buckling', 'thermalStress', 'shape'].includes(typeOf(act(app))), words: ['modes', 'number of modes', 'free free', 'target mass', 'reference temperature'], tip: 'What a study type asks for: how many modes and whether supports hold it (vibration, buckling), the stress-free temperature (thermal stress), the target mass (shape).' }),
  scmd('sim.shapeGoals', 'Shape Goals', 'sim-shape', (app) => app.runCommand('sim.settings'), { hidden: true, enabled: takes('shape') }),
  resultCmd('sf', 'Safety Factor', 'sim-sf', 'Coloured by safety factor: red under 1 (it yields or buckles), yellow under 1.67, green over.'),
  resultCmd('stress', 'Stress', 'sim-stress', 'Coloured by stress, in ksi (a solid\'s von Mises stress, a member\'s largest edge stress).'),
  resultCmd('deflection', 'Displacement', 'sim-deflection', 'Coloured by how far it moves, in inches.'),
  resultCmd('forces', 'Forces', 'sim-forces', 'Each frame member coloured by the force along it: blue squeezed, red pulled.'),
  resultCmd('temperature', 'Temperature', 'sim-temp', 'Coloured by temperature, in °F (Thermal and Thermal Stress studies).'),
  resultCmd('flux', 'Heat Flux', 'sim-flux', 'Coloured by the heat flowing through, in BTU/hr·ft² (Thermal studies).'),
  resultCmd('mode', 'Mode Shapes', 'sim-mode', 'A vibration or buckling mode\'s shape: pick the mode in the RESULTS panel. Animate swings it.'),
  resultCmd('density', 'Shape', 'sim-shape', 'The optimized shape, smoothed, over the faint design space; the panel\'s Threshold keeps more or less.'),
  scmd('sim.animate', 'Animate', 'sim-animate', (app) => { app.simWs.view.setAnimate(!app.simWs.view.animate); app.refreshToolbarState(); }, { enabled: (app) => shows('mode')(app) || (runNew(app) && !!app.simWs.run.fields?.u), on: (app) => !!app.simWs?.view?.animate, words: ['animation', 'play', 'swing'], tip: 'The mode shape or the deformed shape moving back and forth.' }),
  scmd('sim.probe', 'Probe', 'sim-probe', (app) => { const v = app.simWs.view; v.probeOn = !v.probeOn; if (!v.probeOn) v.clearProbes(); app.refreshToolbarState(); }, { enabled: (app) => runNew(app) && app.simWs.run.kind === 'solid', on: (app) => !!app.simWs?.view?.probeOn, words: ['probe', 'value at point', 'pick value'], tip: 'Click the result to tag the value there. Click Probe again to take the tags off.' }),
  scmd('sim.compare', 'Compare', 'sim-compare', async (app) => { await openCompare(app); }, { enabled: (app) => inSim(app) && (app.doc.data.simulation?.studies?.length || 0) >= 2, words: ['compare studies', 'side by side'], tip: 'Two studies\' results side by side, turned together. Needs two studies.' }),
  scmd('sim.promote', 'Export Shape…', 'sim-promote', async (app) => { await exportShape(app); }, { enabled: (app) => runNew(app) && !!app.simWs.run.shape, words: ['stl', 'export shape'], tip: 'Save the optimized shape as an STL mesh, to model the part again from it.' }),
  // --- 0.116.0 m116 --- the shape a mesh body of the design (src/sim/promote.js; the mesh import's step)
  scmd('sim.promoteMesh', 'Promote to Mesh Body', 'mesh-body', async (app) => {
    try {
      const r = await promoteMesh(app);
      toast(`${r.body}: a mesh body in the design (the Meshes folder). Convert Mesh makes it a solid.`, 'ok', 4500);
    } catch (e) { toast(`Promote failed: ${e.message || e}`, 'error'); }
  }, { enabled: (app) => runNew(app) && !!app.simWs.run.shape, reason: () => 'Solve a Shape Optimization study first', words: ['promote', 'mesh body', 'shape to design', 'topology result'], tip: 'Put the optimized shape (at the Threshold shown) in the design as a mesh body: Convert Mesh makes it a solid to model the part again over.' }),
  // --- end 0.116.0 m116 ---
];
// --- end c117s ---

export function registerSimTools(app) {
  app.register(SIM_COMMANDS);
  app.register(C117_COMMANDS); // (c117s) replaces New Study, the setup dialogs that serve both kinds, the results' buttons
  // (c117s) the SUPPORTS menu: the frame's three or the solid's three, as the study shown
  const sup = SIM_WORKSPACE.tabs[0].groups.find((g) => g.label === 'SUPPORTS');
  sup.menuFn = () => (solidNow(app) ? [{ label: 'Fixed', icon: 'sim-fixed', action: () => app.runCommand('sim.support', { kind: 'fixed' }) }, { label: 'Pin', icon: 'sim-pinned', action: () => app.runCommand('sim.support', { kind: 'pin' }) }, { label: 'Frictionless', icon: 'sim-roller', action: () => app.runCommand('sim.support', { kind: 'frictionless' }) }] : menuItems(app, ['sim.fixed', 'sim.pinned', 'sim.roller']));
  // SIMULATION comes right after RENDER in the workspace menu (Design, Render, ..., Simulation)
  const keys = Object.keys(WORKSPACES);
  const after = keys.includes('render') ? 'render' : 'design';
  const entries = Object.entries(WORKSPACES).filter(([k]) => k !== SIM);
  for (const k of Object.keys(WORKSPACES)) delete WORKSPACES[k];
  for (const [k, v] of entries) {
    WORKSPACES[k] = v;
    if (k === after) WORKSPACES[SIM] = SIM_WORKSPACE;
  }
  if (!WORKSPACES[SIM]) WORKSPACES[SIM] = SIM_WORKSPACE;
  app.markingRings = app.markingRings || {};
  app.markingRings[`ws:${SIM}`] = SIM_RING;
  app.simWs = new SimWorkspace(app);
  (app.workspaceViews ||= {})[SIM] = app.simWs;
}
