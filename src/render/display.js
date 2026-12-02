// Display Settings words and defaults (Graphics Preset and Effects), pure so the menu, the automation tool,
// the viewport and the tests read one list.
export { DISPLAY_ENVIRONMENTS } from './envgen.js';

/** Display Settings > Graphics Preset Performance is JDcad's plain look. */
export const GRAPHICS_PRESETS = Object.freeze([
  { id: 'performance', label: 'Performance', tip: 'Draws the plain look, fastest on any computer: no environment lighting and no effects.' },
  { id: 'quality', label: 'Quality', tip: 'Lights the design with the environment so finishes look real, with Ground Shadow, Ambient Occlusion and Anti-Aliasing.' },
  { id: 'custom', label: 'Custom', tip: 'Draws the Quality look with only the effects you check under Effects.' },
]);

/** Display Settings > Effects, in the menu's order (the ones JDcad draws). */
export const EFFECTS = Object.freeze([
  { id: 'environmentDome', label: 'Environment Dome' },
  { id: 'groundShadow', label: 'Ground Shadow' },
  { id: 'ambientOcclusion', label: 'Ambient Occlusion' },
  { id: 'antiAliasing', label: 'Anti-Aliasing' },
]);

/** The effects of the Quality preset (Custom starts from them). */
export const QUALITY_EFFECTS = Object.freeze({ environmentDome: false, groundShadow: true, ambientOcclusion: true, antiAliasing: true });
export const EFFECT_KEYS = Object.freeze(EFFECTS.map((e) => e.id));
