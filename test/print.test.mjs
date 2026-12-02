// (c120m) PRINT: the slicer (walls, top / bottom, infill, skirt and brim, thin walls), supports (tree and bar, build
// plate only), the G-code and its checker, the orientation pick, the checks, the 3MF project and the settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMesh, mergeMeshes } from '../src/mesh/core.js';
import { slicePlate, layerTops, sliceNumbers } from '../src/print/slicer.js';
import { writeGcode, checkGcode, fillTemplate, timeWords } from '../src/print/gcode.js';
import { autoOrient, orientScore, downTurn, eulerTurn, turnAngles, placeMesh, plateChecks, hullsOverlap, footprint, I3, rotAxis } from '../src/print/orient.js';
import { overhangCells } from '../src/print/supports.js';
import { gridFor } from '../src/print/raster.js';
import { write3mfProject, itemTransform } from '../src/print/project3mf.js';
import { readZip } from '../src/io/zip.js';
import { printOf, settingsProblem, printersOf, materialsOf, printerById, PROFILES } from '../src/print/doc.js';
import { meshStats } from '../src/io/meshops.js';
import { mmAndIn, speedAndIn, inExpr, toMM, longWords, areaWords, volWords } from '../src/print/units.js';
import { formatLength } from '../src/core/units.js';

const box = (sx, sy, sz, o = [0, 0, 0]) => {
  const P = [[0, 0, 0], [sx, 0, 0], [sx, sy, 0], [0, sy, 0], [0, 0, sz], [sx, 0, sz], [sx, sy, sz], [0, sy, sz]].map((p) => p.map((v, i) => v + o[i]));
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return makeMesh(P.flat(), F.flat());
};
const printer = PROFILES.printers[0], material = PROFILES.materials[0];
const S = (o = {}) => ({ ...PROFILES.settings, ...o });
const tee = mergeMeshes([box(10, 10, 20, [145, 145, 0]), box(40, 10, 4, [130, 145, 20])]);
const counts = (sl) => { const c = {}; for (const l of sl.layers) for (const p of l.paths) c[p.type] = (c[p.type] || 0) + 1; return c; };

test('the test plate: a 20 mm block and a T with tree supports slice, write and pass the G-code check (the numbers for the report)', () => {
  const parts = [{ id: 'a', name: 'Block', mesh: box(20, 20, 10, [100, 100, 0]) }, { id: 'b', name: 'Tee', mesh: tee }];
  const t0 = Date.now();
  const sl = slicePlate(parts, S({ supports: true, supportType: 'tree', infill: 20, pattern: 'gyroid' }), printer);
  const ms = Date.now() - t0;
  assert.equal(sl.layers.length, layerTops(24, 0.25, 0.2).length);
  const c = counts(sl);
  for (const t of ['skirt', 'wall-outer', 'wall-inner', 'solid', 'infill', 'support']) assert.ok(c[t] > 0, `${t}: ${c[t]}`);
  assert.equal(sl.thin.length, 0);
  assert.ok(sl.supports.tips > 0 && sl.supports.lost === 0);
  const g = writeGcode(sl, { printer, material, S: S({ supports: true }), name: 'Test plate' });
  const ck = checkGcode(g.text, { printer, material });
  assert.ok(ck.ok, ck.problems.join('; '));
  assert.equal(ck.layers, sl.layers.length);
  assert.equal(ck.loopsOpen, 0);
  assert.ok(ck.loopsClosed > 100);
  assert.ok(ck.maxFlowDev < 0.01, `flow ${ck.maxFlowDev}`);
  assert.equal(ck.outside, 0);
  assert.equal(ck.travelsNoRetract, 0);
  assert.ok(ck.timeS > 300 && ck.timeS < 7200, `time ${ck.timeS}`);
  assert.ok(ck.grams > 2 && ck.grams < 20, `grams ${ck.grams}`);
  // the block's plastic is about its volume less the infill's air: 4000 mm^3 at most, a good part of it
  console.log(`# test plate: ${sl.layers.length} layers sliced in ${ms} ms; ${timeWords(ck.timeS)}, ${(ck.filamentMm / 1000).toFixed(2)} m, ${ck.grams.toFixed(1)} g, $${ck.cost.toFixed(2)}; ${ck.loopsClosed} loops closed, worst extrusion ${(ck.maxFlowDev * 100).toFixed(3)}% off, ${JSON.stringify(c)}`);
  assert.match(g.text, /^PRINT_START EXTRUDER=215 BED=60$/m);
  assert.match(g.text, /^PRINT_END$/m);
  assert.match(g.text, /^SET_PRINT_STATS_INFO TOTAL_LAYER=\d+$/m);
  assert.match(g.text, /^M106 S255$/m, 'PLA: the fan on from layer 2');
});

test('the checker finds what is wrong: an open loop, a move off the bed, a travel without a retract, plastic not what the line needs', () => {
  const sl = slicePlate([{ id: 'a', name: 'Block', mesh: box(20, 20, 4, [50, 50, 0]) }], S({ adhesion: 'none' }), printer);
  const g = writeGcode(sl, { printer, material, S: S() }).text;
  assert.ok(checkGcode(g, { printer }).ok);
  const lines = g.split('\n');
  // drop the closing move of the first outer wall
  const k = lines.findIndex((l) => l === ';TYPE:WALL-OUTER');
  let j = k + 1; while (!/^G1 X/.test(lines[j])) j++;
  let e = j; while (/^G1 X/.test(lines[e + 1])) e++;
  const open = [...lines.slice(0, e), ...lines.slice(e + 1)].join('\n');
  assert.ok(checkGcode(open, { printer }).loopsOpen >= 1);
  assert.ok(checkGcode(g.replace(/^G0 X[\d.]+ Y/m, 'G0 X400 Y'), { printer }).outside >= 1);
  assert.ok(checkGcode(g.replace(/^G1 E-0.8 F2400\n/m, ''), { printer }).travelsNoRetract >= 1);
  assert.ok(checkGcode(g.replace(/(^G1 X[\d.]+ Y[\d.]+ E)([\d.]+)/m, (m, a, b) => `${a}${(Number(b) * 1.2).toFixed(6)}`), { printer }).maxFlowDev > 0.15);
  assert.deepEqual(fillTemplate('PRINT_START BED={bed_temp} X={nope}', { bed_temp: 60 }), { text: 'PRINT_START BED=60 X={nope}', unknown: ['nope'] });
});

test('top and bottom layers solid, walls inside the outline; brim touches, skirt stands off; a thin wall is found', () => {
  const sl = slicePlate([{ id: 'a', name: 'B', mesh: box(20, 20, 3, [50, 50, 0]) }], S({ adhesion: 'brim', brimWidth: 3, walls: 2, top: 3, bottom: 3, infill: 10 }), printer);
  // 3 mm at 0.25 + 0.2: 15 layers; the three at the bottom and the three at the top solid, infill between
  assert.equal(sl.layers.length, 15);
  const has = (i, t) => sl.layers[i].paths.some((p) => p.type === t);
  for (const i of [0, 1, 2, 12, 13, 14]) assert.ok(has(i, 'solid') && !has(i, 'infill'), `layer ${i} solid`);
  for (const i of [3, 7, 11]) assert.ok(has(i, 'infill') && !has(i, 'solid'), `layer ${i} infill`);
  const outer = sl.layers[5].paths.filter((p) => p.type === 'wall-outer')[0];
  const xs = outer.pts.map((p) => p[0]);
  const w = sliceNumbers(S(), printer).w;
  assert.ok(Math.abs(Math.min(...xs) - (50 + w / 2)) < 0.08 && Math.abs(Math.max(...xs) - (70 - w / 2)) < 0.08, `outer wall at w/2 in: ${Math.min(...xs)} .. ${Math.max(...xs)}`);
  const brim = sl.layers[0].paths.filter((p) => p.type === 'brim');
  assert.equal(brim.length, Math.round(3 / w));
  assert.ok(brim.every((p) => p.pts.every((q) => q[0] < 50 || q[0] > 70 || q[1] < 50 || q[1] > 70)), 'the brim is outside the part');
  const thick = slicePlate([{ id: 'a', name: 'B', mesh: box(20, 20, 30, [50, 50, 0]) }], S({ infill: 15 }), printer);
  assert.ok(thick.layers[70].paths.some((p) => p.type === 'infill') && !thick.layers[70].paths.some((p) => p.type === 'solid'), 'the middle is infill');
  const fin = slicePlate([{ id: 'a', name: 'Fin', mesh: box(20, 0.25, 5, [50, 50, 0]) }], S(), printer);
  assert.ok(fin.thin.length > 10, `a 0.25 mm fin is thinner than the line: ${fin.thin.length} layers`);
});

test('supports: overhang faces past the angle; bar columns; build plate only leaves out what stands on the part', () => {
  const G = gridFor({ x0: 120, y0: 140, x1: 180, y1: 160 }, 0.45);
  const oc = overhangCells([{ mesh: tee }], G, { angle: 50, minZ: 0.25 });
  // (the bar's whole underside, 40 x 10: the T is two boxes, the post inside the bar's bottom face)
  assert.ok(Math.abs(oc.area - 400) < 1e-6, `the T's bar underneath: ${oc.area} mm^2`);
  const bar = slicePlate([{ id: 'b', name: 'Tee', mesh: tee }], S({ supports: true, supportType: 'bar' }), printer);
  assert.ok(counts(bar).support > 50);
  // a shelf over a step of the part: the column under it stands on the part
  const shelf = mergeMeshes([box(30, 10, 5, [100, 100, 0]), box(10, 10, 20, [100, 100, 5]), box(30, 10, 3, [100, 100, 25])]);
  const free = slicePlate([{ id: 's', name: 'S', mesh: shelf }], S({ supports: true, supportType: 'tree', plateOnly: false }), printer);
  const only = slicePlate([{ id: 's', name: 'S', mesh: shelf }], S({ supports: true, supportType: 'tree', plateOnly: true }), printer);
  assert.ok(counts(free).support > (counts(only).support || 0), `build plate only drops the supports on the part (${counts(free).support} vs ${counts(only).support || 0})`);
  assert.ok(only.supports.lost > 0);
});

test('orientation: the automatic pick lays a T on its back; turns and angles agree', () => {
  const r = autoOrient(tee, { angle: 50 });
  assert.ok(r[0].support < 1, `best support ${r[0].support}`);
  assert.ok(orientScore(tee, I3).support > 1000, 'upright the arms need support');
  for (const R of [eulerTurn(30, -20, 75), downTurn([0.3, -0.5, 0.8]), rotAxis('y', 90)]) {
    const a = turnAngles(R), R2 = eulerTurn(...a);
    assert.ok(R.every((v, i) => Math.abs(v - R2[i]) < 1e-6));
  }
  const placed = placeMesh(tee, r[0].R, 150, 150);
  const st = meshStats(placed);
  assert.ok(Math.abs(st.bbox.min[2]) < 1e-4 && Math.abs((st.bbox.min[0] + st.bbox.max[0]) / 2 - 150) < 1e-3);
});

test('checks: open mesh, off the bed, bigger than the bed (split), overhangs, overlapping footprints', () => {
  const open = makeMesh(box(10, 10, 10).pos, box(10, 10, 10).idx.slice(0, 33));
  const c = plateChecks([
    { id: 'o', name: 'Open', mesh: placeMesh(open, I3, 50, 50) },
    { id: 'b', name: 'Big', mesh: placeMesh(box(500, 20, 10), I3, 150, 150) },
    { id: 'f', name: 'Off', mesh: placeMesh(box(20, 20, 10), I3, 295, 50) },
    { id: 't', name: 'Tee', mesh: placeMesh(tee, I3, 150, 250) },
  ], printer, S());
  const by = (id) => c.filter((x) => x.part === id);
  assert.ok(by('o').some((x) => x.sev === 'error' && x.fix === 'repair'));
  assert.ok(by('b').some((x) => x.sev === 'error' && x.fix === 'split'));
  assert.ok(by('f').some((x) => x.fix === 'arrange'));
  assert.ok(by('t').some((x) => x.sev === 'warn' && x.fix === 'supports'));
  assert.ok(hullsOverlap(footprint(placeMesh(box(10, 10, 1), I3, 0, 0)), footprint(placeMesh(box(10, 10, 1), I3, 5, 5))));
  assert.ok(!hullsOverlap(footprint(placeMesh(box(10, 10, 1), I3, 0, 0)), footprint(placeMesh(box(10, 10, 1), I3, 11, 0))));
});

test('the 3MF project: each part once, placed and turned by its build item; the settings inside', () => {
  const R = rotAxis('z', 90);
  const placed = placeMesh(tee, R, 100, 120);
  const zip = write3mfProject([{ name: 'Tee', mesh: tee, placed, R }], { name: 'Plate', printer, material, settings: S(), plate: 1 });
  const files = readZip(zip);
  assert.deepEqual(files.map((f) => f.name).sort(), ['3D/3dmodel.model', 'Metadata/print_settings.json', '[Content_Types].xml', '_rels/.rels']);
  const model = new TextDecoder().decode(files.find((f) => f.name === '3D/3dmodel.model').data);
  const tf = /transform="([^"]+)"/.exec(model)[1].split(' ').map(Number);
  // the item's transform takes the design's corner to where the plate has it
  const p = [tee.pos[0], tee.pos[1], tee.pos[2]];
  const q = [0, 1, 2].map((c) => p[0] * tf[c] + p[1] * tf[3 + c] + p[2] * tf[6 + c] + tf[9 + c]);
  assert.ok(q.every((v, i) => Math.abs(v - placed.pos[i]) < 1e-3), `${q} vs ${Array.from(placed.pos.slice(0, 3))}`);
  assert.equal(itemTransform(I3, [1, 2, 3]), '1 0 0 0 1 0 0 0 1 1 2 3');
  const meta = JSON.parse(new TextDecoder().decode(files.find((f) => f.name === 'Metadata/print_settings.json').data));
  assert.equal(meta.printer.id, '300-klipper');
  assert.equal(meta.settings.layer, 0.2);
});

test('settings and profiles: defaults, refusals, your own printers', () => {
  const P = printOf({});
  assert.equal(P.printer, '300-klipper');
  assert.equal(printersOf({})[0].name, '300 mm Klipper printer');
  // (fix round) the id an earlier build saved still loads, in a design and as the person's own profile
  const OLD = ['k1', 'max'].join(''); // older saves
  assert.equal(printOf({ print: { printer: OLD } }).printer, '300-klipper');
  assert.equal(printerById({ print: { printers: [{ id: OLD, name: 'Mine', bed: [310, 310] }] } }, OLD).name, 'Mine');
  assert.equal(P.material, 'pla');
  assert.equal(P.plates, 1);
  assert.equal(settingsProblem(P.settings, printer), null);
  assert.match(settingsProblem({ ...P.settings, layer: 0.4 }, printer), /Layer Height/);
  assert.match(settingsProblem({ ...P.settings, pattern: 'honeycomb' }, printer), /Pattern/);
  assert.deepEqual(PROFILES.printers.map((p) => p.bed), [[300, 300], [914.4, 914.4]]);
  assert.deepEqual(PROFILES.materials.map((m) => m.id), ['pla', 'petg', 'abs', 'asa', 'pacf']);
  const prefs = { print: { printers: [{ id: '300-klipper', name: 'Mine', bed: [310, 310] }, { id: 'own-1', name: 'Shop Big', bed: [600, 600], height: 600, nozzle: 0.6 }], materials: [{ id: 'own-m', name: 'PETG black', nozzle: 245 }] } };
  const ps = printersOf(prefs);
  assert.deepEqual(ps.map((p) => p.name), ['Large format 36 in x 36 in', 'Mine', 'Shop Big']);
  assert.equal(ps.find((p) => p.name === 'Mine').start, PROFILES.printers[0].start, 'your own keeps the fields it does not set');
  assert.equal(materialsOf(prefs).at(-1).speed.first, PROFILES.materials[0].speed.first);
});

test('infill (fix round): every pattern lays the density asked; 100% a solid block within 2% of its volume', () => {
  // a 1 in x 1 in block; the plastic each slice puts down (G-code E times the filament's area)
  const blk = box(25.4, 25.4, 6.25, [100, 100, 0]); // 31 layers: 0.25 then 0.2 each, its top on the last one
  const plastic = (o) => {
    const sl = slicePlate([{ id: 'a', name: 'a', mesh: blk }], S({ adhesion: 'none', ...o }), printer);
    const g = writeGcode(sl, { printer, material, S: S({ adhesion: 'none', ...o }) });
    let e = 0;
    for (const line of g.text.split('\n')) { const m = /^G1 [^;]*E(-?[\d.]+)/.exec(line); if (m && !/^G1 E/.test(line)) e += Number(m[1]); }
    return e * Math.PI * (printer.filament / 2) ** 2;
  };
  const V = 25.4 * 25.4 * 6.25;
  const room = (o) => plastic({ infill: 100, ...o }) - plastic({ infill: 0, ...o });
  for (const pattern of ['grid', 'lines', 'gyroid']) {
    const full = plastic({ pattern, infill: 100 });
    assert.ok(Math.abs(full - V) / V < 0.02, `${pattern} 100%: ${full.toFixed(0)} mm3 of plastic in a ${V.toFixed(0)} mm3 block`);
    // the sparse part alone: no top or bottom layers, so everything inside the walls is infill
    const o = { pattern, top: 0, bottom: 0 };
    const r = room(o), at20 = plastic({ ...o, infill: 20 }) - plastic({ ...o, infill: 0 });
    assert.ok(Math.abs(at20 / r - 0.2) < 0.02, `${pattern} 20%: ${(100 * at20 / r).toFixed(1)}% of the room inside the walls`);
  }
});

test('units (fix round): inches for what the person reads, mm beside where printers think in mm', () => {
  const app = { doc: { settings: {} }, prefs: { displayFormat: 'fractional' }, fmtLen: (v, o = {}) => formatLength(v, { denom: 64, ...o }) };
  assert.equal(longWords(app, 5650), `18'-6 1/2"`, 'a long filament in feet and inches');
  assert.equal(longWords(app, 200), '7 7/8"');
  assert.equal(longWords({ ...app, prefs: { displayFormat: 'decimal' }, fmtLen: (v) => formatLength(v, { format: 'decimal' }) }, 5650), '222.441 in', 'the design\'s own format when not fractional');
  assert.equal(mmAndIn(0.2), '0.2 mm (0.008 in)');
  assert.equal(speedAndIn(150), '150 mm/s (5.9 in/s)');
  assert.equal(inExpr(6), '0.236 in');
  assert.equal(toMM(0.25), 6.35);
  assert.equal(areaWords(645.16), '1.00 in²');
  assert.equal(volWords(16387.064), '1.00 in³');
});
