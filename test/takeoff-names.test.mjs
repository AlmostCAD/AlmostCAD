// A TAKEOFF line's name follows its system (round 7: SA-27 made Return stood in the list as "Return > SA-27" and would
// have gone to AlmostCAM with supply's marks), and an end can meet existing duct (a renovation's new duct joining the duct
// that is there: a cap would be made and counted, an open end is a problem).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, idSystem, idInSystem, renameRun, nameBySystem } from '../src/takeoff/job.js';
import { setScope } from '../src/takeoff/scopes.js';
import { setEnd, endKind, setSystem } from '../src/takeoff/edit.js';
import { corrections, correctionRecords } from '../src/takeoff/corrections.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
// a supply main, a branch tapped on it with a diffuser on flex and a grille's collar, a line tapped on the branch, a
// return main (feet)
const J = {
  job: 'names', z: { ceil: 9, joist: 12 },
  air_types: { A: { service: 'SUPPLY', type: 'diffuser', neck_in: '8"Ø' } },
  runs: [
    { id: 'SA-1', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: ['12x8'], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'SA-2', sys: 'SA', pts: [[10, 0], [10, 10]], sizes: ['10x8'], start: { k: 'tap', on: 'SA-1' }, end: { k: 'cap' } },
    { id: 'SA-3', sys: 'SA', pts: [[10, 6], [16, 6]], sizes: ['8x8'], start: { k: 'tap', on: 'SA-2' }, end: { k: 'cap' } },
    { id: 'RA-1', sys: 'RA', pts: [[0, 20], [20, 20]], sizes: ['16x10'], start: { k: 'cap' }, end: { k: 'cap' } },
  ],
  terminals: [
    { tag: 'A-1', type: 'A', sys: 'SA', cfm: 100, xy: [12, 8], feed: { run: 'SA-2', tap: [10, 8], path: [[12, 8]] } },
    { tag: 'G-1', type: '', sys: 'SA', cfm: 50, xy: [11, 3] },
  ],
  collars: [{ grille: 'G-1', run: 'SA-2', xy: [10, 3] }],
};
const job = () => normalizeJob(clone(J), { standards: STD });
const run = (j, id) => j.runs.find((r) => r.id === id);

test('a line\'s name says its system: SA-27, SA-D1 (drawn), not X or R-5', () => {
  assert.equal(idSystem('SA-27'), 'SA');
  assert.equal(idSystem('RA-D1-2'), 'RA');
  assert.equal(idSystem('X'), null);
  assert.equal(idSystem('R5-1'), null);
  assert.equal(idSystem('SA-'), null);
  const j = job();
  assert.equal(idInSystem(j, 'SA-2', 'RA'), 'RA-2', 'the same number when it is free');
  assert.equal(idInSystem(j, 'SA-1', 'RA'), 'RA-2', 'RA-1 is taken: the next number after the highest');
  assert.equal(idInSystem(j, 'SA-D1', 'EA'), 'EA-D1');
});

test('a line named again: what names it follows, and it keeps the name it was read as', () => {
  const j = job();
  assert.equal(renameRun(j, 'SA-2', 'RA-1'), false, 'a name that is taken');
  assert.equal(renameRun(j, 'NOPE', 'RA-9'), false);
  assert.equal(renameRun(j, 'SA-2', 'RA-2'), true);
  const r = run(j, 'RA-2');
  assert.equal(r.readAs, 'SA-2');
  assert.equal(run(j, 'SA-3').start.on, 'RA-2', 'the line tapped on it');
  assert.equal(j.terminals.find((t) => t.tag === 'A-1').feed.run, 'RA-2', 'the diffuser fed from it');
  assert.equal(j.collars[0].run, 'RA-2', 'the grille collar on it');
  assert.ok(j.order.some((e) => e.kind === 'run' && e.id === 'RA-2') && !j.order.some((e) => e.kind === 'run' && e.id === 'SA-2'), 'its place in the reading order');
  // named again: the first name it was read as stays
  assert.equal(renameRun(j, 'RA-2', 'EA-2'), true);
  assert.equal(run(j, 'EA-2').readAs, 'SA-2');
});

test('a system changed: the line takes its new system\'s name; a line already named for its system, or with no system name, stays', () => {
  const j = job();
  assert.ok(setScope(j, [{ run: 'SA-2', kind: 'line' }], 'system', 'Return').ok);
  assert.deepEqual(nameBySystem(j, ['SA-2', 'SA-1', 'RA-1', 'nope']), [['SA-2', 'RA-2']]);
  assert.equal(run(j, 'RA-2').sys, 'RA');
  // its number taken in the new system: the next one
  const k = job();
  setSystem(k, ['SA-1'], 'RA');
  assert.deepEqual(nameBySystem(k, ['SA-1']), [['SA-1', 'RA-2']]);
  // a line with a name of its own is left as it is
  const m = job();
  m.runs[0].id = 'MAIN'; m.order.find((e) => e.id === 'SA-1').id = 'MAIN';
  setSystem(m, ['MAIN'], 'RA');
  assert.deepEqual(nameBySystem(m, ['MAIN']), []);
});

test('a takeoff written out keeps the name a line was read as', () => {
  const j = job();
  setSystem(j, ['SA-2'], 'RA');
  nameBySystem(j, ['SA-2']);
  const back = normalizeJob(jobToDesign(j), { standards: STD });
  assert.equal(run(back, 'RA-2').readAs, 'SA-2');
  assert.equal(run(back, 'SA-3').start.on, 'RA-2');
});

test('the correction log: a line named again for its new system is one system correction, nothing else', () => {
  const read = job();
  const now = clone(read);
  assert.ok(setScope(now, [{ run: 'SA-2', kind: 'line' }], 'system', 'Return').ok);
  nameBySystem(now, ['SA-2']);
  const c = corrections(read, now);
  assert.deepEqual(c.items.map((x) => [x.kind, x.item]), [['system', 'SA-2']]);
  assert.match(c.items[0].what, /^SA-2 \(now RA-2\) is Return, the engine read Supply/);
  const recs = correctionRecords(read, now);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].reason, 'system_by_hand');
  assert.equal(recs[0].evidence.main, 'SA-1', 'its evidence looked up by the name it was read as');
  // a line drawn by hand and named again is still drawn by hand
  const drawn = clone(read);
  drawn.runs.push({ ...clone(drawn.runs[3]), id: 'SA-D1', sys: 'RA', pts: [[0, 300], [120, 300]] });
  nameBySystem(drawn, ['SA-D1']);
  assert.deepEqual(corrections(read, drawn).items.map((x) => [x.kind, x.item]), [['line-drawn', 'RA-D1']]);
});

test('an end meets existing duct: no cap made, no problem, a note; kept in the file and in the correction log', () => {
  const read = job();
  const j = clone(read);
  assert.ok(setEnd(j, { run: 'SA-1', which: 'end' }, 'existing').ok);
  assert.deepEqual(run(j, 'SA-1').end, { k: 'open', existing: true });
  assert.equal(endKind(run(j, 'SA-1').end), 'existing');
  assert.equal(endKind(run(j, 'SA-1').start), 'cap');
  assert.ok(setEnd(j, { run: 'SA-1', which: 'end' }, 'existing').ok, 'made it again: nothing to do');
  const m = buildModel(j, { standards: STD });
  assert.equal(m.pieces.filter((p) => p.run === 'SA-1' && p.kind === 'cap').length, 1, 'only its other end is capped');
  const probs = runChecks(j, m, { standards: STD });
  assert.ok(!probs.some((p) => p.key === 'open:SA-1:end'), 'not an open end');
  const note = probs.find((p) => p.key === 'exist:SA-1:end');
  assert.equal(note?.sev, 'info');
  assert.equal(note?.text, 'SA-1 meets existing duct');
  const back = normalizeJob(jobToDesign(j), { standards: STD });
  assert.deepEqual(run(back, 'SA-1').end, { k: 'open', existing: true });
  const c = corrections(read, j);
  assert.deepEqual(c.items.map((x) => [x.kind, x.item]), [['connection', 'SA-1']]);
  assert.match(c.items[0].what, /a cap \/ a cap -> a cap \/ at existing duct/);
  // an open end again
  assert.ok(setEnd(j, { run: 'SA-1', which: 'end' }, 'open').ok);
  assert.deepEqual(run(j, 'SA-1').end, { k: 'open' });
});

test('an end runs on to another sheet (a partial plan\'s edge): no cap made, no problem, a note; kept in the file', () => {
  const read = job();
  const j = clone(read);
  assert.ok(setEnd(j, { run: 'RA-1', which: 'start' }, 'sheet').ok);
  assert.deepEqual(run(j, 'RA-1').start, { k: 'open', sheet: true });
  assert.equal(endKind(run(j, 'RA-1').start), 'sheet');
  const m = buildModel(j, { standards: STD });
  assert.equal(m.pieces.filter((p) => p.run === 'RA-1' && p.kind === 'cap').length, 1, 'only its other end is capped');
  assert.equal(m.ends.find((e) => e.run === 'RA-1' && e.which === 'start')?.kind, 'continues');
  const probs = runChecks(j, m, { standards: STD });
  assert.ok(!probs.some((p) => p.key === 'open:RA-1:start'), 'not an open end');
  const note = probs.find((p) => p.key === 'cont:RA-1:start');
  assert.equal(note?.sev, 'info');
  assert.equal(note?.text, 'RA-1 continues off this sheet');
  assert.match(note?.sub, /another sheet: nothing is made at this end/);
  const back = normalizeJob(jobToDesign(j), { standards: STD });
  assert.deepEqual(run(back, 'RA-1').start, { k: 'open', sheet: true });
  assert.match(corrections(read, j).items[0].what, /a cap \/ a cap -> on to another sheet \/ a cap|a cap \/ a cap -> a cap \/ on to another sheet/);
  // it meets existing duct instead
  assert.ok(setEnd(j, { run: 'RA-1', which: 'start' }, 'existing').ok);
  assert.deepEqual(run(j, 'RA-1').start, { k: 'open', existing: true });
});

test('an end left open on purpose (a return\'s open inlet): no cap, no problem, a note', () => {
  const j = clone(job());
  assert.ok(setEnd(j, { run: 'RA-1', which: 'end' }, 'ended').ok);
  assert.deepEqual(run(j, 'RA-1').end, { k: 'open', note: 'Open ended' });
  assert.equal(endKind(run(j, 'RA-1').end), 'ended');
  const m = buildModel(j, { standards: STD });
  const probs = runChecks(j, m, { standards: STD });
  assert.ok(!probs.some((p) => p.key === 'open:RA-1:end'), 'not an open end');
  assert.equal(probs.find((p) => p.key === 'openended:RA-1:end')?.text, 'RA-1 is open ended');
  assert.deepEqual(run(normalizeJob(jobToDesign(j), { standards: STD }), 'RA-1').end, { k: 'open', note: 'Open ended' });
});

test('lines drawn one after another are SA-D1, SA-D2, SA-D3 (round 7: the second was "SA-D1-2"); branches SA-B1, SA-B2', async () => {
  const { drawDuct } = await import('../src/takeoff/edit.js');
  const j = normalizeJob(clone({ job: 't', z: { ceil: 9, joist: 12 }, runs: [{ id: 'SA-1', sys: 'SA', pts: [[0, -100], [100, -100]], sizes: ['12x8'], start: { k: 'open' }, end: { k: 'cap' } }], terminals: [] }), { standards: STD });
  for (let i = 0; i < 3; i++) assert.ok(drawDuct(j, [[0, i * 50], [100, i * 50]], { size: { shape: 'rect', w: 12, d: 8 }, sys: 'SA' }).ok);
  assert.deepEqual(j.runs.map((r) => r.id), ['SA-1', 'SA-D1', 'SA-D2', 'SA-D3']);
});
