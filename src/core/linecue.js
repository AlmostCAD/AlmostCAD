// linecue.js - the cue for a line being drawn, the same in every program of the suite (0.108.0).
//
// While a line runs from a to the pointer b:
//   - level or plumb, it takes the X or Y axis colour (red / green, the axes' own colours), a dashed line of that colour runs on
//     past the pointer to the edge of the view, and the Horizontal / Vertical symbol sits beside it, a third of the way along
//     (where the values never cover it: on the dimension's side of a line level with the reference, else on the arc's side);
//   - perpendicular to the line before it, the Perpendicular symbol sits in the corner; parallel to it, the Parallel one beside it;
//   - where the tool shows a length and an angle, they sit on a length dimension beside the line and on an angle arc from the
//     reference direction to the line: the arc the shorter way, its radius the line's length, its value 0 to 180, the
//     dimension on the side away from the arc. A typed angle goes on the side the pointer is on (typedDirection).
//
// Pure: plain [x, y] points in the caller's own 2D frame (sketch U / V, plan X / Y, paper inches, page pixels): no DOM, no THREE,
// no imports. Sizes on the screen (dashes, offsets, arrowheads, the symbol) are pixels, turned into the frame's units with
// `unitsPerPx`. `yDown: true` for a frame whose Y runs down the screen (paper, page pixels): counter-clockwise, the side the
// pointer is on and the dimension's side are then as the person sees them.
//
//   const e = easeLevelPlumb(a, b, unitsPerPx)            -> { b, kind: 'level' | 'plumb' } | null   (nothing else snapped)
//   const cue = lineCue(a, e?.b || b, { kind: e?.kind, unitsPerPx, view, dims: true })
//   cue.tint ('#e0533f' | '#3aa655' | null)  cue.lines [{ pts, role, color?, dash? }]  cue.glyph { kind, at }
//   cue.length { at, value, along }  cue.angle { at, value, side }       (where the length and angle boxes or words go)
//   cueSvg(cue, { k, ink })   the lines and the symbol as SVG, for the sheet and the PDF page
//
// AlmostPDF carries a word-for-word copy (JDPDF src/core/linecue.js); AlmostCAD's test/linecue.test.mjs fails when they differ.

/** The X and Y axis colours (AlmostCAD's AXIS_COLORS and --red / --green): a level line is red, a plumb one green. */
export const CUE_COLORS = Object.freeze({ level: '#e0533f', plumb: '#3aa655' });

/** Sizes on the screen, in pixels. */
export const CUE_PX = Object.freeze({
  tol: 10,        // a pointer this close to level / plumb (off the line, at the pointer) is eased onto it
  maxDeg: 12,     // ... and never more than this many degrees off it (a short line)
  minEase: 12,    // a line shorter than this is not eased
  minLen: 24,     // a line shorter than this has no symbol, arc or dimension (only its colour and the run-on)
  minGlyph: 56,   // ... and with its length and angle shown, no symbol below this (their boxes would cover it)
  dimOffset: 52,  // the length dimension's distance from the line
  extGap: 4,      // the extension lines' gap from the line's ends
  extOver: 6,     // ... and how far they run past the dimension line
  arrow: 8,       // arrowhead length
  glyph: 14,      // the symbol's distance from the line
  chip: 16,       // the symbol's chip, square
  dash: 6,        // the run-on's dashes
  gap: 4,
  run: 2400,      // the run-on's length when the view's edge is not known
});

/** The symbol for each kind, and AlmostCAD's icon of it (src/ui/icons.js; the same drawings are in GLYPH_SVG below). */
export const CUE_GLYPHS = Object.freeze({ level: 'horizontal', plumb: 'vertical', perp: 'perpendicular', par: 'parallel' });
export const GLYPH_ICONS = Object.freeze({ horizontal: 'c-horizontal', vertical: 'c-vertical', perpendicular: 'c-perpendicular', parallel: 'c-parallel' });

const DEG = Math.PI / 180;
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const mul = (v, s) => [v[0] * s, v[1] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const len = (v) => Math.hypot(v[0], v[1]);
const unit = (v) => { const l = len(v); return l > 0 ? [v[0] / l, v[1] / l] : [0, 0]; };
const rotv = (v, t) => { const c = Math.cos(t), s = Math.sin(t); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]; };
const flipY = (p) => [p[0], -p[1]];
const same = (p) => p;

/**
 * b eased onto level or plumb through a: within `tolPx` of the line through a (measured at the
 * pointer) and within `maxDeg` of it, the nearer of the two. Only for a segment longer than `minEasePx`.
 * @returns {{ b: number[], kind: 'level' | 'plumb' } | null}
 */
export function easeLevelPlumb(a, b, unitsPerPx, { tolPx = CUE_PX.tol, maxDeg = CUE_PX.maxDeg, minEasePx = CUE_PX.minEase } = {}) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = Math.hypot(dx, dy);
  if (!(L > 0) || !(unitsPerPx > 0) || L < minEasePx * unitsPerPx) return null;
  const tol = tolPx * unitsPerPx, tan = Math.tan(maxDeg * DEG);
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ay <= ax) return ay < tol && ay <= ax * tan ? { b: [b[0], a[1]], kind: 'level' } : null;
  return ax < tol && ax <= ay * tan ? { b: [a[0], b[1]], kind: 'plumb' } : null;
}

/**
 * b eased perpendicular or parallel (through a) to `dir`, the direction of the line before, within `tolDeg`.
 * @returns {{ b: number[], kind: 'perp' | 'par' } | null}
 */
export function easePerpPar(a, b, dir, { tolDeg = 2 } = {}) {
  const v = sub(b, a), L = len(v), d = unit(dir || [0, 0]);
  if (!(L > 0) || !(len(d) > 0)) return null;
  const s = Math.sin(tolDeg * DEG);
  if (Math.abs(dot(v, d) / L) < s) { const n = [-d[1], d[0]]; return { b: add(a, mul(n, dot(v, n))), kind: 'perp' }; }
  if (Math.abs(cross(d, v) / L) < s) return { b: add(a, mul(d, dot(v, d))), kind: 'par' };
  return null;
}

/** What a segment is: 'level', 'plumb' or null (to within eps of its length). */
export function levelPlumbOf(a, b, eps = 1e-9) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (!(L > 0)) return null;
  if (Math.abs(dy) <= eps * L) return 'level';
  if (Math.abs(dx) <= eps * L) return 'plumb';
  return null;
}

/** How far a ray from p along unit u runs inside box {min, max} (0 when p is outside it). */
function runLength(p, u, bx) {
  if (p[0] < bx.min[0] - 1e-9 || p[0] > bx.max[0] + 1e-9 || p[1] < bx.min[1] - 1e-9 || p[1] > bx.max[1] + 1e-9) return 0;
  let t = Infinity;
  for (const i of [0, 1]) {
    if (u[i] > 1e-12) t = Math.min(t, (bx.max[i] - p[i]) / u[i]);
    else if (u[i] < -1e-12) t = Math.min(t, (bx.min[i] - p[i]) / u[i]);
  }
  return Number.isFinite(t) && t > 0 ? t : 0;
}

/** An arrowhead with its tip at `tip`, pointing along unit `dirOut`: [wing, tip, wing]. */
function arrowAt(tip, dirOut, size) {
  const back = mul(dirOut, -size);
  return [add(tip, rotv(back, 25 * DEG)), tip, add(tip, rotv(back, -25 * DEG))];
}

/**
 * Everything to draw for the line a -> b.
 * @param {number[]} a  the line's start
 * @param {number[]} b  the pointer (already eased / snapped)
 * @param {object} o
 * @param {'level'|'plumb'|'perp'|'par'|null} [o.kind]  what the tool's snapping made of it (null: free)
 * @param {number} [o.unitsPerPx]  frame units per screen pixel
 * @param {{min: number[], max: number[]}} [o.view]  the part of the frame in sight (the run-on stops at its edge)
 * @param {number[]} [o.ref]  the angle's reference direction (the frame's X)
 * @param {number[]} [o.prev]  the direction the line before ran (into a): the Perpendicular symbol sits in that corner
 * @param {boolean} [o.dims]  the length dimension and the angle arc (when the tool shows a length and an angle)
 * @param {boolean} [o.yDown]  the frame's Y runs down the screen
 */
export function lineCue(a, b, { kind = null, unitsPerPx = 1, view = null, ref = [1, 0], prev = null, dims = false, yDown = false } = {}) {
  const f = yDown ? flipY : same; // into "Y up as the person sees it", and back (it is its own inverse)
  const out = { tint: null, lines: [], glyph: null, length: null, angle: null };
  const A = f(a), B = f(b), d = sub(B, A), L = len(d), k = unitsPerPx > 0 ? unitsPerPx : 1;
  if (!(L > 0)) return out;
  const u = mul(d, 1 / L);
  const pts = (arr) => arr.map(f);
  const level = kind === 'level' || kind === 'plumb';
  if (level) {
    out.tint = CUE_COLORS[kind];
    let far = CUE_PX.run * k;
    if (view) {
      const p = f(view.min), q = f(view.max);
      far = runLength(B, u, { min: [Math.min(p[0], q[0]), Math.min(p[1], q[1])], max: [Math.max(p[0], q[0]), Math.max(p[1], q[1])] });
    }
    if (far > 0) out.lines.push({ pts: pts([B, add(B, mul(u, far))]), role: 'run', color: out.tint, dash: true });
  }
  const r = len(ref || [0, 0]) > 0 ? unit(f(ref)) : [1, 0];
  const th = Math.atan2(cross(r, u), dot(r, u)); // (-pi, pi]: counter-clockwise from the reference, as the person sees it
  const side = th < 0 ? -1 : 1;
  // the dimension on the side of the line away from the arc (a level line has none: above it), the symbol on the other
  let away = [-u[1], u[0]];
  if (Math.abs(th) > 1e-9 && cross(u, rotv(r, th / 2)) > 0) away = [u[1], -u[0]];
  const long = L >= CUE_PX.minLen * k;
  if (dims && long) {
    if (Math.abs(th) > 1e-6) {
      const n = Math.max(2, Math.ceil(Math.abs(th) / (4 * DEG)));
      const arc = [];
      for (let i = 0; i <= n; i++) arc.push(add(A, mul(rotv(r, (th * i) / n), L)));
      out.lines.push({ pts: pts([A, add(A, mul(r, L))]), role: 'ref' });
      out.lines.push({ pts: pts(arc), role: 'arc' });
      const sg = Math.sign(th), tan = (t) => rotv(r, t + (sg * Math.PI) / 2);
      out.lines.push({ pts: pts(arrowAt(arc[0], mul(tan(0), -1), CUE_PX.arrow * k)), role: 'arrow' });
      out.lines.push({ pts: pts(arrowAt(arc[n], tan(th), CUE_PX.arrow * k)), role: 'arrow' });
      out.angle = { at: f(add(A, mul(rotv(r, th / 2), L))), value: Math.abs(th) / DEG, side };
    } else {
      out.angle = { at: f(add(add(A, mul(r, L)), mul(away, -CUE_PX.glyph * 1.6 * k))), value: 0, side };
    }
    const off = CUE_PX.dimOffset * k, gap = CUE_PX.extGap * k, over = CUE_PX.extOver * k;
    const a2 = add(A, mul(away, off)), b2 = add(B, mul(away, off));
    out.lines.push({ pts: pts([add(A, mul(away, gap)), add(A, mul(away, off + over))]), role: 'ext' });
    out.lines.push({ pts: pts([add(B, mul(away, gap)), add(B, mul(away, off + over))]), role: 'ext' });
    out.lines.push({ pts: pts([a2, b2]), role: 'dim' });
    out.lines.push({ pts: pts(arrowAt(a2, mul(u, -1), CUE_PX.arrow * k)), role: 'arrow' });
    out.lines.push({ pts: pts(arrowAt(b2, u, CUE_PX.arrow * k)), role: 'arrow' });
    out.length = { at: f(mul(add(a2, b2), 0.5)), value: L, along: f(u) };
  }
  const gk = CUE_GLYPHS[kind];
  if (gk && L >= (dims ? CUE_PX.minGlyph : CUE_PX.minLen) * k) {
    let at;
    if (kind === 'perp' && prev && len(prev) > 0) {
      const into = unit(add(mul(unit(f(prev)), -1), u)); // between the line before (back along it) and this one
      at = add(A, mul(len(into) > 0 ? into : away, CUE_PX.glyph * 1.6 * k));
    } else {
      // a third of the way along. Level with the reference (0 or 180): on the dimension's side, between the line and the
      // length's value (the 0 sits past the end on the other side). Else on the arc's side, inside the arc, short of its value.
      const flat = Math.abs(Math.sin(th)) < 1e-9;
      at = add(add(A, mul(u, L / 3)), mul(away, (flat ? 1 : -1) * CUE_PX.glyph * k));
    }
    out.glyph = { kind: gk, at: f(at) };
  }
  return out;
}

/**
 * The direction of a line whose angle was typed (degrees) in an angle box: from `ref`, on the side the pointer is on
 * (`side` from lineCue: +1 counter-clockwise, -1 clockwise, as the person sees it). A negative angle or one over 180 is
 * taken as typed, counter-clockwise. A unit [x, y] in the caller's frame.
 */
export function typedDirection(deg, side = 1, { ref = [1, 0], yDown = false } = {}) {
  const f = yDown ? flipY : same;
  const r = len(ref || [0, 0]) > 0 ? unit(f(ref)) : [1, 0];
  const t = (deg < 0 || deg > 180 ? deg : side < 0 ? -deg : deg) * DEG;
  return f(rotv(r, t));
}

// The four symbols, AlmostCAD's c-horizontal, c-vertical, c-perpendicular and c-parallel icons (src/ui/icons.js), on their 32 grid.
const SQ = (x, y) => `<rect x="${x - 2}" y="${y - 2}" width="4" height="4" fill="#ffffff" stroke="#2f8fd8" stroke-width="1.4"/>`;
const LN = (x1, y1, x2, y2, c = '#2f8fd8', w = 2.2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
const AR = (pts) => `<polygon points="${pts}" fill="#f08a24" stroke="#f08a24" stroke-width="1"/>`;
export const GLYPH_SVG = Object.freeze({
  horizontal: LN(4, 12, 28, 12) + SQ(4, 12) + SQ(28, 12) + LN(8, 23, 19.6, 23, '#f08a24') + AR('24,23 19.6,25.7 19.6,20.3') + LN(24, 23, 12.4, 23, '#f08a24') + AR('8,23 12.4,20.3 12.4,25.7'),
  vertical: LN(11, 4, 11, 28) + SQ(11, 4) + SQ(11, 28) + LN(23, 8, 23, 19.6, '#f08a24') + AR('23,24 20.3,19.6 25.7,19.6') + LN(23, 24, 23, 12.4, '#f08a24') + AR('23,8 25.7,12.4 20.3,12.4'),
  perpendicular: '<polyline points="7.7,29.2 30.5,21.8" fill="none" stroke="#2f8fd8" stroke-width="2.2"/><polyline points="5,8 11.5,28" fill="none" stroke="#2f8fd8" stroke-width="2.2"/>' +
    '<polyline points="9.9,23.2 14.7,21.7 16.2,26.4" fill="none" stroke="#f08a24" stroke-width="2"/>' + SQ(7.7, 29.2) + SQ(30.5, 21.8) + SQ(5, 8),
  parallel: LN(4, 20, 18, 6) + LN(14, 28, 28, 14) + LN(8, 11.4, 12.6, 16, '#f08a24', 1.9) + LN(9.4, 10, 14, 14.6, '#f08a24', 1.9) + LN(18, 19.4, 22.6, 24, '#f08a24', 1.9) +
    LN(19.4, 18, 24, 22.6, '#f08a24', 1.9) + SQ(4, 20) + SQ(18, 6) + SQ(14, 28) + SQ(28, 14),
});

const rnd = (n) => Math.round(n * 1e4) / 1e4;

/**
 * The cue as SVG for a 2D overlay drawn in the frame's own units with Y down (paper inches, page pixels): `k` = frame
 * units per pixel (strokes, dashes and the symbol are sized in pixels); `ink` = the colour of the arc, reference,
 * extension and dimension lines (the tool's own neutral). The run-on takes the cue's tint. Lines and the symbol in its
 * chip only: the length and the angle (boxes or words) are the caller's, at cue.length.at / cue.angle.at.
 */
export function cueSvg(cue, { k = 1, ink = '#7a8794', chipFill = '#ffffff', chipStroke = '#7a8794' } = {}) {
  const out = [];
  for (const l of cue.lines) {
    const w = (l.role === 'run' ? 1.25 : 1) * k;
    const dash = l.dash ? ` stroke-dasharray="${rnd(CUE_PX.dash * k)} ${rnd(CUE_PX.gap * k)}"` : '';
    out.push(`<polyline class="cue-${l.role}" points="${l.pts.map((p) => `${rnd(p[0])},${rnd(p[1])}`).join(' ')}" fill="none" stroke="${l.color || ink}" stroke-width="${rnd(w)}"${dash} stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  if (cue.glyph) {
    const s = CUE_PX.chip * k, at = cue.glyph.at;
    out.push(`<g class="cue-glyph" data-kind="${cue.glyph.kind}" transform="translate(${rnd(at[0] - s / 2)} ${rnd(at[1] - s / 2)}) scale(${rnd(s / 32)})">` +
      `<rect x="1" y="1" width="30" height="30" rx="6" fill="${chipFill}" stroke="${chipStroke}" stroke-width="2"/>${GLYPH_SVG[cue.glyph.kind]}</g>`);
  }
  return out.join('');
}
