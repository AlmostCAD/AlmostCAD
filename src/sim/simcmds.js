// SIMULATION > SETUP's dialogs: what the frame study holds, picked on the frame and kept with the design as one undo
// step (app.editState, nothing rebuilds), written the way MODIFY > Physical Material is (src/commands/material.js).
//   Supports       joints held fixed, pinned or on a roller
//   Force          a force on joints or on points along members
//   Spread Load    a load spread along members (pounds per foot)
//   Pinned Ends    member ends bolted, not welded: no bending carried through
//   Study Materials a member's own grade for the study
// The joints are the view's own picks (kind 'joint': SimWorkspace.pickJoint); a member is a frame member's body.
import { FeatureCommand, inputError } from '../commands/feature.js';
import { toast } from '../ui/dom.js';
import { activeStudy, newStudy, addSupport, addLoad, setEnd, setGrade, removeItem } from './doc.js';
import { GRADES } from './run.js';

const DIRS = [
  { value: 'down', label: 'Down', v: [0, 0, -1] }, { value: 'up', label: 'Up', v: [0, 0, 1] },
  { value: '+x', label: '+X', v: [1, 0, 0] }, { value: '-x', label: '-X', v: [-1, 0, 0] },
  { value: '+y', label: '+Y', v: [0, 1, 0] }, { value: '-y', label: '-Y', v: [0, -1, 0] },
];
const dirOf = (value) => (DIRS.find((d) => d.value === value) || DIRS[0]).v;
/** The direction a vector points (the dropdown's value), down when it is none of them. */
function dirValue(v) {
  const n = Math.hypot(...v) || 1;
  const u = v.map((x) => x / n);
  return (DIRS.find((d) => d.v.every((x, k) => Math.abs(x - u[k]) < 1e-6)) || DIRS[0]).value;
}
/** Words for a direction from automation: "down", "-z", "+x", "up"... */
function dirFromWords(t) {
  const s = String(t ?? '').trim().toLowerCase().replace(/\s+/g, '');
  const map = { down: 'down', '-z': 'down', up: 'up', '+z': 'up', z: 'up', '+x': '+x', x: '+x', '-x': '-x', '+y': '+y', y: '+y', '-y': '-y' };
  if (!map[s]) throw inputError(`Direction: "${t}" is not one of down, up, +x, -x, +y, -y`);
  return map[s];
}

const MEMBER_FILTER = new Set(['body', 'face', 'edge']);
const JOINT_FILTER = new Set(['joint']);
const WHERE_FILTER = new Set(['joint', 'body', 'face', 'edge']);

/** The SIMULATION workspace's view (the joints, the members). */
const wsOf = (app) => app.simWs;

/** The study to change: the active one, made the first time (a "Frame study 1"). */
function studyFor(doc) {
  return activeStudy(doc.data) || newStudy(doc.data);
}

/** The base of SIMULATION's dialogs: joint picks, member picks, a study item edited in place. */
class SimDialog extends FeatureCommand {
  constructor(app, def) {
    // (an item of the study to edit comes as args.edit, not as a timeline feature)
    super(app, def, null);
  }
  get editItem() {
    const id = this.args?.edit;
    if (!id) return null;
    const st = activeStudy(this.app.doc.data);
    return st?.supports?.find((x) => x.id === id) || st?.loads?.find((x) => x.id === id) || null;
  }
  get title() { return (this.editItem ? `EDIT ${this.def.label}` : this.def.label).toUpperCase(); }

  async start() {
    await wsOf(this.app)?.loadMembers();
    await super.start();
  }

  /** A joint first (the view's own pick), then what DESIGN picks. */
  pickWith(filter, x, y) {
    if (filter?.has('joint')) {
      const j = wsOf(this.app)?.pickJoint(x, y);
      if (j) return j;
      if (filter.size === 1) return null;
    }
    return super.pickWith(filter, x, y);
  }
  /** The joint under the pointer lights (the view draws it); a member lights as a body. */
  hoverFor(sel, it) {
    if (it?.kind === 'joint') return null;
    if (it?.bodyId && sel.filter?.has('body') && wsOf(this.app)?.isMember(it.bodyId)) return { kind: 'body', bodyId: it.bodyId };
    return null;
  }
  hoverMoved(it) { wsOf(this.app)?.setHoverJoint(it?.kind === 'joint' ? it : null); }

  /** What the boxes hold, shown: joints and points as the view's dots, a member (its point or end) lit as its body. */
  syncSelectionDisplay() {
    const items = [];
    for (const inp of this.dlg?.inputs.values() || []) {
      if (inp.type !== 'selection') continue;
      for (const it of inp.items) {
        items.push(it);
        if (it.kind === 'memberPoint' || it.kind === 'memberEnd') items.push({ kind: 'body', bodyId: it.bodyId });
      }
    }
    this.app.setSelection(items);
  }

  /** A pick on a member's body, face or edge: that member (its body), where along it. */
  memberPick(it) {
    const ws = wsOf(this.app);
    if (!it?.bodyId || !ws?.isMember(it.bodyId)) return null;
    return ws.onMember(it.bodyId, it.p || null);
  }

  cleanup() {
    wsOf(this.app)?.setHoverJoint(null);
    super.cleanup();
    this.app.setSelection([]);
    wsOf(this.app)?.refresh();
  }

  async cancel() { this.cleanup(); }

  /** Keep a change to the study: one undo step. */
  keep(label, fn) {
    this.app.editState(label, (doc) => fn(studyFor(doc)));
  }
}

// ------------------------------------------------------------------ Supports
export class SupportCmd extends SimDialog {
  async build(d) {
    const ed = this.editItem;
    const kind0 = ed?.kind || this.def.supportKind || 'fixed';
    this.joints = d.selection('joints', 'Joints', { filter: JOINT_FILTER, multi: true, prompt: 'Select the joints it holds', describe: (it) => `${it.length} joint${it.length > 1 ? 's' : ''}` });
    this.kind = d.dropdown('kind', 'Type', [{ value: 'fixed', label: 'Fixed' }, { value: 'pinned', label: 'Pinned' }, { value: 'roller', label: 'Roller' }], kind0);
    this.kind.apply = (v) => {
      const t = String(v ?? '').trim().toLowerCase();
      if (!['fixed', 'pinned', 'roller'].includes(t)) throw inputError(`Type: "${v}" is not one of fixed, pinned, roller`);
      this.kind.value = t; this.dlg._changed('kind');
    };
    this.rests = d.dropdown('rests', 'Rests On', [{ value: 'z', label: 'A level surface' }, { value: 'x', label: 'A wall facing X' }, { value: 'y', label: 'A wall facing Y' }], ed?.dir ? (Math.abs(ed.dir[0]) > 0.5 ? 'x' : Math.abs(ed.dir[1]) > 0.5 ? 'y' : 'z') : 'z');
    d.info('Fixed: the joint does not move or turn. Pinned: it does not move but is free to turn. Roller: it only rests on what it is on, free to slide along it.');
    if (ed) this.joints.set([{ kind: 'joint', p: [...ed.at], key: `joint:edit:${ed.at.join(',')}` }]);
  }

  changed() {
    if (!this.dlg) return;
    this.dlg.show('rests', this.kind.value === 'roller');
  }

  async commit() {
    const at = this.joints.items.map((i) => i.p);
    if (!at.length) throw inputError('Select the joints');
    const kind = this.kind.value;
    const dir = { z: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] }[this.rests.value];
    const ed = this.editItem;
    this.keep(`${ed ? 'Edit' : 'Add'} ${kind === 'fixed' ? 'Fixed' : kind === 'pinned' ? 'Pinned' : 'Roller'} Support`, (st) => {
      if (ed) removeItem(st, ed.id);
      for (const p of at) addSupport(st, { at: p, kind, dir });
    });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ Force
export class ForceCmd extends SimDialog {
  async build(d) {
    const ed = this.editItem;
    this.where = d.selection('where', 'Where', { filter: WHERE_FILTER, multi: true, prompt: 'Select joints, or points along members', describe: (it) => `${it.length} spot${it.length > 1 ? 's' : ''}` });
    const F = ed?.F ? Math.hypot(...ed.F) : 100;
    this.force = d.value('force', 'Force (lb)', { kind: 'scalar', expr: String(Math.round(F * 1000) / 1000) });
    this.dir = d.dropdown('dir', 'Direction', DIRS.map(({ value, label }) => ({ value, label })), ed?.F ? dirValue(ed.F) : 'down');
    this.dir.apply = (v) => { this.dir.value = dirFromWords(v); this.dlg._changed('dir'); };
    d.info('Each spot picked takes the whole force.');
    if (ed?.kind === 'force') this.where.set([{ kind: 'joint', p: [...ed.at], key: `joint:edit:${ed.at.join(',')}` }]);
    else if (ed?.kind === 'point') {
      const m = wsOf(this.app)?.member(ed.member);
      if (m) { const p = m.a.map((v, k) => v + (m.b[k] - v) * ed.t); this.where.set([{ kind: 'memberPoint', bodyId: ed.member, t: ed.t, p, key: `mp:${ed.member}:${ed.t}` }]); }
    }
  }

  /** A member's body, face or edge picked: the point along it (a joint stays a joint). */
  acceptPick(sel, it) {
    if (it.kind === 'joint') return true;
    const on = this.memberPick(it);
    if (!on) { toast('Pick a joint, or a point on a frame member', 'info', 2500); return false; }
    Object.assign(it, { kind: 'memberPoint', bodyId: on.bodyId, t: on.t, p: on.p, key: `mp:${on.bodyId}:${on.t.toFixed(4)}` });
    delete it.i;
    return true;
  }

  async commit() {
    const spots = this.where.items;
    if (!spots.length) throw inputError('Select joints, or points along members');
    const f = this.force.value;
    if (!(f > 0)) throw inputError('Force: more than 0 lb');
    const v = dirOf(this.dir.value).map((x) => x * f);
    const ed = this.editItem;
    this.keep(`${ed ? 'Edit' : 'Add'} Force`, (st) => {
      if (ed) removeItem(st, ed.id);
      for (const s of spots) {
        if (s.kind === 'joint') addLoad(st, { kind: 'force', at: s.p, F: v });
        else addLoad(st, { kind: 'point', member: s.bodyId, t: s.t, F: v });
      }
    });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ Spread Load
export class SpreadLoadCmd extends SimDialog {
  async build(d) {
    const ed = this.editItem;
    this.members = d.selection('members', 'Members', { filter: MEMBER_FILTER, multi: true, prompt: 'Select the members it lies on', describe: (it) => `${it.length} member${it.length > 1 ? 's' : ''}` });
    const w = ed?.w ? Math.hypot(...ed.w) * 12 : 25;
    this.load = d.value('load', 'Load (lb/ft)', { kind: 'scalar', expr: String(Math.round(w * 1000) / 1000) });
    this.dir = d.dropdown('dir', 'Direction', DIRS.map(({ value, label }) => ({ value, label })), ed?.w ? dirValue(ed.w) : 'down');
    this.dir.apply = (v) => { this.dir.value = dirFromWords(v); this.dlg._changed('dir'); };
    d.info('The weight a member carries along its length: duct, pipe, cable tray, decking.');
    if (ed) this.members.set(ed.members.filter((id) => this.app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })));
  }

  acceptPick(sel, it) {
    const on = this.memberPick(it);
    if (!on) { toast('Pick a frame member', 'info', 2500); return false; }
    it.kind = 'body'; delete it.i; delete it.p;
    return true;
  }

  async commit() {
    const ids = [...new Set(this.members.items.map((i) => i.bodyId))];
    if (!ids.length) throw inputError('Select the members');
    const w = this.load.value;
    if (!(w > 0)) throw inputError('Load: more than 0 lb/ft');
    // kept in pounds per inch, as the solver works
    const v = dirOf(this.dir.value).map((x) => (x * w) / 12);
    const ed = this.editItem;
    this.keep(`${ed ? 'Edit' : 'Add'} Spread Load`, (st) => {
      if (ed) removeItem(st, ed.id);
      addLoad(st, { kind: 'line', members: ids, w: v });
    });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ Pinned Ends
export class PinnedEndsCmd extends SimDialog {
  async build(d) {
    this.ends = d.selection('ends', 'Member Ends', { filter: MEMBER_FILTER, multi: true, prompt: 'Select a member near the end to pin', describe: (it) => `${it.length} end${it.length > 1 ? 's' : ''}` });
    this.which = d.dropdown('which', 'Ends', [{ value: 'picked', label: 'The end picked' }, { value: 'both', label: 'Both ends' }], 'picked');
    d.info('A bolted end: the member turns freely there, carrying no bending through the joint.');
  }

  acceptPick(sel, it) {
    const on = this.memberPick(it);
    if (!on) { toast('Pick a frame member near the end to pin', 'info', 2500); return false; }
    const end = on.t <= 0.5 ? 'a' : 'b';
    Object.assign(it, { kind: 'memberEnd', bodyId: on.bodyId, end, key: `end:${on.bodyId}:${end}` });
    delete it.i; delete it.p;
    return true;
  }

  async commit() {
    const items = this.ends.items;
    if (!items.length) throw inputError('Select the member ends');
    const both = this.which.value === 'both';
    this.keep('Pinned Ends', (st) => {
      for (const i of items) setEnd(st, i.bodyId, both ? 'both' : i.end);
    });
    this.cleanup();
  }
}

// ------------------------------------------------------------------ Study Materials
const AS_MODELED = '__model';
export class StudyMaterialsCmd extends SimDialog {
  async build(d) {
    const app = this.app;
    this.members = d.selection('members', 'Members', { filter: MEMBER_FILTER, multi: true, prompt: 'Select the members', describe: (it) => `${it.length} member${it.length > 1 ? 's' : ''}` });
    const st = activeStudy(app.doc.data);
    // the members handed over (a browser row), else the picked members (as Physical Material starts)
    const ws = wsOf(app);
    const pre = (this.args?.members || app.selection.filter((s) => s.bodyId && ws?.isMember(s.bodyId)).map((s) => s.bodyId)).filter((id) => app.vp.bodies.has(id));
    const own = [...new Set(pre.map((id) => st?.grades?.[id] || AS_MODELED))];
    const options = [{ value: AS_MODELED, label: 'As modeled (its material or its shape\'s usual grade)' }, ...GRADES.filter((g) => g.Fy_ksi && g.G_ksi !== undefined).map((g) => ({ value: g.key, label: g.name }))];
    this.grade = d.dropdown('grade', 'Grade', options, own.length === 1 ? own[0] : AS_MODELED);
    this.grade.apply = (v) => {
      const t = String(v ?? '').trim().toLowerCase();
      if (!t || t === 'as modeled' || t === 'none') { this.grade.value = AS_MODELED; this.dlg._changed('grade'); return; }
      const g = GRADES.find((x) => x.key === t || x.name.toLowerCase() === t || x.name.toLowerCase().includes(t));
      if (!g) throw inputError(`Grade: "${v}" is not one of the grades (for example ASTM A36, ASTM A992, ASTM A500 Grade C)`);
      this.grade.value = g.key; this.dlg._changed('grade');
    };
    d.info('The grade sets the yield strength the members are checked against and their stiffness.');
    if (pre.length) this.members.set(pre.map((id) => ({ kind: 'body', bodyId: id })));
  }

  acceptPick(sel, it) {
    const on = this.memberPick(it);
    if (!on) { toast('Pick a frame member', 'info', 2500); return false; }
    it.kind = 'body'; delete it.i; delete it.p;
    return true;
  }

  async commit() {
    const ids = [...new Set(this.members.items.map((i) => i.bodyId))];
    if (!ids.length) throw inputError('Select the members');
    const key = this.grade.value === AS_MODELED ? null : this.grade.value;
    const g = GRADES.find((x) => x.key === key);
    this.keep(g ? `Study Material ${g.name}` : 'Study Material As Modeled', (st) => {
      for (const id of ids) setGrade(st, id, key);
    });
    this.cleanup();
  }
}
