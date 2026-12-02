// Screen-space picking of bodies, faces, edges, vertices and construction geometry.
import * as THREE from 'three';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

// Rays test a bounding-volume tree of each body (built the first time a body is picked, kept with its display), not
// every triangle: hovering stays instant on big designs. `indirect`: the tree leaves the mesh's own triangle order
// alone (face ranges, highlights and the triangle -> face table read it).
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;
/** Build a body mesh's ray tree when it has none yet. */
export function ensureBVH(mesh) {
  const g = mesh?.geometry;
  if (g && !g.boundsTree && g.index && g.index.count >= 3) g.computeBoundsTree({ indirect: true });
}

const EDGE_PX = 6;
const VERT_PX = 8;

/**
 * pick(vp, x, y, filter) -> {kind, bodyId, i, p:[x,y,z], dist} | {kind:'plane'|'axis'|'point', ref, ...} | null
 * filter: Set of allowed kinds: 'vertex','edge','face','body','plane','axis','point'
 * Bodies are hit where they are shown (pulled apart in an exploded view, vp.bodyOffset); `p` is in model coordinates.
 */
export function pick(vp, x, y, filter, bodies = null) {
  const want = (k) => !filter || filter.has(k);
  // `bodies`: pick among these displays instead of the model's (Move/Copy's Set Pivot picks the moved preview)
  const list = bodies ? [...bodies] : [...vp.bodies.values()];
  const rc = vp.raycaster(x, y);
  // construction geometry first if allowed (planes/axes are thin and on top)
  let cHit = null;
  if (want('plane') || want('axis') || want('point')) {
    const objs = [];
    vp.groups.construct.traverse((o) => { if ((o.isMesh || o.isLine || o.isLineSegments || o.isLineSegments2) && o.visible && o.userData.pick) objs.push(o); });
    rc.params.Line.threshold = vp.nav.worldPerPixel(vp.nav.target) * 5;
    const hits = rc.intersectObjects(objs, false).filter((h) => want(h.object.userData.pick.kind) && isVisible(h.object));
    if (hits.length) cHit = { ...hits[0].object.userData.pick, p: hits[0].point.toArray(), distance: hits[0].distance };
  }

  // bodies hidden only while a command previews its result stay pickable (Fillet / Chamfer / Shell keep picking)
  const live = (b) => b.group.visible || b.previewHidden;
  const meshes = [];
  for (const b of list) if (live(b)) { ensureBVH(b.mesh); meshes.push(b.mesh); }
  rc.firstHitOnly = true;
  const hits = rc.intersectObjects(meshes, false);
  rc.firstHitOnly = false;
  const hit = hits[0] || null;
  const hitDist = hit ? hit.distance : Infinity;
  const camPos = rc.ray.origin;
  const occluded = (p) => {
    if (!hit) return false;
    const d = rc.ray.direction.clone().dot(new THREE.Vector3(p[0] - camPos.x, p[1] - camPos.y, p[2] - camPos.z));
    return d > hitDist + Math.max(0.002, hitDist * 0.002);
  };

  // vertices / edges in screen space
  let best = null;
  if (want('vertex') || want('edge')) {
    for (const b of list) {
      if (!live(b)) continue;
      const d = b.data;
      // o: where the body is shown from where it sits (exploded view); screen tests use shown points, results model ones
      const o = vp.bodyOffset(b.id);
      const shown = (v) => [v[0] + o[0], v[1] + o[1], v[2] + o[2]];
      if (!nearBox(vp, b.mesh.geometry.boundingBox, x, y, 20, o)) continue;
      if (want('vertex')) {
        const vs = d.vertices;
        for (let k = 0; k < vs.length; k += 3) {
          const p = [vs[k], vs[k + 1], vs[k + 2]];
          const q = shown(p);
          const s = vp.toScreen(q);
          const dd = Math.hypot(s.x - x, s.y - y);
          if (dd < VERT_PX && (!best || best.kind !== 'vertex' || dd < best.px) && !occluded(q)) {
            best = { kind: 'vertex', bodyId: b.id, i: k / 3, p, px: dd };
          }
        }
      }
      if (want('edge') && (!best || best.kind !== 'vertex')) {
        const ep = d.edgePositions, er = d.edgeRanges;
        for (let ei = 0; ei < er.length / 2; ei++) {
          const s0 = er[ei * 2], c = er[ei * 2 + 1];
          if (s0 < 0) continue;
          for (let k = s0; k < s0 + c; k += 2) {
            const a = shown([ep[k * 3], ep[k * 3 + 1], ep[k * 3 + 2]]), bb = shown([ep[k * 3 + 3], ep[k * 3 + 4], ep[k * 3 + 5]]);
            const sa = vp.toScreen(a), sb = vp.toScreen(bb);
            const r = segDist(x, y, sa, sb);
            if (r.d < EDGE_PX && (!best || (best.kind === 'edge' && r.d < best.px))) {
              // the 3D point under the cursor: closest approach of the pick ray to the segment
              // (screen-space interpolation is wrong under perspective for long edges)
              const q = rayClosestOnSegment(rc.ray, a, bb);
              if (occluded(q)) continue;
              best = { kind: 'edge', bodyId: b.id, i: ei, p: [q[0] - o[0], q[1] - o[1], q[2] - o[2]], px: r.d };
            }
          }
        }
      }
    }
  }
  if (best) return best;
  if (cHit && (!hit || cHit.distance <= hitDist + 1e-6)) return cHit;
  if (hit && (want('face') || want('body'))) {
    const b = list.find((x) => x.mesh === hit.object) || vp.bodies.get(hit.object.userData.bodyId);
    const fi = b.triFace[hit.faceIndex];
    const o = vp.bodyOffset(b.id);
    const p = [hit.point.x - o[0], hit.point.y - o[1], hit.point.z - o[2]];
    if (want('face') && fi >= 0) return { kind: 'face', bodyId: b.id, i: fi, p, faceType: b.data.faceTypes?.[fi] };
    if (want('body')) return { kind: 'body', bodyId: b.id, p };
  }
  if (cHit) return cHit;
  return null;
}

/** Point on segment [a, b] closest to a ray (origin, direction). */
function rayClosestOnSegment(ray, a, b) {
  const o = ray.origin, d = ray.direction;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const w = [a[0] - o.x, a[1] - o.y, a[2] - o.z];
  const uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
  const ud = u[0] * d.x + u[1] * d.y + u[2] * d.z;
  const dd = d.x * d.x + d.y * d.y + d.z * d.z;
  const uw = u[0] * w[0] + u[1] * w[1] + u[2] * w[2];
  const dw = d.x * w[0] + d.y * w[1] + d.z * w[2];
  const den = uu * dd - ud * ud;
  let t = den > 1e-18 ? (ud * dw - dd * uw) / den : 0;
  t = Math.max(0, Math.min(1, t));
  return [a[0] + u[0] * t, a[1] + u[1] * t, a[2] + u[2] * t];
}

function isVisible(o) {
  let n = o;
  while (n) { if (!n.visible) return false; n = n.parent; }
  return true;
}

/** Is (x, y) within `pad` pixels of the box's screen footprint (the box shown moved by `o`)? */
function nearBox(vp, box, x, y, pad, o = [0, 0, 0]) {
  if (!box) return true;
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (let i = 0; i < 8; i++) {
    const p = [(i & 1 ? box.max.x : box.min.x) + o[0], (i & 2 ? box.max.y : box.min.y) + o[1], (i & 4 ? box.max.z : box.min.z) + o[2]];
    const s = vp.toScreen(p);
    if (s.z > 1) return true; // behind camera: be conservative
    minx = Math.min(minx, s.x); maxx = Math.max(maxx, s.x); miny = Math.min(miny, s.y); maxy = Math.max(maxy, s.y);
  }
  return x >= minx - pad && x <= maxx + pad && y >= miny - pad && y <= maxy + pad;
}

export function segDist(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  let t = L > 0 ? ((x - a.x) * dx + (y - a.y) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(a.x + dx * t - x, a.y + dy * t - y), t };
}

/** The displays a ray can hit: shown bodies (and ones a command's preview stands in for). */
export function liveBodies(vp, bodies = null) {
  return (bodies ? [...bodies] : [...vp.bodies.values()]).filter((b) => b.mesh && (b.group.visible || b.previewHidden));
}

/**
 * Everything under the cursor front to back (Select Other's Depth list): [{bodyId, i (face), p (model), distance}],
 * one entry per face a ray through (x, y) passes, hidden ones behind included.
 */
export function pickAll(vp, x, y, bodies = null) {
  const list = liveBodies(vp, bodies);
  const rc = vp.raycaster(x, y);
  for (const b of list) ensureBVH(b.mesh);
  const hits = rc.intersectObjects(list.map((b) => b.mesh), false);
  const out = [], seen = new Set();
  for (const hh of hits) {
    const b = list.find((s) => s.mesh === hh.object);
    if (!b) continue;
    const i = b.triFace[hh.faceIndex];
    const key = `${b.id}|${i}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const o = vp.bodyOffset(b.id);
    out.push({ bodyId: b.id, i, p: [hh.point.x - o[0], hh.point.y - o[1], hh.point.z - o[2]], distance: hh.distance, faceType: b.data.faceTypes?.[i] });
  }
  return out;
}

/** The first body face a ray through screen (x, y) meets: {bodyId, i, distance} or null. */
export function firstHit(vp, x, y, list) {
  const rc = vp.raycaster(x, y);
  rc.firstHitOnly = true;
  const hits = rc.intersectObjects(list.map((b) => b.mesh), false);
  const hh = hits[0];
  if (!hh) return null;
  const b = list.find((s) => s.mesh === hh.object);
  return b ? { bodyId: b.id, i: b.triFace[hh.faceIndex], distance: hh.distance } : null;
}

/** Is a shown point (model coordinates + its body's offset) in sight from the camera (nothing in front of it)? */
export function pointInSight(vp, q, list) {
  const s = vp.toScreen(q);
  if (s.z > 1 || s.z < -1) return false;
  const rc = vp.raycaster(s.x, s.y);
  rc.firstHitOnly = true;
  const hits = rc.intersectObjects(list.map((b) => b.mesh), false);
  if (!hits.length) return true;
  const o = rc.ray.origin, d = rc.ray.direction;
  const along = (q[0] - o.x) * d.x + (q[1] - o.y) * d.y + (q[2] - o.z) * d.z;
  // a point on the surface meets its own face (rounding only); anything else in front of it hides it, even the near
  // wall of a thin part (a 26 ga sheet is 0.018"): the allowance stays well under that at any distance
  return hits[0].distance >= along - Math.max(5e-4, along * 1e-6);
}
