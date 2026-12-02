// Round 7, found taking off a second floor by hand: a supply drawn under a narrow return was read as tapping the return
// (TAKEOFF: "SA (supply) taps onto RA (return)"). Where it crosses, the supply's walls are drawn on thin across the
// return: one duct passing under it. A slanted stroke of a symbol touching the supply's wall there was read as a shoe.
// And a riser's own label beside its box ("12x14 EA DN", its leader on the box) says which way it turns. Made-up
// geometry at 1/8" = 1'-0" (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallsOf, pairWalls, stretchesOf } from '../src/jdtakeoff/engine/ducts.js';
import { linkStretches } from '../src/jdtakeoff/engine/ductgraph.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';

const ppf = 9;
const HEAVY = 0, FINE = 1;
const paths = [{ w: 1.2 }, { w: 0.24 }];
const seg = (x1, y1, x2, y2, p = HEAVY) => ({ x1, y1, x2, y2, p });

// a duct running up the page, broken where a 12" duct (9 pt) runs across it (y 100..109): 10" (7.5 pt) below it, 8"
// (6 pt) above it (it changes size there, so the two parts are two pieces)
function plan({ thinWalls, stroke }) {
  const S = [
    seg(-3.75, 0, -3.75, 100), seg(3.75, 0, 3.75, 100), seg(-3.75, 0, 3.75, 0), // below, capped at its foot
    seg(-3, 109, -3, 200), seg(3, 109, 3, 200), seg(-3, 200, 3, 200), // above, capped at its head
    seg(-80, 100, 80, 100), seg(-80, 109, 80, 109), seg(-80, 100, -80, 109), seg(80, 100, 80, 109), // the 12" across
  ];
  // the 8"'s walls drawn on, thin, across the 12" (the way a duct passing under is drawn)
  if (thinWalls) S.push(seg(-3, 100, -3, 109, FINE), seg(3, 100, 3, 109, FINE));
  // a symbol's slanted stroke from the 8"'s wall out to the 12" wall, just short of the crossing (shaped like a shoe's
  // flare)
  if (stroke) S.push(seg(3, 112, 6, 109, HEAVY));
  return S;
}
function read(S) {
  const heavy = S.filter((g) => g.p === HEAVY);
  const bands = pairWalls(wallsOf(heavy), { minPt: 2.6, maxPt: 48, segs: heavy });
  const stretches = stretchesOf(bands, { ptPerFt: ppf, segs: heavy, index: new SegIndex(heavy) }).filter((s) => s.u1 - s.u0 >= 5);
  const { links } = linkStretches(stretches, { segs: heavy, index: new SegIndex(heavy), ptPerFt: ppf, lines: { segs: S, index: new SegIndex(S), paths } });
  const across = stretches.findIndex((s) => Math.abs(s.dir[1]) < 0.01);
  const ups = stretches.map((s, i) => i).filter((i) => Math.abs(stretches[i].dir[0]) < 0.01);
  return { stretches, links, across, ups };
}

test('a duct whose walls are drawn on thin across another passes under it: one duct, not two taps', () => {
  const { links, across, ups } = read(plan({ thinWalls: true }));
  assert.ok(across >= 0 && ups.length === 2, 'the 12" and the two parts of the 8" are read');
  const join = links.find((l) => l.to && ups.includes(l.from.s) && ups.includes(l.to.s));
  assert.ok(join, 'the two parts joined');
  assert.deepEqual(join.through, [across], 'through the 12"');
  assert.ok(!links.some((l) => l.kind === 'tap' && l.stretch === across), 'no tap on the 12"');
});

test('two ends stopping at a duct\'s walls with nothing drawn across it: two branches tapping it, as before', () => {
  const { links, across } = read(plan({ thinWalls: false }));
  assert.equal(links.filter((l) => l.kind === 'tap' && l.stretch === across).length, 2);
});

test('a slanted stroke touching the wall where the walls run on across: no shoe, still one duct passing under', () => {
  const { links, across, ups } = read(plan({ thinWalls: true, stroke: true }));
  const join = links.find((l) => l.to && ups.includes(l.from.s) && ups.includes(l.to.s));
  assert.ok(join && join.through?.includes(across), JSON.stringify(links.map((l) => [l.kind, l.from?.s, l.to?.s ?? l.stretch, !!l.shoe])));
  assert.ok(!links.some((l) => l.kind === 'tap' && l.stretch === across));
});

// ---- a riser's own label beside its box
function S2(a, b, wIn, extra = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const nrm = [-dir[1], dir[0]];
  return { a, b, dir, nrm, u0: dir[0] * a[0] + dir[1] * a[1], u1: dir[0] * b[0] + dir[1] * b[1], rho: nrm[0] * a[0] + nrm[1] * a[1], theta: Math.atan2(dir[1], dir[0]), wIn, dPt: (wIn / 12) * ppf, size: null, vav: null, ...extra };
}
function riserPlan(labels) {
  const R = (w, d) => ({ shape: 'rect', w, d });
  const stretches = [S2([100, 300], [400, 300], 14, { size: R(14, 12), label: '14x12 EA', sys: 'EA' })];
  return {
    page: 2, sheet: 'M-4', view: { title: 'ROOF PLAN', scale: '1/8" = 1\'-0"' }, ptPerFt: ppf, region: [0, 0, 2000, 2000],
    flags: [], rooms: [], tags: [], vavs: [], devices: [], stretches, labels,
    runs: [{ stretches: [0], parts: [[0]], pts: [[100, 300], [400, 300]], sizes: [R(14, 12)], start: { kind: 'riser', from: { s: 0, w: 'a' }, at: [96, 300], up: true }, end: { kind: 'cap' } }],
  };
}

test("a riser's own label beside its box, its leader on the box, says it turns down", () => {
  const d = designTakeoff({ airTypes: {}, takeoffSchedules: {} }, riserPlan([{ text: '12x14 EA DN', x: 60, y: 340, at: [97, 302] }]), { file: 'x.pdf' });
  assert.equal(d.runs[0].start.k, 'drop', JSON.stringify(d.runs[0].start));
});

test('a label with DN whose leader ends far from the box says nothing of it', () => {
  const d = designTakeoff({ airTypes: {}, takeoffSchedules: {} }, riserPlan([{ text: '12x14 EA DN', x: 600, y: 340, at: [640, 302] }]), { file: 'x.pdf' });
  assert.equal(d.runs[0].start.k, 'riser', JSON.stringify(d.runs[0].start));
});
