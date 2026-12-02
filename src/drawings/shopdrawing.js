// Shop drawings from the takeoff (0.64.0, the first update of the shop drawing round, "Duct Plan sheets"): New Shop Drawing turns the design's
// takeoff into a drawing of big sheets - 36 x 48 standing with its title strip along the bottom, or 42 x 30 lying with
// it down the right (shopstrips.js), or a drawing template of your own - each a duct plan (ductplan.js) at 1/4" or
// 1/8" over the architecture of the plan it was read from (sheetbg.js), as many sheets as the job takes at the scale,
// with match lines between them and a key plan in the strip. Duct Plan View puts the takeoff in plan on any sheet;
// Edit View sets a duct plan's scale, background and the part of the job it shows; Crop Duct Plan drags that part.
// An edit in TAKEOFF draws the plan again (views.js keeps it by the takeoff's signature).
import { drawingNumbers, setSheetNumbers } from './shoppieces.js';
import { h, iconEl, modal, toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import { newDrawing, newSheet, did, today, xform, formatScale, SHEET_SIZES, sizeName } from './model.js';
import { drawingArea, titleBlockRect } from './render.js';
import { checkLayout, cellRects } from './titleblock.js';
import { SHOP_SHEETS, SHOP_SCALES, shopStyle, shopTiles, dwgNoAt } from './shopstrips.js';
import { BACK_GROUPS, BACK_ALL, ARCH_ONLY } from './sheetbg.js';
import { DETAIL_LEVELS, detailOf } from './ductplan.js';
import { applyTemplate, fillInBoxes } from './templates.js';
import { fieldDefault } from './drawtemplate.js';
import { itemBoxes, hasDuct, planAt, planViewRecord, placePlanView, cropOfWindow, applyCrop, clearCrop, applyPlanEdit, showHiddenLabels } from './sheetops.js';

export { showHiddenLabels };

const ws = (app) => app.drawingWs;
const f2 = (v) => (Math.round(v * 100) / 100).toString();
const ftIn = (inches) => { const ft = Math.floor(inches / 12 + 1e-9); return `${ft}'-${Math.round(inches - ft * 12)}"`; };

/** The takeoff's plan in the drawing engine (views.js): { sig, items, key }, or null with no takeoff. */
const planOf = (app) => ws(app)?.engine?.planOfTakeoff?.() || null;

/** The paper a shop drawing's sheet choice gives: { size, orient, w, h, titleBlock, style?, title?, notes? }. */
function paperOf(choice, template = null, values = {}) {
  if (template) {
    const a = applyTemplate(template, values);
    return { size: a.size, orient: a.orient, w: a.w, h: a.h, titleBlock: a.titleBlock, style: a.style, title: a.title, notes: a.notes };
  }
  const s = SHOP_SHEETS[choice] || SHOP_SHEETS.bottom;
  const portrait = s.orient === 'portrait';
  const sz = SHEET_SIZES[s.size];
  return { size: s.size, orient: s.orient, w: portrait ? sz.h : sz.w, h: portrait ? sz.w : sz.h, titleBlock: checkLayout(s.titleBlock) };
}

/**
 * The sheets a shop drawing takes: the drawing area, the tiles at the scale (one when split is off, or when the whole
 * fits: no box, the plan then follows the takeoff as it grows). whole: what an uncropped plan shows (views.js wholeOf).
 */
function layoutOf(paper, whole, scale, boxes, split) {
  const area = drawingArea({ w: paper.w, h: paper.h, heading: '', titleBlock: paper.titleBlock });
  let tiles = split ? shopTiles(whole, area, scale, { has: hasDuct(boxes), pad: 0 }) : [];
  if (tiles.length <= 1) tiles = [{ box: null, col: 0, row: 0, match: [] }];
  return { area, tiles };
}

/**
 * Make the shop drawing (see the header) and open it. o: { sheet ('bottom' | 'side'), template (a drawing template's
 * data, instead of sheet), values (its fill-ins), scale (paper inches per model inch), bg ('sheet' | 'back' | 'none'),
 * groups (the background's groups), split (as many sheets as the job takes), project, title, code, dwgNo, drawn,
 * label (the plan's title) }. Returns the drawing.
 */
export async function createShopDrawing(app, o = {}) {
  const w = ws(app);
  const doc = app.doc;
  const P = planOf(app);
  if (!P) throw new Error('The design has no takeoff: open one in TAKEOFF first');
  const W = w.engine.planWhole();
  if (!W) throw new Error('Nothing of the takeoff is built yet: build it in TAKEOFF (BUILD > Build All)');
  const scale = o.scale > 0 ? o.scale : 1 / 48;
  const paper = paperOf(o.sheet, o.template, { Project: o.project || '', Title: o.title || '', ...(o.values || {}) });
  const { area, tiles } = layoutOf(paper, W.whole, scale, itemBoxes(P.items), o.split !== false);
  if (!tiles.length) throw new Error('No part of the takeoff to draw');
  const tk = doc.data.takeoff;
  const bg = o.bg === 'none' ? 'none' : o.bg === 'back' && tk.backSheet?.asset ? 'back' : tk.sheet?.asset ? 'sheet' : 'none';
  const dw = newDrawing({
    name: o.name || (o.title ? `${o.title}` : 'Shop Drawing'), project: o.project || '', title: '', heading: '', size: paper.size, orient: paper.orient,
    style: { ...(paper.style || {}), ...shopStyle(), ...(paper.style?.dim ? { dim: paper.style.dim } : {}) },
    drawn: o.drawn || '',
  });
  dw.shop = true;
  dw.titleBlock = paper.titleBlock;
  if (paper.title) {
    const { custom, ...fields } = paper.title;
    for (const [k, v] of Object.entries(fields)) if (v && k !== 'title') dw.title[k] = v;
    if (custom) dw.title.custom = { ...custom };
  }
  if (o.project) dw.title.project = o.project;
  if (o.code) dw.title.code = o.code;
  if (o.drawn) dw.title.drawn = o.drawn;
  dw.title.date = dw.title.date || today();
  const n = tiles.length;
  const sheets = tiles.map((t, i) => {
    const sh = i === 0 ? dw.sheets[0] : newSheet(i + 1);
    const no = dwgNoAt(o.dwgNo || '', i, n);
    sh.name = no || (n > 1 ? `Sheet ${i + 1}` : 'Duct Plan');
    // the sheet's own fields: its drawing title and number (the job's are the drawing's: Title Block edits both)
    sh.title = { title: o.title || '', dwgNo: no };
    if (paper.notes?.length) sh.notes.push(...paper.notes.map((x) => ({ ...JSON.parse(JSON.stringify(x)), id: did('n') })));
    return sh;
  });
  dw.sheets = sheets;
  tiles.forEach((t, i) => {
    const v = {
      id: did('v'), type: 'plan', scale, at: planAt(area), label: o.label || 'DUCTWORK PLAN', showLabel: true, showScale: true,
      ...(bg !== 'sheet' ? { bg } : {}),
      ...(Array.isArray(o.groups) && o.groups.length !== BACK_ALL.length ? { bgGroups: o.groups.slice() } : {}),
    };
    if (t.box) { v.crop = t.box.map((x) => Math.round(x * 100) / 100); v.ref2 = [(v.crop[0] + v.crop[2]) / 2, (v.crop[1] + v.crop[3]) / 2]; }
    if (t.match.length) v.match = t.match.map((m) => ({ side: m.side, sheet: sheets[m.to].id }));
    sheets[i].views.push(v);
  });
  // (0.65.0) its pieces' numbers, 1, 2, 3... in air-flow order on each sheet, kept with it from now on
  const shop = w.engine.shopOfTakeoff();
  if (shop) { const nos = drawingNumbers(dw, shop.pieces); for (const sh of dw.sheets) if (nos[sh.id]) setSheetNumbers(sh, nos[sh.id], { fresh: true }); }
  doc.history.push('New shop drawing');
  if (!doc.data.drawings) doc.data.drawings = [];
  doc.data.drawings.push(dw);
  dw.open = true;
  doc.touch('New shop drawing');
  w.engine.invalidate({ keepStopped: true });
  await w.open(dw.id, 0);
  return dw;
}

// ------------------------------------------------------------------ the dialog
/** A small picture of the paper: its title strip's cells, and the first sheet's plan in its drawing area. */
function paperPicture(paper, area, tile, key, scale, whole) {
  const W = 230, k = Math.min(W / paper.w, 200 / paper.h), pw = paper.w * k, ph = paper.h * k;
  const S = (v) => f2(v * k);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${f2(pw + 2)}" height="${f2(ph + 2)}" viewBox="-1 -1 ${f2(pw + 2)} ${f2(ph + 2)}">`;
  s += `<rect x="0" y="0" width="${S(paper.w)}" height="${S(paper.h)}" fill="#fff" stroke="#555" stroke-width="1"/>`;
  s += `<rect x="${S(0.375)}" y="${S(0.375)}" width="${S(paper.w - 0.75)}" height="${S(paper.h - 0.75)}" fill="none" stroke="#999" stroke-width=".6"/>`;
  const tb = titleBlockRect(paper);
  const l = paper.titleBlock && checkLayout(paper.titleBlock);
  if (l) for (const c of cellRects(l, tb)) s += `<rect x="${S(c.rect.x)}" y="${S(c.rect.y)}" width="${S(c.rect.w)}" height="${S(c.rect.h)}" fill="#f1f3f5" stroke="#777" stroke-width=".5"/>`;
  else s += `<rect x="${S(tb.x)}" y="${S(tb.y)}" width="${S(tb.w)}" height="${S(tb.h)}" fill="#f1f3f5" stroke="#777" stroke-width=".5"/>`;
  if (key?.ext) {
    const box = tile?.box || whole;
    const at = planAt(area);
    const X = xform(at, [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], scale);
    const a = X.P([box[0], box[3]]), b = X.P([box[2], box[1]]);
    s += `<clipPath id="shop-clip"><rect x="${S(Math.max(area.x, a[0]))}" y="${S(Math.max(area.y, a[1]))}" width="${S(Math.min(area.x + area.w, b[0]) - Math.max(area.x, a[0]))}" height="${S(Math.min(area.y + area.h, b[1]) - Math.max(area.y, a[1]))}"/></clipPath><g clip-path="url(#shop-clip)">`;
    let d = '';
    for (const pl of key.polys) {
      for (let i = 0; i + 1 < pl.length; i += 2) { const q = X.P([pl[i], pl[i + 1]]); d += `${i ? 'L' : 'M'}${S(q[0])} ${S(q[1])}`; }
    }
    s += `<path d="${d}" fill="none" stroke="#1f7ac0" stroke-width=".7"/></g>`;
    // the plan's paper box, and where it runs off the drawing area (red): too big for the sheet at this scale
    const over = a[0] < area.x - 0.01 || a[1] < area.y - 0.01 || b[0] > area.x + area.w + 0.01 || b[1] > area.y + area.h + 0.01;
    s += `<rect x="${S(a[0])}" y="${S(a[1])}" width="${S(b[0] - a[0])}" height="${S(b[1] - a[1])}" fill="none" stroke="${over ? '#d9483b' : '#1f7ac0'}" stroke-dasharray="3 2" stroke-width=".8"/>`;
  }
  return `${s}</svg>`;
}

/** A small picture of the whole job cut into its sheets, each numbered. */
function jobPicture(key, tiles, numbers) {
  if (!key?.ext) return '';
  const all = tiles.map((t) => t.box).filter(Boolean);
  if (!all.length) return '';
  const E = [Math.min(...all.map((b) => b[0])), Math.min(...all.map((b) => b[1])), Math.max(...all.map((b) => b[2])), Math.max(...all.map((b) => b[3]))];
  const W = 230, H = 110, k = Math.min(W / (E[2] - E[0]), H / (E[3] - E[1]));
  const P = (x, y) => [(x - E[0]) * k, (E[3] - y) * k];
  const pw = (E[2] - E[0]) * k, ph = (E[3] - E[1]) * k;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${f2(pw + 2)}" height="${f2(ph + 2)}" viewBox="-1 -1 ${f2(pw + 2)} ${f2(ph + 2)}">`;
  let d = '';
  for (const pl of key.polys) for (let i = 0; i + 1 < pl.length; i += 2) { const q = P(pl[i], pl[i + 1]); d += `${i ? 'L' : 'M'}${f2(q[0])} ${f2(q[1])}`; }
  s += `<path d="${d}" fill="none" stroke="#1f7ac0" stroke-width=".6"/>`;
  tiles.forEach((t, i) => {
    if (!t.box) return;
    const a = P(t.box[0], t.box[3]), b = P(t.box[2], t.box[1]);
    s += `<rect x="${f2(a[0])}" y="${f2(a[1])}" width="${f2(b[0] - a[0])}" height="${f2(b[1] - a[1])}" fill="rgba(31,122,192,.06)" stroke="#444" stroke-width=".9"/>`;
    s += `<text x="${f2((a[0] + b[0]) / 2)}" y="${f2((a[1] + b[1]) / 2 + 4)}" font-size="11" font-family="Arial, Helvetica, sans-serif" font-weight="bold" text-anchor="middle" fill="#333">${numbers[i] || i + 1}</text>`;
  });
  return `${s}</svg>`;
}

/** New Shop Drawing: the dialog (see the header), then createShopDrawing. */
export async function newShopDrawingDialog(app) {
  const tk = app.doc.data.takeoff;
  if (!tk?.job) { toast('The design has no takeoff: open one in TAKEOFF (SHEETS > Open Takeoff), build it, then New Shop Drawing', 'info', 6000); return; }
  const P = planOf(app);
  const W = P && ws(app).engine.planWhole();
  if (!W) { toast('Nothing of the takeoff is built yet: build it in TAKEOFF (BUILD > Build All), then New Shop Drawing', 'info', 6000); return; }
  const { whole } = W;
  const boxes = itemBoxes(P.items);
  const inp = (v = '', ph = '') => h('input', { class: 'inp', value: v, placeholder: ph });
  const chk = (cb, label) => h('label', { class: 'chk-row' }, cb, h('span', null, label));
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const last = app.prefs.shopDrawing || {};
  const f = {
    sheet: h('select', { class: 'inp' }, Object.entries(SHOP_SHEETS).map(([k, s]) => h('option', { value: k }, s.label))),
    scale: h('select', { class: 'inp' }, SHOP_SCALES.map(([v, words]) => h('option', { value: String(v) }, words))),
    bg: h('select', { class: 'inp' },
      h('option', { value: 'sheet', disabled: !tk.sheet?.asset }, tk.sheet?.asset ? 'The takeoff\'s sheet (its duct left out)' : 'The takeoff\'s sheet (none is open)'),
      tk.backSheet?.asset ? h('option', { value: 'back' }, `The background sheet (${tk.backSheet.name})`) : null,
      h('option', { value: 'none' }, 'None')),
    split: h('select', { class: 'inp' }, h('option', { value: 'split' }, 'As many as the job takes at the scale'), h('option', { value: 'one' }, 'One sheet, the whole takeoff')),
    project: h('textarea', { class: 'inp', rows: 3, placeholder: 'OWNER\nJOB NAME\nCITY, STATE' }),
    title: inp(last.title || '', 'LEVEL 1 DUCTWORK'),
    code: inp('', 'Job number'),
    dwgNo: inp(last.dwgNo || 'SD-101', 'SD-101 (the next sheets count on)'),
    drawn: inp(last.drawn || '', 'Your initials'),
    label: inp(last.label || 'DUCTWORK PLAN', 'DUCTWORK PLAN'),
  };
  f.sheet.value = SHOP_SHEETS[last.sheet] ? last.sheet : 'bottom';
  f.scale.value = String(SHOP_SCALES.some(([v]) => Math.abs(v - last.scale) < 1e-9) ? last.scale : 1 / 48);
  f.bg.value = tk.backSheet?.asset && last.bg === 'back' ? 'back' : tk.sheet?.asset ? (last.bg === 'none' ? 'none' : 'sheet') : 'none';
  f.split.value = last.split === 'one' ? 'one' : 'split';
  // the takeoff's job number, when it has one
  f.code.value = tk.job?.number ? String(tk.job.number) : '';
  const groupBoxes = Object.fromEntries(BACK_GROUPS.map(([g]) => { const cb = h('input', { type: 'checkbox' }); cb.checked = !Array.isArray(last.groups) || last.groups.includes(g); return [g, cb]; }));
  const groupsEl = h('div', { class: 'dw-shop-groups' }, BACK_GROUPS.map(([g, words]) => h('span', { dataset: { group: g } }, chk(groupBoxes[g], words))));
  // your own drawing templates: their paper, title block and notes (the scale and the plan are this dialog's)
  let templates = [];
  try { templates = (await host.templatesList('drawing')).items || []; } catch { /* no library: the two shop sheets only */ }
  if (templates.length) f.sheet.append(h('optgroup', { label: 'Your drawing templates' }, templates.map((t) => h('option', { value: `tpl:${t.file}` }, t.name))));
  let tpl = null, fill = null;
  const fillWrap = h('div', { class: 'dw-new-fill' });
  const picSheet = h('div', { class: 'dw-shop-pic' });
  const picJob = h('div', { class: 'dw-shop-pic' });
  const cap1 = h('div', { class: 'dw-new-cap' });
  const cap2 = h('div', { class: 'dw-new-cap' });
  const showGroups = () => {
    const back = f.bg.value === 'back', none = f.bg.value === 'none';
    for (const el of groupsEl.children) el.style.display = ARCH_ONLY.has(el.dataset.group) && !back ? 'none' : '';
    groupsEl.closest('.drow')?.classList.toggle('ss-off', none);
    for (const cb of Object.values(groupBoxes)) cb.disabled = none;
  };
  const update = () => {
    const scale = +f.scale.value;
    const paper = paperOf(f.sheet.value, tpl?.data || null, {});
    const { area, tiles } = layoutOf(paper, whole, scale, boxes, f.split.value === 'split');
    const numbers = tiles.map((t, i) => dwgNoAt(f.dwgNo.value, i, tiles.length) || String(i + 1));
    const paperName = tpl ? `${sizeName(paper.size)} ${f2(paper.w)} x ${f2(paper.h)} (${tpl.name})` : `${sizeName(paper.size)} ${f2(paper.w)} x ${f2(paper.h)}`;
    const words = SHOP_SCALES.find(([v]) => Math.abs(v - scale) < 1e-9)?.[1] || formatScale(scale, 'arch');
    cap1.textContent = `SHEET 1 OF ${tiles.length} · ${paperName}`;
    picSheet.innerHTML = paperPicture(paper, area, tiles[0], P.key, scale, whole);
    const jw = whole[2] - whole[0], jh = whole[3] - whole[1];
    cap2.textContent = tiles.length > 1
      ? `THE JOB (${ftIn(jw)} x ${ftIn(jh)}) ON ${tiles.length} SHEETS AT ${words}: ${numbers[0]} TO ${numbers[numbers.length - 1]}`
      : `THE JOB (${ftIn(jw)} x ${ftIn(jh)}) ON ONE SHEET AT ${words}`;
    picJob.innerHTML = jobPicture(P.key, tiles.length > 1 ? tiles : [{ box: whole }], numbers);
  };
  f.sheet.onchange = async () => {
    const v = f.sheet.value;
    if (v.startsWith('tpl:')) {
      const file = v.slice(4);
      try { const t = await host.templatesRead('drawing', file); tpl = { file, name: templates.find((x) => x.file === file)?.name || file, data: t.data }; } catch (e) { toast(`The template could not be read: ${e.message || e}`, 'error', 6000); tpl = null; f.sheet.value = 'bottom'; }
    } else tpl = null;
    fill = tpl ? fillInBoxes(tpl.data, (k) => fieldDefault(tpl.data, k)) : null;
    fillWrap.replaceChildren(...(fill?.rows.length ? [h('div', { class: 'dw-new-cap' }, 'FILL IN (THE TEMPLATE ASKS FOR THESE)'), ...fill.rows] : []));
    update();
  };
  f.scale.onchange = update;
  f.split.onchange = update;
  f.dwgNo.oninput = update;
  f.bg.onchange = showGroups;
  const body = h('div', { class: 'dw-new' },
    h('div', { class: 'dw-new-cols' },
      h('div', null,
        row('Sheet', f.sheet), row('Scale', f.scale), row('Sheets', f.split),
        row('Background', f.bg), h('div', { class: 'drow' }, h('label', null, 'Show'), groupsEl),
        row('Job title', f.project), row('Drawing title', f.title), row('Job number', f.code), row('Drawing no.', f.dwgNo), row('Drawn by', f.drawn),
        row('Plan label', f.label), fillWrap,
        h('div', { class: 'dw-tip' }, 'Each sheet is the takeoff in plan, double-line to scale, over the plan\'s own walls, doors, grids and room names (the engineer\'s duct, tags and notes left out). An edit in TAKEOFF draws the sheets again. Edit View crops a sheet or changes its background; Title Block fills in the strip.')),
      h('div', null, cap1, picSheet, cap2, picJob)));
  showGroups();
  update();
  return new Promise((resolve) => {
    modal({
      title: 'NEW SHOP DRAWING', key: 'modal:NEW SHOP DRAWING', body, width: 800,
      buttons: [
        { label: 'OK', primary: true, action: async () => {
          const groups = BACK_GROUPS.map(([g]) => g).filter((g) => groupBoxes[g].checked);
          const o = {
            sheet: tpl ? null : f.sheet.value, template: tpl?.data || null, values: fill?.values() || {}, scale: +f.scale.value, bg: f.bg.value,
            groups, split: f.split.value === 'split', project: f.project.value.trim(), title: f.title.value.trim(), code: f.code.value.trim(),
            dwgNo: f.dwgNo.value.trim(), drawn: f.drawn.value.trim(), label: f.label.value.trim() || 'DUCTWORK PLAN',
          };
          app.prefs.shopDrawing = { sheet: tpl ? last.sheet : o.sheet, scale: o.scale, bg: o.bg, groups, split: o.split ? 'split' : 'one', title: o.title, dwgNo: o.dwgNo, drawn: o.drawn, label: o.label };
          app.savePrefs?.();
          try {
            const dw = await createShopDrawing(app, o);
            toast(`${dw.sheets.length === 1 ? 'The shop drawing' : `The shop drawing's ${dw.sheets.length} sheets`} at ${SHOP_SCALES.find(([v]) => Math.abs(v - o.scale) < 1e-9)?.[1] || ''}: Title Block fills in the strip`, 'ok', 5000);
          } catch (e) { console.error(e); toast(`New shop drawing: ${e.message || e}`, 'error', 6000); }
          resolve();
        } },
        { label: 'Cancel', action: () => resolve() },
      ],
      onClose: () => resolve(),
    });
  });
}

// ------------------------------------------------------------------ a duct plan on any sheet
/** Duct Plan View: the takeoff in plan on the open sheet, placed with a click (the whole takeoff; crop it after). */
export async function planViewCmd(app, placeTool) {
  const w = ws(app);
  const P = planOf(app);
  if (!P) { toast('The design has no takeoff: open one in TAKEOFF first', 'info', 5000); return; }
  const W = w.engine.planWhole();
  if (!W) { toast('Nothing of the takeoff is built yet: build it in TAKEOFF (BUILD > Build All)', 'info', 5000); return; }
  const dw = w.drawing, sh = w.sheet;
  const view = planViewRecord({ dw, sheet: sh, whole: W.whole, hasSheet: !!app.doc.data.takeoff?.sheet?.asset });
  const scale = view.scale;
  const data = await w.engine.compute(dw, sh, view);
  if (data?.error) { toast(data.error, 'warn', 5000); return; }
  placeTool(app, {
    id: 'dv.plan', hint: 'Click where the duct plan goes (Edit View crops it, sets its scale and background)',
    get: (q) => ({ view, data, at: q, scale }),
    commit: async (cur, q) => {
      placePlanView(view, q, data.center);
      await w.edit('Duct plan view', (d, s) => { s.views.push(view); });
    },
  });
}

// ------------------------------------------------------------------ crop
/** The plan view a crop is for: the one picked, else the sheet's only one. */
function pickedPlan(w, id = null) {
  const sh = w.sheet;
  if (!sh) return null;
  if (id) { const v = sh.views.find((x) => x.id === id); return v?.type === 'plan' ? v : null; }
  const sel = sh.views.filter((v) => v.type === 'plan' && w.sel.has(v.id));
  if (sel.length === 1) return sel[0];
  const all = sh.views.filter((v) => v.type === 'plan');
  return all.length === 1 ? all[0] : null;
}

/**
 * Crop Duct Plan: drag a window over a duct plan; it then shows what is inside the window (the plan stays where it is on
 * the paper). args.view: the plan's id.
 */
export function cropTool(app, args) {
  const w = ws(app);
  const v = pickedPlan(w, args?.view || null);
  if (!v) { toast(w.sheet?.views.some((x) => x.type === 'plan') ? 'Pick the duct plan to crop first (click it where there is no duct), then Crop Duct Plan' : 'This sheet has no duct plan: DRAWING > CREATE > Duct Plan View', 'info', 5000); return; }
  let q0 = null, q1 = null;
  const tool = {
    id: 'dw.crop', hint: 'Drag a window round the part of the duct plan this view shows (Esc: cancel)',
    down: (q) => { q0 = q; q1 = q; },
    move: (q) => { if (q0) q1 = q; },
    up: async (q) => {
      if (!q0) return;
      q1 = q;
      const a = q0, b = q1;
      q0 = null;
      if (Math.abs(a[0] - b[0]) < 0.2 || Math.abs(a[1] - b[1]) < 0.2) { toast('Drag a window (bigger than a fifth of an inch)', 'info', 2500); return; }
      const X = w.xfs.get(v.id);
      if (!X) { w.endTool(); return; }
      const rec = cropOfWindow(X, a, b);
      w.endTool();
      await w.edit('Crop duct plan', () => { applyCrop(v, rec); });
    },
    overlay: () => {
      if (!q0 || !q1) return '';
      const x = Math.min(q0[0], q1[0]), y = Math.min(q0[1], q1[1]);
      return `<rect x="${x}" y="${y}" width="${Math.abs(q1[0] - q0[0])}" height="${Math.abs(q1[1] - q0[1])}" fill="rgba(240,138,36,.08)" stroke="#f08a24" stroke-width="0.02" stroke-dasharray="0.12 0.08"/>`;
    },
    cancel: () => { q0 = null; },
  };
  w.startTool(tool);
}

/** Show the Whole Takeoff: a cropped duct plan shows all of it again (centred where it was). */
export async function uncropPlan(app, args) {
  const w = ws(app);
  const v = pickedPlan(w, args?.view || null);
  if (!v?.crop) return;
  await w.edit('Show the whole takeoff', () => { clearCrop(v); });
}

// ------------------------------------------------------------------ Detail Level (0.82.0, update E2)
/** The duct plans a Detail Level command sets: args.view's, else the ones picked, else every duct plan on this sheet. */
export function detailPlans(w, id = null) {
  const sh = w?.sheet;
  if (!sh) return [];
  const plans = sh.views.filter((v) => v.type === 'plan');
  if (id) return plans.filter((v) => v.id === id);
  const sel = plans.filter((v) => w.sel?.has(v.id));
  return sel.length ? sel : plans;
}

/** Detail Level on the duct plans (detailPlans): 'coarse' single line, 'medium' double line, 'fine' with the liner. */
export async function setDetailLevel(app, level, args = null) {
  const w = ws(app);
  const L = DETAIL_LEVELS.find((x) => x.value === level);
  if (!w?.sheet || !L) return;
  const views = detailPlans(w, args?.view || null);
  if (!views.length) { toast('This sheet has no duct plan: DRAWING > CREATE > Duct Plan View', 'info', 4000); return; }
  const what = views.length === 1 ? (views[0].label || 'The duct plan') : `${views.length} duct plans`;
  if (views.every((v) => detailOf(v) === level)) { toast(`${what}: ${L.label} already`, 'info', 2200); return; }
  await w.edit(`Detail Level: ${L.label}`, () => { for (const v of views) { if (level === 'medium') delete v.detailLevel; else v.detailLevel = level; } });
  toast(`${what}: ${L.label} (${L.words.toLowerCase()})`, 'ok', 2500);
}

// ------------------------------------------------------------------ Hangers on the duct plans (0.91.0)
/**
 * Hangers on the duct plans (detailPlans: args.view's, else the ones picked, else every one on this sheet): 'on', 'lengths'
 * (with each one's rod length) or 'off'; args.to sets it, none turns them on (or off when every plan shows them).
 */
export async function setPlanHangers(app, args = null) {
  const w = ws(app);
  if (!w?.sheet) return;
  if (!app.doc.data.takeoff?.job?.hangers) { toast('Lay out the hangers first: DUCT > HANGERS > Lay Out Hangers (or TAKEOFF > MODIFY)', 'info', 4500); return; }
  const views = detailPlans(w, args?.view || null);
  if (!views.length) { toast('This sheet has no duct plan: DRAWING > CREATE > Duct Plan View', 'info', 4000); return; }
  const on = (v) => v.hangers === 'on' || v.hangers === 'lengths';
  const to = args?.to || (views.every(on) ? 'off' : 'on');
  const what = views.length === 1 ? (views[0].label || 'The duct plan') : `${views.length} duct plans`;
  await w.edit(to === 'off' ? 'Hide Hangers' : 'Show Hangers', () => { for (const v of views) applyPlanEdit(v, { hangers: to }); });
  toast(`${what}: hangers ${to === 'off' ? 'not shown' : to === 'lengths' ? 'shown with their rod lengths' : 'shown'}`, 'ok', 2500);
}

// ------------------------------------------------------------------ Edit View for a duct plan
/**
 * The rows Edit View has for a duct plan: background, what of it shows, the area it shows, its match lines; and how OK
 * applies them. close() closes Edit View (Crop… and Whole Takeoff go on from there).
 */
export function planEditRows(app, v, { close = () => {} } = {}) {
  const tk = app.doc.data.takeoff || {};
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const chk = (cb, label) => h('label', { class: 'chk-row' }, cb, h('span', null, label));
  const bg = h('select', { class: 'inp' },
    h('option', { value: 'sheet', disabled: !tk.sheet?.asset }, tk.sheet?.asset ? 'The takeoff\'s sheet (its duct left out)' : 'The takeoff\'s sheet (none is open)'),
    h('option', { value: 'back', disabled: !tk.backSheet?.asset }, tk.backSheet?.asset ? `The background sheet (${tk.backSheet.name})` : 'The background sheet (TAKEOFF: SHEETS > Open Background Sheet)'),
    h('option', { value: 'none' }, 'None'));
  bg.value = v.bg === 'none' ? 'none' : v.bg === 'back' ? 'back' : 'sheet';
  const on = new Set(Array.isArray(v.bgGroups) ? v.bgGroups : BACK_ALL);
  const boxes = Object.fromEntries(BACK_GROUPS.map(([g]) => { const cb = h('input', { type: 'checkbox' }); cb.checked = on.has(g); return [g, cb]; }));
  const groupsEl = h('div', { class: 'dw-shop-groups' }, BACK_GROUPS.map(([g, words]) => h('span', { dataset: { group: g } }, chk(boxes[g], words))));
  const showRow = row('Show', groupsEl);
  const sync = () => {
    for (const el of groupsEl.children) el.style.display = ARCH_ONLY.has(el.dataset.group) && bg.value !== 'back' ? 'none' : '';
    showRow.classList.toggle('ss-off', bg.value === 'none');
    for (const cb of Object.values(boxes)) cb.disabled = bg.value === 'none';
  };
  bg.onchange = sync;
  sync();
  const c = v.crop;
  const areaWords = c ? `Cropped: ${ftIn(c[2] - c[0])} x ${ftIn(c[3] - c[1])} of the job` : 'The whole takeoff';
  const crop = h('button', { class: 'btn small', onclick: () => { close(); app.runCommand('dw.crop', { view: v.id }); } }, iconEl('dw-crop'), 'Crop…');
  const whole = h('button', { class: 'btn small', disabled: !c, onclick: () => { close(); app.runCommand('dw.uncrop', { view: v.id }); } }, 'Whole Takeoff');
  // (0.82.0, update E2) Detail Level: the duct single line, double line, or double line with a lined duct's liner
  const det = h('select', { class: 'inp' }, DETAIL_LEVELS.map((L) => h('option', { value: L.value }, `${L.label} (${L.words.toLowerCase()})`)));
  det.value = detailOf(v);
  const rows = [row('Detail Level', det), row('Background', bg), showRow, row('Shows', h('div', { class: 'dw-inline' }, h('span', { class: 'dw-sub' }, areaWords), crop, whole))];
  if (Array.isArray(v.match) && v.match.length) {
    const ml = h('input', { type: 'checkbox' }); ml.checked = v.matchOff !== true;
    rows.push(row('Match lines', chk(ml, `Where the plan goes on (${v.match.length})`)));
    rows.ml = ml;
  }
  // (0.65.0) its duct labels: on, and how many a person hid (Delete on a label)
  const lb = h('input', { type: 'checkbox' }); lb.checked = v.labels !== false;
  const hidden = Object.values(v.plabels || {}).filter((o) => o?.hide).length;
  const unhide = h('input', { type: 'checkbox' });
  const lbRow = h('div', { class: 'dw-inline' }, chk(lb, 'Piece numbers, lengths, sizes, heights, fittings, devices'), ...(hidden ? [chk(unhide, `Show the ${hidden} hidden`)] : []));
  rows.push(row('Labels', lbRow));
  // (0.91.0) its hangers (TAKEOFF > MODIFY > Lay Out Hangers): not shown, shown, or shown with their rod lengths
  const laid = !!tk.job?.hangers;
  const hg = h('select', { class: 'inp', disabled: !laid },
    h('option', { value: 'off' }, laid ? 'Not shown' : 'Not shown (TAKEOFF > MODIFY > Lay Out Hangers first)'),
    h('option', { value: 'on' }, 'Shown: a trapeze across its duct, its rods'),
    h('option', { value: 'lengths' }, 'Shown, with each one\'s rod length'));
  hg.value = v.hangers === 'on' || v.hangers === 'lengths' ? v.hangers : 'off';
  rows.push(row('Hangers', hg));
  return {
    rows,
    apply: () => {
      applyPlanEdit(v, {
        detail: det.value, bg: bg.value, groups: BACK_GROUPS.map(([x]) => x).filter((x) => boxes[x].checked),
        matchLines: rows.ml ? rows.ml.checked : undefined, labels: lb.checked, unhide: unhide.checked,
        ...(laid || v.hangers ? { hangers: hg.value } : {}),
      });
    },
  };
}
