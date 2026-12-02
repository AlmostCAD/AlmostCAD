// A shop drawing's paper and title strip (0.64.0, both, as two templates): the layouts of the
// sheets the shop's full shop drawings go on - a 36 x 48 sheet standing portrait with the title strip along its bottom,
// and a 42 x 30 sheet lying landscape with the strip down its right side. Each strip carries the record of trade
// coordination, the drawing notes, the revisions, the key plan, the disclaimer, the logo and the job's own fields (job
// title, drawing title, drawn by, scale, date, job number, drawing number). Pure: titleblock.js layouts.
//
//   SHOP_SHEETS     { bottom, side }: { label, size, orient, titleBlock }
//   SHOP_SCALES     [[paper inches per model inch, words]] the scales a duct plan is drawn at
//   shopStyle       a shop drawing's drawing style (architectural scales, feet and inches)
//   shopTiles(ext, area, scale, { has, pad })   the plan cut into the areas a sheet each shows at the scale:
//       [{ box: [x0, y0, x1, y1] (plan inches), col, row, match: [{ side, to }] }] (to: the index of the tile beside)
//   dwgNoAt(first, i, n)   the i-th sheet's drawing number of n from the first one's (SD-101 -> SD-102 ...)
//   keyPlanOf(items, { single })   a key plan's outlines from a duct plan's items (ductplan.js): { ext, polys } - the
//                          duct by its outlines, or (single, 0.82.0) by its center lines

const cell = (field, extra = {}) => ({ w: 1, field, size: 0.12, ...extra });
const one = (field, extra) => ({ h: 1, cells: [cell(field, extra)] });

/** The job's own fields: job title and drawing title (written on several lines), drawn by / scale / date, job and drawing numbers. */
function jobRows(scaleH) {
  return [
    { h: 1.5, cells: [cell('project', { label: 'JOB TITLE', size: 0.13, align: 'center' })] },
    { h: 1.5, cells: [cell('title', { label: 'DRAWING TITLE', size: 0.16, align: 'center' })] },
    { h: scaleH, cells: [cell('drawn', { label: 'DRAWN BY', size: 0.1, align: 'center' }), cell('scale', { size: 0.1, align: 'center' }), cell('date', { size: 0.1, align: 'center' })] },
    { h: scaleH, cells: [cell('code', { label: 'JOB NUMBER', size: 0.11, align: 'center' }), cell('dwgNo', { label: 'DRAWING NO.', size: 0.14, align: 'center' })] },
  ];
}

export const SHOP_SHEETS = Object.freeze({
  bottom: {
    label: '36 x 48 portrait, title strip along the bottom',
    size: 'ARCH-E', orient: 'portrait',
    // 36" less the border's two 3/8" insets wide, 3.4" deep; the blocks' widths in inches (layout weights: 100 at most)
    titleBlock: {
      w: 35.25, h: 3.4,
      cols: [
        { w: 6.32, rows: [one('trades')] },
        { w: 6.1, rows: [one('notes')] },
        { w: 8.65, rows: [one('revisions')] },
        { w: 3.31, rows: [one('keyplan')] },
        { w: 3.37, rows: [one('disclaimer')] },
        { w: 3.59, rows: [one('logo')] },
        { w: 3.91, rows: jobRows(0.8) },
      ],
    },
  },
  side: {
    label: '42 x 30 landscape, title strip down the right',
    size: 'ARCH-E1', orient: 'landscape',
    // 4.25" wide, the full height inside the border (30" less its insets)
    titleBlock: {
      w: 4.25, h: 29.25,
      cols: [{
        w: 1,
        rows: [
          { h: 5.2, cells: [cell('trades')] },
          { h: 3.8, cells: [cell('notes')] },
          { h: 5, cells: [cell('revisions')] },
          { h: 3.2, cells: [cell('keyplan')] },
          { h: 2.4, cells: [cell('logo')] },
          { h: 2.6, cells: [cell('disclaimer')] },
          ...jobRows(0.75).map((r) => ({ ...r, h: r.h === 1.5 ? 1.55 : r.h })),
        ],
      }],
    },
  },
});

/** The scales a duct plan is drawn at, as paper inches per model inch, and their words. */
export const SHOP_SCALES = [[1 / 48, '1/4" = 1\'-0"'], [1 / 96, '1/8" = 1\'-0"'], [1 / 64, '3/16" = 1\'-0"'], [1 / 32, '3/8" = 1\'-0"'], [1 / 24, '1/2" = 1\'-0"']];

/** A shop drawing's style: architectural scales, feet and inches to the sixteenth (10'-4 1/2"). */
export const shopStyle = () => ({ scaleForm: 'arch', dim: 'ftin', denom: 16 });

/** Paper (inches) kept clear round a duct plan in its drawing area: its label under it and a margin. */
export const PLAN_MARGIN = { side: 0.4, label: 0.8 };

/**
 * A takeoff's plan cut into equal areas each a sheet shows at the scale (see the header): ext [x0, y0, x1, y1] plan
 * inches (the duct's extent), area { w, h } paper inches the plan may fill, scale paper inches per model inch, has(box)
 * true when a box holds some of the duct (an area with none is no sheet), pad inches kept round the duct. Reading order:
 * the top row first (north up), left to right. One tile when the whole plan fits.
 */
export function shopTiles(ext, area, scale, { has = () => true, pad = 24 } = {}) {
  if (!ext || !(scale > 0)) return [];
  const E = [ext[0] - pad, ext[1] - pad, ext[2] + pad, ext[3] + pad];
  const mw = Math.max(1, area.w - 2 * PLAN_MARGIN.side) / scale, mh = Math.max(1, area.h - PLAN_MARGIN.side - PLAN_MARGIN.label) / scale;
  const cols = Math.max(1, Math.ceil((E[2] - E[0]) / mw - 1e-9)), rows = Math.max(1, Math.ceil((E[3] - E[1]) / mh - 1e-9));
  const tw = (E[2] - E[0]) / cols, th = (E[3] - E[1]) / rows;
  const grid = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const box = [E[0] + c * tw, E[3] - (r + 1) * th, E[0] + (c + 1) * tw, E[3] - r * th];
      if (cols * rows === 1 || has(box)) grid.push({ box, col: c, row: r, match: [] });
    }
  }
  const at = new Map(grid.map((t, i) => [`${t.col},${t.row}`, i]));
  for (const t of grid) {
    for (const [side, dc, dr] of [['left', -1, 0], ['right', 1, 0], ['top', 0, -1], ['bottom', 0, 1]]) {
      const j = at.get(`${t.col + dc},${t.row + dr}`);
      if (j != null) t.match.push({ side, to: j });
    }
  }
  return grid;
}

/** The i-th (0-based) of n sheets' drawing number from the first's: a number at its end counts on (SD-101, SD-102; M-09, M-10), else -1, -2 ... (only when there are several). */
export function dwgNoAt(first, i, n = 2) {
  const s = String(first || '').trim();
  const m = /^(.*?)(\d+)$/.exec(s);
  if (m) {
    const v = String(Number(m[2]) + i);
    return m[1] + (v.length < m[2].length ? v.padStart(m[2].length, '0') : v);
  }
  if (n <= 1) return s;
  return s ? `${s}-${i + 1}` : String(i + 1);
}

/**
 * A key plan's outlines from a duct plan's items (ductplan.js planItems): the duct, boxes and units by their outlines;
 * (0.82.0, update E2) with `single` the duct by its center lines (single line), boxes, units, risers by their outlines.
 */
export function keyPlanOf(items, { single = false } = {}) {
  const polys = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items || []) {
    if (!it.hides) continue;
    if (single && it.mi != null && !it.vertical && it.center?.length) {
      for (const pl of it.center) {
        if (pl.length < 4) continue;
        for (let k = 0; k + 1 < pl.length; k += 2) { const x = pl[k], y = pl[k + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        polys.push(pl.slice());
      }
      continue;
    }
    for (const f of it.feet || []) {
      if (!Array.isArray(f) || f.length < 3) continue;
      const pl = [];
      for (const p of f) {
        pl.push(p[0], p[1]);
        if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
      }
      pl.push(f[0][0], f[0][1]);
      polys.push(pl);
    }
  }
  return x0 <= x1 ? { ext: [x0, y0, x1, y1], polys } : null;
}
