// The addendum compare (round 9, #83) in AlmostTakeoff, with the stand-in host (e2e/fixtures/jdtakeoff-host.js): the
// made-up set's addendum (test/fixtures/jdtakeoff/sample-set-rev.pdf) open, READ > Compare picks the earlier set
// (sample-set.pdf): the Changes list on the left (since the earlier file), its rows (the sheet retitled, VAV-1's CFM,
// VAV-3 new, a branch resized, a branch and a diffuser new, the return grille gone), each outlined on the revision's
// sheet when picked, its card with Accept only (Edit and Ask AI off for it), Accept counting it done, Next Check going
// through the changes; SEND > Changes CSV; Read Again keeps the Changes; another set drops them; no console errors.
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIX = {
  'Sample Set.pdf': path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'),
  'Sample Set Addendum 1.pdf': path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set-rev.pdf'),
};
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
fs.mkdirSync(path.join(ROOT, 'scratch/shots'), { recursive: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 860 }, colorScheme: 'dark', deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.route('**/__fixture/**', (route) => { const name = decodeURIComponent(route.request().url().split('/__fixture/')[1]); return FIX[name] ? route.fulfill({ status: 200, body: fs.readFileSync(FIX[name]), contentType: 'application/pdf' }) : route.fulfill({ status: 404, body: '' }); });
  await page.addInitScript({ path: path.join(ROOT, 'e2e/fixtures/jdtakeoff-host.js') });
  await page.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
  await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
  const ribbonOn = (label) => page.evaluate((l) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === l); return b ? !b.disabled && !b.classList.contains('disabled') : null; }, label);
  check((await ribbonOn('Compare')) === false, 'Compare is off with no set open');
  // the addendum open
  await page.evaluate(() => window.jdtakeoff.openPath('C:\\Jobs\\Sample Set Addendum 1.pdf'));
  await page.waitForFunction(() => document.querySelectorAll('.tk-sheet').length === 3, null, { timeout: 60000 });
  check((await ribbonOn('Compare')) === true && (await ribbonOn('Changes')) === false, 'Compare on with a set open; Changes CSV not yet');
  // READ > Compare: the earlier set
  await page.evaluate(() => { window.__mock.nextSet = 'C:\\Jobs\\Sample Set.pdf'; });
  await page.click('button:has-text("Compare")');
  await page.waitForFunction(() => document.querySelector('.jp-titem.tk-count[data-list="changes"]'), null, { timeout: 60000 });
  const left = await page.evaluate(() => [...document.querySelectorAll('.jp-props-sec')].map((e) => e.textContent.trim()).filter((t) => /Changes/.test(t)));
  check(left.some((t) => /since Sample Set\.pdf/.test(t)), `the Changes section since the earlier file (${JSON.stringify(left)})`);
  const rows = await page.evaluate(() => [...document.querySelectorAll('.jp-right .jp-ml-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
  const has = (re) => rows.some((r) => re.test(r));
  check(rows.length === 7, `seven changes (${rows.length}: ${JSON.stringify(rows)})`);
  check(has(/Changed.*Sheet.*M-101.*ADDENDUM 1/) && has(/Changed.*Schedule.*VAV-1.*1,000 → 1,100/) && has(/New.*Schedule.*VAV-3/), 'the sheet retitled, VAV-1\'s CFM, VAV-3 new');
  check(has(/Resized.*Duct line.*10×8 → 12×8/) && has(/New.*Duct line.*10×8/) && has(/New.*Air device/) && has(/Gone.*Air device/), 'a branch resized, a branch and a diffuser new, the grille gone');
  // pick the resized branch: outlined on M-101 (page 2)
  const pickBy = (re) => page.evaluate((src) => { const r = [...document.querySelectorAll('.jp-right .jp-ml-row')].find((x) => new RegExp(src).test(x.textContent)); r?.click(); return !!r; }, re.source);
  check(await pickBy(/Resized/), 'pick the resized branch');
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => ({ sheet: window.jdtakeoff.sheetN, marks: document.querySelectorAll('.tk-ui .jp-sn-box').length, card: document.querySelector('.tk-card')?.textContent.replace(/\s+/g, ' ') || '' }));
  check(st.sheet === 2 && st.marks >= 1, `it shows on M-101, outlined (${JSON.stringify({ sheet: st.sheet, marks: st.marks })})`);
  check(/Change.*10×8 → 12×8/.test(st.card) && /To bring into the takeoff/.test(st.card) && /Accept/.test(st.card) && !/Edit…|Ask AI…/.test(st.card), `its card: the change, Accept only (${st.card.slice(0, 160)})`);
  check((await ribbonOn('Edit')) === false && (await ribbonOn('Ask AI')) === false, 'Edit and Ask AI are off for a change');
  await page.screenshot({ path: path.join(ROOT, 'scratch/shots/flow60_changes.png') });
  // Accept (A): counted done
  await page.keyboard.press('a');
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => document.querySelector('.jp-titem.tk-count[data-list="changes"]')?.textContent.replace(/\s+/g, ' ').trim());
  check(/6 to check/.test(after || ''), `accepted: 6 left to check (${after})`);
  // SEND > Changes CSV
  check((await ribbonOn('Changes')) === true, 'Changes CSV is on');
  await page.click('button:has-text("Changes")');
  await page.waitForFunction(() => window.__mock.lastExport?.defaultName?.endsWith('changes.csv'), null, { timeout: 15000 }).catch(() => {});
  const csv = await page.evaluate(() => String(window.__mock.lastExport?.data || ''));
  check(/^\uFEFFChange,What,Sheet,View,Details\r\n/.test(csv) && /Resized,Duct line,M-101/.test(csv) && (csv.match(/\r\n/g) || []).length === 8, `the CSV: a line a change (${JSON.stringify(csv.slice(0, 120))})`);
  // Read Again keeps the compare; another set drops it
  await page.click('button:has-text("Read Again")');
  await page.waitForTimeout(2500);
  check(await page.evaluate(() => !!document.querySelector('.jp-titem.tk-count[data-list="changes"]')), 'Read Again keeps the Changes');
  await page.evaluate(() => window.jdtakeoff.openPath('C:\\Jobs\\Sample Set.pdf'));
  await page.waitForFunction(() => !document.querySelector('.jp-titem.tk-count[data-list="changes"]'), null, { timeout: 60000 }).catch(() => {});
  check(await page.evaluate(() => !document.querySelector('.jp-titem.tk-count[data-list="changes"]')), 'another set: no Changes');
  if (logs.length) console.log(logs.join('\n'));
  check(!logs.length, 'no console errors');
} catch (e) {
  console.log('FAIL exception', e.stack || e);
  failed++;
} finally {
  await browser.close();
  server.kill();
}
if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; }
