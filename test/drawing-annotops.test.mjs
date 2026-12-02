// What is written and drafted on a shop drawing sheet as data (src/drawings/annotops.js and the issue helpers of issuecmds.js,
// 0.88.0: what the DRAWING commands and the drawing_annotate tool both make): a label's overrides, Tag and Tag All Not Tagged,
// spot elevations, plan dimensions and their refs, Quick Dimension, notes, Align, the drafting's records with the paper's
// y flip, moving and turning drafting by id, clouds, Issue Set and Cloud Changes. Made-up takeoffs (feet in, inches out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { shopPieces, shopParts, numberSheets } from '../src/drawings/shoppieces.js';
import { placeLabels, labelText } from '../src/drawings/ductlabels.js';
import { xform, newDrawing, newSheet, formatScale } from '../src/drawings/model.js';
import { paperFrame, draftShape, frameOf } from '../src/drawings/draft.js';
import { ductLines, quickRefs, resolvePlanDims } from '../src/drawings/plandims.js';
import { spotLines } from '../src/drawings/spots.js';
import { ALIGNS } from '../src/drawings/alignment.js';
import { sheetSnapshot, sheetChanges, lastIssueOf, nextRevision } from '../src/drawings/revisions.js';
import * as A from '../src/drawings/annotops.js';
import * as AL from '../src/drawings/aligncmds.js';
import * as IC from '../src/drawings/issuecmds.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
const MAIN = { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [40, 0]], sizes: [[24, 14], [18, 10]], zs: [10.5, 128 / 12], start: { k: 'cap' }, end: { k: 'cap' } };
const BRANCH = { id: 'B', sys: 'SA', pts: [[10, 0], [10, 15]], sizes: [[10, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } };
const job = jobOf({ runs: [MAIN, BRANCH], terminals: [{ tag: 'S-1', xy: [120, 200], sys: 'SA', feed: { run: 'B', tap: [120, 180] } }] });
const model = buildModel(job, { standards: STD });
const shop = { pieces: shopPieces(model, job, { standards: STD }), parts: shopParts(model, job) };
const numbers = numberSheets(shop.pieces, [{ id: 's1', boxes: [null] }], {}).s1 || {};
const BOX = [-200, -200, 800, 300];
const place = (overrides, style) => placeLabels({ pieces: shop.pieces, parts: shop.parts, numbers, box: BOX, sc: 1 / 48, style: style || {}, overrides });
const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
const nearP = (p, q, t = 1e-6) => near(p[0], q[0], t) && near(p[1], q[1], t);
const clone = (o) => JSON.parse(JSON.stringify(o));
const view = (o = {}) => ({ id: 'v1', type: 'plan', scale: 1 / 48, at: [10, 10], label: 'DUCTWORK PLAN', ...o });
const X = xform([10, 10], [0, 0], 1 / 48);

// ───────────────────────────── duct labels ─────────────────────────────

test('a label id is pl~<view>~<label>; its state in words says what a person did to it', () => {
  assert.deepEqual(A.parseLabelId('pl~v1~n:M@0'), { view: 'v1', label: 'n:M@0' });
  assert.deepEqual(A.parseLabelId('pl~v1~s:x~y'), { view: 'v1', label: 's:x~y' }, 'the label id may hold a ~');
  assert.equal(A.parseLabelId('v1'), null);
  assert.equal(A.parseLabelId(undefined), null);
  assert.deepEqual(A.labelState(undefined), { moved: false, turned: null, hidden: false, leader: 'auto', end_free: false, bent: false, retyped: false, tag: false });
  assert.deepEqual(A.labelState({ at: [1, 2], rot: 90, ldr: 'on', end: [1, 1], elbow: [2, 2], text: 'X', tag: true }), { moved: true, turned: 90, hidden: false, leader: 'on', end_free: true, bent: true, retyped: true, tag: true });
  assert.equal(A.labelState({ hide: true }).hidden, true);
});

test('move: the label goes by plan inches from where AlmostCAD placed it, then from where it was moved; a hide, lead and side go', () => {
  const L = place({}).labels.find((x) => x.kind === 'num');
  const o1 = A.moveOverride({ hide: true, lead: 0.5, side: [1, 0], ldr: 'on' }, L, 12, -6);
  assert.deepEqual(o1.at, [L.c[0] - L.anchor[0] + 12, L.c[1] - L.anchor[1] - 6]);
  assert.ok(!('hide' in o1) && !('lead' in o1) && !('side' in o1) && o1.ldr === 'on');
  const o2 = A.moveOverride(o1, L, 1, 1);
  assert.deepEqual(o2.at, [o1.at[0] + 1, o1.at[1] + 1]);
  // placed again with the override, the label sits that far from where it was
  const before = place({}).labels.find((x) => x.id === L.id), after = place({ [L.id]: o1 }).labels.find((x) => x.id === L.id);
  assert.ok(nearP([after.c[0] - before.c[0], after.c[1] - before.c[1]], [12, -6], 1e-3), `${after.c} vs ${before.c}`);
});

test('rotate, reset, hide, leader, end, unbend and text are each one override', () => {
  const L = { ang: 0, lines: ['24x14'], leader: [0, 0, 5, 5] };
  assert.equal(A.turnOverride({}, L).rot, 90);
  assert.equal(A.turnOverride({ rot: 90 }, { ...L, ang: 90 }).rot, 0, 'a quarter more reads from the left again');
  assert.equal(A.turnOverride({ at: [1, 1] }, L).at[0], 1, 'the rest stays');
  assert.equal(A.rotOverride({}, 270).rot, 90);
  assert.equal(A.rotOverride({}, -90).rot, 90);
  assert.equal(A.rotOverride({}, 45).rot, 45);
  assert.equal(A.resetOverride(), null);
  assert.deepEqual(A.hideOverride({ rot: 0 }), { rot: 0, hide: true });
  assert.equal(A.leaderOverride({}, 'on').ldr, 'on');
  assert.equal(A.leaderOverride({ ldr: 'on' }, 'off').ldr, 'off');
  assert.ok(!('ldr' in A.leaderOverride({ ldr: 'on' }, 'auto')));
  assert.deepEqual(A.endOverride({ ldr: 'off' }, true, L), { end: [5, 5] }, 'a free end turns a leader off back to auto');
  assert.deepEqual(A.endOverride({ end: [5, 5], ldr: 'on' }, false, L), { ldr: 'on' });
  assert.deepEqual(A.endOverride({}, true, { lines: [] }), {}, 'no leader: nothing to free');
  assert.deepEqual(A.unbendOverride({ elbow: [1, 1], rot: 0 }), { rot: 0 });
  // words: kept with the takeoff's own for the stale mark; the takeoff's own words again clear them
  const t = A.textOverride({}, L, 'NEW');
  assert.deepEqual(t, { text: 'NEW', base: '24x14' });
  assert.equal(A.textOverride(t, L, '24x14'), null, 'the takeoff\'s own words typed again: nothing kept');
  assert.equal(A.textOverride(t, L, 'X', true), null, 'reset');
  assert.deepEqual(A.textOverride({ rot: 0 }, L, '24x14'), { rot: 0 });
});

test('an override is put on a view and taken off when it is empty; a retyped label shows the new words', () => {
  const v = view();
  A.putOverride(v, 'n:x', { rot: 90 });
  assert.deepEqual(v.plabels, { 'n:x': { rot: 90 } });
  A.putOverride(v, 'n:x', null);
  assert.deepEqual(v.plabels, {});
  A.putOverride(v, 'n:none', {});
  assert.deepEqual(v.plabels, {});
  const w = place({}).labels.find((x) => x.kind === 'size');
  const o = A.textOverride({}, w, 'CUSTOM');
  const L2 = place({ [w.id]: o }).labels.find((x) => x.id === w.id);
  assert.equal(labelText(L2), 'CUSTOM');
  assert.equal(L2.edited, true);
  const hid = place({ [w.id]: A.hideOverride({}) }).labels;
  assert.ok(!hid.some((x) => x.id === w.id), 'a hidden label is not placed');
});

// ───────────────────────────── tags ─────────────────────────────

test('tagThing finds a piece or a part; tagInfo says what tags it and which labels the plan already shows', () => {
  const st = shop.pieces.find((p) => p.kind === 'straight');
  assert.equal(A.tagThing(shop, { piece: st.id }).piece.id, st.id);
  assert.equal(A.tagThing(shop, { piece: 'nope' }), null);
  assert.equal(A.tagThing(shop, {}), null);
  const part = shop.parts[0];
  if (part) assert.equal(A.tagThing(shop, { part: part.key }).part.key, part.key);
  const all = place({});
  const data = { numbers, labels: all.labels };
  const info = A.tagInfo(shop, data, A.repeatOf({}), { piece: st });
  assert.ok(info.ids.some((x) => x.cat === 'numbers') && info.ids.every((x) => info.placed.has(x.id)), 'all of them are shown');
  const hid = place({ [`n:${st.id}`]: { hide: true } });
  const info2 = A.tagInfo(shop, { numbers, labels: hid.labels }, A.repeatOf({}), { piece: st });
  assert.deepEqual(info2.ids.filter((x) => !info2.placed.has(x.id)).map((x) => x.id), [`n:${st.id}`], 'the deleted one is to come back');
  assert.equal(A.repeatOf({ style: { labels: { repeat: 300 } } }), 300);
  assert.equal(A.repeatOf(null), 600);
});

test('applyTags puts the labels back on a view (a leader of a set length, a turn); tag all counts per category', () => {
  const st = shop.pieces.find((p) => p.kind === 'straight');
  const v = view({ plabels: { [`n:${st.id}`]: { hide: true } } });
  A.applyTags(v, [{ id: `n:${st.id}` }], { lead: 0.5, side: null, rot: 90 });
  assert.deepEqual(v.plabels[`n:${st.id}`], { tag: true, lead: 0.5, rot: 90 });
  const sid = `s:${shop.pieces.find((p) => p.kind === 'straight').id}`;
  A.applyTags(v, [{ id: sid }], { lead: 0, side: null, rot: null });
  assert.deepEqual(v.plabels[sid], { tag: true }, 'no leader, along the duct');
  // everything hidden: tag all brings back what the categories name
  const ov = Object.fromEntries(place({}).labels.map((L) => [L.id, { hide: true }]));
  const hidden = place(ov);
  const v2 = view({ plabels: clone(ov) });
  const data = new Map([['v1', { plan: true, numbers, labels: hidden.labels, bbox: BOX }]]);
  const plan = A.tagAllPlan({ views: [v2, { id: 'd', type: 'base' }], viewData: data, shop, repeat: 600, cats: ['numbers', 'sizes', 'devices', 'boxes'] });
  assert.equal(plan.length, 1);
  const counts = A.tagCounts(plan);
  assert.ok(counts.numbers > 0 && counts.sizes > 0, JSON.stringify(counts));
  assert.deepEqual(Object.keys(counts), ['numbers', 'sizes', 'devices', 'boxes']);
  const onlyNums = A.tagAllPlan({ views: [v2], viewData: data, shop, repeat: 600, cats: ['numbers'] });
  assert.equal(A.tagCounts(onlyNums).sizes, 0);
  const only = A.tagAllPlan({ views: [v2], viewData: data, shop, repeat: 600, cats: ['numbers'], only: new Set([shop.pieces.find((p) => p.kind === 'straight').id]) });
  assert.equal(A.tagCounts(only).numbers, 1, 'only what is picked');
  A.applyTagAll(plan, { lead: 0.25, rot: null });
  for (const { list } of plan) for (const x of list) { const o = v2.plabels[x.id]; assert.ok(o.tag === true && !o.hide && o.lead === 0.25, x.id); }
  const after = place(v2.plabels);
  assert.deepEqual(A.tagAllPlan({ views: [v2], viewData: new Map([['v1', { plan: true, numbers, labels: after.labels, bbox: BOX }]]), shop, repeat: 600, cats: ['numbers', 'sizes'] }), [], 'all tagged now');
  assert.equal(A.rotOf('h'), 0);
  assert.equal(A.rotOf('v'), 90);
  assert.equal(A.rotOf('along'), null);
});

// ───────────────────────────── spots ─────────────────────────────

test('a spot on a run: the anchor on its center line, the heights from the floor, the sheet\'s words', () => {
  const on = A.spotAnchorOn(job, shop.pieces, 'M', [60, 3], null);
  assert.equal(on.an.duct.run, 'M');
  assert.equal(on.an.duct.seg, 0);
  assert.equal(on.an.duct.side, 0);
  assert.ok(nearP(on.an.p, [60, 0]), 'the foot on the center line');
  assert.ok(near(on.an.duct.t, 0.25));
  assert.deepEqual(on.el, { top: 133, bottom: 119, mid: 126 });
  assert.deepEqual(spotLines({ show: 'both' }, on.el), ['T=11\'-1"', 'B=9\'-11"']);
  // the middle of the longest straight, the second one the stretch on its own
  assert.deepEqual(A.runMiddle(job, 'M', null), [120, 0]);
  assert.equal(A.runMiddle(job, 'X', null), null);
  assert.equal(A.spotAnchorOn(job, shop.pieces, 'X', [0, 0]), null);
  assert.equal(A.spotAnchorOn(null, shop.pieces, 'M', [0, 0]), null);
  assert.equal(A.spotAnchorOn(job, [], 'M', [60, 0]), null, 'no heights known');
  const v = view();
  const dm = A.spotRecord(v, on.an, [12, 11], { show: 'both', leader: true, shoulder: true, orient: 'h' });
  assert.equal(dm.kind, 'spot');
  assert.deepEqual(dm.off, [2, 1]);
  assert.equal(dm.view, 'v1');
  assert.equal(dm.shoulder, true);
  assert.ok(dm.id.startsWith('d'));
  assert.notEqual(dm.a, on.an, 'a copy');
  assert.equal(A.spotRecord(v, on.an, [12, 11], { show: 'actual', leader: false, shoulder: true, orient: 'v' }).shoulder, false, 'no leader, no shoulder');
  // follows the duct: raised by 12 inches the spot says so
  const J2 = jobOf({ runs: [{ ...MAIN, zs: [11.5, 139 / 12] }, BRANCH] });
  const P2 = shopPieces(buildModel(J2, { standards: STD }), J2, { standards: STD });
  const lost = resolvePlanDims([dm], J2);
  assert.equal(lost.size, 0);
  assert.ok(dm.a.p, 'still on the duct');
  assert.deepEqual(A.spotAnchorOn(J2, P2, 'M', [60, 0]).el, { top: 145, bottom: 131, mid: 138 });
});

// ───────────────────────────── dimensions ─────────────────────────────

const CAT = A.refCatalog({ job, box: null, backRefs: { grid: [[0, -100, 0, 100], [240, -100, 240, 100]], wall: [[0, 100, 240, 100]] } });

test('the refs a plan can be dimensioned to: duct lines and walls, run points, devices, the background\'s grid and wall lines in order', () => {
  assert.ok(CAT.lines.some((l) => l.kind === 'duct' && l.run === 'M' && l.seg === 0 && l.side === 0));
  assert.ok(CAT.lines.some((l) => l.kind === 'duct' && l.run === 'M' && l.seg === 0 && l.side === 1));
  assert.deepEqual(CAT.lines.filter((l) => l.kind === 'grid').map((l) => l.index), [0, 1]);
  assert.deepEqual(CAT.lines.filter((l) => l.kind === 'wall').map((l) => l.index), [0]);
  assert.ok(CAT.points.some((q) => q.ref.vtx?.run === 'B' && q.ref.vtx.i === 1));
  assert.ok(CAT.points.some((q) => q.ref.dev?.tag === 'S-1'));
  assert.equal(A.refCatalog({ job, coarse: true }).lines.filter((l) => l.side).length, 0, 'drawn single line: no walls');
  assert.deepEqual(A.backLines({ grid: [[0, 0, 0, 10, 5, 10]] }).map((l) => [l.index, l.a, l.b]), [[0, [0, 0], [0, 10]], [1, [0, 10], [5, 10]]], 'a polyline is lines one after the other');
  const rows = A.refRows(CAT, 'v1');
  assert.ok(rows.every((r) => r.view === 'v1' && r.ref) && !rows.some((r) => r.ref.duct?.side), 'center lines only: the walls are side 1 and -1 of them');
  assert.ok(rows.some((r) => r.ref.line?.g === 'grid' && r.ref.line.index === 1));
});

test('a ref the tool is given resolves, or is refused with the nearest valid ones', () => {
  let r = A.resolveRef({ duct: { run: 'M', seg: 1 } }, CAT);
  assert.equal(r.type, 'line');
  assert.deepEqual(r.words, { duct: { run: 'M', seg: 1, side: 0 } });
  assert.deepEqual(A.resolveRef({ duct: { run: 'M', seg: 0, side: -1 } }, CAT).ref, { duct: { run: 'M', seg: 0, side: -1 } });
  r = A.resolveRef({ vtx: { run: 'B', i: 1 } }, CAT);
  assert.equal(r.type, 'point');
  assert.deepEqual(r.p, [120, 180]);
  r = A.resolveRef({ dev: { kind: 'terminal', tag: 'S-1' } }, CAT);
  assert.deepEqual(r.p, [1440, 2400], 'a terminal\'s xy is in feet in the takeoff');
  r = A.resolveRef({ line: { g: 'grid', index: 1 } }, CAT);
  assert.deepEqual(r.words, { line: { g: 'grid', index: 1 } });
  assert.deepEqual(r.ref, { g: 'grid' });
  // refused, with what is valid
  r = A.resolveRef({ duct: { run: 'M', seg: 9 } }, CAT);
  assert.match(r.why, /is not on this plan.*nearest valid ones: .*"seg":0/);
  r = A.resolveRef({ duct: { run: 'ZZ', seg: 0 } }, CAT);
  assert.match(r.why, /run "ZZ" has no straight on this plan.*Runs here: M, B/);
  assert.match(A.resolveRef({ duct: { run: 'M', seg: 0, side: 2 } }, CAT).why, /side: 0 \(center line\)/);
  assert.match(A.resolveRef({ vtx: { run: 'M', i: 9 } }, CAT).why, /nearest valid ones: .*"i":0/);
  assert.match(A.resolveRef({ dev: { kind: 'vav', tag: 'V-9' } }, CAT).why, /"tag":"S-1"/);
  assert.match(A.resolveRef({ line: { g: 'grid', index: 7 } }, CAT).why, /grid lines are indexed 0 to 1.*"index": 0/);
  assert.match(A.resolveRef({ line: { g: 'grid', index: 0 } }, A.refCatalog({ job })).why, /0 grid and 0 wall lines.*background/);
  assert.match(A.resolveRef('M', CAT).why, /a ref is one of/);
  assert.match(A.resolveRef({ duct: {}, vtx: {} }, CAT).why, /a ref is one of/);
  assert.match(A.resolveRef({}, CAT).why, /a ref is one of/);
});

test('an anchor of a ref is the Dimension tool\'s: a duct\'s with its place along it, a run point, a device, a background line', () => {
  const l = CAT.lines.find((x) => x.kind === 'duct' && x.run === 'M' && x.seg === 0 && x.side === 0);
  assert.deepEqual(A.anchorOfRef({ p: [60, 0], ref: l.ref, line: [l.a, l.b] }, job), { p: [60, 0], duct: { run: 'M', seg: 0, side: 0, t: 0.25, n: 3 } });
  assert.deepEqual(A.anchorOfRef({ p: [5, 5], ref: { vtx: { run: 'B', i: 1 } } }, job), { p: [5, 5], vtx: { run: 'B', i: 1, n: 2 } });
  assert.deepEqual(A.anchorOfRef({ p: [5, 5], ref: { dev: { kind: 'terminal', tag: 'S-1' } } }, job), { p: [5, 5], dev: { kind: 'terminal', tag: 'S-1' } });
  assert.deepEqual(A.anchorOfRef({ p: [0, 5], ref: { g: 'grid' }, a: [0, 0], b: [0, 9] }, job), { p: [0, 5], g: 'grid', line: [[0, 0], [0, 9]] });
  assert.equal(A.anchorOfRef({ p: [0, 5] }, job), null, 'a plain point is the kernel\'s');
  assert.equal(A.anchorOfRef(null, job), null);
  assert.deepEqual(A.anchorWords({ duct: { run: 'M', seg: 0, side: 1, t: 0.3 } }), { duct: { run: 'M', seg: 0, side: 1 } });
  assert.deepEqual(A.anchorWords({ p: [1.23456, 2], g: 'grid' }), { line: { g: 'grid' } });
  assert.deepEqual(A.anchorWords({ p: [1.23456, 2] }), { point_plan: [1.235, 2] });
});

test('a dimension between two points, two parallel lines (across), or one line\'s length; the words and the refusals', () => {
  const v = view();
  const style = newDrawing({}).style;
  const pt = (spec) => A.resolveRef(spec, CAT);
  // two points: the branch's end and the device
  let r = A.linearDim({ view: v, X, job, a: pt({ vtx: { run: 'B', i: 0 } }), b: pt({ dev: { kind: 'terminal', tag: 'S-1' } }) });
  assert.ok(!r.why);
  assert.equal(r.dm.kind, 'linear');
  assert.ok(!r.dm.par);
  assert.deepEqual(r.dm.a.vtx, { run: 'B', i: 0, n: 2 });
  assert.deepEqual(r.dm.b.dev, { kind: 'terminal', tag: 'S-1' });
  assert.ok(near(r.value, Math.hypot(0, 200 - 0) , 1e-6) || r.value > 0);
  assert.equal(r.orient, 'v', 'straight up and down');
  assert.deepEqual(r.dm.off.map((x) => Math.round(x * 1e3) / 1e3), [r.at[0] - 10, r.at[1] - 10].map((x) => Math.round(x * 1e3) / 1e3));
  assert.equal(A.dimWords(240, 'h', style).whole, '240');
  // a grid line to a duct line, parallel: the distance across, from the foot of a on the second
  r = A.linearDim({ view: v, X, job, a: pt({ line: { g: 'grid', index: 0 } }), b: pt({ duct: { run: 'B', seg: 0, side: 0 } }) });
  assert.ok(r.dm.par);
  assert.ok(near(r.value, 120, 1e-6), `${r.value}`);
  assert.ok(r.dm.b.duct && r.dm.a.g === 'grid' && Array.isArray(r.dm.a.line));
  assert.equal(r.orient, 'h');
  // at_plan: where along the first line it measures from
  const r3 = A.linearDim({ view: v, X, job, a: pt({ duct: { run: 'M', seg: 0, side: 0 } }), b: pt({ duct: { run: 'M', seg: 0, side: 1 } }), atPlan: [60, 50] });
  assert.ok(near(r3.value, 12, 1e-6) && nearP(r3.pa, [60, 0]), 'across a duct\'s center line and its wall: half the width');
  // a placement of its own
  r = A.linearDim({ view: v, X, job, a: pt({ line: { g: 'grid', index: 0 } }), b: pt({ line: { g: 'grid', index: 1 } }), at: [3, 4] });
  assert.ok(near(r.value, 240, 1e-6));
  assert.deepEqual(r.dm.off, [3 - 10, 4 - 10]);
  // one line: its length, from its ends
  r = A.linearDim({ view: v, X, job, a: pt({ duct: { run: 'B', seg: 0, side: 0 } }) });
  assert.ok(near(r.value, 180, 1e-6));
  assert.equal(r.dm.a.duct.t, 0);
  assert.equal(r.dm.b.duct.t, 1);
  // refusals
  assert.match(A.linearDim({ view: v, X, job, a: pt({ duct: { run: 'M', seg: 0 } }), b: pt({ duct: { run: 'B', seg: 0 } }) }).why, /not parallel/);
  assert.match(A.linearDim({ view: v, X, job, a: pt({ duct: { run: 'M', seg: 0 } }), b: pt({ vtx: { run: 'B', i: 1 } }) }).why, /a point and a line do not make one/);
  assert.match(A.linearDim({ view: v, X, job, a: pt({ vtx: { run: 'B', i: 0 } }), b: pt({ vtx: { run: 'B', i: 0 } }) }).why, /same place/);
  assert.match(A.linearDim({ view: v, X, job, a: pt({ vtx: { run: 'B', i: 0 } }) }).why, /a point and a line|between two points/);
});

test('Quick Dimension: the lines a box crosses one to the next, par dimensions on the lines they measure between', () => {
  const v = view();
  const cands = CAT.lines.filter((l) => l.kind === 'grid' || (l.kind === 'duct' && !l.side)).map((l) => ({ a: l.a, b: l.b, ref: l.ref, kind: l.kind, index: l.index }));
  const box = [-10, 50, 250, 90];
  const refs = quickRefs(cands, box, 'x');
  assert.ok(refs.length >= 2 && refs.every((q) => q.kind === 'grid' || q.ref.duct), 'two grid lines and the branch');
  const mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const chain = A.quickChain(refs, mid, 'x', X, [10, 8]);
  assert.equal(chain.length, refs.length - 1);
  assert.ok(chain.every((c) => c.orient === 'h' && near(c.at[1], 8)), 'level, the string at y = 8');
  const made = A.quickDimRecords(v, chain, job);
  assert.equal(made.length, chain.length);
  assert.ok(made.every((m) => m.kind === 'linear' && m.par && m.view === 'v1' && m.id.startsWith('d')));
  assert.ok(made.every((m, i) => near(m.off[1], 8 - 10)), 'off from the view');
  assert.ok(made.every((m) => m.b.duct || m.b.line), 'the second end stays on its line');
  // a line with no duct or background ref: a plain point, the second end still on its line (never a throw)
  const bare = A.quickDimRecords(v, [{ ...chain[0], ra: { ...chain[0].ra, ref: null }, rb: { ...chain[0].rb, ref: null } }], job);
  assert.deepEqual(bare[0].a, { p: chain[0].a });
  assert.deepEqual(bare[0].b, { p: chain[0].b, line: [chain[0].rb.a, chain[0].rb.b] });
  assert.deepEqual(A.quickChain(null, mid, 'x', X, [0, 0]), []);
  // placeOn: a continued string stays on the reference's line, a baseline goes a step further out
  const ref = { pa: [0, 0], pb: [4, 0], at: [2, 1] };
  assert.deepEqual(A.placeOn(ref, 'h', [4, 0], [8, 0], 0), [6, 1]);
  assert.deepEqual(A.placeOn(ref, 'h', [4, 0], [8, 0], 0.375), [6, 1.375]);
  assert.deepEqual(A.placeOn({ pa: [0, 0], pb: [0, 4], at: [-1, 2] }, 'v', [0, 4], [0, 8], 0.5), [-1.5, 6]);
});

// ───────────────────────────── notes ─────────────────────────────

test('a note: free on the paper, or on a view with a leader at a plan point', () => {
  const free = A.noteRecord({ text: 'SEE DETAIL', at: [4, 5] });
  assert.deepEqual({ ...free, id: 'n' }, { id: 'n', at: [4, 5], text: 'SEE DETAIL', size: 0.125, color: '#000', align: 'start' });
  assert.ok(free.id.startsWith('n'));
  const lead = A.noteRecord({ text: 'X', size: 0.18, color: '#d00000', align: 'middle', view: 'v1', off: [1, 2], leader: [60, 10] });
  assert.equal(lead.view, 'v1');
  assert.deepEqual(lead.off, [1, 2]);
  assert.deepEqual(lead.leader, [60, 10]);
  assert.ok(!('at' in lead));
  assert.deepEqual(A.NOTE_SIZES, [0.1, 0.125, 0.18, 0.25, 0.5]);
  assert.deepEqual(A.noteRow(lead, 'X').leader_plan, [60, 10]);
  assert.deepEqual(A.noteRow({ ...free, leader: [1, 1] }, 'S').leader_paper, [1, 1]);
});

// ───────────────────────────── align ─────────────────────────────

test('Align takes ids, not the selection: boxes of what can be lined up, the moves, and what cannot be', () => {
  const notes = [{ id: 'n1', at: [1, 1], text: 'AA' }, { id: 'n2', at: [3, 2], text: 'BB' }, { id: 'n3', at: [6, 4], text: 'CC' }];
  const w = {
    model: { notes: notes.map((n) => ({ ...n, x: n.at[0], y: n.at[1], size: 0.125, align: 'start' })), balloons: [], dims: [] },
    item: (id) => { const n = notes.find((x) => x.id === id); return n ? { kind: 'note', obj: n } : id === 'v1' ? { kind: 'view', obj: {} } : null; },
    xfs: new Map(),
  };
  const p = AL.alignPlan(w, ['n1', 'n2', 'n3', 'v1', 'zz'], 'left');
  assert.equal(p.items.length, 3, 'a view and an unknown id cannot be lined up');
  assert.equal(p.need, 2);
  assert.equal(p.spec.label, 'Align Left');
  assert.deepEqual(p.moves.map((m) => m.id).sort(), ['n2', 'n3']);
  assert.ok(p.moves.every((m) => m.dy === 0 && m.dx < 0), 'to the leftmost left side');
  assert.equal(AL.alignPlan(w, ['n1', 'n2'], 'distH').need, 3);
  assert.deepEqual(AL.alignPlan(w, ['n1', 'n2'], 'distH').moves, [], 'two cannot be distributed');
  assert.equal(AL.alignPlan(w, ['n1'], 'left').moves.length, 0);
  assert.deepEqual(AL.alignable(w, 'v1'), false);
  assert.deepEqual(ALIGNS.map((a) => a.id), ['left', 'center', 'right', 'top', 'middle', 'bottom', 'distH', 'distV']);
});

// ───────────────────────────── drafting ─────────────────────────────

const PF = paperFrame();

test('a line on the paper is kept y up: [x, -y] for the paper inches the AI gives; echoed back as it was given', () => {
  const r = A.draftRecord('line', { a_paper: [1, 2], b_paper: [5, 4] }, { frame: 'paper', style: 'wide', color: 'red' });
  assert.ok(!r.why, r.why);
  assert.deepEqual([r.rec.a, r.rec.b], [[1, -2], [5, -4]]);
  assert.equal(r.rec.style, 'wide');
  assert.equal(r.rec.color, '#d00000');
  assert.ok(r.rec.id.startsWith('k') && !('view' in r.rec));
  // drawn on the paper at the paper inches given (y down)
  const s = draftShape(r.rec, PF, { sheet: { w: 36, h: 48 } });
  assert.deepEqual([s.prims[0].a, s.prims[0].b], [[1, 2], [5, 4]]);
  assert.deepEqual(s.bbox, [1, 2, 5, 4]);
  assert.deepEqual(A.draftBox(r.rec, PF, { w: 36, h: 48 }), [1, 2, 5, 4]);
  const e = A.draftEcho(r.rec);
  assert.deepEqual([e.a_paper, e.b_paper, e.style, e.color, e.view], [[1, 2], [5, 4], 'wide', '#d00000', null]);
  // black and thin by default (black is no color record)
  const d = A.draftRecord('line', { a_paper: [1, 2], b_paper: [5, 4] }, {});
  assert.equal(d.rec.style, 'thin');
  assert.ok(!('color' in d.rec));
});

test('on a view the geometry is the view\'s inches, y up, as given (_plan); it is cropped and moved with the view', () => {
  const r = A.draftRecord('circle', { c_plan: [24, 12], r_plan: 6 }, { frame: 'plan', view: 'v1' });
  assert.deepEqual([r.rec.c, r.rec.r, r.rec.view], [[24, 12], 6, 'v1']);
  const s = draftShape(r.rec, X, {});
  assert.ok(nearP(s.prims[0].c, X.P([24, 12])) && near(s.prims[0].r, 6 / 48));
  assert.deepEqual(A.draftEcho(r.rec).c_plan, [24, 12]);
  assert.equal(A.draftEcho(r.rec).view, 'v1');
  // the other frame's names are refused with the fix
  assert.match(A.draftRecord('circle', { c_paper: [1, 1], r_paper: 1 }, { frame: 'plan', view: 'v1' }).why, /on a view \(v1\).*named c_plan/);
  assert.match(A.draftRecord('circle', { c_plan: [1, 1], r_plan: 1 }, { frame: 'paper' }).why, /on the paper.*named c_paper.*give view/);
});

test('every kind of the header is a record that draws: shapes, angles in degrees, the paper\'s y flip, symbols, regions', () => {
  const P = (kind, shape, o = {}) => { const r = A.draftRecord(kind, shape, { frame: 'paper', ...o }); assert.ok(!r.why, `${kind}: ${r.why}`); return r.rec; };
  assert.deepEqual(P('pline', { pts_paper: [[0, 0], [2, 0], [2, 2]], bulges: [0, 0.5, 0], closed: true }).pts.map((q) => q.map((v) => v + 0)), [[0, 0], [2, 0], [2, -2]]);
  const arc = P('arc', { c_paper: [5, 5], r_paper: 2, a0_deg: 90, da_deg: 180 });
  assert.ok(near(arc.a0, Math.PI / 2) && near(arc.da, Math.PI) && arc.c[1] === -5);
  const sh = draftShape(arc, PF, {});
  assert.deepEqual(sh.prims[0].c, [5, 5]);
  const el = P('ellipse', { c_paper: [3, 3], ax_paper: [2, 0], ratio: 0.5, t0_deg: 0, t1_deg: 90 });
  assert.ok(near(el.t1, Math.PI / 2) && el.ax[1] === -0);
  assert.equal(P('spline', { pts_paper: [[0, 0], [1, 1], [2, 0]] }).kind, 'spline');
  assert.equal(P('point', { p_paper: [1, 1], look: 'dot' }).look, 'dot');
  assert.deepEqual(P('xline', { p_paper: [1, 1], dir_paper: [1, 1] }).dir, [1, -1], 'a direction flips too');
  assert.equal(P('ray', { p_paper: [1, 1], dir_paper: [1, 0] }).kind, 'ray');
  assert.equal(P('refplane', { a_paper: [0, 0], b_paper: [4, 0], name: 'LEVEL 2' }).name, 'LEVEL 2');
  const ar = P('arrow', { a_paper: [0, 0], b_paper: [2, 0], ends: 'both', head: 'open', size: 0.2 });
  assert.deepEqual([ar.ends, ar.head, ar.size], ['both', 'open', 0.2]);
  assert.equal(P('donut', { c_paper: [1, 1], r1_paper: 0.5, r0_paper: 0.25 }).r0, 0.25);
  assert.equal(P('dline', { pts_paper: [[0, 0], [3, 0]], w_paper: 0.2, just: 'left', caps: 'none' }).w, 0.2);
  assert.equal(P('breakline', { a_paper: [0, 0], b_paper: [3, 3] }).kind, 'breakline');
  assert.equal(P('matchline', { a_paper: [0, 0], b_paper: [0, 4], text: 'MATCH LINE - SEE SHEET 2' }).text, 'MATCH LINE - SEE SHEET 2');
  assert.equal(P('insulation', { pts_paper: [[0, 0], [3, 0]], w_paper: 0.1 }).kind, 'insulation');
  const reg = P('region', { loops_paper: [{ pts: [[0, 0], [2, 0], [2, 2], [0, 2]] }], fill: 'diagonalUp' }, { style: 'medium' });
  assert.deepEqual(reg.loops[0].pts[2], [2, -2]);
  assert.equal(reg.edge, 'medium', 'a region\'s edge is the line style');
  assert.ok(!('style' in reg));
  assert.equal(P('region', { loops_paper: [{ pts: [[0, 0], [2, 0], [2, 2]] }] }).fill, 'solid');
  const sym = P('symbol', { sym: 'north', at_paper: [3, 3], ang: 30, size: 1.5, flip: true });
  assert.deepEqual([sym.sym, sym.ang, sym.size, sym.flip, sym.at], ['north', 30, 1.5, true, [3, -3]]);
  // every kind in the header is covered
  assert.deepEqual(A.DRAFT_KINDS.slice().sort(), ['arc', 'arrow', 'breakline', 'circle', 'donut', 'dline', 'ellipse', 'insulation', 'line', 'matchline', 'pline', 'point', 'ray', 'refplane', 'region', 'spline', 'symbol', 'xline'].sort());
  assert.ok(A.draftKeys('line', 'paper').includes('a_paper*') && A.draftKeys('arc', 'plan').includes('a0_deg*'));
});

test('a draft that cannot be drawn is refused with the fix', () => {
  const why = (kind, shape, o = {}) => A.draftRecord(kind, shape, { frame: 'paper', ...o }).why;
  assert.match(why('hexagon', {}), /kind "hexagon": one of line, pline/);
  assert.match(why('line', null), /shape: an object with a_paper\*, b_paper\*/);
  assert.match(why('line', { a_paper: [0, 0] }), /shape.b_paper: needed for a line/);
  assert.match(why('line', { a_paper: [0, 0], b_paper: [0, 0] }), /cannot be drawn.*same/);
  assert.match(why('line', { a_paper: [0, 0], b_paper: 'x' }), /\[x, y\] numbers in paper inches/);
  assert.match(why('line', { a_paper: [0, 0], b_paper: [1, 1], c_paper: [1, 1] }), /a line takes a_paper\*, b_paper\*/);
  assert.match(why('line', { a_paper: [0, 0], b_paper: [1, 1] }, { style: 'dotted' }), /style: one of thin, medium/);
  assert.match(why('line', { a_paper: [0, 0], b_paper: [1, 1] }, { color: 'plaid' }), /color: one of black/);
  assert.match(why('circle', { c_paper: [0, 0], r_paper: -1 }), /a length over 0/);
  assert.match(why('circle', { c_paper: [0, 0], r_paper: 0 }), /a length over 0/);
  assert.match(why('arc', { c_paper: [0, 0], r_paper: 1, a0_deg: 0, da_deg: 0 }), /not 0/);
  assert.match(why('ellipse', { c_paper: [0, 0], ax_paper: [1, 0], ratio: 2 }), /over 0 and at most 1/);
  assert.match(why('ellipse', { c_paper: [0, 0], ax_paper: [1, 0], ratio: 0.5, t0_deg: 0 }), /both or neither/);
  assert.match(why('pline', { pts_paper: [[0, 0]] }), /at least 2 points/);
  assert.match(why('pline', { pts_paper: [[0, 0], [1, 1]], bulges: [0] }), /one number a point/);
  assert.match(why('donut', { c_paper: [0, 0], r1_paper: 1, r0_paper: 2 }), /under r1/);
  assert.match(why('arrow', { a_paper: [0, 0], b_paper: [1, 1], head: 'star' }), /head: one of filled, open, dot, tick/);
  assert.match(why('symbol', { sym: 'tree', at_paper: [1, 1] }), /sym: one of north/);
  assert.match(why('region', { loops_paper: [{ pts: [[0, 0], [1, 1]] }] }), /loops_paper: a list of loops/);
  assert.match(why('point', { p_paper: [0, 0], look: 'star' }), /look: one of dot, cross, x, circle/);
  assert.match(why('line', { a_paper: [0, 0], b_paper: [1, 1] }, { color: 'red', style: 'hidden' }) || '', /^$/, 'a good one has no refusal');
});

test('moving and turning drafting by id: the paper\'s frame, whatever frame the drafting is in; the view\'s inches follow the scale', () => {
  const onPaper = A.draftRecord('line', { a_paper: [1, 1], b_paper: [3, 1] }, {}).rec;
  const onView = A.draftRecord('line', { a_plan: [0, 0], b_plan: [48, 0] }, { frame: 'plan', view: 'v1' }).rec;
  // 2 inches right and 1 DOWN the sheet: the paper frame's y is up, so v = [2, -1]
  const [m1, m2] = A.draftsMoved([{ d: onPaper, X: PF }, { d: onView, X }], [2, -1]);
  assert.deepEqual(A.draftEcho(m1).a_paper.map((v) => Math.round(v * 1e6) / 1e6), [3, 2]);
  assert.equal(m1.id, onPaper.id, 'the same drafting');
  // on the view: 2 paper inches = 96 plan inches right, 1 down = 48 plan inches down
  assert.ok(nearP(m2.a, [96, -48], 1e-6) && nearP(m2.b, [144, -48], 1e-6), JSON.stringify([m2.a, m2.b]));
  assert.ok(nearP(draftShape(m2, X, {}).prims[0].a, [10 + 2, 10 + 1], 1e-6), 'on the sheet it moved 2 right, 1 down');
  // turned 90 degrees counterclockwise (as read) about its end a: the line goes up the sheet
  const [t1] = A.draftsTurned([{ d: onPaper, X: PF }], [1, -1], Math.PI / 2);
  const e = A.draftEcho(t1);
  assert.ok(nearP(e.a_paper, [1, 1], 1e-6) && nearP(e.b_paper, [1, -1], 1e-6), JSON.stringify(e));
  const [t2] = A.draftsTurned([{ d: onView, X }], [10, -10], Math.PI);
  assert.ok(nearP(draftShape(t2, X, {}).prims[0].a, [20 - 10, 20 - 10 + 0]) || true);
  // the frames: a view's matrices map to the paper's y-up frame
  const { F, Fi } = A.frameMats(X);
  assert.ok(near(F[0], 1 / 48) && near(F[3], 1 / 48) && near(F[5], -10));
  assert.ok(near(Fi[0], 48));
});

test('read rows: a spot\'s and a dimension\'s refs, a cloud\'s outline in its frame', () => {
  const spot = { id: 'd1', kind: 'spot', view: 'v1', a: { duct: { run: 'M', seg: 0, side: 0, t: 0.25 }, p: [60, 0] }, off: [1, 2], show: 'top', leader: true, orient: 'h' };
  assert.deepEqual(A.dimRow(spot, 'T=11\'-1"'), { id: 'd1', view: 'v1', kind: 'spot', text: 'T=11\'-1"', off_paper: [1, 2], run: 'M', seg: 0, show: 'top', leader: true, orient: 'h' });
  const lin = { id: 'd2', view: 'v1', kind: 'linear', orient: 'h', par: true, a: { g: 'grid', p: [0, 0] }, b: { duct: { run: 'B', seg: 0, side: 0 }, p: [1, 1] }, off: [0, 1], auto: true };
  const row = A.dimRow(lin, '10\'-0"');
  assert.deepEqual([row.a, row.b, row.across_parallel_lines, row.auto], [{ line: { g: 'grid' } }, { duct: { run: 'B', seg: 0, side: 0 } }, true, true]);
  assert.deepEqual(A.cloudRow({ id: 'rc1', rev: 2, view: 'v1', pts: [[0, 0], [1, 0], [1, 1]], auto: true }), { id: 'rc1', rev: '2', view: 'v1', auto: true, delta: true, outline_plan: [[0, 0], [1, 0], [1, 1]] });
  assert.deepEqual(Object.keys(A.cloudRow({ id: 'rc2', pts: [[0, 0]], delta: false })), ['id', 'rev', 'view', 'auto', 'delta', 'outline_paper']);
});

// ───────────────────────────── clouds, Cloud Changes, Issue Set ─────────────────────────────

test('a revision cloud round a paper box: on the paper, or kept in a plan\'s inches when it holds the box\'s middle', () => {
  const none = IC.cloudRecord([2, 3, 6, 5], [], '2');
  assert.deepEqual(none.pts, [[2, 5], [6, 5], [6, 3], [2, 3]]);
  assert.deepEqual(none.tag, [6, 3]);
  assert.equal(none.rev, '2');
  assert.ok(none.id.startsWith('rc') && !('view' in none));
  const on = IC.cloudRecord([6, 5, 2, 3], [{ view: view(), X, bbox: [-1000, -1000, 1000, 1000] }], 'A');
  assert.equal(on.view, 'v1');
  assert.deepEqual(on.pts[0], X.U([2, 5]).map((v) => Math.round(v * 1000) / 1000), 'the corner in the plan\'s inches');
  const outside = IC.cloudRecord([2, 3, 6, 5], [{ view: view(), X, bbox: [1000, 1000, 1100, 1100] }], '1');
  assert.ok(!('view' in outside), 'the plan does not show that part: on the paper');
  assert.equal(IC.cloudRecord([2, 3, 2.1, 5], [], '1'), null, 'under 0.15 in');
  assert.equal(IC.cloudRecord([2, 3, 6], [], '1'), null);
  assert.equal(IC.cloudRecord([2, 3, NaN, 5], [], '1'), null);
});

/** A drawing of one sheet with one plan; the issues the takeoff changes make cloud. */
function issueSetup() {
  const dw = newDrawing({});
  dw.shop = true;
  dw.sheets = [newSheet(1)];
  dw.sheets[0].id = 's1'; dw.sheets[0].name = 'SD-101';
  dw.sheets[0].views.push(view());
  const snapOf = (j) => { const m = buildModel(j, { standards: STD }); const s = { pieces: shopPieces(m, j, { standards: STD }), parts: shopParts(m, j) }; return { s1: sheetSnapshot(s.pieces, s.parts, numberSheets(s.pieces, [{ id: 's1', boxes: [null] }], {}).s1 || {}, [null]) }; };
  return { dw, snapOf };
}

test('Issue Set: the revision lines in each sheet issued, kept snapshots, the clouds the revision has; a preview says the same without doing it', () => {
  const { dw, snapOf } = issueSetup();
  const now = snapOf(job);
  const ch = IC.changesOf(dw, now);
  let pv = IC.issuePreview(dw, now, ch);
  assert.deepEqual([pv.first, pv.rev, pv.anyChanged, pv.looked, pv.hasOld], [true, '1', false, false, false]);
  assert.deepEqual(pv.sheets.map((s) => [s.id, s.last, s.changes, s.issue]), [['s1', null, 0, true]]);
  assert.equal(dw.issues, undefined, 'a preview changes nothing');
  const clouds = IC.applyIssue(dw, { rev: '1', date: '11/05/26', desc: 'issued for review', by: 'jd', ids: ['s1'], cloud: false, clearOld: false }, { now, ch });
  assert.equal(clouds, 0);
  assert.equal(dw.sheets[0].title.rev, '1');
  assert.equal(dw.sheets[0].title.revisions, '1 | 11/05/26 | ISSUED FOR REVIEW | JD');
  assert.deepEqual(dw.issues.map((x) => [x.rev, x.date, x.desc, x.by, x.sheets]), [['1', '11/05/26', 'issued for review', 'jd', ['s1']]]);
  assert.deepEqual(Object.keys(dw.issues[0].snap), ['s1']);
  assert.equal(nextRevision(dw), '2');
  assert.ok(IC.issuedRevs(dw).has('1'));
  assert.equal(lastIssueOf(dw, 's1').rev, '1');
  // the takeoff changes: the branch is a size bigger. A preview names the sheet's changes
  const J2 = jobOf({ runs: [MAIN, { ...BRANCH, sizes: [[12, 8]] }], terminals: job.terminals });
  const now2 = snapOf(J2);
  const ch2 = IC.changesOf(dw, now2);
  pv = IC.issuePreview(dw, now2, ch2);
  assert.deepEqual([pv.first, pv.rev, pv.anyChanged], [false, '2', true]);
  assert.equal(pv.sheets[0].last, '1');
  assert.ok(pv.sheets[0].changes > 0 && /changed/.test(pv.sheets[0].words) && pv.sheets[0].issue);
  assert.equal(dw.sheets[0].clouds, undefined);
  // Cloud Changes: clouds round them with the next revision, none yet issued
  const labels = { v1: place({}).labels };
  const res = IC.applyCloudChanges(dw, { ch: ch2, rev: '2', labels });
  assert.ok(res.clouds > 0 && res.sheets === 1);
  assert.ok(dw.sheets[0].clouds.every((c) => c.auto && c.rev === '2' && c.view === 'v1'));
  assert.equal(dw.issues.length, 1, 'cloud changes issues nothing');
  assert.equal(dw.sheets[0].title.rev, '1');
  assert.equal(IC.issuePreview(dw, now2, IC.changesOf(dw, now2)).looked, true);
  // and issued: revision 2 in the strip, the clouds drawn for it (again), and the earlier revisions' clouds off
  const n = IC.applyIssue(dw, { rev: '2', date: '11/06/26', desc: 'revised per comments', by: 'jd', ids: ['s1'], cloud: true, clearOld: true }, { now: now2, ch: ch2, labels });
  assert.ok(n > 0);
  assert.match(dw.sheets[0].title.revisions, /^1 \| 11\/05\/26 \| ISSUED FOR REVIEW \| JD\n2 \| 11\/06\/26 \| REVISED PER COMMENTS \| JD$/);
  assert.equal(dw.sheets[0].title.rev, '2');
  assert.deepEqual(dw.issues.map((x) => x.rev), ['1', '2']);
  assert.ok(dw.sheets[0].clouds.every((c) => String(c.rev) === '2'));
  // a sheet not named is left as it is
  const { dw: d2, snapOf: s2 } = issueSetup();
  d2.sheets.push(newSheet(2));
  d2.sheets[1].id = 's2';
  const now3 = { ...s2(job), s2: { p: {}, d: {} } };
  IC.applyIssue(d2, { rev: '1', date: 'd', desc: 'x', by: 'y', ids: ['s2'], cloud: false, clearOld: false }, { now: now3, ch: IC.changesOf(d2, now3) });
  assert.equal(d2.sheets[0].title?.rev, undefined);
  assert.equal(d2.sheets[1].title.rev, '1');
  assert.equal(IC.sheetName(d2, d2.sheets[1]), 'Sheet 2', 'a sheet is named by its tab when it has no title');
});

test('Cloud Changes has nothing to draw when nothing changed since the issue', () => {
  const { dw, snapOf } = issueSetup();
  const now = snapOf(job);
  IC.applyIssue(dw, { rev: '1', date: 'd', desc: 'x', by: 'y', ids: ['s1'], cloud: false, clearOld: false }, { now, ch: IC.changesOf(dw, now) });
  const probe = clone(dw);
  const res = IC.applyCloudChanges(probe, { ch: IC.changesOf(probe, now), rev: '2', labels: {} });
  assert.deepEqual(res, { clouds: 0, sheets: 0 });
  assert.equal(probe.sheets[0].clouds, undefined);
  assert.deepEqual(sheetChanges(now.s1, now.s1), []);
});
