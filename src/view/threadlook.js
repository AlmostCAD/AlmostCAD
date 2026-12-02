// Cosmetic threads in the canvas (0.113.0): a face a cosmetic thread is on (the Thread command, a Tapped or Taper Tapped
// hole that is not modeled) shows the thread as bands one pitch apart over the length it runs, drawn over the face's
// own triangles. Where: each step's result (cosmetic: { body, ap, ax, r, from, to, pitch, internal }, from the kernel,
// src/kernel/features/threadfeat.js); a face lies on it when its points are r from the axis and within from - to.
// The bands ride in the body's own group, so they show, hide and pull apart with it; a body changed so the face is no
// longer there shows none.
import * as THREE from 'three';
import { COLORS } from './viewport.js';

const ROWS = 16;   // texture rows a pitch: the band, then the gap

/** The bands' picture: columns 1..W-2 the bands (rows), the edge columns clear (outside the thread's length). */
function bandTexture() {
  const W = 8, H = ROWS;
  const data = new Uint8Array(W * H * 4);
  const c = new THREE.Color(COLORS.edge);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = (y * W + x) * 4;
    const on = x > 0 && x < W - 1 && y < H * 0.42;
    data[k] = c.r * 255; data[k + 1] = c.g * 255; data[k + 2] = c.b * 255; data[k + 3] = on ? 150 : 0;
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The face's triangles as a mesh with the bands laid on (u: where along the thread, v: pitches), or null when the face is not on it. */
export function bandGeometry(d, s, n, c) {
  const pos = [], uv = [], idx = [];
  const map = new Map();
  const len = Math.max(1e-9, c.to - c.from);
  const tol = Math.max(1e-3, c.r * 0.02);
  let hits = 0, seen = 0;
  for (let k = 0; k < n; k++) {
    const v = d.indices[s + k];
    let m = map.get(v);
    if (m === undefined) {
      const p = [d.positions[v * 3], d.positions[v * 3 + 1], d.positions[v * 3 + 2]];
      const w = sub(p, c.ap);
      const along = dot(w, c.ax);
      const radial = Math.hypot(...sub(w, c.ax.map((x) => x * along)));
      const want = c.r + (c.cone ? c.cone * along : 0);
      seen++;
      if (Math.abs(radial - want) <= tol) hits++;
      m = pos.length / 3;
      map.set(v, m);
      pos.push(...p);
      uv.push((along - c.from) / len * (6 / 8) + 1 / 8, along / c.pitch);
    }
    idx.push(m);
  }
  // every point of the face on the thread's round, and some of it inside its length
  if (!seen || hits < seen) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function installThreadLook(app) {
  const vp = app.vp;
  let tex = null;
  const made = [];
  const clear = () => {
    for (const m of made.splice(0)) { m.parent?.remove(m); m.geometry.dispose(); m.material.dispose(); }
  };
  const draw = () => {
    clear();
    const doc = app.doc;
    if (!doc || !app.regen?.status) return;
    for (const f of doc.activeFeatures?.() || []) {
      if (f.suppressed) continue;
      const list = app.regen.status.get(f.id)?.result?.cosmetic;
      if (!Array.isArray(list)) continue;
      for (const c of list) {
        const b = vp.bodies.get(c.body);
        if (!b?.data?.faceRanges) continue;
        const fr = b.data.faceRanges;
        for (let fi = 0; fi * 2 < fr.length; fi++) {
          if (b.data.faceTypes && b.data.faceTypes[fi] && !/CYL|CONE/i.test(b.data.faceTypes[fi])) continue;
          const s = fr[fi * 2], n = fr[fi * 2 + 1];
          if (s < 0 || !n) continue;
          const g = bandGeometry(b.data, s, n, c);
          if (!g) continue;
          tex ||= bandTexture();
          const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, side: THREE.DoubleSide });
          const mesh = new THREE.Mesh(g, mat);
          mesh.renderOrder = 5;
          mesh.userData.noPick = true;
          mesh.userData.threadLook = { feature: f.id, body: c.body, face: fi };
          b.group.add(mesh);
          made.push(mesh);
        }
      }
    }
    vp.markSceneDirty?.();
    vp.requestRender?.();
  };
  app.on('regenerated', draw);
  app.threadLook = { draw, meshes: () => made.slice() };
}

/**
 * The thread notes of a design for its drawings: [{ feature, name, note, kind: 'thread' | 'hole' }], in timeline order
 * (a drawing's Hole / Thread note reads its words from the feature: what the Thread and the tapped Hole keep in `note`).
 */
export function threadNotes(doc) {
  const out = [];
  for (const f of doc.activeFeatures?.() || doc.features || []) {
    if (f.suppressed || typeof f.note !== 'string' || !f.note) continue;
    if (f.type === 'thread' || (f.type === 'hole' && f.tap)) out.push({ feature: f.id, name: f.name, note: f.note, kind: f.type });
  }
  return out;
}
