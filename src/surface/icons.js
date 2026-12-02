// (0.113.0 c118f) The SURFACE tab's icons and the analyses' icons, drawn in the icon set's way (32 x 32, its palette:
// outline K, lit face L, mid M, shade D, mid-tone line S; blue = picked geometry, orange = the thing being added,
// red = taken off, green = OK; the halo keeps dark strokes on the dark toolbar) and added to the shared ICONS table.
import { ICONS } from '../ui/icons.js';

const K = '#4a5560', L = '#d9dde2', M = '#b9c0c8', D = '#9aa4af', S = '#7a8794';
const B = '#2f8fd8', O = '#f08a24', R = '#d9483b', G = '#3aa655', Y = '#e7b416';
const OT = '#fbdcb8', BT = '#cfe6f8';
const svg = (b) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" stroke-linecap="round" stroke-linejoin="round">${b}</svg>`;
const p = (d, f = 'none', s = K, w = 1.2, x = '') => `<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}"${x ? ` ${x}` : ''}/>`;
const halo = (d) => `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2.8"/>`;
const ln = (x1, y1, x2, y2, s = K, w = 1.2, x = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${s}" stroke-width="${w}"${x ? ` ${x}` : ''}/>`;
const ci = (cx, cy, r, f = 'none', s = K, w = 1.2) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${f}" stroke="${s}" stroke-width="${w}"/>`;
const DASH = 'stroke-dasharray="3 2.4"';

// a curved sheet: the surface every icon starts from (its front lit, its back shaded where it shows)
const SHEET = 'M4,22 C8,16 12,16 16,19 C20,22 24,22 28,16 L28,8 C24,14 20,14 16,11 C12,8 8,8 4,14 Z';
const sheet = (f = L) => halo(SHEET) + p(SHEET, f, K, 1.3);
const arrow = (x1, y1, x2, y2, c = O) => {
  const a = Math.atan2(y2 - y1, x2 - x1), h = 3.6, s = 0.5;
  const q = (t) => `${(x2 - h * Math.cos(a + t)).toFixed(1)},${(y2 - h * Math.sin(a + t)).toFixed(1)}`;
  return ln(x1, y1, x2, y2, c, 2) + `<polygon points="${x2},${y2} ${q(s)} ${q(-s)}" fill="${c}" stroke="${c}" stroke-width="1"/>`;
};

const SURF_ICONS = {
  'body-surface': svg(sheet(L) + p('M4,14 C8,8 12,8 16,11', 'none', B, 1.4)),
  'surf-extrude': svg(p('M5,24 C10,19 15,26 22,21', 'none', B, 2) + halo('M5,24 L5,12 C10,7 15,14 22,9 L22,21 C15,26 10,19 5,24 Z') + p('M5,24 L5,12 C10,7 15,14 22,9 L22,21 C15,26 10,19 5,24 Z', OT, K, 1.2) + arrow(26, 22, 26, 8)),
  'surf-revolve': svg(ln(16, 3, 16, 29, S, 1.2, DASH) + halo('M9,8 C5,12 5,20 9,24 L23,24 C27,20 27,12 23,8 Z') + p('M9,8 C5,12 5,20 9,24 L23,24 C27,20 27,12 23,8 Z', OT, K, 1.2) + p('M23,8 C27,12 27,20 23,24', 'none', B, 2) + p('M8,27 A9,3 0 0 0 24,27', 'none', O, 1.6)),
  'surf-sweep': svg(p('M4,26 C10,26 14,8 28,8', 'none', B, 1.6, DASH) + halo('M3,22 C9,22 13,4 27,4 L29,12 C15,12 11,30 5,30 Z') + p('M3,22 C9,22 13,4 27,4 L29,12 C15,12 11,30 5,30 Z', OT, K, 1.2) + p('M3,22 L5,30', 'none', B, 2)),
  'surf-loft': svg(halo('M5,10 C10,6 22,6 27,10 L24,24 C20,27 12,27 8,24 Z') + p('M5,10 C10,6 22,6 27,10 L24,24 C20,27 12,27 8,24 Z', OT, K, 1.2) + p('M5,10 C10,6 22,6 27,10', 'none', B, 2) + p('M8,24 C12,27 20,27 24,24', 'none', B, 2)),
  'surf-patch': svg(halo('M5,20 C7,9 25,7 27,18 C23,26 9,27 5,20 Z') + p('M5,20 C7,9 25,7 27,18 C23,26 9,27 5,20 Z', OT, B, 2) + p('M9,17 C13,13 19,13 23,16', 'none', O, 1, 'stroke-opacity=".7"')),
  'surf-ruled': svg(sheet(L) + halo('M28,8 L28,16 L28,4 Z') + p('M28,16 L31,10 L31,2 L28,8 Z', OT, K, 1.2) + ln(28, 8, 28, 16, B, 2)),
  'surf-offset': svg(sheet(L) + p('M4,13 C8,7 12,7 16,10 C20,13 24,13 28,7', 'none', 'none', 0) + halo('M4,11 C8,5 12,5 16,8 C20,11 24,11 28,5') + p('M4,11 C8,5 12,5 16,8 C20,11 24,11 28,5', 'none', O, 2) + arrow(16, 19, 16, 12)),
  'surf-boundary-fill': svg(ln(3, 9, 29, 9, B, 1.6) + ln(3, 23, 29, 23, B, 1.6) + p('M8,4 C5,12 5,20 8,28', 'none', B, 1.6) + p('M24,4 C27,12 27,20 24,28', 'none', B, 1.6) + p('M7.2,9 L24.8,9 C26.6,13 26.6,19 24.8,23 L7.2,23 C5.4,19 5.4,13 7.2,9 Z', OT, O, 1.4)),
  'surf-trim': svg(sheet(L) + p('M16,11 C20,14 24,14 28,8 L28,16 C24,22 20,22 16,19 Z', '#f6c9c4', R, 1.2) + ln(16, 5, 16, 26, B, 2)),
  'surf-untrim': svg(sheet(L) + p('M16,11 C20,14 24,14 28,8 L28,16 C24,22 20,22 16,19', 'none', B, 1.6, DASH) + p('M10,14.5 C12,13 14,13.5 15,15 C14,17.5 11,17.5 10,14.5 Z', '#fff', O, 1.4)),
  'surf-extend': svg(halo('M4,22 C8,16 12,16 16,19 L16,11 C12,8 8,8 4,14 Z') + p('M4,22 C8,16 12,16 16,19 L16,11 C12,8 8,8 4,14 Z', L, K, 1.2) + p('M16,19 C20,22 24,22 28,16 L28,8 C24,14 20,14 16,11 Z', OT, O, 1.2, DASH) + ln(16, 11, 16, 19, B, 2)),
  'surf-stitch': svg(halo('M3,22 L3,12 L15,8 L15,18 Z') + p('M3,22 L3,12 L15,8 L15,18 Z', L, K, 1.2) + p('M17,18 L17,8 L29,12 L29,22 Z', M, K, 1.2) + ln(16, 8, 16, 18, B, 2) + [10, 13, 16].map((y) => ln(14, y, 18, y, O, 1.4)).join('')),
  'surf-unstitch': svg(halo('M2,22 L2,12 L13,8 L13,18 Z') + p('M2,22 L2,12 L13,8 L13,18 Z', L, K, 1.2) + p('M19,18 L19,8 L30,12 L30,22 Z', M, K, 1.2) + arrow(14, 26, 8, 26, O) + arrow(18, 26, 24, 26, O)),
  'surf-reverse': svg(sheet(L) + p('M4,22 C8,16 12,16 16,19 C20,22 24,22 28,16 L28,12 C24,18 20,18 16,15 C12,12 8,12 4,18 Z', D, 'none', 0) + arrow(11, 14, 11, 4, B) + arrow(21, 16, 21, 26, O)),
  'surf-delete-face': svg(halo('M4,12 L16,6 L28,12 L28,24 L16,30 L4,24 Z') + p('M4,12 L16,6 L28,12 L16,18 Z', '#f6c9c4', R, 1.2, DASH) + p('M4,12 L16,18 L16,30 L4,24 Z', M, K, 1.2) + p('M28,12 L16,18 L16,30 L28,24 Z', D, K, 1.2)),
  'surf-flat': svg(halo('M4,13 C8,7 12,7 16,10 L16,18 C12,15 8,15 4,21 Z') + p('M4,13 C8,7 12,7 16,10 L16,18 C12,15 8,15 4,21 Z', L, K, 1.2) + p('M17,18 L29,18 L29,26 L17,26 Z', OT, O, 1.3) + ln(23, 18, 23, 26, S, 1, DASH) + arrow(18, 12, 25, 15, B)),
  // analyses
  'an-zebra': svg(halo('M4,24 C6,14 14,6 28,6 L28,26 L4,26 Z') + p('M4,24 C6,14 14,6 28,6 L28,26 L4,26 Z', L, K, 1.2) + [10, 15, 20].map((x, k) => p(`M${x},26 C${x + 2},18 ${x + 6},${12 - k} ${x + 9},${10 - k * 1.5}`, 'none', K, 2.2)).join('')),
  'an-curvature': svg(halo('M4,24 C6,14 14,6 28,6 L28,26 L4,26 Z') + p('M4,24 C6,14 14,6 28,6 L28,26 L4,26 Z', BT, K, 1.2) + p('M4,24 C6,18 8,14 11,11 L13,26 L4,26 Z', R, 'none', 0, 'fill-opacity=".85"') + p('M11,11 C15,8 19,7 22,6.4 L22,26 L13,26 Z', G, 'none', 0, 'fill-opacity=".6"') + p('M4,24 C6,14 14,6 28,6 L28,26 L4,26 Z', 'none', K, 1.2)),
  'an-comb': svg(p('M4,26 C10,26 14,6 28,6', 'none', B, 2) + [[7, 25.7, 6, 21], [11, 23.6, 8.5, 17], [14.5, 19, 10.5, 13.5], [18, 13.3, 14.5, 9.3], [22, 9.2, 20.5, 5.2], [26, 7, 26, 4.2]].map(([a, b, c, d]) => ln(a, b, c, d, O, 1.4)).join('') + p('M6,21 C8,18 10,14 14.5,9.3 C17,6 22,5 26,4.2', 'none', S, 1)),
  'an-draft': svg(halo('M6,26 L10,8 L22,8 L26,26 Z') + p('M6,26 L10,8 L16,8 L16,26 Z', '#c9e9d2', G, 1.4) + p('M16,26 L16,8 L22,8 L26,26 Z', OT, Y, 1.4) + arrow(16, 6, 16, 1, B)),
  'an-iso': svg(halo('M4,22 C8,16 12,16 16,19 C20,22 24,22 28,16 L28,8 C24,14 20,14 16,11 C12,8 8,8 4,14 Z') + p('M4,22 C8,16 12,16 16,19 C20,22 24,22 28,16 L28,8 C24,14 20,14 16,11 C12,8 8,8 4,14 Z', L, K, 1.3) + [10, 16, 22].map((x) => ln(x, x === 16 ? 11 : x === 10 ? 9.6 : 13.4, x, x === 16 ? 19 : x === 10 ? 17.6 : 21.4, B, 1.2)).join('') + p('M4,18 C8,12 12,12 16,15 C20,18 24,18 28,12', 'none', B, 1.2)),
  'an-min-radius': svg(halo('M4,26 L4,16 C4,9 9,6 16,6 L28,6') + p('M4,26 L4,16 C4,9 9,6 16,6 L28,6', 'none', K, 2.4) + p('M4,16 C4,9 9,6 16,6', 'none', R, 2.4) + ln(16, 16, 9, 9, S, 1.2, DASH) + ci(16, 16, 1.6, R, R)),
};
// the timeline's icons for the surface steps
Object.assign(SURF_ICONS, {
  'tl-surf-extrude': SURF_ICONS['surf-extrude'], 'tl-surf-revolve': SURF_ICONS['surf-revolve'], 'tl-surf-sweep': SURF_ICONS['surf-sweep'], 'tl-surf-loft': SURF_ICONS['surf-loft'],
  'tl-surf-patch': SURF_ICONS['surf-patch'], 'tl-surf-ruled': SURF_ICONS['surf-ruled'], 'tl-surf-offset': SURF_ICONS['surf-offset'], 'tl-surf-boundary-fill': SURF_ICONS['surf-boundary-fill'],
  'tl-surf-trim': SURF_ICONS['surf-trim'], 'tl-surf-untrim': SURF_ICONS['surf-untrim'], 'tl-surf-extend': SURF_ICONS['surf-extend'], 'tl-surf-stitch': SURF_ICONS['surf-stitch'],
  'tl-surf-unstitch': SURF_ICONS['surf-unstitch'], 'tl-surf-reverse': SURF_ICONS['surf-reverse'], 'tl-surf-delete-face': SURF_ICONS['surf-delete-face'], 'tl-surf-flat': SURF_ICONS['surf-flat'],
});
for (const [k, v] of Object.entries(SURF_ICONS)) if (!ICONS[k]) ICONS[k] = v;

export { SURF_ICONS };
