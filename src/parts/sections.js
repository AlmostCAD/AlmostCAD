// Which folder and bill-of-materials section a library part goes under (c119w: out of catalog.js, so the browser and
// the parts list ask without loading the catalog's tables; catalog.js re-exports these).

/** Strut parts (their makers' part numbers). */
export const STRUT = new Set(['channel_nut', 'strut_washer', 'strut_plate', 'strut_angle', 'strut_angular', 'strut_z', 'strut_u']);
/** Hangers and supports (0.99.0): the same makers' part numbers. */
export const HANGERS = new Set(['beam_clamp', 'rod_coupling', 'concrete_insert', 'retainer_strap', 'swivel_nut']);
/** Equipment (racks, floor panels). */
export const EQUIPMENT = new Set(['rack_cabinet', 'floor_panel']);

/** Which folder and bill-of-materials section a library part goes under: 'hardware', 'strut', 'hangers' or 'equipment'. */
export function partSection(family) {
  return EQUIPMENT.has(family) ? 'equipment' : STRUT.has(family) ? 'strut' : HANGERS.has(family) ? 'hangers' : 'hardware';
}
