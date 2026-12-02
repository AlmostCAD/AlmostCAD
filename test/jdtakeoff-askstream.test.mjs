// Ask AI's streamed answer and conversation (0.100): the server-sent-events reader, what a stream adds up to, a fake LM Studio that
// streams (in chunks, with a stall, a stop, a non-streaming reply, a server that says nothing), the live words, the follow-up messages.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { liveAnswer, partialString, historyMessages, endWords, askMessages } from '../src/jdtakeoff/ui/askstream.js';

import { addThread, clearThread, cleanReview, newReview } from '../src/jdtakeoff/ui/model.js';

const require = createRequire(import.meta.url);
const ai = require('../electron/ai.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ROW = { id: 's2:VAV-2', fields: [{ key: 'tag', label: 'Tag' }, { key: 'cfm', label: 'Cooling CFM / Max' }] };
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;
const toolDelta = (args, extra = {}) => ({ model: 'fake-vl', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'answer', arguments: args } }] }, finish_reason: null, ...extra }] });

/** A fake LM Studio: `script(req, res, body)` writes the answer to /v1/chat/completions. */
async function fake(script) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => { const body = data ? JSON.parse(data) : null; seen.push(body); script(req, res, body, seen.length); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { port: srv.address().port, seen, close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(r); }) };
}
const streamHead = (res) => res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
const SCHEMA = { type: 'object', properties: { values: { type: 'object' } } };
const ASK = { model: 'fake-vl', messages: [{ role: 'user', content: 'q' }], schema: SCHEMA, stream: true };

test('sseReader: events split anywhere, CRLF, comments, a last event with no blank line', () => {
  const got = [];
  const r = ai.sseReader((d) => got.push(d));
  r.feed(': keep-alive\n\ndata: {"a"');
  r.feed(':1}\r\n\r\ndata: one\ndata: two\n\n');
  r.feed('data: [DONE]');
  assert.deepEqual(got, ['{"a":1}', 'one\ntwo']);
  r.flush();
  assert.deepEqual(got.at(-1), '[DONE]');
});

test('streamState: tool-call arguments, words, reasoning and a whole message in the last chunk', () => {
  const s = ai.streamState();
  s.add({ choices: [{ delta: { reasoning_content: 'hmm ' } }] });
  assert.equal(s.thinking(), true);
  assert.equal(s.text(), '');
  s.add(toolDelta('{"values":{"tag":'));
  s.add({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"V-1"}}' } }] } }] });
  assert.equal(s.thinking(), false);
  assert.equal(s.text(), '{"values":{"tag":"V-1"}}');
  assert.deepEqual(ai.answerOf(s.message()), { values: { tag: 'V-1' } });
  const w = ai.streamState();
  w.add({ choices: [{ delta: { content: 'Hel' } }] });
  w.add({ choices: [{ delta: { content: 'lo' }, finish_reason: 'stop' }], usage: { total_tokens: 3 } });
  assert.equal(w.text(), 'Hello');
  assert.equal(w.info().usage.total_tokens, 3);
  assert.throws(() => ai.streamState().add({ error: { message: 'out of memory' } }), /out of memory/);
});

test('a streamed answer arrives in chunks and ends whole', async () => {
  const pieces = ['{"values":{"tag":"VAV', '-2","cfm":"6', '50"},"sure":true}'];
  const lm = await fake(async (req, res) => {
    streamHead(res);
    for (const p of pieces) { res.write(sse(toolDelta(p))); await sleep(15); }
    res.write(sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }));
    res.end('data: [DONE]\n\n');
  });
  try {
    const seen = [];
    const r = await ai.aiAsk(lm.port, { ...ASK, onChunk: (c) => seen.push(c.text) });
    assert.equal(lm.seen[0].stream, true);
    assert.equal(r.ended, 'done');
    assert.equal(r.streamed, true);
    assert.deepEqual(r.answer, { values: { tag: 'VAV-2', cfm: '650' }, sure: true });
    assert.equal(seen.length, 4); // (the three pieces, and the finish chunk)
    assert.equal(seen[0], pieces[0]);
    assert.equal(seen.at(-1), pieces.join(''));
    assert.equal(r.model, 'fake-vl');
  } finally { await lm.close(); }
});

test('multi-byte characters cut between two network chunks come out whole', async () => {
  const text = JSON.stringify({ values: { tag: 'Ø 12" — ok' } });
  const lm = await fake((req, res) => {
    streamHead(res);
    const buf = Buffer.from(sse(toolDelta(text)) + 'data: [DONE]\n\n');
    const cut = buf.indexOf(Buffer.from('Ø')) + 1; // in the middle of Ø's two bytes
    res.write(buf.subarray(0, cut));
    setTimeout(() => res.end(buf.subarray(cut)), 20);
  });
  try {
    const r = await ai.aiAsk(lm.port, ASK);
    assert.equal(r.answer.values.tag, 'Ø 12" — ok');
  } finally { await lm.close(); }
});

test('a stall: nothing between chunks for idleMs ends it with what came, and the connection is dropped', async () => {
  let dropped = false;
  const lm = await fake((req, res) => {
    streamHead(res);
    res.write(sse(toolDelta('{"values":{"tag":"VAV')));
    res.on('close', () => { dropped = true; });
  });
  try {
    const t0 = Date.now();
    const r = await ai.aiAsk(lm.port, { ...ASK, idleMs: 150, firstMs: 150 });
    assert.equal(r.ended, 'idle');
    assert.equal(r.answer, null);
    assert.equal(r.raw, '{"values":{"tag":"VAV');
    assert.ok(Date.now() - t0 < 2000);
    await sleep(50);
    assert.equal(dropped, true);
  } finally { await lm.close(); }
});

test('the first chunk may take longer than the ones after it (a picture is read first)', async () => {
  const lm = await fake(async (req, res) => {
    streamHead(res);
    await sleep(250); // longer than idleMs, shorter than firstMs
    res.write(sse(toolDelta('{"values":{"tag":"A"}}')));
    res.end('data: [DONE]\n\n');
  });
  try {
    const r = await ai.aiAsk(lm.port, { ...ASK, idleMs: 100, firstMs: 2000 });
    assert.equal(r.ended, 'done');
    assert.equal(r.answer.values.tag, 'A');
    const none = await fake(() => { /* never answers */ });
    try {
      const q = await ai.aiAsk(none.port, { ...ASK, idleMs: 100, firstMs: 150 });
      assert.equal(q.ended, 'idle');
      assert.equal(q.raw, '');
    } finally { await none.close(); }
  } finally { await lm.close(); }
});

test('a stop: the signal ends it at once with what came so far', async () => {
  const lm = await fake((req, res) => { streamHead(res); res.write(sse(toolDelta('{"values":{"tag":"VA'))); });
  try {
    const ctl = new AbortController();
    const seen = [];
    const run = ai.aiAsk(lm.port, { ...ASK, signal: ctl.signal, onChunk: (c) => { seen.push(c.text); ctl.abort(); } });
    const r = await run;
    assert.equal(r.ended, 'stopped');
    assert.equal(r.raw, '{"values":{"tag":"VA');
    assert.equal(r.answer, null);
    const pre = new AbortController(); pre.abort();
    assert.equal((await ai.aiAsk(lm.port, { ...ASK, signal: pre.signal })).ended, 'stopped');
  } finally { await lm.close(); }
});

test('a model that thinks first: reasoning chunks count as life and are not shown as the answer', async () => {
  const lm = await fake(async (req, res) => {
    streamHead(res);
    for (let i = 0; i < 4; i++) { res.write(sse({ choices: [{ delta: { reasoning_content: `step ${i} ` } }] })); await sleep(60); }
    res.write(sse(toolDelta('{"values":{"tag":"T"}}')));
    res.end('data: [DONE]\n\n');
  });
  try {
    const seen = [];
    const r = await ai.aiAsk(lm.port, { ...ASK, idleMs: 120, firstMs: 120, onChunk: (c) => seen.push([c.text, c.thinking]) });
    assert.equal(r.ended, 'done'); // 240 ms in all, never 120 ms quiet
    assert.deepEqual(seen[0], ['', true]);
    assert.equal(seen.at(-1)[1], false);
    assert.equal(r.answer.values.tag, 'T');
  } finally { await lm.close(); }
});

test('a server that does not stream: the whole answer, the same result', async () => {
  const lm = await fake((req, res, body) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ model: 'plain', choices: [{ message: { content: '', tool_calls: [{ function: { name: 'answer', arguments: '{"values":{"tag":"P"}}' } }] } }] }));
  });
  try {
    const seen = [];
    const r = await ai.aiAsk(lm.port, { ...ASK, onChunk: (c) => seen.push(c) });
    assert.equal(lm.seen[0].stream, true);
    assert.equal(r.answer.values.tag, 'P');
    assert.equal(r.streamed, false);
    assert.equal(r.ended, 'done');
    assert.equal(seen.length, 0);
  } finally { await lm.close(); }
});

test('a stream that says nothing is asked again for the whole answer; an error is an error', async () => {
  const lm = await fake((req, res, body, n) => {
    if (body.stream) { streamHead(res); res.end('data: [DONE]\n\n'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: '{"values":{"tag":"R"}}' } }] }));
  });
  try {
    const r = await ai.aiAsk(lm.port, ASK);
    assert.equal(lm.seen.length, 2);
    assert.equal(lm.seen[1].stream, false);
    assert.equal(r.answer.values.tag, 'R');
  } finally { await lm.close(); }
  const bad = await fake((req, res) => { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'no vision' } })); });
  try { await assert.rejects(ai.aiAsk(bad.port, ASK), /HTTP 400: no vision/); } finally { await bad.close(); }
  await assert.rejects(ai.aiAsk(1, ASK), /nothing answers on port 1/);
});

test('a server that hangs up in the middle: cut, with what came', async () => {
  const lm = await fake((req, res) => { streamHead(res); res.write(sse(toolDelta('{"values":{"tag":"C'))); setTimeout(() => res.socket.destroy(), 30); });
  try {
    const r = await ai.aiAsk(lm.port, ASK);
    assert.equal(r.ended, 'cut');
    assert.equal(r.raw, '{"values":{"tag":"C');
    assert.equal(r.answer, null);
  } finally { await lm.close(); }
});

test('without stream the request is as before: stream false, one answer', async () => {
  const lm = await fake((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { tool_calls: [{ function: { arguments: '{"values":{}}' } }] } }] })); });
  try {
    const r = await ai.aiAsk(lm.port, { model: 'm', messages: [{ role: 'user', content: 'q' }], schema: SCHEMA });
    assert.equal(lm.seen[0].stream, false);
    assert.deepEqual(r.answer, { values: {} });
  } finally { await lm.close(); }
});

test('liveAnswer: the fields filled in as the JSON is written', () => {
  assert.equal(liveAnswer(ROW, ''), '');
  assert.equal(liveAnswer(ROW, '', true), 'Thinking…');
  assert.equal(liveAnswer(ROW, '{"values":{"ta'), '');
  assert.equal(liveAnswer(ROW, '{"values":{"tag":"VAV'), 'Tag: VAV');
  assert.equal(liveAnswer(ROW, '{"values":{"tag":"VAV-2","cfm":""'), 'Tag: VAV-2\nCooling CFM / Max: —');
  assert.equal(liveAnswer(ROW, '{"values":{"tag":"VAV-2","cfm":"650"},"sure":true,"note":"two \\"words\\" and a \\u00'), 'Tag: VAV-2\nCooling CFM / Max: 650\nNote: two "words" and a \nSure: yes');
  assert.equal(liveAnswer(ROW, 'It looks like VAV-2.'), 'It looks like VAV-2.');
  assert.equal(partialString('{"a":"x\\', 'a'), 'x');
  assert.equal(partialString('{"a":"x"}', 'b'), null);
});

test('historyMessages and askMessages: the earlier turns as words before the new question, the picture with the new one alone', () => {
  const thread = [
    { q: 'What is the tag?', a: 'Tag: VAV-2', model: 'm', at: 'x' },
    { q: 'And the size?', a: 'Tag: VAV-2\nCooling CFM / Max: 65', model: 'm', at: 'y', end: 'stopped' },
    { q: 'empty answer', a: '', model: 'm', at: 'z' },
  ];
  assert.deepEqual(historyMessages(thread).map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.equal(historyMessages(thread)[3].content, 'Tag: VAV-2\nCooling CFM / Max: 65');
  const many = Array.from({ length: 9 }, (_, i) => ({ q: `q${i}`, a: `a${i}` }));
  assert.deepEqual(historyMessages(many).map((m) => m.content).slice(0, 2), ['q3', 'a3']);
  const none = askMessages(ROW, { tag: 'VAV-2' }, 'Which tag?', 'data:image/png;base64,AA');
  assert.deepEqual(none.map((m) => m.role), ['system', 'user']);
  const follow = askMessages(ROW, { tag: 'VAV-2' }, 'Which tag?', 'data:image/png;base64,AA', thread);
  assert.deepEqual(follow.map((m) => m.role), ['system', 'user', 'assistant', 'user', 'assistant', 'user']);
  assert.equal(follow[1].content, 'What is the tag?');
  assert.equal(typeof follow[5].content, 'object');
  assert.equal(follow[5].content.find((c) => c.type === 'image_url').image_url.url, 'data:image/png;base64,AA');
  assert.ok(follow.slice(1, -1).every((m) => typeof m.content === 'string'));
  assert.equal(endWords('stopped'), 'stopped');
  assert.equal(endWords('quiet'), 'the model went quiet');
  assert.equal(endWords(undefined), '');
});

test('the thread keeps how an answer ended, and Start Over forgets the row\'s conversation only', () => {
  let r = newReview('1.0');
  const other = { id: 's3:VAV-3' };
  r = addThread(r, ROW, { q: 'a', a: 'b', model: 'm', at: 't', end: 'stopped' });
  r = addThread(r, ROW, { q: 'c', a: 'd', model: 'm', at: 't' });
  r = addThread(r, other, { q: 'x', a: 'y', model: 'm', at: 't' });
  const kept = cleanReview(JSON.parse(JSON.stringify(r)), '1.0');
  assert.equal(kept.threads[ROW.id][0].end, 'stopped');
  assert.equal('end' in kept.threads[ROW.id][1], false);
  const cleared = clearThread(r, ROW);
  assert.equal(cleared.threads[ROW.id], undefined);
  assert.equal(cleared.threads[other.id].length, 1);
  assert.equal(r.threads[ROW.id].length, 2); // (the old review is not changed)
  assert.equal(cleanReview({ ...kept, threads: { [ROW.id]: [{ q: 'a', a: 'b', end: 'weird' }] } }, '1.0').threads[ROW.id][0].end, undefined);
});
