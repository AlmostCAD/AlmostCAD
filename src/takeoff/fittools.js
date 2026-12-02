// The DUCT tab's tools (round 7: the takeoff's tools match the DUCT tab): DESIGN's DUCT tab's
// RECT and ROUND tools by the same names and pictures, each placing its fitting in the takeoff where the pointer is - on
// a duct's end, on a straight or in one - with TAKEOFF's MODIFY (place.js). In TAKEOFF's DUCT tab, and (0.70.0, update B1
// of the round "fix it on the sheet") in DRAWING's DUCT tab on a shop drawing's duct plan: the same tools, the same edits.
// Pure data and two small helpers (no DOM).
import { FITTINGS } from '../duct/catalog.js';

/**
 * tile: the ADD FITTING tile it places (place.js); type: the AlmostCAM fitting; duct: a straight's tool draws new duct of
 * that shape; tip: the button's tooltip. Each places through a dialog like DESIGN's (what it connects to, its sizes from
 * the duct, Connectors & Seam, Material & Gauge).
 */
export const FIT_TOOLS = {
  straight: { duct: true, tip: 'Draw new rectangular duct: start on a duct (a tap), near an open end (it carries that line on) or anywhere; a last click on a duct, an end, a box, a unit or an air device connects it.' },
  radiusElbow: { tile: 'elbow', type: 'radius_elbow', tip: 'Hover an open or capped end: a radius elbow turns to the side the pointer is on (Up: a riser, Down: a drop). A click places it with a short straight to draw on from.' },
  sqThroatElbow: { tile: 'elbow', type: 'radius_elbow', params: { 'fit.throat': 0 }, tip: 'Hover an open or capped end: a square throat elbow, its heel round, turns to the side the pointer is on. A click places it with a short straight to draw on from.' },
  sqElbow: { tile: 'elbow', type: 'elbow_sq_throat_heel', tip: 'Hover an open or capped end: a square throat and heel elbow turns to the side the pointer is on. A click places it with a short straight to draw on from.' },
  transition: { tile: 'transition', type: 'transition_rect', rows: ['tsize', 'rise'], rise: '0 in', tip: 'Click on a straight where it changes size: the duct after it takes Size After, on to the next change of size. An Up / Down instead: an offset there, the duct after it that much higher (a minus: lower).' },
  boot: { tile: 'boot', type: 'boot_rect', tip: 'Click near an open or capped end: the duct ends in a boot.' },
  sqToRound: { tile: 'transition', type: 'square_to_round', tip: 'Click on a straight where it goes round: the duct after it is round at Size After, on to the next change of size.' },
  tee: { tile: 'tee', type: 'tee_rect', tip: 'Click on a straight: the main is cut for a tee and the branch goes on the side the pointer is on, with an open end to draw on from.' },
  cross: { tile: 'cross', type: 'cross_rect', tip: 'Click on a straight: a branch on each side at the same point, each with an open end to draw on from.' },
  tap: { tile: 'tap', type: 'rect_tap', tip: 'Click on a straight: a rectangular tap collar goes on the side the pointer is on, its branch with an open end to draw on from.' },
  endCap: { tile: 'end', type: 'end_cap', end: 'cap', rows: [], tip: 'Click near a duct\'s end: it is capped (what it was connected to lets go).' },
  roundStraight: { duct: true, tip: 'Draw new round duct: start on a duct (a tap), near an open end (it carries that line on) or anywhere; a last click on a duct, an end, a box, a unit or an air device connects it.' },
  goreElbow: { tile: 'elbow', type: 'gore_elbow', tip: 'Hover an open or capped end: a gored elbow turns to the side the pointer is on (Up: a riser, Down: a drop). A click places it with a short straight to draw on from.' },
  reducer: { tile: 'transition', type: 'cone_reducer', tip: 'Click on a straight where it changes size: a round reducer, the duct after it at Size After, on to the next change of size.' },
  roundTee: { tile: 'tee', type: 'round_tee', tip: 'Click on a straight: the main is cut for a round tee and the branch goes on the side the pointer is on, with an open end to draw on from.' },
  lateral: { tile: 'y', type: 'round_lateral', tip: 'Click on a straight: the branch leaves at 45° leaning with the air, on the side the pointer is on.' },
  roundCross: { tile: 'cross', type: 'round_cross', tip: 'Click on a straight: a round branch on each side at the same point, each with an open end to draw on from.' },
  roundCap: { tile: 'end', type: 'round_cap', end: 'cap', rows: [], tip: 'Click near a duct\'s end: it is capped (what it was connected to lets go).' },
};

/** A tool's preset: DESIGN's fitting's name and picture, its dialog titled in capitals. */
export function fitPreset(key) {
  const def = FITTINGS[key], t = FIT_TOOLS[key];
  return { ...t, name: def.label, title: def.label.toUpperCase(), icon: def.icon, shape: def.family };
}

/** Start a DUCT tab tool with TAKEOFF's MODIFY `mod` (in TAKEOFF, or on a shop drawing's sheet). */
export function runFitTool(mod, key) {
  const preset = fitPreset(key);
  return FIT_TOOLS[key].duct ? mod.startDuct({ preset }) : mod.startAddFitting(null, preset);
}

/** (round 7) a riser off a duct's top, the duct carrying on (the shop's tee up, AlmostCAM's Rising branch straight). */
export const TEE_UP = { tile: 'up', type: 'trunking_rising_branch', name: 'Tee up', title: 'TEE UP (RISER)', icon: 'duct-tee', shape: 'rect' };
/** (round 7) a drop off a duct's bottom to the unit under it, the duct carrying on (an air handler on the floor). */
export const TEE_DOWN = { tile: 'down', type: 'trunking_rising_branch', name: 'Tee down', title: 'TEE DOWN (DROP)', icon: 'duct-tee', shape: 'rect' };
