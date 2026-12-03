// (c132) AlmostCAM on its new engine (Rust, a preview) through real Electron (throw-away profile): Preferences > Duct offers
// "AlmostCAM engine: Classic / New (preview)" because this copy carries the engine (a Linux build of `almostcam serve` and a copy
// of the page's ui/ folder, laid out as the installer lays out resources/almostcam-rs/); with New (preview) picked and no
// AlmostCAM folder on this PC, the AlmostCAM tab starts the carried engine with its files in the user's folders (the same ones
// the carried classic program uses), says "(Preview)", shows the page, generates a made-up job and lists its files; closing the
// tab stops the engine. The classic path is tested by electron-hub / electron-work / flow8 as before.
//   ALMOSTCAM_RS_BIN=<almostcam built for Linux> ALMOSTCAM_RS_UI=<the page's ui folder> \
//     xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-almostcam-rs.mjs        (without them: SKIP)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const BIN = process.env.ALMOSTCAM_RS_BIN ? path.resolve(process.env.ALMOSTCAM_RS_BIN) : '';
const UI = process.env.ALMOSTCAM_RS_UI ? path.resolve(process.env.ALMOSTCAM_RS_UI) : '';
if (!BIN || !UI || !fs.existsSync(BIN) || !fs.existsSync(path.join(UI, 'index.html'))) {
  console.log('SKIP the new AlmostCAM engine is not given (ALMOSTCAM_RS_BIN=<almostcam> ALMOSTCAM_RS_UI=<the page\'s ui folder>)');
  process.exit(0);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
/** GET /api/options -> { status, server } (the Server header names the program that answers), or null. */
const options = async (port) => { try { const r = await fetch(`http://127.0.0.1:${port}/api/options`); return { status: r.status, server: r.headers.get('server') || '' }; } catch { return null; } };

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-camrs-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-camrs-home-')); // HOME: no AlmostCAM folder here, so the carried engine runs
const docs = path.join(profile, 'Documents');
const JD_PORT = await freePort();
const JOB = 'E2E-77'; // a made-up job number
// AlmostCAD's own settings as Preferences' OK writes them: AlmostCAM on the test port, on the new engine
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark', jductcamPort: JD_PORT, jductcamEngine: 'preview' }));
// what the installer carries (resources/almostcam-rs/almostcam.exe + ui/ on Windows): the Linux build and a copy of the page
const res = path.join(work, 'resources');
const rsDir = path.join(res, 'almostcam-rs');
fs.mkdirSync(rsDir, { recursive: true });
fs.copyFileSync(BIN, path.join(rsDir, 'almostcam'));
fs.chmodSync(path.join(rsDir, 'almostcam'), 0o755);
fs.cpSync(UI, path.join(rsDir, 'ui'), { recursive: true });

/** The engine's process started from this test's copy (for the clean-up: killed by its id). */
const enginePids = () => fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)).filter((d) => {
  try { return fs.readFileSync(`/proc/${d}/cmdline`, 'utf8').startsWith(path.join(rsDir, 'almostcam')); } catch { return false; }
}).map(Number);

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], {
  env: { ...process.env, JDCAD_USER_DATA: profile, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config'), JDCAD_DOCUMENTS_DIR: docs, JDCAD_ALMOSTCAM_RESOURCES: res },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
proc.stdout.on('data', (d) => { log += d; });
proc.stderr.on('data', (d) => { log += d; });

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
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())), ms);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  check(!!hub && !!cad, 'the hub page and AlmostCAD\'s page');
  const state = () => hub.evaluate(() => window.jdhub.state());
  await hub.waitForFunction(() => document.querySelector('#hub-home.on') && document.querySelectorAll('.home-nav-row[data-program]').length === 5, null, { timeout: 90000 });
  check(!!(await until(async () => !(await state()).loading, 90000)), 'AlmostCAD is ready');

  // ── Preferences > Duct: the engine choice is offered (this copy carries the engine) and shows the saved one ──
  const info = await cad.evaluate(() => window.jdcadHost.appInfo());
  check(info.almostcamNew === true && info.almostcamEngineDefault === 'classic', `app:info: the new engine is carried, the classic one is the default (${info.almostcamNew}, ${info.almostcamEngineDefault})`);
  await cad.evaluate(() => { window.jdcad.runCommand('prefs'); });
  await cad.waitForSelector('.modal .prefs-nav', { timeout: 10000 });
  await cad.evaluate(() => [...document.querySelectorAll('.modal .prefs-nav > div')].find((d) => d.textContent.trim() === 'Duct').click());
  const row = await until(() => cad.evaluate(() => {
    const r = [...document.querySelectorAll('.modal .prefs-page .drow')].find((x) => x.querySelector('label')?.textContent === 'AlmostCAM engine');
    const s = r?.querySelector('select');
    return s ? { value: s.value, options: [...s.options].map((o) => [o.value, o.textContent]) } : null;
  }), 10000);
  check(!!row && row.value === 'preview' && JSON.stringify(row.options) === '[["classic","Classic"],["preview","New (preview)"]]', `Duct > AlmostCAM engine: Classic / New (preview), New picked (${JSON.stringify(row)})`);
  await cad.evaluate(() => [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === 'Cancel').click());

  // ── the AlmostCAM tab: the carried engine starts, with its files in the user's folders ──
  await hub.evaluate(() => window.jdhub.open('jductcam'));
  const st = await until(async () => { const p = (await state()).programs.find((x) => x.id === 'jductcam'); return ['running', 'error', 'missing', 'stopped'].includes(p.state) ? p : null; }, 40000);
  check(st && st.state === 'running', `AlmostCAM starts on the new engine (${st?.state}${st?.detail ? `: ${st.detail}` : ''})`);
  check(st && st.name === 'AlmostCAM (Preview)', `its tab says it is the preview (${st?.name})`);
  const tab = await hub.evaluate(() => document.querySelector('.doc-tab[data-program="jductcam"]')?.textContent.replace(/\s+/g, ' ').trim());
  check(/AlmostCAM \(Preview\)/.test(tab || ''), `the tab strip reads it (${tab})`);
  const o = await options(JD_PORT);
  check(!!o && o.status === 200 && /^AlmostCAM\/\d/.test(o.server), `the new engine answers on its port (${o?.status}, ${o?.server})`);
  check(enginePids().length === 1, `one process of the carried engine (${enginePids().join(', ')})`);
  check(fs.existsSync(path.join(profile, 'almostcam', 'logs', 'almostcam.log')), 'its log in the hub\'s settings folder (userData/almostcam, as the carried classic program\'s)');
  check(!fs.existsSync(path.join(rsDir, 'logs')) && !fs.existsSync(path.join(rsDir, 'jobs')), 'nothing written in its install folder');

  // ── the page loads ──
  const page = await pageOf(new RegExp(`^http://127\\.0\\.0\\.1:${JD_PORT}/`), 20000);
  check(!!page, 'the AlmostCAM page is in its tab');
  await page.waitForFunction(() => document.querySelector('#jd-jobno') && [...document.querySelectorAll('button')].some((b) => /GENERATE JOB/.test(b.textContent) && b.offsetParent), null, { timeout: 30000 });
  check(true, 'the page shows its job number and GENERATE JOB');

  // ── a made-up job generated, its files listed ──
  await page.fill('#jd-jobno', JOB);
  await page.press('#jd-jobno', 'Tab');
  await sleep(800);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /GENERATE JOB/.test(b.textContent) && b.offsetParent).click());
  const jobDir = path.join(docs, 'AlmostCAM', JOB);
  const files = await until(() => {
    const names = fs.existsSync(jobDir) ? fs.readdirSync(jobDir) : [];
    return names.includes(`${JOB}-report.txt`) && names.includes(`${JOB}-job.json`) && names.includes(`${JOB}-labels.pdf`) ? names : null;
  }, 60000, 300);
  check(!!files, `GENERATE JOB writes the job's folder in Documents/AlmostCAM (${(files || []).length} files: ${(files || []).filter((n) => !/\.cnc$/.test(n)).join(', ')})`);
  check(!!files && files.some((n) => /\.dxf$/.test(n)) && files.filter((n) => /\.cnc$/.test(n)).length >= 1, 'with its cut programs and DXF');
  await page.locator('text=JOB FILES').first().click();
  const listed = await until(() => page.evaluate((job) => {
    const t = document.body.innerText;
    return t.includes(`${job}-report.txt`) && t.includes(`${job}-labels.pdf`) && t.includes(`${job}-job.json`) ? t.split('\n').filter((l) => l.includes(`${job}-`)).length : 0;
  }, JOB), 20000);
  check(!!listed, `Job Files lists them (${listed} rows)`);

  // ── closing the tab stops the engine ──
  await hub.evaluate(() => window.jdhub.close('jductcam'));
  check(!!(await until(async () => !(await options(JD_PORT)), 12000, 200)), 'closing its tab stops the engine (its port is free)');
  check(!!(await until(() => enginePids().length === 0, 6000, 200)), 'and its process is gone');

  // ── (c136) Classic picked on a PC with nothing to run it from (no AlmostCAM folder, no classic program carried: the home
  // installer on another PC): the tab starts the new engine instead of showing nothing ──
  await cad.evaluate(() => { window.jdcad.runCommand('prefs'); });
  await cad.waitForSelector('.modal .prefs-nav', { timeout: 10000 });
  await cad.evaluate(() => [...document.querySelectorAll('.modal .prefs-nav > div')].find((d) => d.textContent.trim() === 'Duct').click());
  const picked = await until(() => cad.evaluate(() => {
    const r = [...document.querySelectorAll('.modal .prefs-page .drow')].find((x) => x.querySelector('label')?.textContent === 'AlmostCAM engine');
    const s = r?.querySelector('select');
    if (!s) return null;
    s.value = 'classic'; s.dispatchEvent(new Event('change', { bubbles: true }));
    return s.value;
  }), 10000);
  await cad.evaluate(() => [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === 'OK').click());
  const savedEngine = await until(() => { try { const j = JSON.parse(fs.readFileSync(path.join(profile, 'prefs.json'), 'utf8')); return j.jductcamEngine === 'classic' ? j.jductcamEngine : null; } catch { return null; } }, 10000, 200);
  check(picked === 'classic' && savedEngine === 'classic', `Classic picked and saved (${picked}, ${savedEngine})`);
  await hub.evaluate(() => window.jdhub.open('jductcam'));
  const fb = await until(async () => { const p = (await state()).programs.find((x) => x.id === 'jductcam'); return ['running', 'error', 'missing', 'stopped'].includes(p.state) ? p : null; }, 40000);
  check(fb && fb.state === 'running' && fb.name === 'AlmostCAM (Preview)', `with no classic engine here, the tab starts the new one (${fb?.state}, ${fb?.name}${fb?.detail ? `: ${fb.detail}` : ''})`);
  check(!!(await until(async () => { const o2 = await options(JD_PORT); return o2 && o2.status === 200 && /^AlmostCAM\/\d/.test(o2.server); }, 20000, 300)), 'and it answers on its port');
  await hub.evaluate(() => window.jdhub.close('jductcam'));
  check(!!(await until(() => enginePids().length === 0, 12000, 200)), 'closing the tab stops it again');

  check(logs.length === 0, `no console errors${logs.length ? `: ${logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (err) {
  check(false, `suite error: ${err.message}`);
  console.log(log.slice(-2000));
} finally {
  try { await browser?.close(); } catch { /* */ }
  try { proc.kill('SIGKILL'); } catch { /* */ }
  for (const pid of enginePids()) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
  await sleep(800);
  for (const dir of [profile, work]) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log(`(the temp folder ${dir} stays: ${e.code})`); } }
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASS');
process.exit(failed ? 1 : 0);
