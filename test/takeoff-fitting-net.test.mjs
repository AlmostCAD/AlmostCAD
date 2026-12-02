// Tests for TAKEOFF's fitting model (0.27.0, src/takeoff/fittingNet.js, netConvert.js, netCheck.js): what a takeoff
// is connected to what, kept as elements with connectors; the guesses made when a takeoff opens, written down; the
// problems found in it, and the refusal of an edit that adds one. Made-up jobs only (feet in, inches in the job).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { buildModel } from '../src/takeoff/geometry.js';
import {
  netFromJob, jobFromNet, netProblems, openNet, verifyNet, connectionProblems, ducts, linked, chainOf, SIDE_KINDS,
} from '../src/takeoff/fittingModel.js';
import { editNet, replaceFitting, deleteFitting } from '../src/takeoff/netEdit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const make = (runs, extra = {}) => solveHeights(normalizeJob({ job: 'Fitting net', z: { ceil: 8, joist: 11.667 }, runs, ...extra }, { standards: STD }), { standards: STD }).job;
const kinds = (net) => Object.values(net.els).map((e) => e.kind).sort();
const ends = (job) => JSON.stringify(job.runs.map((r) => [r.id, r.start.k, r.end.k]));

// a main M (cap to cap) with a branch B tapped on it
const tapped = () => make([
  { id: 'M', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
  { id: 'B', sys: 'SA', pts: [[10, 0], [10, -8]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
]);
// three ducts at one tee that names nobody: A comes in, B carries on, C branches off
const guessed = () => make([
  { id: 'A', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[16, 10]], start: { k: 'cap' }, end: { k: 'tee' } },
  { id: 'B', sys: 'SA', pts: [[10, 0], [20, 0]], sizes: [[16, 10]], start: { k: 'tee' }, end: { k: 'cap' } },
  { id: 'C', sys: 'SA', pts: [[10, 0], [10, 8]], sizes: [[10, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
]);

test('a tap is an element on its main\'s duct, and the net writes the same runs back', () => {
  const job = tapped();
  const net = netFromJob(job);
  assert.equal(net.notes.length, 0, 'a tap that names its main needs no guess');
  assert.deepEqual(kinds(net), ['cap', 'cap', 'cap', 'duct', 'duct', 'tap']);
  const tap = Object.values(net.els).find((e) => e.kind === 'tap');
  assert.ok(SIDE_KINDS.has(tap.kind));
  // the tap's host side is a connector of the main's duct, the branch's own end is the other
  const host = linked(net, `${tap.id}:h`);
  assert.equal(host.el.kind, 'duct');
  assert.equal(host.el.line, 'M');
  const back = jobFromNet(net);
  assert.equal(ends(back), ends(job));
  assert.deepEqual(back.runs.find((r) => r.id === 'B').start, { k: 'tap', on: 'M' });
  assert.deepEqual(back.runs.find((r) => r.id === 'M').pts, job.runs.find((r) => r.id === 'M').pts);
});

test('a chain of a line runs from its first straight to its last', () => {
  const net = netFromJob(tapped());
  const d = ducts(net).find((x) => x.line === 'B');
  const ch = chainOf(net, d);
  assert.equal(ch.ducts.length, 1);
  assert.equal(ch.ducts[0].id, d.id);
});

test('a tee joins every duct that ends there, and the net says so back', () => {
  const job = guessed();
  const net = netFromJob(job);
  const tees = Object.values(net.els).filter((e) => e.kind === 'tee');
  assert.equal(tees.length, 1);
  const joined = Object.keys(tees[0].c).map((k) => linked(net, `${tees[0].id}:${k}`)).filter(Boolean);
  assert.equal(joined.length, 3);
  assert.ok(joined.every((x) => x.el.kind === 'duct'));
  // the ducts it joined were found by distance: each guess is a note
  assert.equal(net.notes.length, 2);
  assert.ok(net.notes.every((n) => n.kind === 'guess' && n.ids.length === 2));
});

test('opening a takeoff names what the tee joined, and says what it guessed', () => {
  const job = guessed();
  const notes = openNet(job);
  assert.equal(notes.length, 2);
  assert.deepEqual(job.runs.find((r) => r.id === 'A').end, { k: 'tee', with: ['B', 'C'] });
  assert.deepEqual(job.runs.find((r) => r.id === 'C').start, { k: 'tee', with: ['A', 'B'] });
  assert.equal(job.flags.length, 2);
  assert.ok(job.flags.every((f) => f.startsWith('Connected when opened: ')));
  // opened again, it guesses nothing and adds no second note
  openNet(job);
  assert.equal(job.flags.length, 2);
  assert.equal(netFromJob(job).notes.length, 0);
  // the check list shows each as information, with the ducts they name
  const found = connectionProblems(job);
  assert.equal(found.length, 2);
  assert.ok(found.every((p) => p.sev === 'info' && p.kind === 'connection' && p.items.length > 0));
});

test('four ducts at a tee are a cross: one fitting, four ducts', () => {
  const job = make([
    { id: 'A', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'tee' } },
    { id: 'B', sys: 'SA', pts: [[10, 0], [20, 0]], sizes: [[12, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
    { id: 'C', sys: 'SA', pts: [[10, 0], [10, 8]], sizes: [[8, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
    { id: 'D', sys: 'SA', pts: [[10, 0], [10, -8]], sizes: [[8, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
  ]);
  openNet(job);
  assert.deepEqual(job.runs.find((r) => r.id === 'A').end.with.sort(), ['B', 'C', 'D']);
  const pieces = buildModel(job, { standards: STD }).pieces.filter((p) => p.kind === 'tee');
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].ports, 4);
});

test('supply joined to a return is a problem, and the edit that does it is refused', () => {
  const before = tapped();
  const after = structuredClone(before);
  after.runs.push({ ...structuredClone(after.runs[1]), id: 'R', sys: 'RA', pts: [[20, 0], [20, 8]], start: { k: 'tap', on: 'M' } });
  const problems = netProblems(netFromJob(after));
  assert.equal(problems.length, 1);
  assert.equal(problems[0].code, 'system');
  assert.equal(problems[0].sev, 'error');
  assert.deepEqual(netProblems(netFromJob(before)), []);
  const refused = verifyNet(before, after);
  assert.equal(refused.ok, false);
  assert.match(refused.why, /^That would break the takeoff: R \(RA\) taps onto M \(SA\)/);
  // a takeoff that already had the problem may be edited: only what the edit adds refuses it
  assert.equal(verifyNet(after, after).ok, true);
  assert.equal(verifyNet(before, before).ok, true);
});

test('the check list shows two systems joined, with where to look', () => {
  const bad = tapped();
  bad.runs.push({ ...structuredClone(bad.runs[1]), id: 'R', sys: 'RA', pts: [[20, 0], [20, 8]], start: { k: 'tap', on: 'M' } });
  const found = connectionProblems(bad);
  assert.equal(found.length, 1);
  assert.equal(found[0].sev, 'error');
  assert.match(found[0].sub, /Two systems joined/);
  assert.ok(found[0].items.includes('run:M') && found[0].items.includes('run:R'));
  const model = buildModel(bad, { standards: STD });
  const listed = runChecks(bad, model, { standards: STD, complete: true }).filter((p) => p.kind === 'connection' && p.key.startsWith('model:'));
  assert.equal(listed.length, 1);
});

test('a replace works on a copy of the net and says why when it cannot', () => {
  const net = netFromJob(tapped());
  const before = JSON.stringify(net);
  // the tap made a tee leaves the net it was given alone
  const tap = Object.values(net.els).find((e) => e.kind === 'tap');
  const made = replaceFitting(net, { id: tap.id, to: 'tee' });
  assert.equal(made.ok, true);
  assert.equal(JSON.stringify(net), before);
  assert.ok(kinds(made.net).includes('tee'));
  assert.ok(!kinds(made.net).includes('tap'));
  // nothing there to replace
  assert.deepEqual(replaceFitting(net, { id: 'Z99', to: 'tap' }), { ok: false, error: 'Pick a fitting' });
  // a tee none of whose ducts run straight on through it cannot be a tap
  const corner = make([
    { id: 'A', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[12, 8]], start: { k: 'cap' }, end: { k: 'tee' } },
    { id: 'B', sys: 'SA', pts: [[10, 0], [10, 8]], sizes: [[12, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
    { id: 'C', sys: 'SA', pts: [[10, 0], [18, 6]], sizes: [[12, 8]], start: { k: 'tee' }, end: { k: 'cap' } },
  ]);
  const cornerNet = netFromJob(corner);
  const tee = Object.values(cornerNet.els).find((e) => e.kind === 'tee');
  const refused = replaceFitting(cornerNet, { id: tee.id, to: 'tap' });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /None of its ducts carry straight on through it/);
  // an edit that does nothing wrong comes back checked
  assert.equal(editNet(net, () => ({ did: 'nothing', made: [] })).ok, true);
});

test('taking a tee out closes the main up and leaves the branch open', () => {
  const job = guessed();
  openNet(job);
  const net = netFromJob(job);
  const tee = Object.values(net.els).find((e) => e.kind === 'tee');
  const out = deleteFitting(net, { id: tee.id });
  assert.equal(out.ok, true);
  const back = jobFromNet(out.net);
  assert.equal(back.runs.length, 2);
  assert.ok(back.runs.some((r) => r.id === 'A' && r.pts[r.pts.length - 1][0] === 240));
  assert.ok(back.runs.every((r) => r.start.k !== 'tee' && r.end.k !== 'tee'));
});
