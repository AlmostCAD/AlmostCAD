// (0.63.1: a sheet whose scale is only in the title block) AlmostTakeoff with the stand-in desktop host, as a user:
//   - the made-up set with M-101's scale only in its title block (test/fixtures/jdtakeoff/sample-set-tbscale.pdf) opens
//     with M-101 read as a plan: its sheet row, its devices and runs as the set itself has them, and the message after
//     reading says it was read at the title block's scale
//   - SEND > AlmostCAD is lit and sends the plan to AlmostCAD TAKEOFF
//   - a set with no plan read at all (the schedules sheet alone... the legend sheet set): the button stays grey and its
//     tooltip says why
//   - no console errors
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIX = { 'Work Set.pdf': fs.readFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set-tbscale.pdf')), 'Glyph Set.pdf': fs.readFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/glyph-set.pdf')) };
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 860 }, colorScheme: 'dark', deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.route('**/__fixture/**', (route) => { const f = FIX[decodeURIComponent(route.request().url().split('/__fixture/')[1])]; return f ? route.fulfill({ status: 200, body: f, contentType: 'application/pdf' }) : route.fulfill({ status: 404, body: 'no' }); });
  await page.addInitScript({ path: path.join(ROOT, 'e2e/fixtures/jdtakeoff-host.js') });
  await page.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
  await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
  await page.evaluate(() => { window.__toasts = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) for (const t of [n, ...n.querySelectorAll('.jp-toast')]) if (t.classList?.contains('jp-toast')) window.__toasts.push(t.textContent); }).observe(document.body, { childList: true, subtree: true }); });
  const idle = () => page.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 120000 });
  // ── the set with its plan's scale only in the title block ──
  await page.evaluate(() => { window.__mock.nextSet = 'C:\\Jobs\\Work Set.pdf'; });
  await page.keyboard.press('Control+o');
  await page.waitForFunction(() => window.jdtakeoff.model && window.jdtakeoff.set?.name === 'Work Set.pdf', null, { timeout: 120000 });
  await idle();
  await sleep(500);
  const s = await page.evaluate(() => ({
    sheets: [...document.querySelectorAll('.tk-sheet')].map((r) => [r.querySelector('.tk-sno').textContent, r.querySelector('.jd-dot').className]),
    counts: [...document.querySelectorAll('.tk-count')].map((r) => r.textContent),
    toast: window.__toasts.find((t) => /^Read 3 sheets/.test(t)) || '',
    lit: !document.querySelector('[data-cmd="to-jdcad"]')?.disabled && !document.querySelector('[data-cmd="to-jdcad"]')?.classList.contains('disabled'),
  }));
  check(JSON.stringify(s.sheets) === '[["M-001","jd-dot on"],["M-101","jd-dot warn"],["M-601","jd-dot on"]]', `M-101 read as a plan (${JSON.stringify(s.sheets)})`);
  check(s.counts.includes('Air devices5') && s.counts.includes('Duct runs8 · 1 to check'), `its devices and runs as the set itself has them (${s.counts.join(' | ')})`);
  check(/1 plan view/.test(s.toast), `the message counts the plan view (${s.toast.slice(0, 160)})`);
  await page.screenshot({ path: path.join(ROOT, 'scratch/shots/flow70-tbscale.png') });
  // ── SEND > AlmostCAD ──
  const btn = await page.evaluate(() => { const b = [...document.querySelectorAll('button, .jp-rb-btn, [data-cmd]')].find((x) => x.dataset?.cmd === 'to-jdcad' || /^AlmostCAD$/.test(x.textContent.trim())); return b ? { disabled: !!b.disabled || b.classList.contains('disabled') || b.getAttribute('aria-disabled') === 'true', text: b.textContent.trim() } : null; });
  check(btn && !btn.disabled, `SEND > AlmostCAD is lit (${JSON.stringify(btn)})`);
  await page.evaluate(() => window.jdtakeoff.run('to-jdcad'));
  await page.waitForFunction(() => window.__mock.lastTakeoff, null, { timeout: 15000 }).catch(() => {});
  await idle();
  const t = await page.evaluate(() => { const x = window.__mock.lastTakeoff; return x ? { name: x.name, runs: x.json?.runs?.length, page: x.json?.sheet?.page } : null; });
  check(t && t.name === 'Work Set M-101 NEW MECHANICAL PLAN' && t.runs >= 3 && t.page === 2, `sent to AlmostCAD TAKEOFF, named after its sheet (${JSON.stringify(t)})`);
  // ── a set with no plan: the button grey, its tooltip saying why ──
  await page.evaluate(() => { window.__mock.nextSet = 'C:\\Jobs\\Glyph Set.pdf'; });
  await page.keyboard.press('Control+o');
  await page.waitForFunction(() => window.jdtakeoff.set?.name === 'Glyph Set.pdf', null, { timeout: 120000 });
  await idle();
  const why = await page.evaluate(() => { const c = window.jdtakeoff.paletteCommands().find((x) => x.id === 'to-jdcad'); return c ? { enabled: c.enabled, why: c.reason } : null; });
  check(why && why.enabled === false, `with no plan read the button is grey (${JSON.stringify(why)})`);
  check(/^The set has no plan view read: a plan needs its scale read, under the drawing or in the title block - or mark it with Read a Duct Plan$/.test(why?.why || ''), `and says why (${why?.why})`);
  if (logs.length) console.log(logs.join('\n'));
  check(!logs.length, 'no console errors');
} catch (e) {
  check(false, `flow70 crashed: ${e.stack || e.message}`);
}
await browser.close();
server.kill();
if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; } else console.log('flow70 ok');
