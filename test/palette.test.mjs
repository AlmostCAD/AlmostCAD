// The hub's command palette (Ctrl+K): the search (src/hub/palette-search.js: plain words, the shop's words, initials,
// greyed rows lower, recent picks higher, sections), main's helpers (electron/palette.cjs: what a page may send, the
// recent picks kept, where the box sits) and AlmostCAD's list (src/app/palette.js: where each command lives, a command
// of another workspace, why one cannot run).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { indexEntry, scoreEntry, searchEntries, paletteSections, SYNONYM_GROUPS } from '../src/hub/palette-search.js';
import { commandPlaces, paletteCommands, paletteRun, whyNot } from '../src/app/palette.js';

const require = createRequire(import.meta.url);
const P = require('../electron/palette.cjs');

const cmd = (label, more = {}) => ({ kind: 'command', key: `c:${label}`, id: label.toLowerCase(), label, where: '', keys: '', words: [], enabled: true, ...more });
const ENTRIES = [cmd('Extrude', { where: 'DESIGN › SOLID › CREATE' }), cmd('Edge Flange', { where: 'DESIGN › SHEET METAL › CREATE' }), cmd('Hole'), cmd('Fillet'),
  cmd('Line', { enabled: false, reason: 'Works inside a sketch' }), cmd('Scene Settings'), cmd('Preferences'), cmd('Export Flat Pattern DXF…'), cmd('Delete')];
const IX = ENTRIES.map(indexEntry);
const labels = (q, o) => searchEntries(IX, q, o).map((e) => e.label);

test('search: a word of the name, its start, the shop\'s word, initials', () => {
  assert.equal(labels('extrude')[0], 'Extrude');
  assert.equal(labels('extr')[0], 'Extrude');
  assert.deepEqual(labels('drill'), ['Hole'], 'drill -> Hole');
  assert.ok(labels('round').includes('Fillet'), 'round -> Fillet');
  assert.ok(labels('unfold').includes('Export Flat Pattern DXF…'), 'unfold -> the flat pattern DXF');
  assert.ok(labels('remove').includes('Delete'));
  assert.equal(labels('ef')[0], 'Edge Flange', 'initials');
  assert.deepEqual(labels('xyzzy'), []);
  assert.deepEqual(labels('flange sheet'), ['Edge Flange'], 'every word must match: the name, or where it lives');
});

test('search: a synonym phrase matches only typed whole ("line" is not "red line")', () => {
  const pdf = indexEntry({ key: 'p', label: 'Open AlmostPDF', words: ['pdf', 'markup'] });
  assert.equal(scoreEntry(pdf, 'line'), 0);
  assert.ok(scoreEntry(pdf, 'red line') > 0);
  const ex = indexEntry({ key: 'e', label: 'Export' });
  assert.ok(scoreEntry(ex, 'save as') > 0);
  assert.ok(scoreEntry(ex, 'send out') > 0);
  assert.equal(scoreEntry(ex, 'out'), 0);
  // the first word of a phrase is the weakest match: "write" finds Export, below anything that matches better
  assert.equal(scoreEntry(ex, 'write'), 1);
  const note = indexEntry({ key: 'n', label: 'Write Note' });
  assert.deepEqual(searchEntries([ex, note], 'write').map((e) => e.label), ['Write Note', 'Export']);
  assert.deepEqual(searchEntries([ex], 'write').map((e) => e.label), ['Export'], 'alone, it is the one lit');
});

test('search: greyed below an equal match, a recent pick above, the typed phrase first', () => {
  const ix = [cmd('Line', { enabled: false }), cmd('Line Up the Sheet')].map(indexEntry);
  assert.deepEqual(searchEntries(ix, 'line').map((e) => e.label), ['Line Up the Sheet', 'Line']);
  const ix2 = [cmd('Scene Settings'), cmd('Document Settings')].map(indexEntry);
  assert.deepEqual(searchEntries(ix2, 'settings').map((e) => e.label), ['Document Settings', 'Scene Settings']);
  assert.deepEqual(searchEntries(ix2, 'settings', { recent: ['c:Scene Settings'] }).map((e) => e.label), ['Scene Settings', 'Document Settings']);
  assert.ok(scoreEntry(indexEntry(cmd('Scene Settings')), 'scene settings') > scoreEntry(indexEntry(cmd('Scene Settings')), 'settings scene'));
});

test('sections: nothing typed = Recent, Switch To, Open Recent; typed = the best section first', () => {
  const programs = [{ kind: 'program', key: 'program:jdpdf', label: 'Open AlmostPDF', words: ['pdf'], names: ['AlmostPDF', 'pdf'], enabled: true }];
  const files = [{ kind: 'file', key: 'file:a', label: 'Plate.ac3d', words: [], enabled: true }];
  const commands = [cmd('Export PDF…'), cmd('Extrude')];
  let s = paletteSections({ commands, programs, files }, '', { recent: ['c:Extrude', 'gone'] });
  assert.deepEqual(s.map((x) => [x.head, x.items.map((i) => i.label)]), [['Recent', ['Extrude']], ['Switch To', ['Open AlmostPDF']], ['Open Recent', ['Plate.ac3d']]]);
  s = paletteSections({ commands, programs, files }, 'pdf');
  assert.deepEqual(s.map((x) => x.head), ['Switch To', 'Commands'], 'a program named outright first');
  s = paletteSections({ commands, programs, files }, 'plate');
  assert.deepEqual(s.map((x) => x.head), ['Open Recent']);
  assert.ok(SYNONYM_GROUPS.every((g) => Array.isArray(g) && g.length >= 2));
});

test('main: what a page may send is cleaned; icons that could run something are dropped', () => {
  const list = P.cleanCommands([
    { id: 'extrude', label: 'Extrude', where: 'DESIGN › SOLID', keys: 'E', icon: 'extrude', enabled: true },
    { id: 'extrude', label: 'Extrude again' },
    { id: 'line', label: 'Line', enabled: false },
    { id: '', label: 'No id' }, null, 'x',
    { id: 'evil', label: 'Evil', svg: '<svg onload="alert(1)"></svg>' },
    { id: 'ok', label: 'Ok', svg: '<svg viewBox="0 0 24 24"><path d="M1 1"/></svg>', ws: 'render' },
  ], 'jdcad');
  assert.deepEqual(list.map((c) => c.key), ['jdcad:extrude', 'jdcad:line', 'jdcad:evil', 'jdcad:render/ok']);
  assert.equal(list[1].reason, 'Not available right now', 'a greyed row always says why');
  assert.equal(list[2].svg, '');
  assert.ok(list[3].svg.startsWith('<svg'));
  assert.equal(P.cleanSvg('<svg><a href="https://x">x</a></svg>'), '');
  assert.equal(P.cleanSvg('<svg><script>1</script></svg>'), '');
});

test('main: recent picks per program, newest first, at most eight; the box near the top, centred', () => {
  let m = P.cleanPaletteMemo({ recent: { jdcad: ['a', 'a', 7], bogus: ['x'] } });
  assert.deepEqual(m, { recent: { jdcad: ['a'] } });
  for (const k of ['b', 'c', 'a', 'd', 'e', 'f', 'g', 'h', 'i']) m = P.rememberPick(m, 'jdcad', k);
  assert.deepEqual(m.recent.jdcad, ['i', 'h', 'g', 'f', 'e', 'd', 'a', 'c']);
  assert.deepEqual(P.rememberPick(m, 'nope', 'x'), m);
  const b = P.paletteBounds({ width: 1600, height: 900 });
  assert.deepEqual([b.width, b.x, b.y > 34, b.height], [660, 470, true, 470]);
  const small = P.paletteBounds({ width: 1050, height: 530 });
  assert.ok(small.y + small.height <= 530 && small.width === 660);
  const progs = P.programEntries([{ id: 'jdcad', name: 'AlmostCAD', open: true }, { id: 'jdpdf', name: 'AlmostPDF', open: false }], 'jdcad');
  assert.deepEqual(progs.map((p) => [p.label, p.enabled]), [['Home', true], ['Switch to AlmostCAD', false], ['Open AlmostPDF', true]]);
  const files = P.fileEntries({ jdcad: [{ path: '/a/One.ac3d', name: 'One.ac3d', time: 1 }], jdpdf: [{ path: '/a/Two.pdf', name: 'Two.pdf', time: 2 }, { path: '/A/two.pdf', time: 0 }] }, { jdcad: 'AlmostCAD', jdpdf: 'AlmostPDF' });
  assert.deepEqual(files.map((f) => [f.label, f.program]), [['Two.pdf', 'jdpdf'], ['One.ac3d', 'jdcad']]);
});

// a small app: DESIGN with a sketch tab and a SOLID tab, RENDER, and the commands they hold
function fakeApp(over = {}) {
  const cmds = new Map([
    ['extrude', { id: 'extrude', label: 'Extrude', icon: 'extrude', key: 'e', context: 'model' }],
    ['sk.line', { id: 'sk.line', label: 'Line', key: 'l', context: 'sketch', enabled: (a) => a.mode === 'sketch' }],
    ['render.scene', { id: 'render.scene', label: 'Scene Settings', context: 'render', enabled: (a) => a.workspace === 'render' }],
    ['file.save', { id: 'file.save', label: 'Save', context: 'any' }],
    ['prefs', { id: 'prefs', label: 'Preferences', context: 'any' }],
    ['secret', { id: 'secret', label: 'Secret', hidden: true }],
    ['nowhere', { id: 'nowhere', label: 'Nowhere', context: 'model' }],
    ['keyed', { id: 'keyed', label: 'Keyed', context: 'model', key: 'k' }],
  ]);
  return {
    cmds, workspace: 'design', mode: 'model', tab: 'solid', command: null,
    workspaces: {
      design: { label: 'DESIGN', sketchTab: { id: 'sketch', label: 'SKETCH', groups: [{ label: 'CREATE', buttons: ['sk.line'] }] }, tabs: [{ id: 'solid', label: 'SOLID', groups: [{ label: 'CREATE', buttons: ['extrude'], menu: ['extrude', '-', 'secret'] }] }] },
      render: { label: 'RENDER', tabs: [{ id: 'render', label: 'RENDER', groups: [{ label: 'SETUP', buttons: ['render.scene'] }] }] },
    },
    ...over,
  };
}

test('AlmostCAD: where each command lives, the File menu, a sketch command greyed with why, another workspace runs there', () => {
  const app = fakeApp();
  const places = commandPlaces(app);
  assert.equal(places.get('extrude')[0].where, 'DESIGN › SOLID › CREATE');
  assert.equal(places.get('sk.line')[0].mode, 'sketch');
  assert.equal(places.get('file.save')[0].where, 'File menu');
  const list = paletteCommands(app);
  const by = Object.fromEntries(list.map((r) => [r.id, r]));
  assert.equal(by.secret, undefined, 'hidden: not listed');
  assert.equal(by.nowhere, undefined, 'on no ribbon or menu and no key: not listed');
  assert.equal(by.keyed.where, 'Keyboard');
  assert.equal(by.extrude.keys, 'E');
  assert.equal(by.prefs.keys, 'Ctrl+,');
  assert.equal(by['sk.line'].enabled, false);
  assert.match(by['sk.line'].reason, /inside a sketch/);
  assert.equal(by['render.scene'].enabled, true, 'RENDER\'s command is not greyed in DESIGN: it runs there');
  assert.equal(by['render.scene'].ws, 'render');
  assert.match(by['render.scene'].where, /\(shows RENDER\)$/);
  app.mode = 'sketch';
  assert.equal(paletteCommands(app).find((r) => r.id === 'sk.line').enabled, true);
  assert.equal(whyNot(fakeApp({ command: { label: 'Extrude' } }), { id: 'x' }, null), 'Finish or cancel Extrude first');
  assert.equal(whyNot(app, { id: 'x', reason: 'Needs a part' }, null), 'Needs a part');
});

test('AlmostCAD: the shop fitting numbers - a typed number finds its duct fitting, a number with no pattern greyed, sunk below a command; a pick opens the fitting with the number', async () => {
  const runs = [];
  const app = fakeApp();
  app.cmds.set('duct.radiusElbow', { id: 'duct.radiusElbow', label: 'Radius Elbow', icon: 'duct-elbow', context: 'model' });
  app.workspaces.design.tabs[0].groups.push({ label: 'DUCT', buttons: ['duct.radiusElbow'] });
  app.runCommand = (id, args) => runs.push([id, args]);
  const list = paletteCommands(app);
  const f154 = list.find((r) => r.id === 'fab:154');
  assert.ok(f154.enabled && /^Shop fitting # 154 · /.test(f154.label) && f154.boost === -3 && f154.where.endsWith('· Radius Elbow'), JSON.stringify(f154));
  const f113 = list.find((r) => r.id === 'fab:113');
  assert.ok(!f113.enabled && /no AlmostCAD pattern/i.test(f113.reason));
  const P = require('../electron/palette.cjs');
  const clean = P.cleanCommands(list, 'jdcad');
  assert.equal(clean.find((r) => r.id === 'fab:154').boost, -3, 'the sinking reaches the hub');
  const ix = clean.map(indexEntry);
  assert.equal(searchEntries(ix, '154')[0].id, 'fab:154', 'the number finds its fitting');
  assert.equal(searchEntries(ix, 'radius elbow')[0].id, 'duct.radiusElbow', 'its words find the command first');
  assert.deepEqual(await paletteRun(app, { id: 'fab:154' }), { ok: true });
  assert.deepEqual(runs.pop(), ['duct.radiusElbow', { fabNum: 154 }]);
  assert.equal((await paletteRun(app, { id: 'fab:113' })).ok, false);
});

test('search: the tab a tool lives on and its tooltip find it ("redline" -> AlmostPDF\'s markup tools, "press brake" -> Bend Sequence); an equal match that can run comes first', () => {
  const ix = [
    { key: 'p:cloud', label: 'Cloud', where: 'MARKUP › SHAPES' },
    { key: 'p:pen', label: 'Pen', where: 'MARKUP › DRAW' },
    { key: 'p:measure', label: 'Length', where: 'MEASURE › MEASURE' },
    { key: 'c:bend', label: 'Bend Sequence', where: 'SHOP › FORM › BRAKE', tip: 'Bend a part on the press brake step by step: the order, the back gauge, the tons.' },
    { key: 'c:rolls', label: 'Roll a Round', where: 'SHOP › FORM › ROLLS', tip: 'Roll a blank into round duct.' },
  ].map(indexEntry);
  for (const q of ['redline', 'comment', 'markup', 'annotate']) {
    const hits = searchEntries(ix, q).map((e) => e.label);
    assert.ok(hits.includes('Cloud') && hits.includes('Pen') && !hits.includes('Length'), `${q}: ${hits}`);
  }
  assert.equal(searchEntries(ix, 'press brake')[0].label, 'Bend Sequence');
  const two = [{ key: 'a', label: 'Mirror', enabled: false }, { key: 'b', label: 'Mirror', enabled: true }].map(indexEntry);
  assert.deepEqual(searchEntries(two, 'mirror').map((e) => e.key), ['b', 'a']);
  const tie = [{ key: 'g', label: 'Offset Face', enabled: false, boost: 2 }, { key: 'l', label: 'Offset', enabled: true }].map(indexEntry);
  assert.equal(searchEntries(tie, 'offset')[0].key, 'l', 'a greyed row is not lifted over a live one by the program boost alone');
});

test('search: greyed rows always after every row that can run; Switch To after the commands unless the program is named', () => {
  const P = require('../electron/palette.cjs');
  const programs = P.programEntries([{ id: 'jdpdf', name: 'AlmostPDF', open: true }, { id: 'jdcad', name: 'AlmostCAD', open: true }], 'jdpdf');
  const commands = [{ kind: 'command', key: 'p:cloud', label: 'Cloud', where: 'MARKUP › SHAPES', enabled: true }, { kind: 'command', key: 'c:dim', label: 'Sketch Dimension', where: 'SKETCH', enabled: false, reason: 'x' }, { kind: 'command', key: 'c:sk', label: 'Create Sketch', where: 'SOLID', enabled: true }, { kind: 'command', key: 'c:sm', label: 'Sheet Metal Rules', where: 'SHEET METAL', enabled: true }];
  const first = (q) => paletteSections({ commands, programs, files: [] }, q)[0].items[0].label;
  assert.equal(first('redline'), 'Cloud', 'not the greyed "Switch to AlmostPDF"');
  assert.equal(first('comment'), 'Cloud');
  assert.equal(first('sketch'), 'Create Sketch', 'not the greyed Sketch Dimension');
  assert.equal(first('gauge'), 'Sheet Metal Rules');
  assert.equal(first('cad'), 'Switch to AlmostCAD', 'named: the program first');
  const all = paletteSections({ commands, programs, files: [] }, 'sketch').flatMap((s) => s.items);
  assert.ok(all.findIndex((e) => e.enabled === false) > all.findIndex((e) => e.label === 'Create Sketch'));
});
