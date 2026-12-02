// Window / crossing selection of a screen region — a box (Window Selection) or a drawn outline (Freeform Selection):
// what lies wholly inside it (window) or what it touches (crossing), of the kinds the selection filters allow. With
// Select Through off (the default), only what the camera can see counts: rays through the region
// find what is in sight, and a part hidden behind another is left out.
import * as THREE from 'three';
import { liveBodies, ensureBVH, pointInSight } from './picking.js';

/** Is screen point (x, y) inside the region ({rect: {x0, y0, x1, y1}} or {poly: [[x, y], ...]})? */
export function insideRegion(reg, x, y) {
  if (reg.rect) { const r = reg.rect; return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1; }
  const P = reg.poly;
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** The region's bounding rectangle. */
export function regionBounds(reg) {
  if (reg.rect) return reg.rect;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of reg.poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}

/** The region's outline as segments. */
function outline(reg) {
  if (reg.rect) {
    const r = reg.rect;
    const c = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
    return c.map((p, i) => [p, c[(i + 1) % 4]]);
  }
  const P = reg.poly;
  return P.map((p, i) => [p, P[(i + 1) % P.length]]);
}

function cross(ax, ay, bx, by, cx, cy) { return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); }
/** Do segments ab and cd meet? */
function segsMeet(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1 = cross(cx, cy, dx, dy, ax, ay), d2 = cross(cx, cy, dx, dy, bx, by);
  const d3 = cross(ax, ay, bx, by, cx, cy), d4 = cross(ax, ay, bx, by, dx, dy);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

/** Does the screen segment a-b ({x, y} or [x, y]) cross the region's outline? */
export function crossesOutline(reg, a, b) {
  const ax = a.x ?? a[0], ay = a.y ?? a[1], bx = b.x ?? b[0], by = b.y ?? b[1];
  for (const [p, q] of outline(reg)) if (segsMeet(ax, ay, bx, by, p[0], p[1], q[0], q[1])) return true;
  return false;
}
/** Does the screen segment a-b touch the region: an end inside it, or crossing its outline? */
export function segmentTouchesRegion(reg, a, b) {
  if (insideRegion(reg, a.x ?? a[0], a.y ?? a[1]) || insideRegion(reg, b.x ?? b[0], b.y ?? b[1])) return true;
  return crossesOutline(reg, a, b);
}

/**
 * A freeform outline drawn clockwise (as seen on screen) picks like a window, counter-clockwise like a crossing.
 * Screen y grows downward, so a clockwise outline has a positive shoelace sum.
 */
export function outlineIsClockwise(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s > 0;
}

/**
 * The things in a region: items {kind: 'body', bodyId} | {kind: 'face', bodyId, i, faceType} | {kind: 'edge', bodyId, i} |
 * {kind: 'vertex', bodyId, i, p}. kinds: Set of those kinds; crossing: touching counts; through: hidden things count.
 */
export function regionSelect(vp, reg, { crossing = false, kinds, through = false, bodies = null } = {}) {
  const list = liveBodies(vp, bodies);
  if (!list.length || !kinds?.size) return [];
  for (const b of list) ensureBVH(b.mesh);
  const meshes = list.map((b) => b.mesh);
  const byMesh = new Map(list.map((b) => [b.mesh, b]));
  const bb = regionBounds(reg);
  const W = vp.width, H = vp.height;
  const cam = vp.nav.camera;

  // ---- what rays through the region meet: the first thing (in sight), or everything along them (Select Through)
  const seenBody = new Set(), seenFace = new Set();
  const area = Math.max(1, (bb.x1 - bb.x0) * (bb.y1 - bb.y0));
  const step = Math.max(3, Math.sqrt(area / 3000));
  const rc = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  for (let y = bb.y0 + step / 2; y < bb.y1; y += step) {
    for (let x = bb.x0 + step / 2; x < bb.x1; x += step) {
      if (!insideRegion(reg, x, y)) continue;
      ndc.set((x / W) * 2 - 1, -(y / H) * 2 + 1);
      rc.setFromCamera(ndc, cam);
      rc.firstHitOnly = !through;
      const hits = rc.intersectObjects(meshes, false);
      for (const hh of through ? hits : hits.slice(0, 1)) {
        const b = byMesh.get(hh.object);
        if (!b) continue;
        seenBody.add(b.id);
        seenFace.add(`${b.id}|${b.triFace[hh.faceIndex]}`);
      }
    }
  }

  const out = [];
  const v = new THREE.Vector3();
  const sight = (q) => through || pointInSight(vp, q, list);
  for (const b of list) {
    const d = b.data;
    const o = vp.bodyOffset(b.id);
    const pos = d.positions;
    const n = pos.length / 3;
    // every display vertex on screen: inside the region or not (behind the camera counts as outside)
    const sx = new Float32Array(n), sy = new Float32Array(n), inR = new Uint8Array(n);
    let allIn = n > 0, anyIn = false;
    for (let k = 0; k < n; k++) {
      v.set(pos[k * 3] + o[0], pos[k * 3 + 1] + o[1], pos[k * 3 + 2] + o[2]).project(cam);
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
      sx[k] = x; sy[k] = y;
      const ok = v.z <= 1 && v.z >= -1 && insideRegion(reg, x, y);
      inR[k] = ok ? 1 : 0;
      if (ok) anyIn = true; else allIn = false;
    }
    /** Some of these vertices (inside the region) in sight: up to 24 tried, spread over them. */
    const someInSight = (idx) => {
      const cand = idx.filter((k) => inR[k]);
      if (!cand.length) return false;
      const stride = Math.max(1, Math.floor(cand.length / 24));
      for (let j = 0; j < cand.length; j += stride) {
        const k = cand[j];
        if (pointInSight(vp, [pos[k * 3] + o[0], pos[k * 3 + 1] + o[1], pos[k * 3 + 2] + o[2]], list)) return true;
      }
      return false;
    };
    /**
     * A face in sight: points INSIDE it (its triangles' middles, and points just in from its corners that lie in the
     * region) — never its corners themselves, which it shares with the faces around it (a face round the back of a part
     * shares its outline corners with the faces in front).
     */
    const faceInSight = (s0, c) => {
      const ix = d.indices;
      const tris = Math.floor(c / 3);
      const stride = Math.max(1, Math.floor(tris / 24));
      const q = [0, 0, 0];
      const test = (x, y, z) => {
        const p = [x + o[0], y + o[1], z + o[2]];
        const sc = vp.toScreen(p);
        return sc.z <= 1 && sc.z >= -1 && insideRegion(reg, sc.x, sc.y) && pointInSight(vp, p, list);
      };
      for (let t = 0; t < tris; t += stride) {
        const i0 = ix[s0 + t * 3], i1 = ix[s0 + t * 3 + 1], i2 = ix[s0 + t * 3 + 2];
        q[0] = (pos[i0 * 3] + pos[i1 * 3] + pos[i2 * 3]) / 3;
        q[1] = (pos[i0 * 3 + 1] + pos[i1 * 3 + 1] + pos[i2 * 3 + 1]) / 3;
        q[2] = (pos[i0 * 3 + 2] + pos[i1 * 3 + 2] + pos[i2 * 3 + 2]) / 3;
        if (test(q[0], q[1], q[2])) return true;
        for (const k of [i0, i1, i2]) {
          if (!inR[k]) continue;
          const f = 0.15;
          if (test(pos[k * 3] + (q[0] - pos[k * 3]) * f, pos[k * 3 + 1] + (q[1] - pos[k * 3 + 1]) * f, pos[k * 3 + 2] + (q[2] - pos[k * 3 + 2]) * f)) return true;
        }
      }
      return false;
    };
    /** An edge polyline (shown points) touching the region. */
    const edgeTouch = (ei) => {
      const s0 = d.edgeRanges[ei * 2], c = d.edgeRanges[ei * 2 + 1];
      if (s0 < 0 || !c) return null;
      const ep = d.edgePositions;
      const pts = [];
      for (let k = s0; k < s0 + c; k++) {
        v.set(ep[k * 3] + o[0], ep[k * 3 + 1] + o[1], ep[k * 3 + 2] + o[2]).project(cam);
        pts.push({ x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, ok: v.z <= 1 && v.z >= -1, q: [ep[k * 3] + o[0], ep[k * 3 + 1] + o[1], ep[k * 3 + 2] + o[2]] });
      }
      const inside = pts.map((p) => p.ok && insideRegion(reg, p.x, p.y));
      const all = inside.every(Boolean);
      let touch = inside.some(Boolean);
      if (!touch) {
        const segs = outline(reg);
        for (let k = 0; k + 1 < pts.length && !touch; k += 2) {
          const a = pts[k], e = pts[k + 1];
          if (!a.ok || !e.ok) continue;
          for (const [p, q] of segs) if (segsMeet(a.x, a.y, e.x, e.y, p[0], p[1], q[0], q[1])) { touch = true; break; }
        }
      }
      return { all, touch, pts, inside };
    };

    if (kinds.has('body')) {
      const idx = allIn || anyIn ? [...Array(n).keys()] : [];
      let pick = false;
      if (crossing) {
        pick = seenBody.has(b.id) || (anyIn && (through || someInSight(idx)));
        if (!pick && through) {
          // a part crossing the region with no corner inside it: one of its edges crosses the outline
          for (let ei = 0; ei < d.edgeRanges.length / 2 && !pick; ei++) pick = !!edgeTouch(ei)?.touch;
        }
      } else pick = allIn && (through || seenBody.has(b.id) || someInSight(idx));
      if (pick) out.push({ kind: 'body', bodyId: b.id });
    }
    if (kinds.has('face') && (anyIn || seenBody.has(b.id))) {
      const fr = d.faceRanges, ix = d.indices;
      for (let fi = 0; fi < fr.length / 2; fi++) {
        const s0 = fr[fi * 2], c = fr[fi * 2 + 1];
        if (s0 < 0 || !c) continue;
        let all = true, any = false;
        const vs = new Set();
        for (let t = s0; t < s0 + c; t++) { const k = ix[t]; vs.add(k); if (inR[k]) any = true; else all = false; }
        const key = `${b.id}|${fi}`;
        const seen = seenFace.has(key);
        let pick;
        if (crossing) pick = seen || (any && (through || faceInSight(s0, c)));
        else pick = all && (through || seen || faceInSight(s0, c));
        if (pick) out.push({ kind: 'face', bodyId: b.id, i: fi, faceType: d.faceTypes?.[fi] });
      }
    }
    if (kinds.has('edge')) {
      for (let ei = 0; ei < d.edgeRanges.length / 2; ei++) {
        const t = edgeTouch(ei);
        if (!t) continue;
        const want = crossing ? t.touch : t.all;
        if (!want) continue;
        // in sight: a point part way along one of its pieces that lies in the region can be seen — never its ends, which
        // it shares with the edges around it (an edge round the back of a part ends on corners in sight)
        let vis = through;
        if (!vis) {
          const mids = [];
          for (let k = 0; k + 1 < t.pts.length; k += 2) {
            const a = t.pts[k], e = t.pts[k + 1];
            for (const f of [0.5, 0.25, 0.75]) {
              const q = [a.q[0] + (e.q[0] - a.q[0]) * f, a.q[1] + (e.q[1] - a.q[1]) * f, a.q[2] + (e.q[2] - a.q[2]) * f];
              const sc = vp.toScreen(q);
              mids.push({ q, inside: sc.z <= 1 && sc.z >= -1 && insideRegion(reg, sc.x, sc.y) });
            }
          }
          const cand = mids.filter((m) => m.inside);
          const tryPts = cand.length ? cand : mids;
          const stride = Math.max(1, Math.floor(tryPts.length / 12));
          for (let k = 0; k < tryPts.length && !vis; k += stride) vis = sight(tryPts[k].q);
        }
        if (vis) out.push({ kind: 'edge', bodyId: b.id, i: ei });
      }
    }
    if (kinds.has('vertex') && d.vertices) {
      const vs = d.vertices;
      for (let k = 0; k < vs.length; k += 3) {
        const q = [vs[k] + o[0], vs[k + 1] + o[1], vs[k + 2] + o[2]];
        const s = vp.toScreen(q);
        if (s.z > 1 || s.z < -1 || !insideRegion(reg, s.x, s.y)) continue;
        if (sight(q)) out.push({ kind: 'vertex', bodyId: b.id, i: k / 3, p: [vs[k], vs[k + 1], vs[k + 2]] });
      }
    }
  }
  return out;
}
