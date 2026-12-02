/* SPDX-License-Identifier: Apache-2.0 */
/*
 * airProperties is adapted from MutinyBIM packages/bim-pack-mechanical/src/routing/pressure.ts (airProperties, lines 92-104)
 * at 09a0235 (Copyright 2026 PermitZIP, Apache License 2.0; its notice and the licence ship in dist/jdtakeoff/THIRD-PARTY.txt).
 * Ported from that function at 09a0235; changed: feet and degrees F in (it takes meters and degrees C), the pressure
 * exponent 5.2559 (it writes 5.25588), the viscosity returned with the kinematic viscosity and the ratio to standard air,
 * a fall back to sizing.js's standard air, and jobAir / airText / LB_FT3_PER_KG_M3, which are written here. The standard
 * atmosphere, the ideal gas law and Sutherland's law are published formulas; the sources below are the ones this file cites.
 */
// The air Pressure Drop runs on (0.104.0): its density and viscosity at the job's altitude and air temperature (the
// takeoff's `air: { altitude_ft, temp_f }`; blank = standard air, sizing.js's AIR). Pure.
//
//   airProperties(altitudeFt, tempF) -> { p (Pa), rho (kg/m3), mu (Pa s), nu (m2/s), ratio (rho over standard air's) }
//   airText(air)                      -> 'Air 0.062 lb/ft³, 82% of standard air'
//
// Sources (each shows "verify" in the window and in help):
//   - pressure at altitude H (m): p = 101325 (1 - 2.25577e-5 H)^5.2559 Pa - ASHRAE Handbook - Fundamentals (the standard
//     atmosphere), as quoted by the EnergyPlus Input Output Reference "Standard EnergyPlus conditions"; not checked here
//     against the current Fundamentals Psychrometrics chapter
//   - density: the ideal gas law, rho = p / (R T), R = 287.05 J/(kg K), the specific gas constant of dry air (rounded, as
//     MutinyBIM's pressure.ts has it; a handbook gives 287.055 or 287.058); moisture is not counted
//   - viscosity: Sutherland's law (1893), mu = 1.716e-5 (T / 273.15)^1.5 (273.15 + 110.4) / (T + 110.4), the constants listed
//     for air by CFD-Online; not checked against the Handbook
//   - at 0 ft and 68 F this gives rho 1.2041 and nu 1.506e-5, within 0.5% of sizing.js's AIR (1.204, 1.51e-5)
import { AIR } from './sizing.js';

export const AIR_SOURCES = Object.freeze({
  pressure: 'p = 101325 (1 - 2.25577e-5 H)^5.2559 Pa, H in meters: ASHRAE Handbook - Fundamentals (standard atmosphere), as quoted by the EnergyPlus I/O Reference',
  density: 'rho = p / (R T), R = 287.05 J/(kg K): dry air, no moisture',
  viscosity: 'mu = 1.716e-5 (T / 273.15)^1.5 (273.15 + 110.4) / (T + 110.4): Sutherland (1893)',
  verify: true,
});
/** lb/ft3 in one kg/m3 (exact: 1 ft3 = 0.028316846592 m3, 1 lb = 0.45359237 kg). */
export const LB_FT3_PER_KG_M3 = 0.028316846592 / 0.45359237;
const R_AIR = 287.05;
const FT = 0.3048;
const f2k = (f) => ((f - 32) * 5) / 9 + 273.15;

/** The air at an altitude (feet) and a temperature (degrees F). Both finite, else the standard air of sizing.js. */
export function airProperties(altitudeFt, tempF) {
  if (!Number.isFinite(altitudeFt) || !Number.isFinite(tempF)) return { ...AIR, p: 101325, mu: AIR.rho * AIR.nu, ratio: 1, standard: true };
  const H = altitudeFt * FT, T = f2k(tempF);
  const p = 101325 * (1 - 2.25577e-5 * H) ** 5.2559;
  const rho = p / (R_AIR * T);
  const mu = 1.716e-5 * (T / 273.15) ** 1.5 * ((273.15 + 110.4) / (T + 110.4));
  return { p, rho, mu, nu: mu / rho, ratio: rho / AIR.rho, standard: false };
}

/** What a job's air is: its altitude and temperature when it has them (either one alone takes the standard's other: 0 ft, 68 F), else standard air. */
export function jobAir(job) {
  const a = job?.air || {};
  const alt = Number.isFinite(a.altitudeFt) ? a.altitudeFt : null, t = Number.isFinite(a.tempF) ? a.tempF : null;
  if (alt == null && t == null) return { ...AIR, p: 101325, mu: AIR.rho * AIR.nu, ratio: 1, standard: true };
  return airProperties(alt ?? 0, t ?? 68);
}

/** The hint under the Air fields. */
export function airText(air) {
  const lb = (air.rho * LB_FT3_PER_KG_M3).toFixed(3);
  return air.standard ? `Standard air (${lb} lb/ft³: sea level, 68°F)` : `Air ${lb} lb/ft³, ${Math.round(air.ratio * 100)}% of standard air`;
}
