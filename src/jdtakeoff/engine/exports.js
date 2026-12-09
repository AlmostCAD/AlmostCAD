// What JD Takeoff hands on (pure): a plan view as a takeoff for JDcad's TAKEOFF workspace (the "design" shape
// src/takeoff/job.js reads: runs with plan points and a size per piece, VAV boxes, air devices, rooms, schedules), the
// whole set as the takeoff engine's job.json v0 (what JDuctCAM's job import reads), JDuctCAM fitting items built from
// the same shop-real model JDcad builds, and the takeoff list as CSV.
import { normalizeJob, sizeText, airMount, parseAirType } from '../../takeoff/job.js';
import { solveHeights } from '../../takeoff/elevate.js';
import { jductcamFromJob } from '../../takeoff/jductcam.js';
import { ENGINE_VERSION } from './index.js';
import { assignSystems, sysOfTag, sysWord } from './systems.js';
import { notDuctFlags } from './notduct.js';
import { splitsOfDesign, crossOrder } from './fittings.js';
import { attachVertOffsets } from './vertoffsets.js';
import { invertMatrix } from './pageread.js';
import { sizeLabel } from './ducts.js';
import { squareTo, SHEET_AXES } from './geom.js';
import { vavCasingField, withScheduleSize } from './equipsize.js';
import STANDARDS from '../standards.json' with { type: 'json' };

/** A shop number from standards.json (group.key). */
const num = (group, key) => STANDARDS[group]?.[key]?.value;

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

/** A size as the design takeoff writes it: [w, d] rect, [w, d, 'o'] flat oval, [dia] round. */
function sizeArr(s) {
  if (!s) return null;
  if (s.shape === 'round') return [s.w];
  if (s.shape === 'oval') return [Math.max(s.w, s.d), Math.min(s.w, s.d), 'o'];
  return [s.w, s.d];
}

// what a mark on a duct is in JDcad's TAKEOFF / JDuctCAM, by the duct's shape (an accessory in its straight)
const MARK_TYPE = {
  vd: { rect: 'damper_sleeve_rect', round: 'round_damper', oval: 'oval_damper' },
  fd: { rect: 'fire_damper', round: 'fire_damper', oval: 'fire_damper' },
  sd: { rect: 'smoke_damper', round: 'smoke_damper', oval: 'smoke_damper' },
  fsd: { rect: 'fire_smoke_damper', round: 'fire_smoke_damper', oval: 'fire_smoke_damper' },
  md: { rect: 'motorized_damper', round: 'motorized_damper', oval: 'motorized_damper' },
  bdd: { rect: 'backdraft_damper', round: 'backdraft_damper', oval: 'backdraft_damper' },
  ap: { rect: 'straight_access_door', round: 'saddle_access_panel', oval: 'access_door' },
  hc: { rect: 'duct_coil', round: 'duct_coil', oval: 'duct_coil' },
  edh: { rect: 'duct_heater', round: 'duct_heater', oval: 'duct_heater' },
};
const MARK_WORD = { vd: 'VD', fd: 'FD', sd: 'SD', fsd: 'FSD', bdd: 'BDD', md: 'MOD', ap: 'AP', hc: 'HC', edh: 'EDH' };

/**
 * The plan's marks (dampers, access panels: marks.js) on the design's runs: Map(run id -> [{ xy (ft), type, mark,
 * flag? }]) - each on the run whose duct it sits on (its centreline within the duct's half width and a little), as
 * an accessory of that run's shape; a mark on no run is left out (counted in the flags).
 */
function marksOnRuns(plan, runs, ft, ppf) {
  const out = new Map();
  let lost = 0;
  for (const m of plan.marks || []) {
    let best = null;
    for (const r of runs) {
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i], b = r.pts[i + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
        const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((m.at[0] - a[0]) * dx + (m.at[1] - a[1]) * dy) / L2)) : 0;
        const d = Math.hypot(a[0] + dx * t - m.at[0], a[1] + dy * t - m.at[1]);
        const sz = r.sizes[Math.min(i, r.sizes.length - 1)];
        const half = ((sz?.shape === 'round' ? sz.w : sz?.w || 12) / 12) * ppf / 2;
        if (d <= half + 0.5 * ppf && (!best || d < best.d)) best = { r, d, at: [a[0] + dx * t, a[1] + dy * t], size: sz };
      }
    }
    if (!best) { lost++; continue; }
    const shape = best.size?.shape === 'round' ? 'round' : best.size?.shape === 'oval' ? 'oval' : 'rect';
    const type = MARK_TYPE[m.kind]?.[shape];
    if (!type) continue;
    const list = out.get(best.r.id) || [];
    list.push({ xy: ft(best.at), type, mark: m.text || MARK_WORD[m.kind], kind: m.kind, ...(m.conf === 'review' ? { flag: m.how === 'label' ? 'the mark was read, its symbol was not: check' : 'the symbol was read, its mark was not: check' } : {}) });
    out.set(best.r.id, list);
  }
  return { byRun: out, lost };
}

/** A drawn width with no label: the nearest whole inch (an even inch above 12"), square. */
function drawnSize(wIn) {
  const w = wIn > 12 ? 2 * Math.round(wIn / 2) : Math.max(4, Math.round(wIn));
  return { shape: 'rect', w, d: w };
}

const SYS_OF_SERVICE = { SA: 'SA', RA: 'RA', EA: 'EA', TA: 'TA', OA: 'OA' };

/** A run's piece k (pieces of one size in line are one piece): its stretches, drawn width (at one end), length in feet. */
const partOf = (r, k) => r.raw.parts?.[k] || [r.raw.stretches[Math.min(k, r.raw.stretches.length - 1)]];

/**
 * What a settled run is made of, from its size labels ("24X12 SA-AL", "20X20 SA-AL-DW"): { mat (the run's: the most
 * of its labels'), walls (each piece's: 'double' | 'lined' | null, in the run's order) }. A piece with no label of its
 * own takes the wall of the labelled piece it runs on from at the same size (a size change, or another label, stops it).
 */
export function madeOfRun(st, r) {
  const votes = {}, serves = {};
  for (const s of r.raw.stretches || []) if (st[s]?.mat) votes[st[s].mat] = (votes[st[s].mat] || 0) + 1;
  // (round 8: what its labels say it serves - a boiler's flue, its combustion air: the line's System in the takeoff)
  for (const s of r.raw.stretches || []) if (st[s]?.service) serves[st[s].service] = (serves[st[s].service] || 0) + 1;
  const service = Object.entries(serves).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const mat = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const n = r.sizes.length;
  const sizes = r.flip ? r.sizes.slice().reverse() : r.sizes;
  // (a piece with a label of its own: its wall, or none; undefined - no label)
  const walls = Array.from({ length: n }, (_, k) => {
    const own = partOf(r, k).map((i) => st[i]).filter((x) => x?.label);
    return own.length ? (own.find((x) => x.wall)?.wall || null) : undefined;
  });
  const same = (a, b) => !!a && !!b && a.shape === b.shape && a.w === b.w && a.d === b.d;
  for (let changed = true; changed;) {
    changed = false;
    for (let k = 0; k < n; k++) {
      if (walls[k] !== undefined) continue;
      const j = [k - 1, k + 1].find((x) => x >= 0 && x < n && walls[x] !== undefined && same(sizes[x], sizes[k]));
      if (j !== undefined) { walls[k] = walls[j]; changed = true; }
    }
  }
  const out = walls.map((w) => w || null);
  return { mat, walls: r.flip ? out.reverse() : out, ...(service ? { service } : {}) };
}
function pieceW(st, r, k, atEnd = false) { const p = partOf(r, k); return st[p[atEnd ? p.length - 1 : 0]]?.wIn ?? -9; }
/** The least distance between segments ab and cd (0 when they cross). */
function segGap(a, b, c, d) {
  const cr = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  if (Math.sign(cr(a, b, c)) * Math.sign(cr(a, b, d)) < 0 && Math.sign(cr(c, d, a)) * Math.sign(cr(c, d, b)) < 0) return 0;
  const pt = (p, u, v) => {
    const vx = v[0] - u[0], vy = v[1] - u[1], l2 = vx * vx + vy * vy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - u[0]) * vx + (p[1] - u[1]) * vy) / l2)) : 0;
    return Math.hypot(p[0] - u[0] - t * vx, p[1] - u[1] - t * vy);
  };
  return Math.min(pt(a, c, d), pt(b, c, d), pt(c, a, b), pt(d, a, b));
}

/**
 * A device's neck as a runout drawn `wIn` wide meets it: a round neck drawn its diameter, a rectangular one drawn as
 * either side (within an inch) - the size, with the drawn side first; else null. t: the air device type.
 */
const neckOf = (t) => t?.neck || (t?.neckIn > 0 ? { shape: 'round', w: t.neckIn, d: t.neckIn } : null);
/**
 * Where the takeoff's 0,0 and its x axis sit on the PDF page, for the sheet under it in TAKEOFF (which draws the page
 * in its own user space, unrotated): the plan's origin taken back from the shown frame the engine reads in (a turned
 * sheet: pageread.js shownFrame), and the angle of the plan's x axis on the page (counter-clockwise; left out at 0).
 */
/**
 * The plan view's region on the page, in the page's own points (as origin_pt: the page turned back when it is shown
 * turned), [x0, y0, x1, y1], or null. AlmostCAD draws the sheet over all of it (round 7: the gym of a partial plan, with
 * nothing taken off there yet, had no sheet under it to take its risers off).
 */
export function viewOnPage(plan) {
  const r = plan?.region;
  if (!Array.isArray(r) || r.length !== 4 || !r.every(Number.isFinite)) return null;
  const m = plan?.frame?.shown;
  const inv = m && !(m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0) ? invertMatrix(m) : null;
  const pts = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([x, y]) => (inv ? [inv[0] * x + inv[2] * y + inv[4], inv[1] * x + inv[3] * y + inv[5]] : [x, y]));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => Math.round(v * 10) / 10);
}

export function sheetPlacement(plan, ox, oy) {
  const m = plan?.frame?.shown;
  if (!m || (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0)) return { origin_pt: [ox, oy] };
  const inv = invertMatrix(m);
  const origin = [inv[0] * ox + inv[2] * oy + inv[4], inv[1] * ox + inv[3] * oy + inv[5]].map((v) => Math.round(v * 1000) / 1000);
  const deg = ((Math.round((Math.atan2(inv[1], inv[0]) * 180) / Math.PI) % 360) + 360) % 360;
  return deg ? { origin_pt: origin, rotation_deg: deg } : { origin_pt: origin };
}

export function neckSize(t, wIn) {
  const n = neckOf(t);
  if (!n || !(wIn > 0)) return null;
  if (n.shape === 'round') return Math.abs(n.w - wIn) <= 1 ? { shape: 'round', w: n.w, d: n.w } : null;
  if (Math.abs(n.w - wIn) <= 1) return { shape: 'rect', w: n.w, d: n.d };
  if (Math.abs(n.d - wIn) <= 1) return { shape: 'rect', w: n.d, d: n.w };
  return null;
}

/** Every stretch of piece k drawn within `tol` inches of `w` (a piece can hold several unlabelled stretches). */
function pieceAll(st, r, k, w, tol = 1) { return partOf(r, k).every((i) => Math.abs((st[i]?.wIn ?? -99) - w) <= tol); }
function pieceFt(st, r, k, ppf) { return partOf(r, k).reduce((a, i) => a + (st[i]?.a && st[i]?.b ? Math.hypot(st[i].b[0] - st[i].a[0], st[i].b[1] - st[i].a[1]) : Infinity), 0) / ppf; }

/**
 * A runout that stops short of its air device (the flex or the collar between them is not drawn as duct): an open or
 * capped end whose piece has no size label, drawn as wide as a device's neck (a round neck's diameter or either side of
 * a rectangular one, within an inch, the air device schedule), with that device within three feet ahead of it (50
 * degrees either side: a 45-degree boot onto it too) and no other duct between. The nearest wins; a second one nearly
 * as near leaves it to check, and a device another run already reaches takes no second runout. The end becomes that
 * device's (the drawn end stays where it is). Runs are in the engine's order here (not yet turned round).
 */
export function bindNearDevices(plan, runs, airTypes = {}) {
  const ppf = plan.ptPerFt || 9;
  const st = plan.stretches;
  const R = 3 * ppf;
  const busy = new Set();
  for (const r of runs) for (const l of [r.startL, r.endL]) if (l?.kind === 'device') busy.add(l.device);
  const offers = [];
  for (const r of runs) {
    const n = r.raw.sizes.length;
    for (const side of ['end', 'start']) {
      const l = side === 'end' ? r.endL : r.startL;
      if (!l || (l.kind !== 'open' && l.kind !== 'cap')) continue;
      const k = side === 'end' ? n - 1 : 0;
      if (r.raw.sizes[k]) continue;
      const wIn = pieceW(st, r, k, side === 'end');
      if (!(wIn > 0)) continue;
      const p = side === 'end' ? r.pts[r.pts.length - 1] : r.pts[0];
      const q = side === 'end' ? r.pts[r.pts.length - 2] : r.pts[1];
      if (!q) continue;
      const L = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
      const dir = [(p[0] - q[0]) / L, (p[1] - q[1]) / L];
      const near = [];
      plan.devices.forEach((d, di) => {
        if (!d.letter || !neckSize(airTypes[d.letter], wIn) || busy.has(di)) return;
        const c = [Math.max(d.x0, Math.min(p[0], d.x1)), Math.max(d.y0, Math.min(p[1], d.y1))];
        const dist = Math.hypot(c[0] - p[0], c[1] - p[1]);
        if (dist > R) return;
        const toC = [d.cx - p[0], d.cy - p[1]];
        const lc = Math.hypot(toC[0], toC[1]) || 1;
        if (dist > 0 && (toC[0] * dir[0] + toC[1] * dir[1]) / lc < Math.cos(50 * Math.PI / 180)) return; // ahead (a 45-degree boot onto it too), unless on it
        // not across another duct between them
        const own = new Set(r.raw.stretches);
        if (st.some((o, oi) => !own.has(oi) && o?.a && o?.b && segGap(p, c, o.a, o.b) < o.dPt / 2)) return;
        near.push({ di, dist });
      });
      near.sort((a, b) => a.dist - b.dist);
      if (!near.length) continue;
      if (near[1] && near[1].dist - near[0].dist < 0.5 * ppf) continue; // two about as near: left to check
      offers.push({ r, side, di: near[0].di, dist: near[0].dist, at: p, from: l.from });
    }
  }
  // closest first, one runout to a device
  offers.sort((a, b) => a.dist - b.dist);
  for (const o of offers) {
    if (busy.has(o.di)) continue;
    busy.add(o.di);
    const link = { kind: 'device', device: o.di, at: o.at, from: o.from, to: null, near: true };
    if (o.side === 'end') o.r.endL = link; else o.r.startL = link;
  }
  return runs;
}

/**
 * One plan view's reading, settled: ids for runs and devices, each run's system and source, the VAV each supply
 * device hangs on. Shared by every output so they agree. -> { runs, devices, vavs, rooms }
 */
export function settlePlan(plan, airTypes = {}, vavRows = new Map()) {
  const ppf = plan.ptPerFt;
  const st = plan.stretches;
  // runs: system from their stretches (labels, carried), else from what they reach
  const runs = plan.runs.map((r, i) => {
    // its system: from a label on it (12"x10" RA), else from the air device it serves, else as carried along
    const vote = (own) => {
      const v = {};
      for (const s of r.stretches) if (st[s]?.sys && (st[s].sysFrom === 'label') === own) v[st[s].sys] = (v[st[s].sys] || 0) + 1;
      return Object.entries(v).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    };
    const sysL = vote(true), sysC = vote(false);
    const lenPt = r.pts.slice(1).reduce((a, q, k) => a + Math.hypot(q[0] - r.pts[k][0], q[1] - r.pts[k][1]), 0);
    // an unlabelled piece: past a change of width from a sized one, its drawn width with that one's depth and shape
    // (carrySizes' sizeW), else its drawn width, square
    const sizes = r.sizes.map((sz, k) => { const s0 = st[(r.parts?.[k] || [r.stretches[Math.min(k, r.stretches.length - 1)]])[0]]; return sz || (s0?.sizeW ? { ...s0.sizeW } : drawnSize(s0?.wIn || 8)); });
    return { i, raw: r, sys: null, sysL, sysC, lenFt: lenPt / ppf, pts: r.pts.slice(), sizes, startL: r.start, endL: r.end, unsized: r.sizes.some((x) => !x) };
  });
  const devOf = (l) => (l && l.kind === 'device' ? plan.devices[l.device] : null);
  bindNearDevices(plan, runs, airTypes);
  // a runout with no size label that ends on an air device takes the device's neck from the air device schedule (round,
  // or rectangular drawn as either side): the unlabelled pieces next to the device drawn that wide (within an inch) - a
  // runout is its neck's size unless noted, and two sources agree (the schedule and the drawing). Done before anything
  // turns a run around.
  for (const r of runs) {
    if (!r.unsized) continue;
    const n = r.raw.sizes.length;
    const filled = new Set();
    for (const [l, from, step] of [[r.endL, n - 1, -1], [r.startL, 0, 1]]) {
      // (round 11: one drawn on hidden under a main to it too - the shop drawings build every runout round at its
      // diffuser's neck, the ones passing under a main as well; before, those kept their drawn size, 6x6)
      const d = devOf(l);
      const t = d?.letter ? airTypes[d.letter] : null;
      if (!neckOf(t)) continue;
      for (let k = from; k >= 0 && k < n && !r.raw.sizes[k] && !filled.has(k); k += step) {
        const z = neckSize(t, pieceW(st, r, k));
        if (!z || !pieceAll(st, r, k, z.w)) break;
        r.sizes[k] = z;
        filled.add(k);
        r.neckOf = d.letter;
      }
    }
    if (filled.size) {
      r.filled = filled;
      r.unsized = r.raw.sizes.some((x, k) => !x && !filled.has(k));
    }
  }
  // a piece of double line joined to nothing at either end (capped or open) and under 2 feet long: no duct to take off
  // (a symbol's parallel lines, or a scrap the linking could not place); counted in a flag, not listed
  for (const r of runs) {
    const loose = (l) => !l || l.kind === 'open' || l.kind === 'cap' || l.kind === 'riser';
    r.fragment = loose(r.startL) && loose(r.endL) && r.lenFt < (r.startL?.kind === 'riser' || r.endL?.kind === 'riser' ? 3 : 2) && !r.raw.sizes.some(Boolean); // a size tag on it: a duct
    // (and a box of double line joined to nothing, under 8 feet, its unit's tag within a foot and a half of it - or
    // three feet, the nearest tag: round 7, a fan coil's tag written beside it, under a size - a unit heater's,
    // a fan's or a fan coil's outline drawn in the duct's pen)
    if (loose(r.startL) && loose(r.endL) && r.lenFt < 8 && !r.raw.sizes.some(Boolean)) {
      const gap = (e) => Math.min(...r.raw.pts.slice(1).map((q, k) => segGap([e.x, e.y], [e.x, e.y], r.raw.pts[k], q)));
      const tags = (plan.equipment || []).map((e) => ({ e, d: gap(e) - (e.size || 0) })).sort((a, b) => a.d - b.d);
      // (the farther tag only for a box a unit's shape - short and wide; a unit heater's 10" duct beside its tag is duct)
      const wIn = plan.stretches?.[r.raw.stretches?.[0]]?.wIn ?? 0;
      const near = tags.find((x) => x.d < 1.5 * ppf) || (tags[0] && tags[0].d < 3 * ppf && r.lenFt >= 1.5 && r.lenFt <= 5 && wIn >= 16 ? tags[0] : null);
      if (near) { r.fragment = true; r.outlineOf = near.e.tag; }
    }
  }
  // a duct's capped or open end on a unit's outline (within a few inches of it): the duct runs to that unit
  const outlines = runs.filter((r) => r.outlineOf);
  for (const r of runs) {
    if (r.outlineOf) continue;
    for (const side of ['startL', 'endL']) {
      const l = r[side];
      // (a duct butting the unit's side reads as a tap into its outline)
      const into = l?.kind === 'tap' ? outlines.find((q) => q.raw.stretches.includes(l.stretch)) : null;
      if (into) { r[side] = { kind: 'unit', tag: into.outlineOf, from: l.from, at: l.at }; continue; }
      if (l && l.kind !== 'open' && l.kind !== 'cap') continue;
      const p = side === 'startL' ? r.raw.pts[0] : r.raw.pts[r.raw.pts.length - 1];
      const o = outlines.find((q) => q.raw.pts.some((a, k) => k > 0 && segGap(p, p, q.raw.pts[k - 1], a) < 0.6 * ppf));
      if (o) { r[side] = { kind: 'unit', tag: o.outlineOf, from: l?.from, at: p }; continue; }
      // (round 7) at a unit drawn as a box with its tag (a fan coil, left out of the duct runs): the duct runs to it
      const sh = (plan.unitShapes || []).find((u) => onUnitBox(p, u, 0.75 * ppf));
      if (sh) { r[side] = { kind: 'unit', tag: sh.tag, from: l?.from, at: p }; continue; }
      // (0.119.0) a unit straight ahead of the end, within 2 ft: the transition into it is drawn as two tapered lines, no
      // duct of its own (an inline return fan's flex and its transitions, 1-1/2 ft from each duct's end to the fan)
      const n = r.raw.pts.length;
      const q = side === 'startL' ? r.raw.pts[1] : r.raw.pts[n - 2];
      const ahead = q ? (plan.unitShapes || []).find((u) => facesUnit(p, q, u, 2 * ppf)) : null;
      if (ahead) r[side] = { kind: 'unit', tag: ahead.tag, from: l?.from, at: p };
    }
  }
  // (round 9) a duct stopping just past a unit's corner, the unit beside its way (within 2 ft): it elbows into the unit (a
  // dehumidifier's regeneration ducts off the exhaust main turned into its side, drawn with the turn's outer radius only)
  // - not a duct whose other end is at that unit already (a stub beside its own unit)
  for (const r of runs) {
    if (r.outlineOf) continue;
    for (const side of ['startL', 'endL']) {
      const l = r[side];
      if (l && l.kind !== 'open' && l.kind !== 'cap') continue;
      const n = r.raw.pts.length;
      if (n < 2) continue;
      const p = side === 'startL' ? r.raw.pts[0] : r.raw.pts[n - 1], q = side === 'startL' ? r.raw.pts[1] : r.raw.pts[n - 2];
      const ids = r.raw.stretches || [];
      const wPt = plan.stretches?.[side === 'startL' ? ids[0] : ids[ids.length - 1]]?.dPt || ppf;
      const other = r[side === 'startL' ? 'endL' : 'startL'];
      const turnTo = (plan.unitShapes || []).find((u) => !(other?.kind === 'unit' && other.tag === u.tag) && turnsInto(p, q, wPt, u, 2 * ppf));
      if (turnTo) r[side] = { kind: 'unit', tag: turnTo.tag, from: l?.from, at: p };
    }
  }
  // a piece inside a fitting: a short unlabelled piece (2 feet at most, or 1.25 times the wider neighbour's width)
  // between two sized pieces of the same run is part of the transition, tee or elbow drawn between them (a fitting is
  // sized by its ends): it takes the size of the neighbour drawn nearest its width.
  for (const r of runs) {
    const n = r.raw.sizes.length;
    const filled = r.filled || new Set();
    const sized = (k) => !!r.raw.sizes[k] || filled.has(k);
    const wOf = (k) => pieceW(st, r, k);
    const lenOf = (k) => pieceFt(st, r, k, ppf);
    let any = false;
    for (let k = 1; k < n - 1; k++) {
      if (sized(k) || !sized(k - 1) || !sized(k + 1) || lenOf(k) > Math.max(2, (1.25 * Math.max(wOf(k - 1), wOf(k + 1))) / 12)) continue;
      // drawn outside its neighbours' widths it must be a stub of a fitting (no longer than 1.25 its own width), not
      // a short duct of another size
      const lo = Math.min(wOf(k - 1), wOf(k + 1)) - 2, hi = Math.max(wOf(k - 1), wOf(k + 1)) + 2;
      if ((wOf(k) < lo || wOf(k) > hi) && lenOf(k) > (1.25 * wOf(k)) / 12) continue;
      const nb = Math.abs(wOf(k - 1) - wOf(k)) <= Math.abs(wOf(k + 1) - wOf(k)) ? k - 1 : k + 1;
      r.sizes[k] = { ...r.sizes[nb] };
      filled.add(k);
      any = true;
    }
    // the same at an end that joins something (a tap's collar, a device's boot): the short unlabelled end piece is
    // that fitting, sized by the piece it leads to (never at a cap or an open end; a VAV box's end is its inlet's or
    // outlet's, below)
    for (const [l, k, nb] of [[r.startL, 0, 1], [r.endL, n - 1, n - 2]]) {
      if (n < 2 || !l || !['tap', 'device'].includes(l.kind) || sized(k) || !sized(nb) || lenOf(k) > 2) continue;
      r.sizes[k] = { ...r.sizes[nb] };
      filled.add(k);
      any = true;
    }
    if (any) {
      r.filled = filled;
      r.unsized = r.raw.sizes.some((x, k) => !x && !filled.has(k));
    }
  }
  // a VAV box's inlet ends at the box, its outlet starts there: the round one at the schedule's inlet size is the inlet
  const atVav = new Map();
  for (const r of runs) for (const [l, side] of [[r.startL, 'start'], [r.endL, 'end']]) if (l?.kind === 'vav') (atVav.get(l.vav.tag) || atVav.set(l.vav.tag, []).get(l.vav.tag)).push({ r, side });
  for (const [tag, list] of atVav) {
    const inletIn = vavRows.get(tag)?.inlet_dia_in ?? null;
    // (round 7) a dual duct terminal (the schedule gives a hot deck inlet): two inlets, its cold and its hot deck's
    const hotIn = vavRows.get(tag)?.hot_inlet_dia_in ?? null;
    const scoreFor = (want) => ({ r, side }) => {
      const s = side === 'start' ? r.sizes[0] : r.sizes[r.sizes.length - 1];
      return (s?.shape === 'round' ? 1 : 0) + (want && s && Math.abs(s.w - want) <= 1 ? 3 : 0) - (s ? s.w * s.d / 1000 : 0);
    };
    const score = scoreFor(inletIn);
    const deckOf = (e) => (e.r.raw.stretches || []).map((i) => st[i]?.deck).find(Boolean) || null;
    const endShape = ({ r, side }) => (side === 'start' ? r.sizes[0] : r.sizes[r.sizes.length - 1])?.shape || null;
    // one run: the inlet when round or drawn as wide as the scheduled inlet (round 8: a dual duct box's only when round
    // or labelled with its deck - two inlets come to one; the one duct drawn new at a box fed off existing mains is its
    // discharge)
    const lone = list.length === 1 && (hotIn ? endShape(list[0]) === 'round' || !!deckOf(list[0]) : score(list[0]) >= 0.5);
    let inlet = list.length > 1 || lone ? list.slice().sort((a, b) => score(b) - score(a))[0] : null;
    let hotInlet = null;
    if (hotIn && inlet && list.length >= 2) {
      const sh = scoreFor(hotIn);
      const best = list.filter((e) => e !== inlet).sort((a, b) => sh(b) - sh(a))[0];
      // (the other round one at the hot deck's size: with three ducts at the box the third is its discharge)
      if (best && sh(best) >= 1 && (list.length >= 3 || sh(best) >= 3)) hotInlet = best;
      // which is which: a label that says HD (hot deck) or CD (cold deck)
      if (hotInlet && (deckOf(inlet) === 'hot' || deckOf(hotInlet) === 'cold')) [inlet, hotInlet] = [hotInlet, inlet];
    }
    for (const e of list) {
      const wantEnd = e === inlet || e === hotInlet; // the inlet: the box at its end
      const want = e === hotInlet ? hotIn : inletIn;
      // an inlet with no size label is the box's round inlet from the VAV box schedule where it is drawn that wide
      // (within an inch): the unlabelled pieces next to the box (before the run is turned round).
      if (wantEnd && want > 0 && e.r.unsized) {
        const r = e.r, n = r.raw.sizes.length;
        const filled = r.filled || new Set();
        const [from, step] = e.side === 'end' ? [n - 1, -1] : [0, 1];
        let any = false;
        for (let k = from; k >= 0 && k < n && !r.raw.sizes[k] && !filled.has(k) && pieceAll(st, r, k, want); k += step) {
          r.sizes[k] = { shape: 'round', w: want, d: want };
          filled.add(k);
          any = true;
        }
        if (any) {
          r.filled = filled;
          r.inletOf = tag;
          r.unsized = r.raw.sizes.some((x, k) => !x && !filled.has(k));
        }
      }
      if ((e.side === 'end') !== wantEnd) {
        e.r.pts.reverse(); e.r.sizes.reverse(); e.r.flip = !e.r.flip;
        [e.r.startL, e.r.endL] = [e.r.endL, e.r.startL];
      }
      e.r.vavRole = wantEnd ? 'inlet' : 'outlet';
      if (e === hotInlet) e.r.hotDeck = true;
    }
  }
  // each run's system, decided for its whole network of taps at once (systems.js): a label on the run, a VAV box,
  // else the network's vote - a branch off a return main is return whatever its grille's schedule line says (flagged),
  // and only two LABELLED systems meeting at a tap are capped off as a misread join
  const runOfStretch = new Map();
  runs.forEach((r) => r.raw.stretches.forEach((s) => runOfStretch.set(s, r)));
  assignSystems(runs, {
    runOfStretch,
    devSys: (r) => {
      const d = devOf(r.endL) || devOf(r.startL);
      if (!d) return null;
      const t = d.letter ? airTypes[d.letter] : null;
      if (t?.service) return { sys: SYS_OF_SERVICE[t.service] || 'SA', how: 'device' };
      // no schedule line for it: the tag's own letters, as plans that tag by type write them (S3 supply, R4 return)
      const ts = sysOfTag(d.letter);
      if (ts) return { sys: ts, how: 'tag', tag: d.letter };
      return { sys: d.diag === 'x' || d.ring ? 'SA' : 'RA', how: 'symbol' };
    },
    vavLike: (r) => r.startL?.kind === 'vav' || r.endL?.kind === 'vav',
  });
  // ids: by system, longest (the mains) first
  const bySys = {};
  for (const r of runs.slice().sort((a, b) => b.lenFt - a.lenFt)) {
    bySys[r.sys] = (bySys[r.sys] || 0) + 1;
    r.id = `${r.sys}-${bySys[r.sys]}`;
  }
  // devices: a tag each (letter + number), its VAV through the duct tree (a run from a VAV outlet, or its parents)
  const nByLetter = {};
  const devices = plan.devices.map((d, k) => {
    const L = d.letter || 'U';
    nByLetter[L] = (nByLetter[L] || 0) + 1;
    return { k, d, tag: `${L}-${nByLetter[L]}`, run: null, vav: null };
  });
  for (const r of runs) {
    for (const l of [r.startL, r.endL]) {
      const dv = devOf(l);
      if (!dv) continue;
      const rec = devices[plan.devices.indexOf(dv)];
      rec.run = r;
      // up the tree to a VAV outlet
      let q = r, guard = 0;
      while (q && guard++ < 20) {
        const v = [q.startL, q.endL].find((x) => x?.kind === 'vav');
        if (v) { rec.vav = v.vav.tag; break; }
        q = q.parent;
      }
    }
  }
  return { runs, devices, vavs: plan.vavs, rooms: plan.rooms };
}

/** A design run's points and sizes turned round, its ends swapped. */
/** Whether a design run's plan path crosses another run's (not where it taps its own branch). */
function crossesRun(r, runs) {
  const tapAt = r.start.k === 'tap' ? r.pts[0] : null;
  for (const o of runs) {
    if (o.id === r.id) continue;
    for (let i = 0; i < r.pts.length - 1; i++) {
      for (let j = 0; j < o.pts.length - 1; j++) {
        if (segGap(r.pts[i], r.pts[i + 1], o.pts[j], o.pts[j + 1]) > 0) continue;
        // (its own branch where it leaves it, or a run it ends at)
        if (o.id === r.start.on && i === 0) continue;
        const a = o.pts[j], b = o.pts[j + 1];
        const nearEnd = (p) => p && segGap(p, p, a, b) < 0.75;
        if (i === 0 && nearEnd(tapAt)) continue;
        // (a run it ends at - not a duct its end passes under on to a device beneath it)
        if (i === r.pts.length - 2 && nearEnd(r.pts[r.pts.length - 1]) && !(r.end?.k === 'drop' && r.end.under === o.id)) continue;
        return true;
      }
    }
  }
  return false;
}

function turned(r) {
  return { ...r, pts: r.pts.slice().reverse(), sizes: r.sizes.slice().reverse(), start: r.end, end: r.start };
}


/**
 * A branch whose tap lands on a main's elbow, carrying straight on from one of the elbow's legs, is a tee (for example a
 * return line down into a main's corner, the main's other leg going off to its riser, made
 * a tee of three lines - a collar cannot go on an elbow's heel). The main is cut at the corner: the leg in line with the
 * branch keeps its name, the other leg is a line of its own ("RA-2b"), and the three ends meet in one tee. Taps and
 * accessories on the main go with the part they are on. runs: the design's (feet), changed in place.
 */
export function teesAtElbows(runs) {
  const unit = (v) => { const L = Math.hypot(v[0], v[1]) || 1; return [v[0] / L, v[1] / L]; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  for (const r of [...runs]) {
    for (const w of ['start', 'end']) {
      const e = r[w];
      if (e?.k !== 'tap' || r.pts.length < 2) continue;
      const M = runs.find((q) => q.id === e.on);
      if (!M || M === r || M.pts.length < 3 || (M.zs && M.zs.length)) continue;
      const P = w === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
      const Q = w === 'start' ? r.pts[1] : r.pts[r.pts.length - 2];
      const d = unit([Q[0] - P[0], Q[1] - P[1]]);
      let hit = null;
      for (let k = 1; k < M.pts.length - 1; k++) {
        const V = M.pts[k];
        const half = Math.max(...[M.sizes[k - 1], M.sizes[k]].map((s) => (s?.[0] || 8) / 24));
        if (Math.hypot(P[0] - V[0], P[1] - V[1]) > Math.max(0.5, half)) continue;
        const a = unit([M.pts[k - 1][0] - V[0], M.pts[k - 1][1] - V[1]]), b = unit([M.pts[k + 1][0] - V[0], M.pts[k + 1][1] - V[1]]);
        // (a corner: its legs square-ish; the branch straight on from one of them, square to the other)
        if (Math.abs(dot(a, b)) > 0.3) continue;
        if (dot(b, d) < -0.985 && Math.abs(dot(a, d)) < 0.3) hit = { k, inline: 'after' };
        else if (dot(a, d) < -0.985 && Math.abs(dot(b, d)) < 0.3) hit = { k, inline: 'before' };
        if (hit) break;
      }
      if (!hit) continue;
      const { k } = hit;
      let bid = `${M.id}b`;
      for (let n = 2; runs.some((q) => q.id === bid); n++) bid = `${M.id}b${n}`;
      const before = { pts: M.pts.slice(0, k + 1), sizes: M.sizes.slice(0, k) };
      const after = { pts: M.pts.slice(k), sizes: M.sizes.slice(k) };
      const B = { ...M, id: bid, ...(hit.inline === 'after' ? before : after) };
      Object.assign(M, hit.inline === 'after' ? after : before);
      if (hit.inline === 'after') { B.end = { k: 'tee', with: [M.id, r.id] }; M.start = { k: 'tee', with: [B.id, r.id] }; }
      else { B.start = { k: 'tee', with: [M.id, r.id] }; M.end = { k: 'tee', with: [B.id, r.id] }; }
      r[w] = { k: 'tee', with: [M.id, B.id] };
      // (what hung on the main goes with the part it is on)
      const nearer = (p) => { const m = nearestOnRun(M, p), b = nearestOnRun(B, p); return b && (!m || b.dist < m.dist) ? B : M; };
      if (M.acc?.length) { const all = M.acc; M.acc = all.filter((x) => nearer(x.xy) === M); B.acc = all.filter((x) => nearer(x.xy) === B); if (!M.acc.length) delete M.acc; if (!B.acc.length) delete B.acc; }
      for (const q of runs) for (const qw of ['start', 'end']) {
        if (q === r || q[qw]?.on !== M.id || (q[qw].k !== 'tap')) continue;
        const p = qw === 'start' ? q.pts[0] : q.pts[q.pts.length - 1];
        if (nearer(p) === B) q[qw] = { ...q[qw], on: B.id };
      }
      for (const X of [M, B]) {
        const xs = X.pts.map((p) => p[0]), ys = X.pts.map((p) => p[1]);
        X.bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      }
      runs.splice(runs.indexOf(M) + 1, 0, B);
    }
  }
  return runs;
}

/** The point on a design run nearest p (feet), and how far: { at, dist, half (the half width there) }. */
function nearestOnRun(r, p) {
  let best = null;
  for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1], vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0;
    const at = [a[0] + t * vx, a[1] + t * vy], dist = Math.hypot(p[0] - at[0], p[1] - at[1]);
    const sz = r.sizes[Math.min(i, r.sizes.length - 1)] || [8];
    if (!best || dist < best.dist) best = { at: [r2(at[0]), r2(at[1])], dist, half: sz[0] / 24, seg: i };
  }
  return best;
}

/**
 * A runout's last leg square to the one before it (feet): its corner read where the drawing's elbow is, the leg on to
 * the diffuser's middle ran slanted (round 7: a 75° elbow in the list, the diffuser a few inches off the runout's line) -
 * the corner moves along the leg before it (by a foot at most) until the last leg is square to it.
 */
export function squareLastLeg(tap, path) {
  const n = path.length;
  if (n < 2) return path;
  const P = n >= 3 ? path[n - 3] : tap, C = path[n - 2], E = path[n - 1];
  const dx = C[0] - P[0], dy = C[1] - P[1], L = Math.hypot(dx, dy);
  if (!(L > 1e-6)) return path;
  const d = [dx / L, dy / L];
  const s = (E[0] - P[0]) * d[0] + (E[1] - P[1]) * d[1];
  const C2 = [P[0] + d[0] * s, P[1] + d[1] * s];
  if (s <= 0.25 || Math.hypot(C2[0] - C[0], C2[1] - C[1]) > 1 || Math.hypot(E[0] - C2[0], E[1] - C2[1]) < 0.25) return path;
  const out = path.map((p) => p.slice());
  out[n - 2] = C2;
  return out;
}

/**
 * (round 11) How much flex goes into a diffuser at a runout's end, in feet: the shop drawings run round pipe from the
 * spin-in to about 2 feet from the diffuser and flex the rest (the QA set's shop drawings: 20" to 30" of flex at every
 * diffuser; its hand takeoff, 1.7 to 2.5 ft).
 */
export const RUNOUT_FLEX_FT = 2;

/**
 * A runout's hard pipe ending RUNOUT_FLEX_FT short of its diffuser (feet): pts from the spin-in (its first point) to the
 * runout's end, xy the diffuser's middle. The end is walked back along the runout until it is that far from the diffuser
 * (an end already that far off stays where it is: the drawing stops it there), but the pipe keeps keepFt of its length
 * (the main's half width and a 2-foot stick past its wall: a diffuser close to its main gets less flex - in the shop
 * drawings a 10" runout 24" long off the main, then a foot of flex). The spin-in's point always stays, and a runout too
 * short for any of it keeps only its spin-in (the flex goes straight off it). -> the points kept
 */
export function flexBack(pts, xy, flexFt = RUNOUT_FLEX_FT, keepFt = 0) {
  if (!Array.isArray(xy) || pts.length < 2) return pts.map((p) => p.slice());
  const end = pts[pts.length - 1];
  const total = pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
  const cut = Math.min(flexFt - Math.hypot(end[0] - xy[0], end[1] - xy[1]), total - keepFt);
  if (!(cut > 0.01)) return pts.map((p) => p.slice());
  const out = pts.map((p) => p.slice());
  let left = cut;
  while (out.length > 1) {
    const b = out[out.length - 1], a = out[out.length - 2];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > left + 1e-6) {
      const t = (L - left) / L;
      out[out.length - 1] = [r2(a[0] + (b[0] - a[0]) * t), r2(a[1] + (b[1] - a[1]) * t)];
      return out;
    }
    left -= L;
    out.pop();
  }
  return out;
}

/**
 * An air device type as the design (and AlmostCAD TAKEOFF) has it, from the schedule's (readSet's airTypes). A round
 * face - the schedule's one-number face ("27"") or "12"Ø" / ROUND, or a type drawn as rings on the plan (`drawnRound`:
 * most of its devices found as circles) - is written round, so TAKEOFF builds a round device (it read "27 x 27": a
 * square diffuser on a round neck).
 */
function designAirType(t, drawnRound = false) {
  const round = !!t.faceIn && (t.faceIn.round || (drawnRound && Math.abs(t.faceIn.w - t.faceIn.d) < 0.5));
  const face = t.faceIn ? (round ? `${t.faceIn.w}"Ø` : `${t.faceIn.w} x ${t.faceIn.d}`) : '';
  return { service: t.service === 'SA' ? 'SUPPLY' : t.service === 'EA' ? 'EXHAUST' : 'RETURN', type: t.type, face_in: face, neck_in: t.neck ? (t.neck.shape === 'round' ? `${t.neck.w}" DIA` : `${t.neck.w} x ${t.neck.d}`) : '', max_cfm: t.maxCfm, mfr: t.mfr, model: t.model };
}

/**
 * The air devices joined to the ducts the way JDcad's TAKEOFF builds them (the design shape: a diffuser fed by a
 * runout off its branch and flex to its neck; a grille dropped to from its duct, or on a collar in the duct over it):
 * - a confirmed runout of one size from a tap to a diffuser, sized as the diffuser's neck, nothing tapped into it, is
 *   that diffuser's feed - its tap on the branch and its path - and is no longer a run of its own;
 * - a round runout of the neck's size that stays a run (it crosses another duct, or another runs off it) has the flex
 *   straight on its end (atEnd: no cap, no spin-in; its own damper, no second one);
 * - any other run ending at a diffuser feeds it from its end (the end capped; a second run to it is just capped);
 * - a run ending at a grille is turned to start at it (a drop from the duct to the grille), or, leaving a VAV box,
 *   puts it on a collar at its end;
 * - a diffuser no duct reaches, with a supply duct within 4 feet, is fed from the nearest point of it (flagged), and a
 *   grille no duct reaches, under a duct of its system (within its half width and a foot), is on a collar there (beside
 *   one, within 3 feet: on a collar too, flagged);
 * - a volume damper marked on a runout is its diffuser's (vd); vdAll (the notes ask for one in every runout): every
 *   diffuser fed has one.
 * - (round 7) a grille drawn on its duct's side (its wall_at) stands on that side, on its collar there (mount 'side');
 *   grilleType(letter): whether AlmostCAD TAKEOFF takes the type for a grille (the schedule's, by default).
 * runs, terminals: designTakeoff's (feet; the terminals are changed). -> { runs, collars, runouts }
 */
export function connectTerminals(runs, terminals, airTypes = {}, { vdAll = false, grilleType = (letter) => !airTypes[letter] || parseAirType(letter, designAirType(airTypes[letter])).kind === 'grille' } = {}) {
  const byTag = new Map(terminals.map((t) => [t.tag, t]));
  const ids = new Set(runs.map((r) => r.id));
  const typeOf = (t) => airTypes[t.type] || null;
  // a grille as JDcad's TAKEOFF tells it: anything not supply, or a supply grille / register - or one drawn on a duct's
  // side (round 7: a box against its wall) whose type TAKEOFF takes for a grille (its model a sidewall one, its face a
  // wide, low one)
  const isGrille = (t) => t.sys !== 'SA' || /grille|register|return|transfer/i.test(typeOf(t)?.type || '') || (Array.isArray(t.wall_at) && grilleType(t.type));
  // runs other runs tap into stay runs (their branches need them)
  const parents = new Set();
  for (const r of runs) for (const e of [r.start, r.end]) if (e?.k === 'tap' && e.on) parents.add(e.on);
  const out = [];
  const runouts = [];
  const collars = [];
  const reached = new Set();
  const transfer = new Set();
  const ownDamper = new Set(); // diffusers whose runout run has its damper marked on it
  const capped = (r, t, why) => ({ ...r, end: { k: 'cap', note: `${t.tag} ${why}` } });
  // (round 11) the hard pipe a runout keeps before its flex: the main's half width at its tap and a 2-foot stick
  const stickFt = (r) => {
    const m = r.start?.k === 'tap' ? runs.find((q) => q.id === r.start.on) : null;
    return (m ? nearestOnRun(m, r.pts[0])?.half || 0 : 0) + 2;
  };
  // (a transfer duct: a grille at both ends - both reached by it, first, whatever order the runs come in)
  for (const r of runs) {
    if (r.start.k !== 'drop' || r.end.k !== 'drop') continue;
    const a = byTag.get(r.start.grille), b = byTag.get(r.end.grille);
    if (a && b && isGrille(a) && isGrille(b)) { reached.add(a.tag); reached.add(b.tag); transfer.add(r); }
  }
  for (const r0 of runs) {
    let r = r0;
    if (transfer.has(r0)) { out.push(r0.start.k === 'drop' ? r0 : turned(r0)); continue; }
    // the device end last (a run from a device: turned so it ends there)
    // (a device's drop - its grille named, or '' when its device was not read - not a duct turning down to a duct)
    const dev = (e) => e.k === 'drop' && e.grille != null;
    if (dev(r.start) && !dev(r.end)) r = turned(r);
    const t = dev(r.end) ? byTag.get(r.end.grille) : null;
    if (!t) { out.push(r); continue; }

    const again = reached.has(t.tag);
    reached.add(t.tag);
    if (isGrille(t)) {
      if (again) { out.push(capped(r, t, 'reached by another run too')); continue; }
      // the drop from the duct to the grille starts the run; a run leaving a VAV box keeps the box at its start, the
      // grille on a collar at its end
      if (r.start.k === 'vav_out' || r.start.k === 'vav_in') {
        collars.push({ grille: t.tag, run: r.id, xy: r.pts[r.pts.length - 1] });
        out.push(capped(r, t, 'on its end'));
      } else out.push(turned(r));
      continue;
    }
    if (again || t.feed) { out.push(capped(r, t, 'reached by another run too')); continue; }
    const neck = neckOf(typeOf(t));
    const one = r.sizes.every((z) => JSON.stringify(z) === JSON.stringify(r.sizes[0]));
    const z = r.sizes[0] || [];
    const neckSized = !!neck && (neck.shape === 'round' ? z.length === 1 && Math.abs(z[0] - neck.w) <= 0.5 : z.length === 2 && ((z[0] === neck.w && z[1] === neck.d) || (z[0] === neck.d && z[1] === neck.w)));
    // a runout: one size, the diffuser's neck, confirmed, off a branch that is in the takeoff, nothing tapped into it,
    // crossing no other duct (one passing over or under another stays a run: its heights drop it under the bigger)
    if (r.start.k === 'tap' && ids.has(r.start.on) && one && neckSized && r.confidence === 'confirmed' && !parents.has(r.id)
      && !crossesRun(r, runs)) {
      // (round 11) the round pipe stops 2 ft short of the diffuser, the flex the rest (the shop drawings' runouts)
      const kept = flexBack([r.pts[0], ...squareLastLeg(r.pts[0], r.pts.slice(1))], t.xy, RUNOUT_FLEX_FT, stickFt(r));
      t.feed = { run: r.start.on, tap: r.pts[0], path: kept.slice(1), ...(kept.length < 2 ? { flex: true } : {}) };
      t.runout = r.id;
      // a volume damper marked on the runout is the diffuser's damper (in its runout, past the spin-in)
      if ((r.acc || []).some((a) => a.kind === 'vd')) t.vd = true;
      // anything else marked on the runout (a fire damper, an access panel) is said: JDcad's runout has no place for it
      const other = (r.acc || []).filter((a) => a.kind !== 'vd');
      if (other.length) { t.flags = [...(t.flags || []), `${other.map((a) => a.mark).join(', ')} marked on its runout ${r.id}: add it by hand (the runout is its feed)`]; t.confidence = 'review'; }
      runouts.push(r);
      continue;
    }
    // a round runout of the neck's size that stays a run of its own (it passes over or under another duct, or another runs
    // off it): the flex goes straight on its round end - no cap, no spin-in in it; its damper is the run's (round 7: each
    // was capped with a spin-in in the cap, and a second damper listed with the flex)
    if (r.start.k === 'tap' && one && neckSized && neck.shape === 'round') {
      // (round 11: its round pipe stops 2 ft short of the diffuser, the flex the rest - never shorter than a foot of pipe)
      const kept = flexBack(r.pts, t.xy, RUNOUT_FLEX_FT, stickFt(r));
      const len = (pp) => pp.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - pp[i][0], q[1] - pp[i][1]), 0);
      if (kept.length >= 2 && len(kept) >= 1) {
        r = { ...r, pts: kept };
        const xs = kept.map((p) => p[0]), ys = kept.map((p) => p[1]);
        if (r.bbox) r.bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      }
      t.feed = { run: r.id, tap: r.pts[r.pts.length - 1], path: [], atEnd: 'end', flex: true };
      if ((r.acc || []).some((a) => a.kind === 'vd')) ownDamper.add(t.tag);
      out.push(capped(r, t, 'on its end'));
      continue;
    }
    t.feed = { run: r.id, tap: r.pts[r.pts.length - 1], path: [] };
    out.push(capped(r, t, 'on its end'));
  }
  // the runs a diffuser hangs on the end of (its runout, kept a run)
  const feedsAtEnd = new Set(terminals.filter((t) => t.feed?.run && (t.feed.atEnd || out.some((r) => r.id === t.feed.run && r.end.k === 'cap' && /on its end$/.test(r.end.note || '')))).map((t) => t.feed.run));
  for (const t of terminals) {
    if (reached.has(t.tag) || t.feed || !Array.isArray(t.xy)) continue;
    // a device with no type under a duct (a grille in the ceiling under it, drawn hidden): on a collar there, to check
    if (!typeOf(t) && !t.type) {
      let under = null;
      for (const r of out) { const q = nearestOnRun(r, t.xy); if (q && q.dist <= q.half + 0.25 && (!under || q.dist < under.q.dist)) under = { r, q }; }
      if (under) {
        collars.push({ grille: t.tag, run: under.r.id, xy: under.q.at });
        t.sys = under.r.sys;
        t.flags = [...(t.flags || []), `untagged, under ${under.r.id}: on a collar there, check`];
        t.confidence = 'review';
        continue;
      }
    }
    const grille = isGrille(t);
    let best = null;
    for (const r of out) {
      if (r.sys !== t.sys) continue;
      // (round 11) a diffuser is never fed off another diffuser's runout: it has its own spin-in, off the main (the shop
      // drawings: a 6" diffuser beside a main on its own short spin-in, not on the next diffuser's 8" runout)
      if (!grille && feedsAtEnd.has(r.id)) continue;
      const q = nearestOnRun(r, t.xy);
      if (!q) continue;
      // (two ducts on one centreline there - one running on under the other, drawn over it: the one drawn, the
      // narrower)
      if (best && Math.abs(q.dist - best.q.dist) < 0.25) { if (q.half < best.q.half) best = { r, q }; continue; }
      if (!best || q.dist - q.half < best.q.dist - best.q.half) best = { r, q };
    }
    if (!best) continue;
    // (round 7) a register drawn on its duct's side (a box against one of its walls): standing on that side of it
    const side = (() => {
      if (!Array.isArray(t.wall_at) || !grilleType(t.type)) return {};
      const a = best.r.pts[best.q.seg], b = best.r.pts[best.q.seg + 1];
      const cr = a && b ? (b[0] - a[0]) * (t.wall_at[1] - best.q.at[1]) - (b[1] - a[1]) * (t.wall_at[0] - best.q.at[0]) : 0;
      return Math.abs(cr) > 1e-6 ? { mount: 'side', side: cr > 0 ? 1 : -1 } : {};
    })();
    if (grille && best.q.dist <= best.q.half + 1) collars.push({ grille: t.tag, run: best.r.id, xy: best.q.at, ...side });
    else if (grille && best.q.dist <= best.q.half + 3) {
      // beside its duct (a short neck to it, not read as duct): on a collar there too, to check
      collars.push({ grille: t.tag, run: best.r.id, xy: best.q.at, ...side });
      t.flags = [...(t.flags || []), `on ${best.r.id} beside it (a short neck to the duct): check`];
      t.confidence = 'review';
    } else if (!grille && best.q.dist - best.q.half <= 4) {
      t.feed = { run: best.r.id, tap: best.q.at, path: [] };
      t.flags = [...(t.flags || []), `fed from ${best.r.id}, the nearest supply duct: no runout to it was read`];
      t.confidence = 'review';
    }
  }
  // the notes ask for a volume damper in every runout: every diffuser fed gets one (but one whose runout run has its own)
  if (vdAll) for (const t of terminals) if (t.feed && !isGrille(t) && !t.vd && !ownDamper.has(t.tag)) { t.vd = true; t.flags = [...(t.flags || []), 'volume damper: the notes ask for one in every runout']; }
  return { runs: out, collars, runouts };
}

/**
 * A design takeoff (as the review left it) the way JDcad's TAKEOFF builds one: its air devices joined to its ducts
 * (connectTerminals) - runouts become the diffusers' feeds (listed under `runouts`), grilles are dropped to or on
 * collars. Sent to JDcad and JDuctCAM; the review, the CSV and job.json keep every run as read.
 */
export function forJdcad(design, airTypes = {}) {
  const terminals = design.terminals.map((t) => ({ ...t, flags: [...(t.flags || [])] }));
  // (the kind TAKEOFF gives each type: a grille or register can stand on a duct's side, a diffuser cannot)
  const grilleType = (letter) => !design.air_types?.[letter] || parseAirType(letter, design.air_types[letter]).kind === 'grille';
  const { runs, collars, runouts } = connectTerminals(design.runs, terminals, airTypes, { vdAll: !!design.vd_runouts, grilleType });
  return { ...design, runs, terminals, collars: [...(design.collars || []), ...collars], runouts };
}

/** The takeoff's flag for the duct runs that need a look: "1 duct run needs a look", "3 duct runs need a look". */
export const lookFlag = (n) => `${n} duct run${n === 1 ? ' needs' : 's need'} a look (a size not labeled, or carried from a neighbor).`;
/** Tells that flag from the others (a review re-counts it). */
export const LOOK_FLAG = /^\d+ duct runs? needs? a look\b/;

/**
 * A run's points with its turns squared up (round 7, B11: a plan's lines a hair off square read as an 89.7 deg elbow;
 * the shop makes 90s): a piece within tolDeg of a multiple of 45 deg is laid on it; a turn within tolDeg of 0, 45, 90
 * or 135 deg is made exactly that; the corners are where the squared pieces meet, the ends on their pieces. A run whose
 * corner would move more than maxMove (points) is left as drawn.
 */
export function squareTurns(pts, { tolDeg = 1.5, maxMove = Infinity } = {}) {
  // (a run with two points in one place is left as drawn: its sizes go piece by piece)
  const P = pts;
  if (P.length < 2 || P.some((p, i) => i > 0 && Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) < 1e-6)) return pts;
  const tol = (tolDeg * Math.PI) / 180, Q = Math.PI / 4;
  const wrap = (a) => { while (a <= -Math.PI) a += 2 * Math.PI; while (a > Math.PI) a -= 2 * Math.PI; return a; };
  const n = P.length - 1;
  const ang = [], mid = [], fixed = [];
  for (let i = 0; i < n; i++) {
    let a = Math.atan2(P[i + 1][1] - P[i][1], P[i + 1][0] - P[i][0]);
    const k = Math.round(a / Q);
    fixed[i] = Math.abs(a - k * Q) < tol;
    if (fixed[i]) a = k * Q;
    ang.push(a);
    mid.push([(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2]);
  }
  // (a piece off the plan's square follows the piece before it by a standard turn)
  const straight = [];
  for (let i = 1; i < n; i++) {
    const t = wrap(ang[i] - ang[i - 1]);
    const std = [0, Q, 2 * Q, 3 * Q].find((s) => Math.abs(Math.abs(t) - s) < tol);
    straight[i] = std === 0;
    if (std == null || fixed[i]) continue;
    ang[i] = ang[i - 1] + Math.sign(t || 1) * std;
  }
  const dir = ang.map((a) => [Math.cos(a), Math.sin(a)]);
  const onLine = (p, i) => { const d = dir[i], m = mid[i], s = (p[0] - m[0]) * d[0] + (p[1] - m[1]) * d[1]; return [m[0] + s * d[0], m[1] + s * d[1]]; };
  // (two pieces made one line: the second laid on the first's line)
  for (let i = 1; i < n; i++) if (straight[i] && Math.abs(wrap(ang[i] - ang[i - 1])) < 1e-9) mid[i] = onLine(mid[i], i - 1);
  const out = [onLine(P[0], 0)];
  for (let i = 1; i < n; i++) {
    const a = dir[i - 1], b = dir[i], cr = a[0] * b[1] - a[1] * b[0];
    if (Math.abs(cr) < 1e-9) { out.push(onLine(P[i], i)); continue; }
    const w = [mid[i][0] - mid[i - 1][0], mid[i][1] - mid[i - 1][1]];
    const s = (w[0] * b[1] - w[1] * b[0]) / cr;
    out.push([mid[i - 1][0] + s * a[0], mid[i - 1][1] + s * a[1]]);
  }
  out.push(onLine(P[n], n - 1));
  if (out.some((p, i) => Math.hypot(p[0] - P[i][0], p[1] - P[i][1]) > maxMove)) return pts;
  return out;
}

/**
 * (round 9) A duct's end p (the run coming from q, w points wide) that turns into a unit's box beside it: the box's
 * nearest point no further on than the duct is wide and not behind the end by more than half of it, and no more than
 * reach points off the duct's line to one side.
 */
export function turnsInto(p, q, w, u, reach) {
  const L = Math.hypot(p[0] - q[0], p[1] - q[1]);
  if (L < 1e-6) return false;
  const o = [(p[0] - q[0]) / L, (p[1] - q[1]) / L];
  // the box's corners, and its nearest point to the end
  const cs = [[u.u0, u.rho - u.dPt / 2], [u.u0, u.rho + u.dPt / 2], [u.u1, u.rho + u.dPt / 2], [u.u1, u.rho - u.dPt / 2]].map(([a, r]) => [u.dir[0] * a + u.nrm[0] * r, u.dir[1] * a + u.nrm[1] * r]);
  const a = u.dir[0] * p[0] + u.dir[1] * p[1], r = u.nrm[0] * p[0] + u.nrm[1] * p[1];
  const ca = Math.min(u.u1, Math.max(u.u0, a)), cr = Math.min(u.rho + u.dPt / 2, Math.max(u.rho - u.dPt / 2, r));
  const n = [u.dir[0] * ca + u.nrm[0] * cr, u.dir[1] * ca + u.nrm[1] * cr];
  const t = (n[0] - p[0]) * o[0] + (n[1] - p[1]) * o[1];
  const side = Math.abs(-(n[0] - p[0]) * o[1] + (n[1] - p[1]) * o[0]);
  if (t < -w / 2 || t > w || side > reach || side < w / 2) return false;
  // (the box lies to one side of the duct's line, not across it ahead: a box ahead is the older rule's)
  const sides = cs.map((c) => Math.sign(-(c[0] - p[0]) * o[1] + (c[1] - p[1]) * o[0]));
  return sides.every((s0) => s0 === sides[0]);
}

/** A point on a unit's box (a stretch's shape: along dir from u0 to u1, rho across, dPt wide), within tol points. */
/**
 * (0.119.0) An inline fan moves the air, it does not change it: a run ending on a fan (a return, exhaust, supply or inline
 * fan) whose system nothing strong gave (`_weakSys`, not since named by a riser or a louver) takes the system of a run on
 * the fan whose system is sure. rename(run, sys, 'fan') renames it.
 */
const FAN_TAG = /^(?:RF|EF|SF|IF|TF|KEF|GEF|TEF|FAN)-?\d/i;
export function systemsAcrossFans(runs, rename) {
  const sure = (q) => !q._weakSys || q.sys_from === 'riser' || q.sys_from === 'louver';
  for (const r of runs) {
    if (sure(r)) continue;
    for (const w of ['start', 'end']) {
      const e = r[w];
      if (e?.k !== 'unit' || !FAN_TAG.test(String(e.tag || ''))) continue;
      const m = runs.find((q) => q !== r && sure(q) && ['start', 'end'].some((x) => q[x]?.k === 'unit' && q[x].tag === e.tag));
      if (m) { rename(r, m.sys, 'fan'); break; }
    }
  }
}

/**
 * (0.119.0) A run whose system nothing sure gave, ending on a fan of one air or within 3 ft of its tag (the fan between: its tag under its box) (fans: [{ tag, xy }],
 * xy in feet, as the run's points): an exhaust fan's duct is exhaust, a return fan's return, a supply fan's supply.
 * rename(run, sys, 'fan') renames it. An inline fan's run past it is systemsAcrossFans' (the duct the other side's air).
 */
const FAN_AIR = { EF: 'EA', KEF: 'EA', GEF: 'EA', TEF: 'EA', REF: 'EA', RF: 'RA', SF: 'SA' };
const fanAir = (tag) => FAN_AIR[/^([A-Z]+)-?\d/i.exec(String(tag || ''))?.[1]?.toUpperCase()] || null;
export function systemsAtFans(runs, rename, fans = []) {
  for (const r of runs) {
    if (!r._weakSys || ['riser', 'louver', 'fan'].includes(r.sys_from)) continue;
    for (const [w, p] of [['start', r.pts[0]], ['end', r.pts[r.pts.length - 1]]]) {
      const e = r[w];
      let sys = e?.k === 'unit' ? fanAir(e.tag) : null;
      if (!sys && p && (e?.k === 'open' || e?.k === 'cap')) {
        const f = fans.filter((x) => fanAir(x.tag) && Math.hypot(x.xy[0] - p[0], x.xy[1] - p[1]) <= 3).sort((a, b) => Math.hypot(a.xy[0] - p[0], a.xy[1] - p[1]) - Math.hypot(b.xy[0] - p[0], b.xy[1] - p[1]))[0];
        sys = f ? fanAir(f.tag) : null;
      }
      if (sys) { rename(r, sys, 'fan'); break; }
    }
  }
}

/** (0.119.0) The unit box straight ahead of a duct's end p (q: the point before it), its face within reach. */
export function facesUnit(p, q, u, reach) {
  const L = Math.hypot(p[0] - q[0], p[1] - q[1]);
  if (L < 1e-6) return false;
  const o = [(p[0] - q[0]) / L, (p[1] - q[1]) / L];
  // (square to the box's sides: ahead along its length or across it)
  const c = Math.abs(o[0] * u.dir[0] + o[1] * u.dir[1]);
  if (c > Math.sin(10 * Math.PI / 180) && c < Math.cos(10 * Math.PI / 180)) return false;
  for (let t = 1; t <= reach; t += 1) if (onUnitBox([p[0] + o[0] * t, p[1] + o[1] * t], u, 0)) return true;
  return false;
}

export function onUnitBox(p, u, tol) {
  const a = u.dir[0] * p[0] + u.dir[1] * p[1], r = u.nrm[0] * p[0] + u.nrm[1] * p[1];
  return a >= u.u0 - tol && a <= u.u1 + tol && Math.abs(r - u.rho) <= u.dPt / 2 + tol;
}

/** A unit's height in the ceiling when the plan does not give it (inches): its kind's, as TAKEOFF draws it. */
const UNIT_H = { FCU: 12, UV: 30, AHU: 48, ERV: 20, EF: 18, SF: 18, UH: 18, CUH: 24, SSHP: 12, MSHP: 12 };

/**
 * Each unit with its schedule's cfm, when its tag is on a unit schedule (a rooftop unit's, a fan coil's, a fan's or a
 * heater's: round 7, FCU-1..5 came out with none). ts: the takeoff schedules.
 */
export function withScheduleCfm(units, ts = {}) {
  const cfm = new Map();
  for (const r of ts?.rtu || []) if (typeof r.max_supply_cfm === 'number') cfm.set(String(r.tag).toUpperCase(), r.max_supply_cfm);
  for (const f of [...(ts?.fans || []), ...(ts?.heaters || [])]) if (typeof f.cfm === 'number' && !cfm.has(String(f.tag).toUpperCase())) cfm.set(String(f.tag).toUpperCase(), f.cfm);
  return units.map((u) => (cfm.has(String(u.tag).toUpperCase()) ? { ...u, cfm: cfm.get(String(u.tag).toUpperCase()) } : u));
}

/**
 * The units drawn as boxes with their tags, for the takeoff: [{ tag, type, xy (feet), size { l, w, h } (inches), dir }]
 * (one per tag: the biggest box). Its ducts end on its two ends: l runs between them, dir its way. ft: points -> feet
 * of the view; ppf: points per foot; ends: [{ tag, p }] where ducts end on a unit (points).
 */
/**
 * The way a VAV box faces (the air's way through it), a unit vector in the plan's frame. The box is set square to what
 * it sits on - never to the line between its inlet's end and its outlet's start, which two ducts a little off each
 * other (an inlet off the casing's middle) would turn a few degrees: along its casing (or across it, when its ducts
 * are on the casing's long sides: a box drawn across them), with no casing found along a duct it has, else the
 * sheet's axes. The sign is the air's way: inlet to outlet, else the one duct's way, else west. a, b: the inlet's last
 * point and the outlet's first (or null); inDir / outDir: the last piece of the inlet's way in, the first of the
 * outlet's way out; casing: its stretch ({ dir, nrm }) or null.
 */
export function vavWay({ a = null, b = null, inDir = null, outDir = null, casing = null }) {
  const len = (v) => (v ? Math.hypot(v[0], v[1]) : 0);
  const between = a && b ? [b[0] - a[0], b[1] - a[1]] : null;
  const hint = (len(between) > 1 ? between : null) || (len(inDir) > 1e-6 ? inDir : null) || (len(outDir) > 1e-6 ? outDir : null);
  const q = casing
    ? squareTo(hint || [-1, 0], hint ? [casing.dir, casing.nrm] : [casing.dir], hint ? 46 : 91)
    : squareTo(hint || [-1, 0], [inDir, outDir, ...SHEET_AXES].filter((x) => len(x) > 1e-6), 20);
  return [r2(q[0]), r2(q[1])];
}

export function unitsOf(shapes, ft, ppf, ends = []) {
  const by = new Map();
  for (const u of shapes) {
    const len = ((u.fit || u).u1 - (u.fit || u).u0) / ppf;
    const was = by.get(u.tag);
    if (!was || len > was.len) by.set(u.tag, { u, len });
  }
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  return [...by.values()].map(({ u, len }) => {
    const type = /^[A-Z]+/.exec(String(u.tag).toUpperCase())?.[0] || 'UNIT';
    const m = u.fit || u;
    const mid = [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2];
    // its ducts on its long sides (a fan coil's air goes through its depth, round 7): the ends are across the box. A
    // fan coil with no duct read on it is taken so; any other unit along its length
    // (an end at a corner, or past the box, says neither)
    const half = (u.u1 - u.u0) / 2, c = (u.u0 + u.u1) / 2, tol = 0.25 * ppf;
    let long = 0, short = 0;
    for (const e of ends) {
      if (e.tag !== u.tag) continue;
      const a = Math.abs(u.dir[0] * e.p[0] + u.dir[1] * e.p[1] - c), r = Math.abs(u.nrm[0] * e.p[0] + u.nrm[1] * e.p[1] - u.rho);
      if (r >= u.dPt / 2 - tol && a <= half - tol) long++;
      else if (a >= half - tol && a <= half + tol && r <= u.dPt / 2 - tol) short++;
    }
    const across = long || short ? long > short : type === 'FCU';
    const L = Math.round(len * 12), W = Math.round(m.wIn ?? (m.dPt / ppf) * 12);
    // (set square: a drawn angle a few degrees off the sheet's axes is pairing noise, not the unit's way)
    const sq = (d) => { const q = squareTo(d, SHEET_AXES, 4); return Math.hypot(q[0] - d[0], q[1] - d[1]) < 1e-9 ? [r4(d[0]), r4(d[1])] : [r4(q[0]), r4(q[1])]; };
    return across
      ? { tag: u.tag, type, xy: ft(mid), size: { l: W, w: L, h: UNIT_H[type] || 18 }, dir: sq(u.nrm) }
      : { tag: u.tag, type, xy: ft(mid), size: { l: L, w: W, h: UNIT_H[type] || 18 }, dir: sq(u.dir) };
  });
}

/**
 * A plan view as a design takeoff (JDcad TAKEOFF reads it with File > Open Takeoff, or JD Takeoff sends it).
 * opts: { file (the set's file name), job (name), number, schedules (takeoffSchedules), airTypes }.
 */
/**
 * Where a plan's takeoff 0,0 sits in the engine's own sheet points (the frame the page is read in, turned as it is
 * shown): its view's corner. A design's feet are counted from here; origin_pt is the same point on the page unturned.
 */
export function designOrigin(plan) {
  return [Math.floor(plan.region[0]), Math.floor(plan.region[1])];
}

export function designTakeoff(result, plan, { file = '', job = '', number = '' } = {}) {
  const ppf = plan.ptPerFt;
  const vavRows = new Map((result.takeoffSchedules?.vav || []).map((v) => [v.tag, v]));
  const S = settlePlan(plan, result.airTypes, vavRows);
  const [ox, oy] = designOrigin(plan);
  const ft = ([x, y]) => [r2((x - ox) / ppf), r2((y - oy) / ppf)];
  const flags = [...(plan.flags || [])];
  const air_types = {};
  // (a type most of whose devices were found as circles is a round one, whatever its face column says)
  const drawn = {};
  for (const { d } of S.devices) if (d.letter) { const c = drawn[d.letter] || (drawn[d.letter] = { n: 0, round: 0 }); c.n++; if (d.round) c.round++; }
  for (const [k, t] of Object.entries(result.airTypes || {})) air_types[k] = designAirType(t, !!drawn[k] && drawn[k].round * 2 > drawn[k].n);
  const endOf = (l, r, which) => {
    if (!l) return { k: 'open' };
    if (l.kind === 'tap') {
      const p = S.runs.find((q) => q.raw.stretches.includes(l.stretch));
      if (!p) return { k: 'open', note: 'taps into a duct not read' };
      // (round 7, a renovation) a new branch off a duct labelled existing: it taps existing duct
      if (p.existingLbl) return { k: 'open', existing: true, tap_existing: true };
      // a shoe drawn at the main's wall (a 45-degree entry): the shoe tap of the branch's shape, opening the way drawn
      if (l.shoe) {
        const sz = which === 'start' ? r.sizes[0] : r.sizes[r.sizes.length - 1];
        const shape = sz?.shape || (sz?.round ? 'round' : 'rect');
        return { k: 'tap', on: p.id, jt: { type: shape === 'rect' ? 'rect_shoe_tap' : 'shoe_tap' }, flare: l.shoe.flare.map((v) => r2(v)) };
      }
      // (round 136) an elbow turned up or down into the main beside it is a tap off the main's top or bottom, not its side.
      // The branch's label says which ("DN": the branch is above the main and turns down into its top; "UP": below it,
      // turning up into its bottom); with no word the plan does not say, so the bottom (the branch below the main, rising
      // into it) until the person says top
      if (l.elbow) {
        const lbl = plan.stretches?.[l.from?.s]?.label || '';
        const down = /(^|[^\w-])(DN|DOWN)\b(?!-)/i.test(lbl) && !/(^|[^\w-])UP\b(?!-)/i.test(lbl);
        const said = down || /(^|[^\w-])UP\b(?!-)/i.test(lbl);
        return { k: 'tap', on: p.id, face: down ? 'top' : 'bottom', ...(said ? {} : { guess: true, note: 'Bottom (guessed): the plan does not say whether it leaves the top or the bottom of the main - check it' }) };
      }
      return { k: 'tap', on: p.id };
    }
    if (l.kind === 'device') {
      const dv = S.devices.find((x) => x.d === plan.devices[l.device]);
      // (the open-ended duct tag on it: the duct is open there on purpose)
      if (dv && result.airTypes?.[dv.d.letter]?.openEnd) return { k: 'open', note: `Open ended (${dv.d.letter} tag${dv.d.cfm != null ? `: balanced at ${dv.d.cfm} cfm` : ''})` };
      // (a sidewall grille or register - its schedule says so - sits on the duct's end, face up: no drop down to it)
      const at = dv ? result.airTypes?.[dv.d.letter] : null;
      // (reached hidden under a duct: that duct's id, so the runout stays a run and drops under it)
      const under = l.hidden && l.through?.length ? S.runs.find((q) => q.raw.stretches.includes(l.through[0]))?.id : null;
      return { k: 'drop', grille: dv ? dv.tag : '', ...(under ? { under } : {}), ...(at && airMount(Object.values(at).filter((v) => typeof v === 'string').join(' ')) ? { mount: 'end' } : {}) };
    }
    if (l.kind === 'vav') return { k: which === 'start' ? 'vav_out' : 'vav_in', tag: l.vav.tag, ...(which === 'end' && r.hotDeck ? { deck: 'hot' } : {}) };
    if (l.kind === 'cap' && l.crossSys) return { k: 'cap', note: `Meets ${l.crossSys.id} (${l.crossSys.sys}), another system: check` };
    if (l.kind === 'cap') return { k: 'cap' };
    if (l.kind === 'continues') return { k: 'cap', note: l.crop ? "Continues off this view (cut by the view's edge)" : 'Continues off this view (break line)' };
    // (a turn box that goes down is a drop, not a riser: round 7, TAKEOFF showed a duct dropping to the run under it as
    // "Riser (up)")
    if (l.kind === 'riser') {
      // (round 7) the size label at the turn says which way: "24"x10" EA DN" over a box drawn as an exhaust's up
      let lbl = plan.stretches?.[l.from?.s]?.label || '';
      const DN = /(^|[^\w-])(DN|DOWN)\b(?!-)/i, UPW = /(^|[^\w-])UP\b(?!-)/i;
      // (round 7) or the riser's own label beside its box, its leader ending on it ("12x14 EA DN" on a roof plan, the
      // duct's own label "14x12 EA" saying nothing of the turn)
      if (!DN.test(lbl) && !UPW.test(lbl) && l.at && ppf) {
        const reach = Math.max(1.2 * (plan.stretches?.[l.from?.s]?.dPt || 0), ppf);
        const own = (plan.labels || []).filter((q) => (DN.test(q.text) || UPW.test(q.text)) && q.at && Math.hypot(q.at[0] - l.at[0], q.at[1] - l.at[1]) <= reach)
          .sort((a, b) => Math.hypot(a.at[0] - l.at[0], a.at[1] - l.at[1]) - Math.hypot(b.at[0] - l.at[0], b.at[1] - l.at[1]))[0];
        if (own) lbl = own.text;
      }
      const dn = DN.test(lbl), upw = UPW.test(lbl);
      const up = dn ? false : upw ? true : l.up;
      // (a riser drawn smaller than its duct: its own size as drawn - a 14x16 up off a 28x8's end)
      const rs = up && l.size && ppf ? l.size.map((v) => Math.round((v / ppf) * 12)) : null;
      // (0.119.0) and the system its label names ("26" x 24" RA UP"): a duct from a riser is the riser's air
      const rsys = sizeLabel(lbl)?.sys || null;
      return { k: up ? 'riser' : 'drop', note: up ? 'Duct up' : 'Duct down', ...(l.round ? {} : { _box: true }), ...(rs && rs.every((v) => v >= 4) ? { riser_size: rs } : {}), ...(rsys ? { _rsys: rsys } : {}) };
    }
    if (l.kind === 'unit') return { k: 'unit', tag: l.tag };
    // (a renovation's new duct where the existing duct carries on, drawn lighter)
    if (l.kind === 'open' && l.existing) return { k: 'open', existing: true, ...(l.tapExisting ? { tap_existing: true } : {}) };
    return { k: 'open' };
  };
  const fragments = S.runs.filter((r) => r.fragment && !r.outlineOf && r.pts.length >= 2 && r.lenFt >= 0.5).length;
  const outlines = [...new Set(S.runs.filter((r) => r.outlineOf).map((r) => r.outlineOf))];
  if (outlines.length) flags.push(`Double line around ${outlines.join(', ')} left out: the unit's outline, not duct.`);
  // (round 8: with the boxes a unit's tag beside them names - a mini split's wall unit - all of them units in the takeoff)
  const boxed = [...(plan.unitBoxes || []), ...(plan.notDuct || []).filter((x) => x.kind === 'unit' && x.why === 'tagged' && x.text).map((x) => x.text)];
  if (boxed.length) flags.push(`${boxed.join(', ')} drawn as ${boxed.length === 1 ? 'a box' : 'boxes'} in the duct's pen with ${boxed.length === 1 ? 'its tag' : 'their tags'}: left out of the duct runs (${boxed.length === 1 ? 'a unit' : 'units'}, not duct).`);
  flags.push(...notDuctFlags(plan.notDuct || []));
  // (round 7) a view drawn as a picture: its ducts are pixels - what was read of them is only what its labels say
  if (plan.picture) {
    // its size tags that name no duct read: one to take off for each spot their leaders point at (two tags on one
    // intake - its size, and its size with its air - are one)
    const spots = [];
    const sizeKey = (t) => { const z = sizeLabel(t); return z ? `${z.shape}:${z.w}x${z.d || ''}:${z.sys || ''}` : t; };
    // (one spot: the same size, its leaders' ends or the tags themselves within 4 ft - a louver's note and its intake's
    // written side by side point at two parts of one intake)
    const near = (a, b) => a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) <= 4 * ppf;
    for (const t of plan.freeTags || []) {
      const p = t.at || [t.x, t.y], c = [t.x, t.y], k = sizeKey(t.text);
      const s = spots.find((q) => q.k === k && (q.ps.some((x) => near(x, p)) || q.cs.some((x) => near(x, c))));
      if (s) { s.ps.push(p); s.cs.push(c); if (t.text.length > s.text.length) s.text = t.text; } else spots.push({ ps: [p], cs: [c], k, text: t.text });
    }
    // (counted by size, named by the fullest tag of it)
    const bySize = new Map();
    for (const s of spots) {
      const e = bySize.get(s.k) || { text: '', n: 0 };
      const t = s.text.replace(/\s+/g, ' ').trim();
      if (t.length > e.text.length) e.text = t;
      e.n++;
      bySize.set(s.k, e);
    }
    const list = [...bySize.values()].map((e) => (e.n > 1 ? `${e.text} (${e.n})` : e.text)).join(', ');
    flags.push(`This plan view is drawn as a picture (its lines are pixels; only its text, tags and leaders are lines): its ducts could not be read from it - take them off over the sheet in AlmostCAD TAKEOFF.${list ? ` Its size tags: ${list}.` : ''}`);
  }
  if (fragments) flags.push(`${fragments} short piece${fragments === 1 ? '' : 's'} of double line (under 2 ft, joined to nothing) left out: not duct, or too little to tell.`);
  // which pieces were drawn without a size ("piece 2 of 3, 6'-5""): the ones to look at
  const openPieces = (r) => {
    const n = r.sizes.length;
    const open = r.raw.sizes.map((x, k) => !x && !r.filled?.has(k));
    if (r.flip) open.reverse();
    const len = (k) => Math.hypot(r.pts[k + 1][0] - r.pts[k][0], r.pts[k + 1][1] - r.pts[k][1]) / ppf;
    const words = (f) => { const i = Math.round(f * 12); return `${Math.floor(i / 12)}'-${i % 12}"`; };
    // (round 7: "the drawn width (18'-11")" gave the piece's length where its width was looked for - each piece says how
    // wide it is drawn and how long it is)
    const wide = (k) => (r.sizes[k]?.w ? `${Math.round(r.sizes[k].w)}" wide, ` : '');
    const list = open.map((o, k) => (o && k < n && r.pts[k + 1] ? (n > 1 ? `piece ${k + 1} of ${n}, ${wide(k)}${words(len(k))} long` : `${wide(k)}${words(len(k))} long`) : null)).filter(Boolean);
    return list.length ? ` (${list.join('; ')})` : '';
  };
  // (round 7, a renovation) a run whose size labels all say (E) - existing duct drawn in the new duct's pen - is left out:
  // existing, not new work; a new duct tapping it taps existing duct
  for (const r of S.runs) {
    const lab = (r.raw.stretches || []).map((i) => plan.stretches?.[i]).filter((st) => st?.label);
    r.existingLbl = lab.length > 0 && lab.every((st) => st.existing);
  }
  const oldRuns = S.runs.filter((r) => r.existingLbl && !r.fragment);
  if (oldRuns.length) flags.push(`${oldRuns.length} duct run${oldRuns.length === 1 ? '' : 's'} labelled existing ((E)) left out: existing duct, not new work${oldRuns.some((r) => S.runs.some((q) => !q.existingLbl && [q.startL, q.endL].some((l) => l?.kind === 'tap' && r.raw.stretches.includes(l.stretch)))) ? ' - the new ducts off them tap existing duct' : ''}.`);
  const kept = S.runs.filter((r) => !r.fragment && !r.existingLbl && r.pts.length >= 2 && r.lenFt >= 0.5);
  const marks = marksOnRuns(plan, kept, ft, ppf);
  if (marks.lost) flags.push(`${marks.lost} damper / access panel mark${marks.lost === 1 ? '' : 's'} on no duct that was read: left out.`);
  const runs = kept.map((r) => {
    // sized by a label, carried from a labelled neighbour, or (a runout) by its device's neck: confirmed
    // (the main's id is known only now the ids are given)
    const sysFlags = (r.sysFlags || []).map((f) => f.replace('{main}', r.sysMain?.id || 'its main'));
    const conf = r.unsized || r.crossSys || sysFlags.length ? 'review' : 'confirmed';
    const xs = r.pts.map((p) => p[0]), ys = r.pts.map((p) => p[1]);
    const sizeNote = r.unsized ? `size not labeled: taken as drawn${openPieces(r)}` : r.neckOf ? `its unlabeled end at its ${r.neckOf} device's neck (the air device schedule)` : r.inletOf ? `its unlabeled end at the ${r.inletOf} inlet (the VAV box schedule)` : '';
    const sysNote = sysFlags.length ? `system: ${sysFlags.join('; ')}` : '';
    // (what its labels say it is made of: "SA-AL-DW" - aluminum, double wall)
    const made = madeOfRun(plan.stretches || [], r);
    return {
      id: r.id, src: r.i, sys: r.sys, _weakSys: !r.sysStrong, sys_from: r.sysWhy?.from || null, ...(r.sysMain?.id ? { sys_main: r.sysMain.id } : {}), pts: squareTurns(r.pts, { maxMove: ppf / 4 }).map(ft), sizes: r.sizes.map(sizeArr), zs: [],
      ...(made.mat ? { fab: { material: made.mat } } : {}), ...(made.walls.some(Boolean) ? { walls: made.walls } : {}),
      ...(made.service ? { scope: { system: made.service } } : {}),
      start: endOf(r.startL, r, 'start'), end: endOf(r.endL, r, 'end'),
      note: [sizeNote, sysNote].filter(Boolean).join('; '), _sizeNote: sizeNote, dtype: null,
      source_sheet: plan.sheet, lane: 'C', confidence: conf, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(r1),
      ...(marks.byRun.get(r.id) ? { acc: marks.byRun.get(r.id) } : {}),
    };
  });
  const vavs = (plan.vavs || []).map((v, vi) => {
    const row = vavRows.get(v.tag);
    // (round 8: no casing found - where its tag's leader ends, when it has one)
    const at = v.box ? [v.box.x, v.box.y] : v.lead || [v.x, v.y];
    // the way the air goes through it: from its inlet's last point to its outlet's first (or the one duct it has: the
    // way that duct runs); the box itself is set square to its casing and so to its ducts - never to the line between
    // two duct ends that sit a little off each other (a casing with its inlet off its centre: a VAV turned a few degrees)
    const inl = S.runs.find((r) => r.vavRole === 'inlet' && r.endL?.vav?.tag === v.tag);
    const out = S.runs.find((r) => r.vavRole === 'outlet' && r.startL?.vav?.tag === v.tag);
    const a = inl ? inl.pts[inl.pts.length - 1] : null, b = out ? out.pts[0] : null;
    const inDir = inl && inl.pts.length > 1 ? [a[0] - inl.pts[inl.pts.length - 2][0], a[1] - inl.pts[inl.pts.length - 2][1]] : null;
    const outDir = out && out.pts.length > 1 ? [out.pts[1][0] - b[0], out.pts[1][1] - b[1]] : null;
    const cs = v.box?.stretch != null ? plan.stretches?.[v.box.stretch] : null;
    const dir = vavWay({ a, b, inDir, outDir, casing: cs });
    // (round 9) its casing set on existing duct (drawn lighter): the inlets it has no duct of its own for come off existing
    // mains - a dual duct terminal's cold and hot deck alike
    const hotIn = S.runs.find((r) => r.vavRole === 'inlet' && r.hotDeck && r.endL?.vav?.tag === v.tag);
    const coldIn = S.runs.find((r) => r.vavRole === 'inlet' && !r.hotDeck && r.endL?.vav?.tag === v.tag);
    const offExisting = v.existingInlets ? { ...(!coldIn ? { inlet_existing: true } : {}), ...(row?.hot_inlet_dia_in && !hotIn ? { hot_inlet_existing: true } : {}) } : {};
    // (round 7: a dual duct terminal - its hot deck inlet beside its cold deck's, the schedule's)
    return { tag: v.tag, src: vi, cfm: row?.cooling_cfm_max ?? null, min: row?.cooling_cfm_min ?? null, inlet: row?.inlet_dia_in ?? null, ...vavCasingField(v, row), ...(row?.hot_inlet_dia_in ? { dual: true, inlet_hot: row.hot_inlet_dia_in } : {}), ...offExisting, xy: ft(at), dir, source_sheet: plan.sheet, lane: 'C', confidence: row ? 'confirmed' : 'review', bbox: v.label.map(r1) };
  });
  // (round 7, a renovation: the air devices drawn in the existing pen are not new work)
  const oldDevices = S.devices.filter(({ d }) => d.existing).length + (plan.tags || []).filter((tg) => tg.existing).reduce((a, tg) => a + Math.max(1, tg.typ || 1), 0);
  if (oldDevices) flags.push(`${oldDevices} air device${oldDevices === 1 ? '' : 's'} drawn in a lighter pen than the new ones (no type on the plan) left out: existing, not new work.`);
  const terminals = S.devices.filter(({ d }) => !d.turnBox && !d.existing && !result.airTypes?.[d.letter]?.openEnd).map(({ k, d, tag, vav }) => {
    const t = result.airTypes?.[d.letter] || null;
    // (the schedule's service, else the tag's letters - as a run's device evidence takes them - else the symbol)
    const sys = t?.service ? SYS_OF_SERVICE[t.service] || 'SA' : sysOfTag(d.letter) || (t ? 'SA' : d.diag === 'x' || d.ring ? 'SA' : 'RA');
    const ok = d.how && d.how !== 'size' && !d.flags.length && d.cfm != null;
    return {
      tag, src: k, type: d.letter || '', sys, cfm: d.cfm, xy: ft([d.cx, d.cy]), vav: sys === 'SA' ? vav : null, neck: t?.neckIn ?? undefined, vd: false,
      room: d.room || undefined, how: d.how, flags: d.flags, source_sheet: plan.sheet, lane: 'C', confidence: ok ? 'confirmed' : 'review',
      bbox: [d.x0, d.y0, d.x1, d.y1].map(r1),
      // (round 7) drawn on a duct's side: the middle of its side on the duct's wall - the side it stands on
      ...(d.wall ? { wall_at: ft(d.wall) } : {}),
    };
  });
  // tags no device was found for still count: n devices at the tag. A "TYP 2" tag pointing at one device found says
  // the rest are typical of it somewhere else (often not on this view): said in a flag, not put on the plan here
  // an open-ended duct's tag (the schedule's "X": its balanced cfm): the run end it points at is open on purpose
  const openEnds = [];
  (plan.tags || []).forEach((tg) => { if (result.airTypes?.[tg.letter]?.openEnd) openEnds.push({ letter: tg.letter, cfm: tg.cfm, at: ft(tg.leader || [tg.cx, tg.cy]), used: false }); });
  for (const r of runs) {
    for (const w of ['start', 'end']) {
      if (r[w].k !== 'open' && r[w].k !== 'cap') continue;
      const p = w === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
      const m = openEnds.filter((o) => Math.hypot(o.at[0] - p[0], o.at[1] - p[1]) <= 3).sort((a, b) => Math.hypot(a.at[0] - p[0], a.at[1] - p[1]) - Math.hypot(b.at[0] - p[0], b.at[1] - p[1]))[0];
      if (!m) continue;
      m.used = true;
      r[w] = { k: 'open', note: `Open ended (${m.letter} tag${m.cfm != null ? `: balanced at ${m.cfm} cfm` : ''})` };
    }
  }
  const lostX = openEnds.filter((o) => !o.used).length;
  if (lostX) flags.push(`${lostX} open-ended duct tag${lostX === 1 ? '' : 's'} (${openEnds[0].letter}) at no duct end that was read: check those ends by hand.`);
  (plan.tags || []).forEach((tg, ti) => {
    if (result.airTypes?.[tg.letter]?.openEnd || tg.existing) return;
    if (tg.devices?.length >= tg.typ) return;
    if (tg.devices?.length) { flags.push(`Tag ${tg.letter}${tg.cfm != null ? ` ${tg.cfm}` : ''} says TYP ${tg.typ}; ${tg.devices.length} found at its leader${tg.devices.length === 1 ? '' : 's'}: the others are typical of it elsewhere.`); return; }
    const missing = tg.typ - (tg.devices?.length || 0);
    const t = result.airTypes?.[tg.letter] || null;
    // (a tag with a cfm and no type letter: U, as a device found with no letter is - round 7: "-3", "-4"... read as names)
    const L = tg.letter || 'U';
    for (let i = 0; i < missing; i++) {
      let n = terminals.filter((x) => (x.type || 'U') === L).length + 1;
      while (terminals.some((x) => x.tag === `${L}-${n}`)) n++;
      terminals.push({ tag: `${L}-${n}`, src: `tag${ti}.${i}`, type: tg.letter, sys: t?.service ? SYS_OF_SERVICE[t.service] || 'SA' : sysOfTag(tg.letter) || 'SA', cfm: tg.cfm, xy: ft(tg.leader || [tg.cx, tg.cy]), vav: null, neck: t?.neckIn ?? undefined, vd: false, how: 'tag', flags: ['counted from its tag: the symbol was not found', ...(tg.unknownType ? [`type ${tg.letter} is not on the air device schedule`] : [])], source_sheet: plan.sheet, lane: 'C', confidence: 'review', bbox: [tg.cx - tg.r, tg.cy - tg.r, tg.cx + tg.r, tg.cy + tg.r].map(r1) });
    }
  });
  // the air devices left out as existing, listed with their own tags (round 7): AlmostTakeoff shows them left out and
  // Accept puts one in the takeoff (a sheet that draws some new devices light)
  const existing_terminals = [];
  const nextU = () => { let n = 1; while (terminals.some((x) => x.tag === `U-${n}`) || existing_terminals.some((x) => x.tag === `U-${n}`)) n++; return `U-${n}`; };
  const oldWhy = 'existing: drawn in a lighter pen than the new ones, with no type - left out (Accept puts it in the takeoff)';
  for (const { k, d } of S.devices) {
    if (!d.existing || d.turnBox) continue;
    existing_terminals.push({ tag: nextU(), src: k, type: d.letter || '', sys: d.diag === 'x' ? 'SA' : 'RA', cfm: d.cfm, xy: ft([d.cx, d.cy]), vav: null, vd: false, room: d.room || undefined, how: d.how, flags: [oldWhy], source_sheet: plan.sheet, lane: 'C', confidence: 'review', existing: true, bbox: [d.x0, d.y0, d.x1, d.y1].map(r1) });
  }
  (plan.tags || []).forEach((tg, ti) => {
    if (!tg.existing) return;
    for (let i = 0; i < Math.max(1, tg.typ || 1); i++) existing_terminals.push({ tag: nextU(), src: `tag${ti}.${i}`, type: '', sys: 'SA', cfm: tg.cfm, xy: ft(tg.leader || [tg.cx, tg.cy]), vav: null, vd: false, how: 'tag', flags: [oldWhy], source_sheet: plan.sheet, lane: 'C', confidence: 'review', existing: true, bbox: [tg.cx - tg.r, tg.cy - tg.r, tg.cx + tg.r, tg.cy + tg.r].map(r1) });
  });
  // a grille counted from its tag (its symbol not found) beside a duct that ends in a box with a slash: the box is the
  // grille (a small one drawn like a riser), the duct drops to it; beside a capped or open end of a duct of its system
  // (or of none read), the grille is on that end (a wall grille drawn in its wall)
  for (const t of terminals) {
    // (a supply register too when its schedule says it is a sidewall one: on a duct's end)
    const at0 = result.airTypes?.[t.type];
    const sidewall = !!(at0 && airMount(Object.values(at0).filter((v) => typeof v === 'string').join(' ')));
    if (t.how !== 'tag' || (t.sys === 'SA' && !sidewall)) continue;
    let best = null;
    for (const r of runs) {
      for (const w of ['start', 'end']) {
        const e = r[w];
        const box = (e.k === 'riser' || e.k === 'drop') && e._box;
        const bare = (e.k === 'cap' || e.k === 'open') && !e.note && (r._weakSys || r.sys === t.sys || (t.sys === 'RA' && r.sys === 'EA'));
        if (!box && !bare) continue;
        const p = w === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
        const dd = Math.hypot(p[0] - t.xy[0], p[1] - t.xy[1]) + (box ? 0 : 0.5);
        if (dd <= 3 && (!best || dd < best.dd)) best = { r, w, p, dd, box };
      }
    }
    if (!best) continue;
    best.r[best.w] = { k: 'drop', grille: t.tag, ...(best.box ? {} : { mount: 'end' }) };
    if (best.r._weakSys && best.r.sys === 'SA' && t.sys !== 'SA') {
      // (its system is the grille's: renamed in that system, what refers to it too)
      const old = best.r.id;
      best.r.sys = t.sys;
      let n = 1;
      while (runs.some((q) => q.id === `${t.sys}-${n}`)) n++;
      best.r.id = `${t.sys}-${n}`;
      // (its note says where its system came from now: a close call's "supply by default" no longer stands)
      best.r.note = [best.r._sizeNote, `system: its device (${t.tag}, counted from its tag) is ${sysWord(t.sys)}`].filter(Boolean).join('; ');
      best.r.sys_from = result.airTypes?.[t.type]?.service ? 'device' : 'tag';
      for (const q of runs) for (const w of ['start', 'end']) if (q[w].on === old) q[w] = { ...q[w], on: best.r.id };
    }
    if (best.box) t.xy = best.p.slice();
    t.flags = [best.box ? `its symbol: the box with a slash at the end of ${best.r.id} (drawn like a riser)` : `on the end of ${best.r.id} (its symbol not found): check`];
  }
  // (0.119.0) a run whose system nothing strong gave: a riser's label at its end, or a louver its end meets (a louver
  // note's leader ending on it, or the note within 3 ft of its open end) names its air - renamed in it, what refers
  // to it too
  const louvers = (plan.louvers || []).map((v) => ({ ...v, xy: ft(v.at) }));
  const rename = (r, sys, why) => {
    if (r.sys === sys) return;
    const old = r.id;
    r.sys = sys;
    let n = 1;
    while (runs.some((q) => q.id === `${sys}-${n}`)) n++;
    r.id = `${sys}-${n}`;
    r.sys_from = why;
    r.note = [r._sizeNote, why === 'fan' ? `system: ${sysWord(sys)}, by the fan it ends at` : `system: ${why === 'riser' ? 'its riser\'s label' : 'the louver it ends at'} says ${sysWord(sys)}`].filter(Boolean).join('; ');
    for (const q of runs) for (const w of ['start', 'end']) if (q[w].on === old) q[w] = { ...q[w], on: r.id };
  };
  const nearLouver = (p, e) => {
    if (!(e.k === 'open' || e.k === 'cap' || e.k === 'unit')) return null;
    return louvers.filter((v) => Math.hypot(v.xy[0] - p[0], v.xy[1] - p[1]) <= 3).sort((a, b) => Math.hypot(a.xy[0] - p[0], a.xy[1] - p[1]) - Math.hypot(b.xy[0] - p[0], b.xy[1] - p[1]))[0] || null;
  };
  for (const r of runs) {
    if (!r._weakSys) continue;
    const rs = r.start._rsys || r.end._rsys;
    if (rs) { rename(r, rs, 'riser'); continue; }
    const lv = nearLouver(r.pts[0], r.start) || nearLouver(r.pts[r.pts.length - 1], r.end);
    if (lv) rename(r, lv.sys, 'louver');
  }
  // (0.119.0) an inline fan moves the air, it does not change it: a run ending on a fan (a return, exhaust, supply or
  // inline fan) whose system nothing strong gave takes the system of the duct on the fan's other side (a return main
  // through its return fan came out supply past the fan)
  systemsAcrossFans(runs, rename);
  // (and a run ending at a fan of one air - an exhaust fan's duct - is that air: by its tag within 3 ft of the end, the
  // fan's box not read as a unit - nested squares)
  systemsAtFans(runs, rename, (plan.equipment || []).map((e) => ({ tag: e.tag, xy: ft([e.x, e.y]) })));
  // what taps a renamed run (with nothing of its own) follows it
  for (let pass = 0; pass < 3; pass++) {
    for (const r of runs) {
      if (!r._weakSys || ['riser', 'louver', 'fan'].includes(r.sys_from)) continue;
      const on = r.start.on || r.end.on;
      const m = on && runs.find((q) => q.id === on);
      if (r._weakSys && !['riser', 'louver', 'fan'].includes(r.sys_from) && m && ['riser', 'louver', 'fan'].includes(m.sys_from) && m.sys !== r.sys) rename(r, m.sys, m.sys_from);
    }
  }
  for (const r of runs) { for (const w of ['start', 'end']) { delete r[w]._box; delete r[w]._rsys; } delete r._weakSys; delete r._sizeNote; }
  // the keynotes the plan's tags (hexagons, circles) point at: at a duct's open end or riser, what it says ("UP TO EF-7", "UP
  // THROUGH THE ROOF": a riser up, to that unit); on a duct, a note on it
  const eqTags = new Set((result.takeoffSchedules ? [...(result.takeoffSchedules.fans || []), ...(result.takeoffSchedules.rtu || []), ...(result.takeoffSchedules.heaters || [])] : []).map((e) => e.tag));
  // (a note naming its air - "S/A DUCT UP TO RTU-1", "RETURN AIR" - is about a duct of that system: one of it first)
  const airOf = (t) => (/\bS\/A\b|\bSUPPLY\b/i.test(t) ? 'SA' : /\bR\/A\b|\bRETURN\b/i.test(t) ? 'RA' : /\bE\/A\b|\bEXHAUST\b/i.test(t) ? 'EA' : /\bO\/A\b|\bOUTSIDE\s+AIR\b/i.test(t) ? 'OA' : null);
  // (the tags with leaders first: a tag with none takes an end no other note was put on - round 7)
  const taken = new Set();
  const keyed = [...(plan.keyed || [])].sort((a, b) => (b.tips?.length ? 1 : 0) - (a.tips?.length ? 1 : 0));
  for (const k of keyed) {
    if (!k.text) continue;
    // (a note about piping - "RS, RL PIPING UP TO ...", "DTS AND DTR UP TO ..." - is not about a duct)
    if (!/\bDUCT/i.test(k.text) && /\bPIP(E|ES|ING)\b|\b(DT|CHW|HW|CW|HHW|R)[SRL]\b|REFRIGERANT|CONDENSATE|\bGAS\b/i.test(k.text)) continue;
    const word = `Keynote ${k.n}: ${k.text.replace(/\s+/g, ' ').trim()}`;
    const air = airOf(k.text);
    // (round 7: a tag with no leader stands beside what it is about - a circled drawing note a little way off its riser)
    const bare = !(k.tips || []).length;
    const targets = !bare ? k.tips.map((t) => ({ p: ft(t), reach: 1.5 })) : [{ p: ft(k.at), reach: k.r / ppf + (k.round ? 4.5 : 3) }];
    for (const { p: q, reach } of targets) {
      let best = null;
      for (const r of runs) {
        for (const w of ['start', 'end']) {
          const e = r[w];
          if (e.k !== 'open' && e.k !== 'riser' && e.k !== 'cap' && !(e.k === 'drop' && e.grille == null)) continue;
          // (an end at existing duct runs on as existing: a tag with no leader beside it is about something else)
          if (bare && ((e.k === 'open' && e.existing) || taken.has(`${r.id}:${w}`))) continue;
          const p = w === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
          const dd = Math.hypot(p[0] - q[0], p[1] - q[1]);
          // (another system's end only when it is much nearer)
          const score = dd + (air && r.sys !== air ? 2 : 0);
          if (dd <= reach && (!best || score < best.score)) best = { r, w, dd, score };
        }
      }
      if (best) {
        const e = best.r[best.w];
        taken.add(`${best.r.id}:${best.w}`);
        // (a goose neck or a roof cap: up through the roof)
        // ("UP" as a word: not MAKE-UP AIR, START-UP)
        const up = /(^|[^\w-])UP\b(?!-)|GOOSE\s*NECK|THRO?U(GH)?\s+(THE\s+)?ROOF|ROOF\s+CAP/i.test(k.text), down = !up && /(^|[^\w-])(DOWN|DN)\b(?!-)/i.test(k.text);
        const tag = (k.text.match(/\b[A-Z]{1,4}-\d[A-Z0-9-]*\b/g) || []).find((t) => eqTags.has(t));
        // (a turn drawn down keeps its drop: the keynote says where it goes)
        const turn = e.k === 'riser' || e.k === 'drop';
        if ((up || down) && !turn && !(e.k === 'cap' && e.note)) best.r[best.w] = { k: 'riser', note: word, ...(tag ? { tag } : {}) };
        else if (turn) best.r[best.w] = { ...e, note: e.note && !/^Duct (up|down)$/.test(e.note) ? `${e.note} · ${word}` : word, ...(tag && !e.tag ? { tag } : {}) };
        else if (e.k === 'open' && !e.note) best.r[best.w] = { ...e, note: word };
        continue;
      }
      // on a duct: a note on it
      const on = runs.map((r) => ({ r, q: nearestOnRun(r, q) })).filter((x) => x.q && x.q.dist <= x.q.half + 1).sort((a, b) => a.q.dist - b.q.dist)[0];
      if (on && !(on.r.note || '').includes(word)) on.r.note = on.r.note ? `${on.r.note} · ${word}` : word;
    }
  }
  const rooms = (plan.rooms || []).map((rm) => [rm.number, rm.name, ...ft([rm.x, rm.y])]);
  // the units drawn as boxes: with their tags inside (left out of the duct runs) or beside them (an outline)
  const unitShapes = [...(plan.unitShapes || []), ...S.runs.filter((r) => r.outlineOf).map((r) => {
    const st = plan.stretches?.[r.raw.stretches?.[0]];
    return st ? { tag: r.outlineOf, a: st.a, b: st.b, dir: st.dir, nrm: st.nrm, u0: st.u0, u1: st.u1, rho: st.rho, dPt: st.dPt, wIn: st.wIn, ...(st.grow ? { fit: st.grow } : {}) } : null;
  }).filter(Boolean)];
  // where ducts end on a unit (points): unitsOf puts the unit's ends there
  const unitEnds = S.runs.flatMap((r) => [[r.startL, r.pts[0]], [r.endL, r.pts[r.pts.length - 1]]].filter(([l, p]) => l?.kind === 'unit' && p).map(([l, p]) => ({ tag: l.tag, p })));
  // a branch into a main's elbow, straight on from one of its legs: a tee
  teesAtElbows(runs);
  // pants, Y and bullhead tees where the links read loose ends and a corner (fittings.js)
  splitsOfDesign(runs);
  // the ')(' of a vertical offset on round duct: the run it is on, its rise to check (vertoffsets.js)
  flags.push(...attachVertOffsets(runs, plan.vertOffsets, { toFt: ft, labels: plan.labels, ptPerFt: ppf }));
  // which of two ducts that cross is on top, as drawn (fittings.js): sent to TAKEOFF; what the drawing does not say is flagged
  const order = crossOrder({ plan, runs, toFt: ft });
  flags.push(...order.flags);
  for (const r of runs) {
    if (!order.unclear.includes(r.id)) continue;
    r.confidence = 'review';
    r.note = [r.note, 'crosses another duct: the drawing does not say which is on top (it goes under the bigger one unless set)'].filter(Boolean).join('; ');
  }
  const look = runs.filter((r) => r.confidence === 'review').length;
  if (look) flags.push(lookFlag(look));
  return {
    job: job || `${plan.sheet} ${plan.view.title}`.trim(), job_no: number, rev: '', engine: `AlmostTakeoff ${ENGINE_VERSION}`,
    source: `${file || 'drawing set'} ${plan.sheet} (${plan.view.title})`, ref: '',
    sheet: { name: plan.sheet, file, page: plan.page, scale: plan.view.scaleRead || plan.view.scale, ...sheetPlacement(plan, ox, oy), pt_per_ft: ppf, ...(viewOnPage(plan) ? { view_pt: viewOnPage(plan) } : {}) },
    // scope tags (src/takeoff/scopes.js): every item's drawing is the sheet it was read from
    scope: { drawing: plan.sheet },
    air_types, runs, ...(order.stack.length ? { stack: order.stack } : {}), vavs, terminals, collars: [], rooms, schedules: result.takeoffSchedules || {}, flags,
    // (the air devices left out as existing: not in the takeoff unless put back in the review)
    ...(existing_terminals.length ? { existing_terminals } : {}),
    // the units drawn as boxes with their tags (round 7: a fan coil's ducts end on it): where, how big, which way
    ...(unitShapes.length ? { units: withScheduleSize(withScheduleCfm(unitsOf(unitShapes, ft, ppf, unitEnds), result.takeoffSchedules), result.takeoffSchedules) } : {}),
    ...(result.vdRunouts ? { vd_runouts: true } : {}),
    // (round 8) the duct spec the notes give (sizes clear inside, the liner): AlmostCAD TAKEOFF's Duct Liner
    ...(result.spec ? { spec: { ...(typeof result.spec.clearInside === 'boolean' ? { clear_inside: result.spec.clearInside } : {}), ...(result.spec.linerIn ? { liner_in: result.spec.linerIn } : {}), said: (result.spec.said || []).slice(0, 4) } } : {}),
    // the legend's symbols found on the view (engine/legend.js): named by the legend, where they sit (feet of the view)
    ...(plan.symbols?.length ? { symbols: plan.symbols.map((sy) => ({ name: sy.name, at: ft(sy.at), rot: sy.rot, mirror: !!sy.mirror, sure: sy.hit >= sy.n, words: sy.words })) } : {}),
  };
}

/**
 * Which plan views go to AlmostCAD together: a sheet is one takeoff (one takeoff per sheet, the
 * views as drawn on the sheet). Views on one sheet drawn at another scale cannot share it - a takeoff has one scale on its
 * sheet - so each scale on a sheet is a takeoff of its own. plans: result.plans -> [{ page, sheet, title, ppf, plans:
 * [plan index...] }] in the order the plans come.
 */
export function sheetGroups(plans) {
  const out = [];
  plans.forEach((p, i) => {
    const ppf = Math.round((p.ptPerFt || 0) * 100) / 100;
    const g = out.find((o) => o.page === p.page && o.ppf === ppf);
    if (g) g.plans.push(i);
    else out.push({ page: p.page, sheet: p.sheet, title: p.sheetTitle || '', ppf, plans: [i] });
  });
  return out;
}

/**
 * One sheet's plan views as ONE design takeoff: each view's design moved into the sheet's frame where the view is drawn
 * (feet from the views' common corner), the second view's run names and device tags numbered on from the first's (SA-1
 * in both areas becomes SA-1 and SA-12), each view's notes said with its view's name. The whole sheet is drawn under it in
 * AlmostCAD (no view box: a sheet is not cropped to one view). parts: [{ plan, design }] of one sheet and
 * scale (sheetGroups); a single view comes back as its own design, the whole sheet under it.
 */
export function sheetDesign(parts, { file = '' } = {}) {
  if (!parts.length) return null;
  const strip = (d) => { const s = { ...d.sheet }; delete s.view_pt; return { ...d, sheet: s }; };
  if (parts.length === 1) return strip(parts[0].design);
  const p0 = parts[0].plan, ppf = p0.ptPerFt;
  const ox = Math.min(...parts.map((x) => designOrigin(x.plan)[0])), oy = Math.min(...parts.map((x) => designOrigin(x.plan)[1]));
  const used = new Set(), tags = new Set();
  const next = (id, seen) => {
    const m = /^(.*)-(\d+)$/.exec(id);
    if (!m) { let k = 2; while (seen.has(`${id}-${k}`)) k++; return `${id}-${k}`; }
    let n = Number(m[2]);
    while (seen.has(`${m[1]}-${n}`)) n++;
    return `${m[1]}-${n}`;
  };
  const SHARED = ['air_types', 'schedules', 'spec', 'vd_runouts', 'scope'];
  const flags = [], out = { runs: [], vavs: [], terminals: [], collars: [], rooms: [], symbols: [], units: [], existing_terminals: [] };
  for (const { plan, design } of parts) {
    // the names this view's runs and devices take: their own unless an earlier view has them
    const map = new Map();
    for (const r of design.runs || []) { const n = used.has(r.id) ? next(r.id, used) : r.id; used.add(n); if (n !== r.id) map.set(r.id, n); }
    for (const tm of design.terminals || []) { if (!tm.tag) continue; const n = tags.has(tm.tag) ? next(tm.tag, tags) : tm.tag; tags.add(n); if (n !== tm.tag) map.set(tm.tag, n); }
    const own = {};
    for (const [k, v] of Object.entries(design)) if (!SHARED.includes(k) && k !== 'sheet') own[k] = v;
    let d = JSON.parse(JSON.stringify(own));
    if (map.size) {
      const keys = [...map.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const re = new RegExp(`(?<![\\w-])(${keys.join('|')})(?![\\w-])`, 'g');
      d = JSON.parse(JSON.stringify(d).replace(re, (s) => map.get(s) ?? s));
    }
    const [vx, vy] = designOrigin(plan);
    const dx = (vx - ox) / ppf, dy = (vy - oy) / ppf;
    const mv = (q) => (Array.isArray(q) && q.length >= 2 ? [r2(q[0] + dx), r2(q[1] + dy), ...q.slice(2)] : q);
    for (const r of d.runs || []) { r.pts = (r.pts || []).map(mv); for (const a of r.acc || []) if (a.xy) a.xy = mv(a.xy); }
    for (const k of ['vavs', 'terminals', 'units', 'collars', 'existing_terminals']) for (const o of d[k] || []) if (o.xy) o.xy = mv(o.xy);
    for (const s of d.symbols || []) if (s.at) s.at = mv(s.at);
    d.rooms = (d.rooms || []).map((rm) => [rm[0], rm[1], r2(rm[2] + dx), r2(rm[3] + dy), ...rm.slice(4)]);
    for (const k of Object.keys(out)) out[k].push(...(d[k] || []));
    // (each view's own notes, said with its name; the count of runs to look at is said once for the sheet)
    for (const f of d.flags || []) if (!LOOK_FLAG.test(f)) flags.push(`${plan.view.title}: ${f}`);
  }
  const look = out.runs.filter((r) => r.confidence === 'review').length;
  if (look) flags.push(lookFlag(look));
  const d0 = parts[0].design;
  const scales = [...new Set(parts.map((x) => x.design.sheet?.scale).filter(Boolean))];
  const titles = parts.map((x) => x.plan.view.title);
  const sheet = { ...d0.sheet, ...sheetPlacement(p0, ox, oy), scale: scales.join(' / ') };
  delete sheet.view_pt;
  if (!sheetPlacement(p0, ox, oy).rotation_deg) delete sheet.rotation_deg;
  const res = {
    ...d0, job: `${p0.sheet} ${p0.sheetTitle || titles.join(' + ')}`.trim(),
    source: `${file || 'drawing set'} ${p0.sheet} (${titles.join(', ')})`, sheet,
    runs: out.runs, vavs: out.vavs, terminals: out.terminals, collars: out.collars, rooms: out.rooms, flags,
  };
  for (const k of ['symbols', 'units', 'existing_terminals']) { if (out[k].length) res[k] = out[k]; else delete res[k]; }
  return res;
}

/**
 * The whole set as the takeoff engine's job.json v0 (the JDuctCAM job import reads its duct runs as straight duct,
 * with a note to check them; equipment, rooms and terminals ride along). designs: each plan view's design takeoff as
 * JD Takeoff's review left it (by plan index; read fresh when not given).
 */
export function engineJob(result, { file = '', name = '', designs = null } = {}) {
  const sheets = result.sheets.map((s) => ({ id: s.number || `p${s.n}`, page: s.n, kind: s.kind, title: s.title, scale: s.views.find((v) => v.scale)?.scale || '', text_gate_score: r2(s.textScore), lanes_used: ['A', 'C'] }));
  const equipment = [];
  const ts = result.takeoffSchedules || {};
  for (const v of ts.vav || []) equipment.push({ tag: v.tag, type: 'VAV', serves: v.space_served || '', supply_cfm: v.cooling_cfm_max ?? null, min_cfm: v.cooling_cfm_min ?? null, inlet_in: v.inlet_dia_in ?? null, ...(v.hot_inlet_dia_in ? { dual: true, inlet_hot_in: v.hot_inlet_dia_in } : {}), source_sheet: v.source_sheet, lane: 'A', confidence: v.confidence });
  // (a fan coil's or a unit ventilator's row rides with the units: its kind, not RTU)
  for (const r of ts.rtu || []) equipment.push({ tag: r.tag, type: r.kind === 'fcu' ? 'FCU' : r.kind === 'uv' ? 'UV' : 'RTU', serves: r.area_served || r.space_served || '', supply_cfm: r.max_supply_cfm ?? null, oa_cfm: r.min_oa_cfm ?? null, source_sheet: r.source_sheet, lane: 'A', confidence: r.confidence });
  for (const f of ts.fans || []) equipment.push({ tag: f.tag, type: String(f.tag).split('-')[0] || 'FAN', serves: f.space_served || '', supply_cfm: f.cfm ?? null, source_sheet: f.source_sheet, lane: 'A', confidence: f.confidence });
  for (const h of ts.heaters || []) equipment.push({ tag: h.tag, type: String(h.tag).split('-')[0] || 'UH', serves: h.space_served || '', supply_cfm: h.cfm ?? null, source_sheet: h.source_sheet, lane: 'A', confidence: h.confidence });
  const rooms = [], terminals = [], duct_runs = [];
  result.plans.forEach((plan, pi) => {
    const d = designs ? designs[pi] : designTakeoff(result, plan, { file });
    if (!d) return; // a plan view left out of the takeoff
    const ppf = plan.ptPerFt;
    const roomBox = new Map(plan.rooms.map((rm) => [`${rm.number}|${rm.name}`, rm.tagBox]));
    for (const [number, name] of d.rooms) rooms.push({ number, name, source_sheet: plan.sheet, lane: 'A', confidence: 'confirmed', bbox: (roomBox.get(`${number}|${name}`) || []).map(r1) });
    for (const t of d.terminals) terminals.push({ tag: `${plan.sheet}:${t.tag}`, type: (result.airTypes?.[t.type]?.type || (t.sys === 'SA' ? 'DIFFUSER' : 'GRILLE')), symbol: t.type, service: t.sys === 'SA' ? 'SUPPLY' : t.sys === 'EA' ? 'EXHAUST' : 'RETURN', cfm: t.cfm, room: t.room || '', neck: t.neck ?? null, source_sheet: plan.sheet, lane: 'C', confidence: t.confidence, bbox: t.bbox });
    for (const r of d.runs) {
      const sz = r.sizes[0];
      const shape = sz.length === 1 ? 'round' : sz[2] === 'o' ? 'oval' : 'rect';
      const sizeTxt = shape === 'round' ? `${sz[0]}` : `${sz[0]}x${sz[1]}`;
      // one entry per size along the run (JDuctCAM cuts straight duct by size)
      let k0 = 0;
      for (let k = 1; k <= r.sizes.length; k++) {
        if (k < r.sizes.length && JSON.stringify(r.sizes[k]) === JSON.stringify(r.sizes[k0])) continue;
        const s = r.sizes[k0];
        const sh = s.length === 1 ? 'round' : s[2] === 'o' ? 'oval' : 'rect';
        const piece = r.pts.slice(k0, k + 1);
        const lenIn = piece.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - piece[i][0], q[1] - piece[i][1]), 0) * 12;
        if (lenIn < (num('jductcam', 'shortestRunIn') ?? 6)) { k0 = k; continue; } // fitting slop, not duct
        duct_runs.push({
          id: `${plan.sheet}:${r.id}${k0 || k < r.sizes.length ? `.${k0 + 1}` : ''}`, service: r.sys, shape: sh === 'oval' ? 'rect' : sh,
          size: sh === 'round' ? `${s[0]}` : `${s[0]}x${s[1]}`, polyline_ft: r.pts.slice(k0, k + 1),
          from: r.start.tag || r.start.on || '', to: r.end.tag || r.end.on || '', note: sh === 'oval' ? `flat oval ${s[0]}x${s[1]} sent as rectangular` : r.note,
          source_sheet: plan.sheet, lane: 'C', confidence: r.confidence, bbox: r.bbox,
        });
        k0 = k;
      }
      void shape; void sizeTxt; void ppf;
    }
  });
  return {
    job: { name: name || file.replace(/\.pdf$/i, '') || 'Takeoff', source_files: file ? [file] : [], created: new Date().toISOString().slice(0, 10), engine_version: ENGINE_VERSION },
    sheets, equipment, rooms, terminals, duct_runs, notes: (result.flags || []).map((t) => ({ text: t })),
  };
}

/**
 * JDuctCAM fitting items from a design takeoff: its heights worked out the way JDcad TAKEOFF builds it (mains under the
 * structure, smaller lines dropping under bigger ones), then JDcad's own shop-real model of it turned into JDuctCAM job
 * items (src/takeoff/jductcam.js, which TAKEOFF sends its edited takeoff with). -> { job, proj, items, specials, _comment }
 */
export function jductcamItems(design, { standards = {}, jobNo = '' } = {}) {
  const job = solveHeights(normalizeJob(design, { standards }), { standards }).job;
  return jductcamFromJob(job, {
    standards, jobNo: jobNo || String(design.job_no || design.sheet?.name || 'TAKEOFF'), proj: design.job || '', sheetName: design.sheet?.name || '',
    from: `AlmostTakeoff ${ENGINE_VERSION}: ${design.source || ''}`,
  });
}

/**
 * CSV text of the whole reading: the sheet index, the schedules, the counts per plan view, duct and fittings.
 * designs: each plan view's design takeoff as the review left it (by plan index; read fresh when not given).
 */
/** A CSV cell: a text a spreadsheet would run as a formula (=, +, @, a tab or a return first, or a dash before a word)
 * is written with an apostrophe first (Excel shows it as text); quoted when it holds a comma, a quote or a return. */
export function csvCell(c) {
  let t = c == null ? '' : String(c);
  if (typeof c === 'string' && (/^[=+@\t\r]/.test(t) || /^-(?![\d.]|-*$)/.test(t))) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
export const csvRow = (cells) => cells.map(csvCell).join(',');

/**
 * The takeoff as tables (what the CSV writes, and what an export template of your own picks from, exportlayout.js):
 *   { program, file,
 *     sheets: { columns, rows },
 *     schedules: [{ title, sheet, columns, rows }],
 *     plans: [{ title, sections: { devices, totals, runs, bySize, fittings, vavs, rooms } }],
 *     notes: [text] }
 * A table is { columns: [{ key, label }], rows: [{ key: value }] }; a plan's section also has `title` (its heading
 * cell in the standard CSV) and `lead` (the key whose value goes under the heading, or null).
 */
export function takeoffTables(result, { file = '', designs = null } = {}) {
  const sec = (title, lead, columns, rows = []) => ({ title, lead, columns: columns.map(([key, label]) => ({ key, label })), rows });
  const out = {
    program: `AlmostTakeoff ${ENGINE_VERSION}`, file,
    sheets: { columns: [['page', 'Page'], ['sheet', 'Sheet'], ['title', 'Title'], ['kind', 'Kind'], ['text', 'Text']].map(([key, label]) => ({ key, label })),
      rows: result.sheets.map((s) => ({ page: s.n, sheet: s.number, title: s.title, kind: s.kind, text: s.fonts.some((f) => f.mode === 'glyph') ? 'decoded from glyphs' : 'text layer' })) },
    schedules: result.schedules.map((s) => ({ title: s.title, sheet: s.sheet, columns: s.columns.map((c) => ({ key: c.key, label: c.header || c.key })), rows: s.rows.map((r) => ({ ...r.cells })) })),
    plans: [],
    notes: [...(result.flags || [])],
  };
  result.plans.forEach((plan, pi) => {
    const d = designs ? designs[pi] : designTakeoff(result, plan, { file });
    if (!d) return;
    const devices = sec('AIR DEVICES', 'tag', [['type', 'Type'], ['sys', 'Service'], ['cfm', 'CFM'], ['room', 'Room'], ['vav', 'VAV'], ['status', 'Status'], ['note', 'Note']],
      d.terminals.map((t) => ({ tag: t.tag, type: t.type, sys: t.sys, cfm: t.cfm ?? '', room: t.room || '', vav: t.vav || '', status: t.confidence, note: (t.flags || []).join('; ') })));
    const byType = {};
    for (const t of d.terminals) { const k = `${t.type || '?'}|${t.cfm ?? '?'}`; byType[k] = (byType[k] || 0) + 1; }
    const totals = sec('Totals', null, [['type', 'Type'], ['cfm', 'CFM'], ['count', 'Count']],
      Object.entries(byType).sort().map(([k, n]) => { const [type, cfm] = k.split('|'); return { type, cfm, count: n }; }));
    const bySize = {};
    const runs = sec('DUCT RUNS', 'id', [['sys', 'System'], ['size', 'Size'], ['length', 'Length (ft)'], ['from', 'From'], ['to', 'To'], ['status', 'Status']], d.runs.map((r) => {
      let len = 0;
      for (let k = 0; k < r.pts.length - 1; k++) {
        const l = Math.hypot(r.pts[k + 1][0] - r.pts[k][0], r.pts[k + 1][1] - r.pts[k][1]);
        len += l;
        const s = r.sizes[Math.min(k, r.sizes.length - 1)];
        const key = `${r.sys} ${s.length === 1 ? `${s[0]}Ø` : s[2] === 'o' ? `${s[0]}×${s[1]} FO` : `${s[0]}×${s[1]}`}`;
        bySize[key] = (bySize[key] || 0) + l;
      }
      const sz = [...new Set(r.sizes.map((s) => (s.length === 1 ? `${s[0]}Ø` : `${s[0]}×${s[1]}${s[2] === 'o' ? ' FO' : ''}`)))].join(' > ');
      return { id: r.id, sys: r.sys, size: sz, length: r1(len), from: r.start.k + (r.start.on ? ` ${r.start.on}` : r.start.tag ? ` ${r.start.tag}` : ''), to: r.end.k + (r.end.tag ? ` ${r.end.tag}` : r.end.grille ? ` ${r.end.grille}` : ''), status: r.confidence };
    }));
    const sizes = sec('Duct by size', null, [['size', 'Size'], ['length', 'Length (ft)']], Object.entries(bySize).sort().map(([size, v]) => ({ size, length: r1(v) })));
    // the fittings of the runs that are in the takeoff (a run left out takes its fittings with it)
    const kept = new Set(d.runs.map((r) => r.src));
    const fit = {};
    for (const r of plan.runs.filter((x, i) => kept.has(i))) for (const f of r.fittings) { const k = f.kind === 'elbow' ? `Elbow ${Math.round((f.angle || 90) / 15) * 15}°` : 'Transition'; fit[k] = (fit[k] || 0) + 1; }
    const taps = d.runs.filter((r) => r.start?.k === 'tap' || r.end?.k === 'tap').length;
    const caps = d.runs.reduce((n, r) => n + (r.start?.k === 'cap' ? 1 : 0) + (r.end?.k === 'cap' ? 1 : 0), 0);
    const fittings = sec('Fittings (as drawn)', null, [['kind', 'Kind'], ['count', 'Count']],
      [...Object.entries(fit).sort().map(([kind, count]) => ({ kind, count })), { kind: 'Tap / tee', count: taps }, { kind: 'End cap', count: caps }]);
    const vavs = sec('VAV BOXES', null, [['tag', 'Tag'], ['cfm', 'Max CFM'], ['inlet', 'Inlet']], d.vavs.map((v) => ({ tag: v.tag, cfm: v.cfm ?? '', inlet: v.inlet ?? '' })));
    const rooms = sec('ROOMS', null, [['number', 'Number'], ['name', 'Name']], d.rooms.map(([number, name]) => ({ number, name })));
    out.plans.push({ title: `${plan.sheet} ${plan.view.title} (${plan.view.scale})`, sheet: plan.sheet, view: plan.view.title, sections: { devices, totals, runs, bySize: sizes, fittings, vavs, rooms } });
  });
  return out;
}

/** The order the standard CSV writes a plan's sections in. */
export const PLAN_SECTIONS = ['devices', 'totals', 'runs', 'bySize', 'fittings', 'vavs', 'rooms'];

/** The takeoff list as CSV (the standard layout; an export template of your own: exportlayout.js layoutCsv). */
export function takeoffCsv(result, opts = {}) {
  const T = takeoffTables(result, opts);
  const row = csvRow;
  const L = [];
  L.push(row([T.program, T.file]));
  L.push('');
  L.push(row(['SHEETS']));
  L.push(row(T.sheets.columns.map((c) => c.label)));
  for (const r of T.sheets.rows) L.push(row(T.sheets.columns.map((c) => r[c.key])));
  for (const s of T.schedules) {
    L.push('');
    L.push(row([`${s.title} (${s.sheet})`]));
    L.push(row(s.columns.map((c) => c.label)));
    for (const r of s.rows) L.push(row(s.columns.map((c) => r[c.key] ?? '')));
  }
  for (const p of T.plans) {
    L.push('');
    L.push(row([p.title]));
    for (const k of PLAN_SECTIONS) {
      const S = p.sections[k];
      L.push(row([S.title, ...S.columns.map((c) => c.label)]));
      for (const r of S.rows) L.push(row([S.lead ? r[S.lead] : '', ...S.columns.map((c) => r[c.key])]));
    }
  }
  if (T.notes.length) { L.push(''); L.push(row(['NOTES'])); for (const f of T.notes) L.push(row([f])); }
  return L.join('\r\n') + '\r\n';
}

export { sizeText };
