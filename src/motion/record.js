// Record Animation (round 9, after SolidCraft's GIF export): a motion study played through frame by frame, each frame
// drawn the way the model is turned now, and saved as an animated GIF that loops. Like Crash Check, the design moves
// on screen while it records and is put back exactly where it was after (no undo step, not marked changed).
//
//   recordStudy(app, study, {width, fps, background, hold, onProgress, cancelled}) -> {bytes, frames, width, height}
//     width       pixels across (the height keeps the canvas's proportions)
//     fps         frames per second (the GIF plays in the study's seconds)
//     background  'white' or 'screen' (the canvas's own colours)
//     hold        seconds the last frame stays before it loops
import { normalizeStudy, studyParams, valuesAt } from './study.js';
import { formatValueExpr } from './values.js';
import { captureSession, ONLY_BODIES } from '../view/capture.js';
import { encodeGIF } from '../core/gif.js';

export const MAX_FRAMES = 400;

/** How many frames and their size for a study: {frames, width, height, delay (1/100 s)}. */
export function recordPlan(seconds, fps, width, aspect) {
  const frames = Math.min(MAX_FRAMES, Math.max(2, Math.round(seconds * fps) + 1));
  const w = Math.max(16, Math.round(width / 2) * 2);
  const h = Math.max(16, Math.round((w / Math.max(0.2, aspect)) / 2) * 2);
  return { frames, width: w, height: h, delay: Math.max(2, Math.round((100 * seconds) / Math.max(1, frames - 1))) };
}

export async function recordStudy(app, study, { width = 640, fps = 15, background = 'white', hold = 1, onProgress, cancelled } = {}) {
  const doc = app.doc;
  const s = normalizeStudy(study);
  const params = studyParams(s).filter((p) => doc.param(p));
  if (!params.length) throw new Error('The study moves nothing');
  const vp = app.vp;
  const plan = recordPlan(s.seconds, fps, width, vp.width / vp.height);
  const saved = Object.fromEntries(params.map((p) => [p, doc.param(p).expr]));
  const wasDirty = doc.dirty;
  const from = Math.max(0, doc.firstFeatureUsing(params));
  const ev = app.motion.evaluator();
  let bg = '#ffffff';
  if (background === 'screen') {
    const css = getComputedStyle(document.documentElement);
    const top = css.getPropertyValue('--canvas-top').trim(), bot = css.getPropertyValue('--canvas-bot').trim();
    bg = top && bot ? [top, bot] : top || bot || '#ffffff';
  }
  const frames = [];
  let stopped = false;
  app._recording = true;
  // 0.115.0 fix: the viewport sized for the GIF once (it was sized and put back twice a frame)
  const shot = captureSession(vp, { width: plan.width, height: plan.height, background: bg, hide: ONLY_BODIES });
  try {
    for (let k = 0; k < plan.frames; k++) {
      if (cancelled?.()) { stopped = true; break; }
      const t = k / (plan.frames - 1);
      for (const [p, v] of Object.entries(valuesAt(s, t, ev))) doc.setParamExpr(p, formatValueExpr(v, doc.param(p).kind));
      await app.regenerate(from);
      frames.push({ rgba: shot.frame('pixels').data, delay: plan.delay });
      onProgress?.(k + 1, plan.frames);
      // let the page breathe (the progress shows, Cancel can be pressed)
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    shot.end();
    app._recording = false;
    for (const [p, e] of Object.entries(saved)) doc.setParamExpr(p, e);
    await app.regenerate(from);
    doc.dirty = wasDirty;
  }
  if (stopped || frames.length < 2) return null;
  if (hold > 0) frames[frames.length - 1].delay += Math.round(hold * 100);
  const bytes = encodeGIF({ width: plan.width, height: plan.height, frames, loop: 0 });
  return { bytes, frames: frames.length, width: plan.width, height: plan.height };
}
