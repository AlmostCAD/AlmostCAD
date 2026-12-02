// The new AlmostTakeoff preview (the AlmostTakeoff tab's other engine): the hub setting that picks it, the policy of its pages, the
// web build's copy (tools/atk-web.mjs over tools/rs-web.mjs), the host page's trust in main and the review file beside a set, and
// AI control's actions as the host page maps them onto the program's control channel (src/almosttakeoff-rs/ai.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { findWebBuild, copyWebBuild } from '../tools/atk-web.mjs';
import { findWebBuild as findVectorBuild } from '../tools/avec-web.mjs';
import { createTakeoffAi, READING_WORDS, textOf } from '../src/almosttakeoff-rs/ai.js';

const require = createRequire(import.meta.url);
const hub = require('../electron/hub.cjs');
const jdtakeoff = require('../electron/jdtakeoff.cjs');
const palette = require('../electron/palette.cjs');

test('takeoffEngine: the new AlmostTakeoff unless the person chose the classic one, a choice of its own (0.126.0: the new one has OCR)', () => {
  assert.equal(hub.cleanHubPrefs(null).takeoffEngine, 'preview', 'a new install opens the new one');
  assert.equal(hub.cleanHubPrefs({ takeoffEngine: 'classic' }).takeoffEngine, 'preview', 'a value the person never chose is not a choice');
  assert.equal(hub.cleanHubPrefs({ takeoffEngine: 'classic', takeoffChosen: true }).takeoffEngine, 'classic', 'a classic one the person chose stays');
  assert.equal(hub.cleanHubPrefs({ takeoffEngine: 'preview', takeoffChosen: true }).takeoffEngine, 'preview');
  assert.equal(hub.cleanHubPrefs({ takeoffEngine: 'rust', takeoffChosen: true }).takeoffEngine, 'classic');
  assert.equal(hub.cleanHubPrefs({ pdfEngine: 'classic', vectorEngine: 'classic', enginesChosen: true }).takeoffEngine, 'preview',
    'a person who chose the classic AlmostPDF and AlmostVector still gets the new AlmostTakeoff until they choose one');
  const k = hub.cleanHubPrefs({ takeoffEngine: 'classic', takeoffChosen: true, pdfEngine: 'preview', enginesChosen: true });
  assert.deepEqual([k.takeoffEngine, k.takeoffChosen, k.pdfEngine], ['classic', true, 'preview'], 'kept apart from the others');
  assert.equal(hub.cleanHubPrefs(null, 'classic').takeoffEngine, 'classic', 'a test run can start on the classic one');
  assert.equal(hub.cleanHubPrefs({ takeoffEngine: 'preview', takeoffChosen: true }, 'classic').takeoffEngine, 'preview', 'a choice wins over the run\'s default');
});

test('cspFor: the new AlmostTakeoff\'s pages run under the plain page policy (WebAssembly yes, no inline script)', () => {
  for (const p of ['almosttakeoff-rs/index.html', 'almosttakeoff-rs/host.html', 'almosttakeoff-rs/start.js']) assert.equal(hub.cspFor(p), hub.PAGE_CSP, p);
  assert.equal(hub.cspFor('almosttakeoff-rs/index.html').split('; ').find((d) => d.startsWith('script-src')), "script-src 'self' 'wasm-unsafe-eval'");
});

test('the host page is trusted as the AlmostTakeoff page; the program in its iframe and other pages are not', () => {
  const T = jdtakeoff.TAKEOFF_PAGE;
  assert.equal(T.test('app://jdcad/almosttakeoff-rs/host.html'), true);
  assert.equal(T.test('app://jdcad/almosttakeoff-rs/host.html#x'), true);
  assert.equal(T.test('app://jdcad/almosttakeoff-rs/index.html?host=parent&control'), false, 'the program has no bridge');
  assert.equal(T.test('app://jdcad/almosttakeoff-rs/host.html.evil'), false);
  assert.equal(T.test('app://jdcad/almostvector-rs/host.html'), false);
  assert.equal(T.test('app://jdcad/jdtakeoff/index.html'), true, 'the classic page still is');
});

test('the review file beside a set: "<set file>.review.json", only for a drawing set', () => {
  assert.equal(jdtakeoff.reviewBeside('/home/me/Jobs/Sample Set.pdf'), '/home/me/Jobs/Sample Set.pdf.review.json');
  assert.equal(jdtakeoff.reviewBeside('/home/me/a.DXF'), '/home/me/a.DXF.review.json');
  for (const bad of ['relative.pdf', '/home/me/a.exe', '/home/me/model.ifc', '', null]) assert.throws(() => jdtakeoff.reviewBeside(bad), undefined, String(bad));
});

const FIXTURE = `<!doctype html><html><head>
<script type="module">
import init, * as bindings from './almosttakeoff-web-1.js';
const wasm = await init({ module_or_path: './almosttakeoff-web-1_bg.wasm' });
dispatchEvent(new CustomEvent("TrunkApplicationStarted", {detail: {wasm}}));
</script></head><body><canvas id="almosttakeoff"></canvas></body></html>`;

test('build: the web build is found by TKRS_WEB_DIR or in the sibling checkout\'s trunk output, and copied without its lock file', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atkrs-'));
  const src = path.join(tmp, 'web');
  fs.mkdirSync(src);
  fs.writeFileSync(path.join(src, 'index.html'), FIXTURE);
  fs.writeFileSync(path.join(src, '.trunk-lock'), '');
  fs.writeFileSync(path.join(src, 'almosttakeoff-web-1.js'), 'export default async () => {}');
  assert.equal(findWebBuild(tmp, { TKRS_WEB_DIR: src }), src);
  assert.equal(findWebBuild(tmp, { AVEC_WEB_DIR: src }), '', 'another program\'s variable does not name it');
  assert.equal(findVectorBuild(tmp, { TKRS_WEB_DIR: src }), '', 'nor the other way round');
  const trunk = path.join(tmp, 'almosttakeoff-rs', 'apps', 'almosttakeoff-web', 'dist');
  fs.mkdirSync(trunk, { recursive: true });
  fs.writeFileSync(path.join(trunk, 'index.html'), FIXTURE);
  fs.mkdirSync(path.join(tmp, 'repo'));
  assert.equal(findWebBuild(path.join(tmp, 'repo'), {}), trunk);
  const out = path.join(tmp, 'out');
  assert.equal(copyWebBuild(src, out), true);
  assert.deepEqual(fs.readdirSync(out).sort(), ['almosttakeoff-web-1.js', 'index.html', 'start.js']);
  assert.match(fs.readFileSync(path.join(out, 'start.js'), 'utf8'), /TrunkApplicationStarted/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('palette: the hub\'s own commands over AlmostTakeoff are rows of the program, in the section "hub"', () => {
  const rows = palette.cleanCommands([
    { id: 'use-preview', ws: 'hub', label: 'Use the New AlmostTakeoff (Preview)', where: 'AlmostTakeoff › Version' },
    { id: 'use-classic', ws: 'hub', label: 'Use the Classic AlmostTakeoff', where: 'AlmostTakeoff › Version' },
  ], 'takeoff');
  assert.deepEqual(rows.map((r) => [r.key, r.label]), [['takeoff:hub/use-preview', 'Use the New AlmostTakeoff (Preview)'], ['takeoff:hub/use-classic', 'Use the Classic AlmostTakeoff']]);
});

/** The program's control channel as a fake: sets by name, a reading that takes `readFor` state calls. */
function fakeProgram({ readFor = 0 } = {}) {
  const calls = [];
  const p = { sets: [], reading: 0, calls };
  p.request = async (method, params) => {
    calls.push([method, params]);
    if (method === 'state') {
      if (p.reading > 0) { p.reading--; return { reading: { name: 'x', done: 1, total: 3 }, sets: p.sets }; }
      return { reading: null, sets: p.sets, error: null };
    }
    if (method === 'export') return { name: params.kind === 'csv' ? 'Sample Set takeoff.csv' : `Sample Set ${params.sheet}.takeoff.json`, data: new TextEncoder().encode(params.kind === 'csv' ? '﻿Tag,CFM' : '{"a":1}'), bytes: 9 };
    if (method === 'tool.call') {
      if (params.name === 'boom') throw new Error('No set is shown.');
      if (params.name === 'switch') p.sets.forEach((s) => { s.active = s.id === params.args.set; });
      return { tool: params.name, args: params.args };
    }
    return {};
  };
  p.open = (name, file) => {
    const same = p.sets.findIndex((s) => s.path === file); // (the program replaces a set of the same path)
    if (same >= 0) p.sets.splice(same, 1);
    p.sets.forEach((s) => { s.active = false; });
    p.sets.push({ id: `set${p.sets.length + 1}`, name, path: file, active: true, dirty: false });
    p.reading = readFor;
  };
  return p;
}

function ai(prog, extra = {}) {
  const log = [];
  const files = new Map();
  const deps = {
    request: prog.request,
    openPath: async (f) => { log.push(['open', f]); files.set(f, f); prog.open(path.basename(f), f); },
    pathOf: (p) => files.get(p) || '',
    flush: async () => { log.push(['flush']); return prog.sets.filter((s) => s.active).map((s) => ({ name: s.name, path: s.path, file: `${s.path}.review.json` })); },
    writeFile: async (a) => { log.push(['write', a.path, a.overwrite]); if (a.path.endsWith('taken.csv') && !a.overwrite) throw new Error('taken.csv already exists'); },
    sendTakeoff: async (a) => { log.push(['send', a.setPath, a.name, a.json]); return { file: `/home/me/${a.name}.takeoff.json`, ok: true }; },
    almostcamJob: async (sheet) => (sheet === 'M-601' ? { refused: 'Nothing to cut: no duct run of Sample Set M-601 is in the takeoff' } : { doc: { items: [{ name: 'A' }, { name: 'B' }], specials: [] }, name: sheet === 'all' ? 'Sample Set' : `Sample Set ${sheet}` }),
    sendAlmostcam: async (sheet) => { log.push(['almostcam', sheet]); return sheet === 'M-601' ? { refused: 'Nothing to cut: no duct run of Sample Set M-601 is in the takeoff' } : { r: { ok: true, name: `Sample Set ${sheet}`, items_total: 12, items_ok: 11, item_errors: 1 } }; },
    sleep: async () => {},
    ...extra,
  };
  return { a: createTakeoffAi(deps), log, files };
}

test('AI control: open reads the set through the hub, state says reading until it is read, a set open already is only brought forward', async () => {
  const prog = fakeProgram({ readFor: 2 });
  const { a, log } = ai(prog);
  const r = await a.call({ method: 'almosttakeoff', params: { action: 'open', path: '/home/me/Sample Set.pdf' } });
  assert.deepEqual(r, { ok: true, result: { state: 'reading', name: 'Sample Set.pdf', message: READING_WORDS } });
  assert.deepEqual(log.map((x) => x[0]), ['flush', 'open'], 'the answers on disk first, then the set');
  const s1 = await a.call({ method: 'almosttakeoff', params: { action: 'state' } });
  assert.equal(s1.result.state, 'reading', 'no wait: reading');
  const s2 = await a.call({ method: 'almosttakeoff', params: { action: 'state', wait: 20 } });
  assert.equal(s2.result.tool, 'state', 'with wait: held until the program read it, then its own answer');
  const again = await a.call({ method: 'almosttakeoff', params: { action: 'open', path: '/HOME/ME/Sample Set.pdf' } });
  assert.equal(again.result.state, 'open', 'not read again');
  assert.equal(log.filter((x) => x[0] === 'open').length, 1);
  // another set of the same name from another folder is a set of its own
  const other = await a.call({ method: 'almosttakeoff', params: { action: 'open', path: '/home/me/Other job/Sample Set.pdf' } });
  assert.equal(other.result.state, 'reading', 'the other one is read');
  assert.deepEqual(prog.sets.map((s) => s.path), ['/home/me/Sample Set.pdf', '/home/me/Other job/Sample Set.pdf']);
});

test('AI control: read opens the set on show again (answers first), stop with nothing read says so, save writes beside the set', async () => {
  const prog = fakeProgram();
  const { a, log } = ai(prog);
  await a.call({ method: 'almosttakeoff', params: { action: 'open', path: '/home/me/Sample Set.pdf' } });
  log.length = 0;
  const r = await a.call({ method: 'almosttakeoff', params: { action: 'read' } });
  assert.equal(r.result.state, 'reading');
  assert.deepEqual(log, [['flush'], ['open', '/home/me/Sample Set.pdf']]);
  const st = await a.call({ method: 'almosttakeoff', params: { action: 'stop' } });
  assert.deepEqual(st.result, { stopped: false, message: 'AI control is not reading a drawing set now.' });
  const sv = await a.call({ method: 'almosttakeoff', params: { action: 'save' } });
  assert.deepEqual(sv.result, { saved: true, file: 'Sample Set.pdf.review.json', message: 'The review is saved beside the set.' });
});

test('AI control: stop while a set is read runs the program\'s Stop (the set is not opened)', async () => {
  const prog = fakeProgram({ readFor: 5 });
  const { a } = ai(prog);
  await a.call({ method: 'almosttakeoff', params: { action: 'open', path: '/home/me/Sample Set.pdf' } });
  const st = await a.call({ method: 'almosttakeoff', params: { action: 'stop' } });
  assert.equal(st.ok, true);
  assert.equal(st.result.stopped, true);
  assert.match(st.result.message, /^Stopped: the set was not opened/);
  assert.deepEqual(prog.calls.filter(([m]) => m === 'execute').map(([, p]) => p), [{ command: 'set.stop' }], 'the program\'s own Stop');
});

test('AI control: export writes the program\'s file at the path named (never over a file unless overwrite), with the tool\'s rules', async () => {
  const prog = fakeProgram();
  const { a, log } = ai(prog);
  await a.call({ method: 'almosttakeoff', params: { action: 'open', path: '/home/me/Sample Set.pdf' } });
  const call = (p) => a.call({ method: 'almosttakeoff', params: { action: 'export', ...p } });
  assert.equal((await call({ format: 'csv', path: '/home/me/out.csv' })).ok, true);
  assert.deepEqual(log.at(-1), ['write', '/home/me/out.csv', false]);
  assert.match((await call({ format: 'csv', path: '/home/me/taken.csv' })).error, /^Not written: taken\.csv already exists/);
  assert.equal((await call({ format: 'csv', path: '/home/me/taken.csv', overwrite: true })).ok, true);
  assert.match((await call({ format: 'csv', path: 'out.csv' })).error, /absolute path/);
  assert.match((await call({ format: 'csv', path: '/home/me/out.json' })).error, /named \.csv/);
  assert.match((await call({ format: 'takeoff_json', path: '/home/me/t.json' })).error, /needs sheet/);
  assert.equal((await call({ format: 'takeoff_json', path: '/home/me/t.json', sheet: 'M-101' })).ok, true);
  const jj = await call({ format: 'job_json', path: '/home/me/j.json', sheet: 'all' });
  assert.equal(jj.ok, true, JSON.stringify(jj));
  assert.equal(jj.result.pieces, 2, 'the AlmostCAM job written: its pieces');
  assert.match((await call({ format: 'job_json', path: '/home/me/j.json' })).error, /needs sheet/);
  assert.match((await call({ format: 'job_json', path: '/home/me/j.json', sheet: 'M-601' })).error, /^Nothing to cut/, 'the classic page\'s refusal');
  assert.match((await call({ format: 'pdf', path: '/home/me/j.pdf' })).error, /csv, takeoff_json or job_json/);
});

test('AI control: send hands the sheet\'s takeoff to AlmostCAD TAKEOFF beside the set, or its job to AlmostCAM', async () => {
  const prog = fakeProgram();
  const { a, log } = ai(prog);
  await a.call({ method: 'almosttakeoff', params: { action: 'open', path: '/home/me/Sample Set.pdf' } });
  const r = await a.call({ method: 'almosttakeoff', params: { action: 'send', to: 'takeoff', sheet: 'M-101' } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(log.at(-1), ['send', '/home/me/Sample Set.pdf', 'Sample Set M-101', '{"a":1}']);
  assert.equal(r.result.file, 'Sample Set M-101.takeoff.json');
  const cam = await a.call({ method: 'almosttakeoff', params: { action: 'send', to: 'almostcam', sheet: 'M-101' } });
  assert.equal(cam.ok, true, JSON.stringify(cam));
  assert.deepEqual([cam.result.sent, cam.result.job, cam.result.pieces, cam.result.to_look_at], ['almostcam', 'Sample Set M-101', 12, 1]);
  assert.deepEqual(log.at(-1), ['almostcam', 'M-101']);
  assert.match((await a.call({ method: 'almosttakeoff', params: { action: 'send', to: 'almostcam', sheet: 'M-601' } })).error, /^Nothing to cut/);
  assert.match((await a.call({ method: 'almosttakeoff', params: { action: 'send', to: 'almostcam' } })).error, /needs sheet/);
  assert.match((await a.call({ method: 'almosttakeoff', params: { action: 'send', to: 'takeoff' } })).error, /needs sheet/);
});

test('AI control: the review actions are the program\'s own (tool.call), its refusals come back as errors, close writes the answers first', async () => {
  const prog = fakeProgram();
  const { a, log } = ai(prog);
  const r = await a.call({ method: 'almosttakeoff', params: { action: 'accept', ids: ['p0:r:1'], read: 1 } });
  assert.deepEqual(r, { ok: true, result: { tool: 'accept', args: { ids: ['p0:r:1'], read: 1 } } });
  assert.deepEqual(await a.call({ method: 'almosttakeoff', params: { action: 'boom' } }), { ok: false, error: 'No set is shown.' });
  log.length = 0;
  await a.call({ method: 'almosttakeoff', params: { action: 'close', set: 'set1' } });
  assert.deepEqual(log, [['flush']]);
  assert.deepEqual(prog.calls.at(-1), ['tool.call', { name: 'close', args: { set: 'set1' } }]);
});

test('a file the program hands back reads as text from data or base64', () => {
  assert.equal(textOf({ data: new TextEncoder().encode('a,b') }), 'a,b');
  assert.equal(textOf({ base64: Buffer.from('x;y').toString('base64') }), 'x;y');
  assert.equal(textOf({}), '');
});

test('the host page keeps its promises (read from its source)', () => {
  const src = fs.readFileSync(new URL('../src/almosttakeoff-rs/host.js', import.meta.url), 'utf8');
  for (const hook of ['onOpenFile', 'onRecoveryRequest', 'onPaletteRequest', 'onAutomationCall', 'readReviewBeside', 'exportFile', 'rendererReady']) assert.ok(src.includes(hook), hook);
  assert.match(src, /frame\.src = '\.\/index\.html\?host=parent&control'/, 'the program with its control channel and the host bridge');
  assert.match(src, /\.review\.json/, 'the answers beside the set');
  const html = fs.readFileSync(new URL('../src/almosttakeoff-rs/host.html', import.meta.url), 'utf8');
  assert.match(html, /#ui\.jdpdf \{ position: fixed; inset: auto; top: 0; left: 0; width: 0; height: 0;/, 'the kit\'s root never covers the program');
});
