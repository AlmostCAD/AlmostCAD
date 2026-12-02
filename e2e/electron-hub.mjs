// The AlmostCAD hub through real Electron (throw-away profile): the loading screen with real progress, Home (Start cards, the program rail, a folder added and listed, search, a file opened in its program, Activity)
// with the programs (AlmostTakeoff's own tab: e2e/electron-jdtakeoff.mjs), tabs across the top (open, switch, Ctrl+Tab, close), AlmostPDF in its tab (a PDF opened from Home's recent
// list), and JDuctCAM: not found, then started from its folder (a stand-in server), window.prompt() / confirm() /
// alert() answered through AlmostCAD's dialog, its own pages in a window of their own, outside links kept out of the tab,
// and its server stopped when the tab closes.
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-hub.mjs       (needs `node build.mjs` first)
//   JDCAD_APP_PATH=release/AlmostCAD-win32-x64/resources/app.asar ...          (the packaged app)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PDFDocument } from '@cantoo/pdf-lib';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-hub-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-hub-work-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };

/** A free TCP port for the stand-in JDuctCAM. */
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const answers = async (port) => { try { return (await fetch(`http://127.0.0.1:${port}/api/options`)).ok; } catch { return false; } };

const JD_PORT = await freePort();
const mockDir = path.join(work, 'JDuctCAM-test'); // not where the hub looks by itself: the tab says "not found" first
fs.mkdirSync(mockDir);
fs.copyFileSync(path.join(ROOT, 'e2e/fixtures/mock-jductcam/ductcam_ui.py'), path.join(mockDir, 'ductcam_ui.py'));
// AlmostCAD's own settings: dark, JDuctCAM on the test port, its folder not known yet (the tab says "not found" first)
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark', jductcamPort: JD_PORT }));
// a one-page PDF for AlmostPDF
const pdfFile = path.join(work, 'Sample Set.pdf');
{
  const d = await PDFDocument.create();
  d.addPage([2448, 1584]);
  fs.writeFileSync(pdfFile, await d.save());
}

// (0.112) a folder the person picked with Folder… in an earlier run (remembered by the hub in AlmostPDF's settings folder):
// the page may list its PDFs; any other folder it may not
const picked = path.join(work, 'Picked Set');
fs.mkdirSync(picked);
fs.copyFileSync(pdfFile, path.join(picked, 'Picked Sheet.pdf'));
fs.mkdirSync(path.join(work, '.config', 'JD PDF'), { recursive: true });
fs.writeFileSync(path.join(work, '.config', 'JD PDF', 'hub-file-grants.json'), JSON.stringify({ files: [], folders: [picked] }));

// a folder of made-up files for Home's folder list: Add a Folder answers with it (a test run names the dialog's answer)
const demo = path.join(work, 'Demo Shop Parts');
fs.mkdirSync(demo);
fs.copyFileSync(pdfFile, path.join(demo, 'Demo Duct Set.pdf'));
for (const [n, age] of [['Demo Plate.ac3d', 3000], ['Demo Bracket.jdv', 6000], ['Notes.txt', 0]]) { fs.writeFileSync(path.join(demo, n), 'made up'); const t = new Date(Date.now() - age * 1000); fs.utimesSync(path.join(demo, n), t, t); }
fs.utimesSync(path.join(demo, 'Demo Duct Set.pdf'), new Date(Date.now() - 60000), new Date(Date.now() - 60000));

const pickAnswer = path.join(work, 'home-pick.txt'); // what the next Home dialog answers (the test writes it before each click)
const answer = (p) => fs.writeFileSync(pickAnswer, p);
answer(demo);
const dxfFile = path.join(work, 'Demo Bracket.dxf');
fs.writeFileSync(dxfFile, '0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n');
const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_HOME_PICK_FILE: pickAnswer, JDCAD_USER_DATA: profile, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (d) => { log += d; });
proc.stderr.on('data', (d) => { log += d; });

let browser = null;
const logs = [];
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  // Playwright forces a light colour scheme on pages it attaches to: give every page the app's own theme back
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

  // ── the loading screen: the logo and real progress while AlmostCAD loads ──
  const splash = await pageOf(/^app:\/\/jdcad\/splash\.html/, 15000);
  check(!!splash, 'the loading screen shows first');
  if (splash) {
    const seen = new Set();
    for (let i = 0; i < 60; i++) {
      const s = await splash.evaluate(() => [document.getElementById('splash-msg').textContent, document.querySelector('.boot-bar i').style.width, document.querySelector('img.splash').getAttribute('src') + (document.querySelector('img.splash').naturalWidth > 0 ? ' loaded' : ' not loaded')]).catch(() => null);
      if (!s) break;
      seen.add(s[0]);
      if (i === 0) check(/^brand\/logo\.jpg loaded$/.test(s[2]), `the logo picture fills it (${s[2]})`);
      if (/geometry engine/.test(s[0]) && parseFloat(s[1]) > 10) { check(true, `progress from AlmostCAD's start-up: "${s[0]}" at ${s[1]}`); break; }
      await sleep(100);
    }
    check([...seen].some((t) => /AlmostCAD|geometry|solver|workspace/.test(t)), `loading messages seen: ${[...seen].join(' | ')}`);
  }
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  check(!!hub && !!cad, 'the hub page and AlmostCAD\'s page (loading behind the loading screen)');
  const state = () => hub.evaluate(() => window.jdhub.state());
  await hub.waitForFunction(() => document.querySelector('#hub-home.on') && document.querySelectorAll('.home-nav-row[data-program]').length === 5, null, { timeout: 90000 });
  let loading = true;
  for (let i = 0; i < 600 && loading; i++) { loading = (await state()).loading; if (loading) await sleep(150); }
  check(!loading, 'the loading screen goes once AlmostCAD is ready');

  // ── Home ──
  const home = await hub.evaluate(() => ({
    rows: [...document.querySelectorAll('.home-nav-row[data-program]')].map((t) => [t.dataset.program, t.querySelector('.home-nav-label').textContent, t.title]),
    cards: [...document.querySelectorAll('.home-card-btn')].map((c) => [c.dataset.start, c.querySelector('.home-card-name').textContent, c.querySelector('.home-card-sub').textContent]),
    bar: [...document.querySelectorAll('.home-bar .btn')].map((b) => b.textContent.trim()),
    crumb: document.querySelector('.home-crumbs').textContent.replace(/\s+/g, ' ').trim(),
    theme: document.documentElement.dataset.theme, homeTheme: document.getElementById('hub-home').dataset.theme,
    showHome: document.querySelector('.home-chk input').checked, ver: document.querySelector('.home-ver').textContent,
    logo: document.querySelector('.home-logo').naturalWidth,
    side: [...document.querySelectorAll('.home-card h2')].map((e) => e.textContent),
    tabs: document.querySelectorAll('.hub-tablist .doc-tab').length,
  }));
  check(JSON.stringify(home.rows.map((t) => t[0])) === '["jdcad","jductcam","takeoff","jdpdf","jdvector"]' && home.rows.map((t) => t[1]).join() === 'AlmostCAD,AlmostCAM,AlmostTakeoff,AlmostPDF,AlmostVector', `five programs in the rail, in order: ${home.rows.map((t) => t[1]).join(', ')}`);
  check(home.rows[0][2] === 'AlmostCAD: Ready' && home.rows[2][2] === 'AlmostTakeoff: Ready', `AlmostCAD ready; AlmostTakeoff opens like the others (${home.rows[2][2]})`);
  check(JSON.stringify(home.cards.map((c) => c[0])) === '["jdcad","takeoff","jdpdf","jdvector","jductcam"]' && home.cards.map((c) => c[1]).join() === 'New Design,New Takeoff,Open a PDF,New Vector Drawing,AlmostCAM', `the Start cards: ${home.cards.map((c) => c[1]).join(', ')}`);
  check(home.bar.join() === 'Import,Open,New' && home.crumb === 'AlmostCAD/Home/All recent files', `the header: ${home.bar} (${home.crumb})`);
  check(home.theme === 'dark' && home.homeTheme === 'dark', 'dark theme (AlmostCAD\'s setting) on the strip and Home');
  check(home.showHome && /^Version \d+\.\d+\.\d+/.test(home.ver) && home.logo > 0, `startup checkbox on, version shown (${home.ver}), logo loaded`);
  check(home.side.includes('Activity') && home.side.every((t) => t === 'Activity' || t === 'Walkthroughs' || t === `What's New in ${home.ver.match(/\d+\.\d+\.\d+/)[0]}`), `the right column: ${home.side}`);
  check(home.tabs === 0, 'no tabs before a program is chosen');

  // ── Start cards: New Takeoff opens AlmostTakeoff, the others are checked in their own flows ──
  const newMenu = async () => { await hub.click('.home-bar .btn.primary'); await hub.waitForSelector('.menu .menu-item'); return hub.evaluate(() => [...document.querySelectorAll('.menu .mi-label')].map((e) => e.textContent)); };
  const items = await newMenu();
  check(items.join() === 'New Design,New Takeoff,New Vector Drawing', `New lists the programs' New actions (${items})`);
  await hub.click('.home-title'); // a press outside closes the menu
  await hub.waitForFunction(() => !document.querySelector('.menu'));

  // ── Open a PDF, Open and Import pick a file and open it in the program that reads it ──
  const closeTab = async (id) => { await hub.evaluate((i) => window.jdhub.close(i), id); await hub.waitForFunction(() => document.querySelectorAll('.hub-tablist .doc-tab').length === 0, null, { timeout: 15000 }); await hub.waitForFunction(() => document.querySelector('#hub-home.on')); };
  answer(pdfFile);
  await hub.click('.home-card-btn[data-start="jdpdf"]');
  await hub.waitForFunction(() => document.querySelector('.hub-tablist .doc-tab[data-program="jdpdf"]:not(.inactive)'), null, { timeout: 30000 }).catch(() => {});
  check((await state()).active === 'jdpdf', 'Open a PDF picks a PDF and opens it in AlmostPDF');
  await hub.click('.hub-home'); await hub.waitForFunction(() => document.querySelector('#hub-home.on'));
  await closeTab('jdpdf');
  answer(pdfFile);
  await hub.click('.home-bar .btn:has-text("Open")');
  await hub.waitForFunction(() => document.querySelector('.hub-tablist .doc-tab[data-program="jdpdf"]:not(.inactive)'), null, { timeout: 30000 }).catch(() => {});
  check((await state()).active === 'jdpdf', 'Open picks a file and opens it in the program that reads it (a PDF in AlmostPDF)');
  await hub.click('.hub-home'); await hub.waitForFunction(() => document.querySelector('#hub-home.on'));
  await closeTab('jdpdf');
  answer(dxfFile);
  await hub.click('.home-bar .btn:has-text("Import")');
  await hub.waitForFunction(() => document.querySelector('.hub-tablist .doc-tab[data-program="jdvector"]:not(.inactive)'), null, { timeout: 30000 }).catch(() => {});
  check((await state()).active === 'jdvector', 'Import picks a drawing file and opens it in AlmostVector');
  await hub.click('.hub-home'); await hub.waitForFunction(() => document.querySelector('#hub-home.on'));
  await hub.evaluate(() => window.jdhub.close('jdvector')).catch(() => {});
  await hub.waitForFunction(() => document.querySelectorAll('.hub-tablist .doc-tab').length === 0, null, { timeout: 15000 }).catch(() => {});
  await hub.evaluate(() => window.jdhub.home());
  // New Design (the program's own command) and Preferences… from Home
  const designId = () => cad.evaluate(() => document.querySelector('.doc-tab:not(.inactive)')?.dataset.doc || '');
  const idBefore = await designId();
  await hub.click('.home-card-btn[data-start="jdcad"]');
  await hub.waitForFunction(() => document.querySelector('.hub-tablist .doc-tab[data-program="jdcad"]:not(.inactive)'), null, { timeout: 30000 }).catch(() => {});
  await sleep(1500);
  const idAfter = await designId();
  check((await state()).active === 'jdcad' && !!idAfter && idAfter !== idBefore, `New Design opens AlmostCAD and starts a new design (${idBefore} -> ${idAfter})`);
  await hub.click('.hub-home'); await hub.waitForFunction(() => document.querySelector('#hub-home.on'));
  await hub.click('.home-nav-row:has-text("Preferences")');
  await cad.waitForSelector('.modal-back', { timeout: 15000 }).catch(() => {});
  const pref = await cad.evaluate(() => [document.querySelectorAll('.modal-back').length, (document.querySelector('.modal-back')?.textContent || '').slice(0, 60)]);
  check((await state()).active === 'jdcad' && pref[0] === 1, `Preferences… opens AlmostCAD's Preferences window (${JSON.stringify(pref)})`);
  await cad.evaluate(() => document.querySelector('.modal-back')?.remove());
  await hub.evaluate(() => window.jdhub.home());
  answer(demo);

  // ── a folder: Add a Folder, its files, the search, a file opens in its program ──
  await hub.click('.home-nav-row:has-text("Add a Folder")');
  await hub.waitForFunction(() => document.querySelector('.home-nav-row.current .home-nav-label')?.textContent === 'Demo Shop Parts', null, { timeout: 15000 }).catch(async (e) => { console.log('DEBUG', await hub.evaluate(() => [document.querySelector('.home-rail').textContent, [...document.querySelectorAll('.toast')].map((t) => t.textContent)])); throw e; });
  const fol = await hub.evaluate(() => ({
    title: document.querySelector('.home-title').textContent, crumb: document.querySelector('.home-crumb-now').textContent,
    count: document.querySelector('.home-nav-row.current .home-nav-count').textContent,
    files: [...document.querySelectorAll('.home-file')].map((r) => [r.querySelector('.home-file-name').textContent, r.querySelector('.home-badge').textContent, /^Modified /.test(r.querySelector('.home-file-sub').textContent)]),
  }));
  check(fol.title === 'Demo Shop Parts' && fol.crumb === 'Demo Shop Parts' && fol.count === '3', `the folder is listed (${fol.title}, ${fol.count} files)`);
  check(JSON.stringify(fol.files.map((f) => f.slice(0, 2))) === '[["Demo Duct Set.pdf","AlmostPDF"],["Demo Plate.ac3d","AlmostCAD"],["Demo Bracket.jdv","AlmostVector"]]' && fol.files.every((f) => f[2]), `only the types a program opens, newest first, with their program (${fol.files.map((f) => f[0])})`);
  const folderJson = JSON.parse(fs.readFileSync(path.join(profile, 'hub.json'), 'utf8'));
  check(JSON.stringify(folderJson.folders) === JSON.stringify([demo]), `hub.json remembers the folder (${JSON.stringify(folderJson.folders)})`);
  await hub.fill('.home-search-input', 'duct');
  const hit = await hub.evaluate(() => [...document.querySelectorAll('.home-file-name')].map((e) => e.textContent));
  check(hit.join() === 'Demo Duct Set.pdf', `the search filters the list by name (${hit})`);
  await hub.fill('.home-search-input', 'zzz');
  check(await hub.evaluate(() => /No file has that in its name/.test(document.querySelector('.home-files').textContent)), 'a search with no match says so');
  await hub.fill('.home-search-input', 'duct');
  await hub.click('.home-file:has-text("Demo Duct Set")');
  const pdf0 = await pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/);
  check(!!pdf0 && (await state()).active === 'jdpdf', 'clicking a file opens it in its program (AlmostPDF)');
  await pdf0.waitForFunction(() => !!window.jdpdf && window.jdpdf.workspace.docs.length >= 1, null, { timeout: 30000 });
  // AlmostPDF may already hold the set opened earlier: wait until this file is in its recent list before closing it
  await hub.waitForFunction(async () => ((await window.jdhub.recent('jdpdf')) || []).some((r) => r.name === 'Demo Duct Set.pdf'), null, { timeout: 30000, polling: 250 }).catch(() => {});
  await hub.click('.hub-home');
  await hub.waitForFunction(() => document.querySelector('#hub-home.on'));
  check(await hub.evaluate(() => document.querySelector('.home-nav-row[data-program="jdpdf"] .jd-dot.on') !== null), 'the program row has its dot while the program is open');
  await hub.evaluate(() => window.jdhub.close('jdpdf'));
  await hub.waitForFunction(() => !document.querySelector('.hub-tablist .doc-tab[data-program="jdpdf"]'), null, { timeout: 15000 });
  await hub.evaluate(() => window.jdhub.home());
  await hub.waitForFunction(() => document.querySelector('#hub-home.on'));
  // All recent files lists what was opened, and Activity says so (real events only)
  await hub.click('.home-nav-row:has-text("All recent files")');
  await hub.waitForFunction(() => /Demo Duct Set/.test(document.querySelector('.home-files').textContent) && document.querySelector('.home-ev-text'), null, { timeout: 30000 }).catch(() => {});
  const act = await hub.evaluate(() => ({ list: [...document.querySelectorAll('.home-file-name')].map((e) => e.textContent), ev: [...document.querySelectorAll('.home-ev-text')].map((e) => e.textContent) }));
  check(act.list.includes('Demo Duct Set.pdf') && act.ev.some((t) => /^Opened or saved: Demo Duct Set\.pdf/.test(t)), `All recent files and Activity show the file just opened (${act.list}; ${act.ev})`);
  // a folder that goes away says so, and can be removed
  await hub.click('.home-nav-row:has-text("Demo Shop Parts")');
  fs.renameSync(demo, `${demo} moved`);
  await hub.evaluate(() => window.jdhub.home());
  await hub.click('.home-nav-row:has-text("All recent files")');
  await hub.click('.home-nav-row:has-text("Demo Shop Parts")');
  check(await hub.waitForFunction(() => /not on this PC anymore/.test(document.querySelector('.home-files').textContent), null, { timeout: 8000 }).then(() => true, () => false), 'a folder that is gone says so');
  await hub.click('.home-list-tools .btn:has-text("Remove Folder")');
  await hub.waitForFunction(() => !/Demo Shop Parts/.test(document.querySelector('.home-rail').textContent), null, { timeout: 8000 });
  check(JSON.parse(fs.readFileSync(path.join(profile, 'hub.json'), 'utf8')).folders.length === 0, 'Remove Folder takes it out of hub.json');
  fs.renameSync(`${demo} moved`, demo);

  // ── open AlmostCAD from its program row ──
  await hub.click('.home-nav-row[data-program="jdcad"]');
  await hub.waitForFunction(() => document.querySelectorAll('.hub-tablist .doc-tab').length === 1);
  let s = await state();
  check(s.active === 'jdcad' && s.tabs.join() === 'jdcad', `AlmostCAD's tab opens and shows (${s.active}, [${s.tabs}])`);
  await cad.waitForFunction(() => document.visibilityState === 'visible', null, { timeout: 10000 }).catch(() => {});
  check(await cad.evaluate(() => document.visibilityState) === 'visible', 'AlmostCAD\'s page is visible');
  check(await hub.evaluate(() => !document.querySelector('#hub-home').classList.contains('on')), 'Home is hidden');
  const tab0 = await hub.evaluate(() => { const t = document.querySelector('.hub-tablist .doc-tab'); return [t.classList.contains('inactive'), t.querySelector('.dt-name').textContent, t.querySelector('.dt-close').title, t.getAttribute('title')]; });
  check(!tab0[0] && tab0[1] === 'AlmostCAD' && tab0[2] === 'Close AlmostCAD' && /^AlmostCAD: Untitled/.test(tab0[3]), `the tab: ${JSON.stringify(tab0)}`);

  // ── AlmostPDF through the + button and Home ──
  await hub.click('.hub-new');
  await hub.waitForFunction(() => document.querySelector('#hub-home.on'));
  check((await state()).active === 'home', '+ shows Home again');
  await hub.click('.home-nav-row[data-program="jdpdf"]');
  const pdf = await pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/);
  check(!!pdf, 'AlmostPDF\'s page opens in its tab');
  await pdf.waitForFunction(() => !!window.jdpdf, null, { timeout: 30000 });
  s = await state();
  check(s.active === 'jdpdf' && s.tabs.join() === 'jdcad,jdpdf', `tabs [${s.tabs}], showing ${s.active}`);
  const pdfLook = await pdf.evaluate(() => {
    const ws = document.querySelector('.jdpdf');
    const kids = [...ws.children].map((c) => [c.className.split(' ')[0], Math.round(c.getBoundingClientRect().height)]);
    return { theme: document.documentElement.dataset.theme, bg: getComputedStyle(ws).backgroundColor, kids, h: innerHeight };
  });
  check(pdfLook.theme === 'dark' && pdfLook.bg === 'rgb(6, 8, 13)', `AlmostPDF follows AlmostCAD's dark theme (${pdfLook.bg})`);
  const mainH = pdfLook.kids.find((k) => k[0] === 'jp-main')?.[1] || 0;
  check(mainH > pdfLook.h * 0.7, `AlmostPDF's page area fills its tab with no file open (${mainH} of ${pdfLook.h} px)`);
  // a PDF handed over (like double-clicking one): opens in AlmostPDF, then sits in Home's recent list
  await hub.evaluate((f) => window.jdhub.open('jdpdf', { file: f }), pdfFile);
  await pdf.waitForFunction(() => window.jdpdf.workspace.docs.length === 1, null, { timeout: 30000 });
  check(true, 'the PDF opened in AlmostPDF');
  // AlmostPDF 0.2.0's host calls: a folder's PDFs (Combine > Add Folder) through the hub's bridge; links refuse odd schemes
  const bridge = await pdf.evaluate(async ([dir, other]) => {
    const h = window.jdpdfHost;
    const list = await h.listPdfs(dir);
    let notPicked = '';
    try { await h.listPdfs(other); } catch (err) { notPicked = String(err.message || err); }
    let refused = '';
    let program = '';
    try { await h.openUrl('javascript:alert(1)'); } catch (err) { refused = String(err.message || err); }
    try { await h.openUrl('C:\\Windows\\System32\\calc.exe'); } catch (err) { program = String(err.message || err); }
    return { fns: ['pickFolder', 'listPdfs', 'openUrl'].every((k) => typeof h[k] === 'function'), names: list.map((e) => e.name), notPicked, refused, program };
  }, [picked, path.dirname(pdfFile)]);
  check(bridge.fns && bridge.names.includes('Picked Sheet.pdf') && /lists the PDFs of only/.test(bridge.notPicked) && /only web, mail and file links open/.test(bridge.refused) && /never starts a program/.test(bridge.program), `the AlmostPDF bridge lists a picked folder's PDFs (never another folder's), refuses odd links and never starts a program from a link (${JSON.stringify(bridge)})`);
  await hub.click('.hub-home');
  await hub.waitForFunction(() => document.querySelector('#hub-home.on'));
  await hub.click('.home-nav-row:has-text("All recent files")');
  await hub.waitForFunction(() => /Sample Set\.pdf/.test(document.querySelector('.home-files').textContent), null, { timeout: 10000 }).catch(() => {});
  const recentRow = await hub.evaluate(() => document.querySelector('.home-file[data-program="jdpdf"] .home-file-name')?.textContent || '');
  check(recentRow === 'Sample Set.pdf', `Home's file list has it, badged AlmostPDF (${recentRow})`);

  // (Ctrl+Tab needs real key events, which a test page cannot send: the shell's self-test checks it, scratch/electron-smoke)

  // ── JDuctCAM: not found on this PC ──
  await hub.evaluate(() => window.jdhub.open('jductcam'));
  await hub.waitForFunction(() => /not found/.test(document.querySelector('#hub-wait.on .wait-title')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
  const miss = await hub.evaluate(() => ({ title: document.querySelector('#hub-wait.on .wait-title')?.textContent, btns: [...document.querySelectorAll('#hub-wait .btn')].map((b) => [b.textContent, b.classList.contains('primary')]), dot: document.querySelector('.doc-tab[data-program="jductcam"] .jd-dot')?.className }));
  check(miss.title === 'AlmostCAM was not found on this PC' && JSON.stringify(miss.btns) === '[["Find Folder…",true],["Try Again",false]]', `not found: ${JSON.stringify(miss)}`);
  check(miss.dot === 'jd-dot warn', 'its tab carries a warning dot');
  // AlmostCAD's Preferences > Duct folder, then Try again: the hub starts JDuctCAM from it
  await cad.evaluate((dir) => { window.jdcad.prefs.jductcamFolder = dir; return window.jdcad.savePrefs(); }, mockDir);
  await sleep(300);
  await hub.click('#hub-wait .btn:not(.primary)');
  const jd = await pageOf(new RegExp(`^http://127\\.0\\.0\\.1:${JD_PORT}/`), 30000);
  check(!!jd && await answers(JD_PORT), `JDuctCAM started from its folder and shows in its tab (port ${JD_PORT})`);
  // 'running' once its page has loaded (the page is there a moment before: a busy PC shows it)
  for (let i = 0; i < 100; i++) { s = await state(); if (s.programs.find((p) => p.id === 'jductcam').state === 'running') break; await sleep(100); }
  check(s.active === 'jductcam' && s.programs.find((p) => p.id === 'jductcam').state === 'running', 'its tab shows it running');
  check(await hub.evaluate(() => !document.querySelector('#hub-wait').classList.contains('on')), 'the waiting panel is gone');
  if (jd) {
    await jd.waitForSelector('#etch');
    // prompt(): Electron has none; AlmostCAD's own small dialog answers it
    await jd.evaluate(() => { setTimeout(() => { window.lastPrompt = window.prompt('Etch text:', 'A1'); }, 30); });
    const dlg = await pageOf(/^app:\/\/jdcad\/prompt\.html/, 10000);
    check(!!dlg, 'prompt() opens AlmostCAD\'s prompt dialog');
    if (dlg) {
      await dlg.waitForFunction(() => document.getElementById('m').textContent === 'Etch text:' && document.getElementById('v').value === 'A1');
      check(true, 'the dialog shows JDuctCAM\'s question and its default answer');
      await dlg.fill('#v', 'TEST-ETCH');
      await dlg.press('#v', 'Enter').catch(() => {}); // the dialog closes as the key goes in
      await jd.waitForFunction(() => window.lastPrompt === 'TEST-ETCH', null, { timeout: 10000 }).catch(() => {});
      check(await jd.evaluate(() => window.lastPrompt) === 'TEST-ETCH', 'JDuctCAM gets the typed answer');
    }
    await jd.evaluate(() => { setTimeout(() => { window.lastPrompt = window.prompt('Note text:'); }, 30); });
    const dlg2 = await pageOf(/^app:\/\/jdcad\/prompt\.html/, 10000);
    if (dlg2) {
      await dlg2.waitForFunction(() => document.getElementById('m').textContent === 'Note text:');
      await dlg2.press('#v', 'Escape').catch(() => {});
      await jd.waitForFunction(() => window.lastPrompt === null, null, { timeout: 10000 }).catch(() => {});
    }
    check(await jd.evaluate(() => window.lastPrompt) === null, 'Escape cancels: prompt() returns null');
    // confirm() and alert() go through the same dialog (AlmostCAD's look, not the system's plain boxes)
    const askDlg = async (fn) => {
      await jd.evaluate(fn);
      const d = await pageOf(/^app:\/\/jdcad\/prompt\.html/, 10000);
      if (!d) return null;
      await d.waitForFunction(() => document.getElementById('m').textContent !== '', null, { timeout: 10000 });
      return d;
    };
    let d = await askDlg(() => { setTimeout(() => { window.lastConfirm = window.confirm('Delete this favourite?'); }, 30); });
    const look = d && await d.evaluate(() => ({ m: document.getElementById('m').textContent, input: !!document.getElementById('v'), btns: [...document.querySelectorAll('.btn')].map((b) => b.textContent), theme: document.documentElement.dataset.theme }));
    check(look?.m === 'Delete this favourite?' && !look.input && look.btns.join() === 'OK,Cancel' && look.theme === 'dark', `confirm(): AlmostCAD's dialog with OK / Cancel and no text box (${JSON.stringify(look)})`);
    if (d) await d.click('.btn.primary').catch(() => {});
    await jd.waitForFunction(() => window.lastConfirm !== undefined, null, { timeout: 10000 }).catch(() => {});
    check(await jd.evaluate(() => window.lastConfirm) === true, 'OK: confirm() returns true');
    d = await askDlg(() => { setTimeout(() => { window.lastConfirm = window.confirm('Delete it?'); }, 30); });
    if (d) await d.click('#c').catch(() => {});
    await jd.waitForFunction(() => window.lastConfirm === false, null, { timeout: 10000 }).catch(() => {});
    check(await jd.evaluate(() => window.lastConfirm) === false, 'Cancel: confirm() returns false');
    d = await askDlg(() => { setTimeout(() => { window.alert('Nest saved'); window.afterAlert = true; }, 30); });
    const alook = d && await d.evaluate(() => [...document.querySelectorAll('.btn')].map((b) => b.textContent).join());
    check(alook === 'OK', `alert(): the message with OK only (${alook})`);
    if (d) await d.press('.btn.primary', 'Enter').catch(() => {});
    await jd.waitForFunction(() => window.afterAlert === true, null, { timeout: 10000 }).catch(() => {});
    check(await jd.evaluate(() => window.afterAlert) === true, 'Enter closes it and the page goes on');
    // its own pages open in a window of their own
    await jd.click('#check');
    const checklist = await pageOf(/first_cut_checklist/, 10000);
    check(!!checklist, 'JDuctCAM\'s checklist opens in a window of its own');
    if (checklist) await checklist.close().catch(() => {});
    // outside links never replace JDuctCAM in its tab
    await jd.click('#out').catch(() => {});
    await sleep(800);
    check(new RegExp(`^http://127\\.0\\.0\\.1:${JD_PORT}/`).test(jd.url()), `an outside link stays out of the tab (${jd.url()})`);
  }

  // ── close tabs: JDuctCAM (its server stops), AlmostPDF (clean) ──
  await hub.evaluate(() => window.jdhub.close('jductcam'));
  for (let i = 0; i < 30 && await answers(JD_PORT); i++) await sleep(200);
  check(!(await answers(JD_PORT)), 'closing the JDuctCAM tab stops the server the hub started');
  s = await state();
  check(s.tabs.join() === 'jdcad,jdpdf' && s.active === 'jdpdf', `the tab slid out: [${s.tabs}], showing ${s.active}`);
  await hub.evaluate(() => window.jdhub.close('jdpdf'));
  await sleep(500);
  s = await state();
  check(s.tabs.join() === 'jdcad' && s.active === 'jdcad', `AlmostPDF closed: [${s.tabs}], showing ${s.active}`);
  check(!ctx.pages().some((p) => /jdpdf\/index\.html/.test(p.url())), 'its page is gone');
  await hub.click('.hub-tablist .doc-tab .dt-close');
  await sleep(600);
  s = await state();
  check(s.tabs.length === 0 && s.active === 'home', 'the last tab closed: Home shows');
  // Show this screen when AlmostCAD starts: off is remembered in hub.json
  await hub.click('.home-chk input');
  await sleep(300);
  const hubJson = JSON.parse(fs.readFileSync(path.join(profile, 'hub.json'), 'utf8'));
  check(hubJson.showHome === false && hubJson.lastProgram === 'jdcad', `hub.json remembers it (${JSON.stringify(hubJson)})`);

  const pageErrors = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|example\.com/.test(l));
  check(pageErrors.length === 0, `no page errors (${pageErrors.slice(0, 5).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(log.slice(-3000));
} finally {
  await browser?.close().catch(() => {});
  proc.kill();
  await sleep(500);
  // a JDuctCAM stand-in left behind would hold the port
  if (await answers(JD_PORT)) console.log(`WARN the stand-in JDuctCAM on ${JD_PORT} is still up`);
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
