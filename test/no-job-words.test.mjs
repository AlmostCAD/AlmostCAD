// Two words from a job that must never be in the code (a rule from release 0.118.0: remove them from all of the source
// code"). Every tracked text file is read, vendored code and developer notes too. The words are built from their
// letter codes so this file does not hold them. The only lines let through are package-lock.json's integrity hashes:
// those are checksums of the published packages, random letters we cannot change.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const word = (...c) => String.fromCharCode(...c);
const WORDS = new RegExp(`${word(99, 109, 99)}|${word(104, 97, 110, 103, 97, 114)}`, 'i');
const CHECKSUM = /^\s*"integrity": "sha\d+-[A-Za-z0-9+/=]+",?\s*$/;

test('no tracked file holds the two job words', () => {
  const files = execFileSync('git', ['-C', ROOT, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean);
  const hits = [];
  for (const f of files) {
    if (WORDS.test(f)) { hits.push(`${f} (file name)`); continue; }
    let buf;
    try { buf = fs.readFileSync(path.join(ROOT, f)); } catch { continue; }
    if (buf.includes(0)) continue; // binary
    const lines = buf.toString('utf8').split('\n');
    lines.forEach((l, i) => { if (WORDS.test(l) && !(f.endsWith('package-lock.json') && CHECKSUM.test(l))) hits.push(`${f}:${i + 1}`); });
  }
  assert.deepEqual(hits, [], `the words are back in: ${hits.slice(0, 20).join(', ')}`);
});
