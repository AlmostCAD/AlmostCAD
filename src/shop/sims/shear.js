// SHOP workspace: SHEAR — a blank squared off a sheet on the power shear. The sheet waits in front of the bed; the back
// gauge goes to the width of the strip to take off; the sheet slides in until it touches the stops; the hold-downs
// clamp it; the raked blade comes down (the cut runs along it from the low end, the cut line grows); the strip drops
// behind the blade and fades; blade and hold-downs go up. Then the sheet turns a quarter turn and a second cut squares
// the other size. What is left on the bed is the blank.
//   The blank: a design piece's first flat blank (its bounding size: "cut to 36-3/8 x 48"), else a sample blank.
//   The sheet it is cut from: the smallest standard sheet that holds the blank with a squaring strip on each cut, the
//   strip never wider than the back gauge reaches (a strip of the width the stops are set to).
import * as THREE from 'three';
import { h } from '../../ui/dom.js';
import { Sim, simMat } from './base.js';
import { infoRows, section, button, speedSeg, checkRows, hint, fill, runSection } from '../panel.js';
import { clock } from '../player.js';
import { pieceFlats } from '../pieces.js';
import { machinesOf, shearLimit, materialClass } from '../../fab/rules.js';
import { gaugeT } from '../../duct/catalog.js';

/**
 * What the display needs that is not the shop's: how far the generic model's back gauge goes behind the blade, the
 * least a squaring cut takes off, the standard sheet sizes a blank is cut from, the sample, and where the sheet waits.
 */
export const SHEAR = {
  reach: 24,
  minTrim: 0.5,
  sizes: [24, 30, 36, 48, 60, 72, 96, 120, 144],
  sample: { blank: [36, 48], gauge: 20, material: 'galvanized' },
  feedIn: 8,            // the sheet waits this far in front of the blade
  edge: 4,              // and this far in from the blade's left end (it rests on the support arm there)
  lift: 2,              // the sheet is lifted this much while it turns
};
const SEV = { ok: 'ok', info: 'info', warn: 'warn', error: 'error' };
const TURN = Math.PI / 2;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (x) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const lerp = (a, b, k) => a + (b - a) * k;

// ---------------------------------------------------------------- the plan (pure)
/** The smallest standard size that holds `size` with a squaring strip on it, the strip no wider than the gauge reaches. */
export function stockSize(size, { reach = SHEAR.reach, minTrim = SHEAR.minTrim, sizes = SHEAR.sizes } = {}) {
  const s = sizes.find((v) => v >= size + minTrim - 1e-9);
  if (s !== undefined && s - size <= reach + 1e-9) return s;
  return size + 2 * minTrim;            // no standard sheet comes close: it is cut to size from a bigger sheet or from coil
}

function planFor([a, b], opts) {
  const w = stockSize(a, opts), l = stockSize(b, opts);
  return {
    blank: { a, b },
    sheet: { w, l },
    // cut 1 takes the sheet's depth w (front to back) down to a: the gauge is the strip's width, the cut runs l along the blade;
    // cut 2 (the sheet turned a quarter turn) takes l down to b, the cut running a along the blade
    cuts: [
      { n: 1, gauge: w - a, along: l, from: w, keep: a },
      { n: 2, gauge: l - b, along: a, from: l, keep: b },
    ],
  };
}

/**
 * The two squaring cuts that make a blank (a x b), as the shear does them: the back gauge at the width of the strip
 * to take off, the sheet pushed to the stops, the blade cutting the strip off; then the sheet turned and the second
 * size done the same way. The size order is the one given unless the other order keeps the longest cut inside the blade.
 * blank: [first, second] inches. -> { blank: {a, b}, sheet: {w, l}, cuts: [{ n, gauge, along, from, keep }], swapped }
 */
export function shearPlan({ blank, blade = Infinity, reach = SHEAR.reach, minTrim = SHEAR.minTrim, sizes = SHEAR.sizes }) {
  const o = { reach, minTrim, sizes };
  const sz = blank.map((v) => Math.max(Number(v) || 0, 0.0625));
  const longest = (p) => Math.max(...p.cuts.map((c) => c.along));
  const p1 = planFor(sz, o), p2 = planFor([sz[1], sz[0]], o);
  if (longest(p1) <= blade + 1e-9 || longest(p1) <= longest(p2) + 1e-9) return { ...p1, swapped: false };
  return { ...p2, swapped: true };
}

// ---------------------------------------------------------------- the timeline and the pose at a time (pure)
/** How long each phase of a cut takes at 1x (seconds): about 4 s a cut. */
export const SHEAR_PHASES = { gauge: 0.55, turn: 1.1, feed: 0.55, clamp: 0.3, approach: 0.35, cut: 1.0, through: 0.15, drop: 0.5, release: 0.6, end: 0.7 };

/** The phases in order: { cut, ph, t0, t1 }, the total time and the Step marks (where each cut begins). */
export function shearTimeline() {
  const segs = [];
  let t = 0;
  const add = (cut, ph) => { segs.push({ cut, ph, t0: t, t1: t + SHEAR_PHASES[ph] }); t += SHEAR_PHASES[ph]; };
  for (const k of [1, 2]) {
    add(k, k === 1 ? 'gauge' : 'turn');
    for (const ph of ['feed', 'clamp', 'approach', 'cut', 'through', 'drop', 'release']) add(k, ph);
  }
  add(2, 'end');
  const start = (k) => segs.find((s) => s.cut === k).t0;
  return { segs, total: t, marks: [{ t: start(1), label: 'Cut 1' }, { t: start(2), label: 'Cut 2' }] };
}

/**
 * The part of the blade's stroke (0 open .. 1 down) in which the raked edge is cutting the sheet: it starts cutting
 * at the low end when that end is down to the sheet's top (fs) and has cut the whole blade length when the high end is
 * (fe). open / closed: the low end's height over the bed at the top / bottom of the stroke; rise: how much higher the
 * other end stands.
 */
export function bladeRange({ open, closed, rise, T }) {
  const span = open - closed;
  return { fs: (open - T) / span, fe: (open + rise - T) / span };
}

/**
 * Everything that moves, at time t (seconds): the back gauge (bgY), the hold-downs (0..1), the blade (0..1), the blade's
 * cut front (world x; the cut has reached that far), the sheet (work: its centre, turn about z, size, lift) and the two
 * strips (centre, size, turn, tilt about the blade line, opacity), the glowing cut line. World = the machine's own
 * coordinates, the blade line y = 0, the sheet's size su along its own x, sv along its own y.
 * geo: { L (blade), xl (the sheet's left edge), e0 (where its far edge waits), rest (the gauge at the start), open, closed, rise, T }
 */
export function shearAt(plan, tl, geo, t) {
  const { L, xl, e0, rest, T } = geo;
  const { fs, fe } = bladeRange(geo);
  const [c1, c2] = plan.cuts;
  const SL = plan.sheet.l, SW = plan.sheet.w, A = c1.keep;
  const g1 = c1.gauge, g2 = c2.gauge;
  const seg = (k, ph) => tl.segs.find((s) => s.cut === k && s.ph === ph);
  const pr = (k, ph) => { const s = seg(k, ph); return clamp((t - s.t0) / (s.t1 - s.t0)); };
  const stroke = (k) => {
    const pa = pr(k, 'approach'), pc = pr(k, 'cut'), pt = pr(k, 'through');
    return fs * (1 - (1 - pa) ** 2) + (fe - fs) * pc + (1 - fe) * pt * pt;       // the stroke before it lifts again
  };
  const lifted = (k) => 1 - ease(pr(k, 'release'));
  const holdOf = (k) => ease(pr(k, 'clamp')) * (1 - clamp((pr(k, 'release') - 0.4) / 0.6));
  const frontOf = (k) => -L / 2 + (L * (stroke(k) - fs)) / (fe - fs);
  const turnStart = seg(2, 'turn').t0;
  const out = {
    bgY: rest + (g1 - rest) * ease(pr(1, 'gauge')) + (g2 - g1) * ease(pr(2, 'turn')),
    hold: holdOf(1) + holdOf(2),
    blade: stroke(1) * lifted(1) + stroke(2) * lifted(2),
    cut: t < turnStart ? 1 : 2,
  };
  // cut 1: the whole sheet slides in (the strip at its far end), then it is cut at y = 0
  const e1 = lerp(e0, g1, ease(pr(1, 'feed')));
  const mid = xl + SL / 2;
  out.trims = [{ x: mid, y: e1 - g1 / 2, rot: 0, su: SL, sv: g1, tilt: TURN * (80 / 90) * ease(pr(1, 'drop')), op: 1 - ease(pr(1, 'drop')), on: true }, null];
  if (t < turnStart) {
    out.work = { x: mid, y: e1 - (SW + g1) / 2, rot: 0, su: SL, sv: SW - g1, lift: 0 };
    out.front = frontOf(1);
    out.line = { x0: xl, x1: Math.min(out.front, xl + SL), op: 1 - ease(pr(1, 'release')), on: out.front > xl };
  } else {
    // cut 2: the piece turns a quarter turn (lifted a little) and slides in again, its far end to the stops
    const pt = pr(2, 'turn'), th = TURN * ease(pt);
    const e2 = lerp(e0, g2, ease(pr(2, 'feed')));
    const cx = lerp(mid, xl + A / 2, ease(pt));
    const cy = lerp(-A / 2, e0 - SL / 2, ease(pt)) + (e2 - e0);
    const lift = SHEAR.lift * Math.sin(Math.PI * pt);
    const at = (u) => ({ x: cx + u * Math.cos(th), y: cy + u * Math.sin(th) });
    out.work = { ...at(-g2 / 2), rot: th, su: SL - g2, sv: A, lift };
    out.trims[1] = { ...at(SL / 2 - g2 / 2), rot: th, su: g2, sv: A, lift, tilt: TURN * (80 / 90) * ease(pr(2, 'drop')), op: 1 - ease(pr(2, 'drop')), on: true };
    out.front = frontOf(2);
    out.line = { x0: xl, x1: Math.min(out.front, xl + A), op: 1 - ease(pr(2, 'release')), on: out.front > xl };
  }
  return out;
}

/**
 * The checks of the cuts: the longest cut against the blade, the thickness against what the shear is rated for (mild
 * steel; stainless takes less) and where the back gauge is for each cut. fmt(v) writes a length, dec(v) a thickness,
 * label names the metal. rated: the shop's rated mild steel thickness, or null when it is not entered.
 * -> [{ key, sev, text, cut }]
 */
export function shearChecks({ plan, T, cls, blade, rated, label, fmt, dec }) {
  const out = [];
  const long = plan.cuts.reduce((a, c) => (c.along > a.along ? c : a), plan.cuts[0]);
  if (long.along > blade + 1e-9) out.push({ key: 'length', sev: 'error', cut: long.n, text: `Cut ${long.n} runs ${fmt(long.along)}: longer than the ${fmt(blade)} blade` });
  else out.push({ key: 'length', sev: 'ok', cut: long.n, text: `The longest cut is ${fmt(long.along)}: the blade is ${fmt(blade)}` });
  const what = `${label} (${dec(T)})`;
  if (!(rated > 0)) {
    out.push({ key: 'thickness', sev: 'info', cut: 1, text: `${what}: enter the thickness your shear cuts in Shop Machines to check it` });
  } else {
    const lim = shearLimit(rated, cls);
    if (T > lim.error + 1e-9) out.push({ key: 'thickness', sev: 'error', cut: 1, text: `${what} is thicker than this shear cuts: ${dec(lim.error)}` });
    else if (T > lim.warn + 1e-9) out.push({ key: 'thickness', sev: 'warn', cut: 1, text: `${what} is over the ${dec(lim.warn)} this shear is rated for it, close to its limit of ${dec(lim.error)}` });
    else out.push({ key: 'thickness', sev: 'ok', cut: 1, text: `${what}: this shear cuts up to ${dec(lim.warn)}` });
  }
  for (const c of plan.cuts) out.push({ key: `gauge${c.n}`, sev: 'info', cut: c.n, text: `Cut ${c.n}: back gauge at ${fmt(c.gauge)}, the sheet's ${fmt(c.from)} down to ${fmt(c.keep)}` });
  return out;
}

export class ShearSim extends Sim {
  static id = 'shear';
  static title = 'SHEAR';
  static types = ['shear'];
  static runLabel = 'Shear a Blank';
  static tip = 'Square a blank off a sheet on the shear: the back gauge sets each strip, the hold-downs clamp, the raked blade cuts and the strip drops behind.';
  static zoom = 0.62;
  static minW = 320;

  get flowSpeed() { return 4; }

  async start() {
    this.keepRest();
    this.note = '';
    const src = await this.source();
    if (this.dead) return false;               // closed while its blank was read
    this.load(src);
    return true;
  }

  /** The blank to square: { blank: [first, second], T, metal, material, name, from: 'piece' | 'sample' }. */
  async source() {
    const s = SHEAR.sample;
    const sample = () => ({ blank: [...s.blank], T: gaugeT(s.material, s.gauge), metal: `${s.gauge} ga ${s.material}`, material: s.material, name: 'Sample blank', from: 'sample' });
    const piece = this.opts.piece;
    if (!piece) return sample();
    const r = await pieceFlats(this.app, piece);
    const f = r.flats?.[0];
    if (!f || !(f.W > 0) || !(f.H > 0)) { this.note = `${r.note || `${piece.name} has no flat blank to cut`}. Showing a sample blank.`; return sample(); }
    this.note = r.note || '';
    return { blank: [f.W, f.H], T: f.T || piece.T || gaugeT(s.material, s.gauge), metal: piece.metal || `${s.gauge} ga ${s.material}`, material: piece.material || piece.metal || s.material, name: piece.name, from: 'piece' };
  }

  /** The blade's heights over the bed (top and bottom of its stroke), read off the machine, and where the sheet waits. */
  geometry() {
    const m = this.model, f = m.frames.blade, BZ = f.z;
    const low = (k) => { m.set({ blade: k }); return m.parts.blade.position.z - BZ - f.rise / 2; };
    const open = low(0), closed = low(1);
    m.set({ blade: this.rest?.blade ?? 0 });
    return { L: this.params.length, xl: -this.params.length / 2 + SHEAR.edge, e0: -SHEAR.feedIn, rest: this.rest?.bgY ?? 12, open, closed, rise: f.rise, T: this.src.T, BZ };
  }

  /** Plan the cuts, draw the sheet, check, and load the player. */
  load(src) {
    this.src = src;
    this.clearScene();
    this.plan = shearPlan({ blank: src.blank, blade: this.params.length });
    this.tl = shearTimeline();
    this.geo = this.geometry();
    this.frame();
    this.checks = this.makeChecks();
    this.buildScene();
    this.player.load({ duration: this.tl.total, marks: this.tl.marks, apply: (t) => this.show(t), label: 'Shear', speeds: [1, 4], speed: 1 });
    this.renderPanel();
    this.ws.renderBar();
  }

  /** The camera moved toward the work (the sheet waits at the blade's left end), so it is not left behind a panel in a narrow window. */
  frame() {
    const g = this.geo, nav = this.vp.nav;
    nav.target.lerp(this.toWorld([g.xl + Math.min(this.plan.sheet.l, 60) / 2, -10, g.BZ]), 0.6);
    nav.changed();
  }

  clearScene() {
    for (const o of [...this.objects]) this.remove(o);
    for (const l of [...this.labels]) l.remove();
    this.clearPins();
    this.tag = null;
  }

  buildScene() {
    const { T, BZ } = this.geo;
    const mat = simMat('stock', { metal: 0.6, rough: 0.4 });
    const unit = () => new THREE.BoxGeometry(1, 1, 1);
    const root = new THREE.Group();
    this.work = new THREE.Mesh(unit(), mat);
    root.add(this.work);
    // the strips drop about the blade line (y = 0, on the bed): a pivot each, and a material each so they can fade
    this.pivots = [0, 1].map(() => {
      const g = new THREE.Group();
      g.position.set(0, 0, BZ);
      const m = new THREE.Mesh(unit(), mat.clone());
      g.add(m);
      root.add(g);
      return { g, m };
    });
    this.cutLine = new THREE.Mesh(unit(), simMat('cutGlow', { glow: 1.8 }));
    this.spark = new THREE.Mesh(unit(), simMat('cutGlow', { glow: 2.4 }));      // where the blade is cutting now
    root.add(this.cutLine, this.spark);
    this.add(root);
    this.tag = this.label(['', ''], [this.geo.xl + 24, -20, BZ + T + 9], 'shop-step');
    this.tag.el.style.display = 'none';
  }

  /** A box of unit size put where a pose says: centre x, y, turned about z, sized su x sv x T, lifted. */
  put(mesh, p, z0) {
    mesh.position.set(p.x, p.y, z0 + (p.lift || 0));
    mesh.rotation.z = p.rot;
    mesh.scale.set(p.su, p.sv, this.geo.T);
  }

  /** The machine and the work at time t. */
  show(t) {
    const g = this.geo, T = g.T, BZ = g.BZ;
    const s = shearAt(this.plan, this.tl, g, t);
    this.state = s;
    this.model.set({ bgY: s.bgY, hold: s.hold, blade: s.blade });
    this.put(this.work, s.work, BZ + T / 2);
    s.trims.forEach((p, i) => {
      const { g: pivot, m } = this.pivots[i];
      m.visible = !!p && p.op > 0.01;
      if (!p) return;
      pivot.rotation.x = -p.tilt;
      this.put(m, p, T / 2);
      const drop = p.tilt > 0.02;                    // behind the blade and under its beams: seen through them as it falls
      m.material.depthTest = !drop;
      m.renderOrder = drop ? 8 : 0;
      m.material.transparent = drop || p.op < 0.999;
      m.material.opacity = p.op * (drop ? 0.7 : 1);
    });
    const l = s.line;
    this.cutLine.visible = l.on && l.op > 0.02;
    this.spark.visible = this.cutLine.visible && s.front < l.x0 + (this.plan.cuts[s.cut - 1].along);
    if (this.cutLine.visible) {
      this.cutLine.position.set((l.x0 + l.x1) / 2, 0, BZ + T + 0.9);
      this.cutLine.scale.set(Math.max(l.x1 - l.x0, 1e-3), 0.5 * l.op, 1.8);      // a bright edge standing on the cut
      this.spark.position.set(l.x1, 0, BZ + T + 1.2);
      this.spark.scale.set(2.4 * l.op, 2.4 * l.op, 2.6 * l.op);
    }
    this.showTag(s, t);
    this.syncPanel(t);
    this.vp.requestRender();
  }

  /** The name tag over the sheet: which cut, where the gauge is; at the end the blank. */
  showTag(s, t) {
    const tag = this.tag;
    if (!tag) return;
    const L = (v) => this.app.fmtLen(v);
    const end = this.tl.segs.find((x) => x.ph === 'end').t0;
    const { a, b } = this.plan.blank;
    tag.el.style.display = '';
    tag.el.firstChild.textContent = t >= end - 1e-6 ? 'Blank squared' : `Cut ${s.cut} of 2`;
    tag.el.lastChild.textContent = t >= end - 1e-6 ? `${L(a)} x ${L(b)}` : `back gauge ${L(s.bgY)}`;
    tag.set([s.work.x, s.work.y, this.geo.BZ + this.geo.T + 8 + (s.work.lift || 0)]);
  }

  /** The checks with where they happen (a spot on the machine and a time to play to). */
  makeChecks() {
    const L = (v) => this.app.fmtLen(v), dec = (v) => this.app.fmtDec(v, 4);
    const cls = materialClass(this.src.material);
    const rated = machinesOf(this.app.prefs).shear?.mild ?? null;
    const list = shearChecks({ plan: this.plan, T: this.src.T, cls, blade: this.params.length, rated, label: this.src.metal, fmt: L, dec });
    const seg = (k, ph) => this.tl.segs.find((s) => s.cut === k && s.ph === ph);
    const { xl, BZ, T } = this.geo;
    const z = BZ + T;
    return list.map((c) => {
      const cut = this.plan.cuts[(c.cut || 1) - 1];
      if (c.key === 'length') return { ...c, at: [xl + cut.along, 0, z], t: seg(c.cut, 'through').t0 };
      if (c.key === 'thickness') return { ...c, at: [xl + 4, 0, z + 1], t: seg(1, 'cut').t0 };
      return { ...c, at: [-this.params.length / 4, cut.gauge, BZ + 3], t: seg(cut.n, 'feed').t0 };
    });
  }

  renderPanel() {
    const p = this.panel, L = (v) => this.app.fmtLen(v);
    const { sheet, cuts } = this.plan;
    this.why = hint('');
    const rows = checkRows(this.checks, { onPick: (c) => this.pick(c) });
    this.speedCtl = speedSeg([1, 4], this.player.speed, (k) => this.player.setSpeed(k));
    this.status = h('span', { class: 'bs-where' });
    const info = infoRows([
      ['Machine', this.machineText()],
      ['Blank', `${L(this.src.blank[0])} x ${L(this.src.blank[1])} · ${this.src.metal}`],
      ['Sheet', `${L(sheet.w)} x ${L(sheet.l)}`, 'The sheet the blank is squared off: a strip is taken off each side, as wide as the back gauge is set'],
      ['Cuts', `2 · strips of ${L(cuts[0].gauge)} and ${L(cuts[1].gauge)}`],
      ['Back gauge', L(this.geo.rest), 'Where the stops are now: the width of the strip being cut off'],
    ]);
    this.gaugeEl = info.querySelectorAll('.dc-v')[4];
    this.rows = rows;
    fill(p.body,
      info,
      this.note ? hint(this.note) : null,
      section('CHECKS', rows.el, this.why),
      runSection(
        h('div', { class: 'btn-row' },
          button('Run', 'tl-play', () => this.player.play(), false, 'Shear the blank (Space)', { primary: true }),
          button('Step', 'tl-next', () => this.player.next(), false, 'To the next cut (→)'),
          button('Stop', 'shop-stop', () => this.player.first(), false, 'Stop and go back to the start'),
          this.speedCtl.el),
        this.status),
    );
    this.why.style.display = 'none';
    p.show();
    this.syncPanel(this.player.t);
  }

  syncPanel(t) {
    if (!this.status) return;
    const k = this.player.markIndex(t);
    const end = this.tl.segs.find((s) => s.ph === 'end').t0;
    const where = t <= 1e-6 ? 'ready' : t >= end - 1e-6 ? 'blank squared' : `cut ${Math.max(k, 0) + 1} of 2`;
    this.status.textContent = `${clock(t)} / ${clock(this.player.duration)} · ${where}`;
    if (this.gaugeEl && this.state) this.gaugeEl.textContent = this.app.fmtLen(this.state.bgY);
    this.speedCtl?.set(this.player.speed);
  }

  onPlayer(ev) { if (ev === 'state' || ev === 'load') this.syncPanel(this.player.t); }

  /** A finding picked: its pin, its words, and the run played to where it happens. */
  pick(c) {
    this.clearPins();
    if (!c) { this.why.style.display = 'none'; return; }
    this.why.textContent = c.text;
    this.why.style.display = '';
    if (c.at) this.pin(c.at, c.sev === 'error' ? 'error' : c.sev === 'warn' ? 'warn' : 'info');
    if (Number.isFinite(c.t)) { this.player.pause(); this.player.seek(c.t); }
    this.vp.requestRender();
  }

  renderBar() {
    const L = (v) => this.app.fmtLen(v);
    this.ws.bar.showScrubber({ name: 'Shear', right: this.src ? `${L(this.src.blank[0])} x ${L(this.src.blank[1])} blank · ${this.src.metal}` : '' });
  }

  stop() {
    this.clearScene();
    this.status = null;
    this.gaugeEl = null;
    super.stop();
  }
}
