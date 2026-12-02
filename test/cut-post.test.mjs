// CUT (0.116.0): the plasma's program for a nested sheet (src/shop/post.js writeNestProgram), in the dialect the shop's
// table reads: G90 G70, one modal feed, X and Y on every move at three decimals with no spaces, M03 pierce on a vertex
// of the contour, no lead-ins unless asked, G02 / G03 with I J from the arc's start to its centre, a full circle as one
// block with no end point, holes counter-clockwise before their outline (clockwise), no kerf compensation, inside-out,
// a separation cut last on coil, park, M30. The program is read back by SHOP's own reader (src/shop/gcode.js) and its
// checks pass. Made-up parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeNestProgram, cutOrder } from '../src/shop/post.js';
import { parseGcode, analyzeProgram } from '../src/shop/gcode.js';
import { sheetProgram, sheetDXF, reportJob, labelsJob, programName, placedParts } from '../src/cut/output.js';
import { machineOf } from '../src/cut/doc.js';
import { normalizePart } from '../src/cut/geom.js';
import { readDXF } from '../src/io/dxf.js';

/** A plate 10 x 6 with a rounded corner (r 1) and two holes, placed at (x, y). */
function plate(x, y) {
  return {
    name: 'Plate',
    outer: { pts: [[x, y], [x + 9, y], [x + 10, y + 1], [x + 10, y + 6], [x, y + 6]], b: [0, Math.tan(Math.PI / 8), 0, 0, 0] },
    holes: [{ circle: [x + 3, y + 3, 1] }, { pts: [[x + 6, y + 2], [x + 8, y + 2], [x + 8, y + 4], [x + 6, y + 4]], b: [0, 0, 0, 0] }],
  };
}
const MOVE = /^(G00|G01)X-?\d+\.\d{3}Y-?\d+\.\d{3}$/;
const ARC = /^(G02|G03)X-?\d+\.\d{3}Y-?\d+\.\d{3}I-?\d+\.\d{3}J-?\d+\.\d{3}$/;
const CIRCLE = /^(G02|G03)I-?\d+\.\d{3}J-?\d+\.\d{3}$/;

test('the dialect: header, one feed, every line a move with X Y at three decimals, arcs with I J, park, M30, no kerf words', () => {
  const text = writeNestProgram([plate(1, 1), plate(13, 1)], { feed: 175, park: [120, 0] });
  const lines = text.trim().split('\n');
  assert.deepEqual(lines.slice(0, 3), ['G90', 'G70', 'F175'], 'G90 G70 and one modal feed first');
  assert.equal(lines.filter((l) => /^F/.test(l) || /F\d/.test(l.slice(1))).length, 1, 'one F word in the whole program');
  assert.deepEqual(lines.slice(-2), ['G00X120.000Y0.000', 'M30'], 'park at X120 Y0, then M30');
  for (const l of lines.slice(3, -2)) assert.ok(l === 'M03' || l === 'M05' || MOVE.test(l) || ARC.test(l) || CIRCLE.test(l), `a line of the dialect: "${l}"`);
  assert.ok(!/G4[0-2]|G9[1]|\s/.test(lines.join('')), 'no kerf compensation, no incremental mode, no spaces');
  assert.equal(lines.filter((l) => l === 'M03').length, 6, 'a pierce a contour: 2 parts x (outline + 2 holes)');
  assert.equal(lines.filter((l) => l === 'M03').length, lines.filter((l) => l === 'M05').length, 'every pierce turned off');
  assert.equal(lines.filter((l) => CIRCLE.test(l)).length, 2, 'each round hole one block with no end point');
  assert.equal(lines.filter((l) => /^G03I/.test(l)).length, 2, 'holes counter-clockwise (G03)');
  // the rounded corner: walked clockwise on the outline, a G02 whose centre is 1 from its start
  const arc = lines.find((l) => /^G02X/.test(l));
  assert.ok(arc, 'the outline\'s arc is a G02 (clockwise)');
  const m = /I(-?[\d.]+)J(-?[\d.]+)/.exec(arc);
  assert.ok(Math.abs(Math.hypot(Number(m[1]), Number(m[2])) - 1) < 1e-3, `I J from its start to its centre: radius 1 (${arc})`);
  // every pierce lands on a vertex of what it cuts: the G00 before M03 is the contour's first point and where it closes
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== 'M03') continue;
    const at = lines[i - 1].replace('G00', '');
    let j = i + 1;
    while (lines[j] !== 'M05') j++;
    const last = lines[j - 1];
    assert.ok(CIRCLE.test(lines[i + 1]) || last.includes(at), `the contour closes where it was pierced (${at} … ${last})`);
  }
});

test('read back by SHOP\'s reader: compact dialect, holes first, no rapids over cut parts, nothing open, no double cuts', () => {
  const text = writeNestProgram([plate(1, 1), plate(13, 1), plate(1, 9)], { feed: 175, park: [120, 0] });
  const parsed = parseGcode(text);
  assert.equal(parsed.dialect, 'compact', 'read as the compact dialect');
  assert.deepEqual(parsed.warnings, [], 'read without a word of warning');
  const a = analyzeProgram(parsed, { sheet: { x: 0, y: 0, w: 120, h: 60 }, feed: 175 });
  const bad = a.checks.filter((c) => c.sev === 'error' || c.sev === 'warn');
  assert.deepEqual(bad.map((c) => `${c.id}: ${c.text}`), [], 'every check passes');
  assert.equal(a.stats.parts, 3, 'three parts');
  assert.equal(a.stats.holes, 6, 'six holes');
});

test('inside-out: a part in another part\'s hole is cut before that hole; a separation cut last on coil', () => {
  const ring = { name: 'Ring', outer: { circle: [20, 20, 10] }, holes: [{ circle: [20, 20, 7] }] };
  const disc = { name: 'Disc', outer: { circle: [20, 20, 6] }, holes: [] };
  const far = { name: 'Square', outer: [[40, 5], [50, 5], [50, 15], [40, 15]], holes: [] };
  assert.deepEqual(cutOrder([ring, disc, far]), [1, 2, 0], 'the disc in the ring\'s hole first, then right to left');
  const text = writeNestProgram([ring, disc, far], { feed: 150, park: [120, 0], sheetH: 60, separationX: 50.125 });
  const lines = text.trim().split('\n');
  const discAt = lines.indexOf('G00X26.000Y20.000'), holeAt = lines.indexOf('G00X27.000Y20.000'), ringAt = lines.indexOf('G00X30.000Y20.000');
  assert.ok(discAt >= 0 && discAt < holeAt && holeAt < ringAt, `disc, then the ring's hole, then its outline (${discAt}, ${holeAt}, ${ringAt})`);
  assert.deepEqual(lines.slice(-6), ['G00X50.125Y0.000', 'M03', 'G01X50.125Y60.000', 'M05', 'G00X120.000Y0.000', 'M30'], 'the separation cut across the coil last, then park');
  const a = analyzeProgram(parseGcode(text), { sheet: { x: 0, y: 0, w: 51, h: 60 } });
  assert.ok(/Separation cut at X=50.125/.test(a.checks.find((c) => c.id === 'separation')?.title || ''), `the reader finds the separation cut (${a.checks.find((c) => c.id === 'separation')?.text})`);
  assert.ok(!a.checks.some((c) => c.sev === 'error'), 'nothing wrong');
});

test('lead-ins and lead-outs (off on the plasma) start and end in the scrap when asked', () => {
  const sq = { name: 'S', outer: [[10, 10], [20, 10], [20, 20], [10, 20]], holes: [{ pts: [[13, 13], [17, 13], [17, 17], [13, 17]], b: [0, 0, 0, 0] }] };
  const off = writeNestProgram([sq], { feed: 100 });
  assert.ok(off.includes('G00X10.000Y10.000\nM03\nG01'), 'by default the pierce is the contour\'s corner');
  const on = writeNestProgram([sq], { feed: 100, leadIn: 0.25, leadOut: 0.125 }).trim().split('\n');
  const outerPierce = on[on.lastIndexOf('M03') - 1];
  const [, x, y] = /X(-?[\d.]+)Y(-?[\d.]+)/.exec(outerPierce).map(Number);
  assert.ok(x < 10 || y < 10, `the outline's lead-in starts outside the part (${outerPierce})`);
  const holePierce = on[on.indexOf('M03') - 1];
  const [, hx, hy] = /X(-?[\d.]+)Y(-?[\d.]+)/.exec(holePierce).map(Number);
  assert.ok(hx > 13 && hx < 17 && hy > 13 && hy < 17, `the hole's lead-in starts inside the hole (${holePierce})`);
});

test('a nested sheet\'s program, DXF, report and labels: the machine\'s feed for the material, the laser refused', () => {
  const g = new Map([['p', normalizePart({ outer: { pts: [[0, 0], [10, 0], [10, 6], [0, 6]], b: [0, 1, 0, 0] }, holes: [{ circle: [3, 3, 1] }] })]]);
  const nest = {
    id: 'n1', key: 'galv|0.0598', material: 'galv', T: 0.0598, gauge: '16', machine: 'plasma', settings: { gap: 0.25, margin: 0.125 },
    sheets: [{ stock: { id: 'coil60', name: 'Coil', kind: 'coil', w: 118, h: 60 }, length: 23.375, placed: [{ id: 'p', n: 0, x: 0.125, y: 0.125, a: 0 }, { id: 'p', n: 1, x: 13.25, y: 0.125, a: 0 }], area: 1, used: 1, util: 0.5 }],
    left: [], util: 0.5,
  };
  const m = machineOf({}, 'plasma');
  const r = sheetProgram(nest, 0, (id) => g.get(id), m);
  assert.ok(r.text.startsWith('G90\nG70\nF175\n'), `the feed for 16 ga galvanized from the machine data (${r.feed})`);
  assert.ok(Math.abs(r.separationX - (13.25 + 13 + 0.125)) < 1e-9, `coil: the separation cut 1/8 past the farthest part (${r.separationX})`);
  assert.throws(() => sheetProgram(nest, 0, (id) => g.get(id), machineOf({}, 'laser')), /no post chosen/, 'the laser writes nothing until it is set up');
  const own = machineOf({ cutMachines: { plasma: { feeds: { galv: [[0.0598, 190]] } } } }, 'plasma');
  assert.ok(sheetProgram(nest, 0, (id) => g.get(id), own).text.includes('\nF190\n'), 'the shop\'s own feed counts over the data file\'s');
  const dxf = readDXF(sheetDXF(nest, 0, (id) => g.get(id), () => 'Plate'));
  assert.ok(dxf.entities.some((e) => e.layer === 'SHEET'), 'the sheet outline');
  assert.equal(dxf.entities.filter((e) => e.layer === 'CUT' && e.type === 'circle').length, 2, 'the holes as circles');
  assert.ok(dxf.entities.some((e) => e.layer === 'CUT' && e.type === 'polyline' && e.bulges.some((b) => b !== 0)), 'the outlines keep their arcs as bulges');
  assert.equal(dxf.entities.filter((e) => e.type === 'text').length, 2, 'each part\'s name');
  assert.equal(programName('Bench Job', nest, 0), 'Bench Job Galvanized steel 16 ga S1.cnc');
  const rep = reportJob([{ nest, sheets: [0] }], { docName: 'Bench Job', geomOf: (id) => g.get(id), nameOf: () => 'Plate', machineLabel: m.label });
  assert.equal(rep.sheets, 1);
  assert.ok(rep.html.includes('SHEET REPORT') && rep.html.includes('Bench Job Galvanized steel 16 ga S1.cnc') && rep.html.includes('50.0%') && rep.html.includes('<svg'), 'the page: title, program name, utilization, the picture');
  assert.ok(/<td>Plate<\/td><td class="n">2<\/td>/.test(rep.html), 'the part with its count');
  const lab = labelsJob([{ nest, sheets: [0] }], { docName: 'Bench Job', nameOf: () => 'Plate', qtyOf: () => 2 });
  assert.equal(lab.labels, 2, 'a label a part cut');
  assert.ok(lab.html.includes('Bench Job') && lab.html.includes('Qty 2'), 'name, job and quantity on it');
  assert.equal(placedParts(nest, 0, (id) => g.get(id)).length, 2);
});
