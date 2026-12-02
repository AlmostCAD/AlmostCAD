// The new AlmostPDF preview (the AlmostPDF tab's other engine): the hub setting that picks it, the policy of its pages, the
// start-up script moved out of its index.html by build.mjs (tools/apdf-web.mjs), and the host page's trust in main.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { moveInlineModule, findWebBuild, copyWebBuild } from '../tools/apdf-web.mjs';

const require = createRequire(import.meta.url);
const hub = require('../electron/hub.cjs');
const jdpdf = require('../electron/jdpdf.cjs');
const palette = require('../electron/palette.cjs');

test('pdfEngine: the new AlmostPDF unless the person chose the classic one (0.124.1)', () => {
  assert.equal(hub.cleanHubPrefs(null).pdfEngine, 'preview', 'a new install opens the new one');
  assert.equal(hub.cleanHubPrefs({}).pdfEngine, 'preview');
  assert.equal(hub.cleanHubPrefs({ pdfEngine: 'classic' }).pdfEngine, 'preview', 'a hub.json from before 0.124.1 always wrote classic: it moves to the new one');
  assert.equal(hub.cleanHubPrefs({ pdfEngine: 'classic', enginesChosen: true }).pdfEngine, 'classic', 'a classic one the person chose stays');
  assert.equal(hub.cleanHubPrefs({ pdfEngine: 'preview', enginesChosen: true }).pdfEngine, 'preview');
  assert.equal(hub.cleanHubPrefs({ pdfEngine: 'rust', enginesChosen: true }).pdfEngine, 'classic', 'a chosen value that is neither is the classic one');
  assert.equal(hub.cleanHubPrefs({ pdfEngine: 'classic' }).enginesChosen, false);
  assert.equal(hub.cleanHubPrefs({ enginesChosen: true }).enginesChosen, true);
  assert.equal(hub.cleanHubPrefs(null, 'classic').pdfEngine, 'classic', 'a test run can start on the classic one');
  const kept = hub.cleanHubPrefs({ pdfEngine: 'classic', vectorEngine: 'preview', enginesChosen: true, showHome: false });
  assert.deepEqual([kept.pdfEngine, kept.vectorEngine, kept.showHome], ['classic', 'preview', false], 'the two choices and the other settings are kept apart');
});

test('cspFor: the new AlmostPDF\'s pages run under the plain page policy, nothing added', () => {
  for (const p of ['almostpdf-rs/index.html', '/almostpdf-rs/index.html', 'almostpdf-rs/host.html', 'almostpdf-rs/index.html?host=parent&control']) {
    assert.equal(hub.cspFor(p), hub.PAGE_CSP, p);
  }
  const scripts = hub.cspFor('almostpdf-rs/index.html').split('; ').find((d) => d.startsWith('script-src'));
  assert.equal(scripts, "script-src 'self' 'wasm-unsafe-eval'", 'no eval and no inline script');
  assert.match(hub.cspFor('almostpdf-rs/host.html'), /frame-src 'self'/, 'the host page may carry the program\'s own page');
  assert.match(hub.cspFor('index.html'), /unsafe-eval/, 'AlmostCAD\'s own page keeps its allowance');
});

test('the host page is trusted as the AlmostPDF page, the program\'s own page and others are not', () => {
  assert.equal(jdpdf.PDF_PAGE.test('app://jdcad/almostpdf-rs/host.html'), true);
  assert.equal(jdpdf.PDF_PAGE.test('app://jdcad/almostpdf-rs/host.html?x=1'), true);
  assert.equal(jdpdf.PDF_PAGE.test('app://jdcad/almostpdf-rs/index.html?host=parent&control'), false, 'the program in the iframe has no bridge');
  assert.equal(jdpdf.PDF_PAGE.test('app://jdcad/almostpdf-rs/host.html.evil'), false);
  assert.equal(jdpdf.PDF_PAGE.test('app://jdcad/jdpdf/index.html'), true, 'the classic page still is');
  assert.equal(jdpdf.PDF_PAGE.test('app://jdcad/index.html'), false);
});

const FIXTURE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Viewer</title>
<script type="module">
import init, * as bindings from './app-1.js';
const wasm = await init({ module_or_path: './app_bg.wasm' });
window.wasmBindings = bindings;
</script>
    <script src="./other.js"></script>
    <link rel="modulepreload" href="./app-1.js" />
  </head>
  <body><canvas id="c"></canvas></body>
</html>`;

test('build: the inline start-up script of the web build goes to a file the page points at', () => {
  const { html, js } = moveInlineModule(FIXTURE);
  assert.match(js, /^import init, \* as bindings from '\.\/app-1\.js';/);
  assert.match(js, /window\.wasmBindings = bindings;\n$/);
  assert.ok(!/<script type="module">/.test(html) && !/import init/.test(html), 'no inline script left');
  assert.ok(html.includes('<script type="module" src="./start.js"></script>'), 'the page loads start.js');
  assert.ok(html.includes('<script src="./other.js"></script>') && html.includes('<canvas id="c">') && html.includes('rel="modulepreload"'), 'the rest stays');
  assert.equal(moveInlineModule(html).js, '', 'a page with none left gives nothing more');
  assert.equal(moveInlineModule(html).html, html);
  const two = moveInlineModule('<script type="module">a()</script><p/><script type="module">b()</script>');
  assert.equal(two.js, 'a()\n\nb()\n');
  assert.equal(two.html, '<script type="module" src="./start.js"></script><p/>');
});

test('build: the web build is copied without its test page, found by APDF_WEB_DIR or beside the repo', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apdfrs-'));
  const src = path.join(tmp, 'web');
  fs.mkdirSync(path.join(src, 'snippets'), { recursive: true });
  fs.writeFileSync(path.join(src, 'index.html'), FIXTURE);
  fs.writeFileSync(path.join(src, 'host.html'), '<p>a test page</p>');
  fs.writeFileSync(path.join(src, 'snippets', 'a.js'), 'export {}');
  assert.equal(findWebBuild(tmp, { APDF_WEB_DIR: src }), src);
  assert.equal(findWebBuild(tmp, { APDF_WEB_DIR: path.join(tmp, 'nope') }), '');
  assert.equal(findWebBuild(path.join(tmp, 'repo'), {}), '', 'no build: nothing');
  fs.mkdirSync(path.join(tmp, 'almostpdf-rs', 'dist', 'web'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'almostpdf-rs', 'dist', 'web', 'index.html'), FIXTURE);
  fs.mkdirSync(path.join(tmp, 'repo'));
  assert.equal(findWebBuild(path.join(tmp, 'repo'), {}), path.join(tmp, 'almostpdf-rs', 'dist', 'web'), 'the sibling checkout\'s build');
  const out = path.join(tmp, 'out');
  assert.equal(copyWebBuild(src, out), true);
  assert.deepEqual(fs.readdirSync(out).sort(), ['index.html', 'snippets', 'start.js']);
  assert.ok(fs.readFileSync(path.join(out, 'start.js'), 'utf8').includes('window.wasmBindings'));
  assert.ok(!fs.readFileSync(path.join(out, 'index.html'), 'utf8').includes('import init'));
  assert.equal(copyWebBuild('', out), false);
  fs.writeFileSync(path.join(src, 'index.html'), '<html><body>no script</body></html>');
  assert.throws(() => copyWebBuild(src, path.join(tmp, 'out2')), /no inline module script/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('palette: the hub\'s own commands over AlmostPDF are rows of the program, in the section "hub"', () => {
  const rows = palette.cleanCommands([
    { id: 'use-preview', ws: 'hub', label: 'Use the New AlmostPDF (Preview)', where: 'AlmostPDF › Version', words: ['pdf', 'rust'] },
    { id: 'use-classic', ws: 'hub', label: 'Use the Classic AlmostPDF', where: 'AlmostPDF › Version' },
  ], 'jdpdf');
  assert.deepEqual(rows.map((r) => [r.key, r.ws, r.label, r.enabled]), [
    ['jdpdf:hub/use-preview', 'hub', 'Use the New AlmostPDF (Preview)', true],
    ['jdpdf:hub/use-classic', 'hub', 'Use the Classic AlmostPDF', true],
  ]);
  for (const r of rows) assert.ok(/^(Use the )[A-Z]/.test(r.label) && !/[.]$/.test(r.label), 'Title Case, no final full stop');
});
