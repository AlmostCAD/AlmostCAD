// RECORD ANIMATION (round 9): a motion study saved as an animated GIF that loops — the study, its size, frames per
// second, the background and a pause at the end; then the frames are drawn (a progress window with Cancel) and the
// file is saved where you pick. The recording itself is src/motion/record.js.
import { h, modal, toast } from './dom.js';
import { host } from '../io/host.js';
import { recordStudy, recordPlan } from '../motion/record.js';

const WIDTHS = [480, 640, 800, 1024, 1280];
const RATES = [10, 15, 20, 25, 30];

/** Open the dialog for a study (its id or name; the study in use when none is given). */
export function openRecordAnimation(app, key = null) {
  const mo = app.motion;
  const list = mo?.list() || [];
  const first = key ? mo.get(key) : mo?.studyInUse();
  if (!first) { toast(key ? `There is no motion study "${key}"` : 'No motion study yet — make one with Motion Study on the SOLID tab.', 'info'); return null; }
  const p = (app.prefs.recordAnimation ||= {});
  const sel = (label, opts, value) => {
    const s = h('select', { class: 'inp', 'aria-label': label }, ...opts.map(([v, t]) => h('option', { value: String(v) }, t)));
    s.value = String(value);
    return s;
  };
  const fStudy = sel('Study', list.map((m) => [m.id, m.name]), first.id);
  const fWidth = sel('Width', WIDTHS.map((w) => [w, `${w} pixels`]), WIDTHS.includes(p.width) ? p.width : 640);
  const fFps = sel('Frame Rate', RATES.map((r) => [r, `${r} frames a second`]), RATES.includes(p.fps) ? p.fps : 15);
  const fBg = sel('Background', [['white', 'White'], ['screen', 'As on screen']], p.background === 'screen' ? 'screen' : 'white');
  const fHold = h('input', { type: 'checkbox', 'aria-label': 'Pause at the end' });
  fHold.checked = p.hold !== false;
  const hint = h('div', { class: 'sl-hint' });
  const drow = (label, inp) => h('div', { class: 'drow' }, h('label', null, label), inp);
  const refresh = () => {
    const s = mo.get(fStudy.value);
    if (!s) return;
    const plan = recordPlan(s.seconds, Number(fFps.value), Number(fWidth.value), app.vp.width / app.vp.height);
    hint.textContent = `${plan.frames} frames of ${plan.width} × ${plan.height}, ${Math.round(s.seconds * 100) / 100} s, looping. The model is drawn the way it is turned now; it moves on screen while it records and goes back where it was.`;
  };
  for (const f of [fStudy, fWidth, fFps]) f.addEventListener('change', refresh);
  refresh();
  const body = h('div', { class: 'ms-dlg' }, drow('Study', fStudy), drow('Width', fWidth), drow('Frame Rate', fFps), drow('Background', fBg),
    drow('Pause at the end', h('label', { class: 'chk' }, fHold, ' 1 second')), hint);
  const go = () => {
    const s = mo.get(fStudy.value);
    const problems = s ? mo.problems(s) : [{ text: 'Pick a study' }];
    if (problems.length) { toast(`${s?.name || 'Study'}: ${problems[0].text}`, 'error'); return false; }
    const why = app.sliders?.blocked();
    if (why) { toast(why.replace('to use the sliders', 'to record'), 'warn'); return false; }
    Object.assign(p, { width: Number(fWidth.value), fps: Number(fFps.value), background: fBg.value, hold: fHold.checked });
    app.savePrefs?.();
    record(app, s, { width: p.width, fps: p.fps, background: p.background, hold: p.hold ? 1 : 0 });
    return undefined;
  };
  const m = modal({ title: 'RECORD ANIMATION', key: 'modal:RECORD ANIMATION', width: 460, body, buttons: [{ label: 'Record', primary: true, action: go }, { label: 'Cancel' }] });
  return { ...m, fields: { study: fStudy, width: fWidth, fps: fFps, background: fBg, hold: fHold }, go };
}

/** Record a study and save it (a progress window with Cancel while it draws). Resolves to the path saved, or null. */
export async function record(app, study, opts) {
  const mo = app.motion;
  mo.pause();
  app.live?.stopGlide();
  await app.live?.idle();
  let cancel = false;
  const line = h('div', null, `Recording ${study.name}…`);
  const fill = h('div', { class: 'rg-fill' }); // 0.115.0 fix: a bar as well as the words
  const prog = modal({ title: 'RECORDING', body: h('div', { class: 'ms-dlg' }, line, h('div', { class: 'rg-bar' }, fill)), width: 360, buttons: [{ label: 'Cancel', action: () => { cancel = true; return false; } }] });
  let res = null;
  try {
    res = await recordStudy(app, study, { ...opts, cancelled: () => cancel, onProgress: (d, n) => { line.textContent = `Recording ${study.name}… frame ${d} of ${n}`; fill.style.width = `${Math.round((100 * d) / Math.max(1, n))}%`; } });
  } catch (e) {
    toast(`Recording failed: ${e.message || e}`, 'error');
  } finally {
    prog.close();
  }
  if (!res) { if (cancel) toast('Recording stopped', 'info', 2000); return null; }
  try {
    const path = await host.exportFile({ defaultName: `${app.doc.name} ${study.name}.gif`, data: res.bytes, filters: [{ name: 'Animated GIF', extensions: ['gif'] }] });
    if (path) toast(`Animation saved: ${path} (${res.frames} frames, ${Math.round(res.bytes.length / 1024)} KB)`, 'ok', 4000);
    return path || null;
  } catch (e) { toast(`Could not save: ${e.message || e}`, 'error'); return null; }
}
