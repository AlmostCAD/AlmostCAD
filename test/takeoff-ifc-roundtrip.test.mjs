// 0.104.0 fix round 1: the sample takeoff exported with its connections and read back by AlmostTakeoff's reader gives the
// source's runs (no zero-length run, no stub, no more runs than with ports off).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { ifcOfTakeoff } from '../src/takeoff/ifc.js';
import { readIfc } from '../src/jdtakeoff/engine/ifc.js';
import { takeoffFromIfc } from '../src/jdtakeoff/engine/ifcTakeoff.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const SAMPLE = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const job = normalizeJob(JSON.parse(JSON.stringify(SAMPLE)), { standards: STD });
const model = buildModel(job, { standards: STD });
const back = (schema, ports) => takeoffFromIfc(readIfc(ifcOfTakeoff(job, model, { standards: STD, when: new Date('2026-11-06T12:00:00Z'), ports, schema }).text), { name: 'x' });
const len = (r) => r.pts.reduce((a, p, i) => a + (i ? Math.hypot(p[0] - r.pts[i - 1][0], p[1] - r.pts[i - 1][1]) : 0), 0);
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5;

for (const schema of ['IFC4', 'IFC4X3_ADD2']) {
  test(`round trip ${schema}: the sample's 8 runs come back as 8, none empty, none a stub`, () => {
    const t = back(schema, true), off = back(schema, false);
    assert.equal(t.runs.length, SAMPLE.runs.length);
    assert.ok(t.runs.length <= off.runs.length);
    for (const r of t.runs) assert.ok(len(r) > 3, `${r.id} is ${len(r).toFixed(1)} ft`);
    assert.deepEqual(t.runs.map((r) => r.pts.length).sort(), SAMPLE.runs.map((r) => r.pts.length).sort());
  });
  test(`round trip ${schema}: each run goes the way the source's does (a return the reader's unit-first way)`, () => {
    const t = back(schema, true);
    const used = new Set();
    for (const src of SAMPLE.runs) {
      const a = src.pts[0], b = src.pts.at(-1);
      const hit = t.runs.find((r) => !used.has(r) && ((near(r.pts[0], a) && near(r.pts.at(-1), b)) || (/^RA-M$/.test(src.id) && near(r.pts[0], b) && near(r.pts.at(-1), a))));
      assert.ok(hit, `${src.id} ${JSON.stringify(src.pts)} not read back`);
      used.add(hit);
    }
  });
  test(`round trip ${schema}: the air devices' runouts are fed by their runs`, () => {
    const t = back(schema, true);
    for (const tag of ['D1', 'D2', 'D3', 'D4']) assert.ok(t.terminals.find((x) => x.tag === tag)?.feed, `${tag} has no feed`);
  });
}
