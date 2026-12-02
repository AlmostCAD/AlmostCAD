// MOTION commands: Machine Axis — bodies that slide (linear) or turn (rotary) as one axis of a machine, with travel
// limits and a home position. The axis position is a parameter named after the axis (X, Y, Z, A...), so the Sliders
// panel jogs it live and any other dimension can follow it (a way cover "500 - X", a cable loop "Y / 2").
import { FeatureCommand, restoreStored } from './feature.js';
import { axisRef, axisRefQuick, axisItem } from './solid.js';
import { isValidParamName } from '../core/expr.js';

const LETTERS = { linear: ['X', 'Y', 'Z', 'U', 'V', 'W', 'A', 'B', 'C'], rotary: ['A', 'B', 'C', 'U', 'V', 'W', 'X', 'Y', 'Z'] };

/**
 * A free machine-axis letter (not used by an axis or a parameter): `preferred` when it is free, else the first free
 * one of X Y Z... for slides or A B C... for rotaries.
 */
export function nextAxisLetter(doc, kind = 'linear', preferred = null) {
  const used = new Set([...doc.features.filter((f) => f.type === 'maxis').map((f) => f.letter), ...Object.keys(doc.data.params)]);
  if (preferred && !used.has(preferred)) return preferred;
  return (LETTERS[kind] || LETTERS.linear).find((l) => !used.has(l)) || `Axis${doc.features.filter((f) => f.type === 'maxis').length + 1}`;
}

/** Machine convention: a slide along X is X; a rotary about X is A, about Y is B, about Z is C. */
const ROTARY_OF = { X: 'A', Y: 'B', Z: 'C' };

export class MachineAxisCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    const ex = (field, fallback) => this.exprOf(f, field, fallback);
    const rot = f?.kind === 'rotary';
    this.bodies = d.selection('bodies', 'Moving Bodies', {
      filter: new Set(['body', 'face']), multi: true, prompt: 'Select the moving bodies',
      describe: (it) => `${it.length} bod${it.length > 1 ? 'ies' : 'y'}`,
    });
    // linear: the axis the bodies slide along; rotary: the axis they turn about
    this.axis = d.selection('axis', 'Axis', { filter: new Set(['axis', 'edge', 'sketchLine', 'face']), prompt: 'Select an axis, straight edge or sketch line' });
    this.kind = d.dropdown('kind', 'Type', [{ value: 'linear', label: 'Linear' }, { value: 'rotary', label: 'Rotary' }], rot ? 'rotary' : 'linear');
    this.autoLetter = f ? null : nextAxisLetter(app.doc, rot ? 'rotary' : 'linear', rot ? 'A' : 'X');
    this.letter = d.text('letter', 'Axis Name', f?.letter || this.autoLetter);
    // linear (inches) and rotary (degrees) values: the Type decides which set shows
    this.pos = d.value('pos', 'Position', { kind: 'length', expr: rot ? '0 in' : ex('posParam', '0 in') });
    this.min = d.value('min', 'Travel Min', { kind: 'length', expr: rot ? '-12 in' : ex('minParam', '-12 in') });
    this.max = d.value('max', 'Travel Max', { kind: 'length', expr: rot ? '12 in' : ex('maxParam', '12 in') });
    this.home = d.value('home', 'Home', { kind: 'length', expr: rot ? '0 in' : ex('homeParam', '0 in') });
    this.posA = d.value('posA', 'Angle', { kind: 'angle', expr: rot ? ex('posParam', '0 deg') : '0 deg' });
    this.minA = d.value('minA', 'Travel Min', { kind: 'angle', expr: rot ? ex('minParam', '-180 deg') : '-180 deg' });
    this.maxA = d.value('maxA', 'Travel Max', { kind: 'angle', expr: rot ? ex('maxParam', '180 deg') : '180 deg' });
    this.homeA = d.value('homeA', 'Home', { kind: 'angle', expr: rot ? ex('homeParam', '0 deg') : '0 deg' });
    d.info('Jog the axis in the Sliders panel. Bodies of axes added later that ride on this one (include them in its Moving Bodies) move with it.');
    if (f) {
      this.bodies.set((f.bodies || []).map((b) => ({ kind: 'body', bodyId: b })));
      await restoreStored(this, this.axis, f.axis, axisItem);
    } else {
      const pre = app.selection.filter((s) => s.kind === 'body');
      if (pre.length) this.bodies.set(pre);
      this.axis.set(axisItem({ kind: 'origin', name: 'X' }));
    }
    d.onChange((id) => {
      if (id === 'letter') this.autoLetter = null; // a name typed (or given) is kept
      if (id === 'kind' || id === 'axis') this.followName();
      if (id === 'kind') this.layout();
    });
    this.layout();
  }

  /** A name still at its automatic value follows the Type and the axis picked (slide along Y: Y; rotary about Z: C). */
  followName() {
    if (!this.autoLetter || this.letter.value.trim() !== this.autoLetter) { this.autoLetter = null; return; }
    const rot = this.kind.value === 'rotary';
    const it = this.axis.items[0];
    const dir = it?.kind === 'axis' && it.ref?.kind === 'origin' ? it.ref.name : null;
    this.autoLetter = nextAxisLetter(this.app.doc, rot ? 'rotary' : 'linear', dir ? (rot ? ROTARY_OF[dir] : dir) : null);
    this.letter.value = this.autoLetter;
  }

  layout() {
    const rot = this.kind.value === 'rotary';
    for (const id of ['pos', 'min', 'max', 'home']) this.dlg.show(id, !rot);
    for (const id of ['posA', 'minA', 'maxA', 'homeA']) this.dlg.show(id, rot);
    this.dlg.refresh();
  }

  /** The value inputs of the chosen type. */
  inputs() {
    return this.kind.value === 'rotary'
      ? { kind: 'angle', pos: this.posA, min: this.minA, max: this.maxA, home: this.homeA }
      : { kind: 'length', pos: this.pos, min: this.min, max: this.max, home: this.home };
  }

  acceptPick(sel, it) { if (sel === this.bodies && it.kind === 'face') { it.kind = 'body'; delete it.i; } return true; }

  docForm() {
    if (!this.bodies.items.length || !this.axis.items.length) return null;
    const I = this.inputs();
    return {
      id: this.editing?.id || '__preview', type: 'maxis', name: this.letter.value.trim() || 'Axis', kind: this.kind.value,
      bodies: [...new Set(this.bodies.items.map((i) => i.bodyId))], axis: axisRefQuick(this.axis.items[0]),
      posParam: I.pos.value, minParam: I.min.value, maxParam: I.max.value,
    };
  }

  async fill(f, doc, editing) {
    const letter = String(this.letter.value || '').trim();
    if (!isValidParamName(letter)) throw new Error(`Axis Name: "${letter}" cannot name a parameter (start with a letter; letters, digits and _)`);
    const own = f.posParam;
    if (letter !== own && doc.param(letter)) throw new Error(`Axis Name: "${letter}" is already a parameter of this design; pick another name`);
    const I = this.inputs();
    if (!(I.max.value > I.min.value)) throw new Error('Travel Max: must be above Travel Min');
    f.bodies = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    f.kind = this.kind.value === 'rotary' ? 'rotary' : 'linear';
    f.axis = await axisRef(this.app, this.axis.items[0], this.index() - 1);
    // the position parameter carries the axis name, so other dimensions can follow it ("500 - X")
    if (own && doc.param(own)) { if (own !== letter) doc.renameParam(own, letter); } else doc.data.params[letter] = { expr: I.pos.expr, kind: I.kind, owner: f.id, comment: '', user: false };
    Object.assign(doc.data.params[letter], { expr: I.pos.expr, kind: I.kind, owner: f.id, comment: `Machine axis ${letter} position`, user: false });
    if (editing && own && own !== letter && f.name === `${own} Axis` && !doc.features.some((x) => x !== f && x.name === `${letter} Axis`)) f.name = `${letter} Axis`;
    f.posParam = letter;
    f.letter = letter;
    for (const [field, inp, what] of [['minParam', I.min, 'travel min'], ['maxParam', I.max, 'travel max'], ['homeParam', I.home, 'home']]) {
      this.param(f, doc, field, inp, I.kind, `Axis ${letter} ${what}`);
      doc.data.params[f[field]].kind = I.kind;
    }
    doc._paramCache = null;
  }

  afterAdd(f, doc) {
    const nm = `${f.letter} Axis`;
    if (!doc.features.some((x) => x !== f && x.name === nm)) f.name = nm;
  }

  // the origin axes stay shown while the dialog is open (the travel direction is often one of them)
  async start() { this.app.constructLayer.force(true); await super.start(); }
  cleanup() { this.app.constructLayer.force(false); super.cleanup(); this.app.constructLayer.rebuild(); }
}
