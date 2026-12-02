// AlmostTakeoff's export layouts (0.35.0), in the browser with the stand-in host (e2e/fixtures/jdtakeoff-host.js):
//   - Export Layouts: New Layout (the editor: lines at the top with a fill-in, a section switched off, one renamed,
//     a column switched off and one moved, the preview following), saved to the library (a card)
//   - Export CSV: the layout chosen, its fill-in asked (Job Name starts as the set's name), the file named by the
//     layout and written in it; the standard CSV still there; no console errors
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIX = { 'Sample Set.pdf': path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf') };
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.join(ROOT, 'scratch/shots'), { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, colorScheme: process.env.E2E_THEME === 'light' ? 'light' : 'dark', deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.setDefaultTimeout(20000);
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.route('**/__fixture/**', (route) => {
  const name = decodeURIComponent(route.request().url().split('/__fixture/')[1]);
  const f = FIX[name];
  if (!f) return route.fulfill({ status: 404, body: 'no' });
  return route.fulfill({ status: 200, body: fs.readFileSync(f), contentType: 'application/octet-stream' });
});
await page.addInitScript({ path: path.join(ROOT, 'e2e/fixtures/jdtakeoff-host.js') });
await page.addInitScript(() => { window.__mock.recent = [{ path: 'C:\\Jobs\\Sample Set.pdf', name: 'Sample Set.pdf', time: 1 }]; });
const shot = (name) => page.screenshot({ path: path.join(ROOT, `scratch/shots/flow48-${name}${process.env.E2E_SHOT_TAG || ''}.png`) });
const dlg = '.jp-shade:last-of-type .jp-dlg';
try {
  await page.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
  await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
  const idle = () => page.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 120000 });
  await page.click('.jp-recent-item');
  await page.waitForFunction(() => window.jdtakeoff.model, null, { timeout: 120000 });
  await idle();
  await sleep(500);

  // ── Export Layouts: a new layout ──
  check(await page.evaluate(() => !!window.jdtakeoff.commands['csv-layouts']), 'SEND has Export Layouts');
  await page.evaluate(() => { window.jdtakeoff.commands['csv-layouts'].run(); });
  await page.waitForSelector(`${dlg} .jp-tplgrid`);
  check((await page.locator(`${dlg} .jp-tplgrid`).innerText()).includes('No layouts of your own yet'), 'the library starts empty and says how to make one');
  await page.click(`${dlg} button:text-is("New Layout…")`);
  await page.waitForSelector('.tk-lay');
  await page.fill('.tk-lay .jp-field:has(span:text-is("Name")) input', 'Estimate');
  await page.fill('.tk-lay .jp-field:has(span:text-is("Lines at the top")) textarea', '[Job Name] DUCT TAKEOFF\nEstimator: [Estimator]');
  await page.press('.tk-lay .jp-field:has(span:text-is("Lines at the top")) textarea', 'Tab');
  await page.fill('.tk-lay .jp-field:has(span:text-is("File name")) input', '[Job Name] estimate');
  await page.press('.tk-lay .jp-field:has(span:text-is("File name")) input', 'Tab');
  // the sheets list off; duct runs renamed, its Status column off, Size moved first
  const sec = (what) => page.locator('.tk-lay-sec', { has: page.locator(`.tk-lay-what:text-is("${what}")`) });
  await sec('Sheets in the set').locator('.tk-lay-head input[type=checkbox]').uncheck();
  await sec('Duct runs').locator('.tk-lay-title').fill('DUCTWORK');
  await sec('Duct runs').locator('.tk-lay-title').press('Tab');
  await sec('Duct runs').locator('.tk-lay-col', { has: page.locator('input[value="Status"]') }).locator('input[type=checkbox]').uncheck();
  for (let i = 0; i < 2; i++) await sec('Duct runs').locator('.tk-lay-col', { has: page.locator('input[value="Size"]') }).locator('button[title="Move the column up"]').click();
  await sleep(300);
  await shot('editor');
  const prev = await page.locator('.tk-lay-prev').innerText();
  check(prev.includes('SAMPLE SET DUCT TAKEOFF') || prev.includes('Sample Set DUCT TAKEOFF'), `the preview writes the top line with [Job Name] as the set (${prev.slice(0, 60)})`);
  check(prev.includes('DUCTWORK') && !prev.includes('SHEETS'), 'the preview follows: the renamed section there, the sheets gone');
  await page.click(`${dlg} .jp-btn.primary:text-is("Save Layout")`);
  await page.waitForSelector(`${dlg} .jp-tplcard`);
  await shot('library');
  check(await page.locator(`${dlg} .jp-tplcard`).count() === 1, 'the library shows the new layout');
  const saved = await page.evaluate(() => window.__mock.templates?.['Estimate.actemplate']);
  check(saved?.kind === 'takeoff' && saved.data.layout.sections.find((s) => s.key === 'runs').title === 'DUCTWORK', 'saved as a takeoff template with its layout');
  await page.click(`${dlg} .jp-btn.primary:text-is("Close")`);
  await sleep(200);

  // ── Export CSV with it ──
  await page.evaluate(() => { window.jdtakeoff.commands.csv.run(); });
  await page.waitForSelector(`${dlg} .jp-field:has(span:text-is("Layout")) select`);
  await page.selectOption(`${dlg} .jp-field:has(span:text-is("Layout")) select`, 'Estimate.actemplate');
  await page.waitForSelector(`${dlg} .jp-field:has(span:text-is("Job Name")) input`);
  check(await page.locator(`${dlg} .jp-field:has(span:text-is("Job Name")) input`).inputValue() === 'Sample Set', 'Job Name starts as the set\'s name');
  await page.fill(`${dlg} .jp-field:has(span:text-is("Job Name")) input`, 'JOB 2075');
  await page.fill(`${dlg} .jp-field:has(span:text-is("Estimator")) input`, 'JD');
  await shot('export');
  await page.click(`${dlg} .jp-btn.primary:text-is("Export")`);
  await page.waitForFunction(() => !!window.__mock.lastExport, null, { timeout: 20000 });
  const ex = await page.evaluate(() => window.__mock.lastExport);
  check(ex.defaultName === 'JOB 2075 estimate.csv', `the file is named by the layout (${ex.defaultName})`);
  const lines = ex.data.replace(/^\ufeff/, '').split('\r\n');
  check(lines[0] === 'JOB 2075 DUCT TAKEOFF' && lines[1] === 'Estimator: JD', 'the top lines, filled in');
  const at = lines.indexOf('DUCTWORK');
  check(at > 0 && /^Size,Run,System,Length \(ft\),From,To$/.test(lines[at + 1]), `the duct runs: renamed, Size first, no Status (${lines[at + 1]})`);
  check(!lines.includes('SHEETS'), 'no sheets list');
  check(await page.evaluate(() => window.__mock.prefs.csvLayout === 'Estimate.actemplate'), 'the layout is remembered for the next export');

  // ── the standard CSV is still there ──
  await page.evaluate(() => { window.__mock.lastExport = null; window.jdtakeoff.commands.csv.run(); });
  await page.waitForSelector(`${dlg} .jp-field:has(span:text-is("Layout")) select`);
  await page.selectOption(`${dlg} .jp-field:has(span:text-is("Layout")) select`, '');
  await page.click(`${dlg} .jp-btn.primary:text-is("Export")`);
  await page.waitForFunction(() => !!window.__mock.lastExport, null, { timeout: 20000 });
  const st = await page.evaluate(() => window.__mock.lastExport);
  check(st.defaultName === 'Sample Set takeoff.csv' && st.data.includes('AlmostTakeoff ') && st.data.includes('SHEETS'), 'Standard writes the standard CSV');

  const errs = logs.filter((l) => /pageerror|\[error\]/.test(l));
  check(!errs.length, `no console errors (${errs.join(' | ').slice(0, 300)})`);
} catch (e) {
  console.log('FAIL exception', e);
  failed++;
  await shot('error').catch(() => {});
} finally {
  await browser.close();
  server.kill();
  if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; }
}
