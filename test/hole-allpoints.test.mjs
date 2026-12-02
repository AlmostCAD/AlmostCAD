// (0.118.0 B8x) A hole at "all" the points of a sketch keeps them as all ({kind: "sketchPoint", sketch, all: true}) and
// reads them again at every rebuild: a point added to the sketch later gets its hole. A sketch's own points leave out
// rectangle corners, line ends, circle centres, the origin and construction points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ownPointIds, expandAllPoints } from '../src/sketch/model.js';

const sk = {
  ents: {
    _o: { t: 'point', x: 0, y: 0, origin: true },
    p1: { t: 'point', x: 0, y: 0 }, p2: { t: 'point', x: 4, y: 0 }, l1: { t: 'line', p1: 'p1', p2: 'p2' },
    c0: { t: 'point', x: 2, y: 2 }, ci: { t: 'circle', c: 'c0', r: 1 },
    h1: { t: 'point', x: 1, y: 1 }, h2: { t: 'point', x: 3, y: 1 }, k: { t: 'point', x: 5, y: 5, cons: true },
  },
};

test('a sketch\'s own points: not line ends, circle centres, the origin or construction points', () => {
  assert.deepEqual(ownPointIds(sk), ['h1', 'h2']);
  assert.deepEqual(ownPointIds(null), []);
});

test('"all" is read again each time: a point added later is in it; points named one by one stay as they are', () => {
  const feats = { S1: { sk }, S2: { sk: { ents: { q: { t: 'point', x: 0, y: 0 } } } } };
  const of = (id) => feats[id];
  const pts = [{ kind: 'sketchPoint', sketch: 'S1', all: true }, { kind: 'sketchPoint', sketch: 'S2', id: 'q' }, { kind: 'face', face: {} }];
  assert.deepEqual(expandAllPoints(pts, of).map((p) => p.id ?? p.kind), ['h1', 'h2', 'q', 'face']);
  sk.ents.h3 = { t: 'point', x: 6, y: 1 };
  assert.deepEqual(expandAllPoints(pts, of).filter((p) => p.sketch === 'S1').map((p) => p.id), ['h1', 'h2', 'h3'], 'the new point comes in');
  assert.deepEqual(expandAllPoints([{ kind: 'sketchPoint', sketch: 'gone', all: true }], of), [], 'a sketch that is gone: no points');
});
