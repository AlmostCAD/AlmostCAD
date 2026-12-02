// SIMULATION's results and study data (src/sim/results.js, src/sim/doc.js): a member's results over the pieces the
// solver cut it into, the scales and colours, the words for the least safety factor; the study kept in the design.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createLibrary, sectionProfile } from '../src/frames/sections.js';
import { analysisSection } from '../src/sim/sections.js';
import { runStudy } from '../src/sim/study.js';
import { memberResults, scaleOf, colorAt, leastWords, roleOf, fmtSf, fmtSpan, sfPos, stationValue, legendBar, BAND_COLORS, whereOn } from '../src/sim/results.js';
import { simData, activeStudy, newStudy, nextStudyName, addSupport, addLoad, setEnd, setGrade, removeItem, deleteStudy, renameStudy, setActive } from '../src/sim/doc.js';

const LIB = createLibrary(JSON.parse(fs.readFileSync('src/frames/aisc-shapes.json', 'utf8')));
const DATA = JSON.parse(fs.readFileSync('src/sim/materials.json', 'utf8'));
const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg} ${a} vs ${b}`);

function member(id, name, a, b, up = [0, 0, 1]) {
  const rec = LIB.get(name);
  const p = sectionProfile(rec);
  const z = b.map((v, k) => v - a[k]); const L = Math.hypot(...z); const zz = z.map((v) => v / L);
  let u = up; if (Math.abs(u[0] * zz[0] + u[1] * zz[1] + u[2] * zz[2]) > 0.999) u = [0, 1, 0];
  const d = u[0] * zz[0] + u[1] * zz[1] + u[2] * zz[2];
  const y0 = u.map((v, k) => v - d * zz[k]); const yl = Math.hypot(...y0); const y = y0.map((v) => v / yl);
  const x = [y[1] * zz[2] - y[2] * zz[1], y[2] * zz[0] - y[0] * zz[2], y[0] * zz[1] - y[1] * zz[0]];
  return { bodyId: id, a, b, x, y, z: zz, outer: p.outer, holes: p.holes, family: rec.family, name: rec.name, label: rec.name };
}
const sectionOf = (m) => analysisSection(LIB.get(m.name), { outer: m.outer, holes: m.holes });

/** A portal: two 10 ft HSS columns, a 20 ft W8X31 beam on them, fixed at the base, a point load at mid-span. */
function portal(P = -6000) {
  const H = 120, L = 240;
  const ms = [
    member('c1', 'HSS4X4X1/4', [0, 0, 0], [0, 0, H]),
    member('c2', 'HSS4X4X1/4', [L, 0, 0], [L, 0, H]),
    member('b', 'W8X31', [0, 0, H], [L, 0, H]),
  ];
  const study = { id: 's', kind: 'frame', selfWeight: false, supports: [{ id: 'a', at: [0, 0, 0], kind: 'fixed' }, { id: 'b', at: [L, 0, 0], kind: 'fixed' }], loads: [{ id: 'f', kind: 'point', member: 'b', t: 0.5, F: [0, 0, P] }], ends: [] };
  return { ms, study, run: runStudy(study, ms, { data: DATA, sectionOf, recOf: (m) => LIB.get(m.name) }) };
}

test('a member\'s results over its pieces: the beam cut where nothing lands is one piece, stations from its start', () => {
  const { ms, run } = portal();
  assert.ok(run.ok, run.error);
  const res = memberResults(run, ms);
  assert.equal(res.size, 3);
  const b = res.get('b');
  assert.equal(b.role, 'Beam'); assert.equal(res.get('c1').role, 'Column');
  near(b.L, 240, 1e-12);
  assert.ok(b.stations.length > 10);
  assert.ok(b.stations.every((s, i) => i === 0 || s.s >= b.stations[i - 1].s), 'stations in order along the member');
  assert.equal(b.stations[0].s, 0); near(b.stations.at(-1).s, 240, 1e-9);
  // the least safety factor of the beam is where the moment is greatest: under the load
  assert.equal(whereOn(b, b.sfAt), 'at mid-span');
  assert.equal(b.why, 'bending and axial stress');
  // the columns are squeezed: their buckling is checked and counts in their safety factor
  const c = res.get('c1');
  assert.ok(c.compression > 0 && c.buckle && c.sf <= c.yieldSf);
  // what moved most: the beam's middle, straight down
  const mid = b.stations.reduce((p, q) => (q.move > p.move ? q : p));
  assert.ok(Math.abs(mid.s - 120) < 12 && mid.d[2] < 0);
  near(b.maxMove, mid.move, 1e-12);
});

test('the scales: safety factor bands where the mockup has them; stress, deflection and force ramps over the frame', () => {
  const { ms, run } = portal();
  const res = memberResults(run, ms);
  const sf = scaleOf('sf', res);
  assert.deepEqual(sf.ticks.map((t) => t.text), ['0', '1', '1.67', '5+']);
  near(sfPos(1), 0.2, 1e-12); near(sfPos(1.67), 0.334, 1e-12);
  assert.equal(colorAt('sf', 0.8, sf), BAND_COLORS.fail);
  assert.equal(colorAt('sf', 1.4, sf), BAND_COLORS.close);
  assert.equal(colorAt('sf', 3, sf), BAND_COLORS.ok);
  const st = scaleOf('stress', res);
  near(st.max, Math.max(...[...res.values()].map((r) => r.sigma)), 1e-12);
  assert.equal(colorAt('stress', 0, st), '#2f6fd8');
  assert.equal(colorAt('stress', st.max, st), '#e0533f');
  const fo = scaleOf('forces', res);
  assert.equal(fo.min, -fo.max);
  assert.equal(colorAt('forces', 0, fo), '#e8edf2');
  assert.match(legendBar('sf'), /#e0533f 0%, #e0533f 20\.0%, #e7b416 20\.0%, #e7b416 33\.4%, #3aa655 33\.4%/);
  // a column's colour counts its buckling everywhere along it
  const c = res.get('c1');
  if (c.buckle.sf < c.stations[0].sf) assert.equal(stationValue('sf', c, c.stations[0]), c.buckle.sf);
});

test('the least safety factor in words: who, where, why, against 1.67, what would help', () => {
  const big = portal(-60000);
  const w = leastWords(memberResults(big.run, big.ms));
  assert.equal(w.member, 'b');
  assert.equal(w.band, 'fail');
  assert.match(w.text, /^Least safety factor: the beam \(W8X31\) at mid-span, bending\. The steel yields there: it does not hold\. A bigger beam, or a support under it\.$/);
  const light = portal(-500);
  const w2 = leastWords(memberResults(light.run, light.ms));
  assert.equal(w2.band, 'ok');
  assert.match(w2.text, /It holds with room to spare\.$/);
  assert.equal(fmtSf(1.4), '1.4'); assert.equal(fmtSf(12.34), '12.3'); assert.equal(fmtSf(Infinity), 'over 100');
  assert.equal(fmtSpan(310.4), 'L/310'); assert.equal(fmtSpan(Infinity), '-');
  assert.equal(roleOf([0, 0, 0], [10, 0, 10]), 'Brace');
});

test('the study as the design keeps it: one active, supports one a joint, pinned ends, grades, items taken out', () => {
  const data = {};
  assert.equal(activeStudy(data), null);
  const s1 = newStudy(data);
  assert.equal(s1.name, 'Frame study 1'); assert.equal(activeStudy(data), s1);
  const s2 = newStudy(data);
  assert.equal(s2.name, 'Frame study 2'); assert.equal(activeStudy(data), s2);
  setActive(data, s1.id); assert.equal(activeStudy(data), s1);
  renameStudy(data, s1.id, 'Rack'); assert.equal(s1.name, 'Rack');
  assert.equal(nextStudyName(simData(data).studies), 'Frame study 1');
  const a = addSupport(s1, { at: [0, 0, 0], kind: 'pinned' });
  addSupport(s1, { at: [0.01, 0, 0], kind: 'fixed' });
  assert.equal(s1.supports.length, 1, 'one support a joint: the new one replaces it');
  assert.equal(s1.supports[0].kind, 'fixed');
  assert.notEqual(s1.supports[0].id, a.id);
  const r = addSupport(s1, { at: [100, 0, 0], kind: 'roller' });
  assert.deepEqual(r.dir, [0, 0, 1]);
  assert.throws(() => addSupport(s1, { at: [5, 5, 5], kind: 'glued' }), /fixed, pinned or roller/);
  const ld = addLoad(s1, { kind: 'point', member: 'b', t: 1.5, F: [0, 0, -100] });
  assert.equal(ld.t, 1, 'a point on a member stays on it');
  setEnd(s1, 'b', 'a'); assert.deepEqual(s1.ends, [{ member: 'b', end: 'a' }]);
  setEnd(s1, 'b', 'b'); assert.deepEqual(s1.ends, [{ member: 'b', end: 'both' }], 'the other end too: both');
  setEnd(s1, 'b', null); assert.deepEqual(s1.ends, []);
  setGrade(s1, 'b', 'a572_50'); assert.equal(s1.grades.b, 'a572_50');
  setGrade(s1, 'b', null); assert.equal(s1.grades.b, undefined);
  assert.equal(removeItem(s1, r.id), 'support'); assert.equal(removeItem(s1, ld.id), 'load'); assert.equal(removeItem(s1, 'nope'), null);
  deleteStudy(data, s1.id);
  assert.equal(activeStudy(data), s2);
});

test('the report: the least safety factor in words, each member, the study, the grades with their sources, the limits', async () => {
  const { simReportHTML } = await import('../src/sim/report.js');
  const { ms, study, run } = portal(-6000);
  run.results = memberResults(run, ms);
  const grade = { key: 'a992', name: 'ASTM A992', Fy_ksi: 50, E_ksi: 29000, src: DATA.grades.find((g) => g.key === 'a992').src };
  const html = simReportHTML(run, { docName: 'Rack', date: new Date(2026, 10, 7), study: { ...study, name: 'Frame study 1' }, members: ms, gradeOf: () => grade });
  assert.match(html, /<h1>FRAME STUDY<\/h1><div>Rack · Frame study 1<\/div>/);
  assert.match(html, /Least safety factor: the beam \(W8X31\)/);
  assert.equal((html.match(/<tr class="(fail|close|ok)">/g) || []).length, 3);
  assert.match(html, /Fixed at 0, 0, 0/);
  assert.match(html, /6000 lb down on W8X31/);
  assert.match(html, /<b>ASTM A992<\/b>: Fy 50 ksi, E 29000 ksi/);
  assert.match(html, /Sources: /);
  assert.match(html, /does not check a beam's sideways buckling/);
  assert.doesNotMatch(html, /out of date/);
  assert.match(simReportHTML(run, { stale: true, members: ms, gradeOf: () => grade }), /these results are out of date/);
});

test('a W lying on its side is said so: it bends about its weak axis', () => {
  // the beam's up turned: its web lies flat, a load straight down bends it about its weak axis
  const H = 120, L = 240;
  const ms = [member('b', 'W8X31', [0, 0, H], [L, 0, H], [0, 1, 0])];
  const study = { id: 's', kind: 'frame', selfWeight: false, supports: [{ id: 'a', at: [0, 0, H], kind: 'fixed' }, { id: 'c', at: [L, 0, H], kind: 'fixed' }], loads: [{ id: 'f', kind: 'point', member: 'b', t: 0.5, F: [0, 0, -2000] }], ends: [] };
  const run = runStudy(study, ms, { data: DATA, sectionOf });
  const res = memberResults(run, ms);
  assert.equal(res.get('b').weak, true);
  assert.match(leastWords(res).text, /It bends about its weak axis: if it stands the other way, turn it 90° in Insert Frame \(Rotation\)\.$/);
  const up = portal(-2000);
  assert.equal(memberResults(up.run, up.ms).get('b').weak, false, 'standing up: its strong axis');
});

// 0.116.0 m116: displacements to 4 significant digits wherever the AI and the panel show them
import { sig as sig116, fmtMove as fmtMove116, fmtIn as fmtIn116 } from '../src/sim/results.js';
test('displacements keep 4 significant digits (0.0035 is not 0.004, 0.00003 is not 0)', () => {
  assert.equal(sig116(0.0035), 0.0035);
  assert.equal(sig116(0.00003), 0.00003);
  assert.equal(sig116(0.0012035518535752415), 0.001204);
  assert.equal(sig116(12.34567), 12.35);
  assert.equal(fmtMove116(0.0035), '0.0035"');
  assert.equal(fmtMove116(0.0003), '0.0003"');
  assert.equal(fmtMove116(0.00003142), '0.00003142"');
  assert.equal(fmtMove116(0), '0"');
  assert.equal(fmtMove116(1.5), '1.5"');
  // the lengths' own words are unchanged
  assert.equal(fmtIn116(0.00003), '0"');
});
