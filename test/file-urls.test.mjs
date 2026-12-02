// A script's own folder from import.meta.url goes through fileURLToPath, never URL.pathname: .pathname gives "/C:/..."
// on Windows and keeps %20 for a space (0.112 code review: build.mjs, the help and web tools and tests broke in a folder
// with a space in its name).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('no script reads its own path from import.meta.url\'s .pathname', () => {
  const SKIP = new Set(['node_modules', 'dist', 'vendor', 'release', '.git', 'web-e2e', 'web-unit']);
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path.join(dir, e.name)); } else if (/\.(mjs|cjs|js)$/.test(e.name)) files.push(path.join(dir, e.name));
    }
  };
  walk('.');
  const bad = [];
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
    if (!text.includes('import.meta.url')) continue;
    text.split('\n').forEach((line, i) => { if (/import\.meta\.url\)\s*\.pathname/.test(line)) bad.push(`${f}:${i + 1}`); });
  }
  assert.deepEqual(bad, []);
});

test('why: a folder with a space in its name', () => {
  const u = pathToFileURL('/home/me/My Jobs/build.mjs');
  assert.equal(u.pathname, '/home/me/My%20Jobs/build.mjs');
  assert.equal(fileURLToPath(u), '/home/me/My Jobs/build.mjs');
});
