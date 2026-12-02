// (0.113.0 c114i) Mesh files (STL binary and ASCII, OBJ with groups, 3MF with units, components and build items) and
// what AlmostCAD does with a mesh (meshops.js): made-up cubes and plates only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readSTL, writeSTL, readOBJ, writeOBJ, read3MF, write3MF, readMeshFile, packMeshes, unpackMeshes, isBinarySTL, weldCorners } from '../src/io/meshfiles.js';
import { meshStats, closeHoles, planeSection, silhouette, planarRegions, regionFaces, transformMesh, nearestTriangle, simplifyPolyline, boundaryLoops } from '../src/io/meshops.js';
import { formatOf, kindOf, isBinaryFormat, OPENABLE_FILTER, unitScale } from '../src/io/formats.js';
import { makeZip } from '../src/io/zip.js';

/** A cube of side s from the origin: 12 triangles facing out. */
export function cube(s = 1, name = 'Cube') {
  const P = [[0, 0, 0], [s, 0, 0], [s, s, 0], [0, s, 0], [0, 0, s], [s, 0, s], [s, s, s], [0, s, s]];
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return { name, pos: new Float32Array(P.flat()), idx: new Uint32Array(F.flat()) };
}

test('formats: every type known by its extension, binary ones read as bytes', () => {
  assert.equal(formatOf('Part.STP'), 'step');
  assert.equal(formatOf('C:\\Users\\me\\Bracket.igs'), 'iges');
  assert.equal(formatOf('a.iges'), 'iges');
  assert.equal(formatOf('a.brep'), 'brep');
  assert.equal(kindOf('scan.3mf'), 'mesh');
  assert.equal(kindOf('x.ac3d'), 'design');
  assert.equal(formatOf('notes.txt'), null);
  assert.ok(isBinaryFormat('a.stl') && isBinaryFormat('a.3mf') && !isBinaryFormat('a.obj'));
  for (const x of ['ac3d', 'step', 'igs', 'brep', 'stl', 'obj', '3mf']) assert.ok(OPENABLE_FILTER.extensions.includes(x));
  assert.ok(Math.abs(unitScale('mm') * 25.4 - 1) < 1e-12 && unitScale('ft') === 12);
});

test('STL: binary and ASCII both read back the same welded cube, closed, volume 8', () => {
  const c = cube(2);
  const bin = writeSTL([c], { binary: true });
  assert.ok(isBinarySTL(bin));
  assert.equal(bin.length, 84 + 12 * 50);
  const a = readSTL(bin).objects[0];
  assert.equal(a.pos.length / 3, 8);
  assert.equal(a.idx.length / 3, 12);
  const st = meshStats(a);
  assert.ok(st.closed && Math.abs(st.volume - 8) < 1e-6 && Math.abs(st.area - 24) < 1e-6);
  const asc = writeSTL([{ ...c, name: 'Block' }], { binary: false });
  assert.match(asc, /^solid Block/);
  const b = readSTL(new TextEncoder().encode(asc)).objects[0];
  assert.equal(b.name, 'Block');
  assert.ok(Math.abs(meshStats(b).volume - 8) < 1e-6);
  // a binary file whose header starts with "solid" is still binary (its size says so)
  const tricky = writeSTL([c], { binary: true });
  tricky.set(new TextEncoder().encode('solid trick'), 0);
  assert.equal(readSTL(tricky).objects[0].idx.length / 3, 12);
  assert.throws(() => readSTL(bin.subarray(0, 300)), /cut short/);
});

test('OBJ: groups are meshes of their own, quads fanned, negative indices', () => {
  const text = ['v 0 0 0', 'v 1 0 0', 'v 1 1 0', 'v 0 1 0', 'g Plate A', 'f 1 2 3 4', 'v 0 0 1', 'v 1 0 1', 'v 1 1 1', 'g Plate B', 'f -3/1/1 -2//2 -1'].join('\n');
  const { objects } = readOBJ(text);
  assert.deepEqual(objects.map((o) => o.name), ['Plate A', 'Plate B']);
  assert.equal(objects[0].idx.length / 3, 2);
  assert.equal(objects[1].idx.length / 3, 1);
  const back = readOBJ(writeOBJ([cube(1, 'One'), cube(3, 'Three')])).objects;
  assert.deepEqual(back.map((o) => o.name), ['One', 'Three']);
  assert.ok(Math.abs(meshStats(back[1]).volume - 27) < 1e-6);
  assert.throws(() => readOBJ('v 0 0 0\nf 1 2 3'), /names vertex 2/);
});

test('3MF: written and read back with its unit, object names and components', async () => {
  const bytes = write3MF([cube(10, 'Base'), cube(5, 'Cap'), cube(1, 'Pin')], { unit: 'mm', groups: [{ name: 'Lid', members: [1, 2] }] });
  const r = await read3MF(bytes);
  assert.equal(r.unit, 'mm');
  assert.deepEqual(r.objects.map((o) => o.name), ['Lid', 'Base']);
  assert.ok(Math.abs(meshStats(r.objects[1]).volume - 1000) < 1e-3);
  // the component's two cubes are one mesh of two shells
  assert.equal(r.objects[0].idx.length / 3, 24);
  const any = await readMeshFile('Lid.3mf', bytes);
  assert.equal(any.format, '3mf');
});

test('3MF: build transforms, inch files, a missing object said in words', async () => {
  const model = (body) => `<?xml version="1.0"?><model unit="inch" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${body}</resources>`;
  const c = cube(1);
  const verts = Array.from({ length: 8 }, (_, i) => `<vertex x="${c.pos[i * 3]}" y="${c.pos[i * 3 + 1]}" z="${c.pos[i * 3 + 2]}"/>`).join('');
  const tris = Array.from({ length: 12 }, (_, t) => `<triangle v1="${c.idx[t * 3]}" v2="${c.idx[t * 3 + 1]}" v3="${c.idx[t * 3 + 2]}"/>`).join('');
  const xml = `${model(`<object id="7" name="Block"><mesh><vertices>${verts}</vertices><triangles>${tris}</triangles></mesh></object>`)}<build><item objectid="7" transform="1 0 0 0 1 0 0 0 1 10 0 0"/><item objectid="7"/></build></model>`;
  const zip = makeZip([{ name: '3D/3dmodel.model', data: xml }]);
  const r = await read3MF(zip);
  assert.equal(r.unit, 'in');
  assert.deepEqual(r.objects.map((o) => o.name), ['Block', 'Block (2)']);
  assert.ok(Math.abs(meshStats(r.objects[0]).bbox.min[0] - 10) < 1e-6);
  const bad = makeZip([{ name: '3D/3dmodel.model', data: `${model('')}<build><item objectid="3"/></build></model>` }]);
  await assert.rejects(read3MF(bad), /object 3/);
});

test('the design keeps a mesh as it was read (pack / unpack)', () => {
  const c = cube(3, 'Kept');
  const back = unpackMeshes(packMeshes({ format: 'stl', unit: null, objects: [c] }));
  assert.equal(back.format, 'stl');
  assert.deepEqual([...back.objects[0].pos], [...c.pos]);
  assert.deepEqual([...back.objects[0].idx], [...c.idx]);
  assert.throws(() => unpackMeshes('{"x":1}'), /damaged/);
});

test('holes: an open box is found open and its hole closed by Close Small Holes', () => {
  const c = cube(2);
  const open = { pos: c.pos, idx: c.idx.slice(0, 30) }; // the last two triangles (one side) left out
  const st = meshStats(open);
  assert.equal(st.closed, false);
  assert.equal(st.holes, 1);
  assert.equal(st.volume, null);
  const r = closeHoles(open, 8);
  assert.equal(r.filled, 1);
  const s2 = meshStats(r.mesh);
  assert.ok(s2.closed && Math.abs(s2.volume - 8) < 1e-6 && !s2.inverted);
  assert.equal(closeHoles(open, 3).left, 1); // a hole of four edges is not small enough for 3
  assert.equal(boundaryLoops(open)[0].verts.length, 4);
});

test('a plane through a cube cuts a square; the outline seen from above is its square too', () => {
  const c = cube(2);
  const loops = planeSection(c, [0, 0, 1], [0, 0, 1]);
  assert.equal(loops.length, 1);
  const pts = simplifyPolyline(loops[0], 1e-9);
  assert.equal(pts.length, 5); // four corners, closed
  assert.ok(pts.every((p) => Math.abs(p[2] - 1) < 1e-9));
  const out = silhouette(c, [0, 0, 1]);
  assert.ok(out.length >= 1);
  assert.equal(planeSection(c, [0, 0, 5], [0, 0, 1]).length, 0);
});

test('flat regions: a cube is six faces of four corners, a moved one keeps its volume, the nearest triangle', () => {
  const c = cube(2);
  const reg = planarRegions(c);
  assert.equal(reg.count, 6);
  const faces = regionFaces(c, reg);
  assert.equal(faces.length, 6);
  assert.ok(faces.every((f) => f.loops.length === 1 && f.loops[0].length === 4));
  // a mirror keeps it facing out
  const m = transformMesh(c, [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1]);
  const st = meshStats(m);
  assert.ok(Math.abs(st.volume - 8) < 1e-6 && !st.inverted);
  const n = nearestTriangle(c, [1, 1, 3]);
  assert.ok(Math.abs(n.d - 1) < 1e-9 && Math.abs(n.normal[2] - 1) < 1e-9);
});

test('a plate drawn with many triangles on one face keeps that face whole, corners on straight runs dropped', () => {
  // a 2 x 1 x 1 bar whose top is split down the middle (extra vertices at x = 1 on the top edges)
  const P = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [0, 1, 0], [0, 0, 1], [2, 0, 1], [2, 1, 1], [0, 1, 1], [1, 0, 1], [1, 1, 1]];
  const F = [[0, 2, 1], [0, 3, 2], [4, 8, 9], [4, 9, 7], [8, 5, 6], [8, 6, 9], [0, 1, 5], [0, 5, 8], [0, 8, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 9], [2, 9, 6], [3, 0, 4], [3, 4, 7]];
  const bar = { pos: new Float32Array(P.flat()), idx: new Uint32Array(F.flat()) };
  assert.ok(meshStats(bar).closed);
  const faces = regionFaces(bar, planarRegions(bar));
  assert.equal(faces.length, 6);
  assert.ok(faces.every((f) => f.loops[0].length === 4), faces.map((f) => f.loops[0].length).join(','));
  // two triangles on one point are left out when welding
  assert.equal(weldCorners([0, 0, 0, 0, 0, 0, 1, 0, 0]).idx.length, 0);
});

test('the hub sends CAD files and meshes to AlmostCAD (drag and drop, Open with, a second launch)', async () => {
  const { createRequire } = await import('node:module');
  const hub = createRequire(import.meta.url)('../electron/hub.cjs');
  for (const f of ['C:\\x\\Bracket.STEP', 'a.stp', 'a.igs', 'a.IGES', 'a.brep', 'scan.stl', 'part.obj', 'print.3mf']) assert.equal(hub.programForFile(f), 'jdcad', f);
  assert.equal(hub.programForFile('a.dxf'), 'jdvector');
  const r = hub.routeOpenPaths(['AlmostCAD.exe', 'scan.stl', 'b.pdf'], '/w');
  assert.equal(r.first, 'jdcad');
  assert.equal(r.jdcad.length, 1);
});
