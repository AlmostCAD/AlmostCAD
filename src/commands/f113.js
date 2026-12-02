// The 0.113.0 solid feature tools (c113f): the Chamfer's types, the Fillet's Asymmetric radius type and Rule Fillet,
// Thread, the Hole's Tapped / Taper Tapped types and On Face placement, Split Body, Split Face, Scale, Draft, Offset
// Face, Replace Face. Each is a dialog on FeatureCommand (live preview, OK = one undo step, Edit Feature, the
// timeline), its numbers parameters, its picks stored as references; the kernel's handlers are
// src/kernel/features/{edgeplus,threadfeat,bodyedit}.js and the resolvers src/doc/f113resolve.js.
import { FeatureCommand, quickRefs, restorePicks, storedRef, pickSketchPoint, inputError } from './feature.js';
import * as S from './solid.js';
import { THREAD_TYPES, threadSizes, threadDesignations, threadRow, threadClasses, defaultClass, threadNote, nearestThread, holeDefaults } from '../parts/threads.js';
import { uid } from '../core/events.js';
import { toast } from '../ui/dom.js';
import { DistanceArrow } from './distanceArrow.js';
import '../doc/f113resolve.js';
import { ownPointIds, expandAllPoints } from '../sketch/model.js';

const cleanRef = storedRef;
/** A point's place in a sketch frame's plane. */
const toUV = (fr, p) => { const d = [0, 1, 2].map((k) => p[k] - fr.o[k]); return [0, 1].map((a) => { const ax = a ? fr.y : fr.x; return d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]; }); };
const DEG = Math.PI / 180;

/** A dropdown's choices replaced (the value kept when it is still one of them, else the first or `want`). */
function setOptions(inp, options, want) {
  const sel = inp.el;
  const keep = want ?? sel.value;
  sel.innerHTML = '';
  for (const o of options) { const op = document.createElement('option'); op.value = o.value; op.textContent = o.label; sel.append(op); }
  inp.options = options;
  sel.value = options.some((o) => o.value === keep) ? keep : (options[0]?.value ?? '');
}
/** A row's label text changed (Distance -> Distance 1). */
function relabel(inp, text) {
  const l = inp.row?.querySelector(':scope > label');
  if (l && l.textContent !== text) { l.textContent = text; l.title = text; }
  inp.label = text;
}
/** A parameter the feature no longer uses, taken off with the field (kept when another parameter follows it). */
function drop(f, doc, field) {
  const n = f?.[field];
  if (n && doc.param(n) && doc.dependents(n).size <= 1) doc.deleteParam(n);
  if (f) delete f[field];
}
const faceToBody = (it) => { if (it.kind === 'face') { it.kind = 'body'; delete it.i; delete it.faceType; delete it.p; } return it; };
const planeItemOf = (p) => {
  if (!p) return [];
  if (p.kind === 'face') { const r = p.ref || p; return [{ ...r, kind: 'face', bodyId: r.body }]; }
  return [{ kind: 'plane', ref: p, key: `plane:${p.kind}:${p.name || p.id}${p.comp ? `@${p.comp}` : ''}` }];
};
async function planeRefOf(cmd, it) {
  if (!it) return null;
  if (it.kind === 'plane') return it.ref;
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? cleanRef({ ...it, body: it.body || it.bodyId }) : await cmd.app.refFor(it, cmd.index() - 1) };
  return null;
}
const planeRefQuick = (it) => {
  if (!it) return null;
  if (it.kind === 'plane') return it.ref;
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? { kind: 'face', body: it.body || it.bodyId, sig: it.sig } : { kind: 'face', body: it.bodyId, index: it.i } };
  return null;
};

// =============================================================================== CHAMFER (Equal Distance, Two Distances, Distance and Angle)
export const CHAMFER_TYPES = [{ value: 'equal', label: 'Equal Distance' }, { value: 'two', label: 'Two Distances' }, { value: 'angle', label: 'Distance and Angle' }];

export class ChamferPlusCmd extends FeatureCommand {
  async build(d, f) {
    const type = f?.chamferType === 'two' || f?.chamferType === 'angle' ? f.chamferType : 'equal';
    this.edges = d.selection('edges', 'Edges', { filter: new Set(['edge']), multi: true, prompt: 'Select edges', describe: (it) => `${it.length} edge${it.length > 1 ? 's' : ''}` });
    this.type = d.dropdown('type', 'Chamfer Type', CHAMFER_TYPES, type);
    this.dd = d.value('d', 'Distance', { kind: 'length', expr: this.exprOf(f, 'dParam', '1/8 in') });
    this.d2 = d.value('d2', 'Distance 2', { kind: 'length', expr: this.exprOf(f, 'd2Param', this.exprOf(f, 'dParam', '1/8 in')) });
    this.ang = d.value('angle', 'Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '45 deg') });
    this.flip = d.check('flip', 'Flip', !!f?.flip);
    this.flip.row.title = 'Swap the faces the distances are measured on: the arrow shows the face Distance runs along';
    this.setupArrow();
    if (f) await restorePicks(this, this.edges, f.edges);
    else { const pre = this.app.selection.filter((s) => s.kind === 'edge'); if (pre.length) this.edges.set(pre); }
    this.layout();
  }
  /**
   * The arrow of Two Distances and Distance and Angle: on the middle of the first edge, along the face Distance
   * (Distance 1) is measured on (the narrower face at the edge; Flip: the other one), dragging Distance.
   */
  setupArrow() {
    this.arrow = null;
    this.updateManips = () => {
      const it = this.edges.items[0];
      const want = !!it && this.type.value !== 'equal';
      const key = want ? `${it.key || it.bodyId + ':' + it.i}|${this.flip.value}|${this.index()}` : null;
      if (!want) { if (this.arrow && !this.arrow.dragging) { this.arrow.dispose(); this.arrow = null; } this.manips = this.arrow ? [this.arrow] : []; this._sideKey = null; return; }
      if (key === this._sideKey) { this.arrow?.sync(); return; }
      this._sideKey = key;
      this.app.kernel.call('f113Query', { index: this.index() - 1, ask: 'edgeSide', ref: quickRefs([it])[0], flip: this.flip.value }).then((r) => {
        if (key !== this._sideKey || !this.dlg?.el.isConnected) return;
        if (!r) { this.arrow?.dispose(); this.arrow = null; this.manips = []; return; }
        if (this.arrow) this.arrow.set(r.p, r.dir);
        else this.arrow = new DistanceArrow(this.app, { input: this.dd, origin: r.p, dir: r.dir });
        this.manips = [this.arrow];
        this.app.vp.requestRender?.();
      }).catch(() => {});
    };
  }
  layout() {
    const t = this.type.value;
    relabel(this.dd, t === 'two' ? 'Distance 1' : 'Distance');
    this.dlg.show('d2', t === 'two');
    this.dlg.show('angle', t === 'angle');
    this.dlg.show('flip', t !== 'equal');
    this.dlg.refresh();
  }
  changed(id) { if (id === 'type') this.layout(); super.changed(id); }
  problem() {
    if (this.type?.value === 'angle' && this.ang.ok && !(this.ang.value > 0 && this.ang.value < 90)) return 'Angle: more than 0° and less than 90°';
    return null;
  }
  docForm() {
    if (!this.edges.items.length) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    const t = this.type.value;
    const f = { id: this.editing?.id || '__preview', type: 'chamfer', edges: quickRefs(this.edges.items), dParam: this.dd.value };
    if (t === 'two') return { ...f, chamferType: 'two', d2Param: this.d2.value, flip: this.flip.value };
    if (t === 'angle') return { ...f, chamferType: 'angle', angleParam: this.ang.value, flip: this.flip.value };
    return f;
  }
  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    f.edges = (await this.refs(this.edges.items)).map(cleanRef);
    const t = this.type.value;
    this.param(f, doc, 'dParam', this.dd, 'length', 'Chamfer distance');
    if (t === 'equal') { delete f.chamferType; delete f.flip; drop(f, doc, 'd2Param'); drop(f, doc, 'angleParam'); return; }   // saved as chamfers always were
    f.chamferType = t;
    f.flip = this.flip.value;
    if (t === 'two') { this.param(f, doc, 'd2Param', this.d2, 'length', 'Chamfer distance 2'); drop(f, doc, 'angleParam'); }
    else { this.param(f, doc, 'angleParam', this.ang, 'angle', 'Chamfer angle'); drop(f, doc, 'd2Param'); }
  }
}

// =============================================================================== FILLET (+ Asymmetric, Rule Fillet)
export const FILLET_TYPES = [{ value: 'fillet', label: 'Fillet' }, { value: 'rule', label: 'Rule Fillet' }];
export const RULES = [{ value: 'all', label: 'All Edges' }, { value: 'between', label: 'Between Faces' }];
export const TOPOLOGY = [{ value: 'both', label: 'Rounds and Fillets' }, { value: 'rounds', label: 'Rounds Only' }, { value: 'fillets', label: 'Fillets Only' }];

export class FilletPlusCmd extends S.FilletCmd {
  async build(d, f) {
    const rule = f?.filletType === 'rule';
    this.ftype = d.dropdown('filletType', 'Type', FILLET_TYPES, rule ? 'rule' : 'fillet');
    // the Fillet's own rows (Edges, Radius Type and its sizes); an Asymmetric fillet opens as Constant, then is set
    await super.build(d, f && !rule ? f : null);
    setOptions(this.type, [...S.RADIUS_TYPES, { value: 'asymmetric', label: 'Asymmetric' }], f?.radiusType === 'asymmetric' ? 'asymmetric' : this.type.value);
    this.asymGroup = d.group('ASYMMETRIC');
    this.a1 = d.value('d1', 'Distance 1', { kind: 'length', expr: this.exprOf(f, 'rParam', '1/4 in') });
    this.a2 = d.value('d2', 'Distance 2', { kind: 'length', expr: this.exprOf(f, 'r2Param', f?.radiusType === 'asymmetric' ? '1/2 in' : this.exprOf(f, 'rParam', '1/2 in')) });
    this.aflip = d.check('flip', 'Flip', !!f?.flip);
    d.endGroup();
    // Rule Fillet: the faces (or bodies) whose edges it rounds, or the edges between two sets of faces
    this.ruleGroup = d.group('RULE');
    this.rule = d.dropdown('rule', 'Rule', RULES, f?.rule === 'between' ? 'between' : 'all');
    this.rfaces = d.selection('faces', 'Faces/Bodies', { filter: new Set(['face', 'body']), multi: true, prompt: 'Select faces or bodies', describe: (it) => `${it.length} selected` });
    this.rfaces2 = d.selection('faces2', 'Faces 2', { filter: new Set(['face']), multi: true, prompt: 'Select the second set of faces', min: 0 });
    this.rr = d.value('ruleR', 'Radius', { kind: 'length', expr: rule ? this.exprOf(f, 'rParam', '1/8 in') : '1/8 in' });
    this.topo = d.dropdown('topology', 'Rounds/Fillets', TOPOLOGY, f?.topology || 'both');
    d.endGroup();
    if (rule) {
      await restorePicks(this, this.rfaces, f.faces || [], { extra: (f.bodies || []).map((b) => ({ kind: 'body', bodyId: b })) });
      await restorePicks(this, this.rfaces2, f.faces2 || []);
    }
    this.layout();
    if (rule) this.rfaces.activate();
  }
  /** The rows the Type and the Radius Type use. */
  layout() {
    if (!this.ftype || !this.ruleGroup) return super.layout();
    const rule = this.ftype.value === 'rule', asym = !rule && this.type.value === 'asymmetric';
    const dlg = this.dlg;
    if (!rule && !asym) super.layout();
    else { for (const id of ['r', 'chord', 'rStart', 'rEnd']) dlg.show(id, false); this.pointsGroup.show(false); this.slots.forEach((s) => { dlg.show(s.r.id, false); dlg.show(s.t.id, false); }); }
    dlg.show('edges', !rule); dlg.show('type', !rule);
    this.asymGroup.show(asym);
    this.ruleGroup.show(rule);
    dlg.show('faces2', rule && this.rule.value === 'between');
    this.rfaces2.min = rule && this.rule.value === 'between' ? 1 : 0;
    const p = rule && this.rule.value === 'between' ? 'Select the first set of faces' : 'Select faces or bodies';
    if (this.rfaces.prompt !== p) { this.rfaces.prompt = p; this.rfaces.render(); }
    relabel(this.rfaces, rule && this.rule.value === 'between' ? 'Faces 1' : 'Faces/Bodies');
    this.rfaces.min = rule ? 1 : 0;
    this.edges.min = rule ? 0 : 1;
    dlg.refresh();
  }
  changed(id) {
    if (id === 'filletType') {
      this.layout();
      (this.ftype.value === 'rule' ? this.rfaces : this.edges).activate();
    }
    if (id === 'rule') this.layout();
    // (the Fillet's own: a Radius Type switched to lays its rows out again; Asymmetric's are laid out here)
    super.changed(id);
  }
  acceptPick(sel, it) {
    // Rule Fillet's first box: a face, or a whole body when picked as one (the browser, Body priority)
    if (sel === this.rfaces2 && it.kind !== 'face') return false;
    return true;
  }
  problem() {
    if (this.ftype?.value === 'rule' || this.type?.value === 'asymmetric') return null;
    return super.problem();
  }
  docForm() {
    const base = { id: this.editing?.id || '__preview', type: 'fillet' };
    if (this.ftype.value === 'rule') {
      const faces = this.rfaces.items.filter((i) => i.kind === 'face');
      const bodies = this.rfaces.items.filter((i) => i.kind === 'body').map((i) => i.bodyId);
      if (!faces.length && !bodies.length) return null;
      if (this.rule.value === 'between' && !this.rfaces2.items.length) return null;
      return { ...base, filletType: 'rule', rule: this.rule.value, faces: quickRefs(faces), faces2: this.rule.value === 'between' ? quickRefs(this.rfaces2.items) : [], bodies: this.rule.value === 'all' ? bodies : [], topology: this.topo.value, rParam: this.rr.value };
    }
    if (this.type.value === 'asymmetric') {
      if (!this.edges.items.length) return null;
      return { ...base, radiusType: 'asymmetric', edges: quickRefs(this.edges.items), rParam: this.a1.value, r2Param: this.a2.value, flip: this.aflip.value };
    }
    return super.docForm();
  }
  async fill(f, doc) {
    const clear = (...ks) => { for (const k of ks) delete f[k]; };
    if (this.ftype.value === 'rule') {
      f.filletType = 'rule';
      f.rule = this.rule.value;
      f.faces = (await this.refs(this.rfaces.items.filter((i) => i.kind === 'face'))).map(cleanRef);
      f.faces2 = f.rule === 'between' ? (await this.refs(this.rfaces2.items)).map(cleanRef) : [];
      f.bodies = f.rule === 'all' ? this.rfaces.items.filter((i) => i.kind === 'body').map((i) => i.bodyId) : [];
      f.topology = this.topo.value;
      this.param(f, doc, 'rParam', this.rr, 'length', 'Rule fillet radius');
      drop(f, doc, 'chordParam'); drop(f, doc, 'r2Param');
      for (const p of f.points || []) { drop(p, doc, 'tParam'); drop(p, doc, 'rParam'); }
      clear('points', 'radiusType', 'edges', 'flip');
      return;
    }
    clear('filletType', 'rule', 'faces', 'faces2', 'bodies', 'topology');
    if (this.type.value === 'asymmetric') {
      f.radiusType = 'asymmetric';
      f.edges = (await this.refs(this.edges.items)).map(cleanRef);
      this.param(f, doc, 'rParam', this.a1, 'length', 'Fillet distance 1');
      this.param(f, doc, 'r2Param', this.a2, 'length', 'Fillet distance 2');
      f.flip = this.aflip.value;
      drop(f, doc, 'chordParam');
      for (const p of f.points || []) { drop(p, doc, 'tParam'); drop(p, doc, 'rParam'); }
      clear('points');
      return;
    }
    if (f.radiusType === 'asymmetric') { delete f.radiusType; drop(f, doc, 'r2Param'); }
    clear('flip');
    await super.fill(f, doc);
  }
}

// =============================================================================== THREAD
export const HANDS = [{ value: 'right', label: 'Right Hand' }, { value: 'left', label: 'Left Hand' }];
const typeOptions = () => THREAD_TYPES.map((t) => ({ value: t.value, label: t.label }));

/**
 * The thread rows the Thread command and the Hole share: Thread Type, Size, Designation, Class, Rotation. internal()
 * says which classes apply. Returns { type, size, des, cls, hand, sync(designation?), spec() }.
 */
function threadRows(d, t, internal, { prefix = '' } = {}) {
  const type = t?.type || 'unified';
  const row = t?.designation ? threadRow(type, t.designation) : null;
  const r = {};
  r.type = d.dropdown(`${prefix}threadType`, 'Thread Type', typeOptions(), type);
  r.size = d.dropdown(`${prefix}size`, 'Size', [], '');
  r.des = d.dropdown(`${prefix}designation`, 'Designation', [], '');
  r.cls = d.dropdown(`${prefix}class`, 'Class', [], '');
  r.hand = d.dropdown(`${prefix}hand`, 'Rotation', HANDS, t?.hand === 'left' ? 'left' : 'right');
  r.fill = (want) => {
    const ty = r.type.value;
    const sizes = threadSizes(ty);
    setOptions(r.size, sizes.map((s) => ({ value: s, label: ty === 'npt' ? `${s}"` : s })), want?.size);
    const dess = threadDesignations(ty, r.size.value);
    setOptions(r.des, dess.map((x) => ({ value: x, label: x })), want?.designation);
    const classes = threadClasses(ty, internal());
    setOptions(r.cls, classes.length ? classes.map((c) => ({ value: c, label: c })) : [{ value: '', label: 'None (pipe)' }], want?.cls ?? defaultClass(ty, internal()));
  };
  r.fill(row ? { size: row.size, designation: row.designation, cls: t.cls } : { size: type === 'unified' ? '1/4' : type === 'metric' ? 'M6' : '1/2' });
  /** A change of type / size: the lists below it follow. */
  r.changed = (id) => {
    if (id === `${prefix}threadType`) r.fill({ size: r.type.value === 'unified' ? '1/4' : r.type.value === 'metric' ? 'M6' : '1/2' });
    else if (id === `${prefix}size`) r.fill({ size: r.size.value, cls: r.cls.value });
  };
  r.thread = () => ({ type: r.type.value, designation: r.des.value, cls: r.cls.value, hand: r.hand.value });
  r.row = () => threadRow(r.type.value, r.des.value);
  r.ids = ['threadType', 'size', 'designation', 'class', 'hand'].map((x) => `${prefix}${x}`);
  return r;
}

export class ThreadCmd extends FeatureCommand {
  async build(d, f) {
    this.internal = f?.internal ?? null;
    this.faces = d.selection('faces', 'Faces', { filter: new Set(['face']), multi: true, prompt: 'Select round faces (a rod or a hole)', describe: (it) => `${it.length} face${it.length > 1 ? 's' : ''}` });
    this.modeled = d.check('modeled', 'Modeled', !!f?.modeled);
    this.modeled.row.title = 'Cut the thread into the face (else the face keeps its size and shows the thread)';
    this.full = d.check('full', 'Full Length', f ? f.full !== false : true);
    this.len = d.value('length', 'Thread Length', { kind: 'length', expr: this.exprOf(f, 'lengthParam', '1/2 in') });
    this.off = d.value('offset', 'Offset', { kind: 'length', expr: this.exprOf(f, 'offsetParam', '0 in') });
    this.rows = threadRows(d, f?.thread, () => !!this.internal);
    this.sizeTouched = !!f;
    if (f) {
      await restorePicks(this, this.faces, f.faces || []);
      this.at = (f.at || []).slice();
    } else {
      const pre = this.app.selection.filter((s) => s.kind === 'face');
      if (pre.length) this.faces.set(pre);
    }
    this.layout();
  }
  layout() {
    this.dlg.show('length', !this.full.value);
    this.dlg.show('offset', !this.full.value);
    this.dlg.refresh();
  }
  /** What the picked faces are (round? a hole?) and the size that fits the first, from the kernel. */
  async study() {
    const items = this.faces.items;
    if (!items.length) return;
    const seq = (this._seq = (this._seq || 0) + 1);
    let r = null;
    try { r = await this.app.kernel.call('f113Query', { index: this.index() - 1, ask: 'round', refs: quickRefs(items.slice(0, 1)) }); } catch { r = null; }
    if (seq !== this._seq || !this.dlg?.el.isConnected || !r?.[0]) return;
    const g = r[0];
    if (!g.ok) { this.dlg.message('A thread goes on a round face (a rod or a hole)', 'error'); return; }
    const was = this.internal;
    this.internal = !!g.internal;
    if (!this.sizeTouched) {
      const des = nearestThread(this.rows.type.value, g.dia, this.internal);
      if (des) { const row = threadRow(this.rows.type.value, des); this.rows.fill({ size: row.size, designation: des }); }
    } else if (was !== this.internal) this.rows.fill({ size: this.rows.size.value, designation: this.rows.des.value });
    super.changed();
  }
  changed(id) {
    if (id === 'full') this.layout();
    if (this.rows && this.rows.ids.includes(id)) { this.sizeTouched = true; this.rows.changed(id); }
    if (id === 'faces' || id === undefined) {
      // where each face was picked: its end nearest the pick is where the thread starts
      this.at = this.faces.items.map((it, k) => (Array.isArray(it.p) ? it.p.slice() : (this.at?.[k] ?? null)));
      this.study();
    }
    super.changed(id);
  }
  docForm() {
    if (!this.faces.items.length || !this.rows.des.value) return null;
    return {
      id: this.editing?.id || '__preview', type: 'thread', faces: quickRefs(this.faces.items), at: this.atList(), internal: this.internal,
      modeled: this.modeled.value, full: this.full.value, lengthParam: this.len.value, offsetParam: this.off.value, thread: this.rows.thread(),
    };
  }
  atList() { return this.faces.items.map((it, k) => (Array.isArray(it.p) ? it.p.slice() : this.at?.[k] || null)); }
  async fill(f, doc) {
    f.faces = (await this.refs(this.faces.items)).map(cleanRef);
    f.at = this.atList();
    f.internal = this.internal;
    f.modeled = this.modeled.value;
    f.full = this.full.value;
    f.thread = this.rows.thread();
    // the note a drawing writes for it (the drawing's Hole / Thread note reads it from here)
    f.note = threadNote(f.thread);
    if (f.full) { drop(f, doc, 'lengthParam'); drop(f, doc, 'offsetParam'); }
    else { this.param(f, doc, 'lengthParam', this.len, 'length', 'Thread length'); this.param(f, doc, 'offsetParam', this.off, 'length', 'Thread offset'); }
  }
}

// =============================================================================== HOLE (+ Tapped, Taper Tapped, On Face)
export const PLACEMENTS = [{ value: 'sketch', label: 'From Sketch Points' }, { value: 'face', label: 'On Face' }];
export const TAP_TYPES = [{ value: 'simple', label: 'Simple' }, { value: 'tapped', label: 'Tapped' }, { value: 'tapered', label: 'Taper Tapped' }];

export class HolePlusCmd extends FeatureCommand {
  async build(d, f) {
    // a new hole's sizes come from the thread / drill data (holeDefaults)
    const HD = holeDefaults();
    const fp = (f?.points || []).find((p) => p.kind === 'face');
    const tap = f?.tap === 'tapped' || f?.tap === 'tapered' ? f.tap : 'simple';
    // the pick box first (the sketch points, or On Face's face), then Placement
    this.pts = d.selection('points', 'Sketch Points', { filter: new Set(['sketchPoint']), multi: true, prompt: 'Select sketch points (hole centers)' });
    // (0.118.0 B8x) every point of the picked points' sketches, read again at each rebuild: a point added to the sketch
    // later gets its hole too (the AI tools' points "all")
    this.allPts = d.check('allPoints', 'All Sketch Points', (f?.points || []).some((p) => p.kind === 'sketchPoint' && p.all));
    this.face = d.selection('face', 'Face', { filter: new Set(['face']), prompt: 'Select the face the hole goes in (click where it goes)' });
    this.placement = d.dropdown('placement', 'Placement', PLACEMENTS, fp ? 'face' : 'sketch');
    this.e1 = d.selection('ref1', 'Reference 1', { filter: new Set(['edge']), prompt: 'Select a straight edge to measure from' });
    this.o1 = d.value('offset1', 'Offset 1', { kind: 'length', expr: fp ? this.exprOf(fp, 'o1Param', '1 in') : '1 in' });
    this.e2 = d.selection('ref2', 'Reference 2', { filter: new Set(['edge']), prompt: 'Select a second straight edge to measure from' });
    this.o2 = d.value('offset2', 'Offset 2', { kind: 'length', expr: fp ? this.exprOf(fp, 'o2Param', '1 in') : '1 in' });
    this.kind = d.dropdown('kind', 'Hole Type', [{ value: 'simple', label: 'Simple' }, { value: 'counterbore', label: 'Counterbore' }, { value: 'countersink', label: 'Countersink' }], f?.kind || 'simple');
    this.tap = d.dropdown('tap', 'Tap Type', TAP_TYPES, tap);
    this.rows = threadRows(d, f?.thread, () => true);
    this.modeled = d.check('modeled', 'Modeled', !!f?.modeled);
    this.dia = d.value('dia', 'Diameter', { kind: 'length', expr: this.exprOf(f, 'diaParam', HD.dia) });
    this.ext = d.dropdown('extent', 'Extents', [{ value: 'distance', label: 'Distance' }, { value: 'all', label: 'All' }], f?.through ? 'all' : 'distance');
    this.depth = d.value('depth', 'Depth', { kind: 'length', expr: this.exprOf(f, 'depthParam', HD.depth) });
    this.fullTap = d.check('fullTap', 'Full Tap Depth', f ? !!f.fullTap : true);
    this.tdepth = d.value('threadDepth', 'Thread Depth', { kind: 'length', expr: this.exprOf(f, 'threadDepthParam', HD.threadDepth) });
    this.cbDia = d.value('cbDia', 'C-Bore Diameter', { kind: 'length', expr: this.exprOf(f, 'cbDiaParam', HD.cbDia) });
    this.cbDepth = d.value('cbDepth', 'C-Bore Depth', { kind: 'length', expr: this.exprOf(f, 'cbDepthParam', HD.cbDepth) });
    this.csDia = d.value('csDia', 'C-Sink Diameter', { kind: 'length', expr: this.exprOf(f, 'csDiaParam', HD.csDia) });
    this.flipC = d.check('flip', 'Flip Direction', !!f?.flip);
    // the offsets are measured from where the face was clicked until a value is given for either (typed, set by the
    // AI tools, or the step's own when it is edited): a value given always wins over the click
    this.offGiven = new Set(fp ? ['offset1', 'offset2'] : []);
    if (f) {
      this.pts.set(expandAllPoints(f.points, (id) => this.app.doc.feature(id)).filter((p) => p.kind !== 'face').map((p) => ({ kind: 'sketchPoint', sketch: p.sketch, id: p.id, key: `${p.sketch}:${p.id}` })));
      if (fp) {
        await restorePicks(this, this.face, [fp.face]);
        await restorePicks(this, this.e1, [fp.e1]);
        await restorePicks(this, this.e2, [fp.e2]);
        this.at = fp.at || null;
      }
    }
    this.layout();
    if (fp) this.face.activate();
  }
  layout() {
    const dlg = this.dlg, k = this.kind.value, t = this.tap.value, onFace = this.placement.value === 'face';
    const all = this.ext.value === 'all';
    dlg.show('points', !onFace);
    dlg.show('allPoints', !onFace);
    for (const id of ['face', 'ref1', 'offset1', 'ref2', 'offset2']) dlg.show(id, onFace);
    this.pts.min = onFace ? 0 : 1;
    for (const s of [this.face, this.e1, this.e2]) s.min = onFace ? 1 : 0;
    for (const id of this.rows.ids) dlg.show(id, t !== 'simple');
    // a pipe tap is a pipe thread; the straight tap takes the others
    if (t === 'tapered' && this.rows.type.value !== 'npt') { this.rows.type.value = 'npt'; this.rows.changed('threadType'); }
    if (t === 'tapped' && this.rows.type.value === 'npt') { this.rows.type.value = 'unified'; this.rows.changed('threadType'); }
    this.rows.type.el.disabled = t === 'tapered';
    for (const o of this.rows.type.el.options) o.disabled = t === 'tapped' && o.value === 'npt';
    dlg.show('modeled', t !== 'simple');
    dlg.show('dia', t === 'simple');
    dlg.show('depth', !all);
    dlg.show('fullTap', t !== 'simple' && all);
    dlg.show('threadDepth', t !== 'simple' && !(all && this.fullTap.value));
    dlg.show('cbDia', k === 'counterbore'); dlg.show('cbDepth', k === 'counterbore'); dlg.show('csDia', k === 'countersink');
    dlg.refresh();
  }
  changed(id) {
    if (id === 'offset1' || id === 'offset2') this.offGiven.add(id);
    // (0.118.0 B8x) points "all" from the AI tools turn All Sketch Points on; with it on, the picks are every point of
    // the picked points' sketches (shown, and drilled in the preview)
    // the AI tools' points: "all" turns it on, points named one by one turn it off (unless allPoints was given too)
    if (id === 'allPoints') this._allGiven = true;
    if (id === 'points' && this._aiSet === 'points' && !this._allGiven) this.allPts.value = this.pts.items.some((p) => p.all);
    else if (id === 'points' && this.pts.items.some((p) => p.all)) this.allPts.value = true;
    if ((id === 'points' || id === 'allPoints') && this.allPts.value && !this._filling) this.fillAllPoints();
    if (this.rows.ids.includes(id)) this.rows.changed(id);
    if (['placement', 'kind', 'tap', 'extent', 'fullTap', 'threadType'].includes(id)) this.layout();
    if (id === 'placement') (this.placement.value === 'face' ? this.face : this.pts).activate();
    if (id === 'face') this.at = this.face.items[0]?.p ? this.face.items[0].p.slice() : this.at;
    if ((id === 'face' || id === 'ref1' || id === 'ref2') && this.offGiven.size < 2) this.measureOffsets();
    super.changed(id);
  }
  /** All Sketch Points on: the picks become every point of each picked point's sketch (once; no change, no set). */
  fillAllPoints() {
    const sketches = [...new Set(this.pts.items.map((p) => p.sketch))];
    const want = sketches.flatMap((sid) => ownPointIds(this.app.doc.feature(sid)?.sk).map((id) => ({ kind: 'sketchPoint', sketch: sid, id, key: `${sid}:${id}` })));
    const have = new Set(this.pts.items.map((p) => `${p.sketch}:${p.id}`));
    if (!want.length || (want.length === have.size && want.every((w) => have.has(w.key)))) return;
    this._filling = true;
    try { this.pts.set(want); } finally { this._filling = false; }
  }
  /** The sketch points as the step keeps them: one "all" entry per sketch with All Sketch Points on, else each point. */
  pointsKept() {
    if (!this.allPts.value) return this.pts.items.map((p) => ({ kind: 'sketchPoint', sketch: p.sketch, id: p.id }));
    return [...new Set(this.pts.items.map((p) => p.sketch))].map((sketch) => ({ kind: 'sketchPoint', sketch, all: true }));
  }
  /** The offsets from where the face was clicked to the two edges (each until a value is given for it). */
  async measureOffsets() {
    const p = this.at, e1 = this.e1.items[0], e2 = this.e2.items[0];
    if (!p || (!e1 && !e2)) return;
    let r = null;
    try { r = await this.app.kernel.call('f113Query', { index: this.index() - 1, ask: 'offsets', p, e1: e1 ? quickRefs([e1])[0] : null, e2: e2 ? quickRefs([e2])[0] : null }); } catch { r = null; }
    if (!r || this.offGiven.size >= 2 || !this.dlg?.el.isConnected) return;
    if (Number.isFinite(r[0]) && !this.offGiven.has('offset1')) this.o1.expr = this.app.fmtLen(r[0]);
    if (Number.isFinite(r[1]) && !this.offGiven.has('offset2')) this.o2.expr = this.app.fmtLen(r[1]);
    super.changed();
  }
  problem() {
    const t = this.tap?.value;
    if (!t || !this.ext) return null;
    if (t !== 'simple' && this.kind.value === 'counterbore' && this.cbDia.ok) {
      const row = this.rows.row();
      if (row && this.cbDia.value <= row.tapDrillDia) return 'C-Bore Diameter: bigger than the tap drill';
    }
    if (t !== 'simple' && this.ext.value === 'distance' && this.depth.ok && this.tdepth.ok && this.tdepth.value > this.depth.value + 1e-9) return 'Thread Depth: no deeper than the hole';
    return null;
  }
  facePoint(quick) {
    const [face, e1, e2] = [this.face.items[0], this.e1.items[0], this.e2.items[0]];
    if (!face || !e1 || !e2) return null;
    return { kind: 'face', face: quick ? quickRefs([face])[0] : null, e1: quick ? quickRefs([e1])[0] : null, e2: quick ? quickRefs([e2])[0] : null, o1Param: this.o1.value, o2Param: this.o2.value, at: this.at || null };
  }
  docForm() {
    const onFace = this.placement.value === 'face';
    const points = onFace ? [this.facePoint(true)].filter(Boolean) : this.pointsKept();
    if (!points.length) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    const t = this.tap.value;
    return {
      id: this.editing?.id || '__preview', type: 'hole', points, kind: this.kind.value, through: this.ext.value === 'all',
      diaParam: this.dia.value, depthParam: this.depth.value, cbDiaParam: this.cbDia.value, cbDepthParam: this.cbDepth.value, csDiaParam: this.csDia.value,
      flip: this.flipC.value,
      ...(t === 'simple' ? {} : { tap: t, thread: { ...this.rows.thread(), hand: this.rows.hand.value }, modeled: this.modeled.value, fullTap: this.fullTap.value, threadDepthParam: this.tdepth.value }),
    };
  }
  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    const onFace = this.placement.value === 'face';
    const t = this.tap.value;
    f.kind = this.kind.value; f.through = this.ext.value === 'all'; f.flip = this.flipC.value;
    if (onFace) {
      const old = (f.points || []).find((p) => p.kind === 'face') || {};
      const [face, e1, e2] = await this.refs([this.face.items[0], this.e1.items[0], this.e2.items[0]]);
      // (the offsets are the step's own parameters: made in the step's name, kept on its face point)
      const held = { id: f.id, o1Param: old.o1Param, o2Param: old.o2Param };
      this.param(held, doc, 'o1Param', this.o1, 'length', 'Hole offset 1');
      this.param(held, doc, 'o2Param', this.o2, 'length', 'Hole offset 2');
      const p = { kind: 'face', face: cleanRef(face), e1: cleanRef(e1), e2: cleanRef(e2), at: this.at || null, o1Param: held.o1Param, o2Param: held.o2Param };
      f.points = [p];
    } else {
      for (const p of (f.points || []).filter((x) => x.kind === 'face')) { drop(p, doc, 'o1Param'); drop(p, doc, 'o2Param'); }
      f.points = this.pointsKept();
    }
    if (t === 'simple') {
      this.param(f, doc, 'diaParam', this.dia, 'length', 'Hole diameter');
      delete f.tap; delete f.thread; delete f.modeled; delete f.fullTap; delete f.note; drop(f, doc, 'threadDepthParam');
    } else {
      f.tap = t;
      f.thread = this.rows.thread();
      f.modeled = this.modeled.value;
      f.fullTap = this.fullTap.value;
      f.note = threadNote(f.thread);
      if (f.through && f.fullTap) drop(f, doc, 'threadDepthParam'); else this.param(f, doc, 'threadDepthParam', this.tdepth, 'length', 'Thread depth');
    }
    if (!f.through) this.param(f, doc, 'depthParam', this.depth, 'length', 'Hole depth');
    if (f.kind === 'counterbore') { this.param(f, doc, 'cbDiaParam', this.cbDia, 'length', 'C-bore dia'); this.param(f, doc, 'cbDepthParam', this.cbDepth, 'length', 'C-bore depth'); }
    if (f.kind === 'countersink') this.param(f, doc, 'csDiaParam', this.csDia, 'length', 'C-sink dia');
  }
}

// =============================================================================== SPLIT BODY / SPLIT FACE
const TOOL_FILTER = new Set(['plane', 'face', 'sketchCurve']);

/** The splitting tool box: one plane or face, or sketch curves (a plane or face picked replaces the rest). */
function toolAccept(sel, it) {
  const kind = it.kind === 'sketchCurve' ? 'curves' : 'one';
  const have = sel.items.length ? (sel.items[0].kind === 'sketchCurve' ? 'curves' : 'one') : null;
  if (kind === 'one' || have !== kind) sel.items = [];
  return true;
}
function toolQuick(items) {
  if (!items.length) return null;
  if (items[0].kind === 'sketchCurve') return { kind: 'curves', curves: items.map((i) => ({ sketch: i.sketch, id: i.id })) };
  const it = items[0];
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? { kind: 'face', body: it.body || it.bodyId, sig: it.sig } : { kind: 'face', body: it.bodyId, index: it.i } };
  return { kind: 'plane', plane: it.ref };
}
async function toolRef(cmd, items) {
  if (!items.length) return null;
  if (items[0].kind === 'sketchCurve') return { kind: 'curves', curves: items.map((i) => ({ sketch: i.sketch, id: i.id })) };
  const it = items[0];
  if (it.kind === 'face') return { kind: 'face', ref: cleanRef(it.sig ? { ...it, body: it.body || it.bodyId } : await cmd.app.refFor(it, cmd.index() - 1)) };
  return { kind: 'plane', plane: it.ref };
}
async function toolItems(cmd, sel, t) {
  if (!t) return;
  if (t.kind === 'curves') sel.set(t.curves.map((c) => ({ kind: 'sketchCurve', sketch: c.sketch, id: c.id, key: `${c.sketch}:${c.id}` })));
  else if (t.kind === 'face') await restorePicks(cmd, sel, [t.ref]);
  else sel.set(planeItemOf(t.plane));
}

export class SplitBodyCmd extends FeatureCommand {
  async build(d, f) {
    this.bodies = d.selection('bodies', 'Body to Split', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select the bodies to split' });
    this.tool = d.selection('tool', 'Splitting Tool', { filter: TOOL_FILTER, multi: true, prompt: 'Select a plane, a face or sketch curves to split with', describe: (it) => (it[0]?.kind === 'sketchCurve' ? `${it.length} curve${it.length > 1 ? 's' : ''}` : '1 selected') });
    this.extend = d.check('extend', 'Extend Splitting Tool', f ? f.extend !== false : true);
    this.app.constructLayer.force(true);
    if (f) { this.bodies.set((f.bodies || []).map((b) => ({ kind: 'body', bodyId: b }))); await toolItems(this, this.tool, f.tool); }
    else { const pre = this.app.selection.filter((s) => s.kind === 'body'); if (pre.length) this.bodies.set(pre); }
  }
  acceptPick(sel, it) {
    if (sel === this.bodies) { faceToBody(it); return it.kind === 'body'; }
    return toolAccept(sel, it);
  }
  docForm() {
    if (!this.bodies.items.length || !this.tool.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'splitbody', bodies: [...new Set(this.bodies.items.map((i) => i.bodyId))], tool: toolQuick(this.tool.items), extend: this.extend.value };
  }
  async fill(f) {
    f.bodies = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    f.tool = await toolRef(this, this.tool.items);
    f.extend = this.extend.value;
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

export class SplitFaceCmd extends FeatureCommand {
  async build(d, f) {
    this.faces = d.selection('faces', 'Faces to Split', { filter: new Set(['face']), multi: true, prompt: 'Select the faces to split', describe: (it) => `${it.length} face${it.length > 1 ? 's' : ''}` });
    this.tool = d.selection('tool', 'Splitting Tool', { filter: TOOL_FILTER, multi: true, prompt: 'Select a plane, a face or sketch curves to split with', describe: (it) => (it[0]?.kind === 'sketchCurve' ? `${it.length} curve${it.length > 1 ? 's' : ''}` : '1 selected') });
    this.extend = d.check('extend', 'Extend Splitting Tool', f ? f.extend !== false : true);
    this.app.constructLayer.force(true);
    if (f) { await restorePicks(this, this.faces, f.faces || []); await toolItems(this, this.tool, f.tool); }
    else { const pre = this.app.selection.filter((s) => s.kind === 'face'); if (pre.length) this.faces.set(pre); }
  }
  acceptPick(sel, it) { return sel === this.tool ? toolAccept(sel, it) : true; }
  docForm() {
    if (!this.faces.items.length || !this.tool.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'splitface', faces: quickRefs(this.faces.items), tool: toolQuick(this.tool.items), extend: this.extend.value };
  }
  async fill(f) {
    f.faces = (await this.refs(this.faces.items)).map(cleanRef);
    f.tool = await toolRef(this, this.tool.items);
    f.extend = this.extend.value;
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

// =============================================================================== SCALE
export const SCALE_TYPES = [{ value: 'uniform', label: 'Uniform' }, { value: 'nonuniform', label: 'Non Uniform' }];
const ORIGIN_POINT = { kind: 'point', ref: { kind: 'origin', name: 'O' }, p: [0, 0, 0], key: 'pt:O' };

/** Scale a sketch's own geometry by s about the point (its place in the sketch's plane): points, circles, length dimensions. */
export function scaleSketch(doc, f, frame, at, s) {
  const c = toUV(frame, at);
  for (const e of Object.values(f.sk.ents)) {
    if (e.t === 'point' && !e.origin && !e.ref) { e.x = c[0] + (e.x - c[0]) * s; e.y = c[1] + (e.y - c[1]) * s; }
    if (e.t === 'circle' && Number.isFinite(e.r)) e.r *= s;
  }
  for (const dm of f.sk.dims || []) {
    if (dm.t === 'angle' || !dm.param || !doc.param(dm.param)) continue;
    doc.setParamExpr(dm.param, `(${doc.param(dm.param).expr}) * ${+s.toPrecision(12)}`);
  }
}

export class ScaleCmd extends FeatureCommand {
  async build(d, f) {
    const uni = f ? f.uniform !== false : true;
    this.ents = d.selection('entities', 'Entities', { filter: new Set(['body', 'face', 'comp', 'sketchCurve', 'profile']), multi: true, prompt: 'Select bodies, components or sketches to scale', describe: (it) => `${it.length} selected` });
    this.point = d.selection('point', 'Point', { filter: new Set(['vertex', 'sketchPoint', 'point']), prompt: 'Select the point to scale about' });
    this.stype = d.dropdown('scaleType', 'Scale Type', SCALE_TYPES, uni ? 'uniform' : 'nonuniform');
    this.s = d.value('s', 'Scale Factor', { kind: 'scalar', expr: this.exprOf(f, 'sParam', '1'), step: 0.1 });
    this.sx = d.value('sx', 'X Scale', { kind: 'scalar', expr: this.exprOf(f, 'sxParam', '1'), step: 0.1 });
    this.sy = d.value('sy', 'Y Scale', { kind: 'scalar', expr: this.exprOf(f, 'syParam', '1'), step: 0.1 });
    this.sz = d.value('sz', 'Z Scale', { kind: 'scalar', expr: this.exprOf(f, 'szParam', '1'), step: 0.1 });
    if (f) {
      this.ents.set([...(f.bodies || []).map((b) => ({ kind: 'body', bodyId: b })), ...(f.comps || []).map((c) => ({ kind: 'comp', comp: c, key: `comp:${c}` }))]);
      this.point.set([this.pointItem(f.point)].filter(Boolean));
    } else {
      const pre = this.app.selection.filter((s) => s.kind === 'body' || s.kind === 'comp');
      if (pre.length) this.ents.set(pre);
      this.point.set([ORIGIN_POINT]);
      this.ents.activate();
    }
    this.layout();
  }
  pointItem(p) {
    if (!p || p.kind === 'origin') return ORIGIN_POINT;
    if (p.kind === 'sketchPoint') return { kind: 'sketchPoint', sketch: p.sketch, id: p.id, key: `${p.sketch}:${p.id}` };
    if (Array.isArray(p.p)) return { kind: 'point', p: p.p.slice(), key: `pt:${p.p.join(',')}` };
    return ORIGIN_POINT;
  }
  pointRef(it) {
    if (!it || (it.kind === 'point' && it.ref?.kind === 'origin')) return { kind: 'origin' };
    if (it.kind === 'sketchPoint') return { kind: 'sketchPoint', sketch: it.sketch, id: it.id };
    return { kind: 'xyz', p: (it.p || [0, 0, 0]).slice() };
  }
  layout() {
    const u = this.stype.value === 'uniform';
    this.dlg.show('s', u);
    for (const id of ['sx', 'sy', 'sz']) this.dlg.show(id, !u);
    this.dlg.refresh();
  }
  changed(id) { if (id === 'scaleType') this.layout(); super.changed(id); }
  click(info) {
    const sel = this.dlg?.activeSel;
    if (sel === this.point) {
      const sp = pickSketchPoint(this.app, info.x, info.y);
      if (sp) { this.dlg.pickItem(sp); return true; }
    }
    return super.click(info);
  }
  acceptPick(sel, it) {
    if (sel === this.ents) {
      faceToBody(it);
      if (it.kind === 'sketchCurve' || it.kind === 'profile') {
        const sk = it.sketch;
        for (const k of Object.keys(it)) delete it[k];
        Object.assign(it, { kind: 'sketch', sketch: sk, key: `sketch:${sk}` });
      }
    }
    return true;
  }
  picked() {
    const items = this.ents.items;
    return {
      bodies: [...new Set(items.filter((i) => i.kind === 'body').map((i) => i.bodyId))],
      comps: [...new Set(items.filter((i) => i.kind === 'comp').map((i) => i.comp))],
      sketches: [...new Set(items.filter((i) => i.kind === 'sketch').map((i) => i.sketch))],
    };
  }
  problem() {
    if (!this.ents || !this.stype) return null;
    const { sketches } = this.picked();
    if (sketches.length && this.stype?.value !== 'uniform') return 'Sketches scale the same in X, Y and Z: set Scale Type to Uniform';
    return null;
  }
  docForm() {
    const { bodies, comps } = this.picked();
    if (!bodies.length && !comps.length) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    const u = this.stype.value === 'uniform';
    return { id: this.editing?.id || '__preview', type: 'scale', bodies, comps, point: this.pointRef(this.point.items[0]), uniform: u, sParam: this.s.value, sxParam: this.sx.value, syParam: this.sy.value, szParam: this.sz.value };
  }
  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    const { bodies, comps } = this.picked();
    f.bodies = bodies; f.comps = comps;
    f.point = this.pointRef(this.point.items[0]);
    f.uniform = this.stype.value === 'uniform';
    if (f.uniform) { this.param(f, doc, 'sParam', this.s, 'scalar', 'Scale factor'); for (const k of ['sxParam', 'syParam', 'szParam']) drop(f, doc, k); }
    else { this.param(f, doc, 'sxParam', this.sx, 'scalar', 'X scale'); this.param(f, doc, 'syParam', this.sy, 'scalar', 'Y scale'); this.param(f, doc, 'szParam', this.sz, 'scalar', 'Z scale'); drop(f, doc, 'sParam'); }
  }
  /** The sketches picked scaled about the point (the same undo step as the timeline step, when there is one). */
  scaleSketches(doc) {
    const { sketches } = this.picked();
    if (!sketches.length || this.stype.value !== 'uniform' || !this.s.ok) return;
    const at = this.point.items[0]?.p || [0, 0, 0];
    for (const id of sketches) {
      const sf = doc.feature(id);
      const fr = this.app.regen.sketches.get(id)?.frame;
      if (sf?.sk && fr) scaleSketch(doc, sf, fr, at, this.s.value);
    }
  }
  /**
   * Sketches are scaled once, at OK (their points, circles and length dimensions), in the same undo step as the Scale
   * step the bodies and components get on the timeline (none when only sketches were picked).
   */
  async commit() {
    const { bodies, comps, sketches } = this.picked();
    if (!sketches.length || this.editing) return super.commit();
    const why = this.problem();
    if (why) throw inputError(why);
    const doc0 = this.app.doc;
    const from = Math.min(doc0.marker, ...sketches.map((id) => doc0.featureIndex(id)).filter((k) => k >= 0));
    let id = null;
    await this.app.commit('Scale', async (doc) => {
      this.scaleSketches(doc);
      if (!bodies.length && !comps.length) return;
      id = uid('scale');
      const f = { id, type: 'scale', name: doc.nextName('Scale') };
      await this.fill(f, doc, false);
      doc.addFeature(f);
    }, from);
    const st = id && this.app.regen.status.get(id);
    if (st?.status === 'error') toast(`Scale: ${st.message}`, 'error', 6000);
    this.cleanup();
    this.app.sketchLayer?.rebuild();
  }
}

// =============================================================================== DRAFT
export const DRAFT_SIDES = [{ value: 'one', label: 'One Side' }, { value: 'two', label: 'Two Sides' }, { value: 'symmetric', label: 'Symmetric' }];

export class DraftCmd extends FeatureCommand {
  async build(d, f) {
    this.plane = d.selection('plane', 'Fixed Plane', { filter: new Set(['plane', 'face']), prompt: 'Select the fixed plane (the pull direction is square to it)' });
    this.faces = d.selection('faces', 'Faces', { filter: new Set(['face']), multi: true, prompt: 'Select the faces to draft', describe: (it) => `${it.length} face${it.length > 1 ? 's' : ''}` });
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.flip.row.title = 'Turn the pull direction the other way: the faces tilt the other way';
    this.side = d.dropdown('side', 'Draft Side', DRAFT_SIDES, f?.side || 'one');
    this.ang = d.value('angle', 'Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '3 deg') });
    this.ang2 = d.value('angle2', 'Angle 2', { kind: 'angle', expr: this.exprOf(f, 'angle2Param', this.exprOf(f, 'angleParam', '3 deg')) });
    this.app.constructLayer.force(true);
    if (f) { if (f.plane?.kind === 'face') await restorePicks(this, this.plane, [f.plane.ref || f.plane]); else this.plane.set(planeItemOf(f.plane)); await restorePicks(this, this.faces, f.faces || []); }
    this.layout();
  }
  layout() { relabel(this.ang, this.side.value === 'two' ? 'Angle 1' : 'Angle'); this.dlg.show('angle2', this.side.value === 'two'); this.dlg.refresh(); }
  changed(id) { if (id === 'side') this.layout(); super.changed(id); }
  problem() {
    const bad = (inp) => inp.ok && !(Math.abs(inp.value) > 0 && Math.abs(inp.value) < 89);
    if (this.ang && bad(this.ang)) return 'Angle: more than 0° and less than 89°';
    if (this.side?.value === 'two' && bad(this.ang2)) return 'Angle 2: more than 0° and less than 89°';
    return null;
  }
  docForm() {
    if (!this.plane.items.length || !this.faces.items.length) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    return { id: this.editing?.id || '__preview', type: 'draft', plane: planeRefQuick(this.plane.items[0]), faces: quickRefs(this.faces.items), side: this.side.value, flip: this.flip.value, angleParam: this.ang.value, angle2Param: this.ang2.value };
  }
  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    f.plane = await planeRefOf(this, this.plane.items[0]);
    f.faces = (await this.refs(this.faces.items)).map(cleanRef);
    f.side = this.side.value; f.flip = this.flip.value;
    this.param(f, doc, 'angleParam', this.ang, 'angle', 'Draft angle');
    if (f.side === 'two') this.param(f, doc, 'angle2Param', this.ang2, 'angle', 'Draft angle 2'); else drop(f, doc, 'angle2Param');
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

// =============================================================================== OFFSET FACE
export class OffsetFaceCmd extends FeatureCommand {
  async build(d, f) {
    this.faces = d.selection('faces', 'Faces', { filter: new Set(['face']), multi: true, prompt: 'Select the faces to offset', describe: (it) => `${it.length} face${it.length > 1 ? 's' : ''}` });
    this.dd = d.value('d', 'Distance', { kind: 'length', expr: this.exprOf(f, 'dParam', '1/16 in') });
    if (f) await restorePicks(this, this.faces, f.faces || []);
    else { const pre = this.app.selection.filter((s) => s.kind === 'face'); if (pre.length) this.faces.set(pre); }
  }
  docForm() {
    if (!this.faces.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'offsetface', faces: quickRefs(this.faces.items), dParam: this.dd.value };
  }
  async fill(f, doc) {
    f.faces = (await this.refs(this.faces.items)).map(cleanRef);
    this.param(f, doc, 'dParam', this.dd, 'length', 'Offset face distance');
  }
}

// =============================================================================== REPLACE FACE
export class ReplaceFaceCmd extends FeatureCommand {
  async build(d, f) {
    this.faces = d.selection('faces', 'Source Faces', { filter: new Set(['face']), multi: true, prompt: 'Select the faces to replace', describe: (it) => `${it.length} face${it.length > 1 ? 's' : ''}` });
    this.chain = d.check('tangentChain', 'Tangent Chain', f ? f.tangentChain !== false : true);
    this.target = d.selection('target', 'Target Faces', { filter: new Set(['plane', 'face']), prompt: 'Select the plane or flat face to replace them with' });
    this.app.constructLayer.force(true);
    if (f) {
      await restorePicks(this, this.faces, f.faces || []);
      if (f.target?.kind === 'face') await restorePicks(this, this.target, [f.target.ref || f.target]); else this.target.set(planeItemOf(f.target));
    } else { const pre = this.app.selection.filter((s) => s.kind === 'face'); if (pre.length) this.faces.set(pre); }
  }
  docForm() {
    if (!this.faces.items.length || !this.target.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'replaceface', faces: quickRefs(this.faces.items), target: planeRefQuick(this.target.items[0]), tangentChain: this.chain.value };
  }
  async fill(f) {
    f.faces = (await this.refs(this.faces.items)).map(cleanRef);
    f.target = await planeRefOf(this, this.target.items[0]);
    f.tangentChain = this.chain.value;
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

export const F113_COMMANDS = { ChamferPlusCmd, FilletPlusCmd, ThreadCmd, HolePlusCmd, SplitBodyCmd, SplitFaceCmd, ScaleCmd, DraftCmd, OffsetFaceCmd, ReplaceFaceCmd };
export { DEG };
