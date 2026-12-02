// Outside air intakes and roof fans (round 7, a set of small buildings): an intake's duct runs from its wall louver
// (bought, by others) to an open end, a motorized damper in it; an exhaust fan on its roof curb drops its duct through
// the ceiling, open some inches under it, a damper in the bit below the ceiling. The end at a louver, the riser alone's
// foot and what is in it, and a small fan on its riser at its own size. Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { setEnd, endKind, setRiserFoot, addAccessory, setRiserTo, riserAloneOf } from '../src/takeoff/edit.js';
import { materialList } from '../src/takeoff/engine.js';
import { END_WORDS } from '../src/takeoff/place.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
const solved = (j) => solveHeights(j, { standards: STD }).job;
const model = (j) => buildModel(solved(j), { standards: STD });
const checks = (j) => { const s = solved(j); return runChecks(s, buildModel(s, { standards: STD }), { standards: STD }); };
const again = (j) => normalizeJob(jobToDesign(j), { standards: STD });

// an intake: a 14x10 outside air duct 2 ft long from the wall (x 0) into the room, open at its end; a 12x10 exhaust
// fan's duct as a riser alone at (20 ft, 10 ft), the ceiling 10 ft up
const J = () => normalizeJob({
  job: 'Intakes', z: { ceil: 10, joist: 14, exposed: false },
  runs: [
    { id: 'OA-4', sys: 'OA', pts: [[0, 5], [2, 5]], sizes: [[14, 10]], zs: [11], fixed_z: true, start: { k: 'open' }, end: { k: 'open', note: 'Open ended' } },
    { id: 'EA-7', sys: 'EA', pts: [[20, 10], [20.5, 10]], sizes: [[12, 10]], start: { k: 'open', note: 'Open ended' }, end: { k: 'riser', alone: true, note: 'up' } },
  ],
}, { standards: STD });

test('an intake\'s duct at its wall louver: no open end to fix, the louver drawn and listed (by others)', () => {
  const j = J();
  assert.equal(END_WORDS.louver, 'At a louver');
  let res = setEnd(j, { run: 'OA-4', which: 'start' }, 'louver');
  assert.ok(res.ok, res.why);
  assert.deepEqual(run(j, 'OA-4').start, { k: 'open', louver: true });
  assert.equal(endKind(run(j, 'OA-4').start), 'louver');
  const m = model(j);
  const e = m.ends.find((x) => x.run === 'OA-4' && x.which === 'start');
  assert.equal(e.kind, 'louver');
  const lv = m.parts.find((p) => p.kind === 'louver');
  assert.ok(lv && lv.run === 'OA-4' && lv.faceSize.w === 14 && lv.faceSize.d === 10, JSON.stringify(lv));
  assert.ok(lv.dir[0] < -0.99, 'facing out of the duct, to the wall');
  // its face where the duct is drawn to (the wall's outside face), the duct stopping 6" in, at its back
  assert.ok(Math.abs(lv.face[0] - 0) < 0.01 && Math.abs(lv.at[0] - 6) < 0.01, JSON.stringify([lv.face, lv.at]));
  const st = m.pieces.filter((p) => p.run === 'OA-4' && p.kind === 'straight');
  assert.ok(Math.abs(Math.min(...st.map((p) => Math.min(p.a[0], p.b[0]))) - 6) < 0.01, 'the duct from the louver\'s back');
  // the checks: open to a louver (a note), no open end there
  const ps = checks(j);
  assert.ok(ps.some((p) => p.sev === 'info' && /OA-4 is open to a louver/.test(p.text)), JSON.stringify(ps.map((p) => p.text)));
  assert.ok(!ps.some((p) => /OA-4 14×10: open end/.test(p.text)));
  // the takeoff list: the louver with the air devices, by others
  const s = solved(j);
  const list = materialList(s, buildModel(s, { standards: STD }));
  assert.ok(list.some((r) => r.group === 'Air devices' && r.item === 'Louver (by others)' && r.size === '14×10' && r.qty === 1), JSON.stringify(list));
  assert.ok(list.some((r) => r.group === 'Duct' && /^Straight duct/.test(r.item) && r.size === '14×10' && Math.abs(r.qty - 1.5) < 0.01), 'the duct 18" (24" less the louver)');
  // saved and opened again
  assert.deepEqual(run(again(j), 'OA-4').start, { k: 'open', louver: true });
  // made a cap again: no louver
  res = setEnd(j, { run: 'OA-4', which: 'start' }, 'cap');
  assert.ok(res.ok);
  assert.ok(!model(j).parts.some((p) => p.kind === 'louver'));
});

test('a riser alone\'s foot where it stands open: 9" under the ceiling, saved', () => {
  const j = J();
  assert.equal(riserAloneOf(run(j, 'EA-7')), 'end');
  const top0 = model(j).pieces.filter((p) => p.run === 'EA-7' && p.kind === 'straight');
  assert.equal(top0.length, 1);
  assert.ok(Math.abs(top0[0].a[2] - 123) < 0.01, 'just in the ceiling, as before');
  const res = setRiserFoot(j, 'EA-7', 111);
  assert.ok(res.ok, res.why);
  const st = model(j).pieces.filter((p) => p.run === 'EA-7' && p.kind === 'straight');
  assert.equal(Math.min(...st.map((p) => p.a[2])), 111);
  const foot = model(j).ends.find((e) => e.run === 'EA-7' && e.which === 'start');
  assert.ok(Math.abs(foot.at[2] - 111) < 0.01);
  assert.ok(Math.abs(run(again(j), 'EA-7').start.bottom - 111) < 1e-3);
  // made a cap, it stays where it stands
  assert.ok(setEnd(j, { run: 'EA-7', which: 'start' }, 'cap').ok);
  assert.equal(run(j, 'EA-7').start.bottom, 111);
  // only a riser alone has a foot
  assert.equal(setRiserFoot(j, 'OA-4', 100).ok, false);
  assert.ok(setRiserFoot(j, 'EA-7', null).ok);
  assert.equal(run(j, 'EA-7').start.bottom, undefined);
});

test('a damper in a riser alone: where it was put on the riser, the riser cut round it; saved', () => {
  const j = J();
  assert.ok(setRiserFoot(j, 'EA-7', 111).ok);
  // put on the riser 2" under the ceiling (its middle at 118")
  let res = addAccessory(j, { run: 'EA-7', kind: 'straight', seg: 0 }, [20 * 12, 10 * 12, 118], 'motorized_damper', 8);
  assert.ok(res.ok, res.why);
  assert.equal(run(j, 'EA-7').acc[0].z, 118);
  const m = model(j);
  const acc = m.pieces.find((p) => p.run === 'EA-7' && p.kind === 'accessory');
  assert.ok(acc, 'built');
  assert.ok(Math.abs(acc.a[2] - 114) < 0.01 && Math.abs(acc.b[2] - 122) < 0.01, `${acc.a[2]} - ${acc.b[2]}`);
  const st = m.pieces.filter((p) => p.run === 'EA-7' && p.kind === 'straight').map((p) => [p.a[2], p.b[2]]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(st.map((x) => x.map((v) => Math.round(v))), [[111, 114], [122, Math.round(st[1][1])]], JSON.stringify(st));
  // an inch over its foot: at its foot (no sliver of straight under it)
  const n = J();
  assert.ok(setRiserFoot(n, 'EA-7', 111).ok);
  assert.ok(addAccessory(n, { run: 'EA-7', kind: 'straight', seg: 0 }, [20 * 12, 10 * 12, 116], 'motorized_damper', 8).ok);
  const a1 = model(n).pieces.find((p) => p.run === 'EA-7' && p.kind === 'accessory');
  assert.ok(Math.abs(a1.a[2] - 111) < 0.01, `${a1.a[2]}`);
  // listed, with the riser's feet
  const s = solved(j);
  const list = materialList(s, buildModel(s, { standards: STD }));
  assert.ok(list.some((r) => r.group === 'Accessories' && /Motorized damper/.test(r.item) && r.size === '12×10'), JSON.stringify(list));
  assert.ok(Math.abs(run(again(j), 'EA-7').acc[0].z - 118) < 1e-3);
  // put on with no height (from the plan): just over its foot
  const k = J();
  assert.ok(addAccessory(k, { run: 'EA-7', kind: 'straight', seg: 0 }, [20 * 12, 10 * 12], 'motorized_damper', 8).ok);
  const a2 = model(k).pieces.find((p) => p.run === 'EA-7' && p.kind === 'accessory');
  assert.ok(Math.abs(a2.a[2] - 123) < 0.01, 'from the foot up');
  // on a level duct the height is not kept
  const l = J();
  assert.ok(addAccessory(l, { run: 'OA-4', kind: 'straight', seg: 0 }, [12, 60, 130], 'motorized_damper', 8).ok);
  assert.equal(run(l, 'OA-4').acc[0].z, undefined);
});

test('an exhaust fan on its riser stands on the roof at a fan\'s size, not a rooftop unit\'s', () => {
  const j = J();
  const res = setRiserTo(j, { run: 'EA-7', which: 'end' }, 'EF-9');
  assert.ok(res.ok, res.why);
  const m = model(j);
  const f = m.parts.find((p) => p.tag === 'EF-9');
  assert.ok(f, JSON.stringify(m.parts.map((p) => [p.kind, p.tag])));
  assert.deepEqual(f.size, { l: 24, w: 24, h: 18 });
  const s = solved(j);
  const list = materialList(s, buildModel(s, { standards: STD }));
  assert.ok(list.some((r) => r.group === 'Units' && /Exhaust fan/.test(r.item) && r.size === 'EF-9'), JSON.stringify(list.filter((r) => r.group === 'Units')));
});

test('a damper in a riser alone moved up or down it; one in a level duct slides along it instead', async () => {
  const { setAccessoryZ } = await import('../src/takeoff/edit.js');
  const j = J();
  assert.ok(addAccessory(j, { run: 'EA-7', kind: 'straight', seg: 0 }, [20 * 12, 10 * 12, 130], 'motorized_damper', 8).ok);
  assert.ok(setAccessoryZ(j, { run: 'EA-7', kind: 'accessory', acc: 0 }, 140).ok);
  const a = model(j).pieces.find((p) => p.run === 'EA-7' && p.kind === 'accessory');
  assert.ok(Math.abs((a.a[2] + a.b[2]) / 2 - 140) < 0.01);
  assert.ok(setAccessoryZ(j, { run: 'EA-7', kind: 'accessory', acc: 0 }, null).ok);
  assert.equal(run(j, 'EA-7').acc[0].z, undefined);
  assert.ok(addAccessory(j, { run: 'OA-4', kind: 'straight', seg: 0 }, [12, 60], 'motorized_damper', 8).ok);
  assert.equal(setAccessoryZ(j, { run: 'OA-4', kind: 'accessory', acc: 0 }, 100).ok, false);
});

test('a takeoff with every run deleted, saved over its sheet, opens again to draw on (it was "not a takeoff file")', async () => {
  const { deletePieces } = await import('../src/takeoff/edit.js');
  const j = normalizeJob({
    job: 'Emptied', z: { ceil: 10, joist: 14 },
    sheet: { name: 'M-4', page: 3, scale: '1/4" = 1\'-0"', origin_pt: [0, 0], pt_per_ft: 18, file: 'Set.pdf' },
    runs: [{ id: 'SA-1', sys: 'SA', pts: [[0, 0], [10, 0]], sizes: [[12, 10]], start: { k: 'open' }, end: { k: 'open' } }],
  }, { standards: STD });
  assert.ok(deletePieces(j, [{ run: 'SA-1', kind: 'line' }]).ok);
  assert.equal(j.runs.length, 0);
  const saved = jobToDesign(j);
  const back = normalizeJob(saved, { standards: STD });
  assert.equal(back.runs.length, 0);
  assert.equal(back.sheet?.name, 'M-4');
  // (still: something that is no takeoff at all is refused)
  assert.throws(() => normalizeJob({ runs: [] }, { standards: STD }), /Not a takeoff file/);
});
