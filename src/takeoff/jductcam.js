// A takeoff as JDuctCAM job items (pure, Node-tested): JDcad's own shop-real model of the takeoff (geometry.js:
// straights cut at the joint length, elbows, transitions, offsets, caps, tap collars and spin-ins) turned into the
// items JDuctCAM imports. TAKEOFF sends its edited takeoff with it (the fittings as edited: deleted pieces gone, new
// sizes, offsets made by the heights); JD Takeoff's Send to JDuctCAM too. Gauges, seams and connectors are left to
// JDuctCAM's own standards unless the takeoff sets them (fab.js: a line's or a fitting's choices); its numbers for
// collars, taps and elbows come from JD Takeoff's standards (jductcam).
//
//   jductcamFromJob(job, { standards, jobNo, proj, sheetName, from, built }) -> { job, proj, items, specials, _comment }
//
// An offset (one size, up or down): rectangular, one transition_rect with the rise as its depth-wise offset
// (offset_y: the far end's centre above the near end's); round or flat oval, two elbows at the offset's slope (the
// way a round offset is made) and the straight between them, listed with a note.
import { camScope } from './scopes.js';
import { buildModel } from './geometry.js';
import { goredOffset, acrossBend } from './offsets.js';
import { accessoryLength, risingSize } from './accessories.js';
import { sizeText, findItem, pieceWall, pieceLiner, linerText } from './job.js';
import { fabItem, modelPieceFab } from './fab.js';
import { cutLengths, jointLength, modelPieceIds, SHORTEST_CUT } from './cuts.js';
import STANDARDS from '../jdtakeoff/standards.json' with { type: 'json' };
import { itemFromRoles, fittingSpec, fittingLabelOf, accessoryLabel, BOUGHT, transitionKey, known, shapeKey, ELBOW_TYPES, TRANSITION_TYPES, OFFSET_TYPES, ACCESSORY_TYPES, END_TYPES, REDUCING_ELBOWS, REDUCING_ELBOW_TYPES, TEE_TYPES, tapTypes } from '../duct/jdfittings.js';

const num = (group, key) => STANDARDS[group]?.[key]?.value;
const r16 = (v) => Math.round(v * 16) / 16;
const DEG = Math.PI / 180;

/**
 * The fitting a person picked for a piece in TAKEOFF (MODIFY > PROPERTIES > Type) - { type, params } - or null.
 * Elbows and transitions / offsets keep it on the run's vertex (fit[k].jElbow / fit[k].jTrans), caps and taps on the
 * run's end, a runout's spin-in on its diffuser's feed, an accessory on itself.
 */
export function pickedFitting(job, p) {
  const r = job.runs.find((x) => x.id === p.run);
  if (p.kind === 'elbow') return (p.vtx != null ? r?.fit?.[p.vtx]?.jElbow : null) || null;
  if (p.kind === 'transition') return r?.fit?.[p.seg]?.jTrans || null;
  if (p.kind === 'cap') return r?.[p.which]?.jt || null;
  if (p.kind === 'collar') {
    if (p.terminal) return job.terminals.find((t) => t.tag === p.terminal)?.feed?.jt || null;
    return r?.[p.which === 'end' ? 'end' : 'start']?.jt || null;
  }
  if (p.kind === 'accessory') {
    const ac = r?.acc?.[p.acc];
    return { type: p.type, params: ac?.params || {} };
  }
  if (p.kind === 'tee') return r?.[p.which]?.jt || null;
  return null;
}

const DEG_OF = (a, b) => (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]))) * 180) / Math.PI;
/**
 * What a tee piece is (0.30): { kind: 'tee' | 'y' | 'cross' | 'split' | 'split3', main, through, branch, legs, angle } -
 * the ducts at it by their sizes and directions out of it (main: the biggest, the piece is its; through: the one
 * carrying straight on; branch: the biggest of the rest; legs: the ducts a split goes into; angle: the branch's or a
 * leg's off the main, degrees).
 */
export function teeKind(job, p) {
  if (p.kind !== 'tee') return null;
  const out = [];
  for (const id of [p.run, ...(p.on || [])]) {
    const r = job.runs.find((x) => x.id === id);
    if (!r) continue;
    const at = p.at;
    const w = r === job.runs.find((x) => x.id === p.run) ? p.which : (Math.hypot(r.pts[0][0] - at[0], r.pts[0][1] - at[1]) <= Math.hypot(r.pts.at(-1)[0] - at[0], r.pts.at(-1)[1] - at[1]) ? 'start' : 'end');
    const a = w === 'start' ? r.pts[0] : r.pts.at(-1), b = w === 'start' ? r.pts[1] : r.pts.at(-2);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    out.push({ id, size: w === 'start' ? r.segs[0].size : r.segs.at(-1).size, dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] });
  }
  const main = out.find((x) => x.id === p.run);
  if (!main) return null;
  const rest = out.filter((x) => x !== main);
  // the main's own direction INTO the tee is -dir: a duct going on from it leaves the tee along -main.dir
  const on = [-main.dir[0], -main.dir[1]];
  const through = rest.find((x) => DEG_OF(x.dir, on) < 5);
  const others = rest.filter((x) => x !== through).sort((x, y) => (y.size.w * y.size.d) - (x.size.w * x.size.d));
  const branch = others[0];
  if (!branch) return { kind: 'tee', main, through, branch: through, legs: [], angle: 0 };
  // a bullhead: the biggest duct ends square on two ducts that run away from each other, one each side (no duct carries
  // straight on): AlmostCAM's tee made the other way round - the two legs are its run (the first, the larger, is its
  // trunk), the duct that feeds it is its branch
  if (!through && rest.length === 2 && DEG_OF(rest[0].dir, on) >= 80 && DEG_OF(rest[1].dir, on) >= 80 && DEG_OF(rest[0].dir, rest[1].dir) >= 170) {
    const [lead, other] = (rest[0].size.w * rest[0].size.d) >= (rest[1].size.w * rest[1].size.d) ? [rest[0], rest[1]] : [rest[1], rest[0]];
    return { kind: 'tee', main: lead, through: other, branch: main, legs: [], angle: 90, bullhead: true };
  }
  const angle = Math.round(DEG_OF(branch.dir, on));
  // (four ducts with one carrying straight on: a cross when the others leave square, a three-way split when they lean on)
  if (through) return { kind: rest.length >= 3 ? (angle >= 60 ? 'cross' : 'split3') : angle <= 50 ? 'y' : 'tee', main, through, branch, legs: rest.length >= 3 && angle < 60 ? rest : [], angle };
  return { kind: rest.length >= 3 ? 'split3' : 'split', main, through: null, branch, legs: others, angle };
}

/** A tee's sizes for a fitting of `type`: the main's, the branch's (a leg's), the angle. */
function teeRoles(type, m, b, angle) {
  if (!m || !b) return null;
  const mr = m.shape === 'round';
  const l = Math.round((b.w + 4) * 16) / 16;
  const spec = fittingSpec(type);
  if (!spec) return null;
  if (spec.shape === 'round') return mr ? { dia: m.w, dia2: b.w, l, angle: angle || undefined } : null;
  if (spec.shape === 'oval' || type === 'oval_to_round_breeches') return m.shape === 'oval' ? { w: m.w, d: m.d, dia: b.w, l, angle: angle || undefined } : null;
  if (spec.shape === 'rect') return m.shape === 'rect' ? { w: m.w, d: m.d, w2: b.w, d2: b.d, l, angle: angle || undefined } : null;
  return null;
}

/** The sizes a piece gives a JDuctCAM fitting of `type` (its fields' roles), or null when it cannot be one. */
export function rolesOf(p, type, job, standards = {}) {
  let s = p.size;
  const dims = (z) => (z.shape === 'round' ? { dia: z.w } : { w: z.w, d: z.d });
  if (p.kind === 'elbow') {
    const angle = Math.round(((p.angle ?? Math.PI / 2) * 180) / Math.PI);
    // (round 8: an elbow turning up or down turns its depth - bendSize)
    s = bendSize(p, s);
    const throat = p.R > s.w / 2 + 1 ? Math.round((p.R - s.w / 2) * 8) / 8 : undefined;
    // a reducing elbow: its far end is the next duct's size
    const b = REDUCING_ELBOWS.has(type) && p.sizeB ? p.sizeB : s;
    if (s.shape === 'round') return { dia: s.w, dia2: REDUCING_ELBOWS.has(type) ? b.w : undefined, angle: Math.min(angle, 90), throat };
    if (s.shape === 'oval') return { w: s.w, d: s.d, w2: REDUCING_ELBOWS.has(type) ? b.w : undefined, d2: REDUCING_ELBOWS.has(type) ? b.d : undefined, angle: Math.min(angle, 90), throat: p.R || undefined };
    return { w: s.w, d: s.d, w2: b.w, angle: Math.min(angle, 90), throat };
  }
  if (p.kind === 'transition') {
    const a = p.sizeA, b = p.sizeB;
    const L = Math.max(6, Math.round((p.length || 12) * 8) / 8);
    const rise = r16((p.b?.[2] ?? 0) - (p.a?.[2] ?? 0));
    const run = Math.hypot((p.b?.[0] ?? 0) - (p.a?.[0] ?? 0), (p.b?.[1] ?? 0) - (p.a?.[1] ?? 0));
    if (isOffset(p)) {
      const rr = job?.runs.find((x) => x.id === p.run);
      const deg = rr?.fit?.[p.seg]?.offsetDeg ?? standards.offsetDeg?.value ?? 45;
      return { ...dims(a), l: L, offset: Math.abs(rise), rise, run: r16(run), angle: deg };
    }
    const k = transitionKey(a, b);
    if (k === 'round>round') return { dia: Math.max(a.w, b.w), dia2: Math.min(a.w, b.w), l: L, offset: Math.abs(rise) || undefined };
    if (k === 'rect>rect' || k === 'oval>oval') return { w: a.w, d: a.d, w2: b.w, d2: b.d, l: L, offset: Math.abs(rise) || undefined, rise };
    const [x, y] = a.shape === 'round' ? [b, a] : [a, b];
    const [o, q] = k === 'rect>oval' ? (a.shape === 'rect' ? [a, b] : [b, a]) : [x, y];
    if (k === 'rect>oval') return { w: o.w, d: o.d, w2: q.w, d2: q.d, l: L };
    return { w: o.w, d: o.d, dia: q.w, l: L, offset: Math.abs(rise) || undefined };
  }
  if (p.kind === 'cap') return END_SIZES[type] ? END_SIZES[type](s.shape === 'round' ? { ...s, d: s.w } : s, s.shape === 'round') : dims(s);
  if (p.kind === 'collar') {
    const m = p.mainSize;
    const mainRound = m?.shape === 'round';
    if (type === 'tangential_saddle' || type === 'helix_outlet') return mainRound ? { dia: m.w, dia2: s.w } : null;
    if (type === 'shoe_tap') return { dia: s.w, dia2: mainRound ? m.w : undefined };
    if (type === 'oval_tap' || type === 'oval_shoe') return m?.shape === 'oval' && s.shape === 'round' ? { w: m.w, d: m.d, dia: s.w } : null;
    if (type === 'oval_tap_rect') return m?.shape === 'rect' && s.shape === 'oval' ? { w: m.w, d: m.d, w2: s.w, d2: s.d } : null;
    if (type === 'oval_branch_on_round') return mainRound && s.shape === 'oval' ? { dia: m.w, w2: s.w, d2: s.d } : null;
    // a tee or a Y kept on a tap (0.26's Add Fitting): the main's sizes and the branch's
    if (!['round_collar', 'rect_tap'].includes(type) && Object.values(TEE_TYPES).some((g) => Object.values(g).some((l) => l.includes(type)))) return teeRoles(type, m, s, 90);
    return dims(s);
  }
  if (p.kind === 'tee') {
    const k = teeKind(job, p);
    return k ? teeRoles(type, k.main.size, k.branch.size, k.angle) : null;
  }
  if (p.kind === 'accessory' || p.kind === 'straight') {
    const L = r16(Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]));
    if (type === 'saddle_access_panel') return { dia: s.w, l: L };
    // a reducer with a tap: its small end 2" less all round unless set
    if (type === 'reducer_tap') return { dia: s.w, dia2: Math.max(4, s.w - 4), l: L };
    // (round 7) a tee up / tee down: its branch where the takeoff has it, from the trunk's first end (AlmostCAM's Branch
    // position is to the branch's middle; its tile's 20" put a centred branch 5" off on a 30" trunk)
    if (type === 'trunking_rising_branch' && p.branchAt != null) return { ...dims(s), l: L, offset: r16(p.branchAt) };
    return { ...dims(s), l: L };
  }
  return null;
}

/** An end made as a fitting (0.30): its sizes from the duct's (a box or a hood is bigger than the duct it ends). */
const END_SIZES = {
  boot_rect: (s) => ({ w: s.w, d: s.d, w2: s.w + 6, d2: s.d, l: 10 }),
  plenum_box: (s, round) => ({ w: s.w + 8, d: s.d + 6, l: 16, dia: round ? s.w : undefined }),
  grille_box: (s, round) => ({ w: s.w + 8, d: s.d + 4, l: 12, dia: round ? s.w : undefined }),
  filter_box: (s, round) => ({ w: s.w + 8, d: s.d + 6, l: 18, dia: round ? s.w : undefined }),
  slotted_plenum: (s, round) => ({ w: s.w + 2, d: s.d + 2, l: 10, dia: round ? s.w : undefined }),
  skip_box: (s) => ({ w: s.w + 4, d: s.d + 4, l: 10 }),
  curb: (s) => ({ w: s.w + 4, d: s.d + 4, l: 14 }),
  curb_adapter: (s) => ({ w: s.w, d: s.d, w2: s.w + 6, d2: s.d + 6 }),
  pyramid_hood: (s) => ({ w: s.w, d: s.d, w2: s.w + 14, d2: s.d + 14, l: 14 }),
  canopy_hood: (s) => ({ w: s.w, d: s.d, w2: s.w + 18, d2: s.d + 18, l: 12 }),
  twin_roof_hood: (s) => ({ w: s.w, d: s.d, l: 14 }),
  weather_skirt: (s) => ({ w: s.w, d: s.d, l: 3 }),
  box_on_round: (s) => ({ w: s.w + 6, d: s.w + 6, dia: s.w }),
  tap_plate: (s) => ({ w: s.w + 6, l: s.w + 6, dia: s.w }),
  branch_plate: (s) => ({ w: s.w + 6, d: s.d + 6, dia: Math.min(s.w, s.d) }),
};

const CLASSIC = new Set(['end_cap', 'round_cap', 'oval_cap', 'round_collar', 'rect_tap', 'radius_elbow', 'elbow_sq_throat_heel', 'gore_elbow', 'oval_elbow', 'cone_reducer', 'square_to_round', 'oval_reducer', 'oval_to_round', 'rect_to_oval']);

const isOffset = (p) => {
  const a = p.sizeA, b = p.sizeB;
  if (!a || !b) return false;
  const same = a.shape === b.shape && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.d - b.d) < 0.01;
  return same && Math.abs((p.b?.[2] ?? 0) - (p.a?.[2] ?? 0)) >= 1 / 16;
};

/**
 * The fitting JDcad sends for a piece when nobody picked one: { type, params, note, special } or null (the classic
 * emission below makes it). The gap2 fittings where the takeoff already knows the shape: a round or flat oval offset
 * is one gored offset; a round reducer that keeps one side flush, an oval reducer, a round-to-oval or a
 * square-to-round that also rises is the offset fitting of its kind.
 */
export function autoFitting(p, { deg = 45, ratio = 1.5 } = {}) {
  if (p.kind !== 'transition') return null;
  const a = p.sizeA, b = p.sizeB;
  const rise = r16((p.b?.[2] ?? 0) - (p.a?.[2] ?? 0));
  if (Math.abs(rise) < 1 / 16) return null;
  const run = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
  if (isOffset(p)) {
    if (a.shape === 'rect') return null;
    const type = a.shape === 'round' ? 'gored_offset' : 'oval_offset';
    if (!fittingSpec(type)) return null;
    // the two gored elbows the takeoff made room for (offsets.js): the same slope, radius and straight between
    const g = goredOffset(rise, deg, a, ratio);
    // JDuctCAM bends its gores round a radius more than half the duct: a smaller step is two elbows (the old way)
    if (!(g.R >= acrossBend(a) / 2 + 0.5)) return null;
    // a flat oval as wide as it is deep is a round: no oval offset for it
    if (a.shape === 'oval' && Math.abs(a.w - a.d) < 0.01) return null;
    // the straight between the elbows: a field of the gored offset, a value of its own on the oval one
    const params = a.shape === 'oval' ? { 'fit.way': a.d >= a.w ? 'hard' : 'easy', 'fit.straight': r16(g.straight) } : {};
    const note = `offset ${rise > 0 ? 'up' : 'down'} ${Math.abs(rise)}": two ${Math.round(g.angle * 10) / 10}° gored elbows, ${r16(g.R)}" radius${g.straight > 1 / 16 ? `, ${r16(g.straight)}" straight between` : ''}, ${r16(g.run)}" along the duct`;
    // its slope and the straight between its elbows are the takeoff's (its sizes: they win over any value of its own)
    return { type, params, roles: { angle: Math.round(g.angle * 1000) / 1000, str: r16(g.straight) }, note, short: run < g.run - 0.5 };
  }
  const k = transitionKey(a, b);
  if (k === 'round>round') {
    // flush on one side: the centre steps half the change of diameter
    if (Math.abs(Math.abs(rise) - Math.abs(a.w - b.w) / 2) <= 1 / 8 && fittingSpec('ecc_cone_reducer')) return { type: 'ecc_cone_reducer', note: `flat on one side (${rise > 0 ? 'top' : 'bottom'} flush)` };
    return null;
  }
  if (k === 'oval>oval' && fittingSpec('oval_reducer_offset')) return { type: 'oval_reducer_offset', note: `the small end ${Math.abs(rise)}" ${rise > 0 ? 'up' : 'down'}` };
  if (k === 'oval>round' && fittingSpec('round_to_oval_offset')) return { type: 'round_to_oval_offset', note: `the round end ${Math.abs(rise)}" off the oval's centre` };
  if (k === 'rect>round' && fittingSpec('ecc_square_to_round')) return { type: 'ecc_square_to_round', note: `the round ${Math.abs(rise)}" off the square's centre` };
  return null;
}

/** Words for the classic choices (what TAKEOFF always called them). */
const CHOICE_WORD = { radius_elbow: 'Radius', elbow_sq_throat_heel: 'Mitered (square throat)', two_elbows: 'Two elbows (the duct between them)', round_collar: 'Spin-in collar', transition_rect: 'Transition (one piece)', jog_one: 'One piece (an offset transition)' };
export const choiceLabel = (type) => CHOICE_WORD[type] || accessoryLabel(type);

/**
 * What a piece can be made as in JDuctCAM, for MODIFY's Type list and the AI's takeoff edit:
 * { slot, current, options: [{ type, label, base? }] } or null (a straight, a joint, a riser's turn: nothing to pick).
 * current: what it is now (picked, else what the send makes of it).
 */
export function fittingChoices(job, p, standards = {}) {
  if (!p) return null;
  const s = p.size;
  const pick = pickedFitting(job, p);
  const opts = (types, base = {}) => known(types).map((t) => ({ type: t, label: choiceLabel(t), ...(base[t] ? { base: base[t] } : {}) }));
  if (p.kind === 'elbow') {
    if (p.vtx == null) return null;
    // (where the duct after it is another size: the reducing elbows too)
    const reduces = p.sizeB && (p.sizeB.shape !== s.shape || Math.abs(p.sizeB.w - s.w) > 0.01 || Math.abs(p.sizeB.d - s.d) > 0.01);
    const list = [...(ELBOW_TYPES[shapeKey(s)] || []), ...(reduces ? (REDUCING_ELBOW_TYPES[shapeKey(s)] || []).map((t) => ({ type: t, base: 'radius' })) : [])];
    const base = Object.fromEntries(list.map((e) => [e.type, e.base]));
    const cur = pick?.type || (s.shape === 'rect' ? (p.mitered ? 'elbow_sq_throat_heel' : 'radius_elbow') : list[0]?.type);
    // (round 8, L12) one of a jog's two elbows: the jog can be made one piece instead (an offset transition)
    return { slot: 'elbow', current: cur, options: opts([...list.map((e) => e.type), ...(p.jogAt != null ? ['jog_one'] : [])], base) };
  }
  if (p.kind === 'transition' && p.jog) {
    // (round 8, L12) a jog made one piece: the offset transition (both ways when one size), or two elbows again
    const same = sizeText(p.sizeA) === sizeText(p.sizeB);
    const types = ['transition_rect', ...(same ? ['offset_two_way'] : []), 'two_elbows'];
    return { slot: same ? 'offset' : 'transition', current: pick?.type && types.includes(pick.type) ? pick.type : 'transition_rect', options: opts(types) };
  }
  if (p.kind === 'transition') {
    if (isOffset(p)) {
      const types = OFFSET_TYPES[shapeKey(p.sizeA)] || [];
      const auto = autoFitting(p, { deg: standards.offsetDeg?.value ?? 45, ratio: standards.elbowRadius?.round ?? 1.5 });
      return { slot: 'offset', current: pick?.type || auto?.type || types[types.length - 1], options: opts(types) };
    }
    const types = TRANSITION_TYPES[transitionKey(p.sizeA, p.sizeB)] || [];
    const auto = autoFitting(p, { deg: standards.offsetDeg?.value ?? 45, ratio: standards.elbowRadius?.round ?? 1.5 });
    return { slot: 'transition', current: pick?.type || auto?.type || types[0], options: opts(types) };
  }
  if (p.kind === 'cap') {
    const types = END_TYPES[shapeKey(s)] || [];
    return { slot: 'cap', current: pick?.type || types[0], options: opts(types) };
  }
  if (p.kind === 'collar') {
    const types = tapTypes(s, p.mainSize);
    if (!types.length) return null;
    return { slot: 'collar', current: pick?.type || types[0], options: opts(types.includes(pick?.type) || !pick ? types : [pick.type, ...types]) };
  }
  if (p.kind === 'tee') {
    const k = teeKind(job, p);
    if (!k) return null;
    const types = TEE_TYPES[k.kind]?.[shapeKey(k.main.size)] || [];
    if (!types.length) return null;
    return { slot: 'tee', current: pick?.type || types[0], options: opts(types.includes(pick?.type) || !pick ? types : [pick.type, ...types]) };
  }
  if (p.kind === 'accessory') {
    const types = ACCESSORY_TYPES[shapeKey(s)] || [];
    return { slot: 'accessory', current: p.type, options: opts(types.includes(p.type) ? types : [p.type, ...types]) };
  }
  return null;
}

/** The accessory a straight of this size takes first (a damper of its shape). */
export const defaultAccessory = (size) => (ACCESSORY_TYPES[shapeKey(size)] || ['damper_sleeve_rect'])[0];
export { accessoryLength } from './accessories.js';

/**
 * A fitting's own values fitted to the duct it is made for, where its JDuctCAM tile's would not fit (a value a person
 * set is kept): a damper's blades to its depth and length, a splitter in the middle of a narrow duct, a hole or an
 * access panel inside its face, an adjustable back elbow's heel round its width. -> params (a new object).
 */
export function fitToSize(type, roles, params = {}, standards = {}) {
  const out = { ...params };
  const spec = fittingSpec(type);
  const tile = (k) => spec?.defaults?.find((d) => d.key === k)?.value;
  const set = (k, v) => { if (out[k] == null && Number.isFinite(v)) out[k] = r16(v); };
  const m = num('jductcam', 'doorMarginIn') ?? 1;
  const D = roles.d, W = roles.w, L = roles.l, dia = roles.dia;
  if (type === 'damper_sleeve_rect' || type === 'damper_box_rect') {
    // a blade as deep as the duct over the blades swings in the casing: enough of them for the length, never so many
    // the shafts crowd the sides
    if (D > 0 && L > 0) {
      const most = Math.max(1, Math.floor(D / 3));
      const n = Math.max(1, Math.min(most, Math.max(Math.round(tile('fit.blades') ?? 2), Math.ceil(D / Math.max(1, L - 1)))));
      if (out['fit.blades'] == null) out['fit.blades'] = n;
    }
  } else if (type === 'straight_splitter') {
    if (W > 0) set('fit.split_pos', Math.min(tile('fit.split_pos') ?? W / 2, W / 2));
  } else if (type === 'saddle_access_panel') {
    if (dia > 0) set('fit.opening_d', Math.min(tile('fit.opening_d') ?? 8, dia / 2));
    if (L > 0) set('fit.opening_w', Math.min(tile('fit.opening_w') ?? 10, L - 2 * m - 2));
  } else if (type === 'cap_with_hole') {
    if (W > 0 && D > 0) set('fit.hole_dia', Math.min(tile('fit.hole_dia') ?? 10, Math.min(W, D) - 2 * m));
  } else if (type === 'round_cap_hole') {
    if (dia > 0) set('fit.hole_dia', Math.min(tile('fit.hole_dia') ?? 6, dia - 2 * m));
  } else if (type === 'radius_elbow_adj_back' || type === 'octagonal_elbow') {
    // the heel outside the throat by the duct's width and more
    const throat = roles.throat ?? out['fit.throat'] ?? tile('fit.throat') ?? 0;
    if (W > 0) set('fit.heel_radius', Math.max(tile('fit.heel_radius') ?? 24, throat + W + 2));
  }
  return out;
}

export function jductcamFromJob(job, { standards = {}, jobNo = '', proj = '', sheetName = '', from = 'AlmostCAD TAKEOFF', built = null, numbers = null } = {}) {
  const model = buildModel(job, { standards, built });
  // (0.65.0) the joint the plan draws (cuts.js): the takeoff's own, else the shop's - it was the job's alone, so a joint
  // changed in Takeoff Standards after the takeoff was made cut other pieces than TAKEOFF and the shop drawing showed
  const jointIn = jointLength(job, standards);
  const shortest = SHORTEST_CUT;
  // (0.65.0) the shop drawing's piece numbers (shoppieces.js, by cuts.js modelPieceIds; a straight's cut k `${id}@${k}`):
  // a numbered piece goes as its own item, its number its piece and its sheet's drawing number its drawing - the ticket
  // AlmostCAM prints says what the sheet says
  const ids = numbers ? new Map() : null;
  if (ids) { const list = modelPieceIds(model); model.pieces.forEach((p, i) => ids.set(p, list[i])); }
  const numberOf = (id) => (numbers && id ? numbers[id] || null : null);
  const items = [], specials = [];
  const counts = new Map();
  const where = sheetName || job.sheet?.name || '';
  const name = (run, word) => { const k = `${run}|${word}`; const n = (counts.get(k) || 0) + 1; counts.set(k, n); return `${run} ${word}-${String(n).padStart(2, '0')}`; };
  // every piece carries its duct line's scope tags (drawing, floor, system, change_order, user1, user2: AlmostCAM's
  // item fields, src/takeoff/scopes.js); system stays the line's air system when no tag says otherwise
  // a piece made for an air device or a box (a diffuser's runout collar: its `key` names the device) carries THAT
  // item's tags; a duct line's pieces their line's
  const runById = new Map(job.runs.map((r) => [r.id, r]));
  const ownerOf = (p) => {
    const i = String(p.key || '').indexOf(':');
    const it = i > 0 ? findItem(job, p.key.slice(0, i), p.key.slice(i + 1)) : null;
    return it || runById.get(p.run);
  };
  // its wall (round 7: "SA-AL-DW" - a piece's label said double wall or lined): a straight's own piece, a fitting's
  // pieces on each side (one of them is enough), an end's or a branch's last piece - lined goes as AlmostCAM's liner
  // (1"), double wall as the item's special note (AlmostCAM cuts the outer shell; the inner liner is said once a line)
  const wallOf = (p) => pieceWall(job, p);
  // (round 8: lined as thick as its liner - its line's, the job's spec or the shop's; the piece's size is already its
  // sheet metal when the drawings give clear inside sizes: geometry.js withMetal)
  const wallItem = (w, p) => (w === 'lined' ? { liner: `${linerText(pieceLiner(job, p, standards)?.t ?? 1)} liner` } : w === 'double' ? { special: 'DOUBLE WALL' } : {});
  const dwSaid = new Set();
  // and its fabrication choices (fab.js: the line's, the piece's own over them) - what is not set is AlmostCAM's standard
  const base = (p) => {
    const w = wallOf(p);
    if (w === 'double' && !dwSaid.has(p.run)) { dwSaid.add(p.run); specials.push({ _special: `${p.run}: DOUBLE WALL where its label says DW - AlmostCAM cuts the outer shell (marked DOUBLE WALL); the inner liner and the insulation between are not in these items`, piece: p.run, location: `${where} ${p.run}`.trim() }); }
    return { piece: p.run, location: `${where} ${p.run}`.trim(), ...camScope(job, ownerOf(p), p.sys), qty: 1, ...fabItem(modelPieceFab(job, p), { shape: (p.size || p.sizeA)?.shape || 'rect', kind: p.kind }), ...wallItem(w, p), ...(ids ? { _src: p } : {}) };
  };
  const dims = (s) => (s.shape === 'round' ? { diameter: s.w } : { width: s.w, depth: s.d });
  const special = (p, text) => specials.push({ _special: text, piece: p.run, location: `${where} ${p.run}`.trim() });
  const offDeg = (p) => {
    const r = job.runs.find((x) => x.id === p.run);
    return r?.fit?.[p.seg]?.offsetDeg ?? standards.offsetDeg?.value ?? 45;
  };
  // a JDuctCAM fitting made from the piece's sizes; false when it cannot (said in the specials)
  const asFitting = (p, pick, { word = null, note = '', roles: more = null } = {}) => {
    const roles = rolesOf(p, pick.type, job, standards);
    if (!roles) { special(p, `${fittingLabelOf(pick.type)} does not fit here (${sizeText(p.size)}): sent as AlmostCAD draws it`); return false; }
    if (pick.noAngle) delete roles.angle;
    if (pick.roles) Object.assign(roles, pick.roles);
    if (more) Object.assign(roles, more);
    try {
      const it = itemFromRoles(pick.type, roles, { params: fitToSize(pick.type, roles, pick.params || {}, standards) });
      items.push({ ...base(p), ...it, name: name(p.run, word || fittingSpec(pick.type)?.mark || 'FT'), ...(note || pick.note ? { _note: note || pick.note } : {}) });
      return true;
    } catch (e) {
      special(p, `${fittingLabelOf(pick.type)} ${sizeText(p.size)}: ${e.message} - sent as AlmostCAD draws it`);
      return false;
    }
  };
  // (round 8: a line left out of the takeoff - not this shop's work - is not sent)
  const leftOut = new Set(job.runs.filter((r) => r.leftOut).map((r) => r.id));
  for (const p of model.pieces) {
    if (p.run && leftOut.has(p.run)) continue;
    const s = p.size;
    if (!s) continue;
    const isRound = s.shape === 'round', isOval = s.shape === 'oval';
    // what a person picked in TAKEOFF wins; then the fitting JDcad picks by itself
    const pick = pickedFitting(job, p);
    // (round 8, L12) a jog made one piece: the shop's offset transition - AlmostCAM's rectangular transition from the
    // size before to the size after, its outlet over across the width (offset_x, + to the left of the way the line runs)
    // and up or down (offset_y); one size: the two-way offset when picked
    if (p.kind === 'transition' && p.jog) {
      const a = p.sizeA, b = p.sizeB;
      const L = Math.max(6, Math.round((p.length || 12) * 8) / 8);
      const rise = r16((p.b?.[2] ?? 0) - (p.a?.[2] ?? 0));
      const same = a.shape === b.shape && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.d - b.d) < 0.01;
      const off = r16(p.jog.off);
      const over = `${Math.abs(off)}" over to the ${off >= 0 ? 'left' : 'right'}${Math.abs(rise) >= 1 / 16 ? `, ${Math.abs(rise)}" ${rise > 0 ? 'up' : 'down'}` : ''}`;
      if (same && pick?.type === 'offset_two_way') items.push({ ...base(p), name: name(p.run, 'OF'), type: 'offset_two_way', width: a.w, depth: a.d, length: L, offset_x: off, offset_y: rise, ...(pick.params || {}), _note: `offset in plan: ${over}` });
      else items.push({ ...base(p), name: name(p.run, same ? 'OF' : 'TR'), type: 'transition_rect', width: a.w, depth: a.d, width2: b.w, depth2: b.d, length: L, offset_x: off, offset_y: rise, ...(pick?.type === 'transition_rect' ? pick.params || {} : {}), _note: `offset in plan: ${over}` });
      continue;
    }
    if (p.kind === 'accessory') {
      const r = job.runs.find((x) => x.id === p.run);
      const room = r16(Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]));
      // (a volume damper in a joint of the duct: that joint, as long as it is, is the damper's piece)
      // (a tee up's or down's trunk: as long as the takeoff made it - a short straight beside it is folded in)
      const want = p.type === 'trunking_rising_branch' && !p.short ? room : r?.acc?.[p.acc]?.len || (p.inJoint ? room : accessoryLength(p.type, standards));
      // (its mark from the drawing, such as MD-4, with it - round 7)
      const mk = r?.acc?.[p.acc]?.mark;
      if (BOUGHT[p.type]) { special(p, `${BOUGHT[p.type].label.toUpperCase()}${mk ? ` ${mk}` : ''} ${sizeText(s)} in ${p.run} (bought, not cut)${p.short ? ` - it needs ${want}" of straight, there is ${room}": check` : ''}`); continue; }
      // it is cut at its own length; where its straight is shorter, that is said
      if (p.short && p.inJoint) special(p, `${accessoryLabel(p.type)} ${sizeText(s)} in ${p.run}: it needs ${accessoryLength(p.type, standards)}" of straight, its piece has ${room}" - put it in the tap or the next joint`);
      // (a flex connector at a fan with no straight to sit in goes on the fan's collar itself: nothing to check)
      else if (p.short && !p.fc) special(p, `${accessoryLabel(p.type)} ${sizeText(s)} in ${p.run}: it is ${want}" long, its straight has ${room}" - check where it goes`);
      const params = { ...(pick.params || {}) };
      // (round 7) a tee up's riser as wide as its duct: AlmostCAM's rising branch keeps 1" of metal each side of its hole
      // (a tee down is the same piece turned over: its drop off the duct's bottom - round 7)
      const dn = !!r?.acc?.[p.acc]?.down;
      // (round 7) a round drop off the duct's bottom (or a round riser off its top): the duct's own straight, and a spin-in
      // collar in its bottom - no rising branch fitting
      const rb = p.type === 'trunking_rising_branch' ? risingSize(r?.acc?.[p.acc]) : null;
      if (rb?.shape === 'round') {
        const type = isRound ? 'straight_round' : isOval ? 'oval_straight' : 'straight_rect';
        items.push({ ...base(p), name: name(p.run, 'ST'), type, ...dims(s), length: room });
        items.push({ ...base(p), name: name(p.run, 'COL'), type: 'round_collar', diameter: rb.w, length: num('jductcam', 'collarLengthIn') });
        special(p, `${rb.w}Ø ${dn ? 'DROP' : 'RISER'} off the ${dn ? 'bottom' : 'top'} of ${sizeText(s)} in ${p.run}: its spin-in collar cut into the straight's ${dn ? 'bottom' : 'top'}${r?.acc?.[p.acc]?.to ? ` (to ${r.acc[p.acc].to})` : ''}`);
        continue;
      }
      if (p.type === 'trunking_rising_branch' && s.shape === 'rect' && Number(params['fit.branch_w']) > s.w - 2) special(p, `TEE ${dn ? 'DOWN' : 'UP'} ${sizeText(s)} in ${p.run} with a ${params['fit.branch_w']}" ${dn ? 'drop' : 'riser'} across it: a full-width branch - AlmostCAM's rising branch keeps 1" of the duct's ${dn ? 'bottom' : 'top'} each side of its hole, so make this one by hand (a bullhead tee ${dn ? 'down' : 'up'}) or the duct wider there`);
      else if (p.type === 'trunking_rising_branch' && dn) special(p, `TEE DOWN ${sizeText(s)} in ${p.run}: AlmostCAM's rising branch straight, its branch on the bottom - turn it over when it is set up`);
      if (p.type === 'straight_access_door') {
        // the door sized to the duct: across its face with metal kept each side, along it inside its length
        const m = num('jductcam', 'doorMarginIn') ?? 1;
        const face = params['fit.door_face'] || 'top';
        const across = face === 'left' || face === 'right' ? s.d : s.w;
        const tile = (k) => fittingSpec('straight_access_door')?.defaults.find((d) => d.key === k)?.value;
        if (params['fit.door_w'] == null) params['fit.door_w'] = Math.min(tile('fit.door_w') ?? 14, r16(across - 2 * m));
        if (params['fit.door_h'] == null) params['fit.door_h'] = Math.min(tile('fit.door_h') ?? 10, r16(want - 2 * m - 2));
        if (!(params['fit.door_w'] >= 2 && params['fit.door_h'] >= 2)) { special(p, `ACCESS DOOR ${sizeText(s)} in ${p.run}: the duct is too small for a door cut in it - a bought door or a bigger straight`); continue; }
      }
      asFitting(p, { ...pick, params }, { note: p.fc ? `flex connector at ${p.unit}` : p.auto ? 'volume damper in the runout' : mk || '', roles: { l: want } });
      continue;
    }
    // a rectangular shoe tap (a 45-degree entry, read off the drawing or picked): AlmostCAM has no pattern of its own
    // for it yet - sent as its straight tap, the shoe said in the job's notes
    if (p.kind === 'collar' && pick?.type === 'rect_shoe_tap') {
      items.push({ ...base(p), name: name(p.run, 'TAP'), type: 'rect_tap', width: s.w, depth: s.d, length: num('jductcam', 'tapLengthIn'), fit_params: { tap_width: s.w, tap_depth: s.d, insertion_depth: num('jductcam', 'tapInsertionIn') } });
      special(p, `${sizeText(s)} SHOE TAP (45° entry) on ${p.run}: AlmostCAM has no rectangular shoe tap yet - sent as a straight tap; add the shoe by hand`);
      continue;
    }
    if (pick && pick.type !== 'two_elbows' && p.kind !== 'straight') {
      // the fittings JDcad always made (with JD Takeoff's own numbers for their throats, collars and taps)
      const isClassicDefault = CLASSIC.has(pick.type) && !Object.keys(pick.params || {}).length;
      if (!isClassicDefault) {
        // an offset keeps its run and rise in the picked fitting's own fields where it has them
        const extra = p.kind === 'transition' && isOffset(p) && (pick.type === 'gored_offset' || pick.type === 'oval_offset')
          ? autoFitting(p, { deg: offDeg(p), ratio: standards.elbowRadius?.round ?? 1.5 }) : null;
        const offsetPick = p.kind === 'transition' && isOffset(p) && (pick.type === 'gored_offset' || pick.type === 'oval_offset');
        if (offsetPick && !(extra && extra.type === pick.type)) {
          // too small a step for two gored elbows (JDuctCAM bends them round more than half the duct): the old way
          special(p, `${sizeText(p.size)} offset of ${Math.abs(r16((p.b?.[2] ?? 0) - (p.a?.[2] ?? 0)))}": too small a step for a ${fittingLabelOf(pick.type).toLowerCase()} - sent as two elbows`);
        } else {
          const use = extra && extra.type === pick.type ? { ...extra, params: { ...extra.params, ...(pick.params || {}) } } : pick;
        if (p.kind === 'transition' && pick.type === 'transition_rect') {
          // the classic rectangular transition / offset: offset_y keeps the rise's sign
          const rise = r16((p.b?.[2] ?? 0) - (p.a?.[2] ?? 0));
          const L = Math.max(6, Math.round((p.length || 12) * 8) / 8);
          items.push({ ...base(p), name: name(p.run, isOffset(p) ? 'OF' : 'TR'), type: 'transition_rect', width: p.sizeA.w, depth: p.sizeA.d, width2: p.sizeB.w, depth2: p.sizeB.d, length: L, offset_x: 0, offset_y: rise, ...(pick.params || {}) });
          continue;
        }
          if (asFitting(p, use)) continue;
        }
      }
    }
    const auto = !pick ? autoFitting(p, { deg: offDeg(p), ratio: standards.elbowRadius?.round ?? 1.5 }) : null;
    if (auto && asFitting(p, auto)) continue;
    if (p.kind === 'tee') {
      // where ducts meet (0.30: sent - a tee, a Y, a cross or a split as AlmostCAM makes it, its first type unless one
      // was picked)
      const k = teeKind(job, p);
      const t = k && (TEE_TYPES[k.kind]?.[shapeKey(k.main.size)] || []).find((x) => fittingSpec(x));
      if (!t) special(p, `${(k?.kind || 'tee').toUpperCase()} ${sizeText(s)} at ${p.run}: no AlmostCAM fitting for it - make it by hand`);
      else asFitting(p, { type: t, params: {} });
      continue;
    }
    if (p.kind === 'straight') {
      // (a rising branch's riser: its first inches are the fitting's own branch, sent with it)
      const L = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]) - (p.stub || 0);
      if (p.stub && L < 1) continue;
      const type = isRound ? 'straight_round' : isOval ? 'oval_straight' : 'straight_rect';
      // cut as the plan's joints are (cuts.js): full joints, a short remainder sharing the last full joint (two even
      // pieces instead of a long and a stub)
      const cuts = cutLengths(L, jointIn, shortest);
      if (!cuts.length) continue;
      if (cuts.length === 1 && cuts[0] < shortest) { special(p, `${sizeText(s)} straight ${r16(cuts[0])}" long between fittings: too short to cut on its own (fold it into the fitting beside it)`); continue; }
      const id = ids?.get(p);
      for (let k = 0; k < cuts.length;) {
        const no = numberOf(id && `${id}@${k}`);
        if (no) { items.push({ ...base(p), name: `${no.dwg ? `${no.dwg}-` : ''}${no.n} ST`, type, ...dims(s), length: cuts[k], piece: String(no.n), ...(no.dwg ? { drawing: no.dwg } : {}), _numbered: true }); k++; continue; }
        // pieces of one length side by side go as one item (its qty)
        let j = k + 1;
        while (j < cuts.length && Math.abs(cuts[j] - cuts[k]) < 1e-6 && !numberOf(id && `${id}@${j}`)) j++;
        items.push({ ...base(p), name: name(p.run, 'ST'), type, ...dims(s), length: cuts[k], ...(j - k > 1 ? { qty: j - k } : {}) });
        k = j;
      }
    } else if (p.kind === 'elbow') {
      const angle = Math.round(((p.angle ?? Math.PI / 2) * 180) / Math.PI);
      if (angle < 15) { special(p, `${sizeText(s)} turn of ${angle}°: too slight for an elbow (an offset or a joint)`); continue; }
      items.push(elbowItem(p, bendSize(p, s), angle, base(p), name(p.run, 'EL')));
      if (angle > 90) special(p, `${sizeText(s)} turn of ${angle}°: listed as a 90° elbow - check it`);
    } else if (p.kind === 'transition') {
      const a = p.sizeA, b = p.sizeB;
      const L = Math.max(6, Math.round((p.length || 12) * 8) / 8);
      // the far end's centre above the near end's (the run's air goes from a to b)
      const rise = r16((p.b?.[2] ?? 0) - (p.a?.[2] ?? 0));
      const same = a.shape === b.shape && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.d - b.d) < 0.01;
      if (same && Math.abs(rise) >= 1 / 16) {
        // an offset
        if (a.shape === 'rect') items.push({ ...base(p), name: name(p.run, 'OF'), type: 'transition_rect', width: a.w, depth: a.d, width2: b.w, depth2: b.d, length: L, offset_x: 0, offset_y: rise, _note: `offset ${rise > 0 ? 'up' : 'down'} ${Math.abs(rise)}"` });
        else {
          // two elbows at the offset's slope round their own centreline radius, the duct between them making up the
          // rest of the rise; a step smaller than two such elbows make: shallower elbows, back to back
          const Rc = a.shape === 'round' ? num('jductcam', 'goreElbowThroatIn') + a.w / 2 : a.w / 2 + num('jductcam', 'radiusElbowThroatIn');
          const deg0 = offDeg(p);
          const k0 = 2 * Rc * (1 - Math.cos((deg0 * Math.PI) / 180));
          const h = Math.abs(rise);
          const deg = h >= k0 ? Math.round(deg0 * 10) / 10 : Math.round((Math.acos(1 - h / (2 * Rc)) * 180 / Math.PI) * 10) / 10;
          const between = h >= k0 ? r16((h - k0) / Math.sin((deg0 * Math.PI) / 180)) : 0;
          const el = { kind: 'elbow', angle: (deg * Math.PI) / 180, R: Rc };
          items.push(elbowItem(el, a, deg, { ...base(p), qty: 2, _note: `offset ${rise > 0 ? 'up' : 'down'} ${h}": two ${deg}° elbows` }, name(p.run, 'OF')));
          special(p, `${sizeText(a)} offset ${rise > 0 ? 'up' : 'down'} ${h}" made of two ${deg}° elbows (listed as one item, qty 2)${between > 0 ? ` with ${between}" of duct between them along the slope` : ', back to back'}`);
        }
        continue;
      }
      if (a.shape === 'rect' && b.shape === 'rect') items.push({ ...base(p), name: name(p.run, 'TR'), type: 'transition_rect', width: a.w, depth: a.d, width2: b.w, depth2: b.d, length: L, offset_x: 0, offset_y: rise });
      else if (a.shape === 'round' && b.shape === 'round') items.push({ ...base(p), name: name(p.run, 'TR'), type: 'cone_reducer', fit_params: { dia: Math.max(a.w, b.w), dia2: Math.min(a.w, b.w) }, length: L });
      else if (a.shape === 'rect' && b.shape === 'round') items.push({ ...base(p), name: name(p.run, 'TR'), type: 'square_to_round', width: a.w, depth: a.d, fit_params: { dia: b.w }, length: L });
      else if (a.shape === 'round' && b.shape === 'rect') items.push({ ...base(p), name: name(p.run, 'TR'), type: 'square_to_round', width: b.w, depth: b.d, fit_params: { dia: a.w }, length: L });
      else if (a.shape === 'oval' && b.shape === 'oval') items.push({ ...base(p), name: name(p.run, 'TR'), type: 'oval_reducer', width: a.w, depth: a.d, width2: b.w, depth2: b.d, length: L });
      else if (a.shape === 'oval' || b.shape === 'oval') {
        const o = a.shape === 'oval' ? a : b, other = a.shape === 'oval' ? b : a;
        if (other.shape === 'round') items.push({ ...base(p), name: name(p.run, 'TR'), type: 'oval_to_round', width: o.w, depth: o.d, fit_params: { dia: other.w }, length: L });
        else items.push({ ...base(p), name: name(p.run, 'TR'), type: 'rect_to_oval', width: other.w, depth: other.d, width2: o.w, depth2: o.d, length: L });
      }
      if (Math.abs(rise) >= 1 / 16 && a.shape !== 'rect') special(p, `${sizeText(a)} → ${sizeText(b)} also goes ${rise > 0 ? 'up' : 'down'} ${Math.abs(rise)}": check the fitting's offset`);
    } else if (p.kind === 'cap') {
      if (isRound) items.push({ ...base(p), name: name(p.run, 'CAP'), type: 'round_cap', diameter: s.w });
      else if (isOval) items.push({ ...base(p), name: name(p.run, 'CAP'), type: 'oval_cap', width: s.w, depth: s.d });
      else items.push({ ...base(p), name: name(p.run, 'CAP'), type: 'end_cap', width: s.w, depth: s.d });
    } else if (p.kind === 'collar') {
      if (isRound) items.push({ ...base(p), name: name(p.run, p.spinIn ? 'SPIN' : 'COL'), type: 'round_collar', diameter: s.w, length: num('jductcam', 'collarLengthIn') });
      else items.push({ ...base(p), name: name(p.run, 'TAP'), type: 'rect_tap', width: s.w, depth: s.d, length: num('jductcam', 'tapLengthIn'), fit_params: { tap_width: s.w, tap_depth: s.d, insertion_depth: num('jductcam', 'tapInsertionIn') } });
    }
  }
  // (0.65.0) the shop drawing's numbers on the fittings: a piece sent as several items lettered (12A, 12B - a round
  // offset's two elbows); its drawing the sheet's
  if (ids) {
    const byPiece = new Map();
    for (const it of items) {
      const p = it._src;
      if (!p || it._numbered) continue;
      const no = numberOf(ids.get(p));
      if (!no) continue;
      if (!byPiece.has(p)) byPiece.set(p, []);
      byPiece.get(p).push([it, no]);
    }
    for (const list of byPiece.values()) {
      list.forEach(([it, no], i) => {
        const tag = list.length > 1 ? `${no.n}${String.fromCharCode(65 + (i % 26))}` : String(no.n);
        const word = String(it.name || '').split(' ').pop().replace(/-\d+$/, '') || 'FT';
        it.piece = tag;
        if (no.dwg) it.drawing = no.dwg;
        it.name = `${no.dwg ? `${no.dwg}-` : ''}${tag} ${word}`;
      });
    }
  }
  // (a tee's branch connector, picked in TAKEOFF: its fit_params' branch_end)
  // (and a transition's pieces only on AlmostCAM's rectangular transition: the rest are made their own way)
  for (const it of items) {
    if (it._fp) { it.fit_params = { ...(it.fit_params || {}), ...it._fp }; delete it._fp; }
    if (it.piece_construction && it.type !== 'transition_rect') delete it.piece_construction;
  }
  if (items.some((it) => it.type === 'transition_rect' && it.offset_y)) specials.push({ _special: 'Offsets and top-flush transitions carry offset_y: how far the far end\'s centre is above the near end\'s (inches, minus is down). Check the first one in the preview before cutting.' });
  // flex is bought, not cut: listed for the record only
  for (const pt of model.parts) if (pt.kind === 'flex') specials.push({ _special: `FLEX ${pt.dia}" dia, ${Math.round(pt.length)}" long to ${pt.tag} (purchased, not cut)`, piece: pt.run, type: 'flex', ...camScope(job, ownerOf(pt), pt.sys) });
  // the boxes and air devices are bought too: listed with their own scope tags (drawing, floor, change order...), so a
  // tag put on a diffuser or a box in TAKEOFF reaches AlmostCAM
  const BOUGHT_PARTS = { vav: 'VAV BOX', diffuser: 'DIFFUSER', grille: 'GRILLE' };
  const listed = new Set();
  // (round 7) an air device on its duct's collar: the collar is cut with the duct (the list had it, AlmostCAM did not)
  for (const pt of model.parts) {
    if (!(pt.kind === 'grille' || pt.kind === 'diffuser') || !pt.collar || !pt.neck) continue;
    const col = job.collars.find((c) => c.grille === pt.tag);
    if (!col) continue;
    // (the device's own piece, with its tags: set with it on the duct)
    const q = { key: pt.key, run: col.run, sys: pt.sys, kind: 'collar', size: pt.neck };
    // (0.65.0: numbered on the shop drawing as the device's collar - shoppieces.js DEVICE_COLLAR)
    const no = numberOf(`${pt.key}|devcol`);
    const own = no ? { piece: String(no.n), ...(no.dwg ? { drawing: no.dwg } : {}), location: `${where} ${pt.tag}`.trim() } : { piece: pt.tag, location: `${where} ${pt.tag}`.trim() };
    const nm = (w) => (no ? `${no.dwg ? `${no.dwg}-` : ''}${no.n} ${w}` : `${col.run} ${pt.tag} ${w}`);
    const nk = pt.neck;
    if (nk.shape === 'round') items.push({ ...base(q), ...own, name: nm('COL'), type: 'round_collar', diameter: nk.w, length: num('jductcam', 'collarLengthIn') });
    else items.push({ ...base(q), ...own, name: nm('TAP'), type: 'rect_tap', width: nk.w, depth: nk.d, length: num('jductcam', 'tapLengthIn'), fit_params: { tap_width: nk.w, tap_depth: nk.d, insertion_depth: num('jductcam', 'tapInsertionIn') } });
  }
  for (const it of items) { delete it._src; delete it._numbered; }
  for (const pt of model.parts) {
    const word = BOUGHT_PARTS[pt.kind];
    if (!word || listed.has(pt.key)) continue;
    listed.add(pt.key);
    const it = ownerOf(pt);
    specials.push({ _special: `${word} ${pt.tag} (purchased, not cut)`, piece: pt.tag, type: pt.kind, location: `${where} ${pt.tag}`.trim(), ...camScope(job, it, pt.sys || it?.sys || '') });
  }
  return {
    job: String(jobNo || job.number || where || 'TAKEOFF').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 64),
    proj: proj || job.name || '', items, specials,
    _comment: `From ${from}. Sizes inside clear, inches. Gauges, seams and connectors: AlmostCAM's standards where the takeoff sets none. Check every piece before cutting.`,
  };
}

/** An elbow item (round: gores; flat oval; mitered: square throat; else radius) at `angle` degrees. */
/**
 * (round 8) An elbow's size as AlmostCAM reads it: its width the side that turns (throat to heel), its depth cheek to
 * cheek. A level duct turning in plan turns its width; one turning up or down - a riser's or a drop's turn, a riser on a
 * corner - turns its depth: the two change places (a 24x12 turning up is a 12-wide elbow, 24 between its cheeks).
 */
export function bendSize(p, s) {
  if (!s || s.shape === 'round') return s;
  const vertical = p.radialIsWidth === false || (p.mitered && (Math.abs(p.dirA?.[2] || 0) > 0.9 || Math.abs(p.dirB?.[2] || 0) > 0.9));
  return vertical ? { ...s, w: s.d, d: s.w } : s;
}

function elbowItem(p, s, angle, base, nm) {
  const isRound = s.shape === 'round', isOval = s.shape === 'oval';
  if (isRound) return { ...base, name: nm, type: 'gore_elbow', diameter: s.w, fit_params: { angle: Math.min(angle, 90), throat: num('jductcam', 'goreElbowThroatIn'), pieces: num('jductcam', 'goreCount'), gores: num('jductcam', 'goreCount') } };
  // the model's own centreline radius when it has one (a radius elbow: R; its throat is R less half the width)
  if (isOval) return { ...base, name: nm, type: 'oval_elbow', width: s.w, depth: s.d, fit_params: { angle: Math.min(angle, 90), radius: Math.max(p.R || 0, s.w / 2 + num('jductcam', 'radiusElbowThroatIn')) } };
  if (p.mitered && angle <= 90) {
    const t = num('jductcam', 'squareElbowThroatIn');
    return { ...base, name: nm, type: 'elbow_sq_throat_heel', width: s.w, depth: s.d, fit_params: { angle_deg: angle, throat_vertical: t, throat_horizontal: t, upper_width: s.w } };
  }
  return { ...base, name: nm, type: 'radius_elbow', width: s.w, depth: s.d, fit_params: { angle: Math.min(angle, 90), throat: p.R > s.w / 2 + 1 ? Math.round((p.R - s.w / 2) * 8) / 8 : num('jductcam', 'radiusElbowThroatIn') } };
}
