// The web version's pieces (0.31): the flag, the commands it leaves out, the remembered-file paths, AlmostPDF's copies of
// the web modules (they must not drift from AlmostCAD's), and the site tools/build-web.mjs makes. The pages themselves:
// e2e/web1.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isWeb, WEB_HIDDEN_COMMANDS } from '../src/core/web.js';
import { isWebPath, available } from '../src/io/webfiles.js';
import { fileURLToPath } from 'node:url';
import { PDF_DIR } from './helpers/siblings.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('web: the flag is off unless the web build put it in the page', () => {
  assert.equal(isWeb(), false);
  globalThis.__ALMOST_WEB__ = true;
  try { assert.equal(isWeb(), true); } finally { delete globalThis.__ALMOST_WEB__; }
  assert.equal(isWeb(), false);
});

test('web: the commands it leaves out are AlmostCAM\'s, and every one is a real command id', () => {
  const src = ['src/duct/index.js', 'src/duct/jdfit.js', 'src/takeoff/index.js', 'src/drawings/commands.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  for (const id of WEB_HIDDEN_COMMANDS) assert.ok(src.includes(`'${id}'`), `${id} is not a command id any more`);
  assert.ok(!WEB_HIDDEN_COMMANDS.has('duct.list'), 'the duct fitting list stays (AlmostCAD\'s own)');
});

test('web: a remembered file\'s path is web:<n>/<name>, its basename the file\'s name', () => {
  assert.ok(isWebPath('web:3/Push bar.ac3d'));
  assert.ok(!isWebPath('C:\\Users\\x\\a.ac3d'));
  assert.ok(!isWebPath('web:/a.ac3d'));
  assert.equal('web:12/Sheet.pdf'.split(/[\\/]/).pop(), 'Sheet.pdf');
  assert.equal(available(), false, 'no file pickers in Node');
});

// AlmostPDF found as build.mjs finds it (JDPDF_DIR, else ../AlmostPDF or ../JDPDF): skipped, saying so, when it is not there
const PDF_HERE = fs.existsSync(path.join(PDF_DIR, 'src', 'webfiles.js'));
test('web: AlmostPDF\'s copies of webfiles.js and webstore.js are AlmostCAD\'s, word for word', { skip: !PDF_HERE && `AlmostPDF was not found beside this repo (put it next to it as AlmostPDF or JDPDF, or set JDPDF_DIR): looked in ${PDF_DIR}` }, () => {
  const pdfDir = PDF_DIR;
  for (const f of ['webfiles.js', 'webstore.js']) {
    const ours = fs.readFileSync(path.join(ROOT, 'src', 'io', f), 'utf8');
    const theirs = fs.readFileSync(path.join(pdfDir, 'src', f), 'utf8').split('\n').slice(1).join('\n');
    assert.equal(theirs, ours, `JDPDF/src/${f} drifted from AlmostCAD's src/io/${f} (copy it over again, keeping its first line)`);
  }
});

test('web: the site has the hub, the three programs and no desktop-only files', { skip: !fs.existsSync(path.join(ROOT, 'dist', 'app.js')) && 'build first' }, async () => {
  const out = path.join(ROOT, 'scratch', 'web-unit');
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-web.mjs')], { env: { ...process.env, WEB_OUT: path.relative(ROOT, out) }, cwd: ROOT, stdio: 'ignore' });
  const has = (f) => fs.existsSync(path.join(out, f));
  for (const f of ['index.html', 'cad.html', 'jdtakeoff/index.html', 'jdpdf/index.html', 'palette.html', 'webhub.js', 'sw.js', 'manifest.webmanifest', 'occt.wasm']) assert.ok(has(f), `${f} missing`);
  for (const f of ['mcp', 'main', 'splash.html', 'splash.js', 'prompt.html', 'prompt.js', 'hub.html', 'app.js.map']) assert.ok(!has(f), `${f} should not be in the web version`);
  for (const f of ['index.html', 'cad.html', 'jdtakeoff/index.html', 'jdpdf/index.html', 'palette.html']) {
    const html = fs.readFileSync(path.join(out, f), 'utf8');
    assert.ok(html.indexOf('__ALMOST_WEB__') > 0 && html.indexOf('__ALMOST_WEB__') < html.indexOf('<script type="module"'), `${f}: the web flag comes before the page's own script`);
  }
  const sw = fs.readFileSync(path.join(out, 'sw.js'), 'utf8');
  assert.ok(!sw.includes('__FILES__') && !sw.includes('__CACHE_VERSION__') && /"cad\.html"/.test(sw), 'the offline copy lists this version\'s files');
  // (c119w) AlmostCAD's page in parts: app.js and its chunks, every chunk in the offline copy and in its background list
  const chunks = fs.readdirSync(path.join(out, 'chunks')).filter((f) => f.endsWith('.js'));
  assert.ok(chunks.length > 3 && chunks.some((f) => f.startsWith('toolsets-')), `AlmostCAD's parts are in chunks/ (${chunks.length})`);
  assert.ok(!sw.includes('__PRECACHE__'), 'the background list is written in');
  const pre = JSON.parse(sw.match(/const PRECACHE = (\[[^\]]*\]);/)[1]);
  assert.deepEqual(pre.sort(), chunks.map((f) => `chunks/${f}`).sort(), 'every part, fetched in the background after a start');
  for (const f of pre) assert.ok(sw.includes(`"${f}"`), `${f} is one of this version's files`);
  assert.ok(fs.statSync(path.join(out, 'app.js')).size < 1048576, 'app.js is the small start of AlmostCAD (its parts are chunks)');
  // (0.84.0) a site kept private behind a sign-in: the manifest asked for with the sign-in; the sign-in's own files,
  // the host's 404 page and robots.txt, none of them in the offline copy
  for (const f of ['index.html', 'cad.html', 'jdtakeoff/index.html', 'jdpdf/index.html', 'palette.html', 'help/index.html']) {
    assert.match(fs.readFileSync(path.join(out, f), 'utf8'), /<link rel="manifest" href="(\.\.\/)*manifest\.webmanifest" crossorigin="use-credentials">/, `${f}: the manifest asked for with the sign-in`);
  }
  for (const f of ['signin.txt', 'signed-in.html', '404.html', 'robots.txt']) {
    assert.ok(has(f), `${f} missing`);
    assert.ok(!sw.includes(`"${f}"`), `${f} is not in the offline copy`);
  }
  assert.match(fs.readFileSync(path.join(out, 'robots.txt'), 'utf8'), /Disallow: \//);
  assert.match(fs.readFileSync(path.join(out, 'signed-in.html'), 'utf8'), /BroadcastChannel\('almostcad-signin'\)/);
  fs.rmSync(out, { recursive: true, force: true });
});
