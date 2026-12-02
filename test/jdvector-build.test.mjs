// AlmostVector's build into dist/jdvector/ (0.109.0, build.mjs): its files, its notices, the dependencies pinned in this repo.
// Reads dist/ as the last `node build.mjs` left it (the build test of every program here does the same).
import test from 'node:test';
import { VECTOR_DIR } from './helpers/siblings.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'dist', 'jdvector');
const JDV = VECTOR_DIR;
const built = fs.existsSync(path.join(OUT, 'index.html'));
const skip = !built && 'dist/jdvector is not built (node build.mjs)';
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));

test('jdvector build: the page, its bundle, its styles, its icons and its notices are in dist/jdvector', { skip }, () => {
  for (const f of ['index.html', 'app.js', 'app.css', 'jdvector.png', 'jdvector.ico', 'jdvector.svg', 'version.json', 'third-party-licenses.txt']) assert.ok(fs.existsSync(path.join(OUT, f)), f);
  assert.ok(!fs.existsSync(path.join(OUT, 'jdvector.css')), 'the module-styles-alone file is for hosts without a theme');
  const html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
  assert.match(html, /app\.js/);
  assert.match(html, /app\.css/);
  assert.ok(fs.statSync(path.join(OUT, 'app.js')).size > 200000, 'the whole program is in the bundle');
});

test('jdvector build: its version is the JDVector repo\'s; the notices list what the bundle holds', { skip }, () => {
  const v = JSON.parse(fs.readFileSync(path.join(OUT, 'version.json'), 'utf8'));
  if (fs.existsSync(path.join(JDV, 'package.json'))) assert.equal(v.version, JSON.parse(fs.readFileSync(path.join(JDV, 'package.json'), 'utf8')).version);
  assert.match(v.version, /^\d+\.\d+\.\d+$/);
  const notices = fs.readFileSync(path.join(OUT, 'third-party-licenses.txt'), 'utf8');
  for (const p of ['immer', 'path-bool', 'fast-xml-parser', '@cantoo/pdf-lib', '@nodable/entities']) assert.ok(notices.includes(p), `${p} is in the notices`);
  assert.match(notices, /AlmostVector|JD Vector/, 'the notices say whose they are');
});

test('jdvector build: its dependencies are pinned (exact) in package.json and the lock, from MIT packages', () => {
  const want = { immer: '11.1.21', 'path-bool': '1.0.4', 'fast-xml-parser': '5.11.2' };
  for (const [k, v] of Object.entries(want)) {
    assert.equal(pkg.dependencies[k], v, `package.json pins ${k}`);
    assert.equal(lock.packages[`node_modules/${k}`].version, v, `the lock has ${k}`);
    assert.equal(lock.packages[''].dependencies[k], v);
  }
  assert.equal(pkg.dependencies['@cantoo/pdf-lib'], '2.11.1');
  for (const k of ['@nodable/entities', 'anynum', 'fast-xml-builder', 'gl-matrix', 'is-unsafe', 'path-expression-matcher', 'strnum', 'xml-naming']) {
    assert.ok(lock.packages[`node_modules/${k}`], `the lock has ${k}`);
    assert.equal(lock.packages[`node_modules/${k}`].license, 'MIT', k);
  }
});

test('jdvector build: build.mjs and the installer know it', () => {
  const b = fs.readFileSync(path.join(ROOT, 'build.mjs'), 'utf8');
  assert.match(b, /JDVECTOR_DIR/);
  assert.match(b, /dist\/jdvector|'jdvector'/);
  assert.match(fs.readFileSync(path.join(ROOT, 'tools', 'build-installer.mjs'), 'utf8'), /dist\/jdvector\/index\.html/);
});
