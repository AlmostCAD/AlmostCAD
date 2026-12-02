// Sheet metal commands (SHEET METAL tab): Flange (base from a profile / edge flanges), Contour Flange, Hem,
// Bend (on a sketch line), Rip, Convert to Sheet Metal, Create Flat Pattern, Sheet Metal Rules.
import { FeatureCommand, quickRefs, inputError, restorePicks } from './feature.js';
import { splitProfiles, profileItems, hideConsumedSketches } from './solid.js';
import { ArrowManip } from '../view/manipulators.js';
import { toast } from '../ui/dom.js';
import { pick } from '../view/picking.js';
import { normalizeItem } from '../app/App.js';
import { samePick } from '../app/selection.js';
import { activeRuleId, docRules, libraryRules, ensureDocRule, findRule, evalRule, RELIEF_SHAPES, CORNER_SHAPES } from '../sheet/rules.js';
import { HEM_TYPES, HEM_LABELS, HEM_FIELDS, HEM_RELIEF_TYPES, hemPlan } from '../sheet/hemgeom.js';

const POSITIONS = [
  { value: 'inside', label: 'Inside (outer face flush)' },
  { value: 'outside', label: 'Outside (inner face flush)' },
  { value: 'edge', label: 'Bend from edge' },
  { value: 'tangent', label: 'Tangent to side' },
];
const DATUMS = [{ value: 'outer', label: 'Outer (OML)' }, { value: 'inner', label: 'Inner (IML)' }, { value: 'straight', label: 'Straight leg only' }];
const EXTENTS = [{ value: 'full', label: 'Full edge' }, { value: 'offsets', label: 'Offset from ends' }, { value: 'width', label: 'Width (centered)' }];
const NEW_JOIN = [{ value: 'new', label: 'New Body' }, { value: 'join', label: 'Join' }];

/** Rule choices for dialogs: rules in this design first, then the library. */
export function ruleOptions(app) {
  const inDoc = docRules(app.doc).map((r) => ({ value: r.id, label: `${r.name}` }));
  const ids = new Set(inDoc.map((o) => o.value));
  const lib = libraryRules(app.prefs).filter((r) => !ids.has(r.id)).map((r) => ({ value: r.id, label: `${r.name}  (library)` }));
  return [...inDoc, ...lib];
}

/** Copy the chosen rule into the document (if it came from the library) and return its id. */
export function adoptRule(app, doc, id) {
  const r = ensureDocRule(doc, id, app.prefs);
  if (!doc.data.activeSheetRule) doc.data.activeSheetRule = r?.id || id;
  return r?.id || id;
}

/** Shared: rule of the sheet body an item belongs to (body meta), else the active rule. */
function bodyRuleId(app, items) {
  const bid = items.find((i) => i.bodyId)?.bodyId;
  const info = bid && app.bodyList?.find((b) => b.id === bid);
  return info?.meta?.sheet?.id || activeRuleId(app.doc, app.prefs);
}

// =============================================================================== FLANGE
export class FlangeCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    this.sel = d.selection('sel', 'Profile / Edges', {
      filter: new Set(['profile', 'edge']), multi: true, prompt: 'Select a profile (base flange) or sheet edges',
      describe: (it) => {
        const p = it.filter((x) => x.kind === 'profile').length, e = it.filter((x) => x.kind === 'edge').length;
        return p ? `${p} profile${p > 1 ? 's' : ''}` : `${e} edge${e > 1 ? 's' : ''}`;
      },
    });
    this.rule = d.dropdown('rule', 'Rule', ruleOptions(app), f?.rule || activeRuleId(app.doc, app.prefs));
    this.side = d.seg('side', 'Side', [{ value: 'one', label: 'Side 1' }, { value: 'flip', label: 'Side 2' }, { value: 'mid', label: 'Symmetric' }], f?.side || 'one');
    this.op = d.dropdown('op', 'Operation', NEW_JOIN, f?.op || 'new');
    this.height = d.value('height', 'Height', { kind: 'length', expr: this.exprOf(f, 'heightParam', '1 in') });
    this.angle = d.value('angle', 'Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '90 deg') });
    this.datum = d.dropdown('datum', 'Height Datum', DATUMS, f?.datum || 'outer');
    this.position = d.dropdown('position', 'Bend Position', POSITIONS, f?.position || 'inside');
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.extent = d.dropdown('extent', 'Extent', EXTENTS, f?.extent?.type || 'full');
    this.o1 = d.value('o1', 'Offset 1', { kind: 'length', expr: this.exprOf(f?.extent, 'o1Param', '1 in') });
    this.o2 = d.value('o2', 'Offset 2', { kind: 'length', expr: this.exprOf(f?.extent, 'o2Param', '1 in') });
    this.width = d.value('width', 'Width', { kind: 'length', expr: this.exprOf(f?.extent, 'widthParam', '2 in') });
    this.customR = d.check('customR', 'Custom Bend Radius', !!f?.radiusParam);
    this.radius = d.value('radius', 'Bend Radius', { kind: 'length', expr: this.exprOf(f, 'radiusParam', '1/16 in') });
    if (f) {
      if (f.profiles?.length) this.sel.set(profileItems(f));
      // (0.103.0) an edge that is gone shows "(missing)" under the box (OK drops it)
      else await restorePicks(this, this.sel, f.edges, { toItem: (r) => ({ ...r, kind: 'edge', bodyId: r.body }) });
    } else {
      const pre = app.selection.filter((s) => s.kind === 'edge');
      if (pre.length) this.sel.set(pre);
    }
    this.syncVisibility();
    d.onChange(() => this.syncVisibility());
    this.updateManips = () => this.updateArrow();
  }

  get isProfile() { return this.sel.items.some((i) => i.kind === 'profile'); }

  syncVisibility() {
    const d = this.dlg;
    const prof = this.isProfile;
    const edges = !prof && this.sel.items.length > 0;
    for (const id of ['side', 'op']) d.show(id, prof);
    d.show('rule', prof || !this.sel.items.length);
    for (const id of ['height', 'angle', 'datum', 'position', 'flip', 'extent', 'customR']) d.show(id, edges);
    const ex = this.extent.value;
    d.show('o1', edges && ex === 'offsets'); d.show('o2', edges && ex === 'offsets');
    d.show('width', edges && ex === 'width');
    d.show('radius', edges && this.customR.value);
  }

  acceptPick(sel, it) {
    // profiles and edges don't mix in one flange
    const has = sel.items.length ? sel.items[0].kind : null;
    if (has && has !== it.kind && !sel.items.some((x) => x.key === it.key)) { sel.clear(); }
    return true;
  }

  extentForm(numbers) {
    const t = this.extent.value;
    if (t === 'offsets') return numbers ? { type: 'offsets', o1Param: this.o1.value, o2Param: this.o2.value } : { type: 'offsets' };
    if (t === 'width') return numbers ? { type: 'width', widthParam: this.width.value } : { type: 'width' };
    return { type: 'full' };
  }

  docForm() {
    if (!this.sel.items.length) return null;
    const base = { id: this.editing?.id || '__preview', type: 'smFlange' };
    if (this.isProfile) {
      const { profiles } = splitProfiles(this.sel.items);
      return { ...base, profiles, side: this.side.value, op: this.op.value, rule: this.rule.value };
    }
    return {
      ...base, edges: quickRefs(this.sel.items.filter((i) => i.kind === 'edge')),
      heightParam: this.height.value, angleParam: this.angle.value, datum: this.datum.value, position: this.position.value,
      flip: this.flip.value, extent: this.extentForm(true), radiusParam: this.customR.value ? this.radius.value : undefined,
      rule: bodyRuleId(this.app, this.sel.items),
    };
  }

  async fill(f, doc) {
    if (this.isProfile) {
      const { profiles } = splitProfiles(this.sel.items);
      f.profiles = profiles; f.edges = undefined;
      f.side = this.side.value; f.op = this.op.value;
      f.rule = adoptRule(this.app, doc, this.rule.value);
      return;
    }
    f.profiles = undefined;
    f.edges = await this.refs(this.sel.items.filter((i) => i.kind === 'edge'));
    f.rule = adoptRule(this.app, doc, bodyRuleId(this.app, this.sel.items));
    this.param(f, doc, 'heightParam', this.height, 'length', 'Flange height');
    this.param(f, doc, 'angleParam', this.angle, 'angle', 'Flange angle');
    f.datum = this.datum.value; f.position = this.position.value; f.flip = this.flip.value;
    const ext = { type: this.extent.value };
    const old = f.extent || {};
    if (ext.type === 'offsets') {
      ext.o1Param = old.o1Param; ext.o2Param = old.o2Param;
      this.param(ext, doc, 'o1Param', this.o1, 'length', 'Flange offset 1');
      this.param(ext, doc, 'o2Param', this.o2, 'length', 'Flange offset 2');
    } else if (ext.type === 'width') {
      ext.widthParam = old.widthParam;
      this.param(ext, doc, 'widthParam', this.width, 'length', 'Flange width');
    }
    f.extent = ext;
    if (this.customR.value) this.param(f, doc, 'radiusParam', this.radius, 'length', 'Bend radius');
    else f.radiusParam = undefined;
  }

  afterAdd(f, doc) { if (f.profiles?.length) hideConsumedSketches(doc, f.profiles); }

  /** Height arrow at the first selected edge (direction from the kernel's edge analysis). */
  async updateArrow() {
    const first = this.sel.items.find((i) => i.kind === 'edge');
    const app = this.app;
    if (!first || this.isProfile) { this.disposeArrow(); return; }
    const key = `${first.bodyId}:${first.i}:${this.flip.value}`;
    if (this._arrowKey !== key) {
      this._arrowKey = key;
      try {
        const info = await app.kernel.call('sheetEdgeInfo', { index: this.index() - 1, bodyId: first.bodyId, ref: quickRefs([first])[0] });
        if (this._arrowKey !== key) return;
        this._edgeInfo = info;
      } catch { this._edgeInfo = null; }
    }
    const info = this._edgeInfo;
    if (!info) { this.disposeArrow(); return; }
    const up = this.flip.value ? info.n.map((v) => -v) : info.n;
    const mid = info.E0.map((v, i) => (v + info.E1[i]) / 2);
    const v = Number.isFinite(this.height.value) ? this.height.value : 1;
    if (!this.arrow) {
      this.arrow = new ArrowManip(app, { origin: mid, dir: up, value: v, onDrag: (val) => this.height.setExpr(app.fmtLen(Math.max(val, 0.01))) });
      this.manips = [this.arrow];
    } else if (!this.arrow.dragging) this.arrow.set(v, mid, up);
  }
  disposeArrow() { if (this.arrow) { this.arrow.dispose(); this.arrow = null; this.manips = []; } }
}

// =============================================================================== HEM
/** The rule a picked sheet body was made with (its evaluated numbers), else the active rule's, or null. */
function sheetRuleOf(app, items) {
  const bid = items.find((i) => i.bodyId)?.bodyId;
  const info = bid && app.bodyList?.find((b) => b.id === bid);
  if (info?.meta?.sheet?.T > 0) return info.meta.sheet;
  try { return evalRule(app.doc, findRule(app.doc, activeRuleId(app.doc, app.prefs), app.prefs)); } catch { return null; }
}

/** The name a new feature will get (Hem1, CornerClosure2...) without taking it: what a preview's refusals call it. */
function nameToBe(doc, base) { return `${base}${(doc.data.counters?.[base] || 0) + 1}`; }

/** A length as an expression a value box keeps (four places, inches). */
const inchExpr = (v) => `${Math.round(v * 1e4) / 1e4} in`;

const HEM_TYPE_OPTIONS = HEM_TYPES.map((t) => ({ value: t, label: HEM_LABELS[t] }));
const HEM_POSITIONS = [{ value: 'edge', label: 'Adjacent' }, { value: 'tangent', label: 'Tangent' }];
/** The Hem dialog's hint, one sentence for the types the rule's Closed Hem Gap and Hem Deduction concern. */
const HEM_HINTS = {
  flat: 'A flat hem is modeled with the rule\'s Closed Hem Gap; a Hem Deduction in the rule sets its flat length.',
  double: 'A Hem Deduction in the rule sets a double hem\'s flat length.',
};
const RELIEF_OPTIONS = RELIEF_SHAPES.map(([value, label]) => ({ value, label }));
const CORNER_OPTIONS = CORNER_SHAPES.map(([value, label]) => ({ value, label }));

/**
 * A row greyed the family's way (Scene Settings' Focal Length): its control off, the row faded, its tip saying why.
 * why = null takes it back.
 */
function greyRow(inp, why) {
  inp.el.disabled = !!why;
  inp.row.classList.toggle('ss-off', !!why);
  inp.row.title = why || '';
}

/**
 * Hem (0.102.0): Hem dialog in its order: Type, Edges, Length, Gap, Angle, Radius, Setback, Bend Position, Flip
 * Direction, Miter Corners, Override Rules (Bend Relief Override for Open and Double hems; the 2-bend and 3-bend corner
 * overrides shown greyed: they do not apply to hems). Old designs keep 'flat' / 'open' / 'rolled' and 'tangent' /
 * 'edge'. A one-sentence hint for the two types the rule's Closed Hem Gap and Hem Deduction concern (Flat, Double).
 */
export class HemCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    this.type = d.dropdown('hemType', 'Type', HEM_TYPE_OPTIONS, HEM_TYPES.includes(f?.hemType) ? f.hemType : 'flat');
    this.edges = d.selection('edges', 'Edges', { filter: new Set(['edge']), multi: true, prompt: 'Select sheet edges to hem', describe: (it) => `${it.length} edge${it.length > 1 ? 's' : ''}` });
    this.length = d.value('length', 'Length', { kind: 'length', expr: this.exprOf(f, 'lengthParam', '1/2 in') });
    this.gap = d.value('gap', 'Gap', { kind: 'length', expr: this.exprOf(f, 'gapParam', '1/16 in') });
    this.angle = d.value('angle', 'Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '225 deg') });
    this.radius = d.value('radius', 'Radius', { kind: 'length', expr: this.exprOf(f, 'radiusParam', '1/8 in') });
    // Setback starts at one thickness of the picked sheet (until it is typed in)
    this.setbackAuto = !f?.setbackParam;
    const T0 = sheetRuleOf(app, [])?.T;
    this.setback = d.value('setback', 'Setback', { kind: 'length', expr: this.exprOf(f, 'setbackParam', T0 > 0 ? inchExpr(T0) : '0.0598 in') });
    this.position = d.dropdown('position', 'Bend Position', HEM_POSITIONS, f?.position === 'edge' ? 'edge' : 'tangent');
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.miter = d.check('miter', 'Miter Corners', !!f?.miter);
    const ro = f?.reliefOverride || null;
    this.override = d.check('override', 'Override Rules', !!ro);
    this.reliefOv = d.check('reliefOverride', 'Bend Relief Override', !!ro);
    const r0 = sheetRuleOf(app, []);
    this.reliefShape = d.dropdown('reliefShape', 'Bend Relief Shape', RELIEF_OPTIONS, ro?.shape || r0?.reliefShape || 'round');
    this.reliefW = d.value('reliefWidth', 'Relief Width', { kind: 'length', expr: this.exprOf(ro, 'widthParam', r0?.reliefW > 0 ? inchExpr(r0.reliefW) : '0.06 in') });
    this.reliefD = d.value('reliefDepth', 'Relief Depth', { kind: 'length', expr: this.exprOf(ro, 'depthParam', r0?.reliefD > 0 ? inchExpr(r0.reliefD) : '0.12 in') });
    this.corner2 = d.check('corner2', '2-Bend Corner Override', false);
    this.corner3 = d.check('corner3', '3-Bend Corner Override', false);
    this.hintEl = d.info('');
    if (f) await restorePicks(this, this.edges, f.edges, { toItem: (r) => ({ ...r, kind: 'edge', bodyId: r.body }) });
    else { const pre = app.selection.filter((s) => s.kind === 'edge'); if (pre.length) this.edges.set(pre); }
    this.sync();
    d.onChange((id) => { if (id === 'setback') this.setbackAuto = false; this.sync(); });
  }

  /** The rows the type uses, and what greys. */
  sync() {
    const d = this.dlg;
    const t = this.type.value;
    const uses = HEM_FIELDS[t] || [];
    for (const id of ['length', 'gap', 'angle', 'radius', 'setback']) d.show(id, uses.includes(id));
    // the hint follows the type (Flat and Double only)
    const hint = HEM_HINTS[t] || '';
    this.hintEl.textContent = hint;
    this.hintEl.style.display = hint ? '' : 'none';
    // a double hem's Setback starts at one thickness of the sheet picked
    const rule = sheetRuleOf(this.app, this.edges.items);
    if (this.setbackAuto && rule?.T > 0 && this.setback.expr !== inchExpr(rule.T)) this.setback.expr = inchExpr(rule.T);
    const ov = this.override.value;
    for (const id of ['reliefOverride', 'corner2', 'corner3']) d.show(id, ov);
    const reliefHere = HEM_RELIEF_TYPES.has(t);
    greyRow(this.reliefOv, reliefHere ? null : 'A bend relief override is for Open and Double hems');
    if (!reliefHere) this.reliefOv.value = false;
    const showRelief = ov && reliefHere && this.reliefOv.value;
    for (const id of ['reliefShape', 'reliefWidth', 'reliefDepth']) d.show(id, showRelief);
    if (showRelief) {
      const none = this.reliefShape.value === 'none';
      d.show('reliefWidth', !none); d.show('reliefDepth', !none);
    }
    for (const c of [this.corner2, this.corner3]) { c.value = false; greyRow(c, 'Corner overrides do not apply to hems'); }
  }

  /** The hem's numbers as the boxes read them now, or null while a box does not read. */
  planInputs() {
    const t = this.type.value;
    const uses = HEM_FIELDS[t] || [];
    const boxes = { length: this.length, gap: this.gap, angle: this.angle, radius: this.radius, setback: this.setback };
    if (!uses.every((k) => boxes[k].ok)) return null;
    const rule = sheetRuleOf(this.app, this.edges.items);
    if (!(rule?.T > 0)) return null;
    return { type: t, T: rule.T, ruleR: rule.R, hemGap: rule.hemGap ?? 0.01, length: this.length.value, gap: this.gap.value, radius: this.radius.value, angle: this.angle.value * Math.PI / 180, setback: this.setback.value };
  }

  /** What keeps OK off: numbers that cannot make this hem (lengths in the user's format), or the preview's. */
  problem() {
    const p = this.planInputs();
    if (p) { try { hemPlan({ ...p, fmt: (v) => this.app.fmtLen(v) }); } catch (e) { return e.message; } }
    return this._kernelErr || null;
  }

  changed(id) {
    this._kernelErr = null;
    super.changed(id);
  }

  async start() {
    await super.start();
    // a hem the kernel refuses (two hems' layers at one corner) keeps OK off too
    this.offs.push(this.app.on('previewError', (m) => { this._kernelErr = m; this.dlg?.refresh(); }));
    this.offs.push(this.app.on('previewOk', () => { if (this._kernelErr) { this._kernelErr = null; this.dlg?.refresh(); } }));
  }

  docForm() {
    if (!this.edges.items.length) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    const t = this.type.value;
    const uses = HEM_FIELDS[t] || [];
    const reliefOn = this.override.value && HEM_RELIEF_TYPES.has(t) && this.reliefOv.value;
    return {
      id: this.editing?.id || '__preview', type: 'smHem', name: this.editing?.name || nameToBe(this.app.doc, 'Hem'), edges: quickRefs(this.edges.items), hemType: t,
      gapParam: uses.includes('gap') ? this.gap.value : undefined, lengthParam: uses.includes('length') ? this.length.value : undefined,
      radiusParam: uses.includes('radius') ? this.radius.value : undefined, angleParam: uses.includes('angle') ? this.angle.value : undefined,
      setbackParam: uses.includes('setback') ? this.setback.value : undefined,
      position: this.position.value, flip: this.flip.value, miter: this.miter.value,
      reliefOverride: reliefOn ? { shape: this.reliefShape.value, widthParam: this.reliefW.value, depthParam: this.reliefD.value } : undefined,
      rule: bodyRuleId(this.app, this.edges.items),
    };
  }

  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    const t = this.type.value;
    const uses = HEM_FIELDS[t] || [];
    f.edges = await this.refs(this.edges.items);
    f.hemType = t; f.position = this.position.value; f.flip = this.flip.value;
    f.miter = this.miter.value || undefined;
    f.rule = adoptRule(this.app, doc, bodyRuleId(this.app, this.edges.items));
    const box = { lengthParam: [this.length, 'length', 'Hem length', 'length'], gapParam: [this.gap, 'length', 'Hem gap', 'gap'], radiusParam: [this.radius, 'length', 'Hem radius', 'radius'], angleParam: [this.angle, 'angle', 'Hem angle', 'angle'], setbackParam: [this.setback, 'length', 'Hem setback', 'setback'] };
    for (const [field, [inp, kind, comment, use]] of Object.entries(box)) {
      if (uses.includes(use)) this.param(f, doc, field, inp, kind, comment); else f[field] = undefined;
    }
    if (this.override.value && HEM_RELIEF_TYPES.has(t) && this.reliefOv.value) {
      const ro = { ...(f.reliefOverride || {}), shape: this.reliefShape.value };
      this.param(ro, doc, 'widthParam', this.reliefW, 'length', 'Hem relief width');
      this.param(ro, doc, 'depthParam', this.reliefD, 'length', 'Hem relief depth');
      f.reliefOverride = ro;
    } else f.reliefOverride = undefined;
  }
}

// =============================================================================== CORNER CLOSURE
const ALIGNMENTS = [{ value: 'symmetric', label: 'Symmetric gap' }, { value: 'overlap', label: 'Overlap gap' }];
const CORNER_RELIEFS = [{ value: 'default', label: 'Default' }, ...CORNER_OPTIONS];
const WIDTH_EXTENTS = [{ value: 'align', label: 'Align' }, { value: 'perpendicular', label: 'Perpendicular' }];
const TRANSITIONS = [{ value: 'smooth', label: 'Smooth' }, { value: 'line', label: 'Straight line' }, { value: 'trim', label: 'Trim to bend' }];

/**
 * Corner Closure (0.102.0, DESIGN > SHEET METAL > MODIFY > Corner Closure): an edge of each of two flanges that
 * meet at a corner (the first picked leads), Alignment (Symmetric gap / Overlap gap), Gap, Overlap and Flip Overlap,
 * Corner Relief Shape (Default = the rule's corner relief, or the corner override's), Width Extents, Bend Transition, and
 * the 2-bend / 3-bend corner overrides (the one that does not match the corner greyed).
 */
export class CornerClosureCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    this.edges = d.selection('edges', 'Edges', { filter: new Set(['edge']), multi: true, min: 2, prompt: 'Select an edge of each flange at the corner', describe: (it) => `${it.length} edge${it.length > 1 ? 's' : ''}` });
    this.align = d.dropdown('alignment', 'Alignment', ALIGNMENTS, f?.alignment === 'overlap' ? 'overlap' : 'symmetric');
    this.gapAuto = !f?.gapParam;
    const r0 = sheetRuleOf(app, []);
    this.gap = d.value('gap', 'Gap', { kind: 'length', expr: this.exprOf(f, 'gapParam', r0?.miterGap > 0 ? inchExpr(r0.miterGap) : '1/16 in') });
    this.overlap = d.value('overlap', 'Overlap', { kind: 'scalar', expr: this.exprOf(f, 'overlapParam', '1'), step: 0.1 });
    this.flipOverlap = d.check('flipOverlap', 'Flip Overlap', !!f?.flipOverlap);
    this.relief = d.dropdown('relief', 'Corner Relief Shape', CORNER_RELIEFS, f?.relief || 'default');
    this.reliefSize = d.value('reliefSize', 'Relief Size', { kind: 'length', expr: this.exprOf(f, 'reliefSizeParam', r0?.cornerSize > 0 ? inchExpr(r0.cornerSize) : '0.25 in') });
    this.extents = d.dropdown('extents', 'Width Extents', WIDTH_EXTENTS, f?.extents === 'perpendicular' ? 'perpendicular' : 'align');
    this.transition = d.dropdown('transition', 'Bend Transition', TRANSITIONS, ['line', 'trim'].includes(f?.transition) ? f.transition : 'smooth');
    const cornerRows = (k, ov) => {
      const chk = d.check(`corner${k}`, `${k}-Bend Corner Override`, !!ov);
      const shape = d.dropdown(`corner${k}Shape`, 'Corner Relief', CORNER_OPTIONS, ov?.shape || r0?.cornerShape || 'round');
      const size = d.value(`corner${k}Size`, 'Corner Relief Size', { kind: 'length', expr: this.exprOf(ov, 'sizeParam', r0?.cornerSize > 0 ? inchExpr(r0.cornerSize) : '0.25 in') });
      return { chk, shape, size };
    };
    this.c2 = cornerRows(2, f?.corner2);
    this.c3 = cornerRows(3, f?.corner3);
    this.cornerKind = '2-bend';
    if (f) await restorePicks(this, this.edges, f.edges, { toItem: (r) => ({ ...r, kind: 'edge', bodyId: r.body }) });
    else { const pre = app.selection.filter((s) => s.kind === 'edge').slice(0, 2); if (pre.length) this.edges.set(pre); }
    this.sync();
    d.onChange((id) => { if (id === 'gap') this.gapAuto = false; this.sync(); });
  }

  /** Two edges at most: a third pick takes the second's place (the first picked leads). */
  acceptPick(sel, it) {
    if (sel !== this.edges || sel.items.length < 2 || sel.items.some((x) => samePick(x, it))) return true;
    sel.set([sel.items[0]]);
    return true;
  }

  sync() {
    const d = this.dlg;
    const ov = this.align.value === 'overlap';
    d.show('overlap', ov); d.show('flipOverlap', ov);
    const rule = sheetRuleOf(this.app, this.edges.items);
    if (this.gapAuto && rule?.miterGap > 0 && this.gap.expr !== inchExpr(rule.miterGap)) this.gap.expr = inchExpr(rule.miterGap);
    d.show('reliefSize', this.relief.value === 'round' || this.relief.value === 'square');
    // the override that matches the corner (two bends meeting, or three) applies; the other greys
    for (const [k, c] of [['2-bend', this.c2], ['3-bend', this.c3]]) {
      const here = this.cornerKind === k;
      greyRow(c.chk, here ? null : `This is a ${this.cornerKind} corner`);
      if (!here) c.chk.value = false;
      const on = here && c.chk.value;
      d.show(c.shape.id, on);
      d.show(c.size.id, on && c.shape.value !== 'none');
    }
  }

  problem() {
    if (this.edges.items.length > 2) return 'Select one edge on each of two flanges';
    if (this.align.value === 'overlap' && this.overlap.ok && !(this.overlap.value >= -1e-9 && this.overlap.value <= 1 + 1e-9)) return 'Overlap must be between 0 and 1';
    if (this.gap.ok && !(this.gap.value > 0)) return 'The gap must be greater than zero (walls that touch cannot be unfolded)';
    return this._kernelErr || null;
  }

  changed(id) {
    this._kernelErr = null;
    super.changed(id);
  }

  async start() {
    await super.start();
    this.offs.push(this.app.on('previewError', (m) => { this._kernelErr = m; this.dlg?.refresh(); }));
    this.offs.push(this.app.on('previewOk', (r) => {
      const kind = r?.corner?.kind;
      if (kind && kind !== this.cornerKind) { this.cornerKind = kind; this.sync(); }
      if (this._kernelErr) { this._kernelErr = null; this.dlg?.refresh(); }
    }));
  }

  docForm() {
    if (this.edges.items.length < 2) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    const ov = this.align.value === 'overlap';
    const sized = this.relief.value === 'round' || this.relief.value === 'square';
    const corner = (c, k) => (this.cornerKind === k && c.chk.value ? { shape: c.shape.value, sizeParam: c.size.value } : undefined);
    return {
      id: this.editing?.id || '__preview', type: 'smCorner', name: this.editing?.name || nameToBe(this.app.doc, 'CornerClosure'), edges: quickRefs(this.edges.items),
      alignment: this.align.value, gapParam: this.gap.value, overlapParam: ov ? this.overlap.value : undefined, flipOverlap: ov && this.flipOverlap.value,
      relief: this.relief.value, reliefSizeParam: sized ? this.reliefSize.value : undefined, extents: this.extents.value, transition: this.transition.value,
      corner2: corner(this.c2, '2-bend'), corner3: corner(this.c3, '3-bend'),
      rule: bodyRuleId(this.app, this.edges.items),
    };
  }

  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    const ov = this.align.value === 'overlap';
    f.edges = await this.refs(this.edges.items);
    f.alignment = this.align.value;
    f.rule = adoptRule(this.app, doc, bodyRuleId(this.app, this.edges.items));
    this.param(f, doc, 'gapParam', this.gap, 'length', 'Corner gap');
    if (ov) this.param(f, doc, 'overlapParam', this.overlap, 'scalar', 'Corner overlap'); else f.overlapParam = undefined;
    f.flipOverlap = ov && this.flipOverlap.value ? true : undefined;
    f.relief = this.relief.value;
    if (this.relief.value === 'round' || this.relief.value === 'square') this.param(f, doc, 'reliefSizeParam', this.reliefSize, 'length', 'Corner relief size'); else f.reliefSizeParam = undefined;
    f.extents = this.extents.value; f.transition = this.transition.value;
    for (const [field, c, k] of [['corner2', this.c2, '2-bend'], ['corner3', this.c3, '3-bend']]) {
      if (this.cornerKind === k && c.chk.value) {
        const o = { ...(f[field] || {}), shape: c.shape.value };
        this.param(o, doc, 'sizeParam', c.size, 'length', `${k} corner relief size`);
        f[field] = o;
      } else f[field] = undefined;
    }
  }
}

// =============================================================================== CONTOUR FLANGE
export class ContourFlangeCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    this.path = d.selection('path', 'Profile', { filter: new Set(['sketchCurve']), multi: true, prompt: 'Select an open sketch profile (lines and arcs)', describe: (it) => `${it.length} curve${it.length > 1 ? 's' : ''}` });
    this.rule = d.dropdown('rule', 'Rule', ruleOptions(app), f?.rule || activeRuleId(app.doc, app.prefs));
    this.side = d.seg('side', 'Thickness Side', [{ value: 'left', label: 'Side 1' }, { value: 'right', label: 'Side 2' }, { value: 'mid', label: 'Center' }], f?.side || 'left');
    this.mode = d.dropdown('mode', 'Direction', [{ value: 'one', label: 'One Side' }, { value: 'symmetric', label: 'Symmetric' }], f?.mode || 'one');
    this.dist = d.value('dist', 'Distance', { kind: 'length', expr: this.exprOf(f, 'distanceParam', '6 in') });
    this.flipDir = d.check('flipDir', 'Flip Direction', !!f?.flipDir);
    this.op = d.dropdown('op', 'Operation', NEW_JOIN, f?.op || 'new');
    if (f) this.path.set((f.path || []).map((c) => ({ kind: 'sketchCurve', sketch: c.sketch, id: c.id, key: `${c.sketch}:${c.id}` })));
  }
  docForm() {
    if (!this.path.items.length) return null;
    return {
      id: this.editing?.id || '__preview', type: 'smContour', path: this.path.items.map((i) => ({ sketch: i.sketch, id: i.id })),
      side: this.side.value, mode: this.mode.value, distanceParam: this.dist.value, flipDir: this.flipDir.value, op: this.op.value, rule: this.rule.value,
    };
  }
  async fill(f, doc) {
    f.path = this.path.items.map((i) => ({ sketch: i.sketch, id: i.id }));
    f.side = this.side.value; f.mode = this.mode.value; f.flipDir = this.flipDir.value; f.op = this.op.value;
    f.rule = adoptRule(this.app, doc, this.rule.value);
    this.param(f, doc, 'distanceParam', this.dist, 'length', 'Contour flange distance');
  }
  afterAdd(f, doc) { const sk = f.path?.[0]?.sketch; if (sk) doc.data.sketchVis[sk] = this.app.prefs.autoHideSketch === false ? doc.data.sketchVis[sk] : false; }
}

// =============================================================================== BEND (sketch line)
export class BendCmd extends FeatureCommand {
  async build(d, f) {
    this.face = d.selection('face', 'Face', { filter: new Set(['face']), prompt: 'Select the sheet face to bend' });
    this.line = d.selection('line', 'Bend Line', { filter: new Set(['sketchLine']), prompt: 'Select a sketch line on that face' });
    this.angle = d.value('angle', 'Bend Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '90 deg') });
    this.position = d.dropdown('position', 'Bend Line Is', [{ value: 'center', label: 'Centerline of bend' }, { value: 'start', label: 'Start of bend' }, { value: 'end', label: 'End of bend' }], f?.position || 'center');
    this.flipSide = d.check('flipSide', 'Flip Side (which side moves)', !!f?.flipSide);
    this.flipDir = d.check('flipDir', 'Flip Direction', !!f?.flipDir);
    this.customR = d.check('customR', 'Custom Bend Radius', !!f?.radiusParam);
    this.radius = d.value('radius', 'Bend Radius', { kind: 'length', expr: this.exprOf(f, 'radiusParam', '1/16 in') });
    if (f) {
      if (f.face) await restorePicks(this, this.face, [f.face], { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }) });
      if (f.line) this.line.set([{ kind: 'sketchCurve', sketch: f.line.sketch, id: f.line.id, key: `${f.line.sketch}:${f.line.id}` }]);
    }
    const sync = () => d.show('radius', this.customR.value);
    sync(); d.onChange(sync);
  }
  docForm() {
    if (!this.face.items.length || !this.line.items.length) return null;
    const l = this.line.items[0];
    return {
      id: this.editing?.id || '__preview', type: 'smBend', face: quickRefs(this.face.items)[0], line: { sketch: l.sketch, id: l.id },
      angleParam: this.angle.value, position: this.position.value, flipSide: this.flipSide.value, flipDir: this.flipDir.value,
      radiusParam: this.customR.value ? this.radius.value : undefined, rule: bodyRuleId(this.app, this.face.items),
    };
  }
  async fill(f, doc) {
    f.face = (await this.refs(this.face.items))[0];
    const l = this.line.items[0];
    f.line = { sketch: l.sketch, id: l.id };
    f.position = this.position.value; f.flipSide = this.flipSide.value; f.flipDir = this.flipDir.value;
    f.rule = adoptRule(this.app, doc, bodyRuleId(this.app, this.face.items));
    this.param(f, doc, 'angleParam', this.angle, 'angle', 'Bend angle');
    if (this.customR.value) this.param(f, doc, 'radiusParam', this.radius, 'length', 'Bend radius'); else f.radiusParam = undefined;
  }
  afterAdd(f, doc) { if (f.line?.sketch) doc.data.sketchVis[f.line.sketch] = this.app.prefs.autoHideSketch === false ? doc.data.sketchVis[f.line.sketch] : false; }
}

// =============================================================================== RIP / CONVERT
export class RipCmd extends FeatureCommand {
  async build(d, f) {
    this.edges = d.selection('edges', 'Edges', { filter: new Set(['edge']), multi: true, prompt: 'Select corner edges where walls meet', describe: (it) => `${it.length} edge${it.length > 1 ? 's' : ''}` });
    this.gap = d.value('gap', 'Gap', { kind: 'length', expr: this.exprOf(f, 'gapParam', '1/16 in') });
    if (f) await restorePicks(this, this.edges, f.edges, { toItem: (r) => ({ ...r, kind: 'edge', bodyId: r.body }) });
  }
  docForm() { if (!this.edges.items.length) return null; return { id: this.editing?.id || '__preview', type: 'smRip', edges: quickRefs(this.edges.items), gapParam: this.gap.value }; }
  async fill(f, doc) { f.edges = await this.refs(this.edges.items); this.param(f, doc, 'gapParam', this.gap, 'length', 'Rip gap'); }
}

export class ConvertCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    this.face = d.selection('face', 'Face', { filter: new Set(['face']), prompt: 'Select a planar face of a uniform-thickness body' });
    this.rule = d.dropdown('rule', 'Rule', ruleOptions(app), f?.rule || activeRuleId(app.doc, app.prefs));
    d.info('Sharp edges become bends with the rule radius (inside) and radius + thickness (outside). Rip closed corners first; corner reliefs are added where two bends meet.');
    if (f?.face) await restorePicks(this, this.face, [f.face], { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }) });
  }
  docForm() { if (!this.face.items.length) return null; return { id: this.editing?.id || '__preview', type: 'smConvert', face: quickRefs(this.face.items)[0], rule: this.rule.value }; }
  async fill(f, doc) { f.face = (await this.refs(this.face.items))[0]; f.rule = adoptRule(this.app, doc, this.rule.value); }
}

// =============================================================================== UNFOLD / REFOLD
export class UnfoldCmd extends FeatureCommand {
  async build(d, f) {
    this.face = d.selection('face', 'Stationary Face', { filter: new Set(['face']), prompt: 'Select the face that stays in place' });
    d.info('All bends unfold. Sketch and cut on the flat body, then Refold — cuts across bends are mapped back onto the bends, and the flat pattern keeps the exact cut shapes.');
    if (f?.face) await restorePicks(this, this.face, [f.face], { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }) });
  }
  docForm() { if (!this.face.items.length) return null; return { id: this.editing?.id || '__preview', type: 'smUnfold', face: quickRefs(this.face.items)[0] }; }
  async fill(f) { f.face = (await this.refs(this.face.items))[0]; }
}

export class RefoldCmd extends FeatureCommand {
  async build(d, f) {
    this.bodies = d.selection('bodies', 'Bodies', { filter: new Set(['body']), multi: true, min: 0, prompt: 'All unfolded bodies (or pick some)' });
    d.info('Refolds the bends unfolded earlier in the timeline.');
    if (f?.bodies?.length) this.bodies.set(f.bodies.map((b) => ({ kind: 'body', bodyId: b })));
  }
  docForm() { return { id: this.editing?.id || '__preview', type: 'smRefold', bodies: this.bodies.items.map((i) => i.bodyId) }; }
  async fill(f) { f.bodies = this.bodies.items.map((i) => i.bodyId); }
}

// =============================================================================== FLAT PATTERN
/** Pick a planar face of a sheet body, then enter the flat pattern view. */
export function startFlatPattern(app) {
  const sheetBodies = (app.bodyList || []).filter((b) => b.kind === 'sheet');
  if (!sheetBodies.length) { toast('There are no sheet metal bodies. Use Flange or Convert to Sheet Metal first.', 'warn', 4500); return; }
  // a pre-selected face of a sheet body goes straight in
  const pre = app.selection.find((s) => s.kind === 'face' && sheetBodies.some((b) => b.id === s.bodyId));
  if (pre) { app.enterFlatPattern(pre.bodyId, pre); return; }
  const cmd = {
    id: 'sm.flat', hint: 'Select the stationary face of a sheet metal body (it stays in place; the rest unfolds)',
    pointerMove: (info) => {
      let it = pick(app.vp, info.x, info.y, new Set(['face']));
      if (it && !sheetBodies.some((b) => b.id === it.bodyId)) it = null;
      app.vp.setHover(it?.bodyId ? it : null);
      return true;
    },
    click: async (info) => {
      const it = normalizeItem(pick(app.vp, info.x, info.y, new Set(['face'])));
      if (!it || !sheetBodies.some((b) => b.id === it.bodyId)) { toast('Pick a face of a sheet metal body', 'info', 2000); return true; }
      app.endCommand();
      app.vp.setHover(null);
      await app.enterFlatPattern(it.bodyId, it);
      return true;
    },
    cancel: () => { app.vp.setHover(null); },
  };
  app.setCommand(cmd);
}

// rule helpers re-exported for the rules dialog
export { findRule };
