// RENDER: the render scene is a COPY of the design, as plain data (typed arrays and numbers), handed to whatever draws
// it: the in-app path tracer (its own WebGPU bundle, src/render/gpu/), a scene file for a native renderer, a test.
//
// Why a copy: the path tracer's BVH build reorders an index array in place and three-mesh-bvh's worker detaches the
// buffers it is given, while the viewport's own arrays carry picking, face ranges and highlights (built `indirect: true`
// so their triangle order never moves). Every array handed out here is the render side's own.
//
// Frames: JDcad works in inches with Z up. The render frame is metres with Y up, which is what three's environment
// maps, the tracer's physical camera (millimetre lens, metre focus) and glTF all assume. The conversion happens here,
// once, as one matrix; nothing on the render side knows about inches.
//
// Pure: no DOM, no three.js. Runs in Node tests, the app and the bench.

export const METRES_PER_INCH = 0.0254;

/** Column-major 4x4 (three.js element order) taking JDcad world (inches, Z up) to the render frame (metres, Y up). */
export function renderFrameMatrix(s = METRES_PER_INCH) {
  // x -> x, y -> -z, z -> y, all scaled
  return [s, 0, 0, 0, 0, 0, -s, 0, 0, s, 0, 0, 0, 0, 0, 1];
}

/** A JDcad point (inches, Z up) in the render frame (metres, Y up). */
export function toRenderPoint(p, s = METRES_PER_INCH) {
  return [p[0] * s, p[2] * s, -p[1] * s];
}

/** A JDcad direction in the render frame (unit length kept). */
export function toRenderDir(d) {
  return [d[0], d[2], -d[1]];
}

/** a * b, both column-major 4x4. */
export function mul4(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = v;
    }
  }
  return o;
}

/** Column-major translation. */
export function translation4(t) {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1];
}

/** Transform a point by a column-major 4x4 (affine). */
export function apply4(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

/**
 * A camera's world matrix (column-major, inches, Z up) in the render frame. The rotation is carried over as is (a
 * camera must not be scaled), only its position is scaled to metres.
 */
export function cameraMatrixToRender(e, s = METRES_PER_INCH) {
  const R = (x, y, z) => [x, z, -y];
  const c0 = R(e[0], e[1], e[2]), c1 = R(e[4], e[5], e[6]), c2 = R(e[8], e[9], e[10]);
  const t = R(e[12] * s, e[13] * s, e[14] * s);
  return [c0[0], c0[1], c0[2], 0, c1[0], c1[1], c1[2], 0, c2[0], c2[1], c2[2], 0, t[0], t[1], t[2], 1];
}

/**
 * A viewport camera as render data: {type, matrix (render frame), fov (degrees, vertical), aspect, near, far, zoom,
 * left / right / top / bottom (orthographic)}; lengths in metres.
 */
export function cameraToRender(cam, s = METRES_PER_INCH) {
  const out = {
    type: cam.type === 'orthographic' ? 'orthographic' : 'perspective',
    matrix: cameraMatrixToRender(cam.matrix, s),
    near: cam.near * s,
    far: cam.far * s,
    zoom: cam.zoom ?? 1,
  };
  if (out.type === 'perspective') { out.fov = cam.fov; out.aspect = cam.aspect; }
  else Object.assign(out, { left: cam.left * s, right: cam.right * s, top: cam.top * s, bottom: cam.bottom * s });
  return out;
}

const NUMERIC_KEYS = ['metalness', 'roughness', 'ior', 'opacity', 'clearcoat', 'clearcoatRoughness', 'anisotropy',
  'anisotropyRotation', 'transmission', 'thickness', 'emissiveIntensity', 'specularIntensity', 'sheen',
  'sheenRoughness', 'iridescence', 'iridescenceIOR'];

/** A material record with only known fields, numbers clamped to sane ranges (a bad value never reaches a shader). */
export function cleanMaterial(m = {}) {
  const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
  const out = { color: hex(m.color, '#b0b5ba'), metalness: 0, roughness: 0.5 };
  for (const k of NUMERIC_KEYS) {
    if (m[k] === undefined) continue;
    const v = Number(m[k]);
    if (!Number.isFinite(v)) continue;
    out[k] = k === 'ior' ? Math.min(3, Math.max(1, v)) : k === 'thickness' || k === 'emissiveIntensity' ? Math.max(0, v) : k === 'anisotropyRotation' ? v : Math.min(1, Math.max(0, v));
  }
  if (m.emissive) out.emissive = hex(m.emissive, '#000000');
  if (m.sheenColor) out.sheenColor = hex(m.sheenColor, '#000000');
  if (m.specularColor) out.specularColor = hex(m.specularColor, '#ffffff');
  if (m.attenuationColor) out.attenuationColor = hex(m.attenuationColor, '#ffffff');
  if (m.attenuationDistance !== undefined && Number(m.attenuationDistance) > 0) out.attenuationDistance = Number(m.attenuationDistance);
  if (m.doubleSided) out.doubleSided = true;
  // (0.113.0 c115r) a decal: its picture (the scene data's textures, by id), see-through where the picture is
  if (typeof m.map === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(m.map)) { out.map = m.map; out.transparent = true; }
  return out;
}

/** Axis-aligned box of a position array under a matrix: {min, max}. */
function boxOf(positions, m) {
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const n = positions.length / 3;
  if (!n) return null;
  // the local box first (cheap), then its 8 corners through the matrix
  const a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i * 3 + k];
      if (v < a[k]) a[k] = v;
      if (v > b[k]) b[k] = v;
    }
  }
  for (let c = 0; c < 8; c++) {
    const p = apply4(m, [c & 1 ? b[0] : a[0], c & 2 ? b[1] : a[1], c & 4 ? b[2] : a[2]]);
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  }
  return { min: lo, max: hi };
}

/**
 * The render scene as plain data.
 *
 * items: [{id, mesh: {positions, normals?, indices?, key?}, matrix? (column-major, JDcad world, inches),
 *          offset? ([dx, dy, dz] inches, e.g. an exploded view), material: {...}}]
 *   Items that share one `mesh` object (or one `mesh.key`) share one render mesh: repeated parts are stored once.
 * camera: {type, matrix (16, JDcad world), fov, aspect, near, far, zoom, left/right/top/bottom}
 *
 * Returns {version: 1, frame: 'metre-y-up', meshes: [{positions, normals, indices, triangles, vertices}],
 *          items: [{id, mesh (index), material (index), matrix (render frame)}], materials: [...], camera, bounds,
 *          stats: {items, meshes, triangles, uniqueTriangles, vertices}}.
 * Every array in the result is a fresh copy.
 */
export function buildSceneData({ items = [], camera = null, lights = [], textures = [] } = {}, { s = METRES_PER_INCH } = {}) {
  const F = renderFrameMatrix(s);
  const meshIndex = new Map(), matIndex = new Map();
  const meshes = [], materials = [], out = [];
  let triangles = 0;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const it of items) {
    const src = it.mesh;
    if (!src || !src.positions || src.positions.length < 9) continue;
    const key = src.key ?? src;
    let mi = meshIndex.get(key);
    if (mi === undefined) {
      const positions = Float32Array.from(src.positions);
      const vertices = positions.length / 3;
      let indices;
      if (src.indices && src.indices.length) indices = vertices > 65535 ? Uint32Array.from(src.indices) : Uint32Array.from(src.indices);
      else { indices = new Uint32Array(vertices); for (let i = 0; i < vertices; i++) indices[i] = i; }
      const normals = src.normals && src.normals.length === positions.length ? Float32Array.from(src.normals) : null;
      mi = meshes.length;
      // (0.113.0 c115r) a decal's picture coordinates go along
      const uvs = src.uvs && src.uvs.length === (positions.length / 3) * 2 ? Float32Array.from(src.uvs) : null;
      meshes.push({ positions, normals, indices, triangles: indices.length / 3, vertices, ...(uvs ? { uvs } : {}) });
      meshIndex.set(key, mi);
    }
    const mat = cleanMaterial(it.material);
    const mk = JSON.stringify(mat);
    let ma = matIndex.get(mk);
    if (ma === undefined) { ma = materials.length; materials.push(mat); matIndex.set(mk, ma); }
    let m = it.matrix ? it.matrix.slice() : translation4([0, 0, 0]);
    if (it.offset && (it.offset[0] || it.offset[1] || it.offset[2])) m = mul4(translation4(it.offset), m);
    const rm = mul4(F, m);
    const bx = boxOf(meshes[mi].positions, rm);
    if (bx) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], bx.min[k]); hi[k] = Math.max(hi[k], bx.max[k]); }
    out.push({ id: it.id ?? out.length, mesh: mi, material: ma, matrix: rm });
    triangles += meshes[mi].triangles;
  }
  const empty = !out.length;
  return {
    version: 1,
    frame: 'metre-y-up',
    metresPerInch: s,
    meshes,
    items: out,
    materials,
    camera: camera ? cameraToRender(camera, s) : null,
    // (0.113.0 c115r) scene lights (render frame already: lights.js lightsToRender) and decal pictures
    // ({id, width, height, data: RGBA bytes}) the materials name
    lights: lights.map((l) => ({ ...l })),
    textures: textures.filter((t) => materials.some((m) => m.map === t.id)).map((t) => ({ id: t.id, width: t.width, height: t.height, data: new Uint8Array(t.data) })),
    bounds: empty ? null : { min: lo, max: hi },
    stats: {
      items: out.length,
      meshes: meshes.length,
      triangles,
      uniqueTriangles: meshes.reduce((a, m) => a + m.triangles, 0),
      vertices: meshes.reduce((a, m) => a + m.vertices, 0),
    },
  };
}

// ---------------------------------------------------------------- scene files (the bench, a native renderer later)
// One binary file: 'JDRS', a uint32 header length, the JSON header (UTF-8), then every array 4-byte aligned. The header
// is the scene data with each typed array replaced by {array: 'f32' | 'u32', offset, length}.

const KINDS = { f32: Float32Array, u32: Uint32Array };

/** Scene data -> ArrayBuffer (.jdrs). */
export function packScene(data) {
  const blobs = [];
  let at = 0;
  const ref = (a) => {
    if (!a) return null;
    const kind = a instanceof Float32Array ? 'f32' : 'u32';
    const r = { array: kind, offset: at, length: a.length };
    blobs.push(a);
    at += a.byteLength;
    return r;
  };
  const head = { ...data, meshes: data.meshes.map((m) => ({ ...m, positions: ref(m.positions), normals: ref(m.normals), indices: ref(m.indices) })) };
  const json = new TextEncoder().encode(JSON.stringify(head));
  const pad = (n) => (4 - (n % 4)) % 4;
  const start = 8 + json.length + pad(json.length);
  const buf = new ArrayBuffer(start + at);
  const u8 = new Uint8Array(buf);
  u8.set([0x4a, 0x44, 0x52, 0x53], 0);   // 'JDRS'
  new DataView(buf).setUint32(4, json.length, true);
  u8.set(json, 8);
  let o = start;
  for (const a of blobs) { u8.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o); o += a.byteLength; }
  return buf;
}

/** ArrayBuffer (.jdrs) -> scene data (arrays are views into the buffer). */
export function unpackScene(buf) {
  const u8 = new Uint8Array(buf);
  if (u8[0] !== 0x4a || u8[1] !== 0x44 || u8[2] !== 0x52 || u8[3] !== 0x53) throw new Error('Not an AlmostCAD render scene file');
  const len = new DataView(buf).getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + len)));
  const start = 8 + len + ((4 - (len % 4)) % 4);
  const view = (r) => (r ? new KINDS[r.array](buf, start + r.offset, r.length) : null);
  head.meshes = head.meshes.map((m) => ({ ...m, positions: view(m.positions), normals: view(m.normals), indices: view(m.indices) }));
  return head;
}
