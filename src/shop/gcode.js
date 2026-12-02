// Cutting-program reader, simulator timeline and checks for the shop's plasma / laser tables (a plasma table
// run by its own control software, and any Fanuc-style post). Pure: no DOM, no three.js, no Node-only APIs. Inside this module all
// lengths are INCHES, times SECONDS, feeds INCHES PER MINUTE (a millimetre program is converted while it is read).
//
//   parseGcode(text, opts)       -> {moves, units, feedSet, dialect, warnings, lines}
//   contoursOf(moves)            -> [{id, pierce, moves, start, end, closed, length, points, bbox, area, dir, firstLine, lastLine}]
//   analyzeProgram(parsed, opts) -> {contours, parts, stats, checks, timeline, moves}
//   stateAt(analysis, t)         -> {pos, torch, i, frac, doneCount}
//   pointOnMove(move, f), arcPoints(from, arc, tol)

const TAU = Math.PI * 2;
const MM = 25.4;
const FULL_TOL = 1e-4; // an arc whose end is this near its start is a full circle
const RADIUS_TOL = 0.01; // an I/J arc may have this much radius difference between its start and its end
const CLOSE_TOL = 0.01; // a cut closes when its end is this near its start
const MAX_WARNINGS = 200;
const WORD_RE = /([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g;
const SILENT_LETTERS = new Set(['N', 'O', 'S', 'T', 'D', 'H']); // read, nothing to draw
const SILENT_G = new Set([40, 49, 54, 61, 64, 80, 94, 98, 99]);
const SILENT_M = new Set([0, 1, 6, 9]);

/** G or M number as the shop writes it: G01, M30, Q5. */
const wordText = (letter, v) => letter + ((letter === 'G' || letter === 'M') && Number.isInteger(v) && v >= 0 && v < 10 ? `0${v}` : String(v));

/** A list like ['M03', 'M7'] as a set of numbers. */
const codeSet = (list) => new Set((list || []).map((s) => parseFloat(String(s).replace(/^[A-Za-z]+/, ''))).filter(Number.isFinite));

/** One source line without comments ( ... ) and ; ... — upper case. */
function stripComments(line) {
  let out = '';
  let depth = 0;
  for (const ch of line) {
    if (depth > 0) {
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
    } else if (ch === '(') depth = 1;
    else if (ch === ';') break;
    else out += ch;
  }
  return out.toUpperCase();
}

/** Letter + number words of a comment-free line, and whatever text could not be read. */
function readWords(code) {
  const words = [];
  const rest = code.replace(WORD_RE, (m, letter, num) => {
    words.push({ letter, v: parseFloat(num) });
    return ' ';
  }).replace(/[\s/]+/g, ' ').trim();
  return { words, rest };
}

/** Arc around a known centre, from -> to. The start radius is the radius. null when it has no length. */
function centerArc(from, to, c, cw) {
  const r = Math.hypot(from[0] - c[0], from[1] - c[1]);
  if (r < 1e-9) return null;
  const a0 = Math.atan2(from[1] - c[1], from[0] - c[0]);
  const a1 = Math.atan2(to[1] - c[1], to[0] - c[0]);
  let mag = TAU; // end on the start: a full circle
  if (Math.hypot(to[0] - from[0], to[1] - from[1]) >= FULL_TOL) {
    mag = (((cw ? a0 - a1 : a1 - a0) % TAU) + TAU) % TAU;
    if (mag < 1e-9) return null;
  }
  return { cx: c[0], cy: c[1], r, cw, sweep: cw ? -mag : mag };
}

/** Arc from start to end with a radius word (R < 0 is the arc over 180 degrees). */
function radiusArc(from, to, R, cw) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const chord = Math.hypot(dx, dy);
  const rr = Math.abs(R);
  let h2 = rr * rr - (chord / 2) ** 2;
  let tooSmall = false;
  if (h2 < 0) { // the radius is short of half the chord: read it as a half circle
    tooSmall = chord / 2 - rr > RADIUS_TOL;
    h2 = 0;
  }
  const h = Math.sqrt(h2);
  const side = (cw ? -1 : 1) * (R < 0 ? -1 : 1); // +1: centre on the left of the travel direction
  const c = [(from[0] + to[0]) / 2 - (side * h * dy) / chord, (from[1] + to[1]) / 2 + (side * h * dx) / chord];
  return { arc: centerArc(from, to, c, cw), tooSmall };
}

/**
 * Read a cutting program (a compact production program, a CAM post, or a general Fanuc-style post).
 * Moves are in order, in inches; a millimetre program is converted. Strange text becomes a warning, never an error.
 * @param {string} text The program.
 * @param {{torchOn?: string[], torchOff?: string[]}} [opts] M codes that turn the torch on / off (default M03 M04 M07 / M05 M08).
 * @returns {{moves: object[], units: 'in'|'mm', feedSet: boolean, dialect: 'compact'|'cam'|'generic', warnings: {line: number, text: string}[], lines: number}}
 */
export function parseGcode(text, opts = {}) {
  const o = opts || {};
  const rows = String(text ?? '').split(/\r\n|\r|\n/);
  if (rows[rows.length - 1] === '') rows.pop();
  const onSet = codeSet(o.torchOn || ['M03', 'M04', 'M07']);
  const offSet = codeSet(o.torchOff || ['M05', 'M08']);
  const moves = [];
  const warnings = [];
  const said = new Set();
  const warn = (line, msg, key = msg) => {
    if (said.has(key)) return;
    said.add(key);
    if (warnings.length < MAX_WARNINGS) warnings.push({ line, text: msg });
    else if (warnings.length === MAX_WARNINGS) warnings.push({ line, text: 'More warnings follow: not shown' });
  };
  // modal state of the controller
  const st = { x: 0, y: 0, scale: 1, abs: true, arcAbs: false, motion: null, feed: 0, torch: false, units: null };
  let feedSet = false;
  let ended = false;
  let spaced = false; // words separated by spaces (CAM post) or not (compact)
  let usesR = false;
  let sawG70 = false;
  const torchOff = (line) => {
    if (st.torch) moves.push({ type: 'torchOff', at: [st.x, st.y], line });
    st.torch = false;
  };
  const useUnits = (u, line) => {
    if (st.units === null) st.units = u;
    else if (st.units !== u) warn(line, 'The units change in the middle of the program: read as programmed', 'units-change');
    st.scale = u === 'mm' ? 1 / MM : 1;
  };

  for (let n = 0; n < rows.length; n++) {
    const line = n + 1;
    if (/^\s*%/.test(rows[n])) continue;
    const code = stripComments(rows[n]);
    const { words, rest } = readWords(code);
    if (ended) {
      if (words.length || rest) warn(line, 'Text after the end of the program (M30) was not read');
      if (words.length || rest) break;
      continue;
    }
    if (rest) warn(line, `Could not read "${rest}"`, `rest:${rest}`);
    if (!words.length) continue;
    if (words.length > 1 && /\d\s+[A-Z]/.test(code.trim())) spaced = true;
    // what is in this block
    const gs = [];
    const ms = [];
    const ax = {};
    let unknownG = false;
    for (const w of words) {
      if (w.letter === 'G') gs.push(w.v);
      else if (w.letter === 'M') ms.push(w.v);
      else if ('XYZIJKRFP'.includes(w.letter)) ax[w.letter] = w.v;
      else if (!SILENT_LETTERS.has(w.letter)) warn(line, `Unknown word ${wordText(w.letter, w.v)}: ignored`);
    }
    let dwell = false;
    let motion = null;
    for (const g of gs) { // modal codes: units first, then the rest
      if (g === 20 || g === 70) { useUnits('in', line); if (g === 70) sawG70 = true; }
      else if (g === 21 || g === 71) useUnits('mm', line);
    }
    for (const g of gs) {
      if (g === 0 || g === 1 || g === 2 || g === 3) motion = g;
      else if (g === 4) dwell = true;
      else if (g === 90) st.abs = true;
      else if (g === 91) st.abs = false;
      else if (g === 90.1) st.arcAbs = true;
      else if (g === 91.1) st.arcAbs = false;
      else if (g === 17 || g === 20 || g === 21 || g === 70 || g === 71) continue;
      else if (g === 18 || g === 19) warn(line, `${wordText('G', g)} plane: arcs are read as X/Y anyway`, `G${g}`);
      else if (g === 41 || g === 42) warn(line, `${wordText('G', g)} cutter compensation is not applied: the path is drawn as programmed`, `G${g}`);
      else if (!SILENT_G.has(g)) { unknownG = true; warn(line, `Unknown word ${wordText('G', g)}: ignored`); }
    }
    if (motion !== null) st.motion = motion;
    if (ax.F !== undefined) {
      st.feed = Math.max(0, ax.F * st.scale);
      if (ax.F > 0) feedSet = true;
    }
    for (const m of ms) { // the torch changes before the motion of the same block
      if (onSet.has(m)) {
        if (!st.torch) moves.push({ type: 'pierce', at: [st.x, st.y], line });
        st.torch = true;
      } else if (offSet.has(m)) torchOff(line);
      else if (m !== 2 && m !== 30 && !SILENT_M.has(m)) warn(line, `Unknown word ${wordText('M', m)}: ignored`);
    }
    if (dwell) {
      const seconds = ax.P ?? ax.X;
      if (seconds === undefined) warn(line, 'G04 dwell without a P time: read as 0 seconds', 'dwell0');
      moves.push({ type: 'dwell', seconds: Math.max(0, seconds ?? 0), line });
    } else if (!unknownG) {
      const hasXY = ax.X !== undefined || ax.Y !== undefined;
      const hasArcWord = ax.I !== undefined || ax.J !== undefined || ax.R !== undefined;
      const arcMode = st.motion === 2 || st.motion === 3;
      if (hasXY || (arcMode && hasArcWord)) {
        if (st.motion === null) {
          warn(line, 'A move before any G00 / G01: read as a rapid', 'no-motion');
          st.motion = 0;
        }
        const from = [st.x, st.y];
        const to = [st.x, st.y];
        if (ax.X !== undefined) to[0] = (st.abs ? 0 : st.x) + ax.X * st.scale;
        if (ax.Y !== undefined) to[1] = (st.abs ? 0 : st.y) + ax.Y * st.scale;
        const kind = st.motion === 0 ? 'rapid' : st.torch ? 'cut' : 'travel';
        const mv = { type: 'move', kind, from, to, arc: null, feed: st.feed, torch: st.torch, length: Math.hypot(to[0] - from[0], to[1] - from[1]), line };
        let skip = false;
        if (arcMode) {
          const cw = st.motion === 2;
          let arc = null;
          if (ax.R !== undefined) {
            usesR = true;
            if (mv.length < FULL_TOL) {
              warn(line, 'An R arc that ends where it starts cannot be a full circle: skipped (use I and J)');
              skip = true;
            } else {
              const res = radiusArc(from, to, ax.R * st.scale, cw);
              arc = res.arc;
              if (res.tooSmall) warn(line, 'Arc radius is less than half the distance between its ends: read as a half circle');
            }
          } else if (ax.I !== undefined || ax.J !== undefined) {
            const ci = ax.I === undefined ? (st.arcAbs ? from[0] : 0) : ax.I * st.scale;
            const cj = ax.J === undefined ? (st.arcAbs ? from[1] : 0) : ax.J * st.scale;
            const c = st.arcAbs ? [ci, cj] : [from[0] + ci, from[1] + cj];
            arc = centerArc(from, to, c, cw);
            const rEnd = Math.hypot(to[0] - c[0], to[1] - c[1]);
            if (arc && Math.abs(rEnd - arc.r) > RADIUS_TOL) {
              warn(line, `Arc radius differs by ${Math.abs(rEnd - arc.r).toFixed(3)}" between its start and its end: the start radius is used`);
            }
          } else warn(line, 'Arc with no I, J or R: drawn as a straight line');
          if (arc) {
            mv.arc = arc;
            mv.length = arc.r * Math.abs(arc.sweep);
          } else if (!skip) warn(line, 'Arc that cannot be built (no radius or no sweep): drawn as a straight line');
        }
        if (!skip && mv.length >= 1e-9) moves.push(mv);
        st.x = to[0];
        st.y = to[1];
      }
    }
    for (const m of ms) {
      if (m !== 2 && m !== 30) continue;
      if (st.torch) {
        warn(line, 'The torch is still on at the end of the program', 'torch-end');
        torchOff(line);
      }
      moves.push({ type: 'end', line });
      ended = true;
    }
  }
  if (st.torch) {
    warn(rows.length, 'The torch is still on at the end of the program', 'torch-end');
    torchOff(rows.length);
  }
  let dialect = 'generic';
  if (!spaced && !usesR && sawG70) dialect = 'compact';
  else if (spaced && usesR) dialect = 'cam';
  return { moves, units: st.units || 'in', feedSet, dialect, warnings, lines: rows.length };
}

const onCircle = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Arc as points (chord error at most tol), both ends included; at least 8 segments for a full circle.
 * @param {number[]} from Start point [x, y].
 * @param {{cx: number, cy: number, r: number, cw: boolean, sweep: number}} arc The arc of a move.
 * @param {number} [tol] Largest distance between the chords and the true arc, inches.
 * @returns {number[][]} Points from the start to the end of the arc.
 */
export function arcPoints(from, arc, tol = 0.005) {
  const { cx, cy, r, sweep } = arc;
  const a0 = Math.atan2(from[1] - cy, from[0] - cx);
  // a chord over the angle d is off the arc by r (1 - cos(d / 2))
  const step = Math.min(Math.PI / 4, tol >= r ? Math.PI : 2 * Math.acos(1 - tol / r));
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / step - 1e-9));
  const pts = [[from[0], from[1]]];
  for (let k = 1; k <= n; k++) pts.push(onCircle(cx, cy, r, a0 + (sweep * k) / n));
  return pts;
}

/**
 * Point at fraction f (0..1) along a move, a line or an arc. 0 is exactly the start, 1 exactly the end.
 * @param {{from: number[], to: number[], arc: object|null}} move A move of parseGcode.
 * @param {number} f Fraction along the move, clamped to 0..1.
 * @returns {number[]} [x, y].
 */
export function pointOnMove(move, f) {
  const t = Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : 0;
  if (t <= 0) return [move.from[0], move.from[1]];
  if (t >= 1) return [move.to[0], move.to[1]];
  if (!move.arc) return [move.from[0] + (move.to[0] - move.from[0]) * t, move.from[1] + (move.to[1] - move.from[1]) * t];
  const { cx, cy, r, sweep } = move.arc;
  return onCircle(cx, cy, r, Math.atan2(move.from[1] - cy, move.from[0] - cx) + sweep * t);
}

/** Exact box of a move: the ends and any quarter point the arc passes. */
function moveBBox(mv) {
  const b = { minX: Math.min(mv.from[0], mv.to[0]), minY: Math.min(mv.from[1], mv.to[1]), maxX: Math.max(mv.from[0], mv.to[0]), maxY: Math.max(mv.from[1], mv.to[1]) };
  if (!mv.arc) return b;
  const { cx, cy, r, sweep } = mv.arc;
  const a0 = Math.atan2(mv.from[1] - cy, mv.from[0] - cx);
  for (let q = 0; q < 4; q++) {
    const aq = (q * Math.PI) / 2;
    const d = ((((sweep >= 0 ? aq - a0 : a0 - aq) % TAU) + TAU) % TAU);
    if (d > Math.abs(sweep) + 1e-12) continue;
    const p = onCircle(cx, cy, r, aq);
    b.minX = Math.min(b.minX, p[0]);
    b.maxX = Math.max(b.maxX, p[0]);
    b.minY = Math.min(b.minY, p[1]);
    b.maxY = Math.max(b.maxY, p[1]);
  }
  return b;
}

const unionBox = (a, b) => (a ? { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) } : { ...b });

/** Points of one move without its start point (a line is one point). */
function movePoints(mv, tol = 0.005) {
  if (!mv.arc) return [[mv.to[0], mv.to[1]]];
  const pts = arcPoints(mv.from, mv.arc, tol).slice(1);
  pts[pts.length - 1] = [mv.to[0], mv.to[1]];
  return pts;
}

/** Signed shoelace area of a polyline (closed by its last-to-first edge): positive is counter-clockwise. */
function shoelace(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

function buildContour(cur, moves, id) {
  const ms = cur.idx.map((i) => moves[i]);
  const start = [ms[0].from[0], ms[0].from[1]];
  const end = [ms[ms.length - 1].to[0], ms[ms.length - 1].to[1]];
  const points = [start];
  let length = 0;
  let bbox = null;
  for (const mv of ms) {
    length += mv.length;
    bbox = unionBox(bbox, moveBBox(mv));
    for (const p of movePoints(mv)) points.push(p);
  }
  const closed = dist(start, end) <= CLOSE_TOL;
  const area = shoelace(points);
  const dir = closed && area !== 0 ? (area > 0 ? 'ccw' : 'cw') : null;
  return { id, pierce: [cur.pierce[0], cur.pierce[1]], moves: cur.idx, start, end, closed, length, points, bbox, area, dir, firstLine: cur.line, lastLine: ms[ms.length - 1].line };
}

/**
 * Contours: what the torch cuts between a pierce and the torch going off. The id is the index in the returned list.
 * A contour is closed when its end is within 0.01" of its start; its area is the signed shoelace area of its points
 * (positive counter-clockwise) and dir is cw / ccw for closed ones, null for open ones. firstLine is the pierce line.
 * @param {object[]} moves The moves of parseGcode.
 * @returns {{id: number, pierce: number[], moves: number[], start: number[], end: number[], closed: boolean, length: number, points: number[][], bbox: {minX: number, minY: number, maxX: number, maxY: number}, area: number, dir: 'cw'|'ccw'|null, firstLine: number, lastLine: number}[]}
 */
export function contoursOf(moves) {
  const out = [];
  let cur = null;
  const close = () => {
    if (cur && cur.idx.length) out.push(buildContour(cur, moves, out.length));
    cur = null;
  };
  moves.forEach((m, i) => {
    if (m.type === 'pierce') {
      close();
      cur = { pierce: m.at, line: m.line, idx: [] };
    } else if (m.type === 'torchOff' || m.type === 'end') close();
    else if (m.type === 'move' && m.torch) {
      if (!cur) cur = { pierce: m.from, line: m.line, idx: [] }; // torch on without a pierce entry
      cur.idx.push(i);
    }
  });
  close();
  return out;
}

// ---- geometry helpers (private) ----

/** Even-odd test of a point against a polygon; the last point joins the first. Works for concave polygons. */
function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Distance from a point to the segment a-b. */
function segDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Distance from a point to the edge of a polygon. */
function edgeDist(p, poly) {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segDist(p, poly[j], poly[i]));
  return d;
}

/** The pieces of the segment a-b inside the polygon, as [t0, t1] fractions of the segment (concave polygons too). */
function insideSpans(a, b, poly) {
  const ts = [0, 1];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[j];
    const q = poly[i];
    const ex = q[0] - p[0];
    const ey = q[1] - p[1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue; // parallel
    const t = ((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / den;
    const u = ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((m, n) => m - n);
  const spans = [];
  for (let k = 0; k + 1 < ts.length; k++) {
    if (ts[k + 1] - ts[k] < 1e-12) continue;
    const tm = (ts[k] + ts[k + 1]) / 2;
    const mid = [a[0] + dx * tm, a[1] + dy * tm];
    if (!pointInPoly(mid, poly) || edgeDist(mid, poly) < 1e-6) continue;
    const last = spans[spans.length - 1];
    if (last && Math.abs(last[1] - ts[k]) < 1e-12) last[1] = ts[k + 1];
    else spans.push([ts[k], ts[k + 1]]);
  }
  return spans;
}

/** True when most of the points are inside the polygon (points on its edge do not vote). */
function polyContains(outer, pts) {
  const step = Math.max(1, Math.floor(pts.length / 24));
  let inN = 0;
  let outN = 0;
  for (let i = 0; i < pts.length; i += step) {
    if (edgeDist(pts[i], outer) < 1e-4) continue;
    if (pointInPoly(pts[i], outer)) inN++;
    else outN++;
  }
  return inN > outN;
}

const boxInside = (inner, outer, tol = 1e-4) => inner.minX >= outer.minX - tol && inner.maxX <= outer.maxX + tol && inner.minY >= outer.minY - tol && inner.maxY <= outer.maxY + tol;
const boxesTouch = (a, b, tol = 0) => a.minX <= b.maxX + tol && b.minX <= a.maxX + tol && a.minY <= b.maxY + tol && b.minY <= a.maxY + tol;

/**
 * Parts = closed contours not inside another closed contour; each closed contour inside one is a hole of the smallest
 * closed contour around it (a closed contour inside a hole counts as a part again: even / odd nesting).
 */
function buildParts(contours) {
  const shapes = contours.filter((c) => c.closed && c.points.length >= 3 && Math.abs(c.area) > 1e-9);
  const parentOf = new Map();
  const depthOf = new Map();
  for (const c of shapes) {
    let parent = null;
    let depth = 0;
    for (const d of shapes) {
      if (d === c || Math.abs(d.area) <= Math.abs(c.area) || !boxInside(c.bbox, d.bbox) || !polyContains(d.points, c.points)) continue;
      depth += 1;
      if (!parent || Math.abs(d.area) < Math.abs(parent.area)) parent = d;
    }
    parentOf.set(c.id, parent);
    depthOf.set(c.id, depth);
  }
  const parts = [];
  const byId = new Map();
  for (const c of shapes) {
    if (depthOf.get(c.id) % 2 === 0) {
      const part = { outer: c.id, holes: [] };
      parts.push(part);
      byId.set(c.id, part);
    }
  }
  for (const c of shapes) {
    if (depthOf.get(c.id) % 2 === 1) byId.get(parentOf.get(c.id).id)?.holes.push(c.id);
  }
  return parts;
}

/** Part of segment a-b that lies within tol of segment r-s, as [t0, t1] fractions of a-b, or null. */
function nearSpan(a, b, r, s, tol) {
  const L = Math.hypot(s[0] - r[0], s[1] - r[1]);
  if (L < 1e-9) return null;
  const ux = (s[0] - r[0]) / L;
  const uy = (s[1] - r[1]) / L;
  let lo = 0;
  let hi = 1;
  // keep the t where min <= v0 + (v1 - v0) t <= max
  const clip = (v0, v1, min, max) => {
    const dv = v1 - v0;
    if (Math.abs(dv) < 1e-12) return v0 >= min && v0 <= max;
    const t0 = (min - v0) / dv;
    const t1 = (max - v0) / dv;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
    return lo < hi;
  };
  const along = (p) => (p[0] - r[0]) * ux + (p[1] - r[1]) * uy;
  const across = (p) => -(p[0] - r[0]) * uy + (p[1] - r[1]) * ux;
  if (!clip(across(a), across(b), -tol, tol) || !clip(along(a), along(b), -tol, L + tol)) return null;
  return hi > lo ? [lo, hi] : null;
}

/**
 * Cut moves that run along something already cut: the later move of each pair, with how far it overlaps.
 * entries: [{mv, pts, box}] in program order. Within tol of an earlier cut for more than minLen counts.
 */
function findDoubleCuts(entries, tol = 0.002, minLen = 0.25) {
  const found = [];
  for (let a = 1; a < entries.length; a++) {
    const A = entries[a];
    const spans = A.pts.slice(1).map(() => []);
    let partner = null;
    for (let b = 0; b < a; b++) {
      const B = entries[b];
      if (!boxesTouch(A.box, B.box, tol)) continue;
      for (let k = 0; k + 1 < A.pts.length; k++) {
        for (let m = 0; m + 1 < B.pts.length; m++) {
          const sp = nearSpan(A.pts[k], A.pts[k + 1], B.pts[m], B.pts[m + 1], tol);
          if (!sp) continue;
          spans[k].push(sp);
          partner = partner || B;
        }
      }
    }
    if (!partner) continue;
    let len = 0;
    let at = null;
    spans.forEach((list, k) => {
      list.sort((p, q) => p[0] - q[0]);
      let reach = -1;
      const segLen = dist(A.pts[k], A.pts[k + 1]);
      for (const [t0, t1] of list) {
        const from = Math.max(t0, reach);
        if (t1 > from) len += (t1 - from) * segLen;
        if (t1 > reach) reach = t1;
      }
      if (!at && list.length) at = [A.pts[k][0] + (A.pts[k + 1][0] - A.pts[k][0]) * ((list[0][0] + list[0][1]) / 2), A.pts[k][1] + (A.pts[k + 1][1] - A.pts[k][1]) * ((list[0][0] + list[0][1]) / 2)];
    });
    if (len > minLen) found.push({ mv: A.mv, partner: partner.mv, len, at });
  }
  return found;
}

// ---- time, timeline, playback ----

const NOMINAL_FEED = 100; // in/min, used for the playback timeline only when the file has no feed
const secs = (len, ipm) => (len / ipm) * 60;

/** Times by kind and the playback timeline (one entry per move, pierce and dwell). o: {rapidSpeed, pierceTime, feed}. */
function runTimes(moves, o) {
  const sum = { cut: 0, rapid: 0, travel: 0, pierce: 0, dwell: 0 };
  const unknown = { cut: false, travel: false };
  const timeline = [];
  let t = 0;
  let nominal = false;
  moves.forEach((m, i) => {
    let d;
    if (m.type === 'move' && m.kind === 'rapid') {
      d = secs(m.length, o.rapidSpeed);
      sum.rapid += d;
    } else if (m.type === 'move') {
      const f = o.feed || m.feed;
      if (f > 0) {
        d = secs(m.length, f);
        sum[m.kind] += d;
      } else {
        unknown[m.kind] = true;
        nominal = true;
        d = secs(m.length, NOMINAL_FEED);
      }
    } else if (m.type === 'pierce') {
      d = o.pierceTime;
      sum.pierce += d;
    } else if (m.type === 'dwell') {
      d = m.seconds;
      sum.dwell += d;
    } else return;
    timeline.push({ i, t0: t, t1: t + d });
    t += d;
  });
  timeline.nominal = nominal;
  timeline.total = t;
  const time = { cut: unknown.cut ? null : sum.cut, rapid: sum.rapid, travel: unknown.travel ? null : sum.travel, pierce: sum.pierce, dwell: sum.dwell, total: null };
  if (!unknown.cut && !unknown.travel) time.total = sum.cut + sum.rapid + sum.travel + sum.pierce + sum.dwell;
  return { time, timeline };
}

/** Position and torch just before entry idx of the moves (looking back for the last thing that set them). */
function stateBefore(moves, idx) {
  let pos = null;
  let torch = null;
  for (let j = idx - 1; j >= 0 && (pos === null || torch === null); j--) {
    const m = moves[j];
    if (m.type === 'move') {
      if (pos === null) pos = m.to;
      if (torch === null) torch = m.torch;
    } else if (m.type === 'pierce' || m.type === 'torchOff') {
      if (pos === null) pos = m.at;
      if (torch === null) torch = m.type === 'pierce';
    }
  }
  return { pos: pos ? [pos[0], pos[1]] : [0, 0], torch: !!torch };
}

/**
 * Where the machine is at time t (seconds from the start of the program).
 * Needs the analysis of analyzeProgram (its timeline and its moves). Before 0 it is at the start; after the end it
 * stays at the last point with the torch off. doneCount is how many timeline entries are completely done.
 * @param {{timeline: object[], moves: object[]}} analysis Result of analyzeProgram.
 * @param {number} t Seconds.
 * @returns {{pos: number[], torch: boolean, i: number, frac: number, doneCount: number}} i is the index in moves of the
 *   entry in progress (the last one after the end), frac how far along it is (0..1).
 */
export function stateAt(analysis, t) {
  const tl = analysis?.timeline || [];
  const moves = analysis?.moves || [];
  if (!tl.length) return { pos: [0, 0], torch: false, i: -1, frac: 0, doneCount: 0 };
  const time = Number.isFinite(t) && t > 0 ? t : 0;
  let lo = 0;
  let hi = tl.length;
  while (lo < hi) { // the first entry that is not finished yet
    const mid = (lo + hi) >> 1;
    if (tl[mid].t1 > time) hi = mid;
    else lo = mid + 1;
  }
  if (lo >= tl.length) return { pos: stateBefore(moves, moves.length).pos, torch: false, i: tl[tl.length - 1].i, frac: 1, doneCount: tl.length };
  const e = tl[lo];
  const m = moves[e.i];
  const frac = Math.min(1, Math.max(0, (time - e.t0) / (e.t1 - e.t0)));
  if (m.type === 'move') return { pos: pointOnMove(m, frac), torch: m.torch, i: e.i, frac, doneCount: lo };
  if (m.type === 'pierce') return { pos: [m.at[0], m.at[1]], torch: true, i: e.i, frac, doneCount: lo };
  return { ...stateBefore(moves, e.i), i: e.i, frac, doneCount: lo }; // a dwell: the machine holds still
}

// ---- checks ----

const mk = (id, sev, title, text, at = null, lines = [], count = 0) => ({ id, sev, title, text, at, lines, count });
const nice = (v, d = 2) => String(Math.round(v * 10 ** d) / 10 ** d);
const uniqSorted = (a) => [...new Set(a)].sort((p, q) => p - q);
const plural = (n, one, many) => (n === 1 ? one : many);
const isCutting = (m) => m.type === 'move' && (m.kind !== 'rapid' || m.torch); // cut, or travel, or a rapid with the torch on

// what the reader could not use as written; the ones that change what is cut warn, the rest are notes
const READ_FAIL = /^(Could not read|Unknown word|Text after the end|Arc with no|Arc that cannot|An R arc|The torch is still on)/;

function checkReading(parsed, moves) {
  const w = (parsed.warnings || []).filter((x) => x && x.text);
  const shown = w.slice(0, 4).map((x) => `line ${x.line}: ${x.text}`).join('; ');
  const more = w.length > 4 ? `; ${w.length - 4} more` : '';
  const firstAt = (line) => { const m = moves.find((q) => q.line === line && (q.from || q.at)); return m ? [...(m.from || m.at)].slice(0, 2) : null; };
  if (!moves.some((m) => m.type === 'move')) {
    return mk('reading', 'error', 'No moves: nothing to cut',
      `The file has no G00 / G01 / G02 / G03 move the check can play: is it a cutting program?${w.length ? ` ${shown.charAt(0).toUpperCase()}${shown.slice(1)}${more}.` : ''}`,
      null, uniqSorted(w.map((x) => x.line).filter((n) => n > 0)), w.length);
  }
  if (!w.length) return mk('reading', 'ok', 'Every line read', 'Every line of the program was read as written.');
  const lines = uniqSorted(w.map((x) => x.line).filter((n) => n > 0));
  const sev = w.some((x) => READ_FAIL.test(x.text)) ? 'warn' : 'info';
  const title = w.length === 1 ? `Line ${w[0].line}: ${w[0].text}` : `${w.length} notes on reading the program`;
  return mk('reading', sev, title, `${shown.charAt(0).toUpperCase()}${shown.slice(1)}${more}.`, firstAt(w[0].line), lines, w.length);
}

function checkOnSheet(moves, sheet) {
  if (!sheet) return mk('on-sheet', 'info', 'No sheet size: the cuts were not checked against the sheet', 'Enter the sheet size in the Toolpath Check to see whether every cut stays on the sheet.');
  const tol = 0.001;
  const sx = sheet.x || 0;
  const sy = sheet.y || 0;
  const bad = moves.filter((m) => {
    if (!isCutting(m)) return false;
    const b = moveBBox(m);
    return b.minX < sx - tol || b.maxX > sx + sheet.w + tol || b.minY < sy - tol || b.maxY > sy + sheet.h + tol;
  });
  if (!bad.length) return mk('on-sheet', 'ok', 'Every cut is on the sheet', `Every cut and travel stays inside the ${nice(Math.min(sheet.w, sheet.h))}" x ${nice(Math.max(sheet.w, sheet.h))}" sheet.`);
  const first = bad[0];
  const out = (p) => p[0] < sx - tol || p[0] > sx + sheet.w + tol || p[1] < sy - tol || p[1] > sy + sheet.h + tol;
  const at = out(first.to) ? first.to : out(first.from) ? first.from : pointOnMove(first, 0.5);
  const size = `${nice(Math.min(sheet.w, sheet.h))}" x ${nice(Math.max(sheet.w, sheet.h))}"`;
  return mk('on-sheet', 'error', 'Cuts run off the sheet', `${bad.length} ${plural(bad.length, 'cut leaves', 'cuts leave')} the ${size} sheet (first at line ${first.line}). Move the parts onto the sheet or load a bigger sheet.`, [at[0], at[1]], uniqSorted(bad.map((m) => m.line)), bad.length);
}

function checkTorchRapid(moves) {
  const bad = moves.filter((m) => m.type === 'move' && m.kind === 'rapid' && m.torch);
  if (!bad.length) return mk('torch-rapid', 'ok', 'No rapids with the torch on', 'Every G00 rapid runs with the torch off.');
  return mk('torch-rapid', 'error', 'Rapid with the torch on', `Line ${bad[0].line} is a G00 rapid with the torch on${bad.length > 1 ? ` (${bad.length} such moves)` : ''}. Cut with G01 and a feed, or turn the torch off (M05) before the rapid.`, [bad[0].from[0], bad[0].from[1]], uniqSorted(bad.map((m) => m.line)), bad.length);
}

function checkHolesFirst(contours, parts) {
  const late = [];
  for (const p of parts) for (const h of p.holes) if (h > p.outer) late.push(contours[h]);
  if (!late.length) return mk('holes-first', 'ok', 'Holes cut before outlines', 'Every hole is cut before the outline of the part around it.');
  late.sort((a, b) => a.id - b.id);
  return mk('holes-first', 'warn', 'Hole cut after its part', `Line ${late[0].firstLine} cuts a hole after the part around it is already free${late.length > 1 ? ` (${late.length} holes in all)` : ''}: cut holes first, then the outline.`, [late[0].start[0], late[0].start[1]], uniqSorted(late.map((c) => c.firstLine)), late.length);
}

function checkRapidOverCut(moves, shapes, parts) {
  const bad = new Map(); // move index -> {at}
  for (const p of parts) {
    const o = shapes[p.outer];
    const freeAfter = o.moves[o.moves.length - 1];
    for (let k = freeAfter + 1; k < moves.length; k++) {
      const m = moves[k];
      if (m.type !== 'move' || m.torch || bad.has(k) || !boxesTouch(moveBBox(m), o.bbox)) continue;
      if (edgeDist(m.from, o.points) <= 0.05) continue; // leaving the part it just cut
      const pts = m.arc ? [m.from, ...movePoints(m)] : [m.from, m.to];
      let inside = 0;
      let at = null;
      for (let s = 0; s + 1 < pts.length; s++) {
        const len = dist(pts[s], pts[s + 1]);
        for (const [t0, t1] of insideSpans(pts[s], pts[s + 1], o.points)) {
          inside += (t1 - t0) * len;
          if (!at) at = [pts[s][0] + (pts[s + 1][0] - pts[s][0]) * ((t0 + t1) / 2), pts[s][1] + (pts[s + 1][1] - pts[s][1]) * ((t0 + t1) / 2)];
        }
      }
      if (inside > 0.25) bad.set(k, { at });
    }
  }
  if (!bad.size) return mk('rapid-over-cut', 'ok', 'No rapids over cut parts', 'No rapid or travel crosses a part that is already cut free.');
  const ks = [...bad.keys()].sort((a, b) => a - b);
  return mk('rapid-over-cut', 'warn', 'Rapid over a cut part', `Line ${moves[ks[0]].line} moves the head over a part that is already cut free (tip-up risk)${ks.length > 1 ? `; ${ks.length} moves do it` : ''}. Route the move around the part, or cut that part last.`, bad.get(ks[0]).at, uniqSorted(ks.map((k) => moves[k].line)), ks.length);
}

/**
 * The first loop of an open contour: vertex numbers [j, k] where the path comes back to a vertex it already passed
 * (a lead-in, then the profile that closes on the end of the lead-in). null when there is none.
 */
function findLoop(c, moves) {
  if (c.closed || c.moves.length < 2) return null;
  const ms = c.moves.map((i) => moves[i]);
  const verts = [ms[0].from, ...ms.map((m) => m.to)];
  for (let j = 1; j < verts.length - 1; j++) {
    for (let k = verts.length - 1; k > j; k--) if (dist(verts[j], verts[k]) <= CLOSE_TOL) return { j, k, ms };
  }
  return null;
}

const hasLeadIn = (c, moves) => findLoop(c, moves) !== null;

/** The closed shape of a contour with a lead-in: its loop, as a contour-like {id, moves, points, bbox, area, closed}. */
function loopShape(c, moves) {
  const lp = findLoop(c, moves);
  if (!lp) return null;
  const seg = lp.ms.slice(lp.j, lp.k); // move i runs from vertex i to vertex i + 1
  const points = [[seg[0].from[0], seg[0].from[1]]];
  let bbox = null;
  for (const mv of seg) {
    bbox = unionBox(bbox, moveBBox(mv));
    for (const q of movePoints(mv)) points.push(q);
  }
  return { id: c.id, moves: c.moves, points, bbox, area: shoelace(points), closed: true };
}

/** Straight open cuts the full height (sheet, or the whole program) at the right of every closed contour. */
function findSeparations(contours, moves, sheet, extents) {
  const height = Math.max(1, sheet ? sheet.h : extents.maxY - extents.minY);
  const right = contours.reduce((r, c) => (c.closed ? Math.max(r, c.bbox.maxX) : r), -Infinity);
  return contours.filter((c) => {
    if (c.closed || c.moves.some((i) => moves[i].arc)) return false;
    const b = c.bbox;
    return b.maxX - b.minX <= 0.01 && b.maxY - b.minY >= height - 0.5 && b.minX >= right - 0.01;
  });
}

function checkOpen(contours, skip) {
  const bad = contours.filter((c) => !c.closed && !skip.has(c.id));
  if (!bad.length) return mk('open', 'ok', 'Every cut closes', 'Every cut ends where it started (or is a separation cut).');
  const c = bad[0];
  const gap = dist(c.start, c.end);
  return mk('open', 'warn', 'Cut does not close', `The cut at line ${c.firstLine} ends ${nice(gap)}" from where it started${bad.length > 1 ? ` (${bad.length} cuts do not close)` : ''}. Close the outline, or the part stays joined to the sheet.`, [c.end[0], c.end[1]], uniqSorted(bad.map((b) => b.firstLine)), bad.length);
}

function checkDoubleCut(moves) {
  const entries = [];
  for (const m of moves) {
    if (m.type !== 'move' || m.kind !== 'cut') continue;
    entries.push({ mv: m, pts: m.arc ? [m.from, ...movePoints(m, 0.0005)] : [m.from, m.to], box: moveBBox(m) });
  }
  const found = findDoubleCuts(entries);
  if (!found.length) return mk('double-cut', 'ok', 'No line is cut twice', 'No cut runs along a line that is already cut.');
  const f = found[0];
  return mk('double-cut', 'warn', 'Cut twice', `Line ${f.mv.line} cuts along the cut of line ${f.partner.line} again (${nice(f.len)}" of it)${found.length > 1 ? `; ${found.length} moves do it` : ''}. Remove the doubled cut.`, f.at, uniqSorted(found.flatMap((d) => [d.mv.line, d.partner.line])), found.length);
}

function checkSeparation(seps, sheet) {
  if (!seps.length) return mk('separation', 'ok', 'No separation cut', 'The program has no full-height separation cut (not every file has one).');
  const c = seps.reduce((a, b) => (b.bbox.minX > a.bbox.minX ? b : a));
  const x = c.bbox.minX;
  return mk('separation', 'info', `Separation cut at X=${x.toFixed(3)}`, `A straight cut the full height of the ${sheet ? 'sheet' : 'program'} at X=${x.toFixed(3)} splits the cut parts from the rest of the sheet.`, [x, (c.bbox.minY + c.bbox.maxY) / 2], uniqSorted(seps.map((s) => s.firstLine)), seps.length);
}

function checkLeadIns(contours, moves) {
  const lead = contours.filter((c) => dist(c.pierce, c.start) > CLOSE_TOL || hasLeadIn(c, moves));
  if (lead.length) return mk('lead-ins', 'ok', 'Lead-ins in the file', `${lead.length} of ${contours.length} cuts start with a lead-in.`, [lead[0].pierce[0], lead[0].pierce[1]], uniqSorted(lead.map((c) => c.firstLine)), lead.length);
  return mk('lead-ins', 'info', "Pierces on the contour, no lead-ins (the usual way for these tables)", 'Every pierce is on the cut itself: the torch fires on a vertex of the contour with no lead-in, so expect a small pierce mark on the part edge.');
}

function checkFeed(parsed, moves, override) {
  if (override > 0) return mk('feed', 'ok', `Feed F${nice(override)} (in/min)`, `Times use the feed of ${nice(override)} in/min entered in the check.`);
  const cutting = moves.filter((m) => m.type === 'move' && m.kind !== 'rapid');
  const unfed = cutting.find((m) => !(m.feed > 0));
  if (!(parsed.feedSet ?? moves.some((m) => m.type === 'move' && m.feed > 0))) return mk('feed', 'warn', 'No feed rate', 'The file sets no F word: times are not known. Enter a feed in the check to get times.');
  if (unfed) return mk('feed', 'warn', 'No feed rate', `Line ${unfed.line} cuts before the file sets an F word: times are not known.`, [unfed.from[0], unfed.from[1]], [unfed.line], 1);
  const feeds = [...new Set((cutting.length ? cutting : moves.filter((m) => m.type === 'move')).map((m) => nice(m.feed)))];
  return mk('feed', 'ok', `Feed${feeds.length > 1 ? 's' : ''} F${feeds.join(', F')} (in/min)`, `Times use the feed of the file: ${feeds.join(', ')} in/min.`);
}

function checkUnits(parsed) {
  if (parsed.units === 'mm') return mk('units', 'info', 'Millimetre program (G21/G71): read and shown in inches', 'The file is in millimetres. Every length and feed here is converted to inches.');
  return mk('units', 'ok', 'Inch program', 'The file is in inches.');
}

/**
 * Everything the Toolpath Check shows for a program: contours, parts (outline + holes), lengths, times, the eleven
 * checks and the playback timeline. The result also carries the moves, which stateAt needs.
 * checks always has one entry per id, in this order: reading (what the reader could not use as written; an error when
 * the file has no move at all), on-sheet, torch-rapid, holes-first, rapid-over-cut, open, double-cut, separation,
 * lead-ins, feed, units; each {id, sev: 'ok'|'info'|'warn'|'error', title, text, at, lines, count}.
 * Times: cut and travel at the feed (opts.feed, else the file's), rapids at rapidSpeed, a pierce costs pierceTime;
 * with no feed known cut / travel / total are null (the timeline then uses a nominal 100 in/min: timeline.nominal).
 * stats.open counts contours that do not close, a separation cut included; a cut that makes a lead-in and then closes
 * a loop on the end of it is not open, and that loop is what parts and holes are made of. Parts and holes nest by
 * even / odd (a closed contour inside a hole is a part again). The sheet's x / w run along the table's X axis.
 * @param {{moves: object[], units?: string, feedSet?: boolean}} parsed Result of parseGcode.
 * @param {{sheet?: {x: number, y: number, w: number, h: number}|null, rapidSpeed?: number, pierceTime?: number, feed?: number|null}} [opts]
 *   sheet: the stock, x / y its lower left; rapidSpeed in/min (default 1000); pierceTime seconds (default 0.5); feed in/min overrides the file's.
 * @returns {{contours: object[], parts: {outer: number, holes: number[]}[], stats: object, checks: object[], timeline: object[], moves: object[]}}
 */
export function analyzeProgram(parsed, opts = {}) {
  const o = opts || {};
  const moves = parsed?.moves || [];
  const sheet = o.sheet && o.sheet.w > 0 && o.sheet.h > 0 ? o.sheet : null;
  const rapidSpeed = o.rapidSpeed > 0 ? o.rapidSpeed : 1000;
  const pierceTime = o.pierceTime >= 0 ? o.pierceTime : 0.5;
  const feed = o.feed > 0 ? o.feed : null;
  const contours = contoursOf(moves);
  // closed contours, and the loop inside each contour that has a lead-in, are the shapes parts are made of
  const shapes = [];
  for (const c of contours) {
    const sh = c.closed ? c : loopShape(c, moves);
    if (sh) shapes[c.id] = sh;
  }
  const parts = buildParts(shapes.filter(Boolean));
  let cutLength = 0;
  let rapidLength = 0;
  let travelLength = 0;
  let pierces = 0;
  let ext = null;
  for (const m of moves) {
    if (m.type === 'pierce') pierces += 1;
    else if (m.type !== 'move') continue;
    else if (m.kind === 'rapid') rapidLength += m.length;
    else if (m.kind === 'travel') travelLength += m.length;
    else {
      cutLength += m.length;
      ext = unionBox(ext, moveBBox(m));
    }
  }
  const { time, timeline } = runTimes(moves, { rapidSpeed, pierceTime, feed });
  const extents = ext || { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const stats = {
    cutLength, rapidLength, travelLength, pierces, contours: contours.length, parts: parts.length,
    holes: parts.reduce((n, p) => n + p.holes.length, 0), open: contours.filter((c) => !c.closed && !hasLeadIn(c, moves)).length, extents, time,
  };
  const seps = findSeparations(contours, moves, sheet, extents);
  const notOpen = new Set([...seps.map((c) => c.id), ...contours.filter((c) => hasLeadIn(c, moves)).map((c) => c.id)]);
  const checks = [
    checkReading(parsed || {}, moves),
    checkOnSheet(moves, sheet),
    checkTorchRapid(moves),
    checkHolesFirst(contours, parts),
    checkRapidOverCut(moves, shapes, parts),
    checkOpen(contours, notOpen),
    checkDoubleCut(moves),
    checkSeparation(seps, sheet),
    checkLeadIns(contours, moves),
    checkFeed(parsed || {}, moves, feed),
    checkUnits(parsed || {}),
  ];
  return { contours, parts, stats, checks, timeline, moves };
}
// --- c121c --- the MANUFACTURE workspace's program check (src/cam/gcheck.js) reads mill and lathe programs with the
// same comment stripping and word reading as the cutting tables' programs
export { stripComments, readWords, centerArc };
// --- end c121c ---
