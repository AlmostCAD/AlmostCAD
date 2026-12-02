// TAKEOFF's duct as DESIGN's duct fittings (pure, Node-tested; Send to Design, 0.52.0): every piece of what is built,
// as edited, made one of DESIGN's DUCT tab fittings - its sizes; the connectors, seam, gauge and material TAKEOFF has
// for it (fab.js); and where it is, as a placement frame { o, z, x }: Side A's centre, the way the air goes in, the
// width's way. Inches, in the takeoff's own 3D, so each fitting stands where TAKEOFF draws it, over the sheet.
//
//   designFromJob(job, { standards, built, runs }) -> { lines, left, bought, counts }
//     lines   [{ run, name, sys, fits }]                     a component each, its fits in the line's order
//     fits    [{ id, fit, dims, opts, frame, name, sig }]    one DESIGN duct feature each (dims in inches / degrees)
//     left    [{ run, what, why }]                           pieces DESIGN has no fitting for (made there by hand)
//     bought  { boxes, devices, flex, units, accessories }   bought, not made: they stay in TAKEOFF
//
// Straight duct is cut at the joint length the way AlmostCAM cuts it (a short remainder shares the last full joint).
// A square throat elbow has the shop's throat legs and the straights each side stop where it begins; a tee's trunk
// and branch the same; a tap collar's branch starts at the collar's end. A fitting's id comes from what it is in the
// takeoff (its line, kind, place, joint), so sending again rebuilds a fitting still in the takeoff under the same id:
// a shop drawing made of it keeps it.
import { buildModel, v3 } from './geometry.js';
import { bendSize, teeKind } from './jductcam.js';
import { modelPieceFab } from './fab.js';
import { goredOffset } from './offsets.js';
import { cutLengths, jointLength, SHORTEST_CUT } from './cuts.js';
import { accessoryLabel, fittingSpec, BOUGHT } from '../duct/jdfittings.js';
import { FITTINGS, fittingLabel, roundBranchLayout } from '../duct/catalog.js';
import STANDARDS from '../jdtakeoff/standards.json' with { type: 'json' };

const DEG = 180 / Math.PI;
const UP = [0, 0, 1];
const cam = (key, def) => STANDARDS.jductcam?.[key]?.value ?? def;
const r16 = (v) => Math.round(v * 16) / 16;
const r100 = (v) => Math.round(v * 100) / 100;
const tidy = (p) => p.map((c) => (Math.abs(c) < 1e-9 ? 0 : Math.round(c * 1e6) / 1e6));

/** A stable feature id from what a fitting is in the takeoff (two FNV-1a hashes, base 36). */
export function designId(sig) {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < sig.length; i++) {
    const c = sig.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 2246822507);
  }
  return `tkd_${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/** The width's way for a flow direction: level and to the left of the air; world X for a riser (the kernel's own). */
const across = (z) => { const w = v3.cross(UP, z); return v3.len(w) > 1e-6 ? v3.norm(w) : [1, 0, 0]; };
/** A placement frame: Side A's centre o, the air's way z, a width way x (made square to z). */
function frameOf(o, z, x) {
  const zn = v3.norm(z);
  let xn = x ? v3.sub(x, v3.mul(zn, v3.dot(x, zn))) : null;
  if (!xn || v3.len(xn) < 1e-6) xn = across(zn);
  return { o: tidy(o), z: tidy(zn), x: tidy(v3.norm(xn)) };
}
const yOf = (f) => v3.cross(f.z, f.x);
/** The part of `d` square to `z`, made unit (null when d runs along z). */
const square = (d, z) => { const s = v3.sub(d, v3.mul(z, v3.dot(d, z))); return v3.len(s) > 1e-6 ? v3.norm(s) : null; };

const isRound = (s) => s?.shape === 'round';
const isOval = (s) => s?.shape === 'oval';

/** The tangent of an arc piece where it starts (the way the air goes in): square to the radius, toward its end. */
function arcStart(p) {
  const n = v3.norm(p.axis || UP);
  let t = v3.norm(v3.cross(n, v3.sub(p.start, p.center)));
  if (p.end && v3.dot(t, v3.sub(p.end, p.start)) < 0) t = v3.mul(t, -1);
  return t;
}

/**
 * The legs of a square throat & heel elbow for its two tangent lengths: where its openings sit from the vertex (the
 * kernel's construction, src/kernel/duct/geometry.js sqThroatHeel). -> { tA, tB } for legs { legA, legB }.
 */
export function sqElbowReach(W1, W2, deg, legA = 0, legB = 0) {
  const a = deg / DEG, s = Math.sin(a), c = Math.abs(Math.cos(a)) < 1e-12 ? 0 : Math.cos(a);
  return { tA: legA + (s * W2) / 2 + (c * (c * W2 - W1)) / (2 * s), tB: legB + (W1 - c * W2) / (2 * s) };
}

/**
 * The takeoff's duct as DESIGN's duct fittings. built: the item keys built (TAKEOFF's Play); runs: the duct line ids to
 * send (null: every line built).
 */
export function designFromJob(job, { standards = {}, built = null, runs = null } = {}) {
  const model = buildModel(job, { standards, built });
  const joint = jointLength(job, standards);
  const shortest = cam('shortestCutIn', SHORTEST_CUT);
  const leftOut = new Set(job.runs.filter((r) => r.leftOut).map((r) => r.id));
  const want = (id) => !!id && !leftOut.has(id) && (!runs || runs.has(id));
  const left = [];
  const bought = { boxes: 0, devices: 0, flex: 0, units: 0, accessories: 0 };
  const fitsOf = model.pieces.map(() => null);
  const trims = [];
  const sigs = new Map();
  /** A piece's place in the takeoff, for its id (a second fitting of the same place counts on). */
  const sigOf = (p, more = '') => {
    const base = [p.run, p.kind, p.seg ?? '', p.vtx ?? '', p.which ?? '', p.acc ?? '', p.terminal ?? '', p.riser ? 'r' : '', p.drop ? 'd' : '', more].join('|');
    const n = sigs.get(base) || 0;
    sigs.set(base, n + 1);
    return n ? `${base}#${n}` : base;
  };
  const fabOf = (p, swap = false) => {
    const f = { ...modelPieceFab(job, p) };
    if (swap) {
      [f.endA, f.endB] = [f.endB, f.endA];
      [f.flangeA, f.flangeB] = [f.flangeB, f.flangeA];
      for (const k of Object.keys(f)) if (f[k] === undefined) delete f[k];
    }
    return f;
  };
  const fit = (p, kind, dims, frame, { word, label, swap = false, sig = '' } = {}) => ({
    sig: sigOf(p, sig), fit: kind, dims, frame, opts: fabOf(p, swap), word, label: label || fittingLabel(kind, dims),
  });
  const leave = (p, why) => left.push({ run: p.run, what: pieceWords(p), why });

  // ------------------------------------------------------------ the straights' ends, for the fittings' legs
  const straights = model.pieces.filter((p) => (p.kind === 'straight' || p.kind === 'accessory') && want(p.run));
  /** The straight with an end at (or just past) `at`, running `out` from it: { p, end, len } or null. */
  const straightFrom = (at, out, reach) => {
    let best = null;
    for (const p of straights) {
      const z = v3.norm(v3.sub(p.b, p.a));
      for (const [end, E, away] of [['a', p.a, z], ['b', p.b, v3.mul(z, -1)]]) {
        if (v3.dot(away, out) < 0.95) continue;
        const d = v3.sub(E, at);
        const along = v3.dot(d, out);
        const side = v3.len(v3.sub(d, v3.mul(out, along)));
        if (along < -0.5 || along > reach || side > 1) continue;
        if (!best || Math.abs(along) < Math.abs(best.along)) best = { p, end, along, len: v3.dist(p.a, p.b) };
      }
    }
    return best;
  };
  /**
   * The straight beside a fitting starts (or stops) `t` from the junction `at`, along `out` - one whose end is up to
   * `reach` out along it and `side` off its line (a smaller duct on a tee hangs flush with the main's top, its centre
   * higher than the main's).
   */
  const trim = (at, out, t, reach, side = 1) => trims.push({ at, out, to: v3.add(at, v3.mul(out, t)), reach, side });

  /** An elbow turning at vertex V from dirA to dirB with straights on its sides: a square throat one, or round a radius. */
  const elbowAt = (p, V, dirA, dirB, s, deg) => {
    const x = square(dirB, dirA);
    if (!x) return leave(p, 'its two ducts run straight on');
    if (isRound(s)) {
      const dia = s.w, throat = cam('goreElbowThroatIn', 6);
      const t = (throat + dia / 2) * Math.tan(deg / DEG / 2);
      trim(V, v3.mul(dirA, -1), t, t + dia + 2);
      trim(V, dirB, t, t + dia + 2);
      return fit(p, 'goreElbow', { dia, angle: r100(deg), gores: cam('goreCount', 5), throat }, frameOf(v3.sub(V, v3.mul(dirA, t)), dirA, x), { word: 'EL' });
    }
    const bs = bendSize(p, s);
    if (deg < 15 || deg > 90) {
      // too slight or too sharp for a square throat & heel elbow: a radius elbow round the shop's throat
      const throat = cam('radiusElbowThroatIn', 4);
      const t = (throat + bs.w / 2) * Math.tan(deg / DEG / 2);
      trim(V, v3.mul(dirA, -1), t, t + bs.w + 2);
      trim(V, dirB, t, t + bs.w + 2);
      return fit(p, 'radiusElbow', { W: bs.w, D: bs.d, throat, angle: r100(deg), leg: 0 }, frameOf(v3.sub(V, v3.mul(dirA, t)), dirA, x), { word: 'EL' });
    }
    // the shop's throat legs, as far as the straights each side have room for (each keeps half its length)
    const zero = sqElbowReach(bs.w, bs.w, deg, 0, 0);
    const leg = cam('squareElbowThroatIn', 6);
    const sa = straightFrom(V, v3.mul(dirA, -1), Math.max(bs.w, bs.d) + 2);
    const sb = straightFrom(V, dirB, Math.max(bs.w, bs.d) + 2);
    const legA = sa ? r16(Math.max(0, Math.min(leg, sa.len / 2 - zero.tA))) : 0;
    const legB = sb ? r16(Math.max(0, Math.min(leg, sb.len / 2 - zero.tB))) : 0;
    const { tA, tB } = sqElbowReach(bs.w, bs.w, deg, legA, legB);
    if (sa) trim(V, v3.mul(dirA, -1), tA, Math.max(bs.w, bs.d) + 2);
    if (sb) trim(V, dirB, tB, Math.max(bs.w, bs.d) + 2);
    return fit(p, 'sqElbow', { W: bs.w, D: bs.d, W2: bs.w, legA, legB, angle: r100(deg) }, frameOf(v3.sub(V, v3.mul(dirA, tA)), dirA, x), { word: 'EL' });
  };

  // ------------------------------------------------------------ the fittings
  const fittingOf = (p) => {
    const s = p.size;
    if (p.kind === 'elbow') {
      if (isOval(s)) return leave(p, 'a flat oval elbow has no DESIGN fitting yet');
      const deg = (p.angle ?? Math.PI / 2) * DEG;
      if (p.mitered) return elbowAt(p, p.at, v3.norm(p.dirA), v3.norm(p.dirB), s, deg);
      // round a radius: Side A where the arc starts, the throat on the side of its centre
      const z = arcStart(p);
      const x = v3.norm(v3.sub(p.center, p.start));
      if (isRound(s)) {
        const throat = Math.max(0.5, r16(p.R - s.w / 2));
        return fit(p, 'goreElbow', { dia: s.w, angle: r100(deg), gores: cam('goreCount', 5), throat }, frameOf(p.start, z, x), { word: 'EL' });
      }
      const bs = bendSize(p, s);
      return fit(p, 'radiusElbow', { W: bs.w, D: bs.d, throat: Math.max(0, r16(p.R - bs.w / 2)), angle: r100(deg), leg: 0 }, frameOf(p.start, z, x), { word: 'EL' });
    }
    if (p.kind === 'transition') return transitionOf(p);
    if (p.kind === 'cap') {
      if (p.fit && !['end_cap', 'round_cap'].includes(p.fit)) return leave(p, `${accessoryLabel(p.fit)} at its end: make it in DESIGN (DUCT > AlmostCAM Fitting)`);
      if (isOval(s)) return leave(p, 'a flat oval cap has no DESIGN fitting yet');
      const f = frameOf(p.at, p.axis, p.wdir);
      return isRound(s) ? fit(p, 'roundCap', { dia: s.w }, f, { word: 'CAP' }) : fit(p, 'endCap', { W: s.w, D: s.d, L: 2 }, f, { word: 'CAP' });
    }
    if (p.kind === 'collar') {
      if (isOval(s)) return leave(p, 'a flat oval tap has no DESIGN fitting yet');
      const len = Math.max(1, r16(p.len || cam('collarLengthIn', 4)));
      const z = v3.norm(p.axis);
      const f = frameOf(p.at, z, p.wdir);
      // the branch's straight starts where the collar ends
      trim(p.at, z, len, len + 2);
      if (isRound(s)) {
        const word = p.spinIn ? 'SPIN' : 'COL';
        return fit(p, 'roundStraight', { dia: s.w, L: len }, f, { word, label: `${p.spinIn ? 'Spin-in' : 'Collar'} ${fittingLabel('roundStraight', { dia: s.w }).replace(/^Round /, '')}` });
      }
      return fit(p, 'tap', { W: s.w, D: s.d, L: len }, f, { word: 'TAP', label: p.shoe ? `Shoe Tap ${fittingLabel('tap', { W: s.w, D: s.d }).replace(/^Tap /, '')}` : null });
    }
    if (p.kind === 'tee') return teeOf(p);
    return null;
  };

  const transitionOf = (p) => {
    const A = p.sizeA, B = p.sizeB;
    if (isOval(A) || isOval(B)) return leave(p, 'a flat oval transition has no DESIGN fitting yet');
    const d = v3.sub(p.b, p.a);
    const flat = [d[0], d[1], 0];
    // the way along: the line's (a jog runs over across it), level when it is level, else up or down (a riser's)
    const z = p.jog && p.axis ? v3.norm([p.axis[0], p.axis[1], 0]) : v3.len(flat) > 0.5 ? v3.norm(flat) : v3.norm(d);
    const sameSize = A.shape === B.shape && Math.abs(A.w - B.w) < 0.01 && Math.abs(A.d - B.d) < 0.01;
    const rise = (p.b[2] ?? 0) - (p.a[2] ?? 0);
    const word = sameSize ? 'OF' : 'TR';
    const lay = (o, zz) => {
      const f = frameOf(o, zz, p.wdir);
      const y = yOf(f);
      const dd = v3.sub(o === p.a ? p.b : p.a, o);
      return { f, L: r16(v3.dot(dd, f.z)), ox: r16(v3.dot(dd, f.x)), oy: r16(v3.dot(dd, y)) };
    };
    if (sameSize && isRound(A) && Math.abs(rise) >= 1 / 16) return roundOffset(p, z, rise);
    const fwd = lay(p.a, z);
    if (!(fwd.L >= 0.5)) return leave(p, 'a transition with no length to it');
    if (!isRound(A) && !isRound(B)) return fit(p, 'transition', { W: A.w, D: A.d, W2: B.w, D2: B.d, L: fwd.L, ox: fwd.ox, oy: fwd.oy }, fwd.f, { word });
    if (!isRound(A) && isRound(B)) return fit(p, 'sqToRound', { W: A.w, D: A.d, dia: B.w, L: fwd.L, ox: fwd.ox, oy: fwd.oy }, fwd.f, { word });
    const back = lay(p.b, v3.mul(z, -1));
    // round to rectangular: the square to round turned round, from the rectangular end
    if (isRound(A) && !isRound(B)) return fit(p, 'sqToRound', { W: B.w, D: B.d, dia: A.w, L: back.L, ox: back.ox, oy: back.oy }, back.f, { word, swap: true });
    // round to round: a reducer from its large end; flush on one side when the takeoff has it so (else centred)
    const big = A.w >= B.w ? fwd : back;
    const [D1, D2] = A.w >= B.w ? [A.w, B.w] : [B.w, A.w];
    const step = (D1 - D2) / 2;
    let f = big.f, eccentric = false;
    if (Math.abs(big.ox) <= 1 / 8 && step > 1 / 16) {
      if (Math.abs(big.oy + step) <= 1 / 8) eccentric = true;
      // flush on top: the reducer turned over (its flat side down is then up)
      else if (Math.abs(big.oy - step) <= 1 / 8) { eccentric = true; f = { ...f, x: tidy(v3.mul(f.x, -1)) }; }
    }
    const rec = fit(p, 'reducer', { dia: D1, dia2: D2, L: big.L }, f, { word, swap: A.w < B.w });
    if (eccentric) rec.opts.eccentric = true;
    return rec;
  };

  /** A round offset (one size, up or down): two gored elbows at the offset's slope, the duct between them (AlmostCAM's). */
  const roundOffset = (p, z, rise) => {
    const s = p.sizeA, dia = s.w;
    const r = job.runs.find((x) => x.id === p.run);
    const deg = r?.fit?.[p.seg]?.offsetDeg ?? standards.offsetDeg?.value ?? 45;
    const g = goredOffset(rise, deg, s, standards.elbowRadius?.round ?? 1.5);
    const throat = Math.max(0.5, r16(g.R - dia / 2));
    const Rc = throat + dia / 2, a = g.angle / DEG;
    const way = rise > 0 ? UP : v3.mul(UP, -1);
    const gores = cam('goreCount', 5);
    const out = [fit(p, 'goreElbow', { dia, angle: r100(g.angle), gores, throat }, frameOf(p.a, z, way), { word: 'OF', sig: 'e1' })];
    const slope = v3.add(v3.mul(z, Math.cos(a)), v3.mul(way, Math.sin(a)));
    let at = v3.add(p.a, v3.add(v3.mul(z, Rc * Math.sin(a)), v3.mul(way, Rc * (1 - Math.cos(a)))));
    if (g.straight >= 1 / 8) {
      out.push(fit(p, 'roundStraight', { dia, L: r16(g.straight) }, frameOf(at, slope, null), { word: 'OF', sig: 's' }));
      at = v3.add(at, v3.mul(slope, g.straight));
    }
    out.push(fit(p, 'goreElbow', { dia, angle: r100(g.angle), gores, throat }, frameOf(at, slope, square(z, slope)), { word: 'OF', sig: 'e2' }));
    at = v3.add(at, v3.add(v3.mul(z, Rc * Math.sin(a)), v3.mul(way, Rc * (1 - Math.cos(a)))));
    // the rest of the room the takeoff gave it: straight duct on to where the line goes on
    const rest = v3.dot(v3.sub(p.b, at), z);
    if (rest >= 1 / 4) out.push(fit(p, 'roundStraight', { dia, L: r16(rest) }, frameOf(at, z, null), { word: 'ST', sig: 'rest' }));
    return out;
  };

  /** A tee, a cross or a round lateral where ducts end on each other: the trunk on the main's line, its branch out. */
  const teeOf = (p) => {
    const k = teeKind(job, p);
    if (!k?.branch || !k.main) return leave(p, 'where its ducts meet could not be read');
    const m = k.main.size, b = k.branch.size;
    const z = v3.norm([p.axis[0], p.axis[1], 0]);
    const bdir = v3.norm([k.branch.dir[0], k.branch.dir[1], 0]);
    const x = square(bdir, z);
    if (!x) return leave(p, 'its branch runs along the main');
    const cross = k.kind === 'cross';
    if (!['tee', 'cross', 'y'].includes(k.kind) || !k.through) return leave(p, `${k.kind === 'split' || k.kind === 'split3' ? 'a split' : `a ${k.kind}`}: make it in DESIGN by hand`);
    if (isRound(m) !== isRound(b) || isOval(m) || isOval(b)) return leave(p, `a ${isRound(m) ? 'round' : 'rectangular'} ${k.kind} with a ${isRound(b) ? 'round' : isOval(b) ? 'flat oval' : 'rectangular'} branch: make it in DESIGN by hand`);
    const at = p.at;
    if (isRound(m)) {
      const kind = cross ? 'roundCross' : k.kind === 'y' ? 'lateral' : 'roundTee';
      const v = { dia2: m.w, dia: b.w, L: 0, bl: 0, ...(kind === 'lateral' ? { angle: Math.max(15, Math.min(90, k.angle)) } : {}) };
      if (b.w > m.w) return leave(p, 'its branch is bigger than its main');
      const lay = roundBranchLayout(kind, v);
      // the branch leans with the air: its axis meets the main's at zb
      const f = frameOf(v3.sub(at, v3.mul(z, lay.zb)), z, x);
      const side = Math.abs(m.w - b.w) / 2 + 1;
      trim(at, v3.mul(z, -1), lay.zb, lay.L, side);
      trim(at, z, lay.L - lay.zb, lay.L, side);
      trim(at, bdir, lay.bl, lay.bl + m.w, side);
      if (cross) trim(at, v3.mul(bdir, -1), lay.bl, lay.bl + m.w, side);
      return fit(p, kind, v, f, { word: cross ? 'CR' : k.kind === 'y' ? 'LAT' : 'TEE' });
    }
    if (k.kind === 'y') return leave(p, 'a rectangular Y: make it in DESIGN by hand');
    if (Math.abs(k.angle - 90) > 10) return leave(p, `a branch at ${k.angle}° off its main: make it in DESIGN by hand`);
    // a branch as wide as it is: along the trunk; its depth no more than the trunk's
    const bw = (cross && k.legs?.length ? Math.max(...k.legs.map((l) => l.size.w)) : b.w);
    const bh = Math.min(m.d, cross && k.legs?.length ? Math.max(...k.legs.map((l) => l.size.d)) : b.d);
    const L = r16(bw + 4), bl = 4;
    const f = frameOf(v3.sub(at, v3.mul(z, L / 2)), z, x);
    const side = Math.abs(m.d - Math.min(b.d, (k.through?.size || m).d)) / 2 + 1;
    trim(at, v3.mul(z, -1), L / 2, L, side);
    trim(at, z, L / 2, L, side);
    trim(at, x, m.w / 2 + bl, m.w + bl + 2, side);
    if (cross) trim(at, v3.mul(x, -1), m.w / 2 + bl, m.w + bl + 2, side);
    return fit(p, cross ? 'cross' : 'tee', { W: m.w, D: m.d, L, bw, bh, bl }, f, { word: cross ? 'CR' : 'TEE' });
  };

  // (one tee where its ducts meet: each of them may name the junction - its piece once)
  const tees = new Set();
  model.pieces.forEach((p, i) => {
    if (!want(p.run) || !p.size || ['straight', 'accessory', 'joint'].includes(p.kind)) return;
    if (p.kind === 'tee') {
      const k = `${p.run}|${p.which}`;
      if (tees.has(k)) return;
      tees.add(k);
    }
    const made = fittingOf(p);
    if (made) fitsOf[i] = Array.isArray(made) ? made : [made];
  });

  // ------------------------------------------------------------ the straights: to the fittings' ends, cut in joints
  const ends = (p) => {
    let a = p.a.slice(), b = p.b.slice();
    const z = v3.norm(v3.sub(b, a));
    // (a tee up's riser: its first inches are the fitting's own branch)
    if (p.stub) a = v3.add(a, v3.mul(z, p.stub));
    for (const t of trims) {
      for (const [which, E, away] of [['a', a, z], ['b', b, v3.mul(z, -1)]]) {
        if (v3.dot(away, t.out) < 0.95) continue;
        const dd = v3.sub(E, t.at);
        const along = v3.dot(dd, t.out);
        const off = v3.sub(dd, v3.mul(t.out, along));
        if (along < -0.5 || along > t.reach || v3.len(off) > t.side) continue;
        // (a straight off the junction's line keeps its own line: it starts as far out, where it is)
        if (which === 'a') a = v3.add(t.to, off); else b = v3.add(t.to, off);
      }
    }
    return { a, b };
  };
  model.pieces.forEach((p, i) => {
    if (!want(p.run) || !p.size || (p.kind !== 'straight' && p.kind !== 'accessory')) return;
    const s = p.size;
    if (p.kind === 'accessory' && BOUGHT[p.type]) { bought.accessories++; return; }
    if (isOval(s)) { leave(p, 'flat oval duct has no DESIGN fitting yet'); return; }
    const { a, b } = ends(p);
    const len = v3.dist(a, b);
    if (len < 0.25) return;
    const z = v3.norm(v3.sub(b, a));
    const kind = isRound(s) ? 'roundStraight' : 'straight';
    const size = (L) => (isRound(s) ? { dia: s.w, L } : { W: s.w, D: s.d, L });
    if (p.kind === 'accessory') {
      // made in the shop (a damper's sleeve, an access door): its piece of duct, named for it (AlmostCAM makes it)
      const mark = fittingSpec(p.type)?.mark || 'ACC';
      const label = `${accessoryLabel(p.type)} ${fittingLabel(kind, size(0)).replace(/^\S+ /, '')}`;
      fitsOf[i] = [fit(p, kind, size(r16(len)), frameOf(a, z, p.wdir), { word: mark, label })];
      return;
    }
    // cut at the joint length; a short remainder shares the last full joint (two even pieces), as AlmostCAM cuts it
    // (cuts.js: the same cut as the plan's joints, the shop drawing's lengths and AlmostCAM's pieces)
    const cuts = cutLengths(len, joint, shortest);
    const out = [];
    let u = 0;
    cuts.forEach((L, j) => {
      out.push(fit(p, kind, size(L), frameOf(v3.add(a, v3.mul(z, u)), z, p.wdir), { word: 'ST', sig: `j${j}` }));
      u += L;
    });
    fitsOf[i] = out;
  });

  // ------------------------------------------------------------ each line a component, its fittings named in order
  const lines = new Map();
  const counters = new Map();
  model.pieces.forEach((p, i) => {
    if (!fitsOf[i]) return;
    if (!lines.has(p.run)) {
      const r = job.runs.find((x) => x.id === p.run);
      lines.set(p.run, { run: p.run, name: p.run, sys: r?.sys || p.sys || '', fits: [] });
    }
    const line = lines.get(p.run);
    for (const f of fitsOf[i]) {
      if (!FITTINGS[f.fit]) continue;
      const ck = `${p.run}|${f.word}`;
      const n = (counters.get(ck) || 0) + 1;
      counters.set(ck, n);
      line.fits.push({ id: designId(f.sig), sig: f.sig, fit: f.fit, dims: f.dims, opts: f.opts, frame: f.frame, name: `${f.word}-${String(n).padStart(2, '0')} ${f.label}` });
    }
  });
  // what is bought, not made (it stays in TAKEOFF)
  for (const pt of model.parts) {
    if (pt.run && !want(pt.run)) continue;
    if (!pt.run && runs) continue;
    if (pt.kind === 'vav') bought.boxes++;
    else if (pt.kind === 'diffuser' || pt.kind === 'grille') bought.devices++;
    else if (pt.kind === 'flex') bought.flex++;
    else if (pt.kind === 'unit' || pt.kind === 'rtu') bought.units++;
  }
  const out = [...lines.values()].filter((l) => l.fits.length);
  return { lines: out, left, bought, counts: { lines: out.length, fits: out.reduce((n, l) => n + l.fits.length, 0) } };
}

/** What a piece is, in a few words (for the list of what DESIGN has no fitting for). */
function pieceWords(p) {
  const s = p.size || p.sizeA;
  const size = s ? (s.shape === 'round' ? `${s.w}Ø` : `${s.w}x${s.d}`) : '';
  const word = { elbow: 'elbow', transition: 'transition', cap: 'end', collar: 'tap', tee: 'tee', straight: 'straight', accessory: 'accessory' }[p.kind] || p.kind;
  return `${p.run} ${word}${size ? ` ${size}` : ''}`;
}
