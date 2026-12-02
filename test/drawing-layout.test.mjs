// (0.118.0 c118v) A part drawing's sheet laid out through AI control (the drawing_layout tool) and the GUI: the pure pieces
// (room on the paper, who is in the way, a section line from a plane, the way a section looks, a child view's bodies),
// the heading that does not repeat the project, an auxiliary view's own scale, the SCALE line under a section or detail
// as a switch of its own, a bold note, and the tool's schema. Made-up parts only (a 6 ft x 4 ft steel skid, 1/4 in deck).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bodiesFrom, freeSpot, inTheWay, overlapping, planeCutLine, towardOf, PAPER_WAYS, scaleFromWords, boxesMeet } from '../src/drawings/layoutops.js';
import { headingOf, newDrawing, buildSheet, scaleOf, newTitle } from '../src/drawings/model.js';
import { renderSheetSVG } from '../src/drawings/render.js';
import { TOOLS, SERVER_INSTRUCTIONS } from '../src/automation/tools.js';
import { TOOL_CALLS as API_MAP } from '../src/scripting/apimap.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const read = (p) => fs.readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');

test('the heading: a title that starts with the project is not given the project twice', () => {
  assert.equal(headingOf('P1', 'P1 SKID 03'), 'P1 SKID 03');
  assert.equal(headingOf('p1', 'P1 Skid 03'), 'P1 SKID 03');
  assert.equal(headingOf('P1', 'SKID 03'), 'P1 SKID 03');
  assert.equal(headingOf('P1', 'P1'), 'P1');
  assert.equal(headingOf('P1', 'P10 SKID'), 'P1 P10 SKID', 'only the whole word counts');
  assert.equal(headingOf('', 'SKID'), 'SKID');
  assert.equal(headingOf('JOB 1042', ''), 'JOB 1042');
  assert.equal(newDrawing({ project: 'P1', title: 'P1 SKID 03' }).heading, 'P1 SKID 03');
  assert.equal(newTitle({ project: 'P1', title: 'P1 SKID 03' }).title, 'P1 SKID 03', 'the title block\'s own fields are kept as given');
});

test('freeSpot: the nearest clear spot inside the bounds, null when the box cannot fit', () => {
  const bounds = [0, 0, 10, 10];
  const c = freeSpot({ bounds, obstacles: [], size: [2, 2], prefer: [5, 5] });
  assert.deepEqual(c, [5, 5]);
  // a block in the middle: the spot moves off it, gap clear
  const c2 = freeSpot({ bounds, obstacles: [[3, 3, 7, 7]], size: [2, 2], prefer: [5, 5], gap: 0.25 });
  assert.ok(c2, 'there is room round the block');
  const b = [c2[0] - 1, c2[1] - 1, c2[0] + 1, c2[1] + 1];
  assert.ok(!boxesMeet(b, [3, 3, 7, 7], 0.25 - 1e-9), `clear of the block (${c2})`);
  assert.ok(b[0] >= 0 && b[1] >= 0 && b[2] <= 10 && b[3] <= 10, 'inside the bounds');
  assert.equal(freeSpot({ bounds, obstacles: [], size: [11, 2] }), null, 'wider than the bounds');
  assert.equal(freeSpot({ bounds, obstacles: [[0, 0, 10, 10]], size: [1, 1] }), null, 'all taken');
});

test('inTheWay and overlapping name the views', () => {
  const list = [{ label: 'FRONT VIEW', box: [1, 1, 4, 3] }, { label: 'TOP VIEW', box: [1, 4, 4, 6] }, { label: 'ISO VIEW', box: [3.5, 2.5, 6, 5] }];
  assert.deepEqual(inTheWay([4.2, 1, 5, 2.4], list, 0.25), ['FRONT VIEW', 'ISO VIEW']);
  assert.deepEqual(inTheWay([8, 8, 9, 9], list, 0.25), []);
  assert.deepEqual(overlapping(list), [['FRONT VIEW', 'ISO VIEW'], ['TOP VIEW', 'ISO VIEW']]);
});

test('planeCutLine: a plane seen edge on makes a line across the view; one that is not is refused in words', () => {
  // a top view (looking down): x right, y up
  const top = { d: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] };
  const r = planeCutLine(top, [36, 24, 2], [1, 0, 0], [0, 0, 72, 48]);
  assert.ok(!r.why, r.why);
  near(r.a[0], 36); near(r.b[0], 36);
  assert.ok(Math.min(r.a[1], r.b[1]) < 0 && Math.max(r.a[1], r.b[1]) > 48, `it runs past the skid both ends (${r.a}, ${r.b})`);
  const tilted = planeCutLine(top, [36, 24, 2], [0, 0, 1], [0, 0, 72, 48]);
  assert.match(tilted.why, /edge on/);
  assert.match(planeCutLine(top, [0, 0, 0], [0, 0, 0], null).why, /normal/);
  assert.match(planeCutLine(top, [500, 24, 0], [1, 0, 0], [0, 0, 72, 48]).why, /does not pass through/);
});

test('towardOf: the section is looked at from the side its arrows point away from', () => {
  const a = [36, -5], b = [36, 53];
  const left = towardOf(a, b, PAPER_WAYS.left);
  assert.ok(left.toward[0] > 36, 'looking left: seen from the right');
  const right = towardOf(a, b, PAPER_WAYS.right);
  assert.ok(right.toward[0] < 36, 'looking right: seen from the left');
  assert.match(towardOf(a, b, PAPER_WAYS.up).why, /along the cut line/);
  assert.match(towardOf(a, a, PAPER_WAYS.left).why, /on each other/);
});

test('bodiesFrom: a view made off a base view of some bodies shows those bodies; a plain one adds nothing', () => {
  const sheet = { views: [{ id: 'b', type: 'base', bodies: ['frame'] }, { id: 'p', type: 'projected', parent: 'b' }, { id: 'q', type: 'base' }] };
  assert.deepEqual(bodiesFrom(sheet, sheet.views[1]), { bodies: ['frame'] });
  assert.deepEqual(bodiesFrom(sheet, sheet.views[2]), {});
  const copy = bodiesFrom(sheet, sheet.views[0]).bodies;
  copy.push('x');
  assert.deepEqual(sheet.views[0].bodies, ['frame'], 'a copy, not the parent\'s list');
});

test('scaleFromWords: 1:4, 2:1, 1/4, an architectural scale and numbers', () => {
  assert.equal(scaleFromWords('1:4'), 0.25);
  assert.equal(scaleFromWords('2:1'), 2);
  assert.equal(scaleFromWords('1/4'), 0.25);
  near(scaleFromWords('3/4" = 1\'-0"'), 0.75 / 12);
  assert.equal(scaleFromWords(0.5), 0.5);
  assert.equal(scaleFromWords('big'), null);
  assert.equal(scaleFromWords(0), null);
  assert.equal(scaleFromWords(-1), null);
});

test('an auxiliary view keeps a scale of its own; without one it follows its parent', () => {
  const sheet = { views: [{ id: 'b', type: 'base', scale: 0.25 }, { id: 'a', type: 'aux', parent: 'b' }, { id: 'a2', type: 'aux', parent: 'b', scale: 0.125 }, { id: 'p', type: 'projected', parent: 'b', scale: 2 }] };
  assert.equal(scaleOf(sheet, sheet.views[1]), 0.25);
  assert.equal(scaleOf(sheet, sheet.views[2]), 0.125);
  assert.equal(scaleOf(sheet, sheet.views[3]), 0.25, 'a projected view still follows its parent');
});

/** A made-up sheet: a base view, a section of it and a detail, each with its geometry. */
function skidSheet(edit = () => {}) {
  const d = newDrawing({ title: 'SKID' });
  const sh = d.sheets[0];
  sh.views.push({ id: 'f', type: 'base', orient: 'top', scale: 1 / 24, at: [5, 5], label: 'TOP VIEW' });
  sh.views.push({ id: 's', type: 'section', parent: 'f', section: { a: [36, -5], b: [36, 53], toward: [80, 24], letter: 'A' }, at: [9, 5], style: 'visible' });
  sh.views.push({ id: 'd', type: 'detail', parent: 'f', detail: { c: [0, 0], r: 3, letter: 'B' }, scale: 1 / 3, at: [12, 4], label: 'DETAIL B' });
  sh.notes.push({ id: 'n1', at: [1, 2], text: 'FRAMING PLAN', size: 0.25, bold: true }, { id: 'n2', at: [1, 3], text: 'DECK NOT SHOWN', size: 0.125 });
  edit(sh);
  const rect = [0, 0, 72, 0, 72, 48, 0, 48, 0, 0];
  const views = new Map([['f', { center: [36, 24], bbox: [0, 0, 72, 48], curves: { visible: [rect], hidden: [], tangent: [], hatch: [], bend: [] } }], ['s', { center: [24, 2], bbox: [0, 0, 48, 4.25], curves: { visible: [[0, 0, 48, 0, 48, 4.25, 0, 4.25, 0, 0]], hidden: [], tangent: [], hatch: [], bend: [] } }]]);
  return buildSheet(d, 0, { views, items: new Map(), parts: new Map() });
}

test('the SCALE line under a section and a detail label: on unless turned off, a switch apart from the label', () => {
  const m = skidSheet();
  assert.equal(m.views.find((v) => v.id === 's').sublabel, 'SCALE 1:24');
  assert.equal(m.views.find((v) => v.id === 'd').sublabel, 'SCALE 1:3');
  assert.equal(m.views.find((v) => v.id === 'f').sublabel, '', 'a base view: off unless turned on');
  const off = skidSheet((sh) => { sh.views[1].showScale = false; sh.views[2].showScale = false; sh.views[0].showScale = true; });
  const s = off.views.find((v) => v.id === 's'), dd = off.views.find((v) => v.id === 'd');
  assert.equal(s.sublabel, ''); assert.equal(s.label, 'SECTION A-A', 'the label stays');
  assert.equal(dd.sublabel, ''); assert.equal(dd.label, 'DETAIL B');
  assert.equal(off.views.find((v) => v.id === 'f').sublabel, 'SCALE 1:24');
  const hidden = skidSheet((sh) => { sh.views[1].showLabel = false; });
  assert.equal(hidden.views.find((v) => v.id === 's').sublabel, '', 'no label: no scale line either');
});

test('a bold note is drawn bold on the sheet (a heading on a part\'s sheet); a plain one is not', () => {
  const m = skidSheet();
  assert.equal(m.notes.find((n) => n.id === 'n1').bold, true);
  assert.equal(m.notes.find((n) => n.id === 'n2').bold, undefined);
  const svg = renderSheetSVG(m);
  const g1 = svg.slice(svg.indexOf('data-id="n1"'), svg.indexOf('</g>', svg.indexOf('data-id="n1"')));
  const g2 = svg.slice(svg.indexOf('data-id="n2"'), svg.indexOf('</g>', svg.indexOf('data-id="n2"')));
  assert.match(g1, /font-weight="bold"[^>]*>FRAMING PLAN</);
  assert.doesNotMatch(g2, /font-weight/);
});

test('the drawing_layout tool: its actions, words and units; aux_view takes a scale; the scripting API has it', () => {
  const t = TOOLS.find((x) => x.name === 'drawing_layout');
  assert.ok(t, 'listed');
  const P = t.inputSchema.properties;
  assert.deepEqual(P.action.enum, ['list', 'add_view', 'edit_view', 'delete_view', 'balloon', 'title_block', 'note']);
  assert.deepEqual(P.kind.enum, ['base', 'projected', 'section', 'detail']);
  assert.deepEqual(P.op.enum, ['add', 'edit', 'delete', 'auto']);
  assert.deepEqual(P.height.enum, [0.1, 0.125, 0.18, 0.25, 0.5]);
  for (const k of ['at_paper', 'scale', 'label', 'show_label', 'show_scale', 'label_at', 'hide_bodies', 'show_bodies', 'with_dependents', 'through', 'plane', 'look', 'center', 'radius', 'letter', 'component', 'bodies', 'item', 'body', 'point', 'fields', 'bold']) assert.ok(P[k], k);
  for (const w of ['paper inches', 'y DOWN', 'hideBodies', 'one undo step', 'logo', 'drawn', 'SCALE 1:2', 'refused']) assert.ok(t.description.includes(w), `the description says ${w}`);
  assert.match(SERVER_INSTRUCTIONS, /drawing_layout lists it and lays it out/);
  const sym = TOOLS.find((x) => x.name === 'drawing_symbols');
  assert.ok(sym.inputSchema.properties.scale.anyOf.some((x) => x.type === 'string'), 'aux_view scale as words');
  assert.match(sym.description, /naming the views in its way/);
  assert.ok(API_MAP['drawings.layout'], 'almost.drawings.layout');
  assert.deepEqual(API_MAP['drawings.layout']({ action: 'list' }), ['drawing_layout', { action: 'list' }]);
  assert.match(read('src/scripting/almost.d.ts'), /function layout\(options: object\)/);
  // the method is the renderer's, and it reads the design (it waits for the geometry engine)
  assert.match(read('src/automation/api.js'), /NEEDS_ENGINE\.add\('drawing_layout'\)/);
  assert.match(read('src/automation/api.js'), /Automation\.prototype\.drawing_layout = /);
});

test('the GUI says the same: Bold in the text window, the SCALE line switch under sections and details, an auxiliary view\'s scale, Contents in Base View', () => {
  const src = read('src/drawings/commands.js');
  assert.match(src, /h\('label', null, 'Bold'\), bold/);
  assert.match(src, /const secDet = v\.type === 'section' \|\| v\.type === 'detail' \|\| v\.type === 'ductsection';/);
  assert.match(src, /els\.showScale\.checked = secDet \? v\.showScale !== false : !!v\.showScale/);
  assert.match(src, /if \(v\.type === 'aux' \|\| v\.type === 'section'\) \{\n    els\.scale = /); // (c118y: a section's too)
  assert.match(src, /dlg\.dropdown\('contents', 'Contents', viewContents\(app\), ''\)/);
  // a projected / section / auxiliary view made off a parent of some bodies shows those
  assert.match(src, /side, at: \[0, 0\], label: sideTitle\(side\), \.\.\.bodiesFrom\(sh, parent\)/);
  assert.match(read('src/drawings/shopcmds.js'), /label: 'AUXILIARY VIEW', \.\.\.bodiesFrom\(sh, parent\)/);
});

// (0.118.0 c118v follow-up) Auto Balloon: clear of every other view, the title block, the tables and notes
test('balloonSpot: a balloon goes clear of the other views and what stands on the sheet, its leader off them where it can', async () => {
  const { balloonSpot, segHitsBox } = await import('../src/drawings/layoutops.js');
  assert.equal(segHitsBox([0, 0], [10, 0], [4, -1, 5, 1]), true);
  assert.equal(segHitsBox([0, 0], [10, 0], [4, 1, 5, 2]), false);
  assert.equal(segHitsBox([0, 0], [3, 0], [4, -1, 5, 1]), false, 'stops short of the box');
  // a 3 x 0.2 front view at 2.5..5.5, 6.9..7.1 with an auxiliary view right under it and a side view to its right
  const around = [2.5, 6.9, 5.5, 7.1];
  const aux = [3.25, 7.6, 4.75, 8.6], side = [6.2, 6.9, 8.2, 7.1], tb = [9.1, 9, 16.6, 10.6];
  const want = [4, 7.7]; // straight under the deck's middle: on the auxiliary view
  const p = balloonSpot({ want, target: [4, 7.0], around, obstacles: [aux, side, tb], leaderAvoid: [aux, side], bounds: [0.375, 0.375, 16.625, 10.625] });
  assert.ok(p, 'a spot');
  const b = [p[0] - 0.18, p[1] - 0.18, p[0] + 0.18, p[1] + 0.18];
  for (const o of [aux, side, tb]) assert.ok(!boxesMeet(b, o, 0), `clear of ${o} (${p})`);
  assert.ok(![aux, side].some((o) => segHitsBox([4, 7.0], p, o, 0.02)), `its leader crosses neither view (${p})`);
  assert.ok(Math.hypot(p[0] - want[0], p[1] - want[1]) < 2, `still near where it was wanted (${p})`);
  // the balloons already there are kept apart
  const q = balloonSpot({ want: p, target: [4, 7.0], around, obstacles: [aux, side, tb], leaderAvoid: [aux, side], taken: [p], bounds: [0.375, 0.375, 16.625, 10.625] });
  assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1]) >= 0.36 + 0.06 - 1e-9, `a second one beside the first, not on it (${q})`);
  // nothing free at all: null
  assert.equal(balloonSpot({ want, target: null, around, obstacles: [[0, 0, 20, 20]], bounds: [0, 0, 20, 20] }), null);
});

test('Auto Balloon (GUI and drawing_layout "auto") places each balloon with balloonSpot among what stands on the sheet', () => {
  const src = read('src/drawings/commands.js');
  assert.match(src, /const room = paperRoom\(w, v\);/);
  assert.match(src, /balloonSpot\(\{ want: o\.pos, target: t, around: rect, obstacles: room\.obstacles, leaderAvoid: room\.leaderAvoid, taken, bounds: room\.bounds \}\)/); // (c118y: the dimensions and captions too)
});
