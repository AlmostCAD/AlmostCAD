// Air device tags on a plan (pure): the diamond with the device's letter in it (M-001 "air device: diamond"), the cfm
// beside it, "TYP n" when one tag stands for n alike devices, and the leader line from the diamond to the device.
//
//   tag = { letter, cfm, typ, cx, cy, r (the diamond's half width), word, cfmWord, typWord, leader: [x, y] | null,
//           device (index into the devices once linked) }
import { distToSeg } from './geom.js';

const LETTER = /^[A-Z]{1,2}\d{0,2}$/;
const NUMBER = /^\d{1,2}(,\d{3})+$|^\d{2,5}$/;

/**
 * The diamond around a word: its centre and half width, or null. A 45-degree diamond's sides lie on x + y = c +- r
 * and x - y = c' +- r, so the pieces at 45 degrees around the letter are sorted by x + y (or x - y) and the pair that
 * sits evenly either side of the letter makes the diamond - pieces of a symbol it overlaps do not shift it.
 */
function diamondAround(w, segs, index) {
  const s = w.size;
  const ids = index.query(w.cx - 1.8 * s, w.cy - 1.8 * s, w.cx + 1.8 * s, w.cy + 1.8 * s);
  const P = [], Q = []; // P: sides going down to the right (x + y fixed), Q: going up to the right (x - y fixed)
  for (const i of ids) {
    const g = segs[i];
    const dx = g.x2 - g.x1, dy = g.y2 - g.y1;
    const L = Math.hypot(dx, dy);
    if (L < 0.35 * s) continue;
    if (Math.abs(Math.abs(dx) - Math.abs(dy)) / L > 0.14) continue;
    if (dx * dy < 0) P.push({ g, k: (g.x1 + g.y1 + g.x2 + g.y2) / 2, L });
    else Q.push({ g, k: (g.x1 - g.y1 + g.x2 - g.y2) / 2, L });
  }
  // the lines either side of the letter: x + y (or x - y) values of the pieces, 0.5 to 1.7 sizes off it
  const levels = (list, k0, sign) => {
    const ks = [];
    for (const p of list) {
      const d = sign * (p.k - k0);
      if (d < 0.5 * s || d > 1.7 * s) continue;
      if (!ks.some((k) => Math.abs(k - p.k) < 0.6)) ks.push(p.k);
    }
    return ks;
  };
  const u0 = w.cx + w.cy, v0 = w.cx - w.cy;
  const uHi = levels(P, u0, 1), uLo = levels(P, u0, -1), vHi = levels(Q, v0, 1), vLo = levels(Q, v0, -1);
  const onD = (x, y, cx, cy, r) => Math.abs(Math.abs(x - cx) + Math.abs(y - cy) - r) < 0.08 * r + 0.5;
  let best = null;
  for (const uh of uHi) for (const ul of uLo) for (const vh of vHi) for (const vl of vLo) {
    const ru = (uh - ul) / 2, rv = (vh - vl) / 2;
    if (Math.abs(ru - rv) > 0.15 * Math.max(ru, rv)) continue;
    const r = (ru + rv) / 2;
    const um = (uh + ul) / 2, vm = (vh + vl) / 2;
    const cx = (um + vm) / 2, cy = (um - vm) / 2;
    if (r < 0.6 * s || r > 1.6 * s || Math.hypot(cx - w.cx, cy - w.cy) > 0.45 * s) continue;
    // the four sides drawn: pieces on those lines with both ends on the diamond
    const sides = [];
    let on = 0;
    for (const [list, lines] of [[P, [uh, ul]], [Q, [vh, vl]]]) {
      for (const { g, k, L } of list) {
        if (!lines.some((c) => Math.abs(c - k) < 0.6)) continue;
        if (!onD(g.x1, g.y1, cx, cy, r) || !onD(g.x2, g.y2, cx, cy, r)) continue;
        sides.push(g);
        on += L;
      }
    }
    const share = on / (4 * r * Math.SQRT2);
    if (share >= 0.6 && (!best || share > best.share)) best = { cx, cy, r, sides, share };
  }
  if (!best) return null;
  const { cx, cy, r, sides } = best;
  return { cx, cy, r, sides };
}

/** The leader from a diamond: thin pieces leaving its outline, followed end to end. -> its far end [x, y] or null. */
function leaderOf(d, segs, index, maxHops = 5) {
  const onOutline = (x, y) => Math.abs(Math.abs(x - d.cx) + Math.abs(y - d.cy) - d.r) < 1.2;
  const sides = new Set(d.sides);
  const ids = index.query(d.cx - d.r - 2, d.cy - d.r - 2, d.cx + d.r + 2, d.cy + d.r + 2);
  let start = null;
  for (const i of ids) {
    const g = segs[i];
    if (sides.has(g)) continue;
    const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
    if (L < 2) continue;
    const a = onOutline(g.x1, g.y1), b = onOutline(g.x2, g.y2);
    if (a === b) continue;
    // it must leave the diamond (its other end outside)
    const [ox, oy] = a ? [g.x2, g.y2] : [g.x1, g.y1];
    if (Math.abs(ox - d.cx) + Math.abs(oy - d.cy) <= d.r) continue;
    if (!start || L > start.L) start = { g, L, end: [ox, oy] };
  }
  if (!start) return null;
  const used = new Set([start.g]);
  let [x, y] = start.end;
  for (let hop = 0; hop < maxHops; hop++) {
    let next = null;
    for (const i of index.query(x - 1, y - 1, x + 1, y + 1)) {
      const g = segs[i];
      if (used.has(g)) continue;
      const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
      if (L < 0.5) continue;
      if (Math.hypot(g.x1 - x, g.y1 - y) < 0.8) next = { g, end: [g.x2, g.y2] };
      else if (Math.hypot(g.x2 - x, g.y2 - y) < 0.8) next = { g, end: [g.x1, g.y1] };
      if (next) break;
    }
    if (!next) break;
    used.add(next.g);
    [x, y] = next.end;
  }
  return [x, y];
}

/**
 * The air device tags among a plan's words. opts: { letters: Set of the schedule's letters (only these count; empty =
 * any), region: [x0, y0, x1, y1] }. The cfm and "TYP n" beside each diamond are matched over the whole plan at once,
 * best fit first, each number to one tag: a number sits off the diamond's left or right point, level with it or a
 * little below; "TYP n" above it.
 */
export function findTags(words, segs, index, { letters = null, region = null } = {}) {
  const inR = (w) => !region || (w.cx >= region[0] && w.cx <= region[2] && w.cy >= region[1] && w.cy <= region[3]);
  const tags = [];
  for (const w of words) {
    if (!LETTER.test(w.t) || !inR(w) || w.ang % 360 !== 0) continue;
    if (letters && letters.size && !letters.has(w.t)) continue;
    const d = diamondAround(w, segs, index);
    if (!d) continue;
    tags.push({ letter: w.t, cfm: null, typ: 1, cx: d.cx, cy: d.cy, r: d.r, size: w.size, word: w, cfmWord: null, typWord: null, leader: leaderOf(d, segs, index) });
  }
  // beside a diamond: how far a word's near edge is from the diamond's left or right point, and how far below
  const beside = (t, n, below) => {
    const s = t.size;
    const gr = n.x0 - (t.cx + t.r), gl = (t.cx - t.r) - n.x1;
    const g = gr >= -0.4 * s ? gr : gl >= -0.4 * s ? gl : null;
    if (g == null || g > 2.2 * s) return null;
    const dv = t.cy - n.cy; // > 0: the word is below the diamond's middle
    if (below ? dv < -0.5 * s || dv > 1.4 * s : dv > 0.2 * s || dv < -2.6 * s) return null;
    return Math.abs(g) + 1.5 * Math.abs(dv - (below ? 0.35 * s : -1.1 * s));
  };
  const match = (cands, below, take) => {
    const pairs = [];
    tags.forEach((t, ti) => cands.forEach((n, ni) => { const c = beside(t, n, below); if (c != null) pairs.push({ ti, ni, c }); }));
    pairs.sort((a, b) => a.c - b.c);
    const tDone = new Set(), nDone = new Set();
    for (const p of pairs) {
      if (tDone.has(p.ti) || nDone.has(p.ni)) continue;
      tDone.add(p.ti); nDone.add(p.ni);
      take(tags[p.ti], cands[p.ni]);
    }
  };
  const nums = words.filter((w) => NUMBER.test(w.t) && inR(w) && w.ang % 360 === 0 && !tags.some((t) => t.word === w));
  match(nums, true, (t, n) => { t.cfm = Number(n.t.replace(/,/g, '')); t.cfmWord = n; });
  // "TYP 5", "TYP. OF 5", "TYPICAL OF 4": the words on one line, the number last
  const next = (a, test) => words.find((x) => x !== a && test.test(x.t) && Math.abs(x.cy - a.cy) < 0.4 * a.size && x.x0 > a.x1 - 1 && x.x0 - a.x1 < 1.5 * a.size);
  const typs = [];
  for (const w of words) {
    if (!inR(w)) continue;
    const one = TYPICAL.exec(w.t);
    if (one) { typs.push({ x0: w.x0, x1: w.x1, cx: w.cx, cy: w.cy, n: Number(one[1]), w }); continue; }
    if (!/^\(?TYP(?:ICAL|\.)?(?:\.?OF)?$/.test(w.t)) continue;
    const of = /OF$/.test(w.t) ? null : next(w, /^OF$/);
    const n = next(of || w, /^\d{1,2}\)?\.?$/);
    if (n) typs.push({ x0: w.x0, x1: n.x1, cx: (w.x0 + n.x1) / 2, cy: w.cy, n: parseInt(n.t, 10), w });
  }
  match(typs, false, (t, ty) => { t.typ = ty.n; t.typWord = ty.w; });
  return tags;
}

// "TYP 5", "TYP. OF 5", "(TYP.OF 5)", "TYPICAL OF 4" - one alike device for each - on one line, or OCR's "TYPICAL OF"
// with its "4." apart just after it (words: the page's words): the number, or null
const TYPICAL = /^\(?TYP(?:ICAL|\.)?\s*(?:OF\s*)?(\d{1,2})\)?\.?$/;
function typicalOf(o, words) {
  const t = String(o.t || '').trim().toUpperCase();
  const m = TYPICAL.exec(t.replace(/[^A-Z0-9 ()]+$/, ''));
  if (m) return Number(m[1]);
  if (!/^\(?TYP(?:ICAL|\.)?\s*(?:OF)?$/.test(t)) return null;
  const n = words.find((w) => w.x0 >= o.x1 - 1 && w.x0 - o.x1 < 1.5 * o.size && Math.abs(w.cy - o.cy) < 0.5 * o.size && /^\d{1,2}\b/.test(w.t));
  return n ? Number(/^\d{1,2}/.exec(n.t)[0]) : null;
}

// a type written over a bar (S2-4, E3-1, R2-2, SR-1): letters, a digit or two, a dash and a number; in a ring (S2,
// R3, E1): letters and a digit or two
const BAR_TYPE = /^[A-Z]{1,3}\d{0,2}-\d{1,3}[A-Z]?$/;
const RING_TYPE = /^[A-Z]{1,3}\d{1,2}[A-Z]?(?:-\d{1,3}[A-Z]?)?$/;
// equipment written the same way (a terminal unit, a fan coil over its number) is no air device
const EQUIPMENT = /^(?:CAV|VAV|FPB|TU|FCU|FC|AHU|RTU|ACU|ACCU|CU|HP|EF|SF|RF|TF|UH|CUH|HUH|DH|ERV|HRV|MAU|DOAS|P|B|ET|AS|HX|WH)-/;
const shapeOf = (t) => t.replace(/[A-Z]/g, 'A').replace(/\d/g, '9');

/**
 * A ring of short lines round a word (an oval tag drawn as a polygon of chords, one line a path): its box, or null.
 * The chords lie all round the word (14 of 16 directions), close outside it, within a size of it; in each direction
 * the chord nearest the word is the ring's (a duct or a wall passing near the tag lies further out, and is no part of
 * its box).
 */
function ringAround(w, segs, index) {
  const s = w.size, cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2;
  const ex = (w.x1 - w.x0) / 2 + s, ey = (w.y1 - w.y0) / 2 + s;
  const B = [w.x0 - 1.3 * s, w.y0 - 1.0 * s, w.x1 + 1.3 * s, w.y1 + 1.0 * s];
  const inB = (x, y) => x >= B[0] && x <= B[2] && y >= B[1] && y <= B[3];
  const inW = (x, y) => x > w.x0 && x < w.x1 && y > w.y0 && y < w.y1;
  const nearest = new Map(); // direction -> { d, g }
  for (const i of index.query(B[0], B[1], B[2], B[3])) {
    const g = segs[i];
    if (!inB(g.x1, g.y1) || !inB(g.x2, g.y2) || Math.hypot(g.x2 - g.x1, g.y2 - g.y1) > 0.9 * s) continue;
    const mx = (g.x1 + g.x2) / 2, my = (g.y1 + g.y2) / 2;
    if (inW(mx, my)) continue;
    const nx = (mx - cx) / ex, ny = (my - cy) / ey;
    const dir = Math.floor(((Math.atan2(ny, nx) + Math.PI) / (2 * Math.PI)) * 16) % 16;
    const d = Math.hypot(nx, ny);
    const k = nearest.get(dir);
    if (!k || d < k.d) nearest.set(dir, { d, g });
  }
  if (nearest.size < 14) return null;
  // the ring lies about as far out all round (an oval, not a line on one side and a duct on the other)
  const ds = [...nearest.values()].map((v) => v.d).sort((a, b) => a - b);
  if (ds[ds.length - 2] > 1.8 * ds[1]) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { g } of nearest.values()) { x0 = Math.min(x0, g.x1, g.x2); y0 = Math.min(y0, g.y1, g.y2); x1 = Math.max(x1, g.x1, g.x2); y1 = Math.max(y1, g.y1, g.y2); }
  if (!(x0 < w.x0 && x1 > w.x1 && y0 < w.y0 + 0.2 * s && y1 > w.y1 - 0.2 * s)) return null;
  return { x0, y0, x1, y1 };
}

/** The thin line leaving a tag's box, followed end to end to its far end (an arrow's tip), or null. */
function leaderOfBox(box, segs, index, { pad, skip, paths, maxW = 1.0, maxHops = 6 }) {
  const [x0, y0, x1, y1] = box;
  const near = (x, y) => x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad;
  const thin = (g) => !paths || !paths[g.p] || paths[g.p].w <= maxW;
  let start = null;
  for (const i of index.query(x0 - pad, y0 - pad, x1 + pad, y1 + pad)) {
    const g = segs[i];
    if (g === skip || !thin(g)) continue;
    const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
    if (L < 2) continue;
    const a = near(g.x1, g.y1), b = near(g.x2, g.y2);
    if (a === b) continue;
    const end = a ? [g.x2, g.y2] : [g.x1, g.y1];
    if (!start || L > start.L) start = { g, L, end };
  }
  if (!start) return null;
  const used = new Set([start.g]);
  let [x, y] = start.end;
  for (let hop = 0; hop < maxHops; hop++) {
    let next = null;
    for (const i of index.query(x - 1, y - 1, x + 1, y + 1)) {
      const g = segs[i];
      if (used.has(g) || !thin(g) || Math.hypot(g.x2 - g.x1, g.y2 - g.y1) < 2.5) continue;
      if (Math.hypot(g.x1 - x, g.y1 - y) < 0.8) { next = { g, end: [g.x2, g.y2] }; break; }
      if (Math.hypot(g.x2 - x, g.y2 - y) < 0.8) { next = { g, end: [g.x1, g.y1] }; break; }
    }
    if (!next) break;
    used.add(next.g);
    [x, y] = next.end;
  }
  return [x, y];
}

/**
 * Air device tags that write a type and its cfm under it: the type over a bar over the cfm ("S2-4" / "180"; side-wall
 * registers on a duct are often drawn as no more than that and a small box on its wall), or the type in an oval with
 * the cfm under it ("S2" / "250"); a leader from the tag to the device when there is one. opts: { letters (the
 * schedule's types: a type it does not list still counts when written like one, flagged), region, taken (words
 * other tags took), paths (the page's paths: a leader is a thin line), lines (the page's lines: "TYP. OF 5") }.
 * -> tags in findTags's shape, style 'bar' or 'oval'.
 */
export function findTypeTags(words, segs, index, { letters = null, region = null, taken = new Set(), paths = null, lines = null } = {}) {
  const inR = (w) => !region || (w.cx >= region[0] && w.cx <= region[2] && w.cy >= region[1] && w.cy <= region[3]);
  const out = [];
  const used = new Set();
  // a type the schedule does not list counts only when written like the ones it does (E3-1 beside E3-2; not CAV-9)
  const known = letters && letters.size ? [...letters] : null;
  const shapes = known ? new Set(known.map(shapeOf)) : null;
  const firsts = known ? new Set(known.map((t) => /^[A-Z]+/.exec(t)?.[0] || '')) : null;
  const looksLike = (t) => (known ? letters.has(t) || (shapes.has(shapeOf(t)) && firsts.has(/^[A-Z]+/.exec(t)?.[0] || '')) : !EQUIPMENT.test(t));
  for (const w of words) {
    if (taken.has(w) || !inR(w) || w.ang % 360 !== 0 || !looksLike(w.t)) continue;
    const isBar = BAR_TYPE.test(w.t), isRing = RING_TYPE.test(w.t);
    if (!isBar && !isRing) continue;
    const s = w.size, ww = w.x1 - w.x0;
    // the bar: a level line just under the word, about as wide as it
    let bar = null;
    if (isBar) {
      for (const i of index.query(w.x0 - s, w.y0 - 0.8 * s, w.x1 + s, w.y0 + 0.3 * s)) {
        const g = segs[i];
        if (Math.abs(g.y2 - g.y1) > 0.3) continue;
        const a = Math.min(g.x1, g.x2), b = Math.max(g.x1, g.x2), y = (g.y1 + g.y2) / 2;
        if (y > w.y0 + 0.3 * s || y < w.y0 - 0.8 * s) continue;
        const over = Math.min(b, w.x1) - Math.max(a, w.x0);
        if (over < 0.6 * ww || b - a > 2.2 * ww + s) continue;
        if (!bar || Math.abs(y - w.y0) < Math.abs(bar.y - w.y0)) bar = { a, b, y, g };
      }
    }
    // else a ring round it (an oval tag)
    const ring = !bar && isRing ? ringAround(w, segs, index) : null;
    if (!bar && !ring) continue;
    // the cfm under the bar, or under the ring
    const floor = bar ? bar.y : ring.y0;
    const half = bar ? 0.6 * ww : (ring.x1 - ring.x0) / 2;
    const n = words.find((o) => o !== w && !taken.has(o) && !used.has(o) && NUMBER.test(o.t) && o.ang % 360 === 0 && o.y1 <= floor + 0.3 * s && floor - o.y1 < (bar ? 0.9 : 1.0) * s && Math.abs(o.cx - w.cx) < Math.max(half, 0.6 * (o.x1 - o.x0)) + 0.3 * s);
    if (!n) continue;
    used.add(n);
    const box = bar ? [Math.min(w.x0, n.x0, bar.a), n.y0, Math.max(w.x1, n.x1, bar.b), w.y1] : [Math.min(ring.x0, n.x0), n.y0, Math.max(ring.x1, n.x1), ring.y1];
    const leader = leaderOfBox(bar ? box : [ring.x0, ring.y0, ring.x1, ring.y1], segs, index, { pad: bar ? 0.45 * s : 1, skip: bar?.g, paths });
    const listed = !known || letters.has(w.t);
    out.push({
      letter: w.t, cfm: Number(n.t.replace(/,/g, '')), typ: 1, cx: (box[0] + box[2]) / 2, cy: (box[1] + box[3]) / 2,
      r: Math.max(box[2] - box[0], box[3] - box[1]) / 2, size: s, word: w, cfmWord: n, typWord: null, leader, style: bar ? 'bar' : 'oval',
      ...(listed ? {} : { unknownType: true }),
    });
  }
  // "TYP. OF 5" / "(TYP.OF 5)" / "TYPICAL OF 4" level with a tag, just beside it: that many alike devices
  for (const l of lines || words) {
    const n = inR(l) ? typicalOf(l, words) : null;
    if (n == null) continue;
    let best = null, bd = Infinity;
    for (const t of out) {
      const s = t.size;
      const gap = Math.max(l.x0 - (t.cx + t.r), (t.cx - t.r) - l.x1, 0);
      const dv = Math.abs(l.cy - t.word.cy) < 0.6 * s ? 0 : Math.abs(l.cy - t.cfmWord.cy) < 0.6 * s ? 0.1 : Infinity;
      if (gap > 3 * s || !Number.isFinite(dv)) continue;
      if (gap + dv < bd) { bd = gap + dv; best = t; }
    }
    if (best && best.typ === 1) { best.typ = n; best.typWord = l; }
  }
  return out;
}

const CFM_LINE = /^(\d{2,5}|\d{1,2},\d{3})\s*CFM$/;
// the line over a cfm label: a face size and the device's type ("20X15 SR"), or a unit's tag ("EF-2": the unit's cfm)
const SIZE_TYPE = /^(\d{1,3})\s*["']?\s*[X×]\s*(\d{1,3})\s*["']?\s+([A-Z]{1,3}\d{0,2})$/;
const DASH_TAG = /^[A-Z]{1,5}-\d{1,3}[A-Z]?$/;

/**
 * Air flow labels: "150" over "CFM", or "545 CFM" on one line, beside the device they are for - with nothing over them
 * (a set that tags no types writes its devices' cfm only), or under the device's face size and type ("20X15 SR" over
 * "1750 CFM", "TYPICAL OF 4" beside). A cfm under a unit's tag ("EF-2" over "3900 CFM") is the unit's, no device's.
 * -> tags in findTags's shape, style 'cfm', the type when one is written over it (else no letter), `reach` (feet: how
 * far from it its device may be). opts: { letters (the schedule's types), region, taken (words other tags took),
 * reachFt }.
 */
export function findCfmLabels(words, lines, { letters = null, region = null, taken = new Set(), reachFt = 4 } = {}) {
  const inR = (o) => !region || (o.cx >= region[0] && o.cx <= region[2] && o.cy >= region[1] && o.cy <= region[3]);
  const out = [];
  const used = new Set();
  // the line just over a box of text, across it
  const over = (box, size) => lines.filter((o) => (o.ang || 0) % 360 === 0 && o.y0 > box[3] - 0.35 * size && o.cy - box[3] < 1.3 * size && o.x1 > box[0] - 0.5 * size && o.x0 < box[2] + 0.5 * size).sort((a, b) => a.cy - b.cy)[0] || null;
  const label = (cfm, box, word, cfmWord, size) => {
    const head = over(box, size);
    // (an existing or new unit's mark after its tag - "VU-2 (E)" - and OCR's stray marks at the end go)
    const ht = String(head?.t || '').trim().toUpperCase().replace(/[|\][.,;:]+$/, '').replace(/\s*\((?:E|N|R|EX|NEW)\)$/, '');
    const st = SIZE_TYPE.exec(ht);
    const type = st && (!letters || !letters.size || letters.has(st[3])) ? st[3] : '';
    if (!type && DASH_TAG.test(ht) && !(letters && letters.has(ht))) return; // a unit's cfm
    if (/\bOED\b|OPEN[\s-]*END/.test(ht)) return; // an open-ended duct's cfm (its duct ends open: no device)
    const all = type ? [Math.min(box[0], head.x0), box[1], Math.max(box[2], head.x1), head.y1] : box;
    // "TYPICAL OF 4" level with it or just under it, beside
    const typ = lines.find((o) => o.cy <= all[3] && all[1] - o.cy < 1.6 * size && o.x1 > all[0] - 3 * size && o.x0 < all[2] + 3 * size && typicalOf(o, words) != null);
    out.push({
      letter: type, cfm, typ: typ ? typicalOf(typ, words) : 1, cx: (all[0] + all[2]) / 2, cy: (all[1] + all[3]) / 2,
      r: Math.max(all[2] - all[0], all[3] - all[1]) / 2, size, word, cfmWord, typWord: typ || null, leader: null, style: 'cfm', reach: reachFt,
      ...(st ? { faceIn: [+st[1], +st[2]] } : {}),
    });
  };
  for (const l of lines) {
    if (!inR(l) || (l.ang || 0) % 360 !== 0) continue;
    const t = String(l.t || '').trim().toUpperCase();
    const ws = l.words || [];
    if (ws.some((w) => taken.has(w) || used.has(w))) continue;
    const one = CFM_LINE.exec(t);
    if (one) {
      ws.forEach((w) => used.add(w));
      label(Number(one[1].replace(/,/g, '')), [l.x0, l.y0, l.x1, l.y1], ws[0] || l, ws[ws.length - 1] || null, l.size);
      continue;
    }
    if (t !== 'CFM') continue;
    // the number on the line just above, over it
    const n = words.find((w) => !taken.has(w) && !used.has(w) && NUMBER.test(w.t) && w.ang % 360 === 0 && w.cy > l.cy && w.cy - l.cy < 1.9 * l.size && Math.abs(w.cx - l.cx) < 0.5 * Math.max(w.x1 - w.x0, l.x1 - l.x0) + 0.6 * l.size);
    if (!n) continue;
    used.add(n);
    ws.forEach((w) => used.add(w));
    label(Number(n.t.replace(/,/g, '')), [Math.min(n.x0, l.x0), l.y0, Math.max(n.x1, l.x1), n.y1], n, ws[0] || null, l.size);
  }
  return out;
}

/**
 * Links tags to devices and gives every device its letter and cfm. types: { letter: { service: 'SA' | 'RA' | 'EA' |
 * 'TA', facePt: [w, h], neckIn (a round neck's diameter, inches, or null) } } from the schedule; ptPerFt: the plan's
 * scale. A leader decides; then, closest first over the whole plan, each tag takes the devices that fit its letter
 * (its service, face and neck) - one for a plain tag, n for "TYP n", the n - 1 more nearest the first.
 * -> { devices (with letter, cfm, tag, how: 'leader' | 'near' | 'typ' | 'size' | null, neckIn, flags), tags (with
 * devices, flags) }
 */
export function linkTags(tags, devices, types = {}, { ptPerFt = null, reach = 14, typReach = 22 } = {}) {
  for (const d of devices) {
    d.letter = null; d.cfm = null; d.tag = null; d.how = null; d.flags = [];
    d.neckIn = d.neckPt && ptPerFt ? Math.round(((d.neckPt / ptPerFt) * 12) * 2) / 2 : null;
  }
  tags.forEach((t) => { t.devices = []; t.flags = []; });
  const sameFace = (d, [a, b]) => (Math.abs(d.w - a) <= Math.max(1, 0.1 * a) && Math.abs(d.h - b) <= Math.max(1, 0.1 * b)) || (Math.abs(d.w - b) <= Math.max(1, 0.1 * b) && Math.abs(d.h - a) <= Math.max(1, 0.1 * a));
  /** How a device fits a letter: 0 fits, 1 fits but its neck was not read, -1 does not fit. */
  const fit = (d, letter) => {
    const t = types[letter];
    if (!t) return 1;
    // (round 7) a register on a duct's side: drawn as long as its neck or face is wide, supply or not
    if (d.wall) return !t.wallPt?.length ? 1 : t.wallPt.some((l) => Math.abs(Math.max(d.w, d.h) - l) <= Math.max(1, 0.1 * l)) ? 0 : -1;
    // (a ring with no X says nothing of its service: the schedule's face and neck decide)
    if (t.service && !d.ring && (t.service === 'SA') !== (d.diag === 'x')) return -1;
    if (t.facePt && !sameFace(d, t.facePt)) return -1;
    if (t.neckIn && d.neckIn) return Math.abs(t.neckIn - d.neckIn) <= 1.01 ? 0 : -1;
    return t.neckIn ? 1 : 0;
  };
  const give = (d, ti, how) => {
    const t = tags[ti];
    d.letter = t.letter; d.cfm = t.cfm; d.tag = ti; d.how = how;
    t.devices.push(d);
    const f = fit(d, t.letter);
    if (f < 0) d.flags.push(`tagged ${t.letter} but drawn like another device (size or neck)`);
  };
  // 1. a leader's end on (or at) a device
  tags.forEach((t, ti) => {
    if (!t.leader) return;
    const [x, y] = t.leader;
    let best = null, bd = Infinity;
    for (const d of devices) {
      if (d.tag != null) continue;
      const out = Math.max(d.x0 - x, 0, x - d.x1) + Math.max(d.y0 - y, 0, y - d.y1);
      // (a register on a duct's side is a few inches deep: its leader's line stops at the arrowhead, short of it)
      if (out > 0.5 * (d.wall ? Math.max(d.w, d.h) : Math.min(d.w, d.h)) + 2) continue;
      const c = Math.hypot(d.cx - x, d.cy - y) + out * 4;
      if (c < bd) { bd = c; best = d; }
    }
    if (best) give(best, ti, 'leader');
  });
  // 2. closest first: each tag's remaining devices (TYP n), measured from its devices once it has one (round 7: from the
  // nearest of them - a row of alike diffusers down a corridor, the tag's leader on one in the middle, reached only the
  // near ones)
  const maxD = (ptPerFt || 9) * reach; // a tag's device is within this many feet of it (a label of its own: its reach)
  const maxTyp = (ptPerFt || 9) * typReach; // and "TYP n" ones within this many feet of one of them
  for (let guard = 0; guard < devices.length + tags.length; guard++) {
    let best = null;
    tags.forEach((t, ti) => {
      if (t.devices.length >= t.typ) return;
      const froms = t.devices.length ? t.devices : [{ cx: t.cx, cy: t.cy }];
      for (const d of devices) {
        if (d.tag != null) continue;
        const f = fit(d, t.letter);
        if (f < 0) continue;
        const dist = Math.min(...froms.map((o) => Math.hypot(d.cx - o.cx, d.cy - o.cy))) * (f === 1 ? 1.15 : 1);
        if (dist > (t.devices.length ? maxTyp : t.reach != null ? (ptPerFt || 9) * t.reach : maxD)) continue;
        // (a register on a duct's side: within a few feet of its tag, or of its leader's end)
        if (d.wall && !t.devices.length && Math.hypot(d.cx - (t.leader ? t.leader[0] : t.cx), d.cy - (t.leader ? t.leader[1] : t.cy)) > (ptPerFt || 9) * 4) continue;
        if (!best || dist < best.dist) best = { ti, d, dist };
      }
    });
    if (!best) break;
    give(best.d, best.ti, tags[best.ti].devices.length ? 'typ' : 'near');
  }
  for (const t of tags) {
    if (!t.devices.length) t.flags.push('no device found for this tag');
    else if (t.devices.length < t.typ) t.flags.push(`TYP ${t.typ} but ${t.devices.length} alike devices found`);
  }
  // 3. a device no tag reached: the only schedule letter its size, diagonal and neck fit
  for (const d of devices) {
    if (d.tag != null) continue;
    const ls = Object.keys(types).filter((l) => fit(d, l) === 0);
    const loose = ls.length ? ls : Object.keys(types).filter((l) => fit(d, l) > 0);
    if (loose.length === 1) { d.letter = loose[0]; d.how = 'size'; d.flags.push(`no tag: ${loose[0]} by its size${d.neckIn ? ` and ${d.neckIn}" neck` : ''}`); }
    else d.flags.push(loose.length ? `no tag: ${loose.join(' / ')} by its size` : 'no tag, and no schedule size fits');
  }
  return { devices, tags };
}

/**
 * (round 11) The devices left when those only the open-ended duct's row fits by size are taken out: that row (the
 * schedule's "X ... OPEN ENDED DUCT TERMINATIONS") gives no face size, so any box fits it - a runout's 45-degree elbow piece
 * and its flex into the diffuser beside it, read as a box with an X, was typed X and the runout read "open ended".
 * An open-ended duct is told by its tag pointing at the duct's end (exports.js), never by a box's size. Only a box that
 * meets a real air device's box goes (the runout's end drawn into that device).
 */
export function dropOpenEndBySize(devices, types = {}) {
  const real = devices.filter((e) => e.letter && !types[e.letter]?.openEnd);
  const meets = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
  // (only one that meets a real device's box: the runout's end drawn into it - a box of its own stays as it was read)
  return devices.filter((d) => !(d.how === 'size' && types[d.letter]?.openEnd && real.some((e) => meets(d, e))));
}
