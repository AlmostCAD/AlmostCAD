// Doc.featureParams / firstFeatureUsing: which parameters a feature uses - the ...Param keys of sketches, extrudes and
// frames, and a duct fitting's dims (W: 'd1'...). 0.37.1: a duct's width set through set_parameter rebuilt nothing
// because dims were not counted; the card said 36x12 while the body stayed 20 wide.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Doc } from '../src/doc/document.js';

test('featureParams: ...Param keys and a duct fitting\'s dims', () => {
  assert.deepEqual([...Doc.featureParams({ type: 'extrude', distParam: 'd4', opts: { offsetParam: 'd5' } })], ['d4', 'd5']);
  const duct = { type: 'duct', fit: 'straight', dims: { W: 'd1', D: 'd2', L: 'd3' }, opts: { gauge: '24' }, place: { dir: '+X' } };
  assert.deepEqual([...Doc.featureParams(duct)].sort(), ['d1', 'd2', 'd3']);
  assert.deepEqual([...Doc.featureParams({ type: 'duct', dims: { W: '', D: null } })], [], 'a dim with no parameter (a default) is not one');
});

test('firstFeatureUsing finds the duct that a model parameter sizes, so a change to it rebuilds the duct', () => {
  const doc = new Doc();
  doc.data.features = [
    { id: 's1', type: 'sketch', name: 'Sketch1', plane: 'XY', entities: [], dims: [] },
    { id: 'e1', type: 'extrude', name: 'Extrude1', distParam: 'd9' },
    { id: 'u1', type: 'duct', name: 'Straight1', fit: 'straight', dims: { W: 'd1', D: 'd2', L: 'd3' } },
  ];
  doc.data.params = { d1: { expr: '20 in', kind: 'length' }, d2: { expr: '12 in', kind: 'length' }, d3: { expr: '48 in', kind: 'length' }, d9: { expr: '1 in', kind: 'length' } };
  assert.equal(doc.firstFeatureUsing(['d1']), 2);
  assert.equal(doc.firstFeatureUsing(['d9']), 1);
  assert.equal(doc.firstFeatureUsing(['d7']), -1);
});
