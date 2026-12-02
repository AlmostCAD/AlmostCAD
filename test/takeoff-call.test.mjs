// AI control for AlmostTakeoff (0.87.0, 0.106.1): the main process's side of the tool (electron/takeoffcall.cjs) with stand-ins for
// the page and the hub. What never reaches the page: the work edition and a file that is not a drawing set. An open of a set
// that exists goes straight to the page: no question to the person, no mark looked for (0.106.1). Made-up files in a temp folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../electron/takeoffcall.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'takeoff-call-'));

function rig(over = {}) {
  const dir = tmp();
  const set = path.join(dir, 'Made-up Set.pdf');
  fs.writeFileSync(set, '%PDF-1.7 made up');
  const log = [];
  const state = { wc: { id: 1 }, pageValue: { ok: true, result: { fine: true } }, started: 0 };
  const deps = {
    features: { cloudAi: true }, workWords: 'WORK WORDS',
    takeoffWc: () => state.wc,
    ensureTakeoff: async () => { state.started++; state.wc = state.wc || { id: 2 }; return true; },
    showTakeoff: () => log.push('front'),
    askPage: async (wc, channel, payload, ms) => {
      log.push([channel, payload, ms]);
      return { ok: true, value: typeof state.pageValue === 'function' ? state.pageValue(payload) : state.pageValue };
    },
    ...over,
  };
  return { call: T.createTakeoffCall(deps), dir, set, log, state, deps };
}
const pageCalls = (r) => r.log.filter((x) => Array.isArray(x) && x[0] === 'jdtakeoff:automation');

test('the work edition answers the work words and nothing else; unknown actions name the list', async () => {
  const r = rig({ features: { cloudAi: false } });
  assert.deepEqual(await r.call({ action: 'state' }), { ok: false, error: 'WORK WORDS' });
  assert.deepEqual(await r.call({ action: 'open', path: r.set }), { ok: false, error: 'WORK WORDS' });
  assert.equal(r.log.length, 0);
  const g = rig();
  const e = await g.call({ action: 'format_disk' });
  assert.equal(e.ok, false);
  assert.match(e.error, /Unknown action "format_disk"/);
  assert.match(e.error, /to_check/);
});

test('open: a set goes straight to the page, whatever folder it is in: no question, no mark looked for, no other channel', async () => {
  const r = rig();
  let x = await r.call({ action: 'open', path: r.set });
  assert.deepEqual(x, { ok: true, result: { fine: true } });
  assert.equal(r.log[0], 'front');
  assert.equal(r.log.filter((l) => Array.isArray(l)).length, 1, 'one call to the page and nothing else');
  assert.equal(pageCalls(r)[0][1].method, 'almosttakeoff');
  assert.deepEqual(pageCalls(r)[0][1].params, { action: 'open', path: r.set });
  x = await r.call({ action: 'open', path: r.set, replace: true });
  assert.equal(x.ok, true);
  assert.equal(pageCalls(r)[1][1].params.replace, true);
  // a folder named the way an older version named a CUI set's: nothing special any more (the file is opened as any)
  const old = path.join(r.dir, 'Made-up Set.pdf (AlmostTakeoff CUI)');
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'cui.json'), JSON.stringify({ on: true }));
  fs.writeFileSync(path.join(old, 'copy.pdf'), '%PDF');
  for (const f of [r.set, path.join(old, 'copy.pdf')]) {
    const g = rig();
    const y = await g.call({ action: 'open', path: f });
    assert.equal(y.ok, true, f);
    assert.equal(pageCalls(g)[0][1].params.path, path.normalize(f));
  }
  // the module has no words, names or channels of the old safeguards
  for (const k of ['CUI_TAKEOFF_AI_WORDS', 'NOT_ALLOWED_WORDS', 'NO_ANSWER_WORDS', 'CLOSED_WORDS', 'CONSENT_MS', 'inCuiFolder']) assert.equal(T[k], undefined, k);
});

test('open: the path is checked - absolute, a drawing set, there, a file; building models are the person\'s', async () => {
  const r = rig();
  for (const [p, re] of [[undefined, /needs path/], ['', /needs path/], ['Set.pdf', /must be absolute/], [path.join(r.dir, 'a.txt'), /not a drawing set/], [path.join(r.dir, 'x.ifc'), /building model/], [path.join(r.dir, 'x.rvt'), /building model/], [path.join(r.dir, 'gone.pdf'), /There is no file/], [r.dir.replace(/$/, '') + path.sep + 'dir.pdf', /There is no file/]]) {
    const x = await r.call({ action: 'open', path: p });
    assert.equal(x.ok, false, String(p));
    assert.match(x.error, re, String(p));
  }
  fs.mkdirSync(path.join(r.dir, 'folder.pdf'));
  assert.match((await r.call({ action: 'open', path: path.join(r.dir, 'folder.pdf') })).error, /not a file/);
  assert.equal(r.log.length, 0);
});

test('a closed tab: state says so and does not open it, other lookups say no set is open; open starts the tab', async () => {
  const r = rig();
  r.state.wc = null;
  const s = await r.call({ action: 'state' });
  assert.equal(s.ok, true);
  assert.equal(s.result.tab, 'closed');
  assert.equal(r.state.started, 0);
  for (const a of ['sheets', 'rows', 'accept', 'send']) assert.match((await r.call({ action: a })).error, /No drawing set is open/, a);
  assert.equal(r.state.started, 0);
  assert.equal(r.log.length, 0);
  const o = await r.call({ action: 'open', path: r.set });
  assert.equal(o.ok, true);
  assert.equal(r.state.started >= 1, true);
  const stuck = rig({ ensureTakeoff: async () => false });
  stuck.state.wc = null;
  assert.match((await stuck.call({ action: 'open', path: stuck.set })).error, /did not start/);
});

test('the page\'s answers go back as they are; its errors, a timeout and an unready page are said plainly; tabs come to the front for what shows', async () => {
  const r = rig();
  r.state.pageValue = { ok: false, error: 'No such row' };
  assert.deepEqual(await r.call({ action: 'row', id: 'x' }), { ok: false, error: 'No such row' });
  r.state.pageValue = (payload) => ({ ok: true, result: { echoed: payload.params } });
  assert.deepEqual((await r.call({ action: 'rows', list: 'devices' })).result.echoed, { action: 'rows', list: 'devices' });
  assert.deepEqual((await r.call({})).result.echoed, { action: 'state' }, 'state is the default');
  r.deps.askPage = async () => ({ ok: false, reason: 'timeout' });
  assert.match((await T.createTakeoffCall(r.deps)({ action: 'snapshot' })).error, /did not answer in 60 seconds/);
  r.deps.askPage = async () => ({ ok: false, reason: 'error', error: 'boom' });
  assert.equal((await T.createTakeoffCall(r.deps)({ action: 'rows' })).error, 'boom');
  r.deps.askPage = async () => ({ ok: false, reason: 'unavailable' });
  assert.match((await T.createTakeoffCall(r.deps)({ action: 'rows' })).error, /not ready/);
  r.deps.askPage = async () => ({ ok: true, value: null });
  assert.match((await T.createTakeoffCall(r.deps)({ action: 'rows' })).error, /no answer/);
  const g = rig();
  await g.call({ action: 'state' });
  await g.call({ action: 'rows' });
  assert.equal(g.log.includes('front'), false, 'lookups leave the tabs alone');
  await g.call({ action: 'snapshot' });
  assert.equal(g.log.includes('front'), true);
  // how long each waits
  assert.equal(T.timeoutOf('state', {}), 15000);
  assert.equal(T.timeoutOf('state', { wait: 20 }), 35000);
  assert.equal(T.timeoutOf('state', { wait: 500 }), 40000, 'a held call is at most 25 seconds');
  assert.equal(T.timeoutOf('send', {}), 150000);
  assert.equal(T.timeoutOf('open', {}), 30000);
});

test('no question to the person: the tool\'s actions have none, and nothing of the old one is left in the page, the preload or the main process', () => {
  assert.ok(!T.ACTIONS.some((a) => /consent|allow|answer|ask/.test(a)));
  for (const f of ['../src/jdtakeoff/ui/automation.js', '../src/jdtakeoff/ui/main.js', '../electron/jdtakeoff-preload.cjs', '../electron/jdtakeoff.cjs', '../electron/takeoffcall.cjs']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(!/consent|jdtakeoff:cuiscan|aiAllow|cuiMarked/i.test(src), f);
  }
  const mainSrc = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
  assert.match(mainSrc, /initAutomation[\s\S]*almosttakeoff/);
});
