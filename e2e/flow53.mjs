// AlmostTakeoff on a TURNED drawing set (engine 1.7): most real sets plot a landscape sheet on a portrait page and
// turn it with /Rotate. The made-up sample set and its turned copy (tools/jdtakeoff-turned-fixtures.py: the same
// sheets, shown) are read in the browser with the stand-in host (e2e/fixtures/jdtakeoff-host.js):
//   - the turned set reads as the upright one: the sheets, what was found, the plan's devices and runs
//   - a click on the sheet picks the same device, and its outline sits on the same spot of the shown sheet
//   - Show as layers draws the turned sheet upright from its own lines (a duct line identified where it is drawn)
//   - To JDcad: the takeoff says the sheet goes under it turned 90 degrees (its x axis up the PDF page), its origin in
//     the PDF page's own points
//   - no console errors
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIX = {
  'Sample Set.pdf': path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'),
  'Turned Set.pdf': path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set-r90.pdf'),
};
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.join(ROOT, 'scratch/shots'), { recursive: true });

async function openSet(name) {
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
  await page.addInitScript((n) => { window.__mock.recent = [{ path: `C:\\Jobs\\${n}`, name: n, time: 1 }]; }, name);
  await page.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
  await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
  await page.click('.jp-recent-item');
  await page.waitForFunction(() => window.jdtakeoff.model, null, { timeout: 120000 });
  await page.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 120000 });
  await sleep(500);
  return { ctx, page, logs };
}

/** The screen point of a sheet point (the engine's), through the view's own mapping. */
const screenOf = (page, [x, y]) => page.evaluate(([px, py]) => {
  const v = window.jdtakeoff.view;
  const r = v.stage.getBoundingClientRect();
  const [vx, vy] = v.pagePx(px, py);
  return { x: r.left + v.tx + v.z * vx, y: r.top + v.ty + v.z * vy };
}, [x, y]);

/** Reads one set: what was found, then picks the B-1 diffuser by a click on the sheet and measures its outline. */
async function look(name) {
  const { ctx, page, logs } = await openSet(name);
  const found = await page.evaluate(() => ({
    sheets: [...document.querySelectorAll('.tk-sheet')].map((r) => [r.querySelector('.tk-sno').textContent, r.querySelector('.jd-dot').className]),
    counts: [...document.querySelectorAll('.tk-count')].map((r) => r.textContent),
    rotate: window.jdtakeoff.result.sheets.map((s) => s.frame?.rotate),
  }));
  await page.click('.tk-sheet[data-n="2"]');
  await sleep(800);
  const box = await page.evaluate(() => window.jdtakeoff.model.listOf.get('devices').rows.find((r) => r.label === 'B-1').box);
  const at = await screenOf(page, [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]);
  await page.mouse.click(at.x, at.y);
  await sleep(500);
  const picked = await page.evaluate(() => {
    const v = window.jdtakeoff.view;
    const r = v.stage.getBoundingClientRect();
    const rect = document.querySelector('.tk-ui rect.jp-sn-box.num');
    const b = rect?.getBoundingClientRect();
    // the outline relative to the shown sheet's top left at this zoom (the same zoom fits both: same shown size)
    return { row: window.jdtakeoff.rowId, outline: b ? [b.left - r.left - v.tx, b.top - r.top - v.ty, b.width, b.height].map((q) => +(q / v.z).toFixed(2)) : null, W: v.W, H: v.H };
  });
  await page.screenshot({ path: path.join(ROOT, `scratch/shots/flow53-${name.split(' ')[0].toLowerCase()}.png`) });
  return { ctx, page, logs, found, picked, box };
}

const up = await look('Sample Set.pdf');
const tu = await look('Turned Set.pdf');
check(JSON.stringify(tu.found.sheets) === JSON.stringify(up.found.sheets), `the turned set's sheets read as the upright one's (${JSON.stringify(tu.found.sheets)})`);
check(JSON.stringify(tu.found.counts) === JSON.stringify(up.found.counts), `what was found is the same (${tu.found.counts.join(' | ')})`);
check(tu.found.rotate.every((r) => r === 90) && up.found.rotate.every((r) => r === 0), `the turn is known per sheet (${tu.found.rotate})`);
check(tu.picked.W === up.picked.W && tu.picked.H === up.picked.H, `the turned sheet is shown upright, the same size (${tu.picked.W} x ${tu.picked.H})`);
check(up.picked.row === 'p0:t:2' && tu.picked.row === up.picked.row, `a click on the sheet picks the same diffuser in both (${up.picked.row}, ${tu.picked.row})`);
check(!!(up.picked.outline && tu.picked.outline) && up.picked.outline.every((v, i) => Math.abs(v - tu.picked.outline[i]) < 1), `its outline sits on the same spot of the shown sheet (${up.picked.outline} | ${tu.picked.outline})`);

// ── Show as layers: the turned sheet drawn upright from its own lines; a click names the same line on both ──
{
  for (const s of [up, tu]) {
    await s.page.locator('.tk-layer-tools label:has-text("Show as layers") input').check();
    await s.page.waitForFunction(() => window.jdtakeoff.view.layered && !document.querySelector('.jp-busy'), null, { timeout: 60000 });
    await sleep(800);
  }
  // probe points on the upright sheet: the middle of a line of each kind the sheet has (the first path of each class)
  const probes = await up.page.evaluate(() => {
    const a = window.jdtakeoff;
    const ld = a.layeredOf(a.sheetN);
    const out = [], seen = new Set();
    for (let pi = 0; pi < ld.pg.paths.length && out.length < 8; pi++) {
      const p = ld.pg.paths[pi];
      if (!p.n) continue;
      let best = null;
      for (let k = p.s; k < p.s + p.n; k++) { const q = ld.pg.segs[k]; const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1); if (!best || L > best.L) best = { L, x: (q.x1 + q.x2) / 2, y: (q.y1 + q.y2) / 2 }; }
      if (!best || best.L < 20) continue;
      a.identifyAt(a.sheetN, best.x, best.y);
      const hit = a.layers.ident?.hit;
      if (!hit || hit.kind === 'word' || hit.i !== pi || seen.has(hit.cls)) continue;
      seen.add(hit.cls);
      out.push([best.x, best.y]);
    }
    a.identifyAt(a.sheetN, -1e6, -1e6);
    return out;
  });
  const clicks = async (s) => {
    const got = [];
    for (const pt of probes) {
      const at = await screenOf(s.page, pt);
      await s.page.mouse.click(at.x, at.y);
      await sleep(250);
      got.push(await s.page.evaluate(() => { const h = window.jdtakeoff.layers.ident?.hit; return h ? `${h.kind}:${h.i}:${h.cls}` : '-'; }));
    }
    return got;
  };
  const a = await clicks(up), b = await clicks(tu);
  check(probes.length >= 3 && a.some((h) => /:duct\./.test(h)), `probe lines of ${probes.length} kinds on the upright sheet, a duct wall among them (${a.join(' ')})`);
  check(JSON.stringify(b) === JSON.stringify(a), `a click on the turned sheet names the same line at the same spot (${b.join(' ')})`);
  check(await tu.page.evaluate(() => !!document.querySelector('.tk-paper canvas.jp-base') && window.jdtakeoff.view.layered.cls.paths.length > 0), 'the turned sheet drawn from its own lines');
  await tu.page.screenshot({ path: path.join(ROOT, 'scratch/shots/flow53-layers.png') });
  for (const s of [up, tu]) {
    await s.page.locator('.tk-layer-tools label:has-text("Show as layers") input').uncheck();
    await sleep(400);
  }
}

// ── To JDcad: the sheet goes under the takeoff turned ──
{
  const send = (page) => page.evaluate(async () => {
    window.__mock.lastTakeoff = null;
    window.jdtakeoff.run('to-jdcad');
    for (let i = 0; i < 100 && !window.__mock.lastTakeoff; i++) await new Promise((r) => setTimeout(r, 100));
    return window.__mock.lastTakeoff?.json?.sheet || null;
  });
  const u = await send(up.page), t = await send(tu.page);
  const H = await up.page.evaluate(() => window.jdtakeoff.result.sheets.find((s) => s.n === 2)?.h);
  check(!!(u && t) && t.rotation_deg === 90 && u.rotation_deg === undefined && t.file === 'Turned Set.pdf', `the turned sheet goes under TAKEOFF turned 90 degrees (${t?.rotation_deg}; upright ${u?.rotation_deg})`);
  // the plan origin: the upright page's (ox, oy) is (H - oy, ox) on the turned PDF page (its content turned a quarter)
  check(!!(u && t) && H > 0 && Math.abs(t.origin_pt[0] - (H - u.origin_pt[1])) < 0.01 && Math.abs(t.origin_pt[1] - u.origin_pt[0]) < 0.01 && t.pt_per_ft === u.pt_per_ft, `its origin in the turned PDF page's own points (${t?.origin_pt} from ${u?.origin_pt}, H ${H})`);
}

for (const s of [up, tu]) {
  if (s.logs.length) console.log(s.logs.join('\n'));
  check(!s.logs.length, 'no console errors');
  await s.ctx.close();
}
await browser.close();
server.kill();
console.log(failed ? `FAILED ${failed}` : 'flow53 ok');
process.exit(failed ? 1 : 0);
