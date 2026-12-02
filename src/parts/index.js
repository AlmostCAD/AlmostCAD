// PARTS toolset (Stage 11): Insert Part (real hardware and motion parts from the library), Insert McMaster-Carr Part
// (0.10: a part downloaded from McMaster-Carr, placed the same way), the part info card, and the Bill of Materials.
// Registered from toolsets.js: Insert Part leads SOLID > INSERT with Insert McMaster-Carr Part beside it, Bill of
// Materials sits in INSPECT (SOLID and UTILITIES).
import { WORKSPACES } from '../commands/index.js';
import { InsertPartCmd } from '../commands/parts.js';
import { InsertMcMasterCmd } from '../commands/mcmaster.js';
import { PartsLibraryCmd } from '../commands/partsLibrary.js';
import { openBOM } from '../ui/bom.js';
import { showPartCard } from './card.js';
import { partFamily } from './catalog.js';
import './resolve.js';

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

export const PART_COMMANDS = [
  feature(InsertPartCmd, {
    id: 'part.insert', label: 'Insert Part', icon: 'part-insert', featureType: 'part', baseName: 'Part', edits: 'part',
    tip: 'Place real hardware from the parts library — hex cap screws, nuts, washers, sheet metal screws, rivets, bearings, stepper motors — on hole edges, faces or sketch points, or free anywhere with nothing picked (X, Y, Z and the Move/Copy handle). Fit to Hole picks the size and stock length; cap screws can bring their washers and nut.',
  }),
  {
    id: 'part.library', label: 'Parts Library', icon: 'parts-library', context: 'model', enabled: designOnly, noRepeat: true,
    words: ['library', 'content center', 'drag and drop parts', 'hardware library', 'fasteners', 'strut fittings', 'hangers and supports', 'beam clamps', 'retainer straps', 'swivel nuts'],
    tip: 'The parts library as tiles: drag a part onto a hole, a face, a sketch point or empty space to place it (on empty space, or a face it cannot sit on, it goes in free). Screws and rivets dropped on a hole size themselves to it.',
    run: async (app) => {
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      await new PartsLibraryCmd(app).start();
    },
  },
  feature(InsertMcMasterCmd, {
    id: 'mcm.insert', label: 'Insert McMaster-Carr Part', icon: 'mcmaster', featureType: 'mcm', baseName: 'McMasterPart', edits: 'mcm',
    tip: 'Put a part from McMaster-Carr in the design by its part number: your web browser opens the part\'s page, you download the 3-D STEP there, and AlmostCAD places it on hole edges, faces or sketch points, or free with nothing picked — named, anchored and in the bill of materials.',
  }),
  {
    id: 'bom', label: 'Bill of Materials', icon: 'bom', context: 'any', noRepeat: true,
    tip: 'Every part of the design with quantities and weights: framing, duct, sheet metal, hardware. Export CSV or print.',
    run: (app) => openBOM(app),
  },
];

/** Put a command right after another one in a ribbon group (button and menu), once. */
function addAfter(tabId, label, after, id) {
  const tab = WORKSPACES.design.tabs.find((t) => t.id === tabId);
  const g = tab?.groups.find((x) => x.label === label);
  if (!g) return;
  for (const list of [g.buttons, g.menu]) {
    if (!list || list.includes(id)) continue;
    const i = list.indexOf(after);
    list.splice(i < 0 ? list.length : i + 1, 0, id);
  }
}

/** Put a command into a ribbon group (buttons and / or menu) once. */
function addToGroup(tabId, label, id, { button = true, first = false, sepBefore = false } = {}) {
  const tab = WORKSPACES.design.tabs.find((t) => t.id === tabId);
  const g = tab?.groups.find((x) => x.label === label);
  if (!g) return;
  if (button && !g.buttons.includes(id)) first ? g.buttons.unshift(id) : g.buttons.push(id);
  if (g.menu && !g.menu.includes(id)) {
    if (first) g.menu.unshift(...(sepBefore ? [id, '-'] : [id]));
    else g.menu.push(...(sepBefore ? ['-', id] : [id]));
  }
}

export function registerParts(app) {
  app.register(PART_COMMANDS);
  addToGroup('solid', 'INSERT', 'part.insert', { first: true, sepBefore: true });
  addAfter('solid', 'INSERT', 'part.insert', 'mcm.insert');
  addAfter('solid', 'INSERT', 'part.insert', 'part.library');
  addToGroup('solid', 'INSPECT', 'bom', { sepBefore: true });
  addToGroup('utilities', 'INSPECT', 'bom', { sepBefore: true });
  // browser and timeline show what the part is (a nut, a bearing...)
  app.bodyIconFor = ((prev) => (b) => (b.kind === 'part' ? (b.meta?.part?.family === 'mcmaster' ? 'pt-mcm' : partFamily(b.meta?.part?.family)?.icon || 'pt-bolt') : prev ? prev(b) : null))(app.bodyIconFor);
  app.timelineIconFor = ((prev) => (f) => (f.type === 'part' ? partFamily(f.spec?.family)?.icon || null : prev ? prev(f) : null))(app.timelineIconFor);
  // the info card follows the selection (a pick on a part's face, edge or the part)
  const card = () => showPartCard(app);
  for (const ev of ['selection', 'command', 'mode', 'workspace', 'display', 'docLoaded']) app.on(ev, card);
}
