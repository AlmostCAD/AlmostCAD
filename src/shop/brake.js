// Press brake planner for the SHOP workspace: takes a folded model (fold.js) and a brake model (models.js) and
// works out the bend order, the back gauge setting for each bend, what the part does on the brake (the pose of
// the part for every moment of the animation) and the shop checks (length, tons, flange, ram, die, fingers).
// Units: INCHES and DEGREES at the API, radians inside. Shop numbers come from src/fab/rules.js, never typed here.
//
// How a bend is done: the part is put on the die with the bend line along the die axis and the inside of the bend facing
// the punch; the gauge side (the side that reaches less, unless it is too short for the die to gauge) goes toward the back
// gauge. While the bend closes both sides rise half the angle each, the legs riding the die shoulders and the punch tip
// holding the middle of the strip. Every stroke is played in angle samples against the brake's meshes (ram, punch, die,
// bed, frames, fingers); a bend that hits is tried at other places in the order and the order with the fewest hits stays.
//
//   planBends(model, opts) -> plan { steps, checks, pieceLength, dieV, tonsNeeded }
//   stateAt(plan, model, t, { hits }) -> { step, phase, angles, ram, bgY, bgZ, pose, hits }
//   timeline(plan) -> { duration, starts }
import * as THREE from 'three';
import { foldMesh, bendFrame } from './fold.js';
import { buildMachine, collisionMeshes } from './models.js';
import { FAB_RULES, dieFor, tonsPerFoot, bendLimits, materialClass, apexSetback, hemKind } from '../fab/rules.js';

// ---- animation constants (the shop's own numbers live in rules.json; these only time and size the animation) ----
const PHASES = [['gauge', 600], ['place', 600], ['approach', 500], ['bend', 1400], ['return', 500], ['remove', 400]];   // ms
const STEP_SEC = PHASES.reduce((s, p) => s + p[1], 0) / 1000;
const LIFT = 6;               // the part is lifted this high at the middle of the move into the brake
const SLIDE = 10;             // the part is drawn toward the operator this far when it is taken out
const HEM_PRE = 150;          // a hem is pre-bent to this angle (30 degrees open), then flattened
const SHRINK = 0.02;          // a machine box shrinks by this before a point counts as inside it
const GAUGE_SKIN = 0.06;      // points this close to a finger face are the gauge contact, not a hit
const SAMPLE_GAP = 3.5;       // long outline edges get a test point about this often (a finger is 4 in wide)
const STROKE_STEP = 7.5;      // degrees between the angle samples of one stroke
const MAX_TRIES = 60;         // bend orders the planner will simulate at most
const SEARCH_WORK = 1000000;  // and it stops trying new orders after simulating this much: the angle samples of every stroke made x the part's test points,
                              // counted as they are made, never timed (about 0.3 s of a 2 CPU server): the same part gets the same plan however busy the
                              // computer is. A heavy part whose first order is already this much gets that order's answer.

// ---- small helpers ----
const rad = (d) => (d * Math.PI) / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smooth = (s) => { const u = Math.min(1, Math.max(0, s)); return u * u * (3 - 2 * u); };
const lerp = (a, b, s) => a + (b - a) * s;

/** Inches the way the shop reads a tape: nearest 1/16, as 1-1/2" or 3/4". */
function inch(v) {
  const n = Math.round(Math.abs(v) * 16), whole = Math.floor(n / 16);
  let num = n % 16, den = 16;
  while (num && num % 2 === 0) { num /= 2; den /= 2; }
  const body = !num ? String(whole) : whole ? `${whole}-${num}/${den}` : `${num}/${den}`;
  return `${v < 0 && n ? '-' : ''}${body}"`;
}
const degText = (a) => `${Math.abs(a - Math.round(a)) < 0.05 ? Math.round(a) : a.toFixed(1)}°`;
const PLANS = new WeakMap();   // plan -> the context it was made in (stateAt reuses it)

// ---- what the part must not hit: the brake's meshes, read once ----
// A shape is a mesh's box in model space (min / max) plus, for the prisms (punch, die, housings), the outline of its
// cross-section (y, z) so a notch or a throat is really empty. 'move' says what shifts it: the ram or the back gauge.

/** The (y, z) outline of an extruded mesh: the boundary of its cap at the low x end, as a chain of points. */
function profileOf(geo) {
  const pos = geo.attributes.position, idx = geo.index, n = idx ? idx.count : pos.count;
  let x0 = Infinity;
  for (let i = 0; i < pos.count; i++) x0 = Math.min(x0, pos.getX(i));
  const at = (i) => { const j = idx ? idx.getX(i) : i; return [pos.getX(j), pos.getY(j), pos.getZ(j)]; };
  const key = (p) => `${p[1].toFixed(5)},${p[2].toFixed(5)}`;
  const seen = new Map(), pts = new Map();
  for (let t = 0; t + 2 < n; t += 3) {
    const tri = [at(t), at(t + 1), at(t + 2)];
    if (!tri.every((p) => Math.abs(p[0] - x0) < 1e-6)) continue;          // only the cap at the low x end
    for (let k = 0; k < 3; k++) {
      const a = tri[k], b = tri[(k + 1) % 3], ka = key(a), kb = key(b);
      pts.set(ka, [a[1], a[2]]); pts.set(kb, [b[1], b[2]]);
      const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      seen.set(id, (seen.get(id) || 0) + 1);
    }
  }
  const next = new Map();                                                  // boundary edges (seen once) as neighbours
  const link = (a, b) => { if (!next.has(a)) next.set(a, []); next.get(a).push(b); };
  for (const [id, c] of seen) if (c === 1) { const [a, b] = id.split('|'); link(a, b); link(b, a); }
  const first = next.keys().next().value;
  if (first === undefined) return null;
  const loop = [first];
  let prev = null, cur = first;
  for (let guard = 0; guard < 1000; guard++) {
    const nb = next.get(cur).find((k) => k !== prev && k !== undefined);
    if (nb === undefined || nb === first) break;
    loop.push(nb); prev = cur; cur = nb;
  }
  return loop.length === next.size ? loop.map((k) => pts.get(k)) : null;   // not one clean loop: use the box
}

/** True when (y, z) is inside the outline and at least `skin` away from its edge. */
function inOutline(poly, y, z, skin) {
  let inside = false, near = Infinity;
  for (let i = 0, n = poly.length, j = n - 1; i < n; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[0] > y) !== (b[0] > y) && z < ((b[1] - a[1]) * (y - a[0])) / (b[0] - a[0]) + a[1]) inside = !inside;
    const dy = b[0] - a[0], dz = b[1] - a[1], len2 = dy * dy + dz * dz;
    const u = len2 ? Math.min(1, Math.max(0, ((y - a[0]) * dy + (z - a[1]) * dz) / len2)) : 0;
    near = Math.min(near, Math.hypot(y - a[0] - u * dy, z - a[1] - u * dz));
  }
  return inside && near >= skin;
}

/** Every mesh the part must not hit, with its box and outline in the brake model's space and the state it was read at. */
function readShapes(brake) {
  brake.group.updateMatrixWorld(true);
  const toModel = new THREE.Matrix4().copy(brake.group.matrixWorld).invert();
  const P = brake.parts, tag = new Map();
  const put = (o, part, move, prism) => { if (o) tag.set(o, { part, move, prism }); };
  put(P.punch, 'punch', 'ram', true); put(P.punchHolder, 'ram', 'ram', false); put(P.ramBeam, 'ram', 'ram', false);
  put(P.die, 'die', null, true); put(P.dieHolder, 'die', null, false); put(P.bed, 'bed', null, false);
  put(P.housingLeft, 'frames', null, true); put(P.housingRight, 'frames', null, true);
  for (const f of P.fingers ? P.fingers.children : []) put(f, 'fingers', 'gauge', false);
  const list = [];
  for (const mesh of collisionMeshes(brake)) {
    const info = tag.get(mesh);
    if (!info) continue;
    const geo = mesh.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const m = new THREE.Matrix4().multiplyMatrices(toModel, mesh.matrixWorld);
    const wb = geo.boundingBox.clone().applyMatrix4(m);
    list.push({ part: info.part, move: info.move, inv: m.clone().invert().elements, min: geo.boundingBox.min.toArray(),
      max: geo.boundingBox.max.toArray(), lo: wb.min.toArray(), hi: wb.max.toArray(), poly: info.prism ? profileOf(geo) : null });
  }
  const st = brake.state || {};
  return { list, base: { ram: st.ram ?? 0, bgY: st.bgY ?? 0, bgZ: st.bgZ ?? 0 } };
}

/**
 * Test points (xyz in model space, `count` of them; ign[i] = 1 leaves one out) against the shapes with the machine at
 * st = { rams: [ram heights over the die top to try], bgY, bgZ }. -> Map part -> { at: [x, y, z], i } (first hit only).
 */
function hitsOf(shapes, pts, ign, count, st) {
  const out = new Map(), b = shapes.base;
  for (const s of shapes.list) {
    const skinY = s.part === 'fingers' ? GAUGE_SKIN : SHRINK;
    const offs = s.move === 'ram' ? st.rams.map((r) => [0, 0, r - b.ram]) : s.move === 'gauge' ? [[0, st.bgY - b.bgY, st.bgZ - b.bgZ]] : [[0, 0, 0]];
    for (const [, dy, dz] of offs) {
      if (out.has(s.part)) break;
      const e = s.inv;
      for (let i = 0; i < count; i++) {
        if (ign && ign[i]) continue;
        const px = pts[3 * i], py = pts[3 * i + 1] - dy, pz = pts[3 * i + 2] - dz;
        if (px < s.lo[0] + SHRINK || px > s.hi[0] - SHRINK || py < s.lo[1] + skinY || py > s.hi[1] - SHRINK
          || pz < s.lo[2] + SHRINK || pz > s.hi[2] - SHRINK) continue;
        const lx = e[0] * px + e[4] * py + e[8] * pz + e[12], ly = e[1] * px + e[5] * py + e[9] * pz + e[13];
        const lz = e[2] * px + e[6] * py + e[10] * pz + e[14];
        if (lx < s.min[0] + SHRINK || lx > s.max[0] - SHRINK || ly < s.min[1] + skinY || ly > s.max[1] - SHRINK
          || lz < s.min[2] + SHRINK || lz > s.max[2] - SHRINK) continue;
        if (s.poly && !inOutline(s.poly, ly, lz, SHRINK)) continue;
        out.set(s.part, { at: [pts[3 * i], pts[3 * i + 1], pts[3 * i + 2]], i });
        break;
      }
    }
  }
  return out;
}

// ---- the stroke and where the part sits on the brake ----

/**
 * Height of the inside surface at the strip middle over the die top while the bend stands at `a` degrees: the two
 * legs ride the die shoulders (V opening wide) and each stands half the angle up, the arc keeping its length. This
 * is where the punch tip is, and how far the ram has come down.
 */
function tipHeight(bend, T, V, a) {
  const ang = Math.min(a, HEM_PRE);                    // a hem is flattened with the strip held where it was at 150
  if (ang < 1e-9) return T;
  const t = rad(ang) / 2, s = Math.sin(t), c = Math.cos(t);
  const rin = Math.max(bend.ba / rad(ang) - bend.kFactor * T, 0), ro = rin + T;
  if (V / 2 >= ro * s) return (rin * 2 * Math.sin(t / 2) ** 2 + T - (V / 2) * s) / c;   // the legs lie on the shoulders
  return Math.sqrt(ro * ro - (V / 2) ** 2) - rin;                                      // the arc itself sits on them
}

/**
 * The pose (column-major 4x4, flat frame -> brake model space) that puts bend k of the folded part on the brake:
 * the middle of its strip (inside surface) at the punch tip, its line along the machine x (sx = +1 or -1 turns the
 * part end for end) and the inside of the bend facing straight up. The 'to' side then lies toward +y when
 * toDir * sx = 1.
 */
function placePose(model, angles, k, sx, tipZ) {
  const f = bendFrame(model, angles, k);
  const R = [f.x.map((v) => sx * v), f.y.map((v) => sx * v), f.z.slice()];
  const t = [-dot(R[0], f.o), -dot(R[1], f.o), tipZ - dot(R[2], f.o)];
  return [R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, t[0], t[1], t[2], 1];
}

/** A pose moved by (dx, dy, dz) in the brake's space. */
function shifted(M, dx, dy, dz) {
  const out = M.slice();
  out[12] += dx; out[13] += dy; out[14] += dz;
  return out;
}

/** The pose half way between two poses of the same part: turned about `pivot` (a point of the part), lifted `lift` high. */
function blendPose(M0, M1, s, pivot, lift) {
  const a = new THREE.Matrix4().fromArray(M0), b = new THREE.Matrix4().fromArray(M1);
  const q0 = new THREE.Quaternion().setFromRotationMatrix(a), q1 = new THREE.Quaternion().setFromRotationMatrix(b);
  const q = q0.slerp(q1, s), p = new THREE.Vector3(...pivot);
  const P0 = p.clone().applyMatrix4(a), P1 = p.clone().applyMatrix4(b);
  const at = P0.lerp(P1, s);
  at.z += lift;
  const m = new THREE.Matrix4().makeRotationFromQuaternion(q);
  const turned = p.clone().applyMatrix4(m);
  m.setPosition(at.x - turned.x, at.y - turned.y, at.z - turned.z);
  return m.toArray();
}

/** Apply a pose to `n` folded points (Float32Array xyz) into a Float64Array. */
function moveAll(M, src, n, dst) {
  for (let i = 0; i < n; i++) {
    const x = src[3 * i], y = src[3 * i + 1], z = src[3 * i + 2];
    dst[3 * i] = M[0] * x + M[4] * y + M[8] * z + M[12];
    dst[3 * i + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
    dst[3 * i + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
  }
}

// ---- reading the folded part ----

/** What the planner needs from a folded model again and again (built once per plan). */
function analyse(model) {
  const nV = model.nV, nB = model.bends.length, flat = foldMesh(model, [], null), legs = [];
  for (let k = 0; k < nB; k++) {                         // the flat legs on both sides of each bend, strip edge to far end
    const b = model.bends[k], f = bendFrame(model, [], k);
    const dir = [f.y[0] * f.toDir, f.y[1] * f.toDir];
    const reach = (panel, sign) => {
      let far = 0;
      for (const t of model.panelTris[panel]) {
        for (let q = 0; q < 3; q++) {
          const i = 9 * t + 3 * q;
          far = Math.max(far, sign * ((flat.positions[i] - f.o[0]) * dir[0] + (flat.positions[i + 1] - f.o[1]) * dir[1]));
        }
      }
      return Math.max(0, far - b.ba / 2);
    };
    legs.push({ to: reach(b.to, 1), from: reach(b.from, -1) });
  }
  const segs = [];                                       // long outline edges get test points between their ends
  let extra = 0;
  for (let e = 0; e < model.wallA.length; e++) {
    const a = model.wallA[e], b = model.wallB[e];
    if (model.owner[a] < 0 && model.owner[a] === model.owner[b]) continue;         // inside one strip
    const n = Math.ceil(Math.hypot(model.vx[a] - model.vx[b], model.vy[a] - model.vy[b]) / SAMPLE_GAP) - 1;
    if (n >= 1) { segs.push({ a, b, n, at: extra }); extra += n; }
  }
  const count = 2 * nV + 2 * extra;
  return { model, nV, nB, legs, segs, count, out: {}, pts: new Float64Array(3 * count), sides: [], masks: [], x: [0, 0] };
}

/** Per vertex for bend k: 1 = beyond the bend (the 'to' side), 0 = the 'from' side, 2 = the strip being bent. */
function sidesOf(an, k) {
  if (an.sides[k]) return an.sides[k];
  const { model, nV } = an, beyond = new Set([model.bends[k].to]);
  for (let grew = true; grew;) {
    grew = false;
    for (const b of model.bends) if (beyond.has(b.from) && !beyond.has(b.to)) { beyond.add(b.to); grew = true; }
  }
  const side = new Uint8Array(nV);
  for (let v = 0; v < nV; v++) {
    const o = model.owner[v];
    if (o >= 0) side[v] = beyond.has(o) ? 1 : 0;
    else side[v] = -o - 1 === k ? 2 : beyond.has(model.bends[-o - 1].from) ? 1 : 0;
  }
  an.sides[k] = side;
  return side;
}

/** Points to leave out while bend k is bent: its own strip (it touches the punch and the die by design). */
function maskOf(an, k) {
  if (an.masks[k]) return an.masks[k];
  const m = new Uint8Array(an.count), side = sidesOf(an, k);
  for (let v = 0; v < an.nV; v++) if (side[v] === 2) { m[v] = 1; m[an.nV + v] = 1; }
  an.masks[k] = m;
  return m;
}

/**
 * Fold the part at `angles`, put it on the brake with pose M, and fill an.pts with its test points: every vertex of the
 * A side then the B side, then points along the long outline edges (A side, then B). Returns the folded buffers.
 */
function foldOnto(an, angles, M) {
  const res = foldMesh(an.model, angles, an.out), nV = an.nV, P = an.pts;
  moveAll(M, res.points, 2 * nV, P);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 2 * nV; i++) { lo = Math.min(lo, P[3 * i]); hi = Math.max(hi, P[3 * i]); }
  an.x[0] = lo; an.x[1] = hi;
  const total = an.segs.reduce((s, g) => s + g.n, 0);
  for (const g of an.segs) {
    for (let side = 0; side < 2; side++) {
      const ia = 3 * (side * nV + g.a), ib = 3 * (side * nV + g.b), at = 2 * nV + side * total + g.at;
      for (let r = 1; r <= g.n; r++) {
        const u = r / (g.n + 1), o = 3 * (at + r - 1);
        P[o] = lerp(P[ia], P[ib], u); P[o + 1] = lerp(P[ia + 1], P[ib + 1], u); P[o + 2] = lerp(P[ia + 2], P[ib + 2], u);
      }
    }
  }
  return res;
}

// ---- simulating one step on the brake ----

/** What the planner works with: the model, the brake's shapes and sizes, the rules for this die and material. */
function makeContext(model, brake, opts) {
  if (!brake || !brake.frames || !brake.frames.die || !brake.frames.sideFrames || !brake.parts) throw new Error('That machine is not a press brake.');
  const T = opts.T > 0 ? opts.T : model.T, cls = materialClass(opts.material);      // T for the rules; the model's own T moves the part
  const shapes = readShapes(brake), die = brake.frames.die;
  const fingers = shapes.list.filter((s) => s.part === 'fingers');
  const dieV = opts.dieV > 0 ? opts.dieV : die.V > 0 ? die.V : dieFor(T).V;
  return {
    model, brake, T, Tg: model.T, cls, shapes, an: analyse(model), dieV, V: die.V, dieTop: die.axis[2], dieLength: die.length,
    inner: brake.frames.sideFrames.inner, open: brake.params.open ?? shapes.base.ram, memo: new Map(), work: 0,
    tons: opts.tons > 0 ? opts.tons : brake.params.tons,
    band: fingers.length ? [Math.min(...fingers.map((s) => s.lo[2])), Math.max(...fingers.map((s) => s.hi[2]))].map((z) => z - shapes.base.bgZ)
      : [-Infinity, Infinity],                           // the heights the finger faces cover with the gauge at bgZ = 0
    limits: model.bends.map((b) => bendLimits({ T, R: b.radius, angle: b.angle, cls, V: dieV, dieKnown: opts.dieV > 0, ba: b.ba })),
  };
}

/** The shortest flange a bend can have: its outside leg to the apex, bends past 90 measured like 90. */
const apexLeg = (ctx, b, leg) => leg + apexSetback(ctx.T, b.radius, b.angle);

/** How far each side of bend k reaches from the bend line (in the brake's y) in the shape `angles`, and the same
 *  reach only where the back gauge fingers are. -> { all: [to, from], band: [to, from], f0 } */
function reachOf(ctx, angles, k, a0) {
  const { an, model } = ctx, f0 = bendFrame(model, angles, k), side = sidesOf(an, k), res = foldMesh(model, angles, an.out);
  const tip = ctx.dieTop + tipHeight(model.bends[k], ctx.Tg, ctx.V, a0);
  const all = [0, 0], band = [0, 0];
  for (let i = 0; i < 2 * an.nV; i++) {
    const v = i % an.nV, sd = side[v];
    if (sd === 2) continue;
    const r = [res.points[3 * i] - f0.o[0], res.points[3 * i + 1] - f0.o[1], res.points[3 * i + 2] - f0.o[2]];
    const d = dot(r, f0.y) * f0.toDir * (sd === 1 ? 1 : -1), z = tip + dot(r, f0.z);
    all[sd === 1 ? 0 : 1] = Math.max(all[sd === 1 ? 0 : 1], d);
    if (z >= ctx.band[0] && z <= ctx.band[1]) band[sd === 1 ? 0 : 1] = Math.max(band[sd === 1 ? 0 : 1], d);
  }
  return { all, band, f0 };
}

/** Which side goes to the back gauge: the one that reaches less, unless its flange is too short for the die to gauge. */
function gaugeSideOf(ctx, k, reach) {
  const b = ctx.model.bends[k], leg = ctx.an.legs[k], err = ctx.limits[k].flangeError;
  const first = reach.all[0] <= reach.all[1] ? 'to' : 'from', other = first === 'to' ? 'from' : 'to';
  const ok = (s) => apexLeg(ctx, b, leg[s]) >= err;
  return !ok(first) && ok(other) ? other : first;
}

/**
 * One stroke of bend k from a0 to a1 degrees with the bends in `finals` (degrees per bend id) already done: which side
 * goes to the gauge and where, and what the part hits on the way (the ram coming down from open first, then an angle
 * sample every few degrees). `hem` leaves the punch out of it: a hem is pre-bent with an acute tool. Cached.
 * -> { k, gaugeSide, sx, bgY, reach: [to, from], hits: Map part -> { part, angle, at, i }, nHit, extent }
 */
function simulate(ctx, k, a0, a1, finals, hem = false) {
  const key = `${k}|${a0}|${a1}|${hem}|${finals.join(',')}`;
  if (ctx.memo.has(key)) return ctx.memo.get(key);
  const { an, model } = ctx, b = model.bends[k], angles = finals.slice();
  angles[k] = a0;
  const reach = reachOf(ctx, angles, k, a0), gaugeSide = gaugeSideOf(ctx, k, reach), gi = gaugeSide === 'to' ? 0 : 1;
  const sx = gaugeSide === 'to' ? reach.f0.toDir : -reach.f0.toDir;
  const bgY = reach.band[gi] > 0 ? reach.band[gi] : reach.all[gi];
  const out = { k, gaugeSide, sx, bgY, reach: reach.all, hits: new Map(), nHit: 0, extent: 0 };
  const mask = maskOf(an, k), n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / STROKE_STEP));
  for (let j = 0; j <= n; j++) {
    const a = lerp(a0, a1, j / n), tip = tipHeight(b, ctx.Tg, ctx.V, a);
    angles[k] = a;
    foldOnto(an, angles, placePose(model, angles, k, sx, ctx.dieTop + tip));
    out.extent = Math.max(out.extent, an.x[1] - an.x[0]);
    const rams = [tip];
    if (j === 0) for (let h = ctx.open; h > tip; h -= 1) rams.push(h);        // the ram comes down from open
    const found = hitsOf(ctx.shapes, an.pts, mask, an.count, { rams, bgY, bgZ: 0 });
    if (hem) found.delete('punch');
    if (found.size) out.nHit++;
    for (const [part, h] of found) if (!out.hits.has(part)) out.hits.set(part, { part, angle: a, at: h.at, i: h.i });
  }
  ctx.work += (n + 1) * an.count;                        // what chooseOrder's budget counts (a cached stroke is not simulated again)
  ctx.memo.set(key, out);
  return out;
}

/** The steps of a bend order, hems as two: [{ k, kind, a0, a1, finals }] (finals = the bends done before, at their angles). */
function stepsOf(ctx, order) {
  const list = [], finals = ctx.model.bends.map(() => 0);
  for (const k of order) {
    const b = ctx.model.bends[k];
    if (hemKind(b.angle, b.radius, ctx.T)) {
      list.push({ k, kind: 'hem-pre', a0: 0, a1: HEM_PRE, finals: finals.slice() });
      list.push({ k, kind: 'hem-flat', a0: HEM_PRE, a1: b.angle, finals: finals.slice() });
    } else list.push({ k, kind: 'bend', a0: 0, a1: b.angle, finals: finals.slice() });
    finals[k] = b.angle;
  }
  return list;
}

/** Simulate a whole bend order: its steps with their stroke results and what the hits cost. */
function evaluate(ctx, order) {
  const steps = stepsOf(ctx, order).map((s) => ({ ...s, sim: simulate(ctx, s.k, s.a0, s.a1, s.finals, s.kind !== 'bend') }));
  const per = steps.map((s) => s.sim.hits.size + 0.001 * s.sim.nHit);
  return { order, steps, per, cost: per.reduce((p, c) => p + c, 0) };
}

/**
 * The bend order: the outer bends first (deepest in the panel tree), the shorter flange first among equals; then, while
 * a step hits the machine, that bend is tried at the other places in the order and the order with the fewest hits stays. The search ends after
 * MAX_TRIES orders or SEARCH_WORK of simulating (a count, not a clock: the plan does not depend on how busy the computer is).
 */
function chooseOrder(ctx) {
  const m = ctx.model, short = (id) => Math.min(ctx.an.legs[id].to, ctx.an.legs[id].from);
  const first = m.bends.filter((b) => b.angle > 0).map((b) => b.id)
    .sort((p, q) => m.bends[q].depth - m.bends[p].depth || short(p) - short(q) || p - q);
  const tried = new Set([first.join()]), spent = () => tried.size >= MAX_TRIES || ctx.work > SEARCH_WORK;
  let best = evaluate(ctx, first);
  for (let pass = 0; pass < 3 && best.cost >= 1 && !spent(); pass++) {
    let better = false;
    for (let i = 0; i < best.order.length && !better && !spent(); i++) {
      const k = best.order[i], mine = best.steps.reduce((c, s, n) => c + (s.k === k ? best.per[n] : 0), 0);
      if (mine < 1) continue;                                        // this bend hits nothing: leave it
      const rest = best.order.filter((_, p) => p !== i);
      for (const j of [i + 1, i - 1, i + 2, i - 2, ...rest.keys(), rest.length]) {   // nearest places first
        if (j < 0 || j > rest.length || j === i) continue;
        const order = [...rest.slice(0, j), k, ...rest.slice(j)];
        if (tried.has(order.join())) continue;
        if (spent()) break;
        tried.add(order.join());
        const cand = evaluate(ctx, order);
        if (cand.cost < best.cost - 1e-9) { best = cand; better = true; break; }
      }
    }
    if (!better) break;
  }
  return best;
}

// ---- the checks ----

/** The flange (flat length from the bend, inches) that a hit point sits on, for the words of a check. */
function flangeAt(ctx, i) {
  const { an, model } = ctx;
  let v;
  if (i < 2 * an.nV) v = i % an.nV;
  else {
    const total = an.segs.reduce((s, g) => s + g.n, 0), e = (i - 2 * an.nV) % total;
    const g = an.segs.find((s) => e >= s.at && e < s.at + s.n);
    v = model.owner[g.a] >= 0 ? g.a : g.b;
  }
  const o = model.owner[v], panel = o >= 0 ? o : model.bends[-o - 1].to;
  const parent = model.bends.find((b) => b.to === panel);
  if (parent) return an.legs[parent.id].to;
  return Math.max(0, ...model.bends.filter((b) => b.from === panel).map((b) => an.legs[b.id].from));
}

const tonText = (t) => (t < 10 ? t.toFixed(1) : String(Math.round(t)));

/** All the checks of a plan, one 'ok' row for each that passed. */
function buildChecks(ctx, best, piece, tonsNeed, longest) {
  const rows = [], add = (id, sev, text, step = null, at = null) => rows.push({ id, sev, text, step, at });
  const model = ctx.model, limit = Math.min(ctx.dieLength, 2 * ctx.inner), V = inch(ctx.dieV);
  // length: the part between the side frames and on the die (and clear of the frames while it bends)
  if (piece > limit + 1e-6) add('length', 'error', `The ${inch(piece)} part is longer than the ${inch(limit)} brake: it will not fit between the side frames`);
  best.steps.forEach((s, n) => {
    const h = s.sim.hits.get('frames');
    if (h) add('length', 'error', `Step ${n + 1}: the part hits the side frame at ${degText(h.angle)}`, n, h.at);
  });
  if (!rows.length) add('length', 'ok', `The ${inch(piece)} part fits the ${inch(limit)} brake and die`);
  // tons: the longest bend against the rating, with the margin the rules keep in reserve
  const ratio = ctx.tons > 0 ? tonsNeed / ctx.tons : 0, reserve = FAB_RULES.rules.tonnage.margin;
  const need = `The ${inch(longest)} bend needs ${tonText(tonsNeed)}`, rating = `${tonText(ctx.tons)}`, pct = `${Math.round(ratio * 100)}%`;
  if (!(ctx.tons > 0)) add('tons', 'ok', `${need} tons (no brake rating entered)`);
  else if (ratio > 1) add('tons', 'error', `${need} tons but the brake is rated ${rating} tons`);
  else if (ratio > 1 - reserve) add('tons', 'warn', `${need} of the ${rating} tons (${pct}): keep ${Math.round(reserve * 100)}% in reserve`);
  else add('tons', 'ok', `${need} tons of the ${rating}-ton rating (${pct})`);
  // flange: the shorter flange of every bend must reach across the die (a hem is held to the hard floor only)
  const start = rows.length;
  best.steps.forEach((s, n) => {
    if (s.kind === 'hem-flat') return;
    const lim = ctx.limits[s.k], legs = ctx.an.legs[s.k], leg = apexLeg(ctx, model.bends[s.k], Math.min(legs.to, legs.from));
    if (leg < lim.flangeError) add('flange', 'error', `Step ${n + 1}: the ${inch(leg)} flange is under the ${inch(lim.flangeError)} the ${V} die needs: it drops into the die`, n);
    else if (s.kind === 'bend' && leg < lim.flangeWarn) add('flange', 'warn', `Step ${n + 1}: the ${inch(leg)} flange is short for the ${V} die (wants ${inch(lim.flangeWarn)})`, n);
  });
  if (rows.length === start) add('flange', 'ok', `Every flange reaches across the ${V} die`);
  // ram, die, fingers: what the part hits through every stroke
  const groups = [
    { id: 'ram', parts: ['ram', 'punch'], ok: 'The flange clears the ram and the punch', what: (w) => `the ${w}`,
      fix: (w) => (w === 'punch' ? 'bend it earlier or use a sectional or gooseneck punch' : 'bend it earlier or use a gooseneck punch') },
    { id: 'die', parts: ['die', 'bed'], ok: 'Down flanges clear the die, the die holder and the bed', what: (w) => `the ${w}`,
      fix: () => 'bend it later or use a deeper die' },
    { id: 'fingers', parts: ['fingers'], ok: 'The part clears the back gauge fingers', what: () => 'the back gauge fingers',
      fix: () => 'raise them or bend it last' },
  ];
  for (const g of groups) {
    const before = rows.length;
    best.steps.forEach((s, n) => {
      const h = g.parts.map((p) => s.sim.hits.get(p)).filter(Boolean).sort((p, q) => p.angle - q.angle)[0];
      if (h) add(g.id, 'error', `Step ${n + 1}: the ${inch(flangeAt(ctx, h.i))} flange hits ${g.what(h.part)} at ${degText(h.angle)} — ${g.fix(h.part)}`, n, h.at);
    });
    if (rows.length === before) add(g.id, 'ok', g.ok);
  }
  return rows;
}

/** The words of a step: '90° up · flange 1-1/2" · back gauge 1-1/2"' (the flange to its outside corner, as drawn and as
 *  the flange check measures it), a hem's two steps say what each does. */
function stepText(kind, angle, up, flange, bgY) {
  const mid = kind === 'hem-pre' ? ` · pre-bend ${degText(180 - angle)}` : kind === 'hem-flat' ? ' · flatten' : '';
  return `${degText(angle)} ${up ? 'up' : 'down'}${mid} · flange ${inch(flange)} · back gauge ${inch(bgY)}`;
}

// ---- where everything is at a moment of the animation ----

/** Angles of every bend before step i begins (degrees per bend id), from the steps done so far. */
function anglesBefore(plan, model, i) {
  const angles = model.bends.map(() => 0);
  for (let j = 0; j < i; j++) angles[plan.steps[j].bend] = plan.steps[j].angle;
  return angles;
}

/** The poses of step i: where the part sits at the start and at the end of the stroke, and what it turns about. */
function stepPoses(plan, model, i) {
  const st = plan.steps[i], k = st.bend, b = model.bends[k], mc = plan.machine, angles = anglesBefore(plan, model, i);
  const a0 = angles[k], a1 = st.angle, f0 = bendFrame(model, angles, k);
  const sx = st.gaugeSide === 'to' ? f0.toDir : -f0.toDir, tip0 = tipHeight(b, mc.T, mc.V, a0), tip1 = tipHeight(b, mc.T, mc.V, a1);
  const at = (a) => { const q = angles.slice(); q[k] = a; return q; };
  return { k, b, sx, a0, a1, tip0, tip1, angles, at, pivot: f0.o,
    start: placePose(model, at(a0), k, sx, mc.dieTop + tip0), end: placePose(model, at(a1), k, sx, mc.dieTop + tip1) };
}

/**
 * Plan the bend sequence of a folded model on a press brake: the order of the bends, the back gauge setting of each
 * step, what the part hits on the way, and the shop checks. The brake model is only read, never moved.
 * @param {object} model prepareFold() result
 * @param {object} opts { brake: a buildMachine('brake') model (a default brake when missing), T: sheet thickness for the
 *   checks (the model's), material: 'Galvanized' / 'Stainless 304' ... (materialClass() gives the rules' class), dieV: the V opening in
 *   use (the drawn die's), tons: the brake's rating in US tons (the brake model's) }. The drawn die's V sets how deep the
 *   punch goes (the legs ride its shoulders); dieV only sets the numbers of the checks.
 * @returns {{steps: object[], checks: object[], pieceLength: number, dieV: number, tonsNeeded: number}} plan
 *   steps: [{ bend (id), kind: 'bend' | 'hem-pre' | 'hem-flat' (a hem, angle >= 170, is two steps: pre-bend to 150, then
 *     flatten), angle (target, degrees), flip (turned over vs the previous step; the first step against the sheet as cut,
 *     A side up), endForEnd (the part turned end for end vs the previous step), gaugeSide: 'from' | 'to' (the side against
 *     the back gauge, toward +y), flange (that side's flat leg from the edge of the bend strip), outside (that flange to
 *     its outside corner: what the drawing and the flange check say), bgY (how far that side reaches behind the die axis
 *     at the sheet's level: where the finger faces go), bgZ (0), tons, text }]
 *   checks: [{ id: 'length' | 'tons' | 'flange' | 'ram' | 'die' | 'fingers', sev: 'ok' | 'warn' | 'error', text (one line),
 *     step (index) | null, at: [x, y, z] in the brake model's space | null }], one 'ok' row for each check that passed;
 *   pieceLength: the longest the part is along the die; tonsNeeded: for the longest bend.
 *   The plan also carries plan.machine (the brake numbers stateAt needs) and, unseen by JSON, plan.brake.
 */
export function planBends(model, opts = {}) {
  if (!model || !Array.isArray(model.bends)) throw new Error('There is no folded part to plan.');
  const brake = opts.brake || buildMachine('brake', {});
  const ctx = makeContext(model, brake, opts), best = chooseOrder(ctx);
  const perFoot = tonsPerFoot(ctx.T, ctx.dieV, ctx.cls), steps = [];
  let prevUp = true, prevSx = null;
  best.steps.forEach((s) => {
    const b = model.bends[s.k], sim = s.sim;
    const flat = ctx.an.legs[s.k][sim.gaugeSide], outside = apexLeg(ctx, b, flat);
    steps.push({ bend: s.k, kind: s.kind, angle: s.a1, flip: b.up !== prevUp, endForEnd: prevSx !== null && sim.sx !== prevSx,
      gaugeSide: sim.gaugeSide, flange: flat, outside, bgY: sim.bgY, bgZ: 0, tons: (perFoot * b.length) / 12,
      text: stepText(s.kind, s.a1, b.up, outside, sim.bgY) });
    prevUp = b.up; prevSx = sim.sx;
  });
  const longest = Math.max(0, ...model.bends.filter((b) => b.angle > 0).map((b) => b.length));
  const piece = Math.max(longest, ...best.steps.map((s) => s.sim.extent));
  const tonsNeed = (perFoot * longest) / 12, base = ctx.shapes.base;
  const plan = { steps, checks: steps.length ? buildChecks(ctx, best, piece, tonsNeed, longest) : [],
    pieceLength: steps.length ? piece : 0, dieV: ctx.dieV, tonsNeeded: tonsNeed };
  plan.machine = { dieTop: ctx.dieTop, open: ctx.open, V: ctx.V, T: ctx.Tg, bgY: base.bgY, bgZ: base.bgZ };
  Object.defineProperty(plan, 'brake', { value: brake });                // kept for stateAt's hits, left out of copies
  PLANS.set(plan, ctx);
  return plan;
}

/**
 * Where everything is at time t (seconds) of the plan's animation; cheap enough to run every frame. Each step runs
 * gauge (the back gauge moves) 0.6 s, place (the part slides in, turning over if need be, lifted 6 in at the middle)
 * 0.6, approach (the ram comes down to touch) 0.5, bend (the angle runs to the target, the ram following) 1.4, return
 * (the ram goes back up) 0.5, remove (the part is lifted out toward the operator) 0.4; 'done' after the last step.
 * @param {object} plan planBends() result
 * @param {object} model prepareFold() result the plan was made for
 * @param {number} t seconds
 * @param {{hits?: boolean}} [o] hits: also list what the part touches now
 * @returns {{step: number, phase: string, angles: number[], ram: number, bgY: number, bgZ: number, pose: number[], hits?: object[]}}
 *   angles: degrees per bend id (for foldMesh); ram: the punch tip's height over the die top (the brake's state.ram);
 *   pose: column-major 4x4, flat frame -> brake model space, for showing the folded part; hits: [{ part: 'ram' | 'punch'
 *   | 'die' | 'bed' | 'frames' | 'fingers', at: [x, y, z] }] while the ram works (approach, bend, return).
 */
export function stateAt(plan, model, t, { hits = false } = {}) {
  const steps = plan.steps, n = steps.length, mc = plan.machine;
  if (!n) {
    const out = { step: 0, phase: 'done', angles: model.bends.map(() => 0), ram: mc.open, bgY: mc.bgY, bgZ: mc.bgZ,
      pose: new THREE.Matrix4().toArray() };
    if (hits) out.hits = [];
    return out;
  }
  const ms = Math.max(0, Number.isFinite(t) ? t : 0) * 1000, stepMs = STEP_SEC * 1000, over = ms >= n * stepMs - 1e-6;
  const i = over ? n - 1 : Math.floor((ms + 1e-6) / stepMs), local = over ? stepMs : ms - i * stepMs;
  let phase = 'done', s = 1, acc = 0;
  if (!over) {
    for (const [name, len] of PHASES) {
      if (local < acc + len - 1e-6) { phase = name; s = (local - acc) / len; break; }
      acc += len;
    }
  }
  const P = stepPoses(plan, model, i), st = steps[i], e = smooth(s);
  const rest = (M) => shifted(M, 0, -SLIDE, LIFT);       // the part waits (and comes out) lifted, drawn toward the operator
  const stage = phase === 'gauge' || phase === 'place' ? rest(i > 0 ? stepPoses(plan, model, i - 1).end : P.start) : null;
  const angle = phase === 'bend' ? lerp(P.a0, P.a1, s) : (phase === 'return' || phase === 'remove' || phase === 'done') ? P.a1 : P.a0;
  const angles = P.at(angle);
  let pose, ram = mc.open;
  if (phase === 'gauge') pose = stage;
  else if (phase === 'place') pose = blendPose(stage, P.start, e, P.pivot, LIFT * Math.sin(Math.PI * e));
  else if (phase === 'approach') { pose = P.start; ram = lerp(mc.open, P.tip0, e); }
  else if (phase === 'bend') {
    ram = tipHeight(P.b, mc.T, mc.V, angle);
    pose = placePose(model, angles, P.k, P.sx, mc.dieTop + ram);
  }
  else if (phase === 'return') { pose = P.end; ram = lerp(P.tip1, mc.open, e); }
  else if (phase === 'remove') pose = shifted(P.end, 0, -SLIDE * e, LIFT * e);
  else pose = rest(P.end);
  const before = i > 0 ? steps[i - 1] : { bgY: mc.bgY, bgZ: mc.bgZ };
  const bgY = phase === 'gauge' ? lerp(before.bgY, st.bgY, e) : st.bgY, bgZ = phase === 'gauge' ? lerp(before.bgZ, st.bgZ, e) : st.bgZ;
  const out = { step: i, phase, angles, ram, bgY, bgZ, pose };
  if (hits) out.hits = ['approach', 'bend', 'return'].includes(phase) ? hitsNow(plan, model, P, st, angles, pose, ram, bgY, bgZ) : [];
  return out;
}

/** What the part touches right now: [{ part, at }], the punch left out of a hem (it is pre-bent with an acute tool). */
function hitsNow(plan, model, P, st, angles, pose, ram, bgY, bgZ) {
  let ctx = PLANS.get(plan);
  if (!ctx || ctx.model !== model) {
    if (!plan.brake) return [];
    ctx = makeContext(model, plan.brake, { T: plan.machine.T, dieV: plan.dieV });
    PLANS.set(plan, ctx);
  }
  foldOnto(ctx.an, angles, pose);
  const found = hitsOf(ctx.shapes, ctx.an.pts, maskOf(ctx.an, P.k), ctx.an.count, { rams: [ram], bgY, bgZ });
  if (st.kind !== 'bend') found.delete('punch');
  return [...found].map(([part, h]) => ({ part, at: h.at }));
}

/**
 * Total animation time of the plan (seconds) and the start time of each step.
 * @param {object} plan planBends() result
 * @returns {{duration: number, starts: number[]}}
 */
export function timeline(plan) {
  const n = plan && Array.isArray(plan.steps) ? plan.steps.length : 0;
  return { duration: n * STEP_SEC, starts: Array.from({ length: n }, (_, i) => i * STEP_SEC) };
}
