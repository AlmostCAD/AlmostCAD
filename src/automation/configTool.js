// AI control for configurations (0.113.0 c114c): the document tool's config_* actions, the component tool's
// insert_configured / configuration, export's "configurations" format and get_state's "configuration". Each change goes
// through the app (src/app/configs.js) as the window's does: one undo step.
import { AutomationError, checkPath } from './paths.js';
import { host } from '../io/host.js';
import * as C from '../doc/configs.js';

const fail = (msg) => { throw new AutomationError(msg); };
export const CONFIG_DOC_ACTIONS = ['config_list', 'config_switch', 'config_add', 'config_delete', 'config_column', 'config_set', 'config_rules', 'config_check', 'config_paste', 'config_remove'];
export const CONFIG_ASPECTS = { parameter: 'param', suppress: 'suppress', visibility: 'visible', appearance: 'appearance', material: 'material', sheet_rule: 'sheetRule', joint: 'joint', component_config: 'compConfig' };

/** A table as the AI reads it: rows with their cells by column heading. */
export function configView(app, t = app.cfgTable(), comp = null) {
  if (!t) return null;
  const data = app.doc.data, names = app.cfgNames(), cn = app.cfgCellNames();
  const cols = t.columns.filter((c) => C.columnLive(data, c));
  return {
    ...(comp ? { component: app.compLabel(comp) } : {}),
    active: C.activeRow(t)?.name || null,
    default: C.defaultRow(t)?.name || null,
    columns: cols.map((c) => ({ column: C.columnLabel(data, c, names), kind: C.columnKindLabel(data, c) })),
    configurations: t.rows.map((r) => ({
      name: r.name, part_number: r.partNumber || '', ...(/\{/.test(r.partNumber) ? { part_number_now: C.rowText(app.doc, t, r.id, r.partNumber) } : {}),
      description: r.description || '', cells: Object.fromEntries(cols.map((c) => [C.columnLabel(data, c, names), C.cellText(data, c, r.cells[c.id], cn)])),
    })),
    rules: (t.rules || []).map((x) => (typeof x === 'string' ? x : x.text)),
  };
}

/** get_state's "configuration": the active configuration (and the inserted designs'), or nothing. */
export function configState(app) {
  const t = app.cfgTable();
  const ins = Object.entries(app.doc.data.comps || {}).filter(([id, s]) => s?.design?.table && app.compById(id))
    .map(([id, s]) => ({ component: app.compLabel(id), design: s.design.name, configuration: C.activeRow(s.design.table)?.name || null }));
  if (!t && !ins.length) return {};
  return { configuration: { ...(t ? { active: C.activeRow(t)?.name || null, configurations: t.rows.map((r) => r.name), columns: t.columns.length } : { active: null }), ...(ins.length ? { inserted_designs: ins } : {}) } };
}

const words = (f) => C.failureWords(f);

function needTable(app) { return app.cfgTable() || fail('This design has no configurations: document config_add makes the table (its first row holds the design as it is)'); }

function columnOf(app, t, name) {
  const col = C.columnFor(app.doc.data, t, String(name ?? '').trim(), app.cfgNames());
  if (!col) fail(`column: "${name}" is not a column (the columns: ${t.columns.map((c) => C.columnLabel(app.doc.data, c, app.cfgNames())).join(', ') || 'none yet - config_column adds them'}; or Name, Part Number, Description)`);
  return col;
}

function targetCol(app, kind, target) {
  const d = app.doc.data;
  const s = String(target ?? '').trim();
  const lc = s.toLowerCase();
  const bodyOf = () => {
    const b = (app.bodyList || []).find((x) => x.id === s) || (app.bodyList || []).find((x) => (d.bodies?.[x.id]?.name || '').toLowerCase() === lc);
    return b ? b.id : null;
  };
  const compOf = () => { try { return app.findComp(s); } catch { return undefined; } };
  if (kind === 'sheetRule') return { kind };
  if (!s) fail('targets: what the column changes (a parameter, a step, a body or component, a joint)');
  if (kind === 'param') { if (!app.doc.param(s)) fail(`No parameter "${s}"`); return { kind, key: s }; }
  if (kind === 'suppress') { const f = d.features.find((x) => x.id === s || x.name.toLowerCase() === lc); if (!f) fail(`No timeline step "${s}"`); return { kind, key: f.id }; }
  if (kind === 'joint') {
    for (const f of d.features.filter((x) => x.type === 'joint')) {
      const ps = [...(f.dofs || []).map((x) => x.param), f.angleParam, f.offsetParam].filter(Boolean);
      if (ps.includes(s)) return { kind, key: s, joint: f.id };
      if (f.name.toLowerCase() === lc && ps.length) return { kind, key: ps[0], joint: f.id };
    }
    fail(`"${s}" is no joint or joint value of this design (a joint's name, or one of its parameters)`);
  }
  if (kind === 'compConfig') {
    const c = compOf();
    if (!c || !d.comps?.[c]?.design?.table) fail(`"${s}" is no inserted configured design (component insert_configured puts one in)`);
    return { kind, key: c };
  }
  const b = bodyOf();
  if (b) return { kind, key: `body:${b}` };
  if (kind !== 'material') { const c = compOf(); if (c) return { kind, key: `comp:${c}` }; }
  fail(`No ${kind === 'material' ? 'body' : 'body or component'} "${s}"`);
  return null;
}

/** document's config_* actions. */
export async function configDocument(api, o) {
  const app = api.app;
  await api.prepare();
  const a = o.action;
  if (a === 'config_list') {
    const t = app.cfgTable();
    const ins = Object.entries(app.doc.data.comps || {}).filter(([id, s]) => s?.design?.table && app.compById(id)).map(([id, s]) => configView(app, s.design.table, id));
    if (!t && !ins.length) return { configurations: [], note: 'This design has no configurations: config_add makes the table' };
    return { ...(t ? configView(app, t) : {}), ...(t ? { drawing_table: app.configDrawingTable() } : {}), ...(ins.length ? { inserted_designs: ins } : {}) };
  }
  if (a === 'config_add') {
    if (!app.cfgTable()) app.cfgEdit('Configure design', (t, doc) => { doc.data.configs = C.newTable(); });
    const t = app.cfgTable();
    if (o.name === undefined && t.rows.length === 1 && !t.columns.length && !o.copy_of && !o.part_number && !o.description) return { made_table: true, ...configView(app) };
    let made = null;
    try { app.cfgEdit('Add configuration', (tt) => { made = C.addRow(tt, { name: o.name, copyOf: o.copy_of, partNumber: o.part_number, description: o.description }); }); } catch (e) { fail(e.message); }
    return { added: made.name, ...configView(app) };
  }
  const t = needTable(app);
  if (a === 'config_switch') {
    if (!o.name) fail('name: the configuration to make active');
    let r;
    try { r = await app.switchConfig(o.name, { comp: o.component ? app.findComp(o.component) : null }); } catch (e) { fail(e.message); }
    if (!r.ok) fail(`Not switched: ${r.failures.map(words).join('; ')}`);
    await api.settle();
    // switched, but the model may not build at this size: the steps that fail and why
    const broken = app.failingSteps();
    return { active: r.row, ...(broken.length ? { failing_steps: broken.map((b) => ({ feature: b.name, message: b.message })), note: `${broken.length} step${broken.length === 1 ? '' : 's'} fail in ${r.row}: fix the values (config_set) or switch back` } : {}) };
  }
  if (a === 'config_delete') {
    const r = C.findRow(t, o.name) || fail(`No configuration "${o.name}"`);
    try { app.cfgEdit('Delete configuration', (tt) => C.deleteRow(tt, r.id)); } catch (e) { fail(e.message); }
    return { deleted: r.name, configurations: app.cfgTable().rows.map((x) => x.name) };
  }
  if (a === 'config_column') {
    const kind = CONFIG_ASPECTS[o.aspect] || fail(`aspect: one of ${Object.keys(CONFIG_ASPECTS).join(', ')}`);
    const targets = kind === 'sheetRule' ? [null] : [].concat(o.targets ?? o.target ?? []);
    if (!targets.length) fail('targets: what the columns change (parameter names, step names, body or component names, joints)');
    const cols = targets.map((x) => targetCol(app, kind, x));
    let made;
    try { made = app.cfgAddColumns(cols); } catch (e) { fail(e.message); }
    return { added: made.map((c) => C.columnLabel(app.doc.data, c, app.cfgNames())), ...configView(app) };
  }
  if (a === 'config_set') {
    const r = C.findRow(t, o.name ?? o.configuration) || fail(`name: a configuration (${t.rows.map((x) => x.name).join(', ')})`);
    const cells = o.cells && typeof o.cells === 'object' ? Object.entries(o.cells) : [[o.column, o.value]];
    if (!cells.length || cells.some(([k]) => k === undefined)) fail('column and value (or cells: {column: value})');
    const done = [];
    for (const [k, v] of cells) {
      const key = String(k).trim().toLowerCase();
      if (key === 'name') { try { app.cfgEdit('Rename configuration', (tt) => C.renameRow(tt, r.id, v)); } catch (e) { fail(e.message); } done.push('Name'); continue; }
      if (key === 'part number' || key === 'part_number') { app.cfgEdit('Part number', (tt) => { C.rowById(tt, r.id).partNumber = String(v ?? '').trim(); }); done.push('Part Number'); continue; }
      if (key === 'description') { app.cfgEdit('Description', (tt) => { C.rowById(tt, r.id).description = String(v ?? '').trim(); }); done.push('Description'); continue; }
      const col = columnOf(app, t, k);
      try { await app.cfgSetCell(r.id, col.id, v); } catch (e) { fail(`${r.name}: ${e.message}`); }
      done.push(C.columnLabel(app.doc.data, col, app.cfgNames()));
    }
    await api.settle();
    return { set: done, configuration: r.name, active: C.activeRow(app.cfgTable())?.name, ...configView(app) };
  }
  if (a === 'config_rules') {
    const rules = [].concat(o.rules ?? []).map((x) => String(x).trim()).filter(Boolean);
    rules.forEach((x, k) => { try { C.parseRule(x); } catch (e) { fail(`Rule ${k + 1}: ${e.message}`); } });
    app.cfgEdit('Configuration rules', (tt) => { tt.rules = rules; });
    const trial = JSON.parse(JSON.stringify(app.cfgTable()));
    const fails = C.checkAllRows(app.doc.data, trial, app.cfgRuleOpts());
    return { rules, failures: fails.map(words) };
  }
  if (a === 'config_check') {
    const r = await app.cfgCheckRules();
    await api.settle();
    return { rules: r.rules, values_set_by_rules: r.driven, failures: r.failures.map(words) };
  }
  if (a === 'config_paste') {
    if (!o.csv) fail('csv: rows as CSV (or tab separated) with a heading line: Name, Part Number, Description, then column headings');
    let r;
    try { r = await app.cfgPasteRows(String(o.csv)); } catch (e) { fail(e.message); }
    await api.settle();
    return { added: r.added, changed: r.changed, ...configView(app) };
  }
  if (a === 'config_remove') {
    app.removeConfigurations();
    return { removed: true, note: 'The design keeps the values of the configuration that was active' };
  }
  fail(`action: one of ${CONFIG_DOC_ACTIONS.join(', ')}`);
  return null;
}

/** component's insert_configured / configuration. */
export async function configComponent(api, o) {
  const app = api.app;
  await api.prepare();
  if (o.action === 'insert_configured') {
    const file = checkPath(o.path, ['.ac3d', '.jdcad']);
    let f;
    try { f = await host.openPath(file); } catch (e) { fail(`Could not read ${file}: ${e.message}`); }
    const into = o.parent === undefined ? undefined : app.findComp(o.parent);
    const name = String(file).split(/[\\/]/).pop().replace(/\.(ac3d|jdcad)$/i, '');
    let r;
    try { r = await app.insertDesignText(f.text, { name, file, row: o.configuration || null, parent: into }); } catch (e) { fail(e.message); }
    await api.settle();
    return { inserted: app.compLabel(r.comp), configuration: r.configuration, steps: r.steps, ...(r.configuration ? { configurations: app.doc.data.comps[r.comp].design.table.rows.map((x) => x.name) } : { note: 'That design has no configurations' }) };
  }
  // configuration: the instance's configuration
  const id = app.findComp(o.component) || fail('component: the inserted design\'s component');
  const t = app.doc.data.comps?.[id]?.design?.table || fail(`${app.compLabel(id)} is no inserted configured design`);
  if (!o.configuration) return configView(app, t, id);
  let r;
  try { r = await app.switchConfig(o.configuration, { comp: id }); } catch (e) { fail(e.message); }
  if (!r.ok) fail(`Not switched: ${r.failures.map(words).join('; ')}`);
  await api.settle();
  return { component: app.compLabel(id), configuration: r.row };
}

/** export format "configurations": path = a folder. */
export async function configExport(api, o) {
  const app = api.app;
  await api.prepare();
  needTable(app);
  const folder = String(o.path ?? '').trim();
  if (!/^([a-zA-Z]:[\\/]|\\\\[^\\?.]|\/)/.test(folder)) fail('path: the absolute folder the files go in');
  const files = [].concat(o.files ?? ['step']).map((x) => (x === 'flat_dxf' ? 'dxf' : x));
  for (const k of files) if (!['step', 'stl', 'dxf'].includes(k)) fail('files: step, stl and / or flat_dxf');
  let r;
  try { r = await app.exportConfigurations({ rows: o.configurations || null, kinds: files, folder, overwrite: !!o.overwrite }); } catch (e) { fail(e.message); }
  return { folder, files: r.files, ...(r.skipped.length ? { skipped: r.skipped } : {}) };
}
