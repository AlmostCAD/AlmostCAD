// CONFIGURATIONS (0.113.0 c114c): the configuration table window (it stays open while the model is worked on, like
// the bill of materials), the browser's configuration row, the column pickers, the rules, Insert Design's
// configuration pick and Export Configurations. Every change goes through the app (src/app/configs.js): one undo step.
import { h, modal, toast, iconEl, showMenu, ask } from './dom.js';
import { host } from '../io/host.js';
import * as C from '../doc/configs.js';
import { APPEARANCES, APPEARANCE_CATEGORIES } from '../render/appearances.js';
import { materialOptions } from '../parts/materials.js';
import { libraryRules } from '../sheet/rules.js';
import { debounce, uid } from '../core/events.js';

const stop = (e) => e.stopPropagation();
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
let current = null;
/** A menu opened from a window: above the window (a menu's own layer is under the windows'). */
const menuOver = (items, opts) => { const m = showMenu(items, opts); m.classList.add('cfg-menu'); return m; };

// ===================================================================== the window
/** Open (or bring up) the CONFIGURATIONS window for the design shown. */
export function openConfigTable(app) {
  if (current?.doc === app.doc && current.el.isConnected) { current.render(); return current; }
  current?.close();
  const doc = app.doc;
  const group = uid('cfg');
  const table = h('table', { class: 'ptable cfg-table' });
  const wrap = h('div', { class: 'ptable-wrap' }, table);
  const hint = h('div', { class: 'sl-hint cfg-hint' });
  const tool = (icon, label, title, onclick) => h('button', { class: 'btn small', title, onclick }, iconEl(icon), ` ${label}`);
  const bar = h('div', { class: 'cfg-bar' },
    tool('plus', 'Add Configuration', 'A new configuration: a copy of the Default', () => addRow()),
    tool('plus', 'Add Column', 'What changes from one configuration to the next: parameters, steps on or off, visibility, looks, materials, the sheet metal rule, joints, inserted designs\' configurations', (e) => columnMenu(app, e.currentTarget)),
    tool('copy', 'Copy Table', 'Copy the table to the clipboard (tab separated: it pastes into a spreadsheet)', () => copyTable(app)),
    tool('paste', 'Paste Rows', 'Paste rows copied from a spreadsheet or a CSV, with the heading line: rows are matched by Name, new names are added', () => pasteRowsUI(app)),
    tool('config-rules', 'Rules', 'Rules each configuration must keep (W in 24..36), or that set values (if W > 24 then T = 3/4 in)', () => openRules(app)),
    tool('check', 'Check Rules', 'Run the rules on every configuration: the values they set are filled in, the ones that fail are listed', () => checkRules(app)),
    h('span', { class: 'cfg-gap' }),
    tool('more', 'More', 'Export or import the table as CSV, export every configuration, remove the configurations', (e) => moreMenu(app, e.currentTarget)));
  const body = h('div', { class: 'cfg-dlg' }, bar, wrap, hint);
  let editing = false, pending = false;

  const addRow = () => {
    try {
      let made = null;
      app.cfgEdit('Add configuration', (t) => { made = C.addRow(t, {}); });
      render();
      setTimeout(() => { const i = table.querySelector(`tr[data-row="${made?.id}"] .cfg-name`); i?.focus(); i?.select(); }, 0);
    } catch (e) { toast(e.message, 'error'); }
  };

  const input = (value, { cls = '', placeholder = '', label, onChange }) => {
    const el = h('input', { class: `inp ${cls}`.trim(), value: value ?? '', placeholder, spellcheck: 'false', 'aria-label': label });
    el.addEventListener('focus', () => { editing = true; });
    el.addEventListener('blur', () => { editing = false; if (pending) { pending = false; setTimeout(render, 0); } });
    el.addEventListener('keydown', (e) => { stop(e); if (e.key === 'Enter') el.blur(); if (e.key === 'Escape') { el.value = value ?? ''; el.blur(); } });
    el.addEventListener('change', async () => {
      el.classList.remove('bad'); el.title = '';
      try { await onChange(el.value); } catch (e) { el.classList.add('bad'); el.title = e.message; toast(e.message, 'error'); return; }
      render();
    });
    return el;
  };

  const cellControl = (t, r, col) => {
    const v = r.cells[col.id];
    const set = async (x) => { await app.cfgSetCell(r.id, col.id, x); };
    const label = `${r.name}: ${C.columnLabel(app.doc.data, col, app.cfgNames())}`;
    if (!C.columnLive(app.doc.data, col)) return h('span', { class: 'cfg-gone', title: 'Not in the design any more: remove the column' }, '—');
    if (col.kind === 'suppress' || col.kind === 'visible') {
      const cb = h('input', { type: 'checkbox', 'aria-label': label });
      cb.checked = !!v;
      cb.addEventListener('keydown', stop);
      cb.addEventListener('change', async () => { try { await set(cb.checked); } catch (e) { toast(e.message, 'error'); } render(); });
      return h('label', { class: 'chk', title: col.kind === 'suppress' ? 'Computed (on) or suppressed (off) in this configuration' : 'Shown or hidden in this configuration' }, cb);
    }
    if (col.kind === 'param' || col.kind === 'joint') return input(v, { label, onChange: set });
    const sel = h('select', { class: 'inp', 'aria-label': label });
    const opt = (value, text) => { const o = h('option', { value }, text); if (String(value) === String(v ?? '')) o.selected = true; return o; };
    if (col.kind === 'appearance') {
      sel.append(opt('', 'None'));
      const own = Object.entries(app.doc.data.appearances || {}).filter(([id]) => !APPEARANCES.some((a) => a.id === id));
      if (own.length) sel.append(h('optgroup', { label: 'In This Design' }, ...own.map(([id, rec]) => opt(id, rec?.name || id))));
      for (const [cat] of APPEARANCE_CATEGORIES) { const list = APPEARANCES.filter((a) => a.category === cat); if (list.length) sel.append(h('optgroup', { label: cat }, ...list.map((a) => opt(a.id, a.name)))); }
    } else if (col.kind === 'material') {
      for (const o of materialOptions()) sel.append(opt(o.value, o.value ? o.label : 'None'));
    } else if (col.kind === 'sheetRule') {
      const docRules = app.doc.data.sheetRules || [];
      const lib = libraryRules(app.prefs).filter((x) => !docRules.some((d) => d.id === x.id));
      if (docRules.length) sel.append(h('optgroup', { label: 'In This Design' }, ...docRules.map((x) => opt(x.id, x.name))));
      if (lib.length) sel.append(h('optgroup', { label: 'Library' }, ...lib.map((x) => opt(x.id, x.name))));
      if (v && !sel.querySelector('option[selected]') && ![...sel.options].some((o) => o.value === v)) sel.append(opt(v, v));
    } else if (col.kind === 'compConfig') {
      const tt = app.doc.data.comps?.[col.key]?.design?.table;
      for (const x of tt?.rows || []) sel.append(opt(x.id, x.name));
    }
    sel.value = String(v ?? '');
    sel.addEventListener('keydown', stop);
    sel.addEventListener('change', async () => { try { await set(sel.value); } catch (e) { toast(e.message, 'error'); } render(); });
    return sel;
  };

  const rowMenu = (t, r, at) => {
    const k = t.rows.indexOf(r);
    const rect = at.getBoundingClientRect();
    menuOver([
      { label: 'Activate', icon: 'check', disabled: r.id === t.active, action: async () => { await app.switchConfigUI(r.id); render(); } },
      { label: 'Set as Default', icon: 'star', disabled: r.id === t.default, action: () => { app.cfgEdit('Default configuration', (tt) => { tt.default = r.id; }); render(); } },
      { label: 'Duplicate', icon: 'copy', action: () => { try { app.cfgEdit('Duplicate configuration', (tt) => { C.addRow(tt, { copyOf: r.id }); }); } catch (e) { toast(e.message, 'error'); } render(); } },
      { sep: true },
      { label: 'Move Up', icon: 'chevron-up', disabled: k === 0, action: () => { app.cfgEdit('Move configuration', (tt) => C.moveRow(tt, r.id, k - 1)); render(); } },
      { label: 'Move Down', icon: 'chevron-down', disabled: k === t.rows.length - 1, action: () => { app.cfgEdit('Move configuration', (tt) => C.moveRow(tt, r.id, k + 1)); render(); } },
      { sep: true },
      { label: 'Delete', icon: 'trash', disabled: r.id === t.default || r.id === t.active || t.rows.length === 1, tooltip: r.id === t.default ? 'The Default configuration stays: make another the Default first' : r.id === t.active ? 'The active configuration stays: switch to another first' : '', action: () => { try { app.cfgEdit('Delete configuration', (tt) => C.deleteRow(tt, r.id)); } catch (e) { toast(e.message, 'error'); } render(); } },
    ], { x: rect.left, y: rect.bottom });
  };

  function render() {
    if (!body.isConnected && st.rendered) return;
    if (editing) { pending = true; return; }
    if (app.doc !== doc) { handle.close(); return; }
    const t = app.cfgTable();
    if (!t) { handle.close(); return; }
    st.rendered = true;
    const names = app.cfgNames();
    table.innerHTML = '';
    const cols = t.columns;
    const head = h('tr', null, h('th', { class: 'cfg-on', title: 'The active configuration' }, ''), h('th', null, 'Name'), h('th', null, 'Part Number'), h('th', null, 'Description'),
      ...cols.map((c) => h('th', { class: 'cfg-col', dataset: { col: c.id } },
        h('div', { class: 'cfg-colhead' }, h('span', { class: 'cfg-colname' }, C.columnLabel(app.doc.data, c, names)),
          h('button', { class: 'btn small cfg-x', title: 'Remove this column (the design keeps its value now)', onclick: () => { app.cfgEdit('Remove configuration column', (tt) => C.removeColumn(tt, c.id)); render(); } }, iconEl('close'))),
        h('div', { class: 'cfg-kind' }, C.columnKindLabel(app.doc.data, c)))));
    table.append(h('thead', null, head));
    const tb = h('tbody');
    for (const r of t.rows) {
      const on = h('input', { type: 'radio', name: group, 'aria-label': `Activate ${r.name}` });
      on.checked = r.id === t.active;
      on.addEventListener('keydown', stop);
      on.addEventListener('change', async () => { await app.switchConfigUI(r.id); render(); });
      const name = input(r.name, { cls: 'cfg-name', label: 'Name', onChange: (x) => { app.cfgEdit('Rename configuration', (tt) => C.renameRow(tt, r.id, x)); } });
      const pn = input(r.partNumber, { cls: 'cfg-pn', label: 'Part Number', placeholder: 'Part number', onChange: (x) => { app.cfgEdit('Part number', (tt) => { C.rowById(tt, r.id).partNumber = x.trim(); }); } });
      const desc = input(r.description, { cls: 'cfg-desc', label: 'Description', placeholder: 'Description', onChange: (x) => { app.cfgEdit('Description', (tt) => { C.rowById(tt, r.id).description = x.trim(); }); } });
      if (/\{[A-Za-z_]/.test(r.partNumber)) pn.title = C.rowText(app.doc, t, r.id, r.partNumber);
      if (/\{[A-Za-z_]/.test(r.description)) desc.title = C.rowText(app.doc, t, r.id, r.description);
      const more = h('button', { class: 'btn small', title: 'Activate, Set as Default, Duplicate, Move, Delete', 'aria-label': `${r.name} menu` }, iconEl('more'));
      more.onclick = () => rowMenu(t, r, more);
      // Delete in reach on the row as well, the family's trash button (PARAMETERS, MOTION STUDY)
      const keeps = r.id === t.default ? 'The Default configuration stays: make another the Default first' : r.id === t.active ? 'The active configuration stays: switch to another first' : t.rows.length === 1 ? 'The last configuration stays' : '';
      const del = h('button', { class: 'btn small', title: keeps || 'Delete', 'aria-label': `Delete ${r.name}`, disabled: !!keeps, onclick: () => { try { app.cfgEdit('Delete configuration', (tt) => C.deleteRow(tt, r.id)); } catch (e) { toast(e.message, 'error'); } render(); } }, iconEl('trash'));
      tb.append(h('tr', { class: r.id === t.active ? 'sel' : '', dataset: { row: r.id } },
        h('td', { class: 'cfg-on' }, on),
        // the row's menu beside its name: in reach however many columns the table has
        h('td', null, h('div', { class: 'cfg-namecell' }, name, r.id === t.default ? h('span', { class: 'cfg-tag', title: 'New configurations start from it; an inserted design starts on it' }, 'Default') : null, more, del)),
        h('td', null, pn), h('td', null, desc),
        ...cols.map((c) => h('td', null, cellControl(t, r, c)))));
    }
    table.append(tb);
    const a = C.activeRow(t), d = C.defaultRow(t);
    hint.textContent = `${plural(t.rows.length, 'configuration')} · active: ${a?.name || '—'} · Default: ${d?.name || '—'} · ${plural(t.columns.length, 'column')}${t.rules?.length ? ` · ${plural(t.rules.length, 'rule')}` : ''}`
      + (t.columns.length ? '' : ' · Add Column picks what changes from one configuration to the next.');
  }

  const st = { rendered: false };
  const m = modal({ title: 'CONFIGURATIONS', key: 'modal:CONFIGURATIONS', width: 980, body, buttons: [{ label: 'Close', primary: true }],
    onClose: () => { offs.forEach((f) => f()); if (current === handle) current = null; } });
  m.el.parentElement.classList.add('nonmodal');
  const later = debounce(render, 120);
  const offs = ['configs', 'regenerated', 'docRestored', 'display'].map((ev) => app.on(ev, later));
  const handle = { doc, el: m.el, close: m.close, render, table };
  current = handle;
  render();
  return handle;
}

/** The window open now (tests, the AI's snapshot), or null. */
export const configWindow = () => (current?.el?.isConnected ? current : null);

// ===================================================================== adding columns
function columnMenu(app, at) {
  const d = app.doc.data;
  const joints = d.features.filter((f) => f.type === 'joint');
  const inserted = Object.entries(d.comps || {}).filter(([id, s]) => s?.design?.table && app.compById(id));
  const sheet = d.features.some((f) => typeof f.rule === 'string');
  const t = app.cfgTable();
  const ruleCol = t?.columns.some((c) => c.kind === 'sheetRule');
  const rect = at.getBoundingClientRect();
  menuOver([
    { label: 'Parameters…', icon: 'parameters', action: () => pickColumns(app, 'param') },
    { label: 'Feature Suppression…', icon: 'tl-marker', action: () => pickColumns(app, 'suppress') },
    { label: 'Visibility…', icon: 'eye', action: () => pickColumns(app, 'visible') },
    { label: 'Appearance…', icon: 'appearance', action: () => pickColumns(app, 'appearance') },
    { label: 'Physical Material…', icon: 'material', action: () => pickColumns(app, 'material') },
    { label: 'Sheet Metal Rule', icon: 'sm-rules', disabled: !sheet || ruleCol, tooltip: ruleCol ? 'The table already has it' : sheet ? '' : 'The design has no sheet metal steps', action: () => { try { app.cfgAddColumns([{ kind: 'sheetRule' }]); } catch (e) { toast(e.message, 'error'); } } },
    { label: 'Joint Values…', icon: 'joint', disabled: !joints.length, tooltip: joints.length ? '' : 'The design has no joints', action: () => pickColumns(app, 'joint') },
    { label: 'Component Configurations…', icon: 'insert-config', disabled: !inserted.length, tooltip: inserted.length ? '' : 'No configured design is inserted (Insert Design)', action: () => pickColumns(app, 'compConfig') },
  ], { x: rect.left, y: rect.bottom });
}

/** What a column of a kind could be: [{label, sub, col}] (what is a column already is left out). */
export function columnCandidates(app, kind) {
  const d = app.doc.data, t = app.cfgTable();
  const have = (c) => t?.columns.some((x) => x.kind === c.kind && x.key === c.key) || ((c.kind === 'param' || c.kind === 'joint') && t?.columns.some((x) => (x.kind === 'param' || x.kind === 'joint') && x.key === c.key));
  const out = [];
  const bodyName = (id) => d.bodies?.[id]?.name || app.vp.bodies.get(id)?.name || id;
  const bodies = (app.bodyList || []).map((b) => ({ label: bodyName(b.id), sub: 'Body', key: `body:${b.id}` }));
  const comps = app.components().filter((c) => !app.isLinkedCopy?.(c.id)).map((c) => ({ label: app.compLabel(c.id), sub: 'Component', key: `comp:${c.id}` }));
  if (kind === 'param') {
    const ps = Object.entries(d.params || {});
    for (const [n, p] of ps.filter(([, p]) => p.user)) out.push({ label: n, sub: `${p.kind === 'text' ? 'Text' : 'User'} · ${p.expr}`, col: { kind: 'param', key: n } });
    for (const [n, p] of ps.filter(([, p]) => !p.user)) out.push({ label: n, sub: `${d.features.find((f) => f.id === p.owner)?.name || 'Model'} · ${p.expr}`, col: { kind: 'param', key: n } });
  } else if (kind === 'suppress') {
    for (const f of d.features) out.push({ label: f.name, sub: f.type, col: { kind: 'suppress', key: f.id } });
  } else if (kind === 'visible' || kind === 'appearance') {
    for (const x of [...bodies, ...comps]) out.push({ label: x.label, sub: x.sub, col: { kind, key: x.key } });
  } else if (kind === 'material') {
    for (const x of bodies) out.push({ label: x.label, sub: x.sub, col: { kind, key: x.key } });
  } else if (kind === 'joint') {
    for (const f of d.features.filter((x) => x.type === 'joint')) {
      for (const dof of f.dofs || []) if (dof.param && d.params?.[dof.param]) out.push({ label: dof.param, sub: `${f.name} · ${dof.label || 'motion'}`, col: { kind: 'joint', key: dof.param, joint: f.id } });
      for (const [k, w] of [['angleParam', 'Angle'], ['offsetParam', 'Offset']]) if (f[k] && d.params?.[f[k]]) out.push({ label: f[k], sub: `${f.name} · ${w}`, col: { kind: 'joint', key: f[k], joint: f.id } });
    }
  } else if (kind === 'compConfig') {
    for (const [id, s] of Object.entries(d.comps || {})) if (s?.design?.table && app.compById(id)) out.push({ label: app.compLabel(id), sub: `${s.design.name} · ${plural(s.design.table.rows.length, 'configuration')}`, col: { kind: 'compConfig', key: id } });
  }
  return out.filter((x) => !have(x.col));
}

// what each kind of column is, in the picker's prompt (its title is the family's plain ADD COLUMNS)
const PICK_WORDS = { param: 'parameters', suppress: 'steps to turn on or off', visible: 'bodies and components to show or hide', appearance: 'appearances', material: 'physical materials', joint: 'joint values', compConfig: 'inserted designs\' configurations' };

/** The column picker: what can become a column, a check box each; OK adds the ticked ones. */
export function pickColumns(app, kind) {
  const list = columnCandidates(app, kind);
  if (!list.length) { toast('Nothing more of that kind to add: every one is a column already', 'info'); return null; }
  const boxes = list.map((x) => { const cb = h('input', { type: 'checkbox', 'aria-label': x.label }); cb.addEventListener('keydown', stop); return [cb, x]; });
  const filter = h('input', { class: 'inp', placeholder: 'Filter', spellcheck: 'false', 'aria-label': 'Filter' });
  const rows = boxes.map(([cb, x]) => h('label', { class: 'chk-row cfg-pick' }, cb, h('span', null, x.label), h('span', { class: 'cfg-kind' }, x.sub)));
  filter.addEventListener('keydown', stop);
  filter.addEventListener('input', () => { const w = filter.value.trim().toLowerCase(); rows.forEach((r, k) => { r.style.display = !w || `${boxes[k][1].label} ${boxes[k][1].sub}`.toLowerCase().includes(w) ? '' : 'none'; }); });
  const body = h('div', { class: 'cfg-pickdlg' }, h('div', { class: 'sl-hint' }, `Select the ${PICK_WORDS[kind] || 'items'} that change from one configuration to the next: every configuration starts with the value the design has now.`), filter, h('div', { class: 'cfg-picklist' }, ...rows));
  const m = modal({
    title: 'ADD COLUMNS', key: 'modal:ADD COLUMNS', width: 460, body,
    buttons: [{ label: 'OK', primary: true, action: () => {
      const cols = boxes.filter(([cb]) => cb.checked).map(([, x]) => x.col);
      if (!cols.length) { toast('Tick what to add', 'info'); return false; }
      try { app.cfgAddColumns(cols); } catch (e) { toast(e.message, 'error'); return false; }
      return undefined;
    } }, { label: 'Cancel' }],
  });
  setTimeout(() => filter.focus(), 0);
  return { ...m, boxes };
}

// ===================================================================== rules
export function openRules(app) {
  const t = app.cfgTable();
  if (!t) return null;
  const area = h('textarea', { class: 'inp cfg-rules', rows: 8, spellcheck: 'false', 'aria-label': 'Rules, one per line' });
  area.value = (t.rules || []).map((x) => (typeof x === 'string' ? x : x.text)).join('\n');
  area.addEventListener('keydown', stop);
  const out = h('div', { class: 'cfg-out' });
  const read = () => area.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const check = () => {
    out.innerHTML = '';
    const rules = read();
    const bad = [];
    rules.forEach((x, k) => { try { C.parseRule(x); } catch (e) { bad.push(`Rule ${k + 1}: ${e.message}`); } });
    if (bad.length) { out.append(...bad.map((x) => h('div', { class: 'cfg-fail' }, iconEl('error'), h('span', null, x)))); return { rules, bad }; }
    const trial = JSON.parse(JSON.stringify(t));
    trial.rules = rules;
    const fails = C.checkAllRows(app.doc.data, trial, app.cfgRuleOpts());
    if (!fails.length) out.append(h('div', { class: 'cfg-ok' }, iconEl('check'), h('span', null, rules.length ? `Every configuration keeps the ${plural(rules.length, 'rule')}` : 'No rules')));
    else out.append(...fails.map((f) => h('div', { class: 'cfg-fail' }, iconEl('warning'), h('span', null, C.failureWords(f)))));
    return { rules, bad, fails };
  };
  const help = h('div', { class: 'sl-hint' }, 'One rule a line, checked when the active configuration changes:', h('br'),
    'W in 24..36 · H <= W · Finish == \'Galv\' · W >= 12 and H < 30 — a configuration that breaks one is not switched to;', h('br'),
    'if W > 24 then T = 3/4 in · if Finish == \'Paint\' then Plate Appearance = Paint Red — sets values in that configuration.');
  const body = h('div', { class: 'cfg-rulesdlg' }, help, area, out);
  return modal({
    title: 'CONFIGURATION RULES', key: 'modal:CONFIGURATION RULES', width: 620, body,
    buttons: [
      { label: 'OK', primary: true, action: () => {
        const r = check();
        if (r.bad.length) return false;
        app.cfgEdit('Configuration rules', (tt) => { tt.rules = r.rules; });
        if (r.fails?.length) toast(`${C.failureWords(r.fails[0])}${r.fails.length > 1 ? ` (and ${r.fails.length - 1} more)` : ''}`, 'warn', 6000);
        return undefined;
      } },
      { label: 'Check', action: () => { check(); return false; } },
      { label: 'Cancel' },
    ],
  });
}

async function checkRules(app) {
  try {
    const r = await app.cfgCheckRules();
    if (!r.rules) { toast('The table has no rules yet: Rules adds them', 'info'); return; }
    if (!r.failures.length) { toast(`Every configuration keeps the ${plural(r.rules, 'rule')}${r.driven ? ` (${plural(r.driven, 'value')} set by them)` : ''}`, 'ok', 3500); return; }
    await ask('Configuration rules', r.failures.map(C.failureWords).join('\n'), [{ key: 'ok', label: 'Close', primary: true }], { key: 'modal:RULES CHECKED' });
  } catch (e) { toast(e.message, 'error'); }
}

// ===================================================================== copy, paste, CSV, more
async function copyTable(app) {
  const text = C.tableToCSV(app.doc.data, app.cfgTable(), { names: app.cfgNames(), cellNames: app.cfgCellNames(), sep: '\t' });
  try { await navigator.clipboard.writeText(text); toast('Table copied: paste it into a spreadsheet', 'ok', 2500); }
  catch (e) { toast(`Copy failed: ${e.message}`, 'error'); }
}

async function pasteRowsUI(app) {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { text = ''; }
  if (!/[\t,]/.test(text) || !/\r?\n./.test(text.trim() ? `${text.trim()}\n.` : '')) text = await pasteBox(app, text);
  if (!text) return;
  try {
    const r = await app.cfgPasteRows(text);
    toast(`${plural(r.changed.length, 'configuration')} changed, ${r.added.length} added`, 'ok', 3000);
  } catch (e) { toast(e.message, 'error', 6000); }
}

/** Where the clipboard cannot be read: a box to paste into. */
function pasteBox(app, start = '') {
  return new Promise((resolve) => {
    const area = h('textarea', { class: 'inp cfg-rules', rows: 8, spellcheck: 'false', 'aria-label': 'Rows to paste' });
    area.value = start;
    area.addEventListener('keydown', stop);
    let out = '';
    modal({
      title: 'PASTE ROWS', key: 'modal:PASTE ROWS', width: 560,
      body: h('div', { class: 'cfg-rulesdlg' }, h('div', { class: 'sl-hint' }, 'Paste rows from a spreadsheet or a CSV: a heading line (Name, Part Number, Description, then the columns as the table names them), then a row each.'), area),
      buttons: [{ label: 'OK', primary: true, action: () => { out = area.value; } }, { label: 'Cancel' }],
      onClose: () => resolve(out),
    });
    setTimeout(() => area.focus(), 0);
  });
}

function moreMenu(app, at) {
  const rect = at.getBoundingClientRect();
  menuOver([
    { label: 'Export CSV…', icon: 'export-dxf', action: () => exportCSV(app) },
    { label: 'Import CSV…', icon: 'open', action: () => importCSV(app) },
    { sep: true },
    { label: 'Export Configurations…', icon: 'export-configs', action: () => openExportConfigs(app) },
    { label: 'Insert Design…', icon: 'insert-config', action: () => app.insertDesign() },
    { sep: true },
    { label: 'Remove Configurations', icon: 'trash', action: async () => {
      const k = await ask('Remove configurations', `The table and its ${plural(app.cfgTable()?.rows.length || 0, 'configuration')} go; the design keeps the values of the active one. Undo brings them back.`, [{ key: 'ok', label: 'Remove', primary: true }, { key: 'cancel', label: 'Cancel' }]);
      if (k === 'ok') app.removeConfigurations();
    } },
  ], { x: rect.left, y: rect.bottom });
}

async function exportCSV(app) {
  try {
    const text = C.tableToCSV(app.doc.data, app.cfgTable(), { names: app.cfgNames(), cellNames: app.cfgCellNames() });
    const path = await host.exportFile({ defaultName: `${app.doc.name} configurations.csv`, data: `﻿${text}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }] });
    if (path) toast(`Configuration table saved: ${path}`, 'ok');
  } catch (e) { toast(`Export failed: ${e.message}`, 'error'); }
}

async function importCSV(app) {
  const f = await host.importFile({ filters: [{ name: 'CSV (*.csv)', extensions: ['csv', 'txt'] }], binary: false });
  if (!f) return;
  try {
    const r = await app.cfgPasteRows(f.text);
    toast(`${f.name}: ${plural(r.changed.length, 'configuration')} changed, ${r.added.length} added`, 'ok', 3000);
  } catch (e) { toast(e.message, 'error', 6000); }
}

// ===================================================================== export every configuration
/** EXPORT CONFIGURATIONS: which configurations, which files; one folder (desktop) or downloads (browser). */
export function openExportConfigs(app) {
  const t = app.cfgTable();
  if (!t) { toast('This design has no configurations: Configure adds them', 'info'); return null; }
  const rowBoxes = t.rows.map((r) => { const cb = h('input', { type: 'checkbox', 'aria-label': r.name }); cb.checked = true; cb.addEventListener('keydown', stop); return [cb, r]; });
  const kinds = [['step', 'STEP'], ['stl', 'STL'], ['dxf', 'Flat pattern DXF (each sheet metal body)']].map(([k, label]) => { const cb = h('input', { type: 'checkbox', 'aria-label': label }); cb.checked = k === 'step'; cb.addEventListener('keydown', stop); return [cb, k, label]; });
  const sample = h('div', { class: 'sl-hint' }, `Files are named after the design and the configuration: ${C.exportName(app.doc.name, t.rows[0].name, 'step')}`);
  const all = h('button', { class: 'btn small', onclick: () => { const on = rowBoxes.some(([cb]) => !cb.checked); rowBoxes.forEach(([cb]) => { cb.checked = on; }); } }, 'All / None');
  const body = h('div', { class: 'cfg-pickdlg' },
    h('div', { class: 'cfg-sub' }, h('span', null, 'Configurations'), all),
    h('div', { class: 'cfg-picklist' }, ...rowBoxes.map(([cb, r]) => h('label', { class: 'chk-row cfg-pick' }, cb, h('span', null, r.name), h('span', { class: 'cfg-kind' }, C.rowText(app.doc, t, r.id, r.partNumber))))),
    h('div', { class: 'cfg-sub' }, h('span', null, 'Files')),
    ...kinds.map(([cb, , label]) => h('label', { class: 'chk-row' }, cb, h('span', null, label))),
    sample);
  return modal({
    title: 'EXPORT CONFIGURATIONS', key: 'modal:EXPORT CONFIGURATIONS', width: 460, body,
    buttons: [{ label: 'Export', primary: true, action: async () => {
      const rows = rowBoxes.filter(([cb]) => cb.checked).map(([, r]) => r.id);
      const ks = kinds.filter(([cb]) => cb.checked).map(([, k]) => k);
      if (!rows.length) { toast('Tick the configurations to export', 'info'); return false; }
      if (!ks.length) { toast('Tick what to write: STEP, STL or flat pattern DXF', 'info'); return false; }
      let folder = null;
      if (host.isDesktop) {
        folder = await host.pickFolder({ title: 'Export configurations: choose a folder', defaultPath: app.prefs.configExportDir || undefined });
        if (!folder) return false;
        app.prefs.configExportDir = folder;
        host.setPrefs?.({ configExportDir: folder })?.catch?.(() => {});
      }
      runExport(app, { rows, kinds: ks, folder });
      return undefined;
    } }, { label: 'Cancel' }],
  });
}

async function runExport(app, o) {
  try {
    let r = await app.exportConfigurations({ ...o, progress: (k, n, name) => toast(`Exporting ${name} (${k + 1} of ${n})…`, 'info', 1500) });
    const there = r.skipped.filter((x) => / is already there$/.test(x));
    if (there.length && o.folder) {
      const k = await ask('Replace files', `${plural(there.length, 'file')} with these names ${there.length === 1 ? 'is' : 'are'} already in ${o.folder}:\n${there.slice(0, 8).map((x) => x.replace(/ is already there$/, '')).join('\n')}${there.length > 8 ? '\n…' : ''}`, [{ key: 'ok', label: 'Replace', primary: true }, { key: 'cancel', label: 'Keep Them' }]);
      if (k === 'ok') r = await app.exportConfigurations({ ...o, overwrite: true });
    }
    const left = r.skipped.filter((x) => !/ is already there$/.test(x));
    if (r.files.length) toast(`${plural(r.files.length, 'file')} saved: ${o.folder || 'downloads'}${left.length ? ` · ${left.join(' · ')}` : ''}`, left.length ? 'warn' : 'ok', left.length ? 7000 : 4000);
    else toast(`Nothing exported${left.length ? `: ${left.join(' · ')}` : ''}`, 'warn', 6000);
  } catch (e) { toast(`Export failed: ${e.message}`, 'error'); }
}

// ===================================================================== Insert Design's configuration
/** Which configuration of a design goes in (its Default picked first). Resolves the row's id, or null. */
export function pickConfiguration(app, { name, table: t }) {
  return new Promise((resolve) => {
    const sel = h('select', { class: 'inp', 'aria-label': 'Configuration' });
    for (const r of t.rows) { const o = h('option', { value: r.id }, `${r.name}${r.id === t.default ? ' (Default)' : ''}`); if (r.id === (t.default || t.rows[0].id)) o.selected = true; sel.append(o); }
    const info = h('div', { class: 'sl-hint' });
    const show = () => { const r = C.rowById(t, sel.value); info.textContent = [r?.partNumber && `Part number ${r.partNumber}`, r?.description].filter(Boolean).join(' · ') || 'Its configuration can be changed later: right-click the component in the browser.'; };
    sel.addEventListener('change', show);
    sel.addEventListener('keydown', stop);
    show();
    let out = null;
    modal({
      title: 'INSERT DESIGN', key: 'modal:INSERT DESIGN', width: 420,
      body: h('div', { class: 'cfg-pickdlg' }, h('div', { class: 'drow' }, h('label', null, 'Design'), h('span', null, name)), h('div', { class: 'drow' }, h('label', null, 'Configuration'), sel), info),
      buttons: [{ label: 'OK', primary: true, action: () => { out = sel.value; } }, { label: 'Cancel' }],
      onClose: () => resolve(out),
    });
    setTimeout(() => sel.focus(), 0);
  });
}

// ===================================================================== the browser's row
/** Under the design's row: "Configuration" and a list of the configurations; a pick switches (one undo step). */
export function configBrowserRow(browser) {
  const app = browser.app;
  const t = app.cfgTable();
  if (!t) return;
  const r = browser.row({ depth: 1, key: 'config', label: 'Configuration', icon: 'configure', onDbl: () => app.runCommand('config.configure'), onMenu: (e) => showMenu([
    { label: 'Configure', icon: 'configure', action: () => app.runCommand('config.configure') },
    { label: 'Export Configurations…', icon: 'export-configs', action: () => app.runCommand('config.export') },
  ], { x: e.clientX, y: e.clientY }) });
  r.classList.add('cfg-row');
  const sel = h('select', { class: 'inp cfg-pick-active', 'aria-label': 'Active configuration', title: 'The active configuration: pick another to switch (the model rebuilds)' });
  for (const x of t.rows) { const o = h('option', { value: x.id }, x.name); if (x.id === t.active) o.selected = true; sel.append(o); }
  for (const ev of ['click', 'dblclick', 'pointerdown', 'keydown']) sel.addEventListener(ev, stop);
  sel.addEventListener('change', async () => {
    const want = sel.value;
    sel.value = t.active;
    await app.switchConfigUI(want);
    browser.render();
  });
  r.append(sel);
}
