// SIMULATION's marks on the frame (three.js, in the viewport's overlay group): the joints a support or a load can go
// on, the supports (fixed: a plate under the joint; pinned: a triangle; roller: a triangle on a roller), the loads
// (arrows to where they push; a spread load a row of them along its member), and the moved shape (dashed). Drawn over
// the steel (no depth test): a joint sits on the member's line, inside it. Sizes in inches, from the frame's size.
import * as THREE from 'three';
import { COLORS } from '../view/viewport.js';

const UP = new THREE.Vector3(0, 0, 1);
const v3 = (p) => new THREE.Vector3(p[0], p[1], p[2]);

const mats = new Map();
function mat(color, { line = false, dashed = false, opacity = 1 } = {}) {
  const key = `${color}:${line}:${dashed}:${opacity}`;
  if (!mats.has(key)) {
    const o = { color, depthTest: false, depthWrite: false, transparent: opacity < 1, opacity };
    mats.set(key, dashed ? new THREE.LineDashedMaterial({ ...o, dashSize: 1, gapSize: 0.7 }) : line ? new THREE.LineBasicMaterial(o) : new THREE.MeshBasicMaterial(o));
  }
  return mats.get(key);
}
/** Over the bodies, never picked as one. */
function over(o, order = 20) {
  o.renderOrder = order;
  o.traverse?.((c) => { c.renderOrder = order; c.userData.noPick = true; });
  o.userData.noPick = true;
  return o;
}

/** A joint: a small dot (lit: the one under the pointer or picked). */
export function jointMark(p, size, lit = false) {
  // a light dot in a dark ring: it reads on the steel and on either background
  const r = size * (lit ? 0.42 : 0.3);
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.SphereGeometry(r * 1.45, 12, 8), mat(COLORS.edge));
  const dot = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), mat(lit ? COLORS.simSupport : COLORS.simJoint));
  ring.renderOrder = lit ? 22 : 20;
  dot.renderOrder = lit ? 23 : 21;
  g.add(ring, dot);
  g.position.copy(v3(p));
  g.userData.noPick = true;
  ring.userData.noPick = true;
  dot.userData.noPick = true;
  return g;
}

/**
 * A support at a joint, drawn under it: fixed a plate with a stub; pinned a triangle (a cone, its tip on the joint);
 * roller the triangle on a roller. `dir`: the way a roller holds (its plate faces it).
 */
export function supportMark(p, kind, size, dir = [0, 0, 1]) {
  const g = new THREE.Group();
  const m = mat(COLORS.simSupport, { opacity: 0.85 });
  const s = size;
  if (kind === 'fixed') {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(s * 1.6, s * 1.6, s * 0.22), m);
    plate.position.set(0, 0, -s * 0.7);
    const stub = new THREE.Mesh(new THREE.BoxGeometry(s * 0.3, s * 0.3, s * 0.6), m);
    stub.position.set(0, 0, -s * 0.3);
    g.add(plate, stub);
  } else {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(s * 0.6, s * 0.9, 4), m);
    cone.rotation.x = Math.PI / 2;  // the cone's axis along z, its tip up at the joint
    cone.position.set(0, 0, -s * 0.45);
    g.add(cone);
    if (kind === 'roller') {
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.2, s * 0.2, s * 1.1, 14), m);
      roll.position.set(0, 0, -s * 1.12);
      g.add(roll);
    }
  }
  g.position.copy(v3(p));
  // a roller holding sideways turns to face the way it holds
  const d = v3(dir).normalize();
  if (kind === 'roller' && Math.abs(d.z) < 0.99) g.quaternion.setFromUnitVectors(UP, d);
  return over(g, 22);
}

/** A force: an arrow whose tip is on the spot, pointing the way it pushes. */
export function forceMark(p, F, size, color = COLORS.simLoad) {
  const d = v3(F);
  const len = d.length();
  if (!(len > 0)) return null;
  d.divideScalar(len);
  const L = size * 3;
  const a = new THREE.ArrowHelper(d, v3(p).addScaledVector(d, -L), L, color, size * 0.9, size * 0.55);
  a.line.material = mat(color, { line: true });
  a.cone.material = mat(color);
  return over(a, 22);
}

/** A spread load along a member a to b: arrows along it and the line their tails hang from. */
export function spreadMark(a, b, w, size, color = COLORS.simLoad) {
  const g = new THREE.Group();
  const d = v3(w);
  if (!(d.length() > 0)) return null;
  d.normalize();
  const A = v3(a), B = v3(b), L = A.distanceTo(B);
  const n = Math.max(2, Math.min(12, Math.round(L / (size * 2.5)) + 1));
  const len = size * 2.2;
  for (let i = 0; i < n; i++) {
    const p = A.clone().lerp(B, i / (n - 1));
    const arrow = new THREE.ArrowHelper(d, p.clone().addScaledVector(d, -len), len, color, size * 0.7, size * 0.42);
    arrow.line.material = mat(color, { line: true });
    arrow.cone.material = mat(color);
    g.add(arrow);
  }
  const tail = new THREE.BufferGeometry().setFromPoints([A.clone().addScaledVector(d, -len), B.clone().addScaledVector(d, -len)]);
  g.add(new THREE.Line(tail, mat(color, { line: true })));
  return over(g, 22);
}

/** A pinned member end: a small ring round the member's line a little in from the end. */
export function pinMark(at, along, size) {
  const g = new THREE.Mesh(new THREE.TorusGeometry(size * 0.45, size * 0.09, 6, 20), mat(COLORS.simSupport));
  g.position.copy(v3(at));
  g.quaternion.setFromUnitVectors(UP, v3(along).normalize());
  return over(g, 22);
}

/** The moved shape: a dashed line through the moved stations (`pts`, already scaled), dashes sized to the frame. */
export function movedLine(pts, size) {
  const geo = new THREE.BufferGeometry().setFromPoints(pts.map(v3));
  const line = new THREE.Line(geo, mat(COLORS.simMoved, { dashed: true }));
  line.material.dashSize = size * 0.8;
  line.material.gapSize = size * 0.55;
  line.computeLineDistances();
  return over(line, 24);
}

/** Every mark in a group, its geometries let go when it is cleared. */
export function clearGroup(g) {
  for (const o of [...g.children]) {
    g.remove(o);
    o.traverse((c) => { c.geometry?.dispose?.(); });
  }
}
