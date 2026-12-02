// (0.113.0 c114i) Mesh bodies in the geometry engine: Insert Mesh (STL, OBJ, 3MF kept in the design) and Convert Mesh
// (a closed mesh made a solid, one flat face per flat region). A mesh body is not an OpenCascade shape: it lives in the
// state's own map (state.meshes: id -> { id, name, comp, pos, idx, src }) beside the bodies, so nothing that works on
// solids ever meets one. The engine draws them with the bodies (meshDisplay), measures them, cuts them for Project,
// moves and deletes them (moveMeshes, removeMeshes) and writes them to mesh files (exportMeshes).
import { R } from '../occ.js';
import { unpackMeshes } from '../../io/meshfiles.js';
import { transformMesh, scaleMatrix, meshStats, closeHoles, planarRegions, regionFaces, meshBox } from '../../io/meshops.js';
import { unitScale, isUnit } from '../../io/formats.js';

/** The most faces Convert Mesh builds in one go (a scan of a million triangles would take minutes and gigabytes). */
export const MAX_CONVERT_FACES = 20000;

// a design's mesh read once (decoding a big file again at every rebuild is seconds)
const DECODED = new Map();
function decoded(f) {
  const key = f.akey || null;
  if (key && DECODED.has(key)) return DECODED.get(key);
  const d = unpackMeshes(f.data);
  if (key) {
    DECODED.set(key, d);
    if (DECODED.size > 8) DECODED.delete(DECODED.keys().next().value);
  }
  return d;
}

/** The scale a mesh file's numbers are read at: the unit picked, else the file's own, else millimeters. */
export function meshScale(f, fileUnit) {
  const u = f.units && f.units !== 'file' && isUnit(f.units) ? f.units : (fileUnit && isUnit(fileUnit) ? fileUnit : 'mm');
  return { unit: u, s: unitScale(u) };
}

// Y up (the way many modelling programs write OBJ and some STL): turned so the file's Y points up (+Z)
const Y_UP = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1];

/** Insert Mesh: each object of the file a mesh body, in the units asked, Y up turned to Z up, centered when asked. */
export function insertMesh(ctx) {
  const f = ctx.f;
  if (!f.data) throw new Error('The mesh file of this insert is missing from the design');
  const file = decoded(f);
  const { s } = meshScale(f, file.unit);
  let objects = file.objects.map((m) => transformMesh(m, scaleMatrix(s)));
  if (f.up === 'y') objects = objects.map((m) => transformMesh(m, Y_UP));
  if (f.center) {
    // the meshes together, the middle of their footprint on the origin and their bottom on the ground (XY)
    let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const m of objects) { const b = meshBox(m); min = min.map((v, i) => Math.min(v, b.min[i])); max = max.map((v, i) => Math.max(v, b.max[i])); }
    const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2], 1];
    objects = objects.map((m) => transformMesh(m, T));
  }
  const off = [f.x || 0, f.y || 0, f.z || 0];
  if (off.some((v) => v)) objects = objects.map((m) => transformMesh(m, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, off[0], off[1], off[2], 1]));
  const base = f.fileName || f.name || 'Mesh';
  objects.forEach((m, k) => {
    const id = k === 0 ? f.id : `${f.id}~${k}`;
    const name = objects.length > 1 ? (m.name && m.name !== base ? m.name : `${base} (${k + 1})`) : (f.bodyName || base);
    ctx.state.meshes.set(id, { id, name, pos: m.pos, idx: m.idx, src: f.id, comp: undefined });
    ctx.result.created.push(id);
  });
  // (closed or open does not change with the unit or the place: asked of the file's own meshes, once)
  const open = file.objects.filter((m) => !meshInfo(m).closed).length;
  if (open) ctx.warnings.push(`${open === objects.length && objects.length === 1 ? 'The mesh is' : `${open} of the ${objects.length} meshes are`} open (holes or loose edges): Convert Mesh closes small holes, or fix the file`);
}

/**
 * Convert Mesh: each picked closed mesh a solid of flat faces (a face per flat region, a triangle where it curves). An
 * open mesh is refused unless Close Small Holes closes every hole it has. Keep Mesh leaves the mesh body there too.
 */
export function convertMesh(ctx) {
  const f = ctx.f;
  const ids = (f.bodies || []).filter((id) => ctx.state.meshes.has(id));
  if (!(f.bodies || []).length) throw new Error('Select a mesh body to convert');
  if (!ids.length) throw new Error('The mesh bodies this convert takes are gone');
  ids.forEach((id, k) => {
    const rec = ctx.state.meshes.get(id);
    let m = rec;
    let st = meshStats(m);
    if (st.nonManifold) throw new Error(`${rec.name} has ${st.nonManifold} edge${st.nonManifold > 1 ? 's' : ''} shared by more than two triangles: it cannot be one solid. Fix it in the program that made it`);
    if (!st.closed && f.close) {
      const r = closeHoles(m, Math.max(3, Math.round(f.maxHole || 24)));
      m = r.mesh;
      st = meshStats(m);
      if (!st.closed) throw new Error(`${rec.name} is open: ${r.left} hole${r.left > 1 ? 's are' : ' is'} bigger than ${Math.round(f.maxHole || 24)} edges (Close Small Holes closed ${r.filled}). Raise Largest Hole, or fix the file`);
    } else if (!st.closed) {
      throw new Error(`${rec.name} is open (${st.holes} hole${st.holes > 1 ? 's' : ''}): only a closed mesh makes a solid. Turn on Close Small Holes, or fix the file`);
    }
    const regs = planarRegions(m, { angTol: (f.flatAngle ?? 0.5) * Math.PI / 180, distTol: Math.max(1e-6, 1e-6 * diag(st.bbox)) });
    const faces = regionFaces(m, regs);
    if (faces.length > MAX_CONVERT_FACES) throw new Error(`${rec.name} would make ${faces.length} faces (the most is ${MAX_CONVERT_FACES}): convert a coarser mesh`);
    const shape = facetedSolid(m, faces, st.inverted);
    const out = k === 0 ? f.id : `${f.id}~${k}`;
    ctx.state.setBody(out, { shape, kind: 'solid', meta: { fromMesh: rec.name, fromMeshId: id }, nameHint: rec.name, comp: rec.comp });
    ctx.result.created.push(out);
    if (!f.keep) { ctx.state.meshes.delete(id); ctx.result.removed.push(id); }
  });
}

const diag = (b) => Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);

/** A solid from the faces of a closed mesh: edges shared between faces (no sewing), checked by the kernel. */
export function facetedSolid(m, faces, inverted = false) {
  const oc = R.getOC();
  const verts = new Map();
  const vertex = (v) => {
    let x = verts.get(v);
    if (!x) {
      const mk = new oc.BRepBuilderAPI_MakeVertex(new oc.gp_Pnt(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]));
      x = mk.Vertex();
      mk.delete?.();
      verts.set(v, x);
    }
    return x;
  };
  const edges = new Map();
  const edge = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    let e = edges.get(key);
    if (!e) {
      const mk = new oc.BRepBuilderAPI_MakeEdge(vertex(a), vertex(b));
      if (!mk.IsDone()) throw new Error('Convert Mesh: an edge of no length (two corners on one point)');
      e = { edge: mk.Edge(), a };
      mk.delete?.();
      edges.set(key, e);
    }
    return e.a === a ? e.edge : oc.TopoDS.Edge(e.edge.Reversed());
  };
  const builder = new oc.TopoDS_Builder();
  const shell = new oc.TopoDS_Shell();
  builder.MakeShell(shell);
  for (const face of faces) {
    const loops = inverted ? face.loops.map((l) => l.slice().reverse()) : face.loops;
    const n = inverted ? face.normal.map((x) => -x) : face.normal;
    const wires = loops.map((loop) => {
      const mw = new oc.BRepBuilderAPI_MakeWire();
      for (let i = 0; i < loop.length; i++) mw.Add(edge(loop[i], loop[(i + 1) % loop.length]));
      if (!mw.IsDone()) throw new Error('Convert Mesh: a face whose edges do not close');
      const w = mw.Wire();
      mw.delete?.();
      return w;
    });
    const p0 = loops[0][0] * 3;
    const pln = new oc.gp_Pln(new oc.gp_Pnt(m.pos[p0], m.pos[p0 + 1], m.pos[p0 + 2]), new oc.gp_Dir(n[0], n[1], n[2]));
    const mf = new oc.BRepBuilderAPI_MakeFace(pln, wires[0], true);
    for (const w of wires.slice(1)) mf.Add(w);
    if (!mf.IsDone()) throw new Error('Convert Mesh: a flat face could not be made');
    builder.Add(shell, mf.Face());
    mf.delete?.();
  }
  const solid = new oc.TopoDS_Solid();
  builder.MakeSolid(solid);
  builder.Add(solid, shell);
  return R.cast(solid);
}

// ------------------------------------------------------------------ what the engine asks of a mesh body
/** The display of a mesh body: flat shaded (each triangle its own corners), one face, no edges. */
export function meshDisplay(rec) {
  const n = rec.idx.length / 3;
  const positions = new Float32Array(n * 9);
  const normals = new Float32Array(n * 9);
  const p = rec.pos, ix = rec.idx;
  for (let t = 0; t < n; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    let o = t * 9;
    for (const q of [a, b, c]) {
      positions[o] = p[q]; positions[o + 1] = p[q + 1]; positions[o + 2] = p[q + 2];
      normals[o] = nx; normals[o + 1] = ny; normals[o + 2] = nz;
      o += 3;
    }
  }
  const indices = new Uint32Array(n * 3);
  // (c120m) a mesh with face groups shows each group as a face of its own (hover and picks light the group)
  let faceRanges = new Int32Array([0, indices.length]), faceTypes = ['MESH'];
  if (rec.groups && rec.groups.length === n) {
    const order = Array.from({ length: n }, (_, t) => t).sort((a, b) => rec.groups[a] - rec.groups[b] || a - b);
    const ranges = [];
    order.forEach((t, k) => {
      for (let j = 0; j < 3; j++) indices[k * 3 + j] = t * 3 + j;
      const g = rec.groups[t];
      if (!ranges.length || ranges[ranges.length - 1].g !== g) ranges.push({ g, start: k * 3, count: 0 });
      ranges[ranges.length - 1].count += 3;
    });
    faceRanges = new Int32Array(ranges.flatMap((r) => [r.start, r.count]));
    faceTypes = ranges.map(() => 'MESH');
  } else for (let i = 0; i < indices.length; i++) indices[i] = i;
  return {
    positions, normals, indices, faceRanges, faceTypes,
    edgePositions: new Float32Array(0), edgeRanges: new Int32Array(0), vertices: new Float32Array(0), bbox: meshBox(rec),
  };
}

/** What the browser, Measure and the AI tools say of a mesh body (worked out once per mesh: every display lists it). */
const INFO = new WeakMap();
export function meshInfo(rec) {
  let info = INFO.get(rec.idx);
  if (!info) {
    const st = meshStats(rec);
    // (0.118.0) inside_out: a closed mesh whose triangles all face in (Reverse Normal, mesh.reverse, turns them round)
    info = { triangles: st.triangles, vertices: st.vertices, closed: st.closed, holes: st.holes, nonManifold: st.nonManifold, inside_out: !!st.inverted };
    INFO.set(rec.idx, info);
  }
  return { ...info };
}

/** Move/Copy of mesh bodies (and of the meshes in moved components): the same matrix as the solids'. */
export function moveMeshes(ctx, ids, m, { copy = false, compCopy = null } = {}) {
  for (const id of ids) {
    const rec = ctx.state.meshes.get(id);
    if (!rec) continue;
    const moved = transformMesh(rec, m);
    if (copy) {
      const cid = `${ctx.f.id}:${id}`;
      ctx.state.meshes.set(cid, { ...rec, ...moved, id: cid, name: `${rec.name} (1)`, comp: compCopy && rec.comp && compCopy.has(rec.comp) ? compCopy.get(rec.comp) : rec.comp });
      ctx.result.created.push(cid);
    } else {
      ctx.state.meshes.set(id, { ...rec, ...moved });
      ctx.result.modified.push(id);
    }
  }
}

/** Delete of mesh bodies, and of the meshes in deleted components. */
export function removeMeshes(ctx, ids, comps = null) {
  for (const id of ids || []) if (ctx.state.meshes.has(id)) { ctx.state.meshes.delete(id); ctx.result.removed.push(id); }
  if (comps) for (const [id, rec] of [...ctx.state.meshes]) if (rec.comp && comps.has(rec.comp)) { ctx.state.meshes.delete(id); ctx.result.removed.push(id); }
}

export const MESH_FEATURES = { mesh: insertMesh, meshsolid: convertMesh };
