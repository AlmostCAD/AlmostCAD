// Send to Design (src/takeoff/todesign.js, sendDesign.js): TAKEOFF's duct as DESIGN's duct fittings - each piece one of
// the DUCT tab's fittings placed where TAKEOFF has it, straight duct cut at the joint length as AlmostCAM cuts it, a
// square throat elbow's and a tee's straights stopping where they begin; every fitting built by the kernel joins the
// next; written into a design (a component a line, sizes as parameters) and sent again in place. Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { designFromJob, designId, sqElbowReach } from '../src/takeoff/todesign.js';
import { writeDesign } from '../src/takeoff/sendDesign.js';
import { Doc } from '../src/doc/document.js';
import { FITTINGS, geomSpec, fittingDefaults, gaugeT } from '../src/duct/catalog.js';
import { initOCC } from '../src/kernel/occ.js';
import { buildFitting } from '../src/kernel/duct/geometry.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const make = (raw) => solveHeights(normalizeJob(raw, { standards: STD }), { standards: STD }).job;
// a main with a cap, a tee at its end (through east to a square elbow and a riser, a branch south with a damper), a
// round branch tapped on it that steps down 6" (an offset) and gets smaller (a reducer), a rectangular branch going round
const T = () => ({
  job: 'Send to Design', z: { ceil: 9, joist: 13 }, levels: { L1: 0, Roof: 14 },
  runs: [
    { id: 'SA-1', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [[24, 14]], start: { k: 'cap' }, end: { k: 'tee', with: ['SA-2', 'SA-3'] } },
    { id: 'SA-3', sys: 'SA', pts: [[30, 0], [44, 0], [44, 16]], sizes: [[20, 12]], start: { k: 'tee', with: ['SA-1', 'SA-2'] }, end: { k: 'riser', to: 'Roof' }, fit: { 1: { elbow: 'mitered' } } },
    { id: 'SA-2', sys: 'SA', pts: [[30, 0], [30, -14], [36, -14]], sizes: [[12, 10]], start: { k: 'tee', with: ['SA-1', 'SA-3'] }, end: { k: 'cap' }, acc: [{ xy: [30, -6], type: 'damper_sleeve_rect' }] },
    { id: 'SA-4', sys: 'SA', pts: [[12, 0], [12, 10], [12, 18], [12, 26]], sizes: [[10], [10], [8]], zs: [10.5, 10.0, 10.0], start: { k: 'tap', on: 'SA-1' }, end: { k: 'cap' } },
    { id: 'SA-5', sys: 'SA', pts: [[20, 0], [20, -10], [20, -20]], sizes: [[14, 10], [12]], start: { k: 'tap', on: 'SA-1' }, end: { k: 'cap' } },
  ],
});
const fitsOf = (r, run) => r.lines.find((l) => l.run === run).fits;
const kinds = (fits) => fits.map((f) => f.fit);

test('each piece is one of DESIGN\'s duct fittings, named in its line by its mark and size', () => {
  const r = designFromJob(make(T()), { standards: STD });
  assert.equal(r.counts.lines, 5);
  assert.deepEqual(r.left, []);
  for (const l of r.lines) for (const f of l.fits) {
    assert.ok(FITTINGS[f.fit], f.fit);
    for (const fl of FITTINGS[f.fit].fields) assert.ok(Number.isFinite(f.dims[fl.k]), `${f.name}: ${fl.k}`);
    assert.match(f.name, /^[A-Z]+-\d{2} \S/);
  }
  // the main: straights, its cap, the tee at its end (sized for the main and the branch)
  const m = fitsOf(r, 'SA-1');
  assert.ok(m.some((f) => f.fit === 'endCap' && f.dims.W === 24 && f.dims.D === 14));
  const tee = m.find((f) => f.fit === 'tee');
  assert.ok(tee && tee.dims.W === 24 && tee.dims.bw === 12 && tee.dims.bh === 10, JSON.stringify(tee?.dims));
  assert.match(tee.name, /^TEE-01 Tee 24x14/);
  // the through: its square throat elbow with the shop's 6" throat legs, then the turn up into the riser
  const t = fitsOf(r, 'SA-3');
  const sq = t.filter((f) => f.fit === 'sqElbow');
  assert.equal(sq.length, 1, kinds(t).join());
  assert.ok(sq[0].dims.legA === 6 && sq[0].dims.legB === 6 && sq[0].dims.angle === 90 && sq[0].dims.W === 20 && sq[0].dims.D === 12, JSON.stringify(sq[0].dims));
  // the turn up into the riser (round its radius): made with its depth in the turn - a 20x12 is a 12 wide elbow, 20
  // between its cheeks
  const up = t.find((f) => f.fit === 'radiusElbow');
  assert.ok(up && up.dims.W === 12 && up.dims.D === 20 && up.frame.x[2] > 0.99, JSON.stringify(up));
  // the branch: its damper's piece named for it; the round one: its collar, two gored elbows for its offset, a reducer
  const b = fitsOf(r, 'SA-2');
  assert.ok(b.some((f) => /Damper/i.test(f.name) && f.fit === 'straight'), b.map((f) => f.name).join());
  const rb = fitsOf(r, 'SA-4');
  assert.ok(rb.some((f) => f.fit === 'roundStraight' && /^COL-01 Collar 10 dia/.test(f.name)), rb.map((f) => f.name).join());
  assert.equal(rb.filter((f) => f.fit === 'goreElbow').length, 2, kinds(rb).join());
  const red = rb.find((f) => f.fit === 'reducer');
  assert.ok(red && red.dims.dia === 10 && red.dims.dia2 === 8);
  // the rectangular branch going round: a square to round
  const sr = fitsOf(r, 'SA-5').find((f) => f.fit === 'sqToRound');
  assert.ok(sr && sr.dims.W === 14 && sr.dims.D === 10 && sr.dims.dia === 12, JSON.stringify(sr?.dims));
});

test('straight duct is cut at the joint length; a short remainder shares the last full joint', () => {
  const job = make({ job: 'Joints', z: { ceil: 9, joist: 13 }, runs: [
    // 15 ft: three 5 ft joints; 10 ft 5": 5 ft, then 32 1/2" twice
    { id: 'A', sys: 'SA', pts: [[0, 0], [15, 0]], sizes: [[12, 8]], start: { k: 'open' }, end: { k: 'open' } },
    { id: 'B', sys: 'SA', pts: [[0, 10], [10 + 5 / 12, 10]], sizes: [[12, 8]], start: { k: 'open' }, end: { k: 'open' } },
  ] });
  const r = designFromJob(job, { standards: { ...STD, jointIn: { value: 60 } } });
  assert.deepEqual(fitsOf(r, 'A').map((f) => f.dims.L), [60, 60, 60]);
  assert.deepEqual(fitsOf(r, 'B').map((f) => f.dims.L), [60, 32.5, 32.5]);
  // one after another along the line
  const [a0, a1] = fitsOf(r, 'A');
  assert.equal(a1.frame.o[0] - a0.frame.o[0], 60);
});

test('a square throat & heel elbow\'s reach from its corner: half the duct at 90°, its legs on top', () => {
  assert.deepEqual(sqElbowReach(20, 20, 90, 0, 0), { tA: 10, tB: 10 });
  assert.deepEqual(sqElbowReach(20, 20, 90, 6, 6), { tA: 16, tB: 16 });
  // any angle, one width: half the width times the tangent of half the turn
  const r45 = sqElbowReach(20, 20, 45, 0, 0);
  assert.ok(Math.abs(r45.tA - 10 * Math.tan(Math.PI / 8)) < 1e-9 && Math.abs(r45.tB - r45.tA) < 1e-9, JSON.stringify(r45));
});

test('what DESIGN has no fitting for is said; what is bought stays in TAKEOFF; the lines picked alone', () => {
  const raw = T();
  raw.runs.push({ id: 'OV-1', sys: 'SA', pts: [[0, 20], [10, 20]], sizes: [[30, 12, 'o']], start: { k: 'cap' }, end: { k: 'cap' } });
  const job = make(raw);
  const all = designFromJob(job, { standards: STD });
  assert.ok(all.left.some((x) => /^OV-1 straight 30x12$/.test(x.what) && /flat oval/.test(x.why)), JSON.stringify(all.left));
  assert.ok(all.left.some((x) => /^OV-1 end/.test(x.what)), JSON.stringify(all.left));
  assert.ok(!all.lines.some((l) => l.run === 'OV-1'));
  const some = designFromJob(job, { standards: STD, runs: new Set(['SA-2']) });
  assert.deepEqual(some.lines.map((l) => l.run), ['SA-2']);
  assert.ok(some.counts.fits < all.counts.fits);
  // the same fitting, the same id, however much is sent
  const id = (r) => fitsOf(r, 'SA-2').map((f) => f.id);
  assert.deepEqual(id(some), id(all));
  assert.equal(designId('x'), designId('x'));
  assert.notEqual(designId('SA-1|straight|0'), designId('SA-1|straight|1'));
});

test('every fitting the kernel builds; each opening meets the next fitting\'s (a smaller duct on a tee flush on top)', async () => {
  await initOCC(path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm'));
  const r = designFromJob(make(T()), { standards: STD });
  const add = (a, b) => a.map((x, i) => x + b[i]), mul = (a, s) => a.map((x) => x * s);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const ends = [];
  for (const l of r.lines) for (const f of l.fits) {
    const o = { ...fittingDefaults(f.fit), ...f.opts };
    const g = buildFitting(geomSpec(f.fit, f.dims, o, gaugeT(o.material, o.gauge)));
    const { o: O, x, z } = f.frame, y = cross(z, x);
    const w = (p) => add(O, add(add(mul(x, p[0]), mul(y, p[1])), mul(z, p[2])));
    const wd = (d) => add(add(mul(x, d[0]), mul(y, d[1])), mul(z, d[2]));
    for (const e of g.ends) ends.push({ name: `${l.run} ${f.name} ${e.id}`, o: w(e.o), n: wd(e.n) });
    g.shape.delete?.();
  }
  // open: where the takeoff's own duct stands open (a tap's or a collar's side on its main, the riser's top) and
  // nothing else; a branch on the tee hangs flush with the main's top (its centre up to 2" higher)
  const meets = (a) => ends.some((b) => b !== a && Math.hypot(...a.o.map((v, i) => v - b.o[i])) < 2.6 && a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2] < -0.98);
  const open = ends.filter((a) => !meets(a)).map((a) => a.name);
  assert.deepEqual(open.sort(), ['SA-3 ST-07 Straight 20x12 b', 'SA-4 COL-01 Collar 10 dia a', 'SA-5 TAP-01 Tap 14x10 a'], open.join('\n'));
});

test('written into a design: a component a line under the takeoff\'s, sizes as parameters; sent again in place', () => {
  const job = make(T());
  const doc = new Doc();
  const app = { components: () => [], compName: () => '' };
  const r = designFromJob(job, { standards: STD });
  const w = writeDesign(app, doc, r, { name: 'Send to Design duct' });
  const top = doc.data.features[0];
  assert.equal(top.type, 'component');
  assert.equal(top.comps[0].name, 'Send to Design duct');
  const lines = doc.data.features.filter((f) => f.type === 'component' && f.parent === `${top.id}#0`);
  assert.deepEqual(lines.map((f) => f.comps[0].name).sort(), ['SA-1', 'SA-2', 'SA-3', 'SA-4', 'SA-5']);
  const ducts = doc.data.features.filter((f) => f.type === 'duct');
  assert.equal(ducts.length, r.counts.fits);
  const st = ducts[0];
  assert.ok(st.place.frame && lines.some((l) => `${l.id}#0` === st.comp), JSON.stringify(st));
  // its sizes: parameters with their units, owned by the fitting
  for (const k of Object.keys(st.dims)) assert.match(doc.param(st.dims[k]).expr, /^[\d.]+ in$/);
  assert.equal(doc.bodyState(st.id).name, r.lines[0].fits[0].name);
  const params = Object.keys(doc.data.params).length;
  // sent again: the same features under the same ids, their parameters reused
  const w2 = writeDesign(app, doc, r, {});
  assert.deepEqual(w2.ids, w.ids);
  assert.equal(Object.keys(doc.data.params).length, params);
  assert.equal(doc.data.features.length, w.ids.length);
  // a line gone from the takeoff: its fittings and their parameters go; a size changed: the same fitting, its new size
  const job2 = make({ ...T(), runs: T().runs.filter((x) => x.id !== 'SA-5').map((x) => (x.id === 'SA-2' ? { ...x, sizes: [[14, 10]] } : x)) });
  const r2 = designFromJob(job2, { standards: STD });
  writeDesign(app, doc, r2, {});
  assert.ok(!doc.data.features.some((f) => f.type === 'component' && f.comps?.[0]?.name === 'SA-5'));
  const b0 = doc.data.features.find((f) => f.id === fitsOf(r, 'SA-2')[0].id);
  assert.ok(b0 && doc.param(b0.dims.W).expr === '14 in', JSON.stringify(b0?.dims));
  assert.ok(Object.keys(doc.data.params).length < params);
  // the lines picked sent again: those written again, the others left as they are
  const before = doc.data.features.filter((f) => f.type === 'duct' && f.comp !== doc.data.features.find((x) => x.comps?.[0]?.name === 'SA-2')?.id + '#0').map((f) => JSON.stringify(f));
  const r3 = designFromJob(job2, { standards: STD, runs: new Set(['SA-2']) });
  const w4 = writeDesign(app, doc, r3, { scope: new Set(['SA-2']) });
  assert.ok(w4.made.length === r3.counts.fits + 1, `${w4.made.length}`);
  const after = doc.data.features.filter((f) => f.type === 'duct' && f.comp !== doc.data.features.find((x) => x.comps?.[0]?.name === 'SA-2')?.id + '#0').map((f) => JSON.stringify(f));
  assert.deepEqual(after, before);
  assert.ok(['SA-1', 'SA-2', 'SA-3', 'SA-4'].every((n) => doc.data.features.some((f) => f.type === 'component' && f.comps?.[0]?.name === n)));
  // another copy: new ids beside the first
  const w3 = writeDesign(app, doc, r2, { replace: false });
  assert.ok(!w3.ids.some((fid) => w2.ids.includes(fid)));
});
