// Nothing personal and no other company's product names in what goes to the source host: no person's name, e-mail or
// Windows user folder anywhere, and other companies' products named only where the program reads or writes their files
// (a .rvt model, a .dwg drawing) or a file format's own words need them (a PDF font's registry). A comparison with
// another program is written as what this program does instead.
// The words themselves are not written here either: test/helpers/names.mjs keeps them as short hashes (as
// test/no-job-data.test.mjs does), matched against every word of every published file.
// The developer notes that stay off the source host (NOT_PUBLISHED) are not read. The license and notice files (LICENSE, NOTICE,
// THIRD-PARTY notices, tools/license-texts/) ARE read: no person's name may be in them either, and a company's name may be
// there only when a license asks for it (ATTRIBUTION_OK in test/helpers/names.mjs: the copyright holders and trademark
// notices the licenses carry). Vendored code (vendor/*, built or copied files) is not read line by line.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PERSONAL, BRANDS, FORMAT_VENDOR, FORMAT_VENDOR_OK, FORMAT_BRANDS, FORMAT_WORDS, ATTRIBUTION_OK, words, has, hash, namesIn, comparisonsIn } from './helpers/names.mjs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Paths that stay on the developer's machines: the source host gets the repository without them. */
export const NOT_PUBLISHED = [
  /^ARCHITECTURE\.md$/, /^AGENTS\.md$/, /^CLAUDE\.md$/, /^INTEGRATION\.md$/, /^docs\//, /^scratch\//, /^tools\/whitepaper\//,
  /^tools\/[^/]+\.md$/, /^tools\/ai-lab\//, /^vendor\/[^/]+\/NEXT\.md$/, /^e2e\/dbg_/,
];
/** License and notice files: other people's texts, scanned with the allow-list of the names a license asks for. */
const NOTICE_FILES = [/(^|\/)(LICENSE|NOTICE|COPYING)[^/]*$/i, /third-party/i, /(^|\/)license-texts\//];
/** Vendored code (built or copied files we may not change): not read, apart from its license and notice files above. */
const VENDORED = [/^vendor\/[^/]+\/(?!SOURCE\.txt$)/];
/** Files whose whole job is one of the formats (the readers and their tests): they may name the program that writes it. */
const FORMAT_FILES = [/rvt/i, /dwg/i, /ifc/i];
/** A value older versions saved in a person's files, read so those files keep opening: the line says so with this comment. */
const OLDER_SAVES = /\/\/ older saves\b|# older saves\b/;

const TEXT = /\.(m?js|cjs|json|md|html|css|py|ps1|cmd|bat|nsh|yml|yaml|txt|csv|svg|sh|xml)$/i;

/** The files the source host gets: tracked, minus the developer notes and third-party texts. */
export function published() {
  const files = execFileSync('git', ['-C', ROOT, 'ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  return files.filter((f) => !NOT_PUBLISHED.some((r) => r.test(f)) && (NOTICE_FILES.some((r) => r.test(f)) || !VENDORED.some((r) => r.test(f))));
}

/** Is this a license or notice file (its attribution names are allowed)? */
export const isNoticeFile = (f) => NOTICE_FILES.some((r) => r.test(f));

/** Every line of a license / notice file that breaks the rule: a person's name, or a company's name no license asks for. */
function noticeOffences(f, text) {
  const out = [];
  text.split('\n').forEach((l, i) => {
    const bad = words(l).filter((w) => (has(PERSONAL, [w]) || has(BRANDS, [w]) || has(FORMAT_VENDOR, [w]) || has(FORMAT_BRANDS, [w])) && !ATTRIBUTION_OK.has(hash(w)) && !(has(FORMAT_VENDOR, [w]) && FORMAT_VENDOR_OK.test(l)));
    if (bad.length) out.push({ file: f, line: i + 1, kind: bad.some((w) => has(PERSONAL, [w])) ? 'personal' : 'brand (not in ATTRIBUTION_OK)' });
  });
  return out;
}

/** Every line that breaks the rule: [{ file, line, kind }] (kind: file name | personal | brand | format brand | comparison). */
export function offences(files = published()) {
  const out = [];
  for (const f of files) {
    const formatFile = FORMAT_FILES.some((r) => r.test(f));
    const fw = words(f);
    if (isNoticeFile(f)) {
      if (has(PERSONAL, fw)) out.push({ file: f, line: 0, kind: 'file name' });
      if (!TEXT.test(f) && /\.[A-Za-z0-9]+$/.test(path.basename(f))) continue;
      let t;
      try { t = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
      out.push(...noticeOffences(f, t));
      continue;
    }
    if (has(PERSONAL, fw) || has(BRANDS, fw) || has(FORMAT_VENDOR, fw) || (!formatFile && has(FORMAT_BRANDS, fw))) {
      out.push({ file: f, line: 0, kind: 'file name' });
    }
    if (!TEXT.test(f)) continue;
    let text;
    try { text = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
    text.split('\n').forEach((l, i) => {
      const ws = words(l);
      if (!ws.length) return;
      if (has(PERSONAL, ws)) out.push({ file: f, line: i + 1, kind: 'personal' });
      else if (OLDER_SAVES.test(l)) return;
      else if (has(BRANDS, ws) || (has(FORMAT_VENDOR, ws) && !FORMAT_VENDOR_OK.test(l))) out.push({ file: f, line: i + 1, kind: 'brand' });
      else if (!formatFile && has(FORMAT_BRANDS, ws)) {
        if (comparisonsIn(l).length) out.push({ file: f, line: i + 1, kind: 'comparison' });
        else if (!ws.some((w) => FORMAT_WORDS.has(w))) out.push({ file: f, line: i + 1, kind: 'format brand' });
      }
    });
  }
  return out;
}

test('no person\'s name and no other company\'s product names in what is published (file names and text)', () => {
  const hits = offences();
  const show = hits.slice(0, 40).map((h) => `${h.file}:${h.line} (${h.kind})`).join('\n');
  assert.equal(hits.length, 0, `${hits.length} lines:\n${show}`);
});

test('the word check splits names written together and leaves other words alone', () => {
  assert.deepEqual(words('fooBar BAZQux x2y'), ['foobar', 'foo', 'bar', 'bazqux', 'baz', 'qux', 'x2y', 'x', '2', 'y']);
  assert.equal(has(FORMAT_VENDOR, words('/Registry (X) /Ordering (Identity)')), false);
  assert.deepEqual(namesIn('Fill Between Two Ends (F2E): two open ends joined by duct'), []);
});

test('a program named in a comparison is caught even with a file type on the line', () => {
  const made = new Set([hash('acmecad')]); // a made-up program, so no real name is written here
  assert.deepEqual(comparisonsIn('Draws walls AcmeCAD style, and opens its .acm files', made), ['acmecad']);
  assert.deepEqual(comparisonsIn('Snaps work the way AcmeCAD does', made), ['acmecad']);
  assert.deepEqual(comparisonsIn("Hides what is picked, as AcmeCAD's does", made), ['acmecad']);
  assert.deepEqual(comparisonsIn('Type S and a letter, as in AcmeCAD', made), ['acmecad']);
  assert.deepEqual(comparisonsIn('An AcmeCAD-like options bar', made), ['acmecad']);
  assert.deepEqual(comparisonsIn('An AcmeCAD file (.acm) opens in TAKEOFF at its own sizes', made), []);
  assert.deepEqual(comparisonsIn("Sizes read from AcmeCAD's own Width and Height", made), []);
  assert.deepEqual(comparisonsIn('A made-up model written the way AcmeCAD writes it', made), []);
});

test('license and notice files are read too: a person\'s name or an unexpected company name in one is caught', () => {
  const person = ['Jor', 'dan'].join(''), other = ['Trim', 'ble'].join(''), allowed = ['Au', 'todesk'].join('');
  const made = noticeOffences('NOTICE', ['Copyright 2026 AlmostWorks', `Based on work by ${person}`, `${allowed} is a trademark`, `works with ${other} files`].join('\n'));
  assert.deepEqual(made.map((o) => [o.line, o.kind]), [[2, 'personal'], [4, 'brand (not in ATTRIBUTION_OK)']], 'a person and a company no license asks for are caught; an attribution name is allowed');
});
