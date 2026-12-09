// A unit drawn as nested rectangles is measured whole (tk1, round 136): the outermost rectangle that closes round it,
// each a few inches from the last; the room's wall or a pad further off is never taken. Made-up lines, 1/4" = 1'-0".
import test from 'node:test';
import assert from 'node:assert/strict';
import { growUnitBox, growShape, trimFlex, extendOverHatch, growOuter } from '../src/jdtakeoff/engine/unitbox.js';

const ppf = 18;
const rect = (x0, y0, x1, y1) => [
  { x1: x0, y1: y0, x2: x1, y2: y0 }, { x1: x1, y1: y0, x2: x1, y2: y1 },
  { x1: x1, y1: y1, x2: x0, y2: y1 }, { x1: x0, y1: y1, x2: x0, y2: y0 },
];
const wide = (b) => ({ w: b.x1 - b.x0, h: b.y1 - b.y0 });

test('three nested squares are one unit: the box grows to the outermost, and stops at a wall a foot further out', () => {
  const segs = [...rect(100, 100, 130, 120), ...rect(97, 97, 133, 123), ...rect(94, 94, 136, 126), ...rect(60, 60, 170, 160)];
  const g = growUnitBox({ x0: 100, y0: 100, x1: 130, y1: 120 }, segs, ppf);
  assert.deepEqual(wide(g), { w: 42, h: 32 }, 'out to the outermost square of the nest');
  assert.ok(g.x0 > 60 && g.x1 < 170, 'not to the room round it');
});

test('a box with nothing round it, or open on one side, does not grow', () => {
  const box = { x0: 100, y0: 100, x1: 130, y1: 120 };
  assert.deepEqual(growUnitBox(box, rect(100, 100, 130, 120), ppf), box);
  const open = [...rect(100, 100, 130, 120), ...rect(97, 97, 133, 123).slice(0, 3)];
  assert.deepEqual(growUnitBox(box, open, ppf), box, 'three sides are no casing');
  // two lines that do not span the box
  const short = [...rect(100, 100, 130, 120), ...rect(97, 97, 110, 123)];
  assert.deepEqual(growUnitBox(box, short, ppf), box);
});

test('a unit\'s shape takes the grown length and width, centred; a slanted unit is left as drawn', () => {
  const segs = [...rect(100, 100, 130, 120), ...rect(96, 96, 134, 124)];
  const shape = { tag: 'EF-1', dir: [1, 0], nrm: [-0, 1], u0: 100, u1: 130, rho: 110, dPt: 20, wIn: (20 / ppf) * 12, a: [100, 110], b: [130, 110] };
  const g = growShape(shape, segs, ppf);
  assert.ok(g.grown && g.u1 - g.u0 > shape.u1 - shape.u0 && g.dPt > shape.dPt, 'longer and wider');
  assert.ok(Math.abs((g.a[0] + g.b[0]) / 2 - 115) < 1e-9 && Math.abs(g.a[1] - 110) < 1e-9, 'about the same middle');
  const slant = { ...shape, dir: [Math.SQRT1_2, Math.SQRT1_2], nrm: [-Math.SQRT1_2, Math.SQRT1_2] };
  assert.equal(growShape(slant, segs, ppf), slant);
  // a vertical unit: the same, along y
  const up = { ...shape, dir: [0, 1], nrm: [-1, 0], u0: 100, u1: 120, rho: -115, dPt: 30, a: [115, 100], b: [115, 120] };
  const gu = growShape(up, segs, ppf);
  assert.ok(gu.u1 - gu.u0 > 20 && gu.dPt > 30);
});

test('a box between flexible connectors: the hatched bands either end are cut off, the casing ends are the lines past them', () => {
  // casing from x 100 to 200 (y 100..130); a connector band 10 points wide each side (crossed strokes between lines across)
  const band = (x0, x1) => {
    const out = [{ x1: x0, y1: 100, x2: x0, y2: 130 }, { x1: x1, y1: 100, x2: x1, y2: 130 }];
    for (let i = 0; i < 3; i++) { const y = 100 + i * 10; out.push({ x1: x0, y1: y, x2: x1, y2: y + 10 }, { x1: x0, y1: y + 10, x2: x1, y2: y }); }
    return out;
  };
  const segs = [{ x1: 80, y1: 100, x2: 220, y2: 100 }, { x1: 80, y1: 130, x2: 220, y2: 130 }, ...band(80, 90), { x1: 100, y1: 100, x2: 100, y2: 130 }, ...band(210, 220), { x1: 200, y1: 100, x2: 200, y2: 130 }];
  const shape = { dir: [1, 0], nrm: [-0, 1], u0: 80, u1: 220, rho: 115, dPt: 30, a: [80, 115], b: [220, 115] };
  const t = trimFlex(shape, segs, 18);
  assert.ok(t.trimmed && t.u0 > 90 && t.u1 < 210, 'cut back past the bands');
  assert.ok(Math.abs(t.u0 - 100) < 1e-9 && Math.abs(t.u1 - 200) < 1e-9, 'to the lines across that end the casing');
  // no bands: nothing cut
  assert.equal(trimFlex(shape, segs.slice(0, 2), 18), shape);
});

test('a VAV casing is measured with its hatched reheat coil; no coil, no change', () => {
  // casing x 100..125 (18 wide); a coil band x 82..100 butting it, hatched corner to corner between lines across
  const segs = [{ x1: 82, y1: 100, x2: 82, y2: 118 }, { x1: 100, y1: 100, x2: 100, y2: 118 }];
  for (const o of [0, 0.4, 0.8]) segs.push({ x1: 82, y1: 100 + o, x2: 100, y2: 118 }, { x1: 82, y1: 118, x2: 100, y2: 100 + o });
  const shape = { dir: [1, 0], nrm: [-0, 1], u0: 100, u1: 125, rho: 109, dPt: 18, a: [100, 109], b: [125, 109] };
  const g = extendOverHatch(shape, segs, 18);
  assert.ok(g.extended && Math.abs(g.u0 - 82) < 1e-9 && g.u1 === 125, 'out to the coil\'s far line');
  assert.equal(extendOverHatch(shape, segs.slice(0, 2), 18), shape);
});

test('a unit drawn with sections: the outer outline wins over the section the reading paired', () => {
  const ppf = 18;
  // the outline 20 ft x 6 ft in points 360 x 108; a section divider pair 4 ft in from each end
  const segs = [...rect(0, 0, 360, 108), { x1: 90, y1: 0, x2: 90, y2: 108 }, { x1: 270, y1: 0, x2: 270, y2: 108 }, { x1: 93, y1: 4, x2: 93, y2: 104 }, { x1: 267, y1: 4, x2: 267, y2: 104 }];
  const section = { x0: 93, y0: 0, x1: 267, y1: 108 };
  const g = growOuter(section, segs, ppf, { maxFt: 6 });
  assert.deepEqual(g, { x0: 0, x1: 360, y0: 0, y1: 108 });
  const near = growOuter(section, segs, ppf, { maxFt: 3 });
  assert.ok(near.x0 > 0 && near.x1 < 360, 'no side more than 3 ft out: the outline is out of reach');
  assert.deepEqual(growOuter(section, rect(93, 0, 267, 108), ppf), section, 'nothing round it');
});

test('an air handler\'s outline is found round its tag: the smallest closed rectangle, not a dashed section nor an open U', async () => {
  const { boxAroundPoint } = await import('../src/jdtakeoff/engine/unitbox.js');
  const ppf = 9;
  const line = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });
  const rect = (x0, y0, x1, y1) => [line(x0, y0, x1, y0), line(x1, y0, x1, y1), line(x1, y1, x0, y1), line(x0, y1, x0, y0)];
  // 11 ft x 6 ft, walls too far apart to pair as a duct, with a dashed section rectangle inside (short strokes with gaps)
  const outer = rect(100, 100, 100 + 99, 100 + 54);
  const dashed = [];
  for (let x = 110; x < 150; x += 6) dashed.push(line(x, 110, x + 3, 110), line(x, 140, x + 3, 140));
  for (let y = 110; y < 140; y += 6) dashed.push(line(110, y, 110, y + 3), line(150, y, 150, y + 3));
  const box = boxAroundPoint([...outer, ...dashed], [160, 127], ppf);
  assert.ok(box, 'the outline closes round the tag');
  assert.ok(Math.abs((box.x1 - box.x0) / ppf - 11) < 0.3 && Math.abs((box.y1 - box.y0) / ppf - 6) < 0.3, 'it is the outer rectangle');
  // the tag outside the dashed one and inside the outer one: the dashed one never closes
  // an open U (no top) is no box; a point outside any rectangle finds none
  const open = outer.filter((g) => !(g.y1 === 154 && g.y2 === 154));
  assert.equal(boxAroundPoint(open, [160, 127], ppf), null, 'three sides are not a box');
  assert.equal(boxAroundPoint(outer, [400, 400], ppf), null, 'a point outside finds nothing');
  assert.equal(boxAroundPoint(rect(100, 100, 130, 120), [115, 110], ppf), null, 'a 3 ft box is no air handler');
});
