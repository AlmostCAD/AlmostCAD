// A MADE-UP set of hanger tables for the tests. Every number here is invented (nothing is copied from any standard or
// book): the shapes are the real file's, the values are only ones that are easy to tell apart. `useHangerTables()` puts
// them in force for the test file that imports this (each test file runs in its own process).
import { validateHangerTables, setHangerTables, HANGER_TABLES_FORMAT } from '../../src/takeoff/hangertables.js';

export const FIXTURE = Object.freeze({
  format: HANGER_TABLES_FORMAT,
  version: 1,
  rect: {
    spacings: [11, 7, 4],
    rows: [
      { half: 40, at: { 11: ['2x11', 0.25], 7: ['2x11', 0.25], 4: ['2x11', 'w5'] } },
      { half: 80, at: { 11: ['2x12', 0.375], 7: ['2x12', 0.25], 4: ['2x11', 0.25] } },
      { half: 150, at: { 11: [null, 0.5], 7: ['2x13', 0.375], 4: ['2x12', 0.375] } },
    ],
  },
  round: {
    spacing: 14,
    rows: [
      { upTo: 16, rods: [1, 0.25], strap: [1, '2x11'], wire: 'one test wire' },
      { upTo: 30, rods: [1, 0.375], strap: [1, '2x12'] },
      { upTo: 55, rods: [2, 0.375], strap: [2, '2x12'] },
      { upTo: 90, rods: [2, 0.5], strap: [2, '2x13'] },
    ],
  },
  rodLoads: { 0.25: 150, 0.375: 400, 0.5: 800, 0.625: 1300, 0.75: 2000 },
  wireLoads: { w5: 15, w6: 25 },
  strapLoads: { '2x11': 100, '2x12': 200, '2x13': 400 },
  trapeze: {
    members: {
      A: { name: 'TEST angle A', h: 1 }, B: { name: 'TEST angle B', h: 1.5 }, C: { name: 'TEST angle C', h: 2 }, D: { name: 'TEST angle D', h: 3 },
    },
    order: ['A', 'B', 'C', 'D'],
    rows: {
      20: [100, 300, 600, 1200],
      40: [90, 280, 580, 1100],
      70: [null, 200, 450, 900],
      100: [null, null, 300, 700],
    },
  },
  struts: [
    { h: 1.625, name: 'TEST-1 strut', eq: ['A', 'B'] },
    { h: 2.5, name: 'TEST-2 strut', eq: ['C'] },
    { h: 3.5, name: 'TEST-3 strut', eq: ['D'] },
  ],
  gaugeWeights: { 26: 1, 24: 1.5, 22: 2, 20: 2.5, 18: 3, 16: 3.5 },
  limits: { defaultLbSf: 3, insulationLbSf: 0.5, wideDuctIn: 55, halfPerWidth: 1.3, strapMaxDuctIn: 55, rodOutMaxIn: 5 },
});

/** The made-up tables, checked and in force. */
export function useHangerTables(obj = FIXTURE) {
  const r = validateHangerTables(JSON.parse(JSON.stringify(obj)));
  if (!r.ok) throw new Error(`the test tables do not check: ${r.errors.join(' ')}`);
  setHangerTables(r.tables);
  return r.tables;
}
