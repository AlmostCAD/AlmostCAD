// ASSEMBLE > Drive Joints (#87): pick a joint, type where its motions go (Rotation, Slide ...); OK moves it
// there eased, as one undo step, each motion held inside its limits. The joint comes from the timeline when one is
// picked there. The places are the joint's parameters (the Sliders panel's JOINTS rows move the same ones), so a
// motion written as an expression of other parameters is not driven here (it follows them).
import { CommandDialog } from '../ui/dialog.js';
import { toast } from '../ui/dom.js';
import { machineAxes, axisRange, clamp } from '../motion/values.js';

export class DriveJointsCmd {
  constructor(app) {
    this.app = app;
    this.id = 'joint.drive';
    this.def = { id: 'joint.drive', label: 'Drive Joints', icon: 'drive-joints' };
    this.hint = '';
  }

  /** The active joints that move (a rigid joint has nothing to drive). */
  joints() {
    const ids = new Set(machineAxes(this.app.doc).filter((a) => a.joint && a.active).map((a) => a.feature.id));
    return this.app.doc.features.filter((f) => ids.has(f.id));
  }

  start(args = {}) {
    const app = this.app;
    const list = this.joints();
    if (!list.length) { toast('No joint that moves yet: make one with Joint (ASSEMBLE) and a motion such as Revolute or Slider', 'info', 5000); return; }
    const picked = [...(app.timeline?.selected || [])].find((id) => list.some((f) => f.id === id));
    const want = args.joint ? list.find((f) => f.id === args.joint || f.name === args.joint)?.id : picked;
    this.dlg = new CommandDialog(app, { title: 'DRIVE JOINTS', icon: 'drive-joints', onOK: () => this.drive(), onCancel: () => this.cleanup() });
    const d = this.dlg;
    this.joint = d.dropdown('joint', 'Joint', list.map((f) => ({ value: f.id, label: f.name })), want || list[list.length - 1].id);
    // a box per motion (three at most: a ball's pitch, yaw and roll), named and shown for the joint picked
    this.boxes = [0, 1, 2].map((k) => ({ len: d.value(`v${k}`, 'Distance', { kind: 'length', expr: '0 in' }), ang: d.value(`a${k}`, 'Rotation', { kind: 'angle', expr: '0 deg' }) }));
    d.onChange((id) => { if (id === 'joint') this.fillBoxes(); });
    app.setCommand(this);
    this.fillBoxes();
  }

  /** The picked joint's motions: their names, kinds and where they stand. */
  motions() { return machineAxes(this.app.doc).filter((a) => a.joint && a.feature.id === this.joint.value); }

  fillBoxes() {
    const d = this.dlg;
    const ms = this.motions();
    this.boxes.forEach((b, k) => {
      const m = ms[k];
      const rot = m?.kind === 'rotary';
      d.show(`v${k}`, !!m && !rot);
      d.show(`a${k}`, !!m && rot);
      if (!m) return;
      const box = rot ? b.ang : b.len;
      box.row.querySelector(':scope > label').textContent = m.label;
      box.row.querySelector(':scope > label').title = m.label;
      box.label = m.label;
      box.expr = this.app.doc.param(m.param)?.expr ?? (rot ? '0 deg' : '0 in');
      box.el.disabled = m.driven;
      box.el.title = m.driven ? `${m.param} = ${m.expr}: it follows other parameters (change those instead)` : '';
    });
    d.refresh();
  }

  /** OK: every motion of the joint eased to its box's value, held inside its limits (one undo step). */
  async drive() {
    const app = this.app;
    const name = app.doc.feature(this.joint.value)?.name || 'Joint';
    const targets = {};
    const held = [];
    this.motions().forEach((m, k) => {
      if (m.driven) return;
      const box = m.kind === 'rotary' ? this.boxes[k].ang : this.boxes[k].len;
      if (!Number.isFinite(box.value)) return;
      const lim = axisRange(m);
      const hasLim = Number.isFinite(m.min) && Number.isFinite(m.max) && m.max > m.min;
      const v = hasLim ? clamp(box.value, lim.min, lim.max) : box.value;
      if (Math.abs(v - box.value) > 1e-9) held.push(`${m.label} stops at its limit (${m.kind === 'rotary' ? app.fmtAng(v) : app.fmtLen(v)})`);
      targets[m.param] = v;
    });
    this.cleanup();
    await app.live.glide(targets, `Drive ${name}`);
    if (held.length) toast(`${name}: ${held.join('; ')}`, 'warn', 5000);
    return true;
  }

  cleanup() {
    if (this.app.command === this) this.app.endCommand();
    const d = this.dlg;
    this.dlg = null;
    d?.close();
  }
  cancel() { this.cleanup(); }
}
