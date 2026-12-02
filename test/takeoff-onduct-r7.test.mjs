// A register or grille already in the takeoff put on a duct (round 7: a return grille the reading left beside its duct,
// or one whose duct end was made a riser, could go on a duct only as a new one - Air Device's click on a duct). Its
// collar on the duct, no runout or flex; what fed it before lets go; a diffuser is fed by flex instead. Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { deviceOnDuct, setCollarMount, setEnd, setDeviceWall, drawDuct, flexTo, setRunout, setDevice } from '../src/takeoff/edit.js';
import { materialList } from '../src/takeoff/engine.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
const dev = (j, tag) => j.terminals.find((t) => t.tag === tag);
const solved = (j) => solveHeights(j, { standards: STD }).job;
const model = (j) => buildModel(solved(j), { standards: STD });
const checks = (j) => { const s = solved(j); return runChecks(s, buildModel(s, { standards: STD }), { standards: STD }); };
const list = (j) => { const s = solved(j); return materialList(s, buildModel(s, { standards: STD })); };
const again = (j) => normalizeJob(jobToDesign(j), { standards: STD });

// a 24x12 return main RA-7 along y 10 ft; a ceiling return grille I-4 beside it, on nothing; a return branch RA-8 off
// its end dropping to sidewall grille J-2; a supply line SA-4 along y 20 ft with a diffuser A-6 by it; a sidewall supply
// register F-3 a foot and a half north of SA-4
const J = () => normalizeJob({
  job: 'On a duct', z: { ceil: 9, joist: 12 },
  air_types: { A: 'TITUS TMS 24x24, 8" neck', F: 'TITUS 301FL 14x10, 12x8 neck, supply grille', I: 'TITUS PAR 14x8, 12x6 neck, return', J: 'TITUS 355FL 38x12, 36x10 neck, return' },
  runs: [
    { id: 'RA-7', sys: 'RA', pts: [[0, 10], [20, 10]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'open' } },
    { id: 'RA-8', sys: 'RA', pts: [[30, 10], [30, 14]], sizes: [[36, 10]], start: { k: 'cap' }, end: { k: 'drop', grille: 'J-2' } },
    { id: 'SA-4', sys: 'SA', pts: [[0, 20], [20, 20]], sizes: [[14, 10]], start: { k: 'cap' }, end: { k: 'cap' } },
  ],
  terminals: [
    { tag: 'I-4', type: 'I', sys: 'RA', xy: [8, 12], cfm: 170 },
    { tag: 'J-2', type: 'J', sys: 'RA', xy: [30, 14], cfm: 1000 },
    { tag: 'A-6', type: 'A', xy: [5, 22], cfm: 150 },
    { tag: 'F-3', type: 'F', sys: 'SA', xy: [12, 21.5], cfm: 200 },
  ],
}, { standards: STD });

test('a return grille beside its duct put on it: its collar where the duct was clicked, no runout or flex', () => {
  const j = J();
  assert.equal(dev(j, 'I-4').kind, 'grille');
  assert.ok(checks(j).some((p) => p.key === 'grille:I-4'), 'on nothing it is not connected');
  const res = deviceOnDuct(j, 'I-4', { run: 'RA-7', point: [8.3 * 12, 10.4 * 12] });
  assert.ok(res.ok, res.why);
  // (a ceiling grille: under the duct, the side it was drawn on kept for On Duct Side)
  assert.deepEqual(j.collars.filter((c) => c.grille === 'I-4'), [{ grille: 'I-4', run: 'RA-7', xy: [8.3 * 12, 120], drawnSide: 1 }]);
  assert.deepEqual(dev(j, 'I-4').xy, [8.3 * 12, 120], 'on the duct, where it was clicked along it');
  assert.equal(dev(j, 'I-4').feed, null);
  assert.ok(!checks(j).some((p) => p.key === 'grille:I-4'), 'connected now');
  // AlmostCAD's model: the grille right under the duct, its neck up into it
  const m = model(j);
  const g = m.parts.find((p) => p.kind === 'grille' && p.tag === 'I-4');
  assert.ok(g?.collar, 'built on its collar');
  assert.ok(Math.abs(g.at[0] - 99.6) < 0.01 && Math.abs(g.at[1] - 120) < 0.01, `under the duct (${g.at})`);
  assert.ok(!m.parts.some((p) => p.kind === 'flex' && p.tag === 'I-4'), 'no flex');
  // saved and opened again, it is still on the duct
  const k = again(j);
  assert.deepEqual(k.collars.find((c) => c.grille === 'I-4')?.run, 'RA-7');
  // stood on the duct's side: the side it was drawn on (north of RA-7), not the duct's left by chance
  assert.equal(k.collars.find((c) => c.grille === 'I-4').drawnSide, 1);
  const j3 = J();
  dev(j3, 'I-4').xy = [8 * 12, 8 * 12];
  assert.ok(deviceOnDuct(j3, 'I-4', { run: 'RA-7', point: [96, 120] }).ok);
  assert.ok(setCollarMount(j3, 'I-4', 'side').ok);
  assert.equal(j3.collars.find((c) => c.grille === 'I-4').side, -1, 'drawn south of the east-running main: its right');
});

test('a supply register on its duct; a diffuser under its duct on a collar (an exposed duct\'s duct mounted diffusers), never on its side', () => {
  const j = J();
  assert.equal(dev(j, 'F-3').kind, 'grille', 'a supply grille of the schedule is a register');
  assert.ok(deviceOnDuct(j, 'F-3', { run: 'SA-4', point: [144, 240] }).ok);
  assert.equal(j.collars.find((c) => c.grille === 'F-3')?.run, 'SA-4');
  assert.ok(!checks(j).some((p) => p.key === 'fed:F-3' || p.key === 'grille:F-3'), 'not unfed');
  // (round 7) a diffuser: under the duct on its collar - fed by it, its collar listed and sent to AlmostCAM
  const res = deviceOnDuct(j, 'A-6', { run: 'SA-4', point: [60, 240] });
  assert.ok(res.ok, res.why);
  assert.deepEqual(j.collars.find((c) => c.grille === 'A-6'), { grille: 'A-6', run: 'SA-4', xy: [60, 240] }, 'under it, whatever side it was drawn');
  assert.ok(!checks(j).some((p) => p.key === 'fed:A-6'), 'fed by its duct');
  const d = model(j).parts.find((p) => p.tag === 'A-6');
  assert.equal(d.kind, 'diffuser');
  assert.ok(d.collar && Math.abs(d.at[0] - 60) < 0.01 && Math.abs(d.at[1] - 240) < 0.01, 'right under the duct');
  assert.ok(!model(j).parts.some((p) => p.kind === 'flex' && p.tag === 'A-6'), 'no flex');
  assert.ok(list(j).some((r) => r.item === 'Tap collar' && r.size === '8Ø'), 'its 8Ø collar listed');
  assert.match(setCollarMount(j, 'A-6', 'side').why, /A-6 is a diffuser: it goes under its duct/);
});

test('a grille goes only on a duct of its own system', () => {
  const j = J();
  const res = deviceOnDuct(j, 'I-4', { run: 'SA-4', point: [96, 240] });
  assert.equal(res.ok, false);
  assert.match(res.why, /I-4 is return and SA-4 is supply/i);
  assert.ok(!j.collars.some((c) => c.grille === 'I-4'));
});

test('a grille a branch dropped to, put on the main: the branch lets go of it, its end left open to fix', () => {
  const j = J();
  const res = deviceOnDuct(j, 'J-2', { run: 'RA-7', point: [180, 120] });
  assert.ok(res.ok, res.why);
  assert.match(res.why, /J-2 was fed from RA-8: it is on RA-7 now/);
  assert.equal(run(j, 'RA-8').end.k, 'open');
  assert.match(run(j, 'RA-8').end.note, /was J-2's drop/);
  assert.equal(j.collars.filter((c) => c.grille === 'J-2').length, 1);
  // moved along the main again: one collar, where it was put last
  assert.ok(deviceOnDuct(j, 'J-2', { run: 'RA-7', point: [200, 118] }).ok);
  assert.deepEqual(j.collars.filter((c) => c.grille === 'J-2'), [{ grille: 'J-2', run: 'RA-7', xy: [200, 120] }]);
});

test('the list counts a grille on its duct as an air device, with no flex or runout for it', () => {
  const j = J();
  deviceOnDuct(j, 'I-4', { run: 'RA-7', point: [96, 120] });
  const L = list(j);
  assert.deepEqual(L.filter((r) => r.group === 'Air devices').map((r) => `${r.item} ${r.size} x${r.qty}`).sort(), ['Diffuser type A 24×24 TMS x1', 'Return grille type I 14×8 PAR x1', 'Return grille type J 38×12 355FL x1', 'Supply grille type F 14×10 301FL x1']);
  assert.ok(L.some((r) => r.item === 'Return grille type I' && r.qty === 1));
  // its collar into the duct, made with the duct: a tap collar of its neck's size
  assert.deepEqual(L.filter((r) => r.item === 'Tap collar').map((r) => [r.size, r.qty]), [['12×6', 1]]);
  assert.ok(!L.some((r) => /flex|spin-in/i.test(r.item) && r.qty > 0 && /return/i.test(r.group)), 'no flex for a return');
});

test('a sidewall register on its duct\'s side: standing up, facing out, on a collar; the other side; back in the ceiling', () => {
  const j = J();
  assert.ok(deviceOnDuct(j, 'F-3', { run: 'SA-4', point: [144, 240] }).ok);
  // (round 7) a sidewall register drawn beside its duct stands on that side at once: north of SA-4 (its left)
  assert.equal(j.types.F.mount, 'side', 'a 301FL reads as a sidewall register');
  assert.deepEqual(dev(j, 'F-3').xy, [144, 240]);
  assert.deepEqual(j.collars.find((c) => c.grille === 'F-3'), { grille: 'F-3', run: 'SA-4', xy: [144, 240], mount: 'side', side: 1 });
  // On Duct Side: as it is
  assert.ok(setCollarMount(j, 'F-3', 'side').ok);
  assert.deepEqual(j.collars.find((c) => c.grille === 'F-3'), { grille: 'F-3', run: 'SA-4', xy: [144, 240], mount: 'side', side: 1 });
  const s = solved(j);
  const g = buildModel(s, { standards: STD }).parts.find((p) => p.kind === 'grille' && p.tag === 'F-3');
  assert.deepEqual(g.mount.dir.map((v) => v + 0), [0, 1, 0], 'facing north, out of the duct');
  const z = s.runs.find((r) => r.id === 'SA-4').segs[0].z;
  assert.ok(Math.abs(g.at[0] - 144) < 0.01 && Math.abs(g.at[1] - (240 + 7 + 4)) < 0.01 && Math.abs(g.at[2] - z) < 0.01, `on the duct's north side, 4" out, at the duct's middle (${g.at})`);
  // the other side
  assert.ok(setCollarMount(j, 'F-3', 'flip').ok);
  assert.deepEqual(model(j).parts.find((p) => p.kind === 'grille' && p.tag === 'F-3').mount.dir.map((v) => v + 0), [0, -1, 0]);
  // saved and opened again, still on the south side
  const k = again(j);
  assert.deepEqual(k.collars.find((c) => c.grille === 'F-3'), { grille: 'F-3', run: 'SA-4', xy: [144, 240], mount: 'side', side: -1 });
  // the list: the register and its 12x8 collar
  const L = list(j);
  assert.ok(L.some((r) => r.item === 'Supply grille type F' && r.qty === 1));
  assert.deepEqual(L.filter((r) => r.item === 'Tap collar').map((r) => [r.size, r.qty]), [['12×8', 1]]);
  // back in the ceiling (the side it stood on kept for standing it up again)
  assert.ok(setCollarMount(j, 'F-3', 'ceiling').ok);
  assert.deepEqual(j.collars.find((c) => c.grille === 'F-3'), { grille: 'F-3', run: 'SA-4', xy: [144, 240], drawnSide: -1 });
  assert.equal(model(j).parts.find((p) => p.kind === 'grille' && p.tag === 'F-3').mount, undefined, 'under the duct');
  // a grille drawn beside the duct, stood on its side: the side it is drawn on
  const j2 = J();
  j2.collars.push({ grille: 'F-3', run: 'SA-4', xy: [144, 240] });
  dev(j2, 'F-3').xy = [144, 222];
  assert.ok(setCollarMount(j2, 'F-3', 'side').ok);
  assert.equal(j2.collars.find((c) => c.grille === 'F-3').side, -1, 'south of an east-running duct: its right');
  assert.equal(setCollarMount(j2, 'I-4', 'side').ok, false, 'one on no collar');
});

test('a line\'s end dropping to a grille made a riser (its Start or End row): the grille lets go, to be put on a duct', () => {
  const j = J();
  const res = setEnd(j, { run: 'RA-8', which: 'end' }, 'riser');
  assert.ok(res.ok, res.why);
  assert.equal(res.why, 'J-2 lets go of RA-8: it is not connected now');
  assert.deepEqual(run(j, 'RA-8').end, { k: 'riser', note: 'up' });
  assert.ok(checks(j).some((p) => p.key === 'grille:J-2'), 'J-2 shows as not connected');
  assert.ok(deviceOnDuct(j, 'J-2', { run: 'RA-8', point: [360, 150] }).ok);
  assert.ok(!checks(j).some((p) => p.key === 'grille:J-2'));
});

test('a grille in a wall opening, no duct, a fire damper behind it (an electrical room\'s relief grille)', () => {
  const j = J();
  assert.ok(checks(j).some((p) => p.key === 'grille:I-4'), 'on nothing: not connected');
  const res = setDeviceWall(j, 'I-4', 'wallfd');
  assert.ok(res.ok, res.why);
  assert.equal(dev(j, 'I-4').wall, true);
  assert.equal(dev(j, 'I-4').fd, true);
  assert.ok(!checks(j).some((p) => p.key === 'grille:I-4'), 'in a wall it needs no duct');
  // standing up in the wall under the ceiling, facing east unturned; turned, the way it is turned
  const g = model(j).parts.find((p) => p.kind === 'grille' && p.tag === 'I-4');
  assert.ok(g.wall && g.fd);
  assert.deepEqual(g.mount.dir, [1, 0, 0]);
  assert.equal(g.at[2], 108 - 6 - 4, 'its middle 6" + half its face under the 9 ft ceiling');
  dev(j, 'I-4').rot = 180;
  assert.ok(Math.abs(model(j).parts.find((p) => p.kind === 'grille' && p.tag === 'I-4').mount.dir[0] + 1) < 1e-9, 'turned: facing west');
  // the list: the grille and its fire damper (its neck's size); no collar
  const L = list(j);
  assert.ok(L.some((r) => r.item === 'Return grille type I' && r.qty === 1));
  assert.deepEqual(L.filter((r) => r.item === 'Fire damper').map((r) => [r.group, r.size, r.qty]), [['Accessories', '12×6', 1]]);
  assert.ok(!L.some((r) => r.item === 'Tap collar'));
  // saved and opened again
  const k = again(j);
  assert.equal(dev(k, 'I-4').wall, true);
  assert.equal(dev(k, 'I-4').fd, true);
  // without the damper; then ducted again (put on a duct: it is not in a wall any more)
  assert.ok(setDeviceWall(j, 'I-4', 'wall').ok);
  assert.equal(dev(j, 'I-4').fd, undefined);
  assert.ok(!list(j).some((r) => r.item === 'Fire damper'));
  assert.ok(deviceOnDuct(j, 'I-4', { run: 'RA-7', point: [96, 120] }).ok);
  assert.equal(dev(j, 'I-4').wall, undefined);
  // a grille a branch drops to, put in a wall: the branch lets go; a diffuser does not go in a wall
  const r2 = setDeviceWall(j, 'J-2', 'wall');
  assert.equal(r2.why, 'J-2 let go of RA-8: it is in a wall, no duct');
  assert.equal(run(j, 'RA-8').end.k, 'open');
  assert.match(setDeviceWall(j, 'A-6', 'wall').why, /A-6 is a diffuser/);
});

test('a grille in a wall whose opening is bigger than its type\'s neck: CHECK says the opening (or fire damper), not a duct', () => {
  const j = J();
  assert.ok(setDeviceWall(j, 'I-4', 'wallfd').ok);
  // the section's 12x10 sleeve, the schedule's type I has a 12x6 neck
  assert.ok(setDevice(j, 'I-4', { neck: { shape: 'rect', w: 12, d: 10 } }).ok);
  const p = checks(j).find((x) => x.key === 'neck:I-4');
  assert.equal(p.text, 'I-4: 12×10 fire damper on a 12×6 neck');
  assert.equal(p.sub, 'The fire damper in the wall is bigger than type I\'s neck');
  assert.deepEqual(list(j).filter((r) => r.item === 'Fire damper').map((r) => r.size), ['12×10'], 'the damper the size of the opening');
  assert.ok(setDeviceWall(j, 'I-4', 'wall').ok);
  const q = checks(j).find((x) => x.key === 'neck:I-4');
  assert.equal(q.text, 'I-4: 12×10 wall opening on a 12×6 neck');
  assert.equal(q.sub, 'The opening in the wall is bigger than type I\'s neck');
});

test('a duct drawn to a grille bigger than its neck: CHECK asks for a transition onto it or a bigger grille', () => {
  const j = J();
  // a 12x12 exhaust drawn to I-4 (type I: a 12x6 neck), I-4 on its end
  j.runs.push({ ...run(j, 'RA-8'), id: 'EA-9', sys: 'EA', pts: [[60, 144], [96, 144]], segs: [{ size: { shape: 'rect', w: 12, d: 12 } }], start: { k: 'cap' }, end: { k: 'drop', grille: 'I-4', mount: 'end' }, acc: [] });
  dev(j, 'I-4').xy = [96, 144];
  const p = checks(j).find((x) => x.key === 'neck:I-4');
  assert.equal(p?.text, 'I-4: 12×12 duct on a 12×6 neck');
  assert.equal(p.sub, 'EA-9\'s end is bigger than I-4\'s neck: a transition onto it, or a bigger grille?');
  assert.deepEqual(p.items, ['terminal:I-4', 'run:EA-9']);
  // its own neck made the duct's (the bigger grille): nothing more to say about the duct, the schedule's neck is
  assert.ok(setDevice(j, 'I-4', { neck: { shape: 'rect', w: 12, d: 12 } }).ok);
  assert.equal(checks(j).find((x) => x.key === 'neck:I-4')?.text, 'I-4: 12×12 collar on a 12×6 neck');
  // a 36x10 return dropping to J-2's 36x10 neck fits
  assert.ok(!checks(j).some((x) => x.key === 'neck:J-2'));
});

test('a grille in a wall says its own system: a return grille type passing air into a room is listed a transfer grille', () => {
  const j = J();
  assert.ok(setDeviceWall(j, 'I-4', 'wallfd').ok);
  const res = setDevice(j, 'I-4', { sys: 'TA' });
  assert.ok(res.ok, res.why);
  assert.equal(dev(j, 'I-4').sys, 'TA');
  assert.ok(list(j).some((r) => r.item === 'Transfer grille type I' && r.qty === 1));
  assert.ok(!list(j).some((r) => r.item === 'Return grille type I'));
  assert.equal(dev(again(j), 'I-4').sys, 'TA', 'saved and opened again');
  // another grille type keeps it transfer (schedules have no transfer type); a diffuser is supply; a ducted grille is its duct's
  assert.ok(setDevice(j, 'I-4', { type: 'J' }).ok);
  assert.equal(dev(j, 'I-4').sys, 'TA');
  assert.equal(setDevice(j, 'I-4', { sys: 'SA' }).why, 'A grille on no duct is return, exhaust or transfer');
  assert.equal(setDevice(j, 'A-6', { sys: 'TA' }).why, 'A-6 is a diffuser: it is supply');
  assert.equal(setDevice(j, 'J-2', { sys: 'TA' }).why, 'J-2 is on return duct: it takes the duct\'s system');
  assert.ok(setDevice(j, 'J-2', { sys: 'RA' }).ok, 'its own system again: nothing to refuse');
});

test('a branch drawn to a sidewall register a hair off its line runs square to it, the register onto its end', () => {
  const j = J();
  // F-3 (a 301FL) half an inch off the branch's line: tapped on SA-4, south 18", then west to F-3
  dev(j, 'F-3').xy = [100, 220.5];
  const res = drawDuct(j, [[160, 240], [160, 220], [100, 220.5]], { size: { shape: 'rect', w: 6, d: 6 }, sys: 'SA', from: { run: 'SA-4', point: [160, 240] }, to: { terminal: 'F-3' } });
  assert.ok(res.ok, res.why);
  const r = run(j, res.made[0]);
  assert.deepEqual(r.pts.map((p) => p.map((v) => Math.round(v * 1000) / 1000)), [[160, 240], [160, 220], [100, 220]], 'square: west along y 220');
  assert.equal(r.end.k, 'drop');
  assert.equal(r.end.mount, 'end', 'a sidewall register on the duct\'s end');
  assert.deepEqual(dev(j, 'F-3').xy, [100, 220], 'the register on the end');
  // well off the line (more than half the duct's width): a stretch to it as it was clicked
  const k = J();
  dev(k, 'F-3').xy = [100, 226];
  const r2 = drawDuct(k, [[160, 240], [160, 220], [100, 226]], { size: { shape: 'rect', w: 6, d: 6 }, sys: 'SA', from: { run: 'SA-4', point: [160, 240] }, to: { terminal: 'F-3' } });
  assert.deepEqual(run(k, r2.made[0]).pts.at(-1), [100, 226]);
});

test('a diffuser fed by hand gets a hard runout and its volume damper (the drawing\'s round runouts with dampers)', () => {
  const j = J();
  // A-6 at (5, 22) ft by SA-4 (14x10 along y 20 ft): flexed from the duct at x 5 ft - flex only
  assert.ok(flexTo(j, 'A-6', { run: 'SA-4', point: [60, 240] }).ok);
  assert.deepEqual(dev(j, 'A-6').feed.path, []);
  const flexOnly = list(j).find((r) => r.item === 'Flex').qty;
  // a 1'-6" hard runout straight out from the duct (north, toward the diffuser), the flex from its end
  assert.ok(setRunout(j, 'A-6', 18).ok);
  const f = dev(j, 'A-6').feed;
  assert.deepEqual(f.path, [[60, 240 + 7 + 18]]);
  assert.equal(f.flex, undefined, 'a runout, as the reading\'s');
  const m = model(j);
  const flex = m.parts.find((p) => p.kind === 'flex' && p.tag === 'A-6');
  assert.ok(Math.abs(flex.runout - 18) < 0.01, `18" of runout (${flex.runout})`);
  assert.ok(list(j).find((r) => r.item === 'Flex').qty < flexOnly, 'less flex');
  assert.ok(m.pieces.some((p) => p.key === 'terminal:A-6' && p.kind === 'straight'), 'the runout is round duct');
  // its volume damper
  assert.ok(setDevice(j, 'A-6', { vd: true }).ok);
  assert.equal(list(j).filter((r) => r.item === 'Volume damper').reduce((a, r) => a + r.qty, 0), 1);
  // saved and opened again
  const k = again(j);
  assert.ok(Math.abs(dev(k, 'A-6').feed.path[0][1] - 265) < 0.01 && dev(k, 'A-6').feed.path.length === 1);
  assert.equal(dev(k, 'A-6').vd, true);
  // back to flex only
  assert.ok(setRunout(j, 'A-6', 0).ok);
  assert.deepEqual(dev(j, 'A-6').feed.path, []);
  assert.equal(dev(j, 'A-6').feed.flex, true);
  // nothing feeding it: no runout, no damper
  assert.match(setRunout(j, 'B-9', 12).why, /not in the takeoff/);
  const u = J();
  assert.match(setRunout(u, 'A-6', 12).why, /Flex \(F\) feeds it/);
  assert.match(setDevice(u, 'A-6', { vd: true }).why, /no runout or flex/);
});

test('a diffuser past a box\'s bullhead tee is on that box (its air counts against the box\'s)', () => {
  const j = normalizeJob({
    job: 'Bullhead', z: { ceil: 9, joist: 12 },
    air_types: { A: 'TITUS TMS 24x24, 8" neck' },
    vavs: [{ tag: 'V-1', xy: [10, 10], inlet: 8, cfm: 400, dir: [1, 0] }],
    runs: [
      { id: 'D', sys: 'SA', pts: [[11.5, 10], [14, 10]], sizes: [[18, 12]], start: { k: 'vav_out', tag: 'V-1' }, end: { k: 'tee', with: ['S', 'N'] } },
      { id: 'S', sys: 'SA', pts: [[14, 0], [14, 10]], sizes: [[8, 12]], start: { k: 'cap' }, end: { k: 'tee', with: ['D', 'N'] } },
      { id: 'N', sys: 'SA', pts: [[14, 10], [14, 22]], sizes: [[14, 12]], start: { k: 'tee', with: ['S', 'D'] }, end: { k: 'cap' } },
    ],
    terminals: [
      { tag: 'A-1', type: 'A', xy: [17, 3], cfm: 200, feed: { run: 'S', tap: [14, 3], path: [], flex: true } },
      { tag: 'A-2', type: 'A', xy: [17, 18], cfm: 200, feed: { run: 'N', tap: [14, 18], path: [], flex: true } },
    ],
  }, { standards: STD });
  const p = checks(j).filter((x) => x.key === 'boxcfm:V-1');
  assert.deepEqual(p, [], 'both diffusers are on V-1: 400 cfm, as the box');
  // one of them taken off: the box shows short
  j.terminals = j.terminals.filter((t) => t.tag !== 'A-1');
  assert.match(checks(j).find((x) => x.key === 'boxcfm:V-1')?.text || '', /add up to 200 cfm, the box is 400 cfm/);
});

test('a return grille on an exhaust duct is exhaust (an exhaust fan\'s inlet grille is a "return" grille on the schedule)', () => {
  const j = J();
  j.runs.push({ id: 'EA-7', sys: 'EA', pts: [[400, 120], [500, 120]], segs: [{ size: { shape: 'rect', w: 22, d: 22 }, z: null }], start: { k: 'cap' }, end: { k: 'open' }, zAuto: true });
  dev(j, 'J-2').xy = [530, 120];
  const res = drawDuct(j, [[500, 120], [530, 120]], { size: { shape: 'rect', w: 22, d: 22 }, sys: 'EA', from: { run: 'EA-7', which: 'end' }, to: { terminal: 'J-2' } });
  assert.ok(res.ok, res.why);
  assert.equal(dev(j, 'J-2').sys, 'EA');
  assert.match(res.why, /J-2 is exhaust now, as EA-7 \(it was return\)/);
  assert.equal(run(j, 'EA-7').end.k, 'drop');
  // the list calls it an exhaust grille
  assert.ok(list(j).some((r) => r.item === 'Exhaust grille type J'));
  // a supply register is no exhaust grille
  const k = J();
  k.runs.push({ id: 'EA-7', sys: 'EA', pts: [[400, 120], [500, 120]], segs: [{ size: { shape: 'rect', w: 22, d: 22 }, z: null }], start: { k: 'cap' }, end: { k: 'open' }, zAuto: true });
  assert.match(deviceOnDuct(k, 'F-3', { run: 'EA-7', point: [450, 120] }).why, /F-3 is supply and EA-7 is exhaust/);
});

test('a runout line with its damper, the diffuser on its end with one of its own: two dampers, said (round 7)', () => {
  // an 8" runout R off a branch with a damper by its tap, B-2's flex on its end, B-2 with a damper of its own too; a
  // branch D feeding two diffusers from its side (their own dampers are theirs)
  const j = normalizeJob({
    job: 'Dampers', z: { ceil: 9, joist: 12 },
    air_types: { B: 'TITUS TMS 24x24, 8" neck' },
    runs: [
      { id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[16, 10]], start: { k: 'cap' }, end: { k: 'cap' } },
      { id: 'R', sys: 'SA', pts: [[10, 0], [10, -10]], sizes: [[8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' }, acc: [{ xy: [10, -1.5], type: 'round_damper', mark: 'VD' }] },
      { id: 'D', sys: 'SA', pts: [[30, 0], [30, -20]], sizes: [[10]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' }, acc: [{ xy: [30, -1.5], type: 'round_damper' }] },
    ],
    terminals: [
      { tag: 'B-2', type: 'B', sys: 'SA', xy: [10, -11], vd: true, feed: { run: 'R', tap: [10, -10], path: [], atEnd: 'end', flex: true } },
      { tag: 'B-3', type: 'B', sys: 'SA', xy: [32, -8], vd: true, feed: { run: 'D', tap: [30, -8], path: [], flex: true } },
      { tag: 'B-4', type: 'B', sys: 'SA', xy: [32, -16], vd: true, feed: { run: 'D', tap: [30, -16], path: [], flex: true } },
    ],
  }, { standards: STD });
  const ps = checks(j);
  const two = ps.filter((p) => /two volume dampers/.test(p.text));
  assert.deepEqual(two.map((p) => p.text), ["B-2's runout has two volume dampers"], 'only the runout line alone');
  assert.ok(/R has one in it: set B-2's Volume damper to No/.test(two[0].sub));
  // its own damper taken off: no more
  assert.ok(setDevice(j, 'B-2', { vd: false }).ok);
  assert.ok(!checks(j).some((p) => /two volume dampers/.test(p.text)));
});
