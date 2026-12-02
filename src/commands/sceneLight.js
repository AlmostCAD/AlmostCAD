// SCENE LIGHT (RENDER > SETUP > Scene Light; Point / Spot / Area / Directional Light in the SETUP menu): a light placed in
// the scene, dragged into place with its handle (the arrows and squares move it, the small ball moves where it shines),
// its colour or colour temperature, how bright, on or off; a spot's cone and falloff, an area light's rectangle. The
// light shows as it is edited (no undo step) and goes in as one step on OK. A light is the scene's, not the model's:
// it is listed under Lights in the browser (double-click edits it), never on the timeline.
import { FeatureCommand, inputError } from './feature.js';
import { TriadManip } from '../view/manipulators.js';
import { h } from '../ui/dom.js';
import { LIGHT_KINDS, kindLabel, intensityUnit, aims, newLight, cleanLight, nextLightName, kelvinToHex, LIGHT_DEFAULTS } from '../render/lights.js';
import DEF from '../render/data/render-defaults.json' with { type: 'json' };

const LEN_STEP = 1 / 16;
const snap = (v, step) => (step ? Math.round(v / step) * step : v);

export class SceneLightCmd extends FeatureCommand {
  /** opts.kind: the type a menu entry starts with; opts.edit: the id of the light to edit. */
  constructor(app, def, { kind = null, edit = null } = {}) {
    super(app, def, null);
    this.startKind = LIGHT_KINDS.includes(kind) ? kind : 'point';
    this.lightId = edit;
    this.orig = edit ? app.lights.get(edit) : null;
  }

  get title() { return this.orig ? `EDIT ${this.orig.name}`.toUpperCase() : 'SCENE LIGHT'; }

  async build(d) {
    const app = this.app;
    const L = this.orig || this.startLight();
    this.light = L;
    const fmt = (v) => app.fmtLen(v);
    this.kind = d.dropdown('kind', 'Type', LIGHT_KINDS.map((k) => ({ value: k, label: kindLabel(k) })), L.kind);
    this.name = d.text('name', 'Name', L.name);
    // a new light's name follows its Type until one is typed
    this.autoName = this.orig ? null : L.name;
    this.x = d.value('x', 'X', { kind: 'length', expr: fmt(L.at[0]) });
    this.y = d.value('y', 'Y', { kind: 'length', expr: fmt(L.at[1]) });
    this.z = d.value('z', 'Z', { kind: 'length', expr: fmt(L.at[2]) });
    // where it shines: a pick on the model, or the three boxes (and the small ball of the handle)
    this.shine = d.selection('shineAt', 'Shine At', { filter: new Set(['face', 'vertex', 'edge']), min: 0, prompt: 'Select where it shines (optional)', describe: () => 'Picked point' });
    this.ax = d.value('aimX', 'Aim X', { kind: 'length', expr: fmt(L.aim[0]) });
    this.ay = d.value('aimY', 'Aim Y', { kind: 'length', expr: fmt(L.aim[1]) });
    this.az = d.value('aimZ', 'Aim Z', { kind: 'length', expr: fmt(L.aim[2]) });
    this.mode = d.seg('colorMode', 'Color By', [{ value: 'color', label: 'Color' }, { value: 'kelvin', label: 'Temperature' }], L.colorMode);
    // the colour: the system's colour picker in a row (as the appearance editor's colour)
    const picker = h('input', { type: 'color', class: 'inp', value: L.color, 'aria-label': 'Color' });
    picker.addEventListener('input', () => d._changed('color'));
    const colorRow = d.custom(picker, 'Color');
    const colorInp = {
      id: 'color', type: 'color', el: picker, row: colorRow, label: 'Color', valid: () => true,
      get value() { return picker.value; },
      apply: (v) => {
        const s = String(v ?? '').trim().toLowerCase();
        if (!/^#[0-9a-f]{6}$/.test(s)) throw inputError(`Color: "${v}" is not a colour ("#rrggbb")`);
        picker.value = s; d._changed('color');
      },
    };
    d._add(colorInp);
    this.color = colorInp;
    this.kelvin = d.value('kelvin', 'Temperature (K)', { kind: 'scalar', expr: String(L.kelvin) });
    this.intensity = d.value('intensity', `Intensity (${intensityUnit(L.kind)})`, { kind: 'scalar', expr: String(Math.round(L.intensity)) });
    this.angle = d.value('angle', 'Cone Angle', { kind: 'angle', expr: `${L.angle} deg` });
    this.falloff = d.value('falloff', 'Falloff', { kind: 'scalar', expr: String(L.falloff) });
    this.width = d.value('width', 'Width', { kind: 'length', expr: fmt(L.width) });
    this.height = d.value('height', 'Height', { kind: 'length', expr: fmt(L.height) });
    this.on = d.check('on', 'On', L.on);
    this.note = d.info('');
    d.onChange((id) => {
      if (id === 'name') this.autoName = null;
      if (id === 'kind' && this.autoName && this.name.value === this.autoName) {
        this.autoName = nextLightName(app.lights.list(), this.kind.value);
        this.name.value = this.autoName;
      }
      if (id === 'kind') this.layout();
      if (id === 'colorMode') this.layout();
      if (id === 'shineAt' && this.shine.items[0]) this.shineAtPick(this.shine.items[0]);
    });
    this.layout();
  }

  /** The hint pill: Shine At's prompt while it shows, else how to place the light. */
  get hint() {
    return this.kind && aims(this.kind.value) ? this.dlg?.activeSel?.prompt : 'Drag the handle to place the light, or type X, Y and Z';
  }
  set hint(v) { this._hint = v; }

  /** A new light: above the middle of what is shown, shining down on it. */
  startLight() {
    const app = this.app;
    const box = app.vp.contentBox(false);
    let at = [0, 0, 48], aim = [0, 0, 0];
    if (!box.isEmpty()) {
      const c = box.getCenter(new (box.min.constructor)());
      const r = Math.max(6, box.getSize(new (box.min.constructor)()).length() / 2);
      aim = [c.x, c.y, c.z];
      at = this.startKind === 'point' ? [c.x, c.y - r * 0.6, box.max.z + r * 0.8] : [c.x - r * 0.7, c.y - r * 0.9, box.max.z + r * 1.2];
    }
    const L = newLight(this.startKind, { at: at.map((v) => Math.round(v * 16) / 16), aim: aim.map((v) => Math.round(v * 16) / 16) });
    return { ...L, id: 'new', name: nextLightName(app.lights.list(), this.startKind) };
  }

  layout() {
    const k = this.kind.value;
    const d = this.dlg;
    for (const id of ['shineAt', 'aimX', 'aimY', 'aimZ']) d.show(id, aims(k));
    d.show('angle', k === 'spot');
    d.show('falloff', k === 'spot');
    d.show('width', k === 'area');
    d.show('height', k === 'area');
    const byK = this.mode.value === 'kelvin';
    d.show('color', !byK);
    d.show('kelvin', byK);
    const lab = this.intensity.row.querySelector('label');
    lab.textContent = `Intensity (${intensityUnit(k)})`;
    lab.title = lab.textContent;
    this.intensity.label = lab.textContent;
    this.note.textContent = k === 'directional'
      ? 'A directional light shines one way across the whole scene, as the sun does: only its direction counts. Intensity in lux (the scene\'s environment at its default is 1000 lx).'
      : `Intensity in lumens, as a lamp's box says (a shop LED fixture is about 5000 lm). Drag the handle to move it${aims(k) ? '; the small ball is where it shines' : ''}.`;
    d.refresh();
  }

  /** Shine At: the picked point (a face where it was clicked, a corner, an edge's middle) becomes the aim. */
  shineAtPick(it) {
    const p = Array.isArray(it.p) ? it.p : null;
    if (!p) return;
    const f = (v) => this.app.fmtLen(v);
    this.ax.setExpr(f(p[0])); this.ay.setExpr(f(p[1])); this.az.setExpr(f(p[2]));
  }

  /** The light the dialog shows (null while a box is wrong). */
  current() {
    const vals = [this.x, this.y, this.z, this.ax, this.ay, this.az, this.kelvin, this.intensity, this.angle, this.falloff, this.width, this.height];
    if (vals.some((v) => !v.ok && v.row.style.display !== 'none')) return null;
    const k = this.kind.value;
    return cleanLight({
      ...this.light, kind: k, name: this.name.value.trim() || this.light.name,
      at: [this.x.value, this.y.value, this.z.value], aim: [this.ax.value, this.ay.value, this.az.value],
      colorMode: this.mode.value, color: this.color.value, kelvin: this.kelvin.value,
      intensity: this.intensity.value, angle: this.angle.value, falloff: this.falloff.value,
      width: this.width.value, height: this.height.value, on: this.on.value,
    });
  }

  /** What makes OK impossible: a value out of its range, in words. */
  problem() {
    const k = this.kind?.value;
    if (!k) return null;
    const range = LIGHT_DEFAULTS[k].range;
    if (this.intensity.ok && (this.intensity.value < range[0] || this.intensity.value > range[1])) return `Intensity: ${range[0]} to ${range[1]} ${intensityUnit(k)}`;
    if (this.mode.value === 'kelvin' && this.kelvin.ok && (this.kelvin.value < DEF.kelvinRange[0] || this.kelvin.value > DEF.kelvinRange[1])) return `Temperature: ${DEF.kelvinRange[0]} to ${DEF.kelvinRange[1]} K`;
    if (k === 'spot' && this.angle.ok && (this.angle.value < DEF.spotAngleRange[0] || this.angle.value > DEF.spotAngleRange[1])) return `Cone Angle: ${DEF.spotAngleRange[0]}° to ${DEF.spotAngleRange[1]}°`;
    if (k === 'spot' && this.falloff.ok && (this.falloff.value < 0 || this.falloff.value > 1)) return 'Falloff: 0 (a hard edge) to 1 (fades across the whole cone)';
    if (k === 'area') for (const [inp, w] of [[this.width, 'Width'], [this.height, 'Height']]) if (inp.ok && (inp.value < DEF.areaSideRange[0] || inp.value > DEF.areaSideRange[1])) return `${w}: ${this.app.fmtLen(DEF.areaSideRange[0])} to ${this.app.fmtLen(DEF.areaSideRange[1])}`;
    if (aims(k) && this.x.ok && this.ax.ok && Math.hypot(this.ax.value - this.x.value, this.ay.value - this.y.value, this.az.value - this.z.value) < 1e-6) return 'Aim: where it shines must be away from the light';
    const nm = this.name.value.trim();
    if (nm && this.app.lights.list().some((l) => l.name === nm && l.id !== this.lightId)) return `Name: "${nm}" names another light`;
    return null;
  }

  changed() {
    if (!this.dlg) return;
    const p = this.problem();
    this.dlg.message(p || '', 'error');
    const L = this.current();
    this.app.lights.preview(L && !p ? { ...L, id: this.lightId || 'new' } : null);
    this.syncManips(L);
    this.dlg.refresh();
  }

  // ------------------------------------------------------------------ the handles
  syncManips(L) {
    if (!L) return;
    if (!this.move) {
      this.move = new TriadManip(this.app, {
        frame: { o: L.at, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, parts: { arrows: true, planes: true, rings: false, center: true },
        onStart: () => { this.drag0 = { at: [this.x.value, this.y.value, this.z.value] }; },
        onDrag: (hd, v, info) => this.dragAt(hd, v, info, 'at'),
        onEnd: () => { this.drag0 = null; },
      });
      this.manips.push(this.move);
    }
    this.move.set({ o: L.at, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
    const wantAim = aims(L.kind);
    if (wantAim && !this.aimManip) {
      this.aimManip = new TriadManip(this.app, {
        frame: { o: L.aim, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, parts: { arrows: false, planes: false, rings: false, center: true },
        onStart: () => { this.drag0 = { aim: [this.ax.value, this.ay.value, this.az.value] }; },
        onDrag: (hd, v, info) => this.dragAt(hd, v, info, 'aim'),
        onEnd: () => { this.drag0 = null; },
      });
      this.manips.push(this.aimManip);
    } else if (!wantAim && this.aimManip) {
      this.aimManip.dispose();
      this.manips = this.manips.filter((m) => m !== this.aimManip);
      this.aimManip = null;
    }
    this.aimManip?.set({ o: L.aim, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
  }

  /** A drag of a handle: the travel along X, Y, Z (1/16" steps, Shift free) into the boxes. */
  dragAt(hd, v, info, what) {
    const s = this.drag0;
    if (!s) return;
    const w = [0, 0, 0];
    if (hd.kind === 'axis') w[hd.axes[0]] = v[0];
    else if (hd.kind === 'plane') { w[hd.axes[0]] = v[0]; w[hd.axes[1]] = v[1]; }
    else for (let k = 0; k < 3; k++) w[k] = v[k];
    const step = info?.shift ? 0 : LEN_STEP;
    const base = what === 'at' ? s.at : s.aim;
    if (!base) return;
    const boxes = what === 'at' ? [this.x, this.y, this.z] : [this.ax, this.ay, this.az];
    boxes.forEach((b, k) => { if (w[k]) b.expr = this.app.fmtLen(snap(base[k] + w[k], step)); });
    this.changed();
  }

  // ------------------------------------------------------------------ OK / Cancel
  async commit() {
    const p = this.problem();
    if (p) throw inputError(p);
    const L = this.current();
    if (!L) throw inputError('A box holds something that is not a number: fix the box marked red');
    const app = this.app;
    this.app.lights.preview(null);
    if (this.lightId) app.lights.update(this.lightId, { ...L, id: this.lightId });
    else this.made = app.lights.add(L.kind, { ...L, id: undefined });
    this.cleanup();
  }

  async cancel() { this.app.lights.preview(null); this.cleanup(); }
  cleanup() { this.app.lights.preview(null); super.cleanup(); }
}

/** The colour a temperature shines (for the dialog's swatch and the tool's answer). */
export { kelvinToHex };
