// (0.113.0 c114i) Files from other CAD programs and from scanners / 3D print sites, and files for them:
//   Insert CAD File… (STEP, IGES, BREP; a STEP assembly's parts as components) and Insert STEP… (the same, STEP only),
//   Insert Mesh… (STL, OBJ, 3MF as mesh bodies), Convert Mesh (a closed mesh a solid of flat faces), Export IGES… /
//   BREP… / 3MF… / OBJ… and Export STL… with its refinement, File > Open of all of them (a new design holding the file),
//   drag and drop, the browser's Meshes folder, Measure / Project / Section Analysis on mesh bodies.
// The geometry is the engine's (kernel/exchange.js, kernel/features/meshes.js); the files' own reading and writing is
// src/io (iges.js, meshfiles.js, stepAssembly.js).
import { FeatureCommand, inputError } from './feature.js';
import { CommandDialog } from '../ui/dialog.js';
import { h, iconEl, toast } from '../ui/dom.js';
import { host, ALL_FILTER, OPEN_FILTER } from '../io/host.js';
import { Doc } from '../doc/document.js';
import { uid } from '../core/events.js';
import { addDesignTab, WORKSPACES } from './index.js';
import { MeasureCmd, SectionCmd, setSection } from './construct.js';
import { ProjectTool } from '../sketch/tools.js';
import '../doc/formatResolvers.js';
import {
  formatOf, kindOf, isBinaryFormat, stem, unitScale, unitWord, isUnit, UNIT_OPTIONS, FORMATS,
  OPENABLE_FILTER, CAD_FILTER, MESH_FILTER, STEP_FILTER, IGES_FILTER, BREP_FILTER, STL_FILTER, OBJ_FILTER, THREEMF_FILTER,
} from '../io/formats.js';
import { readMeshFile, packMeshes, unpackMeshes, writeSTL, writeOBJ, write3MF } from '../io/meshfiles.js';
import { meshStats, transformMesh, scaleMatrix } from '../io/meshops.js';
import { safeName } from '../fab/package.js';

const dec = new TextDecoder();
const textOf = (bytes) => { const s = dec.decode(bytes); return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s; };
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const btn = (label, icon, onclick) => h('button', { class: 'btn small', onclick }, iconEl(icon), label);

/** How a file AlmostCAD has been handed reads: { name, path, format, kind, text | bytes }. */
export function fileRecord(f) {
  const name = f.name || String(f.path || '').split(/[\\/]/).pop() || 'file';
  const format = formatOf(name);
  if (!format) throw new Error(`${name} is not a file AlmostCAD opens (designs, STEP, IGES, BREP, STL, OBJ or 3MF)`);
  const out = { name, path: f.path || null, format, kind: FORMATS[format].kind };
  if (f.bytes) { if (isBinaryFormat(name)) out.bytes = f.bytes; else out.text = textOf(f.bytes); } else out.text = f.text ?? '';
  if (isBinaryFormat(name) && !out.bytes) out.bytes = new TextEncoder().encode(out.text);
  return out;
}

/** A file chosen in a window (as bytes when its kind needs it). */
async function chooseFile(filters) {
  const f = await host.importFile({ filters: [...filters, ALL_FILTER], binary: true });
  return f ? fileRecord(f) : null;
}

/** A file read by its absolute path (the AI tools' "file" input); a path that cannot be read says what to give instead. */
async function fileAtPath(p, what) {
  const path = typeof p === 'string' ? p.trim() : '';
  if (!path) throw inputError(`file: the absolute path of the ${what} file to insert, as a string (e.g. "C:\\Users\\me\\Parts\\Bracket.${what === 'mesh' ? 'stl' : 'step'}")`);
  let f;
  try { f = await host.openPath(path); } catch (e) { throw inputError(`file: ${path} could not be read (${String(e.message || e).replace(/\.$/, '')}): give the absolute path of a ${what} file on this PC`); }
  return fileRecord(f);
}

/** The AI tools' "file" input of an Insert command: read by path, used as a person's chosen file, refused in words. */
function fileInput(cmd, row, what, hint) {
  return {
    id: 'file', type: 'custom', label: 'File', valid: () => !!cmd.file, row, first: true, hint,
    apply: async (v) => {
      cmd.fileWhy = '';
      await cmd.useFile(await fileAtPath(v, what));
      if (!cmd.file) throw inputError(`file: ${cmd.fileWhy || `${v} could not be used`}`);
    },
  };
}

/** A dialog's info line with its words, hidden while it has none. */
const sayIn = (el, text) => { el.textContent = text; el.style.display = text ? '' : 'none'; };
const prefsOf = (app) => (app.prefs.fileFormats ||= {});
const remember = (app, key, v) => { prefsOf(app)[key] = v; app.savePrefs?.(); };
const fmtSize = (app, bb) => (bb ? [0, 1, 2].map((i) => app.fmtLen(bb.max[i] - bb.min[i])).join(' x ') : '');

// ======================================================================== Insert CAD File (STEP, IGES, BREP)
const CAD_UNITS = (format, fileUnit) => (format === 'step' ? [{ value: 'file', label: 'From File' }]
  : format === 'iges' ? [{ value: 'file', label: `From File${fileUnit ? ` (${unitWord(fileUnit)})` : ''}` }, ...UNIT_OPTIONS] : UNIT_OPTIONS);

export class InsertCadCmd extends FeatureCommand {
  get title() { return `${this.editing ? 'EDIT ' : ''}${String(this.def.label).replace(/…$/, '')}`.toUpperCase(); }

  async start() {
    // a person starts with the file (as Insert STEP always did); a tool call gives it as an input, an edit has it
    if (!this.editing && !this.app.automationOpening && !this.args?.file) {
      this.pre = await chooseFile(this.def.only === 'step' ? [STEP_FILTER] : [CAD_FILTER]);
      if (!this.pre) return;
    } else if (this.args?.file) this.pre = this.args.file;
    return super.start();
  }

  async build(d, f) {
    const app = this.app;
    this.file = null; // { name, format, text, info }
    this.reading = 0;
    const choose = btn('Choose File…', 'open', async () => { const r = await chooseFile(this.def.only === 'step' ? [STEP_FILTER] : [CAD_FILTER]); if (r) await this.useFile(r); });
    const row = d.custom(h('div', { class: 'btn-row' }, choose));
    this.dlg.inputs.set('file', fileInput(this, row, this.def.only === 'step' ? 'STEP' : 'STEP, IGES or BREP',
      this.def.only === 'step' ? 'Absolute path of the STEP file (.step, .stp) to insert' : 'Absolute path of the STEP (.step, .stp), IGES (.igs, .iges) or BREP (.brep) file to insert'));
    this.status = d.info('');
    this.say('');
    this.units = d.dropdown('units', 'Units', UNIT_OPTIONS, 'mm');
    this.units.hint = 'IGES: file (the file\'s own, default) or mm / cm / m / in / ft to read its numbers in; BREP (it carries none): mm (default), cm, m, in or ft; STEP: always the file\'s own';
    this.assembly = d.check('assembly', 'Keep Assembly Structure', f ? !!f.assembly : true);
    this.assembly.hint = 'STEP: an assembly\'s parts come in as components with their names and placements (default true)';
    d.onChange((id) => { if (id === 'units') this.inspect(); });
    if (f) {
      const text = app.doc.asset(f.asset) ?? f.data;
      if (text) await this.useFile({ name: `${f.fileName || f.name}.${FORMATS[f.format || 'step'].ext[0]}`, format: f.format || 'step', kind: 'cad', text }, { units: f.units || 'raw' });
    } else if (this.pre) await this.useFile(this.pre);
    this.layout();
  }

  /** The rows a file of this kind uses: Units for IGES and BREP, Keep Assembly Structure for a STEP assembly. */
  layout() {
    const fmt = this.file?.format;
    this.dlg.show('units', fmt === 'iges' || fmt === 'brep');
    this.dlg.show('assembly', fmt === 'step' && !!this.file?.info?.assembly);
  }

  async useFile(r, { units = null } = {}) {
    const refuse = (why) => { this.fileWhy = why; this.dlg.message(why, 'error'); };
    if (r.kind !== 'cad') { refuse(r.kind === 'mesh' ? `${r.name} is a mesh: use Insert Mesh (insert.mesh)` : `${r.name} is a design: open it with File > Open`); return; }
    if (this.def.only === 'step' && r.format !== 'step') { refuse(`${r.name} is not a STEP file: use Insert CAD File (insert.cad) for IGES and BREP`); return; }
    this.file = { name: r.name, format: r.format, text: r.text ?? textOf(r.bytes), info: null };
    // an Insert STEP saved before 0.10 read its numbers as inches ('raw'): edited, it keeps that until another file is chosen
    this.keepRaw = !units ? false : (r.format === 'step' && units !== 'file');
    const opts = CAD_UNITS(r.format, null);
    const want = units && units !== 'raw' ? units : (r.format === 'brep' ? (prefsOf(this.app).brepUnits || 'mm') : 'file');
    this.setUnitOptions(opts, opts.some((o) => o.value === want) ? want : opts[0].value);
    await this.inspect();
  }

  setUnitOptions(opts, value) {
    const sel = this.units.el;
    sel.textContent = '';
    for (const o of opts) sel.append(h('option', { value: o.value }, o.label));
    sel.value = value;
    this.units.value = value;
  }

  /** The file read once in the engine: what it holds (said in the status line), or why it cannot be read. */
  async inspect() {
    const app = this.app, file = this.file;
    if (!file) return;
    const tok = ++this.reading;
    this.say(`Reading ${file.name}…`);
    let info;
    try {
      info = await app.kernel.call('inspectCad', { text: file.text, format: file.format, units: this.unitsValue() });
    } catch (e) {
      if (tok !== this.reading) return;
      this.file = null;
      this.say('');
      this.dlg.message(`Could not read ${file.name}: ${String(e.message || e).replace(/\.$/, '')}`, 'error');
      this.layout();
      this.changed();
      return;
    }
    if (tok !== this.reading) return;
    file.info = info;
    const what = info.assembly
      ? `an assembly: ${count(info.assembly.parts, 'part')}, ${count(info.assembly.instances, 'placed part')}, ${count(info.assembly.components, 'component')}`
      : info.solids ? count(info.solids, 'solid') : 'surfaces (no closed solid)';
    const skipped = info.skipped ? `; ${count(info.skipped, 'surface')} could not be read` : '';
    this.say(`${file.name}: ${what}, ${fmtSize(app, info.bbox)}${skipped}`);
    if (file.format === 'iges' && this.units.el.options[0]?.value === 'file' && info.unit) this.units.el.options[0].textContent = `From File (${unitWord(info.unit)})`;
    this.layout();
    this.changed();
  }

  say(text) { sayIn(this.status, text); }
  unitsValue() { const f = this.file?.format; return f === 'step' ? (this.keepRaw ? this.editing.units || null : 'file') : this.units.value || (f === 'brep' ? 'mm' : 'file'); }

  problem() { return null; }

  docForm() {
    if (!this.file?.info) return null;
    return { id: '__preview', type: 'import', data: this.file.text, format: this.file.format === 'step' ? undefined : this.file.format, units: this.unitsValue(), assembly: this.wantsAssembly(), fileName: stem(this.file.name), name: stem(this.file.name) };
  }
  wantsAssembly() { return this.file?.format === 'step' && !!this.file?.info?.assembly && !!this.assembly.value; }

  async fill(f, doc) {
    if (!this.file) throw inputError('Choose the file to insert (Choose File…)');
    if (!this.file.info) throw inputError(`${this.file.name} is still being read`);
    delete f.data;
    f.asset = doc.putAsset(this.file.text);
    const u = this.unitsValue();
    if (u) f.units = u; else delete f.units;
    if (this.file.format !== 'step') f.format = this.file.format; else delete f.format;
    if (this.wantsAssembly()) f.assembly = true; else delete f.assembly;
    f.fileName = stem(this.file.name);
    if (this.file.format === 'brep') remember(this.app, 'brepUnits', f.units);
  }

  async commit() {
    await super.commit();
    this.app.vp.fitAll();
  }
}

// ======================================================================== Insert Mesh (STL, OBJ, 3MF)
const UP = [{ value: 'z', label: 'Z Up' }, { value: 'y', label: 'Y Up' }];

export class InsertMeshCmd extends FeatureCommand {
  get title() { return `${this.editing ? 'EDIT ' : ''}${String(this.def.label).replace(/…$/, '')}`.toUpperCase(); }

  async start() {
    // (0.118.0) opened by AI control: the documented default unit (mm for STL and OBJ), never the last one a person picked
    this.byAutomation = !!this.app.automationOpening;
    if (!this.editing && !this.app.automationOpening && !this.args?.file) {
      this.pre = await chooseFile([MESH_FILTER]);
      if (!this.pre) return;
    } else if (this.args?.file) this.pre = this.args.file;
    return super.start();
  }

  async build(d, f) {
    const app = this.app;
    this.file = null; // { name, format, unit, objects, packed }
    const choose = btn('Choose File…', 'open', async () => { const r = await chooseFile([MESH_FILTER]); if (r) await this.useFile(r); });
    const row = d.custom(h('div', { class: 'btn-row' }, choose));
    this.dlg.inputs.set('file', fileInput(this, row, 'mesh', 'Absolute path of the mesh to insert: STL (.stl), OBJ (.obj) or 3MF (.3mf)'));
    this.status = d.info('');
    this.say('');
    this.units = d.dropdown('units', 'Units', UNIT_OPTIONS, f?.units && f.units !== 'file' ? f.units : this.lastUnit());
    this.units.hint = 'The unit the file\'s numbers are in: file (a 3MF\'s own, its default), mm (default for STL and OBJ), cm, m, in or ft';
    this.up = d.dropdown('up', 'Up Axis', UP, f?.up === 'y' ? 'y' : 'z');
    this.up.hint = 'z (default) or y: the file\'s Y axis points up (many modelling programs write OBJ that way)';
    this.posGroup = d.group('POSITION');
    this.px = d.value('x', 'X', { kind: 'length', expr: this.exprOf(f, 'xParam', '0 in') });
    this.py = d.value('y', 'Y', { kind: 'length', expr: this.exprOf(f, 'yParam', '0 in') });
    this.pz = d.value('z', 'Z', { kind: 'length', expr: this.exprOf(f, 'zParam', '0 in') });
    this.center = d.check('center', 'Center on Origin', !!f?.center);
    this.center.hint = 'The mesh moved so the middle of its footprint is on the origin and its bottom on the ground (XY), then by X, Y, Z';
    d.endGroup();
    d.onChange((id) => { if (id === 'units') this.describe(); });
    if (f) {
      const text = app.doc.asset(f.asset) ?? f.data;
      if (text) {
        const p = unpackMeshes(text);
        this.file = { name: `${f.fileName || f.name}.${p.format || 'stl'}`, format: p.format || 'stl', unit: p.unit, objects: p.objects, packed: text };
        this.setUnitOptions(f.units || 'file');
        this.describe();
      }
    } else if (this.pre) await this.useFile(this.pre);
  }

  async useFile(r) {
    const refuse = (why) => { this.fileWhy = why; this.dlg.message(why, 'error'); };
    if (r.kind !== 'mesh') { refuse(r.kind === 'cad' ? `${r.name} is a CAD file: use Insert CAD File (insert.cad)` : `${r.name} is a design: open it with File > Open`); return; }
    let read;
    try { read = await readMeshFile(r.name, r.bytes ?? r.text); } catch (e) { refuse(`Could not read ${r.name}: ${String(e.message || e).replace(/\.$/, '')}`); return; }
    this.file = { name: r.name, format: read.format, unit: read.unit, objects: read.objects, packed: packMeshes(read) };
    this.dlg.message('');
    this.setUnitOptions(read.unit ? 'file' : this.lastUnit());
    this.describe();
    this.changed();
  }

  /** The unit an STL or OBJ (no unit of its own) is read in first: the last one picked here, mm for AI control. */
  lastUnit() { return (this.byAutomation ? null : prefsOf(this.app).meshUnits) || MESH_FILE_UNIT; }

  /** Units: a 3MF says its own (From File first); STL and OBJ carry none. */
  setUnitOptions(value) {
    const opts = this.file?.unit ? [{ value: 'file', label: `From File (${unitWord(this.file.unit)})` }, ...UNIT_OPTIONS] : UNIT_OPTIONS;
    const sel = this.units.el;
    sel.textContent = '';
    for (const o of opts) sel.append(h('option', { value: o.value }, o.label));
    const v = opts.some((o) => o.value === value) ? value : opts[0].value;
    sel.value = v;
    this.units.value = v;
  }

  unitsValue() { return this.units.value || 'mm'; }

  /** The status line: meshes, triangles, closed or open, and the size in the unit chosen. */
  describe() {
    const app = this.app, file = this.file;
    if (!file) { this.say(''); return; }
    const u = this.unitsValue() === 'file' ? file.unit : this.unitsValue();
    const s = unitScale(isUnit(u) ? u : 'mm');
    let tris = 0, open = 0, min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const m of file.objects) {
      const st = meshStats(m);
      tris += st.triangles;
      if (!st.closed) open++;
      min = min.map((v, i) => Math.min(v, st.bbox.min[i] * s)); max = max.map((v, i) => Math.max(v, st.bbox.max[i] * s));
    }
    const n = file.objects.length;
    const shape = open ? (n === 1 ? 'open (holes or loose edges)' : `${open} of them open`) : (n === 1 ? 'closed' : 'all closed');
    this.say(`${file.name}: ${n > 1 ? `${count(n, 'mesh', 'meshes')}, ` : ''}${count(tris, 'triangle')}, ${shape}, ${fmtSize(app, { min, max })}`);
  }

  /** The status line, hidden while it has nothing to say (as Insert CAD File's). */
  say(text) { sayIn(this.status, text); }

  docForm() {
    if (!this.file) return null;
    return { id: '__preview', type: 'mesh', data: this.file.packed, units: this.unitsValue(), up: this.up.value, center: !!this.center.value, xParam: this.px.value, yParam: this.py.value, zParam: this.pz.value, fileName: stem(this.file.name) };
  }

  async fill(f, doc) {
    if (!this.file) throw inputError('Choose the mesh file to insert (Choose File…)');
    delete f.data;
    f.asset = doc.putAsset(this.file.packed);
    f.units = this.unitsValue();
    f.up = this.up.value === 'y' ? 'y' : 'z';
    f.center = !!this.center.value;
    this.param(f, doc, 'xParam', this.px, 'length', 'Insert Mesh X');
    this.param(f, doc, 'yParam', this.py, 'length', 'Insert Mesh Y');
    this.param(f, doc, 'zParam', this.pz, 'length', 'Insert Mesh Z');
    f.fileName = stem(this.file.name);
    if (f.units !== 'file' && !this.byAutomation) remember(this.app, 'meshUnits', f.units);
  }

  async commit() {
    await super.commit();
    this.app.vp.fitAll();
  }
}

// ======================================================================== Convert Mesh
export class ConvertMeshCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    this.bodies = d.selection('bodies', 'Mesh Bodies', { filter: new Set(['body']), multi: true, prompt: 'Select mesh bodies' });
    this.status = d.info('');
    this.flat = d.value('flat', 'Flat Within', { kind: 'angle', expr: this.exprOf(f, 'flatParam', '0.5 deg') });
    this.flat.hint = 'Triangles whose sides turn less than this between them are one flat face (default 0.5 deg)';
    this.maxHole = d.value('maxHole', 'Largest Hole', { kind: 'count', expr: this.exprOf(f, 'maxHoleParam', '24'), hint: false });
    this.maxHole.hint = 'Close Small Holes: the most edges round a hole it closes (default 24)';
    this.close = d.check('close', 'Close Small Holes', !!f?.close);
    this.close.hint = 'An open mesh is closed first: every hole of at most Largest Hole edges is filled (default false: an open mesh is refused)';
    this.keep = d.check('keep', 'Keep Mesh', !!f?.keep);
    this.keep.hint = 'The mesh body stays beside the solid (default false: the solid takes its place)';
    if (f) this.bodies.set((f.bodies || []).filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })));
    else {
      const pre = app.selection.filter((s) => s.bodyId && app.vp.bodies.get(s.bodyId)?.kind === 'mesh').map((s) => ({ kind: 'body', bodyId: s.bodyId }));
      if (pre.length) this.bodies.set(pre);
    }
    d.onChange((id) => { if (id === 'bodies') this.describe(); if (id === 'close') this.dlg.show('maxHole', !!this.close.value); });
    this.dlg.show('maxHole', !!this.close.value);
    this.describe();
  }

  /** Only mesh bodies go in. */
  acceptPick(sel, it) {
    if (sel !== this.bodies) return true;
    const b = it.bodyId && this.app.vp.bodies.get(it.bodyId);
    if (b?.kind === 'mesh') return true;
    this.dlg.message('Pick a mesh body (the browser\'s Meshes folder): a solid is already a solid', 'warn');
    return false;
  }
  pickWith(filter, x, y) {
    const it = super.pickWith(filter, x, y);
    return it?.bodyId ? { kind: 'body', bodyId: it.bodyId, p: it.p } : it;
  }

  describe() {
    const meshes = this.bodies.items.map((it) => this.app.vp.bodies.get(it.bodyId)).filter((b) => b?.kind === 'mesh');
    if (!meshes.length) { sayIn(this.status, 'Each closed mesh becomes a solid: one flat face for each flat area, a face for each triangle where it curves'); return; }
    const tris = meshes.reduce((s, b) => s + (b.meta?.mesh?.triangles || 0), 0);
    const open = meshes.filter((b) => b.meta?.mesh && !b.meta.mesh.closed);
    const inv = meshes.filter((b) => b.meta?.mesh?.inside_out); // (0.118.0)
    sayIn(this.status, `${count(tris, 'triangle')}${open.length ? `; open: ${open.map((b) => `${b.name || b.id} (${count(b.meta.mesh.holes, 'hole')})`).join(', ')}` : ', closed'}${inv.length ? `; inside out: ${inv.map((b) => b.name || b.id).join(', ')} (Reverse Normal)` : ''}`);
  }

  problem() {
    const bad = this.bodies.items.find((it) => this.app.vp.bodies.get(it.bodyId)?.kind !== 'mesh');
    return bad ? 'Only mesh bodies can be converted: take the solid out of Mesh Bodies' : null;
  }

  docForm() {
    if (!this.bodies.items.length) return null;
    return { id: '__preview', type: 'meshsolid', bodies: this.bodies.items.map((it) => it.bodyId), close: !!this.close.value, maxHoleParam: this.maxHole.value, keep: !!this.keep.value, flatParam: this.flat.value };
  }

  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    f.bodies = this.bodies.items.map((it) => it.bodyId);
    f.close = !!this.close.value;
    f.keep = !!this.keep.value;
    this.param(f, doc, 'flatParam', this.flat, 'angle', 'Convert Mesh flat within');
    this.param(f, doc, 'maxHoleParam', this.maxHole, 'count', 'Convert Mesh largest hole');
  }
}

// ======================================================================== exports
/** The bodies an export takes: the picked ones, else every one shown. */
function exportIds(app, args) {
  if (args?.ids?.length) return args.ids;
  const sel = [...new Set(app.selection.filter((s) => s.bodyId).map((s) => s.bodyId))];
  if (sel.length) return sel;
  return [...app.vp.bodies.values()].filter((b) => b.visible).map((b) => b.id);
}
const bodyName = (app, id) => app.doc.bodyState(id).name || id;

/** Export IGES… / Export BREP…: the solids picked (or shown), mesh bodies left out with a word. */
async function exportCad(app, args, format) {
  const all = exportIds(app, args);
  const ids = all.filter((id) => app.vp.bodies.get(id)?.kind !== 'mesh');
  const meshes = all.length - ids.length;
  if (!ids.length) { toast(meshes ? 'Mesh bodies go out as STL, OBJ or 3MF (Convert Mesh makes a solid of one)' : 'Nothing to export', 'warn', 4000); return null; }
  const label = format === 'iges' ? 'IGES' : 'BREP';
  let text;
  try {
    const r = format === 'iges'
      ? await app.kernel.call('exportIGES', { index: app.doc.marker - 1, ids, name: app.doc.name, names: Object.fromEntries(ids.map((id) => [id, bodyName(app, id)])) })
      : await app.kernel.call('exportBREP', { index: app.doc.marker - 1, ids });
    text = r.text;
  } catch (e) { toast(`Export failed: ${e.message || e}`, 'error', 8000); return null; }
  const p = await host.exportFile({ defaultName: `${safeName(app.doc.name)}.${format === 'iges' ? 'igs' : 'brep'}`, data: text, filters: [format === 'iges' ? IGES_FILTER : BREP_FILTER] });
  if (p) toast(`${label} saved: ${p}${meshes ? ` (${count(meshes, 'mesh body', 'mesh bodies')} left out)` : ''}`, 'ok', 3000);
  return p;
}

/**
 * The unit mesh files are written and read in when nothing else is said: an STL or OBJ carries none, and millimeters is
 * what 3D printers and slicers mean (Insert Mesh reads them in it too, so a part comes back the size it went out).
 */
export const MESH_FILE_UNIT = 'mm';

/** How big the meshes are together (inches, x y z), or null for none. */
function meshesSize(meshes) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes) for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = m.pos[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  return lo[0] <= hi[0] ? hi.map((v, k) => v - lo[k]) : null;
}

/** Refinement presets for mesh exports: surface deviation (inches) and normal deviation (degrees). */
export const REFINEMENT = Object.freeze({
  coarse: { label: 'Coarse', dev: 0.01, ang: 30 },
  medium: { label: 'Medium', dev: 0.002, ang: 10 },
  fine: { label: 'Fine', dev: 0.0005, ang: 5 },
});
const MESH_FORMATS = {
  stl: { label: 'STL', filter: STL_FILTER, icon: 'export-stl' },
  '3mf': { label: '3MF', filter: THREEMF_FILTER, icon: 'export-3mf' },
  obj: { label: 'OBJ', filter: OBJ_FILTER, icon: 'export-obj' },
};

/**
 * The bodies (solids at the refinement asked, meshes as they are) as one mesh file's bytes or text, in `unit`.
 * -> { data, triangles, bodies }
 */
export async function meshFileData(app, { format, ids, unit = 'mm', dev = 0.002, ang = 10, binary = true, structure = 'bodies' }) {
  const r = await app.kernel.call('exportMeshes', { index: app.doc.marker - 1, ids, tolerance: dev, angularTolerance: ang * Math.PI / 180 });
  const s = 1 / unitScale(unit);
  const meshes = r.meshes.map((m) => ({ ...transformMesh(m, scaleMatrix(s)), name: bodyName(app, m.id), comp: m.comp }));
  const triangles = meshes.reduce((n, m) => n + m.idx.length / 3, 0);
  let data;
  if (format === 'stl') data = writeSTL(meshes, { binary, name: app.doc.name });
  else if (format === 'obj') data = writeOBJ(meshes, { name: app.doc.name });
  else {
    const groups = [];
    if (structure === 'components') {
      const byComp = new Map();
      meshes.forEach((m, k) => { if (m.comp) { if (!byComp.has(m.comp)) byComp.set(m.comp, []); byComp.get(m.comp).push(k); } });
      for (const [c, members] of byComp) groups.push({ name: app.compName?.(c) || c, members });
    }
    data = write3MF(meshes, { unit, groups, name: app.doc.name });
  }
  return { data, triangles, bodies: meshes.length };
}

export class ExportMeshCmd {
  constructor(app, def) {
    this.app = app;
    this.def = def;
    this.id = def.id;
    this.format = def.format;
    this.hint = '';
  }

  start(args = null) {
    const app = this.app, fmt = MESH_FORMATS[this.format];
    // what was used last, for this kind of file
    const last = (prefsOf(app).meshExport ||= {})[this.format] || {};
    this.dlg = new CommandDialog(app, { title: `EXPORT ${fmt.label}`, icon: fmt.icon, okLabel: 'Save…', onOK: () => this.save(), onCancel: () => this.cleanup() });
    const d = this.dlg;
    this.bodies = d.selection('bodies', 'Bodies', { filter: new Set(['body']), multi: true, min: 0, prompt: 'Select bodies, or none for every body shown', describe: (it) => `${it.length} bod${it.length === 1 ? 'y' : 'ies'}` });
    if (this.format === 'stl') this.type = d.seg('type', 'Format', [{ value: 'binary', label: 'Binary' }, { value: 'ascii', label: 'ASCII' }], last.stlType === 'ascii' ? 'ascii' : 'binary');
    if (this.format === '3mf') this.structure = d.dropdown('structure', 'Structure', [{ value: 'bodies', label: 'One Object per Body' }, { value: 'components', label: 'Components as Objects' }], last.structure === 'components' ? 'components' : 'bodies');
    this.unit = d.dropdown('unit', 'Units', UNIT_OPTIONS, isUnit(last.unit) ? last.unit : MESH_FILE_UNIT);
    this.unit.hint = this.format === '3mf' ? 'The unit the file is written in (a 3MF says which): millimeters by default'
      : `${fmt.label} files carry no unit: millimeters by default, the unit Insert Mesh, 3D printers and slicers read them in`;
    this.refine = d.dropdown('refinement', 'Refinement', [...Object.entries(REFINEMENT).map(([value, r]) => ({ value, label: r.label })), { value: 'custom', label: 'Custom' }], REFINEMENT[last.refinement] || last.refinement === 'custom' ? last.refinement : 'medium');
    this.dev = d.value('deviation', 'Surface Deviation', { kind: 'length', expr: last.devExpr || '0.002 in' });
    this.ang = d.value('normal', 'Normal Deviation', { kind: 'angle', expr: last.angExpr || '10 deg' });
    this.note = d.info('');
    const pre = (args?.ids || app.selection.filter((s) => s.bodyId).map((s) => s.bodyId));
    if (pre.length) this.bodies.set([...new Set(pre)].map((id) => ({ kind: 'body', bodyId: id })));
    // nothing to export keeps Save… off, saying why (the family's blocked), never a toast after it
    d.blocked = () => this.problem();
    d.onChange(() => this.sync());
    app.setCommand(this);
    this.sync();
    d.refresh();
  }

  problem() { return this.ids().length ? null : 'There are no bodies shown to export: show a body, or pick one'; }

  settings() {
    const r = this.refine.value;
    const custom = r === 'custom';
    return {
      dev: custom ? Math.max(1e-5, this.dev.value || 0.002) : REFINEMENT[r].dev,
      ang: custom ? Math.min(90, Math.max(0.5, this.ang.value || 10)) : REFINEMENT[r].ang,
      unit: this.unit.value, binary: this.type?.value !== 'ascii', structure: this.structure?.value || 'bodies',
    };
  }

  ids() { return this.bodies.items.length ? [...new Set(this.bodies.items.map((it) => it.bodyId))] : exportIds(this.app, null); }

  /** Custom shows its two deviations; the note says how many triangles the file will hold. */
  async sync() {
    const custom = this.refine.value === 'custom';
    this.dlg.show('deviation', custom);
    this.dlg.show('normal', custom);
    const ids = this.ids();
    const why = this.problem();
    this.dlg.message(why || '', why ? 'warn' : undefined);
    this.dlg.refresh();
    if (!ids.length) { sayIn(this.note, ''); return; }
    const tok = (this._tok = (this._tok || 0) + 1);
    clearTimeout(this._t);
    this._t = setTimeout(async () => {
      try {
        const s = this.settings();
        const r = await this.app.kernel.call('exportMeshes', { index: this.app.doc.marker - 1, ids, tolerance: s.dev, angularTolerance: s.ang * Math.PI / 180 });
        if (tok !== this._tok || !this.dlg) return;
        const tris = r.meshes.reduce((n, m) => n + m.idx.length / 3, 0);
        const size = meshesSize(r.meshes);
        const fmtLen = this.app.fmtLen?.bind(this.app) || ((x) => `${+x.toFixed(3)}"`);
        sayIn(this.note, `${count(r.meshes.length, 'body', 'bodies')}, ${count(tris, 'triangle')}${size ? `, ${size.map(fmtLen).join(' x ')}` : ''}`);
      } catch (e) { if (tok === this._tok && this.dlg) sayIn(this.note, String(e.message || e)); }
    }, 150);
  }

  pointerMove(info) { const it = this.app.pickAt?.(info.x, info.y, new Set(['body'])); this.app.vp.setHover(it?.bodyId ? { kind: 'body', bodyId: it.bodyId } : null); return true; }
  click(info) {
    const it = this.app.pickAt?.(info.x, info.y, new Set(['body']));
    if (it?.bodyId) { this.dlg.pickItem({ kind: 'body', bodyId: it.bodyId }); this.app.setSelection(this.bodies.items); }
    return true;
  }
  browserPick(item) { if (item.kind === 'body') { this.dlg.pickItem(item); this.app.setSelection(this.bodies.items); } }

  async save() {
    const app = this.app, fmt = MESH_FORMATS[this.format];
    const ids = this.ids();
    if (!ids.length) { toast('Nothing to export', 'warn'); return; }
    const s = this.settings();
    (prefsOf(app).meshExport ||= {})[this.format] = { unit: s.unit, refinement: this.refine.value, devExpr: this.dev.expr, angExpr: this.ang.expr, stlType: s.binary ? 'binary' : 'ascii', structure: s.structure };
    app.savePrefs?.();
    let out;
    try { out = await meshFileData(app, { format: this.format, ids, ...s }); } catch (e) { toast(`Export failed: ${e.message || e}`, 'error'); return; }
    let p;
    try { p = await host.exportFile({ defaultName: `${safeName(app.doc.name)}.${this.format}`, data: out.data, filters: [fmt.filter] }); } catch (e) { toast(`Export failed: ${e.message || e}`, 'error'); return; }
    this.cleanup();
    if (p) toast(`${fmt.label} saved: ${p}`, 'ok', 3000);
  }

  cleanup() {
    clearTimeout(this._t);
    this.app.vp.setHover(null);
    this.app.setSelection([]);
    if (this.app.command === this) this.app.endCommand();
    this.dlg?.close();
    this.dlg = null;
  }
  cancel() { this.cleanup(); }
}

// ======================================================================== Open (a new design holding the file)
/** A CAD file or mesh opened as a design of its own: a new tab, the file inserted, not yet saved. */
export async function openForeign(app, r, { byAutomation = false } = {}) {
  const doc = new Doc();
  doc.data.name = stem(r.name);
  await app.addDoc(doc);
  try {
    if (r.kind === 'mesh') {
      const read = await readMeshFile(r.name, r.bytes ?? r.text);
      const units = read.unit ? 'file' : ((byAutomation ? null : prefsOf(app).meshUnits) || MESH_FILE_UNIT);
      await app.commit('Insert Mesh', (d) => {
        const id = uid('mesh');
        d.addFeature({ id, type: 'mesh', name: d.nextName('Mesh'), asset: d.putAsset(packMeshes(read)), units, up: 'z', center: false, fileName: stem(r.name) });
      }, app.doc.marker);
    } else {
      const text = r.text ?? textOf(r.bytes);
      const units = r.format === 'brep' ? (prefsOf(app).brepUnits || 'mm') : 'file';
      const info = await app.kernel.call('inspectCad', { text, format: r.format, units });
      await app.commit('Insert CAD File', (d) => {
        const id = uid('import');
        d.addFeature({ id, type: 'import', name: d.nextName('Import'), asset: d.putAsset(text), units, ...(r.format !== 'step' ? { format: r.format } : {}), ...(info.assembly ? { assembly: true } : {}), fileName: stem(r.name) });
      }, app.doc.marker);
    }
  } catch (e) {
    toast(`Could not read ${r.name}: ${String(e.message || e).replace(/\.$/, '')}`, 'error', 6000);
    return doc;
  }
  app.vp.fitAll();
  const st = app.regen?.status;
  const bad = st && [...st.values()].find((x) => x.status === 'error');
  if (bad) toast(`${r.name}: ${bad.message}`, 'error', 6000);
  else toast(`Opened ${r.name}`, 'ok', 2000);
  return doc;
}

// ======================================================================== the commands
const feature = (Cls, extra) => ({
  context: 'model',
  enabled: (app) => app.workspace === 'design',
  run: async (app, args) => {
    if (app.mode === 'sketch' && !args?.edit) await app.exitSketchMode(true);
    const cmd = new Cls(app, { id: extra.id, label: extra.label, icon: extra.icon, featureType: extra.featureType, baseName: extra.baseName, only: extra.only }, args?.edit || null);
    cmd.args = args || null;
    await cmd.start();
  },
  ...extra,
});

export const FILE_FORMAT_COMMANDS = [
  feature(InsertCadCmd, { id: 'insert.cad', label: 'Insert CAD File…', icon: 'insert-cad', featureType: 'import', baseName: 'Import', noRepeat: true, edits: 'import', editsWhen: (f) => !!f.format && f.format !== 'step',
    words: ['iges', 'igs', 'brep', 'step', 'stp', 'import', 'other cad program', 'assembly'], tip: 'Bring in a part or assembly from another CAD program: STEP, IGES or BREP. A STEP assembly comes in as components with their names and placements.' }),
  feature(InsertCadCmd, { id: 'insert.step', label: 'Insert STEP…', icon: 'insert-step', featureType: 'import', baseName: 'Import', only: 'step', noRepeat: true, edits: 'import', editsWhen: (f) => !f.format || f.format === 'step',
    words: ['step', 'stp', 'import', 'assembly'], tip: 'Bring in a STEP file (.step, .stp) in its own units. An assembly comes in as components with their names and placements.' }),
  feature(InsertMeshCmd, { id: 'insert.mesh', label: 'Insert Mesh…', icon: 'insert-mesh', featureType: 'mesh', baseName: 'Mesh', noRepeat: true, edits: 'mesh',
    words: ['stl', 'obj', '3mf', 'scan', 'scanner', '3d print', 'triangles'], tip: 'Bring in a mesh (STL, OBJ or 3MF) as a mesh body: in the units you choose, shown in the Meshes folder, measurable, and made a solid by Convert Mesh.' }),
  feature(ConvertMeshCmd, { id: 'mesh.convert', label: 'Convert Mesh', icon: 'mesh-convert', featureType: 'meshsolid', baseName: 'ConvertMesh', edits: 'meshsolid',
    words: ['mesh to solid', 'mesh to brep', 'stl to solid', 'faceted'], tip: 'Make a closed mesh body a solid: one flat face for each flat area, a face for each triangle where it curves. An open mesh is refused unless Close Small Holes closes it.' }),
  { id: 'export.iges', label: 'Export IGES…', icon: 'export-iges', context: 'any', noRepeat: true, words: ['igs', 'iges', 'other cad program'], tip: 'Save the bodies picked (or every body shown) as an IGES file: each face a trimmed surface, in inches.', run: (app, args) => exportCad(app, args, 'iges') },
  { id: 'export.brep', label: 'Export BREP…', icon: 'export-brep', context: 'any', noRepeat: true, words: ['brep', 'brp'], tip: 'Save the bodies picked (or every body shown) as a BREP file, in millimeters (BREP files carry no unit).', run: (app, args) => exportCad(app, args, 'brep') },
  ...Object.entries(MESH_FORMATS).map(([format, m]) => ({
    id: `export.${format}`, label: `Export ${m.label}…`, icon: m.icon, context: 'any', noRepeat: true,
    words: format === '3mf' ? ['3d print', 'printing', 'slicer', 'mesh'] : format === 'stl' ? ['3d print', 'mesh', 'triangles', 'refinement'] : ['mesh', 'wavefront'],
    tip: format === '3mf' ? 'Save bodies or components as a 3MF file for 3D printing: object names, units and the refinement you choose.'
      : format === 'stl' ? 'Save bodies as an STL file (binary or ASCII) at the refinement you choose.' : 'Save bodies as an OBJ file, a group for each body, at the refinement you choose.',
    run: (app, args) => new ExportMeshCmd(app, { id: `export.${format}`, format }).start(args),
  })),
];

/** The commands, the MESH tab, the ribbon and File menu rows, the browser's Meshes folder and the hooks. */
export function registerFileFormats(app) {
  // export.stl and insert.step are now this module's (the old ones are replaced, ids kept)
  app.register(FILE_FORMAT_COMMANDS);
  const design = WORKSPACES.design;
  const add = (tabId, label, ids) => {
    const g = design.tabs.find((t) => t.id === tabId)?.groups.find((x) => x.label === label);
    if (g) for (const id of ids) if (!g.menu.includes(id)) g.menu.push(id);
  };
  add('solid', 'INSERT', ['insert.cad', 'insert.mesh']);
  add('solid', 'EXPORT', ['export.iges', 'export.brep', 'export.3mf', 'export.obj']);
  add('utilities', 'IMPORT', ['insert.cad', 'insert.mesh']);
  add('utilities', 'EXPORT', ['export.iges', 'export.brep', 'export.3mf', 'export.obj']);
  // the model formats together in the File menu's order, where the first of them was (Sketch DXF after them, as there)
  const ORDER = ['export.step', 'export.iges', 'export.brep', 'export.stl', 'export.3mf', 'export.obj'];
  for (const tabId of ['solid', 'utilities']) {
    const g = design.tabs.find((t) => t.id === tabId)?.groups.find((x) => x.label === 'EXPORT');
    if (!g) continue;
    const at = g.menu.findIndex((id) => ORDER.includes(id));
    const rest = g.menu.filter((id) => !ORDER.includes(id));
    rest.splice(g.menu.slice(0, at).filter((id) => !ORDER.includes(id)).length, 0, ...ORDER.filter((id) => g.menu.includes(id)));
    g.menu = rest;
  }
  addDesignTab({
    id: 'mesh', label: 'MESH', groups: [
      { label: 'INSERT', buttons: ['insert.mesh'], menu: ['insert.mesh', 'insert.cad'] },
      { label: 'MODIFY', buttons: ['mesh.convert'], menu: ['mesh.convert'] },
      { label: 'INSPECT', buttons: ['measure', 'section'], menu: ['measure', 'section'] },
      { label: 'EXPORT', buttons: ['export.3mf', 'export.stl'], menu: ['export.3mf', 'export.stl', 'export.obj'] },
    ],
  }, 'duct'); // after the shop's own tabs (SHEET METAL, STEEL, DUCT), before UTILITIES
  // a mesh body's row and timeline step
  app.bodyIconFor = ((prev) => (b) => (b.kind === 'mesh' ? 'mesh-body' : prev?.(b)))(app.bodyIconFor);
  app.timelineIconFor = ((prev) => (f) => (f.type === 'mesh' ? 'tl-mesh' : f.type === 'meshsolid' ? 'tl-meshsolid' : prev?.(f)))(app.timelineIconFor);
  app.bodyMenuExtras.push((bodyId, info) => (app.vp.bodies.get(bodyId)?.kind === 'mesh' ? [
    { sep: true },
    { label: 'Convert Mesh…', icon: 'mesh-convert', action: () => app.runWith('mesh.convert', [{ kind: 'body', bodyId }]) },
    { label: 'Export STL…', icon: 'export-stl', action: () => app.runCommand('export.stl', { ids: [bodyId] }) },
  ] : []));
  // (0.118.0) a solid Convert Mesh made is called what its mesh body is called (renamed or "Bracket (2)"), not the file
  app.bodyNamers = app.bodyNamers || [];
  app.bodyNamers.push((b, doc) => (b.meta?.fromMeshId ? doc.data.bodies?.[b.meta.fromMeshId]?.name || null : null));
  app.meshFolder = meshFolder;
  installOpen(app);
  installMeshPicks();
}

/** The browser's Meshes folder (browser.js calls it for the top level and for each component). */
export function meshFolder(browser, compId, depth, k) {
  const app = browser.app, doc = app.doc;
  const meshes = [...app.vp.bodies.values()].filter((b) => b.kind === 'mesh' && app.compOfBody(b.id) === compId);
  if (!meshes.length) return;
  if (browser.open[k('meshes')] === undefined) browser.open[k('meshes')] = true;
  browser.row({ depth, key: k('meshes'), label: 'Meshes', icon: 'folder', vis: meshes.some((b) => doc.bodyState(b.id).visible !== false), onVis: (v) => browser.setAllBodies(v, meshes) });
  if (browser.open[k('meshes')]) for (const b of meshes) browser.bodyRow(b, depth + 1);
}

// ------------------------------------------------------------------ File > Open, drag and drop
function installOpen(app) {
  const open0 = app.openDocument.bind(app);
  app.openDocument = async function (file) {
    let f = file;
    if (!f) {
      f = await host.openFile({ filters: [OPENABLE_FILTER, OPEN_FILTER, CAD_FILTER, MESH_FILTER, ALL_FILTER] });
      if (!f) return null;
    }
    const kind = kindOf(f.name || f.path);
    if (kind !== 'cad' && kind !== 'mesh') return open0(f);
    let r;
    try { r = fileRecord(f); } catch (e) { toast(e.message, 'error'); return null; }
    const doc = await openForeign(app, r);
    if (f.path && !/^web:/i.test(String(f.path))) host.addRecent?.(f.path);
    return doc;
  };
  const dropped0 = app.openDropped.bind(app);
  app.openDropped = async function (file) {
    const kind = kindOf(file.name);
    if (kind !== 'cad' && kind !== 'mesh') return dropped0(file);
    const bytes = new Uint8Array(await file.arrayBuffer());
    return openForeign(app, fileRecord({ name: file.name, bytes }));
  };
}

// ------------------------------------------------------------------ Measure, Project, Section Analysis on meshes
let picksInstalled = false;
function installMeshPicks() {
  if (picksInstalled) return;
  picksInstalled = true;
  const isMesh = (app, id) => app.vp.bodies.get(id)?.kind === 'mesh';
  // Measure: a pick on a mesh is the point clicked on it (or the whole mesh for a body pick)
  const toRef0 = MeasureCmd.prototype.toRef;
  MeasureCmd.prototype.toRef = function (it) {
    if (it?.bodyId && isMesh(this.app, it.bodyId)) return it.kind === 'body' && !it.p ? { kind: 'body', body: it.bodyId } : { kind: 'mesh', body: it.bodyId, p: it.p };
    return toRef0.call(this, it);
  };
  // Project: a mesh is cut by the sketch plane (or its outline is taken)
  const project0 = ProjectTool.prototype.project;
  ProjectTool.prototype.project = async function (it) {
    if (!(it?.bodyId && isMesh(this.app, it.bodyId))) return project0.call(this, it);
    const app = this.app, ed = this.ed;
    const index = app.doc.featureIndex(ed.feature.id);
    const { newProjectionId, createProjected } = await import('../sketch/project.js');
    const projId = newProjectionId(this.sk);
    const ref = { kind: 'mesh', body: it.bodyId };
    const res = await app.kernel.call('project', { index, frame: ed.frame, refs: [{ ...ref, key: projId }] });
    const curves = res.curves.filter((c) => c.type !== 'lost');
    if (!curves.length) { toast('That mesh does not show in this sketch plane', 'warn'); return; }
    ed.begin('Project');
    const ents = createProjected(this.sk, projId, curves);
    this.sk.proj.push({ id: projId, ref, ents });
    ed.solve();
  };
  // Section Analysis: a section through a mesh's triangle under the click
  const apply0 = SectionCmd.prototype.apply;
  SectionCmd.prototype.apply = async function () {
    const it = this.pl.items[0];
    if (!(it?.bodyId && isMesh(this.app, it.bodyId))) return apply0.call(this);
    const r = await this.app.kernel.call('faceFrame', { index: this.app.doc.marker - 1, bodyId: it.bodyId, i: it.i, p: it.p });
    const { o, n } = r.frame;
    const d = this.off.ok ? this.off.value : 0;
    const s = this.flip.value ? -1 : 1;
    setSection(this.app, { o: [o[0] + n[0] * d, o[1] + n[1] * d, o[2] + n[2] * d], n: [n[0] * s, n[1] * s, n[2] * s] });
  };
}
