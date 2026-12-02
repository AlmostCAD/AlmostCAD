// AlmostVector in the AlmostCAD hub through real Electron (0.109.0): Home's tile opens its tab; a .jdv handed over at start-up and a .svg by a
// second launch open in it; a rectangle drawn through the command boundary; Ctrl+S writes the drawing to disk; the tab's title and Home's
// recent row; the recovery copy another tab's showing writes (userData\jdvector\autosave) and Don't Save takes away; the dirty answer the close
// flow asks for; a clean close; settings in userData\jdvector; AlmostVector's own colours follow AlmostCAD's theme.
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-vector.mjs       (needs `node build.mjs` first)
//   JDCAD_APP_PATH=release/AlmostCAD-win32-x64/resources/app.asar ...          (the packaged app)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const JDV = path.resolve(process.env.JDVECTOR_DIR || path.join(ROOT, '..', 'JDVector'));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-vector-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms, step = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

// made-up drawings (never a job's): a .jdv written through AlmostVector's own writer, a one-rectangle .svg
const { createDoc, makeShapePath } = await import(pathToFileURL(path.join(JDV, 'src/core/doc/model.js')).href);
const { serializeDoc } = await import(pathToFileURL(path.join(JDV, 'src/core/io/jdv.js')).href);
const plate = createDoc({ w: 17, h: 11, name: 'Plate' });
plate.layers[0].items.push({ ...makeShapePath({ kind: 'rect', cx: 3, cy: 3, w: 2, h: 2, r: 0, rot: 0 }), id: 'p2', name: 'Lug' });
plate.nextId = 3;
const plateFile = path.join(work, 'Plate.jdv');
fs.writeFileSync(plateFile, serializeDoc(plate));
const svgFile = path.join(work, 'Cover.svg');
fs.writeFileSync(svgFile, '<svg xmlns="http://www.w3.org/2000/svg" width="4in" height="3in" viewBox="0 0 4 3"><rect x="0.5" y="0.5" width="3" height="2" fill="none" stroke="#000" stroke-width="0.01"/></svg>');
const rectItem = { ...makeShapePath({ kind: 'rect', cx: 8, cy: 5, w: 3, h: 1, r: 0, rot: 0 }), id: 'p9', name: 'Slot' };

const running = [];
async function launch(args = [], { cdp = true, dir = null } = {}) {
  const userData = dir || fs.mkdtempSync(path.join(work, 'profile-'));
  if (!dir) fs.writeFileSync(path.join(userData, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
  const port = 9400 + Math.floor(Math.random() * 500);
  const proc = spawn(ELECTRON, [...FLAGS, ...(cdp ? [`--remote-debugging-port=${port}`] : []), APP, ...args], { cwd: work, env: { ...process.env, JDCAD_USER_DATA: userData, HOME: work }, stdio: ['ignore', 'pipe', 'pipe'] });
  const app = { proc, dir: userData, log: '', exit: null, browser: null, errors: [] };
  proc.stdout.on('data', (d) => { app.log += d; });
  proc.stderr.on('data', (d) => { app.log += d; });
  proc.on('exit', (code) => { app.exit = code ?? 'signal'; });
  running.push(app);
  if (!cdp) return app;
  for (let i = 0; i < 160 && !app.browser && app.exit === null; i++) { await sleep(150); try { app.browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch { /* not yet */ } }
  if (!app.browser) throw new Error(`Electron did not start: ${app.log.slice(-1500)}`);
  app.ctx = app.browser.contexts()[0];
  const watch = (p) => {
    p.emulateMedia({ colorScheme: 'no-override' }).catch(() => {});
    p.on('console', (m) => { if (m.type() === 'error') app.errors.push(`[${p.url().slice(0, 40)}] ${m.text()}`); });
    p.on('pageerror', (e) => app.errors.push(`[pageerror ${p.url().slice(0, 40)}] ${e.message}`));
  };
  app.ctx.pages().forEach(watch);
  app.ctx.on('page', watch);
  app.pageOf = (re, ms = 60000) => until(() => app.ctx.pages().find((x) => re.test(x.url()) && !x.isClosed()), ms);
  app.hub = await app.pageOf(/^app:\/\/jdcad\/hub\.html/);
  app.state = () => app.hub.evaluate(() => window.jdhub.state());
  return app;
}
async function afterSplash(app) {
  await app.pageOf(/^app:\/\/jdcad\/splash\.html/, 15000);
  await until(async () => !(await app.state()).loading, 90000);
  await sleep(400);
}
async function quit(app) {
  await app.browser?.close().catch(() => {});
  if (app.exit === null) app.proc.kill('SIGKILL');
  await until(() => app.exit !== null, 5000);
}
const pageErrors = (app) => app.errors.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|example\.com/.test(l));
const vecState = async (app) => (await app.state()).programs.find((p) => p.id === 'jdvector');

try {
  // ── 1. start-up with a .jdv: AlmostVector's tab opens and shows, with the drawing ──
  {
    const app = await launch([plateFile]);
    await afterSplash(app);
    const s = await app.state();
    check(s.active === 'jdvector' && s.tabs.join() === 'jdvector', `a .jdv at start-up opens AlmostVector: [${s.tabs}], showing ${s.active}`);
    const vec = await app.pageOf(/^app:\/\/jdcad\/jdvector\/index\.html/);
    check(!!vec, "AlmostVector's page is in its tab");
    await vec.waitForFunction(() => !!window.jdvector && !!window.jdvectorHost, null, { timeout: 60000 });
    const name = await until(() => vec.evaluate(() => document.title || '').then((t) => (/Plate/.test(t) ? t : null)), 30000);
    const titles = await until(async () => { const p = await vecState(app); return /Plate/.test(p.title) ? p.title : null; }, 30000);
    check(!!titles, `the tab's title carries the drawing's name (${titles}; page title ${name})`);
    const tip = await app.hub.evaluate(() => document.querySelector('.doc-tab[data-program="jdvector"]')?.getAttribute('title'));
    check(/^AlmostVector: Plate/.test(tip || ''), `the tab's tip: ${tip}`);
    const look = await vec.evaluate(() => ({ theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, panel: getComputedStyle(document.querySelector('.jdv-root') || document.body).getPropertyValue('--panel-bg').trim() }));
    check(look.theme === 'dark' || look.bg === 'rgb(6, 8, 13)', `AlmostVector follows AlmostCAD's dark theme (${JSON.stringify(look)})`);
    const info = await vec.evaluate(() => window.jdvectorHost.appInfo());
    check(info.host === 'AlmostCAD' && /\bjdvector$/.test(info.userData.replace(/[\\/]+$/, '')) && info.userData.startsWith(app.dir), `its settings folder is AlmostCAD's userData\\jdvector (${info.userData})`);

    // draw a rectangle through the command boundary, Ctrl+S writes the same file
    const before = fs.statSync(plateFile).size;
    const r = await vec.evaluate((it) => window.jdvector.run('object.add', { items: [it] }), rectItem);
    check(r && r.ok, `a rectangle drawn (${JSON.stringify(r).slice(0, 80)})`);
    check(await vec.evaluate(() => window.jdvector.isDirty()), 'the drawing is unsaved');
    await vec.evaluate(() => { document.activeElement?.blur?.(); document.body.focus(); });
    await vec.keyboard.press('Control+s');
    const saved = await until(() => fs.statSync(plateFile).size > before, 8000);
    check(!!saved, `Ctrl+S wrote the drawing to disk (${before} -> ${fs.statSync(plateFile).size} bytes)`);
    check(!!(await until(() => vec.evaluate(() => !window.jdvector.isDirty()), 8000)), 'and it is saved');
    check(fs.readFileSync(plateFile, 'utf8').includes('"jdvector"'), 'the file is a .jdv (format id jdvector)');
    check(fs.readdirSync(work).every((n) => !/\.tmp$/.test(n)), 'no temp file left beside it');

    // Home lists it under AlmostVector's recent files
    await app.hub.evaluate(() => window.jdhub.home());
    const row = await until(() => app.hub.evaluate(() => document.querySelector('.home-file[data-program="jdvector"] .home-file-name')?.textContent || ''), 10000);
    check(row === 'Plate.jdv', `Home's file list has it, badged AlmostVector (${row})`);
    const tile = await app.hub.evaluate(() => { const r = document.querySelector('.home-nav-row[data-program="jdvector"]'); const c = document.querySelector('.home-card-btn[data-start="jdvector"]'); return r && c && [r.querySelector('.home-nav-label').textContent, c.querySelector('.home-card-sub').textContent, !!r.querySelector('.jd-dot.on'), document.querySelector('.home-file[data-program="jdvector"] .home-badge')?.textContent]; });
    check(tile && tile[0] === 'AlmostVector' && /DXF with true arcs/.test(tile[1] || '') && tile[2] === true && tile[3] === 'AlmostVector', `the program row, its Start card and the file's badge: ${JSON.stringify(tile)}`);
    const recent = JSON.parse(fs.readFileSync(path.join(app.dir, 'jdvector', 'recent.json'), 'utf8'));
    check(recent[0].path === plateFile, 'recent.json is in userData\\jdvector');
    check(JSON.parse(fs.readFileSync(path.join(app.dir, 'jdvector', 'prefs.json'), 'utf8')) && true, 'prefs.json is in userData\\jdvector');

    // an unsaved change in the tab showing, then another tab shows: the autosave copy is written now; Don't Save's discard takes it away
    await app.hub.evaluate(() => window.jdhub.open('jdvector'));
    await vec.evaluate((it) => window.jdvector.run('object.add', { items: [{ ...it, id: 'p10', name: 'Slot 2' }] }), rectItem);
    await app.hub.evaluate(() => window.jdhub.open('jdcad'));
    const adir = path.join(app.dir, 'jdvector', 'autosave');
    const copy = await until(() => fs.existsSync(adir) && fs.readdirSync(adir).filter((n) => n.endsWith('.jdv')).length === 1, 15000);
    check(!!copy, `another tab showing writes AlmostVector's recovery copy (${fs.existsSync(adir) ? fs.readdirSync(adir) : 'no folder'})`);
    // the dirty question the close flow asks answers with the drawing's name
    const dirty = await vec.evaluate(() => window.__almostProgram.dirtyNames());
    check(dirty.length === 1 && /Plate/.test(dirty[0]), `the program says what is unsaved (${JSON.stringify(dirty)})`);
    await vec.evaluate(() => window.__almostProgram.recovery('discard'));
    const cleared = await until(() => fs.readdirSync(adir).filter((n) => n.endsWith('.jdv')).length === 0, 8000);
    check(!!cleared, "the discard (Don't Save) takes the recovery copy away");
    // save, then a clean close: no question, the tab goes, the page is gone
    await app.hub.evaluate(() => window.jdhub.open('jdvector'));
    check(await vec.evaluate(() => window.jdvector.save()), 'saved again');
    await app.hub.evaluate(() => window.jdhub.close('jdvector'));
    const gone = await until(async () => !(await app.state()).tabs.includes('jdvector'), 8000);
    check(!!gone && !app.ctx.pages().some((p) => /jdvector\/index\.html/.test(p.url()) && !p.isClosed()), 'a clean close needs no question: the tab and its page are gone');
    // reopen from Home's recent row: the drawing opens
    await app.hub.evaluate(() => window.jdhub.home());
    await app.hub.click('.home-file[data-program="jdvector"]');
    const vec2 = await app.pageOf(/^app:\/\/jdcad\/jdvector\/index\.html/);
    await vec2.waitForFunction(() => !!window.jdvector, null, { timeout: 60000 });
    const again = await until(async () => { const p = await vecState(app); return /Plate/.test(p.title) ? p.title : null; }, 30000);
    check(!!again, `a click on the recent row opens the drawing again (${again})`);
    check(pageErrors(app).length === 0, `no page errors (${pageErrors(app).slice(0, 3).join(' | ')})`);
    await quit(app);
  }

  // ── 2. the tile on a fresh start, and a .svg by a second launch ──
  {
    const dir = fs.mkdtempSync(path.join(work, 'profile-'));
    fs.writeFileSync(path.join(dir, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
    const app = await launch([], { dir });
    await afterSplash(app);
    await app.hub.waitForFunction(() => document.querySelectorAll('.home-nav-row[data-program]').length === 5, null, { timeout: 30000 });
    await app.hub.click('.home-nav-row[data-program="jdvector"]');
    const vec = await app.pageOf(/^app:\/\/jdcad\/jdvector\/index\.html/);
    await vec.waitForFunction(() => !!window.jdvector, null, { timeout: 60000 });
    const s = await app.state();
    check(s.active === 'jdvector' && s.tabs.includes('jdvector'), `the tile opens the tab: [${s.tabs}], showing ${s.active}`);
    const second = await launch([svgFile], { cdp: false, dir });
    await until(() => second.exit !== null, 20000);
    check(second.exit === 0, `a second launch with a .svg hands it over and quits (exit ${second.exit})`);
    const opened = await until(async () => { const p = await vecState(app); return /Cover/.test(p.title) ? p.title : null; }, 30000);
    check(!!opened, `the .svg opens in AlmostVector as an untitled-from-file drawing (${opened})`);
    check(pageErrors(app).length === 0, `no page errors (${pageErrors(app).slice(0, 3).join(' | ')})`);
    await quit(app);
  }

  // ── 3. the standalone's settings are copied once (AlmostVector's own folder), never overwritten ──
  {
    const old = path.join(work, 'old JD Vector');
    fs.mkdirSync(path.join(old, 'autosave'), { recursive: true });
    fs.writeFileSync(path.join(old, 'prefs.json'), JSON.stringify({ jdvector: { lastDir: work } }));
    fs.writeFileSync(path.join(old, 'recent.json'), JSON.stringify([{ path: plateFile, name: 'Plate.jdv', time: 1 }]));
    fs.writeFileSync(path.join(old, 'window-state.json'), '{}');
    const dir = fs.mkdtempSync(path.join(work, 'profile-'));
    fs.writeFileSync(path.join(dir, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
    const saved = process.env.JDCAD_MIGRATE_VECTOR_FROM;
    process.env.JDCAD_MIGRATE_VECTOR_FROM = old;
    const app = await launch([], { dir });
    if (saved === undefined) delete process.env.JDCAD_MIGRATE_VECTOR_FROM; else process.env.JDCAD_MIGRATE_VECTOR_FROM = saved;
    await afterSplash(app);
    const nd = path.join(dir, 'jdvector');
    check(fs.existsSync(path.join(nd, 'prefs.json')) && fs.existsSync(path.join(nd, 'recent.json')) && !fs.existsSync(path.join(nd, 'window-state.json')), `prefs and recent copied, window-state left (${fs.existsSync(nd) ? fs.readdirSync(nd) : 'none'})`);
    check(fs.existsSync(path.join(old, 'prefs.json')), 'the standalone folder is left as it was');
    const row = await until(() => app.hub.evaluate(() => document.querySelector('.home-file[data-program="jdvector"] .home-file-name')?.textContent || ''), 10000);
    check(row === 'Plate.jdv', `Home lists the copied recent file (${row})`);
    await quit(app);
  }
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  for (const a of running) console.log(a.log.slice(-1500));
} finally {
  for (const a of running) if (a.exit === null) { try { a.proc.kill('SIGKILL'); } catch { /* gone */ } }
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
