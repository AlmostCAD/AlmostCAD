// SHOP workspace: BEND SEQUENCE - a part bent on the press brake, step by step. The part is folded from its flat blank
// (fold.js), the order, the back gauge, the tons and what would hit the ram, the die or the fingers come from the planner
// (brake.js); this plays the plan on the brake model: the back gauge runs to its setting, the part is placed on the die
// (turned over or end for end when the plan says so), the ram comes down and the bend closes, the ram goes back up.
//   The part: a piece of the job (its blank with the most bends: a sheet metal part's flat pattern from the kernel, a duct
//   fitting's JDuctCAM blanks, approximate blanks), or the SAMPLE "Plenum side" (samplePart()).
//   The brake: the die for the part's thickness (the shop's V die, else the 8 x T estimate); a box or a pan, whose
//   flanges stand at the ends of a bend, gets a sectional punch no longer than that bend.
//   Panels: BEND SEQUENCE (steps, checks, Play / Step / Reset) and BEND PROFILE (the cross-section through the bend
//   being made: punch, die, part, back gauge, how far the part stays from the ram).
import * as THREE from 'three';
import { h, iconEl } from '../../ui/dom.js';
import { COLORS } from '../../view/viewport.js';
import { STANDARDS } from '../../sheet/rules.js';
import { dieFor, machinesOf } from '../../fab/rules.js';
import { Sim, simMat } from './base.js';
import { prepareFold, foldMesh, bendFrame } from '../fold.js';
import { planBends, stateAt, timeline } from '../brake.js';
import { pieceFlats, bendOnLine, loopPoints } from '../pieces.js';
import { infoRows, section, button, speedSeg, checkRows, stepRows, hint, fill, runSection, shopPanel } from '../panel.js';
import { planeAt, slicePositions, sliceGeometry, chainSegments, boundsOf, distance, shifted, pick } from '../section.js';

// ---------------------------------------------------------------- the sample part
/** The sample's sizes (inches): a plenum side, 48 long, 20 ga galvanized. */
export const SAMPLE = { name: 'Plenum side', gauge: '20', length: 48, panel: 8, flange: 1.5, hem: 0.5, lip: 0.5 };

/**
 * The sample part "Plenum side" as a flat blank fold.js takes: 48" long, 20 ga galvanized (the thickness from the
 * galvanized gauge table, the radius and K-factor from the standards' template), an 8" panel with a 1-1/2" flange up on
 * each long side, a 1/2" hem on the end of one flange and a 1/2" return on the end of the other: 4 bends (three 90° up,
 * one 180° hem). The bend lines run along the length; the strips run across y from the hem's tail to the return.
 *   -> { name, metal, material, gauge, outer, holes, bends, T, K, R, W (x), H (y), stationary }
 */
export function samplePart() {
  const S = SAMPLE;
  const galv = STANDARDS.materials.find((m) => m.id === 'galv');
  const T = galv.gauges.find(([g]) => g === S.gauge)[1], K = STANDARDS.templates.kFactor, R = T;
  const strip = (angle, r) => (angle * Math.PI / 180) * (r + K * T);       // bend allowance = the strip's width in the flat
  const bends = [];
  let y = 0;
  const leg = (len) => { y += len; };
  const bend = (angle, r) => {                                           // a bend whose strip starts at y
    const ba = strip(angle, r), line = y + ba / 2;
    bends.push(bendOnLine([0, line, S.length, line], { T, R: r, K, angle, up: true }));
    y += ba;
  };
  leg(S.hem); bend(180, 0);                                              // the hem is flattened shut: no radius
  leg(S.flange); bend(90, R);
  leg(S.panel); bend(90, R);
  leg(S.flange); bend(90, R);
  leg(S.lip);
  // the hem's tail is the stationary panel: the plan then bends the outer bends first and the hem last, which is how a
  // plenum side is made (a hem on a flange of a standing panel would swing the panel into the ram)
  return {
    name: S.name, metal: `${S.gauge} ga galvanized`, material: 'Galvanized', gauge: S.gauge,
    outer: [[0, 0], [S.length, 0], [S.length, y], [0, y]], holes: [], bends, T, K, R, W: S.length, H: y,
    stationary: [S.length / 2, S.hem / 2],
  };
}

// ---------------------------------------------------------------- reading the folded part
/** The flat leg on each side of every bend: [{ to, from }], inches from the edge of the bend strip to the far end of the panel next to it. */
export function legsOf(model) {
  const flat = foldMesh(model, [], null), P = flat.positions;
  return model.bends.map((b, k) => {
    const f = bendFrame(model, [], k), dir = [f.y[0] * f.toDir, f.y[1] * f.toDir];
    const reach = (panel, sign) => {
      let far = 0;
      for (const t of model.panelTris[panel]) {
        for (let q = 0; q < 3; q++) {
          const i = 9 * t + 3 * q;
          far = Math.max(far, sign * ((P[i] - f.o[0]) * dir[0] + (P[i + 1] - f.o[1]) * dir[1]));
        }
      }
      return Math.max(0, far - b.ba / 2);
    };
    return { to: reach(b.to, 1), from: reach(b.from, -1) };
  });
}

/** A blank as fold.js takes it: its outline as a polygon, the cut-outs, the bends, the thickness (a stationary point when it has one). */
export function foldInput(flat, { kernel = false } = {}) {
  return {
    outer: loopPoints(flat.outer), holes: (flat.holes || []).map((l) => loopPoints(l)), bends: flat.bends || [], T: flat.T,
    // a kernel flat is laid out on its stationary face's centre; the other blanks take their largest panel
    stationary: flat.stationary || (kernel ? null : [1e9, 1e9]),
  };
}

/** How many bends a blank has that the brake makes (angle over 0). */
export const bendCount = (flat) => (flat?.bends || []).filter((b) => b.angle > 0).length;

// ---------------------------------------------------------------- the punch
const PUNCHES = new WeakMap();   // brake model -> the punch and holder as they were built

/**
 * Shorten the brake's punch (and its holder) to `length` inches, centred on the die, or put them back (length null).
 * A sectional punch is how a box or a pan is bent: the flanges standing at the ends of the bend go between its ends.
 */
export function setPunch(brake, length) {
  const { punch, punchHolder } = brake.parts;
  if (!PUNCHES.has(brake)) {
    for (const m of [punch, punchHolder]) if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    const w = (m) => m.geometry.boundingBox.max.x - m.geometry.boundingBox.min.x;
    PUNCHES.set(brake, { punch: { sx: punch.scale.x, px: punch.position.x, w: w(punch) }, holder: { sx: punchHolder.scale.x, w: w(punchHolder) } });
  }
  const was = PUNCHES.get(brake);
  if (!(length > 0)) {
    punch.scale.x = was.punch.sx; punch.position.x = was.punch.px; punchHolder.scale.x = was.holder.sx;
  } else {
    const L = Math.min(length, was.punch.w);                  // the punch blade runs from 0 to its length along x
    punch.scale.x = L / was.punch.w; punch.position.x = -L / 2;
    punchHolder.scale.x = L / was.holder.w;
  }
  brake.group.updateMatrixWorld(true);
}

/** The length of the punch on the brake now: the full one (null) or a sectional one. */
export function punchLength(brake) {
  const was = PUNCHES.get(brake);
  if (!was || Math.abs(brake.parts.punch.scale.x - was.punch.sx) < 1e-9) return null;
  return Math.round(was.punch.w * brake.parts.punch.scale.x * 1e6) / 1e6;
}

const ramErrors = (plan) => plan.checks.filter((c) => c.id === 'ram' && c.sev === 'error');
const quarter = (v) => Math.floor(v * 4 + 1e-9) / 4;          // punch sections come in quarter inches

/**
 * Plan the bends of a folded part on a brake. When a flange hits the ram or the punch, a sectional punch is tried: as
 * long as one of the bends that hit (the longest first), so the flanges standing at that bend's ends go between its ends;
 * it stays on the brake when it clears more of them than the full punch did. -> { plan, punch: null | length }
 */
export function planOnBrake(model, brake, opts) {
  setPunch(brake, null);
  let best = { plan: planBends(model, { brake, ...opts }), punch: null };
  const lengths = [...new Set(ramErrors(best.plan).map((c) => quarter(model.bends[best.plan.steps[c.step].bend].length)))]
    .filter((L) => L >= 1).sort((a, b) => b - a);
  for (const L of lengths) {
    if (!ramErrors(best.plan).length) break;
    setPunch(brake, L);
    const plan = planBends(model, { brake, ...opts });
    if (ramErrors(plan).length < ramErrors(best.plan).length) best = { plan, punch: L };
  }
  setPunch(brake, best.punch);                                // each plan was made with the punch it was tried with
  return best;
}

// ---------------------------------------------------------------- the words
/** Inches as a tape reads them (nearest 1/16, a mixed number with a hyphen: 1-1/2"): the words below take any formatter. */
export function inchText(v) {
  const n = Math.round(Math.abs(v) * 16), whole = Math.floor(n / 16);
  let num = n % 16, den = 16;
  while (num && num % 2 === 0) { num /= 2; den /= 2; }
  const body = !num ? String(whole) : whole ? `${whole}-${num}/${den}` : `${num}/${den}`;
  return `${v < 0 && n ? '-' : ''}${body}"`;
}

/** An angle the way the planner writes it: 90°, 37.5°. */
export const degText = (a) => `${Math.abs(a - Math.round(a)) < 0.05 ? Math.round(a) : a.toFixed(1)}°`;

/**
 * The steps of a plan as the shop counts bends: a hem's pre-bend and its flattening are one bend.
 * -> [{ first, last, bend, hem }]: the plan steps first..last make bend `bend`.
 */
export function bendSteps(plan) {
  const out = [];
  plan.steps.forEach((s, i) => {
    const prev = out[out.length - 1];
    if (s.kind === 'hem-flat' && prev && prev.hem && prev.bend === s.bend) { prev.last = i; return; }
    out.push({ first: i, last: i, bend: s.bend, hem: s.kind !== 'bend' });
  });
  return out;
}

/** For each plan step, the index of the bend (bendSteps) it belongs to. */
export function bendOfStep(groups) {
  const of = [];
  groups.forEach((g, k) => { for (let i = g.first; i <= g.last; i++) of[i] = k; });
  return of;
}

/** How the part is turned for a step: '' / 'turn the part over' / 'turn it end for end' / both. */
export function turnWords(step) {
  const w = [];
  if (step.flip) w.push('turn the part over');
  if (step.endForEnd) w.push('turn it end for end');
  return w.length === 2 ? 'turn the part over and end for end' : w[0] || '';
}

/**
 * What the shop reads of one bend of the plan, from the plan and the folded model (legs = legsOf(model)):
 *   label  the step row ("3 · 90° up · flange 10""), badge (the back gauge), title (the row's tooltip, the whole sentence);
 *          a flange is measured to its outside corner (as drawn, and as the flange check measures it)
 *   chip   the bottom bar's chip ("3 · 90° · 10"", a hem "4 · hem 1/2"")
 *   tag    the part's name tag over the bend [first line, second line]; tagFlat is the hem's second stroke
 *   length the flange the back gauge sets (a hem: the hem's own length)
 */
export function bendWords(plan, model, groups, k, legs, L = inchText) {
  const g = groups[k], s = plan.steps[g.first], b = model.bends[s.bend], n = k + 1, N = groups.length;
  const dir = b.up ? 'up' : 'down', turn = turnWords(s), gauge = `back gauge ${L(s.bgY)}`;
  const head = `Bend ${n} of ${N}`;
  if (g.hem) {
    const len = Math.min(legs[s.bend].to, legs[s.bend].from), open = degText(180 - s.angle);
    return {
      label: `${n} · hem ${L(len)} · ${open} pre-bend`, badge: gauge, chip: `${n} · hem ${L(len)}`, length: len,
      title: `Hem ${L(len)}: pre-bend it to ${open} open, then flatten it shut${turn ? `; ${turn}` : ''}. Back gauge at ${L(s.bgY)}.`,
      tag: [head, `hem ${L(len)} · pre-bend ${open}`], tagFlat: [head, `hem ${L(len)} · flattening`],
    };
  }
  const fl = s.outside ?? s.flange;
  const what = `${degText(s.angle)} ${dir} · flange ${L(fl)}`;
  return {
    label: `${n} · ${what}`, badge: gauge, chip: `${n} · ${degText(s.angle)} · ${L(fl)}`, length: s.flange,
    title: `Bend ${degText(s.angle)} ${dir}, flange ${L(fl)}${turn ? `, ${turn}` : ''}. Back gauge at ${L(s.bgY)}.`,
    tag: [head, what], tagFlat: [head, what],
  };
}

/** Where the plan is, in words: "back gauge to 1-5/8"", "bending 72°", "ram coming down" ... */
export function phaseWords(phase, step, angle, L = inchText) {
  switch (phase) {
    case 'gauge': return `back gauge to ${L(step.bgY)}`;
    case 'place': return step.flip && step.endForEnd ? 'turning the part over and end for end' : step.flip ? 'turning the part over'
      : step.endForEnd ? 'turning the part end for end' : 'placing the part';
    case 'approach': return 'ram coming down';
    case 'bend': return `bending ${degText(angle)}`;
    case 'return': return 'ram going back up';
    case 'remove': return 'taking the part out';
    default: return 'finished';
  }
}

/** The plan's checks as panel rows: the planner's "Step n" counts hem strokes, the panel counts bends. */
export function checkList(plan, groups) {
  const of = bendOfStep(groups);
  return plan.checks.map((c, i) => ({
    key: `${c.id}-${i}`, id: c.id, sev: c.sev, at: c.at, step: c.step, bend: c.step === null || c.step === undefined ? null : of[c.step],
    text: c.text.replace(/\bStep (\d+)\b/g, (m, n) => `Step ${(of[n - 1] ?? n - 1) + 1}`),
  }));
}

// ---------------------------------------------------------------- the cross-section of the bend
const WALL = 1 << 30;           // the section tag of an end face (a wall of the folded part)
const MID = planeAt('x', 0);     // the plane through the middle of the bend being made (the pose puts it at x = 0)

/**
 * The brake cut by the plane x = 0 of its model (through the middle of the bend on the die): u = y, v = z, each section
 * as segments [u0, v0, u1, v1, ...]. punch, holder, beam move with the ram; die, dieHolder, bed stand; finger is cut at
 * its own x and moves with the back gauge. base = the ram, bgY, bgZ the machine stood at when it was cut.
 */
export function sliceBrake(brake) {
  brake.group.updateMatrixWorld(true);
  const toModel = new THREE.Matrix4().copy(brake.group.matrixWorld).invert();
  const P = brake.parts, st = brake.state || {};
  const matrixOf = (mesh) => new THREE.Matrix4().multiplyMatrices(toModel, mesh.matrixWorld);
  const cut = (mesh, plane = MID) => (mesh?.geometry ? sliceGeometry(mesh.geometry, matrixOf(mesh), plane).segs : new Float64Array(0));
  const finger = P.fingers?.children?.[0];
  let fx = 0;
  if (finger?.geometry) {
    finger.geometry.computeBoundingBox();
    const bb = finger.geometry.boundingBox;
    fx = new THREE.Vector3((bb.min.x + bb.max.x) / 2, 0, 0).applyMatrix4(matrixOf(finger)).x;
  }
  return {
    base: { ram: st.ram ?? 0, bgY: st.bgY ?? 0, bgZ: st.bgZ ?? 0 },
    dieTop: brake.frames.die.axis[2], V: brake.frames.die.V,
    punch: cut(P.punch), holder: cut(P.punchHolder), beam: cut(P.ramBeam),
    die: cut(P.die), dieHolder: cut(P.dieHolder), bed: cut(P.bed), finger: cut(finger, planeAt('x', fx)),
  };
}

/** The folded part's section through the middle of the bend: segments with a tag (the triangle's panel id, or -(bend + 1) in a strip, WALL at an end face). */
export function sectionOfPart(fold, positions, pose) {
  const reg = fold.triRegion, nT = reg.length;
  return slicePositions(positions, MID, { matrix: pose, tag: (t) => (t < nT ? reg[t] : t < 2 * nT ? reg[t - nT] : WALL) });
}

/**
 * The box the drawing shows (inches: u across, v up) in a window of `win` pixels: the die and its shoulders, the back
 * gauge finger, and as much of the part as fits at a scale of `minScale` to `maxScale` pixels per inch (a long part is
 * cut off `reach` from the bend); from a little under the die top up, as far as the window's height reaches. `keep` is a
 * box that must be in view whatever the scale (where the part hits something).
 */
export function profileBounds(box, { V, bgY, dieTop, win, reach = 8, minScale = 10, maxScale = 30, keep = null }) {
  const side = V / 2 + 2.5;
  let left = Math.max(side, Math.min(box ? 0.8 - box.u0 : 0, reach));
  let right = Math.max(side, bgY + 3.2, Math.min(box ? box.u1 + 0.8 : 0, reach));
  const v0 = dieTop - 2.6;
  if (keep) { left = Math.max(left, 0.8 - keep.u0); right = Math.max(right, keep.u1 + 0.8); }
  let s = Math.min(maxScale, Math.max(minScale, win.w / (left + right)));
  if (keep) s = Math.min(s, win.h / Math.max(1, keep.v1 + 1.2 - v0));
  return { u0: -left, u1: right, v0, v1: v0 + win.h / s };
}

/** The scale and the origin that fit a box (inches) into a window (pixels), centred: x = ox + u * s, y = oy - v * s. */
export function fitView(c, win) {
  const w = Math.max(1e-6, c.u1 - c.u0), hh = Math.max(1e-6, c.v1 - c.v0);
  const s = Math.min(win.w / w, win.h / hh);
  return { s, ox: win.x + (win.w - w * s) / 2 - c.u0 * s, oy: win.y + (win.h - hh * s) / 2 + c.v1 * s };
}

/** The box around two boxes (either may be null). */
export function unionBox(a, b) {
  if (!a || !b) return a || b || null;
  return { u0: Math.min(a.u0, b.u0), v0: Math.min(a.v0, b.v0), u1: Math.max(a.u1, b.u1), v1: Math.max(a.v1, b.v1) };
}

/** The gauge a metal's name says ("20 ga Galvanized" -> "20 ga"), or ''. */
export const gaugeOf = (metal) => { const m = /(\d+)\s*ga\b/i.exec(metal || ''); return m ? `${m[1]} ga` : ''; };

// ---------------------------------------------------------------- the simulation
const ARC_STEPS = 8;            // lines inside each bend strip of the folded part
const EDGE = { mat: null };     // the part's edges: one plain line material for every part
const edgeMat = () => EDGE.mat || (EDGE.mat = new THREE.LineBasicMaterial({ color: COLORS.edge }));
const HIT_WORDS = { ram: 'the ram', punch: 'the punch', die: 'the die', bed: 'the bed', fingers: 'the back gauge', frames: 'the side frame' };
const CHECK_PARTS = { ram: ['ram', 'punch'], die: ['die', 'bed'], fingers: ['fingers'], length: ['frames'] };   // what each check's hits are made of
const tonText = (t) => (t < 10 ? t.toFixed(1) : String(Math.round(t)));
const VB = { w: 340, h: 196 };                      // the profile drawing's own units (about the pixels of the panel)
const WIN = { x: 6, y: 22, w: 328, h: 168 };        // the part of it the section is drawn in
const svgEl =(tag, attrs = {}, ...kids) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const c of kids) if (c) e.append(c);
  return e;
};

export class BendSim extends Sim {
  static id = 'bend';
  static title = 'BEND SEQUENCE';
  static types = ['brake'];
  static runLabel = 'Bend Sequence';
  static tip = 'Play the bends of a part on this press brake: the order, the back gauge, the tons, and what the part would hit';
  static zoom = 0.5;
  static minW = 340;

  get flowSpeed() { return 4; }

  /** Inches as the panel writes them: the app's own format, a mixed number with a hyphen (1-1/2"). */
  L = (v) => this.app.fmtLen(v, { denom: 16 }).replace(/^(-?\d+) (\d+\/\d+)/, '$1-$2');

  async start() {
    this.alive = true;
    this.offs = [];
    this.hitPins = new Map();
    this.buf = {};
    this.tmp = {};
    this.note = '';
    this.flatInfo = '';
    if (!this.model) return false;
    await this.source();
    if (!this.alive || this.dead) return false;
    this.build({ focus: true });
    this.offs.push(this.app.on('prefs', () => { if (this.alive) this.reload(); }));
    return true;
  }

  /**
   * The blanks to bend: a piece of the job (its flat blanks that have bends, the one with the most first), the part given
   * in opts.part (a flat of the same shape), or the sample "Plenum side".
   */
  async source() {
    const o = this.opts;
    this.origin = o.part ? 'part' : o.piece ? 'piece' : 'sample';
    this.blankIdx = 0;
    if (this.origin === 'sample') { this.blanks = [{ flat: samplePart(), kernel: false }]; return; }
    if (this.origin === 'part') { this.blanks = [{ flat: o.part, kernel: false }]; return; }
    const r = await pieceFlats(this.app, o.piece);
    if (!this.alive) return;
    this.note = r.note || '';
    this.blanks = r.flats.filter((f) => bendCount(f) > 0).sort((a, b) => bendCount(b) - bendCount(a)).map((flat) => ({ flat, kernel: r.source === 'kernel' }));
    this.flatInfo = r.flats.length ? `${o.piece.name} is flat: it has no bends to make on the press brake.` : (r.note || `${o.piece.name} has no flat pattern.`);
    if (!r.flats.length) this.note = '';
  }

  /** What the panel says about the part: { name, metal, material, gauge }. */
  meta() {
    const f = this.flat, p = this.opts.piece;
    if (this.origin === 'piece' && p) return { name: p.name, metal: p.metal || '', material: p.material || 'Galvanized', gauge: gaugeOf(p.metal) || this.app.fmtDec(f?.T || p.T || 0, 3) };
    if (!f) return { name: 'Sample part', metal: '', material: 'Galvanized', gauge: '' };
    return { name: f.name, metal: f.metal || '', material: f.material || 'Galvanized', gauge: f.gauge ? `${f.gauge} ga` : this.app.fmtDec(f.T, 3) };
  }

  /** The sample part in place of the piece (a piece with no bends). */
  useSample() {
    this.origin = 'sample';
    this.blanks = [{ flat: samplePart(), kernel: false }];
    this.blankIdx = 0;
    this.note = this.flatInfo = '';
    this.build({ focus: true });
  }

  nextBlank() {
    this.blankIdx = (this.blankIdx + 1) % this.blanks.length;
    this.build({ focus: true });
  }

  /** The prefs changed (the shop's dies, the brake): the floor rebuilt its machines, so the part goes on the new brake. */
  reload() {
    const t = this.player.t;
    this.build({});
    if (this.plan) this.player.seek(t);
  }

  /**
   * Everything that depends on the part: fold it, set the die for its thickness on the brake, plan the bends, draw the
   * part, the profile and the panel, and load the player. A part that is not there (a flat piece) leaves the panel's hint.
   */
  build({ focus = false } = {}) {
    this.clearScene();
    const pickd = this.blanks[this.blankIdx] || null;
    this.flat = pickd?.flat || null;
    this.fold = this.plan = null;
    this.problem = '';
    if (this.flat) {
      try { this.fold = prepareFold(foldInput(this.flat, { kernel: pickd.kernel }), { arcSteps: ARC_STEPS }); }
      catch (e) { this.problem = `Could not fold ${this.flat.name}: ${e.message || e}`; }
    }
    this.die = this.fold ? dieFor(this.flat.T, machinesOf(this.app.prefs).brake) : null;
    this.ws.floor.rebuild(this.machineId, this.die ? { dieV: this.die.V } : {});    // before keepRest(): the new model is the one to put back
    this.keepRest();
    if (this.fold) {
      try { this.makePlan(focus); }
      catch (e) { this.problem = `Could not plan ${this.flat.name}: ${e.message || e}`; this.clearScene(); this.plan = null; }
    }
    if (!this.plan) { this.player.clear(); this.profilePanel().hide(); }
    this.renderPanel();
    this.ws.renderBar();
  }

  /** Plan the bends on this brake and set up everything the player shows. */
  makePlan(focus) {
    const brake = this.model, meta = this.meta();
    const r = planOnBrake(this.fold, brake, { T: this.flat.T, material: meta.material, dieV: this.die.V });
    this.plan = r.plan;
    this.punch = r.punch;
    this.groups = bendSteps(this.plan);
    this.of = bendOfStep(this.groups);
    this.legs = legsOf(this.fold);
    this.words = this.groups.map((g, k) => bendWords(this.plan, this.fold, this.groups, k, this.legs, this.L));
    this.checks = checkList(this.plan, this.groups);
    this.tl = timeline(this.plan);
    this.cur = this.curStep = -1;
    this.progress = '';
    this.buildScene();
    this.sec = sliceBrake(brake);
    this.buildProfile();
    if (focus) this.focus();
    this.player.load({
      duration: this.tl.duration,
      marks: this.groups.map((g, k) => ({ t: this.tl.starts[g.first], label: `Bend ${k + 1}` })),
      apply: (t) => this.show(t),
      label: 'Bends',
      speeds: [1, 4],
      speed: 1,
    });
  }

  /** The camera: the die and the part on it (the part's length sets how far back). */
  focus() {
    const box = new THREE.Box3().setFromObject(this.model.group, false);
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    this.ws.focusMachine(this.machineId, { zoom: Math.min(1, Math.max(24, this.plan.pieceLength * 0.45 + 14) / Math.max(1, r * 0.78)) });
  }

  /** Take away what the last part showed (the machine itself stays as it is). */
  clearScene() {
    if (this.part?.lines) this.part.lines.material = null;           // the shared edge material is not this part's to free
    for (const o of [...this.objects]) this.remove(o);
    for (const l of [...this.labels]) l.remove();
    this.clearPins();
    this.hitPins?.clear();
    this.part = this.tag = this.pv = this.status = this.rowsCtl = this.playBtn = this.speedCtl = null;
    this.st = null;
  }

  /** The folded part (one mesh and its edges, rewritten at every frame) under a group that carries the pose, and the name tag. */
  buildScene() {
    const fold = this.fold, res = foldMesh(fold, fold.bends.map(() => 0), this.buf);
    const attr = (a) => new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.BufferGeometry(), eg = new THREE.BufferGeometry();
    const pos = attr(res.positions), nrm = attr(res.normals), edge = attr(res.edges);
    geo.setAttribute('position', pos);
    geo.setAttribute('normal', nrm);
    eg.setAttribute('position', edge);
    const mesh = new THREE.Mesh(geo, simMat('stock', { metal: 0.6, rough: 0.4 }));
    const lines = new THREE.LineSegments(eg, edgeMat());
    mesh.frustumCulled = lines.frustumCulled = false;               // the buffers change at every frame
    const group = new THREE.Group();
    group.name = 'part';
    group.matrixAutoUpdate = false;
    group.add(mesh, lines);
    this.add(group);
    this.part = { group, mesh, lines, pos, nrm, edge };
    this.tag = this.label(['', ''], [0, 0, this.model.frames.die.axis[2] + 6], 'shop-step');
  }

  // ------------------------------------------------------------------ one frame
  /** The brake, the part and the profile at time t of the plan. */
  show(t) {
    const plan = this.plan, fold = this.fold, P = this.part;
    if (!plan || !P) return;
    const st = stateAt(plan, fold, t, { hits: true });
    this.st = st;
    this.model.set({ ram: st.ram, bgY: st.bgY, bgZ: st.bgZ });
    foldMesh(fold, st.angles, this.buf);
    P.pos.needsUpdate = P.nrm.needsUpdate = P.edge.needsUpdate = true;
    P.group.matrix.fromArray(st.pose);
    P.group.matrixWorldNeedsUpdate = true;
    if (st.step !== this.curStep) this.enterStep(st.step);
    this.moveTag(st);
    this.livePins(st.hits);
    this.drawProfile(st);
    const k = this.of[st.step], last = this.groups[k].last === st.step;
    const done = k - 1 + (last && (st.phase === 'remove' || st.phase === 'done') ? 1 : 0);   // the bends made so far, as the last one's index
    if (`${k}:${done}` !== this.progress) {
      this.progress = `${k}:${done}`;
      this.cur = k;
      this.done = done;
      this.rowsCtl?.setCurrent(k, done);
      this.ws.renderBar();
    }
    this.syncPanel();
    this.vp.requestRender();
  }

  /** A new step of the plan: the tag's words, the profile's title. */
  enterStep(i) {
    this.curStep = i;
    const k = this.of[i], w = this.words[k], lines = i === this.groups[k].first ? w.tag : w.tagFlat;
    if (this.tag) {
      this.tag.el.firstChild.textContent = lines[0];
      this.tag.el.lastChild.textContent = lines[1];
    }
    this.profilePanel().setTitle(`BEND PROFILE · STEP ${k + 1}`);
  }

  /** The name tag rides above the bend being made. */
  moveTag(st) {
    const f = bendFrame(this.fold, st.angles, this.plan.steps[st.step].bend), M = st.pose, o = f.o;
    this.tag.set([M[0] * o[0] + M[4] * o[1] + M[8] * o[2] + M[12], M[1] * o[0] + M[5] * o[1] + M[9] * o[2] + M[13],
      M[2] * o[0] + M[6] * o[1] + M[10] * o[2] + M[14] + 3]);
  }

  /** Pins on what the part touches right now (one for each part of the machine), gone when it lets go. */
  livePins(hits) {
    const seen = new Set();
    for (const hit of hits || []) {
      seen.add(hit.part);
      const pin = this.hitPins.get(hit.part);
      if (pin) pin.set(this.toWorld(hit.at));
      else this.hitPins.set(hit.part, this.pin(hit.at, 'error'));
    }
    for (const [part, pin] of [...this.hitPins]) {
      if (seen.has(part)) continue;
      pin.remove();
      this.pins = this.pins.filter((q) => q !== pin);
      this.hitPins.delete(part);
    }
  }

  /** The moment of a finding: the first moment its part is touched in its step (or where the stroke begins). */
  timeOf(c) {
    if (c.step === null || c.step === undefined) return null;
    const t0 = this.tl.starts[c.step], parts = CHECK_PARTS[c.id];
    if (parts) {
      for (let dt = 1.2; dt <= 3.6; dt += 0.05) {
        const st = stateAt(this.plan, this.fold, t0 + dt, { hits: true });
        if (st.hits.some((q) => parts.includes(q.part))) return t0 + dt;
      }
    }
    return t0 + 1.7;
  }

  // ------------------------------------------------------------------ the BEND PROFILE panel
  profilePanel() {
    let p = this.ws.panels.get('bend-profile');
    if (!p) {
      p = shopPanel(this.app, { id: 'shop-bend-profile', title: 'BEND PROFILE', key: 'shop-bend-profile', minW: 300 });
      p.el.classList.add('card-room');   // below the browser: the tree stops above it, as above an info card
      this.ws.panels.set('bend-profile', p);
    }
    return p;
  }

  /** The drawing: the brake's sections are cut once (here), the part's at every frame. */
  buildProfile() {
    const s = this.sec, panel = this.profilePanel();
    const loops = (segs) => chainSegments(segs, 1e-5);
    this.loops = { punch: loops(s.punch), holder: loops(s.holder), beam: loops(s.beam), die: loops(s.die), dieHolder: loops(s.dieHolder), bed: loops(s.bed), finger: loops(s.finger) };
    this.ramSegs = Float64Array.from([...s.holder, ...s.beam]);
    this.dieBox = boundsOf(s.die);
    this.punchBox = boundsOf(s.punch);
    this.fingerBox = boundsOf(s.finger);
    this.views = new Map();
    const mk = (cls) => svgEl('path', { class: cls });
    const e = { bed: mk('die'), dieHolder: mk('die'), die: mk('die'), finger: mk('tool'), face: mk('gauge'), dim: mk('guide'), part: mk('part fill'),
      beam: mk('tool'), holder: mk('tool'), punch: mk('tool'), mark: svgEl('circle', { class: 'hit', r: 5 }) };
    const g = svgEl('g', { 'clip-path': 'url(#bend-profile-clip)' }, ...Object.values(e));
    const text = Object.fromEntries(['clear', 'punch', 'die', 'gauge', 'left'].map((k) => [k, svgEl('text', k === 'clear' ? { class: 'ok' } : {})]));
    const clip = svgEl('clipPath', { id: 'bend-profile-clip' }, svgEl('rect', { x: WIN.x, y: WIN.y, width: WIN.w, height: WIN.h }));
    const svg = svgEl('svg', { class: 'shop-svg', viewBox: `0 0 ${VB.w} ${VB.h}`, role: 'img', 'aria-label': 'Cross-section of the bend on the die' },
      svgEl('defs', {}, clip), g, ...Object.values(text));
    fill(panel.body, svg);
    this.pv = { svg, e, text, said: {} };
    panel.show();
  }

  /** The scale and the window of a step's drawing: the part's section as the bend begins and when it is made, the die, the gauge. */
  viewFor(i) {
    let v = this.views.get(i);
    if (v) return v;
    const t0 = this.tl.starts[i], s = this.sec;
    let box = null;
    for (const dt of [1.8, 3.05]) {
      const st = stateAt(this.plan, this.fold, t0 + dt);
      const res = foldMesh(this.fold, st.angles, this.tmp);
      box = unionBox(box, boundsOf(sectionOfPart(this.fold, res.positions, st.pose).segs));
    }
    let keep = null;                                          // the places this step's findings are
    for (const c of this.plan.checks) if (c.step === i && c.at) keep = unionBox(keep, { u0: c.at[1], u1: c.at[1], v0: c.at[2], v1: c.at[2] });
    const c = profileBounds(box, { V: s.V, bgY: this.plan.steps[i].bgY, dieTop: s.dieTop, win: WIN, keep });
    v = { ...fitView(c, WIN), c };
    this.views.set(i, v);
    return v;
  }

  /** The two legs of the bend being made, left (the operator's side) first: [{ u0, v0, u, v, len }], from the bend to the free end (the part's flat legs, each standing half the bend's angle up). */
  legEnds(st) {
    const bend = this.plan.steps[st.step].bend, f = bendFrame(this.fold, st.angles, bend), M = st.pose;
    const rot = (a) => [M[0] * a[0] + M[4] * a[1] + M[8] * a[2], M[1] * a[0] + M[5] * a[1] + M[9] * a[2], M[2] * a[0] + M[6] * a[1] + M[10] * a[2]];
    const o = rot(f.o), y = rot(f.y), z = rot(f.z), half = (st.angles[bend] * Math.PI) / 360, c = Math.cos(half), sn = Math.sin(half);
    const end = (dir, len) => ({ u0: o[1] + M[13], v0: o[2] + M[14], u: o[1] + M[13] + len * (c * dir * y[1] + sn * z[1]), v: o[2] + M[14] + len * (c * dir * y[2] + sn * z[2]), len });
    const a = end(f.toDir, this.legs[bend].to), b = end(-f.toDir, this.legs[bend].from);
    return a.u < b.u ? [a, b] : [b, a];
  }

  /** The section at this moment: the brake, the part, how far it stays from the ram (or what it hits), the flange lengths. */
  drawProfile(st) {
    const pv = this.pv, panel = this.profilePanel();
    if (!pv || !panel.shown) return;
    const s = this.sec, view = this.viewFor(st.step), e = pv.e, tx = pv.text, L = this.L;
    const X = (u) => view.ox + u * view.s, Y = (v) => view.oy - v * view.s;
    const d = (list, du = 0, dv = 0) => list.map((l) => `M${l.pts.map(([u, v]) => `${X(u + du).toFixed(1)} ${Y(v + dv).toFixed(1)}`).join('L')}${l.closed ? 'Z' : ''}`).join('');
    const dRam = st.ram - s.base.ram, lp = this.loops;
    e.bed.setAttribute('d', d(lp.bed));
    e.dieHolder.setAttribute('d', d(lp.dieHolder));
    e.die.setAttribute('d', d(lp.die));
    const dY = st.bgY - s.base.bgY, dZ = st.bgZ - s.base.bgZ, fb = this.fingerBox;       // the finger and its face, the one the sheet's edge meets
    e.finger.setAttribute('d', d(lp.finger, dY, dZ));
    const fx0 = X(fb.u0 + dY).toFixed(1), fx1 = X(fb.u0 + dY + 0.35).toFixed(1), fy0 = Y(fb.v0 + dZ).toFixed(1), fy1 = Y(fb.v1 + dZ).toFixed(1);
    e.face.setAttribute('d', `M${fx0} ${fy0}L${fx1} ${fy0}L${fx1} ${fy1}L${fx0} ${fy1}Z`);
    e.beam.setAttribute('d', d(lp.beam, 0, dRam));
    e.holder.setAttribute('d', d(lp.holder, 0, dRam));
    e.punch.setAttribute('d', d(lp.punch, 0, dRam));
    const dimV = s.dieTop - 1.2;
    e.dim.setAttribute('d', `M${X(0).toFixed(1)} ${Y(dimV).toFixed(1)}L${X(st.bgY).toFixed(1)} ${Y(dimV).toFixed(1)}`);
    // the part's section, and its distance from the ram: the strip under the punch tip touches by design and is left out
    const sec = sectionOfPart(this.fold, this.buf.positions, st.pose);
    e.part.setAttribute('d', d(chainSegments(sec.segs, 1e-5)));
    const strip = -(this.plan.steps[st.step].bend + 1);
    const near = distance(pick(sec.segs, sec.tags, (tag) => tag !== strip), shifted(this.ramSegs, 0, dRam));
    const hit = ['ram', 'punch', 'die', 'bed', 'fingers', 'frames'].map((p) => st.hits.find((q) => q.part === p)).find(Boolean);
    const say = (key, text) => { if (pv.said[key] !== text) { pv.said[key] = text; tx[key].textContent = text; } };
    const put = (key, x, y, anchor) => {                      // a label kept inside the drawing, turned round at an edge
      const w = (pv.said[key] || '').length * 5.3;
      let a = anchor;
      if (a === 'start' && x + w > WIN.x + WIN.w) a = 'end';
      else if (a === 'end' && x - w < WIN.x) a = 'start';
      tx[key].setAttribute('x', Math.min(WIN.x + WIN.w - 2, Math.max(WIN.x + 2, x)).toFixed(1));
      tx[key].setAttribute('y', Math.min(WIN.y + WIN.h - 3, Math.max(WIN.y + 9, y)).toFixed(1));
      tx[key].setAttribute('text-anchor', a);
    };
    const step = this.plan.steps[st.step], working = st.phase === 'approach' || st.phase === 'bend' || st.phase === 'return';
    if (hit) {
      say('clear', `hits ${HIT_WORDS[hit.part]}`);
      tx.clear.setAttribute('class', 'hit');
      e.mark.setAttribute('cx', X(hit.at[1]).toFixed(1));
      e.mark.setAttribute('cy', Y(hit.at[2]).toFixed(1));
      e.mark.style.display = '';
    } else {
      say('clear', working ? (near ? `clears the ram ${L(near.d)}` : '') : phaseWords(st.phase, step, st.angles[step.bend], L));
      tx.clear.setAttribute('class', working ? 'ok' : '');
      e.mark.style.display = 'none';
    }
    tx.clear.setAttribute('x', WIN.x + 2);
    tx.clear.setAttribute('y', 14);
    // a hem is pre-bent with an acute punch and flattened with a flat one: the standard punch is drawn dashed, as a stand-in
    e.punch.setAttribute('class', step.kind === 'bend' ? 'tool' : 'guide');
    say('punch', step.kind === 'bend' ? 'punch' : 'hem punch');
    const tipV = s.dieTop + st.ram;
    put('punch', X(this.punchBox.u1) + 5, Y(tipV + 5.5), 'start');
    tx.punch.style.display = Y(tipV) < WIN.y + 6 ? 'none' : '';
    say('die', `die · ${L(s.V)} V`);
    put('die', X(this.dieBox.u0) - 5, Y(s.dieTop - 2.2), 'end');
    say('gauge', `back gauge ${L(st.bgY)}`);
    // in the drawing's lower right corner, under the gauge: clear of the punch however close the gauge sits to it
    put('gauge', WIN.x + WIN.w - 2, WIN.y + WIN.h - 3, 'end');
    const [left] = this.legEnds(st);                           // the flange on the operator's side (the gauge side's is the back gauge's setting)
    say('left', `flange ${L(left.len)}`);
    // the label sits under the end of the leg, or over the leg where it leaves the drawing
    const x0 = X(left.u0), y0 = Y(left.v0), x1 = X(left.u), y1 = Y(left.v);
    const room = (a, b, lo, hi) => (b < lo ? (lo - a) / (b - a) : b > hi ? (hi - a) / (b - a) : 1);
    const at = Math.max(0, Math.min(1, room(x0, x1, WIN.x + 4, WIN.x + WIN.w - 4), room(y0, y1, WIN.y + 4, WIN.y + WIN.h - 4)));
    const wide = (pv.said.left || '').length * 5.3;
    if (at < 1) put('left', x0 + (x1 - x0) * at + 5, y0 + (y1 - y0) * at - 6, 'start');
    else if (x1 - 4 - wide < WIN.x + 2) put('left', x1 + 5, y1 - 6, 'start');      // no room left of the end: above the leg, beside its end
    else put('left', x1 - 4, y1 + 13, 'end');
    tx.left.style.display = working ? '' : 'none';
  }

  /** A finding picked: its pin, and the plan played to where it happens. */
  pick(c) {
    this.clearPins();
    this.hitPins.clear();
    if (c) {
      if (c.at) this.pin(c.at, c.sev === 'error' ? 'error' : c.sev === 'warn' ? 'warn' : 'info');
      const t = this.timeOf(c);
      if (t !== null) { this.player.pause(); this.player.seek(t); }
    }
    this.vp.requestRender();
  }

  // ------------------------------------------------------------------ the BEND SEQUENCE panel
  /** The tooling on the brake: the punch (a sectional one for a box or a pan) and the V die with where its size comes from. */
  toolingText() {
    const V = this.L(this.die.V), punch = this.punch ? `sectional punch ${this.L(this.punch)}` : 'punch';
    if (this.die.from === 'shop') return `${punch} + ${V} V die from Shop Machines`;
    return `${punch} + ${V} V die, estimated at ${+(this.die.V / this.flat.T).toFixed(1)} x T: enter your dies in Shop Machines`;
  }

  tonsText() {
    const need = this.plan.tonsNeeded, rating = this.params.tons;
    return rating > 0 ? `${tonText(need)} of ${tonText(rating)} tons (${Math.round((need / rating) * 100)}%)` : `${tonText(need)} tons`;
  }

  renderPanel() {
    const p = this.panel, plan = this.plan, meta = this.meta();
    p.setTitle(BendSim.title);
    this.status = this.rowsCtl = this.playBtn = this.speedCtl = null;
    this.playing = null;
    if (!plan) {
      fill(p.body,
        infoRows([['Part', [meta.name, meta.metal].filter(Boolean).join(' · ')], ['Machine', this.machineText()]]),
        hint(this.problem || this.flatInfo || 'There is no part to bend.'),
        this.note ? hint(this.note) : null,
        h('div', { class: 'btn-row' }, button('Sample Part', 'shop-bend', () => this.useSample(), false, 'Bend the sample plenum side on this brake')));
      p.show();
      return;
    }
    const steps = stepRows(this.groups.map((g, k) => ({ label: this.words[k].label, badge: this.words[k].badge, icon: 'shop-bend', title: this.words[k].title })),
      { onPick: (k) => this.player.goMark(k) });
    const checks = checkRows(this.checks, { onPick: (c) => this.pick(c) });
    this.rowsCtl = steps;
    this.playBtn = button('Play', 'tl-play', () => this.player.toggle(), false, 'Play the bends (Space)', { primary: true });
    this.speedCtl = speedSeg([1, 4], this.player.speed, (k) => this.player.setSpeed(k));
    this.status = h('span', { class: 'bs-where' });
    const n = this.blanks.length;
    fill(p.body,
      infoRows([
        ['Part', [meta.name, meta.metal, `${this.L(plan.pieceLength)} long`].filter(Boolean).join(' · ')],
        n > 1 ? ['Blank', `${this.flat.name} · ${this.blankIdx + 1} of ${n}`] : null,
        ['Machine', this.machineText()],
        ['Tooling', this.toolingText()],
        ['Tons', this.tonsText()],
      ]),
      this.punch ? hint(`Sectional punch ${this.L(this.punch)}: the flanges standing at the ends of a bend stay outside the punch.`) : null,
      this.die.narrow ? hint('The widest die in Shop Machines is narrow for this thickness.') : null,
      this.note ? hint(this.note) : null,
      section('STEPS', steps.el),
      section('CHECKS', checks.el),
      n > 1 ? section(null, h('div', { class: 'btn-row' }, button('Next Blank', 'shop-bend', () => this.nextBlank(), false, 'Bend the next blank of this piece'))) : null,
      runSection(
        h('div', { class: 'btn-row' }, this.playBtn,
          button('Step', 'tl-next', () => this.player.next(), false, 'To the next bend'),
          button('Reset', 'tl-first', () => this.player.first(), false, 'Back to the first bend'),
          this.speedCtl.el),
        this.status));
    steps.setCurrent(this.cur, this.done);
    p.show();
    this.syncPanel();
  }

  /** Where the plan is: the status line, the speed buttons, the Play button's words. */
  syncPanel() {
    if (!this.status || !this.plan || !this.st) return;
    const st = this.st, step = this.plan.steps[st.step];
    const text = `Step ${this.of[st.step] + 1} of ${this.groups.length} · ${phaseWords(st.phase, step, st.angles[step.bend], this.L)}`;
    if (this.status.textContent !== text) this.status.textContent = text;
    this.speedCtl.set(this.player.speed);
    if (this.playing !== this.player.playing) {
      this.playing = this.player.playing;
      this.playBtn.replaceChildren(iconEl(this.playing ? 'tl-pause' : 'tl-play'), this.playing ? 'Pause' : 'Play');
    }
  }

  onPlayer(ev) {
    if (ev === 'state' || ev === 'end') { this.syncPanel(); this.ws.renderBar(); }
  }

  /** The bottom bar: one chip for each bend (done, the one shown, still to do), the playback buttons, the part. */
  renderBar() {
    const p = this.player, meta = this.meta();
    if (!this.plan) { this.ws.bar.showChips({ name: 'Bends', chips: [], right: meta.name, buttons: {} }); return; }
    const chips = this.groups.map((g, k) => ({
      label: this.words[k].chip, icon: 'shop-bend', title: this.words[k].title, onClick: () => p.goMark(k),
      state: k <= this.done ? 'done' : k === this.cur ? 'active' : 'todo',
    }));
    this.ws.bar.showChips({
      name: 'Bends', chips, playing: p.playing,
      right: [meta.name, meta.gauge, `${this.L(this.plan.pieceLength)} long`].filter(Boolean).join(' · '),
      buttons: {
        first: { title: 'Back to the first bend', fn: () => p.first() },
        prev: { title: 'Back one bend', fn: () => p.prev() },
        play: { title: p.playing ? 'Pause' : 'Play', fn: () => p.toggle() },
        next: { title: 'Next bend', fn: () => p.next() },
        last: { title: 'To the end', fn: () => p.last() },
      },
    });
  }

  stop() {
    this.alive = false;
    for (const off of this.offs || []) off();
    this.offs = [];
    const brake = this.model;
    this.clearScene();
    if (brake) setPunch(brake, null);                                // the same model stays when the die was the generic one
    super.stop();
    this.profilePanel().hide();
    this.ws.floor.rebuild(this.machineId, {});                        // the generic die back
  }
}
