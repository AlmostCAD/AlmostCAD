// What goes in a duct's straight (a damper, an access door, a splitter, a fire damper): its length along the duct
// when the takeoff does not give one - the takeoff standards' (Preferences > Takeoff Standards > accessoryIn).
/** Length (inches) of an accessory of `type` from the takeoff standards. */
export function accessoryLength(type, standards = {}) {
  const A = standards.accessoryIn || {};
  if (/fire|smoke/.test(type)) return A.fireDamper ?? 16;
  if (/attenuator/.test(type)) return A.attenuator ?? 36;
  if (/door|access/.test(type)) return A.accessDoor ?? 18;
  if (/splitter/.test(type)) return A.splitter ?? 24;
  if (/coil|heater/.test(type)) return A.coil ?? 12;
  // (round 7) a flex connector: its fabric and the metal bands each side
  if (type === 'flex_section') return A.flexConnector ?? 6;
  return A.damper ?? 12;
}

/**
 * A manual volume damper (not a fire or backdraft damper, a door or a splitter): with no length of its own it goes in
 * the joint of straight it falls in - the shop's standard: it needs to be in a piece with 12 inches
 * of straight (a branch's in its shoe tap, a main's in a full joint).
 */
export const VOLUME_DAMPERS = new Set(['damper_sleeve_rect', 'damper_box_rect', 'round_damper', 'oval_damper']);

/**
 * A straight with a branch rising from its top (AlmostCAM's Rising branch straight, the shop's "tee up"): its branch is
 * a riser to the floor or roof above, to the unit it names (round 7: a rooftop unit's supply riser off the top of a duct
 * that carries on both ways, and a return riser off a short open-ended header).
 */
export const RISING = new Set(['trunking_rising_branch']);

/**
 * A rising branch's riser section: { shape: 'rect', w (across the duct it is on), d (along it) } - its AlmostCAM values
 * fit.branch_w / fit.branch_d, else AlmostCAM's 10 x 8.
 */
export function risingSize(ac) {
  const p = ac?.params || {};
  // (round 7) a round drop off a duct's bottom - a hood's, a furnace's, a cabinet's: its collar's diameter
  const dia = Number(p['fit.branch_dia']);
  if (dia > 0) return { shape: 'round', w: dia, d: dia };
  const w = Number(p['fit.branch_w']), d = Number(p['fit.branch_d']);
  return { shape: 'rect', w: w > 0 ? w : 10, d: d > 0 ? d : 8 };
}

/** How much of a rising branch's riser is the fitting's own branch (fit.branch_len, AlmostCAM's 12" when not given). */
export function risingStub(ac) {
  // (a round drop is a collar in the duct's bottom and round duct down: no branch of the fitting's own)
  if (Number(ac?.params?.['fit.branch_dia']) > 0) return 0;
  const v = Number(ac?.params?.['fit.branch_len']);
  return v > 0 ? v : 12;
}
