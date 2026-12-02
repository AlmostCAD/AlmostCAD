// The Shop Drawing Check (0.74.0): the pure checks over a made-up takeoff and made-up sheets (shopcheck.js), the label
// overlap test (ductlabels.js labelsOverlap) and the volume-damper-in-every-runout note kept through the job (job.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { shopPieces, drawingNumbers } from '../src/drawings/shoppieces.js';
import { labelsOverlap } from '../src/drawings/ductlabels.js';
import { runChecks } from '../src/takeoff/checks.js';
import { sheetChecks } from '../src/drawings/shopcheck.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
const MAIN = { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[48, 14]], zs: [10.5], start: { k: 'cap' }, end: { k: 'open' } };
const BIG = [0, -20, 400, 20];
const sheetsOf = (views) => [{ id: 's1', name: 'M-101', views }, { id: 's2', name: 'M-102', views: [{ id: 'w9', box: [1000, 1000, 1100, 1100], labelsOn: true, labels: [], crowded: 0, plabels: {} }] }];
const view = (o = {}) => ({ id: 'v1', box: BIG, labelsOn: true, labels: [], crowded: 0, plabels: {}, ...o });
function run(job, extra = {}) {
  const model = buildModel(job, { standards: STD });
  const pieces = shopPieces(model, job, { standards: STD });
  const sheets = extra.sheets || sheetsOf([view()]);
  const numbers = extra.numbers || { s1: Object.fromEntries(pieces.filter((p) => p.fab).map((p, i) => [p.id, i + 1])), s2: {} };
  const takeoff = extra.takeoff || runChecks(job, model, { standards: STD });
  return { out: sheetChecks({ job, model, standards: STD, pieces, sheets, numbers, gauges: {}, pressureOf: () => null, takeoff, ...extra, sheets: undefined, ...{ sheets } }), pieces, model };
}
const kind = (o, k) => o.problems.filter((p) => p.kind === k);

test('an open end with no HEAD: a warning with a cap fix, placed on the sheet', () => {
  const { out } = run(jobOf({ runs: [MAIN] }), { takeoff: [] });
  const [p] = kind(out, 'open');
  assert.equal(p.key, 'noHead:M:end');
  assert.equal(p.sev, 'warn');
  assert.match(p.text, /^Open end, no HEAD: 48x14$/);
  assert.deepEqual(p.fix, { do: 'cap', run: 'M', which: 'end', label: 'Cap It' });
  assert.equal(p.sheet, 's1');
  assert.equal(p.view, 'v1');
});

test('an open end TAKEOFF already reports gets the cap fix on its own row, not a second row', () => {
  const { out } = run(jobOf({ runs: [MAIN] }));
  const rows = out.problems.filter((p) => /open end/i.test(p.text));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].key, 'open:M:end');
  assert.deepEqual(rows[0].fix, { do: 'cap', run: 'M', which: 'end', label: 'Cap It' });
  assert.ok(!out.passed.some((p) => p.kind === 'open'));
});

test('an open end with a note saying so is a note with no fix; a capped line is no problem', () => {
  const j = jobOf({ runs: [{ ...MAIN, end: { k: 'open', note: 'OPEN ENDED DUCT' } }, { id: 'C', sys: 'SA', pts: [[0, 10], [10, 10]], sizes: [[10, 8]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } }] });
  const { out } = run(j);
  const info = out.problems.filter((p) => p.key === 'openended:M:end');
  assert.equal(info.length, 1);
  assert.equal(info[0].sev, 'info');
  assert.equal(info[0].fix, null);
  assert.ok(!out.problems.some((p) => p.key.startsWith('noHead')));
});

test('a piece on no sheet, a plan with labels off, a hidden number', () => {
  const job = jobOf({ runs: [{ ...MAIN, end: { k: 'cap' } }] });
  const model = buildModel(job, { standards: STD });
  const pieces = shopPieces(model, job, { standards: STD });
  const fab = pieces.filter((p) => p.fab);
  // none numbered: no sheet holds them
  let out = sheetChecks({ job, model, standards: STD, pieces, sheets: sheetsOf([view({ box: [500, 500, 600, 600] })]), numbers: { s1: {}, s2: {} }, takeoff: [] });
  const ns = kind(out, 'number');
  assert.equal(ns.length, fab.length);
  assert.match(ns[0].text, /^On no sheet: M /);
  assert.equal(ns[0].sheet, null);
  assert.equal(ns[0].fix, null);
  // labels off
  out = sheetChecks({ job, model, standards: STD, pieces, sheets: sheetsOf([view({ labelsOn: false })]), numbers: { s1: {}, s2: {} }, takeoff: [] });
  const off = kind(out, 'number');
  assert.equal(off.length, 1);
  assert.equal(off[0].text, 'Labels are off on this plan');
  assert.equal(off[0].sev, 'info');
  assert.deepEqual(off[0].fix, { do: 'labelsOn', view: 'v1', label: 'Turn Labels On' });
  // a number a person hid
  const p0 = fab[0];
  const numbers = { s1: Object.fromEntries(fab.map((p, i) => [p.id, i + 1])), s2: {} };
  out = sheetChecks({ job, model, standards: STD, pieces, sheets: sheetsOf([view({ plabels: { [`n:${p0.id}`]: { hide: true } } })]), numbers, takeoff: [] });
  const hid = kind(out, 'number');
  assert.equal(hid.length, 1);
  assert.match(hid[0].text, /^Number hidden: \d+$/);
  assert.deepEqual(hid[0].fix, { do: 'showLabel', view: 'v1', id: `n:${p0.id}`, label: 'Show It' });
});

test('a duct piece with no size is an error; with no top or bottom a warning', () => {
  const job = jobOf({ runs: [{ ...MAIN, end: { k: 'cap' } }] });
  const model = buildModel(job, { standards: STD });
  const pieces = shopPieces(model, job, { standards: STD }).map((p, i) => (i === 0 ? { ...p, size: null } : i === 1 ? { ...p, top: null } : p));
  const numbers = { s1: Object.fromEntries(pieces.filter((p) => p.fab).map((p, i) => [p.id, i + 1])), s2: {} };
  const out = sheetChecks({ job, model, standards: STD, pieces, sheets: sheetsOf([view()]), numbers, takeoff: [] });
  const s = kind(out, 'size'), h = kind(out, 'height');
  assert.equal(s.length, 1);
  assert.equal(s[0].sev, 'error');
  assert.match(s[0].text, /^No size: /);
  assert.deepEqual(s[0].fix, { do: 'pick', label: 'Pick It' });
  assert.equal(h.length, 1);
  assert.equal(h[0].sev, 'warn');
  assert.match(h[0].text, /^No height: /);
});

test('labelsOverlap: crossing, holding, turned, touching, apart', () => {
  const a = { c: [0, 0], w: 10, h: 4, ang: 0 };
  assert.equal(labelsOverlap(a, { c: [5, 1], w: 10, h: 4, ang: 0 }), true);
  assert.equal(labelsOverlap(a, { c: [0, 0], w: 2, h: 1, ang: 0 }), true);
  assert.equal(labelsOverlap(a, { c: [0, 0], w: 10, h: 4, ang: 0 }), true);
  assert.equal(labelsOverlap(a, { c: [0, 3], w: 10, h: 2, ang: 90 }), true);
  assert.equal(labelsOverlap(a, { c: [10, 0], w: 10, h: 4, ang: 0 }), false);
  assert.equal(labelsOverlap(a, { c: [30, 30], w: 10, h: 4, ang: 0 }), false);
});

test('labels: one with no clear spot, and each pair that overlap (fast over hundreds)', () => {
  const lab = (id, x, y, extra = {}) => ({ id, kind: 'size', c: [x, y], w: 10, h: 4, ang: 0, lines: [id], ...extra });
  const labels = [lab('a', 0, 0), lab('b', 4, 1), lab('c', 100, 0, { crowded: true }), lab('d', 100, 1)];
  const job = jobOf({ runs: [{ ...MAIN, end: { k: 'cap' } }] });
  const model = buildModel(job, { standards: STD });
  let out = sheetChecks({ job, model, standards: STD, pieces: [], sheets: sheetsOf([view({ labels, crowded: 1 })]), numbers: {}, takeoff: [] });
  const ls = kind(out, 'label');
  assert.deepEqual(ls.map((p) => p.key).sort(), ['crowd:v1:c', 'ovl:v1:a:b']);
  assert.equal(ls.find((p) => p.key === 'ovl:v1:a:b').text, 'Labels overlap: a and b');
  assert.deepEqual(ls.find((p) => p.key === 'ovl:v1:a:b').fix, { do: 'pickLabel', view: 'v1', id: 'b', label: 'Move It' });
  assert.deepEqual(ls.find((p) => p.key === 'crowd:v1:c').fix, { do: 'pickLabel', view: 'v1', id: 'c', label: 'Move It' });
  const many = [];
  for (let i = 0; i < 3000; i++) many.push(lab(`l${i}`, (i % 60) * 12, Math.floor(i / 60) * 6));
  const t0 = Date.now();
  out = sheetChecks({ job, model, standards: STD, pieces: [], sheets: sheetsOf([view({ box: [-50, -50, 800, 400], labels: many })]), numbers: {}, takeoff: [] });
  assert.equal(kind(out, 'label').length, 0);
  assert.ok(Date.now() - t0 < 2000);
});

test('vd_runouts is read from the design and written back (only when set)', () => {
  const on = jobOf({ vd_runouts: true, runs: [MAIN] });
  assert.equal(on.vdRunouts, true);
  assert.equal(jobToDesign(on).vd_runouts, true);
  assert.equal(normalizeJob(jobToDesign(on), { standards: STD }).vdRunouts, true);
  const off = jobOf({ runs: [MAIN] });
  assert.equal(off.vdRunouts, undefined);
  assert.ok(!('vd_runouts' in jobToDesign(off)));
});

const TERM = (tag, extra = {}) => ({ tag, type: 'D1', sys: 'SA', cfm: 100, xy: [10, 5], neck: [8], feed: { run: 'M', tap: [10, 0], path: [[10, 3]] }, ...extra });
test('a runout with no damper when the notes call for one', () => {
  const base = { runs: [{ ...MAIN, end: { k: 'cap' } }], terminals: [TERM('D-1'), TERM('D-2', { vd: true })] };
  let { out } = run(jobOf({ ...base, vd_runouts: true }));
  const d = kind(out, 'damper');
  assert.deepEqual(d.map((p) => p.key), ['vd:D-1']);
  assert.equal(d[0].text, 'Runout with no damper: D-1');
  assert.deepEqual(d[0].items, ['terminal:D-1']);
  assert.deepEqual(d[0].fix, { do: 'damper', tag: 'D-1', label: 'Add a Volume Damper' });
  // notes silent: no check, no passed row
  ({ out } = run(jobOf(base)));
  assert.equal(kind(out, 'damper').length, 0);
  assert.ok(!out.passed.some((p) => p.kind === 'damper'));
  // all have one: passed
  ({ out } = run(jobOf({ ...base, vd_runouts: true, terminals: [TERM('D-2', { vd: true })] })));
  assert.ok(out.passed.some((p) => p.kind === 'damper'));
});

test('a straight longer than the shop joint (the takeoff\'s own joint is used)', () => {
  const job = jobOf({ joint_len_in: 96, runs: [{ ...MAIN, end: { k: 'cap' } }] });
  const { out } = run(job);
  const j = kind(out, 'joint');
  assert.ok(j.length >= 1);
  assert.equal(j[0].text, `Straight 8'-0" over the 5'-0" joint`);
  assert.deepEqual(j[0].fix, { do: 'pick', label: 'Pick It' });
  assert.ok(run(jobOf({ runs: [{ ...MAIN, end: { k: 'cap' } }] })).out.passed.some((p) => p.kind === 'joint'));
});

test('gauge: thinner than the schedule wants, a fix; empty schedule: one note; no class: skipped', () => {
  const job = jobOf({ runs: [{ ...MAIN, end: { k: 'cap' }, fab: { gauge: '26' } }] });
  const model = buildModel(job, { standards: STD });
  const pieces = shopPieces(model, job, { standards: STD });
  const numbers = { s1: Object.fromEntries(pieces.filter((p) => p.fab).map((p, i) => [p.id, i + 1])), s2: {} };
  const gauges = { 2: [{ upTo: 30, gauge: '24' }, { upTo: 60, gauge: '22' }] };
  const go = (g, pressureOf) => sheetChecks({ job, model, standards: STD, pieces, sheets: sheetsOf([view()]), numbers, gauges: g, pressureOf, takeoff: [] });
  let out = go(gauges, () => 2);
  const g = kind(out, 'gauge');
  // (the straights take their line's gauge: one row for the line, its fix the line's gauge)
  const st = g.find((p) => p.key === 'gauge:line:M');
  assert.equal(st.text, 'M: 26 ga under the 2" class: 22 ga');
  assert.equal(st.fix.do, 'gauge');
  assert.equal(st.fix.gauge, '22');
  assert.equal(st.fix.run, 'M');
  assert.deepEqual(st.fix.ref, { run: 'M', kind: 'line' });
  assert.equal(st.fix.label, 'Make It 22 ga');
  assert.equal(st.sev, 'warn');
  assert.equal(g.filter((p) => p.key.startsWith('gauge:line:')).length, 1, 'one row for the line');
  out = go({}, () => 2);
  assert.deepEqual(kind(out, 'gauge').map((p) => [p.text, p.sev, p.fix]), [['No gauge schedule yet', 'info', { do: 'standards', label: 'Set It Up' }]]);
  out = go(gauges, () => null);
  assert.equal(kind(out, 'gauge').length, 0);
  assert.ok(out.passed.some((p) => p.kind === 'gauge'));
});

test('TAKEOFF\'s problems are carried: a box cfm gets the schedule\'s value, others a pick; sheets and sorting', () => {
  const job = jobOf({ runs: [MAIN] });
  job.schedules.vav = [{ tag: 'V-1', cfm: 450, rooms: [] }];
  const takeoff = [
    { key: 'schedcfm:V-1', kind: 'count', sev: 'warn', text: 'V-1: 400 cfm on the plan, 450 cfm on the schedule', sub: '', at: [10, 0, 120], items: ['vav:V-1'] },
    { key: 'ceil:run:M', kind: 'ceiling', sev: 'error', text: 'M hits the ceiling', sub: 'x', at: [1100, 1050, 100], items: ['run:M'] },
    { key: 'air', kind: 'airflow', sev: 'warn', text: 'air', sub: '', at: [5, 10, 100], items: ['run:M'] },
    { key: 'air2', kind: 'airflow', sev: 'warn', text: 'air2', sub: '', at: [9, 10, 100], items: [] },
  ];
  const model = buildModel(job, { standards: STD });
  const out = sheetChecks({ job, model, standards: STD, pieces: [], sheets: sheetsOf([view()]), numbers: {}, takeoff });
  const by = Object.fromEntries(out.problems.map((p) => [p.key, p]));
  assert.deepEqual(by['schedcfm:V-1'].fix, { do: 'cfm', tag: 'V-1', cfm: 450, label: "Use the Schedule's 450 cfm" });
  assert.deepEqual(by['air'].fix, { do: 'pick', label: 'Pick It' });
  assert.equal(by['air2'].fix, null);
  assert.deepEqual(by['ceil:run:M'].at, [1100, 1050]);
  assert.equal(by['ceil:run:M'].sheet, 's2');
  assert.equal(by['ceil:run:M'].view, 'w9');
  assert.equal(by['air'].sheet, 's1');
  const order = out.problems.filter((p) => p.kind !== 'open').map((p) => p.key);
  // errors first, then warnings in sheet order, top to bottom (y falling), left to right
  assert.equal(order[0], 'ceil:run:M');
  assert.deepEqual(order.slice(1), ['air', 'air2', 'schedcfm:V-1']);
});

test('passed rows: one per check that ran and found nothing', () => {
  const job = jobOf({ runs: [{ ...MAIN, end: { k: 'cap' } }] });
  const { out } = run(job);
  const kinds = out.passed.map((p) => p.kind);
  for (const k of ['open', 'number', 'size', 'height', 'label', 'joint']) assert.ok(kinds.includes(k), k);
  assert.equal(out.passed.find((p) => p.kind === 'open').text, 'No open ends');
  assert.ok(!kinds.includes('damper'));
});
