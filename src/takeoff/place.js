// TAKEOFF's placing tools (renderer UI): Duct (draw new duct: from a duct, an end or anywhere, turning in
// 15° steps, its last click connecting it to a duct, an end, a box, a unit or an air device), Flex (an air device, then the
// duct it comes off) and ADD FITTING (0.30: every AlmostCAM fitting the takeoff can place, as tiles in three groups -
// on a duct's free end: an elbow, a reducing elbow, a cap / open end / riser / drop, a split (pants, Y, three-way), a
// boot, a plenum or grille box, a hood, a screen or wall plate; off a straight: a tap / spin-in, a tee, a Y, a cross;
// in a straight: a transition, an offset, dampers, an access door, a splitter, a coupling or flex connector, a multi
// tap, a perforated tray). Its Type row picks which AlmostCAM fitting, for the duct under the pointer. Each placement
// is one undo step; the tool stays for the next one, OK ends it and Cancel takes back what it placed.
import { toast, h, iconEl } from '../ui/dom.js';
import { CommandDialog } from '../ui/dialog.js';
import { parseSize, sizeText, SYSTEMS, unitSystem } from './job.js';
import {
  addElbow, addTee, addTransition, addOffset, setEnd, addAccessory, addRisingBranch, drawDuct, flexTo, branchSize, resize, setFittingType, setEndFitting, addTeeJunction, addCross, addSplit,
  adaptEnd, adaptAround, addUnit, addDevice, deviceOnDuct, UNIT_KINDS, unitKind, nextUnitTag, nextDeviceTag,
} from './edit.js';
import { closestOnRun } from './geometry.js';
import { snapDuct, cornerOf, SNAP_COLOR } from '../sheet/snap.js';
import { fillEnds } from './fill.js';
import { accessoryLength, choiceLabel } from './jductcam.js';
import { VOLUME_DAMPERS } from './accessories.js';
import { FAB_FIELDS, FLANGED, fabChoices, setFab } from './fab.js';
import { DUCT_STANDARDS, slipDriveText } from '../duct/catalog.js';
import {
  shapeKey, known, transitionKey, fittingSpec, ELBOW_TYPES, REDUCING_ELBOW_TYPES, CAP_TYPES, TEE_TYPES, TRANSITION_TYPES, OFFSET_TYPES,
} from '../duct/jdfittings.js';

/**
 * Every transition a duct of this shape can take, its own shape's first (0.30.1: there was no option for a
 * square to round - the list only had the typed size's shape): [{ type, to: the shape after it }].
 */
const SHAPES = ['rect', 'round', 'oval'];
export function transitionsFrom(s) {
  const a = shapeKey(s), out = [];
  for (const b of [a, ...SHAPES.filter((x) => x !== a)]) {
    for (const type of TRANSITION_TYPES[transitionKey({ shape: a }, { shape: b })] || []) if (!out.some((o) => o.type === type)) out.push({ type, to: b });
  }
  return out;
}
const even = (v) => Math.max(4, Math.round(v / 2) * 2);
/** The size after a transition into `shape` when none was typed: 2" narrower in its own shape, else about as big. */
function sizeAfter(s, shape) {
  if (shape === shapeKey(s)) return narrower(s);
  const area = s.shape === 'round' ? (Math.PI * s.w * s.w) / 4 : s.shape === 'oval' ? (s.w - s.d) * s.d + (Math.PI * s.d * s.d) / 4 : s.w * s.d;
  if (shape === 'round') { const d = even(Math.sqrt((4 * area) / Math.PI)); return { shape: 'round', w: d, d }; }
  if (shape === 'rect') return s.shape === 'oval' ? { shape: 'rect', w: s.w, d: s.d } : { shape: 'rect', w: even(Math.sqrt(area)), d: even(Math.sqrt(area)) };
  // a flat oval: as deep as the duct's depth (a round's 0.6), as wide as its area wants
  const d = s.shape === 'round' ? even(s.w * 0.6) : s.d;
  return { shape: 'oval', w: Math.max(d + 2, even((area - (Math.PI * d * d) / 4) / d + d)), d };
}
/**
 * A tee's branch when no size was typed (round 7: a Rect Tee placed a round branch AlmostCAM then made square): a
 * rectangular tee's rectangular, half the main's width and as deep (AlmostCAM's full-depth branch); else a round half
 * the main.
 */
export function branchFor(type, main) {
  if (fittingSpec(type)?.shape === 'rect' && main.shape === 'rect') return { shape: 'rect', w: Math.max(4, Math.round(main.w / 2)), d: main.d };
  return branchSize(main);
}
/** A size 2" narrower (a round 2" less): what a transition or a reducing elbow goes to when nothing was typed. */
const narrower = (s) => (s.shape === 'round' ? { shape: 'round', w: Math.max(4, s.w - 2), d: Math.max(4, s.w - 2) } : { ...s, w: Math.max(4, s.w - 2) });

const ANG_STEP = 15;

/**
 * (round 7) A duct's points [plan, inches] with the last point but one slid along the leg before it, so the last leg -
 * onto what the duct ends on - runs at its angle step: the tool's whole inches put a corner half an inch past the open
 * end it was then drawn onto, and that leg slanted. A few inches at most (more was meant); unchanged when nothing slides.
 */
export function squareLastLeg(list, stepDeg = ANG_STEP, most = 3) {
  const n = list.length;
  if (n < 3) return list;
  const P = list[n - 3], A = list[n - 2], E = list[n - 1];
  const u = [A[0] - P[0], A[1] - P[1]], lu = Math.hypot(u[0], u[1]), v = [E[0] - A[0], E[1] - A[1]];
  if (lu < 1 || Math.hypot(v[0], v[1]) < 1) return list;
  const step = (stepDeg * Math.PI) / 180, ref = Math.atan2(u[1], u[0]), ang = Math.atan2(v[1], v[0]);
  const want = ref + Math.round((ang - ref) / step) * step;
  if (Math.abs(want - ang) < 1e-4) return list;
  const uh = [u[0] / lu, u[1] / lu], wh = [Math.cos(want), Math.sin(want)];
  const den = uh[0] * wh[1] - uh[1] * wh[0];
  if (Math.abs(den) < 0.2) return list;
  const s = (v[0] * wh[1] - v[1] * wh[0]) / den;
  if (Math.abs(s) > most) return list;
  return [...list.slice(0, n - 2), [A[0] + uh[0] * s, A[1] + uh[1] * s], E];
}
const END_PX = 40;   // an end within this many pixels of the pointer is the one a fitting goes on

/**
 * ADD FITTING's tiles (0.30: every AlmostCAM fitting the takeoff can place), in three groups: what goes on a duct's
 * free end, what branches off a straight, what goes in a straight. types(size, ctx): the AlmostCAM fittings the tile
 * places on a duct of that size (the first is what is sent unless another is picked in Type); rows: the dialog rows
 * it uses.
 */
/** A tap's main, by the shape it goes on (0.30.1: every tap is offered on every duct; another shape is changed for it). */
const TAP_BY_MAIN = {
  rect: ['rect_tap', 'round_collar', 'shoe_tap', 'oval_tap_rect'],
  round: ['round_collar', 'tangential_saddle', 'helix_outlet', 'shoe_tap', 'oval_branch_on_round'],
  oval: ['oval_tap', 'round_collar', 'oval_shoe', 'shoe_tap'],
};
/** The branch a tap makes: a rectangular tap a rectangular branch, an oval branch an oval one, the rest round. */
const TAP_BRANCH = { rect_tap: 'rect', oval_tap_rect: 'oval', oval_branch_on_round: 'oval' };
const all3 = (m) => () => m;
/**
 * The tiles. shapes(ctx): the AlmostCAM fittings the tile places, by the duct shape each is made for (`any`: on any
 * duct) - EVERY shape is offered on every duct (0.30.1: all fittings and duct types): one made for another
 * shape is placed with the duct changed for it (a transition before it at an end; before and back after it in a
 * straight). rows: the dialog rows it uses.
 */
export const ADD_TILES = [
  { value: 'elbow', group: 'end', label: 'Elbow', icon: 'duct-elbow-radius', rows: ['turn'], shapes: all3(Object.fromEntries(Object.entries(ELBOW_TYPES).map(([k, l]) => [k, l.map((e) => e.type)]))) },
  { value: 'relbow', group: 'end', label: 'Reducing elbow', icon: 'duct-elbow-reducing', rows: ['turn', 'tsize'], shapes: all3(REDUCING_ELBOW_TYPES) },
  { value: 'end', group: 'end', label: 'Cap / End', icon: 'duct-cap', rows: ['etype'], shapes: (c) => (c.end === 'cap' ? CAP_TYPES : {}) },
  { value: 'split', group: 'end', label: 'Split (pants / Y)', icon: 'duct-pants', rows: ['legs', 'angle', 'bsize'], shapes: (c) => TEE_TYPES[c.legs === '3' ? 'split3' : 'split'] },
  { value: 'boot', group: 'end', label: 'Boot', icon: 'duct-boot', rows: [], shapes: all3({ rect: ['boot_rect'] }) },
  { value: 'box', group: 'end', label: 'Plenum / grille box', icon: 'duct-plenum', rows: [], shapes: all3({ rect: ['plenum_box', 'grille_box', 'filter_box', 'slotted_plenum', 'skip_box'], round: ['plenum_box', 'grille_box', 'filter_box', 'slotted_plenum'] }) },
  { value: 'hood', group: 'end', label: 'Hood / cowl', icon: 'duct-hood', rows: [], shapes: all3({ rect: ['pyramid_hood', 'canopy_hood', 'twin_roof_hood', 'cowl_rect', 'weather_skirt'] }) },
  { value: 'plate', group: 'end', label: 'Screen / wall plate', icon: 'duct-plate', rows: [], shapes: all3({ rect: ['screen_frame', 'branch_plate'], round: ['box_on_round', 'tap_plate'] }) },
  { value: 'curb', group: 'end', label: 'Curb / adapter', icon: 'duct-cap', rows: [], shapes: all3({ rect: ['curb', 'curb_adapter'] }) },
  { value: 'tap', group: 'branch', label: 'Tap / spin-in', icon: 'duct-tap', rows: ['bsize', 'face', 'tapangle'], shapes: all3(TAP_BY_MAIN) },
  { value: 'tee', group: 'branch', label: 'Tee', icon: 'duct-tee', rows: ['bsize'], shapes: all3(TEE_TYPES.tee) },
  { value: 'y', group: 'branch', label: 'Y / lateral', icon: 'duct-wye', rows: ['bsize'], shapes: all3(TEE_TYPES.y) },
  { value: 'cross', group: 'branch', label: 'Cross', icon: 'duct-cross', rows: ['bsize'], shapes: all3(TEE_TYPES.cross) },
  // (round 7) a riser off the duct's top, the duct carrying on: a rooftop unit's supply off a main, a return off a header
  { value: 'up', group: 'branch', label: 'Tee up (riser)', icon: 'duct-tee', rows: ['rsize', 'upto'], shapes: all3({ rect: ['trunking_rising_branch'] }) },
  // (round 7) a drop off the duct's bottom to the unit under it, the duct carrying on: an air handler on the floor, its two
  // outlets up into the duct over it
  { value: 'down', group: 'branch', label: 'Tee down (drop)', icon: 'duct-tee', rows: ['rsize', 'upto'], shapes: all3({ rect: ['trunking_rising_branch'] }) },
  { value: 'duct', group: 'inline', label: 'Duct', icon: 'duct-straight', rows: ['tsize'], shapes: all3({ rect: ['straight_rect'], round: ['straight_round'], oval: ['oval_straight'] }) },
  { value: 'transition', group: 'inline', label: 'Transition', icon: 'duct-transition', rows: ['tsize'], shapes: null },
  { value: 'offset', group: 'inline', label: 'Offset', icon: 'duct-offset', rows: ['rise'], shapes: all3(OFFSET_TYPES) },
  { value: 'double', group: 'inline', label: 'Offset & return', icon: 'duct-offset', rows: [], shapes: all3({ rect: ['double_offset'] }) },
  { value: 'damper', group: 'inline', label: 'Damper', icon: 'duct-damper', rows: [], shapes: all3({ rect: ['damper_sleeve_rect', 'damper_box_rect'], round: ['round_damper'], oval: ['oval_damper'] }) },
  { value: 'fire', group: 'inline', label: 'Fire / smoke / backdraft', icon: 'duct-fire', rows: [], shapes: all3({ any: ['fire_damper', 'smoke_damper', 'fire_smoke_damper', 'backdraft_damper', 'motorized_damper'] }) },
  { value: 'attenuator', group: 'inline', label: 'Sound attenuator', icon: 'duct-splitter', rows: [], shapes: all3({ any: ['sound_attenuator'] }) },
  { value: 'coil', group: 'inline', label: 'Duct coil / heater', icon: 'duct-coil', rows: [], shapes: all3({ any: ['duct_coil', 'duct_heater'] }) },
  { value: 'door', group: 'inline', label: 'Access door', icon: 'duct-door', rows: [], shapes: all3({ rect: ['straight_access_door'], round: ['saddle_access_panel'], any: ['access_door'] }) },
  { value: 'splitter', group: 'inline', label: 'Splitter', icon: 'duct-splitter', rows: [], shapes: all3({ rect: ['straight_splitter'] }) },
  { value: 'coupling', group: 'inline', label: 'Coupling / flex', icon: 'duct-coupling', rows: [], shapes: all3({ rect: ['flex_section'], round: ['round_coupling'] }) },
  { value: 'multitap', group: 'inline', label: 'Multi tap', icon: 'duct-multitap', rows: [], shapes: all3({ rect: ['rect_multi_tap', 'trunking_rising_branch'], round: ['round_multi_tap', 'reducer_tap'] }) },
  { value: 'tray', group: 'inline', label: 'Perforated tray', icon: 'duct-tray', rows: [], shapes: all3({ rect: ['tray_holes'] }) },
];
const SHAPE_WORD = { rect: 'Rectangular', round: 'Round', oval: 'Flat oval', any: 'Any duct' };
/**
 * What the Type list offers for a tile on a duct of this size: [{ type, need (the shape it is made for; null: any), via?,
 * to? (a transition: from via to to) }], the duct's own shape first.
 */
export function addOptions(tile, size, ctx) {
  const a = shapeKey(size), out = [];
  const add = (type, need, extra = {}) => { if (!out.some((o) => o.type === type) && known([type]).length) out.push({ type, need, ...extra }); };
  if (tile.value === 'transition') {
    // from this duct's shape first (to each shape), then the rest by way of a change of shape to theirs
    if (ctx.typed && ctx.to) for (const t of TRANSITION_TYPES[transitionKey(size, ctx.to)] || []) add(t, a, { via: a, to: shapeKey(ctx.to) });
    for (const x of transitionsFrom(size)) add(x.type, a, { via: a, to: x.to });
    for (const [key, list] of Object.entries(TRANSITION_TYPES)) {
      const [p, q] = key.split('>');
      for (const t of list) add(t, p, { via: p, to: q });
    }
    return out;
  }
  const m = tile.shapes(ctx) || {};
  // (the duct's own shape first - the first is what a click places when nothing else is picked - then any duct's, then the rest)
  for (const t of m[a] || []) add(t, a);
  for (const t of m.any || []) add(t, null);
  for (const sh of SHAPES.filter((x) => x !== a)) for (const t of m[sh] || []) add(t, sh);
  return out;
}
/** 0.26's Fitting values (the ribbon and the right-click list open it on one): the tile each is now. */
const OLD_KIND = { branch: 'tap', accessory: 'damper' };
const GROUPS = [['end', 'ON AN END'], ['branch', 'OFF A STRAIGHT'], ['inline', 'IN A STRAIGHT']];
const TIPS = {
  elbow: 'Hover an open or capped end: the elbow turns to the side the pointer is on (Up: a riser, Down: a drop). A click places it with a short straight to draw on from.',
  relbow: 'Hover an open or capped end: the elbow turns to the side the pointer is on and the duct after it takes Size after.',
  end: 'Click near a duct\'s end: it becomes a cap, an open end, a riser up or a drop down (what it was connected to lets go).',
  split: 'Click near an open or capped end: it splits into legs turned away from each other (three: one carries straight on), each with an open end to draw on from. Size: blank is half the duct.',
  boot: 'Click near an open or capped end: the duct ends in a boot.',
  box: 'Click near an open or capped end: the duct ends in the box.',
  hood: 'Click near an open or capped end: the duct ends in the hood.',
  plate: 'Click near an open or capped end: the duct ends in a screen or at a wall plate.',
  curb: 'Click near an open or capped end: the duct ends on a roof curb or a curb adapter.',
  duct: 'Click on a straight: it becomes the Type\'s duct (rectangular, round or flat oval) at Size after, on to the next change of size; transitions go in where it meets the rest.',
  double: 'Click on a straight: an offset and return (a double offset) goes in there.',
  tap: 'Click on a straight: the branch goes on the side the pointer is on, with an open end to draw on from (drag its connector, or click it). Size: blank is a round half the main.',
  tee: 'Click on a straight: the main is cut for a tee and the branch goes on the side the pointer is on, with an open end to draw on from.',
  y: 'Click on a straight: the branch leaves at 45° leaning with the air, on the side the pointer is on.',
  cross: 'Click on a straight: a branch on each side at the same point, each with an open end to draw on from.',
  up: 'Click on a straight: a riser rises off its top to the roof there and the duct carries on through. Riser size: across the duct x along it; Goes up to: the unit (it stands on the roof over the riser).',
  down: 'Click on a straight: a drop goes down off its bottom there to the unit under it and the duct carries on through. Drop size: across the duct x along it; Goes down to: the unit (it stands on the floor under the drop).',
  transition: 'Click on a straight where it changes size: the duct after it takes the size, on to the next change of size.',
  offset: 'Click on a straight: the duct after it goes up (or down: a minus) by this much; its heights are kept as set.',
  inline: 'Click on a straight where it goes. A Type made for another duct shape goes in with the duct changed for it.',
};
// (round 7: 'tapex' - a new branch tapping the side of an existing main, the drawing's point of connection: its tap
// collar made, on the existing duct)
export const END_WORDS = { cap: 'Cap', open: 'Open end', ended: 'Open on purpose', existing: 'To existing duct', tapex: 'Taps existing duct', sheet: 'To another sheet', louver: 'At a louver', riser: 'Riser (up)', alone: 'Riser alone (open below)', drop: 'Drop (down)' };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const unit = (a) => { const l = Math.hypot(a[0], a[1]); return l > 1e-9 ? [a[0] / l, a[1] / l] : [1, 0]; };

/**
 * DESIGN's DUCT dialog's two groups in a TAKEOFF placing dialog (round 7): Connectors & Seam (Side A, Side B, Branch,
 * the flange depths, Seam, Drive On, Construction, Pieces, Turning Vanes, and DESIGN's slip / drive line) and Material
 * & Gauge, each choice first "Shop standard" (nothing set: AlmostCAM's shop standards, as before).
 * -> { values() (the choices made), fit({ elbow, rect, tee, straight, transition }) (the rows that apply), size(s) }
 */
export function fabGroups(dlg, { collapsed = false } = {}) {
  const STD_WORD = 'Shop standard';
  const sel = {};
  const field = (key) => FAB_FIELDS.find((f) => f.key === key);
  const listOf = (f, material) => [{ value: '', label: STD_WORD }, ...fabChoices(f, { material }).map((c) => ({ value: c.key, label: c.label }))];
  const flange = `${DUCT_STANDARDS.defaults.flangeDepth ?? 1} in`;
  dlg.group('Connectors & Seam', { collapsed });
  for (const f of FAB_FIELDS) {
    if (f.key === 'material' || f.key === 'gauge') continue;
    sel[f.key] = f.count ? dlg.value(f.key, f.label, { kind: 'count', expr: '0', hint: false })
      : f.length ? dlg.value(f.key, f.label, { kind: 'length', expr: flange })
        : dlg.dropdown(f.key, f.label, listOf(f), '');
  }
  // (as DESIGN's: which sides take the drives and which the slips, once a side is Slip & Drive)
  const sdInfo = dlg.info('');
  dlg.endGroup();
  dlg.group('Material & Gauge', { collapsed: true });
  sel.material = dlg.dropdown('material', 'Material', listOf(field('material')), '');
  sel.gauge = dlg.dropdown('gauge', 'Gauge', listOf(field('gauge')), '');
  dlg.endGroup();
  // what the piece placed takes (fit): the rows that apply to it; a flange's depth only while its side is flanged
  const fits = { vanes: true, driveOn: true, endC: true, construction: true, pieces: true };
  let size = null;
  const sync = () => {
    for (const f of FAB_FIELDS) {
      if (f.key in fits) dlg.show(f.key, fits[f.key]);
      if (f.of) dlg.show(f.key, FLANGED.has(sel[f.of].value));
    }
    const ends = { endA: sel.endA.value, endB: sel.endB.value, endC: fits.endC ? sel.endC.value : '' };
    const sd = size && shapeKey(size) === 'rect' && fits.driveOn ? slipDriveText('straight', { W: size.w, D: size.d }, { ...ends, driveOn: sel.driveOn.value || 'auto' }) : null;
    sdInfo.textContent = sd?.text || '';
    sdInfo.style.display = sd?.text ? '' : 'none';
  };
  dlg.onChange((id) => {
    // the gauges are the material's (a gauge it does not have goes back to the standard)
    if (id === 'material') {
      const g = sel.gauge, keep = g.value;
      const list = listOf(field('gauge'), sel.material.value || null);
      g.el.replaceChildren(...list.map((o) => h('option', { value: o.value }, o.label)));
      g.options = list;
      g.value = list.some((o) => o.value === keep) ? keep : '';
    }
    if (['endA', 'endB', 'endC', 'driveOn'].includes(id)) sync();
  });
  sync();
  return {
    values() {
      const out = {};
      for (const f of FAB_FIELDS) {
        if (fits[f.key] === false || (f.of && !FLANGED.has(sel[f.of].value))) continue;
        const i = sel[f.key];
        if (f.count) { if (i.ok && Math.round(i.value) > 0) out[f.key] = Math.round(i.value); }
        else if (f.length) { if (i.ok && i.value > 0) out[f.key] = i.value; }
        else if (i.value) out[f.key] = i.value;
      }
      return out;
    },
    /** The rows a piece takes: an elbow's vanes, a tee's branch, straight duct's construction, a transition's pieces. */
    fit({ elbow = true, rect = true, tee = false, straight = false, transition = false } = {}) {
      Object.assign(fits, { vanes: elbow && rect, driveOn: rect, endC: tee, construction: straight && rect, pieces: transition && rect });
      sync();
    },
    /** The duct the pointer is on (the slip / drive line names its sides). */
    size(s) { if (s && (s.w !== size?.w || s.d !== size?.d || s.shape !== size?.shape)) { size = s; sync(); } },
  };
}

/** The choices made in a dialog put on what was placed (ref: the piece, or a line). -> the edit's result */
function withFab(fn, fabRef, values) {
  return (j) => {
    const res = fn(j);
    if (!res || res.ok === false) return res;
    const ref = fabRef ? fabRef(res) : null;
    const v = values();
    if (ref) for (const [k, x] of Object.entries(v)) { const r2 = setFab(j, [ref], k, x); if (!r2.ok) return r2; }
    return res;
  };
}

/** The box a placing dialog's Connect To shows: what the pointer is on, as the DUCT dialog's pick box shows it. */
function connectBox(dlg) {
  const text = h('span', { class: 'si-text' });
  const el = h('div', { class: 'selinp', title: 'Hover an end or a straight of the takeoff; a click places it there' }, iconEl('select', 'si-arrow'), text);
  dlg.custom(el, 'Connect To');
  return (what, why) => { text.textContent = what || why || ''; el.classList.toggle('filled', !!what); };
}

/**
 * A length typed while duct is drawn (0.70.0, update B1; a typed distance): the keys of a length
 * (10' 6", 42, 3'-4") gather, Enter puts the next point that far along the way the pointer points (or the way the duct
 * goes); "<" and an angle (10'<45) give the way too: degrees from the plan's right, counter-clockwise. key(e) -> true
 * when it took the key; say() puts what is typed in the hint again.
 */
export function typedLength(mod, { last, toward, back = null, push }) {
  let text = '';
  const say = () => { if (text) mod.app.updateHint(`Length: ${text}  — Enter puts the next point that far ${text.includes('<') ? 'at that angle' : 'the way the pointer points'} (10' 6", 42", 10'<45) · Backspace takes a key back · Esc stops`); };
  return {
    get text() { return text; },
    say,
    key(e) {
      const k = e.key;
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      if (/^[0-9.'"/<-]$/.test(k) || (k === ' ' && text)) { text += k; say(); return true; }
      if (!text) return false;
      if (k === 'Backspace') { text = text.slice(0, -1); if (text) say(); else mod.app.updateHint(''); return true; }
      if (k !== 'Enter') return false;
      const [lt, at] = text.split('<');
      let L;
      try { L = mod.len(lt.trim()); } catch (err) { toast(err.message, 'error', 3000); return true; }
      if (!(L >= 1)) { toast('Type a length of an inch or more', 'error', 2500); return true; }
      let ang;
      if (at !== undefined && at.trim()) {
        const d = Number(at.trim().replace(/°$/, ''));
        if (!Number.isFinite(d)) { toast(`"${at.trim()}" is not an angle: degrees from the right, counter-clockwise (0, 45, 90, 180)`, 'error', 3500); return true; }
        ang = (d * Math.PI) / 180;
      } else {
        const v = toward();
        if (!v || Math.hypot(v[0], v[1]) < 1e-9) { toast('Point the way the duct goes, then type its length', 'info', 2500); return true; }
        ang = Math.atan2(v[1], v[0]);
      }
      const a = last();
      const q = [a[0] + Math.cos(ang) * L, a[1] + Math.sin(ang) * L];
      if (back?.(q)) { toast('That runs back along the duct just drawn: point another way', 'info', 2500); return true; }
      text = '';
      push(q);
      return true;
    },
  };
}

export const placeMethods = {
  /** The run end nearest the pointer on screen (within END_PX): { run, which, at, dir, size, kind, free }. */
  endNear(x, y, { freeOnly = false } = {}) {
    const ends = this.connectorList().filter((c) => c.kind === 'end' && (!freeOnly || c.free));
    return this.connectorAt(x, y, ends, { px: END_PX });
  },
  /** A straight under the pointer: { ref, point, run, seg } or null. */
  straightAt(x, y, opts = {}) {
    const hit = this.hitAt(x, y, opts);
    if (!hit?.key.startsWith('run:') || !['straight', 'joint'].includes(hit.ref.kind)) return null;
    const run = this.job.runs.find((r) => r.id === hit.ref.run);
    return run ? { ref: { run: run.id, kind: hit.ref.kind, seg: hit.ref.seg }, point: [hit.point[0], hit.point[1]], at: hit.point, run } : null;
  },
  /** Which face of a straight a 3D click is on: 'top' / 'bottom' when it is on that face (the duct's solved height), else null (its side). */
  faceClicked(run, seg, z) {
    const s = run.segs?.[seg];
    if (!s || !Number.isFinite(z) || !Number.isFinite(s.z)) return null;
    const h = s.size.d / 2;
    return z >= s.z + h - 1 ? 'top' : z <= s.z - h + 1 ? 'bottom' : null;
  },
  /** Which side of a straight's run a plan point is: +1 left, -1 right. */
  sideOf(run, seg, p) {
    const a = run.pts[seg], b = run.pts[seg + 1];
    const u = unit(sub(b, a));
    return (u[0] * (p[1] - a[1]) - u[1] * (p[0] - a[0])) >= 0 ? 1 : -1;
  },

  // ================================================================== ADD FITTING
  /**
   * preset (round 7, TAKEOFF's DUCT tab): one fitting's tool, as DESIGN's DUCT tab has them - { tile, type, name,
   * title, icon, shape, params? (its own values: the Square Throat Elbow's throat), rows? (other than its tile's), end?
   * (the End Cap's 'cap'), rise? (the Transition / Offset's Up / Down to start with: one typed places an offset), tip? }
   * - its own title, no gallery and no Type row (the tool is the type), the rows in the DUCT dialog's words, what it
   * places called by its name.
   */
  startAddFitting(kind = 'elbow', preset = null) {
    const ws = this.ws, app = this.app;
    if (!ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    this.endTool();
    const tool = { kind: 'add-fitting', placed: 0 };
    const dlg = new CommandDialog(app, {
      title: preset?.title || 'ADD FITTING', icon: preset?.icon || 'duct-tee',
      onOK: () => { tool.ok = true; },
      onCancel: () => { tool.cancel = true; },
    });
    let cur = ADD_TILES.find((t) => t.value === (preset?.tile || OLD_KIND[kind] || kind)) || ADD_TILES[0];
    // (a tool's rows read as the DUCT dialog's: its words in title case)
    const rowWord = (sentence, title) => (preset ? title : sentence);
    // where it goes, as the DUCT dialog's Connect To shows it
    const showConn = connectBox(dlg);
    // what the picked tile asks (Appearance's Apply To: the rows above the swatches), then the tiles
    const fTurn = dlg.seg('turn', 'Turn', [{ value: '90', label: '90°' }, { value: '45', label: '45°' }, { value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }], '90');
    // (a list as PROPERTIES' End row: six ends did not fit side by side - Riser and Drop were cut off, round 7)
    const fEnd = dlg.dropdown('etype', 'End', Object.entries(END_WORDS).map(([v, l]) => ({ value: v, label: l })), 'cap');
    const fLegs = dlg.seg('legs', 'Legs', [{ value: '2', label: '2' }, { value: '3', label: '3' }], '2');
    const fAngle = dlg.seg('angle', 'Angle', [{ value: '45', label: '45°' }, { value: '90', label: '90°' }], '45');
    // (round 136: a tap leaves the side of its duct, or its top or bottom; Click: the face the click is on in 3D)
    const fFace = dlg.seg('face', 'Leaves', [{ value: 'side', label: 'Side' }, { value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }, { value: 'click', label: 'By click' }], 'side');
    const fTapAngle = dlg.text('tapangle', rowWord('Angle round', 'Angle Round'), '', { placeholder: 'round duct only: 0 top, 90 left, 180 bottom, 270 right (blank: Leaves)' });
    const fBSize = dlg.text('bsize', rowWord('Branch size', 'Branch Size'), '', { placeholder: 'a round half the main' });
    const fTSize = dlg.text('tsize', rowWord('Size after', 'Size After'), '', { placeholder: 'by the Type: 2" narrower, a round as big' });
    const fRise = dlg.value('rise', rowWord('Up / down', 'Up / Down'), { kind: 'length', expr: preset?.rise || '6 in' });
    const fRSize = dlg.text('rsize', rowWord('Riser size', 'Riser Size'), '', { placeholder: 'across x along: 12x24, or 6Ø' });
    const fUpTo = dlg.text('upto', rowWord('Goes up to', 'Goes Up To'), '', { placeholder: 'the unit: RTU-1 (blank: none)' });
    const fType = dlg.dropdown('ftype', 'Type', [], '');
    const tip = dlg.info('');
    // the tiles, in their three groups (Appearance's swatches: a picture and its name, the picked one lit) - a tool's
    // dialog has none: the tool is its fitting
    const tiles = new Map();
    for (const [g, title] of preset ? [] : GROUPS) {
      dlg.group(title);
      const grid = h('div', { class: 'ap-grid af-grid' });
      for (const t of ADD_TILES.filter((x) => x.group === g)) {
        const el = h('div', { class: 'ap-sw af-tile', title: t.label, tabindex: '0', role: 'button', 'aria-label': t.label, dataset: { kind: t.value } },
          h('div', { class: 'af-pic' }, iconEl(t.icon)), h('div', { class: 'ap-cap' }, t.label));
        el.addEventListener('click', () => pick(t.value));
        el.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); pick(t.value); } });
        tiles.set(t.value, el);
        grid.append(el);
      }
      dlg.custom(grid);
      dlg.endGroup();
    }
    // DESIGN's DUCT dialog's choices: what AlmostCAM makes what is placed with (under the tiles, folded, in ADD FITTING:
    // the tile is what is picked first there)
    const fab = fabGroups(dlg, { collapsed: !preset });
    // the Type list: the tile's AlmostCAM fittings for EVERY duct shape, grouped by the shape each is made for, the
    // hovered duct's own first (a rectangular one until one is hovered)
    const chosen = preset?.type ? { [cur.value]: preset.type } : {};
    let shownTypes = null, lastSize = preset?.shape === 'round' ? { shape: 'round', w: 12, d: 12 } : { shape: 'rect', w: 20, d: 12 };
    const groupOf = (o) => (cur.value === 'transition' ? `${SHAPE_WORD[o.via]} to ${SHAPE_WORD[o.to].toLowerCase()}` : SHAPE_WORD[o.need || 'any']);
    const setTypes = (list) => {
      const sig = `${cur.value}:${list.map((o) => o.type).join('|')}`;
      if (shownTypes !== sig) {
        shownTypes = sig;
        const groups = [];
        for (const o of list) {
          const g = groupOf(o);
          let last = groups.at(-1);
          if (!last || last.label !== g) groups.push(last = { label: g, items: [] });
          last.items.push(o.type);
        }
        fType.el.replaceChildren(...groups.map((g) => h('optgroup', { label: g.label }, g.items.map((t) => h('option', { value: t }, choiceLabel(t))))));
        fType.options = list.map((o) => ({ value: o.type, label: choiceLabel(o.type) }));
      }
      // (what was picked for the tile stays picked wherever it is offered)
      const want = chosen[cur.value];
      fType.value = list.some((o) => o.type === want) ? want : list[0]?.type || '';
      // (what a blank Branch Size makes, for the Type picked)
      const t = fType.value, bShape = cur.value === 'tap' ? TAP_BRANCH[t] || 'round' : null;
      fBSize.el.placeholder = bShape === 'rect' ? 'a square as big as a round half the main' : bShape === 'oval' ? 'an oval as big as a round half the main'
        : !bShape && fittingSpec(t)?.shape === 'rect' && shapeKey(lastSize) === 'rect' ? 'half the main\'s width, as deep' : 'a round half the main';
      dlg.show('ftype', !preset && list.length > 1);
    };
    const ctxOf = () => {
      const bs = fBSize.value.trim() ? parseSize(fBSize.value) : null;
      const to = fTSize.value.trim() ? parseSize(fTSize.value) : null;
      return { end: fEnd.value, legs: fLegs.value, branch: bs || branchSize(lastSize), to: to || narrower(lastSize), typed: !!to };
    };
    const typesFor = (size) => { lastSize = size; fab.size(size); const list = addOptions(cur, size, ctxOf()); setTypes(list); return list; };
    // (a tool can ask less than its tile: the End Cap caps, it asks no End)
    if (preset?.end) fEnd.value = preset.end;
    // (a tee down's rows say drop and down - round 7)
    const relabel = (inp, sentence, title, placeholder) => {
      const lab = inp.row?.querySelector(':scope > label');
      if (lab) lab.textContent = rowWord(sentence, title);
      inp.label = rowWord(sentence, title);
      inp.el.placeholder = placeholder;
    };
    const syncRows = () => {
      const rows = preset?.rows || cur.rows;
      for (const id of ['turn', 'etype', 'legs', 'angle', 'face', 'tapangle', 'bsize', 'tsize', 'rise', 'rsize', 'upto']) dlg.show(id, rows.includes(id));
      const dn = cur.value === 'down';
      relabel(fRSize, dn ? 'Drop size' : 'Riser size', dn ? 'Drop Size' : 'Riser Size', dn ? 'across x along: 14x14, or 6Ø' : 'across x along: 12x24, or 6Ø');
      relabel(fUpTo, dn ? 'Goes down to' : 'Goes up to', dn ? 'Goes Down To' : 'Goes Up To', dn ? 'the unit: AHU-3 (blank: none)' : 'the unit: RTU-1 (blank: none)');
      for (const [v, el] of tiles) { el.classList.toggle('picked', v === cur.value); el.setAttribute('aria-pressed', v === cur.value ? 'true' : 'false'); }
      // (a tool has no Type: what a blank makes is its fitting's - 2" narrower in its shape, else about as big)
      const toShape = preset?.type && cur.value === 'transition' ? addOptions(cur, lastSize, ctxOf()).find((o) => o.type === preset.type)?.to : null;
      fTSize.el.placeholder = toShape ? (toShape === shapeKey(lastSize) ? (toShape === 'round' ? '2" smaller' : '2" narrower') : `${SHAPE_WORD[toShape].toLowerCase()}, about as big`)
        : cur.value === 'transition' ? 'blank: by the Type picked' : cur.value === 'duct' ? 'blank: about as big' : '2" narrower';
      tip.textContent = preset?.tip || TIPS[cur.value] || TIPS.inline;
      typesFor(lastSize);
      fab.fit({
        elbow: cur.value === 'elbow' || cur.value === 'relbow', rect: preset?.shape !== 'round', tee: ['tee', 'y', 'cross', 'split'].includes(cur.value),
        straight: cur.value === 'duct', transition: ['transition', 'offset', 'double'].includes(cur.value) && (!preset || preset.type === 'transition_rect'),
      });
      this.clearDraw();
      app.updateHint(tip.textContent);
    };
    const pick = (v) => { cur = ADD_TILES.find((t) => t.value === v) || cur; syncRows(); };
    tool.pick = pick;
    dlg.onChange((id) => {
      if (id === 'ftype') chosen[cur.value] = fType.value;
      // (what a click would place is said again: a riser size typed)
      if (id === 'rsize' || id === 'upto') this.clearDraw();
      if (['etype', 'legs', 'bsize', 'tsize'].includes(id)) typesFor(lastSize);
    });
    syncRows();
    const line = (id) => ({ key: `run:${id}`, ref: { run: id, kind: 'line' } });
    const lines = (res) => (res.made || []).map(line);
    /** The Type picked (its option: type, the shape it is made for). */
    const optOf = (list) => list.find((o) => o.type === fType.value) || list[0] || null;
    /** What a placement is called (its undo step): a tool's own name for its fitting, else AlmostCAM's. */
    const nameOf = (type) => (preset?.name && type === preset.type ? preset.name : choiceLabel(type));
    const sizeIn = (txt) => (txt.trim() ? parseSize(txt) : null);
    /** What a click at the pointer would do: { why } when nothing, else { label, fn, picks, mark: [pts] }. */
    const plan = (info) => {
      const k = cur.value;
      if (cur.group === 'end') {
        const e = this.endNear(info.x, info.y, { freeOnly: k !== 'end' });
        if (!e) return { why: k === 'end' ? 'Hover a duct\'s end' : 'Hover an open or capped end' };
        const end = { run: e.run, which: e.which };
        const conn = `${e.run}'s ${e.which} · ${sizeText(e.size)}`;
        const atEnd = () => ({ run: e.run, kind: 'cap', which: e.which });
        const list = typesFor(e.size);
        const o = optOf(list), type = o?.type || null;
        // a fitting made for another shape: the end is made that shape first (a transition back from it)
        const need = o?.need && o.need !== shapeKey(e.size) ? o.need : null;
        const eff = need ? sizeAfter(e.size, need) : e.size;
        const adapt = (fn) => (need ? (j) => { const a = adaptEnd(j, end, eff); if (!a.ok) return a; return fn(j); } : fn);
        const made = need ? ` (a transition to ${sizeText(eff)} for it)` : '';
        const lineOf = [line(e.run)];
        if (k === 'end') {
          const t = fEnd.value;
          if (t === 'cap' && type && o !== list[0]) return { label: `${nameOf(type)} on ${e.run}${made}`, fn: adapt((j) => setEndFitting(j, end, type)), mark: [e.at], picks: lineOf, conn, fabRef: atEnd };
          return { label: `${END_WORDS[t]} on ${e.run}`, fn: (j) => setEnd(j, end, t), mark: [e.at], picks: lineOf, conn, fabRef: atEnd };
        }
        if (!type) return { why: 'Pick a Type' };
        if (['boot', 'box', 'hood', 'plate', 'curb'].includes(k)) return { label: `${nameOf(type)} on ${e.run}${made}`, fn: adapt((j) => setEndFitting(j, end, type)), mark: [e.at], picks: lineOf, conn, fabRef: atEnd };
        if (k === 'split') {
          const bs = sizeIn(fBSize.value);
          if (fBSize.value.trim() && !bs) return { why: `"${fBSize.value}" is not a size: 10x8, 8Ø` };
          const legs = Number(fLegs.value), angle = Number(fAngle.value);
          return { label: `${nameOf(type)} on ${e.run}${made}`, fn: adapt((j) => addSplit(j, end, { legs, angle, size: bs, type })), mark: [e.at], picks: lines, conn, fabRef: () => ({ run: e.run, kind: 'tee', which: e.which }) };
        }
        const turn = fTurn.value;
        if (turn === 'up' || turn === 'down') {
          if (k === 'relbow') return { why: 'A reducing elbow turns 90° or 45° (Up / Down: an elbow)' };
          return { label: `Elbow ${turn} on ${e.run}`, fn: (j) => addElbow(j, end, turn), mark: [e.at], picks: lineOf, conn, fabRef: () => ({ run: e.run, kind: turn === 'up' ? 'riser' : 'drop', which: e.which }) };
        }
        let to = null;
        if (k === 'relbow') {
          to = sizeIn(fTSize.value);
          if (fTSize.value.trim() && !to) return { why: `"${fTSize.value}" is not a size: 16x12, 10Ø` };
          if (!to) to = narrower(eff);
          else if (to.shape !== eff.shape) to = sizeAfter(to, eff.shape);
        }
        const q = this.planAt(info.x, info.y, e.at[2]);
        const d = [e.dir[0], e.dir[1]];
        const side = q ? ((d[0] * (q[1] - e.at[1]) - d[1] * (q[0] - e.at[0])) >= 0 ? 1 : -1) : 1;
        const deg = side * Number(turn);
        const a = (deg * Math.PI) / 180;
        const nd = [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a)];
        const L = Math.max(12, Math.round(Math.max(eff.w, eff.d)) + 6);
        const fn = adapt((j) => {
          const res = addElbow(j, end, deg);
          if (!res.ok) return res;
          if (to) { const rs = resize(j, { run: e.run, kind: 'straight', seg: e.which === 'end' ? res.vtx : 0 }, to); if (!rs.ok) return rs; }
          // (a tool's own values: the Square Throat Elbow's throat of none)
          const own = preset?.params && type === preset.type ? { params: preset.params, base: 'radius' } : undefined;
          if (k === 'relbow' || o !== list[0] || own) { const ft = setFittingType(j, { run: e.run, kind: 'elbow', vtx: res.vtx }, type, own); if (!ft.ok) return ft; }
          return res;
        });
        return { label: `${turn}° ${k === 'relbow' ? 'reducing elbow' : nameOf(type).toLowerCase()} on ${e.run}${made}`, fn, line: [e.at, [e.at[0] + nd[0] * L, e.at[1] + nd[1] * L, e.at[2]]], picks: (res) => [{ key: `run:${e.run}`, ref: { run: e.run, kind: 'elbow', vtx: res.vtx } }], conn, fabRef: (res) => ({ run: e.run, kind: 'elbow', vtx: res.vtx }) };
      }
      const s = this.straightAt(info.x, info.y);
      if (!s) return { why: 'Click on a straight duct' };
      const size = s.run.segs[s.ref.seg].size;
      const conn = `${s.run.id} · ${sizeText(size)}`;
      const pk = (ref) => [{ key: `run:${s.run.id}`, ref }];
      const list = typesFor(size);
      const o = optOf(list), type = o?.type || null;
      if (!type) return { why: 'Pick a Type' };
      if (k === 'duct') {
        // the straight made the Type's duct (to the next change of size: transitions come where it meets the rest)
        let to = sizeIn(fTSize.value);
        if (fTSize.value.trim() && !to) return { why: `"${fTSize.value}" is not a size: 16x12, 10Ø` };
        if (!to || shapeKey(to) !== o.need) to = o.need === shapeKey(size) ? to : sizeAfter(to || size, o.need);
        if (!to) return { why: 'Type its new size in Size after' };
        return { label: `${s.run.id} made ${choiceLabel(type).toLowerCase()} ${sizeText(to)}`, fn: (j) => resize(j, s.ref, to), mark: [s.at], picks: [line(s.run.id)], conn, fabRef: () => ({ run: s.run.id, kind: 'line' }) };
      }
      // the Transition / Offset tool with an Up / Down: an offset there (as the Offset tile places it), one at a time
      if (k === 'transition' && preset?.rise && (!fRise.ok || Math.abs(fRise.value) >= 0.01)) {
        if (!fRise.ok) return { why: 'Type how far up or down (0: a transition)' };
        if (fTSize.value.trim()) return { why: 'A transition or an offset, one at a time: Size After blank for an offset, Up / Down 0 for a transition' };
        const dz = fRise.value;
        return { label: `Offset ${dz >= 0 ? 'up' : 'down'} on ${s.run.id}`, fn: (j) => addOffset(j, s.ref, s.point, dz), mark: [s.at], picks: (res) => pk({ run: s.run.id, kind: 'offset', vtx: res.vtx }), conn, fabRef: (res) => ({ run: s.run.id, kind: 'offset', vtx: res.vtx }) };
      }
      if (k === 'transition') {
        // from another shape: the duct is made that shape first (30" before), then the Type takes it on
        const via = o.via === shapeKey(size) ? size : sizeAfter(size, o.via);
        let to = sizeIn(fTSize.value);
        if (fTSize.value.trim() && !to) return { why: `"${fTSize.value}" is not a size: 16x12, 10Ø` };
        if (!to || shapeKey(to) !== o.to) to = sizeAfter(to || via, o.to);
        const first = (TRANSITION_TYPES[transitionKey(via, to)] || [])[0];
        const fn = (j) => {
          let ref = s.ref;
          if (via !== size) {
            const r = j.runs.find((x) => x.id === s.run.id);
            const A = r.pts[s.ref.seg], B = r.pts[s.ref.seg + 1], u = unit(sub(B, A));
            const s0 = Math.hypot(s.point[0] - A[0], s.point[1] - A[1]);
            if (s0 < 32) return { ok: false, why: 'Not enough straight before here for the change of shape first (30")' };
            const t0 = addTransition(j, s.ref, [A[0] + u[0] * (s0 - 30), A[1] + u[1] * (s0 - 30)], via);
            if (!t0.ok) return t0;
            ref = { run: s.run.id, kind: 'straight', seg: closestOnRun(r, s.point).seg };
          }
          const res = addTransition(j, ref, s.point, to, { min: 1 });
          if (res.ok && type !== first) { const ft = setFittingType(j, { run: s.run.id, kind: 'transition', vtx: res.vtx }, type); if (!ft.ok) return ft; }
          return res;
        };
        return { label: `${nameOf(type)} ${sizeText(via)} → ${sizeText(to)} on ${s.run.id}`, fn, mark: [s.at], picks: (res) => pk({ run: s.run.id, kind: 'transition', vtx: res.vtx }), conn, fabRef: (res) => ({ run: s.run.id, kind: 'transition', vtx: res.vtx }) };
      }
      // a fitting made for another shape: the straight is made that shape around it (a transition before, one back after)
      const need = o.need && o.need !== shapeKey(size) ? o.need : null;
      const eff = need ? sizeAfter(size, need) : size;
      const made = need ? ` (${sizeText(eff)} around it)` : '';
      const around = (half, fn) => (need ? (j) => { const a = adaptAround(j, s.ref, s.point, eff, half); if (!a.ok) return a; return fn(j, a.ref, a.point); } : (j) => fn(j, s.ref, s.point));
      if (k === 'up' || k === 'down') {
        // a tee up: its riser's size and the unit it goes up to, typed (a drawing's note such as 12"x24" S/A DUCT UP TO RTU-1);
        // a tee down: its drop's size and the unit under it (round 7)
        const dn = k === 'down', word = dn ? 'drop' : 'riser';
        // (round 7: round too - a 6Ø drop to a fume hood or a furnace off an exhaust's bottom, its collar in the duct)
        const rz = sizeIn(fRSize.value);
        if (!rz || rz.shape === 'oval') return { why: fRSize.value.trim() ? `"${fRSize.value}" is not a ${word} size: across the duct x along it, such as ${dn ? '14x14' : '12x24'}, or round, such as 6Ø` : `Type the ${word}'s size in ${dn ? 'Drop' : 'Riser'} Size (across the duct x along it, such as ${dn ? '14x14' : '12x24'}, or round, such as 6Ø)` };
        if (shapeKey(size) !== 'rect') return { why: dn ? 'A tee down drops off rectangular duct' : 'A tee up rises off rectangular duct' };
        const to = fUpTo.value.trim();
        return { label: `Tee ${dn ? 'down' : 'up'} ${sizeText(rz)} on ${s.run.id}${to ? ` to ${to.toUpperCase()}` : ''}`, fn: (j) => addRisingBranch(j, s.ref, s.point, { size: rz, to, down: dn }), mark: [s.at], picks: (res) => pk({ run: s.run.id, kind: 'accessory', acc: res.acc }), conn, fabRef: (res) => ({ run: s.run.id, kind: 'accessory', acc: res.acc }) };
      }
      if (cur.group === 'branch') {
        let bs = sizeIn(fBSize.value);
        if (fBSize.value.trim() && !bs) return { why: `"${fBSize.value}" is not a size: 10x8, 8Ø` };
        const q = this.planAt(info.x, info.y, s.at[2]) || s.point;
        const side = this.sideOf(s.run, s.ref.seg, q);
        if (k === 'tap') {
          // the branch is the shape the tap makes (a rectangular tap a rectangular branch, an oval branch an oval one)
          const bShape = TAP_BRANCH[type] || 'round';
          const b0 = bs || branchSize(eff);
          bs = shapeKey(b0) === bShape ? b0 : sizeAfter(b0, bShape);
        }
        // (a tee's branch when none is typed: a rectangular tee's rectangular, a round tee's round)
        const br = bs || branchFor(type, eff);
        const half = 24 + br.w / 2 + 6;
        const where = { label: `${nameOf(type)} on ${s.run.id}${made}`, mark: [s.at], picks: lines, conn };
        if (k === 'tap') {
          let face = fFace.value === 'top' || fFace.value === 'bottom' ? fFace.value : fFace.value === 'click' ? this.faceClicked(s.run, s.ref.seg, s.at[2]) : null;
          const ta = fTapAngle.value.trim();
          if (ta) { if (!Number.isFinite(Number(ta))) return { why: `"${ta}" is not an angle: degrees round the duct, 0 top, 90 left, 180 bottom, 270 right` }; face = Number(ta); }
          if (face != null) where.label += typeof face === 'number' ? ` (${face}° round the duct)` : ` (${face} of the duct)`;
          return { ...where, fn: around(half, (j, ref, pt) => {
            const res = addTee(j, ref, pt, { side, size: bs, angle: 90, face });
            if (res.ok && !['round_collar', 'rect_tap'].includes(type)) { const ft = setFittingType(j, { run: res.made[0], kind: 'collar', which: 'start' }, type); if (!ft.ok) return ft; }
            return res;
          }), fabRef: (res) => (res.made?.[0] ? { run: res.made[0], kind: 'collar', which: 'start' } : null) };
        }
        if (k === 'cross') return { ...where, fn: around(half, (j, ref, pt) => addCross(j, ref, pt, { side, size: br, type })), fabRef: (res) => (res.made?.[0] ? { run: res.made[0], kind: 'tee', which: 'start' } : null) };
        return { ...where, fn: around(half, (j, ref, pt) => addTeeJunction(j, ref, pt, { side, size: br, angle: k === 'y' ? 45 : 90, type })), fabRef: (res) => (res.made?.[0] ? { run: res.made[0], kind: 'tee', which: 'start' } : null) };
      }
      if (k === 'offset') {
        if (!fRise.ok) return { why: 'Type how far up or down' };
        const dz = fRise.value;
        const first = (OFFSET_TYPES[shapeKey(eff)] || [])[0];
        return { label: `${nameOf(type)} ${dz >= 0 ? 'up' : 'down'} on ${s.run.id}${made}`, fn: around(48, (j, ref, pt) => { const res = addOffset(j, ref, pt, dz); if (res.ok && type !== first) { const ft = setFittingType(j, { run: s.run.id, kind: 'offset', vtx: res.vtx }, type); if (!ft.ok) return ft; } return res; }), mark: [s.at], picks: (res) => pk({ run: s.run.id, kind: 'offset', vtx: res.vtx }), conn, fabRef: (res) => ({ run: s.run.id, kind: 'offset', vtx: res.vtx }) };
      }
      const len = accessoryLength(type, ws.std);
      // (a volume damper: in the joint of straight it falls in, no length of its own)
      return { label: `${nameOf(type)} in ${s.run.id}${made}`, fn: around(24 + len / 2 + 4, (j, ref, pt) => addAccessory(j, ref, pt, type, VOLUME_DAMPERS.has(type) ? null : len)), mark: [s.at], picks: (res) => pk({ run: s.run.id, kind: 'accessory', acc: res.acc }), conn, fabRef: (res) => ({ run: s.run.id, kind: 'accessory', acc: res.acc }) };
    };
    // what a click would place is drawn as it would go (round 7: as the DUCT dialog previews its fitting) - an edit of
    // a copy, once a frame however fast the pointer goes
    let frame = 0, lastPlan = null;
    const preview = () => {
      frame = 0;
      const p = lastPlan;
      if (!p || p.why) { ws.showJob(null); return; }
      const j = JSON.parse(JSON.stringify(ws.job));
      let res = null;
      try { res = p.fn(j); } catch { res = null; }
      ws.showJob(res && res.ok !== false ? j : null, { checks: false });
      // (what a click there would refuse, said before the click: round 7, "click places it" on a straight too short to
      // split, then the click said why not)
      if (res?.ok === false && lastPlan === p) {
        p.refused = res.why || 'That cannot be done here';
        showConn(p.conn || '', '');
        this.vp.dom.style.cursor = 'not-allowed';
        app.updateHint(`${p.refused} (Esc stops)`);
      }
    };
    tool.move = (info) => {
      // (what is under the pointer is read from the takeoff itself, not from the preview of the last place)
      if (ws.previewing) ws.showJob(null);
      const p = plan(info);
      lastPlan = p;
      this.clearDraw();
      showConn(p.conn || '', p.why ? `${p.why}` : '');
      if (!frame) frame = requestAnimationFrame(preview);
      if (p.why) { this.vp.dom.style.cursor = ''; app.updateHint(`${p.why} (Esc stops)`); return; }
      this.vp.dom.style.cursor = 'crosshair';
      if (p.line) this.drawLine(p.line);
      for (const m of p.mark || []) this.drawMark(m);
      app.updateHint(`${p.label} — click places it; Esc stops`);
    };
    tool.click = (info) => {
      // (placed on the takeoff itself: the preview goes first)
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      lastPlan = null;
      ws.showJob(null);
      const p = plan(info);
      if (p.why) { toast(p.why, 'info', 2000); return; }
      this.clearDraw();
      const res = this.apply(p.label, withFab(p.fn, p.fabRef, fab.values), { picks: typeof p.picks === 'function' ? p.picks : () => p.picks || [] });
      if (res) tool.placed += 1;
      this.tool = tool;   // (apply ends nothing; the tool stays for the next one)
    };
    tool.end = () => {
      const n = tool.placed;
      if (frame) cancelAnimationFrame(frame);
      ws.showJob(null);
      if (dlg.el.isConnected) dlg.close(true);
      // Cancel takes back what it placed (each placement was one undo step)
      if (tool.cancel && n) (async () => { for (let i = 0; i < n; i++) await app.undo(); })();
    };
    const close = dlg.close.bind(dlg);
    dlg.close = (silent) => { close(silent); if (this.tool === tool) this.endTool(); };
    this.tool = tool;
    this.ws.refreshStates();
  },

  // ================================================================== UNIT, AIR DEVICE
  /**
   * Unit (round 7: a fan coil the engine did not read left its ducts nothing to end on): its tag, kind, size and which
   * way it lies; each click puts one in (the next tag), the Duct tool and a duct's end dragged onto its ends connect to
   * it. OK ends; Cancel takes back what it put in.
   */
  startPlaceUnit() {
    const ws = this.ws, app = this.app;
    if (!ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    this.endTool();
    const tool = { kind: 'place-unit', placed: 0 };
    const dlg = new CommandDialog(app, { title: 'UNIT', icon: 'tk-rtu', onOK: () => { tool.ok = true; }, onCancel: () => { tool.cancel = true; } });
    this.lastUnit ||= { kind: 'FCU', size: '', turn: '0' };
    const fKind = dlg.dropdown('ukind', 'Kind', Object.entries(UNIT_KINDS).map(([k, v]) => ({ value: k, label: `${v.word} (${k})` })), this.lastUnit.kind);
    const fTag = dlg.text('utag', 'Tag', '', { placeholder: nextUnitTag(ws.job, this.lastUnit.kind) });
    const fSize = dlg.text('usize', 'Size', this.lastUnit.size, { placeholder: '' });
    const fTurn = dlg.seg('uturn', 'Lies', [{ value: '0', label: '0°' }, { value: '45', label: '45°' }, { value: '90', label: '90°' }, { value: '135', label: '135°' }], this.lastUnit.turn);
    const fCfm = dlg.text('ucfm', 'CFM', '', { placeholder: 'blank: its schedule\'s' });
    dlg.info('Length x width x height in inches (blank: its kind\'s). Click where its middle is; draw duct from its ends (or drag a duct\'s open end onto them) to connect it.');
    const sizeOf = () => {
      const t = fSize.value.trim();
      if (!t) return { size: null };
      const m = /^(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)$/i.exec(t.replace(/"/g, ''));
      return m ? { size: { l: +m[1], w: +m[2], h: +m[3] } } : { why: `"${t}" is not a size: length x width x height, 48x24x12` };
    };
    const syncHint = () => {
      const k = fKind.value;
      fTag.el.placeholder = nextUnitTag(ws.job, k);
      const s = UNIT_KINDS[k].size;
      fSize.el.placeholder = `${s.l}x${s.w}x${s.h}`;
    };
    syncHint();
    dlg.onChange((id) => { if (id === 'ukind') syncHint(); });
    const plan = (info) => {
      const s = sizeOf();
      if (s.why) return { why: s.why };
      const z = (ws.job.heights?.ceiling ?? 108) + 18;
      const q = this.planAt(info.x, info.y, z);
      if (!q) return { why: 'Click on the plan' };
      const a = (Number(fTurn.value) * Math.PI) / 180;
      const dir = [Math.cos(a), Math.sin(a)];
      const kind = fKind.value;
      const tag = fTag.value.trim().toUpperCase() || nextUnitTag(ws.job, kind);
      const cfm = Number(fCfm.value);
      const sz = s.size || UNIT_KINDS[kind].size;
      return { label: `${UNIT_KINDS[kind].word} ${tag}`, tag, q, z, dir, sz, fn: (j) => addUnit(j, { tag, type: kind, xy: q, size: s.size, dir, cfm: fCfm.value.trim() && Number.isFinite(cfm) ? cfm : null }) };
    };
    tool.move = (info) => {
      const p = plan(info);
      this.clearDraw();
      if (p.why) { this.vp.dom.style.cursor = ''; app.updateHint(`${p.why} (Esc stops)`); return; }
      this.vp.dom.style.cursor = 'crosshair';
      // its outline in plan where it would go
      const u = p.dir, w = [-u[1], u[0]], L = p.sz.l / 2, W = p.sz.w / 2;
      const c = (sl, sw) => [p.q[0] + u[0] * sl + w[0] * sw, p.q[1] + u[1] * sl + w[1] * sw, p.z];
      this.drawLine([c(-L, -W), c(L, -W), c(L, W), c(-L, W), c(-L, -W)]);
      app.updateHint(`${p.label} here — click puts it in; OK ends, Esc stops`);
    };
    tool.click = (info) => {
      const p = plan(info);
      if (p.why) { toast(p.why, 'info', 2500); return; }
      this.clearDraw();
      const res = this.apply(p.label, p.fn, { picks: (r) => (r.tag ? [{ key: `equipment:${r.tag}`, ref: { equipment: r.tag } }] : []) });
      if (res) {
        tool.placed += 1;
        this.lastUnit = { kind: fKind.value, size: fSize.value, turn: fTurn.value };
        // (the next one takes the next tag)
        fTag.value = '';
        syncHint();
      }
      this.tool = tool;
    };
    tool.end = () => {
      const n = tool.placed;
      if (dlg.el.isConnected) dlg.close(true);
      if (tool.cancel && n) (async () => { for (let i = 0; i < n; i++) await app.undo(); })();
    };
    const close = dlg.close.bind(dlg);
    dlg.close = (silent) => { close(silent); if (this.tool === tool) this.endTool(); };
    this.tool = tool;
    app.updateHint('Click where the unit goes (Esc stops)');
    this.ws.refreshStates();
  },

  /**
   * Air Device (round 7: one the engine did not read could only go on a duct's end): its type from the air device
   * schedule (or a grille of a system), its CFM; each click puts one in, fed by nothing until Flex or a duct drawn to
   * it feeds it. OK ends; Cancel takes back what it put in.
   */
  startPlaceDevice() {
    const ws = this.ws, app = this.app, job = ws.job;
    if (!job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    this.endTool();
    const tool = { kind: 'place-device', placed: 0 };
    const dlg = new CommandDialog(app, { title: 'AIR DEVICE', icon: 'tk-grille', onOK: () => { tool.ok = true; }, onCancel: () => { tool.cancel = true; } });
    const types = Object.entries(job.types || {}).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
    const typeWord = ([k, t]) => [k, `${SYSTEMS[t.service]?.label || ''} ${t.kind === 'grille' ? 'grille' : 'diffuser'}`.trim(), t.face ? sizeText(t.face) : t.neck ? `${sizeText(t.neck)} neck` : ''].filter(Boolean).join(' · ');
    this.lastDevice ||= { type: types[0]?.[0] || '', sys: 'SA' };
    const fType = dlg.dropdown('dtype', 'Type', [...types.map((e) => ({ value: e[0], label: typeWord(e) })), { value: '', label: 'A grille of no type' }], types.some(([k]) => k === this.lastDevice.type) ? this.lastDevice.type : (types[0]?.[0] || ''));
    const fSys = dlg.dropdown('dsys', 'System', Object.entries(SYSTEMS).map(([k, v]) => ({ value: k, label: v.label })), this.lastDevice.sys);
    const fCfm = dlg.text('dcfm', 'CFM', '', { placeholder: 'blank: none yet' });
    dlg.info(types.length ? 'Click where it is in the ceiling (Flex (F) or a duct drawn to it feeds it) - or on a duct: a register or grille goes on the duct itself.' : 'The takeoff has no air device schedule: each one is a grille of the System picked. Click where it is (Flex (F) or a duct drawn to it feeds it) - or on a duct, where it goes on the duct itself.');
    const sync = () => { dlg.show('dsys', !fType.value); };
    sync();
    dlg.onChange((id) => { if (id === 'dtype') sync(); });
    const plan = (info) => {
      const ceiling = job.heights?.ceiling ?? 108;
      const type = fType.value || null;
      const T = type ? ws.job.types?.[type] : null;
      const tag = nextDeviceTag(ws.job, type || 'G');
      const cfm = Number(fCfm.value);
      const air = fCfm.value.trim() && Number.isFinite(cfm) ? cfm : null;
      // (round 7) on a duct: a register or grille goes on the duct itself (its collar) - a diffuser stays in the ceiling
      const grille = !T || T.kind === 'grille' || T.service !== 'SA';
      const s = grille ? this.straightAt(info.x, info.y) : null;
      if (s) return { label: `${type ? `Air device ${type}` : 'Grille'} ${tag} on ${s.run.id}`, q: s.point, z: s.at[2], fn: (j) => addDevice(j, { type, xy: s.point, cfm: air, sys: fSys.value, on: { run: s.run.id, point: s.point } }) };
      const q = this.planAt(info.x, info.y, ceiling);
      if (!q) return { why: 'Click on the plan' };
      return { label: `${type ? `Air device ${type}` : 'Grille'} ${tag}`, q, z: ceiling, fn: (j) => addDevice(j, { type, xy: q, cfm: air, sys: fSys.value }) };
    };
    tool.move = (info) => {
      const p = plan(info);
      this.clearDraw();
      if (p.why) { this.vp.dom.style.cursor = ''; app.updateHint(`${p.why} (Esc stops)`); return; }
      this.vp.dom.style.cursor = 'crosshair';
      this.drawMark([p.q[0], p.q[1], p.z]);
      app.updateHint(`${p.label} here — click puts it in; OK ends, Esc stops`);
    };
    tool.click = (info) => {
      const p = plan(info);
      if (p.why) { toast(p.why, 'info', 2500); return; }
      this.clearDraw();
      const res = this.apply(p.label, p.fn, { picks: (r) => (r.tag ? [{ key: `terminal:${r.tag}`, ref: { terminal: r.tag, part: 'device' } }] : []) });
      if (res) { tool.placed += 1; this.lastDevice = { type: fType.value, sys: fSys.value }; }
      this.tool = tool;
    };
    tool.end = () => {
      const n = tool.placed;
      if (dlg.el.isConnected) dlg.close(true);
      if (tool.cancel && n) (async () => { for (let i = 0; i < n; i++) await app.undo(); })();
    };
    const close = dlg.close.bind(dlg);
    dlg.close = (silent) => { close(silent); if (this.tool === tool) this.endTool(); };
    this.tool = tool;
    app.updateHint('Click where the air device goes (Esc stops)');
    this.ws.refreshStates();
  },

  // ================================================================== FLEX
  /** Flex: an air device (given, or clicked), then the duct it comes off (a straight's spot or a duct's end). */
  startFlex(tag = null) {
    if (!this.ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    this.endTool();
    const tool = { kind: 'flex', tag };
    const neckOf = (t) => this.connectorList().find((c) => c.kind === 'neck' && c.terminal === t);
    const hintNow = () => this.app.updateHint(tool.tag ? `Flex to ${tool.tag}: click the duct it comes off (a straight, or near a duct's end); Esc stops` : 'Flex: click the diffuser or grille (Esc stops)');
    const target = (info) => {
      // (near a duct's end the end wins: right on its end the straight under the pointer took it, and the flex came off a
      // spin-in 0" from the end - round 7)
      const free = this.endNear(info.x, info.y, { freeOnly: true });
      if (free) return { at: { run: free.run, which: free.which }, p: free.at, word: `off ${free.run}'s ${free.which}` };
      const s = this.straightAt(info.x, info.y);
      if (s) return { at: { run: s.run.id, point: s.point }, p: s.at, word: `off ${s.run.id}` };
      const e = this.endNear(info.x, info.y, { freeOnly: false });
      if (e) return { at: { run: e.run, which: e.which }, p: e.at, word: `off ${e.run}'s ${e.which}` };
      return null;
    };
    tool.move = (info) => {
      this.clearDraw();
      if (!tool.tag) {
        const hit = this.hitAt(info.x, info.y);
        this.vp.dom.style.cursor = hit?.ref.terminal ? 'pointer' : '';
        return;
      }
      const t = target(info);
      const n = neckOf(tool.tag);
      this.vp.dom.style.cursor = t ? 'crosshair' : '';
      if (t && n) { this.drawLine([n.at, t.p]); this.app.updateHint(`Flex to ${tool.tag} ${t.word} — click makes it; Esc stops`); } else hintNow();
    };
    tool.click = (info) => {
      if (!tool.tag) {
        const hit = this.hitAt(info.x, info.y);
        if (!hit?.ref.terminal) { toast('Click a diffuser or a grille', 'info', 2000); return; }
        tool.tag = hit.ref.terminal;
        hintNow();
        return;
      }
      const t = target(info);
      if (!t) { toast('Click on a duct (a straight, or near its end)', 'info', 2000); return; }
      const tag = tool.tag;
      this.endTool();
      this.apply(`Flex to ${tag} ${t.word}`, (j) => flexTo(j, tag, t.at), { picks: () => [{ key: `terminal:${tag}`, ref: { terminal: tag, part: 'device' } }] });
    };
    this.tool = tool;
    hintNow();
    this.ws.refreshStates();
  },

  /**
   * Put on Duct (round 7): a register or grille already in the takeoff put on a duct - click the duct (a straight); it
   * goes on the duct itself there (its collar), no runout or flex. Only a new one could go on a duct before.
   */
  startOnDuct(tag) {
    if (!this.ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    const t0 = this.job.terminals.find((x) => x.tag === tag);
    if (!t0) return;
    this.endTool();
    const tool = { kind: 'on-duct', tag };
    const hintNow = () => this.app.updateHint(`Put ${tag} on a duct: click the duct where it goes (a straight); Esc stops`);
    tool.move = (info) => {
      this.clearDraw();
      const s = this.straightAt(info.x, info.y);
      this.vp.dom.style.cursor = s ? 'crosshair' : '';
      if (!s) { hintNow(); return; }
      this.drawMark(s.at);
      this.app.updateHint(`${tag} on ${s.run.id} here — click puts it on; Esc stops`);
    };
    tool.click = (info) => {
      const s = this.straightAt(info.x, info.y);
      if (!s) { toast('Click on a duct (a straight)', 'info', 2000); return; }
      this.endTool();
      this.apply(`${tag} on ${s.run.id}`, (j) => deviceOnDuct(j, tag, { run: s.run.id, point: s.point }), { picks: () => [{ key: `terminal:${tag}`, ref: { terminal: tag, part: 'device' } }] });
    };
    this.tool = tool;
    hintNow();
    this.ws.refreshStates();
  },

  // ================================================================== DUCT
  /**
   * Duct: draw new duct. from: where it starts ({ run, which } a duct's end: it carries that line on; else the first
   * click: on a duct a tap, near a free end that end, else a spot). Clicks place points (15° steps from the duct before;
   * Shift: any angle); a click on a duct, a free end, a box, a unit or an air device ends it there, connected; Enter ends it
   * free; Backspace takes the last point back; Esc stops.
   */
  /**
   * preset (round 7, TAKEOFF's DUCT tab: Straight Duct, Round Duct): { title, icon, shape } - the tool's own title, a
   * size of its shape to start with, and DESIGN's DUCT dialog's choices for the new line.
   */
  startDuct({ from = null, preset = null, fromUnit = null } = {}) {
    const ws = this.ws, app = this.app, job = this.job;
    if (!job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    this.endTool();
    const tool = { kind: 'duct' };
    const startRun = from ? job.runs.find((r) => r.id === from.run) : null;
    const startSeg = startRun ? (from.which === 'start' ? startRun.segs[0] : startRun.segs[startRun.segs.length - 1]) : null;
    this.lastDuct ||= { size: '12x10', sys: 'SA' };
    // a tool's own shape: the last size when it is that shape, else one of it
    const want = preset?.shape || null;
    const lastShape = parseSize(this.lastDuct.size)?.shape === 'round' ? 'round' : 'rect';
    const size0 = startSeg ? sizeText(startSeg.size) : !want || want === lastShape ? this.lastDuct.size : want === 'round' ? '10Ø' : '12x10';
    const dlg = new CommandDialog(app, { title: preset?.title || 'DUCT', icon: preset?.icon || 'duct-run', onOK: () => { tool.ok = true; }, onCancel: () => {} });
    const fSize = dlg.text('size', 'Size', size0, { placeholder: '16x12, 10Ø, 36x28 FO' });
    // (round 7: a duct drawn from an exhaust fan's end is exhaust - it came out supply)
    const unitSys = fromUnit ? unitSystem(job.equipment?.find((e) => e.tag === fromUnit.tag)?.type || fromUnit.tag) : null;
    const fSys = dlg.dropdown('sys', 'System', Object.entries(SYSTEMS).map(([k, v]) => ({ value: k, label: v.label })), startRun?.sys || unitSys || this.lastDuct.sys);
    dlg.info('Click where it starts (on a duct it taps on; near an open end it carries that line on, at its size unless one is typed here; at a unit\'s end it starts from the unit), then each turn; a click on a duct, an open end, a box, an air device or a unit\'s end ends it there, connected. Enter (or OK) ends it free; Backspace takes the last point back.');
    // DESIGN's DUCT dialog's choices for the new line (a tool's dialog; the Duct command keeps its two rows)
    const fab = preset ? fabGroups(dlg) : null;
    fab?.fit({ elbow: false, rect: want !== 'round', straight: true });
    fab?.size(parseSize(fSize.value));
    // (a size typed here is kept; else a duct carried on from an open end takes that end's size )
    let sizeTyped = false;
    dlg.onChange((id) => { if (id === 'size') { sizeTyped = true; fab?.size(parseSize(fSize.value)); } });
    let start = null;   // { from (connect's to), p: [x, y], z }
    if (startRun) {
      const p = from.which === 'start' ? startRun.pts[0] : startRun.pts[startRun.pts.length - 1];
      const e = this.connectorList().find((c) => c.id === `end:${from.run}:${from.which}`);
      start = { from: { run: from.run, which: from.which }, p: p.slice(), z: e?.at[2] ?? startSeg.z ?? (job.heights?.ceiling ?? 108) + 18, fixed: !!startRun.fixedZ, dir: e ? [e.dir[0], e.dir[1]] : null };
    }
    // (from a unit's end: round 7, a fan coil put in by hand)
    if (!start && fromUnit) start = { from: { equipment: fromUnit.tag }, p: [fromUnit.at[0], fromUnit.at[1]], z: fromUnit.at[2], fixed: false, dir: fromUnit.dir ? [fromUnit.dir[0], fromUnit.dir[1]] : null, word: `from ${fromUnit.tag}` };
    const pts = [];
    let cur = null, curTarget = null;
    // (round 7) over the sheet: the pointer on a duct the sheet draws snaps to the middle between its two lines, and
    // its drawn width is told (Alt: no snapping) - a duct the reading missed is drawn by hand without guessing where
    // (0.70.0) not on a shop drawing's sheet: the lines it snaps to are the takeoff's PDF, which the plan may not show
    const snapIdx = () => (!this.onSheet && ws.sheetShown !== false ? ws.sheetSnapIndex?.() : null);
    snapIdx();
    let snapNow = null, lastSnap = null;
    // (with the duct's size known, only a drawn duct about as wide snaps: round 7, a 6x6 branch's turn at its drawn elbow
    // snapped to a pair of lines 19" apart and took the turn 3" off the branch's line)
    const sheetSnap = (info, size = null) => {
      if (info.e?.altKey) return null;
      const idx = snapIdx();
      // (the sheet lies at the floor: the pointer's point on it, whatever the view)
      const q = idx ? this.planAt(info.x, info.y, 0) : null;
      if (!q) return null;
      const w = size ? size.w : 0;
      return snapDuct(idx, q, w > 0 ? { minW: Math.max(3, w * 0.7), maxW: w * 1.4 } : {});
    };
    const showSnap = (sn, z) => {
      if (!sn) return;
      for (const [a, b] of sn.edges) this.drawLine([[a[0], a[1], 0.5], [b[0], b[1], 0.5]], { marks: false, color: SNAP_COLOR });
      // (the point on the sheet, where the pointer is - and where the duct goes, at its height)
      this.drawMark([sn.p[0], sn.p[1], 0.5]);
      if (z > 1) this.drawMark([sn.p[0], sn.p[1], z]);
    };
    const wWords = (sn) => `the sheet's duct, drawn ${Math.round(sn.w)}" wide`;
    // the duct is drawn as it will be (its size, its elbows, what it ends on) while it is placed: an edit of a copy
    const base = JSON.parse(JSON.stringify(job));
    const had = new Set(base.runs.map((r) => r.id));
    // what it can end on is what was there and free when it started (the preview may show the target taken already)
    const conns = this.connectorList();
    let frame = 0;
    const preview3d = () => {
      frame = 0;
      if (!start) return;
      const size = sizeNow();
      const tail = curTarget ? [curTarget.p] : cur ? [cur] : [];
      const list = [start.p, ...pts, ...tail];
      if (!size || list.length < 2) { ws.showJob(null); return; }
      const j = JSON.parse(JSON.stringify(base));
      const res = drawDuct(j, list, { size, z: start.z, sys: sysFor(curTarget), from: start.from, to: curTarget?.to || null });
      // (the duct being drawn is not checked: its loose end is no problem yet)
      if (res.ok !== false) ws.showJob(j, { checks: false }); else ws.showJob(null);
    };
    const last = () => (pts.length ? pts[pts.length - 1] : start.p);
    const prevDir = () => (pts.length > 1 ? sub(pts[pts.length - 1], pts[pts.length - 2]) : pts.length === 1 ? sub(pts[0], start.p) : start.dir || [1, 0]);
    /** Where a click would start: a free end, a duct's side, or a spot. */
    const startAt = (info) => {
      // (round 7) Alt held: it starts right here, on nothing - a supply drawn from a point of connection that lies over an
      // exhaust main in plan had started tapped on the exhaust (the exhaust had to be put away to draw it)
      if (info.e?.altKey) {
        const z = (job.heights?.ceiling ?? 108) + 18;
        const q = this.planAt(info.x, info.y, z);
        return q ? { from: null, p: q, z, fixed: false, word: 'here, on nothing (Alt)' } : null;
      }
      // a unit's free end
      const u = this.connectorAt(info.x, info.y, conns.filter((c) => c.kind === 'unit' && c.free), { px: 16 });
      if (u) return { from: { equipment: u.unit }, p: [u.at[0], u.at[1]], z: u.at[2], fixed: false, dir: [u.dir[0], u.dir[1]], word: `from ${u.unit}` };
      const e = this.endNear(info.x, info.y, { freeOnly: true });
      if (e && this.connectorAt(info.x, info.y, [e], { px: 16 })) {
        const r = job.runs.find((x) => x.id === e.run);
        return { from: { run: e.run, which: e.which }, p: [e.at[0], e.at[1]], z: e.at[2], fixed: !!r?.fixedZ, dir: [e.dir[0], e.dir[1]], word: `on from ${e.run}'s ${e.which}` };
      }
      const s = this.straightAt(info.x, info.y);
      if (s) { const seg = s.run.segs[s.ref.seg]; return { from: { run: s.run.id, point: s.point }, p: s.point, z: seg.z ?? s.at[2], fixed: false, word: `tapped on ${s.run.id}` }; }
      const z = (job.heights?.ceiling ?? 108) + 18;
      // (on a duct the sheet draws: the middle of it - one about the size typed, when one was: round 7, a 12" duct's
      // start snapped to the middle of a 21" pair beside it)
      const sn = sheetSnap(info, sizeTyped ? sizeNow() : null);
      if (sn) return { from: null, p: sn.p, z, fixed: false, word: `on ${wWords(sn)}`, snap: sn };
      const q = this.planAt(info.x, info.y, z);
      return q ? { from: null, p: q, z, fixed: false, word: 'here' } : null;
    };
    // (round 7) drawn on from a duct, it is that duct's system: a duct of another system under the pointer is one it
    // crosses, not one it ends on - an extension's end clicked where a supply main crosses a return took the return, and
    // the whole supply tree was made return
    const sysNow = () => (start?.from?.run ? job.runs.find((r) => r.id === start.from.run)?.sys || fSys.value : start?.from ? fSys.value : null);
    const otherSys = (id) => { const s0 = sysNow(); const r = s0 && id ? job.runs.find((x) => x.id === id) : null; return !!(r && r.sys !== s0); };
    /** Where a click would end it, connected: { to, p, word } or null. */
    const endAt = (info) => {
      // (round 7: Alt held, nothing is connected - the point goes where it is)
      if (info.e?.altKey) return null;
      // (only what was there before: the duct being drawn is shown as it will be, and is not something to end on)
      const all = conns.filter((x) => (x.kind !== 'end' || had.has(x.run)) && !(x.kind === 'end' && otherSys(x.run)));
      const c = this.connectorAt(info.x, info.y, all.filter((x) => (x.free && !(x.kind === 'end' && start?.from?.run === x.run)) || x.kind === 'neck'));
      if (c) {
        if (c.kind === 'end') return { to: { run: c.run, which: c.which }, p: [c.at[0], c.at[1]], word: `joins ${c.run}` };
        if (c.kind === 'port') return { to: { vav: c.vav, side: c.side }, p: [c.at[0], c.at[1]], word: `into ${c.vav}` };
        if (c.kind === 'unit') return start?.from?.equipment === c.unit ? null : { to: { equipment: c.unit }, p: [c.at[0], c.at[1]], word: `onto ${c.unit}` };
        return { to: { terminal: c.terminal, at: c.at }, p: [c.at[0], c.at[1]], word: c.supply ? `flex to ${c.terminal}` : `drops to ${c.terminal}` };
      }
      // (looking through the duct being drawn: its preview is right under the pointer)
      const drawn = (k) => k?.startsWith('run:') && (!had.has(k.slice(4)) || (start?.from?.which && k.slice(4) === start.from.run) || otherSys(k.slice(4)));
      const s = this.straightAt(info.x, info.y, { skip: drawn });
      if (s && s.run.id !== start?.from?.run && had.has(s.run.id)) {
        // (round 7) a tap clicked a little off square: it slides along the main so the last leg runs square (an 8Ø into a
        // furnace duct was half an inch out over a foot and a half)
        const sq = squareOn(s.run, s.ref.seg, last(), s.point);
        return { to: { run: s.run.id, point: sq }, p: sq, word: `taps onto ${s.run.id}` };
      }
      return null;
    };
    /** The point on a main's straight square from the last point, when the click is within 6" of it; else the click. */
    const squareOn = (run, seg, from, at) => {
      const a = run.pts[seg], b = run.pts[seg + 1];
      if (!a || !b || !from) return at;
      const u = sub(b, a), L = Math.hypot(u[0], u[1]);
      if (L < 1) return at;
      const t = ((from[0] - a[0]) * u[0] + (from[1] - a[1]) * u[1]) / (L * L);
      if (t <= 0 || t >= 1) return at;
      const foot = [a[0] + u[0] * t, a[1] + u[1] * t];
      return Math.hypot(foot[0] - at[0], foot[1] - at[1]) <= 6 ? foot : at;
    };
    // (round 7) a point back along the duct just drawn - the new straight on top of the last one - is no point: a click
    // meant to start the tool on the duct's end ran the duct 8" back and then on, in a zig-zag
    let wentBack = false;
    const back = (q) => {
      // (only with a way it was going: a straight drawn, or the end it carries on from)
      if (!pts.length && !start?.dir) return (wentBack = false);
      const b = prevDir(), v = sub(q, last()), L = Math.hypot(v[0], v[1]), lb = Math.hypot(b[0], b[1]);
      wentBack = L > 0 && lb > 0 && (v[0] * b[0] + v[1] * b[1]) / (L * lb) < -0.985;
      return wentBack;
    };
    const place = (info) => {
      // (on a duct the sheet draws: the middle of it, as drawn - no angle steps)
      snapNow = sheetSnap(info, sizeNow());
      if (snapNow) return Math.hypot(snapNow.p[0] - last()[0], snapNow.p[1] - last()[1]) >= 1 && !back(snapNow.p) ? snapNow.p.slice() : null;
      const q = this.planAt(info.x, info.y, start.z);
      if (!q) return null;
      const a = last();
      const v = sub(q, a);
      let L = Math.hypot(v[0], v[1]);
      if (L < 1) return null;
      let ang = Math.atan2(v[1], v[0]);
      if (!info.e?.shiftKey) {
        const b = prevDir();
        const ref = Math.atan2(b[1], b[0]);
        const step = (ANG_STEP * Math.PI) / 180;
        ang = ref + Math.round((ang - ref) / step) * step;
        L = Math.max(1, Math.round(L));
      }
      const q2 = [a[0] + Math.cos(ang) * L, a[1] + Math.sin(ang) * L];
      return back(q2) ? null : q2;
    };
    const show = () => {
      this.clearDraw();
      if (!start) return;
      const tail = curTarget ? [curTarget.p] : cur ? [cur] : [];
      const line = [start.p, ...pts, ...tail];
      // (0.108.0) the cue on the leg being drawn: the leg before is the last drawn one, else the end it carries on from
      const n = line.length;
      if (n < 2) this.drawMark([start.p[0], start.p[1], start.z]);
      else this.drawLeg(line, start.z, { prev: n > 2 ? sub(line[n - 2], line[n - 3]) : start.dir ? [start.dir[0], start.dir[1]] : null });
      if (!frame) frame = requestAnimationFrame(preview3d);
    };
    const sizeNow = () => parseSize(fSize.value);
    /** The system it is drawn in: started in the open, it takes what it ends on's; else the dialog's. */
    const sysFor = (t) => {
      if (start?.from || !t?.to) return fSys.value;
      const to = t.to;
      if (to.run) return job.runs.find((r) => r.id === to.run)?.sys || fSys.value;
      if (to.vav) return 'SA';
      if (to.terminal) {
        const t = job.terminals.find((x) => x.tag === to.terminal);
        // (round 7) a return-type grille ended on with the dialog's Exhaust or Transfer: the grille takes the duct's system
        // (air out, as connecting does) - a 12x12 exhaust drawn to a type I grille on a wall was made return
        const out = new Set(['RA', 'EA', 'TA']);
        if (t?.kind === 'grille' && out.has(t.sys) && out.has(fSys.value)) return fSys.value;
        return t?.sys || 'SA';
      }
      return fSys.value;
    };
    tool.move = (info) => {
      this.vp.dom.style.cursor = 'crosshair';
      if (!start) {
        const s = startAt(info);
        this.clearDraw();
        if (s?.snap) showSnap(s.snap, s.z);
        else if (s) this.drawMark([s.p[0], s.p[1], s.z]);
        app.updateHint(s ? `Starts ${s.word} — click; Esc stops${s.snap || s.from ? ' (Alt: on nothing, no snapping)' : ''}` : 'Click where the duct starts');
        return;
      }
      curTarget = endAt(info);
      cur = curTarget ? null : place(info);
      if (curTarget) snapNow = null;
      show();
      showSnap(snapNow, start.z);
      const a = last();
      const end = curTarget?.p || cur;
      if (end) app.updateHint(`${ws.fmt.long(Math.hypot(end[0] - a[0], end[1] - a[1]))}${curTarget ? `, ${curTarget.word}: click ends it there (Alt: a point, nothing connected)` : snapNow ? ` along ${wWords(snapNow)} — click places it (Alt: no snapping)` : ' — click places it, or type its length'}; Enter ends it free, Backspace takes the last back, Esc stops`);
      else if (wentBack) app.updateHint('That runs back along the duct just drawn: click past its end, or to one side; Enter ends it, Esc stops');
      typed.say();
    };
    tool.click = (info) => {
      if (!start) {
        start = startAt(info);
        // started on a duct the sheet draws: its drawn width is the size's (unless a size was typed; its depth stays -
        // the plan does not show it: type the label's)
        lastSnap = start?.snap || null;
        if (start?.snap && !sizeTyped) {
          const z0 = parseSize(fSize.value), w = Math.round(start.snap.w);
          const nz = z0?.shape === 'round' ? { shape: 'round', w, d: w } : { shape: 'rect', w, d: z0?.d || Math.min(w, 12) };
          fSize.value = sizeText(nz);
          fab?.size(nz);
          toast(`Drawn ${w}" wide on the sheet: the size is ${sizeText(nz)} - type the size its label gives if the depth is not ${nz.d}"`, 'info', 4500);
        }
        // started on a duct: its system (on a straight, a tap: the size stays as typed)
        const on = start?.from?.run && job.runs.find((x) => x.id === start.from.run);
        if (on) fSys.value = on.sys;
        // carried on from an open end: that end's size, unless one was typed (or the tool draws another shape)
        if (on && start.from.which && !sizeTyped) {
          const seg = start.from.which === 'start' ? on.segs[0] : on.segs[on.segs.length - 1];
          if (seg?.size && (!want || shapeKey(seg.size) === want)) { fSize.value = sizeText(seg.size); fab?.size(seg.size); }
        }
        show();
        return;
      }
      const t = endAt(info);
      if (t) { finish(t); return; }
      const q = place(info);
      if (!q) { if (pts.length) finish(null); return; }
      // a turn from one duct the sheet draws onto another: the corner where their middle lines meet (the last point
      // moved there, when it is near)
      const sn = snapNow;
      if (sn && lastSnap) {
        const c = cornerOf(lastSnap, sn);
        const a = last();
        if (c && Math.hypot(c[0] - a[0], c[1] - a[1]) <= Math.max(lastSnap.w, sn.w)) {
          if (pts.length) pts[pts.length - 1] = c;
          else if (!start.from) start.p = c;
        }
      }
      if (sn) lastSnap = sn;
      pts.push(q);
      show();
    };
    // (0.70.0) a length typed (and an angle): the next point that far along
    const typed = typedLength(this, {
      last,
      toward: () => (curTarget?.p ? sub(curTarget.p, last()) : cur ? sub(cur, last()) : prevDir()),
      back,
      push: (q) => { pts.push(q); curTarget = null; cur = null; show(); app.updateHint(`Point placed ${ws.fmt.long(Math.hypot(q[0] - (pts.length > 1 ? pts[pts.length - 2] : start.p)[0], q[1] - (pts.length > 1 ? pts[pts.length - 2] : start.p)[1]))} along: click the next turn, type another length, or Enter to end it`); },
    });
    tool.key = (e) => {
      if (start && typed.key(e)) return true;
      if (e.key === 'Enter') { finish(null); return true; }
      if (e.key === 'Backspace') { pts.pop(); show(); return true; }
      return false;
    };
    const finish = (t) => {
      const size = sizeNow();
      if (!size) { toast(`"${fSize.value}" is not a size: 16x12, 10Ø, 36x28 FO`, 'error', 3500); return; }
      if (!start) { this.endTool(); return; }
      const list = t ? squareLastLeg([start.p, ...pts, t.p]) : [start.p, ...pts];
      if (list.length < 2) { toast('Click where the duct goes first', 'info', 2000); return; }
      const sys = sysFor(t);
      fSys.value = sys;
      this.lastDuct = { size: fSize.value, sys };
      const st = start;
      this.endTool();
      // its height: as the line it carries on when that one's heights are set by hand, else JDcad sets it
      const draw = (j) => drawDuct(j, list, { size, z: st.fixed ? st.z : null, sys, from: st.from, to: t?.to || null });
      // (the choices go on a new line: a line it carries on - or ends on - keeps its own, said)
      const lineRef = (res) => (res.made?.[0] && !had.has(res.made[0]) ? { run: res.made[0], kind: 'line' } : null);
      const chose = fab ? Object.keys(fab.values()).length > 0 : false;
      const res = this.apply(`Duct ${sizeText(size)}${t ? ` ${t.word}` : ''}`, fab ? withFab(draw, lineRef, fab.values) : draw, {
        picks: (r) => r.made.map((id) => ({ key: `run:${id}`, ref: { run: id, kind: 'line' } })),
      });
      if (res && chose && !lineRef(res)) toast(`The new duct is part of ${res.made[0]}: it keeps that line's connectors and seam (PROPERTIES > FABRICATION sets them for the line)`, 'info', 6000);
    };
    tool.end = () => {
      if (frame) cancelAnimationFrame(frame);
      ws.showJob(null);
      if (dlg.el.isConnected) dlg.close(true);
    };
    const close = dlg.close.bind(dlg);
    dlg.close = (silent) => {
      close(silent);
      if (this.tool !== tool) return;
      // OK ends it free (as Enter); Cancel and the X stop
      if (tool.ok && start && pts.length) finish(null); else this.endTool();
    };
    this.tool = tool;
    if (start) show();
    app.updateHint(start ? 'Click where the duct goes (15° steps; Shift: any angle); a click on a duct, an end, a box, a unit or an air device ends it there' : 'Click where the duct starts (on a duct, near an open end, or anywhere)');
    this.ws.refreshStates();
  },

  // ================================================================== FILL BETWEEN TWO ENDS (0.70.0, F2E)
  /**
   * Click an open end of duct, then another: duct between them (fill.js) - in line a straight or a jog, across one elbow,
   * else the fewest square turns round to it - at the first end's size. While the second is pointed at, the duct is
   * drawn as it will be. first: { run, which } to start from (an end picked). Backspace lets go of the first end.
   */
  startFill(first = null) {
    const ws = this.ws, job = this.job;
    if (!job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    this.endTool();
    // (an open or capped end: one that meets existing duct or runs on to another sheet stays as it is)
    const conns = this.connectorList().filter((c) => c.kind === 'end' && c.free && (c.what === 'open' || c.what === 'cap'));
    if (conns.length < 2) { toast('Fill Between Two Ends joins two open or capped ends: the takeoff does not have two', 'info', 3500); return; }
    const tool = { kind: 'fill', conns, a: null, b: null };
    if (first) tool.a = conns.find((c) => c.run === first.run && c.which === first.which) || null;
    const base = JSON.parse(JSON.stringify(job));
    let frame = 0, why = null;
    const say = (t) => this.app.updateHint(t);
    const endAt = (info) => this.connectorAt(info.x, info.y, conns.filter((c) => !tool.a || c.run !== tool.a.run), { px: 16 });
    const preview = () => {
      frame = 0;
      if (!tool.a || !tool.b) { ws.showJob(null); return; }
      const j = JSON.parse(JSON.stringify(base));
      const res = fillEnds(j, { run: tool.a.run, which: tool.a.which }, { run: tool.b.run, which: tool.b.which });
      why = res.ok ? null : res.why;
      if (res.ok) ws.showJob(j, { checks: false }); else ws.showJob(null);
      say(why ? `${why} (Esc stops)` : `${tool.a.run}'s ${tool.a.which} to ${tool.b.run}'s ${tool.b.which}: click to join them (Backspace: another first end, Esc stops)`);
    };
    const firstHint = () => say('Click an open end of duct (the orange ones), then the open end to join it to (Esc stops)');
    tool.move = (info) => {
      this.vp.dom.style.cursor = 'crosshair';
      const c = endAt(info);
      if (!tool.a) {
        this.clearDraw();
        if (c) { this.drawMark(c.at); say(`${c.run}'s ${c.which}: click it, then the open end to join it to (Esc stops)`); } else firstHint();
        this.drawConnectors();
        return;
      }
      if (c?.id !== tool.b?.id) {
        tool.b = c;
        why = null;
        this.drawConnectors();
        if (!c) { ws.showJob(null); say(`From ${tool.a.run}'s ${tool.a.which}: click the open end to join it to (Backspace: another first end, Esc stops)`); }
        else if (!frame) frame = requestAnimationFrame(preview);
      }
      this.clearDraw();
      this.drawMark(tool.a.at);
      if (tool.b) this.drawLine([tool.a.at, tool.b.at], { marks: false });
    };
    tool.click = (info) => {
      const c = endAt(info);
      if (!tool.a) {
        if (!c) { toast('Click an open end of duct (the orange rings)', 'info', 2000); return; }
        tool.a = c;
        tool.b = null;
        this.clearDraw();
        this.drawMark(c.at);
        this.drawConnectors();
        say(`From ${c.run}'s ${c.which}: click the open end to join it to (Backspace: another first end, Esc stops)`);
        return;
      }
      if (!c) { toast('Click the open end to join it to (an orange ring)', 'info', 2000); return; }
      const A = { run: tool.a.run, which: tool.a.which }, B = { run: c.run, which: c.which };
      this.endTool();
      this.apply(`Fill between ${A.run} and ${B.run}`, (j) => fillEnds(j, A, B), {
        picks: (res) => (res.made || []).map((id) => ({ key: `run:${id}`, ref: { run: id, kind: 'line' } })),
      });
    };
    tool.key = (e) => {
      if (e.key === 'Backspace' && tool.a) {
        tool.a = null; tool.b = null;
        if (frame) { cancelAnimationFrame(frame); frame = 0; }
        ws.showJob(null);
        this.clearDraw();
        this.drawConnectors();
        firstHint();
        return true;
      }
      return false;
    };
    tool.end = () => { if (frame) cancelAnimationFrame(frame); ws.showJob(null); };
    this.tool = tool;
    tool.hintText = tool.a ? `From ${tool.a.run}'s ${tool.a.which}: click the open end to join it to (Esc stops)` : 'Click an open end of duct (the orange ones), then the open end to join it to (Esc stops)';
    say(tool.hintText);
    this.ws.refreshStates();
    this.drawConnectors();
  },
};

