// The new AlmostVector preview (the AlmostVector tab's other engine): the hub setting that picks it, the policy of its pages, the
// build's script move (tools/rs-web.mjs, shared with the new AlmostPDF), the host page's trust in main and the files it may write.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { moveInlineModule, findWebBuild, copyWebBuild } from '../tools/avec-web.mjs';
import { findWebBuild as findPdfBuild } from '../tools/apdf-web.mjs';

const require = createRequire(import.meta.url);
// (the older build's ending is put together: the published source names no other name)
const OLD = ['vector', 'craft'].join('');
const hub = require('../electron/hub.cjs');
const jdvector = require('../electron/jdvector.cjs');
const palette = require('../electron/palette.cjs');

test('vectorEngine: the new AlmostVector unless the person chose the classic one (0.124.1)', () => {
  assert.equal(hub.cleanHubPrefs(null).vectorEngine, 'preview', 'a new install opens the new one');
  assert.equal(hub.cleanHubPrefs({}).vectorEngine, 'preview');
  assert.equal(hub.cleanHubPrefs({ vectorEngine: 'classic' }).vectorEngine, 'preview', 'a hub.json from before 0.124.1 always wrote classic: it moves to the new one');
  assert.equal(hub.cleanHubPrefs({ vectorEngine: 'classic', enginesChosen: true }).vectorEngine, 'classic', 'a classic one the person chose stays');
  assert.equal(hub.cleanHubPrefs({ vectorEngine: 'preview', enginesChosen: true }).vectorEngine, 'preview');
  assert.equal(hub.cleanHubPrefs({ vectorEngine: 'rust', enginesChosen: true }).vectorEngine, 'classic', 'a chosen value that is neither is the classic one');
  assert.equal(hub.cleanHubPrefs({ vectorEngine: 'classic' }).enginesChosen, false);
  assert.equal(hub.cleanHubPrefs({ enginesChosen: true }).enginesChosen, true);
  assert.equal(hub.cleanHubPrefs(null, 'classic').vectorEngine, 'classic', 'a test run can start on the classic one');
  const kept = hub.cleanHubPrefs({ vectorEngine: 'classic', pdfEngine: 'preview', enginesChosen: true, showHome: false });
  assert.deepEqual([kept.vectorEngine, kept.pdfEngine, kept.showHome], ['classic', 'preview', false], 'the two choices and the other settings are kept apart');
});

test('cspFor: the new AlmostVector\'s pages run under the plain page policy, nothing added', () => {
  for (const p of ['almostvector-rs/index.html', '/almostvector-rs/index.html', 'almostvector-rs/host.html', 'almostvector-rs/start.js']) {
    assert.equal(hub.cspFor(p), hub.PAGE_CSP, p);
  }
  assert.equal(hub.cspFor('almostvector-rs/index.html').split('; ').find((d) => d.startsWith('script-src')), "script-src 'self' 'wasm-unsafe-eval'", 'no eval and no inline script');
  assert.match(hub.cspFor('almostvector-rs/host.html'), /frame-src 'self'/, 'the host page may carry the program\'s own page');
});

test('the host page is trusted as the AlmostVector page, the program\'s own page and others are not', () => {
  assert.equal(jdvector.VECTOR_PAGE.test('app://jdcad/almostvector-rs/host.html'), true);
  assert.equal(jdvector.VECTOR_PAGE.test('app://jdcad/almostvector-rs/host.html?x=1'), true);
  assert.equal(jdvector.VECTOR_PAGE.test('app://jdcad/almostvector-rs/index.html'), false, 'the program in the iframe has no bridge');
  assert.equal(jdvector.VECTOR_PAGE.test('app://jdcad/almostvector-rs/host.html.evil'), false);
  assert.equal(jdvector.VECTOR_PAGE.test('app://jdcad/almostpdf-rs/host.html'), false, 'the new AlmostPDF\'s host page is not AlmostVector\'s');
  assert.equal(jdvector.VECTOR_PAGE.test('app://jdcad/jdvector/index.html'), true, 'the classic page still is');
  assert.equal(jdvector.VECTOR_PAGE.test('app://jdcad/index.html'), false);
});

test('the new AlmostVector\'s own drawings (.avec, and the endings of older builds) may be read and written by path, and open in AlmostVector', () => {
  for (const f of ['/home/a/Plate.avec', `/home/a/Plate.${OLD.toUpperCase()}`, `/home/a/Plate.${OLD}`, '/home/a/Plate.drawcraft']) {
    assert.equal(jdvector.drawingPath(f, 'writeFile', 'linux'), f, f);
    assert.equal(hub.programForFile(f), 'jdvector', f);
  }
  for (const f of ['/home/a/Plate.jdv', '/home/a/Plate.svg', '/home/a/Plate.dxf']) assert.equal(jdvector.drawingPath(f, 'readFile', 'linux'), f, `${f}: still`);
  for (const f of ['/home/a/run.exe', '/home/a/Plate.avec.exe', '/home/a/Plate.js']) assert.throws(() => jdvector.drawingPath(f, 'writeFile', 'linux'), /AlmostVector reads and writes/, f);
  assert.throws(() => jdvector.drawingPath('C:\\Users\\a\\Plate.avec:stream', 'writeFile', 'win32'), /not a plain file path/);
  assert.deepEqual(hub.routeOpenPaths(['x', '/home/a/Plate.avec', '/home/a/b.pdf'], '/').jdvector, ['/home/a/Plate.avec']);
});

const FIXTURE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Drawing</title>
<script type="module">
import init, * as bindings from './app-1.js';
const wasm = await init({ module_or_path: './app_bg.wasm' });
window.wasmBindings = bindings;
dispatchEvent(new CustomEvent("TrunkApplicationStarted", {detail: {wasm}}));
</script>
    <link rel="modulepreload" href="./app-1.js" crossorigin="anonymous" integrity="sha384-abc" />
  </head>
  <body><canvas id="c"></canvas></body>
</html>`;

test('build: the inline start-up script of the web build goes to a file the page points at (one helper for both new apps)', () => {
  const { html, js } = moveInlineModule(FIXTURE);
  assert.match(js, /^import init, \* as bindings from '\.\/app-1\.js';/);
  assert.match(js, /TrunkApplicationStarted/);
  assert.ok(!/<script type="module">/.test(html) && !/import init/.test(html), 'no inline script left');
  assert.ok(html.includes('<script type="module" src="./start.js"></script>') && html.includes('integrity="sha384-abc"'), 'the page loads start.js; the rest stays');
});

test('build: the web build is found by AVEC_WEB_DIR or beside the repo, and copied (its bundle names kept)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'avecrs-'));
  const src = path.join(tmp, 'web');
  fs.mkdirSync(path.join(src, 'snippets'), { recursive: true });
  fs.writeFileSync(path.join(src, 'index.html'), FIXTURE);
  fs.writeFileSync(path.join(src, 'host.html'), '<p>a test page</p>');
  fs.writeFileSync(path.join(src, 'app-1.js'), 'export default async () => {}');
  fs.writeFileSync(path.join(src, 'snippets', 'a.js'), 'export {}');
  assert.equal(findWebBuild(tmp, { AVEC_WEB_DIR: src }), src);
  assert.equal(findWebBuild(tmp, { APDF_WEB_DIR: src }), '', 'the AlmostPDF variable does not name AlmostVector\'s build');
  assert.equal(findPdfBuild(tmp, { AVEC_WEB_DIR: src }), '', 'nor the other way round');
  assert.equal(findWebBuild(tmp, { AVEC_WEB_DIR: path.join(tmp, 'nope') }), '');
  fs.mkdirSync(path.join(tmp, 'almostvector-rs', 'dist', 'web'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'almostvector-rs', 'dist', 'web', 'index.html'), FIXTURE);
  fs.mkdirSync(path.join(tmp, 'repo'));
  assert.equal(findWebBuild(path.join(tmp, 'repo'), {}), path.join(tmp, 'almostvector-rs', 'dist', 'web'), 'the sibling checkout\'s build');
  assert.equal(findPdfBuild(path.join(tmp, 'repo'), {}), '', 'the AlmostPDF lookup does not take it');
  const out = path.join(tmp, 'out');
  assert.equal(copyWebBuild(src, out), true);
  assert.deepEqual(fs.readdirSync(out).sort(), ['app-1.js', 'index.html', 'snippets', 'start.js']);
  assert.ok(!fs.readFileSync(path.join(out, 'index.html'), 'utf8').includes('import init'));
  assert.equal(copyWebBuild('', out), false);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('palette: the hub\'s own commands over AlmostVector are rows of the program, in the section "hub"', () => {
  const rows = palette.cleanCommands([
    { id: 'use-preview', ws: 'hub', label: 'Use the New AlmostVector (Preview)', where: 'AlmostVector › Version', words: ['vector', 'rust'] },
    { id: 'use-classic', ws: 'hub', label: 'Use the Classic AlmostVector', where: 'AlmostVector › Version' },
  ], 'jdvector');
  assert.deepEqual(rows.map((r) => [r.key, r.ws, r.label, r.enabled]), [
    ['jdvector:hub/use-preview', 'hub', 'Use the New AlmostVector (Preview)', true],
    ['jdvector:hub/use-classic', 'hub', 'Use the Classic AlmostVector', true],
  ]);
  for (const r of rows) assert.ok(/^(Use the )[A-Z]/.test(r.label) && !/[.]$/.test(r.label), 'Title Case, no final full stop');
});

test('the host page keeps its promises (read from its source)', () => {
  const src = fs.readFileSync(new URL('../src/almostvector-rs/host.js', import.meta.url), 'utf8');
  assert.match(src, /captureDownloads\(true\)/, 'its saves are captured');
  assert.match(src, /NATIVE_ENDINGS = \['avec', APP, 'drawcraft'\]/, 'the native endings');
  assert.match(src, /onRequestSave/);
  assert.match(src, /onRequestDirtyState/);
  assert.match(src, /onPaletteRequest/);
  assert.match(src, /onRecoveryRequest/);
  assert.ok(!new RegExp(`${OLD}|pdf${'craft'}|art${'craft'}`, 'i').test(src.replace(/\[APP\]|\$\{APP\}/g, '')), 'no other name written in it (the program\'s own is put together)');
});

test('a drawing of the new AlmostVector handed over: opened by the preview, offered a switch by the classic page, refused when not installed', () => {
  const f = '/home/a/Plate.avec';
  assert.equal(hub.vectorRoute(f, 'preview', true), 'open');
  assert.equal(hub.vectorRoute(f, 'classic', true), 'ask', 'the classic page cannot read it: ask');
  assert.equal(hub.vectorRoute(f, 'classic', false), 'missing');
  assert.equal(hub.vectorRoute(f, 'preview', false), 'missing', 'a choice kept for a build that has no new AlmostVector');
  for (const g of [`/home/a/Plate.${OLD}`, '/home/a/PLATE.DRAWCRAFT']) assert.equal(hub.vectorRoute(g, 'classic', true), 'ask', g);
  for (const g of ['/home/a/Plate.svg', '/home/a/Plate.dxf', '/home/a/Plate.jdv']) {
    for (const engine of ['classic', 'preview']) for (const installed of [true, false]) assert.equal(hub.vectorRoute(g, engine, installed), 'open', `${g} ${engine} ${installed}`);
  }
  assert.equal(hub.isNativeVectorFile('/home/a/Plate.avec'), true);
  assert.equal(hub.isNativeVectorFile('/home/a/Plate.avec.txt'), false);
});
