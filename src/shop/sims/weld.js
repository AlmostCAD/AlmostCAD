// SHOP workspace: WELDING — the seams of a piece welded on the welding table. A duct is a box of four sheets: its two L
// halves slide together (a Pittsburgh lock needs no arc), the gun runs the four long corner seams of a welded seam
// (the part is turned over for the corners on its underside), and a duct with TDC ends gets its corners tacked. A sheet
// metal piece is folded on the table and the gun runs the corner seams where two flanges meet. The bead grows behind the
// gun; the arc is on only while it travels a seam, at the shop's welding speed.
//   What is welded: a design piece (opts.piece) or a sample (a 12 x 12 x 24 box of 16 ga).
import * as THREE from 'three';
import { h } from '../../ui/dom.js';
import { Sim, simMat } from './base.js';
import { infoRows, section, button, speedSeg, checkRows, hint, fill, runSection } from '../panel.js';
import { clock } from '../player.js';
import { resamplePath, gunAt } from '../forming.js';
import { pieceFlats, pieceSizes } from '../pieces.js';
import { prepareFold, foldMesh } from '../fold.js';
import { shopSpeeds } from '../layout.js';
import { gaugeT } from '../../duct/catalog.js';

/** What the display needs that is not the shop's (the welding speed is: shopSpeeds): the sample, the bead, the gun's moves. */
export const WELD = {
  sample: { W: 12, D: 12, L: 24, gauge: 16, material: 'black iron' },
  tack: 1,                                       // a TDC corner tack is this long
  gap: 2,                                        // two flange edges closer than this many thicknesses are a seam
  minLen: 0.25,                                  // a seam shorter than this is not welded
  step: 0.3,                                     // a blob of bead every this far along a seam
  bead: { w: 0.55, h: 0.28 },
  move: { speed: 600, lift: 4, dwell: 0.5 },     // the gun between welds: in/min, how far it lifts, the least a move takes (s)
  time: { assemble: 2.4, settle: 0.8, flip: 2.8, end: 1.2 },
  turnLift: 2,                                   // the part is lifted this much while it is turned over
};
const TAU = Math.PI * 2;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (x) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const lerp = (a, b, k) => a + (b - a) * k;

// ---------------------------------------------------------------- the seams (pure)
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mag = (a) => Math.hypot(a[0], a[1], a[2]);
const mid = (a, b) => mul(add(a, b), 0.5);
const unit = (a) => { const l = mag(a) || 1; return mul(a, 1 / l); };

/** The shortest distance between two segments (p1 q1) and (p2 q2) in space. */
export function segDistance(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), EPS = 1e-12;
  let s = 0, t = 0;
  if (a <= EPS && e <= EPS) return mag(r);
  if (a <= EPS) {
    t = clamp(f / e);
  } else {
    const c = dot(d1, r);
    if (e <= EPS) {
      s = clamp(-c / a);
    } else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den > EPS ? clamp((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
    }
  }
  return mag(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
}

/**
 * The seams of a folded sheet metal part: outline edges of two different panels that end up within `gap` thicknesses
 * of each other and nearly parallel (the corner where two flanges meet), over the length they run side by side.
 * model: prepareFold's; res: foldMesh's result (its points: the A side of every vertex, then the B side).
 * -> [{ a: [x, y, z], b, len, panels: [p, q] }] in the folded frame, the seam on the middle of the sheet
 */
export function findSeams(model, res, { gap = WELD.gap, minLen = WELD.minLen } = {}) {
  const { wallA, wallB, owner, nV, T } = model, P = res.points;
  const at = (v, side) => { const i = 3 * (side * nV + v); return [P[i], P[i + 1], P[i + 2]]; };
  const edges = [];
  for (let e = 0; e < wallA.length; e++) {
    const va = wallA[e], vb = wallB[e];
    const panel = owner[va] >= 0 ? owner[va] : owner[vb] >= 0 ? owner[vb] : -1;   // an edge inside a bend strip is a curve: no seam
    if (panel < 0) continue;
    const a0 = at(va, 0), b0 = at(vb, 0), a1 = at(va, 1), b1 = at(vb, 1);
    const ca = mid(a0, a1), cb = mid(b0, b1), len = mag(sub(cb, ca));
    if (len > 1e-6) edges.push({ panel, a0, b0, a1, b1, ca, cb, len, d: mul(sub(cb, ca), 1 / len) });
  }
  const pieces = [];
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const p = edges[i], q = edges[j];
      if (p.panel === q.panel || Math.abs(dot(p.d, q.d)) < 0.985) continue;
      const near = Math.min(segDistance(p.a0, p.b0, q.a0, q.b0), segDistance(p.a0, p.b0, q.a1, q.b1),
        segDistance(p.a1, p.b1, q.a0, q.b0), segDistance(p.a1, p.b1, q.a1, q.b1));
      if (near > gap * T + 1e-9) continue;
      const ta = dot(sub(q.ca, p.ca), p.d), tb = dot(sub(q.cb, p.ca), p.d);
      const lo = Math.max(0, Math.min(ta, tb)), hi = Math.min(p.len, Math.max(ta, tb));
      if (hi - lo < 1e-9) continue;
      const onP = (t) => add(p.ca, mul(p.d, t));
      const onQ = (t) => add(q.ca, mul(sub(q.cb, q.ca), (t - ta) / (tb - ta || 1)));
      let a = mid(onP(lo), onQ(lo)), b = mid(onP(hi), onQ(hi));
      const d = unit(sub(b, a)), k = d.reduce((m, v, c) => (Math.abs(v) > Math.abs(d[m]) ? c : m), 0);
      if (d[k] < 0) [a, b] = [b, a];
      pieces.push({ a, b, key: p.panel < q.panel ? `${p.panel}-${q.panel}` : `${q.panel}-${p.panel}`, panels: [Math.min(p.panel, q.panel), Math.max(p.panel, q.panel)] });
    }
  }
  const seams = [];                                    // the pieces of one seam share their end points: join them
  for (const pc of pieces) {
    const same = seams.find((s) => s.key === pc.key && Math.abs(dot(unit(sub(s.b, s.a)), unit(sub(pc.b, pc.a)))) > 0.99
      && (mag(sub(s.b, pc.a)) < 1e-4 || mag(sub(pc.b, s.a)) < 1e-4));
    if (!same) seams.push({ ...pc });
    else if (mag(sub(same.b, pc.a)) < 1e-4) same.b = pc.b;
    else same.a = pc.a;
  }
  const out = seams.map((s) => ({ a: s.a, b: s.b, len: mag(sub(s.b, s.a)), panels: s.panels })).filter((s) => s.len >= minLen);
  return aroundPart(out);
}

/** Seams in the order a welder walks round the part: from the front (-y) counter-clockwise seen from above. */
export function aroundPart(seams) {
  if (!seams.length) return [];
  const mids = seams.map((s) => mid(s.a, s.b));
  const c = mul(mids.reduce((m, p) => add(m, p), [0, 0, 0]), 1 / mids.length);
  const key = (p) => ((Math.atan2(p[1] - c[1], p[0] - c[0]) + Math.PI / 2 + 1e-9) % TAU + TAU) % TAU;
  return seams.map((s, i) => ({ s, k: key(mids[i]) })).sort((p, q) => p.k - q.k).map((o) => o.s);
}

/**
 * How a folded part stands on the table: the way up is the way the flanges rise (a part folded the other way is turned
 * over), the footprint is centred and its underside on z = 0. points: the folded points (xyz triples), T: the sheet.
 * -> { flip, cx, cy, z0, size: { x, y, z } }; to(p) puts a point of the folded frame into the part's frame
 */
export function restFrame(points, T) {
  let zmin = Infinity, zmax = -Infinity;
  for (let i = 2; i < points.length; i += 3) { zmin = Math.min(zmin, points[i]); zmax = Math.max(zmax, points[i]); }
  const flip = -T - zmin > zmax + 1e-9;
  const f = flip ? (x, y, z) => [x, -y, -z] : (x, y, z) => [x, y, z];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 3) {
    const q = f(points[i], points[i + 1], points[i + 2]);
    for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], q[c]); hi[c] = Math.max(hi[c], q[c]); }
  }
  const cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2;
  return {
    flip, cx, cy, z0: lo[2], size: { x: hi[0] - lo[0], y: hi[1] - lo[1], z: hi[2] - lo[2] },
    to: (p) => { const q = f(p[0], p[1], p[2]); return [q[0] - cx, q[1] - cy, q[2] - lo[2]]; },
  };
}

// ---------------------------------------------------------------- what is welded (pure)
/** The sizes of a duct fitting's box: rectangular W x D x L or round dia x L; a length it lacks is the sample's. null: none. */
export function ductSizes(piece) {
  const s = pieceSizes(piece), S = WELD.sample;
  if (!s) return null;
  const L = s.L > 0 ? s.L : S.L;
  if (s.round) return s.dia > 0 ? { round: true, dia: s.dia, W: s.dia, D: s.dia, L, lengthGiven: s.L > 0 } : null;
  return s.W > 0 && s.D > 0 ? { round: false, W: s.W, D: s.D, L, lengthGiven: s.L > 0 } : null;
}

/**
 * The welds of a duct lying on the table (its own frame: x along its length, y across, z up from the table, centred):
 * a welded seam runs the four long corner seams, the two on top first, then the two that come on top when it is turned
 * over (pass 1); a duct with TDC ends gets a short tack at each of its eight end corners, the corners of a pass with it.
 * A round duct has the one seam along its top. -> [{ kind: 'seam' | 'tack', a, b, len, pass, n (outward) }]
 */
export function ductOps({ W, D, L, round = false, welded = false, tdc = false, tack = WELD.tack }) {
  const ops = [];
  if (round) {
    if (welded) ops.push({ kind: 'seam', a: [-L / 2, 0, D], b: [L / 2, 0, D], len: L, pass: 0, n: [0, 0, 1] });
    return ops;
  }
  const t = Math.min(tack, W / 2);
  let k = 0;
  for (const pass of [0, 1]) {
    const z = pass ? 0 : D, up = pass ? -1 : 1;                 // the corners that face up in this pass
    if (welded) {
      for (const sy of [-1, 1]) {
        const fwd = k++ % 2 === 0;                              // each seam is run the way the last one ended
        ops.push({ kind: 'seam', a: [fwd ? -L / 2 : L / 2, sy * W / 2, z], b: [fwd ? L / 2 : -L / 2, sy * W / 2, z], len: L, pass, n: unit([0, sy, up]) });
      }
    }
    if (tdc) {
      for (const [sx, sy] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) {
        ops.push({ kind: 'tack', a: [sx * L / 2, sy * W / 2, z], b: [sx * L / 2, sy * W / 2 - sy * t, z], len: t, pass, n: unit([sx, 0, up]) });
      }
    }
  }
  return ops;
}

/** The seams a sheet metal part's finder found, as welds: each with the way out of the part (away from its middle). */
export function seamOps(seams, size) {
  const c = [0, 0, size.z / 2];
  return seams.map((s) => {
    const d = unit(sub(s.b, s.a)), v0 = sub(mid(s.a, s.b), c), v = sub(v0, mul(d, dot(v0, d)));
    return { kind: 'seam', a: s.a, b: s.b, len: s.len, pass: 0, n: mag(v) > 1e-6 ? unit(v) : [0, 0, 1] };
  });
}

/** How many blobs of bead a weld takes at a step, and the step for a whole job (never more than ~6000 blobs). */
export const opBlobs = (op, step) => Math.max(1, Math.ceil(op.len / step - 1e-9));
export const beadStep = (ops) => Math.max(WELD.step, ops.reduce((s, o) => s + o.len, 0) / 6000);

/** Does a footprint (x, y) fit on the table top, as it stands or turned a quarter turn? -> { fits, yaw, over: { x, y } } */
export function fitOn(top, size) {
  const X = top.x1 - top.x0, Y = top.y1 - top.y0;
  const asis = size.x <= X + 1e-9 && size.y <= Y + 1e-9, turned = size.y <= X + 1e-9 && size.x <= Y + 1e-9;
  const yaw = !asis && turned ? Math.PI / 2 : 0;
  const w = yaw ? size.y : size.x, d = yaw ? size.x : size.y;
  return { fits: asis || turned, yaw, over: { x: Math.max(0, w - X), y: Math.max(0, d - Y) }, table: { x: X, y: Y } };
}

// ---------------------------------------------------------------- the run (pure)
/**
 * A point of the part (its frame: footprint centred, z up from the table) in the machine's coordinates: turned over
 * about its length axis through place.c by `roll`, lifted `dz`, turned about z by place.yaw, set down at place.x, y, z.
 */
export function onTable(place, p, roll = 0, dz = 0) {
  const [, cy, cz] = place.c, y = p[1] - cy, z = p[2] - cz;
  const q = [p[0], cy + y * Math.cos(roll) - z * Math.sin(roll), cz + y * Math.sin(roll) + z * Math.cos(roll) + dz];
  const cs = Math.cos(place.yaw), sn = Math.sin(place.yaw);
  return [place.x + q[0] * cs - q[1] * sn, place.y + q[0] * sn + q[1] * cs, place.z + q[2]];
}

/** The part being turned over (u 0..1): the roll about its length axis, and how high its middle stands so it clears the table. */
export function turnPose(size, u, lift = WELD.turnLift) {
  const roll = Math.PI * ease(u);
  const half = (size.z * Math.abs(Math.cos(roll)) + size.y * Math.abs(Math.sin(roll))) / 2;
  return { roll, dz: half - size.z / 2 + lift * Math.sin(Math.PI * clamp(u)) };
}

/**
 * The run as timed pieces: the halves slide together (or the piece settles), then for every weld the gun moves to its
 * start (arc off) and travels it at the welding speed (arc on); between the passes the gun parks and the part is turned
 * over. ctx: { ops (the welds), place (see onTable), size (the part's), speed (in/min), assemble, park (a machine point) }
 * -> { segs: [{ kind: 'assemble' | 'settle' | 'move' | 'weld' | 'flip' | 'end', t0, t1, op, what, n, of, path, v }], marks, total, ... }
 */
export function weldTimeline({ ops, place, size, speed, assemble = true, park }) {
  const T = WELD.time, mv = WELD.move, segs = [], marks = [];
  let t = 0, cur = park, pass = 0, nSeam = 0, nTack = 0;
  const push = (kind, dur, extra = {}) => { segs.push({ kind, t0: t, t1: t + dur, ...extra }); t += dur; };
  const moveTo = (to, op, what = null, n = 0, total = 0) => {
    const z = Math.max(cur[2], to[2]) + mv.lift;
    const path = resamplePath([cur, [cur[0], cur[1], z], [to[0], to[1], z], to], 1);
    const dur = Math.max(mv.dwell, path.length / (mv.speed / 60));
    push('move', dur, { path, op, what, n, of: total, v: (path.length / dur) * 60 });
    cur = to;
  };
  if (assemble) marks.push({ t: 0, label: 'Assemble' });
  push(assemble ? 'assemble' : 'settle', assemble ? T.assemble : T.settle);
  const count = { seam: ops.filter((o) => o.kind === 'seam').length, tack: ops.filter((o) => o.kind === 'tack').length };
  const step = beadStep(ops), blobs = ops.map((o) => opBlobs(o, step));
  ops.forEach((op, i) => {
    if (op.pass !== pass) {
      moveTo(park, null);
      marks.push({ t, label: 'Turn over' });
      push('flip', T.flip);
      pass = op.pass;
    }
    const roll = pass ? Math.PI : 0, a = onTable(place, op.a, roll), b = onTable(place, op.b, roll);
    const n = op.kind === 'seam' ? ++nSeam : ++nTack;
    moveTo(a, i, op.kind, n, count[op.kind]);
    const path = resamplePath([a, b], 0.25);
    marks.push({ t, label: `${op.kind === 'seam' ? 'Seam' : 'Tack'} ${n}` });
    push('weld', path.length / (speed / 60), { path, op: i, what: op.kind, n, of: count[op.kind], v: speed });
    cur = b;
  });
  if (ops.length) moveTo(park, null);
  push('end', T.end);
  return { segs, marks, total: t, ops, place, size, speed, park, step, blobs };
}

/**
 * Everything at time t: the gun (a machine point) and its arc, the part's turn (roll, dz), how far the halves have slid
 * together (asm 0..1), how many blobs of bead are laid (placed), and the piece of the run (seg, its op).
 */
export function weldAt(tl, t) {
  const { segs, size } = tl, last = segs[segs.length - 1], tt = clamp(t, 0, last.t1);
  const seg = segs.find((s) => tt < s.t1) || last, u = clamp((tt - seg.t0) / (seg.t1 - seg.t0 || 1));
  const out = { seg, op: seg.op ?? null, kind: seg.kind, u, gun: tl.park, arc: false, roll: 0, dz: 0, asm: 1, placed: 0 };
  const first = segs[0];
  if (first.kind === 'assemble') out.asm = clamp((tt - first.t0) / (first.t1 - first.t0));
  const flip = segs.find((s) => s.kind === 'flip');
  if (flip && tt >= flip.t1) out.roll = Math.PI;
  else if (flip && tt > flip.t0) Object.assign(out, turnPose(size, (tt - flip.t0) / (flip.t1 - flip.t0)));
  for (const s of segs) if (s.kind === 'weld' && s.t1 <= tt) out.placed += tl.blobs[s.op];
  if (seg.kind === 'move') {
    out.gun = gunAt(seg.path, (seg.t1 - seg.t0) * ease(u), seg.v).at;
  } else if (seg.kind === 'weld') {
    const g = gunAt(seg.path, tt - seg.t0, seg.v);
    out.gun = g.at;
    out.arc = tt < seg.t1;
    out.placed += g.done ? tl.blobs[seg.op] : Math.min(tl.blobs[seg.op], Math.ceil(g.s / tl.step - 1e-9));
  }
  return out;
}

// ---------------------------------------------------------------- the checks (pure)
/** A time in the words of the shop floor: "42 s", "6 min 24 s", "1 h 5 min". */
export function duration(sec) {
  const s = Math.round(sec);
  if (s < 60) return `${s} s`;
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
  const m = Math.round((s - 3600 * Math.floor(s / 3600)) / 60);
  return m ? `${Math.floor(s / 3600)} h ${m} min` : `${Math.floor(s / 3600)} h`;
}

/** What the welds come to: how many seams and tacks, their length, and the arc time at the welding speed (seconds). */
export function weldTotals(ops, speed) {
  const seams = ops.filter((o) => o.kind === 'seam'), tacks = ops.filter((o) => o.kind === 'tack');
  const length = ops.reduce((s, o) => s + o.len, 0);
  return { seams: seams.length, tacks: tacks.length, seamLength: seams.reduce((s, o) => s + o.len, 0), length, arc: speed > 0 ? (length / speed) * 60 : 0 };
}

/**
 * The checks of a welding run: the piece on the table top, the seams, the arc time. fit: fitOn's, none: why there is
 * nothing to weld (said when there is not), generic: the welding speed is the generic one, fmt(v) writes a length.
 * -> [{ key, sev, text }]
 */
export function weldChecks({ fit, size, ops, speed, generic, none, fmt }) {
  const out = [], tot = weldTotals(ops, speed), tb = fit.table;
  const piece = `${fmt(size.x)} x ${fmt(size.y)}`, top = `${fmt(tb.x)} x ${fmt(tb.y)}`;
  if (!fit.fits) {
    const by = Math.max(fit.over.x, fit.over.y);
    out.push({ key: 'fits', sev: 'warn', text: `The piece, ${piece}, hangs ${fmt(by)} over the ${top} table top` });
  } else {
    out.push({ key: 'fits', sev: 'ok', text: `The piece, ${piece}, fits on the ${top} table top${fit.yaw ? ' turned a quarter turn' : ''}` });
  }
  if (!ops.length) out.push({ key: 'seams', sev: 'info', text: none || 'There is nothing to weld on this piece' });
  else {
    const parts = [];
    if (tot.seams) parts.push(`${tot.seams} seam${tot.seams === 1 ? '' : 's'}, ${fmt(tot.seamLength)} of weld`);
    if (tot.tacks) parts.push(`${tot.tacks} TDC corner tack${tot.tacks === 1 ? '' : 's'} of ${fmt(ops.find((o) => o.kind === 'tack').len)}`);
    out.push({ key: 'seams', sev: 'info', text: parts.join(', ') });
  }
  out.push({ key: 'time', sev: 'info', text: ops.length ? `Arc time ${duration(tot.arc)} at ${Math.round(speed * 10) / 10} in/min${generic ? ' (generic speed: enter yours in Shop Machines)' : ''}` : 'No arc time: nothing is welded' });
  return out;
}

// ---------------------------------------------------------------- the simulation
const WELDED = new Set(['butt_weld', 'lap_weld']);      // the seams a duct's welder runs (flow.js has the same two)
const TDC_ENDS = new Set(['tdc', 'tdf']);

export class WeldSim extends Sim {
  static id = 'weld';
  static title = 'WELDING';
  static types = ['weldTable'];
  static runLabel = 'Weld the Seams';
  static tip = 'Weld a piece on the table: the halves of a duct slide together, the gun runs each seam at the welding speed with the bead growing behind it, and the part is turned over for the corners underneath.';
  static zoom = 0.72;
  static minW = 320;

  get flowSpeed() { return 16; }

  async start() {
    this.keepRest();
    this.note = '';
    const src = await this.source();
    if (this.dead) return false;               // closed while its part was read
    this.load(src);
    return true;
  }

  /** What is welded: a duct's box, a sheet metal part folded, or the sample box. See the jobs below for its fields. */
  async source() {
    const S = WELD.sample, piece = this.opts.piece, fmt = (v) => this.app.fmtLen(v);
    const sample = (note) => {
      if (note) this.note = note;
      return this.boxJob({ W: S.W, D: S.D, L: S.L, round: false }, { name: 'Sample duct', metal: `${S.gauge} ga ${S.material}`, T: gaugeT(S.material, S.gauge), welded: true, tdc: false, from: 'sample' });
    };
    if (!piece) return sample();
    if (piece.kind === 'duct') {
      const sz = ductSizes(piece), o = piece.duct?.o || {};
      if (!sz) return sample(`${piece.name} has no sizes to build a box from. Showing a sample duct.`);
      if (!sz.lengthGiven) this.note = `${piece.name} has no straight length: shown ${fmt(sz.L)} long.`;
      return this.boxJob(sz, { name: piece.name, metal: piece.metal || `${S.gauge} ga ${S.material}`, T: piece.T || gaugeT(S.material, S.gauge), welded: WELDED.has(o.seam), tdc: TDC_ENDS.has(o.endA) || TDC_ENDS.has(o.endB), from: 'piece' });
    }
    if (piece.kind === 'sheet') return (await this.foldedJob(piece)) || sample();
    return sample(`${piece.name} is a frame member: its joints are not modelled here. Showing a sample duct.`);
  }

  /** A duct's box: { kind: 'box' | 'tube', name, metal, T, size { x: length, y: width, z: depth }, ops, assemble, none, what } */
  boxJob(sz, o) {
    const { W, D, L, round } = sz, fmt = (v) => this.app.fmtLen(v);
    return {
      ...o, kind: round ? 'tube' : 'box', size: { x: L, y: W, z: D }, round, assemble: true,
      ops: ductOps({ W, D, L, round, welded: o.welded, tdc: o.tdc && !round }),
      none: round ? 'The seam of this duct is not welded' : 'No arc welds: the seams of this duct are locked, not welded',
      what: round ? `${fmt(W)} dia x ${fmt(L)}` : `${fmt(W)} x ${fmt(D)} x ${fmt(L)}`,
    };
  }

  /** A sheet metal part folded on the table: the same fields with the folded mesh (positions, normals) and the seams found. null: it cannot be shown. */
  async foldedJob(piece) {
    const r = await pieceFlats(this.app, piece), f = r.flats?.[0], fmt = (v) => this.app.fmtLen(v);
    if (!f) { this.note = `${r.note || `${piece.name} has no flat pattern`}. Showing a sample duct.`; return null; }
    let model, res;
    try {
      model = prepareFold(f);
      res = foldMesh(model, model.bends.map((b) => b.angle));
    } catch (e) {
      this.note = `${piece.name} cannot be folded here: ${e.message || e}. Showing a sample duct.`;
      return null;
    }
    const frame = restFrame(res.points, model.T), sgn = frame.flip ? -1 : 1;
    const seams = aroundPart(findSeams(model, res).map((s) => ({ ...s, a: frame.to(s.a), b: frame.to(s.b) })));
    const pos = new Float32Array(res.positions.length), nor = new Float32Array(res.normals.length);
    for (let i = 0; i < pos.length; i += 3) {
      pos.set(frame.to([res.positions[i], res.positions[i + 1], res.positions[i + 2]]), i);
      nor[i] = res.normals[i]; nor[i + 1] = sgn * res.normals[i + 1]; nor[i + 2] = sgn * res.normals[i + 2];
    }
    if (r.note) this.note = r.note;
    return {
      kind: 'folded', name: piece.name, metal: piece.metal || '', T: model.T, size: frame.size, assemble: false, from: 'piece',
      ops: seamOps(seams, frame.size), mesh: { pos, nor }, none: 'No two flanges end up together in a corner: there is no seam to weld',
      what: `${fmt(frame.size.x)} x ${fmt(frame.size.y)} x ${fmt(frame.size.z)}`,
    };
  }

  /** Plan the run, draw the part, check, and load the player. */
  load(job) {
    this.job = job;
    this.clearScene();
    const top = this.model.frames.top, sz = job.size;
    this.sp = shopSpeeds('weldTable', this.app.prefs);
    this.fit = fitOn(top, sz);
    this.place = { x: (top.x0 + top.x1) / 2, y: (top.y0 + top.y1) / 2, z: top.z, yaw: this.fit.yaw, c: [0, 0, sz.z / 2] };
    const reach = (this.fit.yaw ? sz.y : sz.x) / 2;
    const park = [Math.max(top.x1 - 4, this.place.x + reach + 6), top.y0 + 6, top.z + 4];
    this.tl = weldTimeline({ ops: job.ops, place: this.place, size: sz, speed: this.sp.weld, assemble: job.assemble, park });
    this.checks = this.makeChecks();
    this.buildScene();
    this.player.load({ duration: this.tl.total, marks: this.tl.marks, apply: (t) => this.show(t), label: 'Welding', speeds: [1, 4, 16], speed: 16 });
    this.renderPanel();
    this.ws.renderBar();
  }

  clearScene() {
    for (const o of [...this.objects]) this.remove(o);
    for (const l of [...this.labels]) l.remove();
    this.clearPins();
    this.tag = this.beads = this.turn = this.outer = this.flash = null;
    this.halves = [];
  }

  /** The part on the table (its halves, or the folded mesh), the bead (one instanced mesh, drawn up to a count) and the tag. */
  buildScene() {
    const j = this.job, pl = this.place, T = j.T, { x: L, y: W, z: D } = j.size;
    const mat = simMat('stock', { metal: 0.6, rough: 0.4 });
    // outer: set down and turned about z; turn: turned over about the length axis; inner: the part's own frame
    const outer = new THREE.Group(), turn = new THREE.Group(), inner = new THREE.Group();
    outer.position.set(pl.x, pl.y, pl.z);
    outer.rotation.z = pl.yaw;
    turn.position.set(0, 0, pl.c[2]);
    inner.position.set(0, 0, -pl.c[2]);
    outer.add(turn);
    turn.add(inner);
    this.outer = outer;
    this.turn = turn;
    this.halves = [];
    const half = (g, off) => { inner.add(g); this.halves.push({ g, off }); };
    const box = (g, cx, cy, cz, sx, sy, sz) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
      m.position.set(cx, cy, cz);
      m.scale.set(sx, sy, sz);
      g.add(m);
    };
    if (j.kind === 'box') {                                    // two L halves: bottom + near side, top + far side
      const a = new THREE.Group(), b = new THREE.Group();
      box(a, 0, 0, T / 2, L, W, T);
      box(a, 0, -W / 2 + T / 2, D / 2, L, T, D - 2 * T);
      box(b, 0, 0, D - T / 2, L, W, T);
      box(b, 0, W / 2 - T / 2, D / 2, L, T, D - 2 * T);
      half(a, null);
      half(b, { y: W / 2 + 3, z: D + 6 });
    } else if (j.kind === 'tube') {                            // two half shells
      for (const [start, off] of [[Math.PI / 2, null], [-Math.PI / 2, { y: 3, z: W + 6 }]]) {
        const geo = new THREE.CylinderGeometry(W / 2, W / 2, L, 40, 1, true, start, Math.PI);
        geo.rotateZ(Math.PI / 2);
        const g = new THREE.Group(), m = new THREE.Mesh(geo, mat);
        m.position.z = W / 2;
        g.add(m);
        half(g, off);
      }
    } else {                                                   // a folded sheet metal part
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(j.mesh.pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(j.mesh.nor, 3));
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, mat));
      half(g, null);
    }
    this.buildBead(inner);
    this.add(outer);
    this.flash = this.add(new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), simMat('cutGlow', { glow: 3 })));      // the arc
    this.flash.visible = false;
    this.tag = this.label(['', ''], [pl.x, pl.y, pl.z + D + 12], 'shop-step');
    this.tag.el.style.display = 'none';
  }

  /** The bead of every weld, a flattened blob each step along it, in the part's frame; show() sets how many are drawn. */
  buildBead(parent) {
    const { blobs } = this.tl, total = blobs.reduce((a, b) => a + b, 0), B = WELD.bead;
    const beads = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), simMat('weld', { metal: 0.3, rough: 0.55 }), Math.max(1, total));
    const M = new THREE.Matrix4(), Bs = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
    let k = 0;
    this.job.ops.forEach((op, i) => {
      const d = unit(sub(op.b, op.a)), z = unit(sub(op.n, mul(d, dot(op.n, d))));
      const y = [z[1] * d[2] - z[2] * d[1], z[2] * d[0] - z[0] * d[2], z[0] * d[1] - z[1] * d[0]];
      Bs.makeBasis(new THREE.Vector3(...d), new THREE.Vector3(...y), new THREE.Vector3(...z));
      Q.setFromRotationMatrix(Bs);
      const n = blobs[i], step = op.len / n;
      for (let c = 0; c < n; c++) {
        P.set(...add(add(op.a, mul(sub(op.b, op.a), (c + 0.5) / n)), mul(z, B.h * 0.4)));
        S.set(step * 1.35, B.w, B.h);
        beads.setMatrixAt(k++, M.compose(P, Q, S));
      }
    });
    beads.instanceMatrix.needsUpdate = true;
    beads.frustumCulled = false;
    beads.count = 0;
    parent.add(beads);
    this.beads = beads;
  }

  /** The machine and the work at time t. */
  show(t) {
    const a = weldAt(this.tl, t), pl = this.place;
    this.state = a;
    this.model.set({ gun: a.gun, arc: a.arc });
    this.turn.rotation.x = a.roll;
    this.outer.position.z = pl.z + a.dz;
    const e = ease(a.asm);
    for (const { g, off } of this.halves) if (off) g.position.set(0, off.y * (1 - e), off.z * (1 - e));
    this.beads.count = a.placed;
    this.flash.visible = a.arc;
    if (a.arc) {
      this.flash.position.set(a.gun[0], a.gun[1], a.gun[2] + 0.2);
      this.flash.scale.setScalar(1 + 0.35 * Math.sin(t * 61) + 0.15 * Math.sin(t * 23));
    }
    this.showTag(a);
    this.syncPanel(t);
    this.vp.requestRender();
  }

  /** The tag: where the gun is (seam k of n, its length), or what the part is doing. */
  showTag(a) {
    const tag = this.tag, ops = this.job.ops, L = (v) => this.app.fmtLen(v), sz = this.job.size, pl = this.place;
    if (!tag) return;
    const s = a.seg;
    let lines, at = [pl.x, pl.y, pl.z + sz.z + 10];
    if ((a.kind === 'weld' || a.kind === 'move') && s.what) {
      lines = [`${s.what === 'seam' ? 'Seam' : 'Tack'} ${s.n} of ${s.of}`, L(ops[s.op].len)];
      at = [a.gun[0], a.gun[1], a.gun[2] + 14];
    } else if (a.kind === 'assemble') lines = ['Assemble', 'the two halves slide together'];
    else if (a.kind === 'settle') lines = [this.job.name, 'on the table'];
    else if (a.kind === 'flip') lines = ['Turn over', 'the corners underneath'];
    else if (a.kind === 'end') lines = [ops.length ? 'Welded' : 'Assembled', ops.length ? `${weldTotals(ops, 1).seams + weldTotals(ops, 1).tacks} welds · ${L(weldTotals(ops, 1).length)}` : this.job.name];
    else lines = [this.job.name, ''];
    tag.el.style.display = '';
    tag.el.firstChild.textContent = lines[0];
    tag.el.lastChild.textContent = lines[1];
    tag.set(at);
  }

  /** The checks with where they happen (a spot on the machine and a time to play to). */
  makeChecks() {
    const L = (v) => this.app.fmtLen(v), j = this.job, pl = this.place;
    const list = weldChecks({ fit: this.fit, size: j.size, ops: j.ops, speed: this.sp.weld, generic: !this.sp.fromShop.weld, none: j.none, fmt: L });
    const welds = this.tl.segs.filter((s) => s.kind === 'weld'), first = welds[0], last = welds[welds.length - 1];
    const top = [pl.x, pl.y, pl.z + j.size.z + 1];
    return list.map((c) => {
      if (c.key === 'fits') return { ...c, at: top, t: 0 };
      if (c.key === 'seams') return { ...c, at: first ? first.path.points[0] : top, t: first ? first.t0 : 0 };
      return { ...c, at: last ? last.path.points[last.path.points.length - 1] : top, t: last ? last.t1 : 0 };
    });
  }

  renderPanel() {
    const p = this.panel, j = this.job, L = (v) => this.app.fmtLen(v), sp = this.sp;
    const tot = weldTotals(j.ops, sp.weld);
    this.why = hint('');
    const rows = checkRows(this.checks, { onPick: (c) => this.pick(c) });
    this.speedCtl = speedSeg([1, 4, 16], this.player.speed, (k) => this.player.setSpeed(k));
    this.status = h('span', { class: 'bs-where' });
    const seams = !j.ops.length ? 'none welded' : [tot.seams ? `${tot.seams} · ${L(tot.seamLength)}` : null, tot.tacks ? `${tot.tacks} tacks` : null].filter(Boolean).join(' + ');
    const info = infoRows([
      ['Machine', this.machineText()],
      ['Piece', `${j.name} · ${j.what}${j.metal ? ` · ${j.metal}` : ''}`],
      ['Seams', seams, 'The long seams (count and their length), then the TDC corner tacks'],
      ['Speed', `${Math.round(sp.weld * 10) / 10} in/min${sp.fromShop.weld ? '' : ' · generic speed'}`, 'How fast the gun travels a seam: the welding travel speed in Shop Machines'],
      ['Time', j.ops.length ? `${clock(tot.arc)} arc · ${clock(this.tl.total)} in all` : `${clock(this.tl.total)}`, 'The arc time at the welding speed, and the whole run at 1x'],
    ]);
    this.rows = rows;
    fill(p.body,
      info,
      this.note ? hint(this.note) : null,
      section('CHECKS', rows.el, this.why),
      runSection(
        h('div', { class: 'btn-row' },
          button('Run', 'tl-play', () => this.player.play(), false, 'Weld the seams (Space)', { primary: true }),
          button('Step', 'tl-next', () => this.player.next(), false, 'To the next seam (→)'),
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
    const s = weldAt(this.tl, t).seg;
    let where = 'ready';
    if (t >= this.tl.total - 1e-6) where = 'done';
    else if ((s.kind === 'weld' || s.kind === 'move') && s.what) where = `${s.what} ${s.n} of ${s.of}`;
    else if (s.kind === 'assemble' && t > 1e-6) where = 'assembling';
    else if (s.kind === 'flip') where = 'turning over';
    else if (t > 1e-6) where = 'finishing';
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
    this.ws.bar.showScrubber({ name: 'Welding', right: this.job ? `${this.job.name}${this.job.metal ? ` · ${this.job.metal}` : ''}` : '' });
  }

  stop() {
    this.clearScene();
    this.status = null;
    super.stop();
  }
}
