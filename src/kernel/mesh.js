// Display data for a body: triangle mesh with per-face ranges, edge polylines with per-edge ranges,
// and vertex points. Returned as typed arrays so they can be transferred to the main thread.
import { bboxOf, bboxDiag, OC } from './occ.js';

export function meshBody(shape, quality = 1) {
  const bb = bboxOf(shape);
  const diag = Math.max(bboxDiag(bb), 1e-3);
  const tolerance = Math.max(diag * 0.0004 / quality, 0.0005);
  const angularTolerance = 0.22 / quality;
  const m = shape.mesh({ tolerance, angularTolerance });
  const faces = shape.faces;
  const faceIndexByHash = new Map();
  faces.forEach((f, i) => { if (!faceIndexByHash.has(f.hashCode)) faceIndexByHash.set(f.hashCode, i); });
  // per-face [start, count] in index units, ordered by face index
  const faceRanges = new Int32Array(faces.length * 2).fill(-1);
  m.faceGroups.forEach((g, k) => {
    let fi = faceIndexByHash.get(g.faceId);
    if (fi === undefined) fi = k < faces.length ? k : -1;
    if (fi >= 0) { faceRanges[fi * 2] = g.start; faceRanges[fi * 2 + 1] = g.count; }
  });
  const faceTypes = faces.map((f) => { try { return f.geomType; } catch { return 'OTHER'; } });
  // seam edges (where a periodic face closes on itself, e.g. a cylinder's side) are not shown
  const seams = new Set();
  for (const f of faces) {
    try {
      for (const ed of f.edges) {
        try { if (OC.BRep_Tool.IsClosed(ed.wrapped, f.wrapped)) seams.add(ed.hashCode); } catch { /* ignore */ }
        ed.delete?.();
      }
    } catch { /* ignore */ }
  }
  for (const f of faces) f.delete?.();

  const e = shape.meshEdges({ tolerance, angularTolerance });
  const edges = shape.edges;
  const edgeIndexByHash = new Map();
  edges.forEach((ed, i) => { if (!edgeIndexByHash.has(ed.hashCode)) edgeIndexByHash.set(ed.hashCode, i); });
  const edgeRanges = new Int32Array(edges.length * 2).fill(-1);
  // copy only displayable (non-seam) edge segments; ranges are in point units
  const src = e.lines;
  const kept = [];
  let nPts = 0;
  e.edgeGroups.forEach((g, k) => {
    if (seams.has(g.edgeId)) return;
    let ei = edgeIndexByHash.get(g.edgeId);
    if (ei === undefined) ei = k < edges.length ? k : -1;
    if (ei < 0) return;
    edgeRanges[ei * 2] = nPts; edgeRanges[ei * 2 + 1] = g.count;
    for (let i = g.start * 3; i < (g.start + g.count) * 3; i++) kept.push(src[i]);
    nPts += g.count;
  });
  // vertices: unique edge endpoints
  const vset = new Map();
  const vlist = [];
  const key = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`;
  for (const ed of edges) {
    try {
      if (ed.isClosed || seams.has(ed.hashCode)) { ed.delete?.(); continue; }
      for (const p of [ed.startPoint, ed.endPoint]) {
        const a = [p.x, p.y, p.z];
        p.delete?.();
        const k = key(a);
        if (!vset.has(k)) { vset.set(k, vlist.length / 3); vlist.push(...a); }
      }
    } catch { /* skip */ }
    ed.delete?.();
  }
  return {
    positions: new Float32Array(m.vertices),
    normals: new Float32Array(m.normals),
    indices: new Uint32Array(m.triangles),
    faceRanges,
    faceTypes,
    edgePositions: new Float32Array(kept),
    edgeRanges,
    vertices: new Float32Array(vlist),
    bbox: bb,
  };
}

/** Transferable buffers of a display object. */
export function transferables(d) {
  return [d.positions.buffer, d.normals.buffer, d.indices.buffer, d.faceRanges.buffer, d.edgePositions.buffer, d.edgeRanges.buffer, d.vertices.buffer];
}
