// What an edit of the takeoff changed, worked out by comparing the takeoff before and after it (pure; Node-tested): the
// takeoff tool's answers say which duct lines have new piece numbers, which end turned or moved (connect quietly turns
// a line's last leg), what else went with a delete, and what an edit that makes no new line (a flex, a cap, a
// connection) did. Jobs are the takeoff's own (inches, runs with pts / segs / start / end).
import { orderKeys } from '../takeoff/engine.js';
import { sizeText } from '../takeoff/job.js';

const r1 = (v) => Math.round(v * 10) / 10;
const pt = (p) => [r1(p[0]), r1(p[1])];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** What a duct end is, in words. */
export function endWords(e) {
  if (!e) return 'nothing';
  switch (e.k) {
    case 'cap': return 'a cap';
    case 'open': return e.existing ? 'open at existing duct' : e.sheet ? 'open (runs on to another sheet)' : 'open';
    case 'tap': return `tapped on ${e.on}`;
    case 'tee': return `a tee${e.with?.length ? ` with ${e.with.join(', ')}` : ''}`;
    case 'vav_in': return `${e.tag}'s inlet`;
    case 'vav_out': return `${e.tag}'s discharge`;
    case 'riser': return e.tag ? `a riser up to ${e.tag}` : 'a riser';
    case 'drop': return `a drop to ${e.grille || 'a grille'}`;
    case 'unit': return `on ${e.tag}`;
    default: return e.k;
  }
}

/** What decides a line's piece numbers (its straights, elbows, transitions, caps, taps, accessories): when it differs, the refs are new. */
function pieceSig(r) {
  return JSON.stringify([
    r.pts.length,
    r.segs.map((s, i) => (i > 0 && sizeText(s.size) !== sizeText(r.segs[i - 1].size) ? 1 : 0)),
    r.start?.k, r.end?.k,
    (r.acc || []).map((a) => a.type),
    Object.keys(r.fit || {}).sort().join(','),
  ]);
}

/** The line as it was, turned round when the edit turned it (connect puts a tap's collar at the line's start). */
function alike(rb, ra) {
  const n = rb.pts.length, m = ra.pts.length;
  const direct = dist(rb.pts[0], ra.pts[0]) + dist(rb.pts[n - 1], ra.pts[m - 1]) + (n === m ? rb.pts.reduce((q, p, i) => q + dist(p, ra.pts[i]), 0) : 0);
  const turned = dist(rb.pts[0], ra.pts[m - 1]) + dist(rb.pts[n - 1], ra.pts[0]) + (n === m ? rb.pts.reduce((q, p, i) => q + dist(p, ra.pts[m - 1 - i]), 0) : 0);
  if (direct <= turned) return { pts: rb.pts, start: rb.start, end: rb.end, reversed: false };
  return { pts: rb.pts.slice().reverse(), start: rb.end, end: rb.start, reversed: true };
}

/** The signed angle from vector a to vector b, degrees (plus is counter-clockwise from above). */
const turnDeg = (a, b) => (Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) * 180) / Math.PI;

/**
 * Compare the takeoff before an edit with the takeoff after it.
 *   renamed: { oldId: newId } for the lines the edit renamed (a system change)
 *   legs: true to report the end legs that turned or moved (connect)
 * -> { pieces_changed: [run ids whose pieces were added, taken out or renumbered], gone_items: [item keys that left the
 *      takeoff], moved: [{ run, end, turned_deg, new_end_in } | { item, from_in, to_in }], changed: [sentences] }
 */
export function editReport(before, after, { renamed = {}, legs = false } = {}) {
  const out = { pieces_changed: [], gone_items: [], moved: [], changed: [] };
  const rename = (id) => renamed[id] ?? id;
  const runsAfter = new Map(after.runs.map((r) => [r.id, r]));
  const keysAfter = new Set(orderKeys(after));
  for (const k of orderKeys(before)) {
    const [kind, ...rest] = k.split(':');
    const id = rest.join(':');
    if (kind === 'run' && renamed[id]) continue;
    if (!keysAfter.has(k)) out.gone_items.push(k);
  }
  for (const rb of before.runs) {
    const ra = runsAfter.get(rename(rb.id));
    if (!ra) continue;
    if (pieceSig(rb) !== pieceSig(ra)) out.pieces_changed.push(ra.id);
    const was = alike(rb, ra);
    const n = was.pts.length, m = ra.pts.length;
    // the ends: what they are now
    for (const [which, e0, e1] of [['start', was.start, ra.start], ['end', was.end, ra.end]]) {
      if (e0?.k === e1?.k && (e0?.on ?? e0?.tag ?? e0?.grille ?? '') === (e1?.on ?? e1?.tag ?? e1?.grille ?? '')) continue;
      out.changed.push(`${ra.id}'s ${which} is ${endWords(e1)} now (it was ${endWords(e0)})`);
    }
    if (!legs) continue;
    // a line that kept its points but one end: that end's last leg turned (or grew, or shrank)
    for (const [which, i0, i1] of [['start', 0, 0], ['end', n - 1, m - 1]]) {
      const same = n === m && dist(was.pts[i0], ra.pts[i1]) < 0.05;
      if (same) continue;
      const nb = which === 'start' ? was.pts[1] : was.pts[n - 2];
      const na = which === 'start' ? ra.pts[1] : ra.pts[m - 2];
      const added = m > n && n >= 2 && (which === 'start' ? dist(was.pts[0], ra.pts[1]) : dist(was.pts[n - 1], ra.pts[m - 2])) < 0.05;
      if (added) { out.moved.push({ run: ra.id, end: which, ...(was.reversed ? { turned_round: true } : {}), leg: 'added', new_end_in: pt(ra.pts[i1]) }); continue; }
      if (n !== m || !nb || dist(nb, na) > 0.05) continue;
      const vb = [was.pts[i0][0] - nb[0], was.pts[i0][1] - nb[1]], va = [ra.pts[i1][0] - na[0], ra.pts[i1][1] - na[1]];
      const L0 = Math.hypot(vb[0], vb[1]), L1 = Math.hypot(va[0], va[1]);
      out.moved.push({ run: ra.id, end: which, ...(was.reversed ? { turned_round: true } : {}), turned_deg: L0 > 1e-6 && L1 > 1e-6 ? r1(turnDeg(vb, va)) : 0, from_end_in: pt(was.pts[i0]), new_end_in: pt(ra.pts[i1]), leg_length_in: { was: r1(L0), now: r1(L1) } });
    }
  }
  // what is not a run: a box, an air device, a unit that stands somewhere else now; an air device fed another way
  const placed = (job) => new Map([...job.vavs.map((v) => [`vav:${v.tag}`, v.xy]), ...job.terminals.map((t) => [`terminal:${t.tag}`, t.xy]), ...job.equipment.map((e) => [`equipment:${e.tag}`, e.xy])]);
  if (legs) {
    const pb = placed(before), pa = placed(after);
    for (const [k, xy] of pb) { const q = pa.get(k); if (xy && q && dist(xy, q) > 0.5) out.moved.push({ item: k, from_in: pt(xy), to_in: pt(q) }); }
  }
  const feedOf = (t) => (t.feed?.run ? `${t.feed.run}|${t.feed.flex ? 'flex' : 'runout'}|${t.feed.atEnd || ''}` : '');
  const tb = new Map(before.terminals.map((t) => [t.tag, t]));
  for (const t of after.terminals) {
    const o = tb.get(t.tag);
    if (o && t.neck && o.neck && sizeText(o.neck) !== sizeText(t.neck)) out.changed.push(`${t.tag}'s ${t.feed ? 'runout' : 'neck'} is ${sizeText(t.neck)} now (it was ${sizeText(o.neck)})`);
    if (!o || feedOf(o) === feedOf(t)) continue;
    out.changed.push(t.feed?.run ? `${t.tag} is fed from ${t.feed.run} by ${t.feed.flex ? 'flex' : 'its runout'} now${o.feed?.run ? ` (it was fed from ${o.feed.run})` : ''}` : `${t.tag} is fed by no duct now`);
  }
  return out;
}
