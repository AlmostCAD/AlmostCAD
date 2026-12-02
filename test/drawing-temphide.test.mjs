// Temporary Hide/Isolate's rules (src/drawings/temphide.js, 0.75.0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTemp, emptyTemp, tempOn, shows, labelShows, labelVisible, bgShows, elemOf, catOf, tempSig, TEMP_CATS } from '../src/drawings/temphide.js';

const duct = { elem: 'p:SA-1|straight|0', cat: 'ducts', sys: 'SA' };
const elbow = { elem: 'p:SA-1|elbow|1', cat: 'fittings', sys: 'SA' };
const ret = { elem: 'p:RA-1|straight|0', cat: 'ducts', sys: 'RA' };
const box = { elem: 'k:vav:V-1|vav', cat: 'equipment', sys: 'SA' };

test('the categories and the element ids', () => {
  assert.equal(catOf('straight'), 'ducts');
  assert.equal(catOf('elbow'), 'fittings');
  assert.equal(catOf('accessory'), 'accessories');
  assert.equal(catOf('diffuser'), 'terminals');
  assert.equal(catOf('vav'), 'equipment');
  assert.equal(catOf('flex'), 'flex');
  assert.equal(catOf('something new'), 'fittings', 'an unknown duct kind is a fitting');
  assert.equal(TEMP_CATS.labels, 'Duct Tags');
  assert.equal(elemOf({ mid: 'SA-1|straight|0' }), 'p:SA-1|straight|0', 'a shop piece');
  assert.equal(elemOf({ mi: 2, key: 'run:SA-1', kind: 'elbow' }, ['a', 'b', 'SA-1|elbow|1']), 'p:SA-1|elbow|1', 'a plan item of a model piece');
  assert.equal(elemOf({ mp: 0, key: 'vav:V-1', kind: 'vav' }), 'k:vav:V-1|vav', 'a part');
});

test('nothing hidden: everything shows, no signature', () => {
  const t = emptyTemp();
  assert.equal(tempOn(t), false);
  assert.ok(shows(t, duct) && shows(null, duct));
  assert.ok(labelShows(t, null) && bgShows(t));
  assert.equal(tempSig(t), '');
});

test('hide adds up: an element, a category, a system', () => {
  let t = applyTemp(null, 'hideElem', { elems: [duct.elem] });
  assert.ok(tempOn(t));
  assert.equal(shows(t, duct), false);
  assert.ok(shows(t, elbow));
  t = applyTemp(t, 'hideCat', { cats: ['fittings'] });
  assert.equal(shows(t, elbow), false, 'the fittings hidden too');
  assert.ok(shows(t, ret));
  t = applyTemp(t, 'hideSys', { sys: ['RA'] });
  assert.equal(shows(t, ret), false);
  assert.ok(shows(t, box));
  assert.ok(bgShows(t), 'the background stays');
  assert.notEqual(tempSig(t), '');
});

test('isolate: one at a time, the last one wins', () => {
  let t = applyTemp(null, 'isoElem', { elems: [duct.elem, box.elem] });
  assert.ok(shows(t, duct) && shows(t, box));
  assert.equal(shows(t, elbow), false);
  assert.equal(bgShows(t), false, 'an isolation leaves out the background');
  t = applyTemp(t, 'isoSys', { sys: ['RA'] });
  assert.ok(shows(t, ret));
  assert.equal(shows(t, duct), false, 'the system isolation replaced the element one');
  t = applyTemp(t, 'isoCat', { cats: ['ducts'] });
  assert.ok(shows(t, duct) && shows(t, ret));
  assert.equal(shows(t, box), false);
  // an isolation and a hide together: hidden things stay hidden
  t = applyTemp(t, 'hideElem', { elems: [ret.elem] });
  assert.equal(shows(t, ret), false);
  assert.ok(shows(t, duct));
});

test('the duct labels go with their pieces, and as Duct Tags', () => {
  const piece = { mid: 'SA-1|straight|0', kind: 'straight', sys: 'SA' };
  let t = applyTemp(null, 'hideElem', { elems: ['p:SA-1|straight|0'] });
  assert.equal(labelShows(t, piece), false, 'a hidden piece takes its labels');
  assert.ok(labelShows(t, { mid: 'other', kind: 'straight', sys: 'SA' }));
  t = applyTemp(null, 'isoElem', { elems: ['p:SA-1|straight|0'] });
  assert.ok(labelShows(t, piece), 'an isolated piece keeps its labels');
  t = applyTemp(null, 'isoCat', { cats: ['ducts'] });
  assert.equal(labelShows(t, piece), false, 'an isolation of categories leaves out the tags unless Duct Tags are in it');
  t = applyTemp(null, 'isoCat', { cats: ['ducts', 'labels'] });
  assert.ok(labelShows(t, piece));
  t = applyTemp(null, 'hideCat', { cats: ['labels'] });
  assert.equal(labelShows(t, piece), false);
  assert.ok(shows(t, duct), 'hiding the tags leaves the duct');
});

test('the background hidden, isolated, and reset', () => {
  let t = applyTemp(null, 'hideCat', { cats: ['background'] });
  assert.equal(bgShows(t), false);
  assert.ok(shows(t, duct));
  t = applyTemp(null, 'isoCat', { cats: ['background'] });
  assert.ok(bgShows(t));
  t = applyTemp(t, 'reset');
  assert.equal(tempOn(t), false);
  // an isolation of nothing is none
  assert.equal(tempOn(applyTemp(null, 'isoElem', { elems: [] })), false);
});

test('a label picked is an element of its own; the Duct Tags isolated show every tag', () => {
  const piece = { mid: 'SA-1|straight|0', kind: 'straight', sys: 'SA' };
  const L = { id: 'n:SA-1|straight|0' }, other = { id: 's:SA-1' };
  let t = applyTemp(null, 'hideElem', { elems: ['l:n:SA-1|straight|0'] });
  assert.equal(labelVisible(t, L, piece), false, 'Hide Element with a label picked: that label');
  assert.ok(labelVisible(t, other, piece), 'the others stay');
  assert.ok(shows(t, duct), 'and the duct');
  t = applyTemp(null, 'isoElem', { elems: ['l:n:SA-1|straight|0'] });
  assert.ok(labelVisible(t, L, piece), 'Isolate Element with a label picked: that label');
  assert.equal(labelVisible(t, other, piece), false);
  // Isolate Category with only a label picked: the tags alone, a device's tag too, not a hidden piece's
  t = applyTemp(null, 'isoCat', { cats: ['labels'] });
  assert.equal(shows(t, duct), false, 'the duct goes');
  assert.ok(labelVisible(t, L, piece), 'every tag shows');
  assert.ok(labelVisible(t, { id: 'd:terminal:S-1' }, null, false), 'a device tag too, its device gone');
  t = applyTemp(t, 'hideElem', { elems: ['p:SA-1|straight|0'] });
  assert.equal(labelVisible(t, L, piece), false, 'but not the tag of a piece hidden');
  // a device's tag goes with its device
  t = applyTemp(null, 'hideElem', { elems: ['k:terminal:S-1|diffuser'] });
  assert.equal(labelVisible(t, { id: 'd:terminal:S-1' }, null, false), false);
  assert.ok(labelVisible(t, { id: 'd:terminal:S-2' }, null, true));
});
