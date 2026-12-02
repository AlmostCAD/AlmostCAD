// Help's "Show me" in the new programs' host pages: ringOver() rings a place of the program (found with showme-core.js) with the
// suite's own ring and callout (the JD PDF kit's showme.js) over the program's iframe.
import { pointAt, clearPoint } from '@jdpdf/ui/showme.js';
import { pageBox } from './showme-core.js';

export * from './showme-core.js';

let marker = null;
/** Rings the program's `rect` over `frame` with the suite's ring and callout; it goes on a click or a key in the program too. -> { ok } | { ok: false, reason } */
export function ringOver(frame, rect, scale, words, ms = 8000) {
  if (marker) { marker.remove(); marker = null; }
  const doc = frame.ownerDocument;
  const b = pageBox(frame.getBoundingClientRect(), rect, scale);
  const el = doc.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, { position: 'fixed', left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px`, pointerEvents: 'none', zIndex: '2147483645' });
  doc.body.append(el);
  marker = el;
  const r = pointAt(el, { ...words, ms });
  const done = () => { clearPoint(); if (marker === el) { el.remove(); marker = null; } cleanup(); };
  const w = frame.contentWindow;
  const onKey = (e) => { if (e.key === 'Escape') done(); };
  const cleanup = () => { try { w.removeEventListener('pointerdown', done, true); w.removeEventListener('keydown', onKey, true); } catch { /* the window went */ } };
  try { w.addEventListener('pointerdown', done, true); w.addEventListener('keydown', onKey, true); } catch { /* the window is going */ }
  setTimeout(() => { if (marker === el) { el.remove(); marker = null; } cleanup(); }, ms + 300);
  return r;
}
