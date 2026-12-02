// SHOP workspace: the generic 3D machines of a shop floor, each with the moving parts that play what it does
// (the plasma follows a cutting program, the brake bends a part, the roll formers form an edge ...). Right sizes and
// right moving parts, a clean generic look: the shop's own machines can replace these later without touching the callers.
//
//   buildMachine(type, params) -> model
//     { type, label, group, params, parts, frames, footprint, top, labelAt, state, set(patch), dispose() }
//     - Units are INCHES, z up. The origin is on the floor at the centre of the machine's main body (the table, the
//       bed, the cabinet); +x runs along the machine's length / the feed, the operator stands on the -y side.
//     - parts: named Object3Ds; frames: reference points and axes in the model's own coordinates (what the callers
//       aim at); footprint: the plan-view rectangle of everything standing on the floor, pedals, consoles and
//       the decoil line included; top: z of the highest point; labelAt: a point above the machine for its name tag.
//     - set(patch) merges into state and moves the parts: it only moves and turns existing objects (it runs every
//       animation frame), never rebuilds geometry. dispose() frees the geometry this model made.
//   MACHINES, machineDefaults(type), collisionMeshes(brake)
//
// What each type has (parts the callers move or aim at; frames; state, every key optional in set()):
//   plasma      parts gantry carriage torch tip arc        frames.work {origin, x, y}               state x y z torch
//   laser       parts gantry head tip beam coil mandrel    frames.work, frames.feed {z, xIn}        state x y z beam coilAngle
//               feedRolls strip stripIn                                                              rollAngle stripX
//   brake       parts ram punch punchTip die backgauge     frames.die {axis, length, V}             state ram bgY bgZ
//               fingers                                    frames.sideFrames {inner}, frames.throat
//   shear       parts blade holdDowns backgauge            frames.blade {z, y, x0, x1, rise}        state blade hold bgY
//   tdc pittsburgh edger beader
//               parts rolls (turn about y)                 frames.pass {z, y, xIn, xOut, stations}  state rollAngle
//   rolls       parts top bottom back                      frames.pinch {x, z, rollLength}          state rollAngle back {x, z}
//   weldTable   parts gun (origin = tip) arc cable         frames.top {z, x0, x1, y0, y1}           state gun [x, y, z] arc
//   spotWelder  parts upper upperTip lowerTip              frames.tip {at}                          state close
//   pinSpotter  parts arm forearm head tip                 frames.table {z, x0, x1, y0, y1}         state head [x, y] down
//
// Paint is the COLORS shop entries only (src/view/viewport.js), one material per look shared by every machine.
import * as THREE from 'three';
import { COLORS } from '../view/viewport.js';
import MACHINE_SIZES from './machines.json' with { type: 'json' };

const HALF_PI = Math.PI / 2;
const r6 = (v) => Math.round(v * 1e6) / 1e6;     // sizes in a geometry cache key: equal to a millionth of an inch
const finite = (v, d) => (Number.isFinite(v) ? v : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isPlain = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

// ---------------------------------------------------------------- the catalog
// the generic machines' build sizes live in machines.json (a typical shop of each kind; the shop's own machines come
// from Preferences > Shop Machines and override them)
const DEFAULTS = MACHINE_SIZES.machines;

const CATALOG = [
  ['plasma', 'Plasma table', 'cut'], ['laser', 'Laser table', 'cut'], ['shear', 'Shear', 'cut'],
  ['brake', 'Press brake', 'form'], ['tdc', 'TDC machine', 'form'], ['pittsburgh', 'Pittsburgh machine', 'form'],
  ['edger', 'Edger', 'form'], ['beader', 'Beader', 'form'], ['rolls', 'Rolls', 'form'],
  ['weldTable', 'Welding table', 'join'], ['spotWelder', 'Spot welder', 'join'], ['pinSpotter', 'Pin spotter', 'join'],
];

/** The machines in shop words, in the order the shop lists them, each with its default sizes (the build params). */
export const MACHINES = CATALOG.map(([type, label, group]) => ({ type, label, group, defaults: { ...DEFAULTS[type] } }));

/** A fresh copy of the default build params of one machine type. */
export function machineDefaults(type) {
  if (!DEFAULTS[type]) throw new Error(`Unknown machine type: ${type}`);
  return { ...DEFAULTS[type] };
}

function fillParams(type, given) {
  const out = { ...(given || {}) };
  for (const [k, d] of Object.entries(DEFAULTS[type])) out[k] = finite(out[k], d);
  return out;
}

// ---------------------------------------------------------------- paint
// One MeshStandardMaterial per look, cached for the whole module (never disposed with a machine). Every look is a
// COLORS shop entry: glass and the screen face are machineMove, see-through and glowing a little. Tooling and stock
// are the shiny ones, frames and covers the dull ones.
const PAINT = {
  machine: { m: 0.45, r: 0.55 },
  machineDark: { m: 0.4, r: 0.6 },
  machineMove: { m: 0.35, r: 0.42 },
  safety: { m: 0.3, r: 0.5 },
  stop: { m: 0.3, r: 0.5 },
  tooling: { m: 0.85, r: 0.3 },
  stock: { m: 0.7, r: 0.34 },
  cutGlow: { m: 0.3, r: 0.4, glow: 2.2 },
  // looks made from a COLORS entry
  glass: { from: 'machineMove', m: 0.1, r: 0.1, opacity: 0.16 },
  screen: { from: 'machineMove', m: 0.3, r: 0.3, glow: 0.45 },
};
const paints = new Map();

function paint(key) {
  let mat = paints.get(key);
  if (mat) return mat;
  const spec = PAINT[key];
  if (!spec) throw new Error(`No paint named ${key}`);
  const color = COLORS[spec.from ?? key];
  mat = new THREE.MeshStandardMaterial({ color, metalness: spec.m, roughness: spec.r });
  if (spec.glow) { mat.emissive = new THREE.Color(color); mat.emissiveIntensity = spec.glow; }
  if (spec.opacity != null) { mat.transparent = true; mat.opacity = spec.opacity; mat.depthWrite = false; }
  mat.name = key;
  paints.set(key, mat);
  return mat;
}

// ---------------------------------------------------------------- the kit: shared geometry and named meshes
// Boxes and cylinders of the same size share one geometry inside a machine; dispose() frees them all.
function makeKit(root) {
  const geos = new Map();
  const keep = (key, make) => {
    let g = geos.get(key);
    if (!g) { g = make(); geos.set(key, g); }
    return g;
  };
  const put = (parent, mesh, name, x, y, z) => { mesh.name = name; mesh.position.set(x, y, z); parent.add(mesh); return mesh; };
  const AXIS_TURN = { x: [0, 0, -HALF_PI], y: [0, 0, 0], z: [HALF_PI, 0, 0] };
  return {
    root,
    /** An empty group (a part that carries other parts, or a frame of reference). */
    group(parent, name, x = 0, y = 0, z = 0) {
      const g = new THREE.Group();
      return put(parent, g, name, x, y, z);
    },
    /** An empty marker object (a reference point such as a tool tip). */
    node(parent, name, x = 0, y = 0, z = 0) {
      return put(parent, new THREE.Object3D(), name, x, y, z);
    },
    /** A box from its min / max corners. */
    box(parent, name, x0, x1, y0, y1, z0, z1, ink) {
      const sx = Math.abs(x1 - x0), sy = Math.abs(y1 - y0), sz = Math.abs(z1 - z0);
      const g = keep(`b:${r6(sx)}:${r6(sy)}:${r6(sz)}`, () => new THREE.BoxGeometry(sx, sy, sz));
      return put(parent, new THREE.Mesh(g, paint(ink)), name, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    },
    /** A cylinder (or a cone: r2 is the radius at the far end) along an axis, centred at x, y, z. */
    cyl(parent, name, axis, r, len, x, y, z, ink, seg = 24, r2 = r) {
      const g = keep(`c:${axis}:${r6(r)}:${r6(r2)}:${r6(len)}:${seg}`, () => new THREE.CylinderGeometry(r, r2, len, seg));
      const m = put(parent, new THREE.Mesh(g, paint(ink)), name, x, y, z);
      m.rotation.set(...AXIS_TURN[axis]);
      return m;
    },
    /** A flat profile of [y, z] points pushed along x from x0 to x1 (the C of a brake housing, a punch blade). */
    prism(parent, name, pts, x0, x1, ink) {
      const len = x1 - x0;
      const g = keep(`p:${r6(len)}:${JSON.stringify(pts)}`, () => {
        const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v))), { depth: len, bevelEnabled: false });
        // shape x -> y, shape y -> z, extrusion z -> x
        geo.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
        return geo;
      });
      return put(parent, new THREE.Mesh(g, paint(ink)), name, x0, 0, 0);
    },
    /** A flat profile of [x, z] points pushed along y from y0 to y1 (a housing seen from the side of a roll stand). */
    prismXZ(parent, name, pts, y0, y1, ink) {
      const len = y1 - y0;
      const g = keep(`q:${r6(len)}:${JSON.stringify(pts)}`, () => {
        const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v))), { depth: len, bevelEnabled: false });
        // shape x -> x, shape y -> z, extrusion z -> -y (a turn, not a mirror)
        geo.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)));
        return geo;
      });
      return put(parent, new THREE.Mesh(g, paint(ink)), name, 0, y1, 0);
    },
    /** A plate z0..z1 with round holes ([x, y, r] each), seen from above: the hole grid of a fixture table. */
    plate(parent, name, x0, x1, y0, y1, z0, z1, holes, ink) {
      const sx = x1 - x0, sy = y1 - y0, sz = z1 - z0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const g = keep(`h:${r6(sx)}:${r6(sy)}:${r6(sz)}:${JSON.stringify(holes)}`, () => {
        const shape = new THREE.Shape([new THREE.Vector2(-sx / 2, -sy / 2), new THREE.Vector2(sx / 2, -sy / 2), new THREE.Vector2(sx / 2, sy / 2), new THREE.Vector2(-sx / 2, sy / 2)]);
        for (const [hx, hy, hr] of holes) {
          const hole = new THREE.Path();
          hole.absarc(hx - cx, hy - cy, hr, 0, Math.PI * 2, false);
          shape.holes.push(hole);
        }
        return new THREE.ExtrudeGeometry(shape, { depth: sz, bevelEnabled: false, curveSegments: 10 });
      });
      return put(parent, new THREE.Mesh(g, paint(ink)), name, cx, cy, z0);
    },
    /** A sphere (the glow of an arc, a weld spot). */
    ball(parent, name, r, x, y, z, ink, seg = 12) {
      const g = keep(`s:${r6(r)}:${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1)));
      return put(parent, new THREE.Mesh(g, paint(ink)), name, x, y, z);
    },
    /** Free every geometry this machine made. */
    dispose() {
      for (const g of geos.values()) g.dispose();
      geos.clear();
    },
  };
}

// ---------------------------------------------------------------- small details every machine shares
/** Four legs of a table: corner posts t thick, from the floor up to z1. */
function legs(k, parent, name, x0, x1, y0, y1, z1, t, ink = 'machineDark') {
  const out = [];
  for (const [i, sx] of [[0, x0], [1, x1 - t]]) {
    for (const [j, sy] of [[0, y0], [1, y1 - t]]) out.push(k.box(parent, `${name}${i}${j}`, sx, sx + t, sy, sy + t, 0, z1, ink));
  }
  return out;
}

/** A stop button: a red mushroom on a dark collar; its axis is y (facing the operator) unless asked otherwise. */
function stopButton(k, parent, name, x, y, z, axis = 'y') {
  k.cyl(parent, `${name}Collar`, axis, 1.3, 0.5, x, y, z, 'machineDark', 16);
  const off = axis === 'y' ? [0, -0.6, 0] : axis === 'x' ? [0.6, 0, 0] : [0, 0, 0.6];
  return k.cyl(parent, name, axis, 0.95, 0.8, x + off[0], y + off[1], z + off[2], 'stop', 16);
}

/**
 * A control pendant on a post, standing at x, y: a dark head tilted toward the operator (-y) with a screen plate
 * (machineDark case, slightly glowing machineMove face) and a stop button. Returns its group.
 */
function pendant(k, parent, name, x, y, postH = 40, w = 14) {
  const g = k.group(parent, name, x, y, 0);
  k.box(g, `${name}Foot`, -5, 5, -5, 5, 0, 0.8, 'machineDark');
  k.box(g, `${name}Post`, -2.5, 2.5, -2.5, 2.5, 0, postH, 'machineDark');
  const head = k.group(g, `${name}Head`, 0, 0, postH + 5);
  head.rotation.x = -0.28;                                 // its face leans back and looks up at the operator
  k.box(head, `${name}Case`, -w / 2, w / 2, -2.5, 2.5, -5, 5, 'machineDark');
  k.box(head, `${name}Screen`, -w / 2 + 1.2, w / 2 - 1.2, -2.9, -2.4, -3.2, 3.6, 'screen');
  stopButton(k, head, `${name}Stop`, w / 2 - 2.6, -2.5, -4.2, 'y');
  return g;
}

/** A foot pedal on the floor: a dark base with a safety-yellow treadle. */
function pedal(k, parent, name, x, y) {
  k.box(parent, `${name}Base`, x - 6, x + 6, y - 5, y + 5, 0, 1.4, 'machineDark');
  return k.box(parent, name, x - 4.5, x + 4.5, y - 4.5, y + 3.5, 1.4, 3, 'safety');
}

// ---------------------------------------------------------------- putting a model together
// A builder gets (kit, params) and returns { parts, frames, state, apply(state), labelX?, sweep? }: apply() puts every
// moving part where the state says; sweep lists partial states at the far ends of the moves, so the footprint and the
// top also hold what moves out (the swing arm). assemble() adds what every model carries (footprint, top, label point,
// set, dispose).
function assemble(type, kit, params, spec) {
  const { root } = kit;
  root.name = type;
  const state = spec.state;
  const bb = new THREE.Box3();
  for (const patch of [{}, ...(spec.sweep ?? [])]) {
    spec.apply({ ...state, ...patch });
    root.updateMatrixWorld(true);
    bb.expandByObject(root);
  }
  spec.apply(state);
  root.updateMatrixWorld(true);
  const out = (v, up) => (up ? Math.ceil(v * 100 - 1e-9) : Math.floor(v * 100 + 1e-9)) / 100;
  const model = {
    type,
    label: MACHINES.find((m) => m.type === type).label,
    group: root,
    params,
    parts: spec.parts,
    frames: spec.frames,
    footprint: { x0: out(bb.min.x, false), x1: out(bb.max.x, true), y0: out(bb.min.y, false), y1: out(bb.max.y, true) },
    top: bb.max.z,
    labelAt: [spec.labelX ?? (bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, bb.max.z + 10],
    state,
    /** Merge a partial state and move the parts; nested objects (back: {x, z}) merge one level. */
    set(patch = {}) {
      for (const [key, v] of Object.entries(patch || {})) {
        if (v === undefined || (typeof v === 'number' && !Number.isFinite(v))) continue;   // a bad number leaves the state alone
        state[key] = isPlain(v) && isPlain(state[key]) ? { ...state[key], ...v } : (Array.isArray(v) ? [...v] : v);
      }
      spec.apply(state);
      return model;
    },
    dispose() { kit.dispose(); },
  };
  if (spec.collide) COLLIDE.set(model, spec.collide);
  return model;
}

const COLLIDE = new WeakMap();   // model -> the meshes a part being worked on must not hit

/**
 * Build one machine. `type` is a MACHINES type id; `params` are the sizes (missing ones take the defaults in
 * MACHINES). Throws on an unknown type.
 */
export function buildMachine(type, params = {}) {
  const make = BUILDERS[type];
  if (!make) throw new Error(`Unknown machine type: ${type}`);
  const p = fillParams(type, params);
  const kit = makeKit(new THREE.Group());
  return assemble(type, kit, p, make(kit, p));
}

// ---------------------------------------------------------------- cutting tables: plasma and laser
/** A slat table: skid, tank, a dark well and thin slats whose tops are exactly at z = T (where the sheet lies). */
function slatTable(k, parent, name, B, W, T, pad = 3) {
  const g = k.group(parent, name);
  const X = B / 2 + pad, Y = W / 2 + pad;
  k.box(g, `${name}Skid`, -X + 2, X - 2, -Y + 2, Y - 2, 0, 3, 'machineDark');
  k.box(g, `${name}Tank`, -X, X, -Y, Y, 3, T - 3.5, 'machine');
  k.box(g, `${name}Well`, -X + 1, X - 1, -Y + 1, Y - 1, T - 3.5, T - 3.4, 'machineDark');
  k.box(g, `${name}RimFront`, -X, X, -Y, -W / 2, T - 3.5, T - 0.5, 'machine');
  k.box(g, `${name}RimBack`, -X, X, W / 2, Y, T - 3.5, T - 0.5, 'machine');
  k.box(g, `${name}RimLeft`, -X, -B / 2, -W / 2, W / 2, T - 3.5, T - 0.5, 'machine');
  k.box(g, `${name}RimRight`, B / 2, X, -W / 2, W / 2, T - 3.5, T - 0.5, 'machine');
  const n = Math.max(2, Math.floor(B / 3)), pitch = B / n;
  const slats = k.group(g, `${name}Slats`);
  for (let i = 0; i < n; i++) {
    const x = -B / 2 + pitch * (i + 0.5);
    k.box(slats, `slat${i}`, x - 0.125, x + 0.125, -W / 2, W / 2, T - 3.5, T, 'machineDark');
  }
  return g;
}

/** The two rails along the long sides: a solid wall under a bar, with a safety-yellow strip on the outer top edge. */
function railPair(k, parent, name, x0, x1, yIn, yOut, T) {
  const g = k.group(parent, name);
  for (const s of [-1, 1]) {
    const a = s < 0 ? -yOut : yIn, b = s < 0 ? -yIn : yOut, id = s < 0 ? 'Front' : 'Back';
    k.box(g, `${name}Wall${id}`, x0, x1, a, b, 0, T - 4, 'machineDark');
    k.box(g, `${name}Bar${id}`, x0, x1, a, b, T - 4, T + 1, 'machine');
    k.box(g, `${name}Edge${id}`, x0, x1, s < 0 ? a : b - 1, s < 0 ? a + 1 : b, T + 1, T + 1.3, 'safety');
  }
  return g;
}

/** A gantry: a beam across y (z0..z1) on two trucks that ride the rails. Its origin is the beam's centre line. */
function gantryBridge(k, parent, name, o) {
  const g = k.group(parent, name);
  const Y = o.yOut + 1.5;
  k.box(g, `${name}Beam`, -o.hx, o.hx, -Y, Y, o.z0, o.z1, 'machineMove');
  for (const s of [-1, 1]) {
    k.box(g, `${name}Truck${s < 0 ? 'Front' : 'Back'}`, -o.tx, o.tx, s < 0 ? -o.yOut - 0.5 : o.yIn - 0.5, s < 0 ? -o.yIn + 0.5 : o.yOut + 0.5, o.T - 1, o.z1, 'machineMove');
  }
  return g;
}

const PLASMA_OFF = 9;     // the torch hangs this far +x of the gantry beam's centre line
const LASER_OFF = 8;

function buildPlasma(k, p) {
  const { bedX: B, bedY: W, tableZ: T, cutHeight: cut } = p;
  const root = k.root, pad = 3, yIn = W / 2 + pad + 0.5, yOut = yIn + 5;
  slatTable(k, root, 'table', B, W, T, pad);
  railPair(k, root, 'rails', -B / 2 - 20, B / 2 + 8, yIn, yOut, T);
  const gantry = gantryBridge(k, root, 'gantry', { T, yIn, yOut, hx: 6, tx: 7, z0: T + 16, z1: T + 28 });
  stopButton(k, gantry, 'gantryStop', 0, -yOut - 0.75, T + 10, 'y');
  const carriage = k.group(root, 'carriage');
  k.box(carriage, 'carriagePlate', -6.5, 4, -6, 6, T + 12, T + 31, 'machineMove');
  k.box(carriage, 'liftMotor', -2.5, 2.5, -2.5, 2.5, T + 31, T + 37, 'machineDark');
  k.box(carriage, 'liftGuide', -2.2, 2.2, -2.2, 2.2, T + 8, T + 12, 'machineDark');
  // the torch: its origin is the nozzle tip; it slides up and down in the lifter
  const torch = k.group(carriage, 'torch', 0, 0, T + cut);
  k.cyl(torch, 'torchNozzle', 'z', 1.0, 1.8, 0, 0, 0.9, 'tooling', 16, 0.35);
  k.cyl(torch, 'torchShield', 'z', 1.5, 2.2, 0, 0, 2.9, 'machineDark', 16);
  k.cyl(torch, 'torchBody', 'z', 1.1, 11.2, 0, 0, 7.4, 'tooling', 16);
  const tip = k.node(torch, 'tip');
  const arc = k.ball(torch, 'arc', 0.5, 0, 0, 0.1, 'cutGlow');
  const consolePart = pendant(k, root, 'console', B / 2 + 20, -(W / 2 + pad + 2.5), 40, 16);
  const ox = -B / 2, oy = -W / 2;
  return {
    parts: { table: root.getObjectByName('table'), rails: root.getObjectByName('rails'), gantry, carriage, torch, tip, arc, console: consolePart },
    frames: { work: { origin: [ox, oy, T], x: [1, 0, 0], y: [0, 1, 0] } },
    state: { x: 0, y: 0, z: 0, torch: false },
    sweep: [{ x: 0, y: 0 }, { x: B, y: W, z: 10 }],
    apply(s) {
      const x = ox + finite(s.x, 0), y = oy + finite(s.y, 0);
      gantry.position.x = x - PLASMA_OFF;
      carriage.position.set(x, y, 0);
      torch.position.z = T + cut + finite(s.z, 0);
      arc.visible = !!s.torch;
    },
  };
}

function buildLaser(k, p) {
  const { bedX: B, bedY: W, tableZ: T, coilDia: D, coilWidth: CW } = p;
  const root = k.root, pad = 3, yIn = W / 2 + pad + 0.5, yOut = yIn + 5;
  const encX0 = -B / 2 - 22, encX1 = B / 2 + 10, encY = yOut + 6, encTop = T + 62;
  slatTable(k, root, 'table', B, W, T, pad);
  railPair(k, root, 'rails', -B / 2 - 18, B / 2 + 6, yIn, yOut, T);

  // the cell: posts, a solid skirt with a yellow band, glass above it, a roof frame; a slot at the -x end for the strip
  const cell = k.group(root, 'cell');
  const nPost = Math.max(2, Math.ceil((encX1 - encX0) / 60) + 1);
  for (let i = 0; i < nPost; i++) {
    const x = encX0 + ((encX1 - encX0) * i) / (nPost - 1);
    for (const s of [-1, 1]) k.box(cell, `post${i}${s < 0 ? 'Front' : 'Back'}`, x - 2, x + 2, s * encY - 2, s * encY + 2, 0, encTop, 'machineDark');
  }
  for (const s of [-1, 1]) {
    const id = s < 0 ? 'Front' : 'Back';
    k.box(cell, `skirt${id}`, encX0, encX1, s * encY - 0.5, s * encY + 0.5, 0, T + 4, 'machine');
    k.box(cell, `band${id}`, encX0 + 2, encX1 - 2, s * encY - 0.6, s * encY + 0.6, T + 2, T + 3.5, 'safety');
    k.box(cell, `glass${id}`, encX0 + 2, encX1 - 2, s * encY - 0.15, s * encY + 0.15, T + 4, encTop - 4, 'glass');
    k.box(cell, `roof${id}`, encX0, encX1, s * encY - 2, s * encY + 2, encTop - 4, encTop, 'machineDark');
  }
  for (const [x, id] of [[encX0, 'Left'], [encX1, 'Right']]) k.box(cell, `roof${id}`, x - 2, x + 2, -encY, encY, encTop - 4, encTop, 'machineDark');
  k.box(cell, 'skirtRight', encX1 - 0.5, encX1 + 0.5, -encY, encY, 0, T + 4, 'machine');
  k.box(cell, 'glassRight', encX1 - 0.15, encX1 + 0.15, -encY + 2, encY - 2, T + 4, encTop - 4, 'glass');
  k.box(cell, 'glassLeft', encX0 - 0.15, encX0 + 0.15, -encY + 2, encY - 2, T + 12, encTop - 4, 'glass');

  // gantry, carriage, head (its origin is the nozzle tip)
  const gantry = gantryBridge(k, root, 'gantry', { T, yIn, yOut, hx: 5, tx: 6, z0: T + 22, z1: T + 34 });
  const carriage = k.group(root, 'carriage');
  k.box(carriage, 'carriagePlate', -6, 3, -7, 7, T + 20, T + 38, 'machine');
  const head = k.group(carriage, 'head', 0, 0, T);
  k.cyl(head, 'nozzle', 'z', 1.2, 2.4, 0, 0, 1.2, 'tooling', 16, 0.3);
  k.cyl(head, 'lensTube', 'z', 2.2, 9.6, 0, 0, 7.2, 'machineMove', 20);
  k.box(head, 'headSlide', -3, 3, -3, 3, 12, 22, 'machineDark');
  const tip = k.node(head, 'tip');
  const beam = k.ball(head, 'beam', 0.6, 0, 0, 0.05, 'cutGlow');

  // the decoil line: feeder / leveler (a row of rolls the strip runs through) then the decoiler
  const stripW = Math.min(CW, W), hF = stripW / 2 + 8;
  const fx1 = encX0 - 6, fx0 = fx1 - 46, fxc = (fx0 + fx1) / 2;
  const feeder = k.group(root, 'feeder');
  k.box(feeder, 'feederBase', fx0, fx1, -hF, hF, 0, T - 8, 'machine');
  for (const s of [-1, 1]) k.box(feeder, `feederPlate${s < 0 ? 'Front' : 'Back'}`, fx0, fx1, s < 0 ? -hF : hF - 3, s < 0 ? -hF + 3 : hF, T - 8, T + 12, 'machine');
  for (const x of [fx0 + 2, fx1 - 2]) k.box(feeder, 'feederBar', x - 1, x + 1, -hF + 3, hF - 3, T + 6, T + 9, 'machineDark');
  k.box(feeder, 'feederMotor', fxc - 8, fxc + 8, hF, hF + 12, T - 6, T + 8, 'machineDark');
  const feedRolls = k.group(root, 'feedRolls');
  const rollLen = 2 * hF + 3;
  const roll = (name, x, z, dir) => {
    const m = k.cyl(feedRolls, name, 'y', 2.4, rollLen, x, 0, z, 'tooling', 20);
    m.userData.dir = dir;     // the bottom rolls turn one way, the top rolls the other: the strip goes between them
    for (const s of [-1, 1]) k.box(m, `${name}Mark${s < 0 ? 'Front' : 'Back'}`, 0.4, 2.2, s * (rollLen / 2 + 0.1) - 0.15, s * (rollLen / 2 + 0.1) + 0.15, -0.35, 0.35, 'machineDark');
    return m;
  };
  for (let i = 0; i < 5; i++) roll(`feedRollLow${i}`, fxc + (i - 2) * 8, T - 2.4, 1);
  for (let i = 0; i < 4; i++) roll(`feedRollHigh${i}`, fxc + (i - 1.5) * 8, T + 0.0625 + 2.4, -1);

  const cx = fx0 - 18 - D / 2, zc = D / 2 + 8;
  const decoiler = k.group(root, 'decoiler');
  k.box(decoiler, 'decoilerBase', cx - 12, cx + 12, -CW / 2 - 6, CW / 2 + 6, 0, 3, 'machineDark');
  for (const s of [-1, 1]) {
    k.box(decoiler, `decoilerStand${s < 0 ? 'Front' : 'Back'}`, cx - 12, cx + 12, s < 0 ? -CW / 2 - 6 : CW / 2 + 2, s < 0 ? -CW / 2 - 2 : CW / 2 + 6, 0, zc + 11, 'machine');
  }
  const mandrel = k.cyl(decoiler, 'mandrel', 'y', 9, CW + 18, cx, 0, zc, 'machineDark', 24);
  const coil = k.cyl(decoiler, 'coil', 'y', D / 2, CW, cx, 0, zc, 'stock', 56);
  for (const s of [-1, 1]) {
    // marks that turn with the coil and the mandrel, so the unwinding shows
    k.box(coil, `coilStrap${s < 0 ? 'Front' : 'Back'}`, 3, D / 2 - 1, s * (CW / 2 + 0.15) - 0.15, s * (CW / 2 + 0.15) + 0.15, -0.6, 0.6, 'machineDark');
    k.box(mandrel, `mandrelKey${s < 0 ? 'Front' : 'Back'}`, 2, 8, s * ((CW + 18) / 2 + 0.1) - 0.15, s * ((CW + 18) / 2 + 0.1) + 0.15, -0.5, 0.5, 'machineMove');
  }

  // the strip: from the coil (tangent) down to the feeder, then flat through it and onto the bed up to its leading edge
  const qx = fx0 + 4, qz = T + 0.03125;
  const dq = Math.hypot(qx - cx, qz - zc);
  const ang = Math.atan2(qz - zc, qx - cx) + Math.acos(Math.min(1, D / 2 / dq));
  const px = cx + (D / 2) * Math.cos(ang), pz = zc + (D / 2) * Math.sin(ang);
  const stripIn = k.box(root, 'stripIn', -0.5, 0.5, -stripW / 2, stripW / 2, -0.03125, 0.03125, 'stock');
  const sl = Math.hypot(qx - px, qz - pz);
  stripIn.scale.x = sl;
  stripIn.position.set((px + qx) / 2, 0, (pz + qz) / 2);
  stripIn.rotation.y = Math.atan2(pz - qz, qx - px);
  const strip = k.box(root, 'strip', -0.5, 0.5, -stripW / 2, stripW / 2, -0.03125, 0.03125, 'stock');
  strip.position.z = qz;

  const consolePart = pendant(k, root, 'console', encX1 + 12, -encY, 44, 16);
  const ox = -B / 2, oy = -W / 2;
  return {
    parts: { table: root.getObjectByName('table'), cell, console: consolePart, gantry, carriage, head, tip, beam, feeder, feedRolls, decoiler, mandrel, coil, strip, stripIn },
    frames: { work: { origin: [ox, oy, T], x: [1, 0, 0], y: [0, 1, 0] }, feed: { z: T, xIn: ox } },
    state: { x: 0, y: 0, z: 0, beam: false, coilAngle: 0, rollAngle: 0, stripX: 0 },
    sweep: [{ x: 0, y: 0 }, { x: B, y: W, z: 6, stripX: B }],
    labelX: 0,
    apply(s) {
      const x = ox + finite(s.x, 0), y = oy + finite(s.y, 0);
      gantry.position.x = x - LASER_OFF;
      carriage.position.set(x, y, 0);
      head.position.z = T + finite(s.z, 0);
      beam.visible = !!s.beam;
      const ca = finite(s.coilAngle, 0), ra = finite(s.rollAngle, 0);
      coil.rotation.y = ca;
      mandrel.rotation.y = ca;
      for (const r of feedRolls.children) r.rotation.y = r.userData.dir * ra;
      const lead = ox + clamp(finite(s.stripX, 0), 0, B);
      strip.scale.x = lead - qx;
      strip.position.x = (lead + qx) / 2;
    },
  };
}

// ---------------------------------------------------------------- press brake
// The punch blade seen from the end (y, z), its tip at the origin: a pointed blade on a wider shank.
const PUNCH = [[0, 0], [0.55, 1.6], [0.55, 7], [1.3, 7], [1.3, 9.5], [-1.3, 9.5], [-1.3, 7], [-0.55, 7], [-0.55, 1.6]];
const RAM_TOP = 24.5;             // from the punch tip up to the top of the ram beam
const BG_REACH = 52;              // how far behind the die axis the back gauge rails run

function buildBrake(k, p) {
  const { length: L, tons, dieV, dieTop: DT, open } = p;
  const root = k.root;
  const inner = L / 2 + 1;                                  // the inner faces of the side housings
  const ht = clamp(6 + tons / 20, 8, 24);                   // housing thickness along x
  const throat = clamp(12 + tons / 10, 16, 40);             // die axis to the back of the C
  const spine = clamp(8 + tons / 30, 8, 18);
  const cylR = clamp(3.5 + tons / 60, 4, 9);
  const zLow = DT - 18;                                     // top of the lower jaws, where the bed sits
  const zc0 = DT + open + RAM_TOP + 6, zc1 = zc0 + 10;      // the crown the cylinders stand on, clear of the open ram
  const zu0 = zc0 - 2, zt = zc1 + 4;                        // the upper jaws

  // two C-frame housings, the throat open toward -y (the operator)
  const C = [[-18, 0], [throat + spine, 0], [throat + spine, zt], [-14, zt], [-14, zu0], [throat, zu0], [throat, zLow], [-18, zLow]];
  const housingLeft = k.prism(root, 'housingLeft', C, -inner - ht, -inner, 'machine');
  const housingRight = k.prism(root, 'housingRight', C, inner, inner + ht, 'machine');
  const bed = k.box(root, 'bed', -inner, inner, -7, 7, zLow, DT - 8, 'machine');
  const dieHolder = k.box(root, 'dieHolder', -L / 2, L / 2, -3.5, 3.5, DT - 8, DT - 4, 'machineDark');
  const vDepth = dieV / 2 / Math.tan((44 * Math.PI) / 180);   // an 88 degree V
  const die = k.prism(root, 'die', [[-2, DT - 4], [2, DT - 4], [2, DT], [dieV / 2, DT], [0, DT - vDepth], [-dieV / 2, DT], [-2, DT]], -L / 2, L / 2, 'tooling');
  const crown = k.box(root, 'crown', -inner, inner, -8, 8, zc0, zc1, 'machine');
  const cylinders = k.group(root, 'cylinders');
  for (const s of [-1, 1]) {
    const x = s * (L / 2 - 20), id = s < 0 ? 'Left' : 'Right';
    k.cyl(cylinders, `cylinder${id}`, 'z', cylR, 12, x, 0, zc1 + 6, 'machine', 24);
    k.cyl(cylinders, `cylinderCap${id}`, 'z', cylR + 0.4, 2, x, 0, zc1 + 13, 'machineDark', 24);
  }

  // the ram: its origin is the punch tip; the rods reach up into the cylinders
  const ram = k.group(root, 'ram', 0, 0, DT + open);
  const punch = k.prism(ram, 'punch', PUNCH, -(L / 2 - 2), L / 2 - 2, 'tooling');
  const punchHolder = k.box(ram, 'punchHolder', -(L / 2 - 2), L / 2 - 2, -3, 3, 9.5, 12.5, 'machineDark');
  const ramBeam = k.box(ram, 'ramBeam', -inner + 0.5, inner - 0.5, -7, 7, 12.5, RAM_TOP, 'machineMove');
  for (const s of [-1, 1]) k.cyl(ram, `rod${s < 0 ? 'Left' : 'Right'}`, 'z', 1.8, 26, s * (L / 2 - 20), 0, RAM_TOP + 13, 'tooling', 16);
  const punchTip = k.node(ram, 'punchTip');

  // back gauge: rails behind the die, a beam that runs on them with two fingers; the whole thing moves in y
  for (const s of [-1, 1]) k.box(root, `bgRail${s < 0 ? 'Left' : 'Right'}`, s * (inner - 8) - 2, s * (inner - 8) + 2, 3, BG_REACH, DT - 9, DT - 5.5, 'machineDark');
  const backgauge = k.group(root, 'backgauge');
  k.box(backgauge, 'bgBeam', -inner + 1, inner - 1, 8, 14, DT - 6, DT - 1, 'machineDark');
  const fingers = k.group(backgauge, 'fingers');
  [-L / 4, L / 4].forEach((fx, i) => {
    k.box(backgauge, `bgCarriage${i}`, fx - 4, fx + 4, 5, 16, DT - 8, DT + 0.5, 'machineMove');
    k.box(fingers, `finger${i}`, fx - 2, fx + 2, 0, 6, DT - 3, DT + 2, 'tooling');   // its face is local y = 0
  });

  // safety light curtain posts in front of the housings, a pedal, a pendant
  for (const s of [-1, 1]) k.box(root, `curtainPost${s < 0 ? 'Left' : 'Right'}`, s * (inner + ht / 2) - 1.75, s * (inner + ht / 2) + 1.75, -27.75, -24.25, 0, DT + 32, 'safety');
  const pedalPart = pedal(k, root, 'pedal', 20, -48);
  const pendantPart = pendant(k, root, 'pendant', inner + ht + 12, -24, 48, 14);

  return {
    parts: { housingLeft, housingRight, bed, dieHolder, die, crown, cylinders, ram, punch, punchHolder, ramBeam, punchTip, backgauge, fingers, pedal: pedalPart, pendant: pendantPart },
    frames: { die: { axis: [0, 0, DT], length: L, V: dieV }, sideFrames: { inner }, throat },
    state: { ram: open, bgY: 6, bgZ: 0 },
    sweep: [{ ram: 0, bgY: BG_REACH - 16, bgZ: 4 }],
    collide: [punch, punchHolder, ramBeam, die, dieHolder, bed, housingLeft, housingRight, ...fingers.children],
    apply(s) {
      ram.position.z = DT + finite(s.ram, open);
      backgauge.position.y = finite(s.bgY, 6);
      fingers.position.z = finite(s.bgZ, 0);
    },
  };
}

/**
 * The meshes a bent part must not hit, in the model group's space (the caller updates the matrices): punch, punch
 * holder, ram beam, die, die holder, bed, both side housings and the back gauge fingers. [] for a machine that
 * lists none.
 */
export function collisionMeshes(model) {
  return [...(COLLIDE.get(model) ?? [])];
}

// ---------------------------------------------------------------- power squaring shear
const SHEAR_RAKE = (1 * Math.PI) / 180;   // the upper blade is raked: its -x end is lower, the cut runs along it
const SHEAR_OPEN = 5;                     // the blade's lowest end is this high over the bed when the blade is up
const HOLD_OPEN = 3.5;                    // the hold-down feet are this high over the bed when up
const HOLD_ROD = 14;

function buildShear(k, p) {
  const { length: L, bedZ: BZ } = p;
  const root = k.root;
  const inner = L / 2 + 2;                                  // the inner faces of the side housings
  const rise = L * Math.sin(SHEAR_RAKE);                    // how much higher the +x end of the blade edge stands
  const top = BZ + 52;
  const plate = [[-10, 0], [34, 0], [34, top], [0, top], [-10, BZ + 30]];
  const housingLeft = k.prism(root, 'housingLeft', plate, -inner - 7, -inner, 'machine');
  const housingRight = k.prism(root, 'housingRight', plate, inner, inner + 7, 'machine');

  // the bed: a table whose top is the work plane z = bedZ, the lower blade at its rear edge (the cut line is y = 0)
  k.box(root, 'bed', -inner, inner, -32, -3, BZ - 5, BZ, 'machine');
  k.box(root, 'bedEdge', -inner, inner, -32.6, -32, BZ - 5, BZ - 3, 'safety');
  k.box(root, 'bedWall', -inner, inner, -6, 0, 0, BZ - 3, 'machineDark');
  k.box(root, 'backWall', -inner, inner, 28, 34, 0, BZ + 20, 'machine');
  const lowerBlade = k.box(root, 'lowerBlade', -L / 2, L / 2, -3, 0, BZ - 3, BZ, 'tooling');
  for (const s of [-1, 1]) k.box(root, `bedLeg${s < 0 ? 'Left' : 'Right'}`, s * (inner - 4) - 2, s * (inner - 4) + 2, -32, -28, 0, BZ - 5, 'machineDark');
  // front support arm: a bar sticking out the front of the bed at the left end, a roller at its tip
  k.box(root, 'supportArm', -L / 2 + 4, -L / 2 + 10, -52, -30, BZ - 4, BZ - 1, 'machineDark');
  k.cyl(root, 'supportRoller', 'x', 1.5, 6, -L / 2 + 7, -51, BZ - 1.5, 'tooling', 16);

  // hold-downs: a beam with a row of cylinders over the bed; the feet and rods (the group) come down onto the sheet
  k.box(root, 'holdBeam', -inner, inner, -10, -1, BZ + 22, BZ + 32, 'machine');
  const holdDowns = k.group(root, 'holdDowns');
  const nHold = Math.max(2, Math.floor(L / 14));
  const pitch = (L - 14) / (nHold - 1);
  for (let i = 0; i < nHold; i++) {
    const x = -L / 2 + 7 + i * pitch;
    k.cyl(root, `holdCylinder${i}`, 'z', 1.9, 10, x, -5, BZ + 17, 'machine', 16);
    k.box(holdDowns, `holdFoot${i}`, x - 3, x + 3, -7.5, -2.5, BZ + HOLD_OPEN, BZ + HOLD_OPEN + 1.5, 'tooling');
    k.cyl(holdDowns, `holdRod${i}`, 'z', 0.9, HOLD_ROD, x, -5, BZ + HOLD_OPEN + 1.5 + HOLD_ROD / 2, 'tooling', 12);
  }

  // the blade beam: the blade bar and its beam go down together; the group is raked about y (the -x end lower)
  const blade = k.group(root, 'blade');
  k.box(blade, 'bladeBar', -L / 2, L / 2, 0.05, 2.7, 0, 5, 'tooling');
  k.box(blade, 'bladeBeam', -inner + 0.5, inner - 0.5, 0.05, 9, 5, 21, 'machineMove');
  blade.rotation.y = -SHEAR_RAKE;

  // back gauge behind the blades: rails, a beam, two stops whose faces are at y = bgY
  for (const s of [-1, 1]) k.box(root, `bgRail${s < 0 ? 'Left' : 'Right'}`, s * (inner - 6) - 2, s * (inner - 6) + 2, 3, 28, BZ - 10, BZ - 7, 'machineDark');
  const backgauge = k.group(root, 'backgauge');
  k.box(backgauge, 'bgBeam', -inner + 1, inner - 1, 4, 10, BZ - 12, BZ - 7, 'machineDark');
  [-L / 4, L / 4].forEach((x, i) => k.box(backgauge, `stop${i}`, x - 2, x + 2, 0, 4, BZ - 9, BZ + 2.5, 'tooling'));   // its face is local y = 0

  const pedalPart = pedal(k, root, 'pedal', 10, -54);
  const pendantPart = pendant(k, root, 'pendant', inner + 7 + 10, -26, 44, 14);

  return {
    parts: { housingLeft, housingRight, lowerBlade, blade, holdDowns, backgauge, pedal: pedalPart, pendant: pendantPart },
    frames: { blade: { z: BZ, y: 0, x0: -L / 2, x1: L / 2, rise } },
    state: { blade: 0, hold: 0, bgY: 12 },
    sweep: [{ blade: 1, hold: 1, bgY: 24 }],
    apply(s) {
      const t = clamp(finite(s.blade, 0), 0, 1), h = clamp(finite(s.hold, 0), 0, 1);
      // the -x (low) end of the blade edge: from SHEAR_OPEN over the bed to a hair under it at the high end
      const low = BZ + SHEAR_OPEN - t * (SHEAR_OPEN + 0.25 + rise);
      blade.position.z = low + (L / 2) * Math.sin(SHEAR_RAKE);
      holdDowns.position.z = -h * HOLD_OPEN;
      backgauge.position.y = finite(s.bgY, 12);
    },
  };
}

// ---------------------------------------------------------------- roll formers: TDC, Pittsburgh, edger, beader
// One builder for the four. A cabinet with a top plate, a stand per station behind the rolls, pairs of rolls on shafts
// along y at the pass line, an entry table at the -x end, a motor box and a stop button. The sheet travels +x at
// z = passZ, its edge being formed on y = passY, the body of the sheet lying toward -y (the operator). The beader's
// params carry its throat (how far behind the pass line its stands are: the reach of a panel past a bead).
const FORMER_LOOK = {
  tdc: { rows: 2, rr: 3.4, wheels: false },
  pittsburgh: { rows: 1, rr: 3.4, wheels: false },
  edger: { rows: 1, rr: 3.4, wheels: false },
  beader: { rows: 1, rr: 4, wheels: true },
};

function buildFormer(type) {
  const look = FORMER_LOOK[type];
  return (k, p) => {
    const { length: L, passZ: PZ, passY: PY } = p;
    const n = Math.max(1, Math.round(p.stations));
    p.stations = n;
    const root = k.root, rr = look.rr;
    const plateZ = PZ - 2 * rr - 1.5;                       // the top plate stays clear under the lower rolls
    const m = Math.min(12, L / (2 * n));
    const xs = Array.from({ length: n }, (_, i) => (n === 1 ? 0 : -L / 2 + m + (i * (L - 2 * m)) / (n - 1)));

    // the stands' faces: 7" behind y = 0 on the edge machines; the beader's stand is its throat behind the pass line
    // (how far the panel reaches past a bead toward the stand), and the cabinet, the top plate and the motor go back with it
    const S0 = p.throat > 0 ? PY + p.throat : 7;
    const cabinet = k.box(root, 'cabinet', -L / 2, L / 2, -16, Math.max(16, S0 + 9), 0, plateZ - 1, 'machine');
    const topPlate = k.box(root, 'topPlate', -L / 2 - 1, L / 2 + 1, -17, Math.max(17, S0 + 10), plateZ - 1, plateZ, 'machineDark');
    k.box(root, 'plateLip', -L / 2 - 1, L / 2 + 1, -17.6, -17, plateZ - 1.5, plateZ, 'safety');
    const entryTable = k.group(root, 'entryTable');
    k.box(entryTable, 'tableTop', -L / 2 - 40, -L / 2, -34, 10, PZ - 1.2, PZ, 'machineDark');   // the sheet lies on it
    k.box(entryTable, 'tableEdge', -L / 2 - 40, -L / 2, -34.6, -34, PZ - 1.2, PZ, 'safety');
    legs(k, entryTable, 'tableLeg', -L / 2 - 40, -L / 2, -34, 10, PZ - 1.2, 2.5);
    const motor = k.box(root, 'motor', L / 2 - 26, L / 2 - 6, S0 + 9, S0 + 23, 0, 20, 'machineDark');
    const stopPart = stopButton(k, root, 'stopButton', L / 2 - 8, -16.25, 14, 'y');

    const stands = k.group(root, 'stands');
    const rolls = k.group(root, 'rolls');
    // one roll: a disc on a shaft that runs back to the stand; a ring on it grows station by station (or the bead
    // on the male wheel), a mark on its face shows it turning. dir: the lower rolls turn +, the upper rolls -
    const roll = (name, x, y, z, r, w, dir, f, kind) => {
      const d = k.cyl(rolls, name, 'y', r, w, x, y, z, 'tooling', 32);
      d.userData.dir = dir;
      k.cyl(d, `${name}Shaft`, 'y', 1.2, S0 + 6 - y, 0, (S0 + 6 - y) / 2, 0, 'machineDark', 16);
      k.box(d, `${name}Mark`, 0.5, r - 0.6, -w / 2 - 0.1, -w / 2 + 0.02, -0.3, 0.3, 'machineDark');
      if (kind === 'male') k.cyl(d, `${name}Bead`, 'y', r + 0.35, 0.3, 0, 0, 0, 'tooling', 32);
      else if (kind === 'female') k.cyl(d, `${name}Groove`, 'y', r + 0.02, 0.35, 0, 0, 0, 'machineDark', 32);
      else if (kind === 'flange') k.cyl(d, `${name}Flange`, 'y', r + 0.3 + 0.9 * f, 0.5, 0, -(w / 2 - 0.25), 0, 'tooling', 32);
      return d;
    };
    xs.forEach((x, i) => {
      const f = n === 1 ? 1 : i / (n - 1);
      k.box(stands, `stand${i}`, x - 2.2, x + 2.2, S0, S0 + 7, plateZ, PZ + rr + 5, 'machine');
      const w = look.wheels ? 1.6 : 2;
      roll(`roll${i}Low`, x, PY, PZ - rr, rr, w, 1, f, look.wheels ? 'female' : 'flange');
      roll(`roll${i}High`, x, PY, PZ + rr, rr, w, -1, f, look.wheels ? 'male' : 'plain');
      if (look.rows === 2) {
        // the second row, behind the first, with smaller rolls: the next pass of the same flange
        const rb = rr - 0.8;
        roll(`roll${i}LowB`, x, PY + 8, PZ - rb, rb, 1.6, 1, f, 'flange');
        roll(`roll${i}HighB`, x, PY + 8, PZ + rb, rb, 1.6, -1, f, 'plain');
      }
    });
    return {
      parts: { cabinet, topPlate, entryTable, stands, rolls, motor, stopButton: stopPart },
      frames: { pass: { z: PZ, y: PY, xIn: -L / 2, xOut: L / 2, stations: xs } },
      state: { rollAngle: 0 },
      apply(s) {
        const a = finite(s.rollAngle, 0);
        for (const r of rolls.children) r.rotation.y = r.userData.dir * a;
      },
    };
  };
}

// ---------------------------------------------------------------- rolls: 3-roll initial pinch for round duct
function buildRolls(k, p) {
  const { rollLength: RL, topDia, bottomDia, backDia, pinchZ: PZ } = p;
  const root = k.root;
  const rt = topDia / 2, rb = bottomDia / 2, rk = backDia / 2;
  const side = [[-8, 0], [12, 0], [12, PZ + 6], [4, PZ + 14], [-8, PZ + 14]];
  const housingFront = k.prismXZ(root, 'housingFront', side, -RL / 2 - 6, -RL / 2 - 1, 'machine');
  const housingBack = k.prismXZ(root, 'housingBack', side, RL / 2 + 1, RL / 2 + 6, 'machine');
  const base = k.box(root, 'base', -12, 16, -RL / 2 - 6, RL / 2 + 6, 0, 4, 'machineDark');
  // a roll with its shaft through the housings (a mark on the shaft ends shows the turning)
  const roll = (name, r, x, z) => {
    const m = k.cyl(root, name, 'y', r, RL, x, 0, z, 'tooling', 32);
    const sl = RL + 14;
    k.cyl(m, `${name}Shaft`, 'y', Math.min(0.7, r * 0.6), sl, 0, 0, 0, 'machineDark', 16);
    for (const s of [-1, 1]) k.box(m, `${name}Mark${s < 0 ? 'Front' : 'Back'}`, 0.1, Math.max(0.3, Math.min(0.7, r * 0.6)), s * (sl / 2 + 0.05) - 0.12, s * (sl / 2 + 0.05) + 0.12, -0.12, 0.12, 'machineMove');
    return m;
  };
  const top = roll('top', rt, 0, PZ + rt);
  const bottom = roll('bottom', rb, 0, PZ - rb);
  const back = roll('back', rk, 3.5, PZ + 1.2);
  const motor = k.box(root, 'motor', -6, 14, RL / 2 + 6, RL / 2 + 26, 0, 24, 'machineDark');
  const footSwitch = pedal(k, root, 'footSwitch', 0, -RL / 2 - 16);
  return {
    parts: { top, bottom, back, housingFront, housingBack, base, motor, footSwitch },
    frames: { pinch: { x: 0, z: PZ, rollLength: RL } },
    state: { rollAngle: 0, back: { x: 3.5, z: PZ + 1.2 } },
    apply(s) {
      const a = finite(s.rollAngle, 0);
      top.rotation.y = -a;           // the sheet goes +x between them: the bottom roll's top and the top roll's bottom move +x
      bottom.rotation.y = a;
      back.rotation.y = -a;
      back.position.set(finite(s.back?.x, 3.5), 0, finite(s.back?.z, PZ + 1.2));
    },
  };
}

// ---------------------------------------------------------------- welding table (MIG / TIG)
const GUN_TILT = Math.PI / 6;     // the gun leans 30 degrees toward the operator (-y), the way it is held
const CABLE_SEGS = 14;
const UP = new THREE.Vector3(0, 1, 0);
const _p = Array.from({ length: CABLE_SEGS + 1 }, () => new THREE.Vector3());
const _d = new THREE.Vector3();

function buildWeldTable(k, p) {
  const { topX: TX, topY: TY, topZ: TZ } = p;
  const root = k.root;
  const x0 = -TX / 2, x1 = TX / 2, y0 = -TY / 2, y1 = TY / 2;

  // the fixture table: a plate with a hole grid (4" pitch) on an apron, four legs and a low shelf
  const holes = [];
  for (let x = x0 + 4; x <= x1 - 3.99; x += 4) for (let y = y0 + 4; y <= y1 - 3.99; y += 4) holes.push([x, y, 0.5]);
  const top = k.plate(root, 'top', x0, x1, y0, y1, TZ - 2, TZ, holes, 'tooling');
  k.box(root, 'apron', x0 + 1, x1 - 1, y0 + 1, y1 - 1, TZ - 5, TZ - 2, 'machineDark');
  legs(k, root, 'leg', x0 + 1, x1 - 1, y0 + 1, y1 - 1, TZ - 5, 3);
  k.box(root, 'shelf', x0 + 4, x1 - 4, y0 + 4, y1 - 4, 8, 9.5, 'machineDark');

  // the welder on its cart beside the table, a gas bottle strapped behind it
  const wx = x1 + 24;
  const welder = k.group(root, 'welder', wx, 0, 0);
  k.box(welder, 'cartBase', -12, 12, -14, 26, 5, 8, 'machineDark');
  for (const sx of [-8, 8]) for (const sy of [-16, 14]) k.cyl(welder, `wheel${sx}${sy}`, 'y', 2.5, 1.2, sx, sy, 2.5, 'machineDark', 16);
  k.box(welder, 'welderBody', -11, 11, -13, 13, 8, 34, 'machine');
  k.box(welder, 'wireFeeder', -8, 8, -10, 10, 34, 42, 'machineMove');
  k.box(welder, 'welderPanel', -8, 8, -13.4, -13, 14, 26, 'screen');
  stopButton(k, welder, 'welderStop', 8, -13, 29, 'y');
  k.cyl(welder, 'cablePort', 'x', 1.6, 1.4, -11.6, 0, 28, 'tooling', 16);
  k.cyl(welder, 'bottle', 'z', 4.6, 42, 0, 19, 29, 'machineMove', 24);
  k.cyl(welder, 'bottleShoulder', 'z', 4.6, 5, 0, 19, 52.5, 'machineMove', 24, 1.6);
  k.cyl(welder, 'bottleValve', 'z', 1.4, 5, 0, 19, 57.5, 'tooling', 12);
  k.cyl(welder, 'bottleStrap', 'z', 4.75, 0.8, 0, 19, 34, 'safety', 24);
  const port = new THREE.Vector3(wx - 11.6 - 0.7, 0, 28);

  // the gun: its origin is the nozzle tip; the body leans toward the operator, the handle ends in the cable
  const gun = k.group(root, 'gun');
  const body = k.group(gun, 'gunBody');
  body.rotation.x = GUN_TILT;
  k.cyl(body, 'gunNozzle', 'z', 0.9, 2, 0, 0, 1, 'tooling', 16, 0.6);
  k.cyl(body, 'gunNeck', 'z', 0.4, 4, 0, 0, 4, 'tooling', 12);
  k.box(body, 'gunHandle', -0.6, 0.6, -0.8, 0.8, 6, 10.5, 'machineDark');
  k.box(body, 'gunTrigger', -0.3, 0.3, 0.8, 1.2, 6.5, 8, 'safety');
  const handleEnd = new THREE.Vector3(0, 0, 10.5).applyEuler(body.rotation);   // where the cable joins, in the gun's frame
  const arc = k.ball(gun, 'arc', 0.45, 0, 0, 0.1, 'cutGlow');
  const cable = k.group(root, 'cable');
  for (let i = 0; i < CABLE_SEGS; i++) k.cyl(cable, `cable${i}`, 'y', 0.45, 1, 0, 0, 0, 'machineDark', 8);

  return {
    parts: { top, welder, gun, arc, cable },
    frames: { top: { z: TZ, x0, x1, y0, y1 } },
    state: { gun: [0, 0, TZ + 4], arc: false },
    apply(s) {
      const g = Array.isArray(s.gun) ? s.gun : [0, 0, TZ + 4];
      const gx = finite(g[0], 0), gy = finite(g[1], 0), gz = finite(g[2], TZ + 4);
      gun.position.set(gx, gy, gz);
      arc.visible = !!s.arc;
      // the cable: a chain of short cylinders from the welder's port to the end of the handle, arching over
      const end = _d.set(gx + handleEnd.x, gy + handleEnd.y, gz + handleEnd.z);
      const hump = clamp(0.18 * end.distanceTo(port), 3, 14);
      for (let i = 0; i <= CABLE_SEGS; i++) {
        const t = i / CABLE_SEGS;
        const pt = _p[i].lerpVectors(port, end, t);
        pt.z += hump * Math.sin(Math.PI * t);
        if (pt.x > x0 - 1 && pt.x < x1 + 1 && pt.y > y0 - 1 && pt.y < y1 + 1) pt.z = Math.max(pt.z, TZ + 0.45);   // it lies on the table, not in it
      }
      for (let i = 0; i < CABLE_SEGS; i++) {
        const seg = cable.children[i];
        const a = _p[i], b = _p[i + 1];
        const len = a.distanceTo(b);
        seg.position.addVectors(a, b).multiplyScalar(0.5);
        seg.scale.set(1, Math.max(len, 1e-6), 1);
        if (len > 1e-9) seg.quaternion.setFromUnitVectors(UP, _d.subVectors(b, a).divideScalar(len));
      }
    },
  };
}

// ---------------------------------------------------------------- spot welder (press type)
const SPOT_STROKE = 5;            // the electrodes are this far apart when open

function buildSpotWelder(k, p) {
  const { throat: TH, tipZ: TZ } = p;
  const root = k.root;
  // the cabinet column behind the electrodes (the electrode axis is x = y = 0), the throat open toward -y
  k.box(root, 'base', -15, 15, TH - 14, TH + 26, 0, 3, 'machineDark');
  k.box(root, 'column', -13, 13, TH, TH + 24, 3, TZ + 26, 'machine');
  k.box(root, 'panelCase', -8, 8, TH - 3, TH, 8, 22, 'machineDark');
  k.box(root, 'panelScreen', -6.5, 6.5, TH - 3.4, TH - 3, 12, 20, 'screen');
  stopButton(k, root, 'panelStop', 6, TH - 3, 10, 'y');
  // lower arm (a horn out of the column) with its electrode, tip at tipZ
  k.box(root, 'lowerArm', -3.5, 3.5, -3, TH, TZ - 14, TZ - 4, 'machine');
  k.cyl(root, 'lowerHolder', 'z', 1.4, 2, 0, 0, TZ - 3, 'machineDark', 16);
  k.cyl(root, 'lowerElectrode', 'z', 0.55, 2, 0, 0, TZ - 1, 'tooling', 16, 1);
  const lowerTip = k.node(root, 'lowerTip', 0, 0, TZ);
  // upper arm (fixed) carries the air cylinder; the ram with the upper electrode comes down out of it
  k.box(root, 'upperArm', -4, 4, -5, TH, TZ + 17, TZ + 25, 'machine');
  k.cyl(root, 'cylinder', 'z', 3, 12, 0, 0, TZ + 31, 'machineDark', 24);
  const upper = k.group(root, 'upper', 0, 0, TZ + SPOT_STROKE);   // its origin is the upper electrode tip
  k.cyl(upper, 'upperElectrode', 'z', 1, 4, 0, 0, 2, 'tooling', 16, 0.55);
  k.cyl(upper, 'upperHolder', 'z', 1.5, 6, 0, 0, 7, 'machineMove', 16);
  k.cyl(upper, 'ramRod', 'z', 0.9, 20, 0, 0, 20, 'tooling', 16);
  const upperTip = k.node(upper, 'upperTip');
  const pedalPart = pedal(k, root, 'pedal', 8, -26);
  return {
    parts: { upper, upperTip, lowerTip, pedal: pedalPart },
    frames: { tip: { at: [0, 0, TZ] } },
    state: { close: 0 },
    apply(s) {
      upper.position.z = TZ + (1 - clamp(finite(s.close, 0), 0, 1)) * SPOT_STROKE;
    },
  };
}

// ---------------------------------------------------------------- pin spotter (insulation pin welder)
const PIN_STROKE = 10;            // the head's tip is this high over the panel when up

function buildPinSpotter(k, p) {
  const { tableX: TX, tableY: TY, tableZ: TZ } = p;
  const root = k.root;
  const x0 = -TX / 2, x1 = TX / 2, y0 = -TY / 2, y1 = TY / 2;
  k.box(root, 'tableTop', x0, x1, y0, y1, TZ - 1.5, TZ, 'tooling');
  k.box(root, 'apron', x0 + 1, x1 - 1, y0 + 1, y1 - 1, TZ - 5, TZ - 1.5, 'machineDark');
  legs(k, root, 'leg', x0 + 1, x1 - 1, y0 + 1, y1 - 1, TZ - 5, 3);
  k.box(root, 'shelf', x0 + 4, x1 - 4, y0 + 4, y1 - 4, 8, 9.5, 'machineDark');

  // the swing arm: a column behind the middle of the table, a two-link arm overhead; the head hangs under its end
  const bx = 0, by = y1 + 10;
  const far = Math.max(...[[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => Math.hypot(x - bx, y - by)));
  const l = far * 0.52 + 1;                                   // two equal links: they reach the whole table, folded they stay over it
  const z1 = TZ + 62;
  k.box(root, 'columnBase', bx - 8, bx + 8, by - 8, by + 8, 0, 3, 'machineDark');
  k.box(root, 'electricBox', bx + 5, bx + 13, by - 4, by + 4, 20, 44, 'machineDark');
  stopButton(k, root, 'columnStop', bx + 5, by - 4.25, 38, 'y');
  const arm = k.group(root, 'arm', bx, by, 0);
  k.cyl(arm, 'column', 'z', 4, z1 + 8, 0, 0, (z1 + 8) / 2, 'machine', 24);
  k.box(arm, 'link1', 0, l, -3, 3, z1, z1 + 5, 'machine');
  const forearm = k.group(arm, 'forearm', l, 0, 0);
  k.cyl(forearm, 'elbowPin', 'z', 2, 13, 0, 0, z1 - 1, 'machineDark', 16);
  k.box(forearm, 'link2', 0, l, -2.5, 2.5, z1 - 7, z1 - 2, 'machineMove');
  k.box(forearm, 'carrier', l - 4, l + 4, -4, 4, TZ + 46, TZ + 60, 'machineMove');

  // the head: its origin is the tip; a quill runs up into the carrier, so the head can come down
  const head = k.group(root, 'head', 0, 0, TZ + PIN_STROKE);
  k.cyl(head, 'chuck', 'z', 1.2, 6, 0, 0, 3, 'tooling', 16, 0.5);
  k.cyl(head, 'housing', 'z', 3, 8, 0, 0, 10, 'machineMove', 24);
  k.cyl(head, 'quill', 'z', 0.9, 34, 0, 0, 31, 'tooling', 16);
  k.box(head, 'pinChute', 2.5, 3.6, -0.6, 0.6, 6, 16, 'machineDark');
  const tip = k.node(head, 'tip');

  const pedalPart = pedal(k, root, 'pedal', 10, y0 - 14);
  const pendantPart = pendant(k, root, 'pendant', x1 + 10, y0 + 4, 44, 14);
  return {
    parts: { arm, forearm, head, tip, pedal: pedalPart, pendant: pendantPart },
    frames: { table: { z: TZ, x0, x1, y0, y1 } },
    state: { head: [0, 0], down: 0 },
    sweep: Array.from({ length: 49 }, (_, i) => ({ head: [x0 + ((x1 - x0) * (i % 7)) / 6, y0 + ((y1 - y0) * Math.floor(i / 7)) / 6], down: 0 })),
    apply(s) {
      const h = Array.isArray(s.head) ? s.head : [0, 0];
      const hx = finite(h[0], 0), hy = finite(h[1], 0);
      head.position.set(hx, hy, TZ + (1 - clamp(finite(s.down, 0), 0, 1)) * PIN_STROKE);
      // two-link arm: the shoulder turns the first link, the elbow the second, so the end is over the head
      const dx = hx - bx, dy = hy - by;
      const dist = clamp(Math.hypot(dx, dy), 0.5, 2 * l - 0.01);
      const gam = -Math.acos(clamp((dist * dist - 2 * l * l) / (2 * l * l), -1, 1));   // the elbow bends outward, away from the table
      const alpha = Math.atan2(dy, dx) - Math.atan2(l * Math.sin(gam), l + l * Math.cos(gam));
      arm.rotation.z = alpha;
      forearm.rotation.z = gam;
    },
  };
}

// ---------------------------------------------------------------- the builders, by type id
const BUILDERS = {
  plasma: buildPlasma, laser: buildLaser, brake: buildBrake, shear: buildShear,
  tdc: buildFormer('tdc'), pittsburgh: buildFormer('pittsburgh'), edger: buildFormer('edger'), beader: buildFormer('beader'),
  rolls: buildRolls,
  weldTable: buildWeldTable, spotWelder: buildSpotWelder, pinSpotter: buildPinSpotter,
};
