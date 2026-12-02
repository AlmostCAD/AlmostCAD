// Read the spec (0.90.0): what the spec says, taken into the job (specapply.js) - where each finding goes on the duct
// construction table, what Accept changes (the job's standards and every construction table, a new table filled from
// them), two values for one cell waiting for the person, the same spec read again changing nothing - and the job's spec
// values read by the Shop Drawing Check (the lightest gauge, the gauge by width, dampers at every branch) and TAKEOFF's
// flex check, and kept through Save Takeoff.
import { useHangerTables } from './helpers/hanger-tables.mjs';
useHangerTables(); // the hanger tables are the shop's own: these tests use made-up ones
import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutSpec, specText as fixture } from './fixtures/specfix.mjs';
import { readSpec } from '../src/drawings/specread.js';
import { planSpec, applySpec, specRows, targetsFor, stdLines, testNote } from '../src/drawings/specapply.js';
import { constructionRows } from '../src/drawings/shoptables.js';
import { tableRecord } from '../src/drawings/sheetops.js';
import { normalizeJob, jobToDesign, specOf, specOut } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { shopPieces } from '../src/drawings/shoppieces.js';
import { runChecks } from '../src/takeoff/checks.js';
import { sheetChecks } from '../src/drawings/shopcheck.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const read = (name) => readSpec(layoutSpec(fixture(name)));
const JOB = (vav = true) => ({ runs: ['SA', 'RA', 'EA', 'OA'].map((s, i) => ({ id: `${s}-${i}`, sys: s })), vavs: vav ? [{ tag: 'VAV-1' }] : [] });
const cells = (plan) => Object.fromEntries(plan.rows.map((r) => [r.system, ['pressure', 'seal', 'rect', 'round', 'oval', 'test'].map((k) => r.now[k]).join('|')]));
const drawingWith = (rows) => ({ drawings: [{ sheets: [{ tables: [{ id: 't1', kind: 'construction', rows: rows.map((r) => ({ ...r })), note: '' }] }, { tables: [{ id: 't2', kind: 'construction', rows: rows.map((r) => ({ ...r })), note: 'OLD' }] }] }] });

test('a duct schedule: each system to its row, the tests to the rows they take, the rules to the job', () => {
  const plan = planSpec(read('a-schedule.txt'), { job: JOB(), data: {} });
  assert.deepEqual(plan.items.map((it) => [it.f.kind, it.to, it.on]), [
    ['gauge', 'job', true], ['test', 'all', true],
    ['system', 'row:SUPPLY DOWNSTREAM OF VAV BOXES', true], ['system', 'row:SUPPLY UPSTREAM OF VAV BOXES', true],
    ['system', 'row:RETURN DUCTWORK', true], ['system', 'row:EXHAUST DUCTWORK', true],
    ['gauge', '', false], ['system', 'row:OUTSIDE AIR DUCTWORK', true], ['damper', 'job', true], ['flex', 'job', true],
  ]);
  assert.equal(plan.items[6].why, 'for Kitchen only');
  assert.deepEqual(cells(plan), {
    'OUTSIDE AIR DUCTWORK': '±2" W.C.|A|12|6|6|',
    'SUPPLY UPSTREAM OF VAV BOXES': '3" W.C.|A|6|3|3|3" W.C.',
    'SUPPLY DOWNSTREAM OF VAV BOXES': '1" W.C.|A|12|6|6|',
    'RETURN DUCTWORK': '±2" W.C.|A|12|6|6|2" W.C.',
    'EXHAUST DUCTWORK': '-1" W.C.|B|24|12|12|',
  });
  assert.match(plan.note.text, /^LEAKAGE TEST PER SPECIFICATION SECTION 23 31 13: 50% OF DUCT OVER 3" W.C.; 25% OF SUPPLY 2" W.C. AND UP; 25% OF RETURN 2" W.C. AND UP, AT ITS PRESSURE CLASS\. /);
  assert.ok(!/W\.C\.\./.test(plan.note.text), 'no doubled full stop');
  assert.deepEqual([plan.std.gauge, plan.std.flexFt, plan.std.dampers], ['26', 5, { runouts: true, branches: true }]);
  assert.equal(plan.std.from.flex.label, '23 33 46 - 1');
  assert.ok(plan.changes > 20);
});

test('no VAV boxes in the takeoff: the upstream class waits, the downstream goes to SUPPLY DUCTWORK', () => {
  const plan = planSpec(read('a-schedule.txt'), { job: JOB(false), data: {} });
  const sa = plan.items.filter((it) => it.f.kind === 'system' && it.f.sys === 'SA');
  assert.deepEqual(sa.map((it) => [it.f.side, it.to, it.on]), [['down', 'row:SUPPLY DUCTWORK', true], ['up', '', false]]);
  assert.match(sa[1].why, /no VAV boxes/);
  // the person can still send it to a row
  const where = targetsFor(sa[1].f, specRows(JOB(false), {})).map((t) => t.key);
  assert.deepEqual(where, ['all', 'row:OUTSIDE AIR DUCTWORK', 'row:SUPPLY DUCTWORK', 'row:RETURN DUCTWORK', 'row:EXHAUST DUCTWORK', '']);
  const p2 = planSpec(read('a-schedule.txt'), { job: JOB(false), data: {}, choices: { [sa[1].id]: { to: 'row:SUPPLY DUCTWORK', on: true } } });
  // (two values for SUPPLY DUCTWORK now: the person's pick of the up one is ticked, the other one too unless taken off)
  assert.ok(p2.items.find((it) => it.id === sa[1].id).on);
});

test('two values for one cell: both wait for the person; a row\'s own value is meant over "every row"', () => {
  const r = read('a-schedule.txt');
  // a second return class, as a spec with fan coil returns and air handler returns has
  const ra = r.findings.find((f) => f.kind === 'system' && f.sys === 'RA');
  r.findings.push({ ...ra, id: 'fx', values: { pressure: { v: 1, sign: 0 } } });
  let plan = planSpec(r, { job: JOB(), data: {} });
  const two = plan.items.filter((it) => it.f.sys === 'RA');
  assert.deepEqual(two.map((it) => [it.conflict, it.on]), [[true, false], [true, false]]);
  assert.equal(plan.rows.find((x) => x.system === 'RETURN DUCTWORK').now.pressure, '-1" W.C.', 'the table keeps its own until the person picks');
  plan = planSpec(r, { job: JOB(), data: {}, choices: { fx: { on: true } } });
  assert.equal(plan.rows.find((x) => x.system === 'RETURN DUCTWORK').now.pressure, '±1" W.C.');
  // an "every row" seal class does not compete with a row's own
  const b = read('b-classes.txt');
  plan = planSpec(b, { job: JOB(), data: {} });
  assert.ok(plan.items.every((it) => !it.conflict));
});

test('Accept: the job\'s standards and every construction table; a new table filled from them; read again, nothing changes', () => {
  const job = JOB();
  const data = drawingWith(constructionRows(job));
  const r = read('a-schedule.txt');
  const plan = planSpec(r, { job, data });
  const out = applySpec(job, data, plan, { file: 'Made-up spec.pdf', at: '2026-11-06' });
  assert.equal(out.tables, 2);
  const t1 = data.drawings[0].sheets[0].tables[0], t2 = data.drawings[0].sheets[1].tables[0];
  assert.deepEqual(t1.rows.find((x) => x.system === 'SUPPLY UPSTREAM OF VAV BOXES'), { system: 'SUPPLY UPSTREAM OF VAV BOXES', pressure: '3" W.C.', seal: 'A', rect: '6', round: '3', oval: '3', test: '3" W.C.' });
  assert.equal(t2.note, plan.note.text);
  assert.equal(job.spec.duct.file, 'Made-up spec.pdf');
  assert.equal(job.spec.duct.rows['EXHAUST DUCTWORK'].seal, 'B');
  assert.equal(job.spec.duct.from['row:EXHAUST DUCTWORK:seal'].label, '23 31 13 - 2');
  // a construction table placed now comes filled, its note too
  const fresh = tableRecord('construction', { job }).table;
  assert.deepEqual(fresh.rows.find((x) => x.system === 'RETURN DUCTWORK'), { system: 'RETURN DUCTWORK', pressure: '±2" W.C.', seal: 'A', rect: '12', round: '6', oval: '6', test: '2" W.C.' });
  assert.equal(fresh.note, plan.note.text);
  // the same spec again: every finding is so already
  const again = planSpec(r, { job, data });
  assert.equal(again.changes, 0);
  assert.ok(again.items.filter((it) => it.to).every((it) => it.same && !it.on), 'nothing ticked');
  // what the job holds, in words
  const lines = stdLines(job.spec.duct);
  assert.deepEqual(lines.map((l) => l.what), ['OUTSIDE AIR DUCTWORK', 'SUPPLY UPSTREAM OF VAV BOXES', 'SUPPLY DOWNSTREAM OF VAV BOXES', 'RETURN DUCTWORK', 'EXHAUST DUCTWORK', 'NOTE UNDER THE TABLE', 'LIGHTEST GAUGE', 'LONGEST FLEX', 'VOLUME DAMPERS']);
  assert.equal(lines.find((l) => l.what === 'LONGEST FLEX').words, "5'-0\"");
});

test('a cell the person typed is changed only by a finding ticked for it; a table with its own rows is filled by system', () => {
  const job = JOB();
  const rows = [{ system: 'AHU-1 (SUPPLY)', pressure: '', seal: '', rect: '', round: '', oval: '', test: 'N/A' }, { system: 'RETURN DUCTWORK', pressure: '-1" W.C.', seal: 'C', rect: '', round: '', oval: '', test: '' }];
  const data = drawingWith(rows);
  const plan = planSpec(read('c-prose.txt'), { job, data });
  // the drawing's table decides the rows: a supply row of its own name is on neither side of the boxes the spec names -
  // both classes wait for the person (who can send either to it)
  const items = plan.items.filter((it) => it.f.kind === 'system' && it.f.sys === 'SA');
  assert.deepEqual(items.map((it) => [it.to, it.on]), [['', false], ['', false]]);
  assert.ok(targetsFor(items[0].f, rows).some((t) => t.key === 'row:AHU-1 (SUPPLY)'));
  applySpec(job, data, plan);
  const t = data.drawings[0].sheets[0].tables[0];
  assert.equal(t.rows[0].test, 'N/A', 'what no finding sets stays');
  assert.equal(t.rows[1].seal, 'C');
  assert.equal(t.rows[1].rect, '3');
});

test('the test note in words: a test at a pressure, a test at the design pressure, times the class', () => {
  const base = { label: '23 31 13 - 4', notes: [] };
  assert.equal(testNote([{ ...base, scopes: [{ sys: 'SA', side: 'up', range: null, percent: null }], pressure: { how: 'value', v: 3 } }]), 'LEAKAGE TEST PER SPECIFICATION SECTION 23 31 13: SUPPLY UPSTREAM OF THE VAV BOXES, AT 3" W.C.');
  assert.equal(testNote([{ ...base, scopes: [], pressure: { how: 'design' }, notes: ['Test before insulation.'] }]), "LEAKAGE TEST PER SPECIFICATION SECTION 23 31 13, AT THE SYSTEM'S MAXIMUM DESIGN PRESSURE. TEST BEFORE INSULATION.");
  assert.equal(testNote([{ ...base, scopes: [{ sys: null, side: null, range: { gt: 2 }, percent: 100 }], pressure: { how: 'class', times: 1.5 } }]), 'LEAKAGE TEST PER SPECIFICATION SECTION 23 31 13: 100% OF DUCT OVER 2" W.C., AT 1.5 TIMES ITS PRESSURE CLASS.');
  // times the class in the table's cell
  const r = read('a-schedule.txt');
  r.findings.find((f) => f.kind === 'test').pressure = { how: 'class', times: 1.5 };
  const plan = planSpec(r, { job: JOB(), data: {} });
  assert.equal(plan.rows.find((x) => x.system === 'SUPPLY UPSTREAM OF VAV BOXES').now.test, '4.5" W.C.');
});

test('the job\'s spec values go out with the takeoff and come back (Save Takeoff, open it again)', () => {
  const job = JOB();
  applySpec(job, {}, planSpec(read('e-1995.txt'), { job, data: {} }), { file: 'x.pdf', at: '2026-11-06' });
  const back = specOf(JSON.parse(JSON.stringify(specOut(job.spec))));
  assert.deepEqual(back.duct.gauges.rows.at(-1), { upTo: null, gauge: '18' }, 'the last width, "the rest", kept as none');
  assert.deepEqual(back.duct.gauges.range, { le: 2 });
  assert.equal(back.duct.flexFt, 6);
  assert.deepEqual(back.duct.dampers, { runouts: true, branches: false });
  assert.equal(back.duct.rows['SUPPLY UPSTREAM OF VAV BOXES'].test, '6" W.C.');
  const design = { job: 'Made-up', source: 'test', z: { ceil: 9, joist: 14 }, levels: { L1: 0 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], runs: [{ id: 'M', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[24, 12]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } }], spec: specOut(job.spec) };
  const j2 = normalizeJob(design, { standards: STD });
  assert.equal(j2.spec.duct.file, 'x.pdf');
  assert.deepEqual(specOf(jobToDesign(j2).spec).duct, back.duct);
});

const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
const checks = (job, extra = {}) => {
  const model = buildModel(job, { standards: STD });
  const pieces = shopPieces(model, job, { standards: STD });
  const sheets = [{ id: 's1', name: 'M-101', views: [{ id: 'v1', box: [-50, -50, 600, 600], labelsOn: true, labels: [], crowded: 0, plabels: {} }] }];
  const numbers = { s1: Object.fromEntries(pieces.filter((p) => p.fab).map((p, i) => [p.id, i + 1])) };
  return sheetChecks({ job, model, standards: STD, pieces, sheets, numbers, gauges: {}, pressureOf: () => 1, takeoff: [], ...extra });
};

test('the Shop Drawing Check reads the spec: the lightest gauge, the gauge by width, both with the shop\'s schedule', () => {
  const run = { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[48, 14]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' }, fab: { gauge: '28' } };
  let out = checks(jobOf({ runs: [run], spec: { duct: { gauge: '26', from: { gauge: { page: 3, label: '23 31 13 - 2', words: '' } } } } }));
  let g = out.problems.filter((p) => p.kind === 'gauge');
  assert.deepEqual(g.map((p) => p.text), ['M: 28 ga lighter than the spec: 26 ga']);
  assert.match(g[0].sub, /the spec allows no duct lighter than 26 ga \(spec p\. 3\)/);
  assert.equal(g[0].fix.gauge, '26');
  // the spec's table by width (for 2" and under) and the shop's schedule: the heavier wins
  const gauges = { 1: [{ upTo: 30, gauge: '24' }, { upTo: 60, gauge: '24' }] };
  out = checks(jobOf({ runs: [run], spec: { duct: { gauges: { range: { le: 2 }, rows: [{ up_to: 30, gauge: '24' }, { up_to: 54, gauge: '22' }, { up_to: null, gauge: '20' }] } } } }), { gauges });
  g = out.problems.filter((p) => p.kind === 'gauge');
  assert.deepEqual(g.map((p) => p.text), ['M: 28 ga lighter than the spec: 22 ga']);
  assert.match(g[0].sub, /the spec's gauge table wants 22 ga for its 4'-0" side/);
  // made heavy enough: passed
  out = checks(jobOf({ runs: [{ ...run, fab: { gauge: '22' } }], spec: { duct: { gauge: '26' } } }));
  assert.ok(out.passed.some((p) => p.kind === 'gauge'));
  // no schedule and no spec: the one note
  out = checks(jobOf({ runs: [run] }));
  assert.deepEqual(out.problems.filter((p) => p.kind === 'gauge').map((p) => p.text), ['No gauge schedule yet']);
});

test('the spec\'s dampers: every runout, and every branch off a larger duct (not a box\'s inlet), each with its fix', () => {
  const MAIN = { id: 'M', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [[24, 12]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } };
  const BR = { id: 'B', sys: 'SA', pts: [[10, 0], [10, 12]], sizes: [[12, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } };
  const BOX = { id: 'V', sys: 'SA', pts: [[20, 0], [20, 10]], sizes: [[10]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'vav_in', tag: 'VAV-1' } };
  const TERM = { tag: 'D-1', type: 'D1', sys: 'SA', cfm: 100, xy: [5, 5], neck: [8], feed: { run: 'M', tap: [5, 0], path: [[5, 3]] } };
  let out = checks(jobOf({ runs: [MAIN, BR, BOX], terminals: [TERM], vavs: [{ tag: 'VAV-1', xy: [20, 12], cfm: 400, inlet: [10] }], spec: { duct: { dampers: { runouts: true, branches: true } } } }));
  const d = out.problems.filter((p) => p.kind === 'damper');
  assert.deepEqual(d.map((p) => p.key).sort(), ['vd:D-1', 'vdb:B']);
  const b = d.find((p) => p.key === 'vdb:B');
  assert.equal(b.text, 'Branch with no damper: B');
  assert.match(b.sub, /^The spec calls for a volume damper wherever a branch leaves a larger duct/);
  assert.deepEqual(b.fix, { do: 'branchDamper', run: 'B', at: [120, 12], type: 'damper_sleeve_rect', label: 'Add a Volume Damper' }, 'a foot into the branch (plan inches)');
  assert.match(d.find((p) => p.key === 'vd:D-1').sub, /^The spec calls for a volume damper in every runout/);
  // a damper in the branch: it passes
  out = checks(jobOf({ runs: [MAIN, { ...BR, acc: [{ xy: [10, 1], type: 'damper_sleeve_rect' }] }], terminals: [{ ...TERM, vd: true }], spec: { duct: { dampers: { runouts: true, branches: true } } } }));
  assert.deepEqual(out.problems.filter((p) => p.kind === 'damper'), []);
  assert.ok(out.passed.some((p) => p.text === 'Every runout and branch has a volume damper'));
});

test('TAKEOFF\'s flex check takes the spec\'s longest flex over the shop\'s', () => {
  const design = (spec) => ({ runs: [{ id: 'M', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [[24, 12]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } }], terminals: [{ tag: 'D-1', type: 'D1', sys: 'SA', cfm: 100, xy: [10, 7], neck: [8], feed: { run: 'M', tap: [10, 0], flex: true } }], ...(spec ? { spec } : {}) });
  const flexOf = (j) => runChecks(j, buildModel(j, { standards: STD }), { standards: STD }).filter((p) => p.key === 'flex:D-1');
  const plainJob = jobOf(design(null));
  const model = buildModel(plainJob, { standards: STD });
  const flex = model.parts.find((p) => p.kind === 'flex' && p.tag === 'D-1');
  assert.ok(flex && flex.length > 5 * 12 && flex.length < 8 * 12, `a flex between 5' and 8' (${flex?.length})`);
  assert.match(flexOf(plainJob)[0]?.sub || '', /^Longer than 5'-0"$/, 'over the shop\'s 5\'');
  assert.equal(flexOf(jobOf(design({ duct: { flex_ft: 8 } }))).length, 0, 'the spec allows 8\'');
  const tight = flexOf(jobOf(design({ duct: { flex_ft: 4 } })));
  assert.equal(tight.length, 1);
  assert.match(tight[0].sub, /^Longer than 4'-0", the spec's longest$/);
});

test('(0.91.0) the spec\'s hanger spacing: to the job\'s standards, kept with the takeoff, used where it is tighter than the shop\'s', async () => {
  const { hangerRules, layoutHangers, hangerParts, hangerSchedule } = await import('../src/takeoff/hangers.js');
  const job = JOB();
  const plan = planSpec(read('f-hangers.txt'), { job, data: {} });
  const it = plan.items.find((x) => x.f.kind === 'hangers');
  assert.deepEqual([it.to, it.on], ['job', true]);
  assert.deepEqual(targetsFor(it.f, specRows(job, {})).map((t) => t.key), ['job', '']);
  assert.deepEqual(plan.std.hangers, { spacingFt: 8, roundFt: 10, page: 1 });
  assert.equal(plan.std.from.hangers.label, '23 31 13 - 1');
  applySpec(job, {}, plan, { file: 'x.pdf' });
  assert.deepEqual(stdLines(job.spec.duct).find((l) => l.what === 'HANGER SPACING').words, 'Hangers 8\'-0" apart at most (round duct 10\'-0")');
  // read again: nothing changes
  assert.equal(planSpec(read('f-hangers.txt'), { job, data: {} }).items.find((x) => x.f.kind === 'hangers').on, false);
  // kept with the takeoff
  const back = specOf(JSON.parse(JSON.stringify(specOut(job.spec))));
  assert.deepEqual(back.duct.hangers, { spacingFt: 8, roundFt: 10, page: 1 });
  // Lay Out Hangers: 8 ft (the shop's too) for rectangular, 10 ft for round (tighter than the shop's 12), its page said
  const tk = jobOf({ runs: [{ id: 'R', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[14]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } }], spec: specOut(job.spec) });
  const rules = hangerRules(STD, tk);
  assert.deepEqual([rules.rect.spacing, rules.rect.bySpec, rules.round.spacing, rules.round.bySpec], [96, false, 120, true]);
  assert.equal(rules.spec.label, '23 31 13 - 1');
  const model = buildModel(tk, { standards: STD });
  const items = layoutHangers(tk, model, STD);
  const xs = items.map((h) => h.s).sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] <= 120 + 0.5, 'every gap 10 ft at most');
  const parts = hangerParts(tk, model, items, STD);
  assert.ok(parts.every((p) => p.bySpec === '23 31 13 - 1'));
  const sch = hangerSchedule(parts, rules);
  assert.equal(sch.rows[0].spacing, `10'-0" MAX`);
  assert.ok(sch.notes.includes('HANGER SPACING PER SPECIFICATION SECTION 23 31 13.'));
  // without the spec: the shop's 12 ft, and no spec note
  const plain = jobOf({ runs: tk.runs.map((r) => ({ id: r.id, sys: r.sys, pts: [[0, 0], [40, 0]], sizes: [[14]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } })) });
  const pr = hangerRules(STD, plain);
  assert.equal(pr.round.spacing, 144);
  assert.equal(pr.spec, null);
  assert.ok(!hangerSchedule(hangerParts(plain, buildModel(plain, { standards: STD }), layoutHangers(plain, buildModel(plain, { standards: STD }), STD), STD), pr).notes.some((n) => /SPECIFICATION/.test(n)));
});
