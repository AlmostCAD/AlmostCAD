// Tests for src/takeoff/hangers.js (0.91.0): duct hangers laid out along made-up duct lines at the shop's spacing,
// sized by the shop's hanger tables (here a MADE-UP set: test/helpers/hanger-tables.mjs), rods up to the structure; the
// takeoff list's rows, the schedule and the checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { FIXTURE, useHangerTables } from './helpers/hanger-tables.mjs';
import { getHangerTables, setHangerTables } from '../src/takeoff/hangertables.js';
import {
  HANGER_SOURCES,
  hangerRules, runPath, layoutHangers, hangerParts, flexSupports, hangerRows, hangerSchedule, hangerProblems,
} from '../src/takeoff/hangers.js';

useHangerTables();
const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const std = (h = {}) => ({ ...STD, hangers: { ...(STD.hangers || {}), ...h } });
// ceiling 9'-0", structure 12'-0"
const design = (runs, extra = {}) => ({ job: 'Hangers', z: { ceil: 9, joist: 12 }, runs, ...extra });
const make = (d, s = STD) => { const job = normalizeJob(d, { standards: s }); const model = buildModel(job, { standards: s }); return { job, model }; };
const at = (items, run) => items.filter((h) => h.run === run).map((h) => h.s).sort((a, b) => a - b);
const gaps = (xs) => xs.slice(1).map((x, i) => x - xs[i]);
const STRAIGHT = { id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } };

test('hangers: no tables in the program - the tables in force are the shop\'s, and without them nothing is sized', () => {
  const RECT_HANGERS = FIXTURE.rect, ROUND_HANGERS = FIXTURE.round, TRAPEZE_LOADS = FIXTURE.trapeze;
  assert.match(HANGER_SOURCES.rect, /Table 5-1, p\. 5\.7/, 'the book\'s page is a citation, not a number');
  assert.deepEqual(getHangerTables().rect.rows.map((r) => r.half), RECT_HANGERS.rows.map((r) => r.half));
  assert.deepEqual(getHangerTables().round.rows.map((r) => r.upTo), ROUND_HANGERS.rows.map((r) => r.upTo));
  assert.deepEqual(Object.keys(getHangerTables().trapeze.rows).map(Number), Object.keys(TRAPEZE_LOADS.rows).map(Number));
  const { job, model } = make(design([STRAIGHT]));
  const items = layoutHangers(job, model, STD);
  setHangerTables(null);
  try {
    assert.throws(() => hangerParts(job, model, items, STD), (e) => e.code === 'hanger-tables-missing' && /Enter your shop's hanger tables/.test(e.message));
  } finally { useHangerTables(); }
  assert.ok(hangerParts(job, model, items, STD).length, 'with the tables back, the hangers are sized');
});

test('hangers: the shop settings, the spec tighter than the shop', () => {
  const R = hangerRules(STD);
  assert.equal(R.rect.type, 'trapeze');
  assert.equal(R.round.type, 'band');
  assert.equal(R.rect.spacing, 96, '8 ft');
  assert.equal(R.round.spacing, 144, '12 ft');
  assert.equal(R.flex, 48);
  assert.equal(R.rodOut, 2);
  const tight = hangerRules(STD, { spec: { duct: { hangers: { spacingFt: 6, page: 4 } } } });
  assert.equal(tight.rect.spacing, 72);
  assert.equal(tight.round.spacing, 72);
  assert.equal(tight.spec.page, 4);
  const loose = hangerRules(STD, { spec: { duct: { hangers: { spacingFt: 20 } } } });
  assert.equal(loose.rect.spacing, 96, 'the shop\'s when the spec allows more');
  assert.equal(hangerRules(std({ flexSpacingFt: 6 })).flex, 48, 'flex: 4 ft at most');
});

test('hangers: a straight duct line - 36 in. at most past the end hangers, 8 ft at most between', () => {
  const { job, model } = make(design([STRAIGHT]));
  const items = layoutHangers(job, model, STD);
  const xs = at(items, 'M');
  assert.ok(xs[0] <= 36 && xs[0] > 0, `first ${xs[0]}`);
  assert.ok(480 - xs[xs.length - 1] <= 36, `last ${xs[xs.length - 1]}`);
  for (const g of gaps(xs)) assert.ok(g <= 96 + 0.5, `gap ${g}`);
  // (12 in. in from each end, 456 in. between: five gaps of 8 ft at most)
  assert.equal(xs.length, 6, 'the fewest that keep every gap at 8 ft');
  // 10 ft spacing: fewer
  const ten = layoutHangers(job, model, std({ rectSpacingFt: 10 }));
  assert.ok(at(ten, 'M').length < xs.length);
  for (const g of gaps(at(ten, 'M'))) assert.ok(g <= 120 + 0.5);
});

test('hangers: within 2 ft of an elbow, never on it', () => {
  const L = { id: 'M', sys: 'SA', pts: [[0, 0], [30, 0], [30, 20]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } };
  const { job, model } = make(design([L]));
  const path = runPath(job, model, job.runs[0], hangerRules(STD));
  const elbow = path.spans.find((s) => s.kind === 'elbow');
  assert.ok(elbow, 'an elbow at the corner');
  const xs = at(layoutHangers(job, model, STD), 'M');
  assert.ok(xs.some((s) => (s >= elbow.hi && s <= elbow.hi + 24) || (s <= elbow.lo && s >= elbow.lo - 24)), 'one within 24 in.');
  assert.ok(!xs.some((s) => s > elbow.lo + 0.1 && s < elbow.hi - 0.1), 'none on the elbow');
});

test('hangers: a branch - one within 4 ft, not opposite it; the branch held by its main', () => {
  const B = { id: 'B', sys: 'SA', pts: [[20, 0], [20, -12]], sizes: [[12, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } };
  const { job, model } = make(design([STRAIGHT, B]));
  const items = layoutHangers(job, model, STD);
  const xs = at(items, 'M');
  const t = 240;
  assert.ok(xs.some((s) => Math.abs(s - t) <= 48), 'within 4 ft of the branch');
  assert.ok(!xs.some((s) => Math.abs(s - t) < 6), 'not opposite the 12 in. branch');
  // the branch: its main holds its start; its cap end has one within 36 in.; no gap over 8 ft from the main
  const path = runPath(job, model, job.runs[1], hangerRules(STD));
  assert.equal(path.supports.length, 1);
  const bs = at(items, 'B');
  assert.ok(path.L - bs[bs.length - 1] <= 36);
  assert.ok(bs[0] - path.supports[0] <= 96 + 0.5);
});

test('hangers: a riser\'s turn at a line\'s end - within 2 ft on its level side; a tee - within 4 ft', () => {
  const { job, model } = make(design([{ ...STRAIGHT, end: { k: 'riser' } }]));
  const path = runPath(job, model, job.runs[0], hangerRules(STD));
  const turn = path.spans.find((s) => s.kind === 'elbow');
  assert.ok(turn && turn.hi >= path.L - 0.5, 'the turn up at the end');
  const xs = at(layoutHangers(job, model, STD), 'M');
  assert.ok(xs.some((s) => s <= turn.lo && s >= turn.lo - 24));
  const T = make(design([
    { id: 'A', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'tee', with: ['B', 'C'] } },
    { id: 'B', sys: 'SA', pts: [[20, 0], [20, 15]], sizes: [[12, 10]], start: { k: 'tee', with: ['A', 'C'] }, end: { k: 'cap' } },
    { id: 'C', sys: 'SA', pts: [[20, 0], [20, -15]], sizes: [[12, 10]], start: { k: 'tee', with: ['A', 'B'] }, end: { k: 'cap' } },
  ]));
  const items = layoutHangers(T.job, T.model, STD);
  assert.ok(at(items, 'A').some((s) => s >= 240 - 48));
  for (const id of ['B', 'C']) assert.ok(at(items, id)[0] <= 48, `${id} within 4 ft of the tee`);
});

test('hangers: hand-placed ones stay, the layout works around them', () => {
  const { job, model } = make(design([STRAIGHT]));
  job.hangers = { items: [{ id: 'mine', run: 'M', s: 100, hand: true }] };
  const items = layoutHangers(job, model, STD);
  const mine = items.find((h) => h.id === 'mine');
  assert.ok(mine && mine.s === 100 && mine.hand);
  const xs = at(items, 'M');
  for (const g of gaps(xs)) assert.ok(g <= 96 + 0.5);
  // laying out one line only leaves the others as they are
  const two = make(design([STRAIGHT, { ...STRAIGHT, id: 'N', pts: [[0, 10], [40, 10]] }]));
  two.job.hangers = { items: [{ id: 'n1', run: 'N', s: 50 }] };
  const only = layoutHangers(two.job, two.model, STD, { runs: ['M'] });
  assert.deepEqual(at(only, 'N'), [50]);
  assert.ok(at(only, 'M').length > 2);
});

test('hangers: a trapeze - the rod table by half perimeter and spacing, the bar and strut tables by the load', () => {
  const { job, model } = make(design([STRAIGHT]));
  const items = layoutHangers(job, model, STD);
  const parts = hangerParts(job, model, items, STD);
  const p = parts[1];
  assert.equal(p.type, 'trapeze');
  assert.equal(p.rods.length, 2);
  // 24x12: P/2 36 -> the first row of the test table; 8 ft -> its 11 ft column -> 1/4 in. rod
  assert.equal(p.half, 36);
  assert.ok(p.rods.every((r) => r.dia === 0.25));
  // rods 2 in. out from each side: 28 in. apart
  const d = Math.hypot(p.rods[0].xy[0] - p.rods[1].xy[0], p.rods[0].xy[1] - p.rods[1].xy[1]);
  assert.ok(Math.abs(d - 28) < 1e-6, `rods ${d} apart`);
  assert.equal(p.member.len, 28);
  assert.equal(p.member.cut, 32, '2 in. past each rod');
  assert.ok(p.member.cap >= p.load, 'the strut carries its load');
  // the load: 6 ft of perimeter at the tables' own sheet weight + the insulation they allow, over the duct it carries
  assert.ok(p.load > 100 && p.load < 220, `load ${p.load}`);
  // the rod: from the structure (144 in.) down to under the strut, 2 in. past it
  for (const r of p.rods) {
    assert.equal(r.top, 144);
    assert.ok(Math.abs(r.bottom - (p.bottom - p.member.h - 2)) < 1e-6);
    assert.equal(r.len, Math.ceil(r.top - r.bottom));
  }
  // a known gauge carries its own weight (24 ga is lighter than 16)
  const light = hangerParts(job, model, items, STD, { gaugeOf: () => ({ gauge: '24', material: 'galvanized' }) });
  assert.ok(light[1].load < p.load);
  // the smallest rod the shop uses
  const big = hangerParts(job, model, items, std({ minRodIn: 0.375 }));
  assert.ok(big.every((x) => x.rods.every((r) => r.dia >= 0.375)));
  // angles instead of strut
  const ang = hangerParts(job, model, items, std({ member: 'angle' }));
  assert.match(ang[1].member.name, /angle/);
});

test('hangers: round - a band and one rod up to the table\'s size, a trapeze and two rods over it, the table\'s spacing at most', () => {
  const R = { id: 'R', sys: 'RA', pts: [[0, 0], [30, 0]], sizes: [[14]], start: { k: 'cap' }, end: { k: 'cap' } };
  const { job, model } = make(design([R]));
  const items = layoutHangers(job, model, STD);
  const xs = at(items, 'R');
  for (const g of gaps(xs)) assert.ok(g <= 144 + 0.5);
  const parts = hangerParts(job, model, items, STD);
  assert.ok(parts.every((p) => p.type === 'band' && p.rods.length === 1 && p.rods[0].dia === 0.25 && p.band.strap === '2x11'));
  // the rod comes down to the duct's top
  assert.ok(parts.every((p) => Math.abs(p.rods[0].bottom - p.top) < 1e-6));
  const BIG = { ...R, sizes: [[40]] };
  const b = make(design([BIG]));
  const bp = hangerParts(b.job, b.model, layoutHangers(b.job, b.model, STD), STD);
  assert.ok(bp.every((p) => p.type === 'trapeze' && p.rods.length === 2 && p.rods.every((r) => r.dia === 0.375)));
  const HUGE = { ...R, sizes: [[100]] };
  const h = make(design([HUGE], { z: { ceil: 9, joist: 20 } }));
  const hp = hangerParts(h.job, h.model, layoutHangers(h.job, h.model, STD), STD);
  assert.ok(hp.every((p) => /not in your hanger tables/.test(p.special)));
});

test('hangers: straps - a pair, the rod table\'s strap, the table\'s widest duct at most', () => {
  const s = std({ rectType: 'strap' });
  const { job, model } = make(design([STRAIGHT]), s);
  const parts = hangerParts(job, model, layoutHangers(job, model, s), s);
  assert.ok(parts.every((p) => p.type === 'strap' && p.strap.count === 2 && p.strap.size === '2x11' && !p.rods.length));
  const W = make(design([{ ...STRAIGHT, sizes: [[72, 12]] }], { z: { ceil: 9, joist: 14 } }), s);
  const wp = hangerParts(W.job, W.model, layoutHangers(W.job, W.model, s), s);
  assert.ok(wp.every((p) => /55 in\. wide/.test(p.special)));
});

test('hangers: past the shop\'s tables - said, never sized from a guess', () => {
  const { job, model } = make(design([{ ...STRAIGHT, sizes: [[120, 80]] }], { z: { ceil: 9, joist: 20 } }));
  const parts = hangerParts(job, model, layoutHangers(job, model, STD), STD);
  assert.ok(parts.every((p) => /special analysis/.test(p.special) && /over your hanger tables' 150 in\./.test(p.special)));
  const probs = hangerProblems(job, model, parts, STD);
  assert.ok(probs.some((x) => x.kind === 'hangers' && /special analysis/.test(x.text)));
  // 12 ft on rectangular duct is past the test table's 11 ft
  const far = std({ rectSpacingFt: 12 });
  const f = make(design([STRAIGHT]), far);
  assert.ok(hangerParts(f.job, f.model, layoutHangers(f.job, f.model, far), far).every((p) => /11 ft apart at most/.test(p.special)));
});

test('hangers: the checks - a gap left by hand, a line with none, a rod through a duct under it', () => {
  const { job, model } = make(design([STRAIGHT, { ...STRAIGHT, id: 'N', pts: [[0, 30], [40, 30]] }]));
  let items = layoutHangers(job, model, STD, { runs: ['M'] });
  items = items.filter((h, i) => !(h.run === 'M' && i === 3));
  const probs = hangerProblems(job, model, hangerParts(job, model, items, STD), STD);
  assert.ok(probs.some((p) => /between hangers on M/.test(p.text) && p.fix?.do === 'layoutHangers'));
  assert.ok(probs.some((p) => p.text === 'N has no hangers'));
  // a 12x8 line hung under a 30 in. wide main, crossing it: its rods go up through the main
  const UP = { id: 'U', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[30, 10]], zs: [11.5], start: { k: 'cap' }, end: { k: 'cap' } };
  const LOW = { id: 'L', sys: 'RA', pts: [[20, -10], [20, 10]], sizes: [[30, 8]], zs: [10], start: { k: 'cap' }, end: { k: 'cap' } };
  const c = make(design([UP, LOW]));
  const cp = hangerParts(c.job, c.model, [{ id: 'x', run: 'L', s: 120 }], STD);
  const rod = hangerProblems(c.job, c.model, cp, STD).filter((p) => /runs through U/.test(p.text));
  assert.ok(rod.length && rod.every((p) => p.sev === 'error'));
});

test('hangers: the takeoff list, the schedule, flex every 4 ft', () => {
  const R = { id: 'R', sys: 'RA', pts: [[0, 20], [20, 20]], sizes: [[14]], start: { k: 'cap' }, end: { k: 'cap' } };
  const { job, model } = make(design([STRAIGHT, R]));
  const parts = hangerParts(job, model, layoutHangers(job, model, STD), STD);
  const rows = hangerRows(parts, [{ dia: 8, count: 2 }], { upper: 'Beam clamp' });
  assert.ok(rows.every((r) => r.group === 'Hangers'));
  const trap = rows.find((r) => r.item === 'Trapeze');
  assert.equal(trap.qty, parts.filter((p) => p.type === 'trapeze').length);
  assert.match(trap.size, /strut × 2'-8"/);
  const rod = rows.find((r) => r.item === 'Threaded rod' && r.size === '1/4"');
  const ft = parts.flatMap((p) => p.rods).reduce((a, r) => a + r.len, 0) / 12;
  assert.ok(rod.qty >= ft - 1e-9 && rod.qty - ft < 0.1 + 1e-9, `${rod.qty} ft of rod for ${ft}`);
  assert.equal(rows.find((r) => r.item === 'Beam clamp').qty, parts.flatMap((p) => p.rods).length);
  assert.equal(rows.find((r) => r.item === 'Flex support').qty, 2);
  const sch = hangerSchedule(parts, hangerRules(STD));
  assert.equal(sch.rows.length, 2);
  assert.match(sch.rows[0].duct, /RECTANGULAR/);
  assert.equal(sch.rows[0].spacing, `8'-0" MAX`);
  assert.match(sch.rows[1].duct, /ROUND 14"/);
  assert.ok(sch.notes.some((n) => /S4\.0/.test(n)));
  // flex: a support every 4 ft between its ends
  assert.deepEqual(flexSupports({ parts: [{ kind: 'flex', key: 'f', dia: 8, length: 120 }, { kind: 'flex', key: 'g', dia: 6, length: 40 }] }, STD).map((f) => f.count), [2]);
});

test('hangers: kept with the takeoff (the design file), and back', () => {
  const { job, model } = make(design([STRAIGHT]));
  job.hangers = { items: layoutHangers(job, model, STD).map((h, i) => (i === 1 ? { ...h, hand: true } : h)), laid: '2026-11-06' };
  const d = jobToDesign(job);
  assert.ok(Array.isArray(d.hangers.items) && d.hangers.items[0].at_ft > 0);
  const back = normalizeJob(d, { standards: STD });
  assert.equal(back.hangers.laid, '2026-11-06');
  assert.equal(back.hangers.items.length, job.hangers.items.length);
  back.hangers.items.forEach((h, i) => { assert.equal(h.id, job.hangers.items[i].id); assert.ok(Math.abs(h.s - job.hangers.items[i].s) < 1e-4); assert.equal(!!h.hand, !!job.hangers.items[i].hand); });
});

test('hangers: kept up to date as the duct changes - the line\'s own hangers re-laid, hand-placed ones and other lines kept', async () => {
  const { keepHangers, hangerSigs } = await import('../src/takeoff/hangers.js');
  const { renameRun } = await import('../src/takeoff/job.js');
  const N = { ...STRAIGHT, id: 'N', pts: [[0, 30], [40, 30]] };
  const { job, model } = make(design([STRAIGHT, N]));
  job.hangers = { items: layoutHangers(job, model, STD, { runs: ['M'] }).map((h, i) => (i === 2 ? { ...h, hand: true } : h)) };
  const hand = job.hangers.items.find((h) => h.hand);
  // nothing changed: nothing re-laid
  let sigs = hangerSigs(job, STD);
  assert.deepEqual(keepHangers(job, sigs, STD), []);
  // M made 10 ft longer: M re-laid to its new end, the hand-placed one kept; N (never laid out) left alone
  sigs = hangerSigs(job, STD);
  job.runs[0].pts = [[0, 0], [600, 0]];   // (the takeoff's own lengths are inches)
  assert.deepEqual(keepHangers(job, sigs, STD), ['M']);
  const xs = at(job.hangers.items, 'M');
  assert.ok(600 - xs[xs.length - 1] <= 36, `last ${xs[xs.length - 1]} on a 50 ft line`);
  for (const g of gaps(xs)) assert.ok(g <= 96 + 0.5);
  assert.ok(job.hangers.items.some((h) => h.id === hand.id && h.hand && h.s === hand.s));
  assert.deepEqual(at(job.hangers.items, 'N'), []);
  // laid out everywhere ('all'): a new line gets its hangers when it is drawn
  job.hangers.all = true;
  sigs = hangerSigs(job, STD);
  job.runs.push({ ...job.runs[1], id: 'P', pts: [[0, 720], [360, 720]] });
  assert.ok(keepHangers(job, sigs, STD).includes('P'));
  assert.ok(at(job.hangers.items, 'P').length >= 4);
  // renamed: its hangers go with it
  renameRun(job, 'M', 'M2');
  assert.deepEqual(at(job.hangers.items, 'M'), []);
  assert.ok(at(job.hangers.items, 'M2').length > 4);
  // taken out of the takeoff: its hangers go too
  sigs = hangerSigs(job, STD);
  job.runs = job.runs.filter((r) => r.id !== 'P');
  keepHangers(job, sigs, STD);
  assert.deepEqual(at(job.hangers.items, 'P'), []);
  // not built yet (the takeoff's built order): left for later
  sigs = hangerSigs(job, STD);
  job.runs[0].pts = [[0, 0], [540, 0]];
  assert.deepEqual(keepHangers(job, sigs, STD, { built: new Set() }), []);
});

test('hangers: the takeoff list and the CSV - the hanger group last, one row a hanger for the crew', async () => {
  const { materialList, builtHangers, takeoffCsv } = await import('../src/takeoff/engine.js');
  const { orderKeys } = await import('../src/takeoff/engine.js');
  const { job, model } = make(design([STRAIGHT]));
  assert.equal(builtHangers(job, model, null, STD), null, 'none laid out: no hanger rows');
  assert.ok(!materialList(job, model, { standards: STD }).some((r) => r.group === 'Hangers'));
  job.hangers = { items: layoutHangers(job, model, STD) };
  const built = new Set(orderKeys(job));
  const parts = builtHangers(job, model, built, STD);
  assert.equal(parts.length, job.hangers.items.length);
  assert.equal(builtHangers(job, model, new Set(), STD).length, 0, 'a line not built yet has none in the list');
  const list = materialList(job, model, { standards: STD, hangers: parts });
  const groups = [...new Set(list.map((r) => r.group))];
  assert.equal(groups[groups.length - 1], 'Hangers');
  assert.equal(list.find((r) => r.item === 'Trapeze').qty, parts.length);
  const csv = takeoffCsv(job, model, built, [], { standards: STD });
  const lines = csv.split('\r\n');
  const head = lines.indexOf('Hanger,Line,Along the line,Duct,Hanger,Rod,Rod lengths,Trapeze or strap,Load (lb),Note');
  assert.ok(head > 0, 'the hangers section');
  const rows = lines.slice(head + 1).filter(Boolean);
  assert.equal(rows.length, parts.length);
  assert.match(rows[0], /^H-1,M,/);
  assert.match(rows[0], /,24×12,Trapeze,"1\/4""",/, 'its duct, the trapeze, its rod (CSV quotes the inch mark)');
  assert.match(rows[0], /strut × 2'-8""",\d+,$/, 'the strut cut 2 in. past each rod, then the load');
  assert.ok(lines.some((l) => /^Hangers,Threaded rod,"1\/4""",/.test(l)));
});

test('hangers: the checks panel - the hanger kind, its problems for built lines only, its fix', async () => {
  const { runChecks, kindsRun, CHECK_WORDS } = await import('../src/takeoff/checks.js');
  const { orderKeys } = await import('../src/takeoff/engine.js');
  const N = { ...STRAIGHT, id: 'N', pts: [[0, 30], [40, 30]] };
  const { job, model } = make(design([STRAIGHT, N]));
  assert.ok(!runChecks(job, model, { standards: STD }).some((p) => p.kind === 'hangers'), 'no hangers laid out: no hanger check');
  assert.ok(!kindsRun(job).includes('hangers'));
  job.hangers = { items: layoutHangers(job, model, STD, { runs: ['M'] }) };
  assert.equal(CHECK_WORDS.hangers, 'Hangers');
  const probs = runChecks(job, model, { standards: STD }).filter((p) => p.kind === 'hangers');
  assert.ok(probs.some((p) => p.text === 'N has no hangers'));
  // only the lines built so far
  const onlyM = new Set(orderKeys(job).filter((k) => !k.endsWith(':N')));
  assert.ok(!runChecks(job, model, { standards: STD, built: onlyM }).some((p) => p.kind === 'hangers' && /^N /.test(p.text)));
  // turned off in the panel: not run
  assert.ok(!runChecks(job, model, { standards: STD, kinds: new Set(['clash']) }).some((p) => p.kind === 'hangers'));
});
