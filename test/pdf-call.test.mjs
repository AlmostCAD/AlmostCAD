// AI control for AlmostPDF (0.89.0): the main process's side of the tool (electron/pdfcall.cjs) with stand-ins for the page and
// the hub. What never reaches the page: the work edition and a path that is no PDF. Since 0.106.1 there is no CUI mark, no look
// for CUI markings and no question "Let AI read ...?": an open simply opens the PDF it names. Made-up files in a temp folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const P = require('../electron/pdfcall.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-call-'));
const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((x) => setImmediate(x)); };

function rig(over = {}) {
  const dir = tmp();
  const file = path.join(dir, 'Made-up Set.pdf');
  fs.writeFileSync(file, '%PDF-1.7 made up');
  const log = [];
  const state = { wc: { id: 1 }, pageValue: { ok: true, result: { fine: true } }, started: 0 };
  const deps = {
    features: { cloudAi: true }, workWords: 'WORK WORDS',
    pdfWc: () => state.wc,
    ensurePdf: async () => { state.started++; state.wc = state.wc || { id: 2 }; return true; },
    showPdf: () => log.push('front'),
    askPage: async (wc, channel, payload, ms) => {
      log.push([channel, payload, ms]);
      return { ok: true, value: typeof state.pageValue === 'function' ? state.pageValue(payload) : state.pageValue };
    },
    ...over,
  };
  return { call: P.createPdfCall(deps), dir, file, log, state, deps };
}
const on = (r, ch) => r.log.filter((x) => Array.isArray(x) && x[0] === ch);
const pageCalls = (r) => on(r, 'jdpdf:automation');

test('the work edition answers the work words and nothing else; unknown actions name the list', async () => {
  const r = rig({ features: { cloudAi: false } });
  assert.deepEqual(await r.call({ action: 'state' }), { ok: false, error: 'WORK WORDS' });
  assert.deepEqual(await r.call({ action: 'open', path: r.file }), { ok: false, error: 'WORK WORDS' });
  assert.equal(r.log.length, 0);
  const none = rig({ features: undefined });
  assert.equal((await none.call({ action: 'state' })).error, 'WORK WORDS');
  const g = rig();
  const e = await g.call({ action: 'format_disk' });
  assert.equal(e.ok, false);
  assert.match(e.error, /Unknown action "format_disk"/);
  assert.match(e.error, /redo/);
  assert.equal(g.log.length, 0);
});

test('state with the tab closed says so and does not start it; a NEEDS_TAB action is refused', async () => {
  const r = rig();
  r.state.wc = null;
  const s = await r.call({ action: 'state' });
  assert.equal(s.ok, true);
  assert.equal(s.result.tab, 'closed');
  assert.deepEqual(s.result.files, []);
  assert.match(s.result.next, /Call open/);
  assert.equal((await r.call({})).result.tab, 'closed', 'state is the default');
  for (const a of P.NEEDS_TAB) {
    const x = await r.call({ action: a });
    assert.equal(x.ok, false, a);
    assert.match(x.error, /No PDF is open in AlmostPDF/, a);
  }
  assert.equal(P.NEEDS_TAB.has('state'), false);
  assert.equal(P.NEEDS_TAB.has('open'), false);
  assert.equal(P.NEEDS_TAB.size, P.ACTIONS.length - 2);
  assert.equal(r.state.started, 0);
  assert.equal(r.log.length, 0, 'the page is never touched and the tab never brought forward');
});

test('open: the path is checked - absolute, a PDF, there, a file; a DWG gets the almosttakeoff words', async () => {
  const r = rig();
  for (const [p, re] of [
    [undefined, /needs path/], ['', /needs path/], ['   ', /needs path/], [42, /needs path/], ['a\0b.pdf', /needs path/],
    ['Set.pdf', /must be absolute/], ['sub/Set.pdf', /must be absolute/],
    [path.join(r.dir, 'a.txt'), /not a PDF/], [path.join(r.dir, 'x.dwg'), /almosttakeoff tool/], [path.join(r.dir, 'x.dxf'), /not a PDF/],
    [path.join(r.dir, 'gone.pdf'), /There is no file/],
  ]) {
    const x = await r.call({ action: 'open', path: p });
    assert.equal(x.ok, false, String(p));
    assert.match(x.error, re, String(p));
  }
  fs.mkdirSync(path.join(r.dir, 'folder.pdf'));
  assert.match((await r.call({ action: 'open', path: path.join(r.dir, 'folder.pdf') })).error, /not a file/);
  assert.equal(r.log.length, 0, 'nothing asked, nothing sent');
  assert.equal(r.state.started, 0);
});

test('open: no question, no look: the tab starts if it must, comes forward, and the page is told the path as given', async () => {
  const r = rig();
  const x = await r.call({ action: 'open', path: r.file });
  assert.deepEqual(x, { ok: true, result: { fine: true } });
  assert.deepEqual(r.log.filter((l) => Array.isArray(l)).map((l) => l[0]), ['jdpdf:automation']);
  assert.equal(r.log[0], 'front');
  assert.deepEqual(pageCalls(r)[0][1], { method: 'almostpdf', params: { action: 'open', path: r.file } });
  // a path with a folder named like the old CUI folder is an ordinary path now
  const odd = path.join(r.dir, 'Set (AlmostTakeoff CUI)');
  fs.mkdirSync(odd);
  const inside = path.join(odd, 'a.pdf');
  fs.writeFileSync(inside, '%PDF made up');
  assert.equal((await r.call({ action: 'open', path: inside })).ok, true);
  assert.equal(pageCalls(r).length, 2);
  // a tab that is closed is started by open
  const c = rig();
  c.state.wc = null;
  assert.equal((await c.call({ action: 'open', path: c.file })).ok, true);
  assert.equal(c.state.started, 1);
});

test('open: the tab will not start: said plainly, the page is not touched', async () => {
  const r = rig();
  r.deps.ensurePdf = async () => false;
  assert.match((await P.createPdfCall(r.deps)({ action: 'open', path: r.file })).error, /did not start/);
  assert.equal(pageCalls(r).length, 0);
});

test('FRONT actions bring the tab forward; lookups leave it alone', async () => {
  for (const a of [...P.FRONT].filter((x) => x !== 'open')) { // (open is tested above)
    const r = rig();
    r.state.pageValue = { ok: true, result: {} };
    await r.call({ action: a });
    assert.equal(r.log.includes('front'), true, a);
  }
  for (const a of P.ACTIONS.filter((x) => !P.FRONT.has(x))) {
    const r = rig();
    await r.call({ action: a });
    assert.equal(r.log.includes('front'), false, a);
    assert.equal(pageCalls(r).length, 1, a);
  }
  assert.deepEqual([...P.FRONT].sort(), ['close', 'export', 'look', 'markup', 'measure', 'open', 'pages', 'redo', 'save', 'scale', 'sheets', 'undo']);
  for (const a of P.FRONT) assert.ok(P.ACTIONS.includes(a), a);
});

test('the page\'s answers go back as they are; its errors, a timeout and an unready page are said plainly', async () => {
  const r = rig();
  r.state.pageValue = { ok: false, error: 'No such page' };
  assert.deepEqual(await r.call({ action: 'read' }), { ok: false, error: 'No such page' });
  r.state.pageValue = (payload) => ({ ok: true, result: { echoed: payload.params } });
  assert.deepEqual((await r.call({ action: 'find', text: 'duct' })).result.echoed, { action: 'find', text: 'duct' });
  assert.deepEqual((await r.call({})).result.echoed, { action: 'state' });
  assert.deepEqual((await r.call(null)).result.echoed, { action: 'state' }, 'no params is state');
  assert.deepEqual((await r.call([1])).result.echoed, { action: 'state' }, 'an array is not params');
  const answer = (v) => P.createPdfCall({ ...r.deps, askPage: async () => v });
  assert.match((await answer({ ok: false, reason: 'timeout' })({ action: 'look' })).error, /did not answer in 60 seconds.*call state/);
  assert.match((await answer({ ok: false, reason: 'timeout' })({ action: 'export' })).error, /in 120 seconds/);
  assert.match((await answer({ ok: false, reason: 'timeout' })({ action: 'state', wait: 25 })).error, /in 40 seconds/);
  assert.equal((await answer({ ok: false, reason: 'error', error: 'boom' })({ action: 'read' })).error, 'boom');
  assert.equal((await answer({ ok: false, reason: 'error' })({ action: 'read' })).error, 'AlmostPDF failed');
  assert.match((await answer({ ok: false, reason: 'unavailable' })({ action: 'read' })).error, /not ready/);
  assert.match((await answer({ ok: false, reason: 'closed' })({ action: 'read' })).error, /not ready/);
  assert.match((await answer({ ok: true, value: null })({ action: 'read' })).error, /no answer/);
  assert.match((await answer({ ok: true, value: 'text' })({ action: 'read' })).error, /no answer/);
  // the page is asked on the automation channel with the right wait
  const g = rig();
  await g.call({ action: 'look' });
  assert.equal(pageCalls(g)[0][2], 60000);
});

test('timeoutOf: what each action waits', () => {
  assert.equal(P.timeoutOf('state', {}), 15000);
  assert.equal(P.timeoutOf('state', { wait: 20 }), 35000);
  assert.equal(P.timeoutOf('state', { wait: 500 }), 40000, 'a held call is at most 25 seconds');
  assert.equal(P.timeoutOf('state', { wait: -5 }), 15000);
  assert.equal(P.timeoutOf('state', { wait: 'x' }), 15000);
  for (const a of ['open', 'look', 'save']) assert.equal(P.timeoutOf(a, {}), 60000, a);
  assert.equal(P.timeoutOf('export', {}), 120000);
  for (const a of ['close', 'read', 'find', 'text', 'markup', 'measure', 'scale', 'pages', 'sheets', 'undo', 'redo']) assert.equal(P.timeoutOf(a, {}), 30000, a);
});

test('no CUI and no question any more: the module offers neither words nor channel', () => {
  for (const k of ['CUI_PDF_AI_WORDS', 'BLIND_WORDS', 'NOT_ALLOWED_WORDS', 'NO_ANSWER_WORDS', 'CLOSED_WORDS', 'SPEC_CUI_WORDS', 'SPEC_BLIND_WORDS', 'CONSENT_MS', 'inCuiFolder', 'scanState']) assert.equal(P[k], undefined, k);
  const src = fs.readFileSync(new URL('../electron/pdfcall.cjs', import.meta.url), 'utf8');
  assert.ok(!/jdpdf:consent|ai-state|cuiScan/.test(src));
  const r = rig();
  assert.equal(r.call.stateOf, undefined);
  assert.equal(r.call.markedCui, undefined);
});

test('0.90.0 the gate for Read Spec: the path is checked, nothing is asked', async () => {
  assert.deepEqual(await rig({ features: { cloudAi: false } }).call.gate('C:\\x.pdf'), { ok: false, error: 'WORK WORDS' });
  const r = rig();
  assert.match((await r.call.gate('Made-up Set.pdf')).error, /must be absolute/);
  const txt = path.join(r.dir, 'notes.txt');
  fs.writeFileSync(txt, 'x');
  assert.equal((await r.call.gate(txt)).error, 'notes.txt is not a PDF: Read Spec reads a spec PDF.');
  assert.match((await r.call.gate(path.join(r.dir, 'gone.pdf'))).error, /There is no file/);
  assert.match((await r.call.gate(undefined)).error, /read_spec needs path/);
  assert.deepEqual(await r.call.gate(r.file), { ok: true, file: r.file });
  assert.equal(r.log.length, 0, 'the page is never touched and nothing is asked');
});
