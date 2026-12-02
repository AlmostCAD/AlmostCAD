// The open designs (0.112.0): AlmostCAD keeps several designs open at once, a tab each in its bar, with each design's
// open drawings as tabs right after it ("<design> - <drawing>"). The rules of that list, pure (Node-tested in
// test/doctabs.test.mjs); the app (src/app/documents.js) keeps the list and does the switching.
//   - a file already open is brought up, never opened twice (paths compared the way Windows does: case and slashes)
//   - a lone untouched Untitled (never edited, never saved) gives way to the next design opened or made
//   - closing a tab shows the one after it (else the one before); closing the last leaves one fresh Untitled
//   - next / previous go round the list

/** A path as compared: forward slashes, no trailing slash, lower case (Windows file names ignore case). */
export function samePath(a, b) {
  const norm = (p) => String(p || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return !!a && !!b && norm(a) === norm(b);
}

/** A design never edited and never saved (a fresh Untitled): the next design opened takes its place. */
export function isUntouched(d) {
  return !!d && !d.path && !d.dirty && !d.edited;
}

/** The open design saved as `path`, or null. */
export function findOpen(docs, path) {
  if (!path) return null;
  return (docs || []).find((d) => samePath(d.path, path)) || null;
}

/**
 * Where a design opened or made goes: -> { docs, replaced } — a new list with it added at the end, or in the place of a
 * lone untouched Untitled (`replaced` = that one, else null).
 */
export function placeDoc(docs, doc) {
  const list = [...(docs || [])];
  if (list.length === 1 && list[0] !== doc && isUntouched(list[0])) return { docs: [doc], replaced: list[0] };
  if (!list.includes(doc)) list.push(doc);
  return { docs: list, replaced: null };
}

/**
 * A design closed: -> { docs, show } — the list without it, and the design to show next when it was the one shown (the
 * one after it, else the one before; null when none is left: the app makes a fresh Untitled). `show` is the active one
 * unchanged when another tab was closed.
 */
export function closeDoc(docs, doc, active) {
  const list = docs || [];
  const i = list.indexOf(doc);
  if (i < 0) return { docs: [...list], show: active ?? null };
  const rest = list.filter((d) => d !== doc);
  if (doc !== active) return { docs: rest, show: active ?? null };
  return { docs: rest, show: rest[i] || rest[i - 1] || null };
}

/** The design `dir` (+1 next, -1 previous) tabs from `active`, going round; null with fewer than two open. */
export function stepDoc(docs, active, dir) {
  const list = docs || [];
  if (list.length < 2) return null;
  const i = Math.max(0, list.indexOf(active));
  return list[(i + (dir < 0 ? -1 : 1) + list.length) % list.length];
}

/** The tab `dir` (+1 next, -1 previous) along the row from the one shown, going round; null with fewer than two tabs. */
export function stepTab(tabs, dir) {
  const list = tabs || [];
  if (list.length < 2) return null;
  const i = Math.max(0, list.findIndex((t) => t.active));
  return list[(i + (dir < 0 ? -1 : 1) + list.length) % list.length];
}

/** The names of the designs with unsaved changes, in tab order ('Untitled' for a design with no name). */
export function dirtyNames(docs) {
  return (docs || []).filter((d) => d.dirty).map((d) => String(d.name || '').trim() || 'Untitled');
}

/** A drawing tab's words: "<design> - <drawing>". */
export function drawingTabName(model, drawing) {
  return `${String(model || '').trim() || 'Untitled'} - ${String(drawing || '').trim() || 'Drawing'}`;
}

/**
 * The tab row, in order: per design a model tab, then that design's open drawings. Each tab is
 * { kind: 'model' | 'drawing', doc, drawingId?, name, label, dirty, active, tip } — `label` with the dirty mark (*),
 * `active` = the tab whose content is on screen (a drawing tab carries its design's mark too) (a drawing tab while DRAWING shows that drawing of the design shown).
 * `shown` = { doc, workspace, drawingId } (what is on screen); `drawingsOf(doc)` = that design's drawings.
 * The drawing shown counts as open even before it is marked open.
 */
export function docTabs(docs, shown, drawingsOf = (d) => d.data?.drawings || []) {
  const out = [];
  for (const doc of docs || []) {
    const name = String(doc.name || '').trim() || 'Untitled';
    const here = doc === shown?.doc;
    const onDrawing = here && shown?.workspace === 'drawing';
    out.push({ kind: 'model', doc, name, label: `${name}${doc.dirty ? '*' : ''}`, dirty: !!doc.dirty, active: here && !onDrawing, tip: doc.path || '' });
    for (const d of drawingsOf(doc) || []) {
      if (!d) continue;
      const showing = onDrawing && d.id === shown.drawingId;
      if (!d.open && !(here && d.id === shown?.drawingId && shown?.workspace === 'drawing')) continue;
      const dn = drawingTabName(name, d.name);
      out.push({ kind: 'drawing', doc, drawingId: d.id, name: dn, label: `${dn}${doc.dirty ? '*' : ''}`, dirty: !!doc.dirty, active: showing, tip: doc.path || '' });
    }
  }
  return out;
}
