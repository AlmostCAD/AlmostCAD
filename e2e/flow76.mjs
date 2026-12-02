// (0.68.0: a one-sheet set, its text drawn as lines) AlmostTakeoff with the stand-in desktop host, as a user, on the made-up set whose plan
// sheet has no scale anywhere (test/fixtures/jdtakeoff/sample-set-noscale.pdf):
//   - opened, nothing is read on its plan: Found on the plans says "no plan view read" with a Read a Duct Plan… button,
//     and M-101's row says why in its tooltip (no drawing title, no scale in its title block)
//   - READ > Duct Plan and the palette's Read a Duct Plan…: the sheet waits for a box (its caption says so); Esc cancels
//   - a box dragged round the plan, then the dialog (Name, Scale): Read It reads it - the plan's air devices and duct runs
//     as the set itself has them - the box drawn on the sheet with its name and scale, kept in the review
//   - a right click in the box: Change "…"… (another scale, read again) and Stop Reading "…" (back to nothing read)
//   - a right click on a sheet's row: Read a Duct Plan…
//   - no console errors
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIX = { 'Plan Set.pdf': fs.readFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set-noscale.pdf')) };
const SHOTS = path.join(ROOT, 'scratch/shots');
fs.mkdirSync(SHOTS, { recursive: true });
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
  const found = () => page.evaluate(() => ({
    note: [...document.querySelectorAll('.tk-found .jp-props-sec')].find((x) => /Found on the plans/.test(x.textContent))?.querySelector('small')?.textContent || '',
    button: !!document.querySelector('.tk-found .tk-markplan'),
    counts: [...document.querySelectorAll('.tk-count')].map((r) => r.textContent),
  }));
  // a point of the sheet (the engine's points) on the screen
  const onScreen = (x, y) => page.evaluate(([px, py]) => {
    const v = window.jdtakeoff.view;
    const [vx, vy] = v.pagePx(px, py);
    const r = v.stage.getBoundingClientRect();
    return [r.left + v.tx + v.z * vx, r.top + v.ty + v.z * vy];
  }, [x, y]);
  const menuItems = () => page.evaluate(() => [...document.querySelectorAll('.jp-menu .jp-menu-item .jp-menu-label')].map((x) => x.textContent));
  const clickMenu = (label) => page.evaluate((l) => { const it = [...document.querySelectorAll('.jp-menu .jp-menu-item')].find((x) => x.querySelector('.jp-menu-label')?.textContent === l); if (it) it.click(); return !!it; }, label);

  // ── opened: nothing read on its plan, and why ──
  await page.evaluate(() => { window.__mock.nextSet = 'C:\\Jobs\\Plan Set.pdf'; });
  await page.keyboard.press('Control+o');
  await page.waitForFunction(() => window.jdtakeoff.model && window.jdtakeoff.set?.name === 'Plan Set.pdf', null, { timeout: 120000 });
  await idle();
  await sleep(400);
  let f = await found();
  check(f.note === 'no plan view read' && f.button, `Found on the plans: no plan view read, with the button (${JSON.stringify(f)})`);
  const tip = await page.evaluate(() => [...document.querySelectorAll('.tk-sheet')].find((r) => r.querySelector('.tk-sno').textContent === 'M-101')?.title || '');
  check(/No plan view read: no drawing title was found on it, and no scale in its title block\. Right-click: Read a Duct Plan…/.test(tip), `M-101's tooltip says why (${tip.replace(/\n/g, ' / ')})`);
  const pal = await page.evaluate(() => window.jdtakeoff.paletteCommands().find((c) => c.id === 'plan'));
  check(pal && pal.label === 'Read a Duct Plan…' && pal.enabled !== false, `the palette lists Read a Duct Plan… (${JSON.stringify(pal)})`);
  const rb = await page.evaluate(() => { const b = document.querySelector('[data-cmd="plan"]'); return b ? b.textContent.trim() : ''; });
  check(rb === 'Duct Plan', `READ > Duct Plan on the ribbon (${rb})`);

  // ── the ribbon's button: the sheet waits for a box; Esc cancels ──
  await page.click('[data-cmd="plan"]');
  await sleep(300);
  let st = await page.evaluate(() => ({ boxing: !!window.jdtakeoff.view.boxing, sheet: window.jdtakeoff.sheetN, caption: document.querySelector('.tk-caption')?.textContent || '', cls: document.querySelector('.tk-view')?.classList.contains('boxing') }));
  check(st.boxing && st.sheet === 2 && st.cls && /^M-101 · Drag a box around the duct plan/.test(st.caption), `the sheet waits for a box, on M-101 (${JSON.stringify(st)})`);
  await page.keyboard.press('Escape');
  await sleep(200);
  st = await page.evaluate(() => ({ boxing: !!window.jdtakeoff.view.boxing, caption: document.querySelector('.tk-caption')?.textContent || '' }));
  check(!st.boxing && !/Drag a box/.test(st.caption), `Esc cancels it (${JSON.stringify(st)})`);

  // ── the button under Found on the plans, a box round the plan, the dialog ──
  await page.click('.tk-found .tk-markplan');
  await sleep(300);
  const [ax, ay] = await onScreen(250, 1350);
  const [bx, by] = await onScreen(1950, 450);
  await page.mouse.move(ax, ay);
  await page.mouse.down();
  await page.mouse.move((ax + bx) / 2, (ay + by) / 2, { steps: 4 });
  await page.mouse.move(bx, by, { steps: 4 });
  const band = await page.evaluate(() => { const b = document.querySelector('.tk-band'); return b && b.style.display !== 'none' ? [b.offsetWidth, b.offsetHeight] : null; });
  check(band && band[0] > 100 && band[1] > 50, `the box shows as it is dragged (${JSON.stringify(band)})`);
  await page.mouse.up();
  await page.waitForSelector('.jp-dlg[aria-label="Read a Duct Plan"]', { timeout: 5000 });
  const dlg = await page.evaluate(() => {
    const d = document.querySelector('.jp-dlg');
    return { text: d.querySelector('.jp-dlg-text')?.textContent, name: d.querySelector('input')?.value, scale: d.querySelector('select')?.selectedOptions[0]?.textContent, scales: [...d.querySelector('select').options].map((o) => o.textContent), buttons: [...d.querySelectorAll('.jp-dlg-btns button')].map((b) => b.textContent) };
  });
  check(/^What is inside the box on M-101 is read as one duct plan at this scale/.test(dlg.text || ''), `the dialog says what it does (${dlg.text})`);
  check(dlg.name === 'NEW MECHANICAL PLAN' && dlg.scale === '1/8" = 1\'-0"', `it starts at the sheet's title and 1/8" (${dlg.name} · ${dlg.scale})`);
  check(dlg.scales.join(',') === '1/16" = 1\'-0",3/32" = 1\'-0",1/8" = 1\'-0",3/16" = 1\'-0",1/4" = 1\'-0",3/8" = 1\'-0",1/2" = 1\'-0"' && dlg.buttons.join(',') === 'Read It,Cancel', `its scales and buttons (${dlg.scales.length}, ${dlg.buttons})`);
  await page.fill('.jp-dlg input', 'Floor plan');
  await page.screenshot({ path: path.join(SHOTS, 'flow76-dialog.png') });
  await page.click('.jp-dlg-btns button.primary');
  await page.waitForFunction(() => window.jdtakeoff.result?.plans?.length === 1, null, { timeout: 120000 });
  await idle();
  await sleep(500);
  f = await found();
  check(f.note === '' && !f.button && f.counts.includes('Air devices5') && f.counts.some((c) => /^Duct runs8/.test(c)), `read: its devices and runs as the set itself has them (${f.counts.join(' | ')})`);
  const toast = await page.evaluate(() => window.__toasts.filter((t) => /read as a duct plan/.test(t)).pop() || '');
  check(/^Floor plan on M-101 read as a duct plan at 1\/8" = 1'-0"\. Read 3 sheets: .*1 plan view/.test(toast), `the message says so (${toast.slice(0, 140)})`);
  await page.evaluate(() => window.jdtakeoff.pickSheet(2));
  await sleep(600);
  const drawn = await page.evaluate(() => ({ box: !!document.querySelector('.tk-ui rect.tk-planbox'), name: document.querySelector('.tk-ui text.tk-planname')?.textContent || '' }));
  check(drawn.box && drawn.name === 'Floor plan · 1/8" = 1\'-0"', `the box drawn on the sheet with its name and scale (${JSON.stringify(drawn)})`);
  const kept = await page.evaluate(() => { const r = Object.values(window.__mock.reviews || {}).find((x) => x?.sheetPlans); return r ? r.sheetPlans : null; });
  check(kept && kept['2']?.length === 1 && kept['2'][0].title === 'Floor plan' && kept['2'][0].ptPerFt === 9, `kept in the review (${JSON.stringify(kept)})`);
  const tip2 = await page.evaluate(() => [...document.querySelectorAll('.tk-sheet')].find((r) => r.querySelector('.tk-sno').textContent === 'M-101')?.title || '');
  check(/1 plan marked by you/.test(tip2) && !/No plan view read/.test(tip2), `M-101's tooltip: 1 plan marked by you (${tip2.replace(/\n/g, ' / ')})`);
  await page.screenshot({ path: path.join(SHOTS, 'flow76-read.png') });

  // ── a right click in the box: Change… (another scale), then Stop Reading ──
  const [mx, my] = await onScreen(1100, 900);
  await page.mouse.click(mx, my, { button: 'right' });
  await sleep(200);
  const items = await menuItems();
  check(items.join('|') === 'Change "Floor plan"…|Stop Reading "Floor plan"|Read a Duct Plan Here…', `the menu in the box (${items.join(' | ')})`);
  await clickMenu('Change "Floor plan"…');
  await page.waitForSelector('.jp-dlg[aria-label="Change the Duct Plan"]', { timeout: 5000 });
  const dlg2 = await page.evaluate(() => ({ name: document.querySelector('.jp-dlg input')?.value, scale: document.querySelector('.jp-dlg select')?.selectedOptions[0]?.textContent, buttons: [...document.querySelectorAll('.jp-dlg-btns button')].map((b) => b.textContent) }));
  check(dlg2.name === 'Floor plan' && dlg2.scale === '1/8" = 1\'-0"' && dlg2.buttons.join(',') === 'Read It Again,Cancel', `Change opens on what was set (${JSON.stringify(dlg2)})`);
  await page.selectOption('.jp-dlg select', '18');
  await page.click('.jp-dlg-btns button.primary');
  await page.waitForFunction(() => window.jdtakeoff.result?.plans?.[0]?.view?.scale === '1/4" = 1\'-0"', null, { timeout: 120000 }).catch(() => {});
  await idle();
  const sc = await page.evaluate(() => window.jdtakeoff.result.plans.map((p) => [p.view.title, p.view.scale, p.ptPerFt]));
  check(sc.length === 1 && sc[0][0] === 'Floor plan' && sc[0][1] === '1/4" = 1\'-0"', `read again at 1/4" (${JSON.stringify(sc)})`);
  await page.evaluate(() => window.jdtakeoff.pickSheet(2));
  await sleep(500);
  const [nx, ny] = await onScreen(1100, 900);
  await page.mouse.click(nx, ny, { button: 'right' });
  await sleep(200);
  await clickMenu('Stop Reading "Floor plan"');
  await page.waitForFunction(() => window.jdtakeoff.result?.plans?.length === 0, null, { timeout: 120000 });
  await idle();
  await sleep(300);
  f = await found();
  const gone = await page.evaluate(() => Object.values(window.__mock.reviews || {}).some((x) => x?.sheetPlans));
  check(f.note === 'no plan view read' && f.button && !gone, `Stop Reading: back to nothing read, and out of the review (${JSON.stringify(f)}, kept ${gone})`);

  // ── a right click on a sheet's row ──
  const row = await page.evaluate(() => { const r = [...document.querySelectorAll('.tk-sheet')].find((x) => x.querySelector('.tk-sno').textContent === 'M-101').getBoundingClientRect(); return [r.left + 40, r.top + r.height / 2]; });
  await page.mouse.click(row[0], row[1], { button: 'right' });
  await sleep(200);
  const rowItems = await menuItems();
  check(rowItems.join('|') === 'Read a Duct Plan…', `the sheet row's menu (${rowItems.join(' | ')})`);
  await clickMenu('Read a Duct Plan…');
  await sleep(200);
  st = await page.evaluate(() => ({ boxing: !!window.jdtakeoff.view.boxing, sheet: window.jdtakeoff.sheetN }));
  check(st.boxing && st.sheet === 2, `it waits for a box on that sheet (${JSON.stringify(st)})`);
  // a right click on the sheet cancels the box too
  const [cx, cy] = await onScreen(1100, 900);
  await page.mouse.click(cx, cy, { button: 'right' });
  await sleep(200);
  st = await page.evaluate(() => ({ boxing: !!window.jdtakeoff.view.boxing, menu: !!document.querySelector('.jp-menu') }));
  check(!st.boxing && !st.menu, `a right click cancels the box, no menu (${JSON.stringify(st)})`);
  if (logs.length) console.log(logs.join('\n'));
  check(!logs.length, 'no console errors');
} catch (e) {
  check(false, `flow76 crashed: ${e.stack || e.message}`);
}
await browser.close();
server.kill();
if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; } else console.log('flow76 ok');
