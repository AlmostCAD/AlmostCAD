// AlmostTakeoff's open drawing sets (0.112.0, src/jdtakeoff/ui/sets.js): the list of tabs - add, no second tab for a set
// that is open, which tab comes up when one closes, next / previous round the ends, and the tooltip of a tab.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenSets, SetSession, pathKey, tabTip } from '../src/jdtakeoff/ui/sets.js';

const open3 = () => {
  const o = new OpenSets();
  const a = o.open({ path: 'C:\\Sets\\Alpha.pdf', name: 'Alpha.pdf' }).session;
  const b = o.open({ path: 'C:\\Sets\\Beta.pdf', name: 'Beta.pdf' }).session;
  const c = o.open({ path: 'C:\\Sets\\Gamma.pdf', name: 'Gamma.pdf' }).session;
  return { o, a, b, c };
};

test('a set opens as a tab at the end and becomes the one on show', () => {
  const o = new OpenSets();
  assert.equal(o.length, 0);
  assert.equal(o.active, null);
  const r = o.open({ path: '/sets/A.pdf', name: 'A.pdf' });
  assert.equal(r.existed, false);
  assert.equal(o.active, r.session);
  const r2 = o.open({ path: '/sets/B.pdf', name: 'B.pdf' });
  assert.deepEqual(o.list.map((s) => s.name), ['A.pdf', 'B.pdf']);
  assert.equal(o.active, r2.session);
});

test('a set that is open already is not opened twice: its tab comes up (two spellings of one path are one set)', () => {
  const { o, a, c } = open3();
  assert.equal(o.active, c);
  const r = o.open({ path: 'c:/sets/alpha.pdf', name: 'Alpha.pdf' });
  assert.equal(r.existed, true);
  assert.equal(r.session, a);
  assert.equal(o.length, 3);
  assert.equal(o.active, a);
  assert.equal(o.find('C:\\SETS\\ALPHA.PDF\\'), a);
  assert.equal(o.find('C:\\Sets\\Delta.pdf'), null);
  assert.equal(o.find(''), null);
  assert.equal(pathKey('C:\\A\\b.pdf\\'), 'c:/a/b.pdf');
});

test('closing a set: the tab to its right comes up, else the one to its left, else none (the start screen)', () => {
  const { o, a, b, c } = open3();
  o.activate(b.id);
  assert.equal(o.close(b.id).next, c); // the right one
  assert.deepEqual(o.list, [a, c]);
  assert.equal(o.close(c.id).next, a); // the last: the left one
  const last = o.close(a.id);
  assert.equal(last.next, null);
  assert.equal(o.active, null);
  assert.equal(o.length, 0);
  // closing one that is not the one on show leaves the one on show
  const x = open3();
  x.o.activate(x.a.id);
  assert.equal(x.o.close(x.c.id).next, x.a);
  assert.equal(x.o.close('nothing').closed, null);
});

test('next and previous set go round at the ends; with one set there is no other', () => {
  const { o, a, b, c } = open3();
  o.activate(a.id);
  assert.equal(o.step(1), b);
  assert.equal(o.step(-1), c, 'previous from the first goes round to the last');
  o.activate(c.id);
  assert.equal(o.step(1), a, 'next from the last goes round to the first');
  assert.equal(o.step(-1), b);
  const one = new OpenSets();
  one.open({ path: '/x.pdf', name: 'x.pdf' });
  assert.equal(one.step(1), null);
  assert.equal(new OpenSets().step(1), null);
});

test('a tab\'s tooltip: the whole name and path, the reading', () => {
  const s = new SetSession({ path: 'C:\\Sets\\A very long drawing set name.pdf', name: 'A very long drawing set name.pdf' });
  assert.equal(tabTip(s), 'A very long drawing set name.pdf\nC:\\Sets\\A very long drawing set name.pdf');
  s.loading = { since: 1 };
  s.progress = 'Reading sheet 3 of 9…';
  assert.equal(s.reading, true);
  assert.equal(tabTip(s), 'A very long drawing set name.pdf\nC:\\Sets\\A very long drawing set name.pdf\nReading sheet 3 of 9…');
  assert.equal(new SetSession().label, 'Drawing set');
});
