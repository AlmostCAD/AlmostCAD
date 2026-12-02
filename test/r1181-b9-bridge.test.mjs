// 0.118.1 B9 (63): a long AI call (a render GIF, a G-code export under load) answered nothing until done and ran past
// the client's 300 s timeout. The MCP bridge now sends progress notifications while a call runs, to a client that
// asked for them (a progressToken): each a higher count, "<tool> still working (N s)". A client that resets its
// timeout on progress keeps waiting. Through the built bridge (dist/mcp/jdcad-mcp.cjs) and the SDK's own client.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const auto = require('../electron/automation.cjs');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BRIDGE = path.join(ROOT, 'dist', 'mcp', 'jdcad-mcp.cjs');
process.env.JDCAD_BRIDGE_NO_MAIN = '1'; // the bridge's module without its stdio server
const { progressBeat } = await import('../src/automation/bridge.js');

test('progressBeat: a count that rises, nothing without a token or a channel, stopped when the call ends', async () => {
  const sent = [];
  const extra = { sendNotification: async (n) => { sent.push(n); } };
  const b = progressBeat('tok-1', extra, 'render_to_file', 40);
  await new Promise((r) => setTimeout(r, 150));
  b.stop();
  const n = sent.length;
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(n >= 2, `beats while it ran (${n})`);
  assert.equal(sent.length, n, 'none after stop');
  assert.ok(sent.every((x, i) => x.method === 'notifications/progress' && x.params.progressToken === 'tok-1' && x.params.progress === i + 1), JSON.stringify(sent));
  assert.match(sent[0].params.message, /^render_to_file still working \(\d+ s\)$/);
  assert.doesNotThrow(() => progressBeat(undefined, extra, 'x', 10).stop(), 'no token: nothing to send');
  assert.doesNotThrow(() => progressBeat('t', {}, 'x', 10).stop(), 'no channel: nothing to send');
});

test('the bridge sends progress to an MCP client during a long call, and the client waits past its own timeout', { skip: !fs.existsSync(BRIDGE) && 'run node build.mjs first' }, async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b9b-'));
  const file = path.join(dir, 'automation.json');
  const srv = auto.createAutomationServer({
    file, version: '1.2.3', isReady: () => true,
    // a slow export: 1.5 s
    call: async (method) => { await new Promise((r) => setTimeout(r, 1500)); return { ok: true, result: { method, written: 'x.nc' } }; },
  });
  await srv.start();
  const client = new Client({ name: 'test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [BRIDGE], env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'JDCAD_BRIDGE_NO_MAIN')), JDCAD_AUTOMATION_FILE: file, JDCAD_PROGRESS_MS: '300' }, stderr: 'pipe' });
  await client.connect(transport);
  try {
    const seen = [];
    // the client's own timeout is 800 ms: only the progress (resetTimeoutOnProgress) keeps it waiting the 1.5 s
    const r = await client.callTool({ name: 'export', arguments: { format: 'step', path: '/tmp/x.step' } }, undefined, { timeout: 800, resetTimeoutOnProgress: true, onprogress: (p) => seen.push(p) });
    assert.equal(r.isError, undefined, JSON.stringify(r));
    assert.equal(JSON.parse(r.content[0].text).written, 'x.nc');
    assert.ok(seen.length >= 3, `progress while it ran (${seen.length})`);
    assert.ok(seen.every((p, i) => p.progress === i + 1 && /^export still working \(\d+ s\)$/.test(p.message)), JSON.stringify(seen));
  } finally {
    await client.close();
    srv.remove();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
