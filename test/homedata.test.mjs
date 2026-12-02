// What Home shows (src/hub/homedata.js): the words for a time, Activity from real events only, the search.
import test from 'node:test';
import assert from 'node:assert/strict';
import { whenWords, clockWords, dayLabel, buildActivity, filterFiles } from '../src/hub/homedata.js';

const now = new Date(2026, 10, 26, 15, 0).getTime();
const at = (m, d, h = 9, min = 42, y = 2026) => new Date(y, m, d, h, min).getTime();

test('home data: a time in shop words', () => {
  assert.equal(clockWords(at(10, 26, 0, 5)), '12:05 AM');
  assert.equal(clockWords(at(10, 26, 13, 7)), '1:07 PM');
  assert.equal(whenWords(at(10, 26), now), 'today, 9:42 AM');
  assert.equal(whenWords(at(10, 25), now), 'yesterday');
  assert.equal(whenWords(at(10, 22), now), 'Nov 22');
  assert.equal(whenWords(at(11, 30, 9, 0, 2025), now), 'Dec 30, 2025');
  assert.equal(whenWords(0, now), '');
  assert.equal(dayLabel(at(10, 26), now), 'TODAY');
  assert.equal(dayLabel(at(10, 25), now), 'YESTERDAY');
  assert.equal(dayLabel(at(10, 3), now), 'NOV 3');
});

test('home data: Activity lists only what happened, newest first, with no entry made up', () => {
  const recent = [
    { name: 'Plate.ac3d', path: '/p/Plate.ac3d', time: at(10, 26, 9, 42), program: 'jdcad' },
    { name: 'Set.pdf', path: '/p/Set.pdf', time: at(10, 25, 16, 31), program: 'jdpdf' },
    { name: 'No time.pdf', time: 0, program: 'jdpdf' },
    null,
  ];
  const sends = [{ name: 'Duct run', time: at(10, 26, 9, 58) }, { name: '', time: 5 }];
  const a = buildActivity(recent, sends, { now, nameOf: (id) => ({ jdcad: 'AlmostCAD', jdpdf: 'AlmostPDF' }[id] || id) });
  assert.deepEqual(a.map((e) => [e.kind, e.text, e.sub]), [
    ['cam', 'Sent to AlmostCAM: Duct run', '9:58 AM'],
    ['file', 'Opened or saved: Plate.ac3d', 'AlmostCAD, 9:42 AM'],
    ['file', 'Opened or saved: Set.pdf', 'AlmostPDF, 4:31 PM'],
  ]);
  assert.deepEqual(buildActivity([], [], { now }), []);
  assert.deepEqual(buildActivity(undefined, null), []);
  assert.equal(buildActivity(Array.from({ length: 40 }, (_, i) => ({ name: `f${i}`, time: i + 1, program: 'jdcad' })), []).length, 12);
});

test('home data: the search keeps files whose name holds every word', () => {
  const files = [{ name: 'Sample duct run.ac3d' }, { name: 'Steel platform.ac3d' }, { name: 'Sample set.pdf' }];
  assert.equal(filterFiles(files, '').length, 3);
  assert.deepEqual(filterFiles(files, 'SAMPLE').map((f) => f.name), ['Sample duct run.ac3d', 'Sample set.pdf']);
  assert.deepEqual(filterFiles(files, 'sample pdf').map((f) => f.name), ['Sample set.pdf']);
  assert.deepEqual(filterFiles(files, 'zzz'), []);
});
