// Glyphs -> words -> lines (pure). A word is glyphs that touch along one baseline; a line is the words of one baseline
// that sit close (a gap of about a space or two). Rotated text (duct sizes along a vertical duct) reads along its own
// baseline. Everything keeps where it sits: the box of every word and line in page points.
//
//   word = { t, x0, y0, x1, y1, cx, cy, size, ang, dx, dy, a0, a1, n, f, gi, unk, keys }
//            ang = the baseline's angle in degrees (0 = left to right), (dx, dy) its direction, a0..a1 = where it starts
//            and ends along the baseline, n = the baseline's offset, f = the font, gi = its glyphs (indices),
//            unk = glyphs nothing could read, keys = their outline fingerprints, ocr = how sure OCR was (0..100: only
//            on words OCR read, engine/ocr.js)
//   line = { t, words, x0, y0, x1, y1, cx, cy, size, ang, dx, dy, n }

const ASC = 0.74; // the top of a capital above the baseline, in ems (Arial's cap height is 0.716)
const DESC = 0.21; // a descender below it

function boxOf(dx, dy, a0, a1, n, size) {
  // the rotated rectangle a0..a1 along the baseline, n - DESC*size .. n + ASC*size across it
  const lo = n - DESC * size, hi = n + ASC * size;
  const pts = [[a0, lo], [a1, lo], [a1, hi], [a0, hi]].map(([a, m]) => [dx * a - dy * m, dy * a + dx * m]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/**
 * Words and lines of decoded glyphs (each with .ch, see fontdecode.decodeGlyphs). opts: { wordGap: break a word at a
 * gap of this many ems (0.15), lineGap: break a line at this many ems (1.2) }. -> { words, lines }
 */
export function buildWords(glyphs, { wordGap = 0.15, lineGap = 1.2 } = {}) {
  // by baseline direction (to the degree)
  const groups = new Map();
  glyphs.forEach((g, i) => {
    if (!(g.size > 0)) return;
    const deg = ((Math.round((Math.atan2(g.dy, g.dx) * 180) / Math.PI) % 360) + 360) % 360;
    let list = groups.get(deg);
    if (!list) groups.set(deg, (list = []));
    list.push(i);
  });
  const words = [], lines = [];
  for (const [deg, idx] of groups) {
    const r = (deg * Math.PI) / 180, dx = Math.cos(r), dy = Math.sin(r);
    const items = idx.map((i) => {
      const g = glyphs[i];
      return { i, g, a: dx * g.x + dy * g.y, n: -dy * g.x + dx * g.y, size: g.size };
    }).sort((p, q) => p.n - q.n);
    // baselines: glyphs within a quarter of an em of each other across the baseline
    const rows = [];
    let row = null;
    for (const it of items) {
      if (!row || it.n - row.n > 0.25 * Math.min(row.size, it.size)) {
        row = { n: it.n, size: it.size, items: [it], sum: it.n };
        rows.push(row);
      } else {
        row.items.push(it);
        row.sum += it.n;
        row.n = row.sum / row.items.length;
        row.size = Math.max(row.size, it.size);
      }
    }
    for (const rw of rows) {
      rw.items.sort((p, q) => p.a - q.a);
      // drop a glyph drawn twice in the same place (bold made by drawing twice)
      const its = [];
      for (const it of rw.items) {
        const last = its[its.length - 1];
        if (last && last.g.ch === it.g.ch && Math.abs(last.a - it.a) < 0.1 * it.size && Math.abs(last.n - it.n) < 0.1 * it.size) continue;
        its.push(it);
      }
      let cur = null;
      const rowWords = [];
      const close = () => {
        if (!cur) return;
        const b = boxOf(dx, dy, cur.a0, cur.a1, cur.n, cur.size);
        const w = {
          t: cur.t, ...b, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, size: cur.size, ang: deg, dx, dy,
          a0: cur.a0, a1: cur.a1, n: cur.n, f: cur.f, gi: cur.gi, unk: cur.unk, keys: cur.keys,
          ...(cur.ocr != null ? { ocr: cur.ocr } : {}),
        };
        words.push(w);
        rowWords.push(w);
        cur = null;
      };
      let prevEnd = -Infinity;
      for (const it of its) {
        const g = it.g;
        const end = it.a + (g.adv || 0);
        if (g.ch === ' ' || g.sp && (g.ch === ' ' || g.ch === '�')) { close(); prevEnd = end; continue; }
        const gap = it.a - prevEnd;
        const sameSize = cur && Math.max(cur.size, it.size) / Math.min(cur.size, it.size) < 1.6;
        if (!cur || gap > wordGap * it.size || gap < -0.6 * it.size || !sameSize) {
          close();
          cur = { t: '', a0: it.a, a1: end, n: it.n, size: it.size, f: g.f, gi: [], unk: 0, keys: [] };
        }
        cur.t += g.ch;
        cur.gi.push(it.i);
        if (g.ocr != null) cur.ocr = Math.min(cur.ocr ?? 100, g.ocr); // read by OCR: how sure (its least sure letter)
        cur.a1 = Math.max(cur.a1, end);
        if (g.ch === '�') { cur.unk++; if (g.key) cur.keys.push(g.key); }
        prevEnd = Math.max(prevEnd, end);
      }
      close();
      // lines: the words of this baseline that sit within lineGap ems of each other
      let ln = null;
      const closeLine = () => {
        if (!ln) return;
        const b = boxOf(dx, dy, ln.a0, ln.a1, ln.n, ln.size);
        const oc = ln.words.filter((w) => w.ocr != null).map((w) => w.ocr);
        lines.push({ t: ln.parts.join(''), words: ln.words, ...b, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, size: ln.size, ang: deg, dx, dy, n: ln.n, a0: ln.a0, a1: ln.a1, ...(oc.length ? { ocr: Math.min(...oc) } : {}) });
        ln = null;
      };
      for (const w of rowWords) {
        if (ln && w.a0 - ln.a1 <= lineGap * w.size && Math.max(ln.size, w.size) / Math.min(ln.size, w.size) < 1.3) {
          ln.parts.push(' ', w.t);
          ln.words.push(w);
          ln.a1 = Math.max(ln.a1, w.a1);
        } else {
          closeLine();
          ln = { parts: [w.t], words: [w], a0: w.a0, a1: w.a1, n: w.n, size: w.size };
        }
      }
      closeLine();
    }
  }
  // reading order: top to bottom, then left to right (page y is up)
  const order = (p, q) => (Math.abs(p.cy - q.cy) > 0.5 * Math.min(p.size, q.size) ? q.cy - p.cy : p.x0 - q.x0);
  words.sort(order);
  lines.sort(order);
  return { words, lines };
}

/** The words (or lines) whose middle is inside a box [x0, y0, x1, y1]. */
export function within(list, [x0, y0, x1, y1]) {
  return list.filter((w) => w.cx >= x0 && w.cx <= x1 && w.cy >= y0 && w.cy <= y1);
}
