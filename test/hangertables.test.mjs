// The shop's hanger tables (src/takeoff/hangertables.js): AlmostCAD carries none. The file is checked in plain words,
// the hanger tools refuse without it, the settings file is read and written through the host, and the editor's grids
// read back to what was typed. Every number here is made up (test/helpers/hanger-tables.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { FIXTURE } from './helpers/hanger-tables.mjs';
import {
  validateHangerTables, parseHangerTables, blankHangerTables, setHangerTables, getHangerTables, hangerTablesState, needHangerTables,
  hangerTablesWhy, loadHangerTables, saveHangerTables, clearHangerTables, tablesToRows, rowsToTables, parseRodSize, rodSizeText, strapKey,
  HangerTablesMissing, HANGER_TABLES_FILE, HANGER_TABLES_MISSING,
} from '../src/takeoff/hangertables.js';
import { hangerParts } from '../src/takeoff/hangers.js';
import { createBrowserHost, SHOP_TABLE_FILES } from '../src/io/host.js';

const require = createRequire(import.meta.url);
const clone = (o) => JSON.parse(JSON.stringify(o));
const memHost = () => {
  const files = new Map();
  return {
    files,
    async shopTableRead(name) { return files.has(name) ? files.get(name) : null; },
    async shopTableWrite({ name, text }) { if (text == null) files.delete(name); else files.set(name, text); return { path: name }; },
  };
};

test('the program carries no hanger numbers: with no tables every hanger tool refuses in plain words', () => {
  setHangerTables(null);
  assert.equal(getHangerTables(), null);
  assert.equal(hangerTablesState().state, 'missing');
  assert.throws(() => needHangerTables(), (e) => e instanceof HangerTablesMissing && e.code === 'hanger-tables-missing' && e.message === HANGER_TABLES_MISSING);
  assert.match(HANGER_TABLES_MISSING, /Enter your shop's hanger tables/);
  assert.match(hangerTablesWhy(), /Hanger Tables/);
  assert.throws(() => hangerParts({ runs: [] }, { pieces: [] }, [], {}), HangerTablesMissing);
});

test('the made-up tables check, and the checked copy is frozen', () => {
  const r = validateHangerTables(clone(FIXTURE));
  assert.ok(r.ok, r.errors.join(' | '));
  assert.ok(Object.isFrozen(r.tables));
  assert.deepEqual(r.tables.rect.spacings, [11, 7, 4]);
});

test('a file that does not check says what is wrong, naming the table', () => {
  assert.equal(validateHangerTables(null).ok, false);
  assert.equal(validateHangerTables([]).ok, false);
  assert.equal(validateHangerTables({ format: 'something-else' }).ok, false);
  const bad = clone(FIXTURE);
  delete bad.limits.defaultLbSf;
  const r = validateHangerTables(bad);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /sheet|weight/i.test(e)), r.errors.join(' | '));
  const bad2 = clone(FIXTURE);
  bad2.rodLoads = {};
  assert.equal(validateHangerTables(bad2).ok, false);
  assert.equal(parseHangerTables('{ not json').ok, false);
  assert.match(parseHangerTables('{ not json').errors[0], /not readable/);
  assert.equal(parseHangerTables(`﻿${JSON.stringify(FIXTURE)}`).ok, true, 'a byte order mark is let through');
});

test('load, save and clear through the host: the settings file is the only home of the numbers', async () => {
  const host = memHost();
  setHangerTables(null);
  assert.equal((await loadHangerTables(host)).state, 'missing');
  await saveHangerTables(host, clone(FIXTURE));
  assert.equal(hangerTablesState().state, 'ok');
  assert.ok(host.files.get(HANGER_TABLES_FILE).includes('almostcad-hanger-tables'));
  setHangerTables(null);
  assert.equal((await loadHangerTables(host)).state, 'ok', 'read again from the file');
  assert.deepEqual(getHangerTables().rodLoads, FIXTURE.rodLoads);
  await assert.rejects(() => saveHangerTables(host, { format: 'almostcad-hanger-tables' }), (e) => Array.isArray(e.errors) && e.errors.length > 0);
  assert.equal(hangerTablesState().state, 'ok', 'a bad save leaves the good tables in force');
  host.files.set(HANGER_TABLES_FILE, '{"format":"almostcad-hanger-tables","rect":1}');
  const st = await loadHangerTables(host);
  assert.equal(st.state, 'bad');
  assert.match(hangerTablesWhy(), /problem/);
  assert.throws(() => needHangerTables(), HangerTablesMissing);
  await clearHangerTables(host);
  assert.equal(host.files.has(HANGER_TABLES_FILE), false);
  assert.equal(hangerTablesState().state, 'missing');
});

test('a host that cannot read the file leaves the tables missing, not broken', async () => {
  setHangerTables(null);
  const st = await loadHangerTables({ async shopTableRead() { throw new Error('no disk'); } });
  assert.equal(st.state, 'missing');
});

test('host (browser): the shop tables keep to their one named file in the page\'s storage', async () => {
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i], get length() { return store.size; } };
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true, writable: true });
  try {
    const b = createBrowserHost();
    assert.deepEqual([...SHOP_TABLE_FILES], [HANGER_TABLES_FILE]);
    assert.equal(await b.shopTableRead(HANGER_TABLES_FILE), null);
    await b.shopTableWrite({ name: HANGER_TABLES_FILE, text: '{"a":1}' });
    assert.equal(await b.shopTableRead(HANGER_TABLES_FILE), '{"a":1}');
    await assert.rejects(() => b.shopTableRead('prefs.json'), TypeError);
    await assert.rejects(() => b.shopTableWrite({ name: '../x.json', text: 'x' }), TypeError);
    await assert.rejects(() => b.shopTableWrite({ name: HANGER_TABLES_FILE, text: 5 }), TypeError);
    await b.shopTableWrite({ name: HANGER_TABLES_FILE, text: null });
    assert.equal(await b.shopTableRead(HANGER_TABLES_FILE), null);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved); else delete globalThis.localStorage;
  }
});

test('desktop: the shop table path stays in the settings folder and names only the known file', () => {
  const main = require('../electron/main.cjs');
  const dir = path.join(os.tmpdir(), 'ac-settings');
  assert.equal(main.shopTablePath(dir, HANGER_TABLES_FILE), path.join(dir, HANGER_TABLES_FILE));
  assert.throws(() => main.shopTablePath(dir, 'prefs.json'), /no shop table/);
  assert.throws(() => main.shopTablePath(dir, '../hanger-tables.json'), /no shop table/);
  assert.deepEqual([...main.SHOP_TABLE_FILES], [HANGER_TABLES_FILE]);
});

test('rod and strap words: 3/8, 3/8", 0.375 and 1 1/8 are the sizes they say', () => {
  assert.equal(parseRodSize('3/8'), 0.375);
  assert.equal(parseRodSize('3/8"'), 0.375);
  assert.equal(parseRodSize('0.375'), 0.375);
  assert.equal(parseRodSize('1 1/8'), 1.125);
  assert.ok(Number.isNaN(parseRodSize('wide')));
  assert.equal(rodSizeText(0.375), '3/8');
  assert.equal(strapKey('2 x 12'), '2x12');
  assert.equal(strapKey('2x12 ga'), '2x12');
  assert.equal(strapKey('nonsense'), '');
});

test('the editor\'s grids: the tables read to text rows and back to the same tables', () => {
  const t = validateHangerTables(clone(FIXTURE)).tables;
  const g = tablesToRows(t);
  assert.deepEqual(g.rectSpacings, ['11', '7', '4']);
  assert.equal(g.rect.length, 3);
  assert.equal(g.rect[0][1], '2x11 / 1/4');
  const back = validateHangerTables(rowsToTables(g));
  assert.ok(back.ok, back.errors.join(' | '));
  assert.deepEqual(JSON.parse(JSON.stringify(back.tables)), JSON.parse(JSON.stringify(t)));
});

test('the editor: typed text becomes tables, blank rows are left out, a cell that cannot be read is named', () => {
  const g = tablesToRows(blankHangerTables());
  assert.equal(validateHangerTables(rowsToTables(g)).ok, false, 'an empty editor is not a set of tables');
  const f = tablesToRows(validateHangerTables(clone(FIXTURE)).tables);
  f.rect.push(['', '', '', '']);
  f.round.push(['', '', '', '', '', '']);
  assert.ok(validateHangerTables(rowsToTables(f)).ok, 'blank rows are ignored');
  f.rect[1][2] = 'one rod, maybe';
  const r = validateHangerTables(rowsToTables(f));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /80|row|half/i.test(e)), r.errors.join(' | '));
  const h = tablesToRows(validateHangerTables(clone(FIXTURE)).tables);
  h.rect[0][2] = '2x11 / 0.25"';
  assert.ok(validateHangerTables(rowsToTables(h)).ok, 'a rod typed as 0.25" is a quarter inch rod');
});

test('no hanger number lives in the program: the tables module and hangers.js hold the shapes only', () => {
  const src = fs.readFileSync(new URL('../src/takeoff/hangers.js', import.meta.url), 'utf8');
  for (const name of ['TABLE_5_1', 'TABLE_5_2', 'ROD_LOADS', 'WIRE_LOADS', 'STRAP_LOADS', 'GAUGE_WEIGHTS']) assert.ok(!new RegExp(`const ${name}\\b`).test(src), `${name} is not in hangers.js`);
});
