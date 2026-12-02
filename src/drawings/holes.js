// (0.113.0 c115d) The holes a drawing view shows, for the Hole & Thread note and the Hole Table: every hole the Hole
// feature made (its place, size, depth, counterbore / countersink and tapped thread, handed back by the kernel step as
// `result.holes`) and every inside thread the Thread feature put in a hole (its `result.cosmetic`, with the `note` the
// thread carries); since 0.115.0 also the round holes an Extrude cut makes (a whole circle profile: kernel
// features/roundcuts.js). Seen in a view: where its axis lands, whether it is seen end on (a circle) or from the side.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const fin = (...v) => v.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * Every hole of the design as it stands: [{ key, feature, p, d, dia, through, depth, kind, cb..., cs..., thread }]. `notes`:
 * the design's thread notes (src/view/threadlook.js threadNotes: what the Thread and the tapped Hole keep in `note`), so a
 * hole's thread says what its feature says.
 */
export function designHoles(app, notes = null) {
  const out = [];
  const noteOf = new Map((notes || []).map((n) => [n.feature, n.note]));
  const doc = app?.doc;
  const status = app?.regen?.status;
  if (!doc || !status) return out;
  const threads = [];
  for (const f of doc.activeFeatures?.() || doc.features || []) {
    if (f.suppressed) continue;
    const r = status.get(f.id)?.result;
    if (!r) continue;
    for (const h of Array.isArray(r.holes) ? r.holes : []) {
      if (!Array.isArray(h.p) || !Array.isArray(h.d)) continue;
      const hole = { ...h, key: `${f.id}:${h.k}`, feature: f.id, featureName: f.name || '' };
      if (hole.thread && noteOf.has(f.id)) hole.thread = { ...hole.thread, note: noteOf.get(f.id) };
      out.push(hole);
    }
    if (f.type === 'thread') for (const c of Array.isArray(r.cosmetic) ? r.cosmetic : []) if (c.internal && Array.isArray(c.ap)) threads.push({ ...c, feature: f.id });
  }
  // a Thread feature in a hole: the hole gets the thread; a thread in a hole no Hole feature made is a hole of its own
  for (const t of threads) {
    const ax = t.ax;
    const own = out.find((h) => {
      if (Math.abs(Math.abs(dot(h.d, ax)) - 1) > 1e-6) return false;
      const w = [0, 1, 2].map((i) => t.ap[i] - h.p[i]);
      const along = dot(w, h.d);
      const off = Math.hypot(w[0] - h.d[0] * along, w[1] - h.d[1] * along, w[2] - h.d[2] * along);
      return off < 1e-4 && Math.abs(h.dia / 2 - t.r) < Math.max(0.02, 0.15 * t.r);
    });
    const thread = { note: noteOf.get(t.feature) || t.note || '', length: Math.max(0, (t.to || 0) - (t.from || 0)), full: false };
    if (own) { if (!own.thread?.note) own.thread = thread; continue; }
    const p = [0, 1, 2].map((i) => t.ap[i] + ax[i] * (t.from || 0));
    out.push({ key: `${t.feature}:t${out.length}`, feature: t.feature, p, d: ax.slice(), dia: 2 * t.r, through: false, depth: 0, kind: 'simple', thread, threadOnly: true });
  }
  return out;
}

/**
 * The holes a model view shows: designHoles projected through its frame, end-on ones checked against the circles it
 * drew (a hole in a body the view leaves out is not there). Each: { ...hole, c: [u, v] (view inches), endOn, a, b (its
 * axis seen from the side), r }.
 */
export function viewHoles(holes, data) {
  const fr = data?.frame;
  if (!fr || !Array.isArray(holes)) return [];
  const circles = [...(data.circles || [])];
  for (const b of data.bodies || []) {
    const C = b.snaps?.circles || [];
    for (let k = 0; k + 5 < C.length; k += 6) circles.push({ c: [C[k], C[k + 1]], r: C[k + 2] });
  }
  const box = Array.isArray(data.bbox) ? data.bbox : null;
  const boxes = (data.bodies || []).map((b) => b.bbox).filter((b) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite));
  const out = [];
  for (const h of holes) {
    const c = [dot(h.p, fr.x), dot(h.p, fr.y)];
    const endOn = Math.abs(dot(h.d, fr.d)) > 0.999;
    const r = h.dia / 2;
    if (!fin(c[0], c[1])) continue;
    if (endOn) {
      const radii = [r, (h.cbDia || 0) / 2, (h.csDia || 0) / 2].filter((x) => x > 0);
      if (!circles.some((q) => Math.hypot(q.c[0] - c[0], q.c[1] - c[1]) < 1e-3 && radii.some((x) => Math.abs(q.r - x) < 2e-3))) continue;
      out.push({ ...h, c, endOn: true, r });
    } else {
      if (box && (c[0] < box[0] - 1e-3 || c[0] > box[2] + 1e-3 || c[1] < box[1] - 1e-3 || c[1] > box[3] + 1e-3)) continue;
      // (0.118.0) seen from the side: on one of the bodies the view draws (a hidden body's holes are not there)
      if (boxes.length && !boxes.some((b) => c[0] >= b[0] - 1e-3 && c[0] <= b[2] + 1e-3 && c[1] >= b[1] - 1e-3 && c[1] <= b[3] + 1e-3)) continue;
      const L = h.through ? 0 : h.depth || h.thread?.length || 0;
      const e = [dot(h.d, fr.x), dot(h.d, fr.y)];
      out.push({ ...h, c, endOn: false, r, a: c, b: [c[0] + e[0] * (L || r), c[1] + e[1] * (L || r)] });
    }
  }
  return out;
}

/** The hole nearest view point u (inches) within `tol` view inches of it: its circle or its axis seen from the side. */
export function holeAt(holes, u, tol) {
  let best = null, bd = Infinity;
  for (const h of holes) {
    let d;
    if (h.endOn) d = Math.abs(Math.hypot(u[0] - h.c[0], u[1] - h.c[1]) - h.r) * 0.5 + Math.min(Math.hypot(u[0] - h.c[0], u[1] - h.c[1]), h.r) * 0.25;
    else {
      const ab = [h.b[0] - h.a[0], h.b[1] - h.a[1]], L2 = ab[0] ** 2 + ab[1] ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((u[0] - h.a[0]) * ab[0] + (u[1] - h.a[1]) * ab[1]) / L2));
      d = Math.max(0, Math.hypot(u[0] - h.a[0] - ab[0] * t, u[1] - h.a[1] - ab[1] * t) - h.r);
    }
    if (h.endOn && Math.hypot(u[0] - h.c[0], u[1] - h.c[1]) > h.r + tol) continue;
    if (!h.endOn && d > tol) continue;
    if (d < bd) { bd = d; best = h; }
  }
  return best;
}

/** Holes of the same size and kind (a hole note's count, the table's groups). */
export const holeSizeKey = (h) => JSON.stringify([h.kind, +h.dia.toFixed(4), h.through, +(h.depth || 0).toFixed(4), +(h.cbDia || 0).toFixed(4), +(h.cbDepth || 0).toFixed(4), +(h.csDia || 0).toFixed(4), h.thread?.note || '', +(h.thread?.length || 0).toFixed(4)]);
