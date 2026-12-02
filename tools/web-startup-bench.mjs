#!/usr/bin/env node
// How fast the web version starts (c119w): serves a built site (dist-web/) through a slow line and drives Chromium
// through it, a first visit (nothing kept) and a second (the offline copy, sw.js, has what the first one used):
//
//   node tools/web-startup-bench.mjs [site] [--runs 2] [--cpu 4] [--mbit 20] [--rtt 40] [--gzip] [--out file.txt]
//
//   site      the built site (default dist-web; `node build.mjs --release && node tools/build-web.mjs` makes it)
//   --cpu     Chromium's CPU slowed n times (CDP Emulation.setCPUThrottlingRate; the page's thread, frames included)
//   --mbit    the line's speed, shared by every request (the page's, its workers', the offline copy's): the server
//             sends at that rate, so a worker's and the service worker's downloads are slowed too (CDP's network
//             throttling covers the page's own requests only)
//   --rtt     milliseconds before each answer's first byte
//   --gzip    the server compresses what compresses (text, JSON, .wasm) as most hosts do; off = sent as stored
//   --phases  also prints AlmostCAD's start messages and its steps (src/app.js's 'almostcad:' marks) with their times
//   --timeout seconds to wait for AlmostCAD (default 600)
//
// It opens the hub, clicks AlmostCAD's tile as soon as Home shows, and records (milliseconds from the navigation):
//   hubPaint   the hub's first paint             hub        Home's tiles shown
//   cadPaint   AlmostCAD's first paint (its start screen)
//   cadFrame   AlmostCAD's window frame shown (app bar, browser, canvas; the ribbon may still be coming)
//   cadShell   AlmostCAD's window with its ribbon shown (the first screen as it will look)
//   cadReady   the e2e flows' ready state: window.jdcad set and #app no longer 'booting' (e2e/harness.mjs)
//   cadDone    AlmostCAD's first design loaded (__almostProgram.ready: every command answers)
// and the bytes the server sent before the hub's first paint, before cadShell and before cadReady.
// Runs through the e2e slot wrapper like any browser run.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { MIME, resolveRequest } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('/opt/npm-tools/node_modules/playwright'); } catch { return require('playwright'); } })();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
const flag = (name) => argv.includes(`--${name}`);
const VALUED = new Set(['--runs', '--cpu', '--mbit', '--rtt', '--out', '--timeout']);
const positional = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && VALUED.has(argv[i - 1])));
const SITE = path.resolve(ROOT, positional[0] || 'dist-web');
const RUNS = Number(opt('runs', 2));
const CPU = Number(opt('cpu', 4));
const MBIT = Number(opt('mbit', 20));
const RTT = Number(opt('rtt', 40));
const GZIP = flag('gzip');
const OUT = opt('out', '');
if (!fs.existsSync(path.join(SITE, 'index.html'))) throw new Error(`${SITE} has no index.html: node build.mjs --release && node tools/build-web.mjs`);

// ------------------------------------------------------------------ the server: one shared line of MBIT
const BYTES_PER_MS = (MBIT * 1e6) / 8 / 1000;
let lineFree = 0;          // when the line is next free (ms, Date.now() scale)
let sent = [];             // [time, bytes] of every chunk sent
const gzCache = new Map();
const compressible = (ext) => /^\.(html|js|mjs|css|json|wasm|txt|svg|map|webmanifest|traineddata|tza)$/.test(ext);
function sendThrottled(res, buf) {
  const CHUNK = 16384;
  let off = 0;
  const next = () => {
    if (off >= buf.length) { res.end(); return; }
    const n = Math.min(CHUNK, buf.length - off);
    const now = Date.now();
    lineFree = Math.max(lineFree, now) + n / BYTES_PER_MS;
    const piece = buf.subarray(off, off + n);
    off += n;
    setTimeout(() => {
      if (res.destroyed) return;
      sent.push([Date.now(), n]);
      res.write(piece) ? next() : res.once('drain', next);
    }, Math.max(0, lineFree - now));
  };
  next();
}
const server = http.createServer((req, res) => {
  const file = resolveRequest(SITE, req.url || '/');
  setTimeout(() => {
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'Cache-Control': 'no-store' }); res.end('Not Found'); return; }
    const ext = path.extname(file).toLowerCase();
    let body = fs.readFileSync(file);
    const headers = { 'Cache-Control': 'no-store', 'Content-Type': MIME[ext] || (ext === '.webmanifest' ? 'application/manifest+json' : 'application/octet-stream') };
    if (GZIP && compressible(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      if (!gzCache.has(file)) gzCache.set(file, zlib.gzipSync(body, { level: 6 }));
      body = gzCache.get(file);
      headers['Content-Encoding'] = 'gzip';
      headers.Vary = 'Accept-Encoding';
    }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    sendThrottled(res, body);
  }, RTT);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ------------------------------------------------------------------ what each page records (every frame)
const MARKS = () => {
  const B = (window.__bench = { marks: {} });
  const t = () => performance.timeOrigin + performance.now();
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint' && !B.marks.paint) B.marks.paint = performance.timeOrigin + e.startTime; })
      .observe({ type: 'paint', buffered: true });
  } catch { /* */ }
  const tick = () => {
    const m = B.marks;
    if (!m.hub && document.querySelector('.hub-tile .tile-open')) m.hub = t();
    const app = document.getElementById('app');
    if (!m.frame && document.querySelector('#app #appbar')) m.frame = t();
    const msg = document.getElementById('boot-msg')?.textContent || (document.querySelector('#app.app-starting') && document.getElementById('hint')?.textContent);
    if (msg && msg !== m.lastMsg) { m.lastMsg = msg; (m.phases ||= []).push([Math.round(t() - performance.timeOrigin), msg]); }
    if (!m.shell && document.querySelector('#app .tb-tabs > *')) m.shell = t();
    if (!m.ready && window.jdcad && app && !app.classList.contains('booting')) m.ready = t();
    if (!m.doneHooked && window.__almostProgram?.ready) { m.doneHooked = true; window.__almostProgram.ready.then(() => { m.done = t(); }); }
    if (m.done && m.hub !== undefined) clearInterval(timer);
  };
  // (a timer, not requestAnimationFrame: a frame's animation frames can stop while it starts)
  const timer = setInterval(tick, 25);
};

const bytesBefore = (time) => sent.reduce((s, [at, n]) => (at <= time ? s + n : s), 0);
const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;
const sec = (ms) => (ms == null ? '   -  ' : `${(ms / 1000).toFixed(2)} s`.padStart(7));

async function visit(context, label) {
  sent = [];
  lineFree = 0;
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(`[${label} pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') console.error(`[${label} console] ${m.text().slice(0, 300)}`); });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__bench?.marks.hub, null, { timeout: 300000, polling: 200 });
  await page.click('.hub-tile[data-program="jdcad"] .tile-open');
  const clicked = Date.now();
  const cadFrame = async () => {
    for (;;) {
      const f = page.frames().find((x) => /cad(\.html)?$/.test(new URL(x.url() || 'about:blank', BASE).pathname));
      if (f) return f;
      await page.waitForTimeout(100);
    }
  };
  const cad = await cadFrame();
  try {
    await cad.waitForFunction(() => window.__bench?.marks.done, null, { timeout: Number(opt('timeout', 600)) * 1000, polling: 250 });
  } catch (e) {
    const st = await cad.evaluate(() => ({ marks: window.__bench?.marks, jdcad: !!window.jdcad, boot: document.getElementById('boot-msg')?.textContent, err: document.querySelector('.boot-error')?.textContent?.slice(0, 400) })).catch((x) => String(x));
    console.error(`${label}: AlmostCAD did not finish starting:`, JSON.stringify(st), page.frames().map((f) => f.url()));
    throw e;
  }
  const hub = await page.evaluate(() => window.__bench.marks);
  const m = await cad.evaluate(() => window.__bench.marks);
  const steps = await cad.evaluate(() => performance.getEntriesByType('mark').filter((e) => e.name.startsWith('almostcad:')).map((e) => [e.name.slice(10), performance.timeOrigin + e.startTime]));
  const nav = await page.evaluate(() => performance.timeOrigin);
  const m0 = await cad.evaluate(() => performance.timeOrigin);
  const rel = (x) => (x ? x - nav : null);
  const r = {
    label,
    hubPaint: rel(hub.paint), hub: rel(hub.hub), click: clicked - nav,
    cadPaint: rel(m.paint), cadFrame: rel(m.frame), cadShell: rel(m.shell), cadReady: rel(m.ready), cadDone: rel(m.done),
    bytesHubPaint: bytesBefore(hub.paint), bytesShell: bytesBefore(m.shell), bytesReady: bytesBefore(m.ready), bytesAll: bytesBefore(Date.now()),
    wall: Date.now() - t0,
  };
  r.phases = [...(m.phases || []).map(([at, msg]) => [at + m0, msg]), ...steps.map(([k, at]) => [at, `[${k}]`])]
    .sort((a, b) => a[0] - b[0]).map(([at, msg]) => `${((at - nav) / 1000).toFixed(2)} ${msg}`);
  r.clickToShell = r.cadShell - r.click;
  r.clickToReady = r.cadReady - r.click;
  // the offline copy: what it has kept so far (a second visit needs the first one's files)
  r.kept = await page.evaluate(async () => {
    let n = 0;
    for (const k of await caches.keys()) if (k.startsWith('almostcad-')) n += (await (await caches.open(k)).keys()).length;
    return n;
  }).catch(() => -1);
  await page.close();
  return r;
}

const line = (r) => `${r.label.padEnd(12)} hubPaint ${sec(r.hubPaint)}  hub ${sec(r.hub)}  cadPaint ${sec(r.cadPaint)}  cadFrame ${sec(r.cadFrame)}  cadShell ${sec(r.cadShell)}  cadReady ${sec(r.cadReady)}  cadDone ${sec(r.cadDone)}  | click->shell ${sec(r.clickToShell)}  click->ready ${sec(r.clickToReady)}  | bytes: before hub paint ${mb(r.bytesHubPaint)}, before shell ${mb(r.bytesShell)}, before ready ${mb(r.bytesReady)}, whole visit ${mb(r.bytesAll)} | kept ${r.kept}`;

const results = [];
const tmp = process.env.TMPDIR || os.tmpdir();
for (let i = 0; i < RUNS; i++) {
  const dir = fs.mkdtempSync(path.join(tmp, 'wsb-'));
  const context = await chromium.launchPersistentContext(dir, {
    viewport: { width: 1500, height: 920 },
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  await context.addInitScript(MARKS);
  try {
    const cold = await visit(context, `cold #${i + 1}`);
    console.log(line(cold)); results.push(cold);
    if (flag('phases')) console.log(`  AlmostCAD's start, step by step (s from the hub's navigation): ${cold.phases.join(' | ')}`);
    // the offline copy keeps files as they come; give it a moment to finish (a second visit reads them)
    await new Promise((r) => setTimeout(r, 4000));
    const warm = await visit(context, `warm #${i + 1}`);
    console.log(line(warm)); results.push(warm);
    if (flag('phases')) console.log(`  AlmostCAD's start, step by step (s from the hub's navigation): ${warm.phases.join(' | ')}`);
  } finally {
    await context.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
server.close();

const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const summary = ['cold', 'warm'].map((k) => {
  const rs = results.filter((r) => r.label.startsWith(k));
  const o = { label: `${k} median` };
  for (const f of ['hubPaint', 'hub', 'click', 'cadPaint', 'cadFrame', 'cadShell', 'cadReady', 'cadDone', 'clickToShell', 'clickToReady', 'bytesHubPaint', 'bytesShell', 'bytesReady', 'bytesAll', 'kept']) o[f] = median(rs.map((r) => r[f]));
  return o;
});
const head = `web startup bench: ${path.relative(ROOT, SITE) || SITE}, CPU x${CPU}, ${MBIT} Mbit/s shared line, ${RTT} ms to first byte, ${GZIP ? 'gzip on' : 'no compression'}, ${RUNS} run(s), ${new Date().toISOString()}`;
const text = [head, ...results.map(line), ...summary.map(line)].join('\n');
console.log(`\n${summary.map(line).join('\n')}`);
if (OUT) { fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true }); fs.appendFileSync(OUT, `${text}\n\n`); console.log(`written to ${OUT}`); }
