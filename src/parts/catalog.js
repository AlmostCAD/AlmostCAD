// Parts library (Stage 11): real hardware and motion parts from published standards tables — ASME B18.2.1 / B18.2.2 /
// B18.3 / B18.21.1 / B18.22.1, B18.6.4 tapping screws, IFI-114 blind rivets, ISO 15 / ABMA ball bearings, UCP pillow
// blocks, NEMA ICS 16 stepper frames — and (0.97.0) data center parts at their makers' datasheet sizes (19-inch rack
// cabinets, raised access floor panels), (0.98.0) strut fittings and channel nuts at the sizes the Unistrut and B-Line
// catalogs print and (0.99.0) hangers and supports (beam clamps for rod, rod couplings, concrete inserts) by the same
// makers' part numbers, with their sources and "verify" flags in src/parts/data/*.json. Pure data and naming: no DOM,
// no kernel, unit tested.
//
//   PART_FAMILIES                      [{id, label, group, icon, standard, lengthKind, ...}]
//   partFamily(id) / sizesOf(family)   family record / size names
//   lengthsOf(family, size)            stock lengths (in), rivet grip codes or motor body lengths
//   materialsOf(family, size?)         [{id, label, density}] (a strut or hanger part: the finishes its maker prints)
//   normalizeSpec(spec)                defaults filled in: {family, size, length, material, variant}
//   partGeom(spec)                     the kernel's geometry record {kind, ...dimensions in inches}
//   partName(spec) / partDesc(spec)    "3/8-16 x 1 Hex Cap Screw, Grade 5 zinc" / "HEX CAP SCREW 3/8-16 X 1 GR 5 ZINC"
//   partInfo(spec)                     facts for the info card [{k, v}]
//   threadOf(size)                     UNC / UNF thread row (tap drill, clearance holes)
//   holeFit(size, dia)                 how a hole fits a screw size ('close' | 'normal' | 'loose' | 'tight')
//   partWeight(spec, volume)           pounds: published masses (bearings, motors) or volume x density
//   findParts(query)                   "1/4-20 x 1 hex bolt" -> ranked [{spec, name, score, notes}]
//   searchParts(query)                 {matches, refused}: refuses what the library lacks, notes guesses
import FI from './data/inch-fasteners.json' with { type: 'json' };
import FS from './data/sheet-fasteners.json' with { type: 'json' };
import MP from './data/motion.json' with { type: 'json' };
import DC from './data/datacenter.json' with { type: 'json' };
import ST from './data/strut.json' with { type: 'json' };
import HG from './data/hangers.json' with { type: 'json' };
import SF from './data/structural-fasteners.json' with { type: 'json' };
import { formatLength } from '../core/units.js';
// (c119w) the folders a library part goes under live in sections.js (the browser needs them, not this file's data)
import { STRUT, HANGERS, EQUIPMENT } from './sections.js';
export { partSection, STRUT, HANGERS, EQUIPMENT } from './sections.js';

const MM = 1 / 25.4;

/** Every material a part can be made of (lb/in³). */
// label: the card and the bill of materials; pick: the Insert Part dropdown; short: inside part names; dwg: the
// material column of a drawing's parts list
export const PART_MATERIALS = {
  steel_zinc: { label: 'Steel, zinc plated', pick: 'Steel, zinc', short: 'zinc', dwg: 'STEEL', density: 0.2836 },
  steel_gr5: { label: 'Grade 5 steel, zinc plated', pick: 'Grade 5, zinc', short: 'Grade 5 zinc', dwg: 'STEEL', density: 0.2836 },
  steel_gr8: { label: 'Grade 8 steel, yellow zinc', pick: 'Grade 8, yellow zinc', short: 'Grade 8 yellow zinc', dwg: 'STEEL', density: 0.2836 },
  alloy_black: { label: 'Alloy steel, black oxide', pick: 'Alloy steel, black', short: 'black oxide', dwg: 'ALLOY STEEL', density: 0.2836 },
  ss18_8: { label: '18-8 stainless steel', pick: '18-8 stainless', short: '18-8 stainless', dwg: '18-8 STAINLESS', density: 0.289 },
  ss410: { label: '410 stainless steel', pick: '410 stainless', short: '410 stainless', dwg: '410 STAINLESS', density: 0.28 },
  al_steel_mandrel: { label: 'Aluminum body, steel mandrel', pick: 'Aluminum / steel', short: 'aluminum', dwg: 'ALUMINUM', density: 0.0975 },
  bearing_steel: { label: 'Chrome steel (52100)', pick: 'Chrome steel', short: 'chrome steel', dwg: 'CHROME STEEL', density: 0.283 },
  cast_iron: { label: 'Cast iron, chrome steel insert', pick: 'Cast iron', short: 'cast iron', dwg: 'CAST IRON', density: 0.26 },
  motor: { label: 'Steel and aluminum', pick: 'Standard', short: 'motor', dwg: 'PURCHASED', density: 0.143 },
  // bought equipment (data center parts): weighed by the maker's printed weight, never by the model's volume
  supplied: { label: 'As supplied', pick: 'As supplied', short: '', dwg: 'PURCHASED', density: 0 },
  // strut fittings' finishes (Unistrut EG / HG / GR / PL, B-Line ZN / HDG / GRN / PLN); zinc plated = electro-galvanized
  steel_hdg: { label: 'Steel, hot-dip galvanized', pick: 'Hot-dip galvanized', short: 'hot-dip galvanized', dwg: 'STEEL HDG', density: 0.2836 },
  // Unistrut Perma-Green III and B-Line Dura Green: green epoxy, electro-deposited (17A p. 12, SS-18's finishes pages)
  steel_green: { label: 'Steel, green epoxy', pick: 'Green epoxy', short: 'green epoxy', dwg: 'STEEL GREEN EPOXY', density: 0.2836 },
  steel_plain: { label: 'Steel, plain', pick: 'Plain steel', short: 'plain', dwg: 'STEEL', density: 0.2836 },
  // hangers and supports (0.99.0): pre-galvanized steel (Unistrut PG, B-Line Pre-Galv), Unistrut Defender (DF, 17A
  // p. 13), and the castings and bars the catalogs print (malleable iron: a ferritic, blackheart iron, 7150 kg/m3;
  // stainless steel of a type not printed, weighed as 18-8)
  steel_pregalv: { label: 'Steel, pre-galvanized', pick: 'Pre-galvanized', short: 'pre-galvanized', dwg: 'STEEL PRE-GALV', density: 0.2836 },
  steel_defender: { label: 'Steel, Unistrut Defender', pick: 'Unistrut Defender', short: 'Defender', dwg: 'STEEL DEFENDER', density: 0.2836 },
  malleable: { label: 'Malleable iron', pick: 'Malleable iron', short: 'malleable iron', dwg: 'MALLEABLE IRON', density: HG.densities.malleable },
  // (0.99.1: Unistrut's P8000 / P8001 are ductile iron, weighed at the malleable iron's density: no ductile figure is cited)
  ductile: { label: 'Ductile iron', pick: 'Ductile iron', short: 'ductile iron', dwg: 'DUCTILE IRON', density: HG.densities.malleable },
  stainless: { label: 'Stainless steel', pick: 'Stainless steel', short: 'stainless', dwg: 'STAINLESS STEEL', density: HG.densities.stainless },
  // structural bolting (0.118.0): ASTM F3125 bolts (A490 is never hot-dip galvanized), their heavy hex nuts and F436 washers
  f3125_a325: { label: 'ASTM F3125 Grade A325, plain', pick: 'A325, plain', short: 'A325', dwg: 'A325', density: 0.2836 },
  f3125_a490: { label: 'ASTM F3125 Grade A490, plain', pick: 'A490, plain', short: 'A490', dwg: 'A490', density: 0.2836 },
  f3125_a325_hdg: { label: 'ASTM F3125 Grade A325, hot-dip galvanized', pick: 'A325, hot-dip galvanized', short: 'A325 HDG', dwg: 'A325 HDG', density: 0.2836 },
  a563_dh: { label: 'ASTM A563 Grade DH, plain', pick: 'A563 DH, plain', short: 'A563 DH', dwg: 'A563 DH', density: 0.2836 },
  a194_2h: { label: 'ASTM A194 Grade 2H, plain', pick: 'A194 2H, plain', short: 'A194 2H', dwg: 'A194 2H', density: 0.2836 },
  a563_dh_hdg: { label: 'ASTM A563 Grade DH, hot-dip galvanized', pick: 'A563 DH, hot-dip galvanized', short: 'A563 DH HDG', dwg: 'A563 DH HDG', density: 0.2836 },
  f436: { label: 'ASTM F436 Type 1, plain', pick: 'F436, plain', short: 'F436', dwg: 'F436', density: 0.2836 },
  f436_hdg: { label: 'ASTM F436 Type 1, hot-dip galvanized', pick: 'F436, hot-dip galvanized', short: 'F436 HDG', dwg: 'F436 HDG', density: 0.2836 },
};

/** Order of hardware in lists: screws and rod, rivets, nuts, washers, then bearings and motors. */
export const HARDWARE_ORDER = ['hex_cap_screw', 'structural_bolt', 'socket_head_cap_screw', 'threaded_rod', 'self_drilling_screw', 'sheet_metal_screw', 'blind_rivet', 'hex_nut', 'heavy_hex_nut', 'flat_washer_sae', 'flat_washer_uss', 'hardened_washer', 'beveled_washer', 'lock_washer', 'channel_nut', 'strut_washer', 'strut_plate', 'strut_angle', 'strut_angular', 'strut_z', 'strut_u', 'beam_clamp', 'rod_coupling', 'concrete_insert', 'retainer_strap', 'swivel_nut', 'ball_bearing', 'pillow_block', 'nema_motor', 'rack_cabinet', 'floor_panel'];
export const hardwareRank = (family) => { const i = HARDWARE_ORDER.indexOf(family); return i < 0 ? 99 : i; };

const rows = (t) => t?.sizes || [];
const metricBearings = rows(MP.ball_bearing_metric);
const inchBearings = rows(MP.ball_bearing_inch);

/**
 * The nominal size of a thread size without its pitch: '1/4-20' -> '1/4', '#10-24' -> '#10', '1-8' -> '1',
 * '1-1/8-7' -> '1-1/8' (a washer size names it the same way); a size with no pitch stays as it is.
 */
export function threadBase(size) {
  const s = String(size || '').trim();
  const m = /^(.+)-(\d+)$/.exec(s);
  return m && !s.includes('x') ? m[1] : s;
}

/** The UNC threads above 1 in (structural bolts, 0.118.0): their own rows, kept out of the Thread command's list. */
const BIG_THREADS = SF.threads;

/** The thread row of a size ('1/4-20', '#10-24'; a washer size '1/4' maps to its coarse thread). */
export function threadOf(size) {
  const s = String(size || '').trim();
  const t = FI.unc_threads;
  return t.find((r) => r.size === s) || BIG_THREADS.find((r) => r.size === s)
    || t.find((r) => threadBase(r.size) === s && r.series !== 'UNF') || BIG_THREADS.find((r) => threadBase(r.size) === s) || null;
}

/** Fraction text for part names: 1.25 -> "1-1/4", 0.75 -> "3/4", 36 -> "36". */
export function fracName(v) {
  return formatLength(v, { format: 'fractional', denom: 64, unit: false }).replace(' ', '-');
}
const inch = (v) => `${fracName(v)}"`;
const dec = (v, p = 3) => `${(+v).toFixed(p).replace(/^0\./, '.')}"`;
/** Inch text the way the parts tables write it: fractions for sizes (`1/2"`), decimals for holes (`.281"`). */
export { inch as inchText, dec as decText };

/** Thread length of a hex cap screw (ASME B18.2.1: 2D + 1/4 up to 6", 2D + 1/2 longer); fully threaded when short. */
function hexThreadLength(d, L) {
  const LT = 2 * d + (L <= 6 ? 0.25 : 0.5);
  return Math.min(L, LT);
}
const pitchDia = (d, tpi) => d - 0.6495 / tpi;

// ------------------------------------------------------------------ families
const FAMILY_DEFS = [
  {
    id: 'hex_cap_screw', std: 'ASME B18.2.1', label: 'Hex Cap Screw', group: 'Fasteners', icon: 'pt-bolt', table: FI.hex_cap_screw,
    // (0.118.0: and plain steel and zinc-plated steel, the shop's everyday bolts)
    materials: ['steel_gr5', 'steel_gr8', 'ss18_8', 'steel_zinc', 'steel_plain'], defaultSize: '3/8-16', defaultLength: 1, lengthKind: 'length', screw: true,
    descName: 'HEX CAP SCREW',
  },
  {
    // structural bolting (0.118.0): heavy hex structural bolts, heavy hex nuts and F436 hardened washers
    id: 'structural_bolt', std: 'ASME B18.2.6', label: 'Heavy Hex Structural Bolt', group: 'Fasteners', icon: 'pt-bolt', table: SF.structural_bolt,
    materials: ['f3125_a325', 'f3125_a490', 'f3125_a325_hdg'], defaultSize: '3/4-10', defaultLength: 2.5, lengthKind: 'length', screw: true,
    descName: 'HEAVY HEX STRUCTURAL BOLT',
  },
  {
    id: 'heavy_hex_nut', std: 'ASME B18.2.2 heavy', label: 'Heavy Hex Nut', group: 'Fasteners', icon: 'pt-nut', table: SF.heavy_hex_nut,
    materials: ['a563_dh', 'a194_2h', 'a563_dh_hdg'], defaultSize: '3/4-10', descName: 'HEAVY HEX NUT',
  },
  {
    id: 'hardened_washer', std: 'ASTM F436', label: 'Hardened Washer', group: 'Fasteners', icon: 'pt-washer', table: SF.hardened_washer,
    materials: ['f436', 'f436_hdg'], defaultSize: '3/4', descName: 'HARDENED WASHER',
  },
  {
    // under a nut (or a head) on a tapered flange (S beams, C channels: 1:6): its sloped face on the flange
    id: 'beveled_washer', std: 'ASTM F436 beveled', label: 'Beveled Washer', group: 'Fasteners', icon: 'pt-sqwasher', table: SF.beveled_washer,
    materials: ['f436', 'f436_hdg'], defaultSize: '3/4', descName: 'BEVELED WASHER',
  },
  {
    id: 'socket_head_cap_screw', std: 'ASME B18.3', label: 'Socket Head Cap Screw', group: 'Fasteners', icon: 'pt-shcs', table: FI.socket_head_cap_screw,
    materials: ['alloy_black', 'ss18_8'], defaultSize: '1/4-20', defaultLength: 0.75, lengthKind: 'length', screw: true,
    descName: 'SOCKET HEAD CAP SCREW',
  },
  {
    id: 'hex_nut', std: 'ASME B18.2.2', label: 'Hex Nut', group: 'Fasteners', icon: 'pt-nut', table: FI.hex_nut,
    materials: ['steel_gr5', 'steel_gr8', 'ss18_8', 'steel_zinc', 'steel_plain'], defaultSize: '3/8-16', variants: [{ value: 'regular', label: 'Regular' }, { value: 'jam', label: 'Jam' }],
    descName: 'HEX NUT',
  },
  {
    id: 'flat_washer_sae', std: 'ASME B18.22.1 SAE', label: 'Flat Washer (SAE)', group: 'Fasteners', icon: 'pt-washer', table: FI.flat_washer_sae,
    materials: ['steel_zinc', 'ss18_8', 'steel_plain'], defaultSize: '3/8', descName: 'FLAT WASHER SAE',
  },
  {
    id: 'flat_washer_uss', std: 'ASME B18.22.1 USS', label: 'Flat Washer (USS)', group: 'Fasteners', icon: 'pt-washer', table: FI.flat_washer_uss,
    materials: ['steel_zinc', 'ss18_8', 'steel_plain'], defaultSize: '3/8', descName: 'FLAT WASHER USS',
  },
  {
    id: 'lock_washer', std: 'ASME B18.21.1', label: 'Split Lock Washer', group: 'Fasteners', icon: 'pt-lockwasher', table: FI.lock_washer,
    materials: ['steel_zinc', 'ss18_8', 'steel_plain'], defaultSize: '3/8', descName: 'SPLIT LOCK WASHER',
  },
  {
    id: 'threaded_rod', std: 'ASTM A307', label: 'Threaded Rod', group: 'Fasteners', icon: 'pt-rod', table: FI.threaded_rod,
    materials: ['steel_zinc', 'ss18_8', 'steel_plain'], defaultSize: '3/8-16', defaultLength: 36, lengthKind: 'length', descName: 'THREADED ROD',
  },
  {
    id: 'self_drilling_screw', std: 'SAE J78', label: 'Self-Drilling Screw', group: 'Sheet Metal Fasteners', icon: 'pt-tek', table: FS.hex_washer_head_self_drilling,
    materials: ['steel_zinc', 'ss410'], defaultSize: '#10-16', defaultLength: 0.75, lengthKind: 'length', screw: true, sheetScrew: 'drill',
    descName: 'SELF-DRILLING SCREW HWH',
  },
  {
    id: 'sheet_metal_screw', std: 'ASME B18.6.4 Type AB', label: 'Sheet Metal Screw (Zip)', group: 'Sheet Metal Fasteners', icon: 'pt-zip', table: FS.hex_washer_head_type_ab,
    materials: ['steel_zinc', 'ss410'], defaultSize: '#8', defaultLength: 0.5, lengthKind: 'length', screw: true, sheetScrew: 'gimlet',
    descName: 'SHEET METAL SCREW HWH TYPE AB',
  },
  {
    id: 'blind_rivet', std: 'IFI-114', label: 'Blind Rivet', group: 'Sheet Metal Fasteners', icon: 'pt-rivet', table: FS.blind_rivet_open_end,
    materials: ['al_steel_mandrel'], defaultSize: '1/8', defaultLength: '4-2', lengthKind: 'grip', screw: true, descName: 'BLIND RIVET DOME HEAD',
  },
  {
    id: 'ball_bearing', std: 'ISO 15 / ABMA', label: 'Ball Bearing', group: 'Bearings & Motion', icon: 'pt-bearing', materials: ['bearing_steel'],
    defaultSize: '6204', variants: [{ value: '2RS', label: 'Sealed (2RS)' }, { value: 'ZZ', label: 'Shielded (ZZ)' }, { value: 'open', label: 'Open' }],
    descName: 'BALL BEARING',
  },
  {
    id: 'pillow_block', std: 'UCP series', label: 'Pillow Block Bearing', group: 'Bearings & Motion', icon: 'pt-pillow', table: MP.flanged_pillow_block,
    materials: ['cast_iron'], defaultSize: 'UCP204', descName: 'PILLOW BLOCK BEARING',
  },
  {
    id: 'nema_motor', std: 'NEMA ICS 16', label: 'Stepper Motor (NEMA)', group: 'Bearings & Motion', icon: 'pt-motor', table: MP.nema_stepper,
    materials: ['motor'], defaultSize: 'NEMA 17', defaultLength: 1.8898, lengthKind: 'body', descName: 'STEPPER MOTOR',
  },
  {
    // strut fittings and channel nuts (0.98.0): sizes are the makers' part numbers, Unistrut and B-Line together
    id: 'channel_nut', std: 'Unistrut / B-Line', label: 'Channel Nut', group: 'Strut and Fittings', icon: 'pt-channelnut', table: ST.channel_nut,
    materials: ['steel_zinc', 'steel_hdg', 'steel_plain'], defaultSize: 'P1008', descName: 'CHANNEL NUT',
  },
  {
    id: 'strut_washer', std: 'Unistrut / B-Line', label: 'Square Washer', group: 'Strut and Fittings', icon: 'pt-sqwasher', table: ST.strut_washer,
    materials: ['steel_zinc', 'steel_hdg', 'steel_green', 'steel_plain'], defaultSize: 'P1063', descName: 'SQUARE WASHER',
  },
  {
    id: 'strut_plate', std: 'Unistrut / B-Line', label: 'Flat Plate Fitting', group: 'Strut and Fittings', icon: 'pt-splice', table: ST.strut_plate,
    materials: ['steel_zinc', 'steel_hdg', 'steel_green', 'steel_plain'], defaultSize: 'P1065', descName: 'FLAT PLATE FITTING',
  },
  {
    id: 'strut_angle', std: 'Unistrut / B-Line', label: '90° Angle Fitting', group: 'Strut and Fittings', icon: 'pt-angle90', table: ST.strut_angle,
    materials: ['steel_zinc', 'steel_hdg', 'steel_green', 'steel_plain'], defaultSize: 'P1026', descName: 'ANGLE FITTING',
  },
  {
    id: 'strut_angular', std: 'Unistrut', label: 'Angled Fitting', group: 'Strut and Fittings', icon: 'pt-angular', table: ST.strut_angular,
    materials: ['steel_zinc', 'steel_hdg', 'steel_green', 'steel_plain'], defaultSize: 'P1546', descName: 'ANGLED FITTING',
  },
  {
    id: 'strut_z', std: 'Unistrut', label: 'Z Fitting', group: 'Strut and Fittings', icon: 'pt-zfit', table: ST.strut_z,
    materials: ['steel_zinc', 'steel_hdg', 'steel_green', 'steel_plain'], defaultSize: 'P3045', descName: 'Z FITTING',
  },
  {
    id: 'strut_u', std: 'Unistrut', label: 'U Fitting', group: 'Strut and Fittings', icon: 'pt-ufit', table: ST.strut_u,
    materials: ['steel_zinc', 'steel_hdg', 'steel_green', 'steel_plain'], defaultSize: 'P1363A', descName: 'U FITTING',
  },
  {
    // hangers and supports (0.99.0): sizes are the makers' part numbers (a continuous insert's: its series, its lengths
    // the part numbers the catalogs print for it, or any length typed)
    id: 'beam_clamp', std: 'Unistrut / B-Line', label: 'Beam Clamp', group: 'Hangers and Supports', icon: 'pt-beamclamp', table: HG.beam_clamp,
    materials: ['malleable', 'ductile', 'stainless', 'steel_zinc', 'steel_hdg', 'steel_plain', 'steel_green', 'steel_defender'], defaultSize: '67SS-3/8', descName: 'BEAM CLAMP',
  },
  {
    id: 'rod_coupling', std: 'Unistrut / B-Line', label: 'Rod Coupling', group: 'Hangers and Supports', icon: 'pt-coupling', table: HG.rod_coupling,
    materials: ['steel_zinc', 'steel_defender', 'ss18_8'], defaultSize: 'HRCN037', descName: 'ROD COUPLING',
  },
  {
    id: 'concrete_insert', std: 'Unistrut / B-Line', label: 'Concrete Insert', group: 'Hangers and Supports', icon: 'pt-insert', table: HG.concrete_insert,
    materials: ['steel_pregalv', 'steel_hdg', 'steel_plain', 'steel_green'], defaultSize: 'B22-I', defaultLength: 24, lengthKind: 'length', descName: 'CONCRETE INSERT',
  },
  // 0.99.1: a beam clamp's retainer strap (round the flange to its far edge, on the clamp's rod) and a swivel nut
  {
    id: 'retainer_strap', std: 'Unistrut / B-Line', label: 'Retainer Strap', group: 'Hangers and Supports', icon: 'pt-strap', table: HG.retainer_strap,
    materials: ['steel_zinc', 'steel_green', 'steel_pregalv'], defaultSize: 'P1656A', descName: 'RETAINER STRAP',
  },
  {
    id: 'swivel_nut', std: 'Unistrut', label: 'Swivel Nut', group: 'Hangers and Supports', icon: 'pt-swivelnut', table: HG.swivel_nut,
    materials: ['steel_zinc'], defaultSize: 'P2679-6', descName: 'SWIVEL NUT',
  },
  {
    id: 'rack_cabinet', std: 'EIA-310 rack', label: 'Rack Cabinet', group: 'Data Center', icon: 'pt-rack', table: DC.rack_cabinet,
    materials: ['supplied'], defaultSize: 'AR3100 42U', descName: 'RACK CABINET',
  },
  {
    id: 'floor_panel', std: 'Tate access floor', label: 'Raised Floor Panel', group: 'Data Center', icon: 'pt-floor', table: DC.floor_panel,
    materials: ['supplied'], defaultSize: 'ConCore 1000', descName: 'RAISED FLOOR PANEL',
  },
];

export const PART_FAMILIES = FAMILY_DEFS.map((f) => ({
  id: f.id, label: f.label, group: f.group, icon: f.icon, lengthKind: f.lengthKind || null, screw: !!f.screw,
  // short name of the standard for the card, the picker and the bill of materials; the table's full note for tooltips
  standard: f.std,
  standardFull: f.table?.standard || (f.id === 'ball_bearing' ? 'ISO 15 / ABMA deep groove ball bearings' : f.std),
  variants: f.variants || null,
}));
const DEF = Object.fromEntries(FAMILY_DEFS.map((f) => [f.id, f]));

export const partFamily = (id) => PART_FAMILIES.find((f) => f.id === id) || null;
export const PART_GROUPS = [...new Set(PART_FAMILIES.map((f) => f.group))];

/** Raw table row of a size (the published table's own fields). */
export function partRow(family, size) { return rowOf(family, size); }

function rowOf(family, size) {
  if (family === 'ball_bearing') {
    const m = metricBearings.find((r) => r.designation === size);
    if (m) return { ...m, unit: 'mm' };
    const i = inchBearings.find((r) => r.designation === size);
    return i ? { ...i, unit: 'in' } : null;
  }
  const t = rows(DEF[family]?.table);
  if (family === 'blind_rivet') return t.find((r) => rivetSize(r) === size) || null;
  if (family === 'nema_motor') return t.find((r) => r.frame === size) || null;
  if (family === 'pillow_block') return t.find((r) => r.designation === size) || null;
  return t.find((r) => r.size === size) || null;
}
const rivetSize = (r) => fracName(r.d);

/** Size names of a family, in table order. */
export function sizesOf(family) {
  if (family === 'ball_bearing') return [...metricBearings.map((r) => r.designation), ...inchBearings.map((r) => r.designation)];
  const t = rows(DEF[family]?.table);
  if (family === 'blind_rivet') return t.map(rivetSize);
  if (family === 'nema_motor') return t.filter((r) => (r.body_lengths || []).length).map((r) => r.frame);
  if (family === 'pillow_block') return t.map((r) => r.designation);
  return t.map((r) => r.size);
}

/** Lengths a size comes in: inches (screws, rod), grip codes (rivets) or body lengths (motors); [] when fixed. */
export function lengthsOf(family, size) {
  const r = rowOf(family, size);
  if (!r) return [];
  if (family === 'blind_rivet') return (r.grips || []).map((g) => g.code);
  if (family === 'nema_motor') return r.body_lengths || [];
  // a continuous concrete insert: the lengths its catalog prints (each its own part number)
  if (family === 'concrete_insert') return r.lengths.map((l) => l.L);
  return r.lengths || [];
}

/** Materials a family is offered in (a size: a strut part comes in the finishes its maker prints for it). */
export function materialsOf(family, size) {
  return materialIds(family, size).map((id) => ({ id, ...PART_MATERIALS[id] }));
}
function materialIds(family, size) {
  const all = DEF[family]?.materials || [];
  const own = size ? rowOf(family, size)?.materials : null;
  const ids = own ? all.filter((m) => own.includes(m)) : all;
  return ids.length ? ids : all;
}

/** Types a size comes in ([{value, label}]; null when the family has none): small nuts have no jam nut. */
export function variantsOf(family, size) {
  const def = DEF[family];
  if (!def?.variants) return null;
  if (family === 'hex_nut' && !rowOf('hex_nut', size)?.H_jam) return def.variants.filter((v) => v.value !== 'jam');
  return def.variants;
}

/** A spec with every field filled in (unknown sizes fall back to the family default). */
export function normalizeSpec(spec) {
  const def = DEF[spec?.family];
  if (!def) throw new Error(`Unknown part family "${spec?.family}"`);
  const sizes = sizesOf(def.id);
  const size = sizes.includes(spec.size) ? spec.size : sizes.includes(def.defaultSize) ? def.defaultSize : sizes[0];
  const lens = lengthsOf(def.id, size);
  let length = spec.length ?? null;
  if (def.lengthKind) {
    if (length === 'auto' && def.screw) { /* fitted to the hole at build time */ }
    else if (def.lengthKind === 'grip') length = lens.includes(length) ? length : (lens.includes(def.defaultLength) ? def.defaultLength : lens[0]);
    else {
      const n = Number(length);
      length = Number.isFinite(n) && n > 0 ? n : (lens.length ? nearest(lens, def.defaultLength) : def.defaultLength);
    }
  } else length = null;
  const mats = materialIds(def.id, size);
  const material = mats.includes(spec.material) ? spec.material : mats[0];
  const variants = def.variants?.map((v) => v.value) || null;
  let variant = variants ? (variants.includes(spec.variant) ? spec.variant : variants[0]) : null;
  if (def.id === 'hex_nut' && variant === 'jam' && !rowOf('hex_nut', size)?.H_jam) variant = 'regular';
  return { family: def.id, size, length, material, variant };
}
const nearest = (list, v) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), list[0]);

// ------------------------------------------------------------------ geometry for the kernel
/**
 * Geometry record the kernel builds from (inches). Screws whose length is 'auto' carry every stock length, and
 * `sizes` lets the kernel pick a size that fits a hole (size: 'auto').
 */
export function partGeom(spec0) {
  const spec = normalizeSpec(spec0);
  const { family, size } = spec;
  const r = rowOf(family, size);
  if (!r) throw new Error(`${partFamily(family).label}: unknown size ${size}`);
  const t = threadOf(size);
  switch (family) {
    case 'hex_cap_screw': {
      const d = t.d;
      const g = { kind: 'hexbolt', d, dp: pitchDia(d, t.tpi), tpi: t.tpi, F: r.F, G: r.G, H: r.H };
      return withLength(g, spec, (L) => ({ L, LT: hexThreadLength(d, L) }), r.lengths);
    }
    case 'structural_bolt': {
      // B18.2.6: the thread length is the table's (not the cap screw rule); a short bolt is threaded to the head
      const d = t.d;
      const g = { kind: 'hexbolt', d, dp: pitchDia(d, t.tpi), tpi: t.tpi, F: r.F, G: r.G, H: r.H };
      return withLength(g, spec, (L) => ({ L, LT: Math.min(L, r.LT) }), r.lengths);
    }
    case 'heavy_hex_nut':
      return { kind: 'hexnut', d: t.d, bore: t.d - 1.0825 / t.tpi, F: r.F, G: r.G, H: r.H };
    case 'hardened_washer':
      return { kind: 'washer', ID: r.ID, OD: r.OD, T: r.T };
    case 'beveled_washer':
      return { kind: 'bevelwasher', A: r.A, D: r.D, T: r.T, slope: r.slope };
    case 'socket_head_cap_screw': {
      const d = t.d;
      const g = { kind: 'shcs', d, dp: pitchDia(d, t.tpi), tpi: t.tpi, A: r.A, H: r.H, J: r.J, socket: r.T };
      // B18.3: threads run the basic length LT from the end (fully threaded when shorter)
      return withLength(g, spec, (L) => ({ L, LT: Math.min(L, r.LT) }), r.lengths);
    }
    case 'hex_nut': {
      const H = spec.variant === 'jam' && r.H_jam ? r.H_jam : r.H;
      return { kind: 'hexnut', d: t.d, bore: t.d - 1.0825 / t.tpi, F: r.F, G: r.G, H };
    }
    case 'flat_washer_sae':
    case 'flat_washer_uss':
      return { kind: 'washer', ID: r.ID, OD: r.OD, T: r.T };
    case 'lock_washer':
      return { kind: 'lockwasher', ID: r.ID, OD: r.OD, T: r.T, W: r.W };
    case 'threaded_rod':
      return { kind: 'rod', d: t.d, dp: pitchDia(t.d, t.tpi), L: Number(spec.length) || 36 };
    case 'self_drilling_screw':
    case 'sheet_metal_screw': {
      const g = {
        kind: 'hwh', d: r.d, dp: r.d - 1.3 / r.tpi, tpi: r.tpi, hexAF: r.hex_af, headH: r.head_h, washerD: r.washer_dia, washerT: r.washer_t,
        point: family === 'self_drilling_screw' ? 'drill' : 'gimlet',
      };
      return withLength(g, spec, (L) => ({ L }), r.lengths);
    }
    case 'blind_rivet': {
      const grips = r.grips || [];
      const pick = (code) => grips.find((x) => x.code === code) || grips[0];
      const geom = (gr) => ({ kind: 'rivet', d: r.d, headD: r.head_dia, headH: r.head_h, mandrelD: r.mandrel_dia, L: gr.body_length, grip: [gr.grip_min, gr.grip_max], code: gr.code });
      if (spec.length === 'auto') return { ...geom(grips[0]), auto: grips.map((gr) => geom(gr)) };
      return geom(pick(spec.length));
    }
    case 'ball_bearing': {
      const k = r.unit === 'mm' ? MM : 1;
      return { kind: 'bearing', d: r.d * k, D: r.D * k, B: r.B * k, seal: spec.variant };
    }
    case 'pillow_block':
      return { kind: 'pillow', d: r.d * MM, h: r.h * MM, a: r.a * MM, e: r.e * MM, b: r.b * MM, s: r.s * MM, g: r.g * MM, w: r.w * MM };
    case 'nema_motor':
      return {
        kind: 'motor', face: r.face_sq, holeSp: r.hole_spacing, holeD: r.hole_dia, holeDepth: r.hole_depth || 0.18,
        pilotD: r.pilot_dia, pilotH: r.pilot_h, shaftD: r.shaft_dia, shaftL: r.shaft_len, flat: typeof r.shaft_flat === 'number' ? r.shaft_flat : (r.shaft_flat ? r.shaft_dia * 0.1 : 0),
        bodyL: Number(spec.length) || r.body_lengths?.[0] || r.face_sq,
      };
    case 'rack_cabinet': {
      // the cabinet's outside (width X, depth Y, height Z) and its 19-inch mounting rails (EIA-310), centred in the width
      const e = DC.eia310;
      return { kind: 'cabinet', W: r.W, D: r.D, H: r.H, u: r.u, opening: e.opening_min, holeC: e.hole_centers, panelW: e.panel_width, U: e.u };
    }
    case 'floor_panel':
      return { kind: 'floorpanel', S: r.S, t: r.t, open: r.open_pct || 0 };
    case 'strut_plate':
    case 'strut_washer':
      return strutPlateGeom(r);
    case 'strut_angle':
    case 'strut_angular':
    case 'strut_z':
    case 'strut_u':
      return strutBentGeom(r);
    case 'channel_nut': {
      // the nut hangs under the channel's lips: the seat is the slot face, the nut's top `drop` below it
      const th = threadOf(r.thread);
      return { kind: 'channelnut', L: r.L, W: r.W, t: r.t, drop: r.drop, d: th.d, bore: th.d - 1.0825 / th.tpi };
    }
    case 'beam_clamp':
      return clampGeom(r);
    case 'rod_coupling':
      return { kind: 'coupling', af: r.af, L: r.L, bores: (r.thread2 ? [[r.thread, -r.L / 2, 0], [r.thread2, 0, r.L / 2]] : [[r.thread, -r.L / 2, r.L / 2]]).map(([t, z0, z1]) => ({ z0, z1, d: minorDia(t) })) };
    case 'concrete_insert':
      return { kind: 'insert', L: Number(spec.length) || 24, w: r.w, h: r.h, t: r.t, lip: r.lip, outer: r.outer, holes: r.holes, anchor: r.anchor, cap: r.cap ? { A: r.cap.A, t: r.cap.t } : null };
    case 'retainer_strap':
      return { kind: 'pieces', view: 'plan', pieces: r.pieces, L: r.L, w: r.width, t: r.thickness };
    case 'swivel_nut':
      return { kind: 'pieces', view: 'side', pieces: r.pieces, s: r.square, h: r.height };
    default:
      throw new Error(`Unknown part family "${family}"`);
  }
}

// ------------------------------------------------------------------ hangers and supports (0.99.0)
/** A thread's minor diameter, the way tapped holes and bores are drawn (a hex nut's bore). */
const minorDia = (thread) => { const t = threadOf(thread); return t.d - 1.0825 / t.tpi; };

/**
 * A beam clamp for rod in its own frame (src/parts/shapes.js clampSide: X along the flange edge, Y into the flange, Z up,
 * the origin at the flange's tip on the jaw it rests on): its side outline's numbers, its plan (a flange clamp's: narrow
 * jaws widening at the back), the rod hole and the set screw's tapped hole (vertical, [{y, z0, z1, d}]), the set screw
 * (its thread drawn at the pitch diameter, the square head, the lock nut from the hex nut table), where a hung rod's top
 * end sits (`rod`), and the thickest flange it takes. `grip` (the flange it is on) is set where it is placed: the set
 * screw comes down onto the flange's top face.
 */
function clampGeom(r) {
  const th = r.screw ? threadOf(r.screw.thread) : null, nut = r.screw ? rowOf('hex_nut', r.screw.thread) : null;
  const screw = r.screw ? {
    d: pitchDia(th.d, th.tpi), L: r.screw.L, F: r.screw.head.F, H: r.screw.head.H, hex: r.screw.head.kind === 'hex',
    nutF: nut.F, nutH: nut.H, bore: th.d - 1.0825 / th.tpi, nut: r.screw.nut !== false, dir: r.screw.dir || 1,
  } : null;
  // a clamp read off its drawing (0.99.0): its side outline, plan, holes, set screw and other pieces as the row gives them
  if (r.style === 'outline') {
    return {
      kind: 'clamp', style: 'outline', side: r.side, W: r.W, plan: r.plan || null,
      holes: r.holes.map((h) => ({ y: h.y, z0: h.z0, z1: h.z1, d: h.d })),
      screw: screw && { ...screw, y: r.screw.y, top: r.screw.top }, rod: r.rod_at, max: r.flange_max, reach: r.reach, grip: 0,
      extra: r.extra || [], seat: r.seat || 'under',
    };
  }
  if (r.style === 'flange') {
    const zb = r.bot[1], Y = (y) => r.X - y, top = r.H - zb;
    const hole = (role) => r.holes.find((h) => h.role === role);
    return {
      kind: 'clamp', style: 'flange', U: r.H, T: r.L, X: r.X, top: r.top, bot: r.bot,
      plan: r.plan.map(([y, x]) => [x, Y(y)]),
      holes: r.holes.map((h) => ({ y: Y(h.y), z0: h.z0 - zb, z1: h.z1 - zb, d: h.d })),
      screw: { ...screw, y: Y(r.screw.y), top }, rod: { y: Y(hole('rod').y), z: top, d: hole('rod').d }, max: r.flange_max, reach: r.X, grip: 0,
    };
  }
  const hole = (role) => r.holes.find((h) => h.role === role);
  const yOf = (h) => r.leg - h.from_front;
  return {
    kind: 'clamp', style: 'bent', t: r.t, TO: r.TO, leg: r.leg, W: r.W,
    holes: [{ y: yOf(hole('rod')), z0: -r.t, z1: 0, d: hole('rod').d }, { y: yOf(hole('screw')), z0: r.TO, z1: r.TO + r.t, d: hole('screw').d }],
    screw: { ...screw, y: r.leg - r.screw.from_front, top: r.TO + r.t }, rod: { y: yOf(hole('rod')), z: 0, d: hole('rod').d }, max: r.flange_max, reach: r.leg, grip: 0,
  };
}

// ------------------------------------------------------------------ strut fittings (0.98.0)
/** Hole centres of a run of n holes from a free end: the first `edge` in, then `pitch` apart. */
const holeRun = (n, edge, pitch) => Array.from({ length: n }, (_, k) => edge + k * pitch);

/**
 * A flat plate fitting (a splice, corner or tee plate, a square washer) as an outline and holes in XY, moved so the
 * hole it is placed by sits at the origin: a straight plate's first hole, a washer's hole, an L's corner hole, the
 * middle hole of a tee's bar. Arms are the strip width w wide; the holes sit `edge` from each end and `pitch` apart
 * (the spacing both catalogs print once for all their fittings).
 */
function strutPlateGeom(r) {
  const { w, t, edge } = r;
  const L = r.len, W = r.wid, p = r.pitch;
  const count = (len) => Math.round((len - 2 * edge) / p) + 1;
  let outline, holes, o;
  switch (r.shape) {
    case 'square':
      outline = [[0, 0], [L, 0], [L, W], [0, W]];
      holes = [[L / 2, W / 2]];
      o = holes[0];
      break;
    case 'straight':
      outline = [[0, 0], [L, 0], [L, w], [0, w]];
      holes = holeRun(count(L), edge, p).map((x) => [x, w / 2]);
      o = holes[0];
      break;
    case 'L':
      // arms along +X (L long) and +Y (W long) from the corner square
      outline = [[0, 0], [L, 0], [L, w], [w, w], [w, W], [0, W]];
      holes = [...holeRun(count(L), edge, p).map((x) => [x, w / 2]), ...holeRun(count(W), edge, p).slice(1).map((y) => [w / 2, y])];
      o = [w / 2, w / 2];
      break;
    case 'T': {
      // the bar (L long) across the top, the stem down from its middle (W tall overall)
      const xm = L / 2, y0 = W - w;
      outline = [[xm - w / 2, 0], [xm + w / 2, 0], [xm + w / 2, y0], [L, y0], [L, W], [0, W], [0, y0], [xm - w / 2, y0]];
      holes = [...holeRun(count(L), edge, p).map((x) => [x, W - w / 2]), ...holeRun(count(W) - 1, edge, p).map((y) => [xm, y])];
      o = [xm, W - w / 2];
      break;
    }
    default:
      throw new Error(`Unknown plate shape "${r.shape}"`);
  }
  return {
    kind: 'flatplate', t,
    outline: outline.map(([x, y]) => [x - o[0], y - o[1]]),
    holes: holes.map(([x, y]) => ({ x: x - o[0], y: y - o[1], d: r.hole_d })),
  };
}

/**
 * A bent fitting (90 degree, angled, Z or U) from the side: its legs at their outside lengths along one face, the
 * first lying on the face it is placed on and each next one turned by its angle (+ up, - back down); each leg's
 * holes at their distances from the leg's start (the first leg starts at its free end); the first hole at the origin.
 */
function strutBentGeom(r) {
  const legs = r.legs.map((lg) => ({ len: lg.len, holes: lg.at.map((at) => ({ at, d: r.hole_d })) }));
  const first = legs[0].holes[0]?.at ?? 0;
  return { kind: 'bent', t: r.t, w: r.w, legs, turns: r.turns, from: [-first, 0] };
}

/** A screw's geometry at its length, or every stock length when the length is fitted to the hole ('auto'). */
function withLength(g, spec, at, lengths) {
  if (spec.length === 'auto') return { ...g, ...at((lengths || [1])[0]), auto: (lengths || []).map((L) => ({ ...g, ...at(L) })) };
  return { ...g, ...at(Number(spec.length)) };
}

/**
 * Sizes a screw family offers for a hole (for size 'auto'): [{size, d, geom-at-default-length}] largest first is not
 * implied — the kernel picks the largest d that passes through the hole.
 */
export function holeSizes(family) {
  return sizesOf(family).map((size) => ({ size, d: (threadOf(size)?.d) ?? rowOf(family, size)?.d }));
}

/** How a round hole of diameter `dia` fits a screw size. */
export function holeFit(size, dia) {
  const t = threadOf(size);
  if (!t || !(dia > 0)) return null;
  const tol = 0.002;
  if (dia < t.d - tol) return Math.abs(dia - t.tap_drill_dia) < 0.012 ? 'tapped' : 'tight';
  // (0.118.0) a size whose clearance holes are not in the tables (over 1 in): clear of the bolt, no fit named
  if (!(t.clearance_close > 0) || !(t.clearance_normal > 0)) return 'clear';
  if (dia <= t.clearance_close + tol) return 'close';
  if (dia <= t.clearance_normal + tol) return 'normal';
  return 'loose';
}

// ------------------------------------------------------------------ names
const matShort = (m) => PART_MATERIALS[m]?.short || '';

/** Display name: "3/8-16 x 1 Hex Cap Screw, Grade 5 zinc". */
export function partName(spec0) {
  const s = normalizeSpec(spec0);
  const f = partFamily(s.family);
  const m = matShort(s.material);
  const len = (L) => (L === 'auto' ? 'x (fit)' : `x ${fracName(L)}`);
  switch (s.family) {
    case 'hex_cap_screw':
    case 'structural_bolt':
    case 'socket_head_cap_screw':
    case 'self_drilling_screw':
    case 'sheet_metal_screw':
      return `${s.size} ${len(s.length)} ${f.label}, ${m}`;
    case 'heavy_hex_nut':
      return `${s.size} Heavy Hex Nut, ${m}`;
    case 'hardened_washer':
      return `${s.size} Hardened Washer, ${m}`;
    case 'beveled_washer':
      return `${s.size} Beveled Washer, ${m}`;
    case 'threaded_rod':
      return `${s.size} x ${fracName(s.length)} ${f.label}, ${m}`;
    case 'hex_nut':
      return `${s.size} ${s.variant === 'jam' ? 'Jam Nut' : 'Hex Nut'}, ${m}`;
    case 'flat_washer_sae':
    case 'flat_washer_uss':
    case 'lock_washer':
      return `${s.size} ${f.label}, ${m}`;
    case 'blind_rivet': {
      const r = rowOf('blind_rivet', s.size);
      const gr = (r?.grips || []).find((g) => g.code === s.length);
      return s.length === 'auto' ? `${s.size} Blind Rivet (fit), ${m}` : `${s.size} Blind Rivet ${s.length}${gr ? ` (grip ${dec(gr.grip_min)}-${dec(gr.grip_max)})` : ''}, ${m}`;
    }
    case 'ball_bearing': {
      const r = rowOf('ball_bearing', s.size);
      const seal = s.variant === 'open' ? '' : `-${s.variant}`;
      const dims = r.unit === 'mm' ? `${r.d} x ${r.D} x ${r.B} mm` : `${fracName(r.d)} x ${fracName(r.D)} x ${fracName(r.B)} in`;
      return `${s.size}${seal} Ball Bearing, ${dims}`;
    }
    case 'pillow_block': {
      const r = rowOf('pillow_block', s.size);
      return `${s.size} Pillow Block Bearing, ${r.d} mm bore`;
    }
    case 'nema_motor':
      return `${s.size} Stepper Motor, ${Math.round(Number(s.length) * 25.4)} mm body`;
    case 'rack_cabinet': {
      const r = rowOf('rack_cabinet', s.size);
      return `${s.size} Rack Cabinet, ${r.W_mm} x ${r.D_mm} mm`;
    }
    case 'floor_panel':
      return `${s.size} Raised Floor Panel, 24 x 24 in`;
    case 'strut_plate': {
      const r = rowOf(s.family, s.size);
      return `${s.size} ${r.words}, ${r.shape === 'straight' ? `${fracName(r.len)} long` : `${fracName(r.len)} x ${fracName(r.wid)}`}`;
    }
    case 'strut_washer':
      return `${s.size} Square Washer, ${rowOf(s.family, s.size).bolt} bolt`;
    case 'strut_angle': {
      const r = rowOf(s.family, s.size);
      return `${s.size} ${r.words}, ${r.legs.map((l) => fracName(l.len)).join(' x ')}`;
    }
    case 'strut_angular': {
      const r = rowOf(s.family, s.size);
      return `${s.size} ${r.words}, ${r.angle}° ${r.angle_kind === 'between' ? 'apart' : 'bend'}`;
    }
    case 'strut_z': {
      const r = rowOf(s.family, s.size);
      return `${s.size} ${r.words}, ${fracName(r.rise)} offset`;
    }
    case 'strut_u': {
      const r = rowOf(s.family, s.size);
      return `${s.size} ${r.words}, ${fracName(r.legs[1].len)} x ${fracName(r.legs[0].len)}`;
    }
    case 'channel_nut': {
      const r = rowOf(s.family, s.size);
      return `${s.size} Channel Nut, ${r.thread} ${SPRING[r.spring]}`;
    }
    case 'beam_clamp': {
      const r = rowOf(s.family, s.size);
      return r.strut_clamp ? `${s.size} ${r.words}` : `${s.size} ${r.words}, ${rodHoleWords(r)} rod hole`;
    }
    case 'rod_coupling': {
      const r = rowOf(s.family, s.size);
      return `${s.size} ${r.words}, ${r.thread}${r.thread2 ? ` to ${r.thread2}` : ''}`;
    }
    case 'concrete_insert': {
      const r = rowOf(s.family, s.size);
      return `${insertPn(s) || s.size} ${r.words}, ${fracName(s.length)} long`;
    }
    case 'retainer_strap': {
      const r = rowOf(s.family, s.size);
      return `${s.size} ${r.words}, ${fracName(r.L)} long`;
    }
    case 'swivel_nut': {
      const r = rowOf(s.family, s.size);
      return `${s.size} ${r.words}, ${r.thread}`;
    }
    default:
      return f.label;
  }
}

/** A beam clamp's rod hole in words: its thread when tapped ("3/8-16"), its size when clear ("9/16 clear"). */
function rodHoleWords(r) {
  return r.hole.kind === 'clear' ? `${fracName(r.hole.d)} clear` : r.hole.thread;
}

/** The part number of a continuous concrete insert at a length its catalog prints ("B22-I-24", "P3356"); null at another. */
export function insertPn(spec) {
  const r = spec.family === 'concrete_insert' ? rowOf(spec.family, spec.size) : null;
  return r?.lengths.find((l) => Math.abs(l.L - Number(spec.length)) < 1e-6)?.pn || null;
}

/**
 * What tells a strut part from its neighbours, in a few words beside its part number: "2-hole 3-1/2", "4-1/8 x 3-1/2",
 * "45° bend". Short enough for Insert Part's size list; `wide` (a library tile's second line, two lines of room) adds
 * an angled fitting's holes and a channel nut's spring ("2-hole 45° bend", "3/8-16 short"). '' for other parts.
 */
export function sizeWords(family, size, wide = false) {
  const r = STRUT.has(family) || HANGERS.has(family) ? rowOf(family, size) : null;
  if (!r) return '';
  switch (family) {
    // hangers and supports: a clamp's rod hole (its thread, or a clear hole's size; on a tile, the flanges it takes),
    // a coupling's length (on a tile, its thread too), an insert's channel depth (on a tile, the channel)
    // (a tile's second line: bare sizes, as a strut part's are: "3/8 rod, 7/8 flange"; a strut-to-beam clamp's "strut, 3/4 flange")
    case 'beam_clamp': return wide ? `${r.strut_clamp ? 'strut' : `${r.rod} rod`}, ${fracName(r.flange_max)} flange` : r.strut_clamp ? 'for strut' : rodHoleWords(r);
    case 'rod_coupling': return wide && !r.thread2 ? `${r.thread} x ${fracName(r.L)}` : `x ${fracName(r.L)}`;
    case 'concrete_insert': return wide ? `${fracName(r.w)} x ${fracName(r.h)}` : `${fracName(r.h)} deep`;
    case 'retainer_strap': return wide ? `${fracName(r.L)} x ${fracName(r.width)}` : `${fracName(r.L)} long`;
    case 'swivel_nut': return r.thread;
    case 'strut_plate': return r.shape === 'straight' ? `${r.holes}-hole ${fracName(r.len)}` : `${r.holes}-hole ${r.shape === 'T' ? 'tee' : 'corner'}`;
    case 'strut_washer': return `${r.bolt} bolt`;
    case 'strut_angle': return r.legs.map((l) => fracName(l.len)).join(' x ');
    case 'strut_angular': return `${wide ? `${r.holes}-hole ` : ''}${r.angle}° ${r.angle_kind === 'between' ? 'apart' : 'bend'}`;
    case 'strut_z': return `${fracName(r.rise)} offset`;
    case 'strut_u': return `${fracName(r.legs[1].len)} x ${fracName(r.legs[0].len)}`;
    // a tile's line is 60 px: "short spring" does not fit beside nothing, so the tile says "short" / "long"
    case 'channel_nut': return wide ? `${r.thread} ${{ regular: 'spring', short: 'short', long: 'long', none: 'no spring' }[r.spring]}` : r.thread;
    default: return '';
  }
}

/** A size's line in a size list: the size; a strut part's number with what tells it apart ("P1065 2-hole 3-1/2"). */
export function sizeLabel(family, size) {
  const w = sizeWords(family, size);
  return w ? `${size} ${w}` : size;
}

/**
 * The one line under Insert Part's size list for a strut or hanger part, taken from its card's rows so both say the same:
 * maker, holes (or a nut's thread and spring), thickness ("Unistrut · four 9/16 holes · 1/4 thick",
 * "B-Line · 3/8-16, 3/8 thick, short spring"); a beam clamp's rod and the flanges it takes, a coupling's rod and size,
 * an insert's channel and anchors ("B-Line · 3/8-16, tapped · flanges up to 7/8 thick"). null for other parts.
 */
export function strutFacts(spec) {
  if (!(STRUT.has(spec.family) || HANGERS.has(spec.family)) || !rowOf(spec.family, spec.size)) return null;
  const info = partInfo(spec);
  const v = (k) => info.find((f) => f.k === k)?.v;
  if (spec.family === 'channel_nut') return [v('Maker'), v('Nut')].filter(Boolean).join(' · ');
  if (spec.family === 'beam_clamp') return [v('Maker'), v('Rod'), v('Fits flanges') && `flanges ${v('Fits flanges')}`].filter(Boolean).join(' · ');
  if (spec.family === 'rod_coupling') return [v('Maker'), v('Rod'), v('Size')].filter(Boolean).join(' · ');
  if (spec.family === 'concrete_insert') return [v('Maker'), v('Channel'), v('Anchors')].filter(Boolean).join(' · ');
  if (spec.family === 'retainer_strap') return [v('Maker'), v('Strap'), v('Goes with') && `with ${v('Goes with')}`].filter(Boolean).join(' · ');
  if (spec.family === 'swivel_nut') return [v('Maker'), v('Rod'), v('Nut')].filter(Boolean).join(' · ');
  return [v('Maker'), v('Holes')?.split(/, | \(/)[0], (v('Size') || v('Legs'))?.split(', ').pop()].filter(Boolean).join(' · ');
}

/** "two 9/16 holes" (a number in words up to ten: "2 9/16 holes" reads as a mixed number). */
function holesWords(n, d) {
  const w = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
  return `${w} ${fracName(d)} hole${n === 1 ? '' : 's'}`;
}


/** A channel nut's spring in words. */
const SPRING = { regular: 'with spring', short: 'short spring', long: 'long spring', none: 'no spring' };
/** Who makes a strut or hanger part ('Unistrut' | 'B-Line'); null for the other parts. */
export function partMaker(spec0) {
  try {
    const s = normalizeSpec(spec0);
    return STRUT.has(s.family) || HANGERS.has(s.family) ? rowOf(s.family, s.size)?.brand || null : null;
  } catch { return null; }
}

/** Parts-list description (drawings, BOM CSV): "HEX CAP SCREW 3/8-16 X 1 GR 5 ZINC". */
export function partDesc(spec0) {
  const s = normalizeSpec(spec0);
  const def = DEF[s.family];
  const m = matShort(s.material).toUpperCase();
  const L = def.lengthKind === 'length' && s.length !== 'auto' ? ` X ${fracName(s.length)}` : '';
  switch (s.family) {
    case 'hex_nut': return `${s.variant === 'jam' ? 'JAM NUT' : 'HEX NUT'} ${s.size} ${m}`;
    // structural bolting (0.118.0): the way a structural parts list writes it, the grade after the comma
    // ("5/8-11 x 2 HEAVY HEX STRUCTURAL BOLT, F3125 A325")
    case 'structural_bolt': return `${s.size}${s.length === 'auto' ? '' : ` x ${fracName(s.length)}`} HEAVY HEX STRUCTURAL BOLT, F3125 ${m}`;
    case 'heavy_hex_nut': return `${s.size} HEAVY HEX NUT, ${m}`;
    case 'hardened_washer': return `${s.size} HARDENED WASHER, ${m}`;
    case 'beveled_washer': return `${s.size} BEVELED WASHER 1:6, ${m}`;
    case 'blind_rivet': return `BLIND RIVET ${s.size} ${s.length === 'auto' ? '' : `${s.length} `}${m}`.replace(/\s+/g, ' ').trim();
    case 'ball_bearing': return `BALL BEARING ${s.size}${s.variant === 'open' ? '' : `-${s.variant}`}`;
    case 'pillow_block': return `PILLOW BLOCK BEARING ${s.size}`;
    case 'nema_motor': return `STEPPER MOTOR ${s.size} ${Math.round(Number(s.length) * 25.4)}MM BODY`;
    case 'rack_cabinet': {
      const r = rowOf('rack_cabinet', s.size);
      return `RACK CABINET ${r.maker} ${r.series} ${r.model} ${r.u}U ${r.W_mm} X ${r.D_mm} MM`.toUpperCase();
    }
    case 'floor_panel': return `RAISED FLOOR PANEL ${rowOf('floor_panel', s.size).maker} ${s.size} 24 X 24`.toUpperCase();
    case 'channel_nut': {
      const r = rowOf(s.family, s.size);
      return `CHANNEL NUT ${r.brand} ${s.size} ${r.thread} ${SPRING[r.spring]} ${m}`.toUpperCase();
    }
    case 'strut_washer': {
      const r = rowOf(s.family, s.size);
      return `SQUARE WASHER ${r.brand} ${s.size} ${r.bolt} ${m}`.toUpperCase();
    }
    case 'strut_plate':
    case 'strut_angle':
    case 'strut_z':
    case 'strut_u': {
      const r = rowOf(s.family, s.size);
      return `${r.words.replace('°', ' DEG')} ${r.brand} ${s.size} ${m}`.toUpperCase();
    }
    case 'strut_angular': {
      const r = rowOf(s.family, s.size);
      return `${r.words} ${r.angle} DEG ${r.angle_kind === 'between' ? 'APART' : 'BEND'} ${r.brand} ${s.size} ${m}`.toUpperCase();
    }
    case 'beam_clamp':
    case 'rod_coupling':
    case 'retainer_strap':
    case 'swivel_nut': {
      const r = rowOf(s.family, s.size);
      return `${r.words} ${r.brand} ${s.size} ${m}`.toUpperCase();
    }
    case 'concrete_insert': {
      const r = rowOf(s.family, s.size);
      return `${r.words} ${r.brand} ${insertPn(s) || s.size} X ${fracName(s.length)} ${m}`.toUpperCase();
    }
    default: return `${def.descName} ${s.size}${L} ${m}`.trim();
  }
}

/** Facts for the info card: [{k, v}] (inches written as fractions or decimals the way the tables print them). */
export function partInfo(spec0) {
  const s = normalizeSpec(spec0);
  const f = partFamily(s.family);
  const r = rowOf(s.family, s.size);
  const t = threadOf(s.size);
  const out = [];
  const add = (k, v) => { if (v !== undefined && v !== null && v !== '') out.push({ k, v }); };
  if (STRUT.has(s.family) || HANGERS.has(s.family)) add('Maker', r.brand);
  else add('Standard', f.standard);
  switch (s.family) {
    case 'hex_cap_screw':
      add('Head', `${inch(r.F)} across flats, ${inch(r.H)} high`);
      if (s.length !== 'auto') add('Thread length', inch(hexThreadLength(t.d, Number(s.length))));
      break;
    case 'socket_head_cap_screw':
      add('Head', `${dec(r.A)} dia, ${dec(r.H)} high`);
      add('Hex key', inch(r.J));
      break;
    case 'hex_nut':
      add('Nut', `${inch(r.F)} across flats, ${inch(s.variant === 'jam' && r.H_jam ? r.H_jam : r.H)} thick`);
      break;
    case 'structural_bolt':
      add('Head', `${inch(r.F)} across flats, ${inch(r.H)} high (heavy hex)`);
      if (s.length !== 'auto') add('Thread length', `${inch(Math.min(Number(s.length), r.LT))}${Number(s.length) <= r.LT ? ' (threaded to the head)' : ''}`);
      break;
    case 'heavy_hex_nut':
      add('Nut', `${inch(r.F)} across flats, ${inch(r.H)} thick (heavy hex)`);
      break;
    case 'hardened_washer':
      add('Washer', `${dec(r.ID)} ID, ${dec(r.OD)} OD, ${dec(r.T_min)} to ${dec(r.T_max)} thick (drawn ${dec(r.T)})`);
      break;
    case 'beveled_washer':
      add('Washer', `${inch(r.A)} square, ${dec(r.D)} hole, ${inch(r.T)} thick in the middle`);
      add('Bevel', '1:6, for tapered beam and channel flanges');
      break;
    case 'flat_washer_sae':
    case 'flat_washer_uss':
      add('Washer', `${dec(r.ID)} ID, ${dec(r.OD)} OD, ${dec(r.T)} thick`);
      break;
    case 'lock_washer':
      add('Washer', `${dec(r.ID)} ID, ${dec(r.OD)} OD, ${dec(r.T)} thick`);
      break;
    case 'self_drilling_screw':
      add('Head', `${inch(r.hex_af)} hex washer head, ${dec(r.washer_dia)} washer`);
      add('Drills', `up to ${dec(r.drill_capacity)} of steel (point ${r.point})`);
      break;
    case 'sheet_metal_screw': {
      add('Head', `${inch(r.hex_af)} hex washer head, ${dec(r.washer_dia)} washer`);
      const ph = r.pilot_hole_by_gauge || {};
      const p = Object.entries(ph).map(([ga, dia]) => `${ga} ga ${dec(dia)}`).join(', ');
      add('Pilot hole', p);
      break;
    }
    case 'blind_rivet': {
      const gr = (r.grips || []).find((g) => g.code === s.length);
      add('Drill', `${r.drill} (${dec(r.drill_dia, 4)})`);
      if (gr) add('Grip', `${dec(gr.grip_min)} to ${dec(gr.grip_max)}`);
      add('Head', `${dec(r.head_dia)} dome`);
      break;
    }
    case 'ball_bearing':
      if (r.unit === 'mm') add('Size', `${r.d} bore x ${r.D} OD x ${r.B} wide (mm)`);
      else add('Size', `${inch(r.d)} bore x ${inch(r.D)} OD x ${inch(r.B)} wide`);
      break;
    case 'pillow_block':
      add('Shaft', `${r.d} mm`);
      add('Center height', `${r.h} mm`);
      add('Bolt spacing', `${r.a} mm (holes ${r.s} mm)`);
      break;
    case 'nema_motor':
      if (typeof s.length === 'number') add('Body', `${Math.round(s.length * 25.4)} mm long (${dec(s.length)})`);
      add('Face', `${dec(r.face_sq)} square, holes on ${dec(r.hole_spacing)} (${r.hole})`);
      add('Shaft', `${dec(r.shaft_dia, 4)} dia x ${dec(r.shaft_len)}`);
      add('Pilot', `${dec(r.pilot_dia, 4)} dia`);
      break;
    case 'rack_cabinet': {
      const e = DC.eia310;
      add('Maker', `${r.maker} ${r.series} ${r.model}`);
      add('Size', `${dec(r.W, 2)} W x ${dec(r.D, 2)} D x ${dec(r.H, 2)} H (${r.W_mm} x ${r.D_mm} x ${r.H_mm} mm)`);
      add('Rails', `${r.u}U of 19" rails: ${dec(e.u, 2)} a U, holes ${dec(e.hole_centers)} apart across, ${dec(e.opening_min, 2)} clear between them`);
      add('Load rating', `${r.static_lb} lb static, ${r.dynamic_lb} lb rolling`);
      if (r.door_open_pct) add('Doors', `${r.door_open_pct}% open (perforated)`);
      break;
    }
    case 'floor_panel':
      add('Size', `${r.S_range ? `${dec(r.S_range[0])} to ${dec(r.S_range[1])}` : inch(r.S)} square, ${inch(r.t)} thick${r.corner_h ? ` (${inch(r.corner_h)} at the corners)` : ''}`);
      add('Air', r.open_pct ? `${r.open_pct}% open` : 'solid');
      if (r.design_lb) add('Load rating', `${r.design_lb} lb design${r.ultimate_lb ? `, ${r.ultimate_lb} lb ultimate` : ''}`);
      break;
    case 'strut_plate':
    case 'strut_washer':
      add('Size', `${fracName(r.len)} x ${fracName(r.shape === 'straight' ? r.w : r.wid)}, ${fracName(r.t)} thick`);
      add('Holes', r.holes === 1 ? `one ${fracName(r.hole_d)} hole, for a ${r.bolt} bolt`
        : `${holesWords(r.holes, r.hole_d)}, ${fracName(r.edge)} from the ends, ${fracName(r.pitch)} on centers`);
      break;
    case 'strut_angle':
    case 'strut_angular':
    case 'strut_z':
    case 'strut_u':
      if (s.family === 'strut_angular') add('Angle', r.angle_kind === 'between' ? `the legs ${r.angle}° apart (a ${180 - r.angle}° bend)` : `${r.angle}° bend (the legs ${180 - r.angle}° apart)`);
      if (s.family === 'strut_z') add('Offset', `${fracName(r.rise)}`);
      add('Legs', `${r.legs.map((l) => fracName(l.len)).join(' x ')} outside, ${fracName(r.w)} wide, ${fracName(r.t)} thick`);
      add('Holes', `${holesWords(r.holes, r.hole_d)} (${r.legs.map((l) => l.holes).join(' + ')} by leg)`);
      break;
    case 'channel_nut':
      add('Nut', `${r.thread}, ${fracName(r.t)} thick, ${SPRING[r.spring]}`);
      add('Fits', `${r.fits}`);
      if (r.slip_lb) add('Holds', `${r.slip_lb} lb slip, ${r.pullout_lb} lb pull-out in 12 ga channel (safety factor 3)`);
      break;
    // hangers and supports (0.99.0): the rod, what it fits, its printed loads with their basis, its listings
    case 'beam_clamp':
      // a strut-to-beam clamp holds strut, not a rod: what strut, and the bolts it comes with
      if (r.strut_clamp) {
        add('Holds strut', r.strut_clamp.holds);
        add('Bolts', r.strut_clamp.bolts);
      } else add('Rod', r.hole.kind === 'clear' ? `${r.rod}, through a ${fracName(r.hole.d)} clear hole` : `${r.hole.thread}, tapped`);
      add('Fits flanges', `${r.flange_min ? `${fracName(r.flange_min)} to ${fracName(r.flange_max)}` : `up to ${fracName(r.flange_max)}`} thick${r.flange_width_range ? `, ${fracName(r.flange_width_range[0])} to ${fracName(r.flange_width_range[1])} wide` : ''}${r.top_only ? ', on top of the beam' : ''}`);
      add('Size', `${fracName(r.H)} high, ${fracName(r.L)} long, ${fracName(r.W)} wide`);
      if (r.screw) add('Set screw', `${r.screw.thread} x ${fracName(r.screw.L)} ${r.screw.head.kind === 'hex' ? 'hex' : 'square'} head${r.screw.nut === false ? '' : ', with lock nut'}`);
      if (r.clamped_by) add('Clamped by', r.clamped_by);
      add('Design load', loadWords(r.load));
      if (r.listings?.length) add('Listed', r.listings.join(', '));
      break;
    case 'rod_coupling':
      add('Rod', r.thread2 ? `${r.thread} to ${r.thread2}` : r.thread);
      add('Size', `${inch(r.L)} long, ${inch(r.af)} across flats`);
      if (r.load.length) add('Design load', loadWords(r.load));
      break;
    case 'retainer_strap':
      add('Strap', `${fracName(r.L)} long, ${fracName(r.width)} wide, ${dec(r.thickness)} thick`);
      if (r.flange_width) add('Fits flanges', `${fracName(r.flange_width)} wide${r.flange_max ? `, up to ${fracName(r.flange_max)} thick` : ''}`);
      add('Goes with', goesWith(r.used_with));
      break;
    case 'swivel_nut':
      add('Rod', r.thread);
      add('Nut', `${inch(r.square)} square, ${inch(r.height)} high`);
      break;
    case 'concrete_insert': {
      const pn = insertPn(s);
      const ln = r.lengths.find((l) => l.pn === pn);
      add('Channel', `${r.channel_name}, ${fracName(r.w)} x ${fracName(r.h)}, 12 ga`);
      add('Length', pn ? `${fracName(s.length)} (${pn})` : `${fracName(s.length)} (not a printed length)`);
      add('Anchors', `tabs ${fracName(r.anchor.rise)} high every ${fracName(r.anchor.pitch)}`);
      add('Design load', loadWords(ln?.load?.length ? ln.load : r.load));
      if (ln?.min_spacing) add('Point loads', `at least ${ln.min_spacing} apart`);
      add('Rod', `on a ${r.channel_name} channel nut in its slot`);
      break;
    }
    default:
  }
  if (STRUT.has(s.family) || HANGERS.has(s.family)) {
    if (r.equiv) add('Equivalent', `${r.brand === 'B-Line' ? 'Unistrut' : 'B-Line'} ${r.equiv}`);
    add('Catalog', `${r.brand === 'B-Line' ? 'B-Line SS-18' : 'Unistrut 17A'} p. ${r.pages.join(', ')}`);
  }
  // Rule: every printed size exact, the rest from a listing, the drawing or the printed weight
  if (HANGERS.has(s.family)) add('Shape', 'Drawn from the catalog picture');
  if (t && (DEF[s.family].screw || s.family === 'hex_nut' || s.family === 'heavy_hex_nut' || s.family === 'threaded_rod')) {
    add('Tap drill', `${t.tap_drill} (${dec(t.tap_drill_dia, 4)})`);
    if (t.clearance_close > 0 && t.clearance_normal > 0) add('Clearance hole', `${dec(t.clearance_close)} close, ${dec(t.clearance_normal)} normal`);
  }
  add('Material', PART_MATERIALS[s.material]?.label);
  if ((s.family === 'structural_bolt' || s.family === 'heavy_hex_nut') && t?.verify) add('Note', 'The tap drill of this size is from one published chart and its clearance holes are not in the tables: check them against ASME B18.2.8');
  if (HANGERS.has(s.family)) add('Note', [r.note, notPrintedWords(r)].filter(Boolean).join(' '));
  else if (STRUT.has(s.family)) { if (r.note) add('Note', r.note); } else if (r?.verify) add('Note', DEF[s.family].table === DC.rack_cabinet || DEF[s.family].table === DC.floor_panel
    ? 'The maker\'s sheets disagree on a value of this one: check it against the current datasheet'
    : 'One size value in this table is single-sourced: check it against the supplier drawing');
  return out;
}

/**
 * What a hanger part's catalog does not print, short, for the end of its card's Note (as a strut part's Note says "read
 * off the maker's drawing"): up to three sizes by name from each source, and how close the model weighs: "Top jaw,
 * bottom jaw, body width and more read off the maker's drawing; set screw head from a distributor's listing; the model
 * weighs within 16% of the printed weight."
 */
function notPrintedWords(r) {
  const sf = r.sizes_from || {};
  // a size's name without its value ("top jaw 1/2" -> "top jaw"; "J-hook bend: mouth 1" -> "J-hook bend")
  const nameOf = (x) => {
    const y = x.replace(/\s*\([^)]*\)/g, '').split(':')[0].trim();
    const z = y.replace(/\s+\d.*$/, '').trim();
    return !z || /\b(of|the|a)$/.test(z) ? y : z;
  };
  const list = (k) => {
    const n = [...new Set((sf[k] || []).map(nameOf))];
    const few = n.slice(0, 3);
    if (!few.length) return '';
    if (n.length > 3) return `${few.join(', ')} and more`;
    return few.length > 1 ? `${few.slice(0, -1).join(', ')} and ${few[few.length - 1]}` : few[0];
  };
  const parts = [['drawing', 'read off the maker\'s drawing'], ['listing', 'from a distributor\'s listing'], ['weight', 'worked out from the printed weight']]
    .map(([k, w]) => (list(k) ? `${list(k)} ${w}` : '')).filter(Boolean);
  const chk = r.lengths ? Math.max(...r.lengths.map((l) => Math.abs(l.weight_check || 0))) : Math.abs(r.weight_check || 0);
  if (Number.isFinite(chk)) parts.push(`the model weighs within ${Math.max(1, Math.round(chk * 100))}% of the printed weight`);
  const t = parts.join('; ');
  return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : '';
}

/** The clamps a strap goes with, in plain words: "P1648S to P1651S, P2398S and P2403S" (the pages' "thru" and "&"). */
function goesWith(u) {
  const a = (Array.isArray(u) ? u : [u]).filter(Boolean).map((x) => String(x).replace(/\s+thru\s+/gi, ' to ').replace(/\s*&\s*/g, ' and '));
  return a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0];
}

/** Printed loads in words, each with its basis: "700 lb (most allowed, safety factor 4)"; "2000 lb per foot (...)". */
function loadWords(loads) {
  return (loads || []).map((l) => `${l.lb} lb${l.per === 'ft' ? ' per foot' : ''}${l.basis ? ` (${l.basis})` : ''}`).join('; ');
}

/** Density of a part's material (lb/in³). */
export const partDensity = (spec) => PART_MATERIALS[normalizeSpec(spec).material]?.density || 0.2836;

/** Supplier search text for a part ("3/8-16 x 1 hex cap screw grade 5 zinc"). */
export function partSearchText(spec0) {
  return partName(spec0).replace(/,/g, '').replace(/ \(fit\)| x \(fit\)/g, '').toLowerCase();
}

// ------------------------------------------------------------------ search (automation, the picker filter)
const FAMILY_WORDS = [
  // structural bolting (0.118.0): by the bolt's, nut's or washer's own words or its grade
  ['structural_bolt', /\b(structural\s*bolts?|a325|a490|f3125|heavy[- ]?hex\s*(structural\s*)?bolts?)\b/],
  ['heavy_hex_nut', /\b(heavy[- ]?hex\s*nuts?|a563|a194|(dh|2h)\s*nuts?|structural\s*nuts?)\b/],
  ['hardened_washer', /\b(f436|hardened\s*washers?|structural\s*washers?)\b/],
  ['beveled_washer', /\b(bevel(l)?ed\s*washers?|tapered\s*washers?|bevel\s*washers?)\b/],
  ['hex_cap_screw', /\b(hex(\s|-)?(cap|head)?\s*(screw|bolt)s?|hhcs|bolts?|cap screws?)\b/],
  ['socket_head_cap_screw', /\b(socket(\s|-)?head|shcs|allen|socket cap)\b/],
  ['hex_nut', /\b(nuts?|jam)\b/],
  ['lock_washer', /\b(lock|split)\s*washers?\b/],
  ['flat_washer_uss', /\buss\b/],
  ['flat_washer_sae', /\b(flat\s*)?washers?\b|\bsae\b/],
  ['threaded_rod', /\b(threaded\s*rod|all\s*-?thread|allthread|rod)\b/],
  ['self_drilling_screw', /\b(tek|self(\s|-)?drill(ing)?|drill\s*point)\b/],
  ['sheet_metal_screw', /\b(zip|sheet\s*metal\s*screws?|type\s*ab|tapping)\b/],
  ['blind_rivet', /\b(rivets?|pop)\b/],
  ['pillow_block', /\b(pillow|ucp\d*)\b/],
  ['ball_bearing', /\bbearings?\b/],
  ['nema_motor', /\b(nema|stepper|motor)\b/],
  ['rack_cabinet', /\b(racks?|cabinets?|enclosures?|netshelter|smartrack|\d{2}\s*u)\b/],
  ['floor_panel', /\b(raised\s*floor|access\s*floor|floor\s*(panels?|tiles?)|perf(orated)?|grates?|tiles?|concore|directperf|grateaire|directaire)\b/],
  ['channel_nut', /\b((channel|strut|spring|unistrut|b-?line)\s*nuts?|nuts?\s*(with|w\/)\s*spring)\b/],
  ['strut_washer', /\bsquare\s*washers?\b/],
  ['strut_plate', /\b((splice|flat|corner|tee|strut)\s*plates?|plate\s*fittings?)\b/],
  ['strut_angle', /\b((90|ninety)\s*(°|deg(ree)?s?)?\s*(angle\s*)?(fittings?|angles?|brackets?)|(corner\s*)?angle\s*fittings?|corner\s*angles?|angles?)\b/],
  ['strut_angular', /\b((7\.5|15|22\.5|30|37\.5|45|52\.5|60|67\.5|75|82\.5)\s*(°|deg(ree)?s?)\s*(angle\s*)?(fittings?|angles?|brackets?)?|(open|closed|angular|angled)\s*(angle\s*)?fittings?)/],
  ['strut_z', /\bz[- ]?(shaped?\s*)?fittings?\b/],
  ['strut_u', /\bu[- ]?(shaped?\s*)?fittings?\b/],
  // hangers and supports (0.99.0)
  ['beam_clamp', /\b(beam\s*clamps?|c[- ]?clamps?|c[- ]?type(\s*beam)?\s*clamps?|flange\s*clamps?|wedge\s*(c[- ]?)?clamps?|wide[- ]?(jaw|throat)\s*(c[- ]?)?clamps?|universal\s*clamps?)\b/],
  ['rod_coupling', /\b((rod\s*)?coupl(ing|er)s?(\s*nuts?)?|reduc(ing|er)s?)\b/],
  ['concrete_insert', /\b((continuous\s*)?(concrete\s*)?inserts?)\b/],
  ['retainer_strap', /\b(retain(er|ing)\s*straps?|beam\s*clamp\s*straps?)\b/],
  ['swivel_nut', /\bswivel\s*nuts?\b/],
];
/** A query about strut parts: their words, or a maker's part number (P1026, B101, N228). */
const STRUT_QUERY = /\b(strut|unistrut|b-?line|channel\s*nuts?|square\s*washers?|splice\s*plates?|plate\s*fittings?|angle\s*fittings?|[zu][- ]?fittings?|[pbn]\d{3,4}[a-z]?(-\d{3,4})?)\b/;
/** A query about structural bolting (0.118.0): its parts' words or grades. */
const STRUCT_QUERY = /\b(structural|heavy[- ]?hex|a325|a490|f3125|a563|a194|dh|2h|f436|hardened|bevel(l)?ed)\b/;
/** A query about hangers and supports: their words or the makers' part numbers for them. */
const HANGER_QUERY = /\b(beam\s*clamps?|c[- ]?clamps?|flange\s*clamps?|coupl(ing|er)s?|inserts?|hangers?|retain(er|ing)\s*straps?|swivel|hrcn\d*|b65[56]|pfl050t?|6[78]ss|b[235]2-i|p33\d\d)/;

/**
 * Part numbers the makers print that the library does not have yet (hangers.json's and strut.json's not_yet), each with
 * why: a search that names one says so by name. [{pn, key (its words for matching), why, never}]
 */
const NOT_YET = [...HG.not_yet, ...ST.not_yet].filter((n) => n.pns).flatMap((n) => n.pns.map((pn) => ({ pn, key: pnKey(pn), why: n.why, never: !!n.never })));
/** The same, the longest first: a query naming "P2867-9" names that part, not "P2867". */
const NOT_YET_LONGEST = [...NOT_YET].sort((a, b) => b.key.length - a.key.length);
function pnKey(pn) { return String(pn).toLowerCase().replace(/["”]/g, ' ').replace(/\s+/g, ' ').trim(); }
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Does a query name a part number (as a whole: B22-I-3 is not B22-I-32; "b656-1/2x3/8" is the B656-1/2 x 3/8)? */
const namesPn = (q, key) => new RegExp(`(^|[^a-z0-9])${escRe(key).replace(/ x /g, '\\s*x\\s*')}($|[^a-z0-9/])`).test(q);
/** The refusal for part numbers the library does not have: "the parts library has no P2898-62 yet: why". */
function notYetRefusal(q) {
  const hit = NOT_YET_LONGEST.find((n) => namesPn(q, n.key));
  if (hit) return `the parts library has no ${hit.pn}${hit.never ? '' : ' yet'}: ${hit.why}`;
  return null;
}
/**
 * A series named without its size ("p1640", "b444", "65xt") when none of it is in the library: refused by name, with
 * every part number of it that waits and why ("the parts library has no P1640 yet (P1640-025, P1640-037 or P1640-050):
 * why"; parts that wait for different reasons each with theirs).
 */
function notYetSeries(q) {
  const hits = NOT_YET.filter((n) => { const k = n.key.split(/[- ]/)[0]; return k.length >= 4 && /\d/.test(k) && namesPn(q, k) && n.key !== k; });
  if (!hits.length) return null;
  const series = hits[0].key.split(/[- ]/)[0].toUpperCase();
  const list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} or ${a[a.length - 1]}` : a[0]);
  const byWhy = new Map();
  for (const h of hits) byWhy.set(h.why, [...(byWhy.get(h.why) || []), h.pn]);
  if (byWhy.size === 1) return `the parts library has no ${series} yet (${list(hits.map((h) => h.pn))}): ${hits[0].why}`;
  return `the parts library has no ${series} yet: ${[...byWhy].map(([why, pns]) => `${list(pns)}: ${why}`).join('; ')}`;
}

/** A query that is a part number: one word of letters and digits ("P1640", "B444", "65XT", "UCP205", "6204-2RS"). */
const PN_SHAPED = /^(?=[a-z0-9-]*[a-z])(?=[a-z0-9-]*\d)[a-z0-9]+(-[a-z0-9]+)*$/;
/** Does a match answer a part-number query: its part number named, its series ("b3363": B3363-6), or the size it extends ("6204zz")? */
function answersPn(q, m) {
  const keys = [pnKey(m.spec.size), m.spec.family === 'concrete_insert' && insertPn(m.spec) ? pnKey(insertPn(m.spec)) : null].filter(Boolean);
  const flat = (t) => t.replace(/[\s-]/g, '');
  return keys.some((k) => namesPn(q, k) || q.startsWith(k) || (k.startsWith(q) && /^[- ]/.test(k.slice(q.length))) || flat(q) === flat(k));
}

/**
 * Hardware people ask for that the library does not have: asking for it must not quietly give something else (a plain
 * hex nut for a nylon-insert lock nut). [words, what it is].
 */
const NOT_IN_LIBRARY = [
  [/\bny-?lo(c|ck)s?\b|\bnylon[- ]?insert|\bstover\b|\bprevailing[- ]torque\b|\block\s*nuts?\b/, 'nylon-insert or prevailing-torque lock nuts (it has hex and jam nuts)'],
  [/\bwing\s*(nut|bolt|screw)s?\b/, 'wing nuts'],
  [/\bcarriage\b/, 'carriage bolts'],
  [/\blag\b/, 'lag screws'],
  [/\bfender\b/, 'fender washers'],
  [/\b(flat|pan|button|truss|oval|round|cheese|fillister)[- ]?head\b/, 'flat, pan, button or truss head machine screws'],
  [/\bmachine\s*screws?\b/, 'machine screws (the library has hex and socket head cap screws)'],
  [/\b(wood|drywall|deck|concrete|tapcon|masonry)\s*screws?\b/, 'wood, drywall, deck or concrete screws'],
  [/\bset\s*screws?\b|\bgrub\s*screws?\b/, 'set screws'],
  [/\bu-?bolts?\b/, 'U-bolts'],
  [/\beye\s*bolts?\b/, 'eye bolts'],
  [/\bshoulder\b/, 'shoulder bolts'],
  [/\bthumb\s*screws?\b/, 'thumb screws'],
  [/\banchors?\b|\bwedge\b(?!\s*(c[- ]?)?clamps?)|\btoggle\b|\bmolly\b/, 'anchors'],
  [/\b(flange|serrated|acorn|cap|square|castle|castellated|slotted|k-?lock|keps|t-?slot|drop-?in|t)[- ]?nuts?\b/, 'flange, acorn, square, castle, K-lock or T-slot nuts (it has hex and jam nuts)'],
  [/\b(clevis|cotter|dowel|roll|spring|hitch)\s*pins?\b/, 'pins'],
  // (0.118.0: A325 and A490 are the structural bolts' grades, and they and their nuts and washers come hot-dip galvanized)
  [/\b(gr(ade)?\s*2|316|brass|bronze|nylon|titanium|hot[- ]?dip|hdg|galvani[sz]ed)\b/, 'parts in that grade or material (it has zinc-plated steel, Grade 5, Grade 8, black-oxide alloy steel and 18-8 / 410 stainless; structural bolts, heavy hex nuts and F436 washers come hot-dip galvanized)', 'notStrut'],
  // hangers and supports the library does not have yet (0.99.0): each kind by name (its part numbers say why one by one)
  // (strut-to-beam clamps, wedge, wide jaw and universal clamps are here since 0.99.0's second round; J-bolt clamps not yet)
  [/\bj[- ]?bolts?\b/, 'J-bolt beam clamps yet (they come in the next update)'],
  [/\b(clevis(\s*hangers?)?|swing\s*hangers?|j[- ]?hooks?|(rod\s*)?stiffeners?|cradle\s*clips?|slip[- ]?on(\s*lock)?\s*nuts?|buzz\s*nuts?|hot\s*rods?|rapid\s*rods?|kwik\s*washers?)\b/, 'clevis or swing hangers, J-hooks, rod stiffeners, slip-on nuts, hot rods or Rapid Rod hangers yet (they come in a later update)'],
  [/\b(spot|deck|heavy[- ]?duty)\s*(concrete\s*)?inserts?\b/, 'spot, deck or heavy duty concrete inserts yet (it has continuous inserts: B-Line B22-I, B32-I and B52-I, and Unistrut\'s P3300 series)'],
  [/\bfiberglass\b|\bfrp\b/, 'fiberglass parts'],
  [/\b(pipe|conduit|tube|tubing)\s*clamps?\b|\bcush-?a-?clamps?\b/, 'strut pipe or conduit clamps yet'],
  [/\b(wing[- ]?(shaped?\s*)?fittings?|post\s*bases?|end\s*caps?|frame\s*caps?)\b/, 'wing strut fittings, post bases or end caps yet (it has channel nuts, square washers, flat plates, 90° and angled fittings, Z and U fittings)'],
  [/\bmetric\b|\bm\d{1,2}(x\d|\b)/, 'metric fasteners (the fasteners are inch sizes)'],
  [/\b(pedestals?|stringers?|ladder\s*racks?|cable\s*trays?|basket\s*trays?|wire\s*baskets?|containment)\b/, 'raised floor pedestals or stringers, ladder rack, cable tray or aisle containment yet (it has rack cabinets and raised floor panels)'],
];

/**
 * Search the library in shop words: {matches: [{spec, name, score, notes}], refused: null | 'what the library lacks'}.
 * A part the library does not have is refused rather than swapped; a family named without a size gives its default
 * size (noted); a screw length that is not a stock length gives the nearest stock length (noted; rod is cut to length).
 */
export function searchParts(query, { limit = 8 } = {}) {
  const q = String(query || '').toLowerCase().replace(/["”]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return { matches: [], refused: null };
  // a maker's part number the library does not have yet is refused by name ("the parts library has no P2898-62 yet: ...")
  const byName = notYetRefusal(q);
  if (byName) return { matches: [], refused: byName };
  const strutQ = STRUT_QUERY.test(q) || HANGER_QUERY.test(q);
  // a hanger part named by its part number is that part, whatever else its name says ("... U-Bolt and J-Hook")
  const namesHanger = /\d/.test(q) && [...HANGERS].some((f) => sizesOf(f).some((z) => namesPn(q, pnKey(z))));
  // structural bolting (0.118.0): an A490 bolt is never hot-dip galvanized (ASTM F3125 does not allow it)
  if (/\ba490\b/.test(q) && /\b(hot[- ]?dip(ped)?|hdg|galv(ani[sz]ed)?)\b/.test(q)) return { matches: [], refused: 'the parts library has no hot-dip galvanized A490 bolts: ASTM F3125 does not allow galvanizing Grade A490 (use A325 hot-dip galvanized, or A490 plain)' };
  const structQ = STRUCT_QUERY.test(q);
  const missing = !namesHanger && NOT_IN_LIBRARY.find(([re, , onlyIf]) => re.test(q) && !(onlyIf === 'notStrut' && (strutQ || structQ)));
  if (missing) return { matches: [], refused: `the parts library has no ${missing[1]}` };
  // a part number asked for is that part or its series, never another family's near match ("P1640" is no 1640 bearing)
  const pnShaped = PN_SHAPED.test(q);
  const matches = findParts(q, { limit }).filter((m) => !pnShaped || answersPn(q, m));
  if (matches.length) return { matches, refused: null };
  // a strut or hanger part asked for in a finish it is not made in ("hrcn050 stainless"): said, with what it comes in
  const fin = FINISH_IDS.find((m) => materialWords(m).test(q));
  if (fin) {
    const bare = findParts(q.replace(new RegExp(materialWords(fin).source, 'g'), ' '), { limit }).filter((m) => STRUT.has(m.spec.family) || HANGERS.has(m.spec.family));
    if (bare.length) {
      const sizes = [...new Set(bare.map((m) => m.spec.size))], fam = bare[0].spec.family;
      const ser = HANGERS.has(fam) ? [...new Set(sizes.map(seriesOf))] : [];
      const what = sizes.length === 1 ? (fam === 'concrete_insert' && insertPn(bare[0].spec)) || sizes[0] : ser.length === 1 && ser[0] ? ser[0].toUpperCase() : `${DEF[fam].label.replace(/\b[A-Z](?=[a-z])/g, (c) => c.toLowerCase())}s like that`;
      const ids = [...new Set(bare.flatMap((m) => materialIds(m.spec.family, m.spec.size)))].map((id) => PART_MATERIALS[id].short);
      const list = ids.length > 1 ? `${ids.slice(0, -1).join(', ')} or ${ids[ids.length - 1]}` : ids[0];
      return { matches: [], refused: `the parts library has no ${what} in ${PART_MATERIALS[fin].short}: ${sizes.length === 1 ? 'it comes' : 'they come'} ${list}` };
    }
  }
  const series = notYetSeries(q);
  if (series) return { matches: [], refused: series };
  if (pnShaped) return { matches: [], refused: `the parts library has no ${q.toUpperCase()}` };
  const fams = familiesIn(q);
  // a flange no beam clamp here takes ("1-1/4 flange beam clamp"): said, not swapped for one that does not fit
  const fl = flangeIn(q);
  if (fl && fams.includes('beam_clamp')) {
    const most = Math.max(...sizesOf('beam_clamp').map((z) => rowOf('beam_clamp', z).flange_max));
    if (fl > most + 1e-9) return { matches: [], refused: `the parts library has no beam clamp for a ${fracName(fl)} flange yet (the thickest flange its clamps take is ${fracName(most)})` };
  }
  // a maker named for strut parts only the other one makes here ("b-line 45": B-Line's angled fittings are not in yet)
  const maker = /\bb-?line\b|\beaton\b/.test(q) ? 'B-Line' : /\bunistrut\b/.test(q) ? 'Unistrut' : null;
  if (maker && fams.length && fams.every((f) => STRUT.has(f) && !sizesOf(f).some((z) => rowOf(f, z).brand === maker))) {
    const what = fams.map((f) => `${DEF[f].label.replace(/\b[A-Z](?=[a-z])/g, (c) => c.toLowerCase())}s`).join(' or ');
    return { matches: [], refused: `the parts library has no ${maker} ${what} yet (only ${maker === 'B-Line' ? 'Unistrut' : 'B-Line'}'s)` };
  }
  // a family without a size: its default size (a finish asked for: the first size made in it, as find_part's sizes are)
  const out = fams.map((family) => {
    const mat = DEF[family].materials.find((m) => materialWords(m).test(q));
    const sizes = sizesOf(family);
    const def = normalizeSpec({ family });
    const size = mat && !materialIds(family, def.size).includes(mat) ? sizes.find((z) => materialIds(family, z).includes(mat)) || def.size : def.size;
    const n = normalizeSpec({ family, size, ...(mat ? { material: mat } : {}) });
    return { spec: n, name: partName(n), score: 1, notes: [`no size given: ${n.size === def.size ? 'the default' : `the first one made ${PART_MATERIALS[mat].short}`} ${n.size}${typeof n.length === 'number' ? ` x ${fracName(n.length)}` : ''}`] };
  });
  return { matches: out.slice(0, limit), refused: null };
}

/** The families a query names; the more specific one wins ("socket head cap screw" also says "cap screw"). */
function familiesIn(q) {
  let fams = FAMILY_WORDS.filter(([, re]) => re.test(q)).map(([id]) => id);
  const drop = (more, less) => { if (fams.includes(more)) fams = fams.filter((x) => !less.includes(x)); };
  drop('socket_head_cap_screw', ['hex_cap_screw']);
  // structural bolting (0.118.0): "a325 bolt" is no cap screw, a heavy hex nut no plain one, an F436 washer no flat one;
  // a nut or a washer asked for by its bolt's grade ("5/8 a325 nut") is the nut or washer
  drop('structural_bolt', ['hex_cap_screw']);
  drop('heavy_hex_nut', ['hex_nut']);
  drop('hardened_washer', ['flat_washer_sae', 'flat_washer_uss']);
  drop('beveled_washer', ['hardened_washer', 'flat_washer_sae', 'flat_washer_uss', 'strut_washer']);
  if ((fams.includes('heavy_hex_nut') || fams.includes('hardened_washer') || fams.includes('beveled_washer')) && !/\bbolts?\b/.test(q)) fams = fams.filter((x) => x !== 'structural_bolt');
  drop('lock_washer', ['flat_washer_sae', 'flat_washer_uss']);
  drop('flat_washer_uss', ['flat_washer_sae']);
  drop('pillow_block', ['ball_bearing']);
  drop('self_drilling_screw', ['sheet_metal_screw']);
  drop('channel_nut', ['hex_nut']);
  drop('swivel_nut', ['hex_nut']);
  drop('strut_washer', ['flat_washer_sae', 'flat_washer_uss', 'lock_washer']);
  drop('strut_angular', ['strut_angle']);
  // a beam clamp or a coupling named with its rod ("3/8 rod beam clamp") is the clamp or coupling, not the rod; a coupling nut
  // is a coupling
  drop('beam_clamp', ['threaded_rod']);
  drop('rod_coupling', ['threaded_rod', 'hex_nut']);
  drop('concrete_insert', ['threaded_rod']);
  // with strut named, a bare angle is a fitting's: "unistrut 90" (a 90° angle fitting), "b-line 45" (an angled one)
  if (STRUT_QUERY.test(q) && !fams.some((f) => f === 'strut_angle' || f === 'strut_angular')) {
    if (/\b90\b/.test(q)) fams.push('strut_angle');
    else if (/\b(7\.5|15|22\.5|30|37\.5|45|52\.5|60|67\.5|75|82\.5)\b|\b(angled|angular)\b/.test(q)) fams.push('strut_angular');
  }
  return fams;
}

/** Parse a free-text part ("1/4-20 x 1 hex bolt", "#8 x 1/2 zip screw", "6204 bearing", "nema 23") into ranked specs. */
export function findParts(query, { limit = 8 } = {}) {
  const q = String(query || '').toLowerCase().replace(/["”]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return [];
  const fams = familiesIn(q);
  // a hanger's part number named outright is a candidate whatever family words it carries ("P2898-75" is no 75° fitting)
  const pnFams = /\d/.test(q) ? [...HANGERS].filter((f) => sizesOf(f).some((z) => namesPn(q, pnKey(z)))) : [];
  const candidates = fams.length ? [...new Set([...fams, ...pnFams])] : PART_FAMILIES.map((f) => f.id);
  // sizes are read with the length ("x 1-1/4") taken out, so a length never reads as a size
  const qs = q.replace(/\bx\s*\d+(?:[- ]\d+\/\d+)?(?:\/\d+)?(?:\.\d+)?/, ' ');
  const out = [];
  let namedOut = false;
  for (const family of candidates) {
    const sizes = sizesOf(family);
    for (const size of sizes) {
      const hm = HANGERS.has(family) ? hangerMatch(q, family, size) : null;
      const score = hm ? hm.score : EQUIPMENT.has(family) ? equipmentScore(q, family, size) : STRUT.has(family) ? strutScore(q, family, size) : sizeScore(qs, family, size);
      if (score <= 0) continue;
      const spec = { family, size };
      const def = DEF[family];
      const notes = [];
      // a continuous insert: the length its part number names, or any length asked for (cut, as threaded rod is)
      if (hm?.length) spec.length = hm.length;
      else if (def.lengthKind === 'length') {
        const L = lengthIn(q, size);
        const stock = lengthsOf(family, size);
        if (L && family !== 'threaded_rod' && family !== 'concrete_insert' && stock.length && !stock.some((x) => Math.abs(x - L) < 1e-6)) {
          // screws come in stock lengths: the nearest one, said out loud
          spec.length = nearest(stock, L);
          notes.push(`${fracName(L)}" is not a stock length of ${size} ${def.label.toLowerCase()}s (${fracName(stock[0])}" to ${fracName(stock[stock.length - 1])}"): ${fracName(spec.length)}"`);
        } else if (L) spec.length = L;
      } else if (def.lengthKind === 'grip') {
        const m = q.match(/\b(\d{1,2})-(\d{1,2})\b/);
        if (m) spec.length = `${m[1]}-${m[2]}`;
      } else if (def.lengthKind === 'body') {
        const m = q.match(/(\d+(?:\.\d+)?)\s*mm/);
        if (m) spec.length = nearest(lengthsOf(family, size), +m[1] / 25.4);
      }
      if (family === 'hex_nut' && /\bjam\b/.test(q)) spec.variant = 'jam';
      if (family === 'ball_bearing') spec.variant = /\bzz\b|shield/.test(q) ? 'ZZ' : /\bopen\b/.test(q) ? 'open' : '2RS';
      let wanted = null;
      for (const m of def.materials) if (materialWords(m).test(q)) { spec.material = m; wanted = m; }
      const n = normalizeSpec(spec);
      // a strut or hanger part not made in the finish asked for is left out (B-Line's channel nuts come zinc plated only),
      // as is one whose family is made in none of the finishes asked for (couplings are not hot-dip galvanized)
      const named = hm?.exact || (STRUT.has(family) && score >= 4);
      if ((wanted && (STRUT.has(family) || HANGERS.has(family)) && n.material !== wanted) ||
        (!wanted && (STRUT.has(family) || HANGERS.has(family)) && FINISH_IDS.some((m) => materialWords(m).test(q)))) {
        if (named) namedOut = true;
        continue;
      }
      out.push({ spec: n, name: partName(n), score: score + (fams.length ? 1 : 0), notes, ...(named ? { exact: true } : {}) });
    }
  }
  out.sort((a, b) => b.score - a.score);
  // a maker's part number named outright is that part, not every part of a size in it ("67SS-3/8" is no 3/8 washer);
  // named in a finish it is not made in, it is nothing else either ("hrcn 1/2 stainless" is no stainless washer)
  const exact = out.filter((m) => m.exact);
  if (!exact.length && namedOut) return [];
  return (exact.length ? exact : out).slice(0, limit).map(({ exact: _e, ...m }) => m);
}

const LB_PER_KG = 2.20462;
/**
 * Weight of one part in pounds: the published mass where the tables have one (metric ball bearings, stepper motors of
 * a published body length, rack cabinets, a floor panel whose sheet prints its weight), null for bought equipment
 * whose sheet prints none, else the model's volume (in³) times its material's density.
 */
export function partWeight(spec0, volume) {
  let s;
  try { s = normalizeSpec(spec0); } catch { return 0; }
  const r = rowOf(s.family, s.size);
  if (s.family === 'ball_bearing' && r?.mass_kg) return r.mass_kg * LB_PER_KG;
  // bought equipment: the maker's printed weight, or none (null) where the sheets print none
  if (s.family === 'rack_cabinet') return r?.weight_lb ?? null;
  if (s.family === 'floor_panel') return r?.weight_psf ? r.weight_psf * (r.S / 12) ** 2 : null;
  // strut parts: the maker's printed weight (per 100 pieces / 100)
  if (STRUT.has(s.family)) return r?.weight_lb ?? null;
  // hangers and supports: the printed weight; a continuous insert at a length its catalog does not print, by the
  // printed lengths on either side (straight between them, and past the last two beyond them)
  if (s.family === 'concrete_insert' && r) {
    const L = Number(s.length), ls = r.lengths;
    const hit = ls.find((l) => Math.abs(l.L - L) < 1e-6);
    if (hit) return hit.weight_lb;
    let i = ls.findIndex((l) => l.L > L);
    if (i <= 0) i = i === 0 ? 1 : ls.length - 1;
    const a = ls[i - 1], b = ls[i];
    return Math.max(0, a.weight_lb + ((b.weight_lb - a.weight_lb) * (L - a.L)) / (b.L - a.L));
  }
  if (HANGERS.has(s.family)) return r?.weight_lb ?? null;
  if (s.family === 'nema_motor' && r?.body_masses_g && typeof s.length === 'number') {
    const i = (r.body_lengths || []).findIndex((L) => Math.abs(L - s.length) < 1e-4);
    const g = i >= 0 ? r.body_masses_g[i] : null;
    if (g) return (g / 1000) * LB_PER_KG;
  }
  return (Number(volume) || 0) * (PART_MATERIALS[s.material]?.density ?? 0.2836);
}

/** Does a material id answer to some words ("grade 8", "stainless", "zinc", "black oxide")? */
export const materialMatches = (id, text) => materialWords(id).test(String(text || '').toLowerCase());

/** The finishes strut and hanger parts come in, as a query names them ("stainless" first: the plain word). */
const FINISH_IDS = ['steel_zinc', 'steel_hdg', 'steel_green', 'steel_plain', 'steel_pregalv', 'steel_defender', 'malleable', 'ductile', 'stainless', 'ss18_8'];
function materialWords(m) {
  return {
    steel_gr8: /\b(gr(ade)?\s*8)\b/, steel_gr5: /\b(gr(ade)?\s*5)\b/, ss18_8: /\b(stainless|18-8|ss)\b/, ss410: /\b(410|stainless)\b/,
    alloy_black: /\b(black|alloy)\b/, steel_zinc: /\b(zinc|electro[- ]?galvani[sz]ed|eg)\b/,
    steel_hdg: /\b(hot[- ]?dip(ped)?|hdg|hg)\b/, steel_green: /\b(green|epoxy|perma[- ]?green|dura[- ]?green|gr)\b/, steel_plain: /\bplain\b/,
    f3125_a325: /\ba325\b/, f3125_a490: /\ba490\b/, f3125_a325_hdg: /\b(hot[- ]?dip(ped)?|hdg|galv(ani[sz]ed)?)\b/,
    a563_dh: /\b(a563|dh)\b/, a194_2h: /\b(a194|2h)\b/, a563_dh_hdg: /\b(hot[- ]?dip(ped)?|hdg|galv(ani[sz]ed)?)\b/,
    f436: /\bf436\b/, f436_hdg: /\b(hot[- ]?dip(ped)?|hdg|galv(ani[sz]ed)?)\b/,
    steel_pregalv: /\b(pre[- ]?galv(ani[sz]ed)?|pg)\b/, steel_defender: /\b(defender|df)\b/, malleable: /\bmalleable\b/, ductile: /\bductile\b/, stainless: /\b(stainless|ss)\b/,
  }[m] || /$^/;
}

/** Bought equipment (data center parts): named by model, maker and size words rather than a thread size, listed under
 * EQUIPMENT in the bill of materials. */

/**
 * How well a query names a rack cabinet ("ar3350", "42u 600 x 1200 apc") or a floor panel ("concore 1250", "25%
 * perforated", "grate"): a model named is 3; every other word that agrees adds 1, one that disagrees rules it out.
 */
function equipmentScore(q, family, size) {
  const r = rowOf(family, size);
  if (family === 'rack_cabinet') {
    if (new RegExp(`\\b${r.model.toLowerCase()}\\b`).test(q)) return 3;
    let s = 0;
    const u = q.match(/\b(\d{2})\s*u\b/);
    if (u) { if (+u[1] !== r.u) return 0; s++; }
    const wd = q.match(/\b(\d{3,4})\s*(?:x|by)\s*(\d{3,4})\b/);
    if (wd) { if (+wd[1] !== r.W_mm || +wd[2] !== r.D_mm) return 0; s++; }
    const maker = /\bapc\b|netshelter/.test(q) ? 'APC' : /\bvertiv\b/.test(q) ? 'Vertiv' : /tripp|smartrack|eaton/.test(q) ? 'Tripp Lite' : null;
    if (maker) { if (maker !== r.maker) return 0; s++; }
    return s;
  }
  const name = size.toLowerCase().replace(/\s*\d+%$/, '');
  if (q.includes(name)) return 3;
  const pct = q.match(/\b(\d{2})\s*%/);
  if (pct) return +pct[1] === r.open_pct ? 2 : 0;
  if (/\bperf(orated)?\b/.test(q)) return r.open_pct === 25 ? 2 : 0;
  if (/\bgrates?\b/.test(q)) return r.open_pct >= 56 ? 2 : 0;
  const load = q.match(/\b(1000|1250|1500)\b/);
  if (load) return r.design_lb === +load[1] && !r.open_pct ? 2 : 0;
  if (/\bsolid\b/.test(q)) return r.open_pct ? 0 : 1;
  return 0;
}

/**
 * How well a query names a strut part (0 = not at all): its part number outright, else the thread and spring of a
 * channel nut, the bolt of a square washer, the holes of a plate or an angle, and the maker.
 */
function strutScore(q, family, size) {
  const r = rowOf(family, size);
  const pn = size.toLowerCase().replace(/[-]/g, '\\-');
  if (new RegExp(`(^|[^a-z0-9])${pn}($|[^a-z0-9-])`).test(q)) return 4;
  let s = 0;
  const maker = /\bb-?line\b|\beaton\b/.test(q) ? 'B-Line' : /\bunistrut\b/.test(q) ? 'Unistrut' : null;
  if (maker) { if (maker !== r.brand) return 0; s += 1; }
  const holes = q.match(/\b(one|two|three|four|five|[1-5])[- ]?holes?\b/);
  const nHoles = holes ? ({ one: 1, two: 2, three: 3, four: 4, five: 5 }[holes[1]] || +holes[1]) : null;
  if (family === 'channel_nut') {
    const th = q.match(/(^|[^\d/])(1\/4|5\/16|3\/8|7\/16|1\/2)(?![\d/])/);
    if (th) { if (r.thread.split('-')[0] !== th[2]) return 0; s += 2; }
    const sp = /\b(no|without)\s*spring|springless\b/.test(q) ? 'none' : /\bshort\s*spring\b/.test(q) ? 'short' : /\blong\s*spring\b/.test(q) ? 'long' : null;
    if (sp) { if (sp !== r.spring) return 0; s += 1; } else if (s > 0 && r.spring === 'regular') s += 0.5;
    // "spring nut": a nut with a spring (the regular one first)
    if (!sp && /\bspring\b/.test(q) && r.spring === 'none') return 0;
  } else if (family === 'strut_washer') {
    const b = q.match(/(^|[^\d/])(5\/16|3\/8|1\/2|5\/8|3\/4|7\/8)(?![\d/])/);
    if (b) { if (r.bolt !== b[2]) return 0; s += 2; }
  } else {
    if (nHoles) { if (r.holes !== nHoles) return 0; s += 2; }
    if (family === 'strut_angular') {
      const a = q.match(/\b(7\.5|15|22\.5|30|37\.5|45|52\.5|60|67\.5|75|82\.5)\b\s*(°|deg)?/);
      if (a) { if (r.angle !== +a[1]) return 0; s += 2; }
      if (/\b(closed|inside|between|apart)\b/.test(q)) { if (r.angle_kind !== 'between') return 0; s += 1; }
      if (/\b(open|outside|bend)\b/.test(q)) { if (r.angle_kind !== 'bend') return 0; s += 1; }
    }
    if (family === 'strut_plate') {
      const shape = /\bsplice\b/.test(q) ? 'straight' : /\bcorner\b/.test(q) ? 'L' : /\btee\b/.test(q) ? 'T' : null;
      if (shape) { if (r.shape !== shape) return 0; s += 1; }
    }
  }
  return s;
}

/** A flange thickness a query names ("3/4 flange", "flange 0.38", "1-1/4 in flange"), in inches; null when none. */
function flangeIn(q) {
  const m = q.match(/(\d+-\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)\s*(in\b|inch(es)?)?\s*(thick\s*)?flange/) || q.match(/flange\s*(of\s*)?(\d+-\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)/);
  if (!m) return null;
  const v = inchesOf(m[1].match(/\d/) ? m[1] : m[2]);
  return v > 0 ? v : null;
}
/** "1-1/4", "3/4", ".38", "2" -> inches. */
function inchesOf(t) {
  let m = /^(\d+)-(\d+)\/(\d+)$/.exec(t);
  if (m) return +m[1] + m[2] / m[3];
  m = /^(\d+)\/(\d+)$/.exec(t);
  if (m) return m[1] / m[2];
  return parseFloat(t);
}
const ROD_SIZES = '1\\/4|5\\/16|3\\/8|7\\/16|1\\/2|5\\/8|3\\/4|7\\/8|1';

/**
 * How well a query names a hanger or support (0 = not at all; an insert's {length} from its part number or a length
 * asked for): its part number outright (a continuous insert's printed length's: "B22-I-24", "P3356"), else the maker, a
 * beam clamp's rod and the flange it must take ("3/4 flange" leaves out a clamp that does not take it), a coupling's
 * rod (a reducing one by both rods, "1/2 x 3/8"), an insert's channel ("b22") and length ("24 in", "2 ft").
 */
function hangerMatch(q, family, size) {
  const r = rowOf(family, size);
  if (family === 'concrete_insert') {
    const ln = r.lengths.find((l) => namesPn(q, pnKey(l.pn)));
    if (ln) return { score: 4, length: ln.L, exact: true };
  }
  if (namesPn(q, pnKey(size))) {
    const L = family === 'concrete_insert' ? insertLengthIn(q) : null;
    return { score: 4, exact: true, ...(L ? { length: L } : {}) };
  }
  let s = 0;
  // a series named without its size ("b655 1/2", "67ss", "hrcn"): its sizes, no other series' and no other part's
  const series = family === 'concrete_insert' ? [] : hangerSeries().filter((k) => namesPn(q, k));
  if (series.length) {
    // a part number named outright is that part alone ("67SS-1/2" names the 67SS series too)
    if (!series.includes(seriesOf(size)) || sizesOf(family).some((z) => namesPn(q, pnKey(z)))) return { score: 0 };
    s += 3;
  }
  const maker = /\bb-?line\b|\beaton\b/.test(q) ? 'B-Line' : /\bunistrut\b/.test(q) ? 'Unistrut' : null;
  if (maker) { if (maker !== r.brand) return { score: 0 }; s += 1; }
  const fl = flangeIn(q);
  // the rod sizes named (the flange's own size taken out first)
  const qr = fl ? q.replace(/(\d+-\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)\s*(in\b|inch(es)?)?\s*(thick\s*)?flange|flange\s*(of\s*)?(\d+-\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)/, ' ') : q;
  const rods = [...qr.matchAll(new RegExp(`(^|[^\\d/.-])(${ROD_SIZES})(-\\d+)?(?![\\d/])`, 'g'))].map((m) => m[2]);
  if (family === 'beam_clamp') {
    if (fl) { if (fl > r.flange_max + 1e-9) return { score: 0 }; s += 1; }
    // (a strut-to-beam clamp hangs strut, not a rod: a rod size named is not it)
    if (rods.length) { if (r.strut_clamp || !rods.includes(r.rod)) return { score: 0 }; s += 2; }
    if (/\bc[- ]?type\b|\bc[- ]?clamps?\b/.test(q) && (r.style === 'bent' || /\bC-(Type|Clamp)\b/.test(r.words))) s += 0.5;
    // the kind named (0.99.0's second round): a strut-to-beam clamp, a wedge, wide jaw, wide throat or universal clamp
    const kinds = [[/\b(strut|channel)\b|\bto[- ]beam\b|\bj[- ]?hooks?\b|\bu[- ]?bolts?\b/, () => !!r.strut_clamp],
      [/\bwedge\b/, () => /\bWedge\b/.test(r.words)], [/\bwide[- ]?jaw\b/, () => /\bWide Jaw\b/.test(r.words)],
      [/\bwide[- ]?throat\b/, () => /\bWide Throat\b/.test(r.words)], [/\buniversal\b/, () => /\bUniversal\b/.test(r.words)],
      [/\btop\s*(of\s*)?(beam\s*)?(flange\s*)?clamps?\b|\bjunior\b/, () => !!r.top_only]];
    for (const [re, has] of kinds) if (re.test(q)) { if (!has()) return { score: 0 }; s += 1; }
    if (/\bflange\s*clamps?\b/.test(q)) { if (r.style !== 'flange' && !/\bFlange Clamp\b/.test(r.words)) return { score: 0 }; s += 1; }
    if (/\bclear\b/.test(q)) { if (r.hole.kind !== 'clear') return { score: 0 }; s += 1; }
    if (/\btapped\b/.test(q)) { if (r.hole.kind !== 'tapped') return { score: 0 }; s += 1; }
    return { score: s, ...(series.length ? { exact: true } : {}) };
  }
  // a swivel nut by its rod; a retainer strap by its maker, series or part number
  if (family === 'swivel_nut') {
    if (rods.length) { if (!rods.includes(r.rod)) return { score: 0 }; s += 2; }
    return { score: s, ...(series.length ? { exact: true } : {}) };
  }
  if (family === 'retainer_strap') return { score: s, ...(series.length ? { exact: true } : {}) };
  if (family === 'rod_coupling') {
    const own = [r.thread, r.thread2].filter(Boolean).map((t) => t.split('-')[0].replace(/^1$/, '1'));
    const reducing = /\breduc/.test(q) || rods.length > 1;
    if (!series.length && reducing !== !!r.thread2) return { score: 0 };
    if (rods.length) { if (!rods.every((x) => own.includes(x)) || (r.thread2 && rods.length > 1 && rods[0] !== own[0])) return { score: 0 }; s += 2; }
    return { score: s, ...(series.length ? { exact: true } : {}) };
  }
  // continuous concrete insert: its channel, and a length asked for
  const chan = /\bb22\b|1-5\/8\s*(x|by)\s*1-5\/8/.test(q) ? 'B22' : /\bb32\b|1-3\/8/.test(q) ? 'B32' : /\bb52\b|13\/16/.test(q) ? 'B52' : /\bp3300\b|7\/8\s*(deep|channel)?/.test(q) ? 'P3300' : null;
  if (chan) { if (chan !== r.channel_name) return { score: 0 }; s += 2; }
  const L = insertLengthIn(q);
  return { score: s + (L ? 1 : 0), ...(L ? { length: L } : {}) };
}
/** A clamp's or coupling's series: "B655-1/2" -> "b655", "HRCN050" -> "hrcn", "67SS-3/8" -> "67ss". */
function seriesOf(size) {
  const k = pnKey(size), m = k.match(/^([a-z]*\d+[a-z]*)-/) || k.match(/^([a-z]+)\d/);
  return m ? m[1] : null;
}
let SERIES = null;
const hangerSeries = () => (SERIES ||= [...new Set(['beam_clamp', 'rod_coupling', 'retainer_strap', 'swivel_nut'].flatMap((f) => sizesOf(f).map(seriesOf)))].filter((k) => k && k.length >= 3));
/** A length asked for an insert: "24 in", "24 inch", "x 24", "2 ft" -> inches; null when none. */
function insertLengthIn(q) {
  let m = q.match(/(\d+(?:\.\d+)?)\s*(ft|foot|feet)\b/);
  if (m) return +m[1] * 12;
  m = q.match(/\bx\s*(\d+(?:\.\d+)?)\b/) || q.match(/(\d+(?:\.\d+)?)\s*(in\b|inch(es)?|long)/);
  return m ? +m[1] : null;
}

/** How well a query names a size (0 = not at all). */
function sizeScore(q, family, size) {
  const s = size.toLowerCase();
  const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // (0.118.0: the 1 in "1-1/8" and the 1/2 in "1-1/2" name no 1 in or 1/2 in size)
  if (new RegExp(`(^|[^\\d/#.-]|(?<!\\d)-)${esc}(?![\\d/]|-\\d+/\\d)`).test(q)) return 3;
  // "1/4" names 1/4-20, "#10" names #10-24 (coarse first), "1-1/8" names 1-1/8-7 (0.118.0); the 1/2 in "1-1/2" names
  // no 1/2-13
  const base = threadBase(s);
  if (s.includes('-') && !/^\d+-\d+$/.test(s) && new RegExp(`(^|[^\\d/#.-]|(?<!\\d)-)${base.replace(/[#/]/g, (c) => `\\${c}`)}(?![\\d/-])`).test(q)) {
    const t = threadOf(size);
    return t?.series === 'UNF' ? 1 : 2;
  }
  if (family === 'nema_motor') { const m = q.match(/nema\s*(\d+)/); if (m && s === `nema ${m[1]}`) return 3; }
  return 0;
}

/** "x 1-1/4", "x 1 1/4", "x 36" -> inches (a stock length when one is close). */
function lengthIn(q, size) {
  const m = q.match(/\bx\s*(\d+(?:[- ]\d+\/\d+)?(?:\/\d+)?(?:\.\d+)?)/);
  if (!m) return null;
  let txt = m[1].replace(' ', '-');
  let v;
  const mm = txt.match(/^(\d+)-(\d+)\/(\d+)$/);
  if (mm) v = +mm[1] + mm[2] / mm[3];
  else if (/^\d+\/\d+$/.test(txt)) { const [a, b] = txt.split('/'); v = a / b; }
  else v = parseFloat(txt);
  return Number.isFinite(v) && v > 0 ? v : null;
}
