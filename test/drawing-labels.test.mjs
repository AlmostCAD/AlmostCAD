// A shop drawing's duct labels (0.65.0): straight duct cut the same way everywhere (cuts.js: the plan's joints, the
// lengths written in the duct, AlmostCAM's pieces), the shop's pieces in air-flow order with their numbers restarting
// on each sheet and kept through edits (shoppieces.js), the labels placed clear of the duct and of each other with what
// a person moved, turned, retyped or hid kept (ductlabels.js), the same numbers sent to AlmostCAM (jductcam.js), and the
// labels on the paper, in the SVG and in the DXF. Made-up takeoffs (feet in, inches out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { cutLengths, jointLength, modelPieceIds } from '../src/takeoff/cuts.js';
import { jductcamFromJob } from '../src/takeoff/jductcam.js';
import { planItems } from '../src/drawings/ductplan.js';
import { shopPieces, shopParts, numberSheets, sizeWords, heightWords, inchWords, keepShopNumbers, camNumbers, drawingNumbers } from '../src/drawings/shoppieces.js';
import { placeLabels, LABEL_STYLE, labelText } from '../src/drawings/ductlabels.js';
import { buildSheet } from '../src/drawings/model.js';
import { renderSheetSVG } from '../src/drawings/render.js';
import { sheetToDXF } from '../src/drawings/dxf.js';
import { templateFromDrawing, applyTemplate } from '../src/drawings/drawtemplate.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });

// a 24x14 main running east at 10'-6" (centre), then 18x10 flat on top, then 18x10 offset 6" down; two branches off it
const MAIN = { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [40, 0], [60, 0]], sizes: [[24, 14], [18, 10], [18, 10]], zs: [10.5, 128 / 12, 122 / 12], start: { k: 'cap' }, end: { k: 'cap' } };
const B = { id: 'B', sys: 'SA', pts: [[10, 0], [10, 15]], sizes: [[10, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } };
const C = { id: 'C', sys: 'SA', pts: [[5, 0], [5, -12]], sizes: [[10, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } };
// (runs listed out of order: the numbers follow the air, not the list)
const JOB = () => jobOf({ runs: [B, MAIN, C] });
const piecesOf = (job) => shopPieces(buildModel(job, { standards: STD }), job, { standards: STD });

test('straight duct is cut in full joints, a short remainder sharing the last one (as AlmostCAM cuts it)', () => {
  assert.deepEqual(cutLengths(180, 60), [60, 60, 60]);
  assert.deepEqual(cutLengths(144, 60), [60, 60, 24]);
  assert.deepEqual(cutLengths(125, 60), [60, 32.5, 32.5]);
  assert.deepEqual(cutLengths(130, 60, 12), [60, 35, 35]);
  assert.deepEqual(cutLengths(65, 60), [32.5, 32.5]);
  assert.deepEqual(cutLengths(50, 60), [50]);
  assert.deepEqual(cutLengths(8, 60), [8]);
  assert.deepEqual(cutLengths(0, 60), []);
  // the takeoff's own joint, else the shop's, else the job's
  assert.equal(jointLength({ jointIn: 56, jointFromTakeoff: true }, { jointIn: { value: 59 } }), 56);
  assert.equal(jointLength({ jointIn: 56 }, { jointIn: { value: 59 } }), 59);
  assert.equal(jointLength({ jointIn: 56 }, {}), 56);
  assert.equal(jointLength({}, {}), 60);
});

test('the plan draws its joints where the pieces are cut', () => {
  // 10'-5" of duct between two caps: 60" then two of 32 1/2"
  const job = jobOf({ runs: [{ id: 'S', sys: 'SA', pts: [[0, 0], [125 / 12, 0]], sizes: [[12, 10]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } }] });
  const joints = planItems(buildModel(job, { standards: STD })).filter((it) => it.kind === 'joint').map((it) => Math.round(it.lines[0].pts[0] * 10) / 10);
  assert.deepEqual(joints.sort((a, b) => a - b), [60, 92.5]);
  const P = piecesOf(job).filter((p) => p.kind === 'straight');
  assert.deepEqual(P.map((p) => p.len), [60, 32.5, 32.5]);
});

test('a piece keeps its id when the takeoff changes elsewhere', () => {
  const a = buildModel(JOB(), { standards: STD });
  const b = buildModel(jobOf({ runs: [B, MAIN, C, { id: 'D', sys: 'SA', pts: [[30, 0], [30, 10]], sizes: [[8, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } }] }), { standards: STD });
  const ida = modelPieceIds(a), idb = new Set(modelPieceIds(b));
  const mine = ida.filter((id, i) => a.pieces[i].run === 'B' || a.pieces[i].run === 'C');
  assert.ok(mine.length >= 3);
  for (const id of mine) assert.ok(idb.has(id), `${id} kept`);
  assert.equal(new Set(ida).size, ida.length, 'every id once');
});

test('the shop\'s pieces: cuts with their lengths, fittings with their words, in air-flow order', () => {
  const P = piecesOf(JOB());
  // every piece the shop makes; a straight's cuts add up to it
  assert.ok(P.every((p) => p.fab));
  const st = P.filter((p) => p.kind === 'straight');
  assert.ok(st.every((p) => p.len > 0 && p.len <= 60));
  // the transition: flat on top; the offset: 6" down; the caps: HEAD
  const tr = P.find((p) => p.kind === 'transition');
  assert.equal(tr.vword, 'FT');
  assert.deepEqual([sizeWords(tr.size), sizeWords(tr.sizeB)], ['24x14', '18x10']);
  const of = P.find((p) => p.kind === 'offset');
  assert.equal(of.vword, 'TD6');
  assert.ok(P.filter((p) => p.kind === 'cap').every((p) => p.word === 'HEAD'));
  assert.ok(P.filter((p) => p.kind === 'collar').every((p) => p.word === 'TAP'));
  // heights above the floor: 24x14 at 10'-6" is T=11'-1", B=9'-11"
  const first = st.find((p) => p.run === 'M');
  assert.deepEqual([heightWords(first.top), heightWords(first.bottom)], [`11'-1"`, `9'-11"`]);
  // the main, all of it, then its branches in the order they leave it (C at 5', B at 10')
  const runs = [];
  for (const p of P) if (runs[runs.length - 1] !== p.run) runs.push(p.run);
  assert.deepEqual(runs, ['M', 'C', 'B']);
  // along the main from its start
  const mainSt = st.filter((p) => p.run === 'M');
  for (let i = 1; i < mainSt.length; i++) assert.ok(mainSt[i].at[0] > mainSt[i - 1].at[0]);
  assert.equal(sizeWords({ shape: 'round', w: 10 }), '10ø');
  assert.equal(sizeWords({ shape: 'oval', w: 30, d: 12 }), '30x12ø');
  assert.equal(inchWords(32.5), '32 1/2"');
});

test('a radius elbow says its throat radius (4"R) inside its turn, as AlmostCAM is sent it; a mitered one says none', () => {
  const run = (style) => ({ id: 'E', sys: 'SA', pts: [[0, 0], [20, 0], [20, 15]], sizes: [[12, 10]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' }, ...(style ? { dtype: style } : {}) });
  const job = jobOf({ runs: [run()] });
  const model = buildModel(job, { standards: STD });
  const el = model.pieces.find((p) => p.kind === 'elbow');
  const P = shopPieces(model, job, { standards: STD });
  const ep = P.find((p) => p.kind === 'elbow');
  const throat = Math.round((el.R - 6) * 8) / 8;
  assert.ok(throat > 1);
  assert.equal(ep.vword, `${inchWords(throat)}R`);
  // AlmostCAM is sent the same throat
  const cam = jductcamFromJob(job, { standards: STD }).items.find((it) => it.type === 'radius_elbow');
  assert.equal(cam.fit_params.throat, throat);
  // on the plan: off the duct, on the inside of the turn (nearer the arc's centre than the elbow's middle is)
  const items = planItems(model);
  const feet = items.flatMap((it) => it.feet);
  const { labels, crowded } = placeLabels({ pieces: P, parts: [], numbers: numberSheets(P, [{ id: 's', boxes: [null] }], {}).s, box: [-120, -120, 360, 300], sc: 1 / 48, feet });
  assert.equal(crowded, 0);
  const w = labels.find((L) => L.kind === 'word' && L.lines[0] === ep.vword);
  assert.ok(w && !feet.some((f) => insidePoly(f, w.c)), 'placed off the duct');
  const c = [el.center[0], el.center[1]];
  assert.ok(Math.hypot(w.c[0] - c[0], w.c[1] - c[1]) < Math.hypot(ep.at[0] - c[0], ep.at[1] - c[1]) + 1e-9 || w.leader, 'inside the turn');
  // a mitered elbow (square throat): no radius to say
  const jm = jobOf({ runs: [run('mitered')] });
  assert.ok(!shopPieces(buildModel(jm, { standards: STD }), jm, { standards: STD }).some((p) => p.kind === 'elbow' && p.vword));
});

test('a header fed by a branch goes on from the branch, and drops left open on it are its branches', () => {
  // a 16x12 main; a 12x8 branch off it running into a 12x12 header's side (its end a tap on the header); two 8" drops
  // starting open on the header's ends (the takeoff did not tie them); listed drops first, the main last
  const M = { id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[16, 12]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } };
  const BR = { id: 'BR', sys: 'SA', pts: [[20, 0], [20, 12]], sizes: [[12, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'tap', on: 'HD' } };
  const HD = { id: 'HD', sys: 'SA', pts: [[14, 12.5], [26, 12.5]], sizes: [[12, 12]], zs: [10.5], start: { k: 'open' }, end: { k: 'open' } };
  const D1 = { id: 'D1', sys: 'SA', pts: [[14, 13], [14, 18]], sizes: [[8]], zs: [10.5], start: { k: 'open' }, end: { k: 'cap' } };
  const D2 = { id: 'D2', sys: 'SA', pts: [[26, 13], [26, 18]], sizes: [[8]], zs: [10.5], start: { k: 'open' }, end: { k: 'cap' } };
  // a return line beside a drop's start: another system, never its branch
  const RA = { id: 'RA', sys: 'RA', pts: [[14, 13], [0, 13]], sizes: [[10, 10]], zs: [10.5], start: { k: 'open' }, end: { k: 'cap' } };
  const P = piecesOf(jobOf({ runs: [D2, D1, RA, HD, BR, M] }));
  const runs = [];
  for (const p of P) if (runs[runs.length - 1] !== p.run) runs.push(p.run);
  // the main, the branch, the header from its start, the drop at its start, the drop at its end; the return on its own,
  // after the supply (the takeoff's reading order)
  assert.deepEqual(runs, ['M', 'BR', 'HD', 'D1', 'D2', 'RA']);
  // numbered so on one sheet
  const nos = numberSheets(P, [{ id: 's', boxes: [null] }], {}).s;
  const top = (run) => Math.max(...P.filter((p) => p.run === run && nos[p.id] != null).map((p) => nos[p.id]));
  const low = (run) => Math.min(...P.filter((p) => p.run === run && nos[p.id] != null).map((p) => nos[p.id]));
  assert.ok(top('BR') < low('HD') && top('HD') < low('D1') && top('D1') < low('D2'));
});

test('numbers restart at 1 on each sheet, stay with their pieces, and a new piece takes the next', () => {
  const P = piecesOf(JOB());
  const all = numberSheets(P, [{ id: 's1', boxes: [null] }], {}).s1;
  assert.deepEqual(Object.values(all).sort((a, b) => a - b), P.map((_, i) => i + 1));
  assert.equal(all[P[0].id], 1);
  // two sheets split at x = 30': each from 1
  const two = numberSheets(P, [{ id: 'a', boxes: [[-999, -999, 360, 999]] }, { id: 'b', boxes: [[360, -999, 999, 999]] }], {});
  assert.equal(Math.min(...Object.values(two.a)), 1);
  assert.equal(Math.min(...Object.values(two.b)), 1);
  assert.equal(Object.keys(two.a).length + Object.keys(two.b).length, P.length);
  // kept: numbers stored stay; a piece new to the sheet takes the next after its highest
  const stored = { s1: { ...all } };
  const job2 = jobOf({ runs: [B, MAIN, C, { id: 'D', sys: 'SA', pts: [[30, 0], [30, 10]], sizes: [[8, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } }] });
  const P2 = piecesOf(job2);
  const again = numberSheets(P2, [{ id: 's1', boxes: [null] }], stored).s1;
  for (const [id, n] of Object.entries(all)) if (again[id] != null) assert.equal(again[id], n, `${id} kept ${n}`);
  const fresh = P2.filter((p) => all[p.id] == null);
  assert.ok(fresh.length >= 2);
  assert.deepEqual(fresh.map((p) => again[p.id]), fresh.map((_, i) => P.length + 1 + i));
});

/** Do two labels' boxes (turned) overlap? */
function boxesOverlap(a, b) {
  const corners = (L) => {
    const t = (L.ang * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [L.c[0] + (x * L.w / 2) * c - (y * L.h / 2) * s, L.c[1] + (x * L.w / 2) * s + (y * L.h / 2) * c]);
  };
  const A = corners(a), Bc = corners(b);
  for (const P of [A, Bc]) {
    for (let i = 0; i < 4; i++) {
      const e = [P[(i + 1) % 4][0] - P[i][0], P[(i + 1) % 4][1] - P[i][1]], n = [-e[1], e[0]];
      const pa = A.map((p) => p[0] * n[0] + p[1] * n[1]), pb = Bc.map((p) => p[0] * n[0] + p[1] * n[1]);
      if (Math.max(...pa) <= Math.min(...pb) + 1e-6 || Math.max(...pb) <= Math.min(...pa) + 1e-6) return false;
    }
  }
  return true;
}
const insidePoly = (poly, p) => {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    if ((b[1] > p[1]) !== (a[1] > p[1]) && p[0] < ((a[0] - b[0]) * (p[1] - b[1])) / (a[1] - b[1]) + b[0]) r = !r;
  }
  return r;
};

function labelsOf(job, o = {}) {
  const model = buildModel(job, { standards: STD });
  const items = planItems(model);
  const P = shopPieces(model, job, { standards: STD });
  const nos = numberSheets(P, [{ id: 's', boxes: [null] }], {}).s;
  const box = [-120, -240, 840, 240];
  const feet = items.flatMap((it) => it.feet);
  const lines = items.flatMap((it) => it.lines.filter((l) => l.cls !== 'duct').map((l) => l.pts));
  return { ...placeLabels({ pieces: P, parts: shopParts(model, job), numbers: nos, box, sc: 1 / 48, feet, lines, ...o }), P, nos, items, box };
}

test('the labels: every piece its number, lengths inside the duct, sizes and heights once a stretch, none on another', () => {
  const { labels, crowded, P, nos, items, box } = labelsOf(JOB());
  assert.equal(crowded, 0, 'every label found a clear spot');
  const th = LABEL_STYLE.text * 48;
  for (const L of labels) assert.ok(Math.abs(L.th - (L.kind === 'len' ? 0.9 * th : th)) < 1e-9, `3/32" letters at 1/4" = 1'-0" (${L.th})`);
  // every number shown once
  const shown = labels.filter((L) => L.kind === 'num').map((L) => L.circle.text);
  for (const p of P) if (!(p.kind === 'cap' && p.vertical)) assert.ok(shown.includes(String(nos[p.id])), `piece ${nos[p.id]} (${p.kind}) labelled`);
  // no two labels on each other, all inside the plan's frame
  for (let i = 0; i < labels.length; i++) {
    const L = labels[i];
    assert.ok(L.c[0] - L.w / 2 >= box[0] && L.c[0] + L.w / 2 <= box[2] && L.c[1] - L.h / 2 >= box[1] && L.c[1] + L.h / 2 <= box[3], `${L.id} inside`);
    for (let j = i + 1; j < labels.length; j++) assert.ok(!boxesOverlap(L, labels[j]), `${L.id} clear of ${labels[j].id}`);
  }
  // lengths in their duct, and a straight's number beside its length where the duct holds both; everything else off it
  const feet = items.flatMap((it) => it.feet);
  for (const L of labels) {
    const onDuct = feet.some((f) => insidePoly(f, L.c));
    if (L.kind === 'len' || L.inside) assert.ok(onDuct, `${L.id} in its duct`);
    else assert.ok(!onDuct, `${L.id} off the duct`);
  }
  const inside = labels.filter((L) => L.inside);
  assert.ok(inside.length >= 6 && inside.every((L) => L.kind === 'num' && P.find((p) => p.id === L.piece)?.kind === 'straight'), `numbers inside (${inside.length})`);
  // each beside its own length, the ring first as it reads, both turned with the duct
  for (const N of inside) {
    const len = labels.find((L) => L.id === `l:${N.piece}`);
    assert.ok(len && len.ang === N.ang, `${N.id} beside its length`);
    const u = [Math.cos((N.ang * Math.PI) / 180), Math.sin((N.ang * Math.PI) / 180)];
    assert.ok((len.c[0] - N.c[0]) * u[0] + (len.c[1] - N.c[1]) * u[1] > 0, `${N.id} before its length`);
  }
  // a ring: a circle for one figure, a pill for more
  assert.ok(labels.filter((L) => L.kind === 'num').every((L) => L.circle.w >= 2 * L.circle.r - 1e-9 && (L.circle.text.length > 1) === (L.circle.w > 2 * L.circle.r + 1e-6)));
  // with them beside the duct (Label Style), no number on it
  const out = labelsOf(JOB(), { style: { inside: false } });
  assert.ok(!out.labels.some((L) => L.inside) && out.labels.filter((L) => L.kind === 'num').every((L) => !feet.some((f) => insidePoly(f, L.c))));
  assert.equal(out.crowded, 0);
  assert.ok(labels.some((L) => L.kind === 'len' && L.lines[0] === '60"'));
  // the main's sizes: 24x14 with its heights, then 18x10 flat on top, then 18x10 6" lower
  const sizes = labels.filter((L) => L.kind === 'size').map((L) => L.lines.join(' '));
  assert.ok(sizes.includes(`24x14 T=11'-1" B=9'-11"`), sizes.join(' | '));
  assert.ok(sizes.includes(`18x10 T=11'-1" B=10'-3"`), sizes.join(' | '));
  assert.ok(sizes.includes(`18x10 T=10'-7" B=9'-9"`), sizes.join(' | '));
  assert.ok(sizes.includes(`10x8 T=10'-10" B=10'-2"`), sizes.join(' | '));
  // the fittings' words and the caps' HEAD
  const words = labels.filter((L) => L.kind === 'word').map((L) => L.lines[0]);
  assert.ok(words.includes('FT') && words.includes('TD6'), words.join(' '));
  assert.equal(labels.filter((L) => L.kind === 'num' && L.lines[0] === 'HEAD').length, 4);
  // a label far from what it names has a leader ending on it
  for (const L of labels.filter((x) => x.leader)) assert.ok(Math.hypot(L.leader[2] - L.anchor[0], L.leader[3] - L.anchor[1]) < 30);
  assert.equal(labelText(labels.find((L) => L.kind === 'size')).split(' ').length, 3);
});

test('a label moved, turned, retyped or hidden keeps it; retyped words go stale when the takeoff changes them', () => {
  const base = labelsOf(JOB());
  const size = base.labels.find((L) => L.kind === 'size' && L.lines[0] === '24x14');
  const num = base.labels.find((L) => L.kind === 'num');
  const len = base.labels.find((L) => L.kind === 'len');
  const overrides = {
    [size.id]: { at: [100, 100], text: '24x14 (EXISTING)', base: size.lines.join('\n') },
    [num.id]: { rot: 90 },
    [len.id]: { hide: true },
  };
  const r = labelsOf(JOB(), { overrides });
  const s2 = r.labels.find((L) => L.id === size.id);
  assert.deepEqual(s2.c, [size.anchor[0] + 100, size.anchor[1] + 100]);
  assert.deepEqual(s2.lines, ['24x14 (EXISTING)']);
  assert.ok(s2.edited && !s2.stale);
  assert.ok(s2.leader, 'far from its duct: a leader');
  assert.equal(r.labels.find((L) => L.id === num.id).ang, 90);
  assert.ok(!r.labels.some((L) => L.id === len.id), 'hidden');
  // the duct made 26x14: the typed words stay, marked stale
  const job2 = jobOf({ runs: [B, { ...MAIN, sizes: [[26, 14], [18, 10], [18, 10]] }, C] });
  const r2 = labelsOf(job2, { overrides });
  const s3 = r2.labels.find((L) => L.id === size.id);
  assert.ok(s3 && s3.stale, 'stale');
  // only what a person asked for shows
  const few = labelsOf(JOB(), { style: { numbers: false, heights: false, devices: false } });
  assert.ok(!few.labels.some((L) => L.kind === 'num' && /^\d+$/.test(L.circle?.text || '')));
  assert.ok(few.labels.filter((L) => L.kind === 'size').every((L) => L.lines.length === 1));
});

test('AlmostCAM gets the same numbers: each numbered piece its own item, its number and its sheet', () => {
  const job = JOB();
  const P = piecesOf(job);
  const nos = numberSheets(P, [{ id: 's', boxes: [null] }], {}).s;
  const numbers = Object.fromEntries(Object.entries(nos).map(([id, n]) => [id, { n, dwg: 'SD-101' }]));
  const doc = jductcamFromJob(job, { standards: STD, numbers });
  const numbered = doc.items.filter((it) => it.drawing === 'SD-101');
  const sent = new Set(numbered.map((it) => it.piece));
  for (const n of Object.values(nos)) assert.ok(sent.has(String(n)), `piece ${n} sent`);
  assert.ok(numbered.every((it) => (it.qty || 1) === 1), 'one item a piece');
  assert.ok(numbered.every((it) => it.name.startsWith(`SD-101-${it.piece} `)), 'named by its number');
  assert.equal(new Set(doc.items.map((it) => it.name)).size, doc.items.length, 'names unique');
  // its straights as long as the sheet says
  for (const p of P.filter((x) => x.kind === 'straight')) {
    const it = numbered.find((x) => x.piece === String(nos[p.id]));
    assert.equal(it.length, p.len);
  }
  // without numbers: the pieces of one length go as one item, as before
  const plain = jductcamFromJob(job, { standards: STD });
  assert.ok(plain.items.some((it) => it.qty > 1));
  assert.ok(!plain.items.some((it) => it.drawing === 'SD-101'));
  const cut = (d) => d.items.filter((it) => /straight/.test(it.type)).reduce((s, it) => s + (it.qty || 1) * it.length, 0);
  assert.equal(cut(doc), cut(plain), 'the same duct cut either way');
});

test('a design keeps its sheets\' numbers through takeoff edits; AlmostCAM is sent them with the sheet\'s drawing number', () => {
  const job = JOB();
  const view = { id: 'v1', type: 'plan', scale: 1 / 48, at: [10, 10] };
  const data = { takeoff: { job, count: 999 }, drawings: [{ id: 'd1', title: { dwgNo: '' }, sheets: [{ id: 's1', name: 'SD-101', title: { dwgNo: 'SD-101' }, views: [view] }] }] };
  assert.equal(keepShopNumbers(data, STD, { unpinned: true }), true, 'a sheet with none kept yet keeps what it shows');
  const before = { ...data.drawings[0].sheets[0].pieceNos };
  assert.ok(Object.keys(before).length > 10);
  assert.equal(keepShopNumbers(data, STD, { unpinned: true }), false, 'once kept, not again before an edit');
  // an edit: a branch D at 30' - the numbers already there stay, D's pieces take the next
  data.takeoff.job = jobOf({ runs: [B, MAIN, C, { id: 'D', sys: 'SA', pts: [[30, 0], [30, 10]], sizes: [[8, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } }] });
  keepShopNumbers(data, STD);
  const after = data.drawings[0].sheets[0].pieceNos;
  for (const [id, n] of Object.entries(before)) if (after[id] != null) assert.equal(after[id], n);
  const max = Math.max(...Object.values(before));
  assert.ok(Object.values(after).some((n) => n === max + 1));
  // D taken out and E drawn: E's numbers come after D's - a number the shop may have cut is never given again
  const topD = data.drawings[0].sheets[0].pieceTop;
  assert.equal(topD, Math.max(...Object.values(after)));
  data.takeoff.job = jobOf({ runs: [B, MAIN, C, { id: 'E', sys: 'SA', pts: [[45, 0], [45, 10]], sizes: [[8, 8]], zs: [128 / 12], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } }] });
  keepShopNumbers(data, STD);
  const withE = data.drawings[0].sheets[0].pieceNos;
  const eNos = Object.entries(withE).filter(([id]) => /run:E/.test(id)).map(([, n]) => n);
  assert.ok(eNos.length >= 2 && Math.min(...eNos) === topD + 1, `E from ${topD + 1} (${eNos})`);
  data.takeoff.job = jobOf({ runs: [B, MAIN, C, { id: 'D', sys: 'SA', pts: [[30, 0], [30, 10]], sizes: [[8, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } }] });
  data.drawings[0].sheets[0].pieceNos = after;
  data.drawings[0].sheets[0].pieceTop = topD;
  const cam = camNumbers(data, STD);
  assert.equal(Object.keys(cam).length, Object.keys(after).length);
  assert.ok(Object.values(cam).every((x) => x.dwg === 'SD-101'));
  assert.deepEqual(drawingNumbers(data.drawings[0], shopPieces(buildModel(data.takeoff.job, { standards: STD }), data.takeoff.job, { standards: STD })).s1, after);
  // labels off on its only plan: nothing numbered
  view.labels = false;
  assert.equal(camNumbers(data, STD), null);
});

test('on the paper: the labels in the SVG (circles, words, leaders) and on their own layer in the DXF', () => {
  const r = labelsOf(JOB());
  const drawing = { w: 48, h: 36, size: 'ARCH-E1', sheets: [{ id: 's', name: 'SD-101', views: [{ id: 'v1', type: 'plan', scale: 1 / 48, at: [20, 15], ref2: [360, 0] }], dims: [], notes: [], balloons: [], tables: [], marks: [] }], title: {}, style: {} };
  const data = { views: new Map([['v1', { center: [360, 0], bbox: r.box, curves: { visible: [], hidden: [] }, plan: true, labels: r.labels, texts: [] }]]) };
  const sheet = buildSheet(drawing, 0, data);
  const pl = sheet.views[0].plabels;
  assert.equal(pl.length, r.labels.length);
  const n1 = pl.find((L) => L.kind === 'num');
  assert.ok(Math.abs(n1.th - LABEL_STYLE.text) < 1e-9, '3/32" on the paper');
  const svg = renderSheetSVG(sheet, { forPrint: true });
  assert.equal((svg.match(/data-kind="plabel"/g) || []).length, r.labels.length);
  assert.ok(svg.includes('>HEAD<') && svg.includes('>T=11&apos;-1&quot;<'));
  const dxf = sheetToDXF(sheet);
  assert.ok(/\nDUCT-LABELS\n/.test(dxf));
  assert.ok((dxf.match(/\nDUCT-LABELS\n/g) || []).length > r.labels.length);
});

test('a drawing template keeps the label style', () => {
  const labels = { ...LABEL_STYLE, text: 1 / 8, heights: false };
  const dw = { size: 'ARCH-E', orient: 'portrait', style: { dim: 'ftin', labels }, title: {}, titleBlock: null, sheets: [{ id: 's', views: [], notes: [], tables: [] }] };
  const tpl = templateFromDrawing(dw, dw.sheets[0]);
  assert.deepEqual(tpl.style.labels, labels);
  assert.deepEqual(applyTemplate(tpl).style.labels, labels);
});

test('a numbered piece with no drawing number is named by its number alone (it read undefined-12 ST before 0.126.0)', () => {
  const job = JOB();
  const P = piecesOf(job);
  const nos = numberSheets(P, [{ id: 's', boxes: [null] }], {}).s;
  const numbers = Object.fromEntries(Object.entries(nos).map(([id, n]) => [id, { n }]));
  const doc = jductcamFromJob(job, { standards: STD, numbers });
  const numbered = doc.items.filter((it) => it._numbered || it.piece);
  assert.ok(numbered.length > 0, 'pieces are numbered');
  assert.ok(doc.items.every((it) => !/undefined/.test(it.name || '')), `no item is named with undefined (${doc.items.map((it) => it.name).join(', ').slice(0, 300)})`);
  assert.ok(doc.items.filter((it) => / ST$/.test(it.name || '')).every((it) => /^\d+ ST$/.test(it.name)), 'a straight is named by its number');
});
