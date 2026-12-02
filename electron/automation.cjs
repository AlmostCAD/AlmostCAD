'use strict';
/**
 * JDCAD AI control: the local endpoint the MCP bridge (dist/mcp/jdcad-mcp.cjs, run by Claude Desktop) talks to, plus
 * the Claude Desktop config helper. Plain Node (no Electron imports) so node:test can exercise it.
 *
 *   http://127.0.0.1:<random port>
 *     GET  /health  -> {ok, app: 'JDCAD', version, pid, ready}
 *     POST /call    {method, params} -> what call(method, params) resolves ({ok, result} | {ok: false, error})
 *   Every request needs "Authorization: Bearer <token>". Requests that carry an Origin header (web pages) or a Host
 *   other than 127.0.0.1 / localhost:<port> (DNS rebinding) are refused, bodies are capped at 4 MB.
 *
 *   <userData>/automation.json   {app, version, pid, exe?, enabled, port?, token?, started?}   (written atomically)
 *     The bridge reads it to find the running JDCAD; the token changes on every start.
 */
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const fsp = fs.promises;
const MAX_BODY = 4 * 1024 * 1024;
const stripBOM = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Crash-safe write (temp file + rename, retried while Windows tools hold the target open). */
async function writeAtomic(file, data, mode) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  await fsp.writeFile(tmp, data, mode ? { mode } : undefined);
  for (let attempt = 0; ; attempt++) {
    try {
      await fsp.rename(tmp, file);
      return;
    } catch (err) {
      if (attempt >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        throw err;
      }
      await sleep(25 * 2 ** attempt);
    }
  }
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('request too large'), { code: 'TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * The local endpoint. call(method, params) -> Promise of the renderer's answer; isReady() -> the window can answer.
 * Returns {start, stop, remove, status}.
 */
function createAutomationServer({ file, version = '0.0.0', isReady = () => true, call, exe = null }) {
  let server = null;
  let token = null;
  let port = 0;
  let started = null;
  const stats = { calls: 0, errors: 0, last: null };

  // exe (0.85.0): the program, so a bridge run by Node.js (another AI app) can start AlmostCAD when it is closed
  const info = (extra) => JSON.stringify({ app: 'JDCAD', version, pid: process.pid, ...(exe ? { exe } : {}), ...extra }, null, 2);

  function authorized(req) {
    const m = /^Bearer\s+(\S+)$/.exec(String(req.headers.authorization || ''));
    if (!m || !token) return false;
    const a = Buffer.from(m[1]);
    const b = Buffer.from(token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async function handle(req, res) {
    const send = (code, obj) => {
      const body = JSON.stringify(obj);
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
      res.end(body);
    };
    if (req.headers.origin !== undefined) return send(403, { ok: false, error: 'web pages may not control AlmostCAD' });
    const host = String(req.headers.host || '').toLowerCase();
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(403, { ok: false, error: 'bad host' });
    if (!authorized(req)) return send(401, { ok: false, error: 'missing or wrong token' });
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (url.pathname === '/health' && req.method === 'GET') return send(200, { ok: true, app: 'JDCAD', version, pid: process.pid, ready: !!isReady() });
    if (url.pathname !== '/call') return send(404, { ok: false, error: 'not found' });
    if (req.method !== 'POST') return send(405, { ok: false, error: 'POST only' });
    if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) return send(415, { ok: false, error: 'JSON only' });
    let text;
    try {
      text = await readBody(req, MAX_BODY);
    } catch (err) {
      return err.code === 'TOO_LARGE' ? send(413, { ok: false, error: 'request too large' }) : undefined;
    }
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return send(400, { ok: false, error: 'the body is not JSON' });
    }
    if (!msg || typeof msg !== 'object' || typeof msg.method !== 'string' || !msg.method) return send(400, { ok: false, error: '{method, params} expected' });
    if (!isReady()) return send(503, { ok: false, error: 'AlmostCAD is starting', retry: true });
    stats.calls++;
    stats.last = { method: msg.method, at: Date.now() };
    let out;
    try {
      out = await call(msg.method, msg.params && typeof msg.params === 'object' ? msg.params : {});
    } catch (err) {
      out = { ok: false, error: String((err && err.message) || err) };
    }
    if (!out || out.ok !== true) stats.errors++;
    return send(200, out && typeof out === 'object' ? out : { ok: false, error: 'no answer' });
  }

  async function writeInfo(extra) {
    await writeAtomic(file, info(extra), 0o600);
  }

  function status() {
    return { enabled: !!server, port, file, started, calls: stats.calls, errors: stats.errors, last: stats.last };
  }

  return {
    /** Listen on a random loopback port with a fresh token and publish them in the info file. */
    async start() {
      if (server) return status();
      token = crypto.randomBytes(32).toString('hex');
      const s = http.createServer((req, res) => {
        handle(req, res).catch((err) => {
          try {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: String((err && err.message) || err) }));
          } catch {
            /* the socket is gone */
          }
        });
      });
      s.keepAliveTimeout = 5000;
      await new Promise((resolve, reject) => {
        s.once('error', reject);
        s.listen(0, '127.0.0.1', () => {
          s.off('error', reject);
          resolve();
        });
      });
      server = s;
      port = s.address().port;
      started = new Date().toISOString();
      await writeInfo({ enabled: true, port, token, started });
      return status();
    },
    /** Stop listening; the info file then says AI control is off (so the bridge can tell the user). */
    async stop() {
      const s = server;
      server = null;
      token = null;
      port = 0;
      started = null;
      if (s) {
        // stop listening and drop every connection at once: a call still being answered (a long build) must not hold
        // Turn Off for minutes (0.112: close() waited for it before the connections were dropped)
        const closed = new Promise((resolve) => s.close(() => resolve()));
        s.closeAllConnections?.();
        await closed;
      }
      await writeInfo({ enabled: false });
      return status();
    },
    /** On quit: stop and delete the info file when it is still ours (synchronous, safe in will-quit). */
    remove() {
      if (server) {
        try { server.close(); server.closeAllConnections?.(); } catch { /* closing anyway */ }
      }
      server = null;
      token = null;
      try {
        const cur = JSON.parse(stripBOM(fs.readFileSync(file, 'utf8')));
        if (cur.pid === process.pid) fs.rmSync(file, { force: true });
      } catch {
        /* missing or unreadable */
      }
    },
    status,
  };
}

// ───────────────────────────── Claude Desktop ─────────────────────────────

/**
 * Where Claude Desktop keeps claude_desktop_config.json: %APPDATA%\Claude (installer build) and, for the Microsoft
 * Store build, %LOCALAPPDATA%\Packages\<Claude package>\LocalCache\Roaming\Claude. Existing folders first.
 */
function claudeConfigCandidates({ appData, localAppData, platform = process.platform, readdir = (d) => fs.readdirSync(d) }) {
  const out = [];
  if (appData) out.push(path.join(appData, 'Claude', 'claude_desktop_config.json'));
  if (platform === 'win32' && localAppData) {
    let names = [];
    try { names = readdir(path.join(localAppData, 'Packages')); } catch { names = []; }
    for (const n of names) if (/^(AnthropicPBC\.)?Claude_/i.test(n)) out.push(path.join(localAppData, 'Packages', n, 'LocalCache', 'Roaming', 'Claude', 'claude_desktop_config.json'));
  }
  return out;
}

/**
 * The mcpServers entry that starts the bridge with JDCAD.exe itself acting as Node. (0.118.0) tools: the sets and tools
 * offered (Preferences > AI Control > Tools Offered: a list; none = every tool, the entry as before), short: the short
 * instructions. The bridge reads them as JDCAD_TOOLS and JDCAD_SHORT_INSTRUCTIONS.
 */
function bridgeEntry({ exe, script, infoFile, launchArgs = [], tools = null, short = false }) {
  const env = { ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile };
  if (launchArgs.length) env.JDCAD_LAUNCH_ARGS = JSON.stringify(launchArgs);
  const list = Array.isArray(tools) ? tools.map((t) => String(t).trim().toLowerCase()).filter((t) => /^[a-z_]{1,40}$/.test(t)) : [];
  if (list.length) env.JDCAD_TOOLS = [...new Set(list)].join(',');
  if (short) env.JDCAD_SHORT_INSTRUCTIONS = '1';
  return { command: exe, args: [script], env };
}

/** (0.118.0) The Tools Offered setting from the saved preferences: { tools: [names] | null, short }. */
function toolsOfferOf(p) {
  const t = p && Array.isArray(p.aiTools) && p.aiTools.length ? p.aiTools.map(String) : null;
  return { tools: t, short: !!(p && p.aiShortInstructions) };
}

/**
 * Adds (or updates) mcpServers.<name> in a Claude Desktop config, keeping everything else. The previous file is
 * copied to <file>.jdcad-backup-<time> first. A file that is not valid JSON is left alone (error).
 * Returns {file, changed, backup}.
 */
async function addToClaudeConfig(file, entry, { name = 'jdcad', now = new Date() } = {}) {
  let text = null;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  let cfg = {};
  if (text !== null && text.trim()) {
    try {
      cfg = JSON.parse(stripBOM(text));
    } catch {
      throw new Error(`${file} is not valid JSON, so it was left alone. Fix or remove it, then try again.`);
    }
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error(`${file} does not hold a JSON object, so it was left alone.`);
  }
  const servers = cfg.mcpServers && typeof cfg.mcpServers === 'object' && !Array.isArray(cfg.mcpServers) ? cfg.mcpServers : {};
  if (JSON.stringify(servers[name] ?? null) === JSON.stringify(entry)) return { file, changed: false, backup: null };
  let backup = null;
  if (text !== null) {
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    backup = `${file}.jdcad-backup-${stamp}`;
    await fsp.writeFile(backup, text);
  }
  cfg.mcpServers = { ...servers, [name]: entry };
  await writeAtomic(file, `${JSON.stringify(cfg, null, 2)}\n`);
  return { file, changed: true, backup };
}

/** Whether a config file already has the entry (same command and script). */
function hasEntry(file, entry, name = 'jdcad') {
  try {
    const cfg = JSON.parse(stripBOM(fs.readFileSync(file, 'utf8')));
    const e = cfg?.mcpServers?.[name];
    return !!e && e.command === entry.command && JSON.stringify(e.args) === JSON.stringify(entry.args);
  } catch {
    return false;
  }
}

/**
 * After the program moved (a new exe, a new settings folder: JDCAD -> AlmostCAD) the 'jdcad' entry Claude Desktop already
 * has points at files that are gone. This rewrites the entry in every config that HAS one and whose entry differs from
 * `entry` (never adds one where he never added it), but only while AI control is on. Each rewrite keeps a backup (as
 * addToClaudeConfig does). Never throws. -> [{ file, changed, backup } | { file, error }]
 */
async function refreshClaudeEntries({ enabled, files, entry, name = 'jdcad', now = new Date() }) {
  const out = [];
  if (!enabled) return out;
  for (const file of files || []) {
    try {
      const cfg = JSON.parse(stripBOM(await fsp.readFile(file, 'utf8')));
      const cur = cfg && cfg.mcpServers && typeof cfg.mcpServers === 'object' ? cfg.mcpServers[name] : null;
      if (!cur || typeof cur !== 'object') continue; // he never added it here
      if (JSON.stringify(cur) === JSON.stringify(entry)) continue; // already current
      out.push(await addToClaudeConfig(file, entry, { name, now }));
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      out.push({ file, error: String((err && err.message) || err) });
    }
  }
  return out;
}

/** Copies the bridge script out of app.asar to a plain folder (Claude Desktop runs it); skipped when unchanged. */
async function installBridgeScript(from, to) {
  const src = await fsp.readFile(from);
  let same = false;
  try {
    const cur = await fsp.readFile(to);
    same = cur.equals(src);
  } catch {
    same = false;
  }
  if (!same) await writeAtomic(to, src);
  return { path: to, updated: !same };
}

module.exports = { createAutomationServer, claudeConfigCandidates, bridgeEntry, toolsOfferOf, addToClaudeConfig, refreshClaudeEntries, hasEntry, installBridgeScript, writeAtomic, MAX_BODY };
