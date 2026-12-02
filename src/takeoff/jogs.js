// A jog in plan (round 8, L12: a transition that shifts sideways in plan is still two elbows and a straight; the
// shop makes it one piece"): a line that steps off its way and back onto it over a short slanted leg. The shop makes that
// leg one fitting - an offset transition, AlmostCAM's rectangular transition with its outlet off to the side (offset_x,
// across the width) - not two elbows and a straight. Pure (Node-tested).
//
//   jogAt(pts, k)            -> { k, deg, along, off } when the leg from vertex k to k + 1 is a jog's slanted leg - the
//                               legs before and after it in line, the same way - else null (plan geometry only; deg its
//                               slope off the way, along its length along the way, off how far over: + to the left of
//                               the way, as a level duct's width points)
//   jogStartOf(pts, v)       -> the k of the jog vertex v is one of the two turns of, else null
//   jogBlocked(job, r, k)    -> why the jog at k cannot be one piece (something on its slanted leg), else ''
//   jogOnePiece(job, r, k, jog, std) -> is it made one piece: the person's say (fit[k].jog 'one' / 'elbows'), else the
//                               shop's - rectangular, no steeper and no longer than the Takeoff Standards' plan offset,
//                               its elbows not set to a type of their own, nothing on its slanted leg
const EPS = 1e-9;
const dir2 = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy); return l > EPS ? [dx / l, dy / l] : null; };
/** The steepest a jog the person makes one piece can be (a transition's sides past this are no fitting). */
export const JOG_MAX_DEG = 60;

export function jogAt(pts, k) {
  if (!Array.isArray(pts) || !(k >= 1 && k + 2 <= pts.length - 1)) return null;
  const u = dir2(pts[k - 1], pts[k]), m = dir2(pts[k], pts[k + 1]), w = dir2(pts[k + 1], pts[k + 2]);
  if (!u || !m || !w) return null;
  // the legs before and after it in line, the same way (within 3 degrees)
  if (u[0] * w[0] + u[1] * w[1] < Math.cos((3 * Math.PI) / 180)) return null;
  const cos = Math.max(-1, Math.min(1, u[0] * m[0] + u[1] * m[1]));
  const deg = (Math.acos(cos) * 180) / Math.PI;
  if (deg < 3 || deg > 89) return null;
  const Lm = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
  const off = (pts[k + 1][0] - pts[k][0]) * -u[1] + (pts[k + 1][1] - pts[k][1]) * u[0];
  return { k, deg, along: Lm * cos, off };
}

export function jogStartOf(pts, v) {
  if (jogAt(pts, v)) return v;
  if (jogAt(pts, v - 1)) return v - 1;
  return null;
}

/** Is a plan point on the run's segment k - its nearest segment, within 5 ft of it, not within 1" of its ends (those are
 * its vertices'). */
function onSeg(r, k, p) {
  if (!p) return false;
  let best = null;
  for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy;
    const t = L2 > EPS ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    const d = Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
    if (!best || d < best.d) best = { i, t, d, L: Math.sqrt(L2) };
  }
  if (!best || best.i !== k || best.d > 60) return false;
  const s = best.t * best.L;
  return s > 1 && s < best.L - 1;
}

export function jogBlocked(job, r, k) {
  // an accessory in the slanted leg (its own place along the line, else where its point falls)
  const cum = [0];
  for (let i = 0; i < r.pts.length - 1; i++) cum.push(cum[i] + Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]));
  for (const ac of r.acc || []) {
    if (Number.isFinite(ac.s) ? ac.s > cum[k] + 1 && ac.s < cum[k + 1] - 1 : onSeg(r, k, ac.xy)) return 'an accessory is in it';
  }
  for (const o of job.runs || []) {
    if (o === r) continue;
    for (const w of ['start', 'end']) {
      const e = o[w];
      if (e?.k === 'tap' && e.on === r.id && onSeg(r, k, w === 'start' ? o.pts[0] : o.pts[o.pts.length - 1])) return `${o.id} taps it`;
    }
  }
  for (const c of job.collars || []) if (c.run === r.id && onSeg(r, k, c.xy)) return 'an air device is on it';
  for (const t of job.terminals || []) if (t.feed?.run === r.id && !t.feed.atEnd && onSeg(r, k, t.feed.xy || t.xy)) return `${t.tag} is fed from it`;
  return '';
}

export function jogOnePiece(job, r, k, jog, std = {}) {
  if (!jog) return false;
  const f = r.fit?.[k] || {};
  if (f.jog === 'elbows') return false;
  const sizeA = r.segs[Math.max(0, k - 1)]?.size, sizeB = r.segs[k]?.size;
  if (sizeA?.shape !== 'rect' || sizeB?.shape !== 'rect') return false;
  if (jogBlocked(job, r, k)) return false;
  if (f.jog === 'one') return jog.deg <= JOG_MAX_DEG;
  // the person set its elbows' types (a mitered or a reducing elbow, AlmostCAM's own): they stay elbows
  const g = r.fit?.[k + 1] || {};
  if (f.jElbow || g.jElbow || f.elbow || g.elbow || r.style === 'mitered') return false;
  const po = std.planOffset || {};
  const maxDeg = Number.isFinite(po.maxDeg) ? po.maxDeg : 45;
  const maxIn = Number.isFinite(po.maxIn) ? po.maxIn : 96;
  return jog.deg <= maxDeg + 1e-6 && jog.along <= maxIn + 1e-6;
}
