// Scope tags on TAKEOFF items (src/takeoff/scopes.js): read from both takeoff shapes, the drawing from the sheet read,
// set one at a time or on many picks, written back out, and sent to AlmostCAM with AlmostCAM's own field names (its
// ductlib/scopes.py on branch feat/d-paper: drawing, floor, system, change_order, user1, user2).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, findItem } from '../src/takeoff/job.js';
import {
  SCOPE_KEYS, SCOPE_FIELDS, SCOPE_MAX, readScope, scopeOf, setScope, commonScope, inheritedScope, scopeOwners, camScope, checkScopeValue, scopeText,
} from '../src/takeoff/scopes.js';
import { jductcamFromJob } from '../src/takeoff/jductcam.js';

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const STD = read('../src/takeoff/standards.json');
const SAMPLE = read('./fixtures/takeoff-sample.json');
const ENGINE = read('./fixtures/takeoff-engine-sample.json');
const sample = (o = SAMPLE) => normalizeJob(JSON.parse(JSON.stringify(o)), { standards: STD });

// AlmostCAM's SCOPE_FIELDS (key, word), copied by hand: the send must use exactly these names
const CAM_FIELDS = [['drawing', 'Drawing'], ['floor', 'Floor'], ['system', 'System'], ['change_order', 'Change order'], ['user1', 'User 1'], ['user2', 'User 2']];

test('the six tags are AlmostCAM\'s, in its order, with its words and its 60-character limit', () => {
  assert.deepEqual(SCOPE_FIELDS, CAM_FIELDS);
  assert.equal(SCOPE_MAX, 60);
  assert.ok(checkScopeValue('floor', 'x'.repeat(61)) instanceof Error);
  assert.equal(checkScopeValue('floor', '  Level   2 '), 'Level 2');
  assert.ok(checkScopeValue('phase', 'x') instanceof Error);
  assert.equal(scopeText(2), '2');
  assert.equal(scopeText(true), '');
});

test('readScope: a scope object or the fields on the item (chg for the change order); a design run\'s sys is not its system tag', () => {
  assert.deepEqual(readScope({ scope: { floor: '2', chg: 'CO-3' } }), { floor: '2', change_order: 'CO-3' });
  assert.deepEqual(readScope({ drawing: 'M-201', user1: 'Phase A', sys: 'SA' }), { drawing: 'M-201', user1: 'Phase A' });
  assert.equal(readScope({ system: 'AHU-2' }), undefined);
  assert.deepEqual(readScope({ system: 'AHU-2' }, { flatSystem: true }), { system: 'AHU-2' });
  assert.equal(readScope({}), undefined);
});

test('every item\'s drawing starts as the sheet the takeoff was read from', () => {
  const job = sample();
  for (const r of job.runs) assert.equal(scopeOf(job, r).drawing, 'M-101');
  for (const t of job.terminals) assert.equal(scopeOf(job, t).drawing, 'M-101');
  // the engine's job: each item's own source sheet
  const ej = sample(ENGINE);
  assert.equal(scopeOf(ej, ej.runs[0]).drawing, 'M-101');
  // a job-wide scope from the file, an item's own over it, its source sheet over the job's
  const o = JSON.parse(JSON.stringify(SAMPLE));
  o.scope = { floor: '1', drawing: 'M-100' };
  o.runs[0].scope = { floor: 'Mezz', change_order: 'CO-2' };
  o.runs[1].source_sheet = 'M-102';
  const j2 = sample(o);
  assert.deepEqual(scopeOf(j2, j2.runs[0]), { drawing: 'M-100', floor: 'Mezz', system: '', change_order: 'CO-2', user1: '', user2: '' });
  assert.equal(scopeOf(j2, j2.runs[1]).drawing, 'M-102');
  assert.equal(scopeOf(j2, j2.runs[2]).floor, '1');
});

test('setScope: one item, many items, cleared again; a tag equal to what it inherits is not kept', () => {
  const job = sample();
  const refs = [{ run: 'SA-M', kind: 'straight', seg: 0 }, { run: 'SA-M', kind: 'elbow', vtx: 1 }, { vav: 'VAV-1' }, { terminal: 'D1', part: 'device' }];
  assert.equal(scopeOwners(job, refs).length, 3, 'two pieces of one line tag that line once');
  let r = setScope(job, refs, 'change_order', 'CO-7');
  assert.deepEqual(r, { ok: true, n: 3 });
  assert.equal(findItem(job, 'run', 'SA-M').scope.change_order, 'CO-7');
  assert.equal(findItem(job, 'vav', 'VAV-1').scope.change_order, 'CO-7');
  assert.equal(findItem(job, 'terminal', 'D1').scope.change_order, 'CO-7');
  assert.deepEqual(commonScope(job, [findItem(job, 'run', 'SA-M'), findItem(job, 'run', 'RA-M')]).change_order, null, 'they differ: varies');
  assert.equal(commonScope(job, [findItem(job, 'run', 'SA-M'), findItem(job, 'vav', 'VAV-1')]).change_order, 'CO-7');
  // the drawing it already has from its sheet: nothing kept
  r = setScope(job, [{ run: 'RA-M', kind: 'line' }], 'drawing', 'M-101');
  assert.deepEqual(r, { ok: true, n: 0 });
  assert.equal(findItem(job, 'run', 'RA-M').scope, undefined);
  r = setScope(job, [{ run: 'RA-M', kind: 'line' }], 'drawing', 'M-201');
  assert.equal(scopeOf(job, findItem(job, 'run', 'RA-M')).drawing, 'M-201');
  assert.equal(inheritedScope(job, findItem(job, 'run', 'RA-M'), 'drawing'), 'M-101');
  r = setScope(job, refs, 'change_order', '');
  assert.equal(r.n, 3);
  assert.equal(findItem(job, 'run', 'SA-M').scope, undefined, 'its last own tag gone: no scope left on it');
  assert.equal(setScope(job, refs, 'floor', 'y'.repeat(70)).ok, false);
  assert.equal(setScope(job, [], 'floor', '2').ok, false);
});

test('a takeoff written out keeps its tags and reads back the same', () => {
  const job = sample();
  setScope(job, [{ run: 'SA-M', kind: 'line' }], 'floor', '2');
  setScope(job, [{ terminal: 'D3' }], 'user2', 'Hold');
  setScope(job, [{ vav: 'VAV-2' }], 'system', 'AHU-1');
  job.scope = { change_order: 'CO-1' };
  const out = jobToDesign(job);
  assert.deepEqual(out.scope, { change_order: 'CO-1' });
  assert.deepEqual(out.runs.find((r) => r.id === 'SA-M').scope, { floor: '2' });
  const back = normalizeJob(JSON.parse(JSON.stringify(out)), { standards: STD });
  for (const [kind, id] of [['run', 'SA-M'], ['terminal', 'D3'], ['vav', 'VAV-2'], ['run', 'RA-M']]) {
    assert.deepEqual(scopeOf(back, findItem(back, kind, id)), scopeOf(job, findItem(job, kind, id)), `${kind} ${id}`);
  }
});

test('the send to AlmostCAM: every piece carries its line\'s tags under AlmostCAM\'s field names; system falls back to the air system', () => {
  const job = sample();
  setScope(job, [{ run: 'SA-M', kind: 'line' }], 'floor', '2');
  setScope(job, [{ run: 'SA-M', kind: 'line' }], 'change_order', 'CO-4');
  setScope(job, [{ run: 'SA-M', kind: 'line' }], 'user1', 'Roof');
  setScope(job, [{ run: 'RA-M', kind: 'line' }], 'system', 'RTU-1 return');
  const out = jductcamFromJob(job, { standards: STD, jobNo: 'T1' });
  const sa = out.items.filter((it) => it.piece === 'SA-M');
  assert.ok(sa.length > 1);
  for (const it of sa) {
    assert.equal(it.drawing, 'M-101');
    assert.equal(it.floor, '2');
    assert.equal(it.change_order, 'CO-4');
    assert.equal(it.user1, 'Roof');
    assert.equal(it.system, 'SA');
    assert.equal('user2' in it, false, 'a tag with no words is not sent');
    for (const k of Object.keys(it)) if (/^(drawing|floor|system|change|user|chg)/.test(k)) assert.ok(SCOPE_KEYS.includes(k), `${k} is AlmostCAM's name`);
  }
  for (const it of out.items.filter((x) => x.piece === 'RA-M')) assert.equal(it.system, 'RTU-1 return');
  assert.deepEqual(camScope(job, findItem(job, 'run', 'IN-1'), 'SA'), { drawing: 'M-101', system: 'SA' });
});

test('a duct line has one System: a file\'s scope system naming an air system becomes it; other words are its own; the CSV has one System column', async () => {
  const { setSystem } = await import('../src/takeoff/edit.js');
  const { runSystemLabel } = await import('../src/takeoff/job.js');
  const o = JSON.parse(JSON.stringify(SAMPLE));
  const ra = o.runs.find((r) => r.id === 'RA-M');
  ra.scope = { system: 'exhaust', floor: '2' };
  const sm = o.runs.find((r) => r.id === 'SA-M');
  sm.scope = { system: 'AHU-1 supply' };
  const job = sample(o);
  const R = findItem(job, 'run', 'RA-M'), S = findItem(job, 'run', 'SA-M');
  assert.equal(R.sys, 'EA', 'the old scope system "exhaust" is the line\'s air system now');
  assert.deepEqual(R.scope, { floor: '2' }, 'and is not kept twice');
  assert.equal(S.sys, 'SA');
  assert.equal(runSystemLabel(S), 'AHU-1 supply', 'other words stay the line\'s own system');
  assert.equal(camScope(job, S, S.sys).system, 'AHU-1 supply', 'AlmostCAM gets them');
  assert.equal(camScope(job, R, R.sys).system, 'EA', 'else the air system, as the send always wrote it');
  // the one field: a word naming an air system sets it and takes the own words off; nothing typed puts the air system back
  assert.deepEqual(setScope(job, [{ run: 'SA-M', kind: 'line' }], 'system', 'Return'), { ok: true, n: 1 });
  assert.equal(S.sys, 'RA');
  assert.equal(S.scope, undefined);
  setScope(job, [{ run: 'SA-M', kind: 'line' }], 'system', 'Kitchen hood');
  assert.equal(S.sys, 'RA', 'own words leave the air system');
  assert.equal(runSystemLabel(S), 'Kitchen hood');
  setScope(job, [{ run: 'SA-M', kind: 'line' }], 'system', '');
  assert.equal(runSystemLabel(S), 'Return');
  setScope(job, [{ run: 'SA-M', kind: 'line' }], 'system', 'Kitchen hood');
  setSystem(job, ['SA-M'], 'SA');
  assert.equal(runSystemLabel(S), 'Supply', 'picking an air system takes the own words off');
  // a takeoff-wide system never stands in for a line's
  job.scope = { system: 'Plant 2' };
  assert.equal(scopeOf(job, S).system, '');
  assert.equal(scopeOf(job, findItem(job, 'vav', 'VAV-1')).system, 'Plant 2');
});

test('the send to AlmostCAM: a diffuser\'s and a box\'s own tags reach it (its runout collar, its flex, the bought box and device)', () => {
  const job = sample();
  setScope(job, [{ terminal: 'D1' }], 'floor', 'Level 7');
  setScope(job, [{ vav: 'VAV-1' }], 'change_order', 'CO-3');
  const out = jductcamFromJob(job, { standards: STD });
  const d1 = out.items.filter((i) => i.floor === 'Level 7');
  // D1's spin-in collar on the duct that feeds it, and its runout
  assert.deepEqual(d1.map((i) => i.name).sort(), ['D1#runout FT-01', 'V1 SPIN-01'], JSON.stringify(d1.map((i) => i.name)));
  assert.ok(!out.items.some((i) => i.piece === 'SA-M' && i.floor), 'the main keeps its own (none)');
  const sp = (re) => out.specials.find((s) => re.test(s._special || ''));
  assert.equal(sp(/^DIFFUSER D1 /)?.floor, 'Level 7');
  assert.equal(sp(/^FLEX .* to D1 /)?.floor, 'Level 7');
  assert.equal(sp(/^VAV BOX VAV-1 /)?.change_order, 'CO-3');
  assert.equal(sp(/^VAV BOX VAV-1 /)?.drawing, 'M-101');
});
