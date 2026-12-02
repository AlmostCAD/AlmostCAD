// SHOP workspace toolset: registers the workspace (FLOOR / CUT / FORM / ASSEMBLE / SETTINGS), its commands, the
// marking menu ring and the workspace view (workspace.js) the App routes the canvas, keys, browser and Undo to.
import { WORKSPACES } from '../commands/index.js';
import { showMenu, toast } from '../ui/dom.js';
import { menuItems } from '../ui/shell.js';
import { host } from '../io/host.js';
import { openPreferences } from '../ui/prefs.js';
import { MACHINES } from './models.js';
import { ShopWorkspace } from './workspace.js';
import { SIMS, MACHINE_ICON } from './sims/index.js';
import { machineFor } from './flow.js';
import { nestOfBody, toolpathCheck } from '../cut/actions.js'; // 0.116.0 c116n: Cut the Piece plays a CUT nest's program

const SHOP = 'shop';
const inShop = (app) => app.workspace === SHOP;
const ws = (app) => app.shopWs;
const scmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: SHOP, enabled: inShop, noRepeat: true, run, ...extra });

/**
 * The machine a simulation runs on: the one picked when it plays that simulation, else the first one on the floor
 * that does (a laser when the shop's main cutting machine is the laser ...). null (and a message) when none stands
 * on the floor.
 */
function machineForSim(app, simId, prefer = null) {
  const w = ws(app);
  const Sim = SIMS[simId];
  if (!Sim) return null;
  const picked = w.layout.machines.find((m) => m.id === w.sel);
  if (picked && !picked.hidden && Sim.types.includes(picked.type)) return picked.id;
  for (const t of prefer ? [prefer, ...Sim.types] : Sim.types) {
    const id = machineFor(w.layout, t);
    if (id) return id;
  }
  toast(Sim.types[0] ? w.missingWords(Sim.types[0]).long : 'No machine on the floor for it — add one first (FLOOR > Add Machine)', 'warn');
  return null;
}

/** Open a simulation from the ribbon: on the machine for it, with the job's piece when its route goes there. */
async function runSim(app, simId, opts = {}, type = null) {
  if (!inShop(app)) await app.setWorkspace(SHOP);
  const w = ws(app);
  const Sim = SIMS[simId];
  if (!Sim) return;
  const piece = w.piece;
  const step = piece?.route.find((s) => (type ? s.machine === type : Sim.types.includes(s.machine)));
  const id = type ? (machineFor(w.layout, type) || noMachine(w, type)) : machineForSim(app, simId, step?.machine);
  if (!id) return;
  // the bar's piece goes along (the simulation takes what it can use of it); a program opened from a file stands alone
  const mType = w.layout.machines.find((m) => m.id === id)?.type;
  await w.openSim(simId, id, { ...(opts.file ? {} : w.pieceOpts(mType)), ...opts });
}

function noMachine(w, type) {
  toast(w.missingWords(type).long, 'warn');
  return null;
}

/** A simulation command: plays its machine (see runSim); `type` = one kind of machine of a simulation that plays several. */
const simCmd = (id, simId, label, icon, tip, type = null) => scmd(id, label, icon, (app) => runSim(app, simId, {}, type), { tip });

export const SHOP_COMMANDS = [
  scmd('shop.open', 'Shop Floor', 'shop', (app) => app.setWorkspace(SHOP), { context: 'any', enabled: () => true, hidden: true }),
  scmd('shop.add', 'Add Machine', 'shop-add', (app) => {
    const b = app.ui.toolbar.querySelector('[data-cmd="shop.add"]');
    showMenu(menuItems(app, MACHINES.map((m) => `shop.add.${m.type}`)), b ? { anchor: b } : app.pointerClient());
  }, { tip: 'Put a machine on the floor: it goes where there is room; drag it where it belongs.', submenu: MACHINES.map((m) => `shop.add.${m.type}`) }),
  ...MACHINES.map((m) => scmd(`shop.add.${m.type}`, m.label, MACHINE_ICON[m.type], (app) => ws(app).addMachine(m.type), { hidden: true })),
  scmd('shop.simulate', 'Simulate', 'shop-run', (app) => {
    const w = ws(app);
    const m = w.layout.machines.find((x) => x.id === w.sel);
    if (!m) { toast('Pick a machine first', 'info'); return; }
    w.simulate(m.id);
  }, { tip: 'Play what the picked machine does (or double-click a machine).' }),
  scmd('shop.rotate', 'Rotate', 'shop-rotate', (app) => ws(app).rotateMachine(), { tip: 'Turn the picked machine a quarter turn (R; Shift+R turns it back).' }),
  scmd('shop.rename', 'Rename Machine…', 'edit', (app) => ws(app).renameMachine()),
  scmd('shop.remove', 'Remove Machine', 'delete', (app) => ws(app).removeMachine(), { tip: 'Take the picked machine off the floor (Delete).' }),
  scmd('shop.arrange', 'Arrange in Rows', 'shop-flow', (app) => ws(app).arrange(), { tip: 'Line the machines up in rows: cutting at the back, forming in the middle, welding at the front.' }),
  scmd('shop.floorSize', 'Floor Size…', 'shop-floor', (app) => ws(app).floorSize(), { tip: 'The shop floor\'s length and width (blank: just big enough for the machines).' }),
  scmd('shop.resetLayout', 'Reset Layout…', 'shop-reset', (app) => ws(app).resetLayout(), { tip: 'Back to the generic shop: every machine, arranged in rows.' }),
  scmd('shop.flow', 'Play Job Flow', 'shop-flow', (app) => ws(app).playFlow(), { tip: 'Play the piece in the bottom bar through the shop: every machine on its way, start to end (Space).' }),
  scmd('shop.flowStop', 'Stop Job Flow', 'shop-stop', (app) => ws(app).stopFlow()),
  scmd('shop.arrows', 'Flow Arrows', 'shop-arrows', (app) => { const w = ws(app); w.setArrows(w.layout.arrows === false); }, { tip: 'Show or hide the arrows on the floor from machine to machine along the piece\'s way.' }),
  scmd('shop.labels', 'Machine Labels', 'shop-labels', (app) => { const w = ws(app); w.setLabels(w.layout.labels === false); }, { tip: 'Show or hide the machines\' name tags.' }),
  scmd('shop.overview', 'Whole Floor', 'fit', (app) => ws(app).overview(), { hidden: true }),
  scmd('shop.machines', 'Shop Machines…', 'gear', (app) => openPreferences(app, 'Shop Machines'), { tip: 'Your machines\' sizes, tonnage, dies and speeds: the floor and the simulations use them.' }),
  // cutting
  simCmd('shop.toolpath', 'toolpath', 'Toolpath Check', 'shop-toolpath', 'Play a cutting program on the plasma or laser table and check it: on the sheet, holes first, rapids over cut parts, open cuts, times.'),
  scmd('shop.openProgram', 'Open Program…', 'shop-program', async (app) => {
    const f = await host.openFile({ filters: [{ name: 'Cutting programs', extensions: ['nc', 'cnc', 'tap', 'txt', 'gcode', 'ngc', 'eia'] }, { name: 'All files', extensions: ['*'] }] });
    if (!f?.text) return;
    await runSim(app, 'toolpath', { file: { name: f.name, text: f.text } });
  }, { tip: 'Open a .nc / .cnc program from your CNC software, AlmostCAM or a CAM post and check it on the table.' }),
  simCmd('shop.shear', 'shear', 'Shear', 'mc-shear', 'Square a blank off a sheet on the shear: the back gauge sets the size, the hold-downs clamp, the raked blade cuts.'),
  // forming
  simCmd('shop.bend', 'bend', 'Bend Sequence', 'shop-bend', 'Bend a part on the press brake step by step: the order, the back gauge, the tons, and what would hit the ram, the die or the fingers.'),
  simCmd('shop.tdc', 'rollform', 'TDC Flange', 'mc-tdc', 'Run a duct panel through the TDC machine and watch the flange form station by station.', 'tdc'),
  simCmd('shop.pittsburgh', 'rollform', 'Pittsburgh Lock', 'mc-pittsburgh', 'Run a panel edge through the Pittsburgh machine: the pocket of the lock seam forms.', 'pittsburgh'),
  simCmd('shop.edger', 'rollform', 'Male Edge', 'mc-edger', 'Run a panel edge through the edger: the right-angle male edge of a Pittsburgh seam.', 'edger'),
  simCmd('shop.beader', 'rollform', 'Beads', 'mc-beader', 'Run a panel through the beader: stiffening beads across it.', 'beader'),
  simCmd('shop.rolls', 'rolls', 'Roll a Round', 'mc-rolls', 'Roll a blank into round duct: the back roll sets the radius.'),
  // assembling
  simCmd('shop.weld', 'weld', 'MIG / TIG Weld', 'mc-weld-table', 'Weld a piece\'s seams on the welding table: the gun travels each seam at the welding speed.'),
  simCmd('shop.spot', 'spot', 'Spot Weld', 'mc-spot-welder', 'Spot weld along a seam: the spots at the pitch, the electrodes closing on each one.'),
  simCmd('shop.pins', 'pins', 'Pin Spotter', 'mc-pin-spotter', 'Lay out insulation pins on a lined duct panel and weld them, the head swinging to each pin.'),
  scmd('shop.cutPiece', 'Cut the Piece', 'shop-nest', async (app) => {
    const w = ws(app);
    if (!w.piece) { toast('No pieces in this design yet — model sheet metal or duct fittings in DESIGN', 'info'); return; }
    // --- 0.116.0 c116n --- a piece nested in CUT plays the program of the sheet it is nested on
    const nested = app.cutWs ? nestOfBody(app, w.piece.id) : null;
    if (nested) { try { await toolpathCheck(app, nested.nest.id, nested.sheet); } catch (e) { toast(e.message || String(e), 'warn', 5000); } return; }
    // --- end 0.116.0 c116n ---
    const i = w.piece.route.findIndex((s) => s.key === 'cut');
    if (i < 0) { toast(`${w.piece.name} is not cut on the table`, 'info'); return; }
    await w.runStep(i);
  }, { tip: 'Play the cutting program of the piece in the bottom bar: the sheet it is nested on in CUT, else its flat pattern (or its AlmostCAM blanks) nested on a sheet here.' }),
];

export const SHOP_WORKSPACE = {
  label: 'SHOP', icon: 'shop',
  pins: ['shop.toolpath', 'shop.bend', 'shop.add', 'shop.flow', 'shop.openProgram', 'shop.machines'],
  tabs: [
    { id: 'floor', label: 'FLOOR', groups: [
      { label: 'MACHINES', buttons: ['shop.add', 'shop.simulate'], menu: ['shop.add', 'shop.simulate'] },
      { label: 'LAYOUT', buttons: ['shop.rotate', 'shop.remove', 'shop.arrange'], menu: ['shop.rotate', 'shop.rename', 'shop.remove', '-', 'shop.arrange', 'shop.floorSize', 'shop.resetLayout'] },
      { label: 'FLOW', buttons: ['shop.flow', 'shop.arrows'], menu: ['shop.flow', 'shop.flowStop', '-', 'shop.arrows', 'shop.labels'] },
    ] },
    { id: 'cut', label: 'CUT', groups: [
      { label: 'TOOLPATH', buttons: ['shop.toolpath', 'shop.openProgram', 'shop.cutPiece'], menu: ['shop.toolpath', 'shop.openProgram', 'shop.cutPiece'] },
      { label: 'SHEAR', buttons: ['shop.shear'], menu: ['shop.shear'] },
    ] },
    { id: 'form', label: 'FORM', groups: [
      { label: 'BRAKE', buttons: ['shop.bend'], menu: ['shop.bend'] },
      { label: 'FORMERS', buttons: ['shop.tdc', 'shop.pittsburgh', 'shop.edger', 'shop.beader'], menu: ['shop.tdc', 'shop.pittsburgh', 'shop.edger', 'shop.beader'] },
      { label: 'ROLLS', buttons: ['shop.rolls'], menu: ['shop.rolls'] },
    ] },
    { id: 'assemble', label: 'ASSEMBLE', groups: [
      { label: 'WELD', buttons: ['shop.weld', 'shop.spot', 'shop.pins'], menu: ['shop.weld', 'shop.spot', 'shop.pins'] },
    ] },
    { id: 'settings', label: 'SETTINGS', groups: [
      { label: 'MACHINES', buttons: ['shop.machines'], menu: ['shop.machines'] },
      { label: 'FLOOR', buttons: ['shop.floorSize', 'shop.resetLayout'], menu: ['shop.floorSize', 'shop.arrange', 'shop.resetLayout'] },
      { label: 'DISPLAY', buttons: ['shop.labels', 'shop.arrows'], menu: ['shop.labels', 'shop.arrows'] },
    ] },
  ],
};

export const SHOP_RING = {
  ring: ['repeat', 'shop.remove', 'shop.rotate', 'undo', 'redo', 'shop.flow', 'shop.add', 'shop.simulate'],
  list: ['shop.toolpath', 'shop.bend', 'shop.shear', 'shop.rolls', '-', 'shop.openProgram', 'shop.arrange', 'shop.floorSize', '-', 'shop.labels', 'shop.arrows', '-', 'shop.machines'],
};

export function registerShopTools(app) {
  app.register(SHOP_COMMANDS);
  WORKSPACES.shop = SHOP_WORKSPACE;
  app.markingRings = app.markingRings || {};
  app.markingRings['ws:shop'] = SHOP_RING;
  app.shopWs = new ShopWorkspace(app);
  (app.workspaceViews ||= {}).shop = app.shopWs;
  // the display toggles show their ticks in the group menus
  const toggles = () => {
    const L = app.shopWs.layout || {};
    return [
      { label: 'Machine Labels', icon: 'shop-labels', checked: L.labels !== false, action: () => app.runCommand('shop.labels') },
      { label: 'Flow Arrows', icon: 'shop-arrows', checked: L.arrows !== false, action: () => app.runCommand('shop.arrows') },
    ];
  };
  for (const t of SHOP_WORKSPACE.tabs) {
    for (const g of t.groups) {
      if (g.label === 'DISPLAY') g.menuFn = toggles;
      if (g.label === 'FLOW') g.menuFn = () => [...menuItems(app, ['shop.flow', 'shop.flowStop']), { sep: true }, ...toggles()];
    }
  }
}
