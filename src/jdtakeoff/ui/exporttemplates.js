// Export templates in AlmostTakeoff (0.35.0): Export Layouts (make, change and keep your own CSV layouts: your top
// lines, the sections and columns you want in your order, named your way) and Export CSV with one of them. The layout
// is engine/exportlayout.js; the files are the suite's template library (kind 'takeoff': Documents\AlmostCAD\Templates\
// Takeoff Exports on the desktop, the browser's store on the web) through the host's templates* calls.
import { h, dialog, row, alertBox, confirmBox, promptBox, toast } from '@jdpdf/ui/dom.js';
import { makeTemplate, checkTemplate } from '../../io/templates.js';
import { SECTION_NAMES, standardLayout, checkLayout, layoutFields, layoutCsv, fieldStart, layoutFileName } from '../engine/exportlayout.js';
import { reviewed } from './model.js';

const KIND = 'takeoff';

function lib(app) {
  const hst = app.host;
  if (typeof hst?.templatesList !== 'function') throw new Error('Export layouts need a newer AlmostCAD');
  return hst;
}

/** The reviewed takeoff of the open set (what an export writes), or null. */
function takeoffOf(app) {
  if (!app.result) return null;
  return reviewed(app.result, app.review, { file: app.set?.name || '' });
}

/** A few lines of a CSV as a small table (the layout editor's preview). */
function csvPreview(text, max = 80) {
  const rows = [];
  for (const line of text.split('\r\n').slice(0, max)) {
    const cells = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { cells.push(cur); cur = ''; } else cur += c;
    }
    cells.push(cur);
    rows.push(cells);
  }
  const span = Math.max(1, ...rows.map((r) => r.length));
  // a section's name (one cell) across the table, so it does not widen the first column
  return h('table.tk-csvprev', rows.map((r) => h('tr', r.length === 1 ? h(r[0] ? 'td.tk-csvhead' : 'td.tk-csvgap', { colspan: span }, r[0]) : r.map((c) => h('td', c)))));
}

/**
 * The layout editor: { name, description, layout } in, the same out (or null: cancelled). The preview writes the open
 * set's takeoff in the layout as it is changed.
 */
export async function layoutEditor(app, start = {}) {
  let L = checkLayout(start.layout) || standardLayout();
  const name = h('input.jp-input', { value: start.name || '', maxlength: 100, placeholder: 'e.g. Estimate sheet' });
  const about = h('textarea.jp-input', { rows: 2, placeholder: 'What it is for (shows under its name)' });
  about.value = start.description || '';
  const lines = h('textarea.jp-input', { rows: 3, placeholder: 'One line each: [Job Name] TAKEOFF / Estimator: [Estimator] / Date: [Date]' });
  lines.value = L.title.join('\n');
  const fileName = h('input.jp-input', { value: L.fileName, maxlength: 120, placeholder: '[Job Name] takeoff' });
  const list = h('div.tk-lay-list');
  const prev = h('div.tk-lay-prev');
  const t = takeoffOf(app);
  const sample = () => {
    if (!t) { prev.replaceChildren(h('small', 'Open a drawing set to see the takeoff in this layout here.')); return; }
    try {
      const values = Object.fromEntries(layoutFields(L).map((f) => [f, fieldStart(f, { set: app.set?.name }) || `[${f}]`]));
      prev.replaceChildren(csvPreview(layoutCsv(t.result, L, values, { file: app.set?.name || '', designs: t.designs })));
    } catch (err) { prev.replaceChildren(h('small', String(err.message || err))); }
  };
  const move = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };
  const arrows = (arr, i, again, what) => [
    h('button.jp-btn.small.tk-lay-mv', { title: `Move the ${what} up`, disabled: i === 0, onclick: () => { move(arr, i, -1); again(); } }, '▲'),
    h('button.jp-btn.small.tk-lay-mv', { title: `Move the ${what} down`, disabled: i === arr.length - 1, onclick: () => { move(arr, i, 1); again(); } }, '▼'),
  ];
  const draw = () => {
    list.replaceChildren(...L.sections.map((s, i) => {
      const on = h('input', { type: 'checkbox', checked: s.on, title: 'Write this section' });
      on.onchange = () => { s.on = on.checked; draw(); };
      const title = h('input.jp-input.tk-lay-title', { value: s.title, maxlength: 80, title: 'The section\'s name in the CSV' });
      title.onchange = () => { s.title = title.value.trim() || s.title; title.value = s.title; sample(); };
      const cols = s.columns.length ? h('div.tk-lay-cols', s.columns.map((c, k) => {
        const con = h('input', { type: 'checkbox', checked: c.on, title: 'Write this column' });
        con.onchange = () => { c.on = con.checked; sample(); };
        const lab = h('input.jp-input', { value: c.label, maxlength: 60, title: 'The column\'s header' });
        lab.onchange = () => { c.label = lab.value.trim() || c.label; lab.value = c.label; sample(); };
        return h('div.tk-lay-col', con, lab, ...arrows(s.columns, k, draw, 'column'));
      })) : h('small.tk-lay-note', s.key === 'schedules' ? 'Every schedule read, with its own columns' : s.key === 'notes' ? 'What the reading noted about the set' : '');
      return h(`div.tk-lay-sec${s.on ? '' : '.off'}`,
        h('div.tk-lay-head', on, h('span.tk-lay-what', SECTION_NAMES[s.key]), title, ...arrows(L.sections, i, draw, 'section')),
        s.on ? cols : null);
    }));
    sample();
  };
  lines.onchange = () => { L.title = lines.value.split(/\r?\n/).slice(0, 12); sample(); };
  fileName.onchange = () => { L.fileName = fileName.value.trim(); sample(); };
  draw();
  const body = h('div.tk-lay',
    h('div.tk-lay-left',
      h('div.jp-form', row('Name', name), row('Description', about), row('Lines at the top', lines, 'Write [Job Name], [Estimator], [Date] or any [Word]: asked for (or filled in) at each export'), row('File name', fileName)),
      h('div.tk-lay-cap', 'SECTIONS AND COLUMNS (TICKED ONES ARE WRITTEN, IN THIS ORDER)'), list),
    h('div.tk-lay-right', h('div.tk-lay-cap', 'PREVIEW'), prev));
  const ok = await dialog({
    title: start.name ? `Export Layout: ${start.name}` : 'New Export Layout', body, width: 980,
    validate: () => (!name.value.trim() ? 'Give the layout a name' : !L.sections.some((s) => s.on) ? 'Tick at least one section' : null),
    buttons: [{ label: 'Save Layout', value: true, primary: true }, { label: 'Cancel', value: null }],
  });
  if (!ok) return null;
  L.title = lines.value.split(/\r?\n/).slice(0, 12);
  L.fileName = fileName.value.trim();
  return { name: name.value.trim(), description: about.value.trim(), layout: checkLayout(L) };
}

/** Saves a layout as a template; `file` the one it replaces (Edit). Resolves the file or null. */
async function saveLayout(app, r, file = null) {
  const t = makeTemplate({ kind: KIND, name: r.name, description: r.description, program: 'AlmostTakeoff', data: { layout: r.layout } });
  // (an edit renamed to another layout's name asks before replacing it, like a new one)
  let s = await lib(app).templatesSave(t, file ? { file } : {});
  if (s?.exists) {
    if (!(await confirmBox('Replace the layout?', `A layout called "${t.name}" is already saved. Replace it?`, 'Replace'))) return null;
    s = await lib(app).templatesSave(t, { overwrite: true, ...(file ? { file } : {}) });
  }
  return s?.file || null;
}

/** Export Layouts: your layouts - new, edit, rename, delete, save a copy, bring in, open the folder. */
export async function exportLayouts(app) {
  const hst = lib(app);
  let picked = null;
  let items = [];
  const grid = h('div.jp-tplgrid', { role: 'listbox', 'aria-label': 'Export layouts' });
  const info = h('div.jp-tplinfo');
  const tools = h('div.jp-tpltools');
  const choose = (t) => {
    picked = t;
    for (const c of grid.querySelectorAll('.jp-tplcard')) { const on = c.dataset.file === t?.file; c.classList.toggle('on', on); c.setAttribute('aria-selected', on ? 'true' : 'false'); }
    info.replaceChildren(...(t ? [h('b', t.name), h('div', t.description || 'No description'), h('small', t.modified ? `Saved ${new Date(t.modified).toLocaleString()}` : '')] : [h('div', 'The standard CSV is always there; a layout of your own picks the sections and columns, their order and names, and lines at the top.')]));
    for (const b of tools.querySelectorAll('[data-needs]')) b.disabled = !t;
  };
  const fill = async (select = null) => {
    let problem = '';
    try { items = (await hst.templatesList(KIND)).items || []; } catch (err) { items = []; problem = `The layouts could not be read: ${err.message || err}`; }
    grid.replaceChildren();
    if (!items.length) grid.append(h('div.jp-empty-list', problem || 'No layouts of your own yet: New Layout makes one.'));
    for (const t of items) {
      const card = h('button.jp-tplcard', { role: 'option', 'aria-selected': 'false', title: t.description || t.name, dataset: { file: t.file } }, h('div.jp-tplnoimg', 'CSV'), h('span.jp-tplname', t.name));
      card.addEventListener('click', () => choose(t));
      card.addEventListener('dblclick', () => { choose(t); edit(); });
      grid.append(card);
    }
    choose(items.find((t) => t.file === select) || items[0] || null);
  };
  const edit = async () => {
    const t = checkTemplate(await hst.templatesRead(KIND, picked.file), KIND);
    const r = await layoutEditor(app, { name: t.name, description: t.description, layout: t.data.layout });
    if (!r) return;
    const f = await saveLayout(app, r, picked.file);
    if (f) await fill(f);
  };
  const btn = (label, fn, needs = true) => {
    const b = h('button.jp-btn.small', { dataset: needs ? { needs: '1' } : {} }, label);
    b.addEventListener('click', async () => { try { await fn(); } catch (err) { await alertBox(label.replace('…', ''), String(err.message || err)); } });
    return b;
  };
  tools.append(
    btn('New Layout…', async () => {
      const r = await layoutEditor(app, {});
      if (!r) return;
      const f = await saveLayout(app, r);
      if (f) await fill(f);
    }, false),
    btn('Edit…', edit),
    btn('Rename…', async () => {
      const n = (await promptBox('Rename Layout', 'Name', picked.name))?.trim();
      if (!n || n === picked.name) return;
      const t = await hst.templatesRead(KIND, picked.file);
      const r = await hst.templatesSave({ ...t, name: n, modified: new Date().toISOString() }, { file: picked.file });
      if (r?.exists) { await alertBox('Rename Layout', `A layout called "${n}" is already saved.`); return; }
      await fill(r.file);
    }),
    btn('Delete', async () => {
      if (!(await confirmBox('Delete the layout?', `Delete "${picked.name}"?${hst.isDesktop ? ' It goes to the Recycle Bin.' : ''}`, 'Delete', true))) return;
      await hst.templatesDelete(KIND, picked.file);
      await fill();
    }),
    btn('Save a Copy…', async () => { await hst.templatesExport(KIND, picked.file); }),
    btn('Bring In…', async () => {
      const r = await hst.templatesImport(KIND);
      if (r?.errors?.length) await alertBox('Bring In Layouts', r.errors.join('\n'));
      if (r?.files?.length) await fill(r.files[0]);
    }, false),
    ...(hst.isDesktop ? [btn('Open Folder', async () => { await hst.templatesFolder(KIND); }, false)] : []),
  );
  await fill();
  await dialog({ title: 'Export Layouts', body: h('div.jp-tplbox', grid, info, tools), width: 640, buttons: [{ label: 'Close', value: true, primary: true }] });
}

/**
 * Export CSV with a choice of layout (when there are layouts of your own): resolves { text, name } to write, 'standard'
 * (the standard CSV, as without layouts) or null (cancelled).
 */
export async function chooseExport(app) {
  let items = [];
  try { items = (await lib(app).templatesList(KIND)).items || []; } catch { return 'standard'; }
  if (!items.length) return 'standard';
  const last = app.prefs?.csvLayout || '';
  const pick = h('select.jp-input', h('option', { value: '' }, 'Standard (every section, as AlmostTakeoff writes it)'), items.map((t) => h('option', { value: t.file, selected: t.file === last }, t.name)));
  const fills = h('div.jp-form');
  let tpl = null;
  let boxes = {};
  const show = async () => {
    tpl = null; boxes = {};
    fills.replaceChildren();
    if (!pick.value) return;
    try { tpl = checkTemplate(await lib(app).templatesRead(KIND, pick.value), KIND); } catch (err) { fills.replaceChildren(h('small', String(err.message || err))); return; }
    const fields = layoutFields(tpl.data.layout);
    boxes = Object.fromEntries(fields.map((f) => [f, h('input.jp-input', { value: fieldStart(f, { set: app.set?.name }) })]));
    fills.replaceChildren(...fields.map((f) => row(f, boxes[f])), ...(tpl.description ? [h('small', tpl.description)] : []));
  };
  pick.onchange = show;
  await show();
  const ok = await dialog({ title: 'Export CSV', width: 460, body: h('div.jp-form', row('Layout', pick), fills), buttons: [{ label: 'Export', value: true, primary: true }, { label: 'Cancel', value: null }] });
  if (!ok) return null;
  app.prefs.csvLayout = pick.value;
  app.savePrefs?.();
  if (!tpl) return 'standard';
  const values = Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, b.value.trim()]));
  const t = takeoffOf(app);
  return { text: layoutCsv(t.result, tpl.data.layout, values, { file: app.set?.name || '', designs: t.designs }), name: layoutFileName(tpl.data.layout, values, app.set?.name || ''), layout: tpl.name };
}

export { toast };
