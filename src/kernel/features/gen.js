// (0.113.0 c117g) GENERATIVE DESIGN's outcome brought into the design (Export Outcome > To Design): the outcome's
// closed surface (triangles, inches, kept in the design as an asset) made a body. As Solid: each triangle a flat face,
// sewn shut, made a solid and its coplanar faces merged (a flat pad stays one face). As Mesh Body: where the build keeps
// mesh bodies (state.meshes, the mesh import's), the triangles go there as they are; this is the entry point the mesh
// import's Convert Mesh plugs into (it then makes the solid its own way).
import { R, volumeOf } from '../occ.js';

const oc = () => R.getOC();

/** The packed surface (base64 of Float32 positions then Uint32 indices, with their counts) -> {positions, indices}. */
export function unpackSurface(text) {
  const o = typeof text === 'string' ? JSON.parse(text) : text;
  const bin = (b64) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
  return { positions: new Float32Array(bin(o.p)), indices: new Uint32Array(bin(o.i)), name: o.name || 'Outcome' };
}

/** The triangles as a solid: flat faces sewn, made a solid, coplanar ones merged. Throws when it does not close. */
export function solidFromTriangles(positions, indices) {
  const nt = indices.length / 3;
  if (!nt) throw new Error('The outcome has no surface');
  const P = (k) => [positions[3 * k], positions[3 * k + 1], positions[3 * k + 2]];
  const faces = [];
  for (let t = 0; t < nt; t++) {
    const a = P(indices[3 * t]), b = P(indices[3 * t + 1]), c = P(indices[3 * t + 2]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    if (Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) < 1e-12) continue; // a sliver
    faces.push(R.makePolygon([a, b, c]));
  }
  let solid = R.makeSolid(faces);
  for (const f of faces) f.delete?.();
  const vol = volumeOf(solid);
  if (!(Math.abs(vol) > 1e-9)) throw new Error('The outcome\'s surface did not close into a solid');
  // one face a flat region (a pad's face, a plate's sides)
  try {
    const O = oc();
    const up = new O.ShapeUpgrade_UnifySameDomain(solid.wrapped, true, true, false);
    up.Build();
    const merged = R.cast(up.Shape());
    up.delete();
    if (Math.abs(volumeOf(merged) - vol) <= 1e-6 * Math.abs(vol)) solid = merged;
  } catch { /* kept as triangles */ }
  return solid;
}

/** The generative outcome feature: {id, name, asset text (resolved into data), as: 'solid' | 'mesh'}. */
export function genshape(ctx) {
  const f = ctx.f;
  if (!f.data) throw new Error('The outcome\'s shape is missing from the design');
  const s = unpackSurface(f.data);
  const name = f.name || s.name;
  if (f.as === 'mesh' && ctx.state.meshes instanceof Map) {
    ctx.state.meshes.set(f.id, { id: f.id, name, pos: s.positions, idx: s.indices, src: f.id, comp: undefined });
    ctx.result.created.push(f.id);
    return;
  }
  const shape = solidFromTriangles(s.positions, s.indices);
  ctx.state.setBody(f.id, { shape, kind: 'solid', meta: { generative: name }, nameHint: name });
  ctx.result.created.push(f.id);
  if (f.as === 'mesh') ctx.warnings.push('Mesh bodies are not in this build: the outcome came in as a solid');
}

export const GEN_FEATURES = { genshape };
