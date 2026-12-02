// Fab check rules: the neutral published numbers (rules.json) turned into the limits for one part — its material
// class, thickness, bend radius, the die it will be bent in and the shop's cutting process — plus the shop's machines
// from Preferences > Shop Machines (prefs.fab). Pure (no DOM, no kernel): unit tested in Node.
//
//   materialClass(name) -> 'stainless' | 'al6061' | 'aluminum' | 'mild'
//   machinesOf(prefs)   -> {process, cutters, inUse, brake, shear} (null / empty where the shop has not entered a machine)
//   dieFor(T, brake)    -> {V, from: 'shop' | 'estimate', narrow}
//   sheetLimits({T, R, cls, V, dieKnown}) / holeLimits({T, cls, process}) / bendLimits({T, R, angle, V})
//   boltEdgeMin(d), boltSpacingMin(d), tonsPerFoot(T, V, cls), shearLimit(rated, cls), engagementMin(d, cls)
import RULES from './rules.json' with { type: 'json' };

export const FAB_RULES = RULES;
const R = RULES.rules;

/** Material class of a sheet rule / part material name (case-insensitive patterns from rules.json). */
export function materialClass(name) {
  const s = String(name || '').toLowerCase();
  for (const m of RULES.materials) {
    if (!m.match) return m.id; // the last entry is the fallback
    if (new RegExp(m.match, 'i').test(s)) return m.id;
  }
  return 'mild';
}
export const materialLabel = (cls) => RULES.materials.find((m) => m.id === cls)?.label || cls;

export const PROCESSES = RULES.processes;
export const processLabel = (id) => RULES.processes.find((p) => p.id === id)?.label || id;
/** The machine that does a cutting process, in shop words. */
const MACHINES = { plasma: 'Plasma table', laser: 'Laser table', punch: 'Turret punch' };
export const machineLabel = (id) => MACHINES[id] || processLabel(id);

const posNum = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/**
 * The shop's machines from prefs.fab, cleaned: a machine is null (or left out) until its key numbers are entered.
 * prefs.fab = {cutting: {plasma | laser | punch: {x, y, on}}, brake: {length, tons, dies: [V...]}, shear: {length, mild}}
 * A cutting machine is in the shop once its size is entered (or it is ticked In use without one); on: false keeps its
 * numbers but leaves it out of the checks. The first machine in use (plasma, laser, punch) is the main one. Older
 * prefs ({process, table}) read as that process's machine.
 *   -> {process, processFromShop, cutters: [{process, x, y, on}] (x >= y; null sizes when not entered), inUse, brake, shear}
 */
export function machinesOf(prefs) {
  const f = prefs?.fab && typeof prefs.fab === 'object' ? prefs.fab : {};
  let cutting = f.cutting && typeof f.cutting === 'object' ? f.cutting : null;
  if (!cutting && (f.process || f.table)) {
    const id = RULES.processes.some((p) => p.id === f.process) ? f.process : RULES.defaultProcess;
    cutting = { [id]: { ...(f.table || {}), ...(f.process === id ? { on: true } : {}) } };
  }
  const cutters = [];
  for (const p of RULES.processes) {
    const c = cutting?.[p.id];
    if (!c || typeof c !== 'object') continue;
    const sized = posNum(c.x) && posNum(c.y);
    if (!sized && c.on !== true) continue;
    cutters.push({ process: p.id, x: sized ? Math.max(c.x, c.y) : null, y: sized ? Math.min(c.x, c.y) : null, on: c.on !== false });
  }
  const inUse = cutters.filter((c) => c.on);
  const process = inUse[0]?.process || RULES.defaultProcess;
  const b = f.brake || {};
  const dies = (Array.isArray(b.dies) ? b.dies : []).map(posNum).filter(Boolean).sort((p, q) => p - q);
  const brake = posNum(b.length) || posNum(b.tons) || dies.length ? { length: posNum(b.length), tons: posNum(b.tons), dies } : null;
  const s = f.shear || {};
  const shear = posNum(s.length) || posNum(s.mild) ? { length: posNum(s.length), mild: posNum(s.mild) } : null;
  return { process, processFromShop: inUse.length > 0, cutters, inUse, brake, shear };
}

/** Published die estimate for a thickness: 8 x T up to 1/2 in, 10 x T above. */
export function estimateDie(T) {
  const band = R.dieEstimate.bands.find((b) => b.maxT === null || T <= b.maxT + 1e-9);
  return band.k * T;
}

/**
 * The V die a thickness is bent in: the shop's die nearest the published size (never one under 6 x T while a wider die
 * exists), else the estimate. narrow = the shop only has dies under 6 x T for it.
 */
export function dieFor(T, brake = null) {
  const want = estimateDie(T);
  const dies = brake?.dies || [];
  if (!dies.length) return { V: want, from: 'estimate', narrow: false };
  const okDies = dies.filter((v) => v >= R.dieEstimate.minVT * T - 1e-9);
  if (!okDies.length) return { V: dies[dies.length - 1], from: 'shop', narrow: true };
  const V = okDies.reduce((a, v) => (Math.abs(v - want) < Math.abs(a - want) ? v : a), okDies[0]);
  return { V, from: 'shop', narrow: false };
}

/** Thickness-based floor for hole-to-edge distances (1/16 in at 0.036 in and under, 1/8 in above). */
function edgeFloor(T) {
  return R.holeToEdge.floors.find((f) => f.maxT === null || T <= f.maxT + 1e-9).min;
}

/**
 * Cut-feature limits for a thickness and process: hole / slot size, hole-to-edge and hole-to-hole webs (inches).
 * process: 'plasma' | 'laser' | 'punch'.
 */
export function holeLimits({ T, cls = 'mild', process = RULES.defaultProcess }) {
  const p = R.minHole[process] || R.minHole[RULES.defaultProcess];
  const errT = typeof p.errorT === 'number' ? p.errorT : (p.errorT[cls] ?? p.errorT.mild);
  const warnT = Math.max(p.warnT, errT);
  return {
    minHoleWarn: warnT * T, minHoleError: errT * T,
    edgeWarn: Math.max(R.holeToEdge.warnT * T, edgeFloor(T)), edgeError: R.holeToEdge.errorT * T,
    webWarn: R.holeToHole.warnT * T, webError: R.holeToHole.errorT * T,
  };
}

/**
 * Limits around one bend (inches): minimum flange (outside leg to the apex), hole-to-bend distances (from the bend line),
 * hem return, relief size, minimum radius. V = the die opening, dieKnown = it is one of the shop's dies.
 */
export function bendLimits({ T, R: rIn, angle, cls = 'mild', V, dieKnown = false, ba = 0 }) {
  const acute = angle > 90.5; // a bend past 90 degrees (a flat pattern's 90 can read 90.0000001)
  const f = R.minFlange;
  const hb = R.holeToBend;
  const out = {
    flangeWarn: (acute ? f.acuteWarnV : f.warnV) * V,
    flangeError: f.errorV * V,
    holeWarn: dieKnown ? hb.warnV * V : hb.warnT * T + (hb.warnPlusR ? rIn : 0),
    holeWarnBasis: dieKnown ? 'die' : 'thickness',
    holeError: hb.errorT * T + ba / 2, // 2 x T from where the bend starts = from the bend line + half the bend allowance
    slotWarn: hb.slotT * T,
    reliefWidth: R.bendRelief.widthT * T,
    reliefDepth: T + rIn,
    cornerRadius: rIn + T,
    minRadius: (R.minRadius.byMaterial[cls] ?? R.minRadius.byMaterial.mild) * T,
    hemWarn: R.hem.warnT * T, hemError: R.hem.errorT * T, hemOpenId: R.hem.openIdT * T,
    hemTeardropGap: (R.hem.teardropGapT ?? 0.25) * T, hemRolledMin: (R.hem.rolledMinRadiusT ?? 1) * T,
  };
  out.slotWarn = Math.max(out.slotWarn, out.holeWarn);
  return out;
}

/** Outside setback used to measure a leg to the apex: (R + T) tan(A / 2), with bends past 90 degrees taken as 90. */
export function apexSetback(T, rIn, angle) {
  const a = Math.min(Math.max(angle, 0), 90) * Math.PI / 180;
  return (rIn + T) * Math.tan(a / 2);
}

const HEM_KIND = { flat: 'closed', open: 'open', rolled: 'rolled', teardrop: 'teardrop', rope: 'rope', double: 'double' };

/**
 * What kind of hem a bend is: the hem it is a fold of when the flat pattern says so (0.102.0: Hem tags its folds —
 * 'closed' for a Flat hem, 'open', 'rolled', 'teardrop', 'rope', 'double'), else (an imported body) a bend of 170
 * degrees or more: closed when its inside diameter is under half the thickness.
 */
export function hemKind(angle, rIn, T, tag = null) {
  if (tag) return HEM_KIND[tag] || null;
  if (angle < 170) return null;
  if (angle > 190) return 'teardrop';
  return 2 * rIn < 0.5 * T ? 'closed' : 'open';
}

/** AISC J3.4 minimum edge distance (centre of a standard hole to the edge); null for bolts under 1/2 in. */
export function boltEdgeMin(d) {
  const t = R.boltEdge.table;
  if (!(d >= t[0][0] - 1e-6)) return null;
  const row = t.find(([bd]) => Math.abs(bd - d) < 1e-3);
  if (row) return row[1];
  if (d > t[t.length - 1][0] + 1e-6) return R.boltEdge.overFactor * d;
  // between table sizes (not a standard bolt): the next larger row
  return (t.find(([bd]) => bd > d) || t[t.length - 1])[1];
}

/** AISC J3.3 bolt spacing (centre to centre): {error: 2-2/3 d, warn: 3 d}. */
export function boltSpacingMin(d) {
  return { error: R.boltSpacing.errorD * d, warn: R.boltSpacing.warnD * d };
}

/** Air-bend force in US tons per foot of bend: 575 T^2 / V times the material factor. */
export function tonsPerFoot(T, V, cls = 'mild') {
  const fac = R.tonnage.factor[cls] ?? R.tonnage.factor.mild;
  return (R.tonnage.k * T * T / V) * fac;
}

/** Thickest blank of a material class a shear rated `rated` (mild steel) takes: {warn, error}. */
export function shearLimit(rated, cls = 'mild') {
  const f = R.shear.factor[cls] ?? 1;
  return { warn: rated * f, error: cls === 'stainless' ? rated * R.shear.stainlessMax : rated * f };
}

/** Minimum thread engagement in a tapped hole: d times the material multiple. */
export function engagementMin(d, cls = 'mild') {
  return (R.engagement.byMaterial[cls] ?? R.engagement.byMaterial.mild) * d;
}

/** Thread protrusion limits for a pitch: {error, warn, aim, max} in inches past the nut face. */
export function protrusionLimits(pitch) {
  const p = R.protrusion;
  return { error: p.errorPitches * pitch, warn: p.warnPitches * pitch, aim: p.aimPitches * pitch, max: p.maxThreads * pitch };
}

/** One rule's sources as [{id, title, url, publisher}] (for the report and tooltips). */
export function sourcesOf(ruleId) {
  const ids = R[ruleId]?.src || [];
  return ids.map((id) => RULES.sources.find((s) => s.id === id)).filter(Boolean);
}
export const ruleInfo = (ruleId) => R[ruleId] || null;
