// Render to file (RENDER > RENDER > Render): the scene path traced at a set size, to a set quality (samples) or for a set
// time, as a queued local render with progress and Cancel; the finished picture goes into the design's Render Gallery
// (PNG or JPG) to open, save or delete. Pure (no DOM): the choices, a job's plan checked in words, the progress words and
// the gallery's records.
//
//   doc.data.renders = [{ id, name, at (ISO time), w, h, format: 'png' | 'jpg', samples, seconds, denoised, asset, thumb }]
//     asset: the picture's key in doc.assets (base64 of the file's bytes, kept with the design); thumb: a small JPG data URL
import DEF from './data/render-defaults.json' with { type: 'json' };

export const RENDER_SIZES = DEF.renderSizes;
export const RENDER_QUALITIES = DEF.renderQualities;
export const RENDER_MAX_SIDE = DEF.renderMaxSide;
export const GALLERY_KEEP = DEF.galleryKeep;
const [SMIN, SMAX] = DEF.renderSampleRange;
const [MMIN, MMAX] = DEF.renderMinutesRange;

/**
 * A render job's plan from the dialog's or a tool's choices, every one checked (a refusal says what to fix).
 * o: {size: id, width, height (custom), stop: 'quality' | 'time', quality: id, samples (custom), minutes, format, denoise}
 * -> {w, h, samples, seconds (0 = no time limit), format, denoise}
 */
export function planJob(o = {}) {
  const sz = RENDER_SIZES.find((s) => s.id === (o.size || '1080p'));
  if (!sz) throw new Error(`Size: one of ${RENDER_SIZES.map((s) => s.id).join(', ')}`);
  let w = sz.w, h = sz.h;
  if (sz.id === 'custom') {
    w = Math.round(Number(o.width)); h = Math.round(Number(o.height));
    if (!(w >= 16 && h >= 16)) throw new Error('Width and Height: at least 16 pixels each');
  }
  if (w > RENDER_MAX_SIDE || h > RENDER_MAX_SIDE) throw new Error(`Width and Height: at most ${RENDER_MAX_SIDE} pixels a side (4K)`);
  const stop = o.stop === 'time' ? 'time' : 'quality';
  let samples = 0, seconds = 0;
  if (stop === 'quality') {
    if (o.quality === 'custom' || (o.quality === undefined && o.samples !== undefined)) {
      samples = Math.round(Number(o.samples));
      if (!(samples >= SMIN && samples <= SMAX)) throw new Error(`Samples: a whole number, ${SMIN} to ${SMAX}`);
    } else {
      const q = RENDER_QUALITIES.find((x) => x.id === (o.quality || 'good'));
      if (!q) throw new Error(`Quality: one of ${RENDER_QUALITIES.map((x) => x.id).join(', ')} or custom`);
      samples = q.samples;
    }
  } else {
    const m = Number(o.minutes);
    if (!(m >= MMIN && m <= MMAX)) throw new Error(`Time limit: ${MMIN} to ${MMAX} minutes`);
    seconds = Math.round(m * 60);
    samples = SMAX;
  }
  const format = o.format === 'jpg' ? 'jpg' : 'png';
  return { w, h, samples, seconds, format, denoise: o.denoise !== false };
}

/** "Rendering 37 of 256 samples · 0:14", "Rendering · 1:12 of 5:00", "Waiting (2nd in the queue)", "Done …". */
export function jobText(j) {
  const t = clock(j.elapsed || 0);
  switch (j.state) {
    case 'queued': return j.place > 1 ? `Waiting (${ordinal(j.place)} in the queue)` : 'Waiting';
    case 'starting': return 'Getting the scene ready…';
    case 'rendering': return j.seconds ? `Rendering ${j.samples} samples · ${t} of ${clock(j.seconds)}` : `Rendering ${Math.min(j.samples, j.max)} of ${j.max} samples · ${t}`;
    case 'denoising': return `Denoising · ${t}`;
    case 'done': return `Done: ${j.samples} samples · ${t}${j.denoised ? ' · denoised' : ''}`;
    case 'cancelled': return 'Cancelled';
    case 'failed': return j.problem || 'The render failed';
    default: return '';
  }
}
/** How far a job is (0..1) for its bar. */
export function jobFraction(j) {
  if (j.state === 'done') return 1;
  if (j.state !== 'rendering' && j.state !== 'denoising') return 0;
  if (j.seconds) return Math.min(1, (j.elapsed || 0) / j.seconds);
  return Math.min(1, (j.samples || 0) / Math.max(1, j.max));
}
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const ordinal = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

const ID = /^[A-Za-z0-9_-]{1,40}$/;
/** The gallery's records, cleaned (the newest last); a record whose picture the design does not carry is dropped. */
export function cleanRenders(list, hasAsset = () => true) {
  const out = [];
  for (const r of Array.isArray(list) ? list : []) {
    if (!r || typeof r !== 'object' || !ID.test(r.id || '') || typeof r.asset !== 'string' || !hasAsset(r.asset)) continue;
    out.push({
      id: r.id,
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 80) : 'Render',
      at: typeof r.at === 'string' ? r.at : '',
      w: Math.round(Number(r.w)) || 0, h: Math.round(Number(r.h)) || 0,
      format: r.format === 'jpg' ? 'jpg' : 'png',
      samples: Math.round(Number(r.samples)) || 0, seconds: Math.round(Number(r.seconds)) || 0, denoised: !!r.denoised,
      asset: r.asset,
      thumb: typeof r.thumb === 'string' && r.thumb.startsWith('data:image/') ? r.thumb : '',
    });
  }
  return out;
}

/** The next render's name: "Render1", "Render2" ... */
export function nextRenderName(list) {
  const used = new Set((list || []).map((r) => r.name));
  for (let i = 1; ; i++) if (!used.has(`Render${i}`)) return `Render${i}`;
}

/** A gallery row's words under its picture: "1920 x 1080 · 256 samples". */
export const renderCaption = (r) => `${r.w} x ${r.h} · ${r.samples} samples`;

/** Bytes as base64 (the design keeps pictures as text) and back. */
export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
