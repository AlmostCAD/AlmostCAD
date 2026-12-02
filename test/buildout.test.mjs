// Build steps out of JDCAD (Stage 13b): the 11 x 17 build sheets (pages, tables, what the orange means) and the web page
// (the model packed into 16-bit steps and back, nothing in the data or the script can close its <script>).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSheetsHTML, buildSheetsJob, PICTURE, SHEET } from '../src/motion/buildSheets.js';
import { packModel, buildPageHTML, toBase64, faceRuns } from '../src/motion/buildPage.js';

const part = (item, qty, desc, detail = '') => ({ item, qty, desc, detail });
const steps = [
  { name: 'Frame (4 × HSS2x2x1/4)', note: '', parts: [part(1, 2, 'HSS2×2×1/4', 'L = 38"'), part(2, 2, 'HSS2×2×1/4', 'L = 26"')], picture: 'data:image/png;base64,AAA', apart: false, trails: true },
  { name: 'Top Plate', note: 'Tack the plate,\nthen bolt it <down>', parts: [part(3, 4, '1/2-13 × 1-1/2 Hex Cap Screw'), part(7, 1, 'Top Plate')], picture: 'data:image/png;base64,BBB', apart: true, trails: true },
  { name: 'Bracket', note: '', parts: [part(6, 1, 'Bracket')], picture: 'data:image/png;base64,CCC', apart: true, trails: false },
];
const bom = [
  { label: 'FRAMING', rows: [{ ...part(1, 2, 'HSS2×2×1/4', 'L = 38"'), material: 'Steel' }, { ...part(2, 2, 'HSS2×2×1/4', 'L = 26"'), material: 'Steel' }] },
  { label: 'OTHER BODIES', rows: [{ ...part(6, 1, 'Bracket'), material: '' }, { ...part(7, 1, 'Top Plate'), material: '' }] },
];
const pages = (html) => (html.match(/class="pg"/g) || []).length;

test('build sheets: a cover, the bill of materials, a page per step; 17 x 11 with no printer margins', () => {
  const job = buildSheetsJob({ docName: 'Machine Stand', date: new Date(2026, 9, 4), cover: 'data:image/png;base64,ZZZ', steps, bom });
  assert.equal(job.pages, 1 + 1 + 3);
  assert.deepEqual(job.pageSize, { width: 431800, height: 279400 });
  assert.equal(job.preferCSSPageSize, true);
  assert.deepEqual(job.margins, { top: 0, right: 0, bottom: 0, left: 0 });
  assert.equal(job.defaultName, 'Machine Stand build instructions.pdf');
  assert.match(job.html, /@page\{size:17in 11in;margin:0\}/);
  assert.match(job.html, /<h1>BUILD INSTRUCTIONS<\/h1><div>Machine Stand<\/div>/);
  assert.match(job.html, /3 steps · 6 pieces/);
  assert.match(job.html, /The bill of materials is on page 2\./);
  assert.match(job.html, /<h1>STEP 2 OF 3<\/h1><div>Top Plate<\/div>/);
  assert.equal(SHEET.w, 17);
  assert.ok(PICTURE.w + 4.8 + 0.3 <= SHEET.w - 0.8 + 1e-9, 'the picture and the column beside it fit inside the page edges');
});

test('build sheets: the step pages say what the orange means, notes are kept as written and escaped', () => {
  const html = buildSheetsHTML({ docName: 'A & B', steps, bom });
  assert.match(html, /Orange: the parts this step puts on\./, 'a step whose parts are not pulled out');
  assert.match(html, /Orange: the parts this step puts on, shown pulled out; the dashed lines show where they go\./);
  assert.match(html, /Orange: the parts this step puts on, shown pulled out\./, 'no trail lines: no dashed lines');
  assert.match(html, /<h2 class="next">NOTE<\/h2><div class="nt">Tack the plate,\nthen bolt it &lt;down&gt;<\/div>/);
  assert.match(html, /<title>A &amp; B – Build Instructions<\/title>/);
  assert.ok(!html.includes('<down>'));
});

test('build sheets: long lists go on pages of their own', () => {
  const many = Array.from({ length: 80 }, (_, i) => ({ name: `Step ${i + 1}`, note: '', parts: [part(i + 1, 1, `Part ${i + 1}`)], picture: '', apart: true, trails: true }));
  const bigBom = [{ label: 'OTHER BODIES', rows: Array.from({ length: 70 }, (_, i) => ({ ...part(i + 1, 1, `Part ${i + 1}`), material: '' })) }];
  const html = buildSheetsHTML({ docName: 'Big', steps: many, bom: bigBom });
  // the cover, 2 pages of steps (68 a page), 3 pages of bill of materials (71 rows, 30 a page), 80 step pages
  assert.equal(pages(html), 1 + 2 + 3 + 80);
  assert.match(html, /80 steps: the list is on the next pages\./);
  assert.match(html, /The bill of materials is on page 4–6\./);
  assert.match(html, /page 3 of 3/);
  const crowded = buildSheetsHTML({ docName: 'C', steps: [{ name: 'All', note: '', parts: Array.from({ length: 31 }, (_, i) => part(i + 1, 2, `P${i}`)), picture: '', apart: false }], bom: [] });
  assert.match(crowded, /\+ 3 more items \(6 pieces\): see the bill of materials\./);
  assert.ok(!/BILL OF MATERIALS<\/h1>/.test(crowded), 'no bill of materials page when it is empty');
});

test('web page: the model goes into 16-bit steps of its box and comes back within a step', () => {
  const positions = new Float32Array([0, 0, 0, 10, 0, 0, 10, 5, 2, -3, 7.25, 1]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0.6, 0.8, 0, -1, 0, 0]);
  const indices = new Uint32Array([0, 1, 2, 0, 2, 3]);
  const edges = new Float32Array([0, 0, 0, 10, 0, 0, 10, 0, 0, 10, 5, 2]);
  const m = packModel([{ name: 'Plate', color: '#a9b1ba', off: [0, 0, 5.123456], positions, normals, indices, edges }]);
  const bin = Uint8Array.from(Buffer.from(m.bin, 'base64'));
  const b = m.bodies[0];
  assert.deepEqual(b.off, [0, 0, 5.1235]);
  assert.deepEqual(b.box, [-3, 0, 0, 10, 7.25, 2]);
  for (const at of [b.pos[0], b.nrm, b.idx[0], b.edg[0]]) assert.equal(at % 4, 0, 'every block starts on 4 bytes');
  const pos = new Uint16Array(bin.buffer, b.pos[0], b.pos[1] * 3);
  for (let i = 0; i < positions.length; i++) {
    const v = m.q.min[i % 3] + pos[i] * m.q.step[i % 3];
    assert.ok(Math.abs(v - positions[i]) <= m.q.step[i % 3] / 2 + 1e-9, `position ${i}: ${v} vs ${positions[i]}`);
  }
  const nrm = new Int8Array(bin.buffer, b.nrm, b.pos[1] * 3);
  assert.deepEqual([...nrm.slice(6, 9)], [76, 102, 0]);
  assert.equal(b.idx[2], 2, 'a small body keeps 16-bit indices');
  assert.deepEqual([...new Uint16Array(bin.buffer, b.idx[0], b.idx[1])], [0, 1, 2, 0, 2, 3]);
  const edg = new Uint16Array(bin.buffer, b.edg[0], b.edg[1] * 3);
  assert.equal(b.edg[1], 4);
  assert.ok(Math.abs(m.q.min[1] + edg[10] * m.q.step[1] - 5) < 1e-3);
  // a flat body: no height to divide
  const flat = packModel([{ name: 'F', color: '#000000', positions: new Float32Array([0, 0, 0, 1, 1, 0]), normals: new Float32Array(6), indices: new Uint32Array([0, 1, 1]), edges: new Float32Array(0) }]);
  assert.equal(flat.q.step[2], 1);
  assert.equal(toBase64(new Uint8Array([0, 255, 128])), 'AP+A');
});

test('web page: big bodies keep 32-bit indices', () => {
  const nv = 70000;
  const m = packModel([{ name: 'Big', color: '#ffffff', positions: new Float32Array(nv * 3).map((_, i) => i % 7), normals: new Float32Array(nv * 3), indices: new Uint32Array([0, 69999, 1]), edges: new Float32Array(0) }]);
  const bin = Uint8Array.from(Buffer.from(m.bin, 'base64'));
  assert.equal(m.bodies[0].idx[2], 4);
  assert.deepEqual([...new Uint32Array(bin.buffer, m.bodies[0].idx[0], 3)], [0, 69999, 1]);
});

test('web page: one file; nothing in the names, the notes or the script closes its <script>', () => {
  const data = { name: 'Stand </script><script>alert(1)</script>', date: '10/4/2026', q: { min: [0, 0, 0], step: [1, 1, 1] }, bin: '', bodies: [],
    steps: [{ name: 'S', note: 'a </SCRIPT> b \u2028 c', bodies: [], parts: [] }], all: [], trails: true, view: { yaw: 0, pitch: 1, fov: 30, ortho: false },
    colors: { edge: '#15191d', trail: '#7a8794', now: '#f08a24' }, icons: { 'tl-next': '<svg xmlns="http://www.w3.org/2000/svg"></svg>' } };
  const html = buildPageHTML(data, 'var s = "</script>"; window.ok = 1;');
  assert.equal((html.match(/<\/script>/gi) || []).length, 2, 'only the two script tags close');
  assert.match(html, /<title>Stand &lt;\/script&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt; – Build Instructions<\/title>/);
  assert.ok(html.includes('\\u003c/SCRIPT>'), 'the note is kept, its < written as \\u003c');
  assert.ok(!html.includes('\u2028'));
  assert.ok(html.includes('var s = "<\\/script>"'));
  assert.match(html, /prefers-color-scheme:dark/);
  assert.match(html, /<svg class="ico" aria-hidden="true" focusable="false" xmlns/);
  for (const id of ['gl', 'fit', 'where', 'sname', 'first', 'back', 'play', 'next', 'last', 'parts', 'partsHead', 'key', 'keyText', 'noteSec', 'note', 'list', 'nogl', 'vhint']) assert.ok(html.includes(`id="${id}"`), id);
});

test('the web page: faces with appearances of their own as runs of the index list in their colours (0.18)', () => {
  // six triangles: faces 0, 0, 1, 1, 2, 0 — face 1 blue, face 2 red, the rest the body's grey
  const tri = Int32Array.from([0, 0, 1, 1, 2, 0]);
  const apps = new Map([[1, 'blue'], [2, 'red']]);
  const runs = faceRuns(tri, apps, '#888888', (a) => ({ blue: '#1d4e9c', red: '#c4161c' }[a]));
  assert.deepEqual(runs, [[0, 6, '#888888'], [6, 6, '#1d4e9c'], [12, 3, '#c4161c'], [15, 3, '#888888']]);
  assert.equal(runs.reduce((n, r) => n + r[1], 0), tri.length * 3, 'every triangle in one run');
  const positions = new Float32Array(18).map((_, i) => i), normals = new Float32Array(18), indices = Uint16Array.from([...Array(18).keys()]);
  const m = packModel([{ name: 'Plate', color: '#888888', positions, normals, indices, edges: new Float32Array(0), runs }, { name: 'Plain', color: '#888888', positions, normals, indices, edges: new Float32Array(0) }]);
  assert.deepEqual(m.bodies[0].runs, runs);
  assert.equal(m.bodies[1].runs, undefined, 'a body with none carries none');
});
