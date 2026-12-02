// The Brain panel's streamed turn (0.100): aiChat against a fake streaming LM Studio (the brain's words as they come, a tool
// call arriving in pieces and handed over only when whole, Stop, a quiet model, a hang-up, a server that does not stream),
// the ai:chat channel (the shared "Give up after" seconds, the pieces sent to the page), chatViaHost's endings, the panel's
// live row, and the shared setting (default, clamp, the old AlmostTakeoff value read once).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chatViaHost } from '../src/app/brain.js';

const require = createRequire(import.meta.url);
const ai = require('../electron/ai.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;
const words = (t, extra = {}) => ({ model: 'brain', choices: [{ index: 0, delta: { content: t }, finish_reason: null, ...extra }] });
const callPiece = (args, name = 'set_size', id = 'c1') => ({ model: 'brain', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: args } }] } }] });
const MSGS = [{ role: 'user', content: 'make SA-3 14x10' }];
const TOOLS = [{ type: 'function', function: { name: 'set_size', description: 'x', parameters: { type: 'object' } } }];
const BASE = { model: 'brain', messages: MSGS, tools: TOOLS, stream: true };

/** A fake LM Studio: `script(req, res, body, n)` writes the answer to /v1/chat/completions; /api/v1/models is not there (an older one). */
async function fake(script) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      if (!req.url.startsWith('/v1/chat/completions')) { res.writeHead(404); res.end('{}'); return; }
      const body = data ? JSON.parse(data) : null;
      seen.push(body);
      script(req, res, body, seen.length);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { port: srv.address().port, seen, close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(r); }) };
}
const head = (res) => res.writeHead(200, { 'Content-Type': 'text/event-stream' });

test('the brain\'s words stream into onChunk and the turn ends whole', async () => {
  const lm = await fake(async (req, res) => {
    head(res);
    for (const p of ['I will ', 'look at SA-3 ', 'first.']) { res.write(sse(words(p))); await sleep(10); }
    res.end(sse({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { total_tokens: 9 } }) + 'data: [DONE]\n\n');
  });
  try {
    const seen = [];
    const r = await ai.aiChat(lm.port, { ...BASE, onChunk: (c) => seen.push(c) });
    assert.equal(lm.seen[0].stream, true);
    assert.deepEqual(seen.map((c) => c.text), ['I will ', 'I will look at SA-3 ', 'I will look at SA-3 first.']);
    assert.ok(seen.every((c) => c.thinking === false));
    assert.equal(r.ended, 'done');
    assert.equal(r.streamed, true);
    assert.equal(r.content, 'I will look at SA-3 first.');
    assert.deepEqual(r.tool_calls, []);
    assert.equal(r.usage.total_tokens, 9);
  } finally { await lm.close(); }
});

test('a tool call arriving in pieces is handed over only when whole, and its arguments never reach the words', async () => {
  const lm = await fake(async (req, res) => {
    head(res);
    res.write(sse(words('Checking.')));
    res.write(sse(callPiece('{"run":"SA-3",', 'set_size'))); await sleep(15);
    res.write(sse({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"size":"14x10"}' } }] } }] })); await sleep(15);
    res.end(sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }) + 'data: [DONE]\n\n');
  });
  try {
    const seen = [];
    const r = await ai.aiChat(lm.port, { ...BASE, onChunk: (c) => seen.push(c.text) });
    assert.ok(seen.every((t) => t === 'Checking.'), 'only the words, never the call');
    assert.equal(r.ended, 'done');
    assert.deepEqual(r.tool_calls, [{ id: 'c1', name: 'set_size', arguments: '{"run":"SA-3","size":"14x10"}' }]);
    assert.deepEqual(JSON.parse(r.tool_calls[0].arguments), { run: 'SA-3', size: '14x10' });
  } finally { await lm.close(); }
});

test('Stop in the middle of a tool call: the connection drops, the half call is dropped, the words are kept', async () => {
  let closed = false;
  const lm = await fake(async (req, res) => {
    req.on('close', () => { closed = true; });
    res.on('close', () => { closed = true; });
    head(res);
    res.write(sse(words('Let me change it.')));
    res.write(sse(callPiece('{"run":"SA-3","si')));
    await sleep(5000);
    res.end();
  });
  try {
    const ctl = new AbortController();
    const seen = [];
    const r = await ai.aiChat(lm.port, { ...BASE, signal: ctl.signal, onChunk: (c) => { seen.push(c.text); setTimeout(() => ctl.abort(), 30); } });
    assert.equal(r.ended, 'stopped');
    assert.equal(r.content, 'Let me change it.');
    assert.deepEqual(r.tool_calls, [], 'a half-streamed call never runs');
    await sleep(100);
    assert.equal(closed, true, 'LM Studio\'s connection was dropped');
  } finally { await lm.close(); }
});

test('a quiet model ends the turn at the idle time with its words kept; the first wait is the longer one', async () => {
  const lm = await fake(async (req, res, body, n) => {
    head(res);
    if (n === 1) { res.write(sse(words('Looking'))); await sleep(5000); res.end(); } else { await sleep(5000); res.end(); }
  });
  try {
    const t0 = Date.now();
    const r = await ai.aiChat(lm.port, { ...BASE, idleMs: 150, firstMs: 150 });
    assert.equal(r.ended, 'idle');
    assert.equal(r.content, 'Looking');
    assert.deepEqual(r.tool_calls, []);
    assert.equal(r.idleMs, 150);
    assert.ok(Date.now() - t0 < 2000);
    // nothing at all came: the first wait (firstMs) applies, not the idle time
    const t1 = Date.now();
    const q = await ai.aiChat(lm.port, { ...BASE, idleMs: 100, firstMs: 400 });
    assert.equal(q.ended, 'idle');
    assert.equal(q.idleMs, 400);
    assert.ok(Date.now() - t1 >= 380);
  } finally { await lm.close(); }
});

test('a hang-up in the middle ends the turn "cut" and drops the half call', async () => {
  const lm = await fake(async (req, res) => {
    head(res);
    res.write(sse(words('Working')));
    res.write(sse(callPiece('{"run":')));
    await sleep(40);
    res.destroy();
  });
  try {
    const r = await ai.aiChat(lm.port, BASE);
    assert.equal(r.ended, 'cut');
    assert.equal(r.content, 'Working');
    assert.deepEqual(r.tool_calls, []);
  } finally { await lm.close(); }
});

test('only reasoning comes: thinking is true and no words are shown; a server that does not stream answers whole', async () => {
  const lm = await fake(async (req, res, body, n) => {
    if (n === 1) {
      head(res);
      res.write(sse({ choices: [{ delta: { reasoning_content: 'hmm ' } }] })); await sleep(10);
      res.write(sse({ choices: [{ delta: { reasoning_content: 'the size' } }] })); await sleep(10);
      res.write(sse(words('Done.')));
      res.end('data: [DONE]\n\n');
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ model: 'brain', choices: [{ message: { content: 'All of it at once.', tool_calls: [{ id: 'k', type: 'function', function: { name: 'set_size', arguments: '{"a":1}' } }] } }], usage: { total_tokens: 4 } }));
    }
  });
  try {
    const seen = [];
    const r = await ai.aiChat(lm.port, { ...BASE, onChunk: (c) => seen.push(c) });
    assert.deepEqual(seen.map((c) => [c.thinking, c.text]), [[true, ''], [true, ''], [false, 'Done.']]);
    assert.equal(r.content, 'Done.');
    const w = await ai.aiChat(lm.port, { ...BASE, onChunk: (c) => seen.push(c) });
    assert.equal(w.streamed, false);
    assert.equal(w.ended, 'done');
    assert.equal(w.content, 'All of it at once.');
    assert.deepEqual(w.tool_calls, [{ id: 'k', name: 'set_size', arguments: '{"a":1}' }]);
  } finally { await lm.close(); }
});

test('a stream that says nothing is asked once more for the whole answer; stream false is the old single request', async () => {
  const lm = await fake(async (req, res, body) => {
    if (body.stream) { head(res); res.end('data: [DONE]\n\n'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ model: 'brain', choices: [{ message: { content: 'Whole.' } }] }));
  });
  try {
    const r = await ai.aiChat(lm.port, BASE);
    assert.equal(r.content, 'Whole.');
    assert.deepEqual(lm.seen.map((b) => b.stream), [true, false]);
    const old = await ai.aiChat(lm.port, { ...BASE, stream: false });
    assert.equal(old.content, 'Whole.');
    assert.equal(old.ended, 'done');
    assert.equal(lm.seen.at(-1).stream, false);
  } finally { await lm.close(); }
});

test('UTF-8 split across network chunks comes out right in the words', async () => {
  const lm = await fake(async (req, res) => {
    head(res);
    const buf = Buffer.from(sse(words('size 10Ø × 12°')));
    const cut = buf.indexOf(Buffer.from('Ø')) + 1; // in the middle of the two bytes
    res.write(buf.subarray(0, cut)); await sleep(15);
    res.end(Buffer.concat([buf.subarray(cut), Buffer.from('data: [DONE]\n\n')]));
  });
  try {
    const r = await ai.aiChat(lm.port, BASE);
    assert.equal(r.content, 'size 10Ø × 12°');
  } finally { await lm.close(); }
});

// ───────────────────────────── the shared "Give up after" setting ─────────────────────────────

test('idleSec: 60 at first, whole seconds held to 1..600, anything else the default', () => {
  assert.equal(ai.cleanConfig(null).idleSec, 60);
  assert.equal(ai.cleanConfig({ idleSec: 90 }).idleSec, 90);
  assert.equal(ai.cleanConfig({ idleSec: 0 }).idleSec, 1);
  assert.equal(ai.cleanConfig({ idleSec: -5 }).idleSec, 1);
  assert.equal(ai.cleanConfig({ idleSec: 9000 }).idleSec, 600);
  assert.equal(ai.cleanConfig({ idleSec: 45.4 }).idleSec, 45);
  assert.equal(ai.cleanConfig({ idleSec: '120' }).idleSec, 120);
  for (const bad of ['abc', null, '', undefined, NaN, {}]) assert.equal(ai.cleanConfig({ idleSec: bad }).idleSec, 60, String(bad));
  assert.deepEqual([ai.IDLE_SEC_MIN, ai.IDLE_SEC_DEFAULT, ai.IDLE_SEC_MAX, ai.FIRST_SEC_MIN], [1, 60, 600, 180]);
});

test('the old AlmostTakeoff value is read once into the shared file, and never over a choice made there', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-'));
  const file = path.join(dir, 'ai.json');
  // no file yet: the old value is adopted (held to 1..600), the rest stays the defaults
  assert.equal(ai.adoptLegacyIdle(file, 240), true);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).idleSec, 240);
  assert.equal(ai.readConfig(file).idleSec, 240);
  assert.equal(ai.readConfig(file).brain.port, 1234);
  // the file has one now: a second old value does not win
  assert.equal(ai.adoptLegacyIdle(file, 30), false);
  assert.equal(ai.readConfig(file).idleSec, 240);
  // a file with servers but no idleSec keeps them
  const f2 = path.join(dir, 'b.json');
  fs.writeFileSync(f2, JSON.stringify({ brain: { port: 4321 }, worker: { host: '192.168.1.20' } }));
  assert.equal(ai.adoptLegacyIdle(f2, 5000), true);
  const c = ai.readConfig(f2);
  assert.deepEqual([c.idleSec, c.brain.port, c.worker.host], [600, 4321, '192.168.1.20']);
  // nothing to read: nothing written
  const f3 = path.join(dir, 'c.json');
  for (const v of [undefined, null, '', 'x']) assert.equal(ai.adoptLegacyIdle(f3, v), false);
  assert.equal(fs.existsSync(f3), false);
  // other writes keep the setting
  assert.equal(ai.cleanConfig({ ...c, brain: { ...c.brain, model: 'm' } }).idleSec, 600);
});

// ───────────────────────────── the ai:chat channel ─────────────────────────────

function channel(cfg) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-'));
  const file = path.join(dir, 'ai.json');
  fs.writeFileSync(file, JSON.stringify(cfg));
  const handlers = new Map();
  const sent = [];
  ai.register({ ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) }, file, trusted: () => true });
  const ev = { sender: { send: (ch, m) => sent.push([ch, m]) } };
  return { call: (ch, ...a) => handlers.get(`ai:${ch}`)(ev, ...a), sent, file };
}

test('ai:chat streams the words to the page on ai:chat-chunk, ends with the shared idle seconds, and Stop keeps the words', async () => {
  const lm = await fake(async (req, res, body, n) => {
    head(res);
    res.write(sse(words('Looking at SA-3.')));
    if (n === 1) { res.write(sse(callPiece('{"run":"SA-3","size":"14x10"}'))); res.end(sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }) + 'data: [DONE]\n\n'); } else await sleep(8000);
  });
  try {
    const c = channel({ brain: { port: lm.port, model: 'brain' }, idleSec: 1 });
    const req = { messages: MSGS, tools: TOOLS, stream: true };
    const whole = await c.call('chat', req);
    assert.equal(whole.ended, 'done');
    assert.equal(whole.tool_calls[0].name, 'set_size');
    const chunks = c.sent.filter(([ch]) => ch === 'ai:chat-chunk').map(([, m]) => m);
    assert.ok(chunks.length >= 1 && chunks.at(-1).text === 'Looking at SA-3.' && chunks.at(-1).thinking === false, 'the last piece always goes');
    // quiet: idleSec 1 ends the second turn after about a second, though the first wait is 180 s once nothing has come
    const t0 = Date.now();
    const quiet = await c.call('chat', req);
    assert.equal(quiet.ended, 'idle');
    assert.equal(quiet.idleSec, 1);
    assert.equal(quiet.content, 'Looking at SA-3.');
    assert.ok(Date.now() - t0 < 4000);
    // Stop through chatCancel
    c.sent.length = 0;
    const p = c.call('chat', req);
    await sleep(200);
    assert.equal(await c.call('chatCancel'), true);
    const stopped = await p;
    assert.equal(stopped.ended, 'stopped');
    assert.equal(stopped.content, 'Looking at SA-3.');
    // without stream: the old single request, whole
    const lm2 = await fake((req2, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] })); });
    const c2 = channel({ brain: { port: lm2.port, model: 'brain' } });
    const old = await c2.call('chat', { messages: MSGS, tools: TOOLS });
    assert.equal(old.content, 'ok');
    assert.equal(lm2.seen[0].stream, false);
    await lm2.close();
  } finally { await lm.close(); }
});

// ───────────────────────────── the page's side ─────────────────────────────

test('chatViaHost: pieces go to onWords; stopped, quiet and cut throw with the words that came; a whole turn returns its calls', async () => {
  const listeners = new Set();
  let reply = null;
  globalThis.jdcadHost = {
    aiChat: async (req) => { assert.equal(req.stream, true); for (const l of listeners) l({ text: 'Looking', thinking: false }); return reply; },
    onAiChatChunk: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
  try {
    const got = [];
    reply = { content: 'Done.', tool_calls: [{ id: 'a', name: 'get_takeoff', arguments: '{}' }], ended: 'done' };
    const ok = await chatViaHost(MSGS, [], (w) => got.push(w));
    assert.deepEqual(got, [{ text: 'Looking', thinking: false }]);
    assert.equal(ok.tool_calls.length, 1);
    assert.equal(listeners.size, 0, 'the listener is dropped');
    reply = { content: 'So far', tool_calls: [], ended: 'stopped' };
    await assert.rejects(chatViaHost(MSGS, []), (e) => e.stopped === true && e.partial === 'So far');
    reply = { content: 'So far', tool_calls: [], ended: 'idle', idleSec: 60, model: 'brain' };
    await assert.rejects(chatViaHost(MSGS, []), (e) => e.partial === 'So far' && /^brain went quiet: nothing came from it for 60 seconds\. What it wrote so far is kept above$/.test(e.message));
    reply = { content: '', tool_calls: [], ended: 'idle', idleSec: 1, model: 'brain' };
    await assert.rejects(chatViaHost(MSGS, []), (e) => e.message === 'brain went quiet: nothing came from it for 1 second. It may still be loading in LM Studio' && e.partial === '');
    reply = { content: 'half', tool_calls: [], ended: 'cut', model: 'brain' };
    await assert.rejects(chatViaHost(MSGS, []), (e) => /^LM Studio stopped answering in the middle: what it wrote so far is kept above$/.test(e.message) && e.partial === 'half');
    // a shell with no listener answers whole
    delete globalThis.jdcadHost.onAiChatChunk;
    reply = { content: 'plain', tool_calls: [] };
    assert.equal((await chatViaHost(MSGS, [], () => {})).content, 'plain');
  } finally { delete globalThis.jdcadHost; }
});

test('a call cut off half-written never runs: the loop ends with the stop and the tool is untouched', async () => {
  const { runAgent } = await import('../src/core/agentloop.js');
  let ran = 0;
  const tools = [{ name: 'set_size', description: 'x', parameters: { type: 'object', properties: { run: { type: 'string' } } }, run: () => { ran++; return 'ok'; } }];
  globalThis.jdcadHost = { aiChat: async () => ({ content: 'Changing', tool_calls: [], ended: 'cut', model: 'brain' }) };
  try {
    await assert.rejects(runAgent({ ask: 'x', tools, system: 's', chat: (m, d) => chatViaHost(m, d) }), (e) => e.partial === 'Changing');
    assert.equal(ran, 0);
  } finally { delete globalThis.jdcadHost; }
});
