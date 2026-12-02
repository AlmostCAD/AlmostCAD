// Threads on drawings (0.113.0 round 1, worker side): a drawing shows a thread the simplified way, whether it is
// cosmetic or modeled (a modeled one is drawn from the design built with its thread left as a plain round face, never
// from the helix: see engine.js simpleAt). This module turns the threads the steps handed back (their `cosmetic`
// entries: { ap, ax, r, from, to, pitch, internal, note, line, depth?, cone? }) into what a view draws:
//
//   - thread lines: seen from the side, two lines along the thread at the line radius (an outside thread's minor
//     diameter, a hole's major diameter), from where the thread starts to where it stops; seen end on, a circle at
//     that radius. They go in the view's own `thread` curves (drawn dashed, thin).
//   - the note's place: a point on the thread line (side view) or on the circle (end view) and the way out from the
//     part to put the note's words (the drawing writes them with a leader; one view of a sheet carries each note).
//
// A thread is drawn on a body only when the body still has the round face it was put on (same axis, same radius):
// a body moved or cut away since shows none, as the canvas's thread look does.
import { V } from '../occ.js';
import { toView } from './project.js';

const ALONG = 1 - 1e-6;   // |cos| above this: the axis points at the viewer (end view)
const ACROSS = 1e-6;      // |cos| below this: the axis lies in the view (side view)

/** Whether a body's face signatures hold the round face a thread entry was put on. */
export function threadOnBody(c, faceSigs) {
  for (const s of faceSigs) {
    if (s.t !== 'CYLINDRE' && s.t !== 'CONE') continue;
    if (!s.ax || !s.ap) continue;
    if (Math.abs(Math.abs(V.dot(s.ax, c.ax)) - 1) > 1e-6) continue;
    const off = V.sub(s.ap, c.ap);
    if (V.len(V.sub(off, V.mul(c.ax, V.dot(off, c.ax)))) > 1e-5) continue;
    if (s.t === 'CONE' ? c.cone : (Number.isFinite(s.r) && Math.abs(s.r - c.r) <= Math.max(1e-5, c.r * 1e-4))) return true;
  }
  return false;
}

/** A circle as a flat [u, v, ...] polyline (n segments). */
function circlePoly(c, r, n = 72) {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = (2 * Math.PI * i) / n; out.push(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)); }
  return out;
}

/**
 * The thread lines and note places of the threads on `recs` in view frame `fr`. faceSigsOf(rec) gives a body's face
 * signatures. Returns { lines: [flat polylines], notes: [{ key, kind: 'side' | 'end', p, out, note, depth }] }
 * (p and out in view coordinates: out a unit direction away from the part).
 */
export function threadLines(recs, entries, fr, faceSigsOf) {
  const lines = [], notes = [];
  if (!entries?.length || !recs.length) return { lines, notes };
  const seen = new Set();
  entries.forEach((c, k) => {
    if (!c || !Array.isArray(c.ap) || !Array.isArray(c.ax) || !(c.line > 0)) return;
    const on = recs.find((rec) => { try { return threadOnBody(c, faceSigsOf(rec)); } catch { return false; } });
    if (!on) return;
    const key = c.key || `t${k}`;
    if (seen.has(key)) return;
    seen.add(key);
    const cos = V.dot(V.norm(c.ax), fr.d);
    const a = V.norm(c.ax);
    // the line radius at a place along the thread (a pipe thread's cone narrows it)
    const rAt = (t) => c.line + (c.cone ? c.cone * t : 0);
    if (Math.abs(cos) > ALONG) {
      // end on: the circle where the thread starts nearest the viewer
      const t = cos > 0 ? c.to : c.from;
      const ctr = toView(fr, V.add(c.ap, V.mul(a, t)));
      lines.push(circlePoly(ctr, rAt(t)));
      const d = [Math.SQRT1_2, Math.SQRT1_2];
      notes.push({ key, kind: 'end', p: [ctr[0] + d[0] * rAt(t), ctr[1] + d[1] * rAt(t)], out: d, note: c.note || '', depth: c.depth ?? null });
      return;
    }
    if (Math.abs(cos) > ACROSS) return;   // an oblique view (an isometric): no thread lines
    const w = V.norm(V.cross(fr.d, a));
    const end = (t, s) => toView(fr, V.add(V.add(c.ap, V.mul(a, t)), V.mul(w, s * rAt(t))));
    for (const s of [1, -1]) { const p0 = end(c.from, s), p1 = end(c.to, s); lines.push([p0[0], p0[1], p1[0], p1[1]]); }
    // the note leaves from the middle of the line on the side that faces up or right on the sheet
    const wv = toView(fr, w), o = toView(fr, [0, 0, 0]);
    const wd = [wv[0] - o[0], wv[1] - o[1]];
    const s = wd[1] > 1e-9 || (Math.abs(wd[1]) <= 1e-9 && wd[0] > 0) ? 1 : -1;
    const mid = (c.from + c.to) / 2;
    const p = end(mid, s);
    notes.push({ key, kind: 'side', p, out: [wd[0] * s, wd[1] * s], note: c.note || '', depth: c.depth ?? null });
  });
  return { lines, notes };
}
