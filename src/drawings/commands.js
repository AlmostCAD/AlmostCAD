// DRAWING workspace commands: New Drawing from Design, base / projected / section / detail / flat pattern / duct blank
// views, dimensions, text and leaders, balloons and auto balloons, the parts list, center marks and centerlines,
// sheets, the title block (logo + company kept in preferences), the Document Settings (dimension precision),
// and PDF / DXF export.
import { bodiesFrom, balloonSpot, uncross } from './layoutops.js'; // 0.118.0 c118v, c118y
import { h, iconEl, modal, toast, showMenu } from '../ui/dom.js';
import { CommandDialog } from '../ui/dialog.js';
import { host } from '../io/host.js';
import { toCRLF } from '../io/dxf.js';
import { renderSheetSVG, tableSize, titleBlockRect, layoutDim, drawingArea } from './render.js';
import { sheetToDXFReport } from './dxf.js';
import { overkillWords } from '../io/overkill.js';
import {
  ORIENTS, SHEET_SIZES, newDrawing, newSheet, did, xform, scaleOf, styleOf, sideFromOffset, sideTitle, projectedFrame,
  sectionGeometry, viewFrame, nextLetter, fitScale, snapScale, scaleList, formatScale, parseScale, layoutStandard, partsColumns, partsHavePn,
  partsListSpot, inferOrient, angularRays, measureDim, dimDisplay, anchorPoints, today, dependents, alignAxis, viewCenter,
  projectedTitle, LINEAR_PRECISIONS, ANGULAR_PRECISIONS, linearPrecisionText, angularPrecisionText, newTitle, headingOf, sheetHeading,
  sheetDims,
} from './model.js';
import { foot, parallel, tAlong } from './plandims.js';
import { dimPreviewColor, cutCue } from './sheetcue.js';
import { continueTool, quickDimTool } from './dimtools.js';
import { ordinateTool, arcLenTool, dimSpaceTool, dimBreakTool, jogTool, removeBreaks, removeJog, resetDimText, flipArrows, textOnLeader } from './dimtools2.js';
import { matchTool, selectAllInstances } from './ductmatch.js';
import { spotTool, editSpot, tagTool, tagAllCmd } from './annotatetools.js';
import { alignCmd, alongTool } from './aligncmds.js';
import { ALIGNS } from './alignment.js';
import { partsList, partsStyleFor, sheetPartsLists } from './partslist.js';
import { ductFittings } from '../duct/jductcam.js';
import { titleBlockLayoutCmd, saveDrawingTemplateCmd, drawingTemplatesCmd, fillInBoxes, applyTemplate } from './templates.js';
import { customFields, hasField } from './titleblock.js';
import { fieldDefault } from './drawtemplate.js';
import { openPreferences } from '../ui/prefs.js';
import { newShopDrawingDialog, planViewCmd, cropTool, uncropPlan, planEditRows, setDetailLevel, detailPlans, setPlanHangers } from './shopdrawing.js';
import { detailOf } from './ductplan.js';
import { SECTION_DEPTH, SECTION_DEPTH_MIN, SECTION_DEPTH_MAX, sectionFrame } from './ductsection.js';
import { sectionEdit } from './sheetops.js';
import { formatLength, parseLength } from '../core/units.js';
import { linearOffset, placeLinear, dimBoxes } from './dimplace.js'; // 0.118.0 c118d
import { renumberCmd, labelStyleCmd, showLabelsCmd, editLabel, rotateLabel, resetLabel, setLabelLeader, setLabelEnd, clearLabelBend } from './labelcmds.js';
import { hangerTablesCmd } from '../takeoff/hangertablesui.js';
import { constructionCmd, legendCmd, pieceListCmd, changesTableCmd, editShopTable, SHOP_TABLE_KINDS, hangerScheduleCmd } from './tablecmds.js';
import { readSpecCmd } from './specdlg.js';
import { issueSetCmd, cloudChangesCmd, revCloudTool, editCloud } from './issuecmds.js';
import { FIT_TOOLS, fitPreset, runFitTool, TEE_UP, TEE_DOWN } from '../takeoff/fittools.js';
import { DRAFT_COMMANDS, DRAFT_TAB, editDraft } from './draftcmds.js';
import { tempOn } from './temphide.js';
import { tempApply, setThin } from './tempview.js';
import { menuItems } from '../ui/shell.js';
// --- 0.113.0 c115d --- shop drawing views, tolerances, GD&T, welds, hole notes and tables, fields (shopcmds.js)
import { DW, inDrawing, dcmd } from './dcmd.js';
import { SHOP_COMMANDS, editSymbol, holeTableCmd, tolRows, viewModRows, fieldRow } from './shopcmds.js';
import { arcEnds } from './symsheet.js';
import { isSym } from './shopsyms.js';
import { bodyRows } from './viewhidecmds.js';

const ws = (app) => app.drawingWs;
// (0.69.0) a design whose takeoff the sheet can change
const hasTakeoff = (app) => inDrawing(app) && !!app.takeoffWs?.job;
// (0.70.0) TAKEOFF's MODIFY: its tools draw and place duct on the sheet's duct plan (ducthost.js)
const ductMod = (app) => app.takeoffWs.mod;
const hasDuctPicks = (app) => hasTakeoff(app) && !!app.takeoffWs?.mod?.picks.length;
// (0.82.0) a sheet with a duct plan; Detail Level's choice lit when every duct plan it sets is at that level
const hasPlanView = (app) => inDrawing(app) && !!ws(app)?.sheet?.views.some((v) => v.type === 'plan');
const detailIs = (app, level) => { const vs = hasPlanView(app) ? detailPlans(ws(app)) : []; return vs.length > 0 && vs.every((v) => detailOf(v) === level); };
// (0.91.0) every duct plan the hanger commands set shows the hangers
const hangersOn = (app) => { const vs = hasPlanView(app) ? detailPlans(ws(app)) : []; return vs.length > 0 && vs.every((v) => v.hangers === 'on' || v.hangers === 'lengths'); };
const pickedEnd = (m) => { const r = m.picks.length === 1 ? m.picks[0].ref : null; return r?.run && r.which ? { run: r.run, which: r.which } : null; };
/** A DUCT tab tool on the sheet (fittools.js): TAKEOFF's tool by the same name and picture. */
function dwFit(key) {
  const p = fitPreset(key);
  return dcmd(`dw.fit.${key}`, p.name, p.icon, (app) => runFitTool(ductMod(app), key), { enabled: hasTakeoff, tip: `${FIT_TOOLS[key].tip} On the sheet's duct plan.` });
}


// ======================================================================== helpers
/** Model extents [w, h] of view data (model inches), with a floor so empty views still lay out. */
const extentOf = (d) => (d?.bbox ? [Math.max(d.bbox[2] - d.bbox[0], 0.5), Math.max(d.bbox[3] - d.bbox[1], 0.5)] : null);

function scaleOptions(form, current) {
  const list = scaleList(form);
  if (current && !list.some((s) => Math.abs(s - current) < 1e-9)) list.push(current);
  list.sort((a, b) => b - a);
  return list.map((s) => ({ value: String(s), label: formatScale(s, form) }));
}

/**
 * Default scale for a new base view: the sheet's existing base view scale, else the scale that fits the view into
 * about 40% of the sheet each way, leaving room for the projected views that usually follow.
 */
function defaultScale(w, d) {
  const sh = w.sheet;
  const base = sh.views.find((v) => v.type === 'base');
  if (base) return base.scale;
  const e = extentOf(d) || [24, 24];
  const area = [w.drawing.w * 0.42, w.drawing.h * 0.36];
  return fitScale(e, area, w.drawing.style?.scaleForm);
}

/** Ask the parent view: the selected view or a click on one. Resolves the view or null. */
function pickView(app, prompt, { filter = (v) => v.type !== 'flat' && v.type !== 'blank', preset = null } = {}) {
  const w = ws(app);
  const pre = preset ? w.item(preset)?.obj : [...w.sel].map((id) => w.item(id)).find((it) => it?.kind === 'view' && filter(it.obj))?.obj;
  if (pre && filter(pre)) return Promise.resolve(pre);
  return new Promise((resolve) => {
    let done = false;
    w.startTool({
      id: 'pickView', hint: prompt,
      move: (q) => { const v = w.viewAt(q); w.setHover(v && filter(v) ? v.id : null); },
      down: (q) => { const v = w.viewAt(q); if (v && filter(v)) { done = true; w.setHover(null); w.endTool(); resolve(v); } },
      cancel: () => { if (!done) { w.setHover(null); resolve(null); } },
    });
  });
}

// ======================================================================== New Drawing from Design
async function newDrawingDialog(app) {
  const doc = app.doc;
  if (!app.vp.bodies.size) { toast('The design has no bodies to draw yet', 'info'); return; }
  const selIds = [...new Set(app.selection.filter((s) => s.bodyId).map((s) => s.bodyId))];
  if (!selIds.length && ![...app.vp.bodies.values()].some((b) => b.visible !== false)) {
    toast('Every body is hidden: show the bodies to draw (or select them first)', 'info', 5000);
    return;
  }
  const hasFrames = [...app.vp.bodies.values()].some((b) => b.kind === 'frame' || b.member);
  const drawings = doc.data.drawings || [];
  const n = drawings.length + 1;
  // one drawing per design (0.28): a design that has a drawing gets a new sheet in it, named after the part when one is picked
  const newName = `${doc.name} Drawing${n > 1 ? ` ${n}` : ''}`;
  const sheetName = (d) => (selIds.length === 1 ? doc.bodyState(selIds[0]).name || selIds[0] : `Sheet ${d.sheets.length + 1}`);
  const f = {
    addTo: h('select', { class: 'inp' }, drawings.map((d) => h('option', { value: d.id }, `${d.name} (new sheet)`)), h('option', { value: '' }, 'A new drawing')),
    name: h('input', { class: 'inp', value: drawings.length ? sheetName(drawings[0]) : newName }),
    contents: h('select', { class: 'inp' }, h('option', { value: 'all' }, 'All visible bodies (follows the design)'),
      selIds.length ? h('option', { value: 'sel' }, `Selected bodies (${selIds.length})`) : null),
    orient: h('select', { class: 'inp' }, Object.entries(ORIENTS).map(([k, o]) => h('option', { value: k }, o.label))),
    top: h('input', { type: 'checkbox' }), side: h('input', { type: 'checkbox' }), iso: h('input', { type: 'checkbox' }),
    style: h('select', { class: 'inp' }, h('option', { value: 'hidden' }, 'Visible and hidden edges'), h('option', { value: 'visible' }, 'Visible edges only')),
    form: h('select', { class: 'inp' }, h('option', { value: 'ratio' }, 'Ratio (1:12)'), h('option', { value: 'arch' }, 'Architectural (3/4" = 1\'-0")')),
    dim: h('select', { class: 'inp' }, h('option', { value: 'bare' }, 'Bare numbers (structural: 34 11/16)'), h('option', { value: 'in' }, 'Inch suffix (sheet metal: 36 1/16in)'), h('option', { value: 'mark' }, 'Inch mark (36 1/16")'), h('option', { value: 'ftin' }, 'Feet and inches (10\'-4 1/2")')),
    project: h('input', { class: 'inp', placeholder: 'Job number or product (JOB 1042)' }),
    title: h('input', { class: 'inp', placeholder: 'Assembly (FAN SKID)' }),
    heading: h('input', { class: 'inp', placeholder: 'Defaults to PROJECT + TITLE' }),
    parts: h('input', { type: 'checkbox' }),
    template: h('select', { class: 'inp' }, h('option', { value: '' }, 'Standard (ANSI B, the standard title block)')),
  };
  if (selIds.length) f.contents.value = 'sel';
  f.top.checked = true; f.side.checked = true; f.iso.checked = true;
  f.dim.value = hasFrames ? 'bare' : 'in';
  f.parts.checked = app.vp.bodies.size > 1;
  const chk = (cb, label) => h('label', { class: 'chk-row' }, cb, h('span', null, label));
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  // layout sketch that follows the checkboxes (third-angle arrangement)
  const sketch = h('div', { class: 'dw-new-sketch' });
  const drawSketch = () => {
    sketch.innerHTML = '';
    const cell = (cls, label, on) => h('div', { class: `dns-cell ${cls}${on ? ' on' : ''}` }, label);
    sketch.append(cell('top', 'TOP', f.top.checked), cell('iso', 'ISO', f.iso.checked), cell('front', ORIENTS[f.orient.value].label.toUpperCase(), true),
      cell('side', 'SIDE', f.side.checked), h('div', { class: 'dns-tb' }, 'title block'));
  };
  for (const k of ['top', 'side', 'iso']) f[k].onchange = drawSketch;
  f.orient.onchange = drawSketch;
  drawSketch();
  // your own drawing templates (0.35.0, templates.js): the paper, settings, title block, views and notes they keep
  const cap = h('div', { class: 'dw-new-cap' }, 'ANSI B 17 x 11 · third-angle');
  const fillWrap = h('div', { class: 'dw-new-fill' });
  const tplRow = row('Template', f.template);
  let tpl = null; // { file, data } of the template picked
  let fill = null;
  const MANAGE = '\u0000manage';
  const listTemplates = async (select = '') => {
    let items = [];
    try { items = (await host.templatesList('drawing')).items || []; } catch { /* no library: the standard sheet only */ }
    f.template.replaceChildren(h('option', { value: '' }, 'Standard (ANSI B, the standard title block)'), ...items.map((t) => h('option', { value: t.file }, t.name)), h('option', { value: MANAGE }, 'Drawing templates…'));
    f.template.value = items.some((t) => t.file === select) ? select : '';
  };
  const showTemplate = () => {
    const d = tpl?.data;
    const st = { dim: f.dim.value, ...(d?.style || {}) };
    // (0.64.0: a template's sheet standing on end says so, its paper the other way round: ARCH E 36 x 48 portrait)
    const sz0 = SHEET_SIZES[d?.size] || SHEET_SIZES.B;
    const paperWords = d?.orient === 'portrait' ? `${sz0.name} ${sz0.h} x ${sz0.w} portrait` : sz0.label.replace(/[()]/g, '');
    cap.textContent = `${paperWords} · ${d?.style?.angle === 'first' ? 'first' : 'third'}-angle${d?.titleBlock ? ' · your title block' : ''}`;
    if (d) {
      const v = d.views || {};
      if (ORIENTS[v.orient]) f.orient.value = v.orient;
      for (const k of ['top', 'side', 'iso', 'parts']) if (typeof v[k] === 'boolean') f[k].checked = v[k];
      if (v.style) f.style.value = v.style;
      if (st.scaleForm) f.form.value = st.scaleForm;
      if (['bare', 'in', 'mark', 'ftin'].includes(st.dim)) f.dim.value = st.dim;
      drawSketch();
    }
    fill = d ? fillInBoxes(d, (k) => fieldDefault(d, k)) : null;
    fillWrap.replaceChildren(...(fill?.rows.length ? [h('div', { class: 'dw-new-cap' }, 'FILL IN (THE TEMPLATE ASKS FOR THESE)'), ...fill.rows] : []));
  };
  f.template.onchange = async () => {
    if (f.template.value === MANAGE) {
      const was = tpl?.file || '';
      f.template.value = was;
      const picked = await drawingTemplatesCmd(app, 'pick');
      await listTemplates(picked?.file || was);
      if (picked) { tpl = { file: picked.file, data: picked.data }; showTemplate(); }
      return;
    }
    if (!f.template.value) { tpl = null; showTemplate(); return; }
    try {
      const t = await host.templatesRead('drawing', f.template.value);
      tpl = { file: f.template.value, data: t.data };
    } catch (e) { toast(`The template could not be read: ${e.message || e}`, 'error', 6000); tpl = null; f.template.value = ''; }
    showTemplate();
  };
  listTemplates();
  // the drawing's own paper and style serve a sheet added to it: its Scale form and Dimensions rows go
  const formRow = row('Scale form', f.form), dimRow = row('Dimensions', f.dim);
  let named = false;
  f.name.oninput = () => { named = true; };
  const showAddTo = () => {
    const d = drawings.find((x) => x.id === f.addTo.value);
    formRow.style.display = dimRow.style.display = tplRow.style.display = d ? 'none' : '';
    fillWrap.style.display = d ? 'none' : '';
    if (!named) f.name.value = d ? sheetName(d) : newName;
  };
  f.addTo.onchange = showAddTo;
  showAddTo();
  const body = h('div', { class: 'dw-new' },
    h('div', { class: 'dw-new-cols' },
      h('div', null,
        drawings.length ? row('Add to', f.addTo) : null, tplRow,
        row('Name', f.name), row('Contents', f.contents), row('Base view', f.orient),
        row('Projected', h('div', { class: 'dw-chks' }, chk(f.top, 'Top'), chk(f.side, 'Side'), chk(f.iso, 'Iso'))),
        row('Style', f.style), formRow, dimRow,
        row('Project', f.project), row('Title', f.title), row('Heading', f.heading),
        row('', chk(f.parts, 'Parts list on the sheet'))),
      h('div', null, cap, sketch, fillWrap)));
  return new Promise((resolve) => {
    modal({
      title: 'NEW DRAWING FROM DESIGN', body, width: 760,
      buttons: [
        { label: 'OK', primary: true, action: async () => {
          try {
            await createDrawing(app, {
              addTo: drawings.length ? f.addTo.value || null : null,
              name: f.name.value.trim() || 'Drawing', bodies: f.contents.value === 'sel' ? selIds : null, orient: f.orient.value,
              top: f.top.checked, side: f.side.checked, iso: f.iso.checked, style: f.style.value, form: f.form.value, dim: f.dim.value,
              project: f.project.value.trim(), title: f.title.value.trim(), heading: f.heading.value.trim() || null, parts: f.parts.checked,
              template: tpl && !(drawings.length && f.addTo.value) ? applyTemplate(tpl.data, { Project: f.project.value.trim(), Title: f.title.value.trim(), ...(fill?.values() || {}) }) : null,
            });
          } catch (e) { console.error(e); toast(`New drawing: ${e.message || e}`, 'error', 6000); }
          resolve();
        } },
        { label: 'Cancel', action: () => { resolve(); } },
      ],
      onClose: () => resolve(),
    });
  });
}

/**
 * Create a drawing with the standard views laid out on sheet 1 and open it; with o.addTo (a drawing's id) the views go on
 * a new sheet of that drawing instead — a part's sheet: its own name, title block fields, heading and bodies (one drawing
 * per design, 0.28). Returns the drawing; the new sheet is the open one (ws.sheet).
 */
export async function createDrawing(app, o) {
  const doc = app.doc;
  const w = ws(app);
  const host = o.addTo ? (doc.data.drawings || []).find((d) => d.id === o.addTo) : null;
  // the precisions come from Preferences > Drawing (the defaults for new drawings), unless the caller gives its own
  const denom = o.denom ?? app.prefs.drawingDenom ?? 16, angDecimals = o.angDecimals ?? app.prefs.drawingAngDecimals ?? 0;
  let dw, sh;
  // a part's sheet is named after the part (one body picked), unless a name is given
  const partName = Array.isArray(o.bodies) && o.bodies.length === 1 ? doc.bodyState(o.bodies[0])?.name || null : null;
  if (host) {
    // a sheet of the design's drawing: the drawing's paper and style; what the part's own drawing would have had is the sheet's
    dw = host;
    sh = newSheet(dw.sheets.length + 1);
    sh.name = o.name || partName || sh.name;
    sh.title = newTitle({ project: o.project || '', title: o.title || '' });
    sh.heading = o.heading ?? headingOf(o.project, o.title);
    if (Array.isArray(o.bodies) && o.bodies.length) sh.bodies = [...o.bodies];
  } else {
    const tp = o.template || null;
    dw = newDrawing({
      name: o.name, bodies: o.bodies, project: o.project, title: o.title, heading: o.heading ?? tp?.heading ?? null, size: tp?.size || 'B', orient: tp?.orient || 'landscape',
      style: { denom, angDecimals, ...(tp?.style || {}), scaleForm: o.form || tp?.style?.scaleForm || 'ratio', dim: o.dim || tp?.style?.dim || 'bare' },
    });
    sh = dw.sheets[0];
    // a drawing template (0.35.0): its own title block, the names in it, its notes
    if (tp) {
      if (tp.titleBlock) dw.titleBlock = tp.titleBlock;
      const { custom, ...fields } = tp.title || {};
      Object.assign(dw.title, fields);
      if (custom) dw.title.custom = { ...custom };
      if (tp.notes?.length) sh.notes.push(...tp.notes);
    }
    sh.name = o.sheetName || partName || sh.name;
  }
  dw.open = true;
  const iso = ORIENTS[o.orient]?.iso;
  const front = { id: did('v'), type: 'base', orient: o.orient || 'front', scale: 1, at: [0, 0], style: iso ? 'visible' : (o.style || 'hidden'), label: ORIENTS[o.orient || 'front'].title };
  sh.views.push(front);
  const want = [];
  if (!iso) {
    if (o.top) want.push(['top', { id: did('v'), type: 'projected', parent: front.id, side: 'top', at: [0, 0], label: 'TOP VIEW' }]);
    if (o.side) want.push(['right', { id: did('v'), type: 'projected', parent: front.id, side: 'right', at: [0, 0], label: 'SIDE VIEW' }]);
    if (o.iso) want.push(['iso', { id: did('v'), type: 'projected', parent: front.id, side: 'iso-tr', at: [0, 0], label: 'ISO VIEW' }]);
  }
  for (const [, v] of want) sh.views.push(v);
  // named from where each looks from (a base turned to the right makes its right-hand view the BACK VIEW)
  for (const [, v] of want) v.label = projectedTitle(sh, v, dw.style?.angle);
  // extents at scale 1 -> layout
  const ext = {};
  const dFront = await w.engine.compute(dw, sh, front);
  ext.front = extentOf(dFront) || [10, 10];
  for (const [k, v] of want) ext[k] = extentOf(await w.engine.compute(dw, sh, v)) || [5, 5];
  let table = null, reserve = null;
  if (o.parts) {
    table = { id: did('t'), kind: 'parts', style: partsStyleFor(app, dw, sh), title: 'PARTS LIST', at: [0, 0] };
    const parts = await partsList(app, dw, { denom: dw.style.partsDenom || 16, sheet: sh });
    reserve = tableSize({ title: 'PARTS LIST', columns: partsColumns(table.style, { pn: partsHavePn(parts.rows) }), rows: parts.rows.length ? parts.rows : [{}], rowH: 0.22 }); // (0.118.0: its rows as they wrap)
    sh.tables.push(table);
  }
  // o.gap: room between the views (paper inches) — more when the views will carry dimensions
  const L = layoutStandard({ w: dw.w, h: dw.h, heading: sheetHeading(dw, sh), titleBlock: dw.titleBlock }, ext, { form: dw.style.scaleForm, reserve, ...(o.gap > 0 ? { gap: o.gap } : {}) });
  front.scale = L.scale;
  front.at = L.at.front || [dw.w / 2, dw.h / 2];
  for (const [k, v] of want) v.at = L.at[k] || [front.at[0] + 4, front.at[1]];
  if (table) { table.at = L.tableAt; table.anchor = L.tableAnchor; }
  const label = host ? 'New sheet' : 'New Drawing';
  doc.history.push(label);
  if (host) host.sheets.push(sh);
  else {
    if (!doc.data.drawings) doc.data.drawings = [];
    doc.data.drawings.push(dw);
  }
  doc.touch(label);
  w.engine.invalidate({ keepStopped: true });
  await w.open(dw.id, dw.sheets.indexOf(sh));
  return dw;
}

// ======================================================================== view placement tools
/**
 * Generic "place a view" tool: the view's ghost follows the cursor (optionally constrained), click places.
 * get(q) -> {view, data, at} (may be async; latest wins).
 */
function placeTool(app, { id, hint, get, commit, onCancel, keep = false }) {
  const w = ws(app);
  let cur = null, token = 0, last = null;
  const update = async (q) => {
    const t = ++token;
    const r = await get(q);
    if (t !== token) return;
    cur = r;
    w.renderOverlay();
  };
  const tool = {
    id, hint,
    move: (q) => { last = q; update(q); },
    down: async (q) => {
      await update(q);
      if (!cur?.data || cur.data.error) { if (cur?.data?.error) toast(cur.data.error, 'warn'); return; }
      const done = await commit(cur, q);
      if (done !== false && !keep) w.endTool();
    },
    overlay: () => {
      if (!cur?.data || !cur.at) return '';
      const s = cur.scale || scaleOf(w.sheet, cur.view);
      return w.ghostMarkup(cur.data, cur.at, s, cur.clip || null, viewCenter(w.sheet, cur.view, cur.data));
    },
    cancel: () => { token++; onCancel?.(); },
    refreshGhost: () => { if (last) update(last); },
  };
  w.startTool(tool);
  return tool;
}

// ------------------------------------------------------------------ base view
/** (0.118.0 c118v) What a new base view can show: the sheet's bodies, one component's bodies or one body. */
export function viewContents(app) {
  const opts = [{ value: '', label: 'The sheet\'s bodies' }];
  for (const c of app.components?.() || []) opts.push({ value: `c:${c.id}`, label: `${app.compLabel(c.id)} (component)` });
  for (const b of app.vp.bodies.values()) if (b.visible !== false) opts.push({ value: `b:${b.id}`, label: `${app.doc.bodyState(b.id).name || b.id} (body)` });
  return opts;
}
/** The body ids a Contents choice stands for (null: the sheet's). */
export function contentsBodies(app, value) {
  if (!value) return null;
  if (value.startsWith('c:')) { const ids = app.compBodies(value.slice(2)).filter((id) => app.vp.bodies.has(id)); return ids.length ? ids : null; }
  if (value.startsWith('b:')) return app.vp.bodies.has(value.slice(2)) ? [value.slice(2)] : null;
  return null;
}

async function baseViewCmd(app) {
  const w = ws(app);
  const dw = w.drawing, sh = w.sheet;
  const v = { id: did('v'), type: 'base', orient: 'front', scale: 1, at: null, style: 'hidden', tangent: true, label: ORIENTS.front.title };
  let data = await w.engine.compute(dw, sh, v);
  v.scale = defaultScale(w, data);
  let placed = false;
  const dlg = new CommandDialog(app, {
    title: 'BASE VIEW', icon: 'dw-base-view',
    onOK: async () => {
      if (!v.at) { toast('Click on the sheet to place the view', 'info'); return false; }
      w.endTool();
      await w.edit('Base View', (d, s) => { s.views.push(v); });
      w.sel.clear(); w.sel.add(v.id); w.render();
      return true;
    },
    onCancel: () => w.endTool(),
  });
  const contents = dlg.dropdown('contents', 'Contents', viewContents(app), '');
  const orient = dlg.dropdown('orient', 'Orientation', Object.entries(ORIENTS).map(([k, o]) => ({ value: k, label: o.label })), v.orient);
  const style = dlg.seg('style', 'Style', [{ value: 'hidden', label: 'Visible + hidden', icon: 'visual-style' }, { value: 'visible', label: 'Visible', icon: 'eye' }], v.style);
  const scale = dlg.dropdown('scale', 'Scale', scaleOptions(dw.style.scaleForm, v.scale), String(v.scale));
  const tangent = dlg.check('tangent', 'Tangent edges', true);
  const label = dlg.text('label', 'Label', v.label);
  const showLabel = dlg.check('showLabel', 'Show label', true);
  const recompute = async () => {
    const ids = contentsBodies(app, contents.value);
    if (ids) v.bodies = ids; else delete v.bodies;
    v.orient = orient.value;
    v.style = style.value;
    v.scale = Number(scale.value);
    v.tangent = tangent.value;
    v.label = label.value;
    v.showLabel = showLabel.value;
    data = await w.engine.compute(dw, sh, v);
    tool.refreshGhost();
    w.renderOverlay();
  };
  dlg.onChange((id) => {
    if (id === 'orient') { label.value = ORIENTS[orient.value].title; style.value = ORIENTS[orient.value].iso ? 'visible' : 'hidden'; }
    recompute();
  });
  const tool = placeTool(app, {
    id: 'dv.base', hint: 'Click on the sheet to place the base view, then OK', keep: true,
    get: (q) => ({ view: v, data, at: placed ? v.at : q, scale: v.scale }),
    commit: (cur, q) => { v.at = q; placed = true; w.hint('Change the options or click again to move it; OK to finish'); return false; },
    onCancel: () => dlg.close(true),
  });
  tool.get = undefined;
}

// ------------------------------------------------------------------ projected views
async function projectedViewCmd(app, args) {
  const w = ws(app);
  const parent = await pickView(app, 'Select the parent view', { preset: args?.parent });
  if (!parent) return;
  const dw = w.drawing, sh = w.sheet;
  const cache = new Map();
  const tmpFor = (side) => {
    if (!cache.has(side)) {
      const v = { id: did('v'), type: 'projected', parent: parent.id, side, at: [0, 0], label: sideTitle(side), ...bodiesFrom(sh, parent) };
      v.label = projectedTitle({ ...sh, views: [...sh.views, v] }, v, dw.style?.angle);
      cache.set(side, { v, data: w.engine.compute(dw, sh, v) });
    }
    return cache.get(side);
  };
  placeTool(app, {
    id: 'dv.projected', hint: 'Move around the parent view and click to place projected views; Enter to finish', keep: true,
    get: async (q) => {
      const side = sideFromOffset(q[0] - parent.at[0], q[1] - parent.at[1]);
      const t = tmpFor(side);
      const data = await t.data;
      const at = side === 'right' || side === 'left' ? [q[0], parent.at[1]] : side === 'top' || side === 'bottom' ? [parent.at[0], q[1]] : q;
      return { view: t.v, data, at, scale: scaleOf(sh, parent) };
    },
    commit: async (cur) => {
      const v = { ...cur.view, id: did('v'), at: cur.at };
      await w.edit('Projected View', (d, s) => { s.views.push(v); });
      cache.delete(v.side);
      return false; // keep placing
    },
  });
}

// ------------------------------------------------------------------ section view
async function sectionViewCmd(app, args) {
  const w = ws(app);
  // (0.92.0) a duct plan too: a section through the takeoff (ductSectionCmd)
  const parent = await pickView(app, 'Select the view to cut', { preset: args?.parent, filter: (v) => v.type === 'base' || v.type === 'projected' || v.type === 'plan' });
  if (!parent) return;
  if (parent.type === 'plan') return ductSectionCmd(app, parent);
  const dw = w.drawing, sh = w.sheet;
  const X = w.xfs.get(parent.id);
  if (!X) { toast('That view has no geometry yet', 'warn'); return; }
  const letter = nextLetter(dw);
  let A = null, B = null, snap = null, cursor = null;
  const cache = new Map();
  const st = { stage: 'a' };
  const lineHV = (a, q) => {
    // horizontal / vertical inference
    const dx = q[0] - a[0], dy = q[1] - a[1];
    if (Math.abs(dy) < 0.08 * Math.abs(dx)) return [q[0], a[1]];
    if (Math.abs(dx) < 0.08 * Math.abs(dy)) return [a[0], q[1]];
    return q;
  };
  const toolObj = {
    id: 'dv.section', hint: 'Click the start of the section line',
    move: async (q) => {
      cursor = q;
      if (st.stage === 'a') { snap = w.snapAt(q, { kinds: new Set(['point']), view: parent.id }); return; }
      if (st.stage === 'b') {
        snap = w.snapAt(q, { kinds: new Set(['point']), view: parent.id });
        return;
      }
      if (st.stage === 'place') {
        const a = A, b = B;
        const tw = X.U(q);
        const cr = (b[0] - a[0]) * (tw[1] - a[1]) - (b[1] - a[1]) * (tw[0] - a[0]);
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (Math.abs(cr) < 1e-6 * L * L) return; // on the line: no side yet
        const s = Math.sign(cr);
        if (!cache.has(s)) {
          // a point clearly on that side of the line (left normal of a->b times the side)
          const nl = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
          const toward = [(a[0] + b[0]) / 2 + s * nl[0] * L, (a[1] + b[1]) / 2 + s * nl[1] * L];
          const v = { id: did('v'), type: 'section', parent: parent.id, section: { a, b, toward, letter }, at: [0, 0], style: 'visible', ...bodiesFrom(sh, parent) };
          cache.set(s, { v, data: w.engine.compute(dw, sh, v) });
        }
        const c = cache.get(s);
        const data = await c.data;
        if (cursor !== q) return;
        const ax = alignAxis(c.v);
        const at = ax === 'x' ? [q[0], parent.at[1]] : ax === 'y' ? [parent.at[0], q[1]] : q;
        st.cur = { v: c.v, data, at };
      }
    },
    down: async (q) => {
      if (st.stage === 'a') {
        const p = snap ? snap.q : q;
        A = X.U(p); st.qa = p; st.stage = 'b'; w.hint('Click the end of the section line');
        return;
      }
      if (st.stage === 'b') {
        const p = snap ? snap.q : lineHV(st.qa, q);
        B = X.U(p); st.qb = p;
        if (Math.hypot(B[0] - A[0], B[1] - A[1]) < 1e-6) return;
        st.stage = 'place'; w.hint('Move to the side to look from and click to place the section view');
        return;
      }
      if (st.stage === 'place') {
        cursor = q;
        await toolObj.move(q); // the placement side's geometry may still be on its way
      }
      if (st.stage === 'place' && st.cur?.data && !st.cur.data.error) {
        const v = { ...st.cur.v, id: did('v'), at: st.cur.at, label: `SECTION ${letter}-${letter}` };
        await w.edit('Section View', (d, s) => { s.views.push(v); });
        w.endTool();
      } else if (st.cur?.data?.error) toast(st.cur.data.error, 'warn');
    },
    overlay: () => {
      let s = '';
      if (snap && st.stage !== 'place') s += w.snapMarkup(snap);
      const k = 1 / (96 * w.zoom);
      const line = (p, q2) => `<line x1="${p[0]}" y1="${p[1]}" x2="${q2[0]}" y2="${q2[1]}" stroke="#d9822b" stroke-width="${3 * k}" stroke-dasharray="${12 * k} ${4 * k} ${3 * k} ${4 * k}"/>`;
      if (st.stage === 'b' && cursor) { const e = snap ? snap.q : lineHV(st.qa, cursor); s += line(st.qa, e) + cutCue(w, st.qa, e); }
      if (st.stage === 'place') {
        s += line(st.qa, st.qb) + cutCue(w, st.qa, st.qb);
        if (st.cur?.data) s += w.ghostMarkup(st.cur.data, st.cur.at, scaleOf(sh, parent), null, viewCenter(sh, st.cur.v, st.cur.data));
      }
      return s;
    },
    escape: () => {
      if (st.stage === 'place') { st.stage = 'b'; st.cur = null; w.hint('Click the end of the section line'); return true; }
      if (st.stage === 'b') { st.stage = 'a'; w.hint('Click the start of the section line'); return true; }
      return false;
    },
  };
  w.startTool(toolObj);
}

// (0.92.0) a section through the takeoff on a duct plan (ductsection.js): the cut line's start and end on the plan, the
// side it is looked from, then where the section view goes on the sheet (anywhere: it is not lined up with the plan)
async function ductSectionCmd(app, parent) {
  const w = ws(app);
  const dw = w.drawing, sh = w.sheet;
  const X = w.xfs.get(parent.id);
  if (!X || !w.viewData?.get(parent.id)?.plan) { toast('That duct plan has nothing drawn yet: build the takeoff first', 'warn'); return; }
  const letter = nextLetter(dw);
  const scale = scaleOf(sh, parent);
  let snap = null, cursor = null;
  const st = { stage: 'a', qa: null, qb: null, A: null, B: null, toward: null, cur: null };
  const lineHV = (a, q) => {
    const dx = q[0] - a[0], dy = q[1] - a[1];
    if (Math.abs(dy) < 0.08 * Math.abs(dx)) return [q[0], a[1]];
    if (Math.abs(dx) < 0.08 * Math.abs(dy)) return [a[0], q[1]];
    return q;
  };
  // a plan point on the cursor's side of the line (as far off it as the line is long), or null on the line
  const sideOf = (q) => {
    const a = st.A, b = st.B, tw = X.U(q);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const cr = (b[0] - a[0]) * (tw[1] - a[1]) - (b[1] - a[1]) * (tw[0] - a[0]);
    if (Math.abs(cr) < 1e-6 * L * L) return null;
    const sgn = Math.sign(cr), nl = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    return [(a[0] + b[0]) / 2 + sgn * nl[0] * L, (a[1] + b[1]) / 2 + sgn * nl[1] * L];
  };
  const hints = { a: 'Click the start of the section line on the duct plan', b: 'Click the end of the section line', side: 'Move to the side to look from and click', place: 'Click where the section view goes on the sheet' };
  const toolObj = {
    id: 'dv.section', hint: hints.a,
    move: async (q) => {
      cursor = q;
      if (st.stage === 'a' || st.stage === 'b') { snap = w.snapAt(q, { kinds: new Set(['point']), view: parent.id }); return; }
      if (st.stage === 'side') { const t = sideOf(q); if (t) st.toward = t; return; }
      if (st.stage === 'place' && st.cur) st.cur.at = q;
    },
    down: async (q) => {
      if (st.stage === 'a') {
        const p = snap ? snap.q : q;
        st.A = X.U(p); st.qa = p; st.stage = 'b'; w.hint(hints.b);
        return;
      }
      if (st.stage === 'b') {
        const p = snap ? snap.q : lineHV(st.qa, q);
        const B = X.U(p);
        // (a section line an inch long or more on the plan)
        if (Math.hypot(B[0] - st.A[0], B[1] - st.A[1]) < 1) return;
        st.B = B; st.qb = p; st.toward = null; st.stage = 'side'; w.hint(hints.side);
        return;
      }
      if (st.stage === 'side') {
        const t = sideOf(q) || st.toward;
        if (!t) return;
        st.toward = t;
        const v = { id: did('v'), type: 'ductsection', parent: parent.id, cut: { a: st.A, b: st.B, toward: t, letter, depth: SECTION_DEPTH }, at: q, scale, label: `SECTION ${letter}-${letter}` };
        const data = await w.engine.compute(dw, sh, v);
        if (data?.error) { toast(data.error, 'warn'); return; }
        st.cur = { v, data, at: cursor || q };
        st.stage = 'place'; w.hint(hints.place);
        return;
      }
      if (st.stage === 'place' && st.cur) {
        const v = { ...st.cur.v, id: did('v'), at: q };
        delete v.ref2;
        await w.edit('Section View', (d, s2) => { s2.views.push(v); });
        w.endTool();
        w.sel.clear(); w.sel.add(v.id); w.render();
      }
    },
    overlay: () => {
      let out = '';
      if (snap && (st.stage === 'a' || st.stage === 'b')) out += w.snapMarkup(snap);
      const k = 1 / (96 * w.zoom);
      const line = (p, q2) => `<line x1="${p[0]}" y1="${p[1]}" x2="${q2[0]}" y2="${q2[1]}" stroke="#d9822b" stroke-width="${3 * k}" stroke-dasharray="${12 * k} ${4 * k} ${3 * k} ${4 * k}"/>`;
      if (st.stage === 'b' && cursor) { const e = snap ? snap.q : lineHV(st.qa, cursor); out += line(st.qa, e) + cutCue(w, st.qa, e); }
      if (st.stage === 'side' || st.stage === 'place') {
        out += line(st.qa, st.qb) + cutCue(w, st.qa, st.qb);
        // the way it looks: an arrow at each end
        const F = st.toward && sectionFrame({ a: st.A, b: st.B, toward: st.toward });
        if (F) {
          const d = [F.look[0], -F.look[1]], n = 0.3;
          for (const e of [st.qa, st.qb]) {
            const tip = [e[0] + d[0] * n, e[1] + d[1] * n], l = [-d[1] * 0.07, d[0] * 0.07];
            out += `<path d="M${e[0]} ${e[1]}L${tip[0]} ${tip[1]}M${tip[0] - d[0] * 0.12 + l[0]} ${tip[1] - d[1] * 0.12 + l[1]}L${tip[0]} ${tip[1]}L${tip[0] - d[0] * 0.12 - l[0]} ${tip[1] - d[1] * 0.12 - l[1]}" fill="none" stroke="#d9822b" stroke-width="${2.4 * k}"/>`;
          }
        }
      }
      if (st.stage === 'place' && st.cur?.data) out += w.ghostMarkup(st.cur.data, st.cur.at, st.cur.v.scale, null, st.cur.data.center);
      return out;
    },
    escape: () => {
      if (st.stage === 'place') { st.stage = 'side'; st.cur = null; w.hint(hints.side); return true; }
      if (st.stage === 'side') { st.stage = 'b'; w.hint(hints.b); return true; }
      if (st.stage === 'b') { st.stage = 'a'; w.hint(hints.a); return true; }
      return false;
    },
  };
  w.startTool(toolObj);
}

// ------------------------------------------------------------------ detail view
async function detailViewCmd(app, args) {
  const w = ws(app);
  const parent = await pickView(app, 'Select the view to detail', { preset: args?.parent, filter: (v) => v.type !== 'detail' });
  if (!parent) return;
  const dw = w.drawing, sh = w.sheet;
  const X = w.xfs.get(parent.id);
  const pd = w.viewData.get(parent.id);
  if (!X || !pd) { toast('That view has no geometry yet', 'warn'); return; }
  const letter = nextLetter(dw);
  const ps = scaleOf(sh, parent);
  const st = { stage: 'c' };
  let snap = null;
  w.startTool({
    id: 'dv.detail', hint: 'Click the centre of the detail',
    move: (q) => {
      st.q = q;
      if (st.stage === 'c') snap = w.snapAt(q, { kinds: new Set(['point']), view: parent.id });
      else snap = null;
    },
    down: async (q) => {
      if (st.stage === 'c') { st.qc = snap ? snap.q : q; st.c = X.U(st.qc); st.stage = 'r'; w.hint('Click to set the detail radius'); return; }
      if (st.stage === 'r') {
        const rp = Math.hypot(q[0] - st.qc[0], q[1] - st.qc[1]);
        if (rp < 0.05) return;
        st.r = rp / ps;
        let s = snapScale(2 * ps, dw.style.scaleForm);
        for (const k of [4, 8]) if (2 * st.r * s < 1.6) s = snapScale(k * ps, dw.style.scaleForm);
        st.s = s;
        st.stage = 'place'; w.hint('Click to place the detail view');
        return;
      }
      if (st.stage === 'place') {
        const v = { id: did('v'), type: 'detail', parent: parent.id, detail: { c: st.c, r: st.r, letter }, scale: st.s, at: q, label: `DETAIL ${letter}` };
        await w.edit('Detail View', (d, s2) => { s2.views.push(v); });
        w.endTool();
      }
    },
    overlay: () => {
      const k = 1 / (96 * w.zoom);
      let s = snap ? w.snapMarkup(snap) : '';
      if (st.stage === 'r' && st.q) s += `<circle cx="${st.qc[0]}" cy="${st.qc[1]}" r="${Math.hypot(st.q[0] - st.qc[0], st.q[1] - st.qc[1])}" fill="none" stroke="#d9822b" stroke-width="${2 * k}" stroke-dasharray="${8 * k} ${3 * k}"/>`;
      if (st.stage === 'place' && st.q) {
        s += `<circle cx="${st.qc[0]}" cy="${st.qc[1]}" r="${st.r * ps}" fill="none" stroke="#d9822b" stroke-width="${2 * k}"/>`;
        s += clippedGhost(w, pd, st.q, st.c, st.s, st.r * st.s);
      }
      return s;
    },
    escape: () => { if (st.stage !== 'c') { st.stage = 'c'; w.hint('Click the centre of the detail'); return true; } return false; },
  });
}

function clippedGhost(w, data, at, c, s, r) {
  const X = xform(at, c, s);
  let d = '';
  const box = [at[0] - r, at[1] - r, at[0] + r, at[1] + r];
  for (const pl of data.curves.visible || []) {
    let seg = '';
    let inBox = false;
    for (let k = 0; k + 1 < pl.length; k += 2) {
      const q = X.P([pl[k], pl[k + 1]]);
      if (q[0] >= box[0] && q[0] <= box[2] && q[1] >= box[1] && q[1] <= box[3]) inBox = true;
      seg += `${k ? 'L' : 'M'}${q[0].toFixed(4)} ${q[1].toFixed(4)}`;
    }
    if (inBox) d += seg;
  }
  const k = 1 / (96 * w.zoom);
  const cid = 'dwclip';
  return `<defs><clipPath id="${cid}"><circle cx="${at[0]}" cy="${at[1]}" r="${r}"/></clipPath></defs><path d="${d}" clip-path="url(#${cid})" fill="none" stroke="#2f8fd8" stroke-width="${1.2 * k}"/><circle cx="${at[0]}" cy="${at[1]}" r="${r}" fill="none" stroke="#2f8fd8" stroke-width="${k}"/>`;
}

// ------------------------------------------------------------------ flat pattern / duct blanks
async function flatViewCmd(app) {
  const w = ws(app);
  const bodies = [...app.vp.bodies.values()].filter((b) => b.meta?.sheet && b.kind !== 'duct');
  if (!bodies.length) { toast('No sheet metal bodies in the design', 'info'); return; }
  const dw = w.drawing, sh = w.sheet;
  const sel = app.selection.find((s) => s.bodyId && bodies.some((b) => b.id === s.bodyId))?.bodyId;
  const v = { id: did('v'), type: 'flat', flat: { body: sel || bodies[0].id }, rot: 0, bendNotes: true, scale: 1, at: null, label: 'FLAT PATTERN' };
  let data = await w.engine.compute(dw, sh, v);
  v.scale = defaultScale({ ...w, sheet: { views: [] }, drawing: dw }, data);
  let placed = false;
  const dlg = new CommandDialog(app, {
    title: 'FLAT PATTERN VIEW', icon: 'sm-flat-pattern',
    onOK: async () => {
      if (!v.at) { toast('Click on the sheet to place the view', 'info'); return false; }
      w.endTool();
      await w.edit('Flat Pattern View', (d, s) => { s.views.push(v); });
      return true;
    },
    onCancel: () => w.endTool(),
  });
  const body = dlg.dropdown('body', 'Body', bodies.map((b) => ({ value: b.id, label: app.doc.bodyState(b.id).name || b.id })), v.flat.body);
  const rot = dlg.seg('rot', 'Rotate', [0, 90, 180, 270].map((a) => ({ value: String(a), label: `${a}°` })), '0');
  const scale = dlg.dropdown('scale', 'Scale', scaleOptions(dw.style.scaleForm, v.scale), String(v.scale));
  const notes = dlg.check('notes', 'Bend notes', true);
  const label = dlg.text('label', 'Label', v.label);
  dlg.onChange(async () => {
    v.flat.body = body.value; v.rot = Number(rot.value); v.scale = Number(scale.value); v.bendNotes = notes.value; v.label = label.value;
    data = await w.engine.compute(dw, sh, v);
    if (data.error) dlg.message(data.error); else dlg.message('');
    tool.refreshGhost(); w.renderOverlay();
  });
  if (data.error) dlg.message(data.error);
  const tool = placeTool(app, {
    id: 'dv.flat', hint: 'Click on the sheet to place the flat pattern, then OK', keep: true,
    get: (q) => ({ view: v, data, at: placed ? v.at : q, scale: v.scale }),
    commit: (cur, q) => { v.at = q; placed = true; return false; },
    onCancel: () => dlg.close(true),
  });
}

async function blankViewCmd(app) {
  const w = ws(app);
  const rows = ductFittings(app).filter((r) => r.item);
  if (!rows.length) { toast('No duct fittings in the design', 'info'); return; }
  const dw = w.drawing, sh = w.sheet;
  const sel = app.selection.find((s) => s.bodyId && rows.some((r) => r.bodyId === s.bodyId))?.bodyId;
  const v = { id: did('v'), type: 'blank', blank: { body: sel || rows[0].bodyId }, scale: 1 / 8, at: null, label: '' };
  const name = (id) => rows.find((r) => r.bodyId === id)?.name || id;
  v.label = `${name(v.blank.body).toUpperCase()} FLAT PATTERNS`;
  let data = await w.engine.compute(dw, sh, v);
  if (extentOf(data)) v.scale = fitScale(extentOf(data), [dw.w * 0.85, dw.h * 0.35], dw.style.scaleForm);
  let placed = false;
  const dlg = new CommandDialog(app, {
    title: 'DUCT FLAT PATTERNS VIEW', icon: 'duct-flat-patterns',
    onOK: async () => {
      if (!v.at) { toast('Click on the sheet to place the view', 'info'); return false; }
      if (data.error) { toast(data.error, 'warn'); return false; }
      w.endTool();
      await w.edit('Duct Flat Patterns View', (d, s) => { s.views.push(v); });
      return true;
    },
    onCancel: () => w.endTool(),
  });
  const fit = dlg.dropdown('fit', 'Fitting', rows.map((r) => ({ value: r.bodyId, label: `${r.name} — ${r.label}` })), v.blank.body);
  const scale = dlg.dropdown('scale', 'Scale', scaleOptions(dw.style.scaleForm, v.scale), String(v.scale));
  const label = dlg.text('label', 'Label', v.label);
  dlg.info('Blanks come from AlmostCAM (every notch, seam and connector allowance is the shop\'s number) and are kept in the drawing.');
  dlg.onChange(async (id) => {
    if (id === 'fit') { v.blank = { body: fit.value }; label.value = `${name(fit.value).toUpperCase()} FLAT PATTERNS`; }
    v.scale = Number(scale.value); v.label = label.value;
    data = await w.engine.compute(dw, sh, v);
    dlg.message(data.error || '');
    tool.refreshGhost(); w.renderOverlay();
  });
  if (data.error) dlg.message(data.error);
  const tool = placeTool(app, {
    id: 'dv.blank', hint: 'Click on the sheet to place the flat patterns, then OK', keep: true,
    get: (q) => ({ view: v, data, at: placed ? v.at : q, scale: v.scale }),
    commit: (cur, q) => { v.at = q; placed = true; return false; },
    onCancel: () => dlg.close(true),
  });
}

// ======================================================================== dimensions
/** The foot of p on the segment [a, b], kept on it. */
function clampFoot(p, [a, b]) {
  const t = Math.max(0, Math.min(1, tAlong(p, [a, b])));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function dimTool(app) {
  const w = ws(app);
  const st = { stage: 0 };
  let snap = null, cursor = null;
  const reset = () => { st.stage = 0; st.a = st.b = st.line = st.line2 = st.circle = st.circle2 = st.at1 = null; w.hint('Select a point, line or circle'); };
  const kindsFor = () => {
    if (st.stage === 0) return new Set(['point', 'circle', 'line']);
    if (st.stage === 'pt') return new Set(['point']);
    if (st.stage === 'line') return new Set(['line']);
    if (st.stage === 'placeCircle') return new Set(['circle']); // --- 0.113.0 c115d --- a second arc: a slot's length
    return new Set();
  };
  const viewOf = (id) => w.item(id)?.obj;
  /** Paper dim object for the preview / the new dimension's geometry. */
  const preview = (q) => {
    const X = w.xfs.get(st.view);
    if (!X) return null;
    const dwg = w.drawing;
    const mk = (kind, pts, extra) => {
      const val = measureDim({ kind, ...extra }, pts);
      return { kind, ...extra, text: dimDisplay({ kind }, val, dwg.style) };
    };
    if (st.stage === 'placeLinear' || (st.stage === 'line' && !snap)) {
      const a = st.stage === 'line' ? st.line.a : st.a.p, b = st.stage === 'line' ? st.line.b : st.b.p;
      const pa = X.P(a), pb = X.P(b);
      const orient = inferOrient(pa, pb, q);
      return { ...mk('linear', { a, b }, { orient }), a: pa, b: pb, at: q, orient };
    }
    if (st.stage === 'placeCircle') {
      const c = st.circle;
      const kind = c.full === false ? 'radius' : 'diameter';
      return { ...mk(kind, { c: c.c, r: c.r }, {}), c: X.P(c.c), r: c.r * X.s, at: q };
    }
    if (st.stage === 'placeAngular') {
      const P = angularRays(st.line.a, st.line.b, st.line2.a, st.line2.b, X.U(q));
      if (!P) return null;
      return { ...mk('angular', P, {}), c: X.P(P.c), a: X.P(P.a), b: X.P(P.b), at: q };
    }
    // --- 0.113.0 c115d --- two arcs or circles: the length across them (a slot's overall length)
    if (st.stage === 'placeArcs') {
      const a = st.circle.c, b = st.circle2.c;
      const pa = X.P(a), pb = X.P(b);
      const orient = inferOrient(pa, pb, q);
      const dm0 = { kind: 'linear', orient, arcs: { mode: 'max', ra: st.circle.r, rb: st.circle2.r } };
      const P2 = arcEnds(dm0, { a, b });
      return { ...mk('linear', P2, { orient }), a: X.P(P2.a), b: X.P(P2.b), at: q, orient };
    }
    // (0.77.0) two parallel lines: square across them, from where the first was picked (a grid line to a duct's center line)
    if (st.stage === 'placePar') {
      const a = st.at1, b = foot(a, [st.line2.a, st.line2.b]);
      const pa = X.P(a), pb = X.P(b);
      const orient = inferOrient(pa, pb, q);
      return { ...mk('linear', { a, b }, { orient }), a: pa, b: pb, at: q, orient };
    }
    return null;
  };
  /** A line's end as a point snap that still knows the line it is on (a duct's: it follows the duct). */
  const lineEnd = (l, p) => ({ type: 'point', view: st.view, p, ref: l.ref || null, a: l.a, b: l.b, kind: l.kind });
  const create = async (q) => {
    const v = viewOf(st.view);
    if (!v) return;
    const off = [q[0] - v.at[0], q[1] - v.at[1]];
    const pv = preview(q);
    let dm = null;
    if (st.stage === 'placeLinear' || st.stage === 'line') {
      const sa = st.stage === 'line' ? lineEnd(st.line, st.line.a) : st.a;
      const sb = st.stage === 'line' ? lineEnd(st.line, st.line.b) : st.b;
      dm = { id: did('d'), kind: 'linear', view: st.view, orient: pv.orient, a: await w.anchorFor(sa), b: await w.anchorFor(sb), off };
    } else if (st.stage === 'placePar') {
      const a = st.at1, b = foot(a, [st.line2.a, st.line2.b]);
      const an = await w.anchorFor(lineEnd(st.line, a)), bn = await w.anchorFor(lineEnd(st.line2, b));
      // (the second line kept as itself where it is no duct's: the dimension measures to it)
      if (!bn.duct && !bn.line) bn.line = [[...st.line2.a], [...st.line2.b]];
      dm = { id: did('d'), kind: 'linear', par: true, view: st.view, orient: pv.orient, a: an, b: bn, off };
    } else if (st.stage === 'placeArcs') {
      // --- 0.113.0 c115d --- across two arcs: anchored on their centers, measured over them
      const an = await w.anchorFor({ ...st.circle, type: 'circle' }), bn = await w.anchorFor({ ...st.circle2, type: 'circle' });
      dm = { id: did('d'), kind: 'linear', view: st.view, orient: pv.orient, a: { ...an, r: st.circle.r }, b: { ...bn, r: st.circle2.r }, arcs: { mode: 'max', ra: st.circle.r, rb: st.circle2.r }, off };
    } else if (st.stage === 'placeCircle') {
      const an = await w.anchorFor({ ...st.circle, type: 'circle' });
      dm = { id: did('d'), kind: st.circle.full === false ? 'radius' : 'diameter', view: st.view, circle: { ...an, c: st.circle.c, r: st.circle.r }, off };
    } else if (st.stage === 'placeAngular') {
      const an = async (l) => [await w.anchorFor({ type: 'point', view: st.view, p: l.a }), await w.anchorFor({ type: 'point', view: st.view, p: l.b })];
      dm = { id: did('d'), kind: 'angular', view: st.view, lines: [await an(st.line), await an(st.line2)], off };
    }
    if (dm) await w.edit('Dimension', (d, s) => { s.dims.push(dm); }, { recompute: false });
    // (0.77.0) Continue and Baseline go on from it
    if (dm) w.lastDimId = dm.id;
    reset();
  };
  w.startTool({
    id: 'dw.dim', hint: 'Select a point, line or circle',
    move: (q) => {
      cursor = q;
      snap = w.snapAt(q, { kinds: kindsFor(), view: st.stage === 0 ? null : st.view });
    },
    down: async (q) => {
      if (st.stage === 0) {
        if (!snap) return;
        st.view = snap.view;
        if (snap.type === 'point') { st.a = snap; st.stage = 'pt'; w.hint('Select the second point (or press Esc)'); }
        else if (snap.type === 'circle') { st.circle = snap; st.stage = 'placeCircle'; w.hint('Click to place the dimension, or select a second arc for the length across both'); }
        else if (snap.type === 'line') {
          st.line = snap; st.stage = 'line';
          // (where on it it was picked: a dimension to a parallel line starts there)
          const X = w.xfs.get(snap.view);
          st.at1 = X ? clampFoot(X.U(q), [snap.a, snap.b]) : [...snap.a];
          w.hint('Click to place the length, or select a second line: a parallel one for the distance across, another for the angle');
        }
        snap = null;
        return;
      }
      if (st.stage === 'pt') {
        if (!snap) return;
        if (Math.hypot(snap.p[0] - st.a.p[0], snap.p[1] - st.a.p[1]) < 1e-9) return;
        st.b = snap; st.stage = 'placeLinear'; snap = null; w.hint('Click to place the dimension');
        return;
      }
      if (st.stage === 'line') {
        if (snap && snap.type === 'line' && (snap.qa !== st.line.qa)) {
          if (parallel([st.line.a, st.line.b], [snap.a, snap.b])) {
            // (0.77.0) parallel: the distance square across them
            const d = Math.hypot(...[0, 1].map((k) => foot(st.at1, [snap.a, snap.b])[k] - st.at1[k]));
            if (!(d > 1e-6)) { toast('Those lines lie on each other', 'info'); return; }
            st.line2 = snap; st.stage = 'placePar'; snap = null; w.hint('Click to place the distance across');
            return;
          }
          if (!angularRays(st.line.a, st.line.b, snap.a, snap.b)) { toast('Those lines are parallel', 'info'); return; }
          st.line2 = snap; st.stage = 'placeAngular'; snap = null; w.hint('Click to place the angle');
          return;
        }
        await create(q);
        return;
      }
      // --- 0.113.0 c115d --- a second arc picked while placing a diameter: the length across the two
      if (st.stage === 'placeCircle' && snap?.type === 'circle' && Math.hypot(snap.c[0] - st.circle.c[0], snap.c[1] - st.circle.c[1]) > 1e-6) {
        st.circle2 = snap; st.stage = 'placeArcs'; snap = null; w.hint('Click to place the length across the two (Edit: to their centers, or between them)');
        return;
      }
      if (st.stage === 'placeLinear' || st.stage === 'placeCircle' || st.stage === 'placeAngular' || st.stage === 'placePar' || st.stage === 'placeArcs') await create(q);
    },
    overlay: () => {
      let s = snap ? w.snapMarkup(snap) : '';
      if (st.stage === 'pt' && st.a) s += w.snapMarkup({ ...st.a, type: 'point' });
      if (st.line) s += w.snapMarkup({ ...st.line, type: 'line' });
      if (st.line2) s += w.snapMarkup({ ...st.line2, type: 'line' });
      if (cursor && st.stage !== 0 && st.stage !== 'pt') { const pv = preview(cursor); if (pv && !(st.stage === 'line' && snap)) s += w.dimMarkup(pv, dimPreviewColor(pv)); }
      return s;
    },
    escape: () => { if (st.stage !== 0) { reset(); return true; } return false; },
  });
}

// ======================================================================== text, leader, balloons, marks
function noteDialog(title, note = {}) {
  return new Promise((resolve) => {
    const ta = h('textarea', { class: 'inp dw-note-text', rows: 4, spellcheck: 'true' });
    ta.value = note.text || '';
    const size = h('select', { class: 'inp' }, [['0.1', 'Small (0.10")'], ['0.125', 'Normal (0.125")'], ['0.18', 'Large (0.18")'], ['0.25', 'Heading (0.25")'], ['0.5', 'Divider (0.50")']].map(([v, l]) => h('option', { value: v }, l)));
    size.value = String(note.size || 0.125);
    const color = h('select', { class: 'inp' }, h('option', { value: '#000' }, 'Black'), h('option', { value: '#d00000' }, 'Red (review / spec comment)'));
    color.value = note.color || '#000';
    const align = h('select', { class: 'inp' }, h('option', { value: 'start' }, 'Left'), h('option', { value: 'middle' }, 'Centre'));
    align.value = note.align || 'start';
    // (0.118.0 c118v) bold letters: a heading on a part's sheet
    const bold = h('input', { type: 'checkbox' });
    bold.checked = !!note.bold;
    const read = () => ({ text: ta.value.replace(/\s+$/, ''), size: Number(size.value), color: color.value, align: align.value, bold: bold.checked });
    let out = null;
    const m = modal({
      title, width: 460,
      body: h('div', { class: 'dw-note-dlg' }, ta,
        h('div', { class: 'drow' }, h('label', null, 'Size'), size),
        h('div', { class: 'drow' }, h('label', null, 'Colour'), color),
        h('div', { class: 'drow' }, h('label', null, 'Align'), align),
        h('div', { class: 'drow' }, h('label', null, 'Bold'), bold),
        fieldRow(ta), // --- 0.113.0 c115d --- fields that fill from the design
        h('div', { class: 'dw-tip' }, 'Leader notes explain why, not just what. Start a free note with * for approximations (*Approximate weight 80-90 lbs).')),
      buttons: [
        { label: 'OK', primary: true, action: () => { out = read(); } },
        { label: 'Cancel' },
      ],
      onClose: () => resolve(out && out.text ? out : null),
    });
    ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && e.ctrlKey) { out = read(); m.close(); } });
    setTimeout(() => ta.focus(), 0);
  });
}

function textTool(app) {
  const w = ws(app);
  w.startTool({
    id: 'dw.text', hint: 'Click where the text goes',
    down: async (q) => {
      const n = await noteDialog('TEXT');
      if (!n) return;
      await w.edit('Text', (d, s) => { s.notes.push({ id: did('n'), at: q, ...n }); }, { recompute: false });
    },
  });
}

function leaderTool(app) {
  const w = ws(app);
  const st = { stage: 0 };
  let snap = null, cur = null;
  w.startTool({
    id: 'dw.leader', hint: 'Click what the leader points at',
    move: (q) => { cur = q; snap = st.stage === 0 ? w.snapAt(q, { kinds: new Set(['point', 'line', 'circle']) }) : null; },
    down: async (q) => {
      if (st.stage === 0) {
        st.tq = snap ? (snap.type === 'circle' ? nearestOnCircle(snap, q) : snap.type === 'line' ? q : snap.q) : q;
        st.view = (snap && w.item(snap.view)?.obj) || w.viewAt(st.tq, 0);
        st.stage = 1; w.hint('Click where the text goes');
        return;
      }
      const n = await noteDialog('LEADER NOTE');
      if (n) {
        const v = st.view;
        const X = v && w.xfs.get(v.id);
        const note = X
          ? { id: did('n'), view: v.id, off: [q[0] - v.at[0], q[1] - v.at[1]], leader: X.U(st.tq), ...n }
          : { id: did('n'), at: q, leader: st.tq, leaderView: false, ...n };
        await w.edit('Leader', (d, s) => { s.notes.push(note); }, { recompute: false });
      }
      st.stage = 0; w.hint('Click what the leader points at');
    },
    overlay: () => {
      let s = snap ? w.snapMarkup(snap) : '';
      if (st.stage === 1 && cur) s += `<line x1="${st.tq[0]}" y1="${st.tq[1]}" x2="${cur[0]}" y2="${cur[1]}" stroke="#1f7ac0" stroke-width="0.01"/>`;
      return s;
    },
    escape: () => { if (st.stage) { st.stage = 0; w.hint('Click what the leader points at'); return true; } return false; },
  });
}

function nearestOnCircle(c, q) {
  const d = Math.hypot(q[0] - c.q[0], q[1] - c.q[1]) || 1;
  return [c.q[0] + (q[0] - c.q[0]) * c.rq / d, c.q[1] + (q[1] - c.q[1]) * c.rq / d];
}

/** Body of a view under paper point q: nearest associative snap's body, else the smallest body box holding it. */
export function bodyAt(w, q) {
  const v = w.viewAt(q, 0.05);
  if (!v || v.type === 'flat' || v.type === 'blank' || v.type === 'detail') return null;
  const X = w.xfs.get(v.id), d = w.viewData.get(v.id);
  if (!X || !d) return null;
  let best = null, bd = 0.35;
  for (const s of w.snaps.pts) {
    if (s.view !== v.id || !s.body) continue;
    const dd = Math.hypot(s.q[0] - q[0], s.q[1] - q[1]);
    if (dd < bd) { bd = dd; best = s.body; }
  }
  const u = X.U(q);
  if (!best) {
    let area = Infinity;
    for (const b of d.bodies || []) {
      if (!b.bbox) continue;
      if (u[0] < b.bbox[0] || u[0] > b.bbox[2] || u[1] < b.bbox[1] || u[1] > b.bbox[3]) continue;
      const a = (b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1]);
      if (a < area) { area = a; best = b.id; }
    }
  }
  return best ? { view: v, body: best, p: u } : null;
}

async function balloonTool(app) {
  const w = ws(app);
  if (!w.parts.rows.length) w.parts = await partsList(app, w.drawing, { denom: w.drawing.style?.partsDenom || 16, sheet: w.sheet });
  const st = { stage: 0 };
  let hit = null, cur = null;
  w.startTool({
    id: 'dw.balloon', hint: 'Click a part in a view', needsParts: true,
    move: (q) => { cur = q; if (st.stage === 0) { hit = bodyAt(w, q); w.setHover(hit?.view.id || null); } },
    down: async (q) => {
      if (st.stage === 0) {
        if (!hit) return;
        st.hit = hit; st.tq = q; st.stage = 1; w.setHover(null); w.hint('Click where the balloon goes');
        return;
      }
      const v = st.hit.view;
      const b = { id: did('b'), view: v.id, body: st.hit.body, p: st.hit.p, off: [q[0] - v.at[0], q[1] - v.at[1]] };
      await w.edit('Balloon', (d, s) => { s.balloons.push(b); });
      st.stage = 0; w.hint('Click a part in a view');
    },
    overlay: () => {
      if (st.stage !== 1 || !cur) return '';
      const item = w.parts.items.get(st.hit.body) ?? '?';
      return `<line x1="${st.tq[0]}" y1="${st.tq[1]}" x2="${cur[0]}" y2="${cur[1]}" stroke="#1f7ac0" stroke-width="0.01"/><circle cx="${cur[0]}" cy="${cur[1]}" r="0.18" fill="#fff" stroke="#1f7ac0" stroke-width="0.012"/><text x="${cur[0]}" y="${cur[1] + 0.05}" font-size="0.14" text-anchor="middle" fill="#1f7ac0" font-family="Arial">${item}</text>`;
    },
    escape: () => { if (st.stage) { st.stage = 0; w.hint('Click a part in a view'); return true; } return false; },
    cancel: () => w.setHover(null),
  });
}

/** Balloons for every parts list item visible in a view, spread around the view. */
async function autoBalloon(app, args) {
  const w = ws(app);
  const v = await pickView(app, 'Select the view to balloon', { preset: args?.view, filter: (x) => x.type === 'base' || x.type === 'projected' });
  if (!v) return;
  const parts = await partsList(app, w.drawing, { denom: w.drawing.style?.partsDenom || 16, sheet: w.sheet });
  w.parts = parts;
  const out = autoBalloonsFor(w, v, parts);
  if (!out) return;
  if (!out.length) { toast('Every part in that view already has a balloon', 'info'); return; }
  await w.edit('Auto Balloon', (dd, s) => { s.balloons.push(...out); });
  toast(`${out.length} balloon${out.length === 1 ? '' : 's'} added`, 'ok', 1800);
}

/**
 * (0.118.0 c118v: shared with the drawing_layout tool) The balloons Auto Balloon adds to view v: one for each parts
 * list row it shows that has none on it yet, spread around the view. -> new balloon records, or null (no geometry).
 */
export function autoBalloonsFor(w, v, parts) {
  const d = w.viewData.get(v.id), X = w.xfs.get(v.id);
  if (!d || !X) return null;
  const sh = w.sheet;
  const have = new Set(sh.balloons.filter((b) => b.view === v.id).map((b) => parts.items.get(b.body)));
  const rect = w.viewRect(v);
  const cx = (rect[0] + rect[2]) / 2, cy = (rect[1] + rect[3]) / 2;
  const R = [rect[0] - 0.6, rect[1] - 0.6, rect[2] + 0.6, rect[3] + 0.6];
  const out = [];
  for (const row of parts.rows) {
    if (have.has(row.item)) continue;
    const b = row.bodies.map((id) => d.bodies.find((x) => x.id === id && x.target)).find(Boolean);
    if (!b) continue;
    const t = X.P(b.target);
    // ray from the view centre through the target to the expanded rectangle
    let dx = t[0] - cx, dy = t[1] - cy;
    if (Math.hypot(dx, dy) < 1e-6) { dx = 1; dy = -1; }
    const k = Math.min(dx > 0 ? (R[2] - cx) / dx : dx < 0 ? (R[0] - cx) / dx : Infinity, dy > 0 ? (R[3] - cy) / dy : dy < 0 ? (R[1] - cy) / dy : Infinity);
    out.push({ row, body: b.id, p: b.target, pos: [cx + dx * k, cy + dy * k], ang: Math.atan2(dy, dx) });
  }
  // spread balloons that crowd each other along the ring
  out.sort((a, b) => a.ang - b.ang);
  for (let pass = 0; pass < 30; pass++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i].pos, b = out[j].pos;
        const dd = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (dd < 0.46) {
          const ux = dd > 1e-6 ? (b[0] - a[0]) / dd : 1, uy = dd > 1e-6 ? (b[1] - a[1]) / dd : 0;
          const push = (0.46 - dd) / 2 + 0.01;
          a[0] -= ux * push; a[1] -= uy * push; b[0] += ux * push; b[1] += uy * push;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  // (0.118.0 c118v) each one clear of the other views, the title block, the tables, notes and dimensions and the balloons
  // already there, its leader kept off the other views where it can be (it went onto whatever stood beside the view)
  // (0.118.0 c118y) and their leaders kept off the dimensions' lines and words and the views' captions too where they can be
  const room = paperRoom(w, v);
  const taken = [...room.balloons];
  for (const o of out) {
    const t = X.P(o.p);
    const spot = balloonSpot({ want: o.pos, target: t, around: rect, obstacles: room.obstacles, leaderAvoid: room.leaderAvoid, taken, bounds: room.bounds });
    if (spot) o.pos = spot;
    // (0.118.1 B9) no clear spot: still inside the drawing area (never in the heading's strip or off the border)
    else { const [x0, y0, x1, y1] = room.bounds, r = 0.18; o.pos = [Math.min(x1 - r, Math.max(x0 + r, o.pos[0])), Math.min(y1 - r, Math.max(y0 + r, o.pos[1]))]; }
    taken.push(o.pos);
  }
  uncross(out.map((o) => ({ t: X.P(o.p), o })));
  return out.map((o) => ({ id: did('b'), view: v.id, body: o.body, p: o.p, off: [o.pos[0] - v.at[0], o.pos[1] - v.at[1]] }));
}

/**
 * (0.118.0 c118v) What stands on the sheet as drawn, round view v: { views: the other views' boxes (their lines and
 * captions), obstacles: those and the title block, tables, notes, dimensions, marks and v's own caption, balloons:
 * the balloons' centers, bounds: inside the border }.
 */
export function paperRoom(w, v) {
  const views = [], obstacles = [], balloons = [], leaderAvoid = [];
  const box = (el) => { try { const b = el.getBBox(); return [b.x, b.y, b.x + b.width, b.y + b.height]; } catch { return null; } };
  const svg = w.paperEl?.querySelector?.('svg');
  for (const g of svg?.querySelectorAll?.('g[data-kind]') || []) {
    if (g.parentElement?.closest?.('g[data-kind]')) continue;
    const kind = g.getAttribute('data-kind'), id = g.getAttribute('data-id');
    // (the border's frame spans the whole sheet: it is the bounds, not something in the way)
    if (kind === 'frame' || kind === 'plabel' || kind === 'draft' || kind === 'cloud') continue;
    if (kind === 'balloon') { const c = g.querySelector('circle.bubble'); if (c) balloons.push([Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]); continue; }
    if (kind === 'view') {
      const o = w.item(id)?.obj;
      const caps = [...g.querySelectorAll(':scope > text')].map(box).filter(Boolean);
      if (o && o.id !== v.id) { const r = w.viewRect(o); views.push(r); obstacles.push(r); leaderAvoid.push(r); }
      obstacles.push(...caps);
      leaderAvoid.push(...caps);
      continue;
    }
    const b = box(g);
    if (b) obstacles.push(b);
  }
  const dw = w.drawing;
  const W = dw?.w || 17, H = dw?.h || 11;
  // (0.118.0 c118y) a leader keeps off the dimensions' lines and words (not their thin extension lines), tables and notes
  for (const pd of w.model?.dims || []) { try { leaderAvoid.push(...dimBoxes(layoutDim(pd))); } catch { /* not drawn */ } }
  for (const g of svg?.querySelectorAll?.('g[data-kind="table"], g[data-kind="note"]') || []) { const b = box(g); if (b) leaderAvoid.push(b); }
  // (0.118.1 B9) the sheet's heading strip is not drawing area: a balloon never goes over the heading's words
  const top = Math.max(0.375, drawingArea({ w: W, h: H, heading: dw ? sheetHeading(dw, w.sheet) : '', titleBlock: dw?.titleBlock }).y);
  return { views, obstacles, balloons, leaderAvoid, bounds: [0.375, top, W - 0.375, H - 0.375] };
}

function centerMarkTool(app) {
  const w = ws(app);
  let snap = null;
  w.startTool({
    id: 'dw.centermark', hint: 'Select circles or arcs',
    move: (q) => { snap = w.snapAt(q, { kinds: new Set(['circle']) }); },
    down: async () => {
      if (!snap) return;
      const ref = await w.anchorFor({ ...snap, type: 'circle' });
      const m = { id: did('m'), kind: 'centermark', view: snap.view, c: snap.c, r: snap.r, ref: ref?.sig ? ref : null };
      await w.edit('Center Mark', (d, s) => { (s.marks ||= []).push(m); }, { recompute: false });
    },
    overlay: () => (snap ? w.snapMarkup(snap) : ''),
  });
}

function centerlineTool(app) {
  const w = ws(app);
  const st = {};
  let snap = null, cur = null;
  w.startTool({
    id: 'dw.centerline', hint: 'Click the start of the centerline',
    move: (q) => { cur = q; snap = w.snapAt(q, { kinds: new Set(['point']), view: st.view || null }); },
    down: async (q) => {
      const p = snap ? snap.q : q;
      if (!st.a) {
        const v = snap ? w.item(snap.view)?.obj : w.viewAt(p, 0.1);
        if (!v) { toast('Start the centerline on a view', 'info'); return; }
        st.view = v.id; st.a = p; w.hint('Click the end of the centerline');
        return;
      }
      const X = w.xfs.get(st.view);
      const m = { id: did('m'), kind: 'centerline', view: st.view, a: X.U(st.a), b: X.U(p) };
      await w.edit('Centerline', (d, s) => { (s.marks ||= []).push(m); }, { recompute: false });
      st.a = null; st.view = null; w.hint('Click the start of the centerline');
    },
    overlay: () => {
      let s = snap ? w.snapMarkup(snap) : '';
      if (st.a && cur) s += `<line x1="${st.a[0]}" y1="${st.a[1]}" x2="${(snap ? snap.q : cur)[0]}" y2="${(snap ? snap.q : cur)[1]}" stroke="#1f7ac0" stroke-width="0.008" stroke-dasharray="0.5 0.06 0.1 0.06"/>`;
      return s;
    },
    escape: () => { if (st.a) { st.a = null; st.view = null; w.hint('Click the start of the centerline'); return true; } return false; },
  });
}

// ======================================================================== parts list
async function tableCmd(app) {
  const w = ws(app);
  const dw = w.drawing;
  const parts = await partsList(app, dw, { denom: dw.style?.partsDenom || 16, sheet: w.sheet });
  w.parts = parts;
  if (!parts.rows.length) { toast('No parts to list', 'info'); return; }
  const t = { id: did('t'), kind: 'parts', style: partsStyleFor(app, dw, w.sheet), title: 'PARTS LIST', at: null };
  const sizeOf = () => tableSize({ title: t.title, columns: partsColumns(t.style, { pn: partsHavePn(parts.rows) }), rows: parts.rows, rowH: 0.22 });
  // the docked spot as a top-left corner (the table is stored bottom-anchored there)
  const spot = () => { const b = partsListSpot({ w: dw.w, h: dw.h, titleBlock: dw.titleBlock }, sizeOf()); return [b[0], b[1] - sizeOf().h]; };
  const dock = () => { const sp = spot(); t.at = [sp[0], sp[1] + sizeOf().h]; t.anchor = 'bottom'; };
  const dlg = new CommandDialog(app, {
    title: 'PARTS LIST', icon: 'dw-table',
    onOK: async () => {
      if (!t.at) dock();
      w.endTool();
      await w.edit('Parts List', (d, s) => { s.tables.push(t); });
      return true;
    },
    onCancel: () => w.endTool(),
  });
  const style = dlg.dropdown('style', 'Columns', [{ value: 'structural', label: 'ITEM / QTY / DESCRIPTION / MATERIAL' }, { value: 'sheetmetal', label: 'ITEM / QTY / PART NAME' }], t.style);
  const title = dlg.text('title', 'Title', t.title);
  dlg.info(`${parts.rows.length} item${parts.rows.length === 1 ? '' : 's'}. Click to place it (it snaps above the title block), or OK to drop it there.`);
  dlg.onChange(() => { t.style = style.value; t.title = title.value; w.renderOverlay(); });
  let cur = null;
  w.startTool({
    id: 'dw.table', hint: 'Click to place the parts list (top-left corner)',
    move: (q) => { cur = q; },
    down: (q) => {
      const sp = spot();
      if (Math.hypot(q[0] - sp[0], q[1] - sp[1]) < 0.6) dock(); else { t.at = q; delete t.anchor; }
      dlg.ok();
    },
    overlay: () => {
      const at = cur ? (Math.hypot(cur[0] - spot()[0], cur[1] - spot()[1]) < 0.6 ? spot() : cur) : null;
      if (!at) return '';
      const sz = sizeOf();
      return `<rect x="${at[0]}" y="${at[1]}" width="${sz.w}" height="${sz.h}" fill="rgba(47,143,216,.08)" stroke="#2f8fd8" stroke-width="0.012"/>`;
    },
    cancel: () => dlg.close(true),
  });
}

// ======================================================================== edit dialogs
async function editItem(app, args) {
  const w = ws(app);
  const id = args?.id || [...w.sel][0];
  const it = id && w.item(id);
  if (!it) { toast('Select something on the sheet to edit', 'info'); return; }
  if (it.kind === 'view') return editView(app, it.obj);
  // (0.78.0) a spot elevation: what it shows, its prefixes and suffixes, its leader
  if (it.kind === 'dim' && it.obj?.kind === 'spot') return editSpot(app, it.obj);
  // --- 0.113.0 c115d --- a symbol or note (shopcmds.js), a hole table
  if (it.kind === 'dim' && isSym(it.obj)) return editSymbol(app, it.obj);
  if (it.kind === 'table' && it.obj?.kind === 'holes') return holeTableCmd(app, { edit: it.obj });
  if (it.kind === 'dim') return editDim(app, it.obj);
  // (0.65.0) a duct label: its piece's number, or its words
  if (it.kind === 'plabel') return editLabel(app, it);
  if (it.kind === 'note') {
    const n = await noteDialog('EDIT TEXT', it.obj);
    if (n) await w.edit('Edit text', () => { Object.assign(it.obj, n); }, { recompute: false });
    return;
  }
  if (it.kind === 'balloon') {
    const cur = it.obj.text ?? '';
    const r = await new Promise((resolve) => {
      const inp = h('input', { class: 'inp', value: cur, placeholder: 'Item number from the parts list' });
      let out = null;
      modal({ title: 'BALLOON', width: 380, body: h('div', { class: 'drow' }, h('label', null, 'Override'), inp),
        buttons: [{ label: 'OK', primary: true, action: () => { out = inp.value.trim(); } }, { label: 'Cancel' }], onClose: () => resolve(out) });
    });
    if (r !== null) await w.edit('Edit balloon', () => { if (r) it.obj.text = r; else delete it.obj.text; }, { recompute: false });
    return;
  }
  // (0.66.0) a shop drawing's tables: the construction table's rows, a legend's or a piece list's title
  if (it.kind === 'table' && SHOP_TABLE_KINDS.has(it.obj?.kind)) return editShopTable(app, it);
  // (0.67.0) a revision cloud: its revision, its delta
  if (it.kind === 'cloud') return editCloud(app, it);
  // (0.72.0) drafting: its line style, color and what is its own
  if (it.kind === 'draft') return editDraft(app, it.obj);
  if (it.kind === 'table') {
    const t = it.obj;
    const style = h('select', { class: 'inp' }, h('option', { value: 'structural' }, 'ITEM / QTY / DESCRIPTION / MATERIAL'), h('option', { value: 'sheetmetal' }, 'ITEM / QTY / PART NAME'));
    style.value = t.style;
    const title = h('input', { class: 'inp', value: t.title ?? 'PARTS LIST' });
    modal({ title: 'PARTS LIST', width: 460,
      body: h('div', null, h('div', { class: 'drow' }, h('label', null, 'Columns'), style), h('div', { class: 'drow' }, h('label', null, 'Title'), title)),
      buttons: [{ label: 'OK', primary: true, action: () => w.edit('Edit parts list', () => { t.style = style.value; t.title = title.value; delete t.columns; }) }, { label: 'Cancel' }] });
  }
}

async function editView(app, v) {
  const w = ws(app);
  const dw = w.drawing, sh = w.sheet;
  const form = dw.style.scaleForm;
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const els = {};
  const parts = [];
  if (v.type === 'base') {
    els.orient = h('select', { class: 'inp' }, Object.entries(ORIENTS).map(([k, o]) => h('option', { value: k }, o.label)));
    els.orient.value = v.orient;
    parts.push(row('Orientation', els.orient));
  }
  if (v.type !== 'flat' && v.type !== 'blank' && v.type !== 'plan' && v.type !== 'ductsection') {
    els.style = h('select', { class: 'inp' }, v.type === 'projected' ? h('option', { value: '' }, 'From the parent view') : null,
      h('option', { value: 'hidden' }, 'Visible and hidden edges'), h('option', { value: 'visible' }, 'Visible edges only'));
    els.style.value = v.style || (v.type === 'projected' ? '' : styleOf(sh, v));
    parts.push(row('Style', els.style));
    els.tangent = h('input', { type: 'checkbox' }); els.tangent.checked = v.tangent !== false;
    parts.push(row('Tangent edges', els.tangent));
  }
  const bodies = bodyRows(app, dw, sh, v); // (0.118.0) the bodies this view shows
  parts.push(...bodies.rows);
  // (0.118.0 c118v) an auxiliary view's own scale: blank follows its parent's; (c118y) a section's too
  if (v.type === 'aux' || v.type === 'section') {
    els.scale = h('input', { class: 'inp', value: v.scale > 0 ? formatScale(v.scale, form) : '', placeholder: `${formatScale(scaleOf(sh, sh.views.find((x) => x.id === v.parent) || v), form)} (from the parent view)`, list: 'dw-scales' });
    els.scaleOwn = true;
    const dl = h('datalist', { id: 'dw-scales' }, scaleList(form).map((s) => h('option', { value: formatScale(s, form) })));
    parts.push(row('Scale', h('div', null, els.scale, dl)));
  } else if (v.type === 'base' || v.type === 'detail' || v.type === 'flat' || v.type === 'blank' || v.type === 'plan' || v.type === 'ductsection') {
    els.scale = h('input', { class: 'inp', value: formatScale(v.scale, form), list: 'dw-scales' });
    const dl = h('datalist', { id: 'dw-scales' }, scaleList(form).map((s) => h('option', { value: formatScale(s, form) })));
    parts.push(row('Scale', h('div', null, els.scale, dl)));
  } else parts.push(row('Scale', h('span', { class: 'dw-sub' }, `${formatScale(scaleOf(sh, v), form)} (from the parent view)`)));
  if (v.type === 'flat') {
    els.rot = h('select', { class: 'inp' }, [0, 90, 180, 270].map((a) => h('option', { value: String(a) }, `${a}°`)));
    els.rot.value = String(v.rot || 0);
    parts.push(row('Rotate', els.rot));
    els.notes = h('input', { type: 'checkbox' }); els.notes.checked = v.bendNotes !== false;
    parts.push(row('Bend notes', els.notes));
  }
  if (v.type === 'section' || v.type === 'detail' || (v.type === 'ductsection' && v.cut)) {
    els.letter = h('input', { class: 'inp', value: (v.section || v.detail || v.cut).letter });
    parts.push(row('Letter', els.letter));
  }
  // (0.118.0 c118y) a section on its projection line (dragged only along it) or anywhere on the sheet (a removed section)
  if (v.type === 'section') {
    els.inLine = h('input', { type: 'checkbox' }); els.inLine.checked = !v.offLine;
    parts.push(row('In line with parent', els.inLine));
  }
  // (0.92.0) a duct section: how far past its cut it looks, the way it looks, its hangers, its sizes and heights
  if (v.type === 'ductsection' && v.cut) {
    els.depth = h('input', { class: 'inp', value: formatLength(Number.isFinite(v.cut.depth) ? v.cut.depth : SECTION_DEPTH, { format: 'architectural', denom: 16 }) });
    parts.push(row('Depth', els.depth));
    els.flip = h('input', { type: 'checkbox' });
    parts.push(row('Look the other way', els.flip));
    els.hangers = h('input', { type: 'checkbox' }); els.hangers.checked = v.hangers !== false;
    parts.push(row('Hangers', els.hangers));
    els.words = h('input', { type: 'checkbox' }); els.words.checked = v.labels !== false;
    parts.push(row('Sizes and heights', els.words));
  }
  // (0.64.0) a duct plan: its background, what of it shows, the part of the job it shows, its match lines
  let m = null;
  const plan = v.type === 'plan' ? planEditRows(app, v, { close: () => m?.close() }) : null;
  if (plan) parts.push(...plan.rows);
  const mods = viewModRows(v); // --- 0.113.0 c115d --- its breaks, crop, trails
  parts.push(...mods.rows);
  els.label = h('input', { class: 'inp', value: v.label || '' });
  parts.push(row('Label', els.label));
  els.show = h('input', { type: 'checkbox' }); els.show.checked = v.showLabel !== false;
  parts.push(row('Show label', els.show));
  // (0.118.0 c118v) a section's or detail's SCALE line too: on unless it is turned off (the others: off unless turned on)
  const secDet = v.type === 'section' || v.type === 'detail' || v.type === 'ductsection';
  if (secDet || v.type === 'base' || v.type === 'projected' || v.type === 'plan' || v.type === 'aux') {
    els.showScale = h('input', { type: 'checkbox' }); els.showScale.checked = secDet ? v.showScale !== false : !!v.showScale;
    parts.push(row('Scale under label', els.showScale));
  }
  if (v.type === 'blank') {
    parts.push(h('button', { class: 'btn small', onclick: async () => { if (v.blank) delete v.blank.cache; w.engine.cache.delete(v.id); await w.refresh(); toast('Flat patterns refreshed from AlmostCAM', 'ok', 1500); } }, iconEl('send-jductcam'), 'Refresh from AlmostCAM'));
  }
  m = modal({
    title: `EDIT VIEW — ${v.label || v.type.toUpperCase()}`, key: 'modal:EDIT VIEW', width: plan ? 560 : 460, body: h('div', { class: 'dw-edit' }, ...parts),
    buttons: [
      { label: 'OK', primary: true, action: async () => {
        let sc = null;
        if (els.scale && !(els.scaleOwn && !els.scale.value.trim())) { sc = parseScale(els.scale.value); if (!sc) { toast('Scale: use 1:12 or 3/4" = 1\'-0"', 'warn'); return false; } }
        let depth = null;
        if (els.depth) {
          try { depth = parseLength(els.depth.value); } catch { depth = NaN; }
          if (!(depth >= SECTION_DEPTH_MIN && depth <= SECTION_DEPTH_MAX)) { toast('Depth: how far past the cut line it looks, from 1\'-0" to 100\'-0" (such as 10\'-0")', 'warn'); return false; }
        }
        await w.edit('Edit view', () => {
          // views named by where they look from follow a new orientation (a name typed by hand stays)
          const angle = dw.style?.angle;
          const before = new Map(sh.views.filter((x) => x.type === 'projected').map((x) => [x.id, projectedTitle(sh, x, angle)]));
          const baseTitle = v.type === 'base' && !v.dir ? ORIENTS[v.orient]?.title : null;
          if (els.orient) v.orient = els.orient.value;
          if (els.style) { if (els.style.value) v.style = els.style.value; else delete v.style; }
          if (els.tangent) v.tangent = els.tangent.checked;
          if (sc) v.scale = sc;
          else if (els.scaleOwn) delete v.scale;
          if (els.inLine) {
            if (!els.inLine.checked) v.offLine = true;
            else if (v.offLine) {
              // back on its line: slid square onto it from where it stands
              delete v.offLine;
              const ax = alignAxis(v), par = sh.views.find((x) => x.id === v.parent);
              if (par && ax === 'x') v.at = [v.at[0], par.at[1]];
              else if (par && ax === 'y') v.at = [par.at[0], v.at[1]];
            }
          }
          if (els.rot) v.rot = Number(els.rot.value);
          if (els.notes) v.bendNotes = els.notes.checked;
          if (plan) plan.apply();
          mods.apply();
          bodies.apply();
          if (els.depth) sectionEdit(v, { flip: els.flip.checked, depth, hangers: els.hangers.checked, labels: els.words.checked });
          let label = els.label.value;
          if (els.letter) {
            const rec = v.section || v.detail || v.cut;
            const L = els.letter.value.trim().toUpperCase() || rec.letter;
            const old = rec.letter;
            rec.letter = L;
            if (L !== old) label = label.replace(new RegExp(`(^|[^A-Z])${old}(?=$|[^A-Z])`, 'g'), `$1${L}`);
          }
          if (baseTitle && label === baseTitle && ORIENTS[v.orient]) label = ORIENTS[v.orient].title;
          v.label = label;
          v.showLabel = els.show.checked;
          if (els.showScale) v.showScale = els.showScale.checked;
          for (const x of sh.views) if (x.type === 'projected' && x.label === before.get(x.id)) x.label = projectedTitle(sh, x, angle);
        });
      } },
      { label: 'Cancel' },
    ],
  });
}

async function editDim(app, dm) {
  const w = ws(app);
  const dw = w.drawing;
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const vw = w.item(dm.view)?.obj, X = w.xfs.get(dm.view);
  const val = measureDim(dm, arcEnds(dm, anchorPoints(dm, vw && X ? X.U([vw.at[0] + dm.off[0], vw.at[1] + dm.off[1]]) : null)));
  const text = h('input', { class: 'inp', value: dm.text ?? '', placeholder: `measured: ${typeof dimDisplay(dm, val, dw.style) === 'string' ? dimDisplay(dm, val, dw.style) : Object.values(dimDisplay({ kind: dm.kind }, val, dw.style)).join('')}` });
  const suffix = h('input', { class: 'inp', value: dm.suffix ?? '', placeholder: 'TYP · (Spaced no more than 10" apart)' });
  // Linear / Angular Precision: the first option follows the Document Settings, a value is
  // the dimension's own (right-click > Restore puts it back on the document)
  const denom = h('select', { class: 'inp' }, h('option', { value: '' }, `Document (${linearPrecisionText(dw.style.denom || 16)})`), ...LINEAR_PRECISIONS.map((d) => h('option', { value: String(d) }, linearPrecisionText(d))));
  denom.value = dm.denom ? String(dm.denom) : '';
  const places = h('select', { class: 'inp' }, h('option', { value: '' }, `Document (${angularPrecisionText(dw.style.angDecimals ?? 0)})`), ...ANGULAR_PRECISIONS.map((d) => h('option', { value: String(d) }, angularPrecisionText(d))));
  places.value = dm.decimals != null ? String(dm.decimals) : '';
  const style = h('select', { class: 'inp' }, h('option', { value: '' }, `Document (${{ in: 'in suffix', mark: 'inch mark' }[dw.style.dim] || 'bare'})`), h('option', { value: 'bare' }, 'Bare number'), h('option', { value: 'in' }, 'in suffix'), h('option', { value: 'mark' }, 'Inch mark "'));
  style.value = dm.style || '';
  const parts = [row('Override', text), row('Suffix', suffix)];
  if (dm.kind !== 'angular') parts.push(row('Linear Precision', denom), row('Units', style));
  else parts.push(row('Angular Precision', places));
  let orient = null;
  if (dm.kind === 'linear') {
    orient = h('select', { class: 'inp' }, h('option', { value: 'h' }, 'Horizontal'), h('option', { value: 'v' }, 'Vertical'), h('option', { value: 'aligned' }, 'Aligned'));
    orient.value = dm.orient;
    parts.push(row('Direction', orient));
  }
  // (0.118.0 c118d) a linear dimension's exact offset (paper inches out from what it measures: its points and the view's
  // lines between them) and where its words go
  let offIn = null, offWas = null, tposSel = null, arrowsSel = null;
  const pdNow = dm.kind === 'linear' ? (w.model?.dims || []).find((d) => d.id === dm.id) : null;
  if (pdNow) {
    offWas = linearOffset(pdNow.a, pdNow.b, dm.orient, pdNow.at, w.viewPaperSegs(dm.view));
    offIn = h('input', { class: 'inp', value: formatLength(offWas.offset, { format: 'fractional', denom: 64 }), title: `Paper inches out from what it measures (${offWas.side})` });
    parts.push(row('Offset', offIn));
    tposSel = h('select', { class: 'inp' }, h('option', { value: 'auto' }, 'Automatic'), h('option', { value: 'center' }, 'Centered'), h('option', { value: 'a' }, 'Before'), h('option', { value: 'b' }, 'After'), h('option', { value: 'above' }, 'Over the Line'), h('option', { value: 'leader' }, 'On a Leader'));
    if (Number.isFinite(dm.tpos) && Math.abs(dm.tpos - 0.5) > 1e-9) tposSel.append(h('option', { value: 'moved' }, 'Where Dragged'));
    tposSel.value = Array.isArray(dm.tlead) ? 'leader' : Number.isFinite(dm.tpos) ? (Math.abs(dm.tpos - 0.5) <= 1e-9 ? 'center' : 'moved') : dm.tside || 'auto';
    parts.push(row('Text Position', tposSel));
    arrowsSel = h('select', { class: 'inp' }, h('option', { value: 'auto' }, 'Automatic'), h('option', { value: 'inside' }, 'Inside'), h('option', { value: 'outside' }, 'Outside'));
    arrowsSel.value = dm.arrows === 'inside' || dm.arrows === 'outside' ? dm.arrows : 'auto';
    parts.push(row('Arrows', arrowsSel));
  }
  // --- 0.113.0 c115d --- a length across two arcs: to their far sides, their centers or their near sides
  let arcsSel = null;
  if (dm.kind === 'linear' && dm.arcs) {
    arcsSel = h('select', { class: 'inp' }, h('option', { value: 'max' }, 'Over the arcs (overall)'), h('option', { value: 'center' }, 'Center to center'), h('option', { value: 'min' }, 'Between the arcs'));
    arcsSel.value = dm.arcs.mode || 'max';
    parts.push(row('Arcs', arcsSel));
  }
  // (0.80.0, update D4) an ordinate's way, an arc length's arc mark
  let axis = null, sym = null;
  if (dm.kind === 'ordinate') {
    axis = h('select', { class: 'inp' }, h('option', { value: 'x' }, 'Across (X)'), h('option', { value: 'y' }, 'Up and Down (Y)'));
    axis.value = dm.axis === 'y' ? 'y' : 'x';
    parts.push(row('Measure', axis));
  }
  if (dm.kind === 'arclen') {
    sym = h('select', { class: 'inp' }, h('option', { value: 'before' }, 'Before'), h('option', { value: 'above' }, 'Above'), h('option', { value: 'none' }, 'None'));
    sym.value = dm.sym === 'above' || dm.sym === 'none' ? dm.sym : 'before';
    parts.push(row('Arc Length Symbol', sym));
  }
  // --- 0.113.0 c115d --- its tolerance (Document: the drawing's default)
  const tolR = ['linear', 'diameter', 'radius', 'angular', 'ordinate', 'arclen'].includes(dm.kind) ? tolRows(dm.tol, { dflt: dw.style.tol || null, size: dm.kind === 'angular' ? null : Math.abs(val) }) : null;
  if (tolR) parts.push(...tolR.rows);
  modal({
    title: 'EDIT DIMENSION', width: 460, body: h('div', { class: 'dw-edit' }, ...parts),
    buttons: [
      { label: 'OK', primary: true, action: () => {
        // (0.118.0 c118d) an offset that is no length keeps the dialog open and says what to type
        if (offIn) { let o = NaN; try { o = parseLength(offIn.value); } catch { o = NaN; } if (!Number.isFinite(o)) { toast('Offset: type a length in inches (3/4 or 0.75)', 'warn'); return false; } }
        return w.edit('Edit dimension', () => {
        if (tolR) { const t = tolR.read(); if (t === undefined) delete dm.tol; else dm.tol = t; }
        if (text.value.trim()) dm.text = text.value.trim(); else delete dm.text;
        if (suffix.value.trim()) dm.suffix = suffix.value.trim(); else delete dm.suffix;
        if (dm.kind !== 'angular') {
          if (denom.value) dm.denom = Number(denom.value); else delete dm.denom;
          if (style.value) dm.style = style.value; else delete dm.style;
        } else if (places.value !== '') dm.decimals = Number(places.value); else delete dm.decimals;
        if (orient) dm.orient = orient.value;
        if (tposSel && tposSel.value !== 'moved') {
          if (tposSel.value === 'leader') { if (!Array.isArray(dm.tlead)) dm.tlead = [0.35, -0.4]; delete dm.tpos; delete dm.tside; } else {
            delete dm.tlead;
            if (tposSel.value === 'center') { dm.tpos = 0.5; delete dm.tside; } else if (tposSel.value === 'auto') { delete dm.tpos; delete dm.tside; } else { delete dm.tpos; dm.tside = tposSel.value; }
          }
        }
        if (arrowsSel) { if (arrowsSel.value === 'auto') delete dm.arrows; else dm.arrows = arrowsSel.value; }
        if (offIn && pdNow) {
          let off = NaN;
          try { off = parseLength(offIn.value); } catch { off = NaN; }
          const was = formatLength(offWas.offset, { format: 'fractional', denom: 64 });
          // (a new direction keeps its side: horizontal ones go below or above, vertical ones right or left)
          const side = (dm.orient === 'h' && (offWas.side === 'left' || offWas.side === 'right')) ? 'below' : (dm.orient === 'v' && (offWas.side === 'below' || offWas.side === 'above')) ? 'right' : offWas.side;
          if (Number.isFinite(off) && (offIn.value.trim() !== was || dm.orient !== pdNow.orient)) {
            const placed = placeLinear({ qa: pdNow.a, qb: pdNow.b, orient: dm.orient, side, offset: off, segs: w.viewPaperSegs(dm.view) });
            const vw2 = w.item(dm.view)?.obj;
            if (placed && vw2) dm.off = [placed.at[0] - vw2.at[0], placed.at[1] - vw2.at[1]];
          }
        }
        if (arcsSel) dm.arcs = { ...dm.arcs, mode: arcsSel.value };
        if (axis) dm.axis = axis.value;
        if (sym) dm.sym = sym.value;
      }, { recompute: false });
      } },
      { label: 'Cancel' },
    ],
  });
}

// ======================================================================== title block, settings, sheets
async function titleBlockCmd(app) {
  const w = ws(app);
  const dw = w.drawing;
  if (!dw) return;
  // a part's sheet has a title block of its own (one drawing per design, 0.28): the dialog edits that sheet's fields;
  // (0.64.0) a shop drawing's sheets share the job's fields and keep their own drawing title, number and revisions
  const shopOwn = dw.shop ? new Set(['title', 'dwgNo', 'rev', 'notes', 'revisions']) : null;
  const own = !!w.sheet?.title;
  const t = own ? { ...dw.title, ...w.sheet.title } : dw.title;
  const inp = (v, ph = '') => h('input', { class: 'inp', value: v ?? '', placeholder: ph });
  // (a title block of your own shows a value written on several lines as its lines: a job title's owner, name, city)
  const area = (v, ph = '', rows = 2) => { const el = h('textarea', { class: 'inp', rows, placeholder: ph }); el.value = v ?? ''; return el; };
  const multi = !!dw.titleBlock;
  const f = {
    project: multi ? area(t.project, dw.shop ? 'OWNER\nJOB NAME\nCITY, STATE' : 'JOB 1042', 3) : inp(t.project, 'JOB 1042'), title: multi ? area(t.title, dw.shop ? 'LEVEL 1 DUCTWORK' : 'FAN SKID') : inp(t.title, 'FAN SKID'), heading: inp(sheetHeading(dw, w.sheet), 'JOB 1042 FAN SKID'),
    approved: inp(t.approved), checked: inp(t.checked), drawn: inp(t.drawn), date: inp(t.date), code: inp(t.code), dwgNo: inp(t.dwgNo), rev: inp(t.rev),
    weight: inp(t.weight, 'blank'), scale: inp(t.scale ?? '', 'auto (base view)'),
    company: inp(app.prefs.drawingCompany || '', 'Shop name'),
  };
  // a shop drawing's strip: its drawing notes and revisions (0.64.0, titleblock.js blocks)
  const blocks = [];
  if (hasField(dw.titleBlock, 'notes')) { f.notes = area(t.notes, '1. ALL DUCT DIMENSIONS ARE INSIDE CLEAR.\n2. ...', 4); blocks.push(['Drawing notes', f.notes]); }
  if (hasField(dw.titleBlock, 'revisions')) { f.revisions = area(typeof t.revisions === 'string' ? t.revisions : '', '1 | 11/03/26 | ISSUED FOR REVIEW | JD   (one revision a line)', 3); blocks.push(['Revisions', f.revisions]); }
  // the fields of your own a title block layout has (0.35.0, titleblock.js)
  const own2 = customFields(dw.titleBlock);
  const customBox = Object.fromEntries(own2.map((k) => [k, inp(t.custom?.[k] ?? '')]));
  let logo = app.prefs.drawingLogo || '';
  const logoBox = h('div', { class: 'dw-logo-box' });
  const showLogo = () => { logoBox.innerHTML = ''; logoBox.append(logo ? h('img', { src: logo, alt: 'logo' }) : h('span', { class: 'dw-sub' }, 'No logo loaded')); };
  showLogo();
  const autoHead = h('button', { class: 'btn small', onclick: () => { f.heading.value = headingOf(f.project.value, f.title.value); } }, 'From project + title');
  const loadLogo = h('button', { class: 'btn small', onclick: async () => {
    const file = await host.importFile({ filters: [{ name: 'Images (*.png, *.jpg, *.svg)', extensions: ['png', 'jpg', 'jpeg', 'svg'] }], binary: true });
    if (!file) return;
    const ext = (file.name.split('.').pop() || 'png').toLowerCase();
    const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
    let bin = '';
    const bytes = file.bytes;
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    logo = `data:${mime};base64,${btoa(bin)}`;
    showLogo();
  } }, iconEl('open'), 'Load logo…');
  const clearLogo = h('button', { class: 'btn small', onclick: () => { logo = ''; showLogo(); } }, 'Clear');
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  // (0.64.0) a shop drawing's dialog asks for what its strip shows, by the strip's own words (JOB TITLE, DRAWING NO.)
  const shop = !!dw.shop;
  const has = (...k) => !shop || k.some((x) => hasField(dw.titleBlock, x));
  const L = shop ? { project: 'Job title', title: 'Drawing title', drawn: 'Drawn by', code: 'Job number', dwgNo: 'Drawing no.' } : {};
  const pick = (cond, el) => (cond ? el : null);
  const body = h('div', { class: 'dw-tb-dlg' },
    h('div', { class: 'dw-tb-cols' },
      h('div', null, pick(has('project'), row(L.project || 'Project', f.project)), pick(has('title'), row(L.title || 'Title', f.title)),
        pick(!shop, row('Heading', h('div', { class: 'dw-inline' }, f.heading, autoHead))),
        pick(has('drawn', 'drawnDate'), row(L.drawn || 'Drawn', f.drawn)), pick(has('date', 'drawnDate'), row('Date', f.date)),
        pick(has('approved'), row('Approved', f.approved)), pick(has('checked'), row('Checked', f.checked))),
      h('div', null, pick(has('code'), row(L.code || 'Code', f.code)), pick(has('dwgNo'), row(L.dwgNo || 'Dwg no', f.dwgNo)), pick(has('rev'), row('Rev', f.rev)),
        pick(has('weight'), row('Weight', f.weight)), pick(has('scale'), row('Scale', f.scale)),
        row('Company', f.company), row('Logo', h('div', null, logoBox, h('div', { class: 'dw-inline' }, loadLogo, clearLogo))))),
    blocks.length ? h('div', { class: 'dw-tb-own dw-tb-blocks' }, blocks.map(([k, el]) => row(k, el))) : null,
    own2.length ? h('div', { class: 'dw-tb-cols dw-tb-own' }, own2.map((k) => row(k, customBox[k]))) : null,
    h('div', { class: 'dw-inline dw-tb-layout' }, h('button', { class: 'btn small', onclick: () => { m.close(); app.runCommand('drawing.titleBlockLayout'); } }, iconEl('dw-title-layout'), 'Title Block Layout…'),
      h('span', { class: 'dw-sub' }, dw.titleBlock ? 'This drawing has a title block of your own.' : 'Design your own title block: your cells, your fields.')),
    h('div', { class: 'dw-tip' }, `${shopOwn ? `The drawing title, drawing number, notes and revisions are ${w.sheet.name}'s own; the job's fields are every sheet's. ` : own ? `These fields are ${w.sheet.name}'s own: each part's sheet has its own title block. ` : ''}The logo and company name are saved in your preferences and used on every drawing. ${shop ? 'SCALE fills in from the duct plan.' : 'SIZE and SHEET fill in automatically.'}`));
  const m = modal({
    title: 'TITLE BLOCK', width: 820, body,
    buttons: [
      { label: 'OK', primary: true, action: async () => {
        app.prefs.drawingLogo = logo;
        app.prefs.drawingCompany = f.company.value.trim();
        app.savePrefs?.();
        await w.edit('Title block', (d, s) => {
          const keys = ['project', 'title', 'approved', 'checked', 'drawn', 'date', 'code', 'dwgNo', 'rev', 'weight', ...(f.notes ? ['notes'] : []), ...(f.revisions ? ['revisions'] : [])];
          // (a value of several lines keeps its lines, each trimmed)
          const val = (k) => f[k].value.split(/\r?\n/).map((x) => x.trim()).join('\n').trim();
          if (shopOwn) {
            // a shop drawing: the job's fields on the drawing (every sheet), the sheet's own on the sheet
            if (!s.title) s.title = {};
            for (const k of keys) {
              if (shopOwn.has(k)) s.title[k] = val(k);
              else { d.title[k] = val(k); delete s.title[k]; }
            }
            d.title.scale = f.scale.value.trim() || null;
            if (own2.length) d.title.custom = { ...(d.title.custom || {}), ...Object.fromEntries(own2.map((k) => [k, customBox[k].value.trim()])) };
            s.heading = f.heading.value.trim();
            return;
          }
          const at = own ? s : d;
          if (!at.title) at.title = {};
          for (const k of keys) at.title[k] = val(k);
          at.title.scale = f.scale.value.trim() || null;
          if (own2.length) at.title.custom = { ...(at.title.custom || {}), ...Object.fromEntries(own2.map((k) => [k, customBox[k].value.trim()])) };
          at.heading = f.heading.value.trim();
        }, { recompute: false });
      } },
      { label: 'Cancel' },
    ],
  });
}

async function settingsCmd(app) {
  const w = ws(app);
  const dw = w.drawing;
  if (!dw) return;
  const st = dw.style;
  const sel = (opts, v) => { const s = h('select', { class: 'inp' }, opts.map(([k, l]) => h('option', { value: k }, l))); s.value = String(v); return s; };
  const f = {
    dim: sel([['bare', 'Bare numbers (structural)'], ['in', 'in suffix (sheet metal)'], ['mark', 'Inch mark "'], ['ftin', 'Feet and inches (10\'-4 1/2")']], st.dim),
    denom: sel(LINEAR_PRECISIONS.map((d) => [String(d), linearPrecisionText(d)]), st.denom || 16),
    ang: sel(ANGULAR_PRECISIONS.map((d) => [String(d), angularPrecisionText(d)]), st.angDecimals ?? 0),
    form: sel([['ratio', 'Ratio (1:12)'], ['arch', 'Architectural (3/4" = 1\'-0")']], st.scaleForm),
    angle: sel([['third', 'Third angle (ANSI)'], ['first', 'First angle']], st.angle || 'third'),
    parts: sel([['16', '1/16'], ['32', '1/32'], ['64', '1/64'], ['128', '1/128 (as modelled)']], st.partsDenom || 16),
    size: sel(Object.entries(SHEET_SIZES).map(([k, s]) => [k, s.label]), dw.size || 'B'),
    // (0.64.0) the paper standing up (a 36 x 48 shop drawing) or lying down
    orient: sel([['landscape', 'Landscape'], ['portrait', 'Portrait']], dw.orient === 'portrait' ? 'portrait' : 'landscape'),
    // (0.82.0, update E2) the title block's key plan: the duct single line (its center lines) or double line (its outlines)
    keyplan: sel([['single', 'Single line (the duct\'s center lines)'], ['double', 'Double line (the duct\'s outlines)']], st.keyplan === 'double' ? 'double' : 'single'),
  };
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const tolR = tolRows(st.tol || { kind: 'none' }); // --- 0.113.0 c115d --- the default tolerance of dimensions
  modal({
    title: 'DOCUMENT SETTINGS', width: 480,
    // the precisions by the names the Document Settings dialog gives them (Units: Linear Precision, Angular Precision)
    body: h('div', { class: 'dw-edit' }, row('Dimension text', f.dim), row('Linear Precision', f.denom), row('Angular Precision', f.ang), row('Scale form', f.form), row('Projection', f.angle), row('Parts list lengths', f.parts), row('Sheet size', f.size), row('Orientation', f.orient), row('Key plan', f.keyplan), ...tolR.rows),
    buttons: [
      { label: 'OK', primary: true, action: async () => {
        const sizeWas = `${dw.size}|${dw.orient || 'landscape'}`;
        let tolD;
        try { tolD = tolR.read(); } catch (e) { toast(e.message, 'warn'); return false; }
        await w.edit('Document settings', (d) => {
          // projected views named by where they look from follow a new projection angle (a name typed by hand stays)
          const titled = d.sheets.flatMap((s) => s.views.filter((v) => v.type === 'projected').map((v) => [s, v, projectedTitle(s, v, d.style?.angle)]));
          d.style = { ...d.style, dim: f.dim.value, denom: Number(f.denom.value), angDecimals: Number(f.ang.value), scaleForm: f.form.value, angle: f.angle.value, partsDenom: Number(f.parts.value) };
          if (f.keyplan.value === 'double') d.style.keyplan = 'double'; else delete d.style.keyplan;
          if (tolD && tolD.kind !== 'none') d.style.tol = tolD; else delete d.style.tol;
          for (const [s, v, was] of titled) if (v.label === was) v.label = projectedTitle(s, v, d.style.angle);
          const sz = sheetDims(f.size.value, f.orient.value);
          d.size = f.size.value; d.w = sz.w; d.h = sz.h;
          if (f.orient.value === 'portrait') d.orient = 'portrait'; else delete d.orient;
        });
        // a new sheet size is fitted; a precision change keeps the view where it is
        if (`${w.drawing?.size}|${w.drawing?.orient || 'landscape'}` !== sizeWas) w.fit();
      } },
      { label: 'Cancel' },
    ],
  });
}

async function dividerSheetCmd(app) {
  const w = ws(app);
  const text = h('input', { class: 'inp', value: 'PRODUCT DATA BELOW' });
  const red = h('input', { type: 'checkbox' });
  modal({
    title: 'DIVIDER SHEET', width: 440,
    body: h('div', null, h('div', { class: 'drow' }, h('label', null, 'Text'), text), h('label', { class: 'chk-row' }, red, h('span', null, 'Red (alternative product data)'))),
    buttons: [{ label: 'OK', primary: true, action: async () => {
      const dw = w.drawing;
      let idx = 0;
      await w.edit('Divider sheet', (d) => {
        const s = newSheet(d.sheets.length + 1);
        s.notes.push({ id: did('n'), at: [d.w / 2, d.h / 2 - 0.4], text: text.value.trim() || 'PRODUCT DATA BELOW', size: 0.5, align: 'middle', color: red.checked ? '#d00000' : '#000' });
        d.sheets.push(s);
        idx = d.sheets.length - 1;
      }, { recompute: false });
      w.setSheet(idx);
      void dw;
    } }, { label: 'Cancel' }],
  });
}

// ======================================================================== export
async function sheetModels(app) {
  const w = ws(app);
  const dw = w.drawing;
  const partsOf = sheetPartsLists(app, dw);
  // (0.64.0) a duct plan's background still being read is waited for: the PDF has it
  const waited = await planBackgrounds(w, dw);
  const out = [];
  for (let i = 0; i < dw.sheets.length; i++) {
    // (0.75.0: the sheet on screen with something temporarily hidden is worked out again without it)
    const data = i === w.sheetIdx && !waited && !tempOn(w.tempOf()) ? w.viewData : await w.engine.sheet(dw, dw.sheets[i]);
    out.push(w.sheetModel(i, data, await partsOf(dw.sheets[i])));
  }
  return out;
}


/**
 * A drawing's duct plans' backgrounds read before it is printed or written out (0.64.0): true when one was still being
 * read (the open sheet's views are drawn again with it).
 */
async function planBackgrounds(w, dw) {
  if (!dw.sheets.some((sh) => sh.views.some((v) => v.type === 'plan' && v.bg !== 'none'))) return false;
  for (const sh of dw.sheets) for (const v of sh.views) if (v.type === 'plan') await w.engine.compute(dw, sh, v);
  const pending = [...w.engine.bgStates.values()].some((st) => st.promise && !st.ready && !st.error);
  if (!pending) return false;
  await w.engine.backgroundsRead();
  return true;
}

/** Print job for the open drawing: every sheet as a page of an HTML document (host.printPdf options). */
export async function drawingPrintJob(app, { sheets = null } = {}) {
  const w = ws(app);
  const dw = w.drawing;
  if (!dw) return null;
  const models = await sheetModels(app);
  // (0.67.0) Issue Set prints the sheets it issued (their indexes), in order
  return printJobOf(dw, Array.isArray(sheets) ? models.filter((_, i) => sheets.includes(i)) : models);
}

/** Print job for any drawing of the design, open or not (the fab package prints them all). */
export async function drawingPrintJobFor(app, dw) {
  const w = ws(app);
  if (w.drawing === dw && w.active) return drawingPrintJob(app); // the open sheet's views are current
  const partsOf = sheetPartsLists(app, dw);
  await planBackgrounds(w, dw);
  const models = [];
  for (let i = 0; i < dw.sheets.length; i++) models.push(w.sheetModel(i, await w.engine.sheet(dw, dw.sheets[i]), await partsOf(dw.sheets[i]), dw));
  return printJobOf(dw, models);
}

const escHtml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** (0.67.0) A page's bookmark in the PDF: its sheet's drawing number and title ("SD-101 DUCTWORK PLAN"), else "SHEET 2". */
export function sheetBookmark(m, i) {
  const t = m?.title || {};
  return [t.dwgNo, t.title].map((x) => String(x || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ') || `SHEET ${i + 1}`;
}

function printJobOf(dw, models) {
  const pages = models.map((m) => `<div class="pg">${renderSheetSVG(m, { forPrint: true })}</div>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(dw.name)}</title><style>@page{size:${dw.w}in ${dw.h}in;margin:0}html,body{margin:0;padding:0;background:#fff}.pg{width:${dw.w}in;height:${dw.h}in;overflow:hidden;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}.pg svg{display:block;width:${dw.w}in;height:${dw.h}in}</style></head><body>${pages}</body></html>`;
  // (0.64.0: a sheet standing on end - 36 x 48 - prints standing: landscape only when it is wider than tall)
  // (0.67.0) outline: a bookmark a page, the sheet's drawing number and title (the desktop app writes them in)
  return { html, pageSize: { width: Math.round(dw.w * 25400), height: Math.round(dw.h * 25400) }, landscape: dw.w >= dw.h, preferCSSPageSize: true, margins: { top: 0, right: 0, bottom: 0, left: 0 }, defaultName: `${dw.name}.pdf`, sheets: models.length, outline: models.map((m, i) => sheetBookmark(m, i)) };
}

/** DXF text (CRLF) of a sheet of the open drawing (paper inches); the current sheet by default. */
export async function drawingDxfText(app, sheetIdx = null) {
  return (await drawingDxf(app, sheetIdx))?.text ?? null;
}

/** { text (CRLF), report (the clean-up's) } of a sheet of the open drawing; null without a drawing. */
export async function drawingDxf(app, sheetIdx = null) {
  const w = ws(app);
  const dw = w.drawing;
  if (!dw) return null;
  const i = sheetIdx ?? w.sheetIdx;
  if (!dw.sheets[i]) throw new Error(`The drawing has sheets 1..${dw.sheets.length}`);
  const waited = await planBackgrounds(w, dw);
  let r;
  // (0.75.0: not the screen's while something is temporarily hidden there)
  if (i === w.sheetIdx && !waited && !tempOn(w.tempOf())) r = sheetToDXFReport(w.sheetModel());
  else {
    const data = await w.engine.sheet(dw, dw.sheets[i]);
    const parts = await partsList(app, dw, { denom: dw.style?.partsDenom || 16, sheet: dw.sheets[i] });
    r = sheetToDXFReport(w.sheetModel(i, data, parts));
  }
  return { text: toCRLF(r.text), report: r.report };
}

async function exportPdf(app) {
  const w = ws(app);
  const dw = w.drawing;
  if (!dw) return;
  toast('Preparing the PDF…', 'info', 1500);
  const job = await drawingPrintJob(app);
  try {
    const path = await host.printPdf(job);
    if (path) toast(`Drawing PDF saved: ${path}`, 'ok', 4000);
  } catch (e) { toast(`PDF export failed: ${e.message || e}`, 'error', 6000); }
}

async function exportDxf(app) {
  const w = ws(app);
  const dw = w.drawing;
  if (!dw) return;
  try {
    const { text, report } = await drawingDxf(app);
    const path = await host.exportFile({ defaultName: `${dw.name} - ${w.sheet.name}.dxf`, data: text, filters: [{ name: 'DXF (*.dxf)', extensions: ['dxf'] }] });
    const clean = overkillWords(report);
    if (path) toast(`Drawing DXF saved: ${path}${clean ? `. ${clean}` : ''}`, 'ok', 4000);
  } catch (e) { toast(`DXF export failed: ${e.message || e}`, 'error', 6000); }
}

// ======================================================================== registry

export const DRAWING_COMMANDS = [
  // --- 0.113.0 c115d --- Auxiliary / Break / Crop / Exploded views, Tolerance, the symbols, notes and Hole Table
  ...SHOP_COMMANDS,
  { id: 'drawing.new', label: 'New Drawing from Design', icon: 'dw-new', context: 'any', noRepeat: true, run: (app) => { newDrawingDialog(app); }, tip: 'Create a shop drawing (ANSI B) of the design: base view, projected views, parts list.' },
  { id: 'drawing.open', label: 'Open Drawing', icon: 'dw-sheet', context: 'any', noRepeat: true, hidden: true, run: (app, a) => { const d = app.doc.data.drawings?.find((x) => x.id === a?.id) || app.doc.data.drawings?.[0]; if (d) { d.open = true; ws(app).open(d.id); } } },
  dcmd('dv.base', 'Base View', 'dw-base-view', (app) => baseViewCmd(app), { tip: 'Place a view of the design (front, top, side, iso...).' }),
  dcmd('dv.projected', 'Projected View', 'dw-projected-view', (app, a) => projectedViewCmd(app, a), { key: 'p', tip: 'Project views off a parent view (third-angle).' }),
  dcmd('dv.section', 'Section View', 'dw-section-view', (app, a) => sectionViewCmd(app, a), { tip: 'Cut a view along a line (the cut faces are hatched), or a duct plan through its duct.' }),
  dcmd('dv.detail', 'Detail View', 'dw-detail-view', (app, a) => detailViewCmd(app, a), { tip: 'An enlarged circular detail of part of a view.' }),
  dcmd('dv.flat', 'Flat Pattern View', 'sm-flat-pattern', (app) => flatViewCmd(app), { tip: 'The flat blank of a sheet metal body with bend lines and notes.' }),
  dcmd('dv.blank', 'Duct Flat Patterns View', 'duct-flat-patterns', (app) => blankViewCmd(app), { tip: 'The AlmostCAM blanks of a duct fitting.' }),
  // (0.64.0) shop drawings from the takeoff
  { id: 'drawing.newShop', label: 'New Shop Drawing', icon: 'dw-shop', context: 'any', noRepeat: true, enabled: (app) => !!app.doc?.data?.takeoff?.job, run: (app) => { newShopDrawingDialog(app); }, tip: 'The takeoff as shop drawing sheets (36 x 48 or 42 x 30, a title strip): the duct double-line to scale over the plan\'s own architecture, as many sheets as the job takes at 1/4" or 1/8", match lines and a key plan. An edit in TAKEOFF draws them again.' },
  dcmd('dv.plan', 'Duct Plan View', 'dw-plan-view', (app) => planViewCmd(app, placeTool), { tip: 'The takeoff in plan on this sheet: double-line duct to scale over the architecture of the sheet it was read from.' }),
  dcmd('dw.crop', 'Crop Duct Plan', 'dw-crop', (app, a) => cropTool(app, a), { noRepeat: true, tip: 'Drag a window round the part of the job a duct plan shows.' }),
  dcmd('dw.uncrop', 'Show the Whole Takeoff', 'dw-plan-view', (app, a) => uncropPlan(app, a), { noRepeat: true, hidden: true }),
  // (0.65.0) the duct labels
  dcmd('dw.renumber', 'Renumber Pieces', 'dw-renumber', (app) => renumberCmd(app), { noRepeat: true, tip: 'Number the duct plan\'s pieces 1, 2, 3... again in air-flow order, starting at 1 on each sheet.' }),
  dcmd('dw.labelStyle', 'Label Style', 'dw-label-style', (app) => labelStyleCmd(app), { noRepeat: true, tip: 'How tall the duct labels are lettered and which show: piece numbers, lengths, sizes, heights, fittings, devices.' }),
  dcmd('dw.showLabels', 'Show Hidden Labels', 'dw-label-style', (app, a) => showLabelsCmd(app, a), { noRepeat: true, tip: 'Bring back the duct labels you deleted on this sheet.' }),
  dcmd('dw.rotateLabel', 'Rotate Label 90°', 'move-rotate', (app, a) => { const it = ws(app)?.item(a?.id || [...(ws(app)?.sel || [])][0]); if (it?.kind === 'plabel') return rotateLabel(app, it); }, { noRepeat: true, hidden: true }),
  dcmd('dw.resetLabel', 'Reset Label', 'undo', (app, a) => { const it = ws(app)?.item(a?.id || [...(ws(app)?.sel || [])][0]); if (it?.kind === 'plabel') return resetLabel(app, it); }, { noRepeat: true, hidden: true }),
  // (0.79.0, update D3) a label's leader - the labels picked
  dcmd('dw.labelLeaderOn', 'Leader On', 'dw-leader-on', (app, a) => setLabelLeader(app, 'on', a?.id), { noRepeat: true, tip: 'The duct labels picked always have a leader to what they name, even sitting close to it.' }),
  dcmd('dw.labelLeaderOff', 'Leader Off', 'dw-leader-off', (app, a) => setLabelLeader(app, 'off', a?.id), { noRepeat: true, tip: 'The duct labels picked never have a leader, wherever they sit.' }),
  dcmd('dw.labelLeaderAuto', 'Leader Auto', 'dw-leader', (app, a) => setLabelLeader(app, 'auto', a?.id), { noRepeat: true, tip: 'The duct labels picked have a leader when they sit away from what they name, as AlmostCAD places them.' }),
  dcmd('dw.labelFreeEnd', 'Free End', 'dw-leader-free', (app, a) => setLabelEnd(app, true, a?.id), { noRepeat: true, tip: 'The leaders of the duct labels picked keep their ends where they are now (drag the end grip to move one).' }),
  dcmd('dw.labelAttachedEnd', 'Attached End', 'dw-leader', (app, a) => setLabelEnd(app, false, a?.id), { noRepeat: true, tip: 'The leaders of the duct labels picked end on what they name again, and follow it.' }),
  dcmd('dw.labelRemoveBend', 'Remove Bend', 'dw-leader', (app, a) => clearLabelBend(app, a?.id), { noRepeat: true, tip: 'The leaders of the duct labels picked straight again.' }),
  // (0.79.0, update D3) Align Elements and Distribute, Align Along a Line: labels, tags, notes, spot
  // elevations and balloons picked
  ...ALIGNS.map((a) => dcmd(a.cmd, a.label, `dw-${a.id === 'distH' ? 'dist-h' : a.id === 'distV' ? 'dist-v' : `align-${a.id}`}`, (app) => alignCmd(app, a.id), { noRepeat: true, tip: a.id.startsWith('dist') ? `The labels, tags, notes, spot elevations and balloons picked (three at least) spaced evenly ${a.id === 'distH' ? 'across' : 'up and down'}: the first and last stay.` : `The words of the labels, tags, notes, spot elevations and balloons picked lined up on the ${{ left: 'leftmost left side', center: 'middle of them all, across', right: 'rightmost right side', top: 'topmost top', middle: 'middle of them all, up and down', bottom: 'lowest bottom' }[a.id]}; their leaders stay on what they name.` })),
  dcmd('dw.alignAlong', 'Align Along a Line', 'dw-align-along', (app) => alongTool(app), { noRepeat: true, tip: 'The words of the labels, tags, notes, spot elevations and balloons picked onto a line you click, each moved square to it.' }),
  dcmd('dw.dim', 'Dimension', 'dw-dimension', (app) => dimTool(app), { key: 'd', tip: 'Points, lines (length / angle / the distance across two parallel lines) or circles (diameter / radius). Follows the design; on a duct plan it snaps to the duct\'s center lines and walls and the background\'s grid lines and walls, and follows the duct.' }),
  // (0.77.0, update D1) dimension strings (dimtools.js)
  dcmd('dw.dimContinue', 'Continue', 'dw-dim-continue', (app) => continueTool(app), { noRepeat: true, tip: 'Go on from the last dimension (or one you pick): each point - or parallel line, for a distance across - is dimensioned from the one before, on the same dimension line.' }),
  dcmd('dw.dimBaseline', 'Baseline', 'dw-dim-baseline', (app) => continueTool(app, { baseline: true }), { noRepeat: true, tip: 'Dimension each point - or parallel line - from the first point of the last dimension (or one you pick), each a step further out.' }),
  dcmd('dw.quickDim', 'Quick Dimension', 'dw-qdim', (app) => quickDimTool(app), { noRepeat: true, tip: 'Click two corners of a box across a duct plan: its grid lines and duct center lines, square to the box\'s long way, are dimensioned one to the next in a string where you click.' }),
  // (0.80.0, update D4) Ordinate Dimension, DIMARC, DIMJOGLINE, DIMSPACE and DIMBREAK (dimtools2.js)
  dcmd('dw.dimOrdinate', 'Ordinate Dimension', 'dw-ordinate', (app) => ordinateTool(app), { noRepeat: true, tip: 'Click an origin, then each point: its distance across (X) or up and down (Y) from the origin, on a leader, the words lined up. On a duct plan it stands on the duct and follows it.' }),
  dcmd('dw.dimArc', 'Arc Length', 'dw-dim-arc', (app) => arcLenTool(app), { noRepeat: true, tip: 'Click a radius elbow\'s center line, throat or heel on a duct plan, or a drafting arc: the length along it (all of it or a part), with the arc mark before or over the words. It follows the elbow.' }),
  dcmd('dw.dimJog', 'Jogged Linear', 'dw-dim-jog', (app) => jogTool(app), { noRepeat: true, tip: 'Click a linear dimension where a jog goes in its line: its length is not drawn to scale. Remove Jog is on its right-click.' }),
  dcmd('dw.dimSpace', 'Dimension Space', 'dw-dim-space', (app) => dimSpaceTool(app), { noRepeat: true, tip: 'Pick a base dimension and the ones parallel to it (or angles and arc lengths about the same center): they are spaced out from it evenly, or lined up with it at 0.' }),
  dcmd('dw.dimBreak', 'Dimension Break', 'dw-dim-break', (app) => dimBreakTool(app), { noRepeat: true, tip: 'Gaps in a dimension\'s extension lines, dimension line or leader where other lines and words cross them, kept as they move (Auto); two points of your own (Manual); or none again (Remove).' }),
  dcmd('dw.dimRemoveBreaks', 'Remove Breaks', 'dw-dim-break', (app, a) => removeBreaks(app, a?.id || null), { hidden: true }),
  dcmd('dw.dimRemoveJog', 'Remove Jog', 'dw-dim-jog', (app, a) => removeJog(app, a?.id || null), { hidden: true }),
  dcmd('dw.dimResetText', 'Reset Text Position', 'undo', (app, a) => resetDimText(app, a?.id || null), { hidden: true }),
  // (0.118.0 c118d) a length's arrows inside or outside its extension lines; its words off the line on a leader
  dcmd('dw.dimFlipArrows', 'Flip Arrows', 'dw-dimension', (app, a) => flipArrows(app, a?.id || null), { hidden: true }),
  dcmd('dw.dimTextLeader', 'Text on a Leader', 'dw-leader', (app, a) => textOnLeader(app, a?.id || null), { hidden: true }),
  // (0.78.0, update D2) Spot Elevation, Tag (Tag by Category) and Tag All Not Tagged on the sheet's duct plans
  dcmd('dw.spot', 'Spot Elevation', 'dw-spot', (app) => spotTool(app), { key: 'EL', noRepeat: true, enabled: hasTakeoff, tip: 'Click a duct on a duct plan for its elevation from the finished floor: where you click (its center line), its top, its bottom, or both; with a leader, click again where the words go. It follows the duct when its height or size changes.' }),
  dcmd('dw.tag', 'Tag', 'dw-tag', (app) => tagTool(app), { key: 'TG', noRepeat: true, enabled: hasTakeoff, tip: 'Click a piece, an air device, a box or a unit on a duct plan: its label comes back if it was deleted, or shows if the label style leaves it off, a stub\'s size too; with a leader of a set length, along the duct, horizontal or vertical.' }),
  dcmd('dw.tagAll', 'Tag All Not Tagged', 'dw-tag-all', (app) => tagAllCmd(app), { enabled: hasTakeoff, tip: 'Every piece number, duct size and heights, air device and box or unit on this sheet\'s duct plans (or only the ones picked) that has no label gets one, in one step.' }),
  dcmd('dw.text', 'Text', 'dw-text', (app) => textTool(app), { key: 't' }),
  dcmd('dw.leader', 'Leader', 'dw-leader', (app) => leaderTool(app), { key: 'l' }),
  dcmd('dw.balloon', 'Balloon', 'dw-balloon', (app) => balloonTool(app), { key: 'b' }),
  dcmd('dw.autoBalloon', 'Auto Balloon', 'dw-balloon', (app, a) => autoBalloon(app, a)),
  dcmd('dw.table', 'Parts List', 'dw-table', (app) => tableCmd(app)),
  // (0.66.0) a shop drawing's tables
  dcmd('dw.ctable', 'Construction Table', 'dw-ctable', (app) => constructionCmd(app), { noRepeat: true, tip: 'The duct construction and leakage classes: each duct system\'s pressure class, seal class, leakage classes and test pressure, from the specification.' }),
  // (0.90.0) the job's spec read for the construction table and the job's standards
  dcmd('dw.readSpec', 'Read Spec', 'dw-spec', (app, a) => readSpecCmd(app, a), { enabled: hasTakeoff, noRepeat: true, tip: 'Open the job\'s Division 23 duct spec and accept what it says into the takeoff\'s standards and the construction table: each system\'s pressure, seal and leakage classes, the leakage tests, the lightest gauge, the longest flex and where the volume dampers go, each with its page. A plain search of the spec\'s words, no AI.' }),
  dcmd('dw.legend', 'Label Legend', 'dw-legend', (app) => legendCmd(app), { noRepeat: true, tip: 'What the duct labels\' words mean: the piece number, T= / B=, TU / TD, FT / CL, HEAD, VD...' }),
  dcmd('dw.pieceList', 'Piece List', 'dw-piece-list', (app) => pieceListCmd(app), { noRepeat: true, tip: 'This sheet\'s numbered pieces, number by number: what each is, its size and its length.' }),
  // (0.67.0) issuing the set and its revisions
  dcmd('dw.issueSet', 'Issue Set', 'dw-issue', (app) => issueSetCmd(app), { noRepeat: true, tip: 'Issue the sheets at a new revision: its line in each sheet\'s DRAWING REVISIONS and REV, clouds round what changed since the last issue, the sheets saved as one PDF bookmarked by sheet.' }),
  dcmd('dw.cloudChanges', 'Cloud Changes', 'dw-cloud-changes', (app) => cloudChangesCmd(app), { noRepeat: true, tip: 'Cloud what changed on each sheet since it was last issued, the next revision in each delta, to look over before you issue.' }),
  dcmd('dw.revCloud', 'Revision Cloud', 'dw-revcloud', (app) => revCloudTool(app), { tip: 'Drag a box round something to cloud it by hand, with the next revision in its delta.' }),
  dcmd('dw.centermark', 'Center Mark', 'dw-centermark', (app) => centerMarkTool(app)),
  dcmd('dw.centerline', 'Centerline', 'dw-centerline', (app) => centerlineTool(app)),
  dcmd('dw.newSheet', 'New Sheet', 'dw-sheet', (app) => ws(app).addSheet(), { noRepeat: true }),
  dcmd('dw.dividerSheet', 'Divider Sheet', 'dw-sheet', (app) => dividerSheetCmd(app), { noRepeat: true }),
  dcmd('drawing.titleBlock', 'Title Block', 'dw-title-block', (app) => titleBlockCmd(app), { noRepeat: true }),
  dcmd('dw.settings', 'Document Settings', 'gear', (app) => settingsCmd(app), { noRepeat: true }),
  dcmd('drawing.titleBlockLayout', 'Title Block Layout', 'dw-title-layout', (app) => titleBlockLayoutCmd(app), { noRepeat: true, tip: 'Design your own title block: click a cell to say what it shows, split cells, add columns, fields of your own.' }),
  dcmd('drawing.saveTemplate', 'Save as Drawing Template', 'tpl-save', (app) => saveDrawingTemplateCmd(app), { noRepeat: true, tip: 'Keep this sheet (size, settings, title block, general notes) as a template New Drawing offers.' }),
  { id: 'drawing.templates', label: 'Drawing Templates', icon: 'tpl-new', context: 'any', noRepeat: true, run: (app) => drawingTemplatesCmd(app, 'manage'), tip: 'Your drawing templates: rename, delete, save a copy, bring one in.' },
  dcmd('drawing.editItem', 'Edit', 'edit', (app, a) => editItem(app, a), { noRepeat: true }),
  dcmd('dw.delete', 'Delete', 'delete', (app) => ws(app).deleteSelection(), { noRepeat: true }),
  // (0.69.0) the takeoff's duct fixed on the sheet (ductsheet.js): clicked on a duct plan
  dcmd('dw.ductSplit', 'Split Duct', 'break', (app) => ws(app).ductPointTool('split'), { key: 'SL', enabled: hasTakeoff, tip: 'Click on a straight duct on a duct plan to split it there: a point to change its size or height at.' }),
  dcmd('dw.ductAccessory', 'Add Accessory', 'duct-damper', (app) => ws(app).ductPointTool('accessory'), { key: 'DA', enabled: hasTakeoff, tip: 'Click on a straight duct on a duct plan to put a damper or another accessory in it there.' }),
  // (0.70.0, update B1) TAKEOFF's tools that draw and place duct, on the sheet's duct plan (ducthost.js): the same tools,
  // the same edits, one undo step each
  dcmd('dw.duct', 'Duct', 'duct-run', (app) => ductMod(app).startDuct(), { key: 'DT', enabled: hasTakeoff, tip: 'Draw new duct on the duct plan: start on a duct (a tap), near an open end (it carries that line on, at its size), at a unit\'s end or anywhere; click each turn or type a length; a last click on a duct, an end, a box, an air device or a unit connects it.' }),
  dcmd('dw.ductFitting', 'Duct Fitting', 'duct-tee', (app) => ductMod(app).startAddFitting(), { key: 'DF', enabled: hasTakeoff, tip: 'Place a fitting on the duct plan and it is connected: an elbow on an open end, a tap, a tee or a Y, a transition, an offset or a damper on a straight, a cap, a riser or a drop on an end.' }),
  dcmd('dw.flex', 'Flex Duct', 'duct-flex', (app) => { const m = ductMod(app); const t = m.picks.length === 1 && m.picks[0].ref.terminal; m.startFlex(t || null); }, { key: 'FD', enabled: hasTakeoff, tip: 'Flex to a diffuser or grille on the duct plan: click it (or have it picked), then the duct it comes off (a straight, or near a duct\'s end).' }),
  dcmd('dw.airDevice', 'Air Device', 'tk-grille', (app) => ductMod(app).startPlaceDevice(), { key: 'AT', enabled: hasTakeoff, tip: 'Put in a diffuser or grille the takeoff does not have: a type from the air device schedule, clicked where it is on the duct plan; Flex (or a duct drawn to it) feeds it.' }),
  dcmd('dw.unit', 'Unit', 'tk-rtu', (app) => ductMod(app).startPlaceUnit(), { key: 'ME', enabled: hasTakeoff, tip: 'Put in a unit the takeoff does not have (a fan coil, a unit ventilator, a fan): its kind, tag and size, clicked where it is on the duct plan.' }),
  dcmd('dw.extend', 'Extend', 'extend', (app) => ductMod(app).startExtendTool(), { enabled: hasTakeoff, tip: 'Draw more duct from an end: click the end cap (or the straight at the end), then where the duct goes; a last click on a duct, an end, a box, a unit or an air device connects it.' }),
  dcmd('dw.branch', 'Add Branch', 'duct-tap', (app) => ductMod(app).startPointTool('branch'), { enabled: hasTakeoff, tip: 'Click on a straight where a new branch taps on, then where it runs; its size is set in PROPERTIES.' }),
  dcmd('dw.fill', 'Fill Between Two Ends', 'duct-fill', (app) => ductMod(app).startFill(pickedEnd(ductMod(app))), { key: 'F2E', enabled: hasTakeoff, tip: 'Click an open end of duct, then another: duct joins them - a straight or a jog when they are in line, an elbow when they cross, else the fewest square turns round to it - at the first end\'s size.' }),
  dcmd('dw.teeUp', 'Tee Up (Riser)', 'duct-tee', (app) => ductMod(app).startAddFitting(null, TEE_UP), { enabled: hasTakeoff, tip: 'Click on a straight: a riser rises off its top to the roof and the duct carries on through. Type the riser\'s size and the unit it goes up to.' }),
  dcmd('dw.teeDown', 'Tee Down (Drop)', 'duct-tee', (app) => ductMod(app).startAddFitting(null, TEE_DOWN), { enabled: hasTakeoff, tip: 'Click on a straight: a drop goes down off its bottom to the unit under it and the duct carries on through. Type the drop\'s size and the unit.' }),
  dcmd('dw.ductCopy', 'Copy Duct', 'copy', (app) => ductMod(app).copyPicked(), { enabled: (app) => hasTakeoff(app) && !!ductMod(app)?.picks.some((p) => p.ref.run), tip: 'Copy the duct lines picked to paste them (Ctrl+C): a fitting picked copies its whole line.' }),
  dcmd('dw.ductPaste', 'Paste Duct', 'paste', (app) => ductMod(app).startPaste(), { enabled: (app) => hasTakeoff(app) && !!app.takeoffClip?.runs?.length, tip: 'Paste the duct lines copied: they follow the pointer on the duct plan and a click puts them there (Ctrl+V). They come in unconnected: drag their ends onto a duct.' }),
  dcmd('dw.ductDisconnect', 'Disconnect', 'unlink', (app) => ductMod(app).disconnectPickedNow(), { enabled: (app) => hasTakeoff(app) && !!ductMod(app)?.picks.length, tip: 'Part what is picked on the duct plan from what it is connected to: nothing is deleted or moved.' }),
  ...Object.keys(FIT_TOOLS).map(dwFit),
  // (0.71.0, update B2) MODIFY tools for the duct on the plan (takeoff/sheettools.js)
  dcmd('dw.move', 'Move', 'move-translate', (app) => ductMod(app).startMove2d(), { key: 'MV', enabled: hasDuctPicks, tip: 'Move what is picked on the duct plan: click where it moves from (a duct\'s end, a corner), then where to, or type how far. The ducts on it stretch to stay connected.' }),
  dcmd('dw.copy', 'Copy', 'copy', (app) => ductMod(app).startMove2d({ copy: true }), { key: 'CO', enabled: hasDuctPicks, tip: 'Copy the duct lines and air devices picked: click a point, then where each copy goes (or type how far); Enter or Esc ends.' }),
  dcmd('dw.rotate', 'Rotate', 'move-rotate', (app) => ductMod(app).startRotate2d(), { key: 'RO', enabled: hasDuctPicks, tip: 'Turn what is picked about its middle (Space puts the center where the pointer is): click where the angle starts, then where it ends, or type the angle.' }),
  dcmd('dw.mirrorPick', 'Mirror - Pick Axis', 'mirror', (app) => ductMod(app).startMirror2d(), { key: 'MM', enabled: hasDuctPicks, tip: 'Mirrored copies of the duct lines and air devices picked, about a line you click: a duct, a wall or a grid line.' }),
  dcmd('dw.mirrorDraw', 'Mirror - Draw Axis', 'sketch-mirror', (app) => ductMod(app).startMirror2d({ draw: true }), { key: 'DM', enabled: hasDuctPicks, tip: 'Mirrored copies of the duct lines and air devices picked, about a line you draw with two clicks.' }),
  dcmd('dw.align', 'Align', 'align', (app) => ductMod(app).startAlign2d(), { key: 'AL', enabled: hasTakeoff, tip: 'Click a wall or a grid line of the background (or a duct), then the duct to line up with it: its wall or center line nearer the click goes onto the line.' }),
  dcmd('dw.offset', 'Offset', 'sketch-offset', (app) => ductMod(app).startOffset2d(), { key: 'OF', enabled: hasTakeoff, tip: 'A copy of a duct line the distance typed off it, on the side the pointer is (Copy off: the straight moves over instead).' }),
  dcmd('dw.array', 'Array', 'pattern-rect', (app) => ductMod(app).startArray2d(), { key: 'AR', enabled: hasDuctPicks, tip: 'Copies of the duct lines and air devices picked in a row: how many, then from a point to where the second (or the last) goes.' }),
  dcmd('dw.trimCorner', 'Trim/Extend to Corner', 'fr-trim-extend', (app) => ductMod(app).startTrimCorner(), { key: 'TR', enabled: hasTakeoff, tip: 'Click two duct lines: each runs on (or is cut back) to where they cross, and an elbow joins them.' }),
  dcmd('dw.trimToDuct', 'Trim/Extend to Duct', 'extend', (app) => ductMod(app).startTrimToDuct(), { enabled: hasTakeoff, tip: 'Click the duct to run onto, then each duct line to carry along its own line onto it: it taps on.' }),
  // (0.81.0, update E1) Match Type Properties (MA) made the shop's, and Select All Instances (SA) (ductmatch.js)
  dcmd('dw.ductMatch', 'Match Properties (Duct)', 'dw-match-duct', (app) => matchTool(app), { key: 'MA', noRepeat: true, enabled: hasTakeoff, tip: 'Click a duct piece, then the pieces to give its size, height and system to, one click each. With one piece picked, that is the one to match.' }),
  dcmd('dw.selectAllInstances', 'Select All Instances', 'dw-select-all', (app) => selectAllInstances(app, { scope: 'view' }), { key: 'SA', enabled: hasDuctPicks, tip: 'Every piece like the one picked on this sheet\'s duct plans: the same kind and size (an elbow its turn too), an air device its type.' }),
  dcmd('dw.selectAllInstancesProject', 'Select All Instances in the Takeoff', 'dw-select-all', (app) => selectAllInstances(app, { scope: 'project' }), { enabled: hasDuctPicks, tip: 'Every piece like the one picked in the whole takeoff, on this sheet or not.' }),
  dcmd('dw.createSimilar', 'Create Similar', 'duct-run', (app) => ductMod(app).createSimilar(), { key: 'CS', enabled: hasDuctPicks, tip: 'Start the tool that makes another of what is picked, at its size, type and system: Duct for a duct, Air Device, Unit.' }),
  dcmd('dw.pin', 'Pin', 'pin', (app) => ductMod(app).pinPicked(true), { key: 'PN', enabled: hasDuctPicks, tip: 'Pin what is picked: a pinned duct line, air device, box or unit is not moved, turned or deleted until it is unpinned.' }),
  dcmd('dw.unpin', 'Unpin', 'unpin', (app) => ductMod(app).pinPicked(false), { key: 'UP', enabled: hasDuctPicks, tip: 'Unpin what is picked, so it can be moved, turned or deleted again.' }),
  // (0.74.0, update C1) the Shop Drawing Check on the sheet (checkpanel.js, shopcheck.js), Show Disconnects
  dcmd('dw.check', 'Shop Drawing Check', 'tk-check', (app) => ws(app).check.run(), { enabled: hasTakeoff, noRepeat: true, tip: 'Check the shop drawing on every sheet: open ends with no HEAD, pieces with no number, size or height, labels that overlap, runouts with no damper, straights over the joint, gauges under the pressure class, the ceiling and the boxes\' air. A row goes to its spot, with its fix.' }),
  dcmd('dw.nextProblem', 'Next Problem', 'tk-next', (app) => ws(app).check.next(1), { enabled: hasTakeoff, tip: 'Go to the next problem the Shop Drawing Check found: its sheet and spot, with what it is about picked.' }),
  dcmd('dw.prevProblem', 'Previous Problem', 'tk-next', (app) => ws(app).check.next(-1), { enabled: hasTakeoff, hidden: true }),
  dcmd('dw.showDisconnects', 'Show Disconnects', 'dw-disconnects', (app) => { const w = ws(app); w.showOpen = !w.showOpen; w.renderOverlay(); app.refreshToolbarState(); }, { enabled: hasTakeoff, on: (app) => !!ws(app)?.showOpen, tip: 'A warning sign on every open end of the duct plans (never printed), as Show Disconnects. Again: the signs go.' }),
  // (0.76.0, update C3) the changes from the contract drawings (changespanel.js, contractchanges.js) and their table
  dcmd('dw.changes', 'Changes from Contract', 'dw-changes', (app) => ws(app).changes.run(), { enabled: hasTakeoff, noRepeat: true, tip: 'Every change from the contract drawings since AlmostTakeoff read them - ducts resized, moved, added or taken out, dampers, fittings, boxes and air devices - for your submittal letter or an RFI. A row goes to its spot; type why it changed. Fixes to what the engine misread are left out.' }),
  dcmd('dw.changesTable', 'Changes Table', 'dw-changes-table', (app) => changesTableCmd(app), { enabled: hasTakeoff, noRepeat: true, tip: 'The changes from the contract drawings as a table on this sheet, numbered as the Changes from Contract list numbers them, with their reasons.' }),
  // (0.75.0, update C2) Temporary Hide/Isolate on the sheet's duct plans and Thin Lines (tempview.js, temphide.js)
  dcmd('dw.tempMenu', 'Temporary Hide/Isolate', 'dw-temphide', (app) => { const p = app.pointerClient?.() || { x: 400, y: 300 }; showMenu(menuItems(app, ['dw.tempIsoCat', 'dw.tempHideCat', 'dw.tempIsoElem', 'dw.tempHideElem', '-', 'dw.tempIsoSys', 'dw.tempHideSys', '-', 'dw.tempHideBg', '-', 'dw.tempReset']), { x: p.x, y: p.y }); }, { enabled: hasTakeoff, noRepeat: true, on: (app) => tempOn(ws(app)?.tempOf()), tip: 'Hide or isolate what is picked on the duct plans of this sheet while you work - by element, category or system. A cyan frame shows it is on; it is never printed or saved.' }),
  dcmd('dw.tempIsoCat', 'Isolate Category', 'dw-temphide', (app) => tempApply(ws(app), 'isoCat'), { key: 'IC', enabled: hasTakeoff, tip: 'Show only the categories of what is picked (ducts, fittings, accessories, flex, air terminals, equipment, duct tags) on this sheet\'s duct plans, for now.' }),
  dcmd('dw.tempHideCat', 'Hide Category', 'dw-temphide', (app) => tempApply(ws(app), 'hideCat'), { key: 'HC', enabled: hasTakeoff, tip: 'Hide the categories of what is picked on this sheet\'s duct plans, for now (a duct label picked: every duct tag).' }),
  dcmd('dw.tempIsoElem', 'Isolate Element', 'dw-temphide', (app) => tempApply(ws(app), 'isoElem'), { key: 'HI', enabled: hasTakeoff, tip: 'Show only what is picked on this sheet\'s duct plans, for now: the rest of the duct and the architecture go.' }),
  dcmd('dw.tempHideElem', 'Hide Element', 'dw-temphide', (app) => tempApply(ws(app), 'hideElem'), { key: 'HH', enabled: hasTakeoff, tip: 'Hide what is picked on this sheet\'s duct plans, for now.' }),
  dcmd('dw.tempIsoSys', 'Isolate System', 'dw-temphide', (app) => tempApply(ws(app), 'isoSys'), { enabled: hasTakeoff, tip: 'Show only the systems of what is picked (supply, return, exhaust ...) on this sheet\'s duct plans, for now.' }),
  dcmd('dw.tempHideSys', 'Hide System', 'dw-temphide', (app) => tempApply(ws(app), 'hideSys'), { enabled: hasTakeoff, tip: 'Hide the systems of what is picked on this sheet\'s duct plans, for now.' }),
  dcmd('dw.tempHideBg', 'Hide Background', 'dw-temphide', (app) => tempApply(ws(app), 'hideBg'), { enabled: hasTakeoff, tip: 'Hide the architecture under the duct plans of this sheet, for now.' }),
  dcmd('dw.tempReset', 'Reset Temporary Hide/Isolate', 'dw-temphide', (app) => tempApply(ws(app), 'reset'), { key: 'HR', enabled: (app) => hasTakeoff(app) && tempOn(ws(app)?.tempOf()), tip: 'Show again everything Temporary Hide/Isolate hid on this sheet.' }),
  dcmd('dw.thinLines', 'Thin Lines', 'dw-thinlines', (app) => setThin(ws(app), !ws(app).thin), { key: 'TL', on: (app) => !!ws(app)?.thin, tip: 'Every line of the sheet one pixel wide on screen, whatever its weight, to see what is close together. Printing keeps the weights. Again: back to the weights.' }),
  // (0.82.0, update E2) Detail Level for the duct plans picked (else every one on this sheet): Coarse draws the
  // duct single line, Medium double line, Fine double line with a lined duct's liner (the sheet's nav bar and DUCT >
  // VIEW's menu; no ribbon button: a third one ran the DUCT tab past a 1600 px window)
  dcmd('dw.detailCoarse', 'Detail Level: Coarse', 'dw-detail', (app, a) => setDetailLevel(app, 'coarse', a), { enabled: hasPlanView, on: (app) => detailIs(app, 'coarse'), tip: 'The duct single line: each duct line by its center line, for overall plans. Its labels go beside the line.' }),
  dcmd('dw.detailMedium', 'Detail Level: Medium', 'dw-detail', (app, a) => setDetailLevel(app, 'medium', a), { enabled: hasPlanView, on: (app) => detailIs(app, 'medium'), tip: 'The duct double line, drawn to scale with its joints and fittings (as a new duct plan is).' }),
  dcmd('dw.detailFine', 'Detail Level: Fine', 'dw-detail', (app, a) => setDetailLevel(app, 'fine', a), { enabled: hasPlanView, on: (app) => detailIs(app, 'fine'), tip: 'The duct double line, and a lined duct\'s liner as a dashed line inside its walls.' }),
  // (0.91.0) hangers: laid out (TAKEOFF's Lay Out Hangers), added, shown on the duct plans, their schedule
  dcmd('dw.layoutHangers', 'Lay Out Hangers', 'tk-hanger', (app) => { const m = ductMod(app); const lines = [...new Set((m?.picks || []).map((p) => p.ref?.run).filter(Boolean))]; return app.takeoffWs?.layoutHangersNow(lines.length ? lines : null); }, { enabled: hasTakeoff, tip: 'Hang every built duct line (or the lines picked) at the spacing in Takeoff Standards > Hangers: a hanger within 2 ft of each elbow and 4 ft of each branch, the rest evenly, sized by SMACNA\'s hanger tables. The ones placed or moved by hand stay.' }),
  dcmd('dw.addHanger', 'Add Hanger', 'tk-hanger-add', (app) => ductMod(app)?.startPointTool('hanger'), { enabled: hasTakeoff, tip: 'Click on a duct on a duct plan where a hanger goes, one each click (Esc stops). A hanger placed by hand stays when the hangers are laid out again.' }),
  dcmd('dw.hangersShow', 'Show Hangers', 'tk-hanger', (app, a) => setPlanHangers(app, a), { enabled: hasPlanView, on: (app) => hangersOn(app), tip: 'Show the hangers on the duct plans picked (else every one on this sheet): a trapeze across its duct and its rods; again hides them.' }),
  dcmd('dw.hangerLengths', 'Show Hangers with Rod Lengths', 'tk-hanger', (app, a) => setPlanHangers(app, { ...(a || {}), to: 'lengths' }), { enabled: hasPlanView, tip: 'Show the hangers on the duct plans picked (else every one on this sheet), each with its rod length beside it.' }),
  dcmd('dw.hangerSettings', 'Hanger Settings…', 'gear', (app) => openPreferences(app, 'Takeoff Standards', { section: 'hangers' }), { tip: 'Takeoff Standards > Hangers: the hanger the shop uses on rectangular and round duct, the spacing, how far the rods stand off the duct, the smallest rod, strut or angle.' }),
  dcmd('dw.hangerTables', 'Hanger Tables…', 'tk-hanger', (app) => hangerTablesCmd(app), { noRepeat: true, tip: 'The hanger tables your shop works from: type them in from your own book, or import a file. AlmostCAD carries none, and the hanger tools stay off until they are in.' }),
  dcmd('dw.hangerSchedule', 'Hanger Schedule', 'tk-hanger', (app) => hangerScheduleCmd(app), { enabled: hasTakeoff, noRepeat: true, tip: 'A row for each kind of hanger the takeoff\'s hangers are: the duct sizes it holds, its rod, its trapeze, band or strap, the spacing and how many, with SMACNA\'s rules as the note under it.' }),
  // (0.72.0, update B3) drafting on the sheet (draftcmds.js, drafttools.js)
  ...DRAFT_COMMANDS,
  dcmd('dw.exportPdf', 'Export PDF…', 'export-pdf', (app) => exportPdf(app), { noRepeat: true, tip: 'Every sheet at the drawing\'s paper size (11 x 8.5 up to 48 x 36, standing or lying), ready to print or send.' }),
  dcmd('dw.exportDxf', 'Export Sheet DXF…', 'export-dxf', (app) => exportDxf(app), { noRepeat: true, tip: 'The current sheet in paper inches, layered.' }),
];

export const DRAWING_WORKSPACE = {
  label: 'DRAWING', icon: 'dw-sheet',
  // the toolbox's (S) pinned commands in this workspace
  pins: ['dv.base', 'dv.projected', 'dw.dim', 'dw.text', 'dw.balloon', 'dw.exportPdf'],
  tabs: [{
    id: 'drawing', label: 'DRAWING', groups: [
      { label: 'CREATE', buttons: ['dv.base', 'dv.projected', 'dv.section', 'dv.detail'], menu: ['dv.base', 'dv.projected', 'dv.section', 'dv.detail', '-', 'dv.flat', 'dv.blank', '-', 'dv.plan'] },
      { label: 'MODIFY', buttons: ['drawing.editItem', 'dw.delete'], menu: ['drawing.editItem', 'dw.delete', '-', 'dw.crop', '-', 'dw.ductSplit', 'dw.ductAccessory'] },
      { label: 'GEOMETRY', buttons: ['dw.centermark', 'dw.centerline'], menu: ['dw.centermark', 'dw.centerline'] },
      { label: 'DIMENSIONS', buttons: ['dw.dim', 'dw.dimContinue', 'dw.quickDim', 'dw.dimOrdinate', 'dw.spot'], menu: ['dw.dim', '-', 'dw.dimContinue', 'dw.dimBaseline', 'dw.quickDim', '-', 'dw.dimOrdinate', 'dw.dimArc', 'dw.dimJog', '-', 'dw.dimSpace', 'dw.dimBreak', '-', 'dw.spot'] },
      { label: 'TEXT', buttons: ['dw.text', 'dw.leader'], menu: ['dw.text', 'dw.leader'] },
      { label: 'LABELS', buttons: ['dw.tag', 'dw.tagAll', 'dw.renumber', 'dw.labelStyle'], menu: ['dw.tag', 'dw.tagAll', '-', 'dw.renumber', 'dw.labelStyle', 'dw.showLabels', '-', 'dw.labelLeaderAuto', 'dw.labelLeaderOn', 'dw.labelLeaderOff', 'dw.labelAttachedEnd', 'dw.labelFreeEnd', 'dw.labelRemoveBend'] },
      // (0.79.0, update D3) lining up what is written on the sheet
      { label: 'ALIGN', buttons: ['dw.alignLeft', 'dw.alignTop', 'dw.distributeH'], menu: ['dw.alignLeft', 'dw.alignCenter', 'dw.alignRight', '-', 'dw.alignTop', 'dw.alignMiddle', 'dw.alignBottom', '-', 'dw.distributeH', 'dw.distributeV', '-', 'dw.alignAlong'] },
      { label: 'TABLES', buttons: ['dw.table', 'dw.balloon', 'dw.autoBalloon'], menu: ['dw.table', 'dw.balloon', 'dw.autoBalloon', '-', 'dw.ctable', 'dw.readSpec', 'dw.legend', 'dw.pieceList', 'dw.changesTable', 'dw.hangerSchedule'] },
      { label: 'SHEET', buttons: ['dw.newSheet', 'drawing.titleBlock'], menu: ['dw.newSheet', 'dw.dividerSheet', '-', 'drawing.titleBlock', 'drawing.titleBlockLayout', 'dw.settings', '-', 'drawing.saveTemplate', 'drawing.templates', '-', 'drawing.new', 'drawing.newShop'] },
      { label: 'REVISIONS', buttons: ['dw.issueSet', 'dw.revCloud'], menu: ['dw.issueSet', 'dw.cloudChanges', 'dw.revCloud'] },
      { label: 'EXPORT', buttons: ['dw.exportPdf', 'dw.exportDxf'], menu: ['dw.exportPdf', 'dw.exportDxf'] },
    ],
  }, {
    // (0.70.0, update B1) TAKEOFF's duct tools on the sheet's duct plan: HVAC panel, then the DUCT tab's
    id: 'dwduct', label: 'DUCT', groups: [
      { label: 'HVAC', buttons: ['dw.duct', 'dw.ductFitting', 'dw.ductAccessory', 'dw.flex', 'dw.airDevice'], menu: ['dw.duct', 'dw.ductFitting', 'dw.ductAccessory', 'dw.flex', 'dw.airDevice', 'dw.unit', '-', 'dw.teeUp', 'dw.teeDown'] },
      // (0.71.0, update B2) Modify panel
      { label: 'MODIFY', buttons: ['dw.move', 'dw.copy', 'dw.rotate', 'dw.mirrorPick', 'dw.align', 'dw.offset', 'dw.array', 'dw.trimCorner'], menu: ['dw.move', 'dw.copy', 'dw.rotate', '-', 'dw.mirrorPick', 'dw.mirrorDraw', '-', 'dw.align', 'dw.offset', 'dw.array', '-', 'dw.trimCorner', 'dw.trimToDuct', '-', 'dw.createSimilar', 'dw.pin', 'dw.unpin', '-', 'dw.ductMatch', 'dw.selectAllInstances', 'dw.selectAllInstancesProject'] },
      // (DESIGN's DUCT tab's RECT and ROUND tools: filled in when the tools register, drawings/index.js)
      { label: 'RECT', buttons: [], menu: [], more: ['-', 'dw.teeUp', 'dw.teeDown'] },
      { label: 'ROUND', buttons: [], menu: [] },
      { label: 'EQUIPMENT', buttons: ['dw.airDevice', 'dw.unit'], menu: ['dw.airDevice', 'dw.unit', '-', 'dw.flex'] },
      { label: 'EDIT', buttons: ['dw.fill', 'dw.extend', 'dw.branch', 'dw.ductSplit'], menu: ['dw.fill', 'dw.extend', 'dw.branch', 'dw.ductSplit', '-', 'dw.ductCopy', 'dw.ductPaste', 'dw.ductDisconnect', 'dw.delete'] },
      // (0.74.0, update C1) TAKEOFF's CHECK > PROBLEMS on the sheet, and Analyze > Show Disconnects
      { label: 'CHECK', buttons: ['dw.check', 'dw.nextProblem', 'dw.showDisconnects', 'dw.changes'], menu: ['dw.check', 'dw.nextProblem', 'dw.prevProblem', '-', 'dw.showDisconnects', '-', 'dw.changes', 'dw.changesTable', '-', 'dw.readSpec'] },
      // (0.75.0, update C2) the view control bar's sunglasses and View > Thin Lines (the sheet's nav bar has them too)
      // (0.91.0) the hangers: Hanger and the Fabrication hangers' Add Hanger, shown on the plan, their schedule
      { label: 'HANGERS', buttons: ['dw.layoutHangers', 'dw.addHanger', 'dw.hangersShow'], menu: ['dw.layoutHangers', 'dw.addHanger', '-', 'dw.hangersShow', 'dw.hangerLengths', '-', 'dw.hangerSchedule', 'dw.hangerSettings', 'dw.hangerTables'] },
      { label: 'VIEW', buttons: ['dw.tempMenu', 'dw.thinLines'], menu: ['dw.detailCoarse', 'dw.detailMedium', 'dw.detailFine', '-', 'dw.hangersShow', 'dw.hangerLengths', '-', 'dw.tempIsoCat', 'dw.tempHideCat', 'dw.tempIsoElem', 'dw.tempHideElem', '-', 'dw.tempIsoSys', 'dw.tempHideSys', '-', 'dw.tempHideBg', '-', 'dw.tempReset', '-', 'dw.thinLines'] },
      // (0.78.0, update D2) Annotate tab: Spot Elevation, Tag, Tag All Not Tagged (last: on a narrow window the
      // groups before it keep their places)
      { label: 'ANNOTATE', buttons: ['dw.spot', 'dw.tag', 'dw.tagAll'], menu: ['dw.spot', '-', 'dw.tag', 'dw.tagAll', '-', 'dw.showLabels'] },
    ],
  },
  // (0.72.0, update B3) drafting on the sheet: Draw panel and Detail panel
  DRAFT_TAB],
};

// --- 0.113.0 c115d --- the new views in CREATE, Tolerance in DIMENSIONS, the notes in TEXT, Hole Table in TABLES and the
// SYMBOLS group (after TEXT) for GD&T, surface, edge and weld symbols
{
  const g = (label) => DRAWING_WORKSPACE.tabs[0].groups.find((x) => x.label === label);
  g('CREATE').menu.push('-', 'dv.aux', 'dv.break', 'dv.cropView', 'dv.exploded');
  g('DIMENSIONS').menu.push('-', 'dw.tolerance');
  g('TEXT').menu.push('-', 'dw.holeNote', 'dw.chamferNote');
  g('TABLES').menu.push('-', 'dw.holeTable');
  const groups = DRAWING_WORKSPACE.tabs[0].groups;
  groups.splice(groups.indexOf(g('TEXT')) + 1, 0, { label: 'SYMBOLS', buttons: ['dw.fcf', 'dw.datum', 'dw.surface', 'dw.weld'], menu: ['dw.fcf', 'dw.datum', '-', 'dw.surface', 'dw.edgeSym', '-', 'dw.weld'] });
}

export const DRAWING_RING = {
  ring: ['repeat', 'dw.delete', 'dw.dim', 'undo', 'dv.projected', 'dw.text', 'dw.balloon', 'dv.base'],
  list: ['dv.section', 'dv.detail', 'dv.flat', '-', 'dw.leader', 'dw.autoBalloon', 'dw.table', '-', 'drawing.titleBlock', 'dw.exportPdf'],
};

export { showMenu, today, projectedFrame, sectionGeometry, viewFrame, titleBlockRect, dependents };
