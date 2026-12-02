// BUILDING workspace toolset (0.105.0; three tabs since 0.106.0): registers the workspace (BUILDING: OPEN / VIEW / SHOW / INSPECT / SEND; DRAW: one
// group a kind; MODIFY: EDIT / TYPES / LEVELS),
// its commands and marking menu ring, and the workspace view (workspace.js) the App routes the canvas, keys and browser to.
// Written like TAKEOFF's toolset (src/takeoff/index.js). Kept apart from index.js (the engine layer's API, which plain-Node
// tests import) because this file touches the page.
import { WORKSPACES } from '../commands/index.js';
import { menuItems } from '../ui/shell.js';
import { BuildingWorkspace } from './workspace.js';
import { levelsOf } from './index.js';
import { useRoomsInTakeoff } from './useRooms.js';
import { LiveHost, buildingSource } from './liveHost.js';
import { openExportBuildingIfc } from './ifcui.js';
import { SAY } from './drawtools.js';
import { ask, toast } from '../ui/dom.js';
import * as edit from './edit.js';
import * as sheet from './sheetunder.js';

const BUILDING = 'building';
const inBuilding = (app) => app.workspace === BUILDING;
const ws = (app) => app.buildingWs;
const hasModel = (app) => inBuilding(app) && !!ws(app).data;
const scmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: BUILDING, enabled: inBuilding, noRepeat: true, run, ...extra });

const hasSheet = (app) => hasLevel(app) && !!ws(app).sheet;
const needsSheet = (app) => (!inBuilding(app) ? '' : !hasLevel(app) ? needs(app) : 'Needs a sheet on this level (DRAW > SHEET > Open Sheet)');
const hasLevel = (app) => hasModel(app) && (app.buildingLive?.view()?.levels?.length ?? ws(app).building?.levels?.length ?? 0) > 0;
const needs = (app) => (!inBuilding(app) ? '' : !hasModel(app) ? 'Needs a building (BUILDING > OPEN > New Building)' : 'Needs a level in the building (MODIFY > LEVELS > Edit Levels)');
const draw = (id, label, icon, tool, key, tip, extra = {}) => scmd(`building.${id}`, label, icon, (app) => ws(app).tools.start(tool), { enabled: hasLevel, reason: needs, key, tip, ...extra });

/** New Building: Level 1 at 0'-0" and Level 2 at 10'-0", one undo step; asks only when the design has a building already. */
export async function newBuilding(app) {
  const w = ws(app);
  if (w.data) {
    const a = await ask('New building', `This design has a building in it: ${w.data.name || 'Building'}.\n\nStart a new one in its place? (Undo brings the one here back.)`, [{ key: 'new', label: 'New Building', primary: true }, { key: 'cancel', label: 'Cancel' }]);
    if (a !== 'new') return false;
  }
  w.tools.end();
  const r = await app.buildingLive.create({});
  if (!r.ok) { toast(r.message || 'A new building could not be made', 'error', 5000); return false; }
  await w.settled();
  const names = (r.building?.levels || app.buildingLive.view()?.levels || []).map((l) => l.name);
  w.showPlan();
  toast(`New building: ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || 'one level'}`, 'info', 2500);
  return true;
}

export const BUILDING_COMMANDS = [
  // open
  scmd('building.new', 'New Building', 'bd-new', (app) => newBuilding(app), { tip: 'Start a building in this design: Level 1 at 0\'-0" and Level 2 at 10\'-0", ready to draw on. Asks first when the design has one already.' }),
  scmd('building.open', 'Open Building Model…', 'bd-open', (app) => ws(app).openFile(), { tip: 'An architect\'s model, IFC (.ifc) or Revit (.rvt): its walls, doors, windows, floors, ceilings, rooms and levels are read as real elements, and what cannot be built is drawn as a shape. The model is kept inside this design.' }),
  scmd('building.reread', 'Read Again', 'bd-reread', (app) => ws(app).reread(), { enabled: hasModel, tip: 'Read the model\'s file again from where it was (or pick it again): shapes saved as boxes come back as they are in the file.' }),
  scmd('building.remove', 'Remove Building Model', 'delete', (app) => ws(app).remove(), { enabled: hasModel, tip: 'Take the building out of this design (Undo brings it back).' }),
  // view
  scmd('building.plan', 'Plan', 'bd-plan', (app) => ws(app).showPlan(), { enabled: hasModel, tip: 'A top view of a level, cut at the cut height: walls, doors and windows as they stand there, with the room tags and door marks. The VIEW group\'s menu lists the levels.' }),
  scmd('building.view3d', '3D', 'bd-3d', (app) => ws(app).show3d(), { enabled: hasModel, tip: 'The whole building in 3D, each kind in its own color.' }),
  scmd('building.cut', 'Cut Height…', 'bd-cut', (app) => ws(app).cutDialog(), { enabled: hasModel, tip: 'How far above its floor each plan is cut (4\'-0" to start).' }),
  // show
  scmd('building.rooms', 'Rooms', 'bd-rooms', (app) => { const w = ws(app); w.setShow('rooms', !w.shown.rooms); }, { enabled: hasModel, tip: 'Show or hide the rooms: their floors in 3D and their tags in the plan.' }),
  scmd('building.grid', 'Grid', 'bd-grid', (app) => { const w = ws(app); w.setShow('grid', !w.shown.grid); }, { enabled: hasModel, tip: 'Show or hide the grid lines (and their bubbles in the plan).' }),
  scmd('building.shapes', 'Shapes', 'bd-shapes', (app) => { const w = ws(app); w.setShow('shapes', !w.shown.shapes); }, { enabled: hasModel, tip: 'Show or hide the shapes: what the model has that could not be built as a wall, door or room. The browser\'s Shapes folder has an eye for each kind.' }),
  // draw
  draw('level', 'Level', 'bd-level', 'level', 'LV', 'Add a level: its name and the height of its floor above the zero (LV).'),
  draw('gridLine', 'Grid Line', 'bd-gridline', 'grid', 'GD', 'Click the two ends of a grid line: a lettered or numbered line the walls snap to (GD).'),
  draw('wall', 'Wall', 'bd-wall', 'wall', 'WA', 'Draw walls on the level\'s plan: click each corner, or type a length and press Enter; Enter ends the chain, Esc stops (WA).'),
  draw('wallRect', 'Rectangle Wall', 'bd-wall-rect', 'wallRect', null, 'Four walls round a rectangle: click two opposite corners, or type the width and the height.'),
  draw('wallPick', 'Pick Line Wall', 'bd-wall-pick', 'wallPick', null, 'Click a grid line or the face of a wall: a wall is drawn along it.'),
  draw('door', 'Door', 'bd-door', 'door', 'DR', 'Click a wall to put a door in it; Space puts it on the wall\'s other side (DR).'),
  draw('window', 'Window', 'bd-window', 'window', 'WN', 'Click a wall to put a window in it; its sill height is in the options (WN).'),
  draw('floor', 'Sketch Floor', 'bd-floor', 'floor', 'FL', 'Click the corners of a floor; click the first corner or press Enter to close it (FL).'),
  draw('floorRoom', 'Floor from Room', 'bd-floor-room', 'floorRoom', null, 'Click inside a room the walls close: a floor is made to its outline.'),
  draw('ceilingRoom', 'Ceiling by Room', 'bd-ceiling', 'ceilingRoom', 'CE', 'Click inside a room the walls close: a ceiling is made to its outline at the height in the options (CE).'),
  draw('ceiling', 'Sketch Ceiling', 'bd-ceiling-sketch', 'ceiling', null, 'Click the corners of a ceiling; click the first corner or press Enter to close it.'),
  draw('roof', 'Roof', 'bd-roof', 'roof', 'RF', 'Click the corners of the roof, close it, then click the way it rises; its slope is in the options (RF).'),
  draw('room', 'Room', 'bd-room-add', 'room', 'RM', 'Click inside walls that close round a space: a room with a number and a name (RM).'),
  draw('stair', 'Stair', 'bd-stair', 'stair', 'ST', 'Click the foot of a stair and then its top: it rises to the level above (ST).'),
  // sheet under the plan (sheetunder.js)
  scmd('building.openSheet', 'Open Sheet…', 'tk-sheet', (app) => sheet.openSheet(ws(app)), { enabled: hasLevel, reason: needs, tip: 'A page of the architect\'s drawings (PDF) lies under this level\'s plan so the walls you draw stand over the walls drawn.' }),
  scmd('building.lineUp', 'Line Up the Sheet', 'tk-align', (app) => sheet.lineUp(ws(app)), { enabled: hasSheet, reason: needsSheet, tip: 'Click two points on the sheet and where each belongs on the plan: the sheet moves, turns and scales onto them.' }),
  scmd('building.sheetShow', 'Show', 'bd-sheet-show', (app) => sheet.toggleSheet(ws(app)), { enabled: hasSheet, reason: needsSheet, tip: 'Show or hide the sheet under the plans (this session; it comes back when the design is opened).' }),
  scmd('building.sheetSettings', 'Sheet Settings…', 'sliders', (app) => sheet.sheetSettings(ws(app)), { enabled: hasSheet, reason: needsSheet, tip: 'Which page lies under this level, whether it shows, and how see-through it is.' }),
  scmd('building.removeSheet', 'Remove Sheet', 'delete', (app) => sheet.removeSheet(ws(app)), { enabled: hasSheet, reason: needsSheet, tip: 'Take the sheet out from under this level\'s plan (Undo brings it back).' }),
  // modify (part B3 fills edit.js in)
  scmd('building.move', 'Move', 'move-translate', (app) => edit.startMove(ws(app)), { enabled: hasModel, key: 'MV', tip: 'Move what is picked: click where to move from and where to, or type how far (MV).' }),
  scmd('building.copy', 'Copy', 'copy', (app) => edit.startCopy(ws(app)), { enabled: hasModel, key: 'CO', tip: 'Copy what is picked: each click puts another copy; Enter or Esc ends (CO).' }),
  scmd('building.rotate', 'Rotate', 'move-rotate', (app) => edit.startRotate(ws(app)), { enabled: hasModel, key: 'RO', tip: 'Turn what is picked: click where the angle starts and where it ends, or type the angle (RO).' }),
  scmd('building.delete', 'Delete', 'delete', (app) => edit.deletePicked(ws(app)), { enabled: hasModel, tip: 'Delete what is picked (Delete); a wall takes its doors and windows with it, and Undo brings it back.' }),
  scmd('building.types', 'Types…', 'bd-types', (app) => edit.typesDialog(ws(app)), { enabled: hasModel, tip: 'The wall, door, window, floor and ceiling types of this building: add one, change one, see what uses it.' }),
  scmd('building.editType', 'Edit Type…', 'bd-edit-type', (app) => edit.editTypeDialog(ws(app)), { enabled: hasModel, tip: 'Change the type of what is picked: its thickness, size, fire rating; every element of the type follows.' }),
  scmd('building.levels', 'Edit Levels…', 'bd-levels', (app) => edit.editLevelsDialog(ws(app)), { enabled: hasModel, tip: 'The building\'s levels: rename one, move its floor, add or remove one.' }),
  // inspect
  scmd('building.props', 'Properties', 'bd-props', (app) => ws(app).showProps(), { enabled: hasModel, tip: 'Show the PROPERTIES panel of what is picked: click a wall, door, window, floor, room or shape.' }),
  scmd('building.counts', 'Counts…', 'bd-counts', (app) => ws(app).countsDialog(), { enabled: hasModel, tip: 'What was read: how many of each kind came in as real elements and how many as shapes, and what was worked out on the way.' }),
  // send
  scmd('building.toTakeoff', 'Use Rooms in Takeoff', 'bd-to-takeoff', (app) => useRoomsInTakeoff(app), { context: 'any', enabled: (app) => !!buildingSource(app) && !!app.takeoffWs?.job, reason: (app) => (!buildingSource(app) ? 'Needs a building open in BUILDING (Open Building Model)' : !app.takeoffWs?.job ? 'Needs a takeoff open in TAKEOFF (Open Takeoff…)' : ''), tip: 'The building\'s rooms go into the takeoff: each room\'s real edges, name, number and ceiling height, on the level that matches the takeoff, merged by number. The ceiling check then uses each room\'s own ceiling, and a duct\'s room is the one it is in. One undo step.' }),
  scmd('building.ifc', 'Export Building IFC…', 'bd-ifc', (app) => openExportBuildingIfc(app), { enabled: hasModel, reason: (app) => (!inBuilding(app) ? '' : 'Needs a building open (Open Building Model)'), tip: 'The building, drawn and opened together, as an IFC 4.3 model in millimeters for any IFC viewer: walls, doors, windows, floors, ceilings, roofs, stairs, rooms, fire ratings and levels.' }),
  scmd('building.csv', 'Export Element List…', 'bd-csv', (app) => ws(app).exportCsv(), { enabled: hasModel, tip: 'Every element of the building, kind by kind, with its level, mark, type and size (CSV for Excel).' }),
];

export const BUILDING_WORKSPACE = {
  label: 'BUILDING', icon: 'bd-building',
  pins: ['building.open', 'building.plan', 'building.view3d', 'building.props', 'building.counts', 'building.csv'],
  tabs: [
    { id: 'building', label: 'BUILDING', groups: [
      { label: 'OPEN', buttons: ['building.new', 'building.open', 'building.reread', 'building.remove'], menu: ['building.new', 'building.open', 'building.reread', 'building.remove'] },
      { label: 'VIEW', buttons: ['building.plan', 'building.view3d', 'building.cut'], menu: ['building.plan', 'building.view3d', 'building.cut'] },
      { label: 'SHOW', buttons: ['building.rooms', 'building.grid', 'building.shapes'], menu: ['building.rooms', 'building.grid', 'building.shapes'] },
      { label: 'INSPECT', buttons: ['building.props', 'building.counts'], menu: ['building.props', 'building.counts'] },
      { label: 'SEND', buttons: ['building.toTakeoff', 'building.ifc', 'building.csv'], menu: ['building.toTakeoff', 'building.ifc', 'building.csv'] },
    ] },
    { id: 'draw', label: 'DRAW', groups: [
      { label: 'LEVEL', buttons: ['building.level'], menu: ['building.level'] },
      { label: 'GRID', buttons: ['building.gridLine'], menu: ['building.gridLine'] },
      { label: 'WALL', buttons: ['building.wall'], menu: ['building.wall', '-', 'building.wallRect', 'building.wallPick'] },
      { label: 'DOOR', buttons: ['building.door'], menu: ['building.door'] },
      { label: 'WINDOW', buttons: ['building.window'], menu: ['building.window'] },
      { label: 'FLOOR', buttons: ['building.floor', 'building.floorRoom'], menu: ['building.floor', 'building.floorRoom'] },
      { label: 'CEILING', buttons: ['building.ceilingRoom', 'building.ceiling'], menu: ['building.ceilingRoom', 'building.ceiling'] },
      { label: 'ROOF', buttons: ['building.roof'], menu: ['building.roof'] },
      { label: 'ROOM', buttons: ['building.room'], menu: ['building.room'] },
      { label: 'STAIR', buttons: ['building.stair'], menu: ['building.stair'] },
      { label: 'SHEET', buttons: ['building.openSheet', 'building.lineUp', 'building.sheetShow', 'building.sheetSettings'], menu: ['building.openSheet', 'building.lineUp', '-', 'building.sheetShow', 'building.sheetSettings', '-', 'building.removeSheet'] },
    ] },
    { id: 'modify', label: 'MODIFY', groups: [
      { label: 'EDIT', buttons: ['building.move', 'building.copy', 'building.delete'], menu: ['building.move', 'building.rotate', 'building.copy', 'building.delete'] },
      { label: 'TYPES', buttons: ['building.types', 'building.editType'], menu: ['building.types', 'building.editType'] },
      { label: 'LEVELS', buttons: ['building.levels'], menu: ['building.levels'] },
    ] },
  ],
};

export const BUILDING_RING = {
  ring: ['repeat', 'building.plan', 'building.view3d', 'undo', 'redo', 'building.props', 'building.counts', 'building.cut'],
  list: ['building.new', 'building.open', 'building.reread', '-', 'building.wall', 'building.door', 'building.window', 'building.room', 'building.stair', '-', 'building.plan', 'building.view3d', 'building.cut', '-', 'building.rooms', 'building.grid', 'building.shapes', '-', 'building.props', 'building.counts', 'building.toTakeoff', 'building.csv'],
};

export function registerBuildingTools(app) {
  app.register(BUILDING_COMMANDS);
  WORKSPACES[BUILDING] = BUILDING_WORKSPACE;
  app.markingRings = app.markingRings || {};
  app.markingRings[`ws:${BUILDING}`] = { ...BUILDING_RING, listFn: () => app.buildingWs.contextItems() };   // (what is picked: Move, Copy, Rotate, Delete, Edit Type…)
  app.buildingWs = new BuildingWorkspace(app);
  app.buildingLive = new LiveHost(app);   // the Live model the drawing screens, TAKEOFF, the IFC export and the AI tool share
  (app.workspaceViews ||= {})[BUILDING] = app.buildingWs;
  // the SHOW switches show their ticks in the group's menu; the VIEW group's menu lists the levels
  const toggle = (what, label, icon) => () => { const w = app.buildingWs; return { label, icon, checked: !!w.data && w.shown[what], disabled: !w.data, action: () => app.runCommand(`building.${what}`) }; };
  const levelItems = () => {
    const w = app.buildingWs;
    const levels = w.building ? levelsOf(w.building) : [];
    return levels.map((l) => ({ label: l.name, icon: 'bd-level', checked: w.mode === 'plan' && w.level === l.id, action: () => w.showPlan(l.id) }));
  };
  app.buildingLive.onChange(() => app.buildingWs.liveChanged());   // the screen follows the live model: a drawn element, an undo, a new design
  const sheetItems = () => { const w = app.buildingWs; return [...menuItems(app, ['building.openSheet', 'building.lineUp']), { sep: true }, { label: 'Show', icon: 'bd-sheet-show', checked: !!w.sheet?.shown, disabled: !w.sheet, action: () => app.runCommand('building.sheetShow') }, ...menuItems(app, ['building.sheetSettings']), { sep: true }, ...menuItems(app, ['building.removeSheet'])]; };
  for (const g of BUILDING_WORKSPACE.tabs.flatMap((t) => t.groups)) {
    if (g.label === 'SHEET') g.menuFn = sheetItems;
    if (g.label === 'SHOW') g.menuFn = () => [toggle('rooms', 'Rooms', 'bd-rooms')(), toggle('grid', 'Grid', 'bd-grid')(), toggle('shapes', 'Shapes', 'bd-shapes')()];
    if (g.label === 'VIEW') g.menuFn = () => [...levelItems(), ...(levelItems().length ? [{ sep: true }] : []), ...menuItems(app, ['building.view3d', 'building.cut'])];
  }
}
