// What a plan's ducts are, beyond straights and elbows (pure, Node-tested): the fittings the reader sends to TAKEOFF as
// that fitting - a pants / Y (one duct split into two legs), a bullhead tee (a duct ending on the side of a duct no
// wider than it, both ways), a lateral (a branch leaning into its main) - and which of two ducts that cross is on top.
//
// Everything here works on the design the reader hands over (designTakeoff's runs: points in feet, sizes in inches, ends
// `{ k: 'tee', with: [ids] }` for a fitting of three ducts' ends), after the links have been read, so it adds to
// exports.js only calls to `splitsOfDesign`, `crossOrder` and `elevNotes`.
//
//   splitsOfDesign(runs, { ppf? })   pants / Y, bullhead, lateral: runs changed in place (runs added), -> { made: [kind...] }
//   crossOrder({ plan, runs, toFt })  -> { stack: [{ over, under, at (feet), by }], flags: [text], unclear: [ids] }
//   elevNotes(lines)                  the "BOD 10'-6\"" / "TOD 11'-0\"" notes of a view: [{ kind, z (inches), x, y, text }]
//
// What a drawing shows (ground truth 11): the duct drawn on top is over; short fine lines across a duct (or dashed
// walls) mean the duct they belong to passes UNDER it; a bottom / top of duct note says its height; nothing of the
// kind: not guessed, flagged.

const r2 = (v) => Math.round(v * 100) / 100;
const unit = (v) => { const L = Math.hypot(v[0], v[1]) || 1; return [v[0] / L, v[1] / L]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const DEG = Math.PI / 180;
const widthOf = (s) => (s ? s[0] : 8);

function bboxOf(r) {
  const xs = r.pts.map((p) => p[0]), ys = r.pts.map((p) => p[1]);
  r.bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => Math.round(v * 10) / 10);
}
const sizeKey = (s) => (s ? `${s.shape || ''}${s[0]}x${s[1]}` : '');
function freshId(runs, base, avoid = []) {
  let id = `${base}b`;
  for (let n = 2; runs.some((q) => q.id === id) || avoid.includes(id); n++) id = `${base}b${n}`;
  return id;
}
/** A design size's shape: [dia] round, [w, d, 'o'] flat oval, [w, d] rectangular. */
const shapeOfSize = (s) => (!Array.isArray(s) ? null : s.length === 1 ? 'round' : s[2] === 'o' ? 'oval' : 'rect');
const depthOf = (s) => (s ? (s.length === 1 ? s[0] : s[1]) : 8);

/** Run `r`'s size at its end (`start` | `end`), as the design writes it: an array [w, d, shape?]. */
const sizeAtEnd = (r, which) => r.sizes[which === 'start' ? 0 : r.sizes.length - 1];
/** The unit vector leaving a run's end along the run (away from the end's point). */
const outOf = (r, which) => {
  const n = r.pts.length;
  const P = which === 'start' ? r.pts[0] : r.pts[n - 1], Q = which === 'start' ? r.pts[1] : r.pts[n - 2];
  return unit(sub(Q, P));
};
const endPt = (r, which) => (which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1]);

/** A copy of run `r` carrying only pieces [i0 .. i1) of it (points i0..i1), ends given. */
function slice(r, id, i0, i1, start, end) {
  const out = { ...r, id, pts: r.pts.slice(i0, i1 + 1), sizes: r.sizes.slice(i0, i1), start, end };
  if (r.zs?.length) out.zs = r.zs.slice(i0, i1);
  if (Array.isArray(r.walls)) out.walls = r.walls.slice(i0, i1);
  delete out.acc;
  bboxOf(out);
  return out;
}

// ───────────────────────────── pants, Y, bullhead, lateral ─────────────────────────────

/** The fitting a split of this shape is: pants / Y of the main's shape. */
const SPLIT_JT = { rect: 'rect_pants', round: 'round_y_branch', oval: 'oval_y_branch' };
const shapeKeyOf = (s) => { const sh = shapeOfSize(s); return sh === 'round' ? 'round' : sh === 'oval' ? 'oval' : 'rect'; };

/** A run turned round (its points and sizes reversed, its ends swapped). */
function turnedRun(r) {
  const t = { ...r, pts: r.pts.slice().reverse(), sizes: r.sizes.slice().reverse(), start: r.end, end: r.start };
  if (Array.isArray(r.walls)) t.walls = r.walls.slice().reverse();
  if (r.zs?.length) t.zs = r.zs.slice().reverse();
  return t;
}
/** What stood on run `from` (its taps, its accessories, tee ends naming it) goes to the part of it nearest each. */
function handOver(runs, from, parts) {
  const dist = (R, p) => Math.min(...R.pts.slice(1).map((q, i) => { const a0 = R.pts[i], vx = q[0] - a0[0], vy = q[1] - a0[1], l2 = vx * vx + vy * vy || 1; const t = Math.max(0, Math.min(1, ((p[0] - a0[0]) * vx + (p[1] - a0[1]) * vy) / l2)); return Math.hypot(p[0] - a0[0] - t * vx, p[1] - a0[1] - t * vy); }));
  const nearest = (p) => parts.slice().sort((a, b) => dist(a, p) - dist(b, p))[0];
  if (from.acc?.length) { for (const x of from.acc) (nearest(x.xy).acc ||= []).push(x); }
  for (const q of runs) {
    if (parts.includes(q)) continue;
    for (const qw of ['start', 'end']) {
      if (q[qw]?.k === 'tap' && q[qw].on === from.id) q[qw] = { ...q[qw], on: nearest(endPt(q, qw)).id };
      else if (q[qw]?.k === 'tee' && (q[qw].with || []).includes(from.id)) {
        // (a run that tees with it now tees with the part that has the end it met)
        const p = endPt(q, qw);
        q[qw] = { ...q[qw], with: q[qw].with.map((v) => (v === from.id ? nearest(p).id : v)) };
      }
    }
  }
}

/**
 * Make one tee of three runs' ends at point V: `main` (a run ending at V), `legs` (two runs starting at V). Ends are
 * written, the fitting `jt` on all of them.
 */
function joinAt(main, legs, V, jt) {
  const ids = legs.map((l) => l.id);
  main[main.__w || 'end'] = { k: 'tee', with: ids.slice(), jt };
  legs.forEach((l, i) => { l.start = { k: 'tee', with: [main.id, ids[1 - i]], jt }; l.pts[0] = V.slice(); bboxOf(l); });
  main.pts[main.__w === 'start' ? 0 : main.pts.length - 1] = V.slice();
  bboxOf(main);
}

/**
 * A duct split into two legs - pants, a Y, a wye. The reader reads it as loose ends and a corner, one of two ways: the
 * main's end free (open or capped) and the two legs one run turning a corner on the main's axis (their centre lines
 * cross there), or the main running on into one leg round a corner with the other leg a run of its own starting there.
 * Both legs lean forward off the main's axis, one each way, 12 to 75 degrees. Made a tee of three ducts' ends (main, leg,
 * leg) of the pants / Y fitting of the main's shape.
 */
function pantsOf(runs, made) {
  // (1) the main's end free, the legs one run turning a corner on its axis
  for (const M of [...runs]) {
    for (const w of ['start', 'end']) {
      const e = M[w];
      if (!e || (e.k !== 'open' && e.k !== 'cap') || e.existing || M.pts.length < 2) continue;
      const P = endPt(M, w), d2 = unit(sub(endPt(M, w), w === 'start' ? M.pts[1] : M.pts[M.pts.length - 2]));
      const wm = widthOf(sizeAtEnd(M, w));
      let hit = null;
      for (const L of runs) {
        if (L === M || L.pts.length < 3 || (L.zs && L.zs.length)) continue;
        for (let k = 1; k < L.pts.length - 1 && !hit; k++) {
          const rel = sub(L.pts[k], P);
          const ahead = dot(rel, d2), side = Math.abs(dot(rel, [-d2[1], d2[0]]));
          if (side > Math.max(0.35, wm / 24) || ahead > Math.max(1, wm / 12) || ahead < -Math.max(2, 1.2 * wm / 12 + 1)) continue;
          const a = unit(sub(L.pts[k - 1], L.pts[k])), b = unit(sub(L.pts[k + 1], L.pts[k]));
          if (!leansApart(a, b, d2)) continue;
          if (widthOf(L.sizes[k - 1]) > wm + 1 || widthOf(L.sizes[k]) > wm + 1) continue;
          hit = { L, k };
        }
        if (hit) break;
      }
      if (!hit) continue;
      const { L, k } = hit;
      const idA = freshId(runs, L.id), idB = freshId(runs, L.id, [idA]);
      const jt = { type: SPLIT_JT[shapeKeyOf(sizeAtEnd(M, w))] };
      // leg A: the corner back to L's start (turned round: it runs away from the corner); leg B: on to L's end
      const A = turnedRun(slice(L, idA, 0, k, L.start, L.end));
      A.end = L.start; A.id = idA;
      const B = slice(L, idB, k, L.pts.length - 1, L.start, L.end);
      B.end = L.end; B.id = idB;
      M.__w = w;
      joinAt(M, [A, B], P, jt);
      delete M.__w;
      handOver(runs, L, [A, B]);
      runs.splice(runs.indexOf(L), 1, A, B);
      made.push(shapeKeyOf(sizeAtEnd(M, w)) === 'rect' ? 'pants' : 'wye');
    }
  }
  // (2) the main running on into one leg round a corner, the other leg a run starting (loose) at that corner
  for (const X of [...runs]) {
    if (X.pts.length < 3 || (X.zs && X.zs.length)) continue;
    for (let k = 1; k < X.pts.length - 1; k++) {
      const V = X.pts[k];
      const din = unit(sub(V, X.pts[k - 1])), outA = unit(sub(X.pts[k + 1], V));
      if (dot(din, outA) > Math.cos(12 * DEG) || dot(din, outA) < Math.cos(75 * DEG)) continue;
      const wM = widthOf(X.sizes[k - 1]), wA = widthOf(X.sizes[k]);
      if (wA > wM + 1) continue;
      let hit = null;
      for (const Y of runs) {
        if (Y === X || (Y.zs && Y.zs.length)) continue;
        for (const yw of ['start', 'end']) {
          const ye = Y[yw];
          if (!ye || (ye.k !== 'open' && ye.k !== 'cap') || ye.existing) continue;
          const Q = endPt(Y, yw);
          if (Math.hypot(Q[0] - V[0], Q[1] - V[1]) > Math.max(0.6, 0.9 * wM / 12)) continue;
          const outB = outOf(Y, yw);
          if (!leansApart(outA, outB, [din[0], din[1]]) || widthOf(sizeAtEnd(Y, yw)) > wM + 1) continue;
          hit = { Y, yw };
          break;
        }
        if (hit) break;
      }
      if (!hit) continue;
      const { Y, yw } = hit;
      const idA = freshId(runs, X.id);
      const jt = { type: SPLIT_JT[shapeKeyOf(X.sizes[k - 1])] };
      const main = slice(X, X.id, 0, k, X.start, X.end);
      const A = slice(X, idA, k, X.pts.length - 1, X.start, X.end);
      A.end = X.end;
      const B = yw === 'start' ? Y : turnedRun(Y);
      main.__w = 'end';
      joinAt(main, [A, B], V, jt);
      delete main.__w;
      handOver(runs, X, [main, A]);
      runs.splice(runs.indexOf(X), 1, main, A);
      made.push(shapeKeyOf(X.sizes[k - 1]) === 'rect' ? 'pants' : 'wye');
      if (yw === 'end') runs.splice(runs.indexOf(Y), 1, B);
      break;
    }
  }
}
/** Two unit vectors a, b leaving a point lean forward off `fwd` (12 to 75 degrees), one to each side of it. */
function leansApart(a, b, fwd) {
  const da = dot(a, fwd), db = dot(b, fwd);
  if (da < Math.cos(75 * DEG) || db < Math.cos(75 * DEG) || da > Math.cos(12 * DEG) || db > Math.cos(12 * DEG)) return false;
  const sa = Math.sign(dot(a, [-fwd[1], fwd[0]])), sb = Math.sign(dot(b, [-fwd[1], fwd[0]]));
  return !!sa && sa !== sb;
}

/**
 * A bullhead tee: a duct M ends (open or capped) at the middle of the side of a duct X that is no wider than it, X going
 * on both ways, square to M. A tap collar on the side of a duct narrower than the duct tapping it is no tap (the shop
 * makes a tee: the duct M feeds both ways). X is cut at M's axis into two runs and the three ends make one tee.
 */
function bullheadOf(runs, made) {
  for (const M of [...runs]) {
    for (const w of ['start', 'end']) {
      const e = M[w];
      if (!e || (e.k !== 'open' && e.k !== 'cap') || e.existing || M.pts.length < 2) continue;
      const P = endPt(M, w), d = outOf(M, w), toward = [-d[0], -d[1]];
      const sm = sizeAtEnd(M, w), wm = widthOf(sm);
      for (const X of runs) {
        if (X === M || (X.zs && X.zs.length)) continue;
        for (let i = 0; i < X.pts.length - 1; i++) {
          const a = X.pts[i], b = X.pts[i + 1];
          const ax = unit(sub(b, a)), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (L < 1 || Math.abs(dot(ax, toward)) > 0.2) continue; // M runs square into it
          const sx = X.sizes[i], wx = widthOf(sx);
          // M no narrower than X (a duct wider than the one it meets is the feeder), same family (no round collar)
          if (wm < wx - 0.5 || shapeKeyOf(sm) !== shapeKeyOf(sx)) continue;
          const nrm = [-ax[1], ax[0]];
          const off = dot(sub(P, a), nrm), along = dot(sub(P, a), ax);
          // M's end on X's near side (within its half width + a little), its axis through X
          if (Math.abs(Math.abs(off) - wx / 24) > Math.max(0.6, wx / 48 + 0.3) || Math.sign(off) * dot(toward, nrm) > -0.8) continue;
          // X carries on both ways: M's axis well inside it
          if (along < wm / 24 + 0.5 || along > L - wm / 24 - 0.5) continue;
          const C = [a[0] + ax[0] * along, a[1] + ax[1] * along];
          const idA = freshId(runs, X.id), idB = freshId(runs, X.id, [idA]);
          const jt = { type: shapeKeyOf(sm) === 'round' ? 'round_tee' : shapeKeyOf(sm) === 'oval' ? 'oval_tee' : 'tee_rect' };
          const A = slice(X, idA, 0, i + 1, X.start, { k: 'tee', with: [M.id, idB], jt });
          A.pts[A.pts.length - 1] = C.slice();
          const B = slice(X, idB, i, X.pts.length, { k: 'tee', with: [M.id, idA], jt }, X.end);
          B.pts[0] = C.slice();
          bboxOf(A); bboxOf(B);
          M[w] = { k: 'tee', with: [idA, idB], jt };
          M.pts[w === 'start' ? 0 : M.pts.length - 1] = C.slice();
          bboxOf(M);
          const nearest = (p) => {
            const dist = (R) => Math.min(...R.pts.slice(1).map((q, j) => { const a0 = R.pts[j], vx = q[0] - a0[0], vy = q[1] - a0[1], l2 = vx * vx + vy * vy || 1; const t = Math.max(0, Math.min(1, ((p[0] - a0[0]) * vx + (p[1] - a0[1]) * vy) / l2)); return Math.hypot(p[0] - a0[0] - t * vx, p[1] - a0[1] - t * vy); }));
            return dist(A) <= dist(B) ? A : B;
          };
          if (X.acc?.length) { for (const x of X.acc) (nearest(x.xy).acc ||= []).push(x); }
          for (const q of runs) for (const qw of ['start', 'end']) {
            if (q === M || q[qw]?.on !== X.id || q[qw].k !== 'tap') continue;
            q[qw] = { ...q[qw], on: nearest(endPt(q, qw)).id };
          }
          for (const q of runs) for (const qw of ['start', 'end']) {
            if (q[qw]?.k === 'tee' && (q[qw].with || []).includes(X.id) && q !== A && q !== B) q[qw] = { ...q[qw], with: q[qw].with.map((v) => (v === X.id ? idA : v)) };
          }
          runs.splice(runs.indexOf(X), 1, A, B);
          made.push('bullhead');
          return;
        }
      }
    }
  }
}

/**
 * A branch entering its main at an angle (15 to 60 degrees off the main's axis, leaning one way - the way a drawing shows
 * a 45-degree entry), no shoe drawn at it: what the shop makes there is not a square tap collar. On round duct into round
 * it is a lateral (a wye): the main is cut at the branch and the three ends make one tee, which TAKEOFF reads as a Y
 * (round lateral) from the angle; on rectangular main it is the 45-degree shoe tap, opening the way the branch leans.
 */
function lateralsOf(runs, made) {
  for (const R of [...runs]) {
    for (const w of ['start', 'end']) {
      const e = R[w];
      if (!e || e.k !== 'tap' || e.jt || e.flare || e.existing || R.pts.length < 2) continue;
      const M = runs.find((q) => q.id === e.on);
      if (!M || M === R || (M.zs && M.zs.length)) continue;
      const P = endPt(R, w), d = unit(sub(w === 'start' ? R.pts[1] : R.pts[R.pts.length - 2], P));
      // the main's segment the tap is on, and its direction
      let best = null;
      for (let i = 0; i < M.pts.length - 1; i++) {
        const a = M.pts[i], b = M.pts[i + 1], vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
        if (!l2) continue;
        const t = ((P[0] - a[0]) * vx + (P[1] - a[1]) * vy) / l2;
        const dist = Math.hypot(P[0] - a[0] - Math.max(0, Math.min(1, t)) * vx, P[1] - a[1] - Math.max(0, Math.min(1, t)) * vy);
        if (!best || dist < best.dist) best = { i, t, dist, ax: unit([vx, vy]), L: Math.sqrt(l2) };
      }
      if (!best || best.dist > Math.max(0.5, widthOf(M.sizes[best.i]) / 24)) continue;
      const lean = dot(d, best.ax);
      const alpha = Math.acos(Math.min(1, Math.abs(lean))) / DEG;
      if (alpha < 15 || alpha > 60) continue;
      const sm = M.sizes[best.i], sr = sizeAtEnd(R, w);
      const mShape = shapeKeyOf(sm), rShape = shapeKeyOf(sr);
      const along = best.t * best.L;
      if (mShape === 'rect' && (rShape === 'rect' || rShape === 'round')) {
        // the 45-degree shoe tap, its opening the way the branch leans along the main
        R[w] = { ...e, jt: { type: rShape === 'rect' ? 'rect_shoe_tap' : 'shoe_tap' }, flare: [r2(best.ax[0] * Math.sign(lean)), r2(best.ax[1] * Math.sign(lean))] };
        made.push('shoe');
      } else if (mShape === 'round' && rShape === 'round') {
        // a lateral: cut the main at the branch (not at the main's own ends or too near them)
        const pad = widthOf(sm) / 12 + widthOf(sr) / 24;
        if (along < pad || along > best.L - pad) continue;
        const C = [M.pts[best.i][0] + best.ax[0] * along, M.pts[best.i][1] + best.ax[1] * along];
        const idA = freshId(runs, M.id), idB = freshId(runs, M.id, [idA]);
        const jt = { type: 'round_lateral' };
        // the part of the main the branch leans toward carries on through the fitting: it is the tee's second duct
        const M1 = slice(M, M.id, 0, best.i + 1, M.start, { k: 'tee', with: [idB, R.id], jt });
        M1.pts[M1.pts.length - 1] = C.slice();
        const M2 = slice(M, idB, best.i, M.pts.length, { k: 'tee', with: [M.id, R.id], jt }, M.end);
        M2.pts[0] = C.slice();
        bboxOf(M1); bboxOf(M2);
        R[w] = { k: 'tee', with: [M.id, idB], jt };
        handOver(runs, M, [M1, M2]);
        // (the tee's first duct - the one the piece is made on - is the one the branch leans away from: the angle is read
        // from the way the air goes on past the branch)
        const ordered = lean * (M.pts[best.i + 1][0] - M.pts[best.i][0]) * best.ax[0] + lean * (M.pts[best.i + 1][1] - M.pts[best.i][1]) * best.ax[1] >= 0 ? [M1, M2] : [M2, M1];
        runs.splice(runs.indexOf(M), 1, ...ordered);
        made.push('lateral');
      }
    }
  }
}

/**
 * Pants / Y, bullhead tees, laterals and 45-degree shoe taps in a design's runs (changed in place, ids of what is cut:
 * "SA-2b", "SA-2b2"...), -> the kinds made, in order: ['pants' | 'wye' | 'bullhead' | 'lateral' | 'shoe'].
 */
export function splitsOfDesign(runs) {
  const made = [];
  pantsOf(runs, made);
  bullheadOf(runs, made);
  lateralsOf(runs, made);
  reducingElbowsOf(runs, made);
  return { made };
}

/** The reducing elbow's JDuctCAM type for the two sizes of an elbow's legs, or null (a change of shape is a transition). */
function reducingTypeOf(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return null;
  if (a[2] !== b[2]) return null;
  const same = a.length === 1 ? a[0] === b[0] : a[0] === b[0] && a[1] === b[1];
  if (same) return null;
  if (a.length === 1) return 'reducing_gore_elbow';
  return a[2] === 'o' ? 'reducing_oval_elbow' : 'reducing_elbow';
}

/**
 * Reducing elbows: a turn of a run whose two legs are different sizes (the size changes right at the corner) is one
 * reducing elbow, not an elbow and a separate transition. It goes to TAKEOFF as the vertex's j_elbow, which is how
 * TAKEOFF builds one (and then adds no transition after the turn).
 */
function reducingElbowsOf(runs, made) {
  for (const r of runs) {
    if (!r.pts || r.pts.length < 3 || !Array.isArray(r.sizes) || r.zs?.length) continue;
    for (let k = 1; k < r.pts.length - 1; k++) {
      const din = unit(sub(r.pts[k], r.pts[k - 1])), dout = unit(sub(r.pts[k + 1], r.pts[k]));
      const turn = Math.acos(Math.max(-1, Math.min(1, dot(din, dout)))) / DEG;
      if (turn < 20 || turn > 100) continue;
      // (a jog is no elbow: the two turns of an offset, with a short piece between them turning back, one way then the other)
      const sgn = (i) => { const a = sub(r.pts[i], r.pts[i - 1]), b = sub(r.pts[i + 1], r.pts[i]); return Math.sign(a[0] * b[1] - a[1] * b[0]); };
      const jogged = [k - 1, k + 1].some((n) => n >= 1 && n <= r.pts.length - 2 && sgn(n) === -sgn(k)
        && Math.hypot(r.pts[Math.max(n, k)][0] - r.pts[Math.min(n, k)][0], r.pts[Math.max(n, k)][1] - r.pts[Math.min(n, k)][1]) <= 5 * Math.max(...r.sizes[k].filter(Number.isFinite)) / 12 + 1);
      if (jogged) continue;
      const type = reducingTypeOf(r.sizes[k - 1], r.sizes[k]);
      if (!type) continue;
      // (an elbow already given a fitting of its own stays as it is)
      if (r.fit?.[k]?.j_elbow) continue;
      r.fit = { ...(r.fit || {}), [k]: { ...(r.fit?.[k] || {}), j_elbow: { type } } };
      made.push({ kind: 'reducing_elbow', run: r.id, at: r.pts[k], type });
    }
  }
}

// ───────────────────────────── which of two ducts that cross is on top ─────────────────────────────

const BOD = /\b(B\.?\s?O\.?\s?D\.?|BOTTOM\s+OF\s+DUCT|BOT\.?\s+OF\s+DUCT|BOTTOM\s+OF\s+STRUCTURE\s+DUCT)\b/i;
const TOD = /\b(T\.?\s?O\.?\s?D\.?|TOP\s+OF\s+DUCT)\b/i;
const HEIGHT = /(\d+)\s*'\s*-?\s*(\d+(?:\s*\d+\/\d+)?)?\s*"?|(\d+(?:\.\d+)?)\s*(?:'|FT|AFF)/i;

/** A height written "10'-6\"", "10' 6", "10.5'" or "10'-6 1/2\"", in inches, or null. */
export function heightIn(text) {
  const m = HEIGHT.exec(String(text || ''));
  if (!m) return null;
  if (m[1] != null) {
    let inch = 0;
    if (m[2]) {
      const parts = m[2].trim().split(/\s+/);
      for (const p of parts) inch += p.includes('/') ? Number(p.split('/')[0]) / Number(p.split('/')[1]) : Number(p);
    }
    return Number(m[1]) * 12 + inch;
  }
  return Number(m[3]) * 12;
}

/**
 * The bottom / top of duct notes of a view: lines of words ("BOD 10'-6\" AFF", "TOD = 11'-2\""), where they are.
 * lines: [{ t, cx, cy }] (the page's lines of words). -> [{ kind: 'bod' | 'tod', z (inches), x, y, text }]
 */
export function elevNotes(lines) {
  const out = [];
  for (const l of lines || []) {
    const t = String(l.t || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 60) continue;
    const kind = BOD.test(t) ? 'bod' : TOD.test(t) ? 'tod' : null;
    if (!kind) continue;
    const z = heightIn(t.replace(BOD, '').replace(TOD, ''));
    if (z == null || !(z > 0)) continue;
    out.push({ kind, z, x: l.cx, y: l.cy, text: t });
  }
  return out;
}

const segCross = (p, p2, q, q2) => {
  const r = sub(p2, p), s = sub(q2, q), den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / den, u = ((q[0] - p[0]) * r[1] - (q[1] - p[1]) * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u, at: [p[0] + r[0] * t, p[1] + r[1] * t] };
};
const along = (r, i, t) => {
  let s = 0;
  for (let k = 0; k < i; k++) s += Math.hypot(r.pts[k + 1][0] - r.pts[k][0], r.pts[k + 1][1] - r.pts[k][1]);
  return s + t * Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
};
const runLen = (r) => r.pts.slice(1).reduce((a, q, k) => a + Math.hypot(q[0] - r.pts[k][0], q[1] - r.pts[k][1]), 0);
const distToRun = (r, p) => {
  let best = Infinity;
  for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1], vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2));
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy));
  }
  return best;
};

/** Where the plan's runs cross each other: [{ a: run, b: run, at (feet) }], not where one taps or tees with the other. */
export function planCrossings(runs) {
  const joined = (A, B) => [A.start, A.end].some((e) => e && ((e.k === 'tap' || e.k === 'tee') && (e.on === B.id || (e.with || []).includes(B.id))))
    || [B.start, B.end].some((e) => e && ((e.k === 'tap' || e.k === 'tee') && (e.on === A.id || (e.with || []).includes(A.id))));
  const out = [];
  for (let i = 0; i < runs.length; i++) {
    for (let j = i + 1; j < runs.length; j++) {
      const A = runs[i], B = runs[j];
      if (A.pts.length < 2 || B.pts.length < 2 || joined(A, B)) continue;
      if (A.bbox && B.bbox && (A.bbox[2] < B.bbox[0] - 1 || B.bbox[2] < A.bbox[0] - 1 || A.bbox[3] < B.bbox[1] - 1 || B.bbox[3] < A.bbox[1] - 1)) continue;
      const found = [];
      for (let a = 0; a < A.pts.length - 1; a++) {
        for (let b = 0; b < B.pts.length - 1; b++) {
          const c = segCross(A.pts[a], A.pts[a + 1], B.pts[b], B.pts[b + 1]);
          if (!c) continue;
          const wa = widthOf(A.sizes[a]) / 24, wb = widthOf(B.sizes[b]) / 24;
          // (an end of one inside the other's footprint, or at its far wall, is a join - a tee, a duct that stops there - not a crossing)
          const endIn = (R, half) => Math.min(Math.hypot(c.at[0] - R.pts[0][0], c.at[1] - R.pts[0][1]), Math.hypot(c.at[0] - R.pts.at(-1)[0], c.at[1] - R.pts.at(-1)[1])) < half + 0.5;
          if (endIn(A, wb) || endIn(B, wa)) continue;
          if (found.some((f) => Math.hypot(f.at[0] - c.at[0], f.at[1] - c.at[1]) < Math.max(wa, wb) * 2)) continue;
          found.push({ a: A, b: B, at: c.at.map(r2) });
        }
      }
      out.push(...found);
    }
  }
  return out;
}

/**
 * Which of two ducts is over where they cross, from what the drawing shows:
 *   - the reader's own evidence (plan.runs[i].crossed: a duct drawn on top - its end inside the other's walls, the
 *     other's walls broken under it; one drawn hidden - short fine lines across, or dashed walls, inside the other);
 *   - a runout drawn hidden on to an air device under a duct (an end's `under`);
 *   - bottom / top of duct notes (plan.elevNotes) within a duct's width of each duct;
 * a crossing none of them settles is not guessed: it is said, as a flag ("to check") and the smaller duct's run is put
 * on review - TAKEOFF then puts the smaller under, as before.
 * -> { stack: [{ over, under, at, by }] (runs' ids, feet), flags, unclear: [run ids] }
 */
export function crossOrder({ plan, runs, toFt = (p) => p }) {
  const bySrc = new Map();
  for (const r of runs) { if (r.src != null) (bySrc.get(r.src) || bySrc.set(r.src, []).get(r.src)).push(r); }
  const planRunOf = (stretch) => (plan.runs || []).findIndex((q) => (q.stretches || []).includes(stretch));
  const pick = (idx, at) => {
    const c = bySrc.get(idx) || [];
    if (c.length < 2 || !at) return c[0] || null;
    return c.slice().sort((p, q) => distToRun(p, at) - distToRun(q, at))[0];
  };
  const found = []; // { over, under, at, by }
  const unsure = [];
  for (const R of runs) {
    const raw = plan.runs?.[R.src];
    for (const x of raw?.crossed || []) {
      const qi = planRunOf(x.s);
      if (qi < 0 || qi === R.src) continue;
      const at = toFt(x.at);
      const mine = pick(R.src, at), other = pick(qi, at);
      if (!mine || !other || mine === other) continue;
      if (x.rel === 'over') found.push({ over: mine, under: other, at, by: 'drawn on top of it' });
      else if (x.rel === 'under') found.push({ over: other, under: mine, at, by: 'drawn hidden under it' });
      else unsure.push({ a: mine, b: other, at });
    }
    // a runout drawn hidden on under a duct to its device
    for (const w of ['start', 'end']) {
      const e = R[w];
      if (e?.k === 'drop' && e.under) {
        const o = runs.find((q) => q.id === e.under);
        if (o && o !== R) found.push({ over: o, under: R, at: endPt(R, w), by: 'drawn hidden under it, on to its device' });
      }
    }
  }
  // two stretches whose centre lines cross, each running on past the other (crossings.js: who is drawn on top, or not said)
  for (const c of plan.crossings || []) {
    const at = toFt(c.at);
    const ra = planRunOf(c.a), rb = planRunOf(c.b);
    if (ra < 0 || rb < 0 || ra === rb) continue;
    const A = pick(ra, at), B = pick(rb, at);
    if (!A || !B || A === B) continue;
    if (c.over === 'a') found.push({ over: A, under: B, at, by: c.how });
    else if (c.over === 'b') found.push({ over: B, under: A, at, by: c.how });
    else unsure.push({ a: A, b: B, at });
  }
  // the notes: a duct's own bottom (a BOD, or a TOD less its depth) within a duct's width of it
  const notes = (plan.elevNotes || []).map((n) => ({ ...n, p: toFt([n.x, n.y]) }));
  const bottomOf = (R) => {
    let best = null;
    for (const n of notes) {
      const d = distToRun(R, n.p);
      if (d > Math.max(1.5, widthOf(R.sizes[0]) / 12 + 1) || (best && d >= best.d)) continue;
      const depth = depthOf(R.sizes[0]);
      best = { d, z: n.kind === 'bod' ? n.z : n.z - depth };
    }
    return best ? best.z : null;
  };
  const zs = new Map();
  for (const R of runs) { const z = bottomOf(R); if (z != null) zs.set(R.id, z); }
  const crossings = planCrossings(runs);
  const stack = [];
  const flags = [];
  const unclear = new Set();
  const said = new Set();
  const key = (a, b) => [a.id, b.id].sort().join('|');
  const decided = [];
  for (const c of crossings) {
    // the reader's evidence for this pair, nearest the crossing
    const ev = found.filter((f) => key(f.over, f.under) === key(c.a, c.b)).sort((p, q) => Math.hypot(p.at[0] - c.at[0], p.at[1] - c.at[1]) - Math.hypot(q.at[0] - c.at[0], q.at[1] - c.at[1]))[0];
    if (ev) { decided.push({ over: ev.over, under: ev.under, at: c.at, by: ev.by }); continue; }
    const za = zs.get(c.a.id), zb = zs.get(c.b.id);
    if (za != null && zb != null && Math.abs(za - zb) >= 1) { decided.push({ over: za > zb ? c.a : c.b, under: za > zb ? c.b : c.a, at: c.at, by: 'its bottom of duct note' }); continue; }
    unsure.push({ a: c.a, b: c.b, at: c.at });
  }
  // (evidence for a pair that does not cross as drawn - a hidden runout to a device - is kept at its own point)
  for (const f of found) if (!decided.some((d) => d.over === f.over && d.under === f.under)) decided.push(f);
  for (const d of decided) {
    if (stack.some((s) => s.over === d.over.id && s.under === d.under.id && Math.hypot(s.at[0] - d.at[0], s.at[1] - d.at[1]) < 2)) continue;
    stack.push({ over: d.over.id, under: d.under.id, at: d.at.map(r2), by: d.by });
  }
  const pairs = [];
  for (const u of unsure) {
    const k = key(u.a, u.b);
    // a pair some evidence settles somewhere is not unclear everywhere: only where nothing says
    if (decided.some((d) => key(d.over, d.under) === k && Math.hypot(d.at[0] - u.at[0], d.at[1] - u.at[1]) < 6)) continue;
    if (said.has(`${k}@${Math.round(u.at[0] / 3)},${Math.round(u.at[1] / 3)}`)) continue;
    said.add(`${k}@${Math.round(u.at[0] / 3)},${Math.round(u.at[1] / 3)}`);
    const small = widthOf(u.a.sizes[0]) * depthOf(u.a.sizes[0]) <= widthOf(u.b.sizes[0]) * depthOf(u.b.sizes[0]) ? u.a : u.b;
    unclear.add(small.id);
    pairs.push(`${u.a.id} and ${u.b.id}`);
  }
  if (pairs.length) {
    const list = [...new Set(pairs)];
    flags.push(`${list.length} place${list.length === 1 ? '' : 's'} where one duct crosses another and the drawing does not say which is on top (${list.slice(0, 4).join('; ')}${list.length > 4 ? '; ...' : ''}): TAKEOFF puts the smaller duct under the bigger one - check.`);
  }
  return { stack, flags, unclear: [...unclear] };
}
