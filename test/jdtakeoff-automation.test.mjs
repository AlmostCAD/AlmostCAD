// AI control for AlmostTakeoff (0.87.0): the page's API (src/jdtakeoff/ui/automation.js, automation-answers.js) on a made-up set
// (test/fixtures/jdtakeoff/sample-set.pdf) with a stand-in for the page: what an AI is told and when, what it may change
// in the review (and what it may not), the busy and stale-read refusals, sending and exporting. (0.106.1: an open opens the
// set it names; there is no look for markings and no question to the person.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { buildModel, effective, newReview, reviewed, sheetChoices, fieldError, systemOf, doneByAi, aiCount, trusted } from '../src/jdtakeoff/ui/model.js';
import { TakeoffAutomation, takeoffGate, READING_WORDS } from '../src/jdtakeoff/ui/automation.js';
import { paged, sheetKey } from '../src/jdtakeoff/ui/automation-answers.js';
import { OpenSets, SetSession } from '../src/jdtakeoff/ui/sets.js';
import { stepState, withPicks } from '../src/jdtakeoff/ui/steps.js';

const FIX = (f) => new URL(`./fixtures/jdtakeoff/${f}`, import.meta.url);
let SAMPLE = null;
const sample = async () => (SAMPLE ||= await readSet(new Uint8Array(fs.readFileSync(FIX('sample-set.pdf'))), { pdfjs }));
const SET = '/sets/Sample Set.pdf';

/** A stand-in for the page: what ui/automation.js asks of TakeoffApp, the engine's real reading underneath. */
async function fakeApp({ opened = true } = {}) {
  const result = await sample();
  const written = [], toasts = [], calls = [];
  // (0.112.0) the page's per-set fields live in the session of the set on show: the stand-in forwards to it as the page does
  const app = {
    host: { isDesktop: true, writeFile: async (a) => { if (!a.overwrite && written.some((w) => w.path === a.path)) throw new Error(`${a.path} already exists`); written.push(a); return { path: a.path, size: a.data.length }; } },
    sets: new OpenSets(), blank: new SetSession(), _busy: 0,
    stopped: 0, closed: 0,
    applyReview: async (next) => { app.review = next; },
    aiCellsFor(row, values) {
      const cells = {}, left = [];
      for (const f of row.fields) {
        const v = String(values?.[f.key] ?? '').trim();
        if (!v) continue;
        if (f.type === 'sys') { const s = systemOf(v); if (s) cells[f.key] = s; else left.push(`${f.label}: "${v}" is no system`); continue; }
        const err = fieldError(f, v, row, { airTypes: app.result?.airTypes || null });
        if (err) left.push(err); else cells[f.key] = v;
      }
      return { cells, left };
    },
    stopRead() { app.stopped++; return !!app.loading; },
    async closeSet() { app.closed++; app.sets.close(app.cur.id); app.cur = app.sets.active || app.blank; return true; },
    async activate(s) { app.sets.activate(s.id); app.cur = s; calls.push(['activate', s.label]); },
    sendChoices: () => sheetChoices(app.result, reviewed(app.result, app.review, { file: 'Sample Set.pdf' }).designs),
    csvTextFor: () => 'a,b\r\n',
    takeoffJsonFor: () => '{"x":1}',
    jductcamJobFor: async () => ({ doc: { items: [] }, name: 'n' }),
    // (round 136: the step bar) the sheets picked, and the options a send was given
    pickChoices: () => withPicks(app.sendChoices(), app.review?.sendPicks),
    pickedGroups: () => app.pickChoices().filter((c) => c.picked),
    applyPicks: async (p) => { app.review = { ...app.review, sendPicks: p }; },
    stepsNow: () => stepState({ hasSet: true, setName: 'Sample Set.pdf', toCheck: app.model.lists.reduce((n, l) => n + l.rows.filter((r) => effective(r, app.review).status === 'check').length, 0), sheets: app.pickChoices() }),
    sendOpts: [],
    sendTakeoffFor: async (g, o = {}) => { calls.push(['takeoff', g.sheet]); app.sendOpts.push(o); return { r: { ok: true, file: '/sets/x.takeoff.json', ...(o.shopDrawing ? { shopDrawing: { name: 'Shop Drawing', sheets: 1 } } : {}) }, name: `Sample ${g.sheet}` }; },
    sendJductcamFor: async (g) => { calls.push(['cam', g === 'all' ? 'all' : g.sheet]); return { r: { ok: true, name: 'Job', items_total: 4, items_ok: 4 } }; },
    openPath: async (p) => { calls.push(['openPath', p]); },
    readAgain: async () => { calls.push(['readAgain']); },
    root: null,
  };
  app.cur = app.blank;
  for (const k of ['set', 'result', 'model', 'review', 'readSeq', 'loading', 'saving', 'lastLoad']) Object.defineProperty(app, k, { get() { return app.cur[k]; }, set(v) { app.cur[k] = v; }, configurable: true });
  Object.defineProperty(app, 'busyCount', { get() { return app._busy + (app.cur.readBusy ? 1 : 0); }, configurable: true });
  const load = (path = SET, name = 'Sample Set.pdf') => {
    const S = app.sets.open({ path, name }).session;
    app.cur = S;
    S.result = result; S.model = buildModel(result, { file: name }); S.review = newReview(1);
    S.set = { path, name, size: 1, mtime: 1 };
    S.lastLoad = { ok: true };
    S.readSeq = (S.readSeq || 3) + 1;
  };
  if (opened) load();
  const auto = new TakeoffAutomation(app, { toast: (t, k) => toasts.push([t, k]), dialogTitle: () => app.dialog || null, sleep: async () => {}, now: (() => { let t = 0; return () => (t += 300); })() });
  return { app, auto, load, toasts, calls, written, result };
}
const val = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.result; };
const bad = (r) => { assert.equal(r.ok, false, JSON.stringify(r)); return r.error; };

test('a set on show is answered about at once; none open and a reading running are said plainly', async () => {
  const f = await fakeApp();
  const s = val(await f.auto.call({ action: 'state' }));
  assert.equal(s.open, true);
  assert.equal(s.name, 'Sample Set.pdf');
  assert.equal(s.sheets, 3);
  assert.ok(!('cleared' in s));
  assert.equal(val(await f.auto.call({ action: 'sheets' })).sheets.length, 3);
  // none open
  const g = await fakeApp({ opened: false });
  assert.deepEqual(Object.keys(val(await g.auto.call({ action: 'state' }))), ['open', 'next']);
  assert.match(bad(await g.auto.call({ action: 'sheets' })), /No drawing set is open/);
  // while a reading runs (job pending) state and lookups say only that it is being read
  const h = await fakeApp();
  h.auto.job = { pending: true };
  assert.deepEqual(val(await h.auto.call({ action: 'state' })), { state: 'reading', message: READING_WORDS });
  assert.equal(bad(await h.auto.call({ action: 'rows', list: 'devices' })), READING_WORDS);
  assert.ok(!/CUI|marking/i.test(READING_WORDS));
});

test('open: gate, replace, the same set again, the reading in the background', async () => {
  const f = await fakeApp({ opened: false });
  // a reading that ends well
  let release;
  const gate = new Promise((r) => { release = r; });
  f.app.openPath = async (p) => { f.calls.push(['openPath', p]); await gate; f.load(); };
  const r = val(await f.auto.call({ action: 'open', path: SET }));
  assert.deepEqual(r, { state: 'reading', message: READING_WORDS });
  assert.equal(bad(await f.auto.call({ action: 'open', path: SET })), READING_WORDS, 'one at a time');
  release();
  for (let i = 0; i < 20 && f.auto.job.pending; i++) await new Promise((x) => setImmediate(x));
  const s = val(await f.auto.call({ action: 'state' }));
  assert.equal(s.open, true);
  assert.equal(s.name, 'Sample Set.pdf');
  assert.equal(s.sheets, 3);
  assert.equal(s.read, f.app.readSeq);
  const readings = () => f.calls.filter((c) => c[0] === 'openPath').length;
  const n = readings();
  // the same set: no new reading, the one on show answered
  const again = val(await f.auto.call({ action: 'open', path: SET.toUpperCase() }));
  assert.equal(again.name, 'Sample Set.pdf');
  assert.equal(readings(), n);
  // replace: reads the other one, and it is answered about as any set (nothing looked for, nothing asked)
  f.app.openPath = async (p) => { f.calls.push(['openPath', p]); f.load(p, 'Other.pdf'); };
  val(await f.auto.call({ action: 'open', path: '/sets/Other.pdf' }));
  for (let i = 0; i < 20 && f.auto.job.pending; i++) await new Promise((x) => setImmediate(x));
  const two = val(await f.auto.call({ action: 'state' }));
  assert.equal(two.name, 'Other.pdf');
  // (the open sets are reported, the one on show marked: a second tab, not a replacement)
  assert.deepEqual(two.sets.map(({ id, ...x }) => x), [{ name: 'Sample Set.pdf', path: SET }, { name: 'Other.pdf', path: '/sets/Other.pdf', active: true }]);
  assert.ok(two.sets.every((x) => /^set\d+$/.test(x.id)), 'each set has its id');
  // opening the first one again brings its tab up: no reading, and everything else now answers about it
  const m = f.calls.length;
  const back = val(await f.auto.call({ action: 'open', path: SET }));
  assert.equal(back.name, 'Sample Set.pdf');
  assert.deepEqual(f.calls.slice(m), [['activate', 'Sample Set.pdf']]);
  assert.equal(val(await f.auto.call({ action: 'state' })).sets.find((x) => x.active).name, 'Sample Set.pdf');
  f.app.cur = f.app.sets.byId(f.app.sets.list[1].id); f.app.sets.activate(f.app.cur.id);
  assert.equal(val(await f.auto.call({ action: 'rows', list: 'devices' })).rows.length > 0, true);
  assert.equal(f.toasts.length, 0);
  // a reading that fails: the error is kept for state; a person's dialog or task is waited for
  const g = await fakeApp({ opened: false });
  g.app.openPath = async () => { g.app.lastOpenError = { path: SET, error: 'it could not be opened' }; };
  val(await g.auto.call({ action: 'open', path: SET }));
  for (let i = 0; i < 20 && g.auto.job.pending; i++) await new Promise((x) => setImmediate(x));
  assert.deepEqual(val(await g.auto.call({ action: 'state' })).last, { ok: false, error: 'it could not be opened' });
  g.app._busy = 1;
  assert.match(bad(await g.auto.call({ action: 'open', path: SET })), /busy on the person's screen/);
  // (0.118) the task and the dialog are named, with the fix, as every other action names them
  g.app.busyWhat = () => 'Sending M-101 to AlmostCAM…';
  assert.equal(bad(await g.auto.call({ action: 'open', path: SET })), 'AlmostTakeoff is busy on the person\'s screen: a task is running ("Sending M-101 to AlmostCAM…"). Wait for it to end (or ask the person to stop it: Stop or Esc), then call again.');
  g.app._busy = 0; g.app.dialog = 'RECOVER UNSAVED WORK';
  assert.equal(bad(await g.auto.call({ action: 'open', path: SET })), 'A dialog is open on the person\'s screen in AlmostTakeoff ("RECOVER UNSAVED WORK"): it has to be answered or closed first. Ask the person to, then call again.');
  g.app.dialog = null;
  assert.match(bad(await g.auto.call({ action: 'open' })), /needs path/);
});

test('state with wait holds the call until the reading ends', async () => {
  const f = await fakeApp();
  let polls = 0;
  f.auto.sleep = async () => { if (++polls === 3) f.auto.job = { pending: false }; };
  f.auto.job = { pending: true };
  const s = val(await f.auto.call({ action: 'state', wait: 20 }));
  assert.equal(s.open, true);
  assert.equal(polls, 3);
});

test('stop and close: stop only touches a reading AI control started; close lets go of the set', async () => {
  const f = await fakeApp();
  assert.equal(val(await f.auto.call({ action: 'stop' })).stopped, false);
  f.auto.job = { pending: true }; f.app.cur.loading = { since: 1 };
  assert.equal(val(await f.auto.call({ action: 'stop' })).stopped, true);
  assert.equal(f.app.stopped, 1);
  f.auto.job = null; f.app.cur.loading = null;
  assert.equal(val(await f.auto.call({ action: 'close' })).closed, true);
  assert.equal(f.app.closed, 1);
});

test('looking: small paged answers with ids and the read counter', async () => {
  const f = await fakeApp();
  const sh = val(await f.auto.call({ action: 'sheets' }));
  assert.deepEqual(sh.sheets.map((s) => s.number), ['M-001', 'M-101', 'M-601']);
  assert.equal(sh.next_offset, null);
  assert.equal(val(await f.auto.call({ action: 'sheets', sheet: 'm101' })).sheets[0].page, 2);
  assert.match(bad(await f.auto.call({ action: 'sheets', sheet: 'Z-9' })), /no sheet/);
  const ls = val(await f.auto.call({ action: 'lists' }));
  assert.equal(ls.read, f.app.readSeq);
  assert.deepEqual(ls.lists.map((l) => l.id).slice(0, 4), ['s0', 's1', 's2', 'devices']);
  assert.ok(ls.lists.every((l) => l.rows >= 1));
  assert.equal(ls.lists.find((l) => l.id === 'runs').check, 1);
  const rows = val(await f.auto.call({ action: 'rows', list: 'devices', limit: 2 }));
  assert.equal(rows.rows.length, 2);
  assert.equal(rows.total, 5);
  assert.equal(rows.next_offset, 2);
  assert.equal(rows.read, f.app.readSeq);
  assert.deepEqual(Object.keys(rows.rows[0]).sort(), ['cells', 'id', 'label', 'sheet', 'status']);
  const p2 = val(await f.auto.call({ action: 'rows', list: 'Air devices', offset: 4, limit: 500 }));
  assert.equal(p2.rows.length, 1);
  assert.equal(p2.next_offset, null);
  assert.match(bad(await f.auto.call({ action: 'rows' })), /needs list/);
  assert.match(bad(await f.auto.call({ action: 'rows', list: 'nope' })), /no list/);
  assert.ok(Object.keys(val(await f.auto.call({ action: 'rows', list: 'devices', full: true, limit: 1 })).rows[0].cells).length > Object.keys(rows.rows[0].cells).length);
  const row = val(await f.auto.call({ action: 'row', id: 'p0:t:0' }));
  assert.equal(row.status, 'read');
  assert.deepEqual(row.editable.map((e) => e.key), ['type', 'cfm', 'room', 'vav']);
  assert.match(bad(await f.auto.call({ action: 'row', id: 'zzz' })), /no item/);
  const first = val(await f.auto.call({ action: 'to_check' }));
  assert.equal(first.total, 1, 'the engine left one duct run to check');
  assert.equal(first.to_check[0].why.length > 0, true);
  const pl = val(await f.auto.call({ action: 'plans' }));
  assert.equal(pl.plans.length, 1);
  assert.equal(pl.groups[0].sheet, 'M-101');
  const fl = val(await f.auto.call({ action: 'flags' }));
  assert.equal(fl.sheets, 3);
  assert.ok(fl.flags.length >= 1);
  // answers stay small
  assert.ok(JSON.stringify(val(await f.auto.call({ action: 'rows', list: 'runs', limit: 100 }))).length < 12000);
  assert.deepEqual(paged([1, 2, 3], { offset: 1, limit: 1 }), { total: 3, offset: 1, count: 1, next_offset: 2, items: [2] });
  assert.equal(sheetKey('M-101'), sheetKey('m 101'));
});

test('accept counts as checked and is marked AI; reject leaves out; reset takes back its own; the person\'s rows are never touched', async () => {
  const f = await fakeApp();
  const a = val(await f.auto.call({ action: 'accept', ids: ['s2:VAV-1', 's2:VAV-2', 'nope'] }));
  assert.equal(a.accepted, 2);
  assert.deepEqual(a.skipped, [{ id: 'nope', why: 'there is no such item' }]);
  const row = f.app.model.byId.get('s2:VAV-1');
  assert.equal(effective(row, f.app.review).status, 'accepted');
  assert.equal(doneByAi(f.app.review, row), true);
  assert.ok(trusted(f.app.review.items['s2:VAV-1']), 'an AI accept counts as checked');
  assert.equal(f.toasts.length, 1, 'the person is told');
  // again: nothing new
  assert.equal(val(await f.auto.call({ action: 'accept', ids: ['s2:VAV-1'] })).skipped[0].why, 'already accepted by AI');
  // the person's own edit and check stay
  f.app.review = { ...f.app.review, items: { ...f.app.review.items, 's1:EF-1': { s: 'accepted', t: 'x' }, 's0:A': { s: 'edited', cells: { max_cfm: '99' }, t: 'x' } } };
  const b = val(await f.auto.call({ action: 'accept', ids: ['s1:EF-1', 's0:A'] }));
  assert.equal(b.accepted, 0);
  assert.equal(b.skipped.length, 2);
  assert.match(b.skipped[0].why, /the person already/);
  const r = val(await f.auto.call({ action: 'reject', ids: ['s1:EF-1', 's0:B'] }));
  assert.equal(r.left_out, 1);
  assert.equal(effective(f.app.model.byId.get('s0:B'), f.app.review).status, 'omitted');
  assert.equal(doneByAi(f.app.review, f.app.model.byId.get('s0:B')), true);
  assert.equal(f.app.review.items['s1:EF-1'].s, 'accepted', 'the person\'s check is still his');
  // reset: only its own
  const z = val(await f.auto.call({ action: 'reset', ids: ['s0:B', 's1:EF-1', 's2:VAV-1', 's0:C'] }));
  assert.equal(z.reset, 2);
  assert.equal(z.skipped.length, 2);
  assert.ok(f.app.review.items['s1:EF-1']);
  assert.equal(aiCount(f.app.model.lists.flatMap((l) => l.rows), f.app.review), 1, 'VAV-2 is still AI\'s');
  assert.match(bad(await f.auto.call({ action: 'accept' })), /needs ids/);
  assert.match(bad(await f.auto.call({ action: 'accept', ids: Array.from({ length: 201 }, (_, i) => `x${i}`) })), /At most 200/);
});

test('accept all_matching: a list, a sheet, a state (check by default); a duct run needs the read counter; a stale one is refused', async () => {
  const f = await fakeApp();
  assert.match(bad(await f.auto.call({ action: 'accept', all_matching: true })), /needs list/);
  assert.equal(val(await f.auto.call({ action: 'accept', all_matching: true, list: 'devices' })).accepted, 0, 'nothing is to check');
  const all = val(await f.auto.call({ action: 'accept', all_matching: true, list: 'devices', status: 'read', sheet: 'M-101' }));
  assert.equal(all.accepted, 5);
  assert.match(bad(await f.auto.call({ action: 'accept', ids: ['p0:r:0'] })), /pass read/);
  assert.match(bad(await f.auto.call({ action: 'accept', ids: ['p0:r:0'], read: f.app.readSeq - 1 })), /read again since/);
  assert.equal(val(await f.auto.call({ action: 'accept', ids: ['p0:r:0'], read: f.app.readSeq })).accepted, 1);
  assert.match(bad(await f.auto.call({ action: 'accept', ids: ['s0:A'], read: 1 })), /read again since/, 'a given counter is checked for any id');
});

test('fix: the values stay to check and marked AI; they are never accepted by AI; the person\'s rows and characters are not for AI', async () => {
  const f = await fakeApp();
  const fx = val(await f.auto.call({ action: 'fix', id: 'p0:t:0', values: { cfm: '321', nonsense: 'x' } }));
  assert.deepEqual(fx.changed, ['cfm']);
  assert.equal(fx.status, 'check');
  assert.match(fx.left[0], /nonsense/);
  const row = f.app.model.byId.get('p0:t:0');
  const e = effective(row, f.app.review);
  assert.equal(e.status, 'check');
  assert.equal(e.cells.cfm, '321');
  assert.equal(f.app.review.items['p0:t:0'].by, 'ai');
  assert.ok(f.app.review.items['p0:t:0'].ai, 'values from an AI: sent as not yet checked');
  assert.equal(trusted(f.app.review.items['p0:t:0']), false);
  // it is on the work list, marked, and AI cannot accept it
  const tc = val(await f.auto.call({ action: 'to_check' }));
  assert.deepEqual(tc.to_check.filter((x) => x.by).map((x) => [x.id, x.by, x.ai_values]), [['p0:t:0', 'ai', true]]);
  assert.match(val(await f.auto.call({ action: 'accept', ids: ['p0:t:0'] })).skipped[0].why, /values are from AI/);
  assert.equal(effective(row, f.app.review).status, 'check');
  // a bad value is refused with the reason; a system is named; a run's size is checked
  assert.match(bad(await f.auto.call({ action: 'fix', id: 'p0:t:1', values: { cfm: 'lots' } })), /not a number/);
  assert.equal(val(await f.auto.call({ action: 'fix', id: 'p0:r:1', values: { sys: 'supply' }, read: f.app.readSeq })).changed[0], 'sys');
  assert.match(bad(await f.auto.call({ action: 'fix', id: 'p0:r:1', values: { sys: 'supply' } })), /pass read/);
  assert.match(bad(await f.auto.call({ action: 'fix', id: 'p0:t:2' })), /needs values/);
  assert.match(bad(await f.auto.call({ action: 'fix', values: { cfm: '1' } })), /needs id/);
  // the person's edit is not overwritten; reset takes the AI's value back
  f.app.review = { ...f.app.review, items: { ...f.app.review.items, 'p0:t:3': { s: 'edited', cells: { cfm: '5' }, t: 'x' } } };
  assert.match(bad(await f.auto.call({ action: 'fix', id: 'p0:t:3', values: { cfm: '6' } })), /does not overwrite/);
  assert.equal(val(await f.auto.call({ action: 'reset', ids: ['p0:t:0'] })).reset, 1);
  assert.equal(effective(row, f.app.review).status, 'read');
  // characters are learned by the person
  const g = await fakeApp();
  g.app.model.byId.set('g:k', { id: 'g:k', list: 'glyphs', label: 'Character', fields: [{ key: 'char', label: 'Character', type: 'char' }], cells: { char: '' }, status0: 'check', why: [], page: 1 });
  assert.match(bad(await g.auto.call({ action: 'fix', id: 'g:k', values: { char: 'A' } })), /learned by the person/);
  assert.match(val(await g.auto.call({ action: 'accept', ids: ['g:k'] })).skipped[0].why, /learned by the person/);
  assert.equal(val(await g.auto.call({ action: 'row', id: 'g:k' })).editable.length, 0);
});

test('a change waits while a dialog is open on the person\'s screen or a task runs; reading is not stopped by it', async () => {
  const f = await fakeApp();
  f.app.dialog = 'Edit VAV-1';
  const e = bad(await f.auto.call({ action: 'accept', ids: ['s2:VAV-1'] }));
  assert.match(e, /A dialog is open/);
  assert.match(e, /Edit VAV-1/);
  assert.match(bad(await f.auto.call({ action: 'close' })), /dialog is open/, 'close');
  for (const a of ['reject', 'fix', 'reset', 'send', 'export', 'snapshot', 'read']) assert.match(bad(await f.auto.call({ action: a, ids: ['s2:VAV-1'], id: 's2:VAV-1', values: { a: 'b' }, to: 'takeoff', format: 'csv', path: '/a.csv', sheet: 'M-101' })), /dialog is open/, a);
  assert.equal(val(await f.auto.call({ action: 'rows', list: 's2' })).total, 2);
  f.app.dialog = null; f.app._busy = 1;
  assert.match(bad(await f.auto.call({ action: 'accept', ids: ['s2:VAV-1'] })), /busy/);
  assert.equal(f.app.review.items['s2:VAV-1'], undefined);
});

test('read: the open set is read again in the background', async () => {
  const f = await fakeApp();
  f.app.readAgain = async () => { f.calls.push(['readAgain']); f.load(); };
  assert.deepEqual(val(await f.auto.call({ action: 'read' })), { state: 'reading', message: READING_WORDS });
  for (let i = 0; i < 20 && f.auto.job.pending; i++) await new Promise((x) => setImmediate(x));
  assert.equal(val(await f.auto.call({ action: 'state' })).open, true);
  assert.deepEqual(f.calls.filter((c) => c[0] === 'readAgain').length, 1);
});

test('send and export: the sheet is named, a sheet that is two takeoffs asks, nothing is written over a file without overwrite', async () => {
  const f = await fakeApp();
  assert.match(bad(await f.auto.call({ action: 'send' })), /needs to/);
  const s = val(await f.auto.call({ action: 'send', to: 'takeoff' }));
  assert.equal(s.sent, 'takeoff');
  assert.equal(s.file, 'x.takeoff.json');
  assert.equal(s.still_to_check, 1, 'the one duct run still to check goes out as not yet checked');
  assert.deepEqual(f.calls.at(-1), ['takeoff', 'M-101']);
  assert.match(bad(await f.auto.call({ action: 'send', to: 'takeoff', sheet: 'M-999' })), /no takeoff for sheet/);
  assert.equal(val(await f.auto.call({ action: 'send', to: 'almostcam', sheet: 'all' })).sent, 'almostcam');
  assert.deepEqual(f.calls.at(-1), ['cam', 'all']);
  assert.equal(val(await f.auto.call({ action: 'send', to: 'almostcam', sheet: 'M-101' })).job, 'Job');
  // export
  assert.match(bad(await f.auto.call({ action: 'export', format: 'csv', path: 'rel.csv' })), /absolute/);
  assert.match(bad(await f.auto.call({ action: 'export', format: 'csv', path: '/a/b.json' })), /named \.csv/);
  assert.match(bad(await f.auto.call({ action: 'export', path: '/a/b.csv' })), /needs format/);
  assert.equal(val(await f.auto.call({ action: 'export', format: 'csv', path: '/out/a.csv' })).written, 'a.csv');
  assert.match(bad(await f.auto.call({ action: 'export', format: 'csv', path: '/out/a.csv' })), /already exists: pass overwrite: true/);
  assert.equal(val(await f.auto.call({ action: 'export', format: 'csv', path: '/out/a.csv', overwrite: true })).written, 'a.csv');
  assert.equal(val(await f.auto.call({ action: 'export', format: 'takeoff_json', path: 'C:\\out\\t.json', sheet: 'M-101' })).written, 't.json');
  assert.equal(val(await f.auto.call({ action: 'export', format: 'job_json', path: '/out/j.json', sheet: 'all' })).written, 'j.json');
  // a sheet that is two takeoffs: asks which
  f.app.sendChoices = () => [{ i: 0, sheet: 'M-101', plans: [0] }, { i: 1, sheet: 'M-101', plans: [1] }];
  assert.match(bad(await f.auto.call({ action: 'send', to: 'takeoff', sheet: 'M-101' })), /has 2 takeoffs/);
  assert.equal(val(await f.auto.call({ action: 'send', to: 'takeoff', sheet: 'M-101', group: 1 })).sent, 'takeoff');
  assert.equal(val(await f.auto.call({ action: 'save' })).saved, true);
});

test('the page answers only the almosttakeoff tool, on the desktop; unknown actions name the list', async () => {
  const f = await fakeApp();
  const gate = takeoffGate(f.app, f.auto);
  assert.match(bad(await gate({ method: 'get_state', params: {} })), /almosttakeoff tool only/);
  assert.equal(val(await gate({ method: 'almosttakeoff', params: { action: 'lists' } })).lists.length > 0, true);
  assert.match(bad(await f.auto.call({ action: 'format_disk' })), /Unknown action "format_disk"/);
  f.app.host.isDesktop = false;
  assert.match(bad(await gate({ method: 'almosttakeoff', params: {} })), /desktop app/);
});

test('0.118: two sets of one name from two folders: state gives each its id and path; switch and close take an id, a path or a name (a shared name is refused)', async () => {
  const f = await fakeApp();
  const A = SET, B = '/jobs/other folder/Sample Set.pdf';
  f.app.closeSet = async (S = f.app.cur) => { f.app.closed++; const wasCur = S === f.app.cur; f.app.sets.close(S.id); if (wasCur) f.app.cur = f.app.sets.active || f.app.blank; return true; };
  f.load(B, 'Sample Set.pdf');
  const st = val(await f.auto.call({ action: 'state' }));
  assert.equal(st.sets.length, 2);
  assert.deepEqual(st.sets.map((x) => [x.name, x.path]), [['Sample Set.pdf', A], ['Sample Set.pdf', B]]);
  const [idA, idB] = st.sets.map((x) => x.id);
  assert.notEqual(idA, idB);
  assert.equal(st.sets.find((x) => x.active).id, idB);
  // a name both share: refused with each one's id and path
  const e = bad(await f.auto.call({ action: 'switch', set: 'sample set.pdf' }));
  assert.match(e, /2 open sets are named "sample set\.pdf"/);
  assert.ok(e.includes(`${idA} (${A})`) && e.includes(`${idB} (${B})`), e);
  // by id, by path (any spelling), by a name only one has
  const byId = val(await f.auto.call({ action: 'switch', set: idA }));
  assert.equal(byId.sets.find((x) => x.active).id, idA);
  assert.equal(f.app.cur.path, A);
  const byPath = val(await f.auto.call({ action: 'switch', path: B.toUpperCase() }));
  assert.equal(byPath.sets.find((x) => x.active).path, B);
  assert.match(bad(await f.auto.call({ action: 'switch', set: 'set999' })), /No open set is "set999"\. The open sets: .*Give an id, a path or a name/);
  assert.match(bad(await f.auto.call({ action: 'switch' })), /switch needs set/);
  // a dialog on the person's screen: named, nothing switched
  f.app.dialog = 'Edit VAV-1';
  assert.match(bad(await f.auto.call({ action: 'switch', set: idA })), /A dialog is open .*"Edit VAV-1"/);
  f.app.dialog = null;
  // close the one not on show by its id: the one on show stays
  const c = val(await f.auto.call({ action: 'close', set: idA }));
  assert.equal(c.path, A);
  assert.deepEqual(c.sets.map((x) => [x.id, x.active || false]), [[idB, true]]);
  assert.equal(f.app.cur.path, B);
  // and the last by its path
  f.load(A, 'Sample Set.pdf');
  val(await f.auto.call({ action: 'close', path: B }));
  assert.deepEqual(val(await f.auto.call({ action: 'state' })).sets.map((x) => x.path), [A]);
  // close with nothing named: the set on show, as before
  val(await f.auto.call({ action: 'close' }));
  assert.equal(f.app.sets.length, 0);
});

test('0.118: a task running is named in every refusal (its overlay\'s words), with the fix', async () => {
  const f = await fakeApp();
  f.app._busy = 1; f.app.busyWhat = () => 'Sorting M-101 into layers…';
  for (const a of ['accept', 'close', 'read']) assert.match(bad(await f.auto.call({ action: a, ids: ['s2:VAV-1'] })), /a task is running \("Sorting M-101 into layers…"\)\. Wait for it to end \(or ask the person to stop it: Stop or Esc\), then call again\./, a);
});

test('steps tells the step bar as the screen shows it; pick sets step 3 and send takes the picked sheets', async () => {
  const f = await fakeApp();
  const st = val(await f.auto.call({ action: 'steps' }));
  assert.equal(st.steps.length, 4);
  assert.equal(st.current_step, 'check');
  assert.ok(st.rows_to_check > 0 && /Check Rows \(\d+ left\)/.test(st.steps[1].name));
  assert.ok(st.sheets.length >= 1 && st.sheets.every((x) => x.picked), 'every sheet starts picked');
  assert.match(st.send_anyway, /still to check/);
  assert.match(bad(await f.auto.call({ action: 'pick', sheets: ['M-999'] })), /no sheet "M-999"/);
  assert.match(bad(await f.auto.call({ action: 'pick' })), /needs sheets/);
  const none = val(await f.auto.call({ action: 'pick', sheets: [] }));
  assert.equal(none.sheets_picked, 0);
  assert.equal(none.steps[3].can_press, false);
  const one = val(await f.auto.call({ action: 'pick', sheets: ['m101'] }));
  assert.ok(one.sheets_picked >= 1 && one.sheets.some((x) => x.picked));
  assert.equal(val(await f.auto.call({ action: 'pick', sheets: ['all'] })).sheets_picked, st.sheets.length);
});

test('send to shop_drawing sends the takeoff and asks AlmostCAD for the shop drawing; the picked sheets go when none is named', async () => {
  const f = await fakeApp();
  const r = val(await f.auto.call({ action: 'send', to: 'shop_drawing', sheet: 'M-101' }));
  assert.equal(r.sent, 'shop_drawing');
  assert.deepEqual(r.shop_drawing, { name: 'Shop Drawing', sheets: 1 });
  assert.equal(f.app.sendOpts.at(-1).shopDrawing, true);
  assert.ok(r.still_to_check > 0);
  // the sheets picked at step 3 go when no sheet is named
  const all = val(await f.auto.call({ action: 'steps' })).sheets;
  await f.auto.call({ action: 'pick', sheets: [all[0].sheet] });
  const picked = f.app.pickedGroups();
  const n0 = f.calls.length;
  const two = val(await f.auto.call({ action: 'send', to: 'takeoff' }));
  assert.equal(f.calls.length - n0, picked.length);
  assert.equal(two.sent, 'takeoff');
  if (picked.length > 1) assert.deepEqual(f.app.sendOpts.slice(-picked.length).map((o) => o.newDesign), picked.map((_, i) => i > 0), 'the sheets after the first open in designs of their own');
});
