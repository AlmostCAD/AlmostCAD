// (0.106.1) A set marked CUI before 0.106.1 kept its review in the folder beside it, "<file name> (AlmostTakeoff CUI)". AlmostTakeoff
// now carries only that review over: when a set has none in its settings folder and that folder holds a review.json, it is read
// and kept in the settings folder as any set's review. The folder is only read: never moved, changed or deleted. Made-up files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const J = require('../electron/jdtakeoff.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tk-carry-'));

/** Every file under a folder with its bytes' hash and its modified time: to show nothing was touched. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const n of fs.readdirSync(d).sort()) {
      const f = path.join(d, n);
      const st = fs.statSync(f);
      if (st.isDirectory()) { out[`${path.relative(dir, f)}/`] = 'dir'; walk(f); } else out[path.relative(dir, f)] = `${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')} ${st.mtimeMs} ${st.size}`;
    }
  };
  walk(dir);
  return out;
}

function rig() {
  const sets = tmp(), settings = tmp();
  const set = path.join(sets, 'Made-up Set.pdf');
  fs.writeFileSync(set, '%PDF-1.7 made up');
  const st = fs.statSync(set);
  const key = J.reviewKey(set, st.size, st.mtimeMs);
  const reviewDir = path.join(settings, 'reviews');
  const old = path.join(sets, 'Made-up Set.pdf (AlmostTakeoff CUI)');
  fs.mkdirSync(path.join(old, 'ocr'), { recursive: true });
  const review = { v: 1, engine: 1, items: { 's1:VAV-1': { s: 'accepted' } }, sheetPlans: {} };
  fs.writeFileSync(path.join(old, 'review.json'), JSON.stringify(review));
  fs.writeFileSync(path.join(old, 'cui.json'), JSON.stringify({ on: true, set: 'Made-up Set.pdf' }));
  fs.writeFileSync(path.join(old, 'recovery.json'), JSON.stringify({ time: 1, text: '{}' }));
  fs.writeFileSync(path.join(old, 'ocr', `${'a'.repeat(40)}.json`), '[]');
  return { sets, settings, set, key, reviewDir, old, review };
}

test('a set with no review of its own gets the one kept beside it, and keeps it in the settings folder from then on', () => {
  const r = rig();
  const before = snapshot(r.old);
  const got = J.carryOverReview(r.set, r.key, r.reviewDir);
  assert.deepEqual(got, r.review);
  const kept = JSON.parse(fs.readFileSync(path.join(r.reviewDir, `${r.key}.json`), 'utf8'));
  assert.deepEqual(kept, r.review, 'kept in the settings folder as any set\'s review');
  assert.deepEqual(snapshot(r.old), before, 'the folder beside the set is byte for byte as it was (cui.json, recovery copy and OCR words too)');
  assert.equal(fs.readdirSync(r.reviewDir).length, 1, 'nothing else was carried');
});

test('nothing to carry: no folder, no review.json, a review that is not an object, a bad key or path', () => {
  const r = rig();
  const other = path.join(r.sets, 'Other.pdf');
  fs.writeFileSync(other, '%PDF');
  assert.equal(J.carryOverReview(other, r.key, r.reviewDir), null);
  fs.rmSync(path.join(r.old, 'review.json'));
  assert.equal(J.carryOverReview(r.set, r.key, r.reviewDir), null, 'a folder with no review');
  fs.writeFileSync(path.join(r.old, 'review.json'), '[1,2]');
  assert.equal(J.carryOverReview(r.set, r.key, r.reviewDir), null, 'a list is no review');
  fs.writeFileSync(path.join(r.old, 'review.json'), 'not json');
  assert.equal(J.carryOverReview(r.set, r.key, r.reviewDir), null);
  fs.writeFileSync(path.join(r.old, 'review.json'), JSON.stringify(r.review));
  assert.equal(J.carryOverReview('Made-up Set.pdf', r.key, r.reviewDir), null, 'a path that is not absolute');
  assert.equal(J.carryOverReview(r.set, '../x', r.reviewDir), null, 'a key that is not a key');
  assert.equal(J.carryOverReview(undefined, r.key, r.reviewDir), null);
  assert.equal(fs.existsSync(r.reviewDir), false, 'nothing was written');
});

test('a review that could not be kept is still shown this time (read again next time)', () => {
  const r = rig();
  const got = J.carryOverReview(r.set, r.key, r.reviewDir, undefined, () => { throw new Error('disk full'); });
  assert.deepEqual(got, r.review);
  assert.equal(fs.existsSync(path.join(r.reviewDir, `${r.key}.json`)), false);
});

test('the carry-over is wired where a set\'s review is read, and only when the settings folder has none', () => {
  const src = fs.readFileSync(new URL('../electron/jdtakeoff.cjs', import.meta.url), 'utf8');
  assert.match(src, /handle\('review:get', \(key, setPath\)[\s\S]*readJson\(path\.join\(reviewDir[\s\S]*\?\? carryOverReview\(setPath, key, reviewDir\)/);
  const pre = fs.readFileSync(new URL('../electron/jdtakeoff-preload.cjs', import.meta.url), 'utf8');
  assert.match(pre, /getReview: \(key, setPath\) => invoke\('review:get'/);
  const app = fs.readFileSync(new URL('../src/jdtakeoff/ui/app.js', import.meta.url), 'utf8');
  assert.equal((app.match(/this\.host\.getReview\(.*, f\.path\)/g) || []).length, 2, 'both reads of a set\'s review when it opens pass its path');
});
