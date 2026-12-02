// Round air devices (round 7: a corridor's duct mounted diffusers drawn as a small ring with an X in it inside a dashed
// ring of their face size were never found - only square faces were looked for - and their "TYP. OF n" tag stacked them
// all at its leader): an X in a ring of a face size the schedule names, with a ring inside it, is a device; a round duct
// turning up or down (an X in one ring) is not; a "TYP" tag's alike devices are reached one from another down a row.
// Made-up drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findRoundDevices } from '../src/jdtakeoff/engine/symbols.js';
import { linkTags } from '../src/jdtakeoff/engine/tags.js';

const PPF = 18; // 1/4" = 1'-0"
/** A ring of chords round (cx, cy), r points; only the arcs within `half` degrees of the given directions when dashed. */
function ring(segs, cx, cy, r, { n = 32, dashed = null } = {}) {
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 2 * Math.PI, b = ((k + 0.6) / n) * 2 * Math.PI;
    if (dashed) {
      const deg = ((a * 180) / Math.PI + 360) % 360;
      if (!dashed.dirs.some((d) => Math.abs(((deg - d + 540) % 360) - 180) <= dashed.half)) continue;
    }
    segs.push({ x1: cx + r * Math.cos(a), y1: cy + r * Math.sin(a), x2: cx + r * Math.cos(b), y2: cy + r * Math.sin(b) });
  }
}
/** An X of four arms from near the middle out to r. */
function arms(segs, cx, cy, r) {
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    const u = Math.SQRT1_2;
    segs.push({ x1: cx + sx * u * 0.25 * r, y1: cy + sy * u * 0.25 * r, x2: cx + sx * u * r, y2: cy + sy * u * r });
  }
}
/** The diffuser: a 9" ring with an X in it, a dashed ring of its 22" face on its two sides. */
function diffuser(segs, cx, cy) {
  ring(segs, cx, cy, (4.5 / 12) * PPF);
  arms(segs, cx, cy, (4.5 / 12) * PPF);
  ring(segs, cx, cy, (11 / 12) * PPF, { n: 48, dashed: { dirs: [0, 180], half: 42 } });
}

test('an X in a ring of a face size the schedule names, a ring inside it, is a device; a round duct turning down is not', () => {
  const segs = [];
  const y = 400;
  const xs = [200, 200 + 15 * PPF, 200 + 30 * PPF];
  for (const x of xs) diffuser(segs, x, y);
  // a 10" round duct turning down: an X across its ring, the ring its own size
  const r10 = (5 / 12) * PPF;
  ring(segs, 900, 700, r10);
  segs.push({ x1: 900 - r10 * Math.SQRT1_2, y1: 700 - r10 * Math.SQRT1_2, x2: 900 + r10 * Math.SQRT1_2, y2: 700 + r10 * Math.SQRT1_2 });
  segs.push({ x1: 900 - r10 * Math.SQRT1_2, y1: 700 + r10 * Math.SQRT1_2, x2: 900 + r10 * Math.SQRT1_2, y2: 700 - r10 * Math.SQRT1_2 });
  // a ring with no X (a thermostat), an X with no ring
  ring(segs, 600, 700, (11 / 12) * PPF);
  arms(segs, 300, 700, 8);
  // a 22" round riser: an X across one ring of a face's size - no ring inside it
  const r22 = (11 / 12) * PPF;
  ring(segs, 1200, 700, r22);
  segs.push({ x1: 1200 - r22 * Math.SQRT1_2, y1: 700 - r22 * Math.SQRT1_2, x2: 1200 + r22 * Math.SQRT1_2, y2: 700 + r22 * Math.SQRT1_2 });
  segs.push({ x1: 1200 - r22 * Math.SQRT1_2, y1: 700 + r22 * Math.SQRT1_2, x2: 1200 + r22 * Math.SQRT1_2, y2: 700 - r22 * Math.SQRT1_2 });
  const sizes = [{ dia: (22 / 12) * PPF, face: true }, { dia: (10 / 12) * PPF, face: false }];
  const found = findRoundDevices(segs, sizes);
  assert.equal(found.length, 3, 'the three diffusers only');
  for (const [i, x] of xs.entries()) {
    const d = found.find((q) => Math.abs(q.cx - x) < 0.5 && Math.abs(q.cy - y) < 0.5);
    assert.ok(d, `diffuser ${i + 1} at its middle`);
    assert.ok(Math.abs(d.w - (22 / 12) * PPF) < 1.2 && d.round && d.diag === 'x', 'its face ring, a supply');
  }
});

test('a TYP tag reaches its alike devices one from another down a row (15 ft apart, its leader on the middle one)', () => {
  const segs = [];
  const y = 400, xs = [200, 200 + 15 * PPF, 200 + 30 * PPF, 200 + 45 * PPF, 200 + 60 * PPF];
  for (const x of xs) diffuser(segs, x, y);
  const devices = findRoundDevices(segs, [{ dia: (22 / 12) * PPF, face: true }]);
  assert.equal(devices.length, 5);
  const tag = { letter: 'K2-7', cfm: 240, typ: 5, cx: xs[2] - 20, cy: y + 60, r: 10, leader: [xs[2] + 2, y + 2], devices: [], flags: [] };
  linkTags([tag], devices, { 'K2-7': { service: 'SA', facePt: [(22 / 12) * PPF, (22 / 12) * PPF], neckIn: 10 } }, { ptPerFt: PPF });
  assert.equal(tag.devices.length, 5, 'all five: the far ones reached from their neighbours');
  assert.deepEqual(tag.flags, []);
  assert.ok(devices.every((d) => d.letter === 'K2-7' && d.cfm === 240));
});
