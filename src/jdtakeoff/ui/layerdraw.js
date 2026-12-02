// The sheet drawn from its own lines and words, a layer at a time (0.32.0): what the layer classifier put in a class
// that is hidden is simply not drawn, so every door, every wall, every tag can go with one click, and the lines can be
// coloured by their class to see what the reader made of them. Canvas only (no DOM): the sheet view calls it for the
// whole-sheet picture and for the sharp part in sight.
//
//   drawLayers(ctx, layered, { transform, offset, w, h, clip })   the page's primitives into ctx: transform = pdf.js's
//                                                                 viewport transform (points -> px), offset = the px at
//                                                                 the top left, clip = the sheet points in view (a cull)
//   hitLayers(layered, x, y, tol) -> { kind: 'path' | 'word', i, cls } | null   what is drawn at a sheet point
//   layered = { pg, words, cls: { paths, words, glyphs } (class index per primitive), boxes (each path's box, from
//               classifyPage), hidden: Set(class ids), colour: bool }
import { LAYER_IDS, layerShown } from '../engine/layers.js';

// the colors of the classes on white paper when "Color by layer" is on: the TAKEOFF workspace's system hues
// (src/view/viewport.js COLORS: supply blue, return green, exhaust gold, outside teal, transfer
// violet) deepened to read on paper; the rest in the review's own words: to-check yellow for what was not read
export const LAYER_COLORS = {
  'duct.SA': '#2d6db0', 'duct.RA': '#2f8a4e', 'duct.EA': '#9a7420', 'duct.OA': '#2a8f8f', 'duct.TA': '#6c5fa8', duct: '#2d6db0',
  'duct.unread': '#d08a00',
  device: '#2f8a4e', 'equip.vav': '#8a6a1e', 'equip.unit': '#6b7887', equip: '#6b7887',
  'tag.size': '#2d6db0', 'tag.device': '#2f8a4e', 'tag.room': '#6c5fa8', 'tag.keynote': '#9a4a1e', 'tag.mark': '#b03070', 'tag.equip': '#8a6a1e', 'tag.leader': '#6b7887', tag: '#6b7887',
  'text.title': '#1d2833', 'text.dim': '#6c5fa8', 'text.note': '#3d4a58', 'text.table': '#3d4a58', text: '#3d4a58',
  dim: '#6c5fa8', 'grid.line': '#f08a24', 'grid.bubble': '#f08a24', grid: '#f08a24',
  'arch.wall': '#5a6876', 'arch.door': '#c48a1e', 'arch.window': '#4a9ad0', 'arch.fixture': '#9aa5b1', 'arch.hidden': '#b0b8c0', 'arch.other': '#9aa5b1', arch: '#9aa5b1',
  'hatch.fill': '#e3e7ea', 'hatch.mask': '#ffffff', 'hatch.pattern': '#cfd5db', hatch: '#cfd5db',
  'sheet.border': '#1d2833', 'sheet.titleblock': '#3d4a58', 'sheet.table': '#3d4a58', 'sheet.legend': '#3d4a58', sheet: '#3d4a58',
  symbol: '#b03070', pipe: '#1f4fa0', hidden: '#6b7887', heavy: '#1d2833', image: '#c0c8d0', other: '#e0533f',
};

/** Whether primitive of class index `ci` is drawn. */
const shown = (layered, ci) => layerShown(LAYER_IDS[ci] || 'other', layered.hidden);

/**
 * Draws the page's lines, fills and words into `ctx`. transform: pdf.js's viewport transform at the scale drawn
 * (sheet points -> page px, the page's /Rotate applied, y down); offset: the page px at the canvas's top left;
 * w, h: the canvas size in px.
 */
export function drawLayers(ctx, layered, { transform, offset = [0, 0], w, h, clip = null }) {
  const { pg, words, cls, colour, boxes } = layered;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  const [a, b, c, d, e, f] = transform;
  ctx.setTransform(a, b, c, d, e - offset[0], f - offset[1]);
  const scale = Math.sqrt(Math.abs(a * d - b * c)) || 1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const P = pg.paths, S = pg.segs, Cv = pg.curves;
  const minW = 0.6 / scale; // a hairline stays a pixel wide
  const white = (hex) => /^#f[0-9a-f]f[0-9a-f]f[0-9a-f]$/i.test(hex || '');
  // in the page's own order (a white mask drawn after a line covers it, as on the sheet); a path outside the part
  // drawn (clip, sheet points) is skipped
  const cx0 = clip ? clip[0] - 2 : -Infinity, cy0 = clip ? clip[1] - 2 : -Infinity, cx1 = clip ? clip[2] + 2 : Infinity, cy1 = clip ? clip[3] + 2 : Infinity;
  for (let pi = 0; pi < P.length; pi++) {
    const p = P[pi];
    const ci = cls.paths[pi];
    if (!shown(layered, ci)) continue;
    if (!p.n && !p.nc) continue;
    if (boxes && (boxes[pi * 4 + 2] < cx0 || boxes[pi * 4] > cx1 || boxes[pi * 4 + 3] < cy0 || boxes[pi * 4 + 1] > cy1)) continue;
    ctx.beginPath();
    let last = null;
    for (let k = p.s; k < p.s + p.n; k++) {
      const s = S[k];
      if (!last || last[0] !== s.x1 || last[1] !== s.y1) ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      last = [s.x2, s.y2];
    }
    for (let k = p.c0; k < p.c0 + p.nc; k++) {
      const q = Cv[k].q;
      if (!last || last[0] !== q[0] || last[1] !== q[1]) ctx.moveTo(q[0], q[1]);
      ctx.bezierCurveTo(q[2], q[3], q[4], q[5], q[6], q[7]);
      last = [q[6], q[7]];
    }
    const col = colour ? LAYER_COLORS[LAYER_IDS[ci]] || LAYER_COLORS.other : null;
    if (p.paint === 'f' || p.paint === 'b') {
      ctx.closePath();
      // (a white fill is a mask behind text or a symbol's face: it stays white, whatever its layer's colour)
      ctx.fillStyle = col && !white(p.fill) ? col : p.fill || '#000000';
      ctx.fill();
    }
    if (p.paint === 's' || p.paint === 'b') {
      ctx.strokeStyle = col || p.color || '#000000';
      const lw = Math.max(minW, p.w || 0);
      ctx.lineWidth = lw;
      // (pageread keeps whether a line is dashed, not its pattern: a dash of four widths, a gap of three)
      ctx.setLineDash(p.dash ? (Array.isArray(p.dash) ? p.dash : [Math.max(2, 4 * lw), Math.max(1.5, 3 * lw)]) : []);
      ctx.stroke();
    }
  }
  // words: each along its baseline in a plain sans (the sheet's own fonts are not loaded here: the words read are
  // what the review has)
  ctx.setLineDash([]);
  for (let wi = 0; wi < words.length; wi++) {
    const ci = cls.words[wi];
    if (!shown(layered, ci)) continue;
    const wd = words[wi];
    if (!wd.t) continue;
    if (clip && (wd.x1 < cx0 || wd.x0 > cx1 || Math.max(wd.y0, wd.y1) < cy0 || Math.min(wd.y0, wd.y1) > cy1)) continue;
    ctx.save();
    // from its first glyph's origin on the baseline (the box's corner when the glyphs are not at hand)
    const g0 = wd.gi?.length && pg.glyphs?.[wd.gi[0]] ? pg.glyphs[wd.gi[0]] : null;
    ctx.translate(g0 ? g0.x : wd.x0, g0 ? g0.y : wd.y0);
    const ang = ((wd.ang || 0) * Math.PI) / 180;
    ctx.rotate(ang);
    ctx.scale(1, -1);
    ctx.font = `${Math.max(1, wd.size || 6)}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = colour ? LAYER_COLORS[LAYER_IDS[ci]] || LAYER_COLORS.other : '#000000';
    ctx.textBaseline = 'alphabetic';
    // the word squeezed or stretched to the width it had on the sheet (a0..a1 along its baseline)
    const have = ctx.measureText(wd.t).width || 1;
    const along = wd.a1 != null && wd.a0 != null ? Math.abs(wd.a1 - wd.a0) : Math.abs(Math.cos(ang)) > 0.5 ? Math.abs(wd.x1 - wd.x0) : Math.abs(wd.y1 - wd.y0);
    const sx = along > 0.5 ? along / have : 1;
    ctx.scale(Math.max(0.3, Math.min(2.5, sx)), 1);
    ctx.fillText(wd.t, 0, g0 ? 0 : -(wd.size || 6) * 0.22);
    ctx.restore();
  }
  // pictures: a faint box where each sits (its pixels are not kept)
  if (pg.images?.length && shown(layered, LAYER_IDS.indexOf('image'))) {
    ctx.strokeStyle = LAYER_COLORS.image;
    ctx.lineWidth = minW;
    for (const im of pg.images) ctx.strokeRect(im.x0, im.y0, im.x1 - im.x0, im.y1 - im.y0);
  }
  ctx.restore();
}

/** What is drawn at sheet point (x, y), the nearest within `tol` points: { kind, i, cls } or null. */
export function hitLayers(layered, x, y, tol = 2) {
  const { pg, words, cls } = layered;
  let best = null, bd = Infinity;
  // words first (a word over a line is what the click meant)
  for (let wi = 0; wi < words.length; wi++) {
    if (!shown(layered, cls.words[wi])) continue;
    const w = words[wi];
    if (x >= w.x0 - tol && x <= w.x1 + tol && y >= Math.min(w.y0, w.y1) - tol && y <= Math.max(w.y0, w.y1) + tol) {
      const d = Math.hypot(x - w.cx, y - w.cy) * 0.25;
      if (d < bd) { bd = d; best = { kind: 'word', i: wi, cls: LAYER_IDS[cls.words[wi]] }; }
    }
  }
  if (best) return best;
  const S = pg.segs, P = pg.paths, Cv = pg.curves;
  for (let pi = 0; pi < P.length; pi++) {
    if (!shown(layered, cls.paths[pi])) continue;
    const p = P[pi];
    const reach = tol + (p.w || 0) / 2;
    for (let k = p.s; k < p.s + p.n; k++) {
      const s = S[k];
      const vx = s.x2 - s.x1, vy = s.y2 - s.y1, l2 = vx * vx + vy * vy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - s.x1) * vx + (y - s.y1) * vy) / l2)) : 0;
      const d = Math.hypot(x - s.x1 - vx * t, y - s.y1 - vy * t);
      if (d <= reach && d < bd) { bd = d; best = { kind: 'path', i: pi, cls: LAYER_IDS[cls.paths[pi]] }; }
    }
    for (let k = p.c0; k < p.c0 + p.nc; k++) {
      const q = Cv[k].q;
      for (let j = 0; j <= 8; j++) {
        const u = j / 8, mt = 1 - u;
        const bx = mt * mt * mt * q[0] + 3 * mt * mt * u * q[2] + 3 * mt * u * u * q[4] + u * u * u * q[6];
        const by = mt * mt * mt * q[1] + 3 * mt * mt * u * q[3] + 3 * mt * u * u * q[5] + u * u * u * q[7];
        const d = Math.hypot(x - bx, y - by);
        if (d <= reach + 1 && d < bd) { bd = d; best = { kind: 'path', i: pi, cls: LAYER_IDS[cls.paths[pi]] }; }
      }
    }
  }
  return best;
}
