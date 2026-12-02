// A timeline that survives edits (0.103.0), the app's side: designs saved by AlmostCAD 0.102.0 (their picks are
// signatures only) open and rebuild exactly as 0.102.0 built them - the numbers its own source gave, recorded in
// test/fixtures/timeline/*.expected.json - and their picks learn the names they follow from then on, silently; an edit
// after that keeps them; a pick that is gone is said in shop words; a paste carries the names over to the pasted steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadTree, standIn, openText, measure, quiet } from './timeline/lib.mjs';
import { pickRefs } from '../src/doc/regen.js';
import { nameWords, pickWords, hoverWords, pickMessage, whyGone, curveWords, stepOf } from '../src/doc/pickwords.js';
import { copyClip, pasteClip } from '../src/doc/clipboard.js';

const ROOT = path.resolve('.');
const tree = await loadTree(ROOT);
const FIX = path.join(ROOT, 'test/fixtures/timeline');
const FILES = [
  ['solids-0102.jdcad', path.join(FIX, 'solids-0102.jdcad')],
  ['sheet-0102.ac3d', path.join(FIX, 'sheet-0102.ac3d')],
  ['roof-curb.jdcad', path.join(ROOT, 'test/fixtures/timeline/roof-curb.jdcad')],
];
const REL = 1e-6, ABS = 1e-6;
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= ABS + REL * Math.abs(b), `${what}: ${a} != ${b}`);
/** The design is what 0.102.0 made of it: every step's status, every body's numbers. */
function sameAs(got, want, when) {
  assert.deepEqual(got.steps.map((s) => [s.name, s.status]), want.steps.map((s) => [s.name, s.status]), `${when}: the steps`);
  assert.deepEqual(got.bodies.map((b) => b.id), want.bodies.map((b) => b.id), `${when}: the bodies`);
  got.bodies.forEach((g, i) => {
    const w = want.bodies[i];
    near(g.volume, w.volume, `${when} ${g.id} volume`); near(g.area, w.area, `${when} ${g.id} area`);
    g.center.forEach((x, k) => near(x, w.center[k], `${when} ${g.id} centre`));
    g.bbox.min.forEach((x, k) => near(x, w.bbox.min[k], `${when} ${g.id} box`));
    g.bbox.max.forEach((x, k) => near(x, w.bbox.max[k], `${when} ${g.id} box`));
    assert.equal(g.faces, w.faces, `${when} ${g.id} faces`); assert.equal(g.edges, w.edges, `${when} ${g.id} edges`);
  });
}

for (const [name, file] of FILES) {
  test(`an old design opens and rebuilds exactly as 0.102.0 built it, its picks given names on the way (${name})`, async () => {
    const text = fs.readFileSync(file, 'utf8');
    const want = JSON.parse(fs.readFileSync(path.join(FIX, `${name}.expected.json`), 'utf8'));
    const picks0 = JSON.parse(text).features.flatMap((f) => pickRefs(f));
    assert.ok(picks0.every((r) => r.nm === undefined), 'saved with no names, as 0.102.0 saves');
    const app = await openText(tree, text);
    sameAs(await measure(tree, app), want, 'opened');
    // every pick of the steps that follow names learned one; nothing was marked changed
    const picks = app.doc.features.flatMap((f) => pickRefs(f));
    assert.equal(picks.length, picks0.length);
    assert.ok(picks.every((r) => r.nm), `every pick named: ${picks.filter((r) => !r.nm).map((r) => JSON.stringify(r.sig)).join(' ')}`);
    assert.equal(app.doc.dirty, false, 'opening it marks nothing changed');
    // built again by the names: the same numbers
    await quiet(() => app.regen.run(0, { full: true }));
    sameAs(await measure(tree, app), want, 'by names');
    // saved, the names go with it (a build before 0.103.0 opening it ignores them)
    const again = JSON.parse(app.doc.serialize());
    assert.equal(again.features.flatMap((f) => pickRefs(f)).filter((r) => r.nm).length, picks.length);
  });
}

test('after the names are learned, an edit keeps every later step\'s picks: the plate made twice as thick, the sheet made wider', async () => {
  // solids: Extrude1 1 -> 2 in thick; the hole edge's fillet, the chamfer, Extrude To, the press pull, the pattern stay put
  let app = await openText(tree, fs.readFileSync(FILES[0][1], 'utf8'));
  const e1 = app.doc.features.find((f) => f.name === 'Extrude1');
  app.regen.learn = false;
  app.doc.setParamExpr(e1.d1Param, '2 in');
  await quiet(() => app.regen.run(0, { full: true }));
  let m = await measure(tree, app);
  assert.deepEqual(m.steps.filter((s) => s.status !== 'ok'), [], 'every step still builds clean');
  const ts = tree.handlers.topoSigs({ index: app.doc.marker - 1, bodyId: e1.id });
  assert.ok(ts.faces.some((f) => f.t === 'TORUS' && Math.abs(f.c[0] - 6) < 1e-6 && Math.abs(f.c[2] - 2) < 0.2), 'the fillet is still on the hole at x = 6, now at the top at 2');
  // the post extruded up to the plate's top goes to 2 now
  const post = app.doc.features.find((f) => f.name === 'Extrude2');
  const top = tree.handlers.topoSigs({ index: app.doc.marker - 1, bodyId: post.id }).faces.filter((f) => f.t === 'PLANE' && f.n[2] > 0.99);
  assert.ok(top.some((f) => Math.abs(f.c[2] - 2.25) < 1e-6), 'Extrude To followed the top to 2 (and the press pull 1/4 on it)');
  // sheet: the base 6 -> 9 wide; the flanges, the corner closure and the hem stay on their edges
  app = await openText(tree, fs.readFileSync(FILES[1][1], 'utf8'));
  app.regen.learn = false;
  const sk = app.doc.features.find((f) => f.name === 'Sketch1').sk;
  for (const e of Object.values(sk.ents)) if (e.t === 'point' && Math.abs(e.x - 6) < 1e-9) e.x = 9;
  await quiet(() => app.regen.run(0, { full: true }));
  m = await measure(tree, app);
  assert.deepEqual(m.steps.filter((s) => s.status === 'error'), [], 'no step fails');
  assert.equal(m.steps.find((s) => s.name === 'CornerClosure1').status, 'ok');
  assert.equal(m.steps.find((s) => s.name === 'Hem1').status, 'ok');
  assert.ok(Math.abs(m.bodies[0].bbox.max[0] - 9) < 0.1, 'the body is 9 wide');
});

test('a pick that is gone is said in shop words with what made it and why (the Regenerator\'s message)', async () => {
  const app = await openText(tree, fs.readFileSync(FILES[0][1], 'utf8'));
  app.regen.learn = false;
  // take the second hole out of Hole1: the fillet on its edge has nothing left (red), named
  const h1 = app.doc.features.find((f) => f.name === 'Hole1');
  h1.points = h1.points.slice(0, 1);
  await quiet(() => app.regen.run(0, { full: true }));
  const fil = app.doc.features.find((f) => f.name === 'Fillet1');
  const st = app.regen.status.get(fil.id);
  assert.equal(st.status, 'error');
  assert.match(st.message, /^Fillet1: its edge is gone: the edge between Extrude1, end and Hole1, wall of the hole at point 2 \(that hole was taken out of Hole1\)\. Nothing was filleted\.$/);
  assert.equal(st.lost.length, 1);
  // the other steps after it still build
  for (const n of ['Chamfer1', 'Extrude2', 'PressPull1', 'Shell1', 'RectangularPattern1']) assert.equal(app.regen.status.get(app.doc.features.find((f) => f.name === n).id).status, 'ok', n);
});

test('the words: names, picks, hovers, why a pick is gone, and the messages of the decisions', () => {
  const doc = { marker: 9, features: [
    { id: 'sketch_a1', name: 'Sketch1', type: 'sketch', sk: { ents: { l1: {}, l2: {} } } },
    { id: 'extrude_b2', name: 'Extrude1', type: 'extrude', profiles: [{ sketch: 'sketch_a1' }] },
    { id: 'hole_c3', name: 'Hole1', type: 'hole', points: [{ sketch: 'sketch_a1', id: 'p7' }] },
    { id: 'fillet_d4', name: 'Fillet2', type: 'fillet' },
    { id: 'smFlange_e5', name: 'Flange1', type: 'smFlange' },
    { id: 'smHem_f6', name: 'Hem1', type: 'smHem' },
    { id: 'shell_g7', name: 'Shell1', type: 'shell', suppressed: true },
  ] };
  assert.equal(curveWords('l3'), 'line 3'); assert.equal(curveWords('a12'), 'arc 12'); assert.equal(curveWords('c2'), 'circle 2');
  assert.equal(stepOf(doc, 'extrude_b2.s.l3')?.name, 'Extrude1');
  assert.equal(nameWords(doc, 'extrude_b2.s.l3'), 'Extrude1, side of line 3');
  assert.equal(nameWords(doc, 'extrude_b2.end'), 'Extrude1, end');
  assert.equal(nameWords(doc, 'extrude_b2.end2'), 'Extrude1, end of side 2');
  assert.equal(nameWords(doc, 'hole_c3.h.(sketch_a1:p7).wall'), 'Hole1, wall of the hole at point 7');
  assert.equal(nameWords(doc, 'fillet_d4.f(extrude_b2.end|extrude_b2.s.l1)'), 'Fillet2, round');
  assert.equal(nameWords(doc, 'smFlange_e5.wab12.l1.out'), 'Flange1, wall, outside');
  assert.equal(nameWords(doc, 'smHem_f6.wab12.b2.in'), 'Hem1, bend, inside');
  assert.equal(nameWords(doc, 'shell_g7.in(extrude_b2.s.l1)'), 'Shell1, inside wall');
  assert.equal(nameWords(doc, 'gone_zz9.end'), 'a deleted step, end');
  assert.equal(pickWords(doc, { kind: 'edge', nm: ['extrude_b2.s.l2', 'extrude_b2.s.l3'] }), 'the edge of Extrude1 between the side of line 2 and the side of line 3');
  assert.equal(pickWords(doc, { kind: 'edge', body: 'b', sig: {} }, 'Body1'), 'an edge of Body1');
  assert.equal(hoverWords(doc, 'face', 'extrude_b2.end'), 'Face made by Extrude1, end');
  assert.equal(hoverWords(doc, 'edge', ['extrude_b2.end', 'hole_c3.h.(sketch_a1:p7).wall']), 'Edge between Extrude1, end and Hole1, wall of the hole at point 7');
  assert.equal(whyGone(doc, 'extrude_b2.s.l3', { at: 3 }), 'line 3 was deleted from Sketch1');
  assert.equal(whyGone(doc, 'shell_g7.in(extrude_b2.end)', { at: 8 }), 'Shell1 is suppressed');
  assert.equal(whyGone(doc, 'hole_c3.h.(sketch_a1:p7).wall', { at: 3, statusOf: () => 'error' }), 'Hole1 failed');
  assert.equal(whyGone(doc, 'gone_zz9.end', { at: 3 }), 'the step that made it was deleted');
  // Q1 B: a pick of many gone (yellow), every one gone (red), one it cannot do without (red); Q2 / Q3: a tie (yellow)
  const f = doc.features[3];
  assert.equal(pickMessage(doc, f, { status: 'warn', lost: [{ kind: 'edge', nm: ['extrude_b2.s.l2', 'extrude_b2.s.l3'] }], picks: { of: 6, kind: 'edge', verb: 'filleted' } }, { at: 3 }),
    'Fillet2: 1 of 6 edges is gone: the edge of Extrude1 between the side of line 2 and the side of line 3 (line 3 was deleted from Sketch1). 5 edges were filleted.');
  assert.equal(pickMessage(doc, f, { status: 'error', lost: [{ kind: 'edge', nm: ['a_x1.end', 'a_x1.s.l1'] }, { kind: 'edge', nm: ['a_x1.end', 'a_x1.s.l2'] }], picks: { of: 2, kind: 'edge', verb: 'filleted' } }, { at: 3 }),
    'Fillet2: all 2 edges are gone: the edge between a deleted step, end and a deleted step, side of line 1 (the step that made it was deleted); the edge between a deleted step, end and a deleted step, side of line 2 (the step that made it was deleted). Nothing was filleted.');
  assert.equal(pickMessage(doc, { name: 'Shell2', type: 'shell' }, { status: 'error', lost: [{ kind: 'face', nm: 'extrude_b2.end' }] }, { at: 5, statusOf: () => 'ok' }), 'Shell2: the face it opens is gone: Extrude1, end.');
  assert.equal(pickMessage(doc, { name: 'Sketch3', type: 'sketch' }, { status: 'error', lost: [{ kind: 'face', nm: 'extrude_b2.end' }] }, { at: 5 }), 'Sketch3: the face it is on is gone: Extrude1, end.');
  assert.equal(pickMessage(doc, { name: 'PressPull1', type: 'presspull' }, { status: 'warn', ties: [{ kind: 'face', nm: 'extrude_b2.end' }] }, { at: 5 }),
    'PressPull1: the face Extrude1, end was split into pieces as near as each other to where it was picked: it took one of them. Check it, or edit the step and pick the one you mean.');
  // a pick with no name (an imported part's edge) that two alike fit just as well: not "split"
  assert.equal(pickMessage(doc, f, { status: 'warn', ties: [{ kind: 'edge', body: 'b9' }] }, { at: 3, bodyName: () => 'Body3' }),
    'Fillet2: an edge of Body3 fits two edges just as well: it took one of them. Check it, or edit the step and pick the one you mean.');
  // a pick whose whole body is gone: why, when the design says (its step suppressed); the kernel's own words left out
  assert.equal(pickMessage(doc, { name: 'Plane1', type: 'cplane' }, { status: 'error', message: 'A referenced body no longer exists', lost: [{ kind: 'face', nm: 'shell_g7.in(extrude_b2.end)', bodyGone: true }] }, { at: 9 }),
    'Plane1: the face it is made from is gone: Shell1, inside wall (Shell1 is suppressed).');
  assert.equal(pickMessage(doc, { name: 'Plane1', type: 'cplane' }, { status: 'error', message: 'A referenced body no longer exists', lost: [{ kind: 'face', nm: 'extrude_b2.end', bodyGone: true }] }, { at: 9, statusOf: () => 'ok' }),
    'Plane1: the face it is made from is gone: Extrude1, end (its body is gone).');
  // two parts (a pick gone, one tied) and the kernel's own note run on as sentences: a toast and the timeline's tooltip
  // keep no line breaks (fix round 1: they read "...filleted.Fillet2: ..." when joined by a line break)
  const two = pickMessage(doc, f, { status: 'warn', message: 'Body1: the body came out with loose internal edges and was repaired',
    lost: [{ kind: 'edge', nm: ['extrude_b2.s.l2', 'extrude_b2.s.l3'] }], picks: { of: 6, kind: 'edge', verb: 'filleted' }, ties: [{ kind: 'face', nm: 'extrude_b2.end' }] }, { at: 3 });
  assert.equal(two, 'Fillet2: 1 of 6 edges is gone: the edge of Extrude1 between the side of line 2 and the side of line 3 (line 3 was deleted from Sketch1). 5 edges were filleted. '
    + 'The face Extrude1, end was split into pieces as near as each other to where it was picked: it took one of them. Check it, or edit the step and pick the one you mean. '
    + 'Body1: the body came out with loose internal edges and was repaired.');
  assert.ok(!two.includes('\n'), 'no line breaks');
  // none: null
  assert.equal(pickMessage(doc, f, { status: 'ok' }), null);
});

test('a paste carries the names over: the pasted steps\' picks name the pasted steps, and the paste builds', async () => {
  const src = await openText(tree, fs.readFileSync(FILES[0][1], 'utf8'));
  const e1 = src.doc.features.find((f) => f.name === 'Extrude1');
  const index = src.doc.marker - 1;
  const bodies = tree.handlers.display({ index, quality: 0.2 }).result.all.map((b) => ({ id: b.id, comp: b.comp || null, anchor: b.anchor || null }));
  const clip = copyClip({ data: src.doc.data, assets: src.doc.assets, status: src.regen.status, bodies, comps: [], pick: { bodies: [e1.id] }, look: {}, name: 'Src' });
  assert.ok(!clip.error, clip.error);
  const dst = new tree.Doc();
  let n = 0;
  const res = quietPaste(() => pasteClip(dst, clip, { uid: (p) => `${p}_pasted${++n}` }));
  const oldIds = [...res.fids.keys()];
  const pasted = dst.data.features;
  const named = pasted.flatMap((f) => pickRefs(f)).filter((r) => r.nm);
  assert.ok(named.length >= 3, 'the pasted picks carry names');
  for (const r of named) for (const nm of [].concat(r.nm)) assert.ok(!oldIds.some((id) => nm.includes(id)), `${nm} still names a step of the source`);
  const app = standIn(tree, dst);
  await quiet(() => app.regen.run(0, { full: true }));
  for (const f of pasted) assert.notEqual(app.regen.status.get(f.id)?.status, 'error', `${f.name}: ${app.regen.status.get(f.id)?.message}`);
});

function quietPaste(fn) { return fn(); }

// ------------------------------------------------------------------ Redefine Sketch Plane (fix round 1)
test('Redefine Sketch Plane: a sketch whose face is gone is red; put on another face it builds there, its extrude rebuilds and a later pick keeps its edge', async () => {
  const { newSketchData, addPoint, addLine, addCircle } = await import(path.join(ROOT, 'src/sketch/model.js'));
  const doc = new tree.Doc();
  const app = standIn(tree, doc);
  const run = () => quiet(() => app.regen.run(0, { full: true }));
  const st = (f) => app.regen.status.get(f.id) || {};
  const add = (f) => { doc.addFeature(f, doc.features.length); return f; };
  const rect = (id, name, plane, x0, y0, w, h) => {
    const sk = newSketchData();
    const p = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]].map(([x, y]) => addPoint(sk, x, y));
    for (let i = 0; i < 4; i++) addLine(sk, p[i], p[(i + 1) % 4]);
    return add({ id, type: 'sketch', name, plane, sk });
  };
  const profile = (sk) => { const r = app.regen.sketches.get(sk.id).regions[0]; return { sketch: sk.id, key: r.key, sample: r.sample }; };
  const extrude = (id, name, sk, d) => { const f = add({ id, type: 'extrude', name, profiles: [profile(sk)], mode: 'one', ext1: 'distance', op: 'new' }); f.d1Param = doc.newParam(d, 'length', id, 'Extrude distance'); return f; };
  /** A face or edge pick as 0.103.0 stores it (its signature and its name) in the state after step `index`. */
  const pickAt = (index, body, kind, pred) => {
    const t = tree.handlers.topoSigs({ index, bodyId: body });
    const k = (kind === 'edge' ? t.edges : t.faces).findIndex(pred);
    assert.ok(k >= 0, `${kind} on ${body}`);
    const s = tree.handlers.sig({ index, bodyId: body, kind, i: k });
    return { kind, body, sig: s.sig, ...(s.nm ? { nm: s.nm } : {}) };
  };
  const XY = { kind: 'origin', name: 'XY' };
  // a plate 8 x 4 x 1, and a block 2 x 2 x 2 beside it; a sketch on the block's top with a circle over the plate, extruded 1/2
  const s1 = rect('sketch_rd01', 'Sketch1', XY, 0, 0, 8, 4); await run();
  const e1 = extrude('extrude_rd02', 'Extrude1', s1, '1 in');
  const s2 = rect('sketch_rd03', 'Sketch2', XY, 10, 0, 2, 2); await run();
  const e2 = extrude('extrude_rd04', 'Extrude2', s2, '2 in'); await run();
  const blockTop = pickAt(doc.featureIndex(e2.id), e2.id, 'face', (f) => f.t === 'PLANE' && f.n[2] > 0.99);
  assert.equal(blockTop.nm, 'extrude_rd04.end');
  const sk3 = newSketchData();
  addCircle(sk3, addPoint(sk3, 4, 2), 0.5);
  const s3 = add({ id: 'sketch_rd05', type: 'sketch', name: 'Sketch3', plane: { kind: 'face', ref: blockTop }, sk: sk3 }); await run();
  const e3 = extrude('extrude_rd06', 'Extrude3', s3, '1/2 in'); await run();
  const rim = pickAt(doc.featureIndex(e3.id), e3.id, 'edge', (e) => e.t === 'CIRCLE' && Math.abs(e.cc[2] - 2.5) < 1e-6);
  const fil = add({ id: 'fillet_rd07', type: 'fillet', name: 'Fillet1', edges: [rim] });
  fil.rParam = doc.newParam('1/16 in', 'length', fil.id, 'Fillet radius');
  await run();
  for (const f of doc.features) assert.equal(st(f).status, 'ok', `${f.name}: ${st(f).message}`);
  const zOf = async () => (await tree.handlers.massProps({ index: doc.marker - 1, bodyId: e3.id })).bbox;
  assert.ok(Math.abs((await zOf()).min[2] - 2) < 1e-6, 'the post stands on the block\'s top, at z = 2');
  // the block suppressed: the sketch's face is gone - red, said in words; the steps after it are not lost
  e2.suppressed = true; await run();
  assert.equal(st(s3).status, 'error');
  assert.equal(st(s3).message, 'Sketch3: the face it is on is gone: Extrude2, end (Extrude2 is suppressed).');
  // Redefine Sketch Plane onto the plate's top (a face there before the sketch): built, the post rebuilt on it, the fillet's
  // pick found by its name on the post's top edge, now at z = 1 1/2
  const plateTop = pickAt(doc.featureIndex(s3.id) - 1, e1.id, 'face', (f) => f.t === 'PLANE' && f.n[2] > 0.99);
  s3.plane = { kind: 'face', ref: plateTop };
  await run();
  for (const f of doc.features.filter((x) => x !== e2)) assert.equal(st(f).status, 'ok', `${f.name}: ${st(f).message}`);
  const box = await zOf();
  assert.ok(Math.abs(box.min[2] - 1) < 1e-6 && Math.abs(box.max[2] - 1.5) < 1e-6, `the post on the plate's top: z ${box.min[2]} to ${box.max[2]}`);
  assert.ok(Math.abs(app.regen.sketches.get(s3.id).frame.o[2] - 1) < 1e-6, 'the sketch sits at z = 1');
  const rounds = tree.handlers.topoSigs({ index: doc.marker - 1, bodyId: e3.id }).faces.filter((f) => f.t === 'TORUS');
  assert.equal(rounds.length, 1, 'the fillet kept its edge');
  assert.ok(rounds[0].c[2] > 1.4 && rounds[0].c[2] < 1.5, `the round on the post's top edge: z ${rounds[0].c[2]}`);
  // the curves kept their sketch coordinates: the post is still over (4, 2)
  assert.ok(Math.abs((box.min[0] + box.max[0]) / 2 - 4) < 1e-6 && Math.abs((box.min[1] + box.max[1]) / 2 - 2) < 1e-6);
});
