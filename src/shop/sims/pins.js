// SHOP workspace: PIN SPOTTER — insulation pins welded to a duct panel on the pin spotter. The panel lies on the table; the
// head swings over each pin's place, comes down, the current flashes and the pin is welded; the head lifts and swings on.
// The pins are the shop's layout rule (forming.json: the distance of the first pins from the edges, the most they stand
// apart across and along the panel); the arm of the machine has to reach every one of them (its own two links).
//   The panel: a duct fitting's inside, a side of it (a rectangular duct has pins on all four sides, a round duct on its
//   one wrap; the first side is shown and every side is counted), or a sample (a 48 x 60 in panel of 24 ga).
import * as THREE from 'three';
import { h } from '../../ui/dom.js';
import { Sim, simMat } from './base.js';
import { infoRows, section, button, speedSeg, checkRows, hint, fill, runSection } from '../panel.js';
import { clock } from '../player.js';
import { FORMING, pinLayout } from '../forming.js';
import { pieceSizes } from '../pieces.js';
import { gaugeT } from '../../duct/catalog.js';
import MACHINES from '../machines.json' with { type: 'json' };

/** What the display needs that is not the shop's (the pin rule: forming.json; the head's speed: the generic rapid in machines.json). */
export const PINS = {
  sample: { width: 48, length: 60, gauge: 24, material: 'galvanized' },
  cycle: { down: 0.3, flash: 0.25, up: 0.3 },         // the head coming down onto the panel, the current, the head lifting (s)
  swing: { speed: MACHINES.speeds.rapid / 60, least: 0.35 },   // the head between two pins: in/s, the least time (s)
  load: 1.0, loadIn: 24, end: 1.0,                    // the panel slides onto the table (from this far out in front), the run ends
  pin: { r: 0.08, len: 2, washer: 0.5, washerH: 0.05 },
};
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (x) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

// ---------------------------------------------------------------- the panels, the pins and the head's run (pure)
/**
 * The panels of a duct that have pins: the inside of every side (a rectangular duct: W x L, D x L, W x L, D x L; a round
 * duct: its one wrap). sizes: pieceSizes' { round, W, D, L, dia }. -> [{ width, length }] or null without sizes to go by.
 */
export function pinSides(sizes) {
  if (!sizes || !(sizes.L > 0)) return null;
  const { round, W, D, L, dia } = sizes;
  if (round) return dia > 0 ? [{ width: Math.PI * dia, length: L }] : null;
  if (!(W > 0 && D > 0)) return null;
  return [{ width: W, length: L }, { width: D, length: L }, { width: W, length: L }, { width: D, length: L }];
}

/**
 * A panel set down on the table, its length along the table's x, turned a quarter turn when it hangs over less that way.
 * table: the model's frames.table { x0, x1, y0, y1 }. -> { turn, cx, cy, width, length, fits, over: { x, y } }
 */
export function panelOn(table, panel) {
  const tx = table.x1 - table.x0, ty = table.y1 - table.y0;
  const over = (turn) => ({ x: Math.max(0, (turn ? panel.width : panel.length) - tx), y: Math.max(0, (turn ? panel.length : panel.width) - ty) });
  const a = over(false), b = over(true), turn = b.x + b.y < a.x + a.y - 1e-9, o = turn ? b : a;
  return { turn, cx: (table.x0 + table.x1) / 2, cy: (table.y0 + table.y1) / 2, width: panel.width, length: panel.length, fits: o.x < 1e-9 && o.y < 1e-9, over: o };
}

/** Where a pin ([across, along] the panel) is on the table: the panel's length runs along x (along y when turned). */
export function pinPoint(place, [across, along]) {
  const u = along - place.length / 2, v = across - place.width / 2;
  return place.turn ? [place.cx - v, place.cy + u] : [place.cx + u, place.cy + v];
}

/** The pins in the order the head visits them: row by row along the panel, every other row backwards (the shortest swings). */
export function pinOrder(pins) {
  const rows = [];
  for (const p of pins) {
    const r = rows.find((q) => Math.abs(q[0][1] - p[1]) < 1e-6);
    if (r) r.push(p); else rows.push([p]);
  }
  return rows.flatMap((r, i) => (i % 2 ? [...r].reverse() : r));
}

/** What a layout comes to: how far the pins are from the edges at most, the biggest gap across and along, the rows and columns. */
export function pinSpacing(pins, panel) {
  const set = (vals) => [...new Set(vals.map((v) => Math.round(v * 1e6) / 1e6))].sort((a, b) => a - b);
  const xs = set(pins.map((p) => p[0])), ys = set(pins.map((p) => p[1]));
  const gap = (u) => u.slice(1).reduce((m, v, i) => Math.max(m, v - u[i]), 0);
  const edge = (u, len) => Math.max(u[0], len - u[u.length - 1]);
  return { edge: Math.max(edge(xs, panel.width), edge(ys, panel.length)), across: gap(xs), along: gap(ys), cols: xs.length, rows: ys.length };
}

/** The arm of the machine, from its model: the column its two links turn about and how far the head reaches from it (the links stretched). */
export function armReach(model) {
  const col = model.parts.arm.position;
  return { x: col.x, y: col.y, reach: 2 * model.parts.forearm.position.x };
}
export const armDistance = (arm, pt) => Math.hypot(pt[0] - arm.x, pt[1] - arm.y);

/**
 * The run in seconds: the panel slides onto the table, then for every pin the head swings over it (from where it was), comes
 * down, the current flashes, it lifts; then a pause. Step lands on every pin (the head over it, still up).
 * points: the pins on the table [[x, y]], start: where the head stands. -> { segs: [{ kind, t0, t1, i?, from?, to? }], marks, total, points, pins }
 */
export function pinTimeline(points, { start = [0, 0], cycle = PINS.cycle, swing = PINS.swing, load = PINS.load, end = PINS.end } = {}) {
  const segs = [], marks = [];
  let t = 0, at = start;
  const put = (kind, dur, extra = {}) => { segs.push({ kind, t0: t, t1: t + dur, ...extra }); t += dur; };
  put('load', load);
  points.forEach((p, i) => {
    put('swing', Math.max(swing.least, Math.hypot(p[0] - at[0], p[1] - at[1]) / swing.speed), { i, from: at, to: p });
    marks.push({ t, label: `Pin ${i + 1}` });
    put('down', cycle.down, { i });
    put('flash', cycle.flash, { i });
    put('up', cycle.up, { i });
    at = p;
  });
  put('end', end, { i: Math.max(0, points.length - 1) });
  return { segs, marks, total: t, points, pins: points.length, start };
}

/**
 * The run at time t: the segment, how far through it (u), where the head is (head [x, y]) and how far down (0 up .. 1 on the
 * panel), whether the current flashes, how many pins are welded (placed) and how far the panel is still out in front (load 1 .. 0).
 */
export function pinAt(tl, t) {
  const { segs, points } = tl, tt = clamp(t, 0, tl.total);
  let seg = segs[segs.length - 1];
  for (const s of segs) if (tt < s.t1 - 1e-9) { seg = s; break; }
  const u = seg.t1 > seg.t0 ? clamp((tt - seg.t0) / (seg.t1 - seg.t0)) : 1;
  const a = { seg, u, kind: seg.kind, i: seg.i ?? 0, head: tl.start, down: 0, glow: false, placed: 0, load: 0 };
  const p = points[seg.i];
  switch (seg.kind) {
    case 'load': a.load = 1 - ease(u); break;
    case 'swing': a.head = lerp(seg.from, seg.to, ease(u)); a.placed = seg.i; break;
    case 'down': a.head = p; a.down = ease(u); a.placed = seg.i; break;
    case 'flash': a.head = p; a.down = 1; a.glow = true; a.placed = seg.i + 1; break;
    case 'up': a.head = p; a.down = 1 - ease(u); a.placed = seg.i + 1; break;
    default: a.head = points.length ? points[points.length - 1] : tl.start; a.placed = points.length;
  }
  return a;
}

// ---------------------------------------------------------------- the sides' runs and the checks (pure)
/** One side's run: its pins in the order visited (on the panel, then on the table), the panel's place, the layout's numbers and the timeline. */
export function sideRun(table, side, { rule = FORMING.pins, start = [0, 0] } = {}) {
  const place = panelOn(table, side);
  const pins = pinOrder(pinLayout({ width: side.width, length: side.length }, rule));
  const points = pins.map((p) => pinPoint(place, p));
  return { side, place, pins, points, spacing: pinSpacing(pins, side), tl: pinTimeline(points, { start }) };
}

/** How far the head has to reach over every side's pins: the farthest (and which pin it is), how many are beyond the arm, how many there are. */
export function pinReachOf(runs, arm) {
  let far = 0, beyond = 0, total = 0, at = { run: 0, pin: 0 };
  runs.forEach((r, k) => r.points.forEach((p, i) => {
    const d = armDistance(arm, p);
    total++;
    if (d > arm.reach + 1e-9) beyond++;
    if (d > far) { far = d; at = { run: k, pin: i }; }
  }));
  return { far, beyond, total, at };
}

/**
 * The checks of a pinning run: the layout against the shop's rule (the worst of every side), the arm's reach over every pin,
 * the count. runs: sideRun's for every side (the first is the one shown), arm: armReach's, fmt(v) writes a length.
 * -> [{ key, sev, text }]
 */
export function pinChecks({ runs, arm, rule = FORMING.pins, fmt }) {
  const sp = runs.reduce((m, r) => ({ edge: Math.max(m.edge, r.spacing.edge), across: Math.max(m.across, r.spacing.across), along: Math.max(m.along, r.spacing.along) }), { edge: 0, across: 0, along: 0 });
  const bad = [], e = 1e-9;
  if (sp.edge > rule.edge + e) bad.push(`a pin ${fmt(sp.edge)} from an edge (at most ${fmt(rule.edge)})`);
  if (sp.across > rule.across + e) bad.push(`pins ${fmt(sp.across)} apart across (at most ${fmt(rule.across)})`);
  if (sp.along > rule.along + e) bad.push(`pins ${fmt(sp.along)} apart along (at most ${fmt(rule.along)})`);
  const out = [bad.length
    ? { key: 'spacing', sev: 'error', text: `The layout breaks the pin rule: ${bad.join(', ')}` }
    : { key: 'spacing', sev: 'ok', text: `Pins are within ${fmt(sp.edge)} of the edges and at most ${fmt(sp.across)} apart across and ${fmt(sp.along)} along (the rule: ${fmt(rule.edge)}, ${fmt(rule.across)} and ${fmt(rule.along)})` }];
  const r = pinReachOf(runs, arm), over = runs.some((x) => !x.place.fits);
  out.push(r.beyond
    ? { key: 'reach', sev: 'error', text: `${r.beyond} of ${r.total} pins are out of the arm's reach (the farthest is ${fmt(r.far)} from the column, the arm reaches ${fmt(arm.reach)})${over ? ': the panel is bigger than the table' : ''}` }
    : { key: 'reach', sev: 'ok', text: `The arm reaches every pin: the farthest is ${fmt(r.far)} from the column, the arm reaches ${fmt(arm.reach)}` });
  const n = runs[0].pins.length, all = runs.reduce((s, x) => s + x.pins.length, 0);
  out.push({ key: 'count', sev: 'info', text: runs.length > 1 ? `${n} pins on this side, ${all} on all ${runs.length} sides` : `${n} pins on the panel` });
  return out;
}

/** The whole job's time (s) and pin count over every side. */
export function pinTotals(runs) {
  return { pins: runs.reduce((s, r) => s + r.pins.length, 0), time: runs.reduce((s, r) => s + r.tl.total, 0), sides: runs.length };
}

// ---------------------------------------------------------------- the simulation
export class PinsSim extends Sim {
  static id = 'pins';
  static title = 'PIN SPOTTER';
  static types = ['pinSpotter'];
  static runLabel = 'Pin a Panel';
  static tip = 'Pin a duct panel: the head swings over the place of each pin, comes down, welds it and lifts, and the arm has to reach every pin on the panel.';
  static zoom = 0.9;
  static minW = 320;

  get flowSpeed() { return 16; }

  async start() {
    this.keepRest();
    this.note = '';
    this.load(this.source());
    return true;
  }

  /** What is pinned: { name, metal, T, sides: [{ width, length }], from: 'sample' | 'piece' } (the first side is the one shown). */
  source() {
    const S = PINS.sample, piece = this.opts.piece;
    const sample = (note) => {
      if (note) this.note = note;
      return { name: 'Sample panel', metal: `${S.gauge} ga ${S.material}`, T: gaugeT(S.material, S.gauge), sides: [{ width: S.width, length: S.length }], from: 'sample' };
    };
    if (!piece) return sample();
    if (piece.kind !== 'duct') return sample(`${piece.name} is not a duct: it has no liner to pin. Showing a sample panel.`);
    const sides = pinSides(pieceSizes(piece));
    if (!sides) return sample(`${piece.name} has no sizes to lay pins out on. Showing a sample panel.`);
    return { name: piece.name, metal: piece.metal || `${S.gauge} ga ${S.material}`, T: piece.T || gaugeT(S.material, S.gauge), sides, from: 'piece' };
  }

  /** Lay the pins out, check, draw the panel, and load the player. */
  load(job) {
    this.job = job;
    this.clearScene();
    const table = this.table = this.model.frames.table, start = this.rest?.head || [0, 0];
    this.arm = armReach(this.model);
    this.runs = job.sides.map((s) => sideRun(table, s, { start }));
    this.run = this.runs[0];
    this.tl = this.run.tl;
    this.totals = pinTotals(this.runs);
    this.model.set({ head: start, down: 0 });                   // the head comes down to the pin's length over the panel, no farther
    const stroke = this.model.parts.head.position.z - table.z;
    this.downMax = stroke > 0 ? clamp(1 - (job.T + PINS.pin.len) / stroke) : 1;
    this.checks = this.makeChecks();
    this.buildScene();
    this.player.load({ duration: this.tl.total, marks: this.tl.marks, apply: (t) => this.show(t), label: 'Pinning', speeds: [1, 4, 16], speed: 4 });
    this.renderPanel();
    this.ws.renderBar();
  }

  clearScene() {
    for (const o of [...this.objects]) this.remove(o);
    for (const l of [...this.labels]) l.remove();
    this.clearPins();
    this.tag = this.panelGroup = this.shafts = this.caps = this.flash = this.carried = null;
  }

  /** The panel (it slides in), the pins (a shaft and a washer each, instanced, drawn up to a count), the pin in the head, the flash and the tag. */
  buildScene() {
    const run = this.run, pl = run.place, T = this.job.T, z0 = this.table.z, P = PINS.pin, n = run.pins.length;
    const panel = new THREE.Group();
    panel.position.set(pl.cx, pl.cy - PINS.loadIn, z0);
    panel.rotation.z = pl.turn ? Math.PI / 2 : 0;
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), simMat('stock', { metal: 0.6, rough: 0.4 }));
    sheet.position.set(0, 0, T / 2);
    sheet.scale.set(pl.length, pl.width, T);
    panel.add(sheet);
    const shaftGeo = new THREE.CylinderGeometry(P.r, P.r, P.len, 8), capGeo = new THREE.CylinderGeometry(P.washer, P.washer, P.washerH, 16);
    shaftGeo.rotateX(Math.PI / 2);
    capGeo.rotateX(Math.PI / 2);
    const shafts = new THREE.InstancedMesh(shaftGeo, simMat('weld', { metal: 0.3, rough: 0.55 }), Math.max(1, n));
    const caps = new THREE.InstancedMesh(capGeo, simMat('tooling', { metal: 0.85, rough: 0.25 }), Math.max(1, n));
    const M = new THREE.Matrix4();
    run.pins.forEach(([across, along], k) => {
      const x = along - pl.length / 2, y = across - pl.width / 2;
      shafts.setMatrixAt(k, M.makeTranslation(x, y, T + P.len / 2));
      caps.setMatrixAt(k, M.makeTranslation(x, y, T + P.len - P.washerH / 2));
    });
    for (const m of [shafts, caps]) { m.instanceMatrix.needsUpdate = true; m.frustumCulled = false; m.count = 0; panel.add(m); }
    this.panelGroup = this.add(panel);
    this.shafts = shafts;
    this.caps = caps;
    // the pin the head carries: hung from the chuck, its end on the panel when the head is down
    this.carried = this.add(new THREE.Mesh(shaftGeo.clone(), simMat('weld', { metal: 0.3, rough: 0.55 })));
    this.model.parts.head.add(this.carried);
    this.carried.position.set(0, 0, -P.len / 2);
    this.flash = this.add(new THREE.Mesh(new THREE.SphereGeometry(0.9, 14, 10), simMat('cutGlow', { glow: 3 })));
    this.flash.visible = false;
    this.tag = this.label(['', ''], this.tagAt(this.tl.start), 'shop-step');
    this.tag.el.style.display = 'none';
  }

  /** Where the tag hangs: beside the head, over the panel. */
  tagAt(head) { return [head[0] - 8, head[1] - 8, this.table.z + 18]; }

  /** The machine and the work at time t. */
  show(t) {
    const a = pinAt(this.tl, t), pl = this.run.place;
    this.state = a;
    this.model.set({ head: a.head, down: a.down * this.downMax });
    this.panelGroup.position.y = pl.cy - PINS.loadIn * a.load;
    this.shafts.count = this.caps.count = Math.min(a.placed, this.run.pins.length);
    this.carried.visible = a.kind === 'swing' || a.kind === 'down';
    this.flash.visible = a.glow;
    if (a.glow) {
      this.flash.position.set(a.head[0], a.head[1], this.table.z + this.job.T + 0.15);
      this.flash.scale.set(1 + 0.25 * Math.sin(t * 57), 1 + 0.25 * Math.sin(t * 57 + 1), 0.3 + 0.1 * Math.sin(t * 41));
    }
    this.showTag(a);
    this.syncPanel(t);
    this.vp.requestRender();
  }

  /** The tag: which pin of how many, and what the head is doing. */
  showTag(a) {
    const tag = this.tag, n = this.run.pins.length, sides = this.runs.length;
    if (!tag) return;
    let lines;
    if (a.kind === 'load') lines = ['Load', 'the panel slides onto the table'];
    else if (a.kind === 'end') lines = ['Pinned', sides > 1 ? `${n} pins · side 1 of ${sides}` : `${n} pins`];
    else lines = [`Pin ${a.i + 1} of ${n}`, { swing: 'the head swings over', down: 'the head comes down', flash: 'welding', up: 'the head lifts' }[a.kind]];
    tag.el.style.display = '';
    tag.el.firstChild.textContent = lines[0];
    tag.el.lastChild.textContent = lines[1];
    tag.set(this.tagAt(a.head));
  }

  /** The checks with where they happen (a pin of the shown side and a time to play to: the head over it). */
  makeChecks() {
    const run = this.run, z = this.table.z + this.job.T + PINS.pin.len, marks = this.tl.marks, last = run.points.length - 1;
    const at = (i) => [run.points[i][0], run.points[i][1], z];
    const far = pinReachOf([run], this.arm).at.pin;
    const list = pinChecks({ runs: this.runs, arm: this.arm, rule: FORMING.pins, fmt: (v) => this.app.fmtLen(v) });
    return list.map((c) => {
      const i = c.key === 'reach' ? far : c.key === 'count' ? last : 0;
      return { ...c, at: at(i), t: marks[i]?.t ?? 0 };
    });
  }

  renderPanel() {
    const p = this.panel, j = this.job, L = (v) => this.app.fmtLen(v), run = this.run, sp = run.spacing;
    const n = run.pins.length, sides = this.runs.length, tot = this.totals;
    const gaps = [sp.cols > 1 ? `${L(sp.across)} across` : null, sp.rows > 1 ? `${L(sp.along)} along` : null].filter(Boolean).join(', ');
    this.why = hint('');
    const rows = checkRows(this.checks, { onPick: (c) => this.pick(c) });
    this.speedCtl = speedSeg([1, 4, 16], this.player.speed, (k) => this.player.setSpeed(k));
    this.status = h('span', { class: 'bs-where' });
    const info = infoRows([
      ['Machine', this.machineText()],
      ['Panel', `${L(run.side.width)} x ${L(run.side.length)}${sides > 1 ? ` (1 of ${sides} sides)` : ''} · ${j.metal}`, sides > 1 ? `The pins go on the inside of every side; the first side is shown, all ${sides} are counted` : 'The panel the pins go on'],
      ['Pins', `${n}${sides > 1 ? ` a side, ${tot.pins} in all` : ''} · ${gaps || 'one pin'}`, 'How many pins and how far apart across and along the panel: the shop\'s pin rule'],
      ['Time', sides > 1 ? `${clock(this.tl.total)} a side · ${clock(tot.time)} in all` : clock(this.tl.total), 'The run at 1x: the head swings to each pin, comes down, welds it and lifts'],
    ]);
    this.rows = rows;
    fill(p.body,
      info,
      this.note ? hint(this.note) : null,
      section('CHECKS', rows.el, this.why),
      runSection(
        h('div', { class: 'btn-row' },
          button('Run', 'tl-play', () => this.player.play(), false, 'Pin the panel (Space)', { primary: true }),
          button('Step', 'tl-next', () => this.player.next(), false, 'To the next pin (→)'),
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
    const a = pinAt(this.tl, t);
    let where = 'ready';
    if (t >= this.tl.total - 1e-6) where = 'done';
    else if (a.kind === 'load') where = t > 1e-6 ? 'loading the panel' : 'ready';
    else if (a.kind === 'end') where = 'finishing';
    else where = `pin ${a.i + 1} of ${this.run.pins.length}`;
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
    const L = (v) => this.app.fmtLen(v), s = this.run?.side;
    this.ws.bar.showScrubber({ name: 'Pins', right: this.job && s ? `${this.job.name} · ${L(s.width)} x ${L(s.length)}` : '' });
  }

  stop() {
    this.clearScene();
    this.status = null;
    super.stop();
  }
}

