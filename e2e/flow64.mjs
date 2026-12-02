// AlmostTakeoff reads a DXF drawing (#89), in the browser with the stand-in host (e2e/fixtures/jdtakeoff-host.js): the
// made-up sample set written as a DXF (test/fixtures/jdtakeoff/sample-set.dxf: three layouts, M-101's plan in model
// space through a viewport at 1/8" = 1'-0"):
//   - opened like a PDF set: "Plotting the DXF drawing's sheets…", then the same sheets, dots and counts as the PDF
//   - the left panel says it is a DXF; the sheet is drawn (the plotted PDF) and a device picked on it is outlined
//   - To AlmostCAD: the takeoff names the plotted sheet, "Sample Set (from DXF).pdf", and hands its bytes over
//   - a file of another kind dropped is refused with the kinds it reads; no console errors
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIX = {
  'Sample Set.dxf': path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.dxf'),
  'Sample Set.pdf': path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'),
};
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.join(ROOT, 'scratch/shots'), { recursive: true });

const ctx = await browser.newContext({ viewport: { width: 1500, height: 860 }, colorScheme: 'dark', deviceScaleFactor: 1 });
const page = await ctx.newPage();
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
await page.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
const idle = () => page.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 120000 });
const shot = (name) => page.screenshot({ path: path.join(ROOT, `scratch/shots/flow64-${name}.png`) });

try {
  // ── opened like a set ──
  await page.evaluate(() => { window.__mock.nextSet = 'C:\\Jobs\\Sample Set.dxf'; window.__busyWords = []; new MutationObserver(() => { const b = document.querySelector('.jp-busy'); if (b) window.__busyWords.push(b.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true }); });
  await page.keyboard.press('Control+o');
  await page.waitForFunction(() => window.jdtakeoff.model, null, { timeout: 120000 });
  await idle();
  await sleep(600);
  const s = await page.evaluate(() => ({
    sheets: [...document.querySelectorAll('.tk-sheet')].map((r) => [r.querySelector('.tk-sno').textContent, r.querySelector('.jd-dot').className, r.querySelector('.tk-warn').textContent]),
    counts: [...document.querySelectorAll('.tk-count')].map((r) => r.textContent),
    left: document.querySelector('.tk-left, .jp-left')?.textContent || '',
    title: window.__mock.title, busy: [...new Set(window.__busyWords)],
    plotted: !!window.jdtakeoff.sheetPdf && window.jdtakeoff.sheetPdf.name,
  }));
  check(s.busy.some((t) => /Plotting the DXF drawing's sheets/.test(t)), `the box says it plots the drawing first (${s.busy.slice(0, 3).join(' | ')})`);
  check(JSON.stringify(s.sheets) === '[["M-001","jd-dot on",""],["M-101","jd-dot warn","1"],["M-601","jd-dot on",""]]', `the same sheets as the PDF set, dots and checks (${JSON.stringify(s.sheets)})`);
  check(s.counts.includes('Diffusers / grilles3 types') && s.counts.includes('VAV boxes2') && s.counts.includes('Duct runs8 · 1 to check') && s.counts.includes('Air devices5'), `the same finds as the PDF set (${s.counts.join(' | ')})`);
  check(/Sample Set \(DXF\) · 3 sheets/.test(s.left), `the left panel says it is a DXF (${s.left.slice(0, 80)})`);
  check(s.title === 'Sample Set.dxf', `the tab is named after the drawing (${s.title})`);
  check(s.plotted === 'Sample Set (from DXF).pdf', `its sheets plotted as a PDF, kept for TAKEOFF (${s.plotted})`);

  // ── the sheet drawn, a device picked on it ──
  await page.click('.tk-sheet[data-n="2"]');
  await sleep(1500);
  const drawn = await page.evaluate(() => {
    const c = [...document.querySelectorAll('.tk-stage canvas, .jp-sn canvas, canvas')].find((x) => x.width > 200 && x.height > 200);
    if (!c) return null;
    const g = c.getContext('2d');
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i] < 128 && d[i + 1] < 128 && d[i + 2] < 128 && d[i + 3] > 0) dark++;
    return { w: c.width, h: c.height, dark };
  });
  check(drawn && drawn.dark > 200, `the sheet is drawn from the plotted PDF (${JSON.stringify(drawn)})`);
  const box = await page.evaluate(() => window.jdtakeoff.model.listOf.get('devices').rows.find((r) => r.label === 'B-1')?.box);
  if (box) {
    const at = await page.evaluate((b) => { const v = window.jdtakeoff.view; const r = v.stage.getBoundingClientRect(); const [x, y] = v.pagePx((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); return { x: r.left + v.tx + v.z * x, y: r.top + v.ty + v.z * y }; }, box);
    await page.mouse.click(at.x, at.y);
    await sleep(500);
  }
  check(await page.evaluate(() => window.jdtakeoff.rowId === 'p0:t:2' && document.querySelectorAll('.tk-ui rect.jp-sn-box.num').length === 1), 'a click on the sheet picks the device there, outlined');
  await shot('sheet');

  // ── To AlmostCAD: the plotted sheet goes along ──
  await page.evaluate(() => { window.jdtakeoff.run('to-jdcad'); });
  await page.waitForFunction(() => window.__mock.lastTakeoff, null, { timeout: 10000 });
  await idle();
  const t = await page.evaluate(() => { const x = window.__mock.lastTakeoff; return { name: x.name, setPath: x.setPath, file: x.json.sheet?.file, page: x.json.sheet?.page, pdf: x.sheetPdf?.name, bytes: x.sheetPdf?.bytes ? Object.keys(x.sheetPdf.bytes).length : 0, head: x.sheetPdf?.bytes ? String.fromCharCode(...[0, 1, 2, 3, 4].map((k) => x.sheetPdf.bytes[k])) : '' }; });
  check(t.name === 'Sample Set M-101 HVAC - FLOOR PLAN' && t.setPath === 'C:\\Jobs\\Sample Set.dxf', `named after the drawing and the plan view (${t.name})`);
  check(t.file === 'Sample Set (from DXF).pdf' && t.page === 2, `the takeoff lies on the plotted sheet, its page (${t.file}, ${t.page})`);
  check(t.pdf === 'Sample Set (from DXF).pdf' && t.bytes > 1000 && t.head === '%PDF-', `the plotted PDF handed over to be written beside the takeoff (${t.pdf}, ${t.bytes} bytes)`);

  // ── a file it does not read ──
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['x'], 'notes.txt', { type: 'text/plain' }));
    document.querySelector('.jdtakeoff').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await sleep(400);
  check(await page.evaluate(() => [...document.querySelectorAll('.jp-toast')].some((x) => /notes\.txt is not a drawing set \(PDF, DXF, DWG\) or a building model \(IFC, Revit\)/.test(x.textContent))), 'a text file dropped: refused, with the kinds it reads');
} catch (err) {
  check(false, `flow64 crashed: ${err.message}`);
}
if (logs.length) console.log(logs.join('\n'));
check(!logs.length, 'no console errors');
await ctx.close();
await browser.close();
server.kill();
if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; } else console.log('flow64 ok');
