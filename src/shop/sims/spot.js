// SHOP workspace: SPOT WELDING — a lap seam spot welded on the spot welder. Two strips lie on the lower electrode; the
// welder stays put and the work moves so each spot comes under the electrodes; the upper electrode closes, the current
// flows (a short glow), it is held and opens; the spot stays on the seam as a small disc. The spots are the shop's rule
// (forming.json: the pitch along the seam and the distance kept from each end); the seam's depth from the strip's edge
// is held against the throat of the welder (how far in the electrodes reach).
//   The seam: a design piece's straight seam (a duct's length, the longest bend of a sheet metal piece) or a sample (a
//   24 in lap seam of two 24 ga strips 4 in wide).
import * as THREE from 'three';
import { h } from '../../ui/dom.js';
import { Sim, simMat } from './base.js';
import { infoRows, section, button, speedSeg, checkRows, hint, fill, runSection } from '../panel.js';
import { clock } from '../player.js';
import { FORMING, spotLayout } from '../forming.js';
import { pieceSizes, pieceFlats } from '../pieces.js';
import { gaugeT } from '../../duct/catalog.js';

/** What the display needs that is not the shop's (the pitch and end distance are: forming.json; the throat: Shop Machines). */
export const SPOT = {
  sample: { length: 24, gauge: 24, material: 'galvanized', strip: 4 },
  lap: 1,                                           // the strips overlap this much; the spots run down the middle of it
  cycle: { squeeze: 0.35, weld: 0.3, hold: 0.2, open: 0.3 },   // the electrode closing, the current, held, opening (s)
  move: { speed: 12, least: 0.3 },                  // the work between two spots: in/s, the least time (s)
  load: 1.2, loadIn: 8, end: 0.8,                   // the strips slide in (from this far over), and the run ends
  disc: { r: 0.25, h: 0.04 },
};
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (x) => { const t = clamp(x); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- the seam and the run (pure)
/** The longest bend line of a flat pattern (the long seam of a sheet metal part), else its longest side. 0 when it has none. */
export function longestBend(flat) {
  if (!flat) return 0;
  const bends = (flat.bends || []).map((b) => b.length).filter((v) => Number.isFinite(v) && v > 0);
  if (bends.length) return Math.max(...bends);
  return Math.max(flat.W || 0, flat.H || 0);
}

/**
 * The lap seam in the work's own frame: x along the seam, the seam on y = 0 (the electrodes' line), z up from the lower
 * strip's underside. The lower strip A reaches out to the open front (-y), the upper strip B in toward the column (+y);
 * each is `strip` wide and they overlap `lap`, the seam in the middle of the overlap. reach: how far the work reaches
 * past the electrodes toward the column (what the throat has to take).
 * -> { a, b, reach, stack } (boxes { x0, x1, y0, y1, z0, z1 })
 */
export function lapGeometry({ length, strip, lap = SPOT.lap, T }) {
  const far = Math.max(strip - lap / 2, lap / 2);
  return {
    a: { x0: 0, x1: length, y0: -far, y1: lap / 2, z0: 0, z1: T },
    b: { x0: 0, x1: length, y0: -lap / 2, y1: far, z0: T, z1: 2 * T },
    reach: far, stack: 2 * T,
  };
}

/** Where the spots sit along the seam (x, from its start): the shop's layout (forming.json: pitch, end distance). */
export function spotXs(length, rule = FORMING.spots) {
  return spotLayout([[0, 0, 0], [length, 0, 0]], rule).map((p) => p[0]);
}

/** The pitch the layout comes to (even spacing, never over the rule's) and the end distance, from the spots' x. */
export function spotPitch(xs, length) {
  if (!xs.length) return { pitch: 0, end: 0 };
  return { pitch: xs.length > 1 ? (xs[xs.length - 1] - xs[0]) / (xs.length - 1) : 0, end: Math.min(xs[0], length - xs[xs.length - 1]) };
}

/**
 * The run in seconds: the strips slide in, then for every spot the work moves to it (not the first), the electrode
 * squeezes, the current flows, it is held and opens; then a pause at the end. Step lands on every spot (work in place,
 * electrode open). -> { segs: [{ kind, t0, t1, i?, from?, to? }], marks, total, xs, spots, cycle }
 */
export function spotTimeline(xs, { cycle = SPOT.cycle, move = SPOT.move, load = SPOT.load, end = SPOT.end } = {}) {
  const segs = [], marks = [];
  let t = 0;
  const put = (kind, dur, extra = {}) => { segs.push({ kind, t0: t, t1: t + dur, ...extra }); t += dur; };
  put('load', load);
  xs.forEach((x, i) => {
    if (i) put('move', Math.max(move.least, (x - xs[i - 1]) / move.speed), { i, from: xs[i - 1], to: x });
    marks.push({ t, label: `Spot ${i + 1}` });
    put('squeeze', cycle.squeeze, { i });
    put('weld', cycle.weld, { i });
    put('hold', cycle.hold, { i });
    put('open', cycle.open, { i });
  });
  put('end', end, { i: Math.max(0, xs.length - 1) });
  return { segs, marks, total: t, xs, spots: xs.length, cycle: cycle.squeeze + cycle.weld + cycle.hold + cycle.open };
}

/**
 * The run at time t: the segment, how far through it (u), the work's offset along x (ox: the seam's spot k is under the
 * electrodes when ox = -xs[k]), the electrode (close 0..1 of its travel), whether the current flows, and how many spots
 * are made (placed). i: the spot being worked on (0-based; the last at the end).
 */
export function spotAt(tl, t) {
  const { segs, xs } = tl, tt = clamp(t, 0, tl.total);
  let seg = segs[segs.length - 1];
  for (const s of segs) if (tt < s.t1 - 1e-9) { seg = s; break; }
  const u = seg.t1 > seg.t0 ? clamp((tt - seg.t0) / (seg.t1 - seg.t0)) : 1;
  const first = xs[0] || 0, last = xs.length ? xs.length - 1 : 0;
  const a = { seg, u, kind: seg.kind, i: seg.i ?? 0, ox: -first, close: 0, glow: false, placed: 0 };
  if (!xs.length) return a;
  switch (seg.kind) {
    case 'load': a.ox = -first + SPOT.loadIn * (1 - ease(u)); a.i = 0; break;
    case 'move': a.ox = -(seg.from + (seg.to - seg.from) * ease(u)); a.placed = seg.i; break;
    case 'squeeze': a.ox = -xs[seg.i]; a.close = ease(u); a.placed = seg.i; break;
    case 'weld': a.ox = -xs[seg.i]; a.close = 1; a.glow = true; a.placed = seg.i; break;
    case 'hold': a.ox = -xs[seg.i]; a.close = 1; a.placed = seg.i + 1; break;
    case 'open': a.ox = -xs[seg.i]; a.close = 1 - ease(u); a.placed = seg.i + 1; break;
    default: a.ox = -xs[last]; a.placed = xs.length; a.i = last;
  }
  return a;
}

// ---------------------------------------------------------------- the checks (pure)
/**
 * The checks of a spot welding run: the seam against the machine's throat, and the spots the shop's layout gives.
 * reach: lapGeometry's, throat: the machine's, xs and length: the spots and the seam, rule: FORMING.spots, fmt(v) writes a length.
 * -> [{ key, sev, text }]
 */
export function spotChecks({ reach, throat, xs, length, rule = FORMING.spots, fmt }) {
  const { pitch, end } = spotPitch(xs, length), out = [];
  if (reach <= throat + 1e-9) out.push({ key: 'throat', sev: 'ok', text: `The seam is ${fmt(reach)} from the edge of the work: the ${fmt(throat)} throat takes it` });
  else out.push({ key: 'throat', sev: 'error', text: `The seam is ${fmt(reach)} from the edge of the work, deeper than the ${fmt(throat)} throat: the work cannot reach the electrodes` });
  const typical = rule.verify ? ' (typical numbers: confirm them for your seam spec)' : '';
  if (xs.length > 1) out.push({ key: 'pitch', sev: 'info', text: `${xs.length} spots ${fmt(pitch)} apart (at most ${fmt(rule.pitch)}), the first and last ${fmt(end)} from the ends${typical}` });
  else out.push({ key: 'pitch', sev: 'info', text: `One spot in the middle: the seam is too short for two with ${fmt(rule.end)} kept from each end${typical}` });
  return out;
}

// ---------------------------------------------------------------- the simulation
export class SpotSim extends Sim {
  static id = 'spot';
  static title = 'SPOT WELDING';
  static types = ['spotWelder'];
  static runLabel = 'Spot Weld a Seam';
  static tip = 'Spot weld a lap seam: the work moves so each spot comes under the electrodes, the upper electrode squeezes, the current flows, it is held and opens, and the spot stays on the seam.';
  static zoom = 0.5;
  static minW = 320;

  get flowSpeed() { return 4; }

  async start() {
    this.keepRest();
    this.note = '';
    const src = await this.source();
    if (this.dead) return false;               // closed while its seam was read
    this.load(src);
    return true;
  }

  /** What is welded: { name, length, strip, T, metal, from: 'sample' | 'piece' } (the seam's length, the width of each strip, their thickness). */
  async source() {
    const S = SPOT.sample, piece = this.opts.piece, L = (v) => this.app.fmtLen(v);
    const sample = (note) => {
      if (note) this.note = note;
      return { name: 'Sample seam', length: S.length, strip: S.strip, T: gaugeT(S.material, S.gauge), metal: `${S.gauge} ga ${S.material}`, from: 'sample' };
    };
    if (!piece) return sample();
    const T = piece.T || gaugeT(S.material, S.gauge), metal = piece.metal || `${S.gauge} ga ${S.material}`;
    const job = (length, what) => ({ name: piece.name, length, strip: S.strip, T, metal, from: 'piece', what });
    if (piece.kind === 'duct') {
      const sz = pieceSizes(piece);
      if (!(sz?.L > 0)) return sample(`${piece.name} has no straight length to run a seam along. Showing a sample seam.`);
      return job(sz.L, `the length of ${piece.name}`);
    }
    if (piece.kind === 'sheet') {
      const r = await pieceFlats(this.app, piece), len = longestBend(r.flats?.[0]);
      if (!(len > 0)) return sample(`${r.note || `${piece.name} has no flat pattern`}. Showing a sample seam.`);
      if (r.note) this.note = r.note;
      return job(len, `the longest bend of ${piece.name}, ${L(len)}`);
    }
    return sample(`${piece.name} is a frame member: it has no lap seam. Showing a sample seam.`);
  }

  /** Plan the run, draw the work, check, and load the player. */
  load(job) {
    this.job = job;
    this.clearScene();
    const tip = this.model.frames.tip.at;
    this.tipZ = tip[2];
    this.throat = this.params.throat ?? this.model.params?.throat;
    this.geo = lapGeometry({ length: job.length, strip: job.strip, T: job.T });
    this.xs = spotXs(job.length);
    this.tl = spotTimeline(this.xs);
    this.model.set({ close: 0 });                               // the electrode comes down onto the stack, not through it
    const stroke = this.model.parts.upper.position.z - tip[2];
    this.closeMax = stroke > 0 ? clamp(1 - this.geo.stack / stroke) : 1;
    this.checks = this.makeChecks();
    this.buildScene();
    this.player.load({ duration: this.tl.total, marks: this.tl.marks, apply: (t) => this.show(t), label: 'Spot welding', speeds: [1, 4], speed: 1 });
    this.renderPanel();
    this.ws.renderBar();
  }

  clearScene() {
    for (const o of [...this.objects]) this.remove(o);
    for (const l of [...this.labels]) l.remove();
    this.clearPins();
    this.tag = this.work = this.discs = this.flash = null;
  }

  /** The two strips (one group that moves along x), the spots (one instanced mesh, drawn up to a count), the glow and the tag. */
  buildScene() {
    const g = this.geo, D = SPOT.disc, z0 = this.tipZ;
    const work = new THREE.Group();
    work.position.set(-(this.xs[0] || 0), 0, z0);
    const strip = (b, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
      m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      m.scale.set(Math.max(b.x1 - b.x0, 1e-3), Math.max(b.y1 - b.y0, 1e-3), Math.max(b.z1 - b.z0, 1e-4));
      work.add(m);
    };
    strip(g.a, simMat('stock', { metal: 0.6, rough: 0.4 }));
    strip(g.b, simMat('stock', { metal: 0.35, rough: 0.55 }));
    const geo = new THREE.CylinderGeometry(D.r, D.r, D.h, 18);
    geo.rotateX(Math.PI / 2);
    const discs = new THREE.InstancedMesh(geo, simMat('weld', { metal: 0.3, rough: 0.55 }), Math.max(1, this.xs.length));
    const M = new THREE.Matrix4();
    this.xs.forEach((x, k) => discs.setMatrixAt(k, M.makeTranslation(x, 0, g.stack + D.h / 2)));
    discs.instanceMatrix.needsUpdate = true;
    discs.frustumCulled = false;
    discs.count = 0;
    work.add(discs);
    this.work = this.add(work);
    this.discs = discs;
    this.flash = this.add(new THREE.Mesh(new THREE.SphereGeometry(0.9, 14, 10), simMat('cutGlow', { glow: 3 })));    // the current: a flat glow round the tips
    this.flash.position.set(0, 0, z0 + g.stack / 2);
    this.flash.visible = false;
    this.tag = this.label(['', ''], this.tagAt(), 'shop-step');
    this.tag.el.style.display = 'none';
  }

  /** Where the tag hangs: off to the front of the electrodes, over the work. */
  tagAt() { return [0, -10, this.tipZ + 12]; }

  /** The machine and the work at time t. */
  show(t) {
    const a = spotAt(this.tl, t);
    this.state = a;
    this.model.set({ close: a.close * this.closeMax });
    this.work.position.x = a.ox;
    this.discs.count = Math.min(a.placed, this.xs.length);
    this.flash.visible = a.glow;
    if (a.glow) this.flash.scale.set(1 + 0.25 * Math.sin(t * 57), 1 + 0.25 * Math.sin(t * 57 + 1), 0.3 + 0.1 * Math.sin(t * 41));
    this.showTag(a);
    this.syncPanel(t);
    this.vp.requestRender();
  }

  /** The tag: which spot of how many, and what the electrode is doing. */
  showTag(a) {
    const tag = this.tag, n = this.xs.length, L = (v) => this.app.fmtLen(v);
    if (!tag) return;
    let lines;
    if (a.kind === 'load') lines = ['Load', 'the strips slide in'];
    else if (a.kind === 'end') lines = ['Spot welded', `${n} spot${n === 1 ? '' : 's'} · ${L(this.job.length)}`];
    else lines = [`Spot ${a.i + 1} of ${n}`, { move: 'the work moves in', squeeze: 'electrode closing', weld: 'current on', hold: 'held', open: 'electrode opening' }[a.kind]];
    tag.el.style.display = '';
    tag.el.firstChild.textContent = lines[0];
    tag.el.lastChild.textContent = lines[1];
    tag.set(this.tagAt());
  }

  /** The checks with where they happen (a spot on the machine and a time to play to: the first spot under the electrodes). */
  makeChecks() {
    const g = this.geo, z = this.tipZ + g.stack, t = this.tl.marks[0]?.t ?? 0;
    const list = spotChecks({ reach: g.reach, throat: this.throat, xs: this.xs, length: this.job.length, rule: FORMING.spots, fmt: (v) => this.app.fmtLen(v) });
    return list.map((c) => ({ ...c, at: c.key === 'throat' ? [0, g.reach, z] : [0, 0, z], t }));
  }

  renderPanel() {
    const p = this.panel, j = this.job, L = (v) => this.app.fmtLen(v), tl = this.tl, n = this.xs.length;
    const { pitch } = spotPitch(this.xs, j.length), each = Math.round(tl.cycle * 100) / 100;
    this.why = hint('');
    const rows = checkRows(this.checks, { onPick: (c) => this.pick(c) });
    this.speedCtl = speedSeg([1, 4], this.player.speed, (k) => this.player.setSpeed(k));
    this.status = h('span', { class: 'bs-where' });
    const info = infoRows([
      ['Machine', this.machineText(), 'How far in from the edge of the work the electrodes reach (the throat, in Shop Machines)'],
      ['Seam', `${L(j.length)} · ${j.metal}`, `Two strips ${L(j.strip)} wide lapped ${L(SPOT.lap)}${j.what ? `; the seam is ${j.what}` : ''}`],
      ['Spots', n > 1 ? `${n} · ${L(pitch)} pitch` : `${n} · in the middle`, 'How many spots and how far apart: the shop\'s spot pitch and the distance kept from each end'],
      ['Time', `${clock(tl.total)} · ${each} s a spot`, 'The whole run at 1x: every spot is the electrode closing, the current, the hold and the electrode opening, with the work moving between them'],
    ]);
    this.rows = rows;
    fill(p.body,
      info,
      this.note ? hint(this.note) : null,
      section('CHECKS', rows.el, this.why),
      runSection(
        h('div', { class: 'btn-row' },
          button('Run', 'tl-play', () => this.player.play(), false, 'Spot weld the seam (Space)', { primary: true }),
          button('Step', 'tl-next', () => this.player.next(), false, 'To the next spot (→)'),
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
    const a = spotAt(this.tl, t);
    let where = 'ready';
    if (t >= this.tl.total - 1e-6) where = 'done';
    else if (a.kind === 'load') where = t > 1e-6 ? 'loading the strips' : 'ready';
    else if (a.kind === 'end') where = 'finishing';
    else where = `spot ${a.i + 1} of ${this.xs.length}`;
    this.status.textContent = `${clock(t)} / ${clock(this.player.duration)} · ${where}`;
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
    this.ws.bar.showScrubber({ name: 'Spot welding', right: this.job ? `${this.job.name} · ${this.app.fmtLen(this.job.length)} seam` : '' });
  }

  stop() {
    this.clearScene();
    this.status = null;
    super.stop();
  }
}

