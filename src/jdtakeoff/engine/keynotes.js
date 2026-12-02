// Keynotes (pure): the numbered notes a sheet keys to its plan with hexagon tags and arrows.
//   - the sheet's KEYNOTES block: a header line, then "1 RUN 6"Ø VENT DUCT ... UP THROUGH THE ROOF" entries, a
//     long one carried on indented lines below its number; DRAWING NOTES too (round 7: a renovation's sheet keys its
//     risers' "S/A DUCT UP TO RTU-1 ON ROOF" that way);
//   - on the plan: a number in a hexagon (six short sides round it) or in a circle (round 7), with leaders to
//     arrowheads whose tips point at what the note is about (a duct's end, a duct) - or none, the tag beside it.
//
//   readKeynotes(lines) -> Map(number -> text)
//   keyedTags(lines, { segs, index, paths, curves }, region) -> [{ n, at: [x, y], r, tips: [[x, y]], round? }]

// (a leader is black: the architecture under the ductwork is screened grey)
const dark = (p) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec((p && p.color) || '#000000');
  return !m || 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) < 64;
};

const HEADER = /^(KEY\s*NOTES|KEYED\s+NOTES|SHEET\s+(KEYED\s+)?NOTES|KEYED\s+SHEET\s+NOTES|(KEYED\s+)?DRAWING\s+NOTES|(KEYED\s+)?PLAN\s+NOTES)\s*:?$/i;

/** The sheet's keynotes, by number (a sheet with no keynotes block: empty). lines: the page's text lines. */
export function readKeynotes(lines) {
  const out = new Map();
  const head = lines.find((l) => HEADER.test(String(l.t || '').trim()));
  if (!head) return out;
  // the block's lines: under the header, in its column (a little left of it to a long way right), top to bottom
  let col = lines.filter((l) => l !== head && l.cy < head.cy && l.cy > head.cy - 900 && l.x0 > head.x0 - 260 && l.x0 < head.x1 + 60)
    .sort((a, b) => b.cy - a.cy);
  // (round 7: a note's number in a circle of its own, its text on the same line to its right - one entry)
  const used = new Set();
  col = col.map((l) => {
    const n = /^\(?(\d{1,2})\)?$/.exec(String(l.t || '').trim());
    if (!n) return l;
    const text = col.find((q) => q !== l && !used.has(q) && Math.abs(q.cy - l.cy) < 0.6 * (l.size || 10) && q.x0 > l.x1 && q.x0 - l.x1 < 6 * (l.size || 10));
    if (!text) return l;
    used.add(text);
    return { ...text, t: `${n[1]} ${text.t}`, x0: l.x0 };
  }).filter((l) => !used.has(l));
  let cur = null, last = head.cy, num0 = null;
  for (const l of col) {
    const t = String(l.t || '').trim();
    // a big gap or another header ends the block
    // (under the header, the gap goes by the header's size: a big title sits well above its first note)
    if (last - l.cy > 3.2 * (last === head.cy ? Math.max(l.size || 10, head.size || 10) : (l.size || 10))) break;
    if (l.size > 1.3 * (col[0]?.size || l.size) && !/^\d/.test(t)) break;
    const m = /^(\d{1,2})\s+(.+)$/.exec(t);
    if (m && (num0 == null || Math.abs(l.x0 - num0) < 6)) {
      num0 = l.x0;
      cur = { n: +m[1], text: m[2] };
      out.set(cur.n, cur.text);
    } else if (cur && num0 != null && l.x0 > num0 + 4) {
      cur.text += ` ${t}`;
      out.set(cur.n, cur.text);
    } else if (cur) break;
    last = l.cy;
  }
  return out;
}

/**
 * A circle round a tag's number (round 7: a sheet's drawing notes): short stroked pieces - or curves - at one
 * distance from it, all the way round. -> { at (its middle), r } | null
 */
function ringAbout(c, near, paths, curves) {
  const pts = [], mids = [];
  for (const s of near) {
    if (paths?.[s.p]?.paint === 'f') continue;
    const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (L < 0.2 || L > 5) continue;
    pts.push([[s.x1, s.y1], [s.x2, s.y2]]);
    mids.push([[(s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2]]);
  }
  for (const k of curves || []) {
    const q = k.q;
    if (paths?.[k.p]?.paint === 'f' || Math.hypot(q[0] - c[0], q[1] - c[1]) > 18) continue;
    pts.push([[q[0], q[1]], [q[6], q[7]]]);
    // (points along it: a quarter round in one curve covers three sectors)
    const at = (t) => { const a = (1 - t) ** 3, b = 3 * (1 - t) ** 2 * t, d = 3 * (1 - t) * t * t, e = t ** 3; return [a * q[0] + b * q[2] + d * q[4] + e * q[6], a * q[1] + b * q[3] + d * q[5] + e * q[7]]; };
    mids.push([at(0.25), at(0.5), at(0.75)]);
  }
  // its middle and size: the point near the number's middle that the most line stands round at one distance (by length:
  // a dashed line's many short dashes beside it do not outweigh the circle)
  const lens = pts.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
  if (pts.length < 4) return null;
  let best = null;
  for (let dx = -3; dx <= 3.001; dx += 0.25) {
    for (let dy = -3; dy <= 3.001; dy += 0.25) {
      const o = [c[0] + dx, c[1] + dy];
      const hist = new Map();
      pts.forEach(([a, b], i) => {
        const d1 = Math.hypot(a[0] - o[0], a[1] - o[1]), d2 = Math.hypot(b[0] - o[0], b[1] - o[1]);
        if (Math.abs(d1 - d2) > 1) return;
        const d = Math.round(d1 + d2) / 2;
        if (d >= 5 && d <= 13) hist.set(d, (hist.get(d) || 0) + lens[i]);
      });
      for (const [d, n] of hist) {
        const near2 = (hist.get(d - 0.5) || 0) + n + (hist.get(d + 0.5) || 0);
        if (!best || near2 > best.n) best = { o, r: d, n: near2 };
      }
    }
  }
  if (!best) return null;
  const on = (p) => Math.abs(Math.hypot(p[0] - best.o[0], p[1] - best.o[1]) - best.r) <= Math.max(0.8, 0.1 * best.r);
  const keep = pts.map((e, i) => ({ ends: e, m: mids[i] })).filter((k) => k.ends.every(on) && k.m.every(on));
  if (keep.length < 4) return null;
  // (refined over the pieces on it)
  const all = keep.flatMap((k) => k.ends);
  const o = [all.reduce((a, p) => a + p[0], 0) / all.length, all.reduce((a, p) => a + p[1], 0) / all.length];
  const r = all.reduce((a, p) => a + Math.hypot(p[0] - o[0], p[1] - o[1]), 0) / all.length;
  if (r < 5 || r > 13) return null;
  // all the way round: its pieces' middles in eleven of twelve sectors (a curve covers its own quarter)
  const bins = new Set();
  for (const k of keep) {
    for (const p of [...k.m, ...k.ends]) bins.add(Math.floor((((Math.atan2(p[1] - o[1], p[0] - o[0]) * 180) / Math.PI + 360) % 360) / 30) % 12);
  }
  if (bins.size < 11) return null;
  // (a detail or section bubble has a line across its middle: not a note's tag)
  const across = near.some((s) => {
    const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (L < 1.4 * r) return false;
    const t = Math.max(0, Math.min(1, ((o[0] - s.x1) * (s.x2 - s.x1) + (o[1] - s.y1) * (s.y2 - s.y1)) / (L * L)));
    return Math.hypot(s.x1 + t * (s.x2 - s.x1) - o[0], s.y1 + t * (s.y2 - s.y1) - o[1]) < 1;
  });
  return across ? null : { at: o, r };
}

/** The keynote tags on a plan view: a number word in a hexagon or a circle, and the tips of the arrows its leaders run
 * to. */
export function keyedTags(lines, { segs, index, paths, curves = null }, region) {
  const inR = (x, y) => x >= region[0] && x <= region[2] && y >= region[1] && y <= region[3];
  const out = [];
  for (const l of lines) {
    // (its circle read as brackets by OCR: "(1)")
    const tm = /^\(?(\d{1,2})\)?$/.exec(String(l.t || '').trim());
    if (!tm || !inR(l.cx, l.cy)) continue;
    const t = tm[1];
    const c = [l.cx, l.cy];
    // the hexagon: five or six short sides about the number, each at about one distance from it
    const near = [...index.query(c[0] - 18, c[1] - 18, c[0] + 18, c[1] + 18)].map((i) => segs[i]);
    const sides = near.filter((s) => {
      const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
      const d1 = Math.hypot(s.x1 - c[0], s.y1 - c[1]), d2 = Math.hypot(s.x2 - c[0], s.y2 - c[1]);
      return L > 3 && L < 16 && d1 > 4 && d1 < 16 && d2 > 4 && d2 < 16 && Math.abs(d1 - d2) < 0.25 * Math.max(d1, d2);
    });
    // (a hexagon: its sides about one length, in three directions 60 degrees apart - not an octagon nor a circle)
    const ang = sides.map((s) => ((Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * 180) / Math.PI + 180) % 180);
    const dirs = [...new Set(ang.map((a) => Math.round(a / 5) * 5 % 180))];
    const lens = sides.map((s) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1));
    const groups = [];
    for (const a of ang) { if (!groups.some((g) => Math.min(Math.abs(g - a), 180 - Math.abs(g - a)) < 6)) groups.push(a); }
    const sixty = groups.length === 3 && groups.every((g, i) => groups.every((h, j) => i === j || Math.abs(Math.min(Math.abs(g - h), 180 - Math.abs(g - h)) - 60) < 6));
    if (sides.length < 5 || sides.length > 8 || !sixty || Math.max(...lens) > 1.35 * Math.min(...lens) || !dirs.length) {
      // a circle round it - not a numbered note's own number in the notes list, its sentence beside it
      const listed = lines.some((q) => q !== l && Math.abs(q.cy - l.cy) < 0.6 * (l.size || 10) && q.x0 > l.cx && q.x0 - l.cx < 3 * (l.size || 10) && String(q.t || '').trim().length > 15);
      const ring = listed ? null : ringAbout(c, near, paths, curves);
      if (ring) out.push({ n: +t, at: ring.at, r: ring.r, tips: [], round: true });
      continue;
    }
    const r = sides.reduce((a, s) => a + Math.hypot(s.x1 - c[0], s.y1 - c[1]) + Math.hypot(s.x2 - c[0], s.y2 - c[1]), 0) / (2 * sides.length);
    out.push({ n: +t, at: c, r, tips: [] });
  }
  if (!out.length) return out;
  // the arrowheads: small filled shapes of three or four corners
  const heads = [];
  const byPath = new Map();
  for (const s of segs) { if (!byPath.has(s.p)) byPath.set(s.p, []); byPath.get(s.p).push(s); }
  for (const [pi, ss] of byPath) {
    const p = paths?.[pi];
    if (!p || (p.paint !== 'f' && p.paint !== 'b') || ss.length < 3 || ss.length > 4) continue;
    const vs = ss.map((s) => [s.x1, s.y1]);
    const xs = vs.map((v) => v[0]), ys = vs.map((v) => v[1]);
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    if (size < 3 || size > 22 || !inR(xs[0], ys[0])) continue;
    // the tip: the corner farthest from the others
    const far = vs.map((v) => vs.reduce((a, w) => a + Math.hypot(v[0] - w[0], v[1] - w[1]), 0));
    const k = far.indexOf(Math.max(...far));
    heads.push({ tip: vs[k], base: vs.filter((_, i) => i !== k) });
  }

  // a leader from the hexagon to an arrowhead: lines joined end to end from near the hexagon to near the head's base
  const ends = new Map();
  const ek = (x, y) => `${Math.round(x)},${Math.round(y)}`;
  for (const s of segs) {
    if (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 0.5) continue;
    for (const [a, b] of [[[s.x1, s.y1], [s.x2, s.y2]], [[s.x2, s.y2], [s.x1, s.y1]]]) {
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const k = ek(a[0] + dx, a[1] + dy);
        if (!ends.has(k)) ends.set(k, []);
        ends.get(k).push(b);
      }
    }
  }
  // (a circle's leader leaves it straight out from its middle: a duct's or a box's line touching it does not - round 7)
  const radial = (o, at, out) => {
    const u = [at[0] - o.at[0], at[1] - o.at[1]], v = [out[0] - at[0], out[1] - at[1]];
    const lu = Math.hypot(...u), lv = Math.hypot(...v);
    return lu > 0.5 && lv > 0.5 && Math.abs(lu - o.r) <= 2 && (u[0] * v[0] + u[1] * v[1]) / (lu * lv) > 0.7;
  };
  for (const h of heads) {
    const start = [h.base.reduce((a, v) => a + v[0], 0) / h.base.length, h.base.reduce((a, v) => a + v[1], 0) / h.base.length];
    // walk back along the leader (up to a few pieces) to a hexagon: from the head's base, or (0.119.0) from its tip when
    // the leader's line is drawn on to the tip through the head (a set's keynote arrows to refrigerant pipes)
    let hit = null;
    for (const [p0, prev0] of [[start, h.tip], [h.tip, start]]) {
      let p = p0, prev = prev0;
      for (let step = 0; step < 6 && !hit; step++) {
        const cands = (ends.get(ek(p[0], p[1])) || []).filter((q) => Math.hypot(q[0] - prev[0], q[1] - prev[1]) > 0.5 && Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.5)
          .filter((q) => !h.base.some((b) => Math.hypot(q[0] - b[0], q[1] - b[1]) < 1))
          .sort((a, b) => Math.hypot(b[0] - p[0], b[1] - p[1]) - Math.hypot(a[0] - p[0], a[1] - p[1]));
        if (!cands.length) break;
        // (0.119.0) any piece from here that reaches the tag's edge (a short shoulder beside a second arrow's long leader)
        const isHit = (q) => out.find((o) => Math.hypot(q[0] - o.at[0], q[1] - o.at[1]) <= o.r + 3 && (!o.round || radial(o, q, p)));
        const reach = cands.find((q) => isHit(q));
        const next = reach || cands[0];
        hit = isHit(next);
        prev = p; p = next;
      }
      if (hit) break;
    }
    if (hit) hit.tips.push(h.tip);
  }
  // a leader with no arrowhead: a line leaving the hexagon's edge, followed to its far end
  for (const o of out) {
    if (o.tips.length) continue;
    for (const i of index.query(o.at[0] - o.r - 3, o.at[1] - o.r - 3, o.at[0] + o.r + 3, o.at[1] + o.r + 3)) {
      const s = segs[i];
      const d1 = Math.hypot(s.x1 - o.at[0], s.y1 - o.at[1]), d2 = Math.hypot(s.x2 - o.at[0], s.y2 - o.at[1]);
      const [a, b] = d1 < d2 ? [[s.x1, s.y1], [s.x2, s.y2]] : [[s.x2, s.y2], [s.x1, s.y1]];
      const da = Math.min(d1, d2), db = Math.max(d1, d2);
      if (da < o.r - 2 || da > o.r + 2.5 || db < o.r + 6 || Math.hypot(b[0] - a[0], b[1] - a[1]) < 5) continue;
      if ((paths?.[s.p]?.w ?? 0) > 1 || !dark(paths?.[s.p])) continue;
      // (a circle's: lines of what it is drawn beside touch it, so only an arrow's leader counts - above)
      if (o.round) continue;
      // (not another hexagon's side: two tags drawn touching)
      if (out.some((q) => q !== o && Math.hypot(b[0] - q.at[0], b[1] - q.at[1]) <= q.r + 3)) continue;
      // (on along it, piece by piece)
      let prev = a, p = b;
      for (let step = 0; step < 5; step++) {
        const next = (ends.get(ek(p[0], p[1])) || []).filter((q) => Math.hypot(q[0] - prev[0], q[1] - prev[1]) > 0.5 && Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.5)
          .find((q) => { const u = [p[0] - prev[0], p[1] - prev[1]], v = [q[0] - p[0], q[1] - p[1]]; return (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)) > 0.3; });
        if (!next) break;
        prev = p; p = next;
      }
      if (!o.tips.some((t) => Math.hypot(t[0] - p[0], t[1] - p[1]) < 2)) o.tips.push(p);
    }
  }
  return out;
}
