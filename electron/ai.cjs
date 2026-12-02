// Local AI (0.36.0): the models on this PC or the shop's network that the suite's programs ask - the picture reader
// AlmostTakeoff's Ask AI and AI Fill use, the brain that plans and calls tools, the fast worker for one row. One
// settings file for every program (userData/ai.json), the requests to an LM Studio server (its OpenAI-style API),
// and Set Up: the models downloaded and loaded with their placement through LM Studio's own SDK.
//
// Pure Node (no Electron) for node:test; register() wires one program's channels (`<prefix>ai:*`). The servers stay on
// the shop's network (isLanHost): nothing of a drawing leaves the shop.
'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const dns = require('node:dns');
const { execFile } = require('node:child_process');

/**
 * The two jobs and what each is for (the words the Preferences page and Help use). The worker reads pictures too:
 * Qwen 3.5 9B sees (the lab, 2026-10-24: 6 of 6 drawing crops read right on the 3060, 11 s each), so one model is the
 * picture reader of Ask AI / AI Fill and the fast worker for a row; the brain is the bigger MoE that plans.
 */
const JOBS = {
  brain: 'the big model that plans and calls the tools',
  worker: 'reads a piece of a sheet and fills a row',
};
const DEFAULT_PORT = 1234;
/** Seconds with nothing from the AI before a question ends (Preferences > Local AI > Give up after): 1 to 600, 60 at first. */
const IDLE_SEC_DEFAULT = 60, IDLE_SEC_MIN = 1, IDLE_SEC_MAX = 600;
/** The first wait, before anything has come, is this long (or the idle time when that is longer): a picture or a long conversation is read first. */
const FIRST_SEC_MIN = 180;
const DEFAULT = Object.freeze({
  brain: { host: '', port: DEFAULT_PORT, model: '', cpuExperts: 0.6 },
  worker: { host: '', port: DEFAULT_PORT, model: '' },
  eval: null, // { model, right, total, blank, at, set } the last score of the worker on the person's corrections
  idleSec: IDLE_SEC_DEFAULT, // 0.100: seconds with nothing from the AI before a question ends, for every program
});

/**
 * The AI server stays on this PC or on the shop's own network (a second box with its own cards): loopback, a private
 * IPv4 (10/8, 172.16/12, 192.168/16), a link-local address or a plain machine name - never an address out on the
 * internet. Nothing of a drawing leaves the shop.
 */
function isLanHost(host) {
  const h = String(host || '').trim().toLowerCase();
  if (!h || h.length > 253) return false;
  if (h === 'localhost' || h === '::1' || h === '[::1]') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (m.slice(1).some((x) => Number(x) > 255)) return false;
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  // a machine name on the shop's network (SHOP-PC, shelf.local): letters, digits, dashes, at most one .local / .lan
  return /^[a-z0-9]([a-z0-9-]{0,62})(\.(local|lan|home|internal))?$/.test(h);
}

/** A private address: IPv4 as isLanHost says, IPv6 loopback, unique-local (fc00::/7), link-local (fe80::/10), v4-mapped. */
function isPrivateIp(ip) {
  const s = String(ip || '').toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/%.*$/, '');
  if (net.isIPv4(s)) return isLanHost(s);
  if (!net.isIPv6(s)) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped) return isLanHost(mapped[1]);
  return s === '::1' || /^f[cd][0-9a-f]{0,2}:/.test(s) || /^fe[89ab][0-9a-f]?:/.test(s);
}

/**
 * (0.112) Where a request to an AI server goes: the address, checked. An address is used as written (IPv6 without its
 * brackets: [::1] is ::1 to http.request); a machine name (SHOP-PC, shelf.local) only when every address it is found at
 * is on this PC or the shop's network - a one-word name the network's DNS sends out on the internet is refused - and the
 * request then goes to the address that was checked, never the name looked up again.
 */
async function lanAddress(host, lookup = dns.promises.lookup) {
  const raw = String(host || '').trim();
  if (!isLanHost(raw)) throw new Error(`${raw} is not on this PC or its network: the AI server must be local`);
  const h = raw.replace(/^\[(.*)\]$/, '$1');
  if (net.isIP(h)) return h;
  if (h.toLowerCase() === 'localhost') return '127.0.0.1';
  let found;
  try { found = await lookup(h, { all: true }); } catch { throw new Error(`${h} was not found on this PC's network`); }
  const list = (Array.isArray(found) ? found : [found]).filter((a) => a && a.address);
  if (!list.length) throw new Error(`${h} was not found on this PC's network`);
  const out = list.find((a) => !isPrivateIp(a.address));
  if (out) throw new Error(`${h} is found at ${out.address}, which is not on this PC or its network: the AI server must be local`);
  return (list.find((a) => net.isIPv4(a.address)) || list[0]).address;
}

const portOf = (v, d = DEFAULT_PORT) => { const p = Number(v); return Number.isInteger(p) && p > 0 && p < 65536 ? p : d; };
const hostOf = (v) => { const h = String(v || '').trim(); return h && isLanHost(h) && h !== '127.0.0.1' && h.toLowerCase() !== 'localhost' ? h : ''; };
/** The "Give up after" seconds from anything: a whole number from 1 to 600 (a number outside is held to it), else 60. */
const idleSecOf = (v, d = IDLE_SEC_DEFAULT) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) ? Math.max(IDLE_SEC_MIN, Math.min(IDLE_SEC_MAX, Math.round(n))) : d; };
const ratioOf = (v, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1, Math.round(n * 100) / 100)) : d; };

/** A job's server settings from anything: { host ('' = this PC), port, model, cpuExperts (brain) }. */
function cleanJob(raw, def) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const job = { host: hostOf(o.host), port: portOf(o.port, def.port), model: typeof o.model === 'string' ? o.model.trim().slice(0, 200) : '' };
  if ('cpuExperts' in def) job.cpuExperts = ratioOf(o.cpuExperts, def.cpuExperts);
  return job;
}

/** The settings file's contents made safe (missing / corrupt parts take the defaults). */
function cleanConfig(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const out = { brain: cleanJob(o.brain, DEFAULT.brain), worker: cleanJob(o.worker || o.pictures, DEFAULT.worker), eval: null, idleSec: idleSecOf(o.idleSec) };
  const e = o.eval;
  if (e && typeof e === 'object' && Number.isInteger(e.total) && e.total > 0) {
    out.eval = { model: String(e.model || ''), right: Math.max(0, Math.min(e.total, Number(e.right) || 0)), total: e.total, blank: Math.max(0, Number(e.blank) || 0), at: String(e.at || ''), set: String(e.set || '').slice(0, 200) };
  }
  return out;
}

/** The machine a job's requests go to (its host as written, or this PC). */
const serverHost = (job) => (job && job.host ? job.host : '127.0.0.1');

/**
 * "port" or "machine:port" typed by a person -> { host, port } or { error } (the words for a toast). A machine must be
 * on the shop's network; blank = this PC.
 */
function parseServer(text) {
  const s = String(text ?? '').trim();
  if (!s) return { error: 'Type the port of LM Studio\'s server on this PC, or machine:port for one on the shop\'s network' };
  const at = s.lastIndexOf(':');
  const hostPart = at > 0 ? s.slice(0, at).trim() : '';
  const p = Number(at > 0 ? s.slice(at + 1) : s);
  if (!(Number.isInteger(p) && p > 0 && p < 65536)) return { error: 'The port is a whole number from 1 to 65535' };
  if (hostPart && !isLanHost(hostPart)) return { error: 'The machine is a name or an address on the shop\'s network (SHOP-PC or 192.168.1.20); nothing out on the internet' };
  return { host: hostOf(hostPart), port: p };
}
/** The reverse: what a Server box shows. */
const serverText = (job) => (job.host ? `${job.host}:${job.port}` : String(job.port));

/** An HTTP request to a server on this PC or the shop's network: { status, json, text } (or throws with a plain sentence). */
function localRequest({ host = '127.0.0.1', port, method = 'GET', path: p = '/', body = null, timeoutMs = 120000, signal = null, lookup = dns.promises.lookup }) {
  return lanAddress(host, lookup).then((addr) => new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('stopped')); return; }
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    // agent: false - a fresh connection each time (LM Studio's server restarts; a kept-alive socket would hang up)
    const req = http.request({ host: addr, port, method, path: p, agent: false, headers: { Accept: 'application/json', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) } }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => { size += c.length; if (size > 64 * 1024 * 1024) req.destroy(new Error('the answer is too big')); else chunks.push(c); });
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { json = null; }
        resolve({ status: res.statusCode, json, text: json ? '' : text.slice(0, 500) });
      });
    });
    req.on('error', (err) => reject(new Error(err.code === 'ECONNREFUSED' ? `nothing answers on port ${port} ${host === '127.0.0.1' || host === 'localhost' ? 'on this PC' : `at ${host}`}` : err.message)));
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`no answer in ${Math.round(timeoutMs / 1000)} s`)));
    if (signal) signal.addEventListener('abort', () => req.destroy(new Error('stopped')), { once: true });
    if (data) req.write(data);
    req.end();
  }));
}

/** The words for a connection that failed (the same ones localRequest uses). */
function connectError(err, host, port) {
  return new Error(err.code === 'ECONNREFUSED' ? `nothing answers on port ${port} ${host === '127.0.0.1' || host === 'localhost' ? 'on this PC' : `at ${host}`}` : err.message);
}

/**
 * A server-sent-events reader (what a streaming /v1/chat/completions sends: "data: {json}" lines, a blank line between
 * events, "data: [DONE]" at the end, ": comment" lines to ignore). feed(text) calls onData(the event's data text) for
 * every event complete so far; flush() hands over a last event the server did not close with a blank line.
 */
function sseReader(onData) {
  let buf = '';
  const event = (block) => {
    const data = [];
    for (const line of block.split('\n')) {
      if (!line || line[0] === ':') continue;
      const m = /^data:? ?(.*)$/.exec(line);
      if (m && line.startsWith('data')) data.push(m[1]);
    }
    if (data.length) onData(data.join('\n'));
  };
  return {
    feed(text) {
      buf += String(text).replace(/\r\n?/g, '\n');
      let at;
      while ((at = buf.indexOf('\n\n')) >= 0) { const block = buf.slice(0, at); buf = buf.slice(at + 2); event(block); }
    },
    flush() { const rest = buf; buf = ''; if (rest.trim()) event(rest); },
  };
}

/**
 * What a streamed answer adds up to: add(event) takes each parsed chunk ({ choices: [{ delta }] }; a server that sends a
 * whole `message` in the last chunk is read too); message() is the same shape a non-streaming answer has
 * ({ content, reasoning_content, tool_calls }); text() is what is worth showing as it is written (the tool call's
 * arguments when the model answers by tool call - that is how Ask AI asks - else its words); thinking() is true while
 * only its reasoning has come.
 */
function streamState() {
  const st = { content: '', reasoning: '', calls: [], model: '', usage: null, finish: '', events: 0 };
  return {
    add(evt) {
      if (!evt || typeof evt !== 'object') return;
      if (evt.error) throw new Error(`LM Studio said: ${evt.error.message || evt.error}`);
      st.events++;
      if (evt.model) st.model = String(evt.model);
      if (evt.usage) st.usage = evt.usage;
      const ch = Array.isArray(evt.choices) ? evt.choices[0] : null;
      if (!ch) return;
      if (ch.finish_reason) st.finish = String(ch.finish_reason);
      const d = ch.delta || ch.message || {};
      if (typeof d.content === 'string') st.content += d.content;
      const think = d.reasoning_content ?? d.reasoning;
      if (typeof think === 'string') st.reasoning += think;
      for (const c of Array.isArray(d.tool_calls) ? d.tool_calls : []) {
        const i = Number.isInteger(c.index) ? c.index : st.calls.length ? st.calls.length - 1 : 0;
        const slot = (st.calls[i] ||= { id: '', name: '', args: '' });
        if (c.id) slot.id = String(c.id);
        if (c.function?.name) slot.name += String(c.function.name);
        if (c.function?.arguments != null) slot.args += typeof c.function.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function.arguments);
      }
    },
    words: () => st.content,
    text: () => (st.calls.find((c) => c && c.args)?.args || st.content),
    thinking: () => !st.calls.some((c) => c && c.args) && !st.content && !!st.reasoning,
    got: () => !!(st.content || st.reasoning || st.calls.some((c) => c && (c.args || c.name))),
    message: () => ({ content: st.content, reasoning_content: st.reasoning, tool_calls: st.calls.filter(Boolean).map((c, i) => ({ id: c.id || `call_${i}`, type: 'function', function: { name: c.name, arguments: c.args } })) }),
    info: () => ({ model: st.model, usage: st.usage, finish: st.finish }),
  };
}

/**
 * A POST whose answer is read as it comes. onEvent(parsed chunk) for each server-sent event. Ends with
 *   { ended: 'done' }      the stream finished
 *   { ended: 'idle' }      nothing came for `idleMs` between chunks (`firstMs` before the first: a picture takes a while to read)
 *   { ended: 'stopped' }   the signal fired
 *   { ended: 'cut' }       the server hung up in the middle
 *   { plain: true, status, json, text }   the server did not stream (or answered with an error): the whole body, as
 *                          localRequest gives it - the caller falls back to the full answer
 * and throws only when no connection could be made.
 */
function streamRequest({ host = '127.0.0.1', port, path: p = '/', body, signal = null, firstMs = 180000, idleMs = 60000, onEvent, lookup = dns.promises.lookup }) {
  return lanAddress(host, lookup).then((addr) => new Promise((resolve, reject) => {
    if (signal?.aborted) { resolve({ ended: 'stopped' }); return; }
    const data = Buffer.from(JSON.stringify(body));
    let timer = null, over = false, req = null, res0 = null, seen = false;
    const finish = (v) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (v.ended && v.ended !== 'done') { try { res0?.destroy(); req.destroy(); } catch { /* gone */ } }
      resolve(v);
    };
    const onAbort = () => finish({ ended: 'stopped' });
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => finish({ ended: 'idle' }), seen ? idleMs : firstMs); };
    req = http.request({ host: addr, port, method: 'POST', path: p, agent: false, headers: { Accept: 'text/event-stream, application/json', 'Content-Type': 'application/json', 'Content-Length': data.length } }, (res) => {
      res0 = res;
      arm();
      const streaming = /text\/event-stream/i.test(String(res.headers['content-type'] || '')) && res.statusCode === 200;
      if (!streaming) {
        const chunks = [];
        res.on('data', (c) => { chunks.push(c); arm(); });
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch { json = null; }
          finish({ plain: true, status: res.statusCode, json, text: json ? '' : text.slice(0, 500) });
        });
        res.on('error', () => finish({ ended: 'cut' }));
        res.on('aborted', () => finish({ ended: 'cut' }));
        return;
      }
      const dec = new (require('node:string_decoder').StringDecoder)('utf8');
      let fail = null;
      const reader = sseReader((d) => {
        if (d.trim() === '[DONE]') { finish({ ended: 'done' }); return; }
        let evt = null;
        try { evt = JSON.parse(d); } catch { return; } // a line that is not JSON is skipped
        try { onEvent(evt); } catch (err) { fail = err; }
      });
      res.on('data', (c) => {
        seen = true;
        arm();
        reader.feed(dec.write(c));
        if (fail) { const err = fail; fail = null; over = true; clearTimeout(timer); req.destroy(); reject(err); }
      });
      res.on('end', () => { reader.feed(dec.end()); reader.flush(); if (fail) { over = true; reject(fail); return; } finish({ ended: 'done' }); });
      res.on('error', () => finish({ ended: 'cut' }));
      res.on('aborted', () => finish({ ended: 'cut' }));
    });
    req.on('error', (err) => { if (!over) { over = true; clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); reject(connectError(err, host, port)); } });
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    arm();
    req.write(data);
    req.end();
  }));
}

/** LM Studio's models (the OpenAI-style /v1/models): [{ id }]. */
async function aiModels(port, host) {
  const r = await localRequest({ host, port, path: '/v1/models', timeoutMs: 5000 });
  if (r.status !== 200 || !Array.isArray(r.json?.data)) throw new Error(`LM Studio did not list its models (HTTP ${r.status})`);
  return r.json.data.map((m) => ({ id: String(m.id || '') })).filter((m) => m.id);
}

/**
 * What LM Studio has LOADED (its own /api/v1/models, 0.4+): the ids a request can name without a load - each loaded
 * instance's id ("brain") and the key of a model with one loaded ("qwen/qwen3.5-9b") - with what each can do. An
 * older LM Studio without the route answers null (unknown), never an empty list.
 */
async function aiLoaded(port, host) {
  let r;
  try { r = await localRequest({ host, port, path: '/api/v1/models', timeoutMs: 5000 }); } catch { return null; }
  if (r.status !== 200 || !Array.isArray(r.json?.models)) return null;
  const out = [];
  for (const m of r.json.models) {
    const inst = Array.isArray(m.loaded_instances) ? m.loaded_instances : [];
    if (!inst.length) continue;
    const caps = { vision: !!m.capabilities?.vision, tools: !!m.capabilities?.trained_for_tool_use, type: String(m.type || 'llm') };
    for (const id of [...inst.map((i) => String(i.id || '')), String(m.key || '')]) if (id && !out.some((x) => x.id === id)) out.push({ id, key: String(m.key || ''), ...caps });
  }
  return out;
}

/**
 * The answer's JSON from a chat completion: the tool call's arguments when the question was asked as a tool (the
 * way that works with a model that thinks first), else the first {...} in the text.
 */
function answerOf(msg) {
  const call = Array.isArray(msg?.tool_calls) ? msg.tool_calls[0] : null;
  if (call?.function?.arguments) {
    try { return JSON.parse(call.function.arguments); } catch { /* falls through to the text */ }
  }
  const raw = String(msg?.content || msg?.reasoning_content || '').trim();
  const m = /\{[\s\S]*\}/.exec(raw);
  try { return JSON.parse(m ? m[0] : raw); } catch { return null; }
}

/**
 * One question to a local model: { model, messages, schema (JSON schema the answer must follow), maxTokens }.
 * A schema is asked for as a TOOL the model must call (tool_choice required): Qwen 3.5 thinks before it answers, and
 * a tool call comes through in a third of the time the JSON response_format needs and survives the thinking (the
 * lab, 2026-10-24: 6 of 6 right either way, 3.1 s against 16 s on the 3060). -> { answer (parsed), raw, model }
 */
async function aiAsk(port, { model, messages, schema = null, maxTokens = 1200, signal = null, host = undefined, stream = false, onChunk = null, idleMs = 60000, firstMs = 180000 }) {
  if (!model || !Array.isArray(messages) || !messages.length) throw new TypeError('ask: model and messages');
  const body = { model, messages, temperature: 0.2, max_tokens: Math.max(16, Math.min(4000, Number(maxTokens) || 1200)), stream: !!stream };
  if (schema) {
    body.tools = [{ type: 'function', function: { name: 'answer', description: 'Give the answer in the form asked for.', parameters: schema } }];
    body.tool_choice = 'required';
  }
  const failed = (r) => new Error(`LM Studio answered HTTP ${r.status}${r.json?.error?.message ? `: ${r.json.error.message}` : r.text ? `: ${r.text}` : ''}`);
  const whole = (r, ended) => {
    if (r.status !== 200) throw failed(r);
    const msg = r.json?.choices?.[0]?.message || {};
    const raw = String(msg.content || msg.reasoning_content || (msg.tool_calls?.[0]?.function?.arguments ?? '')).trim();
    const answer = schema ? answerOf(msg) : null;
    return { answer, raw: raw.slice(0, 4000), model: r.json?.model || model, usage: r.json?.usage || null, ended, streamed: false };
  };
  if (stream) {
    // the words as they are written: onChunk({ text, thinking }) for each piece; a server or model that does not
    // stream gives its whole answer at the end instead (the same result as without stream)
    const st = streamState();
    const r = await streamRequest({
      host, port, path: '/v1/chat/completions', body, signal, idleMs, firstMs,
      onEvent: (evt) => { st.add(evt); if (typeof onChunk === 'function' && st.got()) { try { onChunk({ text: st.text(), thinking: st.thinking() }); } catch { /* the page went */ } } },
    });
    if (r.plain) return whole(r, 'done');
    const msg = st.message();
    const raw = String(st.text() || msg.content || msg.reasoning_content || '').trim();
    const info = st.info();
    if (r.ended === 'done' && !st.got()) {
      // a stream that said nothing: asked once more for the whole answer
      return whole(await localRequest({ host, port, method: 'POST', path: '/v1/chat/completions', body: { ...body, stream: false }, timeoutMs: 180000, signal }), 'done');
    }
    const answer = r.ended === 'done' && schema ? answerOf(msg) : null;
    return { answer, raw: raw.slice(0, 4000), model: info.model || model, usage: info.usage, ended: r.ended, streamed: true, idleMs: r.ended === 'idle' ? (st.got() ? idleMs : firstMs) : 0 };
  }
  return whole(await localRequest({ host, port, method: 'POST', path: '/v1/chat/completions', body, timeoutMs: 180000, signal }), 'done');
}

/** A messages list as the brain's loop builds it, checked before it goes to the server (shape and size only). */
function cleanMessages(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 200) throw new TypeError('chat: messages (1 to 200)');
  let size = 0;
  const out = messages.map((m) => {
    if (!m || typeof m !== 'object' || !['system', 'user', 'assistant', 'tool'].includes(m.role)) throw new TypeError('chat: each message has a role of system, user, assistant or tool');
    const o = { role: m.role, content: String(m.content ?? '') };
    size += o.content.length;
    if (m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length) {
      o.tool_calls = m.tool_calls.map((c) => ({ id: String(c.id || ''), type: 'function', function: { name: String(c.function?.name || ''), arguments: String(c.function?.arguments ?? '{}') } }));
      size += JSON.stringify(o.tool_calls).length;
    }
    if (m.role === 'tool') o.tool_call_id = String(m.tool_call_id || '');
    return o;
  });
  if (size > 400000) throw new Error('the conversation is too long for one call (400,000 characters)');
  return out;
}

/**
 * One turn of the brain: the messages so far and the tools it may call (OpenAI style, tool_choice auto). The model
 * answers with tool calls or words. -> { content, tool_calls: [{ id, name, arguments (JSON text) }], usage, model, ended, streamed }
 *
 * stream: true (0.100) reads the answer as LM Studio writes it: onChunk({ text, thinking }) gets the brain's WORDS so far
 * (never a tool call's arguments) and thinking is true while only its reasoning has come. A tool call is handed back only
 * when the stream finished (ended 'done') - a call cut off half-written (stopped, quiet, hung up) is dropped, never run;
 * `content` then holds the words that did come. A server that does not stream gives the whole answer at the end.
 * ended: 'done' | 'idle' (nothing for idleMs between pieces, firstMs before the first) | 'stopped' | 'cut'.
 */
async function aiChat(port, { model, messages, tools = [], maxTokens = 2000, signal = null, host = undefined, stream = false, onChunk = null, idleMs = IDLE_SEC_DEFAULT * 1000, firstMs = FIRST_SEC_MIN * 1000 }) {
  if (!model) throw new Error('No brain model is set: Preferences > Local AI');
  const body = { model, messages: cleanMessages(messages), temperature: 0.2, max_tokens: Math.max(64, Math.min(6000, Number(maxTokens) || 2000)), stream: !!stream };
  if (Array.isArray(tools) && tools.length) {
    if (tools.length > 16) throw new Error('chat: at most 16 tools a turn');
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  const failed = (r) => new Error(`LM Studio answered HTTP ${r.status}${r.json?.error?.message ? `: ${r.json.error.message}` : r.text ? `: ${r.text}` : ''}`);
  const whole = (r) => {
    if (r.status !== 200) throw failed(r);
    const msg = r.json?.choices?.[0]?.message || {};
    const calls = (Array.isArray(msg.tool_calls) ? msg.tool_calls : []).map((c, i) => ({ id: String(c.id || `call_${i}`), name: String(c.function?.name || ''), arguments: String(c.function?.arguments ?? '{}') }));
    return { content: String(msg.content || '').trim(), tool_calls: calls, usage: r.json?.usage || null, model: r.json?.model || model, ended: 'done', streamed: false };
  };
  if (!stream) return whole(await localRequest({ host, port, method: 'POST', path: '/v1/chat/completions', body, timeoutMs: 300000, signal }));
  const st = streamState();
  let shown = '';
  const r = await streamRequest({
    host, port, path: '/v1/chat/completions', body, signal, idleMs, firstMs,
    onEvent: (evt) => {
      st.add(evt);
      if (typeof onChunk !== 'function') return;
      const text = st.words(), thinking = st.thinking();
      if (text === shown && !thinking) return;
      shown = text;
      try { onChunk({ text, thinking }); } catch { /* the page went */ }
    },
  });
  if (r.plain) return whole(r);
  const msg = st.message();
  const info = st.info();
  if (r.ended === 'done' && !st.got()) {
    // a stream that said nothing: asked once more for the whole answer
    return whole(await localRequest({ host, port, method: 'POST', path: '/v1/chat/completions', body: { ...body, stream: false }, timeoutMs: 300000, signal }));
  }
  const done = r.ended === 'done';
  const calls = done ? msg.tool_calls.map((c) => ({ id: c.id, name: c.function.name, arguments: c.function.arguments || '{}' })) : [];
  return { content: String(msg.content || '').trim(), tool_calls: calls, usage: info.usage, model: info.model || model, ended: r.ended, streamed: true, idleMs: r.ended === 'idle' ? (st.got() ? idleMs : firstMs) : 0 };
}

// ───────────────────────────── what to run, by the card ─────────────────────────────

/** The GPUs nvidia-smi sees: [{ name, vramMb }] (an empty list without the tool; the order is nvidia-smi's, not LM Studio's). */
function listGpus() {
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { timeout: 8000, windowsHide: true }, (err, out) => {
      if (err) { resolve([]); return; }
      resolve(String(out).trim().split(/\r?\n/).map((l) => l.split(',').map((s) => s.trim())).filter((a) => a.length >= 2).map(([name, mb]) => ({ name, vramMb: Number(mb) || 0 })));
    });
  });
}

/**
 * The GPUs as LM Studio numbers them (its hardware survey, the llama.cpp engine): [{ name, vramMb, id }]. Its device
 * ids are not nvidia-smi's order (the lab, 2026-10-24: the 3060 is LM Studio's 0 and nvidia-smi's 1), and a load
 * pinned by the wrong id went onto the small card at 2 tok/s. An empty list when the survey has none.
 */
function gpusFromSurvey(survey) {
  const out = [];
  for (const e of survey?.engines || []) {
    if (e.engine !== 'llama.cpp') continue;
    for (const g of e.hardwareSurvey?.gpuSurveyResult?.gpuInfo || []) out.push({ name: String(g.name || ''), vramMb: Math.round((g.dedicatedMemoryCapacityBytes || g.totalMemoryCapacityBytes || 0) / 1048576), id: g.deviceId });
  }
  return out;
}

/** The models the suite asks LM Studio for (search words, the quants in the order tried), by job. */
const MODELS = {
  brain: { key: 'qwen3.5-35b-a3b', search: 'Qwen3.5-35B-A3B GGUF', quants: ['MXFP4', 'Q4_K_M', 'IQ4_NL', 'Q4_K_S'], label: 'Qwen3.5 35B-A3B (MoE)', gb: 23 },
  worker: { key: 'qwen3.5-9b', search: 'Qwen3.5-9B GGUF', quants: ['Q4_K_M', 'Q5_K_M', 'Q6_K', 'Q8_0'], label: 'Qwen3.5 9B', gb: 6.5 },
};

/**
 * What runs where for this PC's cards: { brain: { on, cpuExperts, gpu }, worker: { on, gpu }, together, why }. A 24 GB
 * card keeps the brain (40% of its expert layers in RAM, ~14 GB) and the worker (6.5 GB) loaded together; a 12 GB
 * card takes the brain with 60% in RAM OR the worker, one at a time (the worker is loaded when a picture is asked);
 * 8 GB is the worker alone. On a box with two cards the big one is the main GPU and the others are left out of the
 * split (a second small card made LM Studio fail "unable to allocate CUDA1 buffer", the lab 2026-10-24).
 */
function recommend(gpus) {
  const list = (gpus || []).map((g, i) => ({ ...g, i: g.id ?? i })).sort((a, b) => b.vramMb - a.vramMb);
  const big = list[0]?.vramMb || 0;
  const gpu = list[0]?.i ?? 0;
  const others = list.slice(1).map((g) => g.i);
  const name = list[0] ? `${list[0].name.replace(/^NVIDIA GeForce /, '')} (${Math.round(big / 1024)} GB)` : '';
  if (big >= 20000) return { brain: { on: true, cpuExperts: 0.4, gpu, others }, worker: { on: true, gpu, others }, together: true, why: `${name}: the brain (40% of its experts in RAM) and the worker, both loaded` };
  if (big >= 11000) return { brain: { on: true, cpuExperts: 0.6, gpu, others }, worker: { on: true, gpu, others }, together: false, why: `${name}: the brain (60% of its experts in RAM) or the worker, one at a time` };
  if (big >= 7000) return { brain: { on: false }, worker: { on: true, gpu, others }, together: false, why: `${name}: the worker only` };
  return { brain: { on: false }, worker: { on: false }, together: false, why: list.length ? `${name} has too little memory for these models` : 'no NVIDIA card found (nvidia-smi): LM Studio\'s own settings decide' };
}

// ───────────────────────────── the settings file + channels ─────────────────────────────

/** The settings file: read on every call (small; another program may have written it). */
function readConfig(file) {
  try { return cleanConfig(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''))); } catch { return cleanConfig(null); }
}
/**
 * The old hidden "give up" seconds AlmostTakeoff kept in its own prefs (aiIdleSec, 0.100 and before): read once into the
 * shared file so nobody's choice is lost. Only when the file has no idleSec of its own; true when it was written.
 */
function adoptLegacyIdle(file, legacy) {
  if (legacy === undefined || legacy === null || legacy === '' || !Number.isFinite(Number(legacy))) return false;
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { raw = null; }
  if (raw && typeof raw === 'object' && 'idleSec' in raw) return false;
  const next = cleanConfig({ ...(raw && typeof raw === 'object' ? raw : {}), idleSec: legacy });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, file);
  return true;
}
async function writeConfig(file, cfg) {
  const clean = cleanConfig(cfg);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(clean, null, 2));
  await fsp.rename(tmp, file);
  return clean;
}

/** A job's loaded model: the configured one, else the first that fits the job on that server (a vision model for pictures). */
function pickModel(job, models, want) {
  const ids = models.map((m) => m.id);
  if (job.model && ids.includes(job.model)) return job.model;
  if (ids.includes(want)) return want; // Set Up loads each job's model under its own name
  const vision = (id) => /qwen.*vl|vl.*qwen|\bvl\b|vision|llava|pixtral|minicpm-?v|gemma-?[34]/i.test(id);
  const text = ids.filter((id) => !/embed/i.test(id));
  if (want === 'brain') return text.find((id) => /35b|a3b|moe|27b|32b/i.test(id)) || text.find((id) => !vision(id)) || text[0] || '';
  // the worker must see: Qwen 3.5 (9B / 4B) does; a Qwen3-VL file with no projector does not, but it is named for it
  return text.find((id) => /qwen3\.5|qwen3_5/i.test(id) && !/35b|a3b|moe/i.test(id)) || text.find(vision) || text[0] || '';
}

/**
 * Wires `<prefix>ai:*` for one program. deps: { ipcMain, file (ai.json), trusted(event), prefix, sdk: () => the
 * @lmstudio/sdk module (lazy: the bundled dist/main/lmstudio-sdk.cjs in the app, a stand-in in tests) }.
 */
function register({ ipcMain, file, trusted, prefix = '', sdk = null }) {
  const h = (name, fn) => ipcMain.handle(`${prefix}ai:${name}`, async (event, ...args) => {
    if (!trusted(event)) throw new Error(`${prefix}ai:${name}: untrusted sender`);
    return fn(event, ...args);
  });
  const cfg = () => readConfig(file);
  h('config', () => cfg());
  h('setConfig', (e, next) => writeConfig(file, { ...cfg(), ...(next && typeof next === 'object' ? next : {}) }));
  h('setJob', async (e, job, patch) => {
    if (!(job in JOBS)) throw new Error(`no such job: ${job}`);
    const c = cfg();
    c[job] = cleanJob({ ...c[job], ...(patch && typeof patch === 'object' ? patch : {}) }, DEFAULT[job]);
    return writeConfig(file, c);
  });
  h('setEval', (e, ev) => writeConfig(file, { ...cfg(), eval: ev }));
  // what answers at a server: LM Studio's version (its /api/v1 says it), the models loaded, the one this job would use
  h('test', async (e, job, typed) => {
    const c = cfg();
    const j = typed && typeof typed === 'object' ? cleanJob(typed, DEFAULT[job in JOBS ? job : 'worker']) : c[job in JOBS ? job : 'worker'];
    const host = serverHost(j);
    const t0 = Date.now();
    const models = await aiModels(j.port, host);
    let version = '';
    try { const r = await localRequest({ host, port: j.port, path: '/api/v1/models', timeoutMs: 4000 }); version = String(r.json?.lmstudio_version || r.json?.version || ''); } catch { /* an older LM Studio */ }
    // what is loaded (0.37.1): the pick is made among those, never among what is only downloaded (a request naming
    // one of those makes LM Studio load it with its own settings - 45 GB of context on a 27B, refused)
    const loaded = await aiLoaded(j.port, host);
    const pool = loaded ? loaded.filter((m) => m.type === 'llm') : models;
    return { ok: true, ms: Date.now() - t0, version, models, loaded: loaded ? loaded.map((m) => m.id) : null, model: pickModel(j, pool, job), host, port: j.port };
  });
  // the brain's turn (the loop lives in the page: src/core/agentloop.js); one at a time, Stop cuts the request
  let chatAbort = null;
  h('chatCancel', () => { if (chatAbort) chatAbort.abort(); return !!chatAbort; });
  h('chat', async (e, req) => {
    if (chatAbort) throw new Error('The brain is already answering');
    const j = cfg().brain;
    const ctl = new AbortController();
    chatAbort = ctl;
    try {
      const { messages, tools, maxTokens, stream } = req && typeof req === 'object' ? req : {};
      let model = j.model;
      // only a model that is LOADED is asked (0.37.1): a name LM Studio would load on the fly comes with its own
      // settings (262k of context: 45 GB on a 27B, refused); an older LM Studio that cannot say what is loaded is trusted
      const loaded = await aiLoaded(j.port, serverHost(j));
      if (!model) {
        // "The first that fits (automatic)": the pick Test makes, at each ask
        model = pickModel(j, loaded ? loaded.filter((m) => m.type === 'llm') : await aiModels(j.port, serverHost(j)), 'brain');
        if (!model) throw new Error(`No brain model is loaded in LM Studio at ${serverText(j)}: load one there (16k context), or Preferences > Local AI > Set Up Models…`);
      } else if (loaded && !loaded.some((m) => m.id === model)) {
        throw new Error(`${model} is not loaded in LM Studio at ${serverText(j)}: load it there (16k context), pick a loaded one in Preferences > Local AI, or Set Up Models…`);
      }
      const opts = { model, messages, tools, maxTokens, signal: ctl.signal, host: serverHost(j) };
      let held = null, last = 0;
      const send = (c) => { try { e.sender.send(`${prefix}ai:chat-chunk`, { text: String(c.text || '').slice(-8000), thinking: !!c.thinking }); } catch { /* the page closed */ } };
      if (stream) {
        // the brain's words as they are written (at most one piece every 60 ms, the last always); nothing from the AI for the
        // shared "Give up after" seconds (Preferences > Local AI) ends the turn - 180 s or that long before the first piece
        const idle = cfg().idleSec;
        Object.assign(opts, { stream: true, idleMs: idle * 1000, firstMs: Math.max(idle, FIRST_SEC_MIN) * 1000 });
        opts.onChunk = (c) => { const now = Date.now(); if (now - last >= 60) { last = now; held = null; send(c); } else held = c; };
      }
      const r = await aiChat(j.port, opts);
      if (held) send(held);
      return r.ended === 'idle' ? { ...r, idleSec: r.idleMs / 1000 } : r;
    } finally {
      chatAbort = null;
    }
  });
  h('gpus', () => listGpus());
  h('recommend', async () => { const gpus = await listGpus(); return { gpus, ...recommend(gpus) }; });
  // Set Up: through LM Studio's SDK on this PC - download what is missing, load each job's model where it belongs
  let setupAbort = null;
  h('setupCancel', () => { if (setupAbort) setupAbort.abort(); return !!setupAbort; });
  h('setup', async (e, opts) => {
    if (setupAbort) throw new Error('Set Up is already running');
    const ctl = new AbortController();
    setupAbort = ctl;
    const say = (step, text, extra = {}) => { try { e.sender.send(`${prefix}ai:progress`, { step, text, ...extra }); } catch { /* the page closed */ } };
    try {
      if (!sdk) throw new Error('Set Up needs LM Studio\'s SDK (not bundled in this build)');
      return await setup({ file, cfg: cfg(), opts: opts || {}, say, signal: ctl.signal, sdk: sdk() });
    } finally {
      setupAbort = null;
    }
  });
  return { config: cfg, read: () => readConfig(file), write: (c) => writeConfig(file, c), adoptLegacyIdle: (v) => adoptLegacyIdle(file, v), JOBS };
}

/** The Set Up steps (pure of Electron: the SDK module is passed in). Returns the config written. */
async function setup({ file, cfg, opts, say, signal, sdk }) {
  const { LMStudioClient } = sdk;
  if (opts.servers && typeof opts.servers === 'object') {
    cfg = { ...cfg };
    for (const job of ['brain', 'worker']) if (opts.servers[job]) cfg[job] = cleanJob({ ...cfg[job], ...opts.servers[job] }, DEFAULT[job]);
  }
  const server = cfg.worker.host ? cfg.worker : cfg.brain;
  const host = serverHost(server);
  const client = new LMStudioClient({ baseUrl: `ws://${host}:${server.port}` });
  const version = await client.system.getLMStudioVersion().catch(() => null);
  if (!version) throw new Error(`LM Studio does not answer at ${host}:${server.port}. Open LM Studio and start its server (Developer tab), then try again`);
  say('lmstudio', `LM Studio ${version.version} answers`);
  let gpus = [];
  try { gpus = gpusFromSurvey(await client.runtime.surveyHardware({ type: 'selected' })); } catch { /* an older LM Studio: nvidia-smi's list */ }
  if (!gpus.length) gpus = await listGpus();
  const rec = recommend(gpus);
  say('gpus', rec.why, { gpus });
  const jobs = ['brain', 'worker'].filter((j) => (opts.jobs ? opts.jobs.includes(j) : rec[j].on));
  const downloaded = await client.system.listDownloadedModels('llm');
  const next = { ...cfg };
  for (const job of jobs) {
    if (signal.aborted) throw new Error('stopped');
    const want = MODELS[job];
    let local = downloaded.find((m) => m.modelKey.toLowerCase().includes(want.key)) || null;
    if (!local) {
      say(job, `Downloading ${want.label}…`);
      const found = await client.repository.searchModels({ searchTerm: want.search, limit: 8 });
      let picked = null;
      for (const entry of found) {
        const options = await entry.getDownloadOptions();
        for (const q of want.quants) {
          const o = options.find((x) => String(x.quantization?.name || x.name || '').toUpperCase().includes(q));
          if (o) { picked = o; break; }
        }
        if (picked) break;
      }
      if (!picked) throw new Error(`${want.label} was not found on the model hub (${want.search})`);
      const key = await picked.download({ signal, onProgressUpdate: (p) => say(job, `Downloading ${want.label}… ${Math.round((p.downloadedBytes / Math.max(1, p.totalBytes)) * 100)}%`, { percent: (p.downloadedBytes / Math.max(1, p.totalBytes)) * 100 }) });
      local = { modelKey: key };
    }
    if (signal.aborted) throw new Error('stopped');
    say(job, `Loading ${want.label}…`);
    const gpu = { ratio: 'max' };
    if (job === 'brain') gpu.numCpuExpertLayersRatio = typeof opts.cpuExperts === 'number' ? opts.cpuExperts : rec.brain.cpuExperts ?? cfg.brain.cpuExperts;
    if (rec[job].gpu != null && gpus.length > 1) { gpu.mainGpu = rec[job].gpu; gpu.splitStrategy = 'favorMainGpu'; gpu.disabledGpus = rec[job].others || []; }
    // one card that holds one of them at a time: the other job's model goes when this one loads
    for (const m of await client.llm.listLoaded()) if (m.identifier === job || (!rec.together && (m.identifier === 'brain' || m.identifier === 'worker'))) await client.llm.unload(m.identifier);
    await client.llm.load(local.modelKey, { identifier: job, config: { contextLength: job === 'brain' ? 32768 : 8192, gpu, flashAttention: true }, signal, verbose: false });
    next[job] = { ...cfg[job], model: job, ...(job === 'brain' ? { cpuExperts: gpu.numCpuExpertLayersRatio } : {}) };
    say(job, `${want.label} loaded as "${job}"`);
  }
  const written = await writeConfig(file, next);
  say('done', `Ready: ${jobs.join(', ')}`);
  return written;
}

module.exports = {
  JOBS, DEFAULT, MODELS, IDLE_SEC_DEFAULT, IDLE_SEC_MIN, IDLE_SEC_MAX, FIRST_SEC_MIN, idleSecOf, adoptLegacyIdle, isLanHost, isPrivateIp, lanAddress, cleanConfig, cleanJob, parseServer, serverText, serverHost, localRequest, streamRequest, sseReader, streamState, aiModels, aiLoaded, aiAsk, aiChat, cleanMessages, answerOf,
  recommend, listGpus, gpusFromSurvey, pickModel, readConfig, writeConfig, register, setup,
};
