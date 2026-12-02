// INSERT > Insert Part: real hardware from the parts library (src/parts/catalog.js) placed on round hole edges, hole
// walls, flat faces or sketch points. A part picker like Insert Frame's section picker (family, filterable sizes, a
// side-view drawing to scale, one facts line), then length / material / type, Fit to Hole (size and length chosen from
// the hole and the material it goes through) and, for cap screws, the fastener stack (washers, lock washer, nut).
import { FeatureCommand, inputError } from './feature.js';
import { h } from '../ui/dom.js';
import {
  PART_FAMILIES, PART_GROUPS, partFamily, sizesOf, lengthsOf, materialsOf, normalizeSpec, partGeom, partInfo, partName,
  searchParts, fracName, variantsOf, materialMatches, sizeLabel, strutFacts, STRUT, HANGERS, partRow,
} from '../parts/catalog.js';
import { bentOutline, clampSide } from '../parts/shapes.js';
import { FreeHandle, ALONG_OPTIONS, writeFreeParams } from './freeplace.js';

const SVGNS = 'http://www.w3.org/2000/svg';
export const FIT_FAMILIES = new Set(['hex_cap_screw', 'structural_bolt', 'socket_head_cap_screw', 'self_drilling_screw', 'sheet_metal_screw', 'blind_rivet']);
/** Parts Fit to Hole sizes by what they go on (0.99.0): a rod by the hanger part it hangs from, a coupling by its rod. */
export const SIZE_FIT = new Set(['threaded_rod', 'rod_coupling']);
const fitsHole = (family) => FIT_FAMILIES.has(family) || SIZE_FIT.has(family);
const STACK_FAMILIES = new Set(['hex_cap_screw', 'structural_bolt', 'socket_head_cap_screw']);

/** Parts cut to any length: threaded rod, a continuous concrete insert (0.99.0). */
const CUT_TO_LENGTH = new Set(['threaded_rod', 'concrete_insert']);
/**
 * Length choices of a size: [{value, label}] (inches, rivet grips or motor bodies). `keep`: a rod's or an insert's length
 * that is not on the list (typed in a search, or the part's own) stays a choice, in its place among them.
 */
export function lengthOptions(family, size, keep = null) {
  const kind = partFamily(family)?.lengthKind;
  const list = lengthsOf(family, size);
  if (kind === 'grip') return list.map((code) => ({ value: code, label: code }));
  if (kind === 'body') return list.map((L) => ({ value: String(L), label: `${Math.round(L * 25.4)} mm` }));
  const k = Number(keep);
  const all = CUT_TO_LENGTH.has(family) && k > 0 && !list.some((L) => Math.abs(L - k) < 1e-9) ? [...list, k].sort((x, y) => x - y) : list;
  // a continuous concrete insert: each printed length with its part number ("24" B22-I-24")
  if (family === 'concrete_insert') { const r = partRow(family, size); return all.map((L) => ({ value: String(L), label: `${fracName(L)}" ${r?.lengths.find((l) => l.L === L)?.pn || ''}`.trim() })); }
  return all.map((L) => ({ value: String(L), label: `${fracName(L)}"` }));
}

// ------------------------------------------------------------------ side-view drawing (to scale)
/** Outline pieces of a part seen from the side (x across, z up), for the picker's preview. */
function sketchPieces(g) {
  const P = []; // {kind: 'poly'|'dash'|'circle', pts|c,r}
  const rect = (x0, z0, x1, z1) => P.push({ kind: 'poly', pts: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] });
  const dash = (a, b) => P.push({ kind: 'dash', pts: [a, b] });
  const brk = (L, d) => (L > 7 * d ? 7 * d : L); // long rods and screws are drawn broken
  const shank = (d, dp, L, LT) => {
    const Lv = brk(L, d);
    const k = Lv / L;
    const z0 = -(L - LT) * k;
    if (LT < L - 1e-6) rect(-d / 2, z0, d / 2, 0);
    const c = Math.min((d - dp) * 1.2, Lv / 6);
    P.push({ kind: 'poly', pts: [[-d / 2, LT < L - 1e-6 ? z0 : 0], [d / 2, LT < L - 1e-6 ? z0 : 0], [d / 2, -Lv + c], [d / 2 - c, -Lv], [-d / 2 + c, -Lv], [-d / 2, -Lv + c]] });
    dash([-dp / 2, Math.min(0, z0)], [-dp / 2, -Lv + c]);
    dash([dp / 2, Math.min(0, z0)], [dp / 2, -Lv + c]);
    if (Lv < L) { const zb = -Lv * 0.55; P.push({ kind: 'break', pts: [[-d * 0.75, zb], [d * 0.75, zb]] }); }
  };
  switch (g.kind) {
    case 'hexbolt': {
      const c = (g.G - g.F) / 2 * 0.6;
      P.push({ kind: 'poly', pts: [[-g.F / 2, 0], [g.F / 2, 0], [g.F / 2, g.H - c], [g.F / 2 - c, g.H], [-g.F / 2 + c, g.H], [-g.F / 2, g.H - c]] });
      shank(g.d, g.dp, g.L, g.LT);
      break;
    }
    case 'shcs': {
      rect(-g.A / 2, 0, g.A / 2, g.H);
      dash([-g.J / 2, g.H], [-g.J / 2, g.H - g.socket]); dash([g.J / 2, g.H], [g.J / 2, g.H - g.socket]); dash([-g.J / 2, g.H - g.socket], [g.J / 2, g.H - g.socket]);
      shank(g.d, g.dp, g.L, g.LT);
      break;
    }
    case 'hexnut': {
      const c = (g.G - g.F) / 2 * 0.6;
      P.push({ kind: 'poly', pts: [[-g.F / 2, c], [-g.F / 2 + c, 0], [g.F / 2 - c, 0], [g.F / 2, c], [g.F / 2, g.H - c], [g.F / 2 - c, g.H], [-g.F / 2 + c, g.H], [-g.F / 2, g.H - c]] });
      dash([-g.bore / 2, 0], [-g.bore / 2, g.H]); dash([g.bore / 2, 0], [g.bore / 2, g.H]);
      break;
    }
    case 'washer':
    case 'lockwasher':
      rect(-g.OD / 2, 0, -g.ID / 2, g.T); rect(g.ID / 2, 0, g.OD / 2, g.T);
      break;
    case 'bevelwasher': {
      // (0.118.0) from the side: the sloped face under it, the flat one on top, the hole dashed
      const a = g.A / 2, s = g.slope;
      P.push({ kind: 'poly', pts: [[-a, -s * a], [a, s * a], [a, g.T], [-a, g.T]] });
      dash([-g.D / 2, -s * g.D / 2], [-g.D / 2, g.T]); dash([g.D / 2, s * g.D / 2], [g.D / 2, g.T]);
      break;
    }
    case 'rod': {
      const Lv = brk(g.L, g.d), c = Math.min((g.d - g.dp) * 1.2, Lv / 6);
      P.push({ kind: 'poly', pts: [[-g.d / 2 + c, 0], [g.d / 2 - c, 0], [g.d / 2, c], [g.d / 2, Lv - c], [g.d / 2 - c, Lv], [-g.d / 2 + c, Lv], [-g.d / 2, Lv - c], [-g.d / 2, c]] });
      dash([-g.dp / 2, c], [-g.dp / 2, Lv - c]); dash([g.dp / 2, c], [g.dp / 2, Lv - c]);
      if (Lv < g.L) P.push({ kind: 'break', pts: [[-g.d * 0.75, Lv * 0.5], [g.d * 0.75, Lv * 0.5]] });
      break;
    }
    case 'hwh': {
      rect(-g.washerD / 2, 0, g.washerD / 2, g.washerT);
      rect(-g.hexAF / 2, g.washerT, g.hexAF / 2, g.headH);
      const Lv = brk(g.L, g.d), pl = Math.min(g.d * (g.point === 'drill' ? 1.3 : 1.1), Lv * 0.45);
      P.push({ kind: 'poly', pts: [[-g.d / 2, 0], [g.d / 2, 0], [g.d / 2, -(Lv - pl)], [0, -Lv], [-g.d / 2, -(Lv - pl)]] });
      dash([-g.dp / 2, 0], [-g.dp / 2, -(Lv - pl)]); dash([g.dp / 2, 0], [g.dp / 2, -(Lv - pl)]);
      break;
    }
    case 'rivet': {
      const a = g.headD / 2, hh = g.headH;
      const pts = [];
      for (let i = 0; i <= 16; i++) { const t = Math.PI * (i / 16); pts.push([-a * Math.cos(t), hh * Math.sin(t)]); }
      P.push({ kind: 'poly', pts });
      rect(-g.d / 2, -g.L, g.d / 2, 0);
      dash([-g.mandrelD / 2, hh], [-g.mandrelD / 2, -g.L]); dash([g.mandrelD / 2, hh], [g.mandrelD / 2, -g.L]);
      break;
    }
    case 'bearing': {
      const t = (g.D - g.d) * 0.2, rb = (g.D - g.d) / 2 * 0.3, rm = (g.D + g.d) / 4;
      for (const s of [-1, 1]) {
        rect(s * g.D / 2, 0, s * (g.D / 2 - t), -g.B);
        rect(s * g.d / 2, 0, s * (g.d / 2 + t), -g.B);
        P.push({ kind: 'circle', c: [s * rm, -g.B / 2], r: Math.min(rb, g.B * 0.36) });
      }
      dash([0, 0.12 * g.B], [0, -1.12 * g.B]);
      break;
    }
    case 'pillow': {
      // front view along the shaft
      const R0 = Math.max(g.w - g.h, g.d * 0.8);
      rect(-g.e / 2, 0, g.e / 2, g.g);
      const webW = Math.min(R0 * 1.7, g.e * 0.62);
      rect(-webW / 2, g.g, webW / 2, g.h);
      P.push({ kind: 'circle', c: [0, g.h], r: R0 });
      P.push({ kind: 'circle', c: [0, g.h], r: g.d * 0.78 });
      P.push({ kind: 'circle', c: [0, g.h], r: g.d / 2 });
      for (const x of [-g.a / 2, g.a / 2]) { dash([x - g.s / 2, 0], [x - g.s / 2, g.g]); dash([x + g.s / 2, 0], [x + g.s / 2, g.g]); }
      break;
    }
    case 'motor': {
      rect(-g.face / 2, 0, g.face / 2, g.bodyL);
      rect(-g.pilotD / 2, -g.pilotH, g.pilotD / 2, 0);
      rect(-g.shaftD / 2, -g.shaftL, g.shaftD / 2, -g.pilotH);
      for (const x of [-g.holeSp / 2, g.holeSp / 2]) { dash([x - g.holeD / 2, 0], [x - g.holeD / 2, g.holeDepth]); dash([x + g.holeD / 2, 0], [x + g.holeD / 2, g.holeDepth]); }
      break;
    }
    case 'cabinet': {
      // from the front: the outside, and its 19-inch rails dashed (their hole lines, u rack units long, centred)
      rect(-g.W / 2, 0, g.W / 2, g.H);
      const r = g.u * g.U, z0 = (g.H - r) / 2;
      for (const x of [-g.holeC / 2, g.holeC / 2]) dash([x, z0], [x, z0 + r]);
      break;
    }
    case 'floorpanel':
      // from the side: its width and thickness (an airflow panel's openings are not printed: not drawn)
      rect(-g.S / 2, 0, g.S / 2, g.t);
      break;
    case 'bent': {
      // from the side: the bent plate, and each hole's walls dashed across the thickness
      const { pts, dirs, nrm, outline } = bentOutline(g);
      P.push({ kind: 'poly', pts: outline });
      g.legs.forEach((leg, i) => {
        for (const ho of leg.holes || []) {
          const half = Math.max(ho.l || 0, ho.d) / 2;
          for (const s of [-half, half]) {
            const a = [pts[i][0] + dirs[i][0] * (ho.at + s), pts[i][1] + dirs[i][1] * (ho.at + s)];
            dash(a, [a[0] + nrm[i][0] * g.t, a[1] + nrm[i][1] * g.t]);
          }
        }
      });
      break;
    }
    case 'channelnut':
      // across the channel: the nut under the lips (the dashed line is the slot face it hangs from) and its tapped hole
      rect(-g.W / 2, -g.drop - g.t, g.W / 2, -g.drop);
      dash([-g.W / 2, 0], [g.W / 2, 0]);
      for (const x of [-g.d / 2, g.d / 2]) dash([x, -g.drop - g.t], [x, -g.drop]);
      break;
    case 'clamp': {
      // from the side, as it hangs: on a dashed flange (its tip at the clamp's seat), the clamp's outline, its holes dashed
      // through its jaws, the set screw down on the flange with its head and lock nut, the rod dashed below its hole
      const tf = g.grip > 0 ? g.grip : Math.min(0.375, g.max * 0.6), reach = g.reach + 0.5;
      // (a clamp seated on top of the flange: the flange under its seat)
      const f0 = g.seat === 'over' ? -tf : 0;
      dash([0, f0], [reach, f0]); dash([0, f0 + tf], [reach, f0 + tf]); dash([0, f0], [0, f0 + tf]);
      P.push({ kind: 'poly', pts: clampSide(g) });
      // the other pieces its drawing shows (a second jaw, a bolt, a U-bolt ...), seen from the same side
      for (const pc of g.extra || []) {
        if (pc.op === 'clip') continue;
        for (const pts of pieceSide(pc, pc.grip ? Math.min(tf, g.max) * (pc.grip === true ? 1 : pc.grip) : 0)) {
          if (pc.op === 'cut') pts.forEach((q, i) => dash(q, pts[(i + 1) % pts.length]));
          else P.push({ kind: 'poly', pts });
        }
      }
      for (const ho of g.holes) for (const s of [-1, 1]) dash([ho.y + (s * ho.d) / 2, ho.z0], [ho.y + (s * ho.d) / 2, ho.z1]);
      const sc = g.screw, tip = Math.min(tf, g.max);
      if (sc) {
        // (a set screw that comes up from below: drawn the other way, its head under the clamp)
        const k = sc.dir < 0 ? -1 : 1;
        rect(sc.y - sc.d / 2, k * tip, sc.y + sc.d / 2, k * (tip + sc.L));
        rect(sc.y - sc.F / 2, k * (tip + sc.L), sc.y + sc.F / 2, k * (tip + sc.L + sc.H));
        if (sc.nut) rect(sc.y - sc.nutF / 2, sc.top, sc.y + sc.nutF / 2, sc.top + k * sc.nutH);
      }
      const zLow = Math.min(...clampSide(g).map((p) => p[1]));
      for (const s of [-1, 1]) dash([g.rod.y + (s * g.rod.d) / 2, g.rod.z], [g.rod.y + (s * g.rod.d) / 2, zLow - 1]);
      break;
    }
    case 'coupling':
      // from the side: the hex across its flats, L long, its tapped bore dashed (a reducing one steps at the middle)
      rect(-g.af / 2, -g.L / 2, g.af / 2, g.L / 2);
      for (const b of g.bores) for (const s of [-1, 1]) dash([(s * b.d) / 2, b.z0], [(s * b.d) / 2, b.z1]);
      break;
    case 'insert': {
      // from its end, set in a dashed slab: the channel flush with the slab's face, its slot out of it, an anchor tab
      // standing into the slab
      const pts = loopPoints(g.outer).map(([x, y]) => [x, g.h / 2 - y]);
      P.push({ kind: 'poly', pts });
      const top = g.h + g.anchor.rise, a = g.anchor.width / 2;
      rect(-a, g.h, a, top);
      const sw = Math.max(g.w * 1.6, 2.5);
      dash([-sw / 2, 0], [-g.w / 2, 0]); dash([g.w / 2, 0], [sw / 2, 0]);
      dash([-sw / 2, top + 0.5], [sw / 2, top + 0.5]); dash([-sw / 2, 0], [-sw / 2, top + 0.5]); dash([sw / 2, 0], [sw / 2, top + 0.5]);
      break;
    }
    case 'pieces':
      for (const pc of g.pieces) {
        if (pc.op === 'clip') continue;
        const cut = pc.op === 'cut';
        if (g.view === 'plan') {
          // from above, as a flat plate is drawn: the outline, what stands on it, its holes and slots
          if (pc.t === 'cyl') P.push({ kind: 'circle', c: [pc.a[0], pc.a[1]], r: pc.r });
          else if (pc.t === 'plan') P.push({ kind: 'poly', pts: pc.pts.map(([x, y]) => [x, y]) });
          else if (pc.t === 'box') rect(pc.lo[0], pc.lo[1], pc.hi[0], pc.hi[1]);
          continue;
        }
        for (const pts of pieceSide(pc)) {
          if (cut) pts.forEach((q, i) => dash(q, pts[(i + 1) % pts.length]));
          else P.push({ kind: 'poly', pts });
        }
      }
      break;
    case 'flatplate':
      // from above: the plate's outline and its holes (a slot as its two round ends joined)
      P.push({ kind: 'poly', pts: g.outline });
      for (const ho of g.holes || []) {
        if (!(ho.l > ho.d)) { P.push({ kind: 'circle', c: [ho.x, ho.y], r: ho.d / 2 }); continue; }
        const a = ((ho.ang || 0) * Math.PI) / 180, u = [Math.cos(a), Math.sin(a)], n = [-u[1], u[0]], h = (ho.l - ho.d) / 2, r = ho.d / 2;
        const arc = (s, from) => Array.from({ length: 9 }, (_, k) => {
          const t = from + (k * Math.PI) / 8;
          return [ho.x + u[0] * s + r * (Math.cos(t) * u[0] + Math.sin(t) * n[0]), ho.y + u[1] * s + r * (Math.cos(t) * u[1] + Math.sin(t) * n[1])];
        });
        P.push({ kind: 'poly', pts: [...arc(h, -Math.PI / 2), ...arc(-h, Math.PI / 2)] });
      }
      break;
    default:
  }
  return P;
}

/** A piece of a part (src/kernel/parts/build.js pieceSolid) seen from the side: its outlines in Y-Z ([[y, z] ...] each). */
function pieceSide(pc, dz = 0) {
  const R = (y0, z0, y1, z1) => [[y0, z0 + dz], [y1, z0 + dz], [y1, z1 + dz], [y0, z1 + dz]];
  const ys = (pts, k) => pts.map((q) => q[k]);
  const bar = (a, b, r) => {
    const dy = b[1] - a[1], dz2 = b[2] - a[2], l = Math.hypot(dy, dz2);
    if (l < 1e-6) return R(a[1] - r, a[2] - r, a[1] + r, a[2] + r);
    const ny = (-dz2 / l) * r, nz = (dy / l) * r;
    return [[a[1] + ny, a[2] + nz + dz], [b[1] + ny, b[2] + nz + dz], [b[1] - ny, b[2] - nz + dz], [a[1] - ny, a[2] - nz + dz]];
  };
  switch (pc.t) {
    case 'side': return [pc.pts.map(([y, z]) => [y, z + dz])];
    case 'front': return [R(pc.y[0], Math.min(...ys(pc.pts, 1)), pc.y[1], Math.max(...ys(pc.pts, 1)))];
    case 'plan': return [R(Math.min(...ys(pc.pts, 1)), pc.z[0], Math.max(...ys(pc.pts, 1)), pc.z[1])];
    case 'box': return [R(pc.lo[1], pc.lo[2], pc.hi[1], pc.hi[2])];
    case 'cyl': return [bar(pc.a, pc.b, pc.r)];
    case 'tube': return pc.pts.slice(1).map((q, i) => bar(pc.pts[i], q, pc.r));
    case 'hex': {
      const [, cy, cz] = pc.c, a = pc.af / 2, h = pc.h / 2;
      return [pc.axis === 'y' ? R(cy - h, cz - a, cy + h, cz + a) : pc.axis === 'x' ? R(cy - a, cz - a, cy + a, cz + a) : R(cy - a, cz - h, cy + a, cz + h)];
    }
    default: return [];
  }
}

/** A section loop's points (its arcs as short chords), for a picture. */
function loopPoints(loop) {
  const out = [];
  for (const seg of loop) {
    if (seg.type !== 'arc') { out.push(seg.a); continue; }
    const n = Math.max(2, Math.ceil(Math.abs(seg.a1 - seg.a0) / (Math.PI / 12)));
    for (let k = 0; k < n; k++) { const t = seg.a0 + ((seg.a1 - seg.a0) * k) / n; out.push([seg.c[0] + seg.r * Math.cos(t), seg.c[1] + seg.r * Math.sin(t)]); }
  }
  return out;
}

/** Draw a geometry record into an SVG of viewBox 0 0 168 168 (140 px of drawing, centred): the picker's, a library tile's. */
export function drawPart(svg, g) {
  svg.innerHTML = '';
  const pieces = sketchPieces(g);
  if (!pieces.length) return;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const grow = (x, z) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
  for (const p of pieces) {
    if (p.kind === 'circle') { grow(p.c[0] - p.r, p.c[1] - p.r); grow(p.c[0] + p.r, p.c[1] + p.r); } else p.pts.forEach(([x, z]) => grow(x, z));
  }
  const s = 140 / Math.max(x1 - x0, z1 - z0, 1e-6);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const X = (x) => (84 + (x - cx) * s).toFixed(2), Y = (z) => (84 - (z - cz) * s).toFixed(2);
  const el = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); svg.append(e); return e; };
  for (const p of pieces) {
    if (p.kind === 'poly') el('path', { d: `M${p.pts.map(([x, z]) => `${X(x)} ${Y(z)}`).join(' L')} Z`, class: 'sp-shape' });
    else if (p.kind === 'circle') el('circle', { cx: X(p.c[0]), cy: Y(p.c[1]), r: (p.r * s).toFixed(2), class: 'sp-shape' });
    else if (p.kind === 'dash') el('path', { d: `M${X(p.pts[0][0])} ${Y(p.pts[0][1])} L${X(p.pts[1][0])} ${Y(p.pts[1][1])}`, class: 'sp-dash' });
    else if (p.kind === 'break') {
      // a break: the gap between two short zig-zags shows the part is longer than drawn
      const [[a, z], [b]] = p.pts;
      const zz = (dz) => `M${X(a)} ${Y(z + dz)} L${X(a + (b - a) * 0.35)} ${Y(z + dz + 0.03 / s * 40)} L${X(a + (b - a) * 0.65)} ${Y(z + dz - 0.03 / s * 40)} L${X(b)} ${Y(z + dz)}`;
      el('path', { d: `${zz(0.02 * (z1 - z0))} ${zz(-0.02 * (z1 - z0))}`, class: 'sp-break' });
    }
  }
}

// ------------------------------------------------------------------ the picker
/**
 * Part picker: family (grouped) + filterable size list + side-view drawing + one facts line.
 * state: {family, size, length, material, variant}; onChange() after every change.
 */
export function partPicker(app, state, onChange) {
  const famSel = h('select', { class: 'inp' }, PART_GROUPS.map((g) => h('optgroup', { label: g },
    PART_FAMILIES.filter((f) => f.group === g).map((f) => h('option', { value: f.id }, f.label)))));
  const filter = h('input', { class: 'inp', placeholder: 'Filter sizes (e.g. 3/8)', spellcheck: 'false' });
  const sizeSel = h('select', { class: 'inp sp-sizes', size: 7 });
  const info = h('div', { class: 'sp-info' });
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', '0 0 168 168');
  svg.classList.add('sp-svg');
  const fillSizes = () => {
    const q = filter.value.trim().toLowerCase().replace(/\s+/g, '');
    // a strut or hanger part's line says what it is beside its part number ("P1325 4-1/8 x 3-1/2", "67SS-3/8 3/8-16");
    // its whole name is the line's tooltip, and the filter reads both ("4-hole", "short spring", "clear")
    const strut = STRUT.has(state.family) || HANGERS.has(state.family);
    const items = sizesOf(state.family).map((n) => {
      const full = strut ? partName(normalizeSpec({ family: state.family, size: n, length: state.length })) : n;
      return { n, label: sizeLabel(state.family, n), full, find: `${sizeLabel(state.family, n)} ${full}`.toLowerCase().replace(/\s+/g, '') };
    }).filter((it) => !q || it.find.includes(q));
    const names = items.map((it) => it.n);
    sizeSel.innerHTML = '';
    for (const it of items) sizeSel.append(h('option', { value: it.n, ...(strut ? { title: it.full } : {}) }, it.label));
    if (names.includes(state.size)) sizeSel.value = state.size;
    requestAnimationFrame(centerSel);
  };
  const centerSel = () => {
    const i = sizeSel.selectedIndex;
    if (i < 0 || !sizeSel.options.length) return;
    const oh = sizeSel.scrollHeight / sizeSel.options.length;
    sizeSel.scrollTop = Math.max(0, i * oh - sizeSel.clientHeight / 2 + oh / 2);
  };
  const draw = () => {
    let g = null, facts = [];
    try {
      const spec = normalizeSpec({ ...state, length: state.length === 'auto' ? undefined : state.length });
      g = partGeom(spec);
      facts = partInfo(spec);
    } catch { /* unknown size */ }
    if (g) drawPart(svg, g); else svg.innerHTML = '';
    const pick = (k) => facts.find((f) => f.k === k)?.v;
    info.textContent = strutFacts(state) ?? [pick('Standard'), pick('Head') || pick('Nut') || pick('Washer') || pick('Size') || pick('Face') || pick('Shaft') || pick('Drill')].filter(Boolean).join(' · ');
  };
  famSel.value = state.family;
  famSel.onchange = () => {
    state.family = famSel.value;
    const n = normalizeSpec({ family: state.family });
    Object.assign(state, { size: n.size, length: n.length, material: n.material, variant: n.variant });
    filter.value = '';
    fillSizes(); draw(); onChange('family');
  };
  filter.oninput = () => { fillSizes(); };
  sizeSel.onchange = () => { state.size = sizeSel.value; draw(); onChange('size'); };
  fillSizes(); draw();
  const el = h('div', { class: 'section-picker part-picker' },
    h('div', { class: 'sp-row' }, famSel),
    h('div', { class: 'sp-row' }, filter),
    h('div', { class: 'sp-grid' }, sizeSel, svg),
    info);
  /** Choose a family / size (automation, the edit dialog). */
  const set = (spec) => {
    if (spec.family && partFamily(spec.family)) state.family = spec.family;
    const n = normalizeSpec({ ...state, ...spec });
    Object.assign(state, n, spec.length === 'auto' ? { length: 'auto' } : {});
    famSel.value = state.family;
    filter.value = '';
    fillSizes(); draw(); onChange('family');
  };
  const disable = (v) => { famSel.disabled = v; sizeSel.disabled = v; filter.disabled = v; };
  return { el, redraw: draw, state, set, disable, sizeSel };
}

// ------------------------------------------------------------------ the command
const STACK_WASHER = [{ value: 'none', label: 'None' }, { value: 'sae', label: 'Flat Washer (SAE)' }, { value: 'uss', label: 'Flat Washer (USS)' }];
const STACK_NUT = [{ value: 'none', label: 'None' }, { value: 'hex', label: 'Hex Nut' }, { value: 'jam', label: 'Jam Nut' }];
// (0.118.0) a structural bolt's stack: F436 hardened washers and a heavy hex nut (no lock washer in a structural joint)
const STACK_WASHER_STRUCT = [{ value: 'none', label: 'None' }, { value: 'f436', label: 'Hardened Washer (F436)' }];
const STACK_NUT_STRUCT = [{ value: 'none', label: 'None' }, { value: 'heavy', label: 'Heavy Hex Nut' }];
// under the nut on a tapered flange (S beams, C channels): a beveled washer, its slope on the flange's
const STACK_NUTW_STRUCT = [...STACK_WASHER_STRUCT, { value: 'bevel', label: 'Beveled Washer (F436)' }];
/** The stack's choices for a family: [under the head, nuts, under the nut]. */
export const stackChoices = (family) => (family === 'structural_bolt' ? [STACK_WASHER_STRUCT, STACK_NUT_STRUCT, STACK_NUTW_STRUCT] : [STACK_WASHER, STACK_NUT, STACK_WASHER]);
/**
 * A stack value carried over to another family's choices: a washer stays a washer and a nut a nut (a flat washer
 * becomes a hardened one on a structural bolt, a heavy hex nut a hex nut on a cap screw); 'none' stays 'none'.
 */
export function stackValueFor(family, kind, v) {
  if (!v || v === 'none') return 'none';
  const structural = family === 'structural_bolt';
  if (kind === 'washer') return structural ? (v === 'bevel' ? 'bevel' : 'f436') : v === 'uss' ? 'uss' : 'sae';
  return structural ? 'heavy' : v === 'jam' ? 'jam' : 'hex';
}

export class InsertPartCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    // (0.107.0) Placement is optional: with nothing picked the part goes in free, at the POSITION below (the origin to start)
    this.at = d.selection('at', 'Placement', {
      filter: new Set(['edge', 'face', 'sketchPoint']), multi: true, prompt: 'Select holes, faces or sketch points, or none', min: 0,
      describe: (it) => `${it.length} place${it.length > 1 ? 's' : ''}`,
    });
    const free0 = f?.at?.[0]?.kind === 'free' ? f.at[0] : null;
    this.posGroup = d.group('POSITION');
    this.px = d.value('x', 'X', { kind: 'length', expr: this.exprOf(free0, 'xParam', '0 in') });
    this.py = d.value('y', 'Y', { kind: 'length', expr: this.exprOf(free0, 'yParam', '0 in') });
    this.pz = d.value('z', 'Z', { kind: 'length', expr: this.exprOf(free0, 'zParam', '0 in') });
    this.along = d.dropdown('along', 'Points Along', ALONG_OPTIONS, free0?.along || '+Z');
    // for a tool call: these place the part when at is left out (the part is free); with at given they are ignored
    this.px.hint = 'Free part (at left out): X of the point it goes at (inches or an expression; default 0)';
    this.py.hint = 'Free part (at left out): Y of the point it goes at (default 0)';
    this.pz.hint = 'Free part (at left out): Z of the point it goes at (default 0; Z is up)';
    this.along.hint = 'Free part (at left out): the way the part\'s axis points: +Z (default), -Z, +X, -X, +Y or -Y';
    d.endGroup();
    this.free = new FreeHandle(this, [this.px, this.py, this.pz], () => this.isFree());
    // a tool call starts from the defaults and leaves the user's remembered part alone
    this.byAutomation = !!app.automationOpening;
    const last = this.byAutomation ? { stack: { headWasher: 'none', nut: 'none', nutWasher: 'none', lock: false } } : (app.prefs.partSpec || {});
    const spec0 = normalizeSpec(f?.spec || { family: last.family || 'hex_cap_screw', size: last.size, length: last.length, material: last.material, variant: last.variant });
    this.ps = { ...spec0 };
    this.picker = partPicker(app, this.ps, (what) => { this.syncInputs(what); this.dlg._changed('part'); });
    d.custom(this.picker.el);
    this.dlg.inputs.set('part', { id: 'part', type: 'custom', label: 'Part', valid: () => !!this.ps.family, row: this.picker.el });
    this.len = d.dropdown('length', 'Length', lengthOptions(this.ps.family, this.ps.size, this.ps.length), String(this.ps.length ?? ''));
    this.mat = d.dropdown('material', 'Material', materialsOf(this.ps.family, this.ps.size).map((m) => ({ value: m.id, label: m.pick })), this.ps.material);
    // automation: a material by id, by its name, or in words ("grade 8", "stainless")
    this.mat.apply = (v) => {
      const t = String(v ?? '').trim().toLowerCase();
      const opts = materialsOf(this.ps.family, this.ps.size);
      const hit = opts.find((m) => m.id === t || m.label.toLowerCase() === t || m.pick.toLowerCase() === t) || opts.find((m) => materialMatches(m.id, t));
      if (!hit) throw inputError(`Material: "${v}" is not a material of ${partFamily(this.ps.family).label} (${opts.map((m) => `${m.id} = ${m.pick}`).join(', ')})`);
      this.mat.value = hit.id; this.mat.el.value = hit.id; this.ps.material = hit.id;
      this.dlg._changed('material');
    };
    this.variant = d.dropdown('variant', 'Type', variantsOf(this.ps.family, this.ps.size) || [{ value: '', label: '' }], this.ps.variant || '');
    this.fit = d.check('fit', 'Fit to Hole', f ? !!f.fit : last.fit !== false);
    // what Fit to Hole chose, read back from the preview ("Fitted: 3/8-16 x 1-1/2")
    this.fitNote = d.info('');
    this.fitNote.style.display = 'none';
    this.offs.push(app.on('previewOk', (r) => this.showFitted(r)));
    this.offs.push(app.on('previewError', () => this.showFitted(null)));
    const st = f?.stack || last.stack || {};
    this.stackGroup = d.group('FASTENER STACK');
    const [W0, N0, NW0] = stackChoices(this.ps.family);
    const pickOf = (opts, v) => (opts.some((o) => o.value === v) ? v : opts[1]?.value || 'none');
    this.headW = d.dropdown('headWasher', 'Under Head', W0, pickOf(W0, stackValueFor(this.ps.family, 'washer', st.headWasher === 'bevel' ? 'f436' : st.headWasher)));
    this.nut = d.dropdown('nut', 'Nut', N0, stackValueFor(this.ps.family, 'nut', st.nut));
    this.nutW = d.dropdown('nutWasher', 'Under Nut', NW0, stackValueFor(this.ps.family, 'washer', st.nutWasher));
    this.stackKind = this.ps.family === 'structural_bolt';
    this.lock = d.check('lock', 'Lock Washer', !!st.lock);
    d.endGroup();
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.angle = d.value('angle', 'Rotation', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '0 deg') });
    this.offset = d.value('offset', 'Offset', { kind: 'length', expr: this.exprOf(f, 'offsetParam', '0 in') });
    // what is inserted rides on the part it goes into (Move/Copy and machine axes carry it); on unless turned off last
    // time (remembered like Fit to Hole); parts saved before 0.8 do not
    this.anchor = d.check('anchor', 'Anchor to Part', f ? !!f.anchor : last.anchor !== false);
    this.anchor.row.querySelector(':scope > label').title = 'What is inserted (with its washers and nut) rides on the part it goes into: when that part moves, it moves too';
    if (f) {
      this.at.set((f.at || []).filter((a) => a.kind !== 'free').map((a) => (a.kind === 'edge' || a.kind === 'face' ? { ...a, bodyId: a.body } : a.kind === 'sketchPoint' ? { kind: 'sketchPoint', sketch: a.sketch, id: a.id, key: `${a.sketch}:${a.id}` } : a)));
    } else {
      const pre = app.selection.filter((s) => s.kind === 'edge' || s.kind === 'face' || s.kind === 'sketchPoint');
      if (pre.length) this.at.set(pre);
    }
    d.onChange((id) => {
      if (id === 'length') this.ps.length = partFamily(this.ps.family)?.lengthKind === 'grip' ? this.len.value : Number(this.len.value);
      if (id === 'material') this.ps.material = this.mat.value;
      if (id === 'variant') { this.ps.variant = this.variant.value; this.picker.redraw(); }
      if (id === 'length' || id === 'material') this.picker.redraw();
      if (id === 'fit' || id === 'nut' || id === 'at') this.layout();
      if (id === 'fit' && !this.fit.value) this.showFitted(null);
    });
    this.syncInputs('init');
  }

  /** Length / material / type follow the picked family and size. */
  syncInputs(what) {
    const ps = this.ps;
    const fam = partFamily(ps.family);
    if (what === 'family' || what === 'size' || what === 'init') {
      // a strut part comes in the finishes its maker prints for it
      const ms = materialsOf(ps.family, ps.size);
      if (!ms.some((m) => m.id === ps.material)) ps.material = ms[0]?.id;
      fillSelect(this.mat, ms.map((m) => ({ value: m.id, label: m.pick })), ps.material);
    }
    if (what === 'family' || what === 'size' || what === 'init') {
      // the types this size comes in (a #10 nut has no jam nut)
      const vs = variantsOf(ps.family, ps.size) || [];
      if (vs.length && !vs.some((v) => v.value === ps.variant)) ps.variant = vs[0].value;
      fillSelect(this.variant, vs, ps.variant || '');
    }
    if (what === 'family' || what === 'size' || what === 'init') {
      const opts = lengthOptions(ps.family, ps.size, ps.length);
      const cur = ps.length === null || ps.length === 'auto' ? null : String(ps.length);
      const has = opts.some((o) => o.value === cur);
      if (!has && opts.length) {
        const n = normalizeSpec({ ...ps, length: undefined });
        ps.length = n.length;
      }
      fillSelect(this.len, opts, String(ps.length ?? ''));
      if (what !== 'init') this.picker.redraw();
    }
    // a structural bolt's stack offers F436 washers and a heavy hex nut, a cap screw's flat washers and hex nuts: the
    // choices change with the family, each one carried over (a nut stays a nut)
    const structural = ps.family === 'structural_bolt';
    if (STACK_FAMILIES.has(ps.family) && structural !== this.stackKind) {
      this.stackKind = structural;
      const [W, N, NW] = stackChoices(ps.family);
      fillSelect(this.headW, W, stackValueFor(ps.family, 'washer', this.headW.value));
      fillSelect(this.nut, N, stackValueFor(ps.family, 'nut', this.nut.value));
      fillSelect(this.nutW, NW, stackValueFor(ps.family, 'washer', this.nutW.value));
    }
    this.layout();
  }

  layout() {
    const fam = partFamily(this.ps.family);
    const fits = fitsHole(this.ps.family);
    // (a rod hung from a clamp takes the clamp's rod size, not a length: its Length stays)
    const free = this.isFree();
    const fitOn = FIT_FAMILIES.has(this.ps.family) && this.fit.value && !free;
    this.posGroup.show(free);
    this.dlg.show('length', !!fam.lengthKind && !fitOn);
    // one material only (rivets, bearings, motors): the card and the bill of materials still say what it is
    this.dlg.show('material', materialsOf(this.ps.family, this.ps.size).length > 1);
    this.dlg.show('variant', (variantsOf(this.ps.family, this.ps.size) || []).length > 1);
    // a free part has no hole to fit and no part to ride on
    this.dlg.show('fit', fits && !free);
    this.dlg.show('anchor', !free);
    this.stackGroup.show(STACK_FAMILIES.has(this.ps.family));
    const hasNut = this.nut.value !== 'none';
    this.dlg.show('nutWasher', hasNut);
    // (structural joints take no lock washer)
    this.dlg.show('lock', hasNut && this.ps.family !== 'structural_bolt');
    // with Fit to Hole on, the size comes from the hole (screws) — the list still sets the size used off a hole
    this.dlg.refresh();
  }

  /** Nothing picked: the part is free (POSITION). */
  isFree() { return !this.at.items.length; }
  updateManips() { this.free?.sync(); }
  freeEntry() { return { kind: 'free', xParam: this.px.value, yParam: this.py.value, zParam: this.pz.value, along: this.along.value }; }

  /** No preview (no placement, an invalid input): nothing was fitted. */
  changed(id) {
    super.changed(id);
    if (!this.at?.items.length || !this.dlg?.allValid()) this.showFitted(null);
  }

  /** The sizes Fit to Hole picked, from the preview's parts (screws, rivets: not their washers and nuts). */
  showFitted(r) {
    const el = this.fitNote;
    if (!el) return;
    const on = fitsHole(this.ps.family) && this.fit.value && !this.isFree();
    const mains = on && r ? (r.bodies || []).map((b) => b.meta?.part).filter((p) => p && p.role === 'part') : [];
    if (!mains.length) { el.style.display = 'none'; return; }
    const counts = new Map();
    for (const p of mains) { const k = fittedLabel(p); counts.set(k, (counts.get(k) || 0) + 1); }
    el.textContent = `Fitted: ${[...counts].map(([k, n]) => (counts.size > 1 || n > 1 ? `${k} (${n})` : k)).join(', ')}`;
    el.style.display = '';
  }

  /** The part picker as plain inputs for automation (the MCP bridge). */
  automationInputs() {
    return [
      {
        id: 'part', label: 'Part', type: 'text', value: partName(this.specNow()), first: true,
        hint: 'The part in words, e.g. "3/8-16 x 1 hex cap screw", "#10 x 3/4 self-drilling screw", "1/8 rivet 4-2", "6204 bearing", "NEMA 23 stepper"',
        apply: (v) => {
          const { matches, refused } = searchParts(String(v ?? ''), { limit: 1 });
          const hit = matches[0];
          if (refused) throw inputError(`Part: ${refused} (find_part shows what it has)`);
          if (!hit) throw inputError(`Part: nothing in the library matches "${v}" (e.g. 3/8-16 x 1 hex cap screw, 1/4 flat washer, #8 x 1/2 zip screw, 6204 bearing, NEMA 17 stepper)`);
          // a guess (no size, a length that is not stock) is not placed quietly: say what to ask for
          if (hit.notes?.length) throw inputError(`Part: "${v}": ${hit.notes.join('; ')} — give the part exactly, e.g. "${hit.name}"`);
          this.picker.set(hit.spec);
          this.syncInputs('family');
          if (hit.spec.length !== undefined && hit.spec.length !== null) { this.ps.length = hit.spec.length; fillSelect(this.len, lengthOptions(this.ps.family, this.ps.size, hit.spec.length), String(hit.spec.length)); }
          // a length in the words ("x 2") means that length: Fit to Hole off unless the call turns it on (fit comes later)
          if (/\bx\s*\d/i.test(String(v)) && FIT_FAMILIES.has(this.ps.family) && partFamily(this.ps.family)?.lengthKind) { this.fit.value = false; this.dlg._changed('fit'); }
          this.dlg._changed('part');
        },
      },
      {
        id: 'size', label: 'Size', type: 'text', value: this.ps.size, first: true,
        hint: `A size of the chosen part (e.g. ${sizesOf(this.ps.family).slice(0, 4).join(', ')})`,
        apply: (v) => {
          const size = sizesOf(this.ps.family).find((s) => s.toLowerCase() === String(v ?? '').trim().toLowerCase());
          if (!size) throw inputError(`Size: "${v}" is not a size of ${partFamily(this.ps.family).label} (${sizesOf(this.ps.family).join(', ')})`);
          this.picker.set({ size });
          this.syncInputs('size');
          this.dlg._changed('part');
        },
      },
    ];
  }

  specNow() {
    const kind = partFamily(this.ps.family)?.lengthKind;
    const length = kind ? (kind === 'grip' ? this.len.value : Number(this.len.value)) : null;
    return normalizeSpec({ family: this.ps.family, size: this.ps.size, length, material: this.mat.value, variant: this.variant.value || undefined });
  }

  stackNow() {
    if (!STACK_FAMILIES.has(this.ps.family)) return null;
    return { headWasher: this.headW.value, nut: this.nut.value, nutWasher: this.nut.value === 'none' ? 'none' : this.nutW.value, lock: this.nut.value !== 'none' && this.ps.family !== 'structural_bolt' && this.lock.value };
  }

  atDoc(items) {
    return items.map((i) => {
      if (i.kind === 'sketchPoint') return { kind: 'sketchPoint', sketch: i.sketch, id: i.id };
      if (i.kind === 'edge' || i.kind === 'face') {
        const ref = i.sig ? { kind: i.kind, body: i.body || i.bodyId, sig: i.sig } : { kind: i.kind, body: i.bodyId, index: i.i };
        return i.kind === 'face' ? { ...ref, p: i.p || null } : ref;
      }
      return { kind: 'origin' };
    });
  }

  docForm() {
    const free = this.isFree();
    return {
      id: this.editing?.id || '__preview', type: 'part', spec: this.specNow(), fit: !free && fitsHole(this.ps.family) && this.fit.value,
      stack: this.stackNow(), at: free ? [this.freeEntry()] : this.atDoc(this.at.items), flip: this.flip.value, angleParam: this.angle.value, offsetParam: this.offset.value,
      anchor: !free && this.anchor.value, _pos: free ? this.free.pos() : null,
    };
  }

  async fill(f, doc) {
    const items = this.at.items;
    const free = this.isFree();
    const refs = await this.refs(items.filter((i) => i.kind === 'edge' || i.kind === 'face'));
    let k = 0;
    if (free) {
      f.at = [{
        ...writeFreeParams(this, f, doc, f.at?.[0], [['xParam', this.px, 'length', 'Part position X'], ['yParam', this.py, 'length', 'Part position Y'], ['zParam', this.pz, 'length', 'Part position Z']]),
        along: this.along.value,
      }];
    } else f.at = items.map((i) => {
      if (i.kind === 'edge' || i.kind === 'face') {
        const r = refs[k++];
        return i.kind === 'face' ? { kind: 'face', body: r.body, sig: r.sig, p: i.p || null } : { kind: 'edge', body: r.body, sig: r.sig };
      }
      if (i.kind === 'sketchPoint') return { kind: 'sketchPoint', sketch: i.sketch, id: i.id };
      return { kind: 'origin' };
    });
    f.spec = this.specNow();
    f.fit = !free && fitsHole(this.ps.family) && this.fit.value;
    f.stack = this.stackNow();
    f.anchor = !free && this.anchor.value;
    f.flip = this.flip.value;
    this.param(f, doc, 'angleParam', this.angle, 'angle', 'Part rotation');
    this.param(f, doc, 'offsetParam', this.offset, 'length', 'Part offset');
    // remember the last part like Insert Frame remembers its section; Fit to Hole and the stack only from the parts
    // that have them (a nut in between does not switch Fit to Hole off for the next screw)
    if (!this.byAutomation) {
      const prev = this.app.prefs.partSpec || {};
      this.app.prefs.partSpec = {
        ...f.spec,
        fit: FIT_FAMILIES.has(f.spec.family) && !free ? f.fit : (prev.fit ?? true),
        stack: STACK_FAMILIES.has(f.spec.family) ? f.stack : (prev.stack || null),
        // Anchor to Part from new inserts only (an edited part saved before 0.8 opens with it off)
        anchor: this.editing || free ? (prev.anchor ?? true) : f.anchor,
      };
      this.app.savePrefs();
    }
  }

  afterAdd(f, doc) {
    const fam = partFamily(f.spec.family);
    f.name = doc.nextName(fam.label.replace(/\s*\(.*\)$/, ''));
  }

  /** Placement takes hole edges (round), faces and sketch points; a body pick on a face counts as that face. */
  acceptPick(sel, it) {
    if (sel.id !== 'at') return true;
    return it.kind !== 'edge' || isRoundEdge(this.app, it);
  }
}

/**
 * Whether a picked edge is round (a straight edge has no axis to put a part on): a cheap test on the display polyline.
 * Insert Part's placement and the Parts Library's drops both ask it.
 */
export function isRoundEdge(app, it) {
  const b = app.vp.bodies.get(it.bodyId);
  const ranges = b?.data?.edgeRanges;
  if (!ranges) return true;
  const s0 = ranges[it.i * 2], c = ranges[it.i * 2 + 1];
  if (c < 6) return false;
  const ep = b.data.edgePositions;
  const p = (k) => [ep[k * 3], ep[k * 3 + 1], ep[k * 3 + 2]];
  const a = p(s0), m = p(s0 + Math.floor(c / 2)), e = p(s0 + c - 1);
  const ab = [m[0] - a[0], m[1] - a[1], m[2] - a[2]], ae = [e[0] - a[0], e[1] - a[1], e[2] - a[2]];
  const cr = Math.hypot(ab[1] * ae[2] - ab[2] * ae[1], ab[2] * ae[0] - ab[0] * ae[2], ab[0] * ae[1] - ab[1] * ae[0]);
  return !(cr < 1e-9 && Math.hypot(...ae) > 1e-6);
}

/** Size and length of a placed part in shop words: "3/8-16 x 1-1/2", "1/8 rivet, grip 4-2". */
function fittedLabel(p) {
  if (p.family === 'blind_rivet') return `${p.size} rivet, grip ${p.length}`;
  if (typeof p.length === 'number') return `${p.size} x ${fracName(p.length)}`;
  return p.size;
}

/** Replace a dropdown's options and pick a value (falls back to the first option). */
function fillSelect(inp, options, value) {
  const sel = inp.el;
  sel.innerHTML = '';
  for (const o of options) sel.append(h('option', { value: o.value }, o.label));
  inp.options = options;
  sel.value = options.some((o) => o.value === value) ? value : (options[0]?.value ?? '');
}
