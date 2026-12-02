// Lights, decals, depth of field, render to file and Publish Video through real Electron (0.113.0, c115r): WebGPU's
// software adapter (allowed for the test, 2 bounces, no denoiser: it loses that adapter's device) and Electron's own
// WebCodecs. A plate and a block in RENDER, the environment turned down; a spot light shining on the plate: the path
// tracer's scene carries the light, and a render with it is brighter than one with it off; a decal on the plate: its
// picture is one of the tracer's materials; depth of field on: the tracer's camera has the aperture and focus; render to
// file at 64 x 36 queues, finishes into the Render Gallery and is saved as a PNG of that size; publish_video writes an
// MP4 (H.264) of a turntable and a GIF, the viewport sized once for it; no console errors from the render.
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-render-file.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu',
  '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-rfile-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-rfile-work-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark', inCanvasQuality: 'draft' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: false }));

/** The mean brightness of a PNG's pixels (8-bit RGB / RGBA, no interlace), read here. */
function pngMean(buf) {
  let o = 8, w = 0, h = 0, ch = 4;
  const idat = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8);
    if (type === 'IHDR') { w = buf.readUInt32BE(o + 8); h = buf.readUInt32BE(o + 12); ch = buf[o + 17] === 6 ? 4 : 3; }
    if (type === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? out[y * stride + x - ch] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= ch && y ? out[(y - 1) * stride + x - ch] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      out[y * stride + x] = (line[x] + pred) & 255;
    }
  }
  let s = 0;
  for (let i = 0; i < out.length; i += ch) s += out[i] + out[i + 1] + out[i + 2];
  return { w, h, mean: s / (w * h * 3) };
}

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
  cad.on('console', (m) => { if (m.type() === 'error' && /render|webgpu|pathtrac|decal|video/i.test(m.text())) errors.push(m.text()); });
  const call = (method, params = {}) => cad.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
  const ok = async (method, params, label = method) => { const r = await call(method, params); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
  await cad.setViewportSize({ width: 760, height: 520 }).catch(() => {});

  // ── a plate and a block, in RENDER, the environment turned down ──
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [8, 5] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [10, 0], size: [3, 3] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '3 in', op: 'new' } });
  await ok('scene_settings', { action: 'set', brightness_lux: 20, background: 'solid_color', color: '#202020' });
  await ok('set_view', { view: 'iso' });

  const probe = await cad.evaluate(async () => {
    window.__JDCAD_RENDER_FALLBACK__ = true;
    const g = await import(new URL('render-gpu.js', location.href).href);
    const create = g.RenderSession.create;
    g.RenderSession.create = async (o) => { const s = await create.call(g.RenderSession, o); s.tracer.maxBounces = 2; s.setDenoiser = () => null; return s; };
    const ic = window.jdcad.inCanvas;
    const quality = ic.quality.bind(ic);
    ic.quality = () => ({ ...quality(), samples: 1 });
    return g.probeGPU({ allowFallback: true });
  });

  // ── a spot light, a decal, depth of field ──
  const sl = await ok('scene_light', { action: 'add', kind: 'spot', at: [4, -4, 14], aim: [4, 2.5, 0.5], intensity: 400000, cone_angle_deg: 70 }, 'a spot light on the plate');
  check(sl?.added?.kind === 'spot', 'the spot is in the design');
  const url = `data:image/png;base64,${(() => {
    // an orange 16 x 8 picture
    const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
    const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
    const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const ih = Buffer.alloc(13); ih.writeUInt32BE(16, 0); ih.writeUInt32BE(8, 4); ih[8] = 8; ih[9] = 6;
    const raw = Buffer.alloc(8 * 65); for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) { const o = y * 65 + 1 + x * 4; raw[o] = 240; raw[o + 1] = 138; raw[o + 2] = 36; raw[o + 3] = 255; }
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
  })()}`;
  await ok('add_feature', { command: 'decal', inputs: { image: url, faces: { body: 'Body1', face: { normal: [0, 0, 1] } }, at: [4, 2.5, 0.5], w: '4 in' } }, 'a decal on the plate');
  await until(() => cad.evaluate(() => window.jdcad.decals.shown.length === 1), 30000);
  check(await cad.evaluate(() => window.jdcad.decals.shown[0]?.data.triangles > 0), 'the decal lies on the plate');
  await ok('scene_settings', { action: 'set', dof: true, focus_distance: '20 in', f_stop: 2 }, 'depth of field on');

  if (!probe.ok) {
    const r = await call('render_to_file', { action: 'start', size: 'custom', width: 64, height: 36, samples: 1, wait: true });
    check(!r.ok && /WebGPU|graphics card/.test(r.error || ''), `no WebGPU here: render_to_file says so (${r.error})`);
    console.log(`NOTE WebGPU unavailable here (${probe.reason}): the tracer checks need it`);
  } else {
    // ── the in-canvas tracer's scene: the light, the decal's picture, the camera's aperture ──
    await ok('in_canvas_render', { action: 'start', wait_samples: 1 }, 'In-canvas Render starts');
    const sc = await cad.evaluate(() => {
      const s = window.jdcad.inCanvas.session;
      const lights = [], maps = [];
      s.built.scene.traverse((o) => { if (o.isLight && !o.isAmbientLight) lights.push(o.type); if (o.isMesh && o.material?.map) maps.push(o.material.map.image?.width); });
      return { lights, maps, fStop: s.camera.fStop, focus: s.camera.focusDistance };
    });
    check(sc.lights.includes('SpotLight'), `the tracer's scene has the spot light (${sc.lights})`);
    check(sc.maps.length === 1, `the decal's picture is one of its materials (${sc.maps})`);
    check(Math.abs(sc.fStop - 2) < 1e-9 && Math.abs(sc.focus - 0.508) < 1e-6, `its camera has the aperture and focus (f/${sc.fStop}, ${sc.focus} m)`);
    await ok('in_canvas_render', { action: 'stop' });

    // ── render to file: queued, done into the gallery, saved; with the light off it is darker ──
    const r1 = await ok('render_to_file', { action: 'start', size: 'custom', width: 64, height: 36, samples: 2, denoise: false, name: 'Lit', wait: true, wait_seconds: 600 }, 'render to file (light on)');
    check(r1?.render?.state === 'done', `done (${JSON.stringify(r1?.render)})`);
    await ok('scene_light', { action: 'edit', light: 'Spot Light 1', on: false }, 'the light off');
    const r2 = await ok('render_to_file', { action: 'start', size: 'custom', width: 64, height: 36, samples: 2, denoise: false, name: 'Dark', wait: true, wait_seconds: 600 }, 'render to file (light off)');
    check(r2?.render?.state === 'done', 'done again');
    const list = await ok('render_to_file', { action: 'list' });
    check(list?.gallery?.map((g) => g.name).join(',') === 'Lit,Dark' && list.gallery[0].size === '64 x 36', `both in the Render Gallery (${JSON.stringify(list?.gallery)})`);
    const f1 = path.join(work, 'lit.png'), f2 = path.join(work, 'dark.png');
    await ok('render_to_file', { action: 'save', render: 'Lit', path: f1 }, 'save Lit');
    await ok('render_to_file', { action: 'save', render: 'Dark', path: f2 }, 'save Dark');
    const a = fs.existsSync(f1) ? pngMean(fs.readFileSync(f1)) : null, b = fs.existsSync(f2) ? pngMean(fs.readFileSync(f2)) : null;
    check(a && a.w === 64 && a.h === 36, `a 64 x 36 PNG (${a?.w} x ${a?.h})`);
    check(a && b && a.mean > b.mean + 2, `the spot light brightens the render (${a?.mean.toFixed(1)} vs ${b?.mean.toFixed(1)})`);
    fs.mkdirSync(path.join(ROOT, 'scratch', 'shots'), { recursive: true });
    if (a) fs.copyFileSync(f1, path.join(ROOT, 'scratch', 'shots', 'electron_render_file_lit.png'));
    const del = await ok('render_to_file', { action: 'delete', render: 'Dark' });
    check(del?.gallery?.length === 1, 'delete takes one out of the gallery');
  }

  // ── Publish Video in Electron: an MP4 (H.264) and a GIF of a turntable ──
  const mp4 = path.join(work, 'turn.mp4');
  // (0.115.0 fix) the viewport is sized for the video once and put back once, not twice a frame (the resizes were three
  // quarters of a video's time), and the screen's canvas is as it was afterwards
  await cad.evaluate(() => { const r = window.jdcad.vp.renderer; window.__sizes = 0; const s0 = r.setSize.bind(r); r.setSize = (...a) => { window.__sizes++; return s0(...a); }; window.__fit0 = window.jdcad.vp.dom.style.objectFit; window.__w0 = window.jdcad.vp.width; });
  const v = await call('publish_video', { source: 'turntable', seconds: 1, size: '720p', fps: 24, path: mp4 });
  const sized = await cad.evaluate(() => ({ n: window.__sizes, fit: window.jdcad.vp.dom.style.objectFit === window.__fit0, w: window.jdcad.vp.width === window.__w0 }));
  check(sized.n <= 4 && sized.fit && sized.w, `the viewport sized once for the video's 24 frames and put back (${sized.n} resizes)`);
  if (v.ok) {
    const b = fs.readFileSync(mp4);
    check(b.subarray(4, 8).toString() === 'ftyp' && b.includes(Buffer.from('avcC')) && v.result.frames === 24, `an MP4 (H.264) of the turntable (${b.length} bytes, ${v.result.frames} frames)`);
  } else check(false, `publish_video MP4 in Electron: ${v.error}`);
  const gif = path.join(work, 'turn.gif');
  const g = await ok('publish_video', { source: 'turntable', seconds: 1, size: '720p', fps: 24, format: 'gif', path: gif }, 'a GIF of the turntable');
  check(g && fs.readFileSync(gif).subarray(0, 6).toString() === 'GIF89a', 'GIF89a');
  check(errors.length === 0, `no console errors from the render${errors.length ? `: ${errors.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  check(false, `electron-render-file crashed: ${e.message}`);
} finally {
  try { await browser?.close(); } catch { /* gone */ }
  proc.kill('SIGKILL');
  try { fs.rmSync(work, { recursive: true, force: true }); fs.rmSync(profile, { recursive: true, force: true }); } catch { /* gone */ }
}
if (failed) console.log(`--- Electron's own output (last part) ---\n${log.slice(-4000)}`);
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASS');
process.exit(failed ? 1 : 0);
