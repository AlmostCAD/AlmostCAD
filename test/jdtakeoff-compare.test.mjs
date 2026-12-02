// The addendum compare (round 9, #83): two readings of a made-up set - the earlier one and its revision - compared sheet
// by sheet: sheets new or gone or retitled, schedule rows new, gone or changed cell by cell, and on a plan view the duct
// lines new, gone, resized or lengthened, the VAV boxes and air devices new or gone - matched by where they are, never by
// the names the engine gives them. Made-up sets at 1/8" = 1'-0" (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSets, changesCsv } from '../src/jdtakeoff/engine/compare.js';

const ppf = 9;
function S(a, b, wIn, extra = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], nrm = [-dir[1], dir[0]];
  return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], theta: Math.atan2(dir[1], dir[0]), wIn, dPt: (wIn / 12) * ppf, size: null, vav: null, ...extra };
}
const R = (w, d) => ({ shape: 'rect', w, d });
const line = (k, a, b, size) => ({ stretches: [k], parts: [[k]], pts: [a, b], sizes: [size], start: { kind: 'cap' }, end: { kind: 'cap' } });
const dev = (x, y, letter = 'A') => ({ letter, cx: x, cy: y, x0: x - 9, y0: y - 9, x1: x + 9, y1: y + 9, diag: 'x', how: 'symbol', flags: [], cfm: 150 });
const plan = ({ stretches, runs, devices = [] }) => ({ page: 2, sheet: 'M-101', sheetTitle: 'FIRST FLOOR HVAC PLAN', view: { title: 'FIRST FLOOR PLAN', scale: '1/8" = 1\'-0"' }, ptPerFt: ppf, region: [0, 0, 2000, 2000], flags: [], rooms: [], tags: [], vavs: [], devices, stretches, runs });
const schedule = (rows) => ({ sheet: 'M-001', page: 1, kind: 'vav', title: 'VAV BOX SCHEDULE', box: [10, 10, 400, 200], columns: [{ key: 'tag', header: 'TAG' }, { key: 'cooling_cfm_max', header: 'MAX CFM' }, { key: 'inlet_dia_in', header: 'INLET' }], rows: rows.map(([tag, cfm, inlet]) => ({ tag, cells: { tag, cooling_cfm_max: cfm, inlet_dia_in: inlet }, values: {}, flags: [] })), notes: [] });
const sheets = (list) => list.map(([number, title], i) => ({ n: i + 1, number, title, kind: 'plan' }));
const airTypes = { A: { type: 'A', service: 'SUPPLY', neckIn: 8 } };

// the earlier set: a 24x12 main west to east, a 12x10 branch north off it, a 10x8 branch south; two diffusers
const before = () => ({
  sheets: sheets([['M-001', 'SCHEDULES'], ['M-101', 'FIRST FLOOR HVAC PLAN'], ['M-501', 'DETAILS']]),
  schedules: [schedule([['VAV-1', '450', '8'], ['VAV-2', '600', '10']])],
  airTypes,
  plans: [plan({
    stretches: [S([0, 300], [600, 300], 24, { size: R(24, 12), sys: 'SA' }), S([200, 300], [200, 500], 12, { size: R(12, 10), sys: 'SA' }), S([400, 300], [400, 120], 10, { size: R(10, 8), sys: 'SA' })],
    runs: [line(0, [0, 300], [600, 300], R(24, 12)), { ...line(1, [200, 300], [200, 500], R(12, 10)), start: { kind: 'tap', stretch: 0 } }, { ...line(2, [400, 300], [400, 120], R(10, 8)), start: { kind: 'tap', stretch: 0 } }],
    devices: [dev(700, 700), dev(900, 700)],
  })],
});
// the revision: the north branch now 14x10 and 4 ft longer, the south branch gone, a new 8x8 branch further east; one
// diffuser gone, one new; VAV-1 500 CFM, VAV-2 gone, VAV-3 new; M-501 gone, M-102 new, M-101 retitled
const after = () => ({
  sheets: sheets([['M-001', 'SCHEDULES'], ['M-101', 'FIRST FLOOR HVAC PLAN - REVISED'], ['M-102', 'SECOND FLOOR HVAC PLAN']]),
  schedules: [schedule([['VAV-1', '500', '8'], ['VAV-3', '300', '6']])],
  airTypes,
  plans: [plan({
    // (the engine names lines by system, longest first: the new branch renames the rest - matched by place)
    stretches: [S([0, 300], [600, 300], 24, { size: R(24, 12), sys: 'SA' }), S([520, 300], [520, 450], 8, { size: R(8, 8), sys: 'SA' }), S([200, 300], [200, 536], 14, { size: R(14, 10), sys: 'SA' })],
    runs: [line(0, [0, 300], [600, 300], R(24, 12)), { ...line(1, [520, 300], [520, 450], R(8, 8)), start: { kind: 'tap', stretch: 0 } }, { ...line(2, [200, 300], [200, 536], R(14, 10)), start: { kind: 'tap', stretch: 0 } }],
    devices: [dev(700, 700), dev(1100, 900)],
  })],
});

test('sheets: new, gone, retitled', () => {
  const { changes } = compareSets(before(), after());
  const s = changes.filter((c) => c.group === 'sheet').map((c) => [c.kind, c.sheet]);
  assert.deepEqual(s.sort(), [['added', 'M-102'], ['changed', 'M-101'], ['removed', 'M-501']]);
  assert.match(changes.find((c) => c.group === 'sheet' && c.kind === 'changed').what, /FIRST FLOOR HVAC PLAN → FIRST FLOOR HVAC PLAN - REVISED/);
});

test('a schedule\'s rows: new, gone, and changed cell by cell under their headers', () => {
  const { changes } = compareSets(before(), after());
  const s = changes.filter((c) => c.group === 'schedule');
  assert.deepEqual(s.map((c) => c.kind).sort(), ['added', 'changed', 'removed']);
  assert.equal(s.find((c) => c.kind === 'changed').what, 'VAV-1 (VAV BOX SCHEDULE): MAX CFM 450 → 500');
  assert.match(s.find((c) => c.kind === 'added').what, /^VAV-3 is new/);
  assert.match(s.find((c) => c.kind === 'removed').what, /^VAV-2 is no longer/);
  assert.deepEqual(s.find((c) => c.kind === 'changed').box, [10, 10, 400, 200], 'shown on the schedule');
});

test('a plan view\'s duct lines matched by place: resized and longer, gone, new; the air devices gone and new', () => {
  const { changes, counts } = compareSets(before(), after());
  const runs = changes.filter((c) => c.group === 'run');
  const kinds = runs.map((c) => c.kind).sort();
  assert.deepEqual(kinds, ['added', 'moved', 'removed', 'resized'], JSON.stringify(runs.map((c) => [c.kind, c.what])));
  const resized = runs.find((c) => c.kind === 'resized');
  assert.match(resized.what, /12×10 → 14×10/);
  assert.match(runs.find((c) => c.kind === 'moved').what, /4'-0" longer/);
  assert.match(runs.find((c) => c.kind === 'removed').what, /10×8.*is gone/);
  assert.match(runs.find((c) => c.kind === 'added').what, /8×8.*is new/);
  // where: in the sheet's points (the north branch from y 300 up to 536)
  const b = resized.box;
  assert.ok(b[0] < 200 && b[2] > 200 && b[1] <= 300 && b[3] >= 536, JSON.stringify(b));
  // the 24x12 main is the same: nothing said of it
  assert.ok(!runs.some((c) => /24×12/.test(c.what)));
  const devs = changes.filter((c) => c.group === 'device').map((c) => c.kind).sort();
  assert.deepEqual(devs, ['added', 'removed']);
  assert.ok(counts.added >= 3 && counts.removed >= 3);
  assert.ok(changes.every((c, i) => c.id === `c${i + 1}`));
});

test('the same set twice: no changes; the CSV lists each change with where it is', () => {
  assert.deepEqual(compareSets(before(), before()).changes.map((c) => c.what), []);
  const csv = changesCsv(compareSets(before(), after()).changes);
  assert.match(csv, /^Change,What,Sheet,View,Details\r\n/);
  assert.match(csv, /\r\nChanged,Schedule,M-001,,VAV-1 \(VAV BOX SCHEDULE\): MAX CFM 450 → 500\r\n/);
  assert.match(csv, /\r\nResized,Duct line,M-101,FIRST FLOOR PLAN,/);
});

test('the made-up set and its addendum read by the engine: what the addendum changed, and nothing else', async () => {
  const fs = await import('node:fs');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { readSet } = await import('../src/jdtakeoff/engine/index.js');
  const read = (f) => readSet(new Uint8Array(fs.readFileSync(new URL(`./fixtures/jdtakeoff/${f}`, import.meta.url))), { pdfjs });
  const [a, b] = [await read('sample-set.pdf'), await read('sample-set-rev.pdf')];
  const { changes } = compareSets(a, b);
  await a.close(); await b.close();
  const said = changes.map((c) => `${c.group} ${c.kind}: ${c.what}`);
  assert.ok(said.includes('sheet changed: M-101\'s title: HVAC - FLOOR PLAN → HVAC - FLOOR PLAN - ADDENDUM 1'), said.join('\n'));
  assert.ok(said.some((s) => /^schedule changed: VAV-1 \(VAV BOX SCHEDULE\): COOLING CFM MAX 1,000 → 1,100$/.test(s)), said.join('\n'));
  assert.ok(said.some((s) => /^schedule added: VAV-3 is new on the VAV BOX SCHEDULE$/.test(s)), said.join('\n'));
  assert.ok(said.some((s) => /^run resized: .*10×8 → 12×8$/.test(s)), said.join('\n'));
  assert.ok(said.some((s) => /^run added: .*10×8.* is new$/.test(s)), said.join('\n'));
  assert.ok(said.some((s) => /^device added: /.test(s)) && said.some((s) => /^device removed: /.test(s)), said.join('\n'));
  // (the main, the elbow, the other branches and the schedules' other rows: the same)
  assert.ok(!said.some((s) => /16×12/.test(s)), said.join('\n'));
  assert.ok(changes.length <= 10, `${changes.length} changes:\n${said.join('\n')}`);
  // each on the revision's M-101 (page 2), boxed in its points
  for (const c of changes.filter((x) => x.group === 'run' || x.group === 'device')) assert.ok(c.page === 2 && c.box.length === 4, JSON.stringify(c));
});
