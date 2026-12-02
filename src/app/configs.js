// Configurations (0.113.0 c114c): the app's side of src/doc/configs.js. Configure makes the design's table (and opens
// the CONFIGURATIONS window, src/ui/configTable.js); switching the active configuration writes its row into the design
// and rebuilds it as one undo step (its rules checked first: a rule that fails names the row and why, and nothing
// changes); an edit made outside the table while a configuration is active asks whether it changes this configuration
// only or all of them; Insert Design puts a configured design (a file) into this one as a component and its
// configuration is picked per instance; Export Configurations writes each row (or all) to STEP / STL / flat pattern DXF
// in one go. Installed onto App.prototype like clipboard.js.
import { App } from './App.js';
import { uid } from '../core/events.js';
import { toast, ask } from '../ui/dom.js';
import { host } from '../io/host.js';
import * as C from '../doc/configs.js';
import { Doc } from '../doc/document.js';
import { pasteClip } from '../doc/clipboard.js';
import { appearanceById, APPEARANCES } from '../render/appearances.js';
import { materialById, findMaterial } from '../parts/materials.js';
import { libraryRules, STANDARDS } from '../sheet/rules.js';
import { flatToDXF } from '../sheet/flat.js';
import { stepNames } from '../fab/names.js'; // (c119w: not the fab check)

const P = App.prototype;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The design's configuration table, or null (a design with no configurations). */
P.cfgTable = function () { return C.tableOf(this.doc.data); };

/** What the pure module asks of the app: names as shown, lookups by name, records to copy in. */
P.cfgNames = function () {
  return (kind, id) => {
    if (kind === 'comp') { try { return this.compById(id) ? this.compLabel(id) : null; } catch { return null; } }
    return this.doc.data.bodies?.[id]?.name || this.vp.bodies.get(id)?.name || null;
  };
};
P.cfgLookups = function () {
  const lc = (s) => String(s).trim().toLowerCase();
  return {
    appearance: (s) => {
      if (appearanceById(s) || this.doc.data.appearances?.[s]) return s;
      const own = Object.entries(this.doc.data.appearances || {}).find(([, r]) => lc(r?.name || '') === lc(s));
      return own ? own[0] : APPEARANCES.find((a) => lc(a.name) === lc(s))?.id || null;
    },
    material: (s) => findMaterial(s)?.id || null,
    rule: (s) => libraryRules(this.prefs).find((r) => r.id === s || lc(r.name) === lc(s))?.id || null,
  };
};
P.cfgCellNames = function () {
  return {
    appearance: (id) => this.appearanceRecord(id)?.name || appearanceById(id)?.name || id,
    material: (id) => materialById(id)?.name || id,
    rule: (id) => libraryRules(this.prefs).find((r) => r.id === id)?.name || id,
  };
};
P.cfgOpts = function () {
  return {
    appearanceRecord: (id) => this.appearanceRecord(id) || appearanceById(id),
    ruleRecord: (id) => libraryRules(this.prefs).find((r) => r.id === id) || null,
  };
};
const fmtSide = (app) => (v) => (v.text !== undefined ? `'${v.text}'` : v.dim ? app.fmtLen(v.value) : v.angle ? `${Math.round(v.value * 1e4) / 1e4}°` : String(Math.round(v.value * 1e4) / 1e4));
P.cfgRuleOpts = function () { return { names: this.cfgNames(), fmt: fmtSide(this), lookups: this.cfgLookups(), opts: this.cfgOpts() }; };

/** The design's table and the inserted designs' tables: [{table, comp (null = this design), label}]. */
P.cfgTables = function () {
  const out = [];
  const own = this.cfgTable();
  if (own) out.push({ table: own, comp: null, label: this.doc.name });
  for (const [id, st] of Object.entries(this.doc.data.comps || {})) if (st?.design?.table && this.compById(id)) out.push({ table: st.design.table, comp: id, label: this.compLabel(id) });
  return out;
};

/** A table change that leaves the design as it is (names, part numbers, rules, a column added): one undo step. */
P.cfgEdit = function (label, mutate) {
  this._cfgBusy = true;
  try { this.editState(label, (doc) => mutate(C.tableOf(doc.data), doc)); } finally { this._cfgBusy = false; }
  this.emit('configs');
};

/** A table change that changes the design (the active row's cells, a switch): one undo step, the model rebuilt. */
P.cfgCommit = async function (label, mutate) {
  this._cfgBusy = true;
  try { return await this.commit(label, (doc) => mutate(doc), 0); } finally { this._cfgBusy = false; this.emit('configs'); }
};

/** Configure: the design's table made (the Default row holding the design as it is) and the window opened. */
P.configure = async function () {
  if (this.mode === 'sketch') await this.exitSketchMode(true);
  if (!this.cfgTable()) this.cfgEdit('Configure design', (t, doc) => { doc.data.configs = C.newTable(); });
  const { openConfigTable } = await import('../ui/configTable.js');
  return openConfigTable(this);
};

/** Remove Configurations: the table goes, the design keeps the active configuration's values. */
P.removeConfigurations = function () {
  if (!this.cfgTable()) return false;
  this.cfgEdit('Remove configurations', (t, doc) => { delete doc.data.configs; });
  return true;
};

/**
 * Make a row of a table the active one (`comp`: an inserted design's instance; null: this design). The rules are run
 * first: a driving rule writes its cells, a test that fails stops the switch and names the row and why (returned).
 * -> {ok, failures, row}.
 */
P.switchConfig = async function (rowRef, { comp = null } = {}) {
  const t0 = comp ? this.doc.data.comps?.[comp]?.design?.table : this.cfgTable();
  if (!t0) throw new Error(comp ? `${this.compLabel(comp)} has no configurations` : 'This design has no configurations: Configure adds them');
  const row0 = C.findRow(t0, rowRef);
  if (!row0) throw new Error(`No configuration "${rowRef}" (there are: ${t0.rows.map((r) => r.name).join(', ')})`);
  // the rules on a copy first: a failure changes nothing and leaves no undo step
  const trial = JSON.parse(JSON.stringify(t0));
  const pre = C.runRules(this.doc.data, trial, row0.id, this.cfgRuleOpts());
  if (pre.failures.length) return { ok: false, failures: pre.failures, row: row0.name };
  const label = comp ? `${this.compLabel(comp)}: configuration ${row0.name}` : `Configuration ${row0.name}`;
  await this.cfgCommit(label, (doc) => {
    const t = comp ? doc.data.comps[comp].design.table : C.tableOf(doc.data);
    C.runRules(doc.data, t, row0.id, this.cfgRuleOpts());
    C.applyRow(doc.data, t, row0.id, this.cfgOpts());
  });
  return { ok: true, failures: [], row: row0.name, broken: this.failingSteps() };
};

/** The steps that fail as the design is now (rolled back and suppressed ones left out): [{ name, message }]. */
P.failingSteps = function () {
  const out = [];
  this.doc.features.forEach((f, i) => {
    if (i >= this.doc.marker || f.suppressed) return;
    const s = this.regen?.status?.get(f.id);
    if (s?.status === 'error') out.push({ name: f.name, message: s.message || '' });
  });
  return out;
};

/** The switch in the UI: a failure said as a toast (every rule that fails, the first in full). */
P.switchConfigUI = async function (rowRef, o = {}) {
  try {
    const r = await this.switchConfig(rowRef, o);
    if (!r.ok) toast(`${C.failureWords(r.failures[0])}${r.failures.length > 1 ? ` (and ${plural(r.failures.length - 1, 'more rule')})` : ''}`, 'error', 7000);
    // switched, but the model does not build at this size: the steps that fail, the first with its message
    else if (r.broken?.length) toast(`Configuration ${r.row}: ${plural(r.broken.length, 'step')} ${r.broken.length === 1 ? 'fails' : 'fail'}: ${r.broken[0].name}${r.broken[0].message ? ` (${r.broken[0].message.replace(/\.$/, '')})` : ''}${r.broken.length > 1 ? `, ${r.broken.slice(1, 4).map((b) => b.name).join(', ')}${r.broken.length > 4 ? '…' : ''}` : ''}`, 'warn', 9000);
    return r;
  } catch (e) { toast(e.message, 'error'); return { ok: false, failures: [], error: e.message }; }
};

/**
 * A cell set (the grid, a paste, the AI). The active row's cell is written into the design as well (the model
 * rebuilt); another row's only into the table. Checked first: a parameter's value must work out in the design.
 */
P.cfgSetCell = async function (rowRef, colId, text, { comp = null } = {}) {
  const t = comp ? this.doc.data.comps?.[comp]?.design?.table : this.cfgTable();
  const row = C.findRow(t, rowRef), col = C.colById(t, colId);
  if (!row) throw new Error('No such configuration');
  if (!col) throw new Error('No such column');
  const v = C.parseCell(this.doc.data, col, text, this.cfgLookups());
  const bad = C.cellProblem(this.doc, col, v);
  if (bad) throw new Error(bad);
  if (C.sameValue(col, row.cells[col.id], v)) return false;
  const label = `${row.name}: ${C.columnLabel(this.doc.data, col, this.cfgNames())}`;
  const tableOf = (doc) => (comp ? doc.data.comps[comp].design.table : C.tableOf(doc.data));
  if (row.id === t.active) {
    await this.cfgCommit(label, (doc) => {
      const tt = tableOf(doc);
      tt.rows.find((r) => r.id === row.id).cells[col.id] = v;
      C.applyValue(doc.data, col, v, this.cfgOpts());
    });
  } else {
    this._cfgBusy = true;
    try { this.editState(label, (doc) => { tableOf(doc).rows.find((r) => r.id === row.id).cells[col.id] = v; }); } finally { this._cfgBusy = false; }
    this.emit('configs');
  }
  return true;
};

/** Add columns: [{kind, key, joint?}]; every row takes the design's value now. -> the columns added. */
P.cfgAddColumns = function (list) {
  const t = this.cfgTable();
  if (!t) throw new Error('This design has no configurations: Configure adds them');
  const made = [];
  const errs = [];
  this.cfgEdit(list.length === 1 ? 'Add configuration column' : 'Add configuration columns', (tt, doc) => {
    for (const c of list) { try { made.push(C.addColumn(doc.data, tt, c)); } catch (e) { errs.push(e.message); } }
    if (!made.length) throw new Error(errs[0] || 'Nothing to add');
  });
  if (errs.length) toast(errs.join(' · '), 'warn', 5000);
  return made;
};

// ===================================================================== edits made outside the table
/**
 * After a change made outside the table (Change Parameters, a timeline step suppressed, a body hidden, a material ...)
 * while a configuration is active: the values the table drives that changed are kept in the active row, or in every
 * row — asked; an AI call keeps them in the active row and does not ask. Part of the same undo step (written into the
 * table without a step of its own).
 */
P.configAfterEdit = function () {
  if (this._cfgBusy || this._cfgAsking) return;
  // (Isolate hides the rest for a look: never a configured value)
  const now = () => C.drift(this.doc.data, this.cfgNames()).filter((x) => !(this.doc.isolation && x.col.kind === 'visible'));
  const d = now();
  if (!d.length) return;
  const doc = this.doc;
  const keep = (scope) => {
    if (this.doc !== doc) return;
    C.keepDrift(now(), scope);
    doc.dirty = true;
    this.setTitle?.();
    this.emit('configs');
  };
  if (this.automation?.active) { keep('row'); return; }
  const names = (x) => (x.comp ? `${x.label} (${this.compLabel(x.comp)})` : x.label);
  const rowName = (x) => C.activeRow(x.table)?.name || '';
  const list = d.slice(0, 6).map((x) => `${names(x)}: ${x.col.kind === 'suppress' || x.col.kind === 'visible' ? (x.now ? 'On' : 'Off') : String(x.now) || 'None'}`).join('\n');
  const where = [...new Set(d.map(rowName))].join(', ');
  this._cfgAsking = true;
  ask('Change configured values', `${d.length === 1 ? 'This value is' : 'These values are'} set by the configuration table (the active configuration: ${where}):\n${list}${d.length > 6 ? `\n… and ${d.length - 6} more` : ''}\n\nChange the active configuration only, or every configuration?`,
    [{ key: 'row', label: 'This Configuration Only', primary: true }, { key: 'all', label: 'All Configurations' }], { key: 'modal:CONFIGURED VALUES' })
    .then((k) => { this._cfgAsking = false; keep(k === 'all' ? 'all' : 'row'); });
};

// ===================================================================== inserting a configured design
/**
 * Insert Design: a design (its file's text) put into this one as a component of its own — every step of its timeline,
 * its parameters (its own: never shared with this design's), files, rules and looks — at the configuration asked
 * (default: its Default). One undo step. -> {comp, steps, configuration}.
 */
P.insertDesignText = async function (text, { name = '', file = '', row = null, parent } = {}) {
  let src;
  try { src = Doc.parse(text); } catch (e) { throw new Error(`Not an AlmostCAD design: ${e.message}`); }
  const dn = name || src.name || 'Design';
  const t = C.tableOf(src.data);
  const r = t ? (row ? C.findRow(t, row) : C.defaultRow(t)) : null;
  if (t && row && !r) throw new Error(`${dn} has no configuration "${row}" (it has: ${t.rows.map((x) => x.name).join(', ')})`);
  const clip = C.designClip(src.data, src.assets, { rowId: r?.id || null, name: dn });
  const into = parent !== undefined ? parent : this.doc.activeComp;
  let out = null;
  this._cfgBusy = true;
  try {
    await this.commit(`Insert ${dn}`, (doc) => {
      const f = doc.addFeature({ id: uid('component'), type: 'component', name: doc.nextName('Component'), parent: into || null, comp: into || null, comps: [{ name: dn, bodies: [] }] });
      const cid = `${f.id}#0`;
      const res = pasteClip(doc, clip, { activeComp: cid, shareUser: false });
      const st = doc.compState(cid);
      st.name = this.compNameTaken?.(dn) ? freeCompName(this, dn) : dn;
      if (t) {
        const table = C.translateTable(t, res.fids, res.pmap);
        table.active = r.id;
        st.design = { name: dn, file: file || '', table };
      } else st.design = { name: dn, file: file || '', table: null };
      out = { comp: cid, steps: res.count, configuration: r?.name || null };
    }, this.doc.marker);
  } finally { this._cfgBusy = false; }
  this.emit('configs');
  return out;
};
function freeCompName(app, base) { for (let k = 2; ; k++) if (!app.compNameTaken(`${base} ${k}`)) return `${base} ${k}`; }

/** Insert Design… from the ribbon: pick a design file, then its configuration (when it has any). */
P.insertDesign = async function () {
  if (this.mode === 'sketch') await this.exitSketchMode(true);
  const f = await host.importFile({ filters: [{ name: 'AlmostCAD design (*.ac3d, *.jdcad)', extensions: ['ac3d', 'jdcad'] }], binary: false });
  if (!f) return null;
  let src;
  try { src = Doc.parse(f.text); } catch (e) { toast(`Could not read ${f.name}: ${e.message}`, 'error'); return null; }
  const name = String(f.name || src.name).replace(/\.(ac3d|jdcad)$/i, '') || src.name;
  const t = C.tableOf(src.data);
  let row = null;
  if (t) {
    const { pickConfiguration } = await import('../ui/configTable.js');
    row = await pickConfiguration(this, { name, table: t });
    if (!row) return null;
  }
  try {
    const r = await this.insertDesignText(f.text, { name, file: f.path || f.name, row });
    toast(`${name}${r.configuration ? ` (${r.configuration})` : ''} inserted: ${plural(r.steps, 'step')} in its own component`, 'ok', 3500);
    return r;
  } catch (e) { toast(e.message, 'error'); return null; }
};

/** The configuration rows for an inserted design's component menu (a check on the one it shows). */
P.instanceConfigItems = function (compId) {
  const t = this.doc.data.comps?.[compId]?.design?.table;
  if (!t || this.workspace !== 'design') return [];
  return [{ sep: true }, ...t.rows.map((r) => ({ label: `Configuration: ${r.name}`, icon: 'configure', checked: () => t.active === r.id, action: () => this.switchConfigUI(r.id, { comp: compId }) }))];
};

// ===================================================================== the bill of materials
/**
 * Inserted designs in the bill of materials: one row per design and configuration (its part number and description
 * from the row; {Name} in them is the instance's parameter), the instances of the same one counted together. Their
 * bodies are taken (not listed again as bodies).
 */
P.configuredBomRows = function (taken) {
  const groups = new Map();
  for (const [id, st] of Object.entries(this.doc.data.comps || {})) {
    if (!st?.design || !this.compById(id)) continue;
    const bodies = this.compBodies(id).filter((b) => !taken.has(b));
    if (!bodies.length) continue;
    const r = st.design.table ? C.activeRow(st.design.table) : null;
    const pn = r ? C.expandText(this.doc, r.partNumber) : '';
    const desc = (r && C.expandText(this.doc, r.description)) || `${st.design.name}${r ? ` ${r.name}` : ''}`;
    const key = `${st.design.name}|${r?.name || ''}|${pn}|${desc}`;
    let g = groups.get(key);
    if (!g) { g = { qty: 0, desc, detail: pn ? `P/N ${pn}` : (r ? r.name : ''), material: '', wEach: null, wTotal: null, bodyIds: [], icon: 'insert-config' }; groups.set(key, g); }
    g.qty += 1;
    g.bodyIds.push(...bodies);
    for (const b of bodies) taken.add(b);
  }
  return [...groups.values()].sort((a, b) => a.desc.localeCompare(b.desc, undefined, { numeric: true }));
};

// ===================================================================== export every configuration
/**
 * Export Configurations: each row asked for (default all) put into the design in turn, rebuilt and written out —
 * STEP and / or STL of the bodies shown, a flat pattern DXF of every sheet metal body — named from the design and the
 * row ("Plate 30x14.step"); the design goes back to the configuration it showed (nothing changes, no undo step).
 * folder: where (desktop); null in a browser = each file downloads. -> {files: [names], skipped: [words]}.
 */
P.exportConfigurations = async function ({ rows = null, kinds = ['step'], folder = null, overwrite = false, progress } = {}) {
  const t = this.cfgTable();
  if (!t) throw new Error('This design has no configurations: Configure adds them');
  const list = rows?.length ? rows.map((x) => { const r = C.findRow(t, x); if (!r) throw new Error(`No configuration "${x}"`); return r; }) : t.rows.slice();
  const ks = [...new Set(kinds)].filter((k) => ['step', 'stl', 'dxf'].includes(k));
  if (!ks.length) throw new Error('Pick what to write: STEP, STL or flat pattern DXF');
  await this.cancelCommand?.();
  if (this.mode === 'sketch') await this.exitSketchMode(true);
  const doc = this.doc;
  const saved = JSON.stringify(doc.data), dirty = doc.dirty, edited = doc.edited;
  const sep = folder && folder.includes('\\') ? '\\' : '/';
  const files = [], skipped = [];
  const write = async (name, data) => {
    const path = folder ? `${folder.replace(/[\\/]+$/, '')}${sep}${name}` : name;
    if (folder && !overwrite && (await host.fileExists(path))) { skipped.push(`${name} is already there`); return; }
    await host.writeFile({ path, data, overwrite: !!overwrite });
    files.push(name);
  };
  this._cfgBusy = true;
  this._cfgExporting = true;
  try {
    for (const [k, r] of list.entries()) {
      progress?.(k, list.length, r.name);
      const data = JSON.parse(saved);
      const tt = C.tableOf(data);
      C.applyRow(data, tt, r.id, this.cfgOpts());
      doc.data = data;
      doc._paramCache = null;
      await this.regenerate(0);
      const index = doc.marker - 1;
      const shown = (this.bodyList || []).filter((b) => this.bodyShown(b.id)).map((b) => b.id);
      if (!shown.length) { skipped.push(`${r.name}: no bodies shown`); continue; }
      if (ks.includes('step')) await write(C.exportName(doc.name, r.name, 'step'), (await this.kernel.call('exportSTEP', { index, ids: shown, names: stepNames(this, shown) })).text);
      if (ks.includes('stl')) await write(C.exportName(doc.name, r.name, 'stl'), (await this.kernel.call('exportSTL', { index, ids: shown })).bytes);
      if (ks.includes('dxf')) {
        const sheets = (this.bodyList || []).filter((b) => b.meta?.sheet && shown.includes(b.id));
        if (!sheets.length) skipped.push(`${r.name}: no sheet metal body to flatten`);
        const std = STANDARDS.dxf;
        for (const b of sheets) {
          let fp;
          try { fp = await this.kernel.call('flatPattern', { index, bodyId: b.id, stationary: doc.data.flatPatterns?.[this.flatKey?.(b.id) ?? b.id]?.stationary || null, mesh: false }); }
          catch (e) { skipped.push(`${r.name}: ${doc.bodyState(b.id).name || b.id} does not unfold (${e.message})`); continue; }
          const bn = doc.bodyState(b.id).name || b.nameHint || b.id;
          const text = flatToDXF(fp, { align: true, origin: 'min', units: 'in', bends: std.includeBends, extents: false, notes: std.includeNotes, mark: std.etch?.partMark ? `${bn} ${r.name}` : '', bendMarks: !!std.etch?.bendMarks });
          await write(C.exportName(doc.name, r.name, 'dxf', sheets.length > 1 ? bn : ''), text);
        }
      }
    }
  } finally {
    doc.data = JSON.parse(saved);
    doc._paramCache = null;
    doc.dirty = dirty;
    doc.edited = edited;
    await this.regenerate(0);
    this._cfgBusy = false;
    this._cfgExporting = false;
    this.setTitle?.();
  }
  return { files, skipped };
};

/** For the drawing round: the configuration table as a drawing shows it (headings and rows of words). */
P.configDrawingTable = function () {
  const t = this.cfgTable();
  return t ? C.drawingTable(this.doc.data, t, { names: this.cfgNames(), cellNames: this.cfgCellNames(), doc: this.doc }) : null;
};

/** Rows pasted (CSV or a spreadsheet's copy): changed by name, new names added; the active row's values go into the design. */
P.cfgPasteRows = async function (text) {
  if (!this.cfgTable()) throw new Error('This design has no configurations: Configure adds them');
  let res = null;
  await this.cfgCommit('Paste configurations', (doc) => {
    const t = C.tableOf(doc.data);
    res = C.pasteRows(doc.data, t, text, { names: this.cfgNames(), lookups: this.cfgLookups(), doc });
    C.applyRow(doc.data, t, t.active, this.cfgOpts());
  });
  return res;
};

/** Check Rules: every row through the rules (the values driving rules set are filled in). -> {rules, failures, driven}. */
P.cfgCheckRules = async function () {
  const t0 = this.cfgTable();
  if (!t0) throw new Error('This design has no configurations: Configure adds them');
  if (!t0.rules?.length) return { rules: 0, failures: [], driven: 0 };
  // on a copy first: when the rules set nothing new, no undo step is made
  const trial = JSON.parse(JSON.stringify(t0));
  const o = this.cfgRuleOpts();
  const results = trial.rows.map((r) => C.runRules(this.doc.data, trial, r.id, o));
  const failures = results.flatMap((x) => x.failures);
  const changed = JSON.stringify(trial.rows) !== JSON.stringify(t0.rows);
  const driven = results.reduce((a, x) => a + x.driven.length, 0);
  if (changed) {
    await this.cfgCommit('Apply configuration rules', (doc) => {
      const t = C.tableOf(doc.data);
      t.rows = trial.rows;
      C.applyRow(doc.data, t, t.active, this.cfgOpts());
    });
  }
  return { rules: t0.rules.length, failures, driven: changed ? driven : 0 };
};
