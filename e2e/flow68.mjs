// AlmostTakeoff reads a DWG drawing itself (0.61.0), as a user would open one:
//   - with the stand-in desktop host (e2e/fixtures/jdtakeoff-host.js: no ODA File Converter, so the DWG comes over as
//     itself): Ctrl+O on the made-up sample set as a DWG (test/fixtures/jdtakeoff/sample-set.dwg) - "Reading the DWG
//     drawing…", "Plotting the DWG drawing's sheets…", then the same sheets, dots and counts as its DXF (flow64); the left
//     panel and the toast say AlmostTakeoff's own DWG reader read it, in which format; the sheet is drawn and a device
//     picked on it is outlined; To AlmostCAD hands over "Sample Set (from DWG).pdf"
//   - a DWG the reader cannot read (the sample's bytes cut short): LibreDWG converts it and it is read, saying so; with
//     no LibreDWG either, both reasons are said
//   - in a plain browser (the web version, no host at all): a DWG dropped on the page is read the same; an R12 one is
//     refused with what it is and where it opens; no console errors
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const dwgBytes = fs.readFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.dwg'));
const broken = Buffer.from(dwgBytes); broken.fill(0, 0x80);
const FIX = {
  'Sample Set.dwg': dwgBytes,
  'Sample Set.dxf': fs.readFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.dxf')),
  'Broken.dwg': broken,
};
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.join(ROOT, 'scratch/shots'), { recursive: true });
const logs = [];
const watch = (page) => {
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
};
// what the busy line and the toasts said, as they came
const listen = () => {
  window.__busyWords = []; window.__toasts = [];
  new MutationObserver((ms) => {
    const b = document.querySelector('.jp-busy'); if (b) window.__busyWords.push(b.textContent);
    for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) for (const t of [n, ...n.querySelectorAll('.jp-toast')]) if (t.classList?.contains('jp-toast')) window.__toasts.push(t.textContent);
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
};
const state = (page) => page.evaluate(() => ({
  sheets: [...document.querySelectorAll('.tk-sheet')].map((r) => [r.querySelector('.tk-sno').textContent, r.querySelector('.jd-dot').className, r.querySelector('.tk-warn').textContent]),
  counts: [...document.querySelectorAll('.tk-count')].map((r) => r.textContent),
  left: document.querySelector('.tk-left, .jp-left')?.textContent || '',
  busy: [...new Set(window.__busyWords)], toasts: window.__toasts.slice(),
  plotted: !!window.jdtakeoff.sheetPdf && window.jdtakeoff.sheetPdf.name,
  by: window.jdtakeoff.set?.converted?.by || null,
}));
const SHEETS = '[["M-001","jd-dot on",""],["M-101","jd-dot warn","1"],["M-601","jd-dot on",""]]';
const sameFinds = (c) => c.includes('Diffusers / grilles3 types') && c.includes('VAV boxes2') && c.includes('Duct runs8 · 1 to check') && c.includes('Air devices5');

try {
  // ═════ with the stand-in desktop host ═════
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 860 }, colorScheme: 'dark', deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  watch(page);
  await page.route('**/__fixture/**', (route) => {
    const f = FIX[decodeURIComponent(route.request().url().split('/__fixture/')[1])];
    return f ? route.fulfill({ status: 200, body: f, contentType: 'application/octet-stream' }) : route.fulfill({ status: 404, body: 'no' });
  });
  await page.addInitScript({ path: path.join(ROOT, 'e2e/fixtures/jdtakeoff-host.js') });
  await page.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
  await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
  const idle = () => page.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 120000 });
  await page.evaluate(listen);

  // ── Ctrl+O on the DWG ──
  await page.evaluate(() => { window.__mock.nextSet = 'C:\\Jobs\\Sample Set.dwg'; });
  await page.keyboard.press('Control+o');
  await page.waitForFunction(() => window.jdtakeoff.model && window.jdtakeoff.set?.name === 'Sample Set.dwg', null, { timeout: 120000 });
  await idle();
  await sleep(600);
  const s = await state(page);
  check(s.busy.some((t) => /Reading the DWG drawing/.test(t)) && s.busy.some((t) => /Plotting the DWG drawing's sheets/.test(t)), `the box says it reads the DWG, then plots its sheets (${s.busy.slice(0, 4).join(' | ')})`);
  check(JSON.stringify(s.sheets) === SHEETS, `the same sheets as its DXF, dots and checks (${JSON.stringify(s.sheets)})`);
  check(sameFinds(s.counts), `the same finds as its DXF (${s.counts.join(' | ')})`);
  check(/Sample Set \(DWG, AutoCAD 2018 format, read by AlmostTakeoff\) · 3 sheets/.test(s.left), `the left panel says what read it (${s.left.slice(0, 100)})`);
  const said = s.toasts.find((t) => /Read 3 sheets/.test(t)) || '';
  check(/Read from DWG \(AutoCAD 2018 format\) by AlmostTakeoff's own DWG reader\./.test(said) && !/LibreDWG|ODA/.test(said), `the toast says it too, and asks for no converter (${said.slice(0, 200)})`);
  check(s.by === 'builtin' && s.plotted === 'Sample Set (from DWG).pdf', `its sheets plotted as a PDF, kept for TAKEOFF (${s.by}, ${s.plotted})`);
  check(!(await page.evaluate(() => window.__mock.calls.some((c) => c[0] === 'libredwg'))), 'no converter was asked for');

  // ── the sheet drawn, a device picked on it ──
  await page.click('.tk-sheet[data-n="2"]');
  await sleep(1500);
  const drawn = await page.evaluate(() => {
    const c = [...document.querySelectorAll('.tk-stage canvas, .jp-sn canvas, canvas')].find((x) => x.width > 200 && x.height > 200);
    if (!c) return null;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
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
  await page.screenshot({ path: path.join(ROOT, 'scratch/shots/flow68-sheet.png') });

  // ── To AlmostCAD: the plotted sheets go along ──
  await page.evaluate(() => { window.jdtakeoff.run('to-jdcad'); });
  await page.waitForFunction(() => window.__mock.lastTakeoff, null, { timeout: 10000 });
  await idle();
  const t = await page.evaluate(() => { const x = window.__mock.lastTakeoff; return { name: x.name, setPath: x.setPath, file: x.json.sheet?.file, page: x.json.sheet?.page, pdf: x.sheetPdf?.name, head: x.sheetPdf?.bytes ? String.fromCharCode(...[0, 1, 2, 3, 4].map((k) => x.sheetPdf.bytes[k])) : '' }; });
  check(t.name === 'Sample Set M-101 HVAC - FLOOR PLAN' && t.setPath === 'C:\\Jobs\\Sample Set.dwg', `named after the drawing and the plan view (${t.name})`);
  check(t.file === 'Sample Set (from DWG).pdf' && t.page === 2 && t.pdf === 'Sample Set (from DWG).pdf' && t.head === '%PDF-', `the takeoff lies on the plotted sheet, handed over with it (${t.file}, ${t.page}, ${t.pdf})`);

  // ── a DWG the reader cannot read: LibreDWG converts it ──
  await page.evaluate(() => { window.__toasts = []; window.__mock.libreDxf = 'Sample Set.dxf'; window.__mock.nextSet = 'C:\\Jobs\\Broken.dwg'; });
  await page.keyboard.press('Control+o');
  await page.waitForFunction(() => window.jdtakeoff.set?.name === 'Broken.dwg', null, { timeout: 120000 });
  await idle();
  await sleep(400);
  const b = await state(page);
  const bs = b.toasts.find((t) => /Read 3 sheets/.test(t)) || '';
  check(b.by === 'libredwg' && JSON.stringify(b.sheets) === SHEETS, `read from the DXF LibreDWG made of it (${b.by}, ${JSON.stringify(b.sheets)})`);
  check(/AlmostTakeoff's own DWG reader could not read it \(.+\): LibreDWG converted it\./.test(bs) && /Converted from DWG by LibreDWG/.test(bs), `it says why, and who converted it (${bs.slice(0, 260)})`);
  check(b.busy.some((t) => /Converting Broken\.dwg to DXF with LibreDWG/.test(t)), `the busy line says LibreDWG converts it (${b.busy.slice(-3).join(' | ')})`);
  check(/Broken \(DWG, converted by LibreDWG\)/.test(b.left), `the left panel says so (${b.left.slice(0, 80)})`);
  // with no LibreDWG either
  await page.evaluate(() => { window.__toasts = []; window.__mock.libreDxf = null; window.jdtakeoff.closeSet(); /* (0.112.0: a set that is open comes up, it is not read again) */ window.jdtakeoff.openPath('C:\\Jobs\\Broken.dwg'); });
  await page.waitForFunction(() => window.__toasts.some((t) => /could not be read/.test(t)), null, { timeout: 60000 });
  const nb = await page.evaluate(() => window.__toasts.find((t) => /could not be read/.test(t)));
  check(/^Broken\.dwg could not be read: AlmostTakeoff's own DWG reader could not read it \(.+\)\. LibreDWG could not convert it either \(Broken\.dwg could not be converted: LibreDWG wrote no DXF\)\./.test(nb), `with no LibreDWG: both reasons said (${nb.slice(0, 240)})`);
  await ctx.close();

  // ═════ the web version: no host ═════
  const web = await browser.newContext({ viewport: { width: 1500, height: 860 }, colorScheme: 'light', deviceScaleFactor: 1 });
  const wp = await web.newPage();
  watch(wp);
  await wp.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
  await wp.waitForFunction(() => window.jdtakeoff && !window.jdtakeoff.host.isDesktop, null, { timeout: 30000 });
  await wp.evaluate(listen);
  const drop = (name, bytes) => wp.evaluate(({ name, bytes }) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], name, { type: 'application/octet-stream' }));
    document.querySelector('.jdtakeoff').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, { name, bytes: [...bytes] });
  await drop('Sample Set.dwg', dwgBytes);
  await wp.waitForFunction(() => window.jdtakeoff.model && window.jdtakeoff.set?.name === 'Sample Set.dwg', null, { timeout: 120000 });
  await wp.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 120000 });
  await sleep(600);
  const w = await state(wp);
  check(JSON.stringify(w.sheets) === SHEETS && sameFinds(w.counts), `dropped in the web version: read the same (${JSON.stringify(w.sheets)}; ${w.counts.join(' | ')})`);
  check(w.by === 'builtin' && /\(DWG, AutoCAD 2018 format, read by AlmostTakeoff\)/.test(w.left), `by AlmostTakeoff's own DWG reader (${w.by}; ${w.left.slice(0, 90)})`);
  await wp.screenshot({ path: path.join(ROOT, 'scratch/shots/flow68-web.png') });
  // an R12 drawing: refused with what it is
  const r12 = Buffer.concat([Buffer.from('AC1009', 'latin1'), Buffer.alloc(400)]);
  await wp.evaluate(() => { window.__toasts = []; });
  await drop('Old Plan.dwg', r12);
  await wp.waitForFunction(() => window.__toasts.some((t) => /Old Plan\.dwg/.test(t)), null, { timeout: 30000 });
  const old = await wp.evaluate(() => window.__toasts.find((t) => /Old Plan\.dwg/.test(t)));
  check(/^Old Plan\.dwg is an AutoCAD R11 \/ R12 drawing: AlmostTakeoff here reads DWG drawings from AutoCAD R13 \(1994\) to the 2018 format\. Open it in the AlmostCAD desktop app \(it converts the others\), or open a DXF or a PDF of it\./.test(old), `an R12 DWG dropped: refused with what it is (${old.slice(0, 200)})`);
  check(await wp.evaluate(() => window.jdtakeoff.set?.name === 'Sample Set.dwg'), 'the set open stays open');
  await web.close();
} catch (err) {
  check(false, `flow68 crashed: ${err.stack || err.message}`);
}
if (logs.length) console.log(logs.join('\n'));
// (the one read that fails on purpose, with no LibreDWG either, is logged as any failed read is)
check(!logs.filter((l) => !/favicon|own DWG reader could not read it/.test(l)).length, 'no console errors');
await browser.close();
server.kill();
if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; } else console.log('flow68 ok');
