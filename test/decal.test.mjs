// Decals (RENDER > SETUP > Decal, DESIGN > INSERT > Decal, 0.113.0): the picture's frame on a flat face and wrapped round
// a round one, its triangles clipped to the picture, Chain Faces, the kernel step (it finds its faces and changes no
// shape: the bodies stay valid and the same), the resolver's numbers, and the design saved and opened with its picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { decalFrame, decalMesh, chainFaces, framePoint, pictureUV, frameCoords, meshArea } from '../src/render/decalMesh.js';
import { Doc } from '../src/doc/document.js';
import { paramVal } from '../src/doc/resolve.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m}${a} != ${b}`);

/** A flat square face (z = 0, normal up) of side s, split into n x n quads: one face index. */
function plate(s = 10, n = 4, face = 0, z = 0, nz = 1) {
  const P = [], N = [], I = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { P.push(-s / 2 + (s * i) / n, -s / 2 + (s * j) / n, z); N.push(0, 0, nz); }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; I.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1); }
  return { mesh: { positions: Float32Array.from(P), normals: Float32Array.from(N), indices: Uint32Array.from(I) }, triFace: new Int32Array(I.length / 3).fill(face) };
}
/** A cylinder's side (axis Z, radius r, height h), one face. */
function tube(r = 5, h = 10, seg = 128) {
  const P = [], N = [], I = [];
  for (let k = 0; k <= seg; k++) {
    const a = (2 * Math.PI * k) / seg, c = Math.cos(a), s = Math.sin(a);
    P.push(r * c, r * s, 0, r * c, r * s, h); N.push(c, s, 0, c, s, 0);
  }
  for (let k = 0; k < seg; k++) { const a = k * 2; I.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  return { mesh: { positions: Float32Array.from(P), normals: Float32Array.from(N), indices: Uint32Array.from(I) }, triFace: new Int32Array(I.length / 3).fill(0) };
}

test('flat face: the picture is upright (up = the world\'s Y on a face looking up), clipped to its size, lifted off the face', () => {
  const { mesh, triFace } = plate();
  const fr = decalFrame({ t: 'PLANE', c: [0, 0, 0], n: [0, 0, 1] }, [1, 1, 0]);
  assert.deepEqual(fr.up, [0, 1, 0]);
  assert.deepEqual(fr.right, [1, 0, 0]);
  const place = { u: 0, v: 0, w: 4, h: 2, rot: 0, flip: false };
  const m = decalMesh(mesh, triFace, new Set([0]), fr, place, { lift: 0.01 });
  near(meshArea(m), 8, 1e-5, 'area w x h: ');
  for (let i = 2; i < m.positions.length; i += 3) near(m.positions[i], 0.01, 1e-7, 'lifted: ');
  for (const v of m.uvs) assert.ok(v >= -1e-6 && v <= 1 + 1e-6);
  // turned 90 degrees: still w x h, now tall
  const t = decalMesh(mesh, triFace, new Set([0]), fr, { ...place, rot: Math.PI / 2 });
  near(meshArea(t), 8, 1e-5, 'turned: ');
  // the handle spots are on the face where the picture's corners are
  const c = framePoint(fr, place, 1, 1);
  near(c[0], 3, 1e-9); near(c[1], 2, 1e-9);
  const uv = pictureUV(place, frameCoords(fr, c).x, frameCoords(fr, c).y);
  near(uv[0], 1, 1e-9); near(uv[1], 1, 1e-9);
  // a picture past the face's edge is cut there; one off the face entirely leaves nothing
  near(meshArea(decalMesh(mesh, triFace, new Set([0]), fr, { ...place, u: 4 })), 2 * 2, 1e-5, 'half off the edge: ');
  assert.equal(decalMesh(mesh, triFace, new Set([0]), fr, { ...place, u: 40 }).triangles, 0);
  // never through the part onto a face that looks the other way
  const back = plate(10, 2, 0, -1, -1);
  for (let i = 0; i < back.mesh.indices.length; i += 3) { const t = back.mesh.indices[i]; back.mesh.indices[i] = back.mesh.indices[i + 1]; back.mesh.indices[i + 1] = t; }
  assert.equal(decalMesh(back.mesh, back.triFace, new Set([0]), fr, place).triangles, 0);
});

test('round face: the picture wraps round it (its across along the arc, its up along the axis)', () => {
  const { mesh, triFace } = tube();
  const fr = decalFrame({ t: 'CYLINDRE', c: [0, 0, 5], n: [1, 0, 0], ax: [0, 0, 1], ap: [0, 0, 0], r: 5 }, [5, 0, 5]);
  assert.equal(fr.kind, 'wrap');
  near(fr.p[0], 5, 1e-9); near(fr.p[2], 5, 1e-9);
  const place = { u: 0, v: 0, w: 6, h: 4, rot: 0, flip: false };
  const m = decalMesh(mesh, triFace, new Set([0]), fr, place, { lift: 0 });
  near(meshArea(m), 24, 0.05, 'wrapped area: ');
  // its far corner is on the cylinder, 6 / 2 inches of arc round from where it was put
  const c = framePoint(fr, place, 1, 1);
  near(Math.hypot(c[0], c[1]), 5, 1e-9, 'on the surface: ');
  near(Math.atan2(c[1], c[0]) * 5, 3, 1e-9, 'arc: ');
  near(c[2], 7, 1e-9, 'up the axis: ');
});

test('Chain Faces takes faces that run smoothly on, not the ones across a sharp edge', () => {
  // two flat faces side by side (one plane), and a wall standing on the second one's far edge
  const a = plate(10, 1, 0), b = plate(10, 1, 1);
  const P = [...a.mesh.positions], N = [...a.mesh.normals], I = [...a.mesh.indices];
  const off = P.length / 3;
  for (let i = 0; i < b.mesh.positions.length; i += 3) P.push(b.mesh.positions[i] + 10, b.mesh.positions[i + 1], 0);
  N.push(...b.mesh.normals);
  for (const v of b.mesh.indices) I.push(v + off);
  const wOff = P.length / 3;
  P.push(15, -5, 0, 15, 5, 0, 15, 5, 10, 15, -5, 10); N.push(-1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0); I.push(wOff, wOff + 1, wOff + 2, wOff, wOff + 2, wOff + 3);
  const mesh = { positions: Float32Array.from(P), normals: Float32Array.from(N), indices: Uint32Array.from(I) };
  const triFace = Int32Array.from([0, 0, 1, 1, 2, 2]);
  assert.deepEqual([...chainFaces(mesh, triFace, [0])].sort(), [0, 1]);
});

const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
const rect = (w, h) => ({ outer: [{ type: 'line', a: [0, 0], b: [w, 0] }, { type: 'line', a: [w, 0], b: [w, h] }, { type: 'line', a: [w, h], b: [0, h] }, { type: 'line', a: [0, h], b: [0, 0] }], holes: [] });
const circle = (r) => ({ outer: [{ type: 'arc', c: [0, 0], r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c: [0, 0], r, a0: Math.PI, a1: Math.PI * 2, ccw: true }], holes: [] });
const extrude = (id, region, d1, taper1 = 0) => ({ id, type: 'extrude', profiles: [{ frame: XY, region }], mode: 'one', ext1: 'distance', d1, taper1, op: 'new', startOffset: 0 });
const decal = (faces, extra = {}) => ({ id: 'D', type: 'decal', name: 'Decal1', faces, at: [1, 1, 2], w: 4, h: 2, u: 0, v: 0, rot: 0, opacity: 1, chain: true, flip: false, ...extra });

test('the kernel step: it finds its faces (flat or round), says what the first one is, and changes no shape', async () => {
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: extrude('B', rect(12, 6), 2) });
  const before = await handlers.massProps({ index: 0, bodyId: 'B' });
  const sigs = (await handlers.topoSigs({ index: 0, bodyId: 'B' })).faces;
  const top = sigs.find((s) => s.n && s.n[2] > 0.99);
  const side = sigs.find((s) => s.n && s.n[1] < -0.99);
  const r = await handlers.evalFeature({ index: 1, feature: decal([{ kind: 'face', body: 'B', sig: top }, { kind: 'face', body: 'B', sig: side }]) });
  assert.equal(r.status, 'ok', r.message);
  assert.equal(r.result.decal.bodyId, 'B');
  assert.equal(r.result.decal.faces.length, 2);
  assert.equal(r.result.decal.sig.t, 'PLANE');
  assert.deepEqual(r.result.created, []);
  assert.deepEqual(r.result.modified, []);
  const after = await handlers.massProps({ index: 1, bodyId: 'B' });
  near(after.volume, before.volume, 1e-9, 'the same body: ');
  near(after.volume, 12 * 6 * 2, 1e-6, 'its volume: ');
  const chk = await handlers.checkBody({ index: 1, bodyId: 'B' });
  assert.equal(chk.valid ?? chk.ok ?? true, true);
  // a round face (a cylinder): its axis and radius go with it
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: extrude('C', circle(3), 8) });
  const cyl = (await handlers.topoSigs({ index: 0, bodyId: 'C' })).faces.find((s) => s.t === 'CYLINDRE');
  const rc = await handlers.evalFeature({ index: 1, feature: decal([{ kind: 'face', body: 'C', sig: cyl }], { at: [3, 0, 4] }) });
  assert.equal(rc.status, 'ok', rc.message);
  near(rc.result.decal.sig.r, 3, 1e-6, 'radius: ');
  // a cone is neither: refused in words
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: extrude('K', circle(3), 2, -10) });
  const cone = (await handlers.topoSigs({ index: 0, bodyId: 'K' })).faces.find((s) => s.t === 'CONE');
  const rk = await handlers.evalFeature({ index: 1, feature: decal([{ kind: 'face', body: 'K', sig: cone }]) });
  assert.equal(rk.status, 'error');
  assert.match(rk.message, /flat face or a round one/);
  // a face that is gone: the step says so
  const rl = await handlers.evalFeature({ index: 1, feature: decal([{ kind: 'face', body: 'nope', sig: cone }]) });
  assert.equal(rl.status, 'error');
  const st = handlers.stats();
  assert.equal(st.gate.bad || 0, 0, 'nothing invalid got past the gate');
});

test('the resolver reads its sizes from parameters; the design keeps the step and its picture', async () => {
  await import('../src/render/decals.js').catch(() => null);   // (the app side needs a page; the resolver is pure)
  const doc = new Doc();
  const url = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const key = doc.putAsset(url);
  doc.data.params.W = { expr: '8 in', kind: 'length', owner: null, comment: '', user: true };
  const wp = doc.newParam('W / 2', 'length', 'D');
  doc.data.features.push({ id: 'D', type: 'decal', name: 'Decal1', faces: [], at: [0, 0, 0], ac: [0, 0, 0], asset: key, wParam: wp, hParam: doc.newParam('2 in', 'length', 'D'), chain: true });
  doc.data.marker = 1;
  near(paramVal(doc, wp, 'Width'), 4, 1e-9, 'W / 2: ');
  const back = Doc.parse(doc.serialize());
  assert.equal(back.asset(key), url, 'the picture is inside the design');
  assert.equal(back.feature('D').type, 'decal');
  // a design without decals carries no picture
  const plain = new Doc();
  assert.ok(!('assets' in JSON.parse(plain.serialize())));
});
