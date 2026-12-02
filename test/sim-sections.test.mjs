// Section properties for analysis (src/sim/sections.js) against closed forms, on the library's own outlines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outlineProps, torsionConstant, analysisSection, edgeStress } from '../src/sim/sections.js';
import { sectionProfile, barShape } from '../src/frames/sections.js';
import { frameLibrary } from '../src/frames/library.js';

const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg} ${a} vs ${b}`);

test('a flat bar: b h³ / 12 both ways, centroid at the middle', () => {
  const rec = barShape('FB', { w: 3, t: 0.5 });
  const p = sectionProfile(rec, { fillets: false });
  const s = outlineProps(p.outer, p.holes);
  near(s.A, 1.5, 1e-12); near(s.Ixx, (3 * 0.5 ** 3) / 12, 1e-12); near(s.Iyy, (0.5 * 3 ** 3) / 12, 1e-12);
  assert.ok(Math.abs(s.c[0]) < 1e-12 && Math.abs(s.c[1]) < 1e-12);
  near(Math.abs(s.angle), Math.PI / 2, 1e-12, 'axis 1 (the larger I) stands upright: the bar is wider than deep');
});

test('a round tube: π (D⁴ - d⁴) / 64, J twice that', () => {
  const lib = frameLibrary();
  const rec = lib.get('HSS6.625X0.280');
  const p = sectionProfile(rec);
  const s = outlineProps(p.outer, p.holes);
  const D = rec.OD, d = rec.OD - 2 * rec.tdes;
  near(s.Ixx, (Math.PI * (D ** 4 - d ** 4)) / 64, 1e-12, 'I');
  near(s.A, (Math.PI * (D * D - d * d)) / 4, 1e-12, 'A');
  near(s.Iyy, s.Ixx, 1e-9, 'round both ways');
  near(torsionConstant(rec, s).J, (Math.PI * (D ** 4 - d ** 4)) / 32, 1e-12, 'J');
});

test('an equal angle without fillets: parallel-axis by its two plates, principal axes at 45°', () => {
  const lib = frameLibrary();
  const rec = lib.get('L4X4X1/2');
  const p = sectionProfile(rec, { fillets: false });
  const s = outlineProps(p.outer, p.holes);
  const L = 4, t = 0.5;
  // the vertical leg (t x L) and the rest of the horizontal leg ((L - t) x t), about the heel
  const parts = [{ a: t * L, x: t / 2, y: L / 2, ix: (t * L ** 3) / 12, iy: (L * t ** 3) / 12 }, { a: (L - t) * t, x: t + (L - t) / 2, y: t / 2, ix: ((L - t) * t ** 3) / 12, iy: (t * (L - t) ** 3) / 12 }];
  const A = parts.reduce((q, r) => q + r.a, 0);
  const cy = parts.reduce((q, r) => q + r.a * r.y, 0) / A;
  const Ixx = parts.reduce((q, r) => q + r.ix + r.a * (r.y - cy) ** 2, 0);
  const cx = parts.reduce((q, r) => q + r.a * r.x, 0) / A;
  const Ixy = parts.reduce((q, r) => q + r.a * (r.x - cx) * (r.y - cy), 0);
  near(s.A, A, 1e-12, 'A'); near(s.Ixx, Ixx, 1e-9, 'Ixx'); near(s.Iyy, Ixx, 1e-9, 'Iyy equal leg');
  near(Math.abs(s.Ixy), Math.abs(Ixy), 1e-9, 'Ixy');
  near(s.I1, Ixx + Math.abs(Ixy), 1e-9, 'I1'); near(s.I2, Ixx - Math.abs(Ixy), 1e-9, 'I2');
  near(Math.abs(Math.abs(s.angle) - Math.PI / 4), 0 + 1e-15, 1, 'at 45°');
  const sec = analysisSection(rec, p);
  near(sec.Iy, s.I1, 1e-12); near(sec.Iz, s.I2, 1e-12);
});

test('a wide flange from the library: worked-out I within the fillets of the plates-only answer', () => {
  const lib = frameLibrary();
  const rec = lib.get('W8X31');
  const plates = (r) => {
    const web = r.d - 2 * r.tf;
    return { A: 2 * r.bf * r.tf + web * r.tw, Ix: (r.bf * r.d ** 3 - (r.bf - r.tw) * web ** 3) / 12 };
  };
  const exact = outlineProps(sectionProfile(rec, { fillets: false }).outer, []);
  near(exact.Ixx, plates(rec).Ix, 1e-9, 'no fillets: the plates');
  const filleted = outlineProps(sectionProfile(rec).outer, []);
  assert.ok(filleted.Ixx > exact.Ixx && filleted.Ixx < exact.Ixx * 1.03, `the fillets add a little (${filleted.Ixx} vs ${exact.Ixx})`);
  assert.ok(filleted.A > exact.A);
});

test('edge stress: N / A plus each bending way at the outline, signs as the frame solver has them', () => {
  const rec = barShape('FB', { w: 2, t: 4 }); // 2 wide, 4 deep
  const sec = analysisSection(rec, sectionProfile(rec, { fillets: false }));
  near(sec.Iy, (2 * 4 ** 3) / 12, 1e-12); near(sec.Iz, (4 * 2 ** 3) / 12, 1e-12);
  const N = 8000, My = -10000; // sagging with z up: the top (z = +2) in compression
  const e = edgeStress(sec, N, My, 0);
  near(e.max, N / 8 + (10000 * 2) / sec.Iy, 1e-12, 'bottom fibre');
  near(e.min, N / 8 - (10000 * 2) / sec.Iy, 1e-12, 'top fibre');
  assert.ok(e.atMin[1] > 0, 'the compressed fibre is on top');
  const b = edgeStress(sec, 0, 0, 3000); // Mz > 0: the -y side in tension
  near(b.max, (3000 * 1) / sec.Iz, 1e-12);
  assert.ok(b.at[0] < 0);
});

test('published values turned and mirrored the way the member places its section match the placed outline', async () => {
  const lib = frameLibrary();
  const { publishedTensor } = await import('../src/sim/sections.js');
  for (const name of ['L6X4X1/2', 'W8X31', 'C8X11.5']) {
    const rec = lib.get(name);
    const p = sectionProfile(rec);
    const own = outlineProps(p.outer, p.holes);
    // "published" values made from the outline itself: Ix, Iy and, for the angle, its least principal moment
    const pub = { Ix: own.Ixx, Iy: own.Iyy, Iz: own.I2 };
    for (const place of [{ rotation: 0 }, { rotation: 90 }, { rotation: 30, mirror: true }, { rotation: -135 }]) {
      // the placed outline the kernel builds: mirror x, then turn
      const t = (place.rotation * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
      const P = ([x, y]) => { const x0 = place.mirror ? -x : x; return [x0 * c - y * s, x0 * s + y * c]; };
      const turn = (loop) => loop.map((g) => (g.type === 'line' ? { ...g, a: P(g.a), b: P(g.b) } : (() => {
        const A = (a) => (place.mirror ? Math.PI - a : a) + t;
        return { ...g, c: P(g.c), a0: A(g.a0), a1: A(g.a1), ccw: place.mirror ? !g.ccw : g.ccw };
      })()));
      const placed = outlineProps(turn(p.outer), p.holes.map(turn));
      const T = publishedTensor(pub, own, place);
      for (const k of ['Ixx', 'Iyy']) near(T[k], placed[k], 1e-9, `${name} ${JSON.stringify(place)} ${k}`);
      assert.ok(Math.abs(T.Ixy - placed.Ixy) < 1e-9 * (placed.Ixx + placed.Iyy), `${name} ${JSON.stringify(place)} Ixy ${T.Ixy} vs ${placed.Ixy}`);
    }
  }
});

test('published numbers: AISC for steel shapes, the maker for strut and T-slot, none for bar stock', async () => {
  const { publishedProps, memberSection } = await import('../src/sim/library.js');
  const lib = frameLibrary();
  const w = publishedProps(lib.get('W8X31'));
  assert.equal(w.source, 'AISC Shapes Database v16.0');
  assert.ok(w.Ix > w.Iy && w.J > 0 && w.A > 0);
  const L = publishedProps(lib.get('L4X4X1/2'));
  assert.ok(L.Iz > 0 && L.Iz < L.Ix, 'an angle carries its least principal moment');
  const st = publishedProps(lib.get('P1000'));
  assert.match(st.source, /strut maker/);
  assert.equal(publishedProps(barShape('FB', { w: 2, t: 0.25 })), null);
  // a member turned 90°: the published strong axis becomes the member's weak one
  const rec = lib.get('W8X31');
  const p = sectionProfile(rec);
  const turned = (loop) => loop.map((g) => (g.type === 'line' ? { ...g, a: [-g.a[1], g.a[0]], b: [-g.b[1], g.b[0]] } : { ...g, c: [-g.c[1], g.c[0]], a0: g.a0 + Math.PI / 2, a1: g.a1 + Math.PI / 2 }));
  const s0 = memberSection(rec, { outer: p.outer, holes: p.holes, place: { rotation: 0 } });
  const s90 = memberSection(rec, { outer: turned(p.outer), holes: p.holes.map(turned), place: { rotation: 90 } });
  near(s0.Iy, w.Ix, 1e-12); near(s0.Iz, w.Iy, 1e-12);
  near(s90.Iy, w.Iy, 1e-9); near(s90.Iz, w.Ix, 1e-9);
  assert.equal(s0.how.props, 'AISC Shapes Database v16.0');
});
