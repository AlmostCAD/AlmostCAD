// The automation API behind the MCP bridge (Claude driving JDCAD): every tool in tools.js is a method of the same
// name. Modeling goes through the real command dialogs (open the dialog, fill the inputs, press OK), so every change
// previews, validates, lands on the timeline and undoes exactly like one made by hand.
//
//   app.automation.call(method, params) -> Promise<{ok: true, result} | {ok: false, error}>
//
// Calls run one at a time. The app emits 'automation' {phase: 'start' | 'end', entry} for the activity indicator, and
// `log` keeps the recent calls. Nothing here asks the user anything: a call that would need a decision (unsaved
// changes, an open dialog of the user's) fails with a message that says what to do instead.
import { motionRoute, setJointValue, jointMoveWords } from '../motion/paramMove.js'; // 0.114.0
import { tempOn } from '../drawings/temphide.js';
import * as THREE from 'three';
import { uid } from '../core/events.js';
import { isValidParamName } from '../core/expr.js';
import { Doc } from '../doc/document.js';
import { findOpen } from '../doc/openDocs.js';
import { pickWords } from '../doc/pickwords.js';
import { newSketchData, pt } from '../sketch/model.js';
import { planeFromItem, cplaneRefusal } from '../commands/sketch.js';
import { sketchToDXF } from '../commands/index.js';
import { flatToDXFReport } from '../sheet/flat.js';
import { overkillWords } from '../io/overkill.js';
import { STANDARDS as SHEET_STANDARDS } from '../sheet/rules.js';
import { groupCutList, cutListCSV, FRAME_STANDARDS } from '../frames/cutlist.js';
import { createDrawing, drawingPrintJob, drawingDxfText } from '../drawings/commands.js';
import { hiddenAnnots } from '../drawings/viewhide.js';
import { createShopDrawing } from '../drawings/shopdrawing.js';
import {
  shopScale, scaleWords, SHOP_SCALE_WORDS, checkBox, cropRecord, cropOfBox, applyCrop, clearCrop, itemBoxes, piecesIn, holdsDuct, planAt, planViewRecord, placePlanView,
  areaOf, applyPlanEdit, renumber, numberValue, numberTaken, setPieceNumber, numberChange, TABLE_KINDS, tableWords, tableRecord, addTable, shopTableSize, freeSpot,
  deletionOf, applyDeletion, attachedTo, deleteSheetAt, sheetCount, addSheetTo, setTitleFields, titleOf, TITLE_FIELDS, personFieldsRefusal, pageArgs, page, problemRows,
  pieceRow, viewRow as viewRowOf, sectionCut, sectionEdit,
} from '../drawings/sheetops.js';
import { SECTION_DEPTH, SECTION_DEPTH_MIN, SECTION_DEPTH_MAX } from '../drawings/ductsection.js';
import { drawingNumbers, sheetBoxes } from '../drawings/shoppieces.js';
import { SHOP_SHEETS, PLAN_MARGIN } from '../drawings/shopstrips.js';
import { BACK_GROUPS, ARCH_ONLY } from '../drawings/sheetbg.js';
import { DETAIL_LEVELS } from '../drawings/ductplan.js';
import { labelText } from '../drawings/ductlabels.js';
import {
  parseLabelId, labelState, moveOverride, turnOverride, rotOverride, leaderOverride, endOverride, unbendOverride, hideOverride, textOverride, putOverride,
  repeatOf, tagThing, tagInfo, applyTags, tagAllPlan, applyTagAll, tagCounts, rotOf as tagRot, spotAnchorOn, runMiddle, spotRecord, spotLines, SPOT_SHOWS,
  refCatalog, resolveRef, linearDim, dimWords, quickChain, quickDimRecords, quickRefs, noteRecord, NOTE_SIZES, DRAFT_KINDS, draftRecord, draftEcho, draftKeys, draftsMoved,
  draftsTurned, draftBox, dimRow as annotDimRow, noteRow, cloudRow, refRows, refWords, KIND_LABELS,
} from '../drawings/annotops.js';
import { TAG_CATS, TAG_ORIENTS } from '../drawings/tagging.js';
import { ALIGNS } from '../drawings/alignment.js';
import { alignPlan, applyMoves } from '../drawings/aligncmds.js';
import { frameOf, paperFrame } from '../drawings/draft.js';
import { snapshotsOf, changesOf as issueChangesOf, planLabels, issueSet, issuePreview, applyCloudChanges, cloudRecord, issuedRevs, sheetName as issueSheetName, ISSUE_WORDS } from '../drawings/issuecmds.js';
import { nextRevision, lastIssueOf } from '../drawings/revisions.js';
import { tableSize, layoutDim } from '../drawings/render.js';
import { sideVector, dimFrame, placeLinear, dimBoxes, linearOffset, dimBase } from '../drawings/dimplace.js'; // 0.118.0 c118d
import { BREAK_SIZE } from '../drawings/dimbreak.js'; // 0.118.0 c118d
import { changesOf } from '../drawings/changespanel.js';
import { changesTable } from '../drawings/contractchanges.js';
import { partsList } from '../drawings/partslist.js';
import { readSpecBytes, acceptSpec } from '../drawings/specops.js';
import { planSpec, targetsFor, stdLines, ductStd } from '../drawings/specapply.js';
import { findingWhat } from '../drawings/specread.js';
import { renderSheetSVG } from '../drawings/render.js';
import { host } from '../io/host.js';
import { NEW_EXPORT_FORMATS, FOREIGN_EXTS, exportData, openForeignPath } from './fileformat-tools.js'; // --- 0.113.0 c114i ---
import { designName } from '../io/designfile.js';
// --- 0.113.0 c114v --- version history (app/versions.js, doc/versions.js)
import { versionRows, entryOf } from '../doc/versions.js';
import { sourceOf } from '../app/versions.js';
import { VIEWS, capturePicture, turnTo } from '../view/capture.js';
import { TOOL_NAMES, TOOLS } from './tools.js';
import { unknownArgs } from './argcheck.js'; // 0.118.0 B8x
import { GRAPHICS_PRESETS, DISPLAY_ENVIRONMENTS, EFFECTS } from '../render/display.js';
import * as SC from '../render/sceneSettings.js';
import { ENV_GROUPS, ENVIRONMENTS, CATALOGUE as CATALOGUE_ENVS, environmentByWords, environmentLabel, myEnvFile, myEnvLabel, myEnvLabels } from '../render/environments.js';
import { captureRender } from '../render/capture.js';
import { AutomationError, checkPath, OTHER_FILE_KINDS } from './paths.js';
import { drawingSymbols } from './drawsyms.js'; // --- 0.113.0 c115d ---
import { drawingLayout } from './drawlayout.js'; // 0.118.0 c118v
// --- 0.113.0 c115r ---
import { RENDER_ANIM_METHODS, renderAnimSummary } from './renderanim.js';
import { cutTool } from '../cut/ai.js'; // 0.116.0 c116n
import { printTool } from '../print/ai.js'; // c120m
import { meshReportOf } from './meshReport.js'; // c120m fix round
import { camTool } from '../cam/ai.js'; // c121c

/** create_drawing with dimensions: the least room between the views (paper inches). */
const MIN_DIM_SPACING = 1.5;
/** Tools that read the design's geometry from the engine (they cannot answer while the design is not in it). */
const NEEDS_ENGINE = new Set(['get_body', 'find_geometry', 'measure', 'flat_pattern', 'cut_list', 'bill_of_materials', 'fab_check',
  'crash_check', 'drawing_dimensions', 'create_drawing', 'export', 'export_drawing', 'shop', 'build_steps', 'explode', 'cut' /* 0.116.0 c116n */, 'print' /* c120m */, 'cam' /* c121c */]);
const STALE_MESSAGE = 'The geometry engine keeps stopping on this design, so the design is not in it: undo the last change (undo), or save the design, close and open AlmostCAD again';
import { applySketchSpec, SketchSpecError } from './sketchgen.js';
import { sketchFonts, autoConstrainSpec, sketchMoreRow, MORE_KINDS } from './sketch113.js';
import { machineAxes } from '../motion/values.js';
import { ASM114_ACTIONS, asm114Action } from './asm114.js'; // 0.113.0 c114j
import { moveOffsets, clearOffsets, autoGap } from '../motion/explode.js';
import { searchParts, partInfo, partFamily, PART_FAMILIES, PART_MATERIALS } from '../parts/catalog.js';
import { billOfMaterials, bomCSV } from '../parts/bom.js';
import { MATERIALS, materialById, findMaterial } from '../parts/materials.js';
import { APPEARANCES } from '../render/appearances.js';
import * as AL from '../render/appearanceLayers.js';
import { stepSeconds, timing } from '../motion/study.js';
import { runCrashCheck } from '../motion/crash.js';
import { did, DEFAULT_STYLE, LINEAR_PRECISIONS, ANGULAR_PRECISIONS, linearPrecisionText, angularPrecisionText, ORIENTS, nextLetter, dimDisplay } from '../drawings/model.js';

/** A Linear Precision given as "1/32" or 32: the denominator (one of 1/2 .. 1/128). */
function linearDenom(v, what) {
  if (v === undefined || v === null || v === '') return null;
  const m = /^\s*1\s*\/\s*(\d+)\s*$/.exec(String(v));
  const d = m ? Number(m[1]) : Number(v);
  if (!LINEAR_PRECISIONS.includes(d)) fail(`${what}: one of ${LINEAR_PRECISIONS.map(linearPrecisionText).join(', ')}`);
  return d;
}
/** An Angular Precision given as decimal places (0 .. 8) or as the dialog shows it ("0", "0.1", "0.12" ...): the places. */
function angularPlaces(v, what) {
  if (v === undefined || v === null || v === '') return null;
  const t = String(v).trim();
  const d = /^0\.\d+$/.test(t) ? t.length - 2 : /^\d+$/.test(t) ? Number(t) : NaN;
  if (!ANGULAR_PRECISIONS.includes(d)) fail(`${what}: decimal places of a degree, 0 to 8 (or as the dialog shows them: 0, 0.1, 0.12 ...)`);
  return d;
}
/** A drawing's Document Settings precisions as the dialog shows them. */
function documentSettings(dw) {
  const st = { ...DEFAULT_STYLE, ...(dw.style || {}) };
  return { linear_precision: linearPrecisionText(st.denom || 16), angular_precision: angularPrecisionText(st.angDecimals ?? 0) };
}
import { partsToString } from '../drawings/dimtext.js';
import { dimListText } from '../drawings/tolerance.js';
import { HOLE_DENOM } from '../drawings/autodim.js';
import { fabCheck, stepNames } from '../fab/run.js';
import { machinesText } from '../fab/report.js';
import { buildPackage, writePackage } from '../fab/package.js';
import { invertRigid, applyPoint } from '../kernel/xform.js';
import { ductEnds } from '../commands/duct.js';
import { axisName } from '../duct/frame.js';
import { buildSheetsJobFor, buildPageFor, BuildNote } from '../motion/buildExport.js';
import { RefError, Topology, findFeature, findSketch, findBody, findBodyList, bodyPath, resolveItems, findGeometry, outerRegions, stateIndex } from './refs.js';
import { leastWords as simLeast, fmtSpan as simSpan, loadWords as loadWordsOf, sig as simSig } from '../sim/results.js';
import { GRADES as SIM_GRADES, gradeByKey as simGradeByKey, defaultGrade as simDefaultGrade } from '../sim/run.js';
import * as SimDoc from '../sim/doc.js';
import { simReportHTML } from '../sim/report.js';
const simGradeName = (k) => simGradeByKey(k)?.name || k;
import { SIM117_ACTIONS, newTypedStudy, solidAction, studyState, RESULT_WORDS as SIM_RESULT_WORDS, TYPE_OUT as SIM_TYPE_OUT } from './sim117.js'; // (c117s)
import { GEN117_ACTIONS, genAction } from './gen117.js'; // --- 0.113.0 c117g --- generative design through the simulation tool
import { studyReportHTML } from '../sim/report117.js'; // (c117s)
import { isSolid as simIsSolid } from '../sim/solidStudy.js'; // (c117s)
import { MACHINE_TYPES } from '../shop/layout.js';
import { machineLabel } from '../shop/floor.js';
import { ptPerFtOf, jobToDesign, parseSize, sizeText, findItem } from '../takeoff/job.js';
import { hangerRules, hangerLanding, rodText } from '../takeoff/hangers.js';
import { SCOPE_KEYS, SCOPE_MAX, scopeText, scopeOf, setScope } from '../takeoff/scopes.js';
import { refOf, refItem } from '../takeoff/edit.js';
import { pressureDrop } from '../takeoff/pressure.js';
import { jobAir } from '../takeoff/air.js';
import { makeupAir } from '../takeoff/makeup.js';
import { ratedWalls as ratedWallsOf, ratingWords } from '../takeoff/ratedwalls.js';
import * as takeoffEdits from '../takeoff/edit.js';
import { fittingChoices, pickedFitting, defaultAccessory, accessoryLength, rolesOf } from '../takeoff/jductcam.js';
import { VOLUME_DAMPERS } from '../takeoff/accessories.js';
import { IFC_GROUPS, IFC_SCHEMAS } from '../takeoff/ifc.js';
import { ifcSettings, ifcOfWorkspace } from '../takeoff/ifcui.js';
import { TRADES } from '../takeoff/ifcmesh.js';
import { levelsOf as buildingLevels, listElements as buildingList, propertiesOf as buildingProps, roomsOf as buildingRooms, KIND_LABEL as BUILDING_KIND_LABEL, KINDS as BUILDING_KINDS } from '../building/index.js';
import { useRoomsInTakeoff } from '../building/useRooms.js';
import { plan as buildingPlan, ToolRefusal as BuildingRefusal, typesOf as buildingTypes, TYPE_KINDS as BUILDING_TYPE_KINDS, ACTIONS as BUILDING_DRAW_ACTIONS, parseLength as buildingLength, ftIn as buildingFtIn } from '../building/aitool.js';
import { buildingSource } from '../building/liveHost.js';
import { buildingPicture } from '../building/picture.js';
import { buildingIfcOf, buildingIfcSettings, ifcWords as buildingIfcWords } from '../building/ifcui.js';
import { reportOf as buildingReport, DEFAULT_LEVELS as BUILDING_DEFAULT_LEVELS } from '../building/index.js';
import { extraFields, ACCESSORY_TYPES, known, shapeKey, fittingSpec } from '../duct/jdfittings.js';

/** A file's full path on this PC (C:\\..., \\\\server\\..., /...), not a bare name. */
const isFullPath = (p) => typeof p === 'string' && /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(p);
/** The path an action was given, or the refusal that says what to give (and not a system error). */
function fullPath(path, what, example) {
  if (typeof path !== 'string' || !path.trim()) fail(`path: give the full path of ${what} on this PC (${example})`);
  if (!isFullPath(path)) fail(`path: give the full path of ${what} on this PC (${example}); "${path}" is not a full path`);
  return path;
}
/** A system error from reading or writing a file, in a plain sentence. */
function fileWords(e, path, { writing = false } = {}) {
  const m = String(e?.message || e || '');
  if (/ENOENT|no such file/i.test(m)) return writing ? `The folder for ${path} does not exist: make it first, or give a path in a folder that is there` : `No file at ${path}`;
  if (/EISDIR|is a directory/i.test(m)) return `${path} is a folder, not a file`;
  if (/EACCES|EPERM|permission/i.test(m)) return `AlmostCAD may not ${writing ? 'write' : 'read'} ${path}: it is locked or in a protected folder`;
  if (/absolute path/i.test(m)) return `path: give the full path of the file on this PC (${path} is not one)`;
  if (/EBUSY|in use/i.test(m)) return `${path} is open in another program: close it and try again`;
  return m;
}

/** What load did about the sheet under the takeoff (sheet_note). */
const SHEET_NOTES = {
  swapped: 'the sheet under it is now the page of its drawing set it was read from',
  'other-page': 'the sheet under it is another page of its drawing set (open the takeoff\'s page with action "sheet")',
  found: 'its sheet PDF was found next to the takeoff file and put under it',
  dropped: 'the sheet that was under the takeoff before is taken out: this takeoff does not name it (action "sheet" puts its own sheet under it)',
};
/** What a takeoff that is not all read yet means for the answers (load plays it, so the first answers come early). */
const readNote = (w) => `${w.shown} of ${w.total} items are read${w.player?.playing ? ' (it is playing: more are read every second)' : ''}: problems and pieces cover only those. {"action": "all"} reads the rest now.`;
/** An item that cannot be listed or edited: not read yet, or not in the takeoff at all. */
function notBuilt(w, key, lead = '') {
  if (w.order.includes(key)) fail(`${lead}${key} is not read yet (${w.shown} of ${w.total} read): call {"action": "all"} to read everything, or {"action": "step"} to read the next item`);
  fail(`${lead}${key} is not in the takeoff (its items: ${w.order.slice(0, 24).join(', ')}${w.order.length > 24 ? ', ...' : ''})`);
}

/**
 * Where a point lands on a duct's straight (the ref's own straight, else the nearest) and how far off it was: a point is
 * taken onto the duct, but one farther off than half the duct's width plus 6 inches is refused (a wrong point is not
 * quietly put somewhere else). -> { run, seg, point_in: [x, y], off_in } (inches)
 */
function landOn(w, runId, seg, point, what) {
  const run = w.job.runs.find((x) => x.id === runId);
  if (!run) fail(`${what}: ${runId} is not in the takeoff`);
  let c;
  if (Number.isInteger(seg) && run.pts[seg + 1]) {
    const a = run.pts[seg], b = run.pts[seg + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / L2));
    const q = [a[0] + dx * t, a[1] + dy * t];
    c = { seg, at: q, dist: Math.hypot(point[0] - q[0], point[1] - q[1]) };
  } else c = closestOnRun(run, point);
  const half = (run.segs[c.seg]?.size?.w || 0) / 2;
  const r1 = (v) => Math.round(v * 10) / 10;
  if (c.dist > half + 6) {
    const a = run.pts[c.seg], b = run.pts[c.seg + 1];
    fail(`${what}: [${point.map(r1).join(', ')}] is ${r1(c.dist)} inches off ${runId}'s straight (it runs from [${a.map(r1).join(', ')}] to [${b.map(r1).join(', ')}], in inches): a point can be at most half its width plus 6 inches (${r1(half + 6)}) off it. Points are inches; the takeoff JSON's plan points are feet`);
  }
  return { run: runId, seg: c.seg, point_in: [r1(c.at[0]), r1(c.at[1])], off_in: r1(c.dist) };
}

/**
 * The refusal of a system change, in the names the AI wrote: the lines take their system's name (SA-B returned is RA-B),
 * so the check named runs that were never written. Says which lines clash and what to do. ids: the lines it changed.
 */
function systemClash(w, why, ids, sys) {
  const m = /^That would break the takeoff: (\S+) \((\w+)\) taps onto (\S+) \((\w+)\)/.exec(why);
  if (!m) return `${why}: a duct and the ducts tapped or teed on it are one system. Change them together (pieces: every line of the branch tree), or disconnect the branch first (op "disconnect")`;
  const j = JSON.parse(JSON.stringify(w.job));
  takeoffEdits.setSystem(j, ids, sys);
  const back = {};
  for (const [a, b] of nameBySystem(j, ids)) back[b] = a;
  const name = (id) => (back[id] ? `${back[id]} (it would be called ${id} as ${SYSTEMS[sys]?.label || sys})` : id);
  const word = (c) => SYSTEMS[c]?.label || c;
  return `system: ${name(m[1])} is ${word(m[2])} and taps onto ${name(m[3])}, which is ${word(m[4])}: a duct and the ducts tapped or teed on it are one system. Change them together (pieces: every line of the branch tree, one edit), or disconnect the branch first (op "disconnect")`;
}

const r1d = (v) => Math.round(v * 10) / 10;
/**
 * A height as the AI writes it: inches (a number, or "114"), or text like 9'-6", 9' 6", 9.5', 114". -> inches, null when
 * left out; refuses what is not a height (one word for every height: the evaluator's "Unknown parameter" was no answer).
 */
function heightIn(v, what, app, { positive = true } = {}) {
  if (v === undefined || v === null || v === '') return null;
  const bad = () => fail(`${what}: ${typeof v === 'string' ? `"${v}"` : String(v)} is not a height (give 9'-6" or inches)`);
  let n = NaN;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') {
    const t = v.trim().replace(/[”″]/g, '"').replace(/[’′]/g, "'");
    let m;
    if (/^-?\d+(\.\d+)?$/.test(t)) n = Number(t);
    else if ((m = /^(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)$/i.exec(t))) n = Number(m[1]);
    else if ((m = /^(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)(?:\s*-?\s*(\d+(?:\.\d+)?)(?:\s+(\d+)\/(\d+))?\s*(?:"|in|inch|inches)?)?$/i.exec(t))) n = Number(m[1]) * 12 + (m[2] ? Number(m[2]) + (m[3] ? Number(m[3]) / Number(m[4]) : 0) : 0);
    else { try { n = app.doc.evalExpr(t, 'length'); } catch { n = NaN; } }
  }
  if (!Number.isFinite(n)) bad();
  if (positive && !(n > 0)) fail(`${what}: a height above the floor (inches, or text like 9'-6"), not ${r1d(n)}`);
  return n;
}

/** (0.105.0) One of the takeoff's problems as the tool answers it: a Rated walls row that can be fixed carries its `key` (fix_rated takes it). */
export const problemView = (p) => ({ kind: p.kind, ...(p.fix?.do ? { fix: 'fix_rated', key: p.key } : {}), severity: p.sev === 'warn' ? 'warning' : p.sev === 'info' ? 'note' : 'error', text: p.text, ...(p.sub ? { detail: p.sub } : {}), items: p.items, ...(p.at ? { at_inches: p.at.map((v) => Math.round(v)) } : {}) });

/** (0.105.0) The building tool's actions (tools.js `building`). */
export const BUILDING_ACTIONS = ['state', 'open', 'close', 'remove', 'levels', 'list', 'element', 'rooms', 'view', 'show', 'counts', 'to_takeoff', 'export', 'reload', 'new', 'add_level', 'add_grid', 'add_wall', 'add_door', 'add_window', 'add_floor', 'add_ceiling', 'add_roof', 'add_room', 'add_stair', 'edit', 'move', 'copy', 'delete', 'types', 'add_type', 'export_ifc', 'picture'];
/** (0.106.0) The actions that draw or edit (and what they answer with): the rest read or show. */
export const BUILDING_DRAWING = ['new', ...BUILDING_DRAW_ACTIONS.filter((a) => a !== 'new'), 'export_ifc', 'picture'];
const SHOWN_KINDS = ['rooms', 'grid', 'shapes'];
async function buildingTool(api, args = {}) {
  const { action = 'state', path, overwrite, kind, level, text, real, offset, limit, id, mode, cut, what, shown, outline } = args;
  const app = api.app;
  const w = app.buildingWs;
  if (!w) fail('The BUILDING workspace is not loaded');
  if (!BUILDING_ACTIONS.includes(action)) fail(`action: one of ${BUILDING_ACTIONS.join(', ')}`);
  await api.prepare({ design: false });
  if (BUILDING_DRAWING.includes(action)) return drawingTool(api, action, args);
  // (0.106.0) what is read is the live building: opened and drawn together
  const host_ = app.buildingLive;
  if (host_ && w.data) { try { await host_.ensure(); } catch (e) { console.warn('building', e); } }
  const live = () => host_?.view?.() || null;
  const r1 = (v) => Math.round(v * 10) / 10;
  const r2 = (v) => Math.round(v * 100) / 100;
  const IN = 25.4;
  const need = () => { if (live()) return live(); if (!w.building) fail(w.loading ? 'The building is still being drawn: ask again in a moment' : w.reading ? `Still reading ${w.reading.file}: ask again in a moment` : 'No building is open (action "open" with a path opens an IFC or Revit file)'); return w.building; };
  const levelOf = (v, b, what_ = 'level') => {
    const t = String(v).trim().toLowerCase();
    const l = b.levels.find((x) => x.id === v) || b.levels.find((x) => String(x.name).trim().toLowerCase() === t);
    if (!l) fail(`${what_}: no level "${v}" (${b.levels.map((x) => `"${x.name}"`).join(', ')})`);
    return l;
  };
  const reportOfB = (b) => (live() === b ? buildingReport(b) : b.report);
  const words = (b) => ({ summary: reportOfB(b).summary, ...(b.report?.shapeBoxes ? { shapes_kept_as_boxes: b.report.shapeBoxes } : {}) });
  const stateOf = () => {
    const d = w.data, b = live() || w.building;
    if (!d) return { open: false, note: 'No building is open in this design: action "new" starts one (Level 1 and Level 2), action "open" with a path reads an IFC or Revit file' };
    if (!b) return { open: true, loading: !!w.loading, ...(w.error ? { error: w.error } : {}), name: d.name, file: d.file };
    const lv = w.level ? b?.levels.find((l) => l.id === w.level) : null;
    return {
      open: true, name: b.name, file: d.file, ...(d.path ? { path: d.path } : {}), schema: b.schema, ...words(b),
      levels: b.levels.map((l) => l.name),
      view: { mode: w.mode, level: lv?.name || null, cut_in: r2(w.cutMm / IN), shown: w.shown, put_away: [...w.hidden] },
      in_takeoff: !!app.takeoffWs?.job,
      workspace: app.workspace,
      ...(live() ? { drawn: true, actions: 'new / add_* / edit / move / copy / delete / types draw and change it (each one undo step)' } : {}),
    };
  };
  if (action === 'state') return stateOf();
  if (action === 'close') { await app.setWorkspace('design'); return { workspace: 'design' }; }
  if (!['levels', 'list', 'element', 'rooms', 'counts', 'export', 'to_takeoff'].includes(action) && app.workspace !== 'building') await app.setWorkspace('building');
  if (action === 'open') {
    if (path === undefined || path === null || path === '') { need(); return stateOf(); }
    fullPath(path, 'the building model to open', 'C:\\...\\Architecture.ifc');
    if (!/\.(ifc|rvt)$/i.test(path)) fail('path: an IFC (.ifc) or Revit (.rvt) model');
    let f;
    try { f = await host.readModelFile(path); } catch (e) { fail(/desktop app/.test(e.message || '') ? e.message : fileWords(e, path)); }
    w.lastError = null;
    const r = await w.openBytes(f, { quiet: true });
    if (!r) fail(w.lastError || `${String(path).split(/[\\/]/).pop()} could not be read`);
    return { ...stateOf(), counts: r.kinds.filter((k) => k.kind !== 'grid').map((k) => ({ kind: k.label, real: k.real, shapes: k.shape })), undo: 'One undo step (it replaces a building that was open).' };
  }
  if (action === 'remove') {
    if (!w.data) fail('No building is open');
    w.remove();
    return { removed: true, undo: 'One undo step.' };
  }
  if (action === 'reload') {
    const d = w.data;
    if (!d) fail('No building is open');
    if (!d.path || !host.isDesktop) fail('reload: the building was not read from a file this PC knows: open it again with path');
    let f;
    try { f = await host.readModelFile(d.path); } catch (e) { fail(fileWords(e, d.path)); }
    w.lastError = null;
    const r = await w.openBytes(f, { quiet: true });
    if (!r) fail(w.lastError || 'The building could not be read again');
    return { ...stateOf(), note: 'Read again from its file: shapes that were kept as boxes come back as they are in the file' };
  }
  const b = need();
  if (action === 'levels') {
    return { levels: buildingLevels(b).map((l) => ({ name: l.name, elevation_in: r2(l.elevationIn), rooms: buildingRooms(b, { level: l.id }).length, elements: buildingList(b, { level: l.id, limit: 1 }).total })) };
  }
  if (action === 'counts') {
    return { ...words(b), kinds: reportOfB(b).kinds.filter((k) => k.kind !== 'grid').map((k) => ({ kind: k.label, real: k.real, shapes: k.shape, total: k.total })), categories: (w.cur?.categories || []).map((c) => ({ what: c.trade, label: c.label, count: c.count, shown: c.trade === 'room' ? w.shown.rooms : c.shape ? w.shown.shapes && !w.hidden.has(c.trade) : !w.hidden.has(c.trade) })), ...(b.report?.notes?.length ? { notes: b.report.notes } : {}) };
  }
  if (action === 'list') {
    const known = new Set(BUILDING_KINDS.map((k) => k[0]));
    if (kind !== undefined && !known.has(kind)) fail(`kind: one of ${[...known].join(', ')}`);
    if (real !== undefined && typeof real !== 'boolean') fail('real: true (built as real elements) or false (shapes)');
    const lv = level !== undefined && level !== null && level !== '' ? levelOf(level, b) : null;
    const lim = limit === undefined ? 100 : Math.round(Number(limit));
    if (!(lim >= 1 && lim <= 500)) fail('limit: 1 to 500');
    const off = offset === undefined ? 0 : Math.round(Number(offset));
    if (!(off >= 0)) fail('offset: 0 or more');
    const L = buildingList(b, { kind, level: lv?.id, real, text: typeof text === 'string' && text ? text : undefined, offset: off, limit: lim });
    return { total: L.total, shown: L.items.length, ...(L.total > off + L.items.length ? { more: 'offset ' + (off + L.items.length) } : {}), elements: L.items.map((x) => ({ id: x.id, kind: x.kind, ...(x.real ? {} : { shape: true }), name: x.name, ...(x.mark ? { mark: x.mark } : {}), type: x.type, ifc: x.ifc, level: x.levelName })) };
  }
  if (action === 'element') {
    if (typeof id !== 'string' || !id) fail('id: an element\'s id (list gives them)');
    if (!b.info[id]) fail(`No element ${id}: list gives the ids`);
    const p = buildingProps(b, id, { fmtLen: w.fmt.exact });
    return { id, kind: p.kindLabel, real: p.real, title: p.title, properties: p.rows.map((x) => ({ name: x.label, value: x.text })), sets: p.sets.map((x) => ({ name: x.name, rows: x.rows.map((y) => ({ name: y.label, value: y.text })) })), ...(p.notes.length ? { notes: p.notes } : {}) };
  }
  if (action === 'rooms') {
    const lv = level !== undefined && level !== null && level !== '' ? levelOf(level, b) : null;
    const rooms = buildingRooms(b, { level: lv?.id });
    return {
      total: rooms.length,
      rooms: rooms.map((x) => ({ id: x.id, number: x.number, name: x.name, level: x.levelName, area_sq_ft: x.areaSqFt, ceiling_in: x.ceilingMm == null ? null : r2(x.ceilingMm / IN), ceiling_from: x.ceilingFrom, ceiling_note: x.ceilingNote, corners: x.outline.length, ...(outline ? { outline_in: x.outline.map((p) => [r1(p.x / IN), r1(p.y / IN)]) } : {}) })),
      note: 'ceiling_in is above the room\'s own level\'s floor; ceiling_from "next-level" is only assumed (the floor-to-floor height) and is not given to a takeoff',
    };
  }
  if (action === 'view') {
    if (mode !== undefined && mode !== '3d' && mode !== 'plan') fail('mode: "3d" or "plan"');
    if (cut !== undefined) { const v = heightIn(cut, 'cut', app); if (!(v > 0)) fail('cut: how far above the floor a plan is cut, such as 4\'-0" or 48'); w.setCut(v * IN); }
    const m = mode || (level !== undefined ? 'plan' : null);
    if (m === 'plan') w.showPlan(level !== undefined && level !== null && level !== '' ? levelOf(level, b).id : null);
    else if (m === '3d') w.show3d();
    else if (cut === undefined) fail('mode ("3d" or "plan"), level and / or cut: what to show');
    return stateOf();
  }
  if (action === 'show') {
    if (typeof shown !== 'boolean') fail('shown: true or false');
    if (typeof what !== 'string' || !what) fail(`what: ${SHOWN_KINDS.join(', ')}, or one of the categories counts lists (wall, door, shape:IfcRailing ...)`);
    if (SHOWN_KINDS.includes(what)) w.setShow(what, shown);
    else if (w.cur?.meshes.has(what)) { if (what.startsWith('shape:')) w.setCategoryShown(what, shown); else w.setKind(what, shown); }
    else fail(`what: no "${what}" in this building (counts lists the categories)`);
    return { view: stateOf().view };
  }
  if (action === 'export') {
    const file = checkPath(fullPath(path, 'the CSV file to write', 'C:\\...\\building.csv'), ['.csv']);
    let r;
    try { r = await host.writeFile({ path: file, data: `\uFEFF${w.csvText()}`, overwrite: !!overwrite }); } catch (e) { fail(fileWords(e, file, { writing: true })); }
    return { written: r.path, bytes: r.size, elements: buildingList(b, { limit: 1 }).total };
  }
  // to_takeoff
  if (!app.takeoffWs?.job) fail('No takeoff is open (the takeoff tool\'s load opens one)');
  const r = await useRoomsInTakeoff(app, { level: level ?? null, choose: false, quiet: true });
  if (!r || r.error) fail(r?.error || 'The rooms could not be used');
  return { ...r, undo: 'One undo step.' };
}

/**
 * (0.106.0) The building tool's drawing and editing actions: new, add_level ... delete, types, add_type (src/building/aitool.js turns the
 * arguments - inches, names, ids - into the engine's command), export_ifc and picture. Each change is ONE undo step of AlmostCAD's undo
 * (liveHost.js); a refusal says the fix and changes nothing; an answer carries the new ids.
 */
async function drawingTool(api, action, args) {
  const app = api.app;
  const host_ = app.buildingLive;
  if (!host_) fail('The building is not loaded');
  const IN = 25.4, r2 = (v) => Math.round(v * 100) / 100;
  const noBuilding = 'No building is open in this design: action "new" starts one (Level 1 and Level 2), action "open" reads an IFC or Revit file';
  if (action === 'new') {
    const had = app.doc.data.building;
    if (had && args.replace !== true) fail(`A building is open in this design ("${had.name || 'Building'}"): new would replace it. Ask again with replace: true when the user wants that (one undo step brings it back)`);
    const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim().slice(0, 120) : 'Building';
    let levels = BUILDING_DEFAULT_LEVELS.map((l) => ({ ...l }));
    if (args.levels !== undefined) {
      if (!Array.isArray(args.levels) || !args.levels.length || args.levels.length > 40) fail('levels: a list of 1 to 40 levels, each { name, elevation_in }, such as [{ "name": "Level 1", "elevation_in": 0 }, { "name": "Level 2", "elevation_in": "10\'-0\\"" }]');
      levels = args.levels.map((l, i) => {
        if (!l || typeof l.name !== 'string' || !l.name.trim()) fail(`levels[${i}].name: the level's name`);
        let e;
        try { e = buildingLength(l.elevation_in, `levels[${i}].elevation_in`); } catch (er) { fail(er.message); }
        return { name: l.name.trim().slice(0, 80), elevationMm: Math.round(e * IN * 100) / 100 };
      });
      levels.sort((a, b) => a.elevationMm - b.elevationMm);
      for (let i = 1; i < levels.length; i++) if (levels[i].elevationMm === levels[i - 1].elevationMm) fail(`levels: "${levels[i - 1].name}" and "${levels[i].name}" are at the same height: give each level its own elevation_in`);
      if (new Set(levels.map((l) => l.name.toLowerCase())).size !== levels.length) fail('levels: two levels have the same name: give each its own');
    }
    let r;
    try { r = await host_.create({ name, levels }); } catch (e) { fail(`The building could not be made: ${e.message}`); }
    const v = host_.view();
    return { done: `New building "${name}"`, name, levels: v.levels.map((l) => ({ id: l.id, name: l.name, elevation_in: r2(l.elevationMm / IN) })), types: buildingTypes({ B: r.live.B, head: r.live.head }).length, undo: 'One undo step (it replaces the building that was open, if any).', next: 'add_wall, add_door, add_window, add_room ... draw it; picture shows it' };
  }
  const live = await host_.ensure();
  if (!live) fail(noBuilding);
  const ws = app.buildingWs;
  const ctx = () => ({ B: live.B, head: live.head, view: live.building(), level: ws?.mode === 'plan' ? ws.level || null : null, newId: () => live.newId(), newPrefix: () => live.newPrefix() });
  const levelName = (v, id) => v.levels.find((l) => l.id === id)?.name || null;
  const countsOf = () => { const rep = buildingReport(live.building()); return Object.fromEntries(rep.kinds.filter((k) => k.kind !== 'grid' || k.total).map((k) => [k.kind, k.total])); };

  if (action === 'types') {
    if (args.kind !== undefined && !BUILDING_TYPE_KINDS.includes(args.kind)) fail(`kind: one of ${BUILDING_TYPE_KINDS.join(', ')}`);
    const list = buildingTypes(ctx(), args.kind || null);
    return { total: list.length, types: list, note: 'Lengths are inches. add_wall, add_door, add_window, add_floor and add_ceiling take a type by its name or id (type); add_type makes a new one (from: an existing type to start from).' };
  }
  if (action === 'export_ifc') {
    fullPath(args.path, 'the IFC file to write', 'C:\\...\\building.ifc');
    if (!/\.ifc$/i.test(args.path.trim())) fail('path: an IFC file name, ending in .ifc');
    const file = checkPath(args.path, ['.ifc']);
    const base = buildingIfcSettings(app);
    const s = { name: typeof args.project_name === 'string' && args.project_name.trim() ? args.project_name.trim().slice(0, 120) : base.name, number: typeof args.project_number === 'string' ? args.project_number.trim().slice(0, 60) : base.number };
    let out;
    try { out = await buildingIfcOf(app, s); } catch (e) { fail(/^Nothing to export/.test(e.message) ? `${e.message}: draw walls, doors, rooms first` : e.message); }
    let r;
    try { r = await host.writeFile({ path: file, data: out.text, overwrite: !!args.overwrite }); } catch (e) { fail(fileWords(e, file, { writing: true })); }
    return { written: r.path, bytes: r.size, elements: out.elements, ...(out.shapes ? { shapes_not_written: out.shapes } : {}), project: { name: s.name, number: s.number }, schema: 'IFC4.3', units: 'millimeters', words: `Building IFC saved: ${r.path} (${buildingIfcWords(out)})`, ...(out.notes?.length ? { notes: out.notes } : {}) };
  }
  if (action === 'picture') {
    if (args.mode !== undefined && args.mode !== '3d' && args.mode !== 'plan') fail('mode: "3d" or "plan" (leave it out for what BUILDING shows now)');
    const W = clampInt(args.width, 64, 2048, 1024), H = clampInt(args.height, 64, 2048, 768);
    const v = live.building();
    let lv = null;
    if (args.level !== undefined && args.level !== null && args.level !== '') {
      const t = String(args.level).trim().toLowerCase();
      const l = v.levels.find((x) => x.id === args.level) || v.levels.find((x) => String(x.name).trim().toLowerCase() === t);
      if (!l) fail(`level: no level "${args.level}" (${v.levels.map((x) => `"${x.name}"`).join(', ')})`);
      lv = l.id;
    }
    const mode = args.mode || (lv ? 'plan' : 'current');
    let pic;
    try { pic = await buildingPicture(app, { view: mode, level: lv, width: W, height: H }); } catch (e) { fail(`The picture could not be made: ${e.message}`); }
    return pic;
  }
  // the planned actions: one engine command each, through Live, one undo step
  let p;
  try { p = buildingPlan(action, args, ctx()); } catch (e) { if (e instanceof BuildingRefusal) fail(e.message); throw e; }
  const r = await host_.run(p.cmd, p.label);
  if (!r.ok) {
    let m = String(r.message || 'The building refused it');
    const gap = /No closed room/i.test(m) && p.gap ? p.gap() : null;
    if (gap) m = gap;
    else if (/already fills this room/i.test(m)) m += ': a room is there already: edit it (list kind room gives its id), or delete it first';
    else if (/No closed room/i.test(m)) m += ': the walls around that point do not close: add_wall to close the gap, or give a point inside closed walls';
    else if (/doesn.t fit there/i.test(m)) m += ': move it along the wall (at_in) or make it smaller (width_in)';
    else if (/overlap/i.test(m)) m += ': another door or window is there: give another at_in';
    fail(`${m} (nothing was changed)`);
  }
  const v = live.building();
  const named = (p.ids || []).map((x) => { const n = v.info[x]; return n ? { id: x, kind: n.kind, ...(n.name ? { name: n.name } : {}), ...(n.mark ? { mark: n.mark } : {}), ...(levelName(v, n.level) ? { level: levelName(v, n.level) } : {}) } : { id: x }; });
  const stale = app.takeoffWs?.models?.buildingStale?.();
  return {
    done: p.label,
    ...(action === 'delete' ? { removed: r.removed?.length ? r.removed : p.ids } : { ids: p.ids, elements: named }),
    ...(p.number ? { number: p.number } : {}),
    building: { summary: buildingReport(v).summary, counts: countsOf() },
    undo: 'One undo step.',
    ...(stale ? { takeoff: 'The building changed: use rooms again (building action "to_takeoff")' } : {}),
  };
}

/**
 * (0.94.0) The takeoff tool's other trades' models: load_model (an IFC or Revit model by its path: the desktop),
 * models (what is loaded, its trades, the placement), show_model (a model or its trades shown or put away),
 * remove_model, clash_check (the duct against what is shown: what it hits, what comes within the clearance),
 * accept_clash (a clash fine as it is, or checked again).
 */
export async function takeoffModels(w, app, action, { path, model, shown, trades, clearance, accepted, key, needJob }) {
  const M = w.models;
  const r2 = (v) => Math.round(v * 100) / 100;
  const placement = () => { const s = ifcSettings(w); return { level: s.level, level_elevation_in: s.elevation, offset_in: s.offset, angle: s.turn }; };
  const pick = () => {
    if (model === undefined || model === null || model === '') {
      if (M.entries.length === 1) return M.entries[0];
      fail(M.entries.length ? `model: which one (${M.entries.map((m) => `"${m.name}"`).join(', ')}; its id or its name)` : 'No model is loaded: load_model loads one');
    }
    const m = M.find(model);
    if (!m) fail(`model: no model "${model}" (${M.entries.length ? M.entries.map((x) => `"${x.name}"`).join(', ') : 'none is loaded'})`);
    return m;
  };
  if (action === 'load_model') {
    if (!w.data) fail('No takeoff is open (action "load" opens one)');
    fullPath(path, 'the model to load', 'C:\\...\\Structure.ifc');
    if (!/\.(ifc|rvt)$/i.test(path)) fail('path: an IFC (.ifc) or Revit (.rvt) model');
    let f;
    try { f = await host.readModelFile(path); } catch (e) { fail(/desktop app/.test(e.message || '') ? e.message : fileWords(e, path)); }
    const same = M.list.find((m) => m.path && m.path.toLowerCase() === String(path).toLowerCase());
    let r;
    try { r = await M.loadBytes(f, { replace: same?.id || null, quiet: true }); } catch (e) { fail(`${String(path).split(/[\\/]/).pop()} could not be read: ${e.message}`); }
    return { model: r, placement: placement(), ...(same ? { note: 'Read again in place of the model loaded from there before' } : {}), ...(r.trades?.mechanical && !r.trades.mechanical.shown ? { mechanical: 'Its mechanical trade (another drawing of the duct) starts put away: show_model shows it' } : {}) };
  }
  if (action === 'models') {
    for (const m of M.reading()) await M.loaded.get(m.id)?.reading;
    return { models: M.entries.map((m) => M.summary(m.id)), placement: placement(), clearance_in: M.clashSettings.clearance, accepted: M.clashSettings.accepted.length };
  }
  if (action === 'show_model') {
    const m = pick();
    if (shown === undefined && trades === undefined) fail('shown (the whole model) or trades ({ "structure": false, ... }): what to show or put away');
    if (shown !== undefined) { if (typeof shown !== 'boolean') fail('shown: true or false'); M.setShown(m.id, shown); }
    if (trades !== undefined) {
      const keys = TRADES.map(([k]) => k);
      if (!trades || typeof trades !== 'object' || Array.isArray(trades) || !Object.keys(trades).length || Object.entries(trades).some(([k, v]) => !keys.includes(k) || typeof v !== 'boolean')) fail(`trades: { trade: true or false }, the trades ${keys.join(', ')}`);
      for (const [k, v] of Object.entries(trades)) M.setTradeShown(m.id, k, v);
    }
    return { model: M.summary(m.id) };
  }
  if (action === 'remove_model') {
    const m = pick();
    if (m.building) fail('The building is the design\'s (BUILDING): its eye here puts it away (show_model), the building tool\'s remove takes it out');
    M.remove(m.id);
    return { removed: m.name, models: M.list.map((x) => x.name) };
  }
  if (action === 'clash_check') {
    needJob();
    if (!w.shown) fail('Nothing is built yet (action "all" builds everything)');
    if (!M.entries.length) fail('No model is loaded: load_model loads one, or open the building in BUILDING');
    if (clearance !== undefined) {
      const v = heightIn(clearance, 'clearance', app, { positive: false });
      if (!(v >= 0)) fail('clearance: inches kept clear round the duct (0 or more), or text like 2"');
      M.setClearance(v);
    }
    for (const m of M.reading()) await M.loaded.get(m.id)?.reading;
    const rows = M.runClashCheck({ quiet: true });
    const shownNow = M.forChecks();
    const out = rows.slice(0, 100).map((p) => ({
      key: p.link.key, text: p.text, why: p.sub, kind: p.link.accepted ? 'accepted' : p.link.hard ? 'hit' : 'near', item: p.items[0],
      at_in: p.at.map(r2), ...(p.link.hard ? { depth_in: r2(p.link.depth), ...(p.link.inside ? { inside: true } : {}) } : { gap_in: r2(p.link.gap) }),
      element: { name: p.link.name, what: p.link.what, ifc: p.link.ifc, trade: p.link.trade, guid: p.link.guid }, model: M.entry(p.link.model)?.name || p.link.model,
    }));
    return {
      clearance_in: M.clashSettings.clearance, checked: shownNow.map((m) => ({ model: m.name, trades: [...m.trades] })),
      hits: rows.filter((p) => p.sev === 'error').length, near: rows.filter((p) => p.sev === 'warn').length, accepted: rows.filter((p) => p.sev === 'info').length,
      clashes: out, ...(rows.length > out.length ? { more: rows.length - out.length } : {}),
      ...(M.list.some((m) => !M.loaded.get(m.id)?.prepared) ? { not_loaded: M.list.filter((m) => !M.loaded.get(m.id)?.prepared).map((m) => m.name) } : {}),
      ...(!shownNow.some((m) => m.trades.size) ? { note: 'No model or trade is shown: show_model shows one' } : {}),
    };
  }
  // accept_clash
  if (typeof key !== 'string' || !key) fail('key: the clash\'s key (clash_check gives it)');
  if (accepted !== undefined && typeof accepted !== 'boolean') fail('accepted: true (fine as it is) or false (check it again)');
  const on = accepted !== false;
  const known = w.problems.some((p) => p.link?.key === key) || M.clashSettings.accepted.includes(key);
  if (!known) fail('key: no clash has that key now (clash_check lists them)');
  M.accept(key, on);
  return { key, accepted: on };
}

/**
 * What is missing or wrong in a part that add was given, in words: a run with fewer than 2 points, a run's box tag that
 * is not in the takeoff or in the part, rooms and schedules alone (they come only with load).
 */
function addProblems(w, raw) {
  const out = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const list = (k) => (Array.isArray(raw[k]) ? raw[k] : []);
  const runs = [...list('runs'), ...list('duct_runs')];
  const boxes = new Set([...(w.job?.vavs || []).map((v) => v.tag), ...list('vavs').map((v) => v?.tag)]);
  for (const r of runs) {
    if (!r || typeof r !== 'object') { out.push('a run is not an object ({ id, pts: [[x, y], ...], sizes })'); continue; }
    const pts = r.pts ?? r.polyline_ft ?? r.points;
    const n = Array.isArray(pts) ? pts.length : 0;
    if (n < 2) out.push(`run "${r.id ?? '?'}" has ${n} point${n === 1 ? '' : 's'}: a run needs 2 or more points (pts: [[x, y], [x, y], ...] in plan feet)`);
    for (const which of ['start', 'end']) {
      const e = r[which];
      if (e && (e.k === 'vav_in' || e.k === 'vav_out') && e.tag && !boxes.has(e.tag)) out.push(`run "${r.id ?? '?'}": its ${which} (${e.k}) names box ${e.tag}, which is not in the takeoff or in this part: put the box in the same part (vavs: [{ tag, cfm, inlet, xy, dir }]) or use a tag that is there${boxes.size ? ` (${[...boxes].join(', ')})` : ''}`);
    }
  }
  const items = runs.length + list('vavs').length + list('terminals').length + list('equipment').length + list('units').length;
  if (!items && (list('rooms').length || raw.schedules)) out.push('part has rooms or schedules only: they come only with load (the takeoff\'s own reading); add takes runs, vavs, terminals or equipment');
  return out;
}

/** What earlier edits left behind for the AI's refs: the lines whose pieces were renumbered since "pieces" listed them, and the lines renamed. */
const STALE = new WeakMap();
const staleOf = (w) => { let s = STALE.get(w); if (!s) STALE.set(w, s = { runs: new Set(), renamed: {} }); return s; };
/** A reference to a piece the line does not have: why, and the call that lists the ones it has. */
function noSuchPiece(w, r, i) {
  const list = `{"action": "pieces", "item": "run:${r.run}"}`;
  const run = w.job.runs.find((x) => x.id === r.run);
  const end = ['start', 'end'].includes(r.which) ? r.which : null;
  if (run && end && r.kind === 'cap' && run[end].k !== 'cap') {
    const k = run[end].k;
    if (k === 'open') fail(`pieces[${i}]: no such piece on ${r.run}: its ${end} is open, so it has no cap piece. To cap it: {"action": "edit", "op": "end", "pieces": [{"run": "${r.run}", "kind": "line"}], "which": "${end}", "type": "cap"}`);
    fail(`pieces[${i}]: no such piece on ${r.run}: its ${end} is ${endWords(run[end])}, not a cap (${list} lists its pieces)`);
  }
  if (run && end && r.kind === 'collar' && run[end].k !== 'tap') fail(`pieces[${i}]: no such piece on ${r.run}: its ${end} is ${endWords(run[end])}, not a tap, so it has no collar piece (${list} lists its pieces)`);
  if (staleOf(w).runs.has(r.run)) fail(`pieces[${i}]: no such piece on ${r.run}: its pieces changed with an earlier edit; ${list} lists them now`);
  fail(`pieces[${i}]: no such piece on ${r.run} (${list} lists the ones it has)`);
}

/** The piece a reference is (an air device's runout: its spin-in collar). */
function pieceOfRef(w, r) {
  return w.mod.pieceOf(r) || (r.terminal ? w.tm.item(refItem(r))?.pieces.find((x) => x.kind === 'collar' && x.spinIn) : null) || null;
}
/** The own values of the fitting picked for a piece (what action "pieces" lists as fitting_values): { type, keys } | null (none picked). */
function fittingValuesOf(w, r) {
  const pc = pieceOfRef(w, r);
  const pk = pc ? pickedFitting(w.job, pc) : null;
  if (!pk) return null;
  return { type: pk.type, keys: extraFields(pk.type, rolesOf(pc, pk.type, w.job, w.std)).map((f) => f.key) };
}

/** The accessories a straight of this size takes. */
const fittingChoicesFor = (size) => known(ACCESSORY_TYPES[shapeKey(size)] || []);
import { tally } from '../takeoff/checks.js';
import { nameBySystem, SYSTEMS } from '../takeoff/job.js';
import { editReport, endWords } from './takeoffnotes.js';
import { closestOnRun } from '../takeoff/geometry.js';
import { SEC_PER_ITEM, SPEEDS } from '../takeoff/engine.js';

/** display_settings' words for the app's ids (Maps: a name inherited from Object is no word), with the menu's labels. */
// (0.118.1 B9) the keys of a drawing_dimensions dims object, by what it is (an add of each type, an edit)
// (0.118.1 B9) where a linear dimension's words are drawn, in words ("b" was its end's letter: past the end)
const WORDS_DRAWN = { a: 'past_start', b: 'past_end' };
const DIM_EDIT_KEYS = ['index', 'offset', 'side', 'direction', 'text_position', 'text_leader', 'arrows', 'breaks', 'break_size'];
const DIM_ADD_KEYS = {
  linear: ['view', 'type', 'a', 'b', 'direction', 'side', 'offset', 'precision', 'text_position', 'text_leader', 'arrows', 'breaks', 'break_size'],
  ordinate: ['view', 'type', 'origin', 'points', 'direction', 'side', 'offset', 'zero', 'breaks', 'break_size'],
  diameter: ['view', 'type', 'at', 'size', 'qty', 'precision', 'offset'],
  radius: ['view', 'type', 'at', 'size', 'qty', 'precision', 'offset'],
};
const EFFECT_WORDS = new Map([['environment_dome', 'environmentDome'], ['ground_shadow', 'groundShadow'], ['ambient_occlusion', 'ambientOcclusion'], ['anti_aliasing', 'antiAliasing']]);
const VISUAL_STYLE_WORDS = new Map([['shaded_edges', 'shadedEdges'], ['shaded', 'shaded'], ['wireframe', 'wireframe']]);
const CAMERA_WORDS = new Map([['orthographic', 'orthographic'], ['perspective', 'perspective'], ['perspective_ortho_faces', 'perspectiveOrtho']]);
const DISPLAY_LABELS = { shadedEdges: 'Shaded with Visible Edges Only', perspectiveOrtho: 'Perspective with Ortho Faces' };
const wordKey = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
/** The app id a word names (the tool's word, the menu's label or the id itself, in any case), or null. */
function displayWord(map, v, labels = DISPLAY_LABELS) {
  const k = wordKey(v);
  for (const [w, id] of map) if (wordKey(w) === k || wordKey(id) === k || (labels[id] && wordKey(labels[id]) === k)) return id;
  return null;
}
/** The tool's word for an app id. */
const toolWord = (map, id) => [...map].find(([, v]) => v === id)?.[0] ?? null;

/** scene_settings' words for the scene's ids (the dialog's labels work too). */
const BACKGROUND_WORDS = new Map([['solid_color', 'color'], ['environment', 'environment']]);
const BACKGROUND_LABELS = { color: 'Solid Color' };
const SCENE_CAMERA_WORDS = new Map([['perspective', 'perspective'], ['orthographic', 'orthographic']]);
const ASPECT_CHOICES = '"current_viewport", "1:1", "4:3", "16:9", "5:4", "4:5", or "W:H" (custom, e.g. "3:2"; from 1:10 to 10:1)';
/**
 * An aspect ratio in words: "current_viewport" (the dialog's "Current Viewport"), one of the list, "custom" (the sides
 * kept) or any "W:H" (one of the list when it is one, else custom) -> a scene patch, or null.
 */
function aspectWords(v) {
  const t = String(v ?? '').trim();
  const k = wordKey(t);
  if (k === 'currentviewport' || k === 'viewport') return { aspect: 'viewport' };
  if (k === 'custom') return { aspect: 'custom' };
  const m = /^(\d+(?:\.\d+)?|\.\d+)\s*[:x×/]\s*(\d+(?:\.\d+)?|\.\d+)$/i.exec(t);
  if (!m) return null;
  const w = Number(m[1]), h = Number(m[2]);
  const [lo, hi] = SC.LIMITS.aspectSide;
  if (!(w >= lo && w <= hi && h >= lo && h <= hi)) return null;
  // a picture at most ten times as wide as tall, or as tall as wide (as the dialog's boxes)
  if (w / h > SC.ASPECT_LIMIT * (1 + 1e-9) || h / w > SC.ASPECT_LIMIT * (1 + 1e-9)) return null;
  const id = `${w}:${h}`;
  return SC.ASPECTS.some((a) => a.id === id && a.id !== 'custom') ? { aspect: id } : { aspect: 'custom', aspectW: w, aspectH: h };
}
/** A scene's aspect ratio in the tool's words. */
const aspectText = (s) => (s.aspect === 'viewport' ? 'current_viewport' : s.aspect === 'custom' ? `${r3(s.aspectW)}:${r3(s.aspectH)}` : s.aspect);

const MACHINE_TYPE_SET = new Set(MACHINE_TYPES);

export { AutomationError };
// --- 0.113.0 c114c --- configurations' AI control (src/automation/configTool.js)
import { configDocument, configComponent, configExport, configState } from './configTool.js';
// --- end 0.113.0 c114c ---
const fail = (msg) => { throw new AutomationError(msg); };

const STEEL_LB_PER_IN3 = 0.2836;
const r6 = (v) => (Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : v);
const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1e3) / 1e3 : v);
const round = (v) => (Array.isArray(v) ? v.map(round) : typeof v === 'number' ? r6(v) : v);
const lc = (s) => String(s ?? '').trim().toLowerCase();
/**
 * A drawing by its id or name — or by a sheet's name (one drawing per design, 0.28: a part's drawing is a sheet of the
 * design's drawing, still found by the name it was made with). { dw, named: the sheet's index, -1 when a drawing was named }.
 */
function drawingByName(list, name) {
  const dw = list.find((d) => d.id === name) || list.find((d) => lc(d.name) === lc(name));
  if (dw) return { dw, named: -1 };
  for (const d of list) {
    const i = d.sheets.findIndex((s) => s.id === name || lc(s.name) === lc(name));
    if (i >= 0) return { dw: d, named: i };
  }
  const sheets = list.flatMap((d) => d.sheets.map((s) => s.name));
  fail(`No drawing or sheet named "${name}" (drawings: ${list.map((d) => d.name).join(', ')}; sheets: ${sheets.join(', ')})`);
}
/** A drawing in a tool answer: its id, name, whether it is a shop drawing, its sheets and paper (inches). */
const drawingBrief = (dw) => ({ id: dw.id, name: dw.name, shop: !!dw.shop, sheets: dw.sheets.length, paper_in: [dw.w, dw.h] });
const norm = (s) => lc(s).replace(/[^a-z0-9]/g, '');
const basename = (p) => String(p ?? '').split(/[\\/]/).pop();
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clampInt = (v, lo, hi, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };
const nextTick = () => new Promise((r) => setTimeout(r, 0));


/** Commands that open a file window before their dialog (0.118.0): the AI call that takes the file's path instead. */
export const FILE_FIRST_COMMANDS = {
  derive: 'the component tool\'s action "derive" (path: the .ac3d to derive from; bodies, sketches, parameters: what to bring in)',
  'insert.design': 'the component tool\'s action "insert_design" (path: the .ac3d to insert, linked)',
};

/** What a selection input accepts, in words (describe_command). */
const ACCEPTS = {
  profile: 'sketch profile {"sketch", "region"}',
  face: 'face {"body", "face"}',
  edge: 'edge {"body", "edge" | "edges"}',
  vertex: 'vertex {"body", "vertex"} or point {"point": [x, y, z]}',
  body: 'body {"body"}',
  plane: 'plane ("XY" | "XZ" | "YZ" | {"plane"})',
  axis: 'axis ("X" | "Y" | "Z" | {"axis"})',
  point: 'point {"point": [x, y, z]}',
  sketchPoint: 'sketch point {"sketch", "point"}',
  sketchLine: 'sketch line {"sketch", "curve"}',
  sketchCurve: 'sketch curve {"sketch", "curve"}',
  ductEnd: 'duct opening {"body": "<duct>", "end": "a" | "b" | ... | "open"}',
};

const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export class Automation {
  constructor(app) {
    this.app = app;
    this.queue = Promise.resolve();
    this.log = []; // recent calls, oldest first
    this.seq = 0;
    this.active = null; // the entry being run
  }

  /** Run one tool call (queued behind the previous one). Never throws: errors come back as {ok: false, error}. */
  call(method, params) {
    const entry = { id: ++this.seq, method: String(method), summary: summarize(method, params), t0: Date.now(), status: 'queued' };
    const run = async () => {
      if (this.app.bootDone) await this.app.bootDone;
      // (0.112.0) a design tab being switched to: its design is built first (every tool acts on the design shown)
      if (this.app.docSwitch) await this.app.docSwitch.catch(() => {});
      entry.status = 'running';
      this.active = entry;
      this.app.emit('automation', { phase: 'start', entry });
      let out;
      try {
        if (!TOOL_NAMES.includes(entry.method) || typeof this[entry.method] !== 'function') fail(`Unknown tool "${entry.method}"`);
        // (0.118.0 B8x) an argument the tool does not take is refused, never dropped (it answered "ok" with nothing done)
        const unknown = unknownArgs(TOOL_BY_NAME.get(entry.method), params);
        if (unknown) fail(unknown);
        // the design is not in the geometry engine (it kept stopping it): what reads the geometry says so plainly; changes rebuild it all
        if (this.app._kernelStale && NEEDS_ENGINE.has(entry.method)) fail(STALE_MESSAGE);
        // (0.118.0 B7) a new geometry engine starting (a quiet memory restart): every tool waits until the design is
        // rebuilt in it, not only the ones that change the design (a read would ask an engine with nothing in it)
        await this.engineReady();
        // (0.118.0 B8x) a name several bodies share, taken in a list of bodies, is every one of them: said in the answer
        this.matched = [];
        const result = await this.runTool(entry.method, params && typeof params === 'object' && !Array.isArray(params) ? params : {});
        out = { ok: true, result: result ?? {} };
        if (this.matched.length && out.result && typeof out.result === 'object' && !Array.isArray(out.result)) {
          out.result.name_matched = this.matched.map((m) => ({ ...m, note: `"${m.name}" is the name of ${m.bodies} bodies (linked or pattern copies of one part): all ${m.bodies} were used` }));
        }
        this.matched = null;
        entry.status = 'ok';
        entry.note = result?.note || null;
      } catch (e) {
        // (0.114.0) a version open read-only refusing a change is an answer too, not a fault
        const known = e instanceof AutomationError || e instanceof RefError || e instanceof SketchSpecError || e?.userInput === true || e?.readOnly === true;
        if (!known) console.error(`automation ${entry.method}:`, e);
        out = { ok: false, error: (e && e.message) || String(e) };
        entry.status = 'error';
        entry.error = out.error;
      }
      entry.ms = Date.now() - entry.t0;
      this.active = null;
      // (0.118.0 B7) the engine is not freshened while a tool runs (App.freshenKernel): now is the quiet moment
      this.app.freshenKernel?.()?.catch?.(() => {});
      this.log.push(entry);
      if (this.log.length > 200) this.log.shift();
      this.app.emit('automation', { phase: 'end', entry });
      return out;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  /**
   * One tool's work. A call that is refused or fails leaves the person in the workspace they were in (0.115.0 fix: a
   * takeoff load of a missing file left them in TAKEOFF): the tools switch workspaces as they start, before they know
   * whether they can finish.
   */
  async runTool(method, params) {
    const app = this.app;
    const ws0 = app.workspace, doc0 = app.doc;
    try { return await this[method](params); } catch (e) {
      if (app.workspace !== ws0 && app.doc === doc0 && !app.command && app.mode !== 'sketch' && !globalThis.document?.querySelector?.('.modal-back:not(.nonmodal)')) {
        try { await app.setWorkspace(ws0); } catch (e2) { console.warn('[automation] the workspace could not be put back', e2); }
      }
      throw e;
    }
  }

  // ================================================================== shared plumbing
  /**
   * Make the app ready for a change: refuse while the user is in the middle of something (a window, a sketch, a
   * command dialog), drop pick-mode tools, leave the flat pattern view, switch to DESIGN, and wait for the rebuild.
   */
  async prepare({ design = true } = {}) {
    // design: true = the change is made in DESIGN (the tool switches there); 'model' = DESIGN or RENDER (where
    // appearances, physical materials and the scene are set up as well: the tool stays where the user is)
    const app = this.app;
    const modal = document.querySelector('.modal-back:not(.nonmodal)');
    // a window that waits for an answer blocks; report windows that stay open beside the model (Cut List, Bill of
    // Materials) do not
    if (modal) fail(modalRefusal(modal));
    if (app.mode === 'sketch') fail(`${app.sketch?.feature?.name || 'A sketch'} is open for editing in AlmostCAD: finish the sketch there (Finish Sketch) and try again`);
    if (app.mode === 'form') fail(`${app.form?.feature?.name || 'A form'} is open for editing in AlmostCAD: finish it there (Finish Form) and try again`); // 0.113.0 c119t
    if (app.command?.dlg) {
      // its buttons as it shows them: OK / Cancel, Save… / Cancel, a Close-only dialog's Close
      const d = app.command.dlg;
      const ok = d.okBtn?.textContent || 'OK';
      const buttons = d.cancelBtn && d.cancelBtn.style.display !== 'none' ? `${ok} or Cancel` : ok;
      fail(`The ${app.command.def?.label || 'current'} command is open in AlmostCAD: press ${buttons} in its dialog and try again`);
    }
    if (app.command) await app.cancelCommand();
    if (design && app.workspace !== 'design' && !(design === 'model' && app.workspace === 'render')) await app.setWorkspace('design');
    if (app.mode === 'flat') await app.exitFlatPattern?.();
    await this.settle();
  }

  /**
   * Open a command for a tool call. Its dialog starts from the command's own defaults, not from what the user last chose
   * by hand (Insert Part's stack, Insert Frame's size and placement point...), so a call does what it says; and the call
   * does not change what the dialogs remember for him (app.automationOpening, read by the commands).
   */
  async openCommand(id) {
    const app = this.app;
    // (0.113.0 c114v) a version opened read-only: what would change it is refused in its own words
    const ro = app.readOnlyRefusal?.(app.cmds.get(id));
    if (ro) fail(ro);
    // (0.118.0) a command that asks for a file in a file window before its dialog opens waited for the person, and the
    // call never answered (describe_command {"command": "derive"}): refused with the tool that takes the file's path
    const viaPath = FILE_FIRST_COMMANDS[id];
    if (viaPath) fail(`${app.cmds.get(id)?.label || id} asks for a design file in a file window before its dialog opens, so it cannot be opened here: use ${viaPath}`);
    app.automationOpening = true;
    try { await app.runCommand(id); } finally { app.automationOpening = false; }
  }

  /** A new geometry engine being started, and the design rebuilt in it: wait for both. */
  async engineReady() {
    const k = this.app.kernel;
    if (k?.engineReady) { await k.engineReady(); return; }
    if (k?.restarting) await k.waitReady?.();
    if (k?.rebuilt) await k.rebuilt;
  }

  /** Wait for a new engine (engineReady), then until no rebuild is running or queued. */
  async settle() {
    await this.engineReady();
    const r = this.app.regen;
    for (let i = 0; i < 400 && (r.running || r.queued); i++) await (r.running || new Promise((res) => setTimeout(res, 10)));
  }

  statuses() {
    const m = new Map();
    this.app.doc.features.forEach((f, i) => m.set(f.id, statusOf(this.app, f, i)));
    return m;
  }

  /** Features whose status got worse (error) or better since `before` (a statuses() map). */
  statusChanges(before, skip = new Set()) {
    const out = { now_failing: [], fixed: [] };
    this.app.doc.features.forEach((f, i) => {
      if (skip.has(f.id)) return;
      const now = statusOf(this.app, f, i);
      const was = before.get(f.id)?.status;
      if (now.status === 'error' && was !== 'error') out.now_failing.push({ feature: f.name, message: now.message || '' });
      if (was === 'error' && now.status !== 'error') out.fixed.push(f.name);
    });
    if (!out.now_failing.length) delete out.now_failing;
    if (!out.fixed.length) delete out.fixed;
    return out;
  }

  // ================================================================== look
  async get_state() {
    const app = this.app;
    const doc = app.doc;
    await this.settle();
    const params = doc.data.params;
    const user = Object.keys(params).filter((n) => params[n].user);
    return {
      document: { name: doc.name, file: doc.path || null, unsaved_changes: !!doc.dirty, length_display: doc.settings.displayFormat || app.prefs.displayFormat },
      // (0.112.0) every open design, a tab each; the active one is the design every tool acts on
      documents: docRows(app),
      workspace: app.workspace,
      user_activity: userActivity(app),
      ...(app._kernelStale ? { engine: { stopped: true, note: STALE_MESSAGE } } : {}),
      timeline: doc.features.map((f, i) => ({ index: i, name: f.name, type: f.type, ...statusOf(app, f, i) })),
      marker: { position: doc.marker, of: doc.features.length, note: doc.marker < doc.features.length ? 'features after the marker are rolled back (not computed)' : undefined },
      bodies: bodyRows(app),
      // components (0.9): name, the one it is in, its bodies, Ground / shown; which one is active
      components: app.components().map((c) => ({
        name: app.compLabel(c.id), parent: c.parent ? app.compLabel(c.parent) : null,
        bodies: app.compBodies(c.id).filter((b) => app.compOfBody(b) === c.id).map((b) => bodyName(app, b)),
        grounded: app.isGrounded(c.id), visible: doc.data.comps?.[c.id]?.visible !== false,
        // linked copies (#88): a copy names the component it shows (":1", or that one's history when it was deleted)
        ...(c.link ? { linked_copy_of: app.compAny(c.link) && !app.compAny(c.link).gone ? app.compLabel(c.link) : `${app.compName(c.id)} (deleted, kept for its copies)` } : {}),
        ...(c.mirrorOf ? { in_linked_copy: app.compLabel(c.occ) } : {}),
      })),
      active_component: doc.activeComp ? app.compLabel(doc.activeComp) : 'top level',
      ...configState(app), // 0.113.0 c114c: the active configuration (and each inserted design's)
      // (a sketch deleted with its component by a later step is gone: only its timeline step is left)
      sketches: doc.features.filter((f) => f.type === 'sketch' && !app.regen.dropped?.has(f.id)).map((f) => ({
        name: f.name, plane: planeDesc(app, f.plane), visible: doc.data.sketchVis[f.id] !== false,
        profiles: app.regen.sketches.get(f.id)?.regions?.length ?? 0,
      })),
      parameters: user.map((n) => paramRow(app, n)),
      model_parameters: Object.keys(params).length - user.length,
      machine_axes: machineAxes(doc).map((a) => {
        const unit = a.kind === 'rotary' ? 'deg' : 'in';
        // a joint's motion (#87): its joint, the motion's name in it, what the joint moves (its component 1 and what
        // is jointed onto that); its rest is its home
        const moves = a.joint ? [...new Set([...app.ridingCompsOf(a.comp)].flatMap((c) => app.compBodies(c)))] : a.bodies;
        return {
          name: a.feature.name, axis: a.letter, kind: a.kind, unit, position: r6(a.pos),
          travel: [r6(a.min), r6(a.max)], home: r6(a.home), computed: a.active,
          moves: moves.map((b) => bodyName(app, b)), position_parameter: a.param,
          ...(a.joint ? { joint: a.feature.name, motion: a.label } : {}),
          ...(a.driven ? { follows: a.expr } : {}),
        };
      }),
      motion_studies: (app.motion?.list() || []).map((m) => this.studyRow(m)),
      pinned_sliders: (doc.data.sliders || []).map((s) => s.param),
      exploded_view: explodedRow(app),
      build_steps: buildRow(app),
      drawings: (doc.data.drawings || []).map((d) => ({ name: d.name, sheets: d.sheets.length, ...documentSettings(d) })),
      selection: app.selection.map((it) => describeItem(app, it)).filter(Boolean),
      can_undo: doc.history.canUndo(),
    };
  }

  async get_feature({ feature }) {
    const app = this.app;
    await this.settle();
    const doc = app.doc;
    const f = findFeature(app, feature);
    const i = doc.featureIndex(f.id);
    const out = { name: f.name, id: f.id, type: f.type, index: i, ...statusOf(app, f, i) };
    if (f.type === 'sketch') {
      out.plane = planeDesc(app, f.plane);
      out.note = 'use get_sketch for its geometry, dimensions and profiles';
    } else {
      const { id, name, type, ...inputs } = f;
      out.inputs = trimForOutput(inputs);
    }
    const names = new Set(Object.keys(doc.data.params).filter((n) => doc.param(n).owner === f.id));
    for (const n of Doc.featureParams(f)) if (doc.param(n)) names.add(n);
    out.parameters = [...names].map((n) => paramRow(app, n));
    const res = app.regen.status.get(f.id)?.result;
    if (res) {
      const nm = (ids) => (ids || []).map((b) => bodyName(app, b));
      out.bodies = { created: nm(res.created), modified: nm(res.modified), removed: nm(res.removed) };
    }
    const cmd = editCommand(app, f);
    out.edit_command = cmd ? cmd.id : null;
    Object.assign(out, await meshReportOf(app, f)); // c120m fix round: what a mesh step found
    return out;
  }

  async get_body({ body }) {
    const app = this.app;
    await this.settle();
    const id = findBody(app, body);
    const index = stateIndex(app);
    const mp = await app.kernel.call('massProps', { index, bodyId: id });
    const topo = await app.kernel.call('topoSigs', { index, bodyId: id });
    const info = app.bodyList?.find((b) => b.id === id) || {};
    const st = app.doc.bodyState(id);
    const size = [0, 1, 2].map((k) => mp.bbox.max[k] - mp.bbox.min[k]);
    const madeBy = app.doc.feature(String(id).split('~')[0]);
    const out = {
      name: st.name, id, kind: info.kind || 'solid', visible: st.visible !== false,
      made_by: madeBy?.name || null,
      volume_in3: r6(mp.volume), surface_area_in2: r6(mp.area), center_of_mass: round(mp.center),
      bbox: { min: round(mp.bbox.min), max: round(mp.bbox.max), size: round(size) },
      size_display: size.map((v) => app.fmtLen(v)).join(' x '),
      weight_lb_if_steel: r3(mp.volume * STEEL_LB_PER_IN3),
      faces: topo.faces.length, edges: topo.edges.length,
      ...(topo.kind === 'mesh' ? { mesh: topo.meta.mesh, ...(topo.meta.mesh?.inside_out ? { mesh_note: 'Inside out: every triangle faces in (the volume came out negative). Reverse Normal (add_feature mesh.reverse) turns them round' } : {}) } : {}), // (0.113.0 c114i) triangles, closed, holes; (0.118.0) inside_out
    };
    // its physical material (MODIFY > Physical Material) and what it weighs in it
    const mat = materialById(app.doc.materialOf(id));
    if (mat) Object.assign(out, { material: mat.name, weight_lb: r3(mp.volume * mat.density) });
    // (0.118.0) its Part Number (body Properties, rename part_number)
    const pn = app.doc.partNumberOf?.(id);
    if (pn) out.part_number = pn;
    const meta = info.meta || {};
    if (meta.sheet) out.sheet_metal = trimForOutput({ rule: meta.sheet.name, thickness: meta.sheet.T, k_factor: meta.sheet.K, ...meta.sheet });
    if (info.member) out.steel_member = trimForOutput(info.member);
    if (meta.duct) {
      out.duct = trimForOutput(meta.duct);
      // (0.85.0) each opening also says which way it faces and whether a fitting is on it
      const rows = ductOpeningRows(app, id);
      if (rows && Array.isArray(out.duct.ends)) out.duct.ends = out.duct.ends.map((e) => { const r = rows.find((x) => x.end === e.id); return r ? { ...e, faces: r.faces, ...(r.open ? { open: true } : { connected_to: r.connected_to }) } : e; });
    }
    if (meta.frame) out.frame = trimForOutput(meta.frame);
    const a = app.anchorOf?.(id);
    if (a) out.rides_on = app.doc.bodyState(a).name || a;
    const cmp = app.compOfBody(id);
    out.component = cmp ? app.compLabel(cmp) : 'top level';
    const riders = (app.bodyList || []).filter((b) => b.anchor === id).map((b) => app.doc.bodyState(b.id).name || b.id);
    if (riders.length) out.anchored_to_it = riders;
    return out;
  }

  async get_sketch({ sketch }) {
    const app = this.app;
    await this.settle();
    const f = findSketch(app, sketch);
    const i = app.doc.featureIndex(f.id);
    const sk = f.sk;
    const sd = app.regen.sketches.get(f.id);
    const points = [], lines = [], circles = [], arcs = [], splines = [], more = [];
    const P = (id) => sk.ents[id];
    for (const [id, e] of Object.entries(sk.ents)) {
      if (e.t === 'point') {
        if (e.origin) continue;
        const o = { id, at: round([e.x, e.y]) };
        if (e.fixed) o.fixed = true;
        if (e.ref) o.projected = true;
        points.push(o);
      } else if (e.t === 'line') {
        const a = P(e.p1), b = P(e.p2);
        lines.push({ id, start: e.p1, end: e.p2, from: round([a.x, a.y]), to: round([b.x, b.y]), length: r6(Math.hypot(b.x - a.x, b.y - a.y)), ...(e.cons ? { construction: true } : {}) });
      } else if (e.t === 'circle') {
        const c = P(e.c);
        circles.push({ id, center: e.c === '_o' ? 'origin' : e.c, at: round([c.x, c.y]), radius: r6(e.r), ...(e.cons ? { construction: true } : {}) });
      } else if (e.t === 'arc') {
        const c = P(e.c), s = P(e.s), en = P(e.e);
        arcs.push({ id, center: e.c === '_o' ? 'origin' : e.c, start: e.s, end: e.e, at: round([c.x, c.y]), radius: r6(Math.hypot(s.x - c.x, s.y - c.y)), from: round([s.x, s.y]), to: round([en.x, en.y]), ...(e.cons ? { construction: true } : {}) });
      } else if (e.t === 'spline') {
        splines.push({ id, points: e.pts, ...(e.cons ? { construction: true } : {}) });
      } else if (MORE_KINDS.has(e.t)) more.push(sketchMoreRow(sk, id)); // (0.113.0)
    }
    const names = Object.fromEntries((sk.names || []).filter(([, id]) => id === '_o' || sk.ents[id]));
    return {
      name: f.name, id: f.id, plane: planeDesc(app, f.plane), frame: frameRow(sd?.frame), ...statusOf(app, f, i),
      degrees_of_freedom: sd?.solve?.dof ?? null,
      names, points, lines, circles, arcs, splines, ...(more.length ? { curves: more } : {}),
      constraints: sk.cons.map((c) => { const { id, t, ...rest } = c; return { id, type: t, ...rest }; }),
      dimensions: sk.dims.map((d) => dimRow(app, d)),
      projected: (sk.proj || []).length,
      regions: regionRows(sd),
    };
  }

  async find_geometry(p) {
    await this.settle();
    if (!['face', 'edge', 'vertex'].includes(p.kind)) fail('kind: face, edge or vertex');
    return findGeometry(this.app, p);
  }

  async snapshot({ view = 'iso', target, width = 1024, height = 768, fit = true, bodies, mode, level } = {}) {
    const W = clampInt(width, 64, 2048, 1024);
    const H = clampInt(height, 64, 2048, 768);
    // (0.106.0) the building's picture: the default while BUILDING is open
    if (target === undefined) target = this.app.workspace === 'building' && this.app.doc.data.building ? 'building' : 'model';
    if (target === 'building') return this.building({ action: 'picture', mode, level, width: W, height: H });
    if (target === 'drawing') return this.drawingSnapshot(W, H);
    if (target !== 'model') fail('target: model, drawing or building');
    if (view !== 'current' && !Object.hasOwn(VIEWS, view)) fail(`view: one of ${[...Object.keys(VIEWS), 'current'].join(', ')}`);
    await this.settle();
    const app = this.app;
    const vp = app.vp;
    const only = Array.isArray(bodies) && bodies.length ? new Set(findBodyList(app, bodies)) : null;
    let shown = [];
    // RENDER: on the scene's own solid background (an environment background is drawn by the look itself)
    const scene = app.renderWs?.active ? app.renderWs.scene() : null;
    if (scene) await app.renderWs.settled();
    const url = capturePicture(vp, {
      width: W, height: H, background: scene ? (scene.background === 'color' ? scene.color : null) : ['#ffffff', '#dde3ea'],
      setup: () => {
        if (only) for (const [id, b] of vp.bodies) b.group.visible = only.has(id);
        if (view !== 'current') turnTo(vp.nav, view);
        if (fit) {
          const box = new THREE.Box3();
          for (const b of vp.bodies.values()) if (b.group.visible) box.expandByObject(b.mesh);
          if (box.isEmpty()) vp.fitAll(); else vp.fitBox(box);
        } else vp.nav.applyToCameras();
        shown = [...vp.bodies.entries()].filter(([, b]) => b.group.visible).map(([id]) => bodyName(app, id));
      },
    });
    // (0.86.0) SHOP and TAKEOFF show their own scene: the picture is that, not the design's bodies
    const other = app.workspace === 'shop' ? 'the SHOP floor (shop action "close" first for the design)' : app.workspace === 'takeoff' ? 'the TAKEOFF workspace (takeoff action "close" first for the design alone)' : null;
    return { image: url.slice(url.indexOf(',') + 1), mime: 'image/png', width: W, height: H, view, bodies: shown, ...(other ? { workspace: app.workspace, note: `The picture shows ${other}.` } : {}) };
  }

  /** PNG of a drawing sheet (the open drawing, else the first one). */
  async drawingSnapshot(W, H) {
    const app = this.app;
    const w = app.drawingWs;
    const list = app.doc.data.drawings || [];
    if (!w || !list.length) fail('The design has no drawings (create_drawing makes one)');
    if (!w.drawing) w.drawingId = list[0].id;
    const dw = w.drawing;
    const idx = Math.min(w.sheetIdx || 0, dw.sheets.length - 1);
    let model;
    // (0.75.0: not the screen's while something is temporarily hidden there)
    if (app.workspace === 'drawing' && w.viewData && w.drawingId === dw.id && !tempOn(w.tempOf?.())) model = w.sheetModel();
    else {
      const data = await w.engine.sheet(dw, dw.sheets[idx]);
      const parts = await partsList(app, dw, { denom: dw.style?.partsDenom || 16, sheet: dw.sheets[idx] });
      model = w.sheetModel(idx, data, parts);
    }
    let svg = renderSheetSVG(model, { forPrint: true });
    // pixel size for the rasterizer, keeping the sheet's proportions inside W x H
    const k = Math.min(W / dw.w, H / dw.h);
    const pw = Math.round(dw.w * k), ph = Math.round(dw.h * k);
    svg = svg.replace(/^<svg([^>]*?)\swidth="[^"]*"\sheight="[^"]*"/, `<svg$1 width="${pw}" height="${ph}"`);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('the sheet could not be drawn')); img.src = url; });
      const c = document.createElement('canvas');
      c.width = pw; c.height = ph;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, pw, ph);
      g.drawImage(img, 0, 0, pw, ph);
      const png = c.toDataURL('image/png');
      return { image: png.slice(png.indexOf(',') + 1), mime: 'image/png', width: pw, height: ph, drawing: dw.name, sheet: `${idx + 1} of ${dw.sheets.length}` };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  list_commands() {
    const app = this.app;
    const tabOf = new Map();
    for (const t of app.workspaces?.design?.tabs || []) {
      for (const g of t.groups || []) for (const id of [...(g.buttons || []), ...(g.menu || [])]) if (!tabOf.has(id)) tabOf.set(id, t.label);
    }
    const commands = [...app.cmds.values()].filter((c) => c.edits).map((c) => ({ id: c.id, label: c.label, toolset: tabOf.get(c.id) || '', ...(c.tip ? { tip: c.tip } : {}) }));
    return { commands, note: 'Sketches are made with create_sketch, not add_feature.' };
  }

  async describe_command({ command, feature }) {
    const app = this.app;
    await this.prepare();
    let cmd;
    let editing = null;
    if (feature !== undefined && feature !== null && feature !== '') {
      editing = findFeature(app, feature);
      if (editing.type === 'sketch') fail(`${editing.name} is a sketch: get_sketch describes it, edit_sketch changes it`);
      if (!editCommand(app, editing)) fail(`${editing.type} features have no edit dialog`);
      await app.editFeature(editing.id);
    } else {
      const def = findCommandDef(app, command);
      app.setSelection([]);
      await this.openCommand(def.id);
    }
    cmd = app.command;
    if (!cmd?.dlg) fail('The command did not open its dialog');
    try {
      return {
        command: cmd.def.id, label: cmd.def.label, ...(editing ? { editing: editing.name } : {}),
        inputs: describeInputs(app, cmd),
        note: 'Inputs marked "shown": false only apply with other options (see the dropdowns). Give add_feature / edit_feature inputs by id.',
      };
    } finally {
      if (app.command === cmd) await app.cancelCommand();
    }
  }

  // ================================================================== model
  async create_sketch({ plane, name, geometry = [], constraints = [], dimensions = [], auto_constrain: auto = null, explode_text: explode = [] }) {
    const app = this.app;
    await this.prepare();
    if (plane === undefined || plane === null) fail('plane: "XY", "XZ", "YZ", {"plane": "Plane1"} or a planar face');
    if (name !== undefined) checkNewFeatureName(app, name);
    const items = await resolveItems(app, plane, { accept: new Set(['plane', 'face']), what: 'plane' });
    const it = items[0];
    if (items.length !== 1 || !['plane', 'face'].includes(it.kind)) fail('plane: give one plane or planar face ("XY", "XZ", "YZ", {"plane": "Plane1"}, {"body": "Body1", "face": {...}})');
    if (it.kind === 'face' && it.faceType && it.faceType !== 'PLANE') fail(`plane: face ${it.i} of ${bodyName(app, it.bodyId)} is ${it.faceType.toLowerCase()}, not flat`);
    const planeRef = await planeFromItem(app, it);
    const { frame } = await app.kernel.call('frame', { index: app.doc.marker, plane: planeRef });
    let fid = null;
    let gen = null;
    const fonts = await sketchFonts(geometry); // (0.113.0) the fonts its texts use, read first
    await app.commit('Create Sketch', (doc) => {
      const f = { id: uid('sketch'), type: 'sketch', name: name ? String(name).trim() : doc.nextName('Sketch'), plane: planeRef, sk: newSketchData() };
      gen = applySketchSpec(f.sk, { geometry, constraints, dimensions, explode_text: explode }, { ...sketchEnv(doc, f.id, {}, frame), font: fonts });
      if (auto) gen.auto = autoConstrainSpec(doc, f.sk, f.id, auto);
      f.sk.names = Object.entries(gen.names);
      doc.addFeature(f);
      fid = f.id;
    }, app.doc.marker);
    await this.settle();
    return sketchResult(app, fid, gen);
  }

  async edit_sketch({ sketch, plane, geometry = [], constraints = [], dimensions = [], delete: del = [], set_dimensions: setDims = [], auto_constrain: auto = null, explode_text: explode = [] }) {
    const app = this.app;
    await this.prepare();
    const f = findSketch(app, sketch);
    const before = this.statuses();
    // (0.103.0) Redefine Sketch Plane: the sketch put on another plane or planar face first, an undo step of its own
    if (plane !== undefined && plane !== null) {
      await this.redefineSketchPlane(f, plane);
      if (![geometry, constraints, dimensions, del, setDims, explode].some((x) => [].concat(x || []).length) && !auto) {
        await this.settle();
        return { ...sketchResult(app, f.id, null), ...this.statusChanges(before, new Set([f.id])) };
      }
    }
    const frame = app.regen.sketches.get(f.id)?.frame || null;
    let gen = null;
    const fonts = await sketchFonts(geometry);
    await app.commit(`Edit ${f.name}`, (doc) => {
      const sk = doc.feature(f.id).sk;
      const names = Object.fromEntries((sk.names || []).filter(([, id]) => id === '_o' || sk.ents[id]));
      for (const [k, sd] of [].concat(setDims || []).entries()) {
        const key = String(sd?.dimension ?? '').trim();
        const d = sk.dims.find((x) => x.param === key) || sk.dims.find((x) => x.id === key);
        if (!d) throw new SketchSpecError(`set_dimensions[${k}]: ${f.name} has no dimension "${key}" (get_sketch lists them by parameter)`);
        const kind = d.t === 'angle' ? 'angle' : 'length';
        const expr = exprFor(sd.value, kind, `set_dimensions[${k}] (${key})`);
        const t = doc.tryParamExpr(d.param, expr);
        if (!t.ok) throw new SketchSpecError(`set_dimensions[${k}] (${key}): ${t.error}`);
        doc.setParamExpr(d.param, expr);
      }
      const dels = [].concat(del || []).map(String);
      const dimDel = dels.filter((x) => sk.dims.some((d) => d.param === x || d.id === x));
      for (const x of dimDel) {
        const d = sk.dims.find((y) => y.param === x || y.id === x);
        sk.dims = sk.dims.filter((y) => y !== d);
        if (d.param) doc.deleteParam(d.param);
      }
      const entDel = dels.filter((x) => !dimDel.includes(x));
      gen = applySketchSpec(sk, { geometry, constraints, dimensions, delete: entDel, explode_text: explode }, { ...sketchEnv(doc, f.id, names, frame), font: fonts });
      if (auto) gen.auto = autoConstrainSpec(doc, sk, f.id, auto);
      for (const p of gen.removedParams || []) if (p && doc.param(p)) doc.deleteParam(p);
      sk.names = Object.entries(gen.names);
    }, f.id);
    await this.settle();
    // (0.86.0) every dimension of the sketch with its id: set_dimensions and delete name them, and the ids move on
    const dimsNow = (app.doc.feature(f.id)?.sk?.dims || []).map((d) => dimRow(app, d));
    return { ...sketchResult(app, f.id, gen), all_dimensions: dimsNow.slice(0, 40), ...(dimsNow.length > 40 ? { all_dimensions_more: dimsNow.length - 40 } : {}), ...this.statusChanges(before, new Set([f.id])) };
  }

  /**
   * (0.103.0) A sketch put on another plane or planar face (Redefine Sketch Plane): one that is there before the sketch in
   * the timeline (a face is found by its name in the body as it stands before the sketch). One undo step.
   */
  async redefineSketchPlane(f, plane) {
    const app = this.app;
    const k = app.doc.featureIndex(f.id);
    const items = await resolveItems(app, plane, { accept: new Set(['plane', 'face']), what: 'plane' });
    const it = items[0];
    if (items.length !== 1 || !['plane', 'face'].includes(it.kind)) fail('plane: give one plane or planar face ("XY", "XZ", "YZ", {"plane": "Plane1"}, {"body": "Body1", "face": {...}})');
    if (it.kind === 'face' && it.faceType && it.faceType !== 'PLANE') fail(`plane: face ${it.i} of ${bodyName(app, it.bodyId)} is ${it.faceType.toLowerCase()}, not flat`);
    if (it.kind === 'plane' && it.ref?.kind === 'cplane') {
      const why = cplaneRefusal(app, f, it.ref.id);
      if (why) fail(`plane: ${why}: ${/comes after/.test(why) ? 'a sketch sits on a plane made before it' : /failed$/.test(why) ? 'give another plane' : 'give a plane that is on'}`);
    }
    const planeRef = await planeFromItem(app, it);
    let r = null;
    try { r = await app.kernel.call('frame', { index: k, plane: planeRef }); } catch { r = null; }
    if (!r?.frame) fail(`plane: that ${it.kind} is not there before ${f.name} in the timeline: a sketch sits on a plane or face made before it`);
    await app.commit('Redefine Sketch Plane', (doc) => { doc.feature(f.id).plane = planeRef; }, f.id);
  }

  async add_feature({ command, inputs = {}, name, keep_on_error = false }) {
    // (0.86.0) a call that adds nothing says so: an AI that undoes after it takes back the feature before it
    try { return await this.addFeature({ command, inputs, name, keep_on_error }); } catch (e) { throw nothingAdded(e); }
  }

  async addFeature({ command, inputs = {}, name, keep_on_error = false }) {
    const app = this.app;
    await this.prepare();
    const def = findCommandDef(app, command);
    if (name !== undefined && name !== null) checkNewFeatureName(app, name);
    const known = new Set(app.doc.features.map((f) => f.id));
    const before = this.statuses();
    app.setSelection([]); // a stale pick must not slip into the dialog as pre-selection
    await this.openCommand(def.id);
    const cmd = app.command;
    if (!cmd?.dlg) fail(`${def.label} did not open its dialog`);
    let ignored = [];
    let given = new Set();
    const notes = [];
    try {
      if (name) {
        const orig = cmd.afterAdd;
        cmd.afterAdd = function (f, doc) { orig?.call(this, f, doc); f.name = String(name).trim(); };
      }
      ({ ignored, given } = await this.applyInputs(cmd, inputs));
      checkOperationGiven(app, cmd, def, given);
      if (def.id === 'hole' && !given.has('flip')) { const n = await holeIntoMetal(app, cmd); if (n) notes.push(n); }
      if (def.id === 'sm.rip') { const n = ripGap(app, cmd, given); if (n) notes.push(n); }
      await this.pressOK(cmd);
    } catch (e) {
      if (app.command === cmd) await app.cancelCommand();
      throw e;
    }
    await this.settle();
    const added = app.doc.features.filter((f) => !known.has(f.id));
    if (!added.length) fail(`${def.label}: nothing was added`);
    const f = added[added.length - 1];
    const i = app.doc.featureIndex(f.id);
    const st = statusOf(app, f, i);
    if (st.status === 'error' && !keep_on_error) {
      const edges = faultyEdgesText(app, f);
      await app.undo();
      await this.settle();
      // the engine's message may already say what failed ("Fillet failed (radius too large?)"): not twice
      const why = st.message || 'error';
      const said = why.toLowerCase().startsWith(`${String(def.label).toLowerCase()} failed`);
      fail(`${said ? why : `${def.label} failed: ${why}`}${edges}. It was removed again, so there is nothing to undo (pass keep_on_error: true to keep a failed feature on the timeline).`);
    }
    // (0.86.0) a warning that means the feature is not what was asked: a cut that takes nothing off, a flange on both the
    // top and bottom edge of one side, a sheet whose thickness is not its rule's. Shown on the timeline by hand; an AI
    // does not see it, so it is refused
    const wrong = st.status === 'warning' && !keep_on_error ? aiWrongWarning(def.id, st.message || '') : null;
    if (wrong) {
      await app.undo();
      await this.settle();
      fail(`${def.label}: ${wrong} It was removed again, so there is nothing to undo.`);
    }
    const sums = await bodySummaries(app, f);
    // (0.118.0 B7) a Move/Copy moves a body as it is: one that could not be measured before the move either is kept as
    // it was moved (the move did not break it), with a note saying so
    const already = sums.broken?.length && !keep_on_error ? await brokenBeforeMove(app, f, sums.broken) : [];
    if (already.length) {
      sums.broken = sums.broken.filter((n) => !already.includes(n));
      notes.push(`${already.join(', ')} could not be measured before this move either (not a whole solid): the move was kept. Check the step that made ${already.length === 1 ? 'it' : 'them'}`);
    }
    if (sums.broken?.length && !keep_on_error) {
      await app.undo();
      await this.settle();
      const moved = def.id === 'move' ? ' It measured as a whole solid before this move: try the move again (a Rotate, then a Translate, as two steps if it fails again).' : '';
      fail(`${def.label} made ${sums.broken.join(', ')} a shape that is not a whole solid (AlmostCAD cannot measure it). It was removed again, so there is nothing to undo.${moved}`);
    }
    delete sums.broken;
    return { feature: featureRow(app, f), ...bodyChanges(app, f), ...sums, ...(await meshReportOf(app, f)), ...flangeRows(app, f), ...memberRows(app, f, sums), ...fittingOpenings(app, f), ...(await constructionRow(app, f)), ...(notes.length ? { notes } : {}), ...(ignored.length ? { ignored_inputs: ignored, ignored_note: 'not used with the chosen options' } : {}), ...this.statusChanges(before, new Set([f.id])) };
  }

  async edit_feature({ feature, inputs = {}, keep_on_error = false }) {
    const app = this.app;
    await this.prepare();
    const f = findFeature(app, feature);
    if (f.type === 'sketch') fail(`${f.name} is a sketch: use edit_sketch`);
    if (!editCommand(app, f)) fail(`${f.type} features cannot be edited`);
    const before = this.statuses();
    const had = new Set(app.vp.bodies.keys());
    await app.editFeature(f.id);
    const cmd = app.command;
    if (!cmd?.dlg || cmd.editing?.id !== f.id) fail(`The edit dialog of ${f.name} did not open`);
    let ignored = [];
    // (0.86.0) the expressions the edit replaces: a value given where a parameter was unlinks it, and the answer says so
    const all = dialogInputs(cmd);
    const was = new Map();
    for (const key of Object.keys(inputs && typeof inputs === 'object' ? inputs : {})) {
      try { const inp = lookupInput(cmd, all, key); if (inp.type === 'value') was.set(inp, inp.expr); } catch { /* applyInputs says what is wrong */ }
    }
    try {
      ({ ignored } = await this.applyInputs(cmd, inputs));
      await this.pressOK(cmd);
    } catch (e) {
      if (app.command === cmd) await app.cancelCommand();
      throw e;
    }
    const unlinked = [];
    for (const [inp, old] of was) {
      const now = userParamsIn(app, inp.expr);
      const lost = [...userParamsIn(app, old)].filter((n) => !now.has(n));
      if (lost.length) unlinked.push({ input: inp.id, was: old, now: inp.expr, no_longer_follows: lost });
    }
    await this.settle();
    const ff = app.doc.feature(f.id);
    const st = statusOf(app, ff, app.doc.featureIndex(f.id));
    if (st.status === 'error' && before.get(f.id)?.status !== 'error' && !keep_on_error) {
      const edges = faultyEdgesText(app, ff);
      await app.undo();
      await this.settle();
      fail(`${f.name} fails with these inputs: ${st.message || 'error'}${edges}. The edit was undone (pass keep_on_error: true to keep it).`);
    }
    const wrongNow = st.status === 'warning' && !keep_on_error ? aiWrongWarning(ff.type, st.message || '') : null;
    if (wrongNow && aiWrongWarning(ff.type, before.get(f.id)?.message || '') !== wrongNow) {
      await app.undo();
      await this.settle();
      fail(`${f.name}: with these inputs ${wrongNow} The edit was undone.`);
    }
    const sums = await bodySummaries(app, ff, had);
    if (sums.broken?.length && !keep_on_error) {
      await app.undo();
      await this.settle();
      fail(`${f.name} with these inputs makes ${sums.broken.join(', ')} a shape that is not a whole solid (AlmostCAD cannot measure it). The edit was undone.`);
    }
    delete sums.broken;
    // the bodies it rebuilt are the ones it had: changed, not made (only a body it did not have before is new)
    const changes = bodyChanges(app, ff);
    if (changes.bodies_created) {
      const names = new Set([...had].map((id) => bodyName(app, id)));
      const kept = changes.bodies_created.filter((n) => names.has(n));
      const fresh = changes.bodies_created.filter((n) => !names.has(n));
      if (kept.length) changes.bodies_modified = [...new Set([...(changes.bodies_modified || []), ...kept])];
      if (fresh.length) changes.bodies_created = fresh; else delete changes.bodies_created;
    }
    return {
      feature: featureRow(app, ff), ...changes, ...sums, ...(await meshReportOf(app, ff)), ...flangeRows(app, ff), ...memberRows(app, ff, sums), ...fittingOpenings(app, ff),
      ...(unlinked.length ? { unlinked, unlinked_note: 'These inputs no longer follow the parameters named. To link one again, give the parameter (or an expression with it) as the input.' } : {}),
      ...(ignored.length ? { ignored_inputs: ignored, ignored_note: 'not used with the chosen options' } : {}), ...this.statusChanges(before, new Set([f.id])),
    };
  }

  async delete_features({ features }) {
    const app = this.app;
    await this.prepare();
    const list = [...new Set([].concat(features ?? []).map((x) => findFeature(app, x)))];
    if (!list.length) fail('features: name at least one feature');
    const ids = list.map((f) => f.id);
    const before = this.statuses();
    const re = new RegExp(ids.map((i) => `"${escapeRe(i)}["~]`).join('|'));
    const dependents = app.doc.features.filter((f) => !ids.includes(f.id) && re.test(JSON.stringify({ ...f, id: null }))).map((f) => f.name);
    const first = Math.min(...ids.map((id) => app.doc.featureIndex(id)));
    await app.commit(list.length > 1 ? `Delete ${list.length} features` : `Delete ${list[0].name}`, (d) => { for (const id of ids) d.removeFeature(id); }, Math.max(0, first));
    app.emit('timelineSelect', []);
    await this.settle();
    return { deleted: list.map((f) => f.name), ...(dependents.length ? { dependents } : {}), ...this.statusChanges(before) };
  }

  async suppress_features({ features, suppressed }) {
    const app = this.app;
    await this.prepare();
    const list = [...new Set([].concat(features ?? []).map((x) => findFeature(app, x)))];
    if (!list.length) fail('features: name at least one feature');
    if (typeof suppressed !== 'boolean') fail('suppressed: true or false');
    const before = this.statuses();
    await app.suppressFeatures(list.map((f) => f.id), suppressed);
    await this.settle();
    return { [suppressed ? 'suppressed' : 'unsuppressed']: list.map((f) => f.name), ...this.statusChanges(before) };
  }

  async rename({ feature, body, document: isDoc, name, part_number: partNumber }) {
    const app = this.app;
    await this.prepare({ design: false });
    const n = String(name ?? '').trim();
    const targets = [feature !== undefined && feature !== null, body !== undefined && body !== null, !!isDoc].filter(Boolean).length;
    if (targets !== 1) fail('rename: give exactly one of "feature", "body" or "document": true');
    // (0.118.0) a body's Part Number, alone or with a new name
    const hasPn = partNumber !== undefined && partNumber !== null;
    if (hasPn && (body === undefined || body === null)) fail('part_number: only a body has a part number (give body with it)');
    if (hasPn && typeof partNumber !== 'string') fail('part_number: text, like "SK-104" ("" clears it)');
    if (!n && !hasPn) fail(body !== undefined && body !== null ? 'name: give the new name, or part_number to set the body\'s part number' : 'name: give the new name');
    if (hasPn) {
      const id = findBody(app, body);
      const pn = partNumber.trim();
      if (pn.length > 64) fail('part_number: 64 characters at most');
      const old = app.doc.partNumberOf(id);
      if (n && n !== app.doc.bodyState(id).name && [...app.vp.bodies.keys()].some((x) => x !== id && lc(app.doc.bodyState(x).name) === lc(n))) fail(`Another body is already named "${n}"`);
      const was = app.doc.bodyState(id).name;
      const renamed = !!n && n !== was;
      if (pn !== old || renamed) {
        app.editState(renamed ? 'Rename body' : pn ? 'Set part number' : 'Clear part number', (doc) => {
          const st = doc.bodyState(app.bodyRoot ? app.bodyRoot(id) : id);
          if (renamed) st.name = n;
          if (pn !== old) st.pn = pn;
        });
      }
      return { body: app.doc.bodyState(id).name, ...(renamed ? { was } : {}), part_number: pn, ...(pn !== old ? { part_number_was: old } : {}), ...(pn === old && !renamed ? { unchanged: true } : {}) };
    }
    if (feature !== undefined && feature !== null) {
      const f = findFeature(app, feature);
      if (f.name === n) return { feature: n, unchanged: true };
      checkNewFeatureName(app, n, f.id);
      const old = f.name;
      await app.commit('Rename', (doc) => { doc.feature(f.id).name = n; }, Math.max(0, app.doc.featureIndex(f.id)));
      await this.settle();
      return { feature: n, was: old };
    }
    if (body !== undefined && body !== null) {
      const id = findBody(app, body);
      const old = app.doc.bodyState(id).name;
      if (old === n) return { body: n, unchanged: true };
      if ([...app.vp.bodies.keys()].some((x) => x !== id && lc(app.doc.bodyState(x).name) === lc(n))) fail(`Another body is already named "${n}"`);
      app.editState('Rename body', (doc) => { doc.bodyState(app.bodyRoot ? app.bodyRoot(id) : id).name = n; });
      return { body: n, was: old };
    }
    const old = app.doc.name;
    app.editState('Rename design', (doc) => { doc.data.name = n; });
    app.setTitle();
    return { document: n, was: old };
  }

  async set_parameter({ name, expression, comment, kind }) {
    const app = this.app;
    await this.prepare();
    const doc = app.doc;
    const n = String(name ?? '').trim();
    const expr = String(expression ?? '').trim();
    if (!n) fail('name: the parameter name');
    if (!expr) fail('expression: the new value, e.g. "24 in" or "W / 2"');
    const before = this.statuses();
    const p = doc.param(n);
    // (0.114.0) a joint's motion moves as a drag moves it: through the Motion Link that drives it, stopping at contact
    const route = p && p.kind !== 'text' ? motionRoute(app, n) : null;
    if (route) {
      let v;
      try { v = doc.evalExpr(expr, p.kind); } catch (e) { fail(`${n} = ${expr}: ${e.message}`); }
      if (!Number.isFinite(v)) fail(`${n} = ${expr}: not a valid ${p.kind}`);
      const r = await setJointValue(app, n, v, `Change ${n}`);
      await this.settle();
      const fmt = (x, nm) => (doc.param(nm)?.kind === 'angle' ? app.fmtAng(x) : app.fmtLen(x));
      const words = jointMoveWords(app, n, r, fmt);
      return { parameter: paramRow(app, n), used_by: featuresUsing(app, n), ...(r.link ? { driven_by: r.link, moved: r.moved } : {}), ...(r.stopped ? { stopped_at_contact: r.stopped } : {}), ...(words ? { note: words } : {}), ...this.statusChanges(before) };
    }
    if (p) {
      const t = doc.tryParamExpr(n, expr);
      if (!t.ok) fail(`${n} = ${expr}: ${t.error}`);
      const at = doc.firstFeatureUsing([n]);
      await app.commit(`Change ${n}`, (d) => {
        d.setParamExpr(n, expr);
        if (comment !== undefined && comment !== null) d.data.params[n].comment = String(comment);
      }, at >= 0 ? at : doc.features.length);
    } else {
      if (!isValidParamName(n)) {
        // (0.86.0) say which rule it breaks: a unit's or a function's name reads as that in every expression
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) fail(`"${n}" cannot be a parameter name: ${/^(pi|PI)$/.test(n) ? 'pi is the number' : 'it is the name of a unit or a function in expressions'} (try "${n}_size" or a word like "Width")`);
        fail(`"${n}" is not a valid parameter name (start with a letter; letters, digits and _)`);
      }
      if (/^d\d+$/i.test(n)) fail(`"${n}" looks like a model parameter (d1, d2...): choose a descriptive name for a user parameter`);
      // (0.86.0) a name that reads like a joint's or a machine axis's place but is none of this design's: it would be a
      // new parameter that moves nothing (a slider's place is Slider1, not Rev1)
      if (/^(rev|revolute|slider|cylindrical|planar|ball|pinslot|rigid)\d+(_[a-z]+)?$/i.test(n)) {
        const moving = motionParamNames(doc);
        fail(`${n} is not a joint of this design, so it would be a new parameter that moves nothing. ${moving.length ? `The places that move: ${moving.join(', ')}` : 'The design has no joints or machine axes yet'}`);
      }
      const k = kind || 'length';
      if (!['length', 'angle', 'count', 'scalar', 'text'].includes(k)) fail('kind: length, angle, count, scalar or text'); // (0.113.0 c114c: text)
      let v;
      try { v = doc.evalExpr(expr, k); } catch (e) { fail(`${n} = ${expr}: ${e.message}`); }
      if (k !== 'text' && !Number.isFinite(v)) fail(`${n} = ${expr}: not a valid ${k}`);
      await app.commit(`Add ${n}`, (d) => d.setUserParam(n, expr, k, comment ? String(comment) : ''), doc.features.length);
    }
    await this.settle();
    // (0.86.0) a joint's place outside its limits is held at the limit: said, since nothing else moves to show it
    const held = heldAtLimit(app, n);
    return { parameter: paramRow(app, n), used_by: featuresUsing(app, n), ...(p ? {} : { created: true, note: `${n} is a new user parameter: nothing uses it until an input or dimension names it` }), ...(held ? { held } : {}), ...this.statusChanges(before) };
  }

  async delete_parameter({ name }) {
    const app = this.app;
    await this.prepare();
    const doc = app.doc;
    const n = String(name ?? '').trim();
    const p = doc.param(n);
    if (!p) fail(`There is no parameter "${n}"`);
    if (!p.user) fail(`${n} belongs to ${doc.feature(p.owner)?.name || 'a feature'}: it is removed with that feature or dimension`);
    const deps = [...doc.dependents(n)];
    if (deps.length) fail(`${n} is used by ${deps.join(', ')}: change those first`);
    const users = featuresUsing(app, n);
    if (users.length) fail(`${n} is used by ${users.join(', ')}: change those first`);
    await app.commit(`Delete ${n}`, (d) => d.deleteParam(n), doc.features.length);
    await this.settle();
    return { deleted: n };
  }

  async set_timeline_marker({ after, position, end }) {
    const app = this.app;
    await this.prepare();
    const doc = app.doc;
    let n;
    if (end) n = doc.features.length;
    else if (after !== undefined && after !== null) n = doc.featureIndex(findFeature(app, after).id) + 1;
    else if (position !== undefined && position !== null) n = clampInt(position, 0, doc.features.length, doc.marker);
    else fail('give "after" (a feature), "position" (0 = before everything) or "end": true');
    const old = doc.marker;
    doc.setMarker(n);
    if (doc.marker !== old) {
      doc.dirty = true;
      app.setTitle();
      await app.regenerate(Math.min(old, doc.marker));
      await this.settle();
    }
    return { position: doc.marker, of: doc.features.length, rolled_back: doc.features.slice(doc.marker).map((f) => f.name) };
  }

  async undo({ steps = 1 } = {}) {
    return this.history('undo', steps);
  }

  async redo({ steps = 1 } = {}) {
    return this.history('redo', steps);
  }

  async history(which, steps) {
    const app = this.app;
    await this.prepare({ design: false });
    const n = clampInt(steps, 1, 50, 1);
    const done = [];
    const stack = which === 'undo' ? app.doc.history.undoStack : app.doc.history.redoStack;
    for (let i = 0; i < n; i++) {
      const top = stack[stack.length - 1];
      if (!top) break;
      await app[which]();
      done.push(top.label);
      await this.settle();
    }
    if (!done.length) fail(`Nothing to ${which}`);
    return { [which === 'undo' ? 'undone' : 'redone']: done, can_undo: app.doc.history.canUndo(), can_redo: app.doc.history.canRedo() };
  }

  async measure({ a, b }) {
    const app = this.app;
    await this.settle();
    const topo = new Topology(app);
    const A = await this.measureTarget(a, 'a', topo);
    const B = b !== undefined && b !== null ? await this.measureTarget(b, 'b', topo) : null;
    const r = await app.kernel.call('measure', { index: stateIndex(app), a: A, b: B });
    const L = (v) => app.fmtLen(v);
    const out = {};
    if (B) {
      out.distance = r6(r.distance);
      out.distance_display = L(r.distance);
      if (r.p1) { out.closest_points = [round(r.p1), round(r.p2)]; out.dx = r6(r.dx); out.dy = r6(r.dy); out.dz = r6(r.dz); }
      if (r.angle !== undefined) out.angle_deg = r6(r.angle);
    } else {
      if (r.area !== undefined) { out.area_in2 = r6(r.area); if (r.sig?.t) out.face_type = r.sig.t; if (r.sig?.n) out.normal = round(r.sig.n); }
      if (r.length !== undefined) { out.length = r6(r.length); out.length_display = L(r.length); if (r.sig?.t) out.edge_type = r.sig.t; if (r.sig?.r !== undefined) out.radius = r6(r.sig.r); }
      if (r.volume !== undefined) {
        out.volume_in3 = r6(r.volume); out.center_of_mass = round(r.center);
        const s = [0, 1, 2].map((k) => r.bbox.max[k] - r.bbox.min[k]);
        out.size = round(s); out.size_display = s.map(L).join(' x ');
      }
      if (r.point) out.point = round(r.point);
    }
    return out;
  }

  async measureTarget(v, what, topo) {
    const items = await resolveItems(this.app, v, { what, topo });
    if (items.length !== 1) fail(`${what}: measure takes one item (this reference gives ${items.length})`);
    const it = items[0];
    if (it.kind === 'face' || it.kind === 'edge') return { kind: it.kind, body: it.bodyId, index: it.i };
    if (it.kind === 'body') return { kind: 'body', body: it.bodyId };
    if (it.p && ['vertex', 'point', 'sketchPoint'].includes(it.kind)) return { kind: 'point', p: it.p };
    fail(`${what}: measure works on faces, edges, bodies and points`);
    return null;
  }

  async flat_pattern({ body }) {
    const app = this.app;
    await this.settle();
    const id = sheetBodyId(app, body);
    const d = await this.flatData(id);
    // (0.86.0) an outline that did not close gives a blank size that looks right and is not: no blank is given then
    const open = (d.warnings || []).find((x) => /did not close/i.test(x));
    return {
      body: bodyName(app, id),
      ...(open ? { blank: null, closed: false, error: `The flat pattern's outline did not close (${open}): its size is not the blank's, and its DXF would not cut. Look for walls that touch (a rip gap under twice the thickness), a closed box, or hems that run into each other.` }
        : { blank: { width: r6(d.size.w), height: r6(d.size.h), display: `${app.fmtDec(d.size.w)} x ${app.fmtDec(d.size.h)}` } }),
      area_in2: r6(d.area),
      rule: d.rule?.name || null, thickness: r6(d.rule?.T), k_factor: d.rule?.K ?? null,
      // (0.102.0) the rule's Hem deduction (flat and double hems' flat length) when it has one
      ...(Number.isFinite(d.rule?.hemD) ? { hem_deduction: r6(d.rule.hemD) } : {}),
      bends: (d.bends || []).map((b, i) => ({
        bend: i + 1, angle_deg: r6(b.angle), inside_radius: r6(b.radius), direction: b.up ? 'up' : 'down',
        length: b.center ? r6(Math.hypot(b.center[1][0] - b.center[0][0], b.center[1][1] - b.center[0][1])) : undefined,
        ...(b.hem ? { hem: b.hem, hem_fold: b.hemFold || 1, bend_allowance: r6(b.ba) } : {}),
      })),
      cutouts: (d.holes || []).length,
      warnings: d.warnings || [],
    };
  }

  async flatData(bodyId) {
    const app = this.app;
    const rec = app.doc.data.flatPatterns?.[app.flatKey ? app.flatKey(bodyId) : String(bodyId).split('~')[0]];
    return app.kernel.call('flatPattern', { index: stateIndex(app), bodyId, stationary: rec?.stationary || null, mesh: false });
  }

  async cut_list() {
    const app = this.app;
    if (typeof app.refreshCutList !== 'function') fail('The steel toolset is not loaded');
    await this.settle();
    const rows = await app.refreshCutList();
    const denom = FRAME_STANDARDS.lengthDenom || 16;
    const data = groupCutList(rows, { denom });
    const r2 = (v) => Math.round(v * 100) / 100;
    return {
      items: data.items.map((it) => ({
        item: it.item, kind: it.kind, section: it.label,
        ...(it.kind === 'member' ? { length: r6(it.length), length_display: app.fmtLen(it.length, { denom }), end_cuts_deg: [it.angle0, it.angle1] } : {}),
        qty: it.qty, weight_each_lb: r2(it.wEach), weight_total_lb: r2(it.wTotal), bodies: it.names,
      })),
      totals: { pieces: data.totals.pieces, members: data.totals.members, plates: data.totals.plates, weight_lb: r2(data.totals.weight), member_length: r6(data.totals.memberLength), member_length_display: app.fmtLen(data.totals.memberLength, { denom }) },
    };
  }

  async bill_of_materials() {
    await this.settle();
    const data = await billOfMaterials(this.app);
    const r3w = (v) => (v === null || v === undefined ? null : Math.round(v * 1000) / 1000);
    return {
      sections: data.sections.map((s) => ({
        section: s.label,
        items: s.rows.map((r) => ({
          item: r.item, qty: r.qty, description: r.desc, detail: r.detail || '', material: r.material || '', ...(r.pn ? { part_number: r.pn } : {}),
          weight_each_lb: r3w(r.wEach), weight_total_lb: r3w(r.wTotal), bodies: r.bodyIds.map((id) => bodyName(this.app, id)),
        })),
      })),
      totals: { items: data.totals.items, pieces: data.totals.pieces, weight_lb: Math.round(data.totals.weight * 100) / 100 },
    };
  }

  async fab_check({ interference = true } = {}) {
    await this.settle();
    const app = this.app;
    let r = null;
    for (let i = 0; i < 5 && (!r || r.stale); i++) r = await fabCheck(app, { interference: interference !== false });
    if (r.stale) fail('The design kept changing during the check; try again');
    const sev = { error: 'error', warn: 'warning', info: 'note' };
    const m = machinesText(r.summary, r.machines);
    return {
      summary: {
        errors: r.summary.errors, warnings: r.summary.warnings, notes: r.summary.infos, parts_checked: r.summary.parts,
        cutting_process: r.summary.process, interference_checked: r.summary.interference,
        press_brake_die: r.summary.dieEstimated ? 'estimated at 8 x T (10 x T over 1/2 in): the shop has not entered its V dies' : 'the shop\'s V dies',
      },
      shop_machines: m.line,
      not_checked: m.missing.map((x) => `${x}: not entered in Preferences > Shop Machines`),
      findings: r.issues.map((i) => ({
        severity: sev[i.sev], check: i.title, rule: i.rule, parts: i.bodies.map((id) => bodyName(app, id)), what_to_fix: i.text,
        at: i.at ? i.at.map(r6) : null, ...(i.verify ? { sources_disagree: true } : {}),
      })),
    };
  }

  find_part({ query, limit = 8 }) {
    if (typeof query !== 'string' || !query.trim()) fail('query: what to look for, e.g. "3/8-16 x 1 hex cap screw"');
    const { matches: hits, refused } = searchParts(query, { limit: clampInt(limit, 1, 30, 8) });
    const families = PART_FAMILIES.map((f) => f.label);
    if (refused) return { matches: [], note: `${refused[0].toUpperCase()}${refused.slice(1)}. The library has: ${families.join(', ')}.` };
    if (!hits.length) return { matches: [], note: `Nothing matches "${query}". The library has: ${families.join(', ')}.` };
    return {
      matches: hits.map((h) => {
        const f = partFamily(h.spec.family);
        const facts = Object.fromEntries(partInfo(h.spec).map((x) => [x.k, x.v]));
        return {
          part: h.name, family: f.label, size: h.spec.size,
          ...(h.spec.length !== null && h.spec.length !== undefined ? { length: h.spec.length } : {}),
          material: PART_MATERIALS[h.spec.material]?.label || h.spec.material, ...(h.spec.variant ? { type: h.spec.variant } : {}),
          facts, ...(h.notes?.length ? { notes: h.notes } : {}),
        };
      }),
    };
  }

  /**
   * Physical materials: "list" the shop's materials; "set" (default) what bodies are made of (material by name or id,
   * "none" takes it off) — one undo step, their colour, weight and parts-list MATERIAL follow.
   */
  async physical_material({ action = 'set', bodies, material } = {}) {
    const app = this.app;
    if (action === 'list') return { materials: MATERIALS.map((m) => ({ id: m.id, name: m.name, group: m.group, density_lb_in3: m.density, drawing_text: m.dwg })) };
    if (action !== 'set') fail('action: "set" or "list"');
    await this.prepare({ design: 'model' });
    const all = bodies === 'all' || (Array.isArray(bodies) && bodies.length === 1 && bodies[0] === 'all');
    const ids = all ? [...app.vp.bodies.keys()] : findBodyList(app, bodies);
    if (!ids.length) fail('bodies: the bodies (names, or "all")');
    const t = String(material ?? '').trim();
    if (!t) fail('material: a material name or id (action "list" lists them), or "none"');
    const m = /^none$/i.test(t) ? null : findMaterial(t);
    if (!m && !/^none$/i.test(t)) fail(`material: "${t}" is not one of the materials (action "list" lists them)`);
    app.editState(m ? `Physical Material ${m.name}` : 'Physical Material None', (doc) => {
      for (const id of ids) { const s = doc.bodyState(id); if (m) s.material = m.id; else delete s.material; }
    });
    return { material: m ? m.name : null, bodies: ids.map((id) => bodyName(app, id)) };
  }

  /**
   * Appearances (MODIFY > Appearance): list, get, set, remove, edit, replace, duplicate, delete,
   * unassign_delete, delete_unused, favorite, copy_to_my_appearances. Works with the Appearance dialog open (its
   * changes show there at once); each change is one undo step.
   */
  async appearance(o = {}) {
    const app = this.app;
    const action = o.action ?? 'list';
    const ACTIONS = ['list', 'get', 'set', 'remove', 'edit', 'replace', 'duplicate', 'delete', 'unassign_delete', 'delete_unused', 'favorite', 'copy_to_my_appearances'];
    if (!ACTIONS.includes(action)) fail(`action: one of ${ACTIONS.join(', ')}`);
    // the Appearance dialog may stay open: the tool works beside it, as the dialog does
    if (app.command?.id === 'appearance') await this.settle();
    else await this.prepare({ design: 'model' });
    await app.appearancesSettled();
    const data = app.doc.data;
    const ctx = app.appearanceCtx();
    const u = AL.usage(data, ctx);
    const word = (r) => (r ? { name: r.name, id: r.id } : null);
    if (action === 'list') {
      const my = await app.myAppearances({ fresh: true });
      const out = {
        in_this_design: app.appearancesInDesign().map((e) => ({
          ...word(e.record), bodies: u.get(e.id)?.shown.length || 0, faces: [...(app.faceMaps || new Map()).values()].reduce((n, m) => n + [...m.values()].filter((a) => a === e.id).length, 0),
          ...(e.used ? {} : { used: false }), ...(e.onlyDefault ? { from: 'physical material' } : {}),
        })),
        my_appearances: my.items.map((it) => ({ ...word(it.record), file: it.file })),
        my_appearances_folder: my.folder,
        favorites: app.appearanceFavorites().map(word),
      };
      if (o.search) out.library = AL.searchRecords(APPEARANCES, o.search).map((r) => ({ ...word(r), folder: r.category.join('/') }));
      else out.library = AL.libraryTree(APPEARANCES).flatMap((g) => [...(g.records.length ? [{ folder: g.path, appearances: g.records.map((r) => r.name) }] : []), ...g.subs.map((sb) => ({ folder: sb.path, appearances: sb.records.map((r) => r.name) }))]);
      return out;
    }
    if (action === 'delete_unused') return { deleted: app.deleteUnusedAppearances() };
    if (action === 'get') {
      const ts = await this.appearanceTargets(o);
      return { targets: ts.map((t) => this.appearanceReport(t)) };
    }
    if (action === 'set' || action === 'remove') {
      const ts = await this.appearanceTargets(o);
      if (action === 'remove') return { removed: await app.removeAppearanceOverride(ts), targets: ts.map((t) => this.appearanceReport(t)) };
      const rec = await this.findAppearance(o.appearance);
      if (o.keep !== undefined && typeof o.keep !== 'boolean') fail('keep: true or false');
      await app.applyAppearance(rec, ts, { keep: o.keep !== false });
      return { appearance: rec.name, targets: ts.map((t) => this.appearanceReport(t)) };
    }
    const rec = await this.findAppearance(o.appearance);
    if (action === 'edit') {
      let r = { ...rec };
      if (o.type !== undefined) {
        if (!AL.APPEARANCE_TYPES.some((t) => t.id === o.type)) fail(`type: one of ${AL.APPEARANCE_TYPES.map((t) => t.id).join(', ')}`);
        r = AL.withType(r, o.type);
      }
      if (o.name !== undefined) { if (typeof o.name !== 'string' || !o.name.trim()) fail('name: the appearance\'s new name'); r.name = o.name.trim(); }
      if (o.color !== undefined) { const c = AL.parseRgb(o.color); if (!c) fail('color: "#rrggbb" or "r, g, b" (0 to 255 each)'); r.color = c; if (r.emissive) r.emissive = c; }
      const num = (k, lo, hi, set) => {
        if (o[k] === undefined) return;
        if (typeof o[k] !== 'number' || !(o[k] >= lo && o[k] <= hi)) fail(`${k}: a number from ${lo} to ${hi}`);
        set(o[k]);
      };
      num('roughness', 0, 1, (v) => { r.roughness = v; });
      num('metallic', 0, 1, (v) => { r.metalness = v; });
      num('top_coat', 0, 1, (v) => { if (v > 0) r.clearcoat = v; else { delete r.clearcoat; delete r.clearcoatRoughness; } });
      num('top_coat_roughness', 0, 1, (v) => { r.clearcoatRoughness = v; });
      num('transparency', 0, 1, (v) => { if (v > 0) { r.transmission = v; r.ior ??= 1.5; } else delete r.transmission; });
      num('refraction', 1, 2.5, (v) => { r.ior = v; });
      num('self_illumination', 0, 1, (v) => { if (v > 0) { r.emissive = r.color; r.emissiveIntensity = v; } else { delete r.emissive; delete r.emissiveIntensity; } });
      // the same values again: nothing changes, no undo step
      const kept = app.editAppearance(rec.id, r);
      return { appearance: this.appearanceWords(kept) };
    }
    const inDesign = () => app.appearancesInDesign().some((e) => e.id === rec.id);
    if (action === 'replace') {
      const to = await this.findAppearance(o.with, 'with');
      if (!inDesign()) fail(`appearance: ${rec.name} is not in this design (list: in_this_design)`);
      return { replaced: app.replaceAppearance(rec.id, to), with: to.name };
    }
    if (action === 'duplicate') return { appearance: word(app.duplicateAppearance(rec.id)) };
    if (action === 'delete') {
      if (!inDesign()) fail(`appearance: ${rec.name} is not in this design (list: in_this_design)`);
      try { app.deleteAppearance(rec.id); } catch (e) { fail(`${rec.name}: ${e.message}`); }
      return { deleted: rec.name };
    }
    if (action === 'unassign_delete') {
      if (!inDesign()) fail(`appearance: ${rec.name} is not in this design (list: in_this_design)`);
      if (!AL.canUnassign(data, rec.id)) fail(`${rec.name}: it comes from the physical material of the bodies that show it (nothing to unassign): give them another material, or set another appearance on them`);
      return { deleted: rec.name, still_shown_by_bodies: app.unassignAndDeleteAppearance(rec.id) };
    }
    if (action === 'favorite') { app.setFavoriteAppearance(rec, o.on !== false); return { favorites: app.appearanceFavorites().map(word) }; }
    if (action === 'copy_to_my_appearances') { const r = await app.copyToMyAppearances(rec); return { saved: r.path, appearance: word(r.record) }; }
    return {};
  }

  /** An appearance by its name or id: the design's own first, then the JDcad library, My Appearances, Favorites. */
  async findAppearance(v, what = 'appearance') {
    const app = this.app;
    const t = String(v ?? '').trim();
    if (!t) fail(`${what}: an appearance name or id (action "list" lists them)`);
    const pools = [app.appearancesInDesign().map((e) => e.record), [...APPEARANCES], (await app.myAppearances()).items.map((i) => i.record), app.appearanceFavorites()];
    const lower = t.toLowerCase();
    for (const pool of pools) { const r = pool.find((x) => x.id === t) || pool.find((x) => x.id.toLowerCase() === lower) || pool.find((x) => norm(x.name) === norm(t)); if (r) return r; }
    const hits = [...new Map(pools.flat().map((r) => [r.id, r])).values()].filter((r) => AL.searchRecords([r], t).length);
    if (hits.length === 1) return hits[0];
    fail(hits.length ? `${what}: "${t}" could be ${hits.slice(0, 8).map((r) => r.name).join(', ')}${hits.length > 8 ? ' …' : ''}` : `${what}: no appearance "${t}" (action "list" lists them)`);
    return null;
  }

  /** The tool's targets: bodies (or ["all"]), components, faces [{body, face}], top_level. */
  async appearanceTargets({ bodies, components, faces, top_level } = {}) {
    const app = this.app;
    const out = [];
    if (bodies !== undefined) {
      const all = bodies === 'all' || (Array.isArray(bodies) && bodies.length === 1 && bodies[0] === 'all');
      const ids = all ? [...app.vp.bodies.keys()] : findBodyList(app, bodies);
      for (const id of ids) out.push({ kind: 'body', id });
    }
    if (components !== undefined) {
      for (const c of [].concat(components ?? [])) {
        let id;
        try { id = app.findComp(c); } catch (e) { fail(`components: ${e.message}`); }
        out.push(id ? { kind: 'comp', id } : { kind: 'top' });
      }
    }
    if (faces !== undefined) {
      const items = await resolveItems(app, faces, { accept: new Set(['face']), what: 'faces' });
      for (const it of items) {
        if (it.kind !== 'face') fail('faces: [{"body": "<name>", "face": <index or {"near": [x, y, z]}>}]');
        out.push({ kind: 'face', bodyId: it.bodyId, i: it.i });
      }
    }
    if (top_level === true) out.push({ kind: 'top' });
    if (!out.length) fail('bodies, components, faces or top_level: what the appearance goes on');
    return app.appearanceTargets(out.map((t) => (t.kind === 'body' ? { kind: 'body', bodyId: t.id } : t.kind === 'comp' ? { kind: 'comp', comp: t.id } : t.kind === 'face' ? { kind: 'face', bodyId: t.bodyId, i: t.i } : t)));
  }

  /** What a target shows and where that comes from, in words. */
  appearanceReport(t) {
    const app = this.app;
    const name = (id) => app.appearanceSaved(id)?.name ?? id;   // as the design keeps it (not an edit in progress)
    if (t.kind === 'body') {
      const e = app.appearanceOfBody(t.id);
      const mat = materialById(app.doc.materialOf(t.id));
      const from = e.source === 'body' ? (e.at === t.id ? 'its own' : `its source ${bodyName(app, e.at)} (a copy)`) : e.source === 'component' ? `component ${app.compName(e.at)}` : e.source === 'top' ? 'the top level' : mat ? `its physical material ${mat.name}` : 'its kind';
      const faces = [...(app.faceMaps?.get(t.id) || new Map())].map(([i, a]) => ({ face: i, appearance: name(a) }));
      return { body: bodyName(app, t.id), appearance: name(e.id), from, ...(faces.length ? { faces } : {}) };
    }
    if (t.kind === 'comp') {
      const o = AL.compOverrideIn(app.doc.data, app.appearanceCtx(), t.id);
      return { component: app.compName(t.id), appearance: o ? name(o.id) : null, ...(o ? { from: o.from === t.id ? 'its own' : `its source ${app.compName(o.from)} (a copy)` } : {}) };
    }
    if (t.kind === 'top') { const id = AL.topOverride(app.doc.data); return { top_level: app.doc.name, appearance: id ? name(id) : null }; }
    const own = app.faceMaps?.get(t.bodyId)?.get(t.i);
    return { body: bodyName(app, t.bodyId), face: t.i, appearance: name(own || app.appearanceShown(t.bodyId)), from: own ? 'its own' : 'its body' };
  }

  /** An appearance record in the tool's words. */
  appearanceWords(r) {
    const out = { name: r.name, id: r.id, type: AL.typeOf(r), color: r.color, roughness: r.roughness, metallic: r.metalness };
    if (r.clearcoat !== undefined) { out.top_coat = r.clearcoat; out.top_coat_roughness = r.clearcoatRoughness ?? 0; }
    if (r.transmission !== undefined) { out.transparency = r.transmission; out.refraction = r.ior ?? 1.5; }
    if (r.emissive) out.self_illumination = r.emissiveIntensity ?? 1;
    return out;
  }

  /** A motion study for get_state / motion: its steps (with their seconds) and where the axes stand on it. */
  studyRow(m) {
    const mo = this.app.motion;
    const secs = stepSeconds(m);
    const win = timing(m);
    const t = mo.tNow(m);
    const problems = mo.problems(m).map((p) => p.text);
    return {
      name: m.name, seconds: m.seconds,
      steps: m.steps.map((s, i) => ({
        axis: s.param, from: s.from, to: s.to, time_percent: r6((win[i].end - win[i].start) * 100), seconds: r6(secs[i]),
        ...(s.withPrev ? { with_previous: true } : {}),
      })),
      at_percent: t === null ? null : r6(t * 100),
      ...(problems.length ? { problems } : {}),
    };
  }

  /**
   * Motion studies (MOTION > Motion Study): "list"; "set" one by name (made or replaced: seconds, steps [{axis, from,
   * to, time, with_previous}]), one undo step; "delete"; "move" to a place along it (at: percent), one undo step;
   * "play" it in its seconds (waits until it has played), one undo step.
   */
  async motion({ action = 'list', name, seconds, steps, at } = {}) {
    const app = this.app;
    const mo = app.motion;
    const actions = ['list', 'set', 'delete', 'move', 'play'];
    if (!actions.includes(action)) fail(`action: one of ${actions.join(', ')}`);
    if (action === 'list') { await this.settle(); return { motion_studies: mo.list().map((m) => this.studyRow(m)) }; }
    await this.prepare();
    const nm = String(name ?? '').trim();
    if (!nm) fail('name: the motion study\'s name');
    const old = mo.get(nm);
    if (action === 'set') {
      if (!Array.isArray(steps) || !steps.length) fail('steps: [{axis, from, to, time, with_previous}] — at least one');
      const sec = seconds === undefined ? (old ? old.seconds : undefined) : Number(seconds);
      if (sec !== undefined && !(sec > 0 && sec <= 600)) fail('seconds: more than 0, up to 600');
      const list = steps.map((x, i) => {
        if (!x || typeof x !== 'object') fail(`steps[${i}]: {axis, from, to, time, with_previous}`);
        const ax = String(x.axis ?? x.param ?? '').trim();
        if (!ax) fail(`steps[${i}].axis: the machine axis (its name) or user parameter it moves`);
        // a machine axis by its feature name ("Handle Axis") or letter, else a parameter
        const f = app.doc.features.find((g) => g.type === 'maxis' && (g.letter === ax || g.name === ax || g.posParam === ax));
        const param = f ? f.posParam : ax;
        // (0.86.0) a place that is no parameter of the design moves nothing: refused with the ones that move
        if (!f && !app.doc.param(param)) fail(`steps[${i}].axis: "${ax}" is no machine axis or parameter of this design. The places that move: ${motionParamNames(app.doc).join(', ') || 'none yet (add a joint or a machine axis)'}`);
        const time = x.time === undefined ? 1 : Number(String(x.time).replace(/%\s*$/, ''));
        if (!(time > 0)) fail(`steps[${i}].time: its part of the time, a percent above zero`);
        return { param, from: String(x.from ?? ''), to: String(x.to ?? ''), share: time, withPrev: i > 0 && !!x.with_previous };
      });
      const study = { id: old?.id || '', name: nm, seconds: sec, steps: list };
      const problems = mo.problems(study);
      if (problems.length) fail(problems.map((p) => p.text).join('; '));
      const saved = mo.save(study, old ? `Edit Motion Study ${nm}` : `Motion Study ${nm}`);
      // a new study shows where it lives (as the dialog does)
      if (!old) app.sliders?.setOpen(true);
      return { motion_study: this.studyRow(saved), made: !old };
    }
    if (!old) fail(`name: there is no motion study "${nm}" (${mo.list().map((m) => m.name).join(', ') || 'none yet'})`);
    if (action === 'delete') { mo.remove(old.id); return { deleted: old.name }; }
    const problems = mo.problems(old);
    if (problems.length) fail(`${old.name} cannot run: ${problems.map((p) => p.text).join('; ')}`);
    if (action === 'move') {
      if (typeof at !== 'number' || !Number.isFinite(at) || at < 0 || at > 100) fail('at: the place along the study, percent 0 to 100');
      await mo.goTo(old.id, at / 100);
      await app.live.idle();
      await this.settle();
      return { motion_study: this.studyRow(old), axes: this.axisPositions() };
    }
    // play: waits until it has played (its seconds), then reports where the axes are
    const done = await mo.play(old.id);
    await app.live.idle();
    await this.settle();
    return { played: done, motion_study: this.studyRow(old), axes: this.axisPositions() };
  }

  axisPositions() {
    return machineAxes(this.app.doc).map((a) => ({ axis: a.letter, position: r6(a.pos), unit: a.kind === 'rotary' ? 'deg' : 'in', ...(a.driven ? { follows: a.expr } : {}) }));
  }

  /**
   * Crash Check: run a motion study through its places and report the parts that run into each other while they
   * move (when, how much, where). The design is put back where it was; nothing to undo. Opens the CRASH CHECK window
   * for the user too.
   */
  async crash_check({ name, positions } = {}) {
    const app = this.app;
    const mo = app.motion;
    await this.prepare();
    const study = name ? mo.get(name) : mo.list()[0];
    if (!study) fail(name ? `name: there is no motion study "${name}"` : 'There is no motion study yet: make one with motion (action "set")');
    const problems = mo.problems(study);
    if (problems.length) fail(`${study.name} cannot run: ${problems.map((p) => p.text).join('; ')}`);
    let samples;
    if (positions !== undefined) {
      if (!Number.isInteger(positions) || positions < 3 || positions > 400) fail('positions: how many places to check, 3 to 400');
      samples = positions - 1;
    }
    mo.pause();
    await app.live.idle();
    const r = await runCrashCheck(app, study, samples ? { samples } : {});
    const nameOf = (id) => bodyName(app, id);
    return {
      motion_study: study.name, positions_checked: r.samples, parts: r.parts, moving_parts: r.moving,
      crashes: r.crashes.map((c) => ({
        parts: [nameOf(c.a), nameOf(c.b)], from_percent: r6(c.from * 100), to_percent: r6(c.to * 100),
        worst_at_percent: r6(c.worst.t * 100), overlap_in3: r6(c.worst.volume), where: c.worst.at ? c.worst.at.map(r6) : null,
      })),
      still_overlaps: r.still.map((x) => ({ parts: [nameOf(x.a), nameOf(x.b)], overlap_in3: r6(x.volume), note: 'they never move against each other: FAB CHECK reports these' })),
      ...(r.notWorkedOut?.length ? { not_worked_out: r.notWorkedOut.map((x) => ({ parts: [nameOf(x.a), nameOf(x.b)], note: 'the geometry engine stopped on this pair (out of memory or stack) and was restarted; the check ran on without it' })) } : {}),
    };
  }

  async set_visibility({ bodies = [], sketches = [], construction = [], visible }) {
    const app = this.app;
    await this.settle();
    if (typeof visible !== 'boolean') fail('visible: true or false');
    const all = (v) => v === 'all' || (Array.isArray(v) && v.length === 1 && v[0] === 'all');
    const ids = all(bodies) ? [...app.vp.bodies.keys()] : findBodyList(app, bodies);
    const sks = all(sketches) ? app.doc.features.filter((f) => f.type === 'sketch') : [].concat(sketches ?? []).map((s) => findSketch(app, s));
    // construction planes and axes (Offset Plane, Axis Through Cylinder...): by their timeline names
    const isCon = (f) => f.type === 'cplane' || f.type === 'caxis' || f.type === 'cpoint'; // cpoint: 0.113.0 c113p
    const cons = all(construction) ? app.doc.features.filter(isCon) : [].concat(construction ?? []).map((n) => {
      const f = app.doc.features.find((x) => isCon(x) && (x.name === n || x.id === n));
      if (!f) fail(`construction: no construction plane or axis named "${n}" (${app.doc.features.filter(isCon).map((x) => x.name).join(', ') || 'none'})`);
      return f;
    });
    if (!ids.length && !sks.length && !cons.length) fail('give "bodies", "sketches" and/or "construction" (names, or "all")');
    if (ids.length) app.setBodiesVisible(ids, visible);
    for (const f of sks) app.doc.data.sketchVis[f.id] = visible;
    for (const f of cons) app.doc.data.planeVis[f.id] = visible;
    if (sks.length) app.sketchLayer?.rebuild();
    if (cons.length) app.constructLayer?.rebuild();
    if (sks.length || cons.length) app.browser?.render();
    return { [visible ? 'shown' : 'hidden']: { bodies: ids.map((id) => bodyName(app, id)), sketches: sks.map((f) => f.name), construction: cons.map((f) => f.name) } };
  }

  /**
   * Components (0.9): activate one (new sketches and features go in it; "top level" for none), Ground / Unground,
   * show / hide / isolate, rename, delete (with everything in it), or make components from bodies (one each).
   */
  async component({ action, component, name, bodies, parent, move, ...more } = {}) {
    if (action === 'insert_configured' || action === 'configuration') return configComponent(this, arguments[0]); // 0.113.0 c114c
    const app = this.app;
    // 0.113.0 c114j: linked designs, Derive, Interference and the contact sets (src/automation/asm114.js)
    if (ASM114_ACTIONS.includes(action)) return asm114Action(this, { action, component, name, bodies, move, ...more });
    await this.prepare();
    const actions = ['new', 'activate', 'ground', 'unground', 'show', 'hide', 'isolate', 'unisolate', 'rename', 'delete', 'from_bodies', 'paste', 'paste_new'];
    if (!actions.includes(action)) fail(`action: one of ${[...actions, ...ASM114_ACTIONS].join(', ')}`);
    // (0.118.0 B8x) New Component: ONE component holding the bodies given (From Bodies), or an empty one, as SOLID >
    // ASSEMBLE > New Component makes it (a component.new step); from_bodies makes one for each body
    if (action === 'new') {
      const list = bodies === undefined || bodies === null ? [] : [].concat(bodies);
      const ids = findBodyList(app, list);
      const inputs = { type: ids.length ? 'bodies' : 'empty', ...(ids.length ? { bodies: ids } : {}), ...(name !== undefined ? { name } : {}), ...(parent !== undefined ? { parent } : {}), ...(more.activate !== undefined ? { activate: !!more.activate } : {}) };
      const r = await this.add_feature({ command: 'component.new', inputs });
      const step = app.doc.features.find((x) => x.type === 'component' && x.name === r.feature?.name);
      const cid = step && app.compById(`${step.id}#0`) ? `${step.id}#0` : null;
      return { made: cid ? app.compLabel(cid) : null, bodies: ids.map((b) => bodyName(app, b)), active_component: app.doc.activeComp ? app.compLabel(app.doc.activeComp) : 'top level', feature: r.feature };
    }
    if (action === 'from_bodies') {
      const ids = findBodyList(app, bodies);
      if (!ids.length) fail('bodies: the bodies to make components of (each becomes one; "new" puts several in one component)');
      const made = await app.componentsFromBodies(ids);
      await this.settle();
      const out = { made: made.filter((c) => app.compById(c)).map((c) => app.compLabel(c)) };
      if (ids.length > 1) out.note = 'Each body became a component of its own (Create Components from Bodies). To put several bodies in one component, use action "new" with bodies';
      return out;
    }
    if (action === 'unisolate') {
      if (!app.doc.isolation) fail('nothing is isolated');
      app.unisolate();
      return { unisolated: true };
    }
    const id = app.findComp(component);
    if (action === 'activate') { app.activateComponent(id); return { active_component: id ? app.compLabel(id) : 'top level' }; }
    // Paste (#88): a linked copy of the component (a change to one changes every copy), or Paste New (a separate copy
    // with its own steps); in `parent` (default: the active component), moved by `move` [dx, dy, dz] from where it lands
    if (action === 'paste' || action === 'paste_new') {
      if (!id) fail('component: the component to copy');
      const into = parent === undefined ? undefined : app.findComp(parent);
      const mv = move === undefined || move === null ? null : (Array.isArray(move) && move.length === 3 ? move.map((v, i) => evalLength(app, v, `move[${i}]`)) : fail('move: [dx, dy, dz]'));
      if (!app.copyPicked([{ kind: 'comp', comp: id, key: `comp:${id}` }])) fail(`${app.compLabel(id)} cannot be copied`);
      let made = [];
      if (action === 'paste') {
        const r = await app.pasteLinked({ move: false, parent: into, comps: [id] });
        made = r?.comps || [];
      } else {
        const r = await app.pasteNew({ move: false, parent: into });
        made = (r?.pickComps || []).filter((c) => app.compById(c));
      }
      await this.settle();
      if (!made.length) fail(`${app.compLabel(id)} could not be pasted there (see the timeline)`);
      if (mv && mv.some((v) => Math.abs(v) > 1e-12)) {
        // a Move/Copy step of its own (Translate, Design XYZ), as add_feature makes it
        await this.add_feature({ command: 'move', inputs: { comps: made.map((c) => app.compLabel(c)), type: 'translate', dx: mv[0], dy: mv[1], dz: mv[2] } });
        await this.settle();
      }
      return { [action === 'paste' ? 'linked_copies' : 'pasted']: made.map((c) => app.compLabel(c)), of: app.compLabel(id) };
    }
    if (!id) fail('component: a component name (the top level cannot be grounded, hidden, renamed or deleted here)');
    const label = app.compLabel(id);
    if (action === 'ground' || action === 'unground') { app.setGround(id, action === 'ground'); return { [action === 'ground' ? 'grounded' : 'ungrounded']: label }; }
    if (action === 'show' || action === 'hide') { app.setCompVisible(id, action === 'show'); app.browser?.render(); return { [action === 'show' ? 'shown' : 'hidden']: label }; }
    if (action === 'isolate') { app.isolateComp(id); app.browser?.render(); return { isolated: label }; }
    if (action === 'rename') {
      if (!String(name || '').trim()) fail('name: the new name');
      const refused = app.renameComp(id, name);
      if (refused) fail(refused);
      return { renamed: label, now: app.compLabel(id) };
    }
    // delete: a Remove step for the component and everything in it (no question asked: the caller asked)
    await app.removeComponents([id]);
    await this.settle();
    return { deleted: label };
  }

  async explode({ action = 'auto', bodies, stays_put, spacing, frames, move, amount, trail_lines } = {}) {
    const app = this.app;
    await this.prepare();
    const ex = app.exploder;
    const actions = ['auto', 'move', 'put_back', 'amount'];
    if (!actions.includes(action)) fail(`action: one of ${actions.join(', ')}`);
    if (amount !== undefined && (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > 100)) fail('amount: percent apart, 0 to 100');
    const ids = bodies === undefined || bodies === null ? [] : findBodyList(app, bodies);
    const cur = ex.saved();
    let next = null, label = '';
    if (action === 'auto') {
      let gap = cur.gap;
      if (spacing !== undefined) { gap = evalLength(app, spacing, 'spacing'); if (!(gap > 0)) fail('spacing: more than zero'); }
      if (frames !== undefined && frames !== 'together' && frames !== 'apart') fail('frames: together or apart');
      const fr = frames || cur.frames;
      const keep = stays_put !== undefined && stays_put !== null ? findBody(app, stays_put) : null;
      if (!ex.bodies(ids.length ? ids : null).length) fail('There are no visible bodies to pull apart');
      next = { ...cur, offsets: ex.auto({ ids, gap, keep, frames: fr, from: cur.offsets }), gap, frames: fr };
      label = 'Explode';
    } else if (action === 'move') {
      if (!ids.length) fail('bodies: the bodies to move');
      if (!Array.isArray(move) || move.length !== 3) fail('move: [dx, dy, dz]');
      next = { ...cur, offsets: moveOffsets(cur.offsets, ids, move.map((v, i) => evalLength(app, v, `move[${i}]`))) };
      label = 'Move Exploded Bodies';
    } else if (action === 'put_back') {
      next = { ...cur, offsets: clearOffsets(cur.offsets, ids.length ? ids : null) };
      label = 'Put Back';
    }
    if (trail_lines !== undefined) {
      const t = toBool(trail_lines, 'trail_lines');
      if (next) next.trails = t;
      else if (t !== cur.trails) { next = { ...cur, trails: t }; label = t ? 'Show Trail Lines' : 'Hide Trail Lines'; }
    }
    if (next) {
      const r = ex.commit(label, next, { show: action === 'auto' || action === 'move' });
      if (r.first) app.sliders?.setOpen(true);
    }
    if (amount !== undefined) ex.setAmount(amount / 100);
    const st = ex.saved();
    const out = {
      exploded: ex.has(st),
      amount_percent: Math.round(ex.amount * 100),
      trail_lines: st.trails,
      bodies_moved: Object.entries(st.offsets).map(([id, o]) => ({ body: bodyName(app, id), offset: o.map(r6) })),
    };
    if (action === 'auto') { out.spacing = r6(st.gap ?? autoGapOf(ex)); out.frames = st.frames; }
    return out;
  }

  async set_view({ view, fit = true }) {
    const app = this.app;
    // RENDER's picture is turned there too (an in-canvas render starts over through the new view): it stays in RENDER
    // (0.113.0 c115r) and ANIMATION (Capture View takes the view as it is)
    if (app.workspace !== 'design' && app.workspace !== 'render' && app.workspace !== 'animation') await this.prepare();
    const nav = app.vp.nav;
    if (view === 'home') nav.goHome(() => app.vp.fitAll());
    else {
      const v = Object.hasOwn(VIEWS, view) ? VIEWS[view] : null;
      if (!v) fail(`view: one of ${[...Object.keys(VIEWS), 'home'].join(', ')}`);
      nav.setView(new THREE.Vector3(...v.dir), new THREE.Vector3(...v.up), { face: v.face });
      if (fit) app.vp.fitAll();
    }
    return { view };
  }

  /**
   * Display Settings (the bottom bar's menu): "get" (default) the graphics preset, environment, effects, visual style
   * and camera with the choices; "set" what is given, in that order, saved as the menu's picks are (no undo step).
   */
  async display_settings({ action = 'get', graphics_preset, environment, effects, visual_style, camera } = {}) {
    const app = this.app;
    if (action !== 'get' && action !== 'set') fail('action: "get" or "set"');
    if (action === 'set') {
      // everything is checked first, so a refused call changes nothing
      const preset = graphics_preset === undefined ? null : GRAPHICS_PRESETS.find((g) => wordKey(g.id) === wordKey(graphics_preset));
      if (graphics_preset !== undefined && !preset) fail(`graphics_preset: one of ${GRAPHICS_PRESETS.map((g) => g.id).join(', ')}`);
      const env = environment === undefined ? null : DISPLAY_ENVIRONMENTS.find((e) => wordKey(e.id) === wordKey(environment) || wordKey(e.label) === wordKey(environment));
      if (environment !== undefined && !env) fail(`environment: one of ${DISPLAY_ENVIRONMENTS.map((e) => e.label).join(', ')}`);
      if (effects !== undefined && (!effects || typeof effects !== 'object' || Array.isArray(effects))) fail('effects: {environment_dome, ground_shadow, ambient_occlusion, anti_aliasing: true | false}');
      const fx = [];
      for (const [k, v] of Object.entries(effects || {})) {
        const id = displayWord(EFFECT_WORDS, k, Object.fromEntries(EFFECTS.map((e) => [e.id, e.label])));
        if (!id) fail(`effects: ${k} is not one of ${[...EFFECT_WORDS.keys()].join(', ')}`);
        if (typeof v !== 'boolean') fail(`effects: ${k} takes true or false`);
        fx.push([id, v]);
      }
      if (fx.length && (preset?.id ?? app.lookState().preset) === 'performance') fail('effects: the Performance preset draws no effects; set graphics_preset "quality" or "custom" with them');
      const vs = visual_style === undefined ? null : displayWord(VISUAL_STYLE_WORDS, visual_style);
      if (visual_style !== undefined && !vs) fail(`visual_style: one of ${[...VISUAL_STYLE_WORDS.keys()].join(', ')}`);
      const cam = camera === undefined ? null : displayWord(CAMERA_WORDS, camera);
      if (camera !== undefined && !cam) fail(`camera: one of ${[...CAMERA_WORDS.keys()].join(', ')}`);
      if (preset) app.setGraphicsPreset(preset.id);
      if (env) app.setEnvironment(env.id);
      for (const [id, v] of fx) if (!!app.lookState().effects[id] !== v) app.setEffect(id, v);
      if (vs) app.setVisualStyle(vs);
      if (cam) app.setCamera(cam);
    }
    const look = app.lookState();
    // RENDER draws its scene through its own camera: these are DESIGN's, kept for when the user goes back
    const render = !!app.renderWs?.active;
    const designCamera = render ? (app.prefs.camera || app.renderWs.saved?.camera || 'perspectiveOrtho') : app.vp.nav.prefs.camera;
    return {
      graphics_preset: look.preset,
      environment: DISPLAY_ENVIRONMENTS.find((e) => e.id === look.environment)?.label ?? null,
      // what is drawn: the Performance preset draws none
      effects: Object.fromEntries([...EFFECT_WORDS].map(([w, id]) => [w, look.preset !== 'performance' && !!look.effects[id]])),
      visual_style: toolWord(VISUAL_STYLE_WORDS, app.visualStyle || 'shadedEdges'),
      camera: toolWord(CAMERA_WORDS, designCamera),
      ...(render ? { note: 'AlmostCAD is in RENDER, which draws the scene of scene_settings: these are DESIGN\'s display settings, shown again in DESIGN' } : {}),
      choices: {
        graphics_presets: GRAPHICS_PRESETS.map((g) => ({ id: g.id, name: g.label, what: g.tip })),
        environments: DISPLAY_ENVIRONMENTS.map((e) => e.label),
      },
    };
  }

  // ================================================================== RENDER
  /**
   * RENDER's Scene Settings: "get" (default) the scene with where it comes from and the choices; "set" what is given as
   * one undo step; attach_environment, save_defaults, restore_saved_defaults, restore_defaults; "open" / "close" the
   * workspace. Works with the Scene Settings dialog open (its rows follow the scene).
   */
  async scene_settings(o = {}) {
    const app = this.app;
    const ws = app.renderWs;
    if (!ws) fail('The RENDER workspace is not loaded');
    const action = o.action ?? 'get';
    const ACTIONS = ['get', 'set', 'attach_environment', 'save_defaults', 'restore_saved_defaults', 'restore_defaults', 'open', 'close'];
    if (!ACTIONS.includes(action)) fail(`action: one of ${ACTIONS.join(', ')}`);
    if (action === 'get') {
      // only reads: the user stays where they are
      await this.settle();
      await ws.myEnvironments({ fresh: true });
      return this.sceneReport();
    }
    // everything a call gives is checked before anything changes (a refused call changes nothing)
    const patch = action === 'set' ? await this.scenePatch(o) : null;
    if (action === 'set' && !Object.keys(patch).length) fail('set: give what to change (environment, brightness_lux, rotation_deg, background, color, ground_plane, ground_offset, camera, focal_length_mm, exposure_ev, aspect_ratio, dof, focus_distance or f_stop)');
    if (action === 'attach_environment') {
      if (typeof o.path !== 'string' || !o.path.trim()) fail('path: the absolute path of a .hdr or .exr file on this PC');
      if (!/\.(hdr|exr)$/i.test(o.path.trim())) fail('path: an environment is a .hdr or .exr panorama');
      if (o.use !== undefined && typeof o.use !== 'boolean') fail('use: true or false');
    }
    if (action === 'open' && o.dialog !== undefined && typeof o.dialog !== 'boolean') fail('dialog: true or false');
    if (action === 'restore_saved_defaults' && !ws.hasSavedDefaults()) fail('No scene settings are saved as defaults (save_defaults saves this scene as them)');
    // the Scene Settings dialog may stay open: the tool works beside it, as the dialog does
    if (app.command?.id === 'render.sceneSettings') await this.settle();
    else await this.prepare({ design: false });
    if (action === 'close') { await app.setWorkspace('design'); return { workspace: 'design' }; }
    if (app.workspace !== 'render') await app.setWorkspace('render');
    const out = {};
    if (action === 'open') {
      if (o.dialog === true && app.command?.id !== 'render.sceneSettings') await this.openCommand('render.sceneSettings');
    } else if (action === 'set') {
      out.changed = ws.setScene(patch);
      if (!out.changed) out.note = 'The scene already was so: nothing changed';
    } else if (action === 'attach_environment') {
      const p = o.path.trim();
      let f;
      try { f = await host.readEnvironmentFile(p); } catch (e) { fail(`${basename(p)} could not be read: ${e.message || e}`); }
      let r;
      try { r = await ws.attach({ name: f.name, bytes: f.bytes }); } catch (e) { fail(e.message || String(e)); }
      if (o.use !== false) ws.setScene({ environment: r.id });
      Object.assign(out, { attached: myEnvLabel(r.file), file: r.path || r.file });
    } else if (action === 'save_defaults') {
      ws.saveDefaults();
      out.saved_as_defaults = true;
    } else if (action === 'restore_saved_defaults' || action === 'restore_defaults') {
      out.changed = ws.resetScene(action === 'restore_saved_defaults');
      if (!out.changed) out.note = 'The scene already was so: nothing changed';
    }
    await ws.settled();
    await ws.myEnvironments({ fresh: action === 'open' });
    return { ...out, ...this.sceneReport() };
  }

  /** scene_settings "set": its inputs as a scene patch (the scene's own fields), every one checked. */
  async scenePatch(o) {
    const app = this.app, ws = app.renderWs;
    const p = {};
    const num = (k, [lo, hi]) => {
      const v = o[k];
      if (v === undefined) return undefined;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) fail(`${k}: a number from ${lo} to ${hi}`);
      return v;
    };
    if (o.environment !== undefined) {
      const my = (await ws.myEnvironments({ fresh: true })).items.map((it) => it.file);
      const id = environmentByWords(o.environment, my);
      if (!id) {
        // (0.118.0) a photographed one of the catalogue this copy does not carry: said so, with what there is
        const known = CATALOGUE_ENVS.find((e) => e.file && [e.id, e.label].some((w) => String(w).toLowerCase().replace(/[\s_-]+/g, '') === String(o.environment).toLowerCase().replace(/[\s_-]+/g, '')));
        const have = [...ENVIRONMENTS.map((e) => e.label), ...myEnvLabels(my).values()].join(', ');
        if (known) fail(`environment: ${known.label} is a photographed environment this copy of AlmostCAD does not carry: pick one it has (${have}), or attach a .hdr panorama (attach_environment)`);
        fail(`environment: no environment "${o.environment}" (${have})`);
      }
      p.environment = id;
    }
    const lux = num('brightness_lux', SC.LIMITS.brightness);
    if (lux !== undefined) p.brightness = lux;
    if (o.rotation_deg !== undefined) {
      if (typeof o.rotation_deg !== 'number' || !Number.isFinite(o.rotation_deg)) fail('rotation_deg: degrees, -180 to 180');
      p.rotation = SC.wrapAngle((o.rotation_deg * Math.PI) / 180);
    }
    if (o.background !== undefined) {
      const b = displayWord(BACKGROUND_WORDS, o.background, BACKGROUND_LABELS);
      if (!b) fail('background: "solid_color" or "environment"');
      p.background = b;
    }
    if (o.color !== undefined) {
      const c = AL.parseRgb(o.color);
      if (!c) fail('color: "#rrggbb" or "r, g, b" (0 to 255 each)');
      p.color = c;
    }
    if (o.ground_plane !== undefined) {
      if (typeof o.ground_plane !== 'boolean') fail('ground_plane: true or false');
      p.ground = o.ground_plane;
    }
    if (o.ground_offset !== undefined) {
      const v = evalLength(app, o.ground_offset, 'ground_offset');
      const [lo, hi] = SC.LIMITS.groundOffset;
      if (v < lo || v > hi) fail(`ground_offset: ${lo} to ${hi} in`);
      p.groundOffset = v;
    }
    if (o.camera !== undefined) {
      const c = displayWord(SCENE_CAMERA_WORDS, o.camera, {});
      if (!c) fail('camera: "perspective" or "orthographic"');
      p.camera = c;
    }
    const f = num('focal_length_mm', SC.LIMITS.focalLength);
    if (f !== undefined) p.focalLength = f;
    const ev = num('exposure_ev', SC.LIMITS.exposure);
    if (ev !== undefined) p.exposure = ev;
    if (o.aspect_ratio !== undefined) {
      const a = aspectWords(o.aspect_ratio);
      if (!a) fail(`aspect_ratio: ${ASPECT_CHOICES}`);
      Object.assign(p, a);
    }
    // (0.113.0 c115r) depth of field in the path tracer
    if (o.dof !== undefined) { if (typeof o.dof !== 'boolean') fail('dof: true or false'); p.dof = o.dof; }
    if (o.focus_distance !== undefined) {
      const v = evalLength(app, o.focus_distance, 'focus_distance');
      const [lo, hi] = SC.LIMITS.focusDistance;
      if (v < lo || v > hi) fail(`focus_distance: ${lo} to ${hi} in from the camera`);
      p.focusDistance = v;
    }
    // (0.115.0 fix) "aperture", the word the dialog uses, is f_stop: checked the same way (it was let by unread)
    if (o.aperture !== undefined && o.f_stop === undefined) { o = { ...o, f_stop: o.aperture }; if (typeof o.f_stop !== 'number' || !Number.isFinite(o.f_stop) || o.f_stop < SC.LIMITS.fStop[0] || o.f_stop > SC.LIMITS.fStop[1]) fail(`aperture (f_stop): a number from ${SC.LIMITS.fStop[0]} to ${SC.LIMITS.fStop[1]}`); }
    const fs = o.f_stop === undefined ? undefined : num('f_stop', SC.LIMITS.fStop);
    if (fs !== undefined) p.fStop = fs;
    return p;
  }

  /** The scene in the tool's words, where it comes from, the frame and the choices. */
  sceneReport() {
    const app = this.app, ws = app.renderWs;
    const s = ws.scene();
    const own = ws.hasOwnScene();
    const fr = ws.frame();
    const my = ws.myEnvs?.items || [];
    const file = myEnvFile(s.environment);
    const problem = ws.envProblem?.id === s.environment ? ws.envProblem.message : null;
    return {
      workspace: app.workspace,
      scene: {
        environment: file ? myEnvLabels(my.map((it) => it.file)).get(file) || myEnvLabel(file) : environmentLabel(s.environment),
        ...(file ? { my_environment_file: file } : {}),
        brightness_lux: r3(s.brightness),
        rotation_deg: r3((s.rotation * 180) / Math.PI),
        background: toolWord(BACKGROUND_WORDS, s.background),
        color: s.color,
        ground_plane: s.ground,
        ground_offset: app.fmtLen(s.groundOffset),
        ground_offset_in: r6(s.groundOffset),
        camera: s.camera,
        focal_length_mm: r3(s.focalLength),
        exposure_ev: r3(s.exposure),
        aspect_ratio: aspectText(s),
        dof: s.dof, focus_distance: app.fmtLen(s.focusDistance), f_stop: r3(s.fStop),
      },
      // the design's own scene, else the defaults saved with Save As Defaults, else JDcad's
      from: own ? 'design' : ws.hasSavedDefaults() ? 'saved_defaults' : 'jdcad_defaults',
      ...(problem ? { environment_problem: `${problem}: the picture is lit by ${environmentLabel(ws.shownEnv)} meanwhile` } : {}),
      ...(s.camera === 'orthographic' ? { camera_note: 'Orthographic: the focal length is kept for Perspective' } : {}),
      // the picture's proportions (width / height): capture_image keeps them
      frame: { proportions: r3(fr.w / Math.max(1e-6, fr.h)), ...(s.aspect === 'viewport' ? { follows: 'the 3D view (Current Viewport)' } : {}) },
      choices: {
        environments: ENV_GROUPS.map((g) => ({
          group: g.label,
          names: g.id === 'my' ? [...myEnvLabels(my.map((it) => it.file)).values()] : ENVIRONMENTS.filter((e) => e.group === g.id).map((e) => e.label),
        })).filter((g, i) => g.names.length || ENV_GROUPS[i].id === 'my'),
        my_environments_folder: ws.myEnvs?.folder || null,
        aspect_ratios: ['current_viewport', ...SC.ASPECTS.filter((a) => a.id !== 'viewport' && a.id !== 'custom').map((a) => a.id), 'W:H (custom)'],
      },
    };
  }

  /**
   * RENDER > Capture Image: the picture RENDER shows (the frame of the scene's aspect ratio, in its look) saved as a PNG
   * or JPG at the size asked. Works with Scene Settings or Capture Image open (neither changes).
   */
  /** In-canvas Render (R3): start / stop / pause / resume / status / quality; the status as the bar shows it. */
  // ================================================================== SIMULATION (0.96.0)
  /** The SIMULATION workspace's frame study (see the tool's description in tools.js). */
  async simulation(o = {}) {
    const app = this.app;
    const ws = app.simWs;
    if (!ws) fail('The SIMULATION workspace is not loaded');
    const action = o.action ?? 'state';
    const ACTIONS = ['state', 'open', 'close', 'new_study', 'activate', 'rename', 'delete_study', 'add_support', 'add_force', 'add_spread_load', 'pin_ends', 'set_grade', 'own_weight', 'remove', 'solve', 'show', 'report', ...SIM117_ACTIONS, ...GEN117_ACTIONS];
    if (!ACTIONS.includes(action)) fail(`action: one of ${ACTIONS.join(', ')}`);
    if (GEN117_ACTIONS.includes(action)) return genAction(this, action, o, fail); // --- 0.113.0 c117g ---
    const D = SimDoc, GRADES = SIM_GRADES, gradeByKey = simGradeByKey, defaultGrade = simDefaultGrade;
    if (action === 'state') {
      await this.settle();
      await ws.loadMembers();
      return this.simReport();
    }
    await this.prepare({ design: false });
    if (action === 'close') { await app.setWorkspace('design'); return { workspace: 'design' }; }
    if (app.workspace !== 'simulation') await app.setWorkspace('simulation');
    ws.membersStale = true;
    await ws.loadMembers();
    const data = app.doc.data;
    const studyByName = (ref) => {
      const k = String(ref ?? '').trim().toLowerCase();
      const st = (data.simulation?.studies || []).find((x) => x.name.toLowerCase() === k || x.id === ref);
      if (!st) fail(`study: no study named "${ref}" (state lists them)`);
      return st;
    };
    const member = (ref) => {
      if (typeof ref !== 'string' || !ref.trim()) fail('member: a frame member by its body name (state lists them)');
      let id;
      try { id = findBody(app, ref.trim()); } catch (e) { if (/bodies are named/.test(e.message)) throw e; id = null; }
      if (!id || !ws.isMember(id)) fail(`"${ref}" is not a frame member (state lists the members)`);
      return id;
    };
    const points = (v, what) => {
      const list = Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number') ? [v] : v;
      if (!Array.isArray(list) || !list.length || !list.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) fail(`${what}: a point [x, y, z] in inches, or a list of them`);
      return list.map((p) => {
        const j = ws.joints.find((q) => D.sameSpot(q.at, p));
        if (!j) fail(`${what}: no joint of the frame at [${p.join(', ')}] (state lists the joints)`);
        return [...j.at];
      });
    };
    const DIR = { down: [0, 0, -1], up: [0, 0, 1], '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0] };
    const dirOf = (d) => { const v = DIR[String(d ?? 'down').toLowerCase()]; if (!v) fail('direction: down, up, +x, -x, +y or -y'); return v; };
    const keep = (label, fn) => app.editState(label, (doc) => fn(D.activeStudy(doc.data) || D.newStudy(doc.data), doc.data));
    const out = {};
    // (c117s) a solid study's setup, and the actions of the new studies
    const solidSt = simIsSolid(D.activeStudy(data));
    if (SIM117_ACTIONS.includes(action) || (solidSt && ['add_support', 'add_force', 'set_grade', 'remove'].includes(action))) {
      Object.assign(out, await solidAction(this, action, o, fail));
      await this.settle();
      return { ...out, ...this.simReport() };
    }
    switch (action) {
      case 'open': break;
      case 'new_study': if (o.type !== undefined || o.model !== undefined) newTypedStudy(app, ws, o, fail); else app.editState('New Study', (doc) => D.newStudy(doc.data, o.name ? String(o.name) : null)); break;
      case 'activate': { const st = studyByName(o.study); app.editState('Activate Study', (doc) => D.setActive(doc.data, st.id)); break; }
      case 'rename': { const st = studyByName(o.study); if (!o.name) fail('name: the study\'s new name'); app.editState('Rename Study', (doc) => D.renameStudy(doc.data, st.id, String(o.name))); break; }
      case 'delete_study': { const st = studyByName(o.study); app.editState('Delete Study', (doc) => D.deleteStudy(doc.data, st.id)); break; }
      case 'add_support': {
        const kind = o.kind ?? 'fixed';
        if (!D.STUDY_KINDS[kind]) fail('kind: fixed, pinned or roller');
        const at = points(o.joints, 'joints');
        const dir = { z: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] }[o.rests_on ?? 'z'];
        if (!dir) fail('rests_on: z (a level surface), x or y (a wall facing that way)');
        keep(`Add ${D.STUDY_KINDS[kind]} Support`, (st) => { for (const p of at) out.added = D.addSupport(st, { at: p, kind, dir }).id; });
        break;
      }
      case 'add_force': {
        if (typeof o.force_lb !== 'number' || !(o.force_lb > 0)) fail('force_lb: the force in pounds, more than 0');
        const F = dirOf(o.direction).map((x) => x * o.force_lb);
        if (o.member !== undefined) {
          const id = member(o.member);
          if (typeof o.t !== 'number' || o.t < 0 || o.t > 1) fail('t: where along the member, 0 its start to 1 its end');
          keep('Add Force', (st) => { out.added = D.addLoad(st, { kind: 'point', member: id, t: o.t, F }).id; });
        } else {
          const at = points(o.joints, 'joints');
          keep('Add Force', (st) => { for (const p of at) out.added = D.addLoad(st, { kind: 'force', at: p, F }).id; });
        }
        break;
      }
      case 'add_spread_load': {
        if (typeof o.lb_per_ft !== 'number' || !(o.lb_per_ft > 0)) fail('lb_per_ft: the load in pounds per foot, more than 0');
        if (!Array.isArray(o.members) || !o.members.length) fail('members: the frame members it lies on (body names)');
        const ids = [...new Set(o.members.map(member))];
        const w = dirOf(o.direction).map((x) => (x * o.lb_per_ft) / 12);
        keep('Add Spread Load', (st) => { out.added = D.addLoad(st, { kind: 'line', members: ids, w }).id; });
        break;
      }
      case 'pin_ends': {
        const id = member(o.member);
        const end = { start: 'a', end: 'b', both: 'both' }[o.end ?? 'both'];
        if (!end) fail('end: start, end or both');
        keep('Pinned Ends', (st) => D.setEnd(st, id, end));
        break;
      }
      case 'set_grade': {
        const ids = [...new Set((Array.isArray(o.members) ? o.members : [o.member]).map(member))];
        const t = String(o.grade ?? '').trim().toLowerCase();
        let key = null;
        if (t && t !== 'as modeled' && t !== 'none') {
          const g = GRADES.find((x) => x.key === t) || GRADES.find((x) => x.name.toLowerCase() === t) || GRADES.find((x) => x.name.toLowerCase().includes(t));
          if (!g) fail(`grade: "${o.grade}" is not one of the grades (for example ASTM A36, ASTM A992, ASTM A500 Grade C)`);
          key = g.key;
        }
        keep(key ? `Study Material ${gradeByKey(key).name}` : 'Study Material As Modeled', (st) => { for (const id of ids) D.setGrade(st, id, key); });
        break;
      }
      case 'own_weight': {
        if (typeof o.on !== 'boolean') fail('on: true or false');
        if (D.activeStudy(data) && !['static', 'buckling', 'shape', 'thermalStress'].includes(D.activeStudy(data).type || 'static')) fail('own_weight: the active study takes no loads');
        keep(o.on ? 'Own Weight On' : 'Own Weight Off', (st) => { st.selfWeight = o.on; });
        break;
      }
      case 'remove': {
        if (typeof o.id !== 'string') fail('id: a support\'s or a load\'s id (state lists them)');
        const st = D.activeStudy(data);
        if (!st || !(st.supports || []).concat(st.loads || []).some((x) => x.id === o.id)) fail(`No support or load "${o.id}" in the active study`);
        keep('Delete', (s2) => { out.removed = D.removeItem(s2, o.id); });
        break;
      }
      case 'solve': {
        const run = await ws.solve();
        if (!run) fail(ws.isNew(ws.study()) ? 'Nothing to solve' : 'Nothing to solve: Insert Frame builds the frame members');
        if (!run.ok) fail(run.error);
        break;
      }
      case 'show': {
        const kinds = { safety_factor: 'sf', stress: 'stress', deflection: 'deflection', forces: 'forces' };
        if (!ws.run?.ok) fail('Solve the study first (action "solve")');
        // (c117s) the new studies' results: result, mode (1 = the first), animate, threshold (shape)
        if (ws.isNew(ws.study())) {
          if (o.result !== undefined) { const k = SIM_RESULT_WORDS[o.result]; if (!k || !ws.canShow(k)) fail('result: one this study has (state lists its results)'); ws.view.setResult(k); }
          if (o.mode !== undefined) { if (!ws.run.modes?.length || !Number.isInteger(o.mode) || o.mode < 1 || o.mode > ws.run.modes.length) fail(`mode: 1 to ${ws.run.modes?.length || 0}`); ws.view.mode = o.mode - 1; ws.view.setResult('mode'); }
          if (o.threshold !== undefined) { if (!ws.run.shape || !(o.threshold >= 0.05 && o.threshold <= 0.95)) fail('threshold: a Shape Optimization result, 0.05 to 0.95'); ws.view.threshold = o.threshold; }
          if (o.moved !== undefined) { if (typeof o.moved !== 'boolean') fail('moved: true or false'); ws.moved = o.moved; }
          if (o.animate !== undefined) ws.view.setAnimate(!!o.animate);
          if (app.tab !== 'simResults') app.setTab('simResults'); else ws.refresh();
          app.refreshToolbarState();
          app.browser.render();
          out.showing = ws.view.legendSpec()?.title;
          if (ws.run.shape) out.kept_share = Math.round((ws.view.keptShare() ?? 0) * 1000) / 1000;
          break;
        }
        if (o.result !== undefined) { if (!kinds[o.result]) fail('result: safety_factor, stress, deflection or forces'); ws.setResult(kinds[o.result]); }
        if (o.moved !== undefined) { if (typeof o.moved !== 'boolean') fail('moved: true or false'); ws.setMoved(o.moved); }
        if (app.tab !== 'simResults') app.setTab('simResults');
        break;
      }
      case 'report': {
        if (!ws.run?.ok) fail('Solve the study first (action "solve")');
        if (o.path === undefined) { await ws.report(); out.printed = true; break; }
        if (typeof o.path !== 'string' || !/\.pdf$/i.test(o.path.trim())) fail('path: where to save the report, a .pdf');
        if (o.overwrite !== undefined && typeof o.overwrite !== 'boolean') fail('overwrite: true or false');
        const file = checkPath(o.path, ['.pdf']);
        const st = ws.study();
        const html = ws.isNew(st) ? studyReportHTML(ws.run, { docName: app.doc.name, study: st, stale: ws.stale }) : simReportHTML(ws.run, { docName: app.doc.name, study: st, members: ws.members, stale: ws.stale, gradeOf: (m) => gradeByKey(st?.grades?.[m.bodyId] || defaultGrade(app, m)) });
        try { Object.assign(out, await host.printPdfTo({ html, landscape: false, pageSize: 'Letter', path: file, overwrite: o.overwrite === true })); } catch (e) { fail(fileWords(e, file, { writing: true })); }
        break;
      }
      default: break;
    }
    await this.settle();
    return { ...out, ...this.simReport() };
  }

  /** What SIMULATION shows: the studies, the active one in full, the last results. */
  simReport() {
    const app = this.app, ws = app.simWs;
    const data = app.doc.data;
    const st = ws.study();
    const name = (id) => bodyName(app, id);
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const pt = (p) => p.map(r3);
    const out = {
      workspace: app.workspace,
      studies: (data.simulation?.studies || []).map((x) => ({ name: x.name, active: x === st, type: SIM_TYPE_OUT[x.type] || 'static', model: x.kind === 'solid' ? 'solid' : 'frame' })),
      members: ws.members.map((m) => ({ name: name(m.bodyId), section: m.label || m.name, start: pt(m.a), end: pt(m.b) })),
      joints: ws.joints.map((j) => pt(j.at)),
    };
    // (c117s) a study of the new kinds
    if (st && ws.isNew(st)) {
      out.study = { name: st.name, ...studyState(app, st) };
      if (!simIsSolid(st)) Object.assign(out.study, { supports: (st.supports || []).map((s) => ({ id: s.id, kind: s.kind, at: pt(s.at) })), loads: (st.loads || []).map((l) => ({ id: l.id, text: loadWordsOf(l, ws) })), own_weight: st.selfWeight !== false });
      return out;
    }
    if (st) {
      out.study = {
        name: st.name, own_weight: st.selfWeight !== false,
        supports: (st.supports || []).map((s) => ({ id: s.id, kind: s.kind, at: pt(s.at), ...(s.kind === 'roller' ? { rests_on: Math.abs(s.dir[0]) > 0.5 ? 'x' : Math.abs(s.dir[1]) > 0.5 ? 'y' : 'z' } : {}) })),
        loads: (st.loads || []).map((l) => ({ id: l.id, kind: l.kind === 'line' ? 'spread' : 'force', text: loadWordsOf(l, ws), ...(l.kind === 'force' ? { at: pt(l.at) } : l.kind === 'point' ? { member: name(l.member), t: r3(l.t) } : { members: l.members.map(name) }) })),
        pinned_ends: (st.ends || []).map((e) => ({ member: name(e.member), end: e.end === 'a' ? 'start' : e.end === 'b' ? 'end' : 'both' })),
        grades: Object.fromEntries(Object.entries(st.grades || {}).map(([id, k]) => [name(id), simGradeName(k)])),
      };
    }
    const run = ws.run;
    if (run?.ok) {
      const res = run.results;
      const least = simLeast(res);
      out.results = {
        stale: ws.stale, least_safety_factor: r3(least.sf), says: least.text,
        members: [...res.values()].sort((a, b) => a.sf - b.sf).map((r) => ({
          name: name(r.bodyId), role: r.role, safety_factor: r3(r.sf), set_by: r.why, stress_ksi: r3(r.sigma / 1000), sag: r.role === 'Column' ? null : simSpan(r.span), moves_in: simSig(r.maxMove), sag_in: r.role === 'Column' ? null : simSig(r.sag),
          axial_lb: r.compression > r.tension ? -Math.round(r.compression) : Math.round(r.tension), ...(r.buckle ? { buckling_safety_factor: r3(r.buckle.sf) } : {}),
        })),
        issues: (run.issues || []).map((i) => i.text),
      };
    }
    return out;
  }

  async in_canvas_render({ action, quality, wait_samples: waitSamples } = {}) {
    const app = this.app;
    const ic = app.inCanvas;
    if (!ic) fail('The RENDER workspace is not loaded');
    const actions = ['start', 'stop', 'pause', 'resume', 'status', 'quality'];
    if (!actions.includes(action)) fail(`action: one of ${actions.join(', ')}`);
    if (waitSamples !== undefined && (!Number.isInteger(waitSamples) || waitSamples < 1)) fail('wait_samples: a whole number of samples, 1 or more');
    const out = () => {
      const st = ic.status();
      return {
        state: st.state, samples: Math.min(st.samples, st.max), max: st.max, quality: ic.quality().id, seconds: Math.round(st.seconds * 10) / 10,
        ...(st.size ? { size: `${st.size.width} x ${st.size.height}` } : {}), denoised: st.denoised,
        ...(st.adapter ? { graphics_card: st.adapter.description || st.adapter.vendor || '' } : {}),
        ...(st.problem ? { problem: st.problem } : {}),
      };
    };
    if (action === 'quality') {
      if (!['draft', 'good', 'final'].includes(quality)) fail('quality: draft, good or final');
      ic.setQuality(quality);
      return out();
    }
    if (action === 'stop') { ic.stop(); app.refreshToolbarState(); return out(); }
    if (action === 'pause' || action === 'resume') {
      if (!ic.on) fail('In-canvas Render is not on: start it first');
      ic.setPaused(action === 'pause');
      return out();
    }
    if (action === 'start') {
      await this.prepare({ design: false });
      if (app.workspace !== 'render') await app.setWorkspace('render');
      await app.renderWs.settled();
      const ok = await ic.start();
      app.refreshToolbarState();
      if (!ok) fail(ic.problem || 'In-canvas Render could not start');
    }
    if (waitSamples && ic.on) {
      const t0 = Date.now();
      while (ic.on && Date.now() - t0 < 120000 && !(ic.samples >= Math.min(waitSamples, ic.quality().samples) && ic.state !== 'building')) await new Promise((r) => setTimeout(r, 200));
    }
    return out();
  }

  async capture_image({ path, width, height, transparent = false, overwrite = false, preview = false } = {}) {
    const app = this.app;
    const ws = app.renderWs;
    if (!ws) fail('The RENDER workspace is not loaded');
    const file = checkPath(path, ['.png', '.jpg', '.jpeg']);
    const jpg = /\.jpe?g$/i.test(file);
    for (const [k, v] of [['transparent', transparent], ['overwrite', overwrite], ['preview', preview]]) if (typeof v !== 'boolean') fail(`${k}: true or false`);
    if (transparent && jpg) fail('transparent: a JPG has no see-through background: save a .png');
    const side = (k, v) => {
      if (v === undefined || v === null) return null;
      if (!Number.isInteger(v) || v < 16 || v > SC.MAX_CAPTURE) fail(`${k}: a whole number of pixels, 16 to ${SC.MAX_CAPTURE}`);
      return v;
    };
    const W = side('width', width), H = side('height', height);
    if (['render.sceneSettings', 'render.capture'].includes(app.command?.id)) await this.settle();
    else await this.prepare({ design: false });
    if (app.workspace !== 'render') await app.setWorkspace('render');
    await ws.settled();
    const fr = ws.frame();
    const ratio = fr.w / Math.max(1e-6, fr.h);
    const s = ws.scene();
    let size, note = null;
    if (W && H) {
      if (Math.abs(W / H / ratio - 1) > 0.01) {
        const a = SC.captureFit(ratio, { w: W }), b = SC.captureFit(ratio, { h: H });
        fail(`width and height: ${W} x ${H} does not keep the frame's proportions (aspect ratio ${aspectText(s)}, ${r3(ratio)} wide to 1 high): ${a.w} x ${a.h} or ${b.w} x ${b.h} does, or give only one of them`);
      }
      size = { w: W, h: H };
    } else {
      size = SC.captureFit(ratio, W ? { w: W } : H ? { h: H } : { w: 1920 });
      if ((W && size.w !== W) || (H && size.h !== H)) note = `a picture is at most ${SC.MAX_CAPTURE} pixels on a side: it is ${size.w} x ${size.h}`;
    }
    let bytes;
    try {
      // In-canvas Render on (R3): its picture as it stands, at the render's own size
      if (app.inCanvas?.on && app.inCanvas.session) {
        const p = await app.inCanvas.picture({ format: jpg ? 'jpg' : 'png', transparent });
        bytes = p.bytes;
        if (W || H) note = `In-canvas Render is on: the picture is its render as it stands, at its own size (${p.width} x ${p.height}); stop it to save the view at another size`;
        size = { w: p.width, h: p.height };
      } else bytes = await captureRender(app, { width: size.w, height: size.h, transparent, format: jpg ? 'jpg' : 'png' });
    } catch (e) {
      fail(`The picture could not be made: ${e.message || e}`);
    }
    const w = await host.writeFile({ path: file, data: bytes, overwrite });
    const out = {
      written: w.path, bytes: w.size ?? bytes.length, width: size.w, height: size.h, format: jpg ? 'jpg' : 'png',
      background: transparent ? 'none (transparent)' : s.background === 'color' ? s.color : 'the environment',
      aspect_ratio: aspectText(s), environment: environmentLabel(ws.shownEnv || s.environment),
      ...(note ? { note } : {}),
    };
    if (!preview) return out;
    const pv = await previewOf(bytes, jpg ? 'image/jpeg' : 'image/png');
    return { image: pv.image, mime: pv.mime, ...out, preview: `${pv.width} x ${pv.height}` };
  }

  // --- 0.113.0 c114v --- the document tool's version actions (Version History: app/versions.js)
  async versionAction({ action, path, version, milestone_name, user_confirmed }) {
    const app = this.app;
    const src = path ? checkPath(path, ['.ac3d', '.jdcad']) : sourceOf(app.doc).path;
    if (!src) fail('This design has never been saved, so it has no versions yet: save it first (document action "save" with "path"), or give "path" of a design file');
    const name = designName(src);
    let got;
    try { got = await app.readVersions(src, name); } catch (e) { throw plainFileError(e, src); }
    const { info, index } = got;
    const rows = versionRows(index);
    const vs = app.versionSettings();
    if (action === 'versions') {
      return {
        design: name, file: src, folder: info.dir || null, kept_at_most: vs.keep, ask_description: vs.ask, latest: index.latest?.n ?? null,
        versions: rows.map((r) => ({ version: r.n, latest: r.latest, saved: r.time ? new Date(r.time).toISOString() : null, by: r.user || null, description: r.desc || null, milestone: r.milestone, ...(r.milestone ? { milestone_name: r.mname } : {}) })),
        ...(rows.length ? {} : { note: info.exists ? 'Saved before versions were kept: the next save keeps this one as v1.' : 'The file is not there.' }),
      };
    }
    const m = /^v?\s*(\d+)$/i.exec(String(version ?? '').trim());
    const n = version === undefined || version === null || version === '' ? index.latest?.n : m ? Number(m[1]) : NaN;
    if (!entryOf(index, n)) fail(`${name} has no version ${version ?? '(latest)'}${rows.length ? `: its versions are ${rows.map((r) => `v${r.n}`).join(', ')}` : ''}`);
    if (action === 'open_version') {
      const d = await app.openVersion(src, n, { index });
      await this.settle();
      return { opened: d.name, version: n, read_only: !!d.readOnly, ...(d.readOnly ? { note: 'Open read-only: tools that change a design refuse it. Close it with document close when done.' } : {}), documents: docRows(app) };
    }
    if (action === 'milestone') {
      const e = await app.markMilestone(src, n, true, typeof milestone_name === 'string' ? milestone_name : '');
      return { design: name, version: n, milestone: true, milestone_name: e.mname };
    }
    if (user_confirmed !== true) fail(`${action === 'promote_version' ? 'Promoting a version saves the design file over' : 'Deleting a version cannot be undone'}: ask the user first, and pass user_confirmed: true only when the user said yes`);
    if (action === 'promote_version') {
      const latest = await app.promoteVersion(src, n);
      await this.settle();
      return { design: name, promoted: n, latest, note: `v${n} is the latest version now (v${latest}); the design as it was is kept as v${latest - 1}.` };
    }
    await app.deleteVersion(src, n);
    return { design: name, deleted: n };
  }

  // ================================================================== files
  async document({ action, path, discard_unsaved = false, name, overwrite = false, id, save = false, description, version, milestone_name, user_confirmed = false }) {
    if (String(action).startsWith('config_')) return configDocument(this, arguments[0]); // 0.113.0 c114c
    const app = this.app;
    await this.prepare({ design: false });
    // --- 0.113.0 c114v --- version history: list, open one read-only, make a milestone; promote / delete with the user's word
    if (['versions', 'open_version', 'milestone', 'promote_version', 'delete_version'].includes(action)) return this.versionAction({ action, path, version, milestone_name, user_confirmed });
    if (action === 'save') {
      const was = app.doc.name;
      // (0.113.0 c114v) every Save keeps the version it replaces, with its description
      if (app.doc.readOnly) fail(`"${app.doc.name}" is an older version opened read-only: it is not saved. Close it, or promote it (document action "promote_version", only when the user says so).`);
      const desc = typeof description === 'string' ? description.trim() : app.doc._versionNote || '';
      const text = app.doc.serialize();
      if (path) {
        const file = checkPath(path, ['.ac3d', '.jdcad']);
        const over = !!overwrite || sameFile(file, app.doc.path);
        if (!over && await host.fileExists(file)) fail(`${file} exists: pass overwrite: true to save over it`);
        await app.saveVersioned(app.doc, file, text, { desc, write: () => host.writeFile({ path: file, data: text, overwrite: over }) });
        app.doc.path = file;
        app.doc.data.name = designName(file);
        host.addRecent(file).catch?.(() => {});
      } else if (app.doc.path) {
        await app.saveVersioned(app.doc, app.doc.path, text, { desc, write: () => host.saveFile({ path: app.doc.path, text }) });
      } else fail('This design has never been saved: give "path" (an absolute path ending in .ac3d)');
      app.doc.dirty = false;
      // saved: its recovery copy goes, as with Ctrl+S (src/app/recovery.js)
      await app.clearRecovery?.();
      app.setTitle();
      // (0.86.0) a design saved to a file takes the file's name: said, so the AI looks for it by the new one
      return { saved: app.doc.path, name: app.doc.name, ...(was && was !== app.doc.name ? { renamed: { from: was, to: app.doc.name }, note: `The design takes its file's name: it is "${app.doc.name}" now.` } : {}) };
    }
    // (0.103.0) Compute All: the whole timeline again; the steps marked yellow or red, with their words
    if (action === 'compute_all') {
      await this.prepare();
      const r = await app.computeAll();
      await this.settle();
      const marked = app.doc.activeFeatures().map((f, i) => ({ f, i })).filter(({ f }) => ['warn', 'error'].includes(app.regen.status.get(f.id)?.status))
        .map(({ f, i }) => ({ feature: f.name, ...statusOf(app, f, i) }));
      return { warnings: r.warnings, errors: r.errors, ...(marked.length ? { steps: marked } : {}) };
    }
    // (0.112.0) several designs open, a tab each: list them, show one, close one
    if (action === 'list') return { documents: docRows(app), active: docRows(app).find((d) => d.active)?.id || null };
    if (action === 'switch') {
      const d = findDoc(app, { id, name, path });
      if (d !== app.doc) await app.activateDoc(d);
      await this.settle();
      return { active: app.doc.name, file: app.doc.path || null, workspace: app.workspace, documents: docRows(app) };
    }
    if (action === 'close') {
      const d = id || name ? findDoc(app, { id, name }) : (path && findOpen(app.docs, path)) || app.doc; // (a path no design has: where to save a never-saved one)
      if (d.dirty && !save && !discard_unsaved) fail(`"${d.name}" has unsaved changes. Pass save: true to save it first (it must have a file, or give "path"), or discard_unsaved: true only if the user said to throw the changes away.`);
      if (d.dirty && save) {
        if (path && !d.path) {
          const file = checkPath(path, ['.ac3d', '.jdcad']);
          const r = await host.writeFile({ path: file, data: d.serialize(), overwrite: !!overwrite });
          d.path = r.path;
          d.data.name = designName(r.path);
          host.addRecent(r.path).catch?.(() => {});
        } else if (d.path) { const text = d.serialize(); await app.saveVersioned(d, d.path, text, { desc: typeof description === 'string' ? description.trim() : d._versionNote || '', write: () => host.saveFile({ path: d.path, text }) }); } // (0.113.0 c114v: a version kept)
        else fail(`"${d.name}" has never been saved: give "path" (an absolute path ending in .ac3d) with save: true`);
        d.dirty = false;
        await app.clearRecovery?.(d.data.id);
      } else if (d.dirty) {
        d.dirty = false; // thrown away as the user said: no question
        await app.clearRecovery?.(d.data.id);
      }
      const was = d.name;
      await app.closeDocument(d);
      await this.settle();
      return { closed: was, active: app.doc.name, documents: docRows(app) };
    }
    if (action !== 'new' && action !== 'open') fail('action: new, open, save, compute_all, list, switch, close, versions, open_version, milestone, promote_version or delete_version');
    // (0.112.0) new and open add a tab: the design open now stays open as it is (discard_unsaved is no longer needed)
    if (action === 'new') {
      await app.newDocument(name ? String(name).trim() : undefined);
      await this.settle();
      return { opened: 'new design', name: app.doc.name, documents: docRows(app) };
    }
    // --- 0.113.0 c114i --- a STEP, IGES, BREP, STL, OBJ or 3MF file opens as a new design holding it
    if (FOREIGN_EXTS.some((x) => String(path ?? '').trim().toLowerCase().endsWith(x))) {
      const file = checkPath(path, FOREIGN_EXTS);
      const r = await openForeignPath(app, file);
      await this.settle();
      const st = [...(app.regen?.status?.values() || [])].find((x) => x.status === 'error');
      if (st) fail(`${file}: ${st.message}`);
      return { opened: file, name: app.doc.name, format: r.format, unsaved_changes: true, note: 'A new design holding the file (not saved yet: save gives it an .ac3d name).', bodies: app.vp.bodies.size, components: (app.compList || []).length, documents: docRows(app) };
    }
    // (0.118.0) another kind of file: say every kind that opens (it named only .ac3d and .jdcad)
    { const ext = /\.([a-z0-9_]{1,5})$/i.exec(String(path ?? '').trim())?.[1]?.toLowerCase();
      if (ext && ext !== 'ac3d' && ext !== 'jdcad' && OTHER_FILE_KINDS.has(ext)) fail(`path: a .${ext} file does not open as a design. Open a design (.ac3d, .jdcad) or a STEP, IGES, BREP, STL, OBJ or 3MF file${ext === 'pdf' ? '; a PDF drawing set opens in AlmostPDF (the almostpdf tool)' : ext === 'dxf' ? '; a DXF goes into a sketch (Insert DXF…)' : ''}`); }
    const file = checkPath(path, ['.ac3d', '.jdcad']);
    const already = findOpen(app.docs, file);
    if (already) {
      if (already !== app.doc) await app.activateDoc(already);
      await this.settle();
      return { opened: already.path, name: app.doc.name, already_open: true, unsaved_changes: !!app.doc.dirty, note: 'It was open already: its tab was brought up (with any unsaved changes it has).', documents: docRows(app) };
    }
    let f;
    try { f = await host.openPath(file); } catch (e) { throw plainFileError(e, file); }
    let d;
    try { d = Doc.parse(f.text); } catch (e) { fail(`${file}: ${e.message}`); }
    d.path = f.path || file;
    d.data.name = designName(f.name || file);
    await app.addDoc(d);
    host.addRecent(d.path).catch?.(() => {});
    await this.settle();
    return { opened: d.path, name: app.doc.name, features: app.doc.features.length, bodies: app.vp.bodies.size, documents: docRows(app) };
  }

  async export({ format, path, bodies, body, sketch, overwrite = false, units, bend_lines, bend_notes, part_mark, bend_marks, align = true, view = 'current', refinement, deviation, normal_deviation, stl_format, structure }) {
    if (format === 'configurations') return configExport(this, arguments[0]); // 0.113.0 c114c
    const app = this.app;
    if (format === 'build_pdf' || format === 'build_html') return this.exportBuild({ format, path, overwrite, view });
    await this.settle();
    const index = stateIndex(app);
    let data, exts, extra = {};
    // --- 0.113.0 c114i --- iges, brep, stl (its refinement), 3mf, obj (automation/fileformat-tools.js); STEP as before
    if (NEW_EXPORT_FORMATS.includes(format)) {
      const ids = Array.isArray(bodies) && bodies.length ? findBodyList(app, bodies) : [...app.vp.bodies.values()].filter((b) => b.visible).map((b) => b.id);
      if (!ids.length) fail('There are no visible bodies to export');
      ({ data, exts, extra } = await exportData(app, { format, ids, units, refinement, deviation, normal_deviation, stl_format, structure }, { bodyName }));
    } else if (format === 'step' || format === 'stl') {
      let ids = Array.isArray(bodies) && bodies.length ? findBodyList(app, bodies) : [...app.vp.bodies.values()].filter((b) => b.visible).map((b) => b.id);
      if (!ids.length) fail('There are no visible bodies to export');
      // (0.114.0) STEP holds solids: mesh bodies are left out and said so (Convert Mesh makes a solid of one)
      const meshes = format === 'step' ? ids.filter((id) => app.vp.bodies.get(id)?.kind === 'mesh') : [];
      if (meshes.length) {
        ids = ids.filter((id) => !meshes.includes(id));
        if (!ids.length) fail(`Mesh bodies are not written to STEP (${meshes.map((id) => bodyName(app, id)).join(', ')}): Convert Mesh (mesh.convert) makes a solid of one first, or export them as stl, obj or 3mf`);
        extra.left_out = { bodies: meshes.map((id) => bodyName(app, id)), why: 'mesh bodies are not written to STEP: Convert Mesh (mesh.convert) makes a solid of one first, or export them as stl, obj or 3mf' };
      }
      if (format === 'step') { data = (await app.kernel.call('exportSTEP', { index, ids, names: stepNames(app, ids) })).text; exts = ['.step', '.stp']; }
      else { data = (await app.kernel.call('exportSTL', { index, ids })).bytes; exts = ['.stl']; }
      extra.bodies = ids.map((id) => bodyName(app, id));
    } else if (format === 'flat_dxf' && flatSurfaceOf(app, body)) {
      // 0.116.0 m116: a Flat Development (a flat surface) writes its own DXF: CUT outline and BEND lines, true arcs
      const id = flatSurfaceOf(app, body);
      const r = await app.flatSurfaceDXF(id);
      data = r.text;
      exts = ['.dxf'];
      extra = { body: bodyName(app, id), flat_development: true, entities: r.counts, cut: r.cut, bend_lines: r.bend };
    } else if (format === 'flat_dxf') {
      const id = sheetBodyId(app, body);
      const d = await this.flatData(id);
      // (0.86.0) an outline that does not close would cut wrong on the table
      const open = (d.warnings || []).find((x) => /did not close/i.test(x));
      if (open) fail(`${bodyName(app, id)}'s flat pattern outline did not close (${open}): the DXF would not cut a whole blank. flat_pattern says what is wrong; fix the part first.`);
      const std = SHEET_STANDARDS.dxf;
      const out = flatToDXFReport(d, { align: align !== false, origin: 'min', units: units === 'mm' ? 'mm' : 'in', bends: bend_lines ?? std.includeBends, extents: false, notes: bend_notes ?? std.includeNotes,
        mark: (part_mark ?? !!std.etch?.partMark) ? bodyName(app, id) : '', bendMarks: bend_marks ?? !!std.etch?.bendMarks });
      data = out.text;
      exts = ['.dxf'];
      const r = out.report;
      extra = { body: bodyName(app, id), blank: `${app.fmtDec(d.size.w)} x ${app.fmtDec(d.size.h)}`, bends: (d.bends || []).length, warnings: d.warnings || [],
        cleanup: { duplicates_removed: r.duplicate, overlaps_trimmed: r.overlap, zero_length_removed: r.zero, shared_edges: r.shared.map((x) => ({ layers: x.layers, length: app.fmtLen(x.length) })), words: overkillWords(r, (v) => app.fmtLen(v)) } };
    } else if (format === 'sketch_dxf') {
      const f = findSketch(app, sketch);
      data = sketchToDXF(f.sk);
      exts = ['.dxf'];
      extra.sketch = f.name;
    } else if (format === 'cut_list_csv') {
      if (typeof app.refreshCutList !== 'function') fail('The steel toolset is not loaded');
      const rows = await app.refreshCutList();
      const denom = FRAME_STANDARDS.lengthDenom || 16;
      const grouped = groupCutList(rows, { denom });
      if (!grouped.items.length) fail('The design has no steel frame members or plates');
      const std = FRAME_STANDARDS.stock;
      data = `\uFEFF${cutListCSV(grouped, { docName: app.doc.name, stick: app.prefs.frameStick ?? std.stickLength, kerf: app.prefs.frameKerf ?? std.kerf, denom })}`;
      exts = ['.csv'];
      extra.items = grouped.items.length;
    } else if (format === 'bom_csv') {
      await this.settle();
      const bom = await billOfMaterials(app);
      if (!bom.totals.items) fail('The design has nothing to list yet');
      data = `\uFEFF${bomCSV(bom, { docName: app.doc.name })}`;
      exts = ['.csv'];
      extra.items = bom.totals.items;
    } else if (format === 'fab_package') {
      const folder = String(path ?? '').trim().replace(/[\\/]+$/, '');
      if (!/^([a-zA-Z]:[\\/]|\\\\[^\\]|\/)/.test(folder)) fail(`path: the folder for the package, an absolute path (for example C:\\Users\\<you>\\Desktop\\${app.doc.name || 'Job'} - Fab Package)`);
      const pkg = await buildPackage(app);
      let out;
      try { out = await writePackage(app, pkg.files, { folder, overwrite: !!overwrite }); } catch (e) {
        if (/already exists/.test(e.message || '')) fail(`${e.message}. That folder already holds a package: pick a new folder or pass overwrite: true`);
        throw e;
      }
      return {
        written: out.folder || out.zip, format, files: out.written.map((f) => basename(f)), bytes: out.bytes,
        fab_check: { errors: pkg.result.summary.errors, warnings: pkg.result.summary.warnings }, ...(pkg.notes.length ? { left_out: pkg.notes } : {}),
      };
    } else fail('format: step, iges, brep, stl, 3mf, obj, flat_dxf, sketch_dxf, cut_list_csv, bom_csv, fab_package, build_pdf or build_html');
    const file = checkPath(path, exts);
    const r = await host.writeFile({ path: file, data, overwrite: !!overwrite });
    return { written: r.path, bytes: r.size, format, ...extra };
  }

  /** export build_pdf / build_html: the build steps as 11 x 17 build sheets or as one web page with the 3D model. */
  async exportBuild({ format, path, overwrite, view }) {
    const app = this.app;
    if (view !== 'current' && !Object.hasOwn(VIEWS, view)) fail(`view: current or one of ${Object.keys(VIEWS).join(', ')}`);
    const file = checkPath(path, format === 'build_pdf' ? ['.pdf'] : ['.html', '.htm']);
    await this.prepare();
    if (!app.build) fail('The build steps are not loaded');
    let r;
    try { r = format === 'build_pdf' ? await buildSheetsJobFor(app, { view }) : await buildPageFor(app, { view }); } catch (e) {
      if (e instanceof BuildNote) fail(e.message);
      throw e;
    }
    const made = r.made ? { steps_made: 'The design had no build steps: they were made from the exploded view (build_steps shows them; undo takes them out).' } : {};
    const w = format === 'build_pdf'
      ? await host.printPdfTo({ ...r.job, path: file, overwrite: !!overwrite })
      : await host.writeFile({ path: file, data: r.html, overwrite: !!overwrite });
    return { written: w.path, bytes: w.size, format, steps: r.steps, ...(format === 'build_pdf' ? { pages: r.job.pages } : {}), view, ...made };
  }

  // ================================================================== the shop floor
  async shop({ action = 'state', machine, piece, program, path, time, step, type, x, y, rot, sample = false, id } = {}) {
    const app = this.app;
    const w = app.shopWs;
    if (!w) fail('The SHOP workspace is not loaded');
    const actions = ['state', 'open', 'close', 'simulate', 'toolpath', 'seek', 'flow', 'stop', 'add_machine', 'move_machine', 'remove_machine'];
    if (!actions.includes(action)) fail(`action: one of ${actions.join(', ')}`);
    await this.prepare({ design: false });
    if (action === 'close') { await app.setWorkspace('design'); return { workspace: 'design' }; }
    if (app.workspace !== 'shop') await app.setWorkspace('shop');
    // (0.86.0) the words an AI uses for the others' keys: a machine by "id", add_machine's type as "machine"
    if ((machine === undefined || machine === null || machine === '') && id !== undefined && action !== 'add_machine') machine = id;
    if (action === 'add_machine' && (type === undefined || type === null || type === '') && MACHINE_TYPE_SET.has(machine)) type = machine;
    const findMachine = (m, { required = true } = {}) => {
      if (m === undefined || m === null || m === '') { if (required) fail(`machine: one of ${w.layout.machines.map((q) => q.id).join(', ')}`); return null; }
      // its id, its type, the shop's name for it, or the machine's name in shop words ("Press brake", "TDC machine")
      const hit = w.layout.machines.find((q) => lc(q.id) === lc(m)) || w.layout.machines.find((q) => lc(q.type) === lc(m))
        || w.layout.machines.find((q) => lc(q.name) === lc(m)) || w.layout.machines.find((q) => lc(machineLabel(q.type)) === lc(m));
      if (!hit) fail(`No machine "${m}" on the floor (${w.layout.machines.map((q) => q.id).join(', ')})`);
      return hit;
    };
    const pickPiece = () => {
      if (piece === undefined || piece === null || piece === '') return;
      const i = w.pieces.findIndex((p) => lc(p.id) === lc(piece) || lc(p.name) === lc(piece));
      if (i < 0) fail(w.pieces.length ? `No piece "${piece}" (${w.pieces.map((p) => p.name).join(', ')})` : 'The design has no pieces (sheet metal, duct fittings or frame members)');
      w.setPiece(i);
    };
    if (action === 'simulate') {
      const m = findMachine(machine);
      pickPiece();
      if (!(await w.simulate(m.id))) fail(`${m.name || m.type} could not start${w.sim ? '' : ' (see the message in AlmostCAD)'}`);
      // (0.86.0) a machine that cannot work the piece plays a sample: every check passes, for a part it never touched.
      // Refused unless a sample was asked for, so a sample's "ok" is never read as the piece's
      const said = w.report().simulation?.notes?.find((n) => /Showing a sample/i.test(n));
      if (said && piece !== undefined && piece !== null && piece !== '' && !sample) {
        await w.closeSim();
        fail(`${said} That is not ${w.piece?.name || piece}: the ${m.name || machineLabel(m.type)} does not work this piece (state lists each piece's route through the shop). Pass sample: true to play the sample anyway.`);
      }
    } else if (action === 'toolpath') {
      let text = program, name = 'Program from Claude';
      if (!text && path) { let f; try { f = await host.openPath(path); } catch (e) { throw plainFileError(e, path); } text = f.text; name = f.name; }
      if (!String(text || '').trim()) fail('program: the G-code text (or path: a program file)');
      const m = machine ? findMachine(machine) : (w.layout.machines.find((q) => q.type === 'plasma') || w.layout.machines.find((q) => q.type === 'laser'));
      if (!m || !['plasma', 'laser'].includes(m.type)) fail('machine: a plasma or laser table on the floor');
      if (!(await w.openSim('toolpath', m.id, { file: { name, text } }))) fail('The program could not be loaded');
      // a file with no move in it is not a cutting program: say what the reader found, and put the check away
      const read = w.sim?.an?.checks?.find((c) => c.id === 'reading');
      if (read?.sev === 'error') { await w.closeSim(); fail(`${read.title}. ${read.text}`); }
      // (0.86.0) the lines the reader skipped or read its own way, by number: the check's title only counted them
      if (read && read.sev !== 'ok') {
        const ans = w.report();
        return { ...ans, reading: { lines: read.lines || [], notes: read.text } };
      }
    } else if (action === 'seek') {
      const pl = w.player;
      if (!w.sim || !pl.loaded) fail('No simulation is open (action "simulate" opens one)');
      if (step !== undefined) {
        const k = Math.round(Number(step));
        if (!(k >= 1 && k <= pl.marks.length)) fail(`step: 1 to ${pl.marks.length}`);
        pl.goMark(k - 1);
      } else if (Number.isFinite(time)) { pl.pause(); pl.seek(time); } else fail('time (seconds) or step');
    } else if (action === 'flow') {
      pickPiece();
      if (!w.piece) fail('The design has no pieces to play through the shop');
      w.playFlow();
      await new Promise((r) => setTimeout(r, 300));
    } else if (action === 'stop') {
      w.stopFlow();
      await w.closeSim();
    } else if (action === 'add_machine') {
      if (!MACHINE_TYPE_SET.has(type)) fail(`type: one of ${[...MACHINE_TYPE_SET].join(', ')}`);
      if ((x !== undefined || y !== undefined) && !(Number.isFinite(x) && Number.isFinite(y))) fail('x and y together (inches from the floor\'s front-left corner), or neither (a free spot)');
      const at = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
      if (at) { const why = w.placeWords({ id: '(new)', type, x, y, rot: 0 }); if (why) fail(`${why} at x ${x}, y ${y}: pick another spot, or leave x and y out for a free one`); }
      w.addMachine(type, { at });
    } else if (action === 'move_machine') {
      const m = findMachine(machine);
      if ((x !== undefined || y !== undefined) && !(Number.isFinite(x) && Number.isFinite(y))) fail('x and y together (inches from the floor\'s front-left corner)');
      if (x === undefined && rot === undefined) fail('x and y (inches from the floor\'s front-left corner), and / or rot');
      // (0.86.0) machines stand square to the walls: 45 was rounded to 90 (or 0) without a word
      if (rot !== undefined && (!Number.isFinite(Number(rot)) || Math.abs(Number(rot) / 90 - Math.round(Number(rot) / 90)) > 1e-9)) fail('rot: 0, 90, 180 or 270 (a machine stands square to the walls)');
      const to = { ...m, ...(Number.isFinite(x) && Number.isFinite(y) ? { x, y } : {}), ...(rot !== undefined ? { rot: ((Math.round(Number(rot) / 90) * 90) % 360 + 360) % 360 } : {}) };
      const why = w.placeWords(to);
      if (why) fail(`${why}: it stays where it is`);
      w.change(`Move ${m.name || m.type}`, () => { m.x = to.x; m.y = to.y; m.rot = to.rot; });
    } else if (action === 'remove_machine') {
      const m = findMachine(machine);
      await w.removeMachine(m.id);
    }
    return w.report();
  }

  // ================================================================== the building
  async building(o = {}) { return buildingTool(this, o); }
  // --- 0.116.0 c116n --- the CUT workspace (src/cut/ai.js)
  async cut(o = {}) { return cutTool(this, o); }
  // --- end 0.116.0 c116n ---
  // --- c120m --- the PRINT workspace (src/print/ai.js)
  async print(o = {}) { return printTool(this, o); }
  // --- c121c --- the MANUFACTURE workspace (src/cam/ai.js)
  async cam(o = {}) { return camTool(this, o); }
  // --- end c121c ---

  // ================================================================== the takeoff
  async takeoff({ action = 'state', path, takeoff, part, play, page, scale, pt_per_ft, origin_pt, rotation_deg, count, speed, kinds, overwrite, item, choices, op, pieces, size, distance, value, at, point, points, which, system, ceiling, structure, keep, type, key, params, length, to, from, side, angle, pivot, direction, index, units, include, quantities, schema, ports, offset, level, level_elevation, model, shown, trades, clearance, accepted, altitude_ft, temp_f, fittings, winter_outdoor_f, indoor_f, zones, walls } = {}) {
    const app = this.app;
    const w = app.takeoffWs;
    if (!w) fail('The TAKEOFF workspace is not loaded');
    // (the takeoff itself, never a placing tool's preview of it)
    w.endPreview?.();
    const actions = ['state', 'problems', 'open', 'close', 'load', 'add', 'sheet', 'play', 'pause', 'step', 'all', 'restart', 'seek', 'csv', 'ifc', 'remove', 'pieces', 'edit', 'heights', 'save',
      'hangers', 'layout_hangers', 'add_hanger', 'move_hanger', 'delete_hanger', 'load_model', 'models', 'show_model', 'remove_model', 'clash_check', 'accept_clash', 'pressure', 'air', 'zones', 'makeup', 'rated_walls', 'fix_rated'];
    if (!actions.includes(action)) fail(`action: one of ${actions.join(', ')}`);
    await this.prepare({ design: false });
    if (action === 'close') { await app.setWorkspace('design'); return { workspace: 'design' }; }
    // what only reads (state, problems, the list) leaves the user where they are
    if (!['state', 'problems', 'csv', 'ifc', 'hangers', 'models', 'pressure', 'makeup', 'rated_walls'].includes(action) && app.workspace !== 'takeoff') await app.setWorkspace('takeoff');
    if (play !== undefined && typeof play !== 'boolean') fail('play: true or false');
    if (kinds !== undefined) {
      const all = ['connection', 'ceiling', 'clash', 'trades', 'airflow', 'count', 'hangers', 'makeup', 'rated'];
      if (!Array.isArray(kinds) || kinds.some((k) => !all.includes(k))) fail(`kinds: a list of ${all.join(', ')}`);
    }
    if (speed !== undefined) {
      if (!SPEEDS.includes(Number(speed))) fail(`speed: ${SPEEDS.join(', ')} (items a second)`);
      w.setSpeed(Number(speed));
    }
    const needJob = () => { if (!w.job) fail('No takeoff is open (action "load" opens one)'); };
    const parse = (v, what) => {
      if (v && typeof v === 'object') return v;
      if (typeof v === 'string' && v.trim()) { try { return JSON.parse(v); } catch (e) { fail(`${what}: not JSON (${e.message})`); } }
      return fail(`${what}: the JSON (an object or its text)`);
    };
    const view = problemView;
    const commit = () => w.commitCount();
    let extra = {};
    if (action === 'load') {
      let obj, name = 'Takeoff from Claude', from = '';
      if (path) {
        fullPath(path, 'a takeoff .json', 'C:\\...\\job.json');
        let f;
        try { f = await host.openPath(path); } catch (e) { fail(fileWords(e, path)); }
        // (0.115.0 fix) a file that is not JSON is said by its name only: the error never echoes what the file holds
        try { obj = JSON.parse(f.text); } catch { fail(`path: ${f.name} is not JSON (a takeoff .json file)`); }
        if (!obj || typeof obj !== 'object') fail(`path: ${f.name} is not a takeoff (a JSON object)`);
        name = f.name;
        from = f.path || path;
      } else obj = parse(takeoff, 'takeoff');
      try { await w.openTakeoff(obj, { name, path: from, play: play !== false, freshSheet: true }); } catch (e) { fail(e.message); }
      if (w.sheetNote) extra = { sheet_note: SHEET_NOTES[w.sheetNote] };
    } else if (action === 'add') {
      const raw = parse(part, 'part');
      const why = addProblems(w, raw);
      const had = new Set(w.order);
      const r = (() => { try { return w.addPart(raw); } catch (e) { return fail(e.message); } })();
      if (!r.added.length) fail(`add: nothing was added. ${why.length ? why.join('; ') : 'part has no runs, vavs, terminals or equipment (a run needs "pts": [[x, y], [x, y]] in plan feet)'}`);
      const replaced = r.added.filter((k) => had.has(k));
      extra = { added: r.added, ...(replaced.length ? { replaced, replaced_note: `${replaced.join(', ')} ${replaced.length === 1 ? 'was' : 'were'} in the takeoff already: ${replaced.length === 1 ? 'it is' : 'they are'} replaced by what part says` } : {}), ...(why.length ? { notes: why } : {}), new_problems: r.problems.map(view) };
    } else if (action === 'sheet') {
      fullPath(path, 'the sheet .pdf', 'C:\\...\\M-101.pdf');
      let f;
      try { f = await host.readPdfFile(path); } catch (e) { fail(fileWords(e, path)); }
      let ppf = Number.isFinite(pt_per_ft) && pt_per_ft > 0 ? pt_per_ft : null;
      if (!ppf && scale) { ppf = ptPerFtOf(scale); if (!ppf) fail(`scale: "${scale}" is not a scale AlmostCAD reads (write it like 1/8" = 1'-0")`); }
      if (origin_pt !== undefined && !(Array.isArray(origin_pt) && origin_pt.length === 2 && origin_pt.every(Number.isFinite))) fail('origin_pt: [x, y] in page points');
      try {
        // a set and no page said (here or by the takeoff): openSheet refuses with how many pages there are
        await w.openSheet(f.bytes, { file: f.name, path: f.path || path, page: Number.isFinite(page) ? Math.round(page) : (w.job?.sheet?.page ?? null), ptPerFt: ppf, originPt: origin_pt || null, rotationDeg: Number.isFinite(rotation_deg) ? rotation_deg : null });
      } catch (e) { fail(e.message); }
    } else if (action === 'play') {
      needJob();
      if (!w.player.playing) w.play();
    } else if (action === 'pause') {
      w.player.pause();
    } else if (action === 'step') {
      needJob();
      const n = count === undefined ? 1 : Math.round(Number(count));
      if (!(n >= 1)) fail('count: items to read (1 or more)');
      // one Undo step for the call, however many items it reads
      for (let i = 0; i < n && w.shown < w.total; i++) w.step({ commit: false });
      commit();
    } else if (action === 'all') {
      needJob(); w.buildAll(); commit();
    } else if (action === 'restart') {
      needJob(); w.startOver(); commit();
    } else if (action === 'seek') {
      needJob();
      const n = count === null || count === undefined || count === '' ? NaN : Math.round(Number(count));
      if (!(n >= 0 && n <= w.total)) fail(`count: 0 to ${w.total} (items read)`);
      w.player.pause();
      w.player.seek(n * SEC_PER_ITEM);
      commit();
    } else if (action === 'csv') {
      needJob();
      const file = checkPath(fullPath(path, 'the CSV file to write', 'C:\\...\\takeoff.csv'), ['.csv']);
      if (!w.shown) fail('Nothing is built yet (action "all" builds everything)');
      // leading BOM so Excel reads the CSV as UTF-8, as every CSV JDcad writes
      let r;
      try { r = await host.writeFile({ path: file, data: `\uFEFF${w.csvText()}`, overwrite: !!overwrite }); } catch (e) { fail(fileWords(e, file, { writing: true })); }
      return { written: r.path, bytes: r.size, items: w.shown };
    } else if (action === 'ifc') {
      // (0.93.0) what is built as an IFC model for coordination tools (ifc.js): the call's choices over the design's
      // Export IFC ones, for this file only
      needJob();
      const file = checkPath(fullPath(path, 'the IFC file to write', 'C:\\...\\duct.ifc'), ['.ifc']);
      if (!w.shown) fail('Nothing is built yet (action "all" builds everything)');
      const s = ifcSettings(w);
      if (units !== undefined) { if (units !== 'mm' && units !== 'ft') fail('units: "mm" (millimeters) or "ft" (feet)'); s.units = units; }
      if (level !== undefined) { if (typeof level !== 'string' || !level.trim()) fail('level: the level\'s name, such as "Level 2"'); s.level = level.trim().slice(0, 80); }
      if (level_elevation !== undefined) s.elevation = heightIn(level_elevation, 'level_elevation', app, { positive: false }) ?? 0;
      if (offset !== undefined) {
        if (!Array.isArray(offset) || offset.length < 2 || offset.length > 3 || offset.some((v) => !Number.isFinite(v))) fail('offset: [x, y] or [x, y, z] inches the plan moves by in the project');
        s.offset = [offset[0], offset[1], offset[2] ?? 0];
      }
      if (angle !== undefined) { if (!Number.isFinite(angle)) fail('angle: degrees the plan turns, counter-clockwise seen from above'); s.turn = angle; }
      if (include !== undefined) {
        const keys = IFC_GROUPS.map(([k]) => k);
        if (!Array.isArray(include) || !include.length || include.some((k) => !keys.includes(k))) fail(`include: a list of ${keys.join(', ')}`);
        s.groups = keys.filter((k) => include.includes(k));
      }
      if (quantities !== undefined) { if (typeof quantities !== 'boolean') fail('quantities: true or false (base quantities on each duct segment and fitting)'); s.quantities = quantities; }
      if (schema !== undefined) { if (!Object.hasOwn(IFC_SCHEMAS, schema)) fail(`schema: ${Object.keys(IFC_SCHEMAS).map((k) => `"${k}"`).join(' or ')} (IFC 4 or IFC 4.3)`); s.schema = schema; }
      if (ports !== undefined) { if (typeof ports !== 'boolean') fail('ports: true or false (the connections between pieces)'); s.ports = ports; }
      const res = await ifcOfWorkspace(w, s);
      if (!res.elements) fail('Nothing to write: none of what goes is built');
      let r;
      try { r = await host.writeFile({ path: file, data: res.text, overwrite: !!overwrite }); } catch (e) { fail(fileWords(e, file, { writing: true })); }
      return {
        written: r.path, bytes: r.size, elements: res.elements, groups: Object.fromEntries(Object.entries(res.groups).filter(([, n]) => n)),
        units: s.units, level: s.level, level_elevation_in: s.elevation, offset_in: s.offset, angle: s.turn, quantities: s.quantities,
        schema: res.schema, ports: s.ports, ...(s.ports ? { port_count: res.ports, connections: res.connections, open_ports: res.openPorts } : {}),
        ...(res.skipped.length ? { skipped: res.skipped.slice(0, 20), skipped_count: res.skipped.length } : {}),
        ...(s.groups.includes('hangers') && !w.job.hangers?.items?.length ? { note: 'No hangers are laid out: layout_hangers lays them out, and the next file has them' } : {}),
      };
    } else if (['load_model', 'models', 'show_model', 'remove_model', 'clash_check', 'accept_clash'].includes(action)) {
      // (0.94.0) other trades' models loaded in, see-through, and the duct checked against them (models.js, clash.js)
      return takeoffModels(w, app, action, { path, model, shown, trades, clearance, accepted, key, needJob });
    } else if (action === 'remove') {
      if (!w.data) return { takeoff: null };
      await w.removeTakeoff({ asked: true });
    } else if (action === 'pieces') {
      needJob();
      return takeoffPieces(w, item, { choices: choices === true });
    } else if (action === 'edit') {
      needJob();
      return takeoffEdit(w, { op, pieces, size, distance, value, at, point, points, which, system, type, key, params, length, to, from, side, angle, pivot, direction, index });
    } else if (action === 'heights') {
      needJob();
      const c = heightIn(ceiling, 'ceiling', app), st = heightIn(structure, 'structure', app);
      const cc = c ?? w.job.heights?.ceiling, ss = st ?? w.job.heights?.structure;
      if (cc != null && ss != null && !(ss > cc + 6)) fail(`structure: has to be over the ceiling (at least 6 inches: the ceiling is ${r1d(cc)} inches, the structure ${r1d(ss)} inches)`);
      const rep = w.mod.solveAll('Heights', { ceiling: c, structure: st, keep: keep !== false });
      const hs = { ceiling_in: w.job.heights.ceiling, structure_in: w.job.heights.structure };
      if (!rep) {
        // (the same values again change nothing: that is not a failure, and no undo step is made for it)
        if (w.mod.lastNoop) return { heights: hs, drops: 0, crossings: 0, stuck: [], note: `Nothing changed: the heights are worked out already for a ceiling of ${r1d(hs.ceiling_in)} inches and a structure at ${r1d(hs.structure_in)} inches (give another ceiling or structure, or keep: false to work out the heights set by hand too)` };
        fail(w.mod.lastWhy || 'The heights could not be worked out');
      }
      return { heights: hs, drops: rep.drops, crossings: rep.crossings, stuck: rep.stuck.map((x) => x.why) };
    } else if (action === 'pressure' || action === 'air') {
      // (0.104.0) Pressure Drop (CHECK > AIR > Pressure Drop): read it, or set the air and the fittings it runs on
      needJob();
      return takeoffPressure(w, action, { altitude_ft, temp_f, fittings, winter_outdoor_f, indoor_f });
    } else if (action === 'zones' || action === 'makeup') {
      // (0.104.0) Make-Up Air (CHECK > AIR > Make-Up Air): the zones, and each one's exhaust against its make-up air
      needJob();
      return takeoffMakeup(w, action, { zones });
    } else if (action === 'rated_walls' || action === 'fix_rated') {
      // (0.104.0) Rated walls (CHECK > COORDINATE > Rated Walls): the walls and the ducts through them with no damper; Add Fire Damper on a row
      needJob();
      return takeoffRated(w, action, { walls, key });
    } else if (action === 'save') {
      needJob();
      const file = checkPath(fullPath(path, 'the takeoff .json to write', 'C:\\...\\job.json'), ['.json']);
      let r;
      try { r = await host.writeFile({ path: file, data: JSON.stringify(jobToDesign(w.job), null, 1), overwrite: !!overwrite }); } catch (e) { fail(fileWords(e, file, { writing: true })); }
      return { written: r.path, bytes: r.size };
    } else if (['hangers', 'layout_hangers', 'add_hanger', 'move_hanger', 'delete_hanger'].includes(action)) {
      needJob();
      return takeoffHangers(w, action, { item, point, value, key });
    }
    if (action === 'problems') {
      const want = Array.isArray(kinds) && kinds.length ? new Set(kinds) : null;
      // (while it is still reading, the findings are of what is read so far)
      const part = w.job && w.shown < w.total;
      return { read: w.shown, items: w.total, complete: !part, ...(part ? { note: readNote(w) } : {}), problems: w.problems.filter((p) => !want || want.has(p.kind)).map(view) };
    }
    if (action === 'play') await new Promise((r) => setTimeout(r, 300));
    return { ...w.report({ items: action === 'state' }), ...(w.job && w.shown < w.total ? { read_note: readNote(w) } : {}), ...extra };
  }

  async build_steps({ action = 'get', step, name, note, direction, bodies, replace = false } = {}) {
    const app = this.app;
    const actions = ['get', 'make', 'rename', 'note', 'move', 'merge', 'delete', 'move_bodies', 'show', 'close'];
    if (!actions.includes(action)) fail(`action: one of ${actions.join(', ')}`);
    const b = app.build;
    if (!b) fail('The build steps are not loaded');
    if (action === 'get') await this.settle(); else await this.prepare();
    const none = () => fail('The design has no build steps yet (action "make" makes them from the exploded view)');
    const pick = ({ overview = false } = {}) => {
      const steps = b.steps();
      if (step === undefined || step === null || step === '') {
        if (overview) return { k: 0 };
        fail('step: the step number (1 = the first) or its name');
      }
      if (typeof step === 'number' || /^\s*\d+\s*$/.test(String(step))) {
        const k = Math.round(Number(step));
        if (overview && k === 0) return { k: 0 };
        if (!steps.length) none();
        if (k < 1 || k > steps.length) fail(`step: 1 to ${steps.length}${overview ? ' (0 = the overview)' : ''}`);
        return { k, s: steps[k - 1] };
      }
      const i = steps.findIndex((x) => lc(x.name) === lc(step));
      if (i < 0) fail(steps.length ? `No step named "${step}" (${steps.map((x, j) => `${j + 1}. ${x.name}`).join(', ')})` : 'The design has no build steps yet (action "make" makes them from the exploded view)');
      return { k: i + 1, s: steps[i] };
    };
    const stored = (s) => {
      if (s.other) fail(`"${s.name}" holds the visible bodies that are in no step: name it (rename) to make it a step of its own, or move_bodies them into a step`);
      return s;
    };
    if (action === 'make') {
      // (0.86.0) steps that are there hold names, notes and an order someone may have set by hand: make throws them away
      const had = b.steps().filter((x) => !x.other);
      if (had.length && !replace) fail(`The design has ${had.length} build step${had.length > 1 ? 's' : ''} already (${had.slice(0, 4).map((x) => x.name).join(', ')}${had.length > 4 ? ' ...' : ''}): make would replace them, with their names, notes and order. Pass replace: true to make them again from the exploded view (undo brings these back).`);
      if (!b.make()) fail('There are no visible bodies to put in steps');
    } else if (action === 'rename') {
      const { s } = pick();
      if (!String(name ?? '').trim()) fail('name: the new name');
      b.rename(s.id, name);
    } else if (action === 'note') {
      const { s } = pick();
      if (note === undefined || note === null) fail('note: the note ("" takes it off)');
      b.setNote(s.id, String(note));
    } else if (action === 'move') {
      const { k, s } = pick();
      stored(s);
      if (direction !== 'up' && direction !== 'down') fail('direction: up or down');
      const n = b.saved().steps.length;
      if (direction === 'up' && k === 1) fail(`"${s.name}" is the first step already`);
      if (direction === 'down' && k >= n) fail(`"${s.name}" is the last step already`);
      b.moveStep(s.id, direction === 'up' ? -1 : 1);
    } else if (action === 'merge') {
      const { k, s } = pick();
      stored(s);
      if (k === 1) fail('The first step has no step before it to merge into');
      b.merge(s.id);
    } else if (action === 'delete') {
      const { s } = pick();
      stored(s);
      b.remove(s.id);
    } else if (action === 'move_bodies') {
      const { s } = pick();
      const ids = findBodyList(app, bodies);
      if (!ids.length) fail('bodies: the bodies to move into the step');
      const hidden = ids.filter((id) => app.vp.bodies.get(id)?.visible === false);
      if (hidden.length) fail(`Hidden bodies are left out of the steps: ${hidden.map((id) => bodyName(app, id)).join(', ')} (show them first)`);
      b.moveBodies(ids, s.id);
    } else if (action === 'show') {
      if (!b.steps().length) none();
      const { k } = pick({ overview: true });
      if (!app.buildPanel.open) app.buildPanel.setOpen(true);
      if (!b.active) fail(b.blocked() || 'The build steps cannot play right now');
      b.pause();
      b.go(k, { animate: false });
    } else if (action === 'close') {
      app.buildPanel?.setOpen(false);
    }
    return this.buildStepsOut();
  }

  async buildStepsOut() {
    const app = this.app;
    const b = app.build;
    const steps = b.steps();
    const rows = [];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const parts = await b.parts(i, steps);
      rows.push({
        step: i + 1, name: s.name, ...(s.other ? { not_a_step_yet: 'visible bodies in no step' } : {}),
        bodies: s.bodies.map((id) => bodyName(app, id)),
        parts: parts.map((p) => ({ item: p.item, qty: p.qty, description: p.desc, ...(p.detail ? { detail: p.detail } : {}) })),
        ...(s.note ? { note: s.note } : {}),
      });
    }
    const open = !!app.buildPanel?.open && b.active;
    return {
      steps: rows,
      panel: open ? (b.k === 0 ? 'open at the overview' : `open at step ${b.k} of ${steps.length}`) : 'closed',
      ...(rows.length ? {} : { note: 'No build steps yet: action "make" makes them from the exploded view' }),
    };
  }

  async create_drawing(o = {}) {
    const app = this.app;
    await this.prepare({ design: false });
    if (!app.drawingWs) fail('The drawing workspace is not loaded');
    const ids = Array.isArray(o.bodies) && o.bodies.length ? findBodyList(app, o.bodies) : null;
    if (!ids && ![...app.vp.bodies.values()].some((b) => b.visible)) fail('There are no visible bodies to draw');
    const orient = o.base_view || 'front';
    if (!Object.hasOwn(ORIENTS, orient)) fail(`base_view: one of ${Object.keys(ORIENTS).join(', ')}`);
    // a shop drawing of a made part: room between the views for its dimensions, then the dimensions themselves
    const dims = !!o.dimensions;
    let gap;
    let raised = null;
    if (o.spacing !== undefined) { gap = Number(o.spacing); if (!(gap >= 0.5 && gap <= 4)) fail('spacing: paper inches between the views, 0.5 to 4'); }
    else if (dims) gap = 1.75;
    // a made part's dimensions stack rows between the views (a quarter inch and more apart): closer than 1 1/2 they run
    // over the next view and the captions have nowhere to go
    if (dims && gap < MIN_DIM_SPACING) { raised = gap; gap = MIN_DIM_SPACING; }
    const denom = linearDenom(o.linear_precision, 'linear_precision'), angDecimals = angularPlaces(o.angular_precision, 'angular_precision');
    // one drawing per design (0.28): the design's drawing gets a new sheet for it unless new_drawing asks for a drawing of its own
    let addTo = o.new_drawing ? null : (app.doc.data.drawings || [])[0]?.id || null;
    // precisions are the drawing's: asked for others than the design drawing's, the part gets a drawing of its own
    const hostStyle = addTo ? (app.doc.data.drawings || [])[0].style || {} : null;
    const ownPrecision = !!hostStyle && ((denom && (hostStyle.denom ?? 16) !== denom) || (angDecimals !== null && (hostStyle.angDecimals ?? 0) !== angDecimals));
    if (ownPrecision) addTo = null;
    const dw = await createDrawing(app, {
      addTo,
      // the design's first drawing is named after the design and its sheet after the part (o.name); new_drawing names the drawing
      ...(addTo ? { name: String(o.name || '').trim() }
        : o.new_drawing || ownPrecision ? { name: String(o.name || '').trim() || `${app.doc.name} drawing` }
          : { name: `${app.doc.name} Drawing`, sheetName: String(o.name || '').trim() }),
      bodies: ids, orient,
      top: o.top !== false, side: o.side !== false, iso: o.iso !== false,
      style: o.hidden_lines === false ? 'visible' : 'hidden', form: 'ratio', dim: 'bare',
      project: String(o.project || '').trim(), title: String(o.title || '').trim(), heading: null, parts: !!o.parts_list, gap,
      ...(denom ? { denom } : {}), ...(angDecimals !== null ? { angDecimals } : {}),
    });
    const sh = app.drawingWs.sheet || dw.sheets[0];
    let dimsOut = null;
    if (dims) {
      const r = await app.drawingWs.autoDimension();
      dimsOut = { added: r.made.map((m) => m.what), ...(r.skipped.length ? { not_dimensioned: r.skipped } : {}) };
    }
    // views the geometry engine could not draw (it stopped on them): the sheet shows them in red; the rest is drawn
    const notDrawn = sh.views.map((v) => ({ view: v.label, why: app.drawingWs.viewData.get(v.type === 'detail' ? v.parent : v.id)?.error })).filter((x) => x.why);
    return {
      drawing: dw.name, sheet: sh.name || 'Sheet1', sheet_number: dw.sheets.indexOf(sh) + 1, sheets: dw.sheets.length, size: `${dw.w} x ${dw.h} in`,
      views: sh.views.map((v) => ({ label: v.label, type: v.type, scale: v.scale })),
      parts_list: sh.tables.length > 0,
      ...(notDrawn.length ? { not_drawn: notDrawn } : {}),
      ...(dimsOut ? { dimensions: dimsOut } : {}),
      ...(raised !== null ? { spacing: gap } : {}),
      note: `${ownPrecision ? 'A drawing of its own: the precisions asked for are not the design drawing\'s. ' : ''}${raised !== null ? `spacing ${raised} in was raised to ${gap} in: the dimensions need the room between the views. ` : ''}${notDrawn.length ? 'not_drawn lists the views the geometry engine stopped on: the rest of the sheet is drawn. ' : ''}The drawing is open in the DRAWING workspace. snapshot with target "drawing" shows it; export_drawing writes PDF or DXF; drawing_dimensions adds or lists dimensions.`,
    };
  }

  /**
   * Dimensions on a drawing sheet: "auto" (a made part's: overall sizes once across the views, hole sizes once with
   * their count, hole positions from the left and bottom edges), "add" (each from two model points, or a hole by a
   * model point at its centre), "list", "clear". Every change is one undo step; dimensions are anchored to model edges
   * and follow design changes.
   */
  async drawing_dimensions({ action = 'auto', drawing, sheet, views, overall = true, holes = true, positions = true, dims: dimsIn, linear_precision, angular_precision } = {}) {
    let dims = dimsIn;
    const app = this.app;
    await this.prepare({ design: false });
    const w = app.drawingWs;
    const list = app.doc.data.drawings || [];
    if (!w || !list.length) fail('The design has no drawings (create_drawing makes one)');
    let dw = w.drawing || list[0], named = -1;
    if (drawing !== undefined && drawing !== null && drawing !== '') ({ dw, named } = drawingByName(list, drawing));
    const si = sheet !== undefined && sheet !== null ? clampInt(sheet, 1, dw.sheets.length, 1) - 1 : named >= 0 ? named : (w.drawingId === dw.id ? w.sheetIdx : 0);
    if (app.workspace !== 'drawing' || w.drawingId !== dw.id || w.sheetIdx !== si) await w.open(dw.id, si);
    await w.refresh();
    const sh = w.sheet;
    const viewOf = (key) => {
      const k = lc(String(key ?? ''));
      const v = sh.views.find((x) => x.id === key) || sh.views.find((x) => lc(x.label || '') === k)
        || sh.views.find((x) => lc(x.label || '').startsWith(k)) || (Number.isInteger(key) ? sh.views[key - 1] : null);
      if (!v) fail(`view: "${key}" is not a view of this sheet (${sh.views.map((x) => x.label).join(', ')})`);
      return v;
    };
    const viewIds = views === undefined || views === null ? null : [].concat(views).map((x) => viewOf(x).id);
    // (0.118.0 c118d) a view's drawn lines on the paper (where what a dimension measures reaches)
    const viewSegs = (id) => w.viewPaperSegs(id);
    const describe = () => {
      const model = w.sheetModel();
      const label = new Map(sh.views.map((v) => [v.id, v.label]));
      const text = new Map(model.dims.map((d) => [d.id, d.text]));
      const flat = (t) => dimListText(t, partsToString); // (0.115.0 fix) the value and its tolerance (a fit's limits take the number's place)
      // a dimension whose edge is gone keeps its place but follows nothing any more (orphaned)
      const orphan = (d) => !!w.viewData.get(d.view)?.orphans?.has(d.id);
      // (0.118.0) a dimension on a body hidden in its view: kept, not drawn (it comes back when the body is shown)
      const gone = hiddenAnnots(sh).dims;
      // its precision: the Document Settings' unless it has its own (the dimension dialog's Linear / Angular Precision)
      const st = { ...DEFAULT_STYLE, ...(dw.style || {}) };
      const prec = (d) => (d.kind === 'angular' ? angularPrecisionText(d.decimals ?? st.angDecimals ?? 0) : linearPrecisionText(d.denom || st.denom || 16));
      const own = (d) => (d.kind === 'angular' ? d.decimals != null : !!d.denom);
      // (0.118.0 c118d) a linear one's side and offset (paper inches out from what it measures), where its words go, and
      // what its ends stand on (an edge's middle, a centerline)
      const paper = new Map(model.dims.map((d) => [d.id, d]));
      const segsOf = new Map();
      const breaksOut = (d) => (d.brk ? { breaks: d.brk.auto === false ? 'manual' : 'auto', break_size: d.brk.size ?? BREAK_SIZE, ...(d.brk.manual?.length ? { manual_breaks: d.brk.manual.map((m) => ({ line: { ext: 'extension', dim: 'dimension', leader: 'leader' }[m.role] || m.role, index: m.i + 1, from: m.t0, to: m.t1 })) } : {}), gaps: (paper.get(d.id)?.gaps || []).length } : {});
      const placeOf = (d) => {
        const pd = paper.get(d.id);
        if (d.kind === 'ordinate' && pd) return { axis: d.axis === 'y' ? 'vertical' : 'horizontal', words_at: pd.at.map((x) => Math.round(x * 1e4) / 1e4), ...breaksOut(d) };
        if (d.kind !== 'linear' || !pd) return breaksOut(d);
        if (!segsOf.has(d.view)) segsOf.set(d.view, viewSegs(d.view));
        const o = linearOffset(pd.a, pd.b, d.orient, pd.at, segsOf.get(d.view));
        const tp = Array.isArray(d.tlead) ? 'leader' : Number.isFinite(d.tpos) ? d.tpos : d.tside ? { a: 'start', b: 'end', above: 'above' }[d.tside] : 'auto';
        const L = layoutDim(pd);
        const on = (an) => (an?.kind === 'axis' ? 'centerline' : an?.at === 'm' ? 'edge middle' : an?.at === 'c' ? 'center' : an?.sig ? 'edge end' : 'point');
        const r4 = (x) => Math.round(x * 1e4) / 1e4;
        return { side: o.side, offset: o.offset, text_position: tp, ...(Array.isArray(d.tlead) ? { text_leader: d.tlead } : {}), arrows: d.arrows || 'auto', arrows_drawn: L?.outside ? 'outside' : 'inside', words_drawn: WORDS_DRAWN[L?.textAt] || L?.textAt || 'between', ...(L?.text ? { words_at: [r4(L.text.x), r4(L.text.y)] } : {}), ends: [on(d.a), on(d.b)], ...breaksOut(d) };
      };
      return sh.dims.map((d, i) => ({ index: i + 1, view: label.get(d.view) || d.view, kind: d.kind, ...(d.orient ? { direction: { h: 'horizontal', v: 'vertical' }[d.orient] || d.orient } : {}), text: flat(text.get(d.id) ?? '?'), precision: prec(d), precision_from: own(d) ? 'dimension' : 'document', follows_model: !!(d.a?.sig || d.b?.sig || d.circle?.sig) && !orphan(d), ...(orphan(d) ? { orphaned: true } : {}), ...(gone.has(d.id) ? { hidden_with_body: true } : {}), ...placeOf(d) }));
    };
    // dims given as list indexes (1 = the first in "list"), else the views', else every dimension of the sheet
    const pickDims = () => {
      if (Array.isArray(dims) && dims.length) {
        return dims.map((n, k) => {
          if (!Number.isInteger(n) || n < 1 || n > sh.dims.length) fail(`dims[${k}]: a dimension's index in "list", 1 to ${sh.dims.length}`);
          return sh.dims[n - 1];
        });
      }
      return sh.dims.filter((x) => !viewIds || viewIds.includes(x.view));
    };
    if (action === 'list') return { drawing: dw.name, sheet: si + 1, document_settings: documentSettings(dw), dimensions: describe() };
    // The Document Settings: the drawing's Linear / Angular Dimension Precision (every dimension without its own follows)
    if (action === 'settings') {
      const denom = linearDenom(linear_precision, 'linear_precision'), places = angularPlaces(angular_precision, 'angular_precision');
      if (denom !== null || places !== null) {
        await w.edit('Document settings', (d) => { d.style = { ...d.style, ...(denom !== null ? { denom } : {}), ...(places !== null ? { angDecimals: places } : {}) }; }, { recompute: false });
      }
      return { drawing: dw.name, document_settings: documentSettings(dw), dimensions: describe() };
    }
    // a dimension's own precision (its dialog's Linear / Angular Precision): "precision" on dims (indexes) or views or all
    if (action === 'precision') {
      const linear = linearDenom(linear_precision, 'linear_precision'), places = angularPlaces(angular_precision, 'angular_precision');
      if (linear === null && places === null) fail('linear_precision (lengths, diameters, radii: "1/32") or angular_precision (angles: "0.1")');
      // lengths take the linear one, angles the angular one
      const pick = pickDims().filter((x) => (x.kind === 'angular' ? places !== null : linear !== null));
      if (!pick.length) fail('None of those dimensions takes that precision (lengths, diameters and radii take linear_precision, angles angular_precision)');
      await w.edit(pick.length > 1 ? 'Edit dimensions' : 'Edit dimension', () => {
        for (const x of pick) { if (x.kind === 'angular') x.decimals = places; else x.denom = linear; }
      }, { recompute: false });
      return { drawing: dw.name, changed: pick.length, dimensions: describe() };
    }
    // Right-click > Restore: dimensions with a precision or units of their own go back on the Document Settings
    if (action === 'restore') {
      const pick = pickDims().filter((x) => x.denom || x.decimals != null || x.style);
      if (pick.length) {
        await w.edit(pick.length > 1 ? 'Restore dimensions' : 'Restore dimension', () => { for (const x of pick) { delete x.denom; delete x.decimals; delete x.style; } }, { recompute: false });
      }
      return { drawing: dw.name, restored: pick.length, dimensions: describe() };
    }
    // (0.118.0 c118d) "edit": a linear dimension's exact offset (paper inches out from what it measures), its side, its
    // direction and where its words go; all checked first, then one undo step
    // (0.118.0 c118d) what a linear dimension's words, arrows and breaks are told (add and edit): parsed before anything
    // changes; each returns the fields to set (undefined: not given)
    const TEXT_WORDS = '"auto", "center", "start", "end", "above", "leader", or a number along its line (0 its start, 1 its end, under 0 or over 1 past that end)';
    const textOf = (e, what) => {
      if (e.text_position === undefined && e.text_leader === undefined) return undefined;
      const T = e.text_position ?? 'leader';
      if (e.text_leader !== undefined && T !== 'leader') fail(`${what}.text_leader: goes with text_position "leader" (or alone)`);
      if (typeof T === 'number') { if (!Number.isFinite(T) || T < -10 || T > 11) fail(`${what}.text_position: ${TEXT_WORDS}`); return { tpos: T }; }
      if (T === 'auto') return {};
      if (T === 'center') return { tpos: 0.5 };
      if (T === 'start' || T === 'end' || T === 'above') return { tside: { start: 'a', end: 'b', above: 'above' }[T] };
      if (T === 'leader') {
        const L = e.text_leader ?? [0.35, -0.4];
        if (!Array.isArray(L) || L.length !== 2 || !L.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 10)) fail(`${what}.text_leader: [x, y] paper inches from the middle of the dimension line to the words' middle (x right, y down), each -10 to 10`);
        return { tlead: [L[0], L[1]] };
      }
      fail(`${what}.text_position: ${TEXT_WORDS}`);
    };
    const arrowsOf = (e, what) => {
      if (e.arrows === undefined) return undefined;
      if (!['auto', 'inside', 'outside'].includes(e.arrows)) fail(`${what}.arrows: "auto" (inside when the words and arrows fit, else outside), "inside" or "outside" (the words stay between the extension lines)`);
      return e.arrows === 'auto' ? null : e.arrows;
    };
    const BREAK_ROLES = { extension: 'ext', dimension: 'dim', leader: 'leader' };
    const breaksOf = (e, what, dm) => {
      if (e.breaks === undefined && e.break_size === undefined) return undefined;
      const size = e.break_size ?? dm?.brk?.size ?? BREAK_SIZE;
      if (!(typeof size === 'number' && Number.isFinite(size) && size >= 1 / 32 && size <= 0.5)) fail(`${what}.break_size: paper inches, 1/32 to 1/2 (0.125 is the usual)`);
      const B = e.breaks ?? (dm?.brk ? (dm.brk.auto === false ? dm.brk.manual || [] : 'auto') : 'auto');
      if (B === 'none') return null;
      if (B === 'auto') return { auto: true, size, ...(dm?.brk?.manual?.length ? { manual: dm.brk.manual } : {}) };
      if (!Array.isArray(B)) fail(`${what}.breaks: "auto" (a gap where other lines or words cross its lines; they follow), "none", or [{line, index, from, to}]`);
      const manual = B.map((b, j) => {
        const at = `${what}.breaks[${j}]`;
        if (b && Object.hasOwn(b, 'role')) return b; // (kept from before: already as stored)
        if (!b || typeof b !== 'object' || !Object.hasOwn(BREAK_ROLES, b.line)) fail(`${at}.line: "extension", "dimension" or "leader"`);
        const n = b.index ?? 1;
        if (!Number.isInteger(n) || n < 1 || n > 2) fail(`${at}.index: 1 or 2 (which extension line: 1 at its first point)`);
        if (![b.from, b.to].every((x) => typeof x === 'number' && x >= 0 && x <= 1) || !(b.to > b.from)) fail(`${at}: from and to along the line, 0 to 1, to after from`);
        return { role: BREAK_ROLES[b.line], i: n - 1, t0: b.from, t1: b.to };
      });
      return { auto: false, size, manual };
    };
    const applyLook = (dm, { tx, ar, br }) => {
      if (tx !== undefined) { delete dm.tpos; delete dm.tside; delete dm.tlead; Object.assign(dm, tx); }
      if (ar !== undefined) { if (ar === null) delete dm.arrows; else dm.arrows = ar; }
      if (br !== undefined) { if (br === null) delete dm.brk; else dm.brk = br; }
    };
    // (0.118.0 c118d) "edit": a linear dimension's exact offset (paper inches out from what it measures), its side, its
    // direction, where its words go and its arrows; any dimension's breaks. All checked first, then one undo step
    if (action === 'edit') {
      if (!Array.isArray(dims) || !dims.length) fail('dims: [{index (from "list"), offset, side, direction, text_position, text_leader, arrows, breaks, break_size}]');
      const model = w.sheetModel();
      const plan = dims.map((e, k) => {
        const what = `dims[${k}]`;
        if (!e || typeof e !== 'object' || Array.isArray(e)) fail(`${what}: {index, offset, side, direction, text_position, text_leader, arrows, breaks, break_size}`);
        // (0.118.1 B9) a key an edit does not take (an add's view or points) is refused, not passed over
        const extra = Object.keys(e).filter((k) => !DIM_EDIT_KEYS.includes(k));
        if (extra.length) fail(`${what}.${extra[0]}: an edit takes ${DIM_EDIT_KEYS.join(', ')}. Nothing was changed`);
        if (!Number.isInteger(e.index) || e.index < 1 || e.index > sh.dims.length) fail(`${what}.index: a dimension's index in "list", 1 to ${sh.dims.length}`);
        const dm = sh.dims[e.index - 1];
        const linearOnly = ['offset', 'side', 'direction', 'text_position', 'text_leader', 'arrows'].filter((x) => e[x] !== undefined);
        if (dm.kind !== 'linear' && linearOnly.length) fail(`${what}.index: dimension ${e.index} is a${dm.kind === 'angular' || dm.kind === 'ordinate' || dm.kind === 'arclen' ? 'n' : ''} ${dm.kind} one: ${linearOnly.join(', ')} ${linearOnly.length > 1 ? 'are' : 'is'} for linear dimensions (breaks and break_size are for any)`);
        if ((e.breaks !== undefined || e.break_size !== undefined) && !['linear', 'angular', 'arclen', 'ordinate'].includes(dm.kind)) fail(`${what}.breaks: a ${dm.kind} dimension has no lines to break (linear, angular, arc length and ordinate ones do)`);
        const look = { tx: textOf(e, what), ar: arrowsOf(e, what), br: breaksOf(e, what, dm) };
        if (dm.kind !== 'linear') return { dm, look };
        const pd = model.dims.find((x) => x.id === dm.id);
        if (!pd) fail(`${what}.index: dimension ${e.index} is not drawn on the sheet (its view is gone): delete it with "clear"`);
        const ORIENT_WORDS = { horizontal: 'h', vertical: 'v', aligned: 'aligned' };
        let orient = dm.orient;
        if (e.direction !== undefined) { if (!Object.hasOwn(ORIENT_WORDS, e.direction)) fail(`${what}.direction: horizontal, vertical or aligned`); orient = ORIENT_WORDS[e.direction]; }
        if (e.offset !== undefined && !(typeof e.offset === 'number' && Number.isFinite(e.offset) && Math.abs(e.offset) <= 20)) fail(`${what}.offset: paper inches out from what it measures, -20 to 20 (0.5 is the usual first row)`);
        const segs = viewSegs(dm.view);
        const was = linearOffset(pd.a, pd.b, dm.orient, pd.at, segs);
        let side = e.side ?? was.side;
        if (e.side === undefined && orient !== dm.orient) side = orient === 'h' ? (was.side === 'above' ? 'above' : 'below') : orient === 'v' ? (was.side === 'left' ? 'left' : 'right') : was.side;
        if (!sideVector(side)) fail(`${what}.side: below, above, left or right`);
        if (!dimFrame(pd.a, pd.b, orient, side)) fail(`${what}.side: a ${orient === 'h' ? 'horizontal dimension goes above or below' : 'vertical dimension goes left or right of'} what it measures, not ${side}`);
        const moveIt = e.offset !== undefined || e.side !== undefined || e.direction !== undefined;
        const placed = moveIt ? placeLinear({ qa: pd.a, qb: pd.b, orient, side, offset: e.offset !== undefined ? e.offset : was.offset, segs }) : null;
        const v = sh.views.find((x) => x.id === dm.view);
        return { dm, orient, placed, v, look };
      });
      await w.edit(plan.length > 1 ? 'Edit dimensions' : 'Edit dimension', () => {
        for (const { dm, orient, placed, v, look } of plan) {
          if (orient) dm.orient = orient;
          if (placed && v) dm.off = [placed.at[0] - v.at[0], placed.at[1] - v.at[1]];
          applyLook(dm, look);
        }
      }, { recompute: false });
      return { drawing: dw.name, sheet: si + 1, changed: plan.length, dimensions: describe() };
    }
    if (action === 'clear') {
      const before = sh.dims.length;
      await w.edit('Delete Dimensions', (d, s) => { s.dims = s.dims.filter((x) => viewIds && !viewIds.includes(x.view)); }, { recompute: false });
      return { removed: before - sh.dims.length };
    }
    if (action === 'auto') {
      const r = await w.autoDimension({ viewIds, overall: overall !== false, holes: holes !== false, positions: positions !== false });
      return { drawing: dw.name, sheet: si + 1, added: r.made.map((m) => m.what), ...(r.replaced ? { replaced: r.replaced } : {}), ...(r.skipped.length ? { not_dimensioned: r.skipped } : {}), dimensions: describe() };
    }
    if (action !== 'add' && action !== 'chain') fail('action: auto, add, chain, edit, list, clear, settings, precision or restore');
    // (0.118.0 c118y) "chain": points in order along a row -> one linear dimension a gap, all on one row (in a chain whose
    // arrows do not fit, dots between the links and arrows only at its two ends: render.js)
    const P3 = (v, what) => { if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) fail(`${what}: a model point [x, y, z] in inches`); return v; };
    const chainOf = new Map();
    if (action === 'chain') {
      if (!Array.isArray(dims) || !dims.length) fail('dims: [{view, points: [[x, y, z], ...] in order (3 or more), direction (horizontal | vertical | aligned), side, offset, precision, arrows}] - one chain each');
      const links = [];
      dims.forEach((c, n) => {
        if (!c || typeof c !== 'object' || Array.isArray(c)) fail(`dims[${n}]: {view, points, direction, side, offset}`);
        const known = new Set(['view', 'points', 'direction', 'side', 'offset', 'precision', 'arrows', 'breaks', 'break_size', 'text_position']);
        for (const k of Object.keys(c)) if (!known.has(k)) fail(`dims[${n}].${k}: a chain takes ${[...known].join(', ')}`);
        if (!Array.isArray(c.points) || c.points.length < 2) fail(`dims[${n}].points: the model points [[x, y, z], ...] in order along the row, 2 or more (each gap is one dimension)`);
        if (!c.direction) fail(`dims[${n}].direction: horizontal, vertical or aligned (the way the chain runs)`);
        c.points.forEach((q, k) => P3(q, `dims[${n}].points[${k}]`));
        for (let k = 1; k < c.points.length; k++) {
          const { points, ...rest } = c;
          const spec = { ...rest, type: 'linear', a: points[k - 1], b: points[k] };
          chainOf.set(spec, n);
          links.push(spec);
        }
      });
      dims = links;
    }
    if (!Array.isArray(dims) || !dims.length) fail('dims: [{view, type, a, b, direction, side, offset} | {view, type: "diameter", at}]');
    // (0.118.1 B9) a key the dimension's type does not take (a misspelled text_postion, an edit's index) is refused
    // before anything is added
    if (action === 'add') {
      dims.forEach((spec, i) => {
        if (!spec || typeof spec !== 'object' || Array.isArray(spec)) fail(`dims[${i}]: {view, type, a, b, direction, side, offset} | {view, type: "diameter", at}`);
        const t = spec.type || 'linear', keys = DIM_ADD_KEYS[t];
        if (!keys) return; // the type itself is refused where the dimension is made
        const extra = Object.keys(spec).filter((k) => !keys.includes(k));
        if (extra.length) fail(`dims[${i}].${extra[0]}: a ${t} dimension takes ${keys.join(', ')}. Nothing was added`);
      });
    }
    const made = [];
    const chainMade = new Map(); // chain -> [{dm, side, box}]
    const freeOrigins = []; // ordinates whose origin is a free model point
    const notAdded = [];
    // (0.118.0 c118d) what a new dimension keeps off: the sheet's dimensions' lines and words, and the ones added here
    const clear = [];
    for (const pd of w.model?.dims || []) clear.push(...dimBoxes(layoutDim(pd)));
    for (const [i, spec] of dims.entries()) {
     // one that cannot be placed is reported and the rest still go on the sheet
     try {
      const v = viewOf(spec.view);
      const d = w.viewData.get(v.id), X = w.xfs.get(v.id);
      if (!d?.frame || !X) fail(`dims[${i}].view: ${v.label} has no model geometry to dimension`);
      // a part's own view shows it as made (its pose undone): points given where the part stands now are taken back
      // there; points given as made are taken as they are. A dimension's points are read one way or the other, the way
      // they are found on the view (where it stands first)
      const back = d.pose ? invertRigid(d.pose) : null;
      const toView = (q, m) => { const p = m ? applyPoint(m, q) : q; return [p[0] * d.frame.x[0] + p[1] * d.frame.x[1] + p[2] * d.frame.x[2], p[0] * d.frame.y[0] + p[1] * d.frame.y[1] + p[2] * d.frame.y[2]]; };
      const eitherWay = (fn) => {
        let first = null;
        for (const m of back ? [back, null] : [null]) { try { return fn(m); } catch (e) { first ??= e; } }
        throw first;
      };
      const type = spec.type || 'linear';
      const off = Number.isFinite(spec.offset) ? spec.offset : 0.5;
      if (type === 'diameter' || type === 'radius') {
        // the circles centred there: a hole and the round end around it share a centre. size (the diameter of a
        // diameter, the radius of a radius) picks one; else a diameter takes the hole (a whole circle, the smallest),
        // a radius the arc (the largest)
        const here = eitherWay((m) => {
          const c3 = toView(P3(spec.at, `dims[${i}].at`), m);
          const found = w.snaps.circles.filter((c) => c.view === v.id && Math.hypot(c.c[0] - c3[0], c.c[1] - c3[1]) <= 0.01 + 0.05 * c.r);
          if (!found.length) fail(`dims[${i}].at: no circle in ${v.label} is centred there`);
          return found;
        });
        const want = spec.size !== undefined ? this.app.doc.evalExpr(String(spec.size), 'length') : null;
        const rank = (c) => (want !== null ? Math.abs((type === 'diameter' ? 2 * c.r : c.r) - want)
          : (type === 'diameter' ? (c.full ? 0 : 1e6) + c.r : (c.full ? 1e6 : 0) - c.r));
        const best = here.reduce((x, y) => (rank(y) < rank(x) - 1e-9 ? y : x));
        const an = await w.anchorFor({ ...best, type: 'circle' });
        const dir = Math.SQRT1_2;
        const at = [best.q[0] + (best.rq + off) * dir, best.q[1] - (best.rq + off) * dir];
        // hole sizes read to 1/64 (a 13/32 drill is not a 3/8 hole) unless the dim gives its own precision
        const denom = linearDenom(spec.precision, `dims[${i}].precision`) ?? HOLE_DENOM;
        made.push({ id: did('d'), kind: type, view: v.id, circle: { ...an, c: best.c, r: best.r }, off: [at[0] - v.at[0], at[1] - v.at[1]], denom, ...(spec.qty > 1 ? { qty: Math.round(spec.qty) } : {}) });
        continue;
      }
      const snapTo = (p, what) => {
        let best = null, bd = Infinity;
        for (const s of w.snaps.pts) { if (s.view !== v.id) continue; const dd = Math.hypot(s.p[0] - p[0], s.p[1] - p[1]) - (s.body ? 1e-6 : 0); if (dd < bd) { bd = dd; best = s; } }
        // a hole known only by its wall (a cross hole through a round tube: its rim is no circle) has its centre among the circles
        for (const c of w.snaps.circles) {
          if (c.view !== v.id) continue;
          const dd = Math.hypot(c.c[0] - p[0], c.c[1] - p[1]);
          if (dd < bd - 1e-9) { bd = dd; best = { view: c.view, p: c.c, q: c.q, circle: c }; }
        }
        // (0.118.0 c118d) a point on a centerline: a round face's axis seen from the side (a post, a hole's wall), a
        // centerline drawn on the view
        if (!best || bd > 0.01) {
          const ax = axisNear(p, 0.01);
          if (ax) return ax;
        }
        if (!best || bd > 0.01) fail(`${what}: no corner, edge middle, hole centre or centerline of ${v.label} is at that point (it is ${best ? `${bd.toFixed(3)} in from the nearest` : 'not in the view'}). Give a model point on one, or {centerline: [x, y, z]} with a point on a round post, pipe or hole`);
        return best;
      };
      // the centerline nearest view point p (within tol, inside its length): a point snap on it (workspace.anchorFor)
      const axisNear = (p, tol) => {
        let best = null, bd = tol;
        for (const l of w.snaps.axes || []) {
          if (l.view !== v.id || l.kind === 'centermark') continue;
          const dx = l.b[0] - l.a[0], dy = l.b[1] - l.a[1], L2 = dx * dx + dy * dy;
          if (!(L2 > 0)) continue;
          const t = ((p[0] - l.a[0]) * dx + (p[1] - l.a[1]) * dy) / L2;
          const L = Math.sqrt(L2);
          if (t < -tol / L || t > 1 + tol / L) continue;
          const tc = Math.max(0, Math.min(1, t)), f = [l.a[0] + dx * tc, l.a[1] + dy * tc];
          const dd = Math.hypot(p[0] - f[0], p[1] - f[1]);
          if (dd < bd - 1e-9 || (best && Math.abs(dd - bd) < 1e-9 && l.body && !best.axis.body)) { bd = dd; best = { view: v.id, p: f, q: X.P(f), axis: l, t: tc }; }
        }
        return best;
      };
      // {centerline: [x, y, z]}: a model point on a round feature - the axis of the round face it lies on or inside (seen
      // from the side), or the centre of the circle it lies in (seen end on: where a center mark goes)
      const centerOf = (q, what) => {
        let best = null, score = Infinity;
        for (const l of w.snaps.axes || []) {
          if (l.view !== v.id || l.kind !== 'axis' || !(l.r > 0)) continue;
          const dx = l.b[0] - l.a[0], dy = l.b[1] - l.a[1], L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
          if (!(L2 > 0)) continue;
          const t = ((q[0] - l.a[0]) * dx + (q[1] - l.a[1]) * dy) / L2;
          if (t < -0.01 / L || t > 1 + 0.01 / L) continue;
          const tc = Math.max(0, Math.min(1, t)), f = [l.a[0] + dx * tc, l.a[1] + dy * tc];
          const d = Math.hypot(q[0] - f[0], q[1] - f[1]);
          if (d > l.r + 0.01) continue;
          const sc = d / l.r;
          if (sc < score - 1e-9) { score = sc; best = { view: v.id, p: f, q: X.P(f), axis: l, t: tc }; }
        }
        for (const c of w.snaps.circles) {
          if (c.view !== v.id || !(c.r > 0)) continue;
          const d = Math.hypot(q[0] - c.c[0], q[1] - c.c[1]);
          if (d > c.r + 0.01) continue;
          const sc = d / c.r;
          if (sc < score - 1e-9) { score = sc; best = { view: c.view, p: c.c, q: c.q, circle: c }; }
        }
        if (!best) fail(`${what}: no round post, pipe or hole of ${v.label} is at that point: give a point on its surface or its axis`);
        return best;
      };
      const pointOf = (val, what, m) => {
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          if (!Object.hasOwn(val, 'centerline')) fail(`${what}: a model point [x, y, z], or {centerline: [x, y, z]}`);
          const q = toView(P3(val.centerline, `${what}.centerline`), m);
          return { q, s: centerOf(q, `${what}.centerline`) };
        }
        const q = toView(P3(val, what), m);
        return { q, s: snapTo(q, what) };
      };
      const endAnchor = (s) => (s.circle ? w.anchorFor({ ...s.circle, type: 'circle' }) : w.anchorFor({ ...s, type: 'point' }));
      // (0.118.0 c118d) ordinate dimensions: an origin, then points, each its distance from it across (horizontal: X)
      // or up and down (vertical: Y), their words lined up in a row off what they measure (as the GUI lines them up),
      // offset paper inches out
      if (type === 'ordinate') {
        const AX = { horizontal: 'x', vertical: 'y' };
        const axis = spec.direction === undefined ? 'x' : AX[spec.direction];
        if (!axis) fail(`dims[${i}].direction: horizontal (each point's distance across from the origin) or vertical (up and down)`);
        if (!Array.isArray(spec.points) || !spec.points.length) fail(`dims[${i}].points: the model points [[x, y, z], ...] to dimension from the origin`);
        if (spec.origin === undefined) fail(`dims[${i}].origin: the model point [x, y, z] the others are measured from (its 0)`);
        const side = spec.side ?? (axis === 'x' ? 'above' : 'right');
        if (!sideVector(side) || (axis === 'x' ? !['above', 'below'].includes(side) : !['left', 'right'].includes(side))) fail(`dims[${i}].side: ${axis === 'x' ? 'above or below (horizontal ordinates\' words go over or under the points)' : 'left or right (vertical ordinates\' words go beside the points)'}`);
        if (spec.offset !== undefined && !(typeof spec.offset === 'number' && Number.isFinite(spec.offset) && Math.abs(spec.offset) <= 20)) fail(`dims[${i}].offset: paper inches out from what they measure, -20 to 20`);
        const br = breaksOf(spec, `dims[${i}]`, null);
        // (0.118.0 c118y) the origin: real geometry it snaps to, else any model point (a fixed point on the view: it does
        // not follow a design change)
        const found = eitherWay((m) => {
          let o;
          try { o = pointOf(spec.origin, `dims[${i}].origin`, m).s; } catch (e) {
            if (!Array.isArray(spec.origin) || /model point \[x, y, z\]/.test(e.message)) throw e;
            const q = toView(P3(spec.origin, `dims[${i}].origin`), m);
            o = { view: v.id, p: q, q: X.P(q), free: true };
          }
          return { o, pts: spec.points.map((q, j) => pointOf(q, `dims[${i}].points[${j}]`, m).s) };
        });
        const free = !!found.o.free;
        const all = [found.o, ...found.pts];
        // the row the words line up on: out from the points and the view's lines between them
        const k0 = axis === 'x' ? 0 : 1, k1 = 1 - k0;
        const lo = Math.min(...all.map((x) => x.q[k0])), hi = Math.max(...all.map((x) => x.q[k0]));
        const out = side === 'below' || side === 'right';
        const far = out ? Math.max(...all.map((x) => x.q[k1])) : Math.min(...all.map((x) => x.q[k1]));
        const qa = axis === 'x' ? [lo, far] : [far, lo], qb = axis === 'x' ? [hi, far] : [far, hi];
        const off2 = Number.isFinite(spec.offset) ? spec.offset : 0.5;
        const B = dimBase(qa, qb, axis === 'x' ? 'h' : 'v', side, viewSegs(v.id), off2 + 0.25);
        const row = (B.base + off2) * (out ? 1 : -1);
        const oAn = found.o.free ? { p: [...found.o.p] } : await endAnchor(found.o);
        for (const s2 of spec.zero === false ? found.pts : all) {
          const at = axis === 'x' ? [s2.q[0], row] : [row, s2.q[1]];
          const dm = { id: did('d'), kind: 'ordinate', view: v.id, axis, o: JSON.parse(JSON.stringify(oAn)), a: s2 === found.o ? JSON.parse(JSON.stringify(oAn)) : await endAnchor(s2), off: [at[0] - v.at[0], at[1] - v.at[1]] };
          if (br) dm.brk = br;
          made.push(dm);
          if (free) freeOrigins.push(dm);
        }
        continue;
      }
      if (type !== 'linear') fail(`dims[${i}].type: linear, ordinate, diameter or radius`);
      const look = { tx: textOf(spec, `dims[${i}]`), ar: arrowsOf(spec, `dims[${i}]`), br: breaksOf(spec, `dims[${i}]`, null) };
      const { pa, pb, sa, sb } = eitherWay((m) => {
        const A = pointOf(spec.a, `dims[${i}].a`, m), B = pointOf(spec.b, `dims[${i}].b`, m);
        // a point on a centerline slides along it level with the other end (a horizontal dimension from a corner to a
        // post's upright axis), when no direction is given and it reaches there
        if (!spec.direction) {
          const slide = (S, other) => {
            if (!S.axis || other.axis) return;
            const l = S.axis, dx = l.b[0] - l.a[0], dy = l.b[1] - l.a[1], L2 = dx * dx + dy * dy;
            const t = ((other.p[0] - l.a[0]) * dx + (other.p[1] - l.a[1]) * dy) / (L2 || 1);
            if (!(L2 > 0) || t < -1e-9 || t > 1 + 1e-9) return;
            S.t = Math.max(0, Math.min(1, t)); S.p = [l.a[0] + dx * S.t, l.a[1] + dy * S.t]; S.q = X.P(S.p);
          };
          slide(A.s, B.s); slide(B.s, A.s);
        }
        return { pa: A.s.p, pb: B.s.p, sa: A.s, sb: B.s };
      });
      const ORIENT_WORDS = { horizontal: 'h', vertical: 'v', aligned: 'aligned', h: 'h', v: 'v' };
      const dirWord = spec.direction || (Math.abs(pa[1] - pb[1]) < 1e-6 ? 'horizontal' : Math.abs(pa[0] - pb[0]) < 1e-6 ? 'vertical' : 'aligned');
      const orient = Object.hasOwn(ORIENT_WORDS, dirWord) ? ORIENT_WORDS[dirWord] : null;
      if (!orient) fail(`dims[${i}].direction: horizontal, vertical or aligned`);
      // (0.118.0 c118d) the dimension goes off the side of what it measures - its two points and the view's lines
      // between them - offset paper inches out (none given: the first row clear of the other dimensions)
      const side = spec.side || (orient === 'v' ? 'right' : 'below');
      if (!sideVector(side)) fail(`dims[${i}].side: below, above, left or right`);
      if (!dimFrame(sa.q, sb.q, orient, side)) fail(`dims[${i}].side: a ${orient === 'h' ? 'horizontal dimension goes above or below' : 'vertical dimension goes left or right of'} what it measures, not ${side}`);
      const segs = viewSegs(v.id);
      const denom = linearDenom(spec.precision, `dims[${i}].precision`);
      const val = orient === 'h' ? Math.abs(pa[0] - pb[0]) : orient === 'v' ? Math.abs(pa[1] - pb[1]) : Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
      const text = dimDisplay({ kind: 'linear', ...(denom ? { denom } : {}) }, val, { ...DEFAULT_STYLE, ...(dw.style || {}) });
      const placed = placeLinear({ qa: sa.q, qb: sb.q, orient, side, offset: Number.isFinite(spec.offset) ? spec.offset : null, segs, clear, text });
      const at = placed.at;
      const dm = { id: did('d'), kind: 'linear', view: v.id, orient, a: await endAnchor(sa), b: await endAnchor(sb), off: [at[0] - v.at[0], at[1] - v.at[1]], ...(denom ? { denom } : {}) };
      applyLook(dm, look);
      made.push(dm);
      if (chainOf.has(spec)) {
        // a chain's links go on one row once they are all placed (the row furthest out of theirs)
        const n = chainOf.get(spec);
        if (!chainMade.has(n)) chainMade.set(n, []);
        chainMade.get(n).push({ dm, side, v, lay: { kind: 'linear', orient, a: sa.q, b: sb.q, at, text } });
      } else clear.push(...dimBoxes(layoutDim({ kind: 'linear', orient, a: sa.q, b: sb.q, at, text })));
     } catch (e) {
      notAdded.push({ index: i, why: e.message || String(e) });
     }
    }
    if (!made.length) fail(notAdded.map((x) => x.why).join('; '));
    for (const links of chainMade.values()) {
      const k = links[0].lay.orient === 'v' ? 0 : 1;
      const out = ['below', 'right'].includes(links[0].side) ? 1 : -1;
      const row = out > 0 ? Math.max(...links.map((l) => l.lay.at[k])) : Math.min(...links.map((l) => l.lay.at[k]));
      for (const l of links) {
        if (l.lay.orient === 'aligned') continue;
        l.lay.at[k] = row;
        l.dm.off[k] = row - l.v.at[k];
        clear.push(...dimBoxes(layoutDim(l.lay)));
      }
    }
    await w.edit('Dimension', (d, s) => { s.dims.push(...made); }, { recompute: false });
    return { drawing: dw.name, sheet: si + 1, added: made.length, ...(notAdded.length ? { not_added: notAdded } : {}), ...(freeOrigins.length ? { origin_free: freeOrigins.map((dm) => w.sheet.dims.findIndex((x) => x.id === dm.id) + 1), origin_note: 'origin_free: the ordinate dimensions (their indexes, as list gives them) whose origin is a fixed point on the view, not a corner, edge, hole centre or centerline: it stays where it is when the design changes' } : {}), dimensions: describe() };
  }

  /**
   * The DRAWING workspace's shop-drawing sheets (0.88.0): read them as data, make them from the takeoff, crop and set up a
   * duct plan, add tables, number the pieces, check and export. The data changes are sheetops.js's, done inside the
   * workspace's edit(): one undo step each, and a refused call changes nothing (everything is checked before the edit).
   */
  async drawing_sheet(o = {}) {
    const ACTIONS = ['read', 'new_shop', 'add_sheet', 'set_title', 'plan_view', 'section', 'edit_view', 'crop', 'table', 'renumber', 'set_number', 'check', 'delete', 'export', 'read_spec', 'accept_spec', 'spec'];
    const action = o.action ?? 'read';
    if (!ACTIONS.includes(action)) fail(`action: one of ${ACTIONS.join(', ')}`);
    const app = this.app;
    await this.prepare({ design: false });
    const w = app.drawingWs;
    if (!w) fail('The drawing workspace is not loaded');
    const tw = app.takeoffWs;
    const tk = () => app.doc.data.takeoff || null;
    const given = (v) => v !== undefined && v !== null && v !== '';
    const text = (v, what) => { if (typeof v !== 'string') fail(`${what}: text`); return v.trim(); };
    const bool = (v, what) => { if (typeof v !== 'boolean') fail(`${what}: true or false`); return v; };
    const pair = (v, what, extra = '') => { if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) fail(`${what}: [x, y] in paper inches from the sheet's top-left corner, y down${extra}`); return v; };
    // a takeoff that is not all read yet means the pieces, numbers and checks are of the part read so far
    const tkNote = () => (tw?.job && tw.shown < tw.total
      ? { read_note: `${tw.shown} of ${tw.total} items of the takeoff are read${tw.player?.playing ? ' (it is still playing in: more are read every second)' : ''}: the plans, pieces, numbers and checks cover only those. The takeoff tool with {"action": "all"} reads the rest now.` } : {});
    const LOAD_IT = 'load one with the takeoff tool (action "load", then action "all" to read every item)';
    const NO_TAKEOFF = `The design has no takeoff: ${LOAD_IT}`;

    // ---- (0.90.0) the job's spec (Read Spec): read_spec reads the spec PDF - through the main process's gates, which hand
    // its bytes in with the call (the page never reads a path an AI names) - accept_spec takes what it found into the
    // takeoff's standards and every construction table (one undo step), spec says what the job holds
    if (action === 'read_spec' || action === 'accept_spec' || action === 'spec') {
      if (!tw?.job) fail(`${NO_TAKEOFF}: Read Spec keeps what is accepted in the takeoff's standards`);
      const line = (l) => ({ what: l.what, value: l.words, ...(l.from ? { page: l.from.page, page_label: l.from.label } : {}) });
      const rowsAfter = (plan) => plan.rows.map((r) => ({ system: r.system, ...Object.fromEntries(Object.entries(r.now).filter(([, v]) => v)) }));
      if (action === 'spec') {
        const std = ductStd(tw.job);
        return {
          spec_values: stdLines(std).map(line), ...(std?.file ? { file: std.file, read_on: std.at || '' } : {}),
          note: std ? 'What the job holds from its spec (Read Spec). A construction table placed from now on is filled from it; the Shop Drawing Check uses its gauge, flex and damper rules, TAKEOFF\'s checks its flex length and Lay Out Hangers its hanger spacing (where it is tighter than the shop\'s).' : 'The job holds no spec values yet: read_spec with the absolute path of the spec PDF reads them.',
        };
      }
      if (action === 'read_spec') {
        if (!(o.bytes instanceof Uint8Array)) fail('read_spec needs path: the absolute path of the spec PDF on this PC');
        const name = String(o.path || 'Spec.pdf').split(/[\\/]/).pop();
        const read = await readSpecBytes(o.bytes, { name });
        app._specRead = { file: { name, path: String(o.path || ''), bytes: o.bytes }, read, viaAi: true };
        const plan = planSpec(read, { job: tw.job, data: app.doc.data });
        const rows = plan.rows.map((r) => ({ system: r.system }));
        return {
          file: name, pages: read.pages,
          sections_read: read.sections.filter((x) => x.read).map((x) => `${x.no} ${x.title} (pages ${x.from}-${x.to})`.replace(/\s+\(/, ' (')),
          ...(read.sections.some((x) => !x.read) ? { sections_not_read: read.sections.filter((x) => !x.read).length } : {}),
          ...((read.scanned || []).length ? { pages_with_no_text: read.scanned.slice(0, 40) } : {}),
          ...((read.ocrd || []).length ? { pages_read_by_ocr: read.ocrd.slice(0, 40) } : {}),
          findings: plan.items.map((it) => ({
            id: it.id, kind: it.f.kind, what: findingWhat(it.f), value: it.words, to: it.to, ticked: it.on,
            ...(it.conflict ? { conflict: 'another finding gives this row a different value: tick one of them' } : {}),
            ...(it.same ? { already: 'the job has this already' } : {}), ...(it.why ? { left_out: it.why } : {}), ...(it.f.ocr ? { read_by_ocr: 'a scanned page, read by OCR: check it against the page before you accept it' } : {}),
            places: targetsFor(it.f, rows).map((t) => t.key), page: it.f.page, page_label: it.f.label, spec_words: String(it.f.text || '').slice(0, 300),
          })),
          ...(read.said.length ? { found_not_read: read.said.slice(0, 15).map((x) => ({ page: x.page, spec_words: x.text.slice(0, 240) })) } : {}),
          table_after: rowsAfter(plan), ...(plan.note?.text ? { note_under_table: plan.note.text } : {}), changes: plan.changes,
          next: 'accept_spec takes the findings ticked; findings [{id, on, to}] ticks or unticks one and says where it goes (to: one of its places: "row:<DUCT SYSTEM>", "sys:SA", "all", "job", or "" to leave it out); note: the words under the construction table. A conflict waits for you to tick one. To see a page, open the PDF with the almostpdf tool and look at it. Tell the person what you accept: these are the job\'s numbers.',
        };
      }
      const last = app._specRead;
      if (!last?.viaAi) fail('accept_spec takes what read_spec found: call read_spec with the absolute path of the spec PDF first');
      const choices = {};
      if (o.findings !== undefined) {
        if (!Array.isArray(o.findings)) fail('findings: a list [{id, on, to}] (the ids read_spec gave)');
        const rows = planSpec(last.read, { job: tw.job, data: app.doc.data }).rows.map((r) => ({ system: r.system }));
        for (const [i, x] of o.findings.entries()) {
          if (!x || typeof x !== 'object' || Array.isArray(x)) fail(`findings[${i}]: {id, on, to}`);
          const f = last.read.findings.find((y) => y.id === x.id);
          if (!f) fail(`findings[${i}].id: "${x.id}" is not one read_spec found (${last.read.findings.map((y) => y.id).join(', ') || 'it found none'})`);
          const c = {};
          if (x.on !== undefined) c.on = bool(x.on, `findings[${i}].on`);
          if (x.to !== undefined) {
            const keys = targetsFor(f, rows).map((t) => t.key);
            if (typeof x.to !== 'string' || !keys.includes(x.to)) fail(`findings[${i}].to: one of ${keys.map((k) => JSON.stringify(k)).join(', ')}`);
            c.to = x.to;
            if (c.on === undefined) c.on = !!x.to;
          }
          choices[f.id] = c;
        }
      }
      const note = o.note === undefined ? undefined : text(o.note, 'note');
      const r = await acceptSpec(app, last.read, { choices, note, file: last.file.name });
      if (r.nothing) fail('Nothing to accept: what is ticked is so in the job already, or nothing is ticked (findings [{id, on: true}] ticks one)');
      return {
        accepted: r.plan.items.filter((it) => it.on).map((it) => ({ id: it.id, what: findingWhat(it.f), value: it.words, to: it.to })),
        construction_tables: r.out.tables, cells_changed: r.out.cells, table_after: rowsAfter(r.plan), spec_values: stdLines(ductStd(tw.job)).map(line),
        note: `One undo step ("${r.label}"). A construction table placed from now on is filled from the job's spec values.`,
      };
    }

    // ---- the shop drawing from the takeoff
    if (action === 'new_shop') {
      const t = tk();
      if (!t?.job) fail(`${NO_TAKEOFF}, then call new_shop again`);
      if (tw?.job && tw.shown < tw.total) fail(`The takeoff is read ${tw.shown} of ${tw.total} items${tw.player?.playing ? ' and still playing in' : ''}: call the takeoff tool with {"action": "all"} first, so the sheets hold all of it, then new_shop`);
      const P = w.engine.planOfTakeoff();
      if (!P || !w.engine.planWhole()) fail('Nothing of the takeoff is built yet: call the takeoff tool with {"action": "all"} (it builds every item), then new_shop');
      const layout = o.layout ?? 'bottom';
      if (!Object.hasOwn(SHOP_SHEETS, layout)) fail(`layout: ${Object.keys(SHOP_SHEETS).map((k) => `"${k}" (${SHOP_SHEETS[k].label})`).join(' or ')}`);
      let scale = 1 / 48;
      if (o.scale !== undefined) { const s = shopScale(typeof o.scale === 'number' ? o.scale : text(o.scale, 'scale')); if (!s) fail(`scale: "${o.scale}" is not a scale the shop sheets are drawn at; one of ${SHOP_SCALE_WORDS.join(', ')}`); scale = s.value; }
      if (o.background !== undefined && !['sheet', 'back', 'none'].includes(o.background)) fail('background: "sheet" (the takeoff\'s own sheet), "back" (the background sheet) or "none"');
      const split = o.split === undefined ? true : bool(o.split, 'split');
      const str = (k) => (o[k] === undefined ? '' : text(o[k], k));
      const bg = o.background === 'none' ? 'none' : o.background === 'back' && t.backSheet?.asset ? 'back' : t.sheet?.asset ? 'sheet' : 'none';
      let dw;
      try {
        dw = await createShopDrawing(app, {
          sheet: layout, scale, bg: o.background, split, name: str('name'), project: str('project'), title: str('title'), code: str('job_number'),
          dwgNo: str('dwg_no'), drawn: str('drawn'), label: str('label') || 'DUCTWORK PLAN',
        });
      } catch (e) { fail(e.message || String(e)); }
      await w.refresh();
      const nos = drawingNumbers(dw, w.engine.shopOfTakeoff()?.pieces || []);
      return {
        drawing: drawingBrief(dw), scale: scaleWords(scale), scale_number: scale, background: bg, ...(o.background && o.background !== bg ? { background_note: `background "${o.background}" is not in the design, so the plans are drawn over "${bg}"` } : {}),
        sheets: dw.sheets.map((s, i) => ({ number: i + 1, id: s.id, name: s.name, views: s.views.length, pieces_numbered: Object.keys(nos[s.id] || {}).length })),
        note: `${dw.sheets.length} sheet${dw.sheets.length === 1 ? '' : 's'} at ${scaleWords(scale)}, one undo step. The DRAWING workspace shows sheet 1. read lists a sheet's views and pieces; crop changes what a plan shows; renumber numbers the pieces again.`,
        ...tkNote(),
      };
    }

    // ---- which drawing and sheet
    const list = app.doc.data.drawings || [];
    if (!list.length) fail(`The design has no drawing yet: new_shop makes the shop drawing from the takeoff (${LOAD_IT}, then new_shop); create_drawing makes a part's drawing`);
    let dw = w.drawing || list[0], named = -1;
    if (given(o.drawing)) ({ dw, named } = drawingByName(list, o.drawing));
    const sheetAt = (key) => {
      const k = typeof key === 'string' ? key.trim() : key;
      let i = dw.sheets.findIndex((s) => s.id === k);
      if (i < 0 && typeof k === 'string') i = dw.sheets.findIndex((s) => lc(s.name) === lc(k) || (s.title?.dwgNo && lc(s.title.dwgNo) === lc(k)));
      if (i >= 0) return i;
      const n = typeof k === 'number' ? k : /^\d+$/.test(String(k)) ? Number(k) : NaN;
      if (Number.isInteger(n) && n >= 1 && n <= dw.sheets.length) return n - 1;
      return fail(`sheet: "${key}" is not a sheet of ${dw.name} (${dw.sheets.map((s, j) => `${j + 1} ${s.id} "${s.name}"`).join(', ')})`);
    };
    let si = named >= 0 ? named : (w.drawingId === dw.id ? w.sheetIdx : 0);
    if (given(o.sheet)) si = sheetAt(o.sheet);
    if (action === 'export') {
      if (!given(o.format)) fail('format: pdf or dxf');
      if (!given(o.path)) fail('path: the absolute file path to write on this PC (C:\\...\\sheets.pdf)');
      const r = await this.export_drawing({ format: o.format, path: o.path, drawing: dw.id, sheet: given(o.sheet) ? si + 1 : undefined, overwrite: o.overwrite === true });
      return { ...r, ...tkNote() };
    }
    if (app.workspace !== 'drawing' || w.drawingId !== dw.id || w.sheetIdx !== si) await w.open(dw.id, si);
    await w.refresh();
    const sh = w.sheet;
    const sheetBrief = (s = sh) => ({ number: dw.sheets.indexOf(s) + 1, id: s.id, name: s.name });
    const P = () => w.engine.planOfTakeoff();
    const shop = () => w.engine.shopOfTakeoff();
    const numbersOf = (s = sh) => { const sp = shop(); return sp ? drawingNumbers(dw, sp.pieces)[s.id] || {} : {}; };
    const planViews = () => sh.views.filter((v) => v.type === 'plan');
    const viewOf = (key, { plan = true } = {}) => {
      let v = null;
      if (!given(key)) {
        const all = plan ? planViews() : sh.views;
        if (all.length === 1) v = all[0];
        else fail(all.length ? `view: which one? ${plan ? 'duct plans' : 'views'} of ${sh.name}: ${all.map((x) => `${x.id} "${x.label || ''}"`).join(', ')}` : `${sh.name} has no ${plan ? 'duct plan' : 'view'}${plan ? ': plan_view puts the takeoff in plan on it' : ''}`);
      } else {
        const k = typeof key === 'string' ? key.trim() : key;
        v = sh.views.find((x) => x.id === k) || (typeof k === 'string' ? sh.views.find((x) => lc(x.label || '') === lc(k)) || null : null);
        if (!v && Number.isInteger(k)) v = sh.views[k - 1] || null;
        if (!v) fail(`view: "${key}" is not a view of ${sh.name} (${sh.views.map((x) => `${x.id} "${x.label || ''}"`).join(', ') || 'it has none'}): read lists them`);
      }
      if (plan && v.type !== 'plan') fail(`view ${v.id} "${v.label || ''}" is a ${v.type} view: this is for duct plan views (type plan)`);
      return v;
    };
    const viewRow = (v) => viewRowOf(sh, v, w.viewData?.get(v.type === 'detail' ? v.parent : v.id));
    const dataOf = (v) => w.viewData?.get(v.id);
    const widthOf = (s, rec) => (Array.isArray(rec) ? [r3((rec[2] - rec[0]) * s), r3((rec[3] - rec[1]) * s)] : null);
    const nameOf = (id) => dw.sheets.find((s) => s.id === id)?.name || id;
    const brief = (n) => `${n} item${n === 1 ? '' : 's'}`;

    // ---- read
    if (action === 'read') {
      const LISTS = ['sheets', 'views', 'pieces', 'parts', 'labels', 'dims', 'drafts', 'notes', 'tables', 'clouds', 'refs'];
      if (o.lists !== undefined && (!Array.isArray(o.lists) || o.lists.some((x) => !LISTS.includes(x)))) fail(`lists: some of ${LISTS.join(', ')}`);
      const want = new Set(Array.isArray(o.lists) && o.lists.length ? o.lists : LISTS);
      const { offset, limit } = pageArgs(o.offset, o.limit);
      const counts = {}, next = {}, out = {};
      const add = (name, rows) => {
        counts[name] = rows.length;
        if (!want.has(name)) return;
        const pg = page(rows, offset, limit);
        out[name] = pg.items;
        if (pg.next !== null) next[name] = pg.next;
      };
      const model = w.sheetModel();
      const nos = numbersOf();
      const sp = shop();
      const allNos = sp ? drawingNumbers(dw, sp.pieces) : {};
      add('sheets', dw.sheets.map((s) => ({ ...sheetBrief(s), dwg_no: s.title?.dwgNo || dw.title?.dwgNo || '', title: titleOf(dw, s).title, views: s.views.length, pieces_numbered: Object.keys(allNos[s.id] || {}).length, open: s === sh })));
      add('views', sh.views.map(viewRow));
      const boxes = planViews().map((v) => dataOf(v)?.bbox).filter(Array.isArray);
      const here = sp ? sp.pieces.filter((p) => boxes.some((b) => piecesIn([p], b).length) && (!given(o.run) || p.run === o.run)) : [];
      add('pieces', here.map((p) => pieceRow(p, nos[p.id])));
      add('parts', (sp?.parts || []).filter((q) => boxes.some((b) => piecesIn([q], b).length)).map((q) => ({ key: q.key, kind: q.kind, words: (q.lines || []).join(' / '), at_plan: Array.isArray(q.at) ? q.at.map(r3) : null })));
      add('labels', planViews().flatMap((v) => {
        const over = v.plabels || {};
        const shown = (dataOf(v)?.labels || []).map((L) => ({ id: `pl~${v.id}~${L.id}`, view: v.id, kind: L.kind, text: labelText(L), piece: L.piece || null, at_plan: Array.isArray(L.c) ? L.c.map(r3) : null, state: labelState(over[L.id]) }));
        const hidden = Object.entries(over).filter(([, o]) => o?.hide).map(([k, o]) => ({ id: `pl~${v.id}~${k}`, view: v.id, kind: null, text: null, piece: null, at_plan: null, state: labelState(o) }));
        return [...shown, ...hidden];
      }));
      const flat = (t) => dimListText(t, partsToString); // (0.115.0 fix) the value and its tolerance (a fit's limits take the number's place)
      const dimText = new Map(model.dims.map((d) => [d.id, d.text]));
      add('dims', sh.dims.map((d) => annotDimRow(d, d.kind === 'spot' ? (flat(dimText.get(d.id) ?? '') || spotLines(d, d.a?.el).join(' / ')) : flat(dimText.get(d.id) ?? ''))));
      add('drafts', (sh.drafts || []).map(draftEcho));
      add('notes', sh.notes.map((n) => noteRow(n, flat(n.text ?? ''))));
      add('tables', model.tables.map((t) => ({ id: t.id, kind: sh.tables.find((x) => x.id === t.id)?.kind || 'parts', title: t.title || '', at_paper: [r3(t.x), r3(t.y)], size_paper: (() => { const z = tableSize(t); return [z.w, z.h]; })(), rows: t.rows?.length ?? 0 })));
      add('clouds', (sh.clouds || []).map(cloudRow));
      const job0 = tw?.job || null;
      add('refs', job0 ? planViews().flatMap((v) => { const d = dataOf(v); return d?.plan ? refRows(refCatalog({ job: job0, box: Array.isArray(d.bbox) ? d.bbox : null, backRefs: d.backRefs, coarse: d.detail === 'coarse' }), v.id) : []; }) : []);
      // what has no label yet, by category (Tag All Not Tagged tags these)
      const untaggedNow = (() => {
        const plan = sp ? tagAllPlan({ views: sh.views, viewData: w.viewData, shop: sp, repeat: repeatOf(dw), cats: TAG_CATS.map((c) => c.id) }) : [];
        return tagCounts(plan);
      })();
      if (sp && planViews().length) counts.untagged = untaggedNow;
      const P0 = P();
      return {
        drawing: drawingBrief(dw), sheet: sheetBrief(), paper_in: [dw.w, dw.h], counts, ...out,
        ...(dw.issues?.length ? { issued: dw.issues.map((x) => ({ rev: String(x.rev), date: x.date, desc: x.desc, by: x.by, sheets: (x.sheets || []).map(nameOf) })) } : {}),
        ...(Object.keys(next).length ? { next_offset: next } : {}),
        takeoff: P0 ? { items_read: tw?.job ? tw.shown : null, items: tw?.job ? tw.total : null } : null,
        note: P0 ? 'Names end in _paper (paper inches from the top-left corner, y down) or _plan (building inches, y up: the takeoff tool\'s inches). Pieces are the ones the sheet\'s duct plans show.' : 'The design has no takeoff, so the sheet has no duct plan data.',
        ...tkNote(),
      };
    }

    // ---- sheets and titles
    if (action === 'add_sheet') {
      const name = given(o.name) ? text(o.name, 'name') : '';
      if (name && dw.sheets.some((s) => lc(s.name) === lc(name))) fail(`${dw.name} has a sheet named "${name}" already: sheets are found by name, give another`);
      const title = given(o.title) ? text(o.title, 'title') : '', dwgNo = given(o.dwg_no) ? text(o.dwg_no, 'dwg_no') : '';
      let idx = -1;
      await w.edit('New sheet', (d) => { addSheetTo(d, { name, title, dwgNo }); idx = d.sheets.length - 1; }, { recompute: false });
      await w.setSheet(idx);
      return { drawing: drawingBrief(dw), sheet: sheetBrief(dw.sheets[idx]), sheets: dw.sheets.length, note: `A new empty sheet, shown now (one undo step). plan_view puts the takeoff in plan on it; table adds a table.`, ...tkNote() };
    }
    if (action === 'set_title') {
      const person = personFieldsRefusal(Object.keys(o).filter((k) => o[k] !== undefined), `set_title sets ${Object.keys(TITLE_FIELDS).join(', ')} and name`);
      if (person) fail(person);
      const fields = {};
      for (const k of Object.keys(TITLE_FIELDS)) if (o[k] !== undefined) fields[k] = text(o[k], k);
      const name = given(o.name) ? text(o.name, 'name') : null;
      if (!Object.keys(fields).length && name === null) fail(`give at least one of ${Object.keys(TITLE_FIELDS).join(', ')}, name`);
      if (name !== null) {
        if (!name) fail('name: the sheet\'s name (not empty)');
        if (dw.sheets.some((s) => s !== sh && lc(s.name) === lc(name))) fail(`${dw.name} has another sheet named "${name}": sheets are found by name, give another`);
      }
      const trial = JSON.parse(JSON.stringify({ title: dw.title, sheet: sh.title ?? null }));
      const probeDw = { shop: dw.shop, title: trial.title }, probeSh = { title: trial.sheet || undefined };
      const changed = setTitleFields(probeDw, probeSh, fields);
      if (name !== null && name !== sh.name) changed.push('name');
      if (!changed.length) return { changed: false, sheet: sheetBrief(), title: titleOf(dw, sh), note: 'The sheet says that already; nothing was changed.' };
      await w.edit('Title block', (d, s) => { setTitleFields(d, s, fields); if (name !== null) s.name = name; }, { recompute: false });
      return { changed: true, set: changed, sheet: sheetBrief(), title: titleOf(dw, sh), note: dw.shop ? 'The drawing title and number are this sheet\'s own; the job title, job number, drawn by and date are every sheet\'s.' : 'One undo step.' };
    }

    // ---- the takeoff in plan
    if (action === 'plan_view') {
      const t = tk(), P0 = P();
      if (!P0) fail(`${NO_TAKEOFF}, then plan_view`);
      const W = w.engine.planWhole();
      if (!W) fail('Nothing of the takeoff is built yet: call the takeoff tool with {"action": "all"} (it builds every item), then plan_view');
      let scale = null;
      if (o.scale !== undefined) { scale = shopScale(typeof o.scale === 'number' ? o.scale : text(o.scale, 'scale')); if (!scale) fail(`scale: "${o.scale}" is not a scale the duct plans are drawn at; one of ${SHOP_SCALE_WORDS.join(', ')}`); }
      const view = planViewRecord({ dw, sheet: sh, whole: W.whole, hasSheet: !!t?.sheet?.asset, scale: scale?.value ?? null, label: given(o.label) ? text(o.label, 'label') || 'DUCTWORK PLAN' : 'DUCTWORK PLAN' });
      const area = areaOf(dw, sh);
      const at = o.at_paper !== undefined ? pair(o.at_paper, 'at_paper') : planAt(area);
      if (at[0] < 0 || at[1] < 0 || at[0] > dw.w || at[1] > dw.h) fail(`at_paper [${at.join(', ')}] is off the ${dw.w} x ${dw.h} in paper (the drawing area runs from ${r3(area.x)}, ${r3(area.y)} to ${r3(area.x + area.w)}, ${r3(area.y + area.h)})`);
      let shows = W.whole;
      if (o.box_plan !== undefined) {
        const c = checkBox(o.box_plan, view.scale);
        if (c.why) fail(c.why);
        if (!holdsDuct(c.box, shop()?.pieces, itemBoxes(P0.items))) fail(`box_plan [${c.box.join(', ')}] holds no duct: the duct lies within ${W.ext.map(r3).join(', ')} (plan inches)`);
        applyCrop(view, cropRecord(c.box, at));
        shows = c.box;
      } else placePlanView(view, at, [(W.whole[0] + W.whole[2]) / 2, (W.whole[1] + W.whole[3]) / 2]);
      const size = widthOf(view.scale, shows);
      const fits = size[0] <= area.w - 2 * PLAN_MARGIN.side + 1e-6 && size[1] <= area.h - PLAN_MARGIN.side - PLAN_MARGIN.label + 1e-6;
      await w.edit('Duct plan view', (d, s) => { s.views.push(view); });
      return {
        sheet: sheetBrief(), view: viewRow(view), size_paper: size, fits_drawing_area: fits,
        note: `The takeoff in plan at ${scaleWords(view.scale)}, one undo step${fits ? '' : `; it is bigger than the drawing area at this scale (${r3(area.w)} x ${r3(area.h)} in): crop it, or edit_view with a smaller scale`}. ${o.box_plan === undefined ? 'It shows the whole takeoff; crop shows part of it.' : ''}`.trim(),
        ...tkNote(),
      };
    }
    // ---- (0.92.0) a section through the takeoff, cut along a line on a duct plan
    if (action === 'section') {
      const P0 = P();
      if (!P0) fail(`${NO_TAKEOFF}, then plan_view, then section`);
      const pv = viewOf(o.view);
      const X = w.xfs.get(pv.id);
      if (!X || !dataOf(pv)?.plan) fail(`${pv.label || pv.id} has not been drawn (${dataOf(pv)?.error || 'no geometry'}): fix that first`);
      if (o.depth_in !== undefined && !(typeof o.depth_in === 'number' && Number.isFinite(o.depth_in))) fail(`depth_in: inches past the cut line the section looks, ${SECTION_DEPTH_MIN} to ${SECTION_DEPTH_MAX}`);
      if (o.look !== undefined && typeof o.look !== 'string') fail('look: "north", "south", "east", "west", "left" or "right"');
      let letter = nextLetter(dw);
      if (o.letter !== undefined) {
        letter = text(o.letter, 'letter').toUpperCase();
        if (!/^[A-Z]{1,2}\d{0,2}$/.test(letter)) fail('letter: one or two letters (A, B, AA), as a section is called');
        if (dw.sheets.some((s) => s.views.some((x) => (x.section?.letter || x.detail?.letter || x.cut?.letter) === letter))) fail(`letter: ${letter} is another section's or detail's of ${dw.name}; leave letter out for the next free one (${nextLetter(dw)})`);
      }
      const c = sectionCut({ a: o.a_plan, b: o.b_plan, look: o.look ?? 'left', depth: o.depth_in ?? SECTION_DEPTH, letter });
      if (c.why) fail(c.why);
      let scale = pv.scale > 0 ? pv.scale : 1 / 48;
      if (o.scale !== undefined) { const sc = shopScale(typeof o.scale === 'number' ? o.scale : text(o.scale, 'scale')); if (!sc) fail(`scale: "${o.scale}" is not a scale the shop sheets are drawn at; one of ${SHOP_SCALE_WORDS.join(', ')}`); scale = sc.value; }
      if (o.hangers !== undefined && o.hangers !== 'on' && o.hangers !== 'off') fail('hangers: "on" (the takeoff\'s hangers in the section: rods up to the structure, a trapeze under its duct) or "off"');
      const labels = o.labels === undefined ? true : bool(o.labels, 'labels');
      const view = { id: did('v'), type: 'ductsection', parent: pv.id, cut: c.cut, at: [0, 0], scale, label: given(o.label) ? text(o.label, 'label') : `SECTION ${letter}-${letter}`, ...(o.hangers === 'off' ? { hangers: false } : {}), ...(labels ? {} : { labels: false }) };
      const data = await w.engine.compute(dw, sh, view);
      if (data?.error) fail(data.error);
      const bb = data.bbox, size = [r3((bb[2] - bb[0]) * scale), r3((bb[3] - bb[1]) * scale)];
      const area = areaOf(dw, sh);
      let at, placed;
      if (o.at_paper !== undefined) {
        at = pair(o.at_paper, 'at_paper', ' (the section\'s middle)');
        if (at[0] < 0 || at[1] < 0 || at[0] > dw.w || at[1] > dw.h) fail(`at_paper [${at.join(', ')}] is off the ${dw.w} x ${dw.h} in paper`);
        placed = 'where you said';
      } else {
        const rects = [...sh.views.map((x) => w.viewRect(x)), ...w.sheetModel().tables.map((x) => { const z = tableSize(x); return [x.x, x.y, x.x + z.w, x.y + z.h]; })];
        const spot = freeSpot(area, { w: size[0], h: size[1] + 0.6 }, rects);
        at = [r3(spot.at[0] + size[0] / 2), r3(spot.at[1] + size[1] / 2)];
        placed = spot.free ? 'in a free spot of the drawing area' : 'in the top right corner of the drawing area: nothing there is clear, so it sits over what is there (at_paper puts it elsewhere; undo takes it back)';
      }
      view.at = at;
      await w.edit('Section View', (d, s2) => { s2.views.push(view); });
      const fits = size[0] <= area.w + 1e-6 && size[1] <= area.h + 1e-6;
      const row = viewRow(view);
      return {
        sheet: sheetBrief(), view: row, size_paper: size, fits_drawing_area: fits, placed,
        note: `${row.cuts?.length ? `It cuts ${row.cuts.length} duct${row.cuts.length === 1 ? '' : 's'} (cuts: their sizes, tops and bottoms). ` : 'The line cuts no duct: the section shows what stands behind it (to depth_in) as it is seen. '}One undo step. Its cut line and letter are on the duct plan, the arrows the way it looks; edit_view (view: its id) changes depth_in, look_other_way, scale, hangers, labels and letter.`,
        ...tkNote(),
      };
    }
    if (action === 'edit_view') {
      // (0.92.0) a duct section's own settings
      const v0 = viewOf(o.view, { plan: false });
      if (v0.type === 'ductsection') {
        const spec = {};
        if (o.depth_in !== undefined) { if (!(typeof o.depth_in === 'number' && o.depth_in >= SECTION_DEPTH_MIN && o.depth_in <= SECTION_DEPTH_MAX)) fail(`depth_in: ${SECTION_DEPTH_MIN} to ${SECTION_DEPTH_MAX} inches past the cut line`); spec.depth = o.depth_in; }
        if (o.look_other_way !== undefined) spec.flip = bool(o.look_other_way, 'look_other_way');
        if (o.hangers !== undefined) { if (o.hangers !== 'on' && o.hangers !== 'off') fail('hangers: "on" or "off" (a section has no rod lengths)'); spec.hangers = o.hangers === 'on'; }
        if (o.labels !== undefined) spec.labels = bool(o.labels, 'labels');
        if (o.scale !== undefined) { const sc = shopScale(typeof o.scale === 'number' ? o.scale : text(o.scale, 'scale')); if (!sc) fail(`scale: "${o.scale}" is not a scale the shop sheets are drawn at; one of ${SHOP_SCALE_WORDS.join(', ')}`); spec.scale = sc.value; }
        if (o.letter !== undefined) {
          const L = text(o.letter, 'letter').toUpperCase();
          if (!/^[A-Z]{1,2}\d{0,2}$/.test(L)) fail('letter: one or two letters (A, B, AA)');
          if (L !== v0.cut.letter && dw.sheets.some((s) => s.views.some((x) => (x.section?.letter || x.detail?.letter || x.cut?.letter) === L))) fail(`letter: ${L} is another section's or detail's of ${dw.name}`);
          spec.letter = L;
        }
        const other = ['detail', 'background', 'groups', 'match_lines', 'show_hidden_labels'].filter((k) => o[k] !== undefined);
        if (other.length) fail(`${other.join(', ')}: a duct plan's; a section view takes depth_in, look_other_way, scale, hangers, labels, letter`);
        if (!Object.keys(spec).length) fail('give at least one of depth_in, look_other_way, scale, hangers ("on" / "off"), labels, letter');
        const probe = JSON.parse(JSON.stringify(v0));
        sectionEdit(probe, spec);
        if (JSON.stringify(probe) === JSON.stringify(v0)) return { changed: false, sheet: sheetBrief(), view: viewRow(v0), note: 'The view is set that way already; nothing was changed.' };
        await w.edit('Edit view', () => { sectionEdit(v0, spec); });
        return { changed: true, sheet: sheetBrief(), view: viewRow(v0), note: `One undo step.${spec.flip ? ' It looks the other way now: its arrows on the plan turned with it.' : ''}`, ...tkNote() };
      }
      const v = viewOf(o.view);
      const t = tk();
      const spec = {};
      if (o.detail !== undefined) { if (!DETAIL_LEVELS.some((L) => L.value === o.detail)) fail('detail: "coarse" (single line), "medium" (double line) or "fine" (double line with the liner)'); spec.detail = o.detail; }
      if (o.background !== undefined) {
        if (!['sheet', 'back', 'none'].includes(o.background)) fail('background: "sheet" (the takeoff\'s own sheet), "back" (the background sheet) or "none"');
        if (o.background === 'sheet' && !t?.sheet?.asset) fail('background "sheet": the takeoff has no sheet under it (the takeoff tool, action "sheet", puts a PDF page under it), so the plan can only be over "none"');
        if (o.background === 'back' && !t?.backSheet?.asset) fail('background "back": the takeoff has no background sheet; the person opens one in TAKEOFF (SHEETS > Open Background Sheet)');
        spec.bg = o.background;
      }
      if (o.groups !== undefined) {
        const all = BACK_GROUPS.map(([g]) => g);
        if (!Array.isArray(o.groups) || o.groups.some((g) => !all.includes(g))) fail(`groups: some of ${all.join(', ')}`);
        const bgNow = spec.bg ?? (v.bg === 'none' ? 'none' : v.bg === 'back' ? 'back' : 'sheet');
        const arch = o.groups.filter((g) => ARCH_ONLY.has(g));
        if (arch.length && bgNow !== 'back') fail(`groups: ${arch.join(', ')} come only from an architect's background sheet (background "back")`);
        spec.groups = [...new Set(o.groups)];
      }
      if (o.match_lines !== undefined) {
        bool(o.match_lines, 'match_lines');
        if (!(Array.isArray(v.match) && v.match.length)) fail(`${v.label || v.id} has no match lines (a shop drawing split into several sheets has them)`);
        spec.matchLines = o.match_lines;
      }
      if (o.labels !== undefined) spec.labels = bool(o.labels, 'labels');
      if (o.show_hidden_labels !== undefined) { if (bool(o.show_hidden_labels, 'show_hidden_labels')) spec.unhide = true; }
      if (o.scale !== undefined) { const s = shopScale(typeof o.scale === 'number' ? o.scale : text(o.scale, 'scale')); if (!s) fail(`scale: "${o.scale}" is not a scale the duct plans are drawn at; one of ${SHOP_SCALE_WORDS.join(', ')}`); spec.scale = s.value; }
      // (0.91.0) the takeoff's hangers on the plan: not shown, shown, shown with their rod lengths
      if (o.hangers !== undefined) {
        if (!['off', 'on', 'lengths'].includes(o.hangers)) fail('hangers: "off", "on" (each hanger drawn: a trapeze across its duct, a band, the rods) or "lengths" (with each rod\'s length)');
        if (o.hangers !== 'off' && !P()?.job?.hangers) fail('hangers: the takeoff has no hangers laid out yet: the takeoff tool, action "layout_hangers" (TAKEOFF > MODIFY > HANGERS > Lay Out Hangers)');
        spec.hangers = o.hangers;
      }
      if (!Object.keys(spec).length) fail('give at least one of detail, background, groups, match_lines, labels, show_hidden_labels, scale, hangers');
      const KEYS = ['detailLevel', 'bg', 'bgGroups', 'matchOff', 'labels', 'plabels', 'scale', 'hangers'];
      const probe = JSON.parse(JSON.stringify(v));
      applyPlanEdit(probe, spec);
      if (KEYS.every((k) => JSON.stringify(probe[k]) === JSON.stringify(v[k]))) return { changed: false, sheet: sheetBrief(), view: viewRow(v), note: 'The view is set that way already; nothing was changed.' };
      await w.edit('Edit view', () => { applyPlanEdit(v, spec); });
      return { changed: true, sheet: sheetBrief(), view: viewRow(v), note: `One undo step.${spec.scale ? ` The plan's middle stays where it is on the paper; its size is now ${widthOf(v.scale, dataOf(v)?.bbox)?.join(' x ')} in.` : ''}`, ...tkNote() };
    }
    if (action === 'crop') {
      const P0 = P();
      if (!P0) fail(`${NO_TAKEOFF}, then crop`);
      const v = viewOf(o.view);
      if (o.whole !== undefined) bool(o.whole, 'whole');
      if (o.whole && o.box_plan !== undefined) fail('crop: box_plan or whole: true, not both');
      if (!o.whole && o.box_plan === undefined) fail('crop: box_plan [x0, y0, x1, y1] (building inches, y up; whole_plan in read shows the job\'s extent), or whole: true to show the whole takeoff');
      const sp = shop();
      const before = sp ? drawingNumbers(dw, sp.pieces) : {};
      const withCrop = (crop) => ({ sheets: dw.sheets.map((s) => (s !== sh ? s : { ...s, views: s.views.map((x) => { if (x !== v) return x; const y = { ...x }; if (crop) y.crop = crop; else delete y.crop; return y; }) })) });
      const numbering = (crop) => {
        if (!sp) return {};
        const ch = numberChange(before, drawingNumbers(withCrop(crop), sp.pieces));
        return ch.length ? {
          numbering: ch.map((c) => ({ sheet: nameOf(c.sheet), joined: c.joined.length, left: c.left.length, ...(c.joined.length ? { joined_ids: c.joined.slice(0, 10) } : {}), ...(c.left.length ? { left_ids: c.left.slice(0, 10) } : {}) })),
          renumber_hint: 'The crop changes which pieces each sheet numbers. action "renumber" numbers them 1, 2, 3... in air-flow order again (all: true for every sheet).',
        } : { numbering: [], renumber_hint: 'No piece changes sheet.' };
      };
      if (o.whole) {
        if (!v.crop) return { changed: false, sheet: sheetBrief(), view: viewRow(v), note: 'The view shows the whole takeoff already; nothing was changed.' };
        const n = numbering(null);
        await w.edit('Show the whole takeoff', () => { clearCrop(v); });
        return { changed: true, sheet: sheetBrief(), view: viewRow(v), ...n, note: 'The view shows the whole takeoff again (its match lines are gone), one undo step.', ...tkNote() };
      }
      const scale = v.scale > 0 ? v.scale : 1 / 48;
      const c = checkBox(o.box_plan, scale);
      if (c.why) fail(c.why);
      const W = w.engine.planWhole();
      if (!holdsDuct(c.box, sp?.pieces, itemBoxes(P0.items))) fail(`box_plan [${c.box.join(', ')}] holds no duct, so the view would be empty${W ? `: the duct lies within ${W.ext.map(r3).join(', ')} (plan inches)` : ''}. Pick a box over the duct`);
      const X = w.xfs.get(v.id);
      if (!X) fail(`${v.label || v.id} has not been drawn (${dataOf(v)?.error || 'no geometry'}): fix that first`);
      const rec = cropOfBox(X, c.box);
      if (JSON.stringify(v.crop) === JSON.stringify(rec.crop) && JSON.stringify(v.at.map(r3)) === JSON.stringify(rec.at.map(r3))) return { changed: false, sheet: sheetBrief(), view: viewRow(v), note: 'The view is cropped to that box already; nothing was changed.' };
      const inside = piecesIn(sp?.pieces, c.box);
      const n = numbering(rec.crop);
      await w.edit('Crop duct plan', () => { applyCrop(v, rec); });
      const size = widthOf(scale, rec.crop);
      return {
        changed: true, sheet: sheetBrief(), view: viewRow(v), size_paper: size,
        pieces_inside: { count: inside.length, made_in_shop: inside.filter((p) => p.fab).length, ids: inside.slice(0, 25).map((p) => p.id), ...(inside.length > 25 ? { more: inside.length - 25 } : {}) },
        ...n, note: 'The plan stays where it is on the paper and shows only the box, one undo step.', ...tkNote(),
      };
    }

    // ---- tables
    if (action === 'table') {
      if (!TABLE_KINDS.includes(o.kind)) fail(`kind: one of ${TABLE_KINDS.join(', ')}`);
      const kind = o.kind;
      const P0 = P();
      const have = sh.tables.find((x) => x.kind === kind);
      if (have) fail(`${sh.name} has a ${tableWords(kind)} already (${have.id}): the sheet holds one. delete it first (action "delete", ids ["${have.id}"]) to make it again, or leave it`);
      if (kind === 'changes' && !P0) fail(`The changes table reads the design's takeoff: ${LOAD_IT}`);
      if (kind === 'pieces' && !Object.keys(numbersOf()).length) fail(`${sh.name} has no numbered pieces: it needs a duct plan of the takeoff with its labels on (plan_view; edit_view labels: true), and a crop that holds some duct`);
      // (0.91.0) the hanger schedule: the takeoff's hangers, laid out first
      const HG = kind === 'hangers' ? w.engine.hangersOfTakeoff() : null;
      if (kind === 'hangers' && !HG) fail(`The hanger schedule lists the takeoff's hangers, and none are laid out yet: ${P0 ? 'the takeoff tool, action "layout_hangers" (TAKEOFF > MODIFY > HANGERS > Lay Out Hangers), lays them out' : LOAD_IT}`);
      if (o.note !== undefined && kind !== 'construction') fail('note: only the construction table has a note under it');
      const rec = tableRecord(kind, { job: P0?.job || null, rows: o.rows, fromSpec: o.from_spec === true, title: given(o.title) ? text(o.title, 'title') : undefined, note: o.note, perColumn: o.per_column });
      if (rec.why) fail(rec.why);
      const t = rec.table;
      const c = kind === 'changes' ? changesOf(w) : null;
      const size = shopTableSize(t, { style: dw.style, shop: shop(), nos: numbersOf(), changes: c ? { read: c.read, rows: changesTable(c.out.rows) } : null, hangers: HG });
      let at, placed;
      if (o.at_paper !== undefined) {
        at = pair(o.at_paper, 'at_paper');
        if (at[0] < 0 || at[1] < 0 || at[0] + size.w > dw.w + 1e-6 || at[1] + size.h > dw.h + 1e-6) fail(`at_paper [${at.join(', ')}] would put the ${size.w} x ${size.h} in ${tableWords(kind)} off the ${dw.w} x ${dw.h} in paper: its top-left corner goes at x up to ${r3(dw.w - size.w)} and y up to ${r3(dw.h - size.h)}`);
        placed = 'where you said';
      } else {
        const rects = [...sh.views.map((v) => w.viewRect(v)), ...w.sheetModel().tables.map((x) => { const z = tableSize(x); return [x.x, x.y, x.x + z.w, x.y + z.h]; })];
        const spot = freeSpot(areaOf(dw, sh), size, rects);
        at = spot.at;
        placed = spot.free ? 'in a free spot of the drawing area' : 'in the top right corner of the drawing area: nothing there is clear of the plan, so it sits over it (at_paper puts it elsewhere; undo takes it back)';
      }
      await w.edit(tableWords(kind).replace(/^./, (ch) => ch.toUpperCase()), (d, s) => { addTable(s, t, at); }, { recompute: false });
      return {
        sheet: sheetBrief(), table: { id: t.id, kind, title: t.title, at_paper: at.map(r3), size_paper: [size.w, size.h], ...(kind === 'construction' ? { rows: t.rows.length } : {}), ...(kind === 'hangers' ? { rows: HG.schedule.rows.length, hangers: HG.parts.filter((x) => !x.off).length } : {}) }, placed,
        note: `${kind === 'hangers' ? 'A row a size and kind of hanger, with its rod, its trapeze, band or strap and its spacing, SMACNA\'s notes under it; it follows the takeoff\'s hangers as they change. ' : ''}${kind === 'construction' ? (ductStd(P0?.job)?.rows ? 'A row a duct system, filled from the job\'s spec values (Read Spec, read_spec / accept_spec); what the spec did not give is SMACNA\'s pressure and seal class, leakage and test left blank. ' : 'A row a duct system; the pressure and seal classes are SMACNA\'s. The leakage classes and test pressure are the specification\'s: read_spec reads the job\'s spec PDF for them (accept_spec puts them in), or the person types them (Edit on the table), or you were given them (rows with from_spec: true). ') : ''}One undo step.`,
        ...tkNote(),
      };
    }

    // ---- numbers
    if (action === 'renumber') {
      const sp = shop();
      if (!sp) fail(`${NO_TAKEOFF}, then renumber`);
      const withPlans = sheetBoxes(dw).filter((s) => s.boxes.length);
      if (!withPlans.length) fail('No sheet of this drawing has a duct plan with labels on: plan_view puts one on a sheet, edit_view labels: true turns the labels on');
      const all = o.all === undefined ? false : bool(o.all, 'all');
      if (!all && !withPlans.some((s) => s.id === sh.id)) fail(`${sh.name} has no duct plan with its labels on: pass all: true to number every sheet that has one (${withPlans.map((s) => nameOf(s.id)).join(', ')}), or pick one of those with sheet`);
      let done = [];
      await w.edit('Renumber pieces', (d, s) => { done = renumber(d, s, sp.pieces, { all }); });
      return {
        renumbered: done.map((x) => ({ sheet: nameOf(x.sheet), sheet_id: x.sheet, pieces: x.count })),
        note: 'Every piece is numbered again from 1 in the order the air goes, on each sheet, one undo step. Pieces already sent to AlmostCAM keep their old numbers there until the takeoff is sent again.',
        ...tkNote(),
      };
    }
    if (action === 'set_number') {
      const sp = shop();
      if (!sp) fail(`${NO_TAKEOFF}, then set_number`);
      if (!given(o.piece)) fail('piece: the piece id read gives (like "run1@0")');
      const piece = text(String(o.piece), 'piece');
      if (!given(o.number)) fail('number: the piece\'s new number (1, 2... or a few characters)');
      const num = String(o.number).trim();
      if (!num || num.length > 8) fail('number: 1 to 8 characters (a number, or letters like 5A)');
      const nos = numbersOf();
      if (!(piece in nos)) fail(sp.pieces.some((p) => p.id === piece)
        ? `piece "${piece}" is not numbered on ${sh.name}: it is outside the crops of its duct plans, left out of the shop or not made in the shop. read lists the pieces this sheet numbers`
        : `piece "${piece}" is not in the takeoff: read lists the sheet's pieces with their ids`);
      const taken = numberTaken(nos, piece, numberValue(num));
      if (taken && o.allow_duplicate !== true) fail(`number ${num} is piece ${taken} on ${sh.name} already: give another number, or allow_duplicate: true when two pieces really share it`);
      await w.edit('Piece number', (d, s) => { setPieceNumber(s, nos, piece, num); });
      return { sheet: sheetBrief(), piece, number: numberValue(num), was: nos[piece] ?? null, ...(taken ? { duplicate_of: taken } : {}), note: 'One undo step. Renumber numbers the sheet in order again.', ...tkNote() };
    }

    // ---- the Shop Drawing Check
    if (action === 'check') {
      if (!P()) fail(`The check reads the design's takeoff: ${LOAD_IT}, then check`);
      const sig = `${dw.id}|${w.check.signature()}|${JSON.stringify(dw.sheets.map((s) => [s.pieceNos || null, s.pieceTop ?? null]))}`;
      if (this._sheetCheck?.sig !== sig) this._sheetCheck = { sig, out: await w.check.gather() };
      const out = this._sheetCheck.out;
      if (!out) fail('The check could not run: the drawing has no takeoff to check');
      const sheetId = given(o.sheet) ? dw.sheets[si].id : null;
      const { offset, limit } = pageArgs(o.offset, o.limit);
      const rows = problemRows(out, { sheetId, names: out.names, offset, limit });
      return {
        drawing: drawingBrief(dw), ...(sheetId ? { sheet: sheetBrief(dw.sheets[si]) } : {}), ...rows, passed: (out.passed || []).map((x) => x.text),
        note: 'The check only reports. Fixes: a number is renumber / set_number, a label overlap or hidden number is edit_view / the person moving the label, an open end or a damper is the takeoff tool (edit), a size or height is the takeoff tool.',
        ...tkNote(),
      };
    }

    // ---- delete
    if (action === 'delete') {
      if (o.remove_sheet !== undefined) bool(o.remove_sheet, 'remove_sheet');
      if (o.remove_sheet) {
        if (o.ids !== undefined) fail('delete: remove_sheet and ids are two calls');
        if (dw.sheets.length < 2) fail(`${dw.name} has one sheet: a drawing keeps at least one`);
        const n = sheetCount(sh);
        if (n) fail(`${sh.name} has ${brief(n)} on it: deleting a sheet with content is the person's (right-click its tab > Delete Sheet asks first). Delete the items with ids if you want it emptied, or leave it`);
        const gone = sheetBrief();
        await w.edit('Delete sheet', (d) => { w.sheetIdx = deleteSheetAt(d, si, w.sheetIdx); });
        w.sel.clear();
        w.renderSheetBar();
        await w.refresh();
        return { removed: gone, sheets: dw.sheets.length, note: 'The empty sheet is gone (one undo step).' };
      }
      if (!Array.isArray(o.ids) || !o.ids.length) fail('ids: the item ids read gives (views, dims, notes, tables, drafts, clouds, duct labels "pl~...") - or remove_sheet: true for an empty sheet');
      const ids = [...new Set(o.ids.map(String))];
      for (const id of ids) {
        const it = w.item(id);
        if (!it) fail(`ids: "${id}" is not an item of ${sh.name} (read lists the ids; a duct label's is pl~<view>~<label>)`);
      }
      const plan = deletionOf(sh, ids, (id) => w.item(id));
      if (plan.pins.length) fail(`${plan.pins.map((d) => d.id).join(', ')} ${plan.pins.length === 1 ? 'is' : 'are'} pinned drafting: the person unpins it first (UP in the DRAWING workspace)`);
      const viewIds = [...ids.filter((id) => w.item(id)?.kind === 'view'), ...plan.deps.map((d) => d.id)];
      const attached = attachedTo(sh, viewIds, plan.ids);
      if ((plan.deps.length || attached.length) && o.with_dependents !== true) {
        fail(`Others depend on ${viewIds.length === 1 ? 'that view' : 'those views'}: ${[...plan.deps.map((d) => `${d.id} (${d.type} view "${d.label || ''}")`), ...attached.map((x) => `${x.id} (${x.kind})`)].join(', ')}. Delete those first, or pass with_dependents: true to delete them with it`);
      }
      const keys = ['views', 'dims', 'balloons', 'notes', 'tables', 'marks', 'clouds', 'drafts'];
      const count = () => Object.fromEntries(keys.map((k) => [k, (sh[k] || []).length]));
      const had = count();
      await w.edit('Delete', (d, s) => { applyDeletion(s, plan); });
      w.sel.clear();
      const now = count();
      const removed = Object.fromEntries(keys.filter((k) => had[k] !== now[k]).map((k) => [k, had[k] - now[k]]));
      return {
        sheet: sheetBrief(), removed, ...(plan.hide.length ? { hidden_labels: plan.hide.map((x) => `pl~${x.obj.id}~${x.labelId}`) } : {}),
        note: `One undo step.${plan.hide.length ? ' A duct label deleted is hidden (the takeoff still has what it names); edit_view with show_hidden_labels: true brings it back.' : ''}`,
        ...tkNote(),
      };
    }
    return fail(`action: one of ${ACTIONS.join(', ')}`);
  }

  /**
   * Writing and drafting on the DRAWING workspace's shop-drawing sheets (0.88.0): duct labels, tags, spot elevations,
   * plan dimensions, notes, alignment, drafting, revision clouds and issuing the set. The data parts are annotops.js's and
   * issuecmds.js's (the commands call them too), done inside the workspace's edit(): one undo step each, and a refused call
   * changes nothing (everything is checked before the edit). It never drives the mouse tools.
   */
  async drawing_annotate(o = {}) {
    const ACTIONS = ['label', 'tag', 'tag_all', 'spot', 'dim', 'quick_dim', 'note', 'align', 'draft', 'cloud', 'cloud_changes', 'issue_preview', 'issue'];
    const action = o.action;
    if (!ACTIONS.includes(action)) fail(`action: one of ${ACTIONS.join(', ')}`);
    const app = this.app;
    await this.prepare({ design: false });
    const w = app.drawingWs;
    if (!w) fail('The drawing workspace is not loaded');
    const tw = app.takeoffWs;
    const given = (v) => v !== undefined && v !== null && v !== '';
    const text = (v, what) => { if (typeof v !== 'string') fail(`${what}: text`); return v.trim(); };
    const bool = (v, what) => { if (typeof v !== 'boolean') fail(`${what}: true or false`); return v; };
    const num = (v, what, extra = '') => { if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${what}: a number${extra}`); return v; };
    const pair = (v, what, extra = '') => { if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) fail(`${what}: [x, y]${extra}`); return v; };
    const PAPER_XY = ' in paper inches from the sheet\'s top-left corner, y down';
    const PLAN_XY = ' in building inches, y up (the takeoff tool\'s inches)';
    const LOAD_IT = 'load one with the takeoff tool (action "load", then action "all" to read every item)';
    const tkNote = () => (tw?.job && tw.shown < tw.total
      ? { read_note: `${tw.shown} of ${tw.total} items of the takeoff are read${tw.player?.playing ? ' (it is still playing in: more are read every second)' : ''}: the plans, labels and numbers cover only those. The takeoff tool with {"action": "all"} reads the rest now.` } : {});
    const list = app.doc.data.drawings || [];
    if (!list.length) fail(`The design has no drawing yet: the drawing_sheet tool's new_shop makes the shop drawing from the takeoff (${LOAD_IT}, then new_shop)`);
    let dw = w.drawing || list[0], named = -1;
    if (given(o.drawing)) ({ dw, named } = drawingByName(list, o.drawing));
    const sheetAt = (key) => {
      const k = typeof key === 'string' ? key.trim() : key;
      let i = dw.sheets.findIndex((s) => s.id === k);
      if (i < 0 && typeof k === 'string') i = dw.sheets.findIndex((s) => lc(s.name) === lc(k) || (s.title?.dwgNo && lc(s.title.dwgNo) === lc(k)));
      if (i >= 0) return i;
      const n = typeof k === 'number' ? k : /^\d+$/.test(String(k)) ? Number(k) : NaN;
      if (Number.isInteger(n) && n >= 1 && n <= dw.sheets.length) return n - 1;
      return fail(`sheet: "${key}" is not a sheet of ${dw.name} (${dw.sheets.map((s, j) => `${j + 1} ${s.id} "${s.name}"`).join(', ')})`);
    };
    let si = named >= 0 ? named : (w.drawingId === dw.id ? w.sheetIdx : 0);
    if (given(o.sheet)) si = sheetAt(o.sheet);
    const issuing = action === 'issue' || action === 'issue_preview' || action === 'cloud_changes';
    if (app.workspace !== 'drawing' || w.drawingId !== dw.id || w.sheetIdx !== si) await w.open(dw.id, si);
    await w.refresh();
    const sh = w.sheet;
    const sheetBrief = (s = sh) => ({ number: dw.sheets.indexOf(s) + 1, id: s.id, name: s.name });
    const shop = () => w.engine.shopOfTakeoff();
    const job = () => tw?.job || null;
    const planViews = () => sh.views.filter((v) => v.type === 'plan');
    const dataOf = (v) => w.viewData?.get(v.id);
    const needTakeoff = () => { if (!job() || !shop()) fail(`The design has no takeoff to annotate: ${LOAD_IT}, then the drawing_sheet tool's plan_view puts it in plan on a sheet`); };
    const viewOf = (key) => {
      const all = planViews();
      let v = null;
      if (!given(key)) {
        if (all.length === 1) v = all[0];
        else fail(all.length ? `view: which one? duct plans of ${sh.name}: ${all.map((x) => `${x.id} "${x.label || ''}"`).join(', ')}` : `${sh.name} has no duct plan: the drawing_sheet tool's plan_view puts the takeoff in plan on it (or sheet picks a sheet that has one)`);
      } else {
        const k = typeof key === 'string' ? key.trim() : key;
        v = sh.views.find((x) => x.id === k) || (typeof k === 'string' ? sh.views.find((x) => lc(x.label || '') === lc(k)) || null : null);
        if (!v && Number.isInteger(k)) v = sh.views[k - 1] || null;
        if (!v) fail(`view: "${key}" is not a view of ${sh.name} (${sh.views.map((x) => `${x.id} "${x.label || ''}"`).join(', ') || 'it has none'}): drawing_sheet read lists them`);
        if (v.type !== 'plan') fail(`view ${v.id} "${v.label || ''}" is a ${v.type} view: this is for duct plan views (type plan)`);
      }
      return v;
    };
    const some = (arr, n = 6) => arr.slice(0, n).join(', ') || 'none';
    const idsOf = (o2, what = 'ids') => {
      const raw = o2.ids !== undefined ? o2.ids : given(o2.id) ? [o2.id] : undefined;
      if (!Array.isArray(raw) || !raw.length) fail(`${what}: the ids drawing_sheet read gives (a list, or id for one)`);
      if (raw.some((x) => typeof x !== 'string' || !x)) fail(`${what}: ids are text`);
      return [...new Set(raw)];
    };
    const paperOk = (p, what) => {
      pair(p, what, PAPER_XY);
      if (p[0] < 0 || p[1] < 0 || p[0] > dw.w || p[1] > dw.h) fail(`${what} [${p.join(', ')}] is off the ${dw.w} x ${dw.h} in paper`);
      return p;
    };
    const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v);
    const lblId = (v, id) => `pl~${v.id}~${id}`;
    const labelRow = (id) => {
      const m = parseLabelId(id), v = m ? sh.views.find((x) => x.id === m.view) : null;
      const it = w.item(id);
      const state = labelState(v?.plabels?.[m?.label]);
      return { id, text: it?.label ? labelText(it.label) : null, at_plan: Array.isArray(it?.label?.c) ? it.label.c.map(r3) : null, state, shown: !!it };
    };
    const orientOf = (v) => { if (v === undefined) return 'along'; if (!TAG_ORIENTS.some((t) => t.id === v)) fail('orient: "along" (the duct\'s way), "h" (horizontal) or "v" (vertical)'); return v; };
    const leadOf = (o2) => {
      const leader = o2.leader === undefined ? false : bool(o2.leader, 'leader');
      const lead = o2.lead_paper === undefined ? 0.5 : num(o2.lead_paper, 'lead_paper', ' (paper inches, over 0)');
      if (leader && !(lead > 0 && lead <= 20)) fail('lead_paper: a leader\'s length in paper inches, over 0 (default 0.5)');
      return { leader, lead };
    };
    // Tag and Tag All put the labels back on first when a plan has them off: all in one step
    const withLabelsOn = async (label, views, work) => {
      const off = views.filter((v) => v.labels === false);
      if (!off.length) { await w.edit(label, () => { work(); }); return 0; }
      try {
        await w.edit(label, async () => { for (const v of off) delete v.labels; await w.refresh(); work(); });
      } catch (e) { await w.refresh(); throw e; }
      return off.length;
    };

    // ---- a duct label
    if (action === 'label') {
      needTakeoff();
      const OPS = ['move', 'rotate', 'reset', 'hide', 'show', 'leader', 'end', 'unbend', 'text'];
      if (!OPS.includes(o.op)) fail(`op: one of ${OPS.join(', ')}`);
      const ids = idsOf(o);
      const changes = [];
      const sample = () => planViews().flatMap((v) => (dataOf(v)?.labels || []).map((L) => lblId(v, L.id))).slice(0, 6).join(', ') || 'none shown';
      let dx = 0, dy = 0, deg = null, textNew = null;
      if (o.op === 'move') {
        dx = num(o.dx_plan, 'dx_plan', ' (building inches, y up: right is +)'); dy = num(o.dy_plan, 'dy_plan', ' (building inches, y up: up the sheet is +)');
        if (Math.abs(dx) > 1e5 || Math.abs(dy) > 1e5) fail('dx_plan / dy_plan: building inches (a label moves feet, not miles)');
      }
      if (o.op === 'rotate' && o.degrees !== undefined) deg = num(o.degrees, 'degrees', ' (counterclockwise as the sheet is read; a label reads from the left or from below, so 0 and 90 are the two ways)');
      if (o.op === 'leader' && !['on', 'off', 'auto'].includes(o.mode)) fail('mode: "on" (always a leader), "off" (never) or "auto" (when the label sits away from what it names)');
      if (o.op === 'end' && !['free', 'attached'].includes(o.mode)) fail('mode: "free" (the leader\'s end stays where it is now) or "attached" (back on what the label names)');
      if (o.op === 'text') { textNew = text(o.text, 'text'); if (!textNew) fail('text: the words the label should say (hide takes a label away)'); }
      for (const id of ids) {
        const m = parseLabelId(id), v = m ? sh.views.find((x) => x.id === m.view && x.type === 'plan') : null;
        if (!v) fail(`ids: "${id}" is not a duct label of ${sh.name} (a label's id is pl~<view>~<label>, from drawing_sheet read; shown here: ${sample()})`);
        const cur = v.plabels?.[m.label];
        const it = w.item(id);
        if (!it) {
          if (!cur?.hide) fail(`ids: "${id}" is not a label this plan shows (shown here: ${sample()}). Labels are placed again when the takeoff changes: read lists the current ids`);
          if (o.op !== 'show') fail(`ids: "${id}" is hidden: op "show" brings it back first`);
        }
        let next;
        const L = it?.label;
        if (o.op === 'move') { if (!L?.c || !L?.anchor) fail(`ids: "${id}" has no place on the plan to move from`); next = moveOverride(cur, L, dx, dy); }
        else if (o.op === 'rotate') next = deg !== null ? { ...(cur || {}), rot: rotOverride(cur, deg).rot } : turnOverride(cur, L);
        else if (o.op === 'reset') next = null;
        else if (o.op === 'hide') next = hideOverride(cur);
        else if (o.op === 'show') { next = { ...(cur || {}) }; delete next.hide; if (!Object.keys(next).length) next = null; }
        else if (o.op === 'leader') next = leaderOverride(cur, o.mode);
        else if (o.op === 'end') {
          if (o.mode === 'free' && !L?.leader) fail(`ids: "${id}" has no leader to free: op "leader" with mode "on" first`);
          next = endOverride(cur, o.mode === 'free', L);
        } else if (o.op === 'unbend') next = unbendOverride(cur);
        else {
          if (['num', 'len', 'size'].includes(L?.kind)) fail(`ids: "${id}" is a ${L.kind === 'num' ? 'piece number' : L.kind === 'len' ? 'length' : 'size or T= / B='} label: retyping it would change the duct itself, which is the takeoff tool's (edit), or drawing_sheet set_number for a piece number. Words can be set on device, tag and fitting labels`);
          next = textOverride(cur, L, textNew, false);
        }
        const same = JSON.stringify(next && Object.keys(next).length ? next : null) === JSON.stringify(cur && Object.keys(cur).length ? cur : null);
        if (!same) changes.push({ v, m, id, next: next && Object.keys(next).length ? next : null });
      }
      if (!changes.length) return { changed: false, labels: ids.map(labelRow), note: `Nothing to change: ${ids.length === 1 ? 'that label is' : 'those labels are'} that way already.` };
      const WORDS = { move: 'Move label', rotate: 'Rotate label', reset: 'Reset label', hide: 'Hide label', show: 'Show label', leader: o.mode === 'on' ? 'Leader On' : o.mode === 'off' ? 'Leader Off' : 'Leader Auto', end: o.mode === 'free' ? 'Free End' : 'Attached End', unbend: 'Remove Bend', text: 'Edit label' };
      await w.edit(WORDS[o.op], () => { for (const c of changes) putOverride(c.v, c.m.label, c.next); });
      return {
        changed: true, op: o.op, count: changes.length, labels: ids.map(labelRow), sheet: sheetBrief(),
        note: `One undo step. ${o.op === 'move' ? 'Moved by [' + dx + ', ' + dy + '] building inches (plan, y up); the label keeps its place when the takeoff changes. ' : ''}${o.op === 'hide' ? 'A hidden label is gone from the sheet, not from the takeoff: op "show" brings it back. ' : ''}A label this plan places by itself stays where AlmostCAD puts it until it is moved.`,
        ...tkNote(),
      };
    }

    // ---- tag one thing; tag all not tagged
    if (action === 'tag') {
      needTakeoff();
      const v = viewOf(o.view);
      const sp = shop();
      if (given(o.piece) === given(o.part)) fail('give piece (a shop piece id from drawing_sheet read, like "SA-1@0") or part (an air device, box or unit key from read, lists ["parts"])');
      const thing = tagThing(sp, given(o.piece) ? { piece: text(String(o.piece), 'piece') } : { part: text(String(o.part), 'part') });
      if (!thing) {
        const d0 = dataOf(v);
        fail(given(o.piece) ? `piece "${o.piece}" is not in the takeoff: pieces here ${some(sp.pieces.filter((p) => piecesIn([p], d0?.bbox).length).map((p) => p.id))} (drawing_sheet read lists them)` : `part "${o.part}" is not in the takeoff: parts here ${some(sp.parts.map((q) => q.key))} (drawing_sheet read, lists ["parts"])`);
      }
      const orient = orientOf(o.orient), { leader, lead } = leadOf(o);
      const rot = tagRot(orient);
      const infoNow = () => tagInfo(sp, dataOf(v), repeatOf(dw), thing);
      const first = infoNow();
      const labelsOff = v.labels === false;
      if (!first.ids.length) fail('that has nothing to tag it with (no number on this sheet, no size of its own, no tag in the takeoff)');
      const todo0 = first.ids.filter((x) => !first.placed.has(x.id));
      if (!todo0.length && !labelsOff) return { changed: false, tagged: first.ids.map((x) => ({ id: lblId(v, x.id), cat: x.cat, ...labelRow(lblId(v, x.id)) })), note: 'Already tagged: it has its label (move it with the label action).' };
      let done = [];
      const turned = await withLabelsOn('Tag', [v], () => {
        const info = infoNow();
        done = info.ids.filter((x) => !info.placed.has(x.id));
        applyTags(v, done, { lead: leader ? lead : 0, side: null, rot });
      });
      return {
        changed: true, view: v.id, tagged: done.map((x) => ({ cat: x.cat, ...labelRow(lblId(v, x.id)) })), ...(turned ? { labels_turned_on: true } : {}),
        note: `One undo step.${turned ? ' The plan\'s labels were off: they are on now (in the same step).' : ''} Tagged labels show though the label style leaves their kind off. Move or hide them with the label action.`, ...tkNote(),
      };
    }
    if (action === 'tag_all') {
      needTakeoff();
      const sp = shop();
      const views = o.view !== undefined ? [viewOf(o.view)] : planViews();
      if (!views.length) fail(`${sh.name} has no duct plan: the drawing_sheet tool's plan_view puts the takeoff in plan on it`);
      const all = TAG_CATS.map((c) => c.id);
      let cats = all;
      if (o.cats !== undefined) { if (!Array.isArray(o.cats) || !o.cats.length || o.cats.some((c) => !all.includes(c))) fail(`cats: some of ${all.join(', ')}`); cats = [...new Set(o.cats)]; }
      let only = null;
      if (o.only !== undefined) {
        if (!Array.isArray(o.only) || !o.only.length) fail('only: a list of shop piece ids and part keys (drawing_sheet read), or leave it out for everything on the plan');
        const known = new Set([...sp.pieces.map((p) => p.id), ...sp.parts.map((q) => q.key)]);
        const bad = o.only.filter((x) => !known.has(x));
        if (bad.length) fail(`only: ${bad.slice(0, 5).join(', ')} ${bad.length === 1 ? 'is' : 'are'} not in the takeoff (pieces like ${some(sp.pieces.map((p) => p.id), 3)}, parts like ${some(sp.parts.map((q) => q.key), 3)})`);
        only = new Set(o.only);
      }
      const orient = orientOf(o.orient), { leader, lead } = leadOf(o);
      const rot = tagRot(orient);
      const planNow = () => tagAllPlan({ views, viewData: w.viewData, shop: sp, repeat: repeatOf(dw), cats, only });
      const off = views.filter((v) => v.labels === false);
      if (!off.length && !planNow().length) return { changed: false, tagged: tagCounts([]), note: 'Everything on the duct plans is tagged already (for these categories): nothing was changed.', ...tkNote() };
      let plan = [];
      const turned = await withLabelsOn('Tag All Not Tagged', views, () => { plan = planNow(); applyTagAll(plan, { lead: leader ? lead : 0, rot }); });
      const counts = tagCounts(plan);
      const n = Object.values(counts).reduce((a, b) => a + b, 0);
      return {
        changed: true, tagged: counts, count: n, labels: plan.flatMap(({ v, list }) => list.map((x) => lblId(v, x.id))).slice(0, 25),
        ...(n > 25 ? { more: n - 25 } : {}), views: plan.map(({ v, list }) => ({ view: v.id, count: list.length })), ...(turned ? { plans_with_labels_turned_on: turned } : {}),
        note: `${n} tag${n === 1 ? '' : 's'} in one undo step${turned ? `; ${turned === 1 ? 'a plan' : `${turned} plans`} had the labels off and ${turned === 1 ? 'has' : 'have'} them on now` : ''}. Categories: ${cats.join(', ')}.`, ...tkNote(),
      };
    }

    // ---- a spot elevation
    if (action === 'spot') {
      needTakeoff();
      const v = viewOf(o.view);
      const d = dataOf(v), X = w.xfs.get(v.id);
      if (!d?.plan || !X) fail(`${v.label || v.id} has not been drawn (${d?.error || 'no geometry'}): fix that first`);
      const runs = [...new Set(refCatalog({ job: job(), box: d.bbox }).lines.filter((l) => l.kind === 'duct').map((l) => l.run))];
      if (!given(o.run)) fail(`run: the takeoff run to read the height of (runs on this plan: ${some(runs, 12)})`);
      const run = text(String(o.run), 'run');
      if (!runs.includes(run)) fail(`run "${run}" has no straight on this plan (runs on it: ${some(runs, 12)})`);
      const show = o.show === undefined ? 'actual' : o.show;
      if (!SPOT_SHOWS.some((s) => s.id === show)) fail('show: "actual" (the elevation of the centre line where you point), "top", "bottom" or "both"');
      const leader = o.leader === undefined ? true : bool(o.leader, 'leader');
      const shoulder = o.shoulder === undefined ? true : bool(o.shoulder, 'shoulder');
      const orient = o.orient === undefined ? 'h' : o.orient;
      if (!['h', 'v'].includes(orient)) fail('orient: "h" or "v" (the words\' direction)');
      const at = o.at_plan !== undefined ? pair(o.at_plan, 'at_plan', PLAN_XY) : runMiddle(job(), run, d.bbox);
      const on = spotAnchorOn(job(), shop().pieces, run, at, d.bbox);
      if (!on) fail(`no heights are known for run ${run} there: the takeoff gives it none (the takeoff tool, edit, sets heights)`);
      const pq = X.P(on.an.p);
      const words = o.at_paper !== undefined ? paperOk(o.at_paper, 'at_paper') : (leader ? [pq[0] + 0.6, pq[1] - 0.4] : [pq[0] + 0.12, pq[1]]);
      const dm = spotRecord(v, on.an, words, { show, leader, shoulder, orient });
      await w.edit('Spot Elevation', (dd, s) => { s.dims.push(dm); }, { recompute: false });
      return {
        id: dm.id, view: v.id, text: spotLines(dm, on.el).join(' / '), run, seg: on.an.duct.seg, show, point_plan: on.an.p.map(r3), words_at_paper: words.map(r3), top_in: r3(on.el.top), bottom_in: r3(on.el.bottom),
        note: 'One undo step. Heights are from the finished floor and follow the duct when its height or size changes.', ...tkNote(),
      };
    }

    // ---- dimensions on a duct plan
    if (action === 'dim' || action === 'quick_dim') {
      needTakeoff();
      const v = viewOf(o.view);
      const d = dataOf(v), X = w.xfs.get(v.id);
      if (!d?.plan || !X) fail(`${v.label || v.id} has not been drawn (${d?.error || 'no geometry'}): fix that first`);
      const cat = refCatalog({ job: job(), box: Array.isArray(d.bbox) ? d.bbox : null, backRefs: d.backRefs, coarse: d.detail === 'coarse' });
      if (action === 'dim') {
        if (o.a === undefined) fail('a: a ref - {"duct": {run, seg, side}}, {"vtx": {run, i}}, {"dev": {kind, tag}} or {"line": {g, index}}; drawing_sheet read, lists ["refs"], lists them. b: another ref (two points, or two parallel lines); leave b out for one line\'s length');
        const A = resolveRef(o.a, cat);
        if (A.why) fail(`a: ${A.why}`);
        let B = null;
        if (o.b !== undefined) { B = resolveRef(o.b, cat); if (B.why) fail(`b: ${B.why}`); }
        const at = o.at_paper !== undefined ? paperOk(o.at_paper, 'at_paper') : null;
        const atPlan = o.at_plan !== undefined ? pair(o.at_plan, 'at_plan', PLAN_XY) : null;
        const r = linearDim({ view: v, X, job: job(), a: A, b: B, atPlan, at });
        if (r.why) fail(r.why);
        await w.edit('Dimension', (dd, s) => { s.dims.push(r.dm); }, { recompute: false });
        return {
          id: r.dm.id, view: v.id, text: partsToString(dimWords(r.value, r.orient, dw.style)), length_in: r3(r.value), orient: r.orient, across_parallel_lines: !!r.dm.par,
          a: A.words, ...(B ? { b: B.words } : {}), line_at_paper: r.at.map(r3), a_plan: r.pa.map(r3), b_plan: r.pb.map(r3),
          note: 'One undo step. The dimension follows the duct when it moves or is resized. at_paper moves its line; delete (drawing_sheet) takes it away.', ...tkNote(),
        };
      }
      // quick_dim: a box across the plan; its grid lines and duct center lines dimensioned one to the next
      const box = o.box_plan;
      if (!Array.isArray(box) || box.length !== 4 || !box.every((x) => typeof x === 'number' && Number.isFinite(x)) || !(box[2] > box[0] && box[3] > box[1])) fail('box_plan: [x0, y0, x1, y1]' + PLAN_XY + ', x1 over x0 and y1 over y0: a box across the lines to dimension (its long way is the way the string runs)');
      const dir = box[2] - box[0] >= box[3] - box[1] ? 'x' : 'y';
      const cands = cat.lines.filter((l) => l.kind === 'grid' || (l.kind === 'duct' && !l.side)).map((l) => ({ a: l.a, b: l.b, ref: l.ref, kind: l.kind }));
      const refs = quickRefs(cands, box, dir);
      if (refs.length < 2) fail(`the box must cross two grid lines or duct center lines at least, square to its long way (${dir === 'x' ? 'it runs left-right, so the lines are the up-and-down ones' : 'it runs up-down, so the lines are the level ones'}); it crosses ${refs.length}. Lines here: drawing_sheet read, lists ["refs"]`);
      const mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      const p0 = X.P([box[0], box[3]]), p1 = X.P([box[2], box[1]]);
      const at = o.at_paper !== undefined ? paperOk(o.at_paper, 'at_paper') : (dir === 'x' ? [(p0[0] + p1[0]) / 2, Math.min(p0[1], p1[1]) - 0.6] : [Math.min(p0[0], p1[0]) - 0.6, (p0[1] + p1[1]) / 2]);
      const chain = quickChain(refs, mid, dir, X, at);
      const made = quickDimRecords(v, chain, job());
      await w.edit('Quick Dimension', (dd, s) => { s.dims.push(...made); }, { recompute: false });
      return {
        count: made.length, view: v.id, string_at_paper: at.map(r3),
        dims: made.map((m, i) => ({ id: m.id, text: partsToString(dimWords(Math.hypot(chain[i].b[0] - chain[i].a[0], chain[i].b[1] - chain[i].a[1]), m.orient, dw.style)), orient: m.orient, from: refWords(chain[i].ra.ref, chain[i].ra.index), to: refWords(chain[i].rb.ref, chain[i].rb.index) })),
        note: `${made.length} dimension${made.length === 1 ? '' : 's'} in one undo step, one line to the next across the box.`, ...tkNote(),
      };
    }

    // ---- a note
    if (action === 'note') {
      if (!given(o.text)) fail('text: the note\'s words');
      const words = text(o.text, 'text');
      if (!words) fail('text: the note\'s words (not empty)');
      if (o.at_paper === undefined) fail('at_paper: where the note\'s first line starts' + PAPER_XY);
      const at = paperOk(o.at_paper, 'at_paper');
      const size = o.size_paper === undefined ? 0.125 : num(o.size_paper, 'size_paper', ' (the letters\' height in paper inches: 0.1, 0.125, 0.18, 0.25 or 0.5)');
      if (!NOTE_SIZES.includes(size)) fail(`size_paper: one of ${NOTE_SIZES.join(', ')}`);
      const color = o.color === undefined ? '#000' : ({ black: '#000', red: '#d00000' })[lc(o.color)];
      if (!color) fail('color: "black" or "red" (red is for review and specification comments)');
      const align = o.align === undefined ? 'start' : o.align;
      if (!['start', 'middle'].includes(align)) fail('align: "start" (left) or "middle"');
      let rec;
      if (o.leader_plan !== undefined) {
        const v = viewOf(o.view);
        const X = w.xfs.get(v.id);
        if (!X) fail(`${v.label || v.id} has not been drawn`);
        rec = noteRecord({ text: words, size, color, align, view: v.id, off: [at[0] - v.at[0], at[1] - v.at[1]], leader: pair(o.leader_plan, 'leader_plan', PLAN_XY) });
      } else {
        if (o.view !== undefined) fail('view: only with leader_plan (the point of the plan the note points at); a free note belongs to the paper');
        rec = noteRecord({ text: words, size, color, align, at });
      }
      await w.edit(rec.leader ? 'Leader' : 'Text', (dd, s) => { s.notes.push(rec); }, { recompute: false });
      return { id: rec.id, text: words, at_paper: at.map(r3), ...(rec.view ? { view: rec.view, leader_plan: rec.leader.map(r3) } : {}), size_paper: size, note: 'One undo step.' };
    }

    // ---- align
    if (action === 'align') {
      const mode = o.mode;
      if (!ALIGNS.some((a) => a.id === mode)) fail(`mode: one of ${ALIGNS.map((a) => `${a.id} (${a.label})`).join(', ')}`);
      const ids = idsOf(o);
      const plan = alignPlan(w, ids, mode);
      const ok = new Set(plan.items.map((x) => x.id));
      const bad = ids.filter((id) => !ok.has(id));
      if (bad.length) fail(`ids: ${bad.slice(0, 6).join(', ')} cannot be lined up: only duct labels and tags that this plan shows, notes, spot elevations and balloons can (drawing_sheet read gives the ids)`);
      if (plan.items.length < plan.need) fail(`${plan.spec.label} needs ${plan.need === 3 ? 'three' : 'two'} items at least; ${plan.items.length} given`);
      if (!plan.moves.length) return { changed: false, note: 'They are lined up already; nothing was changed.' };
      await applyMoves(w, plan.spec.label, plan.moves, plan.items.map((x) => x.id));
      return {
        changed: true, mode, moved: plan.moves.map((m) => ({ id: m.id, dx_paper: r3(m.dx), dy_paper: r3(m.dy) })), ids: plan.items.map((x) => x.id),
        note: 'One undo step. A duct label that stays put is pinned where it is, so AlmostCAD does not place it again; a leader stays on what it names.', ...tkNote(),
      };
    }

    // ---- drafting on the paper or on a view
    if (action === 'draft') {
      const op = o.op === undefined ? 'create' : o.op;
      if (!['create', 'move', 'rotate'].includes(op)) fail('op: "create" (default), "move" or "rotate" (drafting by id)');
      if (op === 'create') {
        if (!DRAFT_KINDS.includes(o.kind)) fail(`kind: one of ${DRAFT_KINDS.join(', ')}`);
        let view = null;
        if (o.view !== undefined) { view = viewOf(o.view); if (!w.xfs.get(view.id)) fail(`${view.label || view.id} has not been drawn`); }
        const frame = view ? 'plan' : 'paper';
        const r = draftRecord(o.kind, o.shape, { frame, view: view?.id || null, style: o.style, color: o.color });
        if (r.why) fail(r.why);
        const X = view ? w.xfs.get(view.id) : paperFrame();
        const box = draftBox(r.rec, X, { w: dw.w, h: dw.h });
        await w.edit((KIND_LABELS[r.rec.kind] || 'Draft'), (dd, s) => { (s.drafts ||= []).push(r.rec); }, { recompute: false });
        return {
          id: r.rec.id, kind: r.rec.kind, frame: view ? `view ${view.id} (${'building inches, y up'})` : 'the paper (paper inches from the top-left corner, y down)', draft: draftEcho(r.rec),
          box_paper: box ? box.map(r3) : null, note: `One undo step. ${view ? 'It moves and is cropped with the view.' : 'It stays where it is on the paper.'} move and rotate (op) change it by id; delete (drawing_sheet) takes it away.`,
        };
      }
      const ids = idsOf(o);
      const drafts = ids.map((id) => {
        const d = (sh.drafts || []).find((x) => x.id === id);
        if (!d) fail(`ids: "${id}" is not drafting on ${sh.name} (drafts: ${some((sh.drafts || []).map((x) => x.id)) }; drawing_sheet read, lists ["drafts"])`);
        if (d.pinned) fail(`ids: ${id} is pinned drafting: the person unpins it first (UP in the DRAWING workspace)`);
        const X = frameOf(d, w.xfs);
        if (!X) fail(`ids: ${id} sits on a view that is gone`);
        return { d, X };
      });
      let moved;
      if (op === 'move') {
        const dx = num(o.dx_paper, 'dx_paper', ' (paper inches, right is +)'), dy = num(o.dy_paper, 'dy_paper', ' (paper inches, DOWN the sheet is +)');
        if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return { changed: false, note: 'dx_paper and dy_paper are 0: nothing was moved.' };
        moved = draftsMoved(drafts, [dx, -dy]);
      } else {
        const deg = num(o.degrees, 'degrees', ' (counterclockwise as the sheet is read)');
        if (Math.abs(deg % 360) < 1e-9) return { changed: false, note: 'degrees is a whole turn or 0: nothing was turned.' };
        let c;
        if (o.about_paper !== undefined) c = pair(o.about_paper, 'about_paper', PAPER_XY);
        else {
          let b = null;
          for (const { d, X } of drafts) { const q = draftBox(d, X, { w: dw.w, h: dw.h }); if (q) b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : q; }
          if (!b) fail('about_paper: the point to turn about' + PAPER_XY + ' (the drafting has no extent to find a middle in)');
          c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
        }
        moved = draftsTurned(drafts, [c[0], -c[1]], (deg * Math.PI) / 180);
      }
      if (moved.some((m) => !m)) fail('that drafting cannot be moved that way');
      await w.edit(op === 'move' ? 'Move' : 'Rotate', (dd, s) => {
        for (const m of moved) { const i = s.drafts.findIndex((x) => x.id === m.id); if (i >= 0) s.drafts[i] = JSON.parse(JSON.stringify(m)); }
      }, { recompute: false });
      return { changed: true, op, drafts: ids.map((id) => { const d = (sh.drafts || []).find((x) => x.id === id); return { ...draftEcho(d), box_paper: (draftBox(d, frameOf(d, w.xfs), { w: dw.w, h: dw.h }) || []).map(r3) }; }), note: 'One undo step.' };
    }

    // ---- a revision cloud, by hand
    if (action === 'cloud') {
      let boxPaper = o.box_paper;
      let rec;
      const plans = planViews().map((v) => ({ view: v, X: w.xfs.get(v.id), bbox: dataOf(v)?.bbox }));
      if (o.box_plan !== undefined) {
        if (o.box_paper !== undefined) fail('cloud: box_paper or box_plan (with view), not both');
        const v = viewOf(o.view);
        const X = w.xfs.get(v.id);
        if (!X) fail(`${v.label || v.id} has not been drawn`);
        const b = o.box_plan;
        if (!Array.isArray(b) || b.length !== 4 || !b.every((x) => typeof x === 'number' && Number.isFinite(x)) || !(b[2] > b[0] && b[3] > b[1])) fail('box_plan: [x0, y0, x1, y1]' + PLAN_XY + ', x1 over x0 and y1 over y0');
        const p = X.P([b[0], b[3]]), q = X.P([b[2], b[1]]);
        boxPaper = [p[0], p[1], q[0], q[1]];
      }
      if (!Array.isArray(boxPaper) || boxPaper.length !== 4 || !boxPaper.every((x) => typeof x === 'number' && Number.isFinite(x))) fail('box_paper: [x0, y0, x1, y1]' + PAPER_XY + ' (or view + box_plan): the box to cloud');
      paperOk([boxPaper[0], boxPaper[1]], 'box_paper corner 1'); paperOk([boxPaper[2], boxPaper[3]], 'box_paper corner 2');
      const rev = given(o.rev) ? text(String(o.rev), 'rev') : nextRevision(dw);
      if (!rev || rev.length > 8) fail('rev: the revision the cloud belongs to (1, 2, A...), up to 8 characters');
      rec = cloudRecord(boxPaper, plans, rev);
      if (!rec) fail('box_paper: the cloud\'s box must be at least 0.15 paper inch each way');
      await w.edit('Revision Cloud', (dd, s) => { s.clouds = [...(s.clouds || []), rec]; }, { recompute: false });
      return { ...cloudRow(rec), box_paper: [Math.min(boxPaper[0], boxPaper[2]), Math.min(boxPaper[1], boxPaper[3]), Math.max(boxPaper[0], boxPaper[2]), Math.max(boxPaper[1], boxPaper[3])].map(r3), note: `One undo step. ${rec.view ? 'On a duct plan: it moves with the plan.' : 'On the paper.'} Revision ${rec.rev}${given(o.rev) ? '' : ' (the next one to issue)'}.` };
    }

    // ---- issuing: what changed, the clouds for it, the set itself
    if (issuing) {
      needTakeoff();
      if (action !== 'issue_preview' && tw?.job && tw.shown < tw.total) fail(`The takeoff is read ${tw.shown} of ${tw.total} items${tw.player?.playing ? ' and still playing in' : ''}: call the takeoff tool with {"action": "all"} first, so what each sheet shows is the whole job, then ${action}`);
      const now = snapshotsOf(app, dw);
      const ch = issueChangesOf(dw, now);
      const pv = issuePreview(dw, now, ch);
      if (action === 'issue_preview') {
        return {
          next_rev: pv.rev, first_issue: pv.first, issued: (dw.issues || []).map((x) => ({ rev: String(x.rev), date: x.date, desc: x.desc, by: x.by })),
          sheets: pv.sheets.map((s) => ({ id: s.id, name: s.name, last_issued_rev: s.last, changes: s.changes, changed: s.words || (s.last ? 'no change' : 'never issued'), issue_dialog_checks: s.issue })),
          clouds_on_sheets: { for_a_revision_not_issued: pv.looked, for_issued_revisions: pv.hasOld }, issue_words: ISSUE_WORDS,
          note: 'Nothing was changed. Issuing is the person\'s decision: the issue action needs confirmed_by_person: true and rev, date, desc and by from the person. cloud_changes draws the clouds ahead of it.', ...tkNote(),
        };
      }
      if (action === 'cloud_changes') {
        if (!dw.sheets.some((s) => lastIssueOf(dw, s.id))) fail('Nothing has been issued yet: issuing keeps what each sheet shows, and cloud_changes clouds what changed since. The first issue is the person\'s (issue_preview shows what it would do)');
        const rev = nextRevision(dw);
        const labels = await planLabels(w, dw);
        const probe = JSON.parse(JSON.stringify({ sheets: dw.sheets, issues: dw.issues || [] }));
        const drawn = applyCloudChanges(probe, { ch, rev, labels });
        const issued = issuedRevs(dw);
        const stale = dw.sheets.some((s) => (s.clouds || []).some((c) => c.auto && !issued.has(String(c.rev ?? '').trim())));
        if (!drawn.clouds && !stale) return { changed: false, rev, note: 'Nothing has changed since the last issue: no clouds to draw.' };
        let res = { clouds: 0, sheets: 0 };
        await w.edit('Cloud Changes', (d) => { res = applyCloudChanges(d, { ch, rev, labels }); }, { recompute: false });
        return {
          changed: true, rev, clouds: res.clouds, sheets: dw.sheets.filter((s) => (s.clouds || []).some((c) => c.auto && String(c.rev) === rev)).map((s) => ({ ...sheetBrief(s), clouds: (s.clouds || []).filter((c) => String(c.rev) === rev).map((c) => c.id) })),
          note: `${res.clouds === 1 ? 'One cloud' : `${res.clouds} clouds`} round what changed since each sheet was last issued, with revision ${rev} in the deltas, one undo step. They are not an issue: the person issues the set. Clouds drawn by hand and those of issued revisions stay.`, ...tkNote(),
        };
      }
      // issue: the person's decision
      if (o.confirmed_by_person !== true) fail('issuing a set is the person\'s decision (it writes the revision into each sheet\'s strip and keeps what each sheet shows): ask them, then call again with confirmed_by_person: true and the rev, date, desc and by they gave you. issue_preview shows what it would do');
      const missing = ['rev', 'date', 'desc', 'by'].filter((k) => !given(o[k]) || (typeof o[k] !== 'string' && typeof o[k] !== 'number') || !String(o[k]).trim());
      if (missing.length) fail(`${missing.join(', ')}: the person gives these - none is filled in for you (the next revision is ${pv.rev}; the date as MM/DD/YY; desc like ${ISSUE_WORDS.slice(0, 3).join(' / ')}; by their initials)`);
      const rev = String(o.rev).trim(), date = String(o.date).trim(), desc = String(o.desc).trim(), by = String(o.by).trim();
      if (rev.length > 8 || /[|\r\n]/.test(rev)) fail('rev: up to 8 characters, like 1, 2 or A');
      if (issuedRevs(dw).has(rev)) fail(`revision ${rev} was issued already: the next one is ${pv.rev}`);
      let ids;
      if (o.sheets !== undefined) {
        if (!Array.isArray(o.sheets) || !o.sheets.length) fail('sheets: the sheets to issue (ids, names, drawing numbers or 1-based numbers), or leave it out for the ones issue_preview shows as checked');
        ids = [...new Set(o.sheets.map((k) => dw.sheets[sheetAt(k)].id))];
      } else ids = pv.sheets.filter((s) => s.issue).map((s) => s.id);
      if (!ids.length) fail('Nothing to issue: no sheet has changed since it was last issued. Name the sheets to issue anyway with sheets');
      const cloud = o.cloud === undefined ? !pv.first && pv.anyChanged && !pv.looked : bool(o.cloud, 'cloud');
      if (cloud && pv.first) fail('cloud: the first issue has nothing to cloud');
      const clearOld = o.clear_old === undefined ? pv.hasOld : bool(o.clear_old, 'clear_old');
      const out = await issueSet(app, { rev, date, desc, by, ids, cloud, clearOld, pdf: false }, { now, ch });
      return {
        issued: { rev, date, desc: desc.toUpperCase(), by: by.toUpperCase() }, sheets: ids.map((id) => ({ id, name: issueSheetName(dw, dw.sheets.find((s) => s.id === id)) })), clouds: out.clouds, cloud_changes_drawn: cloud, old_clouds_removed: clearOld, pdf: null,
        note: `Revision ${rev} is in ${ids.length === 1 ? 'the sheet\'s' : 'each sheet\'s'} strip (DRAWING REVISIONS and REV), one undo step, and what each sheet shows is kept for the next issue. No PDF was printed: the person saves the issued sheets as a PDF (Issue Set in the DRAWING workspace, or drawing_sheet export).`, ...tkNote(),
      };
    }
    return fail(`action: one of ${ACTIONS.join(', ')}`);
  }

  async export_drawing({ format, path, drawing, sheet, overwrite = false }) {
    const app = this.app;
    await this.prepare({ design: false });
    const w = app.drawingWs;
    const list = app.doc.data.drawings || [];
    if (!w || !list.length) fail('The design has no drawings (create_drawing makes one)');
    let dw = w.drawing || list[0], named = -1;
    if (drawing !== undefined && drawing !== null && drawing !== '') ({ dw, named } = drawingByName(list, drawing));
    if (app.workspace !== 'drawing' || w.drawingId !== dw.id) await w.open(dw.id, named >= 0 ? named : 0);
    if (named >= 0 && (sheet === undefined || sheet === null)) sheet = named + 1;
    if (format === 'pdf') {
      const file = checkPath(path, ['.pdf']);
      const job = await drawingPrintJob(app);
      const r = await host.printPdfTo({ ...job, path: file, overwrite: !!overwrite });
      return { written: r.path, bytes: r.size, drawing: dw.name, sheets: job.sheets };
    }
    if (format === 'dxf') {
      const file = checkPath(path, ['.dxf']);
      const idx = sheet !== undefined && sheet !== null ? clampInt(sheet, 1, dw.sheets.length, 1) - 1 : null;
      const text = await drawingDxfText(app, idx);
      const r = await host.writeFile({ path: file, data: text, overwrite: !!overwrite });
      return { written: r.path, bytes: r.size, drawing: dw.name, sheet: (idx ?? w.sheetIdx) + 1 };
    }
    fail('format: pdf or dxf');
    return null;
  }

  // --- 0.113.0 c115a --- the person's scripts and add-ins (src/scripting/host.js ScriptHost.toolCall)
  async scripts(o = {}) {
    if (!this.app.scripting) fail('Scripts are not available in this copy of AlmostCAD');
    if (o.action === 'run') await this.prepare({ design: false });
    try { return await this.app.scripting.toolCall(o); } catch (e) { fail(e.message || String(e)); }
    return null;
  }

  // ================================================================== dialogs
  /**
   * Fill a command dialog from {inputId | label: value}: options first (they decide which inputs apply), then
   * selections, then values. Returns {ignored: [ids]} for inputs the chosen options do not use.
   */
  async applyInputs(cmd, inputs) {
    if (inputs === null || inputs === undefined) inputs = {};
    if (typeof inputs !== 'object' || Array.isArray(inputs)) fail('inputs: an object mapping input ids to values');
    const all = dialogInputs(cmd);
    const entries = Object.entries(inputs).map(([key, value]) => ({ key, value, inp: lookupInput(cmd, all, key) }));
    // inputs that choose what the rest means (Insert Part's part, Insert Frame's section) go first
    // (0.85.0) an input that reads the selections (a duct fitting's Toward: its opening decides the roll) goes after them
    const phase = (inp) => (inp.first ? -1 : inp.afterSelections ? 1.5 : inp.apply || ['dropdown', 'seg', 'check', 'text'].includes(inp.type) ? 0 : inp.type === 'selection' ? 1 : 2);
    entries.sort((a, b) => phase(a.inp) - phase(b.inp) || all.indexOf(a.inp) - all.indexOf(b.inp));
    const topo = new Topology(this.app);
    for (const e of entries) await this.setInput(cmd, e.inp, e.value, topo);
    await nextTick();
    return { ignored: entries.filter((e) => isHidden(e.inp)).map((e) => e.inp.id), given: new Set(entries.map((e) => e.inp.id)) };
  }

  async setInput(cmd, inp, v, topo) {
    const dlg = cmd.dlg;
    const label = `${inp.label || inp.id}${inp.label && inp.label !== inp.id ? ` (${inp.id})` : ''}`;
    if (typeof inp.apply === 'function') { await inp.apply(v); return; } // a command's own automation input
    switch (inp.type) {
      case 'value': {
        const expr = exprFor(v, inp.kind, label);
        inp.setExpr(expr);
        if (!inp.ok) fail(`${label}: "${expr}" is not a valid ${inp.kind}${inp.el?.title ? ` (${inp.el.title})` : ''}`);
        return;
      }
      case 'dropdown':
      case 'seg': {
        const opts = optionsOf(inp);
        const want = lc(v);
        const o = opts.find((x) => lc(x.value) === want) || opts.find((x) => lc(x.label) === want) || opts.find((x) => norm(x.label) === norm(v));
        if (!o) fail(`${label}: "${v}" is not one of ${opts.map((x) => (x.label && lc(x.label) !== lc(x.value) ? `${x.value} (${x.label})` : x.value)).join(', ')}`);
        inp.value = o.value;
        dlg._changed(inp.id);
        return;
      }
      case 'check':
        inp.value = toBool(v, label);
        dlg._changed(inp.id);
        return;
      case 'text':
        inp.value = String(v ?? '');
        dlg._changed(inp.id);
        return;
      case 'selection': {
        if (v === null || (Array.isArray(v) && v.length === 0)) { inp.set([]); return; }
        const items = (await resolveItems(this.app, v, { accept: inp.filter, what: label, topo, multi: !!inp.multi })).map((it) => adaptKind(this.app, it, inp, label));
        const accepted = [];
        // the command's own pick rules (frame members only, planar tap faces, profiles and edges not mixed...)
        const proxy = Object.create(inp, { items: { value: accepted, writable: true }, clear: { value: () => { accepted.length = 0; } } });
        cmd._aiPick = true; // (0.116.0 m116) the command's pick rules see a list being set, not clicks that toggle
        try {
        for (const it of items) {
          if (cmd.id === 'presspull' && it.kind === 'edge') fail(`${label}: Press Pull takes a face (use the fillet command for edges)`);
          if (cmd.acceptPick && cmd.acceptPick(proxy, it) === false) fail(`${label}: ${JSON.stringify(describeItem(this.app, it))} cannot be used here (${inp.prompt})`);
          // (0.86.0) a part's placements: two points on one face are two parts (they were taken as one)
          const placing = inp.id === 'at' && it.kind === 'face' && Array.isArray(it.p);
          if (!accepted.some((x) => sameSel(x, it) && !(placing && Array.isArray(x.p) && Math.hypot(x.p[0] - it.p[0], x.p[1] - it.p[1], x.p[2] - it.p[2]) > 1e-6))) accepted.push(it);
        }
        } finally { cmd._aiPick = false; }
        if (!inp.multi && accepted.length > 1) fail(`${label} takes one item (got ${accepted.length})`);
        // (0.118.0 B8x) the command sees which input the AI tools are setting (Hole's All Sketch Points follows it)
        cmd._aiSet = inp.id;
        try { inp.set(accepted); } finally { cmd._aiSet = null; }
        return;
      }
      default:
        fail(`${label}: inputs of type "${inp.type}" cannot be set`);
    }
  }

  async pressOK(cmd) {
    const dlg = cmd.dlg;
    await nextTick();
    if (!dlg.allValid()) fail(invalidText(cmd));
    await dlg.ok();
    if (this.app.command === cmd) {
      const msg = dlg.msgEl.style.display !== 'none' ? dlg.msgEl.textContent.trim() : '';
      fail(`${cmd.def.label}: ${msg || 'OK did not go through'}`);
    }
  }
}

// ====================================================================== helpers
function summarize(method, p) {
  const o = p && typeof p === 'object' ? p : {};
  const s = (v) => (typeof v === 'string' ? v : v === undefined ? '' : JSON.stringify(v));
  switch (method) {
    case 'add_feature': return `${s(o.command)}${o.name ? ` "${o.name}"` : ''}`;
    case 'edit_feature': case 'get_feature': return s(o.feature);
    case 'describe_command': return s(o.command || o.feature);
    case 'create_sketch': return typeof o.plane === 'string' ? `on ${o.plane}` : 'on a face / plane';
    case 'edit_sketch': case 'get_sketch': return s(o.sketch);
    case 'get_body': case 'flat_pattern': return s(o.body);
    case 'find_geometry': return `${s(o.kind)}s of ${s(o.body)}`;
    case 'set_parameter': return `${s(o.name)} = ${s(o.expression)}`;
    case 'delete_parameter': return s(o.name);
    case 'delete_features': case 'suppress_features': return [].concat(o.features ?? []).join(', ');
    case 'rename': return `→ ${s(o.name)}`;
    case 'snapshot': return o.target === 'drawing' ? 'drawing' : o.target === 'building' ? 'building' : s(o.view || 'iso');
    case 'set_view': return s(o.view);
    case 'display_settings': return o.action === 'set' ? [o.graphics_preset, o.environment].filter(Boolean).map(s).join(', ') : '';
    case 'export': return `${s(o.format)} → ${basename(o.path)}`;
    case 'export_drawing': return `${s(o.format)} → ${basename(o.path)}`;
    case 'document': return `${s(o.action)}${o.path ? ` ${basename(o.path)}` : ''}`;
    case 'undo': case 'redo': return o.steps > 1 ? `${o.steps} steps` : '';
    case 'find_part': return s(o.query);
    case 'fab_check': return o.interference === false ? 'no interference' : '';
    case 'explode': return `${s(o.action || 'auto')}${o.amount !== undefined ? ` ${s(o.amount)} %` : ''}`;
    case 'build_steps': return `${s(o.action || 'get')}${o.step !== undefined ? ` ${s(o.step)}` : ''}`;
    case 'shop': return `${s(o.action || 'state')}${o.machine ? ` ${s(o.machine)}` : o.type ? ` ${s(o.type)}` : ''}${o.piece ? ` · ${s(o.piece)}` : ''}`;
    case 'takeoff': return `${s(o.action || 'state')}${o.path ? ` ${basename(o.path)}` : ''}${o.count !== undefined ? ` ${s(o.count)}` : ''}`;
    case 'component': return `${s(o.action)}${o.component ? ` ${s(o.component)}` : ''}${o.action === 'from_bodies' ? ` ${[].concat(o.bodies ?? []).join(', ')}` : ''}`;
    case 'appearance': return `${s(o.action || 'list')}${o.appearance ? ` ${s(o.appearance)}` : ''}`;
    case 'scene_settings': return `${s(o.action || 'get')}${o.environment ? ` ${s(o.environment)}` : ''}${o.path ? ` ${basename(o.path)}` : ''}`;
    case 'capture_image': return `→ ${basename(o.path)}`;
    case 'in_canvas_render': return `${s(o.action)}${o.quality ? ` ${s(o.quality)}` : ''}`;
    case 'cut': return `${s(o.action || 'state')}${o.nest ? ` ${s(o.nest)}` : ''}${o.sheet !== undefined ? ` sheet ${s(o.sheet)}` : ''}`; // 0.116.0 c116n
    case 'print': return `${s(o.action || 'state')}${o.part ? ` ${s(o.part)}` : ''}${o.path ? ` ${basename(o.path)}` : ''}`; // c120m
    case 'cam': return `${s(o.action || 'state')}${o.type ? ` ${s(o.type)}` : ''}${o.operation ? ` ${s(o.operation)}` : o.setup ? ` ${s(o.setup)}` : ''}`; // c121c
    case 'simulation': return `${s(o.action || 'state')}${o.kind ? ` ${s(o.kind)}` : ''}${o.member ? ` ${s(o.member)}` : ''}${o.force_lb !== undefined ? ` ${s(o.force_lb)} lb` : ''}`;
    case 'scene_light': case 'render_to_file': case 'storyboard': case 'publish_video': return renderAnimSummary(method, o);   // (0.113.0 c115r)
    default: return '';
  }
}

/** A length argument (number in inches or an expression string) as inches. */
function evalLength(app, v, label) {
  const expr = exprFor(v, 'length', label);
  let x = NaN;
  try { x = app.doc.evalExpr(expr, 'length'); } catch (e) { fail(`${label}: ${e.message}`); }
  if (!Number.isFinite(x)) fail(`${label}: "${expr}" is not a length`);
  return x;
}

/** get_state's exploded_view: null when no body is pulled out. */
function explodedRow(app) {
  const ex = app.exploder;
  if (!ex) return null;
  const st = ex.saved();
  if (!ex.has(st)) return null;
  return { bodies_moved: Object.keys(st.offsets).length, amount_percent: Math.round(ex.amount * 100), trail_lines: st.trails, shown: ex.blocked() ? 'put together while AlmostCAD is busy with something else' : `${Math.round(ex.shown() * 100)} % apart` };
}

/** get_state's build_steps: null when the design has none. */
function buildRow(app) {
  const b = app.build;
  if (!b || !b.has()) return null;
  const n = b.steps().length;
  const open = !!app.buildPanel?.open && b.active;
  return { steps: n, panel: open ? (b.k === 0 ? 'open at the overview' : `open at step ${b.k} of ${n}`) : 'closed' };
}

/** The spacing Automatic uses with none given. */
function autoGapOf(ex) { return autoGap(ex.bodies()); }

/**
 * (0.118.0) The refusal for a window that waits for the person. RECOVER UNSAVED WORK (designs AlmostCAD closed before
 * they were saved, offered at start-up) is the person's choice per design, never the AI's: the words say what to ask.
 */
export function modalRefusal(modal) {
  const title = modal?.querySelector?.('.mh-title')?.textContent || 'dialog';
  if (title === 'RECOVER UNSAVED WORK') {
    const names = [...(modal.querySelectorAll?.('.rec-row .rec-name') || [])].map((x) => x.textContent).filter(Boolean);
    return `AlmostCAD has the "RECOVER UNSAVED WORK" window open: it offers ${names.length ? names.map((n) => `"${n}"`).join(', ') : 'designs'} that AlmostCAD closed before they were saved. That choice is the person's: ask them to pick Open Recovered, Open Last Saved or Discard for each design (or Later to decide another time), then try again`;
  }
  return `AlmostCAD has the "${title}" window open: close it and try again`;
}

/** What the user is doing that blocks changes, or null. */
function userActivity(app) {
  const modal = document.querySelector('.modal-back:not(.nonmodal)');
  if (modal) return modal.querySelector('.mh-title')?.textContent === 'RECOVER UNSAVED WORK' ? modalRefusal(modal).replace(/^AlmostCAD has the /, 'the ') : `a "${modal.querySelector('.mh-title')?.textContent || 'dialog'}" window is open`;
  if (app.mode === 'sketch') return `editing ${app.sketch?.feature?.name || 'a sketch'}`;
  if (app.command?.dlg) return `in the ${app.command.def?.label || ''} dialog`;
  if (app.mode === 'flat') return 'viewing a flat pattern';
  return null;
}

/**
 * The edges a failed fillet or chamfer named as breaking it, as find_geometry numbers them (the body before the
 * step: the same after the failed step is taken off again): " (edges that broke it: Plate1 edges 3, 9)", or ''.
 */
function faultyEdgesText(app, f) {
  const list = app.regen.status.get(f.id)?.faulty;
  if (!list?.length) return '';
  const by = new Map();
  for (const { body, i } of list) {
    const n = bodyName(app, body);
    if (!by.has(n)) by.set(n, []);
    by.get(n).push(i);
  }
  return ` (edges that broke it: ${[...by].map(([n, is]) => `${n} edge${is.length > 1 ? 's' : ''} ${is.sort((a, b) => a - b).join(', ')}`).join('; ')})`;
}

function statusOf(app, f, i) {
  if (i >= app.doc.marker) return { status: 'rolled back' };
  if (f.suppressed) return { status: 'suppressed' };
  const s = app.regen.status.get(f.id);
  if (!s) return { status: 'not computed' };
  const status = s.status === 'warn' ? 'warning' : s.status;
  // a fillet or chamfer that failed: the edges that broke it, as find_geometry numbers them
  const failed = s.status === 'error' && s.faulty?.length ? { failed_edges: s.faulty.map(({ body, i }) => ({ body: bodyName(app, body), edge: i })) } : {};
  // (0.103.0) picks that are gone (dropped, or the one it cannot do without) and picks found twice over, in words
  const said = (list) => list.map((x) => pickWords(app.doc, x, x.body ? bodyName(app, x.body) : null));
  const picks = { ...(s.lost?.length ? { lost_picks: said(s.lost) } : {}), ...(s.ties?.length ? { tied_picks: said(s.ties) } : {}) };
  return s.message ? { status, message: s.message, ...failed, ...picks } : { status, ...failed, ...picks };
}

function featureRow(app, f) {
  const i = app.doc.featureIndex(f.id);
  return { name: f.name, type: f.type, index: i, ...statusOf(app, f, i) };
}

function bodyChanges(app, f) {
  const res = app.regen.status.get(f.id)?.result;
  if (!res) return {};
  const nm = (ids) => [...new Set(ids || [])].map((b) => bodyName(app, b));
  const out = {};
  if (res.created?.length) out.bodies_created = nm(res.created);
  // (0.86.0) a body the feature made is not also one it changed (Insert Frame listed its members under both)
  const made = new Set(res.created || []);
  const changed = (res.modified || []).filter((b) => !made.has(b));
  if (changed.length) out.bodies_modified = nm(changed);
  if (res.removed?.length) out.bodies_removed = nm(res.removed);
  return out;
}

/**
 * (0.86.0) What the solids a feature made or changed are now: size, where they sit (min / max corners) and volume, so
 * the next call can pick a face or sketch on one without asking. Duct fittings answer their openings instead. broken:
 * bodies the kernel cannot measure (a shell that left a shape that is not a whole solid).
 */
async function bodySummaries(app, f, had = null) {
  const res = app.regen.status.get(f.id)?.result;
  if (!res) return {};
  const kindOf = (id) => (app.bodyList || []).find((b) => b.id === id)?.kind;
  const ids = [...new Set([...(res.created || []), ...(res.modified || [])])].filter((id) => app.vp.bodies.has(id) && kindOf(id) !== 'duct');
  if (!ids.length) return {};
  const index = stateIndex(app);
  const rows = [];
  const broken = [];
  for (const id of ids.slice(0, 6)) {
    const mp = await measuredBody(app, index, id);
    if (!mp || !mp.bbox || !Number.isFinite(mp.volume)) { broken.push(bodyName(app, id)); continue; }
    const size = [0, 1, 2].map((k) => mp.bbox.max[k] - mp.bbox.min[k]);
    // (0.113.0 c118f) a surface body: its area (it has no volume)
    rows.push({ name: bodyName(app, id), size: round(size), min: round(mp.bbox.min), max: round(mp.bbox.max), ...(mp.surface ? { surface: true, area_in2: r6(mp.area) } : { volume_in3: r6(mp.volume) }), ...(had && !had.has(id) ? { new: true } : {}) });
  }
  return { ...(rows.length ? { bodies: rows } : {}), ...(ids.length > 6 ? { bodies_more: ids.length - 6 } : {}), ...(broken.length ? { broken } : {}) };
}

/**
 * (0.118.0 B7) A body's mass properties after step `index`, or null when the kernel's answer is that it cannot measure
 * it. A call the engine did not answer (a new engine starting, the design not yet rebuilt in it) is no answer about
 * the body: it is asked again once the design is rebuilt, and only then counted against the body.
 */
async function measuredBody(app, index, bodyId) {
  const k = app.kernel;
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await k.call('massProps', { index, bodyId }); } catch (e) {
      // the geometry itself failed to measure (an OpenCascade error on this shape): that is the answer
      if (!e?.fatal && !/No such body/.test(e?.message || '') && !k.restarting && attempt > 0) return null;
      if (k.restarting) await k.waitReady?.();
      if (k.rebuilt) await k.rebuilt;
      const r = app.regen;
      for (let i = 0; i < 400 && (r?.running || r?.queued); i++) await (r.running || new Promise((res) => setTimeout(res, 10)));
    }
  }
  return null;
}

/**
 * (0.118.0 B7) Of the bodies a Move/Copy left unmeasurable, the ones that were already so before it (a rigid move does
 * not make a whole solid into a broken one): each name, for the step to be kept with a note instead of taken back.
 */
async function brokenBeforeMove(app, f, names) {
  if (f?.type !== 'move' || f.faces?.length) return [];
  const res = app.regen.status.get(f.id)?.result;
  const i = app.doc.featureIndex(f.id);
  const ids = [...new Set([...(res?.created || []), ...(res?.modified || [])])];
  const out = [];
  for (const id of ids) {
    const name = bodyName(app, id);
    if (!names.includes(name)) continue;
    // a copy is `<step>:<body>`; a linked copy's body (`<copy>/<body>`) and a moved body keep their ids
    const src = String(id).startsWith(`${f.id}:`) ? String(id).slice(f.id.length + 1) : id;
    let mp = null;
    try { mp = await app.kernel.call('massProps', { index: i - 1, bodyId: src }); } catch { mp = null; }
    if (!mp || !mp.bbox || !Number.isFinite(mp.volume)) out.push(name);
  }
  return out;
}

/**
 * (0.86.0) A solid made where bodies already are, with no Operation given: refused. The dialog's default
 * then joins it to a body it touches, which a second part was not meant to be, and an AI does not see it happen.
 */
function checkOperationGiven(app, cmd, def, given) {
  if (given.has('op') || !app.vp.bodies.size) return;
  const inp = dialogInputs(cmd).find((x) => x.id === 'op' && (x.type === 'dropdown' || x.type === 'seg'));
  if (!inp || isHidden(inp) || inp.value !== 'join' || !optionsOf(inp).some((o) => o.value === 'new')) return;
  fail(`Operation (op): the design already has bodies, so say what this ${String(def.label).toLowerCase()} does to them: "new" (a body of its own), "join" (one body with the one it touches), "cut" (taken out of it) or "intersect" (only what both have). Left out, it would be joined to a body it touches.`);
}

/** (0.86.0) The parameters that move something: each joint's places (Rev1, Slider1, Planar1_SlideX ...) and each machine axis's. */
function motionParamNames(doc) {
  return doc.features.flatMap((f) => (f.type === 'joint' ? (f.dofs || []).map((d) => d.param) : f.type === 'maxis' ? [f.posParam] : [])).filter(Boolean);
}

/** A joint place set outside its limits: the limit it is held at, in words, else null. */
function heldAtLimit(app, name) {
  const doc = app.doc;
  for (const f of doc.features) {
    if (f.type !== 'joint') continue;
    const d = (f.dofs || []).find((x) => x.param === name);
    if (!d || (!d.minParam && !d.maxParam)) continue;
    const v = doc.paramValue(name);
    const lo = d.minParam ? doc.paramValue(d.minParam) : -Infinity, hi = d.maxParam ? doc.paramValue(d.maxParam) : Infinity;
    if (!Number.isFinite(v) || (v >= lo - 1e-9 && v <= hi + 1e-9)) return null;
    const fmt = (x) => (doc.param(name)?.kind === 'angle' ? app.fmtAng(x) : app.fmtLen(x));
    return `${name} is outside ${f.name}'s limits (${Number.isFinite(lo) ? fmt(lo) : 'no minimum'} to ${Number.isFinite(hi) ? fmt(hi) : 'no maximum'}): the joint is held at its ${v < lo ? 'minimum' : 'maximum'}`;
  }
  return null;
}

/** The user parameters an expression uses ("T", "W / 2" -> W). */
function userParamsIn(app, expr) {
  const out = new Set();
  for (const m of String(expr || '').matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) if (app.doc.param(m[0])?.user) out.add(m[0]);
  return out;
}

/** (0.86.0) Which way each flange or hem wall goes from its edge ("+Z" when along an axis), and where that edge is. */
function flangeRows(app, f) {
  const fl = app.regen.status.get(f.id)?.result?.flanges;
  if (!Array.isArray(fl) || !fl.length) return {};
  return { flanges: fl.map((x) => ({ wall: axisName(x.wall) || round(x.wall), edge_middle: round(x.edge_middle) })) };
}

/**
 * (0.86.0) The frame members a feature made: where each one's line runs and how big it is across, in the world's
 * axes. A member takes its section's up from its sketch, so a beam drawn on an XZ sketch lies on its side; an AI
 * only saw that from the box sizes. An I-shape lying on its side says so, with the input that stands it up.
 */
function memberRows(app, f, sums) {
  if (f.type !== 'frame') return {};
  const res = app.regen.status.get(f.id)?.result;
  const ids = new Set([...(res?.created || []), ...(res?.modified || [])]);
  const AX = ['X', 'Y', 'Z'];
  const rows = [];
  for (const b of app.bodyList || []) {
    if (!ids.has(b.id) || !b.member) continue;
    const m = b.member;
    const name = bodyName(app, b.id);
    const row = { body: name, ...(m.label ? { section: m.label } : {}), from: round(m.a), to: round(m.b) };
    const k = [0, 1, 2].find((i) => Math.abs(Math.abs(m.z[i]) - 1) < 1e-6);
    const size = sums?.bodies?.find((x) => x.name === name)?.size;
    if (k !== undefined && size) {
      row.runs_along = AX[k];
      const across = {};
      for (const i of [0, 1, 2]) if (i !== k) across[AX[i]] = size[i];
      row.across = across;
      // an I-shape (W, S, M, HP) running level, wider across than it is tall: on its side
      if (k !== 2 && /^(W|S|M|HP)\d/i.test(String(m.label || '')) && across.Z !== undefined) {
        const flat = AX[[0, 1].find((i) => i !== k)];
        if (across[flat] > across.Z * 1.1) row.note = `lies on its side: its depth (${round(across[flat])} in) runs along ${flat}. Rotation (rot) 90 deg stands it up (depth up)`;
      }
    }
    rows.push(row);
    if (rows.length >= 12) break;
  }
  return rows.length ? { members: rows } : {};
}

/** (0.86.0) Where a construction plane or axis is, so the next call can use it without a sketch on it to find out. */
async function constructionRow(app, f) {
  try {
    if (f.type === 'cplane') {
      const { frame } = await app.kernel.call('frame', { index: app.doc.marker, plane: { kind: 'cplane', id: f.id } });
      return frame ? { plane: frameRow(frame) } : {};
    }
    if (f.type === 'caxis') {
      const ax = await app.kernel.call('axisLine', { index: app.doc.marker, axis: { kind: 'caxis', id: f.id } });
      return ax?.o ? { axis: { point: round(ax.o), direction: round(ax.d) } } : {};
    }
    // 0.113.0 c113p: where a construction point is
    if (f.type === 'cpoint') { const p = app.regen.points?.get(f.id); return p ? { point: round(p) } : {}; }
  } catch { /* its own status says what is wrong with it */ }
  return {};
}

/** (0.86.0) The point of a plan polyline (x, y of each point) nearest q. */
function nearestOnPolyline(pts, q) {
  let best = null, bd = Infinity;
  for (let i = 0; i + 1 < (pts || []).length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2)) : 0;
    const p = [a[0] + dx * t, a[1] + dy * t];
    const dd = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (dd < bd) { bd = dd; best = p; }
  }
  return best || q;
}

/** (0.86.0) A file the system could not read, in a sentence (ENOENT, EACCES ... are not words an AI can act on). */
function plainFileError(e, file) {
  const m = String(e?.message || e || '');
  const code = e?.code || (/\b(ENOENT|EACCES|EPERM|EISDIR|EBUSY)\b/.exec(m) || [])[1];
  const why = { ENOENT: `No file at ${file}`, EACCES: `${file} cannot be read (Windows refuses access to it)`, EPERM: `${file} cannot be read (Windows refuses access to it)`, EISDIR: `${file} is a folder, not a file`, EBUSY: `${file} is open in another program: close it there and try again` }[code];
  if (!why) return e;
  const out = new Error(why);
  out.code = code;
  return out;
}

/**
 * (0.86.0) A feature warning that means the AI's call did not make what it asked for: the words to refuse it with, or
 * null for a warning that can stand.
 */
function aiWrongWarning(cmdId, message) {
  if (/removes nothing/i.test(message)) return `the cut removes nothing: ${cutHint(cmdId)}`;
  if (/Both edges of one side of the sheet were selected/i.test(message)) return 'the picks include both the top and the bottom edge of one side of the sheet, so one flange was made there and it went the way the first pick says. Pick the edges of one face: {"body": "<sheet>", "edges": {"on_face": {"normal": [0, 0, 1]}}} takes the top face\'s edges, and a flange on a top edge stands up.';
  if (/does not match the rule thickness/i.test(message)) return `${message.replace(/;.*$/, '')}: pick the rule of the body's gauge, or a broad face of the sheet (the thickness is measured through the face picked: an end face measures the part's width).`;
  if (/rip gap .* less than twice the sheet thickness/i.test(message)) return message;
  return null;
}

/**
 * (0.86.0) A rip an AI makes without a gap gets one the walls clear at: twice the sheet's thickness (1/16 left an 18
 * ga box's walls touching, and its flat pattern kept bends there). A gap given that is less is refused. -> a note
 */
function ripGap(app, cmd, given) {
  const it = cmd.edges?.items?.[0];
  const body = it ? (app.bodyList || []).find((b) => b.id === it.bodyId) : null;
  const T = body?.meta?.sheet?.T;
  const inp = dialogInputs(cmd).find((x) => x.id === 'gap' && x.type === 'value');
  if (!(T > 0) || !inp) return null;
  const need = Math.ceil((2 * T) * 64 - 1e-9) / 64; // up to the next 1/64
  if (given.has('gap')) {
    if (inp.ok && inp.value < 2 * T - 1e-9) fail(`Gap (gap): ${app.fmtLen(inp.value)} is less than twice the sheet's thickness (2 x ${r6(T)} = ${r6(2 * T)} in): the walls would still touch and the flat pattern would keep a bend there. Give ${app.fmtLen(need)} or more.`);
    return null;
  }
  if (inp.ok && inp.value >= 2 * T - 1e-9) return null;
  inp.setExpr(`${r6(need)} in`);
  return `gap: ${app.fmtLen(need)}, twice the sheet's thickness rounded up (the default 1/16 leaves the walls of a sheet this thick touching)`;
}

/** What to say when a cut takes nothing off. */
function cutHint(cmdId) {
  if (cmdId === 'extrude') return 'it runs out of the face it is sketched on, away from the metal (a positive distance goes along the sketch plane\'s normal, out of a face). Give a negative distance (d1) to cut into the body, or check that the profile is over it.';
  if (cmdId === 'hole') return 'it does not reach into a body: check the points, the depth and flip.';
  return 'it does not reach into a body: check where it is and which way it goes.';
}

/** (0.86.0) The error of an add_feature that added nothing says so (undoing after it would take back an earlier feature). */
function nothingAdded(e) {
  if (e && typeof e.message === 'string' && !/nothing to undo|nothing was added|removed again/i.test(e.message)) {
    e.message = `${e.message.replace(/\s+$/, '')} (Nothing was added, so there is nothing to undo.)`;
  }
  return e;
}

/**
 * (0.86.0) A hole an AI makes without saying which way it goes is drilled into the metal. From a sketch it drills
 * against the sketch plane's normal: right from a sketch on a plate's top face, but out of a plate sketched on the
 * plane under it (a plate extruded up from XY), where it would only nick the metal. Looks 0.005 in along each point's
 * line both ways; when every point runs out of the metal its own way and into it the other way, the hole is flipped
 * (a note says so). Points that disagree are refused: they go in two holes.
 */
async function holeIntoMetal(app, cmd) {
  const items = cmd.pts?.items || [];
  const flipInp = dialogInputs(cmd).find((x) => x.id === 'flip' && x.type === 'check');
  if (!items.length || !flipInp) return null;
  const rows = [];
  for (const it of items) {
    if (it.kind !== 'sketchPoint') return null;
    const fr = app.regen.sketches.get(it.sketch)?.frame;
    const sf = app.doc.feature(it.sketch);
    const p2 = sf?.sk ? pt(sf.sk, it.id) : null;
    if (!fr || !p2) return null;
    const P = [0, 1, 2].map((k) => fr.o[k] + fr.x[k] * p2[0] + fr.y[k] * p2[1]);
    const nm = (sf.sk.names || []).find(([, id]) => id === it.id)?.[0] || it.id;
    rows.push({ P, n: fr.n, name: nm });
  }
  const eps = 0.005;
  const along = flipInp.value ? 1 : -1; // the hole drills along -n, +n when flipped
  const probe = (s) => rows.map(({ P, n }) => [0, 1, 2].map((k) => P[k] + s * along * n[k] * eps));
  const index = stateIndex(app);
  const own = (await app.kernel.call('insidePoints', { index, points: probe(1) })).inside;
  const other = (await app.kernel.call('insidePoints', { index, points: probe(-1) })).inside;
  const wrong = rows.filter((_, k) => !own[k] && other[k]);
  if (!wrong.length) return null;
  if (rows.some((_, k) => own[k])) {
    fail(`flip: the holes at ${rows.filter((_, k) => own[k]).map((r) => r.name).join(', ')} drill into the metal from this sketch, and the ones at ${wrong.map((r) => r.name).join(', ')} only do the other way. Make them as two holes, the second with flip: ${!flipInp.value}.`);
  }
  // every point with metal on either side has it on the other side only (points with none either way stay in air)
  flipInp.value = !flipInp.value;
  cmd.dlg._changed('flip');
  return `flip: ${flipInp.value} - from this sketch the hole drills ${flipInp.value ? 'along' : 'against'} the sketch plane's normal, which is the way into the metal at its points (the other way runs out of the part).`;
}

/**
 * A duct fitting's openings for an answer (0.85.0): which way each faces and its width runs (as +X ... -Z when along an
 * axis), its size and centre, and whether it is free (open) or what is on it. null for a body with no openings.
 */
function ductOpeningRows(app, bodyId) {
  let ends = [];
  try { ends = ductEnds(app).filter((e) => e.bodyId === bodyId); } catch { return null; }
  if (!ends.length) return null;
  return ends.map((e) => ({
    end: e.id, faces: axisName(e.n), width_dir: axisName(e.x),
    size: e.shape === 'round' ? `${r6(e.dia)} dia` : `${r6(e.w)}x${r6(e.d)}`, center: round(e.o),
    ...(e.open ? { open: true } : { connected_to: e.takenBy ? bodyName(app, e.takenBy) : 'the duct it taps' }),
  }));
}

/** add_feature / edit_feature of a duct fitting: {openings} of the body it made (the next fitting connects to one). */
function fittingOpenings(app, f) {
  if (f?.type !== 'duct') return {};
  const made = app.regen.status.get(f.id)?.result?.created || [];
  const id = made.find((b) => (app.bodyList || []).some((x) => x.id === b && x.kind === 'duct')) || f.id;
  const rows = ductOpeningRows(app, id);
  return rows ? { openings: rows } : {};
}

function bodyName(app, id) {
  return app.vp.bodies.has(id) || app.doc.data.bodies[id] ? app.doc.bodyState(id).name || id : id;
}

function bodyRows(app) {
  // (0.118.0 B8x) a name more than one body has (linked copies, pattern copies) comes with each body's id: the tools
  // take the id where the name is not enough
  const count = new Map();
  for (const id of app.vp.bodies.keys()) { const n = String(app.doc.bodyState(id).name || id).toLowerCase(); count.set(n, (count.get(n) || 0) + 1); }
  return [...app.vp.bodies.entries()].map(([id, b]) => {
    const st = app.doc.bodyState(id);
    const info = app.bodyList?.find((x) => x.id === id);
    const bb = b.mesh?.geometry?.boundingBox;
    const row = { name: st.name || id, ...(count.get(String(st.name || id).toLowerCase()) > 1 ? { id, path: bodyPath(app, id) } : {}), kind: info?.kind || b.kind || 'solid', visible: st.visible !== false };
    if (bb) {
      const size = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z];
      row.size = size.map((v) => r3(v));
      row.size_display = size.map((v) => app.fmtLen(v)).join(' x ');
      row.min = [bb.min.x, bb.min.y, bb.min.z].map(r3);
    }
    if (info?.meta?.sheet) row.sheet = `${info.meta.sheet.name || 'sheet'} (${r6(info.meta.sheet.T)}")`;
    if (info?.member?.label) row.section = info.member.label;
    // anchored: the body it rides on (Move/Copy and machine axes carry it along)
    const a = app.anchorOf?.(id);
    if (a) row.rides_on = app.doc.bodyState(a).name || a;
    // the component it is in (none: the top level)
    const c = app.compOfBody(id);
    if (c) row.component = app.compLabel(c);
    return row;
  });
}

function planeDesc(app, plane) {
  if (!plane) return null;
  if (plane.kind === 'origin') return plane.comp ? { plane: plane.name, component: app.compById(plane.comp) ? app.compLabel(plane.comp) : 'deleted' } : plane.name;
  if (plane.kind === 'cplane') return { plane: app.doc.feature(plane.id)?.name || plane.id };
  if (plane.kind === 'face') return { face_of: bodyName(app, plane.ref?.body) };
  return plane.kind;
}

function paramRow(app, name) {
  const doc = app.doc;
  const p = doc.param(name);
  if (!p) return { name, missing: true };
  const r = doc.evalParams().get(name);
  const ok = r && !r.error && Number.isFinite(r.value);
  const o = { name, expression: p.expr, value: ok ? r6(r.value) : r?.text !== undefined && !r.error ? r.text : null, kind: p.kind }; // (0.113.0 c114c: a text parameter's words)
  if (ok && p.kind === 'length') o.display = app.fmtLen(r.value);
  if (r?.error) o.error = r.error;
  if (p.comment) o.comment = p.comment;
  if (!p.user && p.owner) o.feature = doc.feature(p.owner)?.name || null;
  return o;
}

function featuresUsing(app, name) {
  const set = new Set([name, ...app.doc.dependents(name)]);
  return app.doc.features.filter((f) => [...Doc.featureParams(f)].some((p) => set.has(p)) || Object.values(f.dims || {}).some((p) => set.has(p))).map((f) => f.name);
}

function dimRow(app, d) {
  const p = app.doc.param(d.param);
  const v = app.doc.paramValue(d.param);
  const o = { parameter: d.param, id: d.id, type: d.t, expression: p?.expr ?? null, value: r6(v) };
  if (Number.isFinite(v)) o.display = d.t === 'angle' ? app.fmtAng(v) : app.fmtLen(v);
  o.on = [d.a, d.b].filter(Boolean);
  return o;
}

function regionRows(sd) {
  const regions = sd?.regions || [];
  const outer = new Set(outerRegions(regions));
  return regions.map((r, i) => ({
    index: i, area: r6(r.area), inside_point: round(r.sample),
    ...(r.bbox ? { bbox: { min: round(r.bbox.min), max: round(r.bbox.max) } } : {}),
    holes: r.holes?.length || 0, outer: outer.has(r),
  }));
}

function sketchResult(app, fid, gen) {
  const f = app.doc.feature(fid);
  const i = app.doc.featureIndex(fid);
  const sd = app.regen.sketches.get(fid);
  const out = {
    sketch: f.name, ...statusOf(app, f, i),
    plane: frameRow(sd?.frame),
    names: gen?.names || {},
    dimensions: (gen?.dims || []).map((id) => f.sk.dims.find((d) => d.id === id)).filter(Boolean).map((d) => dimRow(app, d)),
    degrees_of_freedom: sd?.solve?.dof ?? null,
    regions: regionRows(sd),
  };
  if (gen?.warnings?.length) out.warnings = gen.warnings;
  if (gen?.auto) out.auto_constrain = gen.auto; // (0.113.0)
  if (out.regions.length) out.note = 'Profiles: {"sketch": "<name>", "region": <index>} or "outer" (default: regions that are not holes of another).';
  return out;
}

/** Expression context for applySketchSpec inside a commit (frame: the sketch plane, for {"world": [x, y, z]} points). */
function sketchEnv(doc, fid, names, frame = null) {
  const check = (expr, kind) => {
    let v;
    try { v = doc.evalExpr(expr, kind); } catch (e) { throw new SketchSpecError(`"${expr}": ${e.message}`); }
    if (!Number.isFinite(v)) throw new SketchSpecError(`"${expr}" is not a valid ${kind}`);
    return v;
  };
  return {
    names,
    len: (e) => check(e, 'length'),
    ang: (e) => check(e, 'angle'),
    newParam: (expr, kind) => { check(expr, kind); return doc.newParam(expr, kind, fid); },
    world: frame ? (p) => {
      const d = [p[0] - frame.o[0], p[1] - frame.o[1], p[2] - frame.o[2]];
      return [d[0] * frame.x[0] + d[1] * frame.x[1] + d[2] * frame.x[2], d[0] * frame.y[0] + d[1] * frame.y[1] + d[2] * frame.y[2]];
    } : null,
  };
}

/** The sketch plane in model coordinates. */
function frameRow(frame) {
  if (!frame) return null;
  return { origin: round(frame.o), u_axis: round(frame.x), v_axis: round(frame.y), normal: round(frame.n), note: 'model point = origin + u * u_axis + v * v_axis' };
}

function trimForOutput(o, depth = 0) {
  if (Array.isArray(o)) {
    const a = o.slice(0, 50).map((x) => trimForOutput(x, depth + 1));
    if (o.length > 50) a.push(`... ${o.length - 50} more`);
    return a;
  }
  if (typeof o === 'number') return r6(o);
  if (!o || typeof o !== 'object') return o;
  if (depth > 6) return '...';
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || typeof v === 'function') continue;
    if (k === 'data' && typeof v === 'string' && v.length > 200) { out[k] = `(${v.length} characters)`; continue; }
    out[k] = trimForOutput(v, depth + 1);
  }
  return out;
}

function checkNewFeatureName(app, name, except = null) {
  const n = String(name ?? '').trim();
  if (!n) fail('name: must not be empty');
  if (app.doc.features.some((f) => f.id !== except && lc(f.name) === lc(n))) fail(`A feature is already named "${n}"`);
}

function findCommandDef(app, command) {
  const k = lc(command);
  const def = app.cmds.get(command) || [...app.cmds.values()].find((c) => lc(c.id) === k || lc(c.label) === k);
  if (!def) fail(`No command "${command}" (list_commands lists them)`);
  if (!def.edits) {
    if (def.id === 'sketch.create') fail('Sketches are made with create_sketch');
    fail(`${def.label} is not a modeling command (list_commands lists those)`);
  }
  return def;
}

function editCommand(app, f) {
  return [...app.cmds.values()].find((c) => c.edits === f.type && (!c.editsWhen || c.editsWhen(f))) || null;
}

/**
 * Dialog inputs in order; custom pickers come from the command's automationInputs(): {id, label, type, apply(v)}. Rows
 * an automation input sets for them (noAuto: the Fillet's Radius Points rows, set by its points input) are left out.
 */
function dialogInputs(cmd) {
  const extra = cmd.automationInputs?.() || [];
  // (0.114.0) a custom row that takes a value of its own (an Insert command's file: a path) is an input too
  const own = [...cmd.dlg.inputs.values()].filter((i) => i.type === 'custom' && typeof i.apply === 'function' && !extra.includes(i));
  return [...cmd.dlg.order.filter((i) => i.type !== 'custom' && !i.noAuto), ...own, ...extra];
}

function lookupInput(cmd, all, key) {
  const k = String(key);
  // (0.86.0) the cylinder's size is its diameter (the input was named r, which an AI read as a radius)
  if (cmd.def?.id === 'cylinder' && /^(r|radius)$/i.test(k)) fail('Cylinder has no radius input: its size is "dia", the diameter (a cylinder 6 in across is "dia": "6 in")');
  let inp = all.find((i) => i.id === k) || all.find((i) => lc(i.id) === lc(k));
  if (inp) return inp;
  const byLabel = all.filter((i) => norm(i.label) && norm(i.label) === norm(k));
  if (byLabel.length === 1) return byLabel[0];
  if (byLabel.length > 1) fail(`"${k}" is the label of several ${cmd.def.label} inputs: use an id (${byLabel.map((i) => i.id).join(', ')})`);
  fail(`${cmd.def.label} has no input "${k}". Inputs: ${all.map((i) => i.id).join(', ')} (describe_command shows them)`);
  return null;
}

function isHidden(inp) {
  const row = inp.row;
  if (!row) return false;
  if (row.style?.display === 'none') return true;
  const g = row.closest?.('.dgroup');
  return !!(g && g.style.display === 'none');
}

function optionsOf(inp) {
  if (inp.type === 'dropdown' && inp.el?.options) return [...inp.el.options].map((o) => ({ value: o.value, label: o.textContent }));
  return (inp.options || []).map((o) => ({ value: o.value, label: o.label ?? String(o.value) }));
}

function describeInputs(app, cmd) {
  return dialogInputs(cmd).map((inp) => {
    const o = { id: inp.id, label: inp.label || inp.id, type: inp.type };
    if (inp.type === 'value') { o.kind = inp.kind; o.expression = inp.expr; if (inp.ok) o.value = r6(inp.value); }
    else if (inp.type === 'dropdown' || inp.type === 'seg') { o.value = inp.value; o.options = optionsOf(inp); }
    else if (inp.type === 'check') o.value = !!inp.value;
    else if (inp.type === 'text') o.value = inp.value;
    else if (inp.type === 'selection') {
      // (0.86.0) Press Pull's pick takes an edge by hand (a fillet drag); through AI control it is refused, so it is not listed
      o.accepts = [...(inp.filter || [])].filter((k) => !(cmd.id === 'presspull' && k === 'edge')).map((k) => ACCEPTS[k] || k);
      o.multiple = !!inp.multi;
      o.required = (inp.min ?? 1) > 0;
      o.prompt = inp.prompt;
      if (inp.items?.length) o.current = inp.items.map((it) => describeItem(app, it)).filter(Boolean);
    }
    if (inp.hint) o.hint = inp.hint;
    if (isHidden(inp)) o.shown = false;
    return o;
  });
}

function invalidText(cmd) {
  // the command refuses (a grounded component, an anchor loop): its own words
  const why = cmd.dlg.blocked?.();
  if (why) return `${cmd.def.label}: ${why}`;
  const bad = [];
  for (const i of cmd.dlg.inputs.values()) {
    if (isHidden(i) || i.valid()) continue;
    const name = `${i.label || i.id} (${i.id})`;
    if (i.type === 'selection') bad.push(`${name} needs ${i.min > 1 ? `${i.min} items` : 'a selection'}: ${i.prompt}`);
    else if (i.type === 'value') bad.push(`${name} "${i.expr}" is not valid`);
    else bad.push(i.hint ? `${name}: ${i.hint}` : name);
  }
  return `${cmd.def.label} cannot finish: ${bad.join('; ') || 'an input is invalid'}`;
}

function exprFor(v, kind, label) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) fail(`${label}: not a number`);
    if (kind === 'length') return `${r6(v)} in`;
    if (kind === 'angle') return `${r6(v)} deg`;
    return String(r6(v));
  }
  if (typeof v === 'string' && v.trim()) return v.trim();
  fail(`${label}: a number or an expression string`);
  return '';
}

function toBool(v, label) {
  if (typeof v === 'boolean') return v;
  if (v === 1 || v === 0) return !!v;
  const s = lc(v);
  if (['true', 'yes', 'on'].includes(s)) return true;
  if (['false', 'no', 'off'].includes(s)) return false;
  fail(`${label}: true or false`);
  return false;
}

function sameSel(a, b) {
  if (a.kind !== b.kind) return false;
  // (0.86.0) a profile's key is made of its sketch's own ids, so two sketches can give the same one: the sketch counts too
  if (a.key && b.key) return a.key === b.key && (a.sketch ?? null) === (b.sketch ?? null);
  return a.bodyId === b.bodyId && a.i === b.i && a.id === b.id && a.sketch === b.sketch;
}

/** A resolved item in the form the input takes (a face picks its body, a 3D point becomes a vertex pick...). */
function adaptKind(app, it, inp, label) {
  const f = inp.filter;
  if (!f) return it;
  const has = (k) => f.has(k);
  const asVertex = (p) => ({ kind: 'vertex', p, bodyId: null, key: `vtx:${p.map((x) => x.toFixed(6)).join(',')}` });
  switch (it.kind) {
    case 'sketchCurve':
      if (has('sketchCurve') || (has('sketchLine') && it.t === 'line')) return it;
      if (has('sketchLine')) fail(`${label}: takes sketch lines; ${it.id} is a ${it.t}`);
      break;
    case 'face':
      if (has('face')) return it;
      // (0.86.0) the face's point goes with the body: a frame member's end face picks that end (it was the start)
      if (has('body')) return { kind: 'body', bodyId: it.bodyId, ...(it.p ? { p: it.p } : {}) };
      break;
    case 'edge':
      if (has('edge')) return it;
      if (has('body') && it.bodyId) return { kind: 'body', bodyId: it.bodyId, ...(it.p ? { p: it.p } : {}) };
      break;
    case 'point':
      if (has('point')) return it;
      if (has('vertex')) return asVertex(it.p);
      break;
    case 'sketchPoint':
      if (has('sketchPoint')) return it;
      if (has('vertex')) return asVertex(it.p);
      if (has('point')) return { kind: 'point', p: it.p, ref: { kind: 'stored' }, key: `pt:${it.p.map((x) => x.toFixed(6)).join(',')}` };
      break;
    case 'vertex':
      if (has('vertex')) return it;
      if (has('point')) return { kind: 'point', p: it.p, ref: { kind: 'stored' }, key: `pt:${it.p.map((x) => x.toFixed(6)).join(',')}` };
      if (has('body') && it.bodyId) return { kind: 'body', bodyId: it.bodyId, p: it.p };
      break;
    case 'snap': // 0.113.0 c114j: a joint origin for a joint's snap box (it takes faces and edges)
      if (it.snap?.kind === 'jorigin' && (has('face') || has('edge'))) return it;
      break;
    default:
      if (has(it.kind)) return it;
  }
  fail(`${label} takes ${[...f].map((k) => ACCEPTS[k] || k).join(' or ')}; got ${JSON.stringify(describeItem(app, it))}`);
  return it;
}

/** A selection item as a reference (the format the tools take). */
function describeItem(app, it) {
  if (!it) return null;
  const skName = (id) => app.doc.feature(id)?.name || id;
  switch (it.kind) {
    case 'body': return { body: bodyName(app, it.bodyId) };
    case 'face': return { body: bodyName(app, it.bodyId), face: it.i ?? 'stored' };
    case 'edge': return { body: bodyName(app, it.bodyId), edge: it.i ?? 'stored' };
    case 'vertex': return it.bodyId ? { body: bodyName(app, it.bodyId), vertex: { near: round(it.p) } } : { point: round(it.p) };
    case 'profile': {
      const regions = app.regen.sketches.get(it.sketch)?.regions || [];
      const k = regions.findIndex((r) => r.key === it.key);
      return { sketch: skName(it.sketch), region: k >= 0 ? k : 'stored' };
    }
    case 'sketchCurve': return { sketch: skName(it.sketch), curve: it.id };
    case 'sketchPoint': return { sketch: skName(it.sketch), point: it.id === '_o' ? 'origin' : it.id };
    case 'plane': return it.ref?.kind === 'origin' ? it.ref.name : { plane: app.doc.feature(it.ref?.id)?.name || it.ref?.id || 'stored' };
    case 'axis': return it.ref?.kind === 'origin' ? it.ref.name : { axis: app.doc.feature(it.ref?.id)?.name || it.ref?.id || 'stored' };
    case 'point': return { point: round(it.p) };
    case 'ductEnd': return { body: bodyName(app, it.bodyId), end: it.end };
    default: return { kind: it.kind };
  }
}

/** A named body that is a Flat Development (a flat surface body): its id, else null. */
function flatSurfaceOf(app, body) {
  if (body === undefined || body === null || body === '' || !app.flatSurfaceDXF) return null;
  let id;
  try { id = findBody(app, body); } catch { return null; }
  const b = (app.bodyList || []).find((x) => x.id === id);
  return b?.kind === 'surface' && b.meta?.flat ? id : null;
}
function sheetBodyId(app, body) {
  const sheets = (app.bodyList || []).filter((b) => b.kind === 'sheet' && app.vp.bodies.has(b.id));
  if (body === undefined || body === null || body === '') {
    if (sheets.length === 1) return sheets[0].id;
    fail(sheets.length ? `body: which sheet metal body (${sheets.map((b) => bodyName(app, b.id)).join(', ')})` : 'There are no sheet metal bodies');
  }
  const id = findBody(app, body);
  if (!sheets.some((b) => b.id === id)) fail(`${bodyName(app, id)} is not a sheet metal body (nor a Flat Development: SURFACE > CREATE > Flat Development lays a surface flat, and flat_dxf writes that)`);
  return id;
}

function sameFile(a, b) {
  return !!a && !!b && String(a).replace(/\//g, '\\').toLowerCase() === String(b).replace(/\//g, '\\').toLowerCase();
}

/** A smaller copy of a picture (PNG or JPG bytes) to look at: at most `max` pixels on its long side, as base64. */
async function previewOf(bytes, mime, max = 768) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new AutomationError('the picture could not be read back')); img.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const type = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    const data = c.toDataURL(type, 0.9);
    return { image: data.slice(data.indexOf(',') + 1), mime: type, width: c.width, height: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}


// ───────────────────────────── the takeoff tool's edits ─────────────────────────────

/** An item's pieces as the takeoff tool hands them out: each with the reference "edit" takes. */
/**
 * (0.91.0) The takeoff's duct hangers (TAKEOFF > MODIFY > HANGERS): list them (a line's or all), lay them out (a line or
 * every built line, SMACNA's spacing and sizes), add one by hand, move one along its line, delete one. What each is is
 * worked out from its duct (hangers.js): the shop's hanger type, rods up to the structure, the trapeze sized by its load.
 */
function takeoffHangers(w, action, { item, point, value, key }) {
  // (an edit puts a new job in the workspace: w.job, read after it, never one kept from before)
  const job = w.job;
  const r1 = (v) => Math.round(v * 10) / 10;
  const lineOf = (v, what) => {
    if (typeof v !== 'string' || !v.trim()) fail(`${what}: a duct line ("run:SA-1" or "SA-1")`);
    const id = v.startsWith('run:') ? v.slice(4) : v;
    if (!job.runs.some((r) => r.id === id)) fail(`${what}: ${id} is no duct line of the takeoff (${job.runs.slice(0, 12).map((r) => r.id).join(', ')}${job.runs.length > 12 ? ', ...' : ''})`);
    if (!w.isBuilt(`run:${id}`)) notBuilt(w, `run:${id}`, `${what}: `);
    return id;
  };
  const hangerOf = (k) => {
    if (typeof k !== 'string' || !k.trim()) fail('key: the hanger ("H-3", or its id from action "hangers")');
    const hp = w.hangerList.find((x) => x.label === k.trim() || x.id === k.trim());
    const h = job.hangers?.items?.find((x) => x.id === (hp?.id || k.trim()));
    if (!h) fail(`key: "${k}" is no hanger of the takeoff${w.hangerList.length ? ` (action "hangers" lists them: ${w.hangerList.slice(0, 8).map((x) => x.label).join(', ')}${w.hangerList.length > 8 ? ', ...' : ''})` : ' (none is laid out: action "layout_hangers")'}`);
    return h;
  };
  const along = (v, id, what) => {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v))) fail(`${what}: inches along the duct line from its start`);
    const L = hangerLanding(job, id, [0, 0])?.L ?? 0;
    const s = Number(v);
    if (s < 0 || s > L + 0.5) fail(`${what}: ${r1(s)} is off ${id}, which runs ${r1(L)} inches (0 to ${r1(L)})`);
    return s;
  };
  const strap = (k) => (k ? `${k.startsWith('1.5x') ? '1 1/2' : k.split('x')[0]}" ${k.split('x')[1]} ga strap` : 'to be sized');
  const view = (hp) => ({
    hanger: hp.label, id: hp.id, line: hp.run, along_in: r1(hp.s), ...(hp.hand ? { placed_by_hand: true } : {}),
    ...(hp.off ? { off_its_duct: true } : {
      duct: sizeText(hp.size), type: hp.type,
      rods: (hp.rods || []).map((r) => ({ diameter: rodText(r.dia), length_in: r.len, at_in: r.xy.map(r1) })),
      ...(hp.type === 'trapeze' ? { trapeze: { member: hp.member?.name || 'special analysis', between_rods_in: r1(hp.member?.len || 0), cut_in: r1(hp.member?.cut || 0) } } : {}),
      ...(hp.type === 'band' ? { band: strap(hp.band?.strap) } : {}),
      ...(hp.type === 'strap' && hp.strap ? { straps: { count: hp.strap.count, size: strap(hp.strap.size), length_in: r1(hp.strap.len || 0) } } : {}),
      load_lb: hp.load, spacing_in: hp.spacing, spacing_from: hp.bySpec ? `the spec${hp.bySpec === 'the spec' ? '' : ` (${hp.bySpec})`}` : `SMACNA ${hp.source?.[0] || ''}`.trim(),
    }),
    ...(hp.special ? { special: hp.special } : {}),
  });
  const list = (lines = null) => {
    const J = w.job;
    const R = hangerRules(w.std, J);
    const mine = w.hangerList.filter((x) => !lines || lines.includes(x.run));
    const built = J.runs.filter((r) => !r.leftOut && w.isBuilt(`run:${r.id}`));
    const none = built.filter((r) => !w.hangerList.some((x) => x.run === r.id)).map((r) => r.id);
    return {
      laid_out_on: J.hangers?.laid || null, every_line: !!J.hangers?.all,
      rules: {
        rectangular: { type: R.rect.type, spacing_in: R.rect.spacing, ...(R.rect.bySpec ? { the_shops_in: R.rect.shop } : {}) },
        round: { type: R.round.type, spacing_in: R.round.spacing, ...(R.round.bySpec ? { the_shops_in: R.round.shop } : {}) },
        flex_support_in: R.flex, rods_out_from_duct_in: R.rodOut, trapeze_member: R.member, upper_attachment: R.upper,
        ...(R.spec ? { spec: { ...(R.spec.spacing ? { spacing_in: R.spec.spacing } : {}), ...(R.spec.round ? { round_in: R.spec.round } : {}), ...(R.spec.label ? { page_label: R.spec.label } : {}) } } : {}),
      },
      count: mine.length, ...(mine.some((x) => x.special) ? { special: mine.filter((x) => x.special).length } : {}),
      hangers: mine.slice(0, 200).map(view), ...(mine.length > 200 ? { more: mine.length - 200 } : {}),
      ...(!lines && none.length ? { built_lines_without_hangers: none.slice(0, 40) } : {}),
      problems: w.problems.filter((p) => p.kind === 'hangers' && (!lines || p.items?.some((k) => lines.includes(k.slice(4))))).slice(0, 30).map((p) => ({ severity: p.sev === 'warn' ? 'warning' : p.sev === 'info' ? 'note' : 'error', text: p.text, ...(p.sub ? { detail: p.sub } : {}) })),
      note: 'Spacing and sizes from SMACNA\'s HVAC Duct Construction Standards (4th ed. 2020) Tables 5-1 to 5-4 and S4.0, at the shop\'s settings (Preferences > Takeoff Standards > Hangers) - the spec\'s spacing where it is tighter (Read Spec). Lengths in inches; along_in from the line\'s start.',
    };
  };
  if (action === 'hangers') {
    if (!w.shown) fail('Nothing is built yet (action "all" builds everything): hangers hang built duct lines');
    const lines = item !== undefined ? [lineOf(item, 'item')] : null;
    if (!w.job.hangers) return { ...list(lines), note: 'No hangers are laid out yet: action "layout_hangers" lays them out on every built duct line (item: one line).' };
    return list(lines);
  }
  if (!w.shown) fail('Nothing is built yet (action "all" builds everything): hangers hang built duct lines');
  if (action === 'layout_hangers') {
    const lines = item !== undefined ? [lineOf(item, 'item')] : null;
    const r = w.layoutHangersNow(lines);
    if (!r) fail(w.mod.lastWhy || 'The hangers could not be laid out');
    return { hung: r.hangers, lines: r.lines, ...(r.special ? { past_smacnas_tables: r.special } : {}), ...list(lines), undo: 'One undo step; the hangers placed by hand are kept.' };
  }
  if (action === 'add_hanger') {
    const id = lineOf(item, 'item');
    let at = null;
    if (point !== undefined) {
      if (!Array.isArray(point) || point.length !== 2 || point.some((x) => x === null || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x)))) fail('point: [x, y] in inches in plan, on the duct line');
      const land = hangerLanding(job, id, point.map(Number));
      const r = job.runs.find((x) => x.id === id);
      const half = Math.max(...r.segs.map((sg) => sg.size?.w || 0)) / 2 + 6;
      if (land.off > half) fail(`point: [${point.join(', ')}] is ${r1(land.off)} inches off ${id} (more than half its width plus 6 inches): give a point on the line`);
      at = land.s;
    } else at = along(value, id, 'value');
    const hid = w.mod.addHangerHere(id, null, { at });
    if (!hid) fail(w.mod.lastWhy || 'The hanger could not be added');
    const hp = w.hangerList.find((x) => x.id === hid);
    return { added: hp ? view(hp) : { id: hid, line: id, along_in: r1(at) }, ...list([id]), undo: 'One undo step. It is placed by hand: Lay Out Hangers keeps it.' };
  }
  if (action === 'move_hanger') {
    const h = hangerOf(key);
    const s = along(value, h.run, 'value');
    if (Math.abs(s - h.s) < 0.125) return { changed: false, ...list([h.run]), note: 'It is there already; nothing was changed.' };
    if (!w.mod.moveHanger(h.id, s)) fail(w.mod.lastWhy || 'The hanger could not be moved');
    const hp = w.hangerList.find((x) => x.id === h.id);
    return { moved: hp ? view(hp) : { id: h.id }, ...list([h.run]), undo: 'One undo step. It is placed by hand from now on: Lay Out Hangers keeps it.' };
  }
  // delete_hanger
  const h = hangerOf(key);
  const label = w.hangerList.find((x) => x.id === h.id)?.label || h.id;
  if (!w.mod.deleteHangers([h.id])) fail(w.mod.lastWhy || 'The hanger could not be deleted');
  return { deleted: label, ...list([h.run]), undo: 'One undo step. The hanger check says when a line is left short of hangers; Lay Out Hangers puts them back.' };
}

function takeoffPieces(w, item, { choices = false } = {}) {
  if (typeof item !== 'string' || !item.includes(':')) fail('item: an item key such as "run:SA-1", "vav:VAV-1", "terminal:D1"');
  if (!w.isBuilt(item)) notBuilt(w, item);
  const m = w.tm.item(item);
  if (item.startsWith('run:')) staleOf(w).runs.delete(item.slice(4));
  const r6 = (v) => Math.round(v * 1e3) / 1e3;
  const out = m.pieces.map((p) => {
    const ref = refOf(p, item);
    const o = { ref, kind: p.kind, size: p.size ? sizeText(p.size) : '' };
    if (p.a && p.b) { o.from_in = p.a.map(r6); o.to_in = p.b.map(r6); o.length_in = r6(Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2])); }
    if (p.at) o.at_in = p.at.map(r6);
    if (p.kind === 'elbow') { o.angle_deg = r6((p.angle * 180) / Math.PI); o.type = p.mitered ? 'mitered' : 'radius'; }
    if (p.kind === 'transition') { o.from_size = sizeText(p.sizeA); o.to_size = sizeText(p.sizeB); if (p.offset) o.rise_in = r6(p.b[2] - p.a[2]); }
    if (p.kind === 'accessory') { o.type = p.type; if (p.short) o.short = true; }
    if (p.tapFace) o.tap_face = p.tapFace;
    // the JDuctCAM fitting it is sent as, and what else it can be (op "fitting")
    const ch = fittingChoices(w.job, p, w.std);
    if (ch) {
      o.fitting = ch.current;
      // (every cap listed its 17 choices: the list only when asked for, a count otherwise)
      if (choices) o.fitting_choices = ch.options.map((x) => x.type); else o.fitting_choice_count = ch.options.length;
      const pk = pickedFitting(w.job, p);
      if (pk && pk.type === ch.current) {
        const vals = extraFields(pk.type, rolesOf(p, pk.type, w.job, w.std)).map((f) => ({ key: f.key, label: f.label, value: pk.params?.[f.key] ?? f.value }));
        if (vals.length) o.fitting_values = vals;
      }
    }
    return o;
  });
  const kind = item.slice(0, item.indexOf(':'));
  const whole = kind === 'run' ? { run: item.slice(4), kind: 'line' } : refOf(null, item);
  const run = kind === 'run' ? w.job.runs.find((r) => r.id === item.slice(4)) : null;
  const own = findItem(w.job, kind, item.slice(item.indexOf(':') + 1));
  return { item, whole, heights: run ? (run.fixedZ ? 'set by hand' : 'AlmostCAD sets them') : undefined, vertical_offsets: run?.vert?.length ? run.vert.map((v, i) => ({ index: i + 1, at_in: v.at.map(r6), direction: v.dir || 'down (not said)', rise_in: v.rise ?? null, ...(v.rise == null ? { to_check: 'the drawing does not give the rise: built at one duct diameter - set it with edit vert_rise' } : {}) })) : undefined, scope: own ? scopeOf(w.job, own) : undefined, pieces: out };
}

/** One edit of the takeoff (one undo step), as TAKEOFF's MODIFY tools make it. */
function takeoffEdit(w, { op, pieces, size, distance, value, at, point, points, which, system, type, key, params, length, to, from, side, angle, pivot, direction, index }) {
  const ops = ['delete', 'move', 'copy', 'size', 'length', 'angle', 'elbow_type', 'offset_angle', 'elevation', 'release_heights', 'split', 'extend', 'branch', 'system', 'scope', 'fitting', 'fitting_value', 'accessory',
    'connect', 'disconnect', 'end', 'elbow', 'tee', 'tap_face', 'vert_rise', 'vert_add', 'vert_remove', 'transition', 'offset', 'flex', 'rotate', 'duct', 'replace'];
  if (!ops.includes(op)) fail(`op: one of ${ops.join(', ')}`);
  const E0 = takeoffEdits;
  // a target as connect takes it: { run, point } | { run, which } | { vav, side } | { terminal } | { equipment }
  const target = (t, what) => {
    if (!t || typeof t !== 'object' || Array.isArray(t)) fail(`${what}: { run, point: [x, y] } (a duct's side), { run, which } (a duct's end), { vav, side: "in" | "out" }, { terminal } or { equipment }`);
    if (t.point !== undefined && (!Array.isArray(t.point) || t.point.length !== 2 || t.point.some((x) => x === null || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x))))) fail(`${what}.point: [x, y] in inches`);
    return t.point ? { ...t, point: t.point.map(Number) } : { ...t };
  };
  // new duct: no pieces to start from
  if (op === 'duct') {
    if (!Array.isArray(points) || points.length < 2 || points.some((q) => !Array.isArray(q) || q.length !== 2 || q.some((x) => x === null || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x))))) fail('points: [[x, y], [x, y], ...] in inches, at least two');
    const s = parseSize(size);
    if (!s) fail('size: 16x12, 10Ø or 36x28 FO');
    const sys0 = system || 'SA';
    if (!['SA', 'RA', 'EA', 'OA', 'TA'].includes(sys0)) fail('system: SA, RA, EA, OA or TA');
    const zz = value === undefined || value === null ? null : Number(value);
    if (zz !== null && !Number.isFinite(zz)) fail('value: the duct\'s height (its middle above the floor, inches), or leave it out for AlmostCAD to set it');
    const f0 = from ? target(from, 'from') : null, t0 = to ? target(to, 'to') : null;
    return runEdit(w, 'duct', (job) => E0.drawDuct(job, points.map((q) => q.map(Number)), { size: s, z: zz, sys: sys0, from: f0, to: t0 }), { label: 'Duct (AI)', applyOpts: { picks: () => [] }, failWord: 'That duct could not be drawn' });
  }
  if (!Array.isArray(pieces) || !pieces.length) fail('pieces: the references to edit (from action "pieces": each piece\'s ref, or an item\'s whole)');
  const refs = pieces.map((r, i) => {
    if (!r || typeof r !== 'object') fail(`pieces[${i}]: a reference object`);
    if (!r.run && !r.vav && !r.terminal && !r.equipment) fail(`pieces[${i}]: { run, kind, ... }, { vav }, { terminal, part } or { equipment } (action "pieces" lists them)`);
    const key = refItem(r);
    if (r.run && staleOf(w).renamed[r.run] && !w.job.runs.some((x) => x.id === r.run)) fail(`pieces[${i}]: ${r.run} is called ${staleOf(w).renamed[r.run]} now (an earlier edit changed its system): use { "run": "${staleOf(w).renamed[r.run]}", ... }`);
    if (!w.isBuilt(key)) notBuilt(w, key, `pieces[${i}]: `);
    if (r.run && r.kind !== 'line' && w.mod.pieceIndex(key, r) < 0) noSuchPiece(w, r, i);
    return r;
  });
  const vec = (v, n, what) => { if (!Array.isArray(v) || v.length !== n || v.some((x) => x === null || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x)))) fail(`${what}: [${n === 3 ? 'dx, dy, dz' : 'x, y'}] in inches`); return v.map(Number); };
  const num = (v, what) => { if (v === null || v === undefined || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v))) fail(`${what}: a number`); return Number(v); };
  const one = () => { if (refs.length !== 1) fail(`${op}: one piece`); return refs[0]; };
  const sz = () => { const s = parseSize(size); if (!s) fail('size: 16x12, 10Ø or 36x28 FO'); return s; };
  const E = takeoffEdits;
  let fn;
  let landed = null;   // (where a point landed on its duct, inches)
  let extend = null;   // (what an op adds to its answer)
  if (op === 'delete') { const pcs = new Map(refs.map((r) => [r, w.mod.pieceOf(r)])); fn = (job) => E.deletePieces(job, refs, (r) => pcs.get(r)); }
  else if (op === 'move') { const d = vec(distance, 3, 'distance'); fn = (job) => E.move(job, refs, d); }
  else if (op === 'copy') {
    const d = vec(distance, 3, 'distance');
    if (!refs.every((r) => r.kind === 'line')) fail('copy: whole lines ({ run, kind: "line" })');
    fn = (job) => E.copyLines(job, refs.map((r) => r.run), d);
    // (a copy is not on what the line was on: a tap's copy starts open - the answer says so and gives the call that taps it again)
    const was = new Map(refs.map((r) => [r.run, w.job.runs.find((x) => x.id === r.run)]));
    extend = (ans) => {
      const open = [];
      for (const id of ans.made || []) {
        const src = was.get(id.replace(/-copy\d*$/, ''));
        const cp = w.job.runs.find((x) => x.id === id);
        if (!src || !cp) continue;
        for (const which of ['start', 'end']) {
          const e = src[which];
          if (!['tap', 'vav_in', 'vav_out', 'unit', 'drop'].includes(e.k) || cp[which].k !== 'open') continue;
          // (0.86.0) the copy's own end, moved as far as the copy moved, onto the main where it is nearest: a copy
          // moved along its main taps it there (the original's point tapped the copy back where the original is), one
          // moved off to the side taps it square across
          const p0 = which === 'start' ? src.pts[0] : src.pts[src.pts.length - 1];
          const want = [p0[0] + d[0], p0[1] + d[1]];
          const main = e.k === 'tap' ? w.job.runs.find((x) => x.id === e.on) : null;
          const at = (main ? nearestOnPolyline(main.pts, want) : want).map((v) => Math.round(v * 10) / 10);
          const to = e.k === 'tap' ? { run: e.on, point: at } : e.k === 'vav_in' ? { vav: e.tag, side: 'in' } : e.k === 'vav_out' ? { vav: e.tag, side: 'out' } : e.k === 'unit' ? { equipment: e.tag } : { terminal: e.grille };
          open.push({ run: id, which, open: true, was: `${endWords(e)} (the copy's ${which} is open: a copy is not on what its line was on)`, connect: { action: 'edit', op: 'connect', pieces: [{ run: id, kind: 'line', which }], to } });
        }
      }
      if (open.length) ans.copy_ends_open = open;
    };
  }
  else if (op === 'size') { const s = sz(); fn = (job) => { for (const r of refs) { const x = E.resize(job, r, s, { side: which === 'a' ? 'a' : 'b' }); if (!x.ok) return x; } return { ok: true }; }; }
  else if (op === 'length') { const r = one(); if (r.kind !== 'straight') fail('length: a straight ({ run, kind: "straight", seg })'); const p = w.mod.pieceOf(r); const L = num(value, 'value (the length, a number in inches)'); fn = (job) => E.setLength(job, r, L, { current: p ? Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) : 0 }); }
  else if (op === 'angle') { const r = one(); if (r.kind !== 'elbow') fail('angle: an elbow ({ run, kind: "elbow", vtx })'); const a = num(value, 'value (the angle, a number in degrees)'); fn = (job) => E.setAngle(job, r, a); }
  else if (op === 'elbow_type') { const r = one(); if (!['radius', 'mitered'].includes(value)) fail('value: "radius" or "mitered"'); fn = (job) => E.setElbowType(job, r, value); }
  else if (op === 'offset_angle') { const r = one(); const a = num(value, 'value (the slope, a number in degrees)'); fn = (job) => E.setOffsetAngle(job, r, a); }
  else if (op === 'elevation') { const z = heightIn(value, 'value', w.app, { positive: false }) ?? fail('value: the height above the floor (inches, or text like 9\'-6")'); const where = at || 'bottom'; if (!['bottom', 'top', 'middle'].includes(where)) fail('at: bottom, top or middle'); fn = (job) => E.setElevation(job, refs, z, { at: where, std: w.std }); }
  else if (op === 'release_heights') fn = (job) => E.releaseHeights(job, [...new Set(refs.filter((r) => r.run).map((r) => r.run))]);
  else if (op === 'split') { const r = one(); const p = vec(point, 2, 'point'); if (r.run && Number.isInteger(r.seg)) landed = landOn(w, r.run, r.seg, p, 'point'); fn = (job) => E.splitAt(job, r, p); }
  else if (op === 'extend') { const r = one(); if (!['start', 'end'].includes(which)) fail('which: start or end'); if (!Array.isArray(points) || !points.length) fail('points: [[x, y], ...] in inches'); const ps = points.map((q, i) => vec(q, 2, `points[${i}]`)); fn = (job) => E.extend(job, r.run, which, ps); }
  else if (op === 'branch') { const r = one(); const p = vec(point, 2, 'point'); landed = landOn(w, r.run, Number.isInteger(r.seg) ? r.seg : undefined, p, 'point'); if (!Array.isArray(points) || !points.length) fail('points: where the branch runs, [[x, y], ...]'); const ps = points.map((q, i) => vec(q, 2, `points[${i}]`)); const s = size ? sz() : { shape: 'round', w: 8, d: 8 }; fn = (job) => E.addBranch(job, r.run, p, ps, s); }
  else if (op === 'scope') {
    if (!SCOPE_KEYS.includes(key)) fail(`key: one of ${SCOPE_KEYS.join(', ')}`);
    if (value === undefined || value === null) fail('scope: give value (the tag\'s words, or "" to clear it)');
    if (typeof value !== 'string' && typeof value !== 'number') fail('value: the tag\'s words ("" takes it off)');
    const tag = scopeText(value);
    if (tag.length > SCOPE_MAX) fail(`value: at most ${SCOPE_MAX} characters`);
    fn = (job) => { const x = setScope(job, refs, key, tag); return x.ok ? { ok: true } : { ok: false, why: x.reason }; };
  } else if (op === 'system') { if (!['SA', 'RA', 'EA', 'OA', 'TA'].includes(system)) fail('system: SA, RA, EA, OA or TA'); fn = (job) => E.setSystem(job, refs.filter((r) => r.run).map((r) => r.run), system); }
  else if (op === 'fitting') {
    const r = one();
    const pc = pieceOfRef(w, r);
    const ch = pc ? fittingChoices(w.job, pc, w.std) : null;
    if (!ch) fail('fitting: an elbow, a transition or offset, a cap, a round tap, a runout or an accessory (action "pieces" with choices: true lists each piece\'s fitting_choices)');
    const o = ch.options.find((x) => x.type === type);
    if (!o) fail(`type: one of ${ch.options.map((x) => x.type).join(', ')}`);
    if (params !== undefined && (typeof params !== 'object' || Array.isArray(params) || params === null)) fail('params: { "fit.key": value } (action "pieces" lists fitting_values)');
    if (params !== undefined) {
      // (only the values its own tile has: any "fit.x" was stored and saved)
      const own = extraFields(type, rolesOf(pc, type, w.job, w.std)).map((f) => f.key);
      const bad = Object.keys(params).filter((k) => !own.includes(k) && !own.includes(`fit.${k}`));
      if (bad.length) fail(`params: ${bad.join(', ')} ${bad.length === 1 ? 'is' : 'are'} not ${type}'s own values (${own.join(', ') || 'it has none'})`);
    }
    fn = (job) => E.setFittingType(job, r, type, { base: o.base || null, ...(params !== undefined ? { params } : {}) });
  } else if (op === 'fitting_value') {
    const r = one();
    if (typeof key !== 'string' || !key) fail('key: the value\'s key, as action "pieces" lists it in fitting_values (or "len" for an accessory\'s length)');
    // (a key that is not one of the fitting's own values was stored and saved: refused, with the list, with or without "fit.")
    const own = key === 'len' ? null : fittingValuesOf(w, r);
    if (own) {
      const hit = own.keys.find((k) => k === key || k === `fit.${key}`);
      if (!hit) fail(`key: "${key}" is not one of this ${own.type}'s values (${own.keys.join(', ') || 'it has none'}): action "pieces" lists them as fitting_values`);
      key = hit;
    }
    const v = key === 'len' ? num(value, 'value') : value;
    if (v !== null && typeof v !== 'number' && typeof v !== 'string') fail('value: a number or a word (null puts the tile\'s back)');
    fn = (job) => E.setFittingValue(job, r, key, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);
  } else if (op === 'accessory') {
    const r = one();
    if (r.kind !== 'straight') fail('accessory: a straight ({ run, kind: "straight", seg })');
    const p = vec(point, 2, 'point');
    landed = landOn(w, r.run, r.seg, p, 'point');
    const sz0 = w.job.runs.find((x) => x.id === r.run)?.segs[r.seg]?.size;
    const t = type || defaultAccessory(sz0);
    const allowed = fittingChoicesFor(sz0);
    if (!allowed.includes(t)) fail(`type: one of ${allowed.join(', ')}`);
    // (a volume damper with no length given goes in the joint of straight it falls in)
    const L = length === undefined || length === null ? (VOLUME_DAMPERS.has(t) ? null : accessoryLength(t, w.std)) : num(length, 'length (inches along the duct)');
    fn = (job) => E.addAccessory(job, r, p, t, L);
  } else if (op === 'replace') {
    // Replace: a tap made a tee, a tee made a tap
    const r = one();
    if (!r.run || !['start', 'end'].includes(r.which)) fail('replace: a tap ({ run, kind: "collar", which }) or a tee ({ run, kind: "tee", which }) - action "pieces" lists them');
    if (type !== 'tee' && type !== 'tap') fail('type: "tee" (a tap made a tee) or "tap" (a tee made a tap)');
    const kind = w.job.runs.find((x) => x.id === r.run)?.[r.which]?.k;
    if (type === 'tee' && kind === 'tee') fail(`replace: ${r.run}'s ${r.which} is a tee already (type "tap" makes it a tap)`);
    if (type === 'tap' && kind === 'tap') fail(`replace: ${r.run}'s ${r.which} is a tap already (type "tee" makes it a tee)`);
    if (type === 'tee' && kind !== 'tap') fail(`replace: ${r.run}'s ${r.which} is not a tap (a tap is { run, kind: "collar", which } on the branch's start)`);
    if (type === 'tap' && kind !== 'tee') fail(`replace: ${r.run}'s ${r.which} is not a tee (a tee is { run, kind: "tee", which }, action "pieces" lists it)`);
    const end = { run: r.run, which: r.which };
    fn = type === 'tee' ? (job) => E.tapToTee(job, end) : (job) => E.teeToTap(job, end);
  }
  // disconnect without one end named: what is picked lets go of everything it is on (edit.js disconnectPicked)
  else if (op === 'disconnect' && !(refs.length === 1 && refs[0].run && (refs[0].which || which))) fn = (job) => E.disconnectPicked(job, refs);
  else if (op === 'connect' || op === 'disconnect' || op === 'end' || op === 'elbow') {
    // a run's end: pieces[0] is a piece at that end (a cap, a tap, a riser / drop) or a whole line with `which`
    const r = one();
    if (!r.run) fail(`${op}: a duct end (a cap, a tap, a riser or drop, or a whole line with which)`);
    const wh = r.which || which;
    if (!['start', 'end'].includes(wh)) fail('which: start or end (the run\'s end)');
    const end = { run: r.run, which: wh };
    if (op === 'connect') { const t = target(to, 'to'); if (t.run && t.point && !t.which) landed = landOn(w, t.run, undefined, t.point, 'to.point'); fn = (job) => E.connect(job, end, t); }
    else if (op === 'disconnect') fn = (job) => E.disconnect(job, end);
    else if (op === 'end') { if (!['cap', 'open', 'riser', 'drop'].includes(type)) fail('type: cap, open, riser or drop'); fn = (job) => E.setEnd(job, end, type); }
    else {
      const turn = value === 'up' || value === 'down' ? value : num(value, 'value (degrees, plus turns left looking out of the end; or "up" / "down")');
      const L = length === undefined || length === null ? null : num(length, 'length (the stub after the elbow, a number in inches)');
      fn = (job) => E.addElbow(job, end, turn, { length: L });
    }
  } else if (op === 'tee') {
    const r = one();
    if (r.kind !== 'straight') fail('tee: a straight ({ run, kind: "straight", seg })');
    const p = vec(point, 2, 'point');
    landed = landOn(w, r.run, r.seg, p, 'point');
    const a = angle === undefined || angle === null ? 90 : num(angle, 'angle');
    // (a word that is neither was taken for left)
    if (side !== undefined && side !== null && side !== 'left' && side !== 'right') fail('side: left or right (looking along the run from its start)');
    const sd = side === 'right' ? -1 : 1;
    const s = size ? sz() : null;
    if (type != null && !fittingSpec(type)) fail(`type: an AlmostCAM fitting (tee_rect, round_tee, rect_y_branch, round_y_branch, shoe_tap...)`);
    const L = length === undefined || length === null ? null : num(length, 'length (the branch stub, a number in inches)');
    const fc = value === 'top' || value === 'bottom' ? value : Number.isFinite(Number(value)) && value !== null && value !== '' && typeof value !== 'boolean' ? Number(value) : null;
    if (value != null && value !== '' && value !== 'side' && fc == null) fail('value: top, bottom or side, or degrees round a round duct (which face of the duct the branch leaves)');
    fn = (job) => E.addTee(job, r, p, { side: sd, size: s, angle: a, type: type || null, length: L, face: fc });
  } else if (op === 'tap_face') {
    const r = one();
    const fv = value === 'top' || value === 'bottom' || value === 'side' ? value : value !== '' && value !== null && typeof value !== 'boolean' && Number.isFinite(Number(value)) ? Number(value) : null;
    if (fv == null) fail('value: top, bottom or side, or degrees round a round main: 0 top, 90 left looking along its run, 180 bottom, 270 right (which face of its main the tap is on)');
    fn = (job) => E.setTapFace(job, r, fv);
  } else if (op === 'vert_rise' || op === 'vert_add' || op === 'vert_remove') {
    // (round 137) the vertical offset drawn on a round run: its rise (inches; null / "" = to check) and direction (up / down)
    const r = one();
    const dir = direction === undefined || direction === null || direction === '' ? undefined : String(direction).toLowerCase();
    if (dir !== undefined && dir !== 'up' && dir !== 'down') fail('direction: up or down');
    const rv = value === undefined ? undefined : value === null || value === '' ? null : num(value, 'value (the rise, a number in inches; blank or null: to check)');
    const ix = index === undefined || index === null ? 0 : num(index, 'index (which vertical offset of the line, 1 for the first)') - 1;
    if (!(ix >= 0)) fail('index: 1 for the first vertical offset of the line');
    if (op === 'vert_add') {
      if (r.kind !== 'straight') fail('vert_add: a round straight ({ run, kind: "straight", seg }) and point');
      const p = vec(point, 2, 'point');
      landed = landOn(w, r.run, r.seg, p, 'point');
      fn = (job) => E.addVertOffset(job, r, p, { rise: rv ?? null, dir: dir || 'down' });
    } else if (op === 'vert_remove') {
      fn = (job) => E.removeVertOffset(job, r.run, ix);
    } else {
      if (rv === undefined && dir === undefined) fail('vert_rise: give value (the rise in inches, null to leave it to check) and / or direction (up or down)');
      fn = (job) => E.setVertOffset(job, r.run, { index: ix, rise: rv, dir });
    }
  } else if (op === 'transition') {
    const r = one();
    const p = vec(point, 2, 'point');
    landed = landOn(w, r.run, r.seg, p, 'point');
    const s = sz();
    fn = (job) => E.addTransition(job, r, p, s);
  } else if (op === 'offset') {
    const r = one();
    const p = vec(point, 2, 'point');
    landed = landOn(w, r.run, r.seg, p, 'point');
    const dz = num(value, 'value (inches up; minus is down)');
    fn = (job) => E.addOffset(job, r, p, dz);
  } else if (op === 'flex') {
    const r = one();
    if (!r.terminal) fail('flex: an air device ({ terminal })');
    const t = target(to, 'to');
    if (!t.run) fail('to: the duct the flex comes off: { run, point } or { run, which }');
    if (t.point && !t.which) landed = landOn(w, t.run, undefined, t.point, 'to.point');
    fn = (job) => E.flexTo(job, r.terminal, t);
  } else if (op === 'rotate') {
    const a = num(angle ?? value, 'angle (degrees, plus is counter-clockwise from above)');
    const pv = pivot === undefined || pivot === null ? null : vec(pivot, 2, 'pivot');
    // no pivot: the middle of what is picked (an elbow alone or a tap alone turns about its own spot)
    const spotOf = (r) => {
      if (r.vav) return w.job.vavs.find((v) => v.tag === r.vav)?.xy || null;
      if (r.terminal) return w.job.terminals.find((t) => t.tag === r.terminal)?.xy || null;
      if (r.kind === 'line') { const run = w.job.runs.find((x) => x.id === r.run); if (!run) return null; const n = run.pts.length; return [run.pts.reduce((q, p) => q + p[0], 0) / n, run.pts.reduce((q, p) => q + p[1], 0) / n]; }
      const p = w.mod.pieceOf(r);
      return p ? (p.at || p.a.map((v, i) => (v + p.b[i]) / 2)) : null;
    };
    const mid = () => { const ps = refs.map(spotOf).filter(Boolean); if (!ps.length) fail('pivot: [x, y] in inches'); return [ps.reduce((q, p) => q + p[0], 0) / ps.length, ps.reduce((q, p) => q + p[1], 0) / ps.length]; };
    const P = pv || mid();
    fn = (job) => E.rotate(job, refs, a, P);
  }
  return runEdit(w, op, fn, { landed, extend, legs: op === 'connect', explain: op === 'system' ? (m) => systemClash(w, m, refs.filter((r) => r.run).map((r) => r.run), system) : null });
}

/** Make one edit (one undo step) and answer what it did: the lines made and gone, what else went, which lines' pieces have new refs, what moved. */
function runEdit(w, op, fn, { landed = null, legs = false, label = null, applyOpts = undefined, failWord = 'That edit could not be made', explain = null, extend = null } = {}) {
  const before = w.job;
  let why = null;
  const res = w.mod.apply(label || `${op[0].toUpperCase()}${op.slice(1).replace('_', ' ')} (AI)`, (job) => { const x = fn(job); if (x && x.ok === false) why = x.why; return x; }, applyOpts);
  // (an edit that changes nothing is done, with no undo step: say so)
  if (!res && !why && w.mod.lastNoop) return { ok: true, made: [], gone: [], note: 'Nothing changed: it is that already', problems: tally(w.problems) };
  if (!res) { const m = why || w.mod.lastWhy || failWord; fail(explain ? explain(m) : m); }
  const renamed = w.mod.lastRenamed || {};
  const rep = editReport(before, w.job, { renamed, legs });
  // (the refs an AI holds go stale where pieces were added, taken out or renumbered: the next bad ref says so)
  const st = staleOf(w);
  for (const id of rep.pieces_changed) st.runs.add(id);
  for (const [a, b] of Object.entries(renamed)) { st.renamed[a] = b; delete st.renamed[b]; }
  const more = (list) => (list.length > 12 ? [...list.slice(0, 12), `and ${list.length - 12} more`] : list);
  const ans = {
    ok: true, made: res.made || [], gone: res.gone || [],
    ...(rep.gone_items.length ? { gone_items: rep.gone_items } : {}),
    ...(rep.pieces_changed.length ? { pieces_changed: rep.pieces_changed } : {}),
    ...(Object.keys(renamed).length ? { renamed } : {}),
    ...(landed ? { landed } : {}),
    ...(rep.moved.length ? { moved: rep.moved } : {}),
    ...(rep.changed.length ? { changed: more(rep.changed) } : {}),
    ...(res.why ? { note: res.why } : {}),
    problems: tally(w.problems),
  };
  extend?.(ans);
  return ans;
}

/**
 * (0.104.0) Pressure Drop for the takeoff tool: "pressure" gives every system (its farthest device, the critical path piece
 * by piece, every fitting on it with its coefficient and where that came from), "air" sets the job's altitude, air
 * temperature and how fittings are taken (one undo step) and gives the same.
 */
function takeoffPressure(w, action, { altitude_ft, temp_f, fittings, winter_outdoor_f, indoor_f }) {
  const num = (v, what) => { if (v === null) return null; if (!Number.isFinite(v)) fail(`${what}: a number, or null to clear it`); return v; };
  if (action === 'air') {
    if (altitude_ft === undefined && temp_f === undefined && fittings === undefined && winter_outdoor_f === undefined && indoor_f === undefined) fail('air: give altitude_ft (feet above sea level), temp_f (degrees F), fittings ("formulas" or "rounded"), winter_outdoor_f, indoor_f (make-up air\'s heat, degrees F); null clears one');
    if (fittings !== undefined && fittings !== null && fittings !== 'formulas' && fittings !== 'rounded') fail('fittings: "formulas" (each fitting\'s loss worked out from its size, turn and flow) or "rounded" (one figure a kind of fitting), null for the takeoff\'s own default');
    const a = {};
    if (altitude_ft !== undefined) a.altitudeFt = num(altitude_ft, 'altitude_ft');
    if (temp_f !== undefined) a.tempF = num(temp_f, 'temp_f');
    if (winter_outdoor_f !== undefined) a.winterOutdoorF = num(winter_outdoor_f, 'winter_outdoor_f');
    if (indoor_f !== undefined) a.indoorF = num(indoor_f, 'indoor_f');
    const pre = takeoffEdits.setAir({}, a);
    if (!pre.ok) fail(pre.why);
    const r = w.mod.apply('Pressure Drop air', (j) => {
      const x = takeoffEdits.setAir(j, a);
      if (!x.ok) return x;
      return fittings === undefined ? x : takeoffEdits.setPressure(j, { fittings });
    });
    if (!r && !w.mod.lastNoop) fail(w.mod.lastWhy || 'The air could not be set');
  }
  const res = pressureDrop(w.job, { standards: w.std || {} });
  const air = jobAir(w.job);
  const r3 = (v) => Math.round(v * 1000) / 1000;
  return {
    air: { altitude_ft: w.job.air?.altitudeFt ?? null, temp_f: w.job.air?.tempF ?? null, winter_outdoor_f: w.job.air?.winterOutdoorF ?? null, indoor_f: w.job.air?.indoorF ?? null, density_kg_m3: r3(air.rho), standard: !!air.standard },
    fittings: res.fittings, fittings_note: res.fittings === 'formulas' ? 'Every loss coefficient is a calculated figure: verify' : 'The rounded figure a kind of fitting always had',
    systems: res.systems.map((s) => ({
      system: s.key, source: s.source.label, cfm: Math.round(s.cfm), in_wg: r3(s.inWg), critical: s.critical,
      path: s.path.map((p) => ({ run: p.run, size: p.size, cfm: Math.round(p.cfm), fpm: Math.round(p.fpm), feet: Math.round(p.ft * 10) / 10, friction_in_wg: r3(p.friction), fittings_in_wg: r3(p.fittings), in_wg: r3(p.inWg),
        fittings: (p.fits || []).map((f) => ({ fitting: f.what, c: r3(f.c), source: f.source.label, method: f.source.method, verify: !!f.source.verify, in_wg: r3(f.inWg) })) })),
      devices: s.devices.map((d) => ({ tag: d.tag, cfm: Math.round(d.cfm), in_wg: r3(d.inWg), damper_in_wg: r3(d.damperInWg) })),
    })),
    ...(res.loose.length ? { not_measured: res.loose } : {}),
    ...(res.notes?.length ? { notes: res.notes } : {}),
  };
}

/**
 * (0.104.0) Rated walls for the takeoff tool: "rated_walls" lists the walls (the models' with a FireRating, and the ones marked by
 * hand) and the ducts through them with no damper, or with `walls` replaces the hand marks (one undo step); "fix_rated" puts in the
 * damper a Rated walls row offers (`key` from problems), one undo step.
 */
function takeoffRated(w, action, { walls, key }) {
  const std = w.std || {};
  const found = () => ratedWallsOf(w.job, w.checked, { standards: std, linked: w.models.forChecks(), cache: w.models.cache });
  if (action === 'fix_rated') {
    if (typeof key !== 'string' || !key) fail('key: the key of a Rated walls problem (from action problems)');
    w.runChecksNow();
    const row = w.problems.find((p) => p.key === key && p.kind === 'rated');
    if (!row) fail(`No Rated walls problem ${key}: read problems first, and use a key it gives`);
    if (!row.fix?.do) fail(row.fix?.refuse || 'This row has no fix');
    const pre = takeoffEdits.addDamperAt(JSON.parse(JSON.stringify(w.job)), row.fix);
    if (!pre.ok) fail(pre.why);
    const r = w.mod.apply(`Add damper in ${row.fix.run}`, (j) => takeoffEdits.addDamperAt(j, row.fix));
    if (!r && !w.mod.lastNoop) fail(w.mod.lastWhy || 'The damper could not be put in');
    w.runChecksNow();
    return { added: row.fix.type, line: row.fix.run, still_open: w.problems.filter((p) => p.kind === 'rated').length };
  }
  if (walls !== undefined) {
    if (!Array.isArray(walls)) fail('walls: a list of { a, b, rating, kind }; [] takes the marks out');
    const pre = takeoffEdits.setRatedWalls({}, walls);
    if (!pre.ok) fail(pre.why);
    const r = w.mod.apply('Rated walls', (j) => takeoffEdits.setRatedWalls(j, walls));
    if (!r && !w.mod.lastNoop) fail(w.mod.lastWhy || 'The walls could not be set');
    w.runChecksNow();
  }
  const res = found();
  const r1 = (v) => Math.round(v * 10) / 10;
  const open = new Map();
  for (const c of res.crossings) open.set(c.wall.key, (open.get(c.wall.key) || 0) + 1);
  return {
    walls: res.walls.map((x) => ({
      id: x.id, source: x.source === 'hand' ? 'marked by hand' : 'model', where: x.where, rating: x.rating.text || null, minutes: x.rating.minutes || null, rating_words: ratingWords(x.rating), kind: x.rating.kind,
      ...(x.mark ? { a: x.mark.a, b: x.mark.b, ...(x.mark.t != null ? { thickness_in: x.mark.t } : {}), ...(x.mark.z0 != null ? { bottom_in: x.mark.z0 } : {}), ...(x.mark.z1 != null ? { top_in: x.mark.z1 } : {}) } : {}),
      ducts_without_damper: open.get(x.key) || 0,
    })),
    crossings: res.crossings.map((c) => ({ line: c.run, wall: c.wall.id, where: c.wall.where, needs: c.kind, at_inches: c.mid.map(r1), through_inches: r1(Math.hypot(c.out[0] - c.in[0], c.out[1] - c.in[1], c.out[2] - c.in[2])) })),
    ...(res.notes.length ? { notes: res.notes.map((n) => n.text) } : {}),
    min_minutes: std.ratedWall?.minMinutes ?? 0, reach_in: std.ratedWall?.reachIn ?? 0,
  };
}

/**
 * (0.104.0) Make-Up Air for the takeoff tool: "zones" lists the zones (the person's groups of rooms), or with `zones` replaces
 * them all (one undo step); "makeup" gives each zone's exhaust against its make-up air, the items counted, and the heat.
 */
function takeoffMakeup(w, action, { zones }) {
  if (action === 'zones' && zones !== undefined) {
    if (!Array.isArray(zones)) fail('zones: a list of { name, rooms, makeup_pct }; [] takes them all out');
    const pre = takeoffEdits.setZones({ rooms: w.job.rooms }, zones);
    if (!pre.ok) fail(pre.why);
    const r = w.mod.apply('Make-up air zones', (j) => takeoffEdits.setZones(j, zones));
    if (!r && !w.mod.lastNoop) fail(w.mod.lastWhy || 'The zones could not be set');
  }
  const r3 = (v) => Math.round(v * 10) / 10;
  const res = makeupAir(w.job, { standards: w.std || {} });
  const rooms = new Set(w.job.rooms.map((x) => String(x.number).trim().toUpperCase()));
  if (action === 'zones') return { zones: (w.job.zones || []).map((z) => ({ id: z.id, name: z.name, rooms: z.rooms, makeup_pct: z.makeupPct ?? 100 })), rooms_in_takeoff: [...rooms].slice(0, 200) };
  return {
    zones: res.zones.map((z) => ({
      id: z.id, name: z.name, rooms: z.rooms, makeup_pct: z.pct, exhaust_cfm: r3(z.exhaust.cfm), makeup_cfm: r3(z.makeup.cfm), wanted_cfm: r3(z.target), net_cfm: r3(z.net), difference_cfm: r3(z.diff), band_cfm: z.tol,
      result: z.status, heat_btuh: z.btuh == null ? null : Math.round(z.btuh),
      exhaust: z.exhaust.items.map((x) => ({ item: x.label, kind: x.kind, cfm: r3(x.cfm) })), makeup: z.makeup.items.map((x) => ({ item: x.label, kind: x.kind, cfm: r3(x.cfm), ...(x.unit ? { unit: x.unit } : {}) })),
    })),
    winter_outdoor_f: w.job.air?.winterOutdoorF ?? null, indoor_f: w.job.air?.indoorF ?? null,
    ...(res.zones.length ? { heat_note: 'Heat = 60 x density x 0.24 x make-up cfm x (indoor - winter outdoor); the 0.24 is from the handbook and not checked here: verify' } : { note: 'No zones: zones with a list makes them (a zone is a group of the takeoff\'s room numbers)' }),
    ...(res.notes.length ? { notes: res.notes } : {}),
  };
}

/** (0.112.0) The open designs for get_state / document list: a tab each, in tab order; `id` stays the same while open. */
function docRows(app) {
  return (app.docs?.length ? app.docs : [app.doc]).map((d) => ({ id: d.data.id, name: d.name, file: d.path || null, unsaved_changes: !!d.dirty, active: d === app.doc, ...(d.readOnly ? { read_only: true, version_of: d.readOnly.path, version: d.readOnly.n } : {}) })); // (0.113.0 c114v: a version open read-only)
}

/** An open design by the id document list gives, its file, or its name (a name two designs share asks for the id). */
function findDoc(app, { id, name, path }) {
  const docs = app.docs?.length ? app.docs : [app.doc];
  const want = String(id ?? path ?? name ?? '').trim();
  if (!want) fail('Say which design: "id" (from document list), its "path" or its "name"');
  const byId = docs.find((d) => d.data.id === want);
  if (byId) return byId;
  const byPath = findOpen(docs, want);
  if (byPath) return byPath;
  const named = docs.filter((d) => d.name === want || d.name.toLowerCase() === want.toLowerCase());
  if (named.length === 1) return named[0];
  if (named.length > 1) fail(`${named.length} open designs are named "${want}": give "id" with one of theirs (${named.map((d) => d.data.id).join(', ')})`);
  fail(`No open design is "${want}". Open: ${docs.map((d) => `${d.name} (${d.data.id})`).join(', ')}`);
}

// --- 0.113.0 c115d --- drawing_symbols: shop drawing symbols, tolerances, hole notes and tables, new views (drawsyms.js)
NEEDS_ENGINE.add('drawing_symbols');
Automation.prototype.drawing_symbols = function drawing_symbols(p) { return drawingSymbols(this, p); };
// (0.118.0 c118v) drawing_layout: a part drawing's sheet laid out (drawlayout.js)
NEEDS_ENGINE.add('drawing_layout');
Automation.prototype.drawing_layout = function drawing_layout(p) { return drawingLayout(this, p); };
// --- 0.113.0 c115r --- scene_light, render_to_file, storyboard, publish_video
Object.assign(Automation.prototype, RENDER_ANIM_METHODS);
export { renderAnimSummary };
