// Fill Between Two Ends (0.70.0, update B1 of the round "fix it on the sheet"; F2E): two
// open duct ends joined by duct the shop can make. First what dragging one end onto the other makes (edit.js connect: in
// line a straight or a jog of two elbows, across one elbow where their lines meet), so the two ways never differ; else
// square turns round to it, the fewest it takes (a U, three or four elbows round an end that faces away), with a
// straight of at least about a duct's width off each end, a leg between turns and a duct's room between legs - never a
// slanted duct. Into a second end that faces neither along nor across the first, the route comes in square to a point
// out along that end's line and turns into it there. The duct goes in at the first end's size and system (as drawing
// on from an end does): where the second end is another size, the transition goes in by itself.
// Pure (Node-tested): no DOM.
//
//   fillRoute(a, b, { w }) -> { pts: [[x, y], ...], bends } | { why }
//       a, b: { at: [x, y], dir: [x, y] } an end's point and the way it faces (out of its duct); w: the wider duct's width
//   endInfo(job, { run, which }) -> { run, which, at, dir, size, z, free, sys, fixed } | null   an end of a duct line
//   fillEnds(job, a, b) -> edit.js result (connect's or drawDuct's)   a, b: { run, which }
import { drawDuct, connect, EXTENDS } from './edit.js';

const EPS = 1e-9;
const COS2 = Math.cos((2 * Math.PI) / 180);
const unit = (v) => { const l = Math.hypot(v[0], v[1]); return l > EPS ? [v[0] / l, v[1] / l] : null; };
const fail = (why) => ({ ok: false, why, made: [], gone: [] });

/** Do two segments (a horizontal and a vertical one, or two along one axis) touch, with `pad` of room? */
function segsMeet(p, q, r, s, pad) {
  const bx = (a, b) => [Math.min(a[0], b[0]) - pad, Math.max(a[0], b[0]) + pad];
  const by = (a, b) => [Math.min(a[1], b[1]) - pad, Math.max(a[1], b[1]) + pad];
  const [ax0, ax1] = bx(p, q), [ay0, ay1] = by(p, q), [cx0, cx1] = bx(r, s), [cy0, cy1] = by(r, s);
  return ax0 <= cx1 && cx0 <= ax1 && ay0 <= cy1 && cy0 <= ay1;
}

/** A route (in the first end's frame) the shop can make: legs long enough, none running into another. */
function valid(pts, s, leg, pad) {
  const n = pts.length;
  for (let i = 0; i + 1 < n; i++) {
    const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    const need = i === 0 || i === n - 2 ? (n === 2 ? 1 : s) : leg;
    if (L < need - 1e-6) return false;
  }
  for (let i = 0; i + 1 < n; i++) for (let j = i + 2; j + 1 < n; j++) {
    if (segsMeet(pts[i], pts[i + 1], pts[j], pts[j + 1], pad)) return false;
  }
  return true;
}

/** See the header. */
export function fillRoute(a, b, { w = 12 } = {}) {
  const ua = unit(a?.dir || [0, 0]), ub = unit(b?.dir || [0, 0]);
  if (!ua || !ub || !a?.at || !b?.at) return { why: 'Pick two open ends of duct' };
  // the first end's frame: x the way it faces, y to its left
  const toF = (p) => { const d = [p[0] - a.at[0], p[1] - a.at[1]]; return [d[0] * ua[0] + d[1] * ua[1], -d[0] * ua[1] + d[1] * ua[0]]; };
  const fromF = (q) => [a.at[0] + q[0] * ua[0] - q[1] * ua[1], a.at[1] + q[0] * ua[1] + q[1] * ua[0]];
  const B = toF(b.at);
  const vB = [ub[0] * ua[0] + ub[1] * ua[1], -ub[0] * ua[1] + ub[1] * ua[0]];
  if (Math.hypot(B[0], B[1]) < 1) return { why: 'The two ends are at the same spot: they are joined already, or drag one onto the other' };
  // the least straight off an end before a turn, the least between two turns, the room kept between legs
  const s = Math.max(6, w * 0.75), leg = Math.max(4, w), pad = Math.max(1, w / 2);
  // the second end square to the first (along or across it): the route comes straight into it; else into a point out
  // along its own line, and turns into it there
  let T = B, tail = null, D;
  if (Math.abs(vB[0]) >= COS2) D = [-Math.sign(vB[0]), 0];
  else if (Math.abs(vB[1]) >= COS2) D = [0, -Math.sign(vB[1])];
  else {
    T = [B[0] + vB[0] * s, B[1] + vB[1] * s];
    tail = B;
    D = Math.abs(vB[0]) >= Math.abs(vB[1]) ? [-Math.sign(vB[0]), 0] : [0, -Math.sign(vB[1])];
  }
  const [tx, ty] = T;
  const O = [0, 0];
  const uniq = (xs) => [...new Set(xs.filter(Number.isFinite).map((v) => Math.round(v * 1e6) / 1e6))];
  // the spots a turn can be at: off an end by a straight, by a leg, by a leg and the room between two ducts, by two legs
  const offs = [0, s, leg, leg + pad, s + leg, 2 * leg, 2 * leg + pad];
  const around = (v) => offs.flatMap((o) => [v + o, v - o]);
  const xs = uniq([...around(0), ...around(tx), tx / 2]);
  const ys = uniq([...around(0), ...around(ty), ty / 2]);
  /** The best of some routes with one count of turns: the shortest, then the one with the longer straights off its ends. */
  const pick = (cands) => {
    let best = null;
    for (const c of cands) {
      if (c[1][0] < 0) continue;
      // the last leg comes in the way the end takes it
      const n = c.length, p = c[n - 2], q = c[n - 1];
      const dv = [q[0] - p[0], q[1] - p[1]];
      if (dv[0] * D[0] + dv[1] * D[1] <= 0) continue;
      if (Math.abs(dv[0] * D[1] - dv[1] * D[0]) > 1e-6) continue;
      // and each leg goes square (no leg of no length)
      let sq = true;
      for (let i = 0; i + 1 < n; i++) if (Math.abs(c[i + 1][0] - c[i][0]) > 1e-6 && Math.abs(c[i + 1][1] - c[i][1]) > 1e-6) sq = false;
      if (!sq || !valid(c, s, leg, pad)) continue;
      const legs = [];
      for (let i = 0; i + 1 < n; i++) legs.push(Math.hypot(c[i + 1][0] - c[i][0], c[i + 1][1] - c[i][1]));
      const L = legs.reduce((a, b) => a + b, 0);
      const score = L - 0.01 * Math.min(legs[0], legs[legs.length - 1]);
      if (!best || score < best.score - 1e-9) best = { c, score };
    }
    return best;
  };
  // fewest turns first: each count of turns is tried only when fewer found none
  const stages = D[0]
    ? [
      () => (Math.abs(ty) < 0.5 && D[0] > 0 && tx > 1 ? [[O, [tx, 0]]] : []),
      () => xs.map((x1) => [O, [x1, 0], [x1, ty], T]),
      () => xs.flatMap((x1) => ys.flatMap((y1) => xs.map((x2) => [O, [x1, 0], [x1, y1], [x2, y1], [x2, ty], T]))),
    ]
    : [
      () => [[O, [tx, 0], T]],
      () => xs.flatMap((x1) => ys.map((y1) => [O, [x1, 0], [x1, y1], [tx, y1], T])),
    ];
  let best = null;
  for (const st of stages) { best = pick(st()); if (best) break; }
  if (!best) return { why: 'No square route fits between those two ends: draw the duct between them (Duct)' };
  const pts = [...best.c, ...(tail ? [tail] : [])].map(fromF);
  const bends = best.c.length - 2 + (tail ? 1 : 0);
  pts[0] = a.at.slice(0, 2);
  pts[pts.length - 1] = b.at.slice(0, 2);
  return { pts, bends };
}

/** An end of a duct line: where it is, the way it faces (out of its duct), its size and height, whether it is free. */
export function endInfo(job, end) {
  const r = job?.runs?.find((x) => x.id === end?.run);
  if (!r || r.pts.length < 2) return null;
  const which = end.which === 'start' ? 'start' : 'end';
  const n = r.pts.length;
  const at = which === 'start' ? r.pts[0] : r.pts[n - 1];
  const prev = which === 'start' ? r.pts[1] : r.pts[n - 2];
  const seg = which === 'start' ? r.segs[0] : r.segs[r.segs.length - 1];
  return { run: r.id, which, at: [at[0], at[1]], dir: unit([at[0] - prev[0], at[1] - prev[1]]) || [1, 0], size: seg?.size || null, z: seg?.z ?? null, free: EXTENDS.has(r[which]?.k), sys: r.sys, fixed: !!r.fixedZ };
}

/** See the header. */
export function fillEnds(job, a, b) {
  const A = endInfo(job, a), B = endInfo(job, b);
  if (!A || !B) return fail('Pick two open ends of duct');
  if (A.run === B.run) return fail(`Those are the two ends of ${A.run}: a duct line cannot join onto itself`);
  if (!A.free) return fail(`${A.run}'s ${A.which} is connected: disconnect it first`);
  if (!B.free) return fail(`${B.run}'s ${B.which} is connected: disconnect it first`);
  if (!A.size) return fail(`${A.run} has no size`);
  // what dragging one end onto the other makes, when it can: in line (a straight, or a jog of two elbows), or across (one
  // elbow where their lines cross) - the same join, so the two ways of doing it never differ
  const trial = JSON.parse(JSON.stringify(job));
  const j = connect(trial, { run: A.run, which: A.which }, { run: B.run, which: B.which });
  if (j.ok) {
    for (const k of Object.keys(job)) delete job[k];
    Object.assign(job, trial);
    return { ...j, made: j.made?.length ? j.made : [A.run] };
  }
  // else square turns round to it (a U, a way round an end that faces away)
  const rt = fillRoute(A, B, { w: Math.max(A.size.w || 0, B.size?.w || 0) });
  if (rt.why) return fail(rt.why);
  return drawDuct(job, rt.pts, { size: { ...A.size }, z: A.fixed ? A.z : null, sys: A.sys, from: { run: A.run, which: A.which }, to: { run: B.run, which: B.which } });
}
