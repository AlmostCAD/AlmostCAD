// Room tags on a plan (round 7, found reading a lab renovation as a user: its air devices' Room column showed cfm
// numbers - a box's tag over its cfm and a unit's tag over its "... CFM" were read as rooms, while every "Room" over
// its number was missed for its small letters). Made-up tags and numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findRooms } from '../src/jdtakeoff/engine/plan.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';

const S = 9;
const word = (t, x, y) => ({ t, x0: x, y0: y, x1: x + 0.6 * S * t.length, y1: y + S, cx: x + 0.3 * S * t.length, cy: y + S / 2, size: S, ang: 0 });
// a line of words written left to right from x (y up: a line over another has the bigger y)
const line = (t, x, y) => {
  const words = [];
  let at = x;
  for (const p of t.split(' ')) { words.push(word(p, at, y)); at += 0.6 * S * (p.length + 1); }
  const x1 = at - 0.6 * S;
  return { t, words, x0: x, y0: y, x1, y1: y + S, cx: (x + x1) / 2, cy: y + S / 2, size: S };
};
const read = (lines) => findRooms(lines.flatMap((l) => l.words), lines, [], new SegIndex([]), null).map((r) => `${r.number} | ${r.name}`).sort();

test('a room number under its name: in capitals or not', () => {
  assert.deepEqual(read([line('OFFICE', 100, 120), line('101', 104, 108)]), ['101 | OFFICE']);
  assert.deepEqual(read([line('Room', 300, 120), line('31', 304, 108)]), ['31 | Room']);
  // (an abbreviation's period is kept)
  assert.deepEqual(read([line('MECH. CL.', 500, 120), line('27', 506, 108)]), ['27 | MECH. CL.']);
});

test('an equipment tag over its cfm, a cfm label, EXIST, a scrap of OCR: no room', () => {
  assert.deepEqual(read([line('VAV-7', 100, 120), line('835', 104, 108)]), []);
  assert.deepEqual(read([line('AH-4 (E)', 300, 120), line('2750 CFM', 300, 108)]), []);
  assert.deepEqual(read([line('EXIST', 500, 120), line('5200', 504, 108)]), []);
  assert.deepEqual(read([line('Ab', 700, 120), line('1720', 700, 108)]), []);
});

test("a room's code under its name, a keynote's number under both: the code is the room's number", () => {
  assert.deepEqual(read([line('PEN B3', 100, 132), line('B3', 108, 120), line('17', 108, 108)]), ['B3 | PEN B3']);
  // (a code with no name over it names no room)
  assert.deepEqual(read([line('B4', 300, 120), line('17', 300, 108)]), []);
});

test("the last line of a note's sentence over the next note's number: no room", () => {
  assert.deepEqual(read([line('PROVIDE NEW INSULATION ON ALL EXPOSED', 100, 132), line('DUCTWORK.', 100, 120), line('26', 100, 108)]), []);
});
