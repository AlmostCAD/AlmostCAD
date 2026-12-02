// JDuctCAM's own fitting list (pure, no DOM): every fitting its takeoff can name - the type, its name, shape, piece
// mark, the size fields a takeoff row fills and what its palette tile starts with - and the one way to turn sizes into
// a JDuctCAM job item (`itemFromRoles`, the port of JDuctCAM's takeoff_import.build_item: fields, then the tile's
// starting values, then the copied pairs). TAKEOFF, JD Takeoff and DESIGN use it for the fittings JDcad does not model
// itself (the gap2 families and the rest): a Type list on a picked piece, the accessories on a straight, DESIGN's
// JDuctCAM Fitting.
//
// The list is JDuctCAM's: a running JDuctCAM answers GET /api/fittings (setLiveFittings), and
// jductcam-fittings.json is the copy made with tools/jductcam-fittings.py for when it is not running. Names, size
// fields and tile starting values only - every allowance, notch and nest number stays in JDuctCAM's standards file.
import SNAPSHOT from './jductcam-fittings.json' with { type: 'json' };

let live = null;

/** The fittings now: the running JDuctCAM's list when it gave one, else the copy. */
export function fittingsList() {
  return live || SNAPSHOT.fittings;
}
/** Where the list came from: { from: 'live' | 'copy', version, count }. */
export function fittingsSource() {
  return { from: live ? 'live' : 'copy', version: live ? liveVersion : SNAPSHOT.version, count: fittingsList().length };
}
let liveVersion = '';
/** Take a running JDuctCAM's list (GET /api/fittings); a bad answer keeps what there was. -> true when taken. */
export function setLiveFittings(body) {
  const list = body?.fittings;
  const field = (x) => x && typeof x.role === 'string' && typeof x.key === 'string' && typeof x.label === 'string';
  const dflt = (x) => x && typeof x.key === 'string' && typeof x.label === 'string';
  const ok = (f) => f && typeof f.type === 'string' && typeof f.label === 'string' && Array.isArray(f.fields) && f.fields.every(field)
    && (f.defaults == null || (Array.isArray(f.defaults) && f.defaults.every(dflt))) && (f.copy == null || (Array.isArray(f.copy) && f.copy.every((c) => c && typeof c.from === 'string' && typeof c.to === 'string')));
  if (!Array.isArray(list) || !list.length || !list.every(ok)) return false;
  live = list;
  liveVersion = String(body.version || '');
  byType = null;
  return true;
}
/** Back to the copy (tests). */
export function resetFittings() { live = null; liveVersion = ''; byType = null; }

let byType = null;
// fittings AlmostCAD knows that AlmostCAM has no pattern for yet (a takeoff names them; the send says how they went):
// a rectangular branch's shoe tap - a 45-degree entry on the main's side, the shoe opening into the main's air
export const LOCAL_FITTINGS = [
  { type: 'rect_shoe_tap', label: 'Rect shoe tap (45° entry)', shape: 'rect', mark: '', local: true, fields: [{ role: 'w', key: 'fit.tap_width', label: 'Tap width', required: true }, { role: 'd', key: 'fit.tap_depth', label: 'Tap depth', required: true }], defaults: [], copy: [], words: ['rect shoe tap', 'rectangular shoe tap', '45 entry tap', 'shoe tap rect'], generic: [] },
];
/** One fitting's entry, or null. */
export function fittingSpec(type) {
  if (!byType) byType = new Map([...LOCAL_FITTINGS, ...fittingsList()].map((f) => [f.type, f]));
  return byType.get(type) || null;
}
export const fittingLabelOf = (type) => fittingSpec(type)?.label || String(type || '').replace(/_/g, ' ');

// keys the takeoff leaves to JDuctCAM's standards (its seam and connector rules)
const STANDARDS_KEYS = new Set(['seam', 'end_a', 'end_b', 'gauge', 'material']);
const getK = (item, key) => (key.startsWith('fit.') ? item.fit_params?.[key.slice(4)] : item[key]);
const setK = (item, key, v) => {
  if (key.startsWith('fit.')) (item.fit_params ||= {})[key.slice(4)] = v;
  else item[key] = v;
};
const hasK = (item, key) => getK(item, key) !== undefined;

/**
 * Sizes -> one JDuctCAM job item of `type`. roles: { w, d, l, dia, w2, d2, dia2, angle, offset, throat, str, bl }
 * (inches / degrees) for the fitting's own fields; params: { 'fit.x' | 'x': value } set before the tile's starting
 * values (they win); keepStandards: also take the tile's seam / connector starting values (JDCAD's TAKEOFF leaves
 * them to JDuctCAM's standards). Throws with the missing field's name.
 */
export function itemFromRoles(type, roles = {}, { params = {}, keepStandards = false, name = '' } = {}) {
  const spec = fittingSpec(type);
  if (!spec) throw new Error(`AlmostCAM has no fitting "${type}"`);
  const item = { type };
  // its own values first (a hole's diameter, a door's size...): the sizes the takeoff gives win over them
  for (const [k, v] of Object.entries(params || {})) {
    if (v == null || v === '' || !allowedParam(type, k)) continue;
    setK(item, k, v);
  }
  for (const f of spec.fields) {
    let v = roles[f.role];
    if (f.role === 'bl' && v == null && spec.bl_default !== null) v = spec.bl_default ?? 12;
    if (v == null || !Number.isFinite(Number(v))) {
      if (f.required && !hasK(item, f.key)) throw new Error(`${spec.label} needs its ${f.label.toLowerCase()}`);
      continue;
    }
    v = Number(v);
    const zeroOk = f.role === 'offset' || (spec.zero_ok || []).includes(f.role) || ((f.role === 'l' || f.role === 'bl') && spec.zero_auto);
    if (f.role !== 'angle' && (v < 0 || (v === 0 && !zeroOk))) {
      if (f.required) throw new Error(`${spec.label}: its ${f.label.toLowerCase()} must be more than zero`);
      continue;
    }
    if (f.role === 'angle' && !(v > 0 && v <= 180)) throw new Error(`${spec.label}: an angle of ${v}° is not between 0 and 180`);
    setK(item, f.key, v);
  }
  for (const d of spec.defaults || []) {
    if (hasK(item, d.key)) continue;
    if (!keepStandards && STANDARDS_KEYS.has(d.key)) continue;
    let v = d.value;
    if (typeof v === 'string' && v.startsWith('=')) {
      const src = v.slice(1);
      v = src === 'offset' ? item.fit_params?.offset : getK(item, src);
    }
    if (v == null) continue;
    setK(item, d.key, v);
  }
  for (const c of spec.copy || []) if (hasK(item, c.from)) setK(item, c.to, getK(item, c.from));
  // a collar diameter goes on the tile's collar faces
  const fp = item.fit_params;
  if (fp && fp.collar_dia != null) {
    const cd = fp.collar_dia;
    const faces = String(fp.collar_face || 'top').split('+');
    delete fp.collar_dia; delete fp.collar_face;
    fp.collars = faces.map((face) => ({ dia: cd, face, shape: 'round' }));
  }
  if (name) item.name = name;
  return item;
}

/**
 * May `key` be one of a fitting's own values (params)? Its tile's starting values (not a seam or a connector) and
 * the values of its JDuctCAM build (fit.*) - never its type, its sizes the takeoff fills, its count or its name.
 */
const FIXED_KEYS = new Set(['type', 'qty', 'piece', 'name', 'location', 'system', 'width', 'depth', 'length', 'diameter', 'width2', 'depth2', 'dia', 'construction', 'piece_construction', ...STANDARDS_KEYS]);
export function allowedParam(type, key) {
  if (typeof key !== 'string' || !/^(fit\.)?[a-z0-9_]{1,60}$/i.test(key) || FIXED_KEYS.has(key)) return false;
  const spec = fittingSpec(type);
  if (!spec) return BOUGHT[type] ? false : key.startsWith('fit.');
  if (key.startsWith('fit.')) return true;
  return (spec.defaults || []).some((d) => d.key === key);
}

/**
 * The fitting's own values a person may change (what its tile starts with, not a size the takeoff fills, not a
 * seam or connector): [{ key, label, value, kind: 'number' | 'text' }].
 */
export function extraFields(type, roles = null) {
  const spec = fittingSpec(type);
  if (!spec) return [];
  // a size field the piece does not fill (a cap's hole) is one of its own values too, when its tile starts it
  const filled = new Set(spec.fields.filter((f) => !roles || roles[f.role] != null).map((f) => f.key));
  const seen = new Set();
  const out = [];
  for (const d of spec.defaults || []) {
    if (filled.has(d.key) || STANDARDS_KEYS.has(d.key) || seen.has(d.key)) continue;
    if (typeof d.value === 'string' && d.value.startsWith('=')) continue;
    seen.add(d.key);
    out.push({ key: d.key, label: d.label, value: d.value, kind: typeof d.value === 'number' ? 'number' : 'text' });
  }
  return out;
}

// ───────────────────────────── what can stand where ─────────────────────────────
// The JDuctCAM fittings a takeoff piece can be made as, by what the piece is and its shape. The first of each list is
// what JDcad sends when nothing was picked. `base` is how TAKEOFF draws it (an elbow: radius or mitered).

export const ELBOW_TYPES = {
  rect: [
    { type: 'radius_elbow', base: 'radius' }, { type: 'elbow_sq_throat_heel', base: 'mitered' },
    { type: 'octagonal_elbow', base: 'radius' }, { type: 'radius_elbow_adj_back', base: 'radius' },
    { type: 'radius_elbow_angled_front', base: 'radius' }, { type: 'sq_elbow_angled_back', base: 'mitered' },
  ],
  round: [{ type: 'gore_elbow', base: 'radius' }],
  oval: [{ type: 'oval_elbow', base: 'radius' }],
};
/** Resizing transitions by the shapes of their two ends ('rect>round' and 'round>rect' list the same). */
export const TRANSITION_TYPES = {
  'rect>rect': ['transition_rect', 'radius_transition', 'transition_angled', 'transition_twisted', 'taper_unequal_ext'],
  'round>round': ['cone_reducer', 'ecc_cone_reducer', 'split_cone_holes'],
  'rect>round': ['square_to_round', 'ecc_square_to_round', 's2r_angled', 's2r_side_outlet', 's2r_shoed', 's2r_twisted_offset'],
  'oval>oval': ['oval_reducer', 'oval_reducer_offset'],
  'oval>round': ['oval_to_round', 'round_to_oval_offset', 'elliptical_reducer'],
  'rect>oval': ['rect_to_oval'],
};
/** One size stepping up or down. `two_elbows`: two elbows and the duct between them (no one JDuctCAM fitting). */
export const OFFSET_TYPES = {
  rect: ['transition_rect', 'offset_two_way', 'offset_pinwheel', 'ogee_offset'],
  round: ['gored_offset', 'two_elbows'],
  oval: ['oval_offset', 'two_elbows'],
};
export const CAP_TYPES = { rect: ['end_cap', 'cap_with_hole'], round: ['round_cap', 'round_cap_hole'], oval: ['oval_cap'] };
/** A round branch's collar on its main (round main / flat side of a rect or oval main). */
export const COLLAR_TYPES = { round: ['round_collar', 'tangential_saddle', 'helix_outlet', 'shoe_tap'], flat: ['round_collar', 'shoe_tap'] };
/** What goes in a straight (TAKEOFF's Add Accessory, JD Takeoff's damper marks; 0.30: couplings, flex connectors,
 * multi taps, rising branches and perforated trays too - a piece of the straight with its own values). */
// (round 7: the legends' and shop drawings' bought dampers and attenuators - smoke, combination fire/smoke, motorized
// at an outside air intake, sound attenuators - each its own kind, not "another damper")
// (round 7: a duct-mounted heating coil - the drawings' HC-1 in a rooftop unit's supply - and an electric duct heater:
// bought, set in the duct by the shop, the duct transitioned to their face)
const BOUGHT_IN_LINE = ['fire_damper', 'smoke_damper', 'fire_smoke_damper', 'backdraft_damper', 'motorized_damper', 'sound_attenuator', 'access_door', 'duct_coil', 'duct_heater'];
export const ACCESSORY_TYPES = {
  rect: ['damper_sleeve_rect', 'damper_box_rect', 'straight_access_door', 'straight_splitter', ...BOUGHT_IN_LINE, 'flex_section', 'rect_multi_tap', 'trunking_rising_branch', 'tray_holes', 'double_offset'],
  round: ['round_damper', 'saddle_access_panel', ...BOUGHT_IN_LINE, 'round_coupling', 'round_multi_tap', 'reducer_tap'],
  oval: ['oval_damper', ...BOUGHT_IN_LINE],
};
/** What a duct's end can be made as (0.30): its cap, or a fitting that ends it - a boot, a plenum or grille box, a hood,
 * a screen or a wall plate. Stored as the end's cap with its type (a cap in the takeoff's model). */
export const END_TYPES = {
  rect: ['end_cap', 'cap_with_hole', 'boot_rect', 'curb', 'curb_adapter', 'plenum_box', 'grille_box', 'filter_box', 'slotted_plenum', 'skip_box', 'pyramid_hood', 'canopy_hood', 'twin_roof_hood', 'cowl_rect', 'weather_skirt', 'screen_frame', 'branch_plate'],
  round: ['round_cap', 'round_cap_hole', 'plenum_box', 'grille_box', 'filter_box', 'slotted_plenum', 'box_on_round', 'tap_plate'],
  oval: ['oval_cap'],
};
/** Elbows whose two ends are different sizes (the size after them is the next duct's): no transition is made there. */
export const REDUCING_ELBOWS = new Set(['reducing_elbow', 'drop_cheek_elbow', 'reducing_gore_elbow', 'offset_reducing_bend', 'reducing_oval_elbow']);
export const REDUCING_ELBOW_TYPES = { rect: ['reducing_elbow', 'drop_cheek_elbow'], round: ['reducing_gore_elbow', 'offset_reducing_bend'], oval: ['reducing_oval_elbow'] };
/**
 * Where ducts meet at a tee (0.30), by what the junction is and the main's shape: a branch off a main that carries on
 * (tee; at 45° or less a y), four ducts (cross), a trunk splitting into two legs (split) or three (split3).
 */
export const TEE_TYPES = {
  tee: { rect: ['tee_rect', 'radius_tee', 'offset_tee_rect'], round: ['round_tee', 'conical_tee'], oval: ['oval_tee'] },
  y: { rect: ['rect_y_branch', 'tee_rect'], round: ['round_lateral', 'round_y_branch', 'round_tee'], oval: ['oval_y_branch', 'oval_tee'] },
  cross: { rect: ['cross_rect'], round: ['round_cross'], oval: ['oval_cross'] },
  split: { rect: ['rect_y_branch', 'rect_pants'], round: ['round_y_branch'], oval: ['oval_y_branch', 'oval_to_round_breeches'] },
  split3: { rect: ['rect_three_way'], round: ['round_three_way'], oval: [] },
};
/** A branch's collar or tap on its main, by the branch's shape and the main's (round / flat: a rect or oval side). */
export function tapTypes(branch, main) {
  const b = shapeKey(branch), m = shapeKey(main);
  if (b === 'round') return m === 'round' ? ['round_collar', 'tangential_saddle', 'helix_outlet', 'shoe_tap'] : m === 'oval' ? ['oval_tap', 'round_collar', 'oval_shoe', 'shoe_tap'] : ['round_collar', 'shoe_tap'];
  if (b === 'oval') return m === 'round' ? ['oval_branch_on_round'] : m === 'rect' ? ['oval_tap_rect'] : [];
  return m === 'rect' ? ['rect_tap', 'rect_shoe_tap'] : [];
}
/** Accessories bought, not cut: listed with the job, never a JDuctCAM item. */
export const BOUGHT = {
  fire_damper: { label: 'Fire damper', mark: 'FD' },
  smoke_damper: { label: 'Smoke damper', mark: 'SD' },
  fire_smoke_damper: { label: 'Combination fire / smoke damper', mark: 'FSD' },
  backdraft_damper: { label: 'Backdraft damper', mark: 'BDD' },
  motorized_damper: { label: 'Motorized damper', mark: 'MOD' },
  sound_attenuator: { label: 'Sound attenuator', mark: 'ATT' },
  access_door: { label: 'Access door (bought)', mark: 'AD' },
  duct_coil: { label: 'Duct coil (bought)', mark: 'HC' },
  duct_heater: { label: 'Electric duct heater (bought)', mark: 'EDH' },
};
export const accessoryLabel = (type) => BOUGHT[type]?.label || fittingLabelOf(type);
/** What kind of accessory a type is, in shop words: 'damper' | 'door' | 'splitter' | 'fire' (fire, smoke, both) | 'backdraft' |
 * 'motorized' | 'attenuator' | 'coil' (a duct coil or heater) | 'coupling' | 'other'. */
export function accessoryKind(type) {
  if (type === 'fire_damper' || type === 'smoke_damper' || type === 'fire_smoke_damper') return 'fire';
  if (type === 'backdraft_damper') return 'backdraft';
  if (type === 'motorized_damper') return 'motorized';
  if (type === 'sound_attenuator') return 'attenuator';
  if (type === 'duct_coil' || type === 'duct_heater') return 'coil';
  if (/damper/.test(type)) return 'damper';
  if (/door|access/.test(type)) return 'door';
  if (/splitter/.test(type)) return 'splitter';
  if (/coupling|flex/.test(type)) return 'coupling';
  return 'other';
}
const shapeKey = (s) => (s?.shape === 'round' ? 'round' : s?.shape === 'oval' ? 'oval' : 'rect');
export function transitionKey(a, b) {
  const x = shapeKey(a), y = shapeKey(b);
  const pair = [x, y].sort((p, q) => ['rect', 'oval', 'round'].indexOf(p) - ['rect', 'oval', 'round'].indexOf(q));
  return `${pair[0]}>${pair[1]}`;
}
/** Only the types JDuctCAM has now (a JDuctCAM without the gap2 fittings lists fewer). */
export const known = (types) => types.filter((t) => t === 'two_elbows' || t === 'jog_one' || BOUGHT[t] || fittingSpec(t));
export { shapeKey };
