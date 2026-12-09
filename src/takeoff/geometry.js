// Takeoff model (pure, Node-tested): the shop-real pieces JDcad shows for a takeoff - straight duct with its joints,
// radius elbows, transitions and offsets, tap collars, caps, risers and drops, VAV boxes, diffusers and grilles in the
// ceiling, flex with its spin-in stub, rooftop units on their curbs. Everything in inches, z up from the job's level.
//
//   buildModel(job, { built, standards }) -> { pieces, parts, ends, boxes }
//   pieces  [{ key, kind: 'straight' | 'elbow' | 'transition' | 'cap' | 'collar' | 'joint', sys, ... }]   duct
//   parts   [{ key, kind: 'vav' | 'diffuser' | 'grille' | 'flex' | 'rtu', ... }]                       what hangs on it
//   ends    [{ key, run, at, dir, size, kind: 'open' | 'existing' | 'cap' | 'continues' | 'riser' | 'unit', note }] the run ends
//           (existing: an open end where the new duct meets the existing duct - a renovation's)
//   boxes   [{ key, piece, c, ax: [u, v, w], h: [hu, hv, hw], kind }]                                  clash volumes
//
// A section: { shape, w, d } with an orientation: `axis` (along the air) and `wdir` (across, the width); depth runs
// along axis x wdir (up for a level duct). A level duct's width is horizontal; a riser's width keeps the direction the
// level duct's width had where it turned up.
import { offsetRun } from './offsets.js';
import { accessoryLength, VOLUME_DAMPERS, RISING, risingSize, risingStub } from './accessories.js';
import { boxAtEnd, boxAtStart, itemKey, sizeArea, UNIT_KINDS, unitKind, ROOF_TOPS, ductZOn, unitTopZ, riserTopZ, fanFlexAt, boxInlets, deckSpacing, hotHand, boxCasing, withMetal } from './job.js';
import { REDUCING_ELBOWS } from '../duct/jdfittings.js';
import { jogAt, jogOnePiece, jogBlocked, JOG_MAX_DEG } from './jogs.js';
import { cutLengths, jointLength } from './cuts.js';

const EPS = 1e-6;

/**
 * How an end made as a fitting is drawn (TAKEOFF 0.30; a shop drawing's plan 0.64.0): how far past the end, how much
 * wider and deeper, flared.
 */
export const END_LOOK = Object.freeze({
  boot_rect: { len: 10, grow: 6, growD: 0, flare: true },
  plenum_box: { len: 16, grow: 8, growD: 6 }, grille_box: { len: 12, grow: 8, growD: 4 }, filter_box: { len: 18, grow: 8, growD: 6 },
  slotted_plenum: { len: 10, grow: 2, growD: 2 }, skip_box: { len: 10, grow: 4, growD: 4 },
  pyramid_hood: { len: 14, grow: 14, growD: 14, flare: true }, canopy_hood: { len: 12, grow: 18, growD: 18, flare: true },
  twin_roof_hood: { len: 14, grow: 12, growD: 10, flare: true }, cowl_rect: { len: 10, grow: 8, growD: 8, flare: true },
  weather_skirt: { len: 3, grow: 16, growD: 16, flare: true }, curb: { len: 14, grow: 4, growD: 4 }, curb_adapter: { len: 8, grow: 6, growD: 6, flare: true }, box_on_round: { len: 1, grow: 6, growD: 6 },
});

export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > EPS ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
};
const UP = [0, 0, 1];
/** The width direction of a level duct running along `axis`: horizontal, to the left of the air. */
export function levelWidthDir(axis) {
  const w = v3.cross(UP, axis);
  return v3.len(w) > EPS ? v3.norm(w) : [1, 0, 0];
}

/** Settings the model reads from the merged standards (prefs.takeoff over standards.json). */
function settings(std) {
  return {
    rectR: std.elbowRadius?.rect ?? 1.0,
    roundR: std.elbowRadius?.round ?? 1.5,
    div: (std.transitionDeg?.diverging ?? 20) * (Math.PI / 180),
    conv: (std.transitionDeg?.converging ?? 30) * (Math.PI / 180),
    offset: (std.offsetDeg?.value ?? 45) * (Math.PI / 180),
    collar: std.tapCollarIn?.value ?? 4,
    stub: std.runoutStubIn?.value ?? 6,
    face: std.faceIn?.value ?? 24,
    vavCasing: std.vavCasing || {},
    joint: std.jointIn?.value ?? null,
    damper: std.accessoryIn?.damper ?? 12,
    accessoryIn: std.accessoryIn || {},
    rtu: std.rtuTypical || { sizes: [[6000, 112, 71, 50]], curb: 14 },
    // (round 7) a flex connector where a duct meets a fan or an air handler, and its length
    fanFlex: std.fanFlex?.value !== false,
    flexConn: std.accessoryIn?.flexConnector ?? 6,
    // (round 8) a jog in plan made one piece up to this slope and length (jogs.js)
    planOffset: std.planOffset || {},
  };
}

/** Width across the turn of a level duct (its plan width) and its depth. */
const planWidth = (s) => s.w;
/** The throat radius a person set for an elbow's AlmostCAM fitting (fit[k].jElbow's params), inches; null when none. */
function ownThroat(f) {
  const p = f?.jElbow?.params;
  const v = p ? p['fit.throat'] ?? p.throat : null;
  return v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
}

/**
 * Transition length for a change from size a to size b: the steepest side at the standards' angle (bigger along the
 * air: diverging; smaller: converging). Never under 6" (a fitting needs a collar each end).
 */
export function transitionLength(a, b, st, dz = 0) {
  // an offset (one size, up or down): its slope at the offset angle
  // (round / flat oval: two gored elbows, offsets.js)
  if (a && b && a.shape === b.shape && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.d - b.d) < 0.01) return offsetRun(dz, ((st.offset ?? Math.PI / 4) * 180) / Math.PI, a, st.roundR ?? 1.5);
  const dw = Math.abs(b.w - a.w) / 2 + 0, dd = Math.abs(b.d - a.d) / 2 + Math.abs(dz);
  // (round 7) a slope set for it (PROPERTIES' Slope) makes a transition that also rises steeper too - it was only
  // an offset's, and "a steeper transition" could not be had
  const ang = st.ownSlope ? st.offset : sizeArea(b) >= sizeArea(a) ? st.div : st.conv;
  return Math.max(6, Math.max(dw, dd) / Math.tan(ang));
}

/**
 * The elbow the model makes at a line's vertex k (0.104.0, for Pressure Drop: the 3D and the calculation agree): radius
 * or mitered, and the radius over the width in the turn (r/W) and the depth over that width (H/W), from the line's style,
 * the elbow's own type and the standards' elbow radius - the radius the 3D draws before it checks the room each side
 * leaves (a turn with too little room is mitered there, which this does not see).
 * size: the duct at the elbow (the piece before the vertex). -> { mitered, rOverW, aspect, R }
 */
export function elbowAt(run, k, size, standards = {}) {
  const st = settings(standards);
  const own1 = run?.fit?.[k]?.elbow;
  const ratio = size.shape === 'round' ? st.roundR : st.rectR;
  const W = planWidth(size);
  const own = ownThroat(run?.fit?.[k]);
  const R = own != null ? size.w / 2 + Math.max(0.5, own) : Math.max(ratio * W, size.w / 2 + 1);
  const mitered = own1 === 'mitered' ? true : own1 === 'radius' ? false : run?.style === 'mitered';
  return { mitered, R: mitered ? 0 : R, rOverW: W > 0 ? R / W : 0, aspect: size.shape === 'round' ? 1 : (size.d || size.w) / W };
}
/**
 * A transition from size a to size b as the model makes it (transitionLength): its length and the angle between its
 * two sides (degrees), from the larger of the width's and the depth's change over its length. -> { lengthIn, includedDeg }
 */
export function transitionAt(a, b, standards = {}) {
  const st = settings(standards);
  const lengthIn = transitionLength(a, b, st, 0);
  const dw = Math.abs(b.w - a.w) / 2, dd = Math.abs((b.d || b.w) - (a.d || a.w)) / 2;
  return { lengthIn, includedDeg: (2 * Math.atan(Math.max(dw, dd) / lengthIn) * 180) / Math.PI };
}

/**
 * Build what JDcad shows for the takeoff items in `built` (a Set of item keys, null = all). Items that are not built
 * yet are left out; what a built item hangs on that is not built yet is drawn as far as the item itself goes.
 */
export function buildModel(job0, { built = null, standards = {} } = {}) {
  // (round 8) lined duct at its sheet metal size when the drawings give clear inside sizes (job.js withMetal)
  const job = withMetal(job0, standards);
  const st = settings(standards);
  const has = (kind, id) => !built || built.has(itemKey(kind, id));
  const out = { pieces: [], parts: [], ends: [], boxes: [], runGeo: new Map() };
  const heights = job.heights || {};
  const ceiling = heights.ceiling ?? 9 * 12;
  const levelH = heights.levelHeight ?? 168;
  const runs = new Map(job.runs.map((r) => [r.id, r]));
  // first pass: every run's own 3D polyline (taps moved to their main's wall)
  for (const r of job.runs) out.runGeo.set(r.id, runPolyline(r, runs, job, st));
  for (const r of job.runs) {
    if (!has('run', r.id)) continue;
    buildRun(out, r, out.runGeo.get(r.id), runs, job, st, { ceiling, levelH });
  }
  teePieces(out, job, runs, has);
  for (const v of job.vavs) if (has('vav', v.tag)) buildVav(out, v, job, st);
  for (const t of job.terminals) if (has('terminal', t.tag)) buildTerminal(out, t, job, st, runs, ceiling);
  for (const e of job.equipment) if (has('equipment', e.tag)) buildEquipment(out, e, job, st, levelH, ceiling);
  return out;
}

// ───────────────────────────── a run's centerline ─────────────────────────────

/**
 * A tee is where ducts end on each other (their ends name each other in `with`): one fitting piece at the end of the
 * biggest duct, which carries on through it, shaped for the biggest of the others (three ducts: a tee; four: a cross).
 * Ends that name no one (a tee with nothing at it) have no piece.
 */
function teePieces(out, job, runs, has) {
  const seen = new Set();
  const sizeAt = (m) => (m.which === 'start' ? m.r.segs[0].size : m.r.segs[m.r.segs.length - 1].size);
  for (const r of job.runs) {
    for (const which of ['start', 'end']) {
      const e = r[which];
      if (e.k !== 'tee' || !(e.with || []).length) continue;
      const ends = [{ r, which }];
      for (const id of e.with) {
        const o = runs.get(id);
        if (!o || o === r) continue;
        const ow = o.end.k === 'tee' && (o.end.with || [r.id]).includes(r.id) ? 'end' : o.start.k === 'tee' && (o.start.with || [r.id]).includes(r.id) ? 'start' : null;
        if (ow) ends.push({ r: o, which: ow });
      }
      if (ends.length < 2) continue;
      const sig = ends.map((m) => `${m.r.id}:${m.which}`).sort().join('|');
      if (seen.has(sig)) continue;
      seen.add(sig);
      const main = ends.reduce((a, b) => (sizeArea(sizeAt(b)) > sizeArea(sizeAt(a)) + 1e-6 ? b : a));
      if (!has('run', main.r.id)) continue;
      const geo = out.runGeo.get(main.r.id);
      if (!geo || geo.pts.length < 2) continue;
      const n = geo.pts.length;
      const p = main.which === 'start' ? geo.pts[0] : geo.pts[n - 1];
      const q = main.which === 'start' ? geo.pts[1] : geo.pts[n - 2];
      const dv = [p[0] - q[0], p[1] - q[1], 0];
      const l = Math.hypot(dv[0], dv[1]) || 1;
      const axis = [dv[0] / l, dv[1] / l, 0];
      const size = sizeAt(main);
      const widest = Math.max(...ends.filter((m) => m !== main).map((m) => sizeAt(m).w));
      const x = Math.min(l / 2, widest / 2 + 2);
      out.pieces.push({
        key: itemKey('run', main.r.id),
        run: main.r.id,
        sys: main.r.sys,
        label: `${main.r.id} tee`,
        kind: 'tee',
        at: p.slice(),
        a: v3.sub(p, v3.mul(axis, x)),
        b: v3.add(p, v3.mul(axis, x * 0.25)),
        axis,
        size,
        wdir: levelWidthDir(axis),
        which: main.which,
        ports: ends.length,
        on: ends.filter((m) => m !== main).map((m) => m.r.id),
      });
    }
  }
}

/** A run's 3D points: plan points at each segment's height; a tap's first point moved out to its main's side. */
export function runPolyline(r, runs, job, st = { collar: 4, rectR: 1, roundR: 1.5 }) {
  const n = r.pts.length;
  const z = (i) => r.segs[Math.min(i, r.segs.length - 1)].z ?? (job.heights?.ceiling ?? 108) + 6 + r.segs[Math.min(i, r.segs.length - 1)].size.d / 2;
  // each segment carries its own z; a vertex between two heights belongs to the segment before it (the offset is
  // made in the segment after)
  const pts = r.pts.map((p, i) => [p[0], p[1], z(Math.max(0, i - 1))]);
  pts[0][2] = z(0);
  const out = { pts };
  if (r.start.k === 'tap' && runs.get(r.start.on)) {
    const parent = runs.get(r.start.on);
    const at = closestOnRun(parent, r.pts[0]);
    if (at) {
      const dir = planDir(r.pts[0], r.pts[1]);
      const half = parent.segs[at.seg].size.w / 2;
      const face = faceOf(r.start);
      // (round 136: a tap on the main's top or bottom leaves from the main's centerline, up or down, and turns)
      if (!face) pts[0] = [r.pts[0][0] + dir[0] * half, r.pts[0][1] + dir[1] * half, z(0)];
      // (a tap leaning off the face - a shoe, or round duct at an angle round it - turns out beside the main's centerline)
      const mseg = parent.segs[at.seg], lean = face ? leanOf(r.start, parent, at.seg, dir, st, r.segs[0].size, mseg.z ?? z(0), r.pts[0]) : null;
      if (lean) pts[0] = [lean.T[0], lean.T[1], z(0)];
      out.tapOn = { run: parent.id, seg: at.seg, center: [r.pts[0][0], r.pts[0][1], mseg.z ?? z(0)], half, size: mseg.size, ...(face ? { face, ...mainFaces(mseg, z(0)), ...(lean ? { lean } : {}) } : {}) };
    }
  }
  // a run tapped on a main at its end too (a duct drawn from one main onto another): its last point at that main's side
  if (r.end.k === 'tap' && runs.get(r.end.on)) {
    const parent = runs.get(r.end.on);
    const k = n - 1;
    const at = closestOnRun(parent, r.pts[k]);
    if (at) {
      const dir = planDir(r.pts[k], r.pts[k - 1]);
      const half = parent.segs[at.seg].size.w / 2;
      const zk = z(r.segs.length - 1);
      const face = faceOf(r.end);
      if (!face) pts[k] = [r.pts[k][0] + dir[0] * half, r.pts[k][1] + dir[1] * half, zk];
      const mseg = parent.segs[at.seg], lean = face ? leanOf(r.end, parent, at.seg, dir, st, r.segs[r.segs.length - 1].size, mseg.z ?? zk, r.pts[k]) : null;
      if (lean) pts[k] = [lean.T[0], lean.T[1], zk];
      out.tapOnEnd = { run: parent.id, seg: at.seg, center: [r.pts[k][0], r.pts[k][1], mseg.z ?? zk], half, size: mseg.size, ...(face ? { face, ...mainFaces(mseg, zk), ...(lean ? { lean } : {}) } : {}) };
    }
  }
  return out;
}

/** Whether a tap end is made as a shoe (the fitting that enters at 45 degrees). */
export const isShoeEnd = (e) => /shoe/.test(e?.jt?.type || '');
/**
 * A tap on a main's face that leans (round 136): a shoe tap leaves 45 degrees toward its branch; on round duct a tap
 * `angle` degrees round it (0 top, 90 left looking along the run, 180 bottom, 270 right) leaves along that radius.
 * -> { n: the leg's unit direction away from the main, B: where the collar meets the main, T: where the turn is, rise }
 * or null (a plain top / bottom tap, which leaves straight up or down from the centerline).
 */
export function leanOf(e, parent, segIx, t, st, bsize, mz, c) {
  const face = faceOf(e);
  if (!face) return null;
  const pseg = parent.segs[segIx], round = pseg.size.shape === 'round';
  const k = Math.min(segIx, parent.pts.length - 2);
  const md = planDir(parent.pts[k], parent.pts[k + 1]);
  const left = [-md[1], md[0]];
  const ang = round && Number.isFinite(e.angle) ? (((e.angle % 360) + 360) % 360) : null;
  let nz = face === 'top' ? 1 : -1, hdir = null, sx = 0, angled = false;
  if (ang != null && ang % 180 !== 0 && Math.abs(Math.cos((ang * Math.PI) / 180)) >= 0.3) {
    const cs = Math.cos((ang * Math.PI) / 180), sn = Math.sin((ang * Math.PI) / 180);
    nz = cs; sx = Math.abs(sn); hdir = sn > 0 ? left : [-left[0], -left[1]]; angled = true;
  } else if (isShoeEnd(e)) {
    const h = Math.SQRT1_2; nz = nz * h; sx = h; hdir = [t[0], t[1]];
  }
  if (!hdir) return null;
  const sgn = nz > 0 ? 1 : -1;
  const n = [hdir[0] * sx, hdir[1] * sx, nz];
  const Rm = angled ? pseg.size.w / 2 : 0;
  const B = angled ? [c[0] + n[0] * Rm, c[1] + n[1] * Rm, mz + n[2] * Rm] : [c[0], c[1], mz + sgn * (round ? pseg.size.w : pseg.size.d) / 2];
  const bd = bsize.shape === 'round' ? bsize.w : bsize.d;
  const rise = st.collar + Math.max((bsize.shape === 'round' ? st.roundR : st.rectR) * bd, bd / 2 + 1);
  const len = rise / Math.abs(nz);
  return { n, B, T: [B[0] + n[0] * len, B[1] + n[1] * len, B[2] + n[2] * len], rise, angled };
}

/**
 * (round 136) The taps whose first leg turns back over their lean by more than the sharpest elbow TAKEOFF builds (90
 * degrees): a tap leaning off a round main's side (its Angle) whose branch runs off the other way. A shoe leans toward its
 * own branch and a plain top or bottom tap turns a quarter, so only the angled taps can. -> [{ run, which, deg, text }]
 */
export function sharpTaps(job, maxDeg = 90) {
  const out = [];
  const runs = new Map(job.runs.map((r) => [r.id, r]));
  for (const r of job.runs) {
    for (const which of ['start', 'end']) {
      const e = r[which];
      if (!faceOf(e) || !Number.isFinite(e.angle) || !runs.get(e.on) || r.pts.length < 2) continue;
      const parent = runs.get(e.on);
      const k = which === 'start' ? 0 : r.pts.length - 1;
      const at = closestOnRun(parent, r.pts[k]);
      if (!at) continue;
      const dir = which === 'start' ? planDir(r.pts[0], r.pts[1]) : planDir(r.pts[k], r.pts[k - 1]);
      const lean = leanOf(e, parent, at.seg, dir, { collar: 4, rectR: 1, roundR: 1.5 }, r.segs[Math.min(r.segs.length - 1, which === 'start' ? 0 : r.segs.length - 1)].size, 0, r.pts[k]);
      if (!lean) continue;
      const cos = Math.max(-1, Math.min(1, lean.n[0] * dir[0] + lean.n[1] * dir[1]));
      const deg = (Math.acos(cos) * 180) / Math.PI;
      if (deg > maxDeg + 1e-6) {
        const ang = Math.round(((e.angle % 360) + 360) % 360);
        out.push({ run: r.id, which, deg, text: `${r.id}'s tap leans ${ang}° round ${parent.id} but its branch runs off the other way: it would turn ${Math.round(deg)}° back over the tap (${maxDeg}° at most, the sharpest elbow built). Put the tap on the other side (Angle ${(360 - ang) % 360}°) or run the branch away from it` });
      }
    }
  }
  return out;
}

/** A tap's face on its main: 'top' | 'bottom' | null (the side). */
export const faceOf = (e) => (e?.k === 'tap' && (e.face === 'top' || e.face === 'bottom') ? e.face : null);
/** A main's top and bottom (inches) where a tap sits on it: its centerline z (the segment's own, else `zDefault`) and its depth. */
function mainFaces(seg, zDefault) {
  const z = seg.z ?? zDefault;
  const h = (seg.size.shape === 'round' ? seg.size.w : seg.size.d) / 2;
  return { mainTop: z + h, mainBottom: z - h };
}

function planDir(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  return l > EPS ? [dx / l, dy / l, 0] : [1, 0, 0];
}

/** Where a plan point falls on a run: { seg, t, dist, at: [x, y] }. */
export function closestOnRun(run, p) {
  let best = null;
  for (let i = 0; i < run.pts.length - 1; i++) {
    const a = run.pts[i], b = run.pts[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy;
    const t = L2 > EPS ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    const q = [a[0] + dx * t, a[1] + dy * t];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (!best || d < best.dist) best = { seg: i, t, dist: d, at: q };
  }
  return best;
}

// ───────────────────────────── a run's pieces ─────────────────────────────

function buildRun(out, r, geo, runs, job, st, { ceiling, levelH, key: keyOver = null, label: labelOver = null, runout = false }) {
  const key = keyOver || itemKey('run', r.id);
  const label = labelOver || r.id;
  const pts = geo.pts;
  const n = pts.length;
  const sizeAt = (i) => r.segs[Math.min(i, r.segs.length - 1)].size;
  const L = [];
  for (let i = 0; i < n - 1; i++) L.push(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
  const dirs = [];
  for (let i = 0; i < n - 1; i++) dirs.push(planDir(pts[i], pts[i + 1]));
  // a riser standing alone (round 7: the drawing's "R/A DUCT UP TO RTU-1", standing in the ceiling, open below): only
  // the riser - the line is its plan spot and the way its depth lies
  const alone = runout ? null : r.end.k === 'riser' && r.end.alone ? 'end' : r.start.k === 'riser' && r.start.alone ? 'start' : null;
  if (alone) { riserAlone(out, r, pts, dirs, sizeAt, alone, { ceiling, levelH, label, st, job }); return; }
  // how far along the run (plan) each segment starts: an accessory's place is a distance from the run's start
  const cum = [0];
  for (let i = 0; i < n - 1; i++) cum.push(cum[i] + L[i]);
  // (round 7) a flex connector where the line meets a fan or an air handler - the specs' flexible connections at fans:
  // in its straight at that end, just clear of the unit (a rect or flat oval duct; round ducts on small fans are clamped)
  if (!runout) {
    const fc = ['start', 'end'].filter((w) => fanFlexAt(job, r[w], st.fanFlex) && sizeAt(w === 'start' ? 0 : n - 2).shape !== 'round');
    if (fc.length) {
      const len = Math.max(2, st.flexConn || 6);
      const extra = fc.map((w) => {
        const off = clearOfUnit(job, r[w].tag, pts, cum, w);
        return { s: w === 'start' ? off + len / 2 : cum[n - 1] - off - len / 2, type: 'flex_section', len, auto: true, fc: w };
      });
      r = { ...r, acc: [...(r.acc || []), ...extra] };
    }
  }
  // (round 8, L12) a jog in plan made in one piece - the shop's offset transition: the line steps off its way and back
  // onto it over a short slanted leg (its legs before and after in line), rectangular, nothing on the slanted leg - one
  // fitting from vertex to vertex (AlmostCAM's rectangular transition, its outlet off to the side), no elbows and no
  // straight between. Steeper or longer than the Takeoff Standards' plan offset, or made as two elbows in PROPERTIES:
  // the elbows (jogs.js)
  const jogs = new Map();
  if (!runout) {
    for (let k = 1; k + 2 <= n - 1; k++) {
      if (jogs.has(k - 1)) continue;
      const jg = jogAt(pts, k);
      if (jg && jogOnePiece(job, r, k, jg, { planOffset: st.planOffset })) jogs.set(k, jg);
    }
  }
  const jogVtx = new Set([...jogs.keys()].flatMap((k) => [k, k + 1]));
  // (the jogs that could be one piece but are elbows - the person's say, or past the standards: their elbows say so, for
  // PROPERTIES' Type)
  const jogCand = new Map();
  if (!runout) {
    for (let k = 1; k + 2 <= n - 1; k++) {
      if (jogs.has(k) || jogVtx.has(k) || jogVtx.has(k + 1)) continue;
      const jg = jogAt(pts, k);
      if (!jg || jg.deg > JOG_MAX_DEG || sizeAt(k - 1).shape !== 'rect' || sizeAt(k).shape !== 'rect' || jogBlocked(job, r, k)) continue;
      for (const v of [k, k + 1]) if (!jogCand.has(v)) jogCand.set(v, k);
    }
  }
  // (round 8, L13) a riser at a corner: where the line turns and changes height at once (cornerRiserAt) - the shop's two
  // bends, an elbow off the run into a riser on the corner and an elbow out of it into the next leg; not the turn in plan
  // and an offset after it (three)
  const cornerRisers = new Map();
  if (!runout) {
    for (let k = 1; k < n - 1; k++) {
      if (jogVtx.has(k)) continue;
      const cr = cornerRiserAt(r, k, pts, dirs, L, n, st);
      if (cr) cornerRisers.set(k, cr);
    }
  }
  // corners: the turn at each inner vertex and the elbow's tangent length
  const trimStart = new Array(n - 1).fill(0), trimEnd = new Array(n - 1).fill(0);
  const corners = [];
  for (let k = 1; k < n - 1; k++) {
    // (a jog made in one piece turns in its own fitting: no elbow)
    if (jogVtx.has(k)) { corners[k] = null; continue; }
    const a = dirs[k - 1], b = dirs[k];
    const cos = Math.max(-1, Math.min(1, v3.dot(a, b)));
    const theta = Math.acos(cos);
    if (theta < 0.02) { corners[k] = null; continue; }
    const crs = cornerRisers.get(k);
    if (crs?.on) {
      // the riser on the corner: each elbow's radius off its duct's depth (the depth turns into the bend), no more than
      // the room along its leg, both within the height; too tight for a radius: square throat
      const sA = sizeAt(k - 1), sB = sizeAt(k);
      const ratio = sA.shape === 'round' ? st.roundR : st.rectR;
      let R1 = Math.max(ratio * crs.dA, crs.dA / 2 + 1), R2 = Math.max(ratio * crs.dB, crs.dB / 2 + 1);
      const roomA = (k - 1 > 0 && corners[k - 1] ? L[k - 1] / 2 : L[k - 1]) - 3;
      const roomB = (k < n - 2 && !jogVtx.has(k + 1) ? L[k] / 2 : L[k]) - 3;
      R1 = Math.min(R1, Math.max(0, roomA));
      R2 = Math.min(R2, Math.max(0, roomB));
      const vert = Math.abs(crs.dz);
      if (R1 + R2 > vert) { const f = vert / (R1 + R2); R1 *= f; R2 *= f; }
      const sq = r.style === 'mitered' || r.fit?.[k]?.elbow === 'mitered';
      const mit1 = sq || R1 < crs.dA / 2 + 0.5, mit2 = sq || R2 < crs.dB / 2 + 0.5;
      if (mit1) R1 = 0;
      if (mit2) R2 = 0;
      trimEnd[k - 1] = R1;
      trimStart[k] = R2;
      corners[k] = { riser: true, theta, R1, R2, mit1, mit2, a, b, size: sA, sizeB: sB, zA: crs.zA, zB: crs.zB, dA: crs.dA, dB: crs.dB };
      continue;
    }
    const s = sizeAt(k - 1);
    const ratio = s.shape === 'round' ? st.roundR : st.rectR;
    let R = Math.max(ratio * planWidth(s), s.w / 2 + 1);
    // a throat a person set for the elbow's AlmostCAM fitting is the one drawn (round 7: TAKEOFF's Square Throat
    // Elbow, a radius elbow with no throat radius - drawn with half an inch, its heel still round)
    const own = ownThroat(r.fit?.[k]);
    if (own != null) R = s.w / 2 + Math.max(0.5, own);
    const tan = Math.tan(theta / 2);
    // room on each side: half a segment when the other end also turns, the whole segment otherwise (less 3" each)
    const roomBefore = (k - 1 > 0 && corners[k - 1] ? L[k - 1] / 2 : L[k - 1]) - 3;
    const roomAfter = (k < n - 2 && !jogVtx.has(k + 1) ? L[k] / 2 : L[k]) - 3;
    const maxT = Math.max(0, Math.min(roomBefore, roomAfter));
    let mitered = false;
    if (R * tan > maxT) {
      R = maxT / Math.max(tan, EPS);
      if (R < s.w / 2 + 0.5) mitered = true;
    }
    // the run's style, then the elbow's own type (TAKEOFF's properties: radius or mitered at this vertex)
    if (r.style === 'mitered') mitered = true;
    const f = r.fit?.[k];
    if (f?.elbow === 'mitered') mitered = true;
    else if (f?.elbow === 'radius' && R >= s.w / 2 + 0.5) mitered = false;
    const T = mitered ? 0 : R * tan;
    trimEnd[k - 1] = T;
    trimStart[k] = T;
    corners[k] = { theta, R, T, mitered, a, b, size: s, ...(crs ? { riserCan: true } : {}) };
  }
  // a riser at an end: the turn up sits on the riser's plan spot, so a radius elbow's radius comes off the level duct
  // (a mitered turn takes none; with no room for a radius the turn is mitered)
  // (round 7) a drop at an end turns down the same way: an elbow down on the drop's spot - its radius no more than
  // the room down to where the drop ends (a shop makes the turn down; the takeoff counted none)
  const riserTurn = (which) => {
    const e = which === 'start' ? r.start : r.end;
    const drop = e.k === 'drop' && e.mount !== 'end';
    // (round 136) a tap on its main's top or bottom: the branch leaves up or down and turns - a turn at the tap's spot
    const onFace = !runout && faceOf(e) ? (which === 'start' ? geo.tapOn : geo.tapOnEnd) : null;
    if (runout || (e.k !== 'riser' && !drop && !onFace)) return null;
    const i = which === 'start' ? 0 : n - 2;
    const s = sizeAt(i);
    const ratio = s.shape === 'round' ? st.roundR : st.rectR;
    let R = r.style === 'mitered' ? 0 : Math.max(ratio * s.d, s.d / 2 + 1);
    const room = L[i] - (which === 'start' ? trimEnd[i] : trimStart[i]) - 3;
    if (R > room) R = Math.max(0, room);
    if (onFace) {
      // the room between the branch's centerline and the collar on the main's face
      const z0 = pts[which === 'start' ? 0 : n - 1][2];
      const avail = e.face === 'top' ? z0 - (onFace.mainTop + st.collar) : onFace.mainBottom - st.collar - z0;
      if (Number.isFinite(avail) && R > avail) R = Math.max(0, avail);
    }
    if (drop) {
      const z = pts[which === 'start' ? 0 : n - 1][2];
      const down = z - dropBottom(e, ceiling, !!job?.heights?.exposed);
      if (Number.isFinite(down) && R > down) R = Math.max(0, down);
    }
    if (R < s.d / 2 + 0.5) R = 0;
    // a tap leaning off its face turns less (or more) than a quarter: the arc's tangent length
    let tl = R;
    if (onFace?.lean && R > 0) {
      const a = which === 'start' ? 0 : n - 1, b = which === 'start' ? 1 : n - 2;
      const tt = planDir(pts[a], pts[b]);
      const cosφ = Math.max(-0.999, Math.min(0.999, onFace.lean.n[0] * tt[0] + onFace.lean.n[1] * tt[1]));
      tl = R * Math.tan(Math.acos(cosφ) / 2);
    }
    if (which === 'start') trimStart[0] += tl; else trimEnd[n - 2] += tl;
    return { R, tl, mitered: R === 0 };
  };
  const turns = { start: riserTurn('start'), end: riserTurn('end') };
  // which segment's straight each accessory goes in: the one it is in, else the nearest
  // an accessory's place: its own distance along the run (a runout's damper), else where its plan point falls
  const accAt = (r.acc || []).map((ac) => {
    if (Number.isFinite(ac.s)) return ac.s;
    const c = ac.xy ? closestOnRun({ pts }, ac.xy) : null;
    return c ? cum[c.seg] + c.t * L[c.seg] : 0;
  });
  const accHome = (r.acc || []).map((ac, j) => {
    const sAt = accAt[j];
    let best = -1, bd = Infinity;
    for (let i = 0; i < n - 1; i++) {
      // (a jog's slanted leg is its offset fitting: nothing goes in it)
      if (jogs.has(i)) continue;
      const lo = cum[i] + trimStart[i], hi = cum[i] + L[i] - trimEnd[i];
      if (hi - lo < 2) continue;
      const dd = sAt < lo ? lo - sAt : sAt > hi ? sAt - hi : 0;
      if (dd < bd) { bd = dd; best = i; }
    }
    return best;
  });
  // straights, transitions / offsets, elbows
  const zs = pts.map((p) => p[2]);
  // how far a transition at vertex k (where segment k starts) reaches back into segment k-1's straight - kept clear by
  // what sits in that straight (a damper never ends up inside a transition)
  const backAt = (k) => {
    if (k <= 0 || k >= n - 1 || corners[k] || jogs.has(k) || jogs.has(k - 1)) return 0;
    const prev = sizeAt(k - 1), size = sizeAt(k);
    const z0 = r.segs[Math.min(k - 1, r.segs.length - 1)].z ?? zs[k], z1 = r.segs[Math.min(k, r.segs.length - 1)].z ?? zs[k + 1];
    if (!(sameSize(prev, size) === false || Math.abs(z1 - z0) > 0.25)) return 0;
    const deg = r.fit?.[k]?.offsetDeg;
    const need = transitionLength(prev, size, deg ? { ...st, offset: (deg * Math.PI) / 180, ownSlope: true } : st, z1 - z0);
    return Math.min(need / 2, Math.max(0, L[k - 1] - trimStart[k - 1] - 6));
  };
  for (let i = 0; i < n - 1; i++) {
    const size = sizeAt(i);
    const z0 = i === 0 ? zs[0] : (r.segs[Math.min(i - 1, r.segs.length - 1)].z ?? zs[i]);
    const z1 = r.segs[Math.min(i, r.segs.length - 1)].z ?? zs[i + 1];
    const prev = i > 0 ? sizeAt(i - 1) : null;
    const d = dirs[i];
    const wdir = levelWidthDir(d);
    let s0 = trimStart[i];
    const s1 = L[i] - trimEnd[i];
    const P = (s, z) => [pts[i][0] + d[0] * s, pts[i][1] + d[1] * s, z];
    const jg = jogs.get(i);
    if (jg) {
      // (round 8, L12) the jog's slanted leg is its offset transition, vertex to vertex: its ends square to the way the
      // line runs (axis), its outlet over by off (+ to the left of the way) and up or down by the heights' change
      const a = [pts[i][0], pts[i][1], z0], b = [pts[i + 1][0], pts[i + 1][1], z1];
      const axis = dirs[i - 1], wd = levelWidthDir(axis);
      const sa = prev, sb = size;
      out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'transition', a, b, sizeA: sa, sizeB: sb, size: bigger(sa, sb), wdir: wd, axis, need: jg.along, length: jg.along, short: false, offset: Math.abs(z1 - z0) > 0.25, seg: i, jog: { off: Math.round(jg.off * 16) / 16, deg: Math.round(jg.deg * 10) / 10 } });
      transitionBoxes(out, key, out.pieces.length - 1, a, b, sa, sb, wd);
      continue;
    }
    // a change of size or height where this segment starts: a transition / offset from the size before
    // (a reducing elbow at this segment's start changes the size itself: no transition after it)
    // (a flush side keeps its height: the centre steps half the change of depth, which is the elbow's own)
    const dOf = (z) => (z ? (z.shape === 'round' ? z.w : z.d) : 0);
    const reducing = i > 0 && !!corners[i] && REDUCING_ELBOWS.has(r.fit?.[i]?.jElbow?.type) && Math.abs(z1 - z0) <= Math.abs(dOf(prev) - dOf(size)) / 2 + 0.25;
    // (the height a riser on the corner takes is its own: no offset after it)
    const changes = i > 0 && !reducing && !cornerRisers.get(i)?.on && (sameSize(prev, size) === false || Math.abs(z1 - z0) > 0.25);
    if (changes) {
      // an offset's own slope when it was given one (TAKEOFF's properties), else the standards'
      const deg = r.fit?.[i]?.offsetDeg;
      const need = transitionLength(prev, size, deg ? { ...st, offset: (deg * Math.PI) / 180, ownSlope: true } : st, z1 - z0);
      const room = Math.max(0, s1 - s0);
      const turned = !!corners[i];
      // collinear: the transition straddles the vertex (half back into the segment before, when it has room)
      let back = 0;
      // (not back into a jog's offset fitting: it ends at the vertex)
      if (!turned && !jogs.has(i - 1)) back = Math.min(need / 2, Math.max(0, L[i - 1] - trimStart[i - 1] - 6));
      const len = Math.min(need - back, room);
      const a = turned ? P(s0, z0) : [pts[i][0] - d[0] * back, pts[i][1] - d[1] * back, z0];
      const b = P(s0 + len, z1);
      // (an offset is drawn as what it is made as: one gored piece bending smoothly, or two elbows with straight
      // duct between them at the slope - TAKEOFF's Type; a round or oval one is gored unless picked otherwise)
      const offType = r.fit?.[i]?.jTrans?.type || null;
      out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'transition', a, b, sizeA: prev, sizeB: size, size: bigger(prev, size), wdir, need, length: len + back, short: len + back < need - 0.5, offset: Math.abs(z1 - z0) > 0.25, seg: i, ...(offType ? { offType } : {}) });
      transitionBoxes(out, key, out.pieces.length - 1, a, b, prev, size, wdir);
      if (back > 0) {
        // the straight before this vertex stops where the transition begins
        const last = findLastStraight(out, r.id, i - 1);
        if (last != null) shortenEnd(out, last, back);
      }
      s0 += len;
    }
    if (s1 - s0 > 0.5) {
      // the straight, cut where an accessory (a damper, an access door...) sits in it
      const jl = jointLength(job, { jointIn: { value: st.joint } });
      const straight = (u0, u1) => {
        const a = P(u0, z1), b = P(u1, z1);
        out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'straight', a, b, size, wdir, seg: i });
        addBox(out, key, out.pieces.length - 1, a, b, size, wdir, 'straight');
        // joints along it, measured from where this straight starts
        // the takeoff's own joint length, else the shop's (Preferences > Takeoff Standards)
        // (0.65.0) where AlmostCAM cuts it (cuts.js): a short remainder shares the last full joint - the shop drawing writes
        // each piece's length between these joints
        const cuts = cutLengths(u1 - u0, jl);
        let s = u0;
        for (let n = 0; n + 1 < cuts.length && n < 5000; n++) { s += cuts[n]; out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'joint', at: P(s, z1), axis: d, size, wdir, seg: i }); }
      };
      let u = s0;
      for (const ac of accessoriesIn(r, i, cum[i], s0, Math.max(s0 + 0.5, s1 - backAt(i + 1)), accHome, accAt, { ...st, joint: jl })) {
        if (ac.a - u > 0.5) straight(u, ac.a);
        const a = P(ac.a, z1), b = P(ac.b, z1);
        // (a tee's branch where it is drawn, in its trunk: from the trunk's first end, AlmostCAM's Branch position)
        const rising = RISING.has(ac.type);
        const half = rising ? Math.min((ac.b - ac.a) / 2, risingSize(r.acc?.[ac.index]).d / 2) : 0;
        const spot = rising ? Math.max(ac.a + half, Math.min(ac.b - half, ac.spot ?? (ac.a + ac.b) / 2)) : null;
        // (a flex connector at a fan is the line's end's - no accessory of the takeoff's own: its index is none)
        out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'accessory', type: ac.type, acc: ac.fc ? null : ac.index, auto: !!ac.auto, a, b, size, wdir, seg: i, short: ac.short, ...(ac.inJoint ? { inJoint: true } : {}), ...(rising ? { branchAt: spot - ac.a } : {}), ...(ac.fc ? { fc: ac.fc, unit: r[ac.fc].tag } : {}) });
        addBox(out, key, out.pieces.length - 1, a, b, size, wdir, 'accessory');
        // a rising branch straight (a tee up): its riser, from the duct's top up to the floor or roof above (a tee down:
        // its drop, from the duct's bottom down to the unit under it)
        if (rising) risingRiser(out, r, key, label, ac.index, P(spot, z1), size, wdir, levelH, job);
        u = Math.max(u, ac.b);
      }
      if (s1 - u > 0.5) straight(u, s1);
    } else {
      // (round 7) no straight left in this stretch - its tap's collar and an offset take all of it: what sits in it goes on
      // into the next stretch's straight, at its start (a runout's damper had gone from the model and the list); on the
      // last stretch it shows short at its end - never dropped
      const mine = (r.acc || []).map((_, index) => index).filter((index) => accHome[index] === i);
      if (mine.length && i < n - 2) for (const index of mine) { accHome[index] = i + 1; accAt[index] = cum[i + 1]; }
      else if (mine.length) {
        for (const ac of accessoriesIn(r, i, cum[i], Math.max(0, s0 - 0.5), s0 + 0.5, accHome, accAt, { ...st, joint: 0 })) {
          const a = P(ac.a, z1), b = P(ac.b, z1);
          out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'accessory', type: ac.type, acc: ac.fc ? null : ac.index, auto: !!ac.auto, a, b, size, wdir, seg: i, short: true, ...(ac.fc ? { fc: ac.fc, unit: r[ac.fc].tag } : {}) });
          addBox(out, key, out.pieces.length - 1, a, b, size, wdir, 'accessory');
        }
      }
    }
    // the elbow at the end of this segment
    const c = corners[i + 1];
    if (c?.riser) {
      cornerRiserPieces(out, { key, r, label, k: i + 1, c, at: pts[i + 1] });
      continue;
    }
    if (c) {
      const zc = z1;
      const V = [pts[i + 1][0], pts[i + 1][1], zc];
      if (c.mitered) {
        // a square-throat (mitered) elbow: the corner block at the vertex
        const half = c.size.w / 2;
        out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'elbow', mitered: true, at: V, dirA: c.a, dirB: c.b, half, size: c.size, sizeB: sizeAt(i + 1), wdir: levelWidthDir(c.a), R: 0, angle: c.theta, vtx: i + 1, ...(jogCand.has(i + 1) ? { jogAt: jogCand.get(i + 1) } : {}), ...(c.riserCan ? { riserCan: true } : {}) });
        const idx = out.pieces.length - 1;
        addBox(out, key, idx, v3.sub(V, v3.mul(c.a, half)), v3.add(V, v3.mul(c.a, half)), c.size, levelWidthDir(c.a), 'elbow');
        if (c.theta < Math.PI / 2 - 0.05 || c.theta > Math.PI / 2 + 0.05) addBox(out, key, idx, v3.sub(V, v3.mul(c.b, half)), v3.add(V, v3.mul(c.b, half)), c.size, levelWidthDir(c.b), 'elbow');
      } else {
        const start = v3.sub(V, v3.mul(c.a, c.T));
        const end = v3.add(V, v3.mul(c.b, c.T));
        // the arc's centre: from the start, toward the inside of the turn
        const turnLeft = v3.cross(c.a, c.b)[2] > 0;
        const inward = turnLeft ? levelWidthDir(c.a) : v3.mul(levelWidthDir(c.a), -1);
        const center = v3.add(start, v3.mul(inward, c.R));
        const piece = { key, run: r.id, sys: r.sys, label, kind: 'elbow', center, axis: [0, 0, turnLeft ? 1 : -1], from: v3.mul(inward, -1), angle: c.theta, R: c.R, size: c.size, sizeB: sizeAt(i + 1), radialIsWidth: true, start, end, at: V, vtx: i + 1, ...(jogCand.has(i + 1) ? { jogAt: jogCand.get(i + 1) } : {}), ...(c.riserCan ? { riserCan: true } : {}) };
        out.pieces.push(piece);
        arcBoxes(out, key, out.pieces.length - 1, piece);
      }
    }
  }
  // the two ends (a runout's are its spin-in and its flex: the terminal draws them)
  if (runout) return;
  endPieces(out, r, pts, dirs, sizeAt, 'start', { ceiling, levelH, job, runs, st, geo, turns, label });
  endPieces(out, r, pts, dirs, sizeAt, 'end', { ceiling, levelH, job, runs, st, geo, turns, label });
}

function sameSize(a, b) { return !!a && !!b && a.shape === b.shape && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.d - b.d) < 0.01; }
function bigger(a, b) { return { shape: a.shape === b.shape ? a.shape : 'rect', w: Math.max(a.w, b.w), d: Math.max(a.d, b.d) }; }

/**
 * (round 8, L13) A riser at vertex k of a run - the line turns there (at least 11 degrees) and changes height at once:
 * { zA, zB, dz, theta, dA, dB, on } (on: it is one; off: it could be, made the other way), or null. It is one when
 * PROPERTIES says so (fit[k].riser), the offset there is as steep as it goes (Slope 90 degrees), or the next leg has no
 * room for the offset at the Takeoff Standards' slope. Round, square, or a 90-degree corner whose next leg is the same duct
 * turned (its width the riser's depth) - a rectangular duct otherwise needs its turn in plan as well (three bends) - and
 * the height has room for both bends.
 */
export function cornerRiserAt(r, k, pts, dirs, L, n, st) {
  const a = dirs[k - 1], b = dirs[k];
  if (!a || !b) return null;
  const theta = Math.acos(Math.max(-1, Math.min(1, v3.dot(a, b))));
  if (theta < 0.2) return null;
  const sa = r.segs[Math.min(k - 1, r.segs.length - 1)], sb = r.segs[Math.min(k, r.segs.length - 1)];
  const zA = sa.z ?? pts[k][2], zB = sb.z ?? pts[k + 1][2];
  const dz = zB - zA;
  if (!(Math.abs(dz) > 0.25)) return null;
  const A = sa.size, B = sb.size;
  const dOf = (x) => (x.shape === 'round' ? x.w : x.d);
  const fits = (A.shape === 'round' && B.shape === 'round' && Math.abs(A.w - B.w) < 0.01)
    || (A.shape === 'rect' && sameSize(A, B) && Math.abs(A.w - A.d) <= 0.5)
    || (A.shape === 'rect' && B.shape === 'rect' && Math.abs(A.w - B.d) <= 0.5 && Math.abs(A.d - B.w) <= 0.5 && Math.abs(theta - Math.PI / 2) < 0.1);
  if (!fits) return null;
  const dA = dOf(A), dB = dOf(B);
  if (Math.abs(dz) < (dA + dB) / 2) return null;
  const f = r.fit?.[k] || {};
  const base = { zA, zB, dz, theta, dA, dB };
  if (f.riser === false) return { ...base, on: false };
  const deg = f.offsetDeg;
  let on = f.riser === true || deg >= 89;
  if (!on) {
    const need = transitionLength(B, B, deg ? { ...st, offset: (deg * Math.PI) / 180, ownSlope: true } : st, dz);
    const nextTurns = k + 1 < n - 1 && dirs[k + 1] && Math.acos(Math.max(-1, Math.min(1, v3.dot(dirs[k], dirs[k + 1])))) >= 0.02;
    const room = (nextTurns ? L[k] / 2 : L[k]) - 6;
    on = need > room;
  }
  return { ...base, on };
}

/** The riser on a corner's three pieces: the elbow off the run into it, the riser, the elbow out into the next leg. */
function cornerRiserPieces(out, { key, r, label, k, c, at }) {
  const V0 = [at[0], at[1], c.zA], V1 = [at[0], at[1], c.zB];
  const vdir = c.zB >= c.zA ? 1 : -1, U = [0, 0, vdir];
  const wA = levelWidthDir(c.a), wB = levelWidthDir(c.b);
  const common = { key, run: r.id, sys: r.sys, label, vtx: k, cornerRiser: k, planAngle: c.theta };
  let top, bot;
  // off the run into the riser (the depth turns into the bend)
  if (c.mit1) {
    const half = c.dA / 2;
    out.pieces.push({ ...common, kind: 'elbow', mitered: true, at: V0, dirA: c.a, dirB: U, half, size: c.size, wdir: wA, R: 0, angle: Math.PI / 2 });
    addBox(out, key, out.pieces.length - 1, v3.sub(V0, v3.mul(c.a, half)), v3.add(V0, v3.mul(c.a, half)), c.size, wA, 'elbow');
    top = v3.add(V0, v3.mul(U, half));
  } else {
    const start = v3.sub(V0, v3.mul(c.a, c.R1));
    const center = v3.add(start, v3.mul(U, c.R1));
    const end = v3.add(center, v3.mul(c.a, c.R1));
    const piece = { ...common, kind: 'elbow', center, axis: v3.norm(v3.cross(c.a, U)), from: v3.mul(U, -1), angle: Math.PI / 2, R: c.R1, size: c.size, radialIsWidth: false, wAxis: wA, start, end, at: V0 };
    out.pieces.push(piece);
    arcBoxes(out, key, out.pieces.length - 1, piece);
    top = end;
  }
  // out of the riser into the next leg
  if (c.mit2) {
    const half = c.dB / 2;
    out.pieces.push({ ...common, kind: 'elbow', mitered: true, at: V1, dirA: U, dirB: c.b, half, size: c.sizeB, wdir: wB, R: 0, angle: Math.PI / 2 });
    addBox(out, key, out.pieces.length - 1, v3.sub(V1, v3.mul(c.b, half)), v3.add(V1, v3.mul(c.b, half)), c.sizeB, wB, 'elbow');
    bot = v3.sub(V1, v3.mul(U, half));
  } else {
    const start = v3.sub(V1, v3.mul(U, c.R2));
    const center = v3.add(start, v3.mul(c.b, c.R2));
    const end = v3.add(center, v3.mul(U, c.R2));
    const piece = { ...common, kind: 'elbow', center, axis: v3.norm(v3.cross(U, c.b)), from: v3.mul(c.b, -1), angle: Math.PI / 2, R: c.R2, size: c.sizeB, radialIsWidth: false, wAxis: wB, start, end, at: V1 };
    out.pieces.push(piece);
    arcBoxes(out, key, out.pieces.length - 1, piece);
    bot = start;
  }
  // the riser between them: its width keeps the run's width direction, its depth lies along the run
  if ((bot[2] - top[2]) * vdir > 0.5) {
    out.pieces.push({ ...common, kind: 'straight', a: top, b: bot, size: { ...c.size }, wdir: wA, riser: true });
    addBox(out, key, out.pieces.length - 1, top, bot, c.size, wA, 'riser');
  }
}

/** Points along an elbow's centerline: center + R (cos t from + sin t (axis x from)), t from 0 to the angle. */
export function arcPoints(p, n) {
  const perp = v3.cross(p.axis, p.from);
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = (p.angle * i) / n;
    out.push(v3.add(p.center, v3.add(v3.mul(p.from, p.R * Math.cos(t)), v3.mul(perp, p.R * Math.sin(t)))));
  }
  return out;
}
/** Clash boxes along a radius elbow: one per chord of at most 30 degrees. */
function arcBoxes(out, key, idx, p) {
  const n = Math.max(2, Math.ceil(p.angle / (Math.PI / 6) - 1e-9));
  const pts = arcPoints(p, n);
  for (let i = 0; i < n; i++) {
    const mid = v3.lerp(pts[i], pts[i + 1], 0.5);
    const w = p.radialIsWidth ? v3.norm(v3.sub(mid, p.center)) : p.wAxis;
    addBox(out, key, idx, pts[i], pts[i + 1], p.size, w, 'elbow');
  }
}
/** Clash boxes along a transition / offset: three slices, each as big as the larger of its two ends. */
function transitionBoxes(out, key, idx, a, b, sa, sb, wdir) {
  const at = (t) => ({ w: sa.w + (sb.w - sa.w) * t, d: sa.d + (sb.d - sa.d) * t });
  for (let i = 0; i < 3; i++) {
    const p = at(i / 3), q = at((i + 1) / 3);
    addBox(out, key, idx, v3.lerp(a, b, i / 3), v3.lerp(a, b, (i + 1) / 3), { shape: 'rect', w: Math.max(p.w, q.w), d: Math.max(p.d, q.d) }, wdir, 'transition');
  }
}
/**
 * How far in from a line's end (plan inches along it) the duct comes out of the unit it is on (round 7: the flex
 * connector goes there) - 0 when the end is at the unit's face or outside it. The unit's footprint: its size (typed or
 * its kind's), its way (dir, else along x).
 */
function clearOfUnit(job, tag, pts, cum, which) {
  const u = job.equipment?.find((x) => x.tag === tag);
  if (!u?.xy) return 0;
  const size = u.size || UNIT_KINDS[unitKind(u.type)]?.size;
  if (!size) return 0;
  const al = u.dir ? v3.norm([u.dir[0], u.dir[1], 0]) : [1, 0, 0];
  const inside = (p) => {
    const dx = p[0] - u.xy[0], dy = p[1] - u.xy[1];
    return Math.abs(dx * al[0] + dy * al[1]) < size.l / 2 - 0.25 && Math.abs(-dx * al[1] + dy * al[0]) < size.w / 2 - 0.25;
  };
  const n = pts.length, total = cum[n - 1];
  const at = (s) => {
    const d = which === 'start' ? s : total - s;
    let i = 0;
    while (i < n - 2 && cum[i + 1] < d) i++;
    const t = cum[i + 1] - cum[i] > 1e-9 ? (d - cum[i]) / (cum[i + 1] - cum[i]) : 0;
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
  };
  let s = 0;
  while (s < total && inside(at(s))) s += 1;
  return Math.min(s, Math.max(0, total - 12));
}

/**
 * The accessories of a run that sit in segment i's straight (from s0 to s1 along the segment): [{ a, b, type, index,
 * auto, short }], in order, each kept inside the straight and clear of the one before it. at[j]: accessory j's
 * middle's distance along the run from its start (plan inches); its `len` its length.
 */
function accessoriesIn(r, i, c0, s0, s1, home, at, st) {
  const list = (r.acc || []).map((ac, index) => ({ ...ac, index, s: at[index] })).filter((ac) => home[ac.index] === i).sort((p, q) => p.s - q.s);
  const out = [];
  let from = s0;
  for (const ac of list) {
    const len = Math.max(2, ac.len || accessoryLength(ac.type, { accessoryIn: st.accessoryIn }));
    // no room left after the ones before it: it still shows (on the end of the straight, short) so it can be picked,
    // moved, deleted and is sent with its note - never dropped
    if (s1 - from < 2) {
      const L = Math.min(len, Math.max(0.5, s1 - s0));
      out.push({ a: s1 - L, b: s1, type: ac.type, index: ac.index, auto: ac.auto, fc: ac.fc, short: true, overlap: true });
      continue;
    }
    // a volume damper goes in the joint of straight it falls in, not a piece of its own (the shop's standard:
    // it needs to be in a piece with 12 inches of straight - a branch's in its shoe tap, a main's in a
    // full joint): that joint is its piece - the one the duct's joints mark, from where this straight starts
    if (VOLUME_DAMPERS.has(ac.type) && !ac.len && !ac.auto && st.joint > 0) {
      const jl = st.joint;
      const rel = Math.max(from, Math.min(s1, ac.s - c0));
      let a = Math.max(from, s0 + Math.floor((rel - s0) / jl) * jl);
      let b = Math.min(s1, a + jl);
      if (b - a < len) a = Math.max(from, b - len); // (the last bit of a straight: the joint before it too)
      if (b - a < len) b = Math.min(s1, a + len);
      out.push({ a, b, type: ac.type, index: ac.index, auto: ac.auto, short: b - a < len - 0.25, inJoint: true });
      from = b;
      continue;
    }
    const L = Math.min(len, s1 - from);
    let a = (ac.s - c0) - L / 2;
    a = Math.max(from, Math.min(a, s1 - L));
    out.push({ a, b: a + L, type: ac.type, index: ac.index, auto: ac.auto, fc: ac.fc, short: L < len - 0.25, spot: ac.s - c0 });
    from = a + L;
  }
  // (round 7) a tee up's or a tee down's trunk is as long as it needs to be: a straight shorter than the shop cuts on its
  // own (12") left between it and the cap, the fitting or the accessory beside it is folded into it - a main kept under
  // an inch of straight between its cap and its first tee down; its branch stays where it is drawn (spot)
  for (let k = 0; k < out.length; k++) {
    const o = out[k];
    if (!RISING.has(o.type) || o.overlap) continue;
    const lo = k ? out[k - 1].b : s0, hi = k < out.length - 1 ? out[k + 1].a : s1;
    if (o.a - lo > 0.01 && o.a - lo < FOLD_IN) o.a = lo;
    if (hi - o.b > 0.01 && hi - o.b < FOLD_IN) o.b = hi;
  }
  return out;
}
// the shortest straight the shop cuts on its own (AlmostCAM's shortest cut): shorter, it goes into the fitting beside it
const FOLD_IN = 12;

/**
 * A rising branch's riser (round 7, the shop's tee up): from the top of the duct it rises from (mid: the branch's spot on
 * the duct's centreline) straight up to the floor or roof above (levelH), its section across the duct w, along it d. The
 * fitting's own branch (its stub) is the riser's first inches: the takeoff list counts the rest as riser duct.
 */
function risingRiser(out, r, key, label, index, mid, size, wdir, levelH, job) {
  const ac = r.acc?.[index];
  const br = risingSize(ac);
  if (ac?.down) {
    // (round 7) a tee down: off the duct's bottom straight down to the top of the unit under it (an air handler on the
    // floor: two outlets up into the main over it), else a stub of the fitting's branch
    const bottom = mid[2] - (size.shape === 'round' ? size.w : size.d) / 2;
    const u = unitUnder(job, ac.to);
    const foot = u ? Math.min(bottom - 1, u.at[2] + u.size.h / 2) : bottom - Math.max(6, risingStub(ac));
    const a = [mid[0], mid[1], bottom], b = [mid[0], mid[1], foot];
    out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'straight', a, b, size: br, wdir, drop: true, down: true, rising: index, stub: Math.min(risingStub(ac), a[2] - b[2]), ...(ac.to ? { to: ac.to } : {}) });
    addBox(out, key, out.pieces.length - 1, a, b, br, wdir, 'riser');
    return;
  }
  const top = mid[2] + (size.shape === 'round' ? size.w : size.d) / 2;
  const a = [mid[0], mid[1], top], b = [mid[0], mid[1], Math.max(levelH, top + 12)];
  out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'straight', a, b, size: br, wdir, riser: true, rising: index, stub: Math.min(risingStub(ac), b[2] - a[2]), ...(ac?.to ? { to: ac.to } : {}) });
  addBox(out, key, out.pieces.length - 1, a, b, br, wdir, 'riser');
}

/**
 * A riser standing alone (the line's end `which` a riser alone): on that end's plan spot, from its foot in the ceiling
 * straight up to the floor or roof above (levelH); its width across the line, its depth along it. The line's other end is
 * the foot: open (on purpose, at existing duct, on another sheet - as that end says) or a cap.
 */
function riserAlone(out, r, pts, dirs, sizeAt, which, { ceiling, levelH, label, st = {}, job = null }) {
  const key = itemKey('run', r.id);
  const first = which === 'start';
  const P = first ? pts[0] : pts[pts.length - 1];
  const seg = first ? 0 : r.segs.length - 1;
  const size = sizeAt(seg);
  const wdir = levelWidthDir(dirs[first ? 0 : dirs.length - 1]);
  const foot = first ? 'end' : 'start';
  const e = r[which], f = r[foot];
  // (its foot where the takeoff says it stands open - round 7: an exhaust fan's duct "OED 9" below the ceiling" - else
  // just in the ceiling)
  // (round 7: a ventilator's duct up from the top of the fan in the ceiling - its foot on the unit, at the unit's top)
  const unitTop = f.k === 'unit' && f.tag ? unitTopZ(job, f.tag, ceiling) : null;
  const z0 = Number.isFinite(f.bottom) ? f.bottom : unitTop ?? ceiling + 3;
  // (up through the roof, finished above it - round 7: "terminate 24" above roof")
  const roof = !e.tag && e.roof ? e.roof : null;
  // (round 7: a riser through the floor above climbs that many levels - a first floor's dryer duct up through the roof)
  const topZ = riserTopZ(levelH, e);
  const z1 = Math.max(topZ + (roof?.above || 0), z0 + 12);
  const a = [P[0], P[1], z0], b = [P[0], P[1], z1];
  // (round 7) what is in it - a motorized damper "in the ductwork below the ceiling" - where it was put on it (its
  // middle's height; else just over its foot), the riser cut round it
  const accs = (r.acc || []).map((ac, index) => ({ ac, index, len: Math.max(2, ac.len || accessoryLength(ac.type, { accessoryIn: st.accessoryIn })) }))
    .map((x) => ({ ...x, mid: Number.isFinite(x.ac.z) ? x.ac.z : null }));
  let u = z0;
  const rest = accs.filter((x) => x.mid == null);
  const placed = accs.filter((x) => x.mid != null).sort((p, q) => p.mid - q.mid);
  const order = [...rest.map((x) => ({ ...x, mid: -Infinity })), ...placed];
  const straight = (za, zb) => {
    if (zb - za <= 0.5) return;
    const pa = [P[0], P[1], za], pb = [P[0], P[1], zb];
    out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'straight', a: pa, b: pb, size, wdir, riser: true, alone: true, which, seg });
    addBox(out, key, out.pieces.length - 1, pa, pb, size, wdir, 'riser');
  };
  for (const x of order) {
    let lo = Math.max(u, Math.min(z1 - x.len, x.mid === -Infinity ? u : x.mid - x.len / 2));
    // (no sliver of straight under it: an inch to its foot is the foot)
    if (lo - u < 2) lo = u;
    const hi = Math.min(z1, lo + x.len);
    if (hi - lo < 0.5) continue;
    straight(u, lo);
    const pa = [P[0], P[1], lo], pb = [P[0], P[1], hi];
    out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'accessory', type: x.ac.type, acc: x.index, auto: !!x.ac.auto, a: pa, b: pb, size, wdir, seg, short: hi - lo < x.len - 0.25, alone: true });
    addBox(out, key, out.pieces.length - 1, pa, pb, size, wdir, 'accessory');
    u = hi;
  }
  straight(u, z1);
  const fin = roof ? roofTop(out, { key, r, label, which, top: b, size, wdir, t: first ? v3.mul(dirs[0], -1) : dirs[dirs.length - 1], roof, st, roofZ: topZ }) : null;
  out.ends.push({ key, run: r.id, which, at: b, dir: [0, 0, 1], size, kind: 'riser', note: e.note || '', top: fin?.outlet || b, tag: e.tag || null, alone: true, ...(roof ? { roof: roof.top } : {}) });
  if (f.k === 'cap') {
    out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'cap', at: a, axis: [0, 0, -1], size, wdir, which: foot, ...(f.jt?.type ? { fit: f.jt.type } : {}) });
    out.ends.push({ key, run: r.id, which: foot, at: a, dir: [0, 0, -1], size, kind: 'cap', note: f.note || '', alone: true });
  } else if (f.k === 'unit' && f.tag) {
    out.ends.push({ key, run: r.id, which: foot, at: a, dir: [0, 0, -1], size, kind: 'unit', tag: f.tag, note: f.note || '', alone: true });
  } else {
    // (open below: a return's inlet in the ceiling - open on purpose unless its end says otherwise)
    const open = f.k === 'open';
    out.ends.push({ key, run: r.id, which: foot, at: a, dir: [0, 0, -1], size, kind: open && f.existing ? 'existing' : open && f.sheet ? 'continues' : 'open', note: open ? (f.note || '') : 'Open ended', tag: null, with: null, on: null, ...(open && f.sheet ? { sheet: true } : {}), alone: true, ...(Number.isFinite(f.bottom) ? { bottom: f.bottom } : {}) });
  }
}

/**
 * (round 7) A riser up through the roof, finished on top (ROOF_TOPS): its elbows turning over toward t (the run's way
 * on the plan) - a gooseneck down, an elbow down at 45 degrees, one out sideways - each a radius elbow of the riser's
 * size; a bird screen on its outlet; a rain cap on it; or the roof vent it stops in (bought, by others).
 * -> { outlet, dir }
 */
function roofTop(out, { key, r, label, which, top, size, wdir, t, roof, st = {}, roofZ = null }) {
  const spec = ROOF_TOPS[roof.top];
  const up = [0, 0, 1];
  // (a patch of the roof it goes through, see-through, so where the roof is reads - nothing counted)
  if (Number.isFinite(roofZ)) out.parts.push({ key, kind: 'roofpatch', run: r.id, which, at: [top[0], top[1], roofZ], size, wdir });
  let at = top, dir = up;
  const ratio = size.shape === 'round' ? (st.roundR ?? 1.5) : (st.rectR ?? 1.0);
  const R = Math.max(ratio * size.d, size.d / 2 + 1);
  for (const deg of spec?.elbows || []) {
    const angle = (deg * Math.PI) / 180;
    // the first turns over from straight up toward t, the next ones down
    const toward = Math.abs(dir[2]) > 0.999 ? t : [0, 0, -1];
    const center = v3.add(at, v3.mul(toward, R));
    const axis = v3.norm(v3.cross(dir, toward));
    const end = v3.add(center, v3.add(v3.mul(toward, -R * Math.cos(angle)), v3.mul(dir, R * Math.sin(angle))));
    const piece = { key, run: r.id, sys: r.sys, label, kind: 'elbow', roofTop: true, center, axis, from: v3.mul(toward, -1), angle, R, size, radialIsWidth: false, wAxis: wdir, start: at, end, at, which };
    out.pieces.push(piece);
    arcBoxes(out, key, out.pieces.length - 1, piece);
    dir = v3.norm(v3.add(v3.mul(toward, Math.sin(angle)), v3.mul(dir, Math.cos(angle))));
    at = end;
  }
  if (roof.top === 'cap') out.parts.push({ key, kind: 'raincap', run: r.id, which, at, size, wdir });
  else if (roof.top === 'vent') out.parts.push({ key, kind: 'roofvent', run: r.id, which, at, size, wdir });
  else if (roof.screen) out.parts.push({ key, kind: 'screen', run: r.id, which, at, dir, size, wdir });
  return { outlet: at, dir };
}

function findLastStraight(out, runId, seg) {
  for (let i = out.pieces.length - 1; i >= 0; i--) if (out.pieces[i].run === runId && out.pieces[i].kind === 'straight' && out.pieces[i].seg === seg) return i;
  return null;
}
// a wall louver's depth (round 7: an intake's, 6" - the duct stops at its back)
const LOUVER_DEEP = 6;
function firstStraight(out, runId, seg) {
  for (let i = 0; i < out.pieces.length; i++) if (out.pieces[i].run === runId && out.pieces[i].kind === 'straight' && out.pieces[i].seg === seg) return i;
  return null;
}
function shortenStart(out, idx, by) {
  const p = out.pieces[idx];
  const d = v3.norm(v3.sub(p.b, p.a));
  p.a = v3.add(p.a, v3.mul(d, by));
  const bx = out.boxes.find((b) => b.piece === idx);
  if (bx) Object.assign(bx, obb(p.a, p.b, p.size, p.wdir));
}
function shortenEnd(out, idx, by) {
  const p = out.pieces[idx];
  const d = v3.norm(v3.sub(p.b, p.a));
  p.b = v3.sub(p.b, v3.mul(d, by));
  const bx = out.boxes.find((b) => b.piece === idx);
  if (bx) Object.assign(bx, obb(p.a, p.b, p.size, p.wdir));
}

const SHOE_TYPES = new Set(['rect_shoe_tap', 'shoe_tap', 'oval_shoe']);

function endPieces(out, r, pts, dirs, sizeAt, which, ctx) {
  const key = itemKey('run', r.id);
  const first = which === 'start';
  const e = first ? r.start : r.end;
  const at = first ? pts[0] : pts[pts.length - 1];
  const size = first ? sizeAt(0) : sizeAt(r.segs.length - 1);
  // outward: away from the run
  const d = first ? v3.mul(dirs[0], -1) : dirs[dirs.length - 1];
  const wdir = levelWidthDir(dirs[first ? 0 : dirs.length - 1]);
  const endRec = (kind, extra = {}) => out.ends.push({ key, run: r.id, which, at, dir: d, size, kind, note: e.note || '', ...extra });
  if (e.k === 'cap') {
    // (a round end with an air device's flex straight on it: no cap - the flex is the end)
    const fx = flexOnEnd(ctx.job, r, which);
    if (fx) { endRec('flex', { terminal: fx.tag }); return; }
    // (what the end is made as: a cap, or a boot, a box, a hood ... - its AlmostCAM type, for drawing it)
    out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'cap', at, axis: d, size, wdir, which, ...(e.jt?.type ? { fit: e.jt.type } : {}) });
    endRec(/CONT|CONTINUE|AREA|SEE\b|TO FIRST|DN TO/i.test(e.note || '') ? 'continues' : 'cap');
    return;
  }
  if (e.k === 'riser') {
    const top = riserTopZ(ctx.levelH, e);
    const up = [0, 0, 1];
    const turn = ctx.turns?.[which] || { R: 0, mitered: true };
    let legStart;
    if (turn.mitered) {
      // a square-throat turn up: the corner block on the riser's spot
      const half = size.d / 2;
      out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'elbow', mitered: true, riserTurn: true, at, dirA: d, dirB: up, half, size, wdir, R: 0, angle: Math.PI / 2, which });
      addBox(out, key, out.pieces.length - 1, v3.sub(at, v3.mul(d, half)), v3.add(at, v3.mul(d, half)), size, wdir, 'elbow');
      legStart = v3.add(at, v3.mul(up, half));
    } else {
      // a radius elbow from level to up (the depth turns into the bend), its vertical leg on the riser's spot
      const R = turn.R;
      const start = v3.sub(at, v3.mul(d, R));
      const center = v3.add(start, v3.mul(up, R));
      const end = v3.add(center, v3.mul(d, R));
      const piece = { key, run: r.id, sys: r.sys, label: ctx.label, kind: 'elbow', riserTurn: true, center, axis: v3.norm(v3.cross(d, up)), from: [0, 0, -1], angle: Math.PI / 2, R, size, radialIsWidth: false, wAxis: wdir, start, end, at, which };
      out.pieces.push(piece);
      arcBoxes(out, key, out.pieces.length - 1, piece);
      legStart = end;
    }
    // (up through the roof, finished above it - round 7)
    const roof = !e.tag && e.roof ? e.roof : null;
    const b = [at[0], at[1], Math.max(top + (roof?.above || 0), legStart[2] + 12)];
    // (round 7) a riser of its own size ("30"x12" EA UP" off a 30x14 header): the turn in the duct's size, then a
    // transition up into the riser's
    const rs = e.riserSize && (e.riserSize.shape !== size.shape || e.riserSize.w !== size.w || e.riserSize.d !== size.d) ? e.riserSize : null;
    if (rs) {
      const need = transitionLength(size, rs, ctx.st);
      const tb = [at[0], at[1], Math.min(b[2] - 6, legStart[2] + need)];
      out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'transition', a: legStart, b: tb, sizeA: size, sizeB: rs, size: bigger(size, rs), wdir, need, length: tb[2] - legStart[2], short: tb[2] - legStart[2] < need - 0.5, offset: false, seg: first ? 0 : r.segs.length - 1, riser: true, which });
      addBox(out, key, out.pieces.length - 1, legStart, tb, bigger(size, rs), wdir, 'transition');
      legStart = tb;
    }
    const upSize = rs || size;
    // the riser's section: its width keeps the level duct's width direction, its depth lies along the run
    out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'straight', a: legStart, b, size: upSize, wdir, riser: true, which });
    addBox(out, key, out.pieces.length - 1, legStart, b, upSize, wdir, 'riser');
    const fin = roof ? roofTop(out, { key, r, label: ctx.label, which, top: b, size: upSize, wdir, t: d, roof, st: ctx.st, roofZ: top }) : null;
    endRec('riser', { top: fin?.outlet || b, tag: e.tag || null, ...(roof ? { roof: roof.top } : {}) });
    return;
  }
  if (e.k === 'drop' && e.mount === 'end') {
    // its air device on the duct's very end, the face standing up (a sidewall grille or register): no drop
    endRec('drop', { grille: e.grille || null, mount: 'end' });
    return;
  }
  if (e.k === 'drop') {
    // a drop from the run down to its grille in the ceiling - or to where it is said to end (round 7: "16X16 SA-AL DOWN
    // TO LOWER LEVEL ... TERMINATE AT BOTTOM OF SLAB": below the floor), with its turn down at the end
    const bottom = dropBottom(e, ctx.ceiling, !!ctx.job?.heights?.exposed);
    const down = [0, 0, -1];
    const turn = ctx.turns?.[which] || { R: 0, mitered: true };
    let legStart;
    if (turn.mitered) {
      const half = size.d / 2;
      out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'elbow', mitered: true, riserTurn: true, dropTurn: true, at, dirA: d, dirB: down, half, size, wdir, R: 0, angle: Math.PI / 2, which });
      addBox(out, key, out.pieces.length - 1, v3.sub(at, v3.mul(d, half)), v3.add(at, v3.mul(d, half)), size, wdir, 'elbow');
      legStart = v3.add(at, v3.mul(down, half));
    } else {
      const R = turn.R;
      const start = v3.sub(at, v3.mul(d, R));
      const center = v3.add(start, v3.mul(down, R));
      const end = v3.add(center, v3.mul(d, R));
      const piece = { key, run: r.id, sys: r.sys, label: ctx.label, kind: 'elbow', riserTurn: true, dropTurn: true, center, axis: v3.norm(v3.cross(d, down)), from: [0, 0, 1], angle: Math.PI / 2, R, size, radialIsWidth: false, wAxis: wdir, start, end, at, which };
      out.pieces.push(piece);
      arcBoxes(out, key, out.pieces.length - 1, piece);
      legStart = end;
    }
    if (legStart[2] > bottom + 1) {
      const a = [at[0], at[1], bottom], b = [at[0], at[1], legStart[2]];
      out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'straight', a, b, size: { ...size }, wdir, drop: true, which });
      addBox(out, key, out.pieces.length - 1, a, b, size, wdir, 'drop');
    }
    // (what its open bottom is made as - a screen, a grille box ... - when no air device is on it)
    if (e.jt?.type && !e.grille) out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'cap', at: [at[0], at[1], Math.min(bottom, legStart[2])], axis: down, size, wdir, which, outlet: true, fit: e.jt.type });
    endRec('drop', { grille: e.grille || null, bottom });
    return;
  }
  // a shoe tap (a 45-degree entry): the collar widens at the main's wall toward the way its shoe opens - as read off
  // the drawing (e.flare), else toward the main's start
  const shoeOf = (on) => {
    if (!SHOE_TYPES.has(e.jt?.type)) return null;
    let f = e.flare ? [e.flare[0], e.flare[1], 0] : null;
    if (!f && on && ctx.runs?.get(on.run)) {
      const m = ctx.runs.get(on.run), k = Math.min(on.seg, m.pts.length - 2);
      f = planDir(m.pts[k + 1], m.pts[k]);
    }
    return f ? { flare: f, len: Math.max(ctx.st.collar, Math.min(8, size.w / 2 + 2)) } : null;
  };
  const onFace = e.k === 'tap' && faceOf(e) ? (first ? ctx.geo.tapOn : ctx.geo.tapOnEnd) : null;
  if (onFace) { faceTap(out, r, { at, d, size, wdir, which, e, on: onFace, ctx, key }); endRec('tap', { on: e.on, center: onFace.center, face: e.face }); return; }
  if (e.k === 'tap' && first && ctx.geo.tapOn) {
    const shoe = shoeOf(ctx.geo.tapOn);
    out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'collar', at, axis: v3.mul(d, -1), size, wdir, len: shoe ? shoe.len : ctx.st.collar, which, mainSize: ctx.geo.tapOn.size, ...(shoe ? { shoe } : {}) });
    endRec('tap', { on: e.on, center: ctx.geo.tapOn.center });
    return;
  }
  if (e.k === 'tap' && !first && ctx.geo.tapOnEnd) {
    const shoe = shoeOf(ctx.geo.tapOnEnd);
    out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'collar', at, axis: v3.mul(d, -1), size, wdir, len: shoe ? shoe.len : ctx.st.collar, which, mainSize: ctx.geo.tapOnEnd.size, ...(shoe ? { shoe } : {}) });
    endRec('tap', { on: e.on, center: ctx.geo.tapOnEnd.center });
    return;
  }
  if (e.k === 'tap' && !first) {
    endRec('tap', { on: e.on });
    return;
  }
  // into a box's round inlet from a duct of another shape or size: the transition to it (a square-to-round, a
  // reducer) at the duct's end, the duct before it shortened to make room
  if (e.k === 'vav_in' && !first) {
    const v = ctx.job.vavs.find((x) => x.tag === e.tag);
    // (a dual duct terminal's hot deck inlet is its own size)
    const dia = e.deck === 'hot' ? v?.inletHot || v?.inlet : v?.inlet;
    if (dia > 0 && (size.shape !== 'round' || Math.abs(size.w - dia) > 0.5)) {
      const round = { shape: 'round', w: dia, d: dia };
      const need = transitionLength(size, round, ctx.st);
      const idx = findLastStraight(out, r.id, r.segs.length - 1);
      const room = idx != null ? v3.dist(out.pieces[idx].a, out.pieces[idx].b) - 1 : 0;
      const len = Math.min(need, room);
      if (len >= 2) {
        shortenEnd(out, idx, len);
        const a = v3.sub(at, v3.mul(d, len));
        out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'transition', a, b: at, sizeA: size, sizeB: round, size: bigger(size, round), wdir, need, length: len, short: len < need - 0.5, offset: false, seg: r.segs.length - 1, toBox: v.tag });
        transitionBoxes(out, key, out.pieces.length - 1, a, at, size, round, wdir);
        endRec('vav_in', { tag: e.tag, transition: true });
        return;
      }
    }
  }
  // (round 7) at a wall louver: the louver (bought, by others) in the wall, its face where the duct is drawn to (the
  // wall's outside face, where a plan draws it), the duct stopping at its back - it is LOUVER_DEEP deep
  if (e.k === 'open' && e.louver && !e.existing && !e.sheet) {
    const idx = first ? firstStraight(out, r.id, 0) : findLastStraight(out, r.id, r.segs.length - 1);
    const room = idx != null ? v3.dist(out.pieces[idx].a, out.pieces[idx].b) - 1 : 0;
    const deep = Math.max(0, Math.min(LOUVER_DEEP, room));
    if (deep > 0) { if (first) shortenStart(out, idx, deep); else shortenEnd(out, idx, deep); }
    const back = v3.sub(at, v3.mul(d, deep));
    out.parts.push({ key, kind: 'louver', run: r.id, which, at: back, face: at, deep, dir: d, wdir, size, faceSize: { shape: 'rect', w: Math.round(size.w), d: Math.round(size.shape === 'round' ? size.w : size.d) } });
    endRec('louver');
    return;
  }
  // (round 7) a new branch tapping the side of an existing main: its tap collar on the existing duct, made with the new
  // work (the drawing's point of connection to existing)
  if (e.k === 'open' && e.existing && e.tapExisting) {
    out.pieces.push({ key, run: r.id, sys: r.sys, label: ctx.label, kind: 'collar', at, axis: v3.mul(d, -1), size, wdir, len: ctx.st.collar, which, mainSize: null, existingTap: true });
    endRec('existing', { tap: true });
    return;
  }
  endRec(e.k === 'open' ? (e.existing ? 'existing' : e.sheet ? 'continues' : 'open') : e.k, { tag: e.tag || null, with: e.with || null, on: e.on || null, ...(e.k === 'open' && e.sheet ? { sheet: true } : {}) });
}

/**
 * A tap on a main's top or bottom (round 136): the collar on the main's face, a straight leg up (or down) from it, the
 * elbow that turns it into the branch's own way. `at` is the branch's end on the main's centerline in plan, at the
 * branch's own height; `d` the way out of the run past that end (a start: back toward the main's side).
 */
function faceTap(out, r, { at, d, size, wdir, which, e, on, ctx, key }) {
  const top = e.face !== 'bottom';
  const turn = ctx.turns?.[which] || { R: 0, mitered: true };
  const t = v3.mul(d, -1);                              // the branch's way, level, away from the tap
  const lean = on.lean || null;
  const nOut = lean ? lean.n : (top ? [0, 0, 1] : [0, 0, -1]);   // the leg's way, out of the main
  const to = v3.mul(nOut, -1);                          // from the turn back toward the main
  const face = top ? on.mainTop : on.mainBottom;
  const collarLen = ctx.st.collar;
  const label = ctx.label;
  const wall = ctx.runs?.get(on.run)?.segs?.[Math.min(on.seg, (ctx.runs.get(on.run)?.segs?.length || 1) - 1)]?.size || on.size;
  // the collar sits on the face and stands out from it (a shoe's or a round main's angled one leans)
  const base = lean ? lean.B : [at[0], at[1], face];
  const shoe = isShoeEnd(e);
  out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'collar', at: base, axis: nOut, size, wdir: levelWidthDir(t), len: collarLen, which, mainSize: wall, face: e.face, tapFace: e.face, ...(lean?.angled ? { tapAngle: Math.round(((e.angle % 360) + 360) % 360) } : {}), ...(shoe ? { shoe: true } : {}) });
  const levelSize = size;
  const cosφ = Math.max(-0.999, Math.min(0.999, v3.dot(nOut, t)));
  const phi = Math.acos(cosφ);                          // the bend between the leg and the branch
  let legTop;   // where the leg meets the turn (the turn's end nearest the main)
  if (turn.mitered) {
    const half = (levelSize.d / 2) * Math.tan(phi / 2);
    out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'elbow', mitered: true, riserTurn: true, tapTurn: true, tapFace: e.face, at, dirA: d, dirB: to, half, size: levelSize, wdir, R: 0, angle: phi, which });
    addBox(out, key, out.pieces.length - 1, v3.sub(at, v3.mul(d, half)), v3.add(at, v3.mul(d, half)), levelSize, wdir, 'elbow');
    legTop = v3.add(at, v3.mul(to, half));
  } else {
    const R = turn.R, tl = turn.tl ?? R;
    // the arc runs from the leg's end (back toward the main by the tangent length) to the branch's own level
    const w = v3.norm(v3.sub(t, v3.mul(nOut, v3.dot(t, nOut))));
    const start = v3.add(at, v3.mul(to, tl));
    const center = v3.add(start, v3.mul(w, R));
    const end = v3.add(at, v3.mul(t, tl));
    const axis = v3.norm(v3.cross(nOut, t));
    const piece = { key, run: r.id, sys: r.sys, label, kind: 'elbow', riserTurn: true, tapTurn: true, tapFace: e.face, center, axis, from: v3.mul(w, -1), angle: phi, R, size: levelSize, radialIsWidth: false, wAxis: wdir, start, end, at, which };
    out.pieces.push(piece);
    arcBoxes(out, key, out.pieces.length - 1, piece);
    legTop = start;
  }
  // the straight between the collar and the turn (none when they meet)
  const a = v3.add(base, v3.mul(nOut, collarLen)), b = legTop;
  if (v3.dot(v3.sub(b, a), nOut) > 0.5) {
    out.pieces.push({ key, run: r.id, sys: r.sys, label, kind: 'straight', a, b, size: { ...levelSize }, wdir, tapLeg: true, tapFace: e.face, ...(lean?.angled ? { tapAngle: Math.round(((e.angle % 360) + 360) % 360) } : {}), [top ? 'drop' : 'riser']: true, which });
    addBox(out, key, out.pieces.length - 1, a, b, levelSize, wdir, top ? 'drop' : 'riser');
  }
}

function addBox(out, key, piece, a, b, size, wdir, kind) {
  if (v3.dist(a, b) < 0.5) return;
  out.boxes.push({ key, piece, kind, ...obb(a, b, size, wdir) });
}

/** An oriented box around a straight bit of duct from a to b: centre, axes [along, across, up], half sizes. */
export function obb(a, b, size, wdir) {
  const u = v3.norm(v3.sub(b, a));
  let w = wdir && Math.abs(v3.dot(wdir, u)) < 0.9 ? v3.norm(v3.sub(wdir, v3.mul(u, v3.dot(wdir, u)))) : levelWidthDir(u);
  if (v3.len(w) < EPS) w = [1, 0, 0];
  const up = v3.norm(v3.cross(u, w));
  return { c: v3.lerp(a, b, 0.5), ax: [u, w, up], h: [v3.dist(a, b) / 2, size.w / 2, size.d / 2] };
}

// ───────────────────────────── boxes and terminals ─────────────────────────────

/**
 * A box's way (a unit vector in the plan), set square: the first of `refs` (its own direction, the ducts' ways) within
 * 20 degrees of the measured one is taken exactly, the sign of the measured way; nothing near gives the measured way.
 */
export function squareAlong(way, refs, tol = 20) {
  let best = null;
  for (const r of refs) {
    if (!r) continue;
    const l = Math.hypot(r[0], r[1]);
    if (!(l > 1e-9)) continue;
    const c = (way[0] * r[0] + way[1] * r[1]) / l;
    const ang = (Math.acos(Math.min(1, Math.abs(c))) * 180) / Math.PI;
    if (ang <= tol && (!best || ang < best.ang)) best = { ang, u: c >= 0 ? [r[0] / l, r[1] / l, 0] : [-r[0] / l, -r[1] / l, 0] };
  }
  return best ? best.u : way;
}

/** The VAV box between its inlet run's end and its discharge run's start (else around its spot, along its air). */
function buildVav(out, v, job, st) {
  const key = itemKey('vav', v.tag);
  const { cold: inlet, hot } = boxInlets(job, v.tag);
  const outlet = job.runs.find((r) => r.start.k === 'vav_out' && boxAtStart(job, r) === v.tag);
  const z = v.z ?? inlet?.segs[inlet.segs.length - 1].z ?? hot?.segs[hot.segs.length - 1].z ?? outlet?.segs[0].z ?? (job.heights?.ceiling ?? 108) + 18;
  const dir = [v.dir[0], v.dir[1], 0];
  // (round 7) a dual duct terminal: its cold and hot deck inlets side by side across its inlet end - each where its duct
  // ends, the one with no duct yet beside the other (the hot deck to the right of the air's way in, or its left: its hand)
  const dual = !!v.dual;
  const right = v3.mul(v3.norm([dir[1], -dir[0], 0]), hotHand(v));
  const sp = dual ? deckSpacing(v) : 0;
  let pc = inlet ? [...inlet.pts[inlet.pts.length - 1], z] : null;
  let ph = dual && hot ? [...hot.pts[hot.pts.length - 1], z] : null;
  let a = !dual ? pc : pc && ph ? v3.lerp(pc, ph, 0.5) : pc ? v3.add(pc, v3.mul(right, sp / 2)) : ph ? v3.sub(ph, v3.mul(right, sp / 2)) : null;
  let b = outlet ? [...outlet.pts[0], z] : null;
  const c = [v.xy[0], v.xy[1], z];
  if (!a) a = v3.sub(c, v3.mul(dir, 24));
  if (!b) b = v3.add(c, v3.mul(dir, 24));
  // set square to its ducts: the line between the inlet's end and the outlet's start is turned a few degrees when the
  // two sit a little off each other - the box takes the way of its own direction or of the ducts on it (never invented)
  const lastDir = (r, end) => { const n = r.pts.length; const P = end ? r.pts[n - 1] : r.pts[0], Q = end ? r.pts[n - 2] : r.pts[1]; return Q ? [(end ? P[0] - Q[0] : Q[0] - P[0]), (end ? P[1] - Q[1] : Q[1] - P[1]), 0] : null; };
  const along = squareAlong(v3.norm(v3.sub(b, a)), [v.dir ? [v.dir[0], v.dir[1], 0] : null, inlet ? lastDir(inlet, true) : null, outlet ? lastDir(outlet, false) : null]);
  const dia = v.inlet || 10;
  const hotDia = dual ? v.inletHot || dia : 0;
  // (two inlets side by side and the mixing section after them: wider, and longer than one duct's box - as heights take it)
  const cas = boxCasing(v, st.vavCasing);
  const total = Math.max(v3.dot(v3.sub(b, a), along), v3.dist(a, b) * 0.5);
  const collar = Math.max(4, Math.min(10, total - cas[2] - 2));
  const casingStart = v3.add(a, v3.mul(along, collar));
  // the casing (with its attenuator) runs on to the outlet; never shorter than the catalog casing
  const casingEnd = v3.add(casingStart, v3.mul(along, Math.max(cas[2], total - collar)));
  const wdir = levelWidthDir(along);
  let inlets = null;
  if (dual) {
    const side = v3.mul(v3.norm(v3.cross(along, [0, 0, 1])), hotHand(v));
    if (!pc) pc = v3.sub(a, v3.mul(side, sp / 2));
    if (!ph) ph = v3.add(a, v3.mul(side, sp / 2));
    inlets = [{ deck: 'cold', at: pc, dia }, { deck: 'hot', at: ph, dia: hotDia }];
  }
  out.parts.push({ key, kind: 'vav', tag: v.tag, inletStart: a, casingStart, casingEnd, outlet: b, dia, casing: { w: cas[0], h: cas[1] }, along, wdir, z, ...(dual ? { dual: true, hotDia, inlets } : {}) });
  addBox(out, key, -1, casingStart, casingEnd, { shape: 'rect', w: cas[0] + 8, d: cas[1] }, wdir, 'vav');
}

/**
 * The air device whose flex goes straight onto run r's round end `which` (its feed says atEnd; the flex is on): it, or
 * null - that end is not capped, and no spin-in is made for it.
 */
function flexOnEnd(job, r, which) {
  if (which !== 'start' && which !== 'end') return null;
  const seg = which === 'start' ? r.segs[0] : r.segs[r.segs.length - 1];
  if (seg?.size?.shape !== 'round') return null;
  return (job.terminals || []).find((t) => t.feed?.run === r.id && t.feed.atEnd === which && t.feed.flex && !t.feed.noFlex) || null;
}

function buildTerminal(out, t, job, st, runs, ceiling) {
  const key = itemKey('terminal', t.tag);
  const type = job.types[t.type] || null;
  const face = t.face || type?.face || { shape: 'rect', w: st.face, d: st.face };
  const neck = t.neck || type?.neck || { shape: 'round', w: 8, d: 8 };
  const at = [t.xy[0], t.xy[1], ceiling];
  // (round 7) a grille in a wall opening, no duct (an electrical room's relief grille, a door's transfer grille): its
  // face standing up just under the ceiling, facing the way it is turned (Rotate; unturned, east), a fire damper's
  // sleeve behind it when it has one
  if (t.wall && t.kind === 'grille') {
    const a = ((t.rot || 0) * Math.PI) / 180;
    const dir = [Math.cos(a), Math.sin(a), 0];
    out.parts.push({ key, kind: 'grille', tag: t.tag, at: [t.xy[0], t.xy[1], ceiling - 6 - (face.d || 12) / 2], face, neck, sys: t.sys, wall: true, ...(t.fd ? { fd: true } : {}), mount: { dir, duct: neck, neck: t.fd ? WALL_FD : 0 } });
    return;
  }
  // a supply diffuser, or any air device fed by flex from a duct (a return grille drawn with its flex: TAKEOFF's Flex)
  const flexFed = !!(t.feed && runs.get(t.feed.run));
  // (round 7) a diffuser on its duct's collar (a corridor's duct mounted diffusers): built as a collar device, under it
  const onCollar = !flexFed && job.collars.some((c) => c.grille === t.tag && runs.get(c.run));
  // on a duct's very end (a sidewall grille or register): standing up across the duct's end, facing out of it
  const onEnd = !flexFed && job.runs.find((r) => ['start', 'end'].some((w) => r[w].k === 'drop' && r[w].grille === t.tag && r[w].mount === 'end'));
  if (onEnd) {
    const w = onEnd.end.k === 'drop' && onEnd.end.grille === t.tag && onEnd.end.mount === 'end' ? 'end' : 'start';
    const n = onEnd.pts.length, P = w === 'end' ? onEnd.pts[n - 1] : onEnd.pts[0], Q = w === 'end' ? onEnd.pts[n - 2] : onEnd.pts[1];
    const seg = onEnd.segs[w === 'end' ? onEnd.segs.length - 1 : 0];
    const zc = seg.z ?? ceiling + 6 + seg.size.d / 2;
    const dir = planDir(Q, P);
    out.parts.push({ key, kind: t.sys === 'SA' && t.kind !== 'grille' ? 'diffuser' : 'grille', tag: t.tag, at: [P[0], P[1], zc], face, neck, sys: t.sys, mount: { dir, duct: seg.size } });
    return;
  }
  // a register or diffuser a duct's end drops straight to (no flex): the device with its neck to the drop
  const dropTo = !flexFed && job.runs.find((r) => (r.start.k === 'drop' && r.start.grille === t.tag) || (r.end.k === 'drop' && r.end.grille === t.tag));
  // (round 7: a drop with its own bottom - in a space with no ceiling - has its device there)
  const dropEnd = dropTo ? (dropTo.start.k === 'drop' && dropTo.start.grille === t.tag ? dropTo.start : dropTo.end) : null;
  if (dropEnd && Number.isFinite(dropEnd.bottom)) at[2] = dropEnd.bottom - 3;
  if (dropTo && t.sys === 'SA' && t.kind !== 'grille') {
    out.parts.push({ key, kind: 'diffuser', tag: t.tag, at, face, neck, neckTop: dropBottom(dropEnd, ceiling), sys: t.sys, dropped: true, ...(t.rot ? { rot: (t.rot * Math.PI) / 180 } : {}) });
    return;
  }
  if (((t.sys === 'SA' && t.kind !== 'grille') && !onCollar) || flexFed) {
    const neckTop = ceiling + 3 + 6;
    out.parts.push({ key, kind: t.sys === 'SA' && t.kind !== 'grille' ? 'diffuser' : 'grille', tag: t.tag, at, face, neck, neckTop, sys: t.sys, ...(t.sys === 'SA' && t.kind !== 'grille' ? {} : { flexed: true }), ...(t.rot ? { rot: (t.rot * Math.PI) / 180 } : {}) });
    // the spin-in on its branch, the hard runout along the takeoff's path, then the flex down to the neck
    const run = t.feed && runs.get(t.feed.run);
    // flex straight onto a round duct's end (round 7): no spin-in, no cap - the flex leaves the end along the duct and
    // comes round and down to the neck
    if (run && flexOnEnd(job, run, t.feed.atEnd) === t) {
      const w = t.feed.atEnd, n = run.pts.length;
      const segE = w === 'start' ? run.segs[0] : run.segs[run.segs.length - 1];
      const P = w === 'start' ? run.pts[0] : run.pts[n - 1], Q = w === 'start' ? run.pts[1] : run.pts[n - 2];
      const od = planDir(Q, P);
      const start = [P[0], P[1], segE.z ?? ceiling + 18];
      const top = [t.xy[0], t.xy[1], neckTop];
      const dia = neck.shape === 'round' ? neck.w : Math.min(neck.w, neck.d);
      const lead = v3.add(start, v3.mul(od, Math.min(8, v3.dist(start, top) / 3)));
      const mid = [(start[0] + top[0]) / 2, (start[1] + top[1]) / 2, Math.min(start[2], top[2] + 10) - 2];
      const path = [start, lead, mid, top];
      let len = 0;
      for (let i = 1; i < path.length; i++) len += v3.dist(path[i - 1], path[i]);
      out.parts.push({ key, kind: 'flex', tag: t.tag, path, dia, vd: !!t.vd, damperAt: start, length: len, runout: 0, run: run.id, sys: t.sys, onEnd: true });
      return;
    }
    if (run) {
      const on = closestOnRun(run, t.feed.tap);
      const seg = run.segs[on.seg];
      const dia0 = neck.shape === 'round' ? neck.w : Math.min(neck.w, neck.d);
      // on the branch's side; a runout deeper than its branch hangs flush from the branch's top
      const zr = Math.min(seg.z ?? ceiling + 18, (seg.z ?? ceiling + 18) + (seg.size.d - dia0) / 2);
      const toward = t.feed.path?.length ? t.feed.path[0] : t.xy;
      const across = planDir(on.at, toward);
      const half = seg.size.w / 2;
      const dia = neck.shape === 'round' ? neck.w : Math.min(neck.w, neck.d);
      const ro = { shape: 'round', w: dia, d: dia };
      // fed from the very end of its duct, the diffuser right there (within the duct's half width): the spin-in goes in
      // the bottom of the duct's end and the flex straight down - nothing reaches out past the duct's end
      const last = run.pts[run.pts.length - 1];
      if (!(t.feed.path || []).length && on.seg === run.pts.length - 2 && Math.hypot(on.at[0] - last[0], on.at[1] - last[1]) < 1
        && Math.hypot(t.xy[0] - on.at[0], t.xy[1] - on.at[1]) <= half + 3) {
        const zc = seg.z ?? ceiling + 18;
        const back = planDir(last, run.pts[run.pts.length - 2]);
        const inset = Math.min(dia / 2 + 1, Math.hypot(last[0] - run.pts[run.pts.length - 2][0], last[1] - run.pts[run.pts.length - 2][1]) / 2);
        const s0 = [last[0] + back[0] * inset, last[1] + back[1] * inset, zc - seg.size.d / 2];
        out.pieces.push({ key, run: run.id, sys: t.sys, label: `${t.tag} runout`, kind: 'collar', at: s0, axis: [0, 0, -1], size: ro, wdir: levelWidthDir(back), len: st.collar, spinIn: true, terminal: t.tag, mainSize: seg.size, bottom: true });
        const top = [t.xy[0], t.xy[1], neckTop];
        const flexStart = [s0[0], s0[1], s0[2] - st.collar];
        const path = [flexStart, [(flexStart[0] + top[0]) / 2, (flexStart[1] + top[1]) / 2, (flexStart[2] + top[2]) / 2], top];
        let len = 0;
        for (let i = 1; i < path.length; i++) len += v3.dist(path[i - 1], path[i]);
        if (!t.feed.noFlex) out.parts.push({ key, kind: 'flex', tag: t.tag, path, dia, vd: !!t.vd, damperAt: v3.add(s0, [0, 0, -(st.collar + 2)]), length: len, runout: 0, run: run.id, sys: t.sys });
        return;
      }
      const s0 = [on.at[0] + across[0] * half, on.at[1] + across[1] * half, zr];
      out.pieces.push({ key, run: run.id, sys: t.sys, label: `${t.tag} runout`, kind: 'collar', at: s0, axis: across, size: ro, wdir: levelWidthDir(across), len: st.collar, spinIn: true, terminal: t.tag, mainSize: seg.size });
      // flex straight off the spin-in (TAKEOFF's Flex: no hard runout), its damper in the spin-in's neck
      if (t.feed.flex && !(t.feed.path || []).length) {
        const top = [t.xy[0], t.xy[1], neckTop];
        const flexStart = v3.add(s0, v3.mul(across, st.collar));
        const lead = v3.add(flexStart, v3.mul(across, Math.min(8, v3.dist(flexStart, top) / 3)));
        const mid = [(flexStart[0] + top[0]) / 2, (flexStart[1] + top[1]) / 2, Math.min(flexStart[2], top[2] + 10) - 2];
        const path = [flexStart, lead, mid, top];
        let len = 0;
        for (let i = 1; i < path.length; i++) len += v3.dist(path[i - 1], path[i]);
        if (!t.feed.noFlex) out.parts.push({ key, kind: 'flex', tag: t.tag, path, dia, vd: !!t.vd, damperAt: v3.add(s0, v3.mul(across, st.collar / 2)), length: len, runout: 0, run: run.id, sys: t.sys });
        return;
      }
      // the runout: a little run of its own (straights, elbows, joints) at the branch's height
      const plan = [[s0[0], s0[1]], ...(t.feed.path || []).map((p) => [p[0], p[1]])];
      if (plan.length < 2) plan.push([s0[0] + across[0] * st.stub, s0[1] + across[1] * st.stub]);
      const roRun = { id: `${t.tag}#runout`, sys: t.sys, pts: plan, segs: plan.slice(1).map(() => ({ size: ro, z: zr })), start: { k: 'open' }, end: { k: 'open' } };
      // its volume damper, just past the spin-in
      if (t.vd) roRun.acc = [{ s: st.collar + st.damper / 2, type: 'round_damper', len: st.damper, auto: true }];
      buildRun(out, roRun, { pts: plan.map((p) => [p[0], p[1], zr]) }, runs, job, st, { ceiling, levelH: 0, key, label: `${t.tag} runout`, runout: true });
      const roEnd = [plan[plan.length - 1][0], plan[plan.length - 1][1], zr];
      let roLen = 0;
      for (let i = 1; i < plan.length; i++) roLen += Math.hypot(plan[i][0] - plan[i - 1][0], plan[i][1] - plan[i - 1][1]);
      const top = [t.xy[0], t.xy[1], neckTop];
      const toNeck = planDir(roEnd, top);
      const flexStart = roEnd;
      const lead = v3.add(flexStart, v3.mul(toNeck, Math.min(8, v3.dist(flexStart, top) / 3)));
      const mid = [(flexStart[0] + top[0]) / 2, (flexStart[1] + top[1]) / 2, Math.min(flexStart[2], top[2] + 10) - 2];
      const path = [flexStart, lead, mid, top];
      let len = 0;
      for (let i = 1; i < path.length; i++) len += v3.dist(path[i - 1], path[i]);
      if (!t.feed.noFlex) out.parts.push({ key, kind: 'flex', tag: t.tag, path, dia, vd: !!t.vd, damperAt: v3.add(s0, v3.mul(across, st.collar + 4)), length: len, runout: roLen, run: run.id, sys: t.sys });
    }
    return;
  }
  // a return / exhaust grille: its neck up to the duct over it (a collar) or its drop
  const collar = job.collars.find((c) => c.grille === t.tag);
  let neckTop = ceiling + 9, autoRot = 0;
  if (collar && runs.get(collar.run)) {
    const run = runs.get(collar.run);
    const on = closestOnRun(run, collar.xy);
    const seg = run.segs[on.seg];
    // (round 7) a sidewall grille or register on its duct's side (a corridor main's grilles, each on a collar with a 45°
    // entry): standing up on the duct's side, facing out of it - the collar's side (1: the left of the way the duct
    // runs). A collar grille is otherwise in the ceiling under its duct, whatever its type reads as.
    if (collar.mount === 'side') {
      const d = planDir(run.pts[on.seg], run.pts[on.seg + 1]);
      const sg = collar.side === -1 ? -1 : 1;
      const n = [-d[1] * sg, d[0] * sg, 0];
      const half = seg.size.shape === 'round' ? seg.size.w / 2 : seg.size.w / 2;
      const zc = seg.z ?? ceiling + 6 + seg.size.d / 2;
      out.parts.push({ key, kind: 'grille', tag: t.tag, at: [on.at[0] + n[0] * (half + SIDE_NECK), on.at[1] + n[1] * (half + SIDE_NECK), zc], face, neck, sys: t.sys, collar: true, mount: { dir: n, duct: seg.size, neck: SIDE_NECK } });
      return;
    }
    neckTop = (seg.z ?? ceiling + 18) - seg.size.d / 2;
    // (round 7) no ceiling (duct in sight): the register is on the duct itself, its face just under the duct
    if (job.heights?.exposed) at[2] = neckTop - 2;
    // (right under the duct, its neck straight up into the collar - not beside it with a neck reaching over)
    at[0] = on.at[0]; at[1] = on.at[1];
  } else {
    const drop = job.runs.find((r) => (r.start.k === 'drop' && r.start.grille === t.tag) || (r.end.k === 'drop' && r.end.grille === t.tag));
    if (drop) {
      neckTop = dropBottom(drop.start.k === 'drop' && drop.start.grille === t.tag ? drop.start : drop.end, ceiling);
      // a rectangular neck on a drop meets the duct's end: its width across the duct, as the duct's own (unless it was
      // turned by hand)
      if (t.rot == null && neck.shape !== 'round' && drop.pts.length >= 2) {
        const atEnd = drop.end.k === 'drop' && drop.end.grille === t.tag;
        const n = drop.pts.length, a = atEnd ? drop.pts[n - 2] : drop.pts[1], b = atEnd ? drop.pts[n - 1] : drop.pts[0];
        const sz = drop.segs[atEnd ? drop.segs.length - 1 : 0]?.size;
        const dx = b[0] - a[0], dy = b[1] - a[1];
        // (the neck's width side lies across the duct when it matches the duct's width, else along it)
        const acrossW = !sz || sz.shape === 'round' || Math.abs(neck.w - sz.w) <= Math.abs(neck.w - (sz.d ?? sz.w));
        if (Math.hypot(dx, dy) > 1e-6) autoRot = Math.atan2(acrossW ? dx : dy, acrossW ? -dy : dx);
      }
    }
  }
  const rot = t.rot != null ? (t.rot * Math.PI) / 180 : autoRot;
  // (its neck no lower than the ceiling - unless it is on its duct in a space with no ceiling, or its drop has its own
  // bottom)
  const own = (collar && job.heights?.exposed) || (dropEnd && Number.isFinite(dropEnd.bottom));
  // (round 9) open to the plenum: its face and a short neck in the ceiling, nothing over it
  if (t.plenum && !collar && !dropEnd) neckTop = ceiling + 3;
  out.parts.push({ key, kind: t.sys === 'SA' && t.kind !== 'grille' ? 'diffuser' : 'grille', tag: t.tag, at, face, neck, neckTop: own ? neckTop : Math.max(neckTop, ceiling + 3), sys: t.sys, collar: !!collar, ...(t.plenum && !collar && !dropEnd ? { plenum: true } : {}), ...(rot ? { rot } : {}) });
}

// a sidewall grille's collar off its duct's side, from the duct to the back of its face (round 7)
const SIDE_NECK = 4;
// a wall grille's fire damper sleeve behind its face (round 7)
const WALL_FD = 6;
// a packaged unit on a pad beside the building stands this high off the floor (round 7)
const GRADE_PAD = 6;
/**
 * Where a drop ends (inches above the floor): its own bottom when one is set - round 7, "16X16 SA-AL DOWN TO LOWER
 * LEVEL ... TERMINATE AT BOTTOM OF SLAB" is below the floor - else just over the ceiling, where its device is.
 */
function dropBottom(e, ceiling, exposed = false) {
  // (round 7) no ceiling - the duct in sight, a roof's duct on its supports: a drop with no air device on it goes down
  // to the floor (its turn down was all there was of it, the ceiling's height over the duct)
  return Number.isFinite(e?.bottom) ? e.bottom : exposed && !e?.grille ? 0 : ceiling + 3;
}
// a unit standing on the floor inside (an air handler under its duct) stands on a housekeeping pad this high (round 7)
const FLOOR_PAD = 4;

/** A unit its tee downs drop to: { at (its middle), size, along } on the floor under them (its size typed, else its kind's). */
function floorUnit(e) {
  const size = e.size || UNIT_KINDS[unitKind(e.type)].size;
  let along = e.dir ? v3.norm([e.dir[0], e.dir[1], 0]) : [1, 0, 0];
  if (!e.dir && e.risers?.length >= 2) {
    const d = planDir(e.risers[0].xy, e.risers[e.risers.length - 1].xy);
    if (v3.len(d) > 0.5) along = d;
  }
  return { size, along, at: [e.xy[0], e.xy[1], e.z ?? FLOOR_PAD + size.h / 2] };
}
/** The unit a tee down drops to, standing on the floor under it - or null. */
function unitUnder(job, tag) {
  const e = tag && job.equipment.find((x) => x.tag === tag);
  return e?.xy && e.risers?.length && e.risers.every((x) => x.down) ? floorUnit(e) : null;
}

function buildEquipment(out, e, job, st, levelH, ceiling = 108) {
  const key = itemKey('equipment', e.tag);
  if (!e.xy) return;
  const type = (e.type || '').toUpperCase();
  // (round 7) a unit its tee downs drop to - an air handler on its room's floor with its two outlets up
  // into the bottom of the duct over it: it stands on its pad under them
  if (e.risers?.length && e.risers.every((x) => x.down)) {
    const f = floorUnit(e);
    const wdir = levelWidthDir(f.along);
    out.parts.push({ key, kind: 'unit', tag: e.tag, type, at: f.at, size: f.size, along: f.along, wdir, ports: [], onFloor: true });
    addBox(out, key, -1, v3.sub(f.at, v3.mul(f.along, f.size.l / 2)), v3.add(f.at, v3.mul(f.along, f.size.l / 2)), { shape: 'rect', w: f.size.w, d: f.size.h }, wdir, 'unit');
    return;
  }
  // (round 7) a condensing unit stands outdoors on its pad where it is drawn (one was hung over the ceiling):
  // no duct, its refrigerant lines to its air handler
  if (unitKind(type) === 'ACCU' && !(e.risers && e.risers.length)) {
    // (a plan draws no height: the reading's 18" is no condensing unit's - typed, it is)
    const size = e.size ? { ...e.size, h: e.kept || e.byHand || e.size.h > 24 ? e.size.h : UNIT_KINDS.ACCU.size.h } : UNIT_KINDS.ACCU.size;
    const along = v3.norm([e.dir?.[0] ?? 1, e.dir?.[1] ?? 0, 0]);
    const at = [e.xy[0], e.xy[1], (e.z ?? GRADE_PAD + size.h / 2)];
    const wdir = levelWidthDir(along);
    out.parts.push({ key, kind: 'unit', tag: e.tag, type, at, size, along, wdir, ports: [], onGrade: true });
    addBox(out, key, -1, v3.sub(at, v3.mul(along, size.l / 2)), v3.add(at, v3.mul(along, size.l / 2)), { shape: 'rect', w: size.w, d: size.h }, wdir, 'unit');
    return;
  }
  // a unit put in by hand, or one with its size (round 7): a box where it is, its ducts ending at its two ends
  if ((e.byHand || e.size) && type !== 'RTU' && !(e.risers && e.risers.length)) {
    const size = e.size || { l: 36, w: 24, h: 18 };
    const along = v3.norm([e.dir?.[0] ?? 1, e.dir?.[1] ?? 0, 0]);
    // at the height of the ducts on it, else just over the ceiling
    let z = e.z;
    if (z == null) {
      // (a riser alone standing on it is no level duct: round 7)
      z = ductZOn(job, e.tag);
      // (round 7) never through the floor: a tall unit low ducts come into stands on its pad (a pressurization unit,
      // its outside air duct in 36" up, went 8" into the slab)
      if (z != null && z - size.h / 2 < FLOOR_PAD) z = FLOOR_PAD + size.h / 2;
    }
    if (z == null) z = ceiling + 6 + size.h / 2;
    const at = [e.xy[0], e.xy[1], z];
    const wdir = levelWidthDir(along);
    const ports = [['a', -1], ['b', 1]].map(([side, s]) => ({ side, at: v3.add(at, v3.mul(along, (s * size.l) / 2)), dir: v3.mul(along, s) }));
    out.parts.push({ key, kind: 'unit', tag: e.tag, type, at, size, along, wdir, ports });
    addBox(out, key, -1, ports[0].at, ports[1].at, { shape: 'rect', w: size.w, d: size.h }, wdir, 'unit');
    return;
  }
  // (round 7) a rooftop-type unit drawn on the plan with nothing rising to it stands where it is drawn, beside its
  // ducts - on a pad by the building (two rooftop units with their ducts on their side): its drawn
  // size and way, on the floor, its height the schedule's for its CFM; risers to it put it on the roof over them
  if (type === 'RTU' && !(e.risers && e.risers.length) && e.size?.l > 0 && e.size?.w > 0 && e.dir) {
    const sizes = st.rtu?.sizes || [];
    const row = sizes.find((s) => (e.cfm ?? 0) <= s[0]) || sizes[sizes.length - 1] || [0, 112, 71, 50];
    // (a plan draws no height: the reading's 18" is no rooftop unit's)
    const size = { l: e.size.l, w: e.size.w, h: e.size.h > 24 ? e.size.h : row[3] };
    const along = v3.norm([e.dir[0], e.dir[1], 0]);
    const at = [e.xy[0], e.xy[1], GRADE_PAD + size.h / 2];
    const wdir = levelWidthDir(along);
    out.parts.push({ key, kind: 'unit', tag: e.tag, type, at, size, along, wdir, ports: [], onGrade: true });
    addBox(out, key, -1, v3.sub(at, v3.mul(along, size.l / 2)), v3.add(at, v3.mul(along, size.l / 2)), { shape: 'rect', w: size.w, d: size.h }, wdir, 'unit');
    return;
  }
  if (type === 'RTU' || type === 'AHU' || type === 'ACU' || type === 'MAU' || type === 'DOAS' || (e.risers && e.risers.length)) {
    const sizes = st.rtu?.sizes || [];
    const row = sizes.find((s) => (e.cfm ?? 0) <= s[0]) || sizes[sizes.length - 1] || [0, 112, 71, 50];
    const curb = st.rtu?.curb ?? 14;
    // the long side along the line through its risers (else along x)
    let along = [1, 0, 0];
    if (e.risers?.length >= 2) {
      const a = e.risers[0].xy, b = e.risers[e.risers.length - 1].xy;
      const d = planDir(a, b);
      if (v3.len(d) > 0.5) along = d;
    }
    // (its size typed in PROPERTIES, else the standards' for its CFM - round 7; a size read off the plan has no height)
    // (round 7: a small unit on its riser - an exhaust fan on its roof curb - is its kind's size, not a rooftop unit's)
    const k = unitKind(e.type || e.tag);
    const small = !['RTU', 'AHU', 'ACU', 'MAU', 'DOAS'].includes(type) && !['RTU', 'AHU', 'UNIT'].includes(k);
    const size = (e.kept || e.byHand) && e.size?.l > 0 && e.size?.w > 0 && e.size?.h > 0 ? { ...e.size } : small ? { ...UNIT_KINDS[k].size } : { l: row[1], w: row[2], h: row[3] };
    out.parts.push({ key, kind: 'rtu', tag: e.tag, type, at: [e.xy[0], e.xy[1], levelH], size, curb, along, risers: (e.risers || []).map((r) => ({ ...r })) });
    addBox(out, key, -1, v3.sub([e.xy[0], e.xy[1], levelH + curb + size.h / 2], v3.mul(along, size.l / 2)), v3.add([e.xy[0], e.xy[1], levelH + curb + size.h / 2], v3.mul(along, size.l / 2)), { shape: 'rect', w: size.w, d: size.h }, levelWidthDir(along), 'unit');
  }
}

/** The extent of a built model (for fitting the view): { min, max } in inches, or null. */
export function modelExtent(m) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const take = (p) => { for (let i = 0; i < 3; i++) { if (p[i] < min[i]) min[i] = p[i]; if (p[i] > max[i]) max[i] = p[i]; } };
  for (const b of m.boxes) {
    const r = [0, 1, 2].map((i) => b.h[0] * Math.abs(b.ax[0][i]) + b.h[1] * Math.abs(b.ax[1][i]) + b.h[2] * Math.abs(b.ax[2][i]));
    take(v3.sub(b.c, r)); take(v3.add(b.c, r));
  }
  for (const p of m.parts) if (p.at) take(p.at);
  return Number.isFinite(min[0]) ? { min, max } : null;
}
