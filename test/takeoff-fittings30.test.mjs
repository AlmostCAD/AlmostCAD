// Tests for 0.30's fittings: every AlmostCAM fitting ADD FITTING places goes into the takeoff and is sent as that fitting
// (the end fittings, a tap of each kind, tees, Ys, crosses and splits on each shape, reducing elbows, what goes in a
// straight, the ogee offset), and tee pieces are sent at all. Made-up jobs (feet in; the job in inches).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { openNet, verifyNet } from '../src/takeoff/fittingModel.js';
import {
  setEndFitting, addTeeJunction, addCross, addSplit, addTee, addElbow, setFittingType, setTeeType, setFittingValue, addAccessory, addOffset, resize, tidyAuto, legSize,
} from '../src/takeoff/edit.js';
import { jductcamFromJob, fittingChoices, teeKind } from '../src/takeoff/jductcam.js';
import { END_TYPES, TEE_TYPES, REDUCING_ELBOW_TYPES, ACCESSORY_TYPES, tapTypes, fittingSpec } from '../src/duct/jdfittings.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const SIZES = { rect: [20, 12], round: [16], oval: [24, 12] };
const asSize = (shape) => (shape === 'round' ? { shape, w: 16, d: 16 } : shape === 'oval' ? { shape, w: 24, d: 12 } : { shape, w: 20, d: 12 });
/** One straight 30 ft long, capped both ends, of a shape. */
const one = (shape = 'rect') => {
  const j = solveHeights(normalizeJob({ job: 'Fits', z: { ceil: 8, joist: 11.667 }, runs: [{ id: 'M', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [SIZES[shape]], start: { k: 'cap' }, end: { k: 'cap' } }] }, { standards: STD }), { standards: STD }).job;
  if (shape === 'oval') for (const g of j.runs[0].segs) g.size = asSize('oval');
  return j;
};
const pipe = (before, edit) => {
  const j = JSON.parse(JSON.stringify(before));
  const res = edit(j);
  assert.notEqual(res.ok, false, res.why);
  tidyAuto(j);
  openNet(j);
  const v = verifyNet(before, j);
  assert.ok(v.ok, v.why);
  return solveHeights(j, { standards: STD }).job;
};
const sent = (j) => jductcamFromJob(j, { standards: STD });
const teeOf = (j) => buildModel(j, { standards: STD }).pieces.find((p) => p.kind === 'tee');
const STRAIGHT = { run: 'M', kind: 'straight', seg: 0 };

test('0.30: every end fitting of each shape is kept on the end and sent as itself', () => {
  for (const shape of ['rect', 'round', 'oval']) {
    for (const type of END_TYPES[shape]) {
      const j = pipe(one(shape), (x) => setEndFitting(x, { run: 'M', which: 'end' }, type));
      assert.equal(j.runs[0].end.jt.type, type);
      const cap = buildModel(j, { standards: STD }).pieces.find((p) => p.kind === 'cap' && p.which === 'end');
      assert.equal(cap.fit, type);
      const out = sent(j);
      assert.ok(out.items.some((i) => i.type === type), `${shape} ${type} not sent: ${out.specials.map((s) => s._special).join(' / ')}`);
      assert.ok(fittingChoices(j, cap, STD).options.some((o) => o.type === type), `${type} not in the end's Type list`);
    }
  }
  // a hood's mouth and a plenum box are bigger than the duct
  const h = sent(pipe(one('rect'), (x) => setEndFitting(x, { run: 'M', which: 'end' }, 'pyramid_hood'))).items.find((i) => i.type === 'pyramid_hood');
  assert.ok(h.width2 > 20 || h.fit_params?.width2 > 20 || JSON.stringify(h).includes('34'), JSON.stringify(h));
  assert.equal(setEndFitting(one(), { run: 'M', which: 'end' }, '').ok, false);
});

test('0.30: a tee, a Y, a cross and splits are what they are, and are sent (tee pieces were not sent before)', () => {
  for (const shape of ['rect', 'round', 'oval']) {
    const cases = [
      ['tee', (x) => addTeeJunction(x, STRAIGHT, [120, 0], {})],
      ['y', (x) => addTeeJunction(x, STRAIGHT, [120, 0], { angle: 45 })],
      ['cross', (x) => addCross(x, STRAIGHT, [120, 0], {})],
      ['split', (x) => addSplit(x, { run: 'M', which: 'end' }, { legs: 2, angle: 45 })],
      ['split3', (x) => addSplit(x, { run: 'M', which: 'end' }, { legs: 3, angle: 45 })],
    ];
    for (const [kind, edit] of cases) {
      const j = pipe(one(shape), edit);
      const p = teeOf(j);
      assert.ok(p, `${shape} ${kind}: no tee piece`);
      assert.equal(teeKind(j, p).kind, kind, `${shape} ${kind}`);
      const types = TEE_TYPES[kind][shape];
      const out = sent(j);
      if (!types.length) { assert.ok(out.specials.some((s) => /SPLIT3/.test(s._special)), `${shape} ${kind}: said it has none`); continue; }
      // the first type is sent unless another was picked; each listed one is sent when picked
      assert.ok(out.items.some((i) => i.type === types[0]), `${shape} ${kind}: ${types[0]} not sent (${out.specials.map((s) => s._special).join(' / ')})`);
      for (const t of types) {
        const j2 = JSON.parse(JSON.stringify(j));
        assert.ok(setTeeType(j2, { run: p.run, which: p.which }, t).ok);
        const o2 = sent(j2);
        assert.ok(o2.items.some((i) => i.type === t), `${shape} ${kind} picked ${t}: not sent (${o2.specials.map((s) => s._special).join(' / ')})`);
        assert.ok(fittingChoices(j2, teeOf(j2), STD).options.some((o) => o.type === t));
      }
    }
  }
  // the tee's type through PROPERTIES (setFittingType) and one of its own values
  const j = pipe(one(), (x) => addTeeJunction(x, STRAIGHT, [120, 0], {}));
  const p = teeOf(j);
  assert.ok(setFittingType(j, { run: p.run, kind: 'tee', which: p.which }, 'radius_tee').ok);
  assert.ok(setFittingValue(j, { run: p.run, kind: 'tee', which: p.which }, 'fit.throat_radius', 4).ok);
  const it = sent(j).items.find((i) => i.type === 'radius_tee');
  assert.equal(it.fit_params.throat_radius, 4);
  // the main's sizes and the branch's go to the tee
  const t = sent(pipe(one(), (x) => addTeeJunction(x, STRAIGHT, [120, 0], { size: { shape: 'rect', w: 10, d: 8 } }))).items.find((i) => i.type === 'tee_rect');
  assert.equal(t.width, 20);
  assert.equal(t.fit_params.branch_width, 8);
  assert.equal(t.fit_params.branch_depth, 10);
});

test('0.30: a split leg is half the duct unless sized; a split goes only on a free end', () => {
  assert.deepEqual(legSize({ shape: 'rect', w: 20, d: 12 }), { shape: 'rect', w: 10, d: 12 });
  assert.equal(legSize({ shape: 'round', w: 16, d: 16 }).w, 12);
  const j = one();
  assert.equal(addSplit(j, { run: 'M', which: 'end' }, { legs: 4 }).ok, false);
  assert.equal(addSplit(j, { run: 'M', which: 'end' }, { angle: 5 }).ok, false);
  assert.ok(addSplit(j, { run: 'M', which: 'end' }, {}).ok);
  assert.equal(addSplit(j, { run: 'M', which: 'end' }, {}).ok, false, 'not on a tee');
});

test('0.30: every tap of each branch and main shape is sent as itself', () => {
  const branches = { rect: { shape: 'rect', w: 10, d: 8 }, round: { shape: 'round', w: 8, d: 8 }, oval: { shape: 'oval', w: 12, d: 6 } };
  for (const main of ['rect', 'round', 'oval']) {
    for (const [bs, size] of Object.entries(branches)) {
      for (const type of tapTypes(size, asSize(main))) {
        const j = pipe(one(main), (x) => { const r = addTee(x, STRAIGHT, [120, 0], { size }); if (r.ok) return setFittingType(x, { run: r.made[0], kind: 'collar', which: 'start' }, type); return r; });
        const out = sent(j);
        // (one AlmostCAM has no pattern for yet - the rect shoe tap - goes as its straight tap, the shoe in the notes)
        if (fittingSpec(type)?.local) { assert.ok(out.items.some((i) => i.type === 'rect_tap') && out.specials.some((s) => /SHOE TAP/.test(s._special)), `${type}: sent as a straight tap with a note`); continue; }
        assert.ok(out.items.some((i) => i.type === type), `${bs} on ${main} as ${type}: not sent (${out.specials.map((s) => s._special).join(' / ')})`);
      }
    }
  }
});

test('0.30: a reducing elbow takes the size change itself (no transition after it) and is sent with both sizes', () => {
  for (const shape of ['rect', 'round', 'oval']) {
    for (const type of REDUCING_ELBOW_TYPES[shape]) {
      const j = pipe(one(shape), (x) => {
        const e = addElbow(x, { run: 'M', which: 'end' }, 90);
        if (!e.ok) return e;
        const small = shape === 'round' ? { shape, w: 12, d: 12 } : shape === 'oval' ? { shape, w: 20, d: 10 } : { shape, w: 14, d: 12 };
        const rs = resize(x, { run: 'M', kind: 'straight', seg: e.vtx }, small);
        if (!rs.ok) return rs;
        return setFittingType(x, { run: 'M', kind: 'elbow', vtx: e.vtx }, type);
      });
      const pcs = buildModel(j, { standards: STD }).pieces;
      assert.equal(pcs.filter((p) => p.kind === 'transition').length, 0, `${type}: a transition was made too`);
      const el = pcs.find((p) => p.kind === 'elbow');
      assert.ok(fittingChoices(j, el, STD).options.some((o) => o.type === type), `${type} not in the elbow's Type list`);
      const out = sent(j);
      const it = out.items.find((i) => i.type === type);
      assert.ok(it, `${type}: not sent (${out.specials.map((s) => s._special).join(' / ')})`);
    }
  }
  // without a size change the reducing elbows are not offered
  const j = pipe(one(), (x) => addElbow(x, { run: 'M', which: 'end' }, 90));
  const el = buildModel(j, { standards: STD }).pieces.find((p) => p.kind === 'elbow');
  assert.ok(!fittingChoices(j, el, STD).options.some((o) => o.type === 'reducing_elbow'));
});

test('0.30: what goes in a straight (couplings, flex connectors, multi taps, trays ...) and the ogee offset are sent', () => {
  for (const shape of ['rect', 'round', 'oval']) {
    for (const type of ACCESSORY_TYPES[shape]) {
      if (!fittingSpec(type)) continue;   // bought ones are listed, not cut
      const j = pipe(one(shape), (x) => addAccessory(x, STRAIGHT, [120, 0], type, 12));
      const out = sent(j);
      assert.ok(out.items.some((i) => i.type === type), `${shape} ${type}: not sent (${out.specials.map((s) => s._special).join(' / ')})`);
    }
  }
  const j = pipe(one('rect'), (x) => {
    const o = addOffset(x, STRAIGHT, [120, 0], 12);
    if (!o.ok) return o;
    return setFittingType(x, { run: 'M', kind: 'offset', vtx: o.vtx }, 'ogee_offset');
  });
  assert.ok(sent(j).items.some((i) => i.type === 'ogee_offset'));
});

test('0.30.1: any fitting on any duct - the duct is changed for one made for another shape, and it is sent', async () => {
  const { adaptEnd, adaptAround } = await import('../src/takeoff/edit.js');
  const { addOptions, ADD_TILES } = await import('../src/takeoff/place.js').catch(() => ({}));
  // a boot (rectangular) on a round duct's end: a round-to-rectangular transition back from the end, then the boot
  let j = pipe(one('round'), (x) => { const a = adaptEnd(x, { run: 'M', which: 'end' }, { shape: 'rect', w: 14, d: 14 }); return a.ok ? setEndFitting(x, { run: 'M', which: 'end' }, 'boot_rect') : a; });
  let out = sent(j);
  assert.ok(out.items.some((i) => i.type === 'boot_rect'), 'boot sent');
  assert.ok(out.items.some((i) => /square_to_round|s2r/.test(i.type)), `a square to round sent with it (${out.items.map((i) => i.type)})`);
  assert.equal(j.runs[0].segs.at(-1).size.shape, 'rect');
  // the start end: the duct up to the transition takes the size, the rest keeps its own
  j = pipe(one('rect'), (x) => adaptEnd(x, { run: 'M', which: 'start' }, { shape: 'round', w: 16, d: 16 }));
  assert.equal(j.runs[0].segs[0].size.shape, 'round');
  assert.equal(j.runs[0].segs.at(-1).size.shape, 'rect');
  // a gored elbow (round) on a rectangular end
  j = pipe(one('rect'), (x) => { const a = adaptEnd(x, { run: 'M', which: 'end' }, { shape: 'round', w: 16, d: 16 }); if (!a.ok) return a; const e = addElbow(x, { run: 'M', which: 'end' }, 90); return e.ok ? setFittingType(x, { run: 'M', kind: 'elbow', vtx: e.vtx }, 'gore_elbow') : e; });
  assert.ok(sent(j).items.some((i) => i.type === 'gore_elbow'));
  // a round tee in a rectangular main: round around it, the main back to rectangular after
  j = pipe(one('rect'), (x) => { const a = adaptAround(x, STRAIGHT, [180, 0], { shape: 'round', w: 16, d: 16 }, 40); return a.ok ? addTeeJunction(x, a.ref, a.point, { type: 'round_tee' }) : a; });
  out = sent(j);
  assert.ok(out.items.some((i) => i.type === 'round_tee'), `round tee sent (${out.items.map((i) => i.type)} / ${out.specials.map((s) => s._special)})`);
  assert.equal(out.items.filter((i) => /square_to_round/.test(i.type)).length, 2, 'a transition each side');
  const shapes = j.runs.flatMap((r) => r.segs.map((g) => g.size.shape));
  assert.ok(shapes.includes('round') && shapes.filter((x) => x === 'rect').length >= 2, `rect, round, rect (${shapes})`);
  // a round damper in a rectangular straight
  j = pipe(one('rect'), (x) => { const a = adaptAround(x, STRAIGHT, [180, 0], { shape: 'round', w: 16, d: 16 }, 34); return a.ok ? addAccessory(x, a.ref, a.point, 'round_damper', 12) : a; });
  assert.ok(sent(j).items.some((i) => i.type === 'round_damper'));
  // not enough straight: said, nothing changed
  const r0 = one('rect');
  assert.equal(adaptAround(r0, STRAIGHT, [20, 0], { shape: 'round', w: 16, d: 16 }, 40).ok, false);
  void addOptions; void ADD_TILES;
});

test('round 7: a tee\'s branch when none is typed - a rectangular tee\'s rectangular (half the main\'s width, as deep), a round tee\'s round', async () => {
  const { branchFor } = await import('../src/takeoff/place.js');
  const { branchSize } = await import('../src/takeoff/edit.js');
  const main = { shape: 'rect', w: 18, d: 10 };
  for (const t of ['tee_rect', 'radius_tee', 'offset_tee_rect', 'rect_y_branch', 'cross_rect']) assert.deepEqual(branchFor(t, main), { shape: 'rect', w: 9, d: 10 }, t);
  // a round tee (or a rectangular one on a round main: placed with the duct made rectangular around it) - a round
  assert.deepEqual(branchFor('round_tee', main), branchSize(main));
  assert.deepEqual(branchFor('tee_rect', { shape: 'round', w: 14, d: 14 }), branchSize({ shape: 'round', w: 14, d: 14 }));
  // a 4" branch at the least
  assert.equal(branchFor('tee_rect', { shape: 'rect', w: 6, d: 6 }).w, 4);
});
