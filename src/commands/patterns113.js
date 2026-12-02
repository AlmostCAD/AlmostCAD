// (0.113.0) Rectangular Pattern, Circular Pattern, Pattern on Path and Mirror with every Object Type: Bodies (as
// before), Features (timeline steps built again at each copy, Compute Identical or Adjust), Faces (a boss, pocket or
// hole by its faces) and Components. Suppress Copies puts a marker on every copy: a click on one leaves that copy out
// (and a second click puts it back). Kernel: kernel/features/patterns.js; payloads: doc/resolve113.js.
import { FeatureCommand, quickRefs, restorePicks, restoreStored, storedRef } from './feature.js';
import { axisRef, axisRefQuick, axisItem } from './solid.js';
import { planeItem } from './construct.js';
import { h } from '../ui/dom.js';
import { stepOf } from '../doc/pickwords.js';
import { resolveFeature } from '../doc/resolve.js';
import { PATTERNABLE } from '../doc/resolve113.js';
import { pick } from '../view/picking.js';

export const OBJECT_TYPES = [
  { value: 'bodies', label: 'Bodies' }, { value: 'features', label: 'Features' },
  { value: 'faces', label: 'Faces' }, { value: 'comps', label: 'Components' },
];
export const COMPUTE = [{ value: 'identical', label: 'Identical' }, { value: 'adjust', label: 'Adjust' }];
const DIST_TYPES = [{ value: 'spacing', label: 'Spacing' }, { value: 'extent', label: 'Extent' }];

// ------------------------------------------------------------------ plane / path / point picks shared by the new commands
export function planeQuick(it) {
  if (!it) return null;
  if (it.kind === 'plane') return it.ref;
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? storedRef(it) : { kind: 'face', body: it.bodyId, index: it.i } };
  return null;
}
export async function planeFull(app, it, index) {
  if (!it) return null;
  if (it.kind === 'plane') return it.ref;
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? storedRef(it) : await app.refFor(it, index) };
  return null;
}
/** A path box's picks as the feature keeps them: sketch curves, and edges (quick: by index, for the preview). */
export function pathQuick(items) {
  return { path: items.filter((i) => i.kind === 'sketchCurve').map((i) => ({ sketch: i.sketch, id: i.id })), pathEdges: quickRefs(items.filter((i) => i.kind === 'edge')) };
}
export async function pathFull(cmd, items) {
  return { path: items.filter((i) => i.kind === 'sketchCurve').map((i) => ({ sketch: i.sketch, id: i.id })), pathEdges: await cmd.refs(items.filter((i) => i.kind === 'edge')) };
}
export async function restorePath(cmd, sel, f) {
  await restorePicks(cmd, sel, [...(f.path || []), ...(f.pathEdges || [])], {
    toItem: (r) => ({ ...r, kind: 'edge', bodyId: r.body }),
    keep: (c) => (c.kind === 'edge' ? null : { kind: 'sketchCurve', sketch: c.sketch, id: c.id, key: `${c.sketch}:${c.id}` }),
  });
}
/** A picked point for the preview: sketch points, construction points, origins, coordinates (corners as coordinates). */
export function pointQuick(it) {
  if (!it) return null;
  if (it.kind === 'sketchPoint') return { kind: 'sketchPoint', sketch: it.sketch, id: it.id };
  if (it.kind === 'point') {
    if (it.ref?.kind === 'cpoint') return { kind: 'cpoint', id: it.ref.id };
    if (it.ref?.kind === 'origin') return it.ref.comp ? { kind: 'origin', comp: it.ref.comp } : { kind: 'origin' };
    return { kind: 'xyz', p: it.p.slice() };
  }
  if (it.sig) return it.center ? { kind: 'center', body: it.body, sig: it.sig } : { kind: 'vertex', body: it.body, sig: it.sig, at: it.at };
  return { kind: 'xyz', p: it.p.slice() };
}
/** A picked point as the feature keeps it: a body corner exactly, from the edge it ends (it follows the body). */
export async function pointFull(app, it, index) {
  if (!it) return null;
  if (it.kind !== 'vertex' || it.sig) return pointQuick(it);
  const { edgeAtCorner } = await import('./move.js');
  const b = app.vp.bodies.get(it.bodyId);
  const ei = b ? edgeAtCorner(b.data, it.p) : -1;
  if (ei < 0) return { kind: 'xyz', p: it.p.slice() };
  const r = await app.refFor({ kind: 'edge', bodyId: it.bodyId, i: ei }, index);
  const d = (q) => Math.hypot(q[0] - it.p[0], q[1] - it.p[1], q[2] - it.p[2]);
  const at = r.sig?.s && r.sig?.e && d(r.sig.e) < d(r.sig.s) ? 'e' : 's';
  return { kind: 'vertex', body: r.body, sig: r.sig, at };
}
/** A stored point back in its box (edit dialogs). */
export function pointItemOf(app, r) {
  if (!r) return [];
  if (r.kind === 'cpoint') { const p = app.regen.points?.get(r.id) || [0, 0, 0]; return [{ kind: 'point', ref: { kind: 'cpoint', id: r.id }, p, key: `pt:c:${r.id}` }]; }
  if (r.kind === 'origin') return [{ kind: 'point', ref: { kind: 'origin', name: 'O', ...(r.comp ? { comp: r.comp } : {}) }, p: [0, 0, 0], key: `pt:${r.comp || ''}:O` }];
  if (r.kind === 'xyz') return [{ kind: 'point', p: r.p.slice(), ref: { kind: 'stored' }, key: `pt:${r.p.join(',')}` }];
  if (r.kind === 'sketchPoint') {
    let p = [0, 0, 0];
    try { const sd = app.regen.sketches.get(r.sketch); const e = app.doc.feature(r.sketch)?.sk.ents[r.id]; if (sd && e) p = [0, 1, 2].map((k) => sd.frame.o[k] + sd.frame.x[k] * e.x + sd.frame.y[k] * e.y); } catch { /* keep */ }
    return [{ kind: 'sketchPoint', sketch: r.sketch, id: r.id, p, key: `${r.sketch}:${r.id}` }];
  }
  if (r.kind === 'vertex' || r.kind === 'center') {
    const p = ((r.kind === 'center' ? r.sig?.cc : r.at === 'e' ? r.sig?.e : r.sig?.s) || [0, 0, 0]).slice();
    return [{ kind: 'vertex', ...(r.kind === 'center' ? { center: true } : {}), body: r.body, bodyId: r.body, sig: r.sig, at: r.at, p, key: `v:${r.body}:${p.join(',')}` }];
  }
  return [];
}

// ------------------------------------------------------------------ the Object Type rows
/**
 * A pattern or mirror dialog: Object Type, then one box for what is copied (the one the type takes is shown), and
 * Compute (Features). Rows of the pattern itself come between, from the subclass.
 */
export class ObjectsCommand extends FeatureCommand {
  objectRows(d, f, verb) {
    this.objects = d.dropdown('objects', 'Object Type', OBJECT_TYPES, f?.objects || 'bodies');
    this.bodies = d.selection('bodies', 'Bodies', { filter: new Set(['body', 'face']), multi: true, prompt: `Select bodies to ${verb}` });
    this.feats = d.selection('feats', 'Features', {
      filter: new Set(['face']), multi: true, prompt: `Select features to ${verb} (timeline or a face)`,
      describe: (items) => items.map((i) => this.app.doc.feature(i.id)?.name || i.id).join(', '),
    });
    this.faces = d.selection('faces', 'Faces', { filter: new Set(['face']), multi: true, prompt: 'Select every face of a boss, pocket or hole' });
    this.comps = d.selection('comps', 'Components', { filter: new Set(['body', 'face']), multi: true, prompt: `Select components to ${verb}`, describe: (items) => items.map((i) => this.app.compLabel?.(i.comp) || i.comp).join(', ') });
    // AI control: features and components by name
    this.feats.apply = async (v) => this.feats.set([].concat(v ?? []).map((n) => this.featureItem(n)));
    this.comps.apply = async (v) => this.comps.set([].concat(v ?? []).map((n) => this.compItem(n)));
    // a timeline step clicked while Features is the box goes into it (Ctrl / Shift add to it)
    this.offs.push(this.app.on('timelineSelect', (ids) => this.timelinePick(ids)));
  }

  /** After the subclass's rows: Compute (Features only), and what was picked before the dialog opened. */
  async objectTail(d, f) {
    this.compute = d.dropdown('compute', 'Compute', COMPUTE, f?.compute || 'identical');
    if (f) {
      this.bodies.set((f.bodies || []).map((b) => ({ kind: 'body', bodyId: b })));
      this.feats.set((f.feats || []).filter((id) => this.app.doc.feature(id)).map((id) => ({ kind: 'feature', id, key: `feat:${id}` })));
      if (f.faces?.length) await restorePicks(this, this.faces, f.faces, { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }) });
      this.comps.set((f.comps || []).map((c) => ({ kind: 'comp', comp: c, key: `comp:${c}` })));
    } else {
      const pre = this.app.selection.filter((s) => s.kind === 'body');
      if (pre.length) this.bodies.set(pre);
    }
    d.onChange((id) => { if (id === 'objects') this.layoutObjects(true); });
    this.layoutObjects(false);
  }

  get box() { return { bodies: this.bodies, features: this.feats, faces: this.faces, comps: this.comps }[this.objects.value] || this.bodies; }

  layoutObjects(activate) {
    const t = this.objects.value;
    for (const [id, on] of [['bodies', t === 'bodies'], ['feats', t === 'features'], ['faces', t === 'faces'], ['comps', t === 'comps'], ['compute', t === 'features']]) this.dlg.show(id, on);
    // a box not shown asks for nothing (OK needs only the one the type takes)
    for (const s of [this.bodies, this.feats, this.faces, this.comps]) s.min = s === this.box ? 1 : 0;
    this.layoutMore?.();
    if (activate) this.box.activate();
    this.dlg.refresh();
  }

  featureItem(n) {
    const doc = this.app.doc;
    const g = doc.features.find((x) => x.id === n || x.name.toLowerCase() === String(n).toLowerCase());
    if (!g) throw new Error(`Features: no step named "${n}"`);
    if (!PATTERNABLE.has(g.type)) throw new Error(`Features: ${g.name} makes no shape of its own (pattern its faces or bodies instead)`);
    return { kind: 'feature', id: g.id, key: `feat:${g.id}` };
  }
  compItem(n) {
    const id = this.app.findComp?.(n);
    if (!id) throw new Error(`Components: no component named "${n}"`);
    return { kind: 'comp', comp: id, key: `comp:${id}` };
  }

  timelinePick(ids) {
    if (this.dlg?.activeSel !== this.feats || !ids?.length) return;
    const doc = this.app.doc;
    const at = this.index();
    const items = ids.map((id) => doc.feature(id)).filter((g) => g && PATTERNABLE.has(g.type) && doc.featureIndex(g.id) < at).map((g) => ({ kind: 'feature', id: g.id, key: `feat:${g.id}` }));
    if (!items.length) return;
    if (ids.length === 1) this.feats.add(items[0]);
    else this.feats.set([...this.feats.items.filter((x) => !items.some((y) => y.id === x.id)), ...items]);
  }

  acceptPick(sel, it) {
    if (sel === this.bodies && it.kind === 'face') { it.kind = 'body'; delete it.i; }
    if (sel === this.comps && (it.kind === 'face' || it.kind === 'body')) {
      const c = this.app.compOfBody?.(it.bodyId);
      if (!c) { this.dlg.message('That body is in no component: pick a body inside a component', 'warn'); return false; }
      for (const k of Object.keys(it)) delete it[k];
      Object.assign(it, { kind: 'comp', comp: c, key: `comp:${c}` });
    }
    return true;
  }
  takesComps(sel) { return sel === this.comps; }

  /** A face clicked for Features: the step that made it (its name says), when it can be patterned. */
  async click(info) {
    const sel = this.dlg?.activeSel;
    if (sel !== this.feats) return super.click(info);
    const it = pick(this.app.vp, info.x, info.y, new Set(['face']));
    if (!it?.bodyId) return true;
    let nm = null;
    try { nm = (await this.app.kernel.call('pickNames', { index: this.index() - 1, items: [{ bodyId: it.bodyId, kind: 'face', i: it.i }] })).names?.[0]; } catch { nm = null; }
    const g = stepOf(this.app.doc, nm);
    if (!g || !PATTERNABLE.has(g.type)) { this.dlg.message('That face was not made by a step that can be patterned: pick the step on the timeline', 'warn'); return true; }
    this.feats.add({ kind: 'feature', id: g.id, key: `feat:${g.id}` });
    return true;
  }

  objectDocForm() {
    const t = this.objects.value;
    const out = { objects: t, bodies: [], feats: [], faces: [], comps: [] };
    if (t === 'bodies') out.bodies = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    if (t === 'features') { out.feats = this.feats.items.map((i) => i.id); out.compute = this.compute.value; }
    if (t === 'faces') out.faces = quickRefs(this.faces.items);
    if (t === 'comps') out.comps = [...new Set(this.comps.items.map((i) => i.comp))];
    return out;
  }
  async objectFill(f) {
    const q = this.objectDocForm();
    f.objects = q.objects;
    f.bodies = q.bodies;
    f.feats = q.feats;
    f.faces = q.objects === 'faces' ? await this.refs(this.faces.items) : [];
    f.comps = q.comps;
    if (q.objects === 'features') f.compute = q.compute; else delete f.compute;
  }
  problem() {
    const at = this.index();
    if (this.objects?.value === 'features' && this.feats.items.some((i) => this.app.doc.featureIndex(i.id) >= at)) return 'A picked feature comes after this step: pick steps before it on the timeline';
    return null;
  }
}

// ------------------------------------------------------------------ Suppress Copies: a marker on every copy
const markStyle = (el, off) => { el.classList.toggle('off', off); el.title = off ? 'Suppressed: click to put this copy back' : 'Click to suppress this copy'; };

/** Patterns: the markers and the copies left out (`skip`, the copies' keys). */
export class PatternCommand extends ObjectsCommand {
  suppressRow(d, f) {
    this.skip = new Set((f?.skip || []).map(String));
    this.suppress = d.check('suppress', 'Suppress Copies', this.skip.size > 0);
    this.skipInfo = d.info('');
    // AI control: the copies left out, by their numbers (2 is the first copy; "2.3" on a rectangular pattern)
    this.automationSkip = { id: 'skip', label: 'Suppressed Copies', type: 'list', apply: (v) => {
      this.skip = new Set([].concat(v ?? []).map((k) => this.keyOf(k)));
      this.suppress.value = this.skip.size > 0;
      this.dlg._changed('suppress');
    } };
    this.marks = [];
  }
  automationInputs() { return [this.automationSkip]; }
  /** A copy's number as a person counts it (the original is 1) -> its key ("i" or "i.j", from 0). */
  keyOf(k) {
    const s = String(k).trim();
    if (s.includes('.')) return s.split('.').map((x) => String(Math.max(0, Number(x) - 1))).join('.');
    return String(Math.max(0, Number(s) - 1));
  }
  numberOf(key) { return key.includes('.') ? key.split('.').map((x) => Number(x) + 1).join('.') : String(Number(key) + 1); }

  changed() {
    super.changed();
    this.refreshMarks();
  }
  skipList() { return this.suppress?.value ? [...this.skip].sort() : []; }

  async refreshMarks() {
    const tok = (this._markTok = (this._markTok || 0) + 1);
    const words = () => {
      const n = this.skipList().length;
      this.skipInfo.textContent = this.suppress.value ? (n ? `Suppressed: copies ${this.skipList().map((k) => this.numberOf(k)).join(', ')}. Click a marker to put one back.` : 'Click a copy\'s marker to suppress it.') : '';
      this.skipInfo.style.display = this.suppress.value ? '' : 'none';
    };
    words();
    this.dropMarks();
    if (!this.suppress?.value) return;
    let f = null;
    try { f = this.docForm(); } catch { f = null; }
    if (!f) return;
    let res = null;
    try {
      const payload = resolveFeature(this.app.regen.ctx(), { ...f, skip: [] });
      res = await this.app.kernel.call('patternMarks', { index: this.index(), feature: payload });
    } catch { res = null; }
    if (tok !== this._markTok || !res?.copies) return;
    this.dropMarks();
    for (const c of res.copies) {
      const el = h('div', { class: 'pat-mark', dataset: { key: c.key } });
      markStyle(el, this.skip.has(c.key));
      el.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.toggleCopy(c.key); });
      this.marks.push(this.app.vp.addLabel(el, c.p));
    }
  }
  toggleCopy(key) {
    if (this.skip.has(key)) this.skip.delete(key); else this.skip.add(key);
    this.dlg._changed('suppress');
  }
  dropMarks() { for (const m of this.marks || []) m.remove(); this.marks = []; }
  cleanup() { this.dropMarks(); super.cleanup(); }
}

// ------------------------------------------------------------------ Rectangular Pattern
export class RectPattern113 extends PatternCommand {
  async build(d, f) {
    this.objectRows(d, f, 'pattern');
    this.dir1 = d.selection('dir1', 'Direction 1', { filter: new Set(['axis', 'edge', 'sketchLine']), prompt: 'Select a direction (edge or axis)' });
    this.n1 = d.value('n1', 'Quantity', { kind: 'count', expr: this.exprOf(f, 'n1Param', '3') });
    this.s1 = d.value('s1', 'Distance', { kind: 'length', expr: this.exprOf(f, 's1Param', '12 in') });
    this.spacing = d.dropdown('spacing', 'Distance Type', DIST_TYPES, f?.extent1 ? 'extent' : 'spacing');
    this.flip1 = d.check('flip1', 'Flip Direction', !!f?.flip1);
    this.g2 = d.group('DIRECTION 2', { collapsed: !f?.dir2 });
    this.dir2 = d.selection('dir2', 'Direction 2', { filter: new Set(['axis', 'edge', 'sketchLine']), prompt: 'Optional second direction', min: 0 });
    this.n2 = d.value('n2', 'Quantity', { kind: 'count', expr: this.exprOf(f, 'n2Param', '1') });
    this.s2 = d.value('s2', 'Distance', { kind: 'length', expr: this.exprOf(f, 's2Param', '12 in') });
    d.endGroup();
    this.suppressRow(d, f);
    this.join = d.check('join', 'Join to original', !!f?.join);
    this.app.constructLayer.force(true);
    if (f) { await restoreStored(this, this.dir1, f.dir1, axisItem); if (f.dir2) await restoreStored(this, this.dir2, f.dir2, axisItem); }
    await this.objectTail(d, f);
  }
  layoutMore() { this.dlg.show('join', this.objects.value === 'bodies'); }
  /** A rectangular pattern's copies go by "column.row" (a plain number is a copy along Direction 1). */
  keyOf(k) { const s = String(k).trim(); return s.includes('.') ? super.keyOf(s) : `${super.keyOf(s)}.0`; }
  numberOf(key) { const [i, j] = key.split('.').map(Number); return this.dir2?.items.length ? `${i + 1}.${j + 1}` : String(i + 1); }
  docForm() {
    if (!this.box.items.length || !this.dir1.items.length) return null;
    return {
      id: this.editing?.id || '__preview', type: 'pattern', kind: 'rect', ...this.objectDocForm(),
      dir1: axisRefQuick(this.dir1.items[0]), n1Param: this.n1.value, s1Param: this.s1.value, extent1: this.spacing.value === 'extent', flip1: this.flip1.value,
      dir2: this.dir2.items.length ? axisRefQuick(this.dir2.items[0]) : null, n2Param: this.n2.value, s2Param: this.s2.value, extent2: this.spacing.value === 'extent',
      join: this.objects.value === 'bodies' && this.join.value, skip: this.skipList(),
    };
  }
  async fill(f, doc) {
    f.kind = 'rect';
    await this.objectFill(f);
    f.dir1 = await axisRef(this.app, this.dir1.items[0], this.index() - 1);
    f.dir2 = this.dir2.items.length ? await axisRef(this.app, this.dir2.items[0], this.index() - 1) : null;
    f.extent1 = f.extent2 = this.spacing.value === 'extent';
    f.flip1 = this.flip1.value; f.join = this.objects.value === 'bodies' && this.join.value;
    f.skip = this.skipList();
    this.param(f, doc, 'n1Param', this.n1, 'count', 'Pattern quantity');
    this.param(f, doc, 's1Param', this.s1, 'length', 'Pattern distance');
    if (f.dir2) { this.param(f, doc, 'n2Param', this.n2, 'count', 'Pattern quantity 2'); this.param(f, doc, 's2Param', this.s2, 'length', 'Pattern distance 2'); }
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

// ------------------------------------------------------------------ Circular Pattern
export class CircPattern113 extends PatternCommand {
  async build(d, f) {
    this.objectRows(d, f, 'pattern');
    this.axis = d.selection('axis', 'Axis', { filter: new Set(['axis', 'edge', 'sketchLine', 'face']), prompt: 'Select the axis' });
    this.n = d.value('n', 'Quantity', { kind: 'count', expr: this.exprOf(f, 'nParam', '6') });
    this.type = d.dropdown('type', 'Type', [{ value: 'full', label: 'Full' }, { value: 'angle', label: 'Angle' }], f && !f.full ? 'angle' : 'full');
    this.ang = d.value('angle', 'Total Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '180 deg') });
    this.suppressRow(d, f);
    this.join = d.check('join', 'Join to original', !!f?.join);
    this.app.constructLayer.force(true);
    if (f) await restoreStored(this, this.axis, f.axis, axisItem);
    await this.objectTail(d, f);
    d.onChange(() => { this.dlg.show('angle', this.type.value === 'angle'); this.dlg.refresh(); });
  }
  layoutMore() { this.dlg.show('angle', this.type.value === 'angle'); this.dlg.show('join', this.objects.value === 'bodies'); }
  docForm() {
    if (!this.box.items.length || !this.axis.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'pattern', kind: 'circ', ...this.objectDocForm(), axis: axisRefQuick(this.axis.items[0]), nParam: this.n.value, full: this.type.value === 'full', angleParam: this.ang.value, join: this.objects.value === 'bodies' && this.join.value, skip: this.skipList() };
  }
  async fill(f, doc) {
    f.kind = 'circ';
    await this.objectFill(f);
    f.axis = await axisRef(this.app, this.axis.items[0], this.index() - 1);
    f.full = this.type.value === 'full'; f.join = this.objects.value === 'bodies' && this.join.value;
    f.skip = this.skipList();
    this.param(f, doc, 'nParam', this.n, 'count', 'Pattern quantity');
    if (!f.full) this.param(f, doc, 'angleParam', this.ang, 'angle', 'Pattern angle');
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}

// ------------------------------------------------------------------ Pattern on Path
export class PathPatternCmd extends PatternCommand {
  async build(d, f) {
    this.objectRows(d, f, 'pattern');
    this.path = d.selection('path', 'Path', { filter: new Set(['sketchCurve', 'edge']), multi: true, prompt: 'Select the path (sketch curves or edges)' });
    this.n = d.value('n', 'Quantity', { kind: 'count', expr: this.exprOf(f, 'nParam', '4') });
    this.dist = d.value('d', 'Distance', { kind: 'length', expr: this.exprOf(f, 'dParam', '12 in') });
    this.dtype = d.dropdown('spacing', 'Distance Type', DIST_TYPES, f && f.extent === false ? 'spacing' : 'extent');
    this.start = d.value('start', 'Start Point', { kind: 'scalar', expr: this.exprOf(f, 'startParam', '0') });
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.orient = d.dropdown('orient', 'Orientation', [{ value: 'identical', label: 'Identical' }, { value: 'path', label: 'Path Direction' }], f?.orient === 'path' ? 'path' : 'identical');
    d.info('Start Point is how far along the path the objects sit: 0 at its start, 1 at its end.');
    this.suppressRow(d, f);
    if (f) await restorePath(this, this.path, f);
    await this.objectTail(d, f);
  }
  docForm() {
    if (!this.box.items.length || !this.path.items.length) return null;
    return {
      id: this.editing?.id || '__preview', type: 'pattern', kind: 'path', ...this.objectDocForm(), ...pathQuick(this.path.items),
      nParam: this.n.value, dParam: this.dist.value, extent: this.dtype.value === 'extent', startParam: this.start.value, flip: this.flip.value, orient: this.orient.value, skip: this.skipList(),
    };
  }
  async fill(f, doc) {
    f.kind = 'path';
    await this.objectFill(f);
    Object.assign(f, await pathFull(this, this.path.items));
    f.extent = this.dtype.value === 'extent'; f.flip = this.flip.value; f.orient = this.orient.value; f.join = false;
    f.skip = this.skipList();
    this.param(f, doc, 'nParam', this.n, 'count', 'Pattern quantity');
    this.param(f, doc, 'dParam', this.dist, 'length', 'Pattern distance');
    this.param(f, doc, 'startParam', this.start, 'scalar', 'Pattern start point');
  }
  problem() {
    const s = this.start?.value;
    if (Number.isFinite(s) && (s < 0 || s > 1)) return 'Start Point runs from 0 (the start of the path) to 1 (its end)';
    return super.problem();
  }
}

// ------------------------------------------------------------------ Mirror
export class Mirror113 extends ObjectsCommand {
  async build(d, f) {
    this.objectRows(d, f, 'mirror');
    this.plane = d.selection('plane', 'Mirror Plane', { filter: new Set(['plane', 'face']), prompt: 'Select a plane or planar face' });
    this.join = d.dropdown('op', 'Operation', [{ value: 'new', label: 'New Body' }, { value: 'join', label: 'Join' }], f?.join ? 'join' : 'new');
    this.app.constructLayer.force(true);
    if (f) await restoreStored(this, this.plane, f.plane, planeItem);
    await this.objectTail(d, f);
  }
  layoutMore() { this.dlg.show('op', this.objects.value === 'bodies'); }
  docForm() {
    if (!this.box.items.length || !this.plane.items.length) return null;
    return { id: this.editing?.id || '__preview', type: 'mirror', ...this.objectDocForm(), plane: planeQuick(this.plane.items[0]), join: this.objects.value === 'bodies' && this.join.value === 'join' };
  }
  async fill(f) {
    await this.objectFill(f);
    f.plane = await planeFull(this.app, this.plane.items[0], this.index() - 1);
    f.join = this.objects.value === 'bodies' && this.join.value === 'join';
  }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); }
}
