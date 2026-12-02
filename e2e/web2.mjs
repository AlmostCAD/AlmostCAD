// The web version kept private behind a sign-in (0.84.0, web/HOSTING.txt: Cloudflare Pages + Cloudflare Access), on a
// stand-in for both here: the site (127.0.0.1) answers only with the sign-in cookie, sending everyone else to a sign-in
// page on another host (localhost), and it is served the way Cloudflare Pages serves it (cad.html sent on to /cad,
// jdtakeoff/index.html to /jdtakeoff/, a missing file answered by 404.html). Checks:
//   - a first visit lands on the sign-in; signed in, the hub opens; the app's manifest is fetched with the sign-in (the
//     browser can offer Install)
//   - AlmostCAD and AlmostPDF open through the host's moves; the offline copy keeps them under their own names, and
//     with the host gone (no connection) the hub, AlmostCAD and AlmostPDF open again from it
//   - the sign-in runs out: the bar says so (when the window is shown again, and when a file not kept yet cannot be
//     fetched - even after Not Now); Sign In Again signs in in a new tab, and the bar goes; the work is untouched
//   - a missing file is the host's 404 (not the hub's page), and is not kept; no console errors but the sign-in's own
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { MIME } from '../tools/serve.mjs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'scratch', 'web-e2e2');
const SHOTS = path.join(ROOT, 'scratch', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-web.mjs')], { env: { ...process.env, WEB_OUT: path.relative(ROOT, SITE) }, stdio: 'inherit', cwd: ROOT });

const port = 9300 + Math.floor(Math.random() * 300);
const loginPort = port + 400;
const SITE_URL = `http://127.0.0.1:${port}`;
const LOGIN_URL = `http://localhost:${loginPort}`;
const COOKIE = 'CF_Authorization=signed-in';
const seen = []; // [path, had the cookie]

/** The file for a path, the way Cloudflare Pages finds it: { file } | { move } | { missing }. */
function pagesRoute(p) {
  const rel = decodeURIComponent(p).replace(/^\/+/, '');
  const at = (r) => { const f = path.join(SITE, r); return f.startsWith(SITE) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null; };
  if (rel === 'index.html') return { move: '/' };
  if (/(^|\/)index\.html$/.test(rel) && at(rel)) return { move: `/${rel.slice(0, -'index.html'.length)}` };
  if (rel.endsWith('.html') && at(rel)) return { move: `/${rel.slice(0, -5)}` };
  if (rel === '' || rel.endsWith('/')) { const f = at(`${rel}index.html`); return f ? { file: f } : { missing: true }; }
  if (at(rel)) return { file: at(rel) };
  if (at(`${rel}.html`)) return { file: at(`${rel}.html`) };
  if (at(`${rel}/index.html`)) return { move: `/${rel}/` };
  return { missing: true };
}
function siteHandler(req, res) {
  const u = new URL(req.url, SITE_URL);
  const signed = (req.headers.cookie || '').split(/;\s*/).includes(COOKIE);
  seen.push([u.pathname, signed]);
  if (u.pathname === '/cdn-cgi/access/authorized') {
    res.writeHead(302, { 'Set-Cookie': `${COOKIE}; Path=/; HttpOnly; SameSite=Lax`, Location: u.searchParams.get('to') || '/' });
    return res.end();
  }
  if (!signed) {
    res.writeHead(302, { Location: `${LOGIN_URL}/login?to=${encodeURIComponent(u.href)}` });
    return res.end();
  }
  const r = pagesRoute(u.pathname);
  if (r.move) { res.writeHead(308, { Location: r.move + u.search }); return res.end(); }
  if (r.missing) {
    const nf = path.join(SITE, '404.html');
    res.writeHead(404, { 'Content-Type': MIME['.html'] });
    return res.end(fs.existsSync(nf) ? fs.readFileSync(nf) : 'not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(r.file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(r.file).pipe(res);
}
// the sign-in page on its own host (as a team's cloudflareaccess.com): it will not be shown in a frame
const login = http.createServer((req, res) => {
  const u = new URL(req.url, LOGIN_URL);
  const to = u.searchParams.get('to') || `${SITE_URL}/`;
  res.writeHead(200, { 'Content-Type': MIME['.html'], 'X-Frame-Options': 'DENY' });
  res.end(`<!doctype html><title>Sign in</title><h1>Sign in to the site</h1><a id="go" href="${SITE_URL}/cdn-cgi/access/authorized?to=${encodeURIComponent(to)}">Sign in</a>`);
});
let site = null;
const sockets = new Set();
const startSite = () => new Promise((r) => {
  site = http.createServer(siteHandler);
  site.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  site.listen(port, '127.0.0.1', r);
});
const stopSite = () => new Promise((r) => { for (const s of sockets) s.destroy(); site.close(() => r()); });
await new Promise((r) => login.listen(loginPort, 'localhost', r));
await startSite();

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1400, height: 880 } });
const page = await context.newPage();
const logs = [];
const watch = (p) => {
  p.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()} @ ${m.location()?.url || ''}`); });
  p.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
};
watch(page);
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed++; };
const wait = (ms) => page.waitForTimeout(ms);
const frameOf = (part) => page.frames().find((f) => f.url().includes(part));
const ready = (part) => page.waitForFunction((p) => [...document.querySelectorAll('iframe.web-view')].some((f) => f.src.includes(p) && f.contentWindow?.__almostProgram), part, { timeout: 180000 });
const bar = () => page.evaluate(() => { const b = document.querySelector('.web-signin'); return b ? { shown: !b.hidden, title: b.querySelector('.upd-title')?.textContent || '', btns: [...b.querySelectorAll('.btn')].map((x) => x.textContent) } : { shown: false }; });
const keptPaths = () => page.evaluate(async () => {
  const out = [];
  for (const n of await caches.keys()) { const c = await caches.open(n); for (const r of await c.keys()) out.push(new URL(r.url).pathname); }
  return out;
});

try {
  // ---------------------------------------------------------------- signing in
  await page.goto(`${SITE_URL}/`);
  check(page.url().startsWith(`${LOGIN_URL}/login`), `a first visit lands on the sign-in (${page.url().slice(0, 60)})`);
  await page.click('#go');
  await page.waitForURL(`${SITE_URL}/`, { timeout: 30000 });
  await page.waitForSelector('.home-nav-row[data-program="jdcad"]', { timeout: 60000 });
  check(true, 'signed in, the hub opens');
  const man = await page.evaluate(() => document.querySelector('link[rel="manifest"]')?.crossOrigin || '');
  check(man === 'use-credentials', `the manifest is asked for with the sign-in (crossorigin="${man}")`);
  const cdp = await context.newCDPSession(page);
  const app = await cdp.send('Page.getAppManifest').catch((e) => ({ errors: [{ message: e.message }] }));
  check(/"name": *"AlmostCAD"/.test(app.data || '') && !(app.errors || []).length, `the browser reads the app's manifest through the sign-in (Install offered): ${(app.errors || []).map((e) => e.message).join('; ') || 'no errors'}`);
  check(seen.some(([p, s]) => p === '/manifest.webmanifest' && s) && !seen.some(([p, s]) => p === '/manifest.webmanifest' && !s), 'every manifest request carried the sign-in');
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 30000 });
  check(true, 'the offline copy is in charge of the page');
  await wait(3500); // (the hub's first sign-in check)
  check(!(await bar()).shown, 'signed in: no sign-in bar');

  // ---------------------------------------------------------------- the programs through the host's moves
  await page.click('.home-nav-row[data-program="jdcad"]');
  await ready('cad.html');
  check(seen.some(([p]) => p === '/cad.html') && seen.some(([p]) => p === '/cad'), 'AlmostCAD opens through the host\'s move (cad.html to /cad)');
  await page.evaluate(() => window.jdhub.open('jdpdf'));
  await ready('jdpdf/index.html');
  check(seen.some(([p]) => p === '/jdpdf/'), 'AlmostPDF opens through the host\'s move (jdpdf/index.html to /jdpdf/)');
  await wait(2500);
  const kept = await keptPaths();
  check(kept.includes('/cad.html') && kept.includes('/jdpdf/index.html') && kept.includes('/') && !kept.includes('/cad') && !kept.includes('/jdpdf/'), `the offline copy keeps the pages under their own names (${kept.filter((k) => /\.html$|\/$|\/cad$/.test(k)).join(', ')})`);
  check(kept.includes('/occt.wasm') || kept.some((k) => k.endsWith('.wasm')), 'the CAD engine is kept');

  // ---------------------------------------------------------------- no connection: the copy opens the suite
  await stopSite();
  await page.reload();
  await page.waitForSelector('.home-nav-row[data-program="jdcad"]', { timeout: 60000 });
  check(true, 'with no connection, the hub opens from the offline copy');
  await page.click('.home-nav-row[data-program="jdcad"]');
  await ready('cad.html');
  check(true, 'with no connection, AlmostCAD opens from the offline copy');
  await page.evaluate(() => window.jdhub.open('jdpdf'));
  await ready('jdpdf/index.html');
  check(true, 'with no connection, AlmostPDF opens from the offline copy');
  await wait(3500);
  check(!(await bar()).shown, 'no connection is no sign-in bar');
  await startSite();

  // ---------------------------------------------------------------- the sign-in runs out
  await context.clearCookies();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(() => document.querySelector('.web-signin') && !document.querySelector('.web-signin').hidden, null, { timeout: 15000 }).catch(() => {});
  const b1 = await bar();
  check(b1.shown && b1.title === 'Your sign-in has run out' && b1.btns.join() === 'Sign In Again,Not Now', `the window shown again: the bar says the sign-in has run out (${b1.title}; ${b1.btns})`);
  const cadStill = await frameOf('cad')?.evaluate(() => !!window.jdcad?.cmds).catch(() => false);
  check(cadStill, 'AlmostCAD keeps running under the bar');
  await page.screenshot({ path: path.join(SHOTS, 'web2-signin-bar.png') });
  await page.click('.web-signin .btn:not(.primary)');
  check(!(await bar()).shown, 'Not Now hides the bar');
  // a program the offline copy keeps still opens while signed out (a frame cannot show the sign-in page), and opening
  // one brings the bar back; one never opened cannot open until the sign-in
  await page.evaluate(() => window.jdhub.close('jdpdf'));
  await wait(500);
  await page.evaluate(() => window.jdhub.open('jdpdf'));
  const pdfAgain = await page.waitForFunction(() => [...document.querySelectorAll('iframe.web-view')].some((f) => f.src.includes('jdpdf/index.html') && f.contentWindow?.__almostProgram), null, { timeout: 60000 }).then(() => true, () => false);
  check(pdfAgain, 'signed out, AlmostPDF (kept) opens again from the offline copy');
  await page.waitForFunction(() => document.querySelector('.web-signin') && !document.querySelector('.web-signin').hidden, null, { timeout: 15000 }).catch(() => {});
  check((await bar()).shown, 'opening a program brings the bar back after Not Now');
  await page.evaluate(() => window.jdhub.open('takeoff'));
  const tkSignedOut = await page.waitForFunction(() => [...document.querySelectorAll('iframe.web-view')].some((f) => { try { return f.src.includes('jdtakeoff/index.html') && !!f.contentWindow?.__almostProgram; } catch { return false; } }), null, { timeout: 8000 }).then(() => true, () => false);
  check(!tkSignedOut, 'signed out, AlmostTakeoff (never opened) does not open');
  await page.evaluate(() => window.jdhub.close('takeoff'));
  await wait(400);
  await page.click('.web-signin .btn:not(.primary)');
  // a file the offline copy has not kept: it cannot be fetched, and the bar is back
  const ALL = JSON.parse(fs.readFileSync(path.join(SITE, 'sw.js'), 'utf8').match(/new Set\((\[.*?\])\)/s)[1]);
  const notKept = await page.evaluate(async (all) => {
    const kept = new Set();
    for (const n of await caches.keys()) { const c = await caches.open(n); for (const r of await c.keys()) kept.add(new URL(r.url).pathname.slice(1)); }
    return all.find((f) => f.startsWith('jdtakeoff/') && f.endsWith('.js') && !kept.has(f)) || null;
  }, ALL).catch((e) => `error: ${e.message}`);
  check(typeof notKept === 'string' && !notKept.startsWith('error'), `a file the offline copy has not kept yet (${notKept})`);
  const got = await page.evaluate((f) => fetch(f).then((r) => `fetched ${r.status} ${r.type}`, (e) => `refused (${e.name})`), notKept);
  check(/^refused|fetched 0 opaque/.test(got), `it cannot be fetched while signed out (${got})`);
  await page.waitForFunction(() => document.querySelector('.web-signin') && !document.querySelector('.web-signin').hidden, null, { timeout: 15000 }).catch(() => {});
  check((await bar()).shown, 'a file that cannot be fetched brings the bar back, even after Not Now');
  check(!(await keptPaths()).includes(`/${notKept}`), 'nothing was kept in its place');

  // ---------------------------------------------------------------- Sign In Again
  const [tab] = await Promise.all([context.waitForEvent('page'), page.click('.web-signin .btn.primary')]);
  watch(tab);
  await tab.waitForURL((u) => u.href.startsWith(`${LOGIN_URL}/login`), { timeout: 30000 });
  check(true, 'Sign In Again opens the sign-in in a new tab');
  await tab.click('#go');
  await tab.waitForURL((u) => u.href.startsWith(`${SITE_URL}/signed-in`), { timeout: 30000 }).catch(() => {});
  const said = await tab.evaluate(() => document.querySelector('h1')?.textContent || '').catch(() => '(closed)');
  check(said === 'You are signed in again' || said === '(closed)', `the tab says it is signed in (${said})`);
  await page.waitForFunction(() => document.querySelector('.web-signin')?.hidden, null, { timeout: 15000 }).catch(() => {});
  check(!(await bar()).shown, 'signed in again: the bar goes by itself');
  if (!tab.isClosed()) await tab.waitForEvent('close', { timeout: 6000 }).catch(() => {});
  check(tab.isClosed() || said === 'You are signed in again', `the sign-in tab closes by itself, or says to close it (${tab.isClosed() ? 'closed' : 'open, saying so'})`);
  const now = await page.evaluate((f) => fetch(f).then((r) => r.status), notKept);
  check(now === 200, `the file not kept yet loads again (${now})`);
  await page.evaluate(() => window.jdhub.open('takeoff'));
  const tkAgain = await page.waitForFunction(() => [...document.querySelectorAll('iframe.web-view')].some((f) => f.src.includes('jdtakeoff/index.html') && f.contentWindow?.__almostProgram), null, { timeout: 120000 }).then(() => true, () => false);
  check(tkAgain, 'signed in again, AlmostTakeoff opens');
  check(await frameOf('cad')?.evaluate(() => !!window.jdcad?.cmds).catch(() => false), 'AlmostCAD was untouched');

  // ---------------------------------------------------------------- the host's own 404
  const nf = await page.evaluate(() => fetch('no-such-file.js').then(async (r) => ({ status: r.status, hub: /web-views/.test(await r.text()) })));
  check(nf.status === 404 && !nf.hub, `a missing file is the host's 404, not the hub's page (${nf.status})`);
  check(!(await keptPaths()).includes('/no-such-file.js'), 'a missing file is not kept');
  const robots = await page.evaluate(() => fetch('robots.txt').then((r) => r.text()));
  check(/Disallow: \//.test(robots), 'search engines are asked not to list the site (robots.txt)');

  const errs = logs.filter((l) => !l.includes(`localhost:${loginPort}`) && !l.includes('no-such-file.js') && !/CORS|ERR_FAILED|Failed to load resource: net::ERR_CONNECTION_REFUSED|Failed to fetch/.test(l));
  check(!errs.length, `no console errors but the sign-in's, the no-connection ones and the missing file's${errs.length ? `: ${errs.slice(0, 4).join(' | ')}` : ''}`);
} catch (err) {
  check(false, `the flow stopped: ${err.stack || err}`);
} finally {
  await browser.close().catch(() => {});
  await stopSite().catch(() => {});
  login.close();
  fs.rmSync(SITE, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
