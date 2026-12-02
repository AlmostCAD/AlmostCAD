// (0.113.0) A path (sketch lines and arcs, model edges) as one curve measured along its length: where a point a given
// distance along it is, which way it runs there, and the path cut short. Pattern on Path, Pipe's Distance and Plane
// Along Path read it. Pieces come in the order chainPath puts them, each turned to run with the path.
import { V } from './occ.js';
import { chainPath } from './features/solid.js';

const TAU = Math.PI * 2;

/** The circle through three points: centre, radius, unit normal (null when they are on one line). */
export function circle3(a, b, c) {
  const ab = V.sub(b, a), ac = V.sub(c, a);
  const n = V.cross(ab, ac);
  const nn = V.dot(n, n);
  if (nn < 1e-24) return null;
  const t1 = V.mul(V.cross(n, ab), V.dot(ac, ac));
  const t2 = V.mul(V.cross(ac, n), V.dot(ab, ab));
  const cc = V.add(a, V.mul(V.add(t1, t2), 1 / (2 * nn)));
  return { c: cc, r: V.dist(cc, a), n: V.norm(n) };
}

/** A piece of the path that runs from s through m to e (an arc): a point at u in [0, 1] and its length. */
function arcPiece(s, m, e) {
  const ci = circle3(s, m, e);
  if (!ci) return linePiece(s, e);
  const x = V.norm(V.sub(s, ci.c)), y = V.cross(ci.n, x);
  const ang = (p) => { const d = V.sub(p, ci.c); let a = Math.atan2(V.dot(d, y), V.dot(d, x)); if (a < 0) a += TAU; return a; };
  // the normal from cross(ab, ac) turns s -> m -> e the positive way
  let sweep = ang(e);
  if (sweep < 1e-12) sweep = TAU;
  const at = (u) => { const a = sweep * u; return V.add(ci.c, V.add(V.mul(x, ci.r * Math.cos(a)), V.mul(y, ci.r * Math.sin(a)))); };
  return { kind: 'arc', len: ci.r * sweep, at, s, e, cut: (u) => ({ type: 'arc', s, m: at(u / 2), e: at(u) }) };
}
function linePiece(a, b) {
  return { kind: 'line', len: V.dist(a, b), at: (u) => V.lerp(a, b, u), s: a, e: b, cut: (u) => ({ type: 'line', a, b: V.lerp(a, b, u) }) };
}
/** A model edge: replicad's pointAt is by its parameter, so lengths come from a table of points along it. */
function edgePiece(edge, reversed) {
  const P = (u) => { const q = edge.pointAt(reversed ? 1 - u : u); const out = [q.x, q.y, q.z]; q.delete?.(); return out; };
  const geom = edge.geomType;
  if (geom === 'LINE') return linePiece(P(0), P(1));
  if (geom === 'CIRCLE') return arcPiece(P(0), P(0.5), P(1));
  const N = 128;
  const us = [], ss = [];
  let prev = P(0), acc = 0;
  for (let k = 0; k <= N; k++) {
    const u = k / N, p = P(u);
    if (k) acc += V.dist(prev, p);
    us.push(u); ss.push(acc); prev = p;
  }
  const uAt = (sl) => {
    let i = 1;
    while (i < N && ss[i] < sl) i++;
    const t = ss[i] - ss[i - 1] > 0 ? (sl - ss[i - 1]) / (ss[i] - ss[i - 1]) : 0;
    return us[i - 1] + (us[i] - us[i - 1]) * t;
  };
  return {
    kind: 'edge', len: acc, at: (u) => P(uAt(u * acc)), s: P(0), e: P(1),
    cut: () => { throw new Error('A Distance short of the whole path needs a path of lines and arcs where it stops'); },
  };
}

/**
 * The path as one curve: { length, at(dist) -> { p, t }, pieces, closed, cut(dist) -> path segments }. segs: what
 * pathWire takes ({ type: 'line', a, b } | { type: 'arc', s, m, e } | { type: 'edge', edge }).
 */
export function measurePath(segs) {
  const chain = chainPath(segs.filter((s) => !(s.type === 'line' && V.dist(s.a, s.b) <= 1e-9)));
  if (!chain.length) throw new Error('Select a path');
  const ends = (s) => {
    if (s.type === 'line') return [s.a, s.b];
    if (s.type === 'arc') return [s.s, s.e];
    const a = s.edge.startPoint, b = s.edge.endPoint;
    const out = [[a.x, a.y, a.z], [b.x, b.y, b.z]];
    a.delete?.(); b.delete?.();
    return out;
  };
  // the way each piece runs: the first from its end the second piece does not touch
  const E = chain.map(ends);
  const same = (p, q) => V.dist(p, q) < 1e-6;
  let tip;
  if (chain.length === 1) tip = E[0][0];
  else tip = same(E[0][1], E[1][0]) || same(E[0][1], E[1][1]) ? E[0][0] : E[0][1];
  const pieces = chain.map((s, k) => {
    const rev = !same(E[k][0], tip);
    tip = rev ? E[k][0] : E[k][1];
    if (s.type === 'line') return rev ? linePiece(s.b, s.a) : linePiece(s.a, s.b);
    if (s.type === 'arc') return rev ? arcPiece(s.e, s.m, s.s) : arcPiece(s.s, s.m, s.e);
    return edgePiece(s.edge, rev);
  });
  const starts = [];
  let length = 0;
  for (const p of pieces) { starts.push(length); length += p.len; }
  const find = (d) => {
    const dd = Math.max(0, Math.min(length, d));
    let k = pieces.length - 1;
    while (k > 0 && starts[k] > dd) k--;
    const pc = pieces[k];
    return { k, pc, u: pc.len > 0 ? Math.max(0, Math.min(1, (dd - starts[k]) / pc.len)) : 0 };
  };
  const at = (d) => {
    const { pc, u } = find(d);
    const p = pc.at(u);
    const h = 1e-5;
    const a = pc.at(Math.max(0, u - h)), b = pc.at(Math.min(1, u + h));
    let t = V.sub(b, a);
    if (V.len(t) < 1e-14) t = V.sub(pc.e, pc.s);
    return { p, t: V.norm(t) };
  };
  const cut = (d) => {
    if (d >= length - 1e-9) return chain;
    const { k, pc, u } = find(d);
    const out = [];
    for (let i = 0; i < k; i++) {
      const q = pieces[i];
      out.push(q.kind === 'line' ? { type: 'line', a: q.s, b: q.e } : q.kind === 'arc' ? { type: 'arc', s: q.s, m: q.at(0.5), e: q.e } : chain[i]);
    }
    if (u > 1e-9) out.push(pc.cut(u));
    return out;
  };
  const closed = pieces.length > 0 && same(pieces[0].s, pieces[pieces.length - 1].e);
  return { length, at, pieces, closed, cut };
}
