// (c120m) The PRINT workspace: the design's parts printed on an FFF printer. Its own workspace after CUT (as CUT is for
// the cutting tables, PRINT is for the printers: its own canvas - the bed with the parts on it, then the sliced layers
// - and its own document data, the way the slicer-side of an additive setup works), with two tabs:
//   SETUP  PRINTER (Print Settings, Printer Profiles, Material Profiles), PARTS (Add Parts), ORIENT (Orientation),
//          SUPPORTS, ARRANGE, CHECK (Check, Split for Bed), DISPLAY (Plate View, Design View)
//   PRINT  SLICE (Slice), EXPORT (Export G-code, Export 3MF Project)
import { WORKSPACES } from '../commands/index.js';
import { toast } from '../ui/dom.js';
import { PrintWorkspace, SETUP_TAB, PRINT_TAB } from './workspace.js';
import { PRINT, printOf } from './doc.js';
import { PrintSettingsCmd, AddPartsCmd, OrientCmd, SupportsCmd, ArrangeCmd, PrinterProfilesCmd, MaterialProfilesCmd, SplitForBedCmd } from './cmds.js';
import { exportGcode, export3mf, checks } from './actions.js';
import { timeWords } from './gcode.js';

const inPrint = (app) => app.workspace === PRINT;
const ws = (app) => app.printWs;
const hasParts = (app) => inPrint(app) && printOf(app.doc.data).parts.length > 0;
const scmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: PRINT, enabled: inPrint, noRepeat: true, run, ...extra });
const sdlg = (Cls, id, label, icon, extra = {}) => scmd(id, label, icon, async (app, args) => {
  if (!inPrint(app)) await app.setWorkspace(PRINT);
  if (ws(app).show !== 'plate' && Cls !== AddPartsCmd) await ws(app).setShow('plate');
  const c = new Cls(app, { id, label, icon });
  c.args = args || null;
  await c.start();
}, extra);
const tryExport = async (fn) => { try { return await fn(); } catch (e) { toast(e.userInput ? e.message : `Export failed: ${e.message || e}`, e.userInput ? 'warn' : 'error', 6000); return null; } };

export const PRINT_COMMANDS = [
  scmd('print.open', 'Print', 'print', (app) => app.setWorkspace(PRINT), { context: 'any', enabled: () => true, hidden: true }),
  sdlg(PrintSettingsCmd, 'print.settings', 'Print Settings', 'print-printer', { words: ['printer', 'material', 'layer height', 'walls', 'perimeters', 'infill', 'gyroid', 'skirt', 'brim', 'filament', 'pla', 'petg', 'abs', 'asa'], tip: 'The printer and the material for the design, and how it is printed: layer height, walls, top and bottom layers, infill density and pattern, skirt or brim.' }),
  sdlg(PrinterProfilesCmd, 'print.printers', 'Printer Profiles', 'print-printer', { words: ['bed size', 'build volume', 'nozzle', 'start gcode', 'end gcode', 'print_start', 'print_end', 'klipper', 'acceleration'], tip: 'The printers: bed and build height, nozzle, speeds and acceleration, retraction, and the start and end G-code (the printer\'s own macros). Yours are kept in Preferences.' }),
  sdlg(MaterialProfilesCmd, 'print.materials', 'Material Profiles', 'print-material', { words: ['temperature', 'filament', 'fan', 'cooling', 'retraction', 'speed', 'density', 'cost per kg'], tip: 'The materials: nozzle and bed temperatures, fan, speeds, flow, retraction, density and cost. Yours are kept in Preferences.' }),
  sdlg(AddPartsCmd, 'print.addParts', 'Add Parts', 'print-add', { words: ['print bodies', 'plate', 'add to plate'], tip: 'Put bodies on the plate (solids at a fine refinement, mesh bodies as they are); they are arranged on the bed.' }),
  sdlg(OrientCmd, 'print.orient', 'Orientation', 'print-orient', { enabled: hasParts, words: ['orient', 'lay flat', 'rotate part', 'automatic orientation', 'least support'], tip: 'Turn the parts for printing: Automatic picks the way with the least support (or the lowest, or a balance), Manual turns them about X, Y and Z.' }),
  sdlg(SupportsCmd, 'print.supports', 'Supports', 'print-tree', { enabled: hasParts, words: ['support', 'tree support', 'overhang', 'build plate only', 'bar supports'], tip: 'Supports under faces that overhang past an angle: Tree or Bar, Build Plate Only, density and the gap under the part. The faces that get supports light up while the dialog is open.' }),
  sdlg(ArrangeCmd, 'print.arrange', 'Arrange', 'print-arrange', { enabled: hasParts, words: ['pack', 'nest parts', 'plates', 'spacing', 'auto arrange'], tip: 'Pack the parts on the bed with spacing and an edge margin, turned in steps; as many plates as they need.' }),
  scmd('print.check', 'Check', 'print-check', async (app) => {
    const found = await checks(app, ws(app).stale ? null : ws(app).sliced);
    ws(app).found = found; ws(app).showPanel();
    const bad = found.filter((c) => c.sev === 'error' || c.sev === 'warn').length;
    toast(bad ? `${bad} thing${bad === 1 ? '' : 's'} to look at: see the PRINT panel` : 'The plate is ready to print', bad ? 'warn' : 'ok', 3500);
  }, { enabled: hasParts, words: ['printability', 'thin walls', 'overhangs', 'too big', 'closed mesh'], tip: 'Check the plate: open meshes, parts off the bed or bigger than it, overhangs with supports off, and (once sliced) walls thinner than the nozzle.' }),
  sdlg(SplitForBedCmd, 'print.split', 'Split for Bed', 'print-split', { enabled: hasParts, words: ['too big', 'cut in half', 'dowel pins', 'large part', 'split part'], tip: 'Cut a mesh body bigger than the bed in two (a Plane Cut step) with dowel pin pockets in both halves, and put the halves and pins on the plates.' }),
  scmd('print.showPlate', 'Plate View', 'print', (app) => ws(app).setShow('plate'), { on: (app) => inPrint(app) && ws(app)?.show === 'plate', tip: 'The bed with the plate\'s parts, and its layers once sliced.' }),
  scmd('print.showDesign', 'Design View', 'cut-design', (app) => ws(app).setShow('design'), { on: (app) => inPrint(app) && ws(app)?.show === 'design', tip: 'The design, to see and pick what is printed.' }),
  scmd('print.slice', 'Slice', 'print-slice', async (app) => {
    const w = ws(app);
    if (w.show !== 'plate') await w.setShow('plate');
    try {
      const r = await w.runSlice();
      if (r) toast(`Sliced: ${r.slice.layers.length} layers, ${timeWords(r.gcode.stats.timeS)}, ${r.gcode.stats.grams.toFixed(1)} g`, r.gcode.stats.ok ? 'ok' : 'warn', 4000);
    } catch (e) { toast(e.message || String(e), 'warn', 6000); }
  }, { enabled: hasParts, words: ['slicer', 'layers', 'toolpath', 'preview layers', 'estimate', 'print time', 'filament used'], tip: 'Slice the plate: walls, top and bottom, infill, supports and the skirt or brim, layer by layer; the time, filament, weight and cost, and the G-code checked.' }),
  scmd('print.gcode', 'Export G-code', 'print-gcode', async (app) => {
    const r = await tryExport(() => exportGcode(app, { sliced: ws(app).sliced }));
    if (r) { ws(app).sliced = r.sliced; ws(app).refresh(); toast(`G-code saved: ${r.path}`, 'ok', 4000); }
  }, { enabled: hasParts, words: ['gcode', 'g-code', 'print file', 'klipper', 'send to printer'], tip: 'Write the plate\'s G-code for the printer (sliced first when out of date); it is checked before it is written.' }),
  scmd('print.3mf', 'Export 3MF Project', 'print-3mf', async (app) => {
    const p = await tryExport(() => export3mf(app));
    if (p) toast(`3MF project saved: ${p}`, 'ok', 4000);
  }, { enabled: hasParts, words: ['3mf', 'slicer project', 'other slicer', 'plate file'], tip: 'Write the plate as a 3MF project for another slicer: the parts placed and turned as on the plate, with the printer, material and settings.' }),
];

export const PRINT_WORKSPACE = {
  label: 'PRINT', icon: 'print-ws',
  pins: ['print.addParts', 'print.orient', 'print.supports', 'print.arrange', 'print.slice', 'print.gcode'],
  tabs: [
    {
      id: SETUP_TAB, label: 'SETUP', groups: [
        { label: 'PRINTER', buttons: ['print.settings'], menu: ['print.settings', 'print.printers', 'print.materials'] },
        { label: 'PARTS', buttons: ['print.addParts'], menu: ['print.addParts'] },
        { label: 'ORIENT', buttons: ['print.orient'], menu: ['print.orient'] },
        { label: 'SUPPORTS', buttons: ['print.supports'], menu: ['print.supports'] },
        { label: 'ARRANGE', buttons: ['print.arrange'], menu: ['print.arrange'] },
        { label: 'CHECK', buttons: ['print.check', 'print.split'], menu: ['print.check', 'print.split'] },
        { label: 'DISPLAY', buttons: ['print.showPlate', 'print.showDesign'], menu: ['print.showPlate', 'print.showDesign'] },
      ],
    },
    {
      id: PRINT_TAB, label: 'PRINT', groups: [
        { label: 'SLICE', buttons: ['print.slice'], menu: ['print.slice'] },
        { label: 'EXPORT', buttons: ['print.gcode', 'print.3mf'], menu: ['print.gcode', 'print.3mf'] },
      ],
    },
  ],
};

export const PRINT_RING = {
  ring: ['repeat', 'print.orient', 'print.arrange', 'undo', 'redo', 'print.slice', 'print.addParts', 'print.supports'],
  list: ['print.settings', 'print.addParts', 'print.orient', 'print.supports', 'print.arrange', '-', 'print.check', 'print.split', '-', 'print.slice', 'print.gcode', 'print.3mf', '-', 'print.showPlate', 'print.showDesign'],
};

export function registerPrintTools(app) {
  app.register(PRINT_COMMANDS);
  // PRINT comes right after CUT in the workspace menu (after SHOP when there is no CUT)
  const after = Object.keys(WORKSPACES).includes('cutting') ? 'cutting' : Object.keys(WORKSPACES).includes('shop') ? 'shop' : 'design';
  const entries = Object.entries(WORKSPACES).filter(([k]) => k !== PRINT);
  for (const k of Object.keys(WORKSPACES)) delete WORKSPACES[k];
  for (const [k, v] of entries) {
    WORKSPACES[k] = v;
    if (k === after) WORKSPACES[PRINT] = PRINT_WORKSPACE;
  }
  if (!WORKSPACES[PRINT]) WORKSPACES[PRINT] = PRINT_WORKSPACE;
  app.markingRings = app.markingRings || {};
  app.markingRings[`ws:${PRINT}`] = PRINT_RING;
  app.printWs = new PrintWorkspace(app);
  (app.workspaceViews ||= {})[PRINT] = app.printWs;
}
