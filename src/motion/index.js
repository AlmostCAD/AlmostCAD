// MOTION toolset: Machine Axis features, live parameter changes, motion studies (one slider and Play run the axes
// through their moves, Crash Check finds what runs into what), the exploded view, the Sliders panel (jog the axes,
// scrub the studies, drag pinned parameters, slide the exploded view apart; the model follows live) and the build steps
// (the BUILD STEPS panel plays how the design goes together; the build sheets and the web page take the steps out).
// Registered from toolsets.js; the MOTION group sits on the SOLID tab, the two build exports in its EXPORT menu.
import { WORKSPACES } from '../commands/index.js';
import { MachineAxisCmd } from '../commands/motion.js';
import { ExplodeCmd } from '../commands/explode.js';
import { LiveParams } from './live.js';
import { MotionStudies } from './studies.js';
import { openMotionStudy } from '../ui/motionStudy.js';
import { openCrashCheck } from '../ui/crashCheck.js';
import { openMotionChart } from '../ui/motionChart.js';
import { openRecordAnimation } from '../ui/recordAnimation.js';
import { Exploder, EXPLODE_CMD } from './exploder.js';
import { Folder, FOLD_CMD } from './folder.js';
import { BuildSteps, BUILD_CMD } from './build.js';
import { exportBuildSheets, exportBuildPage } from './buildExport.js';
import { SlidersPanel } from '../ui/sliders.js';
import { BuildPanel } from '../ui/buildPanel.js';
import { toast } from '../ui/dom.js';

const designOnly = (app) => app.workspace === 'design';

function feature(Cls, def) {
  return {
    context: 'model',
    enabled: designOnly,
    ...def,
    run: async (app, args) => {
      if (app.mode === 'sketch' && !args?.edit) await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      const cmd = new Cls(app, { id: def.id, label: def.label, icon: def.icon, featureType: def.featureType, baseName: def.baseName }, args?.edit || null);
      await cmd.start();
    },
  };
}

export const MOTION_COMMANDS = [
  feature(MachineAxisCmd, {
    id: 'motion.axis', label: 'Machine Axis', icon: 'machine-axis', featureType: 'maxis', baseName: 'Axis', edits: 'maxis',
    tip: 'Make bodies slide or turn as one axis of a machine (gantry, carriage, ram, rotary table), with travel limits and home. Jog it in the Sliders panel.',
  }),
  {
    id: 'motion.study', label: 'Motion Study', icon: 'motion-study', context: 'model', enabled: designOnly, noRepeat: true,
    tip: 'Make the machine axes move one after another (the bar goes into the rack, then the handle swings over): one slider in the Sliders panel runs the whole study and Play runs it in the seconds you give. Axes that follow others move along.',
    run: async (app, args) => {
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      openMotionStudy(app, args?.study || null);
    },
  },
  {
    id: 'motion.crash', label: 'Crash Check', icon: 'crash-check', context: 'model', enabled: designOnly, noRepeat: true,
    tip: 'Run a motion study and find the parts that run into each other while they move, when and by how much. Parts that only touch are not crashes.',
    run: async (app, args) => {
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      return openCrashCheck(app, args?.study || null);
    },
  },
  {
    id: 'motion.chart', label: 'Motion Chart', icon: 'motion-chart', context: 'model', enabled: designOnly, noRepeat: true,
    tip: 'Chart what each axis of a motion study does over its seconds: where it is, or how fast it goes. Click or drag in the chart to move the study there; the last crash check shows on it.',
    run: async (app, args) => {
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      return openMotionChart(app, args?.study || null);
    },
  },
  {
    id: 'motion.record', label: 'Record Animation…', icon: 'record-animation', context: 'model', enabled: designOnly, noRepeat: true,
    tip: 'Save a motion study as an animated GIF that loops, drawn the way the model is turned now: to send, or to put in an email or a web page.',
    run: async (app, args) => {
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      return openRecordAnimation(app, args?.study || null);
    },
  },
  {
    id: EXPLODE_CMD, label: 'Explode', icon: 'explode', context: 'model', enabled: designOnly,
    tip: 'Pull the design apart to show how it goes together: every body comes away from the biggest piece and screws come out of their holes. Move pieces by hand, then slide it apart and back together in the Sliders panel. The model does not change.',
    run: async (app) => {
      if (![...app.vp.bodies.values()].some((b) => b.visible)) { toast('Nothing to pull apart yet — model some parts first', 'info'); return; }
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      await new ExplodeCmd(app, { id: EXPLODE_CMD, label: 'Explode', icon: 'explode' }).start();
    },
  },
  {
    id: FOLD_CMD, label: 'Fold Animation', icon: 'fold-anim', context: 'model', enabled: designOnly, noRepeat: true,
    tip: 'Watch the sheet metal parts fold up from their flat patterns: laid flat, then every bend folds to how it is modeled. The FOLD row of the Sliders panel shows them at any amount. The model does not change.',
    run: async (app) => {
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      app.sliders?.setOpen(true);
      const r = await app.folder.play();
      if (!r.played) toast(r.why, 'info');
      return r;
    },
  },
  {
    id: 'motion.sliders', label: 'Sliders', icon: 'sliders', context: 'any', noRepeat: true,
    tip: 'Show or hide the Sliders panel: jog machine axes and drag pinned parameters, the model follows live.',
    run: (app) => app.sliders?.toggle(),
  },
  {
    id: 'motion.home', label: 'Home Axes', icon: 'home', context: 'model', enabled: designOnly, noRepeat: true,
    tip: 'Move every machine axis to its home position.',
    run: (app) => app.sliders?.homeAll(),
  },
  {
    id: BUILD_CMD, label: 'Build Steps', icon: 'build-steps', context: 'any', noRepeat: true,
    tip: 'Show or hide the Build Steps panel: play how the design goes together, one step at a time, made from the exploded view. Rename, reorder and merge steps, add notes, print 11 x 17 build sheets or save a web page with the 3D model.',
    run: (app) => app.buildPanel?.toggle(),
  },
  {
    id: 'motion.buildPdf', label: 'Export Build Sheets…', icon: 'export-pdf', context: 'any', noRepeat: true,
    tip: 'Print the build steps as 11 x 17 build sheets: a cover with the design pulled apart and the list of steps, the bill of materials, then one page per step with its picture, its parts and its note. The pictures are taken the way the model is turned now.',
    run: (app) => exportBuildSheets(app),
  },
  {
    id: 'motion.buildPage', label: 'Export Build Web Page…', icon: 'build-page', context: 'any', noRepeat: true,
    tip: 'Save the build steps as one web page with the 3D model: it opens in any browser on a phone or a PC, no internet needed. Turn and zoom the model and go through the steps with Back and Next.',
    run: (app) => exportBuildPage(app),
  },
];

const BUILD_EXPORTS = ['motion.buildPdf', 'motion.buildPage'];

export { machineAxes } from './values.js';

export function registerMotion(app) {
  app.register(MOTION_COMMANDS);
  const solid = WORKSPACES.design.tabs.find((t) => t.id === 'solid');
  if (solid && !solid.groups.some((g) => g.label === 'MOTION')) {
    const at = solid.groups.findIndex((g) => g.label === 'CONSTRUCT');
    solid.groups.splice(at + 1, 0, { label: 'MOTION', buttons: ['motion.axis', 'motion.study', EXPLODE_CMD, 'motion.sliders', BUILD_CMD], menu: ['motion.axis', 'motion.study', 'motion.crash', 'motion.chart', 'motion.record', EXPLODE_CMD, FOLD_CMD, 'motion.sliders', BUILD_CMD, '-', 'motion.home'] });
  }
  // the build exports: in the EXPORT menu where the MOTION group is (SOLID) and in UTILITIES
  for (const tabId of ['solid', 'utilities']) {
    const g = WORKSPACES.design.tabs.find((t) => t.id === tabId)?.groups.find((x) => x.label === 'EXPORT');
    if (g?.menu && !g.menu.includes(BUILD_EXPORTS[0])) g.menu.push('-', ...BUILD_EXPORTS);
  }
  app.live = new LiveParams(app);
  app.motion = new MotionStudies(app);
  app.exploder = new Exploder(app);
  app.folder = new Folder(app);
  app.build = new BuildSteps(app);
  app.sliders = new SlidersPanel(app);
  app.buildPanel = new BuildPanel(app);
}
