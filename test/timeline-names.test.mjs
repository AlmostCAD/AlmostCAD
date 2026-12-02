// A timeline that survives edits (0.103.0): the names the kernel gives faces (src/kernel/history.js), picks found by
// them after an edit, and the measured failures F1-F8 of the design (scratchpad c101/timeline-design.md 1.5), each built
// twice: with the picks as 0.103.0 stores them (their names) and as 0.102.0 stored them (signatures only - the old guess,
// which these tests show going wrong). Made-up parts only; the kernel runs in Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const eq = (a, b, t = 1e-6) => Math.abs(a - b) < t;
/** A region from points, its lines named l1, l2... (the sketch curve ids the names carry). */
const poly = (pts, first = 1) => ({ outer: pts.map((p, i) => ({ type: 'line', a: p, b: pts[(i + 1) % pts.length], src: `l${first + i}` })), holes: [] });
const rect = (w, h, x0 = 0, y0 = 0) => poly([[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]]);
const ext = (id, region, d1, extra = {}) => ({ id, type: 'extrude', profiles: [{ frame: XY, region }], mode: 'one', ext1: 'distance', d1, op: 'new', ...extra });
/** Holes drilled down from the top (z) at points [x, y, key]: key = the sketch point the hole's names carry. */
const hole = (id, pts, extra = {}, z = 1) => ({ id, type: 'hole', points: pts.map(([x, y, key]) => ({ p: [x, y, z], d: [0, 0, -1], key })), dia: 0.5, through: true, kind: 'simple', ...extra });
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };

/** Build a design's steps; each one's kernel result. */
async function build(features) {
  handlers.truncate({ from: 0 });
  const out = [];
  await quiet(async () => { for (let i = 0; i < features.length; i++) out.push(await handlers.evalFeature({ index: i, feature: features[i] })); });
  return out;
}
/** A pick as 0.103.0 makes it (the sig handler gives its name) of the first face / edge the test picks. */
function pick(index, body, kind, pred) {
  const t = handlers.topoSigs({ index, bodyId: body });
  const list = kind === 'edge' ? t.edges : t.faces;
  const k = list.findIndex(pred);
  assert.ok(k >= 0, `${kind} to pick not found on ${body}`);
  const s = handlers.sig({ index, bodyId: body, kind, i: k });
  return { kind, body, sig: s.sig, ...(s.nm ? { nm: s.nm } : {}) };
}
/** The same pick as 0.102.0 stored it (no name: found by its shape alone). */
const old = (r) => { const { nm, ...rest } = r; return rest; };
const faces = (index, body) => handlers.topoSigs({ index, bodyId: body });
const roundsAt = (index, body) => faces(index, body).faces.filter((f) => f.t === 'TORUS').map((f) => f.c);

// ------------------------------------------------------------------ the names
test('names: an extrude\'s sides by sketch curve and its two ends; holes by their sketch point; a fillet\'s round by its edge; a shell\'s insides', async () => {
  let st = await build([ext('ext_a1', rect(8, 2), 1), hole('hole_b1', [[2, 1, '(sk_c1:p1)'], [6, 1, '(sk_c1:p2)']])]);
  for (const r of st) assert.equal(r.status, 'ok');
  const n = faces(1, 'ext_a1').names.faces;
  assert.deepEqual([...n].sort(), ['ext_a1.end', 'ext_a1.s.l1', 'ext_a1.s.l2', 'ext_a1.s.l3', 'ext_a1.s.l4', 'ext_a1.start', 'hole_b1.h.(sk_c1:p1).wall', 'hole_b1.h.(sk_c1:p2).wall']);
  const e = pick(1, 'ext_a1', 'edge', (x) => x.t === 'CIRCLE' && eq(x.cc[0], 6) && eq(x.cc[2], 1));
  assert.deepEqual(e.nm, ['ext_a1.end', 'hole_b1.h.(sk_c1:p2).wall'], 'an edge is named by the two faces it joins');
  st = await build([ext('ext_a1', rect(8, 2), 1), hole('hole_b1', [[2, 1, '(sk_c1:p1)'], [6, 1, '(sk_c1:p2)']]), { id: 'fil_c1', type: 'fillet', edges: [e], r: 0.1 }]);
  assert.ok(faces(2, 'ext_a1').names.faces.includes('fil_c1.f(ext_a1.end|hole_b1.h.(sk_c1:p2).wall)'));
  // the same names whatever the plate's size and the holes' places
  await build([ext('ext_a1', rect(30, 9), 4), hole('hole_b1', [[3, 4, '(sk_c1:p1)'], [20, 2, '(sk_c1:p2)']], {}, 4)]);
  assert.deepEqual([...faces(1, 'ext_a1').names.faces].sort(), [...n].sort());
  // a shell: the insides named for the faces they were offset from; the top taken off leaves its name on the rim
  await build([ext('ext_a1', rect(4, 4), 2)]);
  const top = pick(0, 'ext_a1', 'face', (f) => f.t === 'PLANE' && f.n[2] > 0.99);
  await build([ext('ext_a1', rect(4, 4), 2), { id: 'shl_d1', type: 'shell', faces: [top], bodies: [], t: 0.1, direction: 'inside' }]);
  const sn = faces(1, 'ext_a1').names.faces;
  for (const k of ['l1', 'l2', 'l3', 'l4']) assert.ok(sn.includes(`shl_d1.in(ext_a1.s.${k})`), `inside of side ${k}`);
  assert.ok(sn.includes('shl_d1.in(ext_a1.start)') && sn.includes('ext_a1.end'));
  assert.ok(handlers.stats().names.bodies > 0, 'the engine counts what it named');
});

test('names: a hole drawn in the profile (a circle, two arcs) is the side of its circle; two such holes have two names', async () => {
  const circle = (c, id) => [{ type: 'arc', c, r: 0.25, a0: 0, a1: Math.PI, ccw: true, src: id }, { type: 'arc', c, r: 0.25, a0: Math.PI, a1: 2 * Math.PI, ccw: true, src: id }];
  const plate = { outer: rect(8, 4).outer, holes: [circle([2, 2], 'c15'), circle([6, 2], 'c18')] };
  await build([ext('ext_a1', plate, 1)]);
  const n = faces(0, 'ext_a1').names.faces;
  assert.ok(n.includes('ext_a1.s.c15') && n.includes('ext_a1.s.c18'), `each hole its own side: ${n}`);
  const e = pick(0, 'ext_a1', 'edge', (x) => x.t === 'CIRCLE' && eq(x.cc[0], 2) && eq(x.cc[2], 1));
  assert.deepEqual(e.nm, ['ext_a1.end', 'ext_a1.s.c15']);
  // the circle deleted: its edge is gone (the fillet on it drops it), never the other hole's
  const plate1 = { outer: rect(8, 4).outer, holes: [circle([6, 2], 'c18')] };
  const st = await build([ext('ext_a1', plate1, 1), { id: 'fil_c1', type: 'fillet', edges: [e, pick(0, 'ext_a1', 'edge', (x) => x.t === 'LINE' && eq(x.m[0], 8) && eq(x.m[2], 1))], r: 0.05 }]);
  assert.equal(st[1].status, 'warn');
  assert.deepEqual(st[1].lost.map((x) => x.nm), [e.nm]);
});

test('names are strings of step ids, sketch curves and roles (kernel-neutral): a pick stores no index, hash or handle', async () => {
  await build([ext('ext_a1', rect(4, 2), 1)]);
  const r = pick(0, 'ext_a1', 'edge', (x) => x.t === 'LINE' && eq(x.m[0], 4) && eq(x.m[2], 1));
  assert.deepEqual(Object.keys(r).sort(), ['body', 'kind', 'nm', 'sig']);
  assert.ok(r.nm.every((s) => typeof s === 'string' && /^ext_a1\.(s\.l\d|end|start)$/.test(s)));
});

// ------------------------------------------------------------------ F1: the wrong edge, silently
test('F1: a hole deleted takes its fillet\'s edge with it (red, named) - never onto the other hole; the other hole deleted leaves it', async () => {
  const H = (pts) => hole('hole_b1', pts);
  await build([ext('ext_a1', rect(8, 2), 1), H([[2, 1, '(sk:p1)'], [6, 1, '(sk:p2)']])]);
  const e = pick(1, 'ext_a1', 'edge', (x) => x.t === 'CIRCLE' && eq(x.cc[0], 6) && eq(x.cc[2], 1));
  const fil = (edges) => ({ id: 'fil_c1', type: 'fillet', edges, r: 0.1 });
  // hole 2 (point p2) deleted
  let st = await build([ext('ext_a1', rect(8, 2), 1), H([[2, 1, '(sk:p1)']]), fil([e])]);
  assert.equal(st[2].status, 'error');
  assert.deepEqual(st[2].lost.map((x) => x.nm), [e.nm], 'it says which edge is gone');
  assert.deepEqual(roundsAt(2, 'ext_a1'), [], 'hole 1 is not filleted');
  // before 0.103.0: the fillet went onto hole 1's edge, no mark
  st = await build([ext('ext_a1', rect(8, 2), 1), H([[2, 1, '(sk:p1)']]), fil([old(e)])]);
  assert.equal(st[2].status, 'ok');
  assert.equal(roundsAt(2, 'ext_a1')[0][0], 2, 'as before: the round landed on hole 1');
  // hole 1 deleted instead: the fillet stays on hole 2
  st = await build([ext('ext_a1', rect(8, 2), 1), H([[6, 1, '(sk:p2)']]), fil([e])]);
  assert.equal(st[2].status, 'ok');
  assert.ok(eq(roundsAt(2, 'ext_a1')[0][0], 6));
});

test('F1: a pattern\'s Quantity 4 -> 3 takes the fillet on copy 3\'s edge with it (never onto copy 2)', async () => {
  const post = { id: 'post_a1', type: 'extrude', profiles: [{ frame: XY, region: { outer: [{ type: 'arc', c: [1, 1], r: 0.4, a0: 0, a1: Math.PI, ccw: true, src: 'c1' }, { type: 'arc', c: [1, 1], r: 0.4, a0: Math.PI, a1: 2 * Math.PI, ccw: true, src: 'c1' }], holes: [] } }], mode: 'one', ext1: 'distance', d1: 1, op: 'new' };
  const pat = (n) => ({ id: 'pat_b1', type: 'pattern', kind: 'rect', bodies: ['post_a1'], dir1: { kind: 'line', o: [0, 0, 0], d: [1, 0, 0] }, n1: n, s1: 1.5, extent1: false, n2: 1, s2: 0, join: true });
  // (a bench beside the posts: the part's size, which the old guess measured its nearness by)
  const bench = ext('bench_z1', rect(20, 4, 0, 3), 1);
  await build([bench, post, pat(4)]);
  const e = pick(2, 'post_a1', 'edge', (x) => x.t === 'CIRCLE' && eq(x.cc[0], 5.5) && eq(x.cc[2], 1));
  const fil = (edges) => ({ id: 'fil_c1', type: 'fillet', edges, r: 0.1 });
  let st = await build([bench, post, pat(3), fil([e])]);
  assert.equal(st[3].status, 'error');
  assert.deepEqual(roundsAt(3, 'post_a1'), [], 'no copy is filleted');
  assert.equal(st[3].lost.length, 1);
  assert.match(JSON.stringify(e.nm), /pat_b1\.c3\(/, 'copy 3 is named as such');
  st = await build([bench, post, pat(3), fil([old(e)])]);
  assert.equal(st[3].status, 'ok', 'as before: no mark');
  assert.ok(eq(roundsAt(3, 'post_a1')[0][0], 4), 'as before: the round landed on copy 2');
});

// ------------------------------------------------------------------ F2: the wrong face, silently
test('F2: a slot cut put in above a Press Pull: the pick follows the piece of the top nearest where it was picked (two as near: yellow), never the slot floor', async () => {
  const block = ext('ext_a1', rect(6, 6), 1);
  await build([block]);
  const top = pick(0, 'ext_a1', 'face', (f) => f.t === 'PLANE' && f.n[2] > 0.99);
  const slot = (y0, w) => ({ id: 'cut_b1', type: 'extrude', profiles: [{ frame: { o: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, region: rect(6, w, 0, y0) }], mode: 'one', ext1: 'distance', d1: -0.5, op: 'cut' });
  const pp = (face) => ({ id: 'pp_c1', type: 'presspull', face, d: 1 });
  const zs = (index) => faces(index, 'ext_a1').faces.filter((f) => f.t === 'PLANE' && f.n[2] > 0.99).map((f) => f.c[2]).sort();
  // a slot in the middle: both pieces as near as each other - a tie (yellow), the step says so; the floor stays put
  let st = await build([block, slot(2, 2), pp(top)]);
  assert.ok(zs(2).includes(2) && zs(2).includes(0.5), `a piece of the top pulled up, the floor at 1/2: ${zs(2)}`);
  assert.equal(st[2].status, 'warn');
  assert.equal(st[2].ties.length, 1);
  st = await build([block, slot(2, 2), pp(old(top))]);
  assert.equal(st[2].status, 'ok', 'as before: no mark');
  assert.ok(zs(2).includes(1.5) && !zs(2).includes(2), `as before: the slot floor was pulled up to 1 1/2: ${zs(2)}`);
  // a slot to one side: the nearer piece, no mark
  st = await build([block, slot(3.5, 1), pp(top)]);
  assert.equal(st[2].status, 'ok');
  const pulled = faces(2, 'ext_a1').faces.filter((f) => f.t === 'PLANE' && f.n[2] > 0.99 && eq(f.c[2], 2));
  assert.ok(pulled.length === 1 && eq(pulled[0].c[1], 1.75), 'the piece y 0 to 3 1/2 was pulled');
});

// ------------------------------------------------------------------ F3: a face lost
test('F3: a shell of the top face survives the box made 2 -> 5 -> 20 tall (it was lost before at 20)', async () => {
  await build([ext('ext_a1', rect(4, 4), 2)]);
  const top = pick(0, 'ext_a1', 'face', (f) => f.t === 'PLANE' && f.n[2] > 0.99);
  const shell = (faces) => ({ id: 'shl_b1', type: 'shell', faces, bodies: [], t: 0.1, direction: 'inside' });
  for (const h of [2, 5, 20]) {
    const st = await build([ext('ext_a1', rect(4, 4), h), shell([top])]);
    assert.equal(st[1].status, 'ok', `height ${h}`);
  }
  const st = await build([ext('ext_a1', rect(4, 4), 20), shell([old(top)])]);
  assert.equal(st[1].status, 'error', 'as before: the face was lost');
});

// ------------------------------------------------------------------ F4: a sketch on a face
test('F4: a sketch on the end of a plate follows the end when the plate is made three times as long (it fell to the XY plane before)', async () => {
  await build([ext('ext_a1', rect(4, 2), 1)]);
  const end = pick(0, 'ext_a1', 'face', (f) => f.t === 'PLANE' && f.n[0] > 0.99);
  await build([ext('ext_a1', rect(12, 2), 1)]);
  const { frame } = handlers.frame({ index: 1, plane: { kind: 'face', ref: end } });
  assert.ok(frame && eq(frame.o[0], 12) && eq(frame.n[0], 1), `the sketch is on the end at x = 12: ${frame?.o}`);
  assert.equal(end.nm, 'ext_a1.s.l2', 'it followed the end by its name');
  const was = handlers.frame({ index: 1, plane: { kind: 'face', ref: old(end) } });
  assert.equal(was.frame, null, 'as before: the face was lost');
  assert.match(was.error, /referenced face was lost/);
});

// ------------------------------------------------------------------ F5 and F8: sheet metal
const T = 0.0396;
const RULE = { name: 'Made-up 20 ga', T, K: 0.44, R: T, reliefShape: 'round', reliefW: 0.06, reliefD: 0.0792, cornerShape: 'round', cornerSize: 0.1584, miterGap: T, hemGap: 0.01 };
const base = (w, h, x0 = 0, y0 = 0) => ({ id: 'p', type: 'smFlange', profiles: [{ frame: XY, region: rect(w, h, x0, y0) }], rule: RULE, side: 'one', op: 'new' });
const fl = (id, edges) => ({ id, type: 'smFlange', name: id, edges, rule: RULE, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } });
const hem = (edges) => ({ id: 'hem_h1', type: 'smHem', name: 'Hem1', edges, rule: RULE, hemType: 'flat', length: 0.5, gap: 1 / 16, radius: 0.125, angle: 225, setback: T, position: 'tangent' });
const corner = (edges) => ({ id: 'cc_c1', type: 'smCorner', name: 'CornerClosure1', rule: RULE, edges, alignment: 'symmetric', gap: T, overlap: 1, relief: 'default', extents: 'align', transition: 'smooth' });
const topOf = (pred) => (e) => e.t === 'LINE' && eq(e.s[2], T) && eq(e.e[2], T) && pred(e);
const hemBends = (index) => faces(index, 'p').faces.filter((f) => f.t === 'CYLINDRE' && f.c[2] > 0.9).map((f) => f.c[1]);

test('F5: two flanges alike on opposite edges and a hem on one: the base moved so the other stands where it was - the hem stays on its flange', async () => {
  await build([base(6, 4)]);
  const front = pick(0, 'p', 'edge', topOf((e) => eq(e.s[1], 0) && eq(e.e[1], 0)));
  const back = pick(0, 'p', 'edge', topOf((e) => eq(e.s[1], 4) && eq(e.e[1], 4)));
  const fls = [fl('fla_a1', [front]), fl('flb_a2', [back])];
  await build([base(6, 4), ...fls]);
  const free = pick(2, 'p', 'edge', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[1], T) && eq(e.e[1], T));
  let st = await build([base(6, 4), ...fls, hem([free])]);
  assert.equal(st[3].status, 'ok');
  assert.ok(hemBends(3).every((y) => y < 0.1), 'on the front flange');
  // the base now from y = -4 to 0: the front flange at y = -4, the back one where the front was
  st = await build([base(6, 4, 0, -4), ...fls, hem([free])]);
  assert.equal(st[3].status, 'ok');
  assert.ok(hemBends(3).every((y) => y < -3.9), `the hem followed the front flange to y = -4: ${hemBends(3)}`);
  st = await build([base(6, 4, 0, -4), ...fls, hem([old(free)])]);
  assert.ok(hemBends(3).every((y) => y > -0.1), `as before: the hem went onto the back flange: ${hemBends(3)}`);
});

test('F8: a Corner Closure and a hem keep their flanges when the base flange is made wider, deeper, narrower or smaller', async () => {
  await build([base(6, 4)]);
  const eX = pick(0, 'p', 'edge', topOf((e) => eq(e.s[0], 6) && eq(e.e[0], 6)));
  const eY = pick(0, 'p', 'edge', topOf((e) => eq(e.s[1], 0) && eq(e.e[1], 0)));
  const fls = [fl('fla_a1', [eX]), fl('flb_a2', [eY])];
  await build([base(6, 4), ...fls]);
  const tX = pick(2, 'p', 'edge', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[0], 6) && eq(e.e[0], 6));
  const tY = pick(2, 'p', 'edge', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[1], 0) && eq(e.e[1], 0));
  const free = pick(2, 'p', 'edge', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[1], T) && eq(e.e[1], T));
  let before = 0;
  for (const [w, h] of [[12, 4], [6, 1], [2, 4], [6, 12], [1.5, 1.5]]) {
    let st = await build([base(w, h), ...fls, corner([tX, tY])]);
    assert.equal(st[3].status, 'ok', `closure on ${w} x ${h}: ${st[3].message}`);
    st = await build([base(w, h), ...fls, hem([free])]);
    assert.equal(st[3].status, 'ok', `hem on ${w} x ${h}: ${st[3].message}`);
    assert.ok(hemBends(3).every((y) => y < 0.1 && y > 0), 'the hem on the front flange');
    st = await build([base(w, h), ...fls, corner([old(tX), old(tY)])]);
    if (st[3].status === 'error') before++;
  }
  assert.equal(before, 5, 'as before: the closure failed on every one of them');
});

// ------------------------------------------------------------------ F6: one lost pick killed the feature
test('F6: a six-edge fillet with the sketch line of one edge deleted: that edge is dropped (yellow, named), the other five are filleted', async () => {
  const hex = poly([[0, 0], [4, 0], [6, 2], [6, 4], [2, 4], [0, 2]]);
  await build([ext('ext_a1', hex, 1)]);
  const tops = [];
  for (let k = 0; k < 6; k++) {
    const [a, b] = [hex.outer[k].a, hex.outer[k].b];
    tops.push(pick(0, 'ext_a1', 'edge', (e) => e.t === 'LINE' && eq(e.m[0], (a[0] + b[0]) / 2) && eq(e.m[1], (a[1] + b[1]) / 2) && eq(e.m[2], 1)));
  }
  // line l2 (the chamfer at the bottom right) deleted: l1 and l3 run on to meet
  const five = { outer: [hex.outer[0], hex.outer[2], hex.outer[3], hex.outer[4], hex.outer[5]].map((g) => ({ ...g })), holes: [] };
  five.outer[0].b = [6, 0]; five.outer[1].a = [6, 0];
  const fil = (edges) => ({ id: 'fil_c1', type: 'fillet', edges, r: 0.1 });
  let st = await build([ext('ext_a1', five, 1), fil(tops)]);
  assert.equal(st[1].status, 'warn');
  assert.equal(st[1].lost.length, 1);
  assert.deepEqual(st[1].picks, { of: 6, kind: 'edge', verb: 'filleted' });
  assert.ok(st[1].lost[0].nm.includes('ext_a1.s.l2'), 'the edge of line 2 is the one gone');
  assert.equal(faces(1, 'ext_a1').names.faces.filter((n) => n.startsWith('fil_c1.f(')).length, 5, 'five rounds');
  // (0.102.0 failed the whole fillet here; a pick with no name that is not found is now dropped the same way)
  st = await build([ext('ext_a1', five, 1), fil(tops.map(old))]);
  assert.equal(st[1].status, 'warn');
  assert.equal(st[1].lost.length, 1);
});

// ------------------------------------------------------------------ F7: the cascade
test('F7: a hole that fails takes its fillet\'s edge with it (red, its words say the hole failed) - never onto the other hole', async () => {
  const plate = ext('ext_a1', rect(8, 2), 1);
  await build([plate, hole('hole_b1', [[2, 1, 'i0']]), hole('hole_b2', [[6, 1, 'i0']])]);
  const e = pick(2, 'ext_a1', 'edge', (x) => x.t === 'CIRCLE' && eq(x.cc[0], 6) && eq(x.cc[2], 1));
  const fil = (edges) => ({ id: 'fil_c1', type: 'fillet', edges, r: 0.1 });
  const bad = hole('hole_b2', [[6, 1, 'i0']], { dia: 0 });
  let st = await build([plate, hole('hole_b1', [[2, 1, 'i0']]), bad, fil([e])]);
  assert.equal(st[2].status, 'error');
  assert.equal(st[3].status, 'error');
  assert.ok(st[3].lost[0].nm.includes('hole_b2.h.i0.wall'), 'the lost edge names the hole that failed');
  assert.deepEqual(roundsAt(3, 'ext_a1'), []);
  st = await build([plate, hole('hole_b1', [[2, 1, 'i0']]), bad, fil([old(e)])]);
  assert.equal(st[3].status, 'ok', 'as before: no mark');
  assert.equal(roundsAt(3, 'ext_a1')[0][0], 2, 'as before: the round went onto hole 1');
});

// ------------------------------------------------------------------ one pick it cannot do without
test('a step whose one pick is gone turns red with the pick named: Shell\'s face, Extrude To\'s face, Corner Closure\'s edge', async () => {
  await build([ext('ext_a1', rect(4, 4), 2), ext('ext_b1', rect(2, 2, 6, 0), 1)]);
  const top = pick(1, 'ext_a1', 'face', (f) => f.t === 'PLANE' && f.n[2] > 0.99);
  // the box made by another step now: its top is gone
  let st = await build([ext('ext_a1', rect(4, 4), 2), ext('ext_b1', rect(2, 2, 6, 0), 1), { id: 'shl_c1', type: 'shell', faces: [{ ...top, nm: 'ext_zz.end' }], bodies: [], t: 0.1 }]);
  assert.equal(st[2].status, 'error');
  assert.deepEqual(st[2].lost, [{ kind: 'face', body: 'ext_a1', nm: 'ext_zz.end' }]);
  assert.equal(st[2].picks, undefined, 'a pick it cannot do without: no count');
  // Extrude To a face that is gone
  st = await build([ext('ext_a1', rect(4, 4), 2), ext('ext_b1', rect(2, 2, 6, 0), 1, { ext1: 'to', to1: { ...top, nm: 'ext_zz.end' } })]);
  assert.equal(st[1].status, 'error');
  assert.equal(st[1].lost[0].nm, 'ext_zz.end');
  // the same pick found: built
  st = await build([ext('ext_a1', rect(4, 4), 2), ext('ext_b1', rect(2, 2, 6, 0), 1, { ext1: 'to', to1: top })]);
  assert.equal(st[1].status, 'ok');
  assert.ok(eq(faces(1, 'ext_b1').faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99).c[2], 2), 'extruded to the top at 2');
});

// ------------------------------------------------------------------ edits that keep every pick
test('edits that keep every pick: a plate made taller and longer, a hole moved, a tapered and a two-sided extrude, a reordered sketch', async () => {
  const fil = (edges) => ({ id: 'fil_c1', type: 'fillet', edges, r: 0.1 });
  await build([ext('ext_a1', rect(8, 2), 1), hole('hole_b1', [[2, 1, 'p1'], [6, 1, 'p2']])]);
  const e = pick(1, 'ext_a1', 'edge', (x) => x.t === 'CIRCLE' && eq(x.cc[0], 6) && eq(x.cc[2], 1));
  const side = pick(1, 'ext_a1', 'edge', (x) => x.t === 'LINE' && eq(x.m[0], 8) && eq(x.m[2], 1));
  for (const [w, h, x2, extra] of [[8, 1, 4.5, {}], [16, 3, 6, {}], [8, 1, 6, { taper1: 5 }], [8, 1, 6, { mode: 'two', d2: 0.5 }], [8, 1, 6, { mode: 'symmetric' }]]) {
    // (symmetric: from -h to h, so the top is at h whichever way)
    const st = await build([ext('ext_a1', rect(w, 2), h, extra), hole('hole_b1', [[2, 1, 'p1'], [x2, 1, 'p2']], {}, h), fil([e, side])]);
    assert.equal(st[2].status, 'ok', `${w} x ${h}, hole at ${x2} ${JSON.stringify(extra)}: ${st[2].message}`);
    assert.equal(faces(2, 'ext_a1').names.faces.filter((n) => n.startsWith('fil_c1.f(')).length, 2);
  }
});

test('a pick with no name (0.102.0) is found by its shape exactly as before, and nameRefs gives it the name it follows from then on', async () => {
  await build([ext('ext_a1', rect(4, 2), 1)]);
  const e = pick(0, 'ext_a1', 'edge', (x) => x.t === 'LINE' && eq(x.m[0], 4) && eq(x.m[2], 1));
  const st = await build([ext('ext_a1', rect(4, 2), 1), { id: 'fil_c1', type: 'fillet', edges: [old(e)], r: 0.2 }]);
  assert.equal(st[1].status, 'ok');
  const { names } = handlers.nameRefs({ items: [{ index: 1, refs: [old(e)] }] });
  assert.deepEqual(names, [[e.nm]]);
  // a pick the old guess cannot find gets no name
  const lost = { ...old(e), sig: { ...e.sig, t: 'CIRCLE', r: 7, cc: [99, 99, 99], ax: [0, 0, 1] } };
  assert.deepEqual(handlers.nameRefs({ items: [{ index: 1, refs: [lost] }] }).names, [[null]]);
  // the names of picks for an Edit dialog's hover
  const { names: hov } = handlers.pickNames({ index: 0, items: [{ bodyId: 'ext_a1', kind: 'face', i: 0 }] });
  assert.equal(typeof hov[0], 'string');
});

// ------------------------------------------------------------------ memory: nothing deleted twice
test('naming deletes nothing twice: after a hole\'s wall is moved (faces merged again) and a fillet, the garbage collector finds no OpenCascade object already deleted', async () => {
  // replicad hands what a wrapper holds to a FinalizationRegistry: a wrapper made around a face the journal frees itself
  // has it deleted a second time when collected ("TopoDS_Shape instance already deleted": 0.103.0's first unify did)
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const said = [];
  const was = console.error;
  console.error = (...a) => { said.push(a.map(String).join(' ')); };
  try {
    const plate = ext('ext_a1', rect(6, 4), 1), drill = hole('hole_b1', [[2, 2, 'i0']], { dia: 1 });
    await build([plate, drill]);
    const wall = pick(1, 'ext_a1', 'face', (f) => f.t === 'CYLINDRE');
    const side = pick(1, 'ext_a1', 'edge', (x) => x.t === 'LINE' && eq(x.m[0], 6) && eq(x.m[2], 1));
    const st = await build([plate, drill, { id: 'mov_c1', type: 'move', faces: [wall], translate: [2, 0, 0] }, { id: 'fil_d1', type: 'fillet', edges: [side], r: 0.1 }]);
    assert.deepEqual(st.map((r) => r.status), ['ok', 'ok', 'ok', 'ok']);
    assert.ok(faces(3, 'ext_a1').names.faces.includes('hole_b1.h.i0.wall'), 'the moved wall keeps its name');
    handlers.truncate({ from: 0 });
    for (let i = 0; i < 4; i++) { gc(); await new Promise((r) => setTimeout(r, 20)); }
  } finally { console.error = was; }
  assert.deepEqual(said.filter((x) => /already deleted/.test(x)), []);
});

// ------------------------------------------------------------------ the golden parts, and what naming costs
test('naming costs little: a 40-step part rebuilt, names under a fifth of the time', async (t) => {
  const feats = [ext('ext_a1', rect(20, 20), 1)];
  for (let i = 0; i < 39; i++) feats.push(hole(`hole_${i}`, [[1 + (i % 8) * 2.2, 1 + Math.floor(i / 8) * 2.2, 'i0']], { dia: 0.4 }));
  const s0 = handlers.stats().names.ms;
  const t0 = performance.now();
  const st = await build(feats);
  const all = performance.now() - t0, names = handlers.stats().names.ms - s0;
  assert.ok(st.every((r) => r.status === 'ok'));
  t.diagnostic(`names ${names.toFixed(0)} ms of ${all.toFixed(0)} ms`);
  assert.ok(names < all / 5, `names ${names.toFixed(0)} ms of ${all.toFixed(0)} ms`);
});
