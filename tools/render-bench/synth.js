// P0 render bench: synthetic scenes and small check scenes, built as items for buildSceneData (JDcad world: inches,
// Z up), so they go through exactly the same copy and frame conversion as a real design.

/** Column-major camera matrix (JDcad world) looking from eye at target with Z up. */
export function lookAt(eye, target, up = [0, 0, 1]) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const z = norm(sub(eye, target));
  let x = cross(up, z);
  if (Math.hypot(...x) < 1e-6) x = cross([0, 1, 0], z);
  x = norm(x);
  const y = cross(z, x);
  return [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, eye[0], eye[1], eye[2], 1];
}

/** A perspective camera record (JDcad world). */
export function camera(eye, target, { fov = 30, near = 0.5, far = 20000 } = {}) {
  return { type: 'perspective', matrix: lookAt(eye, target), fov, aspect: 16 / 9, near, far, zoom: 1 };
}

/** UV sphere of radius r at c: {positions, normals, indices}; about 2 * w * (h - 1) triangles. */
export function sphere(r, c = [0, 0, 0], w = 32, h = 16) {
  const pos = [], nor = [], idx = [];
  for (let j = 0; j <= h; j++) {
    const th = (j / h) * Math.PI;
    for (let i = 0; i <= w; i++) {
      const ph = (i / w) * 2 * Math.PI;
      const n = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)];
      nor.push(...n);
      pos.push(c[0] + r * n[0], c[1] + r * n[1], c[2] + r * n[2]);
    }
  }
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const a = j * (w + 1) + i, b = a + w + 1;
      if (j !== 0) idx.push(a, b, a + 1);
      if (j !== h - 1) idx.push(a + 1, b, b + 1);
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: new Uint32Array(idx) };
}

/** Axis-aligned box from min to max, flat normals. */
export function box(min, max) {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  const faces = [
    [[1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]],
    [[-1, 0, 0], [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]]],
    [[0, 1, 0], [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]]],
    [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
    [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
    [[0, 0, -1], [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]]],
  ];
  const pos = [], nor = [], idx = [];
  for (const [n, q] of faces) {
    const b = pos.length / 3;
    for (const p of q) { pos.push(...p); nor.push(...n); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: new Uint32Array(idx) };
}

const PALETTE = [
  { color: '#d8dddf', metalness: 1, roughness: 0.4 },     // galvanized
  { color: '#d6d1cb', metalness: 1, roughness: 0.32 },    // stainless
  { color: '#c22a2a', metalness: 0, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 },   // gloss powder coat
  { color: '#2a2a2a', metalness: 0, roughness: 0.7 },     // rubber
  { color: '#e8eaea', metalness: 1, roughness: 0.45 },    // mill aluminium
];

/**
 * A synthetic scene of about `triangles` triangles in `bodies` bodies on a grid (inches). repeated: every body is the
 * same mesh (one render mesh, many items), the way a pattern of identical parts is stored.
 */
export function synthScene({ triangles, bodies, repeated = false }) {
  const per = Math.max(48, Math.round(triangles / bodies));
  const h = Math.max(4, Math.round(Math.sqrt(per / 4)));
  const w = 2 * h;
  const n = Math.ceil(Math.sqrt(bodies));
  const r = 3, gap = 8;
  const shared = repeated ? sphere(r, [0, 0, 0], w, h) : null;
  const items = [];
  for (let k = 0; k < bodies; k++) {
    const i = k % n, j = Math.floor(k / n);
    const c = [i * gap, j * gap, r];
    const mesh = repeated ? shared : sphere(r, [0, 0, 0], w, h);
    const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, c[0], c[1], c[2], 1];
    items.push({ id: `s${k}`, mesh, matrix, material: PALETTE[k % PALETTE.length] });
  }
  const span = (n - 1) * gap;
  const mid = [span / 2, span / 2, r];
  const d = span * 0.9 + 30;
  return { items, camera: camera([mid[0] + d * 0.35, mid[1] - d, mid[2] + d * 0.55], mid, { far: d * 10 }) };
}

/** Material balls for the raster-versus-traced comparison: five finishes in a row, left to right. */
export function materialBalls() {
  const items = PALETTE.map((m, k) => ({ id: `ball${k}`, mesh: sphere(3, [k * 8 - 16, 0, 3], 64, 32), material: m }));
  return { items, camera: camera([0, -55, 14], [0, 0, 3], { fov: 30 }), balls: PALETTE.map((_, k) => [k * 8 - 16, 0, 3]) };
}
