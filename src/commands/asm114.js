// (0.113.0 c114j) The assembly upgrades' dialogs (ASSEMBLE, INSERT, UTILITIES):
//   Rigid Group            components locked together (they move as one); Dissolve takes the step out
//   Motion Link            joint 2's motion follows joint 1's: so far for so far (a ratio), an offset, Reverse
//   New Contact Set        components / bodies that stop at touching while joints move them (Enable Contact Sets on)
//   Constrain Components   Tangent (a cylinder or sphere against a face, cylinder or sphere) or Center (between two
//                          faces), an Offset with limits and a rest
//   Joint Origin           a joint origin of its own on a part: joints snap to it
//   Insert Linked Design   another design as a linked component (its edit: the file, Get Latest, Break Link)
//   Derive                 bodies, sketches and parameters of another design, linked
// Kernel: src/kernel/features/asm114.js; payloads: src/doc/resolve114.js; files: src/app/xref.js.
import * as THREE from 'three';
import { FeatureCommand, inputError, quickRefs, storedRef, restorePicks } from './feature.js';
import { JointCmd, cleanSnap } from './joint.js';
import { CommandDialog } from '../ui/dialog.js';
import { toast } from '../ui/dom.js';
import { isValidParamName } from '../core/expr.js';
import { machineAxes, isDriven, formatValueExpr } from '../motion/values.js';
import { linkPairs } from '../doc/motionlinks.js';
import { squareFrame } from '../kernel/joints.js';
import { insertDesign, pickDesign, buildSource, applyDerive, getLatest, breakLink, readDesign, isLinked } from '../app/xref.js';
import { designName } from '../io/designfile.js';
import '../doc/resolve114.js';

const PART_PICK = new Set(['body', 'face']);
const FACE_PICK = new Set(['face']);

/** A component as a box item. */
export const compItem = (app, c) => ({ kind: 'comp', comp: c, compName: app.compLabel(c), key: `comp:${c}` });

/** A box that takes whole components: a part's pick becomes its component (the top level refused, said once). */
function compPick(cmd, it, { bodiesToo = false } = {}) {
  const app = cmd.app;
  const comp = it.kind === 'comp' ? it.comp : it.bodyId != null ? app.topCompOf(it.bodyId) : null;
  if (!comp) {
    if (bodiesToo && it.bodyId != null) {
      const id = it.bodyId;
      for (const k of Object.keys(it)) delete it[k];
      Object.assign(it, { kind: 'body', bodyId: id, key: `body:${id}`, compName: app.doc.bodyState(id).name || id });
      return true;
    }
    if (!cmd._quietPick) cmd.dlg.message('That part is not in a component: right-click it and use Create Components from Bodies first', 'error');
    return false;
  }
  for (const k of Object.keys(it)) delete it[k];
  Object.assign(it, compItem(app, comp));
  return true;
}

/** What a picked component lights: its bodies (hovering a part in the box shows its whole component). */
function compHover(cmd, it) {
  const c = it?.bodyId ? cmd.app.topCompOf(it.bodyId) : null;
  return c ? cmd.app.compBodies(c).map((id) => ({ kind: 'body', bodyId: id })) : null;
}

/** The selection display of boxes holding components and bodies. */
function showParts(cmd) {
  const items = [];
  for (const inp of cmd.dlg.inputs.values()) {
    if (inp.type !== 'selection') continue;
    for (const it of inp.items) {
      if (it.kind === 'comp') items.push({ kind: 'comp', comp: it.comp, key: it.key });
      else items.push(it);
    }
  }
  cmd.app.setSelection(items);
}

// ====================================================================== Rigid Group
export class RigidGroupCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    d.group('COMPONENTS');
    this.comps = d.selection('comps', 'Components', { filter: PART_PICK, multi: true, min: 2, prompt: 'Select the components to lock together', describe: (items) => items.map((i) => i.compName).join(' · ') });
    d.endGroup();
    d.info('From here on they move as one: a joint, a drag or Move/Copy of one moves them all. Delete the step (or Dissolve Rigid Group) to free them.');
    if (f) this.comps.set((f.comps || []).filter((c) => app.compAny(c)).map((c) => compItem(app, c)));
    else {
      const pre = [...new Set(app.selection.map((s) => (s.kind === 'comp' ? s.comp : s.bodyId ? app.topCompOf(s.bodyId) : null)).filter(Boolean))];
      if (pre.length) this.comps.set(pre.map((c) => compItem(app, c)));
    }
  }
  takesComps(sel) { return sel === this.comps; }
  takesBodies(sel) { return sel === this.comps; }
  hoverFor(sel, it) { return sel === this.comps ? compHover(this, it) : super.hoverFor?.(sel, it); }
  acceptPick(sel, it) { return sel === this.comps || sel?.id === 'comps' ? compPick(this, it) : true; }
  syncSelectionDisplay() { showParts(this); this.nameBoxes(); }
  picked() { return [...new Set(this.comps.items.map((i) => i.comp))]; }
  problem() {
    const app = this.app;
    const cs = this.picked();
    const copy = cs.find((c) => app.compById(c)?.mirrorOf);
    if (copy) return `${app.compLabel(copy)} is inside a linked copy: group the component that copy shows`;
    return null;
  }
  changed(id) { if (this.dlg && !this.problem()) this.dlg.message(''); super.changed(id); }
  docForm() {
    const cs = this.picked();
    if (cs.length < 2) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    return { id: this.editing?.id || '__preview', type: 'rigidgroup', comps: cs, ...(this.editing?.m0 ? { m0: this.editing.m0 } : {}) };
  }
  async fill(f) {
    const cs = this.picked();
    if (cs.length < 2) throw inputError('Select at least two components to lock together');
    const why = this.problem();
    if (why) throw inputError(why);
    // where they stand now: the group keeps them so (an edit with other components takes them as they stand then)
    const same = f.comps && f.m0 && f.comps.length === cs.length && cs.every((c) => f.comps.includes(c));
    if (!same) f.m0 = await this.app.kernel.call('compMatrices', { index: this.index() - 1, comps: cs });
    f.comps = cs;
  }
}

/** Dissolve Rigid Group: the step taken out (one undo step); its components move on their own again. */
export async function dissolveRigidGroup(app, id = null) {
  const doc = app.doc;
  const pick = id || [...(app.timeline?.selected || [])].find((x) => doc.feature(x)?.type === 'rigidgroup');
  const f = pick && doc.feature(pick);
  if (!f || f.type !== 'rigidgroup') { toast('Pick a rigid group in the timeline (or right-click it there), then Dissolve Rigid Group', 'info', 4500); return false; }
  await app.commit(`Dissolve ${f.name}`, (d) => { d.removeFeature(f.id); }, Math.max(0, doc.featureIndex(f.id)));
  toast(`${f.name} dissolved: its components move on their own again`, 'ok', 3000);
  return true;
}

// ====================================================================== Motion Link
const ZERO = { rotary: '0 deg', linear: '0 in' };
const UNIT = { rotary: '360 deg', linear: '1 in' };

export class MotionLinkCmd extends FeatureCommand {
  /** The active joints that move, as features (a joint driven by another link can still lead). */
  joints() {
    const ids = new Set(machineAxes(this.app.doc).filter((a) => a.joint && !a.constraint && a.active).map((a) => a.feature.id));
    return this.app.doc.features.filter((f) => ids.has(f.id));
  }
  motionsOf(jid) { return (this.app.doc.feature(jid)?.dofs || []).filter((d) => d.param); }

  async start() {
    if (!this.editing && this.joints().length < 2) {
      toast('A motion link needs two joints that move: make them with Joint (ASSEMBLE) and a motion such as Revolute or Slider', 'info', 5000);
      return;
    }
    await super.start();
  }

  async build(d, f) {
    const app = this.app;
    const list = this.joints();
    const opts = list.map((j) => ({ value: j.id, label: j.name }));
    const side = (n, jid, kid, amount) => {
      d.group(`JOINT ${n}`);
      const joint = d.dropdown(`j${n}`, 'Joint', opts, jid);
      const motion = d.dropdown(`k${n}`, 'Motion', [{ value: '', label: '' }], kid || '');
      const len = d.value(`a${n}L`, 'Distance', { kind: 'length', expr: amount?.linear || UNIT.linear });
      const ang = d.value(`a${n}A`, 'Rotation', { kind: 'angle', expr: amount?.rotary || UNIT.rotary });
      d.endGroup();
      return { joint, motion, len, ang, n };
    };
    const ex = (field, kind) => (f && f[field] && app.doc.param(f[field]) ? { [kind]: app.doc.param(f[field]).expr } : null);
    const k1 = f ? this.kindOf(f.j1, f.k1) : null, k2 = f ? this.kindOf(f.j2, f.k2) : null;
    this.s1 = side(1, f?.j1 || list[0]?.id, f?.k1, ex('a1Param', k1));
    this.s2 = side(2, f?.j2 || list.find((j) => j.id !== (f?.j1 || list[0]?.id))?.id || list[0]?.id, f?.k2, ex('a2Param', k2));
    d.group('OFFSET');
    this.offL = d.value('offL', 'Offset', { kind: 'length', expr: (k2 === 'linear' && ex('offParam', 'linear')?.linear) || ZERO.linear });
    this.offA = d.value('offA', 'Offset', { kind: 'angle', expr: (k2 === 'rotary' && ex('offParam', 'rotary')?.rotary) || ZERO.rotary });
    this.rev = d.check('reverse', 'Reverse', !!f?.reverse);
    d.endGroup();
    d.info('Joint 2 moves by its amount each time joint 1 moves by its own (360 deg to 1 in: a screw of 1 in lead). Driving either drives the other.');
    d.onChange((id) => { if (/^[jk][12]$/.test(id)) this.layout(id); });
    this.layout();
  }

  kindOf(jid, key) { return (this.app.doc.feature(jid)?.dofs || []).find((d) => d.key === key)?.kind || null; }

  /** The Motion lists name each joint's motions; the amount rows show the motion's kind. */
  layout(changedId = null) {
    const d = this.dlg;
    for (const s of [this.s1, this.s2]) {
      const ms = this.motionsOf(s.joint.value);
      const keep = changedId === `j${s.n}` || !ms.some((m) => m.key === s.motion.value) ? ms[0]?.key || '' : s.motion.value;
      const opts = ms.map((m) => ({ value: m.key, label: m.label }));
      s.motion.options = opts;
      s.motion.el.replaceChildren(...opts.map((o) => Object.assign(document.createElement('option'), { value: o.value, textContent: o.label })));
      s.motion.value = keep;
      d.show(`k${s.n}`, ms.length > 1);
      const rot = this.kindOf(s.joint.value, s.motion.value) === 'rotary';
      d.show(`a${s.n}L`, !rot); d.show(`a${s.n}A`, rot);
    }
    const rot2 = this.kindOf(this.s2.joint.value, this.s2.motion.value) === 'rotary';
    d.show('offL', !rot2); d.show('offA', rot2);
    d.refresh();
  }

  amount(s) { return this.kindOf(s.joint.value, s.motion.value) === 'rotary' ? s.ang : s.len; }
  offset() { return this.kindOf(this.s2.joint.value, this.s2.motion.value) === 'rotary' ? this.offA : this.offL; }

  /** Why OK cannot be pressed: one motion twice, a motion that already follows another, a loop, a zero amount. */
  problem() {
    const app = this.app, doc = app.doc;
    const j1 = this.s1.joint.value, k1 = this.s1.motion.value, j2 = this.s2.joint.value, k2 = this.s2.motion.value;
    if (!j1 || !j2 || !k1 || !k2) return 'Pick a joint and a motion on each side';
    if (j1 === j2 && k1 === k2) return 'Pick two different motions: a motion cannot follow itself';
    const p1 = this.motionsOf(j1).find((m) => m.key === k1)?.param, p2 = this.motionsOf(j2).find((m) => m.key === k2)?.param;
    const others = linkPairs(doc).filter((p) => p.link.id !== this.editing?.id && p.link !== doc._linkPreview);
    const already = others.find((p) => p.follower === p2);
    if (already) return `${doc.feature(j2).name}'s ${this.motionsOf(j2).find((m) => m.key === k2).label.toLowerCase()} already follows ${already.link.name}: edit that link, or link it the other way round`;
    // a loop: joint 1's motion follows joint 2's (or through others)
    for (let n = p1, hop = 0; n && hop < 32; hop++) {
      const up = others.find((p) => p.follower === n);
      if (!up) break;
      if (up.leader === p2) return `${doc.feature(j1).name} already follows ${doc.feature(j2).name}: the links would go round in a circle`;
      n = up.leader;
    }
    if (p2 && isDriven(doc.param(p2)?.expr)) return `${p2} = ${doc.param(p2).expr}: it follows other parameters already (change that first)`;
    if (Math.abs(Number(this.amount(this.s1).value)) < 1e-12) return 'Joint 1\'s amount is zero: give how far it moves for joint 2\'s amount';
    return null;
  }

  docForm() {
    const why = this.problem();
    if (why) throw inputError(why);
    return {
      id: this.editing?.id || '__preview', type: 'motionlink', name: this.editing?.name || 'Link',
      j1: this.s1.joint.value, k1: this.s1.motion.value, j2: this.s2.joint.value, k2: this.s2.motion.value,
      a1Param: this.amount(this.s1).expr, a2Param: this.amount(this.s2).expr, offParam: this.offset().expr, reverse: !!this.rev.value,
    };
  }

  /** The preview: joint 2 moved where the link puts it, at once (the design goes back on Cancel). */
  changed() {
    if (!this.dlg) return;
    let f = null;
    try { f = this.docForm(); this.dlg.message(''); } catch (e) { this.dlg.message(e.message, 'error'); }
    const doc = this.app.doc;
    const before = JSON.stringify(doc._linkPreview || null);
    doc._linkPreview = f && this.dlg.allValid() ? { ...f, replaces: this.editing?.id || null } : null;
    if (JSON.stringify(doc._linkPreview) === before) return;
    this.rebuildFrom(f || this.lastForm);
    this.lastForm = f || this.lastForm;
  }
  rebuildFrom(f) {
    const doc = this.app.doc;
    const at = f ? doc.featureIndex(f.j2) : -1;
    doc._paramCache = null;
    this.app.regenerate(at >= 0 ? at : 0);
  }

  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    Object.assign(f, { j1: this.s1.joint.value, k1: this.s1.motion.value, j2: this.s2.joint.value, k2: this.s2.motion.value, reverse: !!this.rev.value });
    const k1 = this.kindOf(f.j1, f.k1) === 'rotary' ? 'angle' : 'length', k2 = this.kindOf(f.j2, f.k2) === 'rotary' ? 'angle' : 'length';
    const set = (field, inp, kind, what) => {
      if (f[field] && doc.param(f[field])) { doc.setParamExpr(f[field], inp.expr); doc.param(f[field]).kind = kind; } else f[field] = doc.newParam(inp.expr, kind, f.id, `${f.name} ${what}`);
    };
    set('a1Param', this.amount(this.s1), k1, 'joint 1 amount');
    set('a2Param', this.amount(this.s2), k2, 'joint 2 amount');
    set('offParam', this.offset(), k2, 'offset');
    doc._linkPreview = null;
    doc._paramCache = null;
  }

  async commit() {
    // the step goes in from the first of its two joints: the motion it drives is worked out again from there
    const doc = this.app.doc;
    doc._linkPreview = null;
    await super.commit();
    const j2 = doc.featureIndex(this.s2.joint.value);
    if (j2 >= 0) await this.app.regenerate(j2);
  }

  cleanup() {
    const doc = this.app.doc;
    const had = !!doc._linkPreview;
    doc._linkPreview = null;
    super.cleanup();
    if (had) { doc._paramCache = null; this.rebuildFrom(this.lastForm); }
  }
}

// ====================================================================== Contact Sets
export class ContactSetCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    d.group('COMPONENTS');
    this.members = d.selection('members', 'Components', { filter: PART_PICK, multi: true, min: 2, prompt: 'Select the components or bodies that may touch', describe: (items) => items.map((i) => i.compName).join(' · ') });
    d.endGroup();
    this.note = d.info('');
    if (f) this.members.set([...(f.comps || []).filter((c) => app.compAny(c)).map((c) => compItem(app, c)), ...(f.bodies || []).filter((b) => app.vp.bodies.has(b)).map((b) => ({ kind: 'body', bodyId: b, key: `body:${b}`, compName: app.doc.bodyState(b).name || b }))]);
    this.say();
  }
  say() {
    this.note.textContent = this.app.doc.data.contactOn
      ? 'Contact sets are on: when a joint moves these, they stop where they touch instead of passing through.'
      : 'Contact sets are off: turn them on with ASSEMBLE > Enable Contact Sets, then these stop where they touch while a joint moves them.';
  }
  takesComps(sel) { return sel === this.members; }
  takesBodies(sel) { return sel === this.members; }
  hoverFor(sel, it) { return sel === this.members ? compHover(this, it) : super.hoverFor?.(sel, it); }
  acceptPick(sel, it) { return sel === this.members || sel?.id === 'members' ? compPick(this, it, { bodiesToo: true }) : true; }
  syncSelectionDisplay() { showParts(this); this.nameBoxes(); }
  parts() {
    const items = this.members.items;
    return { comps: [...new Set(items.filter((i) => i.kind === 'comp').map((i) => i.comp))], bodies: [...new Set(items.filter((i) => i.kind === 'body').map((i) => i.bodyId))] };
  }
  docForm() {
    const p = this.parts();
    if (p.comps.length + p.bodies.length < 2) return null;
    return { id: this.editing?.id || '__preview', type: 'contactset', ...p };
  }
  async fill(f) {
    const p = this.parts();
    if (p.comps.length + p.bodies.length < 2) throw inputError('Select at least two components or bodies');
    Object.assign(f, p);
  }
}

/** Enable / Disable Contact Sets: the design's switch (saved with it, one undo step). */
export function setContact(app, on) {
  if (!!app.doc.data.contactOn === !!on) return false;
  app.editState(on ? 'Enable Contact Sets' : 'Disable Contact Sets', (doc) => { doc.data.contactOn = !!on; });
  toast(on ? 'Contact sets are on: parts in a contact set stop where they touch while joints move them' : 'Contact sets are off: parts move through each other', 'ok', 3500);
  app.refreshToolbarState?.();
  app.browser?.render();
  return true;
}

// ====================================================================== Constrain Components
const CTYPES = [{ value: 'tangent', label: 'Tangent' }, { value: 'center', label: 'Center' }];

export class ConstrainCmd extends FeatureCommand {
  constructor(app, def, editing = null) {
    super(app, def, editing);
    // a new constraint is named by its type when OK is pressed (Tangent1, Center1)
    Object.defineProperty(this.def, 'baseName', { get: () => (this.type?.value === 'center' ? 'Center' : 'Tangent'), configurable: true, enumerable: true });
  }

  async build(d, f) {
    const app = this.app;
    const ex = (field, dflt) => (f?.[field] && app.doc.param(f[field]) ? app.doc.param(f[field]).expr : dflt);
    this.type = d.dropdown('ctype', 'Type', CTYPES, f?.ctype || 'tangent');
    d.group('COMPONENT 1');
    this.g1 = d.selection('g1', 'Faces', { filter: FACE_PICK, multi: true, prompt: 'Select a face on the component that moves', describe: (items) => this.facesText(items) });
    d.endGroup();
    d.group('COMPONENT 2');
    this.g2 = d.selection('g2', 'Faces', { filter: FACE_PICK, multi: true, prompt: 'Select a face on the component it goes against', describe: (items) => this.facesText(items) });
    d.endGroup();
    d.group('OFFSET');
    this.off = d.value('offset', 'Offset', { kind: 'length', expr: ex('offsetParam', '0 in') });
    this.flip = d.check('flip', 'Flip', !!f?.flip);
    d.endGroup();
    this.limGroup = d.group('OFFSET LIMITS');
    this.lim = d.check('limits', 'Limits', !!(f?.minParam && f?.maxParam));
    this.min = d.value('min', 'Minimum', { kind: 'length', expr: ex('minParam', '0 in') });
    this.max = d.value('max', 'Maximum', { kind: 'length', expr: ex('maxParam', '1 in') });
    // the place the Sliders' Rest goes back to, a value as a joint's Rest is (it starts at the Offset)
    this.rest = d.value('rest', 'Rest', { kind: 'length', expr: ex('restParam', ex('offsetParam', '0 in')) });
    d.endGroup();
    this.note = d.info('');
    if (f) {
      await restorePicks(this, this.g1, f.g1 || []);
      await restorePicks(this, this.g2, f.g2 || []);
    }
    d.onChange((id) => { if (id === 'ctype' || id === 'limits') this.layout(); if (id === 'g1' && this.g1.items.length && !this.g2.items.length && this.wants1()) this.dlg.activateSelection(this.g2); });
    this.layout();
  }

  facesText(items) {
    const app = this.app;
    const c = items[0]?.bodyId ? app.topCompOf(items[0].bodyId) : null;
    return `${items.length === 1 ? '1 face' : `${items.length} faces`}${items.length ? ` · ${c ? app.compLabel(c) : 'Top level'}` : ''}`;
  }
  wants1() { return this.type.value === 'tangent' || this.g1.items.length >= 2; }

  layout() {
    const d = this.dlg;
    const lim = !!this.lim.value;
    d.show('min', lim); d.show('max', lim); d.show('rest', lim);
    this.note.textContent = this.type.value === 'tangent'
      ? 'Tangent: a cylinder or sphere touches a flat face, a cylinder or a sphere (one face on each). Flip: the other side, or inside.'
      : 'Center: one face of component 1 (or the middle of two of its faces) between two parallel faces of component 2 (or the other way round).';
    d.refresh();
  }

  comp1() { const it = this.g1.items[0]; return it?.bodyId ? this.app.topCompOf(it.bodyId) : null; }
  comp2() { const it = this.g2.items[0]; return it?.bodyId ? this.app.topCompOf(it.bodyId) : null; }

  problem() {
    const app = this.app;
    const tangent = this.type.value === 'tangent';
    if (tangent && (this.g1.items.length > 1 || this.g2.items.length > 1)) return 'Tangent takes one face on each component';
    if (this.g1.items.length > 2 || this.g2.items.length > 2) return 'Center takes one face, or two faces to centre between, on each component';
    const one = (box) => new Set(box.items.map((i) => app.topCompOf(i.bodyId) || null)).size <= 1;
    if (!one(this.g1) || !one(this.g2)) return 'The faces of a side must be on one component';
    const c1 = this.comp1();
    if (this.g1.items.length && !c1) return 'Component 1 must be a component: right-click the part and use Create Components from Bodies first';
    if (!c1) return null;
    const g = app.groundedIn([c1]);
    if (g) return `${app.compLabel(g)} is grounded: the constraint moves Component 1, so unground it first (or pick the faces the other way round)`;
    const c2 = this.comp2();
    if (this.g2.items.length && c2 && app.compSubtree(c1).has(c2)) return 'The faces are on the same component: pick the second face on another component';
    if (!tangent && this.g1.items.length && this.g2.items.length && this.g1.items.length < 2 && this.g2.items.length < 2) return 'Center needs two faces to centre between on one of the components';
    return null;
  }
  changed(id) { if (this.dlg && !this.problem()) this.dlg.message(''); super.changed(id); }

  limits() {
    if (!this.lim.value) return { min: null, max: null };
    return { min: this.min.value, max: this.max.value };
  }

  docForm() {
    if (!this.g1.items.length || !this.g2.items.length) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    return {
      id: this.editing?.id || '__preview', type: 'aconstraint', name: this.editing?.name || 'Constraint', ctype: this.type.value,
      comp1: this.comp1(), comp2: this.comp2() || null, g1: quickRefs(this.g1.items), g2: quickRefs(this.g2.items), flip: !!this.flip.value,
      offsetParam: this.off.value, ...(this.lim.value ? { minParam: this.min.value, maxParam: this.max.value } : {}),
    };
  }

  async fill(f, doc) {
    if (!this.g1.items.length || !this.g2.items.length) throw inputError('Select a face on each component');
    const why = this.problem();
    if (why) throw inputError(why);
    if (this.lim.value && this.min.value > this.max.value) throw inputError('The minimum is above the maximum');
    Object.assign(f, { ctype: this.type.value, comp1: this.comp1(), comp2: this.comp2() || null, flip: !!this.flip.value });
    f.g1 = (await this.refs(this.g1.items)).map((r) => storedRef(r) || r);
    f.g2 = (await this.refs(this.g2.items)).map((r) => storedRef(r) || r);
    // the offset is a parameter named after the constraint (Tangent1): the Sliders panel moves it within its limits
    if (!f.offsetParam || !doc.param(f.offsetParam)) {
      let name = isValidParamName(f.name) && !doc.param(f.name) ? f.name : null;
      if (!name) { name = `${f.name}_Offset`; for (let k = 2; doc.param(name) || !isValidParamName(name); k++) name = `${f.name}_Offset${k}`; }
      doc.data.params[name] = { expr: '0 in', kind: 'length', owner: f.id, comment: `${f.name} offset`, user: false };
      f.offsetParam = name;
    }
    doc.setParamExpr(f.offsetParam, this.off.expr);
    const keep = (field, expr, what) => { if (f[field] && doc.param(f[field])) doc.setParamExpr(f[field], expr); else f[field] = doc.newParam(expr, 'length', f.id, `${f.name} ${what}`); };
    if (this.lim.value) {
      keep('minParam', this.min.expr, 'minimum');
      keep('maxParam', this.max.expr, 'maximum');
      keep('restParam', this.rest.expr, 'rest');
    } else for (const fld of ['minParam', 'maxParam', 'restParam']) if (f[fld]) { doc.deleteParam(f[fld]); delete f[fld]; }
    doc._paramCache = null;
  }
}

// ====================================================================== Joint Origin
const XYZ_COL = [0xd9483b, 0x3aa655, 0x2f8fd8];

export class JointOriginCmd extends JointCmd {
  constructor(app, def, editing = null) {
    super(app, def, editing);
    Object.defineProperty(this.def, 'baseName', { get: () => 'JointOrigin', configurable: true, enumerable: true });
  }
  get asBuilt() { return false; }

  async build(d, f) {
    const app = this.app;
    const ex = (field, fallback) => this.exprOf(f, field, fallback);
    const snapText = (items) => { const it = items[0]; return it ? `${it.what || 'Finding the place…'} · ${it.compName}` : ''; };
    d.group('POSITION');
    this.o2 = d.selection('o2', 'Snap', { filter: new Set(['face', 'edge']), prompt: 'Select where it goes: a face, an edge or a corner', describe: snapText });
    d.endGroup();
    d.group('ALIGNMENT');
    this.angle = d.value('angle', 'Angle', { kind: 'angle', expr: ex('angleParam', '0 deg') });
    this.ox = d.value('ox', 'Offset X', { kind: 'length', expr: ex('oxParam', '0 in') });
    this.oy = d.value('oy', 'Offset Y', { kind: 'length', expr: ex('oyParam', '0 in') });
    this.oz = d.value('oz', 'Offset Z', { kind: 'length', expr: ex('ozParam', '0 in') });
    this.flip = d.check('flip', 'Flip', !!f?.flip);
    d.endGroup();
    d.info('A joint origin of its own on the part: it moves with its component, and Joint and As-Built Joint snap to it (pick its mark in the canvas, or its row under Joint Origins in the browser).');
    if (f?.o) await this.restore({ o2: f.o, comp2: f.onComp ?? null });
    d.onChange(() => this.showPicked());
    this.offs.push(app.vp.on('view', () => this.showPicked()));
  }

  comp1() { return null; }
  comp2() { return this.o2?.items[0]?.comp ?? null; }
  problem() { const it = this.o2?.items[0]; return it?.failed || null; }

  /** The mark: where the joint origin will be (the snap turned by Angle, moved by the Offsets, flipped). */
  frameNow() {
    const fr = this.o2?.items[0]?.frame;
    if (!fr) return null;
    let F = { o: fr.o, x: fr.x, y: fr.y, z: fr.z };
    if (this.flip.value) F = { o: F.o, x: F.x, y: F.y.map((v) => -v), z: F.z.map((v) => -v) };
    const a = ((Number(this.angle.value) || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const x = F.x.map((v, k) => v * c + F.y[k] * s), y = F.x.map((v, k) => -v * s + F.y[k] * c);
    const off = [this.ox.value, this.oy.value, this.oz.value].map((v) => Number(v) || 0);
    const o = F.o.map((v, k) => v + x[k] * off[0] + y[k] * off[1] + F.z[k] * off[2]);
    return squareFrame(o, F.z, x);
  }
  showPicked() {
    if (!this.dlg || this._closed) return;
    this.showMarker(null, 'o1');
    this.showMarker(this.frameNow(), 'o2');
  }

  docForm() {
    const it = this.o2?.items[0];
    if (!it?.snap) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    return { id: this.editing?.id || '__preview', type: 'jorigin', name: this.editing?.name || 'JointOrigin', o: it.snap, onComp: it.comp ?? null, flip: !!this.flip.value, angleParam: this.angle.value, oxParam: this.ox.value, oyParam: this.oy.value, ozParam: this.oz.value };
  }

  async fill(f, doc) {
    for (const it of this.o2?.items || []) await it.ready;
    const it = this.o2.items[0];
    if (!it?.snap) throw inputError('Select where the joint origin goes');
    if (it.failed) throw inputError(it.failed);
    if (it.snap.kind === 'jorigin' && it.snap.id === f.id) throw inputError('A joint origin cannot be placed on itself');
    f.o = cleanSnap(it.snap);
    f.onComp = it.comp ?? null;
    f.flip = !!this.flip.value;
    // it belongs to its part's component (it moves with it)
    f.comp = f.onComp;
    this.param(f, doc, 'angleParam', this.angle, 'angle', `${f.name} angle`);
    this.param(f, doc, 'oxParam', this.ox, 'length', `${f.name} offset X`);
    this.param(f, doc, 'oyParam', this.oy, 'length', `${f.name} offset Y`);
    this.param(f, doc, 'ozParam', this.oz, 'length', `${f.name} offset Z`);
  }
}

// ====================================================================== a linked design's edit: its file, Get Latest, Break Link
export class LinkedDesignCmd {
  constructor(app, def, editing = null) { this.app = app; this.def = def; this.id = def.id; this.editing = editing; this.hint = ''; }

  async start() {
    const app = this.app, f = this.editing;
    if (!f) { await insertDesign(app); return; }
    this.dlg = new CommandDialog(app, { title: `EDIT ${f.type === 'derive' ? 'DERIVE' : 'LINKED DESIGN'}`, icon: this.def.icon, onOK: () => this.cleanup(), onCancel: () => this.cleanup() });
    const d = this.dlg;
    const changed = app._xrefChanged?.has(f.id);
    d.info(`<b>${esc(f.fileName || f.name)}</b>${f.path ? `<br>${esc(f.path)}` : ''}`);
    d.info(!isLinked(f) ? 'The link is broken: what came in is this design\'s own and no longer updates.'
      : changed ? 'That design changed since it was read: Get Latest brings the change in.' : 'Linked: it updates when that design changes (on open, and with Get Latest).');
    if (isLinked(f)) {
      d.button('Get Latest', () => { this.cleanup(); getLatest(app, { ids: [f.id], force: true }); }, { icon: 'get-latest' });
      d.button('Break Link', () => { this.cleanup(); breakLink(app, f.id); }, { icon: 'break-link' });
    }
    app.setCommand(this);
    d.refresh();
  }
  cleanup() { if (this.app.command === this) this.app.endCommand(); const d = this.dlg; this.dlg = null; d?.close(); }
  cancel() { this.cleanup(); }
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ====================================================================== Derive
export class DeriveCmd {
  constructor(app, def, editing = null) { this.app = app; this.def = def; this.id = def.id; this.editing = editing; this.hint = ''; }

  /** args.path / args.file: the design to derive from (automation, tests); else it is asked for. */
  async start(args = {}) {
    const app = this.app, f = this.editing;
    let file;
    try {
      file = args.file || (args.path ? await readDesign(app, args.path) : f?.path ? await readDesign(app, f.path) : f ? null : await pickDesign(app));
    } catch (e) { toast(`Could not read ${f?.fileName || 'the design'}: ${e.message || e}${f ? '. Break Link keeps what is here' : ''}`, 'error', 6000); return null; }
    if (!file) { if (f) toast(`${f.fileName || f.name} has no file to read: Break Link keeps what is here`, 'warn'); return null; }
    if (file.path && app.doc.path && file.path.toLowerCase() === app.doc.path.toLowerCase()) { toast('A design cannot derive from itself', 'error'); return null; }
    toast(`Reading ${designName(file.name || file.path)}…`, 'info', 1500);
    let src;
    try { src = await buildSource(app, file.text); } catch (e) { toast(`Could not build ${designName(file.name || file.path)}: ${e.message || e}`, 'error'); return null; }
    this.file = file; this.src = src;
    const picks = f?.picks || { bodies: src.bodies.map((b) => b.src), sketches: [], params: [] };
    this.dlg = new CommandDialog(app, { title: f ? 'EDIT DERIVE' : 'DERIVE', icon: 'derive', onOK: () => this.ok(), onCancel: () => this.cleanup() });
    const d = this.dlg;
    d.info(`From <b>${esc(designName(file.name || file.path))}</b>: what is ticked comes into this design, linked (it updates when that design changes).`);
    this.boxes = { bodies: [], sketches: [], params: [] };
    const list = (title, key, items, label) => {
      if (!items.length) return;
      d.group(title);
      items.forEach((x, k) => this.boxes[key].push({ id: x.src ?? x.name, box: d.check(`${key}${k}`, label(x), picks[key].includes(x.src ?? x.name)) }));
      d.endGroup();
    };
    list('BODIES', 'bodies', src.bodies, (b) => b.name);
    list('SKETCHES', 'sketches', src.sketches, (s) => s.name);
    list('PARAMETERS', 'params', src.params, (p) => `${p.name} = ${p.kind === 'angle' ? `${+p.value.toFixed(4)} deg` : p.kind === 'length' ? app.fmtLen(p.value) : +p.value.toFixed(6)}`);
    if (!src.bodies.length && !src.sketches.length && !src.params.length) d.info('That design shows no bodies, sketches or user parameters to derive.');
    app.setCommand(this);
    d.refresh();
    if (args.picks) { this.setPicks(args.picks); }
    return this;
  }

  /** Ticks set by name (automation): { bodies: [names], sketches: [names], params: [names] }. */
  setPicks(p) {
    const byName = (key, items, nameOf) => {
      const want = (p[key] || []).map((x) => String(x).toLowerCase());
      for (const b of this.boxes[key]) {
        const item = items.find((x) => (x.src ?? x.name) === b.id);
        b.box.value = want.includes(String(nameOf(item)).toLowerCase()) || want.includes(String(b.id).toLowerCase());
      }
      const unknown = want.filter((w) => !items.some((x) => String(nameOf(x)).toLowerCase() === w || String(x.src ?? x.name).toLowerCase() === w));
      if (unknown.length) throw new Error(`${key}: ${unknown.join(', ')} not in that design (it has ${items.map(nameOf).join(', ') || 'none'})`);
    };
    byName('bodies', this.src.bodies, (b) => b.name);
    byName('sketches', this.src.sketches, (s) => s.name);
    byName('params', this.src.params, (x) => x.name);
  }

  picks() { const o = {}; for (const k of ['bodies', 'sketches', 'params']) o[k] = this.boxes[k].filter((b) => b.box.value).map((b) => b.id); return o; }

  async ok() {
    const p = this.picks();
    if (!p.bodies.length && !p.sketches.length && !p.params.length) { this.dlg.message('Tick at least one body, sketch or parameter'); return false; }
    try { this.made = await applyDerive(this.app, this.file, this.src, p, { editing: this.editing }); } catch (e) { this.dlg.message(e.message || String(e)); return false; }
    this.cleanup();
    return true;
  }
  cleanup() { if (this.app.command === this) this.app.endCommand(); const d = this.dlg; this.dlg = null; d?.close(); }
  cancel() { this.cleanup(); }
}

export { getLatest, breakLink, insertDesign, THREE, formatValueExpr };
