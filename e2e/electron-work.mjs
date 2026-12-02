// The work version through real Electron (throw-away profile, JDCAD_EDITION=work as the installer's --edition work bakes
// in): cloud AI switched off for good - no endpoint file, no bridge script copied out, Claude Desktop's settings left
// byte for byte (even with the refresh forced), the switch and Add to Claude Desktop refused, Preferences > AI Control
// locked off; Home says "work version" (About too: test/edition.test.mjs); and AlmostCAM started from the program the installer carries (a
// stand-in here) when the PC has no AlmostCAM folder: its files in the user's folders, stopped when its tab closes.
// (0.87.0) and AlmostTakeoff open: still no endpoint for AI control to reach it by.
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-work.mjs       (needs `node build.mjs` first)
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
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-work-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-work-home-'));
const xdg = path.join(profile, 'xdg'); // Electron's appData on Linux: where it looks for Claude Desktop's settings
const docs = path.join(profile, 'Documents');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const options = async (port) => { try { const r = await fetch(`http://127.0.0.1:${port}/api/options`); return r.ok ? await r.json() : null; } catch { return null; } };

const JD_PORT = await freePort();
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark', jductcamPort: JD_PORT }));
// Claude Desktop on this PC with an older AlmostCAD entry: a home copy (AI control on) would rewrite it
const claudeCfg = path.join(xdg, 'Claude', 'claude_desktop_config.json');
fs.mkdirSync(path.dirname(claudeCfg), { recursive: true });
const cfgText = `${JSON.stringify({ mcpServers: { jdcad: { command: '/old/JDCAD.exe', args: ['/old/jdcad-mcp.cjs'] }, other: { command: 'x' } } }, null, 2)}\n`;
fs.writeFileSync(claudeCfg, cfgText);
// the program the installer carries (resources/almostcam/JDuctCAM.exe on Windows): a stand-in that runs the test server
const res = path.join(work, 'resources');
fs.mkdirSync(path.join(res, 'almostcam'), { recursive: true });
const mock = path.join(ROOT, 'e2e', 'fixtures', 'mock-jductcam', 'ductcam_ui.py');
const carried = path.join(res, 'almostcam', 'JDuctCAM');
fs.writeFileSync(carried, `#!/bin/sh\nexec python3 "${mock}" "$@"\n`);
fs.chmodSync(carried, 0o755);

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], {
  env: {
    ...process.env, JDCAD_USER_DATA: profile, HOME: work, XDG_CONFIG_HOME: xdg, JDCAD_DOCUMENTS_DIR: docs,
    JDCAD_EDITION: 'work', JDCAD_REFRESH_CLAUDE_CONFIG: '1', JDCAD_ALMOSTCAM_RESOURCES: res,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
proc.stdout.on('data', (d) => { log += d; });
proc.stderr.on('data', (d) => { log += d; });

let browser = null;
const logs = [];
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD (work version) started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const watch = (p) => {
    p.emulateMedia({ colorScheme: 'no-override' }).catch(() => {});
    p.on('console', (m) => { if (m.type() === 'error') logs.push(`[${p.url().slice(0, 40)}] ${m.text()}`); });
    p.on('pageerror', (e) => logs.push(`[pageerror ${p.url().slice(0, 40)}] ${e.message}`));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => {
    for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(150)) { const p = ctx.pages().find((x) => re.test(x.url())); if (p) return p; }
    return null;
  };
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  check(!!hub && !!cad, 'the hub page and AlmostCAD\'s page');
  const state = () => hub.evaluate(() => window.jdhub.state());
  await hub.waitForFunction(() => document.querySelector('#hub-home.on') && document.querySelectorAll('.home-nav-row[data-program]').length === 5, null, { timeout: 90000 });
  let loading = true;
  for (let i = 0; i < 600 && loading; i++) { loading = (await state()).loading; if (loading) await sleep(150); }
  check(!loading, 'AlmostCAD is ready');
  const s0 = await state();
  const foot = await hub.evaluate(() => document.querySelector('.home-ver').textContent);
  check(s0.edition === 'work' && /\(work version\)/.test(foot), `Home says which copy this is (${foot.replace(/\s+/g, ' ').trim().slice(0, 80)})`);
  await sleep(1500); // what a home copy does at start (the endpoint, the bridge script, Claude Desktop's entry) is done by now

  // ── cloud AI: nothing listens, nothing copied out, Claude Desktop left alone ──
  check(!fs.existsSync(path.join(profile, 'automation.json')), 'no AI control endpoint: its file was never written');
  check(!fs.existsSync(path.join(profile, 'mcp')), 'the bridge script was never copied out of the app');
  check(fs.readFileSync(claudeCfg, 'utf8') === cfgText, 'Claude Desktop\'s settings are byte for byte as they were (the refresh forced on)');
  check(!fs.readdirSync(path.dirname(claudeCfg)).some((n) => /jdcad-backup/.test(n)), 'no backup of them was made either (they were never written)');
  check(/AI control: switched off in the work version/.test(log), 'the log says why');
  const ai = await cad.evaluate(async () => {
    const st = await window.jdcadHost.automationStatus();
    const on = await window.jdcadHost.automationSetEnabled(true).then(() => 'turned on', (e) => e.message);
    const add = await window.jdcadHost.automationInstallClaude().then(() => 'added', (e) => e.message);
    const info = await window.jdcadHost.appInfo();
    return { st, on, add, edition: info.edition };
  });
  check(ai.st.locked === true && ai.st.available === false && ai.st.enabled === false && !('claude' in ai.st) && !('bridge' in ai.st), `the status: locked off, no Claude Desktop files read (${JSON.stringify(ai.st)})`);
  check(/Switched off in the work version of AlmostCAD/.test(ai.on), `turning it on is refused (${ai.on})`);
  check(/Switched off in the work version of AlmostCAD/.test(ai.add), `Add to Claude Desktop is refused (${ai.add})`);
  check(ai.edition === 'work', 'the pages are told it is the work version');
  check(!fs.existsSync(path.join(profile, 'automation.json')) && fs.readFileSync(claudeCfg, 'utf8') === cfgText, 'still nothing written after those calls');

  // ── Preferences > AI Control: locked off ──
  await cad.evaluate(() => { window.jdcad.runCommand('prefs'); });
  await cad.waitForSelector('.modal .prefs-nav', { timeout: 10000 });
  await cad.evaluate(() => [...document.querySelectorAll('.modal .prefs-nav > div')].find((d) => d.textContent.trim() === 'AI Control').click());
  await cad.waitForFunction(() => [...document.querySelectorAll('.modal .prefs-page .drow')].some((r) => /work version/.test(r.textContent)), null, { timeout: 10000 }).catch(() => {});
  const page = await cad.evaluate(() => {
    const cb = document.querySelector('.modal .prefs-page label.chk input');
    return {
      checked: cb?.checked, disabled: cb?.disabled, label: document.querySelector('.modal .prefs-page label.chk')?.textContent,
      rows: [...document.querySelectorAll('.modal .prefs-page .drow')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      buttons: [...document.querySelectorAll('.modal .prefs-page button')].map((b) => b.textContent.trim()),
    };
  });
  check(page.checked === false && page.disabled === true, `the switch is off and cannot be turned on (${page.label})`);
  check(page.rows.some((r) => /^Status\s*Off · Switched off in the work version of AlmostCAD$/.test(r)), `Status says why (${page.rows.join(' | ')})`);
  check(page.rows.some((r) => /Not used: cloud AI cannot reach this copy/.test(r)), 'Claude Desktop: not used');
  check(!page.buttons.some((b) => /Add to Claude Desktop/.test(b)), `no Add to Claude Desktop button (${page.buttons.join(', ')})`);
  await cad.evaluate(() => [...document.querySelectorAll('.modal .modal-foot button, .modal button')].find((b) => b.textContent.trim() === 'OK').click());
  await sleep(500);
  check(!fs.existsSync(path.join(profile, 'automation.json')), 'OK on Preferences starts nothing');
  // ── (0.87.0) AI control of AlmostTakeoff: the work version has no endpoint to reach it by, whatever is opened ──
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  const tkPage = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/, 30000);
  check(!!tkPage, 'AlmostTakeoff opens in the work version (the person reads drawing sets as ever)');
  await sleep(1500);
  check(!fs.existsSync(path.join(profile, 'automation.json')) && !fs.existsSync(path.join(profile, 'mcp')), 'with AlmostTakeoff open there is still no endpoint file (no automation.json port) and no bridge script: no AI can reach it');
  check(!fs.existsSync(path.join(profile, 'jdtakeoff', 'ai-sets.json')), 'and no question "Let AI read ...?" was ever asked or answered');
  check(await tkPage.evaluate(() => !document.querySelector('.jp-dlg')), 'no such dialog is on its screen');
  await hub.evaluate(() => window.jdhub.close('takeoff'));
  await sleep(500);
  // ── AlmostCAM from the carried program: no AlmostCAM folder on this PC ──
  await hub.evaluate(() => window.jdhub.open('jductcam'));
  let st = null;
  for (let i = 0; i < 200; i++) { st = (await state()).programs.find((p) => p.id === 'jductcam'); if (['running', 'error', 'missing', 'stopped'].includes(st.state)) break; await sleep(150); }
  check(st.state === 'running', `AlmostCAM starts from the carried program (${st.state}${st.detail ? `: ${st.detail}` : ''})`);
  const o = await options(JD_PORT);
  check(!!o && o.version === 'test', 'it answers on its port');
  check(o && o.data_dir === path.join(profile, 'almostcam') && fs.existsSync(o.data_dir), `its settings, jobs and log in the hub's settings folder (${o?.data_dir})`);
  check(o && o.out_dir === path.join(docs, 'AlmostCAM'), `its cut programs in Documents\\AlmostCAM (${o?.out_dir})`);
  check(o && o.cwd === path.join(profile, 'almostcam'), `it runs in its data folder, not the install folder (${o?.cwd})`);
  await hub.evaluate(() => window.jdhub.close('jductcam'));
  let gone = false;
  for (let i = 0; i < 60 && !gone; i++) { gone = !(await options(JD_PORT)); if (!gone) await sleep(200); }
  check(gone, 'closing its tab stops it');

  check(logs.length === 0, `no console errors${logs.length ? `: ${logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (err) {
  check(false, `suite error: ${err.message}`);
  console.log(log.slice(-2000));
} finally {
  try { await browser?.close(); } catch { /* */ }
  try { proc.kill(); } catch { /* */ }
  await sleep(800);
  // (a temp folder the closing app still writes in is retried, then left: electron-shopdrawing's way)
  for (const dir of [profile, work]) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log(`(the temp folder ${dir} stays: ${e.code})`); } }
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASS');
process.exit(failed ? 1 : 0);
