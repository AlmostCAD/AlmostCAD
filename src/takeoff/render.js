// TAKEOFF workspace: the takeoff's shop-real model in the 3D view (the viewport's `takeoff` group). Each item read is
// a group of meshes made from its model (geometry.js): duct swept along its centerline (rectangular sides kept
// crisp, round and flat oval smooth), joints, caps and collars, VAV boxes, diffusers and grilles in the ceiling, flex,
// rooftop units on their curbs. Its system gives the colour (COLORS); its state tints it: the item being read now,
// something to check, a problem, the one picked. Problem rings mark where the checks found something.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS } from '../view/viewport.js';
import { arcPoints, levelWidthDir, v3, END_LOOK } from './geometry.js';
import { accessoryKind } from '../duct/jdfittings.js';

const SYS_COLOR = { SA: 'supply', RA: 'return', EA: 'exhaust', OA: 'outside', TA: 'transfer' };
const ROUND_N = 28;

// ───────────────────────────── sections ─────────────────────────────

/** The boundary point of a section in the direction (c, s) (x across the width, y up the depth). */
function rayPoint(shape, w, d, c, s) {
  if (shape === 'round') return [c * w / 2, s * w / 2];
  if (shape === 'rect') {
    const t = Math.min(Math.abs(c) > 1e-9 ? (w / 2) / Math.abs(c) : Infinity, Math.abs(s) > 1e-9 ? (d / 2) / Math.abs(s) : Infinity);
    return [c * t, s * t];
  }
  // flat oval: flat top and bottom, half rounds of the short side at the ends
  const r = Math.min(w, d) / 2, half = Math.max(0, Math.max(w, d) / 2 - r);
  if (Math.abs(s) > 1e-9) {
    const t = r / Math.abs(s);
    if (Math.abs(c * t) <= half) return [c * t, s * t];
  }
  const cx = Math.sign(c || 1) * half;
  const b = c * cx;
  const t = b + Math.sqrt(Math.max(0, b * b - cx * cx + r * r));
  return [c * t, s * t];
}

/** The angles a loft samples: evenly round, plus a rectangle's corners when one end is rectangular. */
function loopAngles(sections) {
  const set = [];
  for (let i = 0; i < ROUND_N; i++) set.push(-Math.PI + (2 * Math.PI * i) / ROUND_N);
  for (const s of sections) {
    if (s.shape !== 'rect') continue;
    const a = Math.atan2(s.d, s.w);
    set.push(a, Math.PI - a, -Math.PI + a, -a);
  }
  set.sort((p, q) => p - q);
  return set.filter((a, i) => i === 0 || a - set[i - 1] > 1e-6);
}

/**
 * A duct swept through frames: [{ p, w (across), up }] with a section at each ({ shape, w, d }). Rectangles are four
 * flat strips (hard corners); anything round is one smooth loop.
 */
export function sweepGeometry(frames, sections) {
  const n = frames.length;
  const at = (k, x, y) => {
    const f = frames[k];
    return [f.p[0] + f.w[0] * x + f.up[0] * y, f.p[1] + f.w[1] * x + f.up[1] * y, f.p[2] + f.w[2] * x + f.up[2] * y];
  };
  if (sections.every((s) => s.shape === 'rect')) {
    const strips = [];
    // the four sides, each from corner to corner (counter-clockwise seen down the duct)
    const corner = (s, i) => [[1, -1], [1, 1], [-1, 1], [-1, -1]][i].map((v, j) => v * (j ? s.d : s.w) / 2);
    for (let side = 0; side < 4; side++) {
      const pos = [];
      for (let k = 0; k < n; k++) {
        const a = corner(sections[k], side), b = corner(sections[k], (side + 1) % 4);
        pos.push(...at(k, a[0], a[1]), ...at(k, b[0], b[1]));
      }
      const idx = [];
      // wound so the sides face out: (corner a, corner b, next a) and (b, next b, next a)
      for (let k = 0; k < n - 1; k++) { const o = k * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      strips.push(g);
    }
    return mergeGeometries(strips);
  }
  const angles = loopAngles(sections);
  const m = angles.length;
  const pos = [];
  for (let k = 0; k < n; k++) {
    const s = sections[k];
    for (const a of angles) { const q = rayPoint(s.shape, s.w, s.d, Math.cos(a), Math.sin(a)); pos.push(...at(k, q[0], q[1])); }
  }
  const idx = [];
  for (let k = 0; k < n - 1; k++) {
    for (let i = 0; i < m; i++) {
      const a = k * m + i, b = k * m + ((i + 1) % m), c = a + m, d = b + m;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A solid slab of a section (caps, joints' frames, faces): local x across, y up, z through (centred). */
function slabGeometry(shape, w, d, thick) {
  if (shape === 'rect') return new THREE.BoxGeometry(w, d, thick);
  if (shape === 'round') { const g = new THREE.CylinderGeometry(w / 2, w / 2, thick, ROUND_N); g.rotateX(Math.PI / 2); return g; }
  const r = Math.min(w, d) / 2, half = Math.max(0, Math.max(w, d) / 2 - r);
  const sh = new THREE.Shape();
  sh.moveTo(-half, -r); sh.lineTo(half, -r);
  sh.absarc(half, 0, r, -Math.PI / 2, Math.PI / 2, false);
  sh.lineTo(-half, r);
  sh.absarc(-half, 0, r, Math.PI / 2, (3 * Math.PI) / 2, false);
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false, curveSegments: 12 });
  g.translate(0, 0, -thick / 2);
  return g;
}

/** Put a geometry made in local (x across, y up, z along) at `at`, its axes along w / up / axis. */
function place(geo, at, w, up, axis) {
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...w), new THREE.Vector3(...up), new THREE.Vector3(...axis));
  m.setPosition(...at);
  geo.applyMatrix4(m);
  return geo;
}

/** The frame of a level or sloped duct along `axis` with its width along `wdir`. */
function frameOf(p, axis, wdir) {
  const u = v3.norm(axis);
  let w = wdir && Math.abs(v3.dot(wdir, u)) < 0.9 ? v3.norm(v3.sub(wdir, v3.mul(u, v3.dot(wdir, u)))) : levelWidthDir(u);
  if (v3.len(w) < 1e-6) w = [1, 0, 0];
  return { p, w, up: v3.norm(v3.cross(u, w)), u };
}

// ───────────────────────────── pieces and parts ─────────────────────────────

/**
 * A riser's top as a plan shows it: its section closed off at the top, crossed by an X (supply) or one diagonal (any
 * other system), the symbol sheets use for a duct going up. top: the riser's upper end; f: its frame (u up the riser).
 */
function riserTop(p, top, f) {
  const w = p.size.w, d = p.size.shape === 'round' ? p.size.w : p.size.d;
  const out = [{ geo: place(slabGeometry(p.size.shape, w, d, 0.6), v3.sub(top, v3.mul(f.u, 0.3)), f.w, f.up, f.u), mat: 'duct' }];
  const bar = Math.max(0.6, Math.min(1.5, Math.min(w, d) * 0.05));
  // (a round riser's diagonals run across the circle; a rectangle's corner to corner)
  const half = p.size.shape === 'round' ? [w / 2 * Math.SQRT1_2, w / 2 * Math.SQRT1_2] : [w / 2, d / 2];
  const diag = (s) => {
    const len = 2 * Math.hypot(half[0], half[1]);
    const g = new THREE.BoxGeometry(len, bar, 0.3);
    g.rotateZ(s * Math.atan2(half[1], half[0]));
    g.translate(0, 0, 0.2);
    return { geo: place(g, top, f.w, f.up, f.u), mat: 'joint' };
  };
  // (one diagonal runs up to the right in plan, as sheets draw it, whichever way the riser's line ran)
  const plan = (s) => v3.add(v3.mul(f.w, half[0]), v3.mul(f.up, s * half[1]));
  const q = plan(1), s1 = q[0] * q[1] >= 0 ? 1 : -1;
  out.push(diag(s1));
  if (p.sys === 'SA') out.push(diag(-s1));
  return out;
}

/** Geometry of one duct piece -> [{ geo, mat: 'duct' | 'galv' | 'joint' }] (an accessory too: a damper, an access door...). */
export function pieceGeometry(p) {
  const out = [];
  const sz = (s, grow = 0) => ({ shape: s.shape, w: s.w + grow, d: (s.shape === 'round' ? s.w : s.d) + grow });
  if (p.kind === 'straight') {
    const f0 = frameOf(p.a, v3.sub(p.b, p.a), p.wdir), f1 = { ...f0, p: p.b };
    out.push({ geo: sweepGeometry([f0, f1], [sz(p.size), sz(p.size)]), mat: 'duct' });
    // a riser's top, as the drawings show a duct going up: its section with an X (supply) or one diagonal (return,
    // exhaust, outside air) - round 7: from straight above (the plan) a riser was an open tube seen end on, not there
    // (not a riser on a corner: it turns out into the next leg - round 8)
    if (p.riser && p.cornerRiser == null && Math.abs(p.b[2] - p.a[2]) > 1) out.push(...riserTop(p, p.b[2] >= p.a[2] ? p.b : p.a, f0));
  } else if (p.kind === 'transition') {
    const lvl = [p.b[0] - p.a[0], p.b[1] - p.a[1], 0];
    const rise = p.b[2] - p.a[2];
    const look = !p.offset || Math.abs(rise) < 0.25 ? 'shear' : p.offType === 'two_elbows' ? 'elbows' : p.offType === 'gored_offset' || p.offType === 'oval_offset' || (!p.offType && p.sizeA.shape !== 'rect' && p.sizeB.shape !== 'rect') ? 'curve' : 'shear';
    if (look === 'curve' && v3.len(lvl) > 1e-6) {
      // one gored piece: level at both ends, bending smoothly between (an S)
      const n = 12, frames = [], secs = [];
      for (let k = 0; k <= n; k++) {
        const t = k / n, zt = p.a[2] + (rise * (1 - Math.cos(Math.PI * t))) / 2;
        const q = [p.a[0] + lvl[0] * t, p.a[1] + lvl[1] * t, zt];
        const dz = (rise * Math.PI * Math.sin(Math.PI * t)) / 2;
        frames.push(frameOf(q, [lvl[0], lvl[1], dz], p.wdir));
        secs.push(k < n / 2 ? sz(p.sizeA) : sz(p.sizeB));
      }
      out.push({ geo: sweepGeometry(frames, secs), mat: 'duct' });
    } else if (look === 'elbows' && v3.len(lvl) > 1e-6) {
      // two elbows with the duct between them at the slope: square to the slope all the way (a kink at each end)
      const f0 = frameOf(p.a, v3.sub(p.b, p.a), p.wdir), f1 = { ...f0, p: p.b };
      out.push({ geo: sweepGeometry([f0, f1], [sz(p.sizeA), sz(p.sizeB)]), mat: 'duct' });
      for (const at of [p.a, p.b]) out.push({ geo: place(slabGeometry(p.sizeA.shape, sz(p.sizeA).w + 1.2, sz(p.sizeA).d + 1.2, 1), at, f0.w, f0.up, f0.u), mat: 'joint' });
    } else {
      // both ends square to the level duct (an offset shears between them; round 8, a jog's offset transition: square
      // to the way its line runs, its outlet over to the side)
      const f0 = frameOf(p.a, p.axis || (v3.len(lvl) > 1e-6 ? lvl : v3.sub(p.b, p.a)), p.wdir), f1 = { ...f0, p: p.b };
      out.push({ geo: sweepGeometry([f0, f1], [sz(p.sizeA), sz(p.sizeB)]), mat: 'duct' });
    }
  } else if (p.kind === 'elbow' && !p.mitered) {
    const n = Math.max(4, Math.ceil(p.angle / (Math.PI / 24)));
    const pts = arcPoints(p, n);
    const frames = pts.map((q) => {
      const radial = v3.norm(v3.sub(q, p.center));
      const along = v3.norm(v3.cross(p.axis, radial));
      if (p.radialIsWidth) return { p: q, w: radial, up: v3.norm(v3.cross(along, radial)) };
      return { p: q, w: p.wAxis, up: v3.norm(v3.cross(along, p.wAxis)) };
    });
    out.push({ geo: sweepGeometry(frames, frames.map(() => sz(p.size))), mat: 'duct' });
  } else if (p.kind === 'elbow' && p.mitered) {
    // two legs meeting on the miter plane (through the corner, square to the bisector of the turn)
    const n = v3.norm(v3.add(p.dirA, p.dirB));
    const legW = (dir) => (Math.abs(dir[2]) > 0.9 ? p.wdir : levelWidthDir(dir));
    const fA = frameOf(p.at, p.dirA, legW(p.dirA)), fB = frameOf(p.at, p.dirB, p.riserTurn ? p.wdir : legW(p.dirB));
    const s = sz(p.size);
    // the miter ring: each point of leg A's section slid along leg A onto the plane
    const toPlane = (f, dir) => (x, y) => {
      const q = v3.add(f.p, v3.add(v3.mul(f.w, x), v3.mul(f.up, y)));
      const t = -v3.dot(v3.sub(q, p.at), n) / (v3.dot(dir, n) || 1);
      return v3.add(q, v3.mul(dir, t));
    };
    const startA = { ...fA, p: v3.sub(p.at, v3.mul(p.dirA, p.half)) };
    const endB = { ...fB, p: v3.add(p.at, v3.mul(p.dirB, p.half)) };
    out.push({ geo: miterLeg(startA, toPlane(fA, p.dirA), s, false), mat: 'duct' });
    out.push({ geo: miterLeg(endB, toPlane(fB, p.dirB), s, true), mat: 'duct' });
  } else if (p.kind === 'tee') {
    // the fitting where ducts end on each other: a short galvanised body a little over the main's size
    const f0 = frameOf(p.a, v3.sub(p.b, p.a), p.wdir), f1 = { ...f0, p: p.b };
    out.push({ geo: sweepGeometry([f0, f1], [sz(p.size, 0.8), sz(p.size, 0.8)]), mat: 'galv' });
  } else if (p.kind === 'joint') {
    const f = frameOf(p.at, p.axis, p.wdir);
    out.push({ geo: place(slabGeometry(p.size.shape, p.size.w + 1.6, (p.size.shape === 'round' ? p.size.w : p.size.d) + 1.6, 1.4), p.at, f.w, f.up, f.u), mat: 'joint' });
  } else if (p.kind === 'cap' && END_LOOK[p.fit]) {
    // an end made as a fitting (0.30): a boot or a box past the duct's end, a hood flaring out, a roof skirt
    const f = frameOf(p.at, p.axis, p.wdir);
    const s = sz(p.size), look = END_LOOK[p.fit];
    const out1 = v3.add(p.at, v3.mul(f.u, look.len));
    const big = { shape: 'rect', w: s.w + look.grow, d: s.d + look.growD };
    const from = look.flare ? { shape: p.size.shape === 'round' ? 'round' : 'rect', w: s.w, d: s.d } : big;
    out.push({ geo: sweepGeometry([f, { ...f, p: out1 }], [from, big]), mat: look.flare ? 'galv' : 'duct' });
    // a box is closed both sides (the duct comes in through one): a hood is open at its mouth
    if (!look.flare) for (const at of [p.at, out1]) out.push({ geo: place(slabGeometry('rect', big.w + 0.6, big.d + 0.6, 0.8), at, f.w, f.up, f.u), mat: 'joint' });
  } else if (p.kind === 'cap') {
    const f = frameOf(p.at, p.axis, p.wdir);
    out.push({ geo: place(slabGeometry(p.size.shape, p.size.w + 0.4, (p.size.shape === 'round' ? p.size.w : p.size.d) + 0.4, 0.8), v3.add(p.at, v3.mul(f.u, 0.4)), f.w, f.up, f.u), mat: 'galv' });
  } else if (p.kind === 'accessory') {
    // what sits in a straight: its own length of duct, a band at each end, and what shows it from outside - a
    // damper's handle (quadrant) on top, an access door on the side, a fire damper's wider sleeve
    const f0 = frameOf(p.a, v3.sub(p.b, p.a), p.wdir), f1 = { ...f0, p: p.b };
    const what = accessoryKind(p.type);
    const s = sz(p.size), L = v3.dist(p.a, p.b);
    // (a fire damper's sleeve and a duct coil's casing stand proud of the duct)
    const grow = what === 'fire' ? 2.4 : what === 'coil' ? 4 : 0;
    // (round 7: a flex connector - at a fan - is its fabric between the bands, a little proud of the duct)
    const fabric = p.type === 'flex_section';
    out.push({ geo: sweepGeometry([f0, f1], [sz(p.size, grow + (fabric ? 0.6 : 0)), sz(p.size, grow + (fabric ? 0.6 : 0))]), mat: fabric ? 'flex' : grow ? 'galv' : 'duct' });
    for (const end of [p.a, p.b]) out.push({ geo: place(slabGeometry(p.size.shape, s.w + grow + 1.2, s.d + grow + 1.2, 0.9), end, f0.w, f0.up, f0.u), mat: 'galv' });
    const mid = v3.lerp(p.a, p.b, 0.5);
    if (what === 'damper' || what === 'fire' || what === 'backdraft' || what === 'motorized') {
      out.push({ geo: place(new THREE.BoxGeometry(Math.min(4, s.w * 0.4), 1.6, 2.2), v3.add(mid, v3.mul(f0.up, s.d / 2 + grow / 2 + 0.8)), f0.w, f0.up, f0.u), mat: 'joint' });
    } else if (what === 'door') {
      const dw = Math.min(L * 0.7, 14), dh = Math.min(s.d * 0.7, 10);
      out.push({ geo: place(new THREE.BoxGeometry(0.6, dh, dw), v3.add(mid, v3.mul(f0.w, s.w / 2 + 0.3)), f0.w, f0.up, f0.u), mat: 'joint' });
    } else if (what === 'splitter') {
      out.push({ geo: place(new THREE.BoxGeometry(s.w + 2, 0.5, Math.min(3, L / 3)), v3.add(mid, v3.mul(f0.up, s.d / 2 + 0.25)), f0.w, f0.up, f0.u), mat: 'joint' });
    } else if (what === 'coil') {
      // its two pipe connections on the side
      for (const k of [-0.25, 0.25]) out.push({ geo: place(new THREE.BoxGeometry(3, 1.5, 1.5), v3.add(v3.add(mid, v3.mul(f0.w, s.w / 2 + grow / 2 + 1.5)), v3.mul(f0.up, k * s.d)), f0.w, f0.up, f0.u), mat: 'joint' });
    }
  } else if (p.kind === 'collar') {
    // a branch's tap collar or a runout's spin-in: a short sleeve on the main's wall, a little over the duct
    const f = frameOf(p.at, p.axis, p.wdir);
    const L = p.len || 4;
    if (p.shoe) {
      // a shoe tap: the branch's size where it leaves the shoe, as long again at the main's wall toward the way it
      // opens (a 45-degree entry), its side square to the main on the other way
      const toward = Math.sign(p.shoe.flare[0] * f.w[0] + p.shoe.flare[1] * f.w[1] + p.shoe.flare[2] * f.w[2]) || 1;
      const s0 = sz(p.size, 0.8), s1 = { ...s0, shape: s0.shape === 'round' ? 'oval' : s0.shape, w: s0.w + L };
      const fOut = { ...f, p: v3.add(p.at, v3.mul(f.u, L)) }, fWall = { ...f, p: v3.add(p.at, v3.mul(f.w, (toward * L) / 2)) };
      out.push({ geo: sweepGeometry([fWall, fOut], [s1, s0]), mat: 'galv' });
    } else out.push({ geo: place(slabGeometry(p.size.shape, p.size.w + 0.8, (p.size.shape === 'round' ? p.size.w : p.size.d) + 0.8, L), v3.add(p.at, v3.mul(f.u, L / 2)), f.w, f.up, f.u), mat: 'galv' });
  }
  return out;
}

/** One leg of a mitered elbow: from its square end to the miter ring (or the other way round). */
function miterLeg(square, onPlane, s, reverse) {
  const angles = s.shape === 'rect' ? null : loopAngles([s]);
  const ring0 = [], ring1 = [];
  const pts = s.shape === 'rect' ? [[1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b]) => [a * s.w / 2, b * s.d / 2]) : angles.map((a) => rayPoint(s.shape, s.w, s.d, Math.cos(a), Math.sin(a)));
  for (const [x, y] of pts) {
    ring0.push(v3.add(square.p, v3.add(v3.mul(square.w, x), v3.mul(square.up, y))));
    ring1.push(onPlane(x, y));
  }
  const [A, B] = reverse ? [ring1, ring0] : [ring0, ring1];
  const m = pts.length;
  const pos = [], idx = [];
  if (s.shape === 'rect') {
    // four flat sides (hard corners)
    for (let i = 0; i < 4; i++) {
      const o = pos.length / 3, j = (i + 1) % 4;
      pos.push(...A[i], ...A[j], ...B[i], ...B[j]);
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  } else {
    for (const q of [...A, ...B]) pos.push(...q);
    for (let i = 0; i < m; i++) { const a = i, b = (i + 1) % m, c = a + m, d = b + m; idx.push(a, b, c, b, d, c); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Geometry of what hangs on the duct -> [{ geo, mat }]. */
export function partGeometry(pt) {
  const out = [];
  if (pt.kind === 'vav') {
    const len = v3.dist(pt.casingStart, pt.casingEnd);
    const mid = v3.lerp(pt.casingStart, pt.casingEnd, 0.5);
    const up = [0, 0, 1];
    out.push({ geo: place(new THREE.BoxGeometry(pt.casing.w, pt.casing.h, len), mid, pt.wdir, up, pt.along), mat: 'galv' });
    // the round inlet into the casing, the controls box on its side, the coil's flange at the discharge
    // (round 7: a dual duct terminal's two inlets, each from where its duct ends to the casing)
    if (pt.dual && pt.inlets) {
      for (const i of pt.inlets) {
        const run = v3.dot(v3.sub(pt.casingStart, i.at), pt.along);
        if (run > 0.5) out.push({ geo: place(slabGeometry('round', i.dia, i.dia, run), v3.add(i.at, v3.mul(pt.along, run / 2)), pt.wdir, up, pt.along), mat: 'galv' });
      }
    } else {
      const inLen = v3.dist(pt.inletStart, pt.casingStart);
      if (inLen > 0.5) out.push({ geo: place(slabGeometry('round', pt.dia, pt.dia, inLen), v3.lerp(pt.inletStart, pt.casingStart, 0.5), pt.wdir, up, pt.along), mat: 'galv' });
    }
    const ctrl = v3.add(v3.add(pt.casingStart, v3.mul(pt.along, Math.min(9, len / 3))), v3.mul(pt.wdir, pt.casing.w / 2 + 3));
    out.push({ geo: place(new THREE.BoxGeometry(6, 9, 11), ctrl, pt.wdir, up, pt.along), mat: 'joint' });
    out.push({ geo: place(new THREE.BoxGeometry(pt.casing.w + 1.5, pt.casing.h + 1.5, 1.2), v3.sub(pt.casingEnd, v3.mul(pt.along, 0.6)), pt.wdir, up, pt.along), mat: 'joint' });
  } else if ((pt.kind === 'diffuser' || pt.kind === 'grille') && pt.mount) {
    // on the duct's end, standing up: the face across the duct's end and its core, facing out of the duct
    const u = pt.mount.dir, f = frameOf(pt.at, u, levelWidthDir(u));
    const fw = pt.face?.w || pt.mount.duct.w + 2, fd = pt.face?.d || pt.mount.duct.d + 2;
    // (a round device's face is a disc)
    const rnd = pt.face?.shape === 'round';
    const plate = (w, d, h) => (rnd ? new THREE.CylinderGeometry(w / 2, w / 2, h, ROUND_N).rotateX(Math.PI / 2) : new THREE.BoxGeometry(w, d, h));
    out.push({ geo: place(plate(fw, fd, 1), v3.add(pt.at, v3.mul(f.u, 0.5)), f.w, f.up, f.u), mat: 'face' });
    out.push({ geo: place(plate(Math.max(1, fw - 3), Math.max(1, fd - 3), 0.3), v3.add(pt.at, v3.mul(f.u, 1.1)), f.w, f.up, f.u), mat: pt.kind === 'diffuser' ? 'faceDark' : 'core' });
    // (round 7) on a duct's side: its collar back to the duct
    if (pt.mount.neck > 0.5) {
      const nk = pt.neck || { w: fw - 2, d: fd - 2 };
      out.push({ geo: place(nk.shape === 'round' ? new THREE.CylinderGeometry(nk.w / 2, nk.w / 2, pt.mount.neck, ROUND_N).rotateX(Math.PI / 2) : new THREE.BoxGeometry(nk.w, nk.d, pt.mount.neck), v3.sub(pt.at, v3.mul(f.u, pt.mount.neck / 2)), f.w, f.up, f.u), mat: 'galv' });
    }
  } else if (pt.kind === 'diffuser' || pt.kind === 'grille') {
    const [x, y, z] = pt.at;
    const fw = pt.face?.w || 24, fd = pt.face?.d || 24;
    // (turned in plan: TAKEOFF's Rotate, or a grille's neck meeting its drop duct's end)
    // (a round device - a face given round, or drawn as rings - is discs, not boxes: a round diffuser on its round neck)
    const rnd = pt.face?.shape === 'round';
    const box = (w, d, h, zc, mat) => {
      let g;
      if (rnd) { g = new THREE.CylinderGeometry(w / 2, w / 2, h, ROUND_N); g.rotateX(Math.PI / 2); } else g = new THREE.BoxGeometry(w, d, h);
      if (pt.rot && !rnd) g.rotateZ(pt.rot);
      g.translate(x, y, zc);
      out.push({ geo: g, mat });
    };
    box(fw, fd, 1, z + 0.5, 'face');
    if (pt.kind === 'diffuser') {
      // the louvered face (two steps in), the back pan, the round neck up to the flex
      box(fw * 0.62, fd * 0.62, 0.4, z - 0.2, 'faceDark');
      box(fw * 0.28, fd * 0.28, 0.4, z - 0.4, 'face');
      box(fw * 0.9, fd * 0.9, 4, z + 3, 'galv');
      const dia = pt.neck?.shape === 'round' ? pt.neck.w : Math.min(pt.neck?.w || 8, pt.neck?.d || 8);
      const h = Math.max(1, (pt.neckTop ?? z + 9) - (z + 5));
      const g = new THREE.CylinderGeometry(dia / 2, dia / 2, h, ROUND_N);
      g.rotateX(Math.PI / 2);
      g.translate(x, y, z + 5 + h / 2);
      out.push({ geo: g, mat: 'galv' });
    } else {
      box(fw - 3, fd - 3, 0.3, z - 0.1, 'core');
      const nk = pt.neck || { shape: 'rect', w: fw - 2, d: fd - 2 };
      const h = Math.max(1, (pt.neckTop ?? z + 6) - (z + 1));
      const g = nk.shape === 'round' ? new THREE.CylinderGeometry(nk.w / 2, nk.w / 2, h, ROUND_N).rotateX(Math.PI / 2) : new THREE.BoxGeometry(nk.w, nk.d, h);
      if (pt.rot && nk.shape !== 'round') g.rotateZ(pt.rot);
      g.translate(x, y, z + 1 + h / 2);
      // (a neck that reaches up a long way to the duct over it is a drop of that duct: its system's colour)
      out.push({ geo: g, mat: h > 8 ? 'duct' : 'galv' });
    }
  } else if (pt.kind === 'louver') {
    // (round 7) a wall louver at the duct's end: its frame in the wall from the duct's end out to its face, the blades
    // sloping across it, facing out
    const u = pt.dir, f = frameOf(pt.at, u, pt.wdir || levelWidthDir(u));
    const fw = (pt.faceSize?.w || 12) + 3, fd = (pt.faceSize?.d || 12) + 3, deep = Math.max(1, pt.deep || 6);
    const c = v3.add(pt.at, v3.mul(f.u, deep / 2));
    out.push({ geo: place(new THREE.BoxGeometry(fw, 1.5, deep), v3.add(c, v3.mul(f.up, fd / 2 - 0.75)), f.w, f.up, f.u), mat: 'face' });
    out.push({ geo: place(new THREE.BoxGeometry(fw, 1.5, deep), v3.sub(c, v3.mul(f.up, fd / 2 - 0.75)), f.w, f.up, f.u), mat: 'face' });
    out.push({ geo: place(new THREE.BoxGeometry(1.5, fd, deep), v3.add(c, v3.mul(f.w, fw / 2 - 0.75)), f.w, f.up, f.u), mat: 'face' });
    out.push({ geo: place(new THREE.BoxGeometry(1.5, fd, deep), v3.sub(c, v3.mul(f.w, fw / 2 - 0.75)), f.w, f.up, f.u), mat: 'face' });
    const n = Math.max(2, Math.floor((fd - 3) / 3));
    for (let i = 0; i < n; i++) {
      const g = new THREE.BoxGeometry(fw - 3, 0.3, deep * 0.9);
      g.rotateX(-0.6);
      const at = v3.add(c, v3.mul(f.up, -fd / 2 + 1.5 + ((i + 0.5) * (fd - 3)) / n));
      out.push({ geo: place(g, at, f.w, f.up, f.u), mat: 'core' });
    }
  } else if (pt.kind === 'roofpatch') {
    // (round 7) the roof a riser goes up through: a see-through patch of its deck round it
    const s = pt.size, dd = s.shape === 'round' ? s.w : s.d;
    out.push({ geo: new THREE.BoxGeometry(s.w + 30, dd + 30, 1.5).translate(pt.at[0], pt.at[1], pt.at[2] - 0.75), mat: 'roof' });
  } else if (pt.kind === 'screen' || pt.kind === 'raincap' || pt.kind === 'roofvent') {
    // (round 7) a riser's top over the roof: a bird screen across its outlet, a rain cap over it, or the roof vent it
    // stops in (bought)
    const s = pt.size, round = s.shape === 'round';
    const dw = s.w, dd = round ? s.w : s.d;
    if (pt.kind === 'screen') {
      const f = frameOf(pt.at, pt.dir, pt.wdir);
      const g = round ? new THREE.CylinderGeometry(dw / 2 + 0.5, dw / 2 + 0.5, 0.6, ROUND_N).rotateX(Math.PI / 2) : new THREE.BoxGeometry(dw + 1, dd + 1, 0.6);
      out.push({ geo: place(g, v3.add(pt.at, v3.mul(f.u, 0.3)), f.w, f.up, f.u), mat: 'core' });
    } else if (pt.kind === 'raincap') {
      const g = round ? new THREE.ConeGeometry(dw * 0.85, dw * 0.45, ROUND_N).rotateX(Math.PI / 2) : new THREE.BoxGeometry(dw + 6, dd + 6, 1.5);
      out.push({ geo: g.translate(pt.at[0], pt.at[1], pt.at[2] + 3 + (round ? dw * 0.225 : 0.75)), mat: 'galv' });
    } else {
      const g = new THREE.BoxGeometry(dw + 10, dd + 10, 7);
      out.push({ geo: g.translate(pt.at[0], pt.at[1], pt.at[2] + 3.5), mat: 'unitDark' });
    }
  } else if (pt.kind === 'flex') {
    const curve = new THREE.CatmullRomCurve3(pt.path.map((q) => new THREE.Vector3(...q)), false, 'centripetal');
    const segs = Math.max(12, Math.ceil(pt.length / 3));
    out.push({ geo: new THREE.TubeGeometry(curve, segs, pt.dia / 2 + 0.5, 14, false), mat: 'flex' });
  } else if (pt.kind === 'unit') {
    // a unit hung in the ceiling (a fan coil, a unit ventilator, a fan): its cabinet, a collar band at each end
    out.push({ geo: placeBox(pt.size.l, pt.size.w, pt.size.h, pt.at, pt.along, pt.wdir), mat: 'unit' });
    for (const p of pt.ports || []) out.push({ geo: placeBox(1.2, pt.size.w + 1, pt.size.h + 1, v3.sub(p.at, v3.mul(p.dir, 0.6)), pt.along, pt.wdir), mat: 'unitDark' });
  } else if (pt.kind === 'rtu') {
    const up = [0, 0, 1];
    const w = levelWidthDir(pt.along);
    const base = pt.at;
    // a patch of the roof deck it stands on (see-through: the duct under the roof stays in sight)
    out.push({ geo: place(new THREE.BoxGeometry(pt.size.w + 60, 1.5, pt.size.l + 60), v3.add(base, [0, 0, -0.75]), w, up, pt.along), mat: 'roof' });
    out.push({ geo: place(new THREE.BoxGeometry(pt.size.w - 4, pt.curb, pt.size.l - 4), v3.add(base, [0, 0, pt.curb / 2]), w, up, pt.along), mat: 'unitDark' });
    out.push({ geo: placeBox(pt.size.l, pt.size.w, pt.size.h, v3.add(base, [0, 0, pt.curb + pt.size.h / 2]), pt.along, w), mat: 'unit' });
    // the condenser grille on the long side and the top's fan guards
    out.push({ geo: placeBox(pt.size.l * 0.45, 0.6, pt.size.h * 0.55, v3.add(v3.add(base, v3.mul(pt.along, pt.size.l * 0.22)), v3.add(v3.mul(w, pt.size.w / 2 + 0.3), [0, 0, pt.curb + pt.size.h * 0.45])), pt.along, w), mat: 'unitDark' });
    for (const k of [-0.25, 0.25]) {
      const g = new THREE.CylinderGeometry(pt.size.w * 0.22, pt.size.w * 0.22, 1.2, ROUND_N);
      g.rotateX(Math.PI / 2);
      const c = v3.add(base, v3.add(v3.mul(pt.along, pt.size.l * k), [0, 0, pt.curb + pt.size.h + 0.6]));
      g.translate(...c);
      out.push({ geo: g, mat: 'unitDark' });
    }
  }
  return out;
}

/** A box l (along) x w (across) x h (up) centred at c. */
function placeBox(l, w, h, c, along, across) {
  return place(new THREE.BoxGeometry(w, h, l), c, across, [0, 0, 1], along);
}

// ───────────────────────────── hangers (0.91.0) ─────────────────────────────

/**
 * A hanger's meshes (hangers.js hangerParts): its rods up to the structure, the trapeze under the duct (a strut or an
 * angle across it), a round duct's band, a strap hanger's two straps up the duct's sides. -> [geometry]
 */
export function hangerGeometry(hp) {
  const out = [];
  if (!hp || hp.off || !hp.at) return out;
  // (a level frame: across the duct, up, along it - place() puts local x, y, z there)
  const axis = hp.axis || [0, 1, 0];
  let u = v3.norm([axis[0], axis[1], 0]);
  if (v3.len(u) < 1e-6) u = [0, 1, 0];
  const w = levelWidthDir(u);
  for (const r of hp.rods || []) {
    const L = Math.max(0.5, r.top - r.bottom);
    // (drawn a little fatter than a 1/4" rod is, to be seen)
    const g = new THREE.CylinderGeometry(Math.max(0.3, r.dia / 2), Math.max(0.3, r.dia / 2), L, 8);
    out.push(place(g, [r.xy[0], r.xy[1], (r.top + r.bottom) / 2], w, [0, 0, 1], u));
  }
  if (hp.type === 'trapeze') {
    const len = hp.member?.cut || (hp.size?.w || 12) + 8;
    const mh = hp.member?.h || 1.625;
    const g = new THREE.BoxGeometry(len, mh, 1.625);
    out.push(place(g, [hp.at[0], hp.at[1], hp.bottom - mh / 2], w, [0, 0, 1], u));
  } else if (hp.type === 'band' && hp.size) {
    const R = hp.size.w / 2 + 0.1;
    const g = new THREE.TorusGeometry(R, 0.18, 6, 32);
    out.push(place(g, hp.at, w, [0, 0, 1], u));
  } else if (hp.type === 'strap' && hp.size) {
    const top = hp.structure, half = (hp.size.w / 2) + 0.1;
    for (const k of [-1, 1]) {
      const L = Math.max(0.5, top - hp.bottom);
      const g = new THREE.BoxGeometry(0.12, L, 1);
      out.push(place(g, [hp.at[0] + w[0] * k * half, hp.at[1] + w[1] * k * half, hp.bottom + L / 2], w, [0, 0, 1], u));
    }
  }
  return out;
}

// ───────────────────────────── the scene ─────────────────────────────

const STATE_EMISSIVE = { now: 'buildingNow', warn: 'check', error: 'problem', sel: 'selFace', hover: 'hoverFace' };

export class TakeoffScene {
  constructor(vp) {
    this.vp = vp;
    this.root = new THREE.Group();
    this.root.name = 'takeoff-model';
    vp.groups.takeoff.add(this.root);
    this.marks = new THREE.Group();
    this.marks.name = 'takeoff-marks';
    vp.groups.takeoff.add(this.marks);
    this.items = new Map();   // key -> { group, sys, state }
    this.mats = new Map();
    this.hidden = new Set();  // systems put away (their folder's eye)
    // (0.91.0) the hangers: one group of their own, each hanger's meshes named by it (picked as 'hanger:<id>')
    this.hangers = new THREE.Group();
    this.hangers.name = 'takeoff-hangers';
    this.root.add(this.hangers);
    this.hangerShown = true;
    this.hangerList = [];
  }

  /** A material: the system's colour (or a part's own), lit by the item's state. */
  mat(base, sys, state) {
    const key = `${base}|${sys}|${state || ''}`;
    let m = this.mats.get(key);
    if (m) return m;
    const color = base === 'duct' ? COLORS[SYS_COLOR[sys] || 'supply'] : { galv: COLORS.galv, joint: COLORS.joint, face: COLORS.deviceFace, faceDark: COLORS.deviceCore, core: COLORS.deviceCore, flex: COLORS.flex, unit: COLORS.unit, unitDark: COLORS.joint, roof: COLORS.roof }[base] ?? COLORS.galv;
    const metal = base === 'duct' || base === 'galv' ? 0.5 : base === 'flex' ? 0.6 : 0.15;
    m = new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: base === 'face' ? 0.6 : 0.4 });
    if (base === 'roof') { m.transparent = true; m.opacity = 0.3; m.depthWrite = false; m.metalness = 0; m.roughness = 0.9; }
    // (round 8) left out of the takeoff (not this shop's work): faded toward plain metal, seen through
    if (state === 'out') { m.color.lerp(new THREE.Color(COLORS.galv), 0.55); m.transparent = true; m.opacity = 0.35; m.depthWrite = false; }
    if (state && STATE_EMISSIVE[state]) {
      const c = new THREE.Color(COLORS[STATE_EMISSIVE[state]]);
      if (state === 'now') { m.color.lerp(c, 0.75); m.emissive = c.clone().multiplyScalar(0.5); }
      else if (state === 'error' || state === 'warn') { m.color.lerp(c, 0.78); m.emissive = c.clone().multiplyScalar(0.12); }
      else { m.color.lerp(c, 0.5); m.emissive = c.clone().multiplyScalar(state === 'hover' ? 0.18 : 0.3); }
    }
    this.mats.set(key, m);
    return m;
  }

  /** Show an item from its model ({ pieces, parts }); sys = its system ('SA' ...). */
  /**
   * vis: the folder it is shown or put away with (its system; a line's own system - a boiler's flue - its own); out: left
   * out of the takeoff (drawn faded).
   */
  setItem(key, model, sys, { vis = sys, out = false } = {}) {
    this.removeItem(key);
    const group = new THREE.Group();
    group.userData.tkKey = key;
    const add = (list, piece) => {
      for (const { geo, mat } of list) {
        const mesh = new THREE.Mesh(geo, this.mat(mat, sys, out && mat !== 'roof' ? 'out' : null));
        mesh.userData.tkKey = key;
        mesh.userData.base = mat;
        mesh.userData.piece = piece;   // which piece of the item's model (-1: a part)
        if (mat === 'roof') mesh.renderOrder = 1;
        group.add(mesh);
      }
    };
    model.pieces.forEach((p, i) => add(pieceGeometry(p), i));
    for (const pt of model.parts) add(partGeometry(pt), -1);
    group.visible = !this.hidden.has(vis);
    this.root.add(group);
    this.items.set(key, { group, sys, vis, out, state: null, sig: '' });
    this.vp.markSceneDirty();
  }

  removeItem(key) {
    const it = this.items.get(key);
    if (!it) return;
    this.root.remove(it.group);
    it.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.items.delete(key);
    this.vp.markSceneDirty();
  }

  clear() {
    for (const k of [...this.items.keys()]) this.removeItem(k);
    this.setHangers([]);
    this.setMarks([]);
  }

  /** The hangers shown (hangers.js hangerParts): drawn again; a hidden system's are put away with it. */
  setHangers(list, { look = null } = {}) {
    for (const c of [...this.hangers.children]) { this.hangers.remove(c); c.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
    this.hangerList = list || [];
    for (const hp of this.hangerList) {
      const geos = hangerGeometry(hp);
      if (!geos.length) continue;
      const g = new THREE.Group();
      g.userData.hanger = hp.id;
      g.userData.sys = hp.sys;
      for (const geo of geos) {
        const m = new THREE.Mesh(geo, this.hangerMat(look?.get(hp.id) || (hp.special ? 'warn' : null)));
        m.userData = { tkKey: `hanger:${hp.id}`, piece: -2, base: 'hanger' };
        g.add(m);
      }
      g.visible = !this.hidden.has(hp.sys);
      this.hangers.add(g);
    }
    this.hangers.visible = this.hangerShown;
    this.vp.markSceneDirty();
  }
  /** A hanger's look: 'sel' | 'hover' | 'warn' | null. */
  hangerMat(state) {
    const key = `hanger|${state || ''}`;
    let m = this.mats.get(key);
    if (m) return m;
    const color = new THREE.Color(0xc2cad3);
    if (state === 'sel') color.set(COLORS.selFace); else if (state === 'hover') color.set(COLORS.hoverFace); else if (state === 'warn') color.set(COLORS.check);
    m = new THREE.MeshStandardMaterial({ color, metalness: 0.4, roughness: 0.5, ...(state === 'sel' || state === 'hover' ? { emissive: color.clone().multiplyScalar(0.3) } : {}) });
    this.mats.set(key, m);
    return m;
  }
  /** The picked and hovered hangers lit: Map(id -> 'sel' | 'hover'). */
  setHangerLook(look) {
    for (const g of this.hangers.children) {
      const id = g.userData.hanger;
      const hp = this.hangerList.find((x) => x.id === id);
      const st = look?.get(id) || (hp?.special ? 'warn' : null);
      for (const m of g.children) m.material = this.hangerMat(st);
    }
    this.vp.requestRender();
  }
  /** Show or put away every hanger. */
  setHangersShown(on) {
    this.hangerShown = !!on;
    this.hangers.visible = this.hangerShown;
    this.vp.markSceneDirty();
  }

  /**
   * An item's look: state 'sel' | 'now' | 'hover' (the whole item) or 'error' | 'warn' (the whole item has a
   * problem), and spots: Map(piece number -> 'error' | 'warn') for problems at one piece (a crash, too low) — only
   * that piece is tinted, so a long main crossed at one spot keeps its system colour.
   */
  setState(key, state, spots = null) {
    const it = this.items.get(key);
    if (!it) return;
    const sig = `${state || ''}|${spots ? [...spots].map(([k, v]) => `${k}${v}`).join(',') : ''}`;
    if (it.sig === sig) return;
    it.sig = sig;
    it.state = state;
    // a piece picked or under the pointer (spots 'sel' / 'hover': one fitting of a duct line) stands out over a
    // problem on it; the whole item picked / read now / under the pointer over everything
    const rank = { warn: 1, error: 2, hover: 3, sel: 4 };
    const over = state === 'sel' || state === 'now' || state === 'hover' ? state : null;
    it.group.traverse((o) => {
      if (!o.isMesh || o.userData.base === 'roof') return;
      let s = over;
      if (!s) {
        const a = state === 'error' || state === 'warn' ? state : null;
        const b = spots?.get(o.userData.piece) ?? (o.userData.piece < 0 ? spots?.get(`part:${o.userData.base}`) : null) ?? null;
        s = (rank[a] || 0) >= (rank[b] || 0) ? a : b;
      }
      o.material = this.mat(o.userData.base, it.sys, s || (it.out ? 'out' : null));
    });
    this.vp.requestRender();
  }

  /** Show or put away a system's duct and what hangs on it. */
  setSystemShown(sys, shown) {
    if (shown) this.hidden.delete(sys); else this.hidden.add(sys);
    for (const it of this.items.values()) if ((it.vis ?? it.sys) === sys) it.group.visible = shown;
    for (const g of this.hangers.children) if (g.userData.sys === sys) g.visible = shown;
    this.vp.markSceneDirty();
  }

  /** Rings where the checks found something: [{ at, sev, key }] (flat, around the spot). */
  setMarks(list) {
    for (const c of [...this.marks.children]) { this.marks.remove(c); c.geometry.dispose(); }
    for (const p of list) {
      if (!p.at) continue;
      const color = p.sev === 'error' ? COLORS.problem : COLORS.check;
      const g = new THREE.TorusGeometry(p.r || 20, 0.9, 8, 48);
      const m = new THREE.Mesh(g, this.markMat(color, p.picked));
      m.position.set(p.at[0], p.at[1], p.at[2]);
      m.userData = { noPick: true, problem: p.key };
      this.marks.add(m);
    }
    this.vp.requestRender();
  }
  markMat(color, picked) {
    const key = `mark|${color}|${picked ? 1 : 0}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: picked ? 1 : 0.85, depthTest: false });
      this.mats.set(key, m);
    }
    return m;
  }

  /** The item under the pointer (screen pixels in the canvas) -> key or null. */
  pick(x, y) {
    return this.pickAt(x, y)?.key || null;
  }
  /** What is under the pointer: { key, piece (number in the item's model; -1 a part), base, point } or null. */
  pickAt(x, y, { skip = null } = {}) {
    const rc = this.vp.raycaster(x, y);
    const meshes = [];
    this.root.traverseVisible((o) => { if (o.isMesh) meshes.push(o); });
    // skip(key): items looked through (a duct being drawn, shown as it will be, is not what the pointer is on)
    const hit = rc.intersectObjects(meshes, false).find((x) => !skip || !skip(x.object.userData.tkKey));
    if (!hit) return null;
    const u = hit.object.userData;
    return { key: u.tkKey, piece: u.piece, base: u.base, point: [hit.point.x, hit.point.y, hit.point.z] };
  }

  /** The box of what is shown (inches) or null. */
  box() {
    const b = new THREE.Box3();
    for (const it of this.items.values()) if (it.group.visible) b.expandByObject(it.group);
    return b.isEmpty() ? null : b;
  }
  itemBox(key) {
    const it = this.items.get(key);
    return it ? new THREE.Box3().setFromObject(it.group) : null;
  }
}
