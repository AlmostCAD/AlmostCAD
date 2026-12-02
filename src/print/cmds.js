// (c120m) PRINT's dialogs: Print Settings (printer, material, layers, walls, infill, adhesion), Add Parts, Orientation
// (Automatic: the least support / lowest / balanced pick, with the best few listed; Manual: turns about X, Y, Z),
// Supports, Arrange, Printer Profiles, Material Profiles and Split for Bed. None is a timeline step: each OK is one undo
// step on the design's print setup (doc.js editPrint); the profiles are the person's settings (Preferences).
import { FeatureCommand, inputError } from '../commands/feature.js';
import { h, toast } from '../ui/dom.js';
import { printOf, editPrint, printersOf, materialsOf, printerOf, materialOf, saveProfile, settingsProblem, PATTERNS } from './doc.js';
import { addParts, orientAuto, setTurn, turnedParts, arrange, splitForBed, plateParts, bodyMeshes } from './actions.js';
import { placeMesh } from './orient.js';
import { templateProblem } from './gcode.js';
import { eulerTurn, turnAngles } from './orient.js';
import { inchOf, mmAndIn, speedAndIn, inExpr, toMM, lenWords, areaWords, volWords } from './units.js';

const wsOf = (app) => app.printWs;
const sayIn = (el, text) => { el.textContent = text; el.style.display = text ? '' : 'none'; };
const num = (inp, what, lo, hi) => { const v = inp.value; if (!inp.ok || !(v >= lo && v <= hi)) throw inputError(`${what}: ${lo} to ${hi}`); return v; };
/** A length field (inches) back in the millimeters the print setup keeps, held between lo and hi mm (said in inches). */
/** A length field (inches) showing a millimeter amount; left as it was, the amount comes back exactly. */
const lenField = (d, id, label, mm) => { const expr = inExpr(mm); const inp = d.value(id, label, { kind: 'length', expr }); inp._mm0 = mm; inp._expr0 = inp.expr ?? expr; return inp; };
const lenMM = (inp, what, lo, hi) => { const mm = inp.ok ? (inp._mm0 !== undefined && inp.expr === inp._expr0 ? inp._mm0 : toMM(inp.value)) : NaN; if (!(mm >= lo - 1e-6 && mm <= hi + 1e-6)) throw inputError(`${what}: ${inchOf(lo, 2)} to ${inchOf(hi, 2)}`); return mm; };

class PrintDialog extends FeatureCommand {
  constructor(app, def) { super(app, def, null); }
  async cancel() { this.endPreview(); this.cleanup(); }
  cleanup() { if (this._done) return; this._done = true; super.cleanup(); }
  endPreview() { const w = wsOf(this.app); if (w && (w.previewParts || w.overhangPreview)) { w.previewParts = null; w.overhangPreview = null; w.refresh(); } }
  /** OK: the step, then the dialog closes; a refusal stays in the dialog. */
  async commit() {
    await this.apply();
    this.endPreview();
    this.cleanup();
  }
  changed() { if (!this.dlg) return; try { this.check?.(); this.dlg.message(''); } catch (e) { this.dlg.message(e.message, 'error'); } this.inches?.(); this.preview?.(); }
}

// ------------------------------------------------------------------ Print Settings
export class PrintSettingsCmd extends PrintDialog {
  async build(d) {
    const app = this.app, P = printOf(app.doc.data), S = P.settings;
    this.printer = d.dropdown('printer', 'Printer', printersOf(app.prefs).map((p) => ({ value: p.id, label: p.name })), P.printer);
    this.material = d.dropdown('material', 'Material', materialsOf(app.prefs).map((m) => ({ value: m.id, label: m.name })), P.material);
    d.group('LAYERS');
    this.layer = d.value('layer', 'Layer Height (mm)', { kind: 'scalar', expr: String(S.layer) });
    this.layer.hint = 'Millimeters, as printers set it (its inches are shown under LAYERS)';
    this.first = d.value('firstLayer', 'First Layer (mm)', { kind: 'scalar', expr: String(S.firstLayer) });
    this.first.hint = 'The first layer\'s height in millimeters (its inches are shown under LAYERS)';
    this.walls = d.value('walls', 'Walls', { kind: 'count', expr: String(S.walls) });
    this.top = d.value('top', 'Top Layers', { kind: 'scalar', expr: String(S.top) });
    this.bottom = d.value('bottom', 'Bottom Layers', { kind: 'scalar', expr: String(S.bottom) });
    this.layerIn = d.info('');
    d.endGroup();
    d.group('INFILL');
    this.infill = d.value('infill', 'Density (%)', { kind: 'scalar', expr: String(S.infill) });
    this.pattern = d.dropdown('pattern', 'Pattern', PATTERNS.map((v) => ({ value: v, label: v === 'grid' ? 'Grid' : v === 'gyroid' ? 'Gyroid' : 'Lines' })), S.pattern);
    d.endGroup();
    d.group('ADHESION');
    this.adhesion = d.dropdown('adhesion', 'Type', [{ value: 'skirt', label: 'Skirt' }, { value: 'brim', label: 'Brim' }, { value: 'none', label: 'None' }], S.adhesion);
    this.skirtDist = lenField(d, 'skirtDistance', 'Skirt Distance', S.skirtDistance);
    this.skirtLoops = d.value('skirtLoops', 'Skirt Loops', { kind: 'count', expr: String(S.skirtLoops) });
    this.brim = lenField(d, 'brimWidth', 'Brim Width', S.brimWidth);
    d.endGroup();
    this.status = d.info('');
    d.onChange((id) => { if (id === 'adhesion' || id === 'printer') this.layout(); });
    this.layout();
    this.inches();
  }
  /** The millimeter fields' inches, under LAYERS. */
  inches() {
    if (!this.layerIn) return;
    const pr = printersOf(this.app.prefs).find((p) => p.id === this.printer.value);
    const v = (inp) => (inp.ok && inp.value > 0 ? inchOf(inp.value) : '—');
    sayIn(this.layerIn, `Layer ${v(this.layer)}, first layer ${v(this.first)}${pr ? `; ${mmAndIn(pr.nozzle)} nozzle` : ''}`);
  }
  layout() {
    const a = this.adhesion.value;
    this.dlg.show('skirtDistance', a === 'skirt'); this.dlg.show('skirtLoops', a === 'skirt'); this.dlg.show('brimWidth', a === 'brim');
    const pr = printersOf(this.app.prefs).find((p) => p.id === this.printer.value);
    sayIn(this.status, pr ? `${pr.note || pr.name}${pr.verify ? '. Its numbers are a starting point: check them in Printer Profiles' : ''}` : '');
  }
  settings() {
    const pr = printersOf(this.app.prefs).find((p) => p.id === this.printer.value);
    const S = {
      ...printOf(this.app.doc.data).settings,
      layer: this.layer.value, firstLayer: this.first.value, walls: Math.round(this.walls.value), top: Math.round(this.top.value), bottom: Math.round(this.bottom.value),
      infill: this.infill.value, pattern: this.pattern.value, adhesion: this.adhesion.value, skirtDistance: lenMM(this.skirtDist, 'Skirt Distance', 0, 100), skirtLoops: Math.max(1, Math.round(this.skirtLoops.value)), brimWidth: lenMM(this.brim, 'Brim Width', 0, 100),
    };
    const why = settingsProblem(S, pr);
    if (why) throw inputError(why);
    return S;
  }
  check() { this.settings(); }
  async apply() {
    const S = this.settings();
    editPrint(this.app, 'Print settings', (p) => { p.printer = this.printer.value; p.material = this.material.value; p.settings = S; });
  }
}

// ------------------------------------------------------------------ Add Parts
export class AddPartsCmd extends PrintDialog {
  async start() {
    const w = wsOf(this.app);
    // the bodies picked before (the design view clears the selection)
    this.prePicked = [...new Set(this.app.selection.filter((s) => s.bodyId).map((s) => s.bodyId))];
    this.backTo = w?.active && w.show === 'plate' ? 'plate' : null;
    if (this.backTo) await w.setShow('design');
    await super.start();
  }
  async build(d) {
    this.bodies = d.selection('bodies', 'Bodies', { filter: new Set(['body']), multi: true, prompt: 'Select bodies to print' });
    const have = new Set(printOf(this.app.doc.data).parts.map((p) => p.body));
    const pre = (this.prePicked || []).filter((id) => !have.has(id) && this.app.vp.bodies.has(id));
    if (pre.length) this.bodies.set(pre.map((id) => ({ kind: 'body', bodyId: id })));
    this.status = d.info('Solids are printed at a fine refinement; mesh bodies as they are. The parts go on the plate shown and are arranged.');
  }
  pickWith(filter, x, y) { const it = super.pickWith(filter, x, y); return it?.bodyId ? { kind: 'body', bodyId: it.bodyId } : it; }
  async apply() {
    const ids = this.bodies.items.map((it) => it.bodyId);
    if (!ids.length) throw inputError('Select bodies to print');
    this.cleanup();
    if (this.backTo) await wsOf(this.app).setShow('plate');
    const added = await addParts(this.app, ids);
    if (added.tooBig?.length) toast(`Bigger than the bed: ${added.tooBig.join(', ')}. Split for Bed cuts ${added.tooBig.length === 1 ? 'it' : 'them'} in pieces with dowel pins`, 'warn', 6000);
  }
  async cancel() { this.cleanup(); if (this.backTo) await wsOf(this.app).setShow('plate'); }
}

// ------------------------------------------------------------------ Orientation
export class OrientCmd extends PrintDialog {
  async start() {
    const P = printOf(this.app.doc.data);
    const want = this.args?.parts || null;
    this.parts = P.parts.filter((p) => p.plate === P.current && this.app.vp.bodies.has(p.body) && (!want || want.includes(p.id) || want.includes(p.body)));
    if (!this.parts.length) { toast('No parts on this plate: Add Parts first', 'info'); return; }
    await super.start();
  }
  async build(d) {
    this.type = d.dropdown('type', 'Type', [{ value: 'auto', label: 'Automatic' }, { value: 'manual', label: 'Manual' }], 'auto');
    this.prefer = d.dropdown('prefer', 'Optimize For', [{ value: 'support', label: 'Least Support' }, { value: 'height', label: 'Lowest Height' }, { value: 'balanced', label: 'Balanced' }], 'support');
    const a = turnAngles(this.parts[0].R);
    this.ax = d.value('ax', 'Turn X', { kind: 'angle', expr: `${a[0]} deg` });
    this.ay = d.value('ay', 'Turn Y', { kind: 'angle', expr: `${a[1]} deg` });
    this.az = d.value('az', 'Turn Z', { kind: 'angle', expr: `${a[2]} deg` });
    this.status = d.info('');
    d.onChange((id) => { if (id === 'type') this.layout(); });
    this.layout();
  }
  layout() { const m = this.type.value === 'manual'; for (const id of ['ax', 'ay', 'az']) this.dlg.show(id, m); this.dlg.show('prefer', !m); }
  async ranked() {
    if (!this._rank || this._rankFor !== this.prefer.value) { this._rank = await orientAuto(this.app, { parts: this.parts.map((p) => p.id), prefer: this.prefer.value, apply: false }); this._rankFor = this.prefer.value; }
    return this._rank;
  }
  async preview() {
    const tok = (this._tok = (this._tok || 0) + 1);
    let next;
    if (this.type.value === 'manual') {
      if (!this.ax.ok || !this.ay.ok || !this.az.ok) return;
      const R = eulerTurn(this.ax.value, this.ay.value, this.az.value);
      next = await turnedParts(this.app, this.parts.map((p) => ({ id: p.id, R })));
      if (tok !== this._tok || !this.dlg) return;
      sayIn(this.status, 'Turned about X, then Y, then Z, from the part as it is in the design; it stands on the bed after');
    } else {
      sayIn(this.status, 'Trying the faces and sides…');
      const r = await this.ranked();
      if (tok !== this._tok || !this.dlg) return;
      next = await turnedParts(this.app, r.map((o) => ({ id: o.part.id, R: o.best.R })));
      if (tok !== this._tok || !this.dlg) return;
      const b = r[0].best;
      const fmt = (v) => this.app.fmtLen(v);
      sayIn(this.status, `${r.length === 1 ? '' : `${r[0].part.name || 'First part'}: `}support ${volWords(b.support)}, overhang ${areaWords(b.overhang)}, ${lenWords(fmt, b.height)} high (best of ${r[0].ranked.length} kept; ${r[0].ranked.slice(1).map((x) => volWords(x.support)).join(', ')} next)`);
    }
    const w = wsOf(this.app);
    w.previewParts = next;
    w.refresh();
  }
  async apply() {
    if (this.type.value === 'manual') {
      const R = eulerTurn(this.ax.value, this.ay.value, this.az.value);
      await setTurn(this.app, this.parts.map((p) => p.id), R, this.parts.length === 1 ? 'Orient part' : `Orient ${this.parts.length} parts`);
    } else await orientAuto(this.app, { parts: this.parts.map((p) => p.id), prefer: this.prefer.value });
  }
}

// ------------------------------------------------------------------ Supports
export class SupportsCmd extends PrintDialog {
  async build(d) {
    const S = printOf(this.app.doc.data).settings;
    this.on = d.check('supports', 'Supports', S.supports || !this.args?.keep);
    this.type = d.dropdown('supportType', 'Type', [{ value: 'tree', label: 'Tree' }, { value: 'bar', label: 'Bar' }], S.supportType);
    this.angle = d.value('supportAngle', 'Overhang Angle', { kind: 'angle', expr: `${S.supportAngle} deg` });
    this.plateOnly = d.check('plateOnly', 'Build Plate Only', !!S.plateOnly);
    this.density = d.value('supportDensity', 'Density (%)', { kind: 'scalar', expr: String(S.supportDensity) });
    this.gap = d.value('supportGap', 'Z Gap (layers)', { kind: 'scalar', expr: String(S.supportGap) });
    this.status = d.info('Faces leaning past the overhang angle (from upright) and facing down get supports: lit red while the dialog is open.');
    d.onChange((id) => { if (id === 'supports') this.layout(); });
    this.layout();
  }
  layout() { const on = !!this.on.value; for (const id of ['supportType', 'supportAngle', 'plateOnly', 'supportDensity', 'supportGap']) this.dlg.show(id, on); }
  vals() {
    const deg = this.angle.ok ? this.angle.value : NaN;
    if (!(deg >= 10 && deg <= 89)) throw inputError('Overhang Angle: 10 to 89 degrees');
    return { supports: !!this.on.value, supportType: this.type.value, supportAngle: Math.round(deg * 100) / 100, plateOnly: !!this.plateOnly.value, supportDensity: num(this.density, 'Density', 5, 100), supportGap: Math.round(num(this.gap, 'Z Gap', 0, 5)) };
  }
  check() { this.vals(); }
  preview() {
    const w = wsOf(this.app);
    let v; try { v = this.vals(); } catch { return; }
    w.overhangPreview = v.supports ? v.supportAngle : null;
    w.refresh();
  }
  async apply() { const v = this.vals(); editPrint(this.app, v.supports ? 'Supports' : 'Supports off', (p) => { Object.assign(p.settings, v); }); }
}

// ------------------------------------------------------------------ Arrange
export class ArrangeCmd extends PrintDialog {
  async build(d) {
    const S = printOf(this.app.doc.data).settings;
    this.spacing = lenField(d, 'spacing', 'Spacing', S.spacing);
    this.edge = lenField(d, 'edge', 'Edge Margin', S.edge);
    this.step = d.dropdown('step', 'Rotation Step', [{ value: '90', label: '90°' }, { value: '45', label: '45°' }, { value: '360', label: 'None' }], '90');
    this.scope = d.dropdown('scope', 'Arrange', [{ value: 'all', label: 'Every Plate' }, { value: 'plate', label: 'This Plate' }], 'all');
    this.status = d.info('');
  }
  opts() { return { spacing: lenMM(this.spacing, 'Spacing', 0, 100), edge: lenMM(this.edge, 'Edge Margin', 0, 100), step: Number(this.step.value), all: this.scope.value === 'all' }; }
  check() { this.opts(); }
  async preview() {
    const tok = (this._tok = (this._tok || 0) + 1);
    let o; try { o = this.opts(); } catch { return; }
    const r = await arrange(this.app, { ...o, dry: true }).catch((e) => ({ error: e.message }));
    if (tok !== this._tok || !this.dlg) return;
    if (r.error) { this.dlg.message(r.error, 'error'); return; }
    sayIn(this.status, `${r.placed} part${r.placed === 1 ? '' : 's'} on ${r.plates} plate${r.plates === 1 ? '' : 's'}${r.left.length ? `; too big for the bed: ${r.left.join(', ')} (Split for Bed)` : ''}${r.edge_why ? `; ${r.edge_why}` : ''}`);
    const w = wsOf(this.app);
    w.previewParts = r.parts;
    w.refresh();
  }
  async apply() { await arrange(this.app, { ...this.opts(), label: 'Arrange' }); }
}

// ------------------------------------------------------------------ the profiles
// [id, label, value from the profile (mm), lowest, highest (mm), how it is shown]: 'len' = a length field in inches,
// else a millimeter field (printers think in millimeters) whose inches show under the fields
const PRINTER_FIELDS = [
  ['bedX', 'Bed X', (p) => p.bed[0], 10, 3000, 'len'], ['bedY', 'Bed Y', (p) => p.bed[1], 10, 3000, 'len'], ['height', 'Height', (p) => p.height, 10, 3000, 'len'],
  ['nozzle', 'Nozzle (mm)', (p) => p.nozzle, 0.1, 3, 'mm'], ['filament', 'Filament (mm)', (p) => p.filament, 1, 3.5, 'mm'], ['maxSpeed', 'Max Speed (mm/s)', (p) => p.maxSpeed, 5, 2000, 'speed'],
  ['accel', 'Acceleration (mm/s²)', (p) => p.accel, 100, 100000], ['travelSpeed', 'Travel Speed (mm/s)', (p) => p.travelSpeed, 5, 2000, 'speed'],
  ['retractLen', 'Retraction (mm)', (p) => p.retractLen, 0, 10, 'mm'], ['retractSpeed', 'Retraction Speed (mm/s)', (p) => p.retractSpeed, 1, 200, 'speed'], ['zHop', 'Z Hop (mm)', (p) => p.zHop, 0, 5, 'mm'],
];
const MATERIAL_FIELDS = [
  ['nozzle', 'Nozzle (°C)', (m) => m.nozzle, 150, 450], ['nozzleFirst', 'First Layer Nozzle (°C)', (m) => m.nozzleFirst, 150, 450], ['bed', 'Bed (°C)', (m) => m.bed, 0, 150],
  ['fan', 'Fan (%)', (m) => m.fan, 0, 100], ['outer', 'Outer Wall Speed (mm/s)', (m) => m.speed.outer, 5, 1000, 'speed'], ['wall', 'Wall Speed (mm/s)', (m) => m.speed.wall, 5, 1000, 'speed'],
  ['infillSpeed', 'Infill Speed (mm/s)', (m) => m.speed.infill, 5, 1000, 'speed'], ['first', 'First Layer Speed (mm/s)', (m) => m.speed.first, 5, 300, 'speed'], ['maxFlow', 'Max Flow (mm³/s)', (m) => m.maxFlow, 1, 100],
  ['retractLen', 'Retraction (mm)', (m) => m.retractLen, 0, 10, 'mm'], ['density', 'Density (g/cm³)', (m) => m.density, 0.5, 3], ['cost', 'Cost ($/kg)', (m) => m.cost, 0, 1000],
];

class ProfileCmd extends PrintDialog {
  async build(d) {
    const list = this.list();
    this.which = d.dropdown('profile', this.kindWord, list.map((p) => ({ value: p.id, label: `${p.name}${p.own ? ' (yours)' : ''}` })), this.current());
    this.name = d.text('name', 'Name', '');
    this.vals = this.fields.map(([id, label, , , , how]) => [id, d.value(id, label, { kind: how === 'len' ? 'length' : 'scalar', expr: '0' })]);
    this.inchLine = this.fields.some((f) => f[5] === 'mm' || f[5] === 'speed') ? d.info('') : null;
    this.extra(d);
    this.asNew = d.check('asNew', 'Save as New', false);
    this.status = d.info('');
    d.onChange((id) => { if (id === 'profile') this.load(); });
    this.load();
  }
  extra() {}
  load() {
    const p = this.list().find((x) => x.id === this.which.value);
    this.name.el.value = p.name; this.name.value = p.name;
    for (const [id, inp] of this.vals) {
      const f = this.fields.find((x) => x[0] === id);
      inp.el.value = f[5] === 'len' ? inExpr(f[2](p)) : String(f[2](p));
      inp.el.dispatchEvent(new Event('input'));
      if (f[5] === 'len') { inp._mm0 = f[2](p); inp._expr0 = inp.expr ?? inp.el.value; }
    }
    this.loadExtra?.(p);
    this.inches();
    sayIn(this.status, p.own ? 'Yours: kept in Preferences' : `A starting profile: saving it keeps your own copy (in Preferences)${p.verify ? '. Check its numbers against the machine' : ''}`);
  }
  values() {
    const out = {};
    for (const [id, inp] of this.vals) { const f = this.fields.find((x) => x[0] === id); out[id] = f[5] === 'len' ? lenMM(inp, f[1], f[3], f[4]) : num(inp, f[1].replace(/ \(.*/, ''), f[3], f[4]); }
    const name = String(this.name.value || '').trim();
    if (!name) throw inputError('Name: give the profile a name');
    return { name, out };
  }
  check() { this.values(); }
  /** The millimeter fields' inches (and mm/s in in/s), under the fields. */
  inches() {
    if (!this.inchLine) return;
    const said = [];
    for (const [id, inp] of this.vals) {
      const f = this.fields.find((x) => x[0] === id);
      if (!inp.ok || !(f[5] === 'mm' || f[5] === 'speed')) continue;
      said.push(`${f[1].replace(/ \(.*/, '')} ${f[5] === 'mm' ? mmAndIn(inp.value) : speedAndIn(inp.value)}`);
    }
    sayIn(this.inchLine, said.join('; '));
  }
  async apply() {
    const { name, out } = this.values();
    const base = this.list().find((x) => x.id === this.which.value);
    const id = this.asNew.value ? `own-${Date.now().toString(36)}` : base.id;
    const rec = this.make(base, id, name, out);
    saveProfile(this.app, this.prefKey, rec);
    editPrint(this.app, `${this.kindWord}: ${name}`, (p) => { p[this.docKey] = id; });
    toast(`${this.kindWord} saved: ${name}`, 'ok', 2500);
  }
}
export class PrinterProfilesCmd extends ProfileCmd {
  get kindWord() { return 'Printer'; }
  get prefKey() { return 'printers'; }
  get docKey() { return 'printer'; }
  get fields() { return PRINTER_FIELDS; }
  list() { return printersOf(this.app.prefs); }
  current() { return printerOf(this.app).id; }
  extra(d) {
    this.startG = d.text('start', 'Start G-code', '');
    this.endG = d.text('end', 'End G-code', '');
    d.info(`Start and end lines go to the printer as they are (Klipper macros); {nozzle_temp}, {bed_temp}, {first_nozzle_temp}, {first_bed_temp}, {layer_height}, {material}, {layers} are filled in.`);
  }
  loadExtra(p) { this.startG.el.value = p.start; this.startG.value = p.start; this.endG.el.value = p.end; this.endG.value = p.end; }
  make(base, id, name, v) {
    const start = String(this.startG.value || '').trim(), end = String(this.endG.value || '').trim();
    const why = templateProblem(start, end);
    if (why) throw inputError(why);
    return { ...base, id, name, bed: [v.bedX, v.bedY], height: v.height, nozzle: v.nozzle, filament: v.filament, maxSpeed: v.maxSpeed, accel: v.accel, travelSpeed: v.travelSpeed, retractLen: v.retractLen, retractSpeed: v.retractSpeed, zHop: v.zHop, start, end, verify: false };
  }
}
export class MaterialProfilesCmd extends ProfileCmd {
  get kindWord() { return 'Material'; }
  get prefKey() { return 'materials'; }
  get docKey() { return 'material'; }
  get fields() { return MATERIAL_FIELDS; }
  list() { return materialsOf(this.app.prefs); }
  current() { return materialOf(this.app).id; }
  make(base, id, name, v) {
    return { ...base, id, name, nozzle: v.nozzle, nozzleFirst: v.nozzleFirst, bed: v.bed, bedFirst: v.bed, fan: v.fan, maxFlow: v.maxFlow, retractLen: v.retractLen, density: v.density, cost: v.cost, speed: { ...base.speed, outer: v.outer, wall: v.wall, infill: v.infillSpeed, first: v.first } };
  }
}

// ------------------------------------------------------------------ Split for Bed
export class SplitForBedCmd extends PrintDialog {
  async start() {
    const P = printOf(this.app.doc.data);
    const id = this.args?.part;
    this.part = P.parts.find((p) => p.id === id || p.body === id) || null;
    if (!this.part) {
      // the first part too big for the bed: the plate shown first, then the others
      const pr = printerOf(this.app);
      const list = [...P.parts.filter((p) => p.plate === P.current), ...P.parts.filter((p) => p.plate !== P.current)].filter((p) => this.app.vp.bodies.has(p.body));
      const meshes = await bodyMeshes(this.app, list.map((p) => p.body));
      this.part = list.find((p) => {
        if (!meshes.has(p.body)) return false;
        const m = placeMesh(meshes.get(p.body), p.R, 0, 0);
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[i + k]); hi[k] = Math.max(hi[k], m.pos[i + k]); }
        return hi[0] - lo[0] > pr.bed[0] || hi[1] - lo[1] > pr.bed[1] || hi[2] - lo[2] > pr.height;
      }) || null;
    }
    if (!this.part) { toast('Every part fits the bed', 'info'); return; }
    await super.start();
  }
  async build(d) {
    const name = this.part.name || this.app.doc.bodyState?.(this.part.body)?.name || this.part.body;
    d.info(`${name} is cut in two across its longest side that is too long, at its middle. It becomes a Plane Cut step with dowel pin pockets in both halves and the pins as bodies of their own (mesh bodies).`);
    this.pins = d.value('pins', 'Pins', { kind: 'scalar', expr: '2' });
    this.dia = d.value('pinDia', 'Pin Diameter', { kind: 'length', expr: '1/4 in' });
    this.depth = d.value('pinDepth', 'Pin Depth', { kind: 'length', expr: '1/2 in' });
    this.gap = d.value('pinGap', 'Pin Clearance', { kind: 'length', expr: '0.006 in' });
  }
  check() { num(this.pins, 'Pins', 0, 12); if (!(this.dia.value > 0) || !(this.depth.value > 0) || !(this.gap.value >= 0)) throw inputError('Pin Diameter and Pin Depth: more than 0; Pin Clearance: 0 or more'); }
  async apply() {
    this.check();
    this.cleanup();
    const words = await splitForBed(this.app, this.part.id, { pins: Math.round(this.pins.value), diameter: `${this.dia.value} in`, depth: `${this.depth.value} in`, clearance: `${this.gap.value} in` });
    toast(words, 'ok', 6000);
  }
}
