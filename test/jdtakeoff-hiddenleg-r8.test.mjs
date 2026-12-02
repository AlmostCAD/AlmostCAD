// Round 8 (a supply hidden along under a return is followed to its main): a branch that leaves its main's side
// hidden under a duct running along over it - its outer wall drawn on beside that duct, its inner wall hidden under it -
// then turns off it to its box. Its end stops short of the duct it runs under: it taps the main round its elbow, not that
// duct. Made-up geometry, at 1/8" = 1'-0" (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { linkStretches, chainRuns } from '../src/jdtakeoff/engine/ductgraph.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';

const ppf = 9;
const piece = (a, b, d) => {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], nrm = [-dir[1], dir[0]];
  return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], dPt: d, wIn: (d / ppf) * 12 };
};
const seg = (x1, y1, x2, y2, p = 0) => ({ x1, y1, x2, y2, p });
const paths = [{ w: 1.2, paint: 's' }, { w: 0.24, paint: 's' }, { w: 0.24, paint: 's', dash: [3, 2] }];

// the 20" main north at x 100 (it ends at y 140, changing size under the duct over it); a 12" duct west at y 150 (its
// walls 145.5 and 154.5) over the branch; the 10" branch's vertical leg at x 50 up to y 136, short of that duct
function drawing({ inner = 1, outerTo = 92.5 } = {}) {
  const S = [piece([50, 80], [50, 136], 7.5), piece([0, 150], [90, 150], 9), piece([100, 0], [100, 140], 15)];
  const heavy = [
    seg(46.25, 80, 46.25, 136), seg(53.75, 80, 53.75, 136), // the branch's leg
    seg(0, 145.5, 90, 145.5), seg(0, 154.5, 90, 154.5), // the duct over it
    seg(92.5, 0, 92.5, 140), seg(107.5, 0, 107.5, 140), // the main
    seg(60, 141.75, outerTo, 141.75), // the branch's outer wall, along the duct's edge to the main
  ];
  const all = [...heavy];
  if (inner) all.push(seg(60, 149.25, 92.5, 149.25, inner)); // its inner wall, hidden under the duct
  return { S, heavy, all };
}
const link = ({ S, heavy, all }) => linkStretches(S, { ptPerFt: ppf, segs: heavy, index: new SegIndex(heavy), lines: { segs: all, index: new SegIndex(all), paths } });

test('the branch taps the main round its elbow, along under the duct - not the duct it runs under', () => {
  for (const inner of [1, 2]) { // (its inner wall drawn fine, or dashed)
    const d = drawing({ inner });
    const { links, endLink } = link(d);
    const t = links.find((l) => l.from?.s === 0 && l.from?.w === 'b');
    assert.equal(t?.kind, 'tap', JSON.stringify(t));
    assert.equal(t.stretch, 2, 'the main');
    assert.deepEqual(t.at.map((v) => +v.toFixed(2)), [92.5, 145.5], 'on the main\'s side, the branch\'s middle line');
    assert.deepEqual(t.via.map((p) => p.map((v) => +v.toFixed(2))), [[50, 145.5]], 'round its elbow');
    assert.ok(!links.some((l) => l.kind === 'tap' && l.from?.s === 0 && l.stretch === 1), 'never the duct over it');
    // the run: from the main, along under the duct, round the elbow and down to its box
    const r = chainRuns(d.S, links, endLink).find((x) => x.stretches.includes(0));
    assert.ok(r, 'its run');
    assert.equal(r.start.kind, 'tap');
    const pts = r.pts.map((p) => p.map((v) => +v.toFixed(1)));
    assert.deepEqual(pts, [[92.5, 145.5], [50, 145.5], [50, 80]], JSON.stringify(pts));
  }
});

test('not without its inner wall hidden under the duct, nor when its outer wall stops short of the main', () => {
  const tapped = ({ links }) => links.some((l) => l.kind === 'tap' && l.from?.s === 0 && l.stretch === 2);
  assert.ok(!tapped(link(drawing({ inner: 0 }))));
  assert.ok(!tapped(link(drawing({ outerTo: 80 }))));
});
