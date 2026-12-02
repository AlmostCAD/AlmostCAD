// Construction geometry commands (planes, axes) and inspection (Measure, Section Analysis).
import * as THREE from 'three';
import { FeatureCommand, pickSketchPoint, restorePicks, restoreStored } from './feature.js';
import { CommandDialog } from '../ui/dialog.js';
import { ArrowManip } from '../view/manipulators.js';
import { h, toast } from '../ui/dom.js';
import { pick } from '../view/picking.js';

function planeRefQuick(it) {
  if (!it) return null;
  if (it.kind === 'plane') return it.ref;
  if (it.kind === 'face') return { kind: 'face', ref: it.sig ? it : { kind: 'face', body: it.bodyId, index: it.i } };
  return null;
}
async function planeRefFull(app, it, index) {
  if (it.kind === 'plane') return it.ref;
  if (it.kind === 'face') return { kind: 'face', ref: await app.refFor(it, index) };
  return null;
}
export function planeItem(p) {
  if (!p) return [];
  if (p.kind === 'origin' || p.kind === 'cplane') return [{ kind: 'plane', ref: p, key: `plane:${p.kind}:${p.name || p.id}${p.comp ? `@${p.comp}` : ''}` }];
  if (p.kind === 'face') return [{ ...p.ref, kind: 'face', bodyId: p.ref.body }];
  return [];
}
/** Selection items for a stored axis reference (edit dialogs show what the feature was built from). */
function axisItem(a) {
  if (!a) return [];
  if (a.kind === 'sketchLine') return [{ kind: 'sketchCurve', sketch: a.sketch, id: a.id, t: 'line', key: `${a.sketch}:${a.id}` }];
  if (a.kind === 'origin' || a.kind === 'caxis') return [{ kind: 'axis', ref: a, key: `axis:${a.kind}:${a.name || a.id}${a.comp ? `@${a.comp}` : ''}` }];
  if (a.kind === 'edge') return [{ ...a.ref, kind: 'edge', bodyId: a.ref.body }];
  return [];
}
/**
 * (0.103.0) A stored plane or axis back in its Edit box: a face or edge pick is found again in the body before the step,
 * or shown red under the box as "(missing) ..." when it is gone (OK needs another pick); an origin or construction plane
 * or axis, or a sketch line, goes in as it is. Points are kept as coordinates (three-point plane, two-point axis): nothing
 * of them can go missing.
 */
const restorePlane = (cmd, sel, p) => restoreStored(cmd, sel, p, planeItem);
const restoreAxis = (cmd, sel, a) => restoreStored(cmd, sel, a, axisItem);
/** Selection items for stored points (three-point plane, two-point axis). */
const pointItems = (pts) => (pts || []).map((p, i) => ({ kind: 'point', p, ref: { kind: 'stored' }, key: `pt:${i}:${p.map((x) => x.toFixed(6)).join(',')}` }));

class CPlaneBase extends FeatureCommand {
  constructor(app, def, editing) { super(app, { ...def, featureType: 'cplane', baseName: 'Plane' }, editing); }
  async start() { this.app.constructLayer.force(true); await super.start(); }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); this.app.constructLayer.rebuild(); }
}

export class OffsetPlaneCmd extends CPlaneBase {
  async build(d, f) {
    this.base = d.selection('base', 'Plane', { filter: new Set(['plane', 'face']), prompt: 'Select a plane or planar face' });
    this.dist = d.value('d', 'Distance', { kind: 'length', expr: this.exprOf(f, 'dParam', '6 in') });
    if (f) await restorePlane(this, this.base, f.base);
  }
  docForm() { if (!this.base.items.length) return null; return { id: this.editing?.id || '__preview', type: 'cplane', mode: 'offset', base: planeRefQuick(this.base.items[0]), dParam: this.dist.value }; }
  async fill(f, doc) { f.mode = 'offset'; f.base = await planeRefFull(this.app, this.base.items[0], this.index() - 1); this.param(f, doc, 'dParam', this.dist, 'length', 'Plane offset'); }
}

export class AnglePlaneCmd extends CPlaneBase {
  async build(d, f) {
    this.axis = d.selection('axis', 'Line', { filter: new Set(['edge', 'axis', 'sketchLine']), prompt: 'Select a linear edge, axis or sketch line' });
    this.ang = d.value('angle', 'Angle', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '45 deg') });
    if (f) await restoreAxis(this, this.axis, f.axis);
  }
  docForm() {
    const it = this.axis.items[0];
    if (!it) return null;
    return { id: this.editing?.id || '__preview', type: 'cplane', mode: 'angle', axis: axisQuick(it), angleParam: this.ang.value };
  }
  async fill(f, doc) { f.mode = 'angle'; f.axis = await axisFull(this.app, this.axis.items[0], this.index() - 1); this.param(f, doc, 'angleParam', this.ang, 'angle', 'Plane angle'); }
}

export class MidPlaneCmd extends CPlaneBase {
  async build(d, f) {
    this.a = d.selection('a', 'First Plane', { filter: new Set(['plane', 'face']), prompt: 'Select the first plane/face' });
    this.b = d.selection('b', 'Second Plane', { filter: new Set(['plane', 'face']), prompt: 'Select the second plane/face' });
    if (f) { await restorePlane(this, this.a, f.a); await restorePlane(this, this.b, f.b); }
  }
  docForm() { if (!this.a.items.length || !this.b.items.length) return null; return { id: this.editing?.id || '__preview', type: 'cplane', mode: 'mid', a: planeRefQuick(this.a.items[0]), b: planeRefQuick(this.b.items[0]) }; }
  async fill(f) { f.mode = 'mid'; f.a = await planeRefFull(this.app, this.a.items[0], this.index() - 1); f.b = await planeRefFull(this.app, this.b.items[0], this.index() - 1); }
}

export class ThreePointPlaneCmd extends CPlaneBase {
  async build(d, f) {
    this.pts = d.selection('pts', 'Points', { filter: new Set(['vertex', 'sketchPoint', 'point']), multi: true, min: 3, prompt: 'Select three points' });
    if (f) this.pts.set(pointItems(f.points));
  }
  docForm() { if (this.pts.items.length < 3) return null; return { id: this.editing?.id || '__preview', type: 'cplane', mode: '3pt', points: this.pts.items.slice(0, 3).map((i) => i.p) }; }
  async fill(f) { f.mode = '3pt'; f.points = this.pts.items.slice(0, 3).map((i) => i.p); }
}

function axisQuick(it) {
  if (it.kind === 'sketchCurve') return { kind: 'sketchLine', sketch: it.sketch, id: it.id };
  if (it.kind === 'axis') return it.ref;
  if (it.kind === 'edge') return { kind: 'edge', ref: it.sig ? { kind: 'edge', body: it.bodyId, sig: it.sig } : { kind: 'edge', body: it.bodyId, index: it.i } };
  return null;
}
async function axisFull(app, it, index) {
  if (it.kind === 'sketchCurve') return { kind: 'sketchLine', sketch: it.sketch, id: it.id };
  if (it.kind === 'axis') return it.ref;
  if (it.kind === 'edge') return { kind: 'edge', ref: it.sig ? { kind: 'edge', body: it.bodyId, sig: it.sig, ...(it.nm ? { nm: it.nm } : {}) } : await app.refFor(it, index) };
  return null;
}

class CAxisBase extends FeatureCommand {
  constructor(app, def, editing) { super(app, { ...def, featureType: 'caxis', baseName: 'Axis' }, editing); }
  async start() { this.app.constructLayer.force(true); await super.start(); }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); this.app.constructLayer.rebuild(); }
}
const topoRef = (it, kind) => (it.sig ? { kind, body: it.bodyId, sig: it.sig, ...(it.nm ? { nm: it.nm } : {}) } : { kind, body: it.bodyId, index: it.i });
export class AxisEdgeCmd extends CAxisBase {
  async build(d, f) {
    this.e = d.selection('edge', 'Edge', { filter: new Set(['edge']), prompt: 'Select an edge (linear or circular)' });
    if (f?.edge) await restorePicks(this, this.e, [f.edge], { toItem: (r) => ({ ...r, kind: 'edge', bodyId: r.body }) });
  }
  docForm() { const it = this.e.items[0]; if (!it) return null; return { id: this.editing?.id || '__preview', type: 'caxis', mode: 'edge', edge: topoRef(it, 'edge') }; }
  async fill(f) { const it = this.e.items[0]; f.mode = 'edge'; f.edge = it.sig ? topoRef(it, 'edge') : await this.app.refFor(it, this.index() - 1); }
}
export class AxisCylCmd extends CAxisBase {
  async build(d, f) {
    this.fc = d.selection('face', 'Face', { filter: new Set(['face']), prompt: 'Select a cylindrical or conical face' });
    if (f?.face) await restorePicks(this, this.fc, [f.face], { toItem: (r) => ({ ...r, kind: 'face', bodyId: r.body }) });
  }
  docForm() { const it = this.fc.items[0]; if (!it) return null; return { id: this.editing?.id || '__preview', type: 'caxis', mode: 'cyl', face: topoRef(it, 'face') }; }
  async fill(f) { const it = this.fc.items[0]; f.mode = 'cyl'; f.face = it.sig ? topoRef(it, 'face') : await this.app.refFor(it, this.index() - 1); }
}
export class Axis2ptCmd extends CAxisBase {
  async build(d, f) {
    this.pts = d.selection('pts', 'Points', { filter: new Set(['vertex', 'sketchPoint', 'point']), multi: true, min: 2, prompt: 'Select two points' });
    if (f) this.pts.set(pointItems(f.points));
  }
  docForm() { if (this.pts.items.length < 2) return null; return { id: '__preview', type: 'caxis', mode: '2pt', points: this.pts.items.slice(0, 2).map((i) => i.p) }; }
  async fill(f) { f.mode = '2pt'; f.points = this.pts.items.slice(0, 2).map((i) => i.p); }
}

// ================================================================================ MEASURE
export class MeasureCmd {
  constructor(app) { this.app = app; this.id = 'measure'; this.hint = 'Select one or two faces, edges, vertices or bodies'; }
  start() {
    const app = this.app;
    this.dlg = new CommandDialog(app, { title: 'MEASURE', icon: 'measure', okLabel: 'Close', onOK: () => { this.cleanup(); }, onCancel: () => this.cleanup() });
    this.a = this.dlg.selection('a', 'Selection 1', { filter: new Set(['face', 'edge', 'vertex', 'body']), prompt: 'Select geometry', min: 0 });
    this.b = this.dlg.selection('b', 'Selection 2', { filter: new Set(['face', 'edge', 'vertex', 'body']), prompt: 'Optional second selection', min: 0 });
    this.out = h('div', { style: { fontSize: '12px', lineHeight: '1.6', padding: '4px 2px', userSelect: 'text' } });
    this.dlg.custom(this.out);
    this.dlg.cancelBtn.style.display = 'none';
    this.dlg.onChange(() => this.measure());
    app.setCommand(this);
    this.dlg.refresh();
  }
  pointerMove(info) {
    const it = pick(this.app.vp, info.x, info.y, this.dlg.activeSel?.filter);
    this.app.vp.setHover(it && it.bodyId ? it : null);
    return true;
  }
  click(info) {
    let it = pick(this.app.vp, info.x, info.y, this.dlg.activeSel?.filter);
    if (!it) return true;
    if (info.alt) it = { kind: 'body', bodyId: it.bodyId };
    this.dlg.pickItem(it);
    this.app.setSelection([...this.a.items, ...this.b.items]);
    return true;
  }
  toRef(it) {
    if (it.kind === 'face' || it.kind === 'edge') return { kind: it.kind, body: it.bodyId, index: it.i };
    if (it.kind === 'vertex') return { kind: 'point', p: it.p };
    if (it.kind === 'body') return { kind: 'body', body: it.bodyId };
    return null;
  }
  async measure() {
    const app = this.app;
    const A = this.a.items[0], B = this.b.items[0];
    this.clearLine();
    if (!A) { this.out.innerHTML = ''; return; }
    try {
      const r = await app.kernel.call('measure', { index: app.doc.marker - 1, a: this.toRef(A), b: B ? this.toRef(B) : null });
      const rows = [];
      const L = (v) => app.fmtLen(v), D = (v) => app.fmtLen(v, { format: 'decimal', decimals: 4 });
      if (r.distance !== undefined) {
        rows.push(['Distance', `${L(r.distance)}  (${D(r.distance)})`]);
        if (r.dx !== undefined) rows.push(['ΔX / ΔY / ΔZ', `${L(r.dx)} / ${L(r.dy)} / ${L(r.dz)}`]);
        if (r.p1 && r.p2) this.drawLine(r.p1, r.p2);
      }
      if (r.angle !== undefined) rows.push(['Angle', app.fmtAng(r.angle)]);
      if (r.area !== undefined) rows.push(['Area', `${r.area.toFixed(4)} in²`]);
      if (r.length !== undefined) rows.push(['Length', `${L(r.length)}  (${D(r.length)})`]);
      if (r.sig?.r !== undefined) rows.push(['Radius', `${L(r.sig.r)}  (Ø ${L(r.sig.r * 2)})`]);
      if (r.volume !== undefined) {
        rows.push(['Volume', `${r.volume.toFixed(4)} in³`]);
        rows.push(['Weight (steel)', `${(r.volume * 0.2836).toFixed(2)} lb`]);
        if (r.bbox) rows.push(['Size', `${L(r.bbox.max[0] - r.bbox.min[0])} × ${L(r.bbox.max[1] - r.bbox.min[1])} × ${L(r.bbox.max[2] - r.bbox.min[2])}`]);
      }
      if (r.point) rows.push(['Position', r.point.map((v) => L(v)).join(', ')]);
      this.out.innerHTML = rows.map(([k, v]) => `<div><b>${k}</b><br><span style="color:var(--text-dim)">${v}</span></div>`).join('');
    } catch (e) {
      this.out.textContent = e.message;
    }
  }
  drawLine(p1, p2) {
    const vp = this.app.vp;
    this.line = vp.fatLines([...p1, ...p2], 0xf08a24, 2.5, { depthTest: false, renderOrder: 20 });
    vp.groups.gizmo.add(this.line);
    vp.requestRender();
  }
  clearLine() { if (this.line) { this.app.vp.groups.gizmo.remove(this.line); this.app.vp.disposeObject(this.line); this.line = null; } }
  cleanup() { this.clearLine(); this.app.setSelection([]); if (this.app.command === this) this.app.endCommand(); this.dlg?.close(); }
  cancel() { this.cleanup(); }
}

// ================================================================================ SECTION ANALYSIS
export class SectionCmd {
  constructor(app) { this.app = app; this.id = 'section'; this.hint = 'Select a plane or planar face to section through'; }
  start() {
    const app = this.app;
    app.constructLayer.force(true);
    this.dlg = new CommandDialog(app, { title: 'SECTION ANALYSIS', icon: 'section', onOK: () => this.done(true), onCancel: () => this.done(false) });
    this.pl = this.dlg.selection('plane', 'Plane', { filter: new Set(['plane', 'face']), prompt: 'Select a plane or planar face' });
    this.off = this.dlg.value('d', 'Offset', { kind: 'length', expr: '0 in' });
    this.flip = this.dlg.check('flip', 'Flip', false);
    this.dlg.onChange(() => this.apply());
    app.setCommand(this);
  }
  pointerMove(info) { const it = pick(this.app.vp, info.x, info.y, new Set(['plane', 'face'])); this.app.vp.setHover(it?.bodyId ? it : null); return true; }
  click(info) { const it = pick(this.app.vp, info.x, info.y, new Set(['plane', 'face'])); if (it) this.dlg.pickItem(it); return true; }
  async apply() {
    const it = this.pl.items[0];
    if (!it) { setSection(this.app, null); return; }
    let o, n;
    if (it.kind === 'plane' && it.ref.kind === 'origin') { o = [0, 0, 0]; n = { XY: [0, 0, 1], XZ: [0, -1, 0], YZ: [1, 0, 0] }[it.ref.name]; }
    else if (it.kind === 'plane') { const fr = this.app.regen.planes.get(it.ref.id); o = fr.o; n = fr.n; }
    else { const r = await this.app.kernel.call('faceFrame', { index: this.app.doc.marker - 1, bodyId: it.bodyId, i: it.i }); o = r.frame.o; n = r.frame.n; }
    const d = this.off.ok ? this.off.value : 0;
    const s = this.flip.value ? -1 : 1;
    setSection(this.app, { o: [o[0] + n[0] * d, o[1] + n[1] * d, o[2] + n[2] * d], n: [n[0] * s, n[1] * s, n[2] * s] });
  }
  done(keep) {
    this.app.constructLayer.force(false);
    if (!keep) setSection(this.app, null);
    this.app.vp.setHover(null);
    if (this.app.command === this) this.app.endCommand();
    this.dlg?.close();
    if (keep) toast('Section is on. Use Inspect > Section Analysis again (or Esc in Section) to turn it off.', 'info', 4000);
  }
  cancel() { this.done(false); }
}

/** Clip the view with a plane (keeps the side opposite the normal). null = off. */
export function setSection(app, plane) {
  const vp = app.vp;
  if (!plane) { vp.renderer.clippingPlanes = []; app.sectionPlane = null; vp.requestRender(); app.emit('section', null); return; }
  const n = new THREE.Vector3(...plane.n).normalize();
  const p = new THREE.Plane(n.clone().negate(), n.dot(new THREE.Vector3(...plane.o)));
  vp.renderer.clippingPlanes = [p];
  app.sectionPlane = plane;
  vp.requestRender();
  app.emit('section', plane);
}
