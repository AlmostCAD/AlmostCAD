// PUBLISH VIDEO (ANIMATION > PUBLISH, RENDER > RENDER, DESIGN > SOLID > MOTION's menu): a storyboard, a motion study or a
// turntable saved as an MP4 (H.264) at 720p, 1080p or 4K and a frame rate, or as an animated GIF that loops; then the
// frames are drawn (a progress window with Cancel) and the file is saved where you pick. The drawing itself is
// src/anim/video.js. Settings remembered in prefs.publishVideo. Record Animation… (the motion study's GIF) stays as it was.
import { h, modal, toast } from './dom.js';
import { host } from '../io/host.js';
import { VIDEO_SIZES, VIDEO_RATES, videoPlan, sourceSeconds, publishVideo, canEncodeMP4 } from '../anim/video.js';
import DEF from '../render/data/render-defaults.json' with { type: 'json' };

const drow = (label, inp) => h('div', { class: 'drow' }, h('label', { title: label }, label), inp);
function sel(label, opts, value) {
  const s = h('select', { class: 'inp', 'aria-label': label }, ...opts.map(([v, t]) => h('option', { value: String(v) }, t)));
  if (opts.some(([v]) => String(v) === String(value))) s.value = String(value);
  return s;
}

/** Open the dialog: source 'storyboard' | 'study' | 'turntable' (default: the workspace's own). */
export function openPublishVideo(app, { source = null } = {}) {
  const p = (app.prefs.publishVideo ||= {});
  const boards = app.animWs?.data().storyboards || [];
  const studies = app.motion?.list() || [];
  const sources = [
    ...boards.map((s) => [`storyboard:${s.id}`, `Storyboard: ${s.name}`]),
    ...studies.map((s) => [`study:${s.id}`, `Motion Study: ${s.name}`]),
    ['turntable', 'Turntable (one turn about the view)'],
  ];
  const first = source === 'turntable' ? 'turntable'
    : source === 'study' && studies.length ? `study:${(app.motion.studyInUse() || studies[0]).id}`
      : app.workspace === 'animation' && boards.length ? `storyboard:${app.animWs.current()?.id || boards[0].id}`
        : app.workspace === 'render' ? 'turntable' : sources[0][0];
  const fSource = sel('Source', sources, first);
  const fSec = h('input', { class: 'inp', type: 'number', min: '1', max: '600', 'aria-label': 'Turntable Seconds', value: String(p.turnSeconds || DEF.turntableSeconds) });
  const fSize = sel('Size', VIDEO_SIZES.map((s) => [s.id, s.label]), p.size || '1080p');
  const fFps = sel('Frame Rate', VIDEO_RATES.map((r) => [r, `${r} frames a second`]), p.fps || 30);
  const fFormat = sel('Format', [['mp4', 'MP4 video (H.264)'], ['gif', 'Animated GIF (loops)']], p.format === 'gif' ? 'gif' : 'mp4');
  const fBg = sel('Background', [['screen', 'As on screen'], ['white', 'White']], p.background === 'white' ? 'white' : 'screen');
  const secRow = drow('Turntable Seconds', fSec);
  const hint = h('div', { class: 'sl-hint' });
  const opts = () => {
    const [kind, id] = fSource.value.split(/:(.*)/s);
    return {
      source: kind === 'turntable' ? 'turntable' : kind, storyboard: kind === 'storyboard' ? id : null, study: kind === 'study' ? id : null,
      seconds: Number(fSec.value), size: fSize.value, fps: Number(fFps.value), format: fFormat.value, background: fBg.value,
    };
  };
  const refresh = async () => {
    const o = opts();
    secRow.style.display = o.source === 'turntable' ? '' : 'none';
    try {
      const plan = videoPlan({ ...o, seconds: sourceSeconds(app, o) });
      hint.classList.remove('err');
      hint.textContent = `${plan.frames} frames of ${plan.w} × ${plan.h}, ${Math.round(plan.seconds * 10) / 10} s${plan.format === 'gif' ? `, looping (a GIF is at most 1280 wide${plan.fpsAsked ? `; ${plan.fps} frames a second, the most a GIF plays` : ''})` : ''}. The model is drawn the way the view shows it; it moves on screen while it records and goes back where it was.`;
      if (plan.format === 'mp4' && !(await canEncodeMP4(plan))) { hint.classList.add('err'); hint.textContent = 'This copy cannot make H.264 video on this PC: choose Animated GIF.'; }
    } catch (e) { hint.classList.add('err'); hint.textContent = e.message; }
  };
  for (const f of [fSource, fSec, fSize, fFps, fFormat]) { f.addEventListener('change', refresh); f.addEventListener('input', refresh); }
  refresh();
  const body = h('div', { class: 'ms-dlg' }, drow('Source', fSource), secRow, drow('Size', fSize), drow('Frame Rate', fFps), drow('Format', fFormat), drow('Background', fBg), hint);
  const go = () => {
    const o = opts();
    try { videoPlan({ ...o, seconds: sourceSeconds(app, o) }); } catch (e) { toast(e.message, 'error'); return false; }
    Object.assign(p, { size: o.size, fps: o.fps, format: o.format, background: o.background, turnSeconds: o.seconds });
    app.savePrefs?.();
    publish(app, o);
    return undefined;
  };
  const m = modal({ title: 'PUBLISH VIDEO', key: 'modal:PUBLISH VIDEO', width: 470, body, buttons: [{ label: 'Publish', primary: true, action: go }, { label: 'Cancel' }] });
  return { ...m, fields: { source: fSource, seconds: fSec, size: fSize, fps: fFps, format: fFormat, background: fBg }, go };
}

/** Draw and save it (a progress window with Cancel). Resolves to the path saved, or null. */
export async function publish(app, o) {
  let cancel = false;
  const line = h('div', null, 'Drawing the video…');
  // 0.115.0 fix: a bar as well as the words (the render queue's bar)
  const fill = h('div', { class: 'rg-fill' });
  const prog = modal({ title: 'PUBLISHING VIDEO', body: h('div', { class: 'ms-dlg' }, line, h('div', { class: 'rg-bar' }, fill)), width: 360, buttons: [{ label: 'Cancel', action: () => { cancel = true; return false; } }] });
  let res = null;
  try {
    res = await publishVideo(app, { ...o, cancelled: () => cancel, onProgress: (d, n) => { line.textContent = `Drawing the video… frame ${d} of ${n}`; fill.style.width = `${Math.round((100 * d) / Math.max(1, n))}%`; } });
  } catch (e) {
    toast(`Export failed: ${e.message || e}`, 'error', 6000);
  } finally {
    prog.close();
  }
  if (!res) { if (cancel) toast('Video stopped', 'info', 2000); return null; }
  const what = o.source === 'storyboard' ? (app.animWs.find(o.storyboard)?.name || 'Storyboard') : o.source === 'study' ? (app.motion.get(o.study)?.name || 'Motion Study') : 'Turntable';
  const ext = res.format === 'gif' ? 'gif' : 'mp4';
  try {
    const path = await host.exportFile({ defaultName: `${app.doc.name} ${what}.${ext}`, data: res.bytes, filters: [ext === 'gif' ? { name: 'Animated GIF', extensions: ['gif'] } : { name: 'MP4 video', extensions: ['mp4'] }] });
    if (path) toast(`Video saved: ${path} (${res.frames} frames, ${Math.round(res.bytes.length / 1024)} KB${res.fpsAsked ? `; made at ${res.fps} frames a second, the most a GIF plays` : ''})`, 'ok', res.fpsAsked ? 6000 : 4000);
    return path || null;
  } catch (e) { toast(`Export failed: ${e.message || e}`, 'error'); return null; }
}
