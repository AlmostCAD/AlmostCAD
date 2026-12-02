// (0.113.0 c115d) What the drawing workspace hands the sheet for the shop symbols: the holes each model view shows (Hole &
// Thread notes, Hole Tables) and the fields' mass, worked out in the background and drawn once it is known.
import { designHoles, viewHoles } from './holes.js';
import { threadNotes } from '../view/threadlook.js';
import { massOf, hasFields } from './fields.js';
import { drawingBodyIds } from './partslist.js';

/** Map(view id -> its holes) for a sheet with a hole note or a hole table, else null. */
export function shopHoles(app, sh, viewData) {
  if (!sh?.dims?.some((d) => d.kind === 'holenote') && !sh?.tables?.some((t) => t.kind === 'holes')) return null;
  const all = designHoles(app, threadNotes(app.doc));
  const m = new Map();
  for (const v of sh.views) { const d = viewData?.get(v.id); if (d?.frame) m.set(v.id, viewHoles(all, d)); }
  return m;
}

const cache = new WeakMap();
/**
 * Pounds a sheet's bodies weigh when its notes ask for {MASS}: the last value worked out for the design as it stands, or
 * null while it is being worked out (the sheet draws again when it is known).
 */
export function sheetMass(w, dw, sh) {
  if (!sh?.notes?.some((n) => hasFields(n.text) && n.text.includes('{MASS}'))) return null;
  const ids = [...drawingBodyIds(w.app, dw, sh)];
  const key = `${w.app.doc.marker}|${w.engine?.version}|${ids.join(',')}`;
  let c = cache.get(w);
  if (!c) { c = new Map(); cache.set(w, c); }
  if (c.has(key)) return c.get(key);
  c.set(key, null);
  massOf(w.app, ids).then((lb) => { c.set(key, lb); if (w.drawing && w.sheet === sh) w.render(); }).catch(() => {});
  return null;
}
