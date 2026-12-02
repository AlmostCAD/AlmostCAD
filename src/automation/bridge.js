// JDCAD MCP bridge. Claude Desktop starts this script with JDCAD.exe acting as Node (ELECTRON_RUN_AS_NODE=1) and talks
// MCP to it over stdio; each tool call is forwarded to the JDCAD window through its local AI-control endpoint
// (electron/automation.cjs), found through <userData>/automation.json. The first tool call starts JDCAD when it is
// not running. Built by build.mjs into dist/mcp/jdcad-mcp.cjs (one file, no node_modules); JDCAD copies it to
// <userData>/mcp/ on every start so the path in Claude Desktop's config never changes.
//
// stdout belongs to the MCP protocol: diagnostics go to stderr only.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, SERVER_INSTRUCTIONS } from './tools.js';
import { TAKEOFF_TOOLS } from './takeoff-tools.js';
import { PDF_TOOLS } from './pdf-tools.js';
import { VECTOR_TOOLS } from './vector-tools.js';
import { appExe } from './appexe.js';
import { filterTools, shortWanted, SHORT_INSTRUCTIONS } from './toolsets.js';
import { unknownArgs } from './argcheck.js';

/* global __JDCAD_VERSION__ */
const VERSION = typeof __JDCAD_VERSION__ === 'string' ? __JDCAD_VERSION__ : '0.0.0';
const HERE = typeof __dirname === 'string' ? __dirname : process.cwd();
const INFO_FILE = process.env.JDCAD_AUTOMATION_FILE || path.join(HERE, '..', 'automation.json');
const START_TIMEOUT_MS = Number(process.env.JDCAD_START_TIMEOUT_MS) || 90000;
const CALL_TIMEOUT_MS = 11 * 60 * 1000; // JDCAD itself gives up after 10 minutes
// (AlmostTakeoff's, AlmostPDF's and AlmostVector's tools are listed beside AlmostCAD's but are not its methods: the main process
// routes them to their own pages)
const ALL_TOOLS = [...TOOLS, ...TAKEOFF_TOOLS, ...PDF_TOOLS, ...VECTOR_TOOLS];
const TOOL_NAMES = new Set(ALL_TOOLS.map((t) => t.name));
const TOOL_BY_NAME = new Map(ALL_TOOLS.map((t) => [t.name, t]));

const log = (...a) => process.stderr.write(`[jdcad-mcp] ${a.join(' ')}\n`);
// (0.118.1 B9) how often a call still running says so (progress notifications), in milliseconds
const PROGRESS_MS = Number(process.env.JDCAD_PROGRESS_MS) || 10000;

/**
 * Progress notifications while a tool call runs, for a client that asked for them (a progressToken): each one a
 * higher count of seconds waited and the words "<tool> still working (N s)". -> { stop() }. The SDK's own
 * notifications/progress, sent on the request's own channel (extra.sendNotification).
 */
export function progressBeat(token, extra, name, every = PROGRESS_MS) {
  if ((typeof token !== 'string' && typeof token !== 'number') || typeof extra?.sendNotification !== 'function') return { stop() {} };
  const t0 = Date.now();
  let n = 0;
  const timer = setInterval(() => {
    n++;
    const secs = Math.round((Date.now() - t0) / 1000);
    extra.sendNotification({ method: 'notifications/progress', params: { progressToken: token, progress: n, message: `${name} still working (${secs} s)` } }).catch(() => {});
  }, every);
  timer.unref?.();
  return { stop() { clearInterval(timer); } };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readJson(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return null;
  }
}
const readInfo = () => readJson(INFO_FILE);

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // exists, owned by someone else
  }
}

function request(info, method, urlPath, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const headers = { Authorization: `Bearer ${info.token}` };
    if (data) Object.assign(headers, { 'Content-Type': 'application/json', 'Content-Length': data.length });
    const req = http.request({ host: '127.0.0.1', port: info.port, path: urlPath, method, headers, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { json = null; }
        resolve({ status: res.statusCode, json });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('AlmostCAD did not answer in time')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

/** The info of a running JDCAD whose endpoint answers, or null. Throws when JDCAD runs with AI control off. */
async function reachable() {
  const info = readInfo();
  if (!info || !alive(info.pid)) return null;
  if (info.enabled === false) throw new Error('AlmostCAD is open but AI control is turned off. Turn it on in AlmostCAD: Preferences > AI control.');
  if (!info.port || !info.token) return null;
  try {
    const r = await request(info, 'GET', '/health', undefined, 3000);
    return r.status === 200 ? info : null;
  } catch {
    return null;
  }
}

let launchedAt = 0;
function launchJDCAD() {
  if (Date.now() - launchedAt < START_TIMEOUT_MS) return; // one start at a time
  // AlmostCAD.exe itself when it runs this bridge; under Node.js (another AI app's setup) the AlmostCAD that last wrote
  // automation.json, or the installed one (0.85.0: it started node.exe again and waited 90 s)
  const exe = appExe({ info: readInfo(), saved: readJson(path.join(HERE, 'app.json')) });
  if (!exe) {
    throw new Error('AlmostCAD is not open, and this bridge cannot find AlmostCAD.exe to start it (it runs under Node.js). Open AlmostCAD, or set JDCAD_EXE to the path of AlmostCAD.exe, and ask again.');
  }
  let args = [];
  try { args = JSON.parse(process.env.JDCAD_LAUNCH_ARGS || '[]'); } catch { args = []; }
  const env = { ...process.env };
  for (const k of ['ELECTRON_RUN_AS_NODE', 'JDCAD_LAUNCH_ARGS', 'JDCAD_EXE', 'JDCAD_AUTOMATION_FILE', 'JDCAD_START_TIMEOUT_MS']) delete env[k];
  log(`starting ${exe}`);
  const child = spawn(exe, Array.isArray(args) ? args.map(String) : [], { detached: true, stdio: 'ignore', env, windowsHide: false });
  child.on('error', (err) => log(`could not start AlmostCAD: ${err.message}`));
  child.unref();
  launchedAt = Date.now();
}

/** A running, answering JDCAD (started when needed). */
async function connect() {
  const now = await reachable();
  if (now) return now;
  launchJDCAD();
  const t0 = Date.now();
  while (Date.now() - t0 < START_TIMEOUT_MS) {
    await sleep(500);
    const info = await reachable();
    if (info) return info;
  }
  throw new Error(`AlmostCAD did not open its AI control within ${Math.round(START_TIMEOUT_MS / 1000)} s. If an AlmostCAD from before the AI-control update is open, close it and try again.`);
}

/** Forward one tool call; retries while JDCAD is still starting or after it restarted. */
export async function callJDCAD(method, params) {
  let info = await connect();
  for (let attempt = 0; attempt < 240; attempt++) {
    let r;
    try {
      r = await request(info, 'POST', '/call', { method, params }, CALL_TIMEOUT_MS);
    } catch (err) {
      if (attempt < 2 && !/did not answer in time/.test(err.message)) { info = await connect(); continue; }
      throw err;
    }
    if (r.status === 503) { await sleep(500); continue; } // the window is still loading
    if (r.status === 401) { info = await connect(); continue; } // JDCAD restarted: new token
    if (r.status !== 200 || !r.json) throw new Error(r.json?.error || `AlmostCAD answered HTTP ${r.status}`);
    return r.json;
  }
  throw new Error('AlmostCAD kept saying it is starting; try again in a moment');
}

/** MCP content for a tool result: snapshots become an image, everything else compact JSON text. */
export function toContent(name, result) {
  if (result && typeof result === 'object' && typeof result.image === 'string') {
    const { image, mime, ...rest } = result;
    return { content: [{ type: 'image', data: image, mimeType: mime || 'image/png' }, { type: 'text', text: JSON.stringify(rest) }] };
  }
  return { content: [{ type: 'text', text: JSON.stringify(result ?? {}, null, 1) }] };
}

/**
 * (0.118.0) What this connection offers: JDCAD_TOOLS (sets and tool names, src/automation/toolsets.js; unset = every
 * tool) and JDCAD_SHORT_INSTRUCTIONS=1 (the short instructions), as Preferences > AI Control > Tools Offered writes them.
 */
export function offerFor(env = process.env) {
  const f = filterTools(ALL_TOOLS, env.JDCAD_TOOLS);
  return { tools: f.tools, names: new Set(f.tools.map((t) => t.name)), all: f.all, unknown: f.unknown, instructions: shortWanted(env.JDCAD_SHORT_INSTRUCTIONS) ? SHORT_INSTRUCTIONS : SERVER_INSTRUCTIONS };
}

async function main() {
  const offer = offerFor();
  if (offer.unknown.length) log(`JDCAD_TOOLS: not a set or a tool, left out: ${offer.unknown.join(', ')}`);
  if (!offer.all) log(`offering ${offer.tools.length} of ${ALL_TOOLS.length} tools (JDCAD_TOOLS=${process.env.JDCAD_TOOLS})`);
  const server = new Server({ name: 'jdcad', version: VERSION }, { capabilities: { tools: {} }, instructions: offer.instructions });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: offer.tools }));
  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    const name = req.params?.name;
    if (!TOOL_NAMES.has(name)) return { content: [{ type: 'text', text: `Unknown tool "${name}"` }], isError: true };
    if (!offer.names.has(name)) return { content: [{ type: 'text', text: `"${name}" is not offered on this connection (AlmostCAD > Preferences > AI Control > Tools Offered, or the JDCAD_TOOLS setting, leaves it out): use the tools listed, or ask the person to offer it` }], isError: true };
    // (0.118.0 B8x) an argument the tool does not take is refused here, for AlmostTakeoff's and AlmostPDF's tools too
    const unknown = unknownArgs(TOOL_BY_NAME.get(name), req.params.arguments || {});
    if (unknown) return { content: [{ type: 'text', text: unknown }], isError: true };
    // (0.118.1 B9) a long call (a render, a video, a slice, an export, a solve, a generate) answers nothing until it is
    // done: a client that asked for progress (_meta.progressToken) gets a notification every PROGRESS_MS meanwhile, so
    // one that resets its timeout on progress keeps waiting (a GIF or a G-code export under load ran past 300 s)
    const beat = progressBeat(req.params?._meta?.progressToken, extra, name);
    try {
      const r = await callJDCAD(name, req.params.arguments || {});
      if (!r.ok) return { content: [{ type: 'text', text: r.error || 'failed' }], isError: true };
      return toContent(name, r.result);
    } catch (err) {
      return { content: [{ type: 'text', text: (err && err.message) || String(err) }], isError: true };
    } finally {
      beat.stop();
    }
  });
  const transport = new StdioServerTransport();
  transport.onclose = () => process.exit(0);
  process.stdin.on('end', () => process.exit(0));
  await server.connect(transport);
  log(`ready (AlmostCAD ${VERSION}, info file ${INFO_FILE})`);
}

if (!process.env.JDCAD_BRIDGE_NO_MAIN) {
  main().catch((err) => {
    log(`fatal: ${(err && err.stack) || err}`);
    process.exit(1);
  });
}
