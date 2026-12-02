// In-canvas Render (R3) through real Electron and WebGPU (here the software adapter, allowed for the test at a small
// window, 2 samples and 2 bounces; a PC with a graphics card uses that): a plate and a block in RENDER; In-canvas Render
// on: the GPU bundle loads, the traced picture lies over the view (the view's own canvas see-through under it), the bar
// counts samples up to its quality's and says Done (denoised; or, as the denoiser loses the software adapter's device,
// it says so, and on again it finishes without it); turning the view starts it over; the automation's status; Capture Image while it
// renders saves its picture (a PNG of the render's size); Pause holds it; a command with handles shows the view;
// leaving RENDER stops it and takes the canvas away; no console errors from the render.
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-render.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
// WebGPU here is Dawn's SwiftShader adapter; its canvas needs Chromium's Vulkan (SwiftShader) to show a frame (with GL
// alone the canvas cannot be made and the device is lost at once: "A valid external Instance reference no longer exists")
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu',
  '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-render-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-render-work-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };
// Draft quality (the test makes it 2 samples: the software adapter is slow)
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark', inCanvasQuality: 'draft' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: false }));

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (x) => { log += x; });
proc.stderr.on('data', (x) => { log += x; });
let browser = null;
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const cad = await until(() => ctx.pages().find((x) => /^app:\/\/jdcad\/index\.html/.test(x.url())) || null, 90000);
  await cad.waitForFunction(() => window.jdcad?.doc && window.jdcad.automation, null, { timeout: 90000 });
  const errors = [];
  cad.on('console', (m) => { if (m.type() === 'error' && /in-canvas|render-gpu|webgpu|pathtrac/i.test(m.text())) errors.push(m.text()); });
  const call = (method, params = {}) => cad.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
  const ok = async (method, params, label = method) => { const r = await call(method, params); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };

  // a small page (the software adapter traces every pixel on the processor)
  await cad.setViewportSize({ width: 760, height: 520 }).catch(() => {});
  // ── a plate and a block, in RENDER ──
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [8, 5] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [10, 0], size: [3, 3] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '3 in', op: 'new' } });
  await ok('scene_settings', { action: 'open' });
  await ok('set_view', { view: 'iso' });

  // ── In-canvas Render on (the software adapter allowed for this test) ──
  // the software adapter is a hundred times slower than a graphics card: the same run with 2 samples (the bar's own
  // Draft is 64) and 2 bounces (the tracer's own is 15); the first part without the denoiser (on the software adapter
  // its network loses the device, and Chromium's GPU process starting again leaves the canvas blank here), the
  // denoiser's own run last
  const MAX = 2;
  const probe = await cad.evaluate(async (max) => {
    window.__JDCAD_RENDER_FALLBACK__ = true;
    window.__icTestNoDenoiser = true;
    const g = await import(new URL('render-gpu.js', location.href).href);
    const create = g.RenderSession.create;
    g.RenderSession.create = async (o) => {
      const s = await create.call(g.RenderSession, o);
      s.tracer.maxBounces = 2;
      if (window.__icTestNoDenoiser) s.setDenoiser = () => null;
      return s;
    };
    const ic = window.jdcad.inCanvas;
    const quality = ic.quality.bind(ic);
    ic.quality = () => ({ ...quality(), samples: max });
    return g.probeGPU({ allowFallback: true });
  }, MAX);
  const status = async () => (await call('in_canvas_render', { action: 'status' })).result;
  const doneOrLost = () => until(async () => { const s = await status(); return s.state === 'done' || s.problem ? s : null; }, 900000, 1000);
  if (!probe.ok) {
    // no WebGPU at all here: the button says so, and nothing is left on the canvas
    const r = await call('in_canvas_render', { action: 'start' });
    check(!r.ok && /WebGPU|graphics card/.test(r.error || ''), `no WebGPU in this machine: it says so (${r.error})`);
    check(await cad.evaluate(() => !document.querySelector('.ic-canvas') && !window.jdcad.inCanvas.on), 'and nothing stays on the canvas');
    console.log(`NOTE WebGPU unavailable here (${probe.reason}): the rest of the render checks need it`);
  } else {
    check(true, `WebGPU adapter: ${probe.adapter?.description || probe.adapter?.vendor || 'software'}${probe.adapter?.fallback ? ' (software)' : ''}`);
    const st0 = await ok('in_canvas_render', { action: 'start', wait_samples: 1 }, 'In-canvas Render starts');
    check(st0 && st0.samples >= 1 && st0.max === MAX, `it renders (${JSON.stringify(st0)})`);
    const dom = await cad.evaluate(() => ({
      canvas: !!document.querySelector('#canvas-wrap .ic-canvas'),
      viewHidden: getComputedStyle(document.querySelector('#canvas-wrap canvas.main-canvas')).opacity === '0',
      bar: document.querySelector('.ic-bar .ic-text')?.textContent || '',
      active: document.querySelector('.tb-big[data-cmd="render.inCanvas"]')?.classList.contains('active'),
    }));
    check(dom.canvas && dom.viewHidden, 'the traced picture lies over the view (the view see-through under it)');
    check(new RegExp(`Rendering \\d+ of ${MAX} samples|Done: ${MAX} samples`).test(dom.bar), `the bar counts the samples (${dom.bar})`);
    check(dom.active, 'the ribbon button shows it on');
    const done = await doneOrLost();
    check(!!done && !done.problem && done.state === 'done' && done.samples >= MAX, `it stops at ${MAX} samples and says Done (${JSON.stringify(done)})`);
    const doneText = await cad.evaluate(() => document.querySelector('.ic-bar .ic-text')?.textContent || '');
    check(new RegExp(`Done: ${MAX} samples`).test(doneText), `the bar says Done (${doneText})`);
    // the picture is not blank: some pixels differ from the corner's
    const varied = await cad.evaluate(() => {
      const c = window.jdcad.inCanvas.session.snapshot();
      const g = c.getContext('2d');
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let diff = 0;
      for (let i = 0; i < d.length; i += 4 * 97) if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 30) diff++;
      return { diff, w: c.width, h: c.height };
    });
    check(varied.diff > 20, `the picture shows the parts (${JSON.stringify(varied)})`);
    // Capture Image of the finished render: its picture, at its size
    const file0 = path.join(work, 'render-done.png');
    const cap0 = await ok('capture_image', { path: file0 }, 'Capture Image of the finished render');
    const png0 = fs.existsSync(file0) ? fs.readFileSync(file0) : Buffer.alloc(0);
    check(png0.length > 20000 && png0.readUInt32BE(0) === 0x89504e47, `a PNG of the render was written (${png0.length} bytes)`);
    check(cap0 && cap0.width === varied.w && cap0.height === varied.h, `at the render's own size (${cap0?.width} x ${cap0?.height})`);
    fs.mkdirSync(path.join(ROOT, 'scratch', 'shots'), { recursive: true });
    if (png0.length) fs.copyFileSync(file0, path.join(ROOT, 'scratch', 'shots', 'electron_render_done.png'));
    await cad.screenshot({ path: path.join(ROOT, 'scratch', 'shots', 'electron_render_window.png'), timeout: 120000 }).catch((e) => console.log(`NOTE no picture: ${e.message}`));

    // ── turning the view starts it over ──
    await ok('set_view', { view: 'top' });
    await sleep(300);
    const st1 = await status();
    check((st1.state === 'rendering' || st1.state === 'building') && st1.samples < MAX, `turning the view starts it over (${JSON.stringify(st1)})`);

    // ── Capture Image while it renders: the picture as it stands ──
    const file = path.join(work, 'render.png');
    const cap = await ok('capture_image', { path: file }, 'Capture Image while it renders');
    const png = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.alloc(0);
    check(png.length > 1000 && png.readUInt32BE(0) === 0x89504e47, `a PNG was written (${png.length} bytes)`);
    check(cap && cap.width === varied.w && cap.height === varied.h, `at the render's own size (${cap?.width} x ${cap?.height})`);

    // ── Pause holds it; a command with handles shows the view ──
    const p = await ok('in_canvas_render', { action: 'pause' });
    check(p?.state === 'paused' || p?.state === 'done', `Pause (${p?.state})`);
    await ok('in_canvas_render', { action: 'resume' });
    await cad.evaluate(() => window.jdcad.runCommand('render.sceneSettings'));
    await sleep(400);
    check(await cad.evaluate(() => document.querySelector('#canvas-wrap').classList.contains('ic-cmd')), 'a command open: the view shows again');
    await cad.evaluate(() => window.jdcad.cancelCommand());
    await sleep(400);
    check(await cad.evaluate(() => !document.querySelector('#canvas-wrap').classList.contains('ic-cmd')), 'closed: the picture again');

    // ── the denoiser: done and denoised on a card; on the software adapter its network loses the device: it says so,
    // and on again it finishes without the denoiser ──
    await ok('in_canvas_render', { action: 'stop' }, 'stopped');
    await cad.evaluate(() => { window.__icTestNoDenoiser = false; });
    await ok('in_canvas_render', { action: 'start', wait_samples: 1 }, 'on again, with the denoiser');
    let dn = await doneOrLost();
    if (dn?.problem) {
      check(/while it was denoising.*finish without the denoiser/.test(dn.problem), `the denoiser lost the device: it says so (${dn.problem})`);
      check(await cad.evaluate(() => !window.jdcad.inCanvas.on && !document.querySelector('.ic-canvas')), 'the render stopped, its canvas gone');
      const again = await ok('in_canvas_render', { action: 'start', wait_samples: 1 }, 'on again');
      check(again && !again.problem, `it runs again (${JSON.stringify(again)})`);
      dn = await doneOrLost();
      check(!!dn && !dn.problem && dn.state === 'done' && !dn.denoised && dn.samples >= MAX, `done without the denoiser (${JSON.stringify(dn)})`);
    } else check(!!dn && dn.state === 'done' && dn.denoised, `done and denoised (${JSON.stringify(dn)})`);

    // ── leaving RENDER stops it ──
    await ok('scene_settings', { action: 'close' });
    await sleep(300);
    check(await cad.evaluate(() => !window.jdcad.inCanvas.on && !document.querySelector('.ic-canvas') && !document.querySelector('.ic-bar')), 'leaving RENDER stops it and takes the canvas away');
    check(await cad.evaluate(() => getComputedStyle(document.querySelector('#canvas-wrap canvas.main-canvas')).opacity === '1'), 'the view is back');
  }
  check(errors.length === 0, `no console errors from the render${errors.length ? `: ${errors.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  check(false, `electron-render crashed: ${e.message}`);
} finally {
  try { await browser?.close(); } catch { /* gone */ }
  proc.kill('SIGKILL');
}
if (failed) console.log(`--- Electron's own output (last part) ---\n${log.slice(-4000)}`);
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASS');
process.exit(failed ? 1 : 0);
