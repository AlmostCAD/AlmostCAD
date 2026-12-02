// FAB toolset (Stage 12): Fab Check (INSPECT) finds what the shop can't make — flanges too short for the die, holes too
// close to a bend or an edge, holes too small to cut, missing bend reliefs, tight radii, bolts too short, too little
// thread, AISC bolt edge distance and spacing, parts that run into each other, members longer than stock, and (once
// entered in Preferences > Shop Machines) blanks too big for the table, bends too long or too heavy for the brake,
// blanks the shear can't take. Fab Package (EXPORT) writes the job folder. The rules are src/fab/rules.json; the checks
// are pure (check.js) and run.js runs them on the open design; this file registers the commands.
import { WORKSPACES } from '../commands/index.js';
import { openFabCheck } from '../ui/fabCheck.js';
import { exportFabPackage } from './package.js';

export { fabCheck, checkedBodies, bodyName, fabFormat } from './run.js';

export const FAB_COMMANDS = [
  {
    id: 'fab.check', label: 'Fab Check', icon: 'fab-check', context: 'any', noRepeat: true,
    tip: 'Check the design against the shop: flanges too short for the die, holes too close to a bend or edge, holes too small to cut, bend reliefs, bolts too short, thread engagement, AISC bolt spacing, parts that run into each other — and the shop machines once they are entered in Preferences.',
    run: (app) => openFabCheck(app),
  },
  {
    id: 'fab.package', label: 'Fab Package', icon: 'fab-package', context: 'any', noRepeat: true,
    tip: 'One job folder for the shop: plasma DXFs of every sheet metal part and plate, bill of materials, cut list, drawings PDF, STEP, the duct job and the fab check report.',
    run: (app) => exportFabPackage(app),
  },
];

/** Put a command into a ribbon group once (buttons and menu). */
function addToGroup(tabId, label, id, { sepBefore = false } = {}) {
  const tab = WORKSPACES.design.tabs.find((t) => t.id === tabId) || Object.values(WORKSPACES.design.modeTabs || {}).find((t) => t.id === tabId);
  const g = tab?.groups.find((x) => x.label === label);
  if (!g) return;
  if (!g.buttons.includes(id)) g.buttons.push(id);
  if (g.menu && !g.menu.includes(id)) g.menu.push(...(sepBefore ? ['-', id] : [id]));
}

export function registerFab(app) {
  app.register(FAB_COMMANDS);
  for (const tab of ['solid', 'sheet', 'steel', 'duct', 'utilities']) {
    addToGroup(tab, 'INSPECT', 'fab.check', { sepBefore: true });
    addToGroup(tab, 'EXPORT', 'fab.package', { sepBefore: true });
  }
  // a rebuild makes a running check stale
  app._fabGen = 0;
  app.on('regenerated', () => { app._fabGen = (app._fabGen || 0) + 1; });
}
