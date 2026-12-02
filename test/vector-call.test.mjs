// AI control for AlmostVector: the main process's side of the tool `almostvector` (electron/vectorcall.cjs) with stand-ins for
// the page and the hub. What never reaches the page: the work edition, the classic AlmostVector (AI control needs the new one), an
// open of a file that is no drawing it opens, and an export to a path of the wrong kind. Made-up files in a temp folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const V = require('../electron/vectorcall.cjs');

function rig(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vector-call-'));
  const file = path.join(dir, 'Made-up Plate.avec');
  fs.writeFileSync(file, '{"format":"made up"}');
  const log = [];
  const state = { wc: { id: 1 }, engine: 'preview', page: { ok: true, value: { ok: true, result: { fine: true } } } };
  const deps = {
    features: { cloudAi: true }, workWords: 'WORK WORDS',
    engine: () => state.engine,
    vectorWc: () => state.wc,
    ensureVector: async () => { state.wc = state.wc || { id: 2 }; log.push('start'); return true; },
    showVector: () => log.push('front'),
    grant: (f) => log.push(['grant', f]),
    grantExport: (f) => log.push(['export', f]),
    askPage: async (wc, channel, payload, ms) => { log.push([channel, payload, ms]); return typeof state.page === 'function' ? state.page(payload) : state.page; },
    ...over,
  };
  return { call: V.createVectorCall(deps), dir, file, log, state };
}
const pageCalls = (r) => r.log.filter((x) => Array.isArray(x) && x[0] === 'jdvector:automation');

test('the work edition and the classic AlmostVector: nothing reaches the page, and the AI is told how to switch', async () => {
  const w = rig({ features: { cloudAi: false } });
  assert.deepEqual(await w.call({ action: 'draw' }), { ok: false, error: 'WORK WORDS' });
  const c = rig();
  c.state.engine = 'classic';
  const st = await c.call({});
  assert.equal(st.ok, true, 'state answers, with what to do');
  assert.equal(st.result.engine, 'classic');
  assert.match(st.result.next, /Use the New AlmostVector/);
  const d = await c.call({ action: 'open', path: c.file });
  assert.equal(d.ok, false);
  assert.match(d.error, /new AlmostVector only/);
  assert.equal(pageCalls(c).length + pageCalls(w).length, 0);
  assert.ok(!c.log.some((x) => Array.isArray(x) && x[0] === 'grant'), 'no file is granted to the classic page');
});

test('open takes an absolute path of a drawing that exists; anything else is refused before the page', async () => {
  const r = rig();
  assert.match((await r.call({ action: 'open', path: 'Plate.avec' })).error, /must be absolute/);
  const pdf = path.join(r.dir, 'Set.pdf');
  fs.writeFileSync(pdf, '%PDF made up');
  assert.match((await r.call({ action: 'open', path: pdf })).error, /almostpdf tool/);
  assert.match((await r.call({ action: 'open', path: path.join(r.dir, 'Gone.dxf') })).error, /There is no file/);
  assert.equal(pageCalls(r).length, 0);
  const ok = await r.call({ action: 'open', path: path.join(r.dir, '.', 'Made-up Plate.avec') });
  assert.equal(ok.ok, true, ok.error);
  const [, payload] = pageCalls(r)[0];
  assert.equal(payload.params.path, r.file, 'the page gets the path as checked');
  assert.ok(r.log.some((x) => Array.isArray(x) && x[0] === 'grant' && x[1] === r.file), 'and may read that file');
});

test('export writes only a file of its format\'s kind, granted for that one export; save and the rest go to the page', async () => {
  const r = rig();
  const out = path.join(r.dir, 'Plate.dxf');
  assert.match((await r.call({ action: 'export', format: 'dxf', path: path.join(r.dir, 'Plate.svg') })).error, /end path with \.dxf/);
  assert.match((await r.call({ action: 'export', format: 'dwg', path: out })).error, /export needs format/);
  assert.match((await r.call({ action: 'export', format: 'dxf', path: 'Plate.dxf' })).error, /absolute path/);
  assert.equal(pageCalls(r).length, 0);
  const e = await r.call({ action: 'export', format: 'dxf', path: out });
  assert.equal(e.ok, true, e.error);
  assert.ok(r.log.some((x) => Array.isArray(x) && x[0] === 'export' && x[1] === out));
  const refusedGrant = rig({ grantExport: () => { throw new Error('that is AlmostVector\'s own settings folder'); } });
  assert.match((await refusedGrant.call({ action: 'export', format: 'png', path: out.replace(/dxf$/, 'png') })).error, /cannot be written: that is/);
  await r.call({ action: 'save', confirmed_by_person: true });
  assert.equal(pageCalls(r).at(-1)[1].params.action, 'save', 'save is the page\'s (it refuses without the person\'s word)');
});

test('with the tab closed state says so; the page\'s silence and a page with no handler are told apart', async () => {
  const r = rig();
  r.state.wc = null;
  const st = await r.call({ action: 'state' });
  assert.equal(st.result.tab, 'closed');
  assert.match((await r.call({ action: 'read' })).error, /tab is closed/);
  const slow = rig();
  slow.state.page = { ok: false, reason: 'timeout' };
  assert.match((await slow.call({ action: 'draw' })).error, /did not answer in 30 seconds/);
  const classicPage = rig();
  classicPage.state.page = { ok: false, reason: 'error', error: 'no handler registered' };
  assert.match((await classicPage.call({ action: 'read' })).error, /new AlmostVector only/);
  assert.ok(slow.log.includes('front'), 'a drawing action brings the tab to the front');
});
