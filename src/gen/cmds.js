// GENERATIVE DESIGN's dialogs: the design space (Preserve Geometry, Obstacle Geometry with its offset, Starting Shape,
// Symmetry Plane), the active load case's structural constraints and loads (SIMULATION's own Supports, Force and
// Pressure dialogs, kept in the load case instead of a study), Moment, the design criteria (Objectives, Manufacturing),
// Study Materials and Study Settings. Each change is ONE undo step (app.editState); an item is edited in place
// (args.edit: the browser's double-click). Faces are kept as stored references and found again at Generate.
import { FeatureCommand, inputError, restorePicks } from '../commands/feature.js';
import { toast } from '../ui/dom.js';
import { SolidSupportCmd, SolidForceCmd, PressureCmd } from '../sim/solidcmds.js';
import { SOLID_GRADES, gradeRow } from '../sim/solidRun.js';
import { planeItem } from '../commands/construct.js';
import { METHODS } from '../sim/topo/mfg.js';
import { RESOLUTIONS, OBJECTIVES } from '../sim/topo/generative.js';
import { activeGen, newGenStudy, activeCase, findCaseItem, newId } from './study.js';

const FACE = new Set(['face']);
const BODY = new Set(['body', 'face', 'edge']);
const PLANE = new Set(['plane', 'face']);
const bodies = (it) => `${it.length} bod${it.length === 1 ? 'y' : 'ies'}`;
const faces = (it) => `${it.length} face${it.length === 1 ? '' : 's'}`;
const ws = (app) => app.genWs;
const st0 = (app) => activeGen(app.doc.data);
const bodyItems = (app, ids) => (ids || []).filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id }));
/** The study's change, one undo step (a study is made when there is none). */
const keepStudy = (app, label, fn) => app.editState(label, (doc) => fn(activeGen(doc.data) || newGenStudy(doc.data)));

/** The base of the study's own dialogs. */
class GenDialog extends FeatureCommand {
  constructor(app, def) { super(app, def, null); }
  get title() { return (this.editItem ? `EDIT ${this.def.label}` : this.def.label).toUpperCase(); }
  get editItem() { return null; }
  acceptPick(sel, it) {
    if (sel.filter === BODY && it.bodyId) { it.kind = 'body'; delete it.i; delete it.p; }
    return true;
  }
  changed() { if (!this.dlg) return; this.update?.(); this.dlg.message(''); ws(this.app)?.refresh(); }
  cleanup() { super.cleanup(); this.app.setSelection([]); ws(this.app)?.refresh(); }
  async cancel() { this.cleanup(); }
  pendingMark() {
    const s = this.faceSel;
    if (!s?.items?.length) return null;
    return { faces: s.items.filter((i) => i.kind === 'face').map((i) => ({ bodyId: i.bodyId, i: i.i })), ...(this.markOf?.() || {}) };
  }
  /** The bodies the open dialog holds, for the canvas's tint (the view draws them as they will be kept). */
  pendingBodies() { const s = this.bodySel; return s?.items?.length ? { ids: s.items.map((i) => i.bodyId), role: this.role } : null; }
  num(inp, what, { min = null, max = null, above = null } = {}) {
    const v = inp.value;
    if (!Number.isFinite(v)) throw inputError(`${what}: a number`);
    if (above !== null && !(v > above)) throw inputError(`${what}: more than ${above}`);
    if (min !== null && v < min) throw inputError(`${what}: at least ${min}`);
    if (max !== null && v > max) throw inputError(`${what}: at most ${max}`);
    return v;
  }
  keep(label, fn) { keepStudy(this.app, label, fn); }
}

// ------------------------------------------------------------------ the design space
/** Preserve Geometry / Obstacle Geometry / Starting Shape: bodies picked (the study's list as it is, to change). */
class BodiesCmd extends GenDialog {
  async build(d) {
    const st = st0(this.app);
    const { list, prompt, words, role, min } = this.def.bodies;
    this.role = role;
    this.bodySel = d.selection('bodies', 'Bodies', { filter: BODY, multi: role !== 'start', min, prompt, describe: bodies });
    if (role === 'obstacle') this.offset = d.value('offset', 'Offset', { kind: 'length', expr: st?.offsetExpr || String(st?.offset ?? 0) });
    d.info(words);
    const pre = this.args?.bodies || (role === 'start' ? (st?.start ? [st.start] : []) : st?.[list] || []);
    if (pre.length) this.bodySel.set(bodyItems(this.app, pre));
  }
  acceptPick(sel, it) {
    super.acceptPick(sel, it);
    const st = st0(this.app);
    const other = { preserve: ['obstacles', 'Obstacle Geometry'], obstacle: ['preserve', 'Preserve Geometry'] }[this.role];
    if (other && it.bodyId && (st?.[other[0]] || []).includes(it.bodyId)) { toast(`That body is ${other[1]} already: take it out there first`, 'info', 2500); return false; }
    if (this.role === 'start' && it.bodyId && [...(st?.preserve || []), ...(st?.obstacles || [])].includes(it.bodyId)) { toast('The starting shape is a body of its own, not Preserve or Obstacle Geometry', 'info', 2500); return false; }
    return true;
  }
  async commit() {
    const ids = [...new Set(this.bodySel.items.map((i) => i.bodyId))];
    const { list, role, min } = this.def.bodies;
    if (ids.length < min) throw inputError('Select the bodies');
    const off = this.offset ? this.num(this.offset, 'Offset', { min: 0 }) : null;
    this.keep(this.def.label, (st) => {
      if (role === 'start') st.start = ids[0] || null;
      else st[list] = ids;
      if (off !== null) { st.offset = off; st.offsetExpr = this.offset.expr; }
    });
    this.cleanup();
  }
}
export const PreserveCmd = BodiesCmd, ObstacleCmd = BodiesCmd, StartShapeCmd = BodiesCmd;
export const BODY_DEFS = {
  preserve: { list: 'preserve', role: 'preserve', min: 1, prompt: 'Select the bodies the outcome keeps', words: 'The outcome keeps these bodies whole: where it mounts, bolts on and takes its loads. Model them as simple blocks, pads or rings around the holes. Constraints and loads go on their faces.' },
  obstacle: { list: 'obstacles', role: 'obstacle', min: 0, prompt: 'Select the bodies the outcome stays out of (none: clears them)', words: 'The outcome stays out of these bodies, and the offset beyond them: a bolt and its wrench, a duct, a moving part, the floor. A cylinder through each bolt hole keeps the bolt\'s way open.' },
  start: { list: 'start', role: 'start', min: 0, prompt: 'Select the starting shape (none: the box around the preserve geometry)', words: 'Optional: the space the outcome may fill. Without one it is the box around the preserve geometry.' },
};

export class SymmetryCmd extends GenDialog {
  get editItem() { const id = this.args?.edit; return id ? (st0(this.app)?.symmetry || []).find((s) => s.id === id) || null : null; }
  async build(d) {
    const ed = this.editItem;
    this.plane = d.selection('plane', 'Plane', { filter: PLANE, prompt: 'Select a plane or a flat face', describe: () => '1 plane' });
    d.info('The outcome comes out the same on both sides of the plane.');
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
    this.keep(`${ed ? 'Edit' : 'Add'} Symmetry Plane`, (st) => { st.symmetry ||= []; if (ed) { const x = st.symmetry.find((s) => s.id === ed.id); if (x) x.plane = plane; } else st.symmetry.push({ id: newId('sy'), plane }); });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ the active load case: SIMULATION's own dialogs
/** A SIMULATION setup dialog kept in the generative study's active load case (or the case the edited item is in). */
function inCase(Base) {
  return class extends Base {
    get edited() { const id = this.args?.edit; const st = st0(this.app); return id && st ? findCaseItem(st, id) : null; }
    keep(label, fn) {
      const caseId = this.edited?.cs?.id;
      keepStudy(this.app, label, (st) => { const cs = (caseId && st.cases.find((c) => c.id === caseId)) || activeCase(st); if (!cs) throw inputError('Make a load case first'); fn(cs); });
    }
    changed() { super.changed(); ws(this.app)?.refresh(); }
    cleanup() { super.cleanup(); ws(this.app)?.refresh(); }
  };
}
export const GenSupportCmd = inCase(SolidSupportCmd);
export const GenForceCmd = inCase(SolidForceCmd);
export const GenPressureCmd = inCase(PressureCmd);

const AXES = [['+x', '+X'], ['-x', '-X'], ['+y', '+Y'], ['-y', '-Y'], ['+z', '+Z'], ['-z', '-Z']];
export class MomentCmd extends GenDialog {
  get editItem() { const id = this.args?.edit; const f = id ? findCaseItem(st0(this.app), id) : null; return f?.item || null; }
  async build(d) {
    const ed = this.editItem;
    this.faceSel = d.selection('faces', 'Faces', { filter: FACE, multi: true, prompt: 'Select the faces it turns', describe: faces });
    this.moment = d.value('moment', 'Moment (in·lb)', { kind: 'scalar', expr: String(ed?.inlb ?? 500), hint: false });
    this.axis = d.dropdown('axis', 'Axis', AXES.map(([value, label]) => ({ value, label })), ed?.axis || '+z');
    d.info('A twist about the axis through the faces\' middle (right-hand rule: the thumb along the axis), spread over the faces by their area. It adds no push or pull of its own.');
    if (ed) await restorePicks(this, this.faceSel, ed.faces);
  }
  markOf() { return { arrow: 'out' }; }
  async commit() {
    if (!this.faceSel.items.length) throw inputError('Select the faces');
    const inlb = this.num(this.moment, 'Moment');
    if (!inlb) throw inputError('Moment: not 0');
    const refs = [];
    for (const r of await this.refs(this.faceSel.items.filter((i) => i.kind === 'face'))) refs.push({ kind: 'face', body: r.body, sig: r.sig, ...(r.nm ? { nm: r.nm } : {}) });
    const item = { kind: 'moment', faces: refs, inlb, axis: this.axis.value };
    const ed = this.editItem, caseId = ed ? findCaseItem(st0(this.app), ed.id)?.cs?.id : null;
    keepStudy(this.app, `${ed ? 'Edit' : 'Add'} Moment`, (st) => {
      const cs = (caseId && st.cases.find((c) => c.id === caseId)) || activeCase(st);
      if (!cs) throw inputError('Make a load case first');
      if (ed) { const k = cs.loads.findIndex((x) => x.id === ed.id); if (k >= 0) cs.loads[k] = { ...item, id: ed.id }; } else cs.loads.push({ id: newId('lo'), ...item });
    });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ design criteria
export class ObjectivesCmd extends GenDialog {
  async build(d) {
    const st = st0(this.app), o = st?.objective || { kind: 'minMass', sf: 2 };
    this.kind = d.dropdown('objective', 'Objective', Object.entries(OBJECTIVES).map(([value, label]) => ({ value, label })), o.kind);
    this.sf = d.value('sf', 'Safety factor', { kind: 'scalar', expr: String(o.sf ?? 2), hint: false });
    this.mass = d.value('mass', 'Mass target (lb)', { kind: 'scalar', expr: String(o.mass ?? 1), hint: false });
    this.limit = d.check('limit', 'Limit displacement', st?.disp > 0);
    this.disp = d.value('disp', 'Displacement', { kind: 'length', expr: st?.dispExpr || String(st?.disp > 0 ? st.disp : 0.01) });
    this.info = d.info('');
  }
  update() {
    const mm = this.kind.value === 'minMass';
    this.dlg.show('sf', mm); this.dlg.show('mass', !mm); this.dlg.show('disp', this.limit.value);
    if (this.info) this.info.textContent = mm ? 'The lightest outcome whose least safety factor (yield over stress) is about this, under every load case.' : 'The stiffest outcome (least movement under the loads) at about this weight in each material.';
  }
  async commit() {
    const mm = this.kind.value === 'minMass';
    const objective = mm ? { kind: 'minMass', sf: this.num(this.sf, 'Safety factor', { min: 1, max: 20 }) } : { kind: 'maxStiffness', mass: this.num(this.mass, 'Mass target', { above: 0 }) };
    const disp = this.limit.value ? this.num(this.disp, 'Displacement', { above: 0 }) : null;
    this.keep('Objectives', (st) => { st.objective = objective; st.disp = disp; if (disp) st.dispExpr = this.disp.expr; else delete st.dispExpr; });
    this.cleanup();
  }
}

const TOOL_SETS = [
  ['+z', 'From the top (+Z)'], ['+z,-z', 'Top and bottom (+Z, -Z)'], ['-y,+y', 'Front and back (-Y, +Y)'], ['-x,+x', 'Left and right (-X, +X)'],
  ['+z,-z,+x,-x,+y,-y', 'All six sides'],
];
const DIRS = [['+z', '+Z'], ['-z', '-Z'], ['+x', '+X'], ['-x', '-X'], ['+y', '+Y'], ['-y', '-Y']];
export class ManufacturingCmd extends GenDialog {
  get editItem() { const id = this.args?.edit; return id ? (st0(this.app)?.methods || []).find((m) => m.id === id) || null : null; }
  async build(d) {
    const ed = this.editItem;
    this.kind = d.dropdown('method', 'Method', Object.entries(METHODS).map(([value, m]) => ({ value, label: m.label })), ed?.kind || this.args?.kind || 'additive');
    this.dir = d.dropdown('dir', 'Direction', DIRS.map(([value, label]) => ({ value, label })), ed?.dir || '+z');
    this.tools = d.dropdown('tools', 'Tool Directions', TOOL_SETS.map(([value, label]) => ({ value, label })), (ed?.dirs || ['+z']).join(','));
    this.overhang = d.value('overhang', 'Overhang Angle', { kind: 'angle', expr: `${ed?.overhang ?? 45} deg` });
    this.tool = d.value('tool', 'Minimum Tool Diameter', { kind: 'length', expr: ed?.toolExpr || String(ed?.tool ?? 0.25) });
    this.thick = d.value('thick', 'Thickness', { kind: 'length', expr: ed?.thicknessExpr || String(ed?.thickness ?? 0.25) });
    this.info = d.info('');
    if (!TOOL_SETS.some(([v]) => v === this.tools.value)) this.tools.value = '+z';
  }
  update() {
    const k = this.kind.value;
    this.dlg.show('dir', k === 'additive' || k === 'cut2');
    this.dlg.show('tools', k === 'mill25' || k === 'mill3');
    this.dlg.show('overhang', k === 'additive');
    this.dlg.show('tool', k === 'mill25' || k === 'mill3');
    this.dlg.show('thick', k === 'cut2');
    const words = {
      unrestricted: 'No limits from how it is made: the most organic shape (cast or printed by hand later).',
      additive: 'Printed up along the direction from a plate: nothing hangs out past the overhang angle from the plate (45° prints without supports).',
      mill25: 'Machined from the tool directions in flat steps: pockets with flat floors, no undercuts.',
      mill3: 'Machined from the tool directions with a ball end: contoured surfaces, no undercuts, nothing narrower than the tool.',
      cut2: 'A plate of this thickness cut straight through along the direction (plasma, laser, waterjet): the outcome is a flat profile, the same all the way through. The plate sits on the preserve geometry\'s low side.',
    }[k];
    if (this.info) this.info.textContent = words;
  }
  async commit() {
    const kind = this.kind.value;
    const m = { kind };
    if (kind === 'additive' || kind === 'cut2') m.dir = this.dir.value;
    if (kind === 'additive') m.overhang = this.num(this.overhang, 'Overhang Angle', { min: 20, max: 80 });
    if (kind === 'mill25' || kind === 'mill3') { m.dirs = this.tools.value.split(','); m.tool = this.num(this.tool, 'Minimum Tool Diameter', { above: 0 }); m.toolExpr = this.tool.expr; }
    if (kind === 'cut2') { m.thickness = this.num(this.thick, 'Thickness', { above: 0 }); m.thicknessExpr = this.thick.expr; }
    const ed = this.editItem;
    this.keep(`${ed ? 'Edit' : 'Add'} ${METHODS[kind].label}`, (st) => {
      st.methods ||= [];
      if (ed) { const k = st.methods.findIndex((x) => x.id === ed.id); if (k >= 0) st.methods[k] = { ...m, id: ed.id }; } else if (!st.methods.some((x) => JSON.stringify({ ...x, id: 0 }) === JSON.stringify({ ...m, id: 0 }))) st.methods.push({ ...m, id: newId('mm') });
    });
    this.cleanup();
  }
}

const NONE = '__none';
export class MaterialsCmd extends GenDialog {
  async build(d) {
    const have = st0(this.app)?.materials || ['a36'];
    const opts = (first) => [...(first ? [] : [{ value: NONE, label: '(none)' }]), ...SOLID_GRADES.filter((g) => g.Fy_ksi > 0 || true).map((g) => ({ value: g.key, label: g.name }))];
    this.slots = [0, 1, 2, 3].map((k) => d.dropdown(`m${k}`, `Material ${k + 1}`, opts(k === 0), have[k] || (k === 0 ? 'a36' : NONE)));
    this.info = d.info('');
  }
  update() {
    const keys = this.slots.map((s) => s.value).filter((v) => v !== NONE);
    const n = new Set(keys).size;
    const noYield = keys.map(gradeRow).filter((g) => g && !(g.Fy_ksi > 0)).map((g) => g.name);
    if (this.info) this.info.textContent = `Each material makes its own outcomes (${n} material${n === 1 ? '' : 's'} times each manufacturing method).${noYield.length ? ` ${noYield.join(', ')}: no yield strength, so Maximize Stiffness only.` : ''}`;
  }
  async commit() {
    const keys = [...new Set(this.slots.map((s) => s.value).filter((v) => v !== NONE))];
    if (!keys.length) throw inputError('Material 1: pick a material');
    this.keep('Study Materials', (st) => { st.materials = keys; });
    this.cleanup();
  }
}

export class GenSettingsCmd extends GenDialog {
  async build(d) {
    const st = st0(this.app);
    this.res = d.dropdown('resolution', 'Resolution', Object.entries(RESOLUTIONS).map(([value, r]) => ({ value, label: r.label })), st?.resolution || 'medium');
    this.its = d.value('its', 'Steps (most)', { kind: 'scalar', expr: String(st?.iterations ?? 40), hint: false });
    d.info('Resolution: how fine the design space is cut for the solver (Coarse is quickest; Fine follows thin members closer and takes several times longer). Steps: the most iterations each outcome takes before it stops.');
  }
  async commit() {
    const n = this.num(this.its, 'Steps', { min: 5, max: 200 });
    this.keep('Study Settings', (st) => { st.resolution = this.res.value; st.iterations = Math.round(n); });
    this.cleanup();
  }
}
