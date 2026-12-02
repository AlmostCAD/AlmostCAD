// Tests for src/sketch/dof.js (sketch DOF analysis).
// Every structural case is cross-checked against planegcs's own DOF count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { init_planegcs_module, GcsWrapper } from '@salusoft89/planegcs';
import { analyzeDOF, debugJacobian, debugResiduals } from '../src/sketch/dof.js';

const WASM = fileURLToPath(
  new URL('../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm', import.meta.url),
);
const mod = await init_planegcs_module({ locateFile: () => WASM });

/** Runs fn with stdout muted: planegcs prints "Redundant solving" diagnostics straight to it. */
function quiet(fn) {
  const write = process.stdout.write;
  process.stdout.write = () => true;
  try {
    return fn();
  } finally {
    process.stdout.write = write;
  }
}

// ---------------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------------

const pt = (id, x, y, fixed = false) => ({ id, type: 'point', x, y, fixed });
const seg = (id, a, b) => ({ id, type: 'line', p1_id: a, p2_id: b });
const circ = (id, c, radius) => ({ id, type: 'circle', c_id: c, radius });
const con = (id, type, props) => ({ id, type, ...props });

/** Arc with its centre / start / end points (`<id>c`, `<id>s`, `<id>e`) and arc_rules. */
function arcSet(id, cx, cy, r, a0, a1, fixedCenter = false) {
  return [
    pt(`${id}c`, cx, cy, fixedCenter),
    pt(`${id}s`, cx + r * Math.cos(a0), cy + r * Math.sin(a0)),
    pt(`${id}e`, cx + r * Math.cos(a1), cy + r * Math.sin(a1)),
    {
      id, type: 'arc', c_id: `${id}c`, start_id: `${id}s`, end_id: `${id}e`,
      radius: r, start_angle: a0, end_angle: a1,
    },
    con(`${id}_rules`, 'arc_rules', { a_id: id }),
  ];
}

/**
 * Solves with planegcs and returns the solved primitives with planegcs's DOF.  planegcs
 * diagnoses its DOF at the configuration it STARTS from, so the solved sketch is fed
 * through a second solve to get the DOF at the solution - the configuration analysed
 * by analyzeDOF (they only differ for constraints that are redundant at the solution).
 */
function planegcsSolve(prims) {
  const run = (input) => {
    const g = new GcsWrapper(new mod.GcsSystem());
    try {
      g.push_primitives_and_params(structuredClone(input));
      quiet(() => g.solve());
      g.apply_solution();
      return { solved: structuredClone(g.sketch_index.get_primitives()), dof: g.gcs.dof() };
    } finally {
      g.destroy_gcs_module();
    }
  };
  return run(run(prims).solved);
}

/** Solves with planegcs, analyses the solved sketch, asserts the DOF counts agree. */
function analyze(prims) {
  const { solved, dof } = planegcsSolve(prims);
  const ours = analyzeDOF(solved);
  assert.equal(ours.dof, dof, `dof ${ours.dof} should equal planegcs dof ${dof}`);
  assert.deepEqual(ours.unsupported, [], 'no unsupported constraint');
  assert.deepEqual(ours.warnings, [], 'no warnings');
  return ours;
}

const status = (r, ...ids) => ids.map((id) => r.entity.get(id));

// ---------------------------------------------------------------------------------
// 1. a single free line
// ---------------------------------------------------------------------------------

test('1. single free line: dof 4, both points free', () => {
  const r = analyze([pt('p1', 0, 0), pt('p2', 3, 1), seg('l1', 'p1', 'p2')]);
  assert.equal(r.dof, 4);
  assert.deepEqual([...r.free].sort(), ['p1.x', 'p1.y', 'p2.x', 'p2.y']);
  assert.equal(r.determined.size, 0);
  assert.deepEqual(status(r, 'p1', 'p2', 'l1'), ['free', 'free', 'free']);
});

// ---------------------------------------------------------------------------------
// 2./3. rectangle
// ---------------------------------------------------------------------------------

/** Rectangle A(0,0 fixed) B(4,0) C(4,2) D(0,2) with H/V constraints on every side. */
function rectangle(extra = []) {
  return [
    pt('A', 0, 0, true), pt('B', 4, 0), pt('C', 4, 2), pt('D', 0, 2),
    seg('AB', 'A', 'B'), seg('BC', 'B', 'C'), seg('CD', 'C', 'D'), seg('DA', 'D', 'A'),
    con('h1', 'horizontal_l', { l_id: 'AB' }),
    con('v1', 'vertical_l', { l_id: 'BC' }),
    con('h2', 'horizontal_l', { l_id: 'CD' }),
    con('v2', 'vertical_l', { l_id: 'DA' }),
    ...extra,
  ];
}

test('2. rectangle, one fixed corner, no dimensions: dof 2', () => {
  const r = analyze(rectangle());
  assert.equal(r.dof, 2);
  assert.equal(r.entity.get('A'), 'full');
  // B keeps y (horizontal from the fixed corner) but slides in x; D keeps x, slides in y
  assert.equal(r.entity.get('B'), 'partial');
  assert.equal(r.entity.get('D'), 'partial');
  // C follows B in x and D in y: neither coordinate is pinned
  assert.equal(r.entity.get('C'), 'free');
  // the lines touching the fixed corner are partial, none is fully constrained
  assert.equal(r.entity.get('AB'), 'partial');
  assert.equal(r.entity.get('DA'), 'partial');
  assert.equal(r.entity.get('BC'), 'partial');
  assert.equal(r.entity.get('CD'), 'partial');
  assert.deepEqual([...r.determined].sort(), ['A.x', 'A.y', 'B.y', 'D.x']);
  assert.deepEqual([...r.free].sort(), ['B.x', 'C.x', 'C.y', 'D.y']);
});

test('3. rectangle + width and height dimensions: dof 0, everything full', () => {
  const r = analyze(rectangle([
    con('w', 'p2p_distance', { p1_id: 'A', p2_id: 'B', distance: 4 }),
    con('h', 'p2p_distance', { p1_id: 'B', p2_id: 'C', distance: 2 }),
  ]));
  assert.equal(r.dof, 0);
  assert.equal(r.free.size, 0);
  for (const id of ['A', 'B', 'C', 'D', 'AB', 'BC', 'CD', 'DA']) assert.equal(r.entity.get(id), 'full', id);
  // only one dimension: still 1 dof, the dimensioned direction is pinned
  const half = analyze(rectangle([con('w', 'p2p_distance', { p1_id: 'A', p2_id: 'B', distance: 4 })]));
  assert.equal(half.dof, 1);
  assert.equal(half.entity.get('B'), 'full');
  assert.equal(half.entity.get('C'), 'partial'); // x pinned through B, y still free
  assert.deepEqual([...half.free].sort(), ['C.y', 'D.y']);
});

// ---------------------------------------------------------------------------------
// 4. circles
// ---------------------------------------------------------------------------------

test('4. circle: fixed centre + radius is full, a free circle has 3 dof', () => {
  const full = analyze([pt('c', 1, 2, true), circ('k', 'c', 2.5), con('r', 'circle_radius', { c_id: 'k', radius: 2.5 })]);
  assert.equal(full.dof, 0);
  assert.deepEqual(status(full, 'c', 'k'), ['full', 'full']);
  assert.ok(full.determined.has('k.r'));

  const loose = analyze([pt('c', 1, 2), circ('k', 'c', 2.5)]);
  assert.equal(loose.dof, 3);
  assert.deepEqual(status(loose, 'c', 'k'), ['free', 'free']);
  assert.deepEqual([...loose.free].sort(), ['c.x', 'c.y', 'k.r']);

  const centreOnly = analyze([pt('c', 1, 2, true), circ('k', 'c', 2.5)]);
  assert.equal(centreOnly.dof, 1);
  assert.deepEqual(status(centreOnly, 'c', 'k'), ['full', 'partial']);

  const radiusOnly = analyze([pt('c', 1, 2), circ('k', 'c', 2.5), con('d', 'circle_diameter', { c_id: 'k', diameter: 5 })]);
  assert.equal(radiusOnly.dof, 2);
  assert.deepEqual(status(radiusOnly, 'c', 'k'), ['free', 'partial']);
  assert.ok(radiusOnly.determined.has('k.r'));
});

// ---------------------------------------------------------------------------------
// 5. arcs
// ---------------------------------------------------------------------------------

test('5. arc with fixed centre + arc_rules + radius: dof 2 (the two angles)', () => {
  const prims = [
    ...arcSet('a', 0, 0, 2, 0.4, 1.9, true),
    con('rad', 'arc_radius', { a_id: 'a', radius: 2 }),
  ];
  const r = analyze(prims);
  assert.equal(r.dof, 2);
  assert.equal(r.entity.get('ac'), 'full');
  assert.equal(r.entity.get('a'), 'partial');
  // the end points slide along the circle at generic angles: neither coordinate is pinned
  assert.equal(r.entity.get('as'), 'free');
  assert.equal(r.entity.get('ae'), 'free');
  assert.ok(r.determined.has('a.r'));
  assert.deepEqual([...r.free].sort(), ['a.a0', 'a.a1', 'ae.x', 'ae.y', 'as.x', 'as.y']);

  // an arc without rules has independent end points: 9 params - 0
  const noRules = analyze(arcSet('b', 0, 0, 2, 0.4, 1.9).slice(0, 4));
  assert.equal(noRules.dof, 9);

  // free arc: 5 dof (centre, radius, two angles)
  assert.equal(analyze(arcSet('c', 1, 1, 2, 0.4, 1.9)).dof, 5);

  // start point at angle 0: first-order x is pinned (partial) but the arc is still free
  const at0 = analyze([...arcSet('d', 0, 0, 2, 0, 1.9, true), con('rad', 'arc_radius', { a_id: 'd', radius: 2 })]);
  assert.equal(at0.dof, 2);
  assert.notEqual(at0.entity.get('d'), 'full');
});

// ---------------------------------------------------------------------------------
// 6. tangency: line tangent to an arc at the shared end point, and a slot
// ---------------------------------------------------------------------------------

/**
 * Arc (fixed centre, r=2, 0.3 -> pi/2) with a line from its end point E=(0,2) to F.
 * `tan` is the tangency constraint between the line and the arc at E.
 */
function tangentStub(extra = [], tan = tangentAtE) {
  return [
    ...arcSet('a', 0, 0, 2, 0.3, Math.PI / 2, true),
    pt('F', -3, 2),
    seg('l', 'ae', 'F'),
    con('rad', 'arc_radius', { a_id: 'a', radius: 2 }),
    tan,
    ...extra,
  ];
}
/** Endpoint tangency: equal tangent directions at the shared point (first-order regular). */
const tangentAtE = con('tan', 'angle_via_point', { crv1_id: 'l', crv2_id: 'a', p_id: 'ae', angle: 0 });

test('6a. line tangent to an arc at the shared end point, dimensioned step by step', () => {
  // free: a0, a1 and F sliding along the tangent
  const s0 = analyze(tangentStub());
  assert.equal(s0.dof, 3);
  assert.notEqual(s0.entity.get('l'), 'full');
  assert.notEqual(s0.entity.get('a'), 'full');

  // + length of the line
  const s1 = analyze(tangentStub([con('len', 'p2p_distance', { p1_id: 'ae', p2_id: 'F', distance: 3 })]));
  assert.equal(s1.dof, 2);

  // + horizontal line: tangent point is forced to the top of the circle -> a1 determined
  const s2 = analyze(tangentStub([
    con('len', 'p2p_distance', { p1_id: 'ae', p2_id: 'F', distance: 3 }),
    con('hor', 'horizontal_l', { l_id: 'l' }),
  ]));
  assert.equal(s2.dof, 1);
  assert.ok(s2.determined.has('a.a1'));
  assert.ok(s2.free.has('a.a0'));
  assert.equal(s2.entity.get('a'), 'partial');
  assert.equal(s2.entity.get('l'), 'full'); // tangent to the circle at the pinned top point, length fixed

  // + start point pinned on the circle: everything is fixed
  const s3 = analyze(tangentStub([
    con('len', 'p2p_distance', { p1_id: 'ae', p2_id: 'F', distance: 3 }),
    con('hor', 'horizontal_l', { l_id: 'l' }),
    pt('P', 2 * Math.cos(0.3), 2 * Math.sin(0.3), true),
    con('pin', 'p2p_coincident', { p1_id: 'as', p2_id: 'P' }),
  ]));
  assert.equal(s3.dof, 0);
  for (const id of ['a', 'l', 'as', 'ae', 'F', 'ac']) assert.equal(s3.entity.get(id), 'full', id);
});

/**
 * Slot: two semicircles joined by two lines that are tangent to them at the shared end
 * points.  Angles pi / 0 select the normal orientation of the initial configuration.
 */
function slot(extra = [], fixedCentre = true) {
  const h = Math.PI / 2;
  const tan = (id, l, a, p, angle) => con(id, 'angle_via_point', { crv1_id: l, crv2_id: a, p_id: p, angle });
  return [
    ...arcSet('L', 0, 0, 1, h, 3 * h, fixedCentre), // top (0,1) -> bottom (0,-1) over the left
    ...arcSet('R', 4, 0, 1, -h, h), // bottom (4,-1) -> top (4,1) over the right
    seg('top', 'Ls', 'Re'),
    seg('bot', 'Le', 'Rs'),
    tan('t1', 'top', 'L', 'Ls', Math.PI),
    tan('t2', 'top', 'R', 'Re', Math.PI),
    tan('t3', 'bot', 'L', 'Le', 0),
    tan('t4', 'bot', 'R', 'Rs', 0),
    ...extra,
  ];
}

test('6b. slot shape: partially dimensioned, then fully constrained (dof 0)', () => {
  // nothing dimensioned: 18 params - 8 arc rules - 4 tangents
  assert.equal(analyze(slot([], false)).dof, 6);

  // centre of the left arc fixed + its radius
  const partial = analyze(slot([con('r1', 'arc_radius', { a_id: 'L', radius: 1 })]));
  assert.equal(partial.dof, 3);
  assert.equal(partial.entity.get('Lc'), 'full');
  assert.equal(partial.entity.get('L'), 'partial');
  assert.equal(partial.entity.get('top'), 'partial');

  // + right centre on the same horizontal, centre distance, equal radii
  const full = analyze(slot([
    con('r1', 'arc_radius', { a_id: 'L', radius: 1 }),
    con('hz', 'horizontal_pp', { p1_id: 'Lc', p2_id: 'Rc' }),
    con('dist', 'p2p_distance', { p1_id: 'Lc', p2_id: 'Rc', distance: 4 }),
    con('eqr', 'equal_radius_aa', { a1_id: 'L', a2_id: 'R' }),
  ]));
  assert.equal(full.dof, 0);
  assert.equal(full.free.size, 0);
  for (const id of ['L', 'R', 'top', 'bot', 'Lc', 'Rc', 'Ls', 'Le', 'Rs', 'Re']) {
    assert.equal(full.entity.get(id), 'full', id);
  }
});

test('6c. tangent_la with the line end point on the arc is a double root (no first-order dof removed)', () => {
  // planegcs flags the constraint redundant and keeps dof 4; the analysis agrees with it
  // (analyze() asserts equality).  Use angle_via_point for tangency at shared end points.
  const degenerate = analyze(tangentStub([], con('tan', 'tangent_la', { l_id: 'l', a_id: 'a' })));
  assert.equal(degenerate.dof, 4);
  assert.notEqual(degenerate.entity.get('l'), 'full');

  // away from the arc the same constraint is regular: a free line tangent to a free arc
  const regular = analyze([
    ...arcSet('b', 0, 0, 2, 0.3, 1.2, true),
    pt('P', -3, 2), pt('Q', 3, 2), seg('m', 'P', 'Q'),
    con('rad', 'arc_radius', { a_id: 'b', radius: 2 }),
    con('tan', 'tangent_la', { l_id: 'm', a_id: 'b' }),
  ]);
  assert.equal(regular.dof, 2 + 4 - 1); // a0, a1 + line (4) - tangency
});

// ---------------------------------------------------------------------------------
// 7. redundant constraints
// ---------------------------------------------------------------------------------

test('7. redundant constraints do not change the dof or break the rank', () => {
  const base = analyze(rectangle());
  // every H/V twice, once as line constraint and once as point-pair constraint
  const dupes = analyze(rectangle([
    con('h1b', 'horizontal_l', { l_id: 'AB' }),
    con('h1c', 'horizontal_pp', { p1_id: 'A', p2_id: 'B' }),
    con('v1b', 'vertical_pp', { p1_id: 'B', p2_id: 'C' }),
    con('h2b', 'horizontal_pp', { p1_id: 'C', p2_id: 'D' }),
    con('v2b', 'vertical_l', { l_id: 'DA' }),
  ]));
  assert.equal(base.dof, 2);
  assert.equal(dupes.dof, 2);
  assert.deepEqual([...dupes.determined].sort(), [...base.determined].sort());

  // non-linear redundancy: parallel / perpendicular / equal length are implied by the
  // rectangle's H/V constraints; the same width is dimensioned twice
  const dim = (id, a, b) => con(id, 'p2p_distance', { p1_id: a, p2_id: b, distance: 4 });
  const heavy = analyze(rectangle([
    con('par', 'parallel', { l1_id: 'AB', l2_id: 'CD' }),
    con('par2', 'parallel', { l1_id: 'BC', l2_id: 'DA' }),
    con('perp', 'perpendicular_ll', { l1_id: 'AB', l2_id: 'BC' }),
    con('perp2', 'perpendicular_ll', { l1_id: 'CD', l2_id: 'DA' }),
    con('eq', 'equal_length', { l1_id: 'AB', l2_id: 'CD' }),
    dim('w1', 'A', 'B'),
    dim('w1b', 'A', 'B'),
    dim('w2', 'D', 'C'),
  ]));
  assert.equal(heavy.dof, 1);
  assert.deepEqual([...heavy.free].sort(), ['C.y', 'D.y']);
  assert.equal(heavy.entity.get('B'), 'full');
});

// ---------------------------------------------------------------------------------
// 8. symmetric_ppl + equal_length + angle
// ---------------------------------------------------------------------------------

test('8. symmetry about a line, equal length and an angle: dof 2', () => {
  const ang = Math.atan2(-4, 3) - Math.atan2(-4, -3); // l1 -> l2, counter clockwise
  const prims = [
    pt('A1', 0, -5, true), pt('A2', 0, 5, true), seg('axis', 'A1', 'A2'),
    pt('P0', 0, 4), pt('P1', -3, 0), pt('P2', 3, 0),
    seg('l1', 'P0', 'P1'), seg('l2', 'P0', 'P2'),
    con('sym', 'p2p_symmetric_ppl', { p1_id: 'P1', p2_id: 'P2', l_id: 'axis' }),
    con('eql', 'equal_length', { l1_id: 'l1', l2_id: 'l2' }),
    con('ang', 'l2l_angle_ll', { l1_id: 'l1', l2_id: 'l2', angle: ang }),
  ];
  const r = analyze(prims);
  assert.equal(r.dof, 2);
  // the apex is forced onto the axis (x), everything else still moves
  assert.deepEqual([...r.determined].sort(), ['A1.x', 'A1.y', 'A2.x', 'A2.y', 'P0.x']);
  assert.equal(r.entity.get('P0'), 'partial');
  assert.equal(r.entity.get('P1'), 'free');
  assert.equal(r.entity.get('P2'), 'free');

  // dimension the half width and the height of the apex: fully constrained
  const done = analyze([
    ...prims,
    con('w', 'coordinate_x', { p_id: 'P2', x: 3 }),
    con('hgt', 'coordinate_y', { p_id: 'P0', y: 4 }),
  ]);
  assert.equal(done.dof, 0);
  for (const id of ['P0', 'P1', 'P2', 'l1', 'l2']) assert.equal(done.entity.get(id), 'full', id);

  // symmetric about a point
  const ppp = analyze([
    pt('C', 0, 1, true), pt('Q1', -2, 1), pt('Q2', 2, 1),
    con('sp', 'p2p_symmetric_ppp', { p1_id: 'Q1', p2_id: 'Q2', p_id: 'C' }),
  ]);
  assert.equal(ppp.dof, 2); // Q1 free, Q2 its mirror image
  assert.deepEqual([...ppp.free].sort(), ['Q1.x', 'Q1.y', 'Q2.x', 'Q2.y']);
});

// ---------------------------------------------------------------------------------
// 9. performance
// ---------------------------------------------------------------------------------

/** Polyline of n segments, horizontal / vertical alternating (n+1 free points). */
function hvChain(n) {
  const prims = [];
  let x = 0, y = 0;
  prims.push(pt('p0', x, y));
  for (let i = 1; i <= n; i++) {
    if (i % 2) x += 1; else y += 1;
    prims.push(pt(`p${i}`, x, y));
  }
  for (let i = 1; i <= n; i++) prims.push(seg(`l${i}`, `p${i - 1}`, `p${i}`));
  for (let i = 1; i <= n; i++) {
    prims.push(con(`c${i}`, i % 2 ? 'horizontal_l' : 'vertical_l', { l_id: `l${i}` }));
  }
  return prims;
}

/** Zig-zag of n segments, each with a length dimension and an angle to its predecessor. */
function dimensionedChain(n) {
  const prims = [];
  const len = Math.hypot(1, 0.5);
  for (let i = 0; i <= n; i++) prims.push(pt(`p${i}`, i, (i % 2) * 0.5, i === 0));
  for (let i = 1; i <= n; i++) prims.push(seg(`l${i}`, `p${i - 1}`, `p${i}`));
  for (let i = 1; i <= n; i++) {
    prims.push(con(`d${i}`, 'p2p_distance', { p1_id: `p${i - 1}`, p2_id: `p${i}`, distance: len }));
  }
  for (let i = 2; i <= n; i++) {
    const a = Math.atan2((i % 2 ? 0.5 : -0.5), 1) - Math.atan2((i % 2 ? -0.5 : 0.5), 1);
    prims.push(con(`a${i}`, 'l2l_angle_ll', { l1_id: `l${i - 1}`, l2_id: `l${i}`, angle: a }));
  }
  return prims;
}

/**
 * Runs fn once.  `ms` is the smaller of the wall-clock time and the process CPU time:
 * on an idle machine they agree, on a busy one (parallel test files, CI) the wall clock
 * also counts time spent descheduled, which says nothing about the algorithm.
 */
function timeIt(fn) {
  const c0 = process.cpuUsage();
  const t0 = performance.now();
  const out = fn();
  const wall = performance.now() - t0;
  const c = process.cpuUsage(c0);
  return { ms: Math.min(wall, (c.user + c.system) / 1000), out };
}

/**
 * Fastest of up to `tries` runs, stopping at the first one under `limitMs` (a single
 * sample can also be hit by a JIT or GC pause).
 */
function timeBest(fn, limitMs, tries = 7) {
  let best = null;
  for (let i = 0; i < tries; i++) {
    const r = timeIt(fn);
    if (!best || r.ms < best.ms) best = r;
    if (best.ms < limitMs) break;
  }
  return best;
}

test('9. performance: 60-line H/V chain under 50 ms', () => {
  const prims = hvChain(60);
  const { ms, out } = timeBest(() => analyzeDOF(prims), 50);
  assert.ok(ms < 50, `took ${ms.toFixed(1)} ms`);
  // 61 points = 122 params; the 60 H/V constraints each remove one
  assert.equal(out.unknowns, 122);
  assert.equal(out.rank, 60);
  assert.equal(out.dof, 62);
  assert.equal(out.entity.size, 61 + 60);
});

test('9b. performance: dense non-linear system with 200 unknowns under 50 ms', () => {
  const prims = dimensionedChain(100); // p0 fixed: 200 unknowns, 100 + 99 equations
  for (let i = 0; i < 3; i++) analyzeDOF(prims); // warm up the JIT, as a running application would be
  const { ms, out } = timeBest(() => analyzeDOF(prims), 50);
  assert.equal(out.unknowns, 200);
  assert.equal(out.rank, 199);
  assert.equal(out.dof, 1); // global rotation about the fixed start point
  assert.ok(ms < 50, `took ${ms.toFixed(1)} ms`);
  // the rotation moves every point except the fixed one (p50 lies on the x axis, so its
  // x only changes at second order and reads as pinned: partial)
  assert.equal(out.entity.get('p0'), 'full');
  assert.equal(out.entity.get('p51'), 'free');
  assert.equal(out.entity.get('p50'), 'partial');
});

test('9c. scales to ~600 parameters', () => {
  const prims = dimensionedChain(300);
  const { ms, out } = timeIt(() => analyzeDOF(prims));
  assert.equal(out.unknowns, 600);
  assert.equal(out.dof, 1);
  assert.ok(ms < 2000, `took ${ms.toFixed(0)} ms`);
});

// ---------------------------------------------------------------------------------
// 10. one minimal sketch per supported constraint: dof must match the hand count and
//     planegcs
// ---------------------------------------------------------------------------------

const P = (a, b, c, d) => [pt('a', a, b), pt('b', c, d)];
const segAB = () => [...P(0, 0, 4, 0), seg('l1', 'a', 'b')];
const segs2 = (x1, y1, x2, y2, x3, y3, x4, y4) => [
  pt('a', x1, y1), pt('b', x2, y2), pt('c', x3, y3), pt('d', x4, y4),
  seg('l1', 'a', 'b'), seg('l2', 'c', 'd'),
];
const arcA = (cx, cy, r, a0, a1) => arcSet('A', cx, cy, r, a0, a1);
const arcB = (cx, cy, r, a0, a1) => arcSet('B', cx, cy, r, a0, a1);
const cir = (id, cx, cy, r) => [pt(`${id}c`, cx, cy), circ(id, `${id}c`, r)];

/** [name, primitives, expected dof] - every constraint alone on free geometry. */
const GALLERY = [
  ['p2p_coincident', [...P(1, 1, 1, 1), con('x', 'p2p_coincident', { p1_id: 'a', p2_id: 'b' })], 2],
  ['horizontal_l', [...segAB(), con('x', 'horizontal_l', { l_id: 'l1' })], 3],
  ['horizontal_pp', [...P(0, 0, 4, 0), con('x', 'horizontal_pp', { p1_id: 'a', p2_id: 'b' })], 3],
  ['vertical_l', [...P(1, 0, 1, 4), seg('l1', 'a', 'b'), con('x', 'vertical_l', { l_id: 'l1' })], 3],
  ['vertical_pp', [...P(1, 0, 1, 4), con('x', 'vertical_pp', { p1_id: 'a', p2_id: 'b' })], 3],
  ['parallel', [...segs2(0, 0, 4, 0, 0, 2, 3, 2), con('x', 'parallel', { l1_id: 'l1', l2_id: 'l2' })], 7],
  ['perpendicular_ll', [...segs2(0, 0, 4, 0, 1, 1, 1, 4), con('x', 'perpendicular_ll', { l1_id: 'l1', l2_id: 'l2' })], 7],
  ['perpendicular_pppp', [...segs2(0, 0, 4, 0, 1, 1, 1, 4),
    con('x', 'perpendicular_pppp', { l1p1_id: 'a', l1p2_id: 'b', l2p1_id: 'c', l2p2_id: 'd' })], 7],
  ['l2l_angle_ll', [...segs2(0, 0, 4, 0, 0, 0, 2, 2), con('x', 'l2l_angle_ll', { l1_id: 'l1', l2_id: 'l2', angle: Math.PI / 4 })], 7],
  ['l2l_angle_pppp', [...segs2(0, 0, 4, 0, 0, 0, 2, 2),
    con('x', 'l2l_angle_pppp', { l1p1_id: 'a', l1p2_id: 'b', l2p1_id: 'c', l2p2_id: 'd', angle: Math.PI / 4 })], 7],
  ['equal_length', [...segs2(0, 0, 3, 0, 0, 1, 0, 4), con('x', 'equal_length', { l1_id: 'l1', l2_id: 'l2' })], 7],
  ['point_on_line_pl', [...segAB(), pt('p', 2, 0), con('x', 'point_on_line_pl', { p_id: 'p', l_id: 'l1' })], 5],
  ['point_on_line_ppp', [...segAB(), pt('p', 2, 0), con('x', 'point_on_line_ppp', { p_id: 'p', lp1_id: 'a', lp2_id: 'b' })], 5],
  ['point_on_circle', [...cir('K', 0, 0, 2), pt('p', 2, 0), con('x', 'point_on_circle', { p_id: 'p', c_id: 'K' })], 4],
  ['point_on_arc', [...arcA(0, 0, 2, 0.3, 1.2), pt('p', 2 * Math.cos(0.7), 2 * Math.sin(0.7)),
    con('x', 'point_on_arc', { p_id: 'p', a_id: 'A' })], 6],
  ['p2p_distance', [...P(0, 0, 3, 4), con('x', 'p2p_distance', { p1_id: 'a', p2_id: 'b', distance: 5 })], 3],
  ['p2l_distance', [...segAB(), pt('p', 1, 2), con('x', 'p2l_distance', { p_id: 'p', l_id: 'l1', distance: 2 })], 5],
  ['p2p_angle', [...P(0, 0, 1, 1), con('x', 'p2p_angle', { p1_id: 'a', p2_id: 'b', angle: Math.PI / 4 })], 3],
  ['tangent_lc', [...cir('K', 0, 0, 2), pt('a', -3, 2), pt('b', 3, 2), seg('l1', 'a', 'b'),
    con('x', 'tangent_lc', { l_id: 'l1', c_id: 'K' })], 6],
  ['tangent_la', [...arcA(0, 0, 2, 0.3, 1.2), pt('a', -3, 2), pt('b', 3, 2), seg('l1', 'a', 'b'),
    con('x', 'tangent_la', { l_id: 'l1', a_id: 'A' })], 8],
  ['tangent_cc (external)', [...cir('K', 0, 0, 1), ...cir('M', 3, 0, 2), con('x', 'tangent_cc', { c1_id: 'K', c2_id: 'M' })], 5],
  ['tangent_cc (internal)', [...cir('K', 0, 0, 3), ...cir('M', 1, 0, 2), con('x', 'tangent_cc', { c1_id: 'K', c2_id: 'M' })], 5],
  ['tangent_aa', [...arcA(0, 0, 1, 0.3, 1.2), ...arcB(3, 0, 2, 2, 3), con('x', 'tangent_aa', { a1_id: 'A', a2_id: 'B' })], 9],
  ['tangent_ca', [...cir('K', 0, 0, 1), ...arcB(3, 0, 2, 2, 3), con('x', 'tangent_ca', { c_id: 'K', a_id: 'B' })], 7],
  ['equal_radius_cc', [...cir('K', 0, 0, 1), ...cir('M', 3, 0, 1), con('x', 'equal_radius_cc', { c1_id: 'K', c2_id: 'M' })], 5],
  ['equal_radius_ca', [...cir('K', 0, 0, 1), ...arcB(3, 0, 1, 2, 3), con('x', 'equal_radius_ca', { c1_id: 'K', a2_id: 'B' })], 7],
  ['equal_radius_aa', [...arcA(0, 0, 1, 0.3, 1.2), ...arcB(3, 0, 1, 2, 3), con('x', 'equal_radius_aa', { a1_id: 'A', a2_id: 'B' })], 9],
  ['circle_radius', [...cir('K', 0, 0, 2), con('x', 'circle_radius', { c_id: 'K', radius: 2 })], 2],
  ['arc_radius', [...arcA(0, 0, 2, 0.3, 1.2), con('x', 'arc_radius', { a_id: 'A', radius: 2 })], 4],
  ['circle_diameter', [...cir('K', 0, 0, 2), con('x', 'circle_diameter', { c_id: 'K', diameter: 4 })], 2],
  ['arc_diameter', [...arcA(0, 0, 2, 0.3, 1.2), con('x', 'arc_diameter', { a_id: 'A', diameter: 4 })], 4],
  ['arc_rules (arc alone)', [...arcA(0, 0, 2, 0.3, 1.2)], 5],
  ['p2p_symmetric_ppl', [pt('a', -2, 1), pt('b', 2, 1), pt('c', 0, -3), pt('d', 0, 3), seg('l1', 'c', 'd'),
    con('x', 'p2p_symmetric_ppl', { p1_id: 'a', p2_id: 'b', l_id: 'l1' })], 6],
  ['p2p_symmetric_ppp', [pt('a', -2, 1), pt('b', 2, 1), pt('c', 0, 1), con('x', 'p2p_symmetric_ppp', { p1_id: 'a', p2_id: 'b', p_id: 'c' })], 4],
  ['difference', [...P(1, 2, 4, 5), con('x', 'difference', {
    param1: { o_id: 'a', prop: 'x' }, param2: { o_id: 'b', prop: 'y' }, difference: 4 })], 3],
  ['coordinate_x', [pt('a', 3, 4), con('x', 'coordinate_x', { p_id: 'a', x: 3 })], 1],
  ['coordinate_y', [pt('a', 3, 4), con('x', 'coordinate_y', { p_id: 'a', y: 4 })], 1],
  ['equal', [...P(2, 0, 2, 3), con('x', 'equal', { param1: { o_id: 'a', prop: 'x' }, param2: { o_id: 'b', prop: 'x' } })], 3],
  ['proportional', [...P(4, 0, 2, 3), con('x', 'proportional', {
    param1: { o_id: 'a', prop: 'x' }, param2: { o_id: 'b', prop: 'x' }, ratio: 2 })], 3],
  ['point_on_perp_bisector_pl', [...segAB(), pt('p', 2, 3), con('x', 'point_on_perp_bisector_pl', { p_id: 'p', l_id: 'l1' })], 5],
  ['point_on_perp_bisector_ppp', [...segAB(), pt('p', 2, 3),
    con('x', 'point_on_perp_bisector_ppp', { p_id: 'p', lp1_id: 'a', lp2_id: 'b' })], 5],
  ['midpoint_on_line_ll', [...segs2(1, 1, 3, 1, 2, 0, 2, 5), con('x', 'midpoint_on_line_ll', { l1_id: 'l1', l2_id: 'l2' })], 7],
  ['midpoint_on_line_pppp', [...segs2(1, 1, 3, 1, 2, 0, 2, 5),
    con('x', 'midpoint_on_line_pppp', { l1p1_id: 'a', l1p2_id: 'b', l2p1_id: 'c', l2p2_id: 'd' })], 7],
  ['angle_via_point (tangent at shared end point)', tangentStub(), 3],
];

for (const [name, prims, expected] of GALLERY) {
  test(`10. ${name}: dof ${expected}`, () => {
    const r = analyze(prims);
    assert.equal(r.dof, expected);
    // determined and free partition every parameter
    for (const k of r.determined) assert.ok(!r.free.has(k), `${k} in both sets`);
  });
}

// ---------------------------------------------------------------------------------
// 11. exact gradients agree with central finite differences
// ---------------------------------------------------------------------------------

/** Copy of prims with one parameter key (`id.x`, `id.r`, `id.a0` ...) shifted by h. */
function shifted(prims, key, h) {
  const cut = key.lastIndexOf('.');
  const id = key.slice(0, cut);
  const slot = key.slice(cut + 1);
  return prims.map((p) => {
    if (p.id !== id) return p;
    const q = { ...p };
    if (slot === 'x') q.x += h;
    else if (slot === 'y') q.y += h;
    else if (slot === 'r') q.radius += h;
    else if (slot === 'a0') q.start_angle += h;
    else if (slot === 'a1') q.end_angle += h;
    return q;
  });
}

const RAW = { scale: 1, origin: [0, 0] }; // work in the raw coordinates of the fixtures

test('11. analytic (AD) Jacobian rows match central finite differences for every constraint', () => {
  let rowsChecked = 0;
  for (const [name, prims] of GALLERY) {
    const base = debugResiduals(prims, RAW);
    const fixedKeys = new Set();
    for (const p of prims) if (p.type === 'point' && p.fixed) fixedKeys.add(`${p.id}.x`).add(`${p.id}.y`);
    for (const d of base) {
      // constants (numeric values, fixed points) carry no gradient by design
      const keys = [...new Set(d.keys.filter((k) => k !== '#const' && !fixedKeys.has(k)))];
      for (const key of keys) {
        const h = 1e-6;
        const up = debugResiduals(shifted(prims, key, h), RAW).find((x) => x.id === d.id);
        const dn = debugResiduals(shifted(prims, key, -h), RAW).find((x) => x.id === d.id);
        d.rows.forEach((row, i) => {
          // a key may appear in several slots (e.g. a point shared by both lines): sum them
          let analytic = 0;
          d.keys.forEach((k, s) => { if (k === key) analytic += row.grad[s]; });
          let dv = up.rows[i].value - dn.rows[i].value;
          dv -= 2 * Math.PI * Math.round(dv / (2 * Math.PI)); // angle residuals wrap at +-pi
          const fd = dv / (2 * h);
          assert.ok(
            Math.abs(analytic - fd) <= 1e-6 * Math.max(1, Math.abs(fd)),
            `${name} ${d.type} row ${i} d/d${key}: analytic ${analytic} vs fd ${fd}`,
          );
          rowsChecked++;
        });
      }
    }
  }
  assert.ok(rowsChecked > 150, `only ${rowsChecked} derivatives checked`);
});

// ---------------------------------------------------------------------------------
// 12. cross-check against an independent SVD on random constraint systems
// ---------------------------------------------------------------------------------

/** One-sided Jacobi SVD of the m x n row-list `rows`: singular values and right vectors. */
function jacobiSVD(rows, n) {
  const m = rows.length;
  const cols = Array.from({ length: n }, (_, j) => Float64Array.from(rows, (r) => r[j]));
  const V = Array.from({ length: n }, (_, j) => Float64Array.from({ length: n }, (_, i) => (i === j ? 1 : 0)));
  const rot = (a, b, c, s) => {
    for (let i = 0; i < a.length; i++) {
      const x = a[i], y = b[i];
      a[i] = c * x - s * y;
      b[i] = s * x + c * y;
    }
  };
  for (let sweep = 0; sweep < 80; sweep++) {
    let rotated = false;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        let alpha = 0, beta = 0, gamma = 0;
        for (let i = 0; i < m; i++) {
          alpha += cols[p][i] * cols[p][i];
          beta += cols[q][i] * cols[q][i];
          gamma += cols[p][i] * cols[q][i];
        }
        if (gamma === 0 || Math.abs(gamma) <= 1e-15 * Math.sqrt(alpha * beta)) continue;
        rotated = true;
        const zeta = (beta - alpha) / (2 * gamma);
        const t = (zeta >= 0 ? 1 : -1) / (Math.abs(zeta) + Math.sqrt(1 + zeta * zeta));
        const c = 1 / Math.sqrt(1 + t * t);
        rot(cols[p], cols[q], c, c * t);
        rot(V[p], V[q], c, c * t);
      }
    }
    if (!rotated) break;
  }
  return { sigma: cols.map((c) => Math.hypot(...c)), V };
}

/** dof / determined keys of a primitive list from the full (un-presolved) Jacobian. */
function referenceAnalysis(prims) {
  const { keys, rows } = debugJacobian(prims);
  const n = keys.length;
  const A = [];
  for (const r of rows) {
    const nn = Math.hypot(...r);
    if (nn > 1e-12) A.push(Array.from(r, (v) => v / nn));
  }
  const { sigma, V } = jacobiSVD(A, n);
  const tol = 1e-9 * Math.max(1, ...sigma) * Math.max(A.length, n);
  const isNull = sigma.map((s) => s <= tol);
  const rank = isNull.filter((z) => !z).length;
  const determined = new Set();
  keys.forEach((k, i) => {
    let pii = 0;
    isNull.forEach((z, j) => { if (z) pii += V[j][i] * V[j][i]; });
    if (Math.sqrt(pii) < 1e-6) determined.add(k);
  });
  return { n, rank, dof: n - rank, determined, keys };
}

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random sketch with a random mix of every supported constraint (geometry is NOT solved). */
function randomSketch(rnd) {
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const two = (a) => {
    if (a.length < 2) return null;
    const x = pick(a);
    let y = pick(a);
    while (y === x) y = pick(a);
    return [x, y];
  };
  const prims = [];
  const nPts = 4 + Math.floor(rnd() * 6);
  const pts = [];
  for (let i = 0; i < nPts; i++) {
    pts.push(`p${i}`);
    prims.push(pt(`p${i}`, rnd() * 10, rnd() * 10, rnd() < 0.15));
  }
  const lines = [];
  for (let i = 0, n = 2 + Math.floor(rnd() * 4); i < n; i++) {
    const [a, b] = two(pts);
    prims.push(seg(`l${i}`, a, b));
    lines.push(`l${i}`);
  }
  const circles = [];
  for (let i = 0, n = Math.floor(rnd() * 3); i < n; i++) {
    prims.push(circ(`k${i}`, pick(pts), 0.5 + rnd() * 3));
    circles.push(`k${i}`);
  }
  const arcs = [];
  for (let i = 0, n = Math.floor(rnd() * 2) + (rnd() < 0.3 ? 1 : 0); i < n; i++) {
    prims.push(...arcSet(`A${i}`, rnd() * 10, rnd() * 10, 0.5 + rnd() * 3, rnd() * 3, 3.2 + rnd() * 2, rnd() < 0.2));
    arcs.push(`A${i}`);
  }
  const curves = [...circles, ...arcs];
  const ax = () => pick(['x', 'y']);
  const makers = [
    () => lines.length && { type: 'horizontal_l', l_id: pick(lines) },
    () => lines.length && { type: 'vertical_l', l_id: pick(lines) },
    () => { const q = two(pts); return { type: 'horizontal_pp', p1_id: q[0], p2_id: q[1] }; },
    () => { const q = two(pts); return { type: 'vertical_pp', p1_id: q[0], p2_id: q[1] }; },
    () => { const q = two(pts); return { type: 'p2p_coincident', p1_id: q[0], p2_id: q[1] }; },
    () => { const q = two(pts); return { type: 'p2p_distance', p1_id: q[0], p2_id: q[1], distance: 1 + rnd() * 5 }; },
    () => { const q = two(lines); return q && { type: 'parallel', l1_id: q[0], l2_id: q[1] }; },
    () => { const q = two(lines); return q && { type: 'perpendicular_ll', l1_id: q[0], l2_id: q[1] }; },
    () => { const q = two(lines); return q && { type: 'equal_length', l1_id: q[0], l2_id: q[1] }; },
    () => { const q = two(lines); return q && { type: 'l2l_angle_ll', l1_id: q[0], l2_id: q[1], angle: rnd() * 3 - 1.5 }; },
    () => lines.length && { type: 'point_on_line_pl', p_id: pick(pts), l_id: pick(lines) },
    () => lines.length && { type: 'p2l_distance', p_id: pick(pts), l_id: pick(lines), distance: 1 + rnd() * 3 },
    () => ({ type: 'coordinate_x', p_id: pick(pts), x: rnd() * 10 }),
    () => ({ type: 'coordinate_y', p_id: pick(pts), y: rnd() * 10 }),
    () => circles.length && { type: 'circle_radius', c_id: pick(circles), radius: 1 + rnd() * 3 },
    () => circles.length && { type: 'circle_diameter', c_id: pick(circles), diameter: 1 + rnd() * 3 },
    () => arcs.length && { type: 'arc_radius', a_id: pick(arcs), radius: 1 + rnd() * 3 },
    () => arcs.length && { type: 'arc_diameter', a_id: pick(arcs), diameter: 1 + rnd() * 3 },
    () => { const q = two(circles); return q && { type: 'equal_radius_cc', c1_id: q[0], c2_id: q[1] }; },
    () => circles.length && arcs.length && { type: 'equal_radius_ca', c1_id: pick(circles), a2_id: pick(arcs) },
    () => { const q = two(arcs); return q && { type: 'equal_radius_aa', a1_id: q[0], a2_id: q[1] }; },
    () => circles.length && { type: 'point_on_circle', p_id: pick(pts), c_id: pick(circles) },
    () => arcs.length && { type: 'point_on_arc', p_id: pick(pts), a_id: pick(arcs) },
    () => lines.length && circles.length && { type: 'tangent_lc', l_id: pick(lines), c_id: pick(circles) },
    () => lines.length && arcs.length && { type: 'tangent_la', l_id: pick(lines), a_id: pick(arcs) },
    () => { const q = two(circles); return q && { type: 'tangent_cc', c1_id: q[0], c2_id: q[1] }; },
    () => { const q = two(arcs); return q && { type: 'tangent_aa', a1_id: q[0], a2_id: q[1] }; },
    () => circles.length && arcs.length && { type: 'tangent_ca', c_id: pick(circles), a_id: pick(arcs) },
    () => {
      if (!lines.length) return null;
      const q = two(pts);
      return { type: 'p2p_symmetric_ppl', p1_id: q[0], p2_id: q[1], l_id: pick(lines) };
    },
    () => { const q = two(pts); return { type: 'p2p_symmetric_ppp', p1_id: q[0], p2_id: q[1], p_id: pick(pts) }; },
    () => {
      const q = two(pts);
      return { type: 'difference', param1: { o_id: q[0], prop: ax() }, param2: { o_id: q[1], prop: ax() }, difference: rnd() * 4 };
    },
    () => lines.length && arcs.length && { type: 'angle_via_point', crv1_id: pick(lines), crv2_id: pick(arcs), p_id: pick(pts), angle: 0 },
    () => { const q = two(lines); return q && { type: 'midpoint_on_line_ll', l1_id: q[0], l2_id: q[1] }; },
    () => curves.length && { type: 'equal', param1: { o_id: pick(curves), prop: 'radius' }, param2: { o_id: pick(curves), prop: 'radius' } },
  ];
  const nCons = 2 + Math.floor((0.5 + rnd() * 5) * nPts); // sparse ... heavily over-constrained
  for (let i = 0; i < nCons; i++) {
    const c = pick(makers)();
    if (!c) continue;
    prims.push({ id: `c${i}`, ...c });
    if (rnd() < 0.25) prims.push({ id: `c${i}dup`, ...c }); // exact redundancy
  }
  return prims;
}

test('12. random constraint systems: dof, rank and determined set match an independent SVD', () => {
  const rnd = mulberry32(20261002);
  let withNull = 0, fullyDetermined = 0, mixed = 0;
  for (let it = 0; it < 200; it++) {
    const prims = randomSketch(rnd);
    const ours = analyzeDOF(prims);
    const ref = referenceAnalysis(prims);
    const msg = `sketch #${it}`;
    assert.equal(ours.unknowns, ref.n, `${msg}: unknown count`);
    assert.equal(ours.dof, ref.dof, `${msg}: dof`);
    assert.equal(ours.rank, ref.rank, `${msg}: rank`);
    const mine = new Set([...ours.determined].filter((k) => ref.keys.includes(k)));
    assert.deepEqual([...mine].sort(), [...ref.determined].sort(), `${msg}: determined set`);
    if (ref.dof > 0) withNull++;
    if (ref.dof === 0) fullyDetermined++;
    if (ref.dof > 0 && ref.determined.size > 0) mixed++;
  }
  // the generator must exercise all regimes: under-, fully constrained and mixed
  assert.ok(withNull > 20 && fullyDetermined > 10 && mixed > 15,
    `${withNull} under- / ${fullyDetermined} fully constrained / ${mixed} mixed`);
});

test('12b. heavily redundant 6x6 grid matches the SVD', () => {
  const prims = [];
  const id = (i, j) => `g${i}_${j}`;
  const nx = 6, ny = 6;
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      prims.push(pt(id(i, j), i * 2 + 0.01 * ((i * 7 + j * 3) % 5), j * 2 + 0.01 * ((i * 5 + j * 11) % 7), i === 0 && j === 0));
    }
  }
  let k = 0;
  const hs = [], vs = [];
  const add = (a, b, list) => { prims.push(seg(`L${k}`, a, b)); list.push(`L${k++}`); };
  for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) add(id(i, j), id(i + 1, j), hs);
  for (let j = 0; j < ny; j++) for (let i = 0; i <= nx; i++) add(id(i, j), id(i, j + 1), vs);
  let c = 0;
  for (let q = 1; q < hs.length; q++) prims.push(con(`C${c++}`, 'parallel', { l1_id: hs[0], l2_id: hs[q] }));
  for (let q = 0; q < vs.length; q++) prims.push(con(`C${c++}`, 'perpendicular_ll', { l1_id: hs[0], l2_id: vs[q] }));
  for (let q = 1; q < hs.length; q++) prims.push(con(`C${c++}`, 'equal_length', { l1_id: hs[0], l2_id: hs[q] }));
  const ours = analyzeDOF(prims);
  const ref = referenceAnalysis(prims);
  assert.equal(ours.dof, ref.dof);
  assert.equal(ours.rank, ref.rank);
  assert.ok(ref.rank < c, 'the system is redundant on purpose');
  const mine = new Set([...ours.determined].filter((q) => ref.keys.includes(q)));
  assert.deepEqual([...mine].sort(), [...ref.determined].sort());
});

// ---------------------------------------------------------------------------------
// 13. invariance: tiny / huge / far away sketches behave the same
// ---------------------------------------------------------------------------------

function transform(prims, s, dx, dy) {
  return prims.map((p) => {
    const q = { ...p };
    if (p.type === 'point') { q.x = p.x * s + dx; q.y = p.y * s + dy; }
    if (p.type === 'circle' || p.type === 'arc') q.radius = p.radius * s;
    return q;
  });
}

test('13. dof / determined / statuses are invariant under uniform scaling and translation', () => {
  const sketches = [
    slot([con('r1', 'arc_radius', { a_id: 'L', radius: 1 })]),
    rectangle([con('w', 'p2p_distance', { p1_id: 'A', p2_id: 'B', distance: 4 })]),
    tangentStub([con('len', 'p2p_distance', { p1_id: 'ae', p2_id: 'F', distance: 3 })]),
    GALLERY.find(([name]) => name === 'tangent_cc (internal)')[1],
  ];
  for (const prims of sketches) {
    const base = analyzeDOF(prims);
    for (const [s, dx, dy] of [[1e-6, 3e-5, -2e-5], [1e-3, 1, 1], [1e3, 1e5, -4e4], [1e6, 5e8, 2e8]]) {
      const r = analyzeDOF(transform(prims, s, dx, dy));
      const tag = `scale ${s}`;
      assert.equal(r.dof, base.dof, `${tag}: dof`);
      assert.deepEqual([...r.determined].sort(), [...base.determined].sort(), `${tag}: determined`);
      assert.deepEqual([...r.entity], [...base.entity], `${tag}: entity`);
    }
  }
});

// ---------------------------------------------------------------------------------
// 14. robustness
// ---------------------------------------------------------------------------------

test('14a. driving:false (reference) and temporary (drag) constraints are ignored', () => {
  const width = con('w', 'p2p_distance', { p1_id: 'A', p2_id: 'B', distance: 4 });
  assert.equal(analyzeDOF(rectangle([width])).dof, 1);
  assert.equal(analyzeDOF(rectangle([{ ...width, driving: false }])).dof, 2);
  assert.equal(analyzeDOF(rectangle([{ ...width, temporary: true }])).dof, 2);
});

test('14b. sketch params, object params and numeric ids', () => {
  const params = [{ type: 'param', name: 'W', value: 4 }, { type: 'param', name: 'H', value: 2 }];
  const byName = analyzeDOF([...params, ...rectangle([
    con('w', 'p2p_distance', { p1_id: 'A', p2_id: 'B', distance: 'W' }),
    con('h', 'p2p_distance', { p1_id: 'B', p2_id: 'C', distance: 'H' }),
  ])]);
  assert.equal(byName.dof, 0);
  assert.deepEqual(byName.warnings, []);

  // radius of M follows K (equality), diameter of N is a function of K (general row)
  const linked = analyzeDOF([
    ...cir('K', 0, 0, 2), ...cir('M', 5, 0, 2), ...cir('N', 9, 0, 1),
    con('rk', 'circle_radius', { c_id: 'K', radius: 2 }),
    con('rm', 'circle_radius', { c_id: 'M', radius: { o_id: 'K', prop: 'radius' } }),
    con('dn', 'circle_diameter', { c_id: 'N', diameter: { o_id: 'K', prop: 'radius' } }),
  ]);
  assert.equal(linked.dof, 6); // 9 params - 3 radii
  for (const k of ['K.r', 'M.r', 'N.r']) assert.ok(linked.determined.has(k), k);
  assert.equal(linked.entity.get('N'), 'partial');

  // ids may be numbers; entity keys keep the caller's type
  const numeric = analyzeDOF([
    { id: 1, type: 'point', x: 0, y: 0, fixed: true },
    { id: 2, type: 'point', x: 3, y: 0, fixed: false },
    { id: 3, type: 'line', p1_id: 1, p2_id: 2 },
    { id: 4, type: 'horizontal_l', l_id: 3 },
  ]);
  assert.equal(numeric.dof, 1);
  assert.equal(numeric.entity.get(1), 'full');
  assert.equal(numeric.entity.get(2), 'partial');
  assert.ok(numeric.determined.has('2.y') && numeric.free.has('2.x'));
});

test('14c. unsupported types, dangling references and degenerate geometry never throw', () => {
  const r = analyzeDOF([
    ...rectangle(),
    con('s1', 'snells_law', { ray1_id: 'AB', ray2_id: 'BC', boundary_id: 'CD', p_id: 'C', n1: 1, n2: 1.5, flipn1: false, flipn2: false }),
    con('d1', 'horizontal_l', { l_id: 'nope' }),
    con('d2', 'p2p_distance', { p1_id: 'A', p2_id: 'ghost', distance: 3 }),
    { id: 'orphan', type: 'arc', c_id: 'A', start_id: 'B', end_id: 'zz', radius: 1, start_angle: 0, end_angle: 1 },
  ]);
  assert.equal(r.dof, 2, 'the valid part of the sketch is analysed');
  assert.deepEqual(r.unsupported, [{ id: 's1', type: 'snells_law' }]);
  assert.equal(r.warnings.length, 3);

  // zero length lines / coincident points: gradients are undefined, results stay finite
  const degenerate = analyzeDOF([
    pt('a', 1, 1), pt('b', 1, 1), pt('c', 1, 1), pt('d', 4, 1),
    seg('z', 'a', 'b'), seg('l', 'c', 'd'),
    con('c1', 'parallel', { l1_id: 'z', l2_id: 'l' }),
    con('c2', 'equal_length', { l1_id: 'z', l2_id: 'l' }),
    con('c3', 'p2l_distance', { p_id: 'a', l_id: 'z', distance: 0 }),
    con('c4', 'p2p_distance', { p1_id: 'a', p2_id: 'b', distance: 0 }),
    con('c5', 'tangent_lc', { l_id: 'z', c_id: 'K' }),
    ...cir('K', 1, 1, 0),
    con('c6', 'angle_via_point', { crv1_id: 'z', crv2_id: 'K', p_id: 'a', angle: 0 }),
  ]);
  assert.ok(Number.isInteger(degenerate.dof) && degenerate.dof >= 0 && degenerate.dof <= degenerate.unknowns);
  assert.ok(degenerate.rank >= 0);

  // nothing at all
  for (const empty of [[], undefined, null]) {
    const e = analyzeDOF(empty);
    assert.equal(e.dof, 0);
    assert.equal(e.entity.size, 0);
  }
});

test('14d. over-constrained / conflicting dimensions keep a sane rank', () => {
  const r = analyzeDOF(rectangle([
    con('w', 'p2p_distance', { p1_id: 'A', p2_id: 'B', distance: 4 }),
    con('w2', 'p2p_distance', { p1_id: 'A', p2_id: 'B', distance: 5 }), // conflicts with w
    con('h', 'p2p_distance', { p1_id: 'B', p2_id: 'C', distance: 2 }),
  ]));
  assert.equal(r.dof, 0);
  assert.equal(r.rank, r.unknowns - 0);
  assert.equal(r.free.size, 0);
});

// ---------------------------------------------------------------------------------
// 15. entity statuses of typical partially constrained curves
// ---------------------------------------------------------------------------------

test('15. point on a circle / on a line, tangent circle, spline poles', () => {
  // point sliding on a fixed circle (generic angle): moves in both coordinates -> free
  const onCircle = analyze([
    pt('o', 0, 0, true), circ('K', 'o', 2), con('rk', 'circle_radius', { c_id: 'K', radius: 2 }),
    pt('p', 2 * Math.cos(0.8), 2 * Math.sin(0.8)), con('on', 'point_on_circle', { p_id: 'p', c_id: 'K' }),
  ]);
  assert.equal(onCircle.dof, 1);
  assert.equal(onCircle.entity.get('K'), 'full');
  assert.equal(onCircle.entity.get('p'), 'free');

  // point on a fixed horizontal line: y pinned, x free
  const onLine = analyze([
    pt('a', 0, 1, true), pt('b', 5, 1, true), seg('l', 'a', 'b'),
    pt('p', 2, 1), con('on', 'point_on_line_pl', { p_id: 'p', l_id: 'l' }),
  ]);
  assert.equal(onLine.dof, 1);
  assert.equal(onLine.entity.get('l'), 'full');
  assert.equal(onLine.entity.get('p'), 'partial');
  assert.deepEqual([...onLine.free], ['p.x']);

  // circle with fixed radius and fixed x of the centre, tangent to a fixed line: centre y fixed
  const tangent = analyze([
    pt('a', -5, 0, true), pt('b', 5, 0, true), seg('l', 'a', 'b'),
    pt('o', 1, 1), circ('K', 'o', 1),
    con('rk', 'circle_radius', { c_id: 'K', radius: 1 }),
    con('cx', 'coordinate_x', { p_id: 'o', x: 1 }),
    con('t', 'tangent_lc', { l_id: 'l', c_id: 'K' }),
  ]);
  assert.equal(tangent.dof, 0);
  assert.equal(tangent.entity.get('K'), 'full');

  // B-spline: shape follows its poles
  const spline = (fixed) => [
    pt('s1', 0, 0, fixed), pt('s2', 1, 2, fixed), pt('s3', 3, 2, fixed), pt('s4', 4, 0, fixed),
    { id: 'S', type: 'bspline', pole_ids: ['s1', 's2', 's3', 's4'], weights: [1, 1, 1, 1], knots: [0, 1], mult: [4, 4], degree: 3, periodic: false },
  ];
  assert.equal(analyzeDOF(spline(true)).entity.get('S'), 'full');
  assert.equal(analyzeDOF(spline(false)).entity.get('S'), 'free');
  assert.equal(analyzeDOF(spline(false)).dof, 8);
});

