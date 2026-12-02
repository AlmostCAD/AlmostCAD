// JD Takeoff's own ribbon icons, drawn the way JD PDF's kit draws its own (src/ui/icons.js of the JDPDF repo): inline
// SVG on a 32 x 32 grid, the kit's outline and face colours and accents, a faint white halo round the dark outline so
// it reads on the dark toolbar too. They are added to the kit's ICONS at start, so icon(name) finds them like the
// kit's own.
import { ICONS } from '@jdpdf/ui/icons.js';

const K = '#4a5560', L = '#d9dde2', S = '#7a8794', PAPER = '#eceff2', W = '#ffffff';
const B = '#2f8fd8', O = '#f08a24', G = '#3aa655', Y = '#f7d33a', BT = '#cfe6f8', OT = '#fbdcb8', YT = '#fbeba6';

const r1 = (n) => Math.round(n * 10) / 10;
const att = (f, s, w, x) => `fill="${f}" stroke="${s}" stroke-width="${w}"${x ? ' ' + x : ''}`;
const halo = (b) => b.replace(/<(path|rect|circle|line|polygon|polyline)\b([^>]*?)\/>/g, (m, tag, a) => {
  if (a.indexOf(`stroke="${K}"`) < 0) return '';
  const w = /stroke-width="([\d.]+)"/.exec(a);
  const g = a.replace(/\s(fill|stroke|stroke-width|stroke-opacity|fill-opacity|stroke-dasharray)="[^"]*"/g, '');
  return `<${tag}${g} fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="${r1((w ? +w[1] : 1.2) + 1.8)}"/>`;
});
const svg = (b) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" stroke-linecap="round" stroke-linejoin="round">${halo(b)}${b}</svg>`;
const pa = (d, f = 'none', s = K, w = 1.2, x) => `<path d="${d}" ${att(f, s, w, x)}/>`;
const ci = (cx, cy, r, f = 'none', s = K, w = 1.2) => `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" ${att(f, s, w)}/>`;
const rc = (x, y, w0, h0, f = L, s = K, w = 1.2, rx = 0) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w0)}" height="${r1(h0)}"${rx ? ` rx="${rx}"` : ''} ${att(f, s, w)}/>`;
const ln = (x1, y1, x2, y2, s = K, w = 1.2) => `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" ${att('none', s, w)}/>`;
const pg = (pts, f = L, s = K, w = 1.2) => `<polygon points="${pts.map((p) => p.map(r1).join(',')).join(' ')}" ${att(f, s, w)}/>`;
/** A straight arrow with its head at (x2, y2). */
function ar(x1, y1, x2, y2, c = O, w = 2.2, hs = 4.6) {
  const d = Math.hypot(x2 - x1, y2 - y1) || 1, bx = x2 - ((x2 - x1) / d) * hs, by = y2 - ((y2 - y1) / d) * hs;
  const nx = (-(y2 - y1) / d) * hs * 0.62, ny = ((x2 - x1) / d) * hs * 0.62;
  return ln(x1, y1, bx, by, c, w) + pg([[x2, y2], [bx + nx, by + ny], [bx - nx, by - ny]], c, c, 1);
}
/** A sheet with a folded corner. */
const page = (x, y, w, h, f = 4, fill = PAPER) => pa(`M${x},${y}H${x + w - f}L${x + w},${y + f}V${y + h}H${x}Z`, fill, K, 1.3) + pa(`M${x + w - f},${y}V${y + f}H${x + w}`, 'none', K, 1.1);
const lines = (x, y, w, n, gap, c = S) => Array.from({ length: n }, (_, i) => ln(x, y + i * gap, x + (i === n - 1 ? w * 0.6 : w), y + i * gap, c, 1.4)).join('');

export const TAKEOFF_ICONS = {
  // Read Again: the set, read once more (a circular arrow over the sheet)
  'tk-reread': svg(page(4, 3, 18, 23) + lines(7.5, 10, 10, 3, 3.6) + ci(22, 22, 6.3, W, K, 1.3)
    + pa('M18.6,20.4A3.9,3.9 0 1 1 22.2,25.9', 'none', B, 2) + pg([[16.9, 17.6], [19.9, 21.2], [16.1, 21.6]], B, B, 0.8)),
  // (0.68.0) Read a Duct Plan: a box dragged round a plan on the sheet (a duct with a branch inside a dashed blue box)
  'tk-plan': svg(page(3, 3, 22, 26) + ln(7, 23, 7, 26, S, 1.2) + ln(7, 26, 21, 26, S, 1.2)
    + rc(6, 7, 16, 13, BT, B, 1.4, 0).replace('/>', ' stroke-dasharray="2.6 1.8"/>')
    + pa('M8.5,11.5H19.5M8.5,15.5H13.5V18.5M16,15.5H19.5', 'none', K, 1.3)),
  // Next to Check: the next row that needs a look (a yellow ! and an arrow)
  'tk-next': svg(rc(3.5, 5, 17, 22, PAPER, K, 1.3, 1.5) + ln(3.5, 12.5, 20.5, 12.5, K, 1) + ln(3.5, 20, 20.5, 20, K, 1)
    + rc(4.6, 13.6, 14.8, 5.3, YT, 'none', 0) + pg([[11.5, 13.9], [16.2, 18.6], [6.8, 18.6]], Y, K, 1) + ln(11.5, 15.4, 11.5, 16.9, K, 1.3)
    + ar(21, 16.2, 30, 16.2, O, 2.4, 5)),
  // Accept: the row as read is right (a green check on the row)
  'tk-accept': svg(rc(3, 8, 20, 16, PAPER, K, 1.3, 1.5) + ln(3, 16, 23, 16, K, 1) + lines(6, 12, 13, 1, 0) + lines(6, 20, 13, 1, 0)
    + ci(22.5, 20.5, 7, G, K, 1.2) + pa('M19.2,20.6L21.7,23.1L26,18', 'none', W, 2.2)),
  // Edit: the row's values changed by hand (a pencil over the row)
  'tk-edit': svg(rc(3, 6, 20, 13, PAPER, K, 1.3, 1.5) + ln(9.5, 6, 9.5, 19, K, 1) + ln(16, 6, 16, 19, K, 1)
    + pg([[13, 27.5], [14.3, 22.6], [26.4, 10.5], [29.8, 13.9], [17.7, 26]], OT, K, 1.2) + pg([[13, 27.5], [14.3, 22.6], [17.7, 26]], W, K, 1)
    + pa('M24.3,12.6L27.7,16', 'none', K, 1) + pg([[26.4, 10.5], [27.6, 9.3], [31, 12.7], [29.8, 13.9]], O, K, 1)),
  // Ask AI: a question about the picked cells (a speech bubble with a spark)
  'tk-ask-ai': svg(pa('M3.5,5.5H22.5V19H12L6.5,24.5V19H3.5Z', PAPER, K, 1.3) + lines(7, 10, 11, 2, 3.8)
    + pa('M23.5,14.5L25.1,19.4L30,21L25.1,22.6L23.5,27.5L21.9,22.6L17,21L21.9,19.4Z', BT, B, 1.3) + ci(28.2, 13.6, 1.4, O, 'none', 0)),
  // AI Fill: the list with rows the AI filled (a sparkle over a list with two filled rows)
  'tk-ai-fill': svg(pa('M3.5,4.5H21.5V27.5H3.5Z', PAPER, K, 1.3) + lines(7, 9, 11, 4, 4.2) + rc(6, 14.5, 12, 2.6, BT, B, 0.9)
    + rc(6, 18.7, 12, 2.6, BT, B, 0.9) + pa('M24,12.5L25.6,17.4L30.5,19L25.6,20.6L24,25.5L22.4,20.6L17.5,19L22.4,17.4Z', BT, B, 1.3) + ci(28.7, 11.6, 1.4, O, 'none', 0)),
  // To JDcad TAKEOFF: the takeoff into JDcad (an arrow into a blue cube)
  'tk-to-jdcad': svg(page(2.5, 3, 13, 17, 3.5) + lines(5, 9, 7, 3, 3.2) + ar(12.5, 22.5, 18.5, 22.5, O, 2.2, 4.4)
    + pg([[24.5, 14], [30, 17], [30, 25], [24.5, 28], [19, 25], [19, 17]], BT, K, 1.2) + pa('M19,17L24.5,20L30,17M24.5,20V28', 'none', K, 1.1)
    + pg([[24.5, 14], [30, 17], [24.5, 20], [19, 17]], W, K, 1.1)),
  // To JDuctCAM: fittings to cut (an arrow into an orange duct elbow)
  'tk-to-jductcam': svg(page(2.5, 3, 13, 17, 3.5) + lines(5, 9, 7, 3, 3.2) + ar(12, 22.5, 17.5, 22.5, O, 2.2, 4.4)
    + pa('M19,29V22.5A6.5,6.5 0 0 1 25.5,16H30V22H26A1,1 0 0 0 25,23V29Z', OT, K, 1.3) + ln(19, 25.5, 25, 25.5, O, 1.4) + ln(25.5, 16, 25.5, 22, O, 1.4)),
};

/** Puts the page's icons beside the kit's (once, at start). */
export function addTakeoffIcons() {
  for (const [k, v] of Object.entries(TAKEOFF_ICONS)) ICONS[k] = v;
}
