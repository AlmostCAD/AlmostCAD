// Rigid transforms of bodies (Move, Machine Axis): 4x4 matrices (column-major, like three.js) and the display
// shortcut that goes with them. A body that was only moved keeps a link to the shape it was moved from
// (`rec.xform = {base, m, shape}`), so its display mesh is the base mesh transformed — no new tessellation. That is
// what makes jogging a machine axis live. The link is valid only while `rec.xform.shape === rec.shape`: any feature
// that changes the body gives it a new shape and the link no longer applies.

export const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** a * b (apply b first, then a). */
export function mulMat(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

export function translation(t) {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1];
}

/** Rotation by `deg` degrees about the axis through o along d (right hand). */
export function rotation(o, d, deg) {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  const x = d[0] / l, y = d[1] / l, z = d[2] / l;
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  // rotation part (rows r, columns c stored column-major)
  const r00 = t * x * x + c, r01 = t * x * y - s * z, r02 = t * x * z + s * y;
  const r10 = t * x * y + s * z, r11 = t * y * y + c, r12 = t * y * z - s * x;
  const r20 = t * x * z - s * y, r21 = t * y * z + s * x, r22 = t * z * z + c;
  // p' = R (p - o) + o
  const tx = o[0] - (r00 * o[0] + r01 * o[1] + r02 * o[2]);
  const ty = o[1] - (r10 * o[0] + r11 * o[1] + r12 * o[2]);
  const tz = o[2] - (r20 * o[0] + r21 * o[1] + r22 * o[2]);
  return [r00, r10, r20, 0, r01, r11, r21, 0, r02, r12, r22, 0, tx, ty, tz, 1];
}

export function applyPoint(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

/**
 * The transform link for a body record moved by matrix m into shape `shape`: chains onto the record's own link when
 * that is still valid, so a carriage riding on a gantry still reuses the mesh it was first made with.
 */
export function chainXform(rec, m, shape) {
  const prev = rec.xform && rec.xform.shape === rec.shape ? rec.xform : null;
  return prev ? { base: prev.base, m: mulMat(m, prev.m), shape } : { base: rec.shape, m: m.slice(), shape };
}

/**
 * A body's pose: where its component moves and machine axes have put it, as against how it was modelled. Chains like
 * chainXform, but only those moves add to it, so `base` is the part as made (what its own shop drawing shows) for as
 * long as nothing else has changed the shape since (pose.shape === the record's shape).
 */
export function chainPose(rec, m, shape) {
  const prev = rec.pose && rec.pose.shape === rec.shape ? rec.pose : null;
  return prev ? { base: prev.base, m: mulMat(m, prev.m), shape } : { base: rec.shape, m: m.slice(), shape };
}

/** The shape a body was posed from (its pose undone), or its own shape when it was never posed. */
export const unposed = (rec) => (rec.pose && rec.pose.shape === rec.shape && rec.pose.base ? rec.pose.base : rec.shape);

function xformPoints(src, m) {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i], y = src[i + 1], z = src[i + 2];
    out[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  return out;
}

function xformNormals(src, m) {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i], y = src[i + 1], z = src[i + 2];
    out[i] = m[0] * x + m[4] * y + m[8] * z;
    out[i + 1] = m[1] * x + m[5] * y + m[9] * z;
    out[i + 2] = m[2] * x + m[6] * y + m[10] * z;
  }
  return out;
}

/** A display mesh (mesh.js meshBody layout) moved by m; every array is a fresh copy (safe to transfer). */
export function transformMesh(d, m) {
  const positions = xformPoints(d.positions, m);
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  if (!positions.length) { min = [0, 0, 0]; max = [0, 0, 0]; }
  return {
    positions,
    normals: xformNormals(d.normals, m),
    indices: d.indices.slice(),
    faceRanges: d.faceRanges.slice(),
    faceTypes: d.faceTypes.slice(),
    edgePositions: xformPoints(d.edgePositions, m),
    edgeRanges: d.edgeRanges.slice(),
    vertices: xformPoints(d.vertices, m),
    bbox: { min, max },
  };
}

/** A copy of a display mesh that stays in the worker (the original's buffers get transferred away). */
export function copyMesh(d) {
  return {
    positions: d.positions.slice(), normals: d.normals.slice(), indices: d.indices.slice(), faceRanges: d.faceRanges.slice(),
    faceTypes: d.faceTypes.slice(), edgePositions: d.edgePositions.slice(), edgeRanges: d.edgeRanges.slice(),
    vertices: d.vertices.slice(), bbox: d.bbox,
  };
}

// ------------------------------------------------------------------ Move/Copy: pivot frames, free moves, inverses
// Pure math shared by the Move/Copy dialog (its handle and fields), the feature resolver and the worker.

/** True when m moves nothing (within tol). */
export function isIdentity(m, tol = 1e-12) {
  for (let i = 0; i < 16; i++) if (Math.abs(m[i] - IDENTITY[i]) > tol) return false;
  return true;
}

/** The inverse of a rigid transform (rotation + translation): R^T and -R^T t. */
export function invertRigid(m) {
  const r = [m[0], m[1], m[2], 0, m[4], m[5], m[6], 0, m[8], m[9], m[10], 0];
  const t = [m[12], m[13], m[14]];
  // transpose the rotation part (column-major)
  const out = [r[0], r[4], r[8], 0, r[1], r[5], r[9], 0, r[2], r[6], r[10], 0, 0, 0, 0, 1];
  out[12] = -(out[0] * t[0] + out[4] * t[1] + out[8] * t[2]);
  out[13] = -(out[1] * t[0] + out[5] * t[1] + out[9] * t[2]);
  out[14] = -(out[2] * t[0] + out[6] * t[1] + out[10] * t[2]);
  return out;
}

/** m applied to a direction (no translation). */
export function applyDir(m, d) {
  return [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]];
}

const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The world pivot frame (Move/Copy's Set Pivot): {o, x, y, z} made square and unit length (z wins, then x). */
export const WORLD_PIVOT = Object.freeze({ o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
export function squarePivot(p) {
  if (!p) return { ...WORLD_PIVOT };
  const z = unit(p.z || [0, 0, 1]);
  let x = p.x || [1, 0, 0];
  x = [x[0] - z[0] * dot(x, z), x[1] - z[1] * dot(x, z), x[2] - z[2] * dot(x, z)];
  if (Math.hypot(x[0], x[1], x[2]) < 1e-9) x = Math.abs(z[0]) < 0.9 ? cross([0, 1, 0], z) : cross(z, [0, 0, 1]);
  x = unit(x);
  return { o: (p.o || [0, 0, 0]).slice(0, 3), x, y: cross(z, x), z };
}

/**
 * Free Move: turn about the pivot's X, then Y, then Z axis (degrees, right hand, axes through the pivot point), then
 * move by d along the pivot's X / Y / Z. Returns the 4x4 (column-major).
 */
export function freeMoveMatrix(pivot, d = [0, 0, 0], a = [0, 0, 0]) {
  const P = squarePivot(pivot);
  let m = IDENTITY;
  if (a[0]) m = mulMat(rotation(P.o, P.x, a[0]), m);
  if (a[1]) m = mulMat(rotation(P.o, P.y, a[1]), m);
  if (a[2]) m = mulMat(rotation(P.o, P.z, a[2]), m);
  const t = [0, 1, 2].map((k) => d[0] * P.x[k] + d[1] * P.y[k] + d[2] * P.z[k]);
  return mulMat(translation(t), m.slice());
}

/**
 * The Free Move fields that give rigid transform m about `pivot` (the inverse of freeMoveMatrix): d along the pivot's
 * axes and the X, Y, Z angles in degrees (Y kept within -90..90). Used when the pivot is set again after a move, so
 * the part stays where it is while the numbers change to the new pivot's.
 */
export function freeMoveFields(m, pivot) {
  const P = squarePivot(pivot);
  const cols = [P.x, P.y, P.z];
  // the rotation in the pivot's own axes: L = P^T R P, L[i][j] = Pi . (R Pj)
  const RP = cols.map((c) => applyDir(m, c));
  const L = [0, 1, 2].map((i) => [0, 1, 2].map((j) => dot(cols[i], RP[j])));
  // L = Rz(az) Ry(ay) Rx(ax)
  const DEG = 180 / Math.PI;
  const s = Math.max(-1, Math.min(1, -L[2][0]));
  let ax, ay = Math.asin(s) * DEG, az;
  if (Math.abs(s) < 1 - 1e-10) {
    ax = Math.atan2(L[2][1], L[2][2]) * DEG;
    az = Math.atan2(L[1][0], L[0][0]) * DEG;
  } else {
    ax = 0;
    az = Math.atan2(-L[0][1], L[1][1]) * DEG;
  }
  const o2 = applyPoint(m, P.o);
  const t = [o2[0] - P.o[0], o2[1] - P.o[1], o2[2] - P.o[2]];
  const clean = (v) => (Math.abs(v) < 1e-9 ? 0 : v);
  return { d: cols.map((c) => clean(dot(c, t))), a: [ax, ay, az].map(clean) };
}

/** Where a pivot frame goes under m (its point and axes moved and turned). */
export function movePivot(m, pivot) {
  const P = squarePivot(pivot);
  return { o: applyPoint(m, P.o), x: applyDir(m, P.x), y: applyDir(m, P.y), z: applyDir(m, P.z) };
}
