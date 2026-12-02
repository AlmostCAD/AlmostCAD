import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChordKeys, chordClashes, chordWaits, chordTwins, SEQ_MS } from '../src/ui/chords.js';

function make(table, extra = {}) {
  const ran = [], said = [];
  let t = 0;
  const table2 = Object.fromEntries(Object.entries(table).map(([k, v]) => [k, { label: v, run: () => ran.push(k) }]));
  const keys = new ChordKeys({ table: table2, host: {}, say: (m) => said.push(m), now: () => t, ...extra });
  const press = (k, dt = 50) => { t += dt; return keys.key({ key: k }); };
  return { keys, ran, said, press, tick: (d) => { t += d; } };
}

test('two letters run the chord and say it', () => {
  const m = make({ WA: 'Wall', DR: 'Door' });
  assert.equal(m.press('w'), false);
  assert.equal(m.press('a'), true);
  assert.deepEqual(m.ran, ['WA']);
  assert.deepEqual(m.said, ['WA: Wall']);
});

test('a letter that starts no chord is not taken; a second letter after the time is a new start', () => {
  const m = make({ WA: 'Wall' });
  assert.equal(m.press('x'), false);
  m.press('w');
  m.press('a', SEQ_MS + 10); // too late: 'a' starts nothing
  assert.deepEqual(m.ran, []);
});

test('modifier keys and long names clear a half-typed chord', () => {
  const m = make({ WA: 'Wall' });
  m.press('w');
  assert.equal(m.keys.key({ key: 'a', ctrlKey: true }), false);
  m.press('a');
  assert.deepEqual(m.ran, []);
});

test('three letters (F2E)', () => {
  const m = make({ F2E: 'Fill' });
  m.press('f'); assert.equal(m.press('2'), true); assert.equal(m.press('e'), true);
  assert.deepEqual(m.ran, ['F2E']);
});

test('a key that starts a longer one waits, and the longer one wins', async () => {
  const m = make({ PO: 'Point', POL: 'Polygon' });
  m.press('p'); m.press('o');
  assert.deepEqual(m.ran, []);
  m.press('l');
  assert.deepEqual(m.ran, ['POL']);
});

test('a key waiting for a longer one runs when the next letter makes nothing, and that letter starts anew', () => {
  const m = make({ PO: 'Point', POL: 'Polygon', WA: 'Wall' });
  m.press('p'); m.press('o');
  m.press('w');
  assert.deepEqual(m.ran, ['PO']);
  m.press('a');
  assert.deepEqual(m.ran, ['PO', 'WA']);
});

test('a first letter\'s own command is put away when the second letter comes', () => {
  let active = 'dim'; const cancelled = [];
  const m = make({ DE: 'Delete' }, { ownCommand: (c) => (c === 'd' ? 'dim' : null), isActive: (id) => id === active, cancel: (id) => { cancelled.push(id); active = null; } });
  m.press('d'); m.press('e');
  assert.deepEqual(cancelled, ['dim']);
  assert.deepEqual(m.ran, ['DE']);
});

test('reset forgets a half-typed chord', () => {
  const m = make({ WA: 'Wall' });
  m.press('w'); m.keys.reset(); m.press('a');
  assert.deepEqual(m.ran, []);
});

test('a held first letter: no second letter calls onHold, a second that makes no key calls onHoldMiss', async () => {
  const holds = [], misses = [];
  const m = make({ SL: 'Split' }, { hold: new Set(['s']), pointerAt: () => ({ x: 1 }), onHold: (at) => holds.push(at), onHoldMiss: (p, k) => { misses.push(k); return true; } });
  assert.equal(m.press('s'), true);
  assert.equal(m.press('q'), true);
  assert.deepEqual(misses, ['q']);
  m.press('s');
  await new Promise((r) => setTimeout(r, 520));
  assert.deepEqual(holds, [{ x: 1 }]);
});

test('clashes: bad forms and case twins; waits are listed apart; twins across tables', () => {
  assert.deepEqual(chordClashes({ WA: 1, WAL: 1 }), []);
  assert.deepEqual(chordWaits({ WA: 1, WAL: 1 }), [{ a: 'WA', b: 'WAL' }]);
  assert.equal(chordClashes({ w: 1 })[0].kind, 'form');
  assert.equal(chordClashes({ WA: 1, wa: 1 }).some((c) => c.kind === 'case'), true);
  assert.equal(chordTwins([['a', { WA: 1 }], ['b', { WA: 1, DR: 1 }]])[0].code, 'WA');
});

test("DRAWING's table has no clash inside it, and waits only where it always did", async () => {
  const { SHEET_KEYS } = await import('../src/drawings/ductsheet.js');
  assert.deepEqual(chordClashes(SHEET_KEYS), []);
  const waits = chordWaits(SHEET_KEYS).map((w) => `${w.a}>${w.b}`).sort();
  assert.deepEqual(waits, ['DI>DIM', 'DI>DIV', 'DO>DOR', 'PO>POL', 'RE>REC']);
});
