// Drawing templates in the DRAWING workspace (0.35.0): Title Block Layout (design your own title block - click a cell,
// say what it shows, split it, add columns), Save as Drawing Template, and Drawing Templates (the library). New
// Drawing from Design picks one (commands.js). The data is drawtemplate.js; the layout titleblock.js.
import { h, modal, toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import { templateLibrary, saveTemplate, svgPreview } from '../ui/templatelib.js';
import { titleBlockLayout, renderSheetSVG, esc } from './render.js';
import { STANDARD, FIELD_NAMES, LIMITS, BLOCKS, TRADES, checkLayout, cellRects, cellAt, cellLabel, splitAcross, splitDown, addColumn, removeCell, setCell, customFields } from './titleblock.js';
import { templateFromDrawing, applyTemplate, templateFields } from './drawtemplate.js';
import { SHEET_SIZES, sheetHeading } from './model.js';

const KIND = 'drawing';
/** What a shop strip's block is (0.64.0), said under the cell's settings. */
const BLOCK_HINTS = {
  trades: 'The record of trade coordination: a row for each trade (one a line under Words) with its company, date and signature. The sheet metal row takes your company name.',
  notes: 'Drawing notes, ruled: typed in Title Block (each sheet of a shop drawing its own).',
  revisions: 'The revisions table (no., date, description, by): typed in Title Block, one revision a line: 1 | 11/03/26 | ISSUED FOR REVIEW | JD.',
  keyplan: 'The key plan: the whole job\'s duct with every sheet\'s area outlined and this sheet\'s hatched (on a sheet with a duct plan).',
  disclaimer: 'DRAWING DISCLAIMER over your own words (under Words), wrapped to the cell.',
};
const SIZES = [['0.09', 'Small'], ['0.12', 'Normal'], ['0.16', 'Large'], ['0.22', 'Big']];
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Sample values the designer shows in the cells (the field's own name where nothing is filled in yet). */
function sampleTitle(app, layout) {
  const custom = {};
  for (const f of customFields(layout)) custom[f] = `[${f}]`;
  return {
    project: 'JOB 1042', title: 'FAN SKID', approved: 'Approved by', checked: 'Checked by', drawn: 'Drawn by', date: '10/23/2026',
    size: 'B', code: 'Code', dwgNo: '1042-01', rev: 'A', scale: '1:12', weight: '', sheet: '1/1', custom,
    company: app.prefs.drawingCompany || 'Company name', logo: app.prefs.drawingLogo || '',
    // (0.64.0) a shop strip's blocks, with something in them
    notes: '1. A DRAWING NOTE, TYPED IN TITLE BLOCK.', revisions: '1 | 10/23/26 | ISSUED FOR REVIEW | JD',
  };
}

/** The block as SVG (inches, origin 0,0), the chosen cell outlined. */
function blockSVG(layout, t, sel) {
  const tb = { x: 0, y: 0, w: layout.w, h: layout.h };
  let s = '';
  for (const it of titleBlockLayout(tb, t, layout)) {
    const r = it.rect;
    if (it.kind === 'cell') {
      s += `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="#fff" stroke="#222" stroke-width="0.008"/>`;
      it.texts.forEach((tx, i) => { s += `<text x="${tx.x}" y="${tx.y}" font-size="${tx.size}" font-family="Arial, sans-serif"${tx.anchor === 'middle' ? ' text-anchor="middle"' : ''} fill="${i ? '#111' : '#555'}">${esc(tx.text)}</text>`; });
    } else if (it.kind === 'grid') {
      // (0.64.0) a shop strip's block drawn whole: trade coordination, notes, revisions, key plan, disclaimer
      s += `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="#fff" stroke="#222" stroke-width="0.008"/>`;
      for (const l of it.lines) s += `<line x1="${l[0]}" y1="${l[1]}" x2="${l[2]}" y2="${l[3]}" stroke="#222" stroke-width="0.006"/>`;
      for (const l of it.bold || []) s += `<line x1="${l[0]}" y1="${l[1]}" x2="${l[2]}" y2="${l[3]}" stroke="#222" stroke-width="0.014"/>`;
      for (const pl of it.polys || []) s += `<polyline points="${pl.join(' ')}" fill="none" stroke="#222" stroke-width="0.003"/>`;
      for (const tx of it.texts) s += `<text x="${tx.x}" y="${tx.y}" font-size="${tx.size}" font-family="Arial, sans-serif"${tx.anchor === 'middle' ? ' text-anchor="middle"' : ''}${tx.bold ? ' font-weight="bold"' : ''}${tx.angle ? ` transform="rotate(${tx.angle} ${tx.x} ${tx.y})"` : ''} fill="#111">${esc(tx.text)}</text>`;
    } else if (it.kind === 'logocell') {
      s += `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="#fff" stroke="#222" stroke-width="0.008"/>`;
      if (!t.logo) s += `<text x="${r.x + r.w / 2}" y="${r.y + r.h / 2}" font-size="0.11" text-anchor="middle" font-family="Arial, sans-serif" fill="#9aa3ad">LOGO</text>`;
    } else if (it.kind === 'logo') {
      s += `<image href="${esc(it.href)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" preserveAspectRatio="xMidYMid meet"/>`;
    } else if (it.kind === 'company') {
      s += `<text x="${it.text.x}" y="${it.text.y}" font-size="${it.text.size}" text-anchor="middle" font-family="Arial, sans-serif" fill="#111">${esc(it.text.text)}</text>`;
    } else if (it.kind === 'outline') {
      s += `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="none" stroke="#111" stroke-width="0.014"/>`;
    }
  }
  const hit = sel && cellRects(layout, tb).find((c) => c.path.join() === sel.join());
  if (hit) {
    const r = hit.rect;
    s += `<rect class="tbd-sel" x="${r.x + 0.01}" y="${r.y + 0.01}" width="${Math.max(0, r.w - 0.02)}" height="${Math.max(0, r.h - 0.02)}" fill="rgba(31,122,192,.12)" stroke="#1f7ac0" stroke-width="0.025"/>`;
  }
  const pad = 0.05;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${layout.w + 2 * pad} ${layout.h + 2 * pad}" preserveAspectRatio="xMidYMid meet">${s}</svg>`;
}

/**
 * Title Block Layout: the designer. Resolves the new layout, null for the standard block, or undefined (cancelled).
 * `start` is the layout to start from (null: the standard one).
 */
export function titleBlockDesigner(app, start, { title = 'TITLE BLOCK LAYOUT' } = {}) {
  return new Promise((resolve) => {
    let L = checkLayout(start) || checkLayout(STANDARD);
    let sel = [0, 0, 0];
    let standard = !start;
    let out;
    const stage = h('div', { class: 'tbd-stage', title: 'Click a cell to change it' });
    const f = {
      shows: h('select', { class: 'inp' }, Object.entries(FIELD_NAMES).map(([k, v]) => h('option', { value: k }, v))),
      name: h('input', { class: 'inp', placeholder: 'PO NUMBER', maxlength: 40 }),
      text: h('input', { class: 'inp', placeholder: 'Words printed in the cell', maxlength: 200 }),
      // (0.64.0) a shop strip's own words: the trades a record of trade coordination lists, a disclaimer's words
      words: h('textarea', { class: 'inp', rows: 3, maxlength: 1200 }),
      align: h('select', { class: 'inp' }, h('option', { value: '' }, 'Left'), h('option', { value: 'center' }, 'Centred')),
      label: h('input', { class: 'inp', maxlength: 40 }),
      size: h('select', { class: 'inp' }),
      cw: h('input', { class: 'inp', type: 'number', step: '0.05', min: '0.1' }),
      rh: h('input', { class: 'inp', type: 'number', step: '0.05', min: '0.1' }),
      colw: h('input', { class: 'inp', type: 'number', step: '0.05', min: '0.1' }),
      bw: h('input', { class: 'inp', type: 'number', step: '0.1', min: String(LIMITS.minW), max: String(LIMITS.maxW) }),
      bh: h('input', { class: 'inp', type: 'number', step: '0.05', min: String(LIMITS.minH), max: String(LIMITS.maxH) }),
    };
    const row = (label, el, cls = '') => h('div', { class: `drow ${cls}`.trim() }, h('label', null, label), el);
    const nameRow = row('Field name', f.name), textRow = row('Words', f.text), wordsRow = row('Words', f.words), alignRow = row('Value', f.align);
    const hint = h('div', { class: 'dw-tip' });
    const rect = () => ({ x: 0, y: 0, w: L.w, h: L.h });
    const cur = () => L.cols[sel[0]]?.rows[sel[1]]?.cells[sel[2]];
    const draw = () => {
      if (!cur()) sel = [0, 0, 0];
      stage.innerHTML = blockSVG(L, sampleTitle(app, L), sel);
      const c = cur();
      const cr = cellRects(L, rect()).find((x) => x.path.join() === sel.join())?.rect;
      f.shows.value = c.field;
      f.name.value = c.name || '';
      f.text.value = c.text || '';
      f.words.value = c.text || '';
      f.words.placeholder = c.field === 'trades' ? `One trade a line (none: ${TRADES.join(', ')})` : 'Your own words (none: a line saying to write them here)';
      f.align.value = c.align === 'center' ? 'center' : '';
      f.label.value = c.label ?? '';
      f.label.placeholder = cellLabel({ ...c, label: undefined }) || '(none)';
      const sizes = SIZES.some(([v]) => Number(v) === c.size) ? SIZES : [...SIZES, [String(c.size), `${c.size}"`]];
      f.size.replaceChildren(...sizes.map(([v, l]) => h('option', { value: v }, `${l} (${Number(v).toFixed(2)}")`)));
      f.size.value = String(sizes.find(([v]) => Number(v) === c.size)[0]);
      f.cw.value = r3(cr.w); f.rh.value = r3(cr.h);
      const colW = (L.w * L.cols[sel[0]].w) / L.cols.reduce((s, x) => s + x.w, 0);
      f.colw.value = r3(colW);
      f.cw.disabled = L.cols[sel[0]].rows[sel[1]].cells.length < 2;
      f.rh.disabled = L.cols[sel[0]].rows.length < 2;
      f.colw.disabled = L.cols.length < 2;
      f.bw.value = r3(L.w); f.bh.value = r3(L.h);
      nameRow.style.display = c.field === 'custom' ? '' : 'none';
      textRow.style.display = c.field === 'text' ? '' : 'none';
      wordsRow.style.display = c.field === 'trades' || c.field === 'disclaimer' ? '' : 'none';
      alignRow.style.display = BLOCKS.has(c.field) || c.field === 'logo' ? 'none' : '';
      hint.textContent = c.field === 'custom'
        ? `A field of your own: its value is typed in Title Block (and asked for when a drawing is made from a template with it).`
        : c.field === 'logo' ? 'The logo (Title Block > Load logo) with the company name under it.'
          : BLOCK_HINTS[c.field] || 'Click a cell to change it. Split it to make room for more; widths and heights are in inches on the sheet.';
    };
    const change = (ch) => { L = setCell(L, sel, ch, rect()); standard = false; draw(); };
    stage.addEventListener('click', (e) => {
      const svg = stage.querySelector('svg');
      const b = svg?.getBoundingClientRect();
      if (!b?.width) return;
      // the viewBox is the block plus 0.05" round it, kept in proportion (meet)
      const vw = L.w + 0.1, vh = L.h + 0.1;
      const s = Math.min(b.width / vw, b.height / vh);
      const x = (e.clientX - b.left - (b.width - vw * s) / 2) / s - 0.05;
      const y = (e.clientY - b.top - (b.height - vh * s) / 2) / s - 0.05;
      const p = cellAt(L, rect(), x, y);
      if (p) { sel = p; draw(); }
    });
    f.shows.onchange = () => change({ field: f.shows.value, ...(f.shows.value === 'custom' && !cur().name ? { name: 'FIELD' } : {}) });
    f.name.onchange = () => change({ name: f.name.value.trim().toUpperCase() || 'FIELD' });
    f.text.onchange = () => change({ text: f.text.value });
    f.words.onchange = () => change({ text: f.words.value.replace(/\s+$/, '') || undefined });
    f.align.onchange = () => change({ align: f.align.value || undefined });
    f.label.onchange = () => change(f.label.value === '' ? { label: undefined } : { label: f.label.value.toUpperCase() });
    f.size.onchange = () => change({ size: Number(f.size.value) });
    f.cw.onchange = () => change({ w: Number(f.cw.value) });
    f.rh.onchange = () => change({ rowH: Number(f.rh.value) });
    f.colw.onchange = () => change({ colW: Number(f.colw.value) });
    const resize = () => { L = checkLayout({ ...L, w: Number(f.bw.value) || L.w, h: Number(f.bh.value) || L.h }); standard = false; draw(); };
    f.bw.onchange = resize; f.bh.onchange = resize;
    const op = (label, fn, tip) => h('button', { class: 'btn small', title: tip, onclick: () => { const n = fn(L, sel); if (n === L) { toast('There is no room for more there', 'info'); return; } L = n; standard = false; draw(); } }, label);
    const tools = h('div', { class: 'tbd-tools' },
      op('Split Across', (l, p) => { const n = splitAcross(l, p); if (n !== l) sel = [p[0], p[1], p[2] + 1]; return n; }, 'Two cells side by side'),
      op('Split Down', (l, p) => { const n = splitDown(l, p); if (n !== l) sel = [p[0], p[1] + 1, 0]; return n; }, 'A new row under this one'),
      op('Column Left', (l, p) => { const n = addColumn(l, p, 'left'); if (n !== l) sel = [p[0], 0, 0]; return n; }),
      op('Column Right', (l, p) => { const n = addColumn(l, p, 'right'); if (n !== l) sel = [p[0] + 1, 0, 0]; return n; }),
      op('Delete Cell', (l, p) => { const n = removeCell(l, p); if (n !== l) sel = [0, 0, 0]; return n; }),
      h('button', { class: 'btn small', title: 'Back to the standard title block', onclick: () => { L = checkLayout(STANDARD); sel = [0, 0, 0]; standard = true; draw(); } }, 'Standard'));
    const cols = h('div', { class: 'tbd-cols' },
      h('div', null, h('div', { class: 'tbd-cap' }, 'THE CELL'), row('Shows', f.shows), nameRow, textRow, wordsRow, row('Caption', f.label), row('Text size', f.size), alignRow),
      h('div', null, h('div', { class: 'tbd-cap' }, 'SIZES (INCHES)'), row('Cell width', f.cw), row('Row height', f.rh), row('Column width', f.colw), row('Block', h('div', { class: 'dw-inline' }, f.bw, h('span', null, '×'), f.bh))));
    // (0.64.0) a strip down a sheet's side - taller than wide - stands beside the settings, as tall as they are
    const tall = L.h > L.w;
    const body = tall
      ? h('div', { class: 'tbd tall' }, stage, h('div', { class: 'tbd-side' }, tools, cols, hint))
      : h('div', { class: 'tbd' }, stage, tools, cols, hint);
    modal({
      title, width: 820, body,
      buttons: [
        { label: 'OK', primary: true, action: () => { out = standard ? null : checkLayout(L); } },
        { label: 'Cancel' },
      ],
      onClose: () => resolve(out),
    });
    draw();
  });
}

const wsOf = (app) => app.drawingWs;

/** Title Block Layout (the open drawing's own title block). */
export async function titleBlockLayoutCmd(app) {
  const w = wsOf(app);
  const dw = w?.drawing;
  if (!dw) return;
  const L = await titleBlockDesigner(app, dw.titleBlock || null);
  if (L === undefined) return;
  await w.edit('Title block layout', (d) => { if (L) d.titleBlock = L; else delete d.titleBlock; }, { recompute: false });
}

/** A picture of a template: an empty sheet with its title block, heading and notes. */
async function previewOf(app, data) {
  const a = applyTemplate(data, { Project: 'PROJECT', Title: 'TITLE' });
  const svg = renderSheetSVG({
    w: a.w, h: a.h, heading: a.heading ?? '', titleBlock: a.titleBlock,
    title: { ...a.title, size: a.size, sheet: '1/1', company: a.title.company ?? app.prefs.drawingCompany ?? '', logo: a.title.logo ?? app.prefs.drawingLogo ?? '' },
    views: [], marks: [], dims: [], balloons: [], tables: [],
    notes: a.notes.map((n) => ({ id: n.id, x: n.at[0], y: n.at[1], text: n.text, color: n.color || '#000', size: n.size || 0.125, align: n.align || 'start' })),
  }, { forPrint: true });
  return svgPreview(svg, 240);
}

/** Save as Drawing Template: the open drawing's sheet, Document Settings, title block and notes. */
export async function saveDrawingTemplateCmd(app) {
  const w = wsOf(app);
  const dw = w?.drawing;
  if (!dw) return;
  const sh = w.sheet;
  const name = h('input', { class: 'inp', value: `${SHEET_SIZES[dw.size]?.label.split(' (')[0] || 'Sheet'} ${dw.titleBlock ? 'custom' : 'standard'}`, maxlength: 100 });
  const about = h('textarea', { class: 'inp', rows: 2, placeholder: 'What it is for (shows under its name)' });
  const freeNotes = (sh?.notes || []).filter((n) => !n.view && !n.leader);
  const cb = (label, on) => { const i = h('input', { type: 'checkbox' }); i.checked = on; return { i, el: h('label', { class: 'chk-row' }, i, h('span', null, label)) }; };
  const notes = cb(`Keep this sheet's own text (${freeNotes.length} note${freeNotes.length === 1 ? '' : 's'}: general notes and the like)`, freeNotes.length > 0);
  notes.i.disabled = !freeNotes.length;
  const brand = cb('Put the logo and company name in the template (else each drawing uses yours from Title Block)', false);
  const heading = h('input', { class: 'inp', placeholder: 'Blank: PROJECT + TITLE (or e.g. [Project] - [Title] SHOP DRAWING)' });
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const t = { ...(dw.title || {}), ...(sh?.title || {}) };
  const kept = ['drawn', 'checked', 'approved', 'code', 'rev'].filter((k) => (t[k] || '').trim()).map((k) => `${k[0].toUpperCase()}${k.slice(1)} "${t[k]}"`);
  const body = h('div', { class: 'dw-edit' },
    row('Name', name), row('Description', about), row('Heading', heading), notes.el, brand.el,
    h('div', { class: 'dw-tip' }, `Saved with it: ${SHEET_SIZES[dw.size]?.label || dw.size}, the Document Settings, the ${dw.titleBlock ? 'title block layout of your own' : 'standard title block'}, the views this sheet starts with${kept.length ? `, and ${kept.join(', ')}` : ''}. Project, Title and Dwg No are typed for each drawing. Write [Customer] or any [Word] in a note to have it asked for each time.`));
  let ok = false;
  await new Promise((resolve) => modal({
    title: 'SAVE AS DRAWING TEMPLATE', width: 560, body,
    buttons: [{ label: 'Save Template', primary: true, action: () => { if (!name.value.trim()) { toast('Give the template a name', 'info'); return false; } ok = true; } }, { label: 'Cancel' }],
    onClose: resolve,
  }));
  if (!ok) return null;
  try {
    const data = templateFromDrawing(dw, sh, { notes: notes.i.checked, heading: heading.value.trim(), brand: brand.i.checked ? { company: app.prefs.drawingCompany || '', logo: app.prefs.drawingLogo || '' } : null });
    const file = await saveTemplate({ kind: KIND, name: name.value, description: about.value.trim(), program: 'AlmostCAD', preview: await previewOf(app, data), data });
    if (file) toast(`Drawing template "${name.value.trim()}" saved: New Drawing from Design offers it`, 'info', 5000);
    return file;
  } catch (e) {
    console.error(e);
    toast(`The template was not saved: ${e.message || e}`, 'error', 6000);
    return null;
  }
}

/** Drawing Templates: the library (rename, delete, bring one in...); New Template makes one from the open drawing. */
export function drawingTemplatesCmd(app, mode = 'manage') {
  return templateLibrary(KIND, mode, {
    title: mode === 'pick' ? 'PICK A DRAWING TEMPLATE' : 'DRAWING TEMPLATES',
    okLabel: 'Use Template',
    emptyText: 'No drawing templates yet. Open a drawing, set it up the way you want (Title Block, Title Block Layout, Document Settings, general notes), then SHEET > Save as Drawing Template.',
    extraTools: [{ label: 'Edit Title Block Layout…', needs: true, run: async (close, picked) => {
      const t = await host.templatesRead(KIND, picked.file);
      const L = await titleBlockDesigner(app, t.data?.titleBlock || null, { title: `TITLE BLOCK LAYOUT: ${picked.name.toUpperCase()}` });
      if (L === undefined) return;
      const data = { ...t.data, titleBlock: L };
      await host.templatesSave({ ...t, data, preview: await previewOf(app, data), modified: new Date().toISOString() }, { file: picked.file, overwrite: true });
    } }],
  });
}

/** The fill-in boxes a template asks for in New Drawing: { el, values() }. */
export function fillInBoxes(data, defaults) {
  const fields = templateFields(data);
  const boxes = Object.fromEntries(fields.map((f) => [f, h('input', { class: 'inp', value: defaults(f) })]));
  return {
    fields,
    rows: fields.map((f) => h('div', { class: 'drow' }, h('label', null, f), boxes[f])),
    values: () => Object.fromEntries(fields.map((f) => [f, boxes[f].value.trim()])),
  };
}

export { applyTemplate, sheetHeading };
