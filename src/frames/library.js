// Main-thread access to the AISC section library (+ bar stock) and section placement helpers.
import AISC from './aisc-shapes.json' with { type: 'json' };
import TSLOT_STRUT from './profiles-tslot-strut.json' with { type: 'json' };
import { createLibrary, sectionProfile, sectionLabel, weightPerFoot, barShape } from './sections.js';

let LIB = null;
/** The shared section library (AISC steel, bar stock, T-slot aluminum, strut channel). */
export function frameLibrary() {
  if (!LIB) LIB = createLibrary(AISC, TSLOT_STRUT);
  return LIB;
}

/** Material of a section family for lists: T-slot is aluminum, everything else steel. */
export const familyMaterial = (family) => (String(family || '').toUpperCase() === 'TSLOT' ? 'Aluminum' : 'Steel');

/** Family of a record / section spec. */
export const BAR_FAMILIES = new Set(['FB', 'SB', 'RB', 'PL']);

/**
 * Section record from a feature's section spec: {name} for catalog shapes, {family, dims} for bar stock.
 */
export function sectionRecord(spec) {
  if (!spec) return null;
  const lib = frameLibrary();
  if (spec.dims && BAR_FAMILIES.has(String(spec.family).toUpperCase())) return barShape(spec.family, spec.dims);
  return lib.get(spec.name) || null;
}

/** Kernel payload for a section: loops, label, family, weight per foot and named anchors. */
export function sectionPayload(spec) {
  const rec = sectionRecord(spec);
  if (!rec) return null;
  const p = sectionProfile(rec);
  const out = { outer: p.outer, holes: p.holes, label: sectionLabel(rec), name: rec.name, family: rec.family, wpf: weightPerFoot(rec), depth: rec.depth, width: rec.width, anchors: p.anchors, bbox: p.bbox, centroid: p.centroid };
  // the flange and web thickness (an angle's leg thickness) a beam clamp grips (0.99.0)
  if (rec.tf > 0) { out.tf = rec.tf; out.tw = rec.tw; }
  if (rec.kind === 'angle' && rec.t > 0) out.t = rec.t;
  if (rec.desc) out.desc = rec.desc;
  // a punched strut back: the kernel cuts it through the back web (outside face at the bottom of the section)
  if (rec.pattern) out.pattern = { ...rec.pattern, at: [0, -rec.h / 2], dir: [0, 1], t: rec.t };
  return out;
}

/** Default size for a family (a common shop size where it exists). */
export const DEFAULT_SIZES = {
  W: 'W8X31', M: 'M8X6.5', S: 'S6X12.5', HP: 'HP8X36', C: 'C6X8.2', MC: 'MC6X12', L: 'L3X3X1/4', HSSR: 'HSS3X3X3/16',
  HSSC: 'HSS3.500X0.216', PIPE: 'Pipe2STD', WT: 'WT4X9', MT: 'MT4X3.25', ST: 'ST3X6.25', TSLOT: '1515', STRUT: 'P1000',
};
