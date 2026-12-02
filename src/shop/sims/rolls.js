// SHOP workspace: ROLLS - one blank rolled into a round on the 3-roll, from the first inch to the closed round. The blank
// (pi x (D + T) around, the duct's length across, along the rolls) lies on the entry side with its leading edge at the
// pinch. The operator sets the back roll for the diameter (forming.js backRollFor), then the feed runs: the blank goes
// through the pinch and curls up round the back roll (forming.js rolledPath); the rolls turn with the feed. The panel
// lists the round, the blank, where the back roll sits, the side view of the curl so far and the checks (length against
// the rolls, gauge, the diameter the rolls make, the seam).
//   The round: a straight round duct piece's own sizes when the job flow runs the sim, else a sample 12" round.
//
// Pure helpers (exported, unit tested in Node): roundFor, rolledText, rollsPlan, rollsAt, smallestRound, padPath,
// stripIndex, stripMesh, topOf, pathCapacity, rollsChecks, sideDrawing.
import * as THREE from 'three';
import { h } from '../../ui/dom.js';
import { Sim, simMat } from './base.js';
import { FORMING, rolledPath, backRollFor, roundBlank, smoothstep } from '../forming.js';
import { shopSpeeds, machineLimit } from '../layout.js';
import { infoRows, section, button, speedSeg, checkRows, hint, fill, runSection } from '../panel.js';
import { clock } from '../player.js';
import { pieceSizes } from '../pieces.js';
import { gaugeT } from '../../duct/catalog.js';
import { gaugeLabel, gaugeOf, offsetSection, plainFmt } from './rollform.js';

// ---- display constants (how the run is shown; never a shop number)
/** The sample round the rolls run when no piece is given: 12" round, 48" long, 26 ga galvanized. */
export const SAMPLE_ROUND = { D: 12, L: 48, ga: 26, material: 'galvanized' };
export const SET_TIME = 2.2;    // seconds to set the back roll before the feed starts
export const SET_DROP = 4;      // the back roll starts this far out from where it is set (along the line from the curl's centre)
const EIGHTHS = ['', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8'];
const QUARTERS = ['Quarter', 'Half', 'Three quarters', 'Closed'];
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const finite = (v, d) => (Number.isFinite(v) ? v : d);
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const INDEX = new Map();         // stripIndex(n), for the last few n (the triangles do not change with the path)

// ================================================================== the round
/**
 * The round the rolls make, from the piece the job flow hands over (a straight round duct: its diameter, length and
 * gauge) or the sample. Any other piece (a gored elbow, a reducer, a tee, a rectangular duct) shows the sample with a note.
 * -> { source: 'piece' | 'sample', name, D, L, T, gauge, note } in inches
 */
export function roundFor(piece = null) {
  const s = piece ? pieceSizes(piece) : null;
  const real = !!s && s.round && piece.duct?.fit === 'roundStraight' && s.dia > 0 && s.L > 0;
  let note = '';
  if (piece && !real) note = `${piece.name} is not a straight round duct. Showing a sample round.`;
  const T = real && piece.T > 0 ? piece.T : gaugeT(SAMPLE_ROUND.material, SAMPLE_ROUND.ga);
  return {
    source: real ? 'piece' : 'sample', name: real ? piece.name : 'Sample round', D: real ? s.dia : SAMPLE_ROUND.D,
    L: real ? s.L : SAMPLE_ROUND.L, T, gauge: real ? gaugeOf(piece, T) : gaugeLabel(T), note,
  };
}

/** How far round a strip is, in the shop's words: "not rolled yet", "just started", "3/4 rolled" (eighths), "almost closed", "closed". */
export function rolledText(frac) {
  const f = clamp(finite(frac, 0), 0, 1);
  if (f <= 1e-9) return 'not rolled yet';
  if (f >= 1 - 1e-9) return 'closed';
  if (f < 1 / 16) return 'just started';
  if (f >= 15 / 16) return 'almost closed';
  return `${EIGHTHS[Math.round(f * 8)]} rolled`;
}

/**
 * The run in time: the back roll is set (SET_TIME, moving in from SET_DROP out along the line from the curl's centre
 * through the roll), then the blank feeds at the feed speed until the round closes. All positions are in the plane of
 * rolledPath: x along the feed, z up, the pinch at (0, 0).
 * @param {{D: number, T: number, speed: number, backDia: number, backAngle: number}} run speed in inches a minute
 * @returns {{R, blank, v, back, start, tSet, tFeed, duration, marks}} R = the centre line's radius, blank = the blank
 *   length around, v in inches a second, back = where the back roll is set, start = where it begins
 */
export function rollsPlan({ D, T, speed, backDia, backAngle }) {
  const R = (D + T) / 2;
  const blank = roundBlank(D, { T });
  const v = speed / 60;
  const back = backRollFor(R, { backDiameter: backDia, backAngle });
  const a = (backAngle * Math.PI) / 180;
  const start = { x: back.x + SET_DROP * Math.sin(a), z: back.z - SET_DROP * Math.cos(a) };
  const tFeed = blank / v;
  const marks = [{ t: SET_TIME, label: 'Back roll set' }, ...QUARTERS.map((label, i) => ({ t: SET_TIME + (tFeed * (i + 1)) / 4, label }))];
  return { R, blank, v, back, start, tSet: SET_TIME, tFeed, duration: SET_TIME + tFeed, marks };
}

/** The run at time t: { t, back (where the back roll is), fed (inches past the pinch), frac, phase: 'set' | 'feed' | 'done' }. */
export function rollsAt(plan, t) {
  const tt = clamp(finite(t, 0), 0, plan.duration);
  const k = smoothstep(tt / plan.tSet);
  const fed = clamp((tt - plan.tSet) * plan.v, 0, plan.blank);
  return {
    t: tt, fed, frac: fed / plan.blank, phase: tt < plan.tSet ? 'set' : fed >= plan.blank - 1e-9 ? 'done' : 'feed',
    back: { x: plan.start.x + (plan.back.x - plan.start.x) * k, z: plan.start.z + (plan.back.z - plan.start.z) * k },
  };
}

/**
 * The smallest round the roll set makes: below it the back roll, set tangent to the curl, runs into the top or bottom roll.
 * @param {{topDia: number, bottomDia: number, backDia: number, backAngle: number}} rolls roll diameters and the back angle
 * @returns {number} diameter in inches (the centre line's, T ignored)
 */
export function smallestRound({ topDia, bottomDia, backDia, backAngle }) {
  const rt = topDia / 2, rb = bottomDia / 2, rk = backDia / 2;
  const clear = (R) => {
    const b = backRollFor(R, { backDiameter: backDia, backAngle });
    return Math.hypot(b.x, b.z - rt) >= rt + rk && Math.hypot(b.x, b.z + rb) >= rb + rk;
  };
  let hi = 0.25;
  while (!clear(hi)) { hi += 0.25; if (hi > 400) return Infinity; }
  let lo = Math.max(0, hi - 0.25);
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (clear(m)) hi = m; else lo = m; }
  return 2 * hi;
}

// ================================================================== the strip
/** A path held to `count` points: a shorter one repeats its last point (a segment of no length draws nothing). */
export function padPath(path, count) {
  const out = path.slice(0, count).map((p) => [p[0], p[1]]);
  const last = out[out.length - 1] || [0, 0];
  while (out.length < count) out.push([last[0], last[1]]);
  return out;
}

/**
 * The triangles of a strip of n path points (the same for every path of n points): the left (inner) surface, the right
 * (outer) surface, the two long sides, the two ends. Vertex (s, r, j) = ((s * 2 + r) * n + j): s 0 left of the travel, 1 right;
 * r 0 the -y edge, 1 the +y edge; j along the path.
 */
export function stripIndex(n) {
  if (INDEX.has(n)) return INDEX.get(n);
  const v = (s, r, j) => (s * 2 + r) * n + j;
  const out = [];
  for (let j = 0; j + 1 < n; j++) {
    const k = j + 1;
    out.push(v(0, 0, j), v(0, 0, k), v(0, 1, j), v(0, 0, k), v(0, 1, k), v(0, 1, j));   // left surface faces the curl's centre
    out.push(v(1, 0, j), v(1, 1, j), v(1, 0, k), v(1, 0, k), v(1, 1, j), v(1, 1, k));   // right surface faces out
    out.push(v(1, 0, j), v(1, 0, k), v(0, 0, j), v(1, 0, k), v(0, 0, k), v(0, 0, j));   // the -y side
    out.push(v(1, 1, j), v(0, 1, j), v(1, 1, k), v(1, 1, k), v(0, 1, j), v(0, 1, k));   // the +y side
  }
  const e = n - 1;
  out.push(v(1, 0, e), v(1, 1, e), v(0, 0, e), v(1, 1, e), v(0, 1, e), v(0, 0, e));     // the leading end
  out.push(v(1, 0, 0), v(0, 0, 0), v(1, 1, 0), v(1, 1, 0), v(0, 0, 0), v(0, 1, 0));     // the trailing end
  const idx = new Uint32Array(out);
  if (INDEX.size >= 4) INDEX.delete(INDEX.keys().next().value);
  INDEX.set(n, idx);
  return idx;
}

/**
 * The strip as a solid: rolledPath's centre line (x along the feed, z up) offset T / 2 each way and swept along the
 * roll axis, width across (y from -width / 2 to width / 2), z0 up. Padded to `count` points so the buffers keep their size.
 * @param {number[][]} path rolledPath's [[x, z], ...]
 * @returns {{positions: Float32Array, indices: Uint32Array, count: number}} 4 * count vertices
 */
export function stripMesh(path, T, width, { count = path.length, z0 = 0 } = {}) {
  const pts = padPath(path, Math.max(count, path.length));
  const n = pts.length;
  const sides = [offsetSection(pts, T / 2), offsetSection(pts, -T / 2)];
  const positions = new Float32Array(n * 12);
  for (let s = 0; s < 2; s++) {
    for (let r = 0; r < 2; r++) {
      for (let j = 0; j < n; j++) {
        const o = ((s * 2 + r) * n + j) * 3;
        positions[o] = sides[s][j][0];
        positions[o + 1] = (r ? 0.5 : -0.5) * width;
        positions[o + 2] = sides[s][j][1] + z0;
      }
    }
  }
  return { positions, indices: stripIndex(n), count: n };
}

/** The highest point of a path (the one nearest the pinch when several are as high): where the round's name tag sits. */
export function topOf(path) {
  let best = path[0] || [0, 0];
  for (const p of path) {
    if (p[1] > best[1] + 1e-6 || (Math.abs(p[1] - best[1]) <= 1e-6 && Math.abs(p[0]) < Math.abs(best[0]))) best = p;
  }
  return best;
}

/** The most points a rolled path has over the whole feed (checked at fed = 0 .. length; a margin on top). */
export function pathCapacity(length, radius) {
  let n = 0;
  for (let k = 0; k <= 64; k++) n = Math.max(n, rolledPath({ length, radius, fed: (length * k) / 64 }).length);
  return n + 8;
}

// ================================================================== the checks
/**
 * The checks of a rolling run, passed ones too: the duct's length against the rolls, the gauge against the machine's
 * thickest sheet, the diameter against the smallest the roll set makes, and the blank (the seam).
 * @param {{round: object, limit: number|null, rollLength: number, plan: object, smallest: number, fmt?: Function}} c
 *   limit = the shop's thickest sheet for the rolls (null: not entered), smallest from smallestRound
 * @returns {{key: string, sev: 'ok'|'info'|'warn'|'error', text: string, full?: string, where?: string}[]} where = what
 *   the simulation pins for the row ('rolls', 'back', 'seam')
 */
export function rollsChecks({ round, limit = null, rollLength, plan, smallest = 0, fmt = plainFmt }) {
  const rows = [];
  if (round.L <= rollLength + 1e-9) {
    rows.push({ key: 'width', sev: 'ok', text: `${fmt(round.L)} fits the ${fmt(rollLength)} rolls` });
  } else {
    rows.push({ key: 'width', sev: 'error', where: 'rolls', text: `${fmt(round.L)} is longer than the ${fmt(rollLength)} rolls — roll it in two pieces`,
      full: 'The blank hangs out past the end of the rolls and cannot be rolled round in one pass. Cut the duct in two lengths, or use longer rolls.' });
  }
  if (limit == null) {
    rows.push({ key: 'gauge', sev: 'info', where: 'rolls', text: 'Thickest sheet not entered in Shop Machines',
      full: 'Type the rolls\' thickest sheet in Preferences > Shop Machines and the run checks the gauge against it.' });
  } else if (round.T <= limit + 1e-9) {
    rows.push({ key: 'gauge', sev: 'ok', text: `${round.gauge} is within the thickest sheet the rolls take (${gaugeLabel(limit, fmt)})` });
  } else {
    rows.push({ key: 'gauge', sev: 'error', where: 'rolls', text: `${round.gauge} is thicker than the rolls take (thickest ${gaugeLabel(limit, fmt)})`,
      full: 'The rolls will not bend this sheet round: use a thinner gauge or other rolls.' });
  }
  if (round.D + 1e-9 >= smallest) {
    rows.push({ key: 'diameter', sev: 'ok', text: `${fmt(round.D)} round: the rolls make ${fmt(smallest)} and up` });
  } else {
    rows.push({ key: 'diameter', sev: 'warn', where: 'back', text: `${fmt(round.D)} round is below the ${fmt(smallest)} the rolls make: the back roll hits a pinch roll`,
      full: 'Set tangent to a curl this tight, the back roll would sit inside the top or bottom roll. Roll small rounds on smaller rolls (the sizes are the typical ones in forming.json: confirm on the shop\'s own rolls).' });
  }
  rows.push({ key: 'seam', sev: 'info', where: 'seam', text: `The blank is ${fmt(plan.blank)} around: pi x ${fmt(round.D + round.T)}, no seam allowance yet`,
    full: 'The blank is the circle of the sheet\'s centre line, pi x (diameter + thickness). The seam allowance (the lap or the weld gap) counts as 0 until the seam rules are in.' });
  return rows;
}

// ================================================================== the side view in the panel
/**
 * The curl so far as the panel draws it, seen along the rolls: an <svg class="shop-svg"> (classes part, tool, guide, text
 * only) with the three rolls, the strip as far as it is fed and the finished round as a guide circle. The scale holds for
 * the whole run (it takes in the back roll's start and the full circle).
 * @param {object} plan from rollsPlan
 * @param {{T: number}} round
 * @param {{topDia: number, bottomDia: number, backDia: number}} rolls
 * @param {{fed: number, back: {x: number, z: number}}} at from rollsAt
 * @returns {string} the markup
 */
export function sideDrawing(plan, round, rolls, at, { width = 300, pad = 8, height = 122, stub = 3 } = {}) {
  const rt = rolls.topDia / 2, rb = rolls.bottomDia / 2, rk = rolls.backDia / 2, R = plan.R;
  const x0 = -Math.max(R, rt) - stub, x1 = Math.max(R, plan.start.x + rk, rt) + stub;
  const z0 = Math.min(-2 * rb, plan.start.z - rk) - 0.5, z1 = Math.max(2 * R + round.T, 2 * rt) + 0.5;
  const s = Math.min((width - 2 * pad) / (x1 - x0), (height - 2 * pad) / (z1 - z0));
  const ox = pad + (width - 2 * pad - (x1 - x0) * s) / 2;
  const X = (x) => (ox + (x - x0) * s).toFixed(1);
  const Y = (z) => (pad + (z1 - z) * s).toFixed(1);
  const R1 = (r) => (r * s).toFixed(1);
  const circle = (cls, x, z, r) => `<circle class="${cls}" cx="${X(x)}" cy="${Y(z)}" r="${R1(r)}"/>`;
  const path = rolledPath({ length: plan.blank, radius: R, fed: at.fed }).map(([x, z]) => `${X(Math.max(x, x0))},${Y(z)}`)
    .filter((p, i, all) => i === 0 || p !== all[i - 1]).join(' ');
  const H = Math.round((z1 - z0) * s + 2 * pad);
  return `<svg class="shop-svg" viewBox="0 0 ${width} ${H}" role="img" aria-label="Side view of the rolls and the curl">`
    + circle('guide', 0, R, R) + circle('tool', 0, rt, rt) + circle('tool', 0, -rb, rb) + circle('tool', at.back.x, at.back.z, rk)
    + `<polyline class="part" points="${path}"/>`
    + `<text x="${X(-rb - 0.5)}" y="${Y(-rb)}" text-anchor="end">Pinch rolls</text>`
    + `<text x="${X(at.back.x + rk + 0.5)}" y="${Y(at.back.z - 0.2)}">Back roll</text></svg>`;
}

// ================================================================== the simulation
export class RollsSim extends Sim {
  static id = 'rolls';
  static title = 'ROLLS';
  static types = ['rolls'];
  static runLabel = 'Roll a Round';
  static tip = 'Roll a blank into a round on the 3-roll, from the first inch to the closed seam.';
  static minW = 320;
  static zoom = 0.62;

  get flowSpeed() { return 4; }

  async start() {
    this.keepRest();
    // a cut-away: the near housing steps aside so the curl shows from the side (stop puts it back)
    this.cut = this.model.parts.housingFront || null;
    this.cutWas = this.cut ? this.cut.visible : true;
    if (this.cut) this.cut.visible = false;
    this.round = roundFor(this.opts.piece);
    this.load();
    return true;
  }

  /** Plan the run, check it, draw it and load the player. */
  load() {
    this.clearScene();
    const round = this.round, p = this.model.params;
    this.speeds = shopSpeeds('rolls', this.app.prefs);
    this.rolls = { topDia: p.topDia, bottomDia: p.bottomDia, backDia: p.backDia, backAngle: FORMING.rolls.backAngle };
    this.pz = this.model.frames.pinch.z;
    this.plan = rollsPlan({ D: round.D, T: round.T, speed: this.speeds.feed, backDia: p.backDia, backAngle: this.rolls.backAngle });
    this.smallest = smallestRound(this.rolls);
    this.checks = rollsChecks({
      round, limit: machineLimit('rolls', this.app.prefs), rollLength: p.rollLength, plan: this.plan, smallest: this.smallest,
      fmt: (v) => this.app.fmtLen(v),
    });
    this.buildScene();
    this.player.load({ duration: this.plan.duration, marks: this.plan.marks, apply: (t) => this.show(t), label: 'Rolls', speeds: [1, 4], speed: 1 });
    this.renderPanel();
    this.ws.renderBar();
    this.frameView();
  }

  clearScene() {
    for (const o of [...this.objects]) this.remove(o);
    for (const l of [...this.labels]) l.remove();
    this.clearPins();
    this.mesh = this.tag = null;
  }

  buildScene() {
    const plan = this.plan;
    this.count = pathCapacity(plan.blank, plan.R);
    // the blank: one shared look, flat shaded, the mesh rebuilt in place as it is fed
    this.mat = simMat('stock', { metal: 0.6, rough: 0.4 }).clone();
    this.mat.flatShading = true;
    this.geo = new THREE.BufferGeometry();
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'blank';
    this.mesh.frustumCulled = false;
    this.add(this.mesh);
    this.updateMesh(rollsAt(plan, 0));
    // the round's name tag rides on the top of the curl
    this.tag = this.label([''], [0, 0, this.pz + 6]);
  }

  /** The view: the machine from the operator's side and above, wide enough for the blank on the entry side and the curl. */
  frameView() {
    const p = this.model.params, plan = this.plan;
    const half = Math.max(p.rollLength, this.round.L) / 2 + 10;
    const x0 = -Math.min(plan.blank, 34), x1 = Math.max(plan.R, 8) + 14;
    const box = new THREE.Box3();
    for (const x of [x0, x1]) for (const y of [-half, half]) for (const z of [8, this.pz + 2 * plan.R + 12]) box.expandByPoint(this.toWorld([x, y, z]));
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const dir = new THREE.Vector3(0.5, -1, 0.5).applyAxisAngle(new THREE.Vector3(0, 0, 1), this.model.group.rotation.z);
    this.vp.nav.setView(dir, new THREE.Vector3(0, 0, 1), { instant: true, face: false });
    this.vp.nav.fitSphere(c, Math.max(12, r * 0.78 * this.constructor.zoom));
    this.vp.requestRender();
  }

  // ------------------------------------------------------------------ the run
  /** The machine and the blank at time t. */
  show(t) {
    const r = rollsAt(this.plan, t);
    this.model.set({ rollAngle: r.fed / (this.model.params.topDia / 2), back: { x: r.back.x, z: this.pz + r.back.z } });
    this.updateMesh(r);
    this.updateTag(r);
    this.syncPanel(t, r);
    this.vp.requestRender();
  }

  /** The blank for a run state: rebuilt in place (new buffers only if the point count has to grow). */
  updateMesh(r) {
    const plan = this.plan, round = this.round;
    const path = rolledPath({ length: plan.blank, radius: plan.R, fed: r.fed });
    this.count = Math.max(this.count, path.length);
    const m = stripMesh(path, round.T, round.L, { count: this.count, z0: this.pz });
    const g = this.geo, pos = g.getAttribute('position');
    if (!pos || pos.count !== m.positions.length / 3) {
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
    } else {
      pos.array.set(m.positions);
      pos.needsUpdate = true;
    }
    this.top = topOf(path);
  }

  /** The name tag on the curl: the round and how far round it is. */
  updateTag(r) {
    const t = this.top;
    this.tag.el.firstChild.textContent = `${this.app.fmtLen(this.round.D)} round · ${rolledText(r.frac)}`;
    this.tag.set([t[0], 0, this.pz + t[1] + this.round.T / 2 + 3]);
  }

  /** Where a check's pin goes and the time the run is played to: from the check's `where`. */
  spot(where) {
    const p = this.model.params, plan = this.plan, half = Math.max(p.rollLength, this.round.L) / 2;
    switch (where) {
      case 'rolls': return { at: [0, -half, this.pz + p.topDia + 1], t: plan.tSet };
      case 'back': return { at: [plan.back.x, -half, this.pz + plan.back.z + p.backDia / 2 + 1], t: plan.tSet };
      case 'seam': return { at: [0, 0, this.pz + p.topDia + 1], t: plan.duration };
      default: return {};
    }
  }

  // ------------------------------------------------------------------ the panel
  renderPanel() {
    const round = this.round, plan = this.plan, sp = this.speeds, p = this.panel;
    const fmt = (v) => this.app.fmtLen(v);
    const back = plan.back;
    const backText = `${fmt(back.x)} past the pinch, ${Math.abs(back.z) < 1 / 32 ? 'level' : `${fmt(Math.abs(back.z))} ${back.z < 0 ? 'below' : 'above'}`}`;
    const feedText = `${Math.round((sp.feed / 12) * 10) / 10} ft/min · ${sp.fromShop.feed ? 'Shop Machines' : 'generic'}`;
    p.setTitle('ROLLS');
    const checks = this.checks.map((c) => ({ key: c.key, sev: c.sev, text: c.text, full: c.full, ...(c.where ? this.spot(c.where) : {}) }));
    this.why = hint('');
    const rows = checkRows(checks, { onPick: (c) => this.pick(c) });
    this.speedCtl = speedSeg([1, 4], this.player.speed, (k) => this.player.setSpeed(k));
    this.status = h('span', { class: 'bs-where' });
    this.draw = h('div', { class: 'sp-draw' });
    this.drawNote = hint('');
    fill(p.body,
      infoRows([
        ['Machine', this.machineText()],
        ['Round', `${round.source === 'piece' ? `${round.name} · ` : ''}${fmt(round.D)} x ${fmt(round.L)} · ${round.gauge}`, 'Diameter x length of the duct, and the sheet it is made of'],
        ['Blank', `${fmt(plan.blank)} x ${fmt(round.L)}`, 'Around the round x along the rolls: pi x (diameter + thickness), the duct\'s length across'],
        ['Back roll', backText, 'Where the back roll is set for this diameter (forming.json: typical roll sizes, to confirm on the shop\'s own rolls)'],
        ['Feed', feedText],
        ['Time', clock(plan.duration)],
      ]),
      round.note ? hint(round.note) : null,
      section('SIDE VIEW', this.draw, this.drawNote),
      section('CHECKS', rows.el, this.why),
      runSection(
        h('div', { class: 'btn-row' },
          button('Run', 'tl-play', () => this.player.play(), false, 'Play the run (Space)', { primary: true }),
          button('Step', 'tl-next', () => this.player.next(), false, 'To the next mark (→)'),
          button('Stop', 'shop-stop', () => this.player.first(), false, 'Stop and go back to the start'),
          this.speedCtl.el),
        this.status),
    );
    this.checkUi = rows;
    this.why.style.display = 'none';
    p.show();
    this.syncPanel(this.player.t);
  }

  /** The status line, the side view (the curl so far) and the speed buttons. */
  syncPanel(t, r = rollsAt(this.plan, t)) {
    if (!this.status) return;
    const plan = this.plan, round = this.round, fmt = (v) => this.app.fmtLen(v);
    const where = r.phase === 'set' ? 'Setting the back roll' : cap(rolledText(r.frac));
    this.status.textContent = `${where} · ${clock(t)} / ${clock(plan.duration)}`;
    const markup = sideDrawing(plan, round, this.rolls, r);
    if (markup !== this.lastDraw) { this.lastDraw = markup; this.draw.innerHTML = markup; }
    if (r.phase === 'set') this.drawNote.textContent = `Setting the back roll for a ${fmt(round.D)} round`;
    else if (r.fed <= 1e-9) this.drawNote.textContent = `Ready to feed: the ${fmt(plan.blank)} blank is at the pinch`;
    else if (r.phase === 'done') this.drawNote.textContent = `Closed: all ${fmt(plan.blank)} of the blank is fed`;
    else this.drawNote.textContent = `${cap(rolledText(r.frac))}: ${fmt(r.fed)} of ${fmt(plan.blank)} fed`;
    this.speedCtl?.set(this.player.speed);
  }

  onPlayer(ev) { if (ev === 'state' || ev === 'load') this.syncPanel(this.player.t); }

  /** A check picked: its pin, its words, and the run played to where it matters. */
  pick(c) {
    this.clearPins();
    if (!c) { this.why.style.display = 'none'; return; }
    this.why.textContent = c.full || c.text;
    this.why.style.display = '';
    if (c.at) this.pin(c.at, c.sev === 'error' ? 'error' : c.sev === 'warn' ? 'warn' : 'info');
    if (Number.isFinite(c.t)) { this.player.pause(); this.player.seek(c.t); }
    this.vp.requestRender();
  }

  renderBar() {
    const round = this.round, fmt = (v) => this.app.fmtLen(v);
    this.ws.bar.showScrubber({ name: 'Rolls', right: `${fmt(round.D)} round x ${fmt(round.L)} · ${round.gauge}` });
  }

  stop() {
    this.clearScene();
    this.status = null;
    if (this.cut) { this.cut.visible = this.cutWas; this.cut = null; }
    super.stop();
  }
}
