import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createLibrary, sectionProfile, sectionLabel, weightPerFoot, shapeDims,
  parseInches, formatInches, loopArea, loopBBox, loopMoments, arcSweep,
} from '../src/frames/sections.js';

const data = JSON.parse(fs.readFileSync(new URL('../src/frames/aisc-shapes.json', import.meta.url), 'utf8'));
const lib = createLibrary(data);

const TAU = 2 * Math.PI;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b}, got ${a} (tol ${tol})`);

// ---- independent geometry helpers (do not use the module's own measurement code) ----------------

/** Signed sweep of an arc from a0, a1, ccw, taken mod 2PI. */
function sweepOf(s) {
  const d = s.a1 - s.a0;
  return s.ccw ? ((d % TAU) + TAU) % TAU : -((((-d) % TAU) + TAU) % TAU);
}
const startPt = (s) => (s.type === 'line' ? s.a : [s.c[0] + s.r * Math.cos(s.a0), s.c[1] + s.r * Math.sin(s.a0)]);
const endPt = (s) => (s.type === 'line' ? s.b : [s.c[0] + s.r * Math.cos(s.a1), s.c[1] + s.r * Math.sin(s.a1)]);

/** Unit tangent of a segment at its start or end. */
function tangentAt(s, atEnd) {
  if (s.type === 'line') {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l = Math.hypot(dx, dy);
    return [dx / l, dy / l];
  }
  const a = atEnd ? s.a1 : s.a0, k = s.ccw ? 1 : -1;
  return [-Math.sin(a) * k, Math.cos(a) * k];
}

/** Loop as a dense polyline (arcs sampled `n` times each). */
function polyline(loop, n = 4000) {
  const pts = [];
  for (const s of loop) {
    if (s.type === 'line') { pts.push([s.a[0], s.a[1]]); continue; }
    const sw = sweepOf(s);
    for (let i = 0; i < n; i++) {
      const a = s.a0 + (sw * i) / n;
      pts.push([s.c[0] + s.r * Math.cos(a), s.c[1] + s.r * Math.sin(a)]);
    }
  }
  return pts;
}
function shoelace(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}
function polyBBox(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)] };
}

/** Assert a loop uses the shared segment format and is closed, with tangent-continuous arcs. */
function assertLoopValid(loop, label) {
  assert.ok(Array.isArray(loop) && loop.length >= 2, `${label}: loop needs segments`);
  for (const s of loop) {
    if (s.type === 'line') {
      assert.ok(s.a.length === 2 && s.b.length === 2 && [...s.a, ...s.b].every(Number.isFinite), `${label}: line fields`);
      assert.ok(Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) > 1e-9, `${label}: zero-length line`);
    } else {
      assert.equal(s.type, 'arc', `${label}: segment type`);
      assert.ok(s.c.length === 2 && s.c.every(Number.isFinite), `${label}: arc centre`);
      assert.ok(s.r > 0 && Number.isFinite(s.r), `${label}: arc radius`);
      assert.equal(typeof s.ccw, 'boolean', `${label}: ccw flag`);
      assert.ok(Number.isFinite(s.a0) && Number.isFinite(s.a1), `${label}: arc angles`);
      assert.ok(Math.abs(s.a1 - s.a0) > 1e-9 && Math.abs(s.a1 - s.a0) <= TAU, `${label}: arc sweep`);
      assert.equal(s.a1 - s.a0 > 0, s.ccw, `${label}: ccw agrees with the sweep sign`);
    }
  }
  for (let i = 0; i < loop.length; i++) {
    const cur = loop[i], nxt = loop[(i + 1) % loop.length];
    const e = endPt(cur), b = startPt(nxt);
    assert.ok(Math.hypot(e[0] - b[0], e[1] - b[1]) < 1e-9, `${label}: gap after segment ${i}`);
    if (cur.type === 'arc' || nxt.type === 'arc') {
      const t0 = tangentAt(cur, true), t1 = tangentAt(nxt, false);
      assert.ok(Math.hypot(t0[0] - t1[0], t0[1] - t1[1]) < 1e-9, `${label}: kink after segment ${i}`);
    }
  }
}

/** Expected bbox size (w x h) from the raw AISC fields of a record. */
function expectedBox(r) {
  if (r.family === 'L') return { w: r.b, h: r.d };
  if (r.family === 'HSSR') return { w: r.Bout, h: r.Ht };
  if (r.family === 'HSSC' || r.family === 'PIPE') return { w: r.OD, h: r.OD };
  return { w: r.bf, h: r.d };
}

// ---- families / sizes / get ----------------------------------------------------------------------

test('families(): keys, labels and counts match the JSON', () => {
  const fams = lib.families();
  assert.deepEqual(fams.map((f) => f.key), [
    'W', 'M', 'S', 'HP', 'C', 'MC', 'L', 'HSSR', 'HSSC', 'PIPE', 'WT', 'MT', 'ST', 'FB', 'SB', 'RB', 'PL',
  ]);
  const n = (rows, type) => rows.filter((r) => r.type === type).length;
  const expected = {
    W: n(data.wide_flange, 'W'), M: n(data.wide_flange, 'M'), S: n(data.wide_flange, 'S'), HP: n(data.wide_flange, 'HP'),
    C: n(data.channel, 'C'), MC: n(data.channel, 'MC'), L: data.angle.length,
    HSSR: data.hss_rect.length, HSSC: n(data.round, 'HSS'), PIPE: n(data.round, 'PIPE'),
    WT: n(data.tee, 'WT'), MT: n(data.tee, 'MT'), ST: n(data.tee, 'ST'),
  };
  for (const [key, count] of Object.entries(expected)) {
    assert.equal(fams.find((f) => f.key === key).count, count, `count of ${key}`);
    assert.ok(count > 0, `${key} has shapes`);
  }
  const total = Object.values(expected).reduce((a, b) => a + b, 0);
  assert.equal(total, ['wide_flange', 'channel', 'angle', 'hss_rect', 'round', 'tee'].reduce((a, k) => a + data[k].length, 0));
  const label = (k) => fams.find((f) => f.key === k).label;
  assert.equal(label('W'), 'W Shapes (wide flange)');
  assert.equal(label('L'), 'Angles');
  assert.equal(label('HSSR'), 'HSS Rectangular/Square');
  assert.equal(label('HSSC'), 'HSS Round');
  assert.equal(label('FB'), 'Flat Bar');
  assert.equal(label('SB'), 'Square Bar');
  assert.equal(label('RB'), 'Round Bar');
  assert.equal(label('PL'), 'Plate');
  assert.deepEqual(fams.filter((f) => f.custom).map((f) => f.key), ['FB', 'SB', 'RB', 'PL']);
  // a fresh array each call: callers cannot corrupt the library
  fams.pop();
  assert.equal(lib.families().length, 17);
});

test('sizes(): angles sort by long leg, short leg, thickness; others by depth then weight', () => {
  const angles = lib.sizes('L').map((name) => lib.get(name));
  assert.equal(angles.length, data.angle.length);
  for (let i = 1; i < angles.length; i++) {
    const a = angles[i - 1], b = angles[i];
    const ka = [a.d, a.b, a.t], kb = [b.d, b.b, b.t];
    const cmp = ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
    assert.ok(cmp <= 0, `${a.name} should not come after ${b.name}`);
  }
  assert.equal(lib.sizes('L')[0], 'L2X2X1/8');
  assert.equal(lib.sizes('L').at(-1), 'L12X12X1-3/8');
  assert.ok(lib.sizes('L').indexOf('L3X3X1/4') < lib.sizes('L').indexOf('L3X3X3/8'));
  assert.ok(lib.sizes('L').indexOf('L3X2X1/4') < lib.sizes('L').indexOf('L3X3X3/16'));

  for (const key of ['W', 'M', 'S', 'HP', 'C', 'MC', 'WT', 'MT', 'ST']) {
    const recs = lib.sizes(key).map((name) => lib.get(name));
    const nominal = (r) => parseFloat(/^[A-Z]+(\d+(?:\.\d+)?)/.exec(r.name)[1]);
    for (let i = 1; i < recs.length; i++) {
      const a = recs[i - 1], b = recs[i];
      assert.ok(nominal(a) < nominal(b) || (nominal(a) === nominal(b) && a.W <= b.W), `${key}: ${a.name} before ${b.name}`);
    }
  }
  assert.equal(lib.sizes('W')[0], 'W4X13');
  assert.equal(lib.sizes('W').at(-1), 'W44X335');
  assert.ok(lib.sizes('W').indexOf('W8X31') < lib.sizes('W').indexOf('W8X67'));
  assert.ok(lib.sizes('W').indexOf('W14X426') > lib.sizes('W').indexOf('W14X22'), 'W14s stay together');
  assert.ok(lib.sizes('W').indexOf('W14X426') < lib.sizes('W').indexOf('W16X26'), 'W14s before W16s');

  const rect = lib.sizes('HSSR').map((name) => lib.get(name));
  for (let i = 1; i < rect.length; i++) {
    const a = rect[i - 1], b = rect[i];
    assert.ok((a.Ht - b.Ht || a.Bout - b.Bout || a.tnom - b.tnom) <= 0, `HSSR: ${a.name} before ${b.name}`);
  }
  const round = lib.sizes('HSSC').map((name) => lib.get(name));
  for (let i = 1; i < round.length; i++) assert.ok((round[i - 1].OD - round[i].OD || round[i - 1].tnom - round[i].tnom) <= 0);
  const pipe = lib.sizes('PIPE');
  assert.ok(pipe.indexOf('Pipe2STD') < pipe.indexOf('Pipe2XS') && pipe.indexOf('Pipe2XS') < pipe.indexOf('Pipe2XXS'));
});

test('sizes() / records(): every size resolves back to its own record; unknown family is empty', () => {
  for (const f of lib.families()) {
    const names = lib.sizes(f.key);
    assert.equal(names.length, f.count, `${f.key} size count`);
    assert.deepEqual(lib.records(f.key).map((r) => r.name), names);
    for (const name of names) {
      const rec = lib.get(name);
      assert.ok(rec, `${f.key}: ${name} resolves`);
      assert.equal(rec.name, name);
      assert.equal(rec.family, f.key);
    }
  }
  assert.deepEqual(lib.sizes('NOPE'), []);
  assert.deepEqual(lib.sizes('l').slice(0, 1), ['L2X2X1/8'], 'family key is case-insensitive');
  assert.ok(lib.sizes('FB').includes('FB 3x1/4'), 'bar families list common stock');
  assert.ok(lib.sizes('PL').includes('PL 1/2x6'));
});

test('get(): case, spacing, fraction and decimal variants resolve to the AISC record', () => {
  const cases = [
    ['W8x31', 'W8X31'], ['w8X31', 'W8X31'], ['  W8X31  ', 'W8X31'], ['W 8 x 31', 'W8X31'], ['W8×31', 'W8X31'],
    ['W8x31.0', 'W8X31'], ['HP8x36', 'HP8X36'], ['M8x6.5', 'M8X6.5'], ['S6x12.5', 'S6X12.5'],
    ['L3x3x1/4', 'L3X3X1/4'], ['L3x3x0.25', 'L3X3X1/4'], ['l 3 x 3 x .25', 'L3X3X1/4'],
    ['L3-1/2x3x1/4', 'L3-1/2X3X1/4'], ['L3 1/2 x 3 x 1/4', 'L3-1/2X3X1/4'], ['L3.5x3x.25', 'L3-1/2X3X1/4'],
    ['L3x4x3/8', 'L4X3X3/8'], // legs given short-first
    ['HSS 3x3x3/16', 'HSS3X3X3/16'], ['hss3x3x3/16', 'HSS3X3X3/16'], ['HSS3X3X.1875', 'HSS3X3X3/16'],
    ['HSS4x6x1/4', 'HSS6X4X1/4'], ['HSS3 1/2 x 2 x 1/4', 'HSS3-1/2X2X1/4'],
    ['HSS4.000X0.250', 'HSS4.000X0.250'], ['HSS4x.25', 'HSS4.000X0.250'], ['HSS 4 x 0.25', 'HSS4.000X0.250'],
    ['hss6x2x14ga', 'HSS6X2X14Ga'],
    ['PIPE 2 STD', 'Pipe2STD'], ['pipe2std', 'Pipe2STD'], ['Pipe 2-1/2 XS', 'Pipe2-1/2XS'],
    ['PIPE 2 1/2 XXS', 'Pipe2-1/2XXS'], ['Pipe 2.5 STD', 'Pipe2-1/2STD'], ['Pipe 3/4 STD', 'Pipe3/4STD'],
    ['C6x10.5', 'C6X10.5'], ['MC8x8.5', 'MC8X8.5'], ['WT6x13', 'WT6X13'], ['wt 6 x 13', 'WT6X13'],
    ['ST2x3.85', 'ST2X3.85'], ['MT4x3.25', 'MT4X3.25'],
  ];
  for (const [input, want] of cases) {
    const rec = lib.get(input);
    assert.ok(rec, `"${input}" should resolve`);
    assert.equal(rec.name, want, `"${input}"`);
  }
  assert.equal(lib.get('W8x31'), lib.get('W8X31'), 'same frozen record object');
  assert.ok(Object.isFrozen(lib.get('W8X31')));
  assert.equal(lib.get(lib.get('W8X31')), lib.get('W8X31'), 'a record resolves to itself');
  for (const bad of ['', '   ', 'W8x32', 'foo', 'L3x3', 'HSS', 'Pipe 2 SCH40', 'FB', 'PL 1/2', 'RB 1x2', undefined, null, 42, {}]) {
    assert.equal(lib.get(bad), null, `${JSON.stringify(bad)} should not resolve`);
  }
});

test('get() resolves bar stock labels and aliases', () => {
  const fb = lib.get('fb 3 x 1/4');
  assert.equal(fb.family, 'FB');
  assert.equal(fb.w, 3);
  assert.equal(fb.t, 0.25);
  assert.equal(lib.get('PL 1/2x6').w, 6);
  assert.equal(lib.get('PL 1/2x6').t, 0.5);
  assert.equal(lib.get('Plate 3/8 x 12').name, 'PL 3/8x12');
  assert.equal(lib.get('SB 1').s, 1);
  assert.equal(lib.get('Square 1-1/4').name, 'SB 1-1/4');
  assert.equal(lib.get('RB 3/4').d, 0.75);
  assert.equal(lib.get('round 1 1/2').name, 'RB 1-1/2');
  assert.deepEqual(lib.get('FB 3x1/4'), lib.bar('FB', { w: 3, t: 0.25 }));
});

// ---- bar stock -----------------------------------------------------------------------------------

test('bar(): areas, labels, dims, weights', () => {
  const fb = lib.bar('FB', { w: 3, t: 0.25 });
  near(sectionProfile(fb).area, 0.75, 1e-12, 'FB area');
  assert.equal(fb.A, 0.75);
  assert.equal(sectionLabel(fb), 'FB 3x1/4');
  assert.deepEqual(shapeDims(fb), { depth: 0.25, width: 3 });
  near(weightPerFoot(fb), (0.75 / 144) * 490, 1e-12, 'FB weight');
  near(weightPerFoot(fb), 2.552, 0.001, 'FB 3x1/4 is 2.55 lb/ft');

  const rb = lib.bar('RB', { d: 1 });
  near(sectionProfile(rb).area, Math.PI / 4, 1e-12, 'RB area');
  assert.equal(sectionLabel(rb), 'RB 1');
  assert.equal(sectionLabel(lib.bar('RB', { d: 0.75 })), 'RB 3/4');
  assert.deepEqual(shapeDims(rb), { depth: 1, width: 1 });
  near(weightPerFoot(rb), (Math.PI / 4 / 144) * 490, 1e-12);
  assert.deepEqual(sectionProfile(rb).outer.map((s) => s.type), ['arc', 'arc'], 'circle is two arcs');

  const sb = lib.bar('SB', { s: 1 });
  near(sectionProfile(sb).area, 1, 1e-12, 'SB area');
  assert.equal(sectionLabel(sb), 'SB 1');
  near(weightPerFoot(sb), 3.4028, 0.0001, 'SB 1 is 3.40 lb/ft');

  const pl = lib.bar('PL', { w: 6, t: 0.5 });
  near(sectionProfile(pl).area, 3, 1e-12, 'PL area');
  assert.equal(sectionLabel(pl), 'PL 1/2x6');
  assert.deepEqual(shapeDims(pl), { depth: 0.5, width: 6 });
  assert.equal(pl.family, 'PL');

  assert.equal(sectionLabel(lib.bar('FB', { w: 1.5, t: 0.1875 })), 'FB 1-1/2x3/16');
  assert.equal(sectionLabel(lib.bar('RB', { d: 1.125 })), 'RB 1-1/8');
  assert.equal(sectionLabel(lib.bar('FB', { w: 2, t: 0.1196 })), 'FB 2x0.1196', 'non-fraction thickness stays decimal');
  assert.equal(sectionLabel(lib.bar('rb', 0.5)), 'RB 1/2', 'kind is case-insensitive, bare number accepted');

  assert.ok(Object.isFrozen(fb));
  assert.throws(() => lib.bar('FB', { w: 3 }), RangeError);
  assert.throws(() => lib.bar('FB', { w: -3, t: 1 }), RangeError);
  assert.throws(() => lib.bar('RB', { d: 0 }), RangeError);
  assert.throws(() => lib.bar('XX', { d: 1 }), RangeError);
});

test('every bar label parses back to the same bar', () => {
  for (const key of ['FB', 'SB', 'RB', 'PL']) {
    for (const rec of lib.records(key)) {
      const back = lib.get(sectionLabel(rec));
      assert.ok(back, rec.name);
      assert.deepEqual(back, rec);
    }
  }
});

// ---- labels, weights, dims -----------------------------------------------------------------------

test('sectionLabel(): shop labels', () => {
  const label = (n) => sectionLabel(lib.get(n));
  assert.equal(label('W8X31'), 'W8x31');
  assert.equal(label('L3X3X1/4'), 'L3x3x1/4');
  assert.equal(label('L3-1/2X3X1/4'), 'L3-1/2x3x1/4');
  assert.equal(label('HSS3X3X3/16'), 'HSS3x3x3/16');
  assert.equal(label('HSS4.000X0.250'), 'HSS4.000x0.250');
  assert.equal(label('HSS6X2X14Ga'), 'HSS6x2x14Ga');
  assert.equal(label('Pipe2STD'), 'PIPE 2 STD');
  assert.equal(label('Pipe2-1/2XS'), 'PIPE 2-1/2 XS');
  assert.equal(label('Pipe12XXS'), 'PIPE 12 XXS');
  assert.equal(label('C6X10.5'), 'C6x10.5');
  assert.equal(label('MC8X8.5'), 'MC8x8.5');
  assert.equal(label('WT6X13'), 'WT6x13');
  assert.equal(label('S6X12.5'), 'S6x12.5');
});

test('every catalog label round-trips through get() to the identical record', () => {
  for (const f of lib.families()) {
    if (f.custom) continue;
    for (const rec of lib.records(f.key)) assert.equal(lib.get(sectionLabel(rec)), rec, sectionLabel(rec));
  }
});

test('weightPerFoot() and shapeDims()', () => {
  assert.equal(weightPerFoot(lib.get('W8X31')), 31);
  assert.equal(weightPerFoot(lib.get('Pipe2STD')), data.round.find((r) => r.name === 'Pipe2STD').W);
  assert.deepEqual(shapeDims(lib.get('W8X31')), { depth: 8, width: 8 });
  assert.deepEqual(shapeDims(lib.get('L4X3X3/8')), { depth: 4, width: 3 });
  assert.deepEqual(shapeDims(lib.get('HSS6X4X1/4')), { depth: 6, width: 4 });
  assert.deepEqual(shapeDims(lib.get('Pipe2STD')), { depth: 2.375, width: 2.375 });
  const c = lib.get('C6X10.5');
  assert.deepEqual(shapeDims(c), { depth: c.d, width: c.bf });
  // raw JSON rows are accepted too
  const raw = data.angle.find((r) => r.name === 'L4X3X3/8');
  assert.deepEqual(shapeDims(raw), { depth: 4, width: 3 });
  assert.equal(weightPerFoot(raw), raw.W);
  assert.equal(sectionLabel(raw), 'L4x3x3/8');
  near(sectionProfile(raw).area, sectionProfile(lib.get('L4X3X3/8')).area, 1e-12);
  const rawHss = data.hss_rect.find((r) => r.name === 'HSS3X3X3/16');
  assert.equal(sectionProfile(rawHss).holes.length, 1);
});

test('parseInches() / formatInches()', () => {
  assert.equal(parseInches('3'), 3);
  assert.equal(parseInches('0.25'), 0.25);
  assert.equal(parseInches('.25'), 0.25);
  assert.equal(parseInches('3/16'), 0.1875);
  assert.equal(parseInches('1-1/2'), 1.5);
  assert.equal(parseInches('1 1/2'), 1.5);
  assert.equal(parseInches('2"'), 2);
  assert.ok(Number.isNaN(parseInches('abc')));
  assert.ok(Number.isNaN(parseInches('1/0')));
  assert.ok(Number.isNaN(parseInches('')));
  assert.equal(formatInches(0.25), '1/4');
  assert.equal(formatInches(1.5), '1-1/2');
  assert.equal(formatInches(0.1875), '3/16');
  assert.equal(formatInches(2), '2');
  assert.equal(formatInches(12.5), '12-1/2');
  assert.equal(formatInches(0.015625), '1/64');
  assert.equal(formatInches(0.1196), '0.1196');
  for (const x of [0.125, 0.375, 1.0625, 7.75, 0.0625]) near(parseInches(formatInches(x)), x, 1e-12);
});

test('exact loop measurements: area, moments, bbox, sweep', () => {
  const circle = (cx, cy, r, ccw) => {
    const s = ccw ? Math.PI : -Math.PI;
    return [
      { type: 'arc', c: [cx, cy], r, a0: 0, a1: s, ccw },
      { type: 'arc', c: [cx, cy], r, a0: Math.PI, a1: Math.PI + s, ccw },
    ];
  };
  const c = circle(3, -1, 2, true);
  const m = loopMoments(c);
  near(m.A, 4 * Math.PI, 1e-12, 'circle area');
  near(m.Mx / m.A, 3, 1e-12, 'circle centroid x');
  near(m.My / m.A, -1, 1e-12, 'circle centroid y');
  near(loopArea(circle(0, 0, 1, false)), -Math.PI, 1e-12, 'CW circle is negative');
  const bb = loopBBox(c);
  near(bb.min[0], 1, 1e-12); near(bb.min[1], -3, 1e-12); near(bb.max[0], 5, 1e-12); near(bb.max[1], 1, 1e-12);
  // half-disc: line + arc, centroid of a semicircle is 4r/(3 pi) from the diameter
  const half = [
    { type: 'line', a: [-1, 0], b: [1, 0] },
    { type: 'arc', c: [0, 0], r: 1, a0: 0, a1: Math.PI, ccw: true },
  ];
  const hm = loopMoments(half);
  near(hm.A, Math.PI / 2, 1e-12, 'half disc area');
  near(hm.My / hm.A, 4 / (3 * Math.PI), 1e-12, 'half disc centroid');
  near(hm.Mx / hm.A, 0, 1e-12);
  near(arcSweep({ a0: 5, a1: 1, ccw: true }), TAU - 4, 1e-12);
  near(arcSweep({ a0: 1, a1: 5, ccw: false }), -(TAU - 4), 1e-12);
  near(arcSweep({ a0: 0, a1: Math.PI, ccw: true }), Math.PI, 1e-12);
});

// ---- section profiles ----------------------------------------------------------------------------

const REPRESENTATIVE = [
  'W8X31', 'W12X26', 'S6X12.5', 'C6X10.5', 'MC8X8.5', 'L3X3X1/4', 'L4X3X3/8',
  'HSS3X3X3/16', 'HSS6X4X1/4', 'HSS4.000X0.250', 'Pipe2STD', 'WT6X13',
];

/** Signed area and first moments of a sampled polyline (independent of the module). */
function polyMoments(pts) {
  let A = 0, Mx = 0, My = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const cr = p[0] * q[1] - q[0] * p[1];
    A += cr / 2;
    Mx += ((p[0] + q[0]) * cr) / 6;
    My += ((p[1] + q[1]) * cr) / 6;
  }
  return { A, Mx, My };
}

/** Every profile invariant for one shape; returns the profile. */
function checkProfile(rec, opts) {
  const label = `${rec.name}${opts?.fillets === false ? ' (plain)' : ''}`;
  const p = sectionProfile(rec, opts);
  assertLoopValid(p.outer, `${label} outer`);
  p.holes.forEach((h, i) => assertLoopValid(h, `${label} hole ${i}`));

  // orientation from an independent sampled outline: outer CCW, holes CW
  assert.ok(shoelace(polyline(p.outer, 200)) > 0, `${label}: outer must be CCW`);
  for (const h of p.holes) assert.ok(shoelace(polyline(h, 200)) < 0, `${label}: hole must be CW`);
  assert.ok(loopArea(p.outer) > 0);
  for (const h of p.holes) assert.ok(loopArea(h) < 0);

  // bbox size and origin at the bbox centre
  const box = expectedBox(rec);
  near(p.bbox.max[0] - p.bbox.min[0], box.w, 1e-9, `${label} width`);
  near(p.bbox.max[1] - p.bbox.min[1], box.h, 1e-9, `${label} height`);
  near(p.bbox.min[0], -box.w / 2, 1e-9, `${label} min x`);
  near(p.bbox.max[1], box.h / 2, 1e-9, `${label} max y`);
  const pb = polyBBox(polyline(p.outer, 4000));
  for (const k of [0, 1]) {
    near(pb.min[k], p.bbox.min[k], 1e-6, `${label} sampled bbox min ${k}`);
    near(pb.max[k], p.bbox.max[k], 1e-6, `${label} sampled bbox max ${k}`);
  }

  // area and centroid against the sampled outline (outer minus holes)
  let tot = polyMoments(polyline(p.outer));
  for (const h of p.holes) {
    const m = polyMoments(polyline(h));
    tot = { A: tot.A + m.A, Mx: tot.Mx + m.Mx, My: tot.My + m.My };
  }
  near(p.area, tot.A, Math.abs(tot.A) * 1e-5, `${label} area`);
  near(p.centroid[0], tot.Mx / tot.A, 1e-5, `${label} centroid x`);
  near(p.centroid[1], tot.My / tot.A, 1e-5, `${label} centroid y`);
  return p;
}

test('representative shapes: bbox = AISC dims, area within 4% of A, closed loops, CCW outer / CW holes', () => {
  for (const name of REPRESENTATIVE) {
    const rec = lib.get(name);
    assert.ok(rec, name);
    const p = checkProfile(rec);
    const dev = Math.abs(p.area - rec.A) / rec.A;
    assert.ok(dev < 0.04, `${name}: area ${p.area.toFixed(4)} vs AISC ${rec.A} (${(dev * 100).toFixed(2)}%)`);
    assert.equal(p.holes.length, ['HSSR', 'HSSC', 'PIPE'].includes(rec.family) ? 1 : 0, `${name} holes`);
    checkProfile(rec, { fillets: false });
  }
  // dims straight from the AISC fields
  const w = sectionProfile(lib.get('W8X31')).bbox;
  near(w.max[0] - w.min[0], data.wide_flange.find((r) => r.name === 'W8X31').bf, 1e-9);
  near(w.max[1] - w.min[1], 8, 1e-9);
  const pipe = sectionProfile(lib.get('Pipe2STD')).bbox;
  near(pipe.max[0] - pipe.min[0], 2.375, 1e-9);
});

test('angles: long leg vertical, short leg horizontal, regardless of how the JSON labels d and b', () => {
  const l8 = sectionProfile(lib.get('L8X4X1')).bbox;
  near(l8.max[0] - l8.min[0], 4, 1e-9, 'L8X4X1 width (short leg)');
  near(l8.max[1] - l8.min[1], 8, 1e-9, 'L8X4X1 height (long leg)');
  assert.deepEqual(shapeDims(lib.get('L4X3X3/8')), { depth: 4, width: 3 });
  for (const raw of data.angle) {
    const rec = lib.get(raw.name);
    assert.ok(rec.d >= rec.b, `${raw.name}: record d is the long leg`);
    const p = sectionProfile(rec);
    near(p.bbox.max[1] - p.bbox.min[1], Math.max(raw.d, raw.b), 1e-9, `${raw.name} height`);
    near(p.bbox.max[0] - p.bbox.min[0], Math.min(raw.d, raw.b), 1e-9, `${raw.name} width`);
    // AISC x (horizontal) and y (vertical) centroid distances from the heel
    near(p.centroid[0] - p.bbox.min[0], raw.x, 0.03, `${raw.name} centroid x from heel`);
    near(p.centroid[1] - p.bbox.min[1], raw.y, 0.03, `${raw.name} centroid y from heel`);
  }
});

test('fillets:false gives plain polygons; fillets add the documented radii', () => {
  const lineCount = (loop) => loop.filter((s) => s.type === 'line').length;
  const arcs = (loop) => loop.filter((s) => s.type === 'arc');

  const w = lib.get('W8X31');
  const plain = sectionProfile(w, { fillets: false });
  assert.equal(plain.outer.length, 12);
  assert.equal(lineCount(plain.outer), 12);
  near(plain.area, 2 * w.bf * w.tf + (w.d - 2 * w.tf) * w.tw, 1e-9, 'W8X31 plain polygon area');
  const filleted = sectionProfile(w);
  assert.equal(arcs(filleted.outer).length, 4);
  for (const a of arcs(filleted.outer)) {
    near(a.r, w.kdes - w.tf, 1e-12, 'W root fillet radius = kdes - tf');
    assert.equal(a.ccw, false, 'concave root fillet runs clockwise');
  }
  assert.ok(filleted.area > plain.area, 'root fillets add material');

  const l = lib.get('L3X3X1/4');
  const lp = sectionProfile(l, { fillets: false });
  assert.equal(lp.outer.length, 6);
  near(lp.area, l.t * (l.d + l.b - l.t), 1e-9, 'angle plain polygon area');
  const radii = arcs(sectionProfile(l).outer).map((a) => +a.r.toFixed(12)).sort((a, b) => a - b);
  assert.deepEqual(radii, [l.t / 2, l.t / 2, l.kdes - l.t].map((v) => +v.toFixed(12)).sort((a, b) => a - b),
    'two toe radii t/2 and one root fillet kdes - t');

  const h = lib.get('HSS3X3X3/16');
  const hp = sectionProfile(h, { fillets: false });
  assert.equal(hp.outer.length, 4);
  assert.equal(hp.holes.length, 1);
  assert.equal(hp.holes[0].length, 4);
  near(hp.area, h.Ht * h.Bout - (h.Ht - 2 * h.tdes) * (h.Bout - 2 * h.tdes), 1e-9, 'HSS plain polygon area');
  const hs = sectionProfile(h);
  const outerArcs = arcs(hs.outer), holeArcs = arcs(hs.holes[0]);
  assert.equal(outerArcs.length, 4);
  assert.equal(holeArcs.length, 4);
  for (const a of outerArcs) { near(a.r, 2 * h.tdes, 1e-12, 'HSS outside radius'); assert.equal(a.ccw, true); }
  for (const a of holeArcs) { near(a.r, h.tdes, 1e-12, 'HSS inside radius'); assert.equal(a.ccw, false); }

  // round sections stay round with fillets off
  const pipe = sectionProfile(lib.get('Pipe2STD'), { fillets: false });
  assert.deepEqual(pipe.outer.map((s) => s.type), ['arc', 'arc']);
  assert.equal(pipe.holes.length, 1);
  const od = lib.get('Pipe2STD');
  near(pipe.outer[0].r, od.OD / 2, 1e-12);
  near(pipe.holes[0][0].r, od.OD / 2 - od.tdes, 1e-12);
});

test('shape orientation: channel web on the left, tee stem down, W symmetric about the origin', () => {
  const c = lib.get('C6X10.5');
  const cp = sectionProfile(c);
  near(cp.bbox.min[0], -c.bf / 2, 1e-12, 'back of web at x = -bf/2');
  assert.ok(cp.centroid[0] < 0 && cp.centroid[0] > cp.bbox.min[0], 'channel centroid sits toward the web');
  near(cp.centroid[1], 0, 1e-9);
  // sample a point inside the web and one inside the open side of the channel
  const inside = (p, pt) => {
    const poly = polyline(p.outer, 100);
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  assert.ok(inside(cp, [cp.bbox.min[0] + c.tw / 2, 0]), 'web material on the left');
  assert.ok(!inside(cp, [cp.bbox.max[0] - c.tw, 0]), 'open side of the channel on the right');
  assert.ok(inside(cp, [cp.bbox.max[0] - 0.01, cp.bbox.max[1] - c.tf / 2]), 'flange reaches +x');

  const wt = lib.get('WT6X13');
  const tp = sectionProfile(wt);
  assert.ok(inside(tp, [0, tp.bbox.min[1] + 0.05]), 'stem at the bottom');
  assert.ok(!inside(tp, [wt.bf / 2 - 0.05, tp.bbox.min[1] + 0.05]), 'no flange at the bottom');
  assert.ok(inside(tp, [wt.bf / 2 - 0.05, tp.bbox.max[1] - wt.tf / 2]), 'flange on top');
  near(wt.d / 2 - tp.centroid[1], wt.y, 0.01, 'WT6X13 centroid depth below the flange face');
  for (const t of data.tee) {
    const rec = lib.get(t.name);
    const q = sectionProfile(rec);
    near(rec.d / 2 - q.centroid[1], t.y, 0.07, `${t.name} centroid depth`);
  }

  const wp = sectionProfile(lib.get('W8X31'));
  near(wp.centroid[0], 0, 1e-9);
  near(wp.centroid[1], 0, 1e-9);
});

// ---- anchors ---------------------------------------------------------------------------------------

test('anchors: center, bbox points, centroid, and the angle heel', () => {
  const NAMES = ['top-left', 'top', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right'];
  for (const name of REPRESENTATIVE) {
    const p = sectionProfile(lib.get(name));
    assert.deepEqual(p.anchors.center, [0, 0], `${name} center`);
    const [x0, y0] = p.bbox.min, [x1, y1] = p.bbox.max;
    const want = {
      'top-left': [x0, y1], top: [0, y1], 'top-right': [x1, y1],
      left: [x0, 0], right: [x1, 0],
      'bottom-left': [x0, y0], bottom: [0, y0], 'bottom-right': [x1, y0],
    };
    for (const k of NAMES) {
      assert.ok(Array.isArray(p.anchors[k]) && p.anchors[k].length === 2, `${name} anchor ${k}`);
      near(p.anchors[k][0], want[k][0], 1e-9, `${name} ${k}.x`);
      near(p.anchors[k][1], want[k][1], 1e-9, `${name} ${k}.y`);
    }
    assert.deepEqual(p.anchors.centroid, p.centroid, `${name} centroid anchor`);
    assert.equal('heel' in p.anchors, lib.get(name).family === 'L', `${name}: heel only on angles`);
  }

  const l = lib.get('L4X3X3/8');
  const lp = sectionProfile(l);
  assert.deepEqual(lp.anchors.heel, lp.bbox.min, 'heel is the bbox bottom-left');
  assert.deepEqual(lp.anchors.heel, lp.anchors['bottom-left']);
  near(lp.anchors.heel[0], -1.5, 1e-12);
  near(lp.anchors.heel[1], -2, 1e-12);
  // the heel is a real, sharp vertex of the outline, and the legs run +x and +y from it
  const startsAtHeel = lp.outer.some((s) => s.type === 'line' && s.a[0] === lp.anchors.heel[0] && s.a[1] === lp.anchors.heel[1]);
  assert.ok(startsAtHeel, 'heel vertex present');
  assert.ok(lp.anchors.centroid[0] > lp.anchors.heel[0] && lp.anchors.centroid[1] > lp.anchors.heel[1]);

  // bar stock has bbox anchors but no heel
  const rb = sectionProfile(lib.bar('RB', { d: 2 }));
  assert.deepEqual(rb.anchors.right, [1, 0]);
  assert.deepEqual(rb.anchors.top, [0, 1]);
  assert.equal('heel' in rb.anchors, false);
});

// ---- whole database --------------------------------------------------------------------------------

test('every AISC shape builds a valid profile (fillets on and off) with area within 7% of A', () => {
  let n = 0;
  for (const f of lib.families()) {
    if (f.custom) continue;
    for (const rec of lib.records(f.key)) {
      const p = sectionProfile(rec);
      assertLoopValid(p.outer, rec.name);
      p.holes.forEach((h) => assertLoopValid(h, `${rec.name} hole`));
      assert.ok(loopArea(p.outer) > 0 && p.holes.every((h) => loopArea(h) < 0), `${rec.name} orientation`);
      const box = expectedBox(rec);
      near(p.bbox.max[0] - p.bbox.min[0], box.w, 1e-9, `${rec.name} width`);
      near(p.bbox.max[1] - p.bbox.min[1], box.h, 1e-9, `${rec.name} height`);
      const dev = Math.abs(p.area - rec.A) / rec.A;
      assert.ok(dev < 0.07, `${rec.name}: area off by ${(dev * 100).toFixed(2)}%`);
      assert.ok(Number.isFinite(p.centroid[0]) && Number.isFinite(p.centroid[1]), `${rec.name} centroid`);

      const q = sectionProfile(rec, { fillets: false });
      assertLoopValid(q.outer, `${rec.name} plain`);
      q.holes.forEach((h) => assertLoopValid(h, `${rec.name} plain hole`));
      if (!['HSSC', 'PIPE'].includes(rec.family)) {
        assert.ok([q.outer, ...q.holes].every((loop) => loop.every((s) => s.type === 'line')), `${rec.name}: plain is all lines`);
      }
      near(q.bbox.max[0] - q.bbox.min[0], box.w, 1e-9, `${rec.name} plain width`);
      n++;
    }
  }
  assert.equal(n, ['wide_flange', 'channel', 'angle', 'hss_rect', 'round', 'tee'].reduce((a, k) => a + data[k].length, 0));
});

test('bad input is rejected clearly', () => {
  assert.throws(() => createLibrary(null), TypeError);
  assert.throws(() => createLibrary(undefined), TypeError);
  assert.throws(() => sectionProfile(null), TypeError);
  assert.throws(() => sectionProfile('W8X31'), TypeError);
  assert.throws(() => sectionProfile({ name: 'X', type: 'ZZ' }), /unknown section type/);
  // an ES-module wrapper ({ default: data }) is unwrapped
  assert.equal(createLibrary({ default: data }).sizes('W').length, lib.sizes('W').length);
  // a library built from a trimmed data set still works
  const mini = createLibrary({ source: 'test', angle: data.angle.slice(0, 3) });
  assert.equal(mini.source, 'test');
  assert.equal(mini.sizes('L').length, 3);
  assert.equal(mini.sizes('W').length, 0);
  assert.equal(mini.get('W8X31'), null);
});
