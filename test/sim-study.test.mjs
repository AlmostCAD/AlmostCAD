// Frame studies (src/sim/study.js): supports and loads kept by position, found on the frame's joints, solved and
// checked with the grades' published strengths; what keeps a study from solving is said in words.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createLibrary, sectionProfile } from '../src/frames/sections.js';
import { analysisSection } from '../src/sim/sections.js';
import { runStudy, studyModel, gradeMaterial, sfBand } from '../src/sim/study.js';
import { memberStations } from '../src/sim/frame.js';

const LIB = createLibrary(JSON.parse(fs.readFileSync('src/frames/aisc-shapes.json', 'utf8')));
const DATA = JSON.parse(fs.readFileSync('src/sim/materials.json', 'utf8'));
const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg} ${a} vs ${b}`);

/** A frame member as the kernel's frameMembers gives it: a line, axes (y the section's up), the outline. */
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

test('a simply supported W beam under a point load: A992 by family, the stress and the safety factor by hand', () => {
  const L = 240, P = -5000;
  const ms = [member('b1', 'W8X31', [0, 0, 120], [L, 0, 120])];
  const study = {
    id: 's', kind: 'frame', selfWeight: false,
    // one end bolted to a column (the member's end pinned, the column holding the joint), the other on a pin
    supports: [{ id: 'p', at: [0, 0, 120], kind: 'fixed' }, { id: 'r', at: [L, 0, 120], kind: 'pinned' }],
    ends: [{ member: 'b1', end: 'a' }],
    loads: [{ id: 'f', kind: 'point', member: 'b1', t: 0.5, F: [0, 0, P] }],
  };
  const r = runStudy(study, ms, { data: DATA, sectionOf });
  assert.ok(r.ok, r.error);
  const mat = r.materials.get('b1');
  assert.equal(mat.key, 'a992'); assert.equal(mat.Fy, 50000);
  const sec = r.sections.get('b1');
  const M = (-P * L) / 4;
  const c = r.check.members.get('b1');
  near(c.sigma, M / (sec.Iy / Math.max(...sec.pts.map(([, z]) => Math.abs(z)))), 1e-6, 'M c / I at midspan');
  near(c.sf, 50000 / c.sigma, 1e-9);
  assert.equal(sfBand(c.sf), c.sf >= 1.67 ? 'ok' : c.sf >= 1 ? 'close' : 'fail');
});

test('a portal frame with its own weight and a wind push: reactions balance, columns checked for buckling', () => {
  const h = 144, L = 240, H = 2000;
  const ms = [
    member('c1', 'W8X31', [0, 0, 0], [0, 0, h], [1, 0, 0]),
    member('bm', 'W8X31', [0, 0, h], [L, 0, h]),
    member('c2', 'W8X31', [L, 0, 0], [L, 0, h], [1, 0, 0]),
  ];
  const study = {
    id: 's', kind: 'frame',
    supports: [{ id: 's1', at: [0, 0, 0], kind: 'fixed' }, { id: 's2', at: [L, 0, 0], kind: 'fixed' }],
    loads: [{ id: 'w', kind: 'force', at: [0, 0, h], F: [H, 0, 0] }],
  };
  const r = runStudy(study, ms, { data: DATA, sectionOf });
  assert.ok(r.ok, r.error);
  const weight = ms.reduce((q, m) => q + r.sections.get(m.bodyId).A * 0.2836 * Math.hypot(...m.b.map((v, k) => v - m.a[k])), 0);
  const R = [...r.solved.nodes.values()].filter((n) => n.reaction).reduce((q, n) => [q[0] + n.reaction[0], q[1] + n.reaction[2]], [0, 0]);
  near(R[0], -H, 1e-9, 'horizontal'); near(R[1], weight, 1e-9, 'vertical: the frame weighs this');
  for (const id of ['c1', 'c2']) assert.ok(r.check.members.get(id).buckle, `${id} is squeezed: checked for buckling`);
  assert.ok(r.check.least.sf > 1 && r.check.least.member);
  // its own weight sags the beam: a load on every piece
  const mid = memberStations(r.solved, 'bm', 20).find((s) => Math.abs(s.x - L / 2) < 1e-6);
  assert.ok(mid.u[2] < 0);
});

test('what keeps a study from solving, in words', () => {
  const ms = [member('b1', 'W8X31', [0, 0, 0], [100, 0, 0])];
  const base = { id: 's', kind: 'frame', selfWeight: false };
  assert.match(runStudy({ ...base, supports: [], loads: [{ id: 'f', kind: 'force', at: [100, 0, 0], F: [0, 0, -1] }] }, ms, { data: DATA, sectionOf }).error, /not held anywhere/);
  assert.match(runStudy({ ...base, supports: [{ id: 's', at: [0, 0, 0], kind: 'fixed' }], loads: [] }, ms, { data: DATA, sectionOf }).error, /Nothing loads the frame/);
  const lost = studyModel({ ...base, supports: [{ id: 's', at: [50, 50, 0], kind: 'fixed' }], loads: [{ id: 'f', kind: 'force', at: [9, 9, 9], F: [0, 0, -1] }] }, ms, { data: DATA, sectionOf });
  assert.deepEqual(lost.issues.map((i) => i.kind), ['support', 'load']);
  const moving = runStudy({ ...base, supports: [{ id: 's', at: [0, 0, 0], kind: 'pinned' }], loads: [{ id: 'f', kind: 'force', at: [100, 0, 0], F: [0, 0, -1] }] }, ms, { data: DATA, sectionOf });
  assert.equal(moving.ok, false);
  assert.match(moving.error, /can move at joint/);
  // a member of a material with no strength data
  const odd = runStudy({ ...base, grades: { b1: 'rubber_black' }, supports: [{ id: 's', at: [0, 0, 0], kind: 'fixed' }], loads: [{ id: 'f', kind: 'force', at: [100, 0, 0], F: [0, 0, -1] }] }, ms, { data: DATA, sectionOf });
  assert.equal(odd.ok, false);
  assert.match(odd.issues[0].text, /no published (yield strength|shear modulus)/);
});

test('grades: E and G in psi from ksi; G from Poisson where only that is published', () => {
  const m = gradeMaterial({ key: 'x', name: 'X', E_ksi: 10000, G_ksi: null, nu: 0.33, Fy_ksi: 35, basis: 'typical' });
  near(m.E, 1e7, 1e-12); near(m.G, 1e7 / 2.66, 1e-12); near(m.Fy, 35000, 1e-12);
});
