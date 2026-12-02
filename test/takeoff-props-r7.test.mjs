// What PROPERTIES changes by hand that it could not before (round 7, a takeoff fixed up by hand over its sheet): a
// line's name (a cut left SA-1b), a damper's mark (MD-1), an air device's own type, CFM, face and neck (a grille the
// schedule the reading found does not have), a duct's end put on a unit, and a rooftop-type unit drawn beside its
// ducts with nothing rising to it standing where it is drawn. Made-up jobs (feet in, inches in the job).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { materialList } from '../src/takeoff/engine.js';
import { renameLine, setAccessoryMark, setDevice, endOnUnit, setEnd, addDevice } from '../src/takeoff/edit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
const solved = (j) => solveHeights(j, { standards: STD }).job;
const model = (j) => buildModel(solved(j), { standards: STD });
const problems = (j) => { const s = solved(j); return runChecks(s, buildModel(s, { standards: STD }), { standards: STD }); };

// a main M with a damper (read as "AD", to check), a branch B tapped on it with a register R1 dropped off its end, a
// return line RR open at its end; type SR (a supply register) on the schedule; a packaged unit U-1 drawn beside the
// building (its long side north-south, nothing rising to it); a fan coil FCU-1 hung in the ceiling
const D = () => normalizeJob({
  job: 'Props', z: { ceil: 10, joist: 14 },
  air_types: { SR: 'SUPPLY REGISTER 24x12, 24x12 neck' },
  runs: [
    { id: 'M', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [[40, 12]], start: { k: 'cap' }, end: { k: 'open' }, acc: [{ xy: [10, 0], type: 'motorized_damper', mark: 'AD', flag: 'the mark was read, its symbol was not: check' }] },
    { id: 'B', sys: 'SA', pts: [[20, 0], [20, -8]], sizes: [[20, 15]], start: { k: 'tap', on: 'M' }, end: { k: 'drop', grille: 'R1' } },
    { id: 'RR', sys: 'RA', pts: [[-20, 10], [-5, 10]], sizes: [[30]], start: { k: 'cap' }, end: { k: 'open' } },
  ],
  terminals: [{ tag: 'R1', type: 'SR', xy: [20, -8], cfm: 450 }],
  units: [{ tag: 'U-1', type: 'RTU', xy: [-30, 10], size: { l: 130, w: 80, h: 18 }, dir: [0, 1] }],
}, { standards: STD });

test('a line renamed: what hangs on it and taps on it go with it; another line\'s name or no name is refused', () => {
  const j = D();
  const res = renameLine(j, 'M', 'sa-1');
  assert.ok(res.ok, res.why);
  assert.ok(run(j, 'SA-1') && !run(j, 'M'), 'capitals, as the reading names lines');
  assert.equal(run(j, 'B').start.on, 'SA-1', 'the branch taps on SA-1');
  assert.equal(run(j, 'SA-1').readAs, 'M', 'what the reading called it is kept (Engine Corrections)');
  assert.ok((j.order || []).some((e) => e.kind === 'run' && e.id === 'SA-1'));
  assert.equal(renameLine(j, 'B', 'SA-1').ok, false, 'two lines, one name');
  assert.equal(renameLine(j, 'B', '  ').ok, false, 'no name');
  assert.equal(renameLine(j, 'B', '#?').ok, false, 'not a name');
  assert.doesNotThrow(() => model(j));
});

test('a damper\'s mark typed: MD-2, and the reading\'s "check" on it goes; none takes it off', () => {
  const j = D();
  assert.ok(setAccessoryMark(j, { run: 'M', kind: 'accessory', acc: 0 }, 'md-2').ok);
  const ac = run(j, 'M').acc[0];
  assert.equal(ac.mark, 'MD-2');
  assert.equal(ac.flag, undefined);
  assert.equal(jobToDesign(j).runs.find((r) => r.id === 'M').acc[0].mark, 'MD-2', 'saved with the takeoff');
  assert.ok(setAccessoryMark(j, { run: 'M', kind: 'accessory', acc: 0 }, '').ok);
  assert.equal(run(j, 'M').acc[0].mark, undefined);
  assert.equal(setAccessoryMark(j, { run: 'M', kind: 'accessory', acc: 3 }, 'MD-1').ok, false, 'no such damper');
});

test('an air device\'s own CFM, face and neck; its type; renamed with the duct dropping to it; saved and read back', () => {
  const j = D();
  // a return grille the schedule does not have, on the return's end: no type, 36x36, 5200 cfm
  j.terminals.push({ tag: 'G-1', kind: 'grille', sys: 'RA', type: '', cfm: null, xy: [-5 * 12, 10 * 12], neck: { shape: 'round', w: 30, d: 30 }, face: null, vd: false, vav: null, feed: null, sheetCfm: null });
  assert.ok(setDevice(j, 'G-1', { face: { shape: 'rect', w: 36, d: 36 }, cfm: 5200 }).ok);
  let g = j.terminals.find((t) => t.tag === 'G-1');
  assert.deepEqual(g.face, { shape: 'rect', w: 36, d: 36 });
  assert.equal(g.cfm, 5200);
  const part = model(j).parts.find((p) => p.tag === 'G-1');
  assert.equal(part.face.w, 36, 'built at its own face');
  // saved: its own face goes with it; read back, the same
  const back = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(j))), { standards: STD });
  g = back.terminals.find((t) => t.tag === 'G-1');
  assert.deepEqual(g.face, { shape: 'rect', w: 36, d: 36 });
  assert.equal(g.cfm, 5200);
  // a register renamed: the branch that drops to it says so
  const rn = setDevice(j, 'R1', { tag: 'sr-1' });
  assert.ok(rn.ok);
  assert.deepEqual(rn.madeKeys, ['terminal:SR-1'], 'built under its new name');
  assert.equal(run(j, 'B').end.grille, 'SR-1');
  assert.ok(j.terminals.some((t) => t.tag === 'SR-1') && !j.terminals.some((t) => t.tag === 'R1'));
  assert.equal(setDevice(j, 'SR-1', { tag: 'G-1' }).ok, false, 'another device\'s tag');
  // a type: its face comes with it; "back to its type" (null)
  assert.ok(setDevice(j, 'G-1', { type: '' }).ok);
  assert.ok(setDevice(j, 'SR-1', { face: { shape: 'rect', w: 24, d: 36 } }).ok);
  assert.ok(setDevice(j, 'SR-1', { face: null }).ok);
  assert.equal(model(j).parts.find((p) => p.tag === 'SR-1').face.w, 24, 'its type\'s 24x12 again');
  // a supply type on a device fed by return duct: refused
  assert.ok(setEnd(j, { run: 'RR', which: 'end' }, 'cap').ok);
  j.collars.push({ grille: 'G-1', run: 'RR', xy: [-5 * 12, 10 * 12] });
  assert.equal(setDevice(j, 'G-1', { type: 'SR' }).ok, false);
  assert.equal(setDevice(j, 'G-1', { cfm: -5 }).ok, false, 'not a CFM');
  assert.equal(setDevice(j, 'G-1', { face: { shape: 'rect', w: 0, d: 12 } }).ok, false, 'not a size');
});

test('a duct\'s end on a unit beside the building: the open end is no problem any more; a tapped end is refused', () => {
  const j = D();
  const open = (k) => problems(k).filter((p) => /RR .*open end/.test(p.text));
  assert.ok(open(j).length, 'the return\'s open end is a problem');
  assert.ok(endOnUnit(j, { run: 'RR', which: 'start' }, 'U-1').ok);
  assert.deepEqual(run(j, 'RR').start, { k: 'unit', tag: 'U-1' });
  assert.equal(endOnUnit(j, { run: 'B', which: 'start' }, 'U-1').ok, false, 'on its main: disconnect it first');
  assert.equal(endOnUnit(j, { run: 'RR', which: 'end' }, 'RTU-9').ok, false, 'no such unit');
  // the line saved and read back still starts on U-1
  const back = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(j))), { standards: STD });
  assert.equal(run(back, 'RR').start.k, 'unit');
  assert.equal(run(back, 'RR').start.tag, 'U-1');
});

test('a rooftop-type unit drawn beside its ducts, nothing rising to it: on a pad where it is drawn, its long side as drawn', () => {
  const j = D();
  const u = model(j).parts.find((p) => p.tag === 'U-1');
  assert.equal(u.kind, 'unit', 'a unit standing where it is drawn - not a rooftop unit up on the roof');
  assert.ok(u.onGrade);
  assert.ok(Math.abs(u.along[1]) > 0.99, 'its 130" side north-south, as drawn');
  assert.equal(u.size.l, 130);
  assert.ok(u.size.h > 24, 'a rooftop unit\'s height (a plan draws none)');
  assert.ok(Math.abs(u.at[2] - u.size.h / 2 - 6) < 1e-6, 'standing on a 6" pad');
  assert.deepEqual(u.ports, [], 'its ducts end on its side: no end of its own to drag onto');
});

test('a register put on a duct by hand: on the duct itself (its collar), fed - no runout, no flex; a diffuser is refused there', () => {
  const j = D();
  const res = addDevice(j, { type: 'SR', xy: [100, 3], cfm: 600, on: { run: 'M', point: [100, 3] } });
  assert.ok(res.ok, res.why);
  const t = j.terminals.find((x) => x.tag === res.tag);
  assert.deepEqual(t.xy, [100, 0], 'on the duct\'s line');
  assert.deepEqual(j.collars.find((c) => c.grille === res.tag), { grille: res.tag, run: 'M', xy: [100, 0] });
  const part = model(j).parts.find((p) => p.tag === res.tag);
  assert.ok(part && Math.abs(part.at[0] - 100) < 1e-6 && Math.abs(part.at[1]) < 1e-6, 'built right under the duct');
  assert.ok(!problems(j).some((p) => p.text.includes(`${res.tag} is not fed`)), 'fed by the duct it is on');
  // a grille of no type takes the duct's system
  const g = addDevice(j, { xy: [-10 * 12, 10 * 12], on: { run: 'RR', point: [-10 * 12, 10 * 12] } });
  assert.ok(g.ok);
  assert.equal(j.terminals.find((x) => x.tag === g.tag).sys, 'RA');
  // a supply register on the return: refused; a diffuser on a duct: refused (flex feeds it)
  assert.equal(addDevice(j, { type: 'SR', xy: [-120, 120], on: { run: 'RR', point: [-120, 120] } }).ok, false);
  j.types.CD = { letter: 'CD', service: 'SA', kind: 'diffuser', face: { shape: 'rect', w: 24, d: 24 }, neck: { shape: 'round', w: 10, d: 10 } };
  assert.equal(addDevice(j, { type: 'CD', xy: [50, 0], on: { run: 'M', point: [50, 0] } }).ok, false);
  // in the ceiling (no duct): as before
  const c = addDevice(j, { type: 'CD', xy: [50, -50] });
  assert.ok(c.ok);
  assert.ok(!j.collars.some((x) => x.grille === c.tag));
});

test('a main fed by a unit at each end: each unit\'s air goes in at its own end (not all of it through one)', async () => {
  const { flows } = await import('../src/takeoff/checks.js');
  // U-1 at the west end, U-2 at the east, 5,000 cfm each; four 2,500 cfm registers on the main
  const j = normalizeJob({
    job: 'Two units', z: { ceil: 10, joist: 14 },
    air_types: { SR: 'SUPPLY REGISTER 24x12, 24x12 neck' },
    runs: [{ id: 'M', sys: 'SA', pts: [[0, 0], [80, 0]], sizes: [[48, 24]], start: { k: 'unit', tag: 'U-1' }, end: { k: 'unit', tag: 'U-2' } }],
    terminals: [10, 30, 50, 70].map((x, i) => ({ tag: `S${i + 1}`, type: 'SR', xy: [x, 0], cfm: 2500 })),
    units: [{ tag: 'U-1', type: 'RTU', xy: [-10, 0], cfm: 5000, size: { l: 100, w: 80, h: 50 }, dir: [0, 1] }, { tag: 'U-2', type: 'RTU', xy: [90, 0], cfm: 5000, size: { l: 100, w: 80, h: 50 }, dir: [0, 1] }],
  }, { standards: STD });
  for (const t of j.terminals) j.collars.push({ grille: t.tag, run: 'M', xy: t.xy });
  // one straight: the most it carries is one unit's 5,000 (not 10,000)
  assert.equal(flows(j).get('M').segs[0], 5000);
  // split at the middle: each half carries its unit's 5,000 at its end
  const k = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(j))), { standards: STD });
  k.runs[0].pts = [[0, 0], [480, 0], [960, 0]];
  k.runs[0].segs = [{ ...k.runs[0].segs[0] }, { ...k.runs[0].segs[0] }];
  assert.deepEqual(flows(k).get('M').segs, [5000, 5000]);
  assert.ok(!problems(j).some((p) => /fpm/.test(p.text) && /10,000/.test(p.sub || '')), 'no 10,000 cfm through either end');
});

test('no ceiling (the duct in sight): nothing hangs below a ceiling, a register sits on its duct; saved and read back', () => {
  const j = D();
  // the main low, 4 ft off the floor, a register on it
  j.runs.find((r) => r.id === 'M').fixedZ = true;
  for (const s of j.runs.find((r) => r.id === 'M').segs) s.z = 54;
  const g = addDevice(j, { type: 'SR', xy: [100, 0], cfm: 450, on: { run: 'M', point: [100, 0] } });
  assert.ok(g.ok);
  assert.ok(problems(j).some((p) => /M .*hangs below the ceiling/.test(p.text)), 'with a 10 ft ceiling: too low');
  j.heights.exposed = true;
  assert.ok(!problems(j).some((p) => /hangs below the ceiling/.test(p.text)), 'no ceiling: nothing below one');
  const part = model(j).parts.find((p) => p.tag === g.tag);
  assert.ok(Math.abs(part.at[2] - (54 - 6 - 2)) < 1e-6, `its face just under the duct (${part.at[2]})`);
  const back = normalizeJob(JSON.parse(JSON.stringify(jobToDesign(j))), { standards: STD });
  assert.equal(back.heights.exposed, true);
});

test('a transition that also rises is made steeper by its own slope (it said "a steeper transition" and could not be)', async () => {
  const { setOffsetAngle } = await import('../src/takeoff/edit.js');
  // 72x12 high, then 56x14 33" lower, 3 ft of room: at the standards' 30° it needs ~58"
  const j = normalizeJob({ job: 't', z: { ceil: 10, joist: 16 }, runs: [{ id: 'T', sys: 'SA', pts: [[0, 0], [10, 0], [13, 0], [20, 0]], sizes: [[72, 12], [56, 14], [56, 14]], start: { k: 'cap' }, end: { k: 'cap' } }] }, { standards: STD });
  const r = run(j, 'T');
  r.fixedZ = true; r.segs[0].z = 168; r.segs[1].z = 135; r.segs[2].z = 135;
  const tr = () => buildModel(j, { standards: STD }).pieces.find((p) => p.run === 'T' && p.kind === 'transition');
  assert.ok(tr().need > 50, `long at the usual slope (${tr().need})`);
  assert.ok(setOffsetAngle(j, { run: 'T', kind: 'transition', vtx: 1 }, 60).ok);
  assert.ok(tr().need < 25, `steeper: shorter (${tr().need})`);
});

test('an air handler up over its risers is listed an air handler, not a rooftop unit', async () => {
  const { materialList } = await import('../src/takeoff/engine.js');
  const j = normalizeJob({ job: 'AHU', z: { ceil: 10, joist: 14 }, runs: [{ id: 'S', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[30, 24]], start: { k: 'riser', tag: 'AHU-3' }, end: { k: 'cap' } }] }, { standards: STD });
  const s = solved(j);
  const rows = materialList(s, buildModel(s, { standards: STD })).filter((r) => r.group === 'Units');
  assert.deepEqual(rows.map((r) => `${r.item} ${r.size}`), ['Air handler AHU-3']);
});

test('a damper\'s mark is on its own row of the takeoff list and goes with it to AlmostCAM', async () => {
  const { materialList } = await import('../src/takeoff/engine.js');
  const { jductcamFromJob } = await import('../src/takeoff/jductcam.js');
  const j = D();
  assert.ok(setAccessoryMark(j, { run: 'M', kind: 'accessory', acc: 0 }, 'md-4').ok);
  const s = solved(j);
  const rows = materialList(s, buildModel(s, { standards: STD })).filter((r) => r.group === 'Accessories');
  assert.ok(rows.some((r) => r.item === 'Motorized damper MD-4' && r.qty === 1), JSON.stringify(rows));
  const out = jductcamFromJob(s, { standards: STD });
  assert.ok(out.specials.some((x) => /MOTORIZED DAMPER MD-4 40x12 in M/i.test(x._special.replace('×', 'x'))), JSON.stringify(out.specials.map((x) => x._special)));
});

test('a damper marked only with what it is (the drawing\'s bare FD) is listed with those put in by hand: one row', async () => {
  const { materialList } = await import('../src/takeoff/engine.js');
  const j = D();
  const m = j.runs.find((r) => r.id === 'M');
  m.acc = [{ s: 60, type: 'fire_damper', len: 12, mark: 'FD' }, { s: 140, type: 'fire_damper', len: 12 }];
  const s = solved(j);
  const rows = materialList(s, buildModel(s, { standards: STD })).filter((r) => /Fire damper/.test(r.item));
  assert.deepEqual(rows.map((r) => [r.item, r.qty]), [['Fire damper', 2]]);
});

test('a duct made round takes a round damper for its rect one; the line made rect again, a rect sleeve (round 7)', async () => {
  const { resize } = await import('../src/takeoff/edit.js');
  const j = normalizeJob({
    job: 'Shapes', z: { ceil: 9, joist: 12 },
    runs: [
      { id: 'M', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
      // a runout read as 6x6 with a rect damper sleeve by its tap, an access door further along
      { id: 'B', sys: 'SA', pts: [[10, 0], [10, -12]], sizes: [[6, 6]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' }, acc: [{ xy: [10, -2], type: 'damper_sleeve_rect', mark: 'VD' }, { xy: [10, -8], type: 'access_door' }] },
    ],
  }, { standards: STD });
  assert.ok(resize(j, { run: 'B', kind: 'line' }, { shape: 'round', w: 6, d: 6 }).ok);
  assert.deepEqual(run(j, 'B').acc.map((a) => a.type), ['round_damper', 'access_door'], 'the damper round, the door as it was');
  assert.equal(run(j, 'B').acc[0].mark, 'VD', 'its mark kept');
  assert.ok(resize(j, { run: 'B', kind: 'line' }, { shape: 'rect', w: 8, d: 6 }).ok);
  assert.equal(run(j, 'B').acc[0].type, 'damper_sleeve_rect');
  // only the stretch that changed: the main's own damper stays
  const k = normalizeJob({
    job: 'Shapes 2', z: { ceil: 9, joist: 12 },
    runs: [{ id: 'L', sys: 'SA', pts: [[0, 0], [10, 0], [10, 10]], sizes: [[12, 8], [12, 8]], start: { k: 'cap' }, end: { k: 'cap' }, acc: [{ xy: [3, 0], type: 'damper_sleeve_rect' }, { xy: [10, 6], type: 'damper_sleeve_rect' }] }],
  }, { standards: STD });
  assert.ok(resize(k, { run: 'L', kind: 'straight', seg: 1 }, { shape: 'round', w: 10, d: 10 }).ok);
  assert.deepEqual(run(k, 'L').acc.map((a) => a.type), ['damper_sleeve_rect', 'round_damper']);
});

test('a damper in a stretch an offset and its tap\'s collar take all of: built on in the next straight, not lost (round 7)', () => {
  // a 6" runout tapped on a main, dropping 15" right after its tap, its damper drawn by the tap
  const j = normalizeJob({
    job: 'No room', z: { ceil: 9, joist: 12 },
    runs: [
      { id: 'M', sys: 'SA', pts: [[0, 0], [0, 20]], sizes: [[16, 10]], zs: [11.4], start: { k: 'cap' }, end: { k: 'cap' } },
      // (its stretch from 1'-4" to 2'-1" all offset: the damper there had no straight)
      { id: 'B', sys: 'SA', pts: [[0, 10], [-1.32, 10], [-2.12, 10], [-14, 10]], sizes: [[6], [6], [6]], zs: [11.56, 11.08, 11.08], start: { k: 'tap', on: 'M' }, end: { k: 'cap' }, acc: [{ xy: [-1.38, 10], type: 'round_damper', mark: 'VD' }] },
    ],
  }, { standards: STD });
  const m = buildModel(j, { standards: STD });
  const acc = m.pieces.filter((p) => p.run === 'B' && p.kind === 'accessory');
  assert.equal(acc.length, 1, 'the damper is built');
  assert.equal(acc[0].seg, 2, 'in the straight after the offset');
  const L = materialList(j, m);
  assert.ok(L.some((r) => r.item === 'Round damper blade' && r.size === '6Ø' && r.qty === 1), JSON.stringify(L.filter((r) => /damper/i.test(r.item))));
  // the straight it is in is still duct: the runout's straight footage, the damper's joint with it (round 7)
  const st = L.find((r) => r.item === 'Straight duct' && r.size === '6Ø');
  const built = m.pieces.filter((p) => p.run === 'B' && (p.kind === 'straight' || p.kind === 'accessory')).reduce((a, p) => a + Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]) / 12, 0);
  assert.ok(Math.abs(st.qty - built) < 0.06, `${st.qty} ft listed, ${built} ft built`);
});
