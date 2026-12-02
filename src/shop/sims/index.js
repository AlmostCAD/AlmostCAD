// SHOP workspace: the simulations, by kind, and which one a machine (or a job flow step) opens.
import { ToolpathSim } from './toolpath.js';
import { ShearSim } from './shear.js';
import { BendSim } from './bend.js';
import { RollFormSim } from './rollform.js';
import { RollsSim } from './rolls.js';
import { WeldSim } from './weld.js';
import { SpotSim } from './spot.js';
import { PinsSim } from './pins.js';

/** Every simulation kind: id -> class (static id, title, types, runLabel, tip). */
export const SIMS = Object.fromEntries([ToolpathSim, ShearSim, BendSim, RollFormSim, RollsSim, WeldSim, SpotSim, PinsSim].map((S) => [S.id, S]));

/** The icon of each machine type (ribbon, menus, browser, the job flow's chips). */
export const MACHINE_ICON = {
  plasma: 'mc-plasma', laser: 'mc-laser', shear: 'mc-shear', brake: 'mc-brake', tdc: 'mc-tdc', pittsburgh: 'mc-pittsburgh',
  edger: 'mc-edger', beader: 'mc-beader', rolls: 'mc-rolls', weldTable: 'mc-weld-table', spotWelder: 'mc-spot-welder',
  pinSpotter: 'mc-pin-spotter',
};

/** The simulation a machine type plays (double-click, Simulate), or null. */
export function simForType(type) {
  for (const S of Object.values(SIMS)) if (S.types.includes(type)) return S.id;
  return null;
}

/** The simulation of one job flow step (its machine's own). */
export function simForStep(step) {
  return simForType(step.machine);
}
