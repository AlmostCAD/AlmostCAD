// The hub's command palette (Ctrl+K) through real Electron (throw-away profile, made-up files):
//   - it opens over the program showing (the strip's search button, as Ctrl+K: the shell self-test presses the real key),
//     on top of the program's view, with the keyboard in its search box
//   - AlmostCAD: commands found by their words and by the shop's (drill -> Hole), where each lives, its keys; a sketch
//     command greyed with why; a command of another workspace runs there (RENDER's Scene Settings); Enter runs; the
//     picks come back as Recent, kept in hub.json
//   - AlmostPDF: its tools by their ribbon place, Undo greyed with "Nothing to undo", a tool picked
//   - AlmostTakeoff: Accept greyed until a row is picked, Open Drawing Set… ready
//   - Switch To and Open Recent: a program and a recent design opened from it; over Home only those
//   - keyboard only: ↓ / Tab / Esc; no page errors
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-palette.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { Doc } = await import('../src/doc/document.js');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-palette-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-palette-work-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

// a recent design and a PDF
const d = new Doc();
d.data.name = 'Quayside Plate';
const DESIGN = path.join(work, 'Quayside Plate.ac3d');
fs.writeFileSync(DESIGN, d.serialize());
const PDF = path.join(work, 'Sample Set.pdf');
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'), PDF);
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));
fs.writeFileSync(path.join(profile, 'recent.json'), JSON.stringify([{ path: DESIGN, name: 'Quayside Plate.ac3d', time: Date.now() }]));

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (x) => { log += x; });
proc.stderr.on('data', (x) => { log += x; });

let browser = null;
const logs = [];
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const watch = (p) => {
    p.emulateMedia({ colorScheme: 'no-override' }).catch(() => {});
    p.on('console', (m) => { if (m.type() === 'error') logs.push(`[${p.url().slice(0, 40)}] ${m.text()}`); });
    p.on('pageerror', (e) => logs.push(`[pageerror ${p.url().slice(0, 40)}] ${e.message}`));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())) || null, ms);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  const state = () => hub.evaluate(() => window.jdhub.state());
  await until(async () => !(await state()).loading, 90000);
  await cad.waitForFunction(() => window.jdcad?.doc, null, { timeout: 60000 });

  let pal = null;
  /** Opens the palette (the strip's button) and waits for its rows. */
  const open = async () => {
    await hub.evaluate(() => window.jdhub.palette());
    pal = pal || await pageOf(/^app:\/\/jdcad\/palette\.html/, 20000);
    await until(async () => (await state()).palette, 10000);
    await pal.waitForFunction(() => window.palette && document.activeElement?.tagName === 'INPUT', null, { timeout: 10000 });
    await sleep(150);
  };
  const ps = () => pal.evaluate(() => window.palette.state());
  const type = async (q) => { await pal.fill('input', q); await sleep(120); return ps(); };
  const row = (s, label) => s.rows.find((r) => r.label === label);

  // ── over AlmostCAD ──
  await hub.evaluate(() => window.jdhub.open('jdcad'));
  await until(async () => (await state()).active === 'jdcad', 10000);
  await open();
  let s = await ps();
  check(s.program === 'jdcad' && s.heads.includes('Switch To') && s.heads.includes('Open Recent'), `it opens over AlmostCAD: ${s.heads.join(', ')} with nothing typed`);
  check(s.rows.some((r) => r.label === 'Quayside Plate.ac3d' && r.kind === 'file'), 'the recent design is under Open Recent');
  check(s.rows.some((r) => r.label === 'Switch to AlmostCAD' && !r.enabled) && s.rows.some((r) => r.label === 'Open AlmostPDF' && r.enabled), 'Switch To: the program showing is greyed, the others open');
  s = await type('extrud');
  const ex = row(s, 'Extrude');
  check(s.heads[0] === 'Commands' && s.rows[0].label === 'Extrude' && ex.enabled && ex.sub === 'DESIGN › SOLID › CREATE' && ex.keys === 'E', `typed "extrud": Extrude first, where it lives and its key (${JSON.stringify(ex)})`);
  s = await type('drill');
  check(s.rows.some((r) => r.label === 'Hole'), `the shop's word finds it: "drill" -> Hole (${s.rows.slice(0, 4).map((r) => r.label)})`);
  s = await type('line');
  const ln = row(s, 'Line');
  check(ln && !ln.enabled && /inside a sketch/.test(ln.sub), `a sketch command is greyed with why (${JSON.stringify(ln)})`);
  // keyboard: ↓ and Tab move, Enter on a greyed row says why and runs nothing
  const at0 = s.at;
  await pal.keyboard.press('ArrowDown');
  await pal.keyboard.press('Tab');
  s = await ps();
  check(s.at === (at0 + 2) % s.rows.length, `↓ and Tab move down the rows (${at0} -> ${s.at} of ${s.rows.length})`);
  const lineAt = s.rows.findIndex((r) => r.label === 'Line');
  await pal.evaluate((i) => { for (let k = 0; k < 200 && window.palette.state().at !== i; k++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' })); }, lineAt);
  await pal.keyboard.press('Enter');
  s = await ps();
  check(/^Line: Works inside a sketch/.test(s.msg) && (await state()).palette, `Enter on a greyed row says why at the foot and stays (${s.msg})`);
  // a run: "options" finds Preferences (the synonym), "prefer" puts it first, Enter
  s = await type('options');
  check(s.rows.slice(0, 3).some((r) => r.label === 'Preferences'), `"options" -> Preferences (${s.rows.slice(0, 3).map((r) => r.label)})`);
  s = await type('prefer');
  check(s.rows[0]?.label === 'Preferences' && s.rows[0].keys === 'Ctrl+,', `"prefer" -> Preferences first, with its keys (${JSON.stringify(s.rows[0])})`);
  await pal.keyboard.press('Enter');
  await cad.waitForSelector('.modal .mh-title', { timeout: 10000 });
  const t1 = await cad.evaluate(() => document.querySelector('.modal .mh-title').textContent);
  check(/PREFERENCES/i.test(t1) && !(await state()).palette, `Enter ran it in AlmostCAD and the palette went (${t1})`);
  check(await cad.evaluate(() => document.hasFocus()), 'AlmostCAD has the keyboard again');
  await cad.keyboard.press('Escape');
  await cad.waitForFunction(() => !document.querySelector('.modal'), null, { timeout: 5000 });
  // another workspace's command: RENDER's Scene Settings
  await open();
  s = await type('scene settings');
  const sc = row(s, 'Scene Settings');
  check(sc && sc.enabled && /RENDER › .* \(shows RENDER\)$/.test(sc.sub), `a RENDER command from DESIGN: not greyed, says it shows RENDER (${JSON.stringify(sc)})`);
  await pal.keyboard.press('Enter');
  await cad.waitForFunction(() => window.jdcad.workspace === 'render' && !!document.querySelector('.cmd-dialog, .fpanel'), null, { timeout: 15000 }).catch(() => {});
  check(await cad.evaluate(() => window.jdcad.workspace === 'render'), 'it ran in RENDER (the workspace shows)');
  await cad.keyboard.press('Escape');
  await cad.evaluate(() => window.jdcad.setWorkspace('design'));
  // recent picks
  await open();
  s = await ps();
  const recentRows = s.rows.slice(0, s.heads[0] === 'Recent' ? 2 : 0).map((r) => r.label);
  check(s.heads[0] === 'Recent' && JSON.stringify(recentRows) === '["Scene Settings","Preferences"]', `the picks come back first, newest first (${recentRows})`);
  const memo = JSON.parse(fs.readFileSync(path.join(profile, 'hub.json'), 'utf8')).palette;
  check(JSON.stringify(memo?.recent?.jdcad?.slice(0, 2)) === '["jdcad:render/sceneSettings","jdcad:prefs"]' || (memo?.recent?.jdcad?.length === 2), `kept in hub.json (${JSON.stringify(memo)})`);
  await pal.keyboard.press('Escape');
  check(!!(await until(async () => !(await state()).palette, 5000)), 'Esc closes it');

  // ── Open Recent and Switch To ──
  await open();
  await type('quayside');
  await pal.keyboard.press('Enter');
  if (!check(!!(await until(() => cad.evaluate(() => window.jdcad.doc.name === 'Quayside Plate'), 15000)), 'Open Recent: the design opens in AlmostCAD')) console.log('debug', JSON.stringify(await state()), await cad.evaluate(() => JSON.stringify({ name: window.jdcad.doc.name, dirty: window.jdcad.doc.dirty, modal: document.querySelector('.modal')?.textContent })), JSON.stringify(await ps()));
  await open();
  s = await type('pdf');
  check(s.rows[0]?.label === 'Open AlmostPDF', `"pdf" -> Open AlmostPDF (${s.rows[0]?.label})`);
  await pal.keyboard.press('Enter');
  check(!!(await until(async () => (await state()).active === 'jdpdf', 15000)), 'Switch To: AlmostPDF opens and shows');
  const pdf = await pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/, 30000);
  await pdf.waitForFunction(() => window.jdpdf?.workspace, null, { timeout: 30000 });
  // (0.112) handed over by the hub, as a double-click or Home's row does: the page reads only files it was given
  await hub.evaluate((p) => window.jdhub.open('jdpdf', { file: p }), PDF);
  await pdf.waitForFunction(() => window.jdpdf.workspace.docs.length === 1, null, { timeout: 30000 });

  // ── over AlmostPDF ──
  await open();
  s = await type('cloud');
  const cl = row(s, 'Cloud');
  check(s.program === 'jdpdf' && cl && cl.enabled && cl.sub === 'MARKUP › SHAPES', `AlmostPDF's Cloud, where it lives (${JSON.stringify(cl)})`);
  s = await type('undo');
  const un = row(s, 'Undo');
  check(un && !un.enabled && un.sub === 'Nothing to undo' && un.keys === 'Ctrl+Z', `Undo greyed with why (${JSON.stringify(un)})`);
  s = await type('cloud');
  await pal.keyboard.press('Enter');
  check(!!(await until(() => pdf.evaluate(() => window.jdpdf.workspace.tool?.id === 'cloud'), 5000)), 'Enter picked the Cloud tool');

  // ── over AlmostTakeoff ──
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  const tk = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/, 30000);
  await tk.waitForFunction(() => window.jdtakeoff, null, { timeout: 30000 });
  await until(async () => (await state()).active === 'takeoff', 10000);
  await open();
  s = await type('accept');
  const ac = row(s, 'Accept');
  check(s.program === 'takeoff' && ac && !ac.enabled && /Pick a row/.test(ac.sub) && ac.keys === 'A', `AlmostTakeoff's Accept greyed until a row is picked (${JSON.stringify(ac)})`);
  s = await type('open drawing');
  check(row(s, 'Open Drawing Set…')?.enabled && row(s, 'Open Drawing Set…')?.sub === 'READ', 'Open Drawing Set… is ready, in READ');
  await pal.keyboard.press('Escape');

  // ── over Home ──
  await hub.evaluate(() => window.jdhub.home());
  await open();
  s = await ps();
  check(s.program === 'home' && !s.heads.includes('Commands') && !s.heads.includes('Recent') && s.heads.includes('Switch To'), `over Home: programs and files only (${s.heads})`);
  await pal.keyboard.press('Escape');

  const pageErrors = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED/.test(l));
  check(pageErrors.length === 0, `no page errors (${pageErrors.slice(0, 5).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(log.slice(-3000));
} finally {
  await browser?.close().catch(() => {});
  proc.kill('SIGKILL');
  await sleep(500);
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
