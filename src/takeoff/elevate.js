// Heights of a takeoff's duct lines (pure, Node-tested): where each line runs between the ceiling and the structure.
//
// The rule ("mains high, branches dip"):
//   - every line runs tight under the structure (its top at the structure less the room kept under it)
//   - a branch taps at its main's height, top flush with it (a VAV box's ducts are centred on the box, the box tight up)
//   - where two lines cross, the smaller one (at the crossing) drops under the bigger one with a pair of offsets;
//     crossings close together share one drop; a branch tapped where its main is down stays down
//   - a drop that would hang into the ceiling is not made: the crossing is left for the checks (it needs going round)
//   - only crossings get offsets (and a tap that could not land on its main's side otherwise)
// Runs whose heights were set by hand (`fixedZ`, or every segment given a height by the takeoff) are kept as they are
// and the others work round them.
//
//   solveHeights(job, { standards, all }) -> { job (a new object), report }
//     all: false = only runs with no height yet (a takeoff just opened); true = every run not set by hand
//   report = { lines, crossings, drops, stuck: [{ a, b, at, why }], heights: { ceiling, structure } }
import { offsetRun, acrossBend } from './offsets.js';
import { applyVertOffsets } from './vertoff.js';
import { boxAtEnd, boxAtStart, sizeArea, boxCasing, withMetal } from './job.js';
import { RISING } from './accessories.js';

const FT = 12;
const EPS = 1e-6;
const clone = (o) => JSON.parse(JSON.stringify(o));

/** The numbers the heights are worked out with (merged standards, the job's own heights first). */
export function heightRules(job, standards = {}) {
  const ceiling = job.heights?.ceiling ?? (standards.ceilingFt?.value ?? 9) * FT;
  const plenum = standards.plenumIn?.value ?? 36;
  const structure = job.heights?.structure ?? ceiling + plenum;
  return {
    // (round 7) no ceiling (duct in sight): the duct may come down as far as it has to - the floor is the limit
    ceiling: job.heights?.exposed ? 0 : ceiling, structure,
    gapC: job.heights?.exposed ? 0 : standards.clearanceIn?.ceiling ?? 2,
    gapS: standards.clearanceIn?.structure ?? 1,
    between: standards.clearanceIn?.between ?? 1,
    offsetDeg: standards.offsetDeg?.value ?? 45,
    collar: standards.tapCollarIn?.value ?? 4,
    rectR: standards.elbowRadius?.rect ?? 1.0,
    roundR: standards.elbowRadius?.round ?? 1.5,
    vavCasing: standards.vavCasing || {},
  };
}

/**
 * Length of an offset that moves a duct `dz` up or down at the standards' offset angle (never under 6"); a round or
 * flat oval duct's offset is two gored elbows and needs their radius too (offsets.js).
 */
export function offsetLength(dz, deg = 45, size = null, ratio = 1.5) {
  return offsetRun(dz, deg, size, ratio);
}

// ───────────────────────────── lines ─────────────────────────────

/**
 * The job's duct lines: a run, or a VAV box's inlet run + the box + its first discharge run as one line (they go up
 * and down together). Each line: { id, parts: [{ run, from, to (path vertex range) }], path: [[x, y]], segs: [{ run,
 * i (segment in its run, -1 the box), w, d, area }], s: [arc length at each vertex], box, fixed, align }.
 */
function linesOf(job, R) {
  const used = new Set();
  const lines = [];
  const byRun = new Map();
  const segRec = (run, i) => { const z = run.segs[i].size; return { run: run.id, i, w: z.w, d: z.d, area: sizeArea(z), shape: z.shape }; };
  const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
  const add = (parts, box = null) => {
    const path = [], segs = [];
    const ranges = [];
    for (const p of parts) {
      if (p.box) {
        // the casing (as wide as the check takes it: its controls side)
        if (!path.length) path.push(p.at[0].slice());
        path.push(p.at[1].slice());
        segs.push({ run: null, i: -1, w: p.box.w + 8, d: p.box.h, area: p.box.w * p.box.h, shape: 'rect', box: p.box.tag });
        continue;
      }
      const r = p.run;
      const join = path.length && same(path[path.length - 1], r.pts[0]);
      const from = join ? path.length - 1 : path.length;
      r.pts.forEach((q, k) => { if (!(k === 0 && join)) path.push(q.slice()); });
      for (let i = 0; i < r.segs.length; i++) segs.push(segRec(r, i));
      ranges.push({ run: r.id, from, to: path.length - 1 });
    }
    const s = [0];
    for (let k = 1; k < path.length; k++) s.push(s[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
    const line = { id: parts.map((p) => (p.box ? `[${p.box.tag}]` : p.run.id)).join('+'), parts: ranges, path, segs, s, box, zones: [], children: [], parent: null };
    for (const rg of ranges) byRun.set(rg.run, { line, ...rg });
    lines.push(line);
    return line;
  };
  // the boxes first: inlet + casing + discharge (the casing where JDcad builds it)
  for (const v of job.vavs) {
    // (a dual duct terminal: its cold deck's inlet runs through it, its hot deck's hangs on it)
    const inlet = job.runs.find((r) => r.end.k === 'vav_in' && r.end.deck !== 'hot' && boxAtEnd(job, r) === v.tag && !used.has(r.id)) || job.runs.find((r) => r.end.k === 'vav_in' && boxAtEnd(job, r) === v.tag && !used.has(r.id));
    const outlet = job.runs.find((r) => r.start.k === 'vav_out' && boxAtStart(job, r) === v.tag && !used.has(r.id));
    if (!inlet && !outlet) continue;
    const [w, h, len] = boxCasing(v, R.vavCasing);
    const box = { tag: v.tag, w, h };
    const dir = v.dir || [1, 0];
    const c = v.xy || (inlet ? inlet.pts[inlet.pts.length - 1] : outlet.pts[0]);
    const a = inlet ? inlet.pts[inlet.pts.length - 1] : [c[0] - dir[0] * 24, c[1] - dir[1] * 24];
    const b = outlet ? outlet.pts[0] : [c[0] + dir[0] * 24, c[1] + dir[1] * 24];
    const total = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const along = [(b[0] - a[0]) / total, (b[1] - a[1]) / total];
    const reach = Math.max(4, Math.min(10, total - len - 2)) + len;
    const parts = [];
    if (inlet) { parts.push({ run: inlet }); used.add(inlet.id); }
    if (inlet && outlet) parts.push({ box, at: [a, b] });
    else if (inlet) parts.push({ box, at: [a, [a[0] + along[0] * reach, a[1] + along[1] * reach]] });
    else parts.push({ box, at: [[b[0] - along[0] * reach, b[1] - along[1] * reach], b] });
    if (outlet) { parts.push({ run: outlet }); used.add(outlet.id); }
    const line = add(parts, box);
    line.align = h;   // the ducts centred on the box (one deeper than it: top flush with it)
  }
  for (const r of job.runs) if (!used.has(r.id)) add([{ run: r }]);
  return { lines, byRun };
}

/** The segment of a line at arc length s (the last one at the end). */
function segAt(line, s) {
  for (let k = 0; k < line.segs.length; k++) if (s <= line.s[k + 1] + EPS) return k;
  return line.segs.length - 1;
}

/** Where a plan point falls on a line: { s, d (distance) }. */
function onLine(line, p) {
  let best = null;
  for (let k = 0; k < line.path.length - 1; k++) {
    const a = line.path[k], b = line.path[k + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy;
    const t = L2 > EPS ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    const d = Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
    if (!best || d < best.d) best = { s: line.s[k] + t * Math.sqrt(L2), d, k };
  }
  return best;
}

// ───────────────────────────── the profile ─────────────────────────────

/** How deep a duct counts on its line: a box's ducts are centred on the box (a deeper one hangs from its top). */
const eff = (line, d) => (line.align ? Math.max(d, line.align) : d);

/** The top of a line's reference at arc length s: its base, or a drop placed over it (as it will be built). */
function refTop(line, s) {
  for (const p of line.placed || []) if (s >= p.a - EPS && s <= p.b + EPS) return p.top;
  return line.base;
}
/** The duct's band at s: { top, bottom, z } (a fixed line: its own heights). */
function bandAt(line, s, job) {
  const k = segAt(line, s);
  const sg = line.segs[k];
  if (line.fixed) {
    if (sg.box) { const v = job.vavs.find((x) => x.tag === sg.box); const z = v?.z ?? line.fixedZ[k] ?? 0; return { z, top: z + sg.d / 2, bottom: z - sg.d / 2 }; }
    const z = line.fixedZ[k];
    return { z, top: z + sg.d / 2, bottom: z - sg.d / 2 };
  }
  const top = refTop(line, s);
  const z = top - eff(line, sg.d) / 2;
  return { z, top: z + sg.d / 2, bottom: z - sg.d / 2 };
}

/**
 * A line's band over a stretch [s0, s1]: the lowest bottom and highest top in it, a transition into or out of a
 * deeper size near a vertex counted as the deeper size (it tapers over its length).
 */
function bandOver(line, s0, s1, job, base = false) {
  let top = -Infinity, bottom = Infinity;
  const n = Math.max(2, Math.ceil((s1 - s0) / 3));
  for (let i = 0; i <= n; i++) {
    const s = s0 + ((s1 - s0) * i) / n;
    const b = base ? baseBand(line, s, job) : bandAt(line, s, job);
    top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom);
    const k = segAt(line, s);
    for (const j of [k - 1, k + 1]) {
      if (j < 0 || j >= line.segs.length) continue;
      const dd = Math.abs(line.segs[j].d - line.segs[k].d);
      if (dd < 0.25) continue;
      const v = j < k ? line.s[k] : line.s[k + 1];
      if (Math.abs(s - v) > Math.max(line.segs[j].w, line.segs[k].w) + 2 * dd + 6) continue;
      const bj = base ? baseBand(line, v + (j < k ? -0.5 : 0.5), job) : bandAt(line, v + (j < k ? -0.5 : 0.5), job);
      top = Math.max(top, bj.top); bottom = Math.min(bottom, bj.bottom);
    }
  }
  return { top, bottom };
}

/** A line's band at s with none of its drops (as its base alone would build it). */
function baseBand(line, s, job) {
  if (line.fixed) return bandAt(line, s, job);
  const placed = line.placed;
  line.placed = (placed || []).filter((p) => p.fit);
  try { return bandAt(line, s, job); } finally { line.placed = placed; }
}

// ───────────────────────────── crossings ─────────────────────────────

/** Where two lines' plan footprints cross: [{ sa, sb, ha, hb, at }] (h: half the length of line a / b under the other). */
function crossings(A, B) {
  const out = [];
  for (let i = 0; i < A.segs.length; i++) {
    const a0 = A.path[i], a1 = A.path[i + 1];
    const ua = [a1[0] - a0[0], a1[1] - a0[1]];
    const La = Math.hypot(ua[0], ua[1]);
    if (La < EPS) continue;
    ua[0] /= La; ua[1] /= La;
    const wa = A.segs[i].w;
    for (let j = 0; j < B.segs.length; j++) {
      const b0 = B.path[j], b1 = B.path[j + 1];
      const ub = [b1[0] - b0[0], b1[1] - b0[1]];
      const Lb = Math.hypot(ub[0], ub[1]);
      if (Lb < EPS) continue;
      ub[0] /= Lb; ub[1] /= Lb;
      const wb = B.segs[j].w;
      const sin = ua[0] * ub[1] - ua[1] * ub[0];
      const cos = ua[0] * ub[0] + ua[1] * ub[1];
      if (Math.abs(sin) > 0.2) {
        // the centerlines' meeting point: ta along a, tb along b
        const dx = b0[0] - a0[0], dy = b0[1] - a0[1];
        const ta = (dx * ub[1] - dy * ub[0]) / sin;
        const tb = (dx * ua[1] - dy * ua[0]) / sin;
        const ha = wb / (2 * Math.abs(sin)) + (wa / 2) * Math.abs(cos / sin);
        const hb = wa / (2 * Math.abs(sin)) + (wb / 2) * Math.abs(cos / sin);
        if (ta < -ha || ta > La + ha || tb < -hb || tb > Lb + hb) continue;
        // a crossing past the end of one segment belongs to the next one along (when there is one)
        if ((ta < 0 && i > 0) || (ta > La && i < A.segs.length - 1) || (tb < 0 && j > 0) || (tb > Lb && j < B.segs.length - 1)) continue;
        out.push({ sa: A.s[i] + Math.max(0, Math.min(La, ta)), sb: B.s[j] + Math.max(0, Math.min(Lb, tb)), ha, hb, at: [a0[0] + ua[0] * ta, a0[1] + ua[1] * ta] });
      } else {
        // side by side (or nearly): the stretch of a where b's centerline lies within the two half widths
        const W = (wa + wb) / 2;
        const p0 = (b0[0] - a0[0]) * ua[0] + (b0[1] - a0[1]) * ua[1];
        const p1 = (b1[0] - a0[0]) * ua[0] + (b1[1] - a0[1]) * ua[1];
        const o0 = (b0[0] - a0[0]) * -ua[1] + (b0[1] - a0[1]) * ua[0];
        const o1 = (b1[0] - a0[0]) * -ua[1] + (b1[1] - a0[1]) * ua[0];
        if (Math.abs(p1 - p0) < EPS) continue;
        // b's offset from a, linear in the projection p: where |offset| <= W
        const k = (o1 - o0) / (p1 - p0);
        let lo = Math.max(0, Math.min(p0, p1)), hi = Math.min(La, Math.max(p0, p1));
        if (Math.abs(k) > EPS) {
          const pa = p0 + (-W - o0) / k, pb = p0 + (W - o0) / k;
          lo = Math.max(lo, Math.min(pa, pb)); hi = Math.min(hi, Math.max(pa, pb));
        } else if (Math.abs(o0) > W) continue;
        if (hi - lo < 1) continue;
        const mid = (lo + hi) / 2;
        const at = [a0[0] + ua[0] * mid, a0[1] + ua[1] * mid];
        const ob = onLine(B, at);
        out.push({ sa: A.s[i] + mid, sb: ob.s, ha: (hi - lo) / 2 + wb / 2, hb: (hi - lo) / 2 + wa / 2, at, along: true });
      }
    }
  }
  return out;
}

// ───────────────────────────── solving ─────────────────────────────

/**
 * Which of two crossing lines the drawing has over (round 136): the job's `stack` ([{ over, under (run ids), at (inches,
 * where they cross) }], read off the plan by the takeoff engine) names the two ducts; the one for the crossing nearest
 * `c.at` (an order with no place: anywhere), within 6 ft of it. -> 'A' | 'B' | null (not said: the heights guess as before)
 */
export function statedOrder(job, byRun, A, B, c) {
  let best = null, bd = Infinity;
  for (const h of job.stack || []) {
    const lo = byRun.get(h.over)?.line, lu = byRun.get(h.under)?.line;
    if (!lo || !lu || lo === lu || !((lo === A && lu === B) || (lo === B && lu === A))) continue;
    const d = h.at && c?.at ? Math.hypot(h.at[0] - c.at[0], h.at[1] - c.at[1]) : 0;
    if (d > 6 * FT || d >= bd) continue;
    bd = d;
    best = lo === A ? 'A' : 'B';
  }
  return best;
}

/**
 * Work out the heights. A new job comes back; `job` is not changed. Runs set by hand stay; boxes on solved lines get
 * their height (`vav.z`). The runs that were solved are marked `zAuto: true`.
 */
export function solveHeights(job0, { standards = {}, all = false, trace = false } = {}) {
  // (round 8) a lined duct at its sheet metal size when the drawings' sizes are clear inside (it is that much deeper
  // under the structure and over the ceiling); the job comes back with its own clear sizes
  const metal = withMetal(job0, standards);
  const job = clone(metal);
  const R = heightRules(job, standards);
  const top0 = R.structure - R.gapS;
  const floor = R.ceiling + R.gapC;
  const { lines, byRun } = linesOf(job, R);
  const runById = new Map(job.runs.map((r) => [r.id, r]));
  // (round 8, B142) where each line's offsets keep off: a branch's tap on it, an air device's collar or spin-in on its
  // side, a tee up or down in it - an offset lands on one only when there is no room anywhere else
  for (const L of lines) L.keep = keepOuts(job, L);
  // which lines are left as they are: a run set by hand, or (not all) one the takeoff gave heights
  for (const L of lines) {
    const runs = L.parts.map((p) => runById.get(p.run));
    const hand = runs.some((r) => r.fixedZ) || !!(L.box && job.vavs.find((v) => v.tag === L.box.tag)?.fixedZ);
    const given = runs.every((r) => r.segs.every((s) => s.z != null) && !r.zAuto);
    L.fixed = hand || (!all && given);
    if (L.fixed) {
      L.fixedZ = L.segs.map((sg) => (sg.box ? null : runById.get(sg.run).segs[sg.i].z ?? R.ceiling + 6 + sg.d / 2));
    }
  }
  // the tree: a branch hangs on the line it taps (at its start or its end), a second discharge on its box's line,
  // a tee's branches on the run that tees
  const joinOf = (r) => {
    for (const [which, e] of [['start', r.start], ['end', r.end]]) {
      if (e.k === 'tap' && e.on && byRun.has(e.on)) return { which, on: byRun.get(e.on).line, at: which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1] };
    }
    if (r.start.k === 'vav_out') {
      const tag = boxAtStart(job, r);
      const L = lines.find((x) => x.box?.tag === tag);
      if (L && byRun.get(r.id)?.line !== L) return { which: 'start', on: L, at: r.pts[0], box: true };
    }
    // (round 7) a dual duct terminal's second inlet - its hot deck's - on its box's line, as a second discharge is
    if (r.end.k === 'vav_in') {
      const tag = boxAtEnd(job, r);
      const L = lines.find((x) => x.box?.tag === tag);
      if (L && byRun.get(r.id)?.line !== L) return { which: 'end', on: L, at: r.pts[r.pts.length - 1], box: true };
    }
    for (const [which, e] of [['start', r.start], ['end', r.end]]) {
      if (e.k !== 'tee') continue;
      const p = which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
      if ((e.with || []).length) {
        // a tee that names its ducts: the biggest of those that tee with this one (no guessing by distance)
        let best = null, ba = sizeArea(r.segs[which === 'start' ? 0 : r.segs.length - 1].size);
        for (const w of e.with) {
          const o = runById.get(w);
          if (!o || !byRun.has(o.id)) continue;
          for (const [ow, oe] of [['start', o.start], ['end', o.end]]) {
            if (oe.k !== 'tee' || !(oe.with || [r.id]).includes(r.id)) continue;
            const a = sizeArea(o.segs[ow === 'start' ? 0 : o.segs.length - 1].size);
            if (a > ba + EPS) { best = o; ba = a; }
          }
        }
        if (best) return { which, on: byRun.get(best.id).line, at: p };
        continue;
      }
      // the run that tees: names this one, else the biggest other tee end within 2 ft
      const named = job.runs.find((o) => o.id !== r.id && [o.start, o.end].some((x) => x.k === 'tee' && (x.with || []).includes(r.id)));
      if (named && !(r.start.with || []).length && !(r.end.with || []).length) return { which, on: byRun.get(named.id).line, at: p };
      let best = null, ba = sizeArea(r.segs[which === 'start' ? 0 : r.segs.length - 1].size);
      for (const o of job.runs) {
        if (o.id === r.id) continue;
        for (const [ow, oe] of [['start', o.start], ['end', o.end]]) {
          if (oe.k !== 'tee') continue;
          const q = ow === 'start' ? o.pts[0] : o.pts[o.pts.length - 1];
          const a = sizeArea(o.segs[ow === 'start' ? 0 : o.segs.length - 1].size);
          if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 2 * FT && a > ba + EPS) { best = o; ba = a; }
        }
      }
      if (best) return { which, on: byRun.get(best.id).line, at: p };
    }
    return null;
  };
  for (const L of lines) {
    // a line's own join: its first run's start, or its last run's end
    const first = runById.get(L.parts[0].run), last = runById.get(L.parts[L.parts.length - 1].run);
    let j = joinOf(first);
    if (j && j.which === 'end' && first !== last) j = null;
    if (!j && last !== first) { const k = joinOf(last); if (k && k.which === 'end') j = k; }
    if (j && j.on !== L) {
      // no loops: a line never hangs on one that hangs on it
      let p = j.on, loop = false;
      for (let n = 0; p && n < 100; n++, p = p.parent?.on) if (p === L) { loop = true; break; }
      if (!loop) { L.parent = { on: j.on, which: j.which, s: j.which === 'start' ? 0 : L.s[L.s.length - 1], sOn: onLine(j.on, j.at).s, box: j.box }; j.on.children.push(L); }
    }
  }
  // the lines from the roots down (a branch's base comes from its main)
  const order = [];
  const seen = new Set();
  const visit = (L) => { if (seen.has(L)) return; seen.add(L); order.push(L); for (const c of L.children) visit(c); };
  for (const L of lines) if (!L.parent) visit(L);
  for (const L of lines) visit(L);

  // the pairs that may cross: not a line and its own branch where the branch meets it
  // (round 136) two lines that tee with each other (a Y, a lateral, a bullhead: the main cut at the branch), where they meet
  const mates = (X, Y, c) => {
    const ids = new Set(Y.parts.map((p) => p.run));
    for (const p of X.parts) {
      const r = runById.get(p.run);
      for (const [w, e] of [['start', r.start], ['end', r.end]]) {
        if (e.k !== 'tee' || !(e.with || []).some((id) => ids.has(id))) continue;
        const q = w === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
        if (Math.hypot(q[0] - c.at[0], q[1] - c.at[1]) < (X.segs[0].w + Y.segs[0].w) / 2 + FT) return true;
      }
    }
    return false;
  };
  const joined = (A, B, c) => {
    if (mates(A, B, c) || mates(B, A, c)) return true;
    for (const [X, Y, sx] of [[A, B, c.sa], [B, A, c.sb]]) {
      if (X.parent?.on === Y && Math.abs(sx - X.parent.s) < (Y.segs[0].w + X.segs[0].w) / 2 + FT) return true;
    }
    // two branches of one main meeting where they both come off it (inside the main's own width)
    if (A.parent && B.parent && A.parent.on === B.parent.on) {
      const P = A.parent.on, o = onLine(P, c.at);
      if (o && o.d <= P.segs[segAt(P, o.s)].w / 2 + 2) return true;
    }
    return false;
  };
  const pairs = [];
  let joinedTrace = null;
  for (let a = 0; a < lines.length; a++) {
    for (let b = a + 1; b < lines.length; b++) {
      const A = lines[a], B = lines[b];
      if (A.fixed && B.fixed) continue;
      for (const c of crossings(A, B)) if (!joined(A, B, c)) pairs.push({ A, B, c }); else if (trace) (joinedTrace ||= []).push(`${A.id}~${B.id}@${c.at.map(Math.round)}`);
    }
  }

  const report = { lines: lines.length, crossings: pairs.length, drops: 0, stuck: [], heights: { ceiling: R.ceiling, structure: R.structure } };
  if (trace) report.joined = joinedTrace || [];
  // a line's offsets are as long as its biggest round / oval duct's elbows make them (a rectangular line: the slope)
  const bendSize = (L) => {
    let best = null;
    for (const g of L.segs) if (g.shape === 'round' || g.shape === 'oval') { const s = g.size || { shape: g.shape, w: g.w, d: g.d }; if (!best || acrossBend(s) > acrossBend(best)) best = s; }
    return best;
  };
  const offLen = (dz, L) => offsetLength(dz, R.offsetDeg, L ? bendSize(L) : null, R.roundR);
  // (round 136) a branch tapped on its main's top or bottom: leaves up or down from the main's face, the collar and the
  // turn between (a rise: collar + the elbow's radius from the face to the branch's centerline)
  const faceOfLine = (L) => {
    if (!L.parent || L.parent.box) return null;
    const run = runById.get(L.parts[L.parent.which === 'start' ? 0 : L.parts.length - 1].run);
    const e = run?.[L.parent.which];
    return e?.k === 'tap' && (e.face === 'top' || e.face === 'bottom') && !L.align ? e.face : null;
  };
  // the cosine of a tap's angle round a round main (null: a plain top, bottom or side)
  const angleNz = (L) => {
    const run = runById.get(L.parts[L.parent.which === 'start' ? 0 : L.parts.length - 1].run);
    const e = run?.[L.parent.which];
    const a = e?.angle;
    if (!Number.isFinite(a) || L.parent.box || L.parent.on.segs[segAt(L.parent.on, L.parent.sOn)]?.shape !== 'round') return null;
    const c = Math.cos(((a % 360) * Math.PI) / 180);
    return a % 180 !== 0 && Math.abs(c) >= 0.3 ? c : null;
  };
  const segOf = (L) => L.segs[L.parent.which === 'start' ? 0 : L.segs.length - 1];
  const riseOf = (L) => {
    const g = segOf(L), d = g.shape === 'round' ? g.w : g.d;
    return R.collar + Math.max((g.shape === 'round' ? R.roundR : R.rectR) * d, d / 2 + 1);
  };
  // a main with branches on its top is lowered by what they need above it (they stay under the structure)
  const roomAbove = (L) => {
    let need = 0;
    for (const c of L.children) if (!c.fixed && faceOfLine(c) === 'top') need = Math.max(need, riseOf(c) + segOf(c).d / 2);
    return need;
  };
  // each line's base (its top), from the roots down: tight under the structure, or flush with its main where it taps
  const setBases = () => {
    for (const L of order) {
      if (L.fixed) continue;
      const face = faceOfLine(L);
      if (face) {
        const b = bandAt(L.parent.on, L.parent.sOn, job);
        const g = segOf(L);
        L.base = face === 'top' ? b.top + riseOf(L) + g.d / 2 : b.bottom - riseOf(L) + g.d / 2;
        // (a tap angled round a round main leaves along that radius: its collar meets the main there)
        const nz = angleNz(L);
        if (nz != null) { const mz = b.z, Rm = (b.top - b.bottom) / 2, Bz = mz + nz * Rm; L.base = Bz + (nz > 0 ? 1 : -1) * riseOf(L) + g.d / 2; }
        L.startZone = null; L.endZone = null;
        L.base = Math.min(L.base, top0 - roomAbove(L));
        L.placed = placeLine(L);
        continue;
      }
      if (L.parent && !L.parent.box) {
        const P = L.parent.on;
        const b = bandAt(P, L.parent.sOn, job);
        const k = L.parent.which === 'start' ? 0 : L.segs.length - 1;
        // flush with the main's top (a box line: its box tight up, so its tap end may need an offset to land)
        L.base = L.align ? top0 : b.top;
        L.base = Math.min(L.base, top0 - roomAbove(L));
        const want = L.base - eff(L, L.segs[k].d) / 2;
        const room = (b.top - b.bottom - L.segs[k].d) / 2;
        // a branch no deeper than its main lands on its side; a deeper one (the plan's sizes) hangs flush from its top
        const zFit = room >= 0 ? Math.max(b.z - room, Math.min(b.z + room, want)) : Math.min(want, b.top - L.segs[k].d / 2);
        const fitTop = Math.min(top0, zFit + eff(L, L.segs[k].d) / 2);
        const zone = Math.abs(zFit - want) > 0.25 ? { top: fitTop } : null;
        const reach = R.collar + 6 + offLen(want - zFit, L) / 2;
        if (L.parent.which === 'start') { L.startZone = zone ? { s0: 0, s1: Math.min(L.s[L.s.length - 1], reach), ...zone } : null; L.endZone = null; }
        else { L.endZone = zone ? { s0: Math.max(0, L.s[L.s.length - 1] - reach), s1: L.s[L.s.length - 1], ...zone } : null; L.startZone = null; }
      } else if (L.parent?.box) {
        // a second discharge: flush with its box's top
        L.base = L.parent.on.fixed ? bandAt(L.parent.on, L.parent.sOn, job).top : refTop(L.parent.on, L.parent.sOn);
      } else L.base = top0 - roomAbove(L);
      L.placed = placeLine(L);
    }
  };
  const turnT = corners(lines, R);
  // (round 7) a line's end at an air device: a drop to its grille or diffuser, or a cap or open end its device is fed at
  // (a runout's flex on its end, a spin-in in its end)
  const atDevice = (r, which) => {
    const e = r?.[which];
    if (!e) return false;
    if (e.k === 'drop') return !!e.grille;
    if (e.k !== 'cap' && e.k !== 'open') return false;
    const p = which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
    return (job.terminals || []).some((t) => t.feed?.run === r.id && (t.feed.atEnd === which || (!(t.feed.path || []).length && Array.isArray(t.feed.tap) && Math.hypot(t.feed.tap[0] - p[0], t.feed.tap[1] - p[1]) < 12)));
  };
  // a line's drops (and the fit of its tap) as they will be built: where each offset can go
  const placeLine = (L) => {
    const total = L.s[L.s.length - 1];
    const zones = (L.zones || []).map((z) => ({ ...z }));
    // (round 7) a line ending at an air device stays down after its last drop on to it (and before its first, from a
    // device at its start): no offset back up only to come down to the ceiling again - a runout under a main climbed
    // back and the list had an offset more for each
    if (zones.length && !L.box) {
      const first = runById.get(L.parts[0]?.run), last = runById.get(L.parts[L.parts.length - 1]?.run);
      // (not a tap's fit: the base stays where it was - a crossing still measures the line at its base)
      if (atDevice(last, 'end')) zones[zones.length - 1].toDev = true;
      if (atDevice(first, 'start')) zones[0].fromDev = true;
    }
    // (round 8, B151) a branch that has to come down for a crossing lands that low on its main's side when it fits there
    // - no offset right after its tap (a 6Ø runout tapped flush with a plenum's top had to drop 1'-4" in 2'-2")
    if (zones.length && L.parent && !L.parent.box && !L.align) {
      const P = L.parent.on, b = bandAt(P, L.parent.sOn, job);
      const atStart = L.parent.which === 'start';
      const z = atStart ? zones[0] : zones[zones.length - 1];
      const d = L.segs[atStart ? 0 : L.segs.length - 1].d;
      // (down from its tap, not part of its base: a crossing still measures it at its base - landStart / landEnd)
      if (z.top <= b.top + EPS && z.top - d >= b.bottom - EPS) { if (atStart) z.landStart = true; else z.landEnd = true; }
    }
    if (L.startZone) zones.push({ ...L.startZone, start: true });
    if (L.endZone) zones.push({ ...L.endZone, end: true });
    zones.sort((p, q) => p.s0 - q.s0);
    const placed = [];
    for (const z of zones) {
      const need = offLen(L.base - z.top, L);
      const a = z.start || z.fromDev || z.landStart ? 0 : placeDown(L, turnT, z.s0 - need / 2 - 1, need, z.s0);
      const b = z.end || z.toDev || z.landEnd ? total : placeUp(L, turnT, z.s1 + need / 2 + 1, need, z.s1);
      const prev = placed[placed.length - 1];
      if (prev && a < prev.b + 6) { prev.b = Math.max(prev.b, b); prev.top = Math.min(prev.top, z.top); prev.fit = prev.fit && (z.start || z.end); continue; }
      placed.push({ a, b, top: z.top, fit: !!(z.start || z.end) });
    }
    // never into the ceiling: a drop that reaches a deeper size than the crossing had stops at the ceiling
    for (const p of placed) {
      let deep = 0;
      for (let k = 0; k < L.segs.length; k++) if (L.s[k + 1] > p.a + EPS && L.s[k] < p.b - EPS) deep = Math.max(deep, eff(L, L.segs[k].d) / 2 + L.segs[k].d / 2);
      if (p.top - deep < floor) p.top = floor + deep;
    }
    return placed;
  };
  for (const L of lines) L.zones = [];
  setBases();
  // crossing by crossing: the smaller line drops under the bigger (a few passes: a drop can make another)
  for (let pass = 0; pass < 6; pass++) {
    const want = new Map();   // line -> [{ s0, s1, top }]
    report.stuck = [];
    for (const pr of pairs) {
      const { A, B, c } = pr;
      const ka = segAt(A, c.sa), kb = segAt(B, c.sb);
      const aa = A.segs[ka].area, ab = B.segs[kb].area;
      // who stays: one set by hand, else the bigger here, else the one nearer the unit, else the longer
      let stay = aa > ab + EPS ? 'A' : ab > aa + EPS ? 'B' : (A.parent ? 1 : 0) < (B.parent ? 1 : 0) ? 'A' : (B.parent ? 1 : 0) < (A.parent ? 1 : 0) ? 'B' : A.s[A.s.length - 1] >= B.s[B.s.length - 1] ? 'A' : 'B';
      // no room under it: the bigger one goes under the smaller instead (the smaller goes over), once tried
      if (pr.swapped) stay = stay === 'A' ? 'B' : 'A';
      if (A.fixed) stay = 'A';
      if (B.fixed) stay = 'B';
      // (round 136) the order the drawing shows - over / under as drawn, or a note's heights - is kept, not guessed
      const said = A.fixed || B.fixed ? null : statedOrder(job, byRun, A, B, c);
      if (said) stay = said;
      const tryDrop = (stayA) => {
        const [S, D, ss, sd, hs, hd] = stayA ? [A, B, c.sa, c.sb, c.ha, c.hb] : [B, A, c.sb, c.sa, c.hb, c.ha];
        // the one that drops is measured at its base (its own drops would make it look clear)
        const bs = bandOver(S, ss - hs, ss + hs, job), bd = bandOver(D, sd - hd, sd + hd, job, true);
        if (trace) (report.trace ||= []).push({ pass, stay: S.id, dip: D.id, at: c.at.map(Math.round), bs: [bs.bottom, bs.top], bd: [bd.bottom, bd.top] });
        // clear already: one over the other
        if (bd.top <= bs.bottom - R.between + 0.25 || bd.bottom >= bs.top + R.between - 0.25) return 'clear';
        const depth = bd.top - bd.bottom;
        const top = bs.bottom - R.between;
        if (top - depth < floor - 0.25) return null;
        // near a turn of the one that stays, its elbow's sweep reaches past its straight lines: room for it too
        const T = turnT.get(S);
        let pad = 2;
        for (let k = 1; k < S.path.length - 1; k++) if (T[k] > 0 && Math.abs(ss - S.s[k]) < T[k] + S.segs[k - 1].w) pad = Math.max(pad, 2 + S.segs[k - 1].w / 2);
        if (!want.has(D)) want.set(D, []);
        want.get(D).push({ s0: sd - hd - pad, s1: sd + hd + pad, top: top + (eff(D, depth) - depth) / 2 });
        return 'drop';
      };
      if (tryDrop(stay === 'A')) continue;
      const other = stay === 'A' ? B : A;
      if (!said && !other.fixed && tryDrop(stay !== 'A')) { pr.swapped = !pr.swapped; continue; }
      const [S, D] = stay === 'A' ? [A, B] : [B, A];
      report.stuck.push({ a: S.id, b: D.id, at: c.at, why: said ? `no room for ${D.id} under ${S.id}, which the drawing has over it` : `no room for ${D.id} under ${S.id} (nor ${S.id} under ${D.id})` });
    }
    // the drops each line needs, merged (two drops close together are one)
    let changed = false;
    for (const L of lines) {
      if (L.fixed) continue;
      const list = (want.get(L) || []).sort((p, q) => p.s0 - q.s0);
      const merged = [];
      for (const z of list) {
        const prev = merged[merged.length - 1];
        const gap = prev ? z.s0 - prev.s1 : Infinity;
        const need = prev ? offLen(L.base - Math.min(prev.top, z.top), L) : 0;
        if (prev && gap < 2 * need + 2 * FT) { prev.s1 = Math.max(prev.s1, z.s1); prev.top = Math.min(prev.top, z.top); } else merged.push({ ...z });
      }
      const sig = JSON.stringify(merged.map((z) => [Math.round(z.s0), Math.round(z.s1), Math.round(z.top * 4)]));
      if (sig !== L.zoneSig) { changed = true; L.zoneSig = sig; L.zones = merged; }
    }
    setBases();
    if (!changed && pass) break;
  }

  // ── write the heights back: drop and rise points as vertices, a height per segment ──
  for (const L of order) {
    if (L.fixed) continue;
    const total = L.s[L.s.length - 1];
    for (const p of L.placed) if (!(p.a <= EPS && p.b >= total - EPS)) report.drops += 1;
    writeLine(job, L, runById, R);
  }
  for (const r of job.runs) if (!r.fixedZ && byRun.get(r.id) && !byRun.get(r.id).line.fixed) r.zAuto = true;
  job.heights = { ...job.heights, ceiling: job.heights?.ceiling ?? (job.heights?.exposed ? null : R.ceiling), structure: job.heights?.structure ?? R.structure };
  if (metal !== job0) for (const r of job.runs) r.segs = r.segs.map((sg) => { if (!sg.clear) return sg; const { clear, ...rest } = sg; return { ...rest, size: clear }; });
  // (round 136) a vertical offset drawn on a round run (the ")("): the step after the heights are solved (vertoff.js)
  applyVertOffsets(job, report);
  return { job, report };
}

/** The turn at each vertex of each line (how far an elbow reaches back along the duct). -> Map(line -> [T]) */
function corners(lines, R) {
  const out = new Map();
  for (const L of lines) {
    const T = new Array(L.path.length).fill(0);
    for (let k = 1; k < L.path.length - 1; k++) {
      const a = L.path[k - 1], b = L.path[k], c = L.path[k + 1];
      const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
      const lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
      if (lu < EPS || lv < EPS) continue;
      const cos = Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv)));
      const th = Math.acos(cos);
      if (th < 0.02) continue;
      const sg = L.segs[k - 1];
      const Rr = Math.max((sg.shape === 'round' ? R.roundR : R.rectR) * sg.w, sg.w / 2 + 1);
      T[k] = Math.min(Rr * Math.tan(th / 2), lu / 2, lv / 2);
    }
    // the box's casing: nothing can change height inside it
    out.set(L, T);
  }
  return out;
}

/** Room for an offset straddling arc length s in the segment k of a line: [lo, hi] (or null). */
function roomIn(L, T, k, need) {
  if (L.segs[k].box) return null;
  const lo = L.s[k] + T[k] + need / 2 + 3 + (k === 0 ? 3 : 0);
  const hi = L.s[k + 1] - T[k + 1] - need / 2 - 3 - (k === L.segs.length - 1 ? 3 : 0);
  return hi >= lo ? [lo, hi] : null;
}
/** Where a drop can start so the duct is down by `by`: at or before s (a vertex of its own, or a turn). */
function placeDown(L, turnT, s, need, by) {
  // (round 8, B142) off its taps, collars and tees when there is room for it anywhere before; else as it always went
  const at = placeDownIn(L, turnT, s, need, by, L.keep || []);
  return at != null ? at : placeDownIn(L, turnT, s, need, by, []) ?? 0;
}
function placeDownIn(L, turnT, s, need, by, keep) {
  const T = turnT.get(L);
  // the latest centre at or before c within [lo, hi] whose offset [c - need / 2, c + need / 2] keeps off them all
  const clear = (c, lo) => {
    for (let n = 0; n < 50 && c >= lo - EPS; n++) {
      const hit = keep.find(([k0, k1]) => c - need / 2 < k1 && c + need / 2 > k0);
      if (!hit) return c;
      c = hit[0] - need / 2 - 0.01;
    }
    return null;
  };
  const s0 = s;
  for (let k = segAt(L, Math.max(0, s)); k >= 0; k--) {
    const room = roomIn(L, T, k, need);
    if (room && s >= room[0]) { const c = clear(Math.min(s, room[1]), room[0]); if (c != null) return c; }
    else if (room && k < segAt(L, Math.max(0, s0))) { const c = clear(room[1], room[0]); if (c != null) return c; }
    // the turn at the segment's start: the offset right after the elbow
    if (k > 0 && !L.segs[k].box && !L.segs[k - 1].box && L.s[k] + T[k] + need <= by + 0.5 && !keep.some(([k0, k1]) => L.s[k] + T[k] < k1 && L.s[k] + T[k] + need > k0)) return L.s[k];
    s = L.s[k];
  }
  return keep.length ? null : 0;
}
/** Where a rise can end so the duct is down until `until`: at or after s. */
function placeUp(L, turnT, s, need, until) {
  const at = placeUpIn(L, turnT, s, need, until, L.keep || []);
  return at != null ? at : placeUpIn(L, turnT, s, need, until, []) ?? L.s[L.segs.length];
}
function placeUpIn(L, turnT, s, need, until, keep) {
  const T = turnT.get(L);
  const n = L.segs.length;
  const total = L.s[n];
  // the earliest centre at or after c within [lo, hi] whose offset keeps off them all
  const clear = (c, hi) => {
    for (let m = 0; m < 50 && c <= hi + EPS; m++) {
      const hit = keep.find(([k0, k1]) => c - need / 2 < k1 && c + need / 2 > k0);
      if (!hit) return c;
      c = hit[1] + need / 2 + 0.01;
    }
    return null;
  };
  for (let k = segAt(L, Math.min(total, s)); k < n; k++) {
    const room = roomIn(L, T, k, need);
    if (room && s <= room[1]) { const c = clear(Math.max(s, room[0]), room[1]); if (c != null) return c; }
    // the turn at the segment's end: the offset right after the elbow (in the next segment)
    if (k < n - 1 && !L.segs[k].box && !L.segs[k + 1].box && L.s[k + 1] - T[k + 1] >= until - 0.5 && !keep.some(([k0, k1]) => L.s[k + 1] + T[k + 1] < k1 && L.s[k + 1] + T[k + 1] + need > k0)) return L.s[k + 1];
    s = L.s[k + 1];
  }
  return keep.length ? null : total;
}

/**
 * (round 8, B142) Where a line's offsets keep off, as arc length stretches [s0, s1]: each branch tapped on it (its
 * width and 3" each side), each air device's collar or spin-in on its side (its neck), each tee up or down in it.
 */
function keepOuts(job, L) {
  const ids = new Set(L.parts.map((p) => p.run));
  if (!ids.size) return [];
  const out = [];
  const add = (p, half) => {
    if (!Array.isArray(p)) return;
    const o = onLine(L, p);
    if (o && o.d < 60) out.push([o.s - half - 3, o.s + half + 3]);
  };
  const neckOf = (tag) => {
    const t = (job.terminals || []).find((x) => x.tag === tag);
    const n = t?.neck || job.types?.[t?.type]?.neck;
    return n?.w || 10;
  };
  for (const o of job.runs) {
    for (const w of ['start', 'end']) {
      const e = o[w];
      if (e?.k !== 'tap' || !ids.has(e.on)) continue;
      const sz = o.segs[w === 'start' ? 0 : o.segs.length - 1]?.size;
      add(w === 'start' ? o.pts[0] : o.pts[o.pts.length - 1], (sz?.w || 10) / 2);
    }
  }
  for (const c of job.collars || []) if (ids.has(c.run)) add(c.xy, neckOf(c.grille) / 2);
  for (const t of job.terminals || []) if (t.feed && ids.has(t.feed.run) && !t.feed.atEnd) add(t.feed.tap, neckOf(t.tag) / 2);
  for (const r of job.runs) {
    if (!ids.has(r.id)) continue;
    for (const ac of r.acc || []) if (RISING.has(ac.type)) add(ac.xy, (ac.len || 12) / 2);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** A line's drops into its runs: vertices where a drop or rise starts, then a height for every segment. */
function writeLine(job, L, runById, R) {
  const cuts = [];
  for (const p of L.placed) { cuts.push(p.a); cuts.push(p.b); }
  const total = L.s[L.s.length - 1];
  const topAt = (s) => { for (const p of L.placed) if (s > p.a + EPS && s < p.b - EPS) return p.top; return L.base; };
  // each run of the line: its own arc length range in the path
  for (const part of L.parts) {
    const r = runById.get(part.run);
    const s0 = L.s[part.from];
    // new vertices inside the run's segments (not on a vertex already there)
    const pts = [], segs = [];
    for (let i = 0; i < r.segs.length; i++) {
      pts.push(r.pts[i]);
      const a = L.s[part.from + i], b = L.s[part.from + i + 1];
      const inside = cuts.filter((c) => c > a + 1 && c < b - 1).sort((x, y) => x - y);
      const pa = r.pts[i], pb = r.pts[i + 1];
      let last = a;
      for (const c of inside) {
        const t = (c - a) / Math.max(EPS, b - a);
        segs.push({ ...r.segs[i], size: { ...r.segs[i].size }, _a: last, _b: c });
        pts.push([pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]);
        last = c;
      }
      segs.push({ ...r.segs[i], size: { ...r.segs[i].size }, _a: last, _b: b });
    }
    pts.push(r.pts[r.pts.length - 1]);
    // vertex indices after the inserted ones (fittings set on a vertex keep their vertex)
    if (r.fit) {
      const map = {};
      let k = 0;
      for (let i = 0; i < pts.length; i++) {
        const j = r.pts.findIndex((q, n) => n >= k && q === pts[i]);
        if (j >= 0) { if (r.fit[j]) map[i] = r.fit[j]; k = j; }
      }
      r.fit = map;
    }
    r.pts = pts.map((p) => p.slice());
    r.segs = segs.map((sg) => {
      const mid = (sg._a + sg._b) / 2;
      const top = topAt(mid);
      const z = top - eff(L, sg.size.d) / 2;
      // (its wall goes with it: double wall, lined - and, round 8, a lined piece's own liner and its clear size)
      return { size: sg.size, z: Math.round(z * 16) / 16, ...(sg.wall ? { wall: sg.wall } : {}), ...(sg.liner > 0 ? { liner: sg.liner } : {}), ...(sg.clear ? { clear: sg.clear } : {}) };
    });
    void s0; void total;
  }
  if (L.box) {
    const v = job.vavs.find((x) => x.tag === L.box.tag);
    if (v) {
      // the casing's middle
      const k = L.segs.findIndex((sg) => sg.box);
      const mid = k >= 0 ? (L.s[k] + L.s[k + 1]) / 2 : 0;
      const top = k >= 0 ? topAt(mid) : L.base;
      v.z = Math.round((top - L.align / 2) * 16) / 16;
      v.zAuto = true;
    }
  }
}
