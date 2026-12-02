// No customer job data anywhere in the source (a standing rule): the real jobs' numbers, sheets, project and client
// names stay off the repo - not in the program, the Help, tests, fixtures' names or comments. The words themselves are
// not written here either: only short hashes of them, matched against every word and word pair of every file.
// Add a name: node -e "console.log(require('crypto').createHash('sha256').update('<lower-case words>').digest('hex').slice(0, 16))"
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BANNED = new Set(['271e1409f549585d', '9e018502d98fe41d', '85ac2fdfa53fa520', 'ea1eda5d059123cd', '4b98a75509ae6321', 'becdc2ffbbc1d42c']);
const DIRS = ['src', 'electron', 'help', 'test', 'e2e', 'tools', 'scratch/verify', 'scratch/electron-smoke'];
const FILES = ['ARCHITECTURE.md', 'build.mjs', 'package.json'];
const TEXT = /\.(m?js|cjs|json|md|html|css|py|ps1|cmd|bat|nsh|yml|txt)$/i;

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    out.push(p); // (a file's own name counts too)
    if (e.isDirectory()) walk(p, out);
  }
  return out;
}
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

test('no customer job names in the repo (file names and text)', () => {
  const hits = [];
  const paths = [...DIRS.flatMap((d) => walk(path.join(ROOT, d), [])), ...FILES.map((f) => path.join(ROOT, f))];
  for (const p of paths) {
    const rel = path.relative(ROOT, p);
    const texts = [path.basename(p)];
    if (fs.existsSync(p) && TEXT.test(p) && fs.statSync(p).isFile() && fs.statSync(p).size < 4e6) texts.push(fs.readFileSync(p, 'utf8'));
    for (const t of texts) {
      const words = t.toLowerCase().match(/[a-z0-9]+(?:-[0-9]+)?/g) || [];
      for (let i = 0; i < words.length; i++) {
        if (BANNED.has(hash(words[i])) || (i + 1 < words.length && BANNED.has(hash(`${words[i]} ${words[i + 1]}`)))) { hits.push(rel); break; }
      }
    }
  }
  assert.deepEqual([...new Set(hits)], []);
});
