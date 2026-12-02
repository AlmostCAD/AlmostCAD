// ASSEMBLE > Joint and As-Built Joint (#87). Joint: a joint origin snapped on each component - the centre
// of a face, the centre of a round edge, the middle or an end of an edge (the snap a click would take shows under the
// pointer) -, component 1 goes onto component 2 (ALIGNMENT: Angle, Offset X / Y / Z, Flip), then the MOTION: Rigid,
// Revolute, Slider, Cylindrical, Pin-Slot, Planar or Ball with its axes; JOINT MOTION LIMITS: each motion's place, its
// limits and its rest. Animate runs the motion in the preview. As-Built Joint: two components that stay where they are
// and one joint origin. Each motion's place is a parameter named after the joint (Rev1, Cylindrical1_Slide): the
// Sliders panel moves it, motion studies run it, a jointed part dragged in the canvas follows it (motion/values.js
// machineAxes). The kernel: kernel/features/joint.js; the math: kernel/joints.js.
import * as THREE from 'three';
import { FeatureCommand, inputError } from './feature.js';
import { jointDofs, JOINT_TYPES, JOINT_LABELS } from '../kernel/joints.js';
import { isValidParamName } from '../core/expr.js';

const SNAP_PICK = new Set(['face', 'edge']);
const XYZ = [{ value: 'X', label: 'X Axis' }, { value: 'Y', label: 'Y Axis' }, { value: 'Z', label: 'Z Axis' }];
/** A new joint's name by its motion. */
export const JOINT_BASE = { rigid: 'Rigid', revolute: 'Rev', slider: 'Slider', cylindrical: 'Cylindrical', pinslot: 'PinSlot', planar: 'Planar', ball: 'Ball' };
/** The axis lists each motion shows: Revolute Rotate; Slider Slide; Cylindrical one axis; Pin-Slot both. */
const CHOICES = { revolute: ['rotate'], slider: ['slide'], cylindrical: ['axis'], pinslot: ['rotate', 'slide'], planar: ['normal'], ball: ['pitch', 'yaw'] };
const SLOTS = 3;   // a ball and a planar joint have three motions
const WHAT = { face: 'Centre of a face', center: 'Centre of a round edge', mid: 'Middle of an edge', end: 'End of an edge' };

/** The parameter a motion's place is kept in: the joint's own name, or its name and the motion's (several). */
export function dofParamName(jointName, d, many) {
  const base = String(jointName || 'Joint').replace(/[^A-Za-z0-9_]/g, '') || 'Joint';
  const name = many ? `${base}_${d.label.replace(/[^A-Za-z0-9]/g, '')}` : base;
  return /^[A-Za-z_]/.test(name) ? name : `J${name}`;
}

export class JointCmd extends FeatureCommand {
  constructor(app, def, editing = null) {
    super(app, def, editing);
    // a new joint is named by the motion picked when OK is pressed (Rev1, Slider1): this run's own def
    Object.defineProperty(this.def, 'baseName', { get: () => JOINT_BASE[this.type?.value] || 'Rigid', configurable: true, enumerable: true });
  }

  get asBuilt() { return !!(this.def.asBuilt || this.editing?.asBuilt); }

  async build(d, f) {
    const app = this.app;
    const ex = (field, fallback) => this.exprOf(f, field, fallback);
    const snapText = (items) => {
      const it = items[0];
      if (!it) return '';
      return `${it.what || 'Finding the joint origin…'} · ${it.compName}`;
    };
    if (!this.asBuilt) {
      d.group('COMPONENT 1');
      this.o1 = d.selection('o1', 'Snap', { filter: SNAP_PICK, prompt: 'Select a joint origin on the component that moves: a face, an edge or a corner', describe: snapText });
      d.endGroup();
      d.group('COMPONENT 2');
      this.o2 = d.selection('o2', 'Snap', { filter: SNAP_PICK, prompt: 'Select a joint origin on the component it goes on', describe: snapText });
      d.endGroup();
      d.group('ALIGNMENT');
      this.angle = d.value('angle', 'Angle', { kind: 'angle', expr: ex('angleParam', '0 deg') });
      this.ox = d.value('ox', 'Offset X', { kind: 'length', expr: ex('oxParam', '0 in') });
      this.oy = d.value('oy', 'Offset Y', { kind: 'length', expr: ex('oyParam', '0 in') });
      this.oz = d.value('oz', 'Offset Z', { kind: 'length', expr: ex('ozParam', '0 in') });
      this.flip = d.check('flip', 'Flip', !!f?.flip);
      d.endGroup();
    } else {
      d.group('COMPONENTS');
      this.comps = d.selection('comps', 'Components', {
        filter: new Set(['body', 'face']), multi: true, min: 2, prompt: 'Select the two components: the one that moves with the joint, then the one it is joined to',
        describe: (items) => items.map((it) => it.compName || 'Top level').join(' · '),
      });
      d.endGroup();
      d.group('POSITION');
      this.o2 = d.selection('o2', 'Snap', { filter: SNAP_PICK, prompt: 'Select the joint origin: a face, an edge or a corner', describe: snapText });
      d.endGroup();
    }
    d.group('MOTION');
    this.type = d.dropdown('type', 'Type', JOINT_TYPES.map((t) => ({ value: t, label: JOINT_LABELS[t] })), f?.motion || 'rigid');
    const ch = f?.choices || {};
    this.ch = {
      rotate: d.dropdown('rotate', 'Rotate', XYZ, ch.rotate || 'Z'),
      slide: d.dropdown('slide', 'Slide', XYZ, ch.slide || (f?.motion === 'pinslot' ? 'X' : 'Z')),
      axis: d.dropdown('axis', 'Axis', XYZ, ch.axis || 'Z'),
      normal: d.dropdown('normal', 'Normal', XYZ, ch.normal || 'Z'),
      pitch: d.dropdown('pitch', 'Pitch', XYZ, ch.pitch || 'X'),
      yaw: d.dropdown('yaw', 'Yaw', XYZ, ch.yaw || 'Z'),
    };
    this.animBtn = d.button('Animate', () => this.toggleAnimate(), { icon: 'tl-play' });
    this.animBtn.title = 'Run the joint\'s motion in the preview (click again to stop)';
    d.endGroup();
    this.limitsGroup = d.group('JOINT MOTION LIMITS');
    this.which = d.dropdown('which', 'Motion', [{ value: '0', label: 'Rotation' }], '0');
    // three slots (a ball and a planar joint have three motions), each with a length and an angle row: the joint's
    // motion shows the right ones
    const old = f?.dofs || [];
    this.slots = [];
    for (let k = 0; k < SLOTS; k++) {
      const o = old[k] || {};
      const rot = o.kind === 'rotary';
      const e = (name, dflt) => { const p = name && app.doc.param(name); return p ? p.expr : dflt; };
      const lin = (name, dflt) => (o.kind && !rot ? e(name, dflt) : dflt);
      const ang = (name, dflt) => (rot ? e(name, dflt) : dflt);
      this.slots.push({
        posL: d.value(`p${k}`, 'Distance', { kind: 'length', expr: lin(o.param, '0 in') }),
        posA: d.value(`pa${k}`, 'Rotation', { kind: 'angle', expr: ang(o.param, '0 deg') }),
        lim: d.check(`lim${k}`, 'Limits', !!(o.minParam || o.maxParam)),
        minL: d.value(`mn${k}`, 'Minimum', { kind: 'length', expr: lin(o.minParam, '-12 in') }),
        maxL: d.value(`mx${k}`, 'Maximum', { kind: 'length', expr: lin(o.maxParam, '12 in') }),
        minA: d.value(`mna${k}`, 'Minimum', { kind: 'angle', expr: ang(o.minParam, '-180 deg') }),
        maxA: d.value(`mxa${k}`, 'Maximum', { kind: 'angle', expr: ang(o.maxParam, '180 deg') }),
        restL: d.value(`r${k}`, 'Rest', { kind: 'length', expr: lin(o.homeParam, '0 in') }),
        restA: d.value(`ra${k}`, 'Rest', { kind: 'angle', expr: ang(o.homeParam, '0 deg') }),
      });
    }
    d.endGroup();
    if (f) await this.restore(f);
    d.onChange((id) => {
      if (id === 'type' || id === 'which' || Object.hasOwn(this.ch, id) || /^lim\d$/.test(id)) this.layout();
      if (id === 'o1' || id === 'o2' || id === 'comps') this.showPicked();
      // As-Built: the two components picked, the joint origin's box takes the next pick
      if (id === 'comps' && this.comps.items.length >= 2 && !this.o2.items.length && this.dlg.activeSel === this.comps) this.dlg.activateSelection(this.o2);
    });
    // the joint origins' marks keep their size on screen
    this.offs.push(app.vp.on('view', () => this.showPicked()));
    this.layout();
  }

  /** An edited joint's snaps and components back in their boxes (the snaps found again at the joint's step). */
  async restore(f) {
    const app = this.app;
    const item = async (snap, comp) => {
      if (snap?.kind === 'jorigin') return app.jointOriginItem?.(snap.id) || null; // 0.113.0 c114j
      if (!snap?.ref) return null;
      const it = { kind: 'snap', snap, what: WHAT[snap.at] || 'Joint origin', comp: comp || null, compName: comp ? app.compLabel(comp) : 'Top level', bodyId: snap.ref.body ?? null, key: `snap:saved:${JSON.stringify(snap)}` };
      try {
        const [r] = await app.kernel.call('resolveRefs', { index: this.index() - 1, refs: [snap.ref] });
        if (r) Object.assign(it, { bodyId: r.bodyId, sub: r.kind, i: r.i });
        // an As-Built joint's origin may be on either component: say which
        if (r && this.asBuilt) { const c = app.topCompOf(r.bodyId); Object.assign(it, { comp: c, compName: c ? app.compLabel(c) : 'Top level' }); }
        const fr = await app.kernel.call('jointFrames', { index: this.index(), joint: { id: f.id, name: f.name, o2: snap, asBuilt: true, motion: 'rigid', choices: {}, angle: 0, offset: [0, 0, 0], values: [], limits: [] } });
        it.frame = fr.F2;
      } catch { /* a lost snap: the preview says so */ }
      it.ready = Promise.resolve(it);
      return it;
    };
    if (this.o1 && f.o1) this.o1.set([await item(f.o1, f.comp1)].filter(Boolean));
    if (this.o2 && f.o2) this.o2.set([await item(f.o2, f.comp2)].filter(Boolean));
    if (this.comps) {
      const c = (id) => ({ kind: 'comp', comp: id || null, compName: id ? app.compLabel(id) : 'Top level', key: `comp:${id || 'top'}` });
      this.comps.set([c(f.comp1), c(f.comp2)]);
    }
    if (this.o2?.items.length) this.dlg.activateSelection(null);
  }

  // ------------------------------------------------------------------ the dialog's rows
  choices() {
    const out = {};
    for (const k of CHOICES[this.type.value] || []) out[k] = this.ch[k].value;
    return out;
  }
  dofs() { return jointDofs(this.type.value, this.choices()); }
  slotNow() { return Math.min(Number(this.which.value) || 0, Math.max(0, this.dofs().length - 1)); }

  layout() {
    const dlg = this.dlg;
    const want = new Set(CHOICES[this.type.value] || []);
    for (const k of Object.keys(this.ch)) dlg.show(k, want.has(k));
    const dofs = this.dofs();
    this.limitsGroup.show(dofs.length > 0);
    this.animBtn.parentElement.style.display = dofs.length ? '' : 'none';
    if (!dofs.length) this.stopAnimate();
    // the Motion list names this joint's motions
    const cur = this.slotNow();
    const opts = dofs.map((x, k) => ({ value: String(k), label: x.label }));
    this.which.options = opts;
    this.which.el.replaceChildren(...opts.map((o) => Object.assign(document.createElement('option'), { value: o.value, textContent: o.label })));
    this.which.value = String(cur);
    dlg.show('which', dofs.length > 1);
    this.slots.forEach((s, k) => {
      const dd = dofs[k];
      const on = !!dd && k === cur;
      const rot = dd?.kind === 'rotary';
      dlg.show(`p${k}`, on && !rot); dlg.show(`pa${k}`, on && rot);
      dlg.show(`lim${k}`, on);
      const lim = on && s.lim.value;
      dlg.show(`mn${k}`, lim && !rot); dlg.show(`mx${k}`, lim && !rot);
      dlg.show(`mna${k}`, lim && rot); dlg.show(`mxa${k}`, lim && rot);
      dlg.show(`r${k}`, on && !rot); dlg.show(`ra${k}`, on && rot);
    });
    dlg.refresh();
  }

  // ------------------------------------------------------------------ Animate
  toggleAnimate() { if (this.anim) this.stopAnimate(); else this.startAnimate(); }
  startAnimate() {
    if (!this.dofs().length || this.anim) return;
    const t0 = performance.now();
    this.anim = { t: 0, timer: setInterval(() => { if (!this.anim) return; this.anim.t = ((performance.now() - t0) / 4000) % 1; this.changed(); }, 80) };
    this.animBtn.classList.add('on');
  }
  stopAnimate() {
    if (!this.anim) return;
    clearInterval(this.anim.timer);
    this.anim = null;
    this.animBtn?.classList.remove('on');
    if (this.dlg && !this._closed) this.changed();
  }
  /** The shown motion's place while Animate runs: across its limits and back, else a whole turn / 2" each way. */
  animated(k, d, v, lim) {
    if (!this.anim || k !== this.slotNow()) return v;
    const t = this.anim.t;
    if (lim && Number.isFinite(lim.min) && Number.isFinite(lim.max) && lim.max > lim.min) return lim.min + (lim.max - lim.min) * (0.5 - 0.5 * Math.cos(2 * Math.PI * t));
    return d.kind === 'rotary' ? v + 360 * t : v + 2 * Math.sin(2 * Math.PI * t);
  }

  // ------------------------------------------------------------------ snaps
  /** The snap box taking picks (o1 / o2), or null. */
  snapBox() { const s = this.dlg?.activeSel; return s && (s === this.o1 || s === this.o2) ? s : null; }
  eye() { const v = new THREE.Vector3(); this.app.vp.nav.camera.getWorldDirection(v); return [v.x, v.y, v.z]; }

  /** The joint origin the kernel finds for a face / edge pick (exact, at the joint's step): { snap, frame, what }. */
  async findSnap(it) {
    return this.app.kernel.call('jointSnap', { index: this.index() - 1, bodyId: it.bodyId, kind: it.sub || it.kind, i: it.i, p: Array.isArray(it.p) ? it.p : null, eye: this.eye() });
  }

  hoverMoved(it) {
    if (!this.snapBox()) { if (this._markers?.hover) this.showMarker(null, 'hover'); return; }
    // the snap a click there would take, marked under the pointer (one kernel ask at a time; the latest wins)
    this._hoverIt = it && it.bodyId != null && SNAP_PICK.has(it.kind) ? it : null;
    if (!this._hoverIt) { this.showMarker(null, 'hover'); return; }
    if (!this._hoverBusy) this.hoverSnap();
  }
  async hoverSnap() {
    this._hoverBusy = true;
    try {
      while (this._hoverIt) {
        const it = this._hoverIt;
        this._hoverIt = null;
        let r = null;
        // (0.118.0 B7) a new geometry engine not yet holding the design: no hover marker until it does (nothing said)
        if (!this.app.kernel.ready) { this.showMarker(null, 'hover'); return; }
        try { r = await this.findSnap(it); } catch { r = null; }
        if (this._closed || !this.snapBox()) { this.showMarker(null, 'hover'); return; }
        if (!this._hoverIt) this.showMarker(r?.frame || null, 'hover');
      }
    } finally { this._hoverBusy = false; }
  }

  hoverFor(sel, it) {
    if (sel === this.comps && it?.bodyId) {
      const c = this.app.topCompOf(it.bodyId);
      return c ? this.app.compBodies(c).map((id) => ({ kind: 'body', bodyId: id })) : null;
    }
    return super.hoverFor(sel, it);
  }
  takesComps(sel) { return sel === this.comps; }
  takesBodies(sel) { return sel === this.comps; }

  /**
   * A pick into a box. Snap boxes: a face or an edge becomes a joint origin, found by the kernel (the box says so when
   * it is found); component 1's must be on a component. Components (As-Built): a part picks its component.
   */
  acceptPick(sel0, it) {
    const app = this.app;
    // automation hands over a stand-in for the box (its items kept apart): the box is known by its id
    const sel = [this.o1, this.o2, this.comps].find((b) => b && (b === sel0 || b.id === sel0?.id)) || sel0;
    if (sel === this.o1 || sel === this.o2) {
      if (it.kind === 'snap' && it.snap) { it.ready ||= Promise.resolve(it); return true; }
      if (!SNAP_PICK.has(it.kind) || it.bodyId == null) return false;
      const comp = app.topCompOf(it.bodyId);
      if (sel === this.o1 && !comp) {
        if (!this._quietPick) this.dlg.message('Component 1 must be a component: right-click the part and use Create Components from Bodies first', 'error');
        return false;
      }
      const p = Array.isArray(it.p) ? it.p.slice() : null;
      const pick = { bodyId: it.bodyId, kind: it.kind, i: it.i, p };
      for (const k of Object.keys(it)) delete it[k];
      Object.assign(it, {
        kind: 'snap', sub: pick.kind, bodyId: pick.bodyId, i: pick.i, p, comp, compName: comp ? app.compLabel(comp) : 'Top level',
        key: `snap:${pick.bodyId}:${pick.kind}:${pick.i}:${p ? p.map((x) => x.toFixed(3)).join(',') : ''}`,
      });
      it.ready = this.findSnap(pick).then((r) => {
        if (!r) throw new Error('No joint origin there: pick a flat or round face, a round edge or a straight edge');
        Object.assign(it, { snap: r.snap, frame: r.frame, what: r.what });
        return it;
      }).catch((e) => { it.failed = e.message; return it; }).finally(() => {
        if (this._closed) return;
        for (const box of [this.o1, this.o2]) if (box?.items.includes(it)) { box.render(); this.dlg._changed(box.id); }
        if (it.failed) this.dlg.message(it.failed, 'error');
      });
      return true;
    }
    if (sel === this.comps) {
      const comp = it.kind === 'comp' ? it.comp : it.bodyId != null ? app.topCompOf(it.bodyId) : null;
      if (!comp && !this.comps.items.length) {
        if (!this._quietPick) this.dlg.message('The first component must be a component: right-click the part and use Create Components from Bodies first', 'error');
        return false;
      }
      for (const k of Object.keys(it)) delete it[k];
      Object.assign(it, { kind: 'comp', comp: comp || null, compName: comp ? app.compLabel(comp) : 'Top level', key: `comp:${comp || 'top'}` });
      return true;
    }
    return true;
  }

  click(info) {
    // 0.113.0 c114j: a Joint Origin's mark under the pointer is a snap of its own
    const jo = this.snapBox() && this.app.jointOriginAt?.(info);
    if (jo && this.snapBox() === this.o1 && !jo.comp) { this.dlg.message('Component 1 must be a component: that joint origin is on the top level', 'error'); return true; }
    if (jo && this.acceptPick(this.snapBox(), jo)) { this.dlg.pickItem(jo); return true; }
    const r = super.click(info);
    // As-Built: two components, the last two picked
    if (this.comps && this.comps.items.length > 2) this.comps.set(this.comps.items.slice(-2));
    return r;
  }

  /** What lights up: the snaps' faces and edges, the picked components' bodies. */
  syncSelectionDisplay() {
    const items = [];
    for (const inp of this.dlg.inputs.values()) {
      if (inp.type !== 'selection') continue;
      for (const it of inp.items) {
        if (it.kind === 'snap') { if (it.bodyId != null && it.sub && it.i != null) items.push({ kind: it.sub, bodyId: it.bodyId, i: it.i }); } else if (it.kind === 'comp') { if (it.comp) items.push({ kind: 'comp', comp: it.comp, key: it.key }); } else items.push(it);
      }
    }
    this.app.setSelection(items);
    this.showPicked();
  }

  /**
   * The joint origins picked: a small X / Y / Z mark each, its size kept on screen. Component 1's shows only until
   * component 2's is picked (then component 1 sits on it in the preview).
   */
  showPicked() {
    if (!this.dlg || this._closed) return;
    const f1 = this.o1?.items[0]?.frame || null, f2 = this.o2?.items[0]?.frame || null;
    this.showMarker(f2 ? null : f1, 'o1');
    this.showMarker(f2, 'o2');
  }
  showMarker(frame, slot) {
    if (this._closed) frame = null;   // a kernel answer after the dialog closed draws nothing
    const vp = this.app.vp;
    this._markers ||= {};
    const old = this._markers[slot];
    if (old) for (const o of old) { vp.groups.overlay.remove(o); vp.disposeObject(o); }
    delete this._markers[slot];
    if (frame) {
      const o = frame.o;
      const size = 34 * vp.nav.worldPerPixel(new THREE.Vector3(...o));
      const seg = (d, color) => vp.fatLines([...o, o[0] + d[0] * size, o[1] + d[1] * size, o[2] + d[2] * size], color, slot === 'hover' ? 2 : 3, { depthTest: false, renderOrder: 999 });
      const objs = [seg(frame.x, 0xd9483b), seg(frame.y, 0x3aa655), seg(frame.z, 0x2f8fd8)];
      for (const ob of objs) vp.groups.overlay.add(ob);
      this._markers[slot] = objs;
    }
    vp.requestRender();
  }
  clearMarkers() { for (const k of Object.keys(this._markers || {})) this.showMarker(null, k); }

  comp1() { return this.asBuilt ? (this.comps.items[0]?.comp || null) : (this.o1?.items[0]?.comp || null); }
  comp2() { return this.asBuilt ? (this.comps.items[1]?.comp ?? null) : (this.o2?.items[0]?.comp ?? null); }

  /** Why OK cannot be pressed (the dialog's message): a grounded component 1, both snaps on one component. */
  problem() {
    const app = this.app;
    const c1 = this.comp1();
    if (!c1) return null;
    const g = app.groundedIn([c1]);
    if (g) return `${app.compLabel(g)} is grounded: a joint moves Component 1, so unground it first (or pick the components the other way round)`;
    const c2 = this.comp2();
    if (c2 && app.compSubtree(c1).has(c2)) return 'The two joint origins are on the same component: pick the second one on another component';
    for (const box of [this.o1, this.o2]) { const it = box?.items[0]; if (it?.failed) return it.failed; }
    return null;
  }

  // ------------------------------------------------------------------ the feature
  docForm() {
    const s2 = this.o2?.items[0];
    if (!this.comp1() || !s2?.snap) return null;
    if (!this.asBuilt && !this.o1?.items[0]?.snap) return null;
    const why = this.problem();
    if (why) throw inputError(why);
    return {
      id: this.editing?.id || '__preview', type: 'joint', name: this.editing?.name || 'Joint',
      comp1: this.comp1(), comp2: this.comp2() || null, o1: this.asBuilt ? null : this.o1.items[0].snap, o2: s2.snap,
      motion: this.type.value, choices: this.choices(), flip: !!this.flip?.value, asBuilt: this.asBuilt,
      // an edited As-Built joint keeps the pose it was made with (a new one is made where the parts stand: none)
      rel: this.asBuilt && this.editing && this.editing.comp1 === this.comp1() && (this.editing.comp2 || null) === (this.comp2() || null) ? this.editing.rel || null : null,
      angleParam: this.angle ? this.angle.value : 0, oxParam: this.ox ? this.ox.value : 0, oyParam: this.oy ? this.oy.value : 0, ozParam: this.oz ? this.oz.value : 0,
      dofs: this.dofs().map((d, k) => {
        const s = this.slots[k], rot = d.kind === 'rotary';
        const lim = s.lim.value ? { min: (rot ? s.minA : s.minL).value, max: (rot ? s.maxA : s.maxL).value } : null;
        return { key: d.key, kind: d.kind, label: d.label, param: this.animated(k, d, (rot ? s.posA : s.posL).value, lim), minParam: lim ? lim.min : null, maxParam: lim ? lim.max : null };
      }),
    };
  }

  async fill(f, doc, editing) {
    // the joint origins the kernel is still finding (a pick a moment ago, automation's picks)
    for (const box of [this.o1, this.o2]) for (const it of box?.items || []) await it.ready;
    const c1 = this.comp1();
    if (!c1) throw inputError(this.asBuilt ? 'Select the two components' : 'Select the joint origin on component 1');
    const why = this.problem();
    if (why) throw inputError(why);
    const s1 = this.o1?.items[0], s2 = this.o2?.items[0];
    if (!s2?.snap || (!this.asBuilt && !s1?.snap)) throw inputError('Select both joint origins');
    f.o1 = this.asBuilt ? null : clean(s1.snap);
    f.o2 = clean(s2.snap);
    // As-Built: component 1 keeps where it stands against component 2 now, wherever a joint before this one moves
    // component 2 later (kept on an edit unless the components changed)
    if (this.asBuilt && (!editing || !f.rel || f.comp1 !== c1 || (f.comp2 || null) !== (this.comp2() || null))) {
      f.rel = await this.app.kernel.call('jointRel', { index: this.index() - 1, comp1: c1, comp2: this.comp2() || null });
    }
    f.comp1 = c1;
    f.comp2 = this.comp2() || null;
    f.motion = this.type.value;
    f.choices = this.choices();
    f.flip = !!this.flip?.value;
    f.asBuilt = this.asBuilt;
    if (!this.asBuilt) {
      this.param(f, doc, 'angleParam', this.angle, 'angle', `${f.name} angle`);
      this.param(f, doc, 'oxParam', this.ox, 'length', `${f.name} offset X`);
      this.param(f, doc, 'oyParam', this.oy, 'length', `${f.name} offset Y`);
      this.param(f, doc, 'ozParam', this.oz, 'length', `${f.name} offset Z`);
    }
    // each motion: its place in a parameter named after the joint (what the Sliders panel moves), its limits (when on)
    // and its rest as model parameters
    const dofs = this.dofs();
    const old = f.dofs || [];
    const many = dofs.length > 1;
    const next = [];
    dofs.forEach((d, k) => {
      const s = this.slots[k], rot = d.kind === 'rotary', kind = rot ? 'angle' : 'length';
      const prev = old.find((o) => o.key === d.key && o.kind === d.kind) || null;
      const want = dofParamName(f.name, d, many);
      let name = prev?.param && doc.param(prev.param) ? prev.param : null;
      if (name && name !== want && !doc.param(want) && isValidParamName(want)) { doc.renameParam(name, want); name = want; }
      if (!name) {
        name = want;
        for (let n = 2; doc.param(name) || !isValidParamName(name); n++) name = `${want}_${n}`;
        doc.data.params[name] = { expr: '0', kind, owner: f.id, comment: '', user: false };
      }
      Object.assign(doc.data.params[name], { expr: (rot ? s.posA : s.posL).expr, kind, owner: f.id, comment: `${f.name} ${d.label.toLowerCase()}`, user: false });
      const e = { key: d.key, kind: d.kind, label: d.label, param: name };
      const keep = (field, inp, what) => {
        if (prev?.[field] && doc.param(prev[field])) { doc.setParamExpr(prev[field], inp.expr); e[field] = prev[field]; } else e[field] = doc.newParam(inp.expr, kind, f.id, `${f.name} ${d.label.toLowerCase()} ${what}`);
        doc.param(e[field]).kind = kind;
      };
      if (s.lim.value) { keep('minParam', rot ? s.minA : s.minL, 'minimum'); keep('maxParam', rot ? s.maxA : s.maxL, 'maximum'); } else for (const fld of ['minParam', 'maxParam']) if (prev?.[fld]) doc.deleteParam(prev[fld]);
      keep('homeParam', rot ? s.restA : s.restL, 'rest');
      next.push(e);
    });
    // the parameters of motions this joint no longer has go (a Revolute made Rigid)
    for (const o of old) if (!next.some((n) => n.key === o.key && n.kind === o.kind)) for (const fld of ['param', 'minParam', 'maxParam', 'homeParam']) if (o[fld]) doc.deleteParam(o[fld]);
    f.dofs = next;
    doc._paramCache = null;
  }

  cleanup() {
    this._closed = true;
    this.stopAnimate();
    this.clearMarkers();
    super.cleanup();
  }
}

/** A snap as the joint keeps it (what the kernel reads back). */
function clean(snap) {
  if (snap?.kind === 'jorigin') return { kind: 'jorigin', id: snap.id }; // 0.113.0 c114j: a Joint Origin of its own
  const out = { kind: 'snap', at: snap.at, ref: snap.ref };
  if (snap.end) out.end = snap.end;
  if (snap.zHint) out.zHint = snap.zHint.slice(0, 3);
  return out;
}

export const cleanSnap = clean; // 0.113.0 c114j: Joint Origin keeps its snap the same way
