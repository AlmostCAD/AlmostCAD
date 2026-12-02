// RENDER (RENDER > RENDER > Render): the picture's size (up to 4K), when it stops (a quality: its samples, or a time
// limit), PNG or JPG, the denoiser; Render queues it (src/render/finalRender.js) and shows the Render Gallery, where it
// fills in with its progress and Cancel. Settings remembered in prefs.renderFile.
import { h, modal, toast } from './dom.js';
import { RENDER_SIZES, RENDER_QUALITIES, RENDER_MAX_SIDE, planJob } from '../render/renderJobs.js';

const drow = (label, inp) => h('div', { class: 'drow' }, h('label', { title: label }, label), inp);
function sel(label, opts, value) {
  const s = h('select', { class: 'inp', 'aria-label': label }, ...opts.map(([v, t]) => h('option', { value: String(v) }, t)));
  s.value = String(value);
  return s;
}
const num = (label, value) => h('input', { class: 'inp', type: 'number', 'aria-label': label, value: String(value) });

export function openRenderDialog(app) {
  if (!app.renderWs?.active) { toast('Render works in the RENDER workspace', 'info'); return null; }
  const p = (app.prefs.renderFile ||= {});
  const fSize = sel('Size', RENDER_SIZES.map((s) => [s.id, s.label]), RENDER_SIZES.some((s) => s.id === p.size) ? p.size : '1080p');
  const fW = num('Width', p.width || 1600), fH = num('Height', p.height || 900);
  const fStop = sel('Stop When', [['quality', 'It reaches its quality'], ['time', 'Its time is up']], p.stop === 'time' ? 'time' : 'quality');
  const fQ = sel('Quality', [...RENDER_QUALITIES.map((q) => [q.id, q.label]), ['custom', 'Custom']], p.quality || 'good');
  const fSamples = num('Samples', p.samples || 512);
  const fMin = num('Time Limit (minutes)', p.minutes || 5);
  const fFormat = sel('Format', [['png', 'PNG'], ['jpg', 'JPG']], p.format === 'jpg' ? 'jpg' : 'png');
  const fDen = h('input', { type: 'checkbox', 'aria-label': 'Denoise' });
  fDen.checked = p.denoise !== false;
  const hint = h('div', { class: 'sl-hint' });
  const rows = {
    w: drow('Width (px)', fW), h: drow('Height (px)', fH), q: drow('Quality', fQ), samples: drow('Samples', fSamples), min: drow('Time Limit (minutes)', fMin),
  };
  const opts = () => ({
    size: fSize.value, width: Number(fW.value), height: Number(fH.value), stop: fStop.value, quality: fQ.value,
    samples: Number(fSamples.value), minutes: Number(fMin.value), format: fFormat.value, denoise: fDen.checked,
  });
  const refresh = () => {
    const custom = fSize.value === 'custom', time = fStop.value === 'time';
    rows.w.style.display = rows.h.style.display = custom ? '' : 'none';
    rows.q.style.display = time ? 'none' : '';
    rows.samples.style.display = !time && fQ.value === 'custom' ? '' : 'none';
    rows.min.style.display = time ? '' : 'none';
    try {
      const plan = planJob(opts());
      hint.classList.remove('err');
      hint.textContent = `${plan.w} x ${plan.h} pixels, ${plan.seconds ? `as many samples as fit in ${Math.round(plan.seconds / 6) / 10} minutes` : `${plan.samples} samples`}${plan.denoise ? ', then denoised' : ''}. The picture is the scene as it is now, through the RENDER camera; it goes into the Render Gallery, where you can open, save and delete it. Renders wait their turn and run on the graphics card while you work.`;
    } catch (e) {
      hint.classList.add('err');
      hint.textContent = e.message;
    }
  };
  for (const f of [fSize, fW, fH, fStop, fQ, fSamples, fMin, fFormat, fDen]) { f.addEventListener('change', refresh); f.addEventListener('input', refresh); }
  refresh();
  const body = h('div', { class: 'ms-dlg' },
    drow('Size', fSize), rows.w, rows.h, drow('Stop When', fStop), rows.q, rows.samples, rows.min, drow('Format', fFormat),
    drow('Denoise', h('label', { class: 'chk' }, fDen, ' When it stops')), hint);
  const go = async () => {
    let plan;
    try { plan = planJob(opts()); } catch (e) { toast(e.message, 'error'); return false; }
    Object.assign(p, opts());
    app.savePrefs?.();
    try {
      const job = await app.renderQueue.add(plan);
      app.renderGallery?.setOpen(true);
      toast(`${job.name} is queued: it fills in in the Render Gallery`, 'info', 3000);
    } catch (e) { toast(`Render could not start: ${e.message || e}`, 'error'); return false; }
    return undefined;
  };
  const m = modal({ title: 'RENDER', key: 'modal:RENDER', width: 460, body, buttons: [{ label: 'Render', primary: true, action: go }, { label: 'Cancel' }] });
  return { ...m, fields: { size: fSize, width: fW, height: fH, stop: fStop, quality: fQ, samples: fSamples, minutes: fMin, format: fFormat, denoise: fDen }, go, max: RENDER_MAX_SIDE };
}
