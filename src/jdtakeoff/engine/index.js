// JD Takeoff's engine (pure apart from the pdf.js / pdf-lib it is handed): a drawing set in, everything the takeoff
// needs out - the sheet index, every schedule, and on each plan view its rooms, air devices (letter, cfm, how known),
// VAV boxes and duct runs (sizes, fittings) - each with where it sits on its sheet and how sure the reading is.
//
//   const result = await readSet(bytes, { pdfjs, onProgress, lib })
//   result = { pages, sheets: [sheet], schedules: [schedule], plans: [plan], airTypes, flags, vdRunouts, unknownGlyphs,
//              libraryGlyphs (characters the glyph library gave: { key, char, count, sheets, font, at }) }
//   sheet  = { n, number, title, kind, discipline, views, textScore, fonts, unknown, linework, frame }
//   plan   = { page, sheet, view, ptPerFt, region, rooms, devices, tags, vavs, runs, stretches, marks (dampers, access
//              panels on the ducts: marks.js), notDuct (double lines left out as pipes, tag boxes or cabinets:
//              notduct.js),
//              flags, frame }
//   frame  = { rotate, shown, userView }: every point here is in the page's points as the sheet is SHOWN (its /Rotate
//            applied: pageread.js); shown = the matrix from PDF user space into that frame (toUserPt goes back)
import { openSet } from './setread.js';
import { pageTables } from './grid.js';
import { readSchedule, headersOf, takeoffSchedules } from './schedules.js';
import { readPlan } from './plan.js';
import { ductSegs, penLabelSupport, symbolPenSegs, wallsOf, pairWalls, stretchesOf, labelStretches, sizeLabelsOf, sizeLabel, leaveOutUnits, leaderOfLabel, labelLeaders, onLeaders, anyLeaderEnd, scaleFromLabels } from './ducts.js';
import { elevNotes } from './fittings.js';
import { vertOffsetsOf } from './vertoffsets.js';
import { crossingsOf } from './crossings.js';
import { linkStretches, carrySizes, chainRuns, markVavs, dropOverCasings } from './ductgraph.js';
import { SegIndex } from './geom.js';
import { placeVavBoxes, cutCasings, reindexBoxes } from './vavbox.js';
import { growShape, trimFlex, extendOverHatch, growOuterShape, boxAroundPoint } from './unitbox.js';
import { readMarks, dampersInRunouts } from './marks.js';
import { ductSpec } from './spec.js';
import { endSymbol, roundRisers, existingAt, existingAcross } from './endsymbols.js';
import { readKeynotes, keyedTags } from './keynotes.js';
import { OCR_SURE } from './ocr.js';
import { readLegend, findSymbols } from './legend.js';
import { notDuct, pipeLabels, pipeText, INSTRUMENT_TAG, cabinetsOf, nameCabinets, tagBars, unitsBeside, linesSideBySide, linerInside, louverOutline } from './notduct.js';
import { scaleText, titledAsPlan } from './sheets.js';
import { isDxf, dxfToPdf } from './dxfpdf.js';
import { isDwg, looksDwg, dwgToDxf, DWG_NAMES } from './dwg.js';
import { penClass } from './dxfpage.js';

/** Where a page's points sit on the PDF page (the sheet as shown vs PDF user space): pageread.js shownFrame. */
const frameOf = (pg) => ({ rotate: pg.rotate || 0, shown: (pg.shown || [1, 0, 0, 1, 0, 0]).slice(), userView: (pg.userView || pg.view).slice() });

/** Why a sheet was read by OCR, in words. */
/** A sheet kind in words (the flags). */
const KIND_WORD = { demo: 'demolition', detail: 'details', controls: 'controls', piping: 'piping', schedule: 'schedules', legend: 'legend' };
const OCR_WHY = { scan: 'a scan', lines: 'text drawn as lines', outlines: 'text drawn as outlines', dead: 'fonts nothing names', broken: 'a text layer that does not match the letters drawn' };
/** (engine 1.20) How a sheet drawn turned on its page lay, by the turn that read it upright (textlayer.js, ocr.js pickTurn). */
const TURN_WORD = { 90: 'its text running up the page', 180: 'upside down', 270: 'its text running down the page' };
/** (engine 1.20) Why a font's text layer was taken as broken (textlayer.js brokenText), in words. */
const LAYER_WHY = { junk: 'characters that do not belong in text', 'junk-lines': 'characters that do not belong in text in many of its lines', latin: 'letters that stand for others', none: 'no words a drawing uses' };

// (1.20: OCR on bad PDFs - a broken text layer read by OCR, a sheet drawn turned read upright, a schedule's tight cells
// read one by one: an OCR'd or turned sheet can read its runs anew)
export const ENGINE_VERSION = '1.22';

/** Air device types from the air device schedule(s): { letter: { service, faceIn, neckIn, maxCfm, type, model, mfr } }. */
export function airTypesOf(schedules) {
  const out = {};
  for (const s of schedules) {
    if (s.kind !== 'air_device') continue;
    for (const r of s.rows) {
      // (a row that is a tag's meaning, not a device: "X ... BALANCED CFM OF OPEN ENDED DUCT TERMINATIONS")
      if (/OPEN[\s-]*ENDED/i.test(Object.values(r.cells).join(' '))) { out[r.tag] = { service: null, openEnd: true, type: '', faceIn: null, neckIn: null, neck: null, maxCfm: null, mfr: '', model: '', schedule: s.sheet }; continue; }
      // (its service: the service column, else the section of the schedule it is under - "RETURN AIR DEVICE" -, else
      // its type's words)
      const section = /\b(SUPPLY|RETURN|EXHAUST|TRANSFER)\b/i.exec(s.title || '')?.[1] || '';
      const svc = String(r.cells.service || section || r.cells.type || '').toUpperCase();
      const service = /EXHAUST/.test(svc) && !/RETURN/.test(svc) ? 'EA' : /RETURN|TRANSFER|EXHAUST/.test(svc) ? 'RA' : 'SA';
      const face = r.values.face_in, neck = r.values.neck_in;
      out[r.tag] = {
        service, type: r.cells.type || '', faceIn: face ? { w: face.w, d: face.d, ...(face.shape === 'round' && /[ØøΦ]|\bDIA|\bROUND\b|\bRD\b/i.test(String(r.cells.face_in || '')) ? { round: true } : {}) } : null,
        neckIn: neck?.shape === 'round' ? neck.w : null, neck: neck || null, maxCfm: r.values.max_cfm ?? null,
        mfr: r.cells.mfr || '', model: r.cells.model || '', schedule: s.sheet,
      };
    }
  }
  return out;
}

/** The sides of a view where its drawing is cropped: [x0, y0, x1, y1] with null for a side not cut (many lines end at the
 * drawing's outermost line on that side). */
export function cropEdges(segs, region, ductSegs) {
  const inR = (x, y) => x >= region[0] && x <= region[2] && y >= region[1] && y <= region[3];
  // (the ends of lines running across that side, not along it: a wall along the edge is no crop)
  // (and lines of other kinds than the ductwork's stop there too: a main's taps along one line are no crop)
  const isDuct = new Set(ductSegs);
  const pts = [];
  for (const s of segs) {
    const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (L < 0.3) continue;
    const duct = isDuct.has(s);
    for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]]) if (inR(x, y)) pts.push([x, y, Math.abs(s.x2 - s.x1) / L, Math.abs(s.y2 - s.y1) / L, duct]);
  }
  const dp = [];
  for (const s of ductSegs) for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]]) if (inR(x, y)) dp.push([x, y]);
  if (dp.length < 20) return [null, null, null, null];
  // each side: from the ductwork's outermost lines inward, the first line where lines of every kind stop together (a
  // dozen or more) with almost no ductwork past it
  // (the ductwork's extent without its few stray lines: a title's rule drawn in the duct's pen)
  const robust = (ax) => { const v = dp.map((q) => q[ax]).sort((a, b) => a - b); return [v[3], v[v.length - 4]]; };
  return [0, 1, 2, 3].map((k) => {
    const ax = k % 2, sgn = k < 2 ? 1 : -1;
    const [lo, hi] = robust(ax);
    const ref = k < 2 ? lo : hi;
    const [alo, ahi] = robust(1 - ax);
    const ext = ahi - alo;
    const vals = [...new Set(dp.map((q) => Math.round(q[ax] * 2) / 2))].filter((v) => Math.abs(v - ref) <= 6).sort((a, b) => sgn * (a - b));
    for (const v of vals) {
      // (not the region's own bound: a view that runs to the sheet's split line is cut by the region, said elsewhere)
      if (Math.abs(v - region[k]) < 1) continue;
      const on = pts.filter((q) => Math.abs(q[ax] - v) < 0.4 && q[2 + ax] > 0.5);
      const past = dp.filter((q) => sgn * (v - q[ax]) > 0.5).length;
      // (spread along the edge, a third of the ductwork's width or more)
      const along = on.map((q) => q[1 - ax]);
      // (a crop is not drawn: a long line along it is a wall the lines across stop at)
      const wall = segs.some((g) => Math.abs((ax ? g.y1 : g.x1) - v) < 0.6 && Math.abs((ax ? g.y2 : g.x2) - v) < 0.6 && Math.abs(ax ? g.x2 - g.x1 : g.y2 - g.y1) > 0.15 * ext);
      if (!wall && on.length >= 12 && on.filter((q) => !q[4]).length >= 6 && Math.max(...along) - Math.min(...along) >= 0.3 * ext && past <= 0.02 * dp.length) return v;
    }
    return null;
  });
}

/** A short unlabelled stretch inside a wider one's corridor: along it, within its width, on it or in a gap between it
 * and the same duct running on (no more than three of its widths). */
function insideWider(X, stretches, ptPerFt) {
  if (X.size || X.vav || X.u1 - X.u0 > Math.max(2.5 * X.dPt, 2 * ptPerFt)) return false;
  const mid = [(X.a[0] + X.b[0]) / 2, (X.a[1] + X.b[1]) / 2];
  for (const A of stretches) {
    if (A === X) continue;
    const c = A.dir[0] * X.dir[0] + A.dir[1] * X.dir[1];
    const r = A.nrm[0] * mid[0] + A.nrm[1] * mid[1];
    if (Math.abs(c) >= 0.995) {
      if (A.dPt < X.dPt + 3 || Math.abs(r - A.rho) + X.dPt / 2 > A.dPt / 2 + 0.5) continue;
    } else if (Math.abs(c) < 0.05) {
      // across A: X's whole length within A's walls, on A or a fitting's length past its end (the lines of a fitting
      // drawn there: a transition's two ends, a shoe's sides)
      const ra = A.nrm[0] * X.a[0] + A.nrm[1] * X.a[1], rb = A.nrm[0] * X.b[0] + A.nrm[1] * X.b[1];
      if (Math.max(Math.abs(ra - A.rho), Math.abs(rb - A.rho)) > A.dPt / 2 + 3) continue;
      const um = A.dir[0] * mid[0] + A.dir[1] * mid[1];
      if (um >= A.u0 - 1.5 * A.dPt && um <= A.u1 + 1.5 * A.dPt) return true;
      continue;
    } else continue;
    const u = A.dir[0] * mid[0] + A.dir[1] * mid[1];
    if (u >= A.u0 && u <= A.u1) return true;
    // in a gap: the same duct (on A's centreline, perhaps narrower past a transition) runs on beyond the point
    const gapEnd = u > A.u1 ? A.u1 : A.u0;
    if (Math.abs(u - gapEnd) > 3 * A.dPt) continue;
    for (const B of stretches) {
      if (B === A || B === X || Math.abs(Math.abs(B.dir[0] * A.dir[0] + B.dir[1] * A.dir[1]) - 1) > 0.005) continue;
      const bm = [(B.a[0] + B.b[0]) / 2, (B.a[1] + B.b[1]) / 2];
      // (a transition flat on one side moves the centreline by half the change of width)
      if (Math.abs(A.nrm[0] * bm[0] + A.nrm[1] * bm[1] - A.rho) > Math.abs(A.dPt - B.dPt) / 2 + 1) continue;
      const e0 = A.dir[0] * B.a[0] + A.dir[1] * B.a[1], e1 = A.dir[0] * B.b[0] + A.dir[1] * B.b[1];
      if (u > A.u1 ? Math.min(e0, e1) >= u - 1 : Math.max(e0, e1) <= u + 1) return true;
    }
  }
  return false;
}

/** A stroked solid dark pen (black, not the screened grey of the architecture). */
function solidDark(p) {
  if (!p || (p.paint !== 's' && p.paint !== 'b') || p.dash) return false;
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(p.color || '#000000');
  return !m || 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) < 64;
}

/**
 * The pen a view's size tags' leaders are drawn in, when it is heavier than the fine pens always taken as leaders: of
 * the dark solid pens over 0.4 pt and finer than the duct's, the one whose lines alone lead from the most tags that had
 * no leader - 3 at least and a third of the view's tags - with most of its lines longer than a letter's strokes (a pen
 * that writes the text leads nowhere). page: { pg, lines }; plan: { segs, index }; labels: sizeLabelsOf's with the fine
 * pens. -> its width, or null.
 */
export function midLeaderPen(page, plan, labels, ductPen, region) {
  if (!labels.length) return null;
  const pens = new Map(); // width -> { n, short }
  for (const g of plan.segs) {
    const p = page.pg.paths[g.p];
    if (!solidDark(p) || p.w <= 0.4 || p.w >= ductPen - 0.03) continue;
    const w = Math.round(p.w * 100) / 100;
    const e = pens.get(w) || { n: 0, short: 0 };
    e.n++;
    if (Math.hypot(g.x2 - g.x1, g.y2 - g.y1) < 5) e.short++;
    pens.set(w, e);
  }
  let best = null;
  for (const [w, e] of pens) {
    if (e.short >= 0.5 * e.n) continue;
    const thinW = (g) => { const p = page.pg.paths[g.p]; return solidDark(p) && Math.abs(p.w - w) < 0.005; };
    const led = sizeLabelsOf(page.lines, { region, segs: plan.segs, index: plan.index, thin: thinW }).filter((l, i) => l.at && !labels[i]?.at).length;
    if (led >= 3 && led >= labels.length / 3 && (!best || led > best.led)) best = { w, led };
  }
  return best ? best.w : null;
}

/**
 * (0.119.0) The louvers a view's notes name: [{ at (the note's leader end, or its middle), sys: 'OA' | 'EA' }]. A note
 * runs to a few lines ("4'-0" L x 3'-4" H LOUVER" / "W/ MIN 50% FREE AREA" / "BIRD SCREEN"); its leader may leave any
 * of them.
 */
export function louverNotes(viewLines, allLines, { segs, index, thin }) {
  const out = [];
  const used = new Set();
  for (const l of viewLines) {
    if (used.has(l) || !/\bLOUVERS?\b|\bLVR\b/i.test(l.t || '')) continue;
    // the note's lines: stacked under and over it, starting where it starts
    const h = Math.max(4, (l.y1 - l.y0) || l.size || 6);
    const block = [l];
    for (let grow = true; grow;) {
      grow = false;
      for (const q of allLines) {
        if (block.includes(q) || Math.abs(q.x0 - l.x0) > 2 * h) continue;
        if (block.some((b) => Math.abs(b.cy - q.cy) <= 1.8 * h && Math.abs(b.cy - q.cy) > 0.2 * h)) { block.push(q); grow = true; }
      }
      if (block.length > 6) break;
    }
    for (const b of block) used.add(b);
    const text = block.map((b) => b.t).join(' ').toUpperCase();
    const sys = /\bRELIEF\b|\bEXHAUST\b|\bEXH\b/.test(text) ? 'EA' : 'OA';
    let at = null;
    for (const b of block) {
      at = index ? leaderOfLabel([b.x0, b.y0, b.x1, b.y1], segs, index, thin, { ang: b.ang || 0, pad: b.ocr == null ? 5 : Math.max(5, 0.7 * (b.size || 0)) }) : null;
      if (at) break;
    }
    out.push({ at: at || [l.cx, l.cy], ...(at ? { led: true } : {}), sys, relief: /\bRELIEF\b/.test(text), text: text.slice(0, 80) });
  }
  return out;
}

// a unit's tag on a plan (its outline is drawn in the duct's pen)
// (round 7: the whole tag - "DH-7 [3]", a keynote's number after it on the line, was read as the unit "DH-7 3")
export const UNIT_TAG = /^(?:CUH|UH|EUH|EF|RF|SF|TF|RTU|AHU|ERV|HRV|FCU|MAU|DOAS|ACCU|ACU|CU|HP|DH|UV|PTAC|ERU)-[A-Z0-9]+(?:[-.][A-Z0-9]+){0,3}$/;

/**
 * Duct runs of one plan view (stretches, links, runs); VAV boxes are placed on their casings. (round 7) { scaleOff: k }
 * instead when its size labels say its ducts are drawn at k times its scale - unless checkedScale (read at theirs).
 */
export function readDucts(page, plan, { ptPerFt, vavInlets = new Map(), vavHot = new Map(), equipTags = [], checkedScale = false, pipeKeyed = [] }) {
  const region = plan.region;
  let pen = ductSegs(page.pg, region);
  // (0.119.0) when more than one pen could be the duct's, the one the size labels agree with (units drawn heavier than
  // the ducts took the duct pen on two plans of a set: no duct was read)
  if (pen.cands && pen.cands.length > 1) {
    const sized = page.lines.filter((l) => l.cx >= region[0] && l.cx <= region[2] && l.cy >= region[1] && l.cy <= region[3])
      .map((l) => ({ l, z: sizeLabel(l.t) })).filter((x) => x.z && x.z.w).map((x) => ({ cx: x.l.cx, cy: x.l.cy, w: x.z.w, d: x.z.d || x.z.w }));
    if (sized.length >= 2) {
      const sup = pen.cands.map((w) => ({ w, n: penLabelSupport(pen.linesOf(w), sized, ptPerFt) }));
      const top = Math.max(...sup.map((x) => x.n));
      const first = sup[0];
      // the heaviest pen keeps it unless it agrees with fewer than half the labels another pen agrees with
      if (top >= 2 && first.n < top / 2) { const best = sup.find((x) => x.n === top); pen = { ...pen, ...pen.pick(best.w) }; }
    }
  }
  const width = pen.width;
  // (round 8) the bars a tag is drawn with in the duct's pen (its underline, or between a box's tag and its CFM): no
  // duct's walls
  const bars = tagBars(page.lines.filter((l) => l.cx >= region[0] && l.cx <= region[2] && l.cy >= region[1] && l.cy <= region[3]), pen.segs);
  const segs = bars.size ? pen.segs.filter((g) => !bars.has(g)) : pen.segs;
  const index = new SegIndex(segs);
  const walls = wallsOf(segs);
  const inner = width != null ? wallsOf(symbolPenSegs(page.pg, region, width), { minLen: 2 }) : [];
  const bands = pairWalls(walls, { minPt: (3.5 / 12) * ptPerFt, maxPt: (100 / 12) * ptPerFt, rungWalls: [...walls, ...wallsOf(segs.filter((s) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 1.2), { minLen: 0.1 })], inner, segs });
  const inBox = (p, d) => p[0] >= d.x0 - 2 && p[0] <= d.x1 + 2 && p[1] >= d.y0 - 2 && p[1] <= d.y1 + 2;
  let stretches = stretchesOf(bands, { ptPerFt, segs, index })
    .filter((s) => s.u1 - s.u0 >= Math.max(5, 0.6 * s.dPt))
    .filter((s) => !plan.devices.some((d) => inBox(s.a, d) && inBox(s.b, d)))
    .filter((s) => { const m = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]; return m[0] >= region[0] && m[0] <= region[2] && m[1] >= region[1] && m[1] <= region[3]; });
  // a tag's leader: a fine black solid line (never the duct's pen, nor the screened grey architecture under it)
  const thin = (g) => {
    const p = page.pg.paths[g.p];
    if (!p || (p.paint !== 's' && p.paint !== 'b') || p.dash || p.w > 0.4 || (width != null && p.w >= width - 0.03)) return false;
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(p.color || '#000000');
    return !m || 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) < 64;
  };
  let labels = sizeLabelsOf(page.lines, { region, segs: plan.segs || [], index: plan.index || null, thin });
  // some sets draw their size tags' leaders in a mid pen (0.54 pt under a 1.7 pt duct pen): that pen too
  const leaderPen = width != null && plan.index ? midLeaderPen(page, plan, labels, width, region) : null;
  const leads = leaderPen == null ? thin : (g) => thin(g) || (Math.abs((page.pg.paths[g.p]?.w ?? -1) - leaderPen) < 0.005 && solidDark(page.pg.paths[g.p]));
  if (leaderPen != null) labels = sizeLabelsOf(page.lines, { region, segs: plan.segs || [], index: plan.index || null, thin: leads });
  // (round 7) ducts drawn at another scale than the view's title says: the plan loop reads it again at theirs
  if (!checkedScale) { const k = scaleFromLabels(stretches, labels, { ptPerFt }); if (k) return { scaleOff: k }; }
  stretches = labelStretches(stretches, labels, { ptPerFt });
  // double lines with no size that are not duct (notduct.js): pipes drawn in the duct's pen (a pipe's size or service
  // on them, or one side dashed) and the boxes round a room's or a tag's name - left out, and kept to be named
  const viewLines = page.lines.filter((l) => l.cx >= region[0] && l.cx <= region[2] && l.cy >= region[1] && l.cy <= region[3]);
  const pipeLbls = pipeLabels(page.lines, region, { segs: plan.segs || [], index: plan.index || null, thin: leads });
  for (const k of pipeKeyed) for (const tip of k.tips || []) pipeLbls.push({ l: { t: k.text, cx: k.at[0], cy: k.at[1], size: 6 }, at: tip });
  // (0.119.0) the instruments' tags and where their leaders end
  const instLbls = viewLines.filter((l) => INSTRUMENT_TAG.test(String(l.t || '').trim().toUpperCase()))
    .map((l) => ({ l, at: plan.index ? leaderOfLabel([l.x0, l.y0, l.x1, l.y1], plan.segs || [], plan.index, leads, { ang: l.ang || 0, pad: 5 }) : null }));
  // (a unit's or a VAV box's tag inside a box is the units' rule and the VAV boxes', below - never a tag's box)
  const tagSet0 = new Set(equipTags.map((t) => String(t).toUpperCase()));
  const vavTags = new Set((plan.vavs || []).map((v) => String(v.tag || '').toUpperCase()));
  const nd = notDuct(stretches, { pipeLbls, instLbls, lines: viewLines, ptPerFt, isEquipTag: (t) => tagSet0.has(t) || vavTags.has(t) || UNIT_TAG.test(t), walls });
  stretches = nd.keep;
  // two labels' leaders side by side drawn in the duct's pen (round 7: a set whose leaders are all in it): no duct,
  // whatever size the labels gave it
  if (plan.index) {
    const leaders = labelLeaders(viewLines, plan.segs || [], plan.index, region);
    stretches = stretches.filter((st) => {
      if (st.vav || !onLeaders(st, leaders, { unlabeled: !st.size })) return true;
      nd.out.push({ kind: 'leader', why: 'leaders', text: '', a: st.a.slice(), b: st.b.slice(), dPt: st.dPt, wIn: st.wIn });
      return false;
    });
  }
  // double lines drawn 4" or less with no size of their own are piping and symbols (a drain, a refrigerant line drawn
  // double), not duct: a 4" duct is labelled
  stretches = stretches.filter((s) => s.size || !(s.wIn < 4.6));
  // (0.119.0) narrow double lines with no size whose two lines neither start nor end together and have no line across
  // them anywhere are lines side by side, not a duct's walls: three refrigerant lines from a condensing unit, each
  // turning on its own, read as two 6" ducts. A duct's walls end together, or a line runs across it (its end, a joint)
  stretches = stretches.filter((s) => !linesSideBySide(s));
  // (0.119.0) an unsized pair lying wholly inside a wider duct's walls, along it: that duct's own inner lines (a lined
  // duct's liner outline, a VAV's discharge drawn with its liner), not a duct - it chained out of the duct into others
  stretches = stretches.filter((s, i, all) => !linerInside(s, all));
  // (0.119.0) a louver drawn in the duct's pen as a thin box at the wall (6" deep), its note's leader ending on it: the
  // louver, not a 6" duct - the plenum behind it is the duct
  const louvers = louverNotes(viewLines, page.lines, { segs: plan.segs || [], index: plan.index || null, thin: leads });
  const louverAt = louvers.filter((v) => v.led).map((v) => v.at);
  if (louverAt.length) stretches = stretches.filter((st) => !louverOutline(st, louverAt));
  // (round 7) double lines far wider than any duct the view labels, with no size of their own, are walls or a room's
  // outline, not duct: two corridor walls 71" apart ran 7 ft along a partial plan's cut edge (the view's widest label 36x24)
  const widest = Math.max(0, ...labels.map((l) => sizeLabel(l.text)).filter(Boolean).map((z) => Math.max(z.w, z.d || 0)));
  if (widest) stretches = stretches.filter((s) => s.size || !(s.wIn > Math.max(48, 1.6 * widest)));
  // a unit drawn in the duct's pen as a box (an air handler, a condensing unit) pairs its sides like a wide duct
  const units = [], unitShapes = [];
  // (a unit's tag with a leader: where the leader ends)
  const unitTagLines = tagLines(page.lines, (t) => tagSet0.has(t) || UNIT_TAG.test(t))
    .map((l) => (plan.index ? { ...l, at: leaderOfLabel([l.x0, l.y0, l.x1, l.y1], plan.segs || [], plan.index, leads, { ang: l.ang || 0, pad: l.ocr == null ? 5 : Math.max(5, 0.7 * (l.size || 0)) }) } : l));
  stretches = leaveOutUnits(stretches, unitTagLines, ptPerFt, units, unitShapes);
  // (round 8) a unit drawn as a closed box with its tag written beside it, no leader (a fan coil's tag past its end)
  stretches = unitsBeside(stretches, unitTagLines, ptPerFt, units, unitShapes);
  // (tk1) an air handler's tag written inside its outline, the outline too wide to pair as a duct's walls: the smallest
  // closed rectangle round the tag
  if (plan.index) {
    for (const l of unitTagLines) {
      const t = String(l.t || '').trim();
      if (!/^(AHU|MAU|DOAS|ERV|HRV|OAU)-/.test(t) || l.at || units.includes(t) || unitShapes.some((u) => u.tag === t)) continue;
      const at = [(l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2], R = 42 * ptPerFt;
      const box = boxAroundPoint(plan.index.query(at[0] - R, at[1] - R, at[0] + R, at[1] + R).map((k) => plan.segs[k]), at, ptPerFt);
      if (!box) continue;
      const w = box.y1 - box.y0, len = box.x1 - box.x0, mid = (box.y0 + box.y1) / 2;
      units.push(t);
      unitShapes.push({ tag: t, a: [box.x0, mid], b: [box.x1, mid], dir: [1, 0], nrm: [0, 1], u0: box.x0, u1: box.x1, rho: mid, dPt: w, wIn: (w / ptPerFt) * 12, tagBox: true });
      void len;
    }
  }
  // (tk1) a unit drawn as nested rectangles was paired at its innermost (a fan drawn as three squares read as the
  // smallest): its box is the outermost rectangle that closes round it, a few inches at a time. Its shape, and the
  // unsized pieces a unit's outline may turn out to be (`st.grow`, used when the takeoff names one a unit)
  if (plan.index) {
    const nearOf = (u) => {
      const r = u.dPt / 2 + 0.6 * ptPerFt, x = [Math.min(u.a[0], u.b[0]) - r, Math.max(u.a[0], u.b[0]) + r], y = [Math.min(u.a[1], u.b[1]) - r, Math.max(u.a[1], u.b[1]) + r];
      return plan.index.query(x[0], y[0], x[1], y[1]).map((k) => plan.segs[k]);
    };
    // (kept apart from the shape's own ends: what ducts end on is found by those; the measured box is for the size)
    unitShapes.forEach((u, i) => {
      // (a packaged unit's sections: the outer outline is the unit, up to 4 ft out of the section the reading paired)
      const packaged = /^(AHU|RTU|ACU|MAU|DOAS|ERV|HRV|OAU|HP|AC)-/i.test(u.tag);
      const wide = packaged ? { ...u, ...(() => { const r = u.dPt / 2 + 4.2 * ptPerFt, x = [Math.min(u.a[0], u.b[0]) - r, Math.max(u.a[0], u.b[0]) + r], y = [Math.min(u.a[1], u.b[1]) - r, Math.max(u.a[1], u.b[1]) + r]; return { _near: plan.index.query(x[0], y[0], x[1], y[1]).map((k) => plan.segs[k]) }; })() } : null;
      const near = nearOf(u), g = packaged ? growOuterShape(u, wide._near, ptPerFt) : growShape(trimFlex(u, near, ptPerFt), near, ptPerFt);
      if (g.grown || g.trimmed) unitShapes[i] = { ...u, fit: { u0: g.u0, u1: g.u1, rho: g.rho, dPt: g.dPt, wIn: g.wIn, a: g.a, b: g.b } };
    });
    for (const st of stretches) {
      if (st.size || st.vav || st.label || st.u1 - st.u0 > 25 * ptPerFt || st.dPt > 12 * ptPerFt) continue;
      const near = nearOf(st), g = growShape(trimFlex(st, near, ptPerFt), near, ptPerFt);
      if (g.grown || g.trimmed) st.grow = { u0: g.u0, u1: g.u1, rho: g.rho, dPt: g.dPt, wIn: g.wIn, a: g.a, b: g.b };
    }
  }
  // (round 8) a VAV box's tag with a leader: the box is where the leader ends, not by the tag (a dual duct box's tag
  // written feet off it, its leader to the casing's side)
  if (plan.index) {
    for (const v of plan.vavs) {
      if (!v.label || v.lead) continue;
      // (drawn as a dog-leg: a shoulder off the tag's bar, then off at a slant to the box)
      const at = leaderOfLabel(v.label, plan.segs || [], plan.index, leads, { ang: v.word?.ang || 0, pad: 5, bend: true });
      if (at && Math.hypot(at[0] - v.x, at[1] - v.y) > 1.5 * ptPerFt) v.lead = at;
    }
  }
  // VAV boxes: by their controls box where it is drawn (the casing cut out of its duct), else the short piece of duct
  // nearest the tag, or a change of size near it (linkStretches)
  const vavPlaces = plan.index ? placeVavBoxes(stretches, plan.vavs, { segs: plan.segs || [], index: plan.index, thin, ductSegs: segs, ductIndex: index, ptPerFt }) : [];
  stretches = cutCasings(stretches, plan.vavs, vavPlaces);
  const placed = new Set(plan.vavs.filter((v) => v.box?.at === 'controls').map((v) => v.tag));
  const rest = plan.vavs.filter((v) => !placed.has(v.tag));
  // what is drawn at each end: a break (continues off the view), a turn box (up, down, into the duct under it)
  const symbols = new Map();
  if (plan.index) {
    const ctx = { segs: plan.segs || [], index: plan.index, paths: page.pg.paths };
    const symOf = (st) => ['a', 'b'].map((w) => endSymbol({ p: st[w], out: w === 'a' ? [-st.dir[0], -st.dir[1]] : st.dir, d: st.dPt }, ctx, { ductPen: width ?? 1.2 }));
    // a turn box's own walls pair like a piece of duct no longer than it is wide (no longer than the box is deep, when it
    // is drawn as deep as its duct's depth - round 7: a 20x10's 1.5 ft end piece, its riser box a foot deep): the box,
    // not a duct
    stretches = stretches.filter((st) => {
      if (st.vav) return true;
      const [a, b] = symOf(st);
      const deep = Math.min(...[a, b].map((x) => (x?.along ? 1.2 * x.along + 2 : Infinity)));
      return !(a?.kind === 'turn' && b?.kind === 'turn' && Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1]) < 1.5 && st.u1 - st.u0 <= Math.min(1.4 * st.dPt, deep));
    });
    // a short unlabelled pair lying inside a wider duct's run (within its width, on it or in the gap where its walls
    // break for something crossing): lines of what is drawn there, not a duct of its own
    stretches = stretches.filter((X) => !insideWider(X, stretches, ptPerFt));
    stretches.forEach((st, i) => { const [a, b] = symOf(st); if (a) symbols.set(`${i}a`, a); if (b) symbols.set(`${i}b`, b); });
    // an untagged "device" on a turn box's spot is the turn box (a box with a slash reads like a return grille)
    for (const s of symbols.values()) {
      if (s.kind !== 'turn') continue;
      for (const d of plan.devices) if (!d.letter && Math.abs(d.cx - s.center[0]) < 2.5 && Math.abs(d.cy - s.center[1]) < 2.5) d.turnBox = true;
    }
  }
  // the view's cropped edges: a side where many lines stop at one line (the drawing cut there by the view's crop) - a
  // duct ending at one runs on past the view
  const crop = cropEdges(plan.segs || [], region, segs);
  // the round risers drawn on the view (a branch elbows into one)
  const risers = plan.index ? roundRisers({ segs: plan.segs, index: plan.index, paths: page.pg.paths }, region, { ductPen: width ?? 1.2 }) : [];
  reindexBoxes(stretches, plan.vavs);
  // (tk1) a placed box's casing measured with its hatched reheat coil, at this view's scale: { l, w } inches
  if (plan.index) {
    for (const v of plan.vavs) {
      const cs = v.box?.at === 'controls' && v.box.stretch != null ? stretches[v.box.stretch] : null;
      if (!cs) continue;
      const r = cs.dPt / 2 + 3.2 * ptPerFt, x = [Math.min(cs.a[0], cs.b[0]) - r, Math.max(cs.a[0], cs.b[0]) + r], y = [Math.min(cs.a[1], cs.b[1]) - r, Math.max(cs.a[1], cs.b[1]) + r];
      const g = extendOverHatch(cs, plan.index.query(x[0], y[0], x[1], y[1]).map((k) => plan.segs[k]), ptPerFt);
      v.casingFit = { l: Math.round(((g.u1 - g.u0) / ptPerFt) * 12), w: Math.round((cs.dPt / ptPerFt) * 12), hatch: !!g.extended };
    }
  }
  markVavs(stretches, rest, { ptPerFt, inlets: vavInlets, hot: vavHot });
  // (round 8) the other lines a box is drawn with lying over its casing, along it (its side boxes', its controls'): not
  // ducts - a dual duct terminal's casing came with a narrower pair over it, read as duct its two inlets ran through
  stretches = dropOverCasings(stretches, plan.vavs, ptPerFt);
  const { links, endLink } = linkStretches(stretches, { devices: plan.devices, vavs: [], boxless: rest, vavInlets, segs, index, ptPerFt, symbols, lines: plan.index ? { segs: plan.segs, index: plan.index, paths: page.pg.paths } : null, risers, crop });
  // a cabinet: a unit ventilator or a fan coil drawn in the duct's pen as a long closed box (notduct.js cabinetsOf).
  // (round 8) One with a unit's tag written beside it - a wall unit with its tag under it and no leader, a mini split's
  // (they are tagged) - is that unit: it goes to the takeoff as one, its tag on it
  const cabinets = cabinetsOf(stretches, links, ptPerFt).map((i) => stretches[i]);
  const named = nameCabinets(cabinets, unitTagLines, ptPerFt, new Set(units));
  for (const st of cabinets) {
    st.dropped = true;
    const tag = named.get(st);
    // (named in the notes as a box with its tag beside it - notDuctFlags - not with the boxes whose tag is inside)
    if (tag) {
      unitShapes.push({ tag, a: st.a.slice(), b: st.b.slice(), dir: st.dir.slice(), nrm: st.nrm.slice(), u0: st.u0, u1: st.u1, rho: st.rho, dPt: st.dPt, wIn: st.wIn, beside: true });
    }
    nd.out.push({ kind: 'unit', why: tag ? 'tagged' : 'cabinet', text: tag || '', a: st.a.slice(), b: st.b.slice(), dPt: st.dPt, wIn: st.wIn });
  }
  carrySizes(stretches, links);
  // where one duct crosses another and which is drawn on top (crossings.js)
  const crossings = crossingsOf(stretches, { segs, index, lines: plan.index ? { segs: plan.segs, index: plan.index, paths: page.pg.paths } : null });
  // the ')(' of a vertical offset on round duct (vertoffsets.js): where it is; the rise the drawing does not give
  const vertOffsets = plan.index ? vertOffsetsOf(stretches, { segs: plan.segs, index: plan.index, paths: page.pg.paths, ductPen: width ?? 1.2 }) : [];
  const runs = chainRuns(stretches, links, endLink);
  stretches.forEach((s, i) => { s.id = `s${i + 1}`; });
  // (round 7, a renovation) a new duct's free end where existing duct carries on, drawn lighter: it meets existing duct
  // there - no cap to make, no open end to fix (endsymbols.js existingAt)
  if (plan.index) {
    const ctx = { segs: plan.segs || [], index: plan.index, paths: page.pg.paths };
    for (const r of runs) {
      for (const w of ['start', 'end']) {
        const l = r[w];
        if (l && l.kind !== 'open' && l.kind !== 'cap') continue;
        const n = r.pts.length;
        if (n < 2) continue;
        const p = w === 'start' ? r.pts[0] : r.pts[n - 1], q = w === 'start' ? r.pts[1] : r.pts[n - 2];
        const st = stretches[(w === 'start' ? r.parts[0] : r.parts[r.parts.length - 1])?.[0]];
        const len = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (!st || len < 1e-6) continue;
        const out = [(p[0] - q[0]) / len, (p[1] - q[1]) / len];
        if (existingAt({ p, out, d: st.dPt }, ctx, { ductPen: width ?? 1.2, ptPerFt })) r[w] = { ...(l || {}), kind: 'open', existing: true };
        // (round 9) or, not drawn closed, an existing duct crossing its way there, lighter: it taps that existing duct (a new
        // branch off an existing main)
        else if (l?.kind !== 'cap' && existingAcross({ p, out, d: st.dPt }, ctx, { ductPen: width ?? 1.2, ptPerFt })) r[w] = { ...(l || {}), kind: 'open', existing: true, tapExisting: true };
      }
    }
  }
  // (round 9) a box whose casing ends on an existing duct crossing it, or where existing duct carries on, drawn lighter (a
  // renovation's dual duct terminal set on the corridor's existing hot and cold deck mains): its inlets come off existing
  // mains - none of its own to draw, none missing (exports.js: inlet_existing)
  if (plan.index) {
    const ctx = { segs: plan.segs || [], index: plan.index, paths: page.pg.paths };
    for (const v of plan.vavs || []) {
      const C = stretches.find((st) => st.vav === v.tag);
      if (!C) continue;
      const opt = { ductPen: width ?? 1.2, ptPerFt };
      if (['a', 'b'].some((w) => { const end = { p: C[w], out: w === 'a' ? [-C.dir[0], -C.dir[1]] : C.dir, d: C.dPt }; return existingAcross(end, ctx, opt) || existingAt(end, ctx, opt); })) v.existingInlets = true;
    }
  }
  // the equipment's tags on the view (a unit heater, a fan: its outline is drawn in the duct's pen)
  const tagSet = new Set(equipTags.map((t) => String(t).toUpperCase()));
  const equipment = tagLines(viewLines, (t) => tagSet.has(t) || UNIT_TAG.test(t))
    .map((l) => ({ tag: String(l.t).trim(), x: l.cx, y: l.cy, size: l.size }));
  // (round 7) a view drawn as a picture - its linework pixels, only its text, tags and leaders lines: nothing of its
  // ducts can be read; said so in the takeoff's notes
  const area = (region[2] - region[0]) * (region[3] - region[1]);
  const inPictures = (page.pg.images || []).reduce((a, im) => a + Math.max(0, Math.min(region[2], im.x1) - Math.max(region[0], im.x0)) * Math.max(0, Math.min(region[3], im.y1) - Math.max(region[1], im.y0)), 0);
  const picture = area > 0 && inPictures >= 0.7 * area;
  // (its size tags that name no duct read: one item to take off for each spot their leaders point at)
  const used = new Set(stretches.map((st) => st.li).filter((i) => i != null));
  const freeTags = picture ? labels.filter((l, i) => !used.has(i)).map((l) => ({ text: l.text, x: l.x, y: l.y, at: l.at || (plan.index ? anyLeaderEnd(l, plan.segs || [], plan.index) : null) })) : [];
  // (0.119.0) the louvers its notes name, and where each note's leader ends: a duct ending at one is outside air (an
  // intake: the plain louver, "OSA INTAKE LOUVER"), relief or exhaust ("RELIEF LOUVER", "EXHAUST LOUVER") - a plan whose
  // ducts carry no system read its louver plenums as supply
  return { stretches, links, runs, labels, ductWidth: width, vavPlaces, equipment, elevNotes: elevNotes(viewLines), crossings, vertOffsets, unitBoxes: units, unitShapes, notDuct: nd.out, louvers, ...(picture ? { picture: true, freeTags } : {}) };
}

// (round 7: an enlarged plan - a mechanical room at 1/2" - is read too, so it can be sent to TAKEOFF and finished there;
// not a section, an elevation, a detail, a diagram, a riser or a piping plan at those scales)
const NOT_DUCT_PLAN = /\b(SECTIONS?|ELEVATIONS?|DETAILS?|DIAGRAMS?|ISOMETRICS?|RISERS?|PIPING|PLUMBING|SCHEMATICS?|CONTROLS?)\b/i;
// (round 9) a demolition view on a plan sheet is no new work, at any scale: with a sheet sent as one takeoff its demolition
// view would have gone along with the new work (an enlarged plan sheet: the room, and the room's demolition beside it)
const DEMO_VIEW = /\bDEMO(LITION)?\b/i;
const SIDE_VIEW = /\b(SECTIONS?|ELEVATIONS?|DETAILS?|DIAGRAMS?|ISOMETRICS?|RISERS?|SCHEMATICS?)\b/i;
/**
 * The plan views a set's reading reads by default: plan sheets' views at 1/8" to 1/4", and enlarged duct plans to 1/2".
 * (0.68.0) A plan the reviewer marked (Read a Duct Plan) is read at the scale he gave; on a sheet titled as a plan with
 * its schedules and details (a small job's one sheet), only the drawings titled as plans.
 */
export function defaultPlanView(sheet, v) {
  if (v.manual) return sheet?.kind === 'plan' && v.ptPerFt > 0;
  if (sheet?.mixed && !titledAsPlan(v.title)) return false;
  // (0.119.0) a section or elevation drawn at the plan's own scale beside it ("AHU-1 SECTION VIEW" at 1/4" on a ductwork
  // plan sheet) is no plan either: its ducts are seen from the side, and read as plan runs they doubled the takeoff
  const t = v.title || '';
  if (SIDE_VIEW.test(t) && !/\bPLANS?\b/i.test(t)) return false;
  return sheet?.kind === 'plan' && v.ptPerFt >= 8.9 && !DEMO_VIEW.test(t) && (v.ptPerFt <= 18.1 || (v.ptPerFt <= 36.1 && !NOT_DUCT_PLAN.test(t)));
}

/**
 * (0.68.0: a one-sheet set said only "no plan view read") Why no plan view of a sheet was
 * read, in words that quote nothing of the drawing: '' when one was, or when the sheet is no plan and says so plainly
 * (a schedules sheet). sheet: the reading's sheet; read: how many of its views were read.
 */
export function planWhy(sheet, read) {
  if (!sheet || read > 0) return '';
  const vs = sheet.views || [];
  if (sheet.kind !== 'plan') {
    const kw = KIND_WORD[sheet.kind] || sheet.kind;
    if (sheet.ocr?.head) return `OCR read its title block alone: the title reads as a ${kw} sheet's, so the rest of it was not read`;
    if (sheet.kind === 'other') return vs.some((v) => v.ptPerFt) ? 'its title names no kind of sheet the takeoff knows, and none of its drawings is titled as a plan' : 'its title names no kind of sheet the takeoff knows, and no drawing on it has a scale read';
    // (a schedules or details sheet says so plainly: only one holding a drawing titled as a plan, or at a plan's scale, is told)
    const planOn = vs.some((v) => titledAsPlan(v.title) || (v.ptPerFt >= 8.9 && v.ptPerFt <= 36.1));
    return planOn ? `its title reads as a ${kw} sheet's, so the plan on it was not read` : '';
  }
  if (!vs.length) return 'no drawing title was found on it, and no scale in its title block';
  if (!vs.some((v) => v.ptPerFt)) return 'no scale was read under its drawings\' titles, nor in its title block';
  if (sheet.mixed && !vs.some((v) => v.ptPerFt && titledAsPlan(v.title))) return 'its title names schedules or details too, and none of its drawings with a scale is titled as a plan';
  return 'its drawings\' scales are not a plan\'s (1/8" to 1/4", an enlarged plan to 1/2")';
}

/**
 * Reads a whole drawing set. opts: { pdfjs, pdfOptions, lib (glyph library), onProgress(step, done, total) (may return
 * a promise: it is waited for),
 * planViews: (sheet, view) -> bool (which views to read for counts; default: plan sheets at 1/8" to 1/4", and enlarged
 * plans to 1/2" that are not sections, details or piping), signal: { aborted } }.
 */
/**
 * The lines that are a unit's tag, and the tag words of lines that carry more (round 7: a return's size and a
 * fan coil's tag on one baseline read as one line, and the fan coil was never found): each as a line of its
 * own (t, its box and middle). isTag(text upper-cased) -> bool.
 */
export function tagLines(lines, isTag) {
  const out = [];
  for (const l of lines) {
    const t = String(l.t || '').toUpperCase().trim();
    if (isTag(t)) { out.push(l); continue; }
    for (const w of l.words || []) {
      const u = String(w.t || '').toUpperCase().trim();
      if (!isTag(u) || !Number.isFinite(w.x0)) continue;
      out.push({ ...l, t: w.t, x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1, cx: (w.x0 + w.x1) / 2, cy: (w.y0 + w.y1) / 2, words: [w] });
    }
  }
  return out;
}

/**
 * (#89) What a DXF drawing tells about a sheet its plot does not show the reader: the layout's name for a sheet with
 * no number of its own (its title block an outside reference), its viewports at their exact scales for a sheet whose
 * views have no scale written (or the model plotted on its own), and a sheet of no kind whose views show the
 * drawing's duct layers is a plan. p: setread's page; dp: dxfToPdf's page; layerOf(oc) -> the drawing's layer name.
 */
export function dxfSheet(p, dp, layerOf) {
  const sh = p.sheet;
  if (!sh.number && dp.name && !/^model$/i.test(dp.name)) { sh.number = dp.name; sh.numberFrom = 'layout'; }
  const scaled = (sh.views || []).filter((v) => v.ptPerFt);
  if (!scaled.length && dp.views.length) {
    const many = dp.views.length > 1;
    sh.views = dp.views.map((v, k) => ({
      title: v.model ? 'Model' : `${dp.name || 'Sheet'}${many ? ` viewport ${k + 1}` : ''}`, mark: '', scale: v.scale, ptPerFt: v.ptPerFt,
      tx: (v.x0 + v.x1) / 2, ty: v.y0, x0: v.x0, y0: v.y0, x1: v.x1, y1: v.y1, line: null, lines: [], fromDxf: true,
    }));
  }
  if (sh.kind === 'other' || sh.kind === 'cover') {
    // the duct layers' lines inside its scaled views
    const vs = (sh.views || []).filter((v) => v.ptPerFt);
    let duct = 0;
    for (const s of p.pg.segs) {
      const path = p.pg.paths[s.p];
      if (!path || penClass(layerOf(path.oc)) !== 'duct') continue;
      const mx = (s.x1 + s.x2) / 2, my = (s.y1 + s.y2) / 2;
      if (vs.some((v) => mx >= v.x0 && mx <= v.x1 && my >= v.y0 && my <= v.y1)) duct += Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    }
    if (duct > 600) { sh.kind = 'plan'; sh.kindFrom = 'layers'; }
  }
  return sh;
}

export async function readSet(bytes, { pdfjs, pdfOptions = {}, lib = null, onProgress = null, planViews = null, signal = null, ocr = null, sheetPlans = null } = {}) {
  // a progress callback may return a promise (the page lets the screen draw "Reading 3 of 27…" before going on)
  const progress = async (step, done, total) => { if (onProgress) await onProgress(step, done, total); };
  let N = 0;
  // (#89) a DXF drawing: plotted as a PDF first (dxfpdf.js), then read as any set is
  let dxf = null, dwg = null;
  // (0.61.0) a DWG drawing: read by AlmostTakeoff's own DWG reader (dwg.js) into the DXF's shape, then plotted the same
  if (looksDwg(bytes)) {
    const code = String.fromCharCode(...bytes.subarray(0, 6));
    if (!isDwg(bytes)) {
      const newer = /^AC\d{4}$/.test(code) && +code.slice(2) > 1032;
      throw Object.assign(new Error(newer ? `it is a DWG of a newer kind than AutoCAD 2018's (${code}): AlmostTakeoff's own DWG reader reads AutoCAD R13 (1994) to the 2018 format`
        : `it is ${DWG_NAMES[code] ? `an ${DWG_NAMES[code]}` : 'an older'} drawing: AlmostTakeoff's own DWG reader reads AutoCAD R13 (1994) and newer`), { dwg: newer ? 'newer' : 'old', code });
    }
    await progress('dwg', 0, 1);
    try { dwg = dwgToDxf(bytes); } catch (e) { dwg = { error: String(e?.message || e) }; }
    if (dwg.error || !dwg.dxf) throw Object.assign(new Error(`AlmostTakeoff's own DWG reader could not read it (${dwg.error || 'nothing came out'})`), { dwg: 'failed', code });
    await progress('plot', 0, 1);
    dxf = await dxfToPdf(dwg.dxf);
    bytes = dxf.bytes;
  } else if (isDxf(bytes)) {
    await progress('plot', 0, 1);
    dxf = await dxfToPdf(bytes);
    bytes = dxf.bytes;
  }
  // OCR (engine/ocr.js) for a sheet whose text no font names: its progress is the sheet's ('ocr', n - 1 of N)
  const ocrRead = ocr ? async (a) => { await progress('ocr', a.n - 1, N); return ocr(a); } : null;
  // (a reader that reads a sheet's title block first: setread.js asks it to)
  if (ocrRead && ocr.head) ocrRead.head = true;
  // (0.68.0) the plans the reviewer marked on sheets (Read a Duct Plan): { [page]: [{ box, ptPerFt, scale, title }] }
  const set = await openSet(bytes, { pdfjs, pdfOptions, lib, ocr: ocrRead, sheetPlans });
  N = set.pageCount;
  // (#89) the PDF's layers back to the drawing's names (a plotted DXF's paths carry their layer)
  let layerName = () => '';
  if (dxf) {
    const names = await set.layers();
    layerName = (oc) => (oc != null ? names.get(String(oc)) || '' : '');
  }
  const pageOf = async (n) => {
    const p = await set.page(n);
    if (dxf && dxf.pages[n - 1] && !p.dxfDone) { dxfSheet(p, dxf.pages[n - 1], layerName); p.dxfDone = true; }
    return p;
  };
  const stop = () => { if (signal?.aborted) throw new Error('stopped'); };
  const sheets = [];
  const notes = new Map(); // page -> what its text left to tell: the glyph library's reads, glyphs nothing read, OCR's doubts
  const keepPages = new Map();
  const take = (n, p) => {
    const oc = p.pg.ocr;
    const sheet = p.sheet.number || `p${n}`;
    sheets[n - 1] = {
      n, ...p.sheet, fonts: p.fonts, unknown: p.unknown, w: p.pg.view[2] - p.pg.view[0], h: p.pg.view[3] - p.pg.view[1], frame: frameOf(p.pg),
      ocr: oc ? { why: oc.why, done: oc.done, words: oc.words, low: oc.low, error: oc.error || '', ...(oc.head ? { head: true } : {}) } : null,
      // (engine 1.20) drawn turned on its page and read upright (the turn, clockwise); a text layer judged broken or suspect
      ...(p.pg.turn ? { turned: p.pg.turn } : {}),
      ...(p.pg.layer ? { layer: { fonts: p.pg.layer.fonts.map((f) => ({ ...f })), read: p.pg.layer.read.slice() } } : {}),
    };
    const lib = new Map(), unk = new Map();
    for (const g of p.pg.glyphs) {
      const at = () => ({ page: n, x: g.x, y: g.y, size: g.size, dx: g.dx, dy: g.dy });
      if (g.lib && g.ch !== '�') {
        const u = lib.get(g.lib) || { char: g.ch, count: 0, font: p.pg.fonts[g.f]?.name || '', at: at() };
        u.count++; lib.set(g.lib, u);
        continue;
      }
      if (g.ch !== '�' || !g.key) continue;
      const u = unk.get(g.key) || { count: 0, font: p.pg.fonts[g.f]?.name || '', at: at() };
      u.count++; unk.set(g.key, u);
    }
    notes.set(n, { sheet, lib, unk, low: oc?.lowWords || [] });
    // (a sheet of no kind the index knows that titles a schedule - a scanned schedule sheet - is read for it too)
    if (['plan', 'schedule', 'legend'].includes(p.sheet.kind) || (p.sheet.kind === 'other' && p.schedTitle)) keepPages.set(n, p);
    else { keepPages.delete(n); set.forget(n); }
  };
  // 1. every sheet: number, title, kind, views, how its text reads
  for (let n = 1; n <= N; n++) {
    stop();
    await progress('sheets', n - 1, N);
    take(n, await pageOf(n));
  }
  // a page read before a font of its own told its order on a later page (a font that names nothing): read again
  for (const n of set.rereads()) {
    stop();
    set.forget(n);
    take(n, await pageOf(n));
  }
  await progress('sheets', N, N);
  const unknownGlyphs = new Map(); // outline key -> { count, sheets }
  const libraryGlyphs = new Map(); // outline key -> { char, count, sheets }: read through the glyph library
  const ocrLow = []; // words OCR was not sure of: what uses them is to check (the review: ui/model.js)
  for (const [n, nt] of [...notes.entries()].sort((a, b) => a[0] - b[0])) {
    for (const w of nt.low) ocrLow.push({ page: n, sheet: nt.sheet, ...w });
    for (const [key, v] of nt.lib) {
      const u = libraryGlyphs.get(key) || { key, char: v.char, count: 0, sheets: new Set(), font: v.font, at: v.at };
      u.count += v.count; u.sheets.add(nt.sheet);
      libraryGlyphs.set(key, u);
    }
    for (const [key, v] of nt.unk) {
      const u = unknownGlyphs.get(key) || { key, count: 0, sheets: new Set(), font: v.font, at: v.at };
      u.count += v.count; u.sheets.add(nt.sheet);
      unknownGlyphs.set(key, u);
    }
  }
  // 2. the schedules (every sheet with ruled tables that read as schedules: schedule sheets first, then the rest kept)
  const schedules = [];
  const order = [...keepPages.keys()].sort((a, b) => (keepPages.get(a).sheet.kind === 'schedule' ? 0 : 1) - (keepPages.get(b).sheet.kind === 'schedule' ? 0 : 1) || a - b);
  let k = 0;
  for (const n of order) {
    stop();
    await progress('schedules', k++, order.length);
    const p = keepPages.get(n);
    if (p.sheet.kind === 'plan' && p.pg.segs.length > 60000) continue; // a big plan's own tables are notes, not schedules
    // top down: a table with no headers of its own under a table with the same columns is a section of that
    // schedule ("SUPPLY AIR DEVICE" rows under the head "AIR DEVICE SCHEDULE / No. / CFM / NECK SIZE ..."): it reads
    // with the headers and the title above it
    const heads = new Map();
    const tabs = pageTables(p.pg).sort((a, b) => b.y1 - a.y1);
    for (const tb of tabs) {
      const aboveLine = p.lines.filter((l) => l.cy > tb.y1 && l.cy - tb.y1 < 3 * l.size && l.cx > tb.x0 && l.cx < tb.x1).sort((a, b) => a.cy - b.cy)[0];
      const own = headersOf(tb, aboveLine?.t || '');
      const up = own.headers.some(Boolean) ? null : tabs
        .filter((u) => heads.has(u) && u.y0 >= tb.y1 - 2 && u.y0 - tb.y1 <= 40 && u.nCols === tb.nCols && u.colX.every((x, i) => Math.abs(x - tb.colX[i]) <= 3))
        .sort((a, b) => a.y0 - b.y0)[0];
      const inherit = up ? heads.get(up) : null;
      heads.set(tb, inherit && inherit.headers.some(Boolean) ? inherit : own);
      // (the line just above a section is its own title only between the two tables: inside the head it is a header)
      const above = up && aboveLine && aboveLine.cy >= up.y0 - 1 ? '' : aboveLine?.t || '';
      const s = readSchedule(tb, { page: n, sheet: p.sheet.number, aboveText: above, inherit });
      if (s && (s.kind !== 'other' || /SCHEDULE/i.test(s.title))) schedules.push(s);
    }
  }
  await progress('schedules', order.length, order.length);
  const airTypes = airTypesOf(schedules);
  const vavTags = schedules.filter((s) => s.kind === 'vav').flatMap((s) => s.rows.map((r) => r.tag));
  const vavInlets = new Map(schedules.filter((s) => s.kind === 'vav').flatMap((s) => s.rows.map((r) => [r.tag, r.values?.inlet_dia_in ?? null])));
  const vavHot = new Map(schedules.filter((s) => s.kind === 'vav').flatMap((s) => s.rows.filter((r) => r.values?.hot_inlet_dia_in > 0).map((r) => [r.tag, r.values.hot_inlet_dia_in])));
  // (a bare number is no unit's tag on a plan - a keynote's or a room's: round 7, a fan schedule numbering its rows; nor
  // a unit ventilator's 1.01 - a thermostat's tag beside it reads the same)
  // (round 8: a split system's units too - a mini split's wall unit drawn as a box, its tag beside it)
  const equipTags = schedules.filter((s) => ['fan', 'rtu', 'heater', 'fcu', 'uv', 'split'].includes(s.kind)).flatMap((s) => s.rows.map((r) => r.tag)).filter((t) => !/^\d+(\.\d+)?[A-Z]?$/.test(String(t).trim()));
  // 3. the plan views: rooms, air devices, VAV boxes, duct runs
  // the legend sheets' symbols as templates: every place one is drawn on a plan is a find (legend.js)
  const legend = [];
  for (const p of keepPages.values()) {
    if (p.sheet.kind !== 'legend') continue;
    stop();
    for (const e of readLegend(p, { tables: pageTables(p.pg) })) legend.push({ ...e, page: p.n, sheet: p.sheet.number, li: legend.length });
  }
  const pageSymbols = new Map(); // page -> the legend's symbols found on it (once a page)
  const plans = [];
  const wantView = planViews || defaultPlanView;
  const planPages = [...keepPages.values()].filter((p) => p.sheet.kind === 'plan');
  let done = 0;
  const total = planPages.reduce((s, p) => s + Math.max(1, p.sheet.views.filter((v) => wantView(p.sheet, v)).length), 0);
  for (const p of planPages) {
    const views = p.sheet.views.filter((v) => wantView(p.sheet, v));
    // the sheet's keynotes (its hexagon tags on each view say what they are about)
    const keynotes = readKeynotes(p.lines);
    for (const v of views) {
      stop();
      await progress('plans', done++, total);
      let plan = readPlan(p, v, { airTypes, vavTags, ptPerFt: v.ptPerFt });
      // (0.119.0) a keynote about a pipe ("REFRIGERANT PIPE WALL PENETRATION ...") names the double lines its leaders
      // point at: pipes, never ducts
      const pipeKeyed = (plan.index && keynotes.size ? keyedTags(p.lines, { segs: plan.segs, index: plan.index, paths: p.pg.paths, curves: p.pg.curves }, plan.region) : [])
        .map((k) => ({ ...k, text: keynotes.get(k.n) || null })).filter((k) => k.text && pipeText(k.text));
      let ducts = readDucts(p, plan, { ptPerFt: plan.ptPerFt, vavInlets, vavHot, equipTags, pipeKeyed });
      // (round 7) the ducts drawn at another scale than the title says (a roof plan titled 1/8" with its ducts at 1/4"):
      // read again at the scale their size labels say, and said
      let scaleRead = null;
      if (ducts.scaleOff) {
        const ppf = plan.ptPerFt * ducts.scaleOff;
        plan = readPlan(p, v, { airTypes, vavTags, ptPerFt: ppf });
        ducts = readDucts(p, plan, { ptPerFt: ppf, vavInlets, vavHot, equipTags, checkedScale: true, pipeKeyed });
        scaleRead = scaleText(ppf);
        plan.flags.push(`The duct sizes written on this view are drawn at ${scaleRead}, not at its title's ${v.scale || 'scale'}: read at ${scaleRead}. Check the sheet's scale against a dimension you know.`);
      }
      // the dampers and access panels marked on its ducts
      const marks = readMarks(p, plan, { ptPerFt: plan.ptPerFt, stretches: ducts.stretches });
      const keyed = plan.index ? keyedTags(p.lines, { segs: plan.segs, index: plan.index, paths: p.pg.paths, curves: p.pg.curves }, plan.region).map((k) => ({ ...k, text: keynotes.get(k.n) || null }))
        // (a circled number is a note's tag only when the sheet has that note: not a grid's bubble, not a unit's number)
        .filter((k) => !k.round || k.text) : [];
      // the legend's symbols drawn on this view (named by the legend, placed where they are; the page searched once,
      // over all its plan views together, each view taking the finds inside it)
      if (legend.length && !pageSymbols.has(p.n)) {
        const all = views.map((q) => [q.x0, q.y0, q.x1, q.y1]);
        const region = [Math.min(...all.map((r) => r[0])), Math.min(...all.map((r) => r[1])), Math.max(...all.map((r) => r[2])), Math.max(...all.map((r) => r[3]))];
        pageSymbols.set(p.n, findSymbols(p, legend, { region, ductWidth: ducts.ductWidth ?? null }));
      }
      const symbols = (pageSymbols.get(p.n) || []).filter((f) => f.at[0] >= plan.region[0] && f.at[0] <= plan.region[2] && f.at[1] >= plan.region[1] && f.at[1] <= plan.region[3])
        .map((f) => ({ name: f.name, li: f.li, at: f.at, box: f.box, rot: f.rot, mirror: f.mirror, scale: f.scale, score: f.score, hit: f.hit, n: f.n, words: f.words }));
      const { segs, index, ...keep } = plan;
      plans.push({ page: p.n, sheet: p.sheet.number, sheetTitle: p.sheet.title, view: { title: v.title, mark: v.mark, scale: v.scale, ...(scaleRead ? { scaleRead } : {}), ...(v.manual ? { manual: true, box: [v.x0, v.y0, v.x1, v.y1] } : {}) }, ...keep, ...ducts, marks, keyed, symbols, frame: frameOf(p.pg) });
    }
    if (!views.length) done++;
  }
  await progress('plans', total, total);
  // (0.68.0) why a sheet had no plan view read (the review's sheet list says it)
  for (const s of sheets) {
    if (!s) continue;
    const why = planWhy(s, plans.filter((pl) => pl.page === s.n).length);
    if (why) s.planWhy = why;
  }
  const flags = [];
  // (0.68.0) the plans read as the reviewer marked them
  const marked = plans.filter((pl) => pl.view.manual);
  if (marked.length) flags.push(`Read as you marked ${marked.length === 1 ? 'it' : 'them'} (Read a Duct Plan): ${marked.map((pl) => `${pl.sheet || `p${pl.page}`} ${pl.view.title} at ${pl.view.scale}`).join('; ')}.`);
  // the notes that ask for a volume damper in every runout (most sets say it once, on the plans or the notes sheet)
  const vdRunouts = dampersInRunouts([...keepPages.values()].map((p) => (p.lines || []).map((l) => l.t).join(' ')));
  if (vdRunouts) flags.push('The notes ask for a volume damper in every runout: each diffuser\'s runout gets one.');
  // (round 8) the duct spec the notes give: sizes clear inside (a lined duct's sheet metal grows by its liner), the liner
  const spec = ductSpec([...keepPages.values()].map((p) => (p.lines || []).map((l) => l.t).join(' ')));
  if (spec?.clearInside === true) flags.push('The notes say the duct sizes shown are clear inside: in AlmostCAD a lined duct is made bigger by its liner on every side.');
  if (spec?.clearInside === false) flags.push('The notes say the duct sizes shown are sheet metal sizes: a lined duct is made as drawn.');
  if (spec?.linerIn) flags.push(`The notes give the duct liner as ${spec.linerIn}" thick.`);
  if (!schedules.some((s) => s.kind === 'air_device')) flags.push('No air device schedule was found: devices are counted by their tags only.');
  // (0.63.1) a plan sheet read at its title block's scale (no scale written under its drawing)
  const fromBlock = sheets.filter((s) => s && (s.views || []).some((v) => v.scaleFrom === 'title block'));
  if (fromBlock.length) flags.push(`${fromBlock.map((s) => `${s.number || `p${s.n}`} (${s.views.find((v) => v.scaleFrom).scale})`).join(', ')}: no scale is written under the drawing, so ${fromBlock.length === 1 ? 'it was' : 'they were'} read at the title block's scale.`);
  // (#89) a DXF: what its plot could not hold, and how it was plotted
  if (dxf) {
    const outside = [...new Set(dxf.xrefs.map((x) => String(x).split(/[\\/]/).pop()))];
    if (outside.length) flags.push(`The drawing points at ${outside.length === 1 ? 'another drawing' : `${outside.length} other drawings`} it does not hold (${outside.join(', ')}): what ${outside.length === 1 ? 'it holds' : 'they hold'} - often the plan itself, the architecture or the title block - is not on these sheets. Bind them in AutoCAD, or open them as DXF too.`);
    if (!dxf.weights) flags.push('The drawing gives its lines no weights of their own: it was plotted with pens by layer (duct heavy, air devices finer, notes and the architecture fine).');
    // (0.61.0) a DWG: what of it the reader does not draw (another program's own objects: AutoCAD MEP's duct, say)
    if (dwg?.undrawn?.length) {
      const n = dwg.undrawn.reduce((a, [, k]) => a + k, 0);
      flags.push(`The drawing holds ${n} object${n === 1 ? '' : 's'} of another program's own kind (${dwg.undrawn.map(([k, c]) => `${k} ${c}`).join(', ')}): AlmostTakeoff does not draw ${n === 1 ? 'it' : 'them'}, so ${n === 1 ? 'it is' : 'they are'} not on these sheets. Check the sheets against the drawing, or save it from that program as plain AutoCAD (Export to AutoCAD) and open that.`);
    }
    const fromLayout = sheets.filter((s) => s.numberFrom === 'layout').map((s) => s.number);
    if (fromLayout.length) flags.push(`${fromLayout.join(', ')}: no sheet number was found on ${fromLayout.length === 1 ? 'the sheet' : 'those sheets'}: ${fromLayout.length === 1 ? 'it is' : 'they are'} named by ${fromLayout.length === 1 ? 'its layout' : 'their layouts'}.`);
  }
  const deadSheets = sheets.filter((s) => s.fonts.some((f) => f.mode === 'glyph' && !f.wrongMap)).length;
  if (deadSheets) flags.push(`${deadSheets} sheet${deadSheets === 1 ? '' : 's'} had text with no character map: read from the fonts' glyphs.`);
  // (engine 1.20) a character map that does not match the letters drawn, where the font's own glyphs name them
  const wrongMaps = sheets.filter((s) => s.fonts.some((f) => f.wrongMap)).map((s) => s.number || `p${s.n}`);
  if (wrongMaps.length) flags.push(`${wrongMaps.join(', ')}: the character map of ${wrongMaps.length === 1 ? 'its' : 'their'} text does not match the letters drawn: read from the fonts' own glyphs.`);
  // (engine 1.20) a text layer that does not match the letters drawn: set aside, its places read by OCR (or the whole
  // sheet, when it is read whole: a scan under a text layer of its own)
  for (const s of sheets) {
    const fl = (s?.layer?.fonts || []).filter((f) => f.broken || s.layer.read.includes(f.name));
    if (!fl.length) continue;
    const why = [...new Set(fl.map((f) => LAYER_WHY[f.why] || f.why))].join('; ');
    const inv = fl.every((f) => f.inv) ? 'invisible text layer' : 'text layer';
    const o = s.ocr;
    const by = o?.done && o.why === 'broken' ? `its places read by OCR: ${o.words} word${o.words === 1 ? '' : 's'}${o.low ? `, ${o.low} of them under ${OCR_SURE}% sure - what uses them is to check` : ''}`
      : o?.done ? 'the sheet read by OCR' : o?.error ? `OCR could not read it (${o.error})` : 'it needs OCR, which runs in the AlmostTakeoff tab';
    flags.push(`${s.number || `p${s.n}`}: its ${inv} does not match the letters drawn (${why}): set aside, ${by}.`);
  }
  // (engine 1.20) a sheet drawn turned on its page: read the right way up
  const turned = sheets.filter((s) => s?.turned);
  for (const t of [90, 180, 270]) {
    const at = turned.filter((s) => s.turned === t).map((s) => s.number || `p${s.n}`);
    if (at.length) flags.push(`${at.join(', ')} ${at.length === 1 ? 'is' : 'are'} drawn turned on the page (${TURN_WORD[t]}): read the right way up.`);
  }
  // OCR: what it read, and what it could not (a broken text layer's places read: said above, with the layer)
  const read = sheets.filter((s) => s.ocr?.done && !s.ocr.head && s.ocr.why !== 'broken');
  if (read.length) {
    const words = read.reduce((a, s) => a + s.ocr.words, 0), low = read.reduce((a, s) => a + s.ocr.low, 0);
    flags.push(`OCR read the text of ${read.map((s) => s.number || `p${s.n}`).join(', ')} (${[...new Set(read.map((s) => OCR_WHY[s.ocr.why]))].join(', ')}): ${words} word${words === 1 ? '' : 's'}${low ? `, ${low} of them under ${OCR_SURE}% sure - what uses them is to check` : ''}.`);
  }
  // (round 7) a sheet the takeoff never reads, told by its title block read on its own: the rest of it not OCR'd
  const heads = sheets.filter((s) => s.ocr?.done && s.ocr.head);
  if (heads.length) flags.push(`OCR read only the title block of ${heads.map((s) => `${s.number || `p${s.n}`} (${KIND_WORD[s.kind] || s.kind})`).join(', ')}: the takeoff does not read ${heads.length === 1 ? 'that kind of sheet' : 'those kinds of sheet'}.`);
  // a scan is a picture: OCR gives its words (the sheet number and title, a plan view's room names and numbers) and a
  // schedule's rules come from its pixels (rasterlines.js), but devices and duct runs are found from the drawing's
  // lines, which a picture does not have
  const scans = read.filter((s) => s.ocr.why === 'scan').map((s) => s.number || `p${s.n}`);
  if (scans.length) flags.push(`${scans.join(', ')} ${scans.length === 1 ? 'is a scan' : 'are scans'}: ${scans.length === 1 ? 'its' : 'their'} words are read - the sheet number and title, and on a plan view the room names and numbers - and ${scans.length === 1 ? 'its' : 'their'} schedules, their rules read from the picture. Air devices and duct runs are found from a drawing's lines, which a scanned picture does not have: take those off by hand, or ask for the vector PDF.`);
  const failed = sheets.filter((s) => s.ocr && !s.ocr.done && s.ocr.error && s.ocr.why !== 'broken').map((s) => s.number || `p${s.n}`);
  if (failed.length) flags.push(`OCR could not read ${failed.join(', ')}: ${sheets.find((s) => s.ocr?.error)?.ocr.error}.`);
  const lined = sheets.filter((s) => s.ocr && !s.ocr.done && !s.ocr.error && s.ocr.why !== 'broken').map((s) => s.number || `p${s.n}`);
  if (lined.length) flags.push(`Text no font names on ${lined.join(', ')} (a scan, or text drawn as lines): those sheets need OCR, which runs in the AlmostTakeoff tab.`);
  return {
    engine: ENGINE_VERSION, pages: N, sheets, schedules, ocrLow, takeoffSchedules: takeoffSchedules(schedules), airTypes, plans, flags, vdRunouts, ...(spec ? { spec } : {}),
    legend: legend.map((e) => ({ li: e.li, name: e.name, page: e.page, sheet: e.sheet, box: e.box, n: e.n, words: e.words })),
    unknownGlyphs: [...unknownGlyphs.values()].map((u) => ({ ...u, sheets: [...u.sheets] })),
    libraryGlyphs: [...libraryGlyphs.values()].map((u) => ({ ...u, sheets: [...u.sheets] })),
    close: () => set.close(),
    set,
    // (#89) a DXF drawing: the PDF it was plotted as (what the review draws, and TAKEOFF lays under a takeoff)
    ...(dxf ? { dxf: { pdf: dxf.bytes, pages: dxf.pages.map((pg) => ({ name: pg.name, views: pg.views.length })), xrefs: dxf.xrefs, weights: dxf.weights } } : {}),
    // (0.61.0) a DWG read by the engine itself: its AutoCAD version and what the reader noted
    ...(dwg ? { dwg: { version: dwg.version, name: DWG_NAMES[dwg.version] || dwg.version, notes: dwg.notes, undrawn: dwg.undrawn || [] } } : {}),
  };
}
