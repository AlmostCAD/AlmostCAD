// Your own title block (0.35.0, drawing templates): a drawing may carry its own title block layout instead of the standard one. Pure (no DOM).
//
// A layout (drawing.titleBlock, and a drawing template's data.titleBlock) is columns of rows of cells:
//   { w, h,                                   the block in paper inches (bottom right, inside the border)
//     cols: [ { w,                            the column's width (a share of the block: weights, not inches)
//               rows: [ { h,                  the row's height (a share of the column)
//                         cells: [ { w, field, label, text, name, size } ] } ] } ] }   a cell's width (a share of the row)
// A cell shows a field of the title block: one of FIELDS by key, 'text' (fixed words: cell.text), 'custom' (a field of
// your own: cell.name, its value in title.custom[name] - asked for when a drawing is made from the template) or 'logo'
// (the logo with the company under it). label is the tiny caps caption (default: the field's own), size the value's
// text height in inches.
//
//   STANDARD                        the standard block (the same cells as render.js draws with no layout)
//   checkLayout(l) -> l             cleaned (numbers in range, unknown fields to 'text'), or null when not a layout
//   layoutItems(tb, t, l)           the cells as render.js titleBlockLayout's items (cell, logocell, logo, company, outline)
//   customFields(l) -> ['PO NUMBER']  the fields of your own, in reading order; hasField(l, 'keyplan')
//   cellAt(l, rect, x, y) -> path   the cell under a point (the designer); cellRects(l, rect) -> [{ path, rect }]
//   editing: splitAcross, splitDown, addColumn, removeCell, setCell (each returns a new layout)
//
// (0.64.0, the shop drawing round) A shop drawing's title strip has blocks of its own, each drawn whole in its cell:
// 'trades' (the record of trade coordination: a row per trade - cell.text, one a line - with company, date and
// signature), 'notes' (drawing notes, ruled: title.notes), 'revisions' (no., date, description, by: title.revisions),
// 'keyplan' (the whole job's duct with every sheet's area, this sheet's hatched: title.keyplan) and 'disclaimer' (your
// own words: cell.text). A cell much taller than it is wide (a strip down the
// sheet's side, more than 2 1/2 times as tall as it is wide) lays them out turned, reading up. A value written on several lines (a job title's owner, number and
// name) shows them all; cell.align 'center' centres a cell's value.

export const FIELDS = {
  approved: 'APPROVED', checked: 'CHECKED', drawn: 'DRAWN', date: 'DATE', drawnDate: 'DRAWN', project: 'PROJECT', title: 'TITLE',
  size: 'SIZE', code: 'CODE', dwgNo: 'DWG NO', rev: 'REV', scale: 'SCALE', weight: 'WEIGHT', sheet: 'SHEET', company: 'COMPANY',
  logo: '', text: '', custom: '',
  trades: 'RECORD OF TRADE COORDINATION', notes: 'DRAWING NOTES', revisions: 'DRAWING REVISIONS', keyplan: 'KEY PLAN', disclaimer: 'DRAWING DISCLAIMER',
};
/** The shop drawing blocks (0.64.0): drawn whole in their cells (blockItems). */
export const BLOCKS = new Set(['trades', 'notes', 'revisions', 'keyplan', 'disclaimer']);
/** Fields whose cell keeps its own words (cell.text). */
const OWN_WORDS = new Set(['text', 'trades', 'disclaimer']);
/** The trades a record of trade coordination lists when its cell names none. */
export const TRADES = ['MECHANICAL', 'PLUMBING', 'SHEET METAL', 'SPRINKLER', 'ELECTRICIAN', 'ARCHITECT', 'ENGINEER', 'GC / CM'];
/** A disclaimer's words until you write your own. */
export const DISCLAIMER = 'THIS DRAWING IS SUBMITTED FOR REVIEW AS THE SPECIFICATIONS REQUIRE. WRITE YOUR OWN WORDS HERE IN TITLE BLOCK LAYOUT.';

/** The words the designer's "Shows" list gives each field. */
export const FIELD_NAMES = {
  project: 'Project', title: 'Title', dwgNo: 'Drawing number', rev: 'Revision', drawnDate: 'Drawn by + date', drawn: 'Drawn by',
  date: 'Date', checked: 'Checked', approved: 'Approved', code: 'Code', size: 'Sheet size', scale: 'Scale', weight: 'Weight',
  sheet: 'Sheet (1/3)', company: 'Company name', logo: 'Logo + company', custom: 'A field of your own', text: 'Fixed words',
  trades: 'Trade coordination (signatures)', notes: 'Drawing notes', revisions: 'Revisions table', keyplan: 'Key plan', disclaimer: 'Disclaimer (your words)',
};

const c = (field, w = 1, size = 0.12, extra = {}) => ({ w, field, size, ...extra });
export const STANDARD = Object.freeze({
  w: 7.5, h: 1.6,
  cols: [
    { w: 2.2, rows: [{ h: 1, cells: [c('approved')] }, { h: 1, cells: [c('checked')] }, { h: 1, cells: [c('drawnDate')] }] },
    { w: 2.3, rows: [{ h: 1, cells: [c('logo')] }] },
    { w: 3, rows: [
      { h: 0.25, cells: [c('project', 1, 0.13)] },
      { h: 0.3125, cells: [c('title', 1, 0.16)] },
      { h: 0.21875, cells: [c('size', 5), c('code', 7), c('dwgNo', 13), c('rev', 5)] },
      { h: 0.21875, cells: [c('scale', 6), c('weight', 5), c('sheet', 4)] },
    ] },
  ],
});

const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const str = (v, n = 60) => (typeof v === 'string' ? v.slice(0, n) : '');
// (0.64.0: a strip across a 36" sheet, or down a 30" one)
export const LIMITS = { cols: 8, rows: 12, cells: 8, minW: 2, maxW: 47.25, minH: 0.5, maxH: 47.25 };

/** A layout cleaned to what render.js can draw (a copy), or null when it is not one. */
export function checkLayout(l) {
  if (!l || typeof l !== 'object' || !Array.isArray(l.cols) || !l.cols.length) return null;
  const cols = l.cols.slice(0, LIMITS.cols).map((col) => ({
    w: num(col?.w, 0.05, 100, 1),
    rows: (Array.isArray(col?.rows) && col.rows.length ? col.rows : [{ h: 1, cells: [{ field: 'text' }] }]).slice(0, LIMITS.rows).map((r) => ({
      h: num(r?.h, 0.01, 100, 1),
      cells: (Array.isArray(r?.cells) && r.cells.length ? r.cells : [{ field: 'text' }]).slice(0, LIMITS.cells).map((x) => {
        const field = Object.prototype.hasOwnProperty.call(FIELDS, x?.field) ? x.field : 'text';
        const out = { w: num(x?.w, 0.01, 100, 1), field, size: num(x?.size, 0.06, 0.5, 0.12) };
        if (typeof x?.label === 'string') out.label = str(x.label, 40);
        if (OWN_WORDS.has(field)) out.text = str(x?.text, field === 'text' ? 200 : 1200);
        if (x?.align === 'center') out.align = 'center';
        if (field === 'custom') out.name = str(x?.name, 40).trim() || 'FIELD';
        return out;
      }),
    })),
  }));
  return { w: num(l.w, LIMITS.minW, LIMITS.maxW, 7.5), h: num(l.h, LIMITS.minH, LIMITS.maxH, 1.6), cols };
}

const copy = (l) => JSON.parse(JSON.stringify(l));

/** Every cell's rectangle in a block at `rect` {x, y, w, h}: [{ path: [col, row, cell], cell, rect }]. */
export function cellRects(l, rect) {
  const out = [];
  const cw = l.cols.reduce((s, col) => s + col.w, 0) || 1;
  let x = rect.x;
  l.cols.forEach((col, ci) => {
    const w = (rect.w * col.w) / cw;
    const rh = col.rows.reduce((s, r) => s + r.h, 0) || 1;
    let y = rect.y;
    col.rows.forEach((row, ri) => {
      const h = (rect.h * row.h) / rh;
      const sw = row.cells.reduce((s, x2) => s + x2.w, 0) || 1;
      let cx = x;
      row.cells.forEach((cell, k) => {
        const cwk = (w * cell.w) / sw;
        out.push({ path: [ci, ri, k], cell, rect: { x: cx, y, w: cwk, h } });
        cx += cwk;
      });
      y += h;
    });
    x += w;
  });
  return out;
}

/** The cell under (x, y), as its path, or null. */
export function cellAt(l, rect, x, y) {
  for (const r of cellRects(l, rect)) if (x >= r.rect.x && x <= r.rect.x + r.rect.w && y >= r.rect.y && y <= r.rect.y + r.rect.h) return r.path;
  return null;
}

/** The value a cell shows from the sheet's title fields (render.js titleFields; title.custom for your own fields). */
export function cellValue(cell, t) {
  switch (cell.field) {
    case 'drawnDate': return [t.drawn, t.date];
    case 'text': return cell.text || '';
    case 'custom': return t.custom?.[cell.name] ?? '';
    case 'logo': return '';
    default: return lines(t[cell.field] ?? '');
  }
}

/** A value written on several lines as its lines (a job title's owner, number and name), else the value. */
const lines = (v) => (typeof v === 'string' && v.includes('\n') ? v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : v);

/** The caption a cell shows (the field's own unless one is written). */
export const cellLabel = (cell) => (typeof cell.label === 'string' ? cell.label : cell.field === 'custom' ? String(cell.name || '').toUpperCase() : FIELDS[cell.field] || '');

/** Fields of your own in a layout, each once, in reading order. */
/** True when a layout has a cell showing `field` (a key plan, drawing notes...). */
export function hasField(l, field) {
  for (const col of l?.cols || []) for (const r of col.rows || []) for (const x of r.cells || []) if (x.field === field) return true;
  return false;
}

export function customFields(l) {
  const out = [];
  for (const col of l?.cols || []) for (const r of col.rows || []) for (const x of r.cells || []) if (x.field === 'custom' && x.name && !out.includes(x.name)) out.push(x.name);
  return out;
}

/**
 * The block as render.js titleBlockLayout's items. `cellLayout(label, x, y, w, h, values, size)` is render.js's cell
 * maker and `fit(str, size, maxW)` its text fitter (passed in: render.js imports this module, not the other way).
 */
export function layoutItems(tb, t, l, cellLayout, fit) {
  const items = [];
  for (const { cell, rect: r } of cellRects(l, tb)) {
    if (BLOCKS.has(cell.field)) { items.push(blockItem(cell, r, t)); continue; }
    if (cell.field !== 'logo') { items.push(cellLayout(cellLabel(cell), r.x, r.y, r.w, r.h, cellValue(cell, t), cell.size, cell.align)); continue; }
    items.push({ kind: 'logocell', rect: r });
    const logo = typeof t.logo === 'string' ? t.logo : '';
    const company = typeof t.company === 'string' ? t.company.trim() : '';
    if (logo) items.push({ kind: 'logo', href: logo, x: r.x + 0.1, y: r.y + 0.08, w: Math.max(0.1, r.w - 0.2), h: Math.max(0.1, r.h - (company ? 0.44 : 0.16)) });
    if (company) items.push({ kind: 'company', text: { x: r.x + r.w / 2, y: r.y + r.h - 0.12, text: company, size: fit(company, 0.1, r.w - 0.1), anchor: 'middle' } });
  }
  items.push({ kind: 'outline', rect: { x: tb.x, y: tb.y, w: tb.w, h: tb.h } });
  return items;
}

// ───────────────────────────── editing (the designer): each returns a new layout ─────────────────────────────

const at = (l, [ci, ri, k]) => l.cols[ci]?.rows[ri]?.cells[k];

/** The cell split in two side by side (the new one to its right, half its width each). */
export function splitAcross(l0, path) {
  const l = copy(l0);
  const row = l.cols[path[0]]?.rows[path[1]];
  const cell = at(l, path);
  if (!cell || row.cells.length >= LIMITS.cells) return l0;
  cell.w /= 2;
  row.cells.splice(path[2] + 1, 0, { w: cell.w, field: 'text', size: cell.size, text: '' });
  return l;
}

/** The cell's row split in two, one above the other (the new row below, with one cell). */
export function splitDown(l0, path) {
  const l = copy(l0);
  const col = l.cols[path[0]];
  const row = col?.rows[path[1]];
  if (!row || col.rows.length >= LIMITS.rows) return l0;
  row.h /= 2;
  col.rows.splice(path[1] + 1, 0, { h: row.h, cells: [{ w: 1, field: 'text', size: 0.12, text: '' }] });
  return l;
}

/** A new column beside the cell's (side 'left' | 'right'), as wide as the narrowest one, with one cell. */
export function addColumn(l0, path, side = 'right') {
  const l = copy(l0);
  if (l.cols.length >= LIMITS.cols) return l0;
  const w = Math.min(...l.cols.map((col) => col.w));
  l.cols.splice(path[0] + (side === 'right' ? 1 : 0), 0, { w, rows: [{ h: 1, cells: [{ w: 1, field: 'text', size: 0.12, text: '' }] }] });
  return l;
}

/** The cell gone (its row goes with its last cell, the column with its last row; the block keeps one cell). */
export function removeCell(l0, path) {
  const l = copy(l0);
  const [ci, ri, k] = path;
  const col = l.cols[ci];
  const row = col?.rows[ri];
  if (!row) return l0;
  if (row.cells.length > 1) row.cells.splice(k, 1);
  else if (col.rows.length > 1) col.rows.splice(ri, 1);
  else if (l.cols.length > 1) l.cols.splice(ci, 1);
  else return l0;
  return l;
}

/**
 * The cell changed: { field, label, text, name, size, w (its share of the row), rowH (its row's share of the column),
 * colW (its column's share of the block) }; a share is written as the cell's width / height in inches and turned into
 * weights here (the rest keep theirs).
 */
export function setCell(l0, path, ch, rect) {
  const l = copy(l0);
  const [ci, ri, k] = path;
  const col = l.cols[ci];
  const row = col?.rows[ri];
  const cell = row?.cells[k];
  if (!cell) return l0;
  for (const key of ['field', 'label', 'text', 'name', 'size', 'align']) {
    if (!Object.prototype.hasOwnProperty.call(ch, key)) continue;
    if (ch[key] === undefined) delete cell[key];
    else cell[key] = ch[key];
  }
  if (ch.field && ch.field !== 'custom') delete cell.name;
  if (ch.field && !OWN_WORDS.has(ch.field)) delete cell.text;
  if (ch.field === 'custom' && !cell.name) cell.name = 'FIELD';
  // inches -> a weight: the share that makes this one that wide, the others keeping their weights
  const share = (list, i, want, total) => {
    const others = list.reduce((s, x, j) => (j === i ? s : s + x), 0);
    if (!(want > 0) || want >= total || !(others > 0)) return list[i];
    return (want * others) / (total - want);
  };
  if (rect) {
    if (ch.colW > 0 && l.cols.length > 1) col.w = share(l.cols.map((x) => x.w), ci, ch.colW, rect.w);
    if (ch.rowH > 0 && col.rows.length > 1) row.h = share(col.rows.map((x) => x.h), ri, ch.rowH, rect.h);
    const colW = (rect.w * col.w) / l.cols.reduce((s, x) => s + x.w, 0);
    if (ch.w > 0 && row.cells.length > 1) cell.w = share(row.cells.map((x) => x.w), k, ch.w, colW);
  }
  return checkLayout(l) || l0;
}

// ───────────────────────────── a shop drawing's blocks (0.64.0) ─────────────────────────────

// a letter's width as a share of its height: a shop strip's words are capitals (Arial's average about 0.64 with the spaces;
// render.js CHAR_W, 0.55, is for mixed text)
const CHAR = 0.64;
/** Words wrapped to lines no wider than w at text size `size`. */
export function wrapWords(text, size, w) {
  const out = [];
  const max = Math.max(4, Math.floor(w / (CHAR * size)));
  for (const para of String(text || '').split(/\r?\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) line = word;
      else if (line.length + 1 + word.length <= max) line += ` ${word}`;
      else { out.push(line); line = word; }
    }
    if (line) out.push(line);
  }
  return out;
}

/** Revisions written one a line ("1 | 4/16/25 | REVISED PER RFI 12 | JD") as rows; an array of rows stays. */
export function revisionRows(v) {
  if (Array.isArray(v)) return v.filter((r) => r && typeof r === 'object');
  return String(v || '').split(/\r?\n/).map((ln) => ln.trim()).filter(Boolean).map((ln) => {
    const [no = '', date = '', desc = '', by = ''] = ln.split('|').map((x) => x.trim());
    return { no, date, desc, by };
  });
}

/**
 * One of a shop drawing's blocks drawn whole in its cell: { kind: 'grid', rect, lines: [[x1, y1, x2, y2]], texts: [{ x,
 * y, text, size, anchor, bold, angle }], polys?: [flat points] (fine outlines: a key plan's duct), bold?: [[x1, y1, x2,
 * y2]] (heavy lines: a key plan's sheet areas) } (paper inches; angle in degrees as SVG turns it, -90 reading up). A
 * cell taller than it is wide lays it out turned (a key plan stays north up).
 */
export function blockItem(cell, r, t) {
  // (a strip down a sheet's side reads across as its other blocks do: only a slender cell is turned)
  const turned = r.h > r.w * 2.5;
  // laid out in a frame W x H (u right, v down), then put in the cell (turned: reading up its height)
  const W = turned ? r.h : r.w, H = turned ? r.w : r.h;
  const at = (u, v) => (turned ? [r.x + v, r.y + r.h - u] : [r.x + u, r.y + v]);
  const lines = [], texts = [];
  let polys = null, bold = null;
  const line = (u1, v1, u2, v2) => { const a = at(u1, v1), b = at(u2, v2); lines.push([a[0], a[1], b[0], b[1]]); };
  const text = (u, v, str, size, o = {}) => {
    if (!str) return;
    const p = at(u, v);
    texts.push({ x: p[0], y: p[1], text: String(str), size, anchor: o.anchor || 'start', bold: !!o.bold, angle: turned ? -90 : 0 });
  };
  const fit = (str, size, w) => Math.max(0.05, Math.min(size, w / (CHAR * Math.max(1, String(str).length))));
  const title = cellLabel(cell) || FIELDS[cell.field];
  const pad = 0.06;
  if (cell.field === 'trades') {
    const names = (cell.text ? cell.text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : TRADES).slice(0, 16);
    const ts = fit(title, 0.16, W - 2 * pad);
    // the title over the table, the table filling the rest
    const th = Math.min(H * 0.38, Math.max(0.3, ts * 2.4));
    text(pad + 0.08, th * 0.62, title, ts, { bold: false });
    const hh = Math.min(0.2, (H - th) / (names.length + 1));
    const rh = (H - th - hh) / Math.max(1, names.length);
    const cols = [['TRADE', 0.22], ['COMPANY', 0.3], ['DATE', 0.16], ['AUTHORIZED SIGNATURE', 0.32]];
    line(0, th, W, th);
    line(0, th + hh, W, th + hh);
    let u = 0;
    for (const [lab, f] of cols) {
      if (u > 0) line(u, th, u, H);
      text(u + 0.04, th + hh * 0.75, lab, fit(lab, Math.min(0.09, hh * 0.62), W * f - 0.08));
      u += W * f;
    }
    names.forEach((nm, i) => {
      const v0 = th + hh + i * rh;
      if (i) line(0, v0, W, v0);
      text(0.04, v0 + rh * 0.72, nm, fit(nm, Math.min(0.085, rh * 0.62), W * 0.22 - 0.08));
      // the shop's own row: its company (Preferences, the title block's Company)
      const own = t.trades?.[nm] || (/SHEET\s*METAL/i.test(nm) && t.company ? { company: t.company } : null);
      if (own?.company) text(W * 0.22 + 0.04, v0 + rh * 0.72, own.company, fit(own.company, Math.min(0.085, rh * 0.62), W * 0.3 - 0.08));
      if (own?.date) text(W * 0.52 + 0.04, v0 + rh * 0.72, own.date, fit(own.date, Math.min(0.085, rh * 0.62), W * 0.16 - 0.08));
    });
  } else if (cell.field === 'notes' || cell.field === 'revisions') {
    const ts = fit(title, 0.16, W - 2 * pad);
    const th = Math.min(H * 0.3, Math.max(0.28, ts * 2));
    text(W / 2, th * 0.7, title, ts, { anchor: 'middle' });
    line(0, th, W, th);
    const rowH = Math.min(0.22, Math.max(0.12, (H - th) / 12));
    if (cell.field === 'notes') {
      const sz = Math.min(0.09, rowH * 0.62);
      const notes = wrapWords(t.notes || '', sz, W - 2 * pad);
      const n = Math.floor((H - th) / rowH);
      for (let i = 0; i < n; i++) {
        const v0 = th + (i + 1) * rowH;
        if (v0 < H - 1e-6) line(0, v0, W, v0);
        if (notes[i]) text(pad, v0 - rowH * 0.25, notes[i], sz);
      }
    } else {
      const cols = [['NO.', 0.07], ['DATE', 0.12], ['DESCRIPTION', 0.69], ['BY', 0.12]];
      const hh = Math.min(0.16, rowH);
      const sz = Math.min(0.08, rowH * 0.6);
      let u = 0;
      const xs = [];
      for (const [lab, f] of cols) {
        xs.push(u);
        if (u > 0) line(u, th, u, H);
        text(u + (W * f) / 2, th + hh * 0.74, lab, fit(lab, Math.min(0.08, hh * 0.62), W * f - 0.06), { anchor: 'middle' });
        u += W * f;
      }
      line(0, th + hh, W, th + hh);
      const rows = revisionRows(t.revisions);
      const n = Math.floor((H - th - hh) / rowH);
      for (let i = 0; i < n; i++) {
        const v0 = th + hh + (i + 1) * rowH;
        if (v0 < H - 1e-6) line(0, v0, W, v0);
        const rv = rows[i];
        if (!rv) continue;
        const base = v0 - rowH * 0.25;
        text(xs[0] + (W * cols[0][1]) / 2, base, rv.no, sz, { anchor: 'middle' });
        text(xs[1] + (W * cols[1][1]) / 2, base, rv.date, fit(rv.date, sz, W * cols[1][1] - 0.06), { anchor: 'middle' });
        text(xs[2] + 0.05, base, rv.desc, fit(rv.desc, sz, W * cols[2][1] - 0.1));
        text(xs[3] + (W * cols[3][1]) / 2, base, rv.by, fit(rv.by, sz, W * cols[3][1] - 0.06), { anchor: 'middle' });
      }
    }
  } else if (cell.field === 'keyplan') {
    // drawn as a plan (north up) whatever the cell's shape: the whole job's duct by its outlines, every sheet's area
    // outlined and this sheet's hatched (t.keyplan: { ext, polys, areas, mine }, model.js buildSheet)
    const ts = Math.max(0.05, Math.min(0.16, (r.w - 2 * pad) / (CHAR * title.length)));
    const th = Math.max(0.24, ts * 1.6);
    texts.push({ x: r.x + r.w / 2, y: r.y + th, text: title, size: ts, anchor: 'middle', bold: false, angle: 0 });
    const kp = t.keyplan;
    if (kp?.ext && kp.ext[2] > kp.ext[0] && kp.ext[3] > kp.ext[1]) {
      const ax = r.x + pad + 0.04, ay = r.y + th + 0.1, aw = r.w - 2 * pad - 0.08, ah = r.h - th - 0.1 - pad - 0.04;
      const ew = kp.ext[2] - kp.ext[0], eh = kp.ext[3] - kp.ext[1];
      const k = Math.min(aw / ew, ah / eh);
      if (k > 0) {
        const ox = ax + (aw - ew * k) / 2, oy = ay + (ah - eh * k) / 2;
        const P = (x, y) => [ox + (x - kp.ext[0]) * k, oy + (kp.ext[3] - y) * k];
        polys = [];
        for (const pl of kp.polys || []) {
          const q = [];
          for (let i = 0; i + 1 < pl.length; i += 2) { const p = P(pl[i], pl[i + 1]); q.push(p[0], p[1]); }
          if (q.length >= 4) polys.push(q);
        }
        const rect = (b) => { const a = P(b[0], b[3]), c = P(b[2], b[1]); return [a[0], a[1], c[0], c[1]]; };
        bold = [];
        for (const b of kp.areas || []) {
          const [x0, y0, x1, y1] = rect(b);
          bold.push([x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]);
        }
        // this sheet's area hatched at 45 degrees (0.08" along its edge)
        for (const b of kp.mine || []) {
          const [x0, y0, x1, y1] = rect(b);
          const step = 0.08;
          for (let c = x0 - (y1 - y0); c < x1; c += step) {
            // the line x - c = (y1 - y) runs from the box's bottom edge up and right: clipped to the box
            let ua = c, va = y1, ub = c + (y1 - y0), vb = y0;
            if (ua < x0) { va -= x0 - ua; ua = x0; }
            if (ub > x1) { vb += ub - x1; ub = x1; }
            if (ub - ua > 1e-6) lines.push([ua, va, ub, vb]);
          }
        }
      }
    }
  } else if (cell.field === 'disclaimer') {
    const ts = fit(title, 0.14, W - 2 * pad);
    const th = Math.max(0.3, ts * 2.2);
    text(W / 2, th * 0.72, title, ts, { anchor: 'middle', bold: true });
    const words = cell.text || DISCLAIMER;
    // the biggest size (0.05 to 0.075) at which the words fit under the title
    let sz = 0.075, body = wrapWords(words, sz, W - 2 * pad);
    while (sz > 0.05 && th + body.length * sz * 1.3 > H - pad) { sz -= 0.005; body = wrapWords(words, sz, W - 2 * pad); }
    body.forEach((ln, i) => { if (th + (i + 1) * sz * 1.3 <= H) text(pad, th + (i + 1) * sz * 1.3, ln, sz); });
  }
  const out = { kind: 'grid', field: cell.field, rect: { x: r.x, y: r.y, w: r.w, h: r.h }, lines, texts };
  if (polys?.length) out.polys = polys;
  if (bold?.length) out.bold = bold;
  return out;
}
