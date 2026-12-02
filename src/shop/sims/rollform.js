// SHOP workspace: ROLL FORMING — one panel run through a roll former (the TDC machine, the Pittsburgh machine, the edger
// or the beader), station by station. The panel lies on the entry table and feeds +x through the stations at the feed
// speed; at every station the edge is bent a little further (forming.js: the profile, its stage windows) and the rolls
// turn with the feed. The ribbon of the panel is rebuilt in place every frame from the cross-section at each x
// (stageAlong's idea, with the bend growing over a short ramp around each roll); the panel lists what is formed, the
// blank it takes, the edge's cross-section at the station under view and the checks (gauge, allowance, length, width).
//   The panel: a duct piece's own sizes (the side this step forms) when the job flow runs the sim, else a sample.
//   The beader presses one bead per pass (one wheel pair): two beads = two passes, the panel pulled back and turned.
//
// Pure helpers (exported, unit tested in Node): panelFor, formPlan, runAt, stationsReached, smoothStage, sectionFor,
// offsetSection, clipSection, panelRows, ribbonMesh, tipOf, rollformChecks, edgeDrawing, gaugeLabel, gaugeOf, shortLabel,
// endFlanges (rolls.js reuses gaugeLabel, gaugeOf, offsetSection and plainFmt).
import * as THREE from 'three';
import { h } from '../../ui/dom.js';
import { Sim, simMat } from './base.js';
import { FORMING, profileOf, profileAllowance, profileShape, panelSection, addBeads, sweepSection, stageAlong, smoothstep } from '../forming.js';
import { shopSpeeds, machineLimit } from '../layout.js';
import { infoRows, section, button, speedSeg, checkRows, hint, fill, runSection } from '../panel.js';
import { clock } from '../player.js';
import { pieceSizes } from '../pieces.js';
import { gaugeT, gaugeTable } from '../../duct/catalog.js';

// ---- display constants (how the run is shown; never a shop number)
/** The sample panel the machines run when no piece is given: 24 ga galvanized, 20" wide, 48" long. */
export const SAMPLE = { W: 20, D: 0, L: 48, ga: 24, material: 'galvanized' };
export const SHOW_W = 28;       // at most this much of the panel's width is drawn (the rest is off the machine's side)
export const RAMP = 3;          // a bend grows over this many inches around each station
export const LEAD = 10;         // the leading edge starts this far before the first station
export const EXIT = 6;          // the run ends when the trailing end is this far past the last station
export const TURN_TIME = 2.4;   // the beader: seconds to pull the panel back and turn it between two beads
export const TURN_BACK = 0.55;  // ... and the part of that time spent pulling it back
const EDGE = { tdc: 'tdc', pittsburgh: 'pittsburgh', edger: 'male-edge', beader: null };
const PHRASE = { tdc: 'TDC flange', pittsburgh: 'Pittsburgh pocket', 'male-edge': 'male edge' };
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const plainFmt = (v) => `${Math.round(v * 10000) / 10000}"`;

// ================================================================== the panel
/**
 * The beads across a panel `across` wide: evenly spaced, no farther apart (nor from the edges) than the beading rule's
 * spacing (forming.json beading, SMACNA's 12 in), two at least (the beader's pass, turn and pass). -> [{ y }]
 */
export function beadsAcross(across) {
  const n = Math.max(2, Math.ceil(across / FORMING.beading.spacing - 1e-9) - 1);
  return Array.from({ length: n }, (_, i) => ({ y: (across * (i + 1)) / (n + 1) }));
}

/** The edge profile a machine forms ('tdc', 'pittsburgh', 'male-edge'), or null (the beader forms beads). */
export const edgeIdOf = (type) => EDGE[type] ?? null;

/** A profile's short name: "Pittsburgh pocket (female)" -> "Pittsburgh pocket". */
export const shortLabel = (profile) => profileOf(profile).label.replace(/\s*\(.*$/, '');

/** A thickness as a galvanized gauge ("24 ga") when it is one, else in inches. */
export function gaugeLabel(T, fmt = plainFmt) {
  const row = gaugeTable('galvanized').find(([, t]) => Math.abs(t - T) <= 0.0006);
  return row ? `${row[0]} ga` : fmt(T);
}

/** How many of a duct's two ends take a TDC / TDF flange (0, 1 or 2). */
export function endFlanges(piece) {
  const o = piece?.duct?.o || {};
  return ['endA', 'endB'].filter((k) => o[k] === 'tdc' || o[k] === 'tdf').length;
}

/** The gauge of a piece as the shop says it: from its metal text ("24 ga Galvanized"), else from its thickness. */
export function gaugeOf(piece, T) {
  const m = /(\d+)\s*ga\b/i.exec(piece?.metal || '');
  return m ? `${m[1]} ga` : gaugeLabel(T);
}

/**
 * The panel a roll former runs, from the piece the job flow hands over (a straight rectangular duct: the side the step
 * forms) or the sample. All inches.
 *   TDC        the flange forms on the panel's END edge: the panel runs along W + D (an L piece), its length L across
 *   Pittsburgh the long edge L runs along the feed, one side W across
 *   edger      (the male edge, the same way)
 *   beader     W across, L along; beads evenly across, no farther apart than the beading rule's spacing (two at least)
 * The blank is wider than the body by the edge's allowance (forming.json): across = body + allowance.
 * -> { type, source: 'piece' | 'sample', name, edge, flanges, allowance, body, across, along, T, gauge, beads, note }
 */
export function panelFor(type, piece = null) {
  if (!(type in EDGE)) throw new Error(`rollform: ${type} is not a roll former`);
  const s = piece ? pieceSizes(piece) : null;
  const fits = s && !s.round && s.W > 0 && s.L > 0 && (type !== 'tdc' || s.D > 0);
  let note = '';
  if (piece && !fits) {
    note = s?.round ? `${piece.name} is round duct: this machine forms flat panels, round duct goes through the Rolls. Showing a sample panel.`
      : `${piece.name} has no panel sizes for this machine. Showing a sample panel.`;
  }
  const real = !!fits;
  const W = real ? s.W : SAMPLE.W, D = real ? s.D || 0 : SAMPLE.D, L = real ? s.L : SAMPLE.L;
  const T = real && piece.T > 0 ? piece.T : gaugeT(SAMPLE.material, SAMPLE.ga);
  const edge = EDGE[type];
  const ends = real ? endFlanges(piece) : 0;
  const tdcA = profileAllowance('tdc');
  const flanges = type === 'tdc' ? Math.max(1, ends) : 0;
  const endLength = real ? ends * tdcA : 0;               // flange allowances on the panel's two ends
  const allowance = type === 'tdc' ? flanges * tdcA : edge ? profileAllowance(edge) : 0;
  const body = type === 'tdc' ? L : W;
  const across = body + allowance;
  const along = type === 'tdc' ? W + D : L + endLength;
  const beads = type === 'beader' ? beadsAcross(across) : null;
  return {
    type, source: real ? 'piece' : 'sample', name: real ? piece.name : 'Sample panel', edge, flanges, allowance, body, across, along,
    T, gauge: real ? gaugeOf(piece, T) : gaugeLabel(T), beads, note,
  };
}

// ================================================================== the run
/**
 * The stage (0..1) of the panel's section at `at` (inches past the first station): forming.js's stageAlong made smooth.
 * Every station adds 1 / n of the forming and does it over `ramp` inches around the roll, so a section is flat before
 * the first station, final after the last, and holds its shape between two stations.
 * @param {number} at where the section is, from the first station
 * @param {number[]} stations the stations from the first (0, 11, 22 ...)
 * @param {number} [ramp=RAMP] inches
 */
export function smoothStage(at, stations, ramp = RAMP) {
  if (!stations.length) return 0;
  let s = 0;
  for (const st of stations) s += smoothstep((at - st) / ramp + 0.5);
  return s / stations.length;
}

/**
 * The run in time. The panel's leading edge starts LEAD before the first station and travels at the feed speed until the
 * trailing end is EXIT past the last. A beader pass per bead, the panel pulled back and turned between two of them.
 * @param {{along: number, stations: number[], speed: number, passes?: number}} run along = the panel's length along the
 *   feed, stations = the machine's station positions (frames.pass.stations), speed in inches a minute
 * @returns {{x0, rel, n, spacing, ramp, v, travel0, travel1, passTime, turn, passes, duration, marks}} v in inches a
 *   second; travel = how far the leading edge is past the first station; marks = where the leading edge reaches a station
 */
export function formPlan({ along, stations, speed, passes = 1 }) {
  const x0 = stations[0] ?? 0;
  const rel = stations.map((x) => x - x0);
  const n = rel.length;
  const spacing = n > 1 ? rel[n - 1] / (n - 1) : 0;
  const ramp = n > 1 ? Math.min(RAMP, 0.6 * spacing) : RAMP;
  const v = speed / 60;
  const travel0 = -LEAD;
  const travel1 = (rel[n - 1] ?? 0) + along + EXIT;
  const passTime = (travel1 - travel0) / v;
  const turn = passes > 1 ? TURN_TIME : 0;
  const duration = passes * passTime + (passes - 1) * turn;
  const marks = [];
  for (let j = 0; j < passes; j++) {
    rel.forEach((r, k) => marks.push({
      t: j * (passTime + turn) + (r - travel0) / v, pass: j, station: k + 1,
      label: passes > 1 ? `Bead ${j + 1} · Station ${k + 1}` : `Station ${k + 1}`,
    }));
  }
  return { x0, rel, n, spacing, ramp, v, travel0, travel1, passTime, turn, passes, duration, marks };
}

/**
 * Where the panel is at time t: { pass, travel, phase }. phase 'feed' = going through the stations; 'back' = the beader's
 * panel being pulled back to the entry (travel falls to the start); 'turn' = turned and waiting for the next bead.
 */
export function runAt(plan, t) {
  const tt = clamp(Number.isFinite(t) ? t : 0, 0, plan.duration);
  const cycle = plan.passTime + plan.turn;
  const j = plan.passes > 1 ? Math.min(plan.passes - 1, Math.floor(tt / cycle + 1e-12)) : 0;
  const local = tt - j * cycle;
  if (local <= plan.passTime + 1e-9) return { pass: j, travel: plan.travel0 + plan.v * Math.min(local, plan.passTime), phase: 'feed' };
  const u = (local - plan.passTime) / plan.turn;
  if (u < TURN_BACK) {
    const k = smoothstep(u / TURN_BACK);
    return { pass: j, travel: plan.travel1 + (plan.travel0 - plan.travel1) * k, phase: 'back' };
  }
  return { pass: j + 1, travel: plan.travel0, phase: 'turn' };
}

/** How many stations the leading edge has reached when it is `travel` past the first (stageAlong of the leading edge, times n). */
export const stationsReached = (plan, travel) => Math.round(stageAlong(1, { length: 1, travel, stations: plan.rel }) * plan.n);

// ================================================================== sections and the ribbon
/**
 * A polyline offset by d to its left (a path going +y with z up has up on its left), corners mitred (a mitre never
 * longer than twice d). Segments of no length (a fold not yet closed) take the normal of their neighbour.
 * @param {number[][]} pts [[y, z], ...]
 * @param {number} d inches, + to the left
 * @returns {number[][]} the same number of points
 */
export function offsetSection(pts, d) {
  const n = pts.length;
  if (n < 2) return pts.map((p) => [p[0], p[1]]);
  const nm = [];
  for (let i = 0; i + 1 < n; i++) {
    const dy = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], len = Math.hypot(dy, dz);
    nm.push(len > 1e-9 ? [-dz / len, dy / len] : null);
  }
  for (let i = 0; i < nm.length; i++) {
    if (nm[i]) continue;
    for (let k = 1; k < nm.length && !nm[i]; k++) nm[i] = nm[i - k] || nm[i + k] || null;
    nm[i] = nm[i] || [0, 1];
  }
  return pts.map((p, i) => {
    if (i === 0) return [p[0] + d * nm[0][0], p[1] + d * nm[0][1]];
    if (i === n - 1) return [p[0] + d * nm[n - 2][0], p[1] + d * nm[n - 2][1]];
    const a = nm[i - 1], b = nm[i];
    const mx = a[0] + b[0], mz = a[1] + b[1], ml = Math.hypot(mx, mz);
    if (ml < 1e-9) return [p[0] + d * a[0], p[1] + d * a[1]];
    const ux = mx / ml, uz = mz / ml;
    const k = d / Math.max(ux * a[0] + uz * a[1], 0.5);
    return [p[0] + k * ux, p[1] + k * uz];
  });
}

/**
 * A section cut at y = yMin: the points before it go, a point on the cut takes their place (so the point count is the
 * same while only the flat body is cut). A section that starts past yMin is left as it is.
 */
export function clipSection(pts, yMin) {
  const i = pts.findIndex((p) => p[0] >= yMin - 1e-9);
  const out = pts.map((p) => [p[0], p[1]]);
  if (i <= 0) return out;
  const [ya, za] = pts[i - 1], [yb, zb] = pts[i];
  const rest = out.slice(i);
  if (yb - yMin > 1e-9) rest.unshift([yMin, za + ((zb - za) * (yMin - ya)) / (yb - ya)]);
  return rest;
}

/**
 * The panel's cross-section on the machine at a stage (0..1): [[y, z], ...] from the lowest y up, the middle of the
 * sheet. The reference line of the pass (the free edge of an edge machine, the bead's centre on the beader) lies on
 * y = frame.y; the sheet lies on the entry table (its underside at frame.z); at most SHOW_W of the width is kept.
 * The beader's pass p presses bead p (the earlier beads are in); the panel is turned so the smaller side of the
 * panel reaches toward the stand.
 * @param {object} panel from panelFor
 * @param {number} pass the pass (the bead), 0 for an edge machine
 * @param {number} stage 0..1
 * @param {{y: number, z: number}} frame the machine's frames.pass
 */
export function sectionFor(panel, pass, stage, frame) {
  const T = panel.T;
  let sec, ref = panel.across, flip = false;
  if (panel.beads) {
    sec = panelSection({ width: panel.across, T }, {}, {});
    if (pass > 0) sec = addBeads(sec, panel.beads.slice(0, pass), 1);
    sec = addBeads(sec, [panel.beads[pass]], stage);
    ref = panel.beads[pass].y;
    flip = ref < panel.across / 2;
  } else {
    sec = panelSection({ width: panel.across, T }, { right: panel.edge }, { right: stage });
  }
  const pts = sec.map(([y, z]) => [frame.y + (flip ? ref - y : y - ref), frame.z + T / 2 + z]);
  if (flip) pts.reverse();
  return clipSection(pts, frame.y - SHOW_W);
}

/** The rows of a ribbon along the panel: positions 0..along no more than `step` apart (and no more than `max` rows). */
export function panelRows(along, { step = 0.25, max = 700 } = {}) {
  const n = Math.min(max, Math.max(1, Math.ceil(along / step - 1e-9)));
  return Array.from({ length: n + 1 }, (_, i) => (along * i) / n);
}

/**
 * The sheet as a mesh: the section swept along x (forming.js sweepSection), twice, T apart (the section is the middle
 * of the sheet), the underside wound the other way. sectionAt(x) must return the same count of points for every x; rows
 * that share a shape may share the array (its offsets are made once).
 * @param {(x: number) => number[][]} sectionAt
 * @param {number[]} xs the x of each row
 * @param {number} T sheet thickness
 * @returns {{positions: Float32Array, indices: Uint32Array, rows: number, cols: number}} top surface first, then the underside
 */
export function ribbonMesh(sectionAt, xs, T) {
  const made = new Map();
  const off = (sec) => {
    let o = made.get(sec);
    if (!o) { o = { top: offsetSection(sec, T / 2), bottom: offsetSection(sec, -T / 2) }; made.set(sec, o); }
    return o;
  };
  const top = sweepSection((x) => off(sectionAt(x)).top, xs);
  const bottom = sweepSection((x) => off(sectionAt(x)).bottom, xs);
  const nv = top.rows * top.cols, ni = top.indices.length;
  const positions = new Float32Array(nv * 6);
  positions.set(top.positions, 0);
  positions.set(bottom.positions, nv * 3);
  const indices = new Uint32Array(ni * 2);
  indices.set(top.indices, 0);
  for (let i = 0; i < ni; i += 3) {
    indices[ni + i] = bottom.indices[i] + nv;
    indices[ni + i + 1] = bottom.indices[i + 2] + nv;
    indices[ni + i + 2] = bottom.indices[i + 1] + nv;
  }
  return { positions, indices, rows: top.rows, cols: top.cols };
}

/**
 * The point of a section the glow line follows along the panel: the free edge (the last point); on the beader, the floor
 * of the bead on the pass line y0 (the lowest point there).
 * @param {number[][]} sec [[y, z], ...]
 * @param {number|null} [y0] the pass line of a beader, null for an edge machine
 * @returns {number[]} [y, z]
 */
export function tipOf(sec, y0 = null) {
  if (y0 === null) return sec[sec.length - 1];
  let best = null;
  for (const p of sec) if (Math.abs(p[0] - y0) <= 0.2 && (!best || p[1] < best[1])) best = p;
  return [y0, best ? best[1] : sec[0][1]];
}

// ================================================================== the checks
/**
 * The checks of a roll forming run, passed ones too: the gauge against the machine's thickest sheet, the allowance the
 * blank carries, the panel's length against the stations, and (the beader) the width against the stand's throat.
 * @param {{panel: object, limit: number|null, length: number, plan: object, throat?: number|null, fmt?: Function}} c
 *   limit = the shop's thickest sheet for this machine (null: not entered), length = the machine's length, plan from
 *   formPlan, throat = how far the stand is from the pass line (the beader)
 * @returns {{key: string, sev: 'ok'|'info'|'warn'|'error', text: string, full?: string, where?: string}[]} where = what
 *   the simulation pins for the row ('rolls', 'edge', 'trail', 'stand')
 */
export function rollformChecks({ panel, limit = null, length, plan, throat = null, fmt = plainFmt }) {
  const rows = [];
  if (limit == null) {
    rows.push({ key: 'gauge', sev: 'info', where: 'rolls', text: 'Thickest sheet not entered in Shop Machines',
      full: 'Type this machine\'s thickest sheet in Preferences > Shop Machines and the run checks the gauge against it.' });
  } else if (panel.T <= limit + 1e-9) {
    rows.push({ key: 'gauge', sev: 'ok', text: `${panel.gauge} is within the thickest sheet this machine takes (${gaugeLabel(limit, fmt)})` });
  } else {
    rows.push({ key: 'gauge', sev: 'error', where: 'rolls', text: `${panel.gauge} is thicker than this machine takes (thickest ${gaugeLabel(limit, fmt)})`,
      full: 'The rolls will not form this sheet: use a thinner gauge or another machine.' });
  }
  if (panel.beads) {
    rows.push({ key: 'allowance', sev: 'info', where: 'edge', text: `A bead takes no edge allowance: the blank stays ${fmt(panel.across)} wide` });
  } else {
    const what = panel.flanges > 1 ? `the ${panel.flanges === 2 ? 'two' : panel.flanges} TDC flanges` : `the ${PHRASE[panel.edge]}`;
    rows.push({ key: 'allowance', sev: 'info', where: 'edge', text: `The blank is ${fmt(panel.across)} wide: ${fmt(panel.body)} plus ${fmt(panel.allowance)} for ${what}`,
      full: 'An edge folds material away from the width, so the blank is cut wider than the panel by the allowance.' });
  }
  const along = panel.along;
  if (plan.n > 1 && along < plan.spacing - 1e-9) {
    rows.push({ key: 'length', sev: 'warn', where: 'trail', text: `The ${fmt(along)} panel is shorter than the ${fmt(plan.spacing)} between stations: too short to drive through the rolls`,
      full: 'Between two stations nothing holds the panel: it stops in the machine. Run it with a longer piece, or on a carrier sheet.' });
  } else if (along > length) {
    rows.push({ key: 'length', sev: 'ok', text: `The ${fmt(along)} panel is longer than the machine (${fmt(length)}): it feeds through` });
  } else if (plan.n > 1) {
    rows.push({ key: 'length', sev: 'ok', text: `The ${fmt(along)} panel is long enough to drive through (stations ${fmt(plan.spacing)} apart)` });
  } else {
    rows.push({ key: 'length', sev: 'ok', text: `The ${fmt(along)} panel feeds through the one station` });
  }
  if (panel.beads && throat != null) {
    const reach = Math.max(...panel.beads.map((b) => Math.min(b.y, panel.across - b.y)));
    if (reach <= throat + 1e-9) rows.push({ key: 'width', sev: 'ok', text: `The panel fits the stand's throat: ${fmt(reach)} reaches past a bead, the stand is ${fmt(throat)} away` });
    else {
      rows.push({ key: 'width', sev: 'warn', where: 'stand', text: `The panel reaches ${fmt(reach)} past a bead toward the stand, but the throat is ${fmt(throat)}: it hits the stand`,
        full: 'The beader presses one bead a pass with the smaller side of the panel toward the stand. A panel this wide does not fit between the stand and the wheels.' });
    }
  }
  return rows;
}

// ================================================================== the edge drawn in the panel
const STUB = 1;       // inches of the flat body drawn before the bend line
const SPAN = 1.5;     // inches drawn either side of a bead

/** The section drawn at a stage: [[u, z], ...] (u along the sheet away from the body, z up). */
function drawShape(panel, stage) {
  if (panel.beads) return addBeads([[-SPAN, 0], [SPAN, 0]], [{ y: 0 }], stage);
  return [[-STUB, 0], ...profileShape(panel.edge, stage, { T: panel.T })];
}

/**
 * The edge's cross-section at a stage as the panel draws it: an <svg class="shop-svg"> (classes part, guide, text only)
 * with the sheet as it is now, the finished shape as a guide line and the dimension of the blank's allowance under it.
 * The scale holds for every stage (it is made from the shapes at five stages), so the bend can be watched.
 * @returns {string} the markup
 */
export function edgeDrawing(panel, stage, { fmt = plainFmt, width = 300, pad = 10, height = 72 } = {}) {
  const all = [0, 0.25, 0.5, 0.75, 1].flatMap((s) => drawShape(panel, s));
  const [u0, u1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
  const [z0, z1] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
  const s = Math.min((width - 2 * pad) / (u1 - u0), height / Math.max(z1 - z0, (u1 - u0) / 4));
  const H = Math.round((z1 - z0) * s + pad + 8 + 18 + 4);
  const X = (u) => (pad + (u - u0) * s).toFixed(1);
  const Y = (z) => (pad + (z1 - z) * s).toFixed(1);
  const line = (pts) => pts.map(([u, z]) => `${X(u)},${Y(z)}`).join(' ');
  const base = +Y(z0) + 8;
  let dim;
  if (panel.beads) {
    const b = profileOf('bead');
    dim = `<text x="${X(0)}" y="${base + 12}" text-anchor="middle">${fmt(b.width)} wide, ${fmt(b.depth)} deep</text>`;
  } else {
    const a = profileAllowance(panel.edge);
    dim = `<path class="guide" d="M${X(0)} ${base} H${X(a)}"/><text x="${((+X(0) + +X(a)) / 2).toFixed(1)}" y="${base + 12}" text-anchor="middle">${fmt(a)} allowance</text>`;
  }
  return `<svg class="shop-svg" viewBox="0 0 ${width} ${H}" role="img" aria-label="Cross-section of the edge">`
    + `<polyline class="guide" points="${line(drawShape(panel, 1))}"/><polyline class="part" points="${line(drawShape(panel, stage))}"/>${dim}</svg>`;
}

// ================================================================== the simulation
export class RollFormSim extends Sim {
  static id = 'rollform';
  static title = 'ROLL FORMING';
  static types = ['tdc', 'pittsburgh', 'edger', 'beader'];
  static runLabel = 'Form an Edge';
  static tip = 'Run a panel through the roll former station by station.';
  static minW = 320;
  static zoom = 0.7;

  get flowSpeed() { return 4; }

  async start() {
    this.keepRest();
    this.type = this.entry.type;
    this.spec = panelFor(this.type, this.opts.piece);
    this.load();
    return true;
  }

  /** Plan the run, check it, draw it and load the player. */
  load() {
    this.clearScene();
    const spec = this.spec, f = this.model.frames.pass;
    this.frame = f;
    this.speeds = shopSpeeds(this.type, this.app.prefs);
    this.plan = formPlan({ along: spec.along, stations: f.stations, speed: this.speeds.feed, passes: spec.beads ? spec.beads.length : 1 });
    this.rollR = this.model.parts.rolls.children[0].geometry.parameters.radiusTop;
    this.throat = spec.beads ? this.standY() - f.y : null;
    this.checks = rollformChecks({
      panel: spec, limit: machineLimit(this.type, this.app.prefs), length: this.params.length, plan: this.plan,
      throat: this.throat, fmt: (v) => this.app.fmtLen(v),
    });
    this.buildScene();
    this.player.load({ duration: this.plan.duration, marks: this.plan.marks, apply: (t) => this.show(t), label: 'Roll forming', speeds: [1, 4], speed: 1 });
    this.renderPanel();
    this.ws.renderBar();
    this.frameView();
  }

  /** Where the stand's face is (y): the beader's throat runs from the wheels to it. */
  standY() {
    const s = this.model.parts.stands.children[0];
    return s.position.y - s.geometry.parameters.height / 2;
  }

  clearScene() {
    for (const o of [...this.objects]) this.remove(o);
    for (const l of [...this.labels]) l.remove();
    this.clearPins();
    this.mesh = this.edgeLine = this.tag = this.turnTag = null;
  }

  buildScene() {
    const spec = this.spec, f = this.frame;
    this.xp = panelRows(spec.along);
    this.sections = new Map();
    this.lastDraw = '';
    this.edgeTop = spec.edge ? Math.max(...profileShape(spec.edge, 1, { T: spec.T }).map((p) => p[1])) : 0;
    // the sheet: one shared look, flat shaded (the bends are sharp), the mesh rebuilt in place as the panel moves
    this.mat = simMat('stock', { metal: 0.6, rough: 0.4 }).clone();
    this.mat.flatShading = true;
    this.geo = new THREE.BufferGeometry();
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'panel';
    this.mesh.frustumCulled = false;
    this.add(this.mesh);
    // what is formed glows along its free edge (the line is rewritten in place every frame)
    this.edgeLine = this.lines(new Array((this.xp.length - 1) * 6).fill(0), 'cutGlow', 2.6, { renderOrder: 6 });
    this.edgeLine.frustumCulled = false;
    this.updateMesh(runAt(this.plan, 0));
    // the name tag that rides on the formed edge at the exit, and (the beader) the one that says the panel is turned
    this.tag = this.label(spec.beads ? ['Bead', ''] : ['Edge', shortLabel(spec.edge)], [f.xOut, f.y, f.z + 4]);
    this.tag.el.classList.add('hidden');
    this.turnTag = spec.beads ? this.label(['', ''], [this.plan.x0, f.y, f.z + 6]) : null;
    if (this.turnTag) this.turnTag.el.classList.add('hidden');
  }

  /** The view: the machine from its operator side, wide enough for the entry table and where the panel comes out. */
  frameView() {
    const f = this.frame, plan = this.plan;
    const x0 = f.xIn - 20, x1 = f.xOut + 45;
    const box = new THREE.Box3();
    for (const x of [x0, x1]) for (const y of [-36, 16]) for (const z of [0, f.z + 8]) box.expandByPoint(this.toWorld([x, y, z]));
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const dir = new THREE.Vector3(0.35, -1, 0.62).applyAxisAngle(new THREE.Vector3(0, 0, 1), this.model.group.rotation.z);
    this.vp.nav.setView(dir, new THREE.Vector3(0, 0, 1), { instant: true, face: false });
    this.vp.nav.fitSphere(c, Math.max(12, r * 0.78 * this.constructor.zoom));
    this.vp.requestRender();
  }

  // ------------------------------------------------------------------ the run
  /** The machine and the panel at time t. */
  show(t) {
    const r = runAt(this.plan, t);
    this.model.set({ rollAngle: r.travel / this.rollR });
    this.updateMesh(r);
    this.updateTags(r);
    this.syncPanel(t, r);
    this.vp.requestRender();
  }

  /** The middle of the sheet across the panel at `at` inches past the first station (rows of one stage share one array). */
  sectionAt(pass, at) {
    const plan = this.plan;
    const stage = smoothStage(at, plan.rel, plan.ramp);
    const key = `${pass}:${Math.round(stage * 1e5)}`;
    let sec = this.sections.get(key);
    if (!sec) {
      if (this.sections.size > 3000) this.sections.clear();
      sec = sectionFor(this.spec, pass, stage, this.frame);
      this.sections.set(key, sec);
    }
    return sec;
  }

  /** The ribbon of the panel for a run state: rebuilt in place (new buffers only when the count of points changes). */
  updateMesh(r) {
    const plan = this.plan, spec = this.spec;
    const xTrail = plan.x0 + r.travel - spec.along;
    const xs = this.xp.map((u) => xTrail + u);
    const m = ribbonMesh((x) => this.sectionAt(r.pass, x - plan.x0), xs, spec.T);
    const g = this.geo, pos = g.getAttribute('position');
    if (!pos || g.userData.rows !== m.rows || g.userData.cols !== m.cols) {
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      g.userData.rows = m.rows;
      g.userData.cols = m.cols;
    } else {
      pos.array.set(m.positions);
      pos.needsUpdate = true;
    }
    this.updateEdgeLine(r, xs);
  }

  /** The glow line: the free edge (or the bead) of every row that has begun to form, written into the line's own buffer. */
  updateEdgeLine(r, xs) {
    const plan = this.plan, spec = this.spec;
    const y0 = spec.beads ? this.frame.y : null;
    const data = this.edgeLine.geometry.attributes.instanceStart.data;
    let n = 0, prev = null;
    for (let k = 0; k < xs.length; k++) {
      const at = xs[k] - plan.x0;
      if (smoothStage(at, plan.rel, plan.ramp) <= 1e-4) { prev = null; continue; }
      const tip = tipOf(this.sectionAt(r.pass, at), y0);
      const q = [xs[k], tip[0], tip[1] + spec.T / 2 + 0.03];
      if (prev) { data.array.set(prev, n * 6); data.array.set(q, n * 6 + 3); n++; }
      prev = q;
    }
    data.needsUpdate = true;
    this.edgeLine.geometry.instanceCount = n;
  }

  /** The edge's name tag at the exit (once the edge is formed there) and the beader's "turn the panel" tag. */
  updateTags(r) {
    const plan = this.plan, spec = this.spec, f = this.frame;
    const done = r.phase === 'feed' && r.travel >= plan.rel[plan.n - 1] + plan.ramp / 2 + 0.01;
    if (done) {
      const x = Math.min(plan.x0 + r.travel - 1.5, f.xOut - 3);
      this.tag.set(spec.beads ? [x, f.y, f.z + spec.T + 1] : [x, f.y - spec.allowance / (spec.flanges || 1) / 2, f.z + spec.T + this.edgeTop + 0.8]);
      if (spec.beads) this.tag.el.lastChild.textContent = `${r.pass + 1} of ${spec.beads.length}`;
    }
    this.tag.el.classList.toggle('hidden', !done);
    if (this.turnTag) {
      const turning = r.phase !== 'feed';
      if (turning) {
        this.turnTag.set([plan.x0 + r.travel - spec.along / 2, f.y - Math.min(spec.across, SHOW_W) / 2, f.z + 6]);
        this.turnTag.el.firstChild.textContent = r.phase === 'back' ? 'Pulling the panel back' : 'Panel turned';
        this.turnTag.el.lastChild.textContent = `to press bead ${r.pass + (r.phase === 'back' ? 2 : 1)}`;
      }
      this.turnTag.el.classList.toggle('hidden', !turning);
    }
  }

  /** Where a check's pin goes and the time the run is played to: from the check's `where`. */
  spot(where) {
    const plan = this.plan, spec = this.spec, f = this.frame;
    const at = (x, y, z, t) => ({ at: [x, y, z], t });
    switch (where) {
      case 'rolls': return at(plan.x0, f.y, f.z + 2 * this.rollR + 1, plan.marks[0]?.t);
      case 'edge': return at(f.xOut - 3, f.y - spec.allowance / (spec.flanges || 1) / 2, f.z + spec.T + this.edgeTop + 1.5, plan.duration);
      case 'trail': return at(plan.x0, f.y - Math.min(spec.across, SHOW_W) / 2, f.z + 2, (spec.along + 0.5 - plan.travel0) / plan.v);
      case 'stand': return at(plan.x0, this.standY(), f.z + 1, plan.marks[0]?.t);
      default: return {};
    }
  }

  // ------------------------------------------------------------------ the panel
  renderPanel() {
    const spec = this.spec, plan = this.plan, sp = this.speeds, p = this.panel;
    const fmt = (v) => this.app.fmtLen(v);
    const own = this.app.prefs?.fab?.[this.type] || {};
    const edgeId = spec.beads ? 'bead' : spec.edge;
    const edgeText = spec.beads ? `${shortLabel('bead')} · ${spec.beads.length} beads` : `${shortLabel(spec.edge)} · ${fmt(profileAllowance(spec.edge))} allowance`;
    const panelText = `${spec.source === 'piece' ? `${spec.name} · ` : ''}${fmt(spec.across)} x ${fmt(spec.along)} · ${spec.gauge}`;
    const feedText = `${Math.round((sp.feed / 12) * 10) / 10} ft/min · ${sp.fromShop.feed ? 'Shop Machines' : 'generic'}`;
    p.setTitle('ROLL FORMING');
    const checks = this.checks.map((c) => ({ key: c.key, sev: c.sev, text: c.text, full: c.full, ...(c.where ? this.spot(c.where) : {}) }));
    this.why = hint('');
    const rows = checkRows(checks, { onPick: (c) => this.pick(c) });
    this.speedCtl = speedSeg([1, 4], this.player.speed, (k) => this.player.setSpeed(k));
    this.status = h('span', { class: 'bs-where' });
    this.draw = h('div', { class: 'sp-draw' });
    this.drawNote = hint('');
    const notes = [spec.note];
    if (spec.across > SHOW_W) notes.push(`Showing the ${fmt(SHOW_W)} of the panel's ${fmt(spec.across)} width next to the machine: the rest is off its side.`);
    if (spec.flanges > 1) notes.push('The other end takes the same flange on a second pass, the panel turned end for end.');
    if (spec.beads) notes.push(`The beader presses one bead a pass: the panel is pulled back and turned for the next (${spec.beads.length} beads, at most ${fmt(FORMING.beading.spacing)} apart).`);
    fill(p.body,
      infoRows([
        ['Machine', this.machineText()],
        ['Edge', edgeText, `${profileOf(edgeId).label}: the profile this machine forms (forming.json: typical numbers, to confirm on the shop's own machine)`],
        ['Panel', panelText, `${fmt(spec.body)} + ${fmt(spec.allowance)} allowance = ${fmt(spec.across)} wide: the blank is cut wider by what the edge takes`],
        ['Stations', `${plan.n}${own.stations > 0 ? ' · Shop Machines' : ' · generic'}`],
        ['Feed', feedText],
        ['Time', `${clock(plan.duration)}${plan.passes > 1 ? ` (${plan.passes} passes)` : ''}`],
      ]),
      notes.filter(Boolean).map((t) => hint(t)),
      section(spec.beads ? 'BEAD SECTION' : 'EDGE SECTION', this.draw, this.drawNote),
      section('CHECKS', rows.el, this.why),
      runSection(
        h('div', { class: 'btn-row' },
          button('Run', 'tl-play', () => this.player.play(), false, 'Play the run (Space)', { primary: true }),
          button('Step', 'tl-next', () => this.player.next(), false, 'To the next station (→)'),
          button('Stop', 'shop-stop', () => this.player.first(), false, 'Stop and go back to the start'),
          this.speedCtl.el),
        this.status),
    );
    this.checkUi = rows;
    this.why.style.display = 'none';
    p.show();
    this.syncPanel(this.player.t);
  }

  /** The status line, the drawn edge (at the stage of the leading edge) and the speed buttons. */
  syncPanel(t, r = runAt(this.plan, t)) {
    if (!this.status) return;
    const plan = this.plan, spec = this.spec;
    const reached = stationsReached(plan, r.travel);
    const prefix = spec.beads ? `Bead ${Math.min(r.pass + 1, spec.beads.length)} of ${spec.beads.length} · ` : '';
    let where;
    if (r.phase === 'back') where = 'Pulling the panel back';
    else if (r.phase === 'turn') where = `Panel turned for bead ${r.pass + 1}`;
    else if (r.travel >= plan.travel1 - 1e-6) where = spec.beads ? 'Formed' : 'Edge formed';
    else if (reached === 0) where = 'Feeding in';
    else where = `Station ${reached} of ${plan.n}`;
    this.status.textContent = `${prefix}${where} · ${clock(t)} / ${clock(plan.duration)}`;
    const stage = smoothStage(r.travel, plan.rel, plan.ramp);
    const markup = edgeDrawing(spec, stage, { fmt: (v) => this.app.fmtLen(v) });
    if (markup !== this.lastDraw) { this.lastDraw = markup; this.draw.innerHTML = markup; }
    this.drawNote.textContent = r.phase !== 'feed' || reached === 0 ? `${spec.beads ? 'Bead' : 'Edge'} not yet formed` : `After station ${reached} of ${plan.n}`;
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
    const spec = this.spec, fmt = (v) => this.app.fmtLen(v);
    this.ws.bar.showScrubber({ name: 'Roll forming', right: `${spec.beads ? 'Beads' : shortLabel(spec.edge)} · ${fmt(spec.across)} x ${fmt(spec.along)} · ${spec.gauge}` });
  }

  stop() {
    this.clearScene();
    this.status = null;
    super.stop();
  }
}
