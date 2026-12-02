// CUT workspace toolset (0.116.0): registers the workspace — NEST (PARTS, SHEETS, NEST, ARRANGE, DISPLAY) and PROGRAM
// (MACHINE, PROGRAMS, CHECK, EXPORT, STOCK) — its commands, the marking menu ring and the workspace view (workspace.js).
// CUT sits right after SHOP in the workspace menu: SHOP plays the shop's machines, CUT makes what the cutting tables
// cut (its own canvas of nested sheets, its own document data, as SIMULATION has its study).
import { WORKSPACES } from '../commands/index.js';
import { toast } from '../ui/dom.js';
import { CutWorkspace, CUT, NEST_TAB, PROGRAM_TAB } from './workspace.js';
import { PartsCmd, NestCmd, StockCmd, MachinesCmd, RemnantsCmd } from './cmds.js';
import { runNest, writePrograms, exportDxfs, reportFor, labelsFor, printJob, toolpathCheck, bendSequence } from './actions.js';
import { nestsOf, partsOf } from './doc.js';

const inCut = (app) => app.workspace === CUT;
const ws = (app) => app.cutWs;
const hasNests = (app) => inCut(app) && nestsOf(app.doc.data).length > 0;
const onNest = (app) => inCut(app) && ws(app)?.show === 'nest' && !ws(app)?.preview;
const scmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: CUT, enabled: inCut, noRepeat: true, run, ...extra });
/** A dialog command (its class gets the def and what the caller hands over: { edit: a part's id }, { nests }). */
const sdlg = (Cls, id, label, icon, extra = {}) => scmd(id, label, icon, async (app, args) => {
  if (!inCut(app)) await app.setWorkspace(CUT);
  const c = new Cls(app, { id, label, icon, ...extra.def });
  c.args = args || null;
  await c.start();
}, extra);
/** Run a step that may refuse: its words as a toast. */
const tryRun = async (fn) => { try { return await fn(); } catch (e) { toast(e.message || String(e), 'warn', 5000); return null; } };
// a program or a DXF that could not be written: "Export failed: <why>", as the family's file exports say
const tryExport = async (fn) => { try { return await fn(); } catch (e) { if (e?.exportFailed) toast(`Export failed: ${e.message || e}`, 'error', 6000); else toast(e?.message || String(e), 'warn', 5000); return null; } };

/** The picked sheet in the browser / canvas, else the nest's first. */
function sheetOf(app, args) {
  const w = ws(app);
  if (args?.nest !== undefined) return { nest: args.nest, sheet: args.sheet ?? 0 };
  const p = w.picked[0];
  if (p) return { nest: p.nestId, sheet: p.k };
  const n = w.currentNest();
  return n ? { nest: n.id, sheet: 0 } : null;
}

export const CUT_COMMANDS = [
  scmd('cut.open', 'Cut', 'cut', (app) => app.setWorkspace(CUT), { context: 'any', enabled: () => true, hidden: true }),
  // PARTS
  sdlg(PartsCmd, 'cut.addParts', 'Add Parts', 'cut-add', { words: ['nest parts', 'part list', 'flat pattern', 'plate', 'dxf', 'profile', 'cut list'], tip: 'Add parts to cut: sheet metal bodies (their flat patterns), flat plates (by a face), sketch profiles or DXF files, with quantity, material and thickness, rotation rule and priority. A part keeps its link to the design.' }),
  sdlg(PartsCmd, 'cut.editPart', 'Part Properties', 'edit', { hidden: true, tip: 'A part\'s name, quantity, material, thickness, rotation rule and priority.' }),
  scmd('cut.bend', 'Bend Sequence', 'shop-bend', async (app, args) => {
    const w = ws(app);
    const id = args?.part || w.pickedItems()[0]?.q.id || partsOf(app.doc.data).find((p) => p.src?.kind === 'flat')?.id;
    if (!id) { toast('No sheet metal part in the list: its flat pattern has the bends', 'info'); return; }
    await tryRun(() => bendSequence(app, id));
  }, { words: ['brake', 'press brake', 'bend order'], tip: 'The press brake\'s bend sequence of the picked sheet metal part (SHOP > FORM > BRAKE): the order, the back gauge, the tons.' }),
  // SHEETS
  sdlg(StockCmd, 'cut.stock', 'Stock Library', 'cut-stock', { words: ['sheets', 'sheet sizes', 'inventory', 'on hand', 'coil', 'remnants', '4x8', '4x10', '5x10'], tip: 'The sheet sizes on hand per material and thickness (48" x 96", 48" x 120", 60" x 120", coil 60" wide), and the remnants kept from earlier nests.' }),
  sdlg(RemnantsCmd, 'cut.remnants', 'Keep Remnants', 'cut-remnant', { enabled: hasNests, words: ['offcut', 'drop', 'scrap', 'leftover sheet'], tip: 'Keep each nested sheet\'s offcut in the stock library (a rectangle past the parts, or the shape they leave) and take the sheets used off the stock on hand.' }),
  // NEST
  sdlg(NestCmd, 'cut.nest', 'Nest', 'cut-nest', { words: ['nesting', 'arrange', 'true shape', 'utilization', 'sheet layout'], tip: 'Nest the parts on sheets: one nest per material and thickness, true shape, with the part gap, edge margin and rotation step; previewed while the dialog is open.' }),
  scmd('cut.renest', 'Nest Again', 'cut-renest', async (app, args) => {
    const w = ws(app);
    const keys = args?.keys || nestsOf(app.doc.data).filter((n) => w.staleOf(n)).map((n) => n.key);
    if (!keys.length && !partsOf(app.doc.data).length) { toast('No parts to nest', 'info'); return; }
    toast('Nesting…', 'info', 1500);
    const recs = await tryRun(() => runNest(app, { keys: keys.length ? keys : null }));
    if (recs) toast(`Nested again: ${recs.reduce((t, r) => t + r.sheets.length, 0)} sheets`, 'ok', 2500);
  }, { enabled: hasNests, words: ['re-nest', 'renest', 'update nest'], tip: 'Nest the out-of-date nests again (every nest when none is out of date), with their settings.' }),
  // ARRANGE (the nest picture)
  scmd('cut.rotate', 'Rotate Part', 'cut-rotate', (app) => ws(app).rotatePicked(1), { enabled: onNest, key: 'r', words: ['turn part'], tip: 'Turn the picked part on its sheet by the nest\'s rotation step (R; Shift+R turns it back), if its rotation rule allows and it stays clear.' }),
  scmd('cut.swap', 'Swap Parts', 'cut-swap', (app) => ws(app).swapPicked(), { enabled: onNest, words: ['exchange parts'], tip: 'Swap the two picked parts: each goes where the other is (Shift+click picks the second).' }),
  // DISPLAY
  scmd('cut.showNest', 'Nest View', 'cut-sheet', (app) => ws(app).setShow('nest'), { on: (app) => inCut(app) && ws(app)?.show === 'nest', tip: 'The nested sheets, from above: drag a part to move it, R turns it.' }),
  scmd('cut.showDesign', 'Design View', 'cut-design', (app) => ws(app).setShow('design'), { on: (app) => inCut(app) && ws(app)?.show === 'design', tip: 'The design, to see and pick what is cut.' }),
  // PROGRAM tab
  sdlg(MachinesCmd, 'cut.machines', 'Cut Machines', 'cut-machine', { words: ['plasma', 'laser', 'feed', 'feeds', 'lead in', 'lead out', 'post'], tip: 'The cutting tables: the plasma (5\' x 10\') and the laser (5\' x 20\', not set up yet): feeds per material and thickness, lead-ins and lead-outs.' }),
  scmd('cut.programs', 'Write Programs', 'shop-program', async (app, args) => {
    const r = await tryExport(() => writePrograms(app, { nests: args?.nests || null }));
    if (r?.files.length) toast(`${r.files.length} program${r.files.length === 1 ? '' : 's'} saved: ${r.files[0]}${r.files.length > 1 ? ' …' : ''}${r.leftOut ? `. ${r.leftOut.join('. ')}` : ''}`, r.leftOut ? 'warn' : 'ok', r.leftOut ? 8000 : 5000);
  }, { enabled: hasNests, words: ['cnc', 'g-code', 'gcode', 'nc', 'post', 'program'], tip: 'Write each sheet\'s cutting program (.cnc) for its machine into a folder.' }),
  scmd('cut.toolpath', 'Toolpath Check', 'shop-toolpath', async (app, args) => {
    const s = sheetOf(app, args);
    if (!s) { toast('Nothing is nested yet: Nest first', 'info'); return; }
    await tryRun(() => toolpathCheck(app, s.nest, s.sheet));
  }, { enabled: hasNests, words: ['simulate', 'play program', 'check program'], tip: 'Play the picked sheet\'s program on the table in SHOP\'s Toolpath Check (holes first, rapids, open cuts, time).' }),
  scmd('cut.exportDxf', 'Export Nest DXF', 'export-dxf', async (app, args) => {
    const r = await tryExport(() => exportDxfs(app, { nests: args?.nests || null, sheets: args?.sheets || null }));
    if (r?.files.length) toast(`Nest DXF saved: ${r.files[0]}${r.files.length > 1 ? ` (and ${r.files.length - 1} more)` : ''}`, 'ok', 5000);
  }, { enabled: hasNests, words: ['dxf', 'nest drawing'], tip: 'A DXF of each nested sheet: the sheet, every cut with its arcs, the parts\' names.' }),
  scmd('cut.report', 'Sheet Report', 'cut-report', async (app, args) => {
    let job;
    try { job = reportFor(app, { nests: args?.nests || null }); } catch (e) { toast(e.message, 'info'); return; }
    try { const path = await printJob(job); if (path) toast(`PDF saved: ${path}`, 'ok'); } catch (e) { toast(`Print failed: ${e.message || e}`, 'error'); }
  }, { enabled: hasNests, words: ['pdf', 'print', 'nest report', 'sheet picture'], tip: 'A page per sheet: its picture with the parts numbered, the parts and counts, utilization, material, size and the program\'s name.' }),
  scmd('cut.labels', 'Part Labels', 'cut-label', async (app, args) => {
    let job;
    try { job = labelsFor(app, { nests: args?.nests || null }); } catch (e) { toast(e.message, 'info'); return; }
    try { const path = await printJob(job); if (path) toast(`PDF saved: ${path}`, 'ok'); } catch (e) { toast(`Print failed: ${e.message || e}`, 'error'); }
  }, { enabled: hasNests, words: ['labels', 'stickers', 'tags', 'print labels'], tip: 'A label for every part cut (its name, the job, quantity, material and sheet) on letter label sheets, 30 a page.' }),
];

export const CUT_WORKSPACE = {
  label: 'CUT', icon: 'cut',
  pins: ['cut.addParts', 'cut.nest', 'cut.stock', 'cut.programs', 'cut.toolpath', 'cut.report'],
  tabs: [
    {
      id: NEST_TAB, label: 'NEST', groups: [
        { label: 'PARTS', buttons: ['cut.addParts', 'cut.bend'], menu: ['cut.addParts', 'cut.bend'] },
        { label: 'SHEETS', buttons: ['cut.stock'], menu: ['cut.stock', 'cut.remnants'] },
        { label: 'NEST', buttons: ['cut.nest', 'cut.renest'], menu: ['cut.nest', 'cut.renest'] },
        { label: 'ARRANGE', buttons: ['cut.rotate', 'cut.swap'], menu: ['cut.rotate', 'cut.swap'] },
        { label: 'DISPLAY', buttons: ['cut.showNest', 'cut.showDesign'], menu: ['cut.showNest', 'cut.showDesign'] },
      ],
    },
    {
      id: PROGRAM_TAB, label: 'PROGRAM', groups: [
        { label: 'MACHINE', buttons: ['cut.machines'], menu: ['cut.machines'] },
        { label: 'PROGRAMS', buttons: ['cut.programs', 'cut.toolpath'], menu: ['cut.programs', 'cut.toolpath'] },
        { label: 'EXPORT', buttons: ['cut.exportDxf', 'cut.report', 'cut.labels'], menu: ['cut.exportDxf', 'cut.report', 'cut.labels'] },
        { label: 'STOCK', buttons: ['cut.remnants'], menu: ['cut.remnants', 'cut.stock'] },
      ],
    },
  ],
};

export const CUT_RING = {
  ring: ['repeat', 'cut.rotate', 'cut.swap', 'undo', 'redo', 'cut.nest', 'cut.addParts', 'cut.toolpath'],
  list: ['cut.addParts', 'cut.stock', 'cut.nest', 'cut.renest', '-', 'cut.programs', 'cut.exportDxf', 'cut.report', 'cut.labels', '-', 'cut.showNest', 'cut.showDesign'],
};

export function registerCutTools(app) {
  app.register(CUT_COMMANDS);
  // CUT comes right after SHOP in the workspace menu
  const after = Object.keys(WORKSPACES).includes('shop') ? 'shop' : 'design';
  const entries = Object.entries(WORKSPACES).filter(([k]) => k !== CUT);
  for (const k of Object.keys(WORKSPACES)) delete WORKSPACES[k];
  for (const [k, v] of entries) {
    WORKSPACES[k] = v;
    if (k === after) WORKSPACES[CUT] = CUT_WORKSPACE;
  }
  if (!WORKSPACES[CUT]) WORKSPACES[CUT] = CUT_WORKSPACE;
  app.markingRings = app.markingRings || {};
  app.markingRings[`ws:${CUT}`] = CUT_RING;
  app.cutWs = new CutWorkspace(app);
  (app.workspaceViews ||= {})[CUT] = app.cutWs;
}

