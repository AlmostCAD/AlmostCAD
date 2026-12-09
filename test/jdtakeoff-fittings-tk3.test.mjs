// Round 136: fittings the reader sends as that fitting (a pants / Y, a wye on round duct, a bullhead tee) and which of
// two ducts that cross is on top, read end to end: made-up linework at 1/8" = 1'-0" (9 points a foot) -> walls ->
// stretches -> links -> runs -> the design the reader hands over -> TAKEOFF's job -> its heights and its AlmostCAM items.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallsOf, pairWalls, stretchesOf } from '../src/jdtakeoff/engine/ducts.js';
import { linkStretches, carrySizes, chainRuns } from '../src/jdtakeoff/engine/ductgraph.js';
import { crossingsOf } from '../src/jdtakeoff/engine/crossings.js';
import { vertOffsetsOf } from '../src/jdtakeoff/engine/vertoffsets.js';
import { elevNotes, heightIn, splitsOfDesign, crossOrder } from '../src/jdtakeoff/engine/fittings.js';
import { designTakeoff, jductcamItems } from '../src/jdtakeoff/engine/exports.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';

const ppf = 9;
const pt = (inch) => (inch / 12) * ppf;
const HEAVY = 0, FINE = 1;
const paths = [{ w: 1.2, paint: 's' }, { w: 0.24, paint: 's' }, { w: 0.24, paint: 's', dash: [3, 2] }];
const seg = (x1, y1, x2, y2, p = HEAVY) => ({ x1, y1, x2, y2, p });

/** Linework -> the design the reader hands over. Every duct is sized by its drawn width (rect, 12" deep) or round. */
function read(S, { round = false, extra = {} } = {}) {
  const heavy = S.filter((g) => g.p === HEAVY);
  const bands = pairWalls(wallsOf(heavy), { minPt: 2.6, maxPt: 60, segs: heavy, rungWalls: wallsOf(heavy) });
  const stretches = stretchesOf(bands, { ptPerFt: ppf, segs: heavy, index: new SegIndex(heavy) }).filter((s) => s.u1 - s.u0 >= 5);
  const lines = { segs: S, index: new SegIndex(S), paths };
  const { links, endLink } = linkStretches(stretches, { segs: heavy, index: new SegIndex(heavy), ptPerFt: ppf, lines });
  for (const s of stretches) {
    const w = Math.round(s.wIn);
    s.size = round ? { shape: 'round', w, d: w } : { shape: 'rect', w, d: 12 };
    s.label = round ? `${w}"Ø SA` : `${w}x12 SA`; s.sys = 'SA'; s.sysFrom = 'label';
  }
  carrySizes(stretches, links);
  const crossings = crossingsOf(stretches, { segs: heavy, index: new SegIndex(heavy), lines });
  const runs = chainRuns(stretches, links, endLink);
  const vertOffsets = vertOffsetsOf(stretches, { segs: S, index: new SegIndex(S), paths, ductPen: 1.2 });
  const plan = { page: 2, sheet: 'M-2', view: { title: 'FLOOR PLAN', scale: '1/8" = 1\'-0"' }, ptPerFt: ppf, region: [-1000, -1000, 2000, 2000], flags: [], rooms: [], tags: [], vavs: [], devices: [], stretches, runs, crossings, vertOffsets, ...extra };
  return designTakeoff({ airTypes: {}, takeoffSchedules: {} }, plan, { file: 'x.pdf' });
}
const pantsLines = ({ wm = 24, wl = 14, deg = 30, len = 150 } = {}) => {
  const t = (deg * Math.PI) / 180, hm = pt(wm) / 2, S = [];
  S.push(seg(-200, hm, 0, hm), seg(-200, -hm, 0, -hm));
  for (const s of [1, -1]) {
    const u = [Math.cos(t), s * Math.sin(t)];
    S.push(seg(0, s * hm, len * u[0], s * hm + len * u[1])); // the outer wall runs on from the main's wall
    const px = (hm - pt(wl) / Math.cos(t)) / -Math.tan(t); // the inner wall starts where it meets the main's axis
    S.push(seg(px, 0, px + len * u[0], len * u[1]));
  }
  return S;
};
const tees = (d) => d.runs.filter((r) => r.start.k === 'tee' || r.end.k === 'tee');

test('a rectangular duct splitting into two legs at an angle is one pants fitting, not two elbows and loose ends', () => {
  const d = read(pantsLines());
  assert.equal(d.runs.length, 3, 'the main and its two legs');
  const main = d.runs.find((r) => r.end.k === 'tee' && r.sizes[0][0] === 24);
  assert.ok(main, 'the main ends in a tee');
  assert.equal(main.end.jt.type, 'rect_pants');
  const legs = d.runs.filter((r) => r.start.k === 'tee');
  assert.equal(legs.length, 2);
  for (const l of legs) assert.deepEqual(l.start.with.slice().sort(), [main.id, legs.find((x) => x !== l).id].sort(), 'each end names the other two');
  // the legs lean away from each other either side of the main's axis
  const side = legs.map((l) => Math.sign(l.pts[1][1] - l.pts[0][1]));
  assert.ok(side[0] !== side[1] && side[0] !== 0);
});

test('the pants reach AlmostCAM as a junction twin bend with its legs, the main and its angle', () => {
  const d = read(pantsLines({ deg: 30 }));
  const items = jductcamItems(d, {}).items.filter((x) => !/^straight/.test(x.type));
  assert.equal(items.length, 1);
  assert.equal(items[0].type, 'rect_pants');
  assert.equal(items[0].width, 24);
  assert.equal(items[0].fit_params.width_left, 14);
  assert.ok(items[0].fit_params.leg_angle > 20 && items[0].fit_params.leg_angle < 40);
});

test('legs side by side squarely or leaning together are not a pants', () => {
  // a plain elbow: two ducts meeting at a corner, nothing else
  const S = [seg(-200, pt(12) / 2, 0, pt(12) / 2), seg(-200, -pt(12) / 2, 0, -pt(12) / 2), seg(0, 0, 0, 0)];
  const d = read(S);
  assert.equal(tees(d).length, 0);
});

test('round duct split into two legs is a round Y (a wye)', () => {
  const d = read(pantsLines({ wm: 20, wl: 12, deg: 35 }), { round: true });
  const main = d.runs.find((r) => r.end.k === 'tee');
  assert.ok(main, 'the main ends in a tee');
  assert.equal(main.end.jt.type, 'round_y_branch');
  assert.equal(main.sizes[0].length, 1, 'round');
});

// a 24" duct ending square on the side of a 14" duct that carries on both ways: a bullhead tee
const bullheadLines = () => {
  const S = [], hm = pt(24) / 2, hx = pt(14);
  S.push(seg(-200, hm, 0, hm), seg(-200, -hm, 0, -hm));
  S.push(seg(0, hm, 0, 200), seg(hx, hm, hx, 200), seg(0, -hm, 0, -200), seg(hx, -hm, hx, -200), seg(hx, -hm, hx, hm));
  return S;
};
test('a duct ending square on the side of a narrower duct that carries on both ways is a bullhead tee', () => {
  const d = read(bullheadLines());
  assert.equal(d.runs.length, 3, 'the feeder and the cross duct cut in two');
  const feed = d.runs.find((r) => r.end.k === 'tee' && r.sizes[0][0] === 24);
  assert.ok(feed);
  assert.equal(feed.end.jt.type, 'tee_rect');
  assert.equal(feed.end.with.length, 2);
  const items = jductcamItems(d, {}).items.filter((x) => !/^straight/.test(x.type));
  assert.equal(items.length, 1);
  // the cross duct is the tee's run (14 wide), the feeder its branch: 24 across the run, the cross duct's height
  assert.equal(items[0].type, 'tee_rect');
  assert.equal(items[0].width, 14);
  assert.equal(items[0].fit_params.branch_depth, 24);
});

test('a narrower duct tapping a wider one stays a tap', () => {
  const S = [], hm = pt(14) / 2, hx = pt(24);
  S.push(seg(-200, hm, 0, hm), seg(-200, -hm, 0, -hm));
  S.push(seg(0, hm, 0, 200), seg(hx, hm, hx, 200), seg(0, -hm, 0, -200), seg(hx, -hm, hx, -200), seg(hx, -hm, hx, hm));
  const d = read(S);
  assert.equal(tees(d).length, 0);
});

// a main along x (y -h..h, carrying on both ways) with a branch leaving its top wall at `deg` off the main's axis
const branchLines = ({ deg = 45, wm = 20, wb = 12, flip = false } = {}) => {
  const hm = pt(wm) / 2, t = (deg * Math.PI) / 180, hb = pt(wb) / 2, L = 150, S = [];
  S.push(seg(-250, hm, 250, hm), seg(-250, -hm, 250, -hm), seg(-250, -hm, -250, hm), seg(250, -hm, 250, hm));
  const u = [flip ? -Math.cos(t) : Math.cos(t), Math.sin(t)], n = [-u[1], u[0]];
  S.push(seg(-n[0] * hb, hm - n[1] * hb, -n[0] * hb + L * u[0], hm - n[1] * hb + L * u[1]));
  S.push(seg(n[0] * hb, hm + n[1] * hb, n[0] * hb + L * u[0], hm + n[1] * hb + L * u[1]));
  return S;
};
const readRound = (S) => read(S, { round: true });

test('a round branch leaving round duct at 45 degrees is a lateral: the main cut, one tee of three ends, either way it leans', () => {
  for (const flip of [false, true]) {
    const d = readRound(branchLines({ flip }));
    assert.equal(d.runs.length, 3, 'the main in two parts and the branch');
    const branch = d.runs.find((r) => r.sizes[0][0] === 12);
    assert.equal(branch.start.k === 'tee' || branch.end.k === 'tee', true);
    const items = jductcamItems(d, {}).items.filter((x) => x.type === 'round_lateral');
    assert.equal(items.length, 1, `lean ${flip ? 'back' : 'forward'}`);
    assert.equal(items[0].fit_params.dia2, 20, 'the main');
    assert.equal(items[0].fit_params.dia, 12, 'the branch');
    assert.ok(Math.abs(items[0].fit_params.angle - 45) <= 5, `its angle: ${items[0].fit_params.angle}`);
  }
});

test('a lateral\'s branch is not dropped under the main it leaves: it hangs flush with it', () => {
  const d = readRound(branchLines({}));
  const res = solveHeights(normalizeJob(d), { all: true });
  assert.equal(res.report.crossings, 0, 'no crossing between a branch and the main it tees with');
  const br = res.job.runs.find((r) => r.segs[0].size.w === 12);
  assert.equal(new Set(br.segs.map((g) => Math.round(g.z))).size, 1);
});

test('a rectangular branch leaving a rectangular main at 45 degrees is the 45-degree shoe tap, opening the way it leans', () => {
  const d = read(branchLines({ deg: 45, wm: 24 }));
  const br = d.runs.find((r) => r.sizes[0][0] === 12);
  const e = br.start.k === 'tap' ? br.start : br.end;
  assert.equal(e.k, 'tap');
  assert.equal(e.jt.type, 'rect_shoe_tap');
  assert.ok(e.flare[0] > 0.99, 'leaning along +x');
  assert.equal(d.runs.length, 2, 'the main stays one piece');
  const back = read(branchLines({ deg: 45, wm: 24, flip: true }));
  const bb = back.runs.find((r) => r.sizes[0][0] === 12);
  assert.ok((bb.start.k === 'tap' ? bb.start : bb.end).flare[0] < -0.99, 'leaning along -x');
});

test('a branch square to its main stays a plain tap', () => {
  const d = read(branchLines({ deg: 90, wm: 24 }));
  const br = d.runs.find((r) => r.sizes[0][0] === 12);
  const e = br.start.k === 'tap' ? br.start : br.end;
  assert.equal(e.k, 'tap');
  assert.equal(e.jt, undefined);
});

// an offset: a duct along x ending at x = 0 (width w1), the next starting at x = 40 and 20 over (width w2), the two
// angled walls between them
const offsetLines = (w1, w2) => {
  const h1 = pt(w1) / 2, h2 = pt(w2) / 2;
  return [seg(-200, h1, 0, h1), seg(-200, -h1, 0, -h1), seg(40, 20 + h2, 260, 20 + h2), seg(40, 20 - h2, 260, 20 - h2), seg(0, h1, 40, 20 + h2), seg(0, -h1, 40, 20 - h2)];
};
test('an offset (angled pieces between two ducts side by side in line) is one run with the jog, not two ducts', () => {
  const d = read(offsetLines(20, 20));
  assert.equal(d.runs.length, 1);
  assert.equal(d.runs[0].pts.length, 4, 'two ends of the jog');
});

test('an offset with a transition in it (the far duct another width) is still one offset, its angled piece the transition', () => {
  const d = read(offsetLines(20, 14));
  assert.equal(d.runs.length, 1, JSON.stringify(d.runs.map((r) => r.pts)));
  assert.deepEqual(d.runs[0].sizes.map((x) => x[0]), [20, 14, 14]);
  const job = normalizeJob(d);
  const items = jductcamItems(d, {}).items.filter((x) => !/^straight/.test(x.type));
  assert.equal(items.length, 1, JSON.stringify(items.map((x) => x.type)));
  assert.match(items[0].type, /transition/);
  assert.ok(job.runs[0].pts.length === 4);
});

test('two ducts side by side in line of different widths with nothing angled between them are not an offset', () => {
  const h1 = pt(20) / 2, h2 = pt(14) / 2;
  const d = read([seg(-200, h1, 0, h1), seg(-200, -h1, 0, -h1), seg(40, 20 + h2, 260, 20 + h2), seg(40, 20 - h2, 260, 20 - h2)]);
  assert.equal(d.runs.length, 2);
});

// a duct along x, one width up to its corner, turning up the page at 90 degrees in another width (square corner drawing)
const turnLines = (w1, w2) => {
  const h1 = pt(w1) / 2, h2 = pt(w2) / 2;
  return [seg(-200, h1, h2, h1), seg(-200, -h1, -h2, -h1), seg(h2, h1, h2, 300), seg(-h2, -h1, -h2, 300)];
};
test('an elbow whose legs are two widths is one reducing elbow, not an elbow and a transition', () => {
  const d = read(turnLines(20, 14));
  const r = d.runs[0];
  assert.deepEqual(r.sizes.map((x) => x[0]), [20, 14]);
  assert.equal(r.fit['1'].j_elbow.type, 'reducing_elbow');
  const job = normalizeJob(d);
  const items = jductcamItems(d, {}).items.filter((x) => !/^straight/.test(x.type));
  assert.deepEqual(items.map((x) => x.type), ['reducing_elbow'], 'no transition on top of it');
  assert.ok(job.runs[0].fit[1].jElbow);
});

test('an elbow with the same width both legs stays a plain elbow', () => {
  const d = read(turnLines(14, 14));
  assert.ok(!d.runs[0].fit);
});

test('a round elbow of two diameters is a reducing gore elbow', () => {
  const d = read(turnLines(14, 10), { round: true });
  assert.equal(d.runs[0].fit['1'].j_elbow.type, 'reducing_gore_elbow');
});

// a round duct along x with the ")(" of a vertical offset across it in the middle: two arcs a little way apart, each
// bowing toward the other (flip: the "()" of a lens, bowing apart, which is no offset)
const arcAt = (x0, h, bow, n = 8) => {
  const pts = [];
  for (let i = 0; i <= n; i++) { const y = -h + (2 * h * i) / n; pts.push([x0 + bow * (1 - (y / h) ** 2), y]); }
  return pts.slice(1).map((q, i) => seg(pts[i][0], pts[i][1], q[0], q[1]));
};
const offsetSymbolLines = ({ dia = 12, gap = 4, flip = false } = {}) => {
  const h = pt(dia) / 2, b = h * 0.3, S = [];
  S.push(seg(-250, h, -gap, h), seg(-250, -h, -gap, -h), seg(gap, h, 250, h), seg(gap, -h, 250, -h));
  S.push(...arcAt(-gap, h, flip ? -b : b), ...arcAt(gap, h, flip ? b : -b));
  return S;
};
test('a ")(" across a round duct is a vertical offset: sent on that run, its rise "to check", the run left on review', () => {
  const d = read(offsetSymbolLines(), { round: true });
  const run = d.runs.find((r) => r.vert);
  assert.ok(run, JSON.stringify(d.runs.map((r) => r.id)));
  assert.equal(run.vert.length, 1);
  assert.equal(run.vert[0].rise_in, null, 'the drawing gives no rise');
  assert.equal(run.confidence, 'review');
  assert.match(run.note, /does not give the rise/);
  assert.ok(d.flags.some((f) => /does not give the rise/.test(f)));
  const mid = (run.pts[0][0] + run.pts[run.pts.length - 1][0]) / 2;
  assert.ok(Math.abs(run.vert[0].at[0] - mid) < 1.5, 'where it is drawn, in feet');
});

test('arcs bowing apart ("()") or a plain duct are no vertical offset', () => {
  assert.ok(!read(offsetSymbolLines({ flip: true }), { round: true }).runs.some((r) => r.vert));
  assert.ok(!read([seg(-250, 8, 250, 8), seg(-250, -8, 250, -8)], { round: true }).runs.some((r) => r.vert));
});

test('an UP / DN note beside the ")(" says which way; none says nothing', () => {
  const near = read(offsetSymbolLines(), { round: true, extra: { labels: [{ text: '12"Ø SA', at: [0, 40] }, { text: 'DN', at: [10, 20] }] } });
  assert.equal(near.runs.find((r) => r.vert).vert[0].dir, 'down');
  const none = read(offsetSymbolLines(), { round: true });
  assert.equal(none.runs.find((r) => r.vert).vert[0].dir, undefined);
});

test('TAKEOFF steps the duct at the offset by a placeholder rise (a diameter), up or down as said, and says so', () => {
  const run = (dir) => {
    const d = read(offsetSymbolLines(), { round: true, extra: { labels: dir ? [{ text: dir, at: [10, 20] }] : [] } });
    return solveHeights(normalizeJob(d), { all: true });
  };
  const down = run('DN'), up = run('UP');
  const zs = (res) => res.job.runs.find((r) => r.vert).segs.map((g) => g.z);
  const dz = (res) => { const z = zs(res); return z[z.length - 1] - z[0]; };
  assert.ok(dz(down) < 0 && dz(up) > 0, `${dz(down)} / ${dz(up)}`);
  assert.equal(Math.round(Math.abs(dz(down))), 12, 'a 12-inch duct: one diameter');
  assert.equal(down.report.vertPlaceholders.length, 1);
  assert.equal(down.report.vertPlaceholders[0].rise_in, 12);
  // a rise somebody set is used as it is
  const d = read(offsetSymbolLines(), { round: true });
  d.runs.find((r) => r.vert).vert[0].rise_in = 20;
  const res = solveHeights(normalizeJob(d), { all: true });
  const z = res.job.runs.find((r) => r.vert).segs.map((g) => g.z);
  assert.equal(Math.round(Math.abs(z[z.length - 1] - z[0])), 20);
  assert.ok(!res.report.vertPlaceholders);
});

// ───────────────────────────── which of two ducts that cross is on top ─────────────────────────────

// a 24" duct along x (y 100..118), a 10" duct up the page across it
function crossing(mode) {
  const h = pt(10) / 2, S = [seg(-200, 100, 200, 100), seg(-200, 118, 200, 118)];
  if (mode === 'narrow-hidden') S.push(seg(-h, 0, -h, 100), seg(h, 0, h, 100), seg(-h, 0, h, 0), seg(-h, 118, -h, 300), seg(h, 118, h, 300), seg(-h, 300, h, 300), seg(-h, 100, -h, 118, FINE), seg(h, 100, h, 118, FINE));
  else if (mode === 'narrow-over') {
    S.length = 0;
    S.push(seg(-200, 100, -h, 100), seg(h, 100, 200, 100), seg(-200, 118, -h, 118), seg(h, 118, 200, 118), seg(-200, 100, -200, 118), seg(200, 100, 200, 118));
    S.push(seg(-h, 0, -h, 300), seg(h, 0, h, 300), seg(-h, 0, h, 0), seg(-h, 300, h, 300));
  } else if (mode === 'both') S.push(seg(-h, 0, -h, 300), seg(h, 0, h, 300), seg(-h, 0, h, 0), seg(-h, 300, h, 300));
  return S;
}
const idOf = (d, w) => d.runs.find((r) => r.sizes[0][0] === w)?.id;

test('a duct drawn hidden through another passes under it: the other is over', () => {
  const d = read(crossing('narrow-hidden'));
  assert.equal(d.stack?.length, 1, JSON.stringify(d.stack));
  assert.equal(d.stack[0].over, idOf(d, 24));
  assert.equal(d.stack[0].under, idOf(d, 10));
  assert.ok(!d.flags.some((f) => /does not say which is on top/.test(f)));
});

test('a duct drawn on top has the other\'s walls broken under it: it is over, even where it is the smaller', () => {
  const d = read(crossing('narrow-over'));
  assert.equal(d.stack.length, 1);
  assert.equal(d.stack[0].over, idOf(d, 10));
  assert.equal(d.stack[0].under, idOf(d, 24));
});

test('two ducts drawn solid right through each other: not said, flagged to check, never a silent guess', () => {
  const d = read(crossing('both'));
  assert.ok(!d.stack?.length);
  const f = d.flags.find((x) => /does not say which is on top/.test(x));
  assert.ok(f, JSON.stringify(d.flags));
  assert.ok(d.runs.some((r) => r.confidence === 'review' && /does not say which is on top/.test(r.note)), 'the run that goes under is on review');
});

test('a bottom of duct note on each duct settles two ducts drawn through each other; one note alone does not', () => {
  const run = (id, pts, w) => ({ id, src: null, pts, sizes: [[w, 12]], start: { k: 'open' }, end: { k: 'open' } });
  const A = run('SA-1', [[0, 10], [40, 10]], 24), B = run('SA-2', [[20, 0], [20, 30]], 10);
  const notes = [{ kind: 'bod', z: 120, x: 5, y: 10, text: 'BOD 10\'-0"' }, { kind: 'bod', z: 96, x: 20, y: 25, text: 'BOD 8\'-0"' }];
  // (feet already: toFt is the identity here)
  const both = crossOrder({ plan: { runs: [], elevNotes: notes }, runs: [A, B] });
  assert.equal(both.stack.length, 1);
  assert.deepEqual([both.stack[0].over, both.stack[0].under], ['SA-1', 'SA-2'], 'the higher bottom is over');
  assert.match(both.stack[0].by, /bottom of duct/);
  assert.equal(both.flags.length, 0);
  // the other way round
  const flip = crossOrder({ plan: { runs: [], elevNotes: [{ ...notes[0], z: 90 }, notes[1]] }, runs: [A, B] });
  assert.deepEqual([flip.stack[0].over, flip.stack[0].under], ['SA-2', 'SA-1']);
  // a top of duct note counts less the duct's depth
  const top = crossOrder({ plan: { runs: [], elevNotes: [{ kind: 'tod', z: 132, x: 5, y: 10, text: 'TOD' }, notes[1]] }, runs: [A, B] });
  assert.deepEqual([top.stack[0].over, top.stack[0].under], ['SA-1', 'SA-2']);
  // one note only: not said
  const one = crossOrder({ plan: { runs: [], elevNotes: [notes[0]] }, runs: [A, B] });
  assert.equal(one.stack.length, 0);
  assert.equal(one.flags.length, 1);
});

test('bottom / top of duct notes are read as heights', () => {
  assert.equal(heightIn('10\'-6"'), 126);
  assert.equal(heightIn('11\' 2'), 134);
  assert.equal(heightIn('9\'-6 1/2"'), 114.5);
  const n = elevNotes([{ t: 'BOD 10\'-6" AFF', cx: 1, cy: 2 }, { t: 'TOD = 11\'-0"', cx: 3, cy: 4 }, { t: 'SUPPLY AIR', cx: 5, cy: 6 }, { t: 'BOD', cx: 7, cy: 8 }]);
  assert.deepEqual(n.map((x) => [x.kind, x.z]), [['bod', 126], ['tod', 132]]);
});

test('TAKEOFF keeps the order the drawing shows: the duct drawn on top stays, the other goes under it', () => {
  for (const [mode, overW] of [['narrow-over', 10], ['narrow-hidden', 24]]) {
    const d = read(crossing(mode));
    const job = normalizeJob(d);
    assert.equal(job.stack.length, 1, 'the order comes through into the job');
    const res = solveHeights(job, { all: true });
    const run = (w) => res.job.runs.find((r) => r.segs[0].size.w === w);
    const top = run(overW), under = run(overW === 10 ? 24 : 10);
    // the one under dips (an offset: more than one height), the one over holds its height
    const zs = (r) => new Set(r.segs.map((g) => Math.round(g.z)));
    assert.equal(zs(top).size, 1, `${mode}: the one drawn on top is not moved`);
    assert.ok(zs(under).size > 1, `${mode}: the other goes under`);
  }
});

test('with no order drawn TAKEOFF decides as before: the smaller goes under the bigger', () => {
  const d = read(crossing('both'));
  const res = solveHeights(normalizeJob(d), { all: true });
  const big = res.job.runs.find((r) => r.segs[0].size.w === 24), small = res.job.runs.find((r) => r.segs[0].size.w === 10);
  assert.equal(new Set(big.segs.map((g) => Math.round(g.z))).size, 1);
  assert.ok(new Set(small.segs.map((g) => Math.round(g.z))).size > 1);
});

test('splitsOfDesign leaves a design with no split alone', () => {
  const runs = [{ id: 'SA-1', pts: [[0, 0], [10, 0]], sizes: [[12, 8]], start: { k: 'open' }, end: { k: 'open' } }];
  assert.deepEqual(splitsOfDesign(runs).made, []);
});
