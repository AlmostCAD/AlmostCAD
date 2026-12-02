// Double lines that pair like a duct but are not one (engine 1.11, JDcad 0.42.0): hydronic pipes drawn side by side in
// the duct's pen and the small closed boxes round a room's or a tag's name. Measured on the shop-keyed plan views
// before going in (the takeoff-engine skill's bench, 2026-10-27): together they took about 670 ft of false duct off
// nine views and lost no duct the shops drew.
//
//   pipe, by its label   a pipe's size and service written on it, beside it or at its leader's end ("1 1/2" HWS",
//                        "3/4" CHWR", "2" HWS", a fraction of an inch, a service alone such as "HWR")
//   pipe, by its dashes  one side broken into dashes of one length and the other solid: a supply drawn solid with its
//                        return dashed beside it (a duct's walls are drawn alike)
//   tag box              a short, narrow box closed at both ends with a room's or a tag's name inside it (K2, KT3,
//                        2.14, B215A)
//   cabinet              (cabinetsOf, once the ducts are linked: index.js readDucts) a closed box 3 ft or longer
//                        with no size, that nothing links to: a unit ventilator or a fan coil drawn in the duct's pen
//
// Only a stretch with no size of its own is ever left out: a duct size on it outweighs all of this. What is left out
// is kept (readDucts' `notDuct`), named in the takeoff's notes and drawn as piping / a tag on the sheet's layers.
//
//   notDuct(stretches, { pipeLbls, lines, ptPerFt }) -> { keep, out: [{ kind: 'pipe' | 'tag', why: 'label' | 'dashed'
//     | 'box', text, a, b, dPt, wIn }] }
import { sizeLabel, leaderOfLabel } from './ducts.js';
import { SegIndex } from './geom.js';

const DEG = Math.PI / 180;

// the services a pipe's label names (heating / chilled / dual-temperature water, steam, condensate, refrigerant,
// domestic water, gas, glycol...)
const SVC = 'DTS|DTR|HWS|HWR|HHWS|HHWR|CHS|CHR|CHWS|CHWR|CWS|CWR|CW|HW|HWC|HS|HR|HPS|HPR|LPS|LPR|MPS|MPR|LPC|HPC|PC|PD|CD|CND|COND|GAS|NG|RL|RS|RHG|SL|HG|LL|DCW|DHW|DHWR|HWRC|GS|GR|GWS|GWR|SAN|STM|VTR|FOS|FOR|RWL|VAC|HPWS|HPWR|CWP|ICW|FW';
// a size (whole or fraction of an inch, a diameter mark) then a service: 1 1/2" HWS, 3/4" CHWR, 2" HWR, 1-1/2" CHWS
const PIPE_TEXT = new RegExp(`^(?:\\d+(?:[ -]\\d+/\\d+)?|\\d+/\\d+)\\s*(?:"|'')?\\s*(?:Ø|DIA\\.?)?\\s*[-–]?\\s*(?:${SVC})\\b`);
// a fraction of an inch alone: 3/4", 1 1/2", 1/2"Ø (no duct is that size; "1/2" GYP. BD." or a scale's "3/16" = 1'-0"" is
// no pipe's label)
const PIPE_FRAC = /^(?:\d+[ -])?[1-7]\/(?:2|4|8|16)\s*"\s*(?:Ø|DIA\.?)?$/;
// a service written alone on its pipe
const PIPE_ALONE = /^(?:DTS|DTR|HWS|HWR|HHWS|HHWR|CHWS|CHWR|CWS|CWR|HPS|HPR|LPS|LPR|MPS|MPR|RL|RS|RHG|DCW|DHW|DHWR|GWS|GWR|HPWS|HPWR)$/;
const norm = (t) => String(t || '').toUpperCase().replace(/[“”″]/g, '"').replace(/\s+/g, ' ').trim();

/** Whether a line of text is a pipe's label (never a duct size). */
export function pipeText(t) {
  const s = norm(t);
  if (!s || sizeLabel(s)) return false;
  return PIPE_TEXT.test(s) || PIPE_FRAC.test(s) || PIPE_ALONE.test(s) || PIPE_NOTE.test(s);
}
// (0.119.0) a note naming the pipe it points at: "RS/RL UP TO LEVEL 2", "R/RL DOWN TO LOWER LEVEL", "REFRIGERANT PIPING
// (ACU-1)", "CONDENSATE DRAIN" - refrigerant pairs drawn in the duct's pen read as 6" ducts on a set
const PIPE_NOTE = /^(?:(?:RS|RL|R|HG|SL|LL)(?:\s*\/\s*(?:RS|RL|R|HG|SL|LL))+\b|REFRIGERANT\b|CONDENSATE\b|(?:\d+(?:[ -]\d+\/\d+)?|\d+\/\d+)\s*"?\s*CD\b)/;

// a point in a stretch's own frame: [along it, across it]
const along = (st, x, y) => [st.dir[0] * x + st.dir[1] * y, st.nrm[0] * x + st.nrm[1] * y];

const BAR_ASC = 0.74, BAR_DESC = 0.21; // (words.js: a capital's top above the baseline, a descender below it, in ems)
// a tag: letters and a number, in parts (VAV-7, T2-1, VAV-3B-02, UH-2A-04)
const BAR_TAG = /^(?=[A-Z0-9-]*[A-Z])(?=[A-Z0-9-]*\d)[A-Z]{1,5}[A-Z0-9]*(?:-[A-Z0-9]+){0,3}$/;

/**
 * (round 8) The bars a tag is drawn with in the duct's pen - under it as long as it is (an underline), or between it and
 * the number written under it (a VAV box's tag over its CFM: "VAV-7" over "900"). Never a duct's wall: one paired with
 * the inlet's collar under it made a narrow "duct" there, taken for the box's casing. A tag is letters and a number (never
 * a duct's size: its wall runs by it). lines: the view's lines of text (any direction); segs: the duct pen's lines.
 * -> a Set of the segs that are bars
 */
export function tagBars(lines, segs) {
  const out = new Set();
  const T = [];
  for (const l of lines) {
    const t = norm(l.t);
    // (a duct size written along its duct sits by its wall: never a tag's bar - round 8, four size labels' walls)
    if (!t || t.length > 12 || !Number.isFinite(l.x0) || sizeLabel(t)) continue;
    const dx = l.dx ?? 1, dy = l.dy ?? 0, sz = l.size || l.y1 - l.y0;
    if (!(sz > 0)) continue;
    const cs = [[l.x0, l.y0], [l.x1, l.y0], [l.x1, l.y1], [l.x0, l.y1]];
    const A = cs.map(([x, y]) => dx * x + dy * y), M = cs.map(([x, y]) => -dy * x + dx * y);
    const a0 = l.a0 ?? Math.min(...A), a1 = l.a1 ?? Math.max(...A);
    const lo = l.n != null ? l.n - BAR_DESC * sz : Math.min(...M), hi = l.n != null ? l.n + BAR_ASC * sz : Math.max(...M);
    if (a1 - a0 <= 0) continue;
    T.push({ dx, dy, sz, a0, a1, lo, hi, tag: BAR_TAG.test(t), num: /^\d{2,5}(?: ?CFM)?$/.test(t) });
  }
  if (!T.length || !segs.length) return out;
  const index = new SegIndex(segs);
  // the duct pen's lines along a text, a0..a1 along its baseline and m0..m1 across it, minLen..maxLen long
  const look = (t, a0, a1, m0, m1, minLen, maxLen) => {
    const pts = [[a0, m0], [a1, m0], [a1, m1], [a0, m1]].map(([a, m]) => [t.dx * a - t.dy * m, t.dy * a + t.dx * m]);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    for (const i of index.query(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))) {
      const g = segs[i];
      const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
      if (L < minLen || L > maxLen) continue;
      if (Math.abs(((g.x2 - g.x1) * -t.dy + (g.y2 - g.y1) * t.dx) / L) > Math.sin(3 * Math.PI / 180)) continue;
      const ga = [t.dx * g.x1 + t.dy * g.y1, t.dx * g.x2 + t.dy * g.y2];
      const gm = (-t.dy * (g.x1 + g.x2) + t.dx * (g.y1 + g.y2)) / 2;
      if (Math.min(...ga) < a0 || Math.max(...ga) > a1 || gm < m0 || gm > m1) continue;
      out.add(g);
    }
  };
  for (const A of T) {
    const wA = A.a1 - A.a0;
    // an underline: right under a tag, as long as it is
    if (A.tag) look(A, A.a0 - 0.5 * A.sz, A.a1 + 0.5 * A.sz, A.lo - 0.35 * A.sz, A.lo + 0.1 * A.sz, 0.7 * wA, 1.4 * wA + A.sz);
    // a bar between a tag and the number written under it (its CFM: over each other, their baselines one way, a line's
    // height apart)
    if (!A.tag) continue;
    for (const B of T) {
      if (B === A || !B.num || Math.abs(A.dx - B.dx) > 0.02 || Math.abs(A.dy - B.dy) > 0.02) continue;
      const gap = A.lo - B.hi;
      if (gap < -0.1 * A.sz || gap > 1.2 * Math.max(A.sz, B.sz)) continue;
      const wB = B.a1 - B.a0;
      if (Math.min(A.a1, B.a1) - Math.max(A.a0, B.a0) < 0.4 * Math.min(wA, wB)) continue;
      const s0 = Math.min(A.a0, B.a0), s1 = Math.max(A.a1, B.a1);
      look(A, s0 - 0.8 * A.sz, s1 + 0.8 * A.sz, B.hi - 0.3 * B.sz, A.lo + 0.3 * A.sz, 0.5 * Math.min(wA, wB), s1 - s0 + 1.6 * A.sz);
    }
  }
  return out;
}

/**
 * The pipe labels of a view: [{ l (the line of text), at (where its leader ends, or null) }]. lines: the page's;
 * region: the view's; segs / index / thin: the plan's lines and the leader pens (as sizeLabelsOf takes them).
 */
export function pipeLabels(lines, region, { segs, index, thin }) {
  const out = [];
  for (const l of lines) {
    if (l.cx < region[0] - 10 || l.cx > region[2] + 10 || l.cy < region[1] - 10 || l.cy > region[3] + 10) continue;
    if (!pipeText(l.t)) continue;
    // (an OCR tag's box can stop short of its leader: the pad grows with the text, as for size tags)
    const at = index ? leaderOfLabel([l.x0, l.y0, l.x1, l.y1], segs, index, thin, { ang: l.ang || 0, pad: l.ocr == null ? 5 : Math.max(5, 0.7 * (l.size || 0)) }) : null;
    out.push({ l, at });
  }
  return out;
}

/**
 * The pipe label a stretch carries: one lying on it or just beside it (within its half width + 4 pt + 0.6 x the
 * text's size), or one whose leader ends on it. -> the label's text, or null.
 */
export function pipeLabelOf(st, labels, ptPerFt = 9) {
  for (const { l, at } of labels) {
    const [u, r] = along(st, l.cx, l.cy);
    if (u >= st.u0 - 2 && u <= st.u1 + 2 && Math.abs(r - st.rho) <= st.dPt / 2 + 4 + 0.6 * (l.size || 6)) return norm(l.t);
    // (round 8: written on its lines in line past its end, within 4 ft - a service written on each of two pipes where they
    // run on past the double line)
    if (Math.max(st.u0 - u, u - st.u1) <= 4 * ptPerFt && Math.abs(r - st.rho) <= st.dPt / 2 + 1 && [...String(l.t)].length <= 12) return norm(l.t);
    if (at) {
      const [ua, ra] = along(st, at[0], at[1]);
      if (ua >= st.u0 - 3 && ua <= st.u1 + 3 && Math.abs(ra - st.rho) <= st.dPt / 2 + 3) return norm(l.t);
    }
  }
  return null;
}

/** A stretch's walls by side (below / above its centreline): [{ u0, u1, len }] each, in order along it. */
function sides(st) {
  const faces = [...new Set((st.bands || []).flatMap((b) => b.faces || []))];
  const out = [[], []];
  for (const f of faces) {
    const um = (f.u0 + f.u1) / 2;
    const m = [f.dir[0] * um + f.nrm[0] * f.rho, f.dir[1] * um + f.nrm[1] * f.rho];
    const e0 = [f.dir[0] * f.u0 + f.nrm[0] * f.rho, f.dir[1] * f.u0 + f.nrm[1] * f.rho];
    const e1 = [f.dir[0] * f.u1 + f.nrm[0] * f.rho, f.dir[1] * f.u1 + f.nrm[1] * f.rho];
    const [, r] = along(st, m[0], m[1]);
    const a = along(st, e0[0], e0[1])[0], b = along(st, e1[0], e1[1])[0];
    out[r < st.rho ? 0 : 1].push({ u0: Math.min(a, b), u1: Math.max(a, b), len: Math.abs(b - a) });
  }
  for (const s of out) s.sort((x, y) => x.u0 - y.u0);
  return out;
}

const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/**
 * A side drawn as a dashed line: 4 or more pieces of about one length (the middle ones within 20% of their median, the
 * median 1 to 20 pt) with gaps between (median 0.8 pt or more, 60% of them over 0.4 pt).
 */
function dashed(side) {
  if (side.length < 4) return false;
  const inner = side.length > 4 ? side.slice(1, -1) : side;
  const lens = inner.map((f) => f.len);
  const m = median(lens);
  if (m > 20 || m < 1) return false;
  const dev = lens.reduce((s, x) => s + Math.abs(x - m), 0) / lens.length;
  if (dev > 0.2 * m) return false;
  const gaps = [];
  for (let i = 1; i < side.length; i++) gaps.push(side[i].u0 - side[i - 1].u1);
  const gm = median(gaps);
  return gm >= 0.8 && gaps.filter((g) => g > 0.4).length >= 0.6 * gaps.length;
}
/** A side with a solid piece at least 30 pt long and half the stretch - or pieces of 30 pt or more along most of it
 * (a long pipe broken by its labels, round 7). */
const solidSide = (side, span) => side.some((f) => f.len >= Math.max(30, 0.5 * span)) || side.filter((f) => f.len >= 30).reduce((t, f) => t + f.len, 0) >= 0.6 * span;

/** One wall dashed and the other solid: two pipes side by side (a supply drawn solid, its return dashed). */
export function oneSideDashed(st) {
  const [A, B] = sides(st);
  const span = st.u1 - st.u0;
  return (dashed(A) && solidSide(B, span)) || (dashed(B) && solidSide(A, span));
}

/** Closed at both ends: a line across it within 2 pt of each end. */
export function closedBox(st) {
  const us = [];
  for (const b of st.bands || []) for (const w of b.rungWalls || []) {
    const m = [w.dir[0] * (w.u0 + w.u1) / 2 + w.nrm[0] * w.rho, w.dir[1] * (w.u0 + w.u1) / 2 + w.nrm[1] * w.rho];
    us.push(along(st, m[0], m[1])[0]);
  }
  return us.some((u) => Math.abs(u - st.u0) <= 2) && us.some((u) => Math.abs(u - st.u1) <= 2);
}

/**
 * Cabinets (round 7): a unit ventilator along a classroom's outside wall, or a fan coil, drawn in the duct's pen as a
 * long closed box with its pipes beside it, pairs like a 12" duct going nowhere. A closed box with no size of its own
 * (a size it only has by its depth is none), at least 3 ft long, that nothing links to - no tap, elbow, joint,
 * transition, device, VAV box, break, crop or riser (a cap or an open end is not a link). Measured on the bench before
 * going in: 13 such boxes off two school plans and two off a lab's, none of them a duct the shops drew.
 * links: linkStretches' links (each end { s }, a tap's `stretch`). -> the indices of the stretches that are cabinets.
 */
export function cabinetsOf(stretches, links, ptPerFt) {
  const touched = new Set();
  for (const l of links) {
    if (l.kind === 'cap' || l.kind === 'open') continue;
    if (l.from) touched.add(l.from.s);
    if (l.to) touched.add(l.to.s);
    if (l.stretch != null) touched.add(l.stretch);
  }
  const out = [];
  stretches.forEach((st, i) => {
    if (touched.has(i) || st.vav || st.dropped || (st.size && !st.sizeByDepth)) return;
    if (st.u1 - st.u0 < 3 * ptPerFt || !closedBox(st)) return;
    out.push(i);
  });
  return out;
}

/**
 * (round 8) Cabinets named by a unit's tag written beside them - a wall unit's tag under it with no leader (a mini
 * split's, a cabinet unit heater's): each tag names the nearest cabinet within 3 ft of its text, each cabinet takes
 * one tag, the nearest pairs first. cabinets: stretches; tags: lines naming units ({ t, x0, y0, x1, y1 }); taken: tags
 * already naming a unit's box. -> Map(stretch -> tag).
 */
export function nameCabinets(cabinets, tags, ptPerFt, taken = new Set()) {
  const pairs = [];
  for (const st of cabinets) {
    for (const l of tags) {
      const t = String(l.t || '').trim();
      if (!t || taken.has(t)) continue;
      // the gap from the box (its length along the duct's way, its depth across) to the text's box
      const xs = [l.x0, l.x1], ys = [l.y0, l.y1];
      let d = Infinity;
      for (const x of xs) for (const y of ys) {
        const [u, r] = along(st, x, y);
        const du = Math.max(0, st.u0 - u, u - st.u1), dr = Math.max(0, Math.abs(r - st.rho) - st.dPt / 2);
        d = Math.min(d, Math.hypot(du, dr));
      }
      const [uc, rc] = along(st, (l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2);
      if (uc > st.u0 && uc < st.u1 && Math.abs(rc - st.rho) < st.dPt / 2) d = 0;
      if (d <= 3 * ptPerFt) pairs.push({ st, t, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  const out = new Map(), used = new Set();
  for (const p of pairs) {
    if (out.has(p.st) || used.has(p.t)) continue;
    out.set(p.st, p.t);
    used.add(p.t);
  }
  return out;
}

/**
 * (round 8) Units drawn in the duct's pen as a closed box with their tag written beside it - no leader, the box the
 * nearest to it, within 3 ft (a fan coil's tag past its end, the box and the plenum strip on it read as two ducts): that unit, as a tag written inside makes it (ducts.js leaveOutUnits) - a unit drawn so on its floor (a
 * fan coil, a unit heater or ventilator, a wall unit, an air handler; a rooftop unit's tag by a return duct is the duct's). The box has no size of its own, is
 * 1.5 to 8 ft long and 12" or wider, no more than four times as long as wide (a long return main capped at both ends, a
 * unit's tag written by it, was taken for the unit); what lies within a foot of it with no size goes with
 * it. tags: the view's units'
 * tag lines (`at`: a leader's end - those are leaveOutUnits'); found / shapes as leaveOutUnits keeps them.
 * -> the stretches left
 */
// the units drawn as a box on the floor they serve (a fan coil, a unit heater or ventilator, a split's wall unit, a small
// air handler) - not a rooftop unit or a fan, whose ducts are what the plan draws by their tag; (0.119.0) and the
// condensing units outside (ACCU, ACU, CU, CCU, ODU: refrigerant only, never duct - a set's three pads read as ducts)
// (0.120.0) and an inline fan's own box (VF, IF, SF, RF, CF, TF): the closed box beside its tag is the fan, and its ducts
// run to it (exports.js facesUnit) - an exhaust or supply fan on the roof (EF on a curb) keeps the older rule's reading
const INDOOR_UNIT = /^(?:FCU|BC|UH|CUH|HUH|EUH|UV|PTAC|SSHP|MSHP|DSHP|IDU|DH|AHU|ERV|HRV|ACCU|ACU|CU|CCU|ODU|VF|IF|SF|RF|CF|TF)-/;

/**
 * (0.119.0) Narrow double lines with no size whose two lines neither start nor end together and have no line across them
 * anywhere: lines side by side, not a duct's walls (three refrigerant lines from a condensing unit, each turning on its
 * own, read as two 6" ducts). A duct's walls end together, or a line runs across it (its end, a joint).
 */
export function linesSideBySide(st) {
  return !st.size && !st.vav && st.wIn < 10 && !!st.bands?.length && st.bands.every((b) => b.fit > 0.6 && !b.rungs);
}

/**
 * (0.119.0) An unsized pair lying wholly inside the walls of a wider duct running the same way, along 80% of its length
 * or more: that duct's own inner lines (a liner's outline), not a duct of its own. A duct stacked over another has a size.
 */
/**
 * (0.119.0) A louver drawn in the duct's pen as a thin box at the wall: an unsized pair under 12" wide that a louver note's
 * leader ends on (at: the leaders' ends) - the louver, not a 6" duct; the plenum behind it is the duct.
 */
export function louverOutline(st, at) {
  if (st.size || st.vav || st.wIn >= 12) return false;
  return at.some(([x, y]) => {
    const u = st.dir[0] * x + st.dir[1] * y, r = st.nrm[0] * x + st.nrm[1] * y;
    return u >= st.u0 - 2 && u <= st.u1 + 2 && Math.abs(r - st.rho) <= st.dPt / 2 + 2;
  });
}

export function linerInside(st, all) {
  if (st.size || st.vav) return false;
  const L = st.u1 - st.u0;
  return all.some((t) => {
    if (t === st || t.dPt < st.dPt + 2 || st.wIn > 0.8 * t.wIn) return false;
    const dot = st.dir[0] * t.dir[0] + st.dir[1] * t.dir[1];
    if (Math.abs(dot) < Math.cos(1.5 * Math.PI / 180)) return false;
    const mid = [(st.a[0] + st.b[0]) / 2, (st.a[1] + st.b[1]) / 2];
    const r = t.nrm[0] * mid[0] + t.nrm[1] * mid[1];
    if (Math.abs(r - t.rho) + st.dPt / 2 > t.dPt / 2 + 0.5) return false;
    const ua = t.dir[0] * st.a[0] + t.dir[1] * st.a[1], ub = t.dir[0] * st.b[0] + t.dir[1] * st.b[1];
    const over = Math.min(Math.max(ua, ub), t.u1) - Math.max(Math.min(ua, ub), t.u0);
    return over >= 0.8 * L;
  });
}

export function unitsBeside(stretches, tags, ptPerFt, found = [], shapes = []) {
  const ft = ptPerFt;
  // (a unit's box, not a length of duct: 1.5 to 8 ft long, no more than four times as long as it is wide)
  const boxes = stretches.filter((st) => {
    const L = st.u1 - st.u0;
    return (!st.size || st.sizeByDepth) && !st.vav && L >= 1.5 * ft && L <= 8 * ft && L <= 4 * st.dPt && st.wIn >= 12 && closedBox(st);
  });
  const pairs = [];
  for (const l of tags) {
    const t = String(l.t || '').trim();
    if (!t || l.at || found.includes(t) || !INDOOR_UNIT.test(t)) continue;
    for (const st of boxes) {
      let d = Infinity;
      for (const x of [l.x0, l.x1]) for (const y of [l.y0, l.y1]) {
        const [u, r] = along(st, x, y);
        d = Math.min(d, Math.hypot(Math.max(0, st.u0 - u, u - st.u1), Math.max(0, Math.abs(r - st.rho) - st.dPt / 2)));
      }
      if (d <= 3 * ft) pairs.push({ st, t, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  const named = new Map(), used = new Set();
  for (const p of pairs) {
    if (named.has(p.st) || used.has(p.t)) continue;
    // (the tag nearest this box, and this box the nearest to the tag)
    named.set(p.st, p.t);
    used.add(p.t);
  }
  // (0.119.0) condensing units on one pad side by side: their boxes' sides in line pair as one long box across them all
  // (two units 11 ft over both, a third duct of 28x28 the gap between them) - one outdoor unit's tag beside it for each
  // 8 ft of it names it, the first tag the box, the others the units on it
  const OUTDOOR = /^(?:ACCU|ACU|CU|CCU|ODU)-/;
  // (with a leader too: it ends on the unit's outer casing, a few points off the inner box that paired)
  const outs = tags.filter((l) => OUTDOOR.test(String(l.t || '').trim()) && !used.has(String(l.t).trim()) && !found.includes(String(l.t).trim()));
  for (const st of stretches) {
    const L = st.u1 - st.u0;
    if (named.has(st) || (st.size && !st.sizeByDepth) || st.vav || L <= 8 * ft || L > 30 * ft || st.wIn < 12) continue;
    const by = outs.filter((l) => {
      if (used.has(String(l.t).trim())) return false;
      const [u, r] = l.at ? along(st, l.at[0], l.at[1]) : along(st, l.cx ?? (l.x0 + l.x1) / 2, l.cy ?? (l.y0 + l.y1) / 2);
      return u >= st.u0 && u <= st.u1 && Math.abs(r - st.rho) - st.dPt / 2 <= (l.at ? 1 : 3) * ft;
    });
    if (by.length < Math.ceil(L / (8 * ft))) continue;
    named.set(st, String(by[0].t).trim());
    for (const l of by) { used.add(String(l.t).trim()); if (l !== by[0] && !found.includes(String(l.t).trim())) found.push(String(l.t).trim()); }
  }
  if (!named.size) return stretches;
  const B = [...named.keys()];
  for (const [st, t] of named) {
    if (!found.includes(t)) found.push(t);
    shapes.push({ tag: t, a: st.a.slice(), b: st.b.slice(), dir: st.dir.slice(), nrm: st.nrm.slice(), u0: st.u0, u1: st.u1, rho: st.rho, dPt: st.dPt, wIn: st.wIn });
  }
  const within = (p, X) => {
    const u = X.dir[0] * p[0] + X.dir[1] * p[1], r = X.nrm[0] * p[0] + X.nrm[1] * p[1];
    return u >= X.u0 - ft && u <= X.u1 + ft && Math.abs(r - X.rho) <= X.dPt / 2 + ft;
  };
  return stretches.filter((st) => !named.has(st) && (st.size || st.vav || !B.some((X) => within(st.a, X) && within(st.b, X))));
}

// a room's or a tag's name: a number (214, 2.14, B215A, MRX-4) or a few letters with a number (K2, KT3, MRX4) - not a
// duct size, not an equipment tag written with a dash and more (RTU-1 is the units' rule: ducts.js leaveOutUnits)
const TAG_WORD = /^(?:[A-Z]{1,4}[-.]?)?\d{1,4}(?:\.\d{1,2})?[A-Z]?$|^[A-Z]{1,4}\d{0,3}[A-Z]?$/;

/**
 * A tag's box: no longer than 5 ft, no wider than 30", closed at both ends, a room's or a tag's name (7 characters at
 * most) inside its walls. lines: the view's lines of text; isEquipTag(text): a unit's or a VAV box's tag (its box is
 * the unit, or the box's casing: other rules' to read). -> the name, or null.
 */
export function tagBoxOf(st, lines, ptPerFt, isEquipTag = () => false) {
  if (st.u1 - st.u0 > 5 * ptPerFt || st.wIn > 30 || !closedBox(st)) return null;
  for (const l of lines) {
    const [u, r] = along(st, l.cx, l.cy);
    if (u <= st.u0 + 1 || u >= st.u1 - 1 || Math.abs(r - st.rho) > st.dPt / 2 - 0.5) continue;
    const t = norm(l.t);
    if (t.length <= 7 && TAG_WORD.test(t) && !sizeLabel(t) && !isEquipTag(t)) return t;
  }
  return null;
}

/**
 * Pipes drawn as a solid line with a dashed one beside it where every dash paired with the solid line on its own (a
 * short stretch a dash long, all of them on one face - round 7: refrigerant lines read as a duct in 9-point pieces):
 * the stretches with no size that share a face whose other walls, put in a row along it, are a dash pattern.
 */
function dashedAlongOne(stretches) {
  const byFace = new Map();
  for (const st of stretches) {
    if (st.size && !st.sizeByDepth) continue;
    for (const b of st.bands || []) for (const f of b.faces || []) (byFace.get(f) || byFace.set(f, []).get(f)).push({ st, b });
  }
  const out = new Set();
  for (const [F, list] of byFace) {
    if (list.length < 3) continue;
    // the other walls' pieces along the shared face
    const pieces = [];
    for (const { b } of list) {
      for (const g of b.faces) {
        if (g === F) continue;
        const a = F.dir[0] * (g.dir[0] * g.u0 + g.nrm[0] * g.rho) + F.dir[1] * (g.dir[1] * g.u0 + g.nrm[1] * g.rho);
        const c = F.dir[0] * (g.dir[0] * g.u1 + g.nrm[0] * g.rho) + F.dir[1] * (g.dir[1] * g.u1 + g.nrm[1] * g.rho);
        pieces.push({ u0: Math.min(a, c), u1: Math.max(a, c), len: Math.abs(c - a) });
      }
    }
    pieces.sort((x, y) => x.u0 - y.u0);
    const uniq = pieces.filter((x, i) => i === 0 || Math.abs(x.u0 - pieces[i - 1].u0) > 0.05 || Math.abs(x.u1 - pieces[i - 1].u1) > 0.05);
    const span = uniq.length ? uniq[uniq.length - 1].u1 - uniq[0].u0 : 0;
    if (dashed(uniq) && F.u1 - F.u0 >= 0.8 * span) for (const { st } of list) out.add(st);
  }
  return out;
}

/** (round 9) The view's walls by their line (angle in 0.6 degree steps, place across in 0.3 pt): dashOfLine's index. */
export function lineIndex(walls) {
  const m = new Map();
  for (const w of walls) {
    const k = `${Math.round(w.theta / (0.6 * DEG))}|${Math.round(w.rho / 0.3)}`;
    (m.get(k) || m.set(k, []).get(k)).push(w);
  }
  return m;
}
/**
 * (round 9) A wall that is one piece of a line drawn in pieces (a dashed line, long and short dashes, a pipe broken by its
 * valves): on its line, other pieces carry on both before and after it, each a gap of 0.5 pt up to 1.5 times this piece
 * from the last, the gaps next to it alike (within 20%: a dash pattern; the piece 1 to 25 pt long). lineOf:
 * lineIndex(walls). A double line no longer than such a piece is that piece across from another line (a pipe's centre-line
 * dash across from the last piece of another pipe read as a 28" duct), not a duct: a duct's wall is one line along it.
 */
export function dashOfLine(face, lineOf) {
  const len = face.u1 - face.u0;
  if (len < 1 || len > 25) return false;
  const kt = Math.round(face.theta / (0.6 * DEG)), kr = Math.round(face.rho / 0.3);
  const on = [];
  for (const dt of [-1, 0, 1]) for (const dr of [-1, 0, 1]) for (const w of lineOf.get(`${kt + dt}|${kr + dr}`) || []) {
    if (w !== face && Math.abs(w.rho - face.rho) < 0.35 && Math.abs(w.theta - face.theta) < 0.6 * DEG) on.push(w);
  }
  const n = [0, 0], first = [null, null];
  for (const sgn of [1, -1]) {
    let cur = face;
    for (let k = 0; k < 20; k++) {
      // (the nearest piece on that way)
      let next = null, best = Infinity;
      for (const w of on) {
        const g = sgn > 0 ? w.u0 - cur.u1 : cur.u0 - w.u1;
        if (g >= 0.5 && g <= 1.5 * len && g < best) { best = g; next = w; }
      }
      if (!next) break;
      if (cur === face) first[sgn > 0 ? 0 : 1] = best;
      n[sgn > 0 ? 0 : 1]++;
      cur = next;
    }
  }
  // (the line carries on past it both ways with gaps alike: a dashed line's pattern - not a duct's wall broken by a main
  // crossing it, its gaps that duct's width on one side and something else's on the other)
  return n[0] >= 1 && n[1] >= 1 && Math.abs(first[0] - first[1]) <= Math.max(1, 0.2 * Math.max(first[0], first[1]));
}

/** A unit's tag (isEquipTag) written inside a stretch's walls. */
function unitInside(st, lines, isEquipTag) {
  if (!isEquipTag) return false;
  return lines.some((l) => {
    const [u, r] = along(st, l.cx, l.cy);
    return u > st.u0 && u < st.u1 && Math.abs(r - st.rho) < st.dPt / 2 && isEquipTag(norm(l.t));
  });
}

/**
 * The stretches with no size of their own that are pipes or tag boxes, taken out. pipeLbls: pipeLabels' list; lines:
 * the view's lines of text; isEquipTag: as tagBoxOf takes it. -> { keep, out } (keep in the order given).
 */
// (0.119.0) an instrument's or a control's tag: an airflow station, a sensor, a smoke detector, a damper's operator
// (AFMS-1, T-4, TT, H-1, SD, D-3-1) - its small box drawn on a duct's side is no duct
export const INSTRUMENT_TAG = /^(?:AFMS|AFM|FMS|TT|T|H|RH|SD|DP|P|PS|FS|CO|CO2|LS|SP|MD|D|EP|AT)(?:-\d+[A-Z]?(?:-\d+)?)?$/;

/** An instrument's box: no longer than 3 ft, no wider than 8", unsized, with an instrument tag's leader ending on it. */
export function instrumentOf(st, instLbls, ptPerFt) {
  if (st.size || st.wIn > 8 || st.u1 - st.u0 > 3 * ptPerFt) return null;
  for (const { l, at } of instLbls) {
    if (!at) continue;
    const [ua, ra] = along(st, at[0], at[1]);
    if (ua >= st.u0 - 3 && ua <= st.u1 + 3 && Math.abs(ra - st.rho) <= st.dPt / 2 + 3) return norm(l.t);
  }
  return null;
}

export function notDuct(stretches, { pipeLbls = [], instLbls = [], lines = [], ptPerFt, isEquipTag, walls = null }) {
  const keep = [], out = [];
  const left = (st, kind, why, text) => out.push({ kind, why, text: text || '', a: st.a.slice(), b: st.b.slice(), dPt: st.dPt, wIn: st.wIn });
  // the lines of the pipes found: another double line made with one of them is a pipe's line paired with something
  // else (round 7: a corridor's pipe paired with a duct's wall 7 ft away read as an 86" duct)
  const pipeFaces = new Set();
  const facesOf = (st) => (st.bands || []).flatMap((b) => b.faces || []);
  const rest = [];
  const dashPairs = dashedAlongOne(stretches);
  const lineOf = walls ? lineIndex(walls) : null;
  for (const st of stretches) {
    // (a size shown by its depth alone does not outweigh a pipe's label or dashes on the double line)
    if (st.size && !st.sizeByDepth) { keep.push(st); continue; }
    const pipe = pipeLabelOf(st, pipeLbls, ptPerFt);
    if (pipe) { left(st, 'pipe', 'label', pipe); for (const f of facesOf(st)) pipeFaces.add(f); continue; }
    if (oneSideDashed(st) || dashPairs.has(st)) { left(st, 'pipe', 'dashed'); for (const f of facesOf(st)) pipeFaces.add(f); continue; }
    // (round 9) a double line only as long as one piece of a line drawn in pieces that carries on past it (a dashed pipe's
    // dash across from another line), not a duct: a duct's wall is one line along it
    if (lineOf && facesOf(st).some((f) => st.u1 - st.u0 <= 1.3 * (f.u1 - f.u0) + 1 && dashOfLine(f, lineOf))) { left(st, 'pipe', 'dashes'); continue; }
    rest.push(st);
  }
  // (round 8) the same pipe on past a break (its label written once, a fitting or a riser drawn between): a double line
  // with no size of its own in line with one left out as a pipe - its way, its middle line and its width, within 6 ft -
  // is that pipe too
  // (from a pipe its label names: one told by its dashes alone - a hidden duct's end can look so - leads nowhere)
  const pipes = stretches.filter((st) => out.some((o) => o.kind === 'pipe' && o.why === 'label' && o.a[0] === st.a[0] && o.a[1] === st.a[1] && o.b[0] === st.b[0] && o.b[1] === st.b[1]));
  const inLine = (st, P) => {
    if (Math.abs(st.dir[0] * P.dir[0] + st.dir[1] * P.dir[1]) < Math.cos(3 * Math.PI / 180) || Math.abs(st.dPt - P.dPt) > 2) return false;
    const m = [(st.a[0] + st.b[0]) / 2, (st.a[1] + st.b[1]) / 2];
    if (Math.abs(P.nrm[0] * m[0] + P.nrm[1] * m[1] - P.rho) > 1.5) return false;
    const u0 = Math.min(P.dir[0] * st.a[0] + P.dir[1] * st.a[1], P.dir[0] * st.b[0] + P.dir[1] * st.b[1]);
    const u1 = Math.max(P.dir[0] * st.a[0] + P.dir[1] * st.a[1], P.dir[0] * st.b[0] + P.dir[1] * st.b[1]);
    return Math.max(u0 - P.u1, P.u0 - u1) <= 6 * ptPerFt;
  };
  // (or turning: an end of it at an end of the pipe, square to it, as wide)
  const turning = (st, P) => {
    if (Math.abs(st.dPt - P.dPt) > 2 || Math.abs(st.dir[0] * P.dir[0] + st.dir[1] * P.dir[1]) > Math.sin(10 * Math.PI / 180)) return false;
    const reach = Math.max(st.dPt, P.dPt) + 3;
    return [st.a, st.b].some((p) => [P.a, P.b].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= reach));
  };
  for (let grew = true; grew;) {
    grew = false;
    for (let i = rest.length - 1; i >= 0; i--) {
      const st = rest[i];
      if (st.size || !pipes.some((P) => inLine(st, P) || turning(st, P))) continue;
      left(st, 'pipe', 'in line');
      for (const f of facesOf(st)) pipeFaces.add(f);
      pipes.push(st);
      rest.splice(i, 1);
      grew = true;
    }
  }
  // (round 8) a wall of a duct its size names is no other duct's: an unlabelled double line made with one, wider than that
  // duct, is its wall paired with a pipe or a line beyond it (a duct's wall and a pipe beyond it read as a duct far wider than it)
  const sizedFaces = new Map();
  for (const st of stretches) if (st.size && !st.sizeByDepth) for (const f of facesOf(st)) sizedFaces.set(f, Math.max(sizedFaces.get(f) || 0, st.dPt));
  for (const st of rest) {
    if (!st.size && facesOf(st).some((f) => sizedFaces.has(f) && st.dPt > 1.25 * sizedFaces.get(f)) && !unitInside(st, lines, isEquipTag)) { left(st, 'pipe', 'wall'); continue; }
    // (only a wide one: no duct that wide goes unlabelled, and a narrow one beside a pipe can be a real duct's wall;
    // not a unit's outline with its tag inside - the units' rule takes it, and what is drawn inside it, out)
    if (!st.size && st.wIn >= 30 && facesOf(st).some((f) => pipeFaces.has(f)) && !unitInside(st, lines, isEquipTag)) { left(st, 'pipe', 'beside'); continue; }
    if (st.size) { keep.push(st); continue; }
    const tag = tagBoxOf(st, lines, ptPerFt, isEquipTag);
    if (tag) { left(st, 'tag', 'box', tag); continue; }
    const inst = instrumentOf(st, instLbls, ptPerFt);
    if (inst) { left(st, 'tag', 'instrument', inst); continue; }
    keep.push(st);
  }
  // (in the order given)
  const order = new Map(stretches.map((st, i) => [st, i]));
  keep.sort((a, b) => order.get(a) - order.get(b));
  return { keep, out };
}

/** The takeoff's notes for what was left out (one line per kind, with the texts read as examples). */
export function notDuctFlags(list) {
  const flags = [];
  const examples = (xs) => {
    const u = [...new Set(xs.map((x) => x.text).filter(Boolean))];
    return u.length ? ` (${u.join(', ')})` : '';
  };
  const byLabel = list.filter((x) => x.kind === 'pipe' && x.why === 'label');
  const byDash = list.filter((x) => x.kind === 'pipe' && (x.why === 'dashed' || x.why === 'beside'));
  const boxes = list.filter((x) => x.kind === 'tag');
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  if (byLabel.length) flags.push(`${n(byLabel.length, 'double line', 'double lines')} with a pipe size or service${examples(byLabel)} on ${byLabel.length === 1 ? 'it' : 'them'} left out: piping, not duct.`);
  if (byDash.length) flags.push(`${n(byDash.length, 'double line', 'double lines')} with one side dashed and the other solid left out: two pipes, not duct.`);
  // (round 9)
  const byDashes = list.filter((x) => x.kind === 'pipe' && x.why === 'dashes');
  if (byDashes.length) flags.push(`${n(byDashes.length, 'double line', 'double lines')} only as long as one piece of a line drawn in pieces (a dashed pipe) left out: that line across from another, not duct.`);
  // (round 8)
  const inLine = list.filter((x) => x.kind === 'pipe' && x.why === 'in line');
  if (inLine.length) flags.push(`${n(inLine.length, 'double line', 'double lines')} in line with a pipe left out: the same pipe past a fitting or a break, not duct.`);
  const walls = list.filter((x) => x.kind === 'pipe' && x.why === 'wall');
  if (walls.length) flags.push(`${n(walls.length, 'double line', 'double lines')} made with a labelled duct's wall and a line beyond it left out: not duct.`);
  const units = list.filter((x) => x.kind === 'unit' && x.why !== 'tagged');
  if (units.length) flags.push(`${n(units.length, 'closed box', 'closed boxes')} with no size, connected to nothing, left out: a unit or a cabinet (a unit ventilator, a fan coil) drawn in the duct's pen, not duct.`);
  // (round 8: the ones a unit's tag beside them names are those units - said with the units' boxes, exports.js)
  if (boxes.length) flags.push(`${n(boxes.length, 'small box', 'small boxes')} with a room or tag name${examples(boxes)} inside left out: ${boxes.length === 1 ? 'a tag' : 'tags'}, not duct.`);
  const leads = list.filter((x) => x.kind === 'leader');
  if (leads.length) flags.push(`${n(leads.length, 'double line', 'double lines')} made of two labels' leaders side by side left out: leaders, not duct.`);
  return flags;
}
