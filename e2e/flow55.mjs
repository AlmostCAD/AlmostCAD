// A sheet is one takeoff (round 9): a made-up set whose plan sheet M-101 holds two views of one floor (Area A and Area B,
// tools/jdtakeoff-fixtures.py through tools/jdtakeoff-sets.py) is read in the browser with the stand-in host
// (e2e/fixtures/jdtakeoff-host.js), then sent on:
//   - To AlmostCAD sends ONE takeoff for the sheet, no question asked (one sheet), named after the sheet
//   - it holds both views' duct runs, numbered on (no name twice) and the whole sheet under it (no view box)
//   - no console errors
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const sets = fs.mkdtempSync(path.join(os.tmpdir(), 'flow55-'));
execFileSync('python3', [path.join(ROOT, 'tools/jdtakeoff-sets.py'), sets], { stdio: 'ignore' });
const FIX = { 'Two Views.pdf': path.join(sets, 'two-views.pdf') };
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ctx = await browser.newContext({ viewport: { width: 1500, height: 860 }, colorScheme: 'dark', deviceScaleFactor: 1 });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.route('**/__fixture/**', (route) => {
  const f = FIX[decodeURIComponent(route.request().url().split('/__fixture/')[1])];
  return f ? route.fulfill({ status: 200, body: fs.readFileSync(f), contentType: 'application/octet-stream' }) : route.fulfill({ status: 404, body: 'no' });
});
await page.addInitScript({ path: path.join(ROOT, 'e2e/fixtures/jdtakeoff-host.js') });
await page.addInitScript(() => { window.__mock.recent = [{ path: 'C:\\Jobs\\Two Views.pdf', name: 'Two Views.pdf', time: 1 }]; });
await page.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
await page.click('.jp-recent-item');
await page.waitForFunction(() => window.jdtakeoff.model, null, { timeout: 120000 });
await page.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 120000 });
await sleep(500);

const views = await page.evaluate(() => window.jdtakeoff.result.plans.map((p) => ({ sheet: p.sheet, title: p.view.title, page: p.page })));
check(views.length === 2 && views.every((v) => v.sheet === 'M-101'), `the sheet's two plan views are read (${JSON.stringify(views)})`);

// ── To AlmostCAD: one takeoff for the sheet ──
const sent = await page.evaluate(async () => {
  window.__mock.lastTakeoff = null;
  window.jdtakeoff.run('to-jdcad');
  for (let i = 0; i < 100 && !window.__mock.lastTakeoff && !document.querySelector('.jp-dlg'); i++) await new Promise((r) => setTimeout(r, 100));
  return { asked: !!document.querySelector('.jp-dlg'), t: window.__mock.lastTakeoff };
});
check(!sent.asked && !!sent.t, 'one sheet: sent with no question asked');
const j = sent.t?.json;
check(/M-101/.test(sent.t?.name || '') && !/AREA A$|AREA B$/.test(sent.t?.name || ''), `named after the sheet, not one view (${sent.t?.name})`);
const ids = (j?.runs || []).map((r) => r.id);
check(ids.length > 0 && new Set(ids).size === ids.length, `both views' duct runs in it, no name twice (${ids.join(' ')})`);
const xs = (j?.runs || []).flatMap((r) => r.pts.map((p) => p[1]));
check(xs.length && Math.max(...xs) - Math.min(...xs) > 40, `the runs of both views, each where it is drawn (spread ${xs.length ? Math.round(Math.max(...xs) - Math.min(...xs)) : 0} ft across the sheet)`);
check(j?.sheet && j.sheet.view_pt === undefined && j.sheet.pt_per_ft > 0, 'the whole sheet under it (no view box)');
if (logs.length) console.log(logs.join('\n'));
check(!logs.length, 'no console errors');
await ctx.close();
await browser.close();
server.kill();
fs.rmSync(sets, { recursive: true, force: true });
console.log(failed ? `FAILED ${failed}` : 'flow55 ok');
process.exit(failed ? 1 : 0);
