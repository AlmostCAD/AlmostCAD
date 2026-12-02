// The web version starts in parts (c119w), checked on the built site (tools/build-web.mjs) served as a plain site:
//   - AlmostCAD's window shows before the geometry engine is in: the frame first, then the ribbon, the hint saying it
//     starts and nothing in the window answering; once the engine is in, the e2e ready state and every command
//   - app.js is the small start: the toolsets come as chunks; a workspace opened for the first time works (SIMULATION,
//     RENDER), and an area light (its tables a part loaded the first time one shines) is drawn once loaded
//   - the offline copy keeps every part of AlmostCAD after a first visit, the parts no page has loaded too: with no
//     connection AlmostCAD starts again and a part never loaded is answered from the copy
//   - no console errors while online
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'scratch', 'web-e2e3');
const SHOTS = path.join(ROOT, 'scratch', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-web.mjs')], { env: { ...process.env, WEB_OUT: path.relative(ROOT, SITE) }, stdio: 'inherit', cwd: ROOT });
const SW = fs.readFileSync(path.join(SITE, 'sw.js'), 'utf8');
const PRECACHE = JSON.parse(SW.match(/const PRECACHE = (\[[^\]]*\]);/)[1]);

const port = 8900 + Math.floor(Math.random() * 400);
let server = null;
const startSite = async () => {
  server = spawn(process.execPath, [path.join(ROOT, 'tools', 'serve.mjs'), SITE], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 700));
};
const stopSite = async () => { if (server) { server.kill(); await new Promise((r) => server.once('exit', r)); server = null; } };
await startSite();

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed++; };
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1500, height: 920 } });
// what AlmostCAD's frame showed while it started (every frame of the page: AlmostCAD's is one)
await context.addInitScript(() => {
  const seen = (window.__start = { frameStarting: false, ribbonStarting: false, inert: null, hint: '', jdcadAt: null });
  const tick = () => {
    const app = document.getElementById('app');
    if (app?.classList.contains('app-starting')) {
      if (document.getElementById('appbar')) seen.frameStarting = true;
      if (document.querySelector('#app .tb-tabs > *')) {
        seen.ribbonStarting = true;
        seen.inert = getComputedStyle(document.getElementById('toolbar')).pointerEvents;
      }
      seen.hint = document.getElementById('hint')?.textContent || seen.hint;
    }
    if (window.jdcad && seen.jdcadAt === null) seen.jdcadAt = performance.now();
    if (!(window.jdcad && app && !app.classList.contains('app-starting'))) setTimeout(tick, 15);
  };
  tick();
});
const page = await context.newPage();
const logs = [];
let online = true;
page.on('console', (m) => { if (online && m.type() === 'error') logs.push(`[error] ${m.text()}`); });
page.on('pageerror', (e) => { if (online) logs.push(`[pageerror] ${e.message}`); });
const wait = (ms) => page.waitForTimeout(ms);
const frameOf = (part) => page.frames().find((f) => f.url().includes(part));
const ready = (part) => page.waitForFunction((p) => [...document.querySelectorAll('iframe.web-view')].some((f) => f.src.includes(p) && f.contentWindow?.__almostProgram), part, { timeout: 180000 });
const cadReady = (cad) => cad.waitForFunction(() => window.jdcad && !document.getElementById('app').classList.contains('booting') && !document.getElementById('app').classList.contains('app-starting'), null, { timeout: 180000 });

try {
  // ---------------------------------------------------------------- a first visit
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForSelector('.home-nav-row[data-program="jdcad"]');
  await page.click('.home-nav-row[data-program="jdcad"]');
  await ready('cad.html');
  const cad = frameOf('cad.html');
  await cadReady(cad);
  const start = await cad.evaluate(() => ({
    ...window.__start,
    marks: Object.fromEntries(performance.getEntriesByType('mark').filter((e) => e.name.startsWith('almostcad:')).map((e) => [e.name.slice(10), Math.round(e.startTime)])),
    scripts: performance.getEntriesByType('resource').filter((e) => /\.js$/.test(new URL(e.name).pathname)).map((e) => new URL(e.name).pathname.slice(1)),
  }));
  const m = start.marks;
  check(m.frame < m.view && m.view <= m.toolsets && m.toolsets <= m.ribbon && m.ribbon <= m.ready && m.engine <= m.ready, `AlmostCAD's start in order: frame, 3D view, toolsets, ribbon, then ready (${JSON.stringify(m)})`);
  check(m.frame < m.engine, `the window frame shows before the geometry engine is in (frame ${m.frame} ms, engine ${m.engine} ms)`);
  check(start.frameStarting && /^Starting (AlmostCAD|the geometry engine)…$/.test(start.hint), `while it starts the window shows, the hint says so (${start.hint})`);
  check(start.jdcadAt >= m.engine, `the e2e ready state (window.jdcad) comes only once the engine is in (${Math.round(start.jdcadAt)} ms, engine ${m.engine} ms)`);
  if (start.ribbonStarting) check(start.inert === 'none', `the ribbon shown while starting does not answer yet (pointer-events ${start.inert})`);
  else console.log('NOTE the engine was in before the ribbon was drawn (a fast start): nothing shown to wait on');
  check(start.scripts.includes('app.js') && start.scripts.some((s) => /^chunks\/toolsets-[^/]+\.js$/.test(s)), `app.js and its toolsets chunk loaded (${start.scripts.filter((s) => s === 'app.js' || s.startsWith('chunks/')).length} scripts)`);
  check(!start.scripts.some((s) => /RectAreaLightUniformsLib/.test(s)), 'the area light tables are not loaded at start');
  const appJs = fs.statSync(path.join(SITE, 'app.js')).size;
  check(appJs < 600 * 1024, `app.js is the small start (${(appJs / 1024).toFixed(0)} KB)`);

  // a command and a workspace opened for the first time
  const sim = await cad.evaluate(async () => {
    const a = window.jdcad;
    await a.setWorkspace('simulation');
    await new Promise((r) => setTimeout(r, 400));
    return { ws: a.workspace, tabs: [...document.querySelectorAll('.tb-tabs > *')].map((t) => t.textContent.trim()), btn: !!document.querySelector('[data-cmd="sim.solve"]') };
  });
  check(sim.ws === 'simulation' && sim.tabs.includes('SETUP') && sim.btn, `SIMULATION opened the first time: its SETUP tab and Solve (${sim.tabs})`);
  await cad.evaluate(async () => { await window.jdcad.setWorkspace('render'); });
  await wait(400);
  const added = await cad.evaluate(() => window.jdcad.automation.call('scene_light', { action: 'add', kind: 'area', at: [0, 0, 30], aim: [0, 0, 0], width: '2 ft', kelvin: 5000, intensity: 6000 }));
  check(added?.ok && added.result?.added?.kind === 'area', `RENDER: an area light added (${added?.ok ? added.result?.added?.kind : added?.error})`);
  const shone = await cad.waitForFunction(() => { let n = 0; window.jdcad.vp.scene.traverse((o) => { if (o.isRectAreaLight) n++; }); return n === 1; }, null, { timeout: 30000 }).then(() => true, () => false);
  check(shone, 'the area light shines once its tables are in');
  const areaChunk = await cad.evaluate(() => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname.slice(1)).find((p) => /^chunks\/RectAreaLightUniformsLib-[^/]+\.js$/.test(p)) || '');
  check(!!areaChunk, `its tables came as a part of their own, the first time (${areaChunk})`);
  await page.screenshot({ path: path.join(SHOTS, 'web3-render.png') });
  await cad.evaluate(() => window.jdcad.setWorkspace('design'));

  // ---------------------------------------------------------------- the offline copy keeps every part
  const keptAll = await page.waitForFunction(async (want) => {
    const kept = new Set();
    for (const n of await caches.keys()) { const c = await caches.open(n); for (const r of await c.keys()) kept.add(new URL(r.url).pathname.slice(1)); }
    return want.every((f) => kept.has(f));
  }, PRECACHE, { timeout: 120000, polling: 1000 }).then(() => true, () => false);
  const loaded = new Set(await cad.evaluate(() => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname.slice(1))));
  const neverLoaded = PRECACHE.filter((f) => !loaded.has(f));
  check(keptAll, `after the first visit the offline copy keeps all ${PRECACHE.length} parts of AlmostCAD`);
  check(neverLoaded.length > 0, `parts no page loaded are kept too (${neverLoaded.length}: ${neverLoaded.slice(0, 3).join(', ')}...)`);
  check(!logs.length, `no console errors online${logs.length ? `: ${logs.slice(0, 4).join(' | ')}` : ''}`);

  // ---------------------------------------------------------------- no connection: AlmostCAD starts from the copy
  online = false;
  await stopSite();
  await page.reload();
  await page.waitForSelector('.home-nav-row[data-program="jdcad"]', { timeout: 60000 });
  await page.click('.home-nav-row[data-program="jdcad"]');
  await ready('cad.html');
  const cad2 = frameOf('cad.html');
  const back = await cadReady(cad2).then(() => true, () => false);
  check(back, 'with no connection, AlmostCAD starts again from the offline copy');
  const part = neverLoaded[0];
  const got = await cad2.evaluate((f) => fetch(f).then((r) => (r.ok ? r.text().then((t) => `ok ${t.length}`) : `status ${r.status}`), (e) => `refused (${e.message})`), part);
  check(/^ok \d+/.test(got) && Number(got.split(' ')[1]) === fs.statSync(path.join(SITE, part)).size, `with no connection, a part no page had loaded is answered from the copy (${part}: ${got})`);
  const sim2 = await cad2.evaluate(async () => { await window.jdcad.setWorkspace('simulation'); return window.jdcad.workspace; });
  check(sim2 === 'simulation', 'with no connection, SIMULATION opens');
} catch (e) {
  failed++;
  console.log(`FAIL ${e.stack || e}`);
} finally {
  await browser.close().catch(() => {});
  await stopSite();
  fs.rmSync(SITE, { recursive: true, force: true });
}
console.log(failed ? `WEB3 FAILED (${failed})` : 'WEB3 OK');
process.exit(failed ? 1 : 0);
