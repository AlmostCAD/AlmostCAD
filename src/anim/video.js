// Publish Video: a storyboard, a motion study or a turntable drawn frame by frame and saved as an MP4 (H.264, encoded in
// the page by the browser's own WebCodecs VideoEncoder, put in its file by src/core/mp4.js) or an animated GIF (our own
// encoder, src/core/gif.js). The design is drawn the way RENDER or DESIGN shows it at the size asked, and put back
// exactly as it was after (no undo step, not marked changed).
//
//   videoPlan({size, fps, seconds, format}) -> {w, h, frames, fps, codec, bitrate}   (checked: refusals in words)
//   publishVideo(app, {source, storyboard, study, seconds, size, fps, format, background, onProgress, cancelled})
//     -> {bytes, frames, width, height, format, seconds}
import { Quaternion, Vector3 } from 'three';
import DEF from '../render/data/render-defaults.json' with { type: 'json' };
import { captureSession, ONLY_BODIES } from '../view/capture.js';
import { muxMP4 } from '../core/mp4.js';
import { encodeGIF } from '../core/gif.js';
import { normalizeStudy, studyParams, valuesAt } from '../motion/study.js';
import { formatValueExpr } from '../motion/values.js';
import { duration } from './storyboard.js';

export const VIDEO_SIZES = DEF.videoSizes;
export const VIDEO_RATES = DEF.videoRates;
export const MAX_VIDEO_SECONDS = 600;
const MAX_GIF_FRAMES = 600;

/** The frames a video takes and their size; GIFs at most gifMaxWidth wide (a bigger GIF is too big to send). */
export function videoPlan({ size = '1080p', fps = 30, seconds = 5, format = 'mp4' } = {}) {
  const sz = VIDEO_SIZES.find((s) => s.id === size);
  if (!sz) throw new Error(`Size: one of ${VIDEO_SIZES.map((s) => s.id).join(', ')}`);
  if (!VIDEO_RATES.includes(Number(fps))) throw new Error(`Frame Rate: one of ${VIDEO_RATES.join(', ')}`);
  if (!(seconds > 0)) throw new Error('The video has no length: add actions to the storyboard (or give the turntable its seconds)');
  if (seconds > MAX_VIDEO_SECONDS) throw new Error(`A video is at most ${MAX_VIDEO_SECONDS / 60} minutes`);
  const gif = format === 'gif';
  let w = sz.w, h = sz.h;
  if (gif && w > DEF.gifMaxWidth) { const k = DEF.gifMaxWidth / w; w = DEF.gifMaxWidth; h = Math.round((h * k) / 2) * 2; }
  // (0.118.0) a GIF's frame shows a whole number of hundredths, 2 at least (most viewers): at most 50 frames a second
  const asked = Number(fps);
  const rate = gif ? Math.min(asked, GIF_MAX_FPS) : asked;
  // (a GIF's first and last frames both shown: no more frames than 2 hundredths each fill the length)
  const frames = Math.max(2, gif ? Math.min(Math.round(seconds * rate) + 1, Math.floor(Math.round(seconds * 100) / 2)) : Math.round(seconds * rate));
  if (gif && frames > MAX_GIF_FRAMES) throw new Error(`A GIF is at most ${MAX_GIF_FRAMES} frames: ${frames} at ${rate} frames a second (lower the frame rate, or make an MP4)`);
  return { w, h, frames, fps: rate, ...(rate !== asked ? { fpsAsked: asked } : {}), seconds, codec: sz.avc, bitrate: sz.bitrate, format: gif ? 'gif' : 'mp4', label: sz.label };
}

/** (0.118.0) The most frames a second a GIF plays (a frame is 2 hundredths at the least). */
export const GIF_MAX_FPS = 50;

/**
 * (0.118.0) Each GIF frame's delay in hundredths of a second, its rounding carried to the next, so the frames together
 * play exactly `seconds` (to the hundredth): 46 frames over 1.5 s are 150 hundredths, not 46 x 3 = 138.
 */
export function gifDelays(frames, seconds) {
  const total = Math.round(seconds * 100);
  const out = [];
  let before = 0;
  for (let k = 0; k < frames; k++) {
    const upTo = Math.round((total * (k + 1)) / frames);
    out.push(Math.max(2, upTo - before));
    before += out[k];
  }
  return out;
}

/** Can this copy encode H.264 here? (WebCodecs needs a secure page; some builds leave H.264 out.) */
export async function canEncodeMP4(plan) {
  if (typeof VideoEncoder === 'undefined') return false;
  try {
    const s = await VideoEncoder.isConfigSupported({ codec: plan.codec, width: plan.w, height: plan.h, bitrate: plan.bitrate, framerate: plan.fps });
    return !!s.supported;
  } catch { return false; }
}

/** How long a source runs (seconds). */
export function sourceSeconds(app, { source, storyboard, study, seconds }) {
  if (source === 'storyboard') { const sb = app.animWs?.find(storyboard) || app.animWs?.current(); return sb ? duration(sb) : 0; }
  if (source === 'study') { const s = app.motion?.get(study) || app.motion?.studyInUse(); return s ? normalizeStudy(s).seconds : 0; }
  return Number(seconds) || DEF.turntableSeconds;
}

/** Each frame's set-up: how the design is put at time t (and put back at the end). */
async function frameSource(app, o) {
  const vp = app.vp;
  if (o.source === 'storyboard') {
    const ws = app.animWs;
    const sb = ws.find(o.storyboard) || ws.current();
    if (!sb) throw new Error(o.storyboard ? `There is no storyboard "${o.storyboard}"` : 'There is no storyboard yet: add actions in ANIMATION first');
    const wasWs = app.workspace;
    if (app.workspace !== 'animation') await app.setWorkspace('animation');
    const was = { current: ws.data().current, t: ws.t, view: ws.viewNow() };
    if (sb.id !== was.current) ws.setCurrent(sb.id);
    ws.pause();
    return {
      seconds: duration(sb),
      at: async (t) => { ws.setTime(t, { camera: true }); },
      done: async () => {
        if (sb.id !== was.current) ws.setCurrent(was.current);
        ws.setTime(was.t, { camera: false });
        ws.setView(was.view);
        // published from another workspace: back there
        if (wasWs !== 'animation') await app.setWorkspace(wasWs);
      },
    };
  }
  if (o.source === 'study') {
    const mo = app.motion;
    const s0 = mo?.get(o.study) || mo?.studyInUse();
    if (!s0) throw new Error(o.study ? `There is no motion study "${o.study}"` : 'No motion study yet — make one with Motion Study on the SOLID tab');
    const problems = mo.problems(s0);
    if (problems.length) throw new Error(`${s0.name}: ${problems[0].text}`);
    const s = normalizeStudy(s0);
    const doc = app.doc;
    const params = studyParams(s).filter((p) => doc.param(p));
    if (!params.length) throw new Error('The study moves nothing');
    mo.pause?.();
    const saved = Object.fromEntries(params.map((p) => [p, doc.param(p).expr]));
    const wasDirty = doc.dirty;
    const from = Math.max(0, doc.firstFeatureUsing(params));
    const ev = mo.evaluator();
    app._recording = true;
    return {
      seconds: s.seconds,
      at: async (t) => {
        for (const [p, v] of Object.entries(valuesAt(s, Math.min(1, t / Math.max(1e-6, s.seconds)), ev))) doc.setParamExpr(p, formatValueExpr(v, doc.param(p).kind));
        await app.regenerate(from);
      },
      done: async () => {
        app._recording = false;
        for (const [p, e] of Object.entries(saved)) doc.setParamExpr(p, e);
        await app.regenerate(from);
        doc.dirty = wasDirty;
      },
    };
  }
  // the turntable: one whole turn about the up axis through what the view looks at
  const nav = vp.nav;
  const saved = { q: nav.quaternion().toArray(), target: nav.target.toArray(), dist: nav.dist, ortho: nav.orthoNow };
  const seconds = Number(o.seconds) || DEF.turntableSeconds;
  const q0 = new Quaternion().fromArray(saved.q);
  return {
    seconds,
    at: async (t) => {
      const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (2 * Math.PI * t) / seconds).multiply(q0);
      app.restoreView({ ...saved, q: q.toArray() });
    },
    done: async () => { app.restoreView(saved); },
  };
}

export async function publishVideo(app, o) {
  const vp = app.vp;
  const seconds = sourceSeconds(app, o);
  const plan = videoPlan({ size: o.size, fps: o.fps, seconds, format: o.format });
  if (plan.format === 'mp4' && !(await canEncodeMP4(plan))) throw new Error('This copy of AlmostCAD cannot make H.264 video on this PC: publish it as a GIF');
  const src = await frameSource(app, o);
  let bg = '#ffffff';
  if (o.background === 'screen') {
    const wrap = app.ui.canvasWrap;
    const css = getComputedStyle(wrap);
    const top = css.getPropertyValue('--canvas-top').trim(), bot = css.getPropertyValue('--canvas-bot').trim();
    bg = top && bot ? (top === bot ? top : [top, bot]) : top || bot || '#ffffff';
  }
  const gifFrames = [];
  const chunks = [];
  let avcC = null, encoder = null, failed = null;
  if (plan.format === 'mp4') {
    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        chunks.push({ data, key: chunk.type === 'key' });
        if (meta?.decoderConfig?.description && !avcC) avcC = new Uint8Array(meta.decoderConfig.description instanceof ArrayBuffer ? meta.decoderConfig.description : meta.decoderConfig.description.buffer.slice(meta.decoderConfig.description.byteOffset, meta.decoderConfig.description.byteOffset + meta.decoderConfig.description.byteLength));
      },
      error: (e) => { failed = e; },
    });
    encoder.configure({ codec: plan.codec, width: plan.w, height: plan.h, bitrate: plan.bitrate, framerate: plan.fps, avc: { format: 'avc' } });
  }
  let stopped = false;
  const delays = plan.format === 'gif' ? gifDelays(plan.frames, plan.seconds) : null;
  // 0.115.0 fix: the viewport sized for the video once, not twice a frame; an MP4's frame made from the picture's
  // canvas (no read of its pixels and no copy back)
  const shot = captureSession(vp, { width: plan.w, height: plan.h, background: bg, hide: ONLY_BODIES });
  try {
    for (let k = 0; k < plan.frames; k++) {
      if (o.cancelled?.()) { stopped = true; break; }
      if (failed) throw failed;
      const t = plan.format === 'gif' ? (k / (plan.frames - 1)) * plan.seconds : k / plan.fps;
      await src.at(Math.min(plan.seconds, t));
      if (plan.format === 'gif') gifFrames.push({ rgba: shot.frame('pixels').data, delay: delays[k] });
      else {
        const frame = new VideoFrame(shot.frame('canvas'), { timestamp: Math.round((k * 1e6) / plan.fps), duration: Math.round(1e6 / plan.fps) });
        encoder.encode(frame, { keyFrame: k % (plan.fps * 2) === 0 });
        frame.close();
        while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 5));
      }
      o.onProgress?.(k + 1, plan.frames);
      await new Promise((r) => setTimeout(r, 0));
    }
    if (encoder && !stopped) await encoder.flush();
    if (failed) throw failed;
  } finally {
    shot.end();
    try { if (encoder && encoder.state !== 'closed') encoder.close(); } catch { /* closed */ }
    await src.done();
  }
  if (stopped) return null;
  let bytes;
  if (plan.format === 'gif') bytes = encodeGIF({ width: plan.w, height: plan.h, frames: gifFrames, loop: 0 });
  else {
    if (!avcC) throw new Error('The video encoder gave no H.264 set-up');
    bytes = muxMP4({ width: plan.w, height: plan.h, fps: plan.fps, avcC, samples: chunks });
  }
  return { bytes, frames: plan.frames, width: plan.w, height: plan.h, format: plan.format, seconds: plan.format === 'gif' ? delays.reduce((a, b) => a + b, 0) / 100 : plan.seconds, fps: plan.fps, ...(plan.fpsAsked ? { fpsAsked: plan.fpsAsked } : {}) };
}
