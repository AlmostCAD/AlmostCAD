// SHOP workspace: a job piece as the machines see it — its flat blanks (outline, holes, bend lines) and its sizes.
//   A sheet metal body unfolds in the kernel (its bend lines exact). A duct fitting's blanks come from JDuctCAM (the
//   shop's real allowances, notches and bend lines); when JDuctCAM is not running, a straight duct gets an approximate
//   blank from its sizes and the neutral forming allowances (forming.json), and the panel says so.
//
//   pieceFlats(app, piece) -> { flats: [flat], source: 'kernel' | 'jductcam' | 'approx' | null, note }
//     flat = { name, outer: [[x, y]...] | {circle}, holes: [...], bends: [fold.js bend], T, W, H }
//   pieceSizes(piece)      -> { round, W, D, L, dia, T } from a duct fitting's sizes (null when it has none)
//   loopOf(segs)           -> a kernel flat pattern loop as a polygon (a full circle stays a circle)
import { isWeb } from '../core/web.js';
import { segPts } from '../sheet/flat.js';
import { STANDARDS } from '../sheet/rules.js';
import { ductFittings, jdBlank, jdStatus } from '../duct/jductcam.js';
import { FORMING, profileAllowance, roundBlank } from './forming.js';

const TAU = Math.PI * 2;
const K_DEFAULT = STANDARDS.templates.kFactor;

/** A kernel flat pattern loop (segments) as a polygon; a single full-circle arc stays { circle: [cx, cy, r] }. */
export function loopOf(segs) {
  if (segs.length === 1 && segs[0].type === 'arc') {
    const s = segs[0];
    let d = Math.abs(s.a1 - s.a0);
    if (d < 1e-9) d = TAU;
    if (Math.abs(d - TAU) < 1e-6) return { circle: [s.c[0], s.c[1], s.r] };
  }
  const pts = [];
  for (const s of segs) {
    for (const p of segPts(s, 48)) {
      const q = pts[pts.length - 1];
      if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-7) pts.push([p[0], p[1]]);
    }
  }
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 1e-7) pts.pop();
  return pts;
}

/** A polygon for a loop that may be a circle (the folding and the drawings need points). */
export function loopPoints(lp, n = 48) {
  if (!lp || Array.isArray(lp)) return lp || [];
  const [cx, cy, r] = lp.circle;
  return Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * TAU), cy + r * Math.sin((i / n) * TAU)]);
}

/** A 90° bend along a centre line (x1, y1)-(x2, y2) of a blank, as fold.js takes it (its strip around the line). */
export function bendOnLine([x1, y1, x2, y2], { T, R = T, K = K_DEFAULT, angle = 90, up = true }) {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
  const ba = (angle * Math.PI / 180) * (R + K * T);
  const off = (s) => [[x1 + nx * s, y1 + ny * s], [x2 + nx * s, y2 + ny * s]];
  return { angle, radius: R, kFactor: K, ba, up, start: off(-ba / 2), end: off(ba / 2), center: off(0), length: len };
}

const boxOf = (pts) => pts.reduce((b, [x, y]) => ({ x0: Math.min(b.x0, x), y0: Math.min(b.y0, y), x1: Math.max(b.x1, x), y1: Math.max(b.y1, y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

/** A duct fitting's sizes: straight / rectangular W, D, L; round dia, L. */
export function pieceSizes(piece) {
  const d = piece?.duct;
  if (!d?.v) return null;
  const v = d.v;
  const round = d.def?.family === 'round';
  return { round, W: v.W ?? null, D: v.D ?? null, L: v.L ?? null, dia: v.dia ?? v.D1 ?? null, T: piece.T || 0.0276 };
}

/** The flat blanks of a piece (see the header). */
export async function pieceFlats(app, piece) {
  if (!piece) return { flats: [], source: null, note: '' };
  if (piece.kind === 'sheet') {
    try {
      const rec = app.doc.data.flatPatterns?.[app.flatKey(piece.id)];
      const fp = await app.kernel.call('flatPattern', { index: app.doc.marker - 1, bodyId: piece.id, stationary: rec?.stationary || null, mesh: false });
      const outer = loopOf(fp.outer);
      const b = boxOf(loopPoints(outer));
      return {
        flats: [{ name: piece.name, outer, holes: (fp.holes || []).map(loopOf), bends: fp.bends || [], T: fp.rule?.T || piece.T, K: fp.rule?.K, R: fp.rule?.R, W: b.x1 - b.x0, H: b.y1 - b.y0 }],
        source: 'kernel', note: (fp.warnings || []).join(' '),
      };
    } catch (e) {
      return { flats: [], source: null, note: `Could not unfold ${piece.name}: ${e.message || e}` };
    }
  }
  if (piece.kind === 'duct') {
    const T = piece.T || 0.0276;
    const st = app.jductcam?.running ? app.jductcam : await jdStatus(app).catch(() => ({ running: false }));
    if (st.running) {
      const row = ductFittings(app).find((r) => r.bodyId === piece.id);
      if (row?.item) {
        try {
          const res = await jdBlank(app, row.item);
          return {
            flats: (res.blanks || []).map((bl) => ({ name: bl.name, outer: bl.pts.map((q) => [q[0], q[1]]), holes: [], bends: (bl.bends || []).map((l) => bendOnLine(l, { T })), T, W: bl.W, H: bl.H })),
            source: 'jductcam', note: (res.warnings || []).join(' '),
          };
        } catch (e) {
          return { ...approxDuct(piece), note: `AlmostCAM could not make the blanks (${e.message || e}): approximate blanks from the sizes.` };
        }
      }
    }
    const a = approxDuct(piece);
    return { ...a, note: a.flats.length ? (isWeb() ? 'Approximate blanks from the sizes and the typical allowances.' : 'AlmostCAM is not running: approximate blanks from the sizes and the typical allowances. Start AlmostCAM for the shop\'s real blanks.') : a.note };
  }
  return { flats: [], source: null, note: `${piece.name} has no flat pattern` };
}

/**
 * Approximate blanks of a duct fitting from its sizes (no JDuctCAM): a straight rectangular duct as two L pieces
 * (each one wide side + one narrow side, a Pittsburgh pocket on one long edge and a male edge on the other, TDC
 * flanges on the ends that have them); a straight round duct as one wrap (rolled). Other fittings: none.
 */
export function approxDuct(piece) {
  const s = pieceSizes(piece);
  const T = piece.T || 0.0276;
  const o = piece.duct?.o || {};
  if (!s || !(s.L > 0)) return { flats: [], source: null, note: isWeb() ? `${piece.name}'s blanks come from the desktop suite` : `Start AlmostCAM to get ${piece.name}'s blanks` };
  const P = FORMING.profiles;
  const tdc = (k) => (o[k] === 'tdc' || o[k] === 'tdf' ? profileAllowance(P.tdc) : 0);
  const ends = [tdc('endA'), tdc('endB')];
  const len = s.L + ends[0] + ends[1];
  if (s.round) {
    if (!(s.dia > 0)) return { flats: [], source: null, note: isWeb() ? `${piece.name}'s blanks come from the desktop suite` : `Start AlmostCAM to get ${piece.name}'s blanks` };
    const w = roundBlank(s.dia, { T });
    return { flats: [{ name: `${piece.name} wrap`, outer: [[0, 0], [w, 0], [w, len], [0, len]], holes: [], bends: [], T, W: w, H: len }], source: 'approx', note: '' };
  }
  if (!(s.W > 0 && s.D > 0)) return { flats: [], source: null, note: isWeb() ? `${piece.name}'s blanks come from the desktop suite` : `Start AlmostCAM to get ${piece.name}'s blanks` };
  const pocket = profileAllowance(P.pittsburgh), male = profileAllowance(P['male-edge']);
  const L = (name) => {
    const w = pocket + s.W + s.D + male;
    const bendX = pocket + s.W;
    return { name, outer: [[0, 0], [w, 0], [w, len], [0, len]], holes: [], bends: [bendOnLine([bendX, 0, bendX, len], { T })], T, W: w, H: len };
  };
  return { flats: [L(`${piece.name} L1`), L(`${piece.name} L2`)], source: 'approx', note: '' };
}
