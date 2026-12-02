// The shop's gauge schedule and a piece's pressure class (src/drawings/gauges.js, 0.74.0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGauges, gaugeText, gaugeSchedule, gaugeFor, downstreamOfBoxes, pressureOfPieces, classKey } from '../src/drawings/gauges.js';
import { constructionRows } from '../src/drawings/shoptables.js';

test('a class line reads: a gauge up to a width, the last alone for the rest', () => {
  const r = parseGauges('24 to 30, 22 to 54, 20');
  assert.deepEqual(r, [{ upTo: 30, gauge: '24' }, { upTo: 54, gauge: '22' }, { upTo: Infinity, gauge: '20' }]);
  assert.equal(gaugeText(r), '24 to 30, 22 to 54, 20');
  // the shop's other ways of writing it
  assert.deepEqual(parseGauges('26 ga up to 12", 24 to 30 in; 22'), [{ upTo: 12, gauge: '26' }, { upTo: 30, gauge: '24' }, { upTo: Infinity, gauge: '22' }]);
  assert.deepEqual(parseGauges(''), []);
  assert.deepEqual(parseGauges('22 to 54'), [{ upTo: 54, gauge: '22' }]);
});

test('a line that does not read is refused', () => {
  assert.equal(parseGauges('24 to 30, 22 to 20'), null, 'widths must rise');
  assert.equal(parseGauges('20, 24 to 30'), null, 'a gauge alone only last');
  assert.equal(parseGauges('8 to 30'), null, 'no 8 ga duct');
  assert.equal(parseGauges('24 to wide'), null);
});

test('the schedule from the preferences and a duct\'s gauge from it', () => {
  const S = gaugeSchedule({ takeoff: { gauges: { 2: '24 to 30, 22 to 54, 20', 4: 'nonsense', 1: '' } } });
  assert.deepEqual(Object.keys(S), ['2']);
  assert.equal(gaugeFor(S[2], 30), '24');
  assert.equal(gaugeFor(S[2], 31), '22');
  assert.equal(gaugeFor(S[2], 96), '20');
  assert.equal(gaugeFor([{ upTo: 30, gauge: '24' }], 40), null, 'past the last width: none');
  assert.equal(classKey(-0.5), '0.5');
});

const job = () => ({
  vavs: [{ tag: 'V-1' }],
  runs: [
    { id: 'SA-1', sys: 'SA', start: { k: 'unit' }, end: { k: 'vav_in', tag: 'V-1' } },
    { id: 'SA-2', sys: 'SA', start: { k: 'vav_out', tag: 'V-1' }, end: { k: 'cap' } },
    { id: 'SA-3', sys: 'SA', start: { k: 'tap', on: 'SA-2' }, end: { k: 'open' } },
    { id: 'SA-4', sys: 'SA', start: { k: 'tap', on: 'SA-3' }, end: { k: 'open' } },
    { id: 'RA-1', sys: 'RA', start: { k: 'open' }, end: { k: 'open' } },
    { id: 'EA-1', sys: 'EA', scope: { system: 'Kitchen' }, start: { k: 'open' }, end: { k: 'open' } },
  ],
});

test('the runs a box feeds: its outlet line and every branch off it', () => {
  assert.deepEqual([...downstreamOfBoxes(job())].sort(), ['SA-2', 'SA-3', 'SA-4']);
});

test('each piece\'s pressure class from the construction table', () => {
  const j = job();
  const rows = constructionRows(j);
  const P = pressureOfPieces(j, rows);
  assert.equal(P({ run: 'SA-1' }), 2, 'upstream of the boxes');
  assert.equal(P({ run: 'SA-4' }), 1, 'downstream, two branches off the box');
  assert.equal(P({ run: 'RA-1' }), -1);
  assert.equal(P({ run: 'EA-1' }), -1, 'a system of its own name: its own row');
  // a person's own class typed in the table wins
  const typed = rows.map((r) => (/RETURN/.test(r.system) ? { ...r, pressure: '-2" W.C.' } : r));
  assert.equal(pressureOfPieces(j, typed)({ run: 'RA-1' }), -2);
  assert.equal(P({ run: 'nope' }), null);
});
