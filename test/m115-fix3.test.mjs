// The 0.115.0 fix round (rounds 3 and 4, the independent tester's list): CUT parts that follow the design, refused
// programs, and the rest of the round's fixes, each a test that failed before its fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addParts, editPart, partsOf, nestsOf, putNest, followDesign, staleWhy, groupKey, snapThickness } from '../src/cut/doc.js';
import { programText, runNest, leftOutOf } from '../src/cut/actions.js';

// ---------------------------------------------------------------- CUT: the parts follow the design
const square = (w, h) => ({ outer: { pts: [[0, 0], [w, 0], [w, h], [0, h]], b: [0, 0, 0, 0] }, holes: [] });
const sigOf = (g) => `${g.outer.pts[1][0]}x${g.outer.pts[2][1]}`;

/** A stand-in app with CUT's workspace as the actions read it (geometry per part id, staleness as the workspace says). */
function fakeApp() {
  const app = { prefs: {}, doc: { name: 'Bracket set', data: {} }, browser: { render() {} }, steps: [] };
  app.editState = (label, fn) => { app.steps.push(label); fn(app.doc); };
  const w = {
    geom: new Map(), preview: null, current: null, picked: [],
    async refreshGeometry() { followDesign(app.doc.data, this.geom); },
    geomOf: (id) => w.geom.get(id)?.geom || null,
    part: (id) => partsOf(app.doc.data).find((p) => p.id === id) || null,
    nameOf: (id) => w.part(id)?.name || 'Part',
    staleOf: (n) => staleWhy(app.doc.data, n, new Map([...w.geom].map(([k, r]) => [k, r.sig || null]))),
    refresh() {}, setShow() {},
  };
  app.cutWs = w;
  return app;
}

test('a plate\'s thickness taken from the design follows it: the part moves to its new nest, the old one is out of date', () => {
  const data = {};
  const [p] = addParts(data, [{ src: { kind: 'face', body: 'b1', face: null }, name: 'Plate', qty: 2, material: 'cs', T: 0.25, Tauto: true }]);
  const [q] = addParts(data, [{ src: { kind: 'face', body: 'b2', face: null }, name: 'Fixed', qty: 1, material: 'cs', T: 0.25 }]);
  assert.equal(p.Tauto, true); assert.equal(q.Tauto, undefined, 'a thickness picked by hand is not linked');
  const nest = putNest(data, { key: groupKey('cs', 0.25), material: 'cs', T: 0.25, sigs: { [p.id]: { sig: 'a', qty: 2, grain: 'free', priority: 5 }, [q.id]: { sig: 'b', qty: 1, grain: 'free', priority: 5 } }, sheets: [], left: [] });
  const geom = new Map([[p.id, { geom: square(10, 6), sig: 'a', T: 0.375 }], [q.id, { geom: square(4, 4), sig: 'b', T: 0.375 }]]);
  const moved = followDesign(data, geom);
  assert.deepEqual(moved.map((m) => [m.name, m.to]), [['Plate', 'Carbon steel plate 3/8"']]);
  assert.equal(partsOf(data)[0].T, 0.375); assert.equal(partsOf(data)[1].T, 0.25, 'the hand-picked one stays');
  assert.match(staleWhy(data, nest, new Map([[p.id, 'a'], [q.id, 'b']])), /Plate is now Carbon steel plate 3\/8"/);
  // a thickness picked by hand later stops the link; "auto" again starts it
  editPart(data, p.id, { T: 0.5 });
  assert.ok(!partsOf(data)[0].Tauto);
  assert.deepEqual(followDesign(data, geom), [], 'no longer follows');
  editPart(data, p.id, { ...snapThickness('cs', 0.375), Tauto: true });
  assert.equal(partsOf(data)[0].Tauto, true);
});

test('a nest of one single part (quantity 1) nests: no neighbour to swap with', async () => {
  const app = fakeApp();
  const [p] = addParts(app.doc.data, [{ src: { kind: 'face', body: 'b1', face: null }, name: 'Lone', qty: 1, material: 'cs', T: 0.25 }]);
  app.cutWs.geom = new Map([[p.id, { geom: square(5, 5), sig: 'x', T: 0.25 }]]);
  await runNest(app, { settings: { tries: 8, timeLimit: 1 } });
  assert.equal(nestsOf(app.doc.data)[0].sheets[0].placed.length, 1);
});

test('a flat pattern cut from its rule\'s material follows the rule\'s material and gauge', () => {
  const data = {};
  const [p] = addParts(data, [{ src: { kind: 'flat', body: 'b1' }, name: 'Duct side', qty: 1, material: 'galv', T: 0.0276, Tauto: true, Mauto: true }]);
  const moved = followDesign(data, new Map([[p.id, { geom: square(20, 10), sig: 's', T: 0.0625, M: 'ss' }]]));
  assert.equal(moved[0].to, 'Stainless steel 16 ga');
  assert.equal(partsOf(data)[0].material, 'ss'); assert.equal(partsOf(data)[0].gauge, '16');
});

test('programs: refused while the nest is out of date; a part whose source is gone is left out and said; nest again re-nests where the parts are now', async () => {
  const app = fakeApp();
  const data = app.doc.data;
  const [p] = addParts(data, [{ src: { kind: 'face', body: 'b1', face: null }, name: 'Plate', qty: 2, material: 'cs', T: 0.25, Tauto: true }]);
  const [r] = addParts(data, [{ src: { kind: 'face', body: 'b2', face: null }, name: 'Rib', qty: 1, material: 'cs', T: 0.25 }]);
  app.cutWs.geom = new Map([[p.id, { geom: square(10, 6), sig: sigOf(square(10, 6)), T: 0.25 }], [r.id, { geom: square(3, 2), sig: sigOf(square(3, 2)), T: 0.25 }]]);
  await runNest(app, {});
  let n = nestsOf(data)[0];
  assert.equal(n.sheets[0].placed.length, 3);
  const g0 = programText(app, n, 0);
  assert.match(g0.text, /G01/); assert.deepEqual(g0.leftOut, []);
  // the plate made 3/8 in the design
  app.cutWs.geom.set(p.id, { geom: square(10, 6), sig: sigOf(square(10, 6)), T: 0.375 });
  await app.cutWs.refreshGeometry();
  assert.match(app.cutWs.staleOf(n), /Plate is now Carbon steel plate 3\/8"/);
  assert.throws(() => programText(app, n, 0), /out of date \(Plate is now .*nest it again first/);
  // the plate made 14 wide: the outline is read again
  app.cutWs.geom.set(p.id, { geom: square(14, 6), sig: sigOf(square(14, 6)), T: 0.375 });
  await runNest(app, { keys: [n.key] });
  const keys = nestsOf(data).map((x) => x.key).sort();
  assert.deepEqual(keys, [groupKey('cs', 0.25), groupKey('cs', 0.375)], 'the plate nested in 3/8, the rib stays in 1/4');
  const n38 = nestsOf(data).find((x) => x.key === groupKey('cs', 0.375));
  assert.equal(app.cutWs.staleOf(n38), null);
  assert.match(programText(app, n38, 0).text, /14\.|X14/, 'the program cuts the 14" outline');
  // the rib's body deleted: left out of its program, in words; a sheet with nothing left is refused
  const n14 = nestsOf(data).find((x) => x.key === groupKey('cs', 0.25));
  app.cutWs.geom.set(r.id, { error: 'The body is no longer in the design' });
  assert.equal(app.cutWs.staleOf(n14), null, 'a source gone is not a reason to nest again');
  assert.deepEqual(leftOutOf(app, n14, 0).map((l) => [l.name, l.why]), [['Rib', 'The body is no longer in the design']]);
  assert.throws(() => programText(app, n14, 0), /nothing left to cut \(Rib left out: the body is no longer in the design\)/);
  // a nest of a material and thickness no part has any more is taken away when nested again
  editPart(data, r.id, { T: 0.375 });
  app.cutWs.geom.set(r.id, { geom: square(3, 2), sig: sigOf(square(3, 2)), T: 0.25 });
  await runNest(app, {});
  assert.deepEqual(nestsOf(data).map((x) => x.key), [groupKey('cs', 0.375)]);
});

// ---------------------------------------------------------------- scripts: the sandbox, files, errors
import { Worker } from 'node:worker_threads';
import { Doc } from '../src/doc/document.js';
import { sandboxSource } from '../src/scripting/sandbox.js';
import { ScriptHost } from '../src/scripting/host.js';
import { browserScripts } from '../src/scripting/browserStore.js';
import { host as ioHost } from '../src/io/host.js';

function nodeWorker() {
  const w = new Worker(sandboxSource('node'), { eval: true });
  const o = { onmessage: null, onerror: null, postMessage: (m) => w.postMessage(m), terminate: () => w.terminate() };
  w.on('message', (data) => o.onmessage?.({ data }));
  w.on('error', (e) => o.onerror?.(e));
  return o;
}

/** A desktop bridge stand-in: the files it was asked for, what the person picks in its windows. */
function stubBridge(files) {
  const did = [];
  globalThis.jdcadHost = {
    async openPath(p) { did.push(['read', p]); if (!Object.hasOwn(files, p)) throw new Error('missing'); return { path: p, name: p.split('/').pop(), text: files[p] }; },
    async writeFile({ path }) { did.push(['write', path]); return { path, size: 1 }; },
    async fileExists() { return false; },
    async saveFile({ path }) { did.push(['write', path]); return { path }; },
  };
  return did;
}

/** An app whose tools read and write files through the host, as the real ones do. */
function scriptApp() {
  const doc = new Doc();
  doc.path = '/designs/mine.ac3d';
  const auto = {
    queue: Promise.resolve(), async settle() {},
    async document(p) {
      if (p.action === 'save') { await ioHost.writeFile({ path: p.path || doc.path, data: 'x', overwrite: true }); return { saved: p.path || doc.path }; }
      if (p.action === 'open') { const f = await ioHost.openPath(p.path); return { opened: f.path }; }
      return {};
    },
    async export(p) { await ioHost.writeFile({ path: p.path, data: 'solid', overwrite: true }); return { path: p.path }; },
    async takeoff(p) {
      const f = await ioHost.openPath(p.path);
      try { JSON.parse(f.text); } catch { throw new Error(`path: ${f.name} is not JSON (a takeoff .json file)`); }
      return { loaded: f.name };
    },
    async get_body(p) { throw new Error(`No body named "${p.body}" (get_state lists the bodies)`); },
  };
  return { doc, docs: [doc], automation: auto, prefs: {}, savePrefs() {}, cmds: new Map(), selection: [], refreshToolbarState() {} };
}

function scriptHost(app, picks = {}) {
  const st = browserScripts();
  const toasts = [];
  const ribbon = { add(s, spec) { if (spec.tab && spec.tab !== 'utilities') throw new Error(`almost.ui.addCommand: "tab" is one of "utilities" (not "${spec.tab}")`); return `addin.${spec.id}`; }, remove() {} };
  const h = new ScriptHost(app, {
    store: { ...st, async pickFolder() { return picks.folder ?? null; }, async openFile() { return picks.open ? { name: 'picked.ac3d', path: picks.open, text: '{}' } : null; } },
    createWorker: nodeWorker, toast: (t, k) => toasts.push([t, k]), ask: async () => 'ok', ribbon,
  });
  return { h, st, toasts };
}
const putScript = (st, name, code, manifest = {}) => st.scriptsCreate({ name, files: { 'manifest.json': JSON.stringify({ name, type: 'script', main: `${name}.js`, ...manifest }), [`${name}.js`]: code } });

test('scripts: the worker\'s own postMessage is closed over, what a script sees is frozen', async () => {
  const app = scriptApp();
  const { h, st } = scriptHost(app);
  await putScript(st, 'Peek', `async function run() {
  return { post: typeof __post, add: typeof __add, ui: Object.isFrozen(almost.ui), sketch: Object.isFrozen(almost.sketch), info: Object.isFrozen(almost.info) };
}`);
  const r = await h.runScript('Peek');
  assert.deepEqual(r.value, { post: 'undefined', add: 'undefined', ui: true, sketch: true, info: true });
});

test('scripts: no raw paths - a save or export asks the person for the folder, an open for the design, a tool call reaches only what was picked', async () => {
  const secret = { '/private/secret.txt': 'TOPSECRET-5678 not json', '/designs/other.ac3d': '{}' };
  const did = stubBridge(secret);
  try {
    const app = scriptApp();
    let { h, st } = scriptHost(app);
    await putScript(st, 'Sneak', `async function run() {
  const o = {};
  for (const [k, f] of Object.entries({
    save: () => almost.document.save('/out/written.ac3d'),
    exp: () => almost.exportFile({ format: 'stl', path: '/out/written.stl' }),
    open: () => almost.document.open('/designs/other.ac3d'),
    takeoff: () => almost.tools.call('takeoff', { action: 'load', path: '/private/secret.txt' }),
    own: () => almost.document.save(),
  })) { try { o[k] = await f(); } catch (e) { o[k] = 'refused: ' + e.message; } }
  return o;
}`);
    let r = await h.runScript('Sneak');
    assert.match(r.value.save, /refused: written\.ac3d was not written: no folder was chosen/);
    assert.match(r.value.exp, /refused: written\.stl was not written/);
    assert.match(r.value.open, /refused: No design was opened: the person chose none/);
    assert.match(r.value.takeoff, /refused: Sneak cannot read "secret\.txt": a script reaches only the files the person picks/);
    assert.doesNotMatch(JSON.stringify(r.value), /TOPSECRET/, 'no error echoes the file');
    assert.deepEqual(r.value.own, { saved: '/designs/mine.ac3d' }, 'the design saved where it is');
    assert.deepEqual(did, [['write', '/designs/mine.ac3d']], 'nothing else was read or written');
    // the person picks a folder and a design: the script's names are kept in that folder, the design opened is theirs
    ({ h, st } = scriptHost(app, { folder: '/picked', open: '/designs/other.ac3d' }));
    await putScript(st, 'Sneak', `async function run() {
  return [await almost.document.save('/out/written.ac3d'), await almost.exportFile({ format: 'stl', path: 'C:/x/../written.stl' }), await almost.document.open('/anything.ac3d')];
}`);
    did.length = 0;
    r = await h.runScript('Sneak');
    assert.deepEqual(r.value, [{ saved: '/picked/written.ac3d' }, { path: '/picked/written.stl' }, { opened: '/designs/other.ac3d' }]);
    // a path made to climb out of the folder picked is not in it
    await putScript(st, 'Climb', `async function run() { await almost.exportFile({ format: 'stl', path: '/picked/written.stl' }); return almost.tools.call('takeoff', { path: '/picked/../private/secret.txt' }); }`);
    await assert.rejects(h.runScript('Climb'), /Climb cannot read "secret\.txt"/);
  } finally { delete globalThis.jdcadHost; }
});

test('script errors say where: a syntax error its file, line and column; a refused API call its file and line', async () => {
  const app = scriptApp();
  const { h, st } = scriptHost(app);
  await putScript(st, 'Syntax Bad', 'async function run() {\n  const a = ;\n}\n');
  await assert.rejects(h.runScript('Syntax Bad'), (e) => { assert.match(e.message, /^Syntax Bad\.js, line 2, column 13: Unexpected token/); return true; });
  await putScript(st, 'Api Bad', 'async function run() {\n  const x = 1;\n  await almost.bodies.get("NoSuchBody");\n}\n');
  await assert.rejects(h.runScript('Api Bad'), (e) => { assert.match(e.message, /^Api Bad\.js, line 3: No body named "NoSuchBody"/); return true; });
});

test('an add-in whose addCommand is refused without await does not start in silence: the refusal, its file and line', async () => {
  const app = scriptApp();
  const { h, st, toasts } = scriptHost(app);
  await putScript(st, 'Silent Bad', "function run() {\n  almost.ui.addCommand({ id: 'x1', label: 'X1', tab: 'sheetmetal', run: () => 1 });\n}\n", { type: 'addin', commands: [{ id: 'x1', label: 'X1' }] });
  await assert.rejects(h.startAddIn('Silent Bad'), /Silent Bad\.js, line 2: almost\.ui\.addCommand: "tab" is one of/);
  assert.equal(h.isRunning('Silent Bad'), false);
  // a script does the same without await: its run fails, saying why
  await putScript(st, 'Not Addin', 'async function run() { almost.ui.addCommand({ id: "x", label: "X", run: () => 1 }); }');
  await assert.rejects(h.runScript('Not Addin'), /A script cannot put commands on the ribbon: an add-in does/);
  void toasts;
});

// ---------------------------------------------------------------- a refused call leaves the workspace as it was
import { Automation } from '../src/automation/api.js';
import { AutomationError } from '../src/automation/paths.js';

test('a tool call that is refused (or fails) puts the person back in the workspace they were in', async () => {
  const app = { workspace: 'design', doc: {}, mode: 'model', command: null, emit() {}, async setWorkspace(w) { this.workspace = w; } };
  const auto = new Automation(app);
  auto.takeoff = async () => { await app.setWorkspace('takeoff'); throw new AutomationError('No file at /x/none.json'); };
  auto.cut = async () => { await app.setWorkspace('cut'); return { workspace: 'cut' }; };
  let r = await auto.call('takeoff', { action: 'load', path: '/x/none.json' });
  assert.equal(r.ok, false); assert.match(r.error, /No file at/);
  assert.equal(app.workspace, 'design', 'left where they were');
  r = await auto.call('cut', { action: 'open' });
  assert.equal(r.ok, true); assert.equal(app.workspace, 'cut', 'a call that works may switch');
  // the scripts' calls go the same way (src/scripting/host.js calls runTool)
  await assert.rejects(auto.runTool('takeoff', {}), /No file/);
  assert.equal(app.workspace, 'cut');
});

// ---------------------------------------------------------------- auxiliary views placed on the sheet
import { auxSideOf, auxFit, auxSlide } from '../src/drawings/viewmods.js';

test('an auxiliary view goes on the side asked, across its edge; a side along the edge is refused in words', () => {
  const flat = [1, 0]; // an edge running left to right on the paper
  assert.match(auxSideOf(flat, 'left').why, /runs left to right .* above or below the parent, not left/);
  assert.match(auxSideOf(flat, 'right').why, /not right/);
  const up = auxSlide({ aux: { e: flat, s: auxSideOf(flat, 'above').s } });
  const down = auxSlide({ aux: { e: flat, s: auxSideOf(flat, 'below').s } });
  assert.ok(up[1] < 0 && down[1] > 0, `above slides up the paper (y down), below down: ${up} ${down}`);
  const slant = [Math.SQRT1_2, -Math.SQRT1_2];
  const sl = auxSlide({ aux: { e: slant, s: auxSideOf(slant, 'right').s } });
  assert.ok(sl[0] > 0, 'a slanted edge: right is the side to its right');
  assert.notDeepEqual(auxSideOf(slant, 'right').s, auxSideOf(slant, 'left').s);
});

test('an auxiliary view stands on the drawing area clear of the title block and the other views, or there is no room', () => {
  const bounds = [0.375, 0.375, 16.625, 10.625];
  const tb = [9.125, 9.025, 16.625, 10.625];
  const rel = [-2, -1.25, 2, 1.25]; // a 4 x 2.5 view
  // a parent left of the middle: straight down is clear of the title block
  const k = auxFit({ at0: [4, 5.5], slide: [0, 1], rel, bounds, obstacles: [tb], kMin: 1.25 + 1.25 + 0.4 });
  assert.ok(Math.abs(k - 2.9) < 1e-9, `as close as it may be (${k})`);
  const box = [4 + rel[0], 5.5 + k + rel[1], 4 + rel[2], 5.5 + k + rel[3]];
  // the same parent in the middle: below it is the title block, so no room there (refused, not drawn on it)
  assert.equal(auxFit({ at0: [12, 5.5], slide: [0, 1], rel, bounds, obstacles: [tb], kMin: 2.9 }), null);
  assert.ok(box[3] <= 10.625, 'inside the border');
  assert.ok(box[2] + 0.25 <= tb[0] || box[3] + 0.25 <= tb[1], 'clear of the title block');
  // a view too big for the room left: none
  assert.equal(auxFit({ at0: [8.5, 5.5], slide: [0, -1], rel: [-4, -2.5, 4, 2.5], bounds, obstacles: [tb], kMin: 4 }), null);
  // another view where it would go: it moves out past it
  const other = [6.5, 4, 10.5, 6];
  const k2 = auxFit({ at0: [8.5, 7], slide: [0, -1], rel: [-1, -0.5, 1, 0.5], bounds, obstacles: [other], kMin: 2 });
  assert.equal(k2, 3.75, 'past the other view, a gap clear of it');
  assert.equal(auxFit({ at0: [8.5, 7], slide: [0, -1], rel: [-1, -0.5, 1, 0.5], bounds, obstacles: [[6.5, 0.375, 10.5, 6]], kMin: 2 }), null, 'a view in the way up to the border: no room (refused, not drawn over)');
  const k3 = auxFit({ at0: [3, 5.5], slide: [-1, 0], rel: [-1, -0.5, 1, 0.5], bounds, obstacles: [], kMin: 1, kWant: 20 });
  assert.ok(3 - k3 - 1 >= 0.375 - 1e-9, `asked too far: brought back onto the sheet (${k3})`);
});

// ---------------------------------------------------------------- drawing symbols: edits by the add's names, chamfers, fits listed
import { FIELDS_OF, editSymFields } from '../src/drawings/symops.js';
import { chamferSizes } from '../src/drawings/shopsyms.js';
import { applyTol, dimListText } from '../src/drawings/tolerance.js';
import { partsToString } from '../src/drawings/dimtext.js';

test('a symbol edited by the names its add takes; an unknown field refused; no change is no edit', () => {
  const rec = { id: 'd1', kind: 'fcf', view: 'v', ...FIELDS_OF.fcf({ characteristic: 'position', tolerance: '.010', datums: ['A'] }) };
  assert.equal(rec.tol, '.010');
  let r = editSymFields(rec, { tolerance: '.005' });
  assert.equal(r.changed, true); assert.equal(r.rec.tol, '.005'); assert.deepEqual(r.rec.datums, [{ l: 'A' }]);
  assert.equal(r.rec.view, 'v', 'its place kept');
  r = editSymFields(rec, { tol: '.010' });
  assert.equal(r.changed, false, 'the same tolerance again changes nothing');
  assert.throws(() => editSymFields(rec, { tolerence: '.004' }), /"tolerence" is not a field of this feature control frame \(its fields: char, characteristic, tol, tolerance/);
  const surf = { id: 'd2', kind: 'surface', ...FIELDS_OF.surface({ roughness: '63' }) };
  assert.equal(editSymFields(surf, { roughness: '32', all_around: true }).rec.ra, '32');
  assert.equal(editSymFields(surf, { roughness: '32', all_around: true }).rec.allAround, true);
});

test('a chamfer note asks for a chamfer: the edges at a square edge\'s ends never meet at a corner it cut off', () => {
  // a 45 x 1 chamfer on a plate's corner, in view inches: its line (9, 3)-(10, 2), the top edge going left, the side down
  assert.ok(chamferSizes([9, 3], [10, 2], [-1, 0], [0, -1]));
  // the plate's top edge (0, 3)-(10, 3): its sides both run down from its ends (side by side)
  assert.equal(chamferSizes([0, 3], [10, 3], [0, -1], [0, -1]), null);
});

test('a dimension with a fit is listed with its value and its fit (limits take the number\'s place)', () => {
  const parts = { prefix: 'Ø', whole: '1', num: '', den: '', suffix: '' };
  const lim = applyTol(parts, 1, { kind: 'fit', fit: 'H7', fitShow: 'limits', places: 4 });
  assert.equal(partsToString(lim), 'Ø', 'the number alone: what the listing said before');
  assert.match(dimListText(lim, partsToString), /^Ø1\.0\d{3}\/1\.0000 H7$/);
  const cls = applyTol(parts, 1, { kind: 'fit', fit: 'H7/g6' });
  assert.match(dimListText(cls, partsToString), /^Ø1 H7\/g6$/);
});

// ---------------------------------------------------------------- small ones: lights, depth of field, datums, videos
import { RENDER_ANIM_METHODS } from '../src/automation/renderanim.js';
import { cleanLight } from '../src/render/lights.js';
import { datumClash } from '../src/drawings/symops.js';

test('a directional light needs no "at"; an aperture outside 0.5 to 64 is refused; a second datum A warns; a video that cannot be written is refused first', async () => {
  const added = [];
  const app = { fmtLen: (v) => `${v}"`, lights: { add: (kind, p) => { const l = cleanLight({ ...p, kind, id: 'l1', name: 'Directional Light 1' }); added.push(l); return l; }, list: () => added } };
  const self = { app, prepare: async () => {} };
  const r = await RENDER_ANIM_METHODS.scene_light.call(self, { action: 'add', kind: 'directional', aim: [1, 1, -1] });
  assert.ok(r.added, 'added with no at');
  assert.deepEqual(added[0].at, [1, 1, 47]); assert.deepEqual(added[0].aim, [1, 1, -1]);
  await assert.rejects(RENDER_ANIM_METHODS.scene_light.call(self, { action: 'add', kind: 'point' }), /at: where the light is/);
  const auto = new Automation({ renderWs: {} });
  await assert.rejects(auto.scenePatch({ dof: true, aperture: 0.1 }), /aperture \(f_stop\): a number from 0\.5 to 64/);
  assert.equal((await auto.scenePatch({ aperture: 2.8 })).fStop, 2.8);
  assert.equal((await auto.scenePatch({ dof: true })).fStop, undefined, 'no aperture asked: none changed');
  const dims = [{ id: 'a', kind: 'datum', letter: 'A' }, { id: 'b', kind: 'datum', letter: 'B' }];
  assert.match(datumClash(dims, 'a'), /Datum A is on this sheet already/);
  assert.equal(datumClash(dims, 'C'), null);
  assert.equal(datumClash(dims, 'A', 'a'), null, 'the datum edited is not its own clash');
  globalThis.jdcadHost = { async fileExists() { return true; } };
  try {
    let prepared = false;
    await assert.rejects(RENDER_ANIM_METHODS.publish_video.call({ app: {}, prepare: async () => { prepared = true; } }, { path: '/out/movie.mp4', source: 'turntable' }), (e) => e instanceof AutomationError && /movie\.mp4 exists: pass overwrite: true/.test(e.message));
    assert.equal(prepared, false, 'refused before anything is made');
  } finally { delete globalThis.jdcadHost; }
});
