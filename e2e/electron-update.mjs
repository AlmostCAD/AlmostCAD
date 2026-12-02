// AlmostCAD updates through real Electron (throw-away profile) and a real update feed (tools/feed_server.py serving a made-up
// release one patch above the running version): Home's Check for Updates, the download (electron-updater's NsisUpdater, the sha512 check), the strip's
// mark and Home's banner (What's New / Hide Notes), Restart and Update (in test mode it records the install and quits),
// then a second start: the settings backup, What's New after "the update", the automatic check after start (10 s in
// AlmostCAD, 25 s in this suite),
// Remind Me Tomorrow, and Preferences > Updates (status, a refused folder address, a feed that does not answer).
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-update.mjs     (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
// the made-up release: one patch above the version that runs (a fixed number went stale once AlmostCAD reached it)
const NEW = pkg.version.replace(/^(\d+)\.(\d+)\.(\d+).*$/, (m, a, b, c) => `${a}.${b}.${Number(c) + 1}`);

// ── the update folder: a made-up 3 MB "installer" and its channel file, served with partial downloads ──
const feedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-feed-'));
const exe = crypto.randomBytes(3 * 1024 * 1024);
fs.writeFileSync(path.join(feedDir, `AlmostCAD-Setup-${NEW}.exe`), exe);
const sha512 = crypto.createHash('sha512').update(exe).digest('base64');
fs.writeFileSync(path.join(feedDir, 'latest.yml'), `version: ${NEW}\nfiles:\n  - url: AlmostCAD-Setup-${NEW}.exe\n    sha512: ${sha512}\n    size: ${exe.length}\npath: AlmostCAD-Setup-${NEW}.exe\nsha512: ${sha512}\nreleaseDate: '2026-10-10T12:00:00.000Z'\nreleaseNotes: |-\n  Faster nests on short sheets.\n  AlmostPDF opens big sets quicker.\n`);
// on Linux electron-updater reads <channel>-linux.yml (on Windows latest.yml): the same file under both names here
fs.copyFileSync(path.join(feedDir, 'latest.yml'), path.join(feedDir, 'latest-linux.yml'));
const FEED_PORT = await freePort();
const feed = spawn('python3', [path.join(ROOT, 'tools', 'feed_server.py'), '--dir', feedDir, '--port', String(FEED_PORT)], { stdio: ['ignore', 'pipe', 'pipe'] });
let feedLog = '';
feed.stdout.on('data', (d) => { feedLog += d; });
feed.stderr.on('data', (d) => { feedLog += d; });
for (let i = 0; i < 40 && !/update server/.test(feedLog); i++) await sleep(100);
const FEED = `http://127.0.0.1:${FEED_PORT}/`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-upd-profile-'));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-upd-home-'));
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));

/** One run of AlmostCAD: resolves {proc, browser, ctx, hubPage, cadPage, logs, exited}. */
async function launch({ firstCheck = 25000 } = {}) {
  const CDP = 9400 + Math.floor(Math.random() * 400);
  const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], {
    // (0.77.0) the first automatic check 25 s after start, not 10: a busy machine took longer than 10 s to start, and the
    // suite read an update the check had already found ("starts idle"); the first run's out of the way of Check for
    // Updates' own steps (it found the update again while the banner's What's New was clicked)
    env: { ...process.env, JDCAD_USER_DATA: profile, HOME: home, JDCAD_UPDATE_TEST_FEED: FEED, JDCAD_UPDATE_TEST_DELAY_MS: String(firstCheck) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const run = { proc, log: '', logs: [], exited: false, code: null };
  proc.stdout.on('data', (d) => { run.log += d; });
  proc.stderr.on('data', (d) => { run.log += d; });
  proc.on('exit', (c) => { run.exited = true; run.code = c; });
  for (let i = 0; i < 120 && !run.browser; i++) { await sleep(250); try { run.browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!run.browser) throw new Error(`Electron did not start\n${run.log.slice(-1500)}`);
  run.ctx = run.browser.contexts()[0];
  const watch = (p) => {
    p.emulateMedia({ colorScheme: 'no-override' }).catch(() => {});
    p.on('console', (m) => { if (m.type() === 'error') run.logs.push(`[${p.url().slice(0, 40)}] ${m.text()}`); });
    p.on('pageerror', (e) => run.logs.push(`[pageerror ${p.url().slice(0, 40)}] ${e.message}`));
  };
  run.ctx.pages().forEach(watch);
  run.ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => {
    for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(150)) { const p = run.ctx.pages().find((x) => re.test(x.url())); if (p) return p; }
    return null;
  };
  run.hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  run.cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  for (const t0 = Date.now(); Date.now() - t0 < 60000; await sleep(200)) if ((await run.hub.evaluate(async () => (await window.jdhub.state()).loading)) === false) break;
  return run;
}
const upd = (run) => run.hub.evaluate(async () => (await window.jdhub.state()).update);
/** Polls the hub's update state until pred(update) (a waitForFunction would take the async state() promise for true). */
async function waitUpd(run, pred, ms = 60000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(200)) {
    const u = await upd(run);
    if (u && pred(u)) return u;
  }
  throw new Error(`update state never matched ${pred} (last: ${JSON.stringify(await upd(run))})`);
}
const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => `${t.className}: ${t.textContent}`));
const waitToast = (page, re, ms = 15000) => page.waitForFunction((src) => [...document.querySelectorAll('.toast')].some((t) => new RegExp(src).test(t.textContent)), re.source, { timeout: ms, polling: 100 }).then(() => true, () => false);

let run = null;
try {
  // ── first run: nothing checked yet; Home's Check for Updates finds 0.99.1 and downloads it ──
  run = await launch({ firstCheck: 600000 });
  let u = await upd(run);
  check(u && u.status === 'idle' && u.installed === pkg.version, `the update state starts idle on ${pkg.version} (${u && u.status})`);
  const hub = run.hub;
  check(await hub.evaluate(() => !!document.querySelector('.hub-upd[hidden]') && !!document.querySelector('.upd-banner[hidden]')), 'no strip mark and no banner before anything is found');
  const foot = await hub.evaluate(() => document.querySelector('.home-ver')?.textContent);
  check(foot === `Version ${pkg.version}Check for Updates`, `Home's footer: the version and Check for Updates (${foot})`);
  await hub.click('.home-ver .btn');
  // the 3 MB test installer can finish downloading (on this 2-CPU box) before the check call returns: then the answer is the
  // Home banner (ready) and no "downloads in the background" toast, so that toast is only required while it is still downloading
  const sawFound = await waitToast(hub, new RegExp(`AlmostCAD ${NEW.replace(/\./g, '\\.')} was found`), 4000);
  check(sawFound || (await upd(run)).status === 'ready', 'the check says the new version was found and downloads in the background (or it was already ready)');
  await waitUpd(run, (x) => x.status === 'ready', 60000);
  u = await upd(run);
  check(u.status === 'ready' && u.version === NEW && u.percent === 100, `downloaded and checked: ready (${u.status} ${u.version} ${u.percent}%)`);
  check(u.notes === 'Faster nests on short sheets.\nAlmostPDF opens big sets quicker.', 'the release notes came with it');
  check(/GET \/latest(-linux)?\.yml/.test(feedLog) && new RegExp(`GET /AlmostCAD-Setup-${NEW}\\.exe`).test(feedLog), 'it read latest.yml and downloaded the installer from the feed');
  const cached = fs.readdirSync(path.join(home, '.cache', 'jdcad-updater-test', 'pending'), { recursive: true }).some((f) => String(f).endsWith(`AlmostCAD-Setup-${NEW}.exe`));
  check(cached, 'the installer waits in the updater\'s own folder');

  await hub.waitForFunction((v) => document.querySelector('.upd-title')?.textContent === `AlmostCAD ${v} is ready to install`, NEW, { timeout: 5000 }).catch(() => {});
  const banner = await hub.evaluate(() => ({
    hidden: document.querySelector('.upd-banner').hidden,
    title: document.querySelector('.upd-title')?.textContent,
    msg: document.querySelector('.upd-msg')?.textContent,
    buttons: [...document.querySelectorAll('.upd-btns .btn')].map((b) => `${b.textContent}${b.classList.contains('primary') ? '*' : ''}`),
    first: document.querySelector('.home-main').firstElementChild.classList.contains('upd-banner'),
    mark: !document.querySelector('.hub-upd').hidden,
    markTip: document.querySelector('.hub-upd').title,
    dot: document.querySelector('.hub-upd .jd-dot').className,
  }));
  check(!banner.hidden && banner.first, 'Home shows the banner at the top');
  check(banner.title === `AlmostCAD ${NEW} is ready to install`, `banner title (${banner.title})`);
  check(/save your work, closes, updates and opens again/.test(banner.msg), 'banner says what Restart and Update does');
  check(JSON.stringify(banner.buttons) === JSON.stringify(['Restart and Update*', 'Remind Me Tomorrow', "What's New"]), `banner buttons (${banner.buttons.join(' | ')})`);
  check(banner.mark && banner.markTip === `AlmostCAD ${NEW} is ready to install` && /\bon\b/.test(banner.dot), `the strip's mark shows it is ready (${banner.markTip}; ${banner.dot})`);
  await hub.click('.upd-btns .btn:nth-child(3)');
  const notes = await hub.evaluate(() => [document.querySelector('.upd-notes')?.textContent, document.querySelector('.upd-btns .btn:nth-child(3)').textContent]);
  check(notes[0] === 'Faster nests on short sheets.\nAlmostPDF opens big sets quicker.' && notes[1] === 'Hide Notes', `What's New shows the notes; the button turns into Hide Notes (${JSON.stringify(notes)})`);
  await hub.click('.upd-btns .btn:nth-child(3)');
  check(await hub.evaluate(() => !document.querySelector('.upd-notes')), 'Hide Notes hides them');

  // open AlmostCAD, then the mark brings Home back
  await hub.evaluate(() => window.jdhub.open('jdcad'));
  for (let i = 0; i < 50; i++, await sleep(200)) if ((await hub.evaluate(async () => (await window.jdhub.state()).active)) === 'jdcad') break;
  await hub.click('.hub-upd');
  let atHome = false;
  for (let i = 0; i < 25 && !atHome; i++, await sleep(200)) atHome = (await hub.evaluate(async () => (await window.jdhub.state()).active)) === 'home';
  check(atHome, 'the strip\'s mark takes you to Home');

  // Restart and Update: nothing unsaved, so AlmostCAD closes and the (test) install runs
  const marker = path.join(profile, 'update-test-install.json');
  // (the click closes AlmostCAD: on a busy machine the window went before the click's own wait ended, and the click threw)
  await hub.click('.upd-btns .btn.primary').catch(() => {});
  for (let i = 0; i < 80 && !run.exited; i++) await sleep(250);
  check(run.exited, 'Restart and Update closed AlmostCAD');
  const inst = fs.existsSync(marker) ? JSON.parse(fs.readFileSync(marker, 'utf8')) : null;
  check(inst && inst.version === NEW && inst.isSilent === true && inst.runAfter === true, `the installer was started silently, to open AlmostCAD again (${JSON.stringify(inst)})`);
  const memo = JSON.parse(fs.readFileSync(path.join(profile, 'hub.json'), 'utf8')).update;
  check(memo.whatsNew && memo.whatsNew.version === NEW && memo.whatsNew.shown === false, 'What\'s New is remembered for the new version');
  check(memo.lastVersion === pkg.version, `the version that ran is remembered (${memo.lastVersion})`);
  check(run.logs.length === 0, `no console errors in the first run${run.logs.length ? `: ${run.logs.join(' | ')}` : ''}`);
  await run.browser.close().catch(() => {});

  // ── second run, as if it were the new version: a backup of the old settings, What's New once ──
  const hubJson = JSON.parse(fs.readFileSync(path.join(profile, 'hub.json'), 'utf8'));
  hubJson.update.lastVersion = '0.15.3';
  hubJson.update.whatsNew = { version: pkg.version, notes: 'Updates the way the user wants them.', shown: false };
  fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify(hubJson));
  fs.rmSync(marker);
  run = await launch();
  const backup = path.join(profile, 'backups', '0.15.3');
  check(fs.existsSync(path.join(backup, 'prefs.json')) && fs.existsSync(path.join(backup, 'hub.json')) && fs.existsSync(path.join(backup, 'backup-info.json')), 'a different version started: the old settings were copied to backups/0.15.3');
  const wn = await run.hub.evaluate(() => ({
    title: document.querySelector('.upd-title')?.textContent, notes: document.querySelector('.upd-notes')?.textContent,
    buttons: [...document.querySelectorAll('.upd-btns .btn')].map((b) => b.textContent),
  }));
  check(wn.title === `AlmostCAD is updated to ${pkg.version}` && wn.notes === 'Updates the way the user wants them.' && wn.buttons.join() === 'OK', `What's New after the update (${JSON.stringify(wn)})`);
  // the automatic check after start (25 s here) finds 0.99.1 again (already downloaded: ready at once) while What's New is still up.
  // (0.77.0) The note stays, its one button still OK: before, the download wrote over it and the banner's first button,
  // under the pointer, became Restart and Update (this suite's click restarted AlmostCAD on a busy machine).
  await waitUpd(run, (x) => x.status === 'ready', 40000);
  check(true, 'the automatic check found the update by itself after start-up');
  const still = await run.hub.evaluate(() => ({ title: document.querySelector('.upd-title')?.textContent, buttons: [...document.querySelectorAll('.upd-btns .btn')].map((b) => b.textContent) }));
  check(still.title === `AlmostCAD is updated to ${pkg.version}` && still.buttons.join() === 'OK', `What's New stays up until its OK while the next update is ready (${JSON.stringify(still)})`);
  await run.hub.click('.upd-btns .btn.primary');
  // (the hub writes hub.json after the click: on a busy machine that took longer than the 300 ms this waited before)
  let seen = null, memoNext = null;
  for (let i = 0; i < 40; i++) {
    try { const m = JSON.parse(fs.readFileSync(path.join(profile, 'hub.json'), 'utf8')).update; seen = m.whatsNew; memoNext = m.next || null; } catch { seen = null; }
    if (seen?.shown === true) break;
    await sleep(250);
  }
  check(seen && seen.shown === true, 'OK closes What\'s New for good');
  check(memoNext && memoNext.version === NEW, `the update that came meanwhile keeps its notes for after its install (${JSON.stringify(memoNext)})`);
  let back = null;
  for (let i = 0; i < 40 && !back; i++) {
    back = await run.hub.evaluate((v) => !document.querySelector('.upd-banner').hidden && document.querySelector('.upd-title')?.textContent === `AlmostCAD ${v} is ready to install`, NEW);
    if (!back) await sleep(250);
  }
  check(back, 'the banner is back, with the update ready to install');
  await run.hub.click('.upd-btns .btn:nth-child(2)'); // Remind Me Tomorrow
  await sleep(300);
  const later = await run.hub.evaluate(async () => ({ banner: document.querySelector('.upd-banner').hidden, mark: document.querySelector('.hub-upd').hidden, snoozed: (await window.jdhub.state()).update.snoozed }));
  check(later.banner === true && later.mark === false && later.snoozed === true, `Remind Me Tomorrow hides the banner, the strip's mark stays (${JSON.stringify(later)})`);
  const snooze = JSON.parse(fs.readFileSync(path.join(profile, 'hub.json'), 'utf8')).update.snooze;
  check(snooze && snooze.version === NEW && snooze.until - Date.now() > 23.9 * 3600e3, 'the snooze is for this version, for a day');

  // ── Preferences > Updates, in the AlmostCAD tab ──
  await run.hub.evaluate(() => window.jdhub.open('jdcad'));
  const cad = run.cad;
  await cad.waitForFunction(() => window.jdcad && typeof window.jdcad.runCommand === 'function', null, { timeout: 60000 });
  await cad.evaluate(() => { window.jdcad.runCommand('prefs'); });
  await cad.waitForSelector('.prefs-nav');
  await cad.evaluate(() => [...document.querySelectorAll('.prefs-nav div')].find((d) => d.textContent === 'Updates').click());
  await cad.waitForFunction((v) => document.querySelector('.prefs-page')?.textContent.includes(`${v} is ready`), NEW, { timeout: 5000 }).catch(() => {});
  const page = await cad.evaluate(() => ({
    heads: [...document.querySelectorAll('.prefs-page h3')].map((x) => x.textContent),
    labels: [...document.querySelectorAll('.prefs-page .drow > label')].map((x) => x.textContent),
    text: document.querySelector('.prefs-page').textContent,
  }));
  check(page.heads.join('|') === 'Updates|Where updates come from', `the page's sections (${page.heads.join('|')})`);
  check(page.labels.join('|') === 'Status|Installed||Versions for|Update address', `the page's rows (${page.labels.join('|')})`);
  check(page.text.includes(`${NEW} is ready: Restart and Update on Home`) && page.text.includes(`AlmostCAD ${pkg.version}`), 'status and installed version');
  // a folder is refused in plain words (the check and OK alike)
  const addr = cad.locator('.prefs-page input.inp');
  await addr.fill('\\\\SHOP-PC\\AlmostCAD-updates');
  await cad.evaluate(() => [...document.querySelectorAll('.prefs-page .btn')].find((b) => b.textContent.includes('Check for Updates')).click());
  check(await waitToast(cad, /A folder needs a web address/), 'a shared folder is refused with what to do instead');
  await cad.evaluate(() => [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent === 'OK').click());
  await sleep(200);
  check(await cad.evaluate(() => !!document.querySelector('.prefs-nav')), 'OK keeps Preferences open while the address is wrong');
  // an address where nothing answers: the check says so (this check only: the saved settings stay)
  const dead = await freePort();
  // (0.112) plain http:// to another PC is refused: only this PC, else https://
  await addr.fill('http://shop-pc:8475/');
  await cad.evaluate(() => [...document.querySelectorAll('.prefs-page .btn')].find((b) => b.textContent.includes('Check for Updates')).click());
  check(await waitToast(cad, /can only be this PC/), 'an http:// address to another PC is refused (https:// or this PC)');
  // the check reads the saved address only (never one from the page): a new one is kept by OK first
  await addr.fill(`http://127.0.0.1:${dead}/`);
  await cad.evaluate(() => [...document.querySelectorAll('.prefs-page .btn')].find((b) => b.textContent.includes('Check for Updates')).click());
  check(await waitToast(cad, /Press OK to keep the new update address/), 'a typed address is checked only once OK has kept it');
  await cad.evaluate(() => [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent === 'OK').click());
  await cad.waitForFunction(() => !document.querySelector('.prefs-nav'), null, { timeout: 5000 });
  const openUpdates = async () => {
    await cad.evaluate(() => { window.jdcad.runCommand('prefs'); });
    await cad.waitForSelector('.prefs-nav');
    await cad.evaluate(() => [...document.querySelectorAll('.prefs-nav div')].find((d) => d.textContent === 'Updates').click());
    await cad.waitForSelector('.prefs-page input.inp');
  };
  await openUpdates();
  await cad.evaluate(() => [...document.querySelectorAll('.prefs-page .btn')].find((b) => b.textContent.includes('Check for Updates')).click());
  check(await waitToast(cad, /Nothing answered at the update address/), 'an address where nothing answers is reported in plain words');
  check((await upd(run)).status === 'ready', 'a failed check keeps the downloaded update');
  await addr.fill('');
  await cad.evaluate(() => [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent === 'OK').click());
  await cad.waitForFunction(() => !document.querySelector('.prefs-nav'), null, { timeout: 5000 });
  // the Help menu's way in
  await cad.evaluate(() => document.querySelector('.ab-right .ab-btn:nth-last-child(2)').click());
  const helpItem = await cad.evaluate(() => [...document.querySelectorAll('.menu-item')].map((m) => m.textContent).find((t) => t.includes('Check for Updates')));
  check(helpItem === 'Check for Updates…', `Help > Check for Updates… (${helpItem})`);
  await cad.evaluate(() => [...document.querySelectorAll('.menu-item')].find((m) => m.textContent.includes('Check for Updates')).click());
  await cad.waitForSelector('.prefs-nav div.on');
  const opened = await cad.evaluate(() => document.querySelector('.prefs-nav div.on').textContent);
  check(opened === 'Updates', `it opens Preferences on Updates (${opened})`);
  await cad.waitForFunction((v) => document.querySelector('.prefs-page')?.textContent.includes(`${v} is ready`), NEW, { timeout: 8000 }).catch(() => {});
  check(await cad.evaluate((v) => document.querySelector('.prefs-page').textContent.includes(`${v} is ready`), NEW), 'and checks at once (the status says what it found)');
  await cad.evaluate(() => [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent === 'Cancel').click());
  const errs = run.logs.filter((l) => !/Electron Security Warning/.test(l));
  check(errs.length === 0, `no console errors in the second run${errs.length ? `: ${errs.join(' | ')}` : ''}`);
} catch (err) {
  console.error(err);
  failed++;
} finally {
  if (run) { try { run.proc.kill('SIGKILL'); } catch { /* gone */ } }
  feed.kill();
}
console.log(failed ? `electron-update: ${failed} FAILED` : 'electron-update: all passed');
process.exit(failed ? 1 : 0);
