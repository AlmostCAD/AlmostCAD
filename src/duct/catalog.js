// Duct fitting catalog (no DOM): the fittings JDCAD models, their dialog fields and defaults, the shop vocabulary
// shared with JDuctCAM (connector / seam / material keys and labels), the one slip/drive side rule, gauge thickness,
// the local geometry spec the kernel builds, and the JDuctCAM job item each fitting posts.
//
// JDuctCAM is the cutting program: every allowance, notch, seam and nest number lives in ITS standards file. JDCAD only
// carries the takeoff fields (sizes, connectors, seam, gauge, material, construction) in JDuctCAM's own item format, so a
// job modelled here can be cut there without retyping. The field mapping below mirrors JDuctCAM's ui apiItem() payload.
import STD from './standards.json' with { type: 'json' };
import SHEET from '../sheet/standards.json' with { type: 'json' };

export { STD as DUCT_STANDARDS };

const DEG = Math.PI / 180;

// ------------------------------------------------------------------ shop vocabulary (JDuctCAM keys + labels)
/** End connector classes, JDuctCAM keys (ui mapConn). */
export const CONNECTORS = [
  { key: 's_and_drive', label: 'Slip & Drive' }, { key: 'tdc', label: 'TDC' }, { key: 'tdf', label: 'TDF' },
  { key: 'ductmate', label: 'Ductmate' }, { key: 'pocket_2', label: '2" Pocket' }, { key: 'pocket_lock', label: 'Pocket Lock' },
  { key: 'bar_slip', label: 'Bar Slip' }, { key: 'hammer_lock', label: 'Hammer Lock' }, { key: 'clinch_lock', label: 'Clinch Lock' },
  { key: 'hem_half', label: '1/2" Hem' }, { key: 'edge_3_4', label: '3/4" Edge' }, { key: 'flange_out', label: 'Flange out' },
  { key: 'flange_in', label: 'Flange in' }, { key: 'raw', label: 'Raw' },
];
/** Longitudinal seams, JDuctCAM keys (ui mapLock). */
export const SEAMS = [
  { key: 'pittsburgh', label: 'Pittsburgh' }, { key: 'lg_pittsburgh', label: 'Large Pittsburgh' },
  { key: 'button_punch', label: 'Button punch snaplock' }, { key: 'butt_weld', label: 'Butt weld' }, { key: 'grooved', label: 'Grooved' },
  { key: 'lap_weld', label: 'Lap weld' }, { key: 'sq2r_half_lap', label: '1/2" Lap (sq2r)' },
];
/** Straight duct construction (JDuctCAM `construction`). */
export const CONSTRUCTIONS = [
  { key: 'two_L', label: 'Two L pieces' }, { key: 'one_piece', label: 'One-piece wrap' }, { key: 'pinwheel', label: 'Pinwheel (4 broke panels)' },
];
/** Transition / offset piece construction (JDuctCAM `piece_construction`); '' = JDuctCAM's default for the shape. */
export const TRANSITION_PIECES = [
  { key: 'four_panel_pitts', label: '4 panels (tab + pocket)' }, { key: 'panels_cheeks', label: 'Panels + cheeks' },
  { key: 'wrap_breaks', label: 'Wrap w/ breaks' }, { key: 'four_piece', label: '4 panels (book)' },
];
export const DRIVE_ON = [{ key: 'auto', label: 'Auto (shorter side)' }, { key: 'width', label: 'Width sides' }, { key: 'depth', label: 'Depth sides' }];
export const MATERIALS = Object.entries(STD.materials).map(([key, m]) => ({ key, label: m.label }));

export const connLabel = (k) => CONNECTORS.find((c) => c.key === k)?.label || k || 'Raw';
export const seamLabel = (k) => SEAMS.find((c) => c.key === k)?.label || k || '';
export const materialLabel = (k) => STD.materials[k]?.label || k || '';
/** Connector ends that draw a standing flange in 3D (display height in standards.display.flange or the fitting's depth). */
export const FLANGED = new Set(['tdc', 'tdf', 'ductmate', 'flange_out', 'flange_in']);

// ------------------------------------------------------------------ gauge / thickness
/** [[gauge, thickness]] for a material (galvanized / stainless / aluminum from the sheet metal tables). */
export function gaugeTable(material) {
  const m = STD.materials[material] || STD.materials.galvanized;
  if (m.gauges) return m.gauges;
  return SHEET.materials.find((x) => x.id === m.sheet)?.gauges || [];
}
/** Wall thickness of a gauge in a material (inches); falls back to the nearest listed gauge. */
export function gaugeT(material, gauge) {
  const tab = gaugeTable(material);
  const hit = tab.find(([g]) => String(g) === String(gauge));
  if (hit) return hit[1];
  const n = Number(gauge);
  let best = tab[0];
  for (const row of tab) if (Math.abs(Number(row[0]) - n) < Math.abs(Number(best[0]) - n)) best = row;
  return best ? best[1] : 0.0276;
}
export const densityOf = (material) => STD.materials[material]?.density ?? 0.2836;

// ------------------------------------------------------------------ slip / drive side (port of ductlib/drive_side.py)
/**
 * Which pair of sides takes the drives: the shop rule JDuctCAM encodes in ductlib/drive_side.py (resolve_drive_on).
 * auto = the SHORTER side drives (the longer side is the slip side); a square opening drives on the depth sides (the
 * throat & heel of an elbow). 'width' | 'depth' force it. Returns 'width' | 'depth'.
 */
export function resolveDriveOn(choice, width, depth) {
  const c = String(choice || 'auto').trim().toLowerCase();
  if (c === 'width' || c === 'depth') return c;
  if (c !== 'auto') throw new Error(`Drive on must be auto, width or depth (got ${choice})`);
  const w = Number(width) || 0, d = Number(depth) || 0;
  if (d < w) return 'depth';
  if (w < d) return 'width';
  return 'depth';
}

// ------------------------------------------------------------------ the fittings
const len = (k, label, def) => ({ k, label, def, kind: 'length' });
const ang = (k, label, def) => ({ k, label, def, kind: 'angle' });
const cnt = (k, label, def) => ({ k, label, def, kind: 'count' });

/**
 * Fittings JDCAD models. api = JDuctCAM item type; geom = kernel geometry builder; family rect | round; ends = the
 * openings that take a connector choice; elbow = the dialog offers Turn instead of Rotate; tap = placed on a face.
 */
export const FITTINGS = {
  straight: {
    label: 'Straight Duct', short: 'Straight', icon: 'duct-straight', family: 'rect', api: 'straight_rect',
    fields: [len('W', 'Width', '20 in'), len('D', 'Depth', '12 in'), len('L', 'Length', '48 in')], ends: ['a', 'b'], construction: true,
  },
  radiusElbow: {
    label: 'Radius Elbow', short: 'Elbow', icon: 'duct-elbow-radius', family: 'rect', api: 'radius_elbow', elbow: true, vanes: true,
    fields: [len('W', 'Width (in turn)', '12 in'), len('D', 'Depth', '8 in'), len('throat', 'Throat Radius', '4 in'), ang('angle', 'Angle', '90 deg'),
      len('leg', 'Straight Legs', '0 in')],
    ends: ['a', 'b'],
  },
  sqThroatElbow: {
    label: 'Square Throat Elbow', short: 'Sq Throat Elbow', icon: 'duct-elbow-radius', family: 'rect', api: 'radius_elbow', elbow: true, vanes: true,
    fields: [len('W', 'Width (in turn)', '12 in'), len('D', 'Depth', '8 in'), ang('angle', 'Angle', '90 deg'), len('leg', 'Straight Legs', '0 in')],
    ends: ['a', 'b'],
  },
  sqElbow: {
    label: 'Square Throat & Heel Elbow', short: 'Sq Elbow', icon: 'duct-elbow-square', family: 'rect', api: 'elbow_sq_throat_heel', elbow: true, vanes: true,
    fields: [len('W', 'W1 (opening A)', '16 in'), len('D', 'Depth', '10 in'), len('W2', 'W2 (opening B)', '16 in'), len('legA', 'Throat Leg A', '6 in'),
      len('legB', 'Throat Leg B', '6 in'), ang('angle', 'Angle', '90 deg')],
    ends: ['a', 'b'],
  },
  transition: {
    label: 'Transition / Offset', short: 'Transition', icon: 'duct-transition', family: 'rect', api: 'transition_rect', pieces: true,
    fields: [len('W', 'Width A', '20 in'), len('D', 'Depth A', '12 in'), len('W2', 'Width B', '14 in'), len('D2', 'Depth B', '8 in'), len('L', 'Length', '12 in'),
      len('ox', 'Offset X (width)', '0 in'), len('oy', 'Offset Y (depth)', '0 in')],
    ends: ['a', 'b'],
  },
  boot: {
    label: 'Boot', short: 'Boot', icon: 'duct-boot', family: 'rect', api: 'boot_rect',
    fields: [len('W1', 'W1 (base wide)', '13 in'), len('D1', 'D1 (base back)', '6 in'), len('W2', 'W2 (collar wide)', '8 in'), len('D2', 'D2 (collar back)', '6 in'),
      len('L', 'L (height)', '12 in'), len('str', 'STR (straight collar)', '6 in')],
    ends: ['a', 'b'], endA: 'flange_out', endB: 's_and_drive', seam: 'lg_pittsburgh',
  },
  sqToRound: {
    label: 'Square to Round', short: 'Sq to Round', icon: 'duct-sq2round', family: 'rect', api: 'square_to_round', seamOn: true,
    fields: [len('W', 'Base Width', '20 in'), len('D', 'Base Depth', '12 in'), len('dia', 'Round Dia', '12 in'), len('L', 'Height', '12 in'),
      len('ox', 'Round Offset X', '0 in'), len('oy', 'Round Offset Y', '0 in')],
    ends: ['a', 'b'], endB: 'raw', seam: 'sq2r_half_lap', roundEnds: ['b'],
  },
  tee: {
    label: 'Rect Tee', short: 'Tee', icon: 'duct-tee', family: 'rect', api: 'tee_rect',
    fields: [len('W', 'Run Width', '20 in'), len('D', 'Depth', '12 in'), len('L', 'Trunk Length', '24 in'), len('bw', 'Branch Width (along run)', '10 in'),
      len('bh', 'Branch Height (0 = full depth)', '0 in'), len('bl', 'Branch Length', '12 in')],
    ends: ['a', 'b', 'c'],
  },
  cross: {
    label: 'Rect Cross', short: 'Cross', icon: 'duct-tee', family: 'rect', api: 'cross_rect',
    fields: [len('W', 'Run Width', '20 in'), len('D', 'Depth', '12 in'), len('L', 'Trunk Length', '24 in'), len('bw', 'Branch Width (along run)', '10 in'),
      len('bh', 'Branch Height (0 = full depth)', '0 in'), len('bl', 'Branch Length', '12 in')],
    ends: ['a', 'b', 'c', 'd'],
  },
  tap: {
    label: 'Rect Tap Collar', short: 'Tap', icon: 'duct-tap', family: 'rect', api: 'rect_tap', tap: true,
    fields: [len('W', 'Tap Width', '10 in'), len('D', 'Tap Depth', '6 in'), len('L', 'Insertion Depth', '2 in')],
    ends: ['b'], endB: 's_and_drive',
  },
  endCap: {
    label: 'End Cap', short: 'End Cap', icon: 'duct-straight', family: 'rect', api: 'end_cap',
    fields: [len('W', 'Width', '20 in'), len('D', 'Depth', '12 in'), len('L', 'Collar', '2 in')], ends: ['a'],
  },
  roundStraight: {
    label: 'Round Duct', short: 'Round', icon: 'duct-round-straight', family: 'round', api: 'straight_round',
    fields: [len('dia', 'Diameter', '12 in'), len('L', 'Length', '48 in')], ends: ['a', 'b'], seam: 'butt_weld',
  },
  goreElbow: {
    label: 'Gored Elbow', short: 'Gored Elbow', icon: 'duct-round-elbow', family: 'round', api: 'gore_elbow', elbow: true,
    fields: [len('dia', 'Diameter', '12 in'), ang('angle', 'Sweep', '90 deg'), cnt('gores', 'Gores', '5'), len('throat', 'Throat Radius', '6 in')],
    ends: ['a', 'b'],
  },
  reducer: {
    label: 'Round Reducer', short: 'Reducer', icon: 'duct-reducer', family: 'round', api: 'cone_reducer', ecc: true,
    fields: [len('dia', 'Large Dia (A)', '14 in'), len('dia2', 'Small Dia (B)', '10 in'), len('L', 'Length', '8 in')], ends: ['a', 'b'],
  },
  roundTee: {
    label: 'Round Tee', short: 'Round Tee', icon: 'duct-wye', family: 'round', api: 'round_tee', branch: true,
    fields: [len('dia2', 'Main Dia', '14 in'), len('dia', 'Branch Dia', '8 in'), len('L', 'Main Length (0 = auto)', '0 in'),
      len('bl', 'Branch Length (0 = auto)', '0 in')],
    ends: ['a', 'b', 'c'],
  },
  lateral: {
    label: 'Round Lateral', short: 'Lateral', icon: 'duct-wye', family: 'round', api: 'round_lateral', branch: true,
    fields: [len('dia2', 'Main Dia', '14 in'), len('dia', 'Branch Dia', '8 in'), ang('angle', 'Branch Angle', '45 deg'),
      len('L', 'Main Length (0 = auto)', '0 in'), len('bl', 'Branch Length (0 = auto)', '0 in')],
    ends: ['a', 'b', 'c'],
  },
  roundCross: {
    label: 'Round Cross', short: 'Round Cross', icon: 'duct-wye', family: 'round', api: 'round_cross', branch: true,
    fields: [len('dia2', 'Main Dia', '14 in'), len('dia', 'Branch Dia', '8 in'), len('L', 'Main Length (0 = auto)', '0 in'),
      len('bl', 'Branch Length (0 = auto)', '0 in')],
    ends: ['a', 'b', 'c', 'd'],
  },
  roundCap: {
    label: 'Round End Cap', short: 'Round Cap', icon: 'duct-round-straight', family: 'round', api: 'round_cap',
    fields: [len('dia', 'Diameter', '12 in')], ends: ['a'],
  },
};

/** Opening names like JDuctCAM: SIDE A / SIDE B, branches C / D. */
export const END_NAMES = { a: 'Side A', b: 'Side B', c: 'Branch', d: 'Branch 2' };

/** Starting options for a new fitting of a kind (catalog presets over the neutral defaults, then the user's last choices). */
export function fittingDefaults(fit, prefs = {}) {
  const def = FITTINGS[fit];
  const d = STD.defaults;
  const round = def.family === 'round';
  const endDef = round ? d.roundEnd : d.rectEnd;
  const last = (prefs.ductLast || {})[def.family] || {};
  const o = {
    gauge: last.gauge || d.gauge, material: last.material || d.material,
    seam: def.seam || last.seam || (round ? d.roundSeam : d.rectSeam),
    driveOn: 'auto', construction: 'two_L', pieces: '', eccentric: false, vanes: 0, qty: 1,
    flangeA: d.flangeDepth, flangeB: d.flangeDepth,
  };
  for (const id of def.ends) {
    const key = `end${id.toUpperCase()}`;
    const roundEnd = round || (def.roundEnds || []).includes(id);
    o[key] = (id === 'a' && def.endA) || (id === 'b' && def.endB) || (roundEnd ? d.roundEnd : last[key] || endDef);
  }
  return o;
}

// ------------------------------------------------------------------ round branch auto sizes (JDuctCAM round_branch.Junction)
/**
 * Saddle of a round branch on a round main (both inside diameters): branch axis b = (sin a, 0, cos a) through
 * (0, e, 0); each generator (p along u1 = (cos a, 0, -sin a), q along y) runs t = (X - p cos a) / sin a to the main
 * wall X = sqrt(Rm^2 - Y^2), z = -p sin a + t cos a. Returns {tmin, tmax, zlo, zhi}.
 */
export function branchSaddle(mainDia, branchDia, angleDeg = 90, offset = 0, n = 720) {
  const Rm = mainDia / 2, rb = branchDia / 2;
  const a = angleDeg * DEG, sa = Math.sin(a), ca = Math.cos(a);
  let tmin = Infinity, tmax = -Infinity, zlo = Infinity, zhi = -Infinity;
  for (let i = 0; i < n; i++) {
    const phi = (2 * Math.PI * i) / n;
    const p = rb * Math.cos(phi), Y = offset + rb * Math.sin(phi);
    const X = Math.sqrt(Math.max(Rm * Rm - Y * Y, 0));
    const t = (X - p * ca) / sa;
    const z = -p * sa + t * ca;
    tmin = Math.min(tmin, t); tmax = Math.max(tmax, t); zlo = Math.min(zlo, z); zhi = Math.max(zhi, z);
  }
  return { tmin, tmax, zlo, zhi };
}

/** Main length / branch station / branch length of a round tee, lateral or cross, 0 = auto like JDuctCAM. */
export function roundBranchLayout(fit, v) {
  const rb = STD.round_branch;
  const angle = fit === 'lateral' ? v.angle : 90;
  const cross = fit === 'roundCross';
  const s = branchSaddle(v.dia2, v.dia, angle, 0);
  const zlo = s.zlo, zhi = s.zhi; // a cross mirrors the same saddle on the far side
  const L = v.L > 0 ? v.L : (zhi - zlo) + 2 * rb.main_margin;
  const zb = L / 2 - (zlo + zhi) / 2;
  const bl = v.bl > 0 ? v.bl : s.tmax + rb.branch_straight;
  return { L, zb, bl, angle, cross, saddle: s };
}

// ------------------------------------------------------------------ geometry spec (kernel, local frame)
/** Kernel geometry spec for a fitting: v = numeric field values, o = options, T = wall thickness. */
export function geomSpec(fit, v, o, T) {
  switch (fit) {
    case 'straight': return { type: 'straight_rect', T, W: v.W, D: v.D, L: v.L };
    case 'radiusElbow': return { type: 'radius_elbow', T, W: v.W, D: v.D, throat: v.throat, angle: v.angle, leg: v.leg || 0 };
    case 'sqThroatElbow': return { type: 'radius_elbow', T, W: v.W, D: v.D, throat: 0, angle: v.angle, leg: v.leg || 0 };
    case 'sqElbow': return { type: 'elbow_sq_throat_heel', T, W1: v.W, D: v.D, W2: v.W2, legA: v.legA, legB: v.legB, angle: v.angle };
    case 'transition': return { type: 'transition_rect', T, W: v.W, D: v.D, W2: v.W2, D2: v.D2, L: v.L, ox: v.ox || 0, oy: v.oy || 0 };
    // JDuctCAM's boot frame: width = the flat back (D1 -> D2), depth = W1 -> W2 with the back held flat
    case 'boot': return { type: 'boot_rect', T, W: v.D1, D: v.W1, W2: v.D2, D2: v.W2, L: v.L, str: v.str || 0 };
    case 'sqToRound': return { type: 'square_to_round', T, W: v.W, D: v.D, dia: v.dia, L: v.L, ox: v.ox || 0, oy: v.oy || 0 };
    case 'tee': case 'cross': {
      const bh = v.bh > 0 ? v.bh : v.D;
      return { type: fit === 'tee' ? 'tee_rect' : 'cross_rect', T, W: v.W, D: v.D, L: v.L, bw: v.bw, bh, bl: v.bl, zb: v.L / 2 };
    }
    case 'tap': return { type: 'rect_tap', T, W: v.W, D: v.D, L: v.L, flange: 1 };
    case 'endCap': return { type: 'end_cap', T, W: v.W, D: v.D, L: v.L };
    case 'roundStraight': return { type: 'straight_round', T, dia: v.dia, L: v.L };
    case 'goreElbow': return { type: 'gore_elbow', T, dia: v.dia, angle: v.angle, pieces: Math.round(v.gores), throat: v.throat };
    case 'reducer': return { type: 'cone_reducer', T, dia: v.dia, dia2: v.dia2, L: v.L, ox: 0, oy: o.eccentric ? -(v.dia - v.dia2) / 2 : 0 };
    case 'roundTee': case 'lateral': case 'roundCross': {
      const lay = roundBranchLayout(fit, v);
      return { type: 'round_branch', T, dia2: v.dia2, dia: v.dia, L: lay.L, zb: lay.zb, angle: lay.angle, bl: lay.bl, offset: 0, cross: lay.cross };
    }
    case 'roundCap': return { type: 'round_cap', T, dia: v.dia, L: 1 };
    default: throw new Error(`Unknown duct fitting ${fit}`);
  }
}

// ------------------------------------------------------------------ JDuctCAM job item
const r4 = (x) => Math.round(x * 1e4) / 1e4;
/** The generic fit_params block JDuctCAM's takeoff posts for every non-straight tile (its FDV defaults). */
const genericFit = (v) => ({ dia: r4(v.dia ?? 12), dia2: r4(v.dia2 ?? 8), throat: r4(v.throat ?? 4), angle: r4(v.angle ?? 90), gores: Math.round(v.gores ?? 5) });

/** JDuctCAM item type of a fitting (eccentric variants pick their own type). */
export function apiType(fit, v, o) {
  const def = FITTINGS[fit];
  if (fit === 'sqToRound' && (Math.abs(v.ox || 0) > 1e-9 || Math.abs(v.oy || 0) > 1e-9)) return 'ecc_square_to_round';
  if (fit === 'reducer' && o.eccentric) return 'ecc_cone_reducer';
  if (fit === 'lateral') return 'round_lateral';
  return def.api;
}

/**
 * The JDuctCAM job item for a fitting (same fields and fallbacks as JDuctCAM's takeoff payload), so the job can be
 * previewed, flat-patterned and cut by JDuctCAM: {type, name, width, depth, length, ..., fit_params}.
 */
export function jductcamItem(fit, v, o, name = '') {
  const def = FITTINGS[fit];
  const type = apiType(fit, v, o);
  const round = def.family === 'round';
  const mat = o.material || 'galvanized';
  const item = {
    type, name: String(name || def.short),
    qty: Math.max(1, Math.round(o.qty || 1)), gauge: String(o.gauge || '24'),
    seam: o.seam || (round ? 'grooved' : 'pittsburgh'),
    end_a: o.endA || 'raw', end_b: o.endB || 'raw',
    construction: o.construction || 'two_L', drive_on: o.driveOn || 'auto', bend_model: 'none',
    material: mat, gauge_table: (STD.materials[mat]?.label || 'Galvanized').toUpperCase(),
    liner: o.liner || 'No Liner', special: o.special || '',
  };
  if (o.endA === 'flange_out' || o.endA === 'flange_in') item.end_a_flange = r4(o.flangeA || 1);
  if (o.endB === 'flange_out' || o.endB === 'flange_in') item.end_b_flange = r4(o.flangeB || 1);
  const put = (k, x) => { item[k] = r4(x); };
  switch (fit) {
    case 'straight': put('width', v.W); put('depth', v.D); put('length', v.L); break;
    case 'radiusElbow': case 'sqThroatElbow': {
      put('width', v.W); put('depth', v.D); put('length', 0);
      const throat = fit === 'sqThroatElbow' ? 0 : v.throat;
      item.fit_params = { ...genericFit({ ...v, throat }), ...(v.leg > 0 ? { throat_leg: r4(v.leg) } : {}) };
      break;
    }
    case 'sqElbow':
      put('width', v.W); put('depth', v.D); put('length', 0);
      item.fit_params = { ...genericFit({ ...v, throat: 0, angle: 90 }), throat_vertical: r4(v.legA), throat_horizontal: r4(v.legB),
        upper_width: r4(v.W2), angle_deg: Math.min(90, Math.max(15, v.angle)) };
      break;
    case 'transition':
      put('width', v.W); put('depth', v.D); put('length', v.L); put('width2', v.W2); put('depth2', v.D2);
      put('offset_x', v.ox || 0); put('offset_y', v.oy || 0);
      item.piece_construction = o.pieces || 'four_panel_pitts';
      break;
    case 'boot':
      put('width', v.D1); put('depth', v.W1); put('width2', v.D2); put('depth2', v.W2); put('length', v.L); put('offset_x', 0);
      item.piece_construction = (v.str || 0) > 0 ? 'two_piece_u_str' : 'two_piece_u_scoop';
      item.fit_params = { straight: r4(v.str || 0) };
      break;
    case 'sqToRound':
      put('width', v.W); put('depth', v.D); put('length', v.L); put('diameter', v.dia);
      item.fit_params = { ...genericFit(v), ...(type === 'ecc_square_to_round' ? { offset_x: r4(v.ox || 0), offset_y: r4(v.oy || 0) } : {}),
        ...(o.seamOn && o.seamOn !== 'depth' ? { seam_on: o.seamOn } : {}) };
      break;
    case 'tee': case 'cross':
      put('width', v.W); put('depth', v.D); put('length', v.L);
      item.fit_params = { ...genericFit(v), branch_width: r4(v.bh > 0 ? v.bh : v.D), branch_depth: r4(v.bw), branch_length: r4(v.bl), branch_face: 'depth1' };
      break;
    case 'tap':
      put('width', v.W); put('depth', v.D); put('length', v.L);
      item.fit_params = { ...genericFit(v), tap_width: r4(v.W), tap_depth: r4(v.D), insertion_depth: r4(v.L) };
      break;
    case 'endCap': put('width', v.W); put('depth', v.D); put('length', v.L); break;
    case 'roundStraight':
      put('width', v.dia); put('depth', v.dia); put('length', v.L); put('diameter', v.dia); item.fit_params = genericFit(v); break;
    case 'goreElbow':
      put('width', v.dia); put('depth', v.dia); put('length', 0); put('diameter', v.dia);
      item.fit_params = { ...genericFit(v), pieces: Math.round(v.gores) };
      break;
    case 'reducer':
      put('width', v.dia); put('depth', v.dia); put('length', v.L); put('diameter', v.dia); item.fit_params = genericFit(v); break;
    case 'roundTee': case 'lateral': case 'roundCross':
      put('width', v.dia2); put('depth', v.dia2); put('length', v.L || 0); put('diameter', v.dia);
      item.fit_params = { ...genericFit({ ...v, angle: fit === 'lateral' ? v.angle : 90 }), branch_length: r4(v.bl || 0) };
      break;
    case 'roundCap':
      put('width', v.dia); put('depth', v.dia); put('length', 0); put('diameter', v.dia); item.fit_params = genericFit(v); break;
    default: throw new Error(`Unknown duct fitting ${fit}`);
  }
  // a tee's or a cross's Branch connector: AlmostCAM's fit_params.branch_end (round 7: the dialog asked for it and it
  // was never sent - AlmostCAM made every branch its own default)
  // (a flanged branch's depth stays AlmostCAM's standard: the dialog asks none)
  if (def.ends.includes('c') && o.endC) item.fit_params = { ...(item.fit_params || {}), branch_end: o.endC };
  // round work carries no slip / drive pair
  if (round) delete item.drive_on;
  return item;
}

// ------------------------------------------------------------------ text
const fr = (x) => {
  const n16 = Math.round(x * 16);
  if (Math.abs(n16 / 16 - x) > 1e-6) return String(+x.toFixed(3));
  const whole = Math.floor(n16 / 16); let num = n16 % 16, den = 16;
  while (num && num % 2 === 0) { num /= 2; den /= 2; }
  return num ? (whole ? `${whole} ${num}/${den}` : `${num}/${den}`) : String(whole);
};
/** Shop-style size text of a fitting: "20x12", "20x12 > 14x8", "12 dia", "14 > 10", "8 on 14". */
export function sizeText(fit, v) {
  switch (fit) {
    case 'transition': return `${fr(v.W)}x${fr(v.D)} > ${fr(v.W2)}x${fr(v.D2)}`;
    case 'boot': return `${fr(v.W1)}x${fr(v.D1)} > ${fr(v.W2)}x${fr(v.D2)}`;
    case 'sqElbow': return Math.abs(v.W - v.W2) < 1e-9 ? `${fr(v.W)}x${fr(v.D)}` : `${fr(v.W)}x${fr(v.D)} > ${fr(v.W2)}x${fr(v.D)}`;
    case 'sqToRound': return `${fr(v.W)}x${fr(v.D)} > ${fr(v.dia)} dia`;
    case 'tee': case 'cross': return `${fr(v.W)}x${fr(v.D)} / ${fr(v.bw)}x${fr(v.bh > 0 ? v.bh : v.D)}`;
    case 'roundStraight': case 'goreElbow': case 'roundCap': return `${fr(v.dia)} dia`;
    case 'reducer': return `${fr(v.dia)} > ${fr(v.dia2)}`;
    case 'roundTee': case 'lateral': case 'roundCross': return `${fr(v.dia)} on ${fr(v.dia2)}`;
    default: return `${fr(v.W)}x${fr(v.D)}`;
  }
}
/** Body / list label: "Elbow 12x8", "Straight 20x12". */
export const fittingLabel = (fit, v) => `${FITTINGS[fit]?.short || fit} ${sizeText(fit, v)}`;

/**
 * Slip / drive wording for a rect fitting with Slip & Drive ends (JDuctCAM: the SHORTER side drives, the longer side is
 * the slip side, a square opening drives on the depth sides; `driveOn` forces a pair). Sizes are listed per opening.
 * Returns {side: 'width' | 'depth', text} or null for round work / no S&D end.
 */
export function slipDriveText(fit, v, o) {
  const def = FITTINGS[fit];
  if (def.family !== 'rect' || ![o.endA, o.endB, o.endC, o.endD].includes('s_and_drive')) return null;
  // JDuctCAM resolves the pair off the item's width / depth (the boot's width is its flat back D1)
  const W = fit === 'boot' ? v.D1 : v.W, D = fit === 'boot' ? v.W1 : v.D;
  const side = resolveDriveOn(o.driveOn, W, D);
  const other = side === 'width' ? 'depth' : 'width';
  const dims = (pair) => {
    const a = pair === 'width' ? W : D;
    let b = null;
    if (fit === 'transition') b = pair === 'width' ? v.W2 : v.D2;
    if (fit === 'boot') b = pair === 'width' ? v.D2 : v.W2;
    if (fit === 'sqElbow') b = pair === 'width' ? v.W2 : null;
    return b !== null && Math.abs(b - a) > 1e-9 ? `${fr(a)}" A / ${fr(b)}" B` : `${fr(a)}"`;
  };
  return { side, text: `DRIVE on the ${side} sides (${dims(side)}), SLIP on the ${other} sides (${dims(other)})` };
}
