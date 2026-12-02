// DESIGN's JDuctCAM Fitting: JDuctCAM's own 3D (thin triangles, piece by piece) made into a body with the gauge's wall
// thickness; its mesh kept small in the feature; its job item. Run: node --test test/jdfit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { initOCC, volumeOf, bboxOf } from '../src/kernel/occ.js';
import { meshSolid, MAX_TRIANGLES } from '../src/kernel/duct/meshsolid.js';
import { packMesh, unpackMesh, jdfitItem, roleStart, ROLES } from '../src/duct/jdfit.js';
import { fittingSpec, fittingsList } from '../src/duct/jdfittings.js';

await initOCC(path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm'));

const T = 0.0276;
/** A W x D duct L long as JDuctCAM gives it: each triangle its own three points, outward normals, one piece per side. */
function tube(W, D, L) {
  const vertices = [], faces = [], normals = [], pieces = [];
  const side = (name, a, b, c, d, n) => {
    for (const tri of [[a, b, c], [a, c, d]]) {
      const i = vertices.length;
      vertices.push(...tri);
      faces.push([i, i + 1, i + 2]);
      normals.push(n);
      pieces.push(name);
    }
  };
  const x = W / 2, y = D / 2;
  side('BTM', [-x, -y, 0], [x, -y, 0], [x, -y, L], [-x, -y, L], [0, -1, 0]);
  side('TOP', [-x, y, 0], [-x, y, L], [x, y, L], [x, y, 0], [0, 1, 0]);
  side('RGT', [x, -y, 0], [x, y, 0], [x, y, L], [x, -y, L], [1, 0, 0]);
  side('LFT', [-x, -y, 0], [-x, -y, L], [-x, y, L], [-x, y, 0], [-1, 0, 0]);
  return { vertices, faces, normals, pieces, kind: 'true' };
}

test('jdfit: JDuctCAM\'s sheet becomes metal of the gauge\'s thickness, grown outward', () => {
  const m = tube(20, 12, 24);
  const r = meshSolid(m, T);
  assert.equal(r.pieces.length, 4);
  assert.ok(r.pieces.every((p) => p.solids === 1), 'each flat side one plate (no triangle lines across it)');
  const vol = volumeOf(r.shape);
  const want = 2 * (20 + 12) * 24 * T;
  assert.ok(Math.abs(vol - want) / want < 0.02, `volume ${vol} vs ${want}`);
  const bb = bboxOf(r.shape);
  // outward: the inside stays 20 x 12
  assert.ok(Math.abs(bb.max[0] - (10 + T)) < 1e-6 && Math.abs(bb.min[1] - (-6 - T)) < 1e-6, JSON.stringify(bb));
});

test('jdfit: a sheet three faces share (a fold) is made of prisms; bad 3D is refused in words', () => {
  const m = tube(10, 10, 10);
  // a fin on an edge: three faces on one edge
  const i = m.vertices.length;
  m.vertices.push([5, -5, 0], [5, -5, 10], [9, -9, 5]);
  m.faces.push([i, i + 1, i + 2]); m.normals.push([0.7, 0.7, 0]); m.pieces.push('BTM');
  const r = meshSolid(m, T);
  assert.ok(r.pieces.find((p) => p.name === 'BTM').solids >= 2, 'the folded piece: its flat panel a plate, the fin a prism');
  assert.ok(volumeOf(r.shape) > 0);
  assert.throws(() => meshSolid({ vertices: [], faces: [] }, T), /empty/);
  assert.throws(() => meshSolid({ vertices: [[0, 0, 0]], faces: [[0, 0, 5]] }, T), /bad triangle/);
  assert.throws(() => meshSolid(null, T), /no 3D/);
  assert.throws(() => meshSolid(tube(1, 1, 1), 0), /thickness/);
  assert.throws(() => meshSolid({ vertices: [[0, 0, 0]], faces: new Array(MAX_TRIANGLES + 1).fill([0, 0, 0]) }, T), /triangles/);
});

test('jdfit: the mesh kept in the feature is welded and comes back the same', () => {
  const m = tube(20, 12, 24);
  const p = packMesh(m);
  assert.equal(p.v.length / 3, 8, 'eight corners, not 24 points');
  assert.deepEqual(p.names, ['BTM', 'TOP', 'RGT', 'LFT']);
  const u = unpackMesh(p);
  assert.equal(u.faces.length, m.faces.length);
  for (let t = 0; t < u.faces.length; t++) {
    for (let k = 0; k < 3; k++) assert.deepEqual(u.vertices[u.faces[t][k]], m.vertices[m.faces[t][k]]);
    assert.deepEqual(u.normals[t], m.normals[t]);
    assert.equal(u.pieces[t], m.pieces[t]);
  }
  assert.ok(Math.abs(volumeOf(meshSolid(u, T).shape) - volumeOf(meshSolid(m, T).shape)) < 1e-9);
  assert.equal(unpackMesh(null), null);
});

test('jdfit: its job item is JDuctCAM\'s own fields with the gauge and material', () => {
  const it = jdfitItem({ jtype: 'rect_y_branch', roles: { w: 24, d: 12, w2: 10 }, opts: { gauge: 22, material: 'galvanized', qty: 2 } }, 'Y branch 1');
  assert.equal(it.type, 'rect_y_branch');
  assert.equal(it.width, 24);
  assert.equal(it.fit_params.width_right, 10);
  assert.equal(it.gauge, '22');
  assert.equal(it.gauge_table, 'GALVANIZED');
  assert.equal(it.qty, 2);
  assert.equal(it.name, 'Y branch 1');
  // every fitting's fields are takeoff roles the dialog has, each with a starting value
  for (const f of fittingsList()) for (const fl of f.fields) {
    assert.ok(ROLES.includes(fl.role), `${f.type}: ${fl.role}`);
    assert.ok(Number.isFinite(roleStart(f, fl.role)), `${f.type}: ${fl.role} starts somewhere`);
  }
  assert.equal(roleStart(fittingSpec('gored_offset'), 'offset'), 12, 'its tile\'s');
  assert.equal(roleStart(fittingSpec('radius_elbow'), 'angle'), 90);
});
