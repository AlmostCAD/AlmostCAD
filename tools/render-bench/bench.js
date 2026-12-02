// P0 render bench (dev tool, never shipped in JDcad): measures the WebGPU path tracer on this computer's GPU with real
// JDcad assemblies (scene files exported from the app) and synthetic scenes, and answers the plan's open questions
// (emissive light, tone mapping on the tracer's picture, decals on a face, which way is up, depth of field in an inch
// design, raster versus traced look, a lost GPU, video codecs). Runs in the bench's Electron window; window.runBench.

import { probeGPU, RenderSession, THREE } from '../../src/render/gpu/session.js';
import * as GL from 'three';
import { generateEnvironment, RECIPES } from '../../src/render/envgen.js';
import { buildSceneData, unpackScene, toRenderPoint } from '../../src/render/scene.js';
import { synthScene, materialBalls, box, sphere, camera } from './synth.js';

const logs = [];
const log = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); logs.push(`${(performance.now() / 1000).toFixed(1)}s ${s}`); console.log('[bench]', s); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// not requestAnimationFrame: the bench window may be hidden, and a hidden page gets no animation frames
const frame = () => new Promise((r) => setTimeout(r, 0));

let ENV = null;
function studioEnv() { return (ENV ??= generateEnvironment(RECIPES.studio, 1024, 512)); }
const BLACK = { width: 4, height: 2, data: new Float32Array(4 * 2 * 4).fill(0).map((v, i) => ((i % 4) === 3 ? 1 : 0)) };

function newCanvas() {
  const c = document.createElement('canvas');
  c.style.cssText = 'width:320px;height:180px;display:block';
  document.body.append(c);
  return c;
}

/** Mean sRGB (0-255) and luminance of a pixel box on a 2D canvas. */
function regionStats(c2d, cx, cy, r) {
  const x0 = Math.max(0, Math.round(cx - r)), y0 = Math.max(0, Math.round(cy - r));
  const w = Math.max(1, Math.min(c2d.width - x0, Math.round(2 * r))), h = Math.max(1, Math.min(c2d.height - y0, Math.round(2 * r)));
  const d = c2d.getContext('2d').getImageData(x0, y0, w, h).data;
  let R = 0, G = 0, B = 0, red = 0, grad = 0;
  const n = w * h;
  for (let i = 0; i < n; i++) {
    const r8 = d[i * 4], g8 = d[i * 4 + 1], b8 = d[i * 4 + 2];
    R += r8; G += g8; B += b8;
    if (r8 > 1.8 * g8 && r8 > 1.8 * b8 && r8 > 60) red++;
    if (i % w) {
      const L = 0.2126 * r8 + 0.7152 * g8 + 0.0722 * b8;
      const j = i - 1;
      const L2 = 0.2126 * d[j * 4] + 0.7152 * d[j * 4 + 1] + 0.0722 * d[j * 4 + 2];
      grad += Math.abs(L - L2);
    }
  }
  return { rgb: [R / n, G / n, B / n], lum: (0.2126 * R + 0.7152 * G + 0.0722 * B) / n, red: red / n, grad: grad / (n - h) };
}

/** Where a JDcad point lands on the picture (pixels), through the session's camera. */
function pixelOf(session, p, s) {
  const v = new THREE.Vector3(...toRenderPoint(p, s)).project(session.camera);
  return [(v.x * 0.5 + 0.5) * session.width, (-v.y * 0.5 + 0.5) * session.height];
}

const toJpeg = (c, q = 0.85, maxW = 960) => {
  const k = Math.min(1, maxW / c.width);
  const o = document.createElement('canvas');
  o.width = Math.round(c.width * k); o.height = Math.round(c.height * k);
  o.getContext('2d').drawImage(c, 0, 0, o.width, o.height);
  return o.toDataURL('image/jpeg', q);
};

/**
 * Accumulate for up to `seconds` (or until every pixel has `stopAt` samples), timing every call with the GPU drained,
 * so maxCallMs is the longest single piece of GPU work (what Windows' 2-second watchdog sees).
 */
async function accumulate(session, { seconds = 20, stopAt = 256, marks = [16, 64, 256] } = {}) {
  session.tracer.reset();
  const t0 = performance.now();
  let calls = 0, maxCall = 0, sum = 0;
  const reached = {};
  let k = { min: 0, avg: 0, samplesPerSecond: 0 };
  while (performance.now() - t0 < seconds * 1000) {
    const c0 = performance.now();
    session.sample();
    await session.idle();
    const dt = performance.now() - c0;
    calls++; sum += dt; if (dt > maxCall) maxCall = dt;
    if (session.lost) break;
    if (calls % 6 === 0) {
      k = await session.counts();
      for (const m of marks) if (reached[m] === undefined && k.min >= m) reached[m] = Math.round(performance.now() - t0);
      if (k.min >= stopAt) break;
      await frame();   // let the window breathe
    }
  }
  k = await session.counts();
  for (const m of marks) if (reached[m] === undefined && k.min >= m) reached[m] = Math.round(performance.now() - t0);
  return {
    seconds: +((performance.now() - t0) / 1000).toFixed(2), calls, maxCallMs: +maxCall.toFixed(1), avgCallMs: +(sum / Math.max(1, calls)).toFixed(1),
    minSamples: k.min, avgSamples: +(+k.avg).toFixed(1), samplesPerSecond: +(+k.samplesPerSecond).toFixed(2), msTo: reached,
  };
}

function disposeBuilt(session) {
  const b = session.built;
  if (!b) return;
  for (const g of b.geometries) { g.boundsTree = null; g.dispose(); }
  for (const m of b.materials) m.dispose();
  b.ground?.geometry.dispose();
  session.built = null;
}

async function loadSceneFile(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return unpackScene(await r.arrayBuffer());
}

// ---------------------------------------------------------------- the main measurements
async function benchScene(session, spec, cfg, results) {
  const out = { name: spec.name, kind: spec.file ? 'real' : 'synthetic' };
  try {
    const t0 = performance.now();
    const data = spec.file ? await loadSceneFile(spec.file) : buildSceneData(synthScene(spec.synth));
    out.loadMs = Math.round(performance.now() - t0);
    out.stats = data.stats;
    out.memory = {
      vertexBufferMB: +((data.stats.vertices * 80) / 2 ** 20).toFixed(1),
      accumulation1080MB: +((1920 * 1080 * 36) / 2 ** 20).toFixed(1),
      accumulation4kMB: +((3840 * 2160 * 36) / 2 ** 20).toFixed(1),
    };
    log(`scene ${spec.name}: ${data.stats.items} items, ${data.stats.triangles} tris (${data.stats.uniqueTriangles} unique), ${data.stats.vertices} verts`);
    session.setSize(cfg.w, cfg.h);
    await frame();
    out.setup = session.setScene(data, { environment: studioEnv(), background: 'environment', ground: { color: '#9a9ea3' } });
    for (const k of Object.keys(out.setup)) if (typeof out.setup[k] === 'number') out.setup[k] = Math.round(out.setup[k]);
    log(`  setup`, out.setup);
    out.hd = await accumulate(session, { seconds: cfg.seconds1080, stopAt: 256 });
    log(`  1080p`, out.hd);
    if (!session.lost) results.images[`scene-${spec.name}`] = toJpeg(session.snapshot());
    if (!session.lost && cfg.seconds4k > 0) {
      session.setSize(3840, 2160);
      out.uhd = await accumulate(session, { seconds: cfg.seconds4k, stopAt: 64, marks: [4, 16, 64] });
      log(`  4K`, out.uhd);
      session.setSize(cfg.w, cfg.h);
    }
  } catch (e) {
    out.error = String(e?.stack || e);
    log(`  ERROR ${out.error}`);
  }
  disposeBuilt(session);
  return out;
}

async function benchDenoise(session, spec, cfg, results) {
  const out = { name: spec.name };
  try {
    const data = spec.file ? await loadSceneFile(spec.file) : buildSceneData(synthScene(spec.synth));
    session.setSize(cfg.w, cfg.h);
    session.setScene(data, { environment: studioEnv(), background: 'environment' });
    const den = session.setDenoiser(cfg.weights);
    session.tracer.maxSamples = cfg.denoiseSamples;
    const t0 = performance.now();
    let tReached = null, maxCall = 0;
    while (performance.now() - t0 < 120000) {
      const c0 = performance.now();
      session.sample();
      await session.idle();
      maxCall = Math.max(maxCall, performance.now() - c0);
      if (tReached === null) { const k = await session.counts(); if (k.min >= cfg.denoiseSamples) { tReached = performance.now(); results.images[`denoise-${spec.name}-noisy`] = toJpeg(session.snapshot()); } }
      if (den.complete) break;
      if (session.lost) break;
    }
    out.samples = cfg.denoiseSamples;
    out.msToSamples = tReached ? Math.round(tReached - t0) : null;
    out.denoiseMs = tReached && den.complete ? Math.round(performance.now() - tReached) : null;
    out.complete = !!den.complete;
    out.maxCallMs = +maxCall.toFixed(1);
    if (den.complete) results.images[`denoise-${spec.name}-clean`] = toJpeg(session.snapshot());
    log('denoise', out);
  } catch (e) { out.error = String(e?.stack || e); log(`denoise ERROR ${out.error}`); }
  session.setDenoiser(null);
  session.tracer.maxSamples = 0;
  disposeBuilt(session);
  return out;
}

// ---------------------------------------------------------------- the open questions (small scenes)
let SMALL = 1;   // the cloud smoke run draws everything at a quarter size
async function freshSession(probe, w, h, opts = {}) {
  return RenderSession.create({ canvas: newCanvas(), width: Math.round(w * SMALL), height: Math.round(h * SMALL), probe, ...opts });
}

async function trapEmissive(probe) {
  const run = async (intensity) => {
    const s = await freshSession(probe, 640, 360);
    const floor = { id: 'floor', mesh: box([-30, -30, -1], [30, 30, 0]), material: { color: '#d0d0d0', roughness: 0.8 } };
    const panel = { id: 'panel', mesh: box([-5, -5, 12], [5, 5, 12.2]), material: { color: '#000000', roughness: 0.5, emissive: '#ffffff', emissiveIntensity: intensity } };
    const data = buildSceneData({ items: [floor, panel], camera: camera([0, -60, 40], [0, 0, 0]) });
    s.setScene(data, { environment: BLACK, background: '#000000', ground: null });
    await accumulate(s, { seconds: 8, stopAt: 32, marks: [] });
    const snap = s.snapshot();
    const [x, y] = pixelOf(s, [0, 0, 0], data.metresPerInch);
    const st = regionStats(snap, x, y + 30, 20);
    const img = toJpeg(snap, 0.85, 640);
    s.dispose();
    return { st, img };
  };
  const on = await run(25), off = await run(0);
  return { verdict: on.st.lum > off.st.lum + 10 ? 'yes' : 'no', floorUnderPanelLum: +on.st.lum.toFixed(1), withoutEmissionLum: +off.st.lum.toFixed(1), img: on.img, note: 'tgp: emissive surfaces light the scene but without MIS (noisier)' };
}

async function trapUp(probe) {
  const s = await freshSession(probe, 640, 360);
  const ball = { id: 'ball', mesh: sphere(5, [0, 0, 6], 64, 32), material: { color: '#ffffff', roughness: 0.9 } };
  const data = buildSceneData({ items: [ball], camera: camera([0, -40, 6], [0, 0, 6]) });
  s.setScene(data, { environment: generateEnvironment(RECIPES.dark, 512, 256), background: '#000000', ground: null });
  await accumulate(s, { seconds: 8, stopAt: 32, marks: [] });
  const snap = s.snapshot();
  const top = pixelOf(s, [0, -3.5, 9.5], data.metresPerInch), bot = pixelOf(s, [0, -3.5, 2.5], data.metresPerInch);
  const a = regionStats(snap, top[0], top[1], 6), b = regionStats(snap, bot[0], bot[1], 6);
  const img = toJpeg(snap, 0.85, 640);
  s.dispose();
  return { verdict: a.lum > b.lum * 3 + 5 ? 'up is up' : 'WRONG WAY', topLum: +a.lum.toFixed(1), bottomLum: +b.lum.toFixed(1), img, note: 'key light recipe at elevation 89 (AlmostCAD +Z) must light the top of the ball' };
}

async function trapToneMapping(probe) {
  const out = {};
  for (const tm of ['none', 'neutral', 'aces', 'agx']) {
    const s = await freshSession(probe, 480, 270, { toneMapping: tm });
    const ball = { id: 'ball', mesh: sphere(5, [0, 0, 5], 48, 24), material: { color: '#ffffff', roughness: 0.6 } };
    const data = buildSceneData({ items: [ball], camera: camera([0, -40, 8], [0, 0, 5]) });
    s.setScene(data, { environment: studioEnv(), background: 'environment', ground: null });
    await accumulate(s, { seconds: 5, stopAt: 16, marks: [] });
    const snap = s.snapshot();
    const [x, y] = pixelOf(s, [0, -5, 7], data.metresPerInch);
    out[tm] = +regionStats(snap, x, y, 5).lum.toFixed(1);
    s.dispose();
  }
  out.verdict = Math.abs(out.none - out.neutral) > 3 ? 'tone mapping is applied to the traced picture' : 'NO DIFFERENCE (tone mapping not applied)';
  return out;
}

async function trapDecal(probe) {
  const res = {};
  for (const [label, dz] of [['offset 0.001 in', 0.001], ['offset 0.0001 in', 0.0001], ['coplanar', 0]]) {
    const s = await freshSession(probe, 640, 360);
    const plate = { id: 'plate', mesh: box([-10, -10, -0.5], [10, 10, 0]), material: { color: '#c8c8c8', roughness: 0.5 } };
    const q = { positions: new Float32Array([-3, -3, dz, 3, -3, dz, 3, 3, dz, -3, 3, dz]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) };
    const decal = { id: 'decal', mesh: q, material: { color: '#d01010', roughness: 0.5 } };
    const data = buildSceneData({ items: [plate, decal], camera: camera([0, -30, 30], [0, 0, 0]) });
    s.setScene(data, { environment: studioEnv(), background: '#202020', ground: null });
    await accumulate(s, { seconds: 6, stopAt: 64, marks: [] });
    const snap = s.snapshot();
    const [x, y] = pixelOf(s, [0, 0, 0], data.metresPerInch);
    res[label] = +regionStats(snap, x, y, 12).red.toFixed(3);
    if (dz === 0.001) res.img = toJpeg(snap, 0.85, 640);
    s.dispose();
  }
  res.verdict = res['offset 0.001 in'] > 0.95 ? 'a patch 0.001 in off the face shows cleanly' : 'decal patch shows speckle';
  return res;
}

async function trapDOF(probe) {
  const comb = (x0, y, z0, n = 9) => {
    const items = [];
    for (let k = 0; k < n; k++) items.push({ id: `t${y}-${k}`, mesh: box([x0 + k * 0.8, y, z0], [x0 + k * 0.8 + 0.4, y + 0.4, z0 + 6]), material: { color: '#111111', roughness: 0.6 } });
    return items;
  };
  const back = { id: 'back', mesh: box([-60, 300, -40], [60, 301, 60]), material: { color: '#f2f2f2', roughness: 0.9 } };
  const near = comb(-6, 0, 0), far = comb(2, 160, 0);
  const cam = camera([0, -40, 3], [0, 0, 3], { fov: 20 });
  const run = async (dof) => {
    const s = await freshSession(probe, 960, 540);
    const data = buildSceneData({ items: [back, ...near, ...far], camera: cam });
    s.setScene(data, { environment: studioEnv(), background: '#f2f2f2', ground: null, dof });
    await accumulate(s, { seconds: 8, stopAt: 64, marks: [] });
    const snap = s.snapshot();
    const n = pixelOf(s, [-2.8, 0, 3], data.metresPerInch), f = pixelOf(s, [5.2, 160, 3], data.metresPerInch);
    const r = { near: +regionStats(snap, n[0], n[1], 14).grad.toFixed(2), far: +regionStats(snap, f[0], f[1], 6).grad.toFixed(2), img: toJpeg(snap, 0.85, 960) };
    if (dof) {
      // thin lens: blur circle on the film for the far comb when focused on the near one
      const fmm = s.camera.getFocalLength(), N = dof.fStop, d1 = 40 * 25.4, d2 = 200 * 25.4;
      const coc = (fmm / N) * fmm * Math.abs(d2 - d1) / (d2 * (d1 - fmm));
      r.expectedFarBlurPx = +((coc / s.camera.getFilmHeight()) * s.height).toFixed(1);
    }
    s.dispose();
    return r;
  };
  const off = await run(null);
  const on = await run({ fStop: 2.8, focusDistance: 40 * 0.0254 });
  return {
    verdict: on.far < off.far * 0.6 && on.near > off.near * 0.6 ? 'depth of field works in metres (inch design converted at the boundary)' : 'CHECK the depth of field',
    sharpness: { nearNoDof: off.near, farNoDof: off.far, nearDof: on.near, farDof: on.far },
    expectedFarBlurPx: on.expectedFarBlurPx, img: on.img,
  };
}

async function trapRasterVsTraced(probe) {
  const mb = materialBalls();
  const data = buildSceneData({ items: mb.items, camera: mb.camera });
  const env = studioEnv();
  // traced
  const s = await freshSession(probe, 1280, 720);
  s.setScene(data, { environment: env, background: 'environment', ground: { color: '#9a9ea3' } });
  const acc = await accumulate(s, { seconds: 20, stopAt: 256, marks: [] });
  const traced = s.snapshot();
  const balls = mb.balls.map((p) => pixelOf(s, [p[0], p[1] - 1.5, p[2] + 1], data.metresPerInch));
  const camT = s.camera;
  // raster: the WebGL renderer the Realistic display will use, same scene, same environment, same tone mapping
  const c = document.createElement('canvas');
  c.width = 1280; c.height = 720;
  const gl = new GL.WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(1);
  gl.setSize(1280, 720, false);
  gl.toneMapping = GL.NeutralToneMapping;
  gl.outputColorSpace = GL.SRGBColorSpace;
  const scene = s.built.scene;
  gl.render(scene, camT);
  const raster = document.createElement('canvas');
  raster.width = 1280; raster.height = 720;
  raster.getContext('2d').drawImage(c, 0, 0);
  const rows = PALETTE_NAMES.map((name, k) => {
    const a = regionStats(traced, balls[k][0], balls[k][1], 8), b = regionStats(raster, balls[k][0], balls[k][1], 8);
    return { finish: name, traced: a.rgb.map((v) => Math.round(v)), raster: b.rgb.map((v) => Math.round(v)), diff: Math.round(Math.hypot(a.rgb[0] - b.rgb[0], a.rgb[1] - b.rgb[1], a.rgb[2] - b.rgb[2])) };
  });
  const side = document.createElement('canvas');
  side.width = 1280; side.height = 360;
  const g2 = side.getContext('2d');
  g2.drawImage(raster, 0, 0, 640, 360); g2.drawImage(traced, 640, 0, 640, 360);
  gl.dispose();
  disposeBuilt(s);
  s.dispose();
  return { samples: acc.minSamples, rows, img: side.toDataURL('image/jpeg', 0.88), note: 'left: raster (WebGL, PMREM of the same environment); right: path traced' };
}
const PALETTE_NAMES = ['galvanized', 'stainless', 'gloss powder coat (red)', 'rubber', 'mill aluminium'];

async function trapDeviceLost(probe) {
  const s = await freshSession(probe, 640, 360);
  const data = buildSceneData(synthScene({ triangles: 20000, bodies: 4 }));
  s.setScene(data, { environment: studioEnv() });
  await accumulate(s, { seconds: 2, stopAt: 4, marks: [] });
  const t0 = performance.now();
  s.device.destroy();
  // a device destroyed on purpose resolves device.lost with reason 'destroyed' (three's onDeviceLost skips that one);
  // a real driver reset arrives as reason 'unknown' through the same promise
  for (let i = 0; i < 60 && !s.anyLoss; i++) await sleep(50);
  const noticed = !!s.anyLoss;
  const noticeMs = Math.round(performance.now() - t0);
  s.dispose();
  // recovery: a new renderer, tracer and scene from the same data
  let recovered = false, err = null;
  try {
    const s2 = await freshSession(probe, 640, 360);
    s2.setScene(data, { environment: studioEnv() });
    const a = await accumulate(s2, { seconds: 3, stopAt: 8, marks: [] });
    recovered = a.minSamples >= 1 && regionStats(s2.snapshot(), 320, 180, 100).lum > 5;
    s2.dispose();
  } catch (e) { err = String(e); }
  return { noticed, noticeMs, lostReason: s.anyLoss?.reason || '', recovered, error: err };
}

async function codecs() {
  const out = {};
  if (typeof VideoEncoder === 'undefined') return { available: false };
  for (const [name, codec] of [['H.264 high', 'avc1.640028'], ['H.264 baseline', 'avc1.42001f'], ['VP9', 'vp09.00.10.08'], ['AV1', 'av01.0.08M.08']]) {
    try {
      const r = await VideoEncoder.isConfigSupported({ codec, width: 1920, height: 1080, bitrate: 8_000_000, framerate: 30 });
      out[name] = !!r.supported;
    } catch (e) { out[name] = `error: ${e.message}`; }
  }
  return out;
}

// ---------------------------------------------------------------- entry
export async function runBench(cfg) {
  cfg = { w: 1920, h: 1080, seconds1080: 25, seconds4k: 8, denoiseSamples: 64, scenes: [], denoiseScene: null, traps: true, allowFallback: false, ...cfg };
  SMALL = cfg.small ? 0.25 : 1;
  const results = { started: new Date().toISOString(), cfg: { ...cfg, weights: undefined }, images: {}, scenes: [], traps: {}, logs };
  results.userAgent = navigator.userAgent;
  results.probe = await probeGPU({ allowFallback: cfg.allowFallback });
  log('probe', results.probe);
  results.platform = { sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined', crossOriginIsolated: !!globalThis.crossOriginIsolated, hardwareConcurrency: navigator.hardwareConcurrency, codecs: await codecs() };
  log('platform', results.platform);
  if (!results.probe.ok) return results;
  const session = await RenderSession.create({ canvas: newCanvas(), width: cfg.w, height: cfg.h, probe: results.probe });
  results.tracerDefaults = { frameBudget: session.tracer.frameBudget, maxBounces: session.tracer.maxBounces };
  for (const spec of cfg.scenes) {
    if (session.lost) break;
    results.scenes.push(await benchScene(session, spec, cfg, results));
  }
  if (cfg.denoiseScene && cfg.weights && !session.lost) results.denoise = await benchDenoise(session, cfg.denoiseScene, cfg, results);
  results.mainSessionLost = session.lost;
  session.dispose();
  if (cfg.traps) {
    const traps = [['emissive', trapEmissive], ['up', trapUp], ['toneMapping', trapToneMapping], ['decal', trapDecal], ['dof', trapDOF], ['rasterVsTraced', trapRasterVsTraced], ['deviceLost', trapDeviceLost]];
    for (const [name, fn] of traps) {
      try {
        log(`trap ${name}`);
        const r = await fn(results.probe);
        if (r.img) { results.images[`trap-${name}`] = r.img; delete r.img; }
        results.traps[name] = r;
        log(`  ${name}`, r);
      } catch (e) { results.traps[name] = { error: String(e?.stack || e) }; log(`  ${name} ERROR ${e}`); }
    }
  }
  results.finished = new Date().toISOString();
  return results;
}

window.runBench = runBench;
window.benchReady = true;
