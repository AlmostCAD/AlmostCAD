// The vendored building engine (0.105.0, vendor/bim): the bundle against SOURCE.txt (SHA-256 of bim.js and of the entry),
// the notices, the import rules the engine ships (pinned: a new engine commit that changes them must be looked at), the
// two rules we add, manifold-3d left external, and a load in plain node. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadEngine, engineUrl, engineLoaded } from '../src/building/engine.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const vendor = (f) => fs.readFileSync(`${root}vendor/bim/${f}`);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const source = vendor('SOURCE.txt').toString('utf8');

test('bim.js and the entry match the SHA-256 in SOURCE.txt', () => {
  assert.equal(source.match(/SHA-256 bim\.js:\s+([0-9a-f]{64})/)?.[1], sha(vendor('bim.js')), 'bim.js changed: run tools/vendor-bim.mjs again');
  assert.equal(source.match(/SHA-256 bim-entry\.ts:\s+([0-9a-f]{64})/)?.[1], sha(fs.readFileSync(`${root}tools/bim-entry.ts`)), 'tools/bim-entry.ts changed: run tools/vendor-bim.mjs again');
});

test('SOURCE.txt names the source, the commit, the command and esbuild', () => {
  assert.match(source, /https:\/\/github\.com\/permitzip\/mutinybim\s+commit [0-9a-f]{40}/);
  assert.match(source, /node tools\/vendor-bim\.mjs <clone> [0-9a-f]{7}/);
  assert.match(source, /esbuild \d+\.\d+\.\d+/);
});

test('LICENSE is Apache-2.0 and NOTICE carries zod\'s MIT notice with its version', () => {
  assert.match(vendor('LICENSE').toString(), /Apache License\s+Version 2\.0/);
  const n = vendor('NOTICE').toString();
  assert.match(n, /zod \d+\.\d+\.\d+ \(bundled in bim\.js; MIT\)/);
  assert.match(n, /Permission is hereby granted, free of charge/);
});

test('manifold-3d is not imported statically (only a dynamic import() may name it)', () => {
  const t = vendor('bim.js').toString();
  assert.ok(!/^\s*(import|export)\b[^\n]*['"]manifold-3d['"]/m.test(t));
});

test('the bundle loads in plain node and its import rules are the pinned ones plus ours', async () => {
  const B = await loadEngine();
  assert.ok(engineLoaded());
  assert.match(engineUrl(), /vendor\/bim\/bim\.js$/);
  const rules = B.activePackSet().items(B.IFC_IMPORT_RULE_POINT);
  const ids = rules.map((r) => r.id).sort();
  assert.deepEqual(ids, [
    'architecture.roof', 'architecture.stair', 'kernel.beam', 'kernel.column', 'kernel.component', 'kernel.opening',
    'kernel.part', 'kernel.room', 'kernel.run_segment', 'kernel.slab', 'kernel.wall',
  ]);
  // a second install changes nothing
  B.install();
  assert.equal(B.activePackSet().items(B.IFC_IMPORT_RULE_POINT).length, ids.length);
  for (const f of ['planCommit', 'planIfcImport', 'landImport', 'readIfcSource', 'exportIfc', 'elementSolid', 'withUpgradePolicy', 'OPENING_SILL_KEY', 'planGraphicsContext', 'planGraphicsOf', 'lineJoinsOf', 'starterElementTypes', 'roomAt', 'previewRoomFromWalls', 'ratingHours', 'stairGeometry', 'FIRE_RESISTANCE_KEY', 'DOOR_OPERATION_KEY']) {
    assert.ok(B[f] !== undefined, `export ${f}`);
  }
});

test('a second loadEngine gives the same module', async () => {
  assert.equal(await loadEngine(), await loadEngine());
});
