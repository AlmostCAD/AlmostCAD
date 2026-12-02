// TAKEOFF workspace toolset: registers the workspace (SHEETS / BUILD / DUCT / MODIFY / CHECK / SETTINGS), its
// commands, the marking menu ring and the workspace view (workspace.js) the App routes the canvas, keys and browser to.
import { WORKSPACES } from '../commands/index.js';
import { hangerTablesCmd } from './hangertablesui.js';
import { toast } from '../ui/dom.js';
import { menuItems } from '../ui/shell.js';
import { openPreferences } from '../ui/prefs.js';
import { TakeoffWorkspace } from './workspace.js';
import { tally } from './checks.js';
import { FIT_TOOLS, fitPreset, runFitTool, TEE_UP, TEE_DOWN } from './fittools.js';
import { DUCT_TAB } from '../duct/index.js';
import { openSendToDesign } from './sendDesign.js';
import { openPressureDrop } from './pressureui.js';
import { openMakeupAir } from './makeupui.js';
import { openRatedWalls } from './ratedui.js';
import { openExportIfc } from './ifcui.js';
import { readSpecCmd } from '../drawings/specdlg.js';

const TAKEOFF = 'takeoff';
const inTakeoff = (app) => app.workspace === TAKEOFF;
const ws = (app) => app.takeoffWs;
const hasJob = (app) => inTakeoff(app) && !!ws(app).job;
const scmd = (id, label, icon, run, extra = {}) => ({ id, label, icon, context: TAKEOFF, enabled: inTakeoff, noRepeat: true, run, ...extra });

/** One DUCT tab tool (fittools.js): DESIGN's fitting's name and picture, its dialog titled in capitals. */
function fitTool(key) {
  const p = fitPreset(key);
  return scmd(`takeoff.fit.${key}`, p.name, p.icon, (app) => runFitTool(ws(app).mod, key), { enabled: hasJob, tip: FIT_TOOLS[key].tip });
}
/** DESIGN's DUCT tab group's commands, as this tab's: duct.<key> -> takeoff.fit.<key> ('-' kept). */
const asTool = (ids) => ids.map((id) => (id === '-' ? id : `takeoff.fit.${id.replace(/^duct\./, '')}`));
const designGroup = (label) => DUCT_TAB.groups.find((g) => g.label === label);

export const TAKEOFF_COMMANDS = [
  scmd('takeoff.open', 'Takeoff', 'takeoff', (app) => app.setWorkspace(TAKEOFF), { context: 'any', enabled: () => true, hidden: true }),
  // sheets
  scmd('takeoff.openTakeoff', 'Open Takeoff…', 'tk-open', (app) => ws(app).openTakeoffFile(), { tip: 'Open a takeoff from AlmostTakeoff (.json): it is read item by item and each item is built as it is read.' }),
  scmd('takeoff.remove', 'Remove Takeoff…', 'delete', (app) => ws(app).removeTakeoff(), { enabled: (app) => inTakeoff(app) && !!ws(app).data, tip: 'Take the takeoff and its sheet out of this design (Undo brings them back).' }),
  scmd('takeoff.openSheet', 'Open Sheet…', 'tk-sheet', (app) => ws(app).openSheetFile(), { tip: 'The plan the takeoff was read from (PDF): it lies under the takeoff so the duct built stands over the duct drawn.' }),
  scmd('takeoff.lineUp', 'Line Up the Sheet', 'tk-align', (app) => ws(app).startLineUp(), { enabled: (app) => inTakeoff(app) && !!ws(app).data?.sheet, tip: 'Click two points on the sheet and where each belongs on the takeoff: the sheet moves, turns and scales onto them.' }),
  scmd('takeoff.sheetShow', 'Sheet', 'tk-sheet', (app) => { const w = ws(app); w.setSheetShown(w.sheetShown === false); }, { enabled: (app) => inTakeoff(app) && !!ws(app).data?.sheet, tip: 'Show or hide the sheet under the takeoff.' }),
  // (0.64.0) the background sheet a shop drawing's duct plan can be drawn over: the architect's ceiling plan
  scmd('takeoff.openBackSheet', 'Open Background Sheet…', 'tk-backsheet', (app) => ws(app).openBackSheetFile(), { enabled: (app) => inTakeoff(app) && !!ws(app).data, tip: 'The architect\'s ceiling plan of the same area (or any sheet) under the takeoff, lined up by two points: a shop drawing\'s duct plan can be drawn over it (DRAWING: Edit View > Background).' }),
  scmd('takeoff.lineUpBack', 'Line Up the Background Sheet', 'tk-align', (app) => ws(app).startLineUp('back'), { enabled: (app) => inTakeoff(app) && !!ws(app).data?.backSheet, tip: 'Click two points on the background sheet (grid crossings are best) and where each belongs on the takeoff\'s sheet: it moves, turns and scales onto them.' }),
  scmd('takeoff.backSheetShow', 'Background Sheet', 'tk-backsheet', (app) => { const w = ws(app); w.setBackShown(w.backShown === false); }, { enabled: (app) => inTakeoff(app) && !!ws(app).data?.backSheet, tip: 'Show or hide the background sheet.' }),
  scmd('takeoff.removeBackSheet', 'Remove Background Sheet', 'delete', (app) => ws(app).removeBackSheet(), { enabled: (app) => inTakeoff(app) && !!ws(app).data?.backSheet, tip: 'Take the background sheet out of the design (a duct plan drawn over it goes back to the takeoff\'s sheet).' }),
  // build
  scmd('takeoff.play', 'Play', 'tk-build', (app) => ws(app).play(), { enabled: hasJob, tip: 'Read the takeoff item by item and build each one (Space plays and pauses).' }),
  scmd('takeoff.step', 'Step', 'tk-step', (app) => ws(app).step(), { enabled: hasJob, tip: 'To the next item (→; ← goes back one).' }),
  scmd('takeoff.all', 'Build All', 'tk-all', (app) => ws(app).buildAll(), { enabled: hasJob, tip: 'Read the whole takeoff at once (End).' }),
  scmd('takeoff.restart', 'Reset', 'tk-restart', (app) => ws(app).startOver(), { enabled: hasJob, tip: 'Back to nothing built: the takeoff is read again from the start (Home).' }),
  scmd('takeoff.csv', 'Export Takeoff List…', 'tk-csv', (app) => ws(app).exportCsv(), { enabled: hasJob, tip: 'What is built, item by item, then the totals: duct by size, fittings, flex, air devices, boxes and units (CSV for Excel).' }),
  // (0.93.0) the duct as an IFC model for coordination (ifc.js, ifcui.js)
  scmd('takeoff.ifc', 'Export IFC…', 'tk-ifc', (app) => openExportIfc(ws(app)), { enabled: hasJob, tip: 'What is built as an IFC model for coordination tools: each piece as the shop makes it, with its true shape, in its system and on its level, for clash checks with the other trades\' models.' }),
  // (0.94.0) other trades' models loaded in, the duct checked against them (models.js, clash.js)
  scmd('takeoff.loadModel', 'Load Model…', 'tk-model', (app) => ws(app).models.loadFile(), { enabled: (app) => inTakeoff(app) && !!ws(app).data, tip: 'Another trade\'s model - architecture, structure, piping, fire protection, electrical - from an IFC (.ifc) or Revit (.rvt) file: see-through in the takeoff, placed as Export IFC places the duct, to check the duct against it.' }),
  scmd('takeoff.modelPlacement', 'Model Placement…', 'tk-align', (app) => ws(app).models.placementDialog(), { enabled: (app) => inTakeoff(app) && !!ws(app).data, tip: 'Where the takeoff\'s plan is in the project: the other trades\' models land on the takeoff by it, and Export IFC places the duct by it.' }),
  scmd('takeoff.clashCheck', 'Clash Check…', 'interference', (app) => ws(app).models.clashDialog(), { enabled: (app) => hasJob(app) && !!ws(app).models?.entries.length, tip: 'The duct checked against the models loaded in: what it hits, and what comes within the clearance, are listed in CHECKS. Pick one to go there.' }),
  // (0.104.0) rated walls: marked by hand, or the models' own (FireRating), and the dampers where the duct goes through them
  scmd('takeoff.markWall', 'Mark Rated Wall…', 'tk-wall', (app) => ws(app).mod.startWallTool(), { enabled: hasJob, tip: 'Click the two ends of a fire-rated wall on the sheet, then say its rating: a duct line that goes through it without a fire, smoke or combination damper is a problem in CHECKS (Rated walls).' }),
  scmd('takeoff.ratedWalls', 'Rated Walls…', 'tk-wall-list', (app) => openRatedWalls(ws(app)), { enabled: hasJob, tip: 'The fire-rated walls the check looks at: the ones in the models you loaded (their FireRating) and the ones you marked, and the ducts that go through each without its damper.' }),
  // modify: the takeoff edited fitting by fitting (MODIFY's picks: a click picks a fitting, Tab its whole line)
  scmd('takeoff.move', 'Move', 'move-translate', (app) => ws(app).mod.startMove(false), { enabled: hasJob, tip: 'Move what is picked: drag the arrows or type how far (M). The ducts on each side stretch to stay connected; up or down, offsets are made where it meets what stays.' }),
  scmd('takeoff.copy', 'Copy', 'copy', (app) => ws(app).mod.copyPicked(), { enabled: hasJob, tip: 'Copy the duct lines picked to paste them (Ctrl+C): a fitting picked copies its whole line. Paste puts them where you point.' }),
  scmd('takeoff.copyMove', 'Copy and Move', 'copy', (app) => ws(app).mod.startMove(true), { enabled: hasJob, tip: 'Copy the duct lines picked (Tab picks a whole line) and move the copies: drag the arrows or type how far (C).' }),
  scmd('takeoff.paste', 'Paste', 'paste', (app) => ws(app).mod.startPaste(), { enabled: (app) => hasJob(app) && !!app.takeoffClip?.runs?.length, tip: 'Paste the duct lines copied: they follow the pointer and a click puts them there (Ctrl+V). They come in unconnected: drag their ends onto a duct.' }),
  scmd('takeoff.disconnect', 'Disconnect', 'unlink', (app) => ws(app).mod.disconnectPickedNow(), { enabled: hasJob, tip: 'Part what is picked from what it is connected to: nothing is deleted or moved (D). A duct line lets go at both ends, an end of what it is on, a box of its ducts, a diffuser of its flex (the runout stays).' }),
  // (0.71.0) Pin / Unpin: what is pinned is not moved, turned or deleted (TakeoffModify.apply refuses it)
  scmd('takeoff.pin', 'Pin', 'pin', (app) => ws(app).mod.pinPicked(true), { enabled: hasJob, tip: 'Pin what is picked: a pinned duct line, air device, box or unit is not moved, turned or deleted until it is unpinned.' }),
  scmd('takeoff.unpin', 'Unpin', 'unpin', (app) => ws(app).mod.pinPicked(false), { enabled: hasJob, tip: 'Unpin what is picked, so it can be moved, turned or deleted again.' }),
  scmd('takeoff.delete', 'Delete', 'delete', (app) => ws(app).mod.deletePicked(), { enabled: hasJob, tip: 'Delete what is picked (Delete): a fitting leaves the duct on each side with an open end; a whole line takes what hangs on it off.' }),
  scmd('takeoff.rotate', 'Rotate', 'move-rotate', (app) => ws(app).mod.startMove(false, { turn: true }), { enabled: hasJob, tip: 'Turn what is picked in plan: drag the turn dot or type the angle; Set Pivot puts what it turns about where you want it. An elbow alone turns the duct after it; a tap alone swings its branch (R).' }),
  scmd('takeoff.duct', 'Duct', 'duct-run', (app) => ws(app).mod.startDuct(), { enabled: hasJob, tip: 'Draw new duct: start on a duct (a tap), near an open end (it carries that line on), at a unit\'s end or anywhere; a last click on a duct, an end, a box, an air device or a unit connects it.' }),
  scmd('takeoff.addFitting', 'Add Fitting', 'duct-tee', (app) => ws(app).mod.startAddFitting(), { enabled: hasJob, tip: 'Place a fitting and it is connected: an elbow on an open end, a tap / tee / Y, a transition, an offset or a damper on a straight, a cap, a riser or a drop on an end.' }),
  scmd('takeoff.airDevice', 'Air Device', 'tk-grille', (app) => ws(app).mod.startPlaceDevice(), { enabled: hasJob, tip: 'Put in a diffuser or grille the takeoff does not have: a type from the air device schedule, clicked where it is; Flex (or a duct drawn to it) feeds it.' }),
  scmd('takeoff.unit', 'Unit', 'tk-rtu', (app) => ws(app).mod.startPlaceUnit(), { enabled: hasJob, tip: 'Put in a unit the takeoff does not have (a fan coil, a unit ventilator, a fan): its kind, tag and size, clicked where it is; ducts drawn from its ends, or dragged onto them, end on it.' }),
  scmd('takeoff.flex', 'Flex', 'duct-flex', (app) => { const m = ws(app).mod; const p = m.picks.length === 1 && m.picks[0].ref.terminal; m.startFlex(p || null); }, { enabled: hasJob, tip: 'Flex to a diffuser or grille: click it (or have it picked), then the duct it comes off (a straight, or near a duct\'s end) (F).' }),
  scmd('takeoff.split', 'Split', 'break', (app) => ws(app).mod.startPointTool('split'), { enabled: hasJob, tip: 'Click on a straight to split it there: a point to change its size or height at.' }),
  // (0.70.0) Fill Between 2 Ends (F2E): two open ends joined by duct (fill.js)
  scmd('takeoff.fill', 'Fill Between Two Ends', 'duct-fill', (app) => { const m = ws(app).mod; const r = m.picks.length === 1 ? m.picks[0].ref : null; m.startFill(r?.run && r.which ? { run: r.run, which: r.which } : null); }, { enabled: hasJob, tip: 'Click an open end of duct, then another: duct joins them - a straight or a jog when they are in line, an elbow when they cross, else the fewest square turns round to it - at the first end\'s size.' }),
  scmd('takeoff.extend', 'Extend', 'extend', (app) => ws(app).mod.startExtendTool(), { enabled: hasJob, tip: 'Draw more duct from an end: click the end cap (or the straight at the end), then where the duct goes; a last click on a duct, an end, a box, a unit or an air device connects it.' }),
  scmd('takeoff.branch', 'Add Branch', 'duct-tap', (app) => ws(app).mod.startPointTool('branch'), { enabled: hasJob, tip: 'Click on a straight where a new branch taps on, then where it runs; its size is set in PROPERTIES.' }),
  scmd('takeoff.accessory', 'Add Accessory', 'duct-damper', (app) => ws(app).mod.startPointTool('accessory'), { enabled: hasJob, tip: 'Click on a straight to put a damper in it there; PROPERTIES > Type makes it an access door, a splitter, a fire damper or another damper.' }),
  // (round 7) a riser off a duct's top, the duct carrying on: the shop's tee up, AlmostCAM's Rising branch straight
  scmd('takeoff.teeUp', 'Tee Up (Riser)', 'duct-tee', (app) => ws(app).mod.startAddFitting(null, TEE_UP), { enabled: hasJob, tip: 'Click on a straight: a riser rises off its top to the roof and the duct carries on through. Type the riser\'s size and the unit it goes up to (RTU-1): the unit stands on the roof over it.' }),
  // (round 7) a drop off a duct's bottom to the unit under it, the duct carrying on: an air handler on the floor
  scmd('takeoff.teeDown', 'Tee Down (Drop)', 'duct-tee', (app) => ws(app).mod.startAddFitting(null, TEE_DOWN), { enabled: hasJob, tip: 'Click on a straight: a drop goes down off its bottom to the unit under it and the duct carries on through. Type the drop\'s size and the unit (AHU-3): the unit stands on the floor under it.' }),
  // (0.91.0) hangers: laid out at the shop's spacing from SMACNA's tables, added by hand, shown or put away
  scmd('takeoff.layoutHangers', 'Lay Out Hangers', 'tk-hanger', (app, a) => {
    const w = ws(app);
    const lines = a?.runs || [...new Set(w.mod.picks.map((p) => p.ref?.run).filter(Boolean))];
    return w.layoutHangersNow(lines.length ? lines : null);
  }, { enabled: hasJob, tip: 'Hang every built duct line (or the lines picked) at the spacing in Takeoff Standards > Hangers: a hanger within 2 ft of each elbow and 4 ft of each branch, the rest evenly, sized from your hanger tables (Hanger Tables…), rods up to the structure. The ones placed or moved by hand stay.' }),
  scmd('takeoff.addHanger', 'Add Hanger', 'tk-hanger-add', (app) => ws(app).mod.startPointTool('hanger'), { enabled: hasJob, tip: 'Click on a duct where a hanger goes, one each click (Esc stops). A hanger placed by hand stays when the hangers are laid out again.' }),
  scmd('takeoff.hangersShow', 'Hangers', 'tk-hanger', (app) => { const w = ws(app); w.setHangersShown(!w.hangersShown); }, { enabled: (app) => inTakeoff(app) && !!ws(app).job?.hangers, tip: 'Show or hide the hangers.' }),
  scmd('takeoff.hangerSettings', 'Hanger Settings…', 'gear', (app) => openPreferences(app, 'Takeoff Standards', { section: 'hangers' }), { tip: 'Takeoff Standards > Hangers: the hanger the shop uses on rectangular and round duct, the spacing, how far the rods stand off the duct, the smallest rod, strut or angle.' }),
  scmd('takeoff.hangerTables', 'Hanger Tables…', 'tk-hanger', (app) => hangerTablesCmd(app), { noRepeat: true, tip: 'The hanger tables your shop works from (spacings, rod and strap sizes, loads, trapeze members, struts): type them in from your own book, or import a file. AlmostCAD carries none, and the hanger tools stay off until they are in.' }),
  scmd('takeoff.heights', 'Heights…', 'duct-offset', (app) => ws(app).mod.heightsDialog(), { enabled: hasJob, tip: 'The ceiling and the structure, and the duct lines\' heights worked out again: tight under the structure, the smaller dropping under the bigger where they cross.' }),
  scmd('takeoff.props', 'Properties', 'gear', (app) => { const m = ws(app).mod; m.propsClosed = false; m.renderProps(); if (!m.picks.length) toast('Pick a fitting or a duct line to see its properties', 'info'); }, { tip: 'Show the PROPERTIES panel of what is picked.' }),
  // send
  scmd('takeoff.jductcam', 'Send to AlmostCAM', 'send-jductcam', (app) => ws(app).sendJductcam(), { enabled: hasJob, tip: 'The fittings of what is built, as edited, to AlmostCAM as a job (offsets with their rise; what was deleted is not sent).' }),
  scmd('takeoff.design', 'Send to Design', 'send-design', (app) => openSendToDesign(ws(app)), { enabled: hasJob, tip: 'The duct of what is built, or of the duct lines picked, as DESIGN\'s duct fittings where TAKEOFF has them: a component for each line, a body for each fitting, for shop drawings and flat patterns. Sending again updates them.' }),
  scmd('takeoff.save', 'Save Takeoff…', 'save', (app) => ws(app).saveTakeoffJson(), { enabled: hasJob, tip: 'The takeoff with its edits as a .json (Open Takeoff opens it again, heights and fittings as they were left).' }),
  // check
  scmd('takeoff.check', 'Check Now', 'tk-check', (app) => {
    const w = ws(app);
    w.runChecksNow();
    w.filter = 'problems';
    w.showPanel();
    w.renderPanel();
    const t = tally(w.problems);
    const words = `${t.error} problem${t.error === 1 ? '' : 's'} · ${t.warn} to check${t.info ? ` · ${t.info} note${t.info === 1 ? '' : 's'}` : ''}`;
    toast(w.problems.length ? words : w.shown ? w.nothingFoundText() : 'Nothing built yet', t.error + t.warn ? 'warn' : 'info', 2500);
  }, { enabled: hasJob, tip: 'Run the checks on what is built: connections, the ceiling, duct lines crashing into each other, air flow, counts against the schedules.' }),
  scmd('takeoff.next', 'Next Problem', 'tk-next', (app) => ws(app).nextProblem(1), { enabled: hasJob, tip: 'Go to the next problem the checks found (the view goes there).' }),
  scmd('takeoff.prev', 'Previous Problem', 'tk-next', (app) => ws(app).nextProblem(-1), { enabled: hasJob, hidden: true }),
  scmd('takeoff.pressure', 'Pressure Drop…', 'tk-pressure', (app) => openPressureDrop(ws(app)), { enabled: hasJob, tip: 'Each system as built, from a box\'s discharge, a unit or a riser: the air each piece carries, its speed and friction, each fitting\'s loss and where its coefficient came from, the loss to every air device, the farthest one (what the box or fan must make up) and what each balancing damper takes up. Set the job\'s altitude and air temperature in the window.' }),
  scmd('takeoff.makeup', 'Make-Up Air…', 'tk-makeup', (app) => openMakeupAir(ws(app)), { enabled: hasJob, tip: 'Sets each zone\'s exhaust against its make-up air, zone by zone (a zone is a group of rooms you name): the exhaust devices and fans, the make-up devices and units, what is short or over its band, and the heat to warm the make-up air once you give the winter and indoor temperatures.' }),
  scmd('takeoff.corrections', 'Engine Corrections…', 'export', (app) => ws(app).exportCorrections(), { enabled: hasJob, tip: 'Save what you corrected against what the engine read (lines deleted or drawn, systems, connections, sizes, runouts, flex), with both takeoffs, as a file to train the engine with.' }),
  scmd('takeoff.tags', 'Problem Tags', 'tk-tags', (app) => { const w = ws(app); w.setTags(!w.showTags); }, { tip: 'Show or hide the tags on the problems in the view.' }),
  scmd('takeoff.panel', 'Takeoff Panel', 'takeoff', (app) => { const w = ws(app); w.setPanelShown(!!w.panelClosed); }, { tip: 'Show or hide the TAKEOFF panel: the list, the checks and Play.' }),
  // settings
  scmd('takeoff.liner', 'Duct Liner…', 'duct-liner', (app) => ws(app).mod.linerDialog(), { enabled: hasJob, tip: 'The job\'s duct liner and whether the drawings\' sizes are clear inside: a lined duct\'s sheet metal is then bigger by its liner on every side (24x12 with a 1" liner: 26x14).' }),
  // (0.90.0) the job's spec read into its standards (DRAWING's Read Spec)
  scmd('takeoff.readSpec', 'Read Spec…', 'dw-spec', (app, a) => readSpecCmd(app, a), { enabled: hasJob, tip: 'Open the job\'s Division 23 duct spec and accept what it says into the job\'s standards and the shop drawing\'s construction table: each system\'s pressure, seal and leakage classes, the leakage tests, the lightest gauge, the longest flex and where the volume dampers go, each with its page. A plain search of the spec\'s words, no AI.' }),
  scmd('takeoff.standards', 'Takeoff Standards…', 'gear', (app) => openPreferences(app, 'Takeoff Standards'), { tip: 'The numbers the takeoff is built and checked with: air speeds, transition angles, room under the ceiling, flex length, clash tolerance — and which checks run.' }),
  // the DUCT tab's tools
  ...Object.keys(FIT_TOOLS).map(fitTool),
];

export const TAKEOFF_WORKSPACE = {
  label: 'TAKEOFF', icon: 'takeoff',
  pins: ['takeoff.openTakeoff', 'takeoff.openSheet', 'takeoff.play', 'takeoff.step', 'takeoff.next', 'takeoff.csv'],
  tabs: [
    { id: 'sheets', label: 'SHEETS', groups: [
      { label: 'TAKEOFF', buttons: ['takeoff.openTakeoff', 'takeoff.remove'], menu: ['takeoff.openTakeoff', 'takeoff.remove'] },
      { label: 'SHEET', buttons: ['takeoff.openSheet', 'takeoff.lineUp'], menu: ['takeoff.openSheet', 'takeoff.lineUp', 'takeoff.sheetShow', '-', 'takeoff.openBackSheet', 'takeoff.lineUpBack', 'takeoff.backSheetShow', 'takeoff.removeBackSheet'] },
    ] },
    { id: 'build', label: 'BUILD', groups: [
      { label: 'ENGINE', buttons: ['takeoff.play', 'takeoff.step', 'takeoff.all', 'takeoff.restart'], menu: ['takeoff.play', 'takeoff.step', 'takeoff.all', 'takeoff.restart'] },
      { label: 'SEND', buttons: ['takeoff.jductcam', 'takeoff.design', 'drawing.newShop', 'takeoff.csv', 'takeoff.ifc', 'takeoff.save'], menu: ['takeoff.jductcam', 'takeoff.design', 'drawing.newShop', 'takeoff.csv', 'takeoff.ifc', 'takeoff.save'] },
    ] },
    { id: 'duct', label: 'DUCT', groups: [
      { label: 'RECT', buttons: asTool(designGroup('RECT').buttons), menu: [...asTool(designGroup('RECT').menu), '-', 'takeoff.teeUp', 'takeoff.teeDown'] },
      { label: 'ROUND', buttons: asTool(designGroup('ROUND').buttons), menu: asTool(designGroup('ROUND').menu) },
      { label: 'EQUIPMENT', buttons: ['takeoff.airDevice', 'takeoff.unit'], menu: ['takeoff.airDevice', 'takeoff.unit', '-', 'takeoff.flex'] },
      { label: 'ALMOSTCAM', buttons: ['takeoff.addFitting', 'takeoff.jductcam'], menu: ['takeoff.addFitting', '-', 'takeoff.jductcam'] },
    ] },
    { id: 'modify', label: 'MODIFY', groups: [
      { label: 'EDIT', buttons: ['takeoff.move', 'takeoff.rotate', 'takeoff.copy', 'takeoff.paste', 'takeoff.disconnect', 'takeoff.delete'], menu: ['takeoff.move', 'takeoff.rotate', 'takeoff.copy', 'takeoff.copyMove', 'takeoff.paste', '-', 'takeoff.disconnect', 'takeoff.delete', '-', 'takeoff.pin', 'takeoff.unpin', '-', 'takeoff.props'] },
      { label: 'DUCT', buttons: ['takeoff.duct', 'takeoff.addFitting', 'takeoff.flex', 'takeoff.split'], menu: ['takeoff.duct', 'takeoff.addFitting', 'takeoff.flex', '-', 'takeoff.split', 'takeoff.extend', 'takeoff.fill', 'takeoff.branch', 'takeoff.accessory', 'takeoff.teeUp', 'takeoff.teeDown'] },
      { label: 'HEIGHTS', buttons: ['takeoff.heights'], menu: ['takeoff.heights'] },
      { label: 'HANGERS', buttons: ['takeoff.layoutHangers', 'takeoff.addHanger'], menu: ['takeoff.layoutHangers', 'takeoff.addHanger', '-', 'takeoff.hangersShow', 'takeoff.hangerSettings', 'takeoff.hangerTables'] },
    ] },
    { id: 'check', label: 'CHECK', groups: [
      { label: 'PROBLEMS', buttons: ['takeoff.check', 'takeoff.next', 'takeoff.tags'], menu: ['takeoff.check', 'takeoff.next', 'takeoff.prev', 'takeoff.tags'] },
      { label: 'COORDINATE', buttons: ['takeoff.loadModel', 'takeoff.clashCheck', 'building.toTakeoff', 'takeoff.markWall'], menu: ['takeoff.loadModel', 'takeoff.modelPlacement', 'takeoff.clashCheck', 'building.toTakeoff', '-', 'takeoff.markWall', 'takeoff.ratedWalls'] },
      { label: 'AIR', buttons: ['takeoff.pressure', 'takeoff.makeup'], menu: ['takeoff.pressure', 'takeoff.makeup'] },
      { label: 'ENGINE', buttons: ['takeoff.corrections'], menu: ['takeoff.corrections'] },
    ] },
    { id: 'settings', label: 'SETTINGS', groups: [
      { label: 'STANDARDS', buttons: ['takeoff.liner', 'takeoff.readSpec', 'takeoff.standards'], menu: ['takeoff.liner', 'takeoff.readSpec', 'takeoff.standards'] },
      { label: 'DISPLAY', buttons: ['takeoff.sheetShow', 'takeoff.tags'], menu: ['takeoff.sheetShow', 'takeoff.backSheetShow', 'takeoff.tags', 'takeoff.panel'] },
    ] },
  ],
};

export const TAKEOFF_RING = {
  ring: ['repeat', 'takeoff.step', 'takeoff.next', 'undo', 'redo', 'takeoff.play', 'takeoff.lineUp', 'takeoff.check'],
  list: ['takeoff.openTakeoff', 'takeoff.openSheet', 'takeoff.loadModel', '-', 'takeoff.all', 'takeoff.restart', '-', 'takeoff.heights', 'takeoff.clashCheck', '-', 'takeoff.jductcam', 'takeoff.design', 'takeoff.csv', 'takeoff.ifc', 'takeoff.tags', '-', 'takeoff.standards'],
};

export function registerTakeoffTools(app) {
  app.register(TAKEOFF_COMMANDS);
  WORKSPACES.takeoff = TAKEOFF_WORKSPACE;
  app.markingRings = app.markingRings || {};
  // the right-click list starts with what can be done to what is picked (Move, Rotate, Draw Duct from Here...)
  app.markingRings['ws:takeoff'] = { ...TAKEOFF_RING, listFn: () => app.takeoffWs?.mod?.contextItems() || [] };
  app.takeoffWs = new TakeoffWorkspace(app);
  (app.workspaceViews ||= {}).takeoff = app.takeoffWs;
  // the display toggles show their ticks in the group menus
  const sheetToggle = () => { const w = app.takeoffWs; return { label: 'Sheet', icon: 'tk-sheet', checked: !!w.data?.sheet && w.sheetShown !== false, disabled: !w.data?.sheet, action: () => app.runCommand('takeoff.sheetShow') }; };
  const backToggle = () => { const w = app.takeoffWs; return { label: 'Background Sheet', icon: 'tk-backsheet', checked: !!w.data?.backSheet && w.backShown !== false, disabled: !w.data?.backSheet, action: () => app.runCommand('takeoff.backSheetShow') }; };
  const tagsToggle = () => ({ label: 'Problem Tags', icon: 'tk-tags', checked: app.takeoffWs.showTags, action: () => app.runCommand('takeoff.tags') });
  const panelToggle = () => ({ label: 'Takeoff Panel', icon: 'takeoff', checked: !app.takeoffWs.panelClosed, action: () => app.runCommand('takeoff.panel') });
  const hangersToggle = () => { const w = app.takeoffWs; return { label: 'Hangers', icon: 'tk-hanger', checked: !!w.job?.hangers && w.hangersShown, disabled: !w.job?.hangers, action: () => app.runCommand('takeoff.hangersShow') }; };
  for (const t of TAKEOFF_WORKSPACE.tabs) {
    for (const g of t.groups) {
      if (g.label === 'DISPLAY') g.menuFn = () => [sheetToggle(), backToggle(), hangersToggle(), tagsToggle(), panelToggle()];
      if (g.label === 'HANGERS') g.menuFn = () => [...menuItems(app, ['takeoff.layoutHangers', 'takeoff.addHanger']), { sep: true }, hangersToggle(), ...menuItems(app, ['takeoff.hangerSettings', 'takeoff.hangerTables'])];
      if (g.label === 'SHEET') g.menuFn = () => [...menuItems(app, ['takeoff.openSheet', 'takeoff.lineUp']), { sep: true }, sheetToggle(), { sep: true }, ...menuItems(app, ['takeoff.openBackSheet', 'takeoff.lineUpBack']), backToggle(), ...menuItems(app, ['takeoff.removeBackSheet'])];
      if (g.label === 'PROBLEMS') g.menuFn = () => [...menuItems(app, ['takeoff.check', 'takeoff.next', 'takeoff.prev']), { sep: true }, tagsToggle()];
    }
  }
}
