// MANUFACTURE workspace toolset (CAM): registers the workspace - MILLING (SETUP, 2D, 3D, DRILLING, ACTIONS, MANAGE)
// and TURNING (SETUP, TURNING, THREAD AND PART, ACTIONS, MANAGE) - its commands, the marking menu ring and the workspace view
// (workspace.js). MANUFACTURE sits right after CUT in the workspace menu (both make what the shop's machines run).
import { WORKSPACES } from '../commands/index.js';
import { toast } from '../ui/dom.js';
import { CamWorkspace, CAM, MILL_TAB, TURN_TAB, OP_ICON } from './workspace.js';
import { SetupCmd, OpCmd, ToolLibraryCmd, PostCmd } from './cmds.js';
import { generate, setupSheetJob, printJob, setupsOf, setupOf, opOf } from './actions.js';
import { OP_WORDS } from './mill.js';

const inCam = (app) => app.workspace === CAM;
const ws = (app) => app.camWs;
const hasSetup = (app) => inCam(app) && setupsOf(app.doc.data).length > 0;
const hasOps = (app) => inCam(app) && setupsOf(app.doc.data).some((s) => s.ops.length);
const scmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: CAM, enabled: inCam, noRepeat: true, run, ...extra });
const sdlg = (Cls, id, label, icon, extra = {}) => scmd(id, label, icon, async (app, args) => {
  if (!inCam(app)) await app.setWorkspace(CAM);
  const c = new Cls(app, { id, label, icon, ...extra.def });
  c.args = args || null;
  await c.start();
}, extra);
const tryRun = async (fn) => { try { return await fn(); } catch (e) { toast(e.message || String(e), 'warn', 5000); return null; } };
/** The setup a command works on: the one asked for, the picked operation's, else the one picked in the browser. */
function setupFor(app, args) {
  if (args?.setup) return setupOf(app.doc.data, args.setup);
  if (args?.ops?.length) return opOf(app.doc.data, args.ops[0])?.setup || null;
  return ws(app).setup();
}

// the operations: id, its dialog's type, the words Ctrl+K finds it by, its tip
const MILL_DEFS = [
  ['cam.face', 'face', ['facing', 'face mill', 'skim the top'], 'Face the top of the stock down to the model\'s top (or the height asked), in passes across it.'],
  ['cam.adaptive2d', 'adaptive2d', ['adaptive', 'hsm', 'trochoidal', 'constant engagement', 'roughing'], 'Clear pockets or the outside of the part level by level with the tool never taking more than its optimal load sideways: deep cuts, light steps, a helix in where there is no way in from outside.'],
  ['cam.pocket2d', 'pocket2d', ['pocket', 'clearing', 'offset'], 'Clear pockets in offset rings from the middle out, the wall last, in stepdowns to the floor.'],
  ['cam.contour2d', 'contour2d', ['profile', 'contour', 'outside', 'cut out', 'tabs', 'cutter compensation'], 'Follow the part\'s outside or a pocket\'s walls: depths, a finishing pass, tabs, arc leads, a ramp, and the compensation in the computer or the control.'],
  ['cam.slot', 'slot', ['slot', 'keyway'], 'Mill a slot as wide as the tool down its middle, ramping down level by level.'],
  ['cam.trace', 'trace', ['trace', 'engrave', 'follow edges'], 'Run the tool\'s point along picked edges, at or below them.'],
  ['cam.thread', 'thread', ['thread mill', 'thread milling', 'helical thread'], 'Thread holes (or bosses) with a thread mill on a helix, one turn a pitch, the thread from the library.'],
  ['cam.bore', 'bore', ['bore', 'helical bore', 'circular pocket'], 'Open holes bigger than the tool with a helix down and a full circle at the bottom.'],
  ['cam.chamfer', 'chamfer', ['chamfer', 'deburr', 'edge break'], 'Chamfer hole edges, the outside top edge or picked edges with a chamfer mill: the width and how far its point goes under.'],
  ['cam.drill', 'drill', ['drill', 'peck', 'tap', 'spot', 'canned cycle', 'g81', 'g83', 'g84'], 'Drill, spot, peck, chip break, tap or bore holes found by their diameter (or picked), in a short order, as canned cycles.'],
  ['cam.adaptive3d', 'adaptive3d', ['3d adaptive', 'roughing', 'hsm'], 'Rough the whole model level by level with constant engagement: the stock cleared down to the model plus the stock to leave.'],
  ['cam.pocket3d', 'pocket3d', ['3d pocket', 'roughing', 'offset clearing'], 'Rough the whole model level by level in offset rings.'],
  ['cam.parallel', 'parallel', ['raster', 'zigzag', 'finishing', '3d finish'], 'Finish the model\'s surface in parallel passes, the tool dropped onto it along each.'],
  ['cam.contour3d', 'contour3d', ['waterline', 'z level', 'steep finishing'], 'Finish the steep walls level by level along the model (waterlines).'],
  ['cam.scallop', 'scallop', ['scallop', 'constant stepover', 'offset finishing'], 'Finish the model in rings a constant step apart measured along its surface.'],
];
const TURN_DEFS = [
  ['cam.tface', 'tface', ['face', 'lathe face'], 'Face the bar\'s front down to the part\'s front face.'],
  ['cam.trough', 'trough', ['rough turn', 'od rough', 'profile roughing'], 'Rough the outside diameter along the part in depths of cut, then one pass along the profile, leaving the finishing stock.'],
  ['cam.tfinish', 'tfinish', ['finish turn', 'od finish', 'profile finishing'], 'Finish the front face and the profile in one pass with the finishing insert (its nose radius allowed for).'],
  ['cam.tgroove', 'tgroove', ['groove', 'grooving', 'od groove'], 'Plunge the grooves the turning inserts cannot reach and finish their walls and floor.'],
  ['cam.tthread', 'tthread', ['thread', 'single point', 'g76'], 'Single point a thread on the outside: passes of equal chip area down the flank, written as a threading cycle.'],
  ['cam.tdrill', 'tdrill', ['drill', 'center drill', 'on center', 'peck'], 'Drill on the spindle\'s axis, with pecks.'],
  ['cam.tpart', 'tpart', ['part off', 'cut off', 'parting'], 'Cut the part off the bar at its back face.'],
];
// an operation's command runs whenever MANUFACTURE is shown: with no setup of its kind it says what to make first
const opCmd = ([id, type, words, tip]) => sdlg(OpCmd, id, OP_WORDS[type], OP_ICON[type], { def: { opType: type }, words, tip });

export const CAM_COMMANDS = [
  scmd('cam.open', 'Manufacture', 'cam', (app) => app.setWorkspace(CAM), { context: 'any', enabled: () => true, hidden: true }),
  sdlg(SetupCmd, 'cam.setup', 'Setup', 'cam-setup', { def: { kind: 'mill' }, words: ['new setup', 'wcs', 'work offset', 'stock', 'g54', 'fixture'], tip: 'A milling setup: the machine, the model and the fixtures, the stock round it and where the program\'s zero (WCS) sits.' }),
  sdlg(SetupCmd, 'cam.setupTurn', 'Turning Setup', 'cam-turn-setup', { def: { kind: 'turn' }, words: ['lathe setup', 'turning', 'bar stock', 'chuck'], tip: 'A turning setup: the lathe, the part on the spindle\'s axis, the bar it is turned from and the program\'s zero on its front face.' }),
  sdlg(SetupCmd, 'cam.editSetup', 'Edit Setup', 'edit', { hidden: true, enabled: hasSetup, tip: 'The setup\'s machine, WCS, model, fixtures, stock and program.' }),
  ...MILL_DEFS.map(opCmd),
  ...TURN_DEFS.map(opCmd),
  sdlg(OpCmd, 'cam.editOp', 'Edit Operation', 'edit', { hidden: true, enabled: hasOps, tip: 'The operation\'s tool, geometry, heights, passes and linking.' }),
  scmd('cam.generate', 'Generate', 'cam-generate', async (app, args) => {
    const s = setupFor(app, args);
    if (!s) { toast('No setup to generate', 'info'); return; }
    if (!s.ops.length) { toast(`${s.name} has no operations yet`, 'info'); return; }
    if (!args?.quiet) toast('Generating…', 'info', 1500);
    const res = await tryRun(() => generate(app, s.id, { ops: args?.ops || null, force: !!args?.force || !!args?.ops }));
    if (!res) return;
    const bad = res.filter((r) => r.error), warn = res.filter((r) => r.result?.warnings?.length);
    if (bad.length) toast(`${bad[0].op.name}: ${bad[0].error}`, 'warn', 6000);
    else if (!args?.quiet) toast(`${res.length} toolpath${res.length === 1 ? '' : 's'} generated${warn.length ? `: ${warn[0].op.name} - ${warn[0].result.warnings[0]}` : ''}`, warn.length ? 'warn' : 'ok', warn.length ? 6000 : 2500);
  }, { enabled: hasOps, words: ['regenerate', 'calculate toolpath', 'compute'], tip: 'Work out the toolpaths of the setup (or of the operations picked) that are not up to date (Ctrl+G).' }),
  scmd('cam.simulate', 'Simulate', 'cam-simulate', async (app, args) => {
    const s = setupFor(app, args);
    if (!s) { toast('No setup to simulate', 'info'); return; }
    toast('Generating…', 'info', 1200);
    await tryRun(() => ws(app).simulate(s.id, args?.ops || null));
  }, { enabled: hasOps, words: ['simulation', 'stock removal', 'verify', 'collisions', 'backplot', 'cycle time'], tip: 'Play the program on the stock with the tool and its holder: the stock cut away, collisions and rapids into the stock listed, the cycle time, and the stock left measured against the model.' }),
  sdlg(PostCmd, 'cam.post', 'Post Process', 'cam-post', { enabled: hasOps, words: ['g-code', 'gcode', 'nc', 'program', 'post processor', 'fanuc', 'haas', 'linuxcnc', 'grbl'], tip: 'Write the setup\'s program for its machine\'s control (inch, its program number, tool changes, the work offset, arcs, canned cycles), checked on the stock before it is saved.' }),
  scmd('cam.sheet', 'Setup Sheet', 'cam-sheet', async (app, args) => {
    const s = setupFor(app, args);
    if (!s) { toast('No setup for a setup sheet', 'info'); return; }
    let job;
    try { job = await setupSheetJob(app, s.id); } catch (e) { toast(e.message, 'info', 5000); return; }
    try { const path = await printJob(job); if (path) toast(`PDF saved: ${path}`, 'ok'); } catch (e) { toast(`Print failed: ${e.message || e}`, 'error'); }
  }, { enabled: hasOps, words: ['pdf', 'print', 'tool list', 'job sheet', 'operator sheet'], tip: 'A PDF for the machinist: the setup, stock and WCS (a top view), every tool and every operation with its speeds, feeds and time.' }),
  sdlg(ToolLibraryCmd, 'cam.tools', 'Tool Library', 'cam-tools', { enabled: inCam, words: ['tools', 'end mill', 'drill', 'insert', 'feeds and speeds', 'sfm', 'chip load', 'holder'], tip: 'The sample tools and My Tools (kept on this PC): sizes, holders, stickout, and feeds and speeds per material.' }),
];

const ACTIONS = { label: 'ACTIONS', buttons: ['cam.generate', 'cam.simulate', 'cam.post'], menu: ['cam.generate', 'cam.simulate', 'cam.post', 'cam.sheet'] };
const MANAGE = { label: 'MANAGE', buttons: ['cam.tools'], menu: ['cam.tools', 'cam.sheet'] };
export const CAM_WORKSPACE = {
  label: 'MANUFACTURE', icon: 'cam',
  pins: ['cam.setup', 'cam.adaptive2d', 'cam.contour2d', 'cam.drill', 'cam.simulate', 'cam.post'],
  tabs: [
    {
      id: MILL_TAB, label: 'MILLING', groups: [
        { label: 'SETUP', buttons: ['cam.setup'], menu: ['cam.setup', 'cam.setupTurn'] },
        { label: '2D', buttons: ['cam.face', 'cam.adaptive2d', 'cam.pocket2d', 'cam.contour2d'], menu: ['cam.face', 'cam.adaptive2d', 'cam.pocket2d', 'cam.contour2d', 'cam.slot', 'cam.trace', 'cam.thread', 'cam.bore', 'cam.chamfer'] },
        { label: '3D', buttons: ['cam.adaptive3d', 'cam.parallel'], menu: ['cam.adaptive3d', 'cam.pocket3d', 'cam.parallel', 'cam.contour3d', 'cam.scallop'] },
        { label: 'DRILLING', buttons: ['cam.drill'], menu: ['cam.drill'] },
        ACTIONS, MANAGE,
      ],
    },
    {
      id: TURN_TAB, label: 'TURNING', groups: [
        { label: 'SETUP', buttons: ['cam.setupTurn'], menu: ['cam.setupTurn', 'cam.setup'] },
        { label: 'TURNING', buttons: ['cam.tface', 'cam.trough', 'cam.tfinish', 'cam.tgroove'], menu: ['cam.tface', 'cam.trough', 'cam.tfinish', 'cam.tgroove', 'cam.tthread', 'cam.tdrill', 'cam.tpart'] },
        { label: 'THREAD AND PART', buttons: ['cam.tthread', 'cam.tdrill', 'cam.tpart'], menu: ['cam.tthread', 'cam.tdrill', 'cam.tpart'] },
        ACTIONS, MANAGE,
      ],
    },
  ],
};

export const CAM_RING = {
  ring: ['repeat', 'cam.generate', 'cam.simulate', 'undo', 'redo', 'cam.post', 'cam.setup', 'cam.drill'],
  list: ['cam.setup', 'cam.setupTurn', '-', 'cam.adaptive2d', 'cam.pocket2d', 'cam.contour2d', 'cam.drill', '-', 'cam.generate', 'cam.simulate', 'cam.post', 'cam.sheet', 'cam.tools'],
};

export function registerCamTools(app) {
  app.register(CAM_COMMANDS);
  // MANUFACTURE comes right after PRINT in the workspace menu (0.117.0: CUT, PRINT, MANUFACTURE; after CUT when there is
  // no PRINT, after SHOP when there is no CUT)
  const keys = Object.keys(WORKSPACES);
  const after = keys.includes('printing') ? 'printing' : keys.includes('cutting') ? 'cutting' : keys.includes('shop') ? 'shop' : 'design';
  const entries = Object.entries(WORKSPACES).filter(([k]) => k !== CAM);
  for (const k of Object.keys(WORKSPACES)) delete WORKSPACES[k];
  for (const [k, v] of entries) {
    WORKSPACES[k] = v;
    if (k === after) WORKSPACES[CAM] = CAM_WORKSPACE;
  }
  if (!WORKSPACES[CAM]) WORKSPACES[CAM] = CAM_WORKSPACE;
  app.markingRings = app.markingRings || {};
  app.markingRings[`ws:${CAM}`] = CAM_RING;
  app.camWs = new CamWorkspace(app);
  (app.workspaceViews ||= {})[CAM] = app.camWs;
}
