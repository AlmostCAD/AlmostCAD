// A sheet is one takeoff (round 9): a sheet's plan views put together where they are drawn, at their scale; views at
// another scale on the same sheet are a takeoff of their own. Made-up sheets only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetGroups, sheetDesign, forJdcad } from '../src/jdtakeoff/engine/exports.js';
import { sheetChoices } from '../src/jdtakeoff/ui/model.js';

const plan = (title, region, { page = 3, ppf = 9, sheet = 'M-101', mark = '' } = {}) => ({
  page, sheet, sheetTitle: 'HVAC - FLOOR PLAN - AREAS A AND B', ptPerFt: ppf, region, frame: { shown: [1, 0, 0, 1, 0, 0] },
  view: { title, mark, scale: ppf === 9 ? '1/8" = 1\'-0"' : '1/4" = 1\'-0"' }, devices: [], runs: [],
});
const design = (p, runs, extra = {}) => ({
  job: `${p.sheet} ${p.view.title}`, job_no: '', rev: '', engine: 'test', source: 'set.pdf', ref: '',
  sheet: { name: p.sheet, file: 'set.pdf', page: p.page, scale: p.view.scale, origin_pt: [Math.floor(p.region[0]), Math.floor(p.region[1])], pt_per_ft: p.ptPerFt, view_pt: p.region },
  scope: { drawing: p.sheet }, air_types: { A: { kind: 'diffuser' } }, runs, vavs: [], collars: [], rooms: [['101', 'OFFICE', 2, 3]],
  schedules: { vav: [] }, flags: ['2 short pieces left out.', '1 duct run needs a look (a size not labeled, or carried from a neighbor).'],
  terminals: [{ tag: 'A-1', xy: [5, 5], run: runs[0]?.id }], ...extra,
});
const run = (id, pts, ext = {}) => ({ id, sys: id.split('-')[0], pts, sizes: [[12, 10]], zs: [], start: { k: 'cap' }, end: { k: 'cap' }, confidence: 'confirmed', ...ext });

test('sheetGroups: one group a sheet, a view at another scale on it a group of its own', () => {
  const ps = [plan('AREA A', [0, 40, 900, 1500]), plan('AREA B', [900, 40, 1800, 1500]), plan('ENLARGED', [0, 40, 600, 600], { page: 4, ppf: 18 }), plan('PLAN', [0, 40, 600, 600], { page: 4, ppf: 9 }), plan('DETAIL PLAN', [600, 40, 1200, 600], { page: 4, ppf: 18 })];
  assert.deepEqual(sheetGroups(ps).map((g) => [g.page, g.ppf, g.plans]), [[3, 9, [0, 1]], [4, 18, [2, 4]], [4, 9, [3]]]);
});

test('sheetDesign: the views where they are drawn, names numbered on, references kept, notes said with the view', () => {
  const a = plan('AREA A', [0, 40.4, 900, 1500]), b = plan('AREA B', [900.6, 40, 1800, 1500]);
  const da = design(a, [run('SA-1', [[1, 1], [10, 1]]), run('SA-2', [[5, 1], [5, 8]], { start: { k: 'tap', on: 'SA-1' }, note: 'taps SA-1' })]);
  const db = design(b, [run('SA-1', [[2, 2], [20, 2]]), run('SA-2', [[8, 2], [8, 9]], { start: { k: 'tap', on: 'SA-1' }, note: 'taps SA-1', confidence: 'review' }), run('RA-1', [[0, 0], [3, 0]])]);
  const s = sheetDesign([{ plan: a, design: da }, { plan: b, design: db }], { file: 'set.pdf' });
  assert.equal(s.job, 'M-101 HVAC - FLOOR PLAN - AREAS A AND B');
  assert.deepEqual(s.runs.map((r) => r.id), ['SA-1', 'SA-2', 'SA-3', 'SA-4', 'RA-1']);
  // area B's tap still taps area B's main (renamed with it), its note too
  assert.deepEqual(s.runs[3].start, { k: 'tap', on: 'SA-3' });
  assert.equal(s.runs[3].note, 'taps SA-3');
  // area B moved over by its corner on the sheet: (900 - 0) / 9 = 100 ft; both corners at y 40 (floors)
  assert.deepEqual(s.runs[2].pts, [[102, 2], [120, 2]]);
  assert.deepEqual(s.runs[0].pts, [[1, 1], [10, 1]]);
  assert.deepEqual(s.rooms.map((r) => r.slice(0, 4)), [['101', 'OFFICE', 2, 3], ['101', 'OFFICE', 102, 3]]);
  assert.deepEqual(s.terminals.map((t) => [t.tag, t.xy, t.run]), [['A-1', [5, 5], 'SA-1'], ['A-2', [105, 5], 'SA-3']]);
  // the sheet: placed at the views' common corner, the whole sheet drawn (no view box)
  assert.deepEqual(s.sheet.origin_pt, [0, 40]);
  assert.equal(s.sheet.view_pt, undefined);
  assert.equal(s.sheet.pt_per_ft, 9);
  // each view's notes said with its name; one count of runs to look at for the sheet
  assert.deepEqual(s.flags, ['AREA A: 2 short pieces left out.', 'AREA B: 2 short pieces left out.', '1 duct run needs a look (a size not labeled, or carried from a neighbor).']);
  // what the views share comes once
  assert.deepEqual(s.air_types, da.air_types);
  // and AlmostCAD gets it whole
  assert.equal(forJdcad(s, {}).runs.length, 5);
});

test('sheetDesign: one view is its own design, with the whole sheet under it', () => {
  const a = plan('AREA A', [0, 40, 900, 1500]);
  const da = design(a, [run('SA-1', [[1, 1], [10, 1]])]);
  const s = sheetDesign([{ plan: a, design: da }]);
  assert.equal(s.job, da.job);
  assert.deepEqual(s.runs, da.runs);
  assert.equal(s.sheet.view_pt, undefined);
  assert.equal(da.sheet.view_pt.length, 4, 'the design itself is left as it was');
});

test('sheetChoices: a send offers sheets, each with its views counted together', () => {
  const ps = [plan('AREA A', [0, 40, 900, 1500]), plan('AREA B', [900, 40, 1800, 1500]), plan('PLAN', [0, 40, 600, 600], { page: 4, sheet: 'M-102' })];
  const result = { plans: ps };
  const designs = ps.map((p, i) => design(p, i === 1 ? [run('SA-1', [[0, 0], [1, 0]]), run('SA-2', [[0, 1], [1, 1]])] : [run('SA-1', [[0, 0], [1, 0]])]));
  const c = sheetChoices(result, designs);
  assert.deepEqual(c.map((x) => [x.i, x.plans, x.runs, x.devices]), [[0, [0, 1], 3, 2], [1, [2], 1, 1]]);
  assert.equal(c[0].label, 'M-101 · HVAC - FLOOR PLAN - AREAS A AND B (2 plan views, 1/8" = 1\'-0")');
  assert.equal(c[1].label, 'M-102 · PLAN (1/8" = 1\'-0")');
});
