// (0.118.0 c118d) Where a linear dimension added by AI control goes: off the side of WHAT IT MEASURES (its two points
// and the view's lines between them), not off the whole view, so a dimension stacked on a part beside a taller one stays
// beside the part instead of landing across the other views. `offset` is paper inches from there; given none, the first
// clear row from 1/2" out (every 3/8") keeps it off the other dimensions' lines and words. Pure: paper inches, y down.
//
//   sideVector(side) -> [x, y] | null                       'below' | 'above' | 'left' | 'right' on the paper
//   dimFrame(qa, qb, orient, side) -> { e, n, mid } | null   e along the dimension line, n out toward the side
//   dimBase(qa, qb, orient, side, segs) -> { e, n, mid, base } base = how far out (along n) what it measures reaches
//   placeLinear({ qa, qb, orient, side, offset, segs, clear, text }) -> { at, offset, tries }
//   linearOffset(qa, qb, orient, at, segs) -> { side, offset }   what list / edit report: its side and paper offset
import { layoutDim } from './render.js';

export const DIM_OFFSET = 0.5;   // paper inches out from what it measures, by default
export const DIM_STEP = 0.375;   // between rows, when the first is taken
const MAX_ROWS = 12;

const SIDES = { below: [0, 1], above: [0, -1], left: [-1, 0], right: [1, 0] };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

export const sideVector = (side) => (Object.hasOwn(SIDES, side) ? SIDES[side] : null);

/** The dimension line's way (e) and the way out to its side (n, square to e), or null when the side does not go with it. */
export function dimFrame(qa, qb, orient, side) {
  const sv = sideVector(side);
  if (!sv) return null;
  const mid = [(qa[0] + qb[0]) / 2, (qa[1] + qb[1]) / 2];
  if (orient === 'h') return sv[1] ? { e: [1, 0], n: sv, mid } : null;
  if (orient === 'v') return sv[0] ? { e: [0, 1], n: sv, mid } : null;
  const d = [qb[0] - qa[0], qb[1] - qa[1]], l = Math.hypot(d[0], d[1]);
  if (!(l > 1e-9)) return null;
  const e = [d[0] / l, d[1] / l];
  let n = [-e[1], e[0]];
  const s = dot(n, sv);
  if (s < 0 || (Math.abs(s) < 1e-9 && (sv[0] < 0 || sv[1] < 0))) n = [-n[0], -n[1]];
  return { e, n: [n[0] + 0, n[1] + 0], mid };
}

/**
 * How far out along n what it measures reaches: its two points, then the view's lines between them (segs: paper
 * [x1, y1, x2, y2], the part of each inside the dimension's span) that touch what is reached so far, outward. Lines
 * farther out with a clear gap (another part across the view) are left beyond, unless they lie where the dimension
 * would go (`room`: the offset and its words), when the dimension goes past them too.
 */
export function dimBase(qa, qb, orient, side, segs = [], room = 0) {
  const F = dimFrame(qa, qb, orient, side);
  if (!F) return null;
  const { e, n } = F;
  const s0 = Math.min(dot(qa, e), dot(qb, e)), s1 = Math.max(dot(qa, e), dot(qb, e));
  const start = Math.max(dot(qa, n), dot(qb, n));
  const tol = 1e-6, GAP = 0.06;
  // each line's reach along n inside the span: [lo, hi]
  const spans = [];
  for (const g of segs) {
    const p = [g[0], g[1]], q = [g[2], g[3]];
    const a0 = dot(p, e), a1 = dot(q, e);
    let t0 = 0, t1 = 1;
    if (Math.abs(a1 - a0) < 1e-12) { if (a0 < s0 - tol || a0 > s1 + tol) continue; } else {
      const ta = (s0 - a0) / (a1 - a0), tb = (s1 - a0) / (a1 - a0);
      t0 = Math.max(0, Math.min(ta, tb)); t1 = Math.min(1, Math.max(ta, tb));
      if (t1 < t0 - 1e-12) continue;
    }
    const o0 = dot([p[0] + (q[0] - p[0]) * t0, p[1] + (q[1] - p[1]) * t0], n), o1 = dot([p[0] + (q[0] - p[0]) * t1, p[1] + (q[1] - p[1]) * t1], n);
    const lo = Math.min(o0, o1), hi = Math.max(o0, o1);
    if (hi > start + tol) spans.push([lo, hi]);
  }
  spans.sort((x, y) => x[0] - y[0]);
  let base = start;
  // what touches what is reached so far, and anything in the dimension's own room, pushes it out
  for (let moved = true; moved;) {
    moved = false;
    for (const [lo, hi] of spans) if (hi > base + tol && lo <= base + Math.max(GAP, room)) { base = hi; moved = true; }
  }
  return { ...F, base };
}

/** The boxes a dimension's own line and words take (its extension lines may run past others': stacked rows do). */
export function dimBoxes(L) {
  if (!L) return [];
  const out = [];
  const seg = (s) => [Math.min(s[0], s[2]) - 0.04, Math.min(s[1], s[3]) - 0.04, Math.max(s[0], s[2]) + 0.04, Math.max(s[1], s[3]) + 0.04];
  if (L.dimLine) out.push(seg(L.dimLine));
  for (const s of L.stubs || []) out.push(seg(s));
  for (const s of L.legs || []) out.push(seg(s));
  for (const t of [L.text, L.text2]) {
    if (!t?.corners) continue;
    const xs = [], ys = [];
    for (let k = 0; k + 1 < t.corners.length; k += 2) { xs.push(t.corners[k]); ys.push(t.corners[k + 1]); }
    out.push([Math.min(...xs) - 0.03, Math.min(...ys) - 0.03, Math.max(...xs) + 0.03, Math.max(...ys) + 0.03]);
  }
  return out;
}
const hit = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/**
 * The dimension's `at` (the paper point its line passes through): offset out from dimBase. With no offset given, the
 * first row from DIM_OFFSET out (every DIM_STEP) whose line and words keep off `clear` (boxes: other dimensions' lines and
 * words, dimBoxes). null when the side does not go with the direction.
 */
export function placeLinear({ qa, qb, orient, side, offset = null, segs = [], clear = [], text = '' }) {
  const room = (Number.isFinite(offset) ? Math.max(0, offset) : DIM_OFFSET) + 0.25;
  const B = dimBase(qa, qb, orient, side, segs, room);
  if (!B) return null;
  const along = dot(B.mid, B.e);
  const atFor = (off) => { const o = B.base + off; return [B.e[0] * along + B.n[0] * o + 0, B.e[1] * along + B.n[1] * o + 0]; };
  if (Number.isFinite(offset)) return { at: atFor(offset), offset, tries: 0 };
  for (let k = 0; k < MAX_ROWS; k++) {
    const off = DIM_OFFSET + k * DIM_STEP;
    const at = atFor(off);
    const mine = dimBoxes(layoutDim({ kind: 'linear', orient, a: qa, b: qb, at, text }));
    if (!mine.some((m) => clear.some((c) => hit(m, c)))) return { at, offset: off, tries: k };
  }
  return { at: atFor(DIM_OFFSET), offset: DIM_OFFSET, tries: MAX_ROWS };
}

/** Which side of what it measures a linear dimension stands and how far out (paper inches; under 0: across it). */
export function linearOffset(qa, qb, orient, at, segs = []) {
  const sides = orient === 'h' ? ['below', 'above'] : orient === 'v' ? ['right', 'left'] : ['below', 'above', 'right', 'left'];
  let best = null;
  for (const side of sides) {
    const B = dimBase(qa, qb, orient, side, segs);
    if (!B) continue;
    // the side `at` lies on (from the middle of its two points)
    const s = dot([at[0] - B.mid[0], at[1] - B.mid[1]], B.n);
    if (s < -1e-9) continue;
    let off = dot(at, B.n) - B.base;
    // (read the way placeLinear places: lines in its own room count; one placed past another part reads from there)
    const B2 = dimBase(qa, qb, orient, side, segs, Math.max(0, off) + 0.25);
    if (dot(at, B.n) - B2.base >= 0) off = dot(at, B.n) - B2.base;
    if (!best || off > best.offset) best = { side, offset: Math.round(off * 1e4) / 1e4 + 0 };
  }
  return best || { side: sides[0], offset: 0 };
}

/**
 * (0.118.0 c118d) Where a linear dimension too short for its words puts them, when it is not told (no tpos, no tside):
 * beyond its b end, else beyond its a end, else over its line with a short leader - the first that keeps the words off
 * the other dimensions' lines and words (a short one in a chain no longer writes over the next). Sets `tside` on the
 * paper dimensions it decides (paper dims: model.js buildSheet's out.dims).
 */
export function autoTextSides(dims) {
  if (!Array.isArray(dims) || dims.length < 2) return;
  const lays = new Map(dims.map((d) => [d.id, layoutDim(d)]));
  for (const d of dims) {
    if (d.kind !== 'linear' || Number.isFinite(d.tpos) || d.tside || d.tlead) continue;
    const L0 = lays.get(d.id);
    if (!L0?.textOut) continue;
    const others = [];
    for (const o of dims) if (o.id !== d.id) others.push(...dimBoxes(lays.get(o.id)));
    const textBox = (L) => dimBoxes({ text: L?.text });
    let pick = null;
    for (const side of ['b', 'a', 'above']) {
      const L = side === 'b' ? L0 : layoutDim({ ...d, tside: side });
      if (!textBox(L).some((m) => others.some((c) => hit(m, c)))) { pick = side; lays.set(d.id, L); break; }
    }
    if (pick && pick !== 'b') d.tside = pick;
  }
}

/**
 * (0.118.0 c118y) Chains: linear dimensions (horizontal or vertical) on one row, each starting where the one before it
 * ends. Where any link's arrows do not fit between its lines, the links meet at dots (the drafting standard's terminator
 * for a tight chain) and arrows stand only at the chain's two ends, outside. Sets `term` {a, b} ('dot') on the paper
 * dimensions it decides; a link whose arrows are set by hand keeps them.
 */
export function chainTerms(dims) {
  if (!Array.isArray(dims) || dims.length < 2) return;
  const rows = new Map();
  for (const d of dims) {
    if (d.kind !== 'linear' || (d.orient !== 'h' && d.orient !== 'v') || d.tlead || Number.isFinite(d.jog)) continue;
    if (!Array.isArray(d.a) || !Array.isArray(d.b) || !Array.isArray(d.at)) continue;
    const i = d.orient === 'h' ? 0 : 1;
    const row = `${d.orient}:${Math.round((d.orient === 'h' ? d.at[1] : d.at[0]) * 500)}`;
    const lo = Math.min(d.a[i], d.b[i]), hi = Math.max(d.a[i], d.b[i]);
    if (!(hi - lo > 1e-6)) continue;
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push({ d, lo, hi, loEnd: d.a[i] <= d.b[i] ? 'a' : 'b', hiEnd: d.a[i] <= d.b[i] ? 'b' : 'a' });
  }
  for (const list of rows.values()) {
    if (list.length < 2) continue;
    list.sort((x, y) => x.lo - y.lo);
    const chains = [];
    let cur = [list[0]];
    for (let k = 1; k < list.length; k++) {
      if (Math.abs(list[k].lo - cur.at(-1).hi) < 2e-3) cur.push(list[k]);
      else { chains.push(cur); cur = [list[k]]; }
    }
    chains.push(cur);
    for (const ch of chains) {
      if (ch.length < 2) continue;
      const tight = ch.some((x) => !x.d.arrows && layoutDim(x.d)?.outside);
      if (!tight) continue;
      ch.forEach((x, k) => {
        if (x.d.arrows) return;
        const term = {};
        if (k > 0) term[x.loEnd] = 'dot';
        if (k < ch.length - 1) term[x.hiEnd] = 'dot';
        x.d.term = term;
      });
    }
  }
}

/**
 * (0.118.0 c118y) Ordinate dimensions whose words stand on one row (same way, same line) and crowd each other: spread
 * along the row, as little as they must, each on a jogged leader (layoutOrdinate jogs one whose words are not in line with
 * its point), and the whole row slid clear of `keepOut` boxes (the tables, the title block) when it ran into one.
 */
export function spreadOrdinates(dims, keepOut = []) {
  if (!Array.isArray(dims)) return;
  const rows = new Map();
  for (const d of dims) {
    if (d.kind !== 'ordinate' || !Array.isArray(d.at) || !Array.isArray(d.p)) continue;
    const j = d.axis === 'y' ? 0 : 1; // the way the leader runs
    const key = `${d.axis}:${Math.round(d.at[j] * 500)}:${Math.sign(d.at[j] - d.p[j])}`;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push(d);
  }
  for (const list of rows.values()) {
    const i = list[0].axis === 'y' ? 1 : 0; // the way they are spread
    const across = (d) => {
      const L = layoutDim(d);
      const c = L?.text?.corners;
      if (!c) return 0.16;
      let lo = Infinity, hi = -Infinity;
      for (let k = i; k < c.length; k += 2) { lo = Math.min(lo, c[k]); hi = Math.max(hi, c[k]); }
      return hi - lo;
    };
    const pitch = Math.max(...list.map(across)) + 0.12; // room to read each one
    list.sort((x, y) => x.at[i] - y.at[i]);
    // clusters: each spread about the middle of what it wants, merged while two overlap (pool adjacent violators)
    let cl = list.map((d) => ({ ds: [d], want: d.at[i] }));
    const startOf = (c) => c.want - ((c.ds.length - 1) * pitch) / 2;
    for (let merged = true; merged;) {
      merged = false;
      for (let k = 0; k + 1 < cl.length; k++) {
        const a = cl[k], b = cl[k + 1];
        if (startOf(b) - (startOf(a) + (a.ds.length - 1) * pitch) < pitch - 1e-9) {
          const n = a.ds.length + b.ds.length;
          cl.splice(k, 2, { ds: [...a.ds, ...b.ds], want: (a.want * a.ds.length + b.want * b.ds.length) / n });
          merged = true; break;
        }
      }
    }
    // only a row that crowds is moved
    if (cl.every((c) => c.ds.length === 1)) cl = null;
    const place = (shift) => { if (!cl) return; for (const c of cl) c.ds.forEach((d, k) => { d.at = [...d.at]; d.at[i] = startOf(c) + k * pitch + shift; }); };
    place(0);
    // clear of the tables and the title block: the row slides away from what it ran into
    const boxOf = (d) => { const c = layoutDim(d)?.text?.corners; if (!c) return null; const xs = [c[0], c[2], c[4], c[6]], ys = [c[1], c[3], c[5], c[7]]; return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
    const into = () => {
      let need = 0;
      for (const d of list) {
        const b = boxOf(d);
        if (!b) continue;
        for (const o of keepOut) {
          if (!(b[0] < o[2] + 0.06 && o[0] - 0.06 < b[2] && b[1] < o[3] + 0.06 && o[1] - 0.06 < b[3])) continue;
          // the way back toward the row's own points
          const mid = list.reduce((s, x) => s + x.p[i], 0) / list.length;
          const oc = (o[i] + o[i + 2]) / 2;
          const toward = oc > mid ? -1 : 1;
          const cut = toward < 0 ? b[i + 2] - (o[i] - 0.1) : (o[i + 2] + 0.1) - b[i];
          if (Math.abs(cut) > Math.abs(need)) need = toward * Math.abs(cut);
        }
      }
      return need;
    };
    const need = into();
    if (need) {
      if (!cl) cl = list.map((d) => ({ ds: [d], want: d.at[i] }));
      place(need);
    }
  }
}
