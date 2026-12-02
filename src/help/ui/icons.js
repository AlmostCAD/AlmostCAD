// The Help page's own glyphs (0.34.0): line icons in the text colour, drawn as the kit draws its glyphs (JD PDF's
// src/ui/icons.js gl(): a 32 x 32 grid, strokes in currentColor). Added to the kit's ICONS at start, so icon(name) and
// ico(name) find them like the kit's own.
import { ICONS } from '@jdpdf/ui/icons.js';

const svg = (body, w = 2.6) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" stroke-linecap="round" stroke-linejoin="round"><g fill="none" stroke="currentColor" stroke-width="${w}">${body}</g></svg>`;
const p = (d) => `<path d="${d}"/>`;

const GLYPHS = {
  'hp-back': svg(p('M19,7L10,16L19,25')),
  'hp-fwd': svg(p('M13,7L22,16L13,25')),
  'hp-home': svg(p('M5,15L16,6L27,15') + p('M9,13V26H23V13') + p('M14,26V19H18V26')),
  // the Help Center: a wide window; docked: a window with its right column
  'hp-center': svg(p('M5,7H27V25H5Z') + p('M11,7V25'), 2.2),
  'hp-dock': svg(p('M5,7H27V25H5Z') + p('M19,7V25') + p('M21,12H25M21,16H25'), 2.2),
  // Show me: a pointer hand's arrow on a target ring
  'hp-show': svg(`<circle cx="16" cy="16" r="10"/><circle cx="16" cy="16" r="4"/>` + p('M16,2V7M16,25V30M2,16H7M25,16H30'), 2.2),
  'hp-book': svg(p('M6,7C10,6 13,6 16,8C19,6 22,6 26,7V25C22,24 19,24 16,26C13,24 10,24 6,25Z') + p('M16,8V26'), 2.2),
  'hp-steps': svg(p('M7,8H11M7,16H11M7,24H11') + p('M15,8H26M15,16H26M15,24H22'), 2.4),
  'hp-new': svg(p('M16,4L19,12L27,13L21,19L23,27L16,23L9,27L11,19L5,13L13,12Z'), 2.2),
  'hp-keys': svg(p('M4,10H28V24H4Z') + p('M8,14H9M12,14H13M16,14H17M20,14H21M24,14H24.5M10,19H22'), 2.2),
  'hp-words': svg(p('M6,25L12,7L18,25M8.5,19H15.5') + p('M21,15C21,12 27,12 27,15V25M27,19C22,18 20,20 21,23C22,26 27,25 27,21'), 2.2),
  'hp-cmd': svg(p('M6,6H26V26H6Z') + p('M11,13L15,16L11,19M17,20H22'), 2.2),
  'hp-wrench': svg(p('M19,5A7,7 0 0 0 13,14L5,22L10,27L18,19A7,7 0 0 0 27,13L23,17L19,16L18,12L22,8Z'), 2.2),
  'hp-start': svg(`<circle cx="16" cy="16" r="11"/>` + p('M13,10L22,16L13,22Z'), 2.2),
  'hp-up': svg(p('M8,13L16,22L24,13'), 2.6),
  'hp-right': svg(p('M13,8L22,16L13,24'), 2.6),
  'hp-yes': svg(p('M10,15V27H6V15Z') + p('M10,15L15,5C18,5 19,7 18,10L17,13H25C27,13 28,15 27,17L25,25C24,27 23,27 21,27H10'), 2),
  'hp-no': svg(p('M10,17V5H6V17Z') + p('M10,17L15,27C18,27 19,25 18,22L17,19H25C27,19 28,17 27,15L25,7C24,5 23,5 21,5H10'), 2),
};

export function addHelpIcons() {
  Object.assign(ICONS, GLYPHS);
}
