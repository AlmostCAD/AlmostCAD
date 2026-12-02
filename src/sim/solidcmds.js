// SIMULATION's dialogs for the c117s studies: New Study (type and what it studies), and a solid study's setup —
// Supports (fixed, pin, frictionless), Force, Pressure, the thermal loads, Study Materials, Mesh Settings, Contacts,
// the shape regions and Study Settings. Each keeps its change in the design's study as ONE undo step (app.editState);
// an item is edited in place (args.edit: the browser's double-click). Picks are faces or bodies; the faces are kept as
// stored references and found again at Solve. The view draws what a dialog holds while it is open (pendingMark).
import { FeatureCommand, inputError, restorePicks } from '../commands/feature.js';
import { toast } from '../ui/dom.js';
import { activeStudy, newStudy } from './doc.js';
import { STUDY_TYPES, typeOf, isSolid, addItem, findItem, replaceItem, SUPPORT_KINDS, CONTACT_KINDS, THERMAL_KINDS, DIR_VEC } from './solidStudy.js';
import { SOLID_GRADES, gradeRow, solidGrade } from './solidRun.js';
import { planeItem } from '../commands/construct.js';
import { COLORS } from '../view/viewport.js';
import { MOMENT_AXES, MOMENT_WORDS } from './solid/moment.js'; // 0.116.0 m116

const FACE = new Set(['face']);
const BODY = new Set(['body', 'face', 'edge']);
const PLANE = new Set(['plane', 'face']);
const faces = (it) => `${it.length} face${it.length === 1 ? '' : 's'}`;
const bodies = (it) => `${it.length} bod${it.length === 1 ? 'y' : 'ies'}`;
const ws = (app) => app.simWs;
const DIRS = [['normal', 'Normal (into the faces)'], ['down', 'Down'], ['up', 'Up'], ['+x', '+X'], ['-x', '-X'], ['+y', '+Y'], ['-y', '-Y']];

/** The base of the solid study's dialogs. */
class SolidDialog extends FeatureCommand {
  constructor(app, def) { super(app, def, null); }
  get edited() { const id = this.args?.edit; const st = activeStudy(this.app.doc.data); return id && st ? findItem(st, id) : null; }
  get editItem() { return this.edited?.item || null; }
  get title() { return (this.editItem ? `EDIT ${this.def.label}` : this.def.label).toUpperCase(); }
  /** A face pick lights as a face; a body pick (any of its faces or edges) as its body. */
  acceptPick(sel, it) {
    if (sel.filter === BODY && it.bodyId) { it.kind = 'body'; delete it.i; delete it.p; }
    return true;
  }
  changed() {
    if (!this.dlg) return;
    this.update?.();
    this.dlg.message('');
    ws(this.app)?.refresh();
  }
  cleanup() {
    super.cleanup();
    this.app.setSelection([]);
    ws(this.app)?.refresh();
  }
  async cancel() { this.cleanup(); }
  /** The faces picked as the study keeps them (stored references). */
  async faceRefs(sel) {
    const out = [];
    for (const r of await this.refs(sel.items.filter((i) => i.kind === 'face'))) out.push({ kind: 'face', body: r.body, sig: r.sig, ...(r.nm ? { nm: r.nm } : {}) });
    return out;
  }
  /** The study's change, one undo step. */
  keep(label, fn) { this.app.editState(label, (doc) => fn(activeStudy(doc.data))); }
  /** Put an edited item's faces back in the box. */
  async restoreFaces(sel, refs) { if (refs?.length) await restorePicks(this, sel, refs); }
  /** What the view draws for the open dialog: the faces picked and the mark they will get. */
  pendingMark() {
    const s = this.faceSel;
    if (!s?.items?.length) return null;
    return { faces: s.items.filter((i) => i.kind === 'face').map((i) => ({ bodyId: i.bodyId, i: i.i })), ...(this.markOf?.() || {}) };
  }
  need(sel, words) { if (!sel.items.length) throw inputError(`Select ${words}`); }
  num(inp, what, { min = null, max = null, above = null } = {}) {
    const v = inp.value;
    if (!Number.isFinite(v)) throw inputError(`${what}: a number`);
    if (above !== null && !(v > above)) throw inputError(`${what}: more than ${above}`);
    if (min !== null && v < min) throw inputError(`${what}: at least ${min}`);
    if (max !== null && v > max) throw inputError(`${what}: at most ${max}`);
    return v;
  }
}

// ------------------------------------------------------------------ New Study
export class NewStudyCmd extends FeatureCommand {
  constructor(app, def) { super(app, def, null); }
  async build(d) {
    const app = this.app;
    const hasFrame = (await ws(app)?.loadMembers())?.length > 0;
    this.type = d.dropdown('type', 'Type', Object.entries(STUDY_TYPES).map(([value, t]) => ({ value, label: t.label })), this.args?.type || 'static');
    this.model = d.dropdown('model', 'Studies', [{ value: 'frame', label: 'The frame members' }, { value: 'solid', label: 'Solid bodies' }], this.args?.kind || (hasFrame ? 'frame' : 'solid'));
    this.bodies = d.selection('bodies', 'Bodies', { filter: BODY, multi: true, min: 0, prompt: 'Select bodies (none: every body shown)', describe: bodies });
    this.modes = d.value('modes', 'Modes', { kind: 'scalar', expr: '8', hint: false });
    this.supports = d.dropdown('supports', 'Supports', [{ value: 'held', label: 'The study\'s supports' }, { value: 'free', label: 'None (free)' }], 'held');
    this.info = d.info('');
    this.hasFrame = hasFrame;
  }
  acceptPick(sel, it) { if (it.bodyId) { it.kind = 'body'; delete it.i; delete it.p; } return true; }
  changed() {
    if (!this.dlg) return;
    const t = this.type.value, frameOk = STUDY_TYPES[t].frames;
    const solid = this.model.value === 'solid' || !frameOk;
    this.dlg.show('model', frameOk);
    this.dlg.show('bodies', solid);
    this.dlg.show('modes', t === 'modal' || t === 'buckling');
    this.dlg.show('supports', t === 'modal');
    const words = {
      static: 'How it holds under its loads: stress, safety factor, how far it moves.',
      modal: 'Its natural frequencies (Hz) and how it moves at each: the lowest modes first.',
      thermal: 'Steady heat: the temperatures and the heat flowing, from temperatures, convection, heat put in and radiation.',
      thermalStress: 'Steady heat first, then the stress the temperature change makes (with any loads).',
      buckling: 'The multiple of its loads at which it buckles, and how: the lowest first.',
      shape: 'The stiffest shape for its loads that keeps a share of its mass: a guide for a redesign.',
    }[t];
    this.dlg.message('');
    if (this.info) this.info.textContent = words;
  }
  async commit() {
    const type = this.type.value;
    const kind = STUDY_TYPES[type].frames && this.model.value === 'frame' ? 'frame' : 'solid';
    if (kind === 'frame' && !this.hasFrame) throw inputError('Studies: the design has no frame members (Insert Frame builds them); pick Solid bodies');
    const modes = this.modes.value;
    if ((type === 'modal' || type === 'buckling') && !(modes >= 1 && modes <= 30)) throw inputError('Modes: 1 to 30');
    const ids = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    this.app.editState('New Study', (doc) => {
      const st = newStudy(doc.data, null, { type, kind });
      if (type === 'modal' || type === 'buckling') st.modes = Math.round(modes);
      if (type === 'modal') st.free = this.supports.value === 'free';
      if (kind === 'solid' && ids.length) st.bodies = ids;
    });
    this.cleanup();
    this.app.setSelection([]);
    if (this.app.tab !== 'simSetup') this.app.setTab('simSetup');
    const st = activeStudy(this.app.doc.data);
    toast(`${st.name}: ${kind === 'solid' ? (type === 'thermal' ? 'add thermal loads' : type === 'modal' ? 'add supports (or none)' : 'add supports and loads') : 'add supports and loads'}, then Solve`, 'info', 3500);
  }
  async cancel() { this.cleanup(); }
}

// ------------------------------------------------------------------ Supports
export class SolidSupportCmd extends SolidDialog {
  async build(d) {
    const ed = this.editItem;
    this.faceSel = d.selection('faces', 'Faces', { filter: FACE, multi: true, prompt: 'Select the faces it holds', describe: faces });
    this.kind = d.dropdown('kind', 'Type', Object.entries(SUPPORT_KINDS).map(([value, label]) => ({ value, label })), ed?.kind || this.args?.kind || this.def.supportKind || 'fixed');
    this.radial = d.check('radial', 'Radial', ed ? ed.radial !== false : true);
    this.axial = d.check('axial', 'Axial', ed ? ed.axial !== false : true);
    this.tangential = d.check('tangential', 'Tangential', ed ? !!ed.tangential : false);
    d.info('Fixed: the faces do not move. Pin: a round face held on its axis, free to turn unless Tangential. Frictionless: held square to the faces, free to slide along them.');
    if (ed) await this.restoreFaces(this.faceSel, ed.faces);
  }
  update() { for (const k of ['radial', 'axial', 'tangential']) this.dlg.show(k, this.kind.value === 'pin'); }
  markOf() { return { support: this.kind.value === 'fixed' ? 'fixed' : this.kind.value === 'pin' ? 'pinned' : 'roller' }; }
  async commit() {
    this.need(this.faceSel, 'the faces');
    const kind = this.kind.value;
    if (kind === 'pin' && !this.radial.value && !this.axial.value && !this.tangential.value) throw inputError('Pin: hold at least one of Radial, Axial, Tangential');
    const item = { kind, faces: await this.faceRefs(this.faceSel), ...(kind === 'pin' ? { radial: this.radial.value, axial: this.axial.value, tangential: this.tangential.value } : {}) };
    const ed = this.editItem;
    this.keep(`${ed ? 'Edit' : 'Add'} ${SUPPORT_KINDS[kind]} Support`, (st) => { if (ed) replaceItem(st, ed.id, item); else addItem(st, 'supports', item); });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ Force, Pressure
export class SolidForceCmd extends SolidDialog {
  async build(d) {
    const ed = this.editItem;
    this.faceSel = d.selection('faces', 'Faces', { filter: FACE, multi: true, prompt: 'Select the faces it pushes on', describe: faces });
    this.force = d.value('force', 'Force (lb)', { kind: 'scalar', expr: String(ed?.lb ?? 100), hint: false });
    this.dir = d.dropdown('dir', 'Direction', DIRS.map(([value, label]) => ({ value, label })), ed?.dir || 'down');
    d.info('The whole force, spread over the faces by their area.');
    if (ed) await this.restoreFaces(this.faceSel, ed.faces);
  }
  markOf() { const d = this.dir.value; return { arrow: d === 'normal' ? 'in' : DIR_VEC[d] }; }
  async commit() {
    this.need(this.faceSel, 'the faces');
    const lb = this.num(this.force, 'Force', { above: 0 });
    const item = { kind: 'force', faces: await this.faceRefs(this.faceSel), lb, dir: this.dir.value };
    const ed = this.editItem;
    this.keep(`${ed ? 'Edit' : 'Add'} Force`, (st) => { if (ed) replaceItem(st, ed.id, item); else addItem(st, 'loads', item); });
    this.cleanup();
  }
}

export class PressureCmd extends SolidDialog {
  async build(d) {
    const ed = this.editItem;
    this.faceSel = d.selection('faces', 'Faces', { filter: FACE, multi: true, prompt: 'Select the faces it presses on', describe: faces });
    this.psi = d.value('psi', 'Pressure (psi)', { kind: 'scalar', expr: String(ed?.psi ?? 10), hint: false });
    d.info('Pushes square into each face (a negative pressure pulls). A duct\'s or a tank\'s pressure goes on its inside faces.');
    if (ed) await this.restoreFaces(this.faceSel, ed.faces);
  }
  markOf() { return { arrow: (this.psi.value || 0) < 0 ? 'out' : 'in' }; }
  async commit() {
    this.need(this.faceSel, 'the faces');
    const psi = this.num(this.psi, 'Pressure');
    if (psi === 0) throw inputError('Pressure: not 0');
    const item = { kind: 'pressure', faces: await this.faceRefs(this.faceSel), psi };
    const ed = this.editItem;
    this.keep(`${ed ? 'Edit' : 'Add'} Pressure`, (st) => { if (ed) replaceItem(st, ed.id, item); else addItem(st, 'loads', item); });
    this.cleanup();
  }
}

// --- 0.116.0 m116 --- Moment on solid bodies (GENERATIVE's Moment: the same rows, words and stored item)
const MOMENT_AXIS_ROWS = [['+x', '+X'], ['-x', '-X'], ['+y', '+Y'], ['-y', '-Y'], ['+z', '+Z'], ['-z', '-Z']];
export class SolidMomentCmd extends SolidDialog {
  async build(d) {
    const ed = this.editItem;
    this.faceSel = d.selection('faces', 'Faces', { filter: FACE, multi: true, prompt: 'Select the faces it turns', describe: faces });
    this.moment = d.value('moment', 'Moment (in·lb)', { kind: 'scalar', expr: String(ed?.inlb ?? 500), hint: false });
    this.axis = d.dropdown('axis', 'Axis', MOMENT_AXIS_ROWS.map(([value, label]) => ({ value, label })), ed?.axis || '+z');
    d.info(MOMENT_WORDS);
    if (ed) await this.restoreFaces(this.faceSel, ed.faces);
  }
  markOf() { return { arrow: MOMENT_AXES[this.axis.value] || MOMENT_AXES['+z'], twice: true }; }
  async commit() {
    this.need(this.faceSel, 'the faces');
    const inlb = this.num(this.moment, 'Moment');
    if (!inlb) throw inputError('Moment: not 0');
    const item = { kind: 'moment', faces: await this.faceRefs(this.faceSel), inlb, axis: this.axis.value };
    const ed = this.editItem;
    this.keep(`${ed ? 'Edit' : 'Add'} Moment`, (st) => { if (ed) replaceItem(st, ed.id, item); else addItem(st, 'loads', item); });
    this.cleanup();
  }
}
// --- end 0.116.0 m116 ---

// ------------------------------------------------------------------ the thermal loads
export class ThermalCmd extends SolidDialog {
  async build(d) {
    const kind = this.def.thermal, ed = this.editItem;
    this.kindOf = kind;
    if (kind === 'internal') this.bodySel = d.selection('bodies', 'Bodies', { filter: BODY, multi: true, min: 0, prompt: 'Select the bodies (none: every body)', describe: bodies });
    else this.faceSel = d.selection('faces', 'Faces', { filter: FACE, multi: true, prompt: kind === 'radiation' ? 'Select the faces that radiate' : kind === 'convection' ? 'Select the faces air or water flows over' : kind === 'heat' ? 'Select the faces the heat goes in by' : 'Select the faces held at the temperature', describe: faces });
    if (kind === 'temperature') this.a = d.value('F', 'Temperature (°F)', { kind: 'scalar', expr: String(ed?.F ?? 200), hint: false });
    if (kind === 'convection') {
      this.a = d.value('film', 'Film coefficient (BTU/hr·ft²·°F)', { kind: 'scalar', expr: String(ed?.film ?? 2), hint: false });
      this.b = d.value('ambient', 'Ambient (°F)', { kind: 'scalar', expr: String(ed?.ambient ?? 70), hint: false });
    }
    if (kind === 'heat' || kind === 'internal') this.a = d.value('btu', 'Heat (BTU/hr)', { kind: 'scalar', expr: String(ed?.btu ?? 100), hint: false });
    if (kind === 'radiation') {
      this.a = d.value('emissivity', 'Emissivity', { kind: 'scalar', expr: String(ed?.emissivity ?? 0.8), hint: false });
      this.b = d.value('ambient', 'Ambient (°F)', { kind: 'scalar', expr: String(ed?.ambient ?? 70), hint: false });
    }
    d.info({
      temperature: 'The faces are held at this temperature (a heater plate, a chilled wall).',
      convection: 'Air or water carries heat off (or on) at the film coefficient: still air about 1, moving air 2 to 20, water 50 to 2,000 BTU/hr·ft²·°F.',
      heat: 'This much heat goes into the part through the faces, spread by their area.',
      internal: 'This much heat is made inside the bodies (a motor, a resistor), spread by volume.',
      radiation: 'The faces trade heat with their surroundings as a gray body: emissivity 0 (polished) to 1 (black paint about 0.9).',
    }[kind]);
    if (ed?.faces && this.faceSel) await this.restoreFaces(this.faceSel, ed.faces);
    if (ed?.bodies && this.bodySel) this.bodySel.set(ed.bodies.filter((id) => this.app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })));
  }
  markOf() { return { arrow: this.kindOf === 'heat' ? 'in' : 'out', color: COLORS.cutGlow }; }
  async commit() {
    const kind = this.kindOf, ed = this.editItem;
    const item = { kind };
    if (kind === 'internal') item.bodies = [...new Set(this.bodySel.items.map((i) => i.bodyId))];
    else { this.need(this.faceSel, 'the faces'); item.faces = await this.faceRefs(this.faceSel); }
    if (kind === 'temperature') item.F = this.num(this.a, 'Temperature', { min: -459.67 });
    if (kind === 'convection') { item.film = this.num(this.a, 'Film coefficient', { above: 0 }); item.ambient = this.num(this.b, 'Ambient', { min: -459.67 }); }
    if (kind === 'heat' || kind === 'internal') { item.btu = this.num(this.a, 'Heat'); if (!item.btu) throw inputError('Heat: not 0'); }
    if (kind === 'radiation') { item.emissivity = this.num(this.a, 'Emissivity', { above: 0, max: 1 }); item.ambient = this.num(this.b, 'Ambient', { min: -459.67 }); }
    this.keep(`${ed ? 'Edit' : 'Add'} ${THERMAL_KINDS[kind]}`, (st) => { if (ed) replaceItem(st, ed.id, item); else addItem(st, 'thermal', item); });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ Study Materials (solid)
const AS_MODELED = '__model';
export class SolidMaterialsCmd extends SolidDialog {
  async build(d) {
    const app = this.app, st = activeStudy(app.doc.data);
    this.bodySel = d.selection('bodies', 'Bodies', { filter: BODY, multi: true, prompt: 'Select the bodies', describe: bodies });
    const pre = (this.args?.bodies || app.selection.filter((s) => s.bodyId).map((s) => s.bodyId)).filter((id) => app.vp.bodies.has(id));
    const own = [...new Set(pre.map((id) => st?.materials?.[id] || AS_MODELED))];
    this.grade = d.dropdown('grade', 'Material', [{ value: AS_MODELED, label: 'As modeled (its physical material, else A36 steel)' }, ...SOLID_GRADES.map((g) => ({ value: g.key, label: g.name }))], own.length === 1 ? own[0] : AS_MODELED);
    this.info = d.info('');
    if (pre.length) this.bodySel.set([...new Set(pre)].map((id) => ({ kind: 'body', bodyId: id })));
  }
  update() {
    const g = this.grade.value === AS_MODELED ? (this.bodySel.items[0] ? solidGrade(this.app, activeStudy(this.app.doc.data), this.bodySel.items[0].bodyId) : null) : gradeRow(this.grade.value);
    const el = this.info;
    const t = g?.thermal;
    const words = g ? `${g.name}: E ${g.E_ksi.toLocaleString()} ksi${g.Fy_ksi ? `, yield ${g.Fy_ksi} ksi` : ', no yield strength (no safety factor)'}${t ? `, conductivity ${t.k_btu_hr_ft_F} BTU/hr·ft·°F, expansion ${t.alpha_uin_in_F} µin/in·°F` : ''}.` : 'The stiffness, strength and heat properties the bodies are studied with.';
    if (el) el.textContent = words;
  }
  async commit() {
    this.need(this.bodySel, 'the bodies');
    const ids = [...new Set(this.bodySel.items.map((i) => i.bodyId))];
    const key = this.grade.value === AS_MODELED ? null : this.grade.value;
    this.keep(key ? `Study Material ${gradeRow(key).name}` : 'Study Material As Modeled', (st) => { st.materials ||= {}; for (const id of ids) { if (key) st.materials[id] = key; else delete st.materials[id]; } });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ Mesh Settings
export class MeshCmd extends SolidDialog {
  async build(d) {
    const st = activeStudy(this.app.doc.data), ms = st?.mesh || {};
    const ed = this.editItem;
    this.size = d.dropdown('sizeKind', 'Element Size', [{ value: 'auto', label: 'Automatic (from the part\'s size)' }, { value: 'custom', label: 'Custom' }], ms.size > 0 ? 'custom' : 'auto');
    this.len = d.value('size', 'Size', { kind: 'length', expr: ms.sizeExpr || String(ms.size > 0 ? ms.size : 0.5) });
    this.curv = d.check('curvature', 'Curvature Refine', ms.curvature !== false);
    this.faceSel = d.selection('faces', 'Local Refine', { filter: FACE, multi: true, min: 0, prompt: 'Select faces to mesh finer (optional)', describe: faces });
    this.local = d.value('local', 'Local Size', { kind: 'length', expr: String(ed?.size ?? 0.125) });
    d.info('Smaller elements follow the shape and the stress closer, and take longer. Curved faces (holes, rounds) get smaller elements on their own; a local size goes no finer than a quarter of the element size.');
    if (ed) await this.restoreFaces(this.faceSel, ed.faces);
  }
  update() { this.dlg.show('size', this.size.value === 'custom'); this.dlg.show('local', this.faceSel.items.length > 0); }
  async commit() {
    const custom = this.size.value === 'custom';
    const size = custom ? this.num(this.len, 'Size', { above: 0 }) : null;
    const refine = this.faceSel.items.length ? { faces: await this.faceRefs(this.faceSel), size: this.num(this.local, 'Local Size', { above: 0 }) } : null;
    const ed = this.editItem;
    this.keep('Mesh Settings', (st) => {
      st.mesh ||= { refine: [] };
      st.mesh.size = size;
      if (custom) st.mesh.sizeExpr = this.len.expr; else delete st.mesh.sizeExpr;
      st.mesh.curvature = this.curv.value;
      if (ed && refine) replaceItem(st, ed.id, refine);
      else if (refine) addItem(st, 'mesh.refine', refine);
    });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ Contacts
export class ContactsCmd extends SolidDialog {
  async build(d) {
    const ed = this.editItem;
    this.bodySel = d.selection('bodies', 'Bodies', { filter: BODY, multi: true, prompt: 'Select the two bodies that touch', describe: bodies });
    this.kind = d.dropdown('kind', 'Type', Object.entries(CONTACT_KINDS).map(([value, label]) => ({ value, label })), ed?.kind || 'separation');
    d.info('Bonded: the bodies act as one where they touch (every touching pair is bonded unless listed). Separation: they push on each other but may part. Sliding: they stay together but slide freely along the faces.');
    if (ed) this.bodySel.set([ed.a, ed.b].filter((id) => this.app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })));
  }
  async commit() {
    const ids = [...new Set(this.bodySel.items.map((i) => i.bodyId))];
    if (ids.length !== 2) throw inputError('Bodies: select two bodies');
    const [a, b] = ids.sort();
    const kind = this.kind.value, ed = this.editItem;
    this.keep(`${ed ? 'Edit' : 'Set'} ${CONTACT_KINDS[kind]} Contact`, (st) => {
      st.contacts ||= [];
      const had = st.contacts.find((c) => c.a === a && c.b === b && c.id !== ed?.id);
      if (had) had.kind = kind;
      else if (ed) replaceItem(st, ed.id, { a, b, kind });
      else addItem(st, 'contacts', { a, b, kind });
    });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ Shape Optimization's regions
export class PreserveCmd extends SolidDialog {
  async build(d) {
    const ed = this.editItem;
    this.how = d.dropdown('how', 'Region', [{ value: 'faces', label: 'Around faces' }, { value: 'bodies', label: 'Whole bodies' }], ed?.bodies ? 'bodies' : 'faces');
    this.faceSel = d.selection('faces', 'Faces', { filter: FACE, multi: true, prompt: 'Select the faces to keep material around', describe: faces });
    this.bodySel = d.selection('bodies', 'Bodies', { filter: BODY, multi: true, min: 0, prompt: 'Select the bodies to keep whole', describe: bodies });
    this.thick = d.value('thick', 'Distance', { kind: 'length', expr: String(ed?.thick ?? 0.25) });
    d.info('Material here is kept whatever the optimizer finds: bolt holes, mounting faces, where parts meet. The faces loads and supports are on are always kept.');
    if (ed?.faces) await this.restoreFaces(this.faceSel, ed.faces);
    if (ed?.bodies) this.bodySel.set(ed.bodies.map((id) => ({ kind: 'body', bodyId: id })));
  }
  update() {
    const f = this.how.value === 'faces';
    this.dlg.show('faces', f); this.dlg.show('thick', f); this.dlg.show('bodies', !f);
    this.faceSel.min = f ? 1 : 0; this.bodySel.min = f ? 0 : 1;
  }
  markOf() { return { color: COLORS.simPreserve }; }
  async commit() {
    const ed = this.editItem;
    let item;
    if (this.how.value === 'faces') { this.need(this.faceSel, 'the faces'); item = { faces: await this.faceRefs(this.faceSel), thick: this.num(this.thick, 'Distance', { above: 0 }) }; }
    else { this.need(this.bodySel, 'the bodies'); item = { bodies: [...new Set(this.bodySel.items.map((i) => i.bodyId))] }; }
    this.keep(`${ed ? 'Edit' : 'Add'} Preserve Region`, (st) => { st.shape ||= {}; if (ed) replaceItem(st, ed.id, item); else addItem(st, 'shape.preserve', item); });
    this.cleanup();
  }
}

export class ObstacleCmd extends SolidDialog {
  async build(d) {
    const ed = this.editItem;
    this.bodySel = d.selection('bodies', 'Bodies', { filter: BODY, multi: true, prompt: 'Select bodies the shape must stay out of', describe: bodies });
    d.info('A body drawn where nothing may go (a bolt\'s clearance, a duct\'s path, another part): the optimizer keeps that space empty. It is not studied itself.');
    if (ed) this.bodySel.set(ed.bodies.map((id) => ({ kind: 'body', bodyId: id })));
  }
  async commit() {
    this.need(this.bodySel, 'the bodies');
    const ed = this.editItem, item = { bodies: [...new Set(this.bodySel.items.map((i) => i.bodyId))] };
    this.keep(`${ed ? 'Edit' : 'Add'} Obstacle Region`, (st) => { st.shape ||= {}; if (ed) replaceItem(st, ed.id, item); else addItem(st, 'shape.obstacles', item); });
    this.cleanup();
  }
}

export class SymmetryCmd extends SolidDialog {
  async build(d) {
    const ed = this.editItem;
    this.plane = d.selection('plane', 'Plane', { filter: PLANE, prompt: 'Select a plane or a flat face', describe: () => '1 plane' });
    d.info('The shape comes out the same on both sides of the plane.');
    if (ed?.plane) this.plane.set(planeItem(ed.plane));
  }
  acceptPick(sel, it) {
    if (it.kind === 'face' && it.faceType && it.faceType !== 'PLANE') { toast('Pick a plane or a flat face', 'info', 2500); return false; }
    return true;
  }
  async commit() {
    const it = this.plane.items[0];
    if (!it) throw inputError('Select a plane or a flat face');
    const plane = it.kind === 'plane' ? it.ref : { kind: 'face', ref: await this.app.refFor(it) };
    const ed = this.editItem;
    this.keep(`${ed ? 'Edit' : 'Add'} Symmetry Plane`, (st) => { st.shape ||= {}; if (ed) replaceItem(st, ed.id, { plane }); else addItem(st, 'shape.symmetry', { plane }); });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ Study Settings
export class StudySettingsCmd extends FeatureCommand {
  constructor(app, def) { super(app, def, null); }
  async build(d) {
    const st = activeStudy(this.app.doc.data), type = typeOf(st);
    this.st = st;
    if (type === 'modal' || type === 'buckling') this.modes = d.value('modes', 'Modes', { kind: 'scalar', expr: String(st.modes ?? (type === 'modal' ? 8 : 4)), hint: false });
    if (type === 'modal') this.supports = d.dropdown('supports', 'Supports', [{ value: 'held', label: 'The study\'s supports' }, { value: 'free', label: 'None (free)' }], st.free ? 'free' : 'held');
    if (type === 'thermalStress') this.ref = d.value('ref', 'Stress-free temperature (°F)', { kind: 'scalar', expr: String(st.ref ?? 70), hint: false });
    if (type === 'shape') {
      this.target = d.value('target', 'Target mass (%)', { kind: 'scalar', expr: String(Math.round((st.shape?.target ?? 0.4) * 100)), hint: false });
      this.its = d.value('its', 'Steps (most)', { kind: 'scalar', expr: String(st.shape?.iterations ?? 40), hint: false });
    }
    d.info({
      modal: 'How many modes to find, lowest first, and whether the supports hold it (none: it floats free, as hung on a soft spring).',
      buckling: 'How many buckling modes to find, lowest load multiple first.',
      thermalStress: 'The temperature the part has no stress at (made, assembled): the change from it makes the stress.',
      shape: 'How much of the design space\'s mass to keep, and the most steps the optimizer takes.',
    }[type] || '');
  }
  async commit() {
    const st = this.st, type = typeOf(st);
    const patch = {};
    if (this.modes) { const m = this.modes.value; if (!(m >= 1 && m <= 30)) throw inputError('Modes: 1 to 30'); patch.modes = Math.round(m); }
    if (this.supports) patch.free = this.supports.value === 'free';
    if (this.ref) { const r = this.ref.value; if (!Number.isFinite(r) || r < -459.67) throw inputError('Stress-free temperature: above absolute zero (-459.67 °F)'); patch.ref = r; }
    if (this.target) {
      const t = this.target.value, n = this.its.value;
      if (!(t >= 5 && t <= 95)) throw inputError('Target mass: 5 to 95 %');
      if (!(n >= 5 && n <= 400)) throw inputError('Steps: 5 to 400');
      patch.shape = { target: t / 100, iterations: Math.round(n) };
    }
    this.app.editState('Study Settings', (doc) => {
      const s = activeStudy(doc.data);
      for (const [k, v] of Object.entries(patch)) { if (k === 'shape') { s.shape ||= {}; Object.assign(s.shape, v); } else s[k] = v; }
    });
    void type;
    this.cleanup();
    this.app.simWs?.refresh();
  }
  async cancel() { this.cleanup(); }
}

export { isSolid };
