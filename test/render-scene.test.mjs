// RENDER: the render scene copy (src/render/scene.js) and the procedural environments (src/render/envgen.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  METRES_PER_INCH, renderFrameMatrix, toRenderPoint, toRenderDir, mul4, apply4, translation4,
  cameraMatrixToRender, buildSceneData, packScene, unpackScene, cleanMaterial,
} from '../src/render/scene.js';
import { generateEnvironment, recipeDir, dirAngles, pixelDir, RECIPES, irradiance, meanRadiance } from '../src/render/envgen.js';

const near = (a, b, t = 1e-9) => Math.abs(a - b) <= t;
const nearArr = (a, b, t = 1e-9) => a.length === b.length && a.every((v, i) => near(v, b[i], t));

test('the render frame: inches to metres, Z up to Y up', () => {
  const F = renderFrameMatrix();
  // AlmostCAD +Z (up) is render +Y; AlmostCAD +Y (away from the Front view) is render -Z; 1 in = 0.0254 m
  assert.ok(nearArr(apply4(F, [0, 0, 10]), [0, 0.254, 0]));
  assert.ok(nearArr(apply4(F, [0, 10, 0]), [0, 0, -0.254]));
  assert.ok(nearArr(apply4(F, [10, 0, 0]), [0.254, 0, 0]));
  assert.ok(nearArr(toRenderPoint([1, 2, 3]), apply4(F, [1, 2, 3])));
  assert.deepEqual(toRenderDir([0, 0, 1]), [0, 1, -0]);
  // a right-handed frame stays right-handed (no mirror): det of the rotation part is +1
  const R = [F[0], F[1], F[2], F[4], F[5], F[6], F[8], F[9], F[10]].map((v) => v / METRES_PER_INCH);
  const det = R[0] * (R[4] * R[8] - R[5] * R[7]) - R[3] * (R[1] * R[8] - R[2] * R[7]) + R[6] * (R[1] * R[5] - R[2] * R[4]);
  assert.ok(near(det, 1));
});

test('a camera keeps its rotation (unscaled) and moves its position into metres', () => {
  // a camera at (0, -100, 50) inches looking along +Y (AlmostCAD), up +Z
  const e = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, -100, 50, 1];
  const m = cameraMatrixToRender(e);
  const len = (i) => Math.hypot(m[i], m[i + 1], m[i + 2]);
  assert.ok(near(len(0), 1) && near(len(4), 1) && near(len(8), 1), 'basis stays unit length');
  assert.ok(nearArr([m[12], m[13], m[14]], toRenderPoint([0, -100, 50])), 'position in metres');
  // camera up (local +Y) was AlmostCAD +Z -> render +Y
  assert.ok(nearArr([m[4], m[5], m[6]], [0, 1, 0]));
  // camera looks down its local -Z: AlmostCAD +Y -> render -Z
  assert.ok(nearArr([-m[8], -m[9], -m[10]], [0, 0, -1]));
});

test('mul4 / translation4 compose like three.js (column-major)', () => {
  const T = translation4([1, 2, 3]);
  const S = renderFrameMatrix(2);
  assert.ok(nearArr(apply4(mul4(S, T), [0, 0, 0]), apply4(S, [1, 2, 3])));
});

test('buildSceneData copies every array and stores repeated meshes once', () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const indices = new Uint32Array([0, 1, 2]);
  const mesh = { positions, normals, indices };
  const d = buildSceneData({ items: [
    { id: 'a', mesh, material: { color: '#ff0000', metalness: 1, roughness: 0.3 } },
    { id: 'b', mesh, offset: [10, 0, 0], material: { color: '#ff0000', metalness: 1, roughness: 0.3 } },
    { id: 'c', mesh: { positions, normals, indices, key: 'other' }, material: { color: '#00ff00' } },
  ] });
  assert.equal(d.stats.items, 3);
  assert.equal(d.meshes.length, 2, 'the shared mesh is one render mesh');
  assert.equal(d.materials.length, 2, 'equal materials are one');
  assert.equal(d.stats.triangles, 3);
  assert.equal(d.stats.uniqueTriangles, 2);
  // the copy is the render side's own: reordering it (a BVH build does) never touches the design's arrays
  d.meshes[0].indices.reverse();
  d.meshes[0].positions[0] = 99;
  assert.deepEqual([...indices], [0, 1, 2]);
  assert.equal(positions[0], 0);
  // the offset moved item b 10 in along X = 0.254 m along render X
  assert.ok(near(d.items[1].matrix[12] - d.items[0].matrix[12], 0.254, 1e-9));
  assert.ok(d.bounds && near(d.bounds.max[0], 0.254 + 0.0254, 1e-6));
});

test('packScene / unpackScene round trip', () => {
  const mesh = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), normals: null, indices: new Uint32Array([0, 1, 2, 2, 1, 3]) };
  const d = buildSceneData({ items: [{ id: 'q', mesh, material: { color: '#123456', roughness: 0.2 } }], camera: { type: 'perspective', matrix: translation4([0, -10, 5]), fov: 30, aspect: 1.5, near: 0.1, far: 1000 } });
  const back = unpackScene(packScene(d));
  assert.equal(back.items.length, 1);
  assert.deepEqual([...back.meshes[0].indices], [0, 1, 2, 2, 1, 3]);
  assert.ok(nearArr([...back.meshes[0].positions], [...d.meshes[0].positions], 1e-7));
  assert.equal(back.meshes[0].normals, null);
  assert.equal(back.materials[0].color, '#123456');
  assert.ok(near(back.camera.near, 0.1 * METRES_PER_INCH));
  assert.throws(() => unpackScene(new ArrayBuffer(16)), /Not an AlmostCAD render scene/);
});

test('cleanMaterial keeps only known, sane values', () => {
  const m = cleanMaterial({ color: '#ABCDEF', metalness: 3, roughness: -1, ior: 9, clearcoat: 0.5, bogus: 1, emissive: 'red' });
  assert.equal(m.color, '#abcdef');
  assert.equal(m.metalness, 1);
  assert.equal(m.roughness, 0);
  assert.equal(m.ior, 3);
  assert.equal(m.clearcoat, 0.5);
  assert.equal(m.bogus, undefined);
  assert.equal(m.emissive, '#000000');
});

test('environment directions: recipe angles are AlmostCAD terms, the image is three.js equirect (Y up)', () => {
  // elevation 90 is straight up (render +Y); azimuth 0 is the front (AlmostCAD -Y = render +Z); 90 is the right (+X)
  assert.ok(nearArr(recipeDir(0, 90), [0, 1, 0], 1e-12));
  assert.ok(nearArr(recipeDir(0, 0), [0, 0, 1], 1e-12));
  assert.ok(nearArr(recipeDir(90, 0), [1, 0, 6.123233995736766e-17], 1e-12));
  const a = dirAngles(recipeDir(37, 21));
  assert.ok(near(a.az, 37, 1e-9) && near(a.el, 21, 1e-9));
  // three's equirectUv: u = atan2(z, x) / 2pi + 0.5, v = asin(y) / pi + 0.5; row 0 is straight down
  const d = pixelDir(0, 0, 8, 4);
  assert.ok(d[1] < -0.9, 'row 0 looks down');
  const u = Math.atan2(d[2], d[0]) / (2 * Math.PI) + 0.5, v = Math.asin(d[1]) / Math.PI + 0.5;
  assert.ok(near(u, 0.5 / 8, 1e-12) && near(v, 0.5 / 4, 1e-12));
});

test('the studio environment is lit from above and in front, and the dark one from straight above', () => {
  const img = generateEnvironment(RECIPES.studio, 128, 64);
  assert.equal(img.data.length, 128 * 64 * 4);
  const up = irradiance(img, [0, 1, 0]), down = irradiance(img, [0, -1, 0]);
  assert.ok(up[1] > down[1] * 2, `a face looking up gets more light (${up[1].toFixed(2)} vs ${down[1].toFixed(2)})`);
  const front = irradiance(img, [0, 0, 1]), back = irradiance(img, [0, 0, -1]);
  assert.ok(front[1] > back[1], 'the key softbox is in front');
  assert.ok(meanRadiance(img).every((v) => v > 0 && Number.isFinite(v)));
  const dark = generateEnvironment(RECIPES.dark, 128, 64);
  const t = irradiance(dark, [0, 1, 0]), b = irradiance(dark, [0, -1, 0]);
  assert.ok(t[0] > b[0] * 20, 'the dark room has one key light overhead');
});
