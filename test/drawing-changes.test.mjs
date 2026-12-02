// The Changes from the Contract Drawings (src/drawings/contractchanges.js, 0.76.0): what the engine read against the
// takeoff as edited, sorted into changes, reading fixes and no change at all, on made-up jobs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contractChanges, whereOn, changesText, changesCsv, changesTable, CHANGES_TITLE } from '../src/drawings/contractchanges.js';

const fmt = (v) => `${Math.round(v)}"`;
const sz = (w, d) => ({ shape: 'rect', w, d });
const run = (id, pts, { sys = 'SA', size = sz(14, 10), start = { k: 'open' }, end = { k: 'cap' }, ...more } = {}) => ({
  id, sys, pts, segs: pts.slice(1).map(() => ({ size: { ...size }, z: 120 })), start, end, ...more,
});
const job = (runs, more = {}) => ({ runs, vavs: [], terminals: [], collars: [], ...more });
const clone = (j) => JSON.parse(JSON.stringify(j));
const keys = (out) => out.rows.map((r) => r.key);
const row = (out, key) => out.rows.find((r) => r.key === key);

const MAIN = run('SA-1', [[0, 0], [240, 0]], { size: sz(24, 12) });
const BRANCH = run('SA-2', [[120, 0], [120, 120]], { start: { k: 'tap', on: 'SA-1' } });
const base = () => job([clone(MAIN), clone(BRANCH)], {
  vavs: [{ tag: 'V-1', xy: [300, 300] }],
  terminals: [{ tag: 'S-1', xy: [120, 140], sys: 'SA', feed: { run: 'SA-2', tap: [120, 120] } }],
  collars: [{ grille: 'R-1', run: 'SA-1' }],
});

test('nothing changed: nothing listed', () => {
  const out = contractChanges(base(), base(), { fmt });
  assert.deepEqual(out.rows, []);
  assert.equal(out.changes, 0);
  assert.equal(changesText(out.rows), `${CHANGES_TITLE}\nNone.\n`);
  assert.deepEqual(contractChanges(null, base()).rows, [], 'no reading: nothing to compare with');
});

test('a size typed is a change; a size the drawing never labelled is a reading fix', () => {
  const read = base(), now = base();
  now.runs[1].segs[0].size = sz(16, 8);
  let out = contractChanges(read, now, { fmt });
  assert.deepEqual(keys(out), ['size|SA-2']);
  assert.equal(row(out, 'size|SA-2').what, 'resized from 14x10 to 16x8');
  assert.equal(row(out, 'size|SA-2').change, true);
  assert.deepEqual(row(out, 'size|SA-2').items, ['run:SA-2'], 'it picks the duct');
  read.runs[1].note = 'size not labelled: drawn 14" wide';
  out = contractChanges(read, now, { fmt });
  assert.equal(row(out, 'size|SA-2').change, false, 'the engine guessed it from the drawn width');
  assert.match(row(out, 'size|SA-2').sub, /never labelled/);
});

test('a joint put in a straight, or a line cut in two that still runs where it ran, is no change', () => {
  const read = base(), now = base();
  // Split: a vertex on the straight, its size carried
  now.runs[0].pts.splice(1, 0, [100, 0]);
  now.runs[0].segs.splice(1, 0, { ...now.runs[0].segs[0] });
  now.runs[0].fit = { 1: { split: true } };
  assert.deepEqual(contractChanges(read, now, { fmt }).rows, []);
  // cut in two with nothing taken out between: SA-1 and SA-1b
  const now2 = base();
  now2.runs[0] = run('SA-1', [[0, 0], [100, 0]], { size: sz(24, 12), end: { k: 'open' } });
  now2.runs.push(run('SA-1b', [[100, 0], [240, 0]], { size: sz(24, 12), start: { k: 'open' } }));
  assert.deepEqual(contractChanges(read, now2, { fmt }).rows, [], 'its parts are no line added either');
  // cut in two with 3 ft taken out between
  const now3 = base();
  now3.runs[0] = run('SA-1', [[0, 0], [100, 0]], { size: sz(24, 12), end: { k: 'open' } });
  now3.runs.push(run('SA-1b', [[136, 0], [240, 0]], { size: sz(24, 12), start: { k: 'open' } }));
  const out = contractChanges(read, now3, { fmt });
  assert.deepEqual(keys(out), ['route|SA-1']);
  assert.equal(row(out, 'route|SA-1').what, 'cut in two, 36" taken out');
  assert.equal(row(out, 'route|SA-1').item, 'SA-1 (now SA-1, SA-1b)');
});

test('a line moved, extended, shortened or rerouted', () => {
  const read = base();
  let now = base();
  now.runs[1].pts = [[120, 0], [120, 168]];
  assert.equal(contractChanges(read, now, { fmt }).rows[0].what, 'moved 48"', 'its end moved 4 ft');
  now = base();
  now.runs[1].pts = [[120, 0], [120, 120], [180, 120]];
  now.runs[1].segs.push({ size: sz(14, 10), z: 120 });
  assert.equal(contractChanges(read, now, { fmt }).rows[0].what, 'extended 60"');
  now = base();
  now.runs[1].pts = [[120, 0], [120, 60], [150, 60], [150, 120]];
  now.runs[1].segs = [0, 1, 2].map(() => ({ size: sz(14, 10), z: 120 }));
  assert.equal(contractChanges(read, now, { fmt }).rows[0].what, 'rerouted');
  now = base();
  now.runs[1].pts = [[120, 0], [120, 60], [120, 90]];
  now.runs[1].segs = [0, 1].map(() => ({ size: sz(14, 10), z: 120 }));
  assert.equal(contractChanges(read, now, { fmt }).rows[0].what, 'shortened 30"');
  // a fraction of an inch: no change
  now = base();
  now.runs[1].pts = [[120, 0], [120.4, 120.3]];
  assert.deepEqual(contractChanges(read, now, { fmt }).rows, []);
});

test('a line joined into another, or taken out and drawn again where it ran, is no duct taken out', () => {
  // two lines the engine read meeting at a corner, joined into one (Trim/Extend to Corner): nothing changed
  const read = job([run('SA-1', [[0, 0], [100, 0]]), run('SA-4', [[100, 0], [100, 100]])]);
  const now = job([run('SA-1', [[0, 0], [100, 0], [100, 100]], { fit: { 1: { elbow: 'radius' } } })]);
  assert.deepEqual(contractChanges(read, now, { fmt }).rows, []);
  // joined and run on 4 ft: one row, extended, under both names
  const now2 = job([run('SA-1', [[0, 0], [100, 0], [100, 148]])]);
  const out2 = contractChanges(read, now2, { fmt });
  assert.deepEqual(out2.rows.map((r) => `${r.key} ${r.item}: ${r.what}`), ['route|SA-1 SA-1 + SA-4 (now SA-1): extended 48"']);
  // taken out and drawn again where it ran (within 6"), at another size: a resize of the line it stands for
  const read3 = base(), now3 = base();
  now3.runs.splice(1, 1);
  now3.runs.push(run('SA-D1', [[121, 0], [121, 121]], { size: sz(16, 8), start: { k: 'tap', on: 'SA-1' } }));
  const out3 = contractChanges(read3, now3, { fmt });
  assert.deepEqual(out3.rows.filter((r) => r.group !== 'runout').map((r) => `${r.key} ${r.item}: ${r.what}`), ['size|SA-2 SA-2 (now SA-D1): resized from 14x10 to 16x8']);
  assert.deepEqual(row(out3, 'size|SA-2').items, ['run:SA-D1'], 'it picks the line drawn');
});

test('lines taken out and drawn', () => {
  const read = base(), now = base();
  now.runs.splice(1, 1);
  now.runs.push(run('SA-D1', [[0, 60], [96, 60]], { size: sz(12, 8) }));
  now.runs.push(run('SA-1-copy', [[0, 200], [240, 200]], { size: sz(24, 12) }));
  // (S-1's feed went with SA-2: its feed is a change too)
  const out = contractChanges(read, now, { fmt });
  assert.equal(row(out, 'removed|SA-2').what, 'taken out (14x10 supply duct, 120")');
  assert.equal(row(out, 'removed|SA-2').change, true);
  assert.deepEqual(row(out, 'removed|SA-2').items, [], 'nothing left to pick');
  assert.deepEqual(row(out, 'removed|SA-2').at, [120, 60], 'where it was');
  assert.equal(row(out, 'added|SA-D1').what, 'added (12x8 supply duct, 96")');
  assert.match(row(out, 'added|SA-1-copy').sub, /A copy of SA-1/);
  // a weak line the engine read, taken out: a reading fix
  read.runs[1].src = { confidence: 'review' };
  assert.equal(row(contractChanges(read, now, { fmt }), 'removed|SA-2').change, false);
});

test('systems are the drawings\' own: a reading fix, unless marked a change', () => {
  const read = base(), now = base();
  now.runs[1].sys = 'RA';
  now.runs[1].id = 'RA-2';
  now.runs[1].readAs = 'SA-2';
  let out = contractChanges(read, now, { fmt });
  assert.deepEqual(keys(out), ['system|SA-2'], 'the line named again is known by the name it was read as');
  assert.equal(row(out, 'system|SA-2').what, 'is return (the engine read supply)');
  assert.equal(row(out, 'system|SA-2').item, 'SA-2 (now RA-2)');
  assert.equal(out.changes, 0);
  assert.equal(out.fixes, 1);
  out = contractChanges(read, now, { fmt, marks: { 'system|SA-2': true }, why: { 'system|SA-2': 'per RFI 4' } });
  assert.equal(row(out, 'system|SA-2').change, true, 'what you decide wins');
  assert.equal(changesText(out.rows), `${CHANGES_TITLE}\n1. SA-2 (now RA-2): is return (the engine read supply). Reason: per RFI 4\n`);
});

test('dampers and accessories: added, taken out, moved', () => {
  const read = base(), now = base();
  read.runs[0].acc = [{ xy: [60, 0], type: 'fire_damper' }, { xy: [200, 0], type: 'straight_access_door' }];
  now.runs[0].acc = [{ xy: [200, 30], type: 'straight_access_door' }];
  now.runs[1].acc = [{ xy: [120, 40], type: 'damper_sleeve_rect' }];
  const out = contractChanges(read, now, { fmt });
  const acc = out.rows.filter((r) => r.group === 'acc').map((r) => `${r.item}: ${r.what}`).sort();
  assert.equal(acc.length, 3);
  assert.ok(acc.some((s) => /^SA-1: fire damper taken out$/i.test(s)), acc.join(' / '));
  assert.ok(acc.some((s) => /^SA-1: .*access door moved 30"$/i.test(s)), acc.join(' / '));
  assert.ok(acc.includes('SA-2: volume damper added'), acc.join(' / '));
  assert.deepEqual(out.rows.find((r) => /volume damper/.test(r.what)).at, [120, 40], 'at the damper');
});

test('fittings: their kinds, not their vertex numbers', () => {
  const read = base(), now = base();
  read.runs[1].pts = [[120, 0], [120, 120], [180, 120]];
  read.runs[1].segs.push({ size: sz(14, 10), z: 120 });
  read.runs[1].fit = { 1: { elbow: 'radius' } };
  const same = clone(read);
  same.runs[1].pts.splice(1, 0, [120, 60]);
  same.runs[1].segs.push({ size: sz(14, 10), z: 120 });
  same.runs[1].fit = { 1: { split: true }, 2: { elbow: 'radius' } };
  assert.deepEqual(contractChanges(read, same, { fmt }).rows, [], 'a joint put in renumbers the elbow: no change');
  now.runs[1] = clone(read.runs[1]);
  now.runs[1].fit = { 1: { elbow: 'mitered' } };
  const out = contractChanges(read, now, { fmt });
  assert.deepEqual(keys(out), ['fitting|SA-2']);
  assert.equal(row(out, 'fitting|SA-2').what, 'mitered elbow in place of radius elbow');
});

test('connections: a tap moved is a change, one made or let go is a reading fix', () => {
  const read = job([clone(MAIN), run('SA-3', [[0, 100], [240, 100]]), run('SA-2', [[120, 0], [120, 50]], { start: { k: 'tap', on: 'SA-1' } })]);
  const now = clone(read);
  now.runs[2].start = { k: 'tap', on: 'SA-3' };
  let out = contractChanges(read, now, { fmt });
  assert.equal(row(out, 'connection|SA-2').what, 'taps SA-3 (the drawings: SA-1)');
  assert.equal(row(out, 'connection|SA-2').change, true);
  const now2 = clone(read);
  now2.runs[2].start = { k: 'open' };
  out = contractChanges(read, now2, { fmt });
  assert.equal(row(out, 'connection|SA-2').change, false);
});

test('heights set by hand: left out (no contract drawing gives them, as a rule)', () => {
  const read = base(), now = base();
  now.runs[1].fixedZ = true;
  now.runs[1].segs[0].z = 96;
  const out = contractChanges(read, now, { fmt });
  assert.deepEqual(keys(out), ['height|SA-2']);
  assert.equal(out.rows[0].change, false);
});

test('boxes, air devices, runouts, flex and collars', () => {
  const read = base(), now = base();
  now.vavs[0].xy = [300, 330];
  now.vavs.push({ tag: 'V-2', xy: [0, 300] });
  now.terminals[0].xy = [120, 170];
  now.terminals[0].feed = { run: 'SA-1', tap: [120, 0] };
  read.terminals.push({ tag: 'S-2', xy: [200, 140], sys: 'SA', feed: { run: 'SA-1', tap: [200, 0] } });
  now.collars = [{ grille: 'R-1', run: 'SA-2' }];
  const out = contractChanges(read, now, { fmt });
  const text = out.rows.map((r) => `${r.group} ${r.item}: ${r.what}`);
  assert.ok(text.includes('box V-1: moved 30"'), text.join(' / '));
  assert.ok(text.includes('box V-2: added'), text.join(' / '));
  assert.ok(text.includes('device S-1: moved 30"'), text.join(' / '));
  assert.ok(text.includes('device S-2: taken out'), text.join(' / '));
  assert.ok(text.includes('runout S-1: fed from SA-1 (the drawings: SA-2)'), text.join(' / '));
  assert.ok(text.includes('runout R-1: collar moved from SA-1 to SA-2'), text.join(' / '));
  assert.deepEqual(row(out, 'box-moved|V-1').items, ['vav:V-1']);
  assert.deepEqual(row(out, 'device-deleted|S-2').items, []);
  // flex taken off: a change; a runout drawn again off the same duct: a reading fix
  const now2 = base();
  now2.terminals[0].feed = { run: 'SA-2', tap: [120, 120], noFlex: true };
  assert.equal(row(contractChanges(read, now2, { fmt }), 'flex|S-1').what, 'flex taken off (hard duct to it)');
  const now3 = base();
  now3.terminals[0].feed = { run: 'SA-2', tap: [120, 100] };
  assert.equal(row(contractChanges(base(), now3, { fmt }), 'feed|S-1').change, false);
});

test('the list, the CSV and the table number only the changes, in the groups\' order', () => {
  const read = base(), now = base();
  now.runs[1].segs[0].size = sz(16, 8);
  now.runs[1].sys = 'RA';
  now.vavs[0].xy = [300, 330];
  const out = contractChanges(read, now, { fmt, why: { 'size|SA-2': 'to clear the beam, "B-4"' } });
  assert.deepEqual(keys(out), ['size|SA-2', 'box-moved|V-1', 'system|SA-2']);
  assert.equal(changesText(out.rows), `${CHANGES_TITLE}\n1. SA-2: resized from 14x10 to 16x8. Reason: to clear the beam, "B-4"\n2. V-1: moved 30".\n`);
  assert.equal(changesCsv(out.rows), 'No.,Item,Change,Reason\n1,SA-2,Resized from 14x10 to 16x8,"to clear the beam, ""B-4"""\n2,V-1,"Moved 30""",\n');
  assert.deepEqual(changesTable(out.rows), [
    { no: '1', item: 'SA-2', change: 'Resized from 14x10 to 16x8', reason: 'to clear the beam, "B-4"' },
    { no: '2', item: 'V-1', change: 'Moved 30"', reason: '' },
  ]);
});

test('whereOn: the first duct plan showing the spot', () => {
  const sheets = [{ id: 's1', views: [{ id: 'v1', box: [0, 0, 100, 100] }] }, { id: 's2', views: [{ id: 'v2', box: [100, 0, 300, 100] }, { id: 'v3', box: [0, 0, 300, 300] }] }];
  assert.deepEqual(whereOn(sheets, [50, 50]), { sheet: 's1', view: 'v1' });
  assert.deepEqual(whereOn(sheets, [200, 50]), { sheet: 's2', view: 'v2' });
  assert.deepEqual(whereOn(sheets, [200, 250]), { sheet: 's2', view: 'v3' });
  assert.equal(whereOn(sheets, [500, 500]), null);
  assert.equal(whereOn(sheets, null), null);
});
