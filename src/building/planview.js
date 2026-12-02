// The plan's drawing from LivePlan (0.106.0, part B2): the wall poche filled at the cut, the engine's linework (door swings, window
// sash, stair and roof arrows, grid lines, the room outline) and the words that stand in the plan (a stair's UP, a roof's slope).
// Part 1's own tags (rooms, door and window marks, grid bubbles) stay the workspace's; this draws what the engine has plan graphics for.
//   planGroup(levelPlan, { rooms, grid }) -> { group, words: [{ p: [x, y, z], text, kind }] }   inches from the origin; the group is made fresh each time
import * as THREE from 'three';
import { COLORS } from '../view/viewport.js';
import { KIND_COLORS } from './display.js';

const POCHE_BELOW = 0.2;    // the poche and the lines lie this far under the cut (inside the clipped band)
const WORD_KINDS = new Set(['stair', 'roof']);

export function planGroup(lp, { rooms = true, grid = true, ink = 0xf2f6fa } = {}) {
  const group = new THREE.Group();
  group.name = 'building-plan';
  const words = [];
  const z = lp.z.cutIn - POCHE_BELOW;
  // the poche: each wall piece the cut passes through, filled
  const pos = [], idx = [];
  for (const piece of lp.poche) {
    const ring = piece.pts;
    if (ring.length < 3) continue;
    const v = ring.map((p) => new THREE.Vector2(p[0], p[1]));
    const tris = THREE.ShapeUtils.triangulateShape(v, []);
    const base = pos.length / 3;
    for (const p of ring) pos.push(p[0], p[1], z);
    for (const t of tris) idx.push(base + t[0], base + t[1], base + t[2]);
  }
  if (idx.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: KIND_COLORS.wall, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    m.name = 'building-poche';
    m.renderOrder = 8;
    m.userData.noPick = true;
    group.add(m);
  }
  // the linework: one set of segments, the mid-tone that reads on both canvases
  const seg = [];
  for (const l of lp.lines) {
    if (l.layer === 'room' && !rooms) continue;
    if (l.layer === 'grid' && !grid) continue;
    if (l.layer === 'ceiling' || l.layer === 'floor') continue;
    const pts = l.pts;
    for (let i = 0; i + 1 < pts.length; i++) seg.push(pts[i][0], pts[i][1], z, pts[i + 1][0], pts[i + 1][1], z);
    if (l.closed && pts.length > 2) seg.push(pts[pts.length - 1][0], pts[pts.length - 1][1], z, pts[0][0], pts[0][1], z);
  }
  if (seg.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(seg), 3));
    const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: COLORS.trail, depthTest: false, transparent: true }));
    m.name = 'building-plan-lines';
    m.renderOrder = 9;
    m.userData.noPick = true;
    group.add(m);
  }
  // the slope arrow of a roof and the walking line of a stair: the engine draws their shafts, the head is added here so the way shows
  const shafts = new Map();
  for (const l of lp.lines) {
    if (!WORD_KINDS.has(l.kind) || l.pts.length !== 2 || l.pen !== 'thin') continue;
    shafts.set(l.id, l);   // the last one: a roof has one; a stair's treads come first and its centre line last
  }
  const hp = [], shaft = [];
  for (const l of shafts.values()) {
    const [a, b] = l.pts, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    if (len < 2) continue;
    const ux = dx / len, uy = dy / len, head = Math.min(24, Math.max(9, len * 0.22)), half = head * 0.4;
    const bx = b[0] - ux * head, by = b[1] - uy * head;
    shaft.push(a[0], a[1], z, bx, by, z);
    hp.push(b[0], b[1], z, bx - uy * half, by + ux * half, z, bx + uy * half, by - ux * half, z);
  }
  if (shaft.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(shaft), 3));
    const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: ink, depthTest: false, transparent: true }));
    m.name = 'building-plan-shafts';
    m.renderOrder = 9;
    m.userData.noPick = true;
    group.add(m);
  }
  if (hp.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(hp), 3));
    g.setIndex([...Array(hp.length / 3).keys()]);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: ink, side: THREE.DoubleSide, depthTest: false, transparent: true }));
    m.name = 'building-plan-arrows';
    m.renderOrder = 9;
    m.userData.noPick = true;
    group.add(m);
  }
  for (const t of lp.texts) if (WORD_KINDS.has(t.kind) && t.text) words.push({ p: [t.at[0], t.at[1], lp.z.cutIn], text: t.text, kind: t.kind });
  return { group, words };
}
