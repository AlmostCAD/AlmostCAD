// CREATE > Coil: a section swept round an axis along a helix — springs (Circular, New Body), Acme screws
// and nuts (Acme section joined onto a rod or cut into a bore), helical cam slots (Square, cut through a tube). The
// axis is an origin or construction axis, a straight edge, a sketch line or a round face; the coil starts on it (moved
// Offset along it). Sized by Revolution and Height, Revolution and Pitch or Height and Pitch; Right or Left hand; the
// section sits Inside, On Center or Outside the diameter. Every number shown is a parameter (of Revolutions, Height
// and Pitch, the two the Type takes: the third follows from them). Kernel: features/solid.js coil.
import { FeatureCommand, restoreStored } from './feature.js';
import { axisRef, axisRefQuick, axisItem, OPS } from './solid.js';

export const COIL_TYPES = [
  { value: 'revHeight', label: 'Revolution and Height' },
  { value: 'revPitch', label: 'Revolution and Pitch' },
  { value: 'heightPitch', label: 'Height and Pitch' },
];
export const COIL_SECTIONS = [
  { value: 'circle', label: 'Circular' },
  { value: 'square', label: 'Square' },
  { value: 'triangle', label: 'Triangular (External)' },
  { value: 'triangleIn', label: 'Triangular (Internal)' },
  { value: 'acme', label: 'Acme (External)' },
  { value: 'acmeIn', label: 'Acme (Internal)' },
];
const POSITIONS = [{ value: 'inside', label: 'Inside' }, { value: 'center', label: 'On Center' }, { value: 'outside', label: 'Outside' }];
const HANDS = [{ value: 'right', label: 'Right Hand' }, { value: 'left', label: 'Left Hand' }];

export class CoilCmd extends FeatureCommand {
  async build(d, f) {
    const ex = (field, fallback) => this.exprOf(f, field, fallback);
    this.axis = d.selection('axis', 'Axis', { filter: new Set(['axis', 'edge', 'sketchLine', 'face']), prompt: 'Select an axis, straight edge, sketch line or round face' });
    this.type = d.dropdown('type', 'Type', COIL_TYPES, f?.mode || 'revHeight');
    this.dia = d.value('diameter', 'Diameter', { kind: 'length', expr: ex('dParam', '2 in') });
    this.revs = d.value('revs', 'Revolutions', { kind: 'scalar', expr: ex('revsParam', '4') });
    this.height = d.value('height', 'Height', { kind: 'length', expr: ex('hParam', '2 in') });
    this.pitch = d.value('pitch', 'Pitch', { kind: 'length', expr: ex('pParam', '1/2 in') });
    this.taper = d.value('taper', 'Taper Angle', { kind: 'angle', expr: ex('taperParam', '0 deg') });
    this.hand = d.dropdown('hand', 'Rotation', HANDS, f?.lefthand ? 'left' : 'right');
    this.section = d.dropdown('section', 'Section', COIL_SECTIONS, f?.section || 'circle');
    this.position = d.dropdown('position', 'Section Position', POSITIONS, f?.position || 'center');
    this.size = d.value('size', 'Section Size', { kind: 'length', expr: ex('sizeParam', '1/4 in') });
    this.offset = d.value('offset', 'Offset', { kind: 'length', expr: ex('offsetParam', '0 in') });
    this.op = d.dropdown('op', 'Operation', OPS, f?.op || (this.app.vp.bodies.size ? 'join' : 'new'));
    d.info('Section Size is the wire or square across, the triangle\'s side or the Acme thread\'s depth.');
    if (f) await restoreStored(this, this.axis, f.axis, axisItem);
    else {
      // the Z axis of the active component (where it is now), else the top level's
      const act = this.app.doc.activeComp;
      this.axis.set(axisItem({ kind: 'origin', name: 'Z', ...(act ? { comp: act } : {}) }));
    }
    this.shownType = this.type.value;
    d.onChange((id) => { if (id === 'type') { this.carry(); this.layout(); } });
    this.layout();
  }

  /**
   * A new Type shows a size the old one did not: it starts at what the coil is now (12 turns of a 3" coil at 1/4"
   * pitch stay 12 turns), so changing the Type never changes the coil.
   */
  carry() {
    const was = this.shownType, now = this.type.value;
    this.shownType = now;
    if (was === now) return;
    const [R, H, P] = [this.revs.value, this.height.value, this.pitch.value];
    const n = (v) => +v.toFixed(4);
    const turns = was === 'heightPitch' ? H / P : R;
    const height = was === 'revPitch' ? R * P : H;
    const pitch = was === 'revHeight' ? H / R : P;
    if (!(turns > 0 && height > 0 && pitch > 0) || ![turns, height, pitch].every(Number.isFinite)) return;
    if (now !== 'heightPitch' && was === 'heightPitch') this.revs.setExpr(String(n(turns)));
    if (now !== 'revPitch' && was === 'revPitch') this.height.setExpr(`${n(height)} in`);
    if (now !== 'revHeight' && was === 'revHeight') this.pitch.setExpr(`${n(pitch)} in`);
  }

  /** Revolutions, Height and Pitch: the two the Type gives (the third follows from them). */
  layout() {
    const t = this.type.value;
    this.dlg.show('revs', t !== 'heightPitch');
    this.dlg.show('height', t !== 'revPitch');
    this.dlg.show('pitch', t !== 'revHeight');
    this.dlg.refresh();
  }

  docForm() {
    if (!this.axis.items.length) return null;
    return {
      id: this.editing?.id || '__preview', type: 'coil', axis: axisRefQuick(this.axis.items[0]), mode: this.type.value,
      dParam: this.dia.value, revsParam: this.revs.value, hParam: this.height.value, pParam: this.pitch.value,
      taperParam: this.taper.value, sizeParam: this.size.value, offsetParam: this.offset.value,
      section: this.section.value, position: this.position.value, lefthand: this.hand.value === 'left', op: this.op.value,
    };
  }

  async fill(f, doc) {
    f.axis = await axisRef(this.app, this.axis.items[0], this.index() - 1);
    f.mode = this.type.value;
    f.section = this.section.value;
    f.position = this.position.value;
    f.lefthand = this.hand.value === 'left';
    f.op = this.op.value;
    this.param(f, doc, 'dParam', this.dia, 'length', 'Diameter');
    // the two sizes the Type takes are parameters; the third follows from them (no parameter that changes nothing)
    const t = this.type.value;
    for (const [field, inp, kind, what, used] of [
      ['revsParam', this.revs, 'scalar', 'Revolutions', t !== 'heightPitch'],
      ['hParam', this.height, 'length', 'Height', t !== 'revPitch'],
      ['pParam', this.pitch, 'length', 'Pitch', t !== 'revHeight'],
    ]) {
      if (used) { this.param(f, doc, field, inp, kind, what); continue; }
      if (f[field] && doc.data.params[f[field]]?.owner === f.id && !doc.dependents(f[field]).size) doc.deleteParam(f[field]);
      f[field] = null;
    }
    this.param(f, doc, 'taperParam', this.taper, 'angle', 'Taper angle');
    this.param(f, doc, 'sizeParam', this.size, 'length', 'Section size');
    this.param(f, doc, 'offsetParam', this.offset, 'length', 'Offset');
  }

  // the origin axes stay shown while the dialog is open (the coil's axis is often one of them)
  async start() { this.app.constructLayer.force(true); await super.start(); }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); this.app.constructLayer.rebuild(); }
}
