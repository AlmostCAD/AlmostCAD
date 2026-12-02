// Scripts and add-ins (0.113.0 c115a): the manifest, the undo step per command, the icon cleaner, almost.d.ts against the
// API, the sandbox (in a Node worker thread, the way the page runs it in a Web Worker) driven by the ScriptHost, the
// samples, the desktop's scripts folder (electron/scripts.cjs) and the browser's.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { Doc } from '../src/doc/document.js';
import { readManifest, nameProblem, newScriptFiles, missingNeed, fileProblem, ManifestError } from '../src/scripting/manifest.js';
import { beginGroup, endGroup } from '../src/scripting/undo.js';
import { sanitizeSvg } from '../src/scripting/svg.js';
import { parseDts } from '../src/scripting/dts.js';
import { API_PATHS, TOOL_CALLS, EVENTS } from '../src/scripting/apimap.js';
import { sandboxSource } from '../src/scripting/sandbox.js';
import { ScriptHost, ScriptError, refOfItem } from '../src/scripting/host.js';
import { SAMPLES } from '../src/scripting/samples.js';
import { browserScripts } from '../src/scripting/browserStore.js';
import { TOOLS, TOOL_NAMES } from '../src/automation/tools.js';

const require = createRequire(import.meta.url);
const store = require('../electron/scripts.cjs');

// ---------------------------------------------------------------- the manifest
test('manifest: a folder\'s manifest.json read with every field filled, or what to fix', () => {
  const m = readManifest('{ "name": "Bolt Circle", "type": "addin", "commands": [{ "id": "bc", "label": "Bolt Circle" }] }', 'Bolt Circle');
  assert.equal(m.type, 'addin');
  assert.equal(m.main, 'Bolt Circle.js');
  assert.equal(m.version, '1.0.0');
  assert.equal(m.timeLimitSeconds, 60);
  assert.deepEqual(m.commands, [{ id: 'bc', label: 'Bolt Circle' }]);
  assert.equal(readManifest({ name: 'Tool' }).type, 'script', 'a manifest with no type is a script');
  assert.throws(() => readManifest('{ nope', 'X'), /not valid JSON/);
  assert.throws(() => readManifest({ name: 'A' }, 'B'), /folder is "B"/);
  assert.throws(() => readManifest({ name: 'A', type: 'macro' }), /"script" or "addin"/);
  assert.throws(() => readManifest({ name: 'A', main: '../evil.js' }), /"main"/);
  assert.throws(() => readManifest({ name: 'A', permissions: ['files'] }), /permissions/);
  assert.throws(() => readManifest({ name: 'A', needs: ['warp'] }), /needs/);
  assert.throws(() => readManifest({ name: 'A', timeLimitSeconds: 9999 }), /timeLimitSeconds/);
  assert.throws(() => readManifest({ name: 'A', commands: [{ id: '1bad' }] }), ManifestError);
  assert.equal(nameProblem('CON'), '"CON" is a name Windows keeps for itself');
  assert.match(nameProblem('a/b'), /letters, digits/);
  assert.equal(nameProblem('Plate Marker (2)'), null);
  assert.ok(fileProblem('..\\x.js') && fileProblem('C:\\x.js') && !fileProblem('lib/x.js'));
  // the needs: sketch Text is there when the app has its command
  const pm = readManifest({ name: 'PM', needs: ['sketch-text'] });
  assert.match(missingNeed(pm, { cmds: new Map() }), /sketch Text/);
  assert.equal(missingNeed(pm, { cmds: new Map([['sk.text', {}]]) }), null);
  // new files: a manifest the reader takes and a template with comments
  for (const k of ['script', 'addin']) {
    const f = newScriptFiles('My Tool', k);
    assert.equal(readManifest(f['manifest.json'], 'My Tool').type, k);
    assert.match(f['My Tool.js'], /almost\.d\.ts/);
    assert.match(f['My Tool.js'], k === 'addin' ? /almost\.ui\.addCommand/ : /async function run\(\)/);
  }
});

// ---------------------------------------------------------------- one undo step
test('undo: the steps a command pushed fold into one, named after it; undo takes it all back', () => {
  const d = new Doc();
  d.history.push('Before');
  d.data.mark = 0;
  const t = beginGroup(d.history);
  for (let i = 1; i <= 3; i++) { d.history.push(`Step ${i}`); d.data.mark = i; }
  assert.equal(endGroup(t, 'Bolt Circle'), 3);
  assert.deepEqual(d.history.undoStack.map((s) => s.label), ['Before', 'Bolt Circle']);
  d.history.undo();
  assert.equal(d.data.mark, 0, 'one undo puts the design back as it was before the command');
  // nothing changed: nothing folded; a group whose start was undone away is left alone
  const t2 = beginGroup(d.history);
  assert.equal(endGroup(t2, 'X'), 0);
  const e = new Doc();
  const t3 = beginGroup(e.history);
  e.history.push('A');
  assert.equal(endGroup(t3, 'Only'), 1);
  assert.equal(e.history.undoStack[0].label, 'Only');
  const f = new Doc();
  f.history.push('P');
  const t4 = beginGroup(f.history);
  f.history.undo();
  f.history.push('Q');
  assert.equal(endGroup(t4, 'Z'), 0);
});

// ---------------------------------------------------------------- the icon
test('icons: an add-in\'s SVG keeps its shapes and loses anything that runs or links', () => {
  const ok = sanitizeSvg('<svg viewBox="0 0 32 32"><g><circle cx="16" cy="16" r="4" fill="#f08a24"/><path d="M1 1L5 5" stroke="currentColor"/></g></svg>');
  assert.ok(ok.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'));
  assert.match(ok, /<circle cx="16" cy="16" r="4" fill="#f08a24"\/>/);
  for (const bad of [
    '<svg><script>alert(1)</script></svg>', '<svg onload="x()"><path d="M0 0"/></svg>', '<svg><a href="javascript:x"><path d="M0 0"/></a></svg>',
    '<svg><path style="fill:red" d="M0 0"/></svg>', '<svg><path fill="url(#a)" d="M0 0"/></svg>', '<svg><foreignObject/></svg>',
    '<svg><!-- c --></svg>', '<svg>&amp;</svg>', '<path d="M0 0"/>', '<svg><path d="M0 0"></svg>', 'not svg', '<svg>words</svg>', '<svg><image xlink:href="x.png"/></svg>',
  ]) assert.equal(sanitizeSvg(bad), null, bad);
  assert.match(sanitizeSvg('<svg viewBox="0 0 32 32"><title>Bolt</title><rect x="1" y="1" width="3" height="3"/></svg>'), /<title>Bolt<\/title>/);
  for (const s of SAMPLES) {
    const code = s.files[`${s.name}.js`];
    const icon = JSON.parse(/const ICON = (".*");/.exec(code)[1]);
    assert.ok(sanitizeSvg(icon), `${s.name}'s icon is kept`);
  }
});

// ---------------------------------------------------------------- almost.d.ts
test('almost.d.ts documents every call of the API and nothing more; the AI tool list has scripts', () => {
  const { members, types } = parseDts(fs.readFileSync(new URL('../src/scripting/almost.d.ts', import.meta.url), 'utf8'));
  const paths = members.map((m) => m.path);
  const internal = new Set(['events.listen', 'tx.begin', 'tx.end']);
  const want = [...API_PATHS.filter((p) => !internal.has(p)), 'events.on', 'events.off', 'transaction', 'sleep', 'info'];
  assert.deepEqual([...paths].sort(), [...want].sort());
  for (const m of members) assert.ok(m.doc.length > 10, `${m.path} has words`);
  assert.deepEqual(types.map((t) => t.name), ['Ref', 'Vec3', 'PickRef', 'Field', 'DialogValues', 'CommandSpec']);
  // every tool call maps to a tool AlmostCAD has
  for (const [p, f] of Object.entries(TOOL_CALLS)) assert.ok(TOOL_NAMES.includes(f('x', {}, {})[0]), p);
  const tool = TOOLS.find((t) => t.name === 'scripts');
  assert.deepEqual(tool.inputSchema.properties.action.enum, ['list', 'run']);
  assert.ok(tool.inputSchema.properties.confirmed_by_person && tool.inputSchema.properties.name);
  assert.deepEqual(Object.keys(EVENTS), ['documentOpened', 'documentSaved', 'beforeClose', 'selectionChanged', 'commandFinished']);
});

// ---------------------------------------------------------------- the sandbox and the host
/** A Worker-like sandbox from a Node worker thread (the page makes a Web Worker from the same source). */
function nodeWorker() {
  const w = new Worker(sandboxSource('node'), { eval: true });
  const o = { onmessage: null, onerror: null, postMessage: (m) => w.postMessage(m), terminate: () => w.terminate() };
  w.on('message', (data) => o.onmessage?.({ data }));
  w.on('error', (e) => o.onerror?.(e));
  return o;
}

/** A stand-in for the app: a real Doc and History, tool calls that each push one step. */
function fakeApp() {
  const doc = new Doc();
  const calls = [];
  const auto = {
    queue: Promise.resolve(),
    async settle() {},
    async get_state() { return { document: { name: 'Untitled' }, bodies: [], timeline: [], parameters: [{ name: 'W', expression: '24 in' }] }; },
    async set_parameter(p) { calls.push(['set_parameter', p]); doc.history.push(`Change ${p.name}`); doc.data.params[p.name] = { expr: p.expression, user: true }; return { created: p.name }; },
    async add_feature(p) { calls.push(['add_feature', p]); doc.history.push(p.command); return { feature: { name: `${p.command}1` } }; },
    async get_body(p) { if (p.body !== 'Straight 1') throw new Error(`No body named "${p.body}"`); return { duct: { ends: [{ id: 'a' }, { id: 'b' }] } }; },
  };
  return { doc, automation: auto, calls, prefs: {}, saved: 0, savePrefs() { this.saved++; }, cmds: new Map(), selection: [], refreshToolbarState() {} };
}

function makeHost(app, extra = {}) {
  const st = browserScripts();
  const toasts = [];
  const ribbon = { added: [], removed: [], add(s, spec, run) { const id = `addin.${s.name.replace(/\W+/g, '_')}.${spec.id}`; this.added.push({ id, spec, run }); return id; }, remove(id) { this.removed.push(id); } };
  const h = new ScriptHost(app, {
    store: { ...st, async openFile() { return { name: 'in.csv', path: '/in.csv', text: 'a,b' }; }, async saveFileAs(o) { return { name: o.defaultName, path: `/out/${o.defaultName}` }; }, scriptsFetch: async (o) => ({ status: 200, ok: true, headers: {}, text: `got ${o.url}` }) },
    createWorker: nodeWorker, toast: (t, k) => toasts.push([t, k]), ask: extra.ask || (async () => 'ok'), ribbon, dialog: extra.dialog || null,
  });
  return { h, st, toasts, ribbon };
}

const put = (st, name, manifest, code) => st.scriptsCreate({ name, files: { 'manifest.json': JSON.stringify({ name, ...manifest }), [`${name}.js`]: code } });

test('scripts: a run is ONE undo step however many calls; its output and result come back; the clock and the walls hold', async (t) => {
  const app = fakeApp();
  const { h, st } = makeHost(app);
  app.doc.history.push('Earlier');
  put(st, 'Three Params', { type: 'script' }, `
async function run() {
  await almost.parameters.set('A', '1 in');
  await almost.parameters.set('B', '2 in');
  console.log('two set', 2);
  await almost.parameters.set('C', 3);
  return (await almost.parameters.list()).length;
}`);
  const r = await h.runScript('three params');
  assert.equal(r.value, 1);
  assert.deepEqual(r.output, ['two set 2']);
  assert.deepEqual(app.doc.history.undoStack.map((s) => s.label), ['Earlier', 'Three Params'], 'one step named after the script');
  assert.deepEqual(app.calls.map((c) => c[1].name), ['A', 'B', 'C']);
  assert.equal(app.calls[2][1].expression, '3');
  assert.equal(h.sessions.size, 0, 'the sandbox ends with the script');

  // almost.transaction: its own step; what came before and after stays the script's
  put(st, 'Tx', {}, `
await almost.parameters.set('P', '1');
await almost.transaction('Make two', async () => { await almost.parameters.set('Q', '1'); await almost.parameters.set('R', '1'); });
await almost.parameters.set('S', '1');`);
  await h.runScript('Tx');
  assert.deepEqual(app.doc.history.undoStack.slice(-3).map((s) => s.label), ['Tx', 'Make two', 'Tx']);

  // an error names the file and the line
  put(st, 'Broken', {}, `// line 1\nasync function run() {\n  const x = undefined;\n  return x.y;\n}`);
  await assert.rejects(h.runScript('Broken'), (e) => e instanceof ScriptError && /^Broken\.js, line 4: /.test(e.message) && e.line === 4);
  put(st, 'Broken Two', {}, `\n\nthrow new Error('stop here')`);
  await assert.rejects(h.runScript('Broken Two'), (e) => e.message === 'Broken Two.js, line 3: stop here' && e.file === 'Broken Two/Broken Two.js');
  // a tool's refusal comes back as the script's error, in the tool's words
  put(st, 'Bad Ref', {}, 'await almost.duct.openings("Nope")');
  await assert.rejects(h.runScript('Bad Ref'), /No body named "Nope"/);

  // only the almost API: no network, no workers, no loading code
  put(st, 'Walls', {}, 'async function run() { return [typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof importScripts, typeof Worker, typeof postMessage, typeof almost.tools.call, typeof almost.net.fetch].join(" "); }');
  assert.equal((await h.runScript('Walls')).value, 'undefined undefined undefined undefined undefined undefined function function');
  put(st, 'No Net', {}, 'await almost.net.fetch("https://example.com")');
  await assert.rejects(h.runScript('No Net'), /does not ask for the network/);
  put(st, 'Not API', {}, 'await almost.tools.call("scripts", { action: "list" })');
  await assert.rejects(h.runScript('Not API'), /cannot run scripts/);

  // a loop that never ends is stopped at the time limit (5 s here), and what was waiting fails in words
  await t.test('time limit', async () => {
    put(st, 'Spin', { timeLimitSeconds: 5 }, 'while (true) {}');
    const t0 = Date.now();
    await assert.rejects(h.runScript('Spin'), /took longer than 5 s \(its time limit\)/);
    assert.ok(Date.now() - t0 < 9000);
    assert.equal(h.sessions.size, 0);
  });

  // run by the AI's tool: refused without the person's word; with it, its calls run inside the tool call (the queue the
  // tool call holds is not waited on)
  await assert.rejects(h.toolCall({ action: 'run', name: 'Three Params' }), /person's decision/);
  let release;
  app.automation.queue = new Promise((r) => { release = r; });
  const viaTool = await h.toolCall({ action: 'run', name: 'Three Params', confirmed_by_person: true });
  assert.equal(viaTool.ran, 'Three Params');
  assert.equal(viaTool.result, 1);
  release();
  const list = await h.toolCall({ action: 'list' });
  assert.ok(list.scripts.some((s) => s.name === 'Walls') && Array.isArray(list.add_ins));
  await assert.rejects(h.runScript('Nobody'), /No script or add-in named "Nobody"/);
});

test('add-ins: commands on the ribbon, one undo step a click, a dialog, events, files and the network asked once', async () => {
  const app = fakeApp();
  const dialogs = [];
  const dialog = {
    async show(s, spec) {
      dialogs.push(spec);
      const why = spec.validates ? await s.invoke('validate', spec.key, [{ count: 1 }], { limitMs: 5000, always: true }) : null;
      return { count: 6, why, face: [{ body: 'Body1', face: 2 }], $expr: { count: '6' } };
    },
  };
  let asked = 0;
  const { h, st, toasts, ribbon } = makeHost(app, { dialog, ask: async () => { asked++; return 'allow'; } });
  put(st, 'Holes', { type: 'addin', permissions: ['network'] }, `
let opened = 0;
function run() {
  almost.events.on('documentOpened', (d) => { opened++; almost.ui.toast('opened ' + d.name); });
  return almost.ui.addCommand({ id: 'holes', label: 'Holes', tooltip: 'Holes.', run: async () => {
    const v = await almost.ui.dialog({ title: 'Holes', fields: [{ id: 'count', label: 'Count', type: 'count', value: 6 }], validate: (v) => v.count < 2 ? 'Give at least 2 holes' : null });
    for (let i = 0; i < v.count; i++) await almost.parameters.set('H' + i, String(i));
    const f = await almost.files.open({ filters: ['csv'] });
    const net = await almost.net.fetch('https://example.com/a');
    almost.ui.toast([v.why, f.text, net.text].join('|'));
  } });
}
function stop() { almost.ui.toast('bye'); }`);
  assert.equal(await h.startAddIn('holes'), true);
  assert.equal(ribbon.added.length, 1);
  assert.equal(ribbon.added[0].id, 'addin.Holes.holes');
  assert.equal(ribbon.added[0].spec.label, 'Holes');
  const before = app.doc.history.undoStack.length;
  await ribbon.added[0].run();
  assert.equal(app.doc.history.undoStack.length, before + 1, 'six calls, one undo step');
  assert.equal(app.doc.history.undoStack.at(-1).label, 'Holes');
  assert.equal(dialogs[0].title, 'Holes');
  assert.deepEqual(toasts.at(-1), ['Give at least 2 holes|a,b|got https://example.com/a', 'info']);
  await ribbon.added[0].run();
  assert.equal(asked, 1, 'the network is asked about once, the answer kept');
  assert.equal(app.prefs.scripts.network.Holes, 'allow');
  // events reach the add-in that listens
  await h.emit('documentOpened', { name: 'Plate', file: null });
  assert.deepEqual(toasts.at(-1), ['opened Plate', 'info']);
  // Run on Startup is kept; stop() runs and the commands come off
  h.setStartup('Holes', true);
  assert.equal(app.prefs.scripts.startup.Holes, true);
  assert.equal(await h.stop('Holes'), true);
  assert.deepEqual(toasts.at(-1), ['bye', 'info']);
  assert.deepEqual(ribbon.removed, ['addin.Holes.holes']);
  assert.equal(h.isRunning('Holes'), false);
  // start-up starts what is ticked
  assert.deepEqual(await h.startup(), []);
  assert.equal(h.isRunning('Holes'), true);
  await h.stop('Holes');
  // a script is not started as an add-in, nor the other way
  put(st, 'Plain', {}, '1');
  await assert.rejects(h.startAddIn('Plain'), /is a script/);
  await assert.rejects(h.runScript('Holes'), /is an add-in/);
  // an add-in that needs sketch Text is refused with why while AlmostCAD has none
  put(st, 'Needs Text', { type: 'addin', needs: ['sketch-text'] }, 'function run() {}');
  await assert.rejects(h.startAddIn('Needs Text'), /Needs sketch Text/);
});

test('the Text Commands line: a value back, variables kept between lines, one undo step a line', async () => {
  const app = fakeApp();
  const { h } = makeHost(app);
  assert.equal(await h.consoleEval('1 + 2'), '3');
  assert.equal(await h.consoleEval('var k = 5'), 'undefined');
  assert.equal(await h.consoleEval('k * 2'), '10');
  assert.equal(await h.consoleEval('(await almost.state()).document.name'), 'Untitled');
  const n = app.doc.history.undoStack.length;
  await h.consoleEval("await almost.parameters.set('X', '1'); await almost.parameters.set('Y', '2')");
  assert.equal(app.doc.history.undoStack.length, n + 1);
  assert.equal(app.doc.history.undoStack.at(-1).label, 'Text command');
  await assert.rejects(h.consoleEval('nope.x'), /line 1: nope is not defined/);
  h.stopConsole();
});

test('refOfItem: picks as the API writes them', () => {
  const app = { doc: { bodyState: () => ({ name: 'Plate' }), feature: () => ({ name: 'Sketch1' }) }, regen: { sketches: new Map([['s', { regions: [{ key: 'k0' }, { key: 'k1' }] }]]) } };
  assert.deepEqual(refOfItem(app, { kind: 'face', bodyId: 'b', i: 3, p: [1, 2, 3] }, { faces: { 3: { t: 'PLANE', c: [0, 0, 1], n: [0, 0, 1] } } }), { body: 'Plate', face: 3, point: [1, 2, 3], type: 'PLANE', center: [0, 0, 1], normal: [0, 0, 1] });
  assert.deepEqual(refOfItem(app, { kind: 'edge', bodyId: 'b', i: 1 }, { edges: { 1: { t: 'CIRCLE', cc: [1, 1, 0], r: 0.25 } } }), { body: 'Plate', edge: 1, type: 'CIRCLE', center: [1, 1, 0], radius: 0.25 });
  assert.deepEqual(refOfItem(app, { kind: 'profile', sketch: 's', key: 'k1' }), { sketch: 'Sketch1', region: 1 });
  assert.equal(refOfItem(app, { kind: 'plane', ref: { kind: 'origin', name: 'XY' } }), 'XY');
});

// ---------------------------------------------------------------- the samples
test('samples: Bolt Circle and Plate Marker read as add-ins; Plate Marker needs sketch Text', () => {
  assert.deepEqual(SAMPLES.map((s) => s.name), ['Bolt Circle', 'Plate Marker']);
  for (const s of SAMPLES) {
    const m = readManifest(s.files['manifest.json'], s.name);
    assert.equal(m.type, 'addin');
    assert.ok(s.files[m.main], `${s.name} has its main file`);
    new Function(s.files[m.main]); // it parses
  }
  assert.deepEqual(readManifest(SAMPLES[1].files['manifest.json']).needs, ['sketch-text']);
});

test('Bolt Circle: the dialog\'s values become a sketch of the bolt circle and its holes (one undo step)', async () => {
  const app = fakeApp();
  const sketches = [];
  Object.assign(app.automation, {
    async create_sketch(p) { sketches.push(['create', p]); app.doc.history.push('Create Sketch'); return { sketch: 'Sketch1', plane: { origin: [0, 0, 1], u_axis: [1, 0, 0], v_axis: [0, 1, 0] } }; },
    async edit_sketch(p) { sketches.push(['edit', p]); app.doc.history.push('Edit Sketch'); return { sketch: p.sketch }; },
  });
  const dialog = { async show() { return { plane: [{ body: 'Plate', face: 4, type: 'PLANE', center: [3, 2, 1], normal: [0, 0, 1] }], center: [], boltDia: 4, holeDia: 0.5, count: 4, start: 45, make: 'holes', $expr: { boltDia: 'BC', holeDia: '1/2 in', count: '4', start: '45 deg' } }; } };
  const { h, st, ribbon } = makeHost(app, { dialog });
  await st.scriptsSeed({ samples: SAMPLES });
  await h.startAddIn('Bolt Circle');
  const n = app.doc.history.undoStack.length;
  await ribbon.added[0].run();
  assert.equal(app.doc.history.undoStack.length, n + 1);
  assert.equal(app.doc.history.undoStack.at(-1).label, 'Bolt Circle');
  assert.deepEqual(sketches[0][1].plane, { body: 'Plate', face: 4 });
  const g = sketches[1][1].geometry;
  assert.deepEqual(g[0], { type: 'circle', id: 'boltCircle', center: [3, 2], diameter: 'BC', construction: true });
  assert.equal(g.length, 5);
  assert.equal(g[1].type, 'point');
  assert.ok(Math.abs(g[1].at[0] - (3 + 2 * Math.SQRT1_2)) < 1e-9 && Math.abs(g[1].at[1] - (2 + 2 * Math.SQRT1_2)) < 1e-9, 'the first hole at the start angle');
  const hole = app.calls.find((c) => c[0] === 'add_feature')[1];
  assert.deepEqual(hole, { command: 'hole', inputs: { points: { sketch: 'Sketch1', points: 'all' }, kind: 'simple', dia: '1/2 in', extent: 'all' } });
  await h.stop('Bolt Circle');
});

// (0.115.0 merge) sketch Text is in: Plate Marker is not grayed and its command makes a sketch with the text
test('Plate Marker: runs once sketch Text is in (sk.text); the part number as text on the face, one undo step', async () => {
  const { missingNeed } = await import('../src/scripting/manifest.js');
  const app = fakeApp();
  const pm = readManifest(SAMPLES[1].files['manifest.json']);
  assert.match(missingNeed(pm, app) || '', /Needs sketch Text/, 'a copy without sk.text grays it');
  app.cmds.set('sk.text', { id: 'sk.text' });
  assert.equal(missingNeed(pm, app), null, 'with sk.text it runs');
  const sketches = [];
  Object.assign(app.automation, {
    async create_sketch(p) { sketches.push(p); app.doc.history.push('Create Sketch'); return { sketch: 'Sketch1' }; },
  });
  const dialog = { async show() { return { face: [{ body: 'Plate', face: 2, type: 'PLANE', center: [3, 2, 0.5], normal: [0, 0, 1] }], text: 'PM-7', height: 0.5, angle: 0, $expr: { height: '1/2 in', angle: '0 deg' } }; } };
  const { h, st, ribbon } = makeHost(app, { dialog });
  await st.scriptsSeed({ samples: SAMPLES });
  await h.startAddIn('Plate Marker');
  const n = app.doc.history.undoStack.length;
  await ribbon.added.find((a) => a.spec.id === 'plateMarker').run();
  assert.equal(app.doc.history.undoStack.length, n + 1);
  assert.equal(app.doc.history.undoStack.at(-1).label, 'Plate Marker');
  assert.deepEqual(sketches[0].plane, { body: 'Plate', face: 2 });
  assert.deepEqual(sketches[0].geometry, [{ type: 'text', id: 'mark', text: 'PM-7', at: { world: [3, 2, 0.5] }, height: '1/2 in', angle: 0, align: 'center', valign: 'middle' }]);
  await h.stop('Plate Marker');
});

// ---------------------------------------------------------------- the scripts folder (desktop, browser)
test('electron/scripts.cjs: the folder listed, files read and written inside it only, samples once, removed kept', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'almost-scripts-'));
  try {
    const s1 = await store.seed(root, { samples: SAMPLES });
    assert.deepEqual(s1.added, ['Bolt Circle', 'Plate Marker']);
    const l = await store.list(root);
    assert.deepEqual(l.items.map((x) => x.name), ['Bolt Circle', 'Plate Marker']);
    assert.equal(readManifest(l.items[0].manifest, 'Bolt Circle').main, 'Bolt Circle.js');
    assert.match((await store.read(root, { name: 'Bolt Circle', file: 'Bolt Circle.js' })).text, /addCommand/);
    await assert.rejects(store.read(root, { name: 'Bolt Circle', file: '../Plate Marker/Plate Marker.js' }), /outside/);
    await assert.rejects(store.read(root, { name: '..', file: 'x' }), /not a script name/);
    assert.throws(() => store.fileIn(root, 'A', '/etc/passwd'), /not a file/);
    assert.deepEqual(await store.create(root, { name: 'bolt circle', files: {} }), { exists: true, dir: path.join(root, 'bolt circle') });
    await store.write(root, { name: 'Bolt Circle', file: 'notes/readme.txt', text: 'hi' });
    assert.equal(fs.readFileSync(path.join(root, 'Bolt Circle', 'notes', 'readme.txt'), 'utf8'), 'hi');
    const r = await store.remove(root, { name: 'Plate Marker' }, null);
    assert.equal(r.trashed, false);
    assert.ok(fs.existsSync(r.movedTo), 'never gone for good: moved aside');
    const s2 = await store.seed(root, { samples: SAMPLES });
    assert.deepEqual(s2.added, [], 'a sample removed stays removed');
    assert.deepEqual((await store.list(root)).items.map((x) => x.name), ['Bolt Circle']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('electron/scripts.cjs: the editor is the file type\'s Edit verb on Windows (Open would run a .js), the network one checked request', async () => {
  const w = store.editorCommand("C:\\Users\\me\\Bob's\\a.js", { platform: 'win32', env: {} });
  assert.equal(w.cmd, 'powershell.exe');
  assert.match(w.args.at(-1), /^Start-Process -FilePath 'C:\\Users\\me\\Bob''s\\a\.js' -Verb Edit$/);
  assert.deepEqual(w.then, { cmd: 'notepad.exe', args: ["C:\\Users\\me\\Bob's\\a.js"] });
  assert.deepEqual(store.editorCommand('/x.js', { platform: 'linux', env: { JDCAD_SCRIPT_EDITOR: 'ed' } }), { cmd: 'ed', args: ['/x.js'] });
  const seen = [];
  const fake = async (url, o) => { seen.push([url, o.method]); return { status: 200, ok: true, headers: new Map([['a', 'b']]), arrayBuffer: async () => new TextEncoder().encode('hi').buffer }; };
  const r = await store.fetchFor({ url: 'https://example.com/x', method: 'post', body: 'b' }, fake);
  assert.deepEqual(r, { status: 200, ok: true, headers: { a: 'b' }, text: 'hi' });
  assert.deepEqual(seen, [['https://example.com/x', 'POST']]);
  await assert.rejects(store.fetchFor({ url: 'ftp://x/y' }, fake), /http/);
  await assert.rejects(store.fetchFor({ url: 'https://x/y', method: 'TRACE' }, fake), /TRACE/);
});

test('the browser\'s scripts store: the same calls, kept in the page', async () => {
  const b = browserScripts();
  assert.deepEqual((await b.scriptsSeed({ samples: SAMPLES })).added, ['Bolt Circle', 'Plate Marker']);
  assert.deepEqual((await b.scriptsSeed({ samples: SAMPLES })).added, []);
  assert.equal((await b.scriptsCreate({ name: 'X', files: { 'X.js': '1' } })).created, true);
  assert.equal((await b.scriptsCreate({ name: 'x', files: {} })).exists, true);
  await b.scriptsWrite({ name: 'X', file: 'X.js', text: '2' });
  assert.equal((await b.scriptsRead({ name: 'X', file: 'X.js' })).text, '2');
  await assert.rejects(b.scriptsRead({ name: 'X', file: '../Bolt Circle/manifest.json' }), /not a file/);
  await b.scriptsRemove({ name: 'X' });
  assert.deepEqual((await b.scriptsList()).items.map((i) => i.name), ['Bolt Circle', 'Plate Marker']);
  assert.deepEqual(await b.scriptsEdit({ name: 'Bolt Circle', file: 'Bolt Circle.js' }), { opened: false });
  await assert.rejects(b.scriptsFetch({}), /desktop app/);
});

// ---------------------------------------------------------------- the Help pages (help/articles/jdcad/scripting since the 0.115.0 merge)
test('Help: the API pages are made from almost.d.ts (not stale); every page reads, links to pages and commands that exist', async () => {
  const { apiPages } = await import('../tools/almost-api-help.mjs');
  const { parseArticle, referencesOf } = await import('../src/help/markdown.js');
  const dir = new URL('../help/articles/jdcad/scripting/', import.meta.url);
  const pages = apiPages(fs.readFileSync(new URL('../src/scripting/almost.d.ts', import.meta.url), 'utf8'));
  for (const [id, text] of Object.entries(pages)) assert.equal(fs.readFileSync(new URL(`${id}.md`, dir), 'utf8'), text, `${id} is stale: node tools/almost-api-help.mjs`);
  const ids = new Set();
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.md')) ids.add(e.name.slice(0, -3)); } };
  walk(fileURLToPath(new URL('../help/articles/', import.meta.url)));
  const mine = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  for (const f of mine) ids.add(f.slice(0, -3));
  const cmds = new Set(['scripts.dialog', 'scripts.textCommands']);
  for (const f of mine) {
    const a = parseArticle(fs.readFileSync(new URL(f, dir), 'utf8'), { fileId: f.slice(0, -3) });
    const r = referencesOf(a);
    for (const h of r.help) assert.ok(ids.has(h), `${f}: no page ${h}`);
    for (const c of [...r.commands, ...r.shows]) assert.ok(cmds.has(c), `${f}: command ${c}`);
  }
  assert.ok(mine.includes('cad-scripts-dialog.md') && mine.includes('cad-scripts-textcommands.md') && mine.includes('cad-guide-writing-scripts.md') && mine.includes('cad-guide-making-addins.md'));
});

// ---------------------------------------------------------------- 0.118.0 fixes
test('0.118.0: a script run by the AI cannot wait for the person (confirm, dialog, files, a folder, the network): refused at once', async () => {
  const app = fakeApp();
  let asked = 0;
  const { h, st } = makeHost(app, { ask: async () => { asked++; return new Promise(() => {}); } }); // a person who never answers
  put(st, 'Ask', { type: 'script' }, "async function run() { return await almost.ui.confirm('Go?', 'Make it?'); }");
  const t0 = Date.now();
  await assert.rejects(h.toolCall({ action: 'run', name: 'Ask', confirmed_by_person: true }), /almost\.ui\.confirm \(a question\) waits for the person.*run through AI control.*Scripts and Add-Ins \(Run\)/);
  assert.ok(Date.now() - t0 < 5000, 'answered at once, not left waiting');
  assert.equal(asked, 0, 'no question was put up');
  put(st, 'Open', { type: 'script' }, 'async function run() { return await almost.files.open(); }');
  await assert.rejects(h.toolCall({ action: 'run', name: 'Open', confirmed_by_person: true }), /almost\.files\.open \(a file window\) waits for the person/);
  put(st, 'Save', { type: 'script' }, "async function run() { return await almost.files.save({ name: 'a.txt', text: 'x' }); }");
  await assert.rejects(h.toolCall({ action: 'run', name: 'Save', confirmed_by_person: true }), /almost\.files\.save/);
  put(st, 'Net', { type: 'script', permissions: ['network'] }, "async function run() { return await almost.net.fetch('https://example.com'); }");
  await assert.rejects(h.toolCall({ action: 'run', name: 'Net', confirmed_by_person: true }), /network question/);
  // a script that catches the refusal goes on
  put(st, 'Catch', { type: 'script' }, "async function run() { try { await almost.ui.confirm('Go?'); } catch (e) { return 'went on'; } }");
  assert.equal((await h.toolCall({ action: 'run', name: 'Catch', confirmed_by_person: true })).result, 'went on');
  // the person's own Run still asks
  const { h: h2, st: st2 } = makeHost(fakeApp());
  put(st2, 'Ask', { type: 'script' }, "async function run() { return await almost.ui.confirm('Go?', 'Make it?'); }");
  assert.equal((await h2.runScript('Ask')).value, true);
  // and the tool's description says so
  assert.match(TOOLS.find((t) => t.name === 'scripts').description, /cannot wait for the person/);
});

test('0.118.0: almost.info.app is the version; an add-in that did not start says why; parameters.set makes angles', async () => {
  const app = fakeApp();
  const { h, st } = makeHost(app);
  h.version = '9.9.9'; // boot keeps it on the host (scripting.version)
  put(st, 'Info', { type: 'script' }, 'async function run() { return almost.info.app; }');
  assert.equal((await h.runScript('Info')).value, '9.9.9');
  put(st, 'Bad Start', { type: 'addin' }, "throw new Error('no table here');");
  await assert.rejects(h.startAddIn('Bad Start'), /no table here/);
  const row = (await h.toolCall({ action: 'list' })).add_ins.find((a) => a.name === 'Bad Start');
  assert.equal(row.running, false);
  assert.match(row.did_not_start, /no table here/);
  // parameters.set: "30 deg" makes an angle; kind given wins; a length stays as before (no kind sent)
  assert.deepEqual(TOOL_CALLS['parameters.set']('Tilt', '30 deg')[1], { name: 'Tilt', expression: '30 deg', kind: 'angle' });
  assert.deepEqual(TOOL_CALLS['parameters.set']('N', '4', undefined, 'count')[1], { name: 'N', expression: '4', kind: 'count' });
  assert.deepEqual(TOOL_CALLS['parameters.set']('W', '24 in', 'duct width')[1], { name: 'W', expression: '24 in', comment: 'duct width' });
  assert.equal(TOOL_CALLS['parameters.set']('A', '1.5 rad')[1].kind, 'angle');
});
