// src/jdtakeoff/engine/layers.js: every line and word on a sheet given a class, from the PDF's own layers, from what
// the engine read, and from the pen and the geometry of the rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPage, classOfLayerName, layerTree, layerShown, LAYER_IDS } from '../src/jdtakeoff/engine/layers.js';

/** A little page builder: lines in sheet points, each a path of its own (the way a model export draws). */
function pageOf() {
  const pg = { view: [0, 0, 600, 400], paths: [], segs: [], curves: [], glyphs: [], images: [] };
  const words = [];
  const line = (x1, y1, x2, y2, { w = 0.24, color = '#000000', oc = null, dash = null } = {}) => {
    const pi = pg.paths.length;
    pg.paths.push({ s: pg.segs.length, n: 1, c0: pg.curves.length, nc: 0, closed: false, paint: 's', w, color, fill: null, dash, oc });
    pg.segs.push({ x1, y1, x2, y2, p: pi });
    return pi;
  };
  const arc = (cx, cy, r, { w = 0.24, color = '#979797' } = {}) => {
    const pi = pg.paths.length;
    pg.paths.push({ s: pg.segs.length, n: 0, c0: pg.curves.length, nc: 4, closed: true, paint: 's', w, color, fill: null, dash: null, oc: null });
    const k = 0.5523 * r;
    pg.curves.push({ q: [cx + r, cy, cx + r, cy + k, cx + k, cy + r, cx, cy + r], p: pi }, { q: [cx, cy + r, cx - k, cy + r, cx - r, cy + k, cx - r, cy], p: pi }, { q: [cx - r, cy, cx - r, cy - k, cx - k, cy - r, cx, cy - r], p: pi }, { q: [cx, cy - r, cx + k, cy - r, cx + r, cy - k, cx + r, cy], p: pi });
    return pi;
  };
  const quarter = (cx, cy, r, { w = 0.24, color = '#979797' } = {}) => {
    const pi = pg.paths.length;
    pg.paths.push({ s: pg.segs.length, n: 0, c0: pg.curves.length, nc: 1, closed: false, paint: 's', w, color, fill: null, dash: null, oc: null });
    const k = 0.5523 * r;
    pg.curves.push({ q: [cx + r, cy, cx + r, cy + k, cx + k, cy + r, cx, cy + r], p: pi });
    return pi;
  };
  const fill = (x0, y0, x1, y1, color) => {
    const pi = pg.paths.length;
    pg.paths.push({ s: pg.segs.length, n: 4, c0: pg.curves.length, nc: 0, closed: true, paint: 'f', w: 0, color: null, fill: color, dash: null, oc: null });
    pg.segs.push({ x1: x0, y1: y0, x2: x1, y2: y0, p: pi }, { x1, y1: y0, x2: x1, y2: y1, p: pi }, { x1, y1, x2: x0, y2: y1, p: pi }, { x1: x0, y1, x2: x0, y2: y0, p: pi });
    return pi;
  };
  const word = (t, cx, cy, size = 6, ang = 0) => {
    const w = { t, cx, cy, x0: cx - t.length * size * 0.3, x1: cx + t.length * size * 0.3, y0: cy - size / 2, y1: cy + size / 2, size, ang, dx: 1, dy: 0, gi: [] };
    words.push(w);
    return w;
  };
  return { pg, words, line, arc, quarter, fill, word, page: () => ({ n: 1, pg, words, lines: [], sheet: { views: [], titleBox: null, numberBox: null } }) };
}

test('the PDF\'s own layer names say what things are (AIA / NCS names)', () => {
  assert.equal(classOfLayerName('A-WALL'), 'arch.wall');
  assert.equal(classOfLayerName('A-DOOR'), 'arch.door');
  assert.equal(classOfLayerName('A-GLAZ'), 'arch.window');
  assert.equal(classOfLayerName('M-HVAC-DUCT'), 'duct');
  assert.equal(classOfLayerName('S-GRID'), 'grid');
  assert.equal(classOfLayerName('A-ANNO-DIMS'), 'dim');
  assert.equal(classOfLayerName('P-SANR-PIPE'), 'pipe');
  assert.equal(classOfLayerName('G-ANNO-TTLB'), 'sheet.titleblock');
  assert.equal(classOfLayerName('Furniture'), 'arch.fixture');
  assert.equal(classOfLayerName(''), null);
});

test('tier 1: a path on a named layer takes the layer\'s class before anything else', () => {
  const b = pageOf();
  const wall = b.line(10, 10, 300, 10, { color: '#000000', oc: 'oc1' });
  const duct = b.line(10, 50, 300, 50, { w: 1.2, oc: 'oc2' });
  const L = classifyPage(b.page(), { ocg: new Map([['oc1', 'A-WALL'], ['oc2', 'M-HVAC-DUCT']]) });
  assert.equal(LAYER_IDS[L.paths[wall]], 'arch.wall');
  assert.equal(LAYER_IDS[L.paths[duct]], 'duct');
  assert.equal(L.tier.ocg, 2);
});

test('tier 2: duct-pen lines on a run take its system; one near no run is "not read"; a device\'s box is a device', () => {
  const b = pageOf();
  // a plan view 0..600 x 0..400 at 12 pt/ft; a 12" SA run along y = 200 from x = 100 to x = 400: walls at y = 194 and 206
  const top = b.line(100, 206, 400, 206, { w: 1.2 });
  const bot = b.line(100, 194, 400, 194, { w: 1.2 });
  const stray = b.line(100, 100, 400, 100, { w: 1.2 });
  const elbow = b.line(402, 206, 406, 210, { w: 1.2 }); // a short piece just past the wall: still the run's
  const devA = b.line(450, 190, 470, 190, { w: 0.84 });
  const devB = b.line(450, 190, 450, 210, { w: 0.84 });
  const plan = { region: [0, 0, 600, 400], ptPerFt: 12, ductWidth: 1.2, devices: [{ x0: 448, y0: 188, x1: 472, y1: 212, cx: 460, cy: 200 }], tags: [], labels: [], rooms: [], vavs: [], keyed: [], marks: [], equipment: [], vavPlaces: [] };
  const design = { runs: [{ id: 'SA-1', sys: 'SA', pts: [[100 / 12, 200 / 12], [400 / 12, 200 / 12]], sizes: [[12, 12]] }] };
  const L = classifyPage(b.page(), { plans: [plan], designs: [design] });
  assert.equal(LAYER_IDS[L.paths[top]], 'duct.SA');
  assert.equal(LAYER_IDS[L.paths[bot]], 'duct.SA');
  assert.equal(LAYER_IDS[L.paths[elbow]], 'duct.SA');
  assert.equal(LAYER_IDS[L.paths[stray]], 'duct.unread');
  assert.equal(LAYER_IDS[L.paths[devA]], 'device');
  assert.equal(LAYER_IDS[L.paths[devB]], 'device');
  const tree = layerTree(L.classes);
  const duct = tree.find((c) => c.id === 'duct');
  assert.equal(duct.n, 4);
  assert.deepEqual(duct.children.map((c) => [c.id, c.n]), [['duct.SA', 3], ['duct.unread', 1]]);
});

test('tier 2: tags, their words and leaders; view titles; the title block; schedules', () => {
  const b = pageOf();
  const w = b.word('12"x10"', 200, 300);
  const leader = b.line(200, 296, 200, 250, { w: 0.24 });
  const title = b.word('FIRST FLOOR PLAN', 100, 20, 10);
  const tbLine = b.line(560, 10, 560, 390, { w: 0.5 });
  const tbWord = b.word('M-101', 580, 30);
  const rule = b.line(20, 350, 120, 350, { w: 0.3 });
  const cell = b.word('VAV-1', 40, 345);
  const page = b.page();
  page.sheet = { views: [{ title: 'FIRST FLOOR PLAN', x0: 0, y0: 40, x1: 540, y1: 400, line: { words: [title] } }], numberBox: [570, 20, 600, 40], titleBox: [570, 50, 600, 70] };
  const plan = { region: [0, 40, 540, 400], ptPerFt: 12, ductWidth: 1.2, devices: [], tags: [], labels: [{ text: '12"x10"', box: [w.x0, w.y0, w.x1, w.y1], at: [200, 250] }], rooms: [], vavs: [], keyed: [], marks: [], equipment: [] };
  const L = classifyPage(page, { plans: [plan], designs: [{ runs: [] }], schedules: [{ page: 1, box: [15, 340, 130, 360] }] });
  assert.equal(LAYER_IDS[L.words[0]], 'tag.size');
  assert.equal(LAYER_IDS[L.paths[leader]], 'tag.size');
  assert.equal(LAYER_IDS[L.words[1]], 'text.title');
  assert.equal(LAYER_IDS[L.paths[tbLine]], 'sheet.titleblock');
  assert.equal(LAYER_IDS[L.words[2]], 'sheet.titleblock');
  assert.equal(LAYER_IDS[L.paths[rule]], 'sheet.table');
  assert.equal(LAYER_IDS[L.words[3]], 'text.table');
});

test('tier 3: grey walls in pairs, a door arc with its leaf, a window across a wall, fixtures, a grid with its bubble, a white mask, dimension text', () => {
  const b = pageOf();
  const grey = { color: '#979797' };
  const wallA = b.line(20, 100, 300, 100, grey);
  const wallB = b.line(20, 106, 300, 106, grey);
  const win1 = b.line(150, 100, 150, 106, grey);
  const win2 = b.line(170, 100, 170, 106, grey);
  const door = b.quarter(320, 106, 30, grey);
  const leaf = b.line(320, 106, 320, 136, grey);
  const fx = [b.line(400, 300, 420, 300, grey), b.line(420, 300, 420, 320, grey), b.line(420, 320, 400, 320, grey), b.line(400, 320, 400, 300, grey)];
  const bubble = b.arc(50, 380, 10, grey);
  const bw = b.word('A', 50, 380, 6);
  const gridPieces = [];
  for (let y = 364; y > 40; y -= 24) gridPieces.push(b.line(50, y, 50, y - 12, grey));
  const mask = b.fill(200, 200, 240, 212, '#ffffff');
  const dim = b.word("12'-6\"", 220, 206, 5);
  const dimLine = b.line(190, 200, 250, 200, { w: 0.24 });
  const page = b.page();
  const L = classifyPage(page, { plans: [{ region: [0, 0, 600, 400], ptPerFt: 12, ductWidth: 1.2, devices: [], tags: [], labels: [], rooms: [], vavs: [], keyed: [], marks: [], equipment: [] }], designs: [{ runs: [] }] });
  const cls = (pi) => LAYER_IDS[L.paths[pi]];
  assert.equal(cls(wallA), 'arch.wall');
  assert.equal(cls(wallB), 'arch.wall');
  assert.equal(cls(win1), 'arch.window');
  assert.equal(cls(win2), 'arch.window');
  assert.equal(cls(door), 'arch.door');
  assert.equal(cls(leaf), 'arch.door');
  for (const pi of fx) assert.equal(cls(pi), 'arch.fixture');
  assert.equal(cls(bubble), 'grid.bubble');
  assert.equal(LAYER_IDS[L.words[page.words.indexOf(bw)]], 'grid.bubble');
  for (const pi of gridPieces) assert.equal(cls(pi), 'grid.line');
  assert.equal(cls(mask), 'hatch.mask');
  assert.equal(LAYER_IDS[L.words[page.words.indexOf(dim)]], 'text.dim');
  assert.equal(cls(dimLine), 'dim');
  assert.equal(L.tier.other, 0, 'nothing left unclassified');
  assert.ok(L.classes.every((c) => c.n >= 0));
});

test('layerShown: a hidden parent hides its children', () => {
  const hidden = new Set(['arch']);
  assert.equal(layerShown('arch.wall', hidden), false);
  assert.equal(layerShown('arch', hidden), false);
  assert.equal(layerShown('duct.SA', hidden), true);
  assert.equal(layerShown('duct.SA', new Set(['duct.SA'])), false);
});

test('a PDF\'s own layers (a plot with "include layer information"): their names, and each line on its layer', async () => {
  const { openSet } = await import('../src/jdtakeoff/engine/setread.js');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const fs = await import('node:fs');
  const set = await openSet(new Uint8Array(fs.readFileSync(new URL('./fixtures/jdtakeoff/layered.pdf', import.meta.url))), { pdfjs });
  const ocg = await set.layers();
  assert.deepEqual([...ocg.values()].sort(), ['A-WALL', 'M-HVAC-DUCT', 'S-GRID']);
  const p = await set.page(1);
  const on = p.pg.paths.map((q) => (q.oc ? ocg.get(q.oc) : null));
  assert.deepEqual(on, ['A-WALL', 'M-HVAC-DUCT', 'M-HVAC-DUCT', 'S-GRID', null]);
  const L = classifyPage(p, { ocg });
  assert.deepEqual([...L.paths].slice(0, 4).map((c) => LAYER_IDS[c]), ['arch.wall', 'duct', 'duct', 'grid']);
  assert.ok(L.tier.ocg >= 4);
});
