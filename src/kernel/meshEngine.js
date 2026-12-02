// (0.113.0 c114i) The engine's handlers for mesh bodies and the new file formats, put on top of engine.js's own:
// a mesh body measured (Measure, the AI's measure and get_body), its mass properties, Project on a mesh (where the
// sketch plane cuts it, else its outline), and the bodies tessellated for STL / OBJ / 3MF at the deviation asked.
// A handler here answers for mesh bodies and hands everything else to the one it wraps.
import { R, V, toUV, bboxUnion } from './occ.js';
import { meshStats, planeSection, silhouette, simplifyPolyline, nearestTriangle, closestOnTri } from '../io/meshops.js';
import { weldCorners } from '../io/meshfiles.js';
import { meshInfo } from './features/meshes.js';

/** A mesh body's record in a state, or null. */
export const meshOf = (st, id) => (id && st.meshes?.get(id)) || null;

/**
 * Wraps engine.js's handlers (called once, from engine.js). stateAt(i) = the state after feature i.
 */
export function addMeshHandlers(handlers, stateAt) {
  const base = { measure: handlers.measure, massProps: handlers.massProps, project: handlers.project, checkBody: handlers.checkBody, faceFrame: handlers.faceFrame, topoSigs: handlers.topoSigs };

  // a mesh body has no faces or edges of its own (get_body, a pick's name): none, with what it is
  handlers.topoSigs = function ({ index, bodyId }) {
    const rec = meshOf(stateAt(index), bodyId);
    if (!rec) return base.topoSigs.call(this, { index, bodyId });
    return { faces: [], edges: [], kind: 'mesh', meta: { mesh: meshInfo(rec) }, names: null };
  };

  handlers.massProps = function ({ index, bodyId }) {
    const rec = meshOf(stateAt(index), bodyId);
    if (!rec) return base.massProps.call(this, { index, bodyId });
    const st = meshStats(rec);
    return { volume: st.volume ?? 0, center: st.center || mid(st.bbox), area: st.area, bbox: st.bbox, mesh: meshInfo(rec) };
  };

  handlers.checkBody = function ({ index, bodyId, geom = false }) {
    const rec = meshOf(stateAt(index), bodyId);
    if (!rec) return base.checkBody.call(this, { index, bodyId, geom });
    const st = meshStats(rec);
    return { valid: st.closed, mesh: meshInfo(rec) };
  };

  handlers.faceFrame = function ({ index, bodyId, i, p = null }) {
    const rec = meshOf(stateAt(index), bodyId);
    if (!rec) return base.faceFrame.call(this, { index, bodyId, i });
    if (!p) throw new Error('A mesh body has no faces of its own: pick a plane, or Convert Mesh first');
    const t = nearestTriangle(rec, p);
    return { frame: { o: t.p, n: t.normal, ...axesOf(t.normal) }, sig: { t: 'PLANE', n: t.normal, c: t.p } };
  };

  /**
   * Measure with a mesh body in it. A mesh pick is { kind: 'mesh', body, p } (the point clicked on it), or a face /
   * body pick of a mesh body. One mesh: its area, volume when closed, size, triangles. Two picks: the distance between
   * the point picked on the mesh and the other pick.
   */
  handlers.measure = function ({ index, a, b }) {
    const st = stateAt(index);
    const asMesh = (x) => {
      if (!x) return null;
      const id = x.kind === 'mesh' ? x.body : (x.kind === 'face' || x.kind === 'body' || x.kind === 'edge') ? x.body : null;
      const rec = meshOf(st, id);
      return rec ? { rec, p: x.p || null } : null;
    };
    const ma = asMesh(a), mb = asMesh(b);
    if (!ma && !mb) return base.measure.call(this, { index, a, b });
    if (!b) {
      const s = meshStats(ma.rec);
      const out = { area: s.area, bbox: s.bbox, mesh: meshInfo(ma.rec) };
      if (s.volume !== null) { out.volume = s.volume; out.center = s.center; }
      if (ma.p) out.point = ma.p;
      return out;
    }
    // the point on each mesh: the one clicked, else the one nearest the other pick
    const pointOf = (m, other) => {
      if (m.p) return m.p;
      const s = meshStats(m.rec);
      const target = other?.p || mid(s.bbox);
      return nearestTriangle(m.rec, target).p;
    };
    if (ma && mb) {
      const p1 = pointOf(ma, mb), p2 = pointOf(mb, { p: p1 });
      return dist(p1, p2);
    }
    // a mesh and a solid's face / edge / vertex / body: from the point on the mesh to the solid
    const m = ma || mb, other = ma ? b : a;
    const p = pointOf(m, other.kind === 'point' ? other : null);
    const r = base.measure.call(this, { index, a: { kind: 'point', p }, b: other });
    const res = r && typeof r.then === 'function' ? r : Promise.resolve(r);
    return res.then((x) => {
      const out = { ...x };
      if (!ma && out.p1 && out.p2) { [out.p1, out.p2] = [out.p2, out.p1]; }
      delete out.angle;
      return out;
    });
  };

  /** Project with mesh bodies: { kind: 'mesh', body } -> where the sketch plane cuts it, else its outline, as polylines. */
  handlers.project = function ({ index, frame, refs }) {
    const st = stateAt(index - 1);
    const meshRefs = refs.filter((r) => r.kind === 'mesh');
    const rest = refs.filter((r) => r.kind !== 'mesh');
    const out = rest.length ? base.project.call(this, { index, frame, refs: rest }) : { curves: [] };
    const curves = [...out.curves];
    for (const ref of meshRefs) {
      const rec = meshOf(st, ref.body);
      if (!rec) { curves.push({ type: 'lost', key: ref.key, error: 'The mesh body is gone' }); continue; }
      curves.push(...projectMesh(rec, frame, ref.key));
    }
    return { curves };
  };

  /**
   * The bodies (solids and meshes) as meshes for STL / OBJ / 3MF: solids tessellated at `tolerance` (surface
   * deviation, inches) and `angularTolerance` (normal deviation, radians), welded so a closed solid writes a closed mesh.
   * -> [{ id, name, comp, pos, idx }]
   */
  handlers.exportMeshes = function ({ index, ids = null, tolerance = 0.002, angularTolerance = 0.1 }) {
    const st = stateAt(index);
    const out = [];
    for (const [id, rec] of st.bodies) {
      if (rec.gone || (ids && !ids.includes(id))) continue;
      const m = rec.shape.mesh({ tolerance: Math.max(1e-5, tolerance), angularTolerance: Math.max(0.005, angularTolerance) });
      const corners = new Float32Array(m.triangles.length * 3);
      for (let i = 0; i < m.triangles.length; i++) { const v = m.triangles[i] * 3; corners[i * 3] = m.vertices[v]; corners[i * 3 + 1] = m.vertices[v + 1]; corners[i * 3 + 2] = m.vertices[v + 2]; }
      const w = weldCorners(corners, rec.nameHint || id);
      out.push({ id, name: rec.nameHint || id, comp: rec.comp || null, pos: w.pos, idx: w.idx });
    }
    for (const [id, rec] of st.meshes || []) {
      if (ids && !ids.includes(id)) continue;
      out.push({ id, name: rec.name, comp: rec.comp || null, pos: new Float32Array(rec.pos), idx: new Uint32Array(rec.idx) });
    }
    if (!out.length) throw new Error('Nothing to export');
    return { result: { meshes: out }, transfer: out.flatMap((m) => [m.pos.buffer, m.idx.buffer]) };
  };

  /** Bounding box of mesh bodies (Fit, Look At). */
  handlers.meshBox = function ({ index, ids = null }) {
    const st = stateAt(index);
    let bb = null;
    for (const [id, rec] of st.meshes || []) if (!ids || ids.includes(id)) bb = bboxUnion(bb, meshStats(rec).bbox);
    return { bbox: bb };
  };
}

const mid = (b) => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
const dist = (p1, p2) => ({ distance: Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]), p1, p2, dx: Math.abs(p2[0] - p1[0]), dy: Math.abs(p2[1] - p1[1]), dz: Math.abs(p2[2] - p1[2]) });
function axesOf(n) {
  const a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const x = V.norm(V.cross(a, n));
  return { x, y: V.cross(n, x) };
}

/** A mesh in a sketch plane: where the plane cuts it, else its outline seen square to the plane, as lines (0.002" off at most). */
export function projectMesh(rec, frame, key) {
  let loops = planeSection(rec, frame.o, frame.n);
  if (!loops.length) loops = silhouette(rec, frame.n);
  const out = [];
  for (const loop of loops) {
    const uv = simplifyPolyline(loop.map((p) => toUV(frame, p)), 0.002);
    if (uv.length < 2) continue;
    // straight lines between the points (a spline through them would round a section's corners)
    for (let i = 0; i + 1 < uv.length; i++) out.push({ type: 'line', a: uv[i], b: uv[i + 1], key });
  }
  return out.length ? out : [{ type: 'lost', key, error: 'The mesh does not show in this plane' }];
}

export { closestOnTri };
