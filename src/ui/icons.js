/* JDCAD icon set. Original drawings.
 * Every icon is an inline SVG string on a 32x32 grid (sized by CSS), no ids, no external refs.
 * GLYPHS use currentColor so CSS can tint them; every other icon uses the fixed palette below.
 * Accent rules: blue = sketch/selected geometry, orange = thing being added, red = cut/remove, green = OK/finish.
 * Generated from small drawing helpers; the exported ICONS values are plain SVG strings.
 */

const K = '#4a5560'; // outline
const L = '#d9dde2'; // lit face
const M = '#b9c0c8'; // mid face
const D = '#9aa4af'; // shaded face
const S = '#7a8794'; // mid-tone line work, reads on both #f3f4f6 and #24303d
const B = '#2f8fd8', O = '#f08a24', R = '#d9483b', G = '#3aa655';
const BT = '#cfe6f8', OT = '#fbdcb8', RT = '#f6c9c4', GT = '#c9e9d2';
const W = '#ffffff', PAPER = '#eceff2';
const Y = '#e7b416'; // a thing to look at (the takeoff checks' warning yellow)
const DASH = 'stroke-dasharray="3 2.4"';

const r1 = (n) => Math.round(n * 10) / 10;
const xy = (a) => r1(a[0]) + ',' + r1(a[1]);
const xys = (a) => a.map(xy).join(' ');
const att = (f, s, w, x) => `fill="${f}" stroke="${s}" stroke-width="${w}"${x ? ' ' + x : ''}`;
const svg = (b) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" stroke-linecap="round" stroke-linejoin="round">${b}</svg>`;

const pg = (a, f = L, s = K, w = 1.2, x) => `<polygon points="${xys(a)}" ${att(f, s, w, x)}/>`;
const pl = (a, s = K, w = 1.2, x) => `<polyline points="${xys(a)}" ${att('none', s, w, x)}/>`;
const pa = (d, f = 'none', s = K, w = 1.2, x) => `<path d="${d}" ${att(f, s, w, x)}/>`;
const ci = (cx, cy, r, f = 'none', s = K, w = 1.2, x) => `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" ${att(f, s, w, x)}/>`;
const el = (cx, cy, rx, ry, f = 'none', s = K, w = 1.2, x) => `<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(rx)}" ry="${r1(ry)}" ${att(f, s, w, x)}/>`;
const rc = (x0, y0, w0, h0, f = L, s = K, w = 1.2, rx = 0, x) => `<rect x="${r1(x0)}" y="${r1(y0)}" width="${r1(w0)}" height="${r1(h0)}"${rx ? ` rx="${rx}"` : ''} ${att(f, s, w, x)}/>`;
const ln = (x1, y1, x2, y2, s = K, w = 1.2, x) => `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" ${att('none', s, w, x)}/>`;

// subtle light outline so dark strokes survive a dark navy toolbar (invisible on light)
const HALO = 'fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2.8"';
const hg = (a) => `<polygon points="${xys(a)}" ${HALO}/>`;
const hp = (d) => `<path d="${d}" ${HALO}/>`;

const mix = (c1, c2, t) => {
  const a = parseInt(c1.slice(1), 16), b = parseInt(c2.slice(1), 16);
  const ch = (s) => Math.max(0, Math.min(255, Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t)));
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('');
};
// shade of a vertical wall from its outward normal in plan: +x -> D, +y -> M
const sideColor = (nx, ny) => mix(D, M, Math.max(-0.5, Math.min(1.5, (Math.atan2(ny, nx) * 180 / Math.PI) / 90)));

// isometric projection: x runs right-down, y runs left-down, z up
const iso = (ox, oy) => (x, y, z = 0) => [ox + (x - y) * 0.866, oy + (x + y) * 0.5 - z];
const P0 = iso(16, 17);

/** Two-pass auto-fit: build(p, s) is drawn once to measure, then again scaled/centred to fill the 32 grid. */
function fit(build, o = {}) {
  const { size = 26.5, maxS = 1.7, cx = 16, cy = 16.2 } = o;
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  build((x, y, z = 0) => { const X = (x - y) * 0.866, Y = (x + y) * 0.5 - z; a = Math.min(a, X); b = Math.max(b, X); c = Math.min(c, Y); d = Math.max(d, Y); return [X, Y]; }, 1);
  const s = Math.min(maxS, size / (b - a), size / (d - c)), ox = cx - (a + b) / 2 * s, oy = cy - (c + d) / 2 * s;
  return svg(build((x, y, z = 0) => [ox + (x - y) * 0.866 * s, oy + ((x + y) * 0.5 - z) * s], s));
}

/** Extrude a plan polygon [[x,y,smooth?],...] from z0 by h. Smooth vertices get no crease line. */
function prism(p, poly, z0, h, o = {}) {
  const { top = L, st = K, sw = 1.2, halo = true } = o;
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = area > 0 ? 1 : -1;
  const vis = [], faces = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const nx = sg * (b[1] - a[1]), ny = -sg * (b[0] - a[0]);
    vis.push(nx + ny > 1e-6);
    if (vis[i]) faces.push({ i, nx, ny, k: a[0] + a[1] + b[0] + b[1] });
  }
  faces.sort((u, v) => u.k - v.k);
  const zt = z0 + h;
  const quad = (f) => { const a = poly[f.i], b = poly[(f.i + 1) % n]; return [p(a[0], a[1], zt), p(b[0], b[1], zt), p(b[0], b[1], z0), p(a[0], a[1], z0)]; };
  const tp = poly.map((v) => p(v[0], v[1], zt));
  let out = '';
  if (halo) { faces.forEach((f) => { out += hg(quad(f)); }); out += hg(tp); }
  faces.forEach((f) => {
    const a = poly[f.i], b = poly[(f.i + 1) % n], q = quad(f), c0 = sideColor(f.nx, f.ny), c = o.tint ? mix(c0, o.tint, 0.6) : c0;
    out += pg(q, c, c, 0.6);
    out += ln(q[0][0], q[0][1], q[1][0], q[1][1], st, sw) + ln(q[3][0], q[3][1], q[2][0], q[2][1], st, sw);
    if (a[2] !== 1 || vis[(f.i + n - 1) % n] !== vis[f.i]) out += ln(q[0][0], q[0][1], q[3][0], q[3][1], st, sw);
    if (b[2] !== 1 || vis[(f.i + 1) % n] !== vis[f.i]) out += ln(q[1][0], q[1][1], q[2][0], q[2][1], st, sw);
  });
  return out + pg(tp, top, st, sw);
}

/** Isometric box with origin at the hidden back-bottom corner. */
function box(p, w, d, h, o = {}) {
  return prism(p, [[0, 0], [w, 0], [w, d], [0, d]], o.z0 || 0, h, o);
}

/** Frustum (box tapering to a smaller rectangle inset by a on every side). */
function frustum(p, w, d, h, a, o = {}) {
  const { top = L, st = K, sw = 1.2, halo = true, a2 = a } = o;
  const b0 = p(0, 0, 0), b1 = p(w, 0, 0), b2 = p(w, d, 0), b3 = p(0, d, 0);
  const t0 = p(a, a2, h), t1 = p(w - a, a2, h), t2 = p(w - a, d - a2, h), t3 = p(a, d - a2, h);
  const lf = [b3, b2, t2, t3], rt = [b1, b2, t2, t1];
  let out = halo ? hg(lf) + hg(rt) + hg([t0, t1, t2, t3]) : '';
  return out + pg(lf, sideColor(0, 1), st, sw) + pg(rt, sideColor(1, 0), st, sw) + pg([t0, t1, t2, t3], top, st, sw);
}

/** Upright cylinder: top ellipse centre (cx,cy), radii rx,ry, height h. */
function cyl(cx, cy, rx, ry, h, o = {}) {
  const { top = L, body = M, st = K, sw = 1.2, halo = true } = o;
  const bd = `M${r1(cx - rx)},${r1(cy)}v${h}a${rx},${ry} 0 0 0 ${2 * rx},0v${-h}`;
  const x0 = cx + rx * 0.5, y0 = cy + ry * 0.866;
  const band = `M${r1(x0)},${r1(y0)}V${r1(y0 + h)}A${rx},${ry} 0 0 0 ${r1(cx + rx)},${r1(cy + h)}V${r1(cy)}Z`;
  return (halo ? hp(bd + 'Z') + el(cx, cy, rx, ry, 'none', '#fff', 2.8, 'stroke-opacity=".5"') : '') +
    pa(bd + 'Z', body, 'none', 0) + pa(band, D, 'none', 0) + pa(bd, 'none', st, sw) + el(cx, cy, rx, ry, top, st, sw);
}

/** Shaded sphere. */
function sph(cx, cy, r, o = {}) {
  const { fill = L, st = K, sw = 1.2, halo = true } = o;
  const k = r * 0.42, d = k * Math.SQRT2, hc = Math.sqrt(Math.max(0, r * r - d * d / 4));
  const mx = -k / 2, my = -k / 2, ux = 1 / Math.SQRT2, uy = -1 / Math.SQRT2; // chord direction
  const p1 = [cx + mx + ux * hc, cy + my + uy * hc], p2 = [cx + mx - ux * hc, cy + my - uy * hc];
  const crescent = `M${xy(p1)}A${r},${r} 0 1 1 ${xy(p2)}A${r},${r} 0 0 0 ${xy(p1)}Z`;
  return (halo ? ci(cx, cy, r, 'none', '#fff', 2.8, 'stroke-opacity=".5"') : '') + ci(cx, cy, r, fill, 'none', 0) +
    pa(crescent, M, 'none', 0) + ci(cx, cy, r, 'none', st, sw);
}

const ngon = (cx, cy, r, n, a0 = 0) => Array.from({ length: n }, (_, i) => { const a = (a0 + (360 / n) * i) * Math.PI / 180; return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; });
const rot = (a, cx, cy, deg) => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return a.map(([x, y]) => [cx + (x - cx) * c + (y - cy) * s, cy - (x - cx) * s + (y - cy) * c]); };
const arcD = (cx, cy, r, a0, a1) => {
  const t = (a) => [cx + r * Math.cos(a * Math.PI / 180), cy - r * Math.sin(a * Math.PI / 180)];
  return `M${xy(t(a0))}A${r},${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 0 : 1} ${xy(t(a1))}`;
};
const circPts = (fn, n = 28) => Array.from({ length: n }, (_, i) => fn((i / n) * Math.PI * 2));

const head = (bx, by, tx, ty, c, hw = 2.6) => {
  const dx = tx - bx, dy = ty - by, d = Math.hypot(dx, dy) || 1, nx = -dy / d * hw, ny = dx / d * hw;
  return pg([[tx, ty], [bx + nx, by + ny], [bx - nx, by - ny]], c, c, 1);
};
/** Straight arrow with filled head at (x2,y2). */
function ar(x1, y1, x2, y2, c = O, w = 2, hs = 4.4) {
  const d = Math.hypot(x2 - x1, y2 - y1) || 1, bx = x2 - (x2 - x1) / d * hs, by = y2 - (y2 - y1) / d * hs;
  return ln(x1, y1, bx, by, c, w) + head(bx, by, x2, y2, c, hs * 0.62);
}
const ar2 = (x1, y1, x2, y2, c, w, hs) => ar(x1, y1, x2, y2, c, w, hs) + ar(x2, y2, x1, y1, c, w, hs);
/** Circular arc with an arrow head at the a1 end (math angles, degrees). */
function arcAr(cx, cy, r, a0, a1, c = O, w = 2, hs = 4.4) {
  const dir = a1 > a0 ? 1 : -1, a1b = a1 - dir * (hs / r) * 180 / Math.PI;
  const t = (a) => [cx + r * Math.cos(a * Math.PI / 180), cy - r * Math.sin(a * Math.PI / 180)];
  const b = t(a1b), e = t(a1);
  return pa(arcD(cx, cy, r, a0, a1b), 'none', c, w) + head(b[0], b[1], e[0], e[1], c, hs * 0.62);
}

const dt = (x, y, c = B) => ci(x, y, 2, W, c, 1.4); // sketch point
const sq = (x, y, c = B) => rc(x - 2, y - 2, 4, 4, W, c, 1.4); // sketch end point
const chk = (x, y, c = G, r = 6) => ci(x, y, r, c, W, 1.2) + pl([[x - r * 0.45, y + r * 0.02], [x - r * 0.1, y + r * 0.38], [x + r * 0.5, y - r * 0.32]], W, 1.9);
const xmark = (x, y, c = R, r = 6) => ci(x, y, r, c, W, 1.2) + ln(x - r * 0.38, y - r * 0.38, x + r * 0.38, y + r * 0.38, W, 1.9) + ln(x + r * 0.38, y - r * 0.38, x - r * 0.38, y + r * 0.38, W, 1.9);
/** A joint origin's mark (#87): a white disc ringed dark with a blue centre. */
const jointMark = (x, y, r = 3.4) => ci(x, y, r + 1.1, 'none', W, 2.2, 'stroke-opacity=".6"') + ci(x, y, r, W, K, 1.3) + ci(x, y, r * 0.42, B, 'none', 0);
const plus = (x, y, c = G, r = 6) => ci(x, y, r, c, W, 1.2) + ln(x - r * 0.5, y, x + r * 0.5, y, W, 1.9) + ln(x, y - r * 0.5, x, y + r * 0.5, W, 1.9);
/** Outlined round-section tube following path d. */
const tube = (d, w = 6, c = M, cap = 'round') => `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="${w + 3.6}" stroke-linecap="${cap}"/>` +
  `<path d="${d}" fill="none" stroke="${K}" stroke-width="${w + 2}" stroke-linecap="${cap}"/><path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="${cap}"/>` +
  `<path d="${d}" fill="none" stroke="${L}" stroke-width="${r1(w * 0.3)}" stroke-linecap="${cap}" transform="translate(${r1(-w * 0.14)} ${r1(-w * 0.14)})"/>`;
/** Page with a folded corner. */
const page = (x, y, w, h, f = 6, fill = PAPER) =>
  hp(`M${x},${y}H${x + w - f}L${x + w},${y + f}V${y + h}H${x}Z`) +
  pa(`M${x},${y}H${x + w - f}L${x + w},${y + f}V${y + h}H${x}Z`, fill, K, 1.2) + pa(`M${x + w - f},${y}V${y + f}H${x + w}`, M, K, 1.1);

const gl = (b, w = 2) => svg(`<g fill="none" stroke="currentColor" stroke-width="${w}">${b}</g>`);
const cs = 'stroke="currentColor"';
const fi = (d) => `<path d="${d}" fill="currentColor" stroke="none"/>`;
const gp = (d, w) => `<path d="${d}"${w ? ` stroke-width="${w}"` : ''}/>`; // glyph path (inherits group stroke)

// a ship's anchor: shank, stock, arms with flukes (the ring is drawn by each icon)
const ANCHOR = 'M16,8.5V27M10,12.5H22M6,18.5C6.8,24.5 11.5,27 16,27S25.2,24.5 26,18.5M3.8,21.4L6,18L9.2,20.3M28.2,21.4L26,18L22.8,20.3';
// the appearance icons' ball: blue, its highlight, its shade a darker blue (the accent mixed with the outline)
const APPEARANCE_BALL = ci(14, 18, 10, B, K, 1.3) + el(10.4, 13.8, 4, 2.5, BT, 'none', 0, 'transform="rotate(-35 10.4 13.8)"') +
  pa('M6.2,22 A10,10 0 0 0 21.8,24.6', 'none', mix(B, K, 0.35), 2.2);
// component brackets: the 'component' glyph's, one unit wider for the coloured icons; and the small one in the
// corner of Move to Component (the component the body goes into)
const COMP_FRAME = 'M4,10V4H10M22,4H28V10M28,22V28H22M10,28H4V22';
const COMP_FRAME_SMALL = 'M12,16V12H16M26,12H30V16M30,26V30H26M16,30H12V26';
const ICONS = {};

// ---------------------------------------------------------------- sketch
const grp = (b, t) => `<g transform="${t}">${b}</g>`;
const fillA = 'fill-opacity=".22"';
const DASHDOT = 'stroke-dasharray="6 2.5 1.5 2.5"';
const CUR_ARROW = 'M17,12L17,27L20.6,23.4L23.2,29L25.6,27.9L23,22.4L28,22.4Z';

function sketchBase(done, mark = '') {
  const small = done || !!mark;
  const p = iso(small ? 14 : 16, small ? 15 : 12.5), n = small ? 13 : 14.5, z = 2.6, t = (x, y) => p(x, y, z);
  const c = t(n / 2, n / 2);
  return box(p, n, n, z, { top: PAPER }) +
    pg([t(n * 0.14, n * 0.14), t(n * 0.86, n * 0.14), t(n * 0.86, n * 0.86), t(n * 0.14, n * 0.86)], B, B, 1.8, fillA) +
    el(c[0], c[1], n * 0.17, n * 0.1, W, B, 1.6) + (done ? chk(25, 8) : '') + mark;
}

Object.assign(ICONS, {
  'sketch-create': svg(sketchBase(false)),
  'finish-sketch': svg(sketchBase(true)),
  // (0.103.0) Redefine Sketch Plane: the sketch with a turn arrow where Finish Sketch has its tick
  'sketch-redefine': svg(sketchBase(false, arcAr(25, 8.5, 4.6, 215, -35, O, 2.1, 3.8))),
  'line': svg(ln(6, 25, 26, 7, B, 2.2) + sq(6, 25) + sq(26, 7)),
  'rect-2pt': svg(pg([[6, 9], [26, 9], [26, 23], [6, 23]], B, B, 2, fillA) + ln(6, 9, 26, 23, S, 1.2, DASH) + sq(6, 9) + sq(26, 23)),
  'rect-3pt': (() => { const r = rot([[6, 11], [26, 11], [26, 21], [6, 21]], 16, 16, 24); return svg(pg(r, B, B, 2, fillA) + sq(...r[0]) + sq(...r[1]) + sq(...r[2])); })(),
  'rect-center': svg(pg([[6, 9], [26, 9], [26, 23], [6, 23]], B, B, 2, fillA) + ln(16, 16, 26, 23, S, 1.2, DASH) + dt(16, 16) + sq(26, 23)),
  'circle-center': svg(ci(16, 16, 10, B, B, 2, fillA) + ln(16, 16, 25.1, 11.8, S, 1.2, DASH) + dt(16, 16) + sq(25.1, 11.8)),
  'circle-2pt': svg(ci(16, 16, 10, B, B, 2, fillA) + ln(6, 16, 26, 16, S, 1.2, DASH) + sq(6, 16) + sq(26, 16)),
  'circle-3pt': svg(ci(16, 16, 10, B, B, 2, fillA) + sq(14.3, 6.2) + sq(8.3, 22.4) + sq(25.4, 19.4)),
  'circle-tangent': svg(pl([[4, 26], [28, 26], [16, 5.2], [4, 26]], S, 1.8) + ci(16, 19.1, 6.9, B, B, 2, fillA)),
  'arc-3pt': svg(pa(arcD(16, 24, 15, 150, 30), 'none', B, 2.2) + sq(3, 16.5) + sq(16, 9) + sq(29, 16.5)),
  'arc-center': svg(ln(9, 24, 24.9, 22.6, S, 1.2, DASH) + ln(9, 24, 10.4, 8.1, S, 1.2, DASH) + pa(arcD(9, 24, 16, 5, 85), 'none', B, 2.2) + dt(9, 24) + sq(24.9, 22.6) + sq(10.4, 8.1)),
  'arc-tangent': svg(ln(4, 22, 14, 22, S, 2) + pa(arcD(14, 9, 13, -90, 0), 'none', B, 2.2) + sq(14, 22) + sq(27, 9)),
  'polygon': (() => { const h = ngon(16, 16, 11, 6, 0); return svg(pg(h, B, B, 2, fillA) + ln(16, 16, h[0][0], h[0][1], S, 1.2, DASH) + dt(16, 16) + sq(h[0][0], h[0][1])); })(),
  'slot': svg(grp(rc(3, 10.5, 26, 11, B, B, 2, 5.5, fillA) + ln(8.5, 16, 23.5, 16, S, 1.2, DASH) + dt(8.5, 16) + dt(23.5, 16), 'rotate(-25 16 16)')),
  'spline': svg(pl([[5, 23], [8, 6], [14, 6], [16, 16], [18, 26], [24, 27], [27, 9]], S, 1, DASH) + pa('M5,23C8,6 14,6 16,16S24,27 27,9', 'none', B, 2.2) + sq(5, 23) + sq(16, 16) + sq(27, 9)),
  'point': svg(ln(16, 4, 16, 12, S, 1.5) + ln(16, 20, 16, 28, S, 1.5) + ln(4, 16, 12, 16, S, 1.5) + ln(20, 16, 28, 16, S, 1.5) + ci(16, 16, 3.6, B, W, 1.4)),
  'sketch-text': svg(rc(4, 5, 24, 22, 'none', S, 1.2, 0, DASH) + ln(9, 10.5, 23, 10.5, B, 2.8) + ln(16, 10.5, 16, 23.5, B, 2.8) + sq(4, 5) + sq(28, 27)),
  'sketch-mirror': svg(pg([[4, 24], [13, 24], [13, 8]], B, B, 2, fillA) + pg([[28, 24], [19, 24], [19, 8]], B, B, 2, 'fill-opacity=".3" opacity=".7"') + ln(16, 3, 16, 29, S, 1.5, DASHDOT)),
  'sketch-pattern-rect': (() => { let s = ''; for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) s += rc(4 + c * 9, 7 + r * 11, 6, 6.5, B, B, 1.8, 0, r + c ? 'fill-opacity=".3"' : fillA); return svg(s); })(),
  'sketch-pattern-circ': (() => { const n = ngon(16, 16, 10, 6, 90); return svg(ci(16, 16, 10, 'none', S, 1.2, DASH) + n.map((q, i) => ci(q[0], q[1], 3, B, B, 1.8, i ? 'fill-opacity=".3"' : fillA)).join('') + dt(16, 16)); })(),
  'project': (() => {
    const p = iso(16, 7.5);
    return svg(pg([[16, 17], [29, 23.5], [16, 30], [3, 23.5]], PAPER, K, 1.2) + pg([[16, 19.9], [23.2, 23.5], [16, 27.1], [8.8, 23.5]], B, B, 1.8, fillA) +
      ln(9.9, 11, 8.8, 23.5, S, 1.2, DASH) + ln(22.1, 11, 23.2, 23.5, S, 1.2, DASH) + ln(16, 14.5, 16, 27.1, S, 1.2, DASH) + box(p, 7, 7, 6));
  })(),
  'include': (() => {
    const p = iso(16, 19), w = 11, h = 9, t = [p(0, 0, h), p(w, 0, h), p(w, w, h), p(0, w, h)];
    return svg(box(p, w, w, h, { top: BT }) + pg(t, 'none', B, 2.2) + plus(25, 7, B));
  })(),
  'dimension': svg(ln(5, 12, 5, 26, S, 1.2) + ln(27, 12, 27, 26, S, 1.2) + ln(5, 9, 27, 9, B, 2.2) + sq(5, 9) + sq(27, 9) +
    ar(16, 22, 5, 22, S, 1.4, 4) + ar(16, 22, 27, 22, S, 1.4, 4) + rc(10.5, 18.5, 11, 7, W, S, 1.2, 1.5) + ln(12.5, 22, 19.5, 22, B, 1.6)),
  'sketch-fillet': svg(ln(7, 19, 7, 27, S, 1.2, DASH) + ln(7, 27, 15, 27, S, 1.2, DASH) + pa('M7,4V19A8,8 0 0 0 15,27H28', 'none', B, 2.2) + sq(7, 4) + sq(7, 19) + sq(15, 27) + sq(28, 27)),
  'trim': svg(ln(18, 16, 28, 16, R, 2.2, DASH) + ln(4, 16, 18, 16, B, 2.2) + ln(18, 4, 18, 28, B, 2.2) + sq(4, 16) + sq(18, 4) + sq(18, 28)),
  'extend': svg(ln(26, 4, 26, 28, S, 2.2) + ln(4, 16, 14, 16, B, 2.2) + ar(14, 16, 25, 16, O, 2.4, 4.4) + sq(4, 16)),
  // (0.70.0) Fill Between Two Ends (F2E): two duct ends, the duct that joins them with a square turn
  'duct-fill': svg(rc(2, 19.5, 8.5, 8, L, K, 1.2) + rc(21.5, 2, 8, 8.5, L, K, 1.2) + pl([[10.5, 23.5], [25.5, 23.5], [25.5, 10.5]], O, 2.4, DASH) + ci(10.5, 23.5, 2.6, W, O, 1.6) + ci(25.5, 10.5, 2.6, W, O, 1.6)),
  'break': svg(ln(16, 4, 16, 28, S, 1.6) + ln(4, 16, 12.5, 16, B, 2.2) + ln(19.5, 16, 28, 16, B, 2.2) + ln(10.5, 19.5, 14, 12.5, R, 2.2) + ln(18, 19.5, 21.5, 12.5, R, 2.2) + sq(4, 16) + sq(28, 16)),
  'sketch-offset': svg(rc(4, 4, 24, 24, 'none', B, 1.8, 5) + rc(10, 10, 12, 12, B, B, 2, 3, fillA) + ar(22.5, 16, 27.5, 16, O, 1.8, 3.6)),
  'sketch-move': svg(ar(16, 12, 16, 3, O, 2.2) + ar(16, 20, 16, 29, O, 2.2) + ar(12, 16, 3, 16, O, 2.2) + ar(20, 16, 29, 16, O, 2.2) + rc(11, 11, 10, 10, B, B, 2, 0, fillA)),
  'sketch-scale': svg(rc(6, 6, 20, 20, 'none', S, 1.4, 0, DASH) + rc(6, 16, 10, 10, B, B, 2, 0, fillA) + ar(17, 15, 25, 7, O, 2.2, 4.4)),
  'construction': svg(ln(5, 9, 27, 9, B, 2.2) + sq(5, 9) + sq(27, 9) + ar(16, 12.5, 16, 19.5, O, 2, 4) + ln(5, 23.5, 27, 23.5, S, 2.2, 'stroke-dasharray="5 3"')),
  'centerline': svg(ci(16, 16, 8, B, B, 1.8, fillA) + ln(2.5, 16, 29.5, 16, S, 1.7, DASHDOT) + ln(16, 2.5, 16, 29.5, S, 1.7, DASHDOT)),
  // (0.72.0) drafting on the sheet
  'dl-polyline': svg(pa('M4,24L12,9L19,9A6,6 0 0 1 25,15L28,26', 'none', B, 2.2) + sq(4, 24) + sq(12, 9) + sq(19, 9) + sq(28, 26)),
  'dl-ellipse': svg(el(16, 16, 12, 7, B, B, 2, fillA) + ln(4, 16, 28, 16, S, 1.1, DASH) + dt(16, 16) + sq(28, 16)),
  'dl-ellipse-arc': svg(el(16, 16, 12, 7, 'none', S, 1, DASH) + pa('M4,16A12,7 0 0 1 28,16', 'none', B, 2.4) + sq(4, 16) + sq(28, 16)),
  'dl-ray': svg(ln(6, 25, 29, 5, B, 2.2) + ar(20, 12.8, 29, 5, B, 2.2, 4) + sq(6, 25)),
  'dl-refplane': svg(ln(4, 26, 28, 6, G, 2, 'stroke-dasharray="4 2.6"') + ci(26.5, 7.2, 3, W, G, 1.4) + sq(4, 26, G)),
  'dl-pick-lines': svg(ln(3, 9, 29, 9, S, 2.6) + ln(3, 23, 29, 23, S, 2.6) + ln(3, 9, 29, 9, B, 1.6) + pa(CUR_ARROW, W, K, 1.1)),
  'dl-freehand': svg(pa('M4,22C7,10 10,8 12,15S16,26 19,17S24,5 28,12', 'none', B, 2.2) + sq(4, 22) + sq(28, 12)),
  'dl-arrow': svg(ln(5, 25, 24, 8, B, 2.2) + pg([[28, 4.5], [21.2, 6.6], [25.6, 11.2]], B, B, 1.2) + sq(5, 25)),
  'dl-donut': svg(pa('M5,16a11,11 0 1 0 22,0a11,11 0 1 0 -22,0ZM11,16a5,5 0 1 1 10,0a5,5 0 1 1 -10,0Z', B, B, 1, 'fill-rule="evenodd"')),
  'dl-dline': svg(pl([[4, 12], [20, 12], [20, 27]], B, 2) + pl([[4, 20], [12, 20], [12, 27]], B, 2) + ln(4, 12, 4, 20, B, 1.4) + ln(12, 27, 20, 27, B, 1.4)),
  'dl-breakline': svg(pl([[3, 16], [12, 16], [14, 9], [18, 23], [20, 16], [29, 16]], B, 2.2)),
  'dl-matchline': svg(ln(3, 21, 29, 21, B, 3.2, 'stroke-dasharray="7 2.4 1.6 2.4 1.6 2.4"') + rc(6, 7, 20, 7, PAPER, S, 1, 1) + ln(9, 10.5, 23, 10.5, K, 1.3)),
  'dl-insulation': svg(rc(3, 9, 26, 14, 'none', S, 1, 0, DASH) + pa('M3,23C3,9 9,9 9,16S15,23 15,16S21,9 21,16S27,23 27,16S29,9 29,9', 'none', B, 1.8)),
  'dl-region': svg(rc(5, 6, 22, 20, B, B, 2, 0, 'fill-opacity=".45"') + sq(5, 6) + sq(27, 26)),
  'dl-hatch': svg(rc(5, 6, 22, 20, W, B, 2) + ln(5, 14, 13, 6, B, 1.2) + ln(5, 22, 21, 6, B, 1.2) + ln(9, 26, 27, 8, B, 1.2) + ln(17, 26, 27, 16, B, 1.2)),
  'dl-mask': svg(ln(3, 10, 29, 10, S, 1.6) + ln(3, 16, 29, 16, S, 1.6) + ln(3, 22, 29, 22, S, 1.6) + rc(8, 7, 16, 18, W, B, 1.4, 0, DASH)),
  'dl-boundary': svg(pl([[3, 6], [20, 6], [27, 13], [27, 27]], S, 1.4) + pl([[6, 3], [6, 24], [29, 24]], S, 1.4) + pg([[6, 6], [20, 6], [27, 13], [27, 24], [6, 24]], B, B, 2, fillA) + ci(15, 15, 2.2, O, W, 1.2)),
  'dl-divide': svg(ln(3, 22, 29, 10, B, 2) + ['M9.5,19L9.5,15', 'M16,16L16,12', 'M22.5,13L22.5,9'].map((d) => pa(d, 'none', O, 2)).join('') + sq(3, 22) + sq(29, 10)),
  'dl-measure': svg(ln(3, 20, 29, 20, B, 2) + [8.2, 13.4, 18.6, 23.8].map((x) => ln(x, 17, x, 23, O, 1.8)).join('') + ar2(3, 10, 13.4, 10, S, 1.2, 3) + sq(3, 20)),
  'dl-symbol': svg(ci(16, 16, 11, W, B, 1.8) + pg([[16, 4.5], [20, 22], [16, 18.5], [12, 22]], B, B, 1.4) + pg([[16, 4.5], [12, 22], [16, 18.5]], W, B, 1.4)),
  'dw-line-style': svg(ln(4, 8, 28, 8, B, 1.2) + ln(4, 15, 28, 15, B, 2.4) + ln(4, 23, 28, 23, B, 2, 'stroke-dasharray="5 3"')),
  'look-at': svg(pg([[16, 17], [28, 23], [16, 29], [4, 23]], B, B, 1.6, fillA) + ar(16, 22, 16, 12.5, O, 2.4, 5) +
    pa('M7,7Q16,-1 25,7Q16,15 7,7Z', W, K, 1.2) + ci(16, 7, 2.9, B, 'none', 0)),
  'sketch-grid': svg(rc(4, 4, 24, 24, PAPER, K, 1.2, 2) + rc(12, 12, 8, 8, BT, 'none', 0, 0, fillA) + [12, 20].map((v) => ln(v, 4, v, 28, S, 1.1) + ln(4, v, 28, v, S, 1.1)).join('') + dt(20, 20)),
  'snap': (() => { const d = 'M9,5V16A7,7 0 0 0 23,16V5'; return svg(pa(d, 'none', K, 8.4, 'stroke-linecap="butt"') + pa(d, 'none', R, 6, 'stroke-linecap="butt"') + rc(6, 4, 6, 6, L, K, 1.2) + rc(20, 4, 6, 6, L, K, 1.2)); })(),
});

// ---------------------------------------------------------------- constraints (blue geometry + orange constraint mark)
const tick = (cx, cy, ang, len = 3.2, c = O, w = 1.9) => {
  const a = ang * Math.PI / 180, nx = Math.sin(a) * len, ny = Math.cos(a) * len;
  return ln(cx - nx, cy - ny, cx + nx, cy + ny, c, w);
};
const lockO = (cx, cy, s = 1) => {
  const w = 11 * s, h = 9.5 * s, x = cx - w / 2, y = cy - h / 2 + 2 * s;
  return pa(`M${r1(cx - 3.3 * s)},${r1(y)}V${r1(y - 3.2 * s)}a${3.3 * s},${3.3 * s} 0 0 1 ${6.6 * s},0V${r1(y)}`, 'none', K, 2.2) +
    rc(x, y, w, h, O, K, 1.2, 1.6) + ci(cx, y + h / 2, 1.5 * s, K, 'none', 0);
};

Object.assign(ICONS, {
  'c-coincident': svg(ln(5, 6, 16, 22, B, 2.2) + ln(27, 6, 16, 22, B, 2.2) + sq(5, 6) + sq(27, 6) + ci(16, 22, 4.6, O, W, 1.4) + ci(16, 22, 1.5, W, 'none', 0)),
  'c-collinear': svg(ln(4, 27, 13, 18, B, 2.2) + ln(19, 12, 28, 3, B, 2.2) + ln(13, 18, 19, 12, O, 2.2, DASH) + sq(4, 27) + sq(13, 18) + sq(19, 12) + sq(28, 3)),
  'c-concentric': svg(ci(16, 16, 11.5, 'none', B, 2.2) + ci(16, 16, 6, 'none', B, 2.2) + ci(16, 16, 2.6, O, W, 1.3)),
  'c-midpoint': svg(ln(4, 24, 28, 8, B, 2.2) + tick(10, 20, 33.7) + tick(22, 12, 33.7) + sq(4, 24) + sq(28, 8) + ci(16, 16, 3.8, O, W, 1.4)),
  'c-fix': svg(ln(4, 26, 28, 6, B, 2.2) + sq(4, 26) + sq(28, 6) + lockO(16, 16, 1.15)),
  'c-parallel': svg(ln(4, 20, 18, 6, B, 2.2) + ln(14, 28, 28, 14, B, 2.2) + tick(10.3, 13.7, 45) + tick(11.7, 12.3, 45) + tick(20.3, 21.7, 45) + tick(21.7, 20.3, 45) +
    sq(4, 20) + sq(18, 6) + sq(14, 28) + sq(28, 14)),
  'c-perpendicular': (() => { const rr = (a) => rot(a, 16, 16, 18); const h = rr([[4, 26], [28, 26]]), v = rr([[8, 5], [8, 26]]), m = rr([[8, 21], [13, 21], [13, 26]]);
    return svg(pl(h, B, 2.2) + pl(v, B, 2.2) + pl(m, O, 2) + sq(...h[0]) + sq(...h[1]) + sq(...v[0])); })(),
  'c-horizontal': svg(ln(4, 12, 28, 12, B, 2.2) + sq(4, 12) + sq(28, 12) + ar2(8, 23, 24, 23, O, 2.2, 4.4)),
  'c-vertical': svg(ln(11, 4, 11, 28, B, 2.2) + sq(11, 4) + sq(11, 28) + ar2(23, 8, 23, 24, O, 2.2, 4.4)),
  'c-horiz-vert': svg(pl([[5, 4], [5, 27], [28, 27]], B, 2.2) + sq(5, 4) + sq(5, 27) + sq(28, 27) + ar2(11, 21, 25, 21, O, 2, 4) + ar2(12, 5, 12, 15, O, 2, 4)),
  'c-tangent': svg(ci(14, 19, 9, 'none', B, 2.2) + ln(3, 10, 29, 10, B, 2.2) + sq(3, 10) + sq(29, 10) + ci(14, 10, 3.2, O, W, 1.4)),
  'c-smooth': svg(pa('M4,24C14,24 18,8 28,8', 'none', B, 2.2) + ln(11.5, 21, 20.5, 11, O, 1.8) + sq(4, 24) + sq(28, 8) + ci(16, 16, 3.4, O, W, 1.4)),
  'c-equal': svg(ln(5, 7, 27, 7, B, 2.2) + ln(5, 27, 21, 11, B, 2.2) + sq(5, 7) + sq(27, 7) + sq(5, 27) + sq(21, 11) + ln(18, 20.5, 27, 20.5, O, 2.6) + ln(18, 25, 27, 25, O, 2.6)),
  'c-symmetric': svg(ln(6, 26, 12, 6, B, 2.2) + ln(26, 26, 20, 6, B, 2.2) + sq(6, 26) + sq(12, 6) + sq(26, 26) + sq(20, 6) + ln(16, 2.5, 16, 29.5, O, 1.9, DASHDOT)),
});

// ---------------------------------------------------------------- solid modelling
const ghost = (a) => pg(a, 'none', S, 1.2, DASH);
const topOf = (p, w, d, h) => [p(0, 0, h), p(w, 0, h), p(w, d, h), p(0, d, h)];
const ORS = '#e8821f', ORL = '#f7b574'; // shaded orange faces for "added" geometry

function filletBox(p, w, d, h, k, round) {
  const a = p(0, 0, h), b = p(w, 0, h), c = p(w, d, h), e = p(0, d, h), f = p(0, d, 0), i = p(w, 0, 0), g = p(w, d, 0);
  const c1 = p(w - k, d, h), c2 = p(w, d - k, h), g1 = p(w - k, d, 0), g2 = p(w, d - k, 0);
  const band = round ? `M${xy(c1)}Q${xy(c)} ${xy(c2)}L${xy(g2)}Q${xy(g)} ${xy(g1)}Z` : `M${xy(c1)}L${xy(c2)}L${xy(g2)}L${xy(g1)}Z`;
  const topP = round ? `M${xy(a)}L${xy(b)}L${xy(c2)}Q${xy(c)} ${xy(c1)}L${xy(e)}Z` : `M${xy(a)}L${xy(b)}L${xy(c2)}L${xy(c1)}L${xy(e)}Z`;
  return (round ? hp(`M${xy(a)}L${xy(b)}L${xy(i)}L${xy(g2)}Q${xy(g)} ${xy(g1)}L${xy(f)}L${xy(e)}Z`) : hg([a, b, i, g2, g1, f, e])) + pg([e, c1, g1, f], sideColor(0, 1), K, 1.2) + pg([b, c2, g2, i], sideColor(1, 0), K, 1.2) +
    pa(band, ORL, K, 1.2) + (round ? ln(c1[0] * 0.67 + c2[0] * 0.33, c1[1] * 0.67 + c2[1] * 0.33 + 1.2, c1[0] * 0.67 + c2[0] * 0.33, g1[1] * 0.67 + g2[1] * 0.33, K, 0.7, 'opacity=".55"') + ln(c1[0] * 0.33 + c2[0] * 0.67, c1[1] * 0.33 + c2[1] * 0.67 + 1.2, c1[0] * 0.33 + c2[0] * 0.67, g1[1] * 0.33 + g2[1] * 0.67, K, 0.7, 'opacity=".55"') : '') + pa(topP, L, K, 1.2);
}

function shellBox(p, w, d, h, t, dp) {
  const a = p(0, 0, h), b = p(w, 0, h), c = p(w, d, h), e = p(0, d, h), f = p(0, d, 0), i = p(w, 0, 0), g = p(w, d, 0);
  const ia = p(t, t, h), ib = p(w - t, t, h), ic = p(w - t, d - t, h), ie = p(t, d - t, h), zf = h - dp;
  const f0 = p(t, t, zf), f1 = p(w - t, t, zf), f2 = p(w - t, d - t, zf), f3 = p(t, d - t, zf);
  return hg([a, b, i, g, f, e]) + pg([ia, ib, ic, ie], '#39424c', 'none', 0) + pg([f0, f1, f2, f3], '#566170', 'none', 0) +
    pg([ia, ib, f1, f0], '#8a95a1', K, 1) + pg([ia, ie, f3, f0], '#6f7a86', K, 1) +
    pg([e, c, g, f], sideColor(0, 1), K, 1.2) + pg([b, i, g, c], sideColor(1, 0), K, 1.2) +
    `<path d="M${xy(a)}L${xy(b)}L${xy(c)}L${xy(e)}ZM${xy(ia)}L${xy(ib)}L${xy(ic)}L${xy(ie)}Z" fill="${L}" fill-rule="evenodd" stroke="${K}" stroke-width="1.2"/>`;
}

Object.assign(ICONS, {
  'extrude': fit((p) => box(p, 11, 11, 8, { top: BT }) + pg(topOf(p, 11, 11, 8), 'none', B, 1.8) + ar(...p(5.5, 5.5, 8.5), ...p(5.5, 5.5, 20), O, 2.6, 5.5)),
  'revolve': svg(cyl(16, 11, 8, 4.6, 14) + ln(16, 2, 16, 30, S, 1.4, DASHDOT) + pa('M3.5,18A12.5,5.5 0 0 0 28.5,18', 'none', O, 2.4) + head(28.5, 18, 28.5, 12.2, O, 2.8)),
  'sweep': (() => { const d = 'M6,25C9,10 21,27 26,8'; return svg(tube(d, 7) + pa(d, 'none', B, 1.4, 'stroke-dasharray="2 2"') + el(6, 25, 3.8, 1.7, BT, B, 1.6)); })(),
  'loft': fit((p) => { const w = 14, a = 4, h = 13, t = [p(a, a, h), p(w - a, a, h), p(w - a, w - a, h), p(a, w - a, h)];
    return frustum(p, w, w, h, a, { top: BT }) + pg(t, 'none', B, 1.8) + pl([p(0, w, 0), p(w, w, 0), p(w, 0, 0)], B, 1.8); }),
  'rib': fit((p) => { const x0 = 6, x1 = 8.5;
    return box(p, 15, 12, 3) + prism(p, [[0, 0], [15, 0], [15, 3], [0, 3]], 3, 10, { halo: false }) +
      pg([p(x0, 3, 10), p(x1, 3, 10), p(x1, 10, 3), p(x0, 10, 3)], ORL, K, 1.1) + pg([p(x1, 3, 3), p(x1, 10, 3), p(x1, 3, 10)], ORS, K, 1.1); }),
  'hole': fit((p, s) => { const h = 9, c = p(7, 7, h);
    return box(p, 14, 14, h) + el(c[0], c[1], 4.9 * s, 2.83 * s, '#59646f', K, 1.2) + el(c[0], c[1] + 0.8 * s, 4 * s, 1.75 * s, '#2b333b', 'none', 0) + el(c[0], c[1], 4.9 * s, 2.83 * s, 'none', B, 1.8); }),
  'thread': (() => { let h = ''; for (let i = 0; i < 4; i++) { const y = 15 + i * 3.6; h += pa(`M9,${y}A7,3.9 0 0 0 23,${r1(y + 2.4)}`, 'none', O, 1.9); }
    return svg(cyl(16, 9, 7, 3.9, 18) + h); })(),
  'box': fit((p) => pg([p(-2.5, -2.5), p(12.5, -2.5), p(12.5, 12.5), p(-2.5, 12.5)], B, B, 1.4, fillA) + box(p, 10, 10, 10)),
  'cylinder': svg(pg([[16, 15.5], [29, 22], [16, 28.5], [3, 22]], B, B, 1.4, fillA) + cyl(16, 10, 7.4, 4.3, 12)),
  'sphere': svg(pg([[16, 18], [28, 24], [16, 30], [4, 24]], B, B, 1.4, fillA) + sph(16, 14, 10)),
  'mirror': fit((p) => { const d = 9, h = 9;
    return prism(p, [[0, 0], [7, 0], [7, d], [0, d]], 0, h) + pg([p(9, -1.5, -1.5), p(9, 10.5, -1.5), p(9, 10.5, 10.5), p(9, -1.5, 10.5)], B, B, 1.4, 'fill-opacity=".25"') + prism(p, [[11, 0], [18, 0], [18, d], [11, d]], 0, h); }),
  'pattern-rect': (() => { const p = iso(13.4, 13), cells = [];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) cells.push([i, j]);
    cells.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
    return svg(cells.map(([i, j]) => prism(p, [[i * 6.5, j * 6.5], [i * 6.5 + 4.5, j * 6.5], [i * 6.5 + 4.5, j * 6.5 + 4.5], [i * 6.5, j * 6.5 + 4.5]], 0, 4.5, { top: i + j ? OT : L })).join('')); })(),
  'pattern-circ': (() => { const pts = [];
    for (let i = 0; i < 6; i++) { const t = (90 + 60 * i) * Math.PI / 180; pts.push([16 + 10.5 * Math.cos(t), 18 - 6.2 * Math.sin(t), i]); }
    pts.sort((u, v) => u[1] - v[1]);
    return svg(el(16, 18, 10.5, 6.2, 'none', S, 1.2, DASH) + pts.map(([x, y, i]) => cyl(x, y - 4, 2.7, 1.55, 4, { top: i ? OT : L, halo: false })).join('')); })(),
  'pattern-path': (() => { const bz = (t) => { const u = 1 - t; return [6 * u * u * u + 42 * u * u * t + 54 * u * t * t + 26 * t * t * t, 23 * u * u * u + 75 * u * u * t + 24 * u * t * t + 9 * t * t * t]; };
    const pts = [0, 1, 2, 3].map((i) => ({ q: bz(i / 3), i })).sort((a, b) => a.q[1] - b.q[1]);
    return svg(pa('M6,23C14,25 18,8 26,9', 'none', B, 2) + pts.map(({ q, i }) => box(iso(q[0], q[1] - 2.25), 4.5, 4.5, 4, { top: i ? OT : L, halo: false })).join('')); })(),
  'thicken': fit((p) => { const w = 12;
    return box(p, w, w, 5) + pg([p(0, 0, 15), p(w, 0, 15), p(w, w, 15), p(0, w, 15)], B, B, 1.6, 'fill-opacity=".28"') + ar(...p(6, 6, 13.5), ...p(6, 6, 6.2), O, 2.2, 4.4); }),
  'press-pull': fit((p) => { const w = 11, h = 8;
    return box(p, w, w, h, { top: BT }) + pg(topOf(p, w, w, h), 'none', B, 1.8) + ar2(...p(5.5, 5.5, 18), ...p(5.5, 5.5, 1), O, 2.4, 4.6); }),
  'fillet': fit((p) => filletBox(p, 12, 12, 11, 5, true)),
  'chamfer': fit((p) => filletBox(p, 12, 12, 11, 3.6, false)),
  'shell': fit((p) => shellBox(p, 13, 13, 10, 2.4, 5)),
  'draft': fit((p) => { const w = 12, h = 14, a = 2.4, b3 = p(0, w, 0), t3 = p(a, w - a, h), v = p(0, w, h);
    return frustum(p, w, w, h, a) + pg([b3, v, t3], O, 'none', 0) + ln(b3[0], b3[1], v[0], v[1], S, 1.2, DASH); }),
  'scale': fit((p) => { const n = 12, s = 6;
    return [[p(0, n, n), p(n, n, n), p(n, n, 0), p(0, n, 0)], [p(n, 0, n), p(n, n, n), p(n, n, 0), p(n, 0, 0)], topOf(p, n, n, n)].map(ghost).join('') +
      box(p, s, s, s) + ar(...p(s, 0, s), ...p(n + 2.5, 0, n + 2.5), O, 2.2, 4.4); }),
});

Object.assign(ICONS, {
  'combine': (() => { const p = iso(13, 16);
    return svg(prism(p, [[0, 0], [8, 0], [8, 8], [0, 8]], 0, 12) + prism(p, [[6, 3], [15, 3], [15, 11], [6, 11]], 0, 7) + plus(25, 6.5, O)); })(),
  'split-body': fit((p) => { const d = 11, h = 10;
    return prism(p, [[0, 0], [5.5, 0], [5.5, d], [0, d]], 0, h) + pg([p(7, -1.5, -1.5), p(7, d + 1.5, -1.5), p(7, d + 1.5, h + 1.5), p(7, -1.5, h + 1.5)], B, B, 1.4, 'fill-opacity=".25"') + prism(p, [[8.5, 0], [14, 0], [14, d], [8.5, d]], 0, h); }),
  'split-face': fit((p) => { const w = 12, h = 8, a = p(6, 0, h), b = p(6, w, h);
    return box(p, w, w, h) + pg([p(6, 0, h), p(w, 0, h), p(w, w, h), p(6, w, h)], B, 'none', 0, 'fill-opacity=".3"') + ln(a[0], a[1], b[0], b[1], B, 2.4) + sq(a[0], a[1]) + sq(b[0], b[1]); }),
  'move-copy': fit((p) => { const c = p(4.5, 4.5, 4.5);
    return box(p, 9, 9, 9) + ar(...c, ...p(4.5, 4.5, 18), O, 2.2, 4.6) + ar(...c, ...p(18, 4.5, 4.5), O, 2.2, 4.6) + ar(...c, ...p(4.5, 18, 4.5), O, 2.2, 4.6) + ci(c[0], c[1], 1.8, W, K, 1); }),
  // Move/Copy's move types: Free Move = the handle (three arrows + a turn), Translate = X / Z arrows,
  // Rotate = a turn about an axis dot, Point to Point = a picked point (blue) to another, Point to Position = a point
  // to a cross-hair; Set Pivot = the handle's X (red) / Y (green) / Z (blue) axes with a plus
  'move-free': svg(ar(13, 19, 27.5, 19, O, 2.2, 4.4) + ar(13, 19, 13, 4.5, O, 2.2, 4.4) + ar(13, 19, 5, 27, O, 2.2, 4.4) + arcAr(13, 19, 9.5, 18, 72, B, 1.8, 3.8) + ci(13, 19, 2.4, W, K, 1.2)),
  'move-translate': svg(ar(8, 24, 28, 24, O, 2.2, 4.4) + ar(8, 24, 8, 4, O, 2.2, 4.4) + ci(8, 24, 2.4, W, K, 1.2)),
  'move-rotate': svg(arcAr(16, 16, 10, 115, 385, O, 2.2, 4.6) + ci(16, 16, 2.6, W, K, 1.2)),
  // (0.103.0) MODIFY > Compute All: the timeline's steps worked out again, round arrows about three steps
  'compute-all': svg(arcAr(16, 16, 11, 35, 160, O, 2.2, 4.6) + arcAr(16, 16, 11, 215, 340, O, 2.2, 4.6) + rc(9.4, 12.5, 3.6, 7, B, K, 1.1, 0.8) + rc(14.2, 12.5, 3.6, 7, B, K, 1.1, 0.8) + rc(19, 12.5, 3.6, 7, B, K, 1.1, 0.8)),
  'move-p2p': svg(ci(7, 24.5, 3.2, W, B, 1.8) + ar(9.8, 21.7, 22, 9.5, O, 2.2, 4.4) + ci(25, 7, 3.2, O, K, 1.2)),
  'move-p2pos': svg(ci(7, 24.5, 3.2, W, B, 1.8) + ar(9.8, 21.7, 19.5, 12, O, 2.2, 4.4) + ci(24, 8, 4.4, 'none', S, 1.6) + ln(24, 1.5, 24, 4.6, S, 1.6) + ln(24, 11.4, 24, 14.5, S, 1.6) + ln(17.5, 8, 20.6, 8, S, 1.6) + ln(27.4, 8, 30.5, 8, S, 1.6)),
  'set-pivot': svg(ln(12, 20, 26, 20, R, 2.2) + ln(12, 20, 12, 5, B, 2.2) + ln(12, 20, 4.5, 27.5, G, 2.2) + ci(12, 20, 3, W, K, 1.3) + plus(24.5, 8.5, O, 5.5)),
  // anchors: a part riding on another (the ring orange: the part being anchored); released = struck through in red
  'anchor': svg(pa(ANCHOR, 'none', W, 4.8, 'stroke-opacity=".5"') + pa(ANCHOR, 'none', K, 2.2) + ci(16, 5.8, 2.7, O, K, 1.3)),
  // components (0.9): component = a part inside corner brackets. New Component adds the green plus (as New
  // Design / New Drawing); From Bodies = the brackets put round a picked (blue) body; Move to Component = a body going
  // into the brackets; Activate = the brackets round the activate radio
  'comp-new': svg(pa(COMP_FRAME, 'none', W, 4.2, 'stroke-opacity=".5"') + pa(COMP_FRAME, 'none', K, 1.6) + box(iso(16, 21.5), 8, 8, 8.5) + plus(24.5, 23.5, G, 5.6)),
  'comp-from-bodies': svg(pa(COMP_FRAME, 'none', O, 1.9) + box(iso(16, 21.5), 8, 8, 8.5, { top: BT, tint: B })),
  'comp-assign': svg(pa(COMP_FRAME_SMALL, 'none', W, 4, 'stroke-opacity=".5"') + pa(COMP_FRAME_SMALL, 'none', K, 1.5) + box(iso(21, 26), 5, 5, 5.5) + box(iso(7.5, 9.5), 5, 5, 5.5, { top: BT, tint: B }) + ar(9, 13, 17.5, 20.5, O, 2, 4)),
  'comp-activate': svg(pa(COMP_FRAME, 'none', W, 4.2, 'stroke-opacity=".5"') + pa(COMP_FRAME, 'none', K, 1.6) + ci(16, 16, 6.8, W, B, 2) + ci(16, 16, 3.4, B, 'none', 0)),
  // joints (#87): component 1 (orange) going down onto component 2 at a joint origin (a white disc with a blue
  // centre: joint origin mark); As-Built = the two already together, the origin on their seam; Drive Joints =
  // the origin with a turn round it
  'joint': fit((p) => {
    const m = p(8, 6, 3), a = p(8, 6, 9.6), b = p(8, 6, 4.6), up = (x, y, z = 0) => p(x + 4.5, y + 3, z + 10);
    return box(p, 16, 12, 3) + box(up, 7, 6, 5, { top: OT, tint: O }) + ar(a[0], a[1], b[0], b[1], O, 2, 4) + jointMark(m[0], m[1]);
  }),
  'joint-asbuilt': fit((p) => {
    const m = p(11.5, 9, 3), on = (x, y, z = 0) => p(x + 4.5, y + 3, z + 3);
    return box(p, 16, 12, 3) + box(on, 7, 6, 7, { top: BT, tint: B }) + jointMark(m[0], m[1]);
  }),
  'drive-joints': svg(arcAr(16, 16, 10.5, 120, 400, O, 2.2, 4.6) + jointMark(16, 16, 4.4)),
  'anchor-release': svg(`<g opacity=".7">${pa(ANCHOR, 'none', W, 4.8, 'stroke-opacity=".5"') + pa(ANCHOR, 'none', K, 2.2) + ci(16, 5.8, 2.7, W, K, 1.3)}</g>` + ln(5, 5, 27, 27, W, 5.2, 'stroke-opacity=".55"') + ln(5.5, 5.5, 26.5, 26.5, R, 2.8)),
  'align': fit((p) => box(p, 7, 8, 8) + prism(p, [[15, 0], [22, 0], [22, 8], [15, 8]], 0, 8, { top: BT }) + ar2(...p(7.4, 4, 4), ...p(14.6, 4, 4), O, 2.2, 4)),
  'delete': (() => { const p = iso(16, 17);
    return svg(`<g opacity=".6">${box(p, 11, 11, 10)}</g>` + ln(8, 8, 24, 24, W, 7, 'stroke-opacity=".55"') + ln(24, 8, 8, 24, W, 7, 'stroke-opacity=".55"') + ln(8.5, 8.5, 23.5, 23.5, R, 4.4) + ln(23.5, 8.5, 8.5, 23.5, R, 4.4)); })(),
  'parameters': svg([[8, 21], [16, 11], [24, 17]].map(([y, kx]) => ln(5, y, 27, y, S, 2.2) + ln(5, y, kx, y, B, 2.4) + ci(kx, y, 3.4, W, B, 1.8)).join('')),
  // motion: a carriage riding a rail (the axis it slides along in orange); live sliders = upright tracks, orange = moving
  'machine-axis': fit((p) => box(p, 24, 5, 2) + prism(p, [[8, -1], [15, -1], [15, 6], [8, 6]], 2, 5, { top: OT }) + ar2(...p(1, -5, 4.5), ...p(23, -5, 4.5), O, 2.2, 4.4)),
  'sliders': svg([[8, 19], [16, 10], [24, 15]].map(([x, ky]) => ln(x, 5, x, 27, S, 2.2) + ln(x, 27, x, ky, O, 2.4) + ci(x, ky, 3.4, W, O, 1.8)).join('')),
  // exploded view: the base stays, the plate comes up off it (orange = moving) with dashed trails from where it sat;
  // put together: one closed block, arrows pushing in from both sides
  'explode': fit((p) => { const w = 12, up = (x, y) => ln(...p(x, y, 4), ...p(x, y, 10), S, 1.2, DASH);
    return box(p, w, w, 4) + up(w, 0) + up(w, w) + up(0, w) + box(p, w, w, 2, { z0: 10, top: OT }) + ar(...p(w / 2, w / 2, 13), ...p(w / 2, w / 2, 21), O, 2.2, 4.4); }),
  // build steps: three blocks going up like stairs, the newest one orange; a step: one block with its orange top;
  'build-steps': fit((p) => { const at = (dy) => (x, y, z = 0) => p(x, y + dy, z), w = 6;
    return box(at(0), w, 5, 9, { top: OT }) + box(at(5), w, 5, 6) + box(at(10), w, 5, 3); }),
  'build-step': fit((p) => box(p, 10, 10, 6, { top: OT })),
  // a motion study: a time track with its steps as orange keys and the scrub point; a crash check: two parts that
  // run into each other (the interference drawing); a physical material: a ball of it, its sheen and its swatch
  'motion-study': svg(ln(4, 20, 28, 20, S, 2.2) + pg([[10, 16], [13.5, 20], [10, 24], [6.5, 20]], O, K, 1.2) + pg([[22, 16], [25.5, 20], [22, 24], [18.5, 20]], O, K, 1.2) +
    ln(16, 8, 16, 27, B, 1.8) + pg([[13, 5], [19, 5], [16, 9]], B, B, 1.2) + pg([[5, 6], [11, 9], [5, 12]], G, K, 1.1)),
  // round 9: the motion chart (a framed chart, an axis's travel in blue, another's in orange, the playhead) and the
  // animation recorder (a strip of film with its play mark)
  'motion-chart': svg(rc(4, 5, 24, 22, W, K, 1.2, 2) + ln(8, 9, 8, 23, S, 1.1) + ln(8, 23, 25, 23, S, 1.1) +
    pl([[9, 20], [13, 20], [17, 11], [21, 11], [24, 11]], B, 2) + pl([[9, 16], [13, 16], [15, 16], [19, 19], [24, 19]], O, 2) + ln(17, 7, 17, 25, R, 1.2)),
  'record-animation': svg(rc(4, 7, 24, 18, M, K, 1.2, 1.5) + rc(8, 10, 16, 12, W, K, 1.1) +
    [6.5, 10.5, 14.5, 18.5, 22.5].map((x) => rc(x - 1, 8, 2, 1.5, W, 'none', 0) + rc(x - 1, 22.5, 2, 1.5, W, 'none', 0)).join('') +
    pg([[13.5, 12.5], [20, 16], [13.5, 19.5]], R, K, 1.1)),
  'material': svg(rc(17, 4, 11, 11, OT, K, 1.2, 1.5) + ci(14, 18, 10, M, K, 1.3) + el(10.6, 14, 4.2, 2.6, L, 'none', 0, 'transform="rotate(-35 10.6 14)"') +
    pa('M6.2,22 A10,10 0 0 0 21.8,24.6', 'none', D, 2.2)),
  // an appearance (MODIFY > Appearance): the same ball painted blue, with a drop of paint (orange: the thing being put
  // on); taken off (Remove Appearance Override): the ball struck through in red, like Release Anchor
  'appearance': svg(APPEARANCE_BALL + pa('M24.5,3.5 C27.5,8 29,10 29,12 A4.5,4.5 0 0 1 20,12 C20,10 21.5,8 24.5,3.5 Z', O, K, 1.1)),
  'appearance-remove': svg(`<g opacity=".7">${APPEARANCE_BALL}</g>` + ln(5, 5, 27, 27, W, 5.2, 'stroke-opacity=".55"') + ln(5.5, 5.5, 26.5, 26.5, R, 2.8)),
  // RENDER (0.19): the workspace, a teapot (the renderers' old test model) in the appearance's blue with its
  // shadow; Scene Settings, a softbox lighting a ball on the ground; Capture Image, a picture and the camera that took
  // it; Attach Custom Environment, a ball in a folder; Snap to Face, the ground going up to a face
  'render': svg(el(16, 27.4, 11, 2.2, D, 'none', 0, 'opacity=".55"') +
    pa('M7.6,18.2 C5.2,17.2 3.8,14.2 2.8,11.6 L5,11 C6,13.3 7.3,15 8.8,15.7 Z', B, K, 1.1) +
    pa('M24.2,13.6 C28.8,13.3 29.6,19.8 24.6,22', 'none', K, 3.6) + pa('M24.2,13.6 C28.8,13.3 29.6,19.8 24.6,22', 'none', B, 1.8) +
    pa('M7,19 C7,13 11,10.6 16,10.6 C21,10.6 25,13 25,19 C25,23.6 21.4,26 16,26 C10.6,26 7,23.6 7,19 Z', B, K, 1.2) +
    el(12.2, 15.6, 3, 1.6, BT, 'none', 0, 'transform="rotate(-28 12.2 15.6)"') +
    pa('M10.6,11.6 C11.6,9.1 13.6,8.3 16,8.3 C18.4,8.3 20.4,9.1 21.4,11.6 Z', BT, K, 1.1) + ci(16, 6.6, 1.8, O, K, 1)),
  'scene-settings': svg(el(18, 26.6, 11.5, 3, PAPER, K, 1.1) + el(20, 26.4, 6.6, 1.5, S, 'none', 0, 'opacity=".75"') +
    ci(19, 18.6, 7.2, B, K, 1.2) + el(16.4, 15.6, 2.9, 1.8, BT, 'none', 0, 'transform="rotate(-35 16.4 15.6)"') +
    pa('M13.4,21.5 A7.2,7.2 0 0 0 24.6,23.1', 'none', mix(B, K, 0.35), 2) +
    pg([[2.6, 6.2], [12.2, 3], [14.2, 9.4], [4.6, 12.6]], W, K, 1.2) + pg([[4.3, 7.2], [11.4, 4.9], [12.6, 8.6], [5.5, 10.9]], Y, 'none', 0, 'opacity=".55"') +
    ln(9.6, 11.4, 12.4, 15.4, Y, 1.6) + ln(13, 9.6, 16.6, 12.4, Y, 1.6)),
  'capture-image': svg(rc(2.6, 5, 20, 16, PAPER, K, 1.2, 1.2) + rc(4.4, 6.8, 16.4, 7.4, BT, 'none', 0) +
    pg([[4.4, 19.2], [9.6, 12.2], [13.4, 16.4], [15.8, 14], [20.8, 19.2]], S, 'none', 0) + ci(17.2, 9.6, 1.7, Y, 'none', 0) +
    pg([[18.4, 15.4], [20, 12.9], [24.4, 12.9], [26, 15.4]], M, K, 1.1) + rc(14.6, 15.4, 15, 11.6, L, K, 1.2, 2) +
    ci(22.1, 21.2, 3.6, M, K, 1.2) + ci(22.1, 21.2, 1.8, B, 'none', 0) + ci(27.2, 17.6, 0.9, O, 'none', 0)),
  // In-canvas Render (R3): the picture filling in on the canvas - a ball in the view's frame, its last quarter still
  // coarse squares - and the play sign that starts it
  'render-incanvas': svg(rc(2.6, 4.2, 26.8, 19.8, PAPER, K, 1.2, 1.4) + ci(14.6, 14.1, 6.8, B, K, 1.1) +
    el(12.1, 11.5, 2.6, 1.6, BT, 'none', 0, 'transform="rotate(-35 12.1 11.5)"') +
    rc(14.6, 14.1, 3.4, 3.4, D, 'none', 0) + rc(18, 14.1, 3.4, 3.4, S, 'none', 0) + rc(14.6, 17.5, 3.4, 3.4, S, 'none', 0) + rc(18, 17.5, 3.4, 3.4, D, 'none', 0) +
    pg([[21.2, 20.6], [29.6, 25.4], [21.2, 30.2]], O, K, 1.1)),
  'attach-env': svg(pa('M3.5,8.5a2,2 0 0 1 2-2H12l3,3.5h11.5a2,2 0 0 1 2,2V24.5a2,2 0 0 1-2,2h-21a2,2 0 0 1-2-2Z', OT, K, 1.2) +
    ci(16, 18.4, 5.6, B, K, 1.1) + el(14.2, 16.4, 2.2, 1.3, BT, 'none', 0, 'transform="rotate(-35 14.2 16.4)"')),
  'snap-ground': svg(el(16, 25.5, 13, 3.4, PAPER, K, 1.2) + rc(8.5, 4.5, 15, 9, L, K, 1.2) + ln(8.5, 13.5, 23.5, 13.5, B, 2.4) +
    ln(16, 23.5, 16, 16.4, O, 2) + pl([[12.8, 19.4], [16, 16.2], [19.2, 19.4]], O, 2)),
  // a coil: a spring seen a little from above (the near turns dark, the far ones light), the sweep in orange
  'coil': svg([0, 1, 2, 3].map((i) => { const y = 7 + i * 5.5; return pa(`M6,${y} C6,${y + 3.2} 26,${y + 3.2} 26,${y}`, 'none', K, 2) + pa(`M26,${y} C26,${y - 3.2} 6,${y - 3.2 + 5.5} 6,${y + 5.5}`, 'none', S, 1.3); }).join('') + ci(6, 7, 2.2, O, K, 1)),
  'assemble': (() => { const p = iso(16, 14.5), w = 9, l = p(0, w, 3), r = p(w, 0, 3);
    return svg(box(p, w, w, 3) + box(p, w, w, 3, { z0: 3, top: OT }) + ar(l[0] - 7, l[1], l[0] - 1, l[1], O, 2.2, 4.4) + ar(r[0] + 7, r[1], r[0] + 1, r[1], O, 2.2, 4.4)); })(),
  'replace-face': (() => { const p = iso(16, 18), w = 12, h = 8, a = p(0, 0, h), b = p(w, 0, h), c = p(w, w, h), e = p(0, w, h);
    const q = (u, v) => `${xy([(u[0] + v[0]) / 2, (u[1] + v[1]) / 2 - 4])} ${xy(v)}`;
    return svg(box(p, w, w, h - 2) + pa(`M${xy(a)}Q${q(a, b)}Q${q(b, c)}Q${q(c, e)}Q${q(e, a)}Z`, OT, O, 1.8)); })(),
  'offset-face': fit((p) => { const w = 12;
    return box(p, w, w, 4) + ghost(topOf(p, w, w, 4)) + pg(topOf(p, w, w, 10), OT, O, 1.8) + ar(...p(6, 6, 4), ...p(6, 6, 12.5), O, 2, 4); }),
});

// ---------------------------------------------------------------- construct (orange = new reference geometry) and inspect
const rh = (cx, cy, hx = 12, hy = 6) => [[cx, cy - hy], [cx + hx, cy], [cx, cy + hy], [cx - hx, cy]];
const planeO = (a) => pg(a, '#fdd2a0', O, 1.8, 'fill-opacity=".92"');
const planeG = (a) => pg(a, PAPER, K, 1.2);
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

Object.assign(ICONS, {
  'offset-plane': svg(planeG(rh(13.5, 24, 10.5, 5.2)) + planeO(rh(13.5, 9.5, 10.5, 5.2)) + ln(24, 9.5, 28.6, 9.5, S, 1.1) + ln(24, 24, 28.6, 24, S, 1.1) + ar2(28.6, 11.4, 28.6, 22.1, S, 1.9, 3.8)),
  'plane-angle': svg(planeG([[16, 18], [28, 24], [16, 30], [4, 24]]) + planeO([[4, 24], [16, 18], [22, 8], [10, 14]]) + pa('M9,25.5A6,3 0 0 0 11.5,18.5', 'none', K, 1.2)),
  'plane-tangent': (() => { const p = iso(13, 19);
    return svg(cyl(13, 6, 7.96, 4.6, 13) + planeO([p(6.5, -7, 0), p(6.5, 7, 0), p(6.5, 7, 15), p(6.5, -7, 15)])); })(),
  'midplane': svg(planeG(rh(16, 25, 11, 5.5)) + planeO(rh(16, 16, 11, 5.5)) + pg(rh(16, 7, 11, 5.5), PAPER, K, 1.2, 'fill-opacity=".6"') + ln(16, 7, 16, 25, S, 1.3, DASH)),
  'plane-3pt': svg(planeO([[5, 22], [21, 27], [27, 12], [11, 7]]) + dt(5, 22) + dt(21, 27) + dt(27, 12)),
  'plane-2edges': svg(planeO([[3, 22], [17, 10], [29, 16], [15, 28]]) + ln(6, 22, 19, 11, B, 2.2) + ln(17, 26, 27, 17.5, B, 2.2) + sq(6, 22) + sq(19, 11) + sq(17, 26) + sq(27, 17.5)),
  'axis-cyl': svg(cyl(16, 10, 7, 4, 14) + ln(16, 2, 16, 30, O, 2.4) + ci(16, 10, 1.8, O, W, 1)),
  'axis-2pt': svg(ln(3, 26, 29, 6, O, 2.4) + dt(9, 21.5) + dt(23, 10.7)),
  'axis-edge': fit((p) => box(p, 11, 11, 9) + ln(...p(-4, 11, 9), ...p(15, 11, 9), O, 2.4)),
  'axis-perp': svg(planeG([[16, 17], [28, 23], [16, 29], [4, 23]]) + ln(16, 3, 16, 23, O, 2.4) + dt(16, 23)),
  'point-construct': (() => { const p = iso(16, 17), c = p(5.5, 5.5, 10);
    return svg(box(p, 11, 11, 10) + ln(c[0] - 7, c[1], c[0] + 7, c[1], O, 1.3) + ln(c[0], c[1] - 5, c[0], c[1] + 5, O, 1.3) + ci(c[0], c[1], 3.4, O, W, 1.4)); })(),

  'measure': (() => {
    const cx = 16, cy = 16.5, a = -35;
    let t = '';
    for (let i = 0; i < 10; i++) { const x = 5 + i * 2.55, l = i % 3 === 0 ? 5 : 3; t += pl(rot([[x, 12.5], [x, 12.5 + l]], cx, cy, a), K, 1.1); }
    return svg(pg(rot([[2, 12.5], [30, 12.5], [30, 21.5], [2, 21.5]], cx, cy, a), L, K, 1.2) + t); })(),
  'interference': fit((p) => prism(p, [[0, 0], [9, 0], [9, 9], [0, 9]], 0, 9) + prism(p, [[5, 3], [14, 3], [14, 12], [5, 12]], 0, 9) +
    prism(p, [[5, 3], [9, 3], [9, 9], [5, 9]], 0, 9, { top: RT, st: R, tint: R, halo: false, sw: 1.4 })),
  'curvature': (() => {
    const P0 = [4, 24], C = [16, 0], P2 = [28, 24], hairs = [], tips = [];
    for (let i = 1; i <= 9; i++) {
      const t = i / 10, u = 1 - t, x = u * u * P0[0] + 2 * u * t * C[0] + t * t * P2[0], y = u * u * P0[1] + 2 * u * t * C[1] + t * t * P2[1];
      const tx = 2 * u * (C[0] - P0[0]) + 2 * t * (P2[0] - C[0]), ty = 2 * u * (C[1] - P0[1]) + 2 * t * (P2[1] - C[1]), m = Math.hypot(tx, ty);
      const len = 3 + 7 * Math.sin(Math.PI * t), nx = -ty / m, ny = tx / m, s = ny > 0 ? 1 : -1;
      const e = [x + s * nx * len, y + s * ny * len]; tips.push(e); hairs.push(ln(x, y, e[0], e[1], S, 1.2));
    }
    return svg(hairs.join('') + pl(tips, O, 1.8) + pa('M4,24Q16,0 28,24', 'none', B, 2.4)); })(),
  'section': (() => { const p = iso(15, 16), h = 11, d = 12, A = p(6, 0, 0), Bq = p(6, d, 0), C = p(6, d, h), Dd = p(6, 0, h);
    const Pq = (u, v) => [A[0] + u * (Bq[0] - A[0]) + v * (Dd[0] - A[0]), A[1] + u * (Bq[1] - A[1]) + v * (Dd[1] - A[1])];
    let hatch = '';
    for (const c of [-0.5, -0.25, 0, 0.25, 0.5]) { const a0 = c >= 0 ? [0, c] : [-c, 0], a1 = c >= 0 ? [1 - c, 1] : [1, 1 + c]; const s0 = Pq(...a0), s1 = Pq(...a1); hatch += ln(s0[0], s0[1], s1[0], s1[1], B, 1); }
    return svg(prism(p, [[0, 0], [6, 0], [6, d], [0, d]], 0, h, { halo: true }) + pg([A, Bq, C, Dd], BT, B, 1.6) + hatch +
      pg([p(6, -2.5, -2.5), p(6, d + 2.5, -2.5), p(6, d + 2.5, h + 2.5), p(6, -2.5, h + 2.5)], B, B, 1.2, 'fill-opacity=".1"')); })(),
  'center-mass': (() => { const p = iso(16, 17), c = p(5.5, 5.5, 5), r = 4.8;
    return svg(box(p, 11, 11, 10) + ln(c[0] - 9, c[1], c[0] + 9, c[1], O, 1.4) + ln(c[0], c[1] - 8, c[0], c[1] + 8, O, 1.4) + ci(c[0], c[1], r, W, K, 1.2) +
      pa(`M${r1(c[0])},${r1(c[1])}V${r1(c[1] - r)}A${r},${r} 0 0 1 ${r1(c[0] + r)},${r1(c[1])}Z`, K, 'none', 0) +
      pa(`M${r1(c[0])},${r1(c[1])}V${r1(c[1] + r)}A${r},${r} 0 0 1 ${r1(c[0] - r)},${r1(c[1])}Z`, K, 'none', 0) + ci(c[0], c[1], r, 'none', K, 1.2)); })(),
  'zebra': (() => { const cx = 16, cy = 16, r = 11.5, bands = [[-9.6, -6.8], [-4, -1.2], [1.6, 4.4], [7.2, 10]];
    const band = ([y1, y2]) => { const x1 = Math.sqrt(r * r - y1 * y1), x2 = Math.sqrt(r * r - y2 * y2);
      return `M${r1(cx - x1)},${r1(cy + y1)}L${r1(cx + x1)},${r1(cy + y1)}A${r},${r} 0 0 1 ${r1(cx + x2)},${r1(cy + y2)}L${r1(cx - x2)},${r1(cy + y2)}A${r},${r} 0 0 1 ${r1(cx - x1)},${r1(cy + y1)}Z`; };
    return svg(ci(cx, cy, r, 'none', '#fff', 2.8, 'stroke-opacity=".5"') + ci(cx, cy, r, W, 'none', 0) + grp(bands.map((b) => pa(band(b), K, 'none', 0)).join(''), 'rotate(-28 16 16)') + ci(cx, cy, r, 'none', K, 1.2)); })(),
});

// ---------------------------------------------------------------- insert / export / file, select
const FOLD = '#f5c27a', FOLD2 = '#f9dcae';
const CUR = 'M0,0L0,17L4.6,12.8L8,20.4L10.9,19.1L7.6,11.8L13.6,11.8Z';
const cur = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">` + pa(CUR, W, '#fff', 3.2 / s, 'stroke-opacity=".5"') + pa(CUR, W, K, 1.3 / s) + '</g>';
const cubeS = (cx, cy, n = 5) => box(iso(cx, cy - n / 2), n, n, n, { halo: false, sw: 1 });
const docIn = (inner, arrow) => svg(page(4, 3, 16, 24, 5) + inner + (arrow === 'in' ? ar(30, 21, 21.5, 21, O, 2.6, 4.6) : ar(15, 21, 29.5, 21, O, 2.6, 4.6)));
const docOut = (inner) => svg(page(3, 3, 16, 24, 5) + inner + ar(15.5, 21, 29.5, 21, O, 2.6, 4.6));
const cadMark = (x, y) => ci(x, y, 3.4, 'none', B, 1.6) + pl([[x - 4.5, y + 7], [x + 4.5, y + 7]], B, 1.6) + sq(x - 4.5, y + 7) + sq(x + 4.5, y + 7);
const stlMark = (x, y) => pg([[x - 5, y + 5], [x, y - 5], [x + 5, y + 5]], 'none', B, 1.4) + pl([[x - 5, y + 5], [x + 1.5, y + 1], [x, y - 5]], B, 1.1) + pl([[x + 1.5, y + 1], [x + 5, y + 5]], B, 1.1);
const floppy = (ox = 0, oy = 0, s = 1) => `<g transform="translate(${ox} ${oy}) scale(${s})">` +
  pa('M5,5H22L27,10V25Q27,27 25,27H7Q5,27 5,25Z', '#fff', '#fff', 3.4, 'stroke-opacity=".5"') +
  pa('M5,7Q5,5 7,5H22L27,10V25Q27,27 25,27H7Q5,27 5,25Z', B, K, 1.3) + rc(9, 5, 12, 8, L, K, 1.1) + rc(16.5, 6.6, 2.6, 4.6, K, 'none', 0) + rc(8.5, 17, 15, 10, W, K, 1.1) + ln(11, 20.5, 21, 20.5, S, 1) + ln(11, 23.5, 21, 23.5, S, 1) + '</g>';
const folderBack = 'M3,7H11L14,10.5H27V25H3Z';

Object.assign(ICONS, {
  'insert-dxf': docIn(cadMark(12, 11), 'in'),
  'insert-step': docIn(cubeS(12, 16, 6.5), 'in'),
  'insert-svg': docIn(pa('M7,20C8,9 15,9 16,16', 'none', B, 1.7) + ln(7, 20, 9.5, 12, S, 1) + ln(16, 16, 14, 10.5, S, 1) + sq(7, 20) + sq(16, 16), 'in'),
  'insert-image': docIn(pg([[6, 23], [11, 15], [14.5, 19.5], [16.5, 17], [19, 23]], M, K, 1.1) + ci(15.5, 10.5, 2.2, O, 'none', 0), 'in'),
  'export': docOut(ln(6.5, 10, 15.5, 10, S, 1.3) + ln(6.5, 14, 15.5, 14, S, 1.3) + ln(6.5, 18, 11, 18, S, 1.3)),
  'export-step': docOut(cubeS(11, 15, 6.5)),
  'export-stl': docOut(stlMark(11, 13.5)),
  'export-dxf': docOut(cadMark(11, 10.5)),
  'export-pdf': docOut(rc(6.5, 9, 9, 6, R, 'none', 0) + ln(6.5, 19, 15.5, 19, S, 1.3)),
  // the build web page: an exported page (as the other exports) showing a browser's title bar over a block
  'build-page': docOut(rc(5.5, 9, 10, 3, B, 'none', 0) + box(iso(10.5, 17.5), 5, 5, 4, { top: OT, halo: false, sw: 1 })),
  'save': svg(floppy()),
  'save-as': svg(floppy(-1.5, -2.5, 0.88) + pg([[18, 25], [25.5, 17.5], [28.5, 20.5], [21, 28]], O, K, 1.1) + pg([[18, 25], [21, 28], [16.8, 29.2]], L, K, 1)),
  'open': svg(pa(folderBack, FOLD, K, 1.2) + pg([[3, 25], [7, 14], [30, 14], [26, 25]], FOLD2, K, 1.2)),
  'new-design': svg(page(6, 3, 18, 24, 6) + ln(10, 13, 20, 13, S, 1.3) + ln(10, 17, 20, 17, S, 1.3) + plus(24.5, 23.5, G, 5.6)),
  'undo': svg(pa('M14,12H19.5A6.5,6.5 0 0 1 19.5,25H12', 'none', S, 3) + head(14, 12, 7.5, 12, S, 4.4)),
  'redo': svg(pa('M18,12H12.5A6.5,6.5 0 0 0 12.5,25H20', 'none', S, 3) + head(18, 12, 24.5, 12, S, 4.4)),
  'file-menu': svg(page(5, 3, 18, 24, 6) + ln(9, 12, 19, 12, S, 1.3) + ln(9, 16, 19, 16, S, 1.3) + ci(24, 23, 5.6, B, W, 1.2) + pl([[21.5, 21.8], [24, 24.3], [26.5, 21.8]], W, 2)),
  'data-panel': svg([0, 1, 2].map((r) => [0, 1, 2].map((c) => rc(4.5 + c * 8, 4.5 + r * 8, 6.5, 6.5, r === 1 && c === 1 ? B : L, K, 1.1, 1.2)).join('')).join('')),
  'print': svg(rc(9, 4.5, 14, 9, W, K, 1.2) + rc(4, 12, 24, 11, L, K, 1.2, 2.5) + rc(9, 19, 14, 8.5, W, K, 1.2) + ln(11.5, 22, 20.5, 22, S, 1.1) + ln(11.5, 24.8, 20.5, 24.8, S, 1.1) + ci(24, 15.5, 1.3, G, 'none', 0)),

  'select': svg(rc(14, 5, 13, 13, B, B, 1.4, 1.5, 'fill-opacity=".25"') + cur(7, 4.5, 1.05)),
  'select-window': svg(rc(3.5, 5, 19, 16, B, B, 1.6, 0, 'fill-opacity=".18" stroke-dasharray="3 2"') + cubeS(11, 17, 6) + cur(17.5, 15, 0.95)),
  'select-freeform': svg(pa('M6,14C3,7 14,3 21,6C28,9 26,17 18,19C12,20.5 8,18.5 10,15', 'none', B, 2, 'stroke-dasharray="3 2"') + pa('M10,15C10,19 8,23 6,26', 'none', S, 1.3) + cur(17.5, 15.5, 0.95)),
  'select-paint': svg(ci(13.5, 13.5, 9, B, B, 1.6, 'fill-opacity=".22" stroke-dasharray="3 2"') + cur(11, 9.5, 1.05)),
  'select-filter': svg(pa('M3.5,5.5H28.5L19,17V26L13,23V17Z', L, K, 1.2) + dt(10, 11, B) + dt(16, 11, B) + dt(22, 11, B)),
  // the SELECT menu's tools (0.11): a magnifier over the selection window; a name field; a dashed boundary around a
  // part; a small and a big part with a size arrow; picked and not picked swapping; a seed face inside red boundaries
  'sel-tools': svg(rc(3.5, 5, 17, 14, B, B, 1.6, 0, 'fill-opacity=".16" stroke-dasharray="3 2"') + ci(19, 18, 6, W, K, 1.8) + ln(23.4, 22.4, 28, 27, K, 2.6)),
  'sel-name': svg(rc(3.5, 8.5, 25, 15, W, K, 1.3, 2.5) + pl([[8, 19.5], [10.6, 12], [13.2, 19.5]], K, 1.5) + ln(9, 17, 12.2, 17, K, 1.3) + ln(17.5, 11.5, 17.5, 20.5, B, 1.8)),
  'sel-boundary': fit((p) => pg([p(-3, -3, 0), p(15, -3, 0), p(15, 15, 0), p(-3, 15, 0)], 'none', B, 1.4, DASH) + box(p, 6, 6, 6, { z0: 0 }) + pl([p(-3, -3, 0), p(-3, -3, 13), p(15, -3, 13), p(15, -3, 0)], B, 1.4, DASH) + pl([p(15, -3, 13), p(15, 15, 13), p(-3, 15, 13), p(-3, -3, 13)], B, 1.4, DASH) + pl([p(15, 15, 13), p(15, 15, 0)], B, 1.4, DASH) + pl([p(-3, 15, 13), p(-3, 15, 0)], B, 1.4, DASH), { size: 27 }),
  'sel-size': svg(box(iso(8.5, 15), 5, 5, 5, { halo: false, sw: 1 }) + box(iso(21, 15.5), 9, 9, 9, { halo: false, sw: 1 }) + ar(6, 27, 28, 27, B, 1.4, 3.4) + ar(28, 27, 4, 27, B, 1.4, 3.4)),
  'sel-invert': svg(rc(4, 4, 14, 14, B, B, 1.6, 1.5, 'fill-opacity=".35"') + rc(14, 14, 14, 14, W, K, 1.4, 1.5, 'stroke-dasharray="3 2"') + arcAr(16, 16, 9.5, 200, 250, O, 1.8, 3.6) + arcAr(16, 16, 9.5, 20, 70, O, 1.8, 3.6)),
  'sel-seed': svg(pg([[3, 21], [12, 7], [29, 11], [20, 25]], L, K, 1.2) + pl([[9.5, 11], [18.5, 24]], R, 1.8) + pl([[21, 8.6], [26.5, 16]], R, 1.8) + ci(17, 15.5, 2.6, O, K, 1)),
  'sel-face': fit((p) => box(p, 12, 12, 9) + pg([p(0, 0, 9), p(12, 0, 9), p(12, 12, 9), p(0, 12, 9)], B, B, 1.2, 'fill-opacity=".5"')),
  'sel-edge': fit((p) => box(p, 12, 12, 9) + pl([p(12, 0, 9), p(12, 12, 9)], B, 3)),
  'sel-body': fit((p) => box(p, 11, 11, 11, { tint: B, top: BT })),
  'sel-comp': svg(pa(COMP_FRAME, 'none', W, 4.2, 'stroke-opacity=".5"') + pa(COMP_FRAME, 'none', B, 1.8) + box(iso(16, 21.5), 8, 8, 8.5, { tint: B, top: BT })),
  'sel-priority': svg(box(iso(13, 22), 8, 8, 8) + ar(25, 25, 25, 6, O, 2.2, 4.6)),
  'sel-set': svg(rc(9, 4, 19, 15, BT, B, 1.4, 1.5) + rc(6.5, 7.5, 19, 15, BT, B, 1.4, 1.5) + rc(4, 11, 19, 15, W, B, 1.6, 1.5, 'stroke-dasharray="3 2"') + cubeS(13.5, 22, 5.5)),
  'comp-drag': svg(pa(COMP_FRAME, 'none', W, 4.2, 'stroke-opacity=".5"') + pa(COMP_FRAME, 'none', K, 1.6) + box(iso(13.5, 19.5), 7, 7, 7.5) + ar(19, 18, 28.5, 18, O, 2, 4) + ar(19, 18, 19, 8.5, O, 2, 4)),
  // POSITION (a dragged component waiting): Capture Position keeps it (a green tick), Revert puts it back (a turn back)
  'pos-capture': svg(pa(COMP_FRAME, 'none', W, 4.2, 'stroke-opacity=".5"') + pa(COMP_FRAME, 'none', K, 1.6) + box(iso(14, 21.5), 8, 8, 8.5) + chk(24.5, 8.5, G, 6)),
  'pos-revert': svg(pa(COMP_FRAME, 'none', W, 4.2, 'stroke-opacity=".5"') + pa(COMP_FRAME, 'none', K, 1.6) + box(iso(14, 21.5), 8, 8, 8.5) + arcAr(23.5, 10, 5.5, 330, 120, O, 2, 4)),
});

// ---------------------------------------------------------------- extruded profiles + sheet metal
const arcPts = (cy, cz, r, a0, a1, n = 6) => Array.from({ length: n + 1 }, (_, i) => { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; return [cy + r * Math.cos(a), cz + r * Math.sin(a), 1]; });

/** Offset a (y,z) polyline by t to its left and return the closed thick polygon. */
function thickPoly(pts, t) {
  const n = pts.length, nr = [];
  for (let i = 0; i < n - 1; i++) { const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], d = Math.hypot(dx, dy) || 1; nr.push([-dy / d, dx / d]); }
  const off = pts.map((q, i) => {
    const a = nr[Math.max(0, i - 1)], b = nr[Math.min(n - 2, i)];
    let mx = a[0] + b[0], my = a[1] + b[1]; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
    const k = t / (mx * b[0] + my * b[1] || 1); return [q[0] + mx * k, q[1] + my * k, q[2]];
  });
  return pts.concat(off.reverse());
}

/** Extrude a (y,z) profile along x from x0 to x1; the x1 end face is the visible profile. */
function sweepX(p, prof, x0, x1, o = {}) {
  const { st = K, sw = 1.2, halo = true, endFill = D, hole = null } = o;
  const n = prof.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const a = prof[i], b = prof[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = area > 0 ? 1 : -1, vis = [], faces = [];
  for (let i = 0; i < n; i++) {
    const a = prof[i], b = prof[(i + 1) % n], ny = sg * (b[1] - a[1]), nz = -sg * (b[0] - a[0]);
    vis.push(ny + nz > 1e-6);
    if (vis[i]) faces.push({ i, ny, nz, k: a[0] + a[1] + b[0] + b[1] });
  }
  faces.sort((u, v) => u.k - v.k);
  const P = (x, q) => p(x, q[0], q[1]);
  const quad = (f) => { const a = prof[f.i], b = prof[(f.i + 1) % n]; return [P(x0, a), P(x1, a), P(x1, b), P(x0, b)]; };
  const endp = prof.map((q) => P(x1, q));
  let out = '';
  if (halo) { faces.forEach((f) => { out += hg(quad(f)); }); out += hg(endp); }
  faces.forEach((f) => {
    const a = prof[f.i], b = prof[(f.i + 1) % n], q = quad(f);
    const c0 = mix(M, L, Math.max(0, f.nz / (Math.abs(f.ny) + Math.abs(f.nz) || 1))), c = o.tint ? mix(c0, o.tint, 0.6) : c0;
    out += pg(q, c, c, 0.6) + ln(q[0][0], q[0][1], q[3][0], q[3][1], st, sw);
    if (a[2] !== 1 || vis[(f.i + n - 1) % n] !== vis[f.i]) out += ln(q[0][0], q[0][1], q[1][0], q[1][1], st, sw);
    if (b[2] !== 1 || vis[(f.i + 1) % n] !== vis[f.i]) out += ln(q[3][0], q[3][1], q[2][0], q[2][1], st, sw);
  });
  const ef = o.tint ? mix(endFill, o.tint, 0.6) : endFill;
  if (hole) {
    const hp2 = hole.map((q) => P(x1, q));
    return out + `<path d="M${endp.map(xy).join('L')}ZM${hp2.map(xy).join('L')}Z" fill="${ef}" fill-rule="evenodd" stroke="${st}" stroke-width="${sw}"/>` +
      pg(hp2, '#4a5560', st, sw * 0.8);
  }
  return out + pg(endp, ef, st, sw);
}

const bentL = (Ly, h, t, ro) => [[Ly, 0], [Ly, t], ...arcPts(ro, ro, ro - t, -90, -180, 5), [t, h], [0, h], ...arcPts(ro, ro, ro, 180, 270, 5)];
const gear = (cx, cy, r, c = O) => {
  const pts = [];
  for (let i = 0; i < 8; i++) for (const [da, rr] of [[-13, 0.74], [-8, 1], [8, 1], [13, 0.74]]) { const a = (i * 45 + da) * Math.PI / 180; pts.push([cx + r * rr * Math.cos(a), cy - r * rr * Math.sin(a)]); }
  return pg(pts, c, K, 1.1) + ci(cx, cy, r * 0.32, W, K, 1);
};

Object.assign(ICONS, {
  'sm-rules': svg(sweepX(iso(14, 16.5), bentL(13, 11, 2, 3.2), 0, 12) + gear(8.5, 8.5, 6.5)),
  'sm-flange': fit((p) => { const t = 2, ro = 3.2;
    return sweepX(p, [...arcPts(ro, ro, ro - t, -90, -180, 5), [t, 11], [0, 11], ...arcPts(ro, ro, ro, 180, 270, 5)], 0, 12, { tint: O }) + prism(p, [[0, ro], [12, ro], [12, 13], [0, 13]], 0, t); }),
  'sm-contour-flange': fit((p) => { const line = [[0, 13], [0, 3], [7, 3], [7, 9], [13, 9]];
    return sweepX(p, thickPoly(line, 2.2), 0, 10) + pl(line.map((q) => p(10, q[0], q[1])), B, 2.2) + sq(...p(10, 0, 13)) + sq(...p(10, 13, 9)); }),
  'sm-hem': fit((p) => { const t = 2, r = 0.6, arc = arcPts(6, t + r, r, -90, -270, 6);
    return prism(p, [[0, 6], [14, 6], [14, 13.5], [0, 13.5]], 0, t) + sweepX(p, thickPoly([[6, t], ...arc.slice(1, -1), [6, t + 2 * r], [11.5, t + 2 * r]], t), 0, 14, { tint: O }); }),
  'sm-bend': svg(sweepX(iso(14, 16.5), bentL(13, 10, 2, 3.2), 0, 12) + arcAr(14.5, 12.5, 8, 215, 120, O, 2.4, 4.6)),
  'sm-unfold': svg(sweepX(iso(9, 12), bentL(7, 6, 1.6, 2.2), 0, 8) + box(iso(18, 19.5), 9, 9, 1.6) + ar(17, 9, 25.5, 15, O, 2.4, 4.6)),
  'sm-refold': svg(box(iso(14, 21), 9, 9, 1.6) + sweepX(iso(21, 14), bentL(7, 6, 1.6, 2.2), 0, 8) + ar(7.5, 17, 14, 10.5, O, 2.4, 4.6)),
  // the fold view (#87): a bent part with the turn of its flange, played (the orange arc)
  'fold-anim': svg(sweepX(iso(13, 15), bentL(7, 7, 1.6, 2.2), 0, 9) + arcAr(17, 15, 9.5, 200, 330, O, 2.2, 4.4) + pg([[22, 22], [28.5, 25.5], [22, 29]], G, K, 1.1)),
  'sm-flat-pattern': fit((p, s) => { const w = 16, d = 13, h = 1.6;
    return box(p, w, d, h, { top: PAPER }) + pg(topOf(p, w, d, h), 'none', B, 1.6) + ln(...p(5.5, 0.8, h), ...p(5.5, d - 0.8, h), O, 1.6, DASH) + ln(...p(10.5, 0.8, h), ...p(10.5, d - 0.8, h), O, 1.6, DASH) +
      el(...p(13.2, 6.5, h), 1.9 * s, 1.1 * s, '#4a5560', 'none', 0); }),
  'sm-convert': svg(shellBox(iso(13, 16.5), 11, 11, 9, 2, 4) + arcAr(24.5, 8, 5.6, 200, 20, O, 2.2, 4) + arcAr(24.5, 8, 5.6, 20, -160, O, 2.2, 4)),
  'sm-rip': fit((p) => { const t = 2, ro = 3.2, h = 11, ri = ro - t;
    const path = [[t, h], ...arcPts(ro, ro, ri, -180, -90, 5).map((q) => [q[0], q[1]]), [13, t]].map((q) => p(6, q[0], q[1]));
    return sweepX(p, bentL(13, h, t, ro), 0, 12) + pl(path, W, 4.6, 'stroke-opacity=".7"') + pl(path, R, 2.4); }),
  // Corner Closure (0.102.0): two walls on a sheet meeting at a corner, their mitered ends a gap apart (orange)
  'sm-corner': fit((p) => { const t = 1.8, hw = 10, g = 0.9;
    return prism(p, [[0, 0], [14, 0], [14, 14], [0, 14]], -t, t, { top: PAPER })
      + prism(p, [[0, g], [t, t + g], [t, 13], [0, 13]], 0, hw, { tint: O })
      + prism(p, [[g, 0], [13, 0], [13, t], [t + g, t]], 0, hw)
      + ln(...p(g / 2, g / 2, hw), ...p(t + g / 2, t + g / 2, hw), O, 2) + ln(...p(g / 2, g / 2, 0), ...p(g / 2, g / 2, hw), O, 1.6, DASH); }),
  'sm-corner-relief': fit((p, s) => { const h = 2.2;
    return prism(p, [[0, 0], [10, 0], [10, 5.5], [16, 5.5], [16, 14], [0, 14]], 0, h, { top: PAPER }) + ln(...p(0, 5.5, h), ...p(10, 5.5, h), O, 1.7, DASH) + ln(...p(10, 5.5, h), ...p(10, 14, h), O, 1.7, DASH) +
      el(...p(10, 5.5, h), 3.1 * s, 1.8 * s, '#4a5560', O, 2); }),
  'sm-gauge': (() => { let s = '';
    for (let i = 0; i < 8; i++) s += pg(rot([[16 - 1.1, 5], [16 + 1.1, 5], [16 + 1.1, 9], [16 - 1.1, 9]], 16, 16, i * 45), '#4a5560', 'none', 0);
    return svg(ci(16, 16, 12, 'none', '#fff', 2.8, 'stroke-opacity=".5"') + ci(16, 16, 12, L, 'none', 0) + s + ci(16, 16, 12, 'none', K, 1.2) + ci(16, 16, 3, W, K, 1.2) + ci(16, 16, 7, 'none', B, 1.6, 'stroke-dasharray="2 2"')); })(),
});

// ---------------------------------------------------------------- structural steel frames
const ghostO = (a) => pg(a, 'none', O, 1.4, DASH);
const ghostR = (a) => pg(a, R, R, 1.5, 'fill-opacity=".14" stroke-dasharray="2.4 2"');
const sect = (prof, o = {}) => fit((p) => sweepX(p, prof, 0, 12, o) + pg(prof.map((q) => p(12, q[0], q[1])), 'none', B, 1.5), { size: 26 });
const holeE = (p, s, x, y, z, rx = 2, ry = 1.15) => el(...p(x, y, z), rx * s, ry * s, '#4a5560', K, 1);
const hssO = [[1.4, 0], [9.6, 0], [11, 1.4], [11, 9.6], [9.6, 11], [1.4, 11], [0, 9.6], [0, 1.4]];
const hssH = [[3.2, 2], [7.8, 2], [9, 3.2], [9, 7.8], [7.8, 9], [3.2, 9], [2, 7.8], [2, 3.2]];
const IBEAM = [[0, 0], [12, 0], [12, 2], [7, 2], [7, 10], [12, 10], [12, 12], [0, 12], [0, 10], [5, 10], [5, 2], [0, 2]];

Object.assign(ICONS, {
  'fr-angle': sect([[0, 0], [12, 0], [12, 2.6], [2.6, 2.6], [2.6, 12], [0, 12]]),
  'fr-hss': sect(hssO, { hole: hssH }),
  'fr-channel': sect([[0, 0], [8, 0], [8, 2], [2, 2], [2, 10], [8, 10], [8, 12], [0, 12]]),
  'fr-wide-flange': sect(IBEAM),
  'fr-pipe': sect(circPts((t) => [6 + 6 * Math.cos(t), 6 + 6 * Math.sin(t), 1], 26), { hole: circPts((t) => [6 + 4 * Math.cos(t), 6 + 4 * Math.sin(t), 1], 26) }),
  'fr-flatbar': sect([[0, 0], [13, 0], [13, 2.8], [0, 2.8]]),
  // aluminum T-slot: a T-slot in every face, centre bore
  'fr-tslot': sect([
    [0, 0], [4.7, 0], [4.7, 1.2], [3.4, 1.2], [3.4, 2.2], [4.8, 3.6], [7.2, 3.6], [8.6, 2.2], [8.6, 1.2], [7.3, 1.2], [7.3, 0],
    [12, 0], [12, 4.7], [10.8, 4.7], [10.8, 3.4], [9.8, 3.4], [8.4, 4.8], [8.4, 7.2], [9.8, 8.6], [10.8, 8.6], [10.8, 7.3], [12, 7.3],
    [12, 12], [7.3, 12], [7.3, 10.8], [8.6, 10.8], [8.6, 9.8], [7.2, 8.4], [4.8, 8.4], [3.4, 9.8], [3.4, 10.8], [4.7, 10.8], [4.7, 12],
    [0, 12], [0, 7.3], [1.2, 7.3], [1.2, 8.6], [2.2, 8.6], [3.6, 7.2], [3.6, 4.8], [2.2, 3.4], [1.2, 3.4], [1.2, 4.7], [0, 4.7],
  ], { hole: circPts((t) => [6 + 1.1 * Math.cos(t), 6 + 1.1 * Math.sin(t), 1], 14) }),
  // strut channel: back down, lips turned in around the slot at the top
  'fr-strut': sect([[0, 0], [12, 0], [12, 12], [8.2, 12], [8.2, 9.8], [9.6, 9.8], [9.6, 10.6], [10.6, 10.6], [10.6, 1.4], [1.4, 1.4], [1.4, 10.6], [2.4, 10.6], [2.4, 9.8], [3.8, 9.8], [3.8, 12], [0, 12]]),
  'fr-plate': fit((p, s) => box(p, 16, 12, 2.6) + holeE(p, s, 3, 3, 2.6) + holeE(p, s, 13, 3, 2.6) + holeE(p, s, 3, 9, 2.6) + holeE(p, s, 13, 9, 2.6)),
  'fr-gusset': fit((p, s) => prism(p, [[0, 0], [15, 0], [15, 4.5], [4.5, 15], [0, 15]], 0, 2.6) + holeE(p, s, 3, 3, 2.6) + holeE(p, s, 11.5, 2.3, 2.6) + holeE(p, s, 2.3, 11.5, 2.6) + holeE(p, s, 8.5, 8.5, 2.6, 1.8, 1)),
  'fr-baseplate': fit((p, s) => box(p, 16, 16, 2) + holeE(p, s, 2.6, 2.6, 2, 1.7, 1) + holeE(p, s, 13.4, 2.6, 2, 1.7, 1) + holeE(p, s, 2.6, 13.4, 2, 1.7, 1) + holeE(p, s, 13.4, 13.4, 2, 1.7, 1) +
    prism(p, [[5.5, 5.5], [10.5, 5.5], [10.5, 10.5], [5.5, 10.5]], 2, 9.5)),
  'fr-insert': svg(sweepX(iso(14, 17), IBEAM.map(([y, z]) => [y * 0.9, z * 0.9]), 0, 11) + plus(25, 7, O)),
  'fr-miter': fit((p) => prism(p, [[0, 10], [10, 10], [10, 0], [14, 0], [14, 14], [0, 14]], 0, 5.5) + ln(...p(10, 10, 5.5), ...p(14, 14, 5.5), O, 2.8)),
  'fr-trim-extend': fit((p) => prism(p, [[0, 0], [12, 0], [12, 6], [0, 6]], 0, 6) + pg([p(8.6, -1.6, -1.6), p(8.6, 7.6, -1.6), p(8.6, 7.6, 7.6), p(8.6, -1.6, 7.6)], R, R, 1.6, 'fill-opacity=".22"') +
    ar(...p(12.8, 3, 3), ...p(21, 3, 3), O, 2.8, 5)),
  'fr-notch': fit((p) => prism(p, [[0, 0], [11, 0], [11, 4.5], [17, 4.5], [17, 9], [0, 9]], 0, 6) +
    [[p(11, 4.5, 6), p(17, 4.5, 6), p(17, 4.5, 0), p(11, 4.5, 0)], [p(17, 0, 6), p(17, 4.5, 6), p(17, 4.5, 0), p(17, 0, 0)], [p(11, 0, 6), p(17, 0, 6), p(17, 4.5, 6), p(11, 4.5, 6)]].map(ghostR).join('')),
  'fr-lengthen': fit((p) => { const z = 5.5, y = 6;
    return prism(p, [[0, 0], [11, 0], [11, y], [0, y]], 0, z) + [[p(11, y, z), p(19, y, z), p(19, y, 0), p(11, y, 0)], [p(19, 0, z), p(19, y, z), p(19, y, 0), p(19, 0, 0)], [p(11, 0, z), p(19, 0, z), p(19, y, z), p(11, y, z)]].map(ghostO).join('') +
      ar(...p(11.8, 3, 2.7), ...p(18.2, 3, 2.7), O, 2.4, 4.4); }),
  'fr-change': svg(rc(3, 8, 11, 11, L, K, 1.2, 1.5) + rc(6.5, 11.5, 4, 4, '#4a5560', K, 1) + pg(IBEAM.map(([y, z]) => [18 + y * 0.9, 19.5 - z * 0.9]), L, K, 1.2) +
    pa('M7,6.5Q16,0.5 25,6.5', 'none', O, 2.2) + head(21.4, 5.5, 25.2, 6.8, O, 2.6) + pa('M25,22.5Q16,29 7,22.5', 'none', O, 2.2) + head(10.6, 23.5, 6.8, 22.2, O, 2.6)),
  'fr-cutlist': svg(rc(4, 3.5, 24, 25, PAPER, K, 1.2, 2) + rc(4, 3.5, 24, 6, B, K, 1.2, 2) + [0, 1, 2].map((i) => rc(7, 12.5 + i * 5.6, 7 + i * 2.5, 2.8, '#4a5560', 'none', 0, 0.8) + ln(21, 13.9 + i * 5.6, 25, 13.9 + i * 5.6, S, 1.4)).join('')),
});

// ---------------------------------------------------------------- HVAC duct fittings (orange = open flanged ends)
const DARK = '#39424c';
const ringX = (p, x, yc, zc, r, n = 22) => circPts((t) => p(x, yc + r * Math.cos(t), zc + r * Math.sin(t)), n);
function hull(pts) {
  const a = pts.slice().sort((u, v) => u[0] - v[0] || u[1] - v[1]), cr = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const lo = [], up = [];
  for (const q of a) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = a.length - 1; i >= 0; i--) { const q = a[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  up.pop(); lo.pop(); return lo.concat(up);
}
const openX = (p, x, y0, y1, z0, z1, i = 1.3) => pg([p(x, y0, z1), p(x, y1, z1), p(x, y1, z0), p(x, y0, z0)], ORL, K, 1.1) +
  pg([p(x, y0 + i, z1 - i), p(x, y1 - i, z1 - i), p(x, y1 - i, z0 + i), p(x, y0 + i, z0 + i)], DARK, K, 0.8);
const openY = (p, y, x0, x1, z0, z1, i = 1.3) => pg([p(x0, y, z1), p(x1, y, z1), p(x1, y, z0), p(x0, y, z0)], ORL, K, 1.1) +
  pg([p(x0 + i, y, z1 - i), p(x1 - i, y, z1 - i), p(x1 - i, y, z0 + i), p(x0 + i, y, z0 + i)], DARK, K, 0.8);
const circY = (yc, zc, r, n = 24) => circPts((t) => [yc + r * Math.cos(t), zc + r * Math.sin(t), 1], n);
const stad = (yc, zc, hw, hh, n = 8) => {
  const o = [];
  for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + Math.PI * i / n; o.push([yc + hw - hh + hh * Math.cos(a), zc + hh * Math.sin(a), 1]); }
  for (let i = 0; i <= n; i++) { const a = Math.PI / 2 + Math.PI * i / n; o.push([yc - hw + hh + hh * Math.cos(a), zc + hh * Math.sin(a), 1]); }
  return o;
};
const ringEll = (x, y, r, ang) => `<g transform="rotate(${ang} ${r1(x)} ${r1(y)})">` + el(x, y, r * 0.577 + 0.6, r + 0.9, ORL, K, 1.1) + el(x, y, r * 0.577 - 0.5, r - 1.1, DARK, K, 0.8) + '</g>';
const cone = (cx, by, rbx, rby, ty, rtx, rty, top = L) => {
  const body = `M${r1(cx - rbx)},${r1(by)}A${rbx},${rby} 0 0 0 ${r1(cx + rbx)},${r1(by)}L${r1(cx + rtx)},${r1(ty)}L${r1(cx - rtx)},${r1(ty)}Z`;
  return hp(body) + pa(body, M, 'none', 0) + pa(`M${r1(cx - rbx)},${r1(by)}L${r1(cx - rtx)},${r1(ty)}M${r1(cx + rbx)},${r1(by)}L${r1(cx + rtx)},${r1(ty)}M${r1(cx - rbx)},${r1(by)}A${rbx},${rby} 0 0 0 ${r1(cx + rbx)},${r1(by)}`, 'none', K, 1.2) +
    el(cx, ty, rtx, rty, top, K, 1.2);
};

const elbowPts = () => { const c = 12, o = []; for (let i = 0; i <= 8; i++) { const a = (180 + 90 * i / 8) * Math.PI / 180; o.push([c + 11 * Math.cos(a), c + 11 * Math.sin(a), 1]); }
  for (let i = 8; i >= 0; i--) { const a = (180 + 90 * i / 8) * Math.PI / 180; o.push([c + 3 * Math.cos(a), c + 3 * Math.sin(a), 1]); } return o; };

Object.assign(ICONS, {
  'duct-straight': fit((p) => box(p, 15, 8, 7) + openX(p, 15, 0, 8, 0, 7)),
  // (round 8) a lined duct: its open end shows the liner round the inside (TAKEOFF > SETTINGS > Duct Liner)
  'duct-liner': fit((p) => box(p, 15, 8, 7) + pg([p(15, 0, 7), p(15, 8, 7), p(15, 8, 0), p(15, 0, 0)], ORL, K, 1.1) + pg([p(15, 0.9, 6.1), p(15, 7.1, 6.1), p(15, 7.1, 0.9), p(15, 0.9, 0.9)], O, K, 0.8) + pg([p(15, 2.3, 4.7), p(15, 5.7, 4.7), p(15, 5.7, 2.3), p(15, 2.3, 2.3)], DARK, K, 0.8)),
  // flex: a round tube with its wire's ribs (TAKEOFF's Flex)
  'duct-flex': fit((p) => sweepX(p, circY(5, 5, 4.2), 0, 15) + [2.5, 5, 7.5, 10, 12.5].map((x) => pg(ringX(p, x, 5, 5, 4.2, 20), 'none', K, 0.7)).join('')),
  // an end cap: a straight closed at its end
  'duct-cap': fit((p) => box(p, 15, 8, 7) + pg([p(15, 0, 7), p(15, 8, 7), p(15, 8, 0), p(15, 0, 0)], DARK, K, 1.1)),
  'duct-elbow-radius': fit((p) => prism(p, elbowPts(), 0, 8) + openY(p, 12, 1, 9, 0, 8) + openX(p, 12, 1, 9, 0, 8)),
  'duct-elbow-square': fit((p) => prism(p, [[0, 0], [14, 0], [14, 8], [8, 8], [8, 14], [0, 14]], 0, 7) + openX(p, 14, 0, 8, 0, 7) + openY(p, 14, 0, 8, 0, 7) + ln(...p(0, 0, 7), ...p(8, 8, 7), K, 1)),
  'duct-transition': fit((p) => prism(p, [[0, 0], [14, 2], [14, 8], [0, 10]], 0, 7) + openX(p, 14, 2, 8, 0, 7)),
  'duct-offset': fit((p) => prism(p, [[0, 0], [7, 0], [11, 4], [15, 4], [15, 9], [10, 9], [6, 5], [0, 5]], 0, 6) + openX(p, 15, 4, 9, 0, 6)),
  'duct-sq2round': fit((p) => {
    const yc = 5, zc = 4, hl = hull([...ringX(p, 3, yc, zc, 3.2, 20), ...[[0, 0], [10, 0], [10, 8], [0, 8]].map(([y, z]) => p(11, y, z))]);
    return sweepX(p, circY(yc, zc, 3.2, 20), 0, 3, { tint: O }) + hg(hl) + pg(hl, M, K, 1.2) + prism(p, [[11, 0], [14, 0], [14, 10], [11, 10]], 0, 8, { halo: false }) + openX(p, 14, 0, 10, 0, 8);
  }),
  'duct-boot': fit((p, s) => { const c = p(6, 4.5, 6);
    return box(p, 14, 9, 6) + openX(p, 14, 0, 9, 0, 6) + cone(c[0], c[1] + 0.5 * s, 6 * s, 3.4 * s, c[1] - 4.5 * s, 4.2 * s, 2.4 * s, ORL) + el(c[0], c[1] - 4.5 * s, 2.8 * s, 1.5 * s, DARK, K, 0.8); }),
  'duct-tee': fit((p) => prism(p, [[0, 0], [16, 0], [16, 6], [11, 6], [11, 14], [5, 14], [5, 6], [0, 6]], 0, 6) + openX(p, 16, 0, 6, 0, 6) + openY(p, 14, 5, 11, 0, 6)),
  'duct-tap': fit((p, s) => { const c = p(8, 4, 7);
    return box(p, 16, 8, 7) + openX(p, 16, 0, 8, 0, 7) + cyl(c[0], c[1] - 4 * s, 4.4 * s, 2.5 * s, 4 * s, { top: ORL, halo: false }) + el(c[0], c[1] - 4 * s, 2.9 * s, 1.65 * s, DARK, K, 0.8); }),
  // a straight with what goes in it: a damper's handle (quadrant) on top and its shaft across
  'duct-damper': fit((p) => { const q = [[6, 2.6], [10.4, 2.6], [10.4, 5.4], [6, 5.4]].map(([x, y]) => p(x, y, 7.3)); const a = p(8.2, -1.4, 3.5), b = p(8.2, 9.4, 3.5);
    return box(p, 16, 8, 7) + openX(p, 16, 0, 8, 0, 7) + ln(a[0], a[1], b[0], b[1], K, 1.1) + pg(q, O, K, 1); }),
  'duct-round-straight': fit((p) => sweepX(p, circY(5.5, 5.5, 5.5), 0, 12.2) + sweepX(p, circY(5.5, 5.5, 6.4), 12.2, 14, { tint: O, hole: circY(5.5, 5.5, 4.4) })),
  'duct-round-elbow': (() => { const C = [16, 11], d = `M27.6,17.8L${xy([C[0] + 5.5 * 0.866, C[1] + 2.75])}Q${xy(C)} ${xy([C[0] - 5.5 * 0.866, C[1] + 2.75])}L4.4,17.8`;
    return svg(tube(d, 9, M, 'butt') + ringEll(27.6, 17.8, 4.5, 30) + ringEll(4.4, 17.8, 4.5, -30)); })(),
  'duct-reducer': fit((p) => { const hl = hull([...ringX(p, 0, 6, 6, 6, 24), ...ringX(p, 12, 6, 6, 3.4, 20)]);
    return hg(hl) + pg(hl, M, K, 1.2) + pg(ringX(p, 12, 6, 6, 4.2, 20), ORL, K, 1.1) + pg(ringX(p, 12, 6, 6, 2.9, 20), DARK, K, 0.8); }),
  'duct-wye': fit((p) => prism(p, [[-0.8, 2.8], [2.8, -0.8], [9, 5.5], [16, 5.5], [16, 10.5], [10.5, 10.5], [10.5, 16], [5.5, 16], [5.5, 9]], 0, 5.5) + openX(p, 16, 5.5, 10.5, 0, 5.5, 1.1) + openY(p, 16, 5.5, 10.5, 0, 5.5, 1.1)),
  'duct-oval': fit((p) => sweepX(p, stad(7, 3.8, 7, 3.8), 0, 10.2) + sweepX(p, stad(7, 3.8, 7.9, 4.7), 10.2, 12, { tint: O, hole: stad(7, 3.8, 5.6, 2.4) })),
  'duct-standards': svg(rc(6, 3.5, 20, 25, L, K, 1.2, 1.5) + rc(6, 3.5, 4.5, 25, M, K, 1.2, 1.5) + rc(13, 8.5, 9.5, 7, 'none', B, 1.7) + ln(13, 8.5, 22.5, 15.5, B, 1) + ln(13, 15.5, 22.5, 8.5, B, 1) +
    ln(13, 19.5, 22.5, 19.5, S, 1.3) + ln(13, 23, 20, 23, S, 1.3) + pg([[19, 3.5], [24, 3.5], [24, 11.5], [21.5, 9.2], [19, 11.5]], O, K, 1)),
  'duct-flat-patterns': (() => { const c = [16, 27.5], pt = (a, r) => [c[0] + r * Math.cos(a * Math.PI / 180), c[1] - r * Math.sin(a * Math.PI / 180)], o1 = pt(28, 22), o2 = pt(152, 22), i2 = pt(152, 9), i1 = pt(28, 9);
    const d = `M${xy(o1)}A22,22 0 0 0 ${xy(o2)}L${xy(i2)}A9,9 0 0 1 ${xy(i1)}Z`;
    return svg(hp(d) + pa(d, PAPER, B, 1.6) + [58, 90, 122].map((a) => ln(...pt(a, 9), ...pt(a, 22), O, 1.6, DASH)).join('') + ln(...pt(28, 9), ...pt(28, 22), B, 0) + ci(...pt(90, 15.5), 1.7, 'none', S, 1.2)); })(),
  'send-jductcam': (() => { const p = iso(10.5, 22.5);
    return svg(rc(12, 3.5, 17, 15, PAPER, K, 1.2, 1.5) + rc(12, 3.5, 17, 4, B, K, 1.2, 1.5) + pl([[15, 15], [15, 10.5], [20, 10.5], [20, 15], [26, 15]], B, 1.5) + box(p, 8, 6, 5, { halo: false, sw: 1.1 }) + openX(p, 8, 0, 6, 0, 5, 1) + ar(15, 23.5, 22, 20.5, O, 2.6, 4.6)); })(),
  // Send to Design (TAKEOFF): the takeoff's duct sent up into DESIGN - a straight, the arrow, the solid fitting it becomes
  'send-design': (() => { const p = iso(8.5, 22.5), q = iso(20.5, 4.5);
    return svg(prism(q, [[0, 0], [11, 0], [11, 4.4], [4.4, 4.4], [4.4, 11], [0, 11]], 0, 5, { tint: B, halo: false, sw: 1.1 }) + box(p, 8, 6, 5, { halo: false, sw: 1.1 }) + openX(p, 8, 0, 6, 0, 5, 1) + ar(13.5, 21.5, 19.5, 16.5, O, 2.6, 4.4)); })(),
  'duct-run': fit((p) => prism(p, [[0, 0], [16, 0], [16, 4.8], [4.8, 4.8], [4.8, 16], [0, 16]], 0, 4.8) + prism(p, [[8, -0.7], [9.6, -0.7], [9.6, 5.5], [8, 5.5]], -0.7, 6.2, { tint: O, top: OT, halo: false }) +
    prism(p, [[-0.7, 8], [5.5, 8], [5.5, 9.6], [-0.7, 9.6]], -0.7, 6.2, { tint: O, top: OT, halo: false }) + openX(p, 16, 0, 4.8, 0, 4.8, 1.1) + openY(p, 16, 0, 4.8, 0, 4.8, 1.1)),
  // a cross: a straight with a branch leaving each side at the same point
  'duct-cross': fit((p) => prism(p, [[0, 4], [5, 4], [5, 0], [11, 0], [11, 4], [16, 4], [16, 10], [11, 10], [11, 14], [5, 14], [5, 10], [0, 10]], 0, 6) + openX(p, 16, 4, 10, 0, 6) + openY(p, 14, 5, 11, 0, 6)),
  // pants (twin bend): a trunk that splits into two legs turning away from each other
  'duct-pants': fit((p) => prism(p, [[-1.8, 1.8], [1.8, -1.8], [8, 4.5], [16, 4.5], [16, 9], [9, 9], [9, 16], [4.5, 16], [4.5, 8]], 0, 5.5) + openX(p, 16, 4.5, 9, 0, 5.5, 1.1) + openY(p, 16, 4.5, 9, 0, 5.5, 1.1)),
  // an exhaust hood / cowl: a short straight flaring out to a wide open mouth
  'duct-hood': fit((p) => { const a = (x, y, z) => p(x, y, z), q = (x, y0, y1, z0, z1) => [a(x, y0, z1), a(x, y1, z1), a(x, y1, z0), a(x, y0, z0)];
    const sm = q(7, 3, 9, 1, 7), lg = q(15, 0, 12, -1, 9), hl = hull([...sm, ...lg]);
    return hg(hl) + box((x, y, z = 0) => p(x, y + 3, z + 1), 7, 6, 6, { halo: false }) + pg(hl, M, K, 1.2) + pg([sm[0], sm[1], lg[1], lg[0]], L, K, 1.2) + pg([sm[1], sm[2], lg[2], lg[1]], M, K, 1.2) + ln(...sm[1], ...lg[1], K, 1.2) + openX(p, 15, 0, 12, -1, 9, 1.6); }),
  // a plenum / grille box: a big box fed by a small round collar on top, its open face the grille
  'duct-plenum': fit((p, s) => { const c = p(6, 6, 8);
    return box(p, 14, 12, 8) + openX(p, 14, 0, 12, 0, 8, 1.6) + [3, 6, 9].map((y) => ln(...p(14, y, 1.6), ...p(14, y, 6.4), S, 0.9)).join('') + cyl(c[0], c[1] - 3.5 * s, 3.2 * s, 1.8 * s, 3.5 * s, { top: ORL, halo: false }) + el(c[0], c[1] - 3.5 * s, 2.1 * s, 1.2 * s, DARK, K, 0.8); }),
  // a round straight joined by a coupling band (a slightly bigger short ring in the middle)
  'duct-coupling': fit((p) => sweepX(p, circY(5.5, 5.5, 5.5), 0, 14) + sweepX(p, circY(5.5, 5.5, 6.6), 5, 8.5, { halo: false, endFill: M }) + pg(ringX(p, 14, 5.5, 5.5, 5.5, 24), ORL, K, 1.1) + pg(ringX(p, 14, 5.5, 5.5, 4.2, 22), DARK, K, 0.8)),
  // a reducing elbow: a radius elbow whose outlet is narrower than its inlet
  'duct-elbow-reducing': fit((p) => { const c = 12, o = [], n = 8, ro = (i) => 11 - 3 * i / n;
    for (let i = 0; i <= n; i++) { const a = (180 + 90 * i / n) * Math.PI / 180; o.push([c + ro(i) * Math.cos(a), c + ro(i) * Math.sin(a), 1]); }
    for (let i = n; i >= 0; i--) { const a = (180 + 90 * i / n) * Math.PI / 180; o.push([c + 3 * Math.cos(a), c + 3 * Math.sin(a), 1]); }
    return prism(p, o, 0, 8) + openY(p, 12, 1, 9, 0, 8) + openX(p, 12, 4, 9, 0, 8); }),
  // an access door: a straight with a raised door panel (and its latch) on its side face
  'duct-door': fit((p) => box(p, 16, 8, 7) + openX(p, 16, 0, 8, 0, 7) + pg([p(3.5, 8, 5.8), p(11.5, 8, 5.8), p(11.5, 8, 1.2), p(3.5, 8, 1.2)], D, K, 0.9) +
    pg([p(4, 8.8, 5.4), p(11, 8.8, 5.4), p(11, 8.8, 1.6), p(4, 8.8, 1.6)], L, K, 1.1) + ln(...p(9.6, 8.8, 2.4), ...p(9.6, 8.8, 4.6), O, 1.8)),
  // a fire damper: a straight with a wide sleeve band round its middle and a fusible-link tab on top
  'duct-fire': fit((p) => box(p, 16, 8, 7) + openX(p, 16, 0, 8, 0, 7) + prism(p, [[7, -0.9], [9, -0.9], [9, 8.9], [7, 8.9]], -0.9, 8.8, { halo: false }) +
    prism(p, [[7.2, 3.4], [8.8, 3.4], [8.8, 4.6], [7.2, 4.6]], 7.6, 1.5, { tint: O, top: ORL, halo: false })),
  // a duct coil: a straight with a deeper casing round its middle, the coil's fins down its face and two pipe stubs on top
  'duct-coil': fit((p) => box(p, 16, 8, 7) + openX(p, 16, 0, 8, 0, 7) + prism(p, [[5.5, -1.2], [10.5, -1.2], [10.5, 9.2], [5.5, 9.2]], -1.2, 9.4, { halo: false }) +
    [6.4, 7.4, 8.4, 9.4].map((x) => ln(...p(x, -1.2, 0), ...p(x, -1.2, 8), DARK, 0.7)).join('') +
    [6.8, 9.2].map((x) => prism(p, [[x - 0.5, 3.5], [x + 0.5, 3.5], [x + 0.5, 4.5], [x - 0.5, 4.5]], 8.2, 2.2, { tint: O, top: ORL, halo: false })).join('')),
  // a splitter: a straight with a thin splitter blade dividing its open end and a handle on top
  'duct-splitter': fit((p) => box(p, 16, 8, 7) + openX(p, 16, 0, 8, 0, 7) + pg([p(16, 3.7, 5.7), p(16, 4.3, 5.7), p(12, 4.3, 5.7), p(12, 3.7, 5.7)], L, K, 0.8) +
    pg([p(16, 3.7, 5.7), p(16, 4.3, 5.7), p(16, 4.3, 1.3), p(16, 3.7, 1.3)], M, K, 0.9) + prism(p, [[4, 3.4], [5.4, 3.4], [5.4, 4.6], [4, 4.6]], 7, 2.8, { tint: O, top: OT, halo: false })),
  // a perforated tray: a flat straight with a grid of holes in its top face
  'duct-tray': fit((p) => box(p, 16, 10, 4) + openX(p, 16, 0, 10, 0, 4, 1) +
    [2, 4.6, 7.2, 9.8, 12.4].map((x) => [1.8, 4, 6.2, 8].map((y) => pg([p(x, y, 4), p(x + 1, y, 4), p(x + 1, y + 1, 4), p(x, y + 1, 4)], DARK, 'none', 0)).join('')).join('')),
  // a wall / tap plate: a flat square plate with a round hole and a short round collar through it
  'duct-plate': fit((p, s) => { const c = p(7, 7, 1.2);
    return box(p, 14, 14, 1.2) + pg(circPts((t) => p(7 + 4.4 * Math.cos(t), 7 + 4.4 * Math.sin(t), 1.2), 22), DARK, K, 0.9) +
      cyl(c[0], c[1] - 3.5 * s, 3.4 * s, 1.95 * s, 3.5 * s, { top: ORL, halo: false }) + el(c[0], c[1] - 3.5 * s, 2.3 * s, 1.3 * s, DARK, K, 0.8); }),
  // a multi-tap: a round straight with a row of small round taps along its top
  'duct-multitap': fit((p, s) => sweepX(p, circY(5, 5, 4.5), 0, 14.5) + sweepX(p, circY(5, 5, 4.5), 14.5, 16, { tint: O, hole: circY(5, 5, 3.3), halo: false }) +
    [3, 7.5, 12].map((x) => { const c = p(x, 5, 9.5); return cyl(c[0], c[1] - 2.4 * s, 1.8 * s, 1.05 * s, 2.4 * s, { top: ORL, halo: false }) + el(c[0], c[1] - 2.4 * s, 1.1 * s, 0.65 * s, DARK, K, 0.7); }).join('')),
});

// ---------------------------------------------------------------- parts library (hardware, bearings, motors)
const hexPlan = (cx, cy, r) => Array.from({ length: 6 }, (_, i) => { const a = (i * 60 + 30) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
const roundPlan = (cx, cy, r, n = 22) => circPts((t) => [cx + r * Math.cos(t), cy + r * Math.sin(t), 1], n);
/** A flat disc on a top face (bores, sockets): plan circle lifted to z. */
const disc = (p, cx, cy, r, z, fill = DARK, w = 0.9) => pg(roundPlan(cx, cy, r, 20).map(([x, y]) => p(x, y, z)), fill, K, w);
/** Thread lines round the visible front of a vertical cylinder from z0 up to z1. */
const threads = (p, cx, cy, r, z0, z1, n) => {
  let out = '';
  for (let k = 0; k < n; k++) {
    const z = z0 + ((z1 - z0) * (k + 0.5)) / n;
    const pts = [];
    for (let i = 0; i <= 8; i++) { const a = (-45 + (180 * i) / 8) * Math.PI / 180; pts.push(p(cx + r * Math.cos(a), cy + r * Math.sin(a), z + ((z1 - z0) / n) * 0.45 * (i / 8))); }
    out += pl(pts, S, 0.9);
  }
  return out;
};
/** Pointed screw tip under a shank of radius r ending at z0 (apex at z0 - len). */
const tip = (p, cx, cy, r, z0, len) => {
  const a = p(cx + r * Math.cos(-Math.PI / 4), cy + r * Math.sin(-Math.PI / 4), z0), b = p(cx + r * Math.cos(Math.PI * 0.75), cy + r * Math.sin(Math.PI * 0.75), z0);
  return pg([a, b, p(cx, cy, z0 - len)], M, K, 1.1);
};
/** A socket head cap screw (its plan centred on 6, 6; 13.6 tall), in any projection. */
const shcsArt = (p) => prism(p, roundPlan(6, 6, 1.9), 0, 10) + threads(p, 6, 6, 1.9, 0.6, 6.4, 5) + prism(p, roundPlan(6, 6, 3.4), 10, 3.6) + pg(hexPlan(6, 6, 1.7).map(([x, y]) => p(x, y, 13.6)), DARK, K, 0.9);
/** The socket head cap screw drawn small at (cx, cy) (its middle), for icons that show it on a page. */
const catalogScrew = (cx, cy, s) => shcsArt((x, y, z = 0) => [cx + (x - y) * 0.866 * s, cy + ((x + y) * 0.5 - z + 6.8 - 6) * s]);
/** A hexagon in plan (flats up and down) centred on (cx, cy), across corners 2r. */
const hexPlanFlat = (cx, cy, r) => [0, 1, 2, 3, 4, 5].map((k) => [cx + r * Math.cos((k * Math.PI) / 3), cy + r * Math.sin((k * Math.PI) / 3)]);
const boltArt = (p, o = {}) => prism(p, roundPlan(6, 6, 1.9), 0, 10) + threads(p, 6, 6, 1.9, 0.6, 6.4, 5) + prism(p, hexPlan(6, 6, 4.4), 10, 3.2, o);
const MOTOR = '#39424c';

Object.assign(ICONS, {
  // fab check: a bent part with the OK badge; fab package: a job folder with a flat pattern going out
  'fab-check': svg(sweepX(iso(12.5, 18.5), bentL(13, 11, 2, 3.2), 0, 12) + chk(24.5, 8, G, 6)),
  'fab-package': svg(pa(folderBack, FOLD, K, 1.2) + page(8.5, 3.5, 13, 15, 4) + pl([[11, 7], [11, 14], [18.5, 14], [18.5, 11], [14.5, 11], [14.5, 7], [11, 7]], B, 1.4) +
    ln(14.5, 11, 18.5, 11, O, 1.2, DASH) + pg([[3, 26], [6.5, 16], [27, 16], [24, 26]], FOLD2, K, 1.2) + ar(17, 21.5, 30, 21.5, O, 2.6, 4.6)),
  'part-insert': fit((p) => boltArt(p, { top: OT, tint: O })),
  // Parts Library: a shelf of part tiles, the bolt's tile lifted out (orange: the part being added)
  'parts-library': svg(rc(3, 3, 12, 12, PAPER, K, 1.2, 2) + rc(17, 3, 12, 12, PAPER, K, 1.2, 2) + rc(3, 17, 12, 12, PAPER, K, 1.2, 2) +
    catalogScrew(9, 9.6, 0.62) + pg(hexPlanFlat(23, 9, 3.1), M, K, 1) + ci(23, 9, 1.3, PAPER, K, 0.9) +
    ci(9, 23, 3.6, M, K, 1) + ci(9, 23, 1.6, PAPER, K, 0.9) + rc(18.5, 18.5, 11, 11, OT, O, 1.3, 2) + catalogScrew(24, 24.8, 0.55)),
  // McMaster-Carr: a catalog part (a socket head cap screw on a page) coming in, like Insert STEP / DXF
  'mcmaster': docIn(catalogScrew(12, 16.8, 1.08), 'in'),
  'bom': svg(rc(4, 3.5, 24, 25, PAPER, K, 1.2, 2) + rc(4, 3.5, 24, 6, B, K, 1.2, 2) + [0, 1, 2].map((i) => ci(9.5, 14.4 + i * 5.6, 2.1, OT, O, 1.3) + ln(14, 14.4 + i * 5.6, 25, 14.4 + i * 5.6, S, 1.4)).join('')),
  'pt-bolt': fit((p) => boltArt(p)),
  'pt-shcs': fit((p) => shcsArt(p)),
  'pt-nut': fit((p) => prism(p, hexPlan(6, 6, 5.2), 0, 4.4) + disc(p, 6, 6, 2.5, 4.4)),
  'pt-washer': fit((p) => prism(p, roundPlan(6, 6, 6.2), 0, 1.4) + disc(p, 6, 6, 2.9, 1.4)),
  'pt-lockwasher': fit((p) => {
    const gap = [[40, 2.9], [40, 6.2], [52, 6.2], [52, 2.9]].map(([a, r]) => p(6 + r * Math.cos((a * Math.PI) / 180), 6 + r * Math.sin((a * Math.PI) / 180), 1.6));
    return prism(p, roundPlan(6, 6, 6.2), 0, 1.6) + disc(p, 6, 6, 2.9, 1.6) + pg(gap, DARK, K, 0.9);
  }),
  'pt-rod': fit((p) => prism(p, roundPlan(6, 6, 1.9), 0, 17) + threads(p, 6, 6, 1.9, 0.5, 16.5, 9)),
  'pt-tek': fit((p) => tip(p, 6, 6, 1.1, 2.6, 2.4) + prism(p, roundPlan(6, 6, 1.5), 2.6, 7.4) + threads(p, 6, 6, 1.5, 3, 9.6, 4) + prism(p, roundPlan(6, 6, 3.8), 10, 0.8) + prism(p, hexPlan(6, 6, 2.7), 10.8, 2.3)),
  'pt-zip': fit((p) => tip(p, 6, 6, 1.5, 3.6, 3.6) + prism(p, roundPlan(6, 6, 1.5), 3.6, 6.4) + threads(p, 6, 6, 1.5, 4, 9.6, 4) + prism(p, roundPlan(6, 6, 3.8), 10, 0.8) + prism(p, hexPlan(6, 6, 2.7), 10.8, 2.3)),
  'pt-rivet': fit((p) => prism(p, roundPlan(6, 6, 1.7), 0, 6.4) + prism(p, roundPlan(6, 6, 3.8), 6.4, 1.2) + prism(p, roundPlan(6, 6, 2.7), 7.6, 0.8) + prism(p, roundPlan(6, 6, 0.75), 8.4, 3.4, { top: OT, tint: O })),
  'pt-bearing': fit((p, s) => {
    let balls = '';
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; balls += el(...p(6 + 3.75 * Math.cos(a), 6 + 3.75 * Math.sin(a), 3.4), 0.75 * s, 0.5 * s, L, K, 0.7); }
    return prism(p, roundPlan(6, 6, 6.4), 0, 3.4) + disc(p, 6, 6, 4.7, 3.4, DARK) + balls + disc(p, 6, 6, 2.9, 3.4, M) + disc(p, 6, 6, 1.8, 3.4, DARK);
  }),
  'pt-mcm': svg(page(6, 2.5, 20, 27, 5) + catalogScrew(16, 16.2, 1.18)),
  'pt-pillow': fit((p) => box(p, 16, 7, 1.8) + prism(p, [[5, 1.2], [11, 1.2], [11, 5.8], [5, 5.8]], 1.8, 3.4) + sweepX(p, circY(3.5, 6.6, 3.6), 5, 11, { hole: circY(3.5, 6.6, 1.5) })),
  'pt-motor': fit((p) => box(p, 12, 12, 10, { tint: MOTOR, top: '#7d8894' }) + prism(p, roundPlan(6, 6, 3.4), 10, 0.7) + prism(p, roundPlan(6, 6, 1.1), 10.7, 4.6)),
  // data center (0.97.0): a 19-inch rack cabinet standing up with its front door, a raised floor panel lying flat with
  // its openings
  'pt-rack': fit((p) => box(p, 8, 12, 22, { tint: MOTOR, top: '#7d8894' }) + prism(p, [[1, 12], [7, 12], [7, 12.7], [1, 12.7]], 1.5, 19)),
  'pt-floor': fit((p) => box(p, 16, 16, 1.6) + [3, 8, 13].flatMap((x) => [3, 8, 13].map((y) => pg([p(x - 1.3, y - 1.3, 1.6), p(x + 1.3, y - 1.3, 1.6), p(x + 1.3, y + 1.3, 1.6), p(x - 1.3, y + 1.3, 1.6)], DARK, K, 0.6))).join('')),
  // strut fittings (0.98.0): a channel nut, a square washer, a splice plate, 90 degree / angled / Z / U fittings
  'pt-channelnut': fit((p) => box(p, 12, 6, 3.4) + disc(p, 6, 3, 1.5, 3.4)),
  'pt-sqwasher': fit((p) => box(p, 10, 10, 1.3) + disc(p, 5, 5, 2.1, 1.3)),
  'pt-splice': fit((p) => box(p, 18, 5, 1.3) + [2.6, 9, 15.4].map((x) => disc(p, x, 2.5, 1.2, 1.3)).join('')),
  'pt-angle90': fit((p) => prism(p, [[0, 0], [1.3, 0], [1.3, 5], [0, 5]], 0, 9) + box(p, 9, 5, 1.3) + disc(p, 5.6, 2.5, 1.2, 1.3)),
  'pt-angular': fit((p) => pg([p(0, 5, 0), p(0, 5, 1.3), p(-4.6, 5, 5.9), p(-5.5, 5, 5)], sideColor(0, 1)) + pg([p(0, 0, 1.3), p(0, 5, 1.3), p(-4.6, 5, 5.9), p(-4.6, 0, 5.9)])
    + box(p, 9, 5, 1.3) + disc(p, 5.6, 2.5, 1.2, 1.3)),
  'pt-zfit': fit((p) => box(p, 6, 5, 1.2) + prism(p, [[6, 0], [7.2, 0], [7.2, 5], [6, 5]], 0, 7) + prism(p, [[6, 0], [13, 0], [13, 5], [6, 5]], 5.8, 1.2) + disc(p, 3, 2.5, 1.1, 1.2) + disc(p, 10.3, 2.5, 1.1, 7)),
  'pt-ufit': fit((p) => prism(p, [[0, 0], [1.2, 0], [1.2, 5], [0, 5]], 0, 7) + box(p, 10, 5, 1.2) + prism(p, [[8.8, 0], [10, 0], [10, 5], [8.8, 5]], 0, 7)),
  // hangers and supports (0.99.0): a beam clamp (its jaws open toward you, the set screw down through the top jaw), a
  // rod coupling (a long hex nut), a concrete insert (a strut channel slot down, its anchor tabs standing up off its back)
  'pt-beamclamp': fit((p) => sweepX(p, [[0, 0], [7, 0], [7, 1.4], [1.4, 1.4], [1.4, 8], [7, 8], [7, 9.4], [0, 9.4]], 0, 5) +
    prism(p, roundPlan(2.5, 5, 0.9), 9.4, 1.6) + prism(p, [[1.3, 3.8], [3.7, 3.8], [3.7, 6.2], [1.3, 6.2]], 11, 1.8)),
  'pt-coupling': fit((p) => prism(p, hexPlan(6, 6, 3.3), 0, 11) + disc(p, 6, 6, 1.6, 11)),
  // 0.99.1: a retainer strap (a long flat strap, its end turned up, the rod hole at the other end) and a swivel nut (a
  // square nut, its top chamfered round the tapped hole)
  'pt-strap': fit((p) => box(p, 18, 3.4, 0.7) + prism(p, [[17.3, 0], [18, 0], [18, 3.4], [17.3, 3.4]], 0.7, 3.2) + disc(p, 2, 1.7, 0.9, 0.7)),
  'pt-swivelnut': fit((p) => box(p, 9, 9, 3.2) + prism(p, [[1.5, 0], [7.5, 0], [9, 1.5], [9, 7.5], [7.5, 9], [1.5, 9], [0, 7.5], [0, 1.5]], 3.2, 1.6) + disc(p, 4.5, 4.5, 2, 4.8)),
  'pt-insert': fit((p) => sweepX(p, [[0, 6], [6, 6], [6, 0], [4.1, 0], [4.1, 1.1], [4.8, 1.1], [4.8, 0.7], [5.3, 0.7], [5.3, 5.3], [0.7, 5.3],
    [0.7, 0.7], [1.2, 0.7], [1.2, 1.1], [1.9, 1.1], [1.9, 0], [0, 0]], 0, 16) +
    [2.5, 7.5, 12.5].map((x) => prism(p, [[x, 1.8], [x + 0.7, 1.8], [x + 0.7, 4.2], [x, 4.2]], 6, 3) + prism(p, [[x, 1.8], [x + 2.4, 1.8], [x + 2.4, 4.2], [x, 4.2]], 8.3, 0.7)).join('')),
});

// ---------------------------------------------------------------- drawings
/** (0.67.0) A revision cloud's scallops round a box: n along its top and bottom, m down its sides, bulging out. */
const cloudD = (x0, y0, x1, y1, n, m) => {
  const pts = [];
  const side = (ax, ay, bx, by, k) => { for (let i = 0; i < k; i++) pts.push([ax + ((bx - ax) * i) / k, ay + ((by - ay) * i) / k]); };
  side(x0, y0, x1, y0, n); side(x1, y0, x1, y1, m); side(x1, y1, x0, y1, n); side(x0, y1, x0, y0, m);
  let d = `M${r1(pts[0][0])},${r1(pts[0][1])}`;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], r = Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.6;
    d += `A${r1(r)},${r1(r)} 0 0 1 ${r1(b[0])},${r1(b[1])}`;
  }
  return `${d}Z`;
};
const sheetB = (inner) => svg(rc(2.5, 5, 27, 22, 'none', '#fff', 2.8, 1, 'stroke-opacity=".5"') + rc(2.5, 5, 27, 22, PAPER, K, 1.2, 1) + inner);
const hatchLines = (x0, y0, x1, y1, step = 3.4, c = B, w = 1) => { let s = ''; const h = y1 - y0;
  for (let k = step; k < (x1 - x0) + h; k += step) { const sx = x0 + k, sy = y0, ex = x0 + k - h, ey = y1; const ax = Math.min(sx, x1), ay = y0 + (sx - ax), bx = Math.max(ex, x0), by = y1 - (bx - ex); s += ln(ax, ay, bx, by, c, w); } return s; };
const magnet = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})">` + pa('M9,5V16A7,7 0 0 0 23,16V5', 'none', K, 8.4, 'stroke-linecap="butt"') + pa('M9,5V16A7,7 0 0 0 23,16V5', 'none', R, 6, 'stroke-linecap="butt"') + rc(6, 4, 6, 6, L, K, 1.2) + rc(20, 4, 6, 6, L, K, 1.2) + '</g>';
const gridPlane = (p, n, c = 16, o = '') => { let s = ''; for (let i = 1; i < n; i++) { const v = (c / n) * i; s += ln(...p(v, 0), ...p(v, c), S, 1) + ln(...p(0, v), ...p(c, v), S, 1); } return s; };

Object.assign(ICONS, {
  'dw-new': sheetB(rc(7, 9.5, 11, 9, 'none', B, 1.5) + ln(7, 14, 18, 14, B, 1) + plus(23.5, 22, G, 5.2)),
  'dw-base-view': sheetB(rc(7.5, 8.5, 17, 15, 'none', B, 1.3, 0, DASH) + box(iso(16, 11), 6.5, 6.5, 6.5, { halo: false, sw: 1.1 })),
  'dw-projected-view': sheetB(rc(5.5, 13, 12, 9.5, L, K, 1.1) + rc(5.5, 8, 12, 3.5, L, K, 1.1) + rc(20, 13, 6.5, 9.5, 'none', B, 1.6) + ln(17.5, 15.5, 20, 15.5, O, 1, DASH) + ln(17.5, 20.5, 20, 20.5, O, 1, DASH)),
  'dw-section-view': sheetB(rc(8, 12.5, 16, 11, PAPER, K, 1.2) + hatchLines(8, 12.5, 24, 23.5, 3.4, B, 1) + ln(4.5, 10, 27.5, 10, O, 1.5, DASHDOT) + ar(6.5, 9.5, 6.5, 13.5, O, 1.8, 3.2) + ar(25.5, 9.5, 25.5, 13.5, O, 1.8, 3.2)),
  'dw-detail-view': sheetB(ln(5, 14, 12, 9, K, 1.2) + ci(9, 11, 3.6, 'none', B, 1.4, DASH) + ln(11.8, 13.6, 16, 17, S, 1) + ci(21.5, 19, 7, PAPER, K, 1.4) + pl([[16.5, 22], [20, 17], [25.5, 17.5]], B, 1.6)),
  'dw-dimension': sheetB(rc(7.5, 8.5, 17, 6, 'none', K, 1.3) + ln(7.5, 15, 7.5, 23, S, 1) + ln(24.5, 15, 24.5, 23, S, 1) + ar(16, 20.5, 7.5, 20.5, B, 1.5, 3.4) + ar(16, 20.5, 24.5, 20.5, B, 1.5, 3.4) + rc(12.5, 18, 7, 5, PAPER, 'none', 0)  + ln(13.5, 20.5, 18.5, 20.5, B, 1.4)),
  // (0.77.0) dimension strings: Continue (one line, end to end), Baseline (each from the first, a step out), Quick Dimension
  // (a string across a grid line and duct center lines)
  'dw-dim-continue': sheetB(ln(6, 11, 6, 23, S, 1) + ln(16, 11, 16, 23, S, 1) + ln(26, 11, 26, 23, S, 1) + ar(11, 19, 6, 19, B, 1.4, 3) + ar(11, 19, 16, 19, B, 1.4, 3) + ar(21, 19, 16, 19, B, 1.4, 3) + ar(21, 19, 26, 19, B, 1.4, 3)),
  'dw-dim-baseline': sheetB(ln(6, 9, 6, 24, S, 1) + ln(14, 18, 14, 24, S, 1) + ln(26, 9, 26, 24, S, 1) + ar(10, 21, 6, 21, B, 1.4, 3) + ar(10, 21, 14, 21, B, 1.4, 3) + ar(16, 12.5, 6, 12.5, O, 1.4, 3) + ar(16, 12.5, 26, 12.5, O, 1.4, 3)),
  // (0.80.0, update D4) DIMARC (an arc, its dimension arc with arrows and the arc mark), DIMJOGLINE (a dimension
  // line with a jog), DIMSPACE (three dimension lines evenly apart) and DIMBREAK (an extension line broken where a line
  // crosses it)
  // (0.81.0, update E1) Match Properties for the duct (a duct's look carried onto another) and Select All Instances (three
  // like pieces lit, one more not)
  'dw-match-duct': sheetB(rc(4.5, 9, 10, 6, BT, B, 1.3) + rc(17.5, 18, 10, 6, OT, O, 1.3) + ar(10, 16, 21, 17, B, 1.3, 3) + ln(4.5, 12, 14.5, 12, B, 0.8) + ln(17.5, 21, 27.5, 21, O, 0.8)),
  'dw-select-all': sheetB(rc(4.5, 8, 9, 5, BT, B, 1.4) + rc(18.5, 8, 9, 5, BT, B, 1.4) + rc(4.5, 19, 9, 5, BT, B, 1.4) + rc(18.5, 19, 9, 5, PAPER, K, 1.1) + ln(9, 13, 9, 19, S, 0.9) + ln(13.5, 10.5, 18.5, 10.5, S, 0.9)),
  'dw-dim-arc': sheetB(pa('M8,23A11,11 0 0 1 22,12', 'none', K, 1.6) + pa('M6.5,17.5A15,15 0 0 1 17,8.2', 'none', B, 1.3) + pl([[5.4, 15.6], [6.5, 17.5], [8.2, 15.9]], B, 1.3) + pl([[14.9, 7.7], [17, 8.2], [15.4, 9.8]], B, 1.3) + pa('M20.5,20.5A3.2,3.2 0 0 1 26.5,20.5', 'none', O, 1.5) + ln(20.5, 24, 26.5, 24, O, 1.3)),
  'dw-dim-jog': sheetB(ln(6, 10, 6, 24, S, 1) + ln(26, 10, 26, 24, S, 1) + ar(13.5, 19, 6, 19, B, 1.4, 3) + ar(18.5, 19, 26, 19, B, 1.4, 3) + pl([[13.5, 19], [15.6, 15.4], [16.4, 22.6], [18.5, 19]], O, 1.6)),
  'dw-dim-space': sheetB(ln(6, 8, 6, 25, S, 1) + ln(26, 8, 26, 25, S, 1) + [11, 16.5, 22].map((y) => ar(16, y, 6, y, B, 1.3, 2.8) + ar(16, y, 26, y, B, 1.3, 2.8)).join('') + ln(28.5, 11, 28.5, 22, O, 1.3) + ln(27.2, 16.5, 29.8, 16.5, O, 1.3)),
  'dw-dim-break': sheetB(ln(9, 8, 9, 13, S, 1.2) + ln(9, 17, 9, 25, S, 1.2) + ln(23, 8, 23, 25, S, 1.2) + ar(16, 21.5, 9, 21.5, B, 1.4, 3) + ar(16, 21.5, 23, 21.5, B, 1.4, 3) + ln(4.5, 15, 14, 15, K, 1.6) + ln(6.5, 13, 11.5, 13, O, 0.9) + ln(6.5, 17, 11.5, 17, O, 0.9)),
  'dw-qdim': sheetB(ln(7, 7.5, 7, 24.5, S, 1, 'stroke-dasharray="3 2"') + rc(16, 7.5, 6, 17, PAPER, K, 1.2) + ln(19, 7.5, 19, 24.5, S, 0.9, 'stroke-dasharray="4 1.5 1 1.5"') + ar(13, 21, 7, 21, B, 1.4, 3) + ar(13, 21, 19, 21, B, 1.4, 3) + ar(23.5, 21, 19, 21, B, 1.4, 3) + ln(23.5, 21, 27, 21, B, 1.4)),
  // (0.78.0) Spot Elevation (a leader to a duct, a shoulder, its two heights), Tag (a duct and its label) and Tag
  // All Not Tagged (two ducts, each its label)
  // (0.79.0) a label's leader: on, off, its end free (a hollow end square)
  'dw-leader-on': sheetB(rc(16, 8, 11, 6.5, PAPER, B, 1.4, 2) + ln(17, 13.5, 8, 22, B, 1.5) + ci(8, 22, 1.4, B, 'none', 0) + ln(18.5, 11.2, 25, 11.2, B, 1.2)),
  'dw-leader-off': sheetB(rc(16, 8, 11, 6.5, PAPER, B, 1.4, 2) + ln(17, 13.5, 8, 22, S, 1.2, 'stroke-dasharray="2 2"') + ln(18.5, 11.2, 25, 11.2, B, 1.2) + ln(6, 15, 15, 24, R, 1.6)),
  'dw-leader-free': sheetB(rc(16, 8, 11, 6.5, PAPER, B, 1.4, 2) + ln(17, 13.5, 9, 21.5, B, 1.5) + rc(6, 19.5, 5, 5, PAPER, O, 1.4) + ln(18.5, 11.2, 25, 11.2, B, 1.2)),
  // (0.79.0) Align (three word boxes against a line: left, center, right, top, middle, bottom), Distribute (three spaced
  // evenly, the gaps marked) and Align Along a Line (three on a slant line)
  'dw-align-left': sheetB(ln(7, 7.5, 7, 24.5, O, 1.5) + rc(7, 9, 15, 3.6, PAPER, B, 1.3, 1) + rc(7, 14.2, 10, 3.6, PAPER, B, 1.3, 1) + rc(7, 19.4, 18, 3.6, PAPER, B, 1.3, 1)),
  'dw-align-center': sheetB(ln(16, 7.5, 16, 24.5, O, 1.5) + rc(8.5, 9, 15, 3.6, PAPER, B, 1.3, 1) + rc(11, 14.2, 10, 3.6, PAPER, B, 1.3, 1) + rc(7, 19.4, 18, 3.6, PAPER, B, 1.3, 1)),
  'dw-align-right': sheetB(ln(25, 7.5, 25, 24.5, O, 1.5) + rc(10, 9, 15, 3.6, PAPER, B, 1.3, 1) + rc(15, 14.2, 10, 3.6, PAPER, B, 1.3, 1) + rc(7, 19.4, 18, 3.6, PAPER, B, 1.3, 1)),
  'dw-align-top': sheetB(ln(5, 8.5, 27, 8.5, O, 1.5) + rc(6.5, 8.5, 5, 12, PAPER, B, 1.3, 1) + rc(13.5, 8.5, 5, 7, PAPER, B, 1.3, 1) + rc(20.5, 8.5, 5, 15, PAPER, B, 1.3, 1)),
  'dw-align-middle': sheetB(ln(5, 16, 27, 16, O, 1.5) + rc(6.5, 10, 5, 12, PAPER, B, 1.3, 1) + rc(13.5, 12.5, 5, 7, PAPER, B, 1.3, 1) + rc(20.5, 8.5, 5, 15, PAPER, B, 1.3, 1)),
  'dw-align-bottom': sheetB(ln(5, 23.5, 27, 23.5, O, 1.5) + rc(6.5, 11.5, 5, 12, PAPER, B, 1.3, 1) + rc(13.5, 16.5, 5, 7, PAPER, B, 1.3, 1) + rc(20.5, 8.5, 5, 15, PAPER, B, 1.3, 1)),
  'dw-dist-h': sheetB(rc(5, 11, 4.5, 10, PAPER, B, 1.3, 1) + rc(13.75, 11, 4.5, 10, PAPER, B, 1.3, 1) + rc(22.5, 11, 4.5, 10, PAPER, B, 1.3, 1) + ln(9.5, 23.5, 13.75, 23.5, O, 1.3) + ln(18.25, 23.5, 22.5, 23.5, O, 1.3)),
  'dw-dist-v': sheetB(rc(9, 7.5, 14, 3.6, PAPER, B, 1.3, 1) + rc(9, 14.2, 14, 3.6, PAPER, B, 1.3, 1) + rc(9, 20.9, 14, 3.6, PAPER, B, 1.3, 1) + ln(25.5, 11.1, 25.5, 14.2, O, 1.3) + ln(25.5, 17.8, 25.5, 20.9, O, 1.3)),
  'dw-align-along': sheetB(ln(5, 24, 27, 8, O, 1.5) + rc(6.5, 18.5, 7, 3.6, PAPER, B, 1.3, 1) + rc(13, 13.8, 7, 3.6, PAPER, B, 1.3, 1) + rc(19.5, 9, 7, 3.6, PAPER, B, 1.3, 1)),
  'dw-spot': sheetB(rc(4, 17.5, 15, 6, PAPER, K, 1.2) + ln(4, 20.5, 19, 20.5, S, 0.9, 'stroke-dasharray="3 1.5 1 1.5"') + ar(17, 12, 11, 20.5, B, 1.5, 3.4) + ln(17, 12, 27.5, 12, B, 1.5) + ln(18.5, 9.4, 26.5, 9.4, S, 1.4) + ln(18.5, 14.8, 25, 14.8, S, 1.4)),
  'dw-tag': sheetB(rc(4, 16, 13, 6.5, PAPER, K, 1.2) + ln(19.5, 13, 14, 17.5, B, 1.2) + ci(14, 17.5, 1.1, B, 'none', 0) + rc(17.5, 7.5, 10, 6, PAPER, B, 1.5, 2) + ln(19.8, 10.5, 25.2, 10.5, B, 1.4)),
  'dw-tag-all': sheetB(rc(4, 9, 12, 5, PAPER, K, 1.1) + rc(4, 18.5, 12, 5, PAPER, K, 1.1) + rc(18.5, 8.5, 8.5, 5.5, PAPER, B, 1.4, 1.8) + ln(20.3, 11.2, 25.2, 11.2, B, 1.3) + rc(18.5, 18, 8.5, 5.5, PAPER, B, 1.4, 1.8) + ln(20.3, 20.7, 25.2, 20.7, B, 1.3) + ln(16, 11.5, 18.5, 11.2, B, 1) + ln(16, 21, 18.5, 20.7, B, 1)),
  'dw-ordinate': sheetB(ln(8, 8, 8, 24, K, 1.6) + ci(8, 24, 1.8, O, 'none', 0) + [[11, 11], [15.5, 18], [20, 8], [23.5, 14]].map(([y, l]) => ln(8, y, 8 + l, y, S, 1.1) + ln(8 + l, y - 1.4, 8 + l, y + 1.4, B, 1.5)).join('')),
  'dw-text': sheetB(pl([[10, 23], [16, 9], [22, 23]], B, 2.2) + ln(12.4, 18.3, 19.6, 18.3, B, 2.2)),
  'dw-leader': sheetB(ar(14, 15, 7.5, 22.5, B, 1.6, 3.8) + ln(14, 15, 20, 15, B, 1.6) + ln(21, 12.8, 27, 12.8, S, 1.4) + ln(21, 17.2, 26, 17.2, S, 1.4)),
  'dw-balloon': sheetB(ln(16.8, 15.5, 8.5, 23, B, 1.5) + ci(7.5, 23.5, 1.4, B, 'none', 0) + ci(20.5, 12.5, 5.6, PAPER, B, 1.7) + pl([[19, 10.8], [20.8, 9.5], [20.8, 15.5]], B, 1.6)),
  'dw-table': sheetB(rc(6, 8, 20, 16, PAPER, K, 1.2) + rc(6, 8, 20, 4.5, B, K, 1.2) + ln(13, 12.5, 13, 24, S, 1.1) + ln(19.5, 12.5, 19.5, 24, S, 1.1) + ln(6, 16.5, 26, 16.5, S, 1.1) + ln(6, 20.5, 26, 20.5, S, 1.1)),
  'dw-title-block': sheetB(rc(5, 8, 22, 16, 'none', S, 1) + rc(15.5, 17.5, 11.5, 6.5, PAPER, K, 1.2) + ln(15.5, 20.7, 27, 20.7, S, 1) + ln(21, 17.5, 21, 20.7, S, 1) + rc(15.5, 17.5, 5.5, 3.2, B, 'none', 0)),
  // your own templates (0.35.0): a title block of cells of your own; a template saved; a new drawing from a template
  'dw-title-layout': sheetB(rc(5, 8, 22, 16, 'none', S, 1) + rc(10, 15, 17, 9, PAPER, K, 1.2) + ln(10, 19.5, 27, 19.5, S, 1) + ln(16, 15, 16, 24, S, 1) + ln(21.5, 19.5, 21.5, 24, S, 1) + rc(16.6, 19.9, 4.5, 3.7, B, 'none', 0) + rc(16, 19.5, 5.5, 4.5, 'none', O, 1.3)),
  'tpl-save': svg(rc(9, 3, 17, 21, PAPER, K, 1.2, 1) + rc(6, 6, 17, 21, PAPER, K, 1.2, 1) + rc(8.5, 9, 12, 3.5, B, 'none', 0) + ln(8.5, 16, 20.5, 16, S, 1.1) + ln(8.5, 19.5, 17, 19.5, S, 1.1) + rc(14, 21, 12, 8, PAPER, K, 1.1, 1) + ar(20, 15.5, 20, 27, G, 1.8, 3.6)),
  'tpl-new': svg(rc(9, 3, 17, 21, PAPER, K, 1.2, 1) + rc(6, 6, 17, 21, PAPER, K, 1.2, 1) + rc(8.5, 9, 12, 3.5, B, 'none', 0) + ln(8.5, 16, 20.5, 16, S, 1.1) + rc(13.5, 20, 7, 4.5, 'none', K, 1) + plus(24, 23.5, G, 5.2)),
  'dw-centerline': sheetB(ci(10.5, 16, 3.6, 'none', K, 1.4) + ci(22, 16, 3.6, 'none', K, 1.4) + ln(4.5, 16, 28, 16, B, 1.5, DASHDOT) + ln(10.5, 10.5, 10.5, 21.5, B, 1.5, DASHDOT) + ln(22, 10.5, 22, 21.5, B, 1.5, DASHDOT)),
  'dw-centermark': sheetB(ci(16, 16, 5.8, 'none', K, 1.4) + ln(16, 7.5, 16, 24.5, B, 1.5, DASHDOT) + ln(7.5, 16, 24.5, 16, B, 1.5, DASHDOT) + ln(14, 16, 18, 16, B, 1.7) + ln(16, 14, 16, 18, B, 1.7)),
  'dw-sheet': svg(rc(9, 3, 20, 15, PAPER, K, 1.2, 1) + rc(6, 7, 20, 15, PAPER, K, 1.2, 1) + rc(3, 11, 20, 15, PAPER, K, 1.2, 1) + rc(3, 11, 20, 15, 'none', '#fff', 2.8, 1, 'stroke-opacity=".0"') + rc(6, 14, 14, 9, 'none', B, 1.4) + ln(6, 18.5, 20, 18.5, B, 1)),
  // (0.64.0) a shop drawing: a tall sheet, its title strip along the bottom, the duct double-line over grey walls
  'dw-shop': svg(rc(6, 2.5, 18, 26, 'none', '#fff', 2.8, 1, 'stroke-opacity=".5"') + rc(6, 2.5, 18, 26, PAPER, K, 1.2, 1) + rc(8, 22.5, 14, 4, 'none', K, 1) + ln(12.5, 22.5, 12.5, 26.5, S, 0.9) + ln(17, 22.5, 17, 26.5, S, 0.9) +
    ln(8.5, 6, 8.5, 20.5, S, 1) + ln(8.5, 6, 21.5, 6, S, 1) + pl([[11, 20], [11, 9.5], [21, 9.5]], B, 1.4) + pl([[14.5, 20], [14.5, 13], [21, 13]], B, 1.4) + ln(11, 16, 14.5, 16, B, 0.9) + plus(24.5, 23.5, G, 5.2)),
  // a duct plan view: the takeoff in plan inside a view's frame - double-line duct, a tap, a diffuser's X
  'dw-plan-view': sheetB(rc(5.5, 8, 21, 16.5, 'none', B, 1.2, 0, DASH) + pl([[8, 13], [24, 13]], K, 1.3) + pl([[8, 17], [17, 17], [17, 22]], K, 1.3) + ln(20.5, 17, 24, 17, K, 1.3) +
    ln(20.5, 17, 20.5, 22, K, 1.3) + ln(12, 13, 12, 17, K, 0.9) + rc(18.2, 20.2, 2.8, 2.8, 'none', B, 1) + ln(18.2, 20.2, 21, 23, B, 0.9) + ln(21, 20.2, 18.2, 23, B, 0.9)),
  // crop a duct plan to the part of the job a sheet shows: corner brackets round a plan
  'dw-crop': sheetB(pl([[8, 11.5], [24, 11.5]], S, 1.2) + pl([[8, 15.5], [18, 15.5], [18, 21.5]], S, 1.2) + pl([[6, 12], [6, 8.5], [10, 8.5]], O, 2) + pl([[22, 8.5], [26, 8.5], [26, 12]], O, 2) +
    pl([[6, 20], [6, 23.5], [10, 23.5]], O, 2) + pl([[22, 23.5], [26, 23.5], [26, 20]], O, 2)),
  // (0.65.0) the duct labels: a duct with its pieces' circled numbers counting on; a duct with a number and its words
  'dw-renumber': sheetB(pl([[5, 19], [27, 19]], K, 1.3) + pl([[5, 24], [27, 24]], K, 1.3) + ln(16, 19, 16, 24, S, 0.9) +
    ci(10, 11.5, 3.7, PAPER, B, 1.4) + ln(10, 9.6, 10, 13.4, B, 1.4) + ci(22, 11.5, 3.7, PAPER, B, 1.4) + pl([[20.6, 10.2], [22.4, 9.5], [23.2, 10.6], [20.6, 13.4], [23.4, 13.4]], B, 1.2) +
    pl([[14.2, 11.5], [17.8, 11.5]], O, 1.5) + pl([[16.6, 10.2], [17.9, 11.5], [16.6, 12.8]], O, 1.5)),
  'dw-label-style': sheetB(pl([[5, 21], [27, 21]], K, 1.3) + pl([[5, 26], [27, 26]], K, 1.3) +
    ci(10, 12, 3.9, PAPER, B, 1.4) + ln(10, 10, 10, 14, B, 1.4) + ln(16.5, 8.8, 26, 8.8, K, 1.5) + ln(16.5, 12, 24, 12, K, 1.5) + ln(16.5, 15.2, 25, 15.2, K, 1.5)),
  // (0.66.0) a shop drawing's tables: the construction table (a header over three columns, a note under it); the label
  // legend (a ring and a word, a meaning beside each); the piece list (numbers down its first column)
  'dw-ctable': sheetB(rc(5, 8, 22, 12.5, PAPER, K, 1.2) + rc(5, 8, 22, 3.4, B, K, 1.1) + ln(15, 11.4, 27, 11.4, S, 0.9) + ln(15, 11.4, 15, 20.5, S, 1) + ln(19, 13.2, 19, 20.5, S, 0.9) + ln(23, 13.2, 23, 20.5, S, 0.9) +
    ln(15, 13.2, 27, 13.2, S, 0.9) + ln(5, 16.8, 27, 16.8, S, 0.9) + ln(5, 23.5, 20, 23.5, K, 1.2)),
  'dw-legend': sheetB(rc(5, 8, 22, 16, PAPER, K, 1.2) + ln(13, 8, 13, 24, S, 1) + ci(9, 12, 2.4, PAPER, B, 1.3) + ln(15.5, 12, 24.5, 12, K, 1.3) +
    ln(6.8, 17, 11.2, 17, B, 1.5) + ln(15.5, 17, 23, 17, K, 1.3) + ln(6.8, 21, 11.2, 21, B, 1.5) + ln(15.5, 21, 24, 21, K, 1.3)),
  'dw-piece-list': sheetB(rc(6, 7, 20, 18, PAPER, K, 1.2) + rc(6, 7, 20, 3.6, B, K, 1.1) + ln(11.5, 10.6, 11.5, 25, S, 1) + ln(6, 14.8, 26, 14.8, S, 0.9) + ln(6, 18.8, 26, 18.8, S, 0.9) + ln(6, 22, 26, 22, S, 0.9) +
    ci(8.75, 12.7, 1.5, 'none', B, 1.1) + ci(8.75, 16.8, 1.5, 'none', B, 1.1) + ci(8.75, 20.4, 1.4, 'none', B, 1.1) + ln(13.5, 12.7, 23, 12.7, K, 1.2) + ln(13.5, 16.8, 21, 16.8, K, 1.2) + ln(13.5, 20.4, 22, 20.4, K, 1.2)),
  // (0.67.0) issuing the set and its revisions: sheets with a revision's delta; a cloud on a sheet with its delta; a
  // duct with a cloud round a change
  'dw-issue': svg(rc(9, 3.5, 17, 21, PAPER, K, 1.2, 1) + rc(5, 7, 17, 21, PAPER, K, 1.2, 1) + ln(8, 11.5, 19, 11.5, S, 1) + ln(8, 15, 16.5, 15, S, 1) + ln(8, 18.5, 14, 18.5, S, 1) +
    ln(14.5, 24.5, 27.6, 24.5, O, 2) + pl([[23.6, 20.4], [27.8, 24.5], [23.6, 28.6]], O, 2)),
  'dw-revcloud': sheetB(pa(cloudD(7, 11.5, 23.5, 22, 5, 3), 'none', O, 1.5) + pg([[25.2, 6.6], [28.6, 12.6], [21.8, 12.6]], PAPER, B, 1.3)),
  'dw-cloud-changes': sheetB(pl([[5, 13.5], [27, 13.5]], K, 1.3) + pl([[5, 19.5], [27, 19.5]], K, 1.3) + ln(16, 13.5, 16, 19.5, S, 0.9) + pa(cloudD(11, 10, 21, 23, 3, 4), 'none', O, 1.4) +
    pg([[24.4, 6.4], [27.8, 12.4], [21, 12.4]], PAPER, B, 1.3)),

  // ------------------------------------------------------------ navigation / view
  'home': svg(pg([[6.5, 15], [16, 7], [25.5, 15], [25.5, 27], [6.5, 27]], L, K, 1.2) + rc(13.5, 18, 5, 9, B, K, 1.1) + pg([[3, 16], [16, 4.5], [29, 16], [26.2, 16], [16, 8], [5.8, 16]], O, K, 1.1) + rc(21, 6.5, 3, 6, M, K, 1.1)),
  'orbit': svg(sph(16, 16, 7) + arcAr(16, 16, 12.2, 152, 38, B, 2.2, 4.4) + arcAr(16, 16, 12.2, -28, -142, B, 2.2, 4.4)),
  'orbit-free': svg(sph(16, 16, 7.5) + grp(el(16, 16, 13.5, 5.2, 'none', B, 1.9) + head(26.5, 12.3, 29.4, 16.4, B, 2.6), 'rotate(-28 16 16)') + grp(el(16, 16, 13.5, 5.2, 'none', B, 1.9, 'opacity=".55"'), 'rotate(32 16 16)')),
  'pan': (() => { const fing = (x, h, a = 0) => rc(x, 17 - h, 3.6, h, L, K, 1.2, 1.8);
    return svg(`<g>` + hp('M8,17V15.5L5.5,14Q4.5,12.8 6,12L8.4,13.2V26Q8.4,28 11,28H21Q23.6,28 23.6,26V17') + fing(8.4, 10) + fing(12.2, 12) + fing(16, 11.5) + fing(19.8, 9.5) + pa('M8.4,17V25.5Q8.4,28 11,28H21Q23.6,28 23.6,25.5V17Z', L, K, 1.2) + pa('M8.4,19Q5,16 5.8,12.8L8.4,15', L, K, 1.2) + '</g>'); })(),
  'zoom': svg(ln(20, 20, 27, 27, K, 5.2) + ln(20, 20, 27, 27, M, 2.6) + ci(13.5, 13.5, 9, 'none', '#fff', 3.4, 'stroke-opacity=".5"') + ci(13.5, 13.5, 9, BT, K, 1.6) + pa('M8.2,12.5A6,6 0 0 1 13,8', 'none', W, 1.8)),
  'zoom-window': svg(rc(3, 3, 14, 12, B, B, 1.5, 0, 'fill-opacity=".16" stroke-dasharray="3 2"') + ln(20.5, 20.5, 27.5, 27.5, K, 5) + ln(20.5, 20.5, 27.5, 27.5, M, 2.5) + ci(15.5, 15.5, 7.5, W, K, 1.6, 'fill-opacity=".5"') + pa('M11,15A4.4,4.4 0 0 1 15,11', 'none', B, 1.6)),
  'fit': svg([[[3.5, 10.5], [3.5, 3.5], [10.5, 3.5]], [[21.5, 3.5], [28.5, 3.5], [28.5, 10.5]], [[28.5, 21.5], [28.5, 28.5], [21.5, 28.5]], [[10.5, 28.5], [3.5, 28.5], [3.5, 21.5]]].map((a) => pl(a, B, 2.4)).join('') + box(iso(16, 12.5), 8, 8, 8, { halo: false })),
  'display-settings': svg(rc(3, 5, 26, 17, L, K, 1.2, 2) + rc(5.5, 7.5, 21, 12, '#4a5f78', 'none', 0) + box(iso(14, 11), 5.5, 5.5, 5.5, { halo: false, sw: 1 }) + ln(11, 26.5, 21, 26.5, K, 1.8) + ln(16, 22, 16, 26.5, K, 1.8) + gear(24, 20.5, 5.6)),
  'visual-style': svg(sph(16, 16, 11.5) + pa('M5,12Q16,16.5 27,12M5,20.5Q16,16 27,20.5', 'none', K, 0.9, 'opacity=".7"') + pa('M16,4.6A6,11.4 0 0 1 16,27.4M16,4.6A11.4,11.4 0 0 1 16,27.4', 'none', K, 0.9, 'opacity=".7"')),
  // Display Settings (0.17): Environment, the sky dome over the ground with its light and the design under it; Effects,
  // a ball with its soft ground shadow and a sparkle; Graphics Preset, a dial from fast (green) to fine (blue)
  'environment': svg(hp('M3,24A13,16 0 0 1 29,24') + pa('M3,24A13,16 0 0 1 29,24', BT, K, 1.2) + el(16, 24, 13, 4.6, PAPER, K, 1.2) +
    ci(9.4, 13.4, 2.8, Y, K, 1.1) + box(iso(16, 19.6), 5, 5, 5, { halo: false, sw: 1 })),
  'effects': svg(el(14.5, 25.2, 10.5, 3.4, D, 'none', 0, 'opacity=".55"') + el(14.5, 25.2, 6.4, 2, S, 'none', 0, 'opacity=".75"') + sph(14.5, 15.5, 8.6) +
    pa('M25,2.6L26.3,5.7L29.4,7L26.3,8.3L25,11.4L23.7,8.3L20.6,7L23.7,5.7Z', Y, K, 1)),
  'graphics-preset': svg(hp('M3.5,23A12.5,12.5 0 0 1 28.5,23Z') + pa('M3.5,23A12.5,12.5 0 0 1 28.5,23Z', L, K, 1.2) + pa(arcD(16, 23, 9.6, 176, 118), 'none', G, 2.6) +
    pa(arcD(16, 23, 9.6, 62, 4), 'none', B, 2.6) + ln(16, 23, 22.2, 14.4, K, 2) + ci(16, 23, 2.3, O, K, 1.1) + rc(5, 25.4, 22, 2.8, M, K, 1, 1.2)),
  'grid': fit((p) => pg([p(0, 0), p(16, 0), p(16, 16), p(0, 16)], PAPER, K, 1.2) + gridPlane(p, 4) + ln(...p(0, 8), ...p(16, 8), B, 1.8) + ln(...p(8, 0), ...p(8, 16), B, 1.8), { size: 27 }),
  'grid-snap': svg((() => { const p = iso(16, 5); return pg([p(0, 0), p(16, 0), p(16, 16), p(0, 16)], PAPER, K, 1.2) + gridPlane(p, 4); })() + magnet(14, 11, 0.55) + dt(16, 18.8)),
  'viewports': svg(rc(3, 3, 12.5, 12.5, PAPER, K, 1.2, 1) + rc(16.5, 3, 12.5, 12.5, PAPER, K, 1.2, 1) + rc(3, 16.5, 12.5, 12.5, PAPER, K, 1.2, 1) + rc(16.5, 16.5, 12.5, 12.5, B, B, 1.8, 1, 'fill-opacity=".18"') + box(iso(9.2, 5.3), 5, 5, 5, { halo: false, sw: 1 }) + ln(5, 25, 13, 25, S, 1.2) + ln(19, 8, 26.5, 8, S, 1.2)),
  'camera': svg(pg([[10, 9], [12.5, 5.5], [19.5, 5.5], [22, 9]], M, K, 1.2) + rc(3, 9, 26, 17, L, K, 1.2, 3) + ci(16, 17.5, 6.2, M, K, 1.3) + ci(16, 17.5, 3.4, B, K, 1.1) + ci(24.5, 12.5, 1.4, O, 'none', 0)),
  'perspective': svg(pg([[3, 13], [21, 13], [27, 6], [12, 6]], L, K, 1.2) + pg([[21, 13], [21, 28], [27, 21], [27, 6]], D, K, 1.2) + pg([[3, 13], [21, 13], [21, 28], [3, 28]], M, K, 1.2) + ln(3, 28, 12, 21, S, 0.8, DASH)),
  'orthographic': fit((p) => box(p, 11, 11, 11)),
  'section-plane': fit((p) => box(p, 12, 12, 12) + pg([p(-2.5, -2.5, 6), p(14.5, -2.5, 6), p(14.5, 14.5, 6), p(-2.5, 14.5, 6)], B, B, 1.5, 'fill-opacity=".24"'), { size: 27 }),
});

// ---------------------------------------------------------------- UI glyphs (currentColor)
const dotC = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
const wash = (d, o = 0.2) => `<path d="${d}" fill="currentColor" fill-opacity="${o}"/>`; // stroked + faintly filled
const cubeG = (cx, cy, s, o = 0.2) => wash(`M${cx},${r1(cy - 12 * s)}L${r1(cx + 11 * s)},${r1(cy - 6 * s)}V${r1(cy + 6 * s)}L${cx},${r1(cy + 12 * s)}L${r1(cx - 11 * s)},${r1(cy + 6 * s)}V${r1(cy - 6 * s)}Z`, o) +
  gp(`M${r1(cx - 11 * s)},${r1(cy - 6 * s)}L${cx},${cy}L${r1(cx + 11 * s)},${r1(cy - 6 * s)}M${cx},${cy}V${r1(cy + 12 * s)}`);
const gearPath = (cx, cy, r) => { const pts = [];
  for (let i = 0; i < 8; i++) for (const [da, rr] of [[-13, 0.74], [-8, 1], [8, 1], [13, 0.74]]) { const a = (i * 45 + da) * Math.PI / 180; pts.push([cx + r * rr * Math.cos(a), cy - r * rr * Math.sin(a)]); }
  return `<polygon points="${xys(pts)}"/>`; };
const EYE = 'M3,16C6.5,9.5 11,7 16,7S25.5,9.5 29,16C25.5,22.5 21,25 16,25S6.5,22.5 3,16Z';
const BULB = 'M16,4A9,9 0 0 0 11,20.5C12,21.3 12.5,22.3 12.5,23.5V25H19.5V23.5C19.5,22.3 20,21.3 21,20.5A9,9 0 0 0 16,4Z';
const FOLDER = 'M3.5,8.5a2,2 0 0 1 2-2H12l3,3.5h11.5a2,2 0 0 1 2,2V24.5a2,2 0 0 1-2,2h-21a2,2 0 0 1-2-2Z';
const PIN = 'M19.5,4L28,12.5L24.5,13L19.5,18.5L19,22.5L9.5,13L13.5,12.5L19,7.5Z';
const STAR = 'M16.0,4.8L19.1,12.6L27.4,13.1L20.9,18.4L23.1,26.5L16.0,22.0L8.9,26.5L11.1,18.4L4.6,13.1L12.9,12.6Z';

Object.assign(ICONS, {
  'eye': gl(gp(EYE) + '<circle cx="16" cy="16" r="4.6"/>' + dotC(16, 16, 1.9)),
  'eye-off': gl(`<path d="${EYE}" opacity=".5"/>` + '<circle cx="16" cy="16" r="4.6" opacity=".5"/>' + gp('M5,27L27,5', 2.4)),
  'lightbulb': gl(wash(BULB, 0.3) + gp('M12.5,28.5h7M14,31h4') + gp('M13.2,17.5L16,14.5L18.8,17.5M16,14.5V23', 1.6)),
  'lightbulb-off': gl(gp(BULB) + gp('M12.5,28.5h7M14,31h4') + gp('M13.2,17.5L16,14.5L18.8,17.5M16,14.5V23', 1.6) + `<g opacity=".45">${gp('M6,26L26,6', 2)}</g>`),
  'folder': gl(wash(FOLDER, 0.2)),
  'folder-open': gl(gp('M3.5,25.5V8.5a2,2 0 0 1 2-2H12l3,3.5h9.5a2,2 0 0 1 2,2V13') + wash('M3.5,25.5L7,14.5a2,2 0 0 1 1.9-1.4H29a1.5,1.5 0 0 1 1.4,2L26.8,24.4a2,2 0 0 1-1.9,1.4Z', 0.2)),
  'body': gl(cubeG(16, 16, 1.0, 0.22)),
  'bodies': gl(cubeG(20.5, 12, 0.62, 0.12) + cubeG(12.5, 19.5, 0.74, 0.28)),
  'component': gl(gp('M5,10V5H10M22,5H27V10M27,22V27H22M10,27H5V22') + cubeG(16, 16, 0.55, 0.25)),
  'origin': gl(gp('M12,19V4M12,19L28,27M12,19L3,24.5') + dotC(12, 19, 2.6) + `<path d="M9,7L12,3.5L15,7" />`),
  'plane': gl(wash('M9,8H28L23,24H4Z', 0.18)),
  'axis-glyph': gl(gp('M6,26L24,8') + fi('M28,4L26.5,12L20,5.5Z') + dotC(6, 26, 2.4)),
  // Select Other's rows (0.11): a part with its top face filled, with one edge drawn heavy, with a corner dot
  'face-glyph': gl(cubeG(16, 16, 1.0, 0.08) + wash('M16,4L27,10L16,16L5,10Z', 0.55)),
  'edge-glyph': gl(cubeG(16, 16, 1.0, 0.1) + gp('M27,10V22', 3.6)),
  'vertex-glyph': gl(cubeG(16, 16, 1.0, 0.1) + dotC(27, 10, 3.6)),
  'point-glyph': gl(gp('M16,4V10M16,22V28M4,16H10M22,16H28') + dotC(16, 16, 3.4)),
  'sketch-node': gl(wash('M7,6H29L25,25H3Z', 0.12) + gp('M8,20C11,9 15,9 16,15S21,21 24,10')),
  'named-view': gl(gp('M5,11V5H11M21,5H27V11M27,21V27H21M11,27H5V21') + '<circle cx="16" cy="16" r="3.8"/>' + dotC(16, 16, 1.4)),
  'doc-settings': gl(gp('M20,4H8.5a2,2 0 0 0-2,2V26a2,2 0 0 0 2,2H15M20,4L25.5,9.5V13M20,4V9.5H25.5') + gearPath(22.5, 22.5, 5.2).replace('/>', ' stroke-width="1.5"/>') + '<circle cx="22.5" cy="22.5" r="1.7" stroke-width="1.5"/>'),
  'units': gl(gp('M3.5,11.5H28.5V20.5H3.5Z') + gp('M8,11.5V16M12.5,11.5V17M17,11.5V16M21.5,11.5V17M26,11.5V16', 1.6)),
  'chevron-down': gl(gp('M7,12L16,21L25,12', 2.4)),
  'chevron-right': gl(gp('M12,7L21,16L12,25', 2.4)),
  'chevron-left': gl(gp('M20,7L11,16L20,25', 2.4)),
  'chevron-up': gl(gp('M7,20L16,11L25,20', 2.4)),
  'caret-down': gl(fi('M8,12H24L16,21Z')),
  'tl-first': gl(fi('M5,7H8V25H5Z') + fi('M18,7V25L9,16Z') + fi('M27,7V25L18,16Z')),
  'tl-prev': gl(fi('M22,7V25L7,16Z') + fi('M24,7H27V25H24Z')),
  'tl-play': gl(fi('M9,6L26,16L9,26Z')),
  'tl-pause': gl(fi('M8,7H14V25H8Z') + fi('M18,7H24V25H18Z')),
  'tl-next': gl(fi('M5,7H8V25H5Z') + fi('M10,7V25L25,16Z')),
  'tl-last': gl(fi('M5,7V25L14,16Z') + fi('M14,7V25L23,16Z') + fi('M24.5,7H27.5V25H24.5Z')),
  'tl-marker': gl(fi('M7,5H25L16,15Z') + gp('M16,15V28', 2.4)),
  'gear': gl(gearPath(16, 16, 12) + '<circle cx="16" cy="16" r="4.2"/>', 1.9),
  'search': gl('<circle cx="13.5" cy="13.5" r="8.5"/>' + gp('M20,20L28,28', 2.8)),
  'check': gl(gp('M6,17L13,24L26,8', 2.8)),
  'close': gl(gp('M8,8L24,24M24,8L8,24', 2.6)),
  'plus': gl(gp('M16,6V26M6,16H26', 2.6)),
  'minus': gl(gp('M6,16H26', 2.6)),
  'warning': gl(gp('M16,4.5L29,27H3Z') + gp('M16,13V19.5', 2.4) + dotC(16, 23.3, 1.6)),
  'error': gl('<circle cx="16" cy="16" r="12"/>' + gp('M11,11L21,21M21,11L11,21', 2.4)),
  'info': gl('<circle cx="16" cy="16" r="12"/>' + gp('M16,14.5V22', 2.4) + dotC(16, 10.2, 1.7)),
  'anchor-mark': gl(gp(ANCHOR) + '<circle cx="16" cy="5.8" r="2.7"/>', 2.4),
  'pin': gl(wash(PIN, 0.25) + gp('M12,20L5,27')),
  'unpin': gl(gp(PIN) + gp('M12,20L5,27') + gp('M5,5L27,27', 2.2)),
  // Favorites (the Appearance dialog's library): a star; taken out of them: the star struck through, like unpin
  'star': gl(wash(STAR, 0.25), 1.8),
  'star-off': gl(gp(STAR) + gp('M5,5L27,27', 2.2), 1.8),
  'more': gl(dotC(6.5, 16, 2.4) + dotC(16, 16, 2.4) + dotC(25.5, 16, 2.4)),
  'dots-vertical': gl(dotC(16, 6.5, 2.4) + dotC(16, 16, 2.4) + dotC(16, 25.5, 2.4)),
  'help': gl('<circle cx="16" cy="16" r="12"/>' + gp('M12,12.5C12,9.5 14,8.3 16,8.3S20,9.6 20,12C20,15 16,15.2 16,18.5', 2.2) + dotC(16, 22.3, 1.6)),
  'user': gl('<circle cx="16" cy="11" r="5.2"/>' + gp('M5.5,28C5.5,21.5 10,18.5 16,18.5S26.5,21.5 26.5,28')),
  'lock': gl(wash('M7,14H25V27H7Z', 0.2) + gp('M10.5,14V10.5a5.5,5.5 0 0 1 11,0V14') + dotC(16, 20.5, 1.9)),
  'unlock': gl(wash('M7,14H25V27H7Z', 0.2) + gp('M10.5,14V10.5a5.5,5.5 0 0 1 10.6-2') + dotC(16, 20.5, 1.9)),
  'edit': gl(wash('M5,27L6.5,20L21,5.5L26.5,11L12,25.5Z', 0.18) + gp('M18,8.5L23.5,14')),
  'copy': gl(wash('M5,9H19V27H5Z', 0.15) + gp('M12,5H27V23H22')),
  'trash': gl(gp('M5,9H27M12,9V5.5H20V9') + wash('M8,9L9.5,27H22.5L24,9', 0.15) + gp('M13,13.5V22M19,13.5V22', 1.7)),
  'link': gl(gp('M13.5,18.5a5.2,5.2 0 0 0 7.3,0L26,13.3a5.2,5.2 0 0 0-7.3-7.3L16.5,8.2') + gp('M18.5,13.5a5.2,5.2 0 0 0-7.3,0L6,18.7a5.2,5.2 0 0 0 7.3,7.3L15.5,23.8')),
  // a broken chain link (Disconnect): the two halves apart, a gap between them
  'unlink': gl(gp('M13.5,18.5L8.6,23.4a4.4,4.4 0 0 0 6.2,6.2L19.7,24.7') + gp('M18.5,13.5L23.4,8.6a4.4,4.4 0 0 0-6.2-6.2L12.3,7.3') + gp('M10.5,13.5H5.5M13.5,10.5V5.5M21.5,18.5H26.5M18.5,21.5V26.5', 1.8)),
  // a clipboard with a page on it (Paste)
  'paste': gl(wash('M7,7H25V28H7Z', 0.15) + gp('M12,5H20V9H12Z') + gp('M12,15H21M12,19.5H21M12,24H17', 1.7)),
  'menu': gl(gp('M5,9H27M5,16H27M5,23H27', 2.6)),
  'update': gl(wash('M5,20H27V27H5Z', 0.18) + gp('M5,20V27H27V20') + gp('M16,4V18.5', 2.4) + gp('M10,12.5L16,18.5L22,12.5', 2.4)), // a new version coming in
  'brain': gl(wash('M10,6C6.5,6 5,9 5.5,11.5C3.5,13 3.5,17 5.5,18.5C5,21.5 7,24 10,24C11,27 15,27 16,24.5V8.5C15,5 11,5 10,6Z', 0.18) + gp('M10,6C6.5,6 5,9 5.5,11.5C3.5,13 3.5,17 5.5,18.5C5,21.5 7,24 10,24C11,27 15,27 16,24.5V8.5C15,5 11,5 10,6Z') + gp('M22,6C25.5,6 27,9 26.5,11.5C28.5,13 28.5,17 26.5,18.5C27,21.5 25,24 22,24C21,27 17,27 16,24.5V8.5C17,5 21,5 22,6Z') + gp('M11,12H13M19,12H21M11,19H13M19,19H21', 1.6)), // a brain, its two halves (the Brain panel: the local model that plans)
  'ai-models': gl(wash('M8,8H24V24H8Z', 0.18) + gp('M8,8H24V24H8Z') + gp('M12,4V8M16,4V8M20,4V8M12,24V28M16,24V28M20,24V28M4,12H8M4,16H8M4,20H8M24,12H28M24,16H28M24,20H28', 1.6) + gp('M16,12V20M13,17L16,20L19,17', 2.2)), // a chip taking a model in (Local AI's Set Up Models)
  // the hub's programs (tabs across the top): a part on its base, a duct elbow, a drawing sheet being read, a page with a cloud
  'app-jdcad': gl(wash('M4,21L16,14.5L28,21L16,27.5Z', 0.18) + gp('M4,21L16,14.5L28,21L16,27.5Z') + gp('M10,17.8V7.5L16,4.3L22,7.5V17.8') + gp('M10,7.5L16,10.8L22,7.5M16,10.8V21'), 1.9),
  'app-jductcam': gl(wash('M4,7H12V15H4Z', 0.18) + gp('M4,7H12V15H4Z') + gp('M12,7C21.5,7 27,12.5 27,22H19C19,18 16.5,15 12,15') + gp('M19,22V28H27V22'), 1.9),
  'app-takeoff': gl(gp('M4,5H28V27H4Z') + gp('M22,5V27M22,21H28') + gp('M8,10H17V16H12V23', 1.7) + gp('M2.5,14H29.5', 2.4)),
  'app-jdpdf': gl(wash('M8,3H20L26,9V29H8Z', 0.14) + gp('M8,3H20L26,9V29H8Z') + gp('M20,3V9H26') + gp('M12,14H22M12,18.5H19', 1.7) + gp('M12.5,25.2c-1.2-1.5 .6-3.2 2-2.4c.4-1.7 2.8-1.8 3.2-.1c1.4-.9 3.1.4 2.5 2c1.4.4 1.2 2.4-.3 2.5c-.1 1.6-2 2-3 1c-.9 1.3-3 1-3.2-.5c-1.6.1-2.4-1.7-1.2-2.5z', 1.4)),
  // AlmostVector: a pen path through anchor points, one with its handle out, and a hole as a circle
  'app-jdvector': gl(gp('M5,25C5,12 11,7 17,7S27,12 27,21') + gp('M5,25L9,20') + gp('M3.5,23.5H6.5V26.5H3.5Z') + gp('M15.5,5.5H18.5V8.5H15.5Z') + gp('M25.5,19.5H28.5V22.5H25.5Z') + wash('M16,22a3.6,3.6 0 1 0 .01,0Z', 0.18) + gp('M16,22a3.6,3.6 0 1 0 .01,0Z', 1.7), 1.9),
});

// ---------------------------------------------------------------- timeline feature icons (22px, colourful; most reuse the command art)
Object.assign(ICONS, {
  'tl-sketch': fit((p, s) => { const z = 2.6; const c = p(7, 7, z);
    return box(p, 14, 14, z, { top: PAPER, sw: 1.5 }) + pg([p(1.8, 1.8, z), p(12.2, 1.8, z), p(12.2, 12.2, z), p(1.8, 12.2, z)], B, B, 2, 'fill-opacity=".22"') + el(c[0], c[1], 3.7 * s, 2.1 * s, W, B, 1.8); }, { size: 27 }),
  'tl-extrude': fit((p) => box(p, 11, 11, 9, { sw: 1.5, top: BT }) + pg([p(0, 0, 9), p(11, 0, 9), p(11, 11, 9), p(0, 11, 9)], 'none', B, 2) + ar(...p(5.5, 5.5, 9.5), ...p(5.5, 5.5, 20), O, 3, 6), { size: 27 }),
  'tl-revolve': ICONS['revolve'],
  'tl-sweep': ICONS['sweep'],
  'tl-loft': ICONS['loft'],
  'tl-fillet': ICONS['fillet'],
  'tl-chamfer': ICONS['chamfer'],
  'tl-shell': ICONS['shell'],
  'tl-hole': ICONS['hole'],
  'tl-combine': ICONS['combine'],
  'tl-mirror': ICONS['mirror'],
  'tl-pattern': ICONS['pattern-rect'],
  'tl-move': ICONS['move-copy'],
  'tl-component': ICONS['comp-new'],
  'tl-comp-assign': ICONS['comp-assign'],
  // a linked copy on the timeline (#88): the link's chain
  'tl-link': ICONS['link'],
  'tl-anchor': ICONS['anchor'],
  'tl-joint': ICONS['joint'],
  'tl-anchor-release': ICONS['anchor-release'],
  'tl-maxis': ICONS['machine-axis'],
  'tl-coil': ICONS['coil'],
  'crash-check': ICONS['interference'],
  'tl-part': ICONS['pt-bolt'],
  'tl-mcm': ICONS['mcmaster'],
  'tl-plane': fit((p) => pg([p(0, 0), p(14, 0), p(14, 14), p(0, 14)], OT, O, 2.2, 'fill-opacity=".8"') + ln(...p(7, 0), ...p(7, 14), O, 1.2, DASH) + ln(...p(0, 7), ...p(14, 7), O, 1.2, DASH), { size: 27 }),
  'tl-axis': svg(ar(6, 26, 27, 5, O, 3.2, 7) + ci(6, 26, 3, W, O, 2.2)),
  'tl-flange': ICONS['sm-flange'],
  'tl-bend': ICONS['sm-bend'],
  'tl-unfold': ICONS['sm-unfold'],
  'tl-corner': ICONS['sm-corner'],
  'tl-frame': ICONS['fr-wide-flange'],
  'tl-duct': ICONS['duct-straight'],
  'tl-import': ICONS['insert-step'],
  'tl-delete': ICONS['delete'],
  'tl-generic': svg(hg([[16, 3.5], [28.5, 16], [16, 28.5], [3.5, 16]]) + pg([[16, 3.5], [28.5, 16], [16, 28.5], [3.5, 16]], M, K, 1.5) + pg([[16, 3.5], [28.5, 16], [16, 16]], L, 'none', 0) + pg([[16, 3.5], [28.5, 16], [16, 28.5], [3.5, 16]], 'none', K, 1.5) + ci(16, 16, 3.6, B, W, 1.4)),
});

// ---------------------------------------------------------------- SHOP workspace: the shop floor, its machines and the simulation controls
const shAt = (p, dx, dy, dz = 0) => (x, y, z = 0) => p(x + dx, y + dy, z + dz);
const shRing = (p, ax, c, u, z, r, n = 18) => circPts((t) => (ax === 'x' ? p(c, u + r * Math.cos(t), z + r * Math.sin(t)) : p(u + r * Math.cos(t), c, z + r * Math.sin(t))), n);
/** A roller / wheel lying along x or y from c0 to c1 about the line (u, z); its c1 end faces the viewer. */
const shRoll = (p, ax, c0, c1, u, z, r, o = {}) => {
  const { fill = M, end = L, hub = 0, sw = 1.1, halo = true } = o;
  const hl = hull([...shRing(p, ax, c0, u, z, r), ...shRing(p, ax, c1, u, z, r)]);
  return (halo ? hg(hl) : '') + pg(hl, fill, K, sw) + pg(shRing(p, ax, c1, u, z, r), end, K, sw) + (hub ? pg(shRing(p, ax, c1, u, z, hub, 12), DARK, K, 0.7) : '');
};
/** A small upright roll (a peg standing on a cabinet top). */
const shPeg = (p, x, y, z, r = 1.5, h = 1.6, sw = 0.9) => prism(p, roundPlan(x, y, r, 12), z, h, { halo: false, sw }) + disc(p, x, y, r * 0.3, z + h, DARK, 0.6);
/** A door panel let into the viewer-facing wall of a cabinet. */
const shDoorY = (p, y, x0, x1, z0, z1, fill = '#a4aeb9') => pg([p(x0, y, z1), p(x1, y, z1), p(x1, y, z0), p(x0, y, z0)], fill, K, 0.8);
/** The orange spark of a cut or weld (screen position, radius). */
const shSpark = (x, y, r = 3.4) => {
  const pts = [];
  for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, q = i % 2 ? r * 0.45 : r; pts.push([x + q * Math.cos(a), y - q * Math.sin(a)]); }
  return pg(pts, O, W, 0.6) + ci(x, y, r * 0.2, W, 'none', 0);
};
/** Oblique drawing (the profile plane faces the viewer, depth recedes up-right): like fit() but for a (depth, right, up) mapping. */
function shFitO(build, o = {}) {
  const { size = 26.5, kx = 0.5, ky = 0.32, cx = 16, cy = 16.2, maxS = 1.7 } = o;
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  build((x, y, z = 0) => { const X = y - kx * x, Y = ky * x - z; a = Math.min(a, X); b = Math.max(b, X); c = Math.min(c, Y); d = Math.max(d, Y); return [X, Y]; }, 1);
  const s = Math.min(maxS, size / (b - a), size / (d - c)), ox = cx - (a + b) / 2 * s, oy = cy - (c + d) / 2 * s;
  return svg(build((x, y, z = 0) => [ox + (y - kx * x) * s, oy + (ky * x - z) * s], s));
}
/** A (y, z) profile extruded along the depth axis x0..x1 (x1 nearest): top faces lit, right faces dark, the front face `front`. */
function shExt(P, prof, x0, x1, o = {}) {
  const { st = K, sw = 1.2, halo = true, front = M, tint = null, haloOnly = false } = o;
  const n = prof.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const a = prof[i], b = prof[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = area > 0 ? 1 : -1, vis = [], faces = [];
  for (let i = 0; i < n; i++) {
    const a = prof[i], b = prof[(i + 1) % n], ny = sg * (b[1] - a[1]), nz = -sg * (b[0] - a[0]);
    vis.push(ny + nz > 1e-6);
    if (vis[i]) faces.push({ i, ny, nz, k: a[0] + a[1] + b[0] + b[1] });
  }
  faces.sort((u, v) => u.k - v.k);
  const Q = (x, q) => P(x, q[0], q[1]);
  const quad = (f) => { const a = prof[f.i], b = prof[(f.i + 1) % n]; return [Q(x0, a), Q(x1, a), Q(x1, b), Q(x0, b)]; };
  const endp = prof.map((q) => Q(x1, q));
  let out = '';
  if (halo) { faces.forEach((f) => { out += hg(quad(f)); }); out += hg(endp); }
  if (haloOnly) return out;
  faces.forEach((f) => {
    const a = prof[f.i], b = prof[(f.i + 1) % n], q = quad(f);
    const c0 = mix(D, L, Math.max(0, f.nz / (Math.abs(f.ny) + Math.abs(f.nz) || 1))), c = tint ? mix(c0, tint, 0.6) : c0;
    out += pg(q, c, c, 0.6) + ln(q[0][0], q[0][1], q[3][0], q[3][1], st, sw);
    if (a[2] !== 1 || vis[(f.i + n - 1) % n] !== vis[f.i]) out += ln(q[0][0], q[0][1], q[1][0], q[1][1], st, sw);
    if (b[2] !== 1 || vis[(f.i + 1) % n] !== vis[f.i]) out += ln(q[3][0], q[3][1], q[2][0], q[2][1], st, sw);
  });
  return out + pg(endp, tint ? mix(front, tint, 0.6) : front, st, sw);
}
/** A sheet's cross-section drawn as a thick orange line standing in the plane x. */
const shProfile = (p, x, pts, w = 2.4) => { const a = pts.map(([y, z]) => p(x, y, z)); return pl(a, W, w + 3, 'stroke-opacity=".6"') + pl(a, K, w + 1.2) + pl(a, O, w); };
/** A machine block: a cabinet with a small head on top (the shop icons' stand-in for any machine). */
const shMachine = (p, w, d, h, o = {}) => box(p, w, d, h, o) + box(shAt(p, w * 0.42, d * 0.14, h), w * 0.44, d * 0.5, h * 0.42, { halo: false });

Object.assign(ICONS, {
  'shop': fit((p) => box(p, 24, 16, 2.6, { top: PAPER }) + box(shAt(p, 2, 7.5, 2.6), 9, 7, 6.5, { top: mix(OT, O, 0.45) }) + shMachine(shAt(p, 12.5, 2, 2.6), 9.5, 8, 5.5)),

  'mc-plasma': fit((p) => {
    const w = 21, d = 13.5, h = 3.6, gx = 9.2, t = 1.9, pz = 9.8, ty = d / 2 + 0.2;
    let slats = '';
    for (let i = 0; i < 7; i++) { const x = 2.2 + i * 2.7; slats += ln(...p(x, 1, h), ...p(x, d - 1, h), S, 0.9); }
    return box(shAt(p, gx, -2.8, 0), t, t, pz) + box(p, w, d, h) + slats + box(shAt(p, gx, d + 0.9, 0), t, t, pz) + box(shAt(p, gx, -2.8, pz), t, d + 5.5, t) +
      box(shAt(p, gx + 0.3, ty - 0.7, 4.6), 1.3, 1.4, pz - 4.6, { tint: K, halo: false }) + shSpark(...p(gx + 1, ty + 0.5, h + 0.9), 4);
  }),

  'mc-laser': fit((p) => {
    const w = 17, d = 11, cx = w + 4.8, r = 4.2;
    return box(p, w, d, 4) + box(shAt(p, 0.6, 0.6, 4), w - 1.2, d - 1.2, 4.6, { tint: B, top: BT }) +
      shRoll(p, 'y', 3, 8.6, cx, r, r, { hub: 1.6 }) + pg(shRing(p, 'y', 8.6, cx, r, r * 0.68, 16), 'none', S, 0.9);
  }),

  'mc-shear': fit((p) => {
    const w = 22, d = 10, bh = 3.4, hx = 2.4, y0 = 0.8, y1 = 4.6, zl = [8.4, 12.4], zr = [4.9, 8.9], bl = 1.3;
    const front = [p(hx, y1, zl[1]), p(w - hx, y1, zr[1]), p(w - hx, y1, zr[0]), p(hx, y1, zl[0])];
    const topf = [p(hx, y0, zl[1]), p(w - hx, y0, zr[1]), p(w - hx, y1, zr[1]), p(hx, y1, zl[1])];
    const blade = [p(hx, y1, zl[0] + bl), p(w - hx, y1, zr[0] + bl), p(w - hx, y1, zr[0]), p(hx, y1, zl[0])];
    return box(p, w, d, bh) + box(shAt(p, 0, 0, bh), hx, 7, 9.8) + box(shAt(p, 4, 1.5, bh), 15, 8.5, 0.8, { tint: O, top: OT, halo: false, sw: 1 }) +
      hg([...topf, ...front]) + pg(front, M, K, 1.2) + pg(topf, L, K, 1.2) + pg(blade, B, K, 0.8) + box(shAt(p, w - hx, 0, bh), hx, 7, 9.8);
  }),

  // press brake and bend sequence are drawn as a front elevation (profile plane facing the viewer) so the V die and the punch stay readable
  'mc-brake': shFitO((P) => {
    const C = [[0, 0], [18, 0], [18, 22], [0, 22], [0, 18], [14, 18], [14, 4], [0, 4]];
    const die = [[3, 4], [13, 4], [13, 8.4], [10.1, 8.4], [7.5, 5.8], [4.9, 8.4], [3, 8.4]];
    const ram = [[3, 18], [13, 18], [13, 13.4], [9.2, 13.4], [7.5, 9.8], [5.8, 13.4], [3, 13.4]];
    const nh = { halo: false };
    return shExt(P, C, 0, 2, { haloOnly: true }) + shExt(P, C, 12, 14, { haloOnly: true }) + shExt(P, C, 0, 2, { front: D, ...nh }) + shExt(P, die, 2, 12, { front: L, ...nh }) +
      shExt(P, ram, 2, 12, { tint: B, front: W, ...nh }) + shExt(P, C, 12, 14, nh);
  }),

  'mc-tdc': fit((p) => {
    const w = 24, d = 10, h = 5, pegs = [];
    for (let r = 0; r < 2; r++) for (let i = 0; i < 5; i++) pegs.push([3.2 + i * 4.4, 2.9 + r * 4.2]);
    pegs.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    return box(p, w, d, h) + shDoorY(p, d, 1.5, w - 1.5, 1.2, h - 1.2) + pegs.map(([x, y]) => shPeg(p, x, y, h, 1.4, 1.7)).join('');
  }, { size: 28 }),

  'mc-pittsburgh': fit((p) => {
    const w = 15, d = 8.5, h = 5.5;
    return box(p, w, d, h) + shDoorY(p, d, 1.5, w - 1.5, 1, h - 1) + [0, 1, 2].map((i) => shPeg(p, 3 + i * 4.2, d / 2, h, 1.5, 1.6)).join('') +
      box(shAt(p, w, 0.8, h), 4.4, 6.4, 0.7, { tint: O, top: OT, halo: false, sw: 0.9 }) +
      shProfile(p, w + 4.4, [[0.8, h + 0.35], [7.2, h + 0.35], [7.2, h + 4.4], [4.6, h + 4.4]], 2.0);
  }, { cx: 15 }),

  'mc-edger': fit((p) => {
    const w = 10, d = 8.5, h = 5.5;
    return box(p, w, d, h) + shDoorY(p, d, 1.5, w - 1.5, 1, h - 1) + [0, 1].map((i) => shPeg(p, 3 + i * 4, d / 2, h, 1.5, 1.6)).join('') +
      box(shAt(p, w, 0.8, h), 4.4, 7, 0.7, { tint: O, top: OT, halo: false, sw: 0.9 }) +
      shProfile(p, w + 4.4, [[7.8, h + 0.35], [0.8, h + 0.35], [0.8, h + 4.4]], 2.0);
  }, { cx: 15 }),

  'mc-beader': fit((p) => {
    const C = [[0, 0], [11, 0], [11, 3], [4, 3], [4, 13], [11, 13], [11, 16], [0, 16]], wheel = (z, o = {}) => shRoll(p, 'x', 4.2, 6.8, 8.2, z, 2.4, { hub: 0.9, ...o });
    return box(shAt(p, -1.5, -1.5, -1.6), 9, 15, 1.6) + sweepX(p, C, 0, 5) + wheel(5.4) + wheel(10.6, { fill: mix(M, B, 0.55), end: BT });
  }),
});

Object.assign(ICONS, {
  'mc-rolls': fit((p) => {
    const l = 15, roll = (c0, c1, u, z) => shRoll(p, 'x', c0, c1, u, z, 2.1, { hub: 0.8 });
    return box(p, 2.4, 11, 11) + roll(2.4, l, 2.6, 5.4) + roll(2.4, l, 7, 3.2) + roll(2.4, l, 7, 7.6) + box(shAt(p, l, 0, 0), 2.4, 11, 11) +
      roll(l + 2.4, l + 4, 2.6, 5.4) + roll(l + 2.4, l + 4, 7, 3.2) + roll(l + 2.4, l + 4, 7, 7.6) +
      sweepX(p, thickPoly(arcPts(14, 2.4, 3.2, 210, -30, 10), 0.9), 4, 14, { tint: O, endFill: OT });
  }),

  'mc-weld-table': fit((p, s) => {
    const w = 18, d = 13, h = 3, holes = [];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) holes.push(holeE(p, s, 2.8 + i * 4.2, 2.6 + j * 3.9, h, 1.3, 0.75));
    const T = p(9.6, 8.2, h + 0.2), N = p(11.4, 6.4, h + 4.6), M1 = p(14.6, 3.2, h + 9.4), H1 = p(19, 1.8, h + 6);
    const dd = (a, b) => `M${xy(a)}L${xy(b)}`;
    return box(p, w, d, h) + holes.join('') + tube(dd(T, N), 3, D, 'butt') + tube(dd(N, M1), 2.2, M) + tube(dd(M1, H1), 4.4, D) + shSpark(...T, 3.2);
  }, { cx: 15.2 }),

  'mc-spot-welder': fit((p) => {
    const C = [[0, 0], [10, 0], [10, 3.2], [4.2, 3.2], [4.2, 12.6], [10, 12.6], [10, 16], [0, 16]];
    const rp = (r) => roundPlan(3.5, 8, r, 14);
    return sweepX(p, C, 0, 7) + prism(p, rp(1.4), 3.2, 2.4) + prism(p, rp(0.8), 5.6, 1.6) + prism(p, rp(1.4), 10.2, 2.4) + prism(p, rp(0.8), 8.6, 1.6) + shSpark(...p(3.5, 8, 7.4), 2.8);
  }),

  'mc-pin-spotter': fit((p) => {
    const cx = 14.2, cy = 2.6;
    const rp = (y, r) => roundPlan(cx, y, r, 14);
    return box(p, 17, 12, 3) + prism(p, rp(cy, 1.5), 3, 11.2) + box(shAt(p, cx - 1.3, cy - 1.3, 12), 2.6, 8.6, 2) +
      prism(p, rp(9.2, 1.5), 8.6, 3.4) + prism(p, rp(9.2, 0.7), 5.4, 3.2) + prism(p, rp(9.2, 0.45), 3, 2.4, { tint: O, top: OT, halo: false });
  }),
});

Object.assign(ICONS, {
  'shop-add': fit((p) => shMachine(p, 12, 10, 8), { size: 20, cx: 13.5, cy: 19.5 }).replace('</svg>', plus(24.5, 7.5, O, 6) + '</svg>'),

  'shop-rotate': fit((p) => {
    const w = 9, d = 8, h = 7, cx = w / 2, cy = d / 2, R = 9.4, z = 0.2, a2r = Math.PI / 180;
    const pt = (t) => p(cx + R * Math.cos(t * a2r), cy + R * Math.sin(t * a2r), z);
    const arc = (a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => pt(a0 + (a1 - a0) * i / n));
    const fr = arc(-35, 112, 14), tip = fr[fr.length - 1], pr = fr[fr.length - 2], dl = Math.hypot(tip[0] - pr[0], tip[1] - pr[1]) || 1, hs = 4.4;
    const bx = tip[0] - (tip[0] - pr[0]) / dl * hs, by = tip[1] - (tip[1] - pr[1]) / dl * hs;
    return pl(arc(135, 305, 12), O, 1.6, 'stroke-dasharray="2.4 2" opacity=".55"') + shMachine(p, w, d, h) + pl([...fr.slice(0, -1), [bx, by]], O, 2.4) + head(bx, by, tip[0], tip[1], O, hs * 0.62);
  }),

  'shop-floor': fit((p) => {
    const w = 19, d = 14, o = 5, ext = (a, b) => ln(...a, ...b, S, 1);
    return box(p, w, d, 2, { top: PAPER }) + ext(p(0, d + 1, 0), p(0, d + o + 1, 0)) + ext(p(w, d + 1, 0), p(w, d + o + 1, 0)) + ar2(...p(0.4, d + o, 0), ...p(w - 2, d + o, 0), B, 1.5, 3.2) +
      ext(p(w + 1, 0, 0), p(w + o + 1, 0, 0)) + ext(p(w + 1, d, 0), p(w + o + 1, d, 0)) + ar2(...p(w + o, 0.4, 0), ...p(w + o, d - 2, 0), B, 1.5, 3.2);
  }),

  'shop-reset': fit((p) => box(p, 17, 12, 1.6, { top: PAPER }) + box(shAt(p, 1.2, 5.2, 1.6), 6.4, 5.4, 4.6) + shMachine(shAt(p, 9, 1.2, 1.6), 7, 6, 6.4), { size: 22, cx: 14, cy: 20.5 })
    .replace('</svg>', arcAr(24.5, 8.5, 5.2, 330, 120, O, 2.2, 4.2) + '</svg>'),

  'shop-flow': fit((p) => {
    const bw = 5, g = 8.5, hs = [4.6, 6, 4.6], at = [[0, 0], [bw + g, 0], [bw + g, bw + g]];
    return at.map(([x, y], i) => box(shAt(p, x, y, 0), bw, bw, hs[i], { top: i === 0 ? OT : L })).join('') +
      ar(...p(bw + 0.8, bw / 2, 1.8), ...p(bw + g - 0.8, bw / 2, 1.8), B, 2.4, 3.8) + ar(...p(bw + g + bw / 2, bw + 0.8, 1.8), ...p(bw + g + bw / 2, bw + g - 0.8, 1.8), B, 2.4, 3.8);
  }),

  'shop-arrows': fit((p) => {
    const w = 22, d = 15, h = 1.8, c = d / 2, arrow = [[3, c - 1.3], [12, c - 1.3], [12, c - 3.6], [19, c], [12, c + 3.6], [12, c + 1.3], [3, c + 1.3]];
    return box(p, w, d, h, { top: PAPER }) + pg(arrow.map(([x, y]) => p(x, y, h)), B, B, 1);
  }),

  'shop-labels': fit((p) => shMachine(p, 12, 10, 8), { size: 18.4, cx: 16, cy: 21.4 }).replace('</svg>',
    hp('M6,2.5H26A1.8,1.8 0 0 1 27.8,4.3V10.2A1.8,1.8 0 0 1 26,12H19.4L16,15.6L12.6,12H6A1.8,1.8 0 0 1 4.2,10.2V4.3A1.8,1.8 0 0 1 6,2.5Z') +
    pa('M6,2.5H26A1.8,1.8 0 0 1 27.8,4.3V10.2A1.8,1.8 0 0 1 26,12H19.4L16,15.6L12.6,12H6A1.8,1.8 0 0 1 4.2,10.2V4.3A1.8,1.8 0 0 1 6,2.5Z', W, B, 1.5) + ln(8.4, 7.2, 23.6, 7.2, B, 1.9) + '</svg>'),

  'shop-toolpath': svg(rc(3, 5, 26, 22, 'none', '#fff', 2.8, 1.5, 'stroke-opacity=".5"') + rc(3, 5, 26, 22, PAPER, K, 1.2, 1.5) +
    pa('M16,23V12A1.6,1.6 0 0 1 17.6,10.4H24.4A1.6,1.6 0 0 1 26,12V21.4A1.6,1.6 0 0 1 24.4,23Z', 'none', O, 2.2) +
    pl([[7.4, 9.2], [16, 23]], B, 1.8, DASH) + sq(7.4, 9.2) + ci(16, 23, 1.6, O, W, 1)),

  'shop-program': svg(page(4.5, 3, 18, 26, 6) + ln(8.5, 11, 14, 11, S, 1.4) + ln(8.5, 15, 18.5, 15, S, 1.4) + ln(11, 19, 18.5, 19, S, 1.4) + ln(11, 23, 16, 23, S, 1.4) +
    pl([[15, 26.4], [26.5, 26.4], [26.5, 14.5]], W, 5, 'stroke-opacity=".7"') + pl([[15, 26.4], [26.5, 26.4], [26.5, 14.5]], O, 2.6) + ci(15, 26.4, 2, W, O, 1.6)),

  'shop-nest': svg(rc(3, 5, 26, 22, 'none', '#fff', 2.8, 1.5, 'stroke-opacity=".5"') + rc(3, 5, 26, 22, PAPER, K, 1.2, 1.5) +
    rc(6.5, 8.5, 11, 7.5, 'none', S, 1.5, 0.8) + ci(24, 12.6, 3.9, 'none', S, 1.5) + pg([[6.5, 19.2], [25.5, 19.2], [25.5, 22.2], [13.5, 22.2], [13.5, 24.8], [6.5, 24.8]], OT, O, 2)),

  'shop-bend': shFitO((P) => {
    const die = [[0, 0], [24, 0], [24, 8], [16.6, 8], [12, 3.4], [7.4, 8], [0, 8]];
    const part = thickPoly([[7, 12.4], [12, 5.4], [17, 12.4]], 2.6);
    const pun = [[6.5, 21.6], [17.5, 21.6], [17.5, 17.6], [14.2, 17.6], [12, 11.6], [9.8, 17.6], [6.5, 17.6]];
    const nh = { halo: false };
    return shExt(P, die, 0, 6, { haloOnly: true }) + shExt(P, die, 0, 6, { front: L, ...nh }) + shExt(P, part, 1, 5, { tint: O, front: OT, ...nh }) + shExt(P, pun, 1, 5, { tint: B, front: W, ...nh });
  }),

  'shop-run': fit((p) => shMachine(p, 12, 10, 8), { size: 20, cx: 13.5, cy: 19.5 }).replace('</svg>', pg([[19, 2.6], [19, 14.6], [29.4, 8.6]], G, W, 1.8) + '</svg>'),

  'shop-stop': fit((p) => shMachine(p, 12, 10, 8), { size: 20, cx: 13.5, cy: 19.5 }).replace('</svg>', rc(19, 3, 10.4, 10.4, R, W, 1.8, 1.5) + '</svg>'),
});

// ---------------------------------------------------------------- TAKEOFF workspace: the takeoff rebuilt over its sheet
/** A plan sheet lying flat: the paper, two double-line duct runs drawn on it. */
const tkSheet = (p, w, d) => box(p, w, d, 0.9, { top: PAPER }) +
  pl([p(2.5, d * 0.62, 0.9), p(w * 0.62, d * 0.62, 0.9), p(w * 0.62, 2, 0.9)], B, 0.9) + pl([p(2.5, d * 0.62 + 1.8, 0.9), p(w * 0.62 + 1.8, d * 0.62 + 1.8, 0.9), p(w * 0.62 + 1.8, 2, 0.9)], B, 0.9);
/** A level duct run with a turn, standing over the sheet (the takeoff built in 3D). */
const tkDuct = (p, o = {}) => prism(p, [[0, 0], [13, 0], [13, 4.2], [4.2, 4.2], [4.2, 12], [0, 12]], 0, 4.2, { tint: o.tint ?? B, top: o.top ?? BT });
/** A duct with a badge at the upper right (play, step, check ...). */
const tkWith = (badge) => fit((p) => tkDuct(p), { size: 20, cx: 13.5, cy: 19.5 }).replace('</svg>', badge + '</svg>');
const tkTri = (x, y, c, fill = W) => pg([[x - 4, y - 5.5], [x - 4, y + 5.5], [x + 5.4, y]], c, fill, 1.8);

Object.assign(ICONS, {
  'takeoff': fit((p) => tkSheet(p, 24, 17) + tkDuct(shAt(p, 4, 3, 5.5))),
  // open a takeoff: the takeoff list (a page with rows) coming in
  'tk-open': docIn(ln(7.5, 9, 16.5, 9, B, 1.6) + [13, 16.5, 20].map((y) => ci(8.5, y, 1.3, OT, O, 1) + ln(11.5, y, 16.5, y, S, 1.3)).join(''), 'in'),
  // the sheet under the takeoff: a plan page with its duct drawn double-line
  'tk-sheet': svg(page(4, 3, 24, 26, 6) + pl([[8, 22], [8, 11], [20, 11]], B, 1.3) + pl([[11, 22], [11, 14], [20, 14]], B, 1.3) + rc(17, 18, 6, 5, 'none', S, 1.2) + ln(17, 18, 23, 23, S, 1) + ln(23, 18, 17, 23, S, 1)),
  // (0.64.0) the background sheet: the architect's plan (grey walls, a door, a grid bubble) over the takeoff's sheet
  'tk-backsheet': svg(page(8, 2, 21, 23, 5) + pl([[12, 21], [12, 10], [24, 10]], B, 1.2) + page(3, 7, 21, 23, 5) + ln(6, 12, 20, 12, S, 1.6) + ln(6, 14.5, 20, 14.5, S, 1.6) + ln(9, 14.5, 9, 26.5, S, 1.6) +
    ln(11.5, 14.5, 11.5, 26.5, S, 1.6) + pa('M11.5,21.5A4,4 0 0 1 15.5,25.5', 'none', S, 1) + ln(11.5, 21.5, 11.5, 25.5, S, 1) + ci(17.5, 21.5, 2.6, W, B, 1.2) + ln(17.5, 18.9, 17.5, 15.5, B, 1, DASH)),
  // line up the sheet: two points on it go onto two points of the takeoff
  'tk-align': svg(page(3, 3, 20, 22, 5) + pl([[7, 19], [7, 9], [16, 9]], B, 1.2) + ci(7, 19, 2.2, W, B, 1.4) + ci(16, 9, 2.2, W, B, 1.4) +
    ar(9, 21, 25.5, 27, O, 2.2, 4) + ar(18, 10.5, 28.5, 15, O, 2.2, 4)),
  'tk-build': tkWith(tkTri(24, 8.6, G)),
  'tk-pause': tkWith(rc(18.6, 3, 4, 11.4, G, W, 1.4, 1) + rc(24.6, 3, 4, 11.4, G, W, 1.4, 1)),
  'tk-step': tkWith(tkTri(22.5, 8.6, B) + rc(27.2, 3, 2.6, 11.2, B, W, 1.2, 0.6)),
  'tk-all': tkWith(chk(24, 8.6, G, 6)),
  'tk-restart': tkWith(pa('M28.6,8.6A5.6,5.6 0 1 1 25.6,3.6', 'none', W, 4.6, 'stroke-opacity=".7"') + pa('M28.6,8.6A5.6,5.6 0 1 1 25.6,3.6', 'none', O, 2.4) + pg([[22.6, 0.8], [27.6, 3.4], [23.2, 6.6]], O, O, 1)),
  // (0.75.0) Temporary Hide/Isolate: sunglasses (dark lenses, a blue glint); Thin Lines: a heavy line gone thin
  'dw-temphide': svg(pa('M2.6,11.4L4.6,12.4M29.4,11.4L27.4,12.4', 'none', K, 1.6) + ln(4.4, 12.4, 27.6, 12.4, K, 1.9) +
    pa('M5,12.4H14.4C14.4,18.8 12.4,21.6 9.7,21.6C7,21.6 5,18.8 5,12.4Z', K, K, 1.3) + pa('M17.6,12.4H27C27,18.8 25,21.6 22.3,21.6C19.6,21.6 17.6,18.8 17.6,12.4Z', K, K, 1.3) +
    pa('M14.4,13.6Q16,11.8 17.6,13.6', 'none', K, 1.5) + pa('M7.2,14.6Q7.6,17.6 9.6,18.8', 'none', B, 1.4) + pa('M19.8,14.6Q20.2,17.6 22.2,18.8', 'none', B, 1.4)),
  'dw-thinlines': svg(ln(4, 8.5, 28, 8.5, M, 4.2) + ln(4, 15.5, 28, 15.5, K, 1) + ln(4, 20.5, 28, 20.5, K, 1) + ln(4, 25.5, 28, 25.5, B, 1)),
  // (0.82.0, update E2) Detail Level: a duct double line (its joints across) over the same duct single line
  'dw-detail': svg(ln(4, 6.5, 28, 6.5, K, 1.3) + ln(4, 14, 28, 14, K, 1.3) + ln(12, 6.5, 12, 14, K, 0.8) + ln(20, 6.5, 20, 14, K, 0.8) + ln(4, 23.5, 28, 23.5, B, 2.8)),
  // (0.74.0) Show Disconnects: the duct, and the open end's ring with its plus (the sheet's connectors)
  // (0.76.0) Changes from the Contract Drawings: a sheet of lines with a revision delta on it; its table, the delta
  // in the number column
  // (0.90.0) Read Spec: a page of the spec, its words found under a glass
  // (0.91.0) a hanger: rods down from the structure to a trapeze under the duct
  'tk-hanger': svg(ln(3.5, 4.5, 28.5, 4.5, K, 1.8) + ln(7, 4.5, 7, 25.5, S, 1.5) + ln(25, 4.5, 25, 25.5, S, 1.5) + rc(9.5, 10, 13, 10.5, L, K, 1.2) + rc(4.5, 20.5, 23, 3, B, K, 1.1) + rc(5.6, 24.2, 2.8, 1.8, K, K, 0.6) + rc(23.6, 24.2, 2.8, 1.8, K, K, 0.6)),
  'tk-hanger-add': svg(ln(3.5, 4.5, 24, 4.5, K, 1.8) + ln(6.5, 4.5, 6.5, 21.5, S, 1.5) + ln(21.5, 4.5, 21.5, 21.5, S, 1.5) + rc(9, 9.5, 10, 8, L, K, 1.2) + rc(4, 17.5, 20, 2.8, B, K, 1.1) +
    ci(24.5, 24.5, 5.4, G, W, 1.4) + ln(21.6, 24.5, 27.4, 24.5, W, 1.8) + ln(24.5, 21.6, 24.5, 27.4, W, 1.8)),
  'dw-spec': svg(rc(4.5, 3.5, 18, 23, PAPER, K, 1.2, 1) + ln(8, 8.5, 19, 8.5, S, 1) + ln(8, 12, 17, 12, S, 1) + ln(8, 15.5, 13, 15.5, S, 1) + ln(8, 19, 12, 19, S, 1) +
    ln(23, 23.5, 28.5, 29, K, 3.6) + ci(19.5, 20, 5.6, W, B, 1.8) + ln(16.6, 20, 22.4, 20, B, 1.5)),
  'dw-changes': svg(rc(4.5, 3.5, 18, 23, PAPER, K, 1.2, 1) + ln(8, 9, 19, 9, S, 1) + ln(8, 12.5, 17, 12.5, S, 1) + ln(8, 16, 18, 16, S, 1) + ln(8, 19.5, 13, 19.5, S, 1) +
    pg([[23.4, 13.2], [30.2, 27.4], [16.6, 27.4]], W, B, 1.7) + ln(23.4, 18.6, 23.4, 24, B, 1.7)),
  'dw-changes-table': sheetB(rc(5, 8, 22, 16, PAPER, K, 1.2) + rc(5, 8, 22, 3.6, B, K, 1.1) + ln(11, 11.6, 11, 24, S, 1) + ln(5, 15.8, 27, 15.8, S, 0.9) + ln(5, 19.9, 27, 19.9, S, 0.9) +
    pg([[8, 12.4], [9.9, 15], [6.1, 15]], 'none', B, 1.1) + pg([[8, 16.5], [9.9, 19.1], [6.1, 19.1]], 'none', B, 1.1) + ln(13, 13.7, 24, 13.7, K, 1.2) + ln(13, 17.8, 22, 17.8, K, 1.2) + ln(13, 22, 23, 22, K, 1.2)),
  'dw-disconnects': tkWith(ci(24, 8.4, 5.8, W, O, 2) + ln(24, 5.2, 24, 11.6, O, 1.9) + ln(20.8, 8.4, 27.2, 8.4, O, 1.9)),
  'tk-check': tkWith(pg([[24, 2.2], [30.2, 13.6], [17.8, 13.6]], Y, W, 1.4) + ln(24, 6.2, 24, 10, K, 1.8) + ci(24, 11.9, 0.4, K, K, 1)),
  // the pressure drop (0.62.0): a gauge on the duct, its needle up past the middle
  'tk-pressure': tkWith(ci(24, 8.4, 6, W, B, 1.6) + ln(24, 8.4, 27.6, 5, R, 1.8) + ci(24, 8.4, 1, K, K, 1) + ln(19.6, 11.6, 20.6, 10.8, S, 1) + ln(28.4, 11.6, 27.4, 10.8, S, 1)),
  // (0.104.0) make-up air: the exhaust out of a space and the make-up air back in, a ring on the duct with an arrow each way
  'tk-makeup': tkWith(ci(24, 8.4, 6.4, W, B, 1.6) + ln(21.4, 4.4, 21.4, 11.2, G, 1.8) + pg([[19.2, 9.4], [21.4, 12.2], [23.6, 9.4]], G, G, 1) + ln(26.6, 12.4, 26.6, 5.6, O, 1.8) + pg([[24.4, 7.4], [26.6, 4.6], [28.8, 7.4]], O, O, 1)),
  // (0.104.0) a rated wall: a brick wall at the duct's corner
  'tk-wall': tkWith(rc(19.2, 3.4, 9.6, 10, R, W, 1.4, 1) + ln(19.2, 8.4, 28.8, 8.4, W, 1.2) + ln(24, 3.4, 24, 8.4, W, 1.2) + ln(21.6, 8.4, 21.6, 13.4, W, 1.2) + ln(26.4, 8.4, 26.4, 13.4, W, 1.2)),
  // (0.104.0) the rated walls' list: the wall, and a list line under it
  'tk-wall-list': tkWith(rc(19.2, 2.6, 9.6, 6.6, R, W, 1.4, 1) + ln(19.2, 5.9, 28.8, 5.9, W, 1.2) + ln(24, 2.6, 24, 5.9, W, 1.2) + ln(19.2, 11.2, 28.8, 11.2, S, 1.5) + ln(19.2, 13.8, 26, 13.8, S, 1.5)),
  // the problems' tags in the view: a tag over the duct, its words in the problem red
  'tk-tags': tkWith(hp('M16.6,2.2H28A1.6,1.6 0 0 1 29.6,3.8V9.6A1.6,1.6 0 0 1 28,11.2H21.6L18.6,14.6L18.6,11.2H16.6A1.6,1.6 0 0 1 15,9.6V3.8A1.6,1.6 0 0 1 16.6,2.2Z') +
    pa('M16.6,2.2H28A1.6,1.6 0 0 1 29.6,3.8V9.6A1.6,1.6 0 0 1 28,11.2H21.6L18.6,14.6L18.6,11.2H16.6A1.6,1.6 0 0 1 15,9.6V3.8A1.6,1.6 0 0 1 16.6,2.2Z', W, R, 1.5) + ln(17.9, 6.7, 26.7, 6.7, R, 1.9)),
  // to the next problem: a ring on the duct where the check found something, an arrow to it
  'tk-next': fit((p) => tkDuct(p, { tint: M, top: L }), { size: 21, cx: 13, cy: 18 }).replace('</svg>', el(19.5, 15.5, 7.2, 4.2, 'none', W, 3.6, 'stroke-opacity=".7"') + el(19.5, 15.5, 7.2, 4.2, 'none', R, 2) + ar(28.5, 3.5, 23.4, 10.6, O, 2.4, 4.4) + '</svg>'),
  // the takeoff list as CSV: a table page going out
  'tk-csv': docOut(rc(6, 7, 10, 3.2, B, 'none', 0) + [12.6, 16.2].map((y) => ln(6, y, 16, y, S, 1.2)).join('') + ln(10.5, 7, 10.5, 19, S, 1)),
  // (0.93.0) the duct as an IFC model going out: a page with TAKEOFF's duct (a blue L) on it
  'tk-ifc': docOut(prism(iso(10.6, 10.6), [[0, 0], [7.4, 0], [7.4, 2.6], [2.6, 2.6], [2.6, 6.8], [0, 6.8]], 0, 2.6, { tint: B, top: BT, halo: false, sw: 1 })),
  'bd-ifc': docOut(prism(iso(10.6, 10.6), [[0, 0], [7.4, 0], [7.4, 2.6], [2.6, 2.6], [2.6, 6.8], [0, 6.8]], 0, 2.6, { tint: B, top: BT, halo: false, sw: 1 })),
  // (0.94.0) another trade's model coming in (CHECK > COORDINATE > Load Model…; the browser's Models), a trade of it
  'tk-model': docIn(prism(iso(10.4, 10.2), [[0, 0], [6.4, 0], [6.4, 1.3], [3.9, 1.3], [3.9, 5.5], [6.4, 5.5], [6.4, 6.8], [0, 6.8], [0, 5.5], [2.5, 5.5], [2.5, 1.3], [0, 1.3]], 0, 3, { halo: false, sw: 1 }), 'in'),
  'tk-trade': fit((p) => prism(p, [[0, 0], [11, 0], [11, 2.4], [6.8, 2.4], [6.8, 8.6], [11, 8.6], [11, 11], [0, 11], [0, 8.6], [4.2, 8.6], [4.2, 2.4], [0, 2.4]], 0, 5)),
  // what a takeoff is made of (the browser's rows)
  'tk-vav': fit((p) => sweepX(p, circY(5, 3.7, 2.8, 18), -4.5, 0.2) + box(p, 13, 10, 7.4) + box(shAt(p, 3.5, -2.6, 1.8), 5, 2.6, 4, { tint: K, halo: false })),
  'tk-diffuser': fit((p) => box(p, 14, 14, 1.6, { top: PAPER }) + prism(shAt(p, 3.2, 3.2, 1.6), [[0, 0], [7.6, 0], [7.6, 7.6], [0, 7.6]], 0, 0.6, { top: M, halo: false }) +
    prism(p, roundPlan(7, 7, 2.6, 16), 2.2, 4.6, { halo: false })),
  'tk-grille': fit((p) => box(p, 14, 14, 1.6, { top: PAPER }) + [2.5, 5, 7.5, 10, 12.5].map((x) => ln(...p(x, 2, 1.6), ...p(x, 12, 1.6), S, 1.2)).join('')),
  'tk-rtu': fit((p) => box(p, 18, 11, 2.2, { top: M }) + box(shAt(p, 1, 0.6, 2.2), 16, 9.8, 7.6) + prism(p, roundPlan(5.5, 5.5, 2.8, 16), 9.8, 0.6, { top: DARK, halo: false }) + prism(p, roundPlan(12.5, 5.5, 2.8, 16), 9.8, 0.6, { top: DARK, halo: false })),
});

// ---------------------------------------------------------------- BUILDING workspace (0.105.0): an architect's model as real elements
/** The building: a tall block and a low one beside it, windows on the front. */
const bdBlock = (p, o = {}) => box(p, 12, 11, 12, { tint: o.tint, top: o.top ?? PAPER }) + box(shAt(p, 12, 3, 0), 7, 8, 6, { top: PAPER }) +
  [2.2, 6.4].map((x) => [3.2, 8].map((z) => ln(...p(x, 11, z), ...p(x + 2.4, 11, z), B, 1.6)).join('')).join('');
/** The building with a badge at the upper right (an arrow, a cross, an i ...). */
const bdWith = (badge) => fit((p) => bdBlock(p), { size: 20, cx: 13.5, cy: 19.5 }).replace('</svg>', badge + '</svg>');
/** A plan page: walls as heavy lines, a door gap. */
const bdPlanBase = () => rc(3.5, 3.5, 25, 25, PAPER, K, 1.2, 1) + pl([[7, 24.5], [7, 7.5], [25, 7.5], [25, 24.5], [7, 24.5]], S, 2.2) + ln(16, 7.5, 16, 24.5, S, 2.2) + ln(7, 16, 12, 16, S, 2.2) + ln(14, 16, 16, 16, S, 2.2);

Object.assign(ICONS, {
  'bd-building': fit((p) => bdBlock(p)),
  'bd-open': docIn(prism(iso(11.5, 11), [[0, 0], [7, 0], [7, 3.4], [4.4, 3.4], [4.4, 7], [0, 7]], 0, 5, { top: PAPER, halo: false, sw: 1 }) + ln(8.6, 17.5, 11.6, 17.5, B, 1.4), 'in'),
  'bd-reread': bdWith(pa('M28.6,8.6A5.6,5.6 0 1 1 25.6,3.6', 'none', W, 4.6, 'stroke-opacity=".7"') + pa('M28.6,8.6A5.6,5.6 0 1 1 25.6,3.6', 'none', O, 2.4) + pg([[22.6, 0.8], [27.6, 3.4], [23.2, 6.6]], O, O, 1)),
  'bd-remove': bdWith(ci(24, 8.4, 6, R, W, 1.4) + ln(21.2, 5.6, 26.8, 11.2, W, 2) + ln(26.8, 5.6, 21.2, 11.2, W, 2)),
  'bd-plan': svg(bdPlanBase() + pa('M16,16A3.6,3.6 0 0 1 12,19.6', 'none', B, 1.1) + ci(25, 7.5, 0, 'none', S, 0)),
  'bd-3d': bdWith(arcAr(24, 8.6, 5.6, 200, 20, O, 2.2, 4.4)),
  // the cut: a plane through the building at the cut height, a dashed line where it meets the front
  'bd-cut': fit((p) => bdBlock(p) + pg([p(-2, -2, 6), p(14, -2, 6), p(14, 13, 6), p(-2, 13, 6)], BT, B, 1.6, 'fill-opacity=".55"'), { size: 24, cx: 16, cy: 17 }),
  'bd-rooms': svg(rc(4, 4, 24, 24, PAPER, K, 1.2, 1) + rc(7, 7, 10, 8, GT, S, 1.4) + rc(17, 7, 8, 8, BT, S, 1.4) + rc(7, 15, 18, 10, 'none', S, 1.4) + ln(10, 11, 14, 11, G, 1.4) + ln(19.5, 11, 22.5, 11, B, 1.4) + ln(10, 20, 22, 20, S, 1.4) + ln(10, 23, 18, 23, S, 1.2)),
  'bd-sheet-show': svg(rc(4, 3.5, 22, 20, PAPER, K, 1.2, 1) + ln(8, 18, 8, 9, S, 1.4) + ln(8, 9, 17, 9, S, 1.4) + ln(12, 18, 12, 13, S, 1.2) + pa('M13,24.5C16,19.5 24,19.5 29,24.5C24,29.5 16,29.5 13,24.5Z', W, O, 1.6) + ci(21, 24.5, 2.6, O, O, 1)),
  'bd-grid': svg(ln(9, 10, 9, 29, S, 1.2, DASH) + ln(21, 10, 21, 29, S, 1.2, DASH) + ln(3, 21, 29, 21, S, 1.2, DASH) + ci(9, 6.5, 3.4, W, B, 1.5) + ci(21, 6.5, 3.4, W, B, 1.5) + ln(7.6, 6.5, 10.4, 6.5, B, 1.2) + ln(19.6, 6.5, 22.4, 6.5, B, 1.2)),
  'bd-shapes': fit((p) => prism(p, [[0, 0], [12, 0], [12, 4], [8, 4], [8, 7], [12, 7], [12, 12], [0, 12]], 0, 6, { tint: M, top: L, st: S, sw: 1.2 }) + ln(...p(2, 2, 6), ...p(9, 2, 6), S, 1, DASH)),
  'bd-props': bdWith(ci(24, 8.4, 6, B, W, 1.4) + ln(24, 8, 24, 12, W, 2) + ci(24, 5.4, 0.9, W, W, 1)),
  'bd-counts': svg(rc(4.5, 3.5, 23, 25, PAPER, K, 1.2, 1) + [8.5, 14, 19.5].map((y, i) => rc(8, y - 2, 3.4, 4, [B, G, O][i], K, 0.8) + ln(14, y, 24, y, S, 1.4)).join('') + ln(8, 24.5, 24, 24.5, K, 1.4)),
  'bd-csv': docOut(rc(6, 7, 10, 3.2, B, 'none', 0) + [12.6, 16.2].map((y) => ln(6, y, 16, y, S, 1.2)).join('') + ln(10.5, 7, 10.5, 19, S, 1)),
  // the rooms go to the takeoff: a plan of rooms and an arrow out of it
  'bd-to-takeoff': svg(rc(3.5, 3.5, 17, 17, PAPER, K, 1.2, 1) + rc(5.5, 5.5, 6, 5.5, GT, S, 1.2) + rc(11.5, 5.5, 7, 5.5, BT, S, 1.2) + rc(5.5, 11, 13, 7.5, 'none', S, 1.2) + pg([[16, 21.5], [24, 21.5], [24, 18.2], [30, 24.5], [24, 30.8], [24, 27.5], [16, 27.5]], O, O, 1)),
  // what a building is made of (the browser's rows)
  'bd-level': fit((p) => [0, 5].map((z) => prism(p, [[0, 0], [14, 0], [14, 12], [0, 12]], z, 1.4, { top: z ? BT : PAPER, halo: false })).join('') + ln(...p(1.5, 1.5, 1.4), ...p(1.5, 1.5, 5), S, 1, DASH) + ln(...p(12.5, 1.5, 1.4), ...p(12.5, 1.5, 5), S, 1, DASH)),
  'bd-wall': fit((p) => box(p, 16, 3.2, 10, { top: PAPER }) + [3.2, 7.6].map((z) => ln(...p(0, 3.2, z), ...p(16, 3.2, z), S, 0.9)).join('') + ln(...p(8, 3.2, 0), ...p(8, 3.2, 10), S, 0.9)),
  'bd-door': fit((p) => box(p, 14, 3, 12, { top: PAPER }) + pg([p(4, 3, 0), p(10, 3, 0), p(10, 3, 9.4), p(4, 3, 9.4)], OT, O, 1.3) + ci(...p(9, 3, 4.6), 0.6, O, O, 1)),
  'bd-window': fit((p) => box(p, 14, 3, 12, { top: PAPER }) + pg([p(3.5, 3, 3.6), p(10.5, 3, 3.6), p(10.5, 3, 9), p(3.5, 3, 9)], BT, B, 1.3) + ln(...p(7, 3, 3.6), ...p(7, 3, 9), B, 1)),
  'bd-floor': fit((p) => box(p, 15, 12, 2, { top: PAPER }) + ln(...p(4, 3, 2), ...p(11, 3, 2), S, 1) + ln(...p(4, 7, 2), ...p(11, 7, 2), S, 1)),
  'bd-ceiling': fit((p) => box(p, 15, 12, 1.4, { z0: 7, top: PAPER }) + [[2, 2], [2, 10], [13, 2], [13, 10]].map((q) => ln(...p(q[0], q[1], 7), ...p(q[0], q[1], 0), S, 0.9, DASH)).join('') + ln(...p(0, 0, 0), ...p(15, 0, 0), S, 1)),
  'bd-roof': fit((p) => pg([p(0, 0, 0), p(15, 0, 0), p(15, 6, 5), p(0, 6, 5)], M, K, 1.2) + pg([p(0, 12, 0), p(15, 12, 0), p(15, 6, 5), p(0, 6, 5)], L, K, 1.2) + pg([p(15, 0, 0), p(15, 12, 0), p(15, 6, 5)], D, K, 1.2)),
  'bd-stair': fit((p) => [0, 1, 2, 3, 4].map((i) => box(shAt(p, 0, i * 3, 0), 10, 3, (i + 1) * 2.2, { top: i % 2 ? PAPER : L, halo: false })).join('')),
  'bd-column': fit((p) => box(shAt(p, 3, 3, 0), 4.4, 4.4, 15, { top: PAPER }) + box(shAt(p, 1.6, 1.6, 0), 7.6, 7.6, 1.2, { top: L, halo: false }) + box(shAt(p, 1.6, 1.6, 14.4), 7.6, 7.6, 1.2, { top: L, halo: false })),
  'bd-beam': fit((p) => box(shAt(p, 0, 3, 0), 18, 2.6, 1.6, { top: PAPER }) + box(shAt(p, 0, 4.2, 1.6), 18, 0.8, 4.4, { top: L }) + box(shAt(p, 0, 3, 6), 18, 2.6, 1.6, { top: PAPER })),
  'bd-room': svg(rc(4.5, 6.5, 23, 19, GT, S, 1.4, 1) + ln(9, 12, 17, 12, K, 1.4) + ln(9, 16, 22, 16, S, 1.2) + ln(9, 20, 19, 20, S, 1.2)),
  // (0.106.0) what BUILDING's drawing tools add: an orange mark is the thing being added
  'bd-new': bdWith(ln(20.6, 8.4, 27.4, 8.4, W, 4.6) + ln(24, 5, 24, 11.8, W, 4.6) + ln(20.6, 8.4, 27.4, 8.4, O, 2.4) + ln(24, 5, 24, 11.8, O, 2.4)),
  'bd-levels': fit((p) => [0, 5].map((z) => prism(p, [[0, 0], [14, 0], [14, 12], [0, 12]], z, 1.4, { top: z ? BT : PAPER, halo: false })).join('') + ln(...p(1.5, 1.5, 1.4), ...p(1.5, 1.5, 5), S, 1, DASH) + ln(...p(12.5, 1.5, 1.4), ...p(12.5, 1.5, 5), S, 1, DASH), { size: 22, cx: 12, cy: 19 }).replace('</svg>', ln(21, 7, 29, 7, W, 4.6) + ln(25, 3, 25, 11, W, 4.6) + ln(21, 7, 29, 7, O, 2.4) + ln(25, 3, 25, 11, O, 2.4) + '</svg>'),
  'bd-gridline': svg(ln(9, 9, 9, 29, S, 1.4, DASH) + ln(3, 21, 29, 21, B, 1.8) + ci(9, 6, 3.4, W, B, 1.5) + ln(7.6, 6, 10.4, 6, B, 1.2)),
  'bd-wall-rect': fit((p) => [[0, 0, 14, 2.6], [0, 9.4, 14, 2.6], [0, 2.6, 2.6, 6.8], [11.4, 2.6, 2.6, 6.8]].map((r) => box(shAt(p, r[0], r[1], 0), r[2], r[3], 6, { top: PAPER, halo: false })).join('')),
  'bd-wall-pick': fit((p) => box(p, 16, 3.2, 10, { top: PAPER }) + ln(...p(0, 3.2, 10), ...p(16, 3.2, 10), B, 1.4, DASH)).replace('</svg>', pg([[20, 12], [20, 27], [24, 23.4], [27, 29], [29.2, 27.8], [26.2, 22.4], [31, 22]], W, K, 1.2) + '</svg>'),
  'bd-floor-room': svg(rc(3.5, 3.5, 25, 25, PAPER, K, 1.2, 1) + rc(7, 8, 18, 16, GT, S, 1.6) + ln(10, 13, 22, 13, S, 1.2) + ln(10, 18, 22, 18, S, 1.2)),
  'bd-ceiling-sketch': fit((p) => box(p, 15, 12, 1.4, { z0: 7, top: PAPER }) + [[2, 2], [2, 10], [13, 2], [13, 10]].map((q) => ln(...p(q[0], q[1], 7), ...p(q[0], q[1], 0), S, 0.9, DASH)).join('') + ln(...p(0, 0, 0), ...p(15, 0, 0), S, 1)).replace('</svg>', pl([[19, 27], [24, 20], [29, 27]], B, 1.6) + ci(19, 27, 1.5, W, B, 1.2) + ci(24, 20, 1.5, W, B, 1.2) + ci(29, 27, 1.5, W, B, 1.2) + '</svg>'),
  'bd-room-add': svg(rc(4.5, 6.5, 23, 19, GT, S, 1.4, 1) + ln(9, 12, 17, 12, K, 1.4) + ln(9, 16, 22, 16, S, 1.2) + ln(9, 20, 19, 20, S, 1.2) + ln(21, 6, 29, 6, W, 4.6) + ln(25, 2, 25, 10, W, 4.6) + ln(21, 6, 29, 6, O, 2.4) + ln(25, 2, 25, 10, O, 2.4)),
  'bd-types': svg([[4, 4], [17, 4], [4, 17], [17, 17]].map((q, i) => rc(q[0], q[1], 11, 11, [PAPER, BT, GT, PAPER][i], K, 1.1, 1.5)).join('') + ln(7, 9.5, 14, 9.5, S, 1.2) + ln(7, 22.5, 14, 22.5, S, 1.2) + ln(20, 22.5, 25, 22.5, S, 1.2)),
  'bd-edit-type': svg(rc(4, 4, 15, 15, BT, K, 1.1, 1.5) + ln(7.5, 9, 15.5, 9, S, 1.2) + ln(7.5, 13, 13, 13, S, 1.2) + pg([[16, 27], [17.4, 22.6], [27, 13], [30, 16], [20.4, 25.6]], W, K, 1.1) + pg([[16, 27], [17.4, 22.6], [20.4, 25.6]], O, K, 0.9)),
});

/** Names drawn with currentColor (CSS tintable): browser/tree/timeline glyphs. */
// SIMULATION (0.96.0): a frame study. A little portal frame (two columns, a beam) in grey steel; supports in the
// accent blue under it, loads as yellow arrows (the mockup's), results in the bands' red / yellow / green.
const simFrame = (x0 = 5, x1 = 27, y0 = 9, y1 = 25, w = 2.6) =>
  rc(x0, y0, x1 - x0, w, M, K, 1.1) + rc(x0, y0 + w, w, y1 - y0 - w, D, K, 1.1) + rc(x1 - w, y0 + w, w, y1 - y0 - w, D, K, 1.1);
const simFixed = (x, y) => rc(x - 3.6, y, 7.2, 2.4, B, K, 1) + [0, 1, 2, 3].map((i) => ln(x - 3 + i * 2.2, y + 2.4, x - 4.4 + i * 2.2, y + 4.4, K, 0.9)).join('');
const simPin = (x, y) => pg([[x, y], [x - 3.4, y + 4.6], [x + 3.4, y + 4.6]], B, K, 1);
const simRoll = (x, y) => simPin(x, y) + ci(x - 1.7, y + 6, 1.3, BT, K, 0.9) + ci(x + 1.7, y + 6, 1.3, BT, K, 0.9);
const simDown = (x, y0, y1, c = Y) => ar(x, y0, x, y1, c, 1.9, 3.6);
const band = (x, y, wd, c) => rc(x, y, wd, 3.2, c, K, 0.8);
Object.assign(ICONS, {
  'simulation': svg(simFrame(5, 27, 8, 23) + simFixed(6.3, 23) + simFixed(25.7, 23) + simDown(16, 1.5, 7.4) +
    pa('M7,12.5Q16,17 25,12.5', 'none', B, 1.3, DASH)),
  'sim-study': svg(page(4, 3, 24, 26, 6) + simFrame(8, 24, 10, 22, 2.2) + simDown(16, 5.5, 9.4)),
  'sim-materials': svg(simFrame(4, 20, 10, 26, 2.4) + rc(18, 4, 11, 13, PAPER, K, 1.1, 1.5) + ln(20.5, 8, 26.5, 8, S, 1.3) + ln(20.5, 11, 26.5, 11, S, 1.3) + ln(20.5, 14, 24.5, 14, S, 1.3)),
  'sim-fixed': svg(rc(13.5, 4, 5, 15, D, K, 1.1) + simFixed(16, 19) + rc(10, 19, 12, 2.6, B, K, 1.1) + [0, 1, 2, 3, 4].map((i) => ln(10.8 + i * 2.6, 21.6, 9 + i * 2.6, 25, K, 1)).join('')),
  'sim-pinned': svg(rc(13.5, 4, 5, 13, D, K, 1.1) + ci(16, 17, 1.8, W, K, 1) + pg([[16, 17], [10, 25.5], [22, 25.5]], B, K, 1.1) + ln(8, 27.4, 24, 27.4, K, 1.3)),
  'sim-roller': svg(rc(13.5, 3, 5, 12, D, K, 1.1) + ci(16, 15, 1.8, W, K, 1) + pg([[16, 15], [10.5, 22.5], [21.5, 22.5]], B, K, 1.1) + ci(12.5, 25, 2.2, BT, K, 1) + ci(19.5, 25, 2.2, BT, K, 1) + ln(7, 28.6, 25, 28.6, K, 1.3)),
  'sim-force': svg(rc(4, 21, 24, 4, M, K, 1.1) + ar(16, 3, 16, 20, Y, 2.6, 5.2) + ci(16, 21, 1.4, Y, K, 0.9)),
  'sim-spread': svg(rc(4, 21, 24, 4, M, K, 1.1) + ln(6, 8, 26, 8, Y, 1.6) + [6, 11, 16, 21, 26].map((x) => simDown(x, 8, 20)).join('')),
  'sim-weight': svg(rc(4, 13, 24, 4, M, K, 1.1) + pg([[10, 20], [22, 20], [24.5, 29], [7.5, 29]], D, K, 1.1) + ci(16, 18.5, 2, 'none', K, 1.2) + ar(16, 3, 16, 11.6, Y, 2.2, 4.2)),
  'sim-ends': svg(rc(3, 13, 17, 5, M, K, 1.1) + rc(21, 4, 5, 24, D, K, 1.1) + ci(20.5, 15.5, 3, W, B, 1.6) + ci(20.5, 15.5, 1.1, B, 'none', 0)),
  'sim-solve': svg(simFrame(4, 22, 12, 27, 2.2) + pg([[20, 3], [29, 8.5], [20, 14]], G, K, 1.1)),
  'sim-sf': svg(simFrame(4, 28, 8, 27, 2.8).replace(new RegExp(M, 'g'), G).replace(new RegExp(D, 'g'), G) + rc(12, 8, 8, 2.8, Y, 'none', 0) + rc(14.5, 8, 3, 2.8, R, 'none', 0) + rc(4, 8, 24, 2.8, 'none', K, 1.1)),
  'sim-stress': svg(rc(3, 12, 26, 8, 'none', K, 1.2) + band(3, 12, 6.5, B) + band(9.5, 12, 6.5, G) + band(16, 12, 6.5, Y) + band(22.5, 12, 6.5, R) + rc(3, 12, 26, 8, 'none', K, 1.2) + ar(3, 7, 11, 7, S, 1.4, 3) + ar(29, 7, 21, 7, S, 1.4, 3)),
  'sim-deflection': svg(rc(3, 9, 26, 4, M, K, 1.1) + pa('M3,11Q16,23 29,11', 'none', B, 1.6, DASH) + ar(16, 13.5, 16, 21.5, Y, 1.8, 3.4)),
  'sim-forces': svg(ar(4, 9, 13, 9, B, 2.2, 4) + ar(28, 9, 19, 9, B, 2.2, 4) + rc(13, 7, 6, 4, M, K, 1) + ar(13, 23, 4, 23, R, 2.2, 4) + ar(19, 23, 28, 23, R, 2.2, 4) + rc(13, 21, 6, 4, M, K, 1)),
  'sim-deformed': svg(simFrame(5, 27, 9, 26, 2.4) + pa('M8,26L8.5,11Q16,14.5 24.5,11L25.5,26', 'none', B, 1.5, DASH)),
  'sim-report': svg(page(5, 3, 22, 26, 6) + rc(9, 10, 3, 3, R, K, 0.8) + rc(9, 15.5, 3, 3, Y, K, 0.8) + rc(9, 21, 3, 3, G, K, 0.8) + ln(14, 11.5, 22, 11.5, S, 1.3) + ln(14, 17, 22, 17, S, 1.3) + ln(14, 22.5, 22, 22.5, S, 1.3)),
  'sim-finish': svg(ci(16, 16, 11, GT, G, 1.6) + pl([[10.5, 16.5], [14.5, 20.5], [22, 12]], G, 2.6)),
  'sim-member': svg(rc(3, 13, 26, 6, M, K, 1.1) + ln(3, 16, 29, 16, S, 0.9, DASH)),
  'sim-results': svg(simFrame(4, 28, 9, 27, 2.6) + band(4, 9, 8, G) + band(12, 9, 8, Y) + band(20, 9, 8, G)),
});

// --- 0.113.0 c113p --- Torus, Pipe, Web, Emboss, Plane Along Path, the construction points; their timeline icons
Object.assign(ICONS, {
  'torus': svg(pg([[16, 18], [29, 24.5], [16, 31], [3, 24.5]], B, B, 1.4, fillA) + el(16, 18, 12, 7, M, K, 1.2) + el(16, 16.6, 5.6, 2.9, PAPER, K, 1.1) + pa('M4.5,16.5A11.5,6.2 0 0 1 27.5,16.5', 'none', W, 1.1, 'stroke-opacity=".7"')),
  'pipe': svg(pa('M5,25C5,13 12,8 24,8', 'none', K, 7.4) + pa('M5,25C5,13 12,8 24,8', 'none', M, 5.4) + el(24, 8, 1.6, 3.7, PAPER, K, 1.1) + el(5, 25, 3.7, 1.6, L, K, 1.1) + pa('M5,25C5,13 12,8 24,8', 'none', B, 1.1, DASH)),
  'web': fit((p) => { const w = 14, t = 2.2;
    return box(p, w, w, 2.5) + prism(p, [[w / 2 - t / 2, 0], [w / 2 + t / 2, 0], [w / 2 + t / 2, w], [w / 2 - t / 2, w]], 2.5, 7, { top: OT, halo: false }) + prism(p, [[0, w / 2 - t / 2], [w, w / 2 - t / 2], [w, w / 2 + t / 2], [0, w / 2 + t / 2]], 2.5, 7, { top: OT, halo: false }); }),
  'emboss': fit((p) => box(p, 16, 12, 5) + prism(p, [[3, 3], [7, 3], [7, 9], [3, 9]], 5, 2.2, { top: OT, halo: false }) + prism(p, [[9.5, 3], [13, 3], [13, 9], [9.5, 9]], 5, 2.2, { top: OT, halo: false })),
  'plane-path': svg(pa('M4,26C10,26 12,8 28,8', 'none', B, 2) + planeO([[13, 9], [21, 13], [21, 27], [13, 23]]) + dt(17, 18)),
  'point-vertex': (() => { const p = iso(16, 17), c = p(11, 0, 10);
    return svg(box(p, 11, 11, 10) + ci(c[0], c[1], 3.4, O, W, 1.4)); })(),
  'point-2edges': svg(ln(4, 24, 28, 10, B, 2.2) + ln(6, 8, 26, 26, B, 2.2) + ci(16.6, 16.7, 3.4, O, W, 1.4)),
  'point-center': svg(el(16, 18, 11, 6.4, 'none', B, 2) + ln(16, 13.5, 16, 22.5, O, 1.2) + ln(10, 18, 22, 18, O, 1.2) + ci(16, 18, 3, O, W, 1.4)),
  'point-edge-plane': svg(planeG([[16, 15], [29, 21.5], [16, 28], [3, 21.5]]) + ln(16, 3, 16, 21.5, B, 2.2) + ln(16, 21.5, 16, 29, B, 1.6, DASH) + ci(16, 21.5, 3.2, O, W, 1.4)),
});
Object.assign(ICONS, {
  'tl-pipe': ICONS['pipe'], 'tl-sphere': ICONS['sphere'], 'tl-torus': ICONS['torus'], 'tl-rib': ICONS['rib'], 'tl-web': ICONS['web'],
  'tl-emboss': ICONS['emboss'], 'tl-thicken': ICONS['thicken'], 'tl-point': ICONS['point-construct'], 'tl-pattern-path': ICONS['pattern-path'],
  // (c113f) the solid tools' timeline icons
  'tl-thread': ICONS['thread'], 'tl-draft': ICONS['draft'], 'tl-scale': ICONS['scale'], 'tl-offset-face': ICONS['offset-face'],
  'tl-replace-face': ICONS['replace-face'], 'tl-split-face': ICONS['split-face'], 'tl-split-body': ICONS['split-body'],
});
// --- end 0.113.0 c113p ---
// --- 0.113.0 c114j --- assembly upgrades: Joint Origin, Constrain Components, Rigid Group, Motion Link, contact sets,
// a linked design, Get Latest / Break Link, Derive, Interference; their timeline icons
const LINKG = (x, y, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})">${pa('M13.5,18.5a5.2,5.2 0 0 0 7.3,0L26,13.3a5.2,5.2 0 0 0-7.3-7.3L16.5,8.2', 'none', B, 2.4) + pa('M18.5,13.5a5.2,5.2 0 0 0-7.3,0L6,18.7a5.2,5.2 0 0 0 7.3,7.3L15.5,23.8', 'none', B, 2.4)}</g>`;
Object.assign(ICONS, {
  'joint-origin': svg(ln(13, 19, 27, 19, R, 2.4) + ln(13, 19, 13, 5, B, 2.4) + ln(13, 19, 5, 26, G, 2.4) + jointMark(13, 19, 4)),
  'constrain': fit((p) => { const c = p(8, 6, 3); return box(p, 16, 12, 3) + tube(`M${c[0] - 7},${c[1] - 7.5}L${c[0] + 7},${c[1] - 0.5}`, 5.5) + ln(c[0] - 8, c[1] - 1.6, c[0] + 8, c[1] - 1.6, O, 1.6, DASH); }),
  'rigid-group': fit((p) => box(p, 7, 7, 7) + prism(p, [[9, 0], [16, 0], [16, 7], [9, 7]], 0, 7, { top: OT, tint: O }) + ln(...p(3.5, 3.5, 7), ...p(12.5, 3.5, 7), K, 3.2) + ln(...p(3.5, 3.5, 7), ...p(12.5, 3.5, 7), Y, 1.8)),
  'rigid-group-dissolve': fit((p) => box(p, 7, 7, 7) + prism(p, [[10, 0], [17, 0], [17, 7], [10, 7]], 0, 7, { top: OT, tint: O }) + ar2(...p(7.6, 3.5, 3.5), ...p(9.4, 3.5, 3.5), R, 1.8, 3.4)),
  'motion-link': svg(ci(11, 18, 7, M, K, 1.3) + ci(23, 12, 5, M, K, 1.3) + ci(11, 18, 2, W, K, 1) + ci(23, 12, 1.6, W, K, 1) + arcAr(11, 18, 9.8, 200, 300, O, 1.9, 3.8) + arcAr(23, 12, 7.8, 70, -30, B, 1.9, 3.6)),
  'contact-set': fit((p) => box(p, 8, 8, 6) + prism(p, [[8, 0], [15, 0], [15, 8], [8, 8]], 0, 6, { top: BT, tint: B }) + ln(...p(8, 0, 0), ...p(8, 8, 0), R, 2.4) + ln(...p(8, 8, 0), ...p(8, 8, 6), R, 2.4)),
  'contact-on': svg(rc(4, 10, 11, 12, M, K, 1.2) + rc(17, 10, 11, 12, BT, B, 1.2) + ln(16, 7, 16, 25, R, 2.4) + chk(24, 24, G, 5.4)),
  'contact-off': svg(rc(4, 10, 11, 12, M, K, 1.2) + `<g opacity=".7">${rc(13, 10, 11, 12, BT, B, 1.2)}</g>` + ln(16, 7, 16, 25, S, 1.6, DASH) + xmark(24, 24, R, 5.4)),
  'insert-design': svg(page(4, 3, 16, 22, 5) + `<g opacity=".95">${cubeS(12, 17, 6.5)}</g>` + LINKG(12, 12, 0.6)),
  'get-latest': svg(page(4, 3, 16, 22, 5) + arcAr(22, 19, 6.5, 120, -150, G, 2.2, 4.2)),
  'break-link': svg(LINKG(0, 0, 1).replace(/#2f8fd8/g, S) + ln(9, 9, 23, 23, W, 4.6, 'stroke-opacity=".6"') + ln(9, 9, 23, 23, R, 2.6)),
  'derive': svg(page(3, 3, 15, 21, 5) + cubeS(10, 15, 5.5) + ar(15, 18, 27, 18, O, 2.4, 4.4) + rc(22, 22, 7, 7, BT, B, 1.2)),
  'interference': fit((p) => box(p, 9, 9, 8) + prism(p, [[6, 3], [15, 3], [15, 12], [6, 12]], 2, 8, { top: BT, tint: B }) + prism(p, [[6, 3], [9, 3], [9, 9], [6, 9]], 2, 6, { top: RT, tint: R, halo: false })),
});
Object.assign(ICONS, {
  'tl-joint-origin': ICONS['joint-origin'], 'tl-constrain': ICONS['constrain'], 'tl-rigid-group': ICONS['rigid-group'], 'tl-motion-link': ICONS['motion-link'],
  'tl-contact-set': ICONS['contact-set'], 'tl-insert-design': ICONS['insert-design'], 'tl-derive': ICONS['derive'],
});
// --- end 0.113.0 c114j ---
// --- 0.113.0 c113s: the sketch's new curves, Explode Text, AutoConstrain and the Under-Constrained List ---
Object.assign(ICONS, {
  // a conic: two ends, its shoulder point and the dashed legs to it
  'sketch-conic': svg(pl([[5, 25], [16, 5], [27, 25]], S, 1.2, DASH) + pa('M5,25Q16,5 27,25', 'none', B, 2.2) + sq(5, 25) + sq(27, 25) + dt(16, 5)),
  // a control point spline: the curve inside its dashed control polygon
  'sketch-cspline': svg(pl([[4, 25], [10, 7], [22, 7], [28, 25]], S, 1.2, DASH) + pa('M4,25C10,7 22,7 28,25', 'none', B, 2.2) + sq(4, 25) + dt(10, 7) + dt(22, 7) + sq(28, 25)),
  // a midpoint line: the line with its middle marked and an arrow out each way
  'sketch-line-mid': svg(ln(5, 24, 27, 8, B, 2.2) + sq(5, 24) + sq(27, 8) + ci(16, 16, 2.6, O, W, 1.4) + ar(16, 16, 23, 10.9, O, 1.2, 3) + ar(16, 16, 9, 21.1, O, 1.2, 3)),
  // Explode Text: the T of the text icon breaking into its pieces
  'sketch-text-explode': svg(rc(4, 5, 24, 22, 'none', S, 1.2, 0, DASH) + ln(8, 10.5, 14.5, 10.5, B, 2.8) + ln(17.5, 10.5, 24, 10.5, B, 2.8) + ln(16, 14.5, 16, 23.5, B, 2.8) + sq(8, 10.5) + sq(24, 10.5) + sq(16, 23.5)),
  // AutoConstrain: a rectangle's corner with a constraint mark and a spark
  'sketch-autoconstrain': svg(pl([[5, 8], [5, 26], [23, 26]], B, 2.2) + sq(5, 8) + sq(23, 26) + rc(5, 21, 5, 5, 'none', O, 1.4) + pa('M24,4L25.4,8.6L30,10L25.4,11.4L24,16L22.6,11.4L18,10L22.6,8.6Z', O, O, 1)),
  // the Under-Constrained List: rows, one with a free (blue) line beside it
  'sketch-under': svg(rc(4, 5, 24, 22, PAPER, S, 1.2, 2) + ln(8, 11, 13, 11, B, 2) + ln(16, 11, 25, 11, S, 1.6) + ln(8, 16, 13, 16, K, 2) + ln(16, 16, 25, 16, S, 1.6) + ln(8, 21, 13, 21, B, 2) + ln(16, 21, 25, 21, S, 1.6)),
});

// --- 0.113.0 c114c --- configurations: the table (rows of sizes, the active one blue), its rules, a design inserted
// with its configuration, every configuration exported
const grid = (x, y, w, hh, rows, cols, act) => {
  let o = rc(x, y, w, hh, PAPER, K, 1.2, 1.5);
  const rh = hh / rows;
  if (act !== undefined) o += rc(x + 0.6, y + rh * act + 0.6, w - 1.2, rh - 1.2, BT, 'none', 0);
  for (let k = 1; k < rows; k++) o += ln(x, y + rh * k, x + w, y + rh * k, S, 0.9);
  for (let k = 1; k < cols; k++) o += ln(x + (w * k) / cols, y, x + (w * k) / cols, y + hh, S, 0.9);
  return o;
};
Object.assign(ICONS, {
  'configure': svg(grid(4, 6, 24, 20, 4, 3, 2) + rc(4, 6, 24, 5, M, K, 1.2, 1.5)),
  'config-rules': svg(grid(4, 5, 17, 18, 3, 2, 1) + ci(22, 22, 6.5, W, B, 1.6) + pl([[19, 22], [21.3, 24.3], [25.3, 19.8]], B, 1.8)),
  'insert-config': svg(grid(13, 4, 15, 14, 3, 2, 0) + rc(4, 16, 13, 12, L, K, 1.2, 1) + ar(16, 10, 10.5, 15.5, O, 1.8, 3.4)),
  'export-configs': svg(grid(4, 4, 15, 14, 3, 2, 1) + pa('M15,18L15,28L28,28L28,22L25,18Z', PAPER, K, 1.2) + ar(9, 23, 21, 23, O, 1.8, 3.4)),
});
// --- end 0.113.0 c114c ---

// --- 0.113.0 c114v --- version history: the design's page with the pages it replaced behind it, and a clock
Object.assign(ICONS, {
  'versions': svg(page(11, 2, 15, 19, 5) + page(7, 5, 15, 19, 5) + ln(10.5, 13, 18.5, 13, S, 1.3) + ln(10.5, 16.5, 18.5, 16.5, S, 1.3) + ci(23.5, 23.5, 6, B, W, 1.2) + pl([[23.5, 20.2], [23.5, 23.5], [26.2, 25.1]], W, 1.8)),
  // 0.114.0: Promote (an older page brought up front, an arrow up) and Compare (two pages, one green, one red, arrows between)
  'version-promote': svg(page(13, 9, 14, 18, 5) + page(4, 4, 14, 18, 5) + ln(7.5, 13, 14.5, 13, S, 1.3) + ln(7.5, 16.5, 14.5, 16.5, S, 1.3) + ar(23.5, 22, 23.5, 3.5, G, 2.4, 4.6)),
  'versions-compare': svg(page(2, 6, 12, 18, 4) + page(18, 6, 12, 18, 4) + rc(4.5, 12, 7, 6, GT, G, 1.1) + rc(20.5, 12, 7, 6, RT, R, 1.1) + ar(13, 27.5, 19, 27.5, B, 1.6, 3.2) + ar(19, 3, 13, 3, B, 1.6, 3.2)),
});
// --- 0.113.0 c115a --- scripts and add-ins: Scripts and Add-Ins (a page of code with a gear), Text Commands (a
// one-line prompt), an add-in's command with no drawing of its own (a plug)
Object.assign(ICONS, {
  'scripts': svg(page(4, 3, 18, 24, 5) + pl([[8.5, 11], [6.5, 13], [8.5, 15]], B, 1.5) + pl([[13.5, 11], [15.5, 13], [13.5, 15]], B, 1.5) + ln(8, 19.5, 16, 19.5, S, 1.3) + ln(8, 22.5, 13, 22.5, S, 1.3)
    + ci(23, 22, 5.2, M, K, 1.1) + [0, 60, 120, 180, 240, 300].map((a) => { const t = (a * Math.PI) / 180; return ln(23 + Math.cos(t) * 5.2, 22 + Math.sin(t) * 5.2, 23 + Math.cos(t) * 7, 22 + Math.sin(t) * 7, K, 2); }).join('') + ci(23, 22, 1.9, W, K, 1)),
  'text-commands': svg(rc(3, 6, 26, 20, PAPER, K, 1.2, 2) + rc(3, 6, 26, 4, M, K, 1.2, 2) + pl([[7, 15], [10, 17.5], [7, 20]], B, 1.6) + ln(12, 21, 19, 21, O, 1.8)),
  'addin': svg(rc(9, 4, 14, 13, M, K, 1.2, 2) + ln(13, 4, 13, 1.5, K, 2) + ln(19, 4, 19, 1.5, K, 2) + pa('M16,17V22Q16,27 21,27H27', 'none', K, 2) + ci(16, 10.5, 2, O, K, 0.9)),
});
// --- 0.113.0 c115d --- DRAWING: Auxiliary / Break / Crop / Exploded views, Tolerance, GD&T, surface, edge and weld
// symbols, Hole and Thread Note, Chamfer Note, Hole Table
Object.assign(ICONS, {
  // a view with a slanted face, and the view square to it off along its arrow
  'dw-aux-view': sheetB(pg([[5, 22], [5, 12], [10, 9], [13, 9], [13, 22]], L, K, 1.2) + ln(10, 9, 13, 9, B, 1.8) + ar(12.5, 13, 19, 9.5, S, 1.2, 3) + pg([[17.5, 15.5], [26, 10.5], [28.5, 15], [20, 20]], PAPER, B, 1.5)),
  // a long bar with a stretch taken out between two break lines
  'dw-break-view': sheetB(rc(4, 13, 9, 6, L, K, 1.2) + rc(19, 13, 9, 6, L, K, 1.2) + pl([[13, 10], [13, 14.5], [11.8, 16], [14.2, 17], [13, 18.5], [13, 22]], B, 1.5) + pl([[19, 10], [19, 14.5], [17.8, 16], [20.2, 17], [19, 18.5], [19, 22]], B, 1.5)),
  // a view and the dashed outline it is cut to
  'dw-crop-view': sheetB(ci(16, 16, 6.5, 'none', S, 1.2) + ln(4, 16, 28, 16, S, 1.2) + ln(16, 7, 16, 25, S, 1.2) + rc(9, 10, 12, 11, 'none', B, 1.6, 0, DASH) + ln(9, 10, 11.5, 10, O, 2) + ln(9, 10, 9, 12.5, O, 2)),
  // three parts pulled apart along dashed trails
  'dw-exploded-view': sheetB(rc(5, 18, 7, 6, L, K, 1.2) + rc(13, 12.5, 7, 6, M, K, 1.2) + rc(21, 7, 7, 6, L, K, 1.2) + ln(10.5, 18, 14.5, 18.5, B, 1.1, DASH) + ln(18.5, 12.5, 22.5, 13, B, 1.1, DASH)),
  // a dimension with its plus and minus stacked after it
  'dw-tolerance': sheetB(ln(5, 11, 5, 24, S, 1) + ln(19, 11, 19, 24, S, 1) + ar(12, 20, 5, 20, B, 1.4, 3) + ar(12, 20, 19, 20, B, 1.4, 3) + ln(21.5, 11, 27.5, 11, O, 1.8) + ln(24.5, 8, 24.5, 14, O, 1.8) + ln(21.5, 17.5, 27.5, 17.5, O, 1.8)),
  // a feature control frame: the position mark, the tolerance and two datum cells
  'dw-fcf': sheetB(rc(3.5, 11, 25, 9, PAPER, K, 1.3) + ln(11, 11, 11, 20, K, 1.1) + ln(19.5, 11, 19.5, 20, K, 1.1) + ln(24, 11, 24, 20, K, 1.1) + ci(7.25, 15.5, 2.4, 'none', B, 1.3) + ln(7.25, 12.3, 7.25, 18.7, B, 1.1) + ln(4.1, 15.5, 10.4, 15.5, B, 1.1) + ln(13, 15.5, 17.5, 15.5, S, 1.4) + ln(20.8, 15.5, 22.7, 15.5, S, 1.4) + ln(25.3, 15.5, 27.2, 15.5, S, 1.4)),
  // a datum: the letter's box on a filled triangle standing on a face
  'dw-datum': sheetB(ln(5, 25, 27, 25, K, 1.6) + pg([[12, 25], [20, 25], [16, 20]], B, B, 1) + ln(16, 20, 16, 16, B, 1.4) + rc(11.5, 7, 9, 9, PAPER, B, 1.5) + ln(14, 13.5, 16, 9, K, 1.2) + ln(18, 13.5, 16, 9, K, 1.2) + ln(14.8, 12, 17.2, 12, K, 1.1)),
  // the surface texture check: its bar across (material removal required)
  'dw-surface': sheetB(ln(4, 25, 28, 25, K, 1.4) + pl([[10, 15.5], [14, 23], [22, 8], [28, 8]], B, 1.7) + ln(10, 15.5, 18.1, 15.5, B, 1.5) + ln(5, 13, 10, 13, S, 1.3)),
  // an edge symbol: its circle and line, its leader to a part's corner
  'dw-edge-symbol': sheetB(pl([[4, 25], [14, 25], [14, 16]], K, 1.6) + ln(14, 25, 19, 20.5, B, 1.3) + ci(21.5, 18, 3, 'none', B, 1.5) + ln(24.5, 18, 29, 18, B, 1.5) + ln(25, 14.5, 28, 14.5, O, 1.6)),
  // a weld symbol: the reference line, the arrow to the joint and a fillet weld under the line
  'dw-weld': sheetB(ln(10, 12, 28, 12, K, 1.5) + ar(10, 12, 4.5, 24, B, 1.4, 3.4) + pg([[16, 12], [16, 18], [22, 12]], O, O, 1) + ln(28, 12, 25.5, 9.5, K, 1.2) + ln(28, 12, 25.5, 14.5, K, 1.2)),
  // a hole and the note on its leader
  'dw-hole-note': sheetB(ci(9, 21, 4.5, PAPER, K, 1.4) + ln(7.2, 21, 10.8, 21, K, 1) + ln(9, 19.2, 9, 22.8, K, 1) + ar(17, 11, 11.8, 17.6, B, 1.3, 3) + ln(17, 11, 20, 11, B, 1.3) + ln(21, 9, 28, 9, S, 1.6) + ln(21, 13, 27, 13, S, 1.6)),
  // a part's corner chamfered, the note on its leader
  'dw-chamfer-note': sheetB(pl([[4, 25], [4, 13], [8, 9], [20, 9]], K, 1.5) + ln(4, 13, 8, 9, O, 2) + ar(15, 18, 6.6, 11.6, B, 1.3, 3) + ln(15, 18, 18, 18, B, 1.3) + ln(19, 16, 28, 16, S, 1.6) + ln(19, 20, 26, 20, S, 1.6)),
  // a hole table: its rows beside the tagged hole
  'dw-hole-table': sheetB(ci(8, 12, 3, PAPER, K, 1.3) + ln(11, 9, 12.5, 7.5, O, 1.4) + rc(13.5, 9, 14.5, 15, PAPER, K, 1.2) + ln(13.5, 13, 28, 13, K, 1) + ln(13.5, 17, 28, 17, K, 1) + ln(13.5, 21, 28, 21, K, 1) + ln(18, 9, 18, 24, K, 1) + ln(15, 15, 16.5, 15, B, 1.4) + ln(19.5, 15, 26, 15, S, 1.4)),
});
// --- end 0.113.0 c115d ---

// --- 0.113.0 c115r --- RENDER's lights, decal and final render; the ANIMATION workspace
// A light: a bulb (yellow glass on a grey base); a spot its cone, an area its panel, the sun its rays. The decal: a
// picture peeling off a face. Render: the teapot ball in a frame with the orange arrow out; the gallery: pictures in a
// row. ANIMATION: a clapperboard; its actions drawn on a time bar's blue key.
const bulb = (cx, cy, r = 5.2) => ci(cx, cy, r, Y, K, 1.2) + rc(cx - 2.6, cy + r - 0.6, 5.2, 3.4, M, K, 1.1, 0.8) + ln(cx - 2, cy + r + 1.2, cx + 2, cy + r + 1.2, K, 0.9);
const frameBox = (b) => rc(3, 5, 26, 21, PAPER, K, 1.2, 1.6) + b;
const timeKey = (x0, x1, y = 25) => ln(3, y, 29, y, S, 1.2) + rc(x0, y - 2.4, x1 - x0, 4.8, B, K, 1, 1.2);
Object.assign(ICONS, {
  'scene-light': svg(bulb(13, 12) + ln(22, 6, 27, 4, Y, 1.8) + ln(23.5, 12, 29, 12, Y, 1.8) + ln(22, 18, 27, 20, Y, 1.8)),
  'light-point': svg(bulb(16, 13) + [0, 1, 2, 3, 4, 5, 6, 7].map((k) => { const a = (k * Math.PI) / 4; return ln(16 + Math.cos(a) * 8, 13 + Math.sin(a) * 8, 16 + Math.cos(a) * 11.5, 13 + Math.sin(a) * 11.5, Y, 1.6); }).join('')),
  'light-spot': svg(pg([[13, 6], [19, 6], [27, 27], [5, 27]], Y, 'none', 0, 'opacity=".35"') + pl([[13, 6], [5, 27]], S, 1.2) + pl([[19, 6], [27, 27]], S, 1.2) + rc(11, 2.5, 10, 5.5, M, K, 1.2, 1.4) + el(16, 27, 11, 2.2, 'none', S, 1.1)),
  'light-area': svg(pg([[5, 4], [27, 4], [24, 13], [8, 13]], W, K, 1.2) + pg([[7.5, 6], [24.5, 6], [22.8, 11], [9.2, 11]], Y, 'none', 0) + [9, 16, 23].map((x) => ar(x, 15, x, 26, S, 1.4, 3)).join('')),
  'light-directional': svg(ci(9, 9, 5, Y, K, 1.2) + [14, 20, 26].map((y, i) => ar(6 + i * 3, y, 26, y - 8 + i * 2, Y, 1.6, 3.4)).join('')),
  'decal': svg(pg([[3, 10], [22, 5], [27, 24], [8, 29]], M, K, 1.2) + pg([[7, 11], [20, 7.6], [23.6, 21], [10.6, 24.4]], BT, B, 1.2) + ci(13.4, 13.6, 2, O, 'none', 0) +
    pg([[11.6, 22.6], [15.6, 16.2], [18, 19.2], [19.4, 17.6], [22.4, 21.6]], B, 'none', 0) + pa('M23.6,21 L27,24 L22,25.6 Z', W, K, 1)),
  'tl-decal': svg(pg([[4, 9], [24, 5], [28, 23], [8, 27]], BT, B, 1.4) + ci(12.5, 13.5, 2.2, O, 'none', 0) + pg([[10.6, 22], [15, 15.6], [18, 19], [20, 17.2], [23.6, 21.4]], B, 'none', 0)),
  'render-final': svg(frameBox(ci(14, 15, 6.2, B, K, 1.1) + el(11.8, 12.6, 2.4, 1.4, BT, 'none', 0, 'transform="rotate(-35 11.8 12.6)"') + el(14, 22.4, 7, 1.4, S, 'none', 0, 'opacity=".5"')) + ar(19, 21, 30, 29, O, 2.4, 4.4)),
  'render-gallery': svg(rc(2.5, 8, 12, 9, PAPER, K, 1.1, 1) + ci(8.5, 12.5, 2.8, B, 'none', 0) + rc(17.5, 8, 12, 9, PAPER, K, 1.1, 1) + ci(23.5, 12.5, 2.8, O, 'none', 0) +
    rc(2.5, 20, 12, 9, PAPER, K, 1.1, 1) + ci(8.5, 24.5, 2.8, S, 'none', 0) + rc(17.5, 20, 12, 9, PAPER, K, 1.1, 1) + ci(23.5, 24.5, 2.8, G, 'none', 0) + ln(4, 4.5, 28, 4.5, S, 1.4)),
  'animation': svg(rc(4, 12, 24, 15, M, K, 1.2, 1.4) + pg([[4, 7.5], [27, 4], [28, 8.6], [5, 12]], L, K, 1.2) + [9, 15, 21].map((x) => ln(x, 6.8, x + 2.6, 10.6, K, 1.6)).join('') + pg([[13.5, 15.5], [20, 19.5], [13.5, 23.5]], O, K, 1)),
  'storyboard': svg(rc(3, 4, 12, 9, PAPER, K, 1.1, 1) + rc(17, 4, 12, 9, PAPER, K, 1.1, 1) + rc(3, 16, 12, 9, PAPER, K, 1.1, 1) + rc(17, 16, 12, 9, OT, K, 1.1, 1) + ln(23, 18.5, 23, 22.5, O, 1.8) + ln(21, 20.5, 25, 20.5, O, 1.8) + timeKey(6, 12, 28.5)),
  'anim-transform': svg(rc(5, 10, 10, 9, M, K, 1.2) + rc(17, 8, 10, 9, BT, B, 1.2, 0, DASH) + ar(11, 14.5, 21, 12.5, O, 1.8, 3.6) + timeKey(5, 27)),
  'anim-explode-one': svg(rc(11, 9, 10, 9, M, K, 1.2) + ar(10, 13.5, 3.5, 13.5, O, 1.8, 3.2) + ar(22, 13.5, 28.5, 13.5, O, 1.8, 3.2) + timeKey(8, 24)),
  'anim-explode-all': svg(rc(12, 10, 8, 7, M, K, 1.2) + ar(12, 13.5, 4, 13.5, O, 1.6, 3) + ar(20, 13.5, 28, 13.5, O, 1.6, 3) + ar(16, 10, 16, 3, O, 1.6, 3) + ar(16, 17, 16, 21, O, 1.6, 3) + timeKey(8, 24, 26.5)),
  'anim-collapse': svg(rc(12, 9.5, 8, 8, M, K, 1.2) + ar(3.5, 13.5, 10.5, 13.5, B, 1.8, 3.2) + ar(28.5, 13.5, 21.5, 13.5, B, 1.8, 3.2) + timeKey(8, 24)),
  'anim-view': svg(rc(3, 9, 16, 11, M, K, 1.2, 1.6) + pg([[19, 12], [26, 8.5], [26, 20.5], [19, 17]], L, K, 1.2) + ci(11, 14.5, 3, B, K, 1) + timeKey(7, 22, 26.5)),
  'anim-show-hide': svg(pa('M3,14 C8,7 24,7 29,14 C24,21 8,21 3,14 Z', W, K, 1.2) + ci(16, 14, 4, B, K, 1.1) + ln(6, 22, 26, 5, R, 1.8) + pg([[13, 25.5], [16, 22.5], [19, 25.5], [16, 28.5]], B, K, 1)),
  'anim-opacity': svg(rc(4, 6, 13, 13, M, K, 1.2) + rc(14, 11, 13, 13, BT, B, 1.2, 0, 'opacity=".6"') + timeKey(6, 26, 28)),
  'publish-video': svg(rc(3, 6, 21, 15, M, K, 1.2, 1.4) + rc(6, 9, 15, 9, W, K, 1) + pg([[11.5, 10.8], [16.5, 13.5], [11.5, 16.2]], R, K, 1) + ar(18, 22, 29.5, 29, O, 2.4, 4.4)),
});
// --- 0.116.0 c116n --- the CUT workspace: a sheet (paper, with its halo) holding parts drawn in the icon set's line
// work; what is added in orange (the set's "thing being added"), the plasma's arcs in orange, stock in grey steel.
const cutSheet = (x = 3, y = 5, w = 26, h = 22) => rc(x, y, w, h, 'none', '#fff', 2.8, 1.5, 'stroke-opacity=".5"') + rc(x, y, w, h, PAPER, K, 1.2, 1.5);
const cutL = (x, y, c = OT, s = O) => pg([[x, y], [x + 11, y], [x + 11, y + 3.4], [x + 4, y + 3.4], [x + 4, y + 9], [x, y + 9]], c, s, 1.6);
Object.assign(ICONS, {
  // the workspace: a sheet with nested parts and the torch's cut glowing along one
  'cut': svg(cutSheet() + rc(6.5, 8.5, 10, 7, 'none', S, 1.5, 0.8) + ci(23.5, 12.2, 3.6, 'none', S, 1.5) + cutL(6.5, 18) + ln(20, 19, 26, 19, S, 1.5) + ln(20, 23, 26, 23, S, 1.5)),
  'cut-add': svg(cutSheet(3, 7, 22, 20) + rc(6.5, 10.5, 9, 6, 'none', S, 1.5, 0.8) + cutL(6.5, 19.5) + plus(24.5, 8, O, 6)),
  'cut-part': svg(cutL(6, 7, OT, O).replace('stroke-width="1.6"', 'stroke-width="2"') + ci(9, 11, 1.4, W, O, 1.2)),
  'cut-plate': fit((p) => box(p, 16, 11, 1.6, { top: PAPER }), { size: 22, cx: 16, cy: 18 }).replace('</svg>', ci(23.5, 8, 3.2, OT, O, 1.6) + '</svg>'),
  'cut-profile': svg(pa('M5,24V9A3,3 0 0 1 8,6H22L27,11V24A2,2 0 0 1 25,26H7A2,2 0 0 1 5,24Z', BT, B, 2) + ci(16, 16, 4, W, B, 1.6) + sq(5, 24) + sq(27, 11)),
  'cut-dxf': svg(page(5, 3, 20, 26, 6) + pa('M9,20V12H17L21,16V20Z', 'none', S, 1.5) + ci(14, 16.5, 1.6, 'none', S, 1.2) + rc(14, 21.5, 14, 7, O, 'none', 0, 1.5) + `<text x="21" y="27" font-size="5.4" font-family="Segoe UI,Arial,sans-serif" font-weight="700" fill="#fff" text-anchor="middle">DXF</text>`),
  'cut-nest': svg(cutSheet() + rc(6.5, 8.5, 11, 7.5, OT, O, 1.6, 0.8) + ci(24, 12.6, 3.9, OT, O, 1.6) + cutL(6.5, 18.5) + rc(19.5, 18.5, 6.5, 6.3, OT, O, 1.6, 0.8)),
  'cut-renest': svg(cutSheet(3, 5, 22, 22) + rc(6.5, 8.5, 8, 6, 'none', S, 1.5, 0.8) + cutL(6.5, 17.5, 'none', S) + arcAr(23, 21, 6, 200, -60, O, 2, 4)),
  'cut-sheet': svg(cutSheet() + ln(6.5, 9, 25.5, 9, S, 1.2, DASH) + ln(6.5, 23, 25.5, 23, S, 1.2, DASH)),
  'cut-stock': svg([0, 1, 2].map((i) => rc(4 + i * 2, 18 - i * 5, 22, 9, [M, L, PAPER][i], K, 1.2, 1)).join('') + ln(9, 9.5, 22, 9.5, S, 1.2)),
  'cut-remnant': svg(pa('M14,5H28V27H8V16H14Z', PAPER, K, 1.2) + pa('M4,5H14V16H4Z', 'none', S, 1.2, DASH) + ar(18, 21, 26, 21, O, 2, 4) + ar(18, 11, 26, 11, O, 2, 4)),
  'cut-rotate': svg(cutSheet(3, 5, 26, 22) + rc(9.5, 11.5, 13, 9, OT, O, 1.6, 0.8) + arcAr(16, 16, 9.5, 120, 20, B, 1.8, 3.6)),
  'cut-swap': svg(cutSheet(3, 5, 26, 22) + rc(6, 12, 7.5, 7.5, OT, O, 1.6, 0.8) + ci(22.5, 15.8, 3.8, BT, B, 1.6) + ar(10, 9.5, 21, 9.5, S, 1.4, 3) + ar(22, 23, 11, 23, S, 1.4, 3)),
  'cut-design': fit((p) => box(p, 13, 11, 7), { size: 22, cx: 15, cy: 19 }).replace('</svg>', rc(19, 3, 10, 8, PAPER, K, 1, 1) + '</svg>'),
  'cut-machine': svg(rc(3, 18, 26, 9, M, K, 1.2, 1) + rc(5, 8, 22, 4, D, K, 1.1) + rc(14, 11, 5, 6, B, K, 1.1) + ln(16.5, 17, 16.5, 21, O, 2.2) + ci(16.5, 22.4, 1.4, O, W, 0.9)),
  'cut-report': svg(page(4, 3, 24, 26, 6) + rc(8, 9, 16, 8, PAPER, S, 1.1) + rc(9.5, 10.5, 5, 5, OT, O, 1.1) + ci(19.5, 13, 2.3, OT, O, 1.1) + ln(8, 21, 22, 21, S, 1.3) + ln(8, 24.5, 18, 24.5, S, 1.3)),
  'cut-label': svg(pa('M4,9H22L28,16L22,23H4Z', W, K, 1.3) + ci(23, 16, 1.6, 'none', K, 1.1) + ln(7.5, 13.5, 16, 13.5, O, 2) + ln(7.5, 18.5, 18, 18.5, S, 1.4)),
});
// --- end 0.116.0 c116n ---

// --- 0.113.0 c114i --- the file formats: CAD file and mesh inserts, the IGES / BREP / 3MF / OBJ exports, a mesh body's
// row, Convert Mesh (a triangle mesh made a solid) and their timeline steps
const patchMark = (x, y) => pa(`M${x - 5},${y + 4}C${x - 3},${y - 1} ${x + 1},${y - 6} ${x + 5},${y - 4}L${x + 5},${y + 4}C${x + 1},${y + 2} ${x - 3},${y + 6} ${x - 5},${y + 4}Z`, BT, B, 1.3)
  + pa(`M${x},${y - 3.6}L${x},${y + 4.4}`, 'none', B, 0.9);
const brepMark = (x, y) => cubeS(x, y, 6) + ci(x - 5.2, y - 0.4, 1.3, W, B, 1.1) + ci(x + 5.2, y - 0.4, 1.3, W, B, 1.1) + ci(x, y + 5.2, 1.3, W, B, 1.1);
const layersMark = (x, y) => pg([[x - 5, y + 5], [x - 3.5, y - 5], [x + 3.5, y - 5], [x + 5, y + 5]], BT, B, 1.3) + ln(x - 4.4, y + 1.6, x + 4.4, y + 1.6, B, 0.9) + ln(x - 3.9, y - 1.8, x + 3.9, y - 1.8, B, 0.9);
const quadMesh = (x, y) => pg([[x - 5, y + 5], [x - 5, y - 5], [x + 5, y - 5], [x + 5, y + 5]], 'none', B, 1.3) + ln(x - 5, y + 5, x + 5, y - 5, B, 1) + ln(x - 5, y, x, y - 5, B, 0.9) + ln(x, y + 5, x + 5, y, B, 0.9);
const meshBlock = (cx, cy) => pg([[cx - 9, cy + 6], [cx - 2, cy - 9], [cx + 9, cy + 6]], L, K, 1.3) + pl([[cx - 9, cy + 6], [cx + 1, cy + 1], [cx - 2, cy - 9]], S, 1.1) + pl([[cx + 1, cy + 1], [cx + 9, cy + 6]], S, 1.1) + pl([[cx - 5.5, cy - 1.5], [cx + 1, cy + 1], [cx + 3.5, cy - 1.5]], S, 0.9);
Object.assign(ICONS, {
  'insert-cad': docIn(patchMark(12, 14), 'in'),
  'insert-mesh': docIn(stlMark(11, 13.5), 'in'),
  'export-iges': docOut(patchMark(11, 13)),
  'export-brep': docOut(brepMark(11, 12.5)),
  'export-3mf': docOut(layersMark(11, 13)),
  'export-obj': docOut(quadMesh(11, 13)),
  'mesh-body': svg(meshBlock(16, 17)),
  'mesh-convert': svg(pg([[3, 25], [8, 13], [13, 25]], L, K, 1.2) + pl([[3, 25], [9, 21], [8, 13]], S, 1) + pl([[9, 21], [13, 25]], S, 1) + ar(14.5, 15, 20.5, 15, O, 2.2, 4) + box(iso(25, 14), 6, 6, 6, { halo: false, sw: 1 })),
});
ICONS['tl-mesh'] = ICONS['insert-mesh'];
ICONS['tl-meshsolid'] = ICONS['mesh-convert'];
// --- end 0.113.0 c114i ---
// --- c120m --- the MESH tools (a mesh with what each does to it in orange) and the PRINT workspace (the printer's bed
// and frame, a spool, layers, supports): the icon set's palette only
const tri3 = (x, y, s = 1) => pg([[x - 7 * s, y + 5 * s], [x, y - 7 * s], [x + 7 * s, y + 5 * s]], L, K, 1.2) + pl([[x - 7 * s, y + 5 * s], [x + 1 * s, y + 0.5 * s], [x, y - 7 * s]], S, 1) + pl([[x + 1 * s, y + 0.5 * s], [x + 7 * s, y + 5 * s]], S, 1);
const bed = (y = 26) => rc(4, y, 24, 3, D, K, 1.1, 0.6);
const frame = () => pl([[6, 26], [6, 4], [26, 4], [26, 26]], S, 1.4) + rc(13, 6, 6, 4, M, K, 1, 0.6) + ln(16, 10, 16, 12.5, K, 1.2);
const stack = (x, y, n, w, c = BT, sc = B) => Array.from({ length: n }, (_, k) => rc(x - w / 2, y - k * 3, w, 2.4, c, sc, 0.9, 0.5)).join('');
Object.assign(ICONS, {
  'mesh-repair': svg(meshBlock(13, 18) + rc(19, 3, 10, 6, OT, O, 1.3, 2.2) + ln(24, 3.6, 24, 8.4, O, 1.1) + ln(21.5, 6, 26.5, 6, O, 1.1)),
  'mesh-groups': svg(pg([[3, 25], [10, 8], [16, 25]], BT, B, 1.3) + pg([[10, 8], [22, 8], [16, 25]], OT, O, 1.3) + pg([[16, 25], [22, 8], [29, 25]], GT, G, 1.3)),
  'mesh-remesh': svg(pg([[3, 26], [16, 4], [29, 26]], L, K, 1.3) + pl([[9.5, 15], [22.5, 15]], S, 1) + pl([[6.2, 20.5], [25.8, 20.5]], S, 1) + pl([[9.5, 26], [16, 15], [22.5, 26]], S, 1) + pl([[12.8, 9.5], [16, 15], [19.2, 9.5]], S, 1) + pl([[9.5, 15], [12.8, 20.5], [16, 15], [19.2, 20.5], [22.5, 15]], O, 1.2)),
  'mesh-reduce': svg(meshBlock(12, 17) + pl([[3, 23], [12, 8], [21, 23]], O, 1.1, DASH) + ar(26, 6, 26, 25, O, 2.2, 4)),
  'mesh-cut': svg(meshBlock(16, 18) + ln(3, 14, 29, 14, O, 1.8, DASH) + pg([[25, 9], [29, 14], [25, 19]], OT, O, 1)),
  'mesh-erase': svg(meshBlock(15, 18) + pg([[13, 17.5], [17.5, 13], [19.5, 19]], RT, R, 1.3) + ln(22, 4, 29, 11, R, 1.6) + ln(29, 4, 22, 11, R, 1.6)),
  'mesh-smooth': svg(pg([[3, 25], [3, 18], [9, 12], [14, 15], [20, 9], [29, 13], [29, 25]], L, K, 1.2) + pa('M3,10C9,4 14,9 19,5S27,3 29,6', 'none', O, 1.8)),
  'mesh-shell': svg(pg([[4, 26], [16, 5], [28, 26]], L, K, 1.3) + pg([[9.5, 23], [16, 12], [22.5, 23]], PAPER, S, 1, DASH) + ci(16, 26, 1.8, OT, O, 1.2)),
  'mesh-close': svg(meshBlock(13, 18) + ci(24, 9, 5, GT, G, 1.3) + pl([[21.6, 9.2], [23.5, 11], [26.6, 7.2]], G, 1.5)),
  'mesh-reverse': svg(tri3(16, 19) + ar(6, 9, 13, 3, O, 1.8, 3.4) + ar(26, 3, 19, 9, O, 1.8, 3.4)),
  'mesh-separate': svg(tri3(9, 20, 0.8) + tri3(23, 14, 0.8) + ln(15, 27, 18, 5, O, 1.4, DASH)),
  'mesh-combine': svg(tri3(11, 18, 0.85) + tri3(19, 18, 0.85) + ci(25, 7, 4, OT, O, 1.2) + ln(25, 5, 25, 9, O, 1.3) + ln(23, 7, 27, 7, O, 1.3)),
  // PRINT
  'print-ws': svg(frame() + bed() + stack(16, 23, 3, 8)), // (m117) the workspace's own name: 'print' is the paper printer above
  'print-printer': svg(frame() + bed() + rc(9, 14, 14, 9, PAPER, S, 1, 0.8, DASH)),
  'print-material': svg(ci(14, 15, 10, M, K, 1.3) + ci(14, 15, 4, PAPER, K, 1.1) + pa('M23,20C27,22 28,26 29,28', 'none', O, 1.8)),
  'print-add': svg(bed() + box(iso(13, 15), 7, 7, 7, { halo: false, sw: 1 }) + ci(25, 8, 4.5, OT, O, 1.2) + ln(25, 5.5, 25, 10.5, O, 1.3) + ln(22.5, 8, 27.5, 8, O, 1.3)),
  'print-orient': svg(bed() + box(iso(15, 16), 6, 6, 9, { halo: false, sw: 1 }) + pa('M24,6A8,8 0 0 1 28,16', 'none', O, 1.8) + pg([[26, 15], [28.5, 19], [30, 14]], O, O, 1)),
  'print-supports': svg(bed() + rc(6, 6, 20, 5, L, K, 1.2, 0.8) + ln(9, 11, 9, 26, O, 1.4) + ln(16, 11, 16, 26, O, 1.4) + ln(23, 11, 23, 26, O, 1.4)),
  'print-tree': svg(bed() + rc(5, 5, 22, 5, L, K, 1.2, 0.8) + pl([[8, 10], [13, 18], [16, 26]], O, 1.4) + pl([[16, 10], [16, 26]], O, 1.4) + pl([[24, 10], [19, 18], [16, 26]], O, 1.4)),
  'print-arrange': svg(bed(26) + rc(5, 14, 8, 11, L, K, 1.2, 0.6) + rc(15, 18, 12, 7, M, K, 1.2, 0.6) + rc(15, 8, 6, 8, D, K, 1.2, 0.6) + ar(26, 6, 22, 10, O, 1.6, 3.2)),
  'print-slice': svg(stack(16, 25, 7, 20) + pl([[4, 9], [28, 9]], O, 1.6)),
  'print-preview': svg(stack(13, 25, 5, 18) + ci(24, 9, 5, PAPER, K, 1.3) + ln(27.5, 12.5, 30, 15, K, 1.8)),
  'print-gcode': docOut(pl([[6, 9], [13, 9]], B, 1.3) + pl([[6, 13], [11, 13]], B, 1.3) + pl([[6, 17], [13, 17]], B, 1.3)),
  'print-3mf': docOut(layersMark(11, 13)),
  'print-estimate': svg(ci(16, 17, 11, PAPER, K, 1.3) + pl([[16, 10], [16, 17], [21, 20]], O, 1.8) + rc(13, 3, 6, 3, M, K, 1, 0.6)),
  'print-check': svg(bed() + box(iso(13, 15), 8, 8, 8, { halo: false, sw: 1 }) + pg([[24, 3], [30, 13], [18, 13]], Y, K, 1.2) + ln(24, 6.5, 24, 9.5, K, 1.4) + ci(24, 11.4, 0.4, K, K, 0.8)),
  'print-split': svg(bed() + box(iso(16, 16), 12, 6, 8, { halo: false, sw: 1 }) + ln(16, 3, 16, 26, O, 1.6, DASH) + ci(16, 12, 1.4, OT, O, 1)),
});
for (const t of ['meshrepair', 'meshgroups', 'meshremesh', 'meshreduce', 'meshcut', 'mesherase', 'meshsmooth', 'meshshell', 'meshclose', 'meshreverse', 'meshseparate', 'meshcombine']) {
  const k = { meshrepair: 'repair', meshgroups: 'groups', meshremesh: 'remesh', meshreduce: 'reduce', meshcut: 'cut', mesherase: 'erase', meshsmooth: 'smooth', meshshell: 'shell', meshclose: 'close', meshreverse: 'reverse', meshseparate: 'separate', meshcombine: 'combine' }[t];
  ICONS[`tl-${t}`] = ICONS[`mesh-${k}`];
}
// --- end c120m ---
// --- c121c --- the MANUFACTURE workspace: a block of stock (lit faces, outlined) with the tool over it in grey steel and
// its toolpath in orange (the set's "thing being added"); turning: a bar on its axis (dash-dot) with the insert in blue.
const camBlk = (x = 4, y = 18, w = 24, h = 9) => rc(x, y, w, h, L, K, 1.2, 1);
const camMill = (x, y, h = 10, w = 4) => rc(x - w / 2, y, w, h, M, K, 1.1, 0.6) + ln(x - w / 2 + 0.8, y + 2.5, x + w / 2 - 0.8, y + 5, K, 0.8) + ln(x - w / 2 + 0.8, y + 5.5, x + w / 2 - 0.8, y + 8, K, 0.8);
const camPath = (d, w = 1.9) => pa(d, 'none', O, w);
const camBar = (d = 'M3,11H22V9H29V23H22V21H3Z') => pa(d, L, K, 1.2) + ln(1.5, 16, 30.5, 16, S, 1, DASHDOT);
const camInsert = (x, y) => pg([[x, y], [x + 6, y - 5], [x + 8, y - 1]], BT, B, 1.3);
Object.assign(ICONS, {
  'cam': svg(camBlk(4, 19, 24, 9) + camPath('M8,19V15.5H24V19') + camMill(16, 3, 11)),
  'cam-setup': svg(camBlk(3, 16, 22, 11) + ln(5, 25, 13, 25, R, 1.8) + ln(5, 25, 5, 17, G, 1.8) + ci(5, 25, 1.6, B, 'none', 0) + plus(25, 8, O, 6)),
  'cam-turn-setup': svg(camBar('M3,13H20V11H26V21H20V19H3Z') + ci(23, 16, 1.6, B, 'none', 0) + plus(25, 7, O, 5.5)),
  'cam-face': svg(camBlk(3, 18, 26, 9) + camPath('M4,16.5H28') + camPath('M4,13.5H28', 1.2).replace(`stroke="${O}"`, `stroke="${O}" stroke-opacity=".55"`) + rc(9, 3, 9, 7, M, K, 1.1, 1) + rc(12, 10, 3, 3, D, K, 1)),
  'cam-adaptive': svg(camBlk(3, 19, 26, 8) + camPath('M7,17C9,12 13,12 14,15C15,18 18,18 19,15C20,12 24,12 25,15') + camMill(16, 3, 9)),
  'cam-pocket': svg(pa('M3,14H29V27H3Z', L, K, 1.2) + rc(8, 14, 16, 7, PAPER, K, 1.1) + camPath('M11,17.5H21') + camPath('M10,15.6H22V19.4H10Z', 1.2) + camMill(16, 2, 10)),
  'cam-contour': svg(rc(7, 13, 16, 13, L, K, 1.2, 1) + camPath('M5,11H25V28H5Z', 1.7) + camMill(25, 1, 9)),
  'cam-slot': svg(camBlk(3, 16, 26, 11) + rc(7, 16, 18, 4, PAPER, K, 1.1, 2) + camPath('M9,18H23') + camMill(23, 3, 11)),
  'cam-trace': svg(camBlk(3, 18, 26, 9) + camPath('M5,18L11,14L17,18L23,14L27,16') + pg([[21, 4], [25, 4], [23, 11]], M, K, 1.1) + rc(21, 1, 4, 3, M, K, 1)),
  'cam-thread': svg(rc(5, 14, 22, 14, L, K, 1.2, 1) + rc(12, 14, 8, 14, PAPER, K, 1.1) + camPath('M12,26L20,23M12,22L20,19M12,18L20,15', 1.5) + rc(14.5, 3, 3, 9, M, K, 1.1) + pg([[13, 12], [19, 12], [16, 15]], D, K, 1)),
  'cam-bore': svg(camBlk(3, 15, 26, 12) + rc(9, 15, 14, 12, PAPER, K, 1.1) + camPath('M10,24C13,25.5 19,25.5 22,24M10,20C13,21.5 19,21.5 22,20') + camMill(16, 2, 11)),
  'cam-chamfer': svg(pa('M3,15H11L14,18V27H3Z', L, K, 1.2) + pa('M29,15H21L18,18V27H29Z', L, K, 1.2) + camPath('M11,15L14,18M21,15L18,18') + pg([[12, 6], [20, 6], [16, 13]], M, K, 1.1) + rc(14, 2, 4, 4, M, K, 1)),
  'cam-drill': svg(camBlk(3, 19, 26, 8) + rc(9, 19, 3, 8, PAPER, K, 1) + rc(20, 19, 3, 8, PAPER, K, 1) + pa('M14.5,3H17.5V14L16,17L14.5,14Z', M, K, 1.1) + ln(14.5, 7, 17.5, 10, K, 0.8) + ar(16, 18, 16, 23, O, 1.8, 3.6)),
  'cam-adaptive3d': svg(pa('M3,27V20C8,14 12,22 17,16C21,12 25,17 29,15V27Z', L, K, 1.2) + camPath('M6,15C8,11 11,16 13,13C15,10 18,14 20,11') + camMill(23, 2, 9)),
  'cam-pocket3d': svg(pa('M3,27V20C8,14 12,22 17,16C21,12 25,17 29,15V27Z', L, K, 1.2) + camPath('M5,15H27M5,12H27', 1.4) + camMill(16, 1, 9)),
  'cam-parallel': svg(pa('M3,27V20C8,13 14,13 18,17C22,21 26,18 29,16V27Z', L, K, 1.2) + camPath('M5,18L8,15L11,14L14,14.5L17,16L20,18.5L23,18.5L26,17L28,16', 1.6) + pa('M7,11V7.5C7,4 12,4 12,7.5V11Z', M, K, 1.1)),
  'cam-waterline': svg(pa('M8,27C8,17 12,8 16,8C20,8 24,17 24,27Z', L, K, 1.2) + camPath('M9.3,21H22.7M11,15H21M13.3,10.5H18.7', 1.5)),
  'cam-scallop': svg(pa('M4,26C4,14 10,6 16,6C22,6 28,14 28,26Z', L, K, 1.2) + camPath('M8,25C8,15 12,10 16,10C20,10 24,15 24,25', 1.5) + camPath('M12,25C12,18 14,14 16,14C18,14 20,18 20,25', 1.5)),
  'cam-tface': svg(camBar() + camPath('M29,7V25', 1.7) + camInsert(29, 7)),
  'cam-trough': svg(camBar('M3,10H29V22H3Z') + camPath('M27,8H6M27,24H6', 1.5) + camInsert(6, 8)),
  'cam-tfinish': svg(camBar('M3,11H18L22,9H29V23H22L18,21H3Z') + camPath('M29,8H22L18,10H5', 1.6) + camInsert(5, 10)),
  'cam-tgroove': svg(camBar('M3,10H13V13H18V10H29V22H18V19H13V22H3Z') + rc(14, 2, 3, 10, BT, B, 1.2) + camPath('M15.5,12.6V9', 1.5)),
  'cam-tthread': svg(camBar('M3,10H29V22H3Z') + camPath('M6,10L8,8L10,10L12,8L14,10L16,8L18,10L20,8L22,10', 1.4) + pg([[23, 3], [27, 3], [25, 8]], BT, B, 1.2)),
  'cam-tdrill': svg(camBar('M3,9H29V23H3Z') + rc(18, 14, 11, 4, PAPER, K, 1) + pa('M5,14.5H15L17,16L15,17.5H5Z', M, K, 1.1) + ar(17, 16, 22, 16, O, 1.6, 3.4)),
  'cam-tpart': svg(camBar('M3,10H14V12H17V10H29V22H17V20H14V22H3Z') + rc(14, 2, 3, 18, BT, B, 1.2) + ln(15.5, 21, 15.5, 30, O, 1.6, DASH)),
  'cam-generate': svg(camBlk(3, 20, 26, 7) + camPath('M6,18H12V15H20V18H26') + arcAr(16, 9, 5.5, 200, -40, B, 1.8, 3.6)),
  'cam-simulate': svg(pa('M3,27V20H11V23H21V20H29V27Z', L, K, 1.2) + camMill(16, 6, 10) + pg([[3, 4], [3, 12], [9, 8]], G, 'none', 0)),
  'cam-post': svg(page(5, 3, 20, 26, 6) + `<text x="15" y="16" font-size="7" font-family="Segoe UI,Arial,sans-serif" font-weight="700" fill="${K}" text-anchor="middle">G01</text>` + ln(9, 20, 21, 20, S, 1.3) + ln(9, 24, 17, 24, S, 1.3) + ar(21, 26, 29, 26, O, 1.8, 3.6)),
  'cam-sheet': svg(page(4, 3, 24, 26, 6) + rc(8, 8, 9, 6, L, K, 1) + camPath('M9,10H16', 1.2) + ln(19, 9, 24, 9, S, 1.2) + ln(19, 12, 24, 12, S, 1.2) + ln(8, 18, 24, 18, S, 1.2) + ln(8, 21.5, 24, 21.5, S, 1.2) + ln(8, 25, 18, 25, S, 1.2)),
  'cam-tools': svg(camMill(7, 4, 18, 4) + pa('M14.5,4H18.5V18L16.5,22L14.5,18Z', M, K, 1.1) + pa('M23,4H27V18C27,21 23,21 23,18Z', M, K, 1.1) + ln(3, 27, 29, 27, K, 1.4)),
});
// --- end c121c ---

const GLYPH_NAMES = [
  'eye', 'eye-off', 'lightbulb', 'lightbulb-off', 'folder', 'folder-open', 'body', 'bodies', 'component', 'origin',
  'plane', 'axis-glyph', 'point-glyph', 'sketch-node', 'named-view', 'doc-settings', 'units', 'chevron-down',
  'chevron-right', 'chevron-left', 'chevron-up', 'caret-down', 'tl-first', 'tl-prev', 'tl-play', 'tl-pause', 'tl-next', 'tl-last',
  'tl-marker', 'gear', 'search', 'check', 'close', 'plus', 'minus', 'warning', 'error', 'info', 'pin', 'unpin', 'star', 'star-off', 'more',
  'help', 'user', 'lock', 'unlock', 'edit', 'copy', 'paste', 'trash', 'link', 'unlink', 'menu', 'dots-vertical', 'anchor-mark',
  'face-glyph', 'edge-glyph', 'vertex-glyph', 'app-jdcad', 'app-jductcam', 'app-takeoff', 'app-jdpdf', 'app-jdvector',
];

// --- c117s --- SIMULATION's new studies: pressure, heat, mesh, contacts, the shape's regions, settings, the results'
// temperature, heat flux and modes, Animate, Probe, Compare, Export Shape
Object.assign(ICONS, {
  'sim-pressure': svg(rc(4, 21, 24, 4, M, K, 1.1) + simDown(8, 5, 19.5) + simDown(16, 5, 19.5) + simDown(24, 5, 19.5) + ln(5, 5, 27, 5, Y, 1.4)),
  'sim-heat': svg(rc(12.5, 3, 7, 19, PAPER, K, 1.1, 3.5) + rc(14.6, 9, 2.8, 14, R, 'none', 0) + ci(16, 25, 4.6, R, K, 1.1) + ln(20.5, 8, 23, 8, S, 1.1) + ln(20.5, 12, 23, 12, S, 1.1) + ln(20.5, 16, 23, 16, S, 1.1)),
  'sim-temp': svg(rc(12.5, 3, 7, 19, PAPER, K, 1.1, 3.5) + rc(14.6, 13, 2.8, 10, R, 'none', 0) + ci(16, 25, 4.6, R, K, 1.1) + band(22, 6, 6, B) + band(22, 12, 6, Y) + band(22, 18, 6, R)),
  'sim-flux': svg(rc(5, 9, 22, 14, M, K, 1.1) + ar(2, 13, 29, 13, O, 1.8, 3.6) + ar(2, 19, 29, 19, O, 1.8, 3.6)),
  'sim-mesh': svg(pg([[4, 26], [16, 5], [28, 26]], L, K, 1.2) + pl([[10, 15.5], [22, 15.5], [16, 26], [10, 15.5]], S, 1.1) + ln(4, 26, 28, 26, K, 1.2)),
  'sim-contact': svg(rc(3, 9, 13, 15, M, K, 1.1) + rc(16, 9, 13, 15, D, K, 1.1) + ln(16, 5, 16, 28, B, 2.2)),
  'sim-preserve': svg(rc(4, 12, 24, 15, M, K, 1.1) + rc(7, 15, 9, 9, GT, G, 1.6) + ci(11.5, 19.5, 2.2, W, G, 1.2) + pa('M20,8Q24,3 28,8', 'none', G, 1.6)),
  'sim-obstacle': svg(rc(5, 6, 22, 20, 'none', R, 1.6, 2, DASH) + ln(9, 10, 23, 22, R, 1.8) + ln(23, 10, 9, 22, R, 1.8)),
  'sim-symmetry': svg(pg([[4, 25], [4, 9], [13, 13], [13, 25]], M, K, 1.1) + pg([[28, 25], [28, 9], [19, 13], [19, 25]], M, K, 1.1) + ln(16, 3, 16, 29, B, 1.6, DASH)),
  'sim-shape': svg(pa('M4,26C4,13 10,7 13,14L16,20L19,14C22,7 28,13 28,26Z', M, K, 1.2) + ci(9, 23, 2, W, K, 0.9) + ci(23, 23, 2, W, K, 0.9)),
  'sim-settings': svg(page(5, 3, 22, 26, 6) + ln(9, 11, 23, 11, S, 1.3) + ci(13, 11, 2.2, B, K, 1) + ln(9, 17, 23, 17, S, 1.3) + ci(19, 17, 2.2, B, K, 1) + ln(9, 23, 23, 23, S, 1.3) + ci(15, 23, 2.2, B, K, 1)),
  'sim-mode': svg(rc(3, 22, 4, 6, D, K, 1) + pa('M5,22C11,4 21,4 27,13', 'none', B, 2) + pa('M5,22C11,12 21,12 27,20', 'none', S, 1.2, DASH)),
  'sim-animate': svg(pa('M3,20C8,8 13,8 17,16', 'none', B, 1.8) + pg([[19, 8], [29, 15], [19, 22]], G, K, 1.1)),
  'sim-probe': svg(rc(3, 22, 26, 5, M, K, 1.1) + pa('M16,22L12,15L20,15Z', Y, K, 1) + rc(8, 4, 16, 11, PAPER, K, 1.1, 2) + ln(11, 9.5, 21, 9.5, S, 1.4)),
  'sim-compare': svg(rc(3, 6, 12, 20, 'none', K, 1.2) + rc(17, 6, 12, 20, 'none', K, 1.2) + band(5, 12, 8, G) + band(5, 17, 8, Y) + band(19, 12, 8, Y) + band(19, 17, 8, R)),
  'sim-promote': svg(pa('M3,28C3,17 8,12 11,18L13,22L15,18C18,12 23,17 23,28Z', M, K, 1.1) + ar(19, 13, 29, 3, O, 1.8, 3.6)),
});
// --- end c117s ---
// --- 0.113.0 c117g --- GENERATIVE DESIGN: the workspace, its study, design space, load cases, criteria, generate,
// explore and export (organic branches between two kept pads; the icon set's palette)
const genBranch = 'M6,26C6,18 11,16 14,12C16,9 15,6 16,5C17,6 16,9 18,12C21,16 26,18 26,26';
Object.assign(ICONS, {
  generative: svg(rc(3, 25, 26, 4, M, K, 1.1) + pa(genBranch, 'none', B, 2.2) + pa('M11,25C11,20 13,18 16,16C19,18 21,20 21,25', 'none', B, 1.6) + rc(12, 2, 8, 4, G, K, 1)),
  'gen-study': svg(page(5, 3, 22, 26, 6) + pa('M9,24C9,18 12,17 14,14C15,12 15,10 16,9C17,10 17,12 18,14C20,17 23,18 23,24', 'none', B, 1.8)),
  'gen-preserve': svg(rc(3, 20, 11, 8, GT, G, 1.6) + rc(18, 4, 11, 8, GT, G, 1.6) + pa('M8,20C8,14 22,18 23,12', 'none', S, 1.2, DASH)),
  'gen-obstacle': svg(rc(5, 5, 22, 22, 'none', R, 1.6, 2, DASH) + ci(16, 16, 6, 'none', R, 1.6) + ln(11.8, 20.2, 20.2, 11.8, R, 1.6)),
  'gen-start': svg(rc(4, 6, 24, 20, 'none', B, 1.4, 2, DASH) + pa('M8,22C8,15 12,13 16,11C20,13 24,15 24,22Z', M, K, 1.1)),
  'gen-case': svg(page(5, 3, 22, 26, 6) + ar(16, 8, 16, 18, Y, 1.8, 3.4) + rc(9, 20, 14, 4, M, K, 1)),
  'gen-moment': svg(ci(16, 16, 3, M, K, 1.1) + pa(arcD(16, 16, 10, 200, 520), 'none', O, 1.8) + pg([[24, 4], [28, 11], [21, 11]], O, O, 1)),
  'gen-gravity': svg(rc(9, 4, 14, 10, M, K, 1.1) + ar(16, 15, 16, 28, B, 1.8, 3.6) + ln(10, 28, 22, 28, K, 1.2)),
  'gen-objectives': svg(ci(16, 16, 11, 'none', K, 1.2) + ci(16, 16, 6.5, 'none', B, 1.4) + ci(16, 16, 2.2, R, R, 1) + ln(27, 5, 18, 14, K, 1.3)),
  'gen-mfg': svg(rc(4, 22, 24, 6, M, K, 1.1) + pg([[12, 4], [20, 4], [18, 13], [14, 13]], D, K, 1.1) + ln(16, 13, 16, 20, O, 1.8) + ln(12, 20, 20, 20, O, 1.4)),
  'gen-materials': svg(rc(4, 14, 11, 13, M, K, 1.1) + rc(17, 14, 11, 13, D, K, 1.1) + pa(genBranch.replace('M6,26', 'M9,14').replace('26,26', '23,14').replace(/C6,18 11,16 14,12C16,9 15,6 16,5C17,6 16,9 18,12C21,16 26,18/, 'C9,9 12,8 14,6C15,4 15,3 16,2C17,3 17,4 18,6C20,8 23,9'), 'none', B, 1.6)),
  'gen-generate': svg(pa(genBranch, 'none', B, 2.2) + rc(3, 25, 26, 4, M, K, 1.1) + pg([[20, 4], [29, 9], [20, 14]], G, K, 1)),
  'gen-explore': svg(rc(3, 4, 12, 11, M, K, 1) + rc(17, 4, 12, 11, M, K, 1) + rc(3, 17, 12, 11, M, K, 1) + rc(17, 17, 12, 11, PAPER, B, 1.6) + pa('M6,13C6,9 9,9 9,7C9,9 12,9 12,13', 'none', B, 1.2) + pa('M20,26C20,22 23,22 23,20C23,22 26,22 26,26', 'none', B, 1.2)),
  'gen-export': svg(pa('M3,28C3,18 7,16 9,12C10,10 10,8 11,7C12,8 12,10 13,12C15,16 19,18 19,28Z', M, K, 1.1) + ar(19, 13, 29, 3, O, 1.8, 3.6)),
  'gen-settings': svg(page(5, 3, 22, 26, 6) + ln(9, 11, 23, 11, S, 1.3) + ci(13, 11, 2.2, B, K, 1) + ln(9, 17, 23, 17, S, 1.3) + ci(19, 17, 2.2, B, K, 1) + pa('M9,25C11,22 13,22 16,23C19,24 21,24 23,22', 'none', B, 1.4)),
  'tl-generative': svg(pa(genBranch, 'none', B, 2.2) + rc(3, 25, 26, 4, M, K, 1.1)),
});
// --- end 0.113.0 c117g ---
const PLACEHOLDER = svg(rc(5, 5, 22, 22, 'none', S, 1.6, 3, DASH) + ln(10, 22, 22, 10, S, 1.4) + ci(16, 16, 2, S, 'none', 0));

// --- 0.113.0 c119t --- FORM: the cage over a smooth shape (blue), what each tool does to it (orange: added / moved)
{
  // a smooth blob with its control cage round it
  const blob = 'M7,21C4,15 9,7 16,7C23,7 28,13 26,20C24,26 11,27 7,21Z';
  const cage = (x = '') => pl([[4, 8], [16, 3], [29, 9], [28, 24], [16, 29], [4, 24], [4, 8]], S, 1.1, DASH + x) + ln(16, 3, 16, 29, S, 0.9, DASH) + ln(4, 16, 28.5, 16.5, S, 0.9, DASH);
  const body = (f = BT) => pa(blob, f, B, 1.6);
  const mk = (inner) => svg(body() + inner);
  Object.assign(ICONS, {
    'form-create': svg(body() + cage() + dt(4, 8) + dt(16, 3) + dt(29, 9) + dt(28, 24) + dt(16, 29) + dt(4, 24)),
    'form-finish': svg(body(GT) + pa('M9,16L14,21L24,10', 'none', G, 2.6)),
    'form-box': svg(pg([[16, 4], [28, 10], [28, 22], [16, 28], [4, 22], [4, 10]], BT, S, 1.1, DASH) + pa('M8,12C8,8 24,8 24,12L24,20C24,24 8,24 8,20Z', L, B, 1.6) + dt(16, 4) + dt(28, 10) + dt(4, 22)),
    'form-plane': svg(pg([[3, 18], [16, 11], [29, 18], [16, 25]], BT, B, 1.6) + ln(9.5, 14.5, 22.5, 21.5, S, 0.9, DASH) + ln(22.5, 14.5, 9.5, 21.5, S, 0.9, DASH) + dt(3, 18) + dt(16, 11) + dt(29, 18) + dt(16, 25)),
    'form-cylinder': svg(pa('M7,9L7,23C7,27 25,27 25,23L25,9', BT, B, 1.6) + el(16, 9, 9, 3.6, L, B, 1.6) + pl([[4, 7], [4, 25], [28, 25], [28, 7]], S, 1, DASH) + dt(4, 7) + dt(28, 7) + dt(4, 25) + dt(28, 25)),
    'form-sphere': svg(ci(16, 16, 10, BT, B, 1.6) + el(16, 16, 10, 3.6, 'none', S, 1, DASH) + el(16, 16, 3.6, 10, 'none', S, 1, DASH) + dt(16, 6) + dt(16, 26) + dt(26, 16) + dt(6, 16)),
    'form-torus': svg(el(16, 16, 12, 8, BT, B, 1.6) + el(16, 15, 5, 2.6, PAPER, B, 1.3) + el(16, 16, 14, 10, 'none', S, 1, DASH) + dt(2, 16) + dt(30, 16) + dt(16, 6) + dt(16, 26)),
    'form-quadball': svg(ci(16, 16, 10, BT, B, 1.6) + rc(6, 6, 20, 20, 'none', S, 1, 0, DASH) + ln(16, 6, 16, 26, S, 0.9, DASH) + ln(6, 16, 26, 16, S, 0.9, DASH) + dt(6, 6) + dt(26, 6) + dt(26, 26) + dt(6, 26)),
    'form-face': svg(pg([[5, 22], [14, 8], [27, 11], [24, 25]], OT, O, 1.6) + dt(5, 22) + dt(14, 8) + dt(27, 11) + sq(24, 25)),
    'form-extrude': svg(pa('M4,24C10,20 18,28 28,22', 'none', B, 2) + pa('M4,24L4,12C10,8 18,16 28,10L28,22', OT, O, 1.4) + ln(10, 10, 10, 4, O, 1.3) + pa('M7.6,6.4L10,3.6L12.4,6.4', 'none', O, 1.3)),
    'form-revolve': svg(ln(16, 3, 16, 29, S, 1.1, DASH) + pa('M16,6C26,8 26,24 16,26', 'none', B, 2) + pa('M16,6C6,8 6,24 16,26', OT, O, 1.4)),
    'form-sweep': svg(pa('M5,26C5,14 14,8 27,8', 'none', S, 1.2, DASH) + pa('M2,26C2,12 13,4 27,4L27,12C17,12 8,16 8,26Z', OT, O, 1.4) + ci(5, 26, 3, BT, B, 1.4)),
    'form-loft': svg(el(16, 25, 10, 3.5, 'none', B, 1.8) + el(16, 8, 6, 2.4, 'none', B, 1.8) + pa('M6,25L10,8M26,25L22,8', 'none', O, 1.4) + pa('M6,25C10,30 22,30 26,25L22,8C19,10 13,10 10,8Z', OT, 'none', 0)),
    'form-edit': mk(cage() + ar(16, 16, 16, 4, O, 1.6, 3.4) + ar(16, 16, 27, 21, O, 1.6, 3.4) + dt(16, 16)),
    'form-insert-edge': mk(ln(16, 7, 16, 26, S, 1, DASH) + pa('M11,7.5C9,13 9,20 11,25.5', 'none', O, 2)),
    'form-subdivide': svg(rc(5, 5, 22, 22, BT, B, 1.6) + ln(16, 5, 16, 27, O, 1.6) + ln(5, 16, 27, 16, O, 1.6) + dt(16, 16)),
    'form-insert-point': mk(ln(9, 9, 24, 24, O, 1.6) + dt(9, 9) + dt(24, 24) + ci(16.5, 16.5, 2.6, O, W, 1.2)),
    'form-bridge': svg(rc(3, 6, 8, 20, BT, B, 1.4) + rc(21, 6, 8, 20, BT, B, 1.4) + pg([[11, 9], [21, 9], [21, 23], [11, 23]], OT, O, 1.4)),
    'form-fill-hole': svg(body() + el(16, 16, 6, 4.5, OT, O, 1.6) + dt(16, 16)),
    'form-weld': svg(pl([[4, 26], [13, 16], [4, 6]], B, 1.8) + pl([[28, 26], [19, 16], [28, 6]], B, 1.8) + pa('M13,16L19,16', 'none', O, 2) + ci(16, 16, 2.8, O, W, 1.3)),
    'form-unweld': svg(pl([[4, 26], [12, 16], [4, 6]], B, 1.8) + pl([[28, 26], [20, 16], [28, 6]], B, 1.8) + dt(12, 16) + dt(20, 16) + ln(16, 9, 16, 23, O, 1.2, DASH)),
    'form-crease': svg(pa('M3,22C9,22 12,8 16,8C20,8 23,22 29,22', 'none', S, 1.2, DASH) + pl([[3, 22], [16, 7], [29, 22]], B, 2.2) + dt(16, 7)),
    'form-uncrease': svg(pl([[3, 22], [16, 7], [29, 22]], S, 1.2, DASH) + pa('M3,22C9,22 12,8 16,8C20,8 23,22 29,22', 'none', B, 2.2)),
    'form-bevel': svg(pa('M3,26L3,12L12,4L28,4', 'none', B, 2) + pa('M3,12L12,4', 'none', O, 3.2) + ln(3, 9, 9, 3.5, O, 1, DASH)),
    'form-slide': mk(ln(10, 7, 10, 26, S, 1, DASH) + ln(17, 7, 17, 26, O, 2) + ar(17, 16, 24, 16, O, 1.4, 3)),
    'form-pull': svg(rc(3, 22, 26, 6, M, K, 1.2) + pa('M6,12C10,6 22,6 26,12', 'none', B, 2) + ar(10, 12, 10, 21, O, 1.4, 3) + ar(22, 12, 22, 21, O, 1.4, 3)),
    'form-flatten': svg(pa('M4,20C9,10 14,24 20,14C23,9 26,12 28,14', 'none', S, 1.2, DASH) + ln(4, 18, 28, 18, B, 2.2) + ar(16, 8, 16, 16, O, 1.3, 3)),
    'form-match': svg(pa('M4,26C10,10 20,22 28,6', 'none', O, 2.2) + pa('M4,18C10,10 20,16 28,10', 'none', B, 1.6, DASH) + dt(4, 26) + dt(28, 6)),
    'form-interpolate': svg(pa('M3,24C8,6 24,6 29,24', 'none', B, 2) + dt(3, 24) + ci(9, 13, 2.6, O, W, 1.3) + ci(16, 10.5, 2.6, O, W, 1.3) + ci(23, 13, 2.6, O, W, 1.3)),
    'form-thicken': svg(pa('M3,14C10,6 22,6 29,14', 'none', B, 2) + pa('M3,14L3,20C10,12 22,12 29,20L29,14', OT, O, 1.4)),
    'form-freeze': mk(ci(16, 16, 4, O, W, 1.5) + ln(16, 9, 16, 23, O, 1.2) + ln(10, 12.5, 22, 19.5, O, 1.2) + ln(10, 19.5, 22, 12.5, O, 1.2)),
    'form-unfreeze': mk(ci(16, 16, 4, B, W, 1.5) + ln(9, 23, 23, 9, R, 1.6)),
    'form-mirror': svg(ln(16, 3, 16, 29, S, 1.3, DASH) + pa('M14,7C5,7 5,25 14,25Z', BT, B, 1.6) + pa('M18,7C27,7 27,25 18,25Z', 'none', O, 1.4, DASH)),
    'form-mirror-dup': svg(ln(16, 3, 16, 29, S, 1.3, DASH) + pa('M14,7C5,7 5,25 14,25Z', BT, B, 1.6) + pa('M18,7C27,7 27,25 18,25Z', OT, O, 1.6)),
    'form-circular': svg(ci(16, 16, 2, S, S, 1) + [0, 90, 180, 270].map((a) => grp(pa('M13,4C13,9 19,9 19,4Z', a ? 'none' : BT, a ? O : B, 1.4, a ? DASH : ''), `rotate(${a} 16 16)`)).join('')),
    'form-circular-dup': svg(ci(16, 16, 2, S, S, 1) + [0, 90, 180, 270].map((a) => grp(pa('M13,4C13,9 19,9 19,4Z', a ? OT : BT, a ? O : B, 1.4), `rotate(${a} 16 16)`)).join('')),
    'form-sym-clear': svg(ln(16, 3, 16, 29, S, 1.3, DASH) + pa('M14,7C5,7 5,25 14,25Z', BT, B, 1.6) + ln(20, 10, 28, 22, R, 1.8) + ln(28, 10, 20, 22, R, 1.8)),
    'form-display': svg(body() + cage() + rc(19, 19, 10, 10, PAPER, K, 1.1, 1.5) + ln(21, 22, 27, 22, K, 1.1) + ln(21, 25.5, 27, 25.5, K, 1.1)),
    'form-repair': svg(body() + pa('M18,24L27,15M25,13C27,11 30,12 29,15L27,15L25,13Z', 'none', O, 1.8)),
    'form-uniform': svg(pa('M3,22C9,8 23,8 29,22', 'none', B, 2) + [6, 11, 16, 21, 26].map((x) => dt(x, x === 16 ? 11.5 : x === 11 || x === 21 ? 13 : 17.5)).join('')),
    'form-quads': svg(pg([[5, 26], [5, 6], [27, 26]], BT, B, 1.4) + pg([[5, 6], [27, 6], [27, 26]], BT, B, 1.4) + ln(5, 6, 27, 26, R, 1.4, DASH) + rc(4, 5, 24, 22, 'none', O, 1.8)),
    'form-accuracy': svg(body() + pa('M7,21L11,10L15,18L20,8L26,20', 'none', O, 1.4)),
    'form-sel-loop': svg(el(16, 16, 12, 7, 'none', B, 2.2) + el(16, 16, 6, 3.4, 'none', S, 1, DASH) + dt(4, 16) + dt(28, 16)),
    'form-sel-ring': svg([7, 12, 17, 22, 27].map((x) => ln(x, 8, x - 2, 24, x === 17 ? B : S, x === 17 ? 2.2 : 1.6)).join('') + pa('M5,8L27,8M3,24L25,24', 'none', S, 0.9, DASH)),
    'form-sel-grow': svg(rc(12, 12, 8, 8, BT, B, 1.8) + rc(5, 5, 22, 22, 'none', O, 1.4, 0, DASH) + ar(16, 12, 16, 6, O, 1.2, 2.4)),
    'form-sel-shrink': svg(rc(5, 5, 22, 22, BT, B, 1.8) + rc(12, 12, 8, 8, 'none', O, 1.4, 0, DASH) + ar(16, 6, 16, 11, O, 1.2, 2.4)),
    'form-sel-all': svg(body(BT) + cage() + rc(2, 2, 28, 28, 'none', B, 1.2, 2, DASH)),
    'form-sel-filter': svg(pa('M4,6L28,6L19,17L19,26L13,28L13,17Z', BT, B, 1.6)),
    'tl-form': svg(body() + cage()),
  });
}
// --- end 0.113.0 c119t ---
export { ICONS };
export const GLYPHS = new Set(GLYPH_NAMES);

/**
 * Returns the icon as an SVG string with class="ico <cls>" on the root element.
 * Unknown names yield a neutral placeholder square (never throws).
 */
export function icon(name, cls = '') {
  const s = Object.prototype.hasOwnProperty.call(ICONS, name) ? ICONS[name] : PLACEHOLDER;
  const c = ('ico ' + String(cls == null ? '' : cls).replace(/["<>&]/g, '')).trim();
  return s.replace('<svg', `<svg class="${c}"`);
}
