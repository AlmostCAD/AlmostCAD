// Round diffusers drawn as rings with no X, read from a whole made-up page (tk1, round 136): found and counted by type,
// written round in the design's air types (a square type beside them stays square), and TAKEOFF builds them round.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { materialList } from '../src/takeoff/engine.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const bytes = () => new Uint8Array(fs.readFileSync(new URL('./fixtures/jdtakeoff/ring-set.pdf', import.meta.url)));
let D = null;
const design = async () => {
  if (!D) {
    const r = await readSet(bytes(), { pdfjs });
    D = designTakeoff(r, r.plans[0], { file: 'ring-set.pdf' });
  }
  return D;
};

test('ring diffusers with no X are found on a whole page and counted by their type', async () => {
  const d = await design();
  const count = (t) => d.terminals.filter((x) => x.type === t).length;
  assert.equal(count('A'), 2, 'both 24" rings');
  assert.equal(count('B'), 1, 'the small ring off the tap');
  assert.equal(count('C'), 1, 'the square one with its X is still found beside them');
  assert.ok(d.terminals.every((t) => t.how === 'leader' && !t.flags.length), 'every one seen by its symbol, with its tag, none flagged (a supply ring with no X is not turned away as "drawn like another device")');
  assert.ok(d.terminals.every((t) => t.cfm != null), 'each has its cfm');
  const fed = d.runs.filter((r) => r.end?.k === 'drop').map((r) => r.end.grille).sort();
  assert.deepEqual(fed, d.terminals.map((t) => t.tag).sort(), 'each is the end of a run that feeds it');
  assert.equal(new Set(d.terminals.map((t) => `${t.xy[0]}/${t.xy[1]}`)).size, d.terminals.length, 'no device counted twice (a ring and its neck ring are one device)');
});

test('the round types are written round and the square type stays square', async () => {
  const d = await design();
  assert.match(d.air_types.A.face_in, /Ø/);
  assert.match(d.air_types.B.face_in, /Ø/);
  assert.doesNotMatch(d.air_types.C.face_in, /Ø/);
  // a bigger face than its neck, as a diffuser is
  const num = (s) => Number(String(s).match(/[\d.]+/)[0]);
  assert.ok(num(d.air_types.A.face_in) > num(d.air_types.A.neck_in));
});

test('sent to TAKEOFF the round ones are built round and the list says the neck', async () => {
  const d = await design();
  const job = normalizeJob(JSON.parse(JSON.stringify(d)), { standards: STD });
  const solved = solveHeights(job, { standards: STD }).job;
  const model = buildModel(solved, { standards: STD });
  const terms = model.parts.filter((p) => p.face);
  assert.equal(terms.filter((p) => p.face.shape === 'round').length, 3, 'the three ring diffusers are round');
  assert.equal(terms.filter((p) => p.face.shape !== 'round').length, 1, 'the square one is not');
  const list = JSON.stringify(materialList(solved, model));
  assert.match(list, /neck/);
});
