// GENERATIVE DESIGN workspace toolset (0.113.0 c117g): registers the workspace — DEFINE (STUDY, DESIGN SPACE, LOAD
// CASES, DESIGN CRITERIA, MATERIALS, GENERATE) and EXPLORE (EXPLORE, OUTCOME, FINISH) — right after SIMULATION, its
// commands, the marking menu, the toolbox pins, the workspace view (workspace.js) and the outcome step's resolver.
import { WORKSPACES } from '../commands/index.js';
import { registerResolvers } from '../doc/resolve.js';
import { toast } from '../ui/dom.js';
import { menuItems } from '../ui/shell.js';
import { GenWorkspace, GEN, DEFINE_TAB, EXPLORE_TAB } from './workspace.js';
import { activeGen, newGenStudy, activeCase, newCase, newId } from './study.js';
import { PreserveCmd, ObstacleCmd, StartShapeCmd, BODY_DEFS, SymmetryCmd, GenSupportCmd, GenForceCmd, GenPressureCmd, MomentCmd, ObjectivesCmd, ManufacturingCmd, MaterialsCmd, GenSettingsCmd } from './cmds.js';
import { openExplore } from './explore.js';
import { ExportOutcomeCmd } from './export.js';

const inGen = (app) => app.workspace === GEN;
const st = (app) => activeGen(app.doc.data);
const hasStudy = (app) => inGen(app) && !!st(app);
const idle = (app) => hasStudy(app) && !app.genWs?.running;
const outcomes = (app) => hasStudy(app) && (st(app).outcomes || []).length > 0;
const gcmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: GEN, enabled: inGen, noRepeat: true, run, ...extra });
/** A dialog command (its class gets the def and what the caller hands over: {edit: an item's id, ...}). */
const gdlg = (Cls, id, label, icon, extra = {}) => gcmd(id, label, icon, async (app, args) => {
  const c = new Cls(app, { id, label, icon, ...extra.def });
  c.args = args || null;
  await c.start();
}, extra);

export const GEN_COMMANDS = [
  gcmd('gen.open', 'Generative Design', 'generative', (app) => app.setWorkspace(GEN), { context: 'any', enabled: () => true, hidden: true }),
  gcmd('gen.newStudy', 'New Generative Study', 'gen-study', (app) => {
    app.editState('New Generative Study', (doc) => newGenStudy(doc.data));
    if (app.tab !== DEFINE_TAB) app.setTab(DEFINE_TAB);
    toast(`${st(app).name}: add Preserve Geometry, then constraints and loads on its faces`, 'info', 4000);
  }, { enabled: (app) => inGen(app) && !app.genWs?.running, words: ['generative study', 'generative design', 'topology', 'organic', 'lightweight', 'new study'], tip: 'A new generative study of the design: the bodies to keep, the space to stay out of, the load cases, what to aim for, how it will be made and in what. A design can keep several; the browser\'s radio picks the one shown.' }),
  gdlg(GenSettingsCmd, 'gen.settings', 'Study Settings', 'gen-settings', { enabled: idle, words: ['resolution', 'iterations', 'steps', 'mesh'], tip: 'How fine the design space is cut for the solver (Coarse, Medium, Fine) and the most steps each outcome takes.' }),
  gdlg(PreserveCmd, 'gen.preserve', 'Preserve Geometry', 'gen-preserve', { def: { bodies: BODY_DEFS.preserve }, enabled: idle, words: ['keep', 'preserve', 'mounting', 'bolt pads'], tip: 'The bodies every outcome keeps whole: where it bolts on and where the loads go in. Constraints and loads go on their faces.' }),
  gdlg(ObstacleCmd, 'gen.obstacle', 'Obstacle Geometry', 'gen-obstacle', { def: { bodies: BODY_DEFS.obstacle }, enabled: idle, words: ['keep out', 'obstacle', 'clearance', 'offset', 'bolt access'], tip: 'Bodies the outcomes stay out of (a bolt and its wrench, a duct, a moving part), with an offset beyond them.' }),
  gdlg(StartShapeCmd, 'gen.start', 'Starting Shape', 'gen-start', { def: { bodies: BODY_DEFS.start }, enabled: idle, words: ['design space', 'starting shape', 'envelope'], tip: 'Optional: a body that is the space the outcomes may fill. Without one, the box around the preserve geometry is.' }),
  gdlg(SymmetryCmd, 'gen.symmetry', 'Symmetry Plane', 'sim-symmetry', { enabled: idle, words: ['symmetric', 'mirror'], tip: 'Every outcome comes out the same on both sides of a plane.' }),
  gcmd('gen.case', 'New Load Case', 'gen-case', (app, args) => {
    app.editState(args?.copy ? 'Duplicate Load Case' : 'New Load Case', (doc) => {
      const s = activeGen(doc.data) || newGenStudy(doc.data);
      const from = args?.copy ? s.cases.find((c) => c.id === args.copy) : null;
      const cs = newCase(s, from ? `${from.name} copy` : null);
      if (from) { cs.gravity = from.gravity; cs.supports = from.supports.map((x) => ({ ...x, id: newId('sup') })); cs.loads = from.loads.map((x) => ({ ...x, id: newId('lo') })); }
    });
    toast(`${activeCase(st(app)).name}: its own constraints and loads (each load case makes the outcomes hold under it too)`, 'info', 4000);
  }, { enabled: idle, words: ['load case', 'second load', 'another load'], tip: 'A load case of its own: its own constraints, loads and gravity. Every outcome holds under every load case; the active one (the browser\'s radio) takes the new constraints and loads.' }),
  gdlg(GenSupportCmd, 'gen.support', 'Structural Constraints', 'sim-fixed', { enabled: idle, words: ['constraint', 'fixed', 'pin', 'frictionless', 'support', 'boundary condition'], tip: 'Hold faces of the preserve geometry in the active load case: Fixed, Pin (a round face on its axis) or Frictionless (square to the face).' }),
  gdlg(GenForceCmd, 'gen.force', 'Force', 'sim-force', { enabled: idle, words: ['load', 'lbf', 'push', 'pull'], tip: 'A force in pounds on faces of the preserve geometry, in the active load case: square to them or along an axis.' }),
  gdlg(GenPressureCmd, 'gen.pressure', 'Pressure', 'sim-pressure', { enabled: idle, words: ['psi', 'pressure load'], tip: 'A pressure in psi square to faces of the preserve geometry, in the active load case.' }),
  gdlg(MomentCmd, 'gen.moment', 'Moment', 'gen-moment', { enabled: idle, words: ['torque', 'twist', 'in-lb', 'inch pounds', 'moment load'], tip: 'A twist in inch-pounds about an axis through faces of the preserve geometry, in the active load case.' }),
  gcmd('gen.gravity', 'Gravity', 'gen-gravity', (app, args) => {
    const s = st(app), cs = (args?.case && s?.cases.find((c) => c.id === args.case)) || activeCase(s);
    if (!cs) return;
    app.editState(cs.gravity ? 'Gravity Off' : 'Gravity On', (doc) => { const c = activeGen(doc.data).cases.find((x) => x.id === cs.id); c.gravity = !c.gravity; });
  }, { enabled: idle, on: (app) => !!activeCase(st(app))?.gravity, words: ['own weight', 'self weight', 'dead load'], tip: 'The outcome\'s own weight, straight down, in the active load case (off in a new load case).' }),
  gdlg(ObjectivesCmd, 'gen.objectives', 'Objectives', 'gen-objectives', { enabled: idle, words: ['minimize mass', 'maximize stiffness', 'safety factor', 'mass target', 'displacement limit', 'design criteria'], tip: 'What every outcome aims for: the least mass that keeps a safety factor, or the stiffest part at a mass; a displacement limit too if you want one.' }),
  gdlg(ManufacturingCmd, 'gen.mfg', 'Manufacturing', 'gen-mfg', { enabled: idle, words: ['unrestricted', 'additive', '3d print', 'milling', '2.5 axis', '3 axis', 'cnc', 'plasma', 'laser', 'waterjet', '2 axis cutting', 'overhang', 'tool diameter', 'plate'], tip: 'How the outcome will be made: Unrestricted, Additive (overhang angle), 2.5- or 3-Axis Milling (tool directions, smallest tool) or 2-Axis Cutting (a plate cut straight through: the plasma table). Each method makes its own outcomes.' }),
  gdlg(MaterialsCmd, 'gen.materials', 'Study Materials', 'gen-materials', { enabled: idle, words: ['material', 'steel', 'aluminum', 'stainless', 'grade'], tip: 'Up to four materials: each makes its own outcomes (with each manufacturing method).' }),
  gcmd('gen.generate', 'Generate', 'gen-generate', async (app) => {
    try { await app.genWs.generate(); } catch (e) { if (!/^(Add|Pick|Make)|: add/.test(e.message)) toast(`Generate failed: ${e.message}`, 'error', 6000); }
  }, { enabled: idle, words: ['solve', 'run', 'generate outcomes', 'compute'], tip: 'Make every outcome: each material with each manufacturing method, solved on this PC two at a time. Said in the GENERATE panel when something is still missing (preserve geometry, a constraint and a load in each load case).' }),
  gcmd('gen.cancel', 'Cancel Generate', 'close', (app) => app.genWs.cancel(), { enabled: (app) => inGen(app) && !!app.genWs?.running, hidden: true, tip: 'Stop the runs: the outcomes already finished are kept.' }),
  gcmd('gen.explore', 'Explore', 'gen-explore', async (app, args) => { await openExplore(app, { outcome: args?.outcome }); }, { enabled: outcomes, words: ['outcomes', 'gallery', 'compare outcomes', 'scatter plot', 'results'], tip: 'The outcomes side by side: pictures with their numbers, filters and a sort, a scatter plot, two compared, each run\'s steps.' }),
  gdlg(ExportOutcomeCmd, 'gen.export', 'Export Outcome', 'gen-export', { enabled: outcomes, words: ['export', 'create design', 'mesh body', 'solid', 'stl', 'dxf', 'sketch', 'plasma'], tip: 'Bring an outcome into the design as a body, save it as an STL file, or — a 2-axis cut — as a sketch profile extruded to the plate and a DXF for the plasma table.' }),
  gcmd('gen.finish', 'Finish Explore', 'sim-finish', (app) => app.setTab(DEFINE_TAB), { finish: true, enabled: (app) => inGen(app) && app.tab === EXPLORE_TAB, tip: 'Back to DEFINE.' }),
];

export const GEN_WORKSPACE = {
  label: 'GENERATIVE DESIGN', icon: 'generative',
  pins: ['gen.preserve', 'gen.obstacle', 'gen.support', 'gen.force', 'gen.generate', 'gen.explore'],
  tabs: [
    {
      id: DEFINE_TAB, label: 'DEFINE', groups: [
        { label: 'STUDY', buttons: ['gen.newStudy', 'gen.settings'], menu: ['gen.newStudy', 'gen.settings'] },
        { label: 'DESIGN SPACE', buttons: ['gen.preserve', 'gen.obstacle', 'gen.start', 'gen.symmetry'], menu: ['gen.preserve', 'gen.obstacle', 'gen.start', 'gen.symmetry'] },
        { label: 'LOAD CASES', buttons: ['gen.case', 'gen.support', 'gen.force', 'gen.pressure', 'gen.moment', 'gen.gravity'], menu: ['gen.case', '-', 'gen.support', 'gen.force', 'gen.pressure', 'gen.moment', 'gen.gravity'] },
        { label: 'DESIGN CRITERIA', buttons: ['gen.objectives', 'gen.mfg'], menu: ['gen.objectives', 'gen.mfg'] },
        { label: 'MATERIALS', buttons: ['gen.materials'], menu: ['gen.materials'] },
        { label: 'GENERATE', buttons: ['gen.generate'], menu: ['gen.generate', 'gen.cancel'] },
      ],
    },
    {
      id: EXPLORE_TAB, label: 'EXPLORE', groups: [
        { label: 'EXPLORE', buttons: ['gen.explore'], menu: ['gen.explore'] },
        { label: 'OUTCOME', buttons: ['gen.export'], menu: ['gen.export'] },
        { label: 'FINISH', buttons: ['gen.finish'] },
      ],
    },
  ],
};

export const GEN_RING = {
  ring: ['repeat', 'gen.preserve', 'gen.force', 'undo', 'redo', 'gen.generate', 'gen.support', 'gen.obstacle'],
  list: ['gen.newStudy', 'gen.settings', '-', 'gen.preserve', 'gen.obstacle', 'gen.start', 'gen.symmetry', '-', 'gen.case', 'gen.support', 'gen.force', 'gen.pressure', 'gen.moment', 'gen.gravity', '-', 'gen.objectives', 'gen.mfg', 'gen.materials', '-', 'gen.generate', 'gen.explore', 'gen.export'],
};

// the outcome step: its shape from the design's assets
registerResolvers({
  genshape: (ctx, f) => {
    const data = f.data ?? ctx.doc.asset?.(f.asset);
    if (!data) throw new Error('The outcome\'s shape is missing from the design');
    return { id: f.id, type: 'genshape', data, name: f.name, as: f.as || 'solid' };
  },
});

export function registerGenTools(app) {
  app.register(GEN_COMMANDS);
  // the LOAD CASES constraint menu: SIMULATION's three solid support kinds
  const grp = GEN_WORKSPACE.tabs[0].groups.find((g) => g.label === 'LOAD CASES');
  grp.menuFn = () => [
    ...menuItems(app, ['gen.case']),
    { label: 'Fixed', icon: 'sim-fixed', action: () => app.runCommand('gen.support', { kind: 'fixed' }) },
    { label: 'Pin', icon: 'sim-pinned', action: () => app.runCommand('gen.support', { kind: 'pin' }) },
    { label: 'Frictionless', icon: 'sim-roller', action: () => app.runCommand('gen.support', { kind: 'frictionless' }) },
    ...menuItems(app, ['gen.force', 'gen.pressure', 'gen.moment', 'gen.gravity']),
  ];
  // GENERATIVE DESIGN comes right after SIMULATION in the workspace menu
  const entries = Object.entries(WORKSPACES).filter(([k]) => k !== GEN);
  for (const k of Object.keys(WORKSPACES)) delete WORKSPACES[k];
  for (const [k, v] of entries) {
    WORKSPACES[k] = v;
    if (k === 'simulation') WORKSPACES[GEN] = GEN_WORKSPACE;
  }
  if (!WORKSPACES[GEN]) WORKSPACES[GEN] = GEN_WORKSPACE;
  app.markingRings = app.markingRings || {};
  app.markingRings[`ws:${GEN}`] = GEN_RING;
  app.genWs = new GenWorkspace(app);
  (app.workspaceViews ||= {})[GEN] = app.genWs;
}
