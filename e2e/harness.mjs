// Shared Playwright harness: serves dist/, opens JDCAD in headless Chromium (SwiftShader WebGL).
import { createRequire } from 'node:module';
import { FIXTURE } from '../test/helpers/hanger-tables.mjs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import net from 'node:net';
const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');

// E2E_THEME / E2E_W / E2E_H / E2E_SHOT_TAG: the same flow in the light theme or a small window, for a UI check's pictures
const ENV_W = Number(process.env.E2E_W) || 1600, ENV_H = Number(process.env.E2E_H) || 960;
/** A port in 8475..8874 nobody listens on now (tried by listening on it), else null. */
async function freePort() {
  for (let i = 0; i < 40; i++) {
    const p = 8475 + Math.floor(Math.random() * 400);
    const ok = await new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.listen(p, '127.0.0.1', () => s.close(() => r(true))); });
    if (ok) return p;
  }
  return null;
}

/**
 * Starts this checkout's dist/ server and waits until IT says it listens: a port someone else holds (another checkout's
 * server) makes it stop, and the flow fails loudly here instead of testing that other server's build.
 */
async function startServer(port) {
  const server = spawn(process.execPath, [path.resolve('tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  const ready = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 15000);
    const look = (d) => { out += d; if (/AlmostCAD dist: http/.test(out)) { clearTimeout(t); resolve(true); } };
    server.stdout.on('data', look);
    server.stderr.on('data', (d) => { out += d; });
    server.once('exit', () => { clearTimeout(t); resolve(false); });
  });
  if (!ready) { server.kill(); throw new Error(`e2e harness: this checkout's server did not start on port ${port}: ${out.trim() || 'no output'}`); }
  server.stdout.removeAllListeners('data');
  server.stdout.resume();
  server.stderr.resume();
  return server;
}

export async function launch({ port, width = ENV_W, height = ENV_H, theme = process.env.E2E_THEME || 'dark', hangerTables = true } = {}) {
  let server = null;
  // a port asked for is used or the flow fails; one picked here is picked again if another run took it meanwhile
  for (let tries = port ? 1 : 3; !server && tries > 0; tries--) {
    const p = port ?? await freePort();
    if (!p) throw new Error('e2e harness: no free port in 8475..8874');
    try { server = await startServer(p); port = p; } catch (e) { if (tries === 1) throw e; }
  }
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: theme === 'light' ? 'light' : 'dark', deviceScaleFactor: 1 });
  // the hanger tools need the shop's own tables, and the program carries none: a flow gets the made-up ones (test/helpers/hanger-tables.mjs)
  // in the page's storage, as if they were entered once. `hangerTables: false` starts a shop with none.
  if (hangerTables) await ctx.addInitScript(([k, v]) => { try { if (localStorage.getItem(k) === null) localStorage.setItem(k, v); } catch { /* storage blocked */ } }, ['jdcad.shopTable.hanger-tables.json', JSON.stringify(JSON.stringify(FIXTURE))]);
  const page = await ctx.newPage();
  const logs = [];
  // the software GL (SwiftShader on a busy CI box) warns "GPU stall due to ReadPixels" whenever a picture is read back:
  // not the app's own warning, so it never reaches a flow's "no console errors" check
  const glNoise = /GPU stall due to ReadPixels|GL_CLOSE_PATH_NV|swiftshader/i;
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !glNoise.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
  await page.goto(`http://127.0.0.1:${port}/index.html`);
  await page.waitForFunction(() => window.jdcad && !document.getElementById('app').classList.contains('booting'), null, { timeout: 60000 });
  await page.waitForTimeout(500);
  let failed = 0;
  const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
  return {
    page, logs, browser,
    /** Assertion: prints PASS / FAIL; any FAIL makes the flow exit with code 1. */
    check,
    near: (a, b, tol, msg) => check(Number.isFinite(a) && Math.abs(a - b) <= tol, `${msg} (${a} vs ${b})`),
    async close() {
      await browser.close(); server.kill();
      if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; }
    },
    // a picture waits for the software GL to catch up (seen: 36-51 s after a heavy preview on a busy container), not 30 s
    async shot(name) { await page.screenshot({ path: `scratch/shots/${name}${process.env.E2E_SHOT_TAG || ''}.png`, timeout: 120000 }); },
  };
}
