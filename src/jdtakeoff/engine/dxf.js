// Reading DXF drawings (#89: reading DWG files). A DWG becomes DXF through a converter (which one is
// the user's call: tools/dwg-plan.md); this reads the DXF text - every drawing set's sheet as the takeoff engine reads a PDF page.
// Pure JavaScript, no outside code (DXF is a documented text format of group code / value pairs).
//
// parseDxf(text) -> { header, layers, styles, blocks, entities, layouts }:
//   header   the HEADER variables read ($INSUNITS, $ACADVER, $EXTMIN / $EXTMAX ...): { name: value | [x, y, z] }
//   layers   Map(name -> { name, color (ACI), trueColor (0xRRGGBB | null), off, frozen, plot (false: never plotted),
//            linetype, lineweight, handle })
//   styles   Map(name -> { name, font, width (factor), height })
//   blocks   Map(name -> { name, base: [x, y], entities: [...], xref (the drawing it points at, when it is an outside
//            reference: its entities are not in this file) })
//   entities the ENTITIES section, each { type, layer, color, linetype, lineweight, paper (0 model / 1 paper), layout
//            (its layout's name or owner), handle, ...its own fields }
//   layouts  [{ name, block, handle, limits?, order }] from the OBJECTS section's LAYOUTs
// Entities read: LINE, CIRCLE, ARC, ELLIPSE, LWPOLYLINE, POLYLINE (+ VERTEX / SEQEND), SPLINE (its fit or control
// points), TEXT, MTEXT (formatting codes taken out), ATTRIB / ATTDEF, INSERT (with its attributes), DIMENSION (its
// block), SOLID, POINT, VIEWPORT (its frozen layers, its clip outline), HATCH (its boundary loops: polylines with
// bulges, lines, arcs, ellipses), ACAD_TABLE (a table: its block, drawn like an insert), LEADER (its points) and
// MULTILEADER (its text, its leader lines and landing). Others are kept by type with the common fields only.

const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

/** The DXF text as [code, value] pairs (code a number, value the trimmed line). Handles CRLF and a BOM. */
export function dxfPairs(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (!Number.isFinite(code)) { i -= 1; continue; } // a stray line: resynchronise on the next number
    out.push([code, lines[i + 1].replace(/\s+$/, '')]);
  }
  return out;
}

/** MTEXT's text without its formatting: \P new line, \~ space, {\fArial|b0;...} and \H1.2; \C1; \A1; groups, %%c etc. */
export function mtextPlain(s) {
  let t = String(s || '');
  t = t.replace(/\\P/g, '\n').replace(/\\~/g, ' ');
  // \S1/2; stacked fractions -> 1/2
  t = t.replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, '$1/$2');
  // codes with an argument up to ';' (\f font, \H height, \W width, \Q oblique, \T tracking, \C colour, \c true colour, \A align, \p paragraph)
  t = t.replace(/\\[fFHWQTCcAp][^;\\]*;/g, '');
  t = t.replace(/\\[LlOoKkNn]/g, '');
  t = t.replace(/\\\\/g, '\\').replace(/\\\{/g, '{').replace(/\\\}/g, '}');
  t = t.replace(/[{}]/g, '');
  return specialChars(t);
}

/**
 * DXF's %% codes: %%c diameter, %%d degree, %%p plus-minus, %%u / %%o underline / overline (dropped), %%nnn a code;
 * \U+nnnn a character. The diameter is written Ø (U+00D8), as a model's PDF export writes it and the size labels read it ("12"Ø"),
 * whichever diameter character the drawing used (U+2300, U+2205).
 */
export function specialChars(s) {
  return String(s || '')
    .replace(/%%[cC]/g, '\u00D8').replace(/%%[dD]/g, '\u00B0').replace(/%%[pP]/g, '\u00B1')
    .replace(/%%[uUoO]/g, '').replace(/%%(\d{3})/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/[\u2300\u2205]/g, '\u00D8');
}

const COMMON = {
  8: ['layer', String], 62: ['color', num], 6: ['linetype', String], 370: ['lineweight', num], 67: ['paper', num],
  410: ['layout', String], 5: ['handle', String], 330: ['owner', String], 39: ['thickness', num], 48: ['ltscale', num],
  60: ['hidden', num], 420: ['trueColor', num],
};

/** One entity's pairs [from, to) -> the entity (its own fields by type). */
function readEntity(type, pairs) {
  const e = { type, layer: '0', color: 256, linetype: 'BYLAYER', lineweight: -1, paper: 0 };
  const pts = [];          // LWPOLYLINE vertices / SPLINE points / HATCH: collected in order
  let cur = null;          // the vertex being read
  const xs = {};           // the other numbered fields, first seen
  const texts = [];        // MTEXT 3 (chunks) then 1
  for (const [c, v] of pairs) {
    if (COMMON[c]) { const [k, f] = COMMON[c]; e[k] = f(v); continue; }
    if (type === 'VIEWPORT' && c === 341) { (e.frozenLayers ||= []).push(v); continue; }
    if (type === 'HATCH' || type === 'MULTILEADER' || type === 'MLEADER') continue; // (read below, in their order)
    if (type === 'LEADER' && (c === 10 || c === 20)) { if (c === 10) pts.push({ x: num(v), y: 0 }); else if (pts.length) pts[pts.length - 1].y = num(v); continue; }
    if (type === 'LWPOLYLINE' || type === 'SPLINE') {
      if (c === 10) { cur = { x: num(v), y: 0 }; pts.push(cur); continue; }
      if (c === 20 && cur) { cur.y = num(v); continue; }
      if (c === 42 && cur && type === 'LWPOLYLINE') { cur.bulge = num(v); continue; }
      if (type === 'SPLINE' && c === 11) { (e.fit ||= []).push({ x: num(v), y: 0 }); continue; }
      if (type === 'SPLINE' && c === 21 && e.fit?.length) { e.fit[e.fit.length - 1].y = num(v); continue; }
    }
    if (type === 'MTEXT' && (c === 1 || c === 3)) { texts.push(v); continue; }
    if (!(c in xs)) xs[c] = v;
  }
  const P = (a, b) => [num(xs[a]), num(xs[b])];
  switch (type) {
    case 'LINE': e.a = P(10, 20); e.b = P(11, 21); break;
    case 'POINT': e.p = P(10, 20); break;
    case 'CIRCLE': e.c = P(10, 20); e.r = num(xs[40]); break;
    case 'ARC': e.c = P(10, 20); e.r = num(xs[40]); e.a0 = num(xs[50]); e.a1 = num(xs[51]); break;
    case 'ELLIPSE': e.c = P(10, 20); e.major = P(11, 21); e.ratio = num(xs[40]) || 1; e.t0 = num(xs[41]); e.t1 = xs[42] !== undefined ? num(xs[42]) : 2 * Math.PI; break;
    case 'LWPOLYLINE': e.pts = pts.map((p) => [p.x, p.y, p.bulge || 0]); e.closed = (num(xs[70]) & 1) === 1; e.width = num(xs[43]); break;
    case 'SPLINE': e.ctrl = pts.map((p) => [p.x, p.y]); e.fit = (e.fit || []).map((p) => [p.x, p.y]); e.closed = (num(xs[70]) & 1) === 1; e.degree = num(xs[71]) || 3; break;
    case 'TEXT': case 'ATTRIB': case 'ATTDEF':
      e.p = P(10, 20); e.p2 = xs[11] !== undefined ? P(11, 21) : null; e.h = num(xs[40]); e.text = specialChars(xs[1] || '');
      e.rot = num(xs[50]); e.wf = xs[41] !== undefined ? num(xs[41]) : 1; e.style = xs[7] || 'STANDARD';
      e.halign = num(xs[72]); e.valign = num(xs[type === 'TEXT' ? 73 : 74]); e.tag = xs[2] || '';
      if (type !== 'TEXT' && (num(xs[70]) & 1)) e.invisible = true;
      break;
    case 'MTEXT':
      e.p = P(10, 20); e.h = num(xs[40]); e.w = num(xs[41]); e.attach = num(xs[71]) || 1; e.style = xs[7] || 'STANDARD';
      e.text = mtextPlain(texts.join(''));
      e.ls = xs[44] !== undefined ? num(xs[44]) || 1 : 1; // the line spacing factor
      // the direction: 50 (degrees) or the x-axis vector 11 / 21
      e.rot = xs[50] !== undefined ? num(xs[50]) : xs[11] !== undefined ? (Math.atan2(num(xs[21]), num(xs[11])) * 180) / Math.PI : 0;
      break;
    case 'INSERT':
      e.block = xs[2] || ''; e.p = P(10, 20); e.sx = xs[41] !== undefined ? num(xs[41]) : 1; e.sy = xs[42] !== undefined ? num(xs[42]) : 1;
      e.rot = num(xs[50]); e.cols = num(xs[70]) || 1; e.rows = num(xs[71]) || 1; e.dc = num(xs[44]); e.dr = num(xs[45]);
      e.attribsFollow = num(xs[66]) === 1;
      break;
    case 'POLYLINE': e.closed = (num(xs[70]) & 1) === 1; e.flags = num(xs[70]); break;
    case 'VERTEX': e.p = P(10, 20); e.bulge = num(xs[42]); e.flags = num(xs[70]); break;
    case 'DIMENSION': e.block = xs[2] || ''; e.p = P(10, 20); e.text = specialChars(xs[1] || ''); e.measured = num(xs[42]); break;
    case 'SOLID': case 'TRACE': case '3DFACE': e.pts = [P(10, 20), P(11, 21), P(13, 23), P(12, 22)]; break;
    case 'VIEWPORT':
      e.c = P(10, 20); e.w = num(xs[40]); e.h = num(xs[41]); e.id = num(xs[69]); e.view = P(12, 22); e.viewH = num(xs[45]);
      e.twist = num(xs[51]); e.status = num(xs[68]); e.flags = num(xs[90]);
      // (65536: clipped to an outline - the entity 340 names; 131072: turned off)
      e.clipBy = e.flags & 65536 ? xs[340] || null : null;
      e.off = (e.flags & 131072) !== 0 || e.status === 0;
      break;
    case 'HATCH': { const h = hatchOf(pairs); e.pattern = h.pattern; e.solid = h.solid; e.loops = h.loops; break; }
    case 'ACAD_TABLE':
      // a table is a block reference to its own drawn block (*T...): drawn like an insert, its direction 11 / 21
      e.block = xs[2] || ''; e.p = P(10, 20); e.sx = 1; e.sy = 1;
      e.rot = xs[11] !== undefined ? (Math.atan2(num(xs[21]), num(xs[11])) * 180) / Math.PI : 0;
      break;
    case 'LEADER': e.pts = pts.map((p) => [p.x, p.y, 0]); e.arrow = num(xs[71]) === 1; break;
    case 'MULTILEADER': case 'MLEADER': Object.assign(e, mleaderOf(pairs)); e.type = 'MULTILEADER'; break;
    default: break;
  }
  return e;
}

/** Points along an arc (degrees, counter-clockwise from a0 to a1; ccw false runs the other way), one every 10 degrees or less. */
export function arcPoints(cx, cy, r, a0, a1, ccw = true) {
  let s = a0, e = a1;
  if (!ccw) { s = -a0; e = -a1; }
  while (e <= s) e += 360;
  const n = Math.max(2, Math.ceil((e - s) / 10));
  const out = [];
  for (let k = 0; k <= n; k++) {
    const t = ((s + ((e - s) * k) / n) * Math.PI) / 180;
    out.push(ccw ? [cx + r * Math.cos(t), cy + r * Math.sin(t)] : [cx + r * Math.cos(-t), cy + r * Math.sin(-t)]);
  }
  return out;
}

/** A polyline's points with its bulges turned into arcs (for a hatch's outline: a polygon). */
export function bulgedPoints(vs, closed) {
  const out = [];
  const n = closed ? vs.length : vs.length - 1;
  for (let i = 0; i < n; i++) {
    const p = vs[i], q = vs[(i + 1) % vs.length];
    out.push([p[0], p[1]]);
    const b = p[2] || 0;
    if (!b) continue;
    const th = 4 * Math.atan(b), dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy);
    if (L < 1e-12) continue;
    const r = L / (2 * Math.sin(Math.abs(th) / 2));
    const off = r * Math.cos(Math.abs(th) / 2) * Math.sign(b);
    const cx = (p[0] + q[0]) / 2 - (dy / L) * off, cy = (p[1] + q[1]) / 2 + (dx / L) * off;
    const a0 = (Math.atan2(p[1] - cy, p[0] - cx) * 180) / Math.PI, a1 = (Math.atan2(q[1] - cy, q[0] - cx) * 180) / Math.PI;
    out.push(...arcPoints(cx, cy, r, a0, a1, b > 0).slice(1, -1));
  }
  if (!closed && vs.length) out.push([vs[vs.length - 1][0], vs[vs.length - 1][1]]);
  return out;
}

/**
 * A HATCH's boundary loops, read in their order (its own elevation point and the seed points after the loops are no
 * part of them): each loop a polygon [[x, y], ...] - a polyline loop with its bulges, or edges (lines, arcs, ellipses;
 * a spline edge by its control points).
 */
function hatchOf(pairs) {
  const out = { pattern: '', solid: false, loops: [] };
  let i = 0;
  const at = (c) => pairs[i] && pairs[i][0] === c;
  const take = () => pairs[i++];
  const val = (c) => { while (i < pairs.length && pairs[i][0] !== c) i++; return i < pairs.length ? num(take()[1]) : 0; };
  for (; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 2 && !out.pattern) out.pattern = v;
    if (c === 70) out.solid = num(v) === 1;
    if (c === 91) { i++; break; }
  }
  const nLoops = num(pairs[i - 1]?.[1]);
  for (let L = 0; L < nLoops && i < pairs.length; L++) {
    const flag = val(92);
    if (flag & 2) {
      // a polyline loop: 72 has bulges, 73 closed, 93 how many vertices, then 10 / 20 (42)
      let bulge = 0;
      while (i < pairs.length && pairs[i][0] !== 93) { if (at(72)) bulge = num(pairs[i][1]); i++; }
      const n = val(93);
      const vs = [];
      for (let k = 0; k < n && i < pairs.length; k++) {
        const x = val(10), y = val(20);
        const b = bulge && at(42) ? num(take()[1]) : 0;
        vs.push([x, y, b]);
      }
      if (vs.length >= 2) out.loops.push(bulgedPoints(vs, true)); // (a hatch's boundary closes itself)
    } else {
      const n = val(93);
      const pts = [];
      for (let k = 0; k < n && i < pairs.length; k++) {
        const t = val(72);
        if (t === 1) { const x0 = val(10), y0 = val(20), x1 = val(11), y1 = val(21); if (!pts.length) pts.push([x0, y0]); pts.push([x1, y1]); }
        else if (t === 2) {
          const cx = val(10), cy = val(20), r = val(40), a0 = val(50), a1 = val(51);
          const ccw = at(73) ? num(take()[1]) !== 0 : true;
          const arc = arcPoints(cx, cy, r, ccw ? a0 : 360 - a0, ccw ? a1 : 360 - a1, ccw);
          pts.push(...(pts.length ? arc.slice(1) : arc));
        } else if (t === 3) {
          const cx = val(10), cy = val(20), mx = val(11), my = val(21), ratio = val(40), a0 = val(50), a1 = val(51);
          const ccw = at(73) ? num(take()[1]) !== 0 : true;
          const R = Math.hypot(mx, my), rot = Math.atan2(my, mx);
          let s = (a0 * Math.PI) / 180, e = (a1 * Math.PI) / 180;
          if (!ccw) { [s, e] = [-s, -e]; }
          while (e <= s) e += 2 * Math.PI;
          const N = Math.max(4, Math.ceil(((e - s) * 180) / Math.PI / 10));
          for (let q = pts.length ? 1 : 0; q <= N; q++) {
            const u = s + ((e - s) * q) / N, uu = ccw ? u : -u;
            const x = R * Math.cos(uu), y = R * ratio * Math.sin(uu);
            pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
          }
        } else if (t === 4) {
          // a spline edge: its control points (the outline of a fill, not a drawn line)
          val(94); // the degree (then its rational / periodic flags)
          const nk = val(95), nc = val(96);
          for (let q = 0; q < nk; q++) val(40);
          for (let q = 0; q < nc; q++) pts.push([val(10), val(20)]);
        }
      }
      if (pts.length >= 3) out.loops.push(pts);
    }
    // the source boundary objects this loop came from (97 how many, then their handles)
    while (i < pairs.length && pairs[i][0] !== 97 && pairs[i][0] !== 92 && pairs[i][0] !== 75) i++;
    if (at(97)) { const k = num(take()[1]); for (let q = 0; q < k && at(330); q++) i++; }
  }
  return out;
}

/**
 * A MULTILEADER's text and lines from its context data: the text (304, as MTEXT writes it) at its location (12 / 22)
 * and height (41), turned by its direction (13 / 23); each leader's lines (LEADER_LINE{ ... } vertices 10 / 20, from
 * the arrow's point) on to its last point (10 / 20 in LEADER{) and its landing (the dogleg 11 / 21 times its length
 * 40). -> { text, p, h, rot, attach, width, leaders: [[[x, y], ...]] }
 */
function mleaderOf(pairs) {
  const out = { text: '', p: null, h: 0, rot: 0, attach: 1, width: 0, leaders: [] };
  let depth = 0, inText = false;
  let leader = null, line = null, dog = null, dogLen = 0, last = null;
  const xy = (i) => [num(pairs[i][1]), pairs[i + 1] && pairs[i + 1][0] === pairs[i][0] + 10 ? num(pairs[i + 1][1]) : 0];
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 300 && /CONTEXT_DATA\{/.test(v)) { depth = 1; continue; }
    if (c === 302 && /LEADER\{/.test(v)) { leader = { lines: [] }; last = null; dog = null; dogLen = 0; continue; }
    if (c === 304 && /LEADER_LINE\{/.test(v)) { line = []; continue; }
    if (c === 305 && line) { if (leader) leader.lines.push(line); line = null; continue; }
    if (c === 303 && leader) {
      // the leader: each line from its arrow on to the last point, then the landing
      for (const ln of leader.lines.length ? leader.lines : [[]]) {
        const pts = [...ln];
        if (last && (!pts.length || Math.hypot(pts[pts.length - 1][0] - last[0], pts[pts.length - 1][1] - last[1]) > 1e-9)) pts.push(last);
        if (last && dog && dogLen > 0) pts.push([last[0] + dog[0] * dogLen, last[1] + dog[1] * dogLen]);
        if (pts.length >= 2) out.leaders.push(pts);
      }
      leader = null;
      continue;
    }
    if (c === 301) { depth = 0; continue; }
    if (!depth) continue;
    if (line) { if (c === 10) line.push(xy(i)); continue; }
    if (leader) {
      if (c === 10) last = xy(i);
      else if (c === 11) dog = xy(i);
      else if (c === 40) dogLen = num(v);
      continue;
    }
    if (c === 304 && !inText) { out.text = mtextPlain(v); inText = true; continue; }
    if (c === 12) out.p = xy(i);
    else if (c === 13) { const d = xy(i); if (Math.hypot(d[0], d[1]) > 1e-12) out.rot = (Math.atan2(d[1], d[0]) * 180) / Math.PI; }
    else if (c === 41 && !out.h) out.h = num(v);
    else if (c === 43) out.width = num(v);
    else if (c === 171) out.attach = num(v) || 1;
  }
  return out;
}

/**
 * A section's entities from its pairs. A POLYLINE's VERTEXes and an INSERT's ATTRIBs (when its 66 says they follow) are
 * gathered under it, up to SEQEND.
 */
function readEntities(pairs) {
  const out = [];
  const next = (i) => { let k = i + 1; while (k < pairs.length && pairs[k][0] !== 0) k++; return k; };
  let i = 0;
  while (i < pairs.length) {
    if (pairs[i][0] !== 0) { i++; continue; }
    const type = pairs[i][1];
    let j = next(i);
    const e = readEntity(type, pairs.slice(i + 1, j));
    i = j;
    if (type === 'POLYLINE' || (type === 'INSERT' && e.attribsFollow)) {
      const want = type === 'POLYLINE' ? 'VERTEX' : 'ATTRIB';
      const kids = [];
      while (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === want) {
        j = next(i);
        kids.push(readEntity(want, pairs.slice(i + 1, j)));
        i = j;
      }
      if (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === 'SEQEND') i = next(i);
      if (type === 'POLYLINE') e.pts = kids.filter((v) => !(v.flags & 16)).map((v) => [v.p[0], v.p[1], v.bulge || 0]); // 16: a spline frame point
      else e.attribs = kids;
    }
    out.push(e);
  }
  return out;
}

/** The pairs of each SECTION by name: { HEADER: [...], TABLES: [...], BLOCKS: [...], ENTITIES: [...], OBJECTS: [...] }. */
function sectionsOf(pairs) {
  const out = {};
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === 0 && pairs[i][1] === 'SECTION' && pairs[i + 1]?.[0] === 2) {
      const name = pairs[i + 1][1];
      let j = i + 2;
      while (j < pairs.length && !(pairs[j][0] === 0 && pairs[j][1] === 'ENDSEC')) j++;
      out[name] = pairs.slice(i + 2, j);
      i = j;
    }
  }
  return out;
}

function readHeader(pairs) {
  const h = {};
  let name = null;
  for (const [c, v] of pairs || []) {
    if (c === 9) { name = v; continue; }
    if (!name) continue;
    if (c === 10) h[name] = [num(v)];
    else if ((c === 20 || c === 30) && Array.isArray(h[name])) h[name].push(num(v));
    else if (!(name in h)) h[name] = c === 1 || c === 2 || c === 3 || c === 7 ? v : num(v);
  }
  return h;
}

/** The TABLES section's LAYER and STYLE records. */
function readTables(pairs) {
  const layers = new Map(), styles = new Map();
  const recs = [];
  for (let i = 0; i < (pairs || []).length; i++) {
    if (pairs[i][0] !== 0 || (pairs[i][1] !== 'LAYER' && pairs[i][1] !== 'STYLE')) continue;
    let j = i + 1;
    while (j < pairs.length && pairs[j][0] !== 0) j++;
    recs.push([pairs[i][1], pairs.slice(i + 1, j)]);
    i = j - 1;
  }
  for (const [type, ps] of recs) {
    const f = {};
    for (const [c, v] of ps) if (!(c in f)) f[c] = v;
    if (type === 'LAYER' && f[2] !== undefined) {
      const color = num(f[62]);
      layers.set(f[2], {
        name: f[2], color: Math.abs(color) || 7, trueColor: f[420] !== undefined ? num(f[420]) : null, off: color < 0, frozen: (num(f[70]) & 1) === 1,
        // (290 = 0: a layer set not to plot; the Defpoints layer never plots)
        plot: !(f[290] !== undefined && num(f[290]) === 0) && !/^defpoints$/i.test(f[2]),
        linetype: f[6] || 'CONTINUOUS', lineweight: f[370] !== undefined ? num(f[370]) : -3, handle: f[5] || '',
      });
    }
    if (type === 'STYLE' && f[2] !== undefined) styles.set(f[2], { name: f[2], font: f[3] || '', width: f[41] !== undefined ? num(f[41]) : 1, height: num(f[40]) });
  }
  return { layers, styles };
}

function readBlocks(pairs) {
  const blocks = new Map();
  for (let i = 0; i < (pairs || []).length; i++) {
    if (!(pairs[i][0] === 0 && pairs[i][1] === 'BLOCK')) continue;
    let j = i + 1;
    while (j < pairs.length && pairs[j][0] !== 0) j++;
    const head = {};
    for (const [c, v] of pairs.slice(i + 1, j)) if (!(c in head)) head[c] = v;
    let k = j;
    while (k < pairs.length && !(pairs[k][0] === 0 && pairs[k][1] === 'ENDBLK')) k++;
    const name = head[2] ?? head[3] ?? '';
    // (70 & 4: an outside reference - its drawing is the file 1 names, its entities are not in this one)
    const xref = (num(head[70]) & 4) ? String(head[1] || name) : null;
    blocks.set(name, { name, base: [num(head[10]), num(head[20])], layout: head[410] || null, handle: head[5] || '', record: head[330] || '', ...(xref ? { xref } : {}), entities: readEntities(pairs.slice(j, k)) });
    i = k;
  }
  return blocks;
}

function readLayouts(pairs) {
  const out = [];
  for (let i = 0; i < (pairs || []).length; i++) {
    if (!(pairs[i][0] === 0 && pairs[i][1] === 'LAYOUT')) continue;
    let j = i + 1;
    while (j < pairs.length && pairs[j][0] !== 0) j++;
    const f = {}, all = [];
    for (const [c, v] of pairs.slice(i + 1, j)) { all.push([c, v]); if (!(c in f)) f[c] = v; }
    // the layout's name is the 1 after the AcDbLayout marker; its block record the 330 after it
    const k = all.findIndex(([c, v]) => c === 100 && v === 'AcDbLayout');
    const tail = k >= 0 ? all.slice(k) : all;
    const pick = (code) => tail.find(([c]) => c === code)?.[1];
    out.push({ name: pick(1) || f[1] || '', order: num(pick(71)), blockRecord: pick(330) || '', handle: f[5] || '',
      limits: [num(pick(10)), num(pick(20)), num(pick(11)), num(pick(21))], paper: [num(f[44]), num(f[45])] });
    i = j - 1;
  }
  return out.sort((a, b) => a.order - b.order);
}

/** A DXF drawing's text -> what it holds (see the module's words). */
export function parseDxf(text) {
  const pairs = dxfPairs(text);
  const S = sectionsOf(pairs);
  const header = readHeader(S.HEADER);
  const { layers, styles } = readTables(S.TABLES);
  const blocks = readBlocks(S.BLOCKS);
  const entities = readEntities(S.ENTITIES || []);
  const layouts = readLayouts(S.OBJECTS);
  return { header, layers, styles, blocks, entities, layouts };
}
