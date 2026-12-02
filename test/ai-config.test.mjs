// electron/ai.cjs (pure parts): the suite's Local AI settings, the server rule, what to run by the card, the
// register() channels with a fake ipcMain, and Set Up against a stand-in LM Studio SDK.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const A = require('../electron/ai.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ai-'));

test('cleanConfig: defaults, LAN-only hosts, ports, the expert ratio, the eval kept only when whole', () => {
  const c = A.cleanConfig(null);
  assert.deepEqual(c, { brain: { host: '', port: 1234, model: '', cpuExperts: 0.6 }, worker: { host: '', port: 1234, model: '' }, eval: null, idleSec: 60 });
  const d = A.cleanConfig({ brain: { host: 'api.example.com', port: '70000', model: 7, cpuExperts: 1.7 }, worker: { host: '192.168.1.20', port: 4321, model: ' pictures ' }, eval: { model: 'm', right: 12, total: 20, blank: 2, at: 'x', set: 'Sample Set.pdf' } });
  assert.equal(d.brain.host, '', 'an internet name is dropped');
  assert.equal(d.brain.port, 1234);
  assert.equal(d.brain.cpuExperts, 1);
  assert.deepEqual(d.worker, { host: '192.168.1.20', port: 4321, model: 'pictures' });
  assert.deepEqual(d.eval, { model: 'm', right: 12, total: 20, blank: 2, at: 'x', set: 'Sample Set.pdf' });
  assert.equal(A.cleanConfig({ eval: { right: 3 } }).eval, null, 'no total: no score');
  assert.equal(A.cleanConfig({ worker: { host: 'localhost' } }).worker.host, '', 'this PC is written blank');
  assert.equal(A.cleanConfig({ pictures: { host: '10.0.0.5' } }).worker.host, '10.0.0.5', 'an older file\'s "pictures" is the worker');
});

test('parseServer / serverText: a port or machine:port, on the shop\'s network only', () => {
  assert.deepEqual(A.parseServer('1234'), { host: '', port: 1234 });
  assert.deepEqual(A.parseServer('192.168.1.20:1234'), { host: '192.168.1.20', port: 1234 });
  assert.deepEqual(A.parseServer('SHOP-PC:5000'), { host: 'SHOP-PC', port: 5000 });
  assert.match(A.parseServer('8.8.8.8:1234').error, /shop's network/);
  assert.match(A.parseServer('x').error, /whole number/);
  assert.match(A.parseServer('').error, /Type the port/);
  assert.equal(A.serverText({ host: '', port: 1234 }), '1234');
  assert.equal(A.serverText({ host: 'shelf', port: 1234 }), 'shelf:1234');
  assert.equal(A.serverHost({ host: '' }), '127.0.0.1');
});

test('recommend: a 24 GB card keeps the brain and the worker together; 12 GB one at a time on the big card with the small one left out; small cards the worker only', () => {
  const r24 = A.recommend([{ name: 'NVIDIA GeForce RTX 3090', vramMb: 24576 }]);
  assert.deepEqual([r24.brain.on, r24.brain.cpuExperts, r24.worker.on, r24.together], [true, 0.4, true, true]);
  const r12 = A.recommend([{ name: 'NVIDIA GeForce GTX 1660 SUPER', vramMb: 6144 }, { name: 'NVIDIA GeForce RTX 3060', vramMb: 12288 }]);
  assert.deepEqual([r12.brain.on, r12.brain.cpuExperts, r12.brain.gpu, r12.brain.others, r12.worker.on, r12.worker.gpu, r12.together], [true, 0.6, 1, [0], true, 1, false]);
  assert.match(r12.why, /^RTX 3060 \(12 GB\): the brain/);
  const r8 = A.recommend([{ name: 'Arc A750', vramMb: 8192 }]);
  assert.deepEqual([r8.brain.on, r8.worker.on], [false, true]);
  assert.match(A.recommend([]).why, /no NVIDIA card/);
});

test('gpusFromSurvey: LM Studio\'s own device ids, the llama.cpp engine only; recommend keeps them', () => {
  const survey = { engines: [
    { engine: 'executorch-asr', hardwareSurvey: { gpuSurveyResult: { gpuInfo: [{ name: 'x', deviceId: 9, dedicatedMemoryCapacityBytes: 1 }] } } },
    { engine: 'llama.cpp', hardwareSurvey: { gpuSurveyResult: { gpuInfo: [{ name: 'NVIDIA GeForce RTX 3060', deviceId: 0, dedicatedMemoryCapacityBytes: 12 * 2 ** 30 }, { name: 'NVIDIA GeForce GTX 1660 SUPER', deviceId: 1, dedicatedMemoryCapacityBytes: 6 * 2 ** 30 }] } } },
  ] };
  const gpus = A.gpusFromSurvey(survey);
  assert.deepEqual(gpus.map((g) => [g.id, g.vramMb]), [[0, 12288], [1, 6144]]);
  const r = A.recommend(gpus);
  assert.deepEqual([r.brain.gpu, r.brain.others], [0, [1]], 'the big card by its LM Studio id, the small one left out');
  assert.deepEqual(A.gpusFromSurvey(null), []);
});

test('pickModel: the configured model when loaded, else one that fits the job (the worker must see: Qwen 3.5 first)', () => {
  const models = [{ id: 'text-embedding-nomic' }, { id: 'qwen3-vl-8b-instruct' }, { id: 'qwen3.5-35b-a3b_moe' }, { id: 'qwen/qwen3.5-9b' }];
  assert.equal(A.pickModel({ model: 'qwen3-vl-8b-instruct' }, models, 'worker'), 'qwen3-vl-8b-instruct');
  assert.equal(A.pickModel({ model: 'gone' }, models, 'worker'), 'qwen/qwen3.5-9b');
  assert.equal(A.pickModel({ model: '' }, models, 'brain'), 'qwen3.5-35b-a3b_moe');
  assert.equal(A.pickModel({ model: '' }, [{ id: 'qwen3-vl-8b-instruct' }], 'worker'), 'qwen3-vl-8b-instruct', 'a VL file when it is all there is');
});

test('answerOf: the tool call\'s arguments first, else the JSON in the text', () => {
  assert.deepEqual(A.answerOf({ tool_calls: [{ function: { arguments: '{"a":1}' } }], content: '{"a":2}' }), { a: 1 });
  assert.deepEqual(A.answerOf({ content: 'sure: {"a":2} ok' }), { a: 2 });
  assert.equal(A.answerOf({ content: 'nothing' }), null);
});

/** register() with a fake ipcMain: the channels as a page calls them. */
function fake(prefix = '', sdk = null) {
  const dir = tmp();
  const handlers = new Map();
  const sent = [];
  A.register({ ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) }, file: path.join(dir, 'ai.json'), trusted: () => true, prefix, sdk });
  const ev = { sender: { send: (ch, m) => sent.push([ch, m]) } };
  const call = (ch, ...args) => handlers.get(`${prefix}ai:${ch}`)(ev, ...args);
  return { dir, call, sent, handlers };
}

test('register: config / setJob / setEval read and write ai.json for every program (two prefixes, one file)', async () => {
  const f = fake('');
  assert.deepEqual(await f.call('config'), A.cleanConfig(null));
  const c = await f.call('setJob', 'worker', { host: '192.168.1.20', port: 4321, model: 'pictures' });
  assert.deepEqual(c.worker, { host: '192.168.1.20', port: 4321, model: 'pictures' });
  await assert.rejects(f.call('setJob', 'nope', {}), /no such job/);
  await f.call('setEval', { model: 'worker', right: 9, total: 12, blank: 1, at: '2026-10-24', set: 'Sample Set.pdf' });
  const file = path.join(f.dir, 'ai.json');
  assert.ok(fs.existsSync(file));
  // the takeoff tab's prefix reads the same file
  const handlers2 = new Map();
  A.register({ ipcMain: { handle: (ch, fn) => handlers2.set(ch, fn) }, file, trusted: () => true, prefix: 'jdtakeoff:' });
  const c2 = await handlers2.get('jdtakeoff:ai:config')({});
  assert.equal(c2.worker.host, '192.168.1.20');
  assert.equal(c2.eval.right, 9);
  assert.ok(f.handlers.has('ai:test') && f.handlers.has('ai:setup') && f.handlers.has('ai:recommend'));
});

test('setup through a stand-in SDK: the server checked, what is missing downloaded, each job loaded where it belongs, the settings written', async () => {
  const log = [];
  const sdk = {
    LMStudioClient: class {
      constructor(o) { log.push(['client', o.baseUrl]); }
      get system() { return { getLMStudioVersion: async () => ({ version: '0.4.25' }), listDownloadedModels: async () => [{ modelKey: 'qwen/qwen3.5-9b' }] }; }
      get runtime() { return { surveyHardware: async () => ({ engines: [{ engine: 'llama.cpp', hardwareSurvey: { gpuSurveyResult: { gpuInfo: [{ name: 'NVIDIA GeForce RTX 3090', deviceId: 0, dedicatedMemoryCapacityBytes: 24 * 2 ** 30 }] } } }] }) }; }
      get repository() {
        return { searchModels: async ({ searchTerm }) => [{ getDownloadOptions: async () => [{ name: `${searchTerm} Q8_0`, quantization: { name: 'Q8_0' }, download: async ({ onProgressUpdate }) => { onProgressUpdate({ downloadedBytes: 5, totalBytes: 10 }); log.push(['download', searchTerm]); return 'noctrex/qwen3.5-35b-a3b-mxfp4'; } }, { name: 'MXFP4', quantization: { name: 'MXFP4' }, download: async () => { log.push(['download MXFP4', searchTerm]); return 'noctrex/qwen3.5-35b-a3b-mxfp4'; } }] }] };
      }
      get llm() { return { listLoaded: async () => [{ identifier: 'worker' }], unload: async (id) => log.push(['unload', id]), load: async (key, o) => log.push(['load', key, o.identifier, JSON.stringify(o.config.gpu)]) }; }
    },
  };
  const f = fake('', () => sdk);
  const say = [];
  const cfg = A.cleanConfig(null);
  const written = await A.setup({ file: path.join(f.dir, 'ai.json'), cfg, opts: { jobs: ['brain', 'worker'] }, say: (step, text) => say.push([step, text]), signal: new AbortController().signal, sdk });
  assert.deepEqual(log[0], ['client', 'ws://127.0.0.1:1234']);
  assert.ok(log.some((l) => l[0] === 'download MXFP4'), 'the brain: the first quant on the list that is offered (MXFP4), downloaded');
  assert.ok(log.some((l) => l[0] === 'unload' && l[1] === 'worker'), 'a loaded "worker" is unloaded before its load');
  const brainLoad = log.find((l) => l[0] === 'load' && l[2] === 'brain');
  assert.ok(brainLoad && /numCpuExpertLayersRatio/.test(brainLoad[3]), 'the brain loads with its expert layers in RAM');
  assert.equal(written.brain.model, 'brain');
  assert.equal(written.worker.model, 'worker');
  assert.equal(say.at(-1)[0], 'done');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.dir, 'ai.json'), 'utf8')).worker, { host: '', port: 1234, model: 'worker' });
});

test('setup with no LM Studio answering says what to do', async () => {
  const sdk = { LMStudioClient: class { get system() { return { getLMStudioVersion: async () => { throw new Error('ECONNREFUSED'); } }; } } };
  await assert.rejects(A.setup({ file: path.join(tmp(), 'ai.json'), cfg: A.cleanConfig(null), opts: {}, say: () => {}, signal: new AbortController().signal, sdk }), /Open LM Studio and start its server/);
});

test('aiChat / ai:chat: the brain\'s turn goes to the brain server with the tools (tool_choice auto); the calls come back flat; Stop cuts it; shapes checked', async () => {
  const http = await import('node:http');
  const got = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (req.method === 'GET') { res.statusCode = 404; res.end('{}'); return; } // an older LM Studio: no /api/v1/models
      const body = JSON.parse(Buffer.concat(chunks).toString());
      got.push({ url: req.url, body });
      if (body.messages.at(-1).content === 'slow') { setTimeout(() => res.end(), 2000); return; }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ model: body.model, usage: { completion_tokens: 12 }, choices: [{ message: { role: 'assistant', content: body.tools ? '' : 'Done.', reasoning_content: 'thinking…', tool_calls: body.tools ? [{ id: 'c1', type: 'function', function: { name: 'set_size', arguments: '{"run":"SA-3","size":"14x10"}' } }] : undefined } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const defs = [{ type: 'function', function: { name: 'set_size', parameters: { type: 'object' } } }];
    const r = await A.aiChat(port, { model: 'brain', messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'Set SA-3 to 14x10' }], tools: defs });
    assert.deepEqual(r.tool_calls, [{ id: 'c1', name: 'set_size', arguments: '{"run":"SA-3","size":"14x10"}' }]);
    assert.equal(r.content, '');
    assert.equal(got[0].body.tool_choice, 'auto');
    assert.deepEqual(got[0].body.tools, defs);
    assert.equal(got[0].body.stream, false);
    // words only, no tools: no tool_choice is sent
    const w = await A.aiChat(port, { model: 'brain', messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(w.content, 'Done.');
    assert.equal(got[1].body.tool_choice, undefined);
    // the loop's messages keep their tool rows; anything else is refused before it goes
    await A.aiChat(port, { model: 'brain', messages: [{ role: 'assistant', content: '', tool_calls: [{ id: 'c1', function: { name: 'x', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'c1', content: 'ok' }] });
    assert.equal(got[2].body.messages[0].tool_calls[0].type, 'function');
    assert.equal(got[2].body.messages[1].tool_call_id, 'c1');
    await assert.rejects(A.aiChat(port, { model: 'brain', messages: [{ role: 'robot', content: 'x' }] }), /role of system, user, assistant or tool/);
    await assert.rejects(A.aiChat(port, { model: 'brain', messages: [], tools: [] }), /messages/);
    await assert.rejects(A.aiChat(port, { model: '', messages: [{ role: 'user', content: 'x' }] }), /No brain model is set/);
    await assert.rejects(A.aiChat(port, { model: 'brain', messages: [{ role: 'user', content: 'x' }], tools: new Array(17).fill(defs[0]) }), /at most 16 tools/);
    // through the channel: the brain job's server and model; Stop cuts the request in flight
    const f = fake('');
    await f.call('setJob', 'brain', { port, model: 'brain' });
    const viaChannel = await f.call('chat', { messages: [{ role: 'user', content: 'x' }], tools: defs });
    assert.equal(viaChannel.tool_calls[0].name, 'set_size');
    assert.equal(got.at(-1).body.model, 'brain');
    const slow = f.call('chat', { messages: [{ role: 'user', content: 'slow' }] });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(await f.call('chatCancel'), true);
    await assert.rejects(slow, /stopped/);
    assert.equal(await f.call('chatCancel'), false, 'nothing running afterwards');
  } finally {
    server.close();
  }
});

test('ai:chat asks only a LOADED model: the automatic pick is among what LM Studio says is loaded, a named one that is not loaded is refused (no load on the fly), none loaded is a plain error', async () => {
  const http = await import('node:http');
  let listed = [{ id: 'text-embedding-nomic' }, { id: 'qwen/qwen3.8-27b' }, { id: 'qwen3.5-35b-a3b_moe' }, { id: 'brain' }];
  // LM Studio's own list: the 27B only downloaded, the MoE loaded as "brain"
  let lm = { models: [
    { type: 'llm', key: 'qwen/qwen3.8-27b', loaded_instances: [], capabilities: { vision: true, trained_for_tool_use: true } },
    { type: 'llm', key: 'qwen3.5-35b-a3b_moe', loaded_instances: [{ id: 'brain' }], capabilities: { vision: true, trained_for_tool_use: true } },
    { type: 'embedding', key: 'text-embedding-nomic', loaded_instances: [{ id: 'text-embedding-nomic' }] },
  ] };
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/v1/models') { res.end(JSON.stringify({ data: listed })); return; }
      if (req.url === '/api/v1/models') { if (!lm) { res.statusCode = 404; res.end('{}'); return; } res.end(JSON.stringify(lm)); return; }
      const body = JSON.parse(Buffer.concat(chunks).toString());
      seen.push(body.model);
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok' } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const f = fake('');
    await f.call('setJob', 'brain', { port: server.address().port, model: '' });
    const r = await f.call('chat', { messages: [{ role: 'user', content: 'x' }] });
    assert.equal(r.content, 'ok');
    assert.equal(seen[0], 'brain', 'the loaded instance, not the downloaded 27B (first in the list) and not the embedding model');
    // loaded ids as Test reports them
    const loaded = await A.aiLoaded(server.address().port, '127.0.0.1');
    assert.deepEqual(loaded.map((m) => m.id), ['brain', 'qwen3.5-35b-a3b_moe', 'text-embedding-nomic']);
    assert.equal(loaded[0].type, 'llm');
    const t = await f.call('test', 'brain');
    assert.deepEqual(t.loaded, ['brain', 'qwen3.5-35b-a3b_moe', 'text-embedding-nomic']);
    assert.equal(t.model, 'brain');
    // a named model that is not loaded: refused with what to do, nothing sent
    await f.call('setJob', 'brain', { model: 'qwen/qwen3.8-27b' });
    await assert.rejects(f.call('chat', { messages: [{ role: 'user', content: 'x' }] }), /qwen\/qwen3.8-27b is not loaded in LM Studio at \d+: load it there \(16k context\)/);
    assert.equal(seen.length, 1, 'nothing went to the server');
    // an older LM Studio without the route: trusted as before
    lm = null;
    const r2 = await f.call('chat', { messages: [{ role: 'user', content: 'x' }] });
    assert.equal(r2.content, 'ok');
    assert.equal(seen[1], 'qwen/qwen3.8-27b');
    assert.equal(await A.aiLoaded(server.address().port, '127.0.0.1'), null);
    // none loaded
    lm = { models: [{ type: 'llm', key: 'qwen/qwen3.8-27b', loaded_instances: [] }] };
    await f.call('setJob', 'brain', { model: '' });
    await assert.rejects(f.call('chat', { messages: [{ role: 'user', content: 'x' }] }), /No brain model is loaded in LM Studio at \d+: load one there \(16k context\), or Preferences > Local AI > Set Up Models…/);
  } finally {
    server.close();
  }
});
