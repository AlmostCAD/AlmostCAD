// What a solved frame study shows (SIMULATION's RESULTS): each member's results gathered over the pieces the solver cut
// it into, the colours and the legend of each kind of result, and the words for what sets the least safety factor.
// Pure: no DOM, no kernel. Inches, pounds, psi.
//
//   memberResults(run, members) -> Map(bodyId -> {bodyId, name, role, L, sf, sfAt, why, yieldSf, buckle, sigma, tau,
//     sag, span, tension, compression, moment, shear, maxMove, stations: [{s, p, d (moved by), sigma, sf, N, M, V, move}]})
//   RESULT_KINDS: {sf, stress, deflection, forces}: {label, legend}
//   scaleOf(kind, results) -> {kind, min, max, ticks: [{at (0..1), text}], unit, sub}
//   colorAt(kind, value, scale) -> '#rrggbb'          bandOf(sf) -> 'fail' | 'close' | 'ok' | 'none'
//   leastWords(results) -> {sf, band, member, text}    roleOf(a, b) -> 'Beam' | 'Column' | 'Brace'
//   fmtSf(sf), fmtSpan(span), fmtKsi(psi), fmtIn(v), fmtLb(lb)

import { sfBand, ASD_OMEGA } from './study.js';

export const bandOf = sfBand;
export { ASD_OMEGA };

/** The colours of the bands (the app's red, yellow and green: the mockup's legend) and of the scales. */
export const BAND_COLORS = { fail: '#e0533f', close: '#e7b416', ok: '#3aa655', none: '#7d858d' };
// a rainbow from low to high, and blue-white-red for compression and tension
export const RAINBOW = ['#2f6fd8', '#25b5d8', '#3aa655', '#e7b416', '#e0533f'];
const DIVERGE = ['#2f6fd8', '#9fc4ef', '#e8edf2', '#f1a99e', '#e0533f'];

export const RESULT_KINDS = Object.freeze({
  sf: { label: 'Safety Factor', legend: 'Safety factor' },
  stress: { label: 'Stress', legend: 'Stress' },
  deflection: { label: 'Deflection', legend: 'Deflection' },
  forces: { label: 'Forces', legend: 'Axial force' },
});

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A member by how it runs: plumb within about 25° is a column, level within about 25° a beam, else a brace. */
export function roleOf(a, b) {
  const L = dist(a, b) || 1, dz = Math.abs(b[2] - a[2]) / L;
  if (dz > 0.9) return 'Column';
  if (dz < 0.42) return 'Beam';
  return 'Brace';
}

/** Each member's results over its pieces, in order from its start. */
export function memberResults(run, members) {
  const out = new Map();
  if (!run?.ok) return out;
  const { model, solved, check } = run;
  const byId = new Map(members.map((m) => [m.bodyId, m]));
  for (const [line, pieces] of model.pieces) {
    const m = byId.get(line);
    if (!m) continue;
    const L = dist(m.a, m.b);
    const r = { bodyId: line, name: m.label || m.name || 'Member', role: roleOf(m.a, m.b), L, sf: Infinity, sfAt: 0, why: '', yieldSf: Infinity, buckle: null, sigma: 0, tau: 0, sag: 0, span: Infinity, tension: 0, compression: 0, moment: 0, shear: 0, maxMove: 0, my: 0, mz: 0, weak: false, stations: [] };
    for (const pid of pieces) {
      const c = check.members.get(pid), pr = solved.members.get(pid);
      if (!c || !pr) continue;
      const s0 = dist(m.a, pr.from);
      for (const st of c.stations) {
        const p = [0, 1, 2].map((k) => pr.from[k] + pr.axes[0][k] * st.x);
        const d = [st.at[0] - p[0], st.at[1] - p[1], st.at[2] - p[2]];
        const move = Math.hypot(...d);
        const M = Math.hypot(st.My, st.Mz), V = Math.hypot(st.Vy, st.Vz);
        r.stations.push({ s: s0 + st.x, p, d, sigma: st.sigma, sf: st.sf, N: st.N, M, V, move });
        r.maxMove = Math.max(r.maxMove, move);
        r.moment = Math.max(r.moment, M);
        r.my = Math.max(r.my, Math.abs(st.My));
        r.mz = Math.max(r.mz, Math.abs(st.Mz));
        r.shear = Math.max(r.shear, V);
        if (st.N > 0) r.tension = Math.max(r.tension, st.N); else r.compression = Math.max(r.compression, -st.N);
      }
      r.sigma = Math.max(r.sigma, c.sigma);
      r.tau = Math.max(r.tau, c.tau);
      if (c.sf < r.yieldSf) { r.yieldSf = c.sf; r.sfAt = s0 + c.at; r.why = c.why; }
      if (c.sag > r.sag) { r.sag = c.sag; r.span = c.span; }
      if (c.buckle && (!r.buckle || c.buckle.sf < r.buckle.sf)) r.buckle = { ...c.buckle, at: s0 + c.L / 2 };
    }
    r.stations.sort((p, q) => p.s - q.s);
    // a shape much stiffer one way (a W, a channel) bending mostly the other way: lying on its side
    const sec = run.sections?.get(line);
    if (sec && sec.Iy > 0 && sec.Iz > 0 && Math.max(sec.Iy, sec.Iz) / Math.min(sec.Iy, sec.Iz) > 1.5 && r.moment > 0) {
      const strongY = sec.Iy >= sec.Iz;
      r.weak = strongY ? r.mz > r.my : r.my > r.mz;
    }
    r.sf = r.yieldSf;
    if (r.buckle && r.buckle.sf < r.sf) { r.sf = r.buckle.sf; r.sfAt = r.buckle.at; r.why = 'buckling under compression'; }
    out.set(line, r);
  }
  return out;
}

// ------------------------------------------------------------------ colours and scales
const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgbHex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
export function ramp(stops, t) {
  const u = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(u)), f = u - k;
  const a = hexRgb(stops[k]), b = hexRgb(stops[k + 1]);
  return rgbHex(a.map((v, i) => v + (b[i] - v) * f));
}

/** A safety factor on the legend's bar: 0 at the left, 5 and over at the right (1 and 1.67 where the mockup has them). */
export const sfPos = (sf) => Math.max(0, Math.min(1, (Number.isFinite(sf) ? sf : 5) / 5));

/** The scale a kind of result is shown on over the frame: its range and the legend's ticks. */
export function scaleOf(kind, results) {
  const all = [...results.values()];
  if (kind === 'sf') {
    return { kind, min: 0, max: 5, unit: '', ticks: [{ at: 0, text: '0' }, { at: sfPos(1), text: '1' }, { at: sfPos(ASD_OMEGA), text: '1.67' }, { at: 1, text: '5+' }], sub: 'against yield and buckling' };
  }
  if (kind === 'stress') {
    const max = Math.max(1, ...all.map((r) => r.sigma));
    return { kind, min: 0, max, unit: 'ksi', ticks: ticks(0, max / 1000, 'ksi'), sub: 'the largest edge stress' };
  }
  if (kind === 'deflection') {
    const max = Math.max(1e-6, ...all.map((r) => r.maxMove));
    return { kind, min: 0, max, unit: 'in', ticks: ticks(0, max, 'in'), sub: 'how far the frame moves' };
  }
  const m = Math.max(1, ...all.map((r) => Math.max(r.tension, r.compression)));
  return { kind, min: -m, max: m, unit: 'lb', ticks: [{ at: 0, text: `${fmtLb(m)} C` }, { at: 0.5, text: '0' }, { at: 1, text: `${fmtLb(m)} T` }], sub: 'compression (C) and tension (T)' };
}

function ticks(lo, hi, unit) {
  const f = (v) => (unit === 'in' ? fmtIn(v) : `${trim(v, hi < 10 ? 2 : 1)}`);
  return [{ at: 0, text: f(lo) }, { at: 0.5, text: f((lo + hi) / 2) }, { at: 1, text: f(hi) }];
}

/** The colour of a value on its kind's scale. */
export function colorAt(kind, value, scale) {
  if (kind === 'sf') return BAND_COLORS[bandOf(value)];
  if (kind === 'forces') return ramp(DIVERGE, (value - scale.min) / (scale.max - scale.min || 1));
  return ramp(RAINBOW, (value - scale.min) / (scale.max - scale.min || 1));
}

/** The legend's bar as CSS: the bands for a safety factor, the ramp for the rest. */
export function legendBar(kind) {
  if (kind === 'sf') {
    const a = (sfPos(1) * 100).toFixed(1), b = (sfPos(ASD_OMEGA) * 100).toFixed(1);
    return `linear-gradient(90deg, ${BAND_COLORS.fail} 0%, ${BAND_COLORS.fail} ${a}%, ${BAND_COLORS.close} ${a}%, ${BAND_COLORS.close} ${b}%, ${BAND_COLORS.ok} ${b}%)`;
  }
  const stops = kind === 'forces' ? DIVERGE : RAINBOW;
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

/** The value a station shows for a kind of result (the member's least safety factor counts buckling everywhere along it). */
export function stationValue(kind, r, st) {
  if (kind === 'sf') return r.buckle ? Math.min(st.sf, r.buckle.sf) : st.sf;
  if (kind === 'stress') return st.sigma;
  if (kind === 'deflection') return st.move;
  return st.N;
}

// ------------------------------------------------------------------ words
const trim = (v, d) => String(Math.round(v * 10 ** d) / 10 ** d);
export const fmtSf = (sf) => (!Number.isFinite(sf) ? 'over 100' : sf >= 100 ? 'over 100' : trim(sf, sf < 10 ? 2 : 1));
export const fmtSpan = (span) => (!Number.isFinite(span) || span > 1e5 ? '-' : `L/${Math.round(span)}`);
export const fmtKsi = (psi) => `${trim(psi / 1000, psi < 10000 ? 2 : 1)} ksi`;
export const fmtLb = (lb) => (Math.abs(lb) >= 10000 ? `${trim(lb / 1000, 1)}k` : `${Math.round(lb)}`);
export function fmtIn(v) {
  const a = Math.abs(v);
  return `${trim(v, a < 0.01 ? 4 : a < 1 ? 3 : 2)}"`;
}
// --- 0.116.0 m116 --- displacements to 4 significant digits (0.0003" is not 0, and 0.0035" is not 0.004")
/** A number to `digits` significant digits, as a plain decimal (never an exponent). */
export function sig(v, digits = 4) {
  if (!Number.isFinite(v)) return v;
  if (v === 0) return 0;
  const d = Math.min(12, Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(v)))));
  return Number(v.toFixed(d));
}
/** A displacement in words: 4 significant digits, inches. */
export function fmtMove(v) {
  if (!Number.isFinite(v)) return '-';
  if (v === 0) return '0"';
  const d = Math.min(12, Math.max(0, 3 - Math.floor(Math.log10(Math.abs(v)))));
  return `${v.toFixed(d).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')}"`;
}
// --- end 0.116.0 m116 ---

/** Where along a member a spot is, in words: "at mid-span", "at its start", "at its end", or so far from its start. */
export function whereOn(r, s) {
  if (Math.abs(s - r.L / 2) <= 0.08 * r.L) return 'at mid-span';
  if (s <= 0.04 * r.L) return 'at its start';
  if (s >= 0.96 * r.L) return 'at its end';
  return `${fmtIn(s)} from its start`;
}

const WHY = { 'bending and axial stress': 'bending', shear: 'shear', 'buckling under compression': 'buckling' };

/**
 * The least safety factor of the frame in words (the RESULTS panel's head): what member, where, why, how that stands
 * against AISC's 1.67, and what would help.
 */
export function leastWords(results) {
  let worst = null;
  for (const r of results.values()) if (!worst || r.sf < worst.sf) worst = r;
  if (!worst) return { sf: Infinity, band: 'none', member: null, text: 'No member is loaded.' };
  const band = bandOf(worst.sf);
  const why = WHY[worst.why] || worst.why || 'stress';
  const who = `the ${worst.role.toLowerCase()} (${worst.name})`;
  const where = why === 'buckling' ? '' : ` ${whereOn(worst, worst.sfAt)}`;
  const verdict = band === 'fail'
    ? (why === 'buckling' ? 'It buckles: it does not hold.' : 'The steel yields there: it does not hold.')
    : band === 'close' ? `It holds, but with less margin than AISC asks (${ASD_OMEGA}).`
      : 'It holds with room to spare.';
  const help = band === 'ok' ? '' : why === 'buckling' ? ' A bigger or shorter column, or bracing.' : why === 'shear' ? ' A bigger section.' : ` A bigger ${worst.role === 'Column' ? 'column' : worst.role === 'Beam' ? 'beam' : 'member'}, or a support under it.`;
  // lying on its side: say so (Insert Frame lays a shape on the sketch's plane until its Rotation stands it up)
  const weak = worst.weak && why === 'bending' ? ' It bends about its weak axis: if it stands the other way, turn it 90° in Insert Frame (Rotation).' : '';
  return { sf: worst.sf, band, member: worst.bodyId, text: `Least safety factor: ${who}${where}, ${why}. ${verdict}${help}${weak}` };
}

/** What the check covers, said wherever results show (the mockup's note). */
export const CHECK_NOTE = 'Checks yielding (bending, axial force and shear) and column buckling. It does not check a beam\'s sideways buckling, thin walls and flanges buckling, welds, bolts or connections.';

/** A load in the browser's words: "100 lb down at 0, 0, 120", "25 lb/ft down on 2 members". */
export function loadWords(ld, ws) {
  const fmtXYZ = (p) => p.map((v) => `${Math.round(v * 100) / 100}`).join(', ');
  const dirWord = (v) => {
    const a = v.map(Math.abs), k = a.indexOf(Math.max(...a));
    if (a.filter((x) => x > 1e-9).length > 1) return 'at an angle';
    return [['+X', '-X'], ['+Y', '-Y'], ['up', 'down']][k][v[k] > 0 ? 0 : 1];
  };
  if (ld.kind === 'line') {
    const w = Math.hypot(...ld.w) * 12;
    return `${Math.round(w * 100) / 100} lb/ft ${dirWord(ld.w)} on ${ld.members.length === 1 ? (ws?.member(ld.members[0])?.label || '1 member') : `${ld.members.length} members`}`;
  }
  const f = Math.hypot(...ld.F);
  const where = ld.kind === 'force' ? `at ${fmtXYZ(ld.at)}` : `on ${ws?.member(ld.member)?.label || 'a member'}`;
  return `${Math.round(f * 100) / 100} lb ${dirWord(ld.F)} ${where}`;
}
